import test from 'node:test';
import assert from 'node:assert/strict';
import {activeCastText,mergeCastLifeUpdates,mergeLocalCastEvents,reunionText,selectCastForUpdate} from '../src/cast-life-continuity.js';
import {postReplyMaterials,verifyPostReplyPositions} from '../src/cast-post-reply-material.js';
import {buildTaskMessages} from '../src/sub-api-preset-frame.js';

const names = ['若叶','千夏','阿树','小音','横川桐','莉央','明日香','美羽','静江','理沙','多惠','悠纪'];
const row = (name,placePath,status='') => ({name,rawPlace:placePath,placePath,status,isPresent:placePath==='在场',isUnknown:false});

test('12人按现场、已建据点及最久未更新轮换，别称和生活习性随实际名单送出',()=>{
  const prior = names.map((name,i)=>({...row(name,i===11?'在场':'书店'),lastUpdatedFloor:20-i}));
  const castState = {characters:names.map(name=>({name}))};
  const anchors = [{name:'阿树',aliases:['树姐'],profile:'非人类，昼伏夜出。豁免日常通勤。'},{name:'静江',home:{path:'白云宿舍'}}];
  const narrative = '树姐给我发来一条短信。美羽走进房间。千夏回忆若叶昨天走进房间。莉央没有离开。明日香说：“理沙走进房间。”';
  const selected = selectCastForUpdate({previousRows:prior,castState,anchors,narrative});
  assert.deepEqual([...selected.events.keys()].sort(),['阿树','美羽'].sort());
  assert.deepEqual(new Set(selected.active.slice(0,3)),new Set(['悠纪','美羽','阿树']));
  assert.equal(selected.active[3],'静江');
  assert.deepEqual(selected.active.slice(4),['多惠','理沙','明日香','莉央']);
  assert.equal(selected.resting.length,4);
  assert.match(activeCastText(selected),/树姐.*非人类.*昼伏夜出/u);
  assert.doesNotMatch(activeCastText(selected),/千夏/u);
  const updated = mergeCastLifeUpdates([...selected.active,'编造的客人',selected.resting[0]].map(name=>row(name,'书店','整理账本')),{
    selection:selected,previousRows:prior,castState,floorIndex:25});
  assert.equal(updated.length,12);
  for (const old of prior.filter(p=>selected.resting.includes(p.name))) assert.deepEqual(updated.find(p=>p.name===old.name),old);
  const next = selectCastForUpdate({previousRows:updated,castState,anchors});
  for (const name of selected.resting) assert.ok(next.active.includes(name),name);
});

test('只消耗落地楼和六个有效叙事前楼，轨迹分别折叠连续位置和状态，草稿、私密与旧叙事不外送',async()=>{
  const chat = [], snapshots = new Map(), expectedFloorIds=[];
  const append=(place,status,i)=>{
    const id=chat.length;
    snapshots.set(id,[row(i%2?'树姐':'阿树',place,status)]);
    chat.push({is_user:false,mes:'旧叙事'+i+'。'},{role:'tool',content:'幕后工具文本'},
      {is_user:true,mes:'之前玩家发言'});
    return id;
  };
  append('七楼外的地点','过期状态',0);
  for (const [i,[place,status]] of [['下北泽车站','等车'],['下北泽车站','等车'],['排练室','调弦'],['排练室','排练'],['便利店','排练'],['便利店','付账']].entries())
    expectedFloorIds.push(append(place,status,i+1));
  const floorIndex=chat.length;
  chat.push({is_user:false,mes:'门铃响了。她心想藏好蓝钥匙。她独自一人在房内。她把红纸条塞进抽屉。莉央发来一条短信：“我心想今晚会下雨。”莉央推门而入。窗框上的水珠落下。终于关门。\n<time_loc>\nEpigraph：过期异地\nTime：6月9日 18:15\nLocation：元住吉\nWeather：雨停\n</time_loc>'});
  chat.push({get mes(){throw new Error('越过已落地楼读取下一层');}});
  const worldContext={progressionInput:'已发送的推进',databaseSummary:'已生成的总结',activatedLore:[{world:'舞台',uid:3,title:'门铃',content:'实际激活设定'},{world:'舞台',uid:4,title:'【Living Japan】角色常驻据点',content:'不重复发送整张据点树'}],
    get draft(){throw new Error('读取未发草稿');}};
  const read=[];
  const {slots,scene}=await postReplyMaterials({chat,floorIndex,worldContext,anchors:[{name:'阿树',aliases:['树姐']},{name:'莉央'}],
    readRowsAt:i=>{read.push(i);return snapshots.get(i);}});
  assert.deepEqual(read.sort((a,b)=>a-b),expectedFloorIds);
  assert.equal(slots.recent_trails,'阿树：位置 下北泽车站→排练室→便利店；状态 等车→调弦→排练→付账');
  assert.deepEqual(scene,{time:'6月9日 18:15',location:'元住吉',weather:'雨停'});
  assert.match(slots.public_scene,/门铃响了[\s\S]*通联（仅当事人：莉央）[\s\S]*“我心想今晚会下雨。”[\s\S]*窗框上的水珠落下[\s\S]*终于关门/u);
  assert.match(slots.private_scene,/已省略/u);
  assert.match(slots.story_progress,/已发送的推进[\s\S]*已生成的总结/u);
  assert.match(slots.world_lore,/实际激活设定/u);
  assert.doesNotMatch(Object.values(slots).join(''),/蓝钥匙|红纸条|七楼外|旧叙事|幕后工具|过期异地|之前玩家|不重复发送整张据点树/u);
});

test('离场证据在本地顺延楼留快照，远距传讯只给重逢比对，重新见面继承本人未完事项',async()=>{
  const prior={...row('莉央','在场','有些疲惫，正在修琴'),relation:'同场',lastSeenPlace:'南街·琥珀',
    personalTask:'给「晨露琴行」保养 SQ-17 音箱',lastUpdatedFloor:7};
  const anchors=[{name:'莉央',aliases:['阿莉']}];
  const scene={time:'6月9日 17:15',location:'南街·琥珀'};
  const parted=mergeLocalCastEvents([prior],{narrative:'阿莉告别了大家。',anchors,floorIndex:9,scene});
  assert.equal(parted[0].isPresent,false);
  assert.equal(parted[0].lastUpdatedFloor,7);
  assert.equal(parted[0].lastSceneEventFloor,9);
  assert.deepEqual(parted[0].leaveSnapshot,{floorIndex:9,time:scene.time,place:scene.location,status:prior.status,
    relation:'同场',personalTask:prior.personalTask,partingNote:'阿莉告别了大家'});
  const contacted=mergeLocalCastEvents(parted,{narrative:'阿莉发来一条消息。',anchors,floorIndex:11,scene});
  assert.equal(contacted[0].reunionPending,true);
  const selected=selectCastForUpdate({anchors,previousRows:contacted,narrative:'阿莉发来一条消息。'});
  assert.match(reunionText(selected),/第9楼分别.*琥珀.*疲惫.*晨露琴行/u);
  const remote=mergeCastLifeUpdates([{...row('阿莉','在场','远程回消息'),relation:'同场',personalTask:'调试普通音箱',nextPlan:'稍后联系'}],{
    previousRows:contacted,selection:selected,floorIndex:11,scene});
  assert.equal(remote[0].name,'莉央');
  assert.equal(remote[0].relation,'远距');
  assert.equal(remote[0].isPresent,false);
  assert.equal(remote[0].personalTask,prior.personalTask);
  assert.equal(remote[0].taskProgress,'');
  assert.equal(remote[0].reunionPending,false);
  assert.deepEqual(remote[0].leaveSnapshot,parted[0].leaveSnapshot);
  const verified=await verifyPostReplyPositions([{...row('莉央','幻影新店'),relation:'远距'}],{
    previousRows:[prior],anchors,known:new Map()});
  assert.equal(verified[0].isUnknown,true);
  assert.equal(verified[0].isPresent,false);
  const reunion=mergeLocalCastEvents(remote,{narrative:'阿莉推门而入。',anchors,floorIndex:13,scene});
  assert.equal(reunion[0].isPresent,true);
  assert.equal(reunion[0].lastSeenPlace,scene.location);
  assert.equal(reunion[0].reunionPending,true);
});

test('个人事项和专有名词冻结，慢聊无法擅自完结场外事项，真实跨度后可以收束',()=>{
  const name='小音', prior={...row(name,'音像店','当班'),relation:'远距',personalTask:'到「晨露琴行」订 SQ-17 音箱',nextPlan:'下班后去取货'};
  const selection=selectCastForUpdate({previousRows:[prior]});
  const result=(task,allowOffstageCompletion)=>mergeCastLifeUpdates([{...row(name,'音像店','清点库存'),relation:'远距',personalTask:task,nextPlan:'下班后取货'}],{
    selection,previousRows:[prior],floorIndex:14,allowOffstageCompletion})[0];
  assert.equal(result('已经下单订了音箱',true).personalTask,prior.personalTask);
  assert.equal(result('「晨露琴行」通知 SQ-17 到货',true).taskProgress,'「晨露琴行」通知 SQ-17 到货');
  assert.equal(result('[幕后完成]取了音箱',false).taskCompleted,false);
  assert.equal(result('[幕后完成]取了音箱',true).personalTask,'[幕后完成]'+prior.personalTask);
  assert.equal(result('-',true).nextPlan,'下班后取货');
});


test('初次十二人全员静默，确认参加本轮的八人计入轮换，下轮先抽到上次未评估的四人',()=>{
  const cardInfo={playableCards:names.map(name=>({name}))};
  const first=selectCastForUpdate({cardInfo});
  const saved=mergeCastLifeUpdates([],{selection:first,restingNames:[...names,'无关客串'],floorIndex:3});
  assert.equal(saved.length,12);
  for (const entry of saved) {
    assert.equal(entry.isUnknown,true);
    assert.equal(entry.lastUpdatedFloor,undefined);
    assert.equal(entry.lastAssessedFloor,first.active.includes(entry.name) ? 3 : undefined);
  }
  const second=selectCastForUpdate({cardInfo,previousRows:saved});
  assert.deepEqual(second.active.slice(0,4),first.resting);
  const savedAgain=mergeCastLifeUpdates([],{selection:second,previousRows:saved,restingNames:second.active,floorIndex:6});
  assert.deepEqual(savedAgain.filter(p=>p.lastAssessedFloor===6).map(p=>p.name).sort(),[...second.active].sort());
});
test('送给场外生活的周边路径只携带归纳签，校验返回位置时仍按标准路径对照',async()=>{
  const tag='既能看现场演出也能约到学生乐队排练档期的地方';
  const categories={room:{id:'room',name:'演奏活动场馆细分类完整定义',layer:'IN',expansionTag:tag},
    hall:{id:'hall',name:'另一类演奏活动场馆细分类完整定义',layer:'IN',expansionTag:tag}};
  const home={id:'home',name:'星川公寓'};
  const nearby={id:'nearby',name:'红星',typeId:'room',relationKind:'nearby'};
  const hall={id:'other',name:'白鲸',typeId:'hall',relationKind:'nearby'};
  const catalog={get:id=>id===home.id ? home : null,related:async()=>[nearby,hall]};
  const {slots,known}=await postReplyMaterials({chat:[{is_user:false,mes:'莉央出门。'}],floorIndex:0,
    anchors:[{name:'莉央',home:{path:'星川公寓',entityId:'home'}}],catalog,data:{materialLibrary:{categories}}});
  const text=buildTaskMessages({taskKey:'castExtract',slots}).map(m=>m.content).join('\n');
  assert.ok(text.includes(tag+'：红星、白鲸'));
  assert.equal(slots.nearby_places.split(tag).length,2);
  assert.doesNotMatch(text,/演奏活动场馆细分类完整定义/u);
  assert.deepEqual(new Set(known.values()),new Set(['星川公寓','红星','白鲸']));
});
