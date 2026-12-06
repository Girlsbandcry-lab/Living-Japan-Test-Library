import test from 'node:test';
import assert from 'node:assert/strict';
import { createMapContentLibrary } from '../src/map-content-library.js';
import { resolveMapContent } from '../src/map-place-composition.js';
import { workChangeNotices } from '../ui/local-work-list.js';
import { copyPublications } from '../src/publication-copy.js';
import { composeMapPlaces } from '../src/map-document-composition.js';
import { captureWorkAnchors } from '../src/work-reserve-anchors.js';
import { createCanonicalContextPreparer } from '../src/place-identities.js';
import { createBaselineEngine } from '../src/baseline.js';
import { createSession } from '../src/session.js';
import { readFile } from 'node:fs/promises';

const shop = '0F0G7', other = '0F0G8', parentA = '00005', parentB = '00006', district = '00004';
const index = { regions:[{code:'13'},{code:'14'}], adminNodes:[{id:district,regionCode:'13',kind:'city'}] };
const local = {id:shop,name:'旧咖啡馆',type:'咖啡馆',typeId:'food.cafe',anchorRole:'ordinary',
  coordinates:{latitude:35,longitude:139},adminNodeId:district,regionCode:'13',
  related:[{id:parentA,kind:'within'},{id:parentB,kind:'within'}]};
const file = {format:'living-japan-author-places',schemaVersion:1,mapId:'japan',authorId:'writer',workId:'shops',
  title:'散步',version:1,places:[{id:shop,summary:'手写简介'}]};

function setup() {
  let official = local;
  const status = id => id === shop ? (official ? 'installed' : 'uninstalled') : null;
  const basePlace = id => id === shop ? official : [district,parentA,parentB].includes(id)
    ? {id,name:id,regionCode:id === parentB ? '14' : '13'} : null;
  const terrain = {loadIndex:async()=>index,resolveTerrain:basePlace,reserveStatus:status};
  const compose = works => resolveMapContent({id:'japan',work:works.at(-1),works},{terrainCatalog:terrain});
  const files = new Map();
  const transportFor = name => ({read:async()=>structuredClone(files.get(name) ?? null),
    write:async value=>files.set(name,structuredClone(value))});
  const library = createMapContentLibrary({knownBoards:['japan'],transportFor,placementKey:()=>status(shop),
    validatePlacement:(_file,_index,pair)=>compose(pair.works)});
  return {set:row=>{official=row;},compose,library,source:{basePlace,reserveStatus:status}};
}

test('旧稀疏作品可安装启用，保留原稿，重装储备后自动恢复；未知编号仍报错', async () => {
  const {set,library,compose} = setup();
  set(null);
  await library.install(JSON.stringify(file));
  const receipt = await library.setWorkEnabled('japan','writer','shops',true);
  assert.deepEqual(workChangeNotices(receipt),['部分街角小店引用需安装并启用对应地区「街角储备」后显示']);
  assert.deepEqual(await library.active('japan'),file);
  assert.deepEqual((await library.prepareSelection('japan')).resolved.content.places,[]);
  await assert.rejects(compose([{...file,places:[{id:other,summary:'未知'}]}]),/在地图中不存在/);
  set(local);
  const content = (await library.prepareSelection('japan')).resolved.content;
  assert.equal(content.places[0].summary,'手写简介');
  assert.equal(content.places[0].id,shop);
});

test('新版导出从公开地理取锚点；断开储备仍保留双父与辖区；更新后的官方和显式改稿各自优先', async () => {
  const {set,compose,library,source} = setup();
  const released = await library.preflightDraftExport(file,source);
  assert.equal(released.schemaVersion,2);
  assert.deepEqual(released.places,file.places);
  assert.equal(released.reserveAnchors.length,1);
  assert.deepEqual(released.reserveAnchors[0].parentIds,[parentA,parentB]);
  set(null);
  await library.install(released);
  await library.setWorkEnabled('japan','writer','shops',true);
  let rows = (await library.prepareSelection('japan')).resolved.content.places;
  assert.equal(rows.length,1);
  assert.equal(rows[0].name,local.name);
  assert.equal(rows[0].regionCode,'13');
  assert.equal(rows[0].adminNodeId,district);
  assert.deepEqual(rows[0].related.map(r=>r.id),[parentA,parentB]);
  assert.equal(rows[0].authoredParentOverride,undefined);
  assert.notEqual(rows[0].authorSearchMatchesBase,true);
  const moved = {...local,name:'改名后咖啡馆',coordinates:null,related:[{id:parentB,kind:'within'}]};
  set(moved);
  rows = (await compose([released])).content.places;
  assert.equal(rows.length,1);
  assert.equal(rows[0].name,moved.name);
  assert.equal(rows[0].coordinates,null);
  assert.deepEqual(rows[0].related.map(r=>r.id),[parentB]);
  const withName = {...released, places:[{...released.places[0],name:'作者店名',parentId:parentA}]};
  assert.equal((await compose([withName])).content.places[0].name,'作者店名');
  set(null);
  const lower = {...file,places:[{id:shop,name:'较低作品名',parentId:parentB}]};
  const winner = (await compose([lower,released])).content.places[0];
  assert.equal(winner.name,local.name);
  assert.deepEqual(winner.related.map(row=>row.id),[parentA,parentB]);
});

test('只抄所选作品的储备资料；携带的父店随稿显示，缺少父店时保留具名子点与原父号', async () => {
  const {set,library,source,compose} = setup();
  const own = '@work:writer/shops/p0001';
  const child = {...file,places:[{id:own,name:'作者场景',parentId:shop}]};
  const released = await library.preflightDraftExport(child,source);
  set(null);
  const legacy = (await compose([child])).content;
  assert.deepEqual(legacy.places.map(row=>[row.id,row.parentId]),[[own,shop]]);
  const portable = (await compose([released])).content;
  assert.deepEqual(new Set(portable.places.map(row=>row.id)),new Set([shop,own]));
  assert.equal(portable.places.find(row=>row.id===own).parentId,shop);
  const selected = await copyPublications({sourceWork:released,sourceBasePlace:source.basePlace,reserveStatus:source.reserveStatus,
    placeIds:[own],target:{authorId:'reader',mapId:'japan'},knownBoards:['japan']});
  assert.deepEqual(selected.workFile.reserveAnchors,released.reserveAnchors);
  assert.equal(selected.mapFile,null);
  const detached = await library.preflightDraftExport(child,source);
  assert.deepEqual(detached.places,child.places);
  assert.equal(detached.reserveAnchors,undefined);
  set(local);
  const fresh = await copyPublications({sourceWork:file,sourceBasePlace:source.basePlace,reserveStatus:source.reserveStatus,
    placeIds:[shop],target:{authorId:'reader',mapId:'japan'},knownBoards:['japan']});
  assert.equal(fresh.mapFile,null);
  assert.deepEqual(fresh.workFile.places,file.places);
  assert.equal(fresh.workFile.reserveAnchors[0].id,shop);
});

test('新宿真实父链：大久保公园一带是直接上级，歌舞伎町只作祖先', async () => {
  const {set,compose,library,source} = setup();
  const cafe = {...local, name:'クール', related:[{id:parentA,kind:'within',membershipKind:'district_member'}],
    parents:[{id:parentA,regionCode:'13',membershipKind:'district_member'}],activationParentIds:[parentA,parentB]};
  set(cafe);
  const exported = await library.preflightDraftExport(file,source);
  assert.deepEqual(exported.reserveAnchors[0].parentIds,[parentA]);
  set(null);
  const restored = (await compose([exported])).content.places[0];
  assert.deepEqual(restored.related.map(edge=>edge.id),[parentA]);
});

test('船桥FACE旧号和有效号只生成一处地点，作品文件不迁写，父级和车站用同一有效号', async () => {
  const old='02L9X',id='02L91',otherOld='02L9Y',child='@work:writer/shops/p0001';
  const raw={...local,id,name:'全家 船桥FACE'};
  const aliases={ [old]:id,[otherOld]:id };
  const basePlace=key=>key===id || aliases[key] ? raw : null;
  const resolvePlaceAliases=async ids=>Object.fromEntries(ids.filter(key=>aliases[key]).map(key=>[key,aliases[key]]));
  const work={...file,places:[{id,name:'新版名'},{id:old,name:'旧号名',summary:'旧引用'},
    {id:child,name:'楼上',parentId:old,mapStationId:otherOld}]};
  const bytes=JSON.stringify(work);
  const exported=await captureWorkAnchors(work,{reserveStatus:key=>basePlace(key) ? 'installed' : null,basePlace,resolvePlaceAliases});
  assert.equal(exported.reserveAnchors.length,1);
  assert.deepEqual(new Set(exported.reserveAnchors[0].referenceIds),new Set([old,otherOld]));
  assert.deepEqual(exported.places,work.places);
  const high={...file,places:[{id:old,name:'高层名'}]};
  for(const [works,lookup,redirect] of [[[work,high],basePlace,resolvePlaceAliases],[[exported,high],()=>null,undefined]]) {
    const result=await composeMapPlaces({works,basePlace:lookup,resolvePlaceAliases:redirect});
    assert.deepEqual(new Set(result.places.map(row=>row.id)),new Set([id,child]));
    assert.equal(result.places.find(row=>row.id===id).name,'高层名');
    assert.equal(result.places.find(row=>row.id===id).summary,undefined);
    assert.equal(result.places.find(row=>row.id===child).parentId,id);
    assert.equal(result.places.find(row=>row.id===child).mapStationId,id);
  }
  const sameLayer=await composeMapPlaces({works:[work],basePlace,resolvePlaceAliases});
  assert.equal(sameLayer.places.find(row=>row.id===id).name,'新版名');
  assert.equal(JSON.stringify(work),bytes);
});

test('旧个人编号只在读入时投影，个人改名、正文、专属和收藏落在有效编号上', async () => {
  const old='02L9X',id='02L91';
  const saved={placeEdits:{created:{},overrides:{[old]:{name:'旧号个人名',summary:'旧号简介'},[id]:{name:'有效号个人名'}}},
    personalPlaces:{[old]:{id:old,name:'旧号个人名'}},placeBodyOverrides:{[old]:{main:{placeId:old,body:'常驻'}}},
    placeExclusiveEntries:{[old]:[{id:'pex_02l9x_01',placeId:old,title:'个人稿',body:'正文'}]},
    livingJapanSettings:{favoritePlaceIds:[old,id]},materialLibrary:{places:{},bindings:{}}};
  const bytes=JSON.stringify(saved);
  const data=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  const catalog={resolvePlaceAliases:async ids=>ids.includes(old) ? {[old]:id} : {},resolve:async()=>null};
  const prepare=await createCanonicalContextPreparer({data,index:{canonicalPlaces:{},runtimeSource:{kind:'overture'}},catalog});
  await prepare(saved);
  const view=prepare.runtimeState(saved);
  const session=createSession({engine:createBaselineEngine(data),store:{read:()=>saved},prepareUserData:prepare});
  assert.deepEqual(session.engine.data.placeEdits.overrides[id],{name:'有效号个人名',summary:'旧号简介'});
  assert.equal(view.personalPlaces[id].id,id);
  assert.deepEqual(view.livingJapanSettings.favoritePlaceIds,[id]);
  assert.equal(view.placeBodyOverrides[id].main.placeId,id);
  assert.equal(view.placeExclusiveEntries[id][0].id,'pex_02l9x_01');
  assert.equal(view.placeExclusiveEntries[id][0].placeId,id);
  assert.deepEqual(prepare.storedPlaceIds(id),[id,old]);
  assert.equal(JSON.stringify(saved),bytes);
});
