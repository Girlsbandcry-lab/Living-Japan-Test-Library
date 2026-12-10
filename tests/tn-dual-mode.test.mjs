import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createBaselineEngine } from '../src/baseline.js';
import { materialCategoryControls,materialGroupId,selectMaterialFragments } from '../src/material-library.js';
import { renderRegionalTn, tnLeafChoices, tnWakeMode } from '../src/tn-auto-regional.js';
import {buildSemanticWorldTrees,semanticFocusRegion} from '../src/pre-send-world-trees.js';
import {createSharedMaterials} from '../src/shared-materials.js';
import {validateComponentFile} from '../src/portable-components.js';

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

test('102 个官方细类逐项采用城市日常默认，作者可按分类和地区修改', () => {
  assert.equal(choices.length,102);
  const auto=choices.filter(row=>tnWakeMode(row)==='auto_regional').map(row=>row.id);
  assert.equal(auto.length,75);
  for (const id of ['tn.plants.street-trees','tn.plants.ginkgo','tn.plants.sakura','tn.plants.maple','tn.plants.grass','tn.wildlife.birds']) assert.ok(auto.includes(id));
  for (const id of ['tn.plants.lotus','tn.wildlife.insects','tn.surface.mud']) assert.ok(!auto.includes(id));
  const flipped={...library.categories['tn.plants.lotus'],wakeMode:'auto_regional',regionWakeModes:{metro:'keyword_or_bound'}};
  assert.equal(tnWakeMode(flipped,'jp'),'auto_regional');
  assert.equal(tnWakeMode(flipped,'metro'),'keyword_or_bound');
  assert.equal(tnWakeMode({id:'custom',layer:'TN'}),'keyword_or_bound');
  assert.equal(engine.normalizeSettings({tnAutoRegional:{mode:'all'}}).tnAutoRegional,undefined);
});

function pick({ wake = {}, bindings = {}, keywords = [], block = () => null, date = { month: 7, day: 15 } } = {}) {
  const fragment = (id, categoryId) => ({ id, title: id, categoryId, regionId: 'metro', conditions: {} });
  const terms = [fragment('water-lilies', 'tn.plants.lotus'), fragment('birds', 'tn.wildlife.birds'), fragment('mud', 'tn.surface.mud')];
  terms.push(...['09', '10'].map(suffix => library.fragments['builtin:tn.temperature.cool:' + suffix]));
  const fragments = Object.fromEntries(terms.map(row => [row.id, row]));
  const data = { places: [], packages: terms.map(f => ({ id: f.id, materialFragmentId: f.id })), materialLibrary: {
    ...library, categories:Object.fromEntries(Object.entries(library.categories).map(([id,row])=>[id,{...row,...(wake[id] && {wakeMode:wake[id]})}])), places: {}, bindings, fragments,
  } };
  return selectMaterialFragments({ data, settings: { masterEnabled: true },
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
  const wake={'tn.wildlife.birds':'keyword_or_bound','tn.surface.mud':'auto_regional'};
  assert.deepEqual(pick({wake, bindings:binding}).map(r=>r.id).sort(),['mud','water-lilies']);
  assert.deepEqual(pick({wake,keywords:['tn.wildlife.birds']}).map(r=>r.id).sort(),['birds','mud']);
  assert.deepEqual(pick({bindings:binding,keywords:['tn.surface.mud'],block:()=>'control_group_off'}),[]);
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

test('作品保留每类及每地区的唤醒方式，采用后可由个人切换',async()=>{
  const id='tn.plants.lotus',shared='@T00000001';
  const cat={id:shared,name:'荷花与睡莲',layer:'TN',canonicalId:id,wakeMode:'auto_regional',regionWakeModes:{metro:'keyword_or_bound'}};
  const file={format:'living-japan-materials',schemaVersion:1,mapId:'japan',authorId:'test',workId:'lotus',title:'样例',version:1,categories:[cat],fragments:[]};
  assert.deepEqual(validateComponentFile(file).errors,[]);
  assert.equal(validateComponentFile({...file,categories:[{...cat,wakeMode:'all'}]}).valid,false);
  const local=createBaselineEngine(runtime,{materialLibrary:{categories:{[shared]:cat,[id]:{...library.categories[id],regionWakeModes:{okinawa:'keyword_or_bound'}}}}}).data.materialLibrary.categories[id];
  assert.equal(tnWakeMode(local,'jp'),'auto_regional');
  assert.equal(tnWakeMode(local,'metro'),'keyword_or_bound');
  assert.equal(tnWakeMode(local,'okinawa'),'keyword_or_bound');
  const storage=new Map();
  const receipts=createSharedMaterials({mapId:'japan',transportFor:name=>({read:async()=>storage.get(name) || null,write:async value=>storage.set(name,value)})});
  await receipts.load();
  const entry={id:'author-sky',name:'带状云',layer:'TN',wakeMode:'keyword_or_bound',regionWakeModes:{cavern:'auto_regional'}};
  const region={id:'cavern',name:'洞窟'};
  const fresh=await receipts.receive({...file,categories:[entry],regions:[region],fragments:[{id:'cloud',title:'云线',categoryId:entry.id,regionId:region.id,body:'示例。'}]});
  await receipts.adopt(fresh.key,1);
  const applied=receipts.registration();
  const [category]=Object.values(applied.categories),[fragment]=Object.values(applied.fragments);
  assert.notEqual(fragment.regionId,region.id);
  assert.equal(tnWakeMode(category,fragment.regionId),'auto_regional');
  assert.equal(tnWakeMode(category,'@any'),'keyword_or_bound');
});

test('焦点地区的显式唤醒方式覆盖父稿和不限地域稿；地区与自然词共用本地点最近版本',()=>{
  const id='tn.wildlife.birds', auto='auto_regional',manual='keyword_or_bound';
  const regions={jp:{id:'jp'},north:{id:'north',parentId:'jp'},town:{id:'town',parentId:'north'},south:{id:'south',parentId:'jp'}};
  const rows=[['national','jp','全国燕巢'],['any','@any','各地燕群'],['swallow','north','本地家燕'],['crow','north','本地鸦群']];
  const fragments=Object.fromEntries(rows.map(([key,regionId,title])=>[key,{id:key,regionId,title,body:title,categoryId:id,conditions:regionId==='north'?{months:[4]}:{}}]));
  function read({base=auto,local=manual,month=4,places=['town'],word,bound=false,universal=base,skipNation=false,skipSwallow=false}={}) {
    const category={id,name:'鸟类',layer:'TN',wakeMode:base,regionWakeModes:{north:local,'@any':universal}};
    const bindings=bound?{b:{id:'b',enabled:true,entityId:'town',categoryId:id}}:{};
    const data={places:[],packages:rows.map(([key])=>({id:key,materialFragmentId:key})),materialLibrary:{categories:{[id]:category},regions,places:{},bindings,fragments}};
    return selectMaterialFragments({data,settings:{masterEnabled:true},placeContexts:places.map(place=>({entity:{id:place,climateRegionId:place}})),
      keywordMatches:word?[{categoryId:id,trigger:word,natureKeywords:[word]}]:[],storyState:{date:{month,day:1}},
      resolveBody:p=>({body:fragments[p.id].body}),blockReason:p=>(p.id==='national'&&skipNation || p.id==='swallow'&&skipSwallow)?'package_off':null});
  }
  const ids=result=>result.packages.map(p=>p.id).sort();
  assert.deepEqual(ids(read()),[]);
  assert.deepEqual(ids(read({month:5})),[]);
  assert.deepEqual(ids(read({word:'燕子'})),['swallow']);
  assert.deepEqual(ids(read({word:'燕子',local:auto,skipSwallow:true})),['crow']);
  assert.deepEqual(ids(read({bound:true})),['crow','swallow']);
  assert.deepEqual(ids(read({word:'燕子',month:5})),['national']);
  assert.deepEqual(ids(read({base:manual,local:auto,month:5})),['national']);
  assert.deepEqual(ids(read({base:manual,local:auto,month:5,skipNation:true})),['any']);
  assert.deepEqual(ids(read({base:manual,local:auto,places:['south']})),[]);
  const both=read({places:['town','south'],word:'燕子'});
  assert.deepEqual(ids(both),['national','swallow']);
  const at=place=>[...new Set(both.diagnostics.selected.filter(row=>row.entityId===place).map(row=>row.id))];
  assert.deepEqual(at('town'),['swallow']);
  assert.deepEqual(at('south'),['national']);
});

test('TN 同类逐条件在活跃地区取全套切片；暂停单篇回退、暂停地区分支隔断全国稿，轻语义同步',()=>{
  const categories={sky:{id:'sky',name:'天象',layer:'TN'},spark:{id:'spark',parentId:'sky',name:'流光',layer:'TN',wakeMode:'auto_regional'}};
  const regions={root:{id:'root',name:'大陆'},north:{id:'north',name:'北境',parentId:'root'},town:{id:'town',name:'寒城',parentId:'north'},south:{id:'south',name:'南境',parentId:'root'}};
  const rows=[['universal','@any'],['parent','root'],['mist','north','rain'],['cold','north','rain']];
  const fragments=Object.fromEntries(rows.map(([id,regionId,weather])=>[id,{id,title:id,regionId,categoryId:'spark',conditions:weather?{weatherTypes:[weather]}:{},body:id}]));
  const lib={categories,regions,fragments,places:{},bindings:{},isolatedBoard:true};
  const data={materialLibrary:lib,places:[],packages:Object.values(fragments).map(f=>({id:f.id,materialFragmentId:f.id})),isolatedBoardRuntime:true,boardCalendarMode:'stage'};
  const pick=(region,weather,{groups={},paused=[]}={})=>selectMaterialFragments({data,settings:{masterEnabled:true,groups},storyState:{weather:{type:weather}},
    placeContexts:[{entity:{id:region,climateRegionId:region}}],resolveBody:pkg=>({body:pkg.id}),blockReason:pkg=>paused.includes(pkg.id)?'package_off':null}).packages.map(row=>row.id);
  assert.deepEqual(pick('town','rain'),['mist','cold']);
  assert.deepEqual(pick('town','clear'),['parent']);
  assert.deepEqual(pick('town','rain',{paused:['mist']}),['cold']);
  assert.deepEqual(pick('town','rain',{paused:['mist','cold','parent']}),['universal']);
  const off={[materialGroupId('sky','north')]:false};
  assert.deepEqual(pick('town','clear',{groups:off}),[]);
  assert.deepEqual(pick('south','clear',{groups:off,paused:['parent']}),['universal']);
  assert.deepEqual(pick('south','clear',{groups:{[materialGroupId('sky')]:false}}),[]);
  assert.equal(semanticFocusRegion(data,{lastLocation:'寒城'}),'town');
  assert.ok(materialCategoryControls(lib,categories.spark,'town').includes(materialGroupId('sky','north')));
  assert.doesNotMatch(buildSemanticWorldTrees(data,{groups:off},undefined,'town').seasonWeather,/流光|universal/);
  assert.match(buildSemanticWorldTrees(data,{groups:off},undefined,'south').seasonWeather,/流光/);
});
