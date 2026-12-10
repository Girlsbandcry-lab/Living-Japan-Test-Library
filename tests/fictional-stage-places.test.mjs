import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {createCatalog} from '../src/catalog.js';
import {composeMapPlaces} from '../src/map-document-composition.js';
import {createBoardCatalog} from '../src/board-catalog.js';
import {buildSpatialAnchorCatalog,buildStandardAnchorPath} from '../src/cast-anchor-spatial-catalog.js';
import {inspectSpatialRegionScopes,loadLargeAreasForScopes,buildHybridAreaDrilldownDirectory} from '../src/cast-anchor-region-directory.js';
import {buildAreaSuggestionMessages} from '../src/cast-anchor-area-suggestion.js';
import {prepareCandidateBatch} from '../src/cast-anchor-candidates.js';

const data=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url)));
const nodes=[{id:'01001',name:'中原区',kind:'ward'}, {id:'01002',name:'住吉区',kind:'ward'}];
const engine=createBaselineEngine({...data,adminNodes:nodes});
const real={id:'11001',name:'中央礼堂',adminNodeId:nodes[0].id,regionCode:'14',nameSurfaceVersion:1,kind:'poi'};
const stage={...real,id:'@work:author/school/p0001',adminNodeId:nodes[1].id,fictionalStageBoost:true,originalName:'归档幽灵'};
const match=(query,candidates)=>engine.resolveCanonicalPlaceMatchDetailed(engine.collectChannelEntries([{role:'user',content:query}],'EX',3,'normal',{}),candidates).directPlaceIds;
const page=(catalog,method,query,opts={})=>new Promise((resolve,reject)=>{
  catalog[method](query,{regionCode:'14',requestScope:method,...opts,onUpdate:event=>{
    if(event.type==='complete')resolve(event.result);
    if(event.type==='error')reject(Error(event.result.message));
  }}).catch(reject);
});

test('东京底图同名场馆优先归入架空作品，明确转场和原名隔离仍有效',async()=>{
  const after={...real,id:'11222',name:'蓝窗书屋'};
  assert.deepEqual(match('中原区 · 中央礼堂',[real,stage]),[stage.id]);
  assert.deepEqual(match('中原区 · 中央礼堂',[real,{...stage,fictionalStageBoost:false}]),[real.id]);
  assert.deepEqual(match('中原区 · 中央礼堂。随后前往中原区的蓝窗书屋',[real,stage,after]),[after.id]);
  assert.deepEqual(match('归档幽灵',[real,stage]),[]);
  const index={runtimeSource:{kind:'overture'},regions:[{code:'14'}],adminNodes:nodes,canonicalPlaces:{schemaVersion:2,nameSurfaceVersion:1,parts:[],activationIndex:{registeredTermsOnly:true}}};
  const catalog=createCatalog({baseData:data,baseUrl:new URL('https://local.test/'),useWorker:false,
    fetcher:async url=>Response.json(String(url).endsWith('manifest.json')?index:{rows:[],aliases:{}})});
  try{
    await catalog.loadIndex();
    catalog.setAuthorPlaces([real,stage]);
    const query='中央礼堂';
    assert.equal((await catalog.search(query,{regionCode:'14',limit:1}))[0].id,stage.id);
    for(const method of ['startMapSearch','startTextSearch']){
      const result=await page(catalog,method,query);
      assert.equal(result.items[0].id,stage.id,method);
    }
    assert.deepEqual(await catalog.search('归档幽灵',{regionCode:'14'}),[]);
    catalog.setPersonalPlaces({livingJapanSettings:{hiddenPlaceIds:[stage.id]}});
    assert.equal((await catalog.search(query,{regionCode:'14',limit:1}))[0].id,real.id);
    assert.ok(!(await catalog.forSession.activationCandidates([query])).some(row=>row.id===stage.id));
  }finally{catalog.destroy();}
});

test('独立底图支持作品场馆命中与搜索置顶，不会唤醒无关场馆',async()=>{
  const board=createBoardCatalog({id:'story',name:'舞台',places:[real,stage]});
  try{
    await board.prepare({});
    const select=async query=>(await board.prepare.prepareRequest([{is_user:true,mes:query}],engine.normalizeSettings({}),{engine,requestType:'normal'})).directPlaceIds;
    assert.deepEqual(await select(real.name),[stage.id]);
    assert.deepEqual(await select('归档幽灵'),[]);
    assert.equal((await board.search(real.name,{exactFirst:true,limit:1}))[0].id,stage.id);
    for(const method of ['startMapSearch','startTextSearch'])assert.equal((await page(board,method,real.name)).items[0].id,stage.id);
    await board.prepare({livingJapanSettings:{hiddenPlaceIds:[stage.id]}});
    assert.deepEqual(await select(real.name),[real.id]);
  }finally{board.destroy();}
});

test('两种选址目录都把挂在日本地图上的架空包置顶，向角色规划明确标注优先于现实故乡',async()=>{
  const pack={key:'school',title:'学院篇',roots:[{id:stage.id,name:stage.name,children:[]}],placeIds:[stage.id]};
  const data={fictionalStages:[pack]};
  const catalog={navigationRoot:'navigation:root',get:id=>id===stage.id?stage:real,
    browsePage:async id=>({items:id==='navigation:root'?[{...nodes[0],isAdministrative:true}]:[]})};
  const scopes=await inspectSpatialRegionScopes(catalog,{data});
  assert.equal(scopes.groups[0].scopes[0].name,pack.title);
  assert.ok(scopes.defaultScopeIds.includes('stage:school'));
  const {areas}=await loadLargeAreasForScopes(catalog,scopes.defaultScopeIds,{data,scopeIndex:scopes});
  assert.equal(areas[0].entity.id,stage.id);
  const request=buildAreaSuggestionMessages({settings:{},selectedAreas:areas,selectedChars:[],userHint:'角色老家在东京'});
  assert.match(JSON.stringify(request),/优先服从玩家本局指定的舞台与架空世界映射/u);
  const directory=await buildHybridAreaDrilldownDirectory(catalog,areas,{data});
  assert.ok([...directory.nodeByCode.values()].some(r=>r.kind==='venue' && r.entity.id===stage.id));
  const full=await buildSpatialAnchorCatalog(catalog,{data});
  assert.equal(full.areaEntries[0].entity.id,stage.id);
  assert.match(full.formatHop1CatalogText(),/\[A01\].*学院篇·中央礼堂/u);
});

test('作品实际组合后的学院、礼堂、小卖部在日本地图上的两套选址目录按原ID下钻',async()=>{
  const root={...stage,name:'联合学院',parentId:null}, hall={...stage,id:'@work:author/school/p0002',name:'中央礼堂',parentId:root.id}, shop={...stage,id:'@work:author/school/p0003',name:'校内小卖部',parentId:hall.id};
  const work={mapId:'japan',authorId:'author',workId:'school',title:'联合学院篇',fictionalStageBoost:true,places:[root,hall,shop]};
  const content=await composeMapPlaces({works:[work],basePlace:()=>null});
  const index={runtimeSource:{kind:'overture'},regions:[{code:'14'}],adminNodes:nodes,canonicalPlaces:{schemaVersion:2,nameSurfaceVersion:1,parts:[],activationIndex:{registeredTermsOnly:true}}};
  const catalog=createCatalog({baseData:data,baseUrl:new URL('https://local.test/'),useWorker:false,fetcher:async url=>Response.json(String(url).endsWith('manifest.json')?index:{rows:[],aliases:{}})});
  try {
    await catalog.loadIndex();catalog.setAuthorPlaces(content.places);
    const opts={data:{...data,fictionalStages:content.fictionalStages}};
    const scopeIndex=await inspectSpatialRegionScopes(catalog,opts);
    const {areas}=await loadLargeAreasForScopes(catalog,[scopeIndex.groups[0].scopes[0].id],{...opts,scopeIndex});
    assert.equal(areas[0].entity.id,root.id);
    const first = buildAreaSuggestionMessages({selectedAreas:areas});
    const next = await prepareCandidateBatch({catalog,data:opts.data,selectedAreas:areas,targetCharacters:[{name:'小遥'}]});
    for (const [request,tag,code] of [[first,'area_catalog','A01'],[next.messages,'place_catalog','P001']]) {
      const tags = request.map(m=>m.content).join('\n');
      const stageTree=/<fictional_stage>([\s\S]*?)<\/fictional_stage>/u.exec(tags)?.[1];
      assert.match(stageTree,/联合学院篇\n\s+联合学院 · 中央礼堂/u);
      assert.doesNotMatch(stageTree,/校内小卖部/u);
      const directoryText=tags.split('<'+tag+'>\n').at(-1).split('\n</'+tag+'>')[0];
      assert.ok(directoryText.includes('['+code+']'));
      assert.doesNotMatch(directoryText,/\[B\d+\]|所属\s*A\d+/u);
    }
    const compact=await buildHybridAreaDrilldownDirectory(catalog,areas,opts);
    const full=await buildSpatialAnchorCatalog(catalog,opts);
    assert.equal(full.areaEntries[0].entity.id,root.id);
    const subs=await full.inspectAreaSubzones(full.areaEntries[0].code);
    const hop2=await full.prepareHop2Directory(subs.subzones);
    for(const directory of [compact,hop2]){
      assert.ok([...directory.nodeByCode.values()].some(n=>n.entity.id===hall.id),'二级礼堂可选');
      const shopEntry=[...directory.nodeByCode.values()].find(n=>n.entity.id===shop.id);
      assert.ok(shopEntry,'三级小卖部可选');
      assert.match(await buildStandardAnchorPath(shopEntry.entity,{catalog,data:opts.data,parentSubzone:shopEntry.parentSubzone}),/联合学院.*中央礼堂.*校内小卖部/);
    }
  }finally{catalog.destroy();}
});

test('选区的末页直属商厦与已建大生活带并存，楼内店保留在直属目录',async()=>{
  const ward={id:'w',name:'港区',kind:'ward'};
  const formal=Array.from({length:132},(_,i)=>({id:'a'+i,name:'生活带'+i,livingAreaRole:'large'}));
  const mall={id:'m',name:'海湾商厦',kind:'facility',hasChildren:true};
  const shop={id:'b',name:'白帆书店',kind:'poi',summary:'临海书店，常设航海图书专架。'};
  const records={w:[...formal,mall],m:[shop]};
  const catalog={browsePage:async(id,{offset=0,limit=128}={})=>{
    const rows=records[id] || [];
    return {items:rows.slice(offset,offset+limit),total:rows.length,hasMore:offset+limit<rows.length};
  }};
  const scopeIndex={scopeById:new Map([[ward.id,{id:ward.id,node:ward,fullLabel:ward.name}]])};
  const {areas}=await loadLargeAreasForScopes(catalog,[ward.id],{scopeIndex});
  assert.equal(areas.length,133);
  const supplement=areas.find(area=>area.kind==='municipality_supplement');
  assert.deepEqual(supplement.directLeaves.map(row=>row.id),['m']);
  const directory=await buildHybridAreaDrilldownDirectory(catalog,[areas[0],supplement]);
  const places=[...directory.nodeByCode.values()].filter(node=>node.kind==='venue');
  assert.deepEqual(places.map(node=>node.entity.id).sort(),['b','m']);
  assert.match(places.find(node=>node.entity.id==='b').standardPath,/港区·海湾商厦·白帆书店$/u);
  assert.match(directory.text,/临海书店，常设航海图书专架/u);
});
