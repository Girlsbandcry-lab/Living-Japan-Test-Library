import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegionalPlaceStore } from '../src/regional-place-store.js';
import { composeRegionIndex } from '../src/region-pack-runtime.js';
import { createRegionService } from '../src/catalog.js';
import { suggestPlaceCategories } from '../src/place-category-search.js';

const descriptor = (districtCode, regionCode, reserve = false) => ({
  path: districtCode + (reserve ? '-reserve' : '-base'), districtCode, reserve,
  regionCodes: [regionCode], adminNodeIds: ['ward-' + districtCode], count: 1, jsonBytes: 500,
});
const city = descriptor('13101', '13'), cityReserve = descriptor('13101','13',true);
const other = descriptor('27100', '27'), otherReserve = descriptor('27100','27',true);
const cafe = { id: '0000B', name: '水之咖啡', originalName: '只供现地查阅', kind: 'poi', regionCode: '13',
  adminNodeId: 'ward-13101', parents: [{id:'0000A',regionCode:'13'}], coordinates: {longitude: 139.7, latitude: 35.7} };
const owner = { id: '0000A', name: '旧楼', kind:'facility', regionCode:'13', adminNodeId:'ward-13101', coordinates:{x:5,y:6} };
const shop = { id:'0000D', name:'山水商店', kind:'poi', regionCode:'27', adminNodeId:'ward-27100',
  parents:[{id:'0000A',regionCode:'13'}], coordinates:{longitude:135.5,latitude:34.7} };
function fixture({reserve = false, delta = false} = {}) {
  const values = {
    [city.path]: {rows:[owner]},
    [cityReserve.path]: {columns:['id','name','kind','regionCode','adminNodeId','parents','coordinates'], rows:[[cafe.id,cafe.name,cafe.kind,cafe.regionCode,cafe.adminNodeId,cafe.parents,cafe.coordinates]]},
    [other.path]: {rows:[]}, [otherReserve.path]: {rows:[shop]},
    locator: {districts:['13101','27100'],spans:[[10,10,0,0],[11,11,0,1],[12,12,0,2],[13,13,1,1]], aliases:{'archive:A':'0000A'},crossDistricts:{'0000A':['27100']}},
    baseSearch:{normalized:true,rows:[['0000A',['旧楼'],null,'ward-13101']]},
    reserveSearch:{normalized:true,rows:[['0000B',['水之咖啡'],null,'ward-13101'],['0000D',['山水商店'],null,'ward-27100']]},
    metroVocabulary:{rows:[{id:'0000A',name:'东京舞台',lookupTerms:['东京舞台']}]},
    otherVocabulary:{rows:[{id:'0000E',name:'东京堂大阪',lookupTerms:['东京堂大阪']}]},
    delta: {districts:{'13101':[{...cafe,name:'新咖啡'}]},removed:[]},
  };
  const reads = [];
  const store = createRegionalPlaceStore({
    spec: {placeTables:[city,other,...(reserve?[cityReserve,otherReserve]:[])],
      placeLocatorPaths:['locator'], placeActivationPaths:['metroVocabulary','otherVocabulary'],
      placeSearchPaths:reserve?['baseSearch','reserveSearch']:['baseSearch'], placeDeltaPaths:delta?['delta']:[]},
    read: async (path,bundled) => {
      assert.equal(bundled,undefined,'region vocabulary and ID tables always use mounted resources');
      reads.push(path);
      return values[path];
    },
    project: p => p.x === undefined ? [p.longitude*10, p.latitude*10] : [p.x,p.y],
  });
  return {store,reads};
}

test('one district read provides place and geographic views, and a stable link survives an old alias', async () => {
  const {store,reads} = fixture({reserve:true});
  const point = await store.resolve('0000B');
  assert.deepEqual(point.coordinates,{longitude:139.7,latitude:35.7,x:1397,y:357});
  assert.equal((await store.resolve('archive:A')).id,'0000A');
  const district = await store.readTable(cityReserve.path);
  assert.equal(district.rows[0],point);
  assert.deepEqual(district.nodes[0].parents,cafe.parents);
  assert.equal(reads.filter(path=>path===cityReserve.path).length,1);
  assert.deepEqual(await store.memberIds('0000A'),['0000B','0000D']);
});

test('old reserve identity can be distinguished from absent official points without loading reserve', async () => {
  const {store,reads} = fixture();
  assert.equal(await store.reserveStatus('0000B'),'uninstalled');
  assert.equal(await store.reserveStatus('0000C'),'excluded');
  assert.equal(await store.reserveStatus('0000F'),null);
  assert.equal(await store.resolve('0000B'),null);
  assert.deepEqual(reads,['locator']);
});

test('a promoted row masks the old reserve name without requiring the reserve table', async () => {
  const {store,reads} = fixture({reserve:true,delta:true});
  assert.equal((await store.resolve('0000B')).name,'新咖啡');
  assert.deepEqual((await store.readTable(cityReserve.path)).rows,[]);
  assert.equal((await store.readTable(city.path)).rows.filter(row=>row.id==='0000B').length,1);
  assert.equal((await fixture({delta:true}).store.resolve('0000B')).name,'新咖啡');
  assert.equal(reads.filter(path=>path==='delta').length,1);
});

test('search finds middle substrings in both indexes without loading any district table', async () => {
  const {store,reads} = fixture({reserve:true});
  const matches=await store.searchIdsByTable([city.path,cityReserve.path,otherReserve.path],
    row=>row.fields.some(field=>field.includes('之咖')));
  assert.deepEqual([...matches].map(([path,ids])=>[path,[...ids]]),[
    [city.path,[]],[cityReserve.path,['0000B']],[otherReserve.path,[]],
  ]);
  assert.deepEqual(reads,['locator','baseSearch','reserveSearch']);
});

test('every region keeps its candidates for the same chat prefix', async () => {
  const {store,reads} = fixture({reserve:true});
  const words = await store.activationVocabulary();
  assert.deepEqual(words.get('东京').map(row=>row.id),['0000A','0000E']);
  assert.equal(await store.activationVocabulary(),words);
  assert.equal(reads.includes(cityReserve.path),false);
});

test('v2 places share one descriptor per district and preserve independent region vocabularies', () => {
  const region = (id,code,table) => ({id,regionCodes:[code],nationalManifestFragment:{regions:[{code}],canonicalPlaces:{
    placeTables:[table],placeLocatorPath:id+'-ids',placeActivationPath:id+'-names',
  }}});
  const index = composeRegionIndex({nationalManifest:{defaultView:'metro'},availableRegions:[{code:'13'},{code:'27'}],regionPackageIds:{13:'metro',27:'kinki'}},
    {schemaVersion:2,manifests:[region('metro','13',city),region('kinki','27',other)]});
  const spec = index.canonicalPlaces;
  assert.equal(spec.placeTables.length,2);
  assert.equal(spec.parts[0],spec.placeTables[0]);
  assert.deepEqual(spec.placeActivationPaths,['metro-names','kinki-names']);
  assert.equal(spec.catalogIndex.parts[0].detailPath,city.path);
  assert.equal(spec.geographicIndex.parts[0].path,city.path);
  assert.deepEqual(index.activeRegionCodes,['13','27']);
});

test('旧地区词表与 V3.2 同装，空关键词按父类及细类只打开命中的行政分表',async()=>{
  const parent='in.living-work.plant-logistics', leaf=parent+'.underground-flood-cathedral';
  const otherLeaf=parent+'.giant-sewer-culvert-pump-station', unrelated='in.dining.noodles.udon';
  const districts=[['13101','13'],['24201','24'],['27101','27']];
  const tables=districts.map(([d,r])=>descriptor(d,r)),files=new Map(),reads=[];
  function row(id,typeId,which){
    return {id,name:'地点'+id,kind:'poi',typeId,classificationId:typeId,
      typePathIds:['layer:IN',typeId.split('.').slice(0,2).join('.'),typeId.split('.').slice(0,3).join('.'),typeId],
      regionCode:districts[which][1],adminNodeId:'ward-'+districts[which][0],coordinates:{x:4,y:5}};
  }
  const groups=[[row('000A1',unrelated,0)],[row('000A2',leaf,1),row('000A3',otherLeaf,1)],[row('000A4',leaf,2)]];
  for(const [index,table] of tables.entries()) files.set(table.path,{rows:groups[index]});
  function manifest(id,positions){
    const chosen=positions.map(n=>tables[n]);
    const source={placeTables:chosen,placeLocatorPath:id+'-ids',placeSearchPath:id+'-search'};
    if(id==='metro')source.categories=[{id:parent,name:'上版类名'},{id:'type:旧地区特有类',name:'旧地区特有类'}];
    const items=positions.flatMap(i=>groups[i].map(r=>[r,i]));
    files.set(source.placeLocatorPath,{districts:positions.map(i=>tables[i].districtCode),aliases:{},
      spans:items.map(([r,i])=>[parseInt(r.id,36),parseInt(r.id,36),positions.indexOf(i),0])});
    files.set(source.placeSearchPath,{rows:items.map(([r])=>[r.id,[r.name],r.typeId,r.adminNodeId])});
    return {id,regionCodes:chosen.map(t=>t.regionCodes[0]),nationalManifestFragment:{canonicalPlaces:source}};
  }
  const index=composeRegionIndex({nationalManifest:{},availableRegions:[],regionPackageIds:{}},
    {manifests:[manifest('metro',[0]),manifest('kinki',[1,2])]});
  assert.equal(suggestPlaceCategories(index,'都市地下巨型防洪调蓄神殿')[0].id,leaf);
  assert.ok(suggestPlaceCategories(index,'旧地区特有类').length);
  assert.notEqual(index.canonicalPlaces.categories.find(c=>c.id===parent).name,'上版类名');
  let completion;
  const fetcher=Object.assign(()=>{throw Error('使用安装包读取入口');},{
    async readJson(path){
      const key=path.slice('data/national/'.length);reads.push(key);
      assert.ok(files.has(key),key);return files.get(key);
    },
  });
  const service=createRegionService({index,fetcher,onSearchUpdate(event){
    if(event.type==='complete')completion.resolve(event.result.items.map(r=>r.id).sort());
    if(event.type==='error')completion.reject(new Error(event.result.message));
  }});
  async function lookup(categoryId,regionCode){
    completion=Promise.withResolvers();
    service.startTextSearch('',{categoryId,regionCode});
    return completion.promise;
  }
  assert.deepEqual(await lookup(leaf,'24'),['000A2']);
  assert.deepEqual(reads.filter(path=>tables.some(t=>t.path===path)),[tables[1].path]);
  assert.deepEqual(await lookup(parent,'00'),['000A2','000A3','000A4']);
  assert.deepEqual(reads.filter(path=>tables.some(t=>t.path===path)),[tables[1].path,tables[2].path]);
});

test('地区目录只跨 Worker 传递可复制的目录节点，分区缓存的行读取函数留在后台', async () => {
  const index = {canonicalPlaces:{placeTables:[city]}};
  const fetcher = Object.assign(async () => {throw Error('必须按分表路径读取');}, {
    readJson:async () => ({rows:[owner]}),
  });
  const service = createRegionService({index,fetcher});
  const payload = structuredClone(await service.geographicRead(city.path));
  assert.deepEqual(Object.keys(payload), ['nodes']);
  assert.deepEqual(payload.nodes.map(row => [row.id,row.name,row.ref]), [[owner.id,owner.name,{path:city.path,index:0}]]);
});

test('a v2 map keeps its bundled directory when one introduction is edited', async () => {
  const reads = [];
  const assets = {
    'map.json':{mapAnchors:[{...owner,x:5,y:6,mapPriority:'landmark'}],transport:{capitalRailVersion:1,railStations:[],railways:[]}},
    'render.json':{curated:'featured.json',medium:{directory:'display.json'},roles:{}},
    'featured.json':[],
    'display.json':{places:{'0000A':['旧楼','facility',null,'设施',0,'ward-13101',[]]},redirects:{},indoor:{},children:{},counts:{},workParents:{}},
    [city.path]:{rows:[owner]},
  };
  const index = {runtimeSource:{kind:'overture'},views:[{code:'metro',regionCodes:['13'],mapPath:'map.json',mapAssetsPath:'render.json'}],
    canonicalPlaces:{placeTables:[city],parts:[city],geographicIndex:{parts:[city]},spatialIndex:{parts:[city],stationParts:[]}}};
  const read = async url => { const path = new URL(url).pathname.split('/').at(-1); reads.push(path); return Response.json(assets[path]); };
  const service = createRegionService({baseUrl:'https://test.invalid/',index,fetcher:read,placeMetadata:{entities:{'0000A':{summary:'修订过的简介'}}}});
  await service.loadRegion('metro');
  assert.ok(reads.includes('display.json'));
  assert.ok(!reads.includes(city.path));
});
