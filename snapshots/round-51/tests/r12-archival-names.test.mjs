import test from 'node:test';
import assert from 'node:assert/strict';
import {personalPlaceSnapshots,personalPrimarySlots} from '../src/personal-place-data.js';
import {placeEditSlotId} from '../src/place-edits.js';
import {injectionName} from '../src/injection-names.js';

test('旧个人快照只有存档原名时保留原记录，同时不把原名登记成地点词条触发词',()=>{
  const id='05ECS', originalName='独立的归档原串', container={materialLibrary:{places:{[id]:{originalName}}}};
  const row=personalPlaceSnapshots(container).get(id);
  assert.equal(row.originalName,originalName);
  assert.ok(!row.name);
  const slotId=placeEditSlotId(id);
  assert.deepEqual(personalPrimarySlots({},container,{[slotId]:{id:slotId,entityId:id,name:''}}),{});
  assert.equal(container.materialLibrary.places[id].originalName,originalName);
  const current={canonicalPlaceContexts:{rows:{[id]:{id,name:'当前地点名'}}}};
  assert.equal(personalPrimarySlots(current,container)[slotId].name,'当前地点名');
});
test('手工追加与路线说明采用正式地点名，只有存档原名时不会把它送进输入框',()=>{
  assert.equal(injectionName({id:'05ECS',name:'当前地点名',originalName:'只供对照'}),'当前地点名');
  assert.equal(injectionName({id:'05ECS',originalName:'只供对照'}),'');
});
