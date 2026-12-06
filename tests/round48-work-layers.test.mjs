import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as numbers from '../src/place-numbers.js';
import { validateContentFile } from '../src/content-file.js';
import { createUserStore } from '../src/storage.js';
import { createMapContentLibrary } from '../src/map-content-library.js';
import { composeMapPlaces } from '../src/map-document-composition.js';
import { applyPlaceEdit } from '../src/place-edits.js';
import { mergePlaceExclusiveEntriesForPlace } from '../src/place-exclusive-entries.js';
import * as placeCatalog from '../src/catalog.js';
import { prepareSearchFields, tokenizeSearchQuery } from '../src/search-text.js';
const { createCatalog } = placeCatalog;

const workFormat = 'living-japan-author-places';
const bundled = JSON.parse(await readFile(new URL('../data/materials/japan-metro-places-SDQ20261130-v4.json', import.meta.url)));
const placeId = '@work:alpha/stages/p0001';
const entryId = '@work:alpha/stages/ex_0001';
const work = (authorId = 'alpha', workId = 'stages', places = [{ id: placeId, name: '原创展廊' }], extra = {}) => ({
  format: workFormat, schemaVersion: 1, mapId: 'japan', authorId, workId, title: authorId, version: 1, places, ...extra,
});
const entry = (id, title) => ({ id, title, body: '词条正文' });
const code = (authorId, workId) => JSON.stringify([authorId, workId]);
function memoryLibrary() {
  const files = new Map();
  const transportFor = name => ({
    read: async () => structuredClone(files.get(name) ?? null),
    write: async value => { files.set(name, structuredClone(value)); },
  });
  const resolver = async (_file, _index, pair) => composeMapPlaces({ ...pair, basePlace: id => ({
    id, name: '公开底表', adminNodeId: '00004', adminNodes:[{id:'00004',name:'川崎区'}], coordinates: {longitude: 139, latitude: 35},
  }) });
  const library = createMapContentLibrary({
    transportFor, knownBoards: ['japan'],
    loadBundledPlaces: async () => ({ work: bundled, favoriteIds: ['00120'] }),
    validatePlacement: resolver,
  });
  return { library, files };
}
const getWorks = selection => selection.works ?? (selection.work ? [selection.work] : []);

test('地点实体识别作品空间，个人计数仍使用五位短号', () => {
  assert.equal(numbers.isShortPlaceNumber('0F0G8'), true);
  assert.equal(numbers.isShortPlaceNumber('U0000'), true);
  assert.equal(numbers.isShortPlaceNumber(placeId), false);
  assert.equal(numbers.isWorkPlaceId(placeId), true);
  assert.equal(numbers.isWorkPlaceId(entryId), false);
  assert.equal(numbers.isPlaceEntityId(placeId), true);
  assert.equal(numbers.isPlaceEntityId('@work:Alpha/stages/p0001'), false);
});

test('发布文件接受合法作品 ID、继承 ID、短号补丁和历史官方包', () => {
  assert.equal(validateContentFile(bundled).valid, true);
  const derivative = work('bravo', 'edition', [
    { id: placeId, name: '保留上游编号', exclusiveEntries: [entry(entryId, '上游词条')] },
    { id: '@work:bravo/edition/p10000', name: '衍生新增', parentId: placeId },
    { id: '0F0G7', summary: '对官方地点的补充' },
  ], { lineageId: 'alpha/stages', basedOn: { authorId:'alpha', workId:'stages', version:1, title:'上游' },
    nextPlaceSeq: 10001, nextExclusiveSeq: 1 });
  assert.deepEqual(validateContentFile(derivative), { valid: true, errors: [] });
});

test('作品发行文件排除个人地点、个人父级与个人专属词条', () => {
  assert.equal(validateContentFile(work('alpha', 'stages', [{ id: 'U0000', name: '个人' }])).valid, false);
  assert.equal(validateContentFile(work('alpha', 'stages', [{ id: placeId, name: '新建', parentId:'ZZZZZ' }])).valid, false);
  assert.equal(validateContentFile(work('alpha', 'stages', [{ id: placeId, name: '新建', exclusiveEntries:[entry('pex_personal-draft', '个人')] }])).valid, false);
  assert.equal(validateContentFile(work('alpha', 'stages', [{ id: '00120', summary: '补丁',
    exclusiveEntries:[entry('pex_00120_01', '新文件不可直接使用旧编号')] }], {nextExclusiveSeq: 2})).valid, false);
});

test('供编辑器使用的计数删点不回收，超过 9999 后自然增长', () => {
  const draft = work('alpha', 'stages', [{ id: '@work:alpha/stages/p0002', name: '旧点' },{
    id: '@work:older/vendor/p9999', name: '继承名额不占本地计数',
    exclusiveEntries:[entry('@work:alpha/stages/ex_9999', '旧词条')],
  }]);
  const allocated = numbers.reserveWorkPlaceId(draft);
  assert.equal(allocated, '@work:alpha/stages/p0003');
  draft.places.push({ id: allocated, name: '后来删除' });
  draft.places.pop();
  assert.equal(numbers.reserveWorkPlaceId(draft), '@work:alpha/stages/p0004');
  assert.equal(numbers.reserveWorkExclusiveId(draft), '@work:alpha/stages/ex_10000');
});

test('新导出的官方旧词条使用结构化映射，零旧编号字面值且玩家旧覆盖仍生效', async () => {
  const { library } = memoryLibrary();
  const source = work('alpha','stages',[{id:'00120',name:'旧地点',
    exclusiveEntries:[entry('pex_00120_01','沿用真实官方旧词条')], withdrawnExclusiveEntryIds:['pex_00120_02']}],
    {lineageId:'alpha/stages'});
  const upgraded = await library.preflightDraftExport(source);
  assert.equal(source.places[0].exclusiveEntries[0].id,'pex_00120_01');
  const [converted] = upgraded.places[0].exclusiveEntries;
  assert.match(converted.id,/^@work:living-japan\/metro-places\/ex_[0-9]{4,}$/);
  assert.deepEqual(converted.legacyOfficialEntry,{placeId:'00120',seq:1});
  assert.deepEqual(upgraded.places[0].withdrawnLegacyOfficialEntries,[{placeId:'00120',seq:2}]);
  assert.equal(JSON.stringify(upgraded).includes('pex_'),false);
  assert.equal(library.exportFile(JSON.stringify(source)).includes('pex_'),false);
  const over = { ...entry('pex_00120_01','我的旧改稿'),body:'我要保留的正文' };
  const [effective] = mergePlaceExclusiveEntriesForPlace('00120',[converted],[over]);
  assert.equal(effective.id,converted.id);
  assert.equal(effective.body,over.body);
  await library.install(upgraded);
  await library.setWorkEnabled('japan','alpha','stages',true);
  const composed = await library.prepareSelection('japan',undefined,{runtime:true});
  assert.equal(composed.resolved.places.length,605);
  const merged = composed.resolved.places.find(row=>row.id==='00120').exclusiveEntries;
  assert.equal(merged.some(row=>row.id==='pex_00120_01' || row.id==='pex_00120_02'),false);
  assert.equal(merged.some(row=>row.id===converted.id),true);
  assert.equal(merged.some(row=>row.id==='pex_00120_03'),true);
});

test('伪造官方旧词条序号、地点及个人词条均不能变成兼容编号', async () => {
  const { library } = memoryLibrary();
  const source = work('alpha','stages',[{id:'00120',name:'旧地点',exclusiveEntries:[entry('pex_00120_99','并不存在的编号')]}],
    {lineageId:'living-japan/metro-places'});
  await assert.rejects(library.preflightDraftExport(source),/找不到.*官方.*词条/);
  source.places[0].exclusiveEntries[0].id = 'pex_00120_01';
  source.places[0].id = '00121';
  await assert.rejects(library.preflightDraftExport(source),/找不到.*官方.*词条/);
  source.places[0].id = '00120';
  source.places[0].exclusiveEntries[0] = {...entry(entryId,'伪造兼容字段'),legacyOfficialEntry:{placeId:'00120',seq:99}};
  await assert.rejects(library.install(source),/找不到.*官方.*词条/);
});

test('重新读取用户档会保留作品地点个人资料及百分号编码的正文槽', async () => {
  const slotId = 'place-edit:' + placeId;
  const packageId = 'LJ_USER_' + encodeURIComponent(slotId);
  const saved = { schemaVersion:4, boardId:'japan', mapId:'japan',
    livingJapanSettings: { favoritePlaceIds:[placeId], hiddenPlaceIds:[placeId], placeSwitches:{ [placeId]:false } },
    placeEdits: { overrides:{ [placeId]:{name:'我的名字'} } },
    personalPlaces:{ [placeId]:{name:'我的名字'} },
    placeBodyOverrides:{ [placeId]:{ main:{body:'我的正文'} } },
    placeExclusiveEntries:{ [placeId]:[entry('pex_my-note','我的词条')] },
    customSlots:{ [slotId]:{id:slotId,entityId:placeId,name:'我的名字'} },
    livingJapanTextOverrides:{ records:{['P/'+packageId]:{packageId,body:'我的正文槽', placeId}}, orphans:{} },
  };
  const store = createUserStore({
    transport:{read:async()=>structuredClone(saved),write:async()=>{}}, knownSlots:null, boardId:'japan', mapId:'japan',
  });
  await store.load();
  const read = store.read();
  assert.deepEqual(read.livingJapanSettings.favoritePlaceIds, [placeId]);
  assert.deepEqual(read.livingJapanSettings.hiddenPlaceIds, [placeId]);
  assert.equal(read.livingJapanSettings.placeSwitches[placeId], false);
  assert.equal(read.placeEdits.overrides[placeId].name, '我的名字');
  assert.equal(read.placeBodyOverrides[placeId].main.body, '我的正文');
  assert.equal(read.placeExclusiveEntries[placeId][0].id, 'pex_my-note');
  assert.equal(read.customSlots[slotId].entityId, placeId);
  assert.equal(read.livingJapanTextOverrides.records['P/'+packageId].body, '我的正文槽');
});

test('旧作品选择迁为多选后，任意异族包启用均保留 605 个官方点', async () => {
  const { library, files } = memoryLibrary();
  await library.install(work('alpha','stages',[{id:'0F0G8',name:'旧作者测试档'}]));
  const catalog = files.get('living-japan-author-catalog.json');
  catalog.maps[0].selected = code('alpha','stages');
  delete catalog.maps[0].enabledWorks;
  const { maps } = await library.list();
  assert.deepEqual(maps[0].enabledWorks,[code('alpha','stages')]);
  const plan = await library.prepareSelection('japan');
  assert.deepEqual(getWorks(plan).map(layer=>layer.authorId), ['living-japan','alpha']);
  assert.equal(plan.resolved.places.length, 606);
});

test('衍生版替代同族保留上游点位个人改名，异族同点在启用前单次择优', async () => {
  const { library } = memoryLibrary();
  const patches = Array.from({ length:5 }, (_,i) => ({ id:'00ZZ'+i, summary:'甲方介绍' }));
  const rivalPatches = patches.map(row=>({...row,summary:'第三方介绍'}));
  await library.install(work('alpha','stages',[{id:placeId,name:'上游地点'},...patches]));
  await library.install(work('bravo','edition',[{id:placeId,name:'衍生地点'},...patches],{lineageId:'alpha/stages', version:2}));
  await library.install(work('charlie','other',rivalPatches));
  assert.equal(typeof library.setWorkEnabled,'function');
  await library.setWorkEnabled('japan','alpha','stages',true);
  const changed = await library.setWorkEnabled('japan','bravo','edition',true);
  assert.deepEqual(changed.replaced.map(row=>row.authorId),['alpha']);
  let resolved = await library.prepareSelection('japan');
  assert.equal(applyPlaceEdit(resolved.resolved.places.find(row=>row.id===placeId),{overrides:{[placeId]:{name:'我的旧笔记'}}}).name,'我的旧笔记');
  const third = await library.setWorkEnabled('japan','charlie','other',true);
  assert.equal(third.needsConflict,true);
  assert.deepEqual(third.conflicts.map(row=>[row.authorId,row.placeIds]),[['bravo',patches.map(row=>row.id)]]);
  assert.equal((await library.prepareSelection('japan')).resolved.places.find(row=>row.id==='00ZZ0').summary,'甲方介绍');
  await library.setWorkEnabled('japan','charlie','other',true,{decision:'prefer-new',conflictToken:third.conflictToken});
  resolved = await library.prepareSelection('japan');
  assert.equal(resolved.resolved.places.find(row=>row.id==='00ZZ0').summary,'第三方介绍');
  await library.moveEnabledWork('japan','charlie','other',-1);
  resolved = await library.prepareSelection('japan');
  assert.equal(resolved.resolved.places.find(row=>row.id==='00ZZ0').summary,'甲方介绍');
});

test('同一地点的正文与整组作品词条只取最高优外部作品', async () => {
  const base = id => ({ id, name: '底图原名', ...(id==='00120' ? {related:[{ id:'00004',kind:'within' }, { id:'00121',kind:'featured' }]} : {}) });
  const compilation = await composeMapPlaces({
    basePlace: base,
    works: [
      work('alpha','stages',[{id:'00120',parentId:'00005',authorBodyRef:{hash:'a'.repeat(64),hasText:true,length:2},
        exclusiveEntries:[entry(entryId,'低层同号'),entry('@work:alpha/stages/ex_0002','低层独有')]}]),
      work('bravo','edition',[{id:'00120',parentId:'00006',body:'高层正文',
        exclusiveEntries:[entry(entryId,'高层新版'),entry('@work:bravo/edition/ex_0001','高层独有')]}]),
    ],
  });
  const row = compilation.places.find(row=>row.id==='00120');
  assert.equal(row.body,'高层正文');
  assert.equal(row.authorBodyRef,undefined);
  assert.deepEqual(row.related,[{id:'00121',kind:'featured'},{id:'00006',kind:'within'}]);
  assert.deepEqual(row.exclusiveEntries.map(item=>item.title),['高层新版','高层独有']);
});

test('官方同族版停用会恢复全部内置点，内置正文仍按需从索引读取', async () => {
  const { library } = memoryLibrary();
  const derivative = work('circle','metro-edition',[{id:'00120',name:'官方衍生版一处'}],
    {lineageId:'living-japan/metro-places'});
  await library.install(derivative);
  const enabled = await library.setWorkEnabled('japan','circle','metro-edition',true);
  assert.deepEqual(enabled.replaced.map(row=>row.authorId),['living-japan']);
  const alternate = await library.prepareSelection('japan',undefined,{runtime:true});
  assert.deepEqual(alternate.resolved.places.map(row=>row.id),['00120']);
  const restored = await library.useBundledWork('japan');
  assert.deepEqual(restored.replaced.map(row=>row.authorId),['circle']);
  const result = await library.prepareSelection('japan',undefined,{runtime:true});
  assert.equal(result.resolved.places.length,605);
  assert.equal(result.resolved.places.reduce((total,row)=>total+(row.exclusiveEntries?.length || 0),0),871);
  const row = result.resolved.places.find(row=>row.authorBodyRef?.hasText);
  assert.equal(typeof row.body,'undefined');
  assert.ok((await library.readAuthorBody(row.authorBodyRef)).trim());
});

test('衍生版撤下上游地点时只影响作品层，切回原版后个人改稿按原号仍可用', async () => {
  const { library,files } = memoryLibrary();
  const saved = {placeEdits:{overrides:{[placeId]:{name:'仍属我的地点笔记'}}}};
  files.set('living-japan-user-data.json',saved);
  await library.install(work('alpha','stages',[{id:placeId,name:'上游新增地点'}]));
  await library.install(work('bravo','edition',[],{lineageId:'alpha/stages',withdrawnPlaceIds:[placeId]}));
  await library.setWorkEnabled('japan','alpha','stages',true);
  await library.setWorkEnabled('japan','bravo','edition',true);
  const withdrawn = (await library.prepareSelection('japan')).resolved;
  assert.ok(withdrawn.withdrawnIds.includes(placeId));
  assert.equal(withdrawn.places.some(row=>row.id===placeId),false);
  assert.deepEqual(files.get('living-japan-user-data.json'),saved);
  await library.setWorkEnabled('japan','alpha','stages',true);
  const restored = (await library.prepareSelection('japan')).resolved.places.find(row=>row.id===placeId);
  assert.equal(applyPlaceEdit(restored,saved.placeEdits).name,'仍属我的地点笔记');
});

test('启用作品、预览草稿和选择底图各走自己的状态', async () => {
  const { library,files } = memoryLibrary();
  const publicWork = work('alpha','stages',[{id:placeId,name:'发行版名称'}]);
  await library.install(publicWork);
  await library.setWorkEnabled('japan','alpha','stages',true);
  for (const authorId of ['first','second']) await library.install({
    format:'living-japan-map',schemaVersion:1,mapId:'japan',baseBoardId:'japan',mapName:authorId,
    authorId,version:1,places:[],
  });
  await library.setMapGeometry('japan','second');
  assert.equal((await library.mapFile('japan')).authorId,'second');
  const account = structuredClone([...files]);
  const draft = {...publicWork,places:[{id:placeId,name:'草稿标题'},{id:'@work:alpha/stages/p0002',name:'草稿新增'}]};
  const preview = await library.prepareDraftPreview([draft],'japan');
  assert.deepEqual(preview.places.filter(row=>row.id.startsWith('@work:')).map(row=>row.name),['草稿标题','草稿新增']);
  const restored = await library.prepareDraftPreview([],'japan');
  assert.deepEqual(restored.places.filter(row=>row.id.startsWith('@work:')).map(row=>row.name),['发行版名称']);
  assert.deepEqual([...files],account);
  assert.deepEqual((await library.list()).maps[0].enabledWorks,[code('alpha','stages')]);
});

test('导出前体检异常不写已装作品，导出成功可以直接用正常安装入口', async () => {
  const { library,files } = memoryLibrary();
  const draft = work('alpha','stages',[{id:placeId,name:'作者新建',body:' ' }]);
  await assert.rejects(library.preflightDraftExport(draft),/常驻正文是空白/);
  assert.equal(files.size,0);
  draft.places[0].body = '可重新安装的正文';
  const release = await library.preflightDraftExport(draft);
  assert.equal(files.size,0);
  assert.equal(await library.install(JSON.stringify(release)),true);
  const record = await library.readVersion({type:'places',mapId:'japan',authorId:'alpha',workId:'stages',version:1});
  assert.equal(record.places[0].body,'可重新安装的正文');
  assert.equal(record.places[0].id,placeId);
});

test('暖候选用已编字段完成作品名称、别名及激活名去重合并（同步测速）', t => {
  assert.equal(typeof placeCatalog.findPreparedWorkCandidates,'function');
  const measures = [];
  const select = (entries,query,seen) => placeCatalog.findPreparedWorkCandidates(entries,
    {tokens:tokenizeSearchQuery(query), seen});
  for (const count of [100,300,600]) {
    const labels = bundled.places.slice(0,count).map((row,i)=>({
      name:row.name, alias:'别名验证' + i, fullName:'完整触发地名' + i,
    }));
    const entries = labels.map(({name,alias,fullName},i)=>({
      row:{id:'@work:bench/metro/p'+String(i+1).padStart(4,'0')},
      searchFields:prepareSearchFields([name,alias,fullName]),
      contextFields:prepareSearchFields(['首都圈','川崎市']),
    }));
    const middle = Math.floor(count/2), sample = labels[middle];
    const queries = [sample.name,sample.alias,sample.fullName,'店'];
    const target = entries[middle].row.id, seen = new Set([entries[0].row.id]);
    for (const query of queries.slice(0,3)) assert.ok(select(entries,query,seen).some(item=>item.entry.row.id===target));
    assert.equal(select(entries,labels[0].alias,seen).some(item=>item.entry.row.id===entries[0].row.id),false);
    for (let i=0;i<60;i++) select(entries,queries[i%queries.length],seen);
    const samples = [];
    for (let i=0;i<240;i++) {
      const start = performance.now();
      select(entries,queries[i%queries.length],seen);
      samples.push(performance.now()-start);
    }
    samples.sort((a,b)=>a-b);
    const fixed = p => Number(samples[Math.ceil(samples.length*p)-1].toFixed(3));
    measures.push({points:count,p50Ms:fixed(.5),p95Ms:fixed(.95),p99Ms:fixed(.99)});
  }
  t.diagnostic(JSON.stringify(measures));
});

test('地图与目录查得作品新编号、别名和完整激活名，并拦住底表旧名及档案原名', async () => {
  const city = { id:'00004',name:'川崎市',kind:'city',regionCode:'14',adminPath:[] };
  const base = { id:'00120',name:'旧错译孤词',regionCode:'14',adminNodeId:city.id,adminPath:[city.id],kind:'poi',nameSurfaceVersion:1 };
  const light = { path:'light.json',detailPath:'detail.json',regionCodes:['14'],count:1,adminNodeIds:[city.id] };
  const index = { adminNodes:[city],regions:[{code:'14'}],projection:{xScale:1,yScale:1,xOffset:0,yOffset:0},runtimeSource:{kind:'overture'},
    canonicalPlaces:{parts:[],categories:[],catalogIndex:{parts:[light]},nameSurfaceVersion:1} };
  const payloads = {'manifest.json':index,'light.json':{rows:[base]},'detail.json':{rows:[base]}};
  const catalog = createCatalog({baseUrl:new URL('https://fixture.test/ext/'),useWorker:false,fetcher:async url=>Response.json(payloads[new URL(url).pathname.split('/data/national/')[1]])});
  const run = (method, query, expectedPreview) => new Promise((resolve,reject) => {
    const first = new Set();
    catalog[method](query,{regionCode:'00',requestScope:method,onUpdate:event=>{
      if(event.type==='first') for (const item of event.result.items) first.add(item.id);
      if(event.type==='complete') {
        if (expectedPreview && !first.has(expectedPreview)) {
          reject(Error(`${method} 应在底表读完前先给出已命中的作品别名或编号 ${query}`));
          return;
        }
        resolve(event.result.items.map(item=>item.id));
      }
      if(event.type==='error')reject(Error(event.result.message));
    }}).catch(reject);
  });
  try {
    await catalog.loadIndex();
    catalog.setAuthorPlaces([
      {...base,name:'新表面地点',originalName:'展示档案原文',searchAliases:['新登记别名'],fullNames:['完整激活孤词']},
      {id:placeId,name:'作品新建孤词',nameSurfaceVersion:1,regionCode:'14',adminNodeId:'00004',kind:'poi'},
    ]);
    for (const method of ['startMapSearch','startTextSearch']) {
      assert.deepEqual(await run(method,'新登记别名','00120'),['00120']);
      assert.deepEqual(await run(method,'完整激活孤词','00120'),['00120']);
      assert.deepEqual(await run(method,'作品新建孤词'),[placeId]);
      assert.deepEqual(await run(method,placeId,placeId),[placeId]);
      assert.deepEqual(await run(method,'旧错译孤词'),[]);
      assert.deepEqual(await run(method,'展示档案原文'),[]);
    }
    catalog.setPersonalPlaces({placeEdits:{overrides:{'00120':{name:'个人现名孤词',fullNames:['个人完整激活名']}}}});
    for (const method of ['startMapSearch','startTextSearch']) {
      assert.deepEqual(await run(method,'个人现名孤词'),['00120']);
      assert.deepEqual(await run(method,'个人完整激活名'),['00120']);
      assert.deepEqual(await run(method,'新表面地点'),[]);
    }
  } finally {
    catalog.destroy();
  }
});
