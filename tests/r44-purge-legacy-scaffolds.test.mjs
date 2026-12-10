import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createBaselineEngine } from '../src/baseline.js';
import { isRetiredLegacyMaterialId } from '../src/material-catalog.js';
import { materialCategoryNodeId, materialGroupId, materialOwnFragmentId, materialPackageId } from '../src/material-library.js';
import { createSharedMaterials } from '../src/shared-materials.js';
import { createUserStore } from '../src/storage.js';
import { createWorkflowData, createWorkflowStore } from '../src/workflow-demo-data.js';
import { buildMaterialsModel } from '../ui/materials.js';

// Exact suffixes saved by the pre-official Japanese catalog, including children of every former family.
const legacyFamilies = {
  'ex.architecture': 'height wood brick concrete glass nagaya machiya mixed-use aged renovated roof facade windows fences',
  'ex.greenery': 'street-trees garden-trees hedges flowerbeds potted-plants lawn flowers vines community-gardens waterside-plants',
  'ex.street-objects': 'signboards shop-signs shop-lights streetlights utility-poles vending-machines benches guardrails bicycles awnings shutters noticeboards mailboxes bins cones',
  'ex.daily-use': 'shopping commuting after-school walking running cycling dog-walking waiting queuing delivery cleaning staying meeting playing practice viewing',
  'ex.users': 'residents students office-workers shopkeepers workers audiences domestic-visitors foreign-visitors families older-adults-living-alone children young-adults older-adults',
  'ex.communities': 'long-term-residents student-renters older-residents multinational music art lgbtq resident-organizations language-culture mutual-aid',
  'ex.living-conditions': 'housing-cost rental short-stay simple-lodging public-housing income employment student-housing company-housing housing-tenure',
  'ex.sounds-smells': 'traffic railway shops music voices school machinery cooking seaside plants water animals',
  'ex.operating-state': 'open closed-hours vacant-shop construction cleaning repairs seasonal-decoration permanent-closure opening-preparation',
  'in.content-parts': 'introduction exterior entrance layout floors seating display equipment signage light sound smell usage people',
  'in.community': 'families language-culture lgbtq multicultural older-adults residents students',
  'ev.calendar': 'new-year coming-of-age setsubun hina-matsuri equinox childrens-day tanabata obon moon-viewing shichi-go-san year-end christmas halloween',
  'ev.traditional': 'shrine-festival mikoshi-floats temple-rites setsubun bon-dance traditional-dance new-year local-rites',
  'ev.seasonal': 'flowers autumn-leaves illumination fireworks snow-ice waterfront stargazing seasonal-opening',
  'ev.performance': 'music-festival theater-festival street-music marching dance street-artists public-performance open-air-film',
  'ev.art': 'art-festival neighborhood-exhibition gallery-events open-studio craft-exhibition creative-workshop books-authors local-history',
  'ev.food': 'food-festival themed-food tasting regional-products market-festival shop-tour shopping-street temporary-dining',
  'ev.markets': 'weekend antiques flea-market handmade farmers books-records exchange temporary',
  'ev.sports': 'community-sports running-cycling ball-games traditional-games walking outdoor-experience family-play open-practice',
  'ev.community': 'neighborhood school-festival campus-open residents cleanup gardening disaster-drill lectures volunteering',
  'ev.civic': 'pride language-culture local-anniversary remembrance celebration issue-exhibition assembly-parade cross-community',
};
const categoryIds = Object.entries(legacyFamilies).flatMap(([family, suffixes]) => [
  family, ...suffixes.split(' ').map(suffix => family + '.' + suffix),
]);
const read = name => readFile(new URL('../data/' + name, import.meta.url), 'utf8').then(JSON.parse);

test('R44 旧档 237 个目录开关与空槽经真实存储和引擎载入，目录与搜索仅显示现行作品', async () => {
  for (const [layer, count] of [['ev',96], ['ex',118], ['in',23]]) {
    assert.equal(categoryIds.filter(id => id.startsWith(layer + '.')).length,count);
  }
  assert.ok(categoryIds.every(isRetiredLegacyMaterialId));
  const groups = Object.fromEntries(categoryIds.map(id => [materialGroupId(id),true]));
  const packages = Object.fromEntries(categoryIds.map(id => [materialPackageId(materialOwnFragmentId(id)),false]));
  const legacyCategory = 'ev.calendar.new-year';
  const own = materialOwnFragmentId(legacyCategory), pkg = materialPackageId(own);
  const disk = {
    livingJapanSettings: {groups,packages},
    materialLibrary: { fragments: { [own]: {id:own, categoryId:legacyCategory, regionId:'jp', title:'正月与新年行事', body:''} } },
    livingJapanTextOverrides: {records:{['P/' + pkg]:{packageId:pkg,body:''}},orphans:{}},
  };
  const store = createUserStore({mapId:'japan', transport:{
    read:async () => structuredClone(disk),
    write:async () => assert.fail('首读无需保存'),
  }});
  await store.load();
  const saved = store.read();
  for (const id of categoryIds) {
    assert.ok(!Object.hasOwn(saved.livingJapanSettings.groups, materialGroupId(id)),id);
    assert.ok(!Object.hasOwn(saved.livingJapanSettings.packages, materialPackageId(materialOwnFragmentId(id))),id);
  }
  const [runtime,events,venues,outdoor] = await Promise.all(['empty-runtime.json','materials/japan-ev-SDQ20261126.4.json',
    'materials/japan-venues-gemini-v2.json','materials/japan-outdoor-gemini-v2.json'].map(read));
  const official = createSharedMaterials({mapId:'japan', bundledRelease:events, otherBundledReleases:[venues,outdoor],
    transportFor:() => ({read:async () => null, write:async () => assert.fail('官方内置作品无需收稿写入')})});
  await official.load();
  const engine = createBaselineEngine({...runtime,usesOfficialJapanEvents:true,usesOfficialJapanVenues:true,
    sharedMaterials:official.registration()}, saved);
  const model = buildMaterialsModel(engine);
  const categories = Object.values(engine.data.materialLibrary.categories);
  assert.ok(categories.every(c => !isRetiredLegacyMaterialId(c.id)));
  for (const [layer,count] of [['EV',13],['EX',11],['IN',20]]) {
    const ids = model.nodes.get('layer:' + layer).children;
    assert.equal(ids.filter(id => model.nodes.get(id).kind === 'material-category').length,count,layer);
  }
  assert.ok(model.termNodes.has(materialCategoryNodeId('ex.living-belt')));
  assert.equal(categories.filter(c => c.layer === 'TN' && !c.parentId).length,8);
  const eventsRoot = events.categories.filter(c => c.name === '年中行事');
  assert.deepEqual(eventsRoot.map(c => c.id),['D5ZLLGY2L']);
  const annual = categories.filter(c => c.name === '年中行事');
  assert.equal(annual.length,1);
  assert.equal(model.nodes.get(materialCategoryNodeId(annual[0].id)).descendantProseCount,97);
  for (const query of ['正月','女儿节']) {
    const matches = model.search(query);
    assert.ok(matches.length > 0,query);
    assert.ok(matches.every(node => !isRetiredLegacyMaterialId(node.categoryId)),query);
    assert.ok(matches.some(node => node.sliceIds?.some(id => model.nodes.get(id)?.package?.sharedBodyRef?.hasText)),query);
  }
  assert.equal(model.search('正月与新年行事').length,0);
  assert.equal(categories.filter(c => c.parentId === 'ex.streetscape-puzzle').length,4);
  assert.equal(categories.filter(c => c.id.startsWith('ex.streetscape-puzzle.')).length,22);
});

test('R44 导览和新自建分类读写保留，包括与退役编号近似的合法名字', async () => {
  for (const id of ['ex.streetscape-puzzle','ex.streetscape-puzzle.street-objects','ev.calendarist','demo.wood','demo.rain','ev.new-work']) {
    assert.equal(isRetiredLegacyMaterialId(id),false,id);
  }
  const {runtime,user} = createWorkflowData({wrappers:{background:{top:'',bottom:''}}});
  const store = await createWorkflowStore(user);
  await store.update(draft => {
    draft.materialLibrary.categories['ev.calendarist'] = {id:'ev.calendarist',name:'自建日历',layer:'EV'};
    draft.materialLibrary.fragments.note = {id:'note',categoryId:'ev.calendarist',regionId:'@any',title:'自建正文',body:'私人日历稿'};
  });
  const saved = store.read(), engine = createBaselineEngine(runtime,saved);
  for (const id of ['demo.wood','demo.rain']) {
    assert.ok(engine.data.materialLibrary.categories[id]);
    const slot = 'P/' + materialPackageId(materialOwnFragmentId(id));
    assert.equal(saved.livingJapanTextOverrides.records[slot].body,user.livingJapanTextOverrides.records[slot].body);
  }
  assert.equal(engine.data.materialLibrary.fragments.note.body,'私人日历稿');
  assert.equal(saved.materialLibrary.bindings.wood.categoryId,'demo.wood');
});
