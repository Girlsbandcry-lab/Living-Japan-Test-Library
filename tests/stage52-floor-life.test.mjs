import test from 'node:test';
import assert from 'node:assert/strict';
import {attachFloorLife,computeAssistantFloorSignature,createCastFloorTracker,formatFloorCastTagBlock} from '../src/cast-tag-parser.js';
import {ANCHOR_ENTRY_COMMENT} from '../src/cast-character-reader.js';

test('冷启动复用本楼已渲染的角色据点，预取和结果写回均不重开世界书',async()=>{
  const counters = {book:0,card:0,scan:0};
  const msg = {is_user:false,mes:'正文。\n<time_loc>\nLocation：雨港\n</time_loc>'};
  const ctx = {chatId:'cold',characterId:0,characters:[{name:'夏树',data:{extensions:{world:'角色书'}}}],chat:[msg],
    loadWorldInfo(){counters.book++;},unshallowCharacter(){counters.card++;}};
  const tracker=createCastFloorTracker({getContext:()=>ctx,getSettings:()=>({}),persistSubSnapshots:false,
    getPrepareRequest:()=>async()=>{counters.scan++;}});
  const info=await tracker.getPostReplyCardInfo(ctx,{activatedLore:[{title:ANCHOR_ENTRY_COMMENT,
    content:'[角色常驻活动据点]\n- 弦音\n  住处：雨港·旧公寓'}]});
  assert.equal(info.anchoredCharacters[0].name,'弦音');
  assert.equal(info.playableCards[0].name,'夏树');
  await tracker.recordSubApiFloorCast(0,[{name:'弦音',rawPlace:'在场',isPresent:true}]);
  assert.deepEqual(counters,{book:0,card:0,scan:0});
});

test('随楼保存个人事项与离场记录，重开、翻页、原地改文及保存失败均按当前正文回读',()=>{
  const row={name:'弦音',isPresent:false,rawPlace:'雨港',status:'修琴',personalTask:'在白帆琴行修琴',nextPlan:'等店员来电',
    relation:'邻近',reunionPending:true,lastUpdatedFloor:3,lastSceneEventFloor:5,taskProgress:'已交定金',
    leaveSnapshot:{floorIndex:5,time:'06:00',place:'车站',relation:'同场',status:'带着旧琴',partingNote:'弦音挥手道别'}};
  const original='雨落了。\n'+formatFloorCastTagBlock([row]);
  const msg={is_user:false,mes:original,swipe_id:0,extra:{display_text:'现有显示'}};
  const ctx={chatId:'life',chat:[msg]};
  const tracker=()=>createCastFloorTracker({getContext:()=>ctx,persistSubSnapshots:false});
  const read=()=>tracker().listPreviousFloorRows(1)[0];
  const undo=attachFloorLife(msg,[row],computeAssistantFloorSignature(msg));
  assert.equal(read().personalTask,row.personalTask);
  assert.equal(read().reunionPending,true);
  assert.equal(read().leaveSnapshot.partingNote,row.leaveSnapshot.partingNote);
  assert.equal(read().taskProgress,row.taskProgress);
  msg.swipe_id=1;
  assert.equal(read().personalTask,undefined);
  msg.swipe_id=0;msg.mes=original.replace('雨落了','雪落了');
  assert.equal(read().personalTask,undefined);
  msg.mes=original; undo();
  assert.deepEqual(msg.extra,{display_text:'现有显示'});
  assert.equal(read().personalTask,undefined);
});
