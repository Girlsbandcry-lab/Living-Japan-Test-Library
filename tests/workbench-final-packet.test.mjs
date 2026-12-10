import assert from 'node:assert/strict';
import test from 'node:test';
import {createWorkbenchPacketSource,sendIndependentCopilotRequest} from '../src/workbench-copilot.js';
import {captureWorkbenchRequest} from '../src/workbench-request.js';

test('作者参谋的最终请求带本板块完整分类目录，已有地点按现名显示，切片批次和普通侧聊不附分类树', () => {
  const exact='夜场乐队及唱片交换活动可用的演出场馆（作者自建细类）';
  const empty='尚未撰写正文的露天场馆';
  const categories={music:{id:'music',name:exact,layer:'IN',expansionTag:'看演出'},empty:{id:'empty',name:empty,layer:'EX'}};
  const draft={packKind:'standalone-board',mapId:'other',places:[{id:'shop',name:'红星',typeId:'music',type:'过时类型'}]};
  const bridge={board:{id:'other'},engine:{data:{materialLibrary:{categories}}}};
  const state={checklist:[{kind:'PLACE',name:'白鲸亭'},{kind:'SLICE',name:'夜里'}],targetNodeForAi:'shop',batchSize:1};
  const make=createWorkbenchPacketSource();
  const batch=captureWorkbenchRequest('batch',state,draft,{bridge});
  const send=(snapshot,options)=>make(snapshot,options).text;
  const place=send(batch,{batchRows:batch.input.checklist.slice(0,1)});
  for (const match of [exact,empty,'红星（'+exact+'）']) assert.ok(place.includes(match),match);
  assert.doesNotMatch(place,/过时类型|看演出|24小时连锁便利店/u);
  assert.ok(!send(batch,{batchRows:batch.input.checklist.slice(1)}).includes(empty));
  assert.ok(!send(captureWorkbenchRequest('discussion',state,draft,{bridge,userMessage:'讨论故事背景'})).includes(empty));
  assert.ok(send(captureWorkbenchRequest('discussion',state,draft,{bridge,userMessage:'地点分类有哪些？'})).includes(empty));
  const japan=send(captureWorkbenchRequest('discussion',state,{mapId:'japan'}, {taskKind:'place-batch'}));
  assert.match(japan,/社区精品与自家烘焙咖啡馆/u);
});

test('四模式手贴文本、预览、预估和发送使用同一次预设展开；批次与最新问题隔离', async () => {
  let expansions=0;
  const ctx={name1:'作者',name2:'灯塔守夜人',chat:[{is_user:true,mes:'已勾选的主聊现场'}],
    chatCompletionSettings:{prompts:[
      {identifier:'main',content:'预设签 {{roll-one}}',role:'system'},
      {identifier:'chatHistory',marker:true},
      {identifier:'tail',content:'预设尾 {{lastUserMessage}}',role:'assistant'}]},
    substituteParams(text){return text.includes('{{roll-one}}') ? text.replace('{{roll-one}}',String(++expansions)) : text;}};
  const settings={subApiPresets:[{id:'test',mode:'custom_direct',promptPostprocess:'default',presetFrame:{mode:'live'}}],
    subApiBindings:{authorWorkbench:'custom:test'},subApiPersonaEnabled:true,subApiPersona:'准确简练的作者口吻。'};
  const make=createWorkbenchPacketSource();
  for (const mode of ['survey','batch','discussion','summary']) {
    const input={draft:{title:'夜行记'},customIdea:'保留星图',worldNotes:'工程基调',stageProseStyle:'独立白描',
      themes:['夜航'],userMessage:'当前问题',chatHistory:[{role:'user',text:'已讨论的码头'}],
      spatialTitles:['河港'],checklist:[{kind:'PLACE',name:'第一批站台'},{kind:'PLACE',name:'第二批书屋'}]};
    const request={mode,includeStory:true,profileId:'custom:test',batchSize:1,input};
    const opts={context:ctx,settings,availablePacks:[{category:'local',id:'q',title:'附近港口目录'}]};
    const before=expansions;
    const preview=make(request,opts);
    assert.equal(expansions,before+1);
    const copied=make({...request,input:structuredClone(input)},opts);
    assert.strictEqual(copied,preview);
    assert.equal(preview.text,preview.messages.map(m=>m.content).join('\n\n'));
    for(const expected of ['预设签 '+(before+1),'准确简练的作者口吻。','工程基调','独立白描','已勾选的主聊现场'])
      assert.ok(preview.text.includes(expected),mode+' '+expected);
    if(mode==='batch') {
      assert.ok(preview.text.includes('第一批站台'));
      assert.ok(!preview.text.includes('第二批书屋'));
    }
    assert.equal(preview.messages.at(-1).content.trim(),mode==='discussion'?'预设尾 当前问题':'预设尾');
    let transmitted;
    await sendIndependentCopilotRequest({context:ctx,settings,profileId:'custom:test',
      messages:preview.messages,preparedMessages:preview.messages,customSender:packet=>{transmitted=packet.messages;return '收到';}});
    assert.deepEqual(transmitted,preview.messages);
    assert.equal(expansions,before+1);
    const changed=make({...request,includeStory:false},opts);
    assert.doesNotMatch(changed.text,/已勾选的主聊现场|<story_excerpt>/u);
    assert.equal(expansions,before+2);
  }
});

test('离线可复制，原绑定的预设失效会提示，选中主聊发生编辑后重做预览', () => {
  const request={mode:'discussion',includeStory:true,input:{draft:{title:'渡船'},userMessage:'何时开门'}};
  const context={chat:[{is_user:true,mes:'原文一'}]};
  const packet=createWorkbenchPacketSource();
  assert.match(packet(request,{context}).text,/原文一/u);
  context.chat[0].mes='改过的原文二';
  const revised=packet(request,{context});
  assert.doesNotMatch(revised.text,/原文一/u);
  assert.match(revised.text,/改过的原文二/u);
  assert.throws(()=>packet({...request,profileId:'custom:已移除'},{context,settings:{subApiPresets:[]}}));
});

test('关闭、异常旧开关或从规则删除摘录宏时，两次预览都不读取主聊天字段', () => {
  const packet=createWorkbenchPacketSource();
  const context={get chat(){ throw Error('未选摘录却读了主聊天'); }};
  const request={mode:'discussion',input:{draft:{title:'讲堂'},userMessage:'下一条'}};
  for(const includeStory of [false,undefined,'false','true',1]) {
    assert.doesNotThrow(()=>packet({...request,includeStory},{context}));
  }
  const settings={taskSystemPrompts:{workbenchDiscussion:'遵循现有目录。\n{{候选空间目录}}'}};
  for(let i=0;i<2;i++) assert.doesNotThrow(()=>packet({...request,includeStory:true},{context,settings}));
});
