import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createBaselineEngine } from '../src/baseline.js';
import { selectMaterialFragments } from '../src/material-library.js';
import { regionalTnIds, renderRegionalTn, tnLeafChoices } from '../src/tn-auto-regional.js';
import { createUserStore } from '../src/storage.js';

const runtime = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url), 'utf8'));
const engine = createBaselineEngine(runtime), library = engine.data.materialLibrary;
const choices = tnLeafChoices(library);
test('旧分类编辑和恢复默认仍继承自然词，作品的附加词可并用，个人明确清空优先', () => {
  const id = 'tn.plants.hydrangea';
  const base = {id, name:'绣球', layer:'TN', parentId:'tn.plants'};
  const shared = {id:'@T00000001', canonicalId:id, layer:'TN', name:'绣球', activationKeywords:['院落暗号']};
  function words(record) {
    const categories = {[shared.id]:shared, ...(record ? {[id]:record} : {})};
    return createBaselineEngine(runtime,{materialLibrary:{categories}}).data.materialLibrary.categories[id].activationKeywords;
  }
  for (const record of [undefined, {...base, displayTitle:'庭院绣球'}]) {
    const effective = words(record);
    assert.ok(effective.includes('紫阳花'));
    assert.ok(effective.includes('院落暗号'));
  }
  assert.deepEqual(words({...base, activationKeywords:[]}),[]);
  assert.deepEqual(words({...base, activationKeywords:['个人暗号']}),['个人暗号']);
});

test('all 102 official leaves follow the five modes and an old save retains its general material switches', () => {
  const old = engine.normalizeSettings({ layers: { TN: false } });
  assert.deepEqual(old.tnAutoRegional, { mode: 'urban_daily', customEnabledIds: [] });
  assert.equal(old.layers.TN, false);
  assert.equal(choices.length, 102);
  const city = regionalTnIds(choices, old.tnAutoRegional);
  assert.equal(city.size, 75);
  for (const id of ['tn.plants.street-trees', 'tn.plants.ginkgo', 'tn.plants.sakura', 'tn.plants.maple', 'tn.plants.grass', 'tn.wildlife.birds']) assert.ok(city.has(id));
  for (const id of ['tn.plants.lotus', 'tn.wildlife.insects', 'tn.surface.mud']) assert.ok(!city.has(id));
  assert.equal(regionalTnIds(choices, { mode: 'nature_full' }).size, 102);
  assert.equal(regionalTnIds(choices, { mode: 'all' }).size, 102);
  assert.equal(regionalTnIds(choices, { mode: 'bound_only' }).size, 0);
  assert.deepEqual([...regionalTnIds(choices, { mode: 'custom', customEnabledIds: ['tn.surface.mud'] })], ['tn.surface.mud']);
});

function pick({ mode = 'urban_daily', ids = [], bindings = {}, keywords = [], block = () => null, date = { month: 7, day: 15 } } = {}) {
  const fragment = (id, categoryId) => ({ id, title: id, categoryId, regionId: 'metro', conditions: {} });
  const terms = [fragment('water-lilies', 'tn.plants.lotus'), fragment('birds', 'tn.wildlife.birds'), fragment('mud', 'tn.surface.mud')];
  terms.push(...['09', '10'].map(suffix => library.fragments['builtin:tn.temperature.cool:' + suffix]));
  const fragments = Object.fromEntries(terms.map(row => [row.id, row]));
  const data = { places: [], packages: terms.map(f => ({ id: f.id, materialFragmentId: f.id })), materialLibrary: {
    ...library, places: {}, bindings, fragments,
  } };
  return selectMaterialFragments({ data, settings: { masterEnabled: true, tnAutoRegional: { mode, customEnabledIds: ids } },
    placeContexts: [{ entity: { id: 'park', name: 'Garden', climateRegionId: 'metro' } }],
    storyState: { date, weather: { type: 'clear' } }, resolveBody: item => ({ body: item.id }), blockReason: block,
    keywordMatches: keywords.map(categoryId => ({ categoryId, trigger: 'test' })),
  }).diagnostics.selected;
}

test('regional selection is independent of attachments, keywords and master/category availability', () => {
  const binding = { bound: { id: 'bound', entityId: 'park', categoryId: 'tn.plants.lotus', enabled: true } };
  const city = pick({ bindings: binding, keywords: ['tn.surface.mud'] });
  assert.ok(city.some(r => r.id === 'water-lilies' && r.attached && !r.regional));
  assert.ok(city.some(r => r.id === 'mud' && r.keyword && !r.regional));
  assert.ok(city.some(r => r.id === 'birds' && r.regional));
  assert.deepEqual(pick({ mode: 'bound_only', bindings: binding }).map(r => r.id), ['water-lilies']);
  assert.deepEqual(pick({ mode: 'custom', ids: ['tn.surface.mud'] }).map(r => r.id), ['mud']);
  assert.deepEqual(pick({ mode: 'bound_only', bindings: binding, keywords: ['tn.surface.mud'], block: () => 'control_group_off' }), []);
});

test('both autumn cool-weather conditions end on November 10', () => {
  for (const suffix of ['09', '10']) {
    const id = 'builtin:tn.temperature.cool:' + suffix;
    assert.equal(library.fragments[id].conditions.startDate, '10-01');
    assert.equal(library.fragments[id].conditions.endDate, '11-10');
  }
  assert.ok(pick({ date: { month: 11, day: 10 } }).some(r => r.id.endsWith('cool:09')));
  assert.ok(!pick({ date: { month: 11, day: 11 } }).some(r => r.id.endsWith('cool:09')));
});

test('the final prompt groups TN within its region, keeps complementary slices and omits already placed items', () => {
  const pkg = (id, categoryId, displayName, body) => ({ id, layer: 'TN', categoryId, displayName, body });
  const items = [
    pkg('a', 'tn.plants.sakura', '樱花·盛开期（降雨与停雨）', '花开。'),
    pkg('b', 'tn.plants.sakura', '樱花·落花期·4月上旬—4月中旬', '花落。'),
    pkg('c', 'tn.light.daylength', '昼长标题', '泛白昼。'), pkg('d', 'tn.light.slot-00-03', '午夜标题', '月下。'),
    pkg('e', 'tn.surface.mud', '泥泞标题', '园内泥土。'),
  ];
  const diagnostics = { contexts: [{ entityId: 'park', climateRegionId: 'metro' }],
    selected: items.map(item => ({ packageId: item.id, entityId: 'park', regional: true })) };
  const result = engine.assemblePrompt(items, 'background', [], {}, { text: '【公园】\n园内泥土。', placedPackageIds: ['e'] }, diagnostics);
  assert.match(result, /## 时令与气候（首都城市圈）\n- 泛白昼。\n- 月下。\n- 花开。\n- 花落。/u);
  assert.doesNotMatch(result, /【天光与夜色】|【草木景致】|午夜标题|降雨与停雨|4月上旬|【街面与地面】/u);
  assert.equal(result.split('园内泥土。').length - 1, 1);
  const leaf = '进出室内时的衣着调整', categoryId = 'tn.clothing.indoor';
  const parts = ['冬季进入暖气室内与车厢时的衣着调整','走回寒风中'].map(title => pkg(title, categoryId, leaf + '·' + title, '示例正文'));
  const text = renderRegionalTn(parts, { categories: { [categoryId]: { name: leaf } } });
  assert.equal(text, '- 示例正文\n- 示例正文');
  assert.ok(!text.includes(leaf + '·'));
});

test('backup imports the selected mode and replaces any previous custom selection', async () => {
  function store() {
    let saved = null;
    return createUserStore({ transport: { read: async () => saved, write: async value => { saved = structuredClone(value); } } });
  }
  const source = store(), target = store();
  await Promise.all([source.load(), target.load()]);
  await source.update(draft => { draft.livingJapanSettings.tnAutoRegional = { mode: 'custom' }; });
  await target.update(draft => { draft.livingJapanSettings.tnAutoRegional = { mode: 'custom', customEnabledIds: ['tn.surface.mud'] }; });
  await target.applyImport(target.importBackup(source.exportBackup()));
  assert.deepEqual(engine.normalizeSettings(target.read().livingJapanSettings).tnAutoRegional, { mode: 'custom', customEnabledIds: [] });
});
