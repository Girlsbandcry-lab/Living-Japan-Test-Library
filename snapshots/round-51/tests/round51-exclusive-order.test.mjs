import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createBaselineEngine } from '../src/baseline.js';
import { createUserStore } from '../src/storage.js';
import { createSession } from '../src/session.js';
import { createAuthorWorkshop } from '../src/author-workshop.js';
import { createMapContentLibrary } from '../src/map-content-library.js';
import { createPlaceReadingIndex, createPlaceReadingLookup } from '../src/place-reading.js';
import { listPlaceExclusiveEntries, renderPlaceExclusiveSection } from '../src/place-exclusive-entries.js';
import { projectSavedNumbers, savedNumberReferences } from '../src/personal-place-aliases.js';

const runtimeData = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url), 'utf8'));
const place = {id:'00851',name:'北庭画室',kind:'facility',regionCode:'13'};
const oldPlace = '00850';
const first = {id:'pex_00851_01',title:'初夏庭院',body:'极清晨的五月庭院。'};
const second = {id:'@work:living-japan/base/ex_0002',legacyOfficialEntry:{placeId:place.id,seq:2},title:'冬日庭院',body:'寒冬时的蓝色庭院。'};
const secondStable = 'pex_00851_02';
const draftOrder = [second.legacyOfficialEntry,{placeId:place.id,seq:1}];
const latest = {id:'pex_00851_03',title:'秋日庭院',body:'新加入的十月庭院。'};
const personal = {id:'pex_personal',title:'个人庭院',body:'主人归来的私人庭院。'};
const originalEntries = [first,second,latest];
const order = [secondStable,'pex_personal',first.id];
const titles = rows=>rows.map(row=>row.title);
const data = (entries=originalEntries)=>({...runtimeData,authorPlaceExclusiveEntries:{[place.id]:entries},
  canonicalPlaceContexts:{rows:{[place.id]:place},aliases:{},adminNodes:{}}});

async function memory(initial = {}, account = 'japan') {
  const files = new Map([['personal.json', initial]]);
  const transportFor = filename=>({filename,read:async()=>structuredClone(files.get(filename) ?? null),write:async value=>files.set(filename,structuredClone(value))});
  const openStore = ()=>createUserStore({boardId:account,mapId:account,transport:transportFor('personal.json')});
  const store = openStore();
  await store.load();
  return {files,transportFor,store,openStore};
}

test('个人排序对编辑列表、独立阅读和同处命中的实际提示词使用同一稳定序列，未列新条目接末尾',()=>{
  const saved={placeExclusiveOrder:{[place.id]:order},placeExclusiveEntries:{[place.id]:[personal]}};
  const engine=createBaselineEngine(data(),saved);
  const ui={engine,bridge:{store:{read:()=>saved}}};
  const expected=['冬日庭院','个人庭院','初夏庭院','秋日庭院'];
  assert.deepEqual(titles(listPlaceExclusiveEntries(ui,place)),expected);
  assert.deepEqual(titles(createPlaceReadingIndex(engine.data,saved).stats(place).entries),expected);
  const result=engine.runEngine([{role:'user',content:'我走到了北庭画室。'}],runtimeData.defaultSettings,
    {directPlaceIds:[place.id],placeExclusiveEntries:saved.placeExclusiveEntries,placeExclusiveOrder:saved.placeExclusiveOrder});
  assert.deepEqual(result.diagnostics.placeExclusiveEntries.selected.map(row=>row.title),expected);
  const prompt=result.text || result.prompt;
  assert.equal(typeof prompt,'string');
  const positions=[second,personal,first,latest].map(row=>prompt.indexOf(row.body));
  assert.ok(positions.every(position=>position>=0));
  assert.deepEqual(positions,[...positions].sort((a,b)=>a-b));
});

test('个人移动只写顺序，关闭再打开仍生效，地点编辑提供可识别的上下移按钮',async()=>{
  const { store,openStore }=await memory();
  const session=createSession({engine:createBaselineEngine(data()),store});
  assert.equal(typeof session.runtime.movePlaceExclusiveEntry,'function');
  assert.deepEqual(titles(await session.runtime.movePlaceExclusiveEntry(place.id,second.id,-1)),['冬日庭院','初夏庭院','秋日庭院']);
  assert.deepEqual(store.read().placeExclusiveOrder,{[place.id]:[secondStable,first.id,latest.id]});
  assert.equal(store.read().placeExclusiveEntries,undefined);
  const reloaded=openStore();
  await reloaded.load();
  const engine=createBaselineEngine(data(),reloaded.read());
  const ui={engine,bridge:{store:reloaded,session}};
  const html=renderPlaceExclusiveSection(ui,place,{context:'editor'});
  assert.match(html,/data-exclusive-action="move-up"/);
  assert.match(html,/data-exclusive-action="move-down"/);
  assert.ok(html.indexOf(second.title)<html.indexOf(first.title));
});

test('备份只覆盖随包地点顺序，旧地点编号和官方旧词条稳定编号仍能投影到当前编号',async()=>{
  const original=await memory({placeExclusiveOrder:{[oldPlace]:[secondStable,first.id],bad:['og'],[place.id]:[first.id,secondStable]}});
  assert.equal(Object.hasOwn(original.store.read().placeExclusiveOrder,'bad'),false);
  const oldSaved={placeExclusiveOrder:{[oldPlace]:[secondStable,first.id]}};
  assert.deepEqual(savedNumberReferences(oldSaved),[oldPlace]);
  const translated=projectSavedNumbers(oldSaved,{[oldPlace]:place.id});
  assert.deepEqual(translated.placeExclusiveOrder,{[place.id]:[secondStable,first.id]});
  assert.deepEqual(projectSavedNumbers(original.store.read(),{[oldPlace]:place.id}).placeExclusiveOrder,{[place.id]:[first.id,secondStable]});
  const recipient=await memory({placeExclusiveOrder:{'00851':['existing'],'00AF0':['another']}});
  await recipient.store.applyImport(recipient.store.previewImport(original.store.exportBackup()));
  assert.deepEqual(recipient.store.read().placeExclusiveOrder,{[oldPlace]:[secondStable,first.id],[place.id]:[first.id,secondStable],'00AF0':['another']});
  const lookup=createPlaceReadingLookup({engine:createBaselineEngine(data()),runtime:{readPlaceData:()=>translated}}, original.store,()=>1);
  assert.deepEqual(titles(lookup().stats(place).entries),['冬日庭院','初夏庭院','秋日庭院']);
});

test('草稿移动只保存目标本身的顺序，个人和其他预览正文不写入，并可导出入库',async()=>{
  const {store, transportFor}=await memory({placeExclusiveEntries:{[place.id]:[personal]}});
  const library=createMapContentLibrary({transportFor,knownBoards:['japan']});
  const workshop=createAuthorWorkshop({transportFor,library,mapId:'japan',store});
  await workshop.load();
  const draft=await workshop.create({authorId:'studio',workId:'rooms',title:'调序试验',version:1});
  await workshop.setTarget(draft.key);
  const previewOnly={id:'@work:demo/nonactive/ex_0001',title:'其他开着的预览',body:'此文禁止复制。'};
  const prepare=async()=>false;
  prepare.resolveWorkshopPlace=async()=>place;
  prepare.readWorkshopExclusive=async()=>[first,second];
  const {runtime}=createSession({engine:createBaselineEngine(data([first,second,previewOnly])),store,workshop,prepareUserData:prepare});
  assert.equal(typeof runtime.movePlaceExclusiveEntry,'function');
  assert.deepEqual(titles(await runtime.movePlaceExclusiveEntry(place.id,second.id,-1)),[second.title,first.title]);
  const saved=await workshop.read(draft.key);
  assert.deepEqual(saved.places,[{id:place.id,exclusiveEntryOrder:draftOrder}]);
  const exported=JSON.parse((await workshop.export(draft.key)).json);
  assert.deepEqual(exported.places[0].exclusiveEntryOrder,draftOrder);
  assert.equal(exported.places[0].exclusiveEntries,undefined);
  await library.install(exported);
  await library.setWorkEnabled('japan','studio','rooms',true);
  const selection=await library.resolveSelection('japan');
  assert.deepEqual(selection.works.at(-1).places[0].exclusiveEntryOrder,draftOrder);
  assert.equal(store.read().placeExclusiveOrder,undefined);
  assert.equal(store.read().placeExclusiveEntries[place.id][0].body,personal.body);
});


test('撤下后恢复使用旧官方词条编号并回到原排序，其他板块无法导入该顺序',async()=>{
  const {store}=await memory({placeExclusiveOrder:{[place.id]:[secondStable,first.id]},
    placeExclusiveEntries:{[place.id]:[{id:secondStable,withdrawn:true,title:second.title}]}});
  const session=createSession({engine:createBaselineEngine(data()),store});
  assert.deepEqual(titles(await session.runtime.readPlaceExclusiveEntries(place.id)),[first.title,latest.title]);
  assert.equal(await session.runtime.restoreWithdrawnExclusive(place.id,secondStable),true);
  assert.deepEqual(titles(await session.runtime.readPlaceExclusiveEntries(place.id)),[second.title,first.title,latest.title]);
  assert.deepEqual(store.read().placeExclusiveOrder,{[place.id]:[secondStable,first.id]});
  const other=await memory({},'heian');
  assert.throws(()=>other.store.previewImport(store.exportBackup()),{code:'BOARD_MISMATCH'});
});

test('把有独立顺序的作品草稿转为个人档时，顺序跟随转发后的词条编号',async()=>{
  const {store,transportFor}=await memory();
  const library=createMapContentLibrary({transportFor,knownBoards:['japan']});
  const workshop=createAuthorWorkshop({transportFor,library,mapId:'japan',store});
  await workshop.load();
  const draft=await workshop.create({authorId:'studio',workId:'transfer',title:'调序移交',version:1});
  const one={id:'@work:studio/transfer/ex_0001',title:first.title,body:first.body};
  const two={id:'@work:studio/transfer/ex_0002',title:second.title,body:second.body};
  await workshop.update(draft.key,file=>{
    file.places=[{id:place.id,exclusiveEntryOrder:[two.id,one.id],exclusiveEntries:[one,two]}];
  });
  await workshop.removeAsset(draft.key,place.id,{mode:'personal'});
  const saved=store.read();
  assert.deepEqual(saved.placeExclusiveOrder?.[place.id],['pex_studio_transfer_ex_0002','pex_studio_transfer_ex_0001']);
  assert.deepEqual(titles(createBaselineEngine(runtimeData,saved).placeExclusiveEntriesFor(place.id)),[two.title,one.title]);
});
