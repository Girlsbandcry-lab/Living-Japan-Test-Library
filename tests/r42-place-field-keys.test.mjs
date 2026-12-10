import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createBaselineEngine } from '../src/baseline.js';
import { createBoardCatalog } from '../src/board-catalog.js';
import { injectionGuardKind } from '../src/guard-diagnostics.js';
import { structuredSceneFields } from '../src/structured-scene-fields.js';
import { detectGenericVenueIntents } from '../src/generic-venue-intents.js';
import { createCanonicalContextPreparer } from '../src/place-identities.js';

const data=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
const ward={id:'00011',kind:'special_ward',name:'新宿区',parentId:'00010'};
const engine=createBaselineEngine({...data,adminNodes:[{id:'00010',kind:'prefecture',name:'东京都'},ward]});
const settings=engine.normalizeSettings({historyDepth:4});
const site=(id,name)=>({id,name,fullNames:[name],nameSurfaceVersion:1,kind:'poi',adminNodeId:ward.id,regionCode:'13'});
const clockShop=site('07C46','TIME'), flowerShop=site('20002','紫藤馆');
const entries=(text,previous,layer='EX')=>engine.collectChannelEntries([
  ...(previous?[{is_user:false,mes:previous}]:[]),{is_user:true,mes:text}],layer,4,'normal',settings);
const locate=(text,previous,rows=[clockShop,flowerShop])=>engine.resolveCanonicalPlaceMatchDetailed(entries(text,previous),rows);
const block=t=>'<time_loc>'+t+'</time_loc>';

test('只填真实时间字段不会误召回 TIME；时间天气仍能读取，巡检是缺地点',()=>{
  const input=block('Time: 2021-11-20 17:00 | Weather: 大雨');
  const place=locate(input);
  assert.deepEqual(place.directPlaceIds,[]); assert.deepEqual(place.administrativeRejections,[]);
  const {state}=engine.resolveTimeStateDetailed(entries(input,null,'TN'));
  assert.deepEqual([state.date.year,state.date.month,state.date.day,state.clockEndpoint.minutes,state.weather.type],[2021,11,20,1020,'heavy_rain']);
  assert.equal(injectionGuardKind({status:'expanded',diagnostics:{placeMatch:place,restoredStoryState:state}}),'missing-place');
});

test('结构化中英繁键不是地点；字段值、普通店名以及其原文位置正常',()=>{
  for(const key of ['Time','Date','时间','時間','日期','当前时间','當前時間','Weather','天气','天氣','气象','氣象','Location','Scene','Place','地点','地點','所在地','当前地点','當前地點','场景','場景','Next Location','Next Scene','Next Place','Destination','下一地点','下一地點','下一场景','下一場景','转场地点','轉場地點','目的地']){
    const raw=block('• “'+key+'” ： 无'); assert.equal(structuredSceneFields(raw).length,1,key);
    const result=locate(raw,null,[site('20003',key)]);
    assert.deepEqual(result.directPlaceIds,[],key);assert.deepEqual(result.administrativeRejections,[],key);
  }
  for(const raw of ['Location: 新宿区 TIME','{"Date":"2021-11-20","Place":"新宿区 TIME"}','TIME：17:00\n我们在新宿区的 TIME 喝茶。',
    'Weather：晴天\n我们在新宿区的 TIME 喝茶。','新宿区 TIME：门口有人','我们在新宿区 TIME 集合。']){
    const result=locate(block(raw));assert.deepEqual(result.directPlaceIds,[clockShop.id],raw);
    const hit=result.matches[0];assert.equal(raw.slice(hit.position,hit.triggerEnd),'TIME',raw);
    assert.equal(hit.position,raw.lastIndexOf('TIME'),raw);
  }
});

test('未写地点延续上一层；真实店名缺区仍有证据；转场以末处为准',()=>{
  const result=locate(block('Time: 2021-11-20 17:00'),block('Location: 新宿区 紫藤馆'));
  assert.deepEqual(result.directPlaceIds,[flowerShop.id]);assert.equal(result.matches[0].source.historyIndex,1);
  assert.deepEqual(result.administrativeRejections,[]);
  const real=locate(block('Location: TIME'));assert.equal(real.administrativeRejections[0].id,clockShop.id);
  const trip=locate(block('Location: 新宿区 TIME\nNext Location: 新宿区 紫藤馆'));
  assert.deepEqual(trip.directPlaceIds,[flowerShop.id]);assert.ok(trip.displacedPlaces.some(x=>x.id===clockShop.id));
});

test('独立板块的用户自建地点同样区分 TIME 字段和真实店名',async()=>{
  const board={id:'local',name:'自建板块',places:[{id:'10001',name:'TIME',kind:'poi'}]};
  const catalog=createBoardCatalog(board);
  await catalog.prepare({});
  const where=raw=>catalog.prepare.prepareRequest([{is_user:true,mes:block(raw)}],settings,{engine,requestType:'normal'});
  assert.deepEqual((await where('Time: 17:00')).directPlaceIds,[]);
  assert.deepEqual((await where('Location: TIME')).directPlaceIds,['10001']);
});

test('天气和时间的值仅供对应通道；同名实体在新行散文或地点字段才能入选',()=>{
  for(const [key,value] of [['Weather','大雪'],['Time','17:00'],['日期','十一月二十日'],['氣象','咖啡馆']]) {
    const rows=[site('20005',value)];
    const raw=key+'：'+value;
    const p=locate(block(raw),null,rows);
    assert.deepEqual(p.administrativeRejections,[],raw);
    assert.deepEqual(p.directPlaceIds,[],raw);
    for(const line of [raw+'\n我们到了新宿区 '+value,raw+' | Location: 新宿区 '+value]) {
      const result=locate(block(line),null,rows);assert.deepEqual(result.directPlaceIds,['20005'],line);
      const hit=result.matches[0];assert.equal(line.slice(hit.position,hit.triggerEnd),value);
    }
  }
  assert.deepEqual(detectGenericVenueIntents(entries(block('Weather: 咖啡馆'))),[]);
  const genuine=detectGenericVenueIntents(entries(block('Weather: 咖啡馆\n进了咖啡馆')));
  assert.deepEqual(genuine.map(hit=>hit.position),['Weather: 咖啡馆\n进了'.length]);
});

test('目录候选召回之前即屏蔽字段，仅地点的真实值或换行散文进入目录匹配',async()=>{
  let passed;
  const catalog={activationCandidates:async texts=>{passed=texts;return [];}};
  const prep=await createCanonicalContextPreparer({data:structuredClone(data),catalog,index:{canonicalPlaces:{},runtimeSource:{kind:'overture'}}});
  const raw='Time：17:00｜Weather：大雪｜Location: TIME\n我们走进咖啡馆。';
  await prep.prepareRequest([{is_user:true,mes:block(raw)}],settings,{engine,matchOnly:true});
  const [probe]=passed;
  assert.equal(probe.length,raw.length);
  assert.doesNotMatch(probe,/Time：|17:00|Weather|大雪|Location/u);
  assert.equal(probe.indexOf('TIME'),raw.indexOf('TIME'));assert.equal(probe.indexOf('咖啡馆'),raw.indexOf('咖啡馆'));
});

test('可选活动行可以触发 EV，独立地点、泛场馆、时间与其他通道关键词只读各自的正文',()=>{
  const input=block('Scene：新宿区 紫藤馆 | Activity：咖啡馆聚餐 | Weather：晴');
  assert.deepEqual(structuredSceneFields(input).map(f=>[f.kind,f.value]),
    [['location','新宿区 紫藤馆'],['activity','咖啡馆聚餐'],['weather','晴']]);
  for(const key of ['Activity','当前活动','活動']) {
    const only=block(key+'：咖啡馆聚餐');
    assert.deepEqual(locate(only,null,[site('20100','咖啡馆')]).directPlaceIds,[]);
    assert.deepEqual(detectGenericVenueIntents([{text:only}]),[]);
  }
  assert.deepEqual(locate(input).directPlaceIds,[flowerShop.id]);
  const categories={},fragments={};
  for (const layer of ['TN','IN','EX','EV']) {
    categories[layer]={id:layer,name:layer,layer,activationKeywords:['聚餐']};
    fragments[layer]={id:layer,title:layer,categoryId:layer,regionId:'@any',body:layer+'聚餐测试正文。'};
  }
  const real=createBaselineEngine(data,{materialLibrary:{categories,fragments}});
  const {prompt}=real.runEngine([{is_user:false,mes:input}],{historyDepth:2},{requestType:'normal'});
  assert.match(prompt,/EV聚餐测试正文/u);
  assert.doesNotMatch(prompt,/(?:IN|EX|TN)聚餐测试正文/u);
  const time=engine.resolveTimeStateDetailed(entries(block('Activity：23:58 午夜聚餐'),null,'TN')).state;
  assert.equal(time.clockEndpoint,null);
});
