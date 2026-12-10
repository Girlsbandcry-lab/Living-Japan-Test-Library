import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createBaselineEngine } from '../src/baseline.js';
import { detectGenericVenueIntents } from '../src/generic-venue-intents.js';

import { selectPeerPlaces } from '../src/peer-place-selection.js';
import { diagnosticEntries } from '../ui/diagnostic-entries.js';
import { BUILTIN_MATERIAL_CATEGORIES } from '../src/material-catalog.js';
import { VENUE_MATERIAL_CATEGORIES } from '../src/venue-material-catalog.js';
import { GENERIC_VENUE_INTENTS } from '../src/generic-venue-intents.js';

const input = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url)));
const coffee = 'in.dining.cafe-sweets.boutique-cafe', gallery = 'in.culture-leisure.museum-gallery.commercial-gallery';
const street = 'ex.commercial-street.arcade-shotengai.local-shotengai';
const fragments = [
  ['coffee-base',coffee,true], ['coffee-dry',coffee,false,{weatherTypes:['clear']}],
  ['coffee-evening',coffee,false,{timeRanges:[{start:'17:00',end:'20:00'}]}], ['coffee-more',coffee],
  ['gallery',gallery,true], ['street',street,true], ['street-more',street],
];
function compiled({ keywords = [], cold = false, place } = {}) {
  const rt = structuredClone(input);
  const categories = Object.fromEntries([coffee,gallery,street].map(id => [id,{id,name:id,layer:id.startsWith('in.')?'IN':'EX',activationKeywords:id===coffee?keywords:[]}]));
  rt.sharedMaterials = {categories,regions:{},fragments:Object.fromEntries(fragments.map(([id,categoryId,ownBody,conditions])=>[id,{
    id,categoryId,ownBody:Boolean(ownBody),title:id,regionId:'@any',conditions,
    ...(cold?{sharedBodyRef:{hash:id,hasText:true,charCount:12}}:{body:'泛称回归正文 '+id}),
  }]))};
  if (place) {
    rt.sharedMaterials.places = {[place.id]:place};
    rt.canonicalPlaceContexts = {rows:{[place.id]:place},adminNodes:{}};
  }
  return createBaselineEngine(rt);
}
const chat=(...messages)=>messages.map(mes=>({mes,is_user:false}));
const terms = text => detectGenericVenueIntents([{text}]).map(hit=>hit.trigger);
const ids = r=>r.diagnostics.materialPipeline.selected.map(s=>s.id);
test('读完最近的有效优先标签就停止找泛场馆；全无标签时照常回看',()=>{
  const older = {text:'她去商店街的咖啡馆。'};
  const card = {text:'Weather：晴',hasPriorityTags:true};
  for (const layer of ['IN','EX']) {
    assert.deepEqual(detectGenericVenueIntents([card,older],{layer}),[]);
    const fallback = detectGenericVenueIntents([{text:'她点点头。'},older],{layer});
    assert.ok(fallback.length);
    assert.ok(fallback.every(hit=>hit.entry === older));
    const current = {text:'商店街中的咖啡馆',hasPriorityTags:true};
    const hits = detectGenericVenueIntents([current,older],{layer});
    assert.ok(hits.length);
    assert.ok(hits.every(hit=>hit.entry === current));
  }
});
test('否定长词不产生内嵌短词，多次提及各自判断，字面地点与虚拟用法分开',()=>{
  assert.deepEqual(terms('不去古书店。'),[]);
  assert.deepEqual(terms('没去过附近的那家咖啡馆；没有进美术馆。'),[]);
  assert.deepEqual(terms('図書館には行かなかった。'),[]);
  assert.deepEqual(terms('她在书店和古书店各淘了两本。'),['古书店','书店']);
  assert.deepEqual(terms('她在咖啡馆看书，明天不去咖啡馆。'),['咖啡馆']);
  assert.deepEqual(terms('手机相册打开了画廊模式，他的脑内小剧场开始了。'),[]);
  assert.deepEqual(terms('从画廊出门，接着逛小剧场。'),['小剧场','画廊']);
});
test('结构化终点即使没有业态，也不跨场景捡回旧楼或旁白里的泛称',()=>{
  const e=compiled();
  const script=chat('<time_loc>Location: 上野的咖啡馆</time_loc>',
    '<time_loc>Location: 上野的咖啡馆\nNext Scene: 中央区的画廊\n旁白：我想起商店街。</time_loc>');
  assert.deepEqual(ids(e.runEngine(script,{})),['gallery']);
  assert.deepEqual(ids(e.runEngine(chat(script[0].mes,'<time_loc>Location: 未知海面</time_loc>'),{})),[]);
});
test('同场后追加的周边业态可提权；时间和天气字段的文字不算业态',()=>{
  const e=compiled();
  const text='<time_loc>地点：川崎市元住吉一户建\n天气：画廊\n时间：18:20\n晚饭想去附近的拉面店，顺便找家钱汤泡澡。</time_loc>';
  const heard=e.runEngine(chat(text),{}).diagnostics.materialPipeline.keywordMatches.filter(m=>m.genericFallback).map(m=>m.trigger);
  assert.deepEqual(heard,['钱汤','拉面店','一户建']);
});
test('已命中没有生活带身份的具名商店街，目录正向和原有资料锚点都不再额外猜测室外类型',()=>{
  const place = {id:'0BL6D',name:'元住吉奥兹通商店街',kind:'street',adminNodeId:'0BJXM',adminPath:[{id:'0BJXM',kind:'ward',name:'中原区',regionCode:'14'}],materialTypeId:street,related:[],nameSurfaceVersion:1,canonicalPlace:true};
  const e=compiled({place});
  const text=chat('到了中原区元住吉奥兹通商店街，顺路去咖啡馆。');
  for (const opts of [{directPlaceIds:[place.id]},{}]) {
    const r=e.runEngine(text,{},opts).diagnostics.materialPipeline;
    assert.ok(r.contexts.some(c=>c.entityId===place.id));
    assert.ok(r.keywordMatches.some(m=>m.genericFallback && m.trigger==='咖啡馆'));
    assert.ok(!r.keywordMatches.some(m=>m.genericFallback && m.layer==='EX'));
  }
});
test('真实正文受 IN 2、EX 1 上限，未触发的作者关键词不挤掉泛称，触发时沿用作者规则',()=>{
  const e=compiled({keywords:['特制咖啡暗号']});
  const current=chat('<time_loc>Location: 商店街的咖啡馆\nTime: 18:00</time_loc>');
  const r=e.runEngine(current,{}), selected=ids(r);
  assert.deepEqual(selected.sort(),['coffee-base','coffee-evening','street'].sort());
  const denied=r.diagnostics.materialPipeline.evaluated.filter(row=>row.reason==='generic_venue_limit').map(row=>row.id);
  assert.ok(denied.includes('coffee-more'));assert.ok(denied.includes('street-more'));
  assert.ok(r.diagnostics.materialPipeline.selected.every(row=>row.genericFallback));
  const diagnostics=diagnosticEntries({kind:'preview',...r},{data:e.data,packageById:id=>e.data.packages.find(p=>p.id===id)});
  assert.ok(diagnostics.some(row=>row.reason.includes('场所类型') && row.source.includes('咖啡馆')));
  assert.ok(diagnostics.some(row=>row.reason.includes('同类场所参考的名额已满')));
  const direct=e.runEngine(chat('特制咖啡暗号，晚上18:00'),{});
  assert.ok(ids(direct).includes('coffee-more'));
  assert.ok(direct.diagnostics.materialPipeline.selected.every(row=>!row.genericFallback));
});
test('词典全部指向现有分类；泛称提权后同类内保留首选收藏且不超额',()=>{
  const tax=new Map([...BUILTIN_MATERIAL_CATEGORIES,...VENUE_MATERIAL_CATEGORIES].map(c=>[c.id,c.layer]));
  for (const term of GENERIC_VENUE_INTENTS) assert.equal(tax.get(term.categoryId),term.layer);
  const rows=[{id:'AAAAA',name:'甲',materialTypeId:coffee,summary:'自家烘焙'},{id:'BBBBB',name:'乙',materialTypeId:coffee,summary:'手冲'}];
  const out=selectPeerPlaces(rows,{quotas:{[coffee]:2},favoritePlaceIds:['AAAAA'],boostedCategories:new Set([coffee]),totalLimit:1,random:()=>0.99});
  assert.deepEqual(out.rows.map(r=>r.id),['AAAAA']);
});
test('独立通道的标签与开关不可互借，名额不足时仅补合格正文',()=>{
  const e=compiled(), settings={channelTags:{IN:{priority:['inside'],excluded:[]},EX:{priority:['outside'],excluded:[]}}};
  assert.deepEqual(ids(e.runEngine(chat('<inside>商店街</inside><outside>咖啡馆</outside>'),settings)),[]);
  assert.deepEqual(ids(e.runEngine(chat('<inside>咖啡馆</inside><outside>商店街</outside>'),{...settings,layers:{IN:false}})),['street']);
});
test('首次取正文和暖缓存输出选择相同的词条，未通过条件和名额的正文不读',()=>{
  const current=chat('<time_loc>Location: 商店街的咖啡馆\nTime: 18:00</time_loc>');
  const warm=compiled().runEngine(current,{});
  const cold=compiled({cold:true}).runEngine(current,{},{planBodies:true});
  assert.equal(warm.packageIds.length,3);
  assert.deepEqual([...cold.packageIds].sort(),[...warm.packageIds].sort());
});
