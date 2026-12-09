import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLocalSemanticCandidates, createPreSendFastSemanticController } from '../src/cast-sub-api-runtime.js';
import { storyEndpointMinutes, storyPeriodAt } from '../src/cast-story-period.js';
import { semanticFloorContext, semanticScope } from '../src/pre-send-semantic.js';

function fixture() {
  const packets = [];
  const store = {id:'shop:01',name:'新桥咖啡馆'};
  const home = {id:'home:01',name:'春禾住处'};
  const ctx = {chatId:'sampling', chat:[{is_user:true,mes:'不能借来的整段宿主历史'}],
    ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'sem'}]}};
  const tracker = {getState:()=>({
    timeWeatherSummary:'12月8日 16:30 · 晴',mainPlace:store,hasMainStage:true,fullStageLabel:store.name,
    characters:[{name:'竹野春禾',placeEntity:home}],
    anchoredCharacters:[{name:'竹野春禾',work:{path:'工作据点示例'}}],
  })};
  const control = createPreSendFastSemanticController({document:null,getContext:()=>ctx,tracker,
    customSender:payload=>{packets.push(payload.messages);return {content:'=== FAST_SEMANTIC ===\n命中候选: P01\n折算时间: 17:30\n=== END ==='};}});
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

test('智能同时看玩家和推进，闲聊及未确认楼层不唤醒，强制仅对确认新轮发包', async () => {
  const {run,packets,control} = fixture();
  assert.equal((await run('off')).status,'disabled');
  for(const input of ['好的。','她对那个人说谢谢。','比上次做得好。','这件事过去以后，我们就放心了。'])
    assert.equal((await run('light',{originalInput:input,progressionInput:''})).status,'no_trigger');
  assert.equal((await run('global',{userMessageConfirmed:false})).status,'skipped_type');
  assert.equal(packets.length,0);
  assert.equal((await run('light')).status,'applied');
  assert.equal((await run('light',{originalInput:'雨停了，我们去那家店。',progressionInput:''})).status,'applied');
  assert.equal((await run('global',{progressionInput:''},{preSendSemanticTrigger:'always'})).status,'applied');
  assert.equal(packets.length,3);
  control.destroy();
});

test('轻重的近期原文、历史标签、确认据点和成品词条按来源分开，仅资料段包含故事', async () => {
  const {run,packets,control} = fixture();
  assert.equal((await run('light')).resolvedPlaceId,'shop:01');
  const text = ()=>packets.at(-1).filter(m=>m.role!=='system').map(m=>m.content).join('\n');
  const light=text();
  for (const snippet of ['前文7结束','前文8结束','好的。','转场到先前的店','12月8日','新桥咖啡馆']) assert.ok(light.includes(snippet),snippet);
  assert.doesNotMatch(light,/角色7|前文6结束|第7站|工作据点示例|春禾住处|成品词条|脏|私有推理|整段宿主历史/);
  await run('global',{originalInput:'按暗号去那家店。'});
  const heavy=text();
  for(const snippet of ['第3站','第8站','角色8','前文7结束','竹野春禾','春禾住处','工作据点示例','成品词条乙']) assert.ok(heavy.includes(snippet),snippet);
  assert.equal(heavy.split('成品词条甲').length,2);
  assert.doesNotMatch(heavy,/前文6结束|第2站|脏|私有推理|整段宿主历史/);
  assert.ok(packets.at(-1).every(m=>m.role!=='assistant'));
  await run('global',{}, {preSendRecentFloors:0,preSendTagFloors:5});
  assert.doesNotMatch(text(),/前文\d结束|第3站/);
  assert.match(text(),/第4站/);
  await run('light',{}, {preSendRecentFloors:5});
  assert.match(text(),/前文4结束/);
  assert.doesNotMatch(text(),/前文3结束/);
  control.destroy();
});

test('同档找人时分开书店地址与人物去向，不读整本设定；跨档才核对当班证据', async () => {
  const {run,packets,control} = fixture();
  const row = evidence=>()=>({content:'=== FAST_SEMANTIC ===\n目标人物状态: 竹野春禾 | 排练室 | 正在排练，不在店里 | '+evidence+'\n=== END ==='});
  function captures() {return packets.at(-1).map(m=>m.content).join('\n');}
  await run('global',{originalInput:'去她打工的书店。',progressionInput:'',databaseSummary:'完整数据库总结标识'},{preSendSemanticTrigger:'always'});
  assert.doesNotMatch(captures(),/成品词条|完整数据库总结标识/);
  await run('global',{originalInput:'去她说的“倒数第三盏灯”找她。',progressionInput:''});
  assert.match(captures(),/成品词条甲/);
  const immediate = await run('global',{originalInput:'去春禾打工的书店。',progressionInput:'去她打工的书店。',
    senderOverride:row('排练室')});
  assert.deepEqual(immediate.targetedStatus,{name:'竹野春禾',location:'排练室',status:'正在排练，不在店里'});
  assert.doesNotMatch(immediate.augmentedChat.at(-1).mes,/排练室/);
  const future = {originalInput:'明天下午去找她',progressionInput:'',databaseSummary:'次日下午春禾排练，不在店。'};
  await run('global',future);
  assert.match(captures(),/成品词条甲/);
  assert.match(captures(),/次日下午春禾排练/);
  const unknown = await run('global',{...future,senderOverride:row('旧楼里提过她要排练')});
  assert.equal(unknown.targetedStatus.location,'');
  assert.match(unknown.targetedStatus.status,/待确认/);
  const confirmed = await run('global',{...future,senderOverride:row('次日下午春禾排练')});
  assert.equal(confirmed.targetedStatus.location,'排练室');
  control.destroy();
});

test('五个故事时段按区间结束时刻，支持跨午夜、半点边界和普通时段词', () => {
  assert.deepEqual(['04:59','05:00','09:00','12:00','16:29','16:30','21:59','22:00','24:30','29:00']
    .map(s=>storyPeriodAt(storyEndpointMinutes(s))),['深夜','早晨','上午','午后','午后','傍晚与晚间','傍晚与晚间','深夜','深夜','早晨']);
  assert.equal(storyEndpointMinutes('16:20–16:30'),990);
  assert.equal(storyEndpointMinutes('明天下午'),900);
  assert.equal(storyEndpointMinutes('没有钟点'),null);
});

test('原文和标签楼各自计数：密集无签楼夹在标签间仍取到近五个带签可见楼', () => {
  const floors = [];
  for(let i=0;i<7;i++) floors.push({is_user:false,mes:'楼签<time_loc>Time：标记'+i+'</time_loc>'},
    {is_user:false,mes:'无签可见'+i},{is_user:false,extra:{isHidden:true},mes:'隐藏<time_loc>Time：隐藏签</time_loc>'});
  floors.push({is_user:false,mes:'倒数第二条'},{is_user:true,mes:'相邻最后一条'});
  const taken=semanticFloorContext({settings:{preSendRecentFloors:2,preSendTagFloors:5},mode:'global',chat:floors,userIdx:floors.length});
  assert.equal(taken.texts.length,2);
  assert.match(taken.texts.join(' '),/倒数第二条.+相邻最后一条/);
  assert.deepEqual(taken.tags.map(v=>v.match(/标记\d/u)?.[0]),['标记2','标记3','标记4','标记5','标记6']);
});

test('第3段只收推进，第5段逐字保留玩家换行和宏字面；同为午后第二天找人仍跨日', async () => {
  const {run,packets,control}=fixture();
  const original='  玩家原句{{char}}保持\n\n并保留空行。  ';
  await run('global',{originalInput:original,progressionInput:'独立推进暗号。'},{preSendSemanticTrigger:'always'});
  const combined=packets.at(-1).map(row=>row.content).join('\n');
  assert.equal(combined.split(original).length,2);
  assert.ok(combined.indexOf('独立推进暗号。')<combined.indexOf('结合本轮玩家输入和剧情推进'));
  assert.ok(combined.indexOf('结合本轮玩家输入和剧情推进')<combined.indexOf(original));
  assert.equal(semanticScope('global','第二天下午去找她','',{clockLabel:'15:00'}).changed,true);
  assert.equal(semanticScope('global','今天下午去找她','',{clockLabel:'15:00'}).changed,false);
  control.destroy();
});

test('全局智能已有地图选点依然核实要找的人，明确选点本身及闲聊不触发', async () => {
  const {run,packets,control}=fixture();
  const geo='<!-- location info: 东京站 -->';
  for(const text of ['前往东京站。','再见。','你说得对。']) {
    assert.equal((await run('global',{originalInput:text+geo,progressionInput:''})).status,'passthrough_explicit_comment');
  }
  assert.equal(packets.length,0);
  const result=await run('global',{originalInput:'去这里找她。'+geo,progressionInput:'',
    senderOverride:()=>({content:'=== FAST_SEMANTIC ===\n命中候选: P01\n目标人物状态: 竹野春禾 | 排练室 | 在排练 | 正在排练\n=== END ==='})});
  assert.equal(result.status,'applied');
  assert.equal(result.targetedStatus.name,'竹野春禾');
  assert.equal(result.resolvedPlaceId,'');
  control.destroy();
});

test('找店优先保留本轮点名角色的据点与已激活材料提到的实体', async () => {
  const candidates = await buildLocalSemanticCandidates({userText:'去找春禾，在她工作的店碰面。',
    castState:{characters:Array.from({length:30},(_,i)=>({name:'其他角色'+i,placeEntity:{id:'p'+i,name:'其他位置'+i}})),
      anchoredCharacters:[{name:'竹野春禾',aliases:['春禾'],work:{path:'京都·确实存在的打工店'}}]},
    referenceTexts:['上文提及鸭川书店'],catalog:{activationCandidates:async texts=>
      texts.some(t=>t.includes('鸭川书店')) ? [{id:'book',name:'鸭川书店'}] : []},maxCandidates:6});
  assert.ok(candidates.some(c=>c.placeId==='book'));
  assert.ok(candidates.some(c=>c.standardPath==='京都·确实存在的打工店'));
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
