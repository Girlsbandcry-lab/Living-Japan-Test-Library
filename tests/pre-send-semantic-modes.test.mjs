import test from 'node:test';
import assert from 'node:assert/strict';
import {readCurrentUserInput} from '../src/current-user-input.js';
import { createPreSendFastSemanticController } from '../src/cast-sub-api-runtime.js';
import { buildLocalSemanticCandidates } from '../src/pre-send-local-places.js';
import { storyEndpointMinutes, storyPeriodAt } from '../src/cast-story-period.js';
import { semanticAnchorPeople, semanticFloorContext } from '../src/pre-send-semantic.js';

function fixture() {
  const packets = [];
  const store = {id:'shop:01',name:'新桥咖啡馆'};
  const home = {id:'home:01',name:'春禾住处'};
  const ctx = {chatId:'sampling', chat:[{is_user:true,mes:'不能借来的整段宿主历史'}],
    ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'sem'}]}};
  const tracker = {getState:()=>({
    timeWeatherSummary:'12月8日 16:30 · 晴',mainPlace:store,hasMainStage:true,fullStageLabel:store.name,
    characters:[{name:'竹野春禾',placeEntity:home}],
    anchoredCharacters:[{name:'竹野春禾',aliases:['春禾'],work:{path:'工作据点示例'}}],
  })};
  const control = createPreSendFastSemanticController({document:null,getContext:()=>ctx,tracker,
    customSender:payload=>{packets.push(payload.messages);return {content:'=== FAST_SEMANTIC ===\n地点路径: 新桥咖啡馆\n折算时间: 17:30\n=== END ==='};}});
  const rows = Array.from({length:9},(_,i)=>({is_user:i%2===0,
    mes:`前文${i}结束<time_loc>Location：第${i}站</time_loc><ljworld_cast>角色${i} | 在场 | 读取指针</ljworld_cast><think>私有推理</think>`}));
  const run = (mode, options={}, setting={})=>control.runPreSend({
    chat:[...rows,{role:'system',content:'脏系统消息'},{is_user:false,extra:{isHidden:true},mes:'脏隐藏消息'},{is_user:true,mes:'好的。'}],
    userMessageConfirmed:true,settings:{preSendSemanticMode:mode,subApiBindings:{fuzzyTimePlace:'st_profile:sem'},...setting},
    originalInput:'好的。',progressionInput:'转场到先前的店。',activatedLore:[
      {world:'本书',uid:1,content:'成品词条甲'},{world:'本书',uid:1,content:'成品词条甲'},{world:'另一本书',uid:1,content:'成品词条乙'}],
    ...options});
  return {packets,run,control};
}

test('现代和架空轻语义的实际发包保留具名空间和简介，分类全名、归纳签和切片标题均不发送', async t => {
  for (const free of [false,true]) {
    const {run,packets,control} = fixture();
    t.after(()=>control.destroy());
    const place={id:'wharf',name:'晨星码头',summary:'潮讯的交汇点。',displayType:'旧版地点分类全名'};
    const categories=Object.fromEntries(['IN','EX','EV'].map(layer=>[layer,{id:layer,layer,
      name:layer+'测试目录全名',expansionTag:'玩家自由归纳签'}]));
    const fragments=Object.fromEntries(['IN','EX','EV'].map(layer=>[layer,{id:layer,categoryId:layer,title:layer+'测试主体·收摊切片',regionId:'@any',body:layer+'测试正文'}]));
    const data={isolatedBoardRuntime:free,boardCalendarMode:free?'stage':'gregorian',
      canonicalPlaceContexts:{rows:{wharf:place}},fictionalStages:[{roots:[place]}],materialLibrary:{categories,fragments}};
    await run('light',{engine:{data}}, {preSendSemanticTrigger:'always',
      taskSystemPrompts:{timePlaceLight:'测试自定义规则\n{{局部空间目录}}\n{{情境活动目录}}'}});
    assert.equal(packets.length,1);
    const text=packets[0].map(message=>message.content).join('\n');
    assert.match(text,/晨星码头（潮讯的交汇点）/u);
    assert.match(text,/EV测试主体/u);
    assert.doesNotMatch(text,/(?:IN|EX)测试|旧版地点分类全名|玩家自由归纳签|收摊切片|测试正文/u);
  }
});

test('智能同时看玩家和推进，闲聊及未确认楼层不唤醒，强制仅对确认新轮发包', async () => {
  const {run,packets,control} = fixture();
  assert.equal((await run('off')).status,'disabled');
  for(const input of ['好的。','我在找钥匙。','她对那个人说谢谢。','比上次做得好。','这件事过去以后，我们就放心了。'])
    assert.equal((await run('light',{originalInput:input,progressionInput:''})).status,'no_trigger');
  assert.equal((await run('global',{userMessageConfirmed:false})).status,'skipped_type');
  assert.equal(packets.length,0);
  assert.equal((await run('light')).status,'applied');
  assert.equal((await run('light',{originalInput:'雨停了，我们去那家店。',progressionInput:''})).status,'applied');
  assert.equal((await run('global',{progressionInput:''},{preSendSemanticTrigger:'always'})).status,'applied');
  assert.equal(packets.length,3);
  control.destroy();
});

test('迁移的全局档与轻档发送同一份近期原文和本地候选，保留近期真实时间栏和角色小抄', async () => {
  const {run,packets,control} = fixture();
  const text = ()=>packets.at(-1).filter(m=>m.role!=='system').map(m=>m.content).join('\n');
  assert.equal((await run('light')).resolvedPlaceId,'shop:01');
  const light = text();
  for (const snippet of ['前文7结束','前文8结束','好的。','转场到先前的店','12月8日','新桥咖啡馆']) assert.ok(light.includes(snippet),snippet);
  for (const mode of ['light','global']) {
    await run(mode,{databaseSummary:'整份剧情摘要'});
    assert.equal(text(),light);
    assert.doesNotMatch(text(),/角色7|前文6结束|第6站|成品词条|脏|私有推理|整段宿主历史|整份剧情摘要/);
    assert.ok(packets.at(-1).every(m=>m.role!=='assistant'));
  }
  await run('global',{}, {preSendRecentFloors:0,preSendTagFloors:8});
  assert.doesNotMatch(text(),/前文\d结束/);
  assert.match(text(),/第7站/);
  await run('light',{}, {preSendRecentFloors:5});
  assert.match(text(),/前文4结束/);
  assert.doesNotMatch(text(),/前文3结束/);
  control.destroy();
});

test('寻人结合常驻据点与已知位置辨别目的地，忽略重档的人物动态和整书资料', async () => {
  const {run,packets,control} = fixture();
  for (const mode of ['light','global']) {
    const res = await run(mode,{originalInput:'去她打工的店找春禾',progressionInput:'',
      databaseSummary:'明天去排练室加班',senderOverride:({messages})=>{
        packets.push(messages);
        return {content:'=== FAST_SEMANTIC ===\n目标人物状态: 春禾 | 排练室 | 正在排练\n=== END ==='};
      }});
    assert.equal(res.status,'invalid_format');
    const body = packets.at(-1).map(m=>m.content).join('\n');
    assert.match(body,/工作据点示例/);
    assert.match(body,/<cast_anchors>/);
    assert.match(body,/上次位置：春禾住处/);
    assert.doesNotMatch(body,/排练室加班|成品词条/);
    assert.equal(res.targetedStatus,undefined);
  }
  const roster={anchoredCharacters:[{name:'青山葵',aliases:['小葵']},{name:'木村凛',aliases:['小凛']}]};
  assert.deepEqual(semanticAnchorPeople('去学校找小凛',roster),[roster.anchoredCharacters[1]]);
  assert.deepEqual(semanticAnchorPeople('她打工的店',roster,['小葵刚离开','小凛说起工作']),[roster.anchoredCharacters[1]]);
  assert.deepEqual(semanticAnchorPeople('去她打工的店',roster),[]);
  assert.deepEqual(semanticAnchorPeople('天气转晴',roster,['小葵']),[]);
  control.destroy();
});

test('五个故事时段按区间结束时刻，支持跨午夜、半点边界和普通时段词', () => {
  assert.deepEqual(['05:59','06:00','09:00','12:00','16:59','17:00','21:59','22:00','24:30','29:00']
    .map(s=>storyPeriodAt(storyEndpointMinutes(s),'five_slices')),['午夜至清晨','早晨','上午','午后','午后','傍晚至夜间','傍晚至夜间','傍晚至夜间','午夜至清晨','午夜至清晨']);
  assert.equal(storyEndpointMinutes('16:20–16:30'),990);
  assert.equal(storyEndpointMinutes('明天下午'),900);
  assert.equal(storyEndpointMinutes('没有钟点'),null);
});

test('只采样近期可见原文，旧存档设置的标签楼数失效', () => {
  const floors = [];
  for(let i=0;i<7;i++) floors.push({is_user:false,mes:'楼签<time_loc>Time：标记'+i+'</time_loc>'},
    {is_user:false,mes:'无签可见'+i},{is_user:false,extra:{isHidden:true},mes:'隐藏<time_loc>Time：隐藏签</time_loc>'});
  floors.push({is_user:false,mes:'倒数第二条'},{is_user:true,mes:'相邻最后一条'});
  const taken=semanticFloorContext({settings:{preSendRecentFloors:2,preSendTagFloors:5},mode:'global',chat:floors,userIdx:floors.length});
  assert.equal(taken.texts.length,2);
  assert.match(taken.texts.join(' '),/倒数第二条.+相邻最后一条/);
  assert.equal(taken.tags,undefined);
  assert.doesNotMatch(taken.texts.join(' '), /隐藏|标记/u);
});

test('第3段只收推进，第5段逐字保留玩家换行和宏字面', async () => {
  const {run,packets,control}=fixture();
  const original='  玩家原句{{char}}保持\n\n并保留空行。  ';
  await run('global',{originalInput:original,progressionInput:'独立推进暗号。'},{preSendSemanticTrigger:'always'});
  const combined=packets.at(-1).map(row=>row.content).join('\n');
  assert.equal(combined.split(original).length,2);
  assert.ok(combined.indexOf('独立推进暗号。')<combined.indexOf('结合本轮玩家输入和剧情推进'));
  assert.ok(combined.indexOf('结合本轮玩家输入和剧情推进')<combined.indexOf(original));
  assert.match(combined.slice(combined.indexOf(original)+original.length),/首行原样写 === FAST_SEMANTIC ===，末行原样写 === END ===/u);
  control.destroy();
});

test('已有明确地图选点时不核实人物去向，旧档也只按轻档处理', async () => {
  const {run,packets,control}=fixture();
  const geo='<!-- location info: 东京站 -->';
  for(const text of ['前往东京站。','再见。','你说得对。','去这里找她。']) {
    assert.equal((await run('global',{originalInput:text+geo,progressionInput:''})).status,'passthrough_explicit_comment');
  }
  assert.equal(packets.length,0);
  control.destroy();
});

test('本轮新片区和上一轮真实地点分别查找，两边的命中都可选', async () => {
  const candidates = await buildLocalSemanticCandidates({userText:'去新街的书店',lastLocation:'旧街',
    catalog:{activationCandidates:async ([text])=>text==='旧街' ? [{id:'old',name:'旧街'}] : [{id:'new',name:'新街'}]}});
  assert.deepEqual(candidates.map(row=>row.placeId),['old','new']);
});

test('玩家已选地点时只更新时天，编号无效及自拟地名不会写入临时场景', async () => {
  const {run,control}=fixture();
  const supplied = '<!-- location info: 东京站 -->';
  const explicit = await run('global',{originalInput:'两小时后去那里。'+supplied});
  assert.equal(explicit.resolvedTime,'17:30');
  assert.equal(explicit.resolvedPlaceId,'');
  assert.doesNotMatch(explicit.augmentedChat.at(-1).mes,/Location：/u);
  const hallucinated = await run('global',{senderOverride:()=>({content:
    '=== FAST_SEMANTIC ===\n命中候选: P99\n补充地点路径: 擅自填写的地点\n=== END ==='})});
  assert.equal(hallucinated.status,'no_change');
  control.destroy();
});

const playerBoundary = {start:'<玩家>',end:'</玩家>'};
const reading = {currentUserBoundary:playerBoundary, channelTags:{
  TN:{excluded:['时钟备注']}, EX:{excluded:['地图记忆']}, IN:{excluded:['室内备注']}, EV:{excluded:['事件备注']},
}};
const turn = mes => [
  {is_user:true,mes:'我坐下。'}, {is_user:false,mes:'<time_loc>Time：11:00</time_loc>'}, {is_user:true,mes},
];
const packetText = packet => packet.map(row=>row.content).join('\n');

test('记忆注释内的假边界不取代玩家原话，显式注释分隔符仍可用', async t => {
  const {run,packets,control} = fixture();
  t.after(()=>control.destroy());
  const original = '<玩家>好的。</玩家><!--记忆副本：<玩家>两小时后去咖啡厅。</玩家>-->';
  assert.equal(readCurrentUserInput(original,playerBoundary).text,'好的。');
  assert.equal((await run('light',{chat:turn(original),originalInput:original,progressionInput:''},reading)).status,'no_trigger');
  assert.equal(packets.length,0);
  assert.equal(readCurrentUserInput('记忆<!--开始-->好的。<!--结束-->记忆',{start:'<!--开始-->',end:'<!--结束-->'}).text,'好的。');
});

test('轻语义按最后一对可见边界读原句，排除四通道标签及模板，地图备注保留给场景', async t => {
  const {run,packets,control} = fixture();
  t.after(()=>control.destroy());
  const prose = '  两小时后，\n\n我站起来。  ';
  const excluded = ['时钟备注','地图记忆','室内备注','事件备注'].map(tag=>`<${tag}>隐藏标记${tag}</${tag}>`).join('');
  const map = '<!-- location info: 选定的海边公园 -->';
  const saved = '<玩家>前一段已作废。</玩家>外侧文字<玩家>'+prose+excluded+'</玩家>'+
    '<地图记忆><玩家>伪造边界。</玩家></地图记忆><% "<玩家>模板伪边界。</玩家>" %>';
  const chat = turn(saved);
  const result = await run('light',{chat,originalInput:saved+map,progressionInput:''},reading);
  assert.equal(result.status,'applied');
  const text = packetText(packets[0]);
  assert.ok(text.includes('【本轮玩家原始输入】\n'+prose+'\n\n玩家原话结束'));
  assert.doesNotMatch(text,/前一段已作废|外侧文字|隐藏标记|伪造边界|模板伪边界|选定的海边公园/u);
  assert.ok(result.augmentedChat.at(-1).mes.includes(map));
  assert.equal(chat.at(-1).mes,saved);
});

test('完整楼层出现玩家边界时，前置和后置的外围记忆均不通过剧情推进触发', async t => {
  const {run,packets,control} = fixture();
  t.after(()=>control.destroy());
  const original = '<玩家>嗯，我点了点头。</玩家>';
  const injected = '外围记忆说两小时后会下雪。';
  for (const saved of [injected+'\n'+original,original+'\n'+injected]) {
    const result = await run('light',{chat:turn(saved),originalInput:original,progressionInput:injected},reading);
    assert.equal(result.status,'no_trigger');
  }
  const empty = injected+'<玩家></玩家>';
  const emptyTurn = await run('light',{chat:turn(empty),originalInput:empty,progressionInput:''},reading);
  assert.equal(emptyTurn.status,'passthrough_empty');
  assert.equal(packets.length,0);
});

test('被排除的旧地图备注和模板中的目的地不覆盖本轮转场', async t => {
  const {run,packets,control} = fixture();
  t.after(()=>control.destroy());
  const staleMap = '<!-- location info: 旧站 -->';
  const original = '<玩家>去她打工的店。</玩家><地图记忆>'+staleMap+'</地图记忆><% "'+staleMap+'" %>'+
    '<UpdateVariable><Analysis>'+staleMap+'</Analysis></UpdateVariable><thought>'+staleMap+'</thought>';
  const result = await run('light',{chat:turn(original),originalInput:original,progressionInput:''},reading);
  assert.equal(result.status,'applied');
  assert.equal(result.resolvedPlaceId,'shop:01');
  assert.doesNotMatch(result.augmentedChat.at(-1).mes,/旧站/u);
  assert.equal(packets.length,1);
});

test('无完整边界时保留可见原话和独立推进，只靠排除正文或 EJS 均不触发', async t => {
  const {run,packets,control} = fixture();
  t.after(()=>control.destroy());
  for (const currentUserBoundary of [playerBoundary,{start:'',end:''}]) {
    const settings = {...reading,currentUserBoundary};
    const original = '玩家照常说话。<时钟备注>明天去京都</时钟备注><% "两小时后" %><玩家>半边标签';
    const hidden = '<室内备注>明晚去旅馆</室内备注>';
    assert.equal((await run('light',{chat:turn(original),originalInput:original,progressionInput:hidden},settings)).status,'no_trigger');
    const result = await run('light',{chat:turn(original),originalInput:original,progressionInput:hidden+'真正推进到明天下午。'},settings);
    assert.equal(result.status,'applied');
    const text = packetText(packets.at(-1));
    assert.match(text,/玩家照常说话/u);
    assert.match(text,/真正推进到明天下午/u);
    assert.doesNotMatch(text,/明天去京都|两小时后|明晚去旅馆/u);
  }
});

test('重生成遵守当前玩家边界，改读另一段时不可重用上一段的时间结果', async t => {
  const {run,packets,control} = fixture();
  t.after(()=>control.destroy());
  const original = '<玩家>两小时后。</玩家><动作>明天早上。</动作>';
  const beforeRendering = original+'<% /* 模板备注 */ %>';
  const first = {chat:turn(beforeRendering),originalInput:beforeRendering,progressionInput:''};
  const options = {chat:turn(original),originalInput:original,progressionInput:''};
  assert.equal((await run('light',first,reading)).status,'applied');
  assert.equal((await run('light',{...options,requestType:'regenerate'},reading)).cached,true);
  const changed = {...reading,currentUserBoundary:{start:'<动作>',end:'</动作>'}};
  assert.equal((await run('light',{...options,requestType:'regenerate'},changed)).status,'cache_miss');
  assert.equal(packets.length,1);
});
