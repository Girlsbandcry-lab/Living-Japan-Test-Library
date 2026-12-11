import test from 'node:test';

import assert from 'node:assert/strict';

import {readFile as r11MapRead} from 'node:fs/promises';
import {playerAdultVisibility} from '../src/player-adult-visibility.js';
import {pointTypeIndex} from '../src/metro-point-categories.js';
import {runInNewContext as r11MapRun} from 'node:vm';
import {test as r11MapTest} from 'node:test';
import r11MapAssert from 'node:assert/strict';

const r11MapFiles=await Promise.all(['ui/map.js','src/national-map.js','ui/controller.js'].map(f=>r11MapRead(new URL('../'+f,import.meta.url),'utf8')));
function r11MapFn(source,name){
  const label=new RegExp('^  (?:async )?function '+name+'\\(','m'),start=source.search(label);
  r11MapAssert.ok(start>=0,name);
  return source.slice(start,source.indexOf('\n  }',start)+4);
}
function r11MapFixture(local={query:'',regionCode:'metro',searchCategoryId:'',history:[],stash:[]}) {
  const calls=[],map={markers:[]},rec={hidden:true},noop=()=>{};
  Object.assign(map,{setSearchResults:r=>{map.markers=r;calls.push('setResults')},hasSearchResults:()=>!!map.markers.length,
    setTheme:noop,setHiddenPlaces:noop,setPositionPick:noop,setPointVisibility:noop,syncSelection:noop,setHoveredSearchEntity:noop,
    getView:()=>({regionCode:'metro'}),getSearchBounds:()=>[0,0,10,10],suspendLayout:noop,activateLayout:noop});
  const source=r11MapFiles[0],names=['invalidateSearch','ensureSearchCleared','clearSearch','matchesSearch','reconcileSearch','search','setQuery','renderSearch','render','suspendLayout','activateLayout','choose','click'];
  const sandbox={dismissIntro:noop,readResize:null,playerAdultVisibility,pointTypeIndex,calls,local,map,recenterButton:rec,clearTimeout,setTimeout,searchScope:'map-search-test',renderControls:noop,renderSelection:noop,
    applyFullMap:noop,ensureMap:async()=>map,refreshRoute:noop,syncPlaceMarks:noop,syncDesktopPanel:noop,current:()=>null,
    remember:e=>e,run:x=>x(),focusIntent:()=>1,focusCurrent:()=>true,resolve:async id=>({id}),locate:noop,
    board:true,desktop:false,splitter:null,searchRegionSummary:()=>'',createSearchResultItem:e=>e,
    $:()=>null,$$:()=>[],surface:{querySelector:()=>null},document:{body:{dataset:{theme:'day'},classList:{remove:noop}}},
    ui:{engine:{data:{}},reader:{close:async()=>true},selectEntity:e=>calls.push('selected-'+e.id),notify:message=>{throw Error(message)}},
    bridge:{store:{read:()=>({})}},catalog:{get:()=>null,resolve:async id=>({id}),cancelSearch:scope=>calls.push('cancel-'+scope),
      startMapSearch:async(query,data)=>{calls.push({query,region:data.regionCode,category:data.categoryId,scope:data.requestScope});return null}},
    state:{mapView:null},favorites:()=>[{entityId:'tower'}],entities:new Map(),
  };
  r11MapRun(`let visibility=playerAdultVisibility(ui),timer=null,searchEpoch=0,searchPageRequest=0,searchState={},renderedQuery='',layoutActive=true,mapReady=false,
    regionRequest=0,regionLoading=null,dead=false,focusRequest=0,composingInput=null;
    `+names.map(n=>r11MapFn(source,n)).join('\n')+`
    globalThis.fns={setQuery,render,renderSearch,suspendLayout,activateLayout,reconcileSearch,search,click,
      dirty(){searchState={query:'旧',result:{items:[]},counts:{}};map.markers=[1];recenterButton.hidden=false},
      idle(){searchState={query:'',result:null,counts:{}};map.markers=[];recenterButton.hidden=true},
      inactive(){layoutActive=false}, getQuery(){return searchState.query}};`,sandbox);
  return {f:sandbox.fns,env:sandbox,calls,local,map,rec};
}
r11MapTest('同一份空搜索控制在绘制、输入、挂起或恢复时都移除本地编号和重排按钮；干净帧不重复取消',async()=>{
  for(const kind of ['setQuery','renderSearch','render','suspendLayout','activateLayout']){
    const {f,calls,map,rec}=r11MapFixture();f.dirty();if(kind==='activateLayout')f.inactive();
    await f[kind]('');r11MapAssert.equal(map.markers.length,0,kind);r11MapAssert.equal(rec.hidden,true,kind);r11MapAssert.equal(f.getQuery(),'');
    const count=calls.length;await f.setQuery('');r11MapAssert.equal(calls.length,count,'已干净的重复清空');
  }
  const shared={query:'咖啡',regionCode:'metro',searchCategoryId:'shops',history:[],stash:[]};
  const first=r11MapFixture(shared),second=r11MapFixture(shared);first.f.dirty();second.f.dirty();
  await first.f.suspendLayout();await second.f.setQuery('');r11MapAssert.equal(first.map.markers.length,1);
  await first.f.activateLayout();r11MapAssert.equal(first.map.markers.length,0);r11MapAssert.equal(first.rec.hidden,true);
});
r11MapTest('同词换地区或换分类均重开正确搜索；挂起期间改变分类，旧的待准备请求不会启动',async()=>{
  const f=r11MapFixture();f.f.idle();Object.assign(f.local,{query:'便利店',searchCategoryId:'convenience'});
  await f.f.reconcileSearch();await f.f.reconcileSearch();f.local.searchCategoryId='shop';
  await f.f.reconcileSearch();f.local.regionCode='13';await f.f.reconcileSearch();
  r11MapAssert.deepEqual(f.calls.filter(c=>typeof c==='object'),[
    {query:'便利店',region:'metro',category:'convenience',scope:'map-search-test'},
    {query:'便利店',region:'metro',category:'shop',scope:'map-search-test'},
    {query:'便利店',region:'13',category:'shop',scope:'map-search-test'}]);
  let ready;f.env.ensureMap=()=>new Promise(r=>{ready=r});const pending=f.f.search();await Promise.resolve();await Promise.resolve();
  f.local.searchCategoryId='food';ready();await pending;r11MapAssert.equal(f.calls.filter(c=>typeof c==='object').length,3);
});
r11MapTest('用地图命令选择常用或历史会退出，选择同一搜索结果保留搜索', async()=>{
  for(const cmd of ['favorite','history','search-choose']){
    const {f,local,map}=r11MapFixture();local.query='便利店';f.dirty();
    const node={dataset:{ljMap:cmd,mapFavorite:'0',mapEntity:cmd==='favorite'?undefined:'tower'}};
    await f.click({closest:s=>s==='[data-lj-map]'?node:null});
    r11MapAssert.equal(local.query,cmd==='search-choose'?'便利店':'');
    r11MapAssert.equal(map.markers.length,cmd==='search-choose'?1:0);
  }
  const start=r11MapFiles[0].indexOf('        onSelect(entity, origin) {');
  const callback=r11MapFiles[0].slice(start,r11MapFiles[0].indexOf('\n        },',start)+10);
  for(const numbered of [false,true]){
    const {f,env,local,map}=r11MapFixture();local.query='便利店';f.dirty();
    let selected;env.run=fn=>{selected=fn();};
    const onSelect=r11MapRun('({'+callback+'}).onSelect',env);
    onSelect({id:'tower'},numbered?{searchResult:true}:undefined);await selected;
    r11MapAssert.equal(local.query,'便利店');r11MapAssert.equal(map.markers.length,1);
    r11MapAssert.equal(!!local.normalSearchSuspended,!numbered);
  }
  r11MapAssert.match(r11MapFiles[2],/if\(options\.showMap\)\{[\s\S]{1,140}modules\.map\?\.clearSearch\(\)/);
});
r11MapTest('国家地图空队列反复清空不重绘；指针按住时的待挂结果、悬停和展开同时清除',()=>{
  const s=r11MapFiles[1],calls=[],env={calls};
  r11MapRun(`let searchResults=[],pendingSearchResults=null,searchHits=[],hoveredSearchId=null,expandedSearch=null,
    touches=new Set([1]),overviewPage='',previousCore=null,pickState=null;const canvas={dataset:{}};
    const searchPoints=rows=>rows,schedule=()=>calls.push('paint');`+
    r11MapFn(s,'hasSearchResults')+'\n'+r11MapFn(s,'setSearchResults')+`
    globalThis.f={hasSearchResults,setSearchResults,stale(){hoveredSearchId='a';expandedSearch={};searchHits=[1];},
                 clean(){return !hoveredSearchId&&!expandedSearch&&!searchHits.length&&!pendingSearchResults&&!searchResults.length}};`,env);
  r11MapAssert.deepEqual({...env.f.setSearchResults([])},{total:0,located:0});r11MapAssert.equal(calls.length,0);
  env.f.setSearchResults([{id:'a'}]);r11MapAssert.ok(env.f.hasSearchResults());env.f.stale();
  env.f.setSearchResults([]);r11MapAssert.ok(env.f.clean());r11MapAssert.equal(calls.length,1);
  env.f.setSearchResults([]);r11MapAssert.equal(calls.length,1);
});

import {readFile as r11EngineRead} from 'node:fs/promises';
import {test as r11EngineTest} from 'node:test';
import r11EngineAssert from 'node:assert/strict';
import {createBaselineEngine as r11Engine} from '../src/baseline.js';
import {createSharedMaterials as r11Shared} from '../src/shared-materials.js';

const r11EngineJson=async p=>JSON.parse(await r11EngineRead(new URL('../'+p,import.meta.url),'utf8'));
const r11Runtime=await r11EngineJson('data/empty-runtime.json');
r11EngineTest('真实引擎从实际段落与行政树取证，具名闸、上级、单点及专属暂停均保存当轮依据',()=>{
  const owner='10005',pref='10001',ward='10002',upper='LJ_ADMIN_PLACE_'+pref,lower='LJ_ADMIN_PLACE_'+ward;
  const e=r11Engine({...r11Runtime,canonicalPlaceContexts:{rows:{[owner]:{id:owner,name:'木窗咖啡店',summary:'木窗里摆着一张旧桌子。',kind:'poi',adminPath:[pref,ward],adminNodeId:ward,related:[]}},
    adminNodes:{[pref]:{id:pref,name:'东京都',kind:'prefecture'},[ward]:{id:ward,name:'千代田区',kind:'special_ward',parentId:pref}},aliases:{}}});
  const raw=[{is_user:true,mes:'2026年11月30日14:00，在木窗咖啡店。'}],opts={directPlaceIds:[owner]};
  const run=(settings={},extra={})=>e.runEngine(raw,settings,{...opts,...extra});
  const open=run();
  r11EngineAssert.ok(open.prompt.includes('木窗里摆着一张旧桌子。'));
  r11EngineAssert.deepEqual(open.diagnostics.emittedPlaces.map(r=>[r.placeId,r.displayName,r.hasIntroduction]),[[owner,'木窗咖啡店',true]]);
  for(const [settings,reason] of [[{namedPlaceBodiesEnabled:false},'named_places_off'],[{groups:{[upper]:false,[lower]:false}},'control_group_off:'+upper],
    [{groups:{[lower]:false}},'control_group_off:'+lower]]){
    const out=run(settings),rows=out.diagnostics.blockedPlaces;r11EngineAssert.equal(rows.length,1);r11EngineAssert.equal(rows[0].blocker,reason);
    r11EngineAssert.deepEqual(rows[0].controlGroupIds,[upper,lower]);r11EngineAssert.deepEqual(rows[0].adminNames,['东京都','千代田区']);
    r11EngineAssert.deepEqual(out.diagnostics.emittedPlaces,[]);r11EngineAssert.ok(!out.prompt.includes('木窗里摆着一张旧桌子。'));
    for(const [key,value] of Object.entries(settings))r11EngineAssert.deepEqual(out.diagnostics.switchSnapshot[key],value);
  }
  const ownPaused=run({placeSwitches:{[owner]:false}},{placeExclusiveEntries:{[owner]:[{id:'roof',title:'屋檐',body:'独立开启的专属屋檐。',enabled:true}]}});
  r11EngineAssert.ok(ownPaused.prompt.includes('木窗里摆着一张旧桌子。'));
  r11EngineAssert.ok(ownPaused.prompt.includes('独立开启的专属屋檐。'));
  r11EngineAssert.deepEqual(ownPaused.diagnostics.blockedPlaces,[]);
  r11EngineAssert.deepEqual(ownPaused.diagnostics.switchSnapshot.placeSwitches,{[owner]:false});
  const off=run({masterEnabled:false});r11EngineAssert.equal(off.prompt,'');r11EngineAssert.equal(off.diagnostics.switchSnapshot.masterEnabled,false);
  const exclusive=run({},{placeExclusiveEntries:{[owner]:[{id:'rain',placeId:owner,title:'雨檐',body:'雨水从屋檐滴下。',enabled:false}]}});
  const row=exclusive.diagnostics.placeExclusiveEntries.evaluated.find(r=>r.id==='rain');
  r11EngineAssert.ok(row.attached&&row.conditionsMatched&&!row.matched);r11EngineAssert.equal(row.blocker,'exclusive_off');r11EngineAssert.deepEqual(row.controlGroupIds,[upper,lower]);
  r11EngineAssert.ok(!exclusive.prompt.includes('雨水从屋檐滴下。'));
});

r11EngineTest('官方节庆库关闭异季单篇后，保留其未到日期的客观证据；元旦、真实通道及提示词各自正确',async()=>{
  const store=r11Shared({mapId:'japan',bundledRelease:await r11EngineJson('data/materials/japan-ev-SDQ20261126.4.json'),
    transportFor:()=>({read:async()=>null})});
  await store.load();
  const base={...r11Runtime,sharedMaterials:store.registration(),usesOfficialJapanEvents:true};
  const raw=[{is_user:false,mes:'2026年1月1日 12:00 晴朗'}],starter=r11Engine(base);
  await store.ensureBodies(starter.runEngine(raw,{}, {planBodies:true}).packageIds,base);
  const engine=r11Engine(base),run=(s={})=>engine.runEngine(raw,s,{}),normal=run();
  const ev=normal.diagnostics.materialPipeline.evaluated;
  const chosen=normal.diagnostics.materialPipeline.selected.find(r=>r.calendar);
  const summer=ev.find(r=>r.calendar&&!r.attached&&!r.keyword&&!r.conditionsMatched&&engine.data.materialLibrary.fragments[r.id]?.calendar?.start?.month===7);
  r11EngineAssert.ok(chosen&&summer);
  const gated=run({packages:{[summer.packageId]:false}}),cold=gated.diagnostics.materialPipeline.evaluated.find(r=>r.id===summer.id&&r.calendar);
  r11EngineAssert.equal(cold.blocker,'package_off');r11EngineAssert.equal(cold.conditionsMatched,false);r11EngineAssert.equal(cold.attached,false);r11EngineAssert.equal(cold.keyword,false);
  r11EngineAssert.deepEqual(gated.diagnostics.switchSnapshot.packages[summer.packageId],false);
  r11EngineAssert.equal(gated.prompt,normal.prompt);r11EngineAssert.deepEqual(gated.packageIds,normal.packageIds);
  const disabled=run({layers:{EV:false}}),hit=disabled.diagnostics.materialPipeline.evaluated.find(r=>r.id===chosen.id&&r.calendar&&r.conditionsMatched);
  const actual=engine.data.packages.find(p=>p.id===chosen.packageId);r11EngineAssert.equal(hit.blocker,'layer_off');r11EngineAssert.equal(hit.layer,'EV');
  r11EngineAssert.deepEqual(hit.controlGroupIds,actual.controlGroupIds);r11EngineAssert.ok(hit.controlGroupIds.length>=2);
  r11EngineAssert.equal(disabled.diagnostics.switchSnapshot.layers.EV,false);r11EngineAssert.ok(!disabled.packageIds.includes(chosen.packageId));
});

import { diagnosticEntries as r11Entries } from '../ui/diagnostic-entries.js';

test('日历速算、日历全文和日常真实引擎为只带介绍的焦点保存同一份地点输出',()=>{
  const id='10035', row={id,name:'木窗街角',kind:'poi',summary:'南侧有一条石阶。',related:[]};
  const e=r11Engine({...r11Runtime,canonicalPlaceContexts:{rows:{[id]:row},aliases:{},adminNodes:{}}});
  const run=options=>e.runEngine([{is_user:false,mes:'2021年11月20日 17:00 木窗街角'}],e.normalizeSettings({}),{directPlaceIds:[id],...options});
  const actual=run({}),full=run({calendarSandbox:true}),plan=run({calendarSandbox:true,planBodies:true,calendarPlan:true});
  assert.match(actual.prompt,/南侧有一条石阶/);assert.equal(full.prompt,actual.prompt);
  assert.equal(actual.diagnostics.emittedPlaces[0].placeId,id);
  assert.deepEqual(plan.diagnostics.emittedPlaces,actual.diagnostics.emittedPlaces);
  assert.deepEqual(plan.diagnostics.livingAreaExpansion.outputContexts,full.diagnostics.livingAreaExpansion.outputContexts);
  assert.deepEqual(plan.diagnostics.injectedPackages,full.diagnostics.injectedPackages);
});

test('焦点、上级、各词条与筛空原因按最终提示记录入列，三种记录共用同一批行',()=>{
  const pkgId='LJ_FRAGMENT_roof';
  const data={packages:[{id:'body',displayName:'旧名正文',placeId:'A',layer:'IN'},{id:pkgId,displayName:'屋顶灯饰',materialFragmentId:'roof',layer:'EX'}]};
  const context={id:'A',name:'木窗书店',isFocus:true,hasBody:true,hasIntroduction:false,lists:[{label:'下辖地点',count:2},{label:'附近场所',count:3}]};
  const selected={id:'roof',packageId:pkgId,entityId:'A',attached:true,typeReference:true,bindingIds:['own:roof'],conditionsMatched:true,universal:false};
  const d={injectedPackages:[{id:'body',placeId:'A'},{id:'obsolete'},{id:pkgId}],emittedPlaces:[{placeId:'A',displayName:context.name,hasBody:true}],
    materialPipeline:{selected:[selected],evaluated:[selected]},livingAreaExpansion:{placedMaterials:[{packageId:pkgId,entityId:'A'}],
      outputContexts:[context,{id:'P',name:'旧书街',role:'所属片区',hasIntroduction:true,lists:[{label:'附近片区与场所',count:4}]}],
      sections:[{sourceId:'A',ownerId:'P',ownerName:'旧书街',layer:'p1',enabled:true,filteredByIntroducedOnly:3,hiddenReason:'all_filtered',outputIds:[]},
        {sourceId:'A',ownerId:'A',ownerName:'木窗书店',layer:'in',enabled:false,hiddenReason:'disabled',outputIds:[]}]}};
  for(const kind of ['actual','preview','calendar']){
    const rows=r11Entries({kind,packageIds:['body',pkgId],diagnostics:d},{data});
    assert.equal(rows.filter(r=>r.status==='injected').length,3);
    assert.deepEqual(rows.slice(0,2).map(r=>r.name),['木窗书店','旧书街']);
    assert.ok(!rows.find(r=>r.id==='obsolete'));
    assert.equal(rows.find(r=>r.placeId==='A'&&r.kind==='place').name,'木窗书店');
    assert.match(rows.find(r=>r.name==='木窗书店').reason,/地点正文.*下辖 2 处.*附近 3 处/);
    assert.match(rows.find(r=>r.name==='旧书街').reason,/本层介绍.*附近片区与场所 4 处/);
    assert.match(rows.find(r=>r.id===pkgId).source,/限定词条.*同类参考.*地点挂接/);
    assert.match(rows.find(r=>r.status==='unmet').reason,/筛除 3 处.*0 处.*收起/);
    assert.equal(rows.find(r=>r.status==='unmet').statusLabel,'筛选后收起');
    assert.match(rows.find(r=>r.status==='closed').reason,/开关已关闭/);
  }
});

test('行政区先挡住焦点时只显示实际总闸，这个焦点的五个未进入名录不重复报错',()=>{
  const id='A',group='LJ_ADMIN_PLACE_W';
  const sections=['in','out','p1','p2','outer'].map(layer=>({sourceId:id,ownerId:id,ownerName:'木窗街角',layer,enabled:false,hiddenReason:'blocked',blockers:{['control_group_off:'+group]:1},outputIds:[]}));
  const record={packageIds:[],diagnostics:{blockedPlaces:[{placeId:id,displayName:'木窗街角',adminPath:['W'],adminNames:['中央区'],controlGroupIds:[group],blocker:'control_group_off:'+group}],
    livingAreaExpansion:{sections},switchSnapshot:{groups:{[group]:false}}}};
  const rows=r11Entries(record);
  assert.deepEqual(rows.map(row=>row.name),['中央区（全组）']);
  assert.match(rows[0].reason,/木窗街角/);
});

test('无关库存不进任何筛选；直接挂接、词命中、已识别同组替换保留', () => {
  const skipped = Array.from({length:987}, (_, i) => ({
    id:'july'+i,packageId:'july'+i,calendar:true,allowed:i%2===0,blocker:i%2===0?null:'package_off',conditionsMatched:false,reason:'time_or_weather_mismatch'
  }));
  const active = [
    {id:'rain',packageId:'rain',entityId:'cafe',attached:true,reason:'time_or_weather_mismatch',conditionReason:'weather_mismatch',conditions:{weatherTypes:['rain']}},
    {id:'named',packageId:'named',keyword:true,trigger:'祭礼',source:{source:'current_user'},reason:'region_mismatch'},
    {id:'preferred',packageId:'preferred',conditionsMatched:true,regional:true,reason:'alternate_version'}
  ];
  const [rain,named,alternate]=r11Entries({kind:'preview',diagnostics:{previewInput:'draft',
    materialPipeline:{contexts:[{entityId:'cafe',name:'木窗咖啡店'}],evaluated:[...skipped,...active]}}});
  assert.deepEqual([rain.id,named.id,alternate.id],['rain','named','preferred']);
  assert.match(rain.source,/木窗咖啡店/); assert.match(rain.reason,/雨/);
  assert.match(named.source,/草稿.*祭礼/); assert.match(named.reason,/地域/);
  assert.match(alternate.reason,/同组/);
  assert.equal(r11Entries({diagnostics:{materialPipeline:{evaluated:skipped}}}).length,0);
});

test('最高关闭节点吞并子支和单篇；父开启时只列本轮相关的孩子', () => {
  const data={controlGroups:[{controlGroupId:'parent',label:'草木景致'},{controlGroupId:'child',label:'树影'}]};
  const rows=['leaf1','leaf2','leaf3','summer'].map((id,i)=>({packageId:id,layer:'TN',controlGroupIds:i===2?['parent']:['parent','child'],
    conditionsMatched:i!==3,blocker:i===2?'package_off':'control_group_off:child',regional:true,reason:'branch_off'}));
  const record={diagnostics:{materialPipeline:{evaluated:rows},switchSnapshot:{groups:{parent:false,child:false}}}};
  const result=()=>r11Entries(record,{data});
  assert.deepEqual(result().map(x=>[x.groupId,x.count]),[['parent',3]]);
  record.diagnostics.switchSnapshot.groups.parent=true;
  assert.deepEqual(result().map(x=>[x.id,x.count]),[['child',2],['leaf3',undefined]]);
  record.diagnostics.switchSnapshot.layers={TN:false};
  assert.deepEqual(result().map(x=>[x.id,x.count]),[['layer:TN',3]]);
  record.diagnostics.switchSnapshot.masterEnabled=false;
  assert.deepEqual(result().map(x=>x.name),['自动提示注入（总开关）']);
});

test('真实地点输出与行政区用当轮证据命名；没有输出不根据命中地名虚构正文',()=>{
  const d={placeMatch:{directPlaceIds:['cafe']},blockedPlaces:[{placeId:'cafe',displayName:'木窗咖啡店',adminPath:['13','101'],
    adminNames:['东京都','千代田区'],controlGroupIds:['LJ_ADMIN_PLACE_13','LJ_ADMIN_PLACE_101'],blocker:'control_group_off:LJ_ADMIN_PLACE_101'}]};
  let rows=r11Entries({diagnostics:d});
  assert.equal(rows.length,1);assert.equal(rows[0].name,'千代田区（全组）');assert.match(rows[0].reason,/木窗咖啡店/);
  d.switchSnapshot={groups:{LJ_ADMIN_PLACE_13:false,LJ_ADMIN_PLACE_101:false}};
  assert.equal(r11Entries({diagnostics:d})[0].adminId,'13');
  d.blockedPlaces=[];assert.equal(r11Entries({diagnostics:d}).length,0);
  d.emittedPlaces=[{placeId:'cafe',displayName:'木窗咖啡店',hasIntroduction:true}];rows=r11Entries({diagnostics:d});
  assert.deepEqual(rows.map(x=>[x.placeId,x.status]),[['cafe','injected']]);
});
test('次要时段实际追加的资料计入会带出，旧记录无依据的通用关闭不虚报',()=>{
  const item={id:'event',displayName:'夜场',layer:'EV',materialFragmentId:'night'};
  const data={packages:[item,{...item,id:'summer',materialFragmentId:'summer'}]};
  const d={injectedPackages:[],timeNodes:[{label:'夜间',addedPackageIds:['event']}],
    blockedPackages:[{id:'summer',blocker:'package_off'}]};
  const rows=r11Entries({kind:'preview',packageIds:['event'],diagnostics:d},{data});
  assert.deepEqual(rows.map(x=>x.id),['event']);assert.match(rows[0].source,/夜间/);
});

test('单点关掉时不再列出专属子叶，单点开启而专属暂停才显示专属',()=>{
  const point={placeId:'cafe',displayName:'木窗咖啡店',blocker:'package_off'};
  const exclusive={id:'rain',packageId:'LJ_PEX_cafe_rain',title:'雨天',placeId:'cafe',attached:true,blocker:'package_off'};
  const d={blockedPlaces:[point],switchSnapshot:{placeSwitches:{cafe:false}},placeExclusiveEntries:{evaluated:[exclusive]}};
  assert.deepEqual(r11Entries({diagnostics:d}).map(x=>[x.id,x.name]),[['place:cafe','木窗咖啡店']]);
  d.blockedPlaces=[];d.switchSnapshot.placeSwitches={};exclusive.blocker='exclusive_off';
  assert.deepEqual(r11Entries({diagnostics:d}).map(x=>[x.id,x.exclusiveId]),[['LJ_PEX_cafe_rain','rain']]);
});

test('同一内容在一处带出、另一处暂停挂接，两处证据都在并可定位到对应地点',()=>{
  const yes={packageId:'roof',entityId:'A',attached:true,allowed:true,conditionsMatched:true};
  const no={...yes,entityId:'B',allowed:false,blocker:'binding_off'};
  const record={packageIds:['roof'],diagnostics:{materialPipeline:{evaluated:[yes,no],selected:[yes]}}};
  assert.deepEqual(r11Entries(record).map(x=>[x.status,x.boundPlaceId]),[['injected','A'],['closed','B']]);
});

test('地点正文空、但介绍已输出时分别说明；未出现的周边材料不算已附上',()=>{
  const data={packages:[{id:'body',placeId:'cafe',displayName:'木窗咖啡店正文'}]};
  const record={status:'preview',diagnostics:{recognizedEmptyBodies:['body'],
    emittedPlaces:[{placeId:'cafe',displayName:'木窗咖啡店',hasIntroduction:true,hasBody:false,hasReferences:false}]}};
  const rows=r11Entries(record,{data});
  assert.deepEqual(rows.map(x=>x.status).sort(),['empty','injected']);
  assert.equal(rows.find(x=>x.status==='injected').reason,'这轮会附上地点介绍');
});

test('旧记录的个人修改稿随实际输出保留标记',()=>{
  const [row]=r11Entries({status:'expanded',diagnostics:{injectedPackages:[{id:'p',displayName:'木窗与长桌',customText:true}]}});
  assert.equal(row.custom,true);
});

import { diagnosticWording as r11Wording } from '../ui/diagnostic-reasons.js';

test('普通诊断行区分草稿、本轮输入、历史回复和随地点带出的资料', () => {
  const place = {status:'injected',kind:'place',detail:{source:{source:'current_user'},trigger:'钟楼'}};
  assert.deepEqual(r11Wording({...place,recordKind:'preview',previewInput:'draft'}), {
    source:'草稿提到「钟楼」',reason:'聊天提到了这里，会附上地点描写与周边参考',trigger:'钟楼',
  });
  assert.equal(r11Wording({...place,recordKind:'actual',previewInput:'draft'}).source,'本轮输入提到「钟楼」');
  const history = {trigger:'钟楼',source:{source:'assistant_history',historyIndex:2}};
  assert.equal(r11Wording({...place,detail:history}).source,'往前第 2 条 AI 回复提到「钟楼」');
  assert.equal(r11Wording({...place,originName:'钟楼街',detail:{...history,reason:'linked_from:12'}}).source,'跟着「钟楼街」带出');
  assert.equal(r11Wording({kind:'material',layer:'TN',evidence:{regional:true}}).source,'按当前月份与时间自动匹配');
  assert.equal(r11Wording({kind:'legacy',layer:'EV'}).source,'按本轮读取范围匹配');
});

test('条件未到只解释实际失败的维度，活动日程与时段、天气各自有据', () => {
  const attached = {status:'unmet',kind:'material',originName:'木窗咖啡店',layer:'EX'};
  const fragment = {conditions:{months:[2,3],monthParts:[0],startDate:'02-10',endDate:'03-05',weekdays:[6],
    startTime:'22:30',endTime:'05:00',weatherTypes:['rain']}};
  const evidence = {attached:true,reason:'time_or_weather_mismatch'};
  const wording = cause => r11Wording({...attached,fragment,evidence,conditionReason:cause}).reason;
  assert.equal(wording('weather_mismatch'),'挂在「木窗咖啡店」下，需要下雨才会触发');
  assert.match(wording('month_mismatch'),/2、3月/);
  assert.match(wording('month_part_mismatch'),/上旬/);
  assert.match(wording('date_window_mismatch'),/2月10日至3月5日/);
  assert.match(wording('weekday_mismatch'),/周六/);
  assert.match(wording('time_window_mismatch'),/22:30–05:00/);
  assert.match(wording('calendar_mismatch'),/会期或预告/);
  const overnight = {conditions:{weekdays:[6],startTime:'22:30',endTime:'05:00',weatherTypes:['rain']}};
  const sunday = {date:{year:2026,month:2,day:15},minutes:120,weatherType:'clear'};
  assert.match(r11Wording({...attached,fragment:overnight,evidence,storyState:sunday}).reason,/下雨/);
  const oldEvent={...overnight,calendar:{start:{month:1,day:1}}};
  assert.doesNotMatch(r11Wording({...attached,fragment:oldEvent,evidence,storyState:sunday}).reason,/需要下雨/);
});

test('地点挂接、开关、空正文、地域和同组结果均有独立说明', () => {
  const input = {kind:'exclusive',originName:'钟楼',evidence:{attached:true}};
  const explain = (status,reason,other={}) => r11Wording({...input,status,...other,evidence:{...input.evidence,reason,...other.evidence}}).reason;
  assert.match(explain('closed','binding_off'),/挂接已被暂停/);
  assert.match(explain('closed','disabled'),/专属词条已被暂停/);
  assert.doesNotMatch(explain('closed','disabled',{kind:'material',evidence:{conditionsMatched:false}}),/原本符合/);
  assert.match(explain('empty','empty_body',{detail:{title:'雨夜'}}),/「雨夜」.*没有填写正文/);
  assert.match(explain('unmet','region_mismatch',{evidence:{keyword:true}}),/提到了这个词.*地域不符/);
  assert.match(explain('unmet','alternate_version'),/同组.*当前地区/);
  assert.match(explain('unmet','duplicate_body'),/相同正文/);
  assert.match(explain('unmet','pending_condition'),/待核实/);
  assert.match(explain('unmet','keyword_mismatch'),/没有提到.*有效词/);
  assert.match(explain('unmet','no_phase_text'),/没有适合当前阶段/);
  assert.match(explain('injected',null,{fragment:{conditions:{startTime:'22:30',endTime:'05:00',weatherTypes:['rain']}}}),/时段与天气条件/);
});

test('活动资料按实际阶段说明，以预告天数区分预告和当天', () => {
  const event = {kind:'material',status:'injected',layer:'EV',recordKind:'actual',evidence:{calendar:true}};
  const word = (phaseStage,daysUntil) => r11Wording({...event,selected:{phaseStage,daysUntil}});
  assert.equal(word('before',4).source,'按当前故事日期匹配');
  assert.match(word('before',4).reason,/还有 4 天.*已附上活动预告/);
  assert.match(word('during',0).reason,/正值活动期间/);
  assert.match(word('after').reason,/活动已经结束/);
  assert.match(word('planning').reason,/会期参考/);
});

import {
  diagnosticJson as r11DiagnosticJson,
  diagnosticResultPage as r11DiagnosticResults,
  diagnosticReadingHtml as r11DiagnosticReading,
} from '../ui/diagnostics.js';

test('诊断列表按本轮四种结果检索、先显示60条再加100，不改变行的证据或顺序',()=>{
  const entries=Array.from({length:225},(_,i)=>({name:'本轮挂接 '+i,status:'unmet',reason:'下雨时才会触发',source:'跟着咖啡店带出'}));
  const rows=[...['injected','closed','empty'].map(status=>({name:status,status,reason:'',source:''})),...entries];
  const page=r11DiagnosticResults(rows,'all','');
  assert.equal(page.total,228);assert.equal(page.matched,228);assert.equal(page.shown.length,60);
  for(const status of ['injected','closed','empty'])assert.equal(r11DiagnosticResults(rows,status,'').matched,1);
  assert.equal(r11DiagnosticResults(rows,'unmet','咖啡店').matched,225);
  const more=r11DiagnosticResults(rows,'all','下雨',160);
  assert.equal(more.shown.length,160);assert.equal(more.shown[60],entries[60]);
  assert.equal(r11DiagnosticResults(rows,'all','全库无关库存').matched,0);
});

test('原始 JSON 每份记录序列化一次，12000 字符边界、展开许可与提示词独立',()=>{
  const esc=text=>text.replaceAll('&','&amp;').replaceAll('<','&lt;'),opts={desktop:true,tab:'raw',recordKind:'actual',expandedRawRecord:null,esc};
  let serializations=0;
  const sample={data:'文'.repeat(699980),toJSON(){serializations++;return {data:this.data}}};
  const gated=r11DiagnosticReading(sample,opts);
  assert.match(gated,/class="lj-raw-json-gate"/);assert.doesNotMatch(gated,/<pre[ >]/);
  assert.match(gated,/data-lj-diag-action="copy-page"/);
  const expanded=r11DiagnosticReading(sample,{...opts,expandedRawRecord:sample});
  assert.match(expanded,/data-lj-diag-action="collapse-raw"/);assert.match(expanded,/<pre[ >]/);
  assert.deepEqual(JSON.parse(r11DiagnosticJson(sample)),{data:sample.data});
  assert.equal(serializations,1);
  const make=n=>({p:'x'.repeat(n-JSON.stringify({p:''},null,2).length)});
  assert.doesNotMatch(r11DiagnosticReading(make(12000),opts),/lj-raw-json-gate/);
  assert.match(r11DiagnosticReading(make(12001),{...opts,expandedRawRecord:sample}),/lj-raw-json-gate/);
  assert.match(r11DiagnosticReading({prompt:'<中文かな A1>'.repeat(2000)},{...opts,tab:'prompt',desktop:false}),/is-prompt"[\s\S]*<pre[\s\S]*&lt;中文かな A1>/);
  assert.deepEqual(JSON.parse(r11DiagnosticJson(null)),{status:'no_record'});
});

import { createStoryCalendar as createR11Calendar } from '../ui/story-calendar.js';

test('试算整卡沿用同一日期与30项计划，收起再读复用全文', async () => {
  const calls = [], ids = Array.from({length:30}, (_, index) => 'trial-'+index);
  const ui = {state:{},engine:{data:{packages:[],materialLibrary:{fragments:{}}}},
    bridge:{store:{read:()=>({})},session:{preview:async (_, {calendarTrial})=>{
      calls.push(calendarTrial.includeBodies);
      return {packageIds:ids,titles:['第一项'],prompt:calendarTrial.includeBodies?'第一段\n第二段':''};
    }}}};
  const cal = createR11Calendar(ui,{},()=>{});
  const render = () => cal.markup({date:{year:2026,month:2,day:7}}, {}, {});
  render();
  await cal.action({hasAttribute:()=>false,dataset:{calDay:'17'}});
  assert.match(render(),/30 项资料.*点击展开全文/);
  assert.doesNotMatch(render(),/data-story-peek-action="copy-trial"/);
  assert.deepEqual(calls,[false]);
  await cal.toggleOutput({open:true});
  assert.match(render(),/data-story-peek-action="copy-trial"/);
  assert.match(render(),/第一段\n第二段/);
  assert.equal(cal.trial.date.day,17);
  await cal.toggleOutput({open:false});
  await cal.toggleOutput({open:true});
  assert.deepEqual(calls,[false,true]);
});

import { createSession as r11CreateSession } from '../src/session.js';

test('诊断同一预览沿用快照，新试算替换快照且既有读取仍然隔离', async () => {
  let prompt = '第一次试算';
  const engine = {
    data: {macroName: 'livingjapan', packages: []},
    normalizeSettings: () => ({}), normalizeTextOverrides: () => ({}), normalizeUIPreferences: () => ({}),
    runEngine: () => ({prompt, packageIds: [], diagnostics: {}}),
  };
  const session = r11CreateSession({engine, store: {read: () => ({})}, context: {chat: [{is_user: false, mes: '测试'}]}});
  const runtime = session.runtime;
  assert.equal(runtime.readDiagnosticRecord('preview'), null);
  await session.preview();
  const first = runtime.readDiagnosticRecord('preview');
  assert.equal(first.prompt, prompt);
  assert.equal(runtime.readDiagnosticRecord('preview', first), first);
  const detached = runtime.getLastPreview();
  detached.diagnostics.previewPrompt = '独立副本';
  assert.notEqual(runtime.readDiagnosticRecord('preview', detached), detached);
  assert.equal(runtime.getLastPreview().diagnostics.previewPrompt, prompt);
  prompt = '第二次试算';
  await session.preview();
  const second = runtime.readDiagnosticRecord('preview', first);
  assert.notEqual(second, first);
  assert.equal(second.prompt, prompt);
  assert.equal(runtime.readDiagnosticRecord('actual', second), null);
});

test('地点诊断只展示已核实的前地点和地址上级，两个来源可辨且旧快照可读', async () => {
  const {diagnosticPlaceTrace}=await import('../ui/diagnostics.js');
  const current={source:'current_user'}, earlier={source:'assistant_history',historyIndex:3};
  const source=s=>s===current?'本轮用户输入':'向上第 '+s.historyIndex+' 层 AI';
  const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const old={id:'old',displayName:'旧地<A>',keptId:'end',keptDisplayName:'终点',source:earlier,keptSource:current};
  const address={id:'parent',displayName:'母楼',keptId:'old',keptDisplayName:'旧地<A>',source:earlier,keptSource:earlier,suppressionReason:'address_prefix'};
  const same={...old,id:'a',displayName:'前店',source:current,suppressionReason:'later_valid_place'};
  const historic={...old,suppressionReason:'older_floor_place'};
  const record={displacedPlaces:[historic,same],addressPrefixes:[address],suppressedMatches:[{...same,id:'noise',displayName:'PARK'}]};
  const html=diagnosticPlaceTrace(record,{esc,sourceText:source});
  assert.match(html,/向上第 3 层 AI.*旧地&lt;A&gt;.*本轮用户输入.*终点/);
  assert.match(html,/本轮用户输入.*前店.*终点/);
  assert.match(html,/data-place-reason="address_prefix"[^>]*>[^<]*母楼.*旧地&lt;A&gt;/);
  assert.doesNotMatch(html,/PARK|旧地<A>/);
  assert.equal(diagnosticPlaceTrace({suppressedMatches:record.suppressedMatches},{esc,sourceText:source}),'');
  assert.equal(diagnosticPlaceTrace(null,{esc,sourceText:source}),'');
});
