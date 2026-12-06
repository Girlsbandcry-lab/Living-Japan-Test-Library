import test from 'node:test';
import assert from 'node:assert/strict';
import { createMapContentLibrary } from '../src/map-content-library.js';
import { createUserStore } from '../src/storage.js';
import { createSession } from '../src/session.js';
import { createAuthorWorkshop } from '../src/author-workshop.js';
import { composeMapPlaces } from '../src/map-document-composition.js';
import { createBoardCatalog } from '../src/board-catalog.js';

const mapId = 'japan';
const head = { authorId: 'studio', workId: 'river-walk', title: '河边散步', version: 1 };
const targetId = '00041';
const districtId = '00040';
const point = { name: '路边商店', parentId: districtId, coordinates: { latitude: 35, longitude: 139 } };

async function setup(initial = {}, onPreview = async () => {}, bundled) {
  const files = new Map(Object.keys(initial).length ? [['personal.json', initial]] : []);
  const transportFor = filename => ({ filename, read: async () => structuredClone(files.get(filename) ?? null),
    write: async value => files.set(filename, structuredClone(value)) });
  const store = createUserStore({ transport: transportFor('personal.json'), mapId, boardId: mapId });
  await store.load();
  const library = createMapContentLibrary({ transportFor, knownBoards: [mapId],
    loadBundledPlaces:bundled && (async () => ({work:bundled,favoriteIds:[]})),validatePlacement:(_file,_index,pair) =>
    composeMapPlaces({work:pair.work,works:pair.works,basePlace:id => id === districtId ? {id,name:'旧市区',isAdministrative:true} : id === targetId ? {id,...point} : null}) });
  const open = () => createAuthorWorkshop({ transportFor, library, mapId, store, onPreview });
  const workshop = open();
  await workshop.load();
  return { files, store, library, workshop, open };
}

test('草稿预览分别保留，切换写入目标与冷启动均独立于个人档', async () => {
  let previewed;
  const { files, workshop, open } = await setup({}, drafts => { previewed = drafts.map(file => file.workId); });
  const a = await workshop.create(head);
  const b = await workshop.create({ ...head, workId: 'back-street', title: '小巷' });
  assert.deepEqual(workshop.getTarget(), { type: 'personal' });
  await workshop.setPreview(a.key, true);
  await workshop.setPreview(b.key, true);
  await workshop.setTarget(a.key);
  assert.equal(workshop.getTarget().key, a.key);
  await workshop.setTarget(b.key);
  assert.equal(workshop.getTarget().key, b.key);
  assert.deepEqual(previewed, ['river-walk', 'back-street']);
  await workshop.setPreview(b.key, false);
  assert.deepEqual(previewed, ['river-walk']);
  assert.equal(workshop.getTarget().key, b.key);
  const reopened = open();
  await reopened.load();
  assert.deepEqual(reopened.getTarget(), { type: 'personal' });
  assert.deepEqual((await reopened.getPreviews()).map(file => file.workId), ['river-walk']);
  assert.equal(files.has('personal.json'), false);
});

test('复制成组个人地点保留原件和用户文稿，草稿父子引用以及专属词条重发正式编号', async () => {
  const initial = {
    placeEdits: { created: { ZZZZY: point, ZZZZZ: { ...point, name: '楼内小店', parentId: 'ZZZZY' } }, overrides: { [targetId]: { summary: '个人简介' } } },
    placeBodyOverrides: { ZZZZZ: { main: { body: '楼内正文' } } },
    placeExclusiveEntries: { ZZZZZ: [{ id: 'pex_local', title: '午后', body: '午后限定', conditions: { weekdays: ['Mon'] } }] },
  };
  const { store, workshop } = await setup(initial);
  const draft = await workshop.create(head);
  await workshop.migratePersonal(draft.key, ['ZZZZY', 'ZZZZZ', targetId], { mode: 'copy' });
  assert.equal(store.read().placeEdits.created.ZZZZZ.parentId, 'ZZZZY');
  const file = await workshop.read(draft.key);
  const child = file.places.find(row => row.name === '楼内小店');
  assert.equal(child.parentId, '@work:studio/river-walk/p0001');
  assert.equal(child.body, '楼内正文');
  assert.equal(child.exclusiveEntries[0].id, '@work:studio/river-walk/ex_0001');
  assert.equal(file.places.find(row => row.id === targetId).summary, '个人简介');
});

test('移交个人修改只清除成功迁入的资料，未选子点保留并回到原上级', async () => {
  const initial = {
    placeEdits: { created: { ZZZZY: point, ZZZZZ: { ...point, name: '未选的子店', parentId: 'ZZZZY' } }, overrides: { [targetId]: { summary: '个人简介', bindings: [{ categoryId: 'custom' }] } } },
    placeBodyOverrides: { [targetId]: { main: { body: '常驻正文' }, 'segment:summer': { body: '个人夏季资料' } } },
  };
  const { store, workshop } = await setup(initial);
  const draft = await workshop.create(head);
  await workshop.migratePersonal(draft.key, ['ZZZZY', targetId], { mode: 'move' });
  const file = await workshop.read(draft.key);
  assert.equal(file.places.find(row => row.id === targetId).body, '常驻正文');
  assert.equal(store.read().placeEdits.created.ZZZZY, undefined);
  assert.equal(store.read().placeEdits.created.ZZZZZ.parentId, districtId);
  assert.equal(store.read().placeEdits.overrides[targetId].summary, undefined);
  assert.equal(store.read().placeEdits.overrides[targetId].bindings[0].categoryId, 'custom');
  assert.equal(store.read().placeBodyOverrides[targetId].main, undefined);
  assert.equal(store.read().placeBodyOverrides[targetId]['segment:summer'].body, '个人夏季资料');
});

test('草稿导出前拦住空壳，修正后由正式作品库重新安装', async () => {
  const { workshop, library } = await setup();
  const draft = await workshop.create(head);
  await workshop.update(draft.key, file => file.places.push({ id: '@work:studio/river-walk/p0001', name: '空壳', body: '　' }));
  await assert.rejects(workshop.export(draft.key), /常驻正文/);
  await workshop.update(draft.key, file => { file.places[0].body = '河边正文'; });
  const out = await workshop.export(draft.key);
  assert.equal(out.filename, 'studio__river-walk_v1.json');
  assert.equal(await library.install(out.json), true);
});

test('导出阻挡私人编号、孤立上级、循环和无效生活带；合法的局部官方修改仍可导出', async () => {
  const { workshop } = await setup();
  const draft = await workshop.create(head), id = '@work:studio/river-walk/p0001';
  const replace = places => workshop.update(draft.key,file => { file.places = places; });
  await replace([{id:'ZZZZY',name:'个人未迁号'}]);
  await assert.rejects(workshop.export(draft.key),/个人地点编号/);
  await replace([{id,name:'点位',parentId:'00049'}]);
  await assert.rejects(workshop.export(draft.key),/找不到上级/);
  await replace([{id,name:'点位',parentId:id}]);
  await assert.rejects(workshop.export(draft.key),/循环/);
  await replace([{id,name:'点位',boundaryGeometry:{type:'Polygon',coordinates:[[[139,35],[139,35]]]}}]);
  await assert.rejects(workshop.export(draft.key),/生活带范围或主坐标/);
  await replace([{id:targetId,summary:'官方点位的草稿简介'}]);
  assert.equal(JSON.parse((await workshop.export(draft.key)).json).places[0].summary,'官方点位的草稿简介');
});

test('同一官方地点可以只移交勾选的专属词条，个人简介和另一条专属保持可用', async () => {
  const {workshop,store} = await setup({placeEdits:{overrides:{[targetId]:{summary:'不迁出的简介'}}},
    placeExclusiveEntries:{[targetId]:[{id:'pex_one',title:'只迁这条',body:'新稿'},{id:'pex_two',title:'仍在个人档',body:'原稿'}]}});
  const draft = await workshop.create(head);
  await workshop.migratePersonal(draft.key,[{id:targetId,piece:'entry',entryId:'pex_one'}],{mode:'move'});
  const row = (await workshop.read(draft.key)).places[0];
  assert.equal(row.exclusiveEntries[0].id,'@work:studio/river-walk/ex_0001');
  assert.equal(row.summary,undefined);
  assert.equal(store.read().placeEdits.overrides[targetId].summary,'不迁出的简介');
  assert.deepEqual(store.read().placeExclusiveEntries[targetId].map(entry=>entry.id),['pex_two']);
});

test('旧个人档改过的官方专属保留上游身份，发行文件只保存结构引用', async () => {
  const legacy = 'pex_00041_01';
  const builtin = {format:'living-japan-author-places',schemaVersion:1,mapId,authorId:'living-japan',workId:'metro-places',
    title:'内置作品',version:4,places:[{id:targetId,name:'路边商店',exclusiveEntries:[{id:legacy,title:'雨天',body:'官方原文'}]}]};
  const initial = {placeExclusiveEntries:{[targetId]:[{id:legacy,title:'雨天',body:'个人改稿',source:'author',customized:true}]}};
  const {workshop,store,library} = await setup(initial,undefined,builtin);
  await library.list();
  const draft = await workshop.create(head);
  await workshop.migratePersonal(draft.key,[{id:targetId,piece:'entry',entryId:legacy}],{mode:'move'});
  const {json} = await workshop.export(draft.key);
  const entry = JSON.parse(json).places[0].exclusiveEntries[0];
  assert.match(entry.id,/^@work:/);
  assert.deepEqual(entry.legacyOfficialEntry,{placeId:targetId,seq:1});
  assert.equal(entry.body,'个人改稿');
  assert.equal(json.includes('pex_'),false);
  assert.equal(store.read().placeExclusiveEntries[targetId],undefined);
});

test('板块地图实时预览撤下与改名，可恢复原几何层地点', async () => {
  const otherId = '00042';
  const board = {id:'parallel',name:'小板块',groups:[],places:[{id:targetId,...point},{id:otherId,...point,name:'另一处'}]};
  const catalog = createBoardCatalog(board,{data:{}});
  await catalog.prepare({});
  catalog.setAuthorPlaces([{id:targetId,...point,name:'新展示名'}],[otherId]);
  assert.equal((await catalog.resolve(targetId)).name,'新展示名');
  assert.equal(await catalog.resolve(otherId),undefined);
  catalog.setAuthorPlaces([],[]);
  assert.equal((await catalog.resolve(targetId)).name,point.name);
  assert.equal((await catalog.resolve(otherId)).name,'另一处');
});

test('工坊地点与专属词条由真实会话写进草稿，个人文件字节保持一致', async () => {
  const initial = { placeEdits: { overrides: { [targetId]: { name: '个人旧名' } } } };
  const { files, store, workshop } = await setup(initial);
  const before = files.get('personal.json');
  const draft = await workshop.create(head);
  await workshop.setTarget(draft.key);
  const engine = { data: { settingsKey: 'livingJapanSettings', textOverrideKey: 'livingJapanTextOverrides', packages: [], editableTextSlots: { slots: {} } },
    normalizeSettings: x => x, normalizeTextOverrides: x => x, normalizeUIPreferences: x => x };
  const prepare = async () => false;
  prepare.resolveBuiltin = async id => id === targetId ? { id, ...point } : null;
  prepare.browseNode = async id => id === districtId ? { id, name: '市区', type: '行政区', regionCode: 'metro' } : null;
  const { runtime } = createSession({ engine, store, workshop, prepareUserData: prepare });
  const model = await runtime.readPlaceEdit(null, { isNew: true, parentId: districtId });
  assert.equal(model.id, '@work:studio/river-walk/p0001');
  await runtime.savePlaceEdit(model.id, { isNew: true, writeTarget: model.writeTarget, fields: point });
  await runtime.savePlaceEdit(targetId, { writeTarget: model.writeTarget, fields: { summary: '作品介绍' } });
  const edited = await runtime.readPlaceEdit(targetId);
  assert.equal(edited.values.name, '路边商店');
  assert.equal(edited.personalShadowed, true);
  await runtime.savePlaceExclusiveEntries(targetId, [{ id: 'pex_local', title: '下雨', body: '雨棚' }], { writeTarget: model.writeTarget });
  const file = await workshop.read(draft.key);
  assert.equal(file.places.find(row => row.id === targetId).exclusiveEntries[0].id, '@work:studio/river-walk/ex_0001');
  assert.deepEqual(files.get('personal.json'), before);
});

test('工坊框选新带和归属同次落草稿，移出生活带后官方散点恢复原市区', async () => {
  const {files,store,workshop} = await setup();
  const draft = await workshop.create(head);
  await workshop.setTarget(draft.key);
  const engine = {data:{settingsKey:'livingJapanSettings',textOverrideKey:'livingJapanTextOverrides',packages:[],editableTextSlots:{slots:{}}},
    normalizeSettings:x=>x,normalizeTextOverrides:x=>x,normalizeUIPreferences:x=>x};
  const rows = { [districtId]:{id:districtId,name:'市区',type:'行政区',kind:'ward',isAdministrative:true,regionCode:'metro'},
    [targetId]:{id:targetId,...point,adminNodeId:districtId,parents:[{id:districtId}],kind:'content_object'} };
  const prepare = async () => false;
  prepare.resolveBuiltin = id => rows[id];
  prepare.browseNode = id => rows[id];
  const {runtime} = createSession({engine,store,workshop,prepareUserData:prepare});
  const area = await runtime.readPlaceEdit(null,{isNew:true,parentId:districtId});
  await runtime.savePlaceEdit(area.id,{isNew:true,writeTarget:area.writeTarget,fields:{...point,name:'圈内生活带',typeId:'ex.living-belt.small-belt',
    boundaryGeometry:{type:'Polygon',coordinates:[[[139,35],[139.1,35],[139,35.1],[139,35]]]}},
    livingAreaMembership:{adminNodeId:districtId,adoptIds:[targetId]}});
  const preview = await workshop.read(draft.key);
  assert.equal(preview.places.find(row=>row.id===targetId).parentId,area.id);
  assert.equal(preview.places.find(row=>row.id===targetId).livingAreaSourceAdminId,districtId);
  assert.equal(files.has('personal.json'),false);
  await workshop.removeAsset(draft.key,area.id,{mode:'delete'});
  const remaining = (await workshop.read(draft.key)).places.find(row=>row.id===targetId);
  assert.equal(remaining.parentId,districtId);
  assert.equal(remaining.livingAreaSourceAdminId,undefined);
  assert.equal(files.has('personal.json'),false);
});
