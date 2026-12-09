import assert from 'node:assert/strict';
import test from 'node:test';
import {createCatalog} from '../src/catalog.js';
import {createCanonicalPlaces} from '../src/canonical-places.js';
import {createRegionalPlaceStore} from '../src/regional-place-store.js';
import {activationModeWithNames} from '../scripts/metro-release/region-v2-places.mjs';

test('同前缀大量地点保留简繁和英文折叠，双核生活带后段无需扫描行政区整表', async () => {
  const rows = Array.from({length:100}, (_,i)=>({id:'B'+i,name:'松谷丁目'+i,kind:'poi',declaredFullNames:[]}));
  rows.push({id:'BELT',name:'松谷·祇园一带',kind:'life_area',livingAreaRole:'small',declaredFullNames:[]},
    {id:'CAFE',name:'松谷 Blue Bird',kind:'facility',declaredFullNames:[],originalName:'秘蔵店名'});
  const index = {regions:[],adminNodes:[],canonicalPlaces:{
    placeActivationPaths:['words'],livingAreaIndex:{parts:[{path:'district',adminNodeIds:['ward']}]},
  }};
  let reads = 0;
  const read = async file=>{assert.equal(file,'words'); reads++; return {rows};};
  const districtStore = createRegionalPlaceStore({spec:index.canonicalPlaces,read});
  const catalog = createCanonicalPlaces({index,read,districtStore,project:x=>x});
  const [a,b] = await Promise.all([catalog.activationCandidates([]),catalog.activationCandidates(['走進祇園。'])]);
  assert.deepEqual(a,[]); assert.deepEqual(b.map(row=>row.id),['BELT']);
  assert.deepEqual((await catalog.activationCandidates(['松谷BlueBird'])).map(row=>row.id).sort(),['BELT','CAFE']);
  assert.deepEqual(await catalog.activationCandidates(['秘蔵店名']),[]);
  assert.equal(reads,1);
  catalog.clear();
  rows.splice(rows.length-2,2);
  assert.deepEqual(await catalog.activationCandidates(['祇園']),[]);
  assert.equal(reads,2);
});

test('聊天词表预热由该目录的后台线程执行，目录就绪不等待词表读取', async t=>{
  const previous = Object.getOwnPropertyDescriptor(globalThis,'Worker'), calls = [];
  class WorkerFixture {
    postMessage({id,method,args}) {
      calls.push([method,args]);
      if (method==='init') queueMicrotask(()=>this.onmessage({data:{id,result:true}}));
    }
    terminate() {}
  }
  Object.defineProperty(globalThis,'Worker',{configurable:true,value:WorkerFixture});
  t.after(()=>previous ? Object.defineProperty(globalThis,'Worker',previous) : delete globalThis.Worker);
  const catalog = createCatalog({baseUrl:'https://local.invalid/',packSnapshot:{},warmChatNames:true,
    fetcher:async()=>Response.json({runtimeSource:{kind:'overture'},regions:[],
      canonicalPlaces:{parts:[],placeActivationPaths:['words']}})});
  t.after(()=>catalog.destroy());
  await catalog.loadIndex();
  assert.deepEqual(calls.map(([method])=>method),['init','activationCandidates']);
  assert.deepEqual(calls.at(-1)[1],[[]]);
});

test('新地区包的连锁分店在大桶里只凭独立登记全名便能找到，普通品牌仍要所属地',async()=>{
  const rows=Array.from({length:80},(_,i)=>activationModeWithNames({
    id:'S'+i,name:'路口分店'+i,fullNames:['路口分店'+i,'共同品牌'],lookupTerms:['路口分店'+i,'共同品牌'],
    chainBrand:'共同品牌',adminNodeId:'ward'+i,kind:'poi',
  },{fullNames:['私宅'+i+'号']}));
  const index={regions:[],adminNodes:[],canonicalPlaces:{placeActivationPaths:['words']}};
  const read=async key=>{assert.equal(key,'words');return {rows};};
  const districtStore=createRegionalPlaceStore({spec:index.canonicalPlaces,read});
  const catalog=createCanonicalPlaces({index,read,districtStore,project:x=>x});
  assert.deepEqual((await catalog.activationCandidates(['去私宅71号'])).map(r=>r.id),['S71']);
  assert.deepEqual(await catalog.activationCandidates(['去共同品牌']),[]);
});

test('聊天核对一条记录只转换命中地点，地图随后仍能拿到完整分区', async () => {
  const table = reserve => ({path:reserve ? 'reserve' : 'base',reserve,districtCode:'K',adminNodeIds:['ward']});
  const rows = (name,start) => Array.from({length:20}, (_,i) => ({
    id:(start+i).toString(36).toUpperCase().padStart(5,'0'),name:name+i,adminNodeId:'ward',
    fullNames:[name+i+'号店'],parentId:'STREET',coordinates:{longitude:start+i,latitude:35},
  }));
  const records = {base:{rows:rows('本区店',1)},reserve:{rows:rows('备选店',21)}};
  const projected = [];
  const store = createRegionalPlaceStore({spec:{placeTables:[table(false),table(true)]},read:async file=>records[file],
    project:point=>{projected.push(point.longitude); return [point.longitude,point.latitude];}});
  const point = records.base.rows[5];
  assert.deepEqual((await store.resolveActivationOwner(point)).fullNames, point.fullNames);
  assert.ok(projected.every(n=>n===6));
  assert.equal(await store.resolveReserveInScope('备选店0',{adminNodeId:'ward',parentId:'OTHER'}),null);
  const reserve = await store.resolveReserveInScope('备选店2',{adminNodeId:'ward',parentId:'STREET'});
  assert.deepEqual(reserve.parents.map(p=>p.id),['STREET']);
  assert.equal(reserve.coordinates.x,23);
  assert.ok(projected.every(n=>[6,21,23].includes(n)));
  const all = (await store.readTable('reserve')).rows;
  assert.equal(all.length,20);
  assert.strictEqual(all[2],reserve);
  assert.deepEqual(all.map(row=>row.coordinates.x),records.reserve.rows.map(row=>row.coordinates.longitude));
  assert.equal(projected.filter(n=>n===23).length,1);
});
