import assert from 'node:assert/strict';
import test from 'node:test';
import { createCatalog } from '../src/catalog.js';

const root='00002', slot='00003', south='00004', north='00005', missing='0BIGL';
const work='@work:writer/story/p0001', owner='@work:upstream/rooms/p0001';
const source={name:'失联楼中书房',nameSurfaceVersion:1,searchAliases:['银灯书房'],parentId:missing,adminNodeId:south,regionCode:'14'};
const solo={name:'庭院异空间',nameSurfaceVersion:1,searchAliases:['霜月庭院'],originalName:'仅存档旧名',parentId:null,regionCode:'00',coordinates:null};

async function fixture({tables,files={},reads=[]}={}) {
  const index={identityScheme:{navigationRootId:root,unassignedId:slot},runtimeSource:{kind:'overture'},regions:[{code:'13'},{code:'14'}],
    views:[{code:'metro',regionCodes:['13','14']}],adminNodes:[
      {id:south,name:'幸区',kind:'ward',regionCode:'14'},{id:north,name:'北区',kind:'ward',regionCode:'13'}],
    canonicalPlaces:{nameSurfaceVersion:1,parts:[],catalogIndex:{parts:[]},geographicIndex:{parts:[]}}};
  if (tables) Object.assign(index.canonicalPlaces,{schemaVersion:2,placeTables:tables,placeLocatorPaths:['locator'],
    parts:tables,catalogIndex:{parts:tables},geographicIndex:{parts:tables}});
  const fetcher=async url=>{
    const key=new URL(url).pathname.split('/data/national/')[1];
    reads.push(key);
    return Response.json(key==='manifest.json' ? index : files[key]);
  };
  const catalog=createCatalog({baseUrl:'https://fixture.invalid/',useWorker:false,fetcher});
  await catalog.loadIndex();
  return catalog;
}

const ids=page=>page.items.map(row=>row.id);
function search(catalog,kind,query,options) {
  return new Promise((resolve,reject)=>catalog[kind](query,{...options,onUpdate:event=>{
    if(event.type==='complete')resolve(event.result);
    if(event.type==='error')reject(new Error(event.result.message));
  }}).catch(reject));
}

test('个人独立点在冷启动根目录有槽，保存的父号、行政区和跨区归属各自保留',async()=>{
  const cat=await fixture(), saved={placeEdits:{created:{ZZZZV:source,ZZZZW:solo},overrides:{}}};
  cat.setPersonalPlaces(saved);
  const first=await cat.browsePage(root);
  assert.ok(ids(first).includes(slot));
  assert.equal(cat.unassignedId,slot);
  assert.equal(first.items.find(row=>row.id===slot).name,'未分区 / 独立空间');
  assert.deepEqual((await cat.browseNode('ZZZZV')).unassigned,{parentId:missing,adminNodeId:south,adminName:'幸区'});
  assert.equal((await cat.browseLocation(cat.get('ZZZZV'))).parentId,slot);
  assert.deepEqual((await cat.browseNode('ZZZZW')).unassigned,{parentId:null});
  assert.deepEqual(new Set(ids(await cat.browsePage(slot))),new Set(['ZZZZV','ZZZZW']));
  cat.setAuthorPlaces([{id:missing,name:'恢复的跨区上级',parentId:north,regionCode:'13',adminNodeId:north}]);
  assert.equal((await cat.browseLocation(cat.get('ZZZZV'))).parentId,missing);
  assert.equal(await cat.unassignedFor('ZZZZV'),null);
  assert.equal((await cat.browseNode('ZZZZV')).unassigned,undefined);
  assert.deepEqual(ids(await cat.browsePage(slot)),['ZZZZW']);
  assert.equal(saved.placeEdits.created.ZZZZV.parentId,missing);
  cat.setPersonalPlaces({});cat.setAuthorPlaces([]);
  assert.ok(!ids(await cat.browsePage(root)).includes(slot));
});

test('地区、地图与专槽搜索接入有上下文的未分区命中，保留用户筛选及原名禁入',async()=>{
  const cat=await fixture();
  cat.setPersonalPlaces({placeEdits:{created:{ZZZZW:solo},overrides:{}}});
  cat.setAuthorPlaces([{id:work,name:'远灯海中城',nameSurfaceVersion:1,searchAliases:['银色海城'],parentId:owner,regionCode:'14',adminNodeId:south}]);
  for(const [query,id] of [['霜月庭院','ZZZZW'],['银色海城',work]]) {
    for(const [kind,scope] of [['startTextSearch',{directoryId:north}],['startTextSearch',{directoryId:slot}],
      ['startMapSearch',{regionCode:'13'}]]) {
      const found=await search(cat,kind,query,scope);
      assert.deepEqual(ids(found),[id]);
      assert.ok(found.items[0].entity.unassigned);
    }
  }
  assert.deepEqual(ids(await search(cat,'startTextSearch','庭院异空间',{directoryId:north,entityIds:[work]})),[]);
  assert.deepEqual(ids(await search(cat,'startMapSearch','仅存档旧名',{regionCode:'13'})),[]);
  assert.deepEqual(await cat.unassignedFor(work),{parentId:owner,adminNodeId:south,adminName:'幸区'});
  cat.setAuthorPlaces([{id:work,name:'远灯海中城',parentId:owner,regionCode:'14'},
    {id:owner,name:'真正上级',parentId:south,regionCode:'14'}]);
  assert.equal((await cat.browseLocation(cat.get(work))).parentId,owner);
  assert.ok(!ids(await cat.browsePage(slot)).includes(work));
});

test('储备停装与重装、旧父号、跨区父项及多父边复用定位表，冷启动不预读地点分片',async()=>{
  const base={path:'north-base',districtCode:'13101',adminNodeIds:[north],regionCodes:['13'],adminCounts:{[north]:1},count:1};
  const reserve={...base,path:'north-reserve',reserve:true};
  const facility=(id,name)=>({id,name,kind:'facility',adminNodeId:north,regionCode:'13'});
  const files={'north-base':{rows:[facility('0000A','主楼')]},'north-reserve':{rows:[facility('0000B','储备附楼')]},
    locator:{districts:['13101'],spans:[[10,10,0,0],[11,11,0,1],[12,12,0,2]],aliases:{'0000D':'0000A'}}};
  const saved={placeEdits:{created:{ZZZZV:{...source,parentId:'0000B'},ZZZZW:{...source,parentId:'0000D'}},overrides:{}}};
  for(const active of [false,true]) {
    const reads=[],cat=await fixture({tables:active?[base,reserve]:[base],files,reads});
    cat.setPersonalPlaces(saved);
    cat.setAuthorPlaces([{id:work,name:'多父样本',nameSurfaceVersion:1,adminNodeId:south,regionCode:'14',
      parents:[{id:'0000C'},{id:'0000A'}]}]);
    const parent=active?'0000B':slot;
    assert.equal((await cat.unassignedFor('ZZZZV'))?.parentId || null,active?null:'0000B');
    assert.deepEqual(reads,['manifest.json','locator']);
    assert.equal((await cat.browseLocation(cat.get('ZZZZV'))).parentId,parent);
    assert.equal((await cat.browseLocation(cat.get('ZZZZW'))).parentId,'0000A');
    assert.equal((await cat.browseLocation(cat.get(work))).parentId,'0000A');
    assert.equal(await cat.unassignedFor(work),null);
    assert.equal(saved.placeEdits.created.ZZZZW.parentId,'0000D');
  }
});
