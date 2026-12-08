import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {BOARD_DEFINITIONS} from '../src/boards.js';
import {BOARD_ADMIN_LEVELS,allowsBoardRegionContainers,boardContainerLabel} from '../src/board-region-containers.js';
import {createBoardCatalog} from '../src/board-catalog.js';
import {createBoardRuntime} from '../src/board-runtime.js';
import {createBaselineEngine} from '../src/baseline.js';
import {applyAuthorPlaces} from '../src/author-place-data.js';
import {applyPlaceEdit,placeEditPermissions,applyPlaceEditsToData} from '../src/place-edits.js';
import {validateContentFile} from '../src/content-file.js';
import {createMapContentLibrary} from '../src/map-content-library.js';
import {composeMapPlaces} from '../src/map-document-composition.js';
import {buildWorkZipBundle,readWorkZipBundle,runWorkbenchPreflight} from '../src/workbench-zip.js';
import {administrativePlaceGroupId,placeTextGroupBlockReason} from '../src/living-area-expansion.js';
import {placeParentContexts} from '../src/place-identities.js';
import {placeReferenceType} from '../src/place-metadata.js';
import {effectivePeerQuota} from '../src/peer-quota-profiles.js';
import {selectContextualPeerPlaces} from '../src/peer-time-weights.js';
import {materialRegionPath,selectMaterialFragments} from '../src/material-library.js';

const [island,sect,shop]=[1,2,3].map(n=>'@work:sky/isles/p000'+n);
const webp='data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEALmk0mk0iIiIiIgBoSygA';
const header={format:'living-japan-author-places',schemaVersion:2,mapId:'japan',authorId:'sky',workId:'isles',title:'浮空群岛',version:1};
const places=[
  {id:island,name:'天衡',typeId:'board-admin:country',type:'浮空岛',hasSubMap:true,subMapImage:webp},
  {id:sect,name:'玄明',typeId:'board-admin:county',type:'宗门',parentId:island,hasSubMap:true,subMapImage:webp,subMapPos:{u:.3,v:.4}},
  {id:shop,name:'山下茶舍',type:'咖啡店',parentId:sect,subMapPos:{u:.6,v:.7},summary:'石桥旁的茶舍',body:'门口有一壶刚沏好的茶。'},
];

test('日本锁定官方行政目录，19个非日本板块、独立作品和旧版地域均按实际归属判断',()=>{
  assert.equal(BOARD_ADMIN_LEVELS.length,5);
  for(const board of BOARD_DEFINITIONS)assert.equal(allowsBoardRegionContainers({mapId:board.id}),board.id!=='japan');
  for(const packKind of [undefined,'board-addon']){
    assert.equal(validateContentFile({...header,...(packKind && {packKind}),places}).valid,false);
    assert.equal(validateContentFile({...header,mapId:'cloud',...(packKind && {packKind}),places}).valid,true);
  }
  assert.equal(runWorkbenchPreflight({...header,packKind:'board-addon',places}).gates[0].ok,false);
  assert.equal(validateContentFile({...header,places:[{id:island,name:'住宅地',typeId:'ex.living-belt.large-belt.ward-city-belt'}]}).valid,true);
  assert.equal(validateContentFile({...header,mapId:'cloud',places:[{id:island,typeId:'board-admin:wrong'}]}).valid,false);
  for(const level of BOARD_ADMIN_LEVELS)assert.equal(boardContainerLabel({typeId:level.id}),level.label);
  assert.equal(boardContainerLabel({typeId:'board-admin:city',type:'城邦'}),'城邦');
  assert.equal(boardContainerLabel({typeId:'board-admin:city',displayType:'城邦'}),'城邦');
});

test('日本制作时挂接的独立作品，跳级地域和两层 WebP 经四关、ZIP、装回、重开资料库及地区目录',async()=>{
  const draft={...header,packKind:'standalone-board',places};
  const bundle=await buildWorkZipBundle(draft), unpacked=await readWorkZipBundle(bundle.zipBytes);
  assert.ok(bundle.preflight.gates.every(g=>g.ok));assert.notEqual(unpacked.placesFile.mapId,'japan');
  assert.ok(validateContentFile(unpacked.placesFile,{strictWorkRelease:true}).valid);
  assert.equal(unpacked.mapFile.sheets.length,2);
  const store=new Map(),transportFor=filename=>({filename,read:async()=>structuredClone(store.get(filename)??null),write:async v=>store.set(filename,structuredClone(v))});
  const open=()=>createMapContentLibrary({transportFor,knownBoards:['japan']});
  const library=open(), mapId=unpacked.mapFile.mapId;
  await library.saveDraft(draft);
  assert.deepEqual((await library.readDraft('japan','sky','isles')).places,places);
  const geometry={...unpacked.mapFile,mapId:'japan',baseBoardId:'japan',places:[
    {id:'00005',name:'天衡',typeId:'board-admin:country',type:'浮空岛'}]};
  const anchored={...header,places:[],reserveAnchors:[{id:'00005',name:'天衡',type:'浮空岛',typeId:'board-admin:country',
    anchorRole:'regional',regionCode:'JP',adminNodeId:null,coordinates:null,parentIds:[]}]};
  for(const input of [draft,geometry,{...draft,targetBoardId:'cloud'},{...geometry,targetBoardId:'cloud'},anchored]){
    assert.equal(validateContentFile(input,{knownBoards:['japan']}).valid,false);
    await assert.rejects(library.inspectInstall(input),/日本真实地图/);
    await assert.rejects(library.install(input),/日本真实地图/);
  }
  await assert.rejects(composeMapPlaces({works:[draft],basePlace:async()=>null,
    protectAdministrative:true,regionScope:{boardId:'japan'}}),/日本真实地图/);
  await library.install(unpacked.mapFile);await library.install(unpacked.placesFile);
  await library.setWorkEnabled(mapId,'sky','isles',true);
  const reopened=open(), pair=await reopened.resolveSelection(mapId,await reopened.list(),{runtime:true});
  const composed=await composeMapPlaces({...pair, basePlace:async()=>null});
  const board={id:mapId,name:'云海',places:composed.places}, data={};
  const catalog=createBoardCatalog(board,{data});
  const membership=await catalog.resolve(shop), root=await catalog.resolve(island), branch=await catalog.resolve(sect);
  assert.deepEqual(membership.adminPath,[island,sect]);
  assert.deepEqual(membership.adminNodes.map(n=>n.displayType),['浮空岛','宗门']);
  assert.equal(root.type,'浮空岛');assert.equal(branch.isAdministrative,true);assert.equal(branch.kind,'county');
  assert.equal(root.hasChildren,true);assert.equal(branch.hasChildren,true);
  assert.equal(placeReferenceType(branch),'宗门');
  assert.deepEqual(placeParentContexts(membership,data).map(n=>[n.id,n.type]),[[island,'浮空岛'],[sect,'宗门']]);
  assert.deepEqual(materialRegionPath({regions:data.boardFolderRegions},membership.climateRegionId).map(n=>n.id),[island,sect]);
  assert.deepEqual((await catalog.browsePage(sect,{})).items.map(n=>n.id),[shop]);
  assert.ok(unpacked.placesFile.places.filter(row=>row.hasSubMap).every(row=>row.subMapImage));
  assert.equal(branch.coordinates.mapId,root.coordinates.mapId);
  assert.notEqual(membership.coordinates.mapId,branch.coordinates.mapId);
  catalog.destroy();
});

test('个人改称与回切普通点留住原父级；地域整区暂停作用于聊天、正文和材料，所有地域禁入街边配额',async()=>{
  const board={id:'cloud',name:'云海',places},template=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url)));
  const data=applyAuthorPlaces(createBoardRuntime(template,board),{places});
  const catalog=createBoardCatalog(board,{data}), root=await catalog.resolve(island), branch=await catalog.resolve(sect), child=await catalog.resolve(shop);
  assert.equal(placeEditPermissions(branch).structure,true);
  const edit=values=>applyPlaceEdit(branch,{placeEdits:{overrides:{[sect]:values}}});
  const renamed=edit({type:'洞天',typeId:branch.typeId});
  assert.equal(renamed.displayType,'洞天');assert.equal(renamed.parentId,island);
  const changed=edit({type:'地点',typeId:'in.dining.noodles.ramen'});
  assert.equal(changed.isAdministrative,false);assert.equal(changed.parentId,island);
  applyPlaceEditsToData(data,{});
  assert.deepEqual(data.canonicalPlaceContexts.rows[shop].adminPath,[island,sect]);
  const engine=createBaselineEngine(data);
  const words=[{mes:'我来到山下茶舍。',is_user:true}];
  const settings=engine.normalizeSettings({masterEnabled:true});
  const active=await catalog.prepare.prepareRequest(words,settings,{engine});
  assert.deepEqual(active.directPlaceIds,[shop]);
  const clockOff={...settings,groups:{...settings.groups,[administrativePlaceGroupId(island)]:false}};
  const paused=await catalog.prepare.prepareRequest(words,clockOff,{engine,focusPlaceId:shop});
  assert.deepEqual(paused.directPlaceIds,[]);
  assert.match(placeTextGroupBlockReason(clockOff,child),/control_group_off/);
  assert.deepEqual(selectMaterialFragments({data:engine.data,settings:clockOff,placeContexts:[{entity:child}]}).diagnostics.contexts,[]);
  const regionSlots=[root,branch];
  for(const row of regionSlots)assert.equal(effectivePeerQuota({peerQuotaScene:'uniform',peerUniformQuota:20},row.typeId),0);
  const pool=selectContextualPeerPlaces([...regionSlots,child],{settings,ignoreCategoryQuotas:true,data:engine.data});
  assert.deepEqual(pool.candidateIds,[shop]);
  const blockedPool=selectContextualPeerPlaces([...regionSlots,child],{settings:clockOff,ignoreCategoryQuotas:true,data:engine.data});
  assert.deepEqual(blockedPool.candidateIds,[]);
  const run=engine.runEngine(words,settings,active);
  assert.match(run.prompt,/天衡（浮空岛）\s*›\s*玄明（宗门）/);
  const stopped=engine.runEngine(words,clockOff,{...active,focusPlace:child});
  assert.doesNotMatch(stopped.prompt,/门口有一壶刚沏好的茶|石桥旁的茶舍/);
  const again=await catalog.prepare.prepareRequest(words,settings,{engine});
  assert.deepEqual(again.directPlaceIds,[shop]);
  catalog.destroy();
});
