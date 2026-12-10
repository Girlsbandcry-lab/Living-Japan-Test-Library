import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { BUILTIN_METRO_TN_FRAGMENTS } from '../src/builtin-metro-tn-materials.js';
import { createSharedMaterials } from '../src/shared-materials.js';
import { addUserDataToData } from '../src/baseline.js';
import { boardMaterialRegistrations, materialPackageId, materialPromptHeading } from '../src/material-library.js';
import { buildEnvironmentSubjects } from '../src/environment-material-subjects.js';

const read = name => readFile(new URL('../data/' + name, import.meta.url), 'utf8').then(JSON.parse);
const sha = text => createHash('sha256').update(text).digest('hex');
const records = subject => [subject.base, ...subject.slices.map(slice => slice.fragment)].filter(Boolean);

test('3.2 每份内置原文及其触发条件从原始稿经收取、登记、主体分组到可读正文逐篇相同', async () => {
  const [runtime, events] = await Promise.all([read('empty-runtime.json'), read('materials/japan-ev-SDQ20261126.4.json')]);
  const shared = createSharedMaterials({mapId:'japan', bundledRelease:events, transportFor:() => ({read:async () => null})});
  await shared.load();
  runtime.sharedMaterials = shared.registration();
  runtime.usesOfficialJapanEvents = true;
  const data = addUserDataToData(runtime);
  const subjects = buildEnvironmentSubjects(data);
  const expected = {
    TN: new Map(BUILTIN_METRO_TN_FRAGMENTS.map(f => [f.id, f])),
    EV: new Map(events.fragments.map(f => [f.id, f]))
  };
  assert.deepEqual([expected.TN.size, expected.EV.size], [1142,1006]);
  assert.deepEqual(['TN','EV'].map(layer => subjects.filter(s => s.layer === layer).length), [102,1005]);
  const items = subjects.flatMap(subject => records(subject).map(fragment => ({subject,fragment})));
  await shared.ensureBodies(items.filter(row => row.subject.layer === 'EV').map(({fragment}) => materialPackageId(fragment.id)), data);
  for (const {subject, fragment} of items) {
    const sourceId = fragment.officialEventSourceId || fragment.id;
    const source = expected[subject.layer].get(sourceId);
    assert.ok(source, '对应唯一原稿 ' + sourceId);
    const body = fragment.sharedBodyRef ? data.sharedMaterialBodies[fragment.sharedBodyRef.hash] : fragment.body;
    assert.equal(body.length, source.body.length, sourceId);
    assert.equal(sha(body), sha(source.body), sourceId);
    assert.deepEqual(fragment.conditions || {}, source.conditions || {}, sourceId);
    assert.deepEqual(fragment.calendar, source.calendar, sourceId);
    assert.deepEqual(fragment.eventPreview, source.eventPreview, sourceId);
    assert.equal(fragment.regionId, source.regionId, sourceId);
    if (subject.layer === 'TN') assert.deepEqual(materialPromptHeading(fragment, data.materialLibrary.categories[subject.categoryId]), {mode:'none',title:''});
    expected[subject.layer].delete(sourceId);
  }
  assert.deepEqual([expected.TN.size,expected.EV.size], [0,0]);
  const sand = subjects.find(s => s.name === '浮沙与尘土');
  assert.equal(sand.base, null);
  assert.equal(sand.slices.length, 4);
  assert.ok(sand.slices.some(s => s.title === '冬春强风日的街角、操场与河滩地面'));
  const splash = subjects.find(s => s.name === '夏日街头集体泼水活动');
  assert.deepEqual(splash.slices.map(s => s.title), ['06:30至10:30','15:30至19:00']);
});

test('在板块的一个地区切换唤醒方式后，保留作品的其余地区、唤醒词与界域', () => {
  const cat = {id:'t',layer:'TN',name:'雾',realmId:'hollow',activationKeywords:['雾气'],
    wakeMode:'auto_regional',regionWakeModes:{coast:'auto_regional',plain:'keyword_or_bound'}};
  const override = {categories:{t:{id:'t',layer:'TN',name:'雾',regionWakeModes:{plain:'auto_regional'}}}};
  for (const source of ['boardMaterials','sharedMaterials']) {
    const library = boardMaterialRegistrations({isolatedBoardRuntime:true,[source]:{categories:{t:cat}}}, override);
    assert.deepEqual(library.categories.t,{...cat,regionWakeModes:{coast:'auto_regional',plain:'auto_regional'}}, source);
  }
});

test('外包同主体同地区留一行，保留原片、地区差异及同目录下独立活动', () => {
  const categories = {t:{id:'t',name:'沙尘',layer:'TN'}, e:{id:'e',name:'本地年节',layer:'EV'}};
  const row = (id, categoryId, regionId, title, extra) => ({id, categoryId, regionId, title, body:id, ...extra});
  const fragments = [
    row('plain','t','bay','沙尘'),
    row('wind','t','bay','沙尘·大风',{conditions:{weatherTypes:['strong_wind']}}),
    row('high','t','mountain','高山沙尘'),
    row('empty','t','empty','空稿',{body:''}),
    row('a','e','bay','海港祭·预热',{calendar:{start:{month:3,day:12}}}),
    row('b','e','bay','海港祭·正日',{calendar:{start:{month:3,day:14}}}),
    row('c','e','bay','春季赏花会')
  ];
  const data = {materialLibrary:{categories,fragments:Object.fromEntries(fragments.map(f => [f.id,f]))}};
  const subjects = buildEnvironmentSubjects(data);
  assert.deepEqual(subjects.map(s => [s.name,s.regionId,s.base?.id,s.slices.map(s => s.title)]), [
    ['沙尘','bay','plain',['大风']], ['沙尘','mountain','high',[]],
    ['海港祭','bay',undefined,['预热','正日']], ['春季赏花会','bay','c',[]]
  ]);
});
