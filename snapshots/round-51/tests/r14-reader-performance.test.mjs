import test from 'node:test';
import assert from 'node:assert/strict';
import {createSession} from '../src/session.js';
import {createTextResources,projectLoadedText} from '../src/text-resources.js';
import {createPlaceReadingIndex} from '../src/place-reading.js';
import {bindingsByCategory,readingData,readingPackageIds} from '../src/reading-data.js';
import {materialState,buildMaterialsModel,placeBodyState,categoryBranchState,fragmentBodyState} from '../ui/materials.js';
import {createBaselineEngine} from '../src/baseline.js';
import {readFile} from 'node:fs/promises';
import {materialCategoryNodeId} from '../src/material-library.js';

function fixture(personal=true) {
  const ids=['00001','00002'], packages=ids.map((placeId,i)=>({id:'p'+i,placeId,hasBody:true,layer:'EX'}));
  const source={packages,places:ids.map(placeId=>({placeId})),calendarSegments:[{id:'spring',calendarBodies:{},daylightRanges:[{packageId:'p1'}]}],
    canonicalPlaceContexts:{rows:Object.fromEntries(ids.map(id=>[id,{id}])),aliases:{}},mapRegions:[],regionPackageMode:true,
    runtimeTextManifest:{bodies:{p0:'p0',p1:'p1'},summaries:{'00001':'s0','00002':'s1'},allBodiesPath:'all',allSummariesPath:'summaries'}};
  const bodies=ids.map((id,i)=>({packageId:'p'+i,patches:[{path:['packages',i,'body'],value:'正文'+i}]}));
  bodies[1].patches.push({path:['calendarSegments',0,'calendarBodies','A'],value:'春天'},{path:['calendarSegments',0,'daylightRanges',0,'body'],value:'日间'});
  const summaries=ids.map((id,i)=>({id,patches:[{path:['places',i,'summary'],value:'地点'+i}],contexts:[{id,summary:'上下文'+i}]}));
  let state=personal?{placeEdits:{overrides:{'00001':{summary:''}}}}:{},compiles=0,wait;
  const reads={};
  const resources=createTextResources({data:source,baseUrl:'https://example.test/',fetcher:async url=>{
    const key=url.pathname.slice(1);reads[key]=(reads[key]||0)+1;if(wait)await wait;
    return {ok:true,json:async()=>({p0:bodies[0],p1:bodies[1],s0:summaries[0],s1:summaries[1],all:{packages:bodies},summaries:{entities:summaries}})[key]};
  }});
  function compile(container={}) {
    compiles++;const data=structuredClone(source);
    data.packages.reverse();data.places.reverse();data.placeEdits=container.placeEdits||{};
    for(const [id,row] of Object.entries(data.placeEdits.overrides||{})){
      Object.assign(data.canonicalPlaceContexts.rows[id],row);Object.assign(data.places.find(p=>p.placeId===id),row);
    }
    return {data,withUserData:compile,requestGate:()=>({allowed:true}),normalizeSettings:()=>({}),normalizeUIPreferences:()=>({}),normalizeTextOverrides:()=>({records:{}})};
  }
  const initial=compile();
  const session=createSession({engine:initial,textResources:resources,store:{read:()=>state}});
  return {source,session,initial,resources,reads,compiles:()=>compiles,delay:p=>{wait=p},setState:v=>{state=v}};
}

test('首次和热读只同步请求正文；同项并发共读一次；最新个人投影和阅读字数同步',async()=>{
  const f=fixture(), p=f.session.engine;
  const index=createPlaceReadingIndex(p.data,{});
  const previous=f.compiles();
  const paired=await Promise.all([f.session.ensureBodies(['p0']),f.session.ensureBodies(['p0'])]);
  assert.deepEqual(paired.sort(),[false,true]);assert.equal(f.reads.p0,1);
  assert.equal(f.compiles(),previous);assert.equal(f.session.engine,p);
  assert.equal(readingData(p.data).packages.get('p0').body,'正文0');assert.equal(index.stats({id:'00001'}).chars,3);
  assert.equal(readingData(p.data).packages.get('p1').body,undefined);
  assert.equal(await f.session.ensureBodies(['p0']),false);
  let release;f.delay(new Promise(resolve=>{release=resolve}));
  const pending=f.session.ensureSummaries(['00001','00002']);
  f.setState({placeEdits:{overrides:{'00001':{summary:'个人新稿'}}}});
  await f.session.refresh(true);const latest=f.session.engine;release();await pending;
  assert.equal(latest.data.canonicalPlaceContexts.rows['00001'].summary,'个人新稿');assert.equal(readingData(latest.data).placesById.get('00001').summary,'个人新稿');
  assert.equal(latest.data.canonicalPlaceContexts.rows['00002'].summary,'上下文1');assert.equal(f.initial.data.canonicalPlaceContexts.rows['00001'].summary,'上下文0');
  assert.equal(readingData(latest.data).packages.get('p0').body,'正文0');
});

test('全部分片沿真实生成入口批量同步正文、日历和简介；空个人简介仍为空，初始独立副本也获同步',async()=>{
  for(const personal of [true,false]){
    const f=fixture(personal), p=f.session.engine, previous=f.compiles();
    await f.session.runtime.handleGeneration('normal',{},true);
    assert.ok(f.resources.isGenerationReady());assert.equal(f.session.engine,p);assert.equal(f.compiles(),previous);
    assert.equal(readingData(p.data).packages.get('p1').body,'正文1');
    assert.equal(p.data.calendarSegments[0].calendarBodies.A,'春天');assert.equal(p.data.calendarSegments[0].daylightRanges[0].body,'日间');
    assert.equal(p.data.canonicalPlaceContexts.rows['00001'].summary,personal?'':'上下文0');
    assert.equal(readingData(p.data).placesById.get('00001').summary,personal?'':'地点0');
    await f.session.runtime.handleGeneration('normal',{},true);assert.deepEqual(f.reads,{all:1,summaries:1});
  }
});

test('共享正文按哈希同步所有在用段，同号改版不串稿；分类数和地点查找不扫描其他分类',()=>{
  const shared=h=>({sharedBodyRef:{hash:h}}),packages=['a','b','c'].map((id,i)=>({id,materialFragmentId:id,...shared(i===2?'new':'one')}));
  const data={packages,places:[{placeId:'00001',sourceObjectId:'old'}],materialLibrary:{fragments:Object.fromEntries(packages.map(p=>[p.id,{...p}])),bindings:{
    a:{entityId:'00001',categoryId:'x'},b:{entityId:'00001',categoryId:'x',enabled:false},c:{entityId:'00002',categoryId:'y'}}}};
  projectLoadedText({},data,{shared:{one:'同一篇'}});
  assert.equal(data.sharedMaterialBodies.one,'同一篇');assert.equal(data.materialLibrary.fragments.a.body,'同一篇');assert.equal(data.materialLibrary.fragments.b.body,'同一篇');
  assert.equal(packages[1].body,'同一篇');assert.equal(packages[2].body,undefined);assert.equal(data.materialLibrary.fragments.c.body,undefined);
  const groups=bindingsByCategory(data);assert.equal(groups.get('x').size,1);assert.equal(groups.get('x').get('00001'),false);assert.equal(groups,bindingsByCategory(data));
  assert.deepEqual(readingPackageIds(data,{id:'00001',packageIds:['c','missing']}),['c']);assert.equal(readingData(data).placesById.get('old').placeId,'00001');
});

test('单篇正文与挂接行的开关和暂停原因与完整词条树相同',async()=>{
  const raw=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  raw.controlGroups.push({controlGroupId:'admin-x',kind:'administrative',layer:'EX',label:'行政区',adminNodeId:'x'},{controlGroupId:'stores',layer:'EX',label:'店铺',mode:'many'});
  raw.packages.push({id:'body-x',placeId:'00001',displayName:'店铺',layer:'EX',parentGroup:'店铺',uiGroupId:'stores',administrativeControlGroupIds:['admin-x'],controlGroupIds:['admin-x','stores']});
  const engine=createBaselineEngine(raw,{materialLibrary:{categories:{parent:{id:'parent',name:'分类',layer:'EX'},child:{id:'child',name:'子分类',parentId:'parent',layer:'EX'}},fragments:{f:{id:'f',categoryId:'child',title:'一篇',body:'片段',regionId:'@any'}}}});
  const data=engine.data,model=buildMaterialsModel(engine),item=readingData(data).packages.get('body-x'),frag=data.materialLibrary.fragments.f;
  const fragPackage=data.packages.find(p=>p.materialFragmentId===frag.id);
  for(const enabled of [true,false]){
    const settings=engine.normalizeSettings({});settings.namedPlaceBodiesEnabled=enabled;settings.masterEnabled=enabled;settings.layers.EX=enabled;
    for(const key of Object.keys(settings.groups))settings.groups[key]=enabled;
    for(const key of [item.id,fragPackage.id])settings.packages[key]=enabled;
    assert.deepEqual(placeBodyState(data,item,settings), materialState(model.packageNodes.get(item.id),settings,model,'body'));
    assert.deepEqual(fragmentBodyState(data.materialLibrary,frag,fragPackage,settings),materialState(model.packageNodes.get(fragPackage.id),settings,model,'body'));
    const category=data.materialLibrary.categories.child;
    assert.deepEqual(categoryBranchState(data.materialLibrary,category,'',settings),materialState(model.nodes.get(materialCategoryNodeId(category.id)),settings,model,'branch'));
  }
});
