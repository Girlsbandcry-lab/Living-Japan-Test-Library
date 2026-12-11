import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { createSession } from '../src/session.js';
import { createBoardRuntime } from '../src/board-runtime.js';
import { modernTimeRule, modernTimeTitle, stageTimeRule, stageTimeTitle, timeLocTemplates } from '../src/companion-time-loc.js';
import { injectionGuardKind } from '../src/guard-diagnostics.js';
import { birdGuards } from '../src/bird-guard-copy.js';
import { storyDateDiagnosticText } from '../ui/diagnostics.js';
import { readStoryClock } from '../src/story-time-nodes.js';
import { cleanInjectedEntriesFromBoundCharacterBook, inspectCastEnvironmentReadiness, injectCompanionEntriesIntoBoundCharacterBook } from '../src/companion-worldbook.js';
import { clearAllAnchorsFromPrimaryWorldbook, saveAnchorsToCharacterPrimaryWorldbook } from '../src/cast-anchor-planner.js';

const date = { month: 4, day: 3 };
const full = { channels:{ TN:{ state:{ date } } }, placeMatch:{ directPlaceIds:['shop'] } };

test('巡检按公历月日与时刻分别提醒，自由历法保留地点和宏故障提醒', () => {
  const clock = {hour:16,minute:15,minutes:975};
  const make = (state, extra) => ({ channels:{TN:{state}}, placeMatch:full.placeMatch, ...extra });
  const classify = diagnostics => injectionGuardKind({status:'expanded',diagnostics});
  const clockOnly = make({clockEndpoint:clock});
  assert.equal(classify(clockOnly),'missing-month-day');
  for (const [word, expected] of [['下午','missing-time'],['深夜','missing-time'],['下午四点','missing-month-day'],['下午三点一刻～四点半','missing-month-day']]) {
    const timeRange = readStoryClock(word);
    assert.equal(classify(make({timeRange,clockEndpoint:timeRange.endPoint})),expected,word);
  }
  const oldPeriod = {hour:15,minute:0,minutes:900};
  assert.equal(classify(make({clockEndpoint:oldPeriod,timeRange:{raw:'下午',endPoint:oldPeriod}})),'missing-time');
  assert.equal(classify(make({timeRange:{endPoint:{hour:0,minute:0}}})),'missing-month-day');
  assert.equal(classify(make({date:{month:4,day:null,monthPart:0},clockEndpoint:clock})),'missing-month-day');
  assert.equal(classify(make({clockEndpoint:clock},{placeMatch:{directPlaceIds:[]}})),'missing-month-day');
  assert.equal(classify(make({date,clockEndpoint:clock})),'none');
  assert.equal(classify(make({date:{year:2026,...date},clockEndpoint:clock})),'none');
  assert.equal(classify(make({date:{month:4,day:null}})),'none');
  assert.match(birdGuards['missing-month-day'].speech,/读到了时刻，但还缺公历月日/);
  assert.match(storyDateDiagnosticText(clockOnly,'actual'),/已读到时刻.*缺公历月日/);
  assert.match(storyDateDiagnosticText(make({date:{month:4,day:null},clockEndpoint:clock}),'actual'),/4月.*未指定.*具体日/);
  const stage = make({clockEndpoint:clock},{calendarMode:'stage'});
  assert.equal(classify(stage),'none');
  assert.match(storyDateDiagnosticText(stage,'actual'),/舞台历法/);
  assert.equal(classify({...stage,placeMatch:{}}),'missing-place');
  assert.equal(classify({...stage,placeMatch:{stopReason:'ambiguous_named_place'}}),'ambiguous-place');
  assert.equal(injectionGuardKind({status:'macro_dropped',diagnostics:stage}),'dropped-macro');
});

test('巡检按本轮实际展开快照判定六种提醒、普通地点、通用场所和四类重名', () => {
  const classify = d => injectionGuardKind({ status:'expanded', diagnostics:d });
  assert.equal(injectionGuardKind({status:'macro_not_expanded',diagnostics:full}), 'missing-macro');
  assert.equal(injectionGuardKind({status:'macro_dropped',diagnostics:full}), 'dropped-macro');
  assert.equal(classify({}), 'missing-both');
  assert.equal(classify({placeMatch:full.placeMatch}), 'missing-time');
  assert.equal(classify({restoredStoryState:{date}}), 'missing-place');
  assert.equal(classify(full), 'none');
  for (const reason of ['administrative_context_missing','administrative_context_ambiguous','administrative_context_mismatch','ambiguous_named_place']) {
    assert.equal(classify({placeMatch:{stopReason:reason}}), reason === 'administrative_context_missing' ? 'missing-both' : 'ambiguous-place');
    assert.equal(classify({placeMatch:{administrativeRejections:[{reason}]},restoredStoryState:{date}}), 'ambiguous-place');
  }
  const generic = { selected:[{genericFallback:true}] };
  assert.equal(classify({materialPipeline:generic}), 'missing-time');
  assert.equal(classify({materialPipeline:generic, restoredStoryState:{date}}), 'none');
  assert.equal(classify({materialPipeline:{keywordMatches:generic.selected}}), 'missing-both');
  assert.equal(classify({channels:full.channels,livingAreaExpansion:{directPlaceIds:['ward']}}), 'none');
});

async function host({ modern = true, legacyMode = false, inspectWorldbook = null, board } = {}) {
  const callbacks = new Map(), calls = [], notices = [], guardFloors = [];
  const eventTypes = Object.fromEntries(['GENERATION_AFTER_COMMANDS','GENERATION_ENDED','GENERATION_STOPPED','GENERATE_AFTER_DATA','MESSAGE_RECEIVED','CHAT_CHANGED'].map(n=>[n,n]));
  const model = {diagnostics:full, enabled:true, prompt:'从公园散步回来。', runs:0};
  let macro;
  const context = {
    chat:[], eventTypes, powerUserSettings:{ experimental_macro_engine:!legacyMode },
    eventSource:{ on:(n,cb)=>callbacks.set(n,cb), off:n=>callbacks.delete(n) },
    registerMacro:(name,fn)=>{calls.push('register-old'); macro=fn;},
    unregisterMacro:()=>{calls.push('unregister-old');},
  };
  if (modern) context.macros = {
    register(name,spec) { calls.push('register-new'); macro=spec.handler; },
    registry:{unregisterMacro:()=>calls.push('unregister-new')},
  };
  const engine = {
    data:createBoardRuntime({macroName:'livingjapan',settingsKey:'settings',packages:[],regionPackageMode:true,
      layerOrder:[],defaultSettings:{},defaultUIPreferences:{}}, board),
    normalizeSettings:()=>({masterEnabled:model.enabled,diagnostics:model.detailed!==false}), normalizeUIPreferences:()=>({}),normalizeTextOverrides:()=>({}),
    requestGate:type=>({allowed:['normal','continue','swipe','regenerate'].includes(type)}),
    runEngine:()=>{
      model.runs++;
      if (model.reject) throw new Error('本次读取错误');
      return {prompt:model.prompt,packageIds:['p1'],diagnostics:model.diagnostics};
    },
  };
  const session = createSession({ engine, context, inspectWorldbook, store:{read:()=>({})}, onChange:event=>{
    if (event.type==='generation-guard') {
      notices.push(event.guardKind);
      guardFloors.push(event.guardFloor);
    }
  }});
  await session.start();
  const emit = (name,...args) => callbacks.get(name)(...args);
  const start = (...args) => emit('GENERATION_AFTER_COMMANDS',...args);
  const send = (value=macro()) => emit('GENERATE_AFTER_DATA',{messages:[{content:[{text:value}]}]});
  const end = async() => { emit('GENERATION_ENDED',1); await delay(4); };
  const received = () => {
    context.chat.push({is_user:false,mes:'本次正文'});
    return emit('MESSAGE_RECEIVED',context.chat.length - 1,'normal');
  };
  return {session,context,model,calls,notices,guardFloors,emit,start,send,received,end,macro:()=>macro(),record:session.runtime.getLastActualInjection};
}

test('实发巡检使用本轮激活的历法，未激活和上一轮的书不影响板块默认', async () => {
  const stage={comment:stageTimeTitle,content:stageTimeRule}, modern={comment:modernTimeTitle,content:modernTimeRule};
  for (const [board,defaultMode] of [[undefined,'modern'],[{id:'modern-korea',period:'现代'},'modern'],[{id:'history-han',period:'历史'},'stage']]) {
    const h=await host({board});
    h.model.diagnostics={placeMatch:full.placeMatch,restoredStoryState:{clockEndpoint:{hour:16,minute:15}}};
    for (const [entries,mode] of [[[modern,stage],'stage'],[[modern],'modern'],[[{...stage,disable:true}],defaultMode],[[],defaultMode]]) {
      await h.start();
      h.emit('WORLDINFO_ENTRIES_LOADED',{characterLore:[stage]});
      const expanded=h.macro();
      h.emit('WORLD_INFO_ACTIVATED',entries);
      h.send(expanded); h.received(); await h.end();
      assert.equal(h.record().diagnostics.calendarMode,mode);
      assert.equal(h.notices.at(-1),mode==='stage' ? 'none' : 'missing-month-day');
    }
    h.session.stop();
  }
});

test('启用自由历法作品时只替换本次宿主扫描的内置时间规则，停用后自动恢复', async () => {
  const h = await host();
  const originals = ['modern_minimal','modern_epigraph'].map((mode, uid) => ({
    world:'舞台书', uid, ...{comment:timeLocTemplates[mode].title,content:timeLocTemplates[mode].content},
  }));
  const edited = {...originals[0],uid:7,content:originals[0].content + '\n作者自己的要求。'};
  try {
    for (const base of ['free','gregorian']) {
      h.session.engine.data.workCalendarBase = base;
      await h.start();
      const sources = {characterLore:[...originals,edited]};
      h.emit('WORLDINFO_ENTRIES_LOADED',sources);
      assert.deepEqual(sources.characterLore.slice(0,2).map(row=>row.content),
        (base==='free'?['stage_minimal','stage_epigraph']:['modern_minimal','modern_epigraph']).map(mode=>timeLocTemplates[mode].content));
      assert.equal(sources.characterLore[2],edited);
      h.emit('WORLD_INFO_ACTIVATED',sources.characterLore);
      h.send(); h.received(); await h.end();
      assert.equal(h.record().diagnostics.calendarMode,base==='free'?'stage':'modern');
    }
  } finally {h.session.stop();}
});

test('酒馆抽出题记后，按本轮实际激活的书与条目识别历法', async () => {
  const h = await host();
  const row = (mode, world) => ({
    world, uid:0, comment:timeLocTemplates[mode].title, content:timeLocTemplates[mode].content,
  });
  const stage = row('stage_epigraph','舞台书'), modern = row('modern_epigraph','公历书');
  const edited = {...stage, world:'作者书', content:stage.content + '\n作者自定日期规则。'};
  h.model.diagnostics={placeMatch:full.placeMatch,restoredStoryState:{clockEndpoint:{hour:16,minute:15}}};
  for (const [activated, expected] of [[stage,'stage'],[modern,'modern'],[edited,'modern']]) {
    await h.start();
    h.emit('WORLDINFO_ENTRIES_LOADED',{characterLore:[stage, edited], personaLore:[modern]});
    const rendered = activated.content.replace(/\{\{random::([^}]+)\}\}/u, (_, pool) => pool.split('::')[0]);
    assert.notEqual(rendered, activated.content);
    const expanded = h.macro();
    h.emit('WORLD_INFO_ACTIVATED',[{...activated,content:rendered}]);
    h.send(expanded); h.received(); await h.end();
    assert.equal(h.record().diagnostics.calendarMode,expected);
    assert.equal(h.notices.at(-1),expected === 'stage' ? 'none' : 'missing-month-day');
  }
  h.session.stop();
});

test('发信时四种上一版注入模板沿用各自历法并获得活动行，手改和封存原条目保留', async () => {
  const previous = JSON.parse(await readFile(new URL('./fixtures/time-loc-before-activity.json',import.meta.url),'utf8'));
  const shipped = JSON.parse(await readFile(new URL('../data/【Living Japan】世界书_自带时间地点栏和展开宏位置.json',import.meta.url),'utf8'));
  const h = await host();
  try {
    h.session.engine.data.workCalendarBase = 'gregorian';
    await h.start();
    const modes = Object.keys(previous);
    const oldRows = modes.map((mode,uid)=>({...previous[mode],world:'角色书',uid}));
    const edited = {...oldRows[0],content:oldRows[0].content+'。'};
    const keep = [edited,shipped.entries[0],shipped.entries[2],{...oldRows[1],disable:true}];
    const rows = [...oldRows,...keep];
    h.emit('WORLDINFO_ENTRIES_LOADED',{characterLore:rows});
    for (const [index,mode] of modes.entries()) {
      assert.match(rows[index].content,/Activity：/u);
      assert.equal(rows[index].content,timeLocTemplates[mode].content);
      assert.equal(oldRows[index].content,previous[mode].content);
      assert.equal(rows[index].uid,oldRows[index].uid);
    }
    assert.deepEqual(rows.slice(modes.length),keep);
  } finally {h.session.stop();}
});

test('巡检计楼只数新落地的正文，同楼重写、复查和工具回执保持原数', async () => {
  const h=await host();
  await h.start(); h.send('未展开');
  h.context.chat.push({is_user:true,mes:'继续走'},{role:'tool',content:'天气回执'});
  h.emit('MESSAGE_RECEIVED',1,'normal');
  h.received(); h.emit('MESSAGE_RECEIVED',2,'normal');
  await h.end();
  assert.deepEqual(h.guardFloors,[1]);
  await h.session.runtime.refreshWorldbookGuard({repaired:true,readiness:{macroState:'present'}});
  assert.deepEqual(h.guardFloors,[1,1]);
  for (const type of ['continue','swipe','regenerate']) {
    await h.start(type); h.send();
    const row=h.context.chat[2]; row.mes+='新正文';
    if (type==='swipe') row.swipe_id=1;
    h.emit('MESSAGE_RECEIVED',2,type); await h.end();
    assert.equal(h.guardFloors.at(-1),1);
  }
  await h.start(); h.send(); h.received(); await h.end();
  assert.equal(h.guardFloors.at(-1),2);
  h.emit('CHAT_CHANGED');
  await h.start(); h.send(); h.received(); await h.end();
  assert.equal(h.guardFloors.at(-1),1);
  h.session.stop();
});

test('绑定角色书补入后立即按宿主当前发言卡和前置槽核对，单次保存、读回不齐会报错', async () => {
  const books = new Map([['active',{entries:{}}], ['other',{entries:{0:{content:'{{livingjapan}}',position:0}}}]]);
  const speaker = {avatar:'a.png',data:{extensions:{world:'active',extra_worlds:['other']}}};
  const second = {avatar:'b.png',data:{extensions:{world:'other'}}};
  const order = [{identifier:'worldInfoBefore',enabled:true}];
  let writes = 0;
  const ctx = {
    groupId:'g',groups:[{id:'g',members:['b.png','a.png']}],characterId:0,characters:[speaker,second],
    mainApi:'openai', chatCompletionSettings:{prompt_order:[{character_id:100001,order}]},
    extensionSettings:{world_info:{}}, getWorldInfoNames:()=>[...books.keys()],
    loadWorldInfo:async n=>structuredClone(books.get(n)),saveWorldInfo:async(n,data)=>{ writes++;books.set(n,structuredClone(data)); },
  };
  const inspect = () => inspectCastEnvironmentReadiness(ctx,{doc:null});
  assert.equal((await inspect()).macroState,'bound-inactive');
  ctx.groups[0].members=['a.png'];
  assert.equal((await inspect()).macroState,'absent');
  ctx.extensionSettings.world_info.charLore=[{name:'a',extraBooks:['other']}];
  assert.equal((await inspect()).macroBook,'other');
  ctx.extensionSettings.world_info.charLore=[];
  await injectCompanionEntriesIntoBoundCharacterBook(ctx,{doc:null});
  assert.equal(writes,1);assert.equal(Object.keys(books.get('active').entries).length,3);
  assert.equal((await inspect()).macroState,'present');
  order[0].enabled=false;
  assert.equal((await inspect()).macroState,'slot-closed');
  books.get('active').entries[77]={content:'{{livingjapan}}',position:4};
  assert.equal((await inspect()).macroState,'present');
  books.set('active',{entries:{}});ctx.saveWorldInfo=async()=>{};
  await assert.rejects(injectCompanionEntriesIntoBoundCharacterBook(ctx,{doc:null}),/酒馆回读/);
  books.set('active',{entries:[]});
  await assert.rejects(injectCompanionEntriesIntoBoundCharacterBook(ctx,{doc:null}),/停止写入/);
  books.set('active',{entries:{0:{comment:'保留无 UID 条目'},2:{uid:1,comment:'保留异号条目'}}});
  ctx.saveWorldInfo=async(n,data)=>books.set(n,structuredClone(data));
  await injectCompanionEntriesIntoBoundCharacterBook(ctx,{doc:null});
  const kept=books.get('active').entries;
  assert.equal(kept[0].comment,'保留无 UID 条目');assert.equal(kept[2].comment,'保留异号条目');
  assert.deepEqual(Object.keys(kept),['0','2','3','4','5']);
});

test('修好绑定书只清除过期的山雀提醒，保留历史实发结果，迟到的检查不会串到另一个聊天', async () => {
  let state = 'absent', deferred;
  const h = await host({inspectWorldbook:async()=>state === 'wait' ? new Promise(resolve=>{deferred=resolve;}) : {macroState:state}});
  const runtime=h.session.runtime;
  await h.start();h.send('普通请求');h.received();await h.end();
  assert.equal(runtime.getGuardKind(),'macro-entry-absent');
  await runtime.refreshWorldbookGuard({repaired:true,readiness:{macroState:'present'}});
  assert.equal(runtime.getGuardKind(),'none');
  assert.equal(h.record().status,'macro_not_expanded');
  assert.equal(h.record().diagnostics.worldbookGuard,'macro-entry-absent');
  state='slot-closed';
  await h.start();h.macro();h.send('省略背景');h.received();await h.end();
  assert.equal(h.record().status,'macro_dropped');assert.equal(runtime.getGuardKind(),'macro-slot-closed');
  state='wait';
  await h.start();h.send('普通请求');h.received();await h.end();
  h.emit('CHAT_CHANGED');deferred({macroState:'absent'});await delay(0);
  assert.equal(runtime.getGuardKind(),'none');assert.equal(h.record(),null);
});

test('空展开只在本轮前置槽确认关闭时优先报槽位；正常非空发信不读书，切聊天丢弃旧结果', async () => {
  let checks = 0, state = 'slot-closed', resolveLate;
  const h = await host({inspectWorldbook: async () => {
    checks++;
    return state === 'wait' ? new Promise(resolve => { resolveLate = resolve; }) : {macroState:state};
  }});
  const turn = async () => { await h.start(); h.send(); h.received(); await h.end(); };
  await turn();
  assert.equal(checks, 0);
  h.model.prompt = ''; h.model.diagnostics = {};
  await turn();
  assert.equal(h.record().status, 'expanded');
  assert.equal(h.session.runtime.getGuardKind(), 'macro-slot-closed');
  assert.equal(h.record().diagnostics.worldbookGuard, 'macro-slot-closed');
  state = 'present'; await turn();
  assert.equal(h.session.runtime.getGuardKind(), 'missing-both');
  assert.equal(checks, 2);
  state = 'wait'; await turn();
  h.emit('CHAT_CHANGED'); resolveLate({macroState:'slot-closed'}); await delay(0);
  assert.equal(h.session.runtime.getGuardKind(), 'none');
  assert.equal(h.record(), null);
});

test('手写条目引用宏、时间栏或据点模板时，补入、重写据点及两种清理操作均保留原文', async () => {
  const manual = [
    {uid:1,comment:'写作规则',content:'前文 {{livingjapan}} 后还有作者私设',constant:true,disable:false,displayIndex:8},
    {uid:2,comment:'章节时序',content:'<time_loc> Time：11:00 Location：学校 </time_loc>，这是作者的记录',constant:false,disable:true},
    {uid:3,comment:'参考资料',content:'[角色常驻活动据点] 在本书中还有其他意义',constant:false},
    {uid:4,comment:'自用定位宏',content:'{{ljworldcast}}',constant:true,disable:false},
    {uid:5,comment:'【Living Japan】展开宏&提示词注入位置',content:'{{livingjapan}} 与我修改的其他文字',constant:true,disable:false},
  ];
  let book={entries:Object.fromEntries(manual.map(e=>[e.uid,structuredClone(e)]))};
  const ctx={characterId:0,characters:[{name:'测试卡',data:{extensions:{world:'my'}}}],
    loadWorldInfo:async()=>structuredClone(book),saveWorldInfo:async(n,data)=>{assert.equal(n,'my');book=structuredClone(data);},
    getWorldInfoNames:()=>['my']};
  await injectCompanionEntriesIntoBoundCharacterBook(ctx,{doc:null});
  const save=()=>saveAnchorsToCharacterPrimaryWorldbook({context:ctx,doc:null,characterAnchors:[{name:'测试人',home:{path:'千叶市'}}]});
  await save();await save();
  assert.equal((await clearAllAnchorsFromPrimaryWorldbook({context:ctx})).removed,1);
  await save();
  const fresh=Object.values(book.entries).find(e=>e.livingJapanOwned==='modern_minimal');
  delete fresh.livingJapanOwned; // A prior release's unmarked, canonical time rule.
  assert.equal((await cleanInjectedEntriesFromBoundCharacterBook(ctx,{doc:null})).removedCount,2);
  assert.deepEqual(Object.values(book.entries),manual.map(row => row.uid === 5
    ? {...row,position:0,order:1,ignoreBudget:true} : row));
});

test('成功回包中区分从未调用、被预设截断、正常、空展开以及流式先结束后回执',async()=>{
  const h=await host();
  await h.start();h.send('普通请求');h.received();await h.end();
  assert.equal(h.record().status,'macro_not_expanded');
  await h.start();h.macro();h.send('省略背景的请求');h.received();await h.end();
  assert.equal(h.record().status,'macro_dropped');
  assert.equal(h.record().diagnostics.reason,'macro_expanded_but_dropped');
  assert.deepEqual(h.record().packageIds,['p1']);assert.deepEqual(h.record().diagnostics.channels,full.channels);
  assert.equal(h.record().prompt,'');
  await h.start();h.send();h.emit('GENERATION_ENDED');h.received();await delay(4);
  assert.equal(h.record().status,'expanded');
  h.model.diagnostics={};h.model.prompt='';
  await h.start();h.send();h.received();await h.end();
  assert.equal(h.record().status,'expanded');
  assert.equal(h.model.runs,3);
  assert.deepEqual(h.notices,['missing-macro','dropped-macro','none','missing-both']);
  h.emit('CHAT_CHANGED');assert.equal(h.session.runtime.getGuardKind(),'none');
});

test('两种手动停止顺序、网络失败、流式错误、读取失败、预览、关闭和拒绝均不弹气泡',async()=>{
  const h=await host();
  for(const order of [['GENERATION_ENDED','GENERATION_STOPPED'],['GENERATION_STOPPED','GENERATION_ENDED']]){
    await h.start();h.send();h.received();
    for(const event of order)h.emit(event);
    await delay(4);assert.equal(h.record().status,'aborted_by_user');
  }
  await h.start();h.send();await h.end();assert.equal(h.record().status,'error');
  await h.start();h.send();h.context.streamingProcessor={abortController:{signal:{aborted:true}}};
  h.emit('GENERATION_ENDED');h.received();await delay(4);assert.equal(h.record().status,'error');delete h.context.streamingProcessor;
  h.model.reject=true;await h.start();h.macro();h.emit('GENERATION_STOPPED');assert.equal(h.record().status,'error');
  h.model.reject=false;await h.start('normal',{},true);h.emit('GENERATION_ENDED');await delay(4);
  await h.start('quiet');await h.end();
  h.model.enabled=false;await h.start();h.send();h.received();await h.end();
  assert.deepEqual(h.notices,[]);
});

test('流式发送只等本条消息的成功回执，其他监听器延后处理不会丢掉或提前弹出提醒',async()=>{
  const h=await host();
  h.model.diagnostics={channels:full.channels};
  h.context.chat = Array.from({length:7}, () => ({is_user:false,mes:'旧回复'}));
  h.context.streamingProcessor={isFinished:true,isStopped:false,messageId:7,abortController:{signal:{aborted:false}}};
  await h.start();h.send();h.context.chat.push({is_user:false,mes:'真正的第八楼'});h.emit('GENERATION_ENDED',8);
  await delay(15);assert.deepEqual(h.notices,[]);
  h.emit('MESSAGE_RECEIVED',6,'normal');await delay(4);assert.deepEqual(h.notices,[]);
  h.emit('MESSAGE_RECEIVED',7,'normal');await delay(4);
  assert.equal(h.record().status,'expanded');
  assert.deepEqual(h.notices,['missing-place']);assert.equal(h.model.runs,1);

  await h.start();h.send();h.emit('GENERATION_ENDED',8);await delay(10);
  h.emit('GENERATION_STOPPED');h.emit('MESSAGE_RECEIVED',7,'normal');
  assert.equal(h.record().status,'aborted_by_user');
  assert.deepEqual(h.notices,['missing-place']);
});

test('流式先结束的工具楼既不报警也不算收件，接下来真正的正文才完成当次巡检',async()=>{
  const h=await host();
  h.context.chat.push({is_user:true,mes:'向前走'});
  await h.start();h.send();
  h.context.chat.push({is_user:false,mes:'<tool_call>查询时空</tool_call>',extra:{tool_calls:[{name:'lookup'}]}});
  h.context.streamingProcessor={isFinished:true,messageId:1};
  h.emit('GENERATION_ENDED');
  h.emit('MESSAGE_RECEIVED',1,'normal');
  await delay(4);assert.deepEqual(h.notices,[]);
  h.context.chat.push({role:'tool',content:'工具结果'});
  h.emit('MESSAGE_RECEIVED',2,'normal');
  await delay(4);assert.deepEqual(h.notices,[]);
  h.received();await delay(4);
  assert.equal(h.record().status,'expanded');assert.deepEqual(h.notices,['none']);
});

test('新引擎用原生宏接口，旧宿主与明确启用的旧解析器用各自注册及注销接口',async()=>{
  for(const [options,kind] of [[{},'new'],[{modern:false},'old'],[{legacyMode:true},'old']]){
    const h=await host(options);assert.equal(h.session.runtime.isMacroRegistered(),true);
    h.session.stop();assert.equal(h.session.runtime.isMacroRegistered(),false);
    assert.deepEqual(h.calls,['register-'+kind,'unregister-'+kind]);
  }
});

test('详细诊断按发送开始时的开关留存，重刷与失败照报状态，主动预览独立留全稿',async()=>{
  const h=await host();
  try {
    h.model.diagnostics={...full,channels:{TN:{...(full.channels?.TN||{}),sourceFloor:'匿名排查标记'}},
      restoredStoryState:full.channels.TN.state,materialPipeline:{selected:[{id:'片段标记'}]}};
    await h.start('normal'); const original=h.macro(); h.send(original);h.received();await h.end();
    const first=h.record();assert.equal(first.prompt,original);assert.match(JSON.stringify(first),/匿名排查标记/);
    h.model.detailed=false;
    await h.session.runtime.readSettings();
    assert.deepEqual(h.record(),first);
    await h.start('regenerate');h.model.detailed=true;
    const repeated=h.macro();assert.equal(repeated,original);
    h.send(repeated);h.received();await h.end();
    const basic=h.record();
    assert.equal(basic.status,'expanded');assert.equal(basic.hasPrompt,true);
    assert.equal(basic.diagnostics.detailLevel,'basic');assert.equal(basic.prompt,'');
    assert.deepEqual(basic.diagnostics.restoredStoryState.date,full.channels.TN.state.date);
    assert.equal(h.notices.at(-1),'none');
    assert.doesNotMatch(JSON.stringify(basic),/匿名排查标记|片段标记|从公园散步回来/);
    assert.doesNotMatch(JSON.stringify(h.session.runtime.getLastDiagnostics()),/匿名排查标记|片段标记/);
    h.model.detailed=false;
    await h.session.preview();
    const preview=h.session.runtime.getLastPreview();
    assert.equal(preview.prompt,original);assert.match(JSON.stringify(preview),/匿名排查标记/);
    assert.deepEqual(h.record(),basic);
    await h.start('regenerate');h.macro();h.send('模拟宿主丢失宏');h.received();await h.end();
    assert.equal(h.record().status,'macro_dropped');assert.equal(h.record().hasPrompt,false);
    assert.equal(h.record().diagnostics.reason,'macro_expanded_but_dropped');
    assert.equal(h.notices.at(-1),'dropped-macro');
    h.model.detailed=true;
    await h.start('normal');h.send();h.received();await h.end();
    assert.equal(h.record().prompt,original);assert.match(JSON.stringify(h.record()),/匿名排查标记/);
  } finally { h.session.stop(); }
});
