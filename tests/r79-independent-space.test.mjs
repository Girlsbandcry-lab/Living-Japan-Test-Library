import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {createCatalog} from '../src/catalog.js';
import {createCanonicalContextPreparer} from '../src/place-identities.js';
import {prepareInjectionPlace,qualifiedInjectionName} from '../src/injection-names.js';

const root='00002',slot='00003',ward='00011';
const index={identityScheme:{navigationRootId:root,unassignedId:slot},runtimeSource:{kind:'overture'},
  regions:[{code:'13'}],views:[{code:'metro',regionCodes:['13']}],
  adminNodes:[{id:ward,name:'新宿区',kind:'special_ward',regionCode:'13'}],
  canonicalPlaces:{nameSurfaceVersion:1,parts:[],catalogIndex:{parts:[]},geographicIndex:{parts:[]}}};
const place=(name,parentId=null,opts={})=>({name,parentId,regionCode:'00',nameSurfaceVersion:1,searchAliases:[],...opts});
const base={ZZZZY:place('赤星'),ZZZZX:place('观象台','ZZZZY',{searchAliases:['看星楼'],originalName:'存档前身'}),ZZZZW:place('蓝星')};
async function fixture(t,created=base) {
  const data=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  const catalog=createCatalog({baseUrl:'https://fixture.invalid/',useWorker:false,fetcher:async()=>Response.json(index)});
  t.after(()=>catalog.destroy());
  await catalog.loadIndex();
  const set=created=>catalog.setPersonalPlaces({placeEdits:{created,overrides:{}}});
  set(created);
  const prepare=await createCanonicalContextPreparer({data,index,catalog}),engine=createBaselineEngine(data);
  const read=text=>prepare.prepareRequest([{is_user:true,mes:text}],{}, {engine,matchOnly:true});
  const match=async text=>(await read(text)).directPlaceIds;
  return {read,match,set,catalog,data};
}

test('独立空间的子地点按现名、别名、追加名称和出发终点定位，目录仍只显示独立根',async t=>{
  const {match,catalog,data,read}=await fixture(t);
  const appended=qualifiedInjectionName(await prepareInjectionPlace(await catalog.resolve('ZZZZX'),catalog),data);
  assert.equal(appended,'赤星 观象台');
  for(const input of [appended,'赤星 › 观象台','在观象台散步','走进看星楼','<!--traffic info： 从 蓝星处出发 步行，至 '+appended+' -->看日落']) {
    assert.deepEqual(await match(input),['ZZZZX'],input);
  }
  assert.deepEqual(await match('存档前身'),[]);
  assert.deepEqual(await match('新宿区 观象台'),[]);
  assert.deepEqual(await match('蓝星 › 观象台'),['ZZZZW']);
  const other=await read('蓝星 › 观象台');
  assert.equal(other.placeMatchDiagnostics.suppressedMatches.find(row=>row.id==='ZZZZX').suppressionReason,'independent_parent_mismatch');
  assert.deepEqual(await match('赤星'),['ZZZZY']);
  assert.equal(await catalog.unassignedFor('ZZZZX'),null);
  assert.deepEqual(new Set((await catalog.browsePage(slot)).items.map(row=>row.id)),new Set(['ZZZZY','ZZZZW']));
});

test('独立世界的同名父子都用所写路径消歧，不以录入顺序猜测',async t=>{
  const {match}=await fixture(t,{...base,ZZZZV:place('观象台','ZZZZW'),ZZZZU:place('休息室','ZZZZV'),ZZZZT:place('休息室','ZZZZX')});
  for(const input of ['休息室','观象台','观象台 休息室'])assert.deepEqual(await match(input),[],input);
  for(const [name,id] of [['赤星','ZZZZT'],['蓝星','ZZZZU']]) {
    for(const input of [name+' 观象台 休息室',name+' › 观象台 › 休息室',name+' 休息室']) {
      assert.deepEqual(await match(input),[id],input);
    }
  }
  assert.deepEqual(await match('蓝星 观象台 休息室，随后去了赤星 观象台 休息室'),['ZZZZT']);
});

test('真实行政归属和断开上级不能靠独立空间规则绕过，改归属后不沿用旧结果',async t=>{
  const {match,set}=await fixture(t);
  assert.deepEqual(await match('观象台'),['ZZZZX']);
  set({...base,ZZZZY:place('赤星','00011',{regionCode:'13',adminNodeId:ward,adminPath:[ward]})});
  assert.deepEqual(await match('观象台'),[]);
  set({...base,ZZZZY:place('赤星','ZZZZA')});
  assert.deepEqual(await match('观象台'),[]);
  set(base);
  assert.deepEqual(await match('观象台'),['ZZZZX']);
});
