import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createBaselineEngine } from '../src/baseline.js';
import { createPreSendFastSemanticController } from '../src/cast-sub-api-runtime.js';
import { createCanonicalContextPreparer } from '../src/place-identities.js';
import { createSession } from '../src/session.js';

const data = JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url)));
const district = {id:'02003',name:'中原区',kind:'ward',parentId:'02002'};
data.adminNodes = [{id:'02001',name:'神奈川县',kind:'prefecture'},
  {id:'02002',name:'川崎市',kind:'city',parentId:'02001'},district];
const address = '神奈川县·川崎市·中原区·';
const points = ['元住吉一带','丰川','由比滨','三岛','海滨公园'].map((name,i) =>
  ({id:String(11001+i),kind:'poi',name,adminNodeId:district.id,nameSurfaceVersion:1}));
const catalog = {get:id=>points.find(p=>p.id===id),resolve:async id=>catalog.get(id),
  activationCandidates:async()=>points,isPlaceHidden:()=>false};
const prepare = await createCanonicalContextPreparer({data,catalog,index:{runtimeSource:{kind:'overture'},canonicalPlaces:{},adminNodes:data.adminNodes}});
const engine = createBaselineEngine(data);
const settings = engine.normalizeSettings({preSendSemanticMode:'light',preSendSemanticTrigger:'smart',historyDepth:5,
  subApiBindings:{fuzzyTimePlace:'st_profile:sem'}});
const card = '<time_loc>Epigraph：像北海道的暴雪。\nTime：2026年6月15日 11:00\nLocation：'+address+'元住吉一带\nWeather：晴</time_loc>';
const cast = '丰川祥子和由比滨结衣';
const chatter = cast+'坐在长椅上闲聊。';
const forecast = cast+'聊起三岛下周会不会刮台风，树下的蝉鸣像骤雨。';
const ai = mes => ({is_user:false,mes});
const player = mes => ({is_user:true,mes});
const history = [ai('请选择开场。'),player('赴约。'),ai(card+'她回忆着海滨公园的台风。'),
  {role:'tool',content:'<time_loc>Location：三岛\nWeather：暴雨</time_loc>'},ai('有人在三岛听见了蝉鸣。')];
const unchanged = '地点: 无\n时间: 无\n天气: 无\n活动: 无\n跨度: slow';
const packet = fields => ({content:'=== FAST_SEMANTIC ===\n'+fields+'\n=== END ==='});
const unwanted = /丰川|由比滨|三岛|北海道|蝉鸣|暴雪/u;

function setup(t,extra = {}) {
  const ctx = {chatId:'managed',ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'sem'}]}};
  const sent = [];
  const controller = createPreSendFastSemanticController({document:null,getContext:()=>ctx,getEngine:()=>engine,getCatalog:()=>catalog,
    getPrepareRequest:()=>prepare.prepareRequest,customSender:request=>{sent.push(request);return packet(unchanged);},...extra});
  t.after(()=>controller.destroy());
  const run = (chat,options) => controller.runPreSend({chat,settings,userMessageConfirmed:true,...options});
  return {controller,ctx,sent,run};
}

async function checkScene(chat,requestType,selectedId,weather) {
  const places = await prepare.prepareRequest(chat,settings,{engine,requestType});
  assert.deepEqual(places.directPlaceIds,[selectedId]);
  for (const layer of ['EX','IN','TN','EV']) {
    const entries = engine.collectChannelEntries(chat,layer,5,requestType,settings);
    assert.doesNotMatch(entries.map(entry=>entry.text).join('\n'),unwanted,layer);
  }
  const {diagnostics} = engine.runEngine(chat,settings,{...places,requestType});
  assert.equal(diagnostics.restoredStoryState.weather?.type,weather);
  return diagnostics.restoredStoryState;
}

test('未触发和无变化均留在川崎；模型看到完整原句，下游不认人名、未来台风、题记或历史正文',async t=>{
  const {run,sent} = setup(t);
  for (const [text,status] of [[chatter,'no_trigger'],[forecast,'no_change']]) {
    const chat=[...history,player(text)], original=structuredClone(chat);
    const result=await run(chat);
    assert.equal(result.status,status);
    await checkScene(result.augmentedChat,'normal','11001','clear');
    assert.deepEqual(chat,original);
  }
  assert.equal(sent.length,1);
  assert.ok(sent[0].messages.some(row=>row.content.includes(forecast)));
});

test('采纳的新场景及缓存重试只认标准地点、天气和时间，保留真实风物',async t=>{
  const {run,sent} = setup(t);
  const chat=[...history,player(forecast)],original=structuredClone(chat);
  const answer='地点路径: '+address+'海滨公园\n折算时间: 06-16 12:35\n折算天气: 小雨，紫阳花湿亮\n跨度: day_jump';
  for (const requestType of ['normal','regenerate','swipe']) {
    const result=await run(chat,{requestType,senderOverride:()=>{sent.push(answer);return packet(answer);}});
    assert.equal(result.status,'applied');
    if (requestType!=='normal') assert.equal(result.cached,true);
    const state=await checkScene(result.augmentedChat,requestType,'11005','light_rain');
    assert.deepEqual([state.date.day,state.clockEndpoint.hour,state.clockEndpoint.minute],[16,12,35]);
    assert.match(engine.collectChannelEntries(result.augmentedChat,'TN',5,requestType,settings)[0].text,/紫阳花/u);
  }
  assert.equal(sent.length,1);
  assert.deepEqual(chat,original);
});

test('新控制器没有重试缓存时零发包；地点和交通注释仍只读目的地',async t=>{
  const {run,sent}=setup(t);
  const uncached=await run([...history,player(forecast)],{requestType:'swipe'});
  assert.equal(uncached.status,'cache_miss');
  await checkScene(uncached.augmentedChat,'swipe','11001','clear');
  for (const comment of ['<!--location info：'+address+'海滨公园（目的地） -->',
    '<!--traffic info：丰川站出发，至 '+address+'海滨公园（目的地），车程22:30，沿途台风 -->']) {
    const text=chatter+comment,chat=[...history,player(text)];
    const res=await run(chat);
    assert.equal(res.status,'passthrough_explicit_comment');
    const state=await checkScene(res.augmentedChat,'normal','11005','clear');
    assert.equal(state.clockEndpoint.hour,11);
    assert.equal(chat.at(-1).mes,text);
  }
  assert.equal(sent.length,0);
});

test('从地图追加的已核地点优先，输入末尾同名的普通文字不能冒充地图追加',async t=>{
  let selected=false;
  const {run,sent}=setup(t,{readMapAppend:()=>selected?[{id:'11005',text:address+'海滨公园'}]:[]});
  const chat=[...history,player(chatter+'\n'+address+'海滨公园')];
  const ordinary=await run(chat);
  assert.equal(ordinary.status,'no_trigger');
  await checkScene(ordinary.augmentedChat,'normal','11001','clear');
  selected=true;
  const confirmed=await run(chat);
  assert.equal(confirmed.mapPlaceId,'11005');
  await checkScene(confirmed.augmentedChat,'normal','11005','clear');
  assert.equal(sent.length,0);
});

test('关闭、首轮、接口错误、超时和手点跳过均保留原有本地天气抓取',async t=>{
  const {run,controller}=setup(t);
  const chat=[...history,player('外面突然下起了暴雨。')];
  const stall=({signal})=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  const cases=[
    [chat,{settings:{...settings,preSendSemanticMode:'off'}},'disabled'],
    [[history[0],chat.at(-1)],{},'awaiting_first_time_loc'],
    [chat,{senderOverride:()=>{throw new Error('连接中断');}},'error'],
    [chat,{senderOverride:stall,timeoutMsOverride:10},'timeout'],
  ];
  for (const [rows,options,status] of cases) {
    const result=await run(rows,options);
    assert.equal(result.status,status);
    assert.equal(engine.runEngine(result.augmentedChat || rows,settings,{}).diagnostics.restoredStoryState.weather.type,'rainstorm');
  }
  let started;
  const start=new Promise(resolve=>{started=resolve;});
  const pending=run(chat,{senderOverride:options=>{started();return stall(options);}});
  await start;
  controller.skipCurrent();
  const skipped=await pending;
  assert.equal(skipped.status,'skipped');
  assert.equal(engine.runEngine(skipped.augmentedChat || chat,settings,{}).diagnostics.restoredStoryState.weather.type,'rainstorm');
});

async function sessionHost(t, options = {}, {placeEngine = engine, prepareRequest = prepare.prepareRequest, selectedSettings = settings} = {}) {
  const {run,ctx,sent}=setup(t,options);
  const events=new Map(), types=['GENERATION_STARTED','GENERATION_AFTER_COMMANDS','MESSAGE_SENT','GENERATE_AFTER_DATA','CHAT_COMPLETION_SETTINGS_READY'];
  let macro;
  Object.assign(ctx,{chat:structuredClone(history),mainApi:'openai',eventTypes:Object.fromEntries(types.map(key=>[key,key])),
    macros:{register(name,def){if (name==='livingjapan') macro=def.handler;},registry:{unregisterMacro(){}}},
    eventSource:{on:(key,fn)=>events.set(key,fn),makeFirst:(key,fn)=>events.set(key,fn),makeLast:(key,fn)=>events.set(key,fn),removeListener:key=>events.delete(key)}});
  const prepared=[];
  const init=async()=>false;
  init.prepareRequest=async (chat,selected,options)=>{
    const result=await prepareRequest(chat,selected,options);
    prepared.push(result.directPlaceIds);
    return result;
  };
  const session=createSession({context:()=>ctx,engine:placeEngine,store:{read:()=>({[placeEngine.data.settingsKey]:selectedSettings})},prepareUserData:init,
    preSendHook:options=>run(options.chat,options)});
  t.after(()=>session.stop());
  await session.start();
  const emit=(key,...args)=>events.get(key)?.(...args);
  return {run,ctx,sent,session,prepared,emit,macro};
}

test('世界书岗位已核对为 04PK0 罗森，当前输入的组合地点只匹配父楼 04PIV 时仍展开店铺',async t=>{
  const nodes=[{id:'01001',name:'东京都',kind:'prefecture'},{id:'04MIF',name:'港区',kind:'special_ward',parentId:'01001'}];
  const area={id:'04PIF',name:'麻布十番商业街周边',kind:'life_area',adminNodeId:'04MIF'};
  const office={id:'04PIV',name:'麻布十番Monte Plaza麻布',kind:'facility',parentId:area.id,adminNodeId:'04MIF',nameSurfaceVersion:1};
  const shop={id:'04PK0',name:'罗森 麻布十番店',kind:'poi',parentId:office.id,adminNodeId:'04MIF',nameSurfaceVersion:1};
  const rows=new Map([area,office,shop].map(row=>[row.id,row]));
  const path=['东京都','港区',area.name,office.name,shop.name].join('·');
  const lookup={get:id=>rows.get(id),resolve:async id=>rows.get(id),isPlaceHidden:()=>false,
    activationCandidates:async()=>[office],resolveReserveInScope:async(term,scope)=>term===shop.name && scope.parentId===office.id ? shop : null};
  const sample={...structuredClone(data),adminNodes:nodes};
  const placeEngine=createBaselineEngine(sample);
  const local=await createCanonicalContextPreparer({data:sample,catalog:lookup,index:{runtimeSource:{kind:'overture'},canonicalPlaces:{},adminNodes:nodes}});
  const passes=[];
  const {ctx,session,emit,macro}=await sessionHost(t,{
    getCatalog:()=>lookup,getPrepareRequest:()=>local.prepareRequest,
    tracker:{getState:()=>({anchoredCharacters:[{name:'小葵',work:{path,storyName:'她打工的店'}}]})},
    customSender:()=>packet('地点: 她打工的店\n天气: 无'),
  },{placeEngine,prepareRequest:async(chat,selected,options)=>{
    const result=await local.prepareRequest(chat,selected,options);
    passes.push({ids:result.directPlaceIds,source:result.placeMatchDiagnostics?.selectedEntry?.source});
    return result;
  }});
  await emit('GENERATION_STARTED','normal',{},false);
  await emit('GENERATION_AFTER_COMMANDS','normal',{},false);
  const text='去她打工的店找小葵。';
  ctx.chat.push(player(text));
  await emit('MESSAGE_SENT',ctx.chat.length-1);
  const prompt=[{role:'system',content:macro()},{role:'user',content:text}];
  await emit('GENERATE_AFTER_DATA',{prompt},false);
  await emit('CHAT_COMPLETION_SETTINGS_READY',{messages:structuredClone(prompt)});
  const diagnostics=session.runtime.getLastDiagnostics();
  assert.equal(diagnostics.fastSemantic.resolvedPlaceId,shop.id);
  assert.deepEqual(passes[0],{ids:[office.id],source:'current_user'});
  assert.deepEqual(diagnostics.placeMatch.directPlaceIds,[shop.id]);
});

test('主模型出站保留整句，只有准备地点和背景正文的副本使用已接管场景',async t=>{
  const {ctx,sent,session,prepared,emit,macro}=await sessionHost(t);
  await emit('GENERATION_STARTED','normal',{},false);
  await emit('GENERATION_AFTER_COMMANDS','normal',{},false);
  const text=forecast+'\n“等雨停了再说。”  ';
  ctx.chat.push(player(text));
  const original=structuredClone(ctx.chat);
  await emit('MESSAGE_SENT',ctx.chat.length-1);
  const prompt=[{role:'system',content:macro()},{role:'user',content:text}];
  await emit('GENERATE_AFTER_DATA',{prompt},false);
  const payload={messages:structuredClone(prompt)};
  await emit('CHAT_COMPLETION_SETTINGS_READY',payload);
  assert.equal(sent.length,1);
  assert.deepEqual(prepared.at(-1),['11001']);
  assert.equal(session.runtime.getLastDiagnostics().restoredStoryState.weather.type,'clear');
  assert.equal(payload.messages.at(-1).content,text);
  assert.doesNotMatch(payload.messages[0].content,/⟦LJ|丰川|由比滨|三岛/u);
  assert.deepEqual(ctx.chat,original);
});

test('跳过玩家原句时，发信仍采用轻语义的地点、时间及天气，纯脚本继续跳过原句',async t=>{
  const selectedSettings=engine.normalizeSettings({...settings,skipUserLocationInput:true,castTrackingEnabled:false});
  const requests=[];
  const {ctx,session,emit,macro}=await sessionHost(t,{customSender:({messages})=>{
    requests.push(messages);
    return packet('地点路径: '+address+'海滨公园\n折算时间: 06-16 12:35\n折算天气: 小雨\n跨度: day_jump');
  }},{selectedSettings});
  const text='丰川说：“明天去海滨公园。”';
  await emit('GENERATION_STARTED','normal',{},false);
  await emit('GENERATION_AFTER_COMMANDS','normal',{},false);
  ctx.chat.push(player(text));
  await emit('MESSAGE_SENT',ctx.chat.length-1);
  const prompt=[{role:'system',content:macro()},{role:'user',content:text}];
  await emit('GENERATE_AFTER_DATA',{prompt},false);
  const outgoing={messages:structuredClone(prompt)};
  await emit('CHAT_COMPLETION_SETTINGS_READY',outgoing);
  assert.equal(requests.length,1);
  assert.ok(requests[0].some(message=>message.content.includes(text)));
  const diagnostics=session.runtime.getLastDiagnostics(), scene=diagnostics.restoredStoryState;
  assert.deepEqual(diagnostics.placeMatch.directPlaceIds,['11005']);
  assert.deepEqual([scene.date?.day,scene.clockEndpoint?.hour,scene.clockEndpoint?.minute,scene.weather?.type],[16,12,35,'light_rain']);
  assert.equal(outgoing.messages.at(-1).content,text);
  for (const layer of ['TN','EX','IN','EV']) {
    const entries=engine.collectChannelEntries(ctx.chat,layer,5,'normal',selectedSettings);
    assert.ok(entries.length && entries.every(entry=>entry.source==='assistant_history'),layer);
  }
});

test('回看深度零仍保留最后一张已确认卡作为当前场景，普通本地读取仍为零层',async t=>{
  const {run}=setup(t);
  const zero=engine.normalizeSettings({...settings,historyDepth:0});
  const old='<time_loc>Location：旧港\nWeather：大雪</time_loc>';
  const chat=[...history.slice(0,2),ai(old+card),...history.slice(3),player(forecast)];
  const managed=await run(chat,{settings:zero});
  const scene=engine.runEngine(managed.augmentedChat,zero,{}).diagnostics.restoredStoryState;
  assert.deepEqual([scene.date?.month,scene.date?.day,scene.clockEndpoint?.hour,scene.weather?.type],[6,15,11,'clear']);
  assert.deepEqual((await prepare.prepareRequest(managed.augmentedChat,zero,{engine,requestType:'normal'})).directPlaceIds,['11001']);
  assert.doesNotMatch(engine.collectChannelEntries(managed.augmentedChat,'EX',0,'normal',zero).map(e=>e.text).join('\n'),/旧港/u);
  const local=engine.collectChannelEntries(chat,'EX',0,'normal',zero);
  assert.deepEqual(local.map(entry=>entry.source),['current_user']);
});

test('继续生成时，回复末尾新地点优先于旧缓存；只更新天气时保留先前选址',async t=>{
  let calls=0;
  const {run,ctx,session,prepared,emit,macro}=await sessionHost(t,{customSender:()=>{
    calls++;return packet('地点: '+address+'海滨公园\n天气: 无');
  }});
  const text='去海滨公园。';
  ctx.chat.push(player(text));
  assert.equal((await run(ctx.chat)).resolvedPlaceId,'11005');
  ctx.chat.push(ai(card));
  for (const [mes,expected] of [[card,'11001'],['<time_loc>Weather: 小雨</time_loc>','11005']]) {
    ctx.chat.at(-1).mes=mes;
    await emit('GENERATION_AFTER_COMMANDS','continue',{},false);
    const prompt=[{role:'system',content:macro()},{role:'user',content:text},{role:'assistant',content:mes}];
    await emit('GENERATE_AFTER_DATA',{prompt},false);
    await emit('CHAT_COMPLETION_SETTINGS_READY',{messages:structuredClone(prompt)});
    assert.equal(session.runtime.getLastDiagnostics().fastSemantic.status,'cached_applied');
    assert.deepEqual(prepared.at(-1),[expected]);
  }
  assert.equal(calls,1);
});

test('收到了结束标记却没有可用字段时回到本地；旧格式的明确“无”仍可接管',async t=>{
  const {run}=setup(t);
  const chat=[...history,player('我们出门时突然下起了暴雨。')];
  for (const fields of ['','错误字段: 位置','<thinking>天气: 晴</thinking>','天气:  ','跨度: 猜不到']) {
    const result=await run(chat,{senderOverride:()=>packet(fields)});
    assert.equal(result.status,'invalid_format',fields);
    assert.equal(result.augmentedChat,undefined);
    assert.equal(engine.runEngine(chat,settings,{}).diagnostics.restoredStoryState.weather.type,'rainstorm');
    assert.equal((await run(chat,{requestType:'swipe'})).status,'cache_miss');
  }
  const actual=await run(chat,{senderOverride:()=>packet('地点路径: 无')});
  assert.equal(actual.status,'no_change');
  assert.ok(actual.augmentedChat);
});

test('自动档在同轮准备和正文展开用同一场景，下一楼与离线预览各自回退', async t=>{
  let responseScene = 'night';
  const wire = [], reads = [], runs = [];
  const saved = engine.normalizeSettings({...settings,peerQuotaScene:'auto',preSendSemanticTrigger:'always',
    peerPlaceQuotas:{'in.dining':2},peerSceneOverrides:{night:{'in.dining':7,'in.drinking':4},daily:{'in.drinking':1}}});
  const observedEngine = {...engine,runEngine(chat,config,options){
    runs.push([config.peerQuotaScene,config.peerPlaceQuotas]);
    return engine.runEngine(chat,config,options);
  }};
  const host = await sessionHost(t,{customSender:request=>{
    wire.push(request.messages);
    return packet('折算天气: 无'+(responseScene ? '\n场景倾向: '+responseScene : ''));
  }},{selectedSettings:saved,placeEngine:observedEngine,prepareRequest:async(chat,config,options)=>{
    reads.push([config.peerQuotaScene,config.peerPlaceQuotas]);
    return prepare.prepareRequest(chat,config,options);
  }});
  const original = structuredClone(saved);
  const {ctx,session,emit,macro} = host;
  async function send(text) {
    await emit('GENERATION_STARTED','normal',{},false);
    await emit('GENERATION_AFTER_COMMANDS','normal',{},false);
    ctx.chat.push(player(text));
    await emit('MESSAGE_SENT',ctx.chat.length-1);
    const prompt=[{role:'system',content:macro()},{role:'user',content:text}];
    await emit('GENERATE_AFTER_DATA',{prompt},false);
    await emit('CHAT_COMPLETION_SETTINGS_READY',{messages:structuredClone(prompt)});
    return session.runtime.getLastDiagnostics();
  }
  const chosen=await send('我们下楼去喝一杯。');
  assert.deepEqual(chosen.peerSceneSelection,{scene:'night',source:'semantic'});
  assert.deepEqual(reads.at(-1),['night',{'in.dining':2,'in.drinking':4}]);
  assert.deepEqual(runs.at(-1),reads.at(-1));
  assert.equal(wire.length,1);
  responseScene='';
  ctx.chat.push(ai(card));
  const missing=await send('我们再往前走。');
  assert.deepEqual(missing.peerSceneSelection,{scene:'daily',source:'fallback'});
  assert.deepEqual(reads.at(-1),['daily',{'in.dining':2,'in.drinking':1}]);
  assert.deepEqual(runs.at(-1),reads.at(-1));
  await session.preview();
  assert.deepEqual(runs.at(-1),reads.at(-1));
  assert.equal(wire.length,2);
  assert.deepEqual(saved,original);
});
