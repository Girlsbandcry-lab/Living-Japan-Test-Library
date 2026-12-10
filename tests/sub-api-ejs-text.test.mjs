import assert from 'node:assert/strict';
import test from 'node:test';
import {stripEjsTemplates} from '../src/sub-api-text.js';
import {sendSubApiRequest} from '../src/sub-api-client.js';
import {createWorkbenchPacketSource, sendIndependentCopilotRequest, commitStageSummaryToWorldbook} from '../src/workbench-copilot.js';
import {parseDelimitedBlocks} from '../src/workbench-protocol.js';
import {createCastFloorTracker, formatFloorCastTagBlock, upsertFloorMessageCastTag} from '../src/cast-tag-parser.js';
import {buildAnchorWorldbookEntryText} from '../src/cast-anchor-worldbook.js';

test('只剥离模板和残片，完整多行、末行残缺、普通尖括号与宿主宏分别处理', () => {
  assert.equal(stripEjsTemplates('甲<%= 名称 %>乙<%- 多行\n内容 -%><% 标注 %>丙'), '甲乙丙');
  assert.equal(stripEjsTemplates('一%>二<% if (\r\n三<%=另项%>四'), '一二\r\n三四');
  assert.equal(stripEjsTemplates('甲<% if ('), '甲');
  assert.equal(stripEjsTemplates('<<%名%>%'), '< %');
  const ordinary = '<time_loc>温度 < 20，湿度 > 50%</time_loc> {{角色名}}';
  assert.equal(stripEjsTemplates(ordinary), ordinary);
});

test('工作台复制、预览、宿主替换与直连共用净化报文，空摘录隐身，原聊天保留', async () => {
  const sourceText = '<%=场记%>';
  const ctx = {
    chat:[{is_user:true,mes:sourceText}],chatCompletionSettings:{prompts:[
      {identifier:'main',role:'system',content:'序<%=未展开%>{{正常宏}}'},
    ]},
    substituteParams(text) {
      assert.doesNotMatch(text, /<%|%>/u);
      return text.replace('{{正常宏}}','章<%-二次残片%>');
    },
  };
  const settings = {subApiBindings:{authorWorkbench:'custom:unit'},subApiPresets:[
    {id:'unit',mode:'custom_direct',presetFrame:{mode:'live'}},
  ]};
  const work = createWorkbenchPacketSource();
  const packet = work({mode:'discussion',includeStory:true,profileId:'custom:unit',input:{
    draft:{title:'海边'},userMessage:'排练<% if (',
  }},{context:ctx,settings});
  assert.equal(packet.text,packet.messages.map(m=>m.content).join('\n\n'));
  assert.match(packet.text,/序章/u);
  assert.match(packet.text,/排练/u);
  assert.doesNotMatch(packet.text,/<story_excerpt>|<%|%>|二次残片/u);
  assert.equal(ctx.chat[0].mes,sourceText);
  const updates = [];
  const actual = await sendIndependentCopilotRequest({
    context:ctx,settings,profileId:'custom:unit',messages:packet.messages,preparedMessages:packet.messages,
    customSender({messages}) {
      assert.deepEqual(messages,packet.messages);
      return async function* () {
        yield {content:'正文<%起',state:{reasoning:'备注<%中'}};
        yield {content:'\n中间',state:{reasoning:'备注<%中%>完整'}};
        yield {content:'%>结尾'};
      };
    },onStream:text=>updates.push(text),
  });
  assert.deepEqual(updates,['正文','正文','正文结尾']);
  assert.equal(actual.content,'正文结尾');
  assert.equal(actual.reasoning,'备注完整');
});

test('标准副接口净化预组装多段输入、实时输出与回包，保留图片和输入原件', async () => {
  const image = {type:'image_url',image_url:{url:'fixture-image'}};
  const source = [{role:'user',content:[{type:'text',text:'开头<'},{type:'text',text:'%=残片%>结尾'},image]}];
  const initial = structuredClone(source);
  const frames = [];
  const answer = await sendSubApiRequest({config:{mode:'st_main'},preparedMessages:source,requireEndMarker:false,
    customSender:({messages,onProgress})=>{
      assert.deepEqual(messages[0].content,[{type:'text',text:'开头结尾'},image]);
      onProgress('第<%标注\n未完成','摘<%');
      return {content:'第一<%-标注%>行',reasoning:'摘<%=标注%>录'};
    },onProgress:frame=>frames.push(frame)});
  assert.deepEqual(source,initial);
  assert.equal(answer.text,'第一行');
  assert.equal(answer.rawText,'第一行');
  assert.equal(answer.reasoningText,'摘录');
  for (const frame of frames) assert.doesNotMatch(JSON.stringify(frame),/<%|%>|标注|未完成/u);
  const error = Object.assign(new Error('测试中断'),{partialText:'稿<%-标注%>',rawText:'稿<% if (',reasoningText:'字%>'});
  await assert.rejects(sendSubApiRequest({config:{mode:'st_main'},preparedMessages:source,customSender(){throw error;}}),
    err=>err.partialText==='稿' && err.rawText==='稿' && err.reasoningText==='字');
});

test('工作台替代连接公用空正文诊断，点停止时仍返回完整部分文本', async () => {
  const send = (customSender,options={}) => sendIndependentCopilotRequest({
    profileId:'__active__',messages:[{role:'user',content:'短问'}],maxTokens:128,customSender,...options,
  });
  const usage = {completion_tokens:128,completion_tokens_details:{reasoning_tokens:128}};
  await assert.rejects(send(()=>({content:'',usage,finish_reason:'length'})),{code:'reasoning_exhausted'});
  await assert.rejects(send(()=>({content:'',reasoning_content:'测试标记'})),{code:'reasoning_only'});
  await assert.rejects(send(()=>async function* () {yield {state:{usage}};}),{code:'reasoning_exhausted'});
  const controller = new AbortController();
  const result = await send(()=>async function* () {
    yield {content:'=== END ===<%不完整'};
    controller.abort();
  },{signal:controller.signal});
  assert.deepEqual(result,{content:'=== END ===',reasoning:'',aborted:true});
});

test('远端错误消息进入诊断前去掉模板，浏览器只读异常及适配器原件保持原样', async () => {
  const messages = [{role:'user',content:'测试'}];
  const original = new DOMException('读取<%=文字%>失败','NetworkError');
  await assert.rejects(sendSubApiRequest({config:{mode:'st_main'},messages,customSender(){throw original;}}),
    error=>error.message==='读取失败' && error.name===original.name && error.code===original.code);
  assert.equal(original.message,'读取<%=文字%>失败');
  const special = Object.freeze(Object.assign(new Error('连接中断<% if ('),{status:503,code:'upstream',rawText:'片<%标注%>段'}));
  const send = customSender => sendIndependentCopilotRequest({messages,profileId:'__active__',customSender});
  for (const customSender of [
    ()=>{throw special;}, ()=>async function* () {yield {text:'已读'};throw special;},
  ]) {
    await assert.rejects(send(customSender),error=>error.message==='连接中断' && error.status===503 &&
      error.code==='upstream' && error.rawText==='片段' && !error.stack.includes('<%'));
  }
  assert.equal(special.rawText,'片<%标注%>段');
});

test('手贴草稿、世界书新条目及角色快照只保留正文，原书原楼不受影响', async () => {
  const block = (name,body) => ['=== ITEM: PLACE ===','NAME: '+name,'=== BODY ===',body,'=== END ==='].join('\n');
  const parsed = parseDelimitedBlocks('<%\n'+block('不收录','残片')+'\n%>\n'+block('书房','青<%=示例%>石'));
  assert.deepEqual(parsed.items.map(item=>[item.name,item.body]),[['书房','青石']]);
  const original = {uid:0,content:'保留原件<%=用户原文%>'};
  let storedBook;
  await commitStageSummaryToWorldbook({bookName:'测试手记',entryTitle:'第<%=示例%>一日',entryBody:'上<% if (\n下',
    context:{saveWorldInfo(name,book){storedBook=book;}},
    fetcher:async()=>({ok:true,status:200,json:async()=>({entries:{0:{...original}}})})});
  assert.deepEqual(storedBook.entries[0],original);
  assert.equal(storedBook.entries[1].comment,'第一日');
  assert.equal(storedBook.entries[1].content,'上\n下');
  const rows = [{name:'小月',rawPlace:'车站<% if (',status:'等<%-示例%>车'}];
  const oldFloor = '正文<%=原楼%>';
  const ctx = {chatId:'unit',chat:[{mes:oldFloor,is_user:false}]};
  const tracker = createCastFloorTracker({getContext:()=>ctx,persistSubSnapshots:false});
  await tracker.recordSubApiFloorCast(0,rows);
  assert.equal(tracker.getSubApiFloorSnapshot(0).rows[0].rawPlace,'车站');
  assert.equal(tracker.getSubApiFloorSnapshot(0).rows[0].status,'等车');
  upsertFloorMessageCastTag(ctx.chat[0],formatFloorCastTagBlock(rows));
  assert.ok(ctx.chat[0].mes.startsWith(oldFloor+'\n'));
  assert.match(ctx.chat[0].mes,/小月 \| 车站 \| 等车/u);
  assert.equal(rows[0].status,'等<%-示例%>车');
  const anchors = buildAnchorWorldbookEntryText([{name:'小月',home:{path:'河岸·宿舍',note:'二楼<% if ('}}]);
  assert.match(anchors,/小月［住处：二楼］/u);
});
