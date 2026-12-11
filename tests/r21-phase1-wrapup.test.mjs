import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {runLayoutCheck, systemBrowser} from './helpers/browser-layouts.mjs';
import { createSharedMaterials } from '../src/shared-materials.js';
import { addUserDataToData } from '../src/baseline.js';
import { selectMaterialFragments } from '../src/material-library.js';
import { createPlaceReadingIndex } from '../src/place-reading.js';
import { matchPlaceExclusiveEntry } from '../src/place-exclusive-entries.js';
import { EX_PLACE_TAXONOMY_V3, IN_PLACE_TAXONOMY_V3 } from '../src/place-taxonomy-v3.js';
import { BUILTIN_MATERIAL_CATEGORIES } from '../src/material-catalog.js';
import { spatialMaterialRelease } from '../src/spatial-material-source.js';

const readJson = async rel => JSON.parse(await readFile(new URL(rel, import.meta.url), 'utf8'));

test('Phase 1 四大成品包计数、收藏星、命名与分类树不变量全量核验', async () => {
  const [placesV4, favV3, venueBook, outdoorBook, bootSrc] = await Promise.all([
    readJson('../data/materials/japan-metro-places-SDQ20261130-v4.json'),
    readJson('../data/materials/japan-metro-place-favorites-v3.json'),
    readJson('../data/materials/japan-venues-gemini-v2.json'),
    readJson('../data/materials/japan-outdoor-gemini-v2.json'),
    readFile(new URL('../src/bootstrap.js', import.meta.url), 'utf8'),
  ]);

  assert.equal(placesV4.version, 4);
  assert.equal(placesV4.places.length, 605);
  assert.equal(placesV4.places.at(-1).id, '0F0G7');
  const totalExclusive = placesV4.places.reduce((s, p) => s + (p.exclusiveEntries?.length || 0), 0);
  assert.equal(totalExclusive, 871);

  const starSet = new Set(favV3.targetIds);
  assert.equal(favV3.targetIds.length, 580);
  assert.equal(starSet.size, 580);
  for (const memoryId of ['04G4C', '0F0G7', '05KTU', '06INW', '06IW5', '08CJN', '09F2I', '09N23', '0DZX9', '02I1P', '0F0FX']) {
    assert.ok(starSet.has(memoryId), `Expected star on ${memoryId}`);
  }
  for (const stationId of ['03VK9', '03YE5', '05DK2', '07SAF', '08N0D', '0C8UD', '0BL0Y', '02QEC', '09PBM', '05F7B', '07DFS']) {
    assert.ok(!starSet.has(stationId), `Station ${stationId} must NOT have default star`);
  }

  const byId = new Map(placesV4.places.map(p => [p.id, p]));
  for (const [id, dotName, yuName] of [
    ['04INI', '室町·三越前', '室町与三越前'],
    ['0BF5Q', '砂子·东田町', '砂子与东田町'],
    ['0BEUB', '日进町·八丁畷', '日进町与八丁畷'],
    ['07B3X', '成城学园前·成城住宅街', '成城学园前与成城住宅街'],
  ]) {
    const p = byId.get(id);
    assert.equal(p.name, dotName);
    assert.ok(p.searchAliases?.includes(yuName), `${id} missing ${yuName} in searchAliases`);
    assert.ok(p.body.includes('与'), `${id} prose should retain natural 与`);
  }

  for (const [id, newName, oldAlias] of [
    ['03WQC', '神田明神', '神田神社'],
    ['06INW', '台场调色板城', 'パレットタウン'],
    ['0DRM1', '辻堂海滨公园', '辻堂海浜公園'],
    ['06IJ4', '东京国际展览中心', '东京国际展示场'],
    ['02M9P', '中山赛马场', '中山竞马场'],
    ['012E1', '首都圈外围排水道', '首都圈外郭放水路'],
    ['00U9C', '所泽樱花城', '所泽Sakura Town'],
    ['0DVTG', '茅崎南方海滩', '茅崎Southern Beach'],
    ['03UUO', '锯山日本寺', '锯山 日本寺'],
    ['08CJN', '中野太阳广场', '中野Sun Plaza'],
  ]) {
    const p = byId.get(id);
    assert.equal(p.name, newName);
    assert.ok(p.searchAliases?.includes(oldAlias), `${id} missing ${oldAlias} in searchAliases`);
  }

  for (const [id, name, parentId] of [
    ['0F0G4', '丸子桥河滩', '0BMH2'],
    ['0F0G5', '猿岛', '0DCCV'],
    ['0F0G6', '船桥安徒生公园', '02JQ7'],
    ['0F0G7', '中银胶囊塔', '04CK4'],
  ]) {
    const p = byId.get(id);
    assert.equal(p.name, name);
    assert.equal(p.parentId, parentId);
    assert.ok(Number.isFinite(p.coordinates?.latitude) && Number.isFinite(p.coordinates?.longitude));
  }

  for (const [book,bases,slices,scoped] of [[venueBook,204,560,43],[outdoorBook,96,141,9]]) {
    assert.equal(book.version,3);
    const subjects = Object.values(book.subjects);
    assert.equal(subjects.filter(row=>row.base).length,bases);
    assert.equal(subjects.flatMap(row=>row.slices).length,slices);
    const {fragments} = spatialMaterialRelease(book);
    assert.equal(fragments.length,bases+slices);
    assert.equal(fragments.filter(f=>f.pendingCondition).length,0);
    assert.equal(fragments.filter(f=>f.defaultEnabled === false && f.scopeNote).length,scoped);
  }

  assert.equal(EX_PLACE_TAXONOMY_V3.length + IN_PLACE_TAXONOMY_V3.length, 1050);
  const puzzleTags = BUILTIN_MATERIAL_CATEGORIES.filter(c => c.id.startsWith('ex.streetscape-puzzle'));
  assert.equal(puzzleTags.length, 23);
  assert.ok(puzzleTags.every(c => c.nodeRole === 'material_tag'));
  assert.match(bootSrc, /cf095dfeafefb01a08f8a825131d54997931cd9019ee3782156aa8b18fcccb00/);
});

test('Phase 1 引擎联调：IN/EX 自动兜底、08:30–18:30 白天收窄、特殊切片与街景拼图隔离、有稿地点避让', async () => {
  const [evRel, venuesV2, outdoorV2, baseRaw, placesV4] = await Promise.all([
    readJson('../data/materials/japan-ev-SDQ20261126.4.json'),
    readJson('../data/materials/japan-venues-gemini-v2.json'),
    readJson('../data/materials/japan-outdoor-gemini-v2.json'),
    readJson('../data/empty-runtime.json'),
    readJson('../data/materials/japan-metro-places-SDQ20261130-v4.json'),
  ]);

  const terms = createSharedMaterials({
    mapId: 'japan',
    bundledRelease: evRel,
    otherBundledReleases: [venuesV2, outdoorV2],
    transportFor: () => ({ read: async () => null, write: async () => {} }),
  });
  await terms.load();

  const base = structuredClone(baseRaw);
  base.usesOfficialJapanEvents = true;
  base.sharedMaterials = terms.registration();

  base.canonicalPlaceContexts = {
    rows: {
      '0KON1': {
        id: '0KON1', name: '测试便利店', kind: 'facility', regionCode: '13',
        materialTypeId: 'in.retail.convenience-super.konbini',
        typePathIds: ['layer:IN', 'in.retail', 'in.retail.convenience-super', 'in.retail.convenience-super.konbini'],
      },
      '0GDN1': {
        id: '0GDN1', name: '测试池泉庭园', kind: 'facility', regionCode: '13',
        typePathIds: ['layer:EX', 'ex.parks-gardens', 'ex.parks-gardens.japanese-flower-garden', 'ex.parks-gardens.japanese-flower-garden.kaiyu-garden'],
      },
      '0PUZ1': {
        id: '0PUZ1', name: '测试窄巷', kind: 'facility', regionCode: '13',
        materialTypeId: 'ex.streetscape-puzzle.street-objects.utility-pole-mirror',
      },
      '04INI': {
        id: '04INI', name: '室町·三越前', kind: 'life_area', regionCode: '13',
        typePathIds: ['layer:EX', 'ex.living-belt', 'ex.living-belt.small-belt', 'ex.living-belt.small-belt.dual-core-ittai'],
      },
    },
    aliases: {},
  };

  const data = addUserDataToData(base);
  await terms.ensureBodies(data.packages.filter(p => p.materialFragmentId).map(p => p.id), data);

  const resolveBody = pkg => pkg.sharedBodyRef?.hash
    ? { body: data.sharedMaterialBodies?.[pkg.sharedBodyRef.hash] || '' }
    : { body: pkg.body || '' };
  const blockReason = (pkg, settings = data.defaultSettings) =>
    settings.packages?.[pkg.id] === false ? 'package_off' : null;

  // Scenario A: Ordinary Konbini gets IN constant fallback, while scoped 堂食立座切片 (defaultEnabled: false) stays OFF!
  const konDay = selectMaterialFragments({
    data, settings: data.defaultSettings,
    storyState: { date: { year: 2026, month: 7, day: 18 }, clockEndpoint: { hour: 14, minute: 0 }, weather: { id: 'clear' } },
    placeContexts: [{ entity: base.canonicalPlaceContexts.rows['0KON1'] }],
    blockReason: p => blockReason(p), resolveBody,
  });
  const konPackages = konDay.packages.filter(p => p.categoryId === 'in.retail.convenience-super.konbini');
  const konTitles = konPackages.map(p => p.displayName);
  assert.ok(konPackages.some(p=>data.materialLibrary.fragments[p.materialFragmentId].ownBody && resolveBody(p).body));
  assert.ok(!konTitles.some(t => t.includes('堂食')), `Scoped 堂食 slice must stay isolated by default, got ${konTitles}`);

  // Mentioning 百膳 (06ZRF) adds its terminal as an indirect context without fetching the terminal text.
  const terminal = placesV4.places.find(place => place.id === '06ZNF');
  const parentCategory = 'in.transport.bus-air-port.airport-terminal';
  const parent = {id:terminal.id, name:terminal.name, materialTypeId:parentCategory, regionCode:'13'};
  function parentFallback({body = '', custom = false, hasText = true, disabled = false, legacyOwner = false, manual = false, attachedOnly = false} = {}) {
    const item = {id:'AUTHOR_PLACE_06ZNF', placeId:legacyOwner ? 'legacy-terminal' : parent.id,
      canonicalPlaceId:parent.id, layer:'IN', authorBodyRef:{hasText}};
    const bindings = {...data.materialLibrary.bindings};
    if (manual) bindings.manual = {id:'manual', entityId:parent.id, categoryId:parentCategory, enabled:true};
    const result = selectMaterialFragments({
      data:{...data, packages:[...data.packages,item], materialLibrary:{...data.materialLibrary,bindings}},
      settings:data.defaultSettings, placeContexts:[{entity:parent, attachedOnly}],
      storyState:{date:{year:2026,month:7,day:18},clockEndpoint:{hour:14,minute:0}},
      resolveBody:p => p.id === item.id ? {body,custom} : resolveBody(p),
      blockReason:p => p.id === item.id && disabled ? 'package_off' : blockReason(p),
    });
    return result.packages.some(p => p.categoryId === parentCategory);
  }
  assert.equal(parentFallback({hasText:false, attachedOnly:true}),false,'indirect empty parent cannot use automatic fallback');
  assert.equal(parentFallback({manual:true, attachedOnly:true}),true,'explicit attachment still works for an indirect parent');
  assert.equal(parentFallback(),false,'unloaded authored parent must suppress automatic fallback');
  assert.equal(parentFallback({body:terminal.body}),false,'hot and cold parent agree');
  assert.equal(parentFallback({legacyOwner:true}),false,'indexed by canonical owner as well as stored place ID');
  assert.equal(parentFallback({hasText:false}),true,'a genuinely empty place can use its category');
  assert.equal(parentFallback({custom:true}),true,'an explicit empty override wins over bundled body metadata');
  assert.equal(parentFallback({custom:true,body:'个人正文',hasText:false}),false,'personal prose also prevents automatic fallback');
  assert.equal(parentFallback({disabled:true}),false,'pausing an existing independent body does not request a replacement venue type');
  assert.equal(parentFallback({disabled:true,manual:true}),true,'pausing the independent body preserves an explicit manual attachment');
  assert.equal(parentFallback({disabled:true,custom:true}),true,'an intentionally empty personal body can use the default type');
  assert.equal(parentFallback({manual:true}),true,'an explicit binding still applies to an authored place');

  // Verify narrowed 08:30-18:30 daytime IN slice (tcg-battle) does NOT fire at 06:30, and DOES fire at 10:00
  const bookEntity = { id: '0BOOK', name: '测试卡牌店', kind: 'facility', regionCode: '13', materialTypeId: 'in.subculture.game-tcg-cosplay.tcg-battle' };
  const book0630 = selectMaterialFragments({
    data, settings: data.defaultSettings,
    storyState: { date: { year: 2026, month: 5, day: 12 }, clockEndpoint: { hour: 6, minute: 30 } },
    placeContexts: [{ entity: bookEntity }],
    blockReason: p => blockReason(p), resolveBody,
  }).packages.filter(p => p.categoryId === 'in.subculture.game-tcg-cosplay.tcg-battle');
  const book1000 = selectMaterialFragments({
    data, settings: data.defaultSettings,
    storyState: { date: { year: 2026, month: 5, day: 12 }, clockEndpoint: { hour: 10, minute: 0 } },
    placeContexts: [{ entity: bookEntity }],
    blockReason: p => blockReason(p), resolveBody,
  }).packages.filter(p => p.categoryId === 'in.subculture.game-tcg-cosplay.tcg-battle');
  const daytimeBookFrag = Object.values(data.materialLibrary.fragments).find(f => f.categoryId === 'in.subculture.game-tcg-cosplay.tcg-battle' && f.conditions?.startTime === '08:30');
  assert.ok(daytimeBookFrag, 'Expected tcg-battle daytime slice narrowed to 08:30');
  assert.equal(daytimeBookFrag.conditions.endTime, '18:30');
  assert.ok(!book0630.some(p => p.materialFragmentId === daytimeBookFrag.id), '08:30-18:30 daytime slice must not fire at 06:30');
  assert.ok(book1000.some(p => p.materialFragmentId === daytimeBookFrag.id), '08:30-18:30 daytime slice must fire at 10:00');

  // Scenario B: Ordinary EX traditional garden in winter gets EX constant fallback, while scoped 雪吊 slice stays isolated by default
  const gdnDec = selectMaterialFragments({
    data, settings: data.defaultSettings,
    storyState: { date: { year: 2026, month: 12, day: 15 }, clockEndpoint: { hour: 11, minute: 0 }, weather: { id: 'clear' } },
    placeContexts: [{ entity: base.canonicalPlaceContexts.rows['0GDN1'] }],
    blockReason: p => blockReason(p), resolveBody,
  }).packages.filter(p => p.categoryId === 'ex.parks-gardens.japanese-flower-garden.kaiyu-garden');
  assert.ok(gdnDec.length >= 1, 'Expected EX kaiyu-garden constant fallback');
  assert.ok(!gdnDec.some(p => p.displayName.includes('雪吊')), 'Scoped 雪吊 EX slice must stay off by default');

  // Scenario C: Streetscape puzzle (material_tag) NEVER triggers via autoVenueFallback!
  const puzzleAuto = selectMaterialFragments({
    data, settings: data.defaultSettings,
    storyState: { date: { year: 2026, month: 5, day: 17 }, clockEndpoint: { hour: 14, minute: 0 } },
    placeContexts: [{ entity: base.canonicalPlaceContexts.rows['0PUZ1'] }],
    blockReason: p => blockReason(p), resolveBody,
  }).packages.filter(p => p.categoryId?.startsWith('ex.streetscape-puzzle'));
  assert.equal(puzzleAuto.length, 0, 'material_tag puzzle node must NEVER fire via autoVenueFallback');

  // Scenario D: Authored place suppresses generic fallback, and exclusive entry fires on matching window
  const authoredOut = selectMaterialFragments({
    data, settings: data.defaultSettings,
    storyState: { date: { year: 2026, month: 3, day: 28 }, clockEndpoint: { hour: 19, minute: 0 }, weather: { id: 'clear' } },
    placeContexts: [{ entity: base.canonicalPlaceContexts.rows['04INI'], hasAuthoredBody: true }],
    blockReason: p => blockReason(p), resolveBody,
  }).packages.filter(p => p.categoryId?.startsWith('ex.') || p.categoryId?.startsWith('in.'));
  assert.equal(authoredOut.length, 0, 'Authored place must suppress generic IN/EX autoVenueFallback');

  const muromachi = placesV4.places.find(p => p.id === '04INI');
  const sakuraSlice = muromachi.exclusiveEntries.find(e => e.title.includes('夜樱'));
  assert.ok(sakuraSlice);
  assert.equal(matchPlaceExclusiveEntry(sakuraSlice, { date: { year: 2026, month: 3, day: 28 }, clockEndpoint: { hour: 19, minute: 0 }, weather: { id: 'clear' } }).matched, true);
  assert.equal(matchPlaceExclusiveEntry(sakuraSlice, { date: { year: 2026, month: 3, day: 28 }, clockEndpoint: { hour: 12, minute: 0 }, weather: { id: 'clear' } }).matched, false);
  assert.equal(matchPlaceExclusiveEntry(sakuraSlice, { date: { year: 2026, month: 3, day: 28 }, clockEndpoint: { hour: 19, minute: 0 }, weather: { id: 'heavy_rain' } }).matched, false);

  const reading = createPlaceReadingIndex(data, {}, p => blockReason(p) === null);
  assert.ok(reading.stats(base.canonicalPlaceContexts.rows['0KON1']).genCount >= 1);
  assert.equal(reading.stats(base.canonicalPlaceContexts.rows['0PUZ1']).genCount, 0);
});

test('TAIL-R20-01～04 四条收口行为逐项验证（含窄屏空正文分类有下级/无下级双态真实点击验证）', systemBrowser, async t => {
  const layouts=['desktop','portrait','mobile'];
  const results=await runLayoutCheck(t,layouts,
    "import {mountMaterials} from './materials.js'; import {materialCategoryNodeId as nodeId,materialPackageId} from '../src/material-library.js';",async()=>{
    const layout=new URL(location.href).searchParams.get('layout'),desktop=layout==='desktop';
    document.body.dataset.layout=layout;frameElement.height=800;
    const page=document.querySelector(desktop?'#ljPackagesPage':'[data-page-root="package"]');
    page.hidden=false;
    const categories={},fragments={},packages=[];
    for(const [id,name,parentId,body,ownBody] of [
      ['cat1','有下级空分类',null,'',true],['child','子项','cat1','已有正文',true],
      ['cat2','无下级空分类',null,'',true],['written','自写主体',null,'',true],
      ['leaf','纯切片主体',null,'片段正文',false],
    ]){
      categories[id]={id,name,parentId,layer:'IN'};
      fragments[id]={id,title:ownBody?name:'午间片段',categoryId:id,ownBody,body,regionId:'@any'};
      packages.push({id:materialPackageId(id),layer:'IN',materialFragmentId:id,body,hasBody:Boolean(body)});
    }
    const packageId=materialPackageId('written');
    const records={['P/'+packageId]:{packageId,body:'自写本篇'}};
    const data={layerOrder:['IN'],controlGroups:[],places:[],adminNodes:[],packages,materialTextRecords:records,
      materialLibrary:{regions:{},categories,fragments}};
    const errors=[];
    const ui={layout,state:{page:'package'},engine:{data,normalizeTextOverrides:()=>({records}),
      normalizeSettings:()=>({masterEnabled:true,groups:{},packages:{},layers:{}}),
      editableVariantsForPackage:id=>[{slotKey:'P/'+id,body:packages.find(p=>p.id===id)?.body}]},
      bridge:{store:{read:()=>({extensionUi:{interfaceMode:'author'}})},session:{},catalog:{}},materialEditor:{},
      notify:(text,type)=>{if(type==='error')errors.push(text);}};
    const check=(pass,msg)=>{if(!pass || errors.length)throw Error(layout+' '+msg+' '+errors.join('/'));};
    const row=id=>page.querySelector('[data-material-node="'+nodeId(id)+'"]');
    const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
    mountMaterials(ui).render();
    for(const [id,title,body] of [['cat1','有下级空分类',''],['cat2','无下级空分类',''],
      ['written','自写主体','自写本篇'],['leaf','纯切片主体','片段正文']]){
      const item=row(id);
      check(item && !!item.querySelector('[data-material-enter]')===(id==='cat1'),title+' 只有父夹允许下钻');
      item.querySelector('[data-material-read]').click();await tick();
      const detail=page.querySelector('[data-material-detail]');
      check(!document.querySelector('.lj-reader-overlay') && detail?.querySelector('h2')?.textContent===title,title+' 应在详情页定位主体');
      check(item.dataset.materialNode===ui.state.materials.highlighted && row(id).classList.contains('selected') &&
        !page.querySelector('[data-material-node].selected:not([data-material-node="'+nodeId(id)+'"])'),title+' 应单独选中');
      const bodies=[...detail.querySelectorAll('.lj-mat-card>.lj-mat-body')].map(n=>n.textContent.trim()).join('');
      check(bodies===body,title+' 空目录不借子项正文，有稿时直读实际正文');
      if(!desktop){detail.querySelector('[data-detail-action="back"]').click();await tick();}
      check(ui.state.materials.currentId==='layer:IN',title+' 详情返回保留目录');
    }
  },{},{waitForFrames:true});
  assert.deepEqual(results,layouts.map(()=>'ok'));

  const diagSource = await readFile(new URL('../ui/diagnostics.js', import.meta.url), 'utf8');
  assert.match(diagSource, /function prepareTopNavResults\(\)\s*\{\s*if\s*\(recordKind\s*===\s*'calendar'\)\s*recordKind\s*=\s*'actual';/);

  const wfSource = await readFile(new URL('../ui/workflow-actions.js', import.meta.url), 'utf8');
  assert.ok(wfSource.includes('回到地点的通用词条清单。'));
  assert.ok(!wfSource.includes('附加资料清单'));

  const mapSource = await readFile(new URL('../src/national-map.js', import.meta.url), 'utf8');
  assert.match(mapSource, /const stationContainer = row => row\?\.mapRole === 'station' && Boolean\(row\?\.capitalFavoriteContainer\);/);
  assert.match(mapSource, /const emphasizedStation = row => favoriteOf\(row\) \|\| stationContainer\(row\);/);
  assert.match(mapSource, /const leadingOf = entity => starOf\(entity\) \|\| contentMarkOf\(entity\);/);
});

async function checkMaterialRowClicks() {
  const layout = new URLSearchParams(location.search).get('layout');
  const desktop = layout === 'desktop';
  document.body.dataset.layout = layout;
  frameElement.height = 800;
  document.querySelector(desktop ? '#ljPackagesPage' : '[data-page-root="package"]').hidden = false;
  const {runtime,user} = createWorkflowData({wrappers:{background:{top:'',bottom:''}},layout});
  const library = user.materialLibrary;
  for (const [id,name,parentId] of [
    ['suite','展柜目录',null], ['parent','空父分类','suite'], ['member','唯一子项','parent'],
    ['empty','空末级分类','suite'], ['written','有正文分类','suite'],
  ]) {
    library.categories[id] = {id,name,parentId,layer:'IN'};
  }
  const ownId = materialOwnFragmentId('written');
  library.fragments[ownId] = {id:ownId,categoryId:'written',title:'有正文分类',regionId:'@any',ownBody:true,body:'分类的独立正文。'};
  library.fragments.note = {id:'note',categoryId:'written',title:'午间切片',regionId:'@any',body:'午间切片的独立正文。'};
  const engine = createBaselineEngine(runtime,user);
  const errors = [];
  const edits = [];
  const ui = {
    layout,engine,state:{page:'package'},
    bridge:{store:{read:()=>user},session:{engine},catalog:{},placeReadingIndex:createPlaceReadingIndex(engine.data,user)},
    getEntityForPackage:()=>null,showPage:async()=>true,notify:(message,type)=>{if(type==='error')errors.push(message);},
    materialEditor:{open:(host,node,{focusSlice})=>edits.push({categoryId:node.categoryId,focusSlice,host})},
  };
  ui.reader = createReader(ui);
  ui.openReader = ui.reader.open;
  const materials = mountMaterials(ui);
  const rootId = materialCategoryNodeId('suite');
  await materials.locate(rootId);
  const list = document.getElementById(desktop ? 'pkg10List' : 'packageList');
  const row = id => list.querySelector('[data-material-node="'+CSS.escape(id)+'"]');
  const tick = () => new Promise(resolve => setTimeout(resolve,0));
  function requireState(condition, message) {
    if (!condition || errors.length) throw Error(layout+' '+message+' '+errors.join(' / '));
  }
  const enterRoot=row(rootId)?.querySelector('[data-material-enter]');
  requireState(enterRoot, '定位到所属目录后可进入展柜');
  enterRoot.click();await tick();
  async function clickName(id, expectedTitle, body, slice) {
    const name = row(id)?.querySelector('[data-material-read]');
    requireState(name?.getClientRects().length, '缺少可见名称 '+id);
    name.click();
    await tick();
    requireState(row(id)?.classList.contains('selected') && ui.state.materials.currentId === rootId, '点击名称应选中本项并留在原目录 '+id);
    const detail = document.querySelector('[data-material-detail]');
    requireState(detail?.querySelector('h2')?.textContent === expectedTitle, '主体标题不符 '+id);
    requireState(!document.querySelector('.lj-reader-overlay,#ljPackageTextDock,[data-reader-variant]'), '词条页不再使用阅读窗与单切片选择');
    if (body) requireState(detail.querySelector('.lj-mat-body')?.textContent.includes(body), '读到了其他正文 '+id);
    if (slice) {
      const card=detail.querySelector('[data-slice-card="note"]');
      requireState(card?.textContent.includes('午间切片') && card.querySelector('.lj-mat-body')?.textContent.includes(slice) &&
        detail.querySelector('h2').textContent === expectedTitle && detail.querySelectorAll('.lj-mat-body').length===2,
        '基底与切片在同一页，切片短名不顶替主体');
      card.querySelector('[data-detail-action="edit-slice"]').click();
      await tick();
      const edited = edits.at(-1);
      requireState(edited?.categoryId === 'written' && edited.focusSlice === 'note' && library.fragments[edited.focusSlice].body === slice &&
        document.contains(edited.host), '原位编辑器应打开当前分类并聚焦刚读的切片');
    }
    if (!desktop) {
      detail.querySelector('[data-detail-action="back"]').click();
      await tick();
      requireState(row(id)?.getClientRects().length && ui.state.materials.currentId===rootId,'返回原目录');
    }
  }

  await clickName(materialCategoryNodeId('written'),'有正文分类','分类的独立正文。','午间切片的独立正文。');
  await clickName(materialCategoryNodeId('parent'),'空父分类');
  await clickName(materialCategoryNodeId('empty'),'空末级分类');
  requireState(!row('package:'+materialPackageId('note')), '切片应在分类内选择');
  requireState(!row(materialCategoryNodeId('empty')).querySelector('[data-material-enter]'), '空末级分类多出下钻按钮');
  row(materialCategoryNodeId('parent')).querySelector('[data-material-enter]').click();
  await tick();
  requireState(ui.state.materials.currentId === materialCategoryNodeId('parent') && list.querySelectorAll('[data-material-node]').length===1 && row(materialCategoryNodeId('member')), '行尾按钮应进入唯一子项所在目录');
}

test('第二十一轮：在正式宽窄页面点击词条名称与行尾按钮', systemBrowser, async t => {
  const imports = `
    import {mountMaterials} from './materials.js';
    import {createReader} from './reader.js';
    import {createWorkflowData} from '../src/workflow-demo-data.js';
    import {createBaselineEngine} from '../src/baseline.js';
    import {createPlaceReadingIndex} from '../src/place-reading.js';
    import {materialCategoryNodeId,materialOwnFragmentId,materialPackageId} from '../src/material-library.js';
  `;
  const layouts = ['desktop','portrait','mobile'];
  const results = await runLayoutCheck(t,layouts,imports,checkMaterialRowClicks,{}, {waitForFrames:true});
  assert.deepEqual(results,layouts.map(()=>'ok'));
});
