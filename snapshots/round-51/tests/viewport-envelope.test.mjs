import { deferred } from './helpers/deferred.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createCatalog, createRegionService } from '../src/catalog.js';
import { createCanonicalPlaces } from '../src/canonical-places.js';
import { createCapitalMediumMap } from './fixtures/round47-capital/capital-medium-map.js';
import { createNationalMap } from '../src/national-map.js';
import curatedPlaces from './fixtures/round47-capital/capital-map-curated.js';

const baseUrl = 'https://example.test/';
const index = { regions: [{ code: '13', mapPath: 'map.json' }] };
const opts = { mode: 'ultra', scale: 40, limit: 50 };
const point = (x, y, name) => [x, y, 0, name, [], '', '', 'shop', name, '', 'fixture'];
const area = (id, b) => ({ id, name: id, mapPriority: 'smallArea', x: b[0], y: b[1], livingAreaBounds: b });
test('metro overlapping pans and nested views reuse projected shard rows, reapply filters and release samples on clear', async () => {
  const rows = [3,8,12].map(x=>({id:'p'+x,name:'Point '+x,kind:'poi',coordinates:{x,y:2}}));
  const index = {runtimeSource:{kind:'overture'},views:[{code:'metro',regionCodes:['13']}],
    canonicalPlaces:{parts:[],spatialIndex:{parts:[{path:'s',regionCodes:['13'],bounds:[0,0,20,20]}],stationParts:[]}}};
  let projections = 0, reads = 0;
  const places = createCanonicalPlaces({index,read:async()=>{reads++;return {rows}},
    project:point=>{projections++;return [point.x,point.y]}});
  const take=async (left,right,allow=()=>true) => {
    const result=[];
    await places.viewport('metro',[left,0,right,10],{mode:'ultra',visible:allow,
      consider(x,y,hydrate) { if(x>=left && x<=right) result.push(hydrate().id); }});
    return result;
  };
  assert.deepEqual(await take(2,10),['p3','p8']);
  assert.deepEqual(await take(6,14),['p8','p12']);
  assert.deepEqual(await take(6,10,row=>row.id!=='p8'),[]);
  assert.equal(reads,1); assert.equal(projections,3);
  places.clear();
  assert.deepEqual(await take(6,10),['p8']);
  assert.equal(reads,2); assert.equal(projections,6);
});

test('中景格按原片顺序交还样本，未覆盖的分片走全源，近景不受限', async () => {
  const row = (id,x) => ({id,name:id,kind:'poi',coordinates:{x,y:1}});
  const blocks = {a:{rows:[row('a-first',1),row('a-next',2)]}, b:{rows:[row('b-first',9)]}};
  const parts = Object.keys(blocks).map(path=>({path,bounds:[0,0,16,8],regionCodes:['13']}));
  const index = {runtimeSource:{kind:'overture'},views:[{code:'metro',regionCodes:['13']}],
    canonicalPlaces:{parts:[],spatialIndex:{stationParts:[],parts}}};
  const reads=[], mediumReads=[];
  const places = createCanonicalPlaces({index, project:p=>[p.x,p.y],read:async path=>{
    reads.push(path); return blocks[path];
  },mediumMap:{async block(part) {
    mediumReads.push(part.path);
    if(part.path==='a') return {rows:blocks.a.rows.slice(0,1)};
    return null;
  }}});
  const collect=async medium=>{
    const ids=[];
    await places.viewport('metro',[0,0,16,8],{mode:'ultra',medium,visible:()=>true,
      consider:(_x,_y,make)=>ids.push(make().id)});
    return ids;
  };
  assert.deepEqual(await collect(true),['a-first','b-first']);
  assert.deepEqual(reads,['b']);
  assert.deepEqual(await collect(false),['a-first','a-next','b-first']);
  assert.deepEqual(mediumReads,['a','b']);
  assert.deepEqual(reads,['b','a']);
});

test('更换地区来源和增加自定义简介时不沿用旧包的世界格', async () => {
  const part={path:'changed',bounds:[513,385,515,387],sha256:'changed-part',regionCodes:['13']};
  const index={views:[{code:'metro',regionCodes:['13'],sha256:'different-map'}],
    canonicalPlaces:{spatialIndex:{parts:[part],stationParts:[]}}};
  const read=()=>assert.fail('资料包身份不符时不下载中景样本');
  const medium=createCapitalMediumMap(index,{},read);
  assert.equal(await medium.block(part),null);
  assert.equal(createCapitalMediumMap(index,{entities:{personal:{hasSummary:true}}},read),null);
});

test('真实分片的多个世界格按原行次序合并，资料包未证明唯一时保留完整扫描',async()=>{
  const rows=Array.from({length:400},(_,i)=>({id:'p'+i,name:'格点'+i,
    coordinates:{x:(i*37)%128,y:(i*19)%128},kind:'poi'}));
  const part={path:'tile',regionCodes:['13'],bounds:[0,0,127,127]};
  const index={runtimeSource:{kind:'overture'},views:[{code:'metro',regionCodes:['13']}],
    canonicalPlaces:{parts:[],spatialIndex:{stationParts:[],parts:[part]}}};
  async function inspect(verified) {
    const places=createCanonicalPlaces({index,read:async()=>({rows}),project:p=>[p.x,p.y],
      mediumMap:{independentPointStream:()=>verified}});
    let checked=0;
    const ids=[];
    await places.viewport('metro',[15,17,33,36],{mode:'ultra',visible:()=>{checked++;return true;},
      consider:(_x,_y,make)=>ids.push(make().id)});
    return {ids,checked};
  }
  const complete=await inspect(false),local=await inspect(true);
  assert.ok(local.ids.length>0);
  assert.deepEqual(local.ids,complete.ids);
  assert.equal(complete.checked,rows.length);
  assert.ok(local.checked<complete.checked/4);
});

test('精选目录只按当前资料包坐标系投影一次，换镜头复用，清空后重新建立', async()=>{
  let reads=0;
  const index={runtimeSource:{kind:'overture'},views:[{code:'metro',regionCodes:['13'],mapPath:'map.json'}],
    canonicalPlaces:{parts:[],spatialIndex:{parts:[],stationParts:[]}},
    projection:{get xScale(){reads++;return 1;},xOffset:0,yOffset:0,yScale:1}};
  const data={mapAnchors:[],transport:{capitalRailVersion:1,railStations:[],railways:[]}};
  const worker=createRegionService({baseUrl,index,fetcher:async()=>Response.json(data),mapAssets:{curatedRows:curatedPlaces}});
  const take=x=>worker.viewport('metro',[x,35,x+1,36],{mode:'ultra',scale:9.5});
  await take(139);
  const first=reads;
  assert.ok(first>=curatedPlaces.length);
  await take(140);assert.equal(reads,first);
  worker.clear();
  await take(139);assert.equal(reads,2*first);
});
function service(data, beforeRead) {
  return createRegionService({ index, baseUrl, fetcher: async () => {
    await beforeRead?.();
    return Response.json(data);
  } });
}

test('contained views reselect the center area, roads after the cap and raw points before deduplication', async () => {
  const near = [10, 10, 30, 30], wide = [0, 0, 100, 100];
  const data = {
    transport: { capitalRailVersion: 1, railStations: [], railways: [] },
    mapAnchors: [area('context-wide', [35, 35, 60, 60]), area('context-narrow', [15, 15, 25, 25])],
    poi: { cats: '店', list: [point(4, 4, 'Twin'), point(16, 16, 'Twin'), point(17, 19, 'Third')] },
    roads: [...Array.from({ length: 160 }, (_, i) => ({ d: 'outer' + i, b: [2, 2, 3, 3] })),
      { d: 'inner', b: [14, 14, 18, 18] }],
  };
  const catalog = service(data);
  const old = await catalog.viewport('13', wide, opts);
  assert.equal(old.roads.length, 160);
  const inside = await catalog.viewport('13', near, opts);
  assert.deepEqual(inside, await service(data).viewport('13', near, opts));
  assert.deepEqual(inside.roads.map(r => r.d), ['inner']);
  assert.deepEqual(inside.contextAreas.map(row => row.id), ['context-narrow']);
  assert.equal(inside.entities.find(row => row.name === 'Twin').coordinates.x, 16);
  assert.equal(catalog.stats().viewportPointReuses, 1);
});

test('a smaller sampling grid, changed inputs and superseded scopes keep their original selection', async () => {
  const rows = Array.from({ length: 100 }, (_, i) => point(i, 12, 'Place-' + i));
  const data = { poi: { cats: '店', list: rows } };
  const catalog = service(data), view = { ...opts, scale: 4, requestScope: 'map', requestVersion: 1 };
  const wide = [0, 0, 200, 150], narrow = [0, 0, 30, 30];
  await catalog.viewport('13', wide, view);
  const inside = await catalog.viewport('13', narrow, { ...view, requestVersion: 2 });
  assert.deepEqual(inside, await service(data).viewport('13', narrow, view));
  assert.equal(catalog.stats().viewportEnvelopeHits, 1);
  assert.equal(catalog.stats().viewportPointReuses, 0);
  await catalog.viewport('13', narrow, { ...view, requestVersion: 3, editedIds: ['P'] });
  assert.equal(catalog.stats().viewportEnvelopeHits, 1);
  assert.equal((await catalog.viewport('13', narrow, view)).count, 0);
});

test('eight exact views retain the most recently used one and a cancelled read never fills a slot', async () => {
  const gate = deferred(), started = deferred();
  const catalog = service({}, () => { started.resolve(); return gate.promise; });
  const move = i => [i, 0, i + 1, 1];
  const pending = catalog.viewport('13', move(0), { ...opts, requestScope: 'map', requestVersion: 1 });
  await started.promise;
  catalog.cancelViewport('map', 2);
  gate.resolve();
  assert.equal((await pending).count, 0);
  assert.equal(catalog.stats().viewportCacheEntries, 0);
  const first = await catalog.viewport('13', move(0), opts);
  const second = await catalog.viewport('13', move(1), opts);
  for (let i = 2; i < 8; i++) await catalog.viewport('13', move(i), opts);
  assert.equal(await catalog.viewport('13', move(0), opts), first);
  await catalog.viewport('13', move(8), opts);
  assert.equal(await catalog.viewport('13', move(0), opts), first);
  assert.notEqual(await catalog.viewport('13', move(1), opts), second);
  assert.equal(catalog.stats().viewportCacheEntries, 8);
});

test('changing the ordered spatial shards rereads duplicate identities from the remaining shard', async () => {
  const parts = [{ path: 'west', bounds: [0, 0, 10, 10] }, { path: 'east', bounds: [54, 54, 70, 70] }];
  const index = { regions: [{ code: '13', mapPath: 'map.json' }], runtimeSource: { kind: 'overture' },
    canonicalPlaces: { parts: [], spatialIndex: { stationParts: [], parts } } };
  const row = (name, x) => ({ id: 'same', name, kind: 'poi', coordinates: { x, y: x } });
  const files = { 'map.json': {}, west: { rows: [row('West', 4)] }, east: { rows: [row('East', 58)] } };
  const create = () => createRegionService({ index, baseUrl, fetcher: async url => Response.json(files[new URL(url).pathname.split('/').at(-1)]) });
  const cached = create();
  const wide = await cached.viewport('13', [0, 0, 100, 100], opts);
  assert.deepEqual(wide.entities.map(r => r.name), ['West']);
  const bounds = [55, 55, 65, 65];
  const inside = await cached.viewport('13', bounds, opts);
  assert.deepEqual(inside, await create().viewport('13', bounds, opts));
  assert.deepEqual(inside.entities.map(r => r.name), ['East']);
  assert.equal(cached.stats().viewportPointReuses, 0);
});

test('layout owners share members, keep their own presentation and respect new favorites and district data', async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  let directoryReads = 0;
  const row = id => ({ id, name: id, kind: 'facility', regionCode: '13', coordinates: { x: 1, y: 1 } });
  class WorkerFixture {
    postMessage({ id, method, args }) {
      let result;
      if (method === 'init') result = true;
      else if (method === 'canonicalFacilityMemberIds') {
        directoryReads++;
        result = args[1].adminNodeId === 'district' ? ['member-A', 'member-B'] : ['other'];
      } else if (method === 'canonicalPeerRows') result = args[0].map(row);
      else if (method === 'canonicalResolve') {
        const key = args[0];
        result = key.startsWith('favorite-') ? { ...row(key), related: [
          { kind: 'within', membershipKind: 'facility_member', id: 'member-' + key.at(-1) },
        ] } : row(key);
      } else throw new Error('Unexpected method ' + method);
      queueMicrotask(() => this.onmessage({ data: { id, result: structuredClone(result) } }));
    }
    terminate() {}
  }
  Object.defineProperty(globalThis, 'Worker', { configurable: true, value: WorkerFixture });
  t.after(() => { if (original) Object.defineProperty(globalThis, 'Worker', original); else delete globalThis.Worker; });
  const catalog = createCatalog({ baseUrl, packSnapshot: {}, fetcher: async () => Response.json({
    runtimeSource: { kind: 'overture' }, regions: [], canonicalPlaces: { parts: [] },
  }) });
  t.after(() => catalog.destroy());
  const owner = { ...row('building'), canonicalIndexOnly: true, adminNodeId: 'district', name: 'Wide view' };
  const group = (who, id) => catalog.requestFacilityGroup('building', { owner: who, favoriteIds: ['favorite-' + id] });
  const first = await group(owner, 'A'), narrow = await group({ ...owner, name: 'Narrow view' }, 'A');
  assert.equal(first.parent.name, 'Wide view');
  assert.equal(narrow.parent.name, 'Narrow view');
  assert.equal(first.members, narrow.members);
  assert.equal(directoryReads, 1);
  assert.deepEqual(first.members.filter(r => r.capitalFavoriteContainer).map(r => r.id), ['member-A']);
  const changed = await group(owner, 'B');
  assert.deepEqual(changed.members.filter(r => r.capitalFavoriteContainer).map(r => r.id), ['member-B']);
  assert.deepEqual((await group({ ...owner, adminNodeId: 'elsewhere' }, 'B')).memberIds, ['other']);
});

test('广域设施沿用完整及个人坐标，仍按正式顺序保留未定位成员，点开读取完整目录', async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis,'Worker'), fallback = [];
  const ids = ['1SEEN','1MOVE','1NONE','1BASE'];
  const owner = {id:'1SITE',name:'广域设施',kind:'facility',canonicalIndexOnly:true,adminNodeId:'district',regionCode:'13'};
  const point = {x:1.125,y:2.875};
  const member = id => ({id,kind:'poi',name:id,canonicalPlace:true});
  class Fixture {
    postMessage({id,method,args}) {
      let result;
      if (method==='init') result=true;
      else if (method==='canonicalFacilityMemberIds') result=ids;
      else if (method==='canonicalPeerRows') {
        assert.equal(args[1].mapPositions,true);
        result=args[0].map(id=>({...member(id),canonicalIndexOnly:true,...(id==='1NONE'?{}:{facilityMemberCoordinates:point})}));
      } else if (method==='canonicalResolve') {
        result=args[0]===owner.id?{...owner,canonicalIndexOnly:false,canonicalPlace:true,related:[...ids].reverse().map(id=>({id,kind:'contains',membershipKind:'facility_member'}))}:
          {...member(args[0]),coordinates:{x:17,y:23}};
      } else if (method==='canonicalResolveLights') {
        fallback.push(args[0]);
        result=args[0].map(id=>({...member(id),canonicalIndexOnly:true,...(id==='1NONE'?{}:{coordinates:point})}));
      } else throw Error('意外读取 '+method);
      queueMicrotask(()=>this.onmessage({data:{id,result:structuredClone(result)}}));
    }
    terminate() {}
  }
  Object.defineProperty(globalThis,'Worker',{configurable:true,value:Fixture});
  t.after(()=>{if(original)Object.defineProperty(globalThis,'Worker',original);else delete globalThis.Worker;});
  const catalog=createCatalog({baseUrl,packSnapshot:{},fetcher:async()=>Response.json({
    runtimeSource:{kind:'overture'},regions:[],canonicalPlaces:{parts:[]}
  })});
  t.after(()=>catalog.destroy());
  await catalog.resolve('1SEEN');
  const moved={longitude:130,latitude:40};
  catalog.setPersonalPlaces({placeEdits:{overrides:{'1MOVE':{coordinates:moved}}}});
  const group=await catalog.requestFacilityGroup(owner.id,{owner,overview:true});
  assert.deepEqual(group.memberIds,ids);
  const rows=new Map(group.members.map(row=>[row.id,row]));
  assert.deepEqual(rows.get('1SEEN').coordinates,{x:17,y:23});
  assert.equal(rows.get('1MOVE').coordinates.longitude,moved.longitude);
  assert.equal(rows.get('1MOVE').coordinates.latitude,moved.latitude);
  assert.equal(rows.get('1NONE').coordinates,undefined);
  assert.deepEqual(rows.get('1BASE').coordinates,point);
  assert.ok(group.members.every(row=>!Object.hasOwn(row,'facilityMemberCoordinates')));
  assert.deepEqual(fallback,[['1NONE']]);
  assert.deepEqual((await catalog.requestFacilityGroup(owner.id)).memberIds,[...ids].reverse());
  assert.deepEqual(fallback[1],[...ids].reverse());
});

test('首都圈普通点按世界格少量发送，独立正文收藏和地点母体保留，72倍再取全量', async () => {
  const points = Array.from({length:30},(_,i)=>({id:'s'+String(i).padStart(2,'0'),name:'商店'+i,kind:'poi',
    materialTypeId:'in.dining.cafe-sweets.boutique-cafe',coordinates:{x:1+i/100,y:2}}));
  const intro = {...points[22],id:'intro',shortIntro:'正式一句话',hasSummary:true};
  const anchor = {id:'mall',name:'街区地标',kind:'facility',mapPriority:'facility',x:2,y:2,childCount:61};
  const resources = {'map.json':{mapAnchors:[anchor],transport:{capitalRailVersion:1,railStations:[],railways:[]}},'spatial.json':{rows:[...points,intro]}};
  const index = {runtimeSource:{kind:'overture'},views:[{code:'metro',regionCodes:['13'],mapPath:'map.json'}],
    canonicalPlaces:{parts:[],spatialIndex:{parts:[{path:'spatial.json',regionCodes:['13'],bounds:[0,0,20,20]}],stationParts:[]}}};
  const service=createRegionService({baseUrl,index,fetcher:async url=>Response.json(resources[new URL(url).pathname.split('/').at(-1)])});
  const options={mode:'ultra',editedIds:['s28','s29']};
  const early=await service.viewport('metro',[0,0,8,8],{...options,scale:18});
  assert.deepEqual(early.entities.map(r=>r.id).sort(),['intro','mall','s28','s29'].sort());
  const view=await service.viewport('metro',[0,0,8,8],{...options,scale:35});
  assert.deepEqual(view.entities.map(r=>r.id).sort(),['intro','mall',...points.slice(0,8).map(r=>r.id),'s28','s29'].sort());
  assert.equal(view.mapMemberCounts.mall,61);
  const close=await service.viewport('metro',[0,0,8,8],{...options,scale:72});
  assert.equal(close.entities.length,32);
  assert.equal(close.streetSample,undefined);
  assert.ok(close.entities.some(row=>row.id==='s15'));
  const native72=await service.viewport('metro',[0,0,8,8],{...options,scale:71.99999306569134});
  assert.equal(native72,close,'实际滚轮到达72时命中全量视口');
  const approaching=await service.viewport('metro',[0,0,8,8],{...options,scale:71.99});
  assert.ok(approaching.entities.length<close.entities.length,'仍在72以下的连续镜头保持预选');
  const medium=await service.viewport('metro',[0,0,8,8],{...options,scale:9.500000157180285});
  assert.equal(await service.viewport('metro',[0,0,8,8],{...options,scale:9.500000157180297}),medium);
});

// Keep the original pixel placement of the 18× case at the 35× street-shop threshold.
const streetScale=35, streetUnit=18/streetScale;
const streetCenter=[4*streetUnit,2*streetUnit];
function streetFixture(prepare) {
  const points=Array.from({length:30},(_,i)=>({
    id:'shop-'+String(i).padStart(2,'0'),name:'试验商店'+i,kind:'poi',
    materialTypeId:'in.dining.cafe-sweets.boutique-cafe',coordinates:{x:i<=8 ? 1 : i<=10 ? 3 : 5+i/100,y:2},
  }));
  prepare?.(points);
  for (const row of points) { row.coordinates.x*=streetUnit; row.coordinates.y*=streetUnit; }
  const resources={'map.json':{mapAnchors:[],transport:{capitalRailVersion:1,railStations:[],railways:[]}},
    'points.json':{rows:points}};
  const index={runtimeSource:{kind:'overture'},views:[{code:'metro',regionCodes:['13'],mapPath:'map.json'}],
    canonicalPlaces:{parts:[],spatialIndex:{parts:[{path:'points.json',regionCodes:['13'],bounds:[0,0,8,8]}],stationParts:[]}}};
  const worker=createRegionService({baseUrl,index,fetcher:async url=>Response.json(resources[new URL(url).pathname.split('/').at(-1)])});
  return {worker,points};
}

test('同格前八被强标记遮住，后台跳过已占圆和字，分页保留所有还能落下的候选和原排名',async()=>{
  const {worker,points}=streetFixture();
  const view=await worker.viewport('metro',[0,0,8,8],{mode:'ultra',scale:streetScale});
  assert.deepEqual(view.entities.map(r=>r.id),points.slice(0,8).map(r=>r.id));
  const {id,cells:[[cell,cursor]]}=view.streetSample;
  assert.equal(cursor.id,'shop-08');
  const frame={center:streetCenter,scale:streetScale,width:240,height:160,gap:8,controls:[],metrics:[],
    boxes:[[55,65,77,95,0],[92,65,111,95,1]]};
  const first=worker.streetAlternates(id,[[cell,cursor.offset,false]],frame);
  assert.deepEqual(first.rows.map(r=>r.id),points.slice(11,19).map(r=>r.id));
  assert.equal(first.next[cell].id,'shop-19');
  const later=worker.streetAlternates(id,[[cell,first.next[cell].offset,false]],frame);
  assert.deepEqual(later.rows.map(r=>r.id),points.slice(19,27).map(r=>r.id));
  const expanded=worker.streetAlternates(id,[[cell,first.next[cell].offset,false,64]],frame);
  assert.deepEqual(expanded.rows.map(r=>r.id),points.slice(19).map(r=>r.id),'画布主动请求加长的续页仍保留原排名');
  assert.deepEqual(expanded.next,{});
  const last=worker.streetAlternates(id,[[cell,later.next[cell].offset,false]],frame);
  assert.deepEqual(last.rows.map(r=>r.id),points.slice(27).map(r=>r.id));
  assert.deepEqual(last.next,{});
  const dot=worker.streetAlternates(id,[[cell,cursor.offset,true]],frame);
  assert.equal(dot.rows[0].id,'shop-08','这个格还缺微点时，最先的候选供画布实测');
});

function streetCanvas(t,catalog) {
  t.mock.method(globalThis,'fetch',async url=>{
    assert.match(new URL(url).pathname,/\/japan-land-seams\//);
    return Response.json([]);
  });
  const labels=[],errors=[],events=new Map(),selected=[],fonts=new EventTarget();
  const ctx=new Proxy({measureText:text=>({width:String(text).length*7}),fillText(text){labels.push(text);}},
    {get:(target,key)=>target[key]??(()=>{})});
  const element=tag=>({style:{},dataset:{},ownerDocument:{createElement:element,fonts},setAttribute(){},appendChild(){},remove(){},
    getContext:()=>ctx,getBoundingClientRect:()=>({left:0,top:0,width:800,height:240}),
    addEventListener(name,callback){if(tag==='canvas')events.set(name,callback);},removeEventListener(){}});
  const map=createNationalMap(element(),{catalog:{
    projection:()=>({}), landOverview:async()=>[],loadRegion:async()=>({map:{capitalRailVersion:1,railways:[],labels:[],land:[]}}),...catalog,
  },getPickObstacles:()=>[{left:331,right:398,top:95,bottom:145}],onError:e=>errors.push(e),onSelect:row=>selected.push(row.id)});
  t.after(()=>map.destroy());
  const show=(scale,center=streetCenter)=>map.setView({regionCode:'metro',mode:'ultra',scale,center});
  return {show,selected,fonts,hide:ids=>map.setHiddenPlaces(ids,{}),paint(){labels.length=0;map.paintLayout({measure:true});assert.deepEqual(errors,[]);return [...labels];},
    click(x,y){for(const type of ['pointerdown','pointerup'])events.get(type)({type,pointerId:1,pointerType:'mouse',button:0,clientX:x,clientY:y,preventDefault(){}});}};
}

test('画布以真实前八和续页补上同格第十二家可读店，点击回到同一ID',async t=>{
  const {worker,points}=streetFixture(),returns=[];
  const scene=streetCanvas(t,{viewport:worker.viewport,streetAlternates:async(...args)=>{
    const page=worker.streetAlternates(...args);returns.push(page.rows.map(r=>r.id));return page;
  }});
  await scene.show(streetScale);
  const labels=scene.paint().join('');
  assert.ok(returns.length>0 && returns.flat().includes('shop-11'),'实际画布向真实后台索取了递补点');
  assert.ok(labels.includes(points[11].name),labels);
  assert.ok(!labels.includes(points[12].name),'同格内仍由排名靠前且不碰撞的地点占位');
  scene.click(400+(points[11].coordinates.x-streetCenter[0])*streetScale,120);
  assert.deepEqual(scene.selected,['shop-11']);
});

test('上一镜头的递补晚到时，不得写回新视野与新点击区域',async t=>{
  const {worker}=streetFixture(),started=deferred(),release=deferred();
  const scene=streetCanvas(t,{viewport:worker.viewport,streetAlternates:async(...args)=>{
    const page=worker.streetAlternates(...args);started.resolve();await release.promise;return page;
  }});
  const old=scene.show(streetScale);
  await started.promise;
  await scene.show(72,[280,80]);
  release.resolve();
  await old;
  assert.ok(!scene.paint().join('').includes('试验商店'));
  scene.click(420,120);
  assert.deepEqual(scene.selected,[]);
});

test('读取街道续页期间字体到齐，旧字宽筛出的结果不进入新视口及复用缓存',async t=>{
  const {worker,points}=streetFixture(),started=deferred(),release=deferred();
  const old={...points[11],id:'old-font-result',name:'旧字宽选中的店'};
  const starts=[];
  let views=0;
  const scene=streetCanvas(t,{viewport:(...args)=>{views++;return worker.viewport(...args);},streetAlternates:async(...args)=>{
    starts.push(args[1][0][1]);
    const page=worker.streetAlternates(...args);
    if (starts.length===1) {
      started.resolve();await release.promise;
      return {...page,rows:[old],next:{}};
    }
    return page;
  }});
  const view=scene.show(streetScale);
  await started.promise;
  scene.fonts.dispatchEvent(new Event('loadingdone'));release.resolve();
  await view;
  assert.ok(starts.length>=2 && starts[0]===starts[1],'新字宽从同格首个续页接续');
  const first=scene.paint().join('');
  assert.ok(first.includes(points[11].name) && !first.includes(old.name),first);
  const firstViews=views,firstPages=starts.length;
  await scene.show(streetScale);
  assert.equal(views,firstViews);assert.equal(starts.length,firstPages);
  assert.equal(scene.paint().join(''),first);
});

test('递补已有下一页时，本页全被地点目录撤下仍能补到后面的店',async t=>{
  const {worker}=streetFixture(),pages=[],requests=[];
  const scene=streetCanvas(t,{viewport:worker.viewport,streetAlternates:async(...args)=>{
    requests.push(args[1]);
    const page=worker.streetAlternates(...args);pages.push(page);
    return pages.length===1 ? {...page,rows:[]} : page;
  }});
  await scene.show(streetScale);
  assert.ok(pages.length>=2,'空页带有已前进的游标，仍会继续读');
  assert.equal(requests[0][0][3] ?? 8,8,'一个格的首次补读仍取八个');
  assert.equal(requests[1][0][3],64,'同一格需要再读时，画布明确请求较长的续页');
  assert.ok(scene.paint().join('').includes(pages[1].rows[0].name));
});

test('同格递补中的重复地点不能抢占尚能显示的独立店位置',async t=>{
  const {worker,points}=streetFixture(rows=>{
    for(const row of rows.slice(11,24)) row.legacyPlaceId=rows[0].id;
  });
  const scene=streetCanvas(t,{viewport:worker.viewport,streetAlternates:worker.streetAlternates});
  await scene.show(streetScale);
  const text=scene.paint().join('');
  assert.ok(text.includes(points[24].name),'与首批地点共用旧身份的候选均被排除后，继续找到首个独立ID');
});

test('停在原镜头隐藏首批店，尚未传来的下一个地点能够在原格补位',async t=>{
  const {worker,points}=streetFixture(rows=>{for(const [i,row] of rows.entries()) row.coordinates.x=5+i/100;});
  let pages=0;
  const scene=streetCanvas(t,{viewport:worker.viewport,streetAlternates:async(...args)=>{
    pages++; return worker.streetAlternates(...args);
  }});
  await scene.show(streetScale);
  assert.ok(scene.paint().join('').includes(points[0].name));
  assert.equal(pages,0,'首批有空位时没有递补请求');
  await scene.hide(points.slice(0,8).map(row=>row.id));
  for(let i=0;i<40&&!pages;i++) await new Promise(resolve=>setTimeout(resolve,10));
  assert.ok(scene.paint().join('').includes(points[8].name),'关闭首批八个地点后，无须抖动相机才出现第九家');
});

test('后台累计分别记录重算、精确复读、取消、空间读片及递补行数，清理后归零',async()=>{
  const {worker}=streetFixture(rows=>{for(const row of rows) row.materialTypeId='in.medical-life.hospital-clinic.internal-pediatric';}),rect=[0,0,8,8],opts={mode:'ultra',scale:18,requestScope:'check'};
  const first=await worker.viewport('metro',rect,{...opts,requestVersion:2});
  await worker.viewport('metro',rect,{...opts,requestVersion:3});
  await worker.viewport('metro',rect,{...opts,requestVersion:1});
  await worker.viewport('metro',[0,0,7,7],{...opts,requestVersion:4});
  const {id,cells:[[cell,cursor]]}=first.streetSample;
  worker.streetAlternates(id,[[cell,cursor.offset,false]],{center:[4,4],scale:18,width:400,height:200,gap:8,controls:[],boxes:[],metrics:[]});
  const expected={viewportRequests:4,viewportExactHits:1,viewportRecalculations:2,viewportRecalculationsCompleted:2,
    viewportCompleted:3,viewportCancelledOrStale:1,viewportFailed:0,viewportCanonicalScans:1,viewportSpatialFileReads:1,
    viewportMediumTileReads:0,viewportPointReuses:1,streetAlternateRequests:1,streetAlternateRows:8};
  for(const [key,count] of Object.entries(expected)) assert.equal(worker.stats()[key],count,key);
  worker.clear();
  for(const key of Object.keys(expected)) assert.equal(worker.stats()[key],0,key);
});
