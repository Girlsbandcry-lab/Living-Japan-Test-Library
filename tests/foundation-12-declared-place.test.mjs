import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {canonicalAliasBucket, createCanonicalPlaces} from '../src/canonical-places.js';
import {createCatalog} from '../src/catalog.js';
import {createBoardCatalog} from '../src/board-catalog.js';
import {applyPlaceEdit, placeEditValues} from '../src/place-edits.js';
import {normalizeSurfacePlaceEntity} from '../src/place-surface-names.js';
import {copyPublications} from '../src/publication-copy.js';

const nodes = [{id:'01001',name:'中原区',kind:'ward'}, {id:'01002',name:'住吉区',kind:'ward'}];
const runtime = JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url)));
const engine = createBaselineEngine({...runtime, adminNodes:nodes});
const house = {id:'11001',name:'东仪宅',nameSurfaceVersion:1,kind:'poi',adminNodeId:nodes[0].id};
const shop = {id:'11002',name:'蓝窗书屋',nameSurfaceVersion:1,kind:'poi',adminNodeId:nodes[1].id};
const match = (text,rows) => engine.resolveCanonicalPlaceMatchDetailed(
  engine.collectChannelEntries([{role:'user',content:text}],'EX',3,'normal',{}),rows);

test('手动填写的完整激活名跨行政区直通；表面名、别名以及归档原名保留各自用途', () => {
  for (const kind of ['created','overrides']) {
    const record = applyPlaceEdit({...house,originalName:'旧门牌',searchAliases:['东家小院']},
      {placeEdits:{[kind]:{[house.id]:{fullNames:['青灯宅','旧门牌']}}}});
    assert.deepEqual(match('住吉区 · 青灯宅',[record]).directPlaceIds,[house.id]);
    assert.deepEqual(match('青灯宅',[record,{...shop,name:'青灯宅'}]).directPlaceIds,[house.id]);
    for (const query of ['住吉区 · 东仪宅','住吉区 · 东家小院','旧门牌']) {
      assert.deepEqual(match(query,[record]).directPlaceIds,[],query);
    }
    assert.deepEqual(match('青灯宅。随后前往住吉区的蓝窗书屋',[record,shop]).directPlaceIds,[shop.id]);
  }
});

test('重名完整词需消歧，可靠的属地选择对应地点', () => {
  const rows=[house,shop].map(row=>({...row,fullNames:['青灯宅']}));
  const ambiguous=match('青灯宅',rows);
  assert.deepEqual(ambiguous.directPlaceIds,[]);
  assert.deepEqual(new Set(ambiguous.ambiguousPlaceIds),new Set(rows.map(row=>row.id)));
  assert.deepEqual(match('住吉区 · 青灯宅',rows).directPlaceIds,[shop.id]);
});

test('旧索引中的默认名与著名别名不能伪装成完整激活名，实体专门登记同表面词时可以直通', async () => {
  const branch={...shop,id:'11003',name:'红叶便利川崎店',chainBrand:'红叶便利',fullNames:['秋雨小铺']};
  const sources=[{...house,searchAliases:['东仪家'],originalName:'旧门牌',fullNames:['旧门牌']},{...shop,fullNames:[shop.name,'书屋蓝灯']},branch];
  const parts=[...new Set(sources.map(row=>canonicalAliasBucket(row.id)))].map(bucket=>({bucket,path:'alias'+bucket}));
  const lookup=sources.map(({originalName,...row})=>({...row,fullNames:[row.name,...(row.searchAliases || []),...(row.fullNames || []),...(row.chainBrand?[row.chainBrand]:[])]}));
  const prefixes=[...new Set(lookup.flatMap(row=>row.fullNames.map(w=>w.slice(0,2))))];
  const files=new Map([['details',{rows:sources}], ...parts.map(({path})=>[path,{aliases:Object.fromEntries(sources.map(({id})=>[id,{id,path:'details'}]))}]),
    ...prefixes.map(prefix=>[prefix,{rows:lookup.filter(row=>row.fullNames.some(w=>w.startsWith(prefix)))}])]);
  const catalog=createCanonicalPlaces({index:{adminNodes:nodes,canonicalPlaces:{parts:[{path:'details'}],aliasParts:parts,
    activationIndex:{parts:prefixes.map(prefix=>({prefix,path:prefix}))}}},read:async path=>files.get(path)});
  for(const [word,ids] of [['东仪宅',[]],['东仪家',[]],['蓝窗书屋',[shop.id]],['书屋蓝灯',[shop.id]],['秋雨小铺',[branch.id]]]){
    const rows=await catalog.activationCandidates([word]);
    assert.equal(rows.length,1,word);
    assert.deepEqual(match(word,rows).directPlaceIds,ids,word);
  }
  assert.deepEqual(await catalog.activationCandidates([branch.chainBrand]),[]);
  assert.deepEqual(match('中原区 · 旧门牌',await catalog.activationCandidates(['中原区 · 旧门牌'])).directPlaceIds,[]);
});

test('旧地区词表单独残留的归档写法也会排除，实体没有完整名时同样生效', async () => {
  const archived='旧番地', row={...house,originalName:archived};
  const files = new Map([['part',{rows:[row]}], ['alias',{aliases:{[row.id]:{id:row.id,path:'part'}}}],
    ['terms',{rows:[{id:row.id,name:row.name,adminNodeId:row.adminNodeId,fullNames:[row.name],lookupTerms:[row.name,archived]}]}]]);
  const catalog=createCanonicalPlaces({index:{canonicalPlaces:{parts:[{path:'part'}],aliasParts:[{bucket:canonicalAliasBucket(row.id),path:'alias'}],
    activationIndex:{parts:[{prefix:archived.slice(0,2),path:'terms'}]}}},read:async path=>files.get(path)});
  assert.deepEqual(await catalog.activationCandidates([archived]),[]);
});

test('已安装作品明确填入与表面名相同的完整词，发信入口照常直通', async () => {
  const index={runtimeSource:{kind:'overture'},regions:[{code:'14'}],adminNodes:nodes,
    canonicalPlaces:{schemaVersion:2,nameSurfaceVersion:1,parts:[],activationIndex:{registeredTermsOnly:true}}};
  const catalog=createCatalog({baseData:runtime,baseUrl:new URL('https://local.test/'),useWorker:false,
    fetcher:async url=>Response.json(String(url).endsWith('manifest.json')?index:{rows:[],aliases:{}})});
  try {
    await catalog.loadIndex();
    catalog.setAuthorPlaces([{...house,regionCode:'14',fullNames:[house.name]}]);
    assert.deepEqual(match('住吉区 · 东仪宅',await catalog.forSession.activationCandidates(['住吉区 · 东仪宅'])).directPlaceIds,[house.id]);
  } finally { catalog.destroy(); }
});

test('独立板块中同一写法既是普通地名又是另一地点的完整激活名，选择明确登记处', async () => {
  const board = createBoardCatalog({id:'story',name:'舞台',places:[{...house,fullNames:[shop.name]}, shop]});
  await board.prepare({});
  const result = await board.prepare.prepareRequest([{is_user:true,mes:shop.name}],engine.normalizeSettings({}),
    {engine,requestType:'normal'});
  assert.deepEqual(result.directPlaceIds,[house.id]);
});

test('同表面名的完整登记经过编辑回填、仅改简介、复制地图后仍然有效', async () => {
  const source={...house,adminNodeId:null,originalName:'旧门牌',fullNames:[house.name,'青灯宅','旧门牌']};
  const expected=[house.name,'青灯宅'];
  for (const row of [source,normalizeSurfacePlaceEntity(source)]) {
    const values=placeEditValues(row);
    assert.deepEqual(values.fullNames,expected);
    const edited=applyPlaceEdit(row,{placeEdits:{overrides:{[house.id]:{summary:'新简介'}}}});
    assert.deepEqual(placeEditValues(edited).fullNames,expected);
    assert.deepEqual(match(house.name,[edited]).directPlaceIds,[house.id]);
  }
  const changed=normalizeSurfacePlaceEntity({...normalizeSurfacePlaceEntity(source),fullNames:['绿灯门']});
  assert.deepEqual(placeEditValues(changed).fullNames,['绿灯门']);
  const copied=await copyPublications({sourceMap:{format:'living-japan-map',schemaVersion:1,mapId:'stage',
    mapName:'舞台',baseBoardId:'japan',authorId:'maker',version:1,places:[{id:house.id,name:house.name}]},
    knownBoards:['japan'],sourceBasePlace:async()=>normalizeSurfacePlaceEntity(source),target:{authorId:'reader'}});
  assert.deepEqual(copied.mapFile.places[0].fullNames,expected);
});

test('重复填入完整名的归档原名不能借行政区组合、板块或搜索激活；独立登记的别名照常可用', async () => {
  const archived='旧门牌';
  for(const alias of [false,true]) {
    const source={...house,originalName:archived,fullNames:[archived],searchAliases:alias?[archived]:[]};
    const edited=applyPlaceEdit({...source,fullNames:[]},{placeEdits:{overrides:{[house.id]:{fullNames:[archived]}}}});
    const expected=alias?[house.id]:[];
    for(const row of [source,edited,{...source,nameSurfaceVersion:undefined}]) {
      assert.deepEqual(match('中原区 · '+archived,[row]).directPlaceIds,expected);
    }
    const board=createBoardCatalog({id:'stage',name:'舞台',places:[source]});
    await board.prepare({});
    const result=await board.prepare.prepareRequest([{is_user:true,mes:archived}],engine.normalizeSettings({}),{engine,requestType:'normal'});
    assert.deepEqual(result.directPlaceIds,expected);
    assert.deepEqual((await board.search(archived)).map(row=>row.id),expected);
  }
});
