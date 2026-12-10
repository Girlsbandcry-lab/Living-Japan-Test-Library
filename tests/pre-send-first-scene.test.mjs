import assert from 'node:assert/strict';
import test from 'node:test';
import {createPreSendFastSemanticController} from '../src/cast-sub-api-runtime.js';
import {hasEstablishedTimeLoc, semanticFloorContext} from '../src/pre-send-semantic.js';

const player = text => ({is_user:true,mes:text});
const reply = text => ({is_user:false,mes:text});
const card = '<time_loc>Time：灰潮第三钟\nLocation：塔门</time_loc>';
const start = player('选择港口开场。');
const current = player('明早出发。');

test('发前迟到回包不能更新场景、缓存和步频，诊断绑定原聊天及角色', async t => {
  for (const mutate of [
    ctx => {ctx.chatId = '另一个聊天';}, ctx => {ctx.characterId++;}, ctx => {ctx.chat.pop();},
    ctx => {ctx.chat[3] = {...ctx.chat[3]};}, ctx => {ctx.chat[3].swipe_id = 1;},
    ctx => {ctx.chat[2].swipe_id = 1;},
    (ctx,control) => {ctx.chat[2].swipe_id=1;control.cancelIfTargetChanged();ctx.chat[2].swipe_id=0;},
    ctx => {ctx.chat[3].mes[0].text = '修改过的玩家原句';}
  ]) {
    const chat = [reply('开场'),start,reply(card),player([{type:'text',text:'去城里。'}])];
    const ctx = {chatId:'同名聊天',characterId:0,chat,
      ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'sem'}]}};
    const diagnostics = [];
    const control = createPreSendFastSemanticController({getContext:()=>ctx,onDiagnostic:e=>diagnostics.push(e)});
    t.after(()=>control.destroy());
    const started = Promise.withResolvers(), response = Promise.withResolvers();
    const options = {chat:structuredClone(chat),userMessageConfirmed:true,settings:{preSendSemanticMode:'light',
      preSendSemanticTrigger:'always',subApiBindings:{fuzzyTimePlace:'st_profile:sem'}}};
    const run = control.runPreSend({...options,senderOverride:()=>{started.resolve();return response.promise;}});
    await started.promise;
    mutate(ctx,control);
    response.resolve({content:'=== FAST_SEMANTIC ===\n折算天气: 晴\n时间跨度信号: slow\n=== END ==='});
    const outcome = await run;
    assert.equal(outcome.status,'stale_floor');
    assert.equal(outcome.augmentedChat,undefined);
    assert.equal(outcome.preSendPace,undefined);
    assert.equal(control.getLastDiagnostics(),null);
    assert.equal(diagnostics.length,1);
    assert.equal(diagnostics[0].chatId,'同名聊天');
    assert.equal(diagnostics[0].code,'stale_ticket');
    assert.match(diagnostics[0].owner,/character/u);
    ctx.chatId='同名聊天';ctx.characterId=0;ctx.chat=structuredClone(options.chat);
    assert.equal((await control.runPreSend({...options,requestType:'regenerate'})).status,'cache_miss');
  }
});


test('轻语义须在玩家与 AI 正文完成首栏后开启，开场、冒写、隐层与未结束的栏均无效', () => {
  const menu = reply('请选择开场线'), scene = reply(card);
  for (const history of [
    [], [menu], [scene], [scene,start], [menu,scene], [menu,start,player(card)], [menu,start,reply('Location：塔门')],
    [menu,start,reply('<time_loc> </time_loc><time_loc>Epigraph：雨落山间</time_loc>')],
    [menu,start,reply('<time_loc>Time：尚在生成')], [menu,start,reply('<time_loc-preview>草稿</time_loc>')],
    [menu,start,{...scene,extra:{isHidden:true}}],
    [menu,start,{role:'tool',content:card}], [menu,start,reply('<tool_call>'+card+'</tool_call>走到桥边。')],
    [menu,start,reply('他走到门边。<reasoning>'+card+'</reasoning><!--'+card+'-->')],
    [menu,start,reply('<ljworld_cast_rule>'+card+'</ljworld_cast_rule>')],
    [menu,start,{is_user:false,mes:'真实文字',swipe_id:0,swipes:['真实文字',card],extra:{display_text:card}}],
  ]) assert.equal(hasEstablishedTimeLoc([...history,current], history.length),false,JSON.stringify(history));
  assert.equal(hasEstablishedTimeLoc([menu,start,current,scene],2),false);
  assert.equal(hasEstablishedTimeLoc([menu,start,{role:'tool',content:card},reply('<tool_call>查询</tool_call>'+card),current],4),true);
});

test('空字段和排版空白不能开放首栏，单项实况和没有标准字段名的自由历法都能开启', () => {
  const eligible = body => hasEstablishedTimeLoc([start,reply('<time_loc>'+body+'</time_loc>'),current],2);
  for (const blank of ['Time：\nLocation：\nWeather：','<br />&nbsp;','Time：&nbsp;<br>地点：&#160;']) {
    assert.equal(eligible(blank),false,blank);
  }
  for (const scene of ['Time：\nLocation：港口\nWeather：','蓝月历 星卫一更','Time：<br>灰潮第三钟']) {
    assert.equal(eligible(scene),true,scene);
  }
});

test('回看跳过无实栏 0 楼，保留真实开场；0 楼窗口设置仍能读取最近已确认的自由时名', () => {
  const recent = (greeting, depth) => {
    const chat = [reply(greeting),start,reply(card+'她等在门边。'),reply('后来钟声响了。'),current];
    return semanticFloorContext({chat,userIdx:4,freeCalendar:true,settings:{preSendRecentFloors:depth}});
  };
  const fake = '开场菜单<!--'+card+'-->';
  assert.deepEqual(recent(fake,5).texts, ['[第2楼 · 玩家] 选择港口开场。','[第3楼 · 正文] 她等在门边。','[第4楼 · 正文] 后来钟声响了。']);
  assert.equal(recent(card+'旧港正文',5).texts[0],'[第1楼 · 正文] 旧港正文');
  assert.deepEqual(recent(fake,0),{texts:[],cards:['Time：灰潮第三钟\nLocation：塔门'],stageTime:'灰潮第三钟',lastLocation:'塔门'});
});

test('首轮、始终发包、自定历法与原句重试均先守门，撤掉首栏后不使用之前的缓存', async t => {
  const packets = [];
  let candidates = 0, bindings = 0;
  const ctx = {chatId:'first-scene', ConnectionManagerRequestService:{
    getSupportedProfiles:()=>{bindings++;return [{id:'sem'}];},
  }};
  const controller = createPreSendFastSemanticController({document:null, getContext:()=>ctx,
    getCatalog:()=>{candidates++;return null;},
    customSender:p=>{packets.push(p);return {content:'=== FAST_SEMANTIC ===\n折算天气: 晴\n=== END ==='};},
  });
  t.after(()=>controller.destroy());
  const run = (chat, requestType='normal')=>controller.runPreSend({
    chat, requestType, userMessageConfirmed:true, engine:{data:{workCalendarBase:'free'}},
    settings:{preSendSemanticMode:'light',preSendSemanticTrigger:'always',subApiBindings:{fuzzyTimePlace:'st_profile:sem'}},
  });
  const scene = reply(card);
  for (const chat of [[scene,current], [reply('请选择'),start,{role:'tool',content:card},current]]) {
    const result = await run(chat);
    assert.equal(result.status,'awaiting_first_time_loc');
    assert.equal(result.diagnostics.latencyMs,0);
    assert.equal(controller.isRunning(),false);
  }
  assert.deepEqual([bindings,candidates,packets.length],[0,0,0]);
  const history = [reply('开场菜单'),start,scene,current];
  assert.equal((await run(history)).status,'applied');
  assert.equal((await run([...history,reply('后续正文')],'swipe')).cached,true);
  history[2] = reply('回退到尚无首栏的分支');
  for (const kind of ['swipe','regenerate','continue']) {
    assert.equal((await run([...history,scene],kind)).status,'awaiting_first_time_loc');
  }
  assert.equal(packets.length,1);
  assert.equal(candidates,1);
});

test('新开场接替在途旧轮时，最终诊断保留新轮等待首栏的状态', async t => {
  let signalStarted;
  const started = new Promise(resolve => {signalStarted = resolve;});
  const controller = createPreSendFastSemanticController({document:null,
    getContext:()=>({chatId:'reset',ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'sem'}]}}),
    customSender:({signal})=>new Promise((resolve,reject)=>{
      signalStarted();
      signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
    }),
  });
  t.after(()=>controller.destroy());
  const run = chat => controller.runPreSend({chat,userMessageConfirmed:true,
    settings:{preSendSemanticMode:'light',preSendSemanticTrigger:'always',subApiBindings:{fuzzyTimePlace:'st_profile:sem'}}});
  const old = run([start,reply(card),current]);
  await started;
  assert.equal((await run([reply('新的开场'),current])).status,'awaiting_first_time_loc');
  assert.equal((await old).status,'superseded');
  assert.equal(controller.getLastDiagnostics().status,'awaiting_first_time_loc');
});
