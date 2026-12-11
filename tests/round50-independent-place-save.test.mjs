import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createSession } from '../src/session.js';
import { createBaselineEngine } from '../src/baseline.js';
import { createUserStore } from '../src/storage.js';
import { createAuthorWorkshop } from '../src/author-workshop.js';
import { createMapContentLibrary } from '../src/map-content-library.js';

const base = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url)));
const coordinates = { longitude: 139.69494, latitude: 35.54044 };
const knownParent = {id:'0BIGL', name:'河原町团地', kind:'facility', adminNodeId:'0BD99', adminPath:['0BD99'], regionCode:'14'};

async function fixture(state = {}, parent = null, board = false) {
  const files = new Map([['personal.json', state]]);
  const transportFor = file => ({filename:file, read:async () => structuredClone(files.get(file) || null),
    write:async data => files.set(file, structuredClone(data))});
  const mapId = board ? 'fixture-board' : 'japan';
  const store = createUserStore({mapId,boardId:mapId,transport:transportFor('personal.json')});
  await store.load();
  const library = createMapContentLibrary({transportFor,knownBoards:[mapId]});
  const workshop = createAuthorWorkshop({transportFor,store,library,mapId});
  await workshop.load();
  const prepare = async () => false;
  prepare.resolveBuiltin = async id => id===parent?.id ? parent : null;
  prepare.browseNode = prepare.resolveBuiltin;
  const engine = createBaselineEngine({...base,...(board ? {isolatedBoardRuntime:true,boardId:mapId}: {})});
  return {store,workshop,runtime:createSession({engine,store,prepareUserData:prepare,workshop}).runtime};
}

test('全国地图新建独立点，保存空落点与原独立大区并可以再改名', async () => {
  const {runtime,store} = await fixture();
  const draft = await runtime.readPlaceEdit(null,{isNew:true});
  await runtime.savePlaceEdit(draft.id,{isNew:true,fields:{...draft.values,name:'独立测试星桥',regionCode:'metro'}});
  await runtime.savePlaceEdit(draft.id,{fields:{name:'独立测试星桥二层'}});
  const row = store.read().placeEdits.created[draft.id];
  assert.equal(row.name,'独立测试星桥二层');
  assert.equal(row.coordinates,null);
  assert.equal(row.parentId,null);
  assert.equal(row.adminNodeId,null);
  assert.equal(row.regionCode,'00');
});

test('把自己的具坐标地点改作独立空间会清除已不适用的行政归属', async () => {
  const {runtime,store} = await fixture({placeEdits:{created:{ZZZZV:{name:'幸区测试住所',parentId:knownParent.id,
    coordinates,regionCode:'14',adminNodeId:'0BD99',adminPath:['0BD99']}},overrides:{}}},knownParent);
  const saved = await runtime.savePlaceEdit('ZZZZV',{fields:{parentId:null,coordinates:null}});
  const row = store.read().placeEdits.created.ZZZZV;
  assert.equal(row.regionCode,'00');
  assert.equal(row.parentId,null);
  assert.equal(saved.values.adminNodeId,null);
  assert.deepEqual(saved.values.adminPath,[]);
});

test('已存失联个人点改正文或表面名仍保留声明的父号', async () => {
  const {runtime,store}=await fixture({placeEdits:{created:{ZZZZV:{name:'幸区测试住所',parentId:'0BIGL',
    coordinates,regionCode:'14',adminNodeId:'0BD99',adminPath:['0BD99']}},overrides:{}}});
  const before=await runtime.readPlaceEdit('ZZZZV');
  const slot=before.bodyVariants[0].slotKey;
  await runtime.savePlaceEdit('ZZZZV',{fields:{name:'幸区测试住所修订'},bodies:{[slot]:'隔离测试正文'}});
  assert.equal(store.read().placeEdits.created.ZZZZV.parentId,'0BIGL');
  assert.equal(store.read().placeEdits.created.ZZZZV.adminNodeId,'0BD99');
  assert.equal((await runtime.readPlaceEdit('ZZZZV')).bodyVariants[0].body,'隔离测试正文');
});

test('作者草稿可留下空父号与空落点，地区号不取自背景地图', async () => {
  const {runtime,workshop} = await fixture();
  const work = await workshop.create({authorId:'round50',workId:'independent',title:'独立空间测试稿',version:1});
  await workshop.setTarget(work.key);
  const draft=await runtime.readPlaceEdit(null,{isNew:true});
  await runtime.savePlaceEdit(draft.id,{isNew:true,writeTarget:draft.writeTarget,fields:{...draft.values,
    name:'无坐标作者空间',regionCode:'metro'}});
  const row=(await workshop.read(work.key)).places.find(item=>item.id===draft.id);
  assert.equal(row.parentId,null);
  assert.equal(row.coordinates,null);
  assert.equal(row.regionCode,'00');
  assert.equal((await runtime.readPlaceEdit(draft.id,{writeTarget:draft.writeTarget})).values.regionCode,'00');
});

test('有上级的日本地点和独立板块地点可以留空坐标保存', async () => {
  const {runtime}=await fixture({},knownParent);
  const draft=await runtime.readPlaceEdit(null,{isNew:true,parentId:knownParent.id});
  const saved = await runtime.savePlaceEdit(draft.id,{isNew:true,fields:{...draft.values,name:'未落点的楼内房间'}});
  assert.equal(saved.values.parentId, knownParent.id);
  assert.equal(saved.values.coordinates ?? null, null);
  const board=(await fixture({},null,true)).runtime;
  const boardDraft=await board.readPlaceEdit(null,{isNew:true});
  const room = await board.savePlaceEdit(boardDraft.id,{isNew:true,fields:{...boardDraft.values,name:'未落点的板块房间'}});
  assert.equal(room.values.name, '未落点的板块房间');
  assert.equal(room.values.coordinates ?? null,null);
});


test('仅改名称时保留旧个人点已有辖区，即使存档没有地图落点', async () => {
  const state={placeEdits:{created:{ZZZZV:{name:'旧保存点',coordinates:null,parentId:null,
    regionCode:'14',adminNodeId:'0BD99',adminPath:['0BD99']}},overrides:{}}};
  const {runtime,store}=await fixture(state);
  await runtime.savePlaceEdit('ZZZZV',{fields:{name:'旧保存点改名'}});
  const row=store.read().placeEdits.created.ZZZZV;
  assert.equal(row.regionCode,'14');
  assert.equal(row.adminNodeId,'0BD99');
  assert.deepEqual(row.adminPath,['0BD99']);
});

test('旧作者草稿有辖区，没有上级或坐标字段，仅改名时保持原有归属字段', async () => {
  const {runtime,workshop}=await fixture();
  const work=await workshop.create({authorId:'round50',workId:'legacy',title:'旧作品存稿',version:1});
  await workshop.setTarget(work.key);
  const draft=await runtime.readPlaceEdit(null,{isNew:true});
  await workshop.update(work.key,file=>{file.places.push({id:draft.id,name:'旧作者保存点',regionCode:'14'});});
  await runtime.savePlaceEdit(draft.id,{writeTarget:draft.writeTarget,fields:{name:'旧作者保存点改名'}});
  const row=(await workshop.read(work.key)).places.find(item=>item.id===draft.id);
  assert.equal(row.regionCode,'14');
  assert.ok(!Object.hasOwn(row,'parentId')&&!Object.hasOwn(row,'coordinates'));
});
