import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {spatialPlaceTypeIndex} from '../src/spatial-place-types.js';
import {spatialBadgeGraphic} from '../src/spatial-category-badge.js';
import {placeTypeChoices, searchPlaceTypes} from '../src/place-type-choices.js';
import {createSharedMaterials} from '../src/shared-materials.js';
import {materialOwnFragmentId} from '../src/material-library.js';
import {JAPAN_SPATIAL_DIRECTORY} from '../data/materials/japan-spatial-directory.js';
import {createWorkbenchCategory,recordWorkbenchType,workbenchSpatialTree,workbenchTypeChoices,workbenchTypeDirectory} from '../src/workbench-spatial-categories.js';
import {validateContentFile} from '../src/content-file.js';
import {copyPickedEntriesToDraft,createWorkbenchSourcePicker} from '../src/workbench-picker.js';
import {buildWorkZipBundle,readWorkZipBundle} from '../src/workbench-zip.js';
import {placeReferenceType} from '../src/place-metadata.js';

test('自建四层分类按实际父编号继承；当前板块独占搜索和默认图标', () => {
  const cat = (id,name,layer,parentId) => ({id,name,layer,parentId});
  const rows = [cat('realm','王都','IN'),cat('guild','法师公会','IN','realm'),
    cat('room','炼金工坊','IN','guild'),cat('stash','魔药窖','IN','room'),cat('trail','苔藓山径','EX')];
  const index = spatialPlaceTypeIndex(rows);
  assert.deepEqual(index.byId.get('stash').pathIds,['realm','guild','room','stash']);
  assert.equal(index.byId.get('stash').iconId,index.byId.get('realm').iconId);
  assert.equal(spatialBadgeGraphic(index.byId.get('stash').iconId).glyph,'王都');
  assert.equal(spatialBadgeGraphic(index.byId.get('trail').iconId).glyph,'苔藓');
  const choices = placeTypeChoices(rows);
  for (const term of ['魔药窖','mó yào jiào','myj','炼金 myj']) assert.deepEqual(searchPlaceTypes(choices,term).map(r=>r.id),['stash']);
  assert.deepEqual(searchPlaceTypes(choices,'便利店'),[]);
  const home = JAPAN_SPATIAL_DIRECTORY.find(r=>r.id==='in.private-home');
  const privateRow = spatialPlaceTypeIndex([home,cat('new-room','私人阁楼','IN',home.id)]).byId.get('new-room');
  assert.equal(privateRow.iconId,home.iconId);
  assert.equal(privateRow.standardId,home.id);
  assert.equal(privateRow.isPrivatePlace,true);
  assert.equal(privateRow.peerQuotaZero,true);
});

test('作品的空分类与父夹正文使用可跨地点和词条引用的编号，停用与重开都遵守采用状态', async () => {
  const mapId='fantasy', files=new Map();
  const open=()=>createSharedMaterials({mapId, transportFor:key=>({
    read:async()=>structuredClone(files.get(key)), write:async value=>files.set(key,structuredClone(value)),
  })});
  const root={id:'castle-guild',canonicalId:'castle-guild',name:'公会',nodeRole:'place_type',layer:'IN'};
  const leaf={...root,id:'castle-cellar',canonicalId:'castle-cellar',name:'药窖',parentId:root.id};
  const shared=open(); await shared.load();
  const work=await shared.receive({format:'living-japan-materials',schemaVersion:1,mapId,authorId:'writer',workId:'castle',title:'王都',version:1,
    regions:[],bindings:[],categories:[root,leaf],fragments:[
      {id:'guild-base',categoryId:root.id,title:'常设',regionId:'@any',body:'公会常设通稿',ownBody:true},
    ]});
  await shared.adopt(work.key,work.version);
  const ref=shared.registration().fragments[materialOwnFragmentId(root.id)].sharedBodyRef;
  assert.equal(shared.registration().categories[leaf.id].parentId,root.id);
  assert.equal(shared.list()[0].fragments[0].runtimeId,materialOwnFragmentId(root.id));
  const reopen=open(); await reopen.load();
  assert.equal(reopen.registration().fragments[materialOwnFragmentId(root.id)].sharedBodyRef.hash,ref.hash);
  await reopen.adopt(work.key,null);
  assert.equal(reopen.registration().categories[leaf.id],undefined);
});

test('制作台按编号保存同名户外素材标签与地点分类，作者文件可原样重开', () => {
  const draft={format:'living-japan-author-places',schemaVersion:1,mapId:'river',authorId:'writer',workId:'park',title:'河岸',version:1,places:[]};
  const root={id:'look',name:'水岸',layer:'EX',nodeRole:'material_tag',spatialKind:'folder'};
  const tag={id:'moss',parentId:'look',name:'青苔',layer:'EX',nodeRole:'material_tag',activationKeywords:['石上青苔'],
    headingMode:'formal',displayTitle:'石上的青意'};
  const bridge={board:{id:'river'},engine:{data:{materialLibrary:{categories:{look:root,moss:tag}}}}};
  const initial=workbenchSpatialTree(draft,bridge);
  recordWorkbenchType(draft,tag.id,initial.categories);
  const place=createWorkbenchCategory(draft,{layer:'EX',name:'水岸'},bridge);
  const leaf=createWorkbenchCategory(draft,{layer:'EX',parentId:place.id,name:'青苔'},bridge);
  draft.workbenchRegions=[{id:'bank',name:'河湾',prefectureCodes:['13']}];
  draft.workbenchMaterials=[
    {id:'soil',ch:'EX',categoryId:tag.id,ownBody:false,conditions:{weekdays:[0,6],startTime:'18:00'},
      regionId:'bank',pendingCondition:false,defaultEnabled:false,scopeNote:'河岸',sourcePath:'水岸/青苔.md',headingMode:'formal',
      displayTitle:'苔面',branch:'水岸／青苔',title:'傍晚',body:'石上有青苔。'},
    {id:'walk',ch:'EX',branch:'水岸／青苔',title:'散步',body:'路边有台阶。'},
  ];
  assert.deepEqual(validateContentFile(draft).errors,[]);
  const local=structuredClone(draft), tree=workbenchSpatialTree(local);
  assert.deepEqual(tree.categories.get(tag.id),tag);
  assert.equal(tree.categories.get(tag.id).parentId,root.id);
  assert.deepEqual([...tree.materialIds.values()],[tag.id,leaf.id]);
  assert.ok(!tree.rows.has(tag.id) && !tree.rows.has(root.id));
  assert.ok(workbenchTypeChoices(local).every(row=>row.id!==tag.id && row.id!==root.id));
  assert.doesNotMatch(workbenchTypeDirectory(tree.rows),/石上的青意|石上青苔/u);
  assert.throws(()=>createWorkbenchCategory(local,{layer:'EX',parentId:root.id,name:'石阶'}),/上级/);
});

test('收稿把结构化空间素材标签保存在原编号并逐字保留正文，未结构化的稿件仍解析', async () => {
  const files=new Map(), mapId='river';
  const shared=createSharedMaterials({mapId,transportFor:key=>({
    read:async()=>structuredClone(files.get(key)),write:async value=>files.set(key,structuredClone(value)),
  })});
  await shared.load();
  const body='  雨后的石阶。\r\n天气：刻在标牌上的两个字。\r\n ';
  const results=await shared.receive({format:'living-japan-materials',schemaVersion:1,mapId,authorId:'writer',workId:'moss',title:'溪涧',version:1,
    categories:[{id:'stone',canonicalId:'stone',nodeRole:'material_tag',name:'青石',layer:'EX'}, {id:'other',name:'旧稿',layer:'EX'}],fragments:[
      {id:'green',categoryId:'stone',regionId:'@any',title:'常设',ownBody:true,body},
      {id:'stone-evening',categoryId:'stone',regionId:'@any',title:'停用备用',ownBody:false,defaultEnabled:false,body},
      {id:'grey',categoryId:'other',regionId:'@any',title:'旧稿',body:'  灰色石阶。\r\n '},
      {id:'white',categoryId:'stone',regionId:'@any',title:'无结构旧稿',body:'  白色石阶。\r\n '},
    ]});
  await shared.adopt(results.key,results.version);
  const library=shared.registration(), base=library.fragments[materialOwnFragmentId('stone')];
  assert.equal(library.categories.stone.nodeRole,'material_tag');
  assert.equal(library.categories.stone.canOwnBody,true);
  assert.equal(base.categoryId,'stone');
  assert.equal(files.get('living-japan-material-body-'+base.sharedBodyRef.hash+'.json'),body);
  const slice=Object.values(library.fragments).find(row=>row.title==='停用备用');
  assert.equal(slice.ownBody,false);
  assert.equal(slice.sharedBodyRef.hash,base.sharedBodyRef.hash);
  const other=Object.values(library.fragments).find(row=>row.title==='旧稿');
  assert.equal(files.get('living-japan-material-body-'+other.sharedBodyRef.hash+'.json'),'灰色石阶。');
  const unstructured=Object.values(library.fragments).find(row=>row.title==='无结构旧稿');
  assert.equal(files.get('living-japan-material-body-'+unstructured.sharedBodyRef.hash+'.json'),'白色石阶。');
});

test('独立板块挑入真实便利店切片时，ZIP 和采用后的地点沿用官方归纳签', async () => {
  const input=JSON.parse(await readFile(new URL('../data/materials/japan-venues-gemini-v2.json',import.meta.url),'utf8'));
  const picker=createWorkbenchSourcePicker({fetcher:async url=>String(url).endsWith('japan-venues-gemini-v2.json')
    ? {ok:true,json:async()=>input} : {ok:false}});
  const entries=await picker.loadPackEntries('off-in-venues');
  const picked=entries.find(item=>item.id==='off-in-venues:FAUD6TNSC');
  const source=picked.spatial.categoryPath.at(-1);
  assert.equal(source.defaultExpansionTag,'便利店');
  const mapId='river',draft={packKind:'standalone-board',standaloneMapId:mapId,mapId,authorId:'writer',workId:'pier',title:'试验码头',version:1,
    calendarBase:'free',places:[]};
  copyPickedEntriesToDraft(draft,[picked]);
  const {zipBytes}=await buildWorkZipBundle(draft);
  const {placesFile,materialsFile}=await readWorkZipBundle(zipBytes);
  assert.deepEqual(validateContentFile(placesFile).errors,[]);
  assert.equal(placesFile.workbenchCategories.find(row=>row.id===source.id).defaultExpansionTag,'便利店');
  assert.equal(materialsFile.categories.find(row=>row.id===source.id).defaultExpansionTag,'便利店');
  const files=new Map(), shared=createSharedMaterials({mapId,transportFor:key=>({
    read:async()=>structuredClone(files.get(key)),write:async value=>files.set(key,structuredClone(value)),
  })});
  await shared.load();
  const work=await shared.receive(materialsFile);
  await shared.adopt(work.key,work.version);
  const data={isolatedBoardRuntime:true,materialLibrary:shared.registration()};
  assert.equal(placeReferenceType({typeId:source.id},data),'便利店');
  assert.equal(Object.keys(data.materialLibrary.categories).length,picked.spatial.categoryPath.length);
});
