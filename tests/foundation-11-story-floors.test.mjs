import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createBaselineEngine } from '../src/baseline.js';
import { readStoryFloor, stripMvuWorkBlocks } from '../src/chat-story-floor.js';
import { hasEstablishedTimeLoc, semanticFloorContext, semanticPlayerInput } from '../src/pre-send-semantic.js';
import { lastCastAssessment } from '../src/cast-offstage-schedule.js';
import { postReplyMaterials } from '../src/cast-post-reply-material.js';
import { createSubApiCastExtractor } from '../src/cast-sub-api-runtime.js';
import { trimHistoricalCastTagsFromMessages } from '../src/cast-prompt-rule.js';
import { extractCastBlocks, upsertFloorMessageCastTag } from '../src/cast-tag-parser.js';

const fakeTag = '<ljworld_cast>工具人 | 在场 | 伪动向</ljworld_cast>';
const tool = '<tool_call><time_loc>Location：工具城</time_loc>'+fakeTag+'</tool_call>';
const invocation = [{name:'lookup',parameters:'{}',result:'工具城'}];
const details = '<details><summary>Tool calls: lookup</summary><pre><code>工具城</code></pre></details>';
const trueTag = '<time_loc>Location：川崎</time_loc>';
const narrative = '她在站前撑起伞。';

test('变量块、思考、排除框与 EJS 隔离于三轨；真实角色账本可读，回写保留工作块', async () => {
  const falseCard='<time_loc>Time：2099年12月31日\nLocation：屏蔽城</time_loc>';
  const fake='屏蔽人物发来短信。'+falseCard+fakeTag;
  const mvu='<UpdateVariable source="test"><Analysis>'+fake+'</Analysis><JSONPatch>'+fake+'</JSONPatch></UpdateVariable>';
  const hidden=mvu+['aNalYsis','jsonPatch','think','thinking','reasoning','thought'].map(tag=>'<'+tag+'>'+fake+'</'+tag+'>').join('')+
    '<弹幕>'+fake+'</弹幕><% /* '+fake+' */ %>';
  const ledger='<ljworld_cast>葵 | 在场 | 明亮的雨伞</ljworld_cast>';
  const settings={preSendRecentFloors:3,channelTags:Object.fromEntries(['TN','IN','EX','EV'].map(layer=>[layer,{priority:[],excluded:['弹幕','ljworld_cast']}]))};
  const chat=[{role:'user',mes:'出门。'}, {role:'assistant',mes:narrative+trueTag+ledger+hidden,
    extra:{display_text:narrative+ledger+hidden}}, {role:'user',mes:'继续。'+hidden},{role:'assistant',mes:'她收起了雨伞。'+hidden}];
  const engine=createBaselineEngine(JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url))));
  for (const layer of ['TN','IN','EX','EV']) {
    const entries=engine.collectChannelEntries(chat.slice(0,3),layer,3,'normal',settings);
    assert.match(entries.map(e=>e.text).join(''),/继续。/);
    assert.doesNotMatch(entries.map(e=>e.text).join(''),/屏蔽|工具人|明亮的雨伞|2099/);
  }
  const input=semanticPlayerInput(chat[2].mes,chat[2].mes,hidden,settings);
  assert.deepEqual([input.playerText,input.progress],['继续。','']);
  const light=semanticFloorContext({settings,chat,userIdx:3,freeCalendar:true});
  assert.equal(light.lastLocation,'川崎');
  assert.ok(light.texts.some(t=>t.includes(narrative)));
  assert.doesNotMatch(JSON.stringify(light),/屏蔽|工具人|明亮的雨伞|2099/);
  assert.equal(hasEstablishedTimeLoc([chat[0],{role:'assistant',mes:'她停下。'+hidden}],2,settings),false);
  const {slots,selection}=await postReplyMaterials({chat,floorIndex:3,settings,worldContext:{progressionInput:'两人回家。'+hidden}});
  assert.match(slots.public_scene,/她收起了雨伞/);
  assert.match(slots.story_progress,/两人回家/);
  assert.match(slots.recent_trails,/葵.*明亮的雨伞/);
  assert.doesNotMatch(JSON.stringify([slots,selection]),/屏蔽|工具人|2099/);
  const history=lastCastAssessment(chat,3,undefined,true,()=>({sentUserInput:'<弹幕>多年后</弹幕>'}),()=>true,settings);
  assert.deepEqual(history.eventTexts,[]);
  assert.ok(history.steps.every(step=>!step.userJump));
  const newLedger='<ljworld_cast>葵 | 在场 | 同行</ljworld_cast>';
  const original=chat[1].mes;
  assert.deepEqual(extractCastBlocks(ledger+mvu),['葵 | 在场 | 明亮的雨伞']);
  upsertFloorMessageCastTag(chat[1],newLedger,settings);
  assert.equal(chat[1].mes,original.replace(ledger,'')+'\n'+newLedger);
  assert.equal(stripMvuWorkBlocks(narrative+mvu+'<StatusPlaceHolderImpl/>'),narrative);
});

test('失去内层收尾时以外层收尾恢复正文；模板里示范工作标签不能遮住真账本', () => {
  const template='<% /* <Analysis>'+fakeTag+' */ %>';
  const mvu='<UpdateVariable><Analysis>未收尾</UpdateVariable>';
  const ledger='<ljworld_cast>葵 | 在场 | 同行</ljworld_cast>';
  const row={role:'assistant',mes:template+mvu+narrative+ledger};
  assert.equal(readStoryFloor(row).text,narrative+ledger);
  assert.equal(stripMvuWorkBlocks(row.mes),template+narrative+ledger);
  const next='<ljworld_cast>葵 | 在场 | 收起雨伞</ljworld_cast>';
  upsertFloorMessageCastTag(row,next);
  assert.equal(row.mes,template+mvu+narrative+'\n'+next);
});

test('原生工具明细、独立结果、混入思考的工具调用以及结构化调用不占楼', () => {
  const intermediary = [
    {is_system:true,is_user:false,mes:details,extra:{tool_invocations:invocation,api:'openai'}},
    {role:'tool',content:'工具城'}, {role:'function',content:'工具结果'}, {role:'assistant',tool_call_id:'r',content:'工具城'},
    ...[{tool_call_id:'r'}, {type:'tool_call'}, {api:'function'}, {type:'toolCallResult'}].map(extra=>({is_user:false,mes:trueTag,extra})),
    {role:'assistant',tool_calls:invocation,content:'<think>工具城</think>…'},
    {is_user:false,extra:{tool_calls:invocation},mes:JSON.stringify(invocation)},
    {is_user:false,extra:{tool_invocations:invocation},mes:details},
    {role:'assistant',content:tool},{is_user:false,mes:tool+fakeTag},
    {role:'assistant',content:[{type:'thinking',text:'思考'}, {type:'tool_use',text:'工具城'}]},
    {is_user:false,mes:'...',extra:{reasoning:'只完成了思考'}},
  ];
  for (const row of intermediary) assert.equal(readStoryFloor(row),null,JSON.stringify(row));
  for (const mes of [trueTag,narrative,trueTag+narrative]) {
    assert.equal(readStoryFloor({is_user:false,extra:{tool_calls:invocation},mes:tool+mes}).text,mes);
    assert.equal(readStoryFloor({role:'assistant',content:[{type:'tool_result',text:'工具城'},{type:'text',text:mes}]}).text,mes);
  }
  assert.equal(readStoryFloor({role:'user',content:'我想讨论 '+tool}).text,'我想讨论 '+tool);
  assert.equal(readStoryFloor({role:'assistant',tool_calls:[],content:narrative}).text,narrative);
  assert.equal(readStoryFloor({role:'ai',content:'<tool_call name="lookup"/>'+narrative}).text,narrative);
});

test('工具楼不挤占四类抓词的历史深度、本人近期语义或角色历史，并保留宿主楼号', async () => {
  const engine = createBaselineEngine(JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url))));
  const chat = [{is_user:true,mes:'玩家启程'}, {is_user:false,mes:'上一幕'+trueTag},
    {role:'tool',content:trueTag+fakeTag,extra:{memory:'工具城摘要'}},
    {is_user:false,mes:tool+trueTag+narrative,extra:{display_text:details+narrative}},
    {is_user:false,mes:tool,extra:{tool_invocations:invocation}},
    {is_user:true,mes:'继续'}];
  for (const layer of ['EX','IN','TN','EV']) {
    const entries=engine.collectChannelEntries(chat,layer,2,'normal',{});
    assert.deepEqual(entries.map(e=>e.messageIndex),layer==='TN'?[5,3,1]:[5,3]);
    assert.doesNotMatch(entries.map(e=>e.text).join(''),/工具城|伪动向/);
    const prose=engine.collectChannelEntries(chat,layer,2,'normal',{channelTags:{[layer]:{priority:[]}}});
    assert.deepEqual(prose.map(e=>e.messageIndex),[5,3,1]);
    assert.doesNotMatch(prose.map(e=>e.text).join(''),/工具城|伪动向/);
  }
  const floors=semanticFloorContext({settings:{preSendRecentFloors:2},chat,userIdx:5,freeCalendar:true});
  assert.deepEqual(floors.texts,['[第2楼 · 正文] 上一幕','[第4楼 · 正文] '+narrative]);
  assert.equal(floors.stageTime,'');
  assert.doesNotMatch(floors.texts.join(''),/工具城|伪动向/);
  const {slots}=await postReplyMaterials({chat,floorIndex:3,castState:{},anchors:[]});
  assert.match(slots.public_scene,/她在站前撑起伞/);
  assert.doesNotMatch(Object.values(slots).join(''),/上一幕/);
  assert.doesNotMatch(Object.values(slots).join(''),/工具城|伪动向/);
});

test('角色副接口跳过末尾工具楼，只读真正文，追加角色结果后保留工具参数及另一右滑分支', async () => {
  const raw = tool+narrative;
  const ctx={chatId:'story',chat:[{is_user:true,mes:'出发'}, {is_user:false,mes:raw,swipe_id:1,swipes:['其他分支',raw]},
    {role:'tool',content:'工具城'}], ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'cast'}]}};
  const calls=[];
  const extractor=createSubApiCastExtractor({getContext:()=>ctx, getStore:()=>({read:()=>({livingJapanSettings:{
    castSourceMode:'sub_api',subApiBindings:{postReplyCast:'st_profile:cast'}}})}),tracker:{getState:()=>({}),
    readActiveCharacters:async()=>({anchoredCharacters:[]})},customSender:req=>{
    calls.push(req.messages);return {content:'<ljworld_cast>葵 | 在场 | 同行</ljworld_cast>'};
  }});
  assert.equal((await extractor.extractForLatestFloor({explicitFloorIndex:2})).status,'no_assistant_floor');
  const result=await extractor.extractForLatestFloor();
  assert.equal(result.floorIndex,1);
  assert.equal(result.status,'updated');
  assert.equal(calls.length,1);
  assert.match(JSON.stringify(calls),/她在站前/);
  assert.doesNotMatch(JSON.stringify(calls),/工具城|伪动向/);
  assert.ok(ctx.chat[1].mes.startsWith(raw+'\n'));
  assert.deepEqual(ctx.chat[1].swipes,['其他分支',ctx.chat[1].mes]);
  const parts=[{type:'tool_use',text:fakeTag},{type:'text',text:narrative}];
  const row={role:'assistant',content:parts};
  upsertFloorMessageCastTag(row,'<ljworld_cast>葵 | 在场</ljworld_cast>');
  assert.equal(row.content[0],parts[0]);
  assert.equal(row.content[1].text,narrative+'\n<ljworld_cast>葵 | 在场</ljworld_cast>');
  const history=[row,{role:'assistant',content:tool},{role:'tool',content:fakeTag}];
  assert.equal(trimHistoricalCastTagsFromMessages(history,0,{stripAll:true}),1);
  assert.equal(history[0].content[0],parts[0]);
  assert.equal(history[0].content[1].text,narrative);
  assert.equal(history[1].content,tool);
});
