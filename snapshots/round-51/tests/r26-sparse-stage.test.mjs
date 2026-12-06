import assert from 'node:assert/strict';
import test from 'node:test';
import {capitalCandidateProfile} from '../src/map-levels.js';
import {canonicalAliasBucket} from '../src/canonical-places.js';
import {createCatalog,createRegionService} from '../src/catalog.js';

test('地图候选池保留全部真实锚点、正文和两类收藏，纯单店在选材层参与配额', async t => {
  const initial = Object.getOwnPropertyDescriptor(globalThis,'Worker');
  const park = (id,x) => ({id,name:id,type:'滨水公园',kind:'facility',materialTypeId:'ex.open-space.waterfront-park',mapPriority:'facility',coordinates:{x,y:80}});
  const candidates = [park('sparse',80),park('beside-written-shop',240),park('dense',400)];
  const shop = (id,x) => ({id,name:id,type:'咖啡店',kind:'poi',materialTypeId:'in.dining.cafe-sweets.boutique-cafe',
    coordinates:{x,y:80},related:[],canonicalPlace:true});
  const shops = [shop('my-cafe',600),shop('written-shop',760),shop('builtin-shop',920),shop('already-a-park',82),shop('city-shop',400)];
  const entryOnly = shop('entry-only',690);
  shops.push(entryOnly);
  const favorites = ['my-cafe','builtin-shop','already-a-park','city-shop'];
  class View {
    postMessage({id,method,args}) {
      const result = method === 'init' ? true : method === 'canonicalResolve' ? shops.find(row=>row.id===args[0]) : {
        entities:candidates,anchors:candidates,contextAreas:[],sourceLayers:Object.fromEntries(candidates.map(row=>[row.id,2])),
      };
      assert.ok(['init','viewport','canonicalResolve'].includes(method),method);
      queueMicrotask(()=>this.onmessage({data:{id,result:structuredClone(result)}}));
    }
    terminate() {}
  }
  Object.defineProperty(globalThis,'Worker',{configurable:true,value:View});
  t.after(()=>initial ? Object.defineProperty(globalThis,'Worker',initial) : delete globalThis.Worker);
  const catalog = createCatalog({baseUrl:'https://example.test/',packSnapshot:{},baseData:{defaultSettings:{builtinFavoritePlaceIds:['builtin-shop']}},
    fetcher:async()=>Response.json({runtimeSource:{kind:'overture'},regions:[],canonicalPlaces:{parts:[]}})});
  t.after(()=>catalog.destroy());
  for (const mode of ['map','detail','ultra']) {
    const view=await catalog.viewport('metro',[0,0,1000,200],{mode,scale:2.5,
      priorityIds:[...favorites,'written-shop','entry-only'],favoriteIds:favorites,bodyIds:['written-shop','entry-only'],proseIds:['written-shop']});
    const byId=new Map(view.entities.map(row=>[row.id,row]));
    assert.deepEqual([...byId.keys()].sort(),[...candidates,...shops].map(row=>row.id).sort());
    const profile = id=>capitalCandidateProfile(byId.get(id),{scale:2.5});
    assert.ok(candidates.every(row=>profile(row.id).layer===2));
    assert.ok(shops.filter(row=>row!==entryOnly).every(row=>profile(row.id).layer===3));
    assert.equal(profile(entryOnly.id),null);
    assert.equal(byId.get(entryOnly.id).capitalWritten,undefined);
    assert.ok(byId.get('my-cafe').capitalPersonalFavorite);
    assert.ok(byId.get('builtin-shop').capitalFavorite);
    assert.ok(!byId.get('builtin-shop').capitalPersonalFavorite);
    assert.ok(profile('written-shop').rank>profile('my-cafe').rank);
    assert.deepEqual(profile('my-cafe'),profile('builtin-shop'));
  }
});

test('远景显示设施自己的具名成员数与零成员，不为显示数量读取子目录',async () => {
  const rows=[{id:'building',kind:'facility',mapPriority:'facility',childCount:17,x:4,y:5},
    {id:'empty',kind:'poi',mapPriority:'facility',childCount:0,x:6,y:8},
    {id:'area',kind:'life_area',mapPriority:'smallArea',childCount:99,x:3,y:3}];
  const map={mapAnchors:rows.map(row=>({...row,name:row.id})),transport:{capitalRailVersion:1,railStations:[],railways:[]}};
  const reads=[];
  const catalog=createRegionService({baseUrl:'https://map.test/',index:{regions:[{code:'13',mapPath:'map.json'}]},
    fetcher:async url=>{reads.push(new URL(url).pathname);return Response.json(map);}});
  const viewport=await catalog.viewport('13',[0,0,10,10],{mode:'map',scale:2.5});
  assert.deepEqual(viewport.mapMemberCounts,{building:17,empty:0});
  assert.deepEqual(reads,['/data/national/map.json']);
});

test('鸟瞰遇到新资料包时用正式目录恢复设施数量和租户归属',async()=>{
  const facility = (id,type,x) => ({id,name:id,kind:'facility',typeId:type,mapPriority:'facility',childCount:18,x,y:4});
  const terminal=facility('terminal','in.transport.bus-air-port.airport-terminal',3);
  const mall=facility('mall','in.retail.mall-department',4);
  const map={mapAnchors:[terminal,mall],transport:{capitalRailVersion:1,railStations:[],railways:[]}};
  const ids=map.mapAnchors.map(row=>row.id);
  const aliasParts=[...new Set(ids.map(canonicalAliasBucket))].map(bucket=>({bucket,path:'aliases-'+bucket}));
  const index={runtimeSource:{kind:'overture'},views:[{code:'metro',regionCodes:['13'],mapPath:'map.json'}],
    canonicalPlaces:{parts:[],aliasParts,spatialIndex:{parts:[],stationParts:[]}}};
  const aliases=Object.fromEntries(ids.map(id=>[id,{id,path:id+'.json'}]));
  const fetches=[];
  const catalog=createRegionService({index,baseUrl:'https://map.test/',fetcher:async url=>{
    const file=new URL(url).pathname.split('/').at(-1);fetches.push(file);
    if(file==='map.json')return Response.json(map);
    if(file.startsWith('aliases-'))return Response.json({aliases});
    return Response.json({rows:file==='mall.json'?[{...mall,related:[{kind:'contains',membershipKind:'facility_member',id:terminal.id}]}]:[terminal]});
  }});
  const view=await catalog.viewport('metro',[0,0,10,10],{mode:'map',scale:.409,editedIds:ids});
  assert.ok(fetches.includes('mall.json'));
  assert.deepEqual(view.mapMemberCounts,{terminal:0,mall:1});
  assert.ok(view.tenantBuildings.terminal);
});

test('公共地图锚点只提供正式父类时与同类地点细目获得相同舞台资格，明确的附属设施仍独立判断',() => {
  const stage = type => capitalCandidateProfile({name:'示例地点',kind:'facility',mapPriority:'facility',typePathIds:[type],childCount:1},{scale:2.9});
  const families = [
    ['in.religion.shrine','grand-shrine'],['in.religion.temple','buddhist-temple'],['in.religion.church-cemetery','christian-church'],
    ['in.culture-leisure.museum-gallery','history-museum'],['in.culture-leisure.library-workshop','public-library'],
    ['in.culture-leisure.zoo-theme-tower','theme-park'],['in.entertainment.cinema-stage','drama-theater'],
    ['ex.parks-gardens','urban-forest-park.metro-forest-park']
  ];
  for (const [parent,leaf] of families) {
    const eligible=stage(parent+'.'+leaf);
    assert.equal(eligible?.layer,2,parent+'.'+leaf);
    assert.deepEqual(stage(parent),eligible,parent);
  }
  for (const type of ['in.religion.shrine.shamusho','in.religion.temple.temple-office','in.culture-leisure.zoo-theme-tower.animal-cafe',
    'ex.parks-gardens.playground-dog-park','ex.parks-gardens.playground-dog-park.dog-run','in.living-work.office-mice.small-office-bldg']) {
    assert.equal(stage(type),null,type);
  }
});

test('区域公共服务有真实名称才参选排摸，精确商场门槛仍先于公共设施选择',() => {
  const at=(row,scale=1.6)=>capitalCandidateProfile(row,{scale});
  for(const typeId of ['in.public-welfare.gov-police-fire.city-ward-hall','in.transport.road-auto.michinoeki','in.transport.bus-air-port.highway-bus-terminal',
    'in.transport.bus-air-port.ropeway-cablecar','in.public-welfare.civic-welfare.multicultural-plaza','in.public-welfare.civic-welfare.braille-library',
    'in.medical-life.hospital-clinic.general-hospital','in.education.university-vocational.univ-lecture-hall']) {
    assert.equal(at({name:'区域设施',typeId}).layer,4,typeId);
    assert.equal(at({name:'· 3处',typeId}),null,typeId);
    assert.equal(at({n:'区域设施',typeId}).layer,4,typeId);
  }
  const mall={name:'地区商业设施',mapPriority:'facility',kind:'poi',materialTypeId:'in.retail.mall-department',childCount:8};
  assert.equal(at(mall,9.49),null);
  assert.equal(at(mall,9.5).layer,3);
  assert.equal(at({...mall,name:' ',capitalWritten:true}),null);
  assert.equal(at({name:'诊所',typeId:'in.medical-life.hospital-clinic.dental-clinic'}),null);
});

test('外围余格从正式休旅场所、道路驿站和公共市场补位，排除练习室、油站及普通商场',()=>{
  const profile=(fields)=>capitalCandidateProfile({name:'区域设施',kind:'facility',mapPriority:'facility',childCount:2,...fields},{scale:2.9});
  for(const fields of [{materialTypeId:'in.sports.baths-onsen'},
    {typeId:'in.culture-leisure.sports-onsen.super-sento'},
    {materialTypeId:'ex.industry.fishing-port'}, {typeId:'ex.center-work.port-industrial-zone.fishing-port-town'},
    {materialTypeId:'in.sports.fitness',subtype:'golf_course'},
    {materialTypeId:'in.sports.fitness',typePathIds:['metro.detail.cat.体.golf_course']}]) {
    assert.equal(profile(fields).layer,3);assert.equal(profile(fields).detailReserve,true);
    assert.equal(profile({...fields,capitalWritten:true}).rank,600);
  }
  for(const fields of [{materialTypeId:'in.transport.road-services'},
    {materialTypeId:'ex.waterfront.harbor',childCount:1},{materialTypeId:'in.retail.direct-sales'},
    {typeId:'in.living-work.plant-logistics.wholesale-market'},
    {typeId:'in.culture-leisure.sports-onsen.indoor-pool'}])assert.equal(profile(fields).layer,4);
  for(const typeId of ['in.culture-leisure.sports-onsen.golf-range','in.culture-leisure.sports-onsen.fitness-yoga','in.transport.road-auto.gas-station','in.retail.mall-department'])
    assert.equal(profile({typeId}),null,typeId);
});

test('重复地图镜头复用真实优先地点及母楼的投影，收藏、独立正文、改坐标和更换资料须重新准备',async t=>{
  const initial=Object.getOwnPropertyDescriptor(globalThis,'Worker');
  const records=new Map([
    ['1TEST',{id:'1TEST',name:'有故事的店',canonicalPlace:true,coordinates:{longitude:10,latitude:10},related:[{id:'1HUSE',kind:'within',membershipKind:'facility_member'}]}],
    ['1HUSE',{id:'1HUSE',name:'院落',kind:'facility',canonicalPlace:true,coordinates:{longitude:12,latitude:10},related:[]}],
    ['1OTHR',{id:'1OTHR',name:'另一处',canonicalPlace:true,coordinates:{longitude:15,latitude:10},related:[]}],
  ]);
  class View {
    postMessage({id,method,args}) {
      let result;
      if (method==='init') result=true;
      else if (method==='canonicalResolve') result=records.get(args[0]) || null;
      else if (method==='canonicalResolveMany') result=args[0].map(key=>records.get(key)).filter(Boolean);
      else if (method==='viewport') result={entities:[],anchors:[],contextAreas:[],sourceLayers:{},editedPriorities:{}};
      else throw new Error(method);
      queueMicrotask(()=>this.onmessage({data:{id,result:structuredClone(result)}}));
    }
    terminate() {}
  }
  Object.defineProperty(globalThis,'Worker',{configurable:true,value:View});
  t.after(()=>initial?Object.defineProperty(globalThis,'Worker',initial):delete globalThis.Worker);
  let reads=0;
  const projection={get xScale(){reads++;return 1;},yScale:1,xOffset:0,yOffset:0};
  const make=()=>createCatalog({baseUrl:'https://map.test/',packSnapshot:{},fetcher:async()=>({ok:true,json:async()=>({projection,regions:[],canonicalPlaces:{parts:[]},runtimeSource:{kind:'overture'}})})});
  const catalog=make();t.after(()=>catalog.destroy());
  const opts={mode:'map',scale:2.5,priorityIds:['1TEST','1OTHR'],favoriteIds:['1TEST'],bodyIds:['1TEST'],proseIds:['1TEST']};
  const viewport=(bounds,changes={})=>catalog.viewport('metro',bounds,{...opts,...changes});
  const first=await viewport([0,0,20,20]);assert.ok(first.entities.find(r=>r.id==='1TEST')?.capitalWritten);
  assert.ok(first.entities.find(r=>r.id==='1HUSE')?.capitalFavoriteContainer);assert.equal(reads,6);
  reads=0;
  for(const changed of [undefined,'detail','ultra']) {
    const v=await viewport([9,0,13,20],changed?{mode:changed,priorityIds:[...opts.priorityIds]}:{});
    assert.deepEqual(v.entities.map(e=>e.id),['1TEST','1HUSE']);
  }
  assert.equal(reads,0,'相同资料下移动和切档没有重新投影店和母楼');
  const onlyEntry=await viewport([0,0,20,20],{favoriteIds:[],proseIds:[]});
  assert.ok(!onlyEntry.entities.find(e=>e.id==='1TEST')?.capitalWritten);
  assert.ok(!onlyEntry.entities.find(e=>e.id==='1HUSE')?.capitalFavoriteContainer);
  assert.ok(onlyEntry.entities.find(e=>e.id==='1HUSE')?.capitalContentContainer);
  assert.equal(onlyEntry.entities.find(e=>e.id==='1HUSE')?.capitalNotableMemberCount,0);
  catalog.setPersonalPlaces({placeEdits:{overrides:{'1TEST':{coordinates:{longitude:100,latitude:70}}}}});
  assert.ok(!(await viewport([0,0,20,20])).entities.some(e=>e.id==='1TEST'));
  assert.ok((await viewport([99,69,101,71])).entities.some(e=>e.id==='1TEST'));
  catalog.setPersonalPlaces({placeEdits:{created:{'2USER':{name:'我的地点',coordinates:{longitude:11,latitude:11}}}}});
  assert.ok((await viewport([10,10,13,13])).entities.some(e=>e.id==='2USER'));
  catalog.setPersonalPlaces({});
  const restored=await viewport([0,0,20,20]);
  assert.ok(restored.entities.some(e=>e.id==='1TEST') && !restored.entities.some(e=>e.id==='2USER'));
  catalog.setAuthorPlaces([ {...records.get('1TEST'),name:'另一包的店',coordinates:{x:110,y:95}} ]);
  assert.equal((await viewport([100,90,120,100])).entities.find(e=>e.id==='1TEST')?.name,'另一包的店');
  const fresh=make();t.after(()=>fresh.destroy());
  assert.equal((await fresh.viewport('metro',[0,0,20,20],opts)).entities.find(e=>e.id==='1TEST')?.name,'有故事的店');
});
