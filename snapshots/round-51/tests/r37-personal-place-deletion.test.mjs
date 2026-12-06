import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createBaselineEngine, userPackageId } from '../src/baseline.js';
import { createSession } from '../src/session.js';
import { createUserStore } from '../src/storage.js';
import { stopPair } from '../src/rail-line-edits.js';

const base = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url)));
const target = 'ZZZZZ', child = 'ZZZZY', parent = '0BL62', other = 'ZZZZX';
const personal = name => ({name, type:'具名地点', coordinates:{longitude:139.7,latitude:35.6}});
const shortcut = (id, name) => ({slotId:'favorite_1', displayName:'下班', entityId:id, name});
const extraSlot = 'personal:extra-leaf';
const branch = userPackageId(extraSlot);
async function setup(seed, {official = {}, fail = false} = {}) {
  let data = structuredClone(seed), writes = 0;
  const store = createUserStore({transport:{
    read: async () => structuredClone(data),
    write: async next => { if (fail) throw new Error('本次磁盘写入失败'); data=structuredClone(next);writes++; },
  }});
  await store.load();
  const engine=createBaselineEngine(structuredClone(base));
  const prepare=Object.assign(async()=>false,{resolveBuiltin:async id=>official[id] || null});
  const session=createSession({engine,store,prepareUserData:prepare});
  return {store,session,readFile:()=>structuredClone(data),writes:()=>writes};
}
function seed() {
  return {
    revision:1,
    placeEdits:{created:{
      [target]:{...personal('个人母站'),parentId:parent},
      [child]:{...personal('楼内子店'),parentId:target},
      [other]:{...personal('旁边另一家店'),parentId:parent},
    },overrides:{}},
    personalPlaces:{[child]:{...personal('楼内子店'),parentId:target,activationParentIds:[target]}},
    extensionUi:{favorites:[shortcut(target,'个人母站'),shortcut(other,'另一家店')]},
    livingJapanUIPreferences:{transitFavoritePlaces:{slots:[{slotId:'favorite_1',displayName:'家',endpoint:{id:target,name:'个人母站'}},shortcut(other,'另一家店')]}},
    livingJapanSettings:{unfavoritedPlaceIds:[target,other],packages:{[branch]:false,'unrelated-id':false}},
    customSlots:{[extraSlot]:{id:extraSlot,name:'个人母站二号稿',entityId:target,layer:'EX'}},
    livingJapanTextOverrides:{records:{},orphans:{['P/'+branch]:{packageId:branch,body:'另外一份专稿'}}},
    railLineEdits:{line:{id:'line',name:'本人线路',sections:[
      {id:'seg',stops:[parent,target,other],closed:false,removedEdges:[],minutes:{[stopPair(parent,target)]:3,[stopPair(target,other)]:4}},
      {id:'unchanged',stops:[parent,other],closed:false,removedEdges:[],minutes:{[stopPair(parent,other)]:8}}
    ],stations:{[target]:{stationId:target,placeId:target,label:'个人母站'},[other]:{stationId:other,placeId:other,label:'邻站',aliases:[other,target]}}}},
  };
}
test('删除个人母站时释放两代地图常用槽，保留自定义槽名、其他地点和线路；旧正文及子店快照同步消失',async()=>{
  const d=seed(), {session,store,readFile}=await setup(d);
  const r=await session.runtime.deletePlaceEdit(target);assert.equal(r.reparentedCount,1);
  const state=readFile();
  assert.equal(state.placeEdits.created[child].parentId,parent);
  assert.equal(state.personalPlaces[child].parentId,parent);
  assert.deepEqual(state.personalPlaces[child].activationParentIds,[]);
  assert.deepEqual(state.extensionUi.favorites,[{slotId:'favorite_1',displayName:'下班'},d.extensionUi.favorites[1]]);
  assert.deepEqual(state.livingJapanUIPreferences.transitFavoritePlaces.slots,[{slotId:'favorite_1',displayName:'家'},d.livingJapanUIPreferences.transitFavoritePlaces.slots[1]]);
  assert.deepEqual(state.livingJapanSettings.unfavoritedPlaceIds,[other]);
  assert(!Object.hasOwn(state.customSlots,extraSlot));
  assert(!Object.hasOwn(state.livingJapanSettings.packages,branch));
  assert(!Object.hasOwn(state.livingJapanTextOverrides.orphans,'P/'+branch));
  assert.equal(state.livingJapanSettings.packages['unrelated-id'],false);
  assert.deepEqual(state.railLineEdits.line.sections[0].stops,[parent,other]);
  assert.deepEqual(state.railLineEdits.line.sections[0].minutes,{});
  assert.deepEqual(state.railLineEdits.line.sections[1],d.railLineEdits.line.sections[1]);
  assert.deepEqual(state.railLineEdits.line.stations[other].aliases,[other]);
  assert(!JSON.stringify(state).includes(target));
  assert(!JSON.stringify(await store.load()).includes(target));
});
test('历史导入的个人表与正式作品重号时拒绝删除；写入失败时原件及下属位置均保留',async()=>{
  const d=seed(), official={[target]:{id:target,name:'作者站点',canonicalPlace:true}};
  const protectedState=await setup(d,{official});
  await assert.rejects(protectedState.session.runtime.deletePlaceEdit(target),/只能删除个人自建点位/);
  assert.equal(protectedState.writes(),0);
  assert.deepEqual(protectedState.readFile(),d);
  const failed=await setup(d,{fail:true});
  await assert.rejects(failed.session.runtime.deletePlaceEdit(target),/本次磁盘写入失败/);
  assert.deepEqual(failed.readFile(),d);
  assert.equal(failed.store.read().placeEdits.created[child].parentId,target);
});

test('一次删除只写盘一次，保留与被删点位无关的历史个人快照', async () => {
  const original = seed();
  original.personalPlaces['0BLEX'] = {...personal('另一处历史地点'), parentId: parent};
  const {session,store,writes} = await setup(original);
  const untouched = store.read().personalPlaces['0BLEX'];
  assert.equal(untouched.name, '另一处历史地点');
  await session.runtime.deletePlaceEdit(target);
  assert.equal(writes(), 1);
  assert.deepEqual((await store.load()).personalPlaces['0BLEX'], untouched);
});
