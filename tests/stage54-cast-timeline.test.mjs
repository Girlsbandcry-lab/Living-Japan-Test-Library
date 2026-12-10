import assert from 'node:assert/strict';
import test from 'node:test';
import {createCastFloorTracker,formatFloorCastTagBlock,upsertFloorMessageCastTag,computeAssistantFloorSignature,
  attachFloorLife,readFloorSettlementReceipt,recordCastDisclosure} from '../src/cast-tag-parser.js';

function message(text) {
  return {is_user:false,mes:text,swipe_id:0,swipes:[text],swipe_info:[{extra:{}}],extra:{}};
}
function swipe(row,id,text) {
  row.swipe_id=id;
  if (text!==undefined) row.swipes[id]=text;
  row.mes=row.swipes[id];
  row.swipe_info[id]||={extra:{}};
  row.extra=structuredClone(row.swipe_info[id].extra);
}
const actor = (status,place='老街')=>({name:'莉央',rawPlace:place,placePath:place,status,relation:'远距',nextPlan:'取谱'});
const trackerFor=(ctx,persistSubSnapshots=false)=>createCastFloorTracker({getContext:()=>ctx,persistSubSnapshots});
const display=t=>t.getState().characters.find(c=>c.name==='莉央')?.status;
const visible=(t,ctx)=>t.listPreviousFloorRows(ctx.chat.length)[0]?.status;

test('祖先在楼中切换时，未结算分支继承前楼；旧后楼正文相同也不得污染面板、轨迹和B1/B2',async()=>{
  const ctx={chatId:'时间线',chat:[message('开场'),{is_user:true,mes:'往前走。'},message('同一段对白'),
    {role:'tool',content:'结果'},message('相同后文')]};
  const t=trackerFor(ctx), a=ctx.chat[2], b=ctx.chat[4];
  await t.recordSubApiFloorCast(0,[actor('开场状态')]);
  await t.recordSubApiFloorCast(2,[actor('旧分支状态')]);
  const stale=[actor('旧分支后续活动','海边')];upsertFloorMessageCastTag(b,formatFloorCastTagBlock(stale));
  attachFloorLife(b,stale,computeAssistantFloorSignature(b),{status:'updated',trigger:'period',names:['莉央']},t.timelineKey(4));
  const savedHost=structuredClone(b);
  await t.recordSubApiFloorCast(4,stale);
  const old=t.timelineKey(4);
  assert.equal(t.timelineKey(3),t.timelineKey(2));
  const previousLine=t.timelineKey(2);
  upsertFloorMessageCastTag(a,formatFloorCastTagBlock([actor('旧分支状态')]));
  assert.equal(t.timelineKey(2),previousLine,'本扩展自己写入尾签不动分支标识');
  swipe(a,1,'同一段对白');
  t.syncTimeline({mutation:'swipe',index:2});
  assert.equal(t.isTimelineFloor(4),false);
  assert.notEqual(t.timelineKey(4),old);
  assert.equal(t.getSubApiFloorSnapshot(2),null);
  assert.equal(t.getSubApiFloorSnapshot(4),null);
  assert.equal(display(t),'开场状态');
  assert.equal(visible(t,ctx),'开场状态');
  assert.doesNotMatch(t.mainContext({end:5,chatId:ctx.chatId,playerInput:'碰见莉央。'}).b1,/旧分支|海边/u);
  await t.recordSubApiFloorCast(2,[actor('新分支状态')]);
  assert.equal(visible(t,ctx),'新分支状态');
  const cold=trackerFor(ctx);
  assert.equal(trackerFor({...ctx,chat:[...ctx.chat.slice(0,4),savedHost]}).isTimelineFloor(4),false,'只用宿主保存前快照也能否决陈旧祖先');
  assert.equal(cold.isTimelineFloor(4),false,'重建tracker后也要用宿主swipe_info保存的祖先核对旧尾签');
  swipe(a,0);
  t.syncTimeline({mutation:'swipe',index:2});
  assert.equal(t.timelineKey(4),old);
  assert.equal(t.isTimelineFloor(4),true);
  assert.equal(display(t),'旧分支后续活动');
});

test('只保留最近十个有效叙事楼及其全部已结算右滑，删尾重复同文重生不会复活旧位置',async t=>{
  let stored='';
  const oldWindow=globalThis.window;
  globalThis.window={localStorage:{getItem:()=>null,setItem:(key,value)=>{if(key.includes('sub_cast_snapshots')) stored=value;}}};
  t.after(()=>{if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;});
  const ctx={chatId:'日程',chat:[]};const tracker=trackerFor(ctx,true);
  const indices=[];
  for(let i=0;i<12;i++) {
    ctx.chat.push({is_user:true,mes:'继续。'},{role:'tool',content:'工具'},message('反复使用同一段楼层文案'));
    const idx=ctx.chat.length-1;indices.push(idx);
    await tracker.recordSubApiFloorCast(idx,[actor('第'+i+'轮')]);
  }
  const last=ctx.chat.at(-1), index=indices.at(-1);
  for(let s=1;s<=5;s++){
    swipe(last,s,'同段');
    await tracker.recordSubApiFloorCast(index,[actor('分支'+s)]);
  }
  const floors=Object.values(JSON.parse(stored))[0];
  assert.deepEqual(Object.keys(floors).map(Number),indices.slice(-10));
  assert.equal(Object.keys(floors[index]).length,6);
  swipe(last,1);tracker.syncTimeline({mutation:'swipe',index});
  assert.equal(display(tracker),'分支1');
  ctx.chat.splice(indices[9]+1);
  tracker.syncTimeline({mutation:'delete',index:ctx.chat.length});
  assert.equal(display(tracker),'第9轮');
  for(let pass=0;pass<2;pass++){
    ctx.chat.push({is_user:true,mes:'继续。'},{role:'tool',content:'工具'},message('反复使用同一段楼层文案'));
    tracker.syncTimeline({mutation:'render',index:ctx.chat.length-1});
    assert.equal(tracker.getSubApiFloorSnapshot(ctx.chat.length-1),null);
    assert.equal(display(tracker),'第9轮');
    await tracker.recordSubApiFloorCast(ctx.chat.length-1,[actor('删除前'+pass)]);
    ctx.chat.splice(indices[9]+1);
    tracker.syncTimeline({mutation:'delete',index:ctx.chat.length});
  }
  ctx.chat.splice(indices[0]+1);
  tracker.syncTimeline({mutation:'delete',index:ctx.chat.length});
  assert.equal(display(tracker),undefined,'超窗且无初始锚点时回到空态');
});

test('落盘快照只存脱敏角色字段和摘要键，分支变换后恢复对应的swipe_info回执',async t=>{
  const sent=[],oldWindow=globalThis.window;
  globalThis.window={localStorage:{getItem:()=>null,setItem:(key,value)=>sent.push([key,value])}};
  t.after(()=>{if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;});
  const row=message('不应该把整段剧情的开头结尾存入快照键'),ctx={chatId:'隐私测试',chat:[row]};
  const tracker=trackerFor(ctx,true);
  const credential='sk-abcdefghijklmnopqrstuvwxyz012345';
  const raw={...actor('临时凭据 Bearer '+credential),token:credential,history:'整段旧聊天',messages:['旧请求正文'],
    leaveSnapshot:{floorIndex:0,status:'Authorization: Bearer '+credential,secrets:{apiKey:credential}}};
  await tracker.recordSubApiFloorCast(0,[raw]);
  const payload=sent.findLast(([k])=>k.includes('sub_cast_snapshots'))[1];
  assert.ok(!payload.includes(credential));
  assert.doesNotMatch(payload,/整段旧聊天|旧请求正文|整段剧情的开头结尾|apiKey|隐私测试/u);
  const sig=computeAssistantFloorSignature(row);
  attachFloorLife(row,[raw],sig,{status:'updated',trigger:'contact',names:['莉央'],diagnosticBody:'原始请求'});
  recordCastDisclosure(row,{莉央:{throughFloor:0,trailEnd:'车站',completedTask:'',nextPlan:'x'}},tracker.timelineKey(0));
  assert.equal(row.swipe_info[0].extra.livingJapanCastLife[0].receipt.trigger,'contact');
  assert.doesNotMatch(JSON.stringify(row.swipe_info[0].extra),/原始请求/u);
  swipe(row,1,'另一段');assert.equal(readFloorSettlementReceipt(row),null);
  swipe(row,0);assert.equal(readFloorSettlementReceipt(row).trigger,'contact');
});


test('宿主删除一个swipe后重排编号：留存同文分支有原快照，新补分支不能复活已删除的快照',async()=>{
  const row=message('同文'),ctx={chatId:'删除翻页',chat:[row]},t=trackerFor(ctx);
  for(let id=0;id<=2;id++) {
    swipe(row,id,'同文');
    await t.recordSubApiFloorCast(0,[actor('原'+id)]);
  }
  const retained=t.timelineKey(0);
  row.swipes.splice(0,1);row.swipe_info.splice(0,1);row.swipe_id=1;
  t.syncTimeline({mutation:'swipe-delete',index:{messageId:0,swipeId:0,newSwipeId:1}});
  assert.equal(t.timelineKey(0),retained);
  assert.equal(t.getSubApiFloorSnapshot(0)?.rows[0].status,'原2');
  swipe(row,0);
  t.syncTimeline({mutation:'swipe',index:0});
  assert.equal(display(t),'原1');
  swipe(row,2,'同文');
  assert.equal(t.getSubApiFloorSnapshot(0),null);
  await t.recordSubApiFloorCast(0,[actor('后来新建')]);
  swipe(row,3,'内容不同');
  await t.recordSubApiFloorCast(0,[actor('留下的不同文本')]);
  swipe(row,2);
  row.swipes.splice(2,1);row.swipe_info.splice(2,1);row.swipe_id=2;
  // 酒馆先发布删除事件，稍后才把新选中分支的正文画到 mes。
  assert.equal(row.mes,'同文');
  t.syncTimeline({mutation:'swipe-delete',index:{messageId:0,swipeId:2,newSwipeId:2}});
  assert.equal(display(t),'留下的不同文本');
  swipe(row,2);
  assert.equal(t.getSubApiFloorSnapshot(0)?.rows[0].status,'留下的不同文本');
});

test('旧缓存首次只读时即裁掉已不存在的楼和分支，后来新建的同文不能复活旧人物',t=>{
  const ctx={chatId:'旧档',chat:[{is_user:true,mes:'继续'}]};
  const removed=message('重建后的对白也完全相同。');
  const oldKey=computeAssistantFloorSignature(removed,true);
  const key='living_japan_sub_cast_snapshots_v1';
  const saved=new Map([[key,JSON.stringify({旧档:{1:{[oldKey]:{rows:[actor('已删人物状态')]}}}})]]);
  const oldWindow=globalThis.window;
  globalThis.window={localStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)}};
  t.after(()=>{if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;});
  const tracker=trackerFor(ctx,true);
  assert.equal(tracker.getSubApiFloorSnapshot(1),null);
  ctx.chat.push(message(removed.mes));
  assert.equal(tracker.getSubApiFloorSnapshot(1),null);
  assert.equal(trackerFor(ctx,true).getSubApiFloorSnapshot(1),null);
  assert.doesNotMatch(saved.get(key),/已删人物状态/u);
});

test('空的宿主加载占位不剪旧档，只迁入首批真实楼及仍存在的右滑；明确删空则立即剪掉',async t=>{
  const key='living_japan_sub_cast_snapshots_v1';
  const s=text=>computeAssistantFloorSignature(text,true);
  const ctx={chatId:'旧档',chat:[]}, original=message('久违的街口。');
  original.swipes.push('另一篇旧稿。');original.swipe_info.push({extra:{}});
  const legacy=JSON.stringify({旧档:{0:{
    [s(original)]:{rows:[actor('正选旧档')]},
    [s({...original,swipe_id:1,mes:original.swipes[1]})]:{rows:[actor('右滑旧档')]},
    [s({...original,swipe_id:2,mes:'已经删掉的变体。'})]:{rows:[actor('过期右滑')]},
  }}});
  const saved=new Map([[key,legacy]]),oldWindow=globalThis.window;
  globalThis.window={localStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)}};
  t.after(()=>{if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;});
  const tracker=trackerFor(ctx,true);
  assert.equal(tracker.getSubApiFloorSnapshot(0),null);
  await tracker.refresh();
  assert.equal(saved.get(key),legacy);
  ctx.chat.push(original);
  assert.equal(tracker.getSubApiFloorSnapshot(0).rows[0].status,'正选旧档');
  swipe(original,1);
  assert.equal(tracker.getSubApiFloorSnapshot(0).rows[0].status,'右滑旧档');
  swipe(original,2,'已经删掉的变体。');
  assert.equal(tracker.getSubApiFloorSnapshot(0),null);
  ctx.chat.length=0;
  tracker.syncTimeline({mutation:'delete',index:0});
  ctx.chat.push(message('久违的街口。'));
  assert.equal(tracker.getSubApiFloorSnapshot(0),null);
});
