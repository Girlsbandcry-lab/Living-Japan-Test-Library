import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {createBoardRuntime} from '../src/board-runtime.js';
import {createCatalog} from '../src/catalog.js';
import {createSession} from '../src/session.js';
import {createUserStore} from '../src/storage.js';
import {buildEnvironmentSubjects} from '../src/environment-material-subjects.js';
import {applyMaterialSelection,buildMaterialsModel,materialState} from '../ui/materials.js';
import {readMaterialDraft,saveEnvironmentDraft} from '../ui/material-editor-data.js';
import {environmentSubjectControlId, materialGroupId, materialOwnFragmentId, materialPackageId} from '../src/material-library.js';

const empty=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
const board=()=>createBoardRuntime(structuredClone(empty),{id:'stage',name:'松林',activationRule:'folder',places:[],materials:[]});
const base=materialOwnFragmentId('inn');
const byId=rows=>Object.fromEntries(rows.map(row=>[row.id,row]));
const run=(engine,text,settings={})=>engine.runEngine([{mes:text,is_user:false}],settings).diagnostics.materialPipeline;
const ids=result=>result.selected.map(row=>row.id);
function scene(layer) {
  const data=board(), category={id:'inn',name:'旅馆',parentId:'root',layer,nodeRole:'place_type',activationKeywords:['独立信号']};
  const place={id:'00001',name:'风铃馆',materialTypeId:'inn',kind:'venue',nameSurfaceVersion:1,canonicalPlace:true,fullNames:['风铃馆'],directNames:['风铃馆']};
  data.canonicalPlaceContexts={rows:byId([place]),adminNodes:{}};
  const piece=(id,extra)=>({id,title:id,categoryId:'inn',regionId:'@any',body:id+'正文',...extra});
  const fragments=byId([piece(base,{ownBody:true}),piece('power',{activationKeywords:['停电了']}),
    piece('night',{activationKeywords:['停电了'],conditions:{startTime:'18:00',endTime:'23:00',weatherTypes:['rain']}})]);
  const bindings={here:{id:'here',entityId:place.id,categoryId:'inn',enabled:true}};
  data.boardMaterials={categories:{root:{id:'root',layer,name:'上级'},inn:category},fragments,places:byId([place]),bindings};
  return data;
}
async function open(data,transport) {
  let saved=null;
  const memory=transport || {read:async()=>structuredClone(saved),write:async value=>{saved=structuredClone(value);}};
  const store=createUserStore({mapId:'stage',transport:memory});
  await store.load();
  const session=createSession({store,engine:createBaselineEngine(data)});
  return {session,store,api:session.runtime,transport:memory};
}

test('地区只看更改排除官方和作者叠加点位，保留真正的本地修订和自建点',async t=>{
  const admin={id:'00005',name:'北区',kind:'ward',regionCode:'13'};
  const index={identityScheme:{navigationRootId:'00002',unassignedId:'00003'},runtimeSource:{kind:'overture'},
    regions:[{code:'13'}],views:[{code:'metro',regionCodes:['13']}],adminNodes:[admin],
    canonicalPlaces:{nameSurfaceVersion:1,parts:[],catalogIndex:{parts:[]},geographicIndex:{parts:[]}}};
  const catalog=createCatalog({baseUrl:'https://fixture.invalid/',useWorker:false,fetcher:async()=>Response.json(index)});
  t.after(()=>catalog.destroy());
  await catalog.loadIndex();
  const at={regionCode:'13',parentId:admin.id,adminNodeId:admin.id,nameSurfaceVersion:1};
  const overlays=[{...at,id:'00120',name:'内置站点'},{...at,id:'@work:writer/story/p0001',name:'作者站点'}];
  catalog.setAuthorPlaces(overlays);
  catalog.setPersonalPlaces({livingJapanSettings:{placeSwitches:{'097TR':false}}});
  assert.deepEqual(catalog.personalIds(),[]);
  const page=()=>catalog.browsePage('00002',{entityIds:catalog.personalIds()});
  assert.equal((await page()).items.length,0);
  catalog.setPersonalPlaces({placeEdits:{created:{ZZZZV:{...at,name:'个人站点'}},overrides:{'00120':{name:'个人修订'},'00121':{name:'本地别名'}}}});
  assert.deepEqual(new Set(catalog.personalIds()),new Set(['ZZZZV','00120','00121']));
  catalog.setPersonalPlaces({});
  assert.deepEqual(catalog.personalIds(),[]);
  assert.equal((await page()).items.length,0);
  for (const {id,name} of overlays) assert.equal(catalog.get(id).name,name);
});

test('同一场所的 IN 与 EX 切片分别遵守本通道优先与排除标签',()=>{
  const data=scene('IN'),lib=data.boardMaterials;
  lib.categories.park={id:'park',name:'公园',layer:'EX'};
  lib.fragments.outage={id:'outage',title:'室外',categoryId:'park',regionId:'@any',body:'室外正文',activationKeywords:['停电了']};
  lib.bindings.park={id:'park',entityId:'00001',categoryId:'park',enabled:true};
  const engine=createBaselineEngine(data);
  const settings={channelTags:{IN:{priority:['inside'],excluded:['skip']},EX:{priority:['outside'],excluded:[]}}};
  const hits=text=>ids(run(engine,text,settings)).filter(id=>id==='power'||id==='outage');
  assert.deepEqual(hits('<inside>风铃馆停电了</inside><outside>风铃馆</outside>'),['power']);
  assert.deepEqual(hits('<inside>风铃馆</inside><outside>风铃馆停电了</outside>'),['outage']);
  assert.deepEqual(hits('<inside>风铃馆<skip>停电了</skip></inside><outside>风铃馆</outside>'),[]);
});

for (const layer of ['IN','EX']) {
  test(layer+' 场内词先认场所，再按本次停留匹配词语和时刻天气，不进入全局关键词',()=>{
    const engine=createBaselineEngine(scene(layer));
    const matches=(text,settings)=>ids(run(engine,text,settings));
    assert.deepEqual(run(engine,'停电了').keywordMatches,[]);
    assert.deepEqual(matches('停电了'),[]);
    assert.deepEqual(matches('独立信号停电了'),[base]);
    assert.deepEqual(matches('风铃馆，19:20，下雨'),[base]);
    assert.deepEqual(matches('风铃馆停电了'),[base,'power']);
    assert.deepEqual(matches('风铃馆停电了，19:20，晴朗'),[base,'power']);
    assert.deepEqual(matches('风铃馆停电了，13:20，下雨'),[base,'power']);
    const text='风铃馆停电了，19:20，下雨';
    assert.deepEqual(matches(text),[base,'power','night']);
    assert.deepEqual(matches(text,{packages:{[materialPackageId(base)]:false}}),['power','night']);
    assert.deepEqual(matches(text,{packages:{[materialPackageId('power')]:false}}),[base,'night']);
    for (const id of ['inn','root']) {
      const settings={groups:{[materialGroupId(id)]:false}};
      assert.deepEqual(matches(text,settings),[]);
      assert.deepEqual(matches('独立信号',settings),[]);
    }
  });
}

for (const layer of ['TN','EV']) {
  test(layer+' 同夹多主体和同名异地的总开关及独立词互不串用，关基底不牵连切片',()=>{
    const category={id:'fol',name:'节令',layer,wakeMode:'keyword_or_bound'};
    const part=(id,name,regionId,kw,environmentRole)=>({id,title:id,subjectName:name,categoryId:'fol',regionId,body:id+'正文',activationKeywords:[kw],environmentRole});
    const rows=[part('a','集市','@any','江畔集市','base'),part('b','集市','@any','江畔集市','slice'),
      part('c','巡游','@any','江畔巡游','slice'),part('d','集市','port','港区集市','slice')];
    const engine=createBaselineEngine(board(),{materialLibrary:{categories:{fol:category},regions:{port:{name:'港区'}},fragments:byId(rows)}});
    assert.equal(buildEnvironmentSubjects(engine.data).length,3);
    const off={groups:{[environmentSubjectControlId(category,rows[0])]:false}};
    assert.deepEqual(ids(run(engine,'江畔集市')) ,['a','b']);
    assert.deepEqual(ids(run(engine,'江畔集市',{packages:{[materialPackageId('a')]:false}})),['b']);
    assert.deepEqual(ids(run(engine,'江畔集市',off)),[]);
    assert.deepEqual(ids(run(engine,'港区集市',off)),['d']);
    assert.deepEqual(ids(run(engine,'江畔巡游',off)),['c']);
    assert.deepEqual(ids(run(engine,'江畔巡游',{groups:{[materialGroupId('fol')]:false}})),[]);
  });
}

test('天光与昼夜大类停用覆盖全板块的多地区基底和切片，重开保留各地原选择',async()=>{
  const data=board(),root='tn.light',leaf='tn.light.slot-18-21';
  const regions=byId([{id:'north',name:'北部'},{id:'south',name:'南部'},{id:'east',name:'东部'}]);
  const categories=byId([{id:root,layer:'TN',name:'天光与昼夜'},
    {id:leaf,parentId:root,layer:'TN',name:'傍晚',wakeMode:'auto_regional'},
    {id:'tn.weather',layer:'TN',name:'天气'},
    {id:'tn.weather.clear',parentId:'tn.weather',layer:'TN',name:'晴天',wakeMode:'auto_regional'}]);
  const places=byId(Object.keys(regions).map((climateRegionId,i)=>{
    const name=regions[climateRegionId].name+'车站';
    return {id:'0000'+(i+1),name,kind:'venue',nameSurfaceVersion:1,canonicalPlace:true,climateRegionId,
      fullNames:[name],directNames:[name]};
  }));
  const fragments=byId(Object.keys(regions).flatMap(regionId=>['base','slice'].map(environmentRole=>({
    id:regionId+'-'+environmentRole,title:'傍晚',categoryId:leaf,regionId,environmentRole,body:regionId+environmentRole,
    ...(environmentRole==='slice'&&{conditions:{startTime:'18:00',endTime:'21:00'}}),
  }))));
  fragments.weather={id:'weather',title:'晴天',categoryId:'tn.weather.clear',regionId:'@any',body:'天气正文'};
  data.boardMaterials={categories,regions,fragments,places};
  data.canonicalPlaceContexts={rows:places,adminNodes:{}};
  const {api,session,transport}=await open(data);
  const model=buildMaterialsModel(session.engine),nodes=[...model.nodes.values()];
  const light=nodes.find(n=>n.categoryId===root && !n.regionId);
  const region=id=>nodes.find(n=>n.categoryId===root && n.regionId===id);
  const subject=id=>nodes.find(n=>n.categoryId===leaf && n.regionId===id && n.environmentSubject);
  assert.deepEqual(light.control,{kind:'group',id:materialGroupId(root)});
  const toggle=async (node,value)=>api.saveSettings(applyMaterialSelection(await api.readSettings(),[node],value),[node.control]);
  const result=async (id,context={api,session})=>ids(run(context.session.engine,regions[id].name+'车站，19:20 晴天',await context.api.readSettings())).sort();
  for(const id of Object.keys(regions))assert.deepEqual(await result(id),[id+'-base',id+'-slice','weather'].sort());
  await toggle(light,false);
  for(const id of Object.keys(regions))assert.deepEqual(await result(id),['weather']);
  await toggle(light,true);
  await toggle(subject('north'),false);
  await toggle(region('east'),false);
  assert.deepEqual(await result('north'),['weather']);
  assert.deepEqual(await result('east'),['weather']);
  assert.deepEqual(await result('south'),['south-base','south-slice','weather']);
  await toggle(light,false);
  const stopped=await api.readSettings();
  for(const id of Object.keys(regions)){
    assert.equal(materialState(subject(id),stopped,model).effective,false);
    assert.deepEqual(await result(id),['weather']);
  }
  assert.equal(materialState(subject('south'),stopped,model).own,true);
  await toggle(light,true);
  const reloaded=await open(data,transport);
  assert.deepEqual(await result('north',reloaded),['weather']);
  assert.deepEqual(await result('east',reloaded),['weather']);
  assert.deepEqual(await result('south',reloaded),['south-base','south-slice','weather']);
});

test('按需选挂只覆盖设施的默认关闭，手动停用、主体关闭和上级关闭均不可越过',async()=>{
  const data=scene('IN'), library=data.boardMaterials;
  Object.assign(library.fragments.power,{scopeNote:'仅限特定设施',defaultEnabled:false});
  library.bindings.special={id:'special',entityId:'00001',categoryId:'power',enabled:true};
  const {session,api}=await open(data);
  const pid=materialPackageId('power');
  const matches=async()=>ids(run(session.engine,'风铃馆停电了',await api.readSettings()));
  const toggle=async (kind,id,value)=>{
    const settings=await api.readSettings();
    settings[kind==='group'?'groups':'packages'][id]=value;
    await api.saveSettings(settings,[{kind,id}]);
  };
  assert.deepEqual(await matches(),[base,'power']);
  await toggle('group',materialGroupId('inn'),false);assert.deepEqual(await matches(),[]);
  await toggle('group',materialGroupId('inn'),true);
  await toggle('group',materialGroupId('root'),false);assert.deepEqual(await matches(),[]);
  await toggle('group',materialGroupId('root'),true);
  await toggle('package',pid,true);await toggle('package',pid,false);
  assert.deepEqual(await matches(),[base]);
  await toggle('package',pid,true);assert.deepEqual(await matches(),[base,'power']);
});

test('空间归纳签、切片关键词、日照与调序重开仍在，单段恢复不动其余改稿，整项恢复原顺序',async()=>{
  const data=scene('IN');
  data.boardMaterials.categories.inn.defaultExpansionTag='旅店';
  const {api,transport}=await open(data);
  const initial=await api.readSpatialSubject('inn');
  assert.equal(initial.effectiveExpansionTag,'旅店');assert.equal(initial.expansionTag,'');
  const calendar={timeWindows:[{from:'sunrise',to:'sunset'}]};
  const first={...initial.slices[0],body:'断电改稿',activationKeywords:['停电','停电','跳闸'],calendar};
  await api.saveSpatialSubject({...initial,body:'改稿',headingMode:'formal',displayTitle:'客房',slices:[first,initial.slices[1]]},initial);
  await api.reorderMaterialSlices('inn',['night','power']);
  const reopened=await open(data,transport),current=await reopened.api.readSpatialSubject('inn');
  assert.deepEqual(current.slices.map(s=>s.id),['night','power']);
  assert.deepEqual(current.slices[1].activationKeywords,['停电','跳闸']);
  assert.deepEqual(current.slices[1].calendar,calendar);
  assert.equal(current.slices[1].body,'断电改稿');
  assert.equal(reopened.session.engine.data.packages.find(p=>p.materialFragmentId==='power').promptHeading.title,'客房');
  await reopened.api.removeTextOverride(materialPackageId(base),null);
  const partial=await reopened.api.readSpatialSubject('inn');
  assert.equal(partial.body,initial.body);assert.equal(partial.slices[1].body,'断电改稿');
  await reopened.api.saveSpatialSubject({...partial,slices:[{...partial.slices[1],clearCalendar:true}]},partial);
  assert.equal((await reopened.api.readSpatialSubject('inn')).slices[0].calendar,undefined);
  await reopened.api.restoreMaterialSubject({categoryId:'inn'});
  assert.deepEqual(await reopened.api.readSpatialSubject('inn'),initial);
});

test('天气原稿改名、排序与删除只覆盖本地，整项恢复时不动同夹另一篇',async()=>{
  const data=board();
  const category={id:'sky',layer:'TN',name:'天象'};
  const part=(id,subjectName)=>({id,title:id,categoryId:'sky',subjectName,regionId:'@any',environmentRole:'slice',body:id+'正文'});
  data.boardMaterials={categories:{sky:category},fragments:byId([part('one','紫云'),part('two','紫云'),part('three','紫云'),part('four','星空')])};
  const {api,session}=await open(data);
  await api.saveEnvironmentEdit({layer:'TN',category:{id:'sky'},fragments:[{id:'two',categoryId:'sky',title:'夏季'}],
    orderedSliceIds:['two','one'],removedSliceIds:['three'],bodies:[['one','个人版本'],['four','另外一篇']]});
  const slices=()=>buildEnvironmentSubjects(session.engine.data).find(s=>s.name==='紫云').slices.map(s=>s.title);
  assert.deepEqual(slices(),['夏季','one']);
  await api.restoreMaterialSubject({categoryId:'sky',fragmentIds:['two','one'],regionId:'@any'});
  assert.deepEqual(slices(),['one','two','three']);
  const records=(await api.readTextOverrides()).records;
  assert.equal(records['P/'+materialPackageId('one')],undefined);
  assert.equal(records['P/'+materialPackageId('four')].body,'另外一篇');
});

async function environmentEditor(data,transport) {
  const {store,api,session,transport:saved}=await open(data,transport);
  const ui={bridge:{store,session},get engine(){return session.engine;}};
  const model=()=>buildMaterialsModel(session.engine);
  const subject=name=>[...model().nodes.values()].find(n=>n.environmentSubject && n.name===name);
  return {ui,store,api,model,subject,saved};
}

for (const layer of ['TN','EV']) {
  test(layer+' 仅切片原稿删至空白，原名、改名、换区后可恢复且不动同夹另一篇',async()=>{
    for (const change of [{},{name:'新名'},{regionId:'south'}]) {
      const data=board(),category={id:'sky',layer,name:'原始分类'};
      const piece=(id,subjectName)=>({id,categoryId:'sky',title:id,subjectName,regionId:'north',environmentRole:'slice',body:id+'正文'});
      data.boardMaterials={categories:{sky:category},regions:byId([{id:'north',name:'北部'},{id:'south',name:'南部'}]),
        fragments:byId([piece('one','甲'),piece('two','甲'),piece('three','乙'),piece('four','乙')])};
      const first=await environmentEditor(data);
      await first.api.saveEnvironmentEdit({layer,category:{id:'sky'},removedSliceIds:['three'],bodies:[['four','乙的改稿']]});
      const draft=await readMaterialDraft(first.ui,first.subject('甲'),false,false);
      const pid=await saveEnvironmentDraft(first.ui,draft,{...draft.subject,...change,slices:[]});
      const ready=await environmentEditor(data,first.saved);
      const node=ready.subject(change.name || '甲'),model=ready.model();
      assert.ok(model.termNodes.has(node.id));
      assert.equal(model.packageNodes.get(pid).parentId,node.id);
      assert.equal(node.environmentSubject.slices.length,0);
      const base=node.environmentSubject.base;
      assert.ok(['one','two'].includes(base.subjectSourceId));
      await ready.api.restoreMaterialSubject({categoryId:node.categoryId,regionId:node.regionId,fragmentIds:[base.id]});
      assert.deepEqual(ready.subject('甲')?.environmentSubject.slices.map(row=>row.fragment.id),['one','two']);
      assert.equal(ready.subject('甲').regionId,'north');
      assert.deepEqual(ready.store.read().materialLibrary.categories.sky.hiddenSliceIds,['three']);
      assert.equal(ready.store.read().materialLibrary.fragments[base.id],undefined);
      const other=await readMaterialDraft(ready.ui,ready.subject('乙'),false,false);
      assert.deepEqual(other.subject.slices.map(row=>row.body),['乙的改稿']);
    }
  });
  test(layer+' 自建空主体可保存，重新打开仍能补写正文',async()=>{
    const data=board(),initial=await environmentEditor(data);
    const fresh=await readMaterialDraft(initial.ui,initial.model().nodes.get('layer:'+layer),true,true);
    await saveEnvironmentDraft(initial.ui,fresh,{...fresh.subject,kind:'leaf',name:'空白新稿'});
    const ready=await environmentEditor(data,initial.saved);
    const node=ready.subject('空白新稿');
    assert.ok(ready.model().termNodes.has(node.id));
    assert.equal(node.environmentSubject.base.subjectSourceId,undefined);
    const draft=await readMaterialDraft(ready.ui,node,false,true);
    assert.equal(draft.subject.body,'');
    await saveEnvironmentDraft(ready.ui,draft,{...draft.subject,body:'补写的基底'});
    const updated=await readMaterialDraft(ready.ui,ready.subject('空白新稿'),false,true);
    assert.equal(updated.subject.body,'补写的基底');
  });
}
