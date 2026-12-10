import {createBaselineEngine} from '../src/baseline.js';
import {createSession} from '../src/session.js';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';
import {createRegionalPlaceStore} from '../src/regional-place-store.js';
import {createAdministrativePlaceMatcher} from '../src/place-admin-context.js';
import {canMatchOwn,prepareSearchFields,tokenizeSearchQuery} from '../src/search-text.js';
import {buildMaterialsModel,applyMaterialSelection} from '../ui/materials.js';

test('地区词表按页缩小候选，名字中段、父区拼接、分类与行政大带的结果和顺序均与逐行完全相同',async t=>{
  const count=8192;
  const rows=Array.from({length:count},(_,i)=>[(i+10).toString(36).toUpperCase().padStart(5,'0'),['常见店家'+i],'regular','A']);
  rows[145][1]=prepareSearchFields(['青山美术馆','美術藏品']);
  rows[1803][1]=['夜市']; rows[4505][2]='rare'; rows[7000][4]='large';
  const files={search:{normalized:true,rows},locator:{districts:['A'],spans:[[10,count+9,0,0]]}};
  const store=createRegionalPlaceStore({spec:{placeTables:[{path:'base',districtCode:'A'}],placeLocatorPaths:['locator'],placeSearchPaths:['search']},read:async path=>files[path]});
  async function compare(query,ids) {
    const tokens=tokenizeSearchQuery(query), couldMatch=canMatchOwn(tokens);
    const typeMatches=type=>type==='rare' && query==='特殊分类';
    let calls=0;
    const predicate=row=>{calls++;return couldMatch(row.fields) || typeMatches(row.type) || (row.livingAreaRole==='large' && query==='所属行政区');};
    const full=await store.searchIdsByTable(['base'],predicate);
    assert.equal(calls,count);
    calls=0;
    const indexed=await store.searchIdsByTable(['base'],predicate,undefined,{tokens,typeMatches});
    assert.deepEqual([...indexed.get('base')],[...full.get('base')]);
    assert.deepEqual([...indexed.get('base')],ids.map(i=>rows[i][0]));
    assert.ok(calls<=192,query+' 检查了 '+calls+' 行');
    return calls;
  }
  const probes=await compare('美術',[145]);
  await compare('馆',[145]); await compare('山麓夜市',[1803]);
  await compare('特殊分类',[4505]); await compare('所属行政区',[7000]); await compare('备查原名',[]);
  t.diagnostic('8,192 行，搜索「美術」实际逐行复核 '+probes+' 行，结果与全表一致。');
  store.clear();
  rows[145][1]=['新店名'];
  await compare('美术',[]);
});

test('词条树按需准备检索，可由切片和父名定位；开关只复制发生变更的表',()=>{
  const base={layerOrder:['IN'],controlGroups:[],places:[],adminNodes:[],packages:[],materialLibrary:{categories:{
    folder:{id:'folder',layer:'IN',name:'山麓'},leaf:{id:'leaf',layer:'IN',name:'夜市',parentId:'folder'}
  },fragments:{},regions:{}}};
  const model=buildMaterialsModel({data:base});
  const node=model.search('山麓夜市').find(row=>row.categoryId==='leaf');
  assert.ok(node); assert.strictEqual(model.search('山麓夜市').find(row=>row.categoryId==='leaf'),node);
  base.materialLibrary.categories.another={id:'another',name:'山中小亭',layer:'IN'};
  assert.ok(buildMaterialsModel({data:base}).search('山中小亭').some(row=>row.categoryId==='another'));
  const settings={layers:{IN:true},groups:{[node.control.id]:true},packages:{p:true},favoritePlaceIds:['place']};
  const changed=applyMaterialSelection(settings,[node],false);
  assert.equal(changed.groups[node.control.id],false); assert.equal(settings.groups[node.control.id],true);
  for(const key of ['layers','packages','favoritePlaceIds']) assert.strictEqual(changed[key],settings[key]);
});

test('同一份行政目录的繁日简异体和保留的聊天原字均可定位，不读归档原名',()=>{
  const nodes=[{id:'pref',name:'东京都',kind:'prefecture'},{id:'ward',parentId:'pref',name:'涩谷区',kind:'ward',originalName:'私存行政名'}];
  const vocabulary={};
  function match(text) {
    return createAdministrativePlaceMatcher([{text,source:'current_user'}],[],{adminNodes:nodes},[],vocabulary).activeContext();
  }
  assert.equal(match('在東京都 渋谷区')?.id,'ward');
  assert.equal(match('在東京都 澀谷區')?.id,'ward');
  assert.equal(match('在东京都 涩谷区')?.id,'ward');
  assert.equal(match('到了私存行政名'),null);
});

test('词条单行与批量开关只提交所选键，交错设置和主地点开关均可读回',async()=>{
  const base=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  const primary={id:'stage',placeId:'000AT',layer:'IN'};
  base.packages.push(primary);
  const engine=createBaselineEngine(base);
  const raw={livingJapanSettings:{peerSelectionMode:'redraw',groups:{external:false},packages:{stage:true,foreign:false}}};
  const store={read:()=>structuredClone(raw),update:async edit=>{edit(raw);}};
  const {runtime}=createSession({engine,store});
  const settings={groups:{external:true,water:false},packages:{stage:false,foreign:true}};
  await runtime.saveSettings(settings,[{kind:'group',id:'water'},{kind:'package',id:'stage'}]);
  assert.deepEqual(raw.livingJapanSettings,{peerSelectionMode:'redraw',groups:{external:false,water:false},packages:{foreign:false},placeSwitches:{'000AT':false}});
});
