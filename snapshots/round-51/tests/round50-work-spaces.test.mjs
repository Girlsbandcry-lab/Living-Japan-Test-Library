import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createMapContentLibrary} from '../src/map-content-library.js';
import {composeMapPlaces} from '../src/map-document-composition.js';
import {createCanonicalContextPreparer} from '../src/place-identities.js';
import {createBaselineEngine} from '../src/baseline.js';
import {createCatalog} from '../src/catalog.js';
import {captureWorkAnchors} from '../src/work-reserve-anchors.js';

const parent='@work:studio/upstream/p0001', child='@work:studio/story/p0001', reserve='0F0G7', retired='0BIGL';
const ward={id:'00011',kind:'special_ward',name:'新宿区',regionCode:'13'};
const index={regions:[{code:'13'},{code:'14'}],adminNodes:[ward],canonicalPlaces:{},runtimeSource:{kind:'overture'}};
const file=(workId,places)=>({format:'living-japan-author-places',schemaVersion:1,mapId:'japan',authorId:'studio',workId,title:workId,version:1,places});
const point={id:child,name:'里世界车站',searchAliases:['潮汐门'],originalName:'废弃月台',type:'车站',body:'独立场景'};

function libraryFor(basePlace=()=>null,reserveStatus=()=>null) {
  const files=new Map();
  return createMapContentLibrary({knownBoards:['japan'],transportFor:name=>({
    read:async()=>structuredClone(files.get(name)??null),write:async body=>files.set(name,structuredClone(body))}),
    validatePlacement:(_file,_index,pair)=>composeMapPlaces({...pair,basePlace,reserveStatus,regionScope:{japan:index}})});
}

test('作品B在A从未安装、启用、停用与再次启用时均保留同一子点和原父号',async()=>{
  const library=libraryFor(), source=file('story',[{...point,parentId:parent,regionCode:'00'}]);
  const portable=await library.preflightDraftExport(source);
  assert.deepEqual(JSON.parse(library.exportFile(portable)),source);
  await library.install(portable);
  await library.setWorkEnabled('japan','studio','story',true);
  const rows=async()=>(await library.prepareSelection('japan')).resolved.places;
  assert.equal((await rows())[0].parentId,parent);
  await library.install(file('upstream',[{id:parent,name:'石镜楼',regionCode:'14'}]));
  for(const enabled of [true,false,true]){
    await library.setWorkEnabled('japan','studio','upstream',enabled);
    const current=await rows(),place=current.find(r=>r.id===child);
    assert.equal(current.some(r=>r.id===parent),enabled);
    assert.equal(place.parentId,parent);
    assert.equal(place.regionCode,enabled?'14':'00');
  }
});

test('储备与已剔除父号可随完整作品进出；错号、同作品缺号及仅正文补丁仍受校验',async()=>{
  const status=id=>id===reserve?'uninstalled':id===retired?'excluded':null;
  const library=libraryFor(()=>null,status);
  for(const id of [reserve,retired]){
    const source=file('story',[{...point,parentId:id,regionCode:'14'}]);
    const exported=await library.preflightDraftExport(source,{reserveStatus:status,basePlace:()=>null});
    assert.equal(exported.places[0].parentId,id);
    assert.equal(exported.reserveAnchors,undefined);
    const result=await composeMapPlaces({works:[source],basePlace:()=>null,reserveStatus:status,regionScope:{japan:index}});
    assert.equal(result.places[0].parentId,id);
    assert.equal(result.places[0].regionCode,'14');
  }
  for(const id of ['00049','@work:studio/story/p0002'])
    await assert.rejects(library.preflightDraftExport(file('story',[{...point,parentId:id}])),/找不到上级/);
  await assert.rejects(library.preflightDraftExport(file('story',[{id:reserve,body:'稀疏正文'}]),{reserveStatus:status}),/先安装并启用/);
  const partial={reserveStatus:id=>id===reserve?'installed':'uninstalled',basePlace:id=>({
    id,name:'旧铺',regionCode:'14',related:[{id:retired,kind:'within'}]})};
  await assert.rejects(captureWorkAnchors(file('story',[{id:reserve,body:'稀疏正文'}]),partial,{requireAvailable:true}),/先安装并启用/);
});

test('上游已经启用时，导出与安装继续核对声明辖区及跨作品的循环',async()=>{
  const library=libraryFor();
  await library.install(file('upstream',[{id:parent,name:'石镜楼',regionCode:'14',parentId:child}]));
  await library.setWorkEnabled('japan','studio','upstream',true);
  const cycle=file('story',[{...point,parentId:parent}]);
  await assert.rejects(library.preflightDraftExport(cycle),/循环上级/);
  await assert.rejects(library.install(cycle),/循环上级/);
  await library.install({...file('upstream',[{id:parent,name:'石镜楼',regionCode:'14'}]),version:2});
  const wrongRegion=file('story',[{...point,regionCode:'13',parentId:parent}]);
  await assert.rejects(library.preflightDraftExport(wrongRegion),/不一致/);
  await assert.rejects(library.install(wrongRegion),/不一致/);
});

test('当前独立地点精准现名和别名可激活，旧原名、同名、错辖区与普通储备不命中',async()=>{
  const data=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  let rows=[{...point,kind:'poi',regionCode:'00',nameSurfaceVersion:1}];
  const active=new Set([child,'ZZZZZ']);
  const catalog={activationCandidates:async()=>rows,unassignedFor:async row=>active.has(row.id)?{parentId:null}:null};
  const prepare=await createCanonicalContextPreparer({data,index,catalog}),engine=createBaselineEngine(data);
  const match=async text=>(await prepare.prepareRequest([{is_user:true,mes:text}],{}, {engine,matchOnly:true})).directPlaceIds;
  for(const text of ['到里世界车站集合','走进潮汐门']) assert.deepEqual(await match(text),[child]);
  for(const text of ['走进废弃月台','走进潮汐','新宿区的里世界车站']) assert.deepEqual(await match(text),[]);
  rows.push({...rows[0],id:'ZZZZZ'});
  assert.deepEqual(await match('到里世界车站集合'),[]);
  rows=rows.slice(1);
  assert.deepEqual(await match('走进潮汐门'),['ZZZZZ']);
  rows.push({...rows[0],id:reserve,regionCode:'13',adminNodeId:ward.id});
  assert.deepEqual(await match('到里世界车站集合'),[]);
  assert.deepEqual(await match('新宿区的里世界车站'),[reserve]);
  rows=[{...rows[0],id:reserve}];
  assert.deepEqual(await match('走进潮汐门'),[]);
});

test('真实目录中的作品与私人的独立地点沿聊天入口召回，停用作品后立刻退出',async()=>{
  const data=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  const regional={...index,identityScheme:{navigationRootId:'00002',unassignedId:'00003'},
    views:[{code:'metro',regionCodes:['13','14']}],canonicalPlaces:{nameSurfaceVersion:1,parts:[],catalogIndex:{parts:[]},geographicIndex:{parts:[]}}};
  const catalog=createCatalog({baseUrl:'https://fixture.invalid/',useWorker:false,fetcher:async()=>Response.json(regional)});
  try {
    await catalog.loadIndex();
    const {places}=await composeMapPlaces({works:[file('story',[{...point,parentId:null,regionCode:'00'}])],
      basePlace:()=>null,regionScope:{japan:index}});
    catalog.setAuthorPlaces(places);
    catalog.setPersonalPlaces({placeEdits:{created:{ZZZZZ:{name:'星灯小屋',searchAliases:['夜灯间'],regionCode:'00',parentId:null}},overrides:{}}});
    const prepare=await createCanonicalContextPreparer({data,index:regional,catalog}),engine=createBaselineEngine(data);
    const match=async text=>(await prepare.prepareRequest([{is_user:true,mes:text}],{}, {engine,matchOnly:true})).directPlaceIds;
    assert.deepEqual(await match('到潮汐门集合'),[child]);
    assert.deepEqual(await match('到夜灯间集合'),['ZZZZZ']);
    catalog.setAuthorPlaces([]);
    assert.deepEqual(await match('到潮汐门集合'),[]);
  } finally {catalog.destroy();}
});
