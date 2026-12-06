import test from 'node:test';
import assert from 'node:assert/strict';
import { validateContentFile } from '../src/content-file.js';
import { composeMapPlaces } from '../src/map-document-composition.js';
import { createMapContentLibrary } from '../src/map-content-library.js';
import { readFileSync } from 'node:fs';
import { japanReferenceSheet } from '../src/japan-land-seams.js';
import { coordinatesInSheet, positionOnSheet } from '../src/board-coordinates.js';
import { createBoardRegionIndex, createBoardResourceFetcher, createRuntimeFetcher } from '../src/region-pack-runtime.js';

const shop = '00120', parent = '00121', old = '00122', admin = '00019', inner = '00125';
const child = '@work:child/story/p0001';
const condition = (author, n, body) => ({
  id: '@work:' + author + '/story/ex_000' + n, title: body, body,
});
const work = (authorId, places, details = {}) => ({
  format: 'living-japan-author-places', schemaVersion: 2, mapId: 'japan',
  authorId, workId:'story', title:authorId, version:1, places, ...details,
});
const base = id => [shop,parent,admin,inner].includes(id) ? {
  id, name: id===admin ? '新宿区' : '原地图地点', type:id===admin ? '行政区' : '设施',
  isAdministrative:id===admin, regionCode:'13', ...(id===inner ? {parentId:parent} : {}),
} : null;
const aliases = async ids => ids.includes(old) ? { [old]:parent } : {};
const composition = (works, more = {}) => composeMapPlaces({works,basePlace:base,resolvePlaceAliases:aliases,protectAdministrative:true,...more});

test('板块包新字段严格同向，旧板块归属保留，官方普通短号可撤且私有与导航号码拒绝', () => {
  assert.equal(validateContentFile(work('pack', [], {packKind:'board-addon',targetBoardId:'japan',requiredRegionPackIds:['metro'],withdrawnPlaceIds:[shop]})).valid,true);
  assert.equal(validateContentFile(work('pack', [], {mapId:'history'})).valid,true);
  assert.equal(validateContentFile(work('pack', [], {targetBoardId:'history'})).valid,false);
  for(const id of ['00002','00003','U0000','ZZZZV'])
    assert.equal(validateContentFile(work('pack', [], {withdrawnPlaceIds:[id]})).valid,false);
});

test('借用日本陆面沿用原地图经纬坐标系，独立板块可落点并读回',()=>{
  const {nationalManifest:{projection}}=JSON.parse(readFileSync(new URL('../data/region-framework.json',import.meta.url)));
  const sheet=japanReferenceSheet(projection);
  for (const [longitude,latitude] of [[139.7,35.65],[141.35,43.06],[127.68,26.21]]) {
    const position=positionOnSheet({longitude,latitude},sheet);
    assert.ok(position);
    const roundTrip=coordinatesInSheet(...position,sheet);
    assert.ok(Math.abs(roundTrip.longitude-longitude)<1e-9);
    assert.ok(Math.abs(roundTrip.latitude-latitude)<1e-9);
  }
  assert.equal(positionOnSheet({longitude:2.35,latitude:48.85},sheet),null);
});

test('隔离板块在 iframe 传入页面 URL 时同样只提供本板块索引和图幅',async()=>{
  const baseUrl = 'https://lj.invalid/extension/';
  const board = {id:'fiction',name:'独立板块'};
  const paths = [];
  const fetcher = createRuntimeFetcher({baseUrl,index:createBoardRegionIndex(board),emptyRuntime:{},
    resourceFetcher:createBoardResourceFetcher(baseUrl,board.id,async url=>{
      paths.push(String(url)); return new Response('image');
    },['data/boards/history/artwork.svg'])});
  // String conversion models a URL from another browser frame, where instanceof URL is false.
  const frameUrl = path => ({toString:()=>new URL(path,baseUrl).href});
  assert.deepEqual((await (await fetcher(frameUrl('data/national/manifest.json'))).json()).activeRegionCodes,['fiction']);
  assert.equal((await fetcher(frameUrl('data/boards/history/directory.json'))).status,404);
  assert.equal((await fetcher(frameUrl('data/materials/official.json'))).status,404);
  assert.equal((await fetcher(frameUrl('data/boards/history/artwork.svg'))).status,200);
  assert.deepEqual(paths,[baseUrl+'data/boards/history/artwork.svg']);
});

test('独占所有外部覆盖字段和条件词条，保留地图底层与内置底稿的默认字段', async () => {
  const builtin=work('builtin',[{id:shop,name:'底稿名字',summary:'内置简介',body:'内置正文',exclusiveEntries:[condition('builtin',1,'内置条件')]}],{bundled:true});
  const low=work('low',[{id:shop, name:'低优名字',summary:'低优简介',body:'低优正文',type:'低优分类',exclusiveEntries:[condition('low',1,'低优条件')]}]);
  const high=work('high',[{id:shop,name:'高优名字',exclusiveEntries:[condition('high',1,'第一条'),condition('high',2,'第二条')],
    exclusiveEntryOrder:[condition('high',2,'顺序编号').id,condition('high',1,'顺序编号').id]}]);
  const [result]=(await composition([builtin,low,high])).places;
  assert.equal(result.name,'高优名字');
  assert.equal(result.summary,'内置简介');
  assert.equal(result.body,'内置正文');
  assert.equal(result.type,'设施');
  assert.deepEqual(result.exclusiveEntries.map(row=>row.title),['第二条','第一条']);
  assert.deepEqual((await composition([builtin,low,work('plain',[{id:shop,name:'仅改名字'}])])).places[0].exclusiveEntries,[]);
});

test('高优用旧号撤父会连带隐藏低优子孙，低优撤父败给依附真实父节点的高优子点', async () => {
  const grandchild='@work:child/story/p0002';
  const attached=work('child',[{id:child,name:'子店',parentId:parent},{id:grandchild,name:'孙店',parentId:child}]);
  const hide=work('hide',[],{withdrawnPlaceIds:[old]});
  const hidden=await composition([attached,hide]);
  assert.deepEqual(new Set(hidden.withdrawnIds),new Set([parent,child,grandchild]));
  assert.equal(hidden.places.length,0);
  const strongChild=await composition([hide,attached]);
  assert.equal(strongChild.withdrawnIds.includes(parent),false);
  assert.equal(strongChild.places.find(row=>row.id===child).parentId,parent);
  assert.equal((await composition([attached])).places.length,2);
  await assert.rejects(composition([work('hide',[],{withdrawnPlaceIds:[admin]})]), /行政/);
});

test('上级地区分块缺失时完整新点保父，稀疏补丁等待，包可用后恢复', async ()=>{
  const kinkiParent='0F0G8', kinkiPatch='0F0G9';
  const book=work('child',[{id:child,name:'旧站',parentId:kinkiParent,regionCode:'27'},{id:kinkiPatch,body:'稀疏正文'}],
    {requiredRegionPackIds:['kinki']});
  const index={regions:[{code:'27',available:false},{code:'13',available:true}],regionPackageIds:{27:'kinki',13:'metro'},adminNodes:[]};
  const missing=await composition([book],{regionScope:{japan:index,activePackIds:[]}});
  assert.equal(missing.places[0].parentId,kinkiParent);
  assert.equal(missing.places[0].regionCode,'27');
  assert.equal(missing.places.some(row=>row.id===kinkiPatch),false);
  assert.deepEqual(missing.missingRegionPackIds,['kinki']);
  const crossArea=work('child',[{id:child,name:'异地资料的子店',parentId:kinkiParent,regionCode:'13'}],
    {requiredRegionPackIds:['kinki']});
  const waiting=await composition([crossArea],{regionScope:{japan:index,activePackIds:['metro']}});
  assert.equal(waiting.places[0].parentId,kinkiParent);
  assert.deepEqual(waiting.missingRegionPackIds,['kinki']);
  const available=await composition([book],{regionScope:{japan:index,activePackIds:['kinki']},
    basePlace:id=>id===kinkiParent||id===kinkiPatch ? {id,name:'近畿地点',regionCode:'27'} : base(id)});
  assert.equal(available.places.some(row=>row.id===kinkiPatch),true);
  assert.equal(available.places.find(row=>row.id===child).parentId,kinkiParent);
});

function libraryFor(extra = {}) {
  const files=new Map();
  let mounted=0;
  const library=createMapContentLibrary({
    knownBoards:['japan','history'],resolveWorkAliases:(_board,ids,carried)=>aliases(ids,carried),
    transportFor:name=>({read:async ()=>structuredClone(files.get(name) || null),write:async next=>files.set(name,structuredClone(next))}),
    validatePlacement:(_work,_index,pair)=>composition(pair.works,pair),
    onActiveChange:async (_id,_index,commit)=>{await commit(); mounted++; return true;},
    ...extra,
  });
  return {library, mounts:()=>mounted};
}

test('同板块精确撞车预检与局部保序只提交一次，未安装母板块留库',async ()=>{
  const {library,mounts}=libraryFor();
  const books=[work('c',[{id:'00123',name:'丙'}]),work('b',[{id:parent,name:'乙'}]),work('a',[{id:shop,name:'甲'}])];
  for(const file of books) {
    await library.install(file);
    await library.setWorkEnabled('japan',file.authorId,'story',true);
  }
  await library.install(work('n',[],{withdrawnPlaceIds:[old]}));
  const plan=await library.inspectWorkEnable('japan','n','story');
  assert.deepEqual(plan.conflicts.map(row=>[row.authorId,row.placeIds]),[['b',[parent]]]);
  assert.equal((await library.setWorkEnabled('japan','n','story',true)).needsConflict,true);
  assert.equal(mounts(),3);
  await library.setWorkEnabled('japan','n','story',true,{decision:'prefer-new',conflictToken:plan.conflictToken});
  assert.deepEqual((await library.resolveSelection('japan')).works.map(row=>row.authorId),['c','b','n','a']);
  assert.equal(mounts(),4);
  await library.setWorkEnabled('japan','n','story',false);
  await library.setWorkEnabled('japan','n','story',true,{decision:'prefer-existing',conflictToken:plan.conflictToken});
  assert.deepEqual((await library.resolveSelection('japan')).works.map(row=>row.authorId),['c','n','b','a']);
  await library.setWorkEnabled('japan','n','story',false);
  await library.setWorkEnabled('japan','n','story',true,{decision:'replace',conflictToken:plan.conflictToken});
  assert.deepEqual((await library.resolveSelection('japan')).works.map(row=>row.authorId),['c','a','n']);
  await library.install(work('wait',[{id:child,name:'等母板块'}],{mapId:'waiting',targetBoardId:'waiting'}));
  const waiting=await library.inspectWorkEnable('waiting','wait','story');
  assert.equal(waiting.missingBoard,'waiting');
  assert.equal((await library.resolveSelection('waiting')).works.length,0);
});

test('已启用的改版先预检，取消时原已启用版保持，异板块不参加冲突', async ()=>{
  const {library,mounts}=libraryFor();
  const existing=work('first',[{id:shop,name:'旧名字'}]);
  const other=work('other',[{id:parent,name:'同板块其他包'}]);
  const history=work('historical',[{id:shop,name:'隔壁板块'}],{mapId:'history',targetBoardId:'history',packKind:'board-addon'});
  for(const file of [existing,other,history]){
    await library.install(file);
    await library.setWorkEnabled(file.mapId,file.authorId,'story',true);
  }
  const update={...existing,version:2,places:[{id:parent,name:'改动撞上其他包'}]};
  const blocked=await library.install(update);
  assert.deepEqual(blocked.conflicts.map(row=>row.authorId),['other']);
  assert.equal(mounts(),3);
  assert.equal((await library.resolveSelection('japan')).works[0].version,1);
  await library.install(update,{decision:'prefer-new',conflictToken:blocked.conflictToken});
  assert.equal(mounts(),4);
  assert.deepEqual((await library.resolveSelection('japan')).works.map(row=>[row.authorId,row.version]),[['other',1],['first',2]]);
  assert.deepEqual((await library.resolveSelection('history')).works.map(row=>row.authorId),['historical']);
});

test('撤父检测也沿底图既有中间父节点，显式解除的父关系尊重当前作品', async ()=>{
  const {library}=libraryFor({resolveWorkParent:async (_board,id)=>base(id)?.parentId});
  const low=work('child',[{id:child,name:'底图内间子店',parentId:inner}]);
  await library.install(low);
  await library.setWorkEnabled('japan','child','story',true);
  await library.install(work('hide',[],{withdrawnPlaceIds:[parent]}));
  const plan=await library.inspectWorkEnable('japan','hide','story');
  assert.deepEqual(plan.conflicts.map(row=>row.placeIds),[[parent]]);
  await library.setWorkEnabled('japan','hide','story',true,{decision:'prefer-new',conflictToken:plan.conflictToken});
  assert.equal((await library.prepareSelection('japan')).resolved.places.some(row=>row.id===child),false);
  await library.setWorkEnabled('japan','hide','story',false);
  await library.install(work('detach',[{id:inner,parentId:null}]));
  await library.setWorkEnabled('japan','detach','story',true);
  assert.deepEqual((await library.inspectWorkEnable('japan','hide','story')).conflicts,[]);
});

test('只改现成子店的稀疏作品也争用实际父链，高优撤父后子店从作品结果消失', async ()=>{
  const book=work('child',[{id:inner,summary:'原子店的低优稀疏补丁'}]);
  const hide=work('hide',[],{withdrawnPlaceIds:[parent]});
  const {library}=libraryFor({resolveWorkParent:async (_board,id)=>base(id)?.parentId});
  await library.install(book);
  await library.setWorkEnabled('japan','child','story',true);
  await library.install(hide);
  const contested=await library.inspectWorkEnable('japan','hide','story');
  assert.deepEqual(contested.conflicts.map(row=>row.placeIds),[[parent]]);
  const chosen=await composition([book,hide]);
  assert.deepEqual(new Set(chosen.withdrawnIds),new Set([parent,inner]));
  assert.equal(chosen.places.length,0);
});

test('地图层用旧父号的地点共享撤点与预检所用的有效父链',async ()=>{
  const mapFile={format:'living-japan-map',schemaVersion:1,mapId:'japan',baseBoardId:'japan',
    mapName:'旧号验收地图',authorId:'maker',version:1,places:[
      {id:parent,name:'现有父级'},{id:inner,name:'地图内间',parentId:old},{id:shop,name:'内间子店',parentId:inner}
    ]};
  const attached=work('child',[{id:inner,name:'只改地图内间名字'},{id:child,name:'新内容',parentId:inner}]);
  const hide=work('hide',[],{withdrawnPlaceIds:[parent]});
  const {library}=libraryFor();
  await library.install(mapFile);
  await library.install(attached);
  await library.setWorkEnabled('japan','child','story',true);
  await library.install(hide);
  const preview=await library.inspectWorkEnable('japan','hide','story');
  assert.deepEqual(preview.conflicts.map(row=>row.placeIds),[[parent]]);
  const result=await composition([attached,hide],{mapFile});
  assert.deepEqual(new Set(result.withdrawnIds),new Set([parent,inner,shop,child]));
  assert.equal(result.places.length,0);
  const restored=await composition([hide,attached],{mapFile});
  assert.equal(restored.withdrawnIds.length,0);
  assert.equal(restored.places.find(row=>row.id===inner).parentId,parent);
  assert.equal(restored.places.find(row=>row.id===child).parentId,inner);
});
