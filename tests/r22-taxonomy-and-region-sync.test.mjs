import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {reconcileCanonicalPlaceTaxonomy, IN_PLACE_TAXONOMY_V3, EX_PLACE_TAXONOMY_V3, resolveCanonicalTypeId} from '../src/place-taxonomy-v3.js';
import {RETIRED_LEGACY_SCAFFOLD_PREFIXES} from '../src/material-catalog.js';
import {createSharedMaterials} from '../src/shared-materials.js';
import {addMaterialLibraryToData,materialCategoryNodeId,materialPackageId,materialOwnFragmentId,resolveAutoPlaceTypeCategory,selectMaterialFragments} from '../src/material-library.js';
import {buildMaterialsModel} from '../ui/materials.js';
import {spatialReadingSubject} from '../src/reading-data.js';
import {createPlaceReadingIndex} from '../src/place-reading.js';

const catalog = [...IN_PLACE_TAXONOMY_V3,...EX_PLACE_TAXONOMY_V3];
const leaf = suffix => catalog.find(row => row.id.endsWith('.'+suffix)).id;
const mall = leaf('shopping-mall'), puzzle='ex.streetscape-puzzle.ambient-community.rail-elevated-rumble';
const json = name => readFile(new URL('../data/'+name,import.meta.url),'utf8').then(JSON.parse);
async function officialData(saved={},container={}) {
  const [base,ev,venue,outdoor]=await Promise.all(['empty-runtime.json','materials/japan-ev-SDQ20261126.4.json','materials/japan-venues-gemini-v2.json','materials/japan-outdoor-gemini-v2.json'].map(json));
  const shared=createSharedMaterials({mapId:'japan',bundledRelease:ev,otherBundledReleases:[venue,outdoor],transportFor:()=>({read:async()=>null,write:async()=>{}})});
  await shared.load(); const official=shared.registration();
  const personal = Object.fromEntries(['categories','regions','fragments','places','bindings'].map(k=>[k,{...official[k],...saved[k]}]));
  Object.assign(base,{usesOfficialJapanEvents:true,usesOfficialJapanVenues:true});
  addMaterialLibraryToData(base,personal,container);
  return {base,container};
}
test('R22-01 十二类预置行的名称、类别和完整路径给出同一结果，个人改类与正式百货保留',()=>{
  const rows=[
    ['department-store','Baytown本牧5番街','mall','shopping-mall'],['coin-laundry','白洋舎','laundry_service','dry-cleaning'],
    ['japanese-lang-school','英语课堂','language_school','adult-school'],['onsen-ryokan','海滨度假区','beach_resort','swimming-beach'],
    ['convention-expo','Wedding Chapel','','wedding-chapel'],['photo-studio','Ki-Re-i','','id-photo-booth'],
    ['nail-eyelash','ミュゼ','','esthetic-epilation'],['cemetery-reien','发祥地纪念碑','','monument-stele-ruins'],
    ['wholesale-market','骨董市','','flea-antique-stall'],['ball-court-ground',"Kid's US.LAND Baytown本牧店",'indoor_playcenter','indoor-climbing'],
    ['italian-french','洋食厨房','western_restaurant','yoshoku'],['zakka-ceramics','トイザらス','toy_store','general-specialty-shop']];
  for(const [before,name,subtype,expected] of rows){
    const row={name,subtype,materialTypeId:leaf(before),typePathIds:['layer:IN',leaf(before)]};
    const next=reconcileCanonicalPlaceTaxonomy(row);
    assert.equal(next.materialTypeId,leaf(expected),name);assert.equal(next.classificationId,leaf(expected));assert.equal(next.typePathIds.at(-1),next.materialTypeId);
    assert.equal(next.type,next.displayType);assert.notEqual(next,row);const personal={...row,typeId:row.materialTypeId};assert.equal(reconcileCanonicalPlaceTaxonomy(personal),personal);
  }
  const department={name:'银座三越',materialTypeId:leaf('department-store')};assert.equal(reconcileCanonicalPlaceTaxonomy(department),department);
  assert.equal(resolveCanonicalTypeId('cat.商.mall'),mall);assert.equal(resolveCanonicalTypeId('cat.商.department_store'),leaf('department-store'));
});
test('R22-02 词条作者目录容纳所有正式空间分类与手动街景标签，退休工程目录继续排除',async()=>{
  const {base}=await officialData();const library=base.materialLibrary, model=buildMaterialsModel({data:base});
  for(const [layer,n] of [['EX',11],['IN',20],['EV',13]]) assert.equal(model.nodes.get('layer:'+layer).children.filter(id=>model.nodes.get(id).kind==='material-category').length,n);
  for (const row of catalog) assert.ok(model.termNodes.has(materialCategoryNodeId(row.id)), row.id);
  assert.equal(RETIRED_LEGACY_SCAFFOLD_PREFIXES.length,11);
  for(const id of RETIRED_LEGACY_SCAFFOLD_PREFIXES) assert.equal(library.categories[id],undefined);
  assert.equal(Object.values(library.categories).filter(c=>c.parentId==='ex.streetscape-puzzle.ambient-community').length,3);
  const old='ex.architecture.height';const {base:personal,container}=await officialData({fragments:{personal:{id:'personal',categoryId:old,title:'私人词条',regionId:'@any',body:'个人稿'}}});
  for (const id of [old, 'ex.architecture', 'ex.greenery', 'ev.calendar', 'in.content-parts', 'in.community']) {
    assert.equal(personal.materialLibrary.categories[id],undefined);
  }
  assert.ok(Object.values(container.livingJapanTextOverrides.orphans).some(row => row.body === '个人稿'));
});
test('空间分类只出现一次，按切片名找回主体，打开详情能独立选择基底和每个切片',async()=>{
  const {base}=await officialData(), model=buildMaterialsModel({data:base});
  const shop = model.nodes.get(materialCategoryNodeId(leaf('konbini')));
  const slices = shop.sliceIds.map(id => model.nodes.get(id));
  assert.ok(slices.length > 1);
  assert.deepEqual(shop.children, []);
  for (const slice of slices) {
    assert.equal(model.termNodes.has(slice.id), false);
    assert.equal(slice.name.startsWith(shop.name+'·'), false);
    assert.ok(model.search(slice.name).includes(shop));
  }
  const entity = {materialFragmentId:slices[0].fragmentId};
  const author = spatialReadingSubject(base, entity, false);
  assert.equal(author.name, shop.name);
  assert.deepEqual(author.packageIds, [shop.packageId, ...slices.map(s => s.packageId)]);
  base.materialTextRecords = {['P/'+shop.packageId]:{body:''}};
  const reader = spatialReadingSubject(base, entity, true);
  assert.deepEqual(reader.packageIds, slices.map(s => s.packageId));
  const campus = model.nodes.get(materialCategoryNodeId(leaf('elem-school')));
  assert.ok(model.termNodes.has(campus.id));
  assert.ok(campus.packageId);
  assert.equal(buildMaterialsModel({data:base},{readingOnly:true}).termNodes.has(campus.id), false);
});
test('R22-03 地点默认类型、手动拼图、单点停用和恢复在实际筛选与阅读计数中一致',async()=>{
  const {base}=await officialData(), entity={id:'0CI5C',name:'Baytown本牧5番街',materialTypeId:mall}, lib=base.materialLibrary;
  assert.equal(resolveAutoPlaceTypeCategory(entity,base),mall);
  const dry=()=>selectMaterialFragments({data:base,settings:base.defaultSettings,placeContexts:[{entity}],storyState:{date:{year:2026,month:12,day:2},clockEndpoint:{hour:13,minute:0}},
    resolveBody:p=>({body:p?.body|| (p?.sharedBodyRef?.hasText?'已登记成稿':''),custom:false}),blockReason:()=>null}).packages.map(p=>p.categoryId);
  const count=()=>createPlaceReadingIndex(base).stats(entity).genCount;
  const initial=count();assert.ok(initial>0);assert.ok(dry().includes(mall));assert.ok(!dry().includes(puzzle));
  lib.bindings.puzzle={id:'puzzle',entityId:entity.id,categoryId:puzzle,enabled:true};
  assert.ok(dry().includes(mall));assert.ok(dry().includes(puzzle));assert.ok(count()>initial);
  lib.bindings.pause={id:'pause',entityId:entity.id,categoryId:mall,enabled:false};assert.ok(!dry().includes(mall));assert.ok(dry().includes(puzzle));assert.equal(count(),1);
  delete lib.bindings.pause;delete lib.bindings.puzzle;assert.ok(dry().includes(mall));assert.equal(count(),initial);
  const other=leaf('department-store');lib.bindings.other={id:'other',entityId:entity.id,categoryId:other,enabled:true};assert.ok(!dry().includes(mall));assert.ok(dry().includes(other));
});

test('R22-04 顶栏地区同步地图选点，保留草稿和原本的地区浏览',async()=>{
  const src=await readFile(new URL('../ui/controller.js',import.meta.url),'utf8');
  const body=src.slice(src.indexOf('  async showPage(page,'),src.indexOf('  readerReturnContext('));
  const pageIds={map:'map',region:'region'};
  const calls=[],ui={state:{page:'map',selected:{id:'0CI5C'},browser:{selectedId:'0CI5L'}},
    reader:{leave:async()=>true,suspend(){}},placeEditor:{suspend(){},render(){},requestLeave:async()=>true}};
  const modules={map:{focusIntent(){},renderBrandControl(){}},region:{
    locate:async(entity,opts)=>{calls.push([entity.id,opts.silentNotFound]);return entity.id==='0CI5C';},
    render:()=>calls.push('render')}};
  Object.assign(ui,new Function('ui','modules','pageIds','closeStoryPeek','layout','$','renderPageNavigation',
    'return ({'+body+'})')(ui,modules,pageIds,()=>{},'desktop',()=>({}),()=>{}));
  async function navigate(id,options={},draft=false) {
    calls.length=0;ui.state.page='map';ui.state.selected={id};ui.state.placeEditor=draft?{}:null;
    await ui.showPage('region',{fromTopNav:true,...options});return [...calls];
  }
  assert.deepEqual(await navigate('0CI5C'),[['0CI5C',true]]);
  assert.deepEqual(await navigate('unrecorded'),[['unrecorded',true],'render']);
  assert.deepEqual(await navigate('0CI5L'),['render']);
  assert.deepEqual(await navigate('0CI5C',{keepPlaceDraft:true},true),['render']);
  assert.deepEqual(await navigate('0CI5C',{fromTopNav:false}),['render']);
});

test('用户按地域只看有内容的天气条目，作者可写空格，个人写入后立即可读',async()=>{
  const {base}=await officialData(), category='tn.light.slot-00-03', region='@any', nodeId=materialCategoryNodeId(category,region);
  const author=buildMaterialsModel({data:base}), user=buildMaterialsModel({data:base},{readingOnly:true});
  assert.ok(author.termNodes.has(nodeId));assert.equal(user.termNodes.has(nodeId),false);
  const abstract=user.search('午夜至三点');assert.ok(!abstract.some(hit=>hit.id===nodeId));
  for(const id of user.termNodes){
    const node=user.nodes.get(id);
    if (node.layer==='TN' && node.kind!=='layer' && !node.children.length) assert.ok(node.package?.hasBody || node.package?.sharedBodyRef?.hasText || node.package?.body?.trim());
  }
  const pkg=materialPackageId(materialOwnFragmentId(category,region));base.materialTextRecords={['P/'+pkg]:{body:'私人夜景'}};
  assert.ok(buildMaterialsModel({data:base},{readingOnly:true}).termNodes.has(nodeId));
});
