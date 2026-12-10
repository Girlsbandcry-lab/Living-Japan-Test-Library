import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createBaselineEngine } from '../src/baseline.js';
import { cleanMaterialDisplayTitle, materialPromptHeading } from '../src/material-library.js';
import { createMapContentLibrary } from '../src/map-content-library.js';
import { computeUserExclusiveOverlayForPlace, listPlaceExclusiveEntries } from '../src/place-exclusive-entries.js';
import { packageDisplayName } from '../src/place-metadata.js';
import { createUserStore } from '../src/storage.js';
import { migrateMetroExclusiveTitles } from '../src/metro-exclusive-title-migration.js';
import { flattenPromptProse, promptItemLine, promptItemTitle } from '../src/prompt-prose.js';
import { diagnosticEntries } from '../ui/diagnostic-entries.js';
import { buildMaterialsModel } from '../ui/materials.js';

const readJson = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
const [runtime, bundle] = await Promise.all([
  readJson('../data/empty-runtime.json'),
  readJson('../data/materials/japan-metro-places-SDQ20261130-v4.json'),
]);
const market = bundle.places.find(row => row.id === '04G4C');

test('筑地市场周二午后实际激活且保留整篇原稿，后台时间窗只参与筛选', () => {
  const engine = createBaselineEngine(runtime);
  function evaluate(hour) {
    return engine.evaluatePlaceExclusiveEntries({[market.id]:market.exclusiveEntries}, [market.id], null,
      ['2014年6月3日 周二 ' + hour + ':00 筑地市场'], engine.data.defaultSettings);
  }
  const original = market.exclusiveEntries.find(entry => entry.id === 'pex_04g4c_02');
  const afternoon = evaluate(14).packages.find(item => item.displayName === original.title);
  assert.ok(afternoon);
  const output = engine.assemblePrompt([afternoon], 'background');
  assert.ok(output.includes('- [午后收市与夜间静场]：' + flattenPromptProse(original.body)));
  assert.doesNotMatch(output, /周一、周二|13:00–23:00/);
  assert.ok(!evaluate(9).packages.some(item => item.displayName === original.title));
});

test('作者片名及专属标题在目录、诊断保留全名，入提示词仅见短题且显式自选标题优先', () => {
  const publicName = 'カフェ・ド・ランブル·常设测试';
  const exclusiveName = '深夜盘点·仅周六自测';
  const category = {id:'regional-shop', name:'各地店面', layer:'IN', canOwnBody:false};
  const fragment = {id:'regional-fragment', categoryId:category.id, regionId:'@any', title:publicName,
    headingMode:'formal', conditions:{startTime:'11:40',endTime:'22:20'}, body:'片段正文。'};
  const entry = {id:'personal-pex', title:exclusiveName, enabled:true, body:'专属正文。'};
  const sibling = {...fragment,id:'second-fragment',title:'另一段',body:'另一份资料。'};
  const engine = createBaselineEngine(runtime, {
    materialLibrary:{categories:{[category.id]:category}, fragments:{[fragment.id]:fragment,[sibling.id]:sibling}},
    placeExclusiveEntries:{[market.id]:[entry]},
  });
  const {data} = engine;
  const compiled = data.packages.find(p => p.materialFragmentId === fragment.id);
  const entries = engine.evaluatePlaceExclusiveEntries(data.placeExclusiveEntries, [market.id], {}, [], data.defaultSettings);
  const exclusive = entries.packages[0];
  const ids = [compiled.id, exclusive.id];
  assert.equal(buildMaterialsModel(engine).packageNodes.get(compiled.id).name, publicName);
  const only = createBaselineEngine(runtime, {
    materialLibrary:{categories:{[category.id]:category}, fragments:{[fragment.id]:fragment}},
  });
  const singleModel = buildMaterialsModel(only), singleRow = singleModel.packageNodes.get(compiled.id);
  const subject = singleModel.nodes.get(singleRow.parentId);
  assert.equal(subject.name, category.name);
  assert.deepEqual(subject.sliceIds, [singleRow.id]);
  assert.ok(singleModel.search(publicName).includes(subject));
  assert.equal(packageDisplayName(singleRow.package, only.data), publicName);
  assert.equal(listPlaceExclusiveEntries({engine}, market)[0].title, exclusiveName);
  const diagnostics = diagnosticEntries({packageIds:ids, diagnostics:{placeExclusiveEntries:entries.diagnostics}}, {data});
  assert.equal(diagnostics.find(row => row.id === compiled.id)?.name, publicName);
  assert.equal(diagnostics.find(row => row.id === exclusive.id)?.name, exclusiveName);
  assert.equal(promptItemLine(compiled, data.materialLibrary), '- [カフェ・ド・ランブル]：片段正文。');
  assert.equal(promptItemLine(exclusive, data.materialLibrary), '- [深夜盘点]：专属正文。');
  for (const layer of ['IN','EX']) {
    assert.equal(promptItemTitle({...compiled, layer, eventPreviewDate:'1月2日'}, data.materialLibrary), 'カフェ・ド・ランブル');
  }
  const explicit = materialPromptHeading({...fragment, displayTitle:'明示・显示·全名'}, category);
  assert.equal(promptItemTitle({...compiled, promptHeading:explicit}, data.materialLibrary), '明示・显示·全名');
  assert.equal(cleanMaterialDisplayTitle('·管理备注', '所属分类'), '所属分类');
  assert.equal(cleanMaterialDisplayTitle('·管理备注'), '管理备注');
  assert.equal(cleanMaterialDisplayTitle('短题·后台·第二段'), '短题');
  for (const marker of ['_令和2月23日版','（令和版）','（v2版）','〔小带〕','〔大带〕']) {
    assert.equal(cleanMaterialDisplayTitle('活动'+marker+'·后台'), '活动');
  }
  assert.equal(flattenPromptProse('首段\n　\n\u00a0\n末段'), '首段\n末段');
});

test('旧版官方 v4 存档投影为新短题，原目录不写回，871 条均无片区标记', async () => {
  const updated = new Map([
    ['pex_00a3v_01', '浦和宿故乡市'],
    ['pex_00a3v_02', '浦和祭神轿巡游'],
    ['pex_00a3v_03', '十二日市'],
    ['pex_00ah9_01', '浦和鳗鱼祭'],
    ['pex_033lb_01', '谷津玫瑰园盛花期'],
    ['pex_060m8_01', '浅草桥夜间闭市与高架下酒场'],
    ['pex_060m8_02', '藏前神社早樱与金合欢花期'],
    ['pex_060m8_03', '鸟越祭'],
    ['pex_0b0yq_01', '大学通春季樱花与夜樱'],
    ['pex_0b0yq_02', '天下市与秋季市民祭'],
    ['pex_0b0yq_03', '大学通深秋银杏黄叶季'],
    ['pex_0b0yq_04', '大学通冬季彩灯季'],
    ['pex_0ehck_01', '高岛平节'],
  ]);
  const boot = await readFile(new URL('../src/bootstrap.js', import.meta.url), 'utf8');
  const previousReleaseHashes = [...boot.match(/previousReleaseHashes:\[([^\]]+)\]/u)[1].matchAll(/'([a-f0-9]{64})'/gu)].map(m => m[1]);
  const {mapId,authorId,workId,version,title} = bundle;
  const installed = {authorId,workId,version,title,proseVersion:1,hash:'cb608cbe29319c7224f34d329d15a9312c168d3b39b5e8a60ae268a7d6ba29a4'};
  const catalog = {format:'living-japan-author-catalog', schemaVersion:2,
    maps:[{mapId,selected:JSON.stringify([authorId,workId]), geometries:[], works:[installed]}]};
  const library = createMapContentLibrary({knownBoards:[mapId],
    transportFor:name=>({read:async()=>name==='living-japan-author-catalog.json' ? structuredClone(catalog) : null,
      write:async()=>assert.fail('打开内置更新不应改写个人目录')}),
    loadBundledPlaces:async()=>({work:bundle, favoriteIds:[], previousReleaseHashes})});
  const entries = (await library.active(mapId)).places.flatMap(row => row.exclusiveEntries || []);
  assert.equal(entries.length, 871);
  assert.ok(entries.every(row => !/〔[大小]带〕/u.test(row.title)));
  assert.deepEqual(new Map(entries.filter(row => updated.has(row.id)).map(row => [row.id,row.title])), updated);
});

test('旧官方标题精确迁移并写回一次，同区改稿、停用及自定标题保留', async () => {
  const pid = '060M8';
  const current = bundle.places.find(row => row.id === pid).exclusiveEntries;
  const old = current.map((row, index) => ({...row, title:['浅草桥·夜间闭市与高架下酒场','浅草桥·藏前神社早樱与金合欢花期','浅草桥·鸟越祭'][index]}));
  const desired = old.map((row, index) => index === 0 ? {...row, body:'个人改写的正文。', enabled:false} :
    index === 2 ? {...row, title:'我自己的鸟越祭标题·后台批注'} : row);
  const overlay = computeUserExclusiveOverlayForPlace(pid, old, desired);
  assert.deepEqual(overlay.map(row => row.id), [old[0].id, old[2].id]);
  let saved = {boardId:'japan', mapId:'japan', revision:7, placeExclusiveEntries:{[pid]:overlay}}, writes = 0;
  const previous = structuredClone(saved);
  const store = createUserStore({mapId:'japan', boardId:'japan', transport:{
    read:async()=>structuredClone(saved),write:async value=>{writes++; saved=structuredClone(value);},
  }});
  const upgraded = await store.load();
  const expected = structuredClone(previous);
  expected.revision++;
  expected.placeExclusiveEntries[pid][0].title = '浅草桥夜间闭市与高架下酒场';
  assert.deepEqual(saved, expected);
  await store.load();
  assert.equal(writes, 1);
  const engine = createBaselineEngine({...runtime, authorPlaceExclusiveEntries:{[pid]:current}}, upgraded);
  const active = engine.placeExclusiveEntriesFor(pid);
  assert.equal(active[0].body, '个人改写的正文。');
  assert.equal(active[0].enabled, false);
  assert.equal(active[0].title, current[0].title);
  assert.equal(active[1].title, '藏前神社早樱与金合欢花期');
  assert.equal(active[1].body, current[1].body);
  assert.equal(active[2].title, '我自己的鸟越祭标题·后台批注');
  const foreign = {other:overlay, [pid]:[{...overlay[0],title:old[0].title+' '}]};
  assert.equal(migrateMetroExclusiveTitles(foreign), foreign);
});
