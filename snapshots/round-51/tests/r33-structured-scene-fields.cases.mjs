import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createBaselineEngine} from '../src/baseline.js';
import {createRuntimeFetcher} from '../src/region-pack-runtime.js';
import {structuredSceneFields} from '../src/structured-scene-fields.js';

const runtime = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url), 'utf8'));
const layers = ['TN', 'EX', 'IN', 'EV'];
const defaults = ['time_loc', 'time_format', 'title'];
const ward = {id:'00011', kind:'special_ward', name:'新宿区', parentId:'00010'};
const prefecture = {id:'00010', kind:'prefecture', name:'东京都'};
const engine = createBaselineEngine({...runtime, adminNodes:[prefecture, ward]});
const site = (id, name, details = {}) => ({
  id, name, nameSurfaceVersion:1, fullNames:[name], kind:'poi', adminNodeId:ward.id, regionCode:'13', ...details,
});
const a = site('20001','山茶馆',{kind:'facility'});
const b = site('20002','紫藤馆',{kind:'facility'});
const shops = [a,b].map((building,i) => site('2000'+(i+3), '铃屋 '+building.name+'店', {
  activationParentIds:[building.id], chainBrand:'铃屋', bodyStatus:i ? 'empty' : 'written',
}));
const candidates = [a,b,...shops];
const collect = (text, role='assistant', layer='EX', settings) =>
  engine.collectChannelEntries([{role, content:text}],layer,4,'preview',settings);
const locate = (entries) => engine.resolveCanonicalPlaceMatchDetailed(entries,candidates,{}, {favoritePlaceIds:[shops[0].id]});

test('四通道与已安装旧资料包沿用新默认，只迁移完全相同的旧列表', async () => {
  const oldRuntime=structuredClone(runtime);
  for (const key of layers) oldRuntime.defaultSettings.channelTags[key].priority=['time_format','title'];
  const fetchRuntime=createRuntimeFetcher({baseUrl:'http://local.invalid/',emptyRuntime:runtime,hasRuntime:true,
    resourceFetcher:async()=>Response.json(oldRuntime)});
  const loaded=await (await fetchRuntime('data/runtime/runtime.json')).json();
  const legacy=['scene_v2','title_v2'];
  const oldEngine=createBaselineEngine({...loaded,settingsMigration:{legacyV2:{exactPriorityByLayer:Object.fromEntries(layers.map(key=>[key,legacy]))}}});
  for (const layer of layers) {
    assert.deepEqual(runtime.defaultSettings.channelTags[layer].priority,defaults);
    assert.deepEqual(loaded.defaultSettings.channelTags[layer].priority,defaults);
    for (const old of [['time_format','title'],legacy])
      assert.deepEqual(oldEngine.normalizeSettings({channelTags:{[layer]:{priority:old}}}).channelTags[layer].priority,defaults);
    for (const explicit of [['title','time_format'],['title'],['time_loc','private'],[],['UpdateVariable']])
      assert.deepEqual(oldEngine.normalizeSettings({channelTags:{[layer]:{priority:explicit}}}).channelTags[layer].priority,explicit);
    assert(!loaded.defaultSettings.channelTags[layer].excluded.includes('UpdateVariable'));
    assert(!defaults.includes('UpdateVariable'));
  }
});

test('优先标签、当前输入边界及排除先后生效；变量正文只在未命中优先块时提供字段', () => {
  const normal='<UpdateVariable>{"Location":"东京都 新宿区 山茶馆","Weather":"大雨"}</UpdateVariable>';
  const good='<time_loc>Location: 东京都 新宿区 紫藤馆 ｜ 室内\nWeather: 晴天</time_loc>';
  for (const role of ['user','assistant']) {
    for (const layer of layers) {
      const [inner] = collect(normal+'<think>'+good+'</think>'+good+'，山茶馆',role,layer);
      assert.equal(inner.locationBoundary,'东京都 新宿区 紫藤馆 ｜ 室内');
      assert.deepEqual(inner.tagNames,['time_loc']); assert.equal(inner.path,'priority');
      assert(!inner.text.includes('山茶馆')); assert(!inner.text.includes('大雨'));
      const [outer] = collect(normal+'<think>'+good+'</think>',role,layer);
      assert.equal(outer.hasPriorityTags,false); assert.equal(outer.locationBoundary,'东京都 新宿区 山茶馆');
      assert.deepEqual(locate([outer]).directPlaceIds,[a.id]);
    }
  }
  const [bounded]=collect(good+'<selection>'+normal+'</selection>','user','EX',
    {currentUserBoundary:{start:'<selection>',end:'</selection>'}});
  assert.equal(bounded.path,'current_user_tag'); assert.equal(bounded.locationBoundary,'东京都 新宿区 山茶馆');
});

test('中英繁结构化地点、终点与时间天气共享字段边界，同时保留主框架和子空间', () => {
  for (const loc of ['LOCATION','Scene','Place','地点','地點','所在地','当前地点','當前地點','场景','場景']) {
    for (const next of ['Next Location','next\tSCENE','Next Place','Destination','下一地点','下一地點','下一场景','下一場景','转场地点','轉場地點','目的地']) {
      const text='- "'+loc+'": 新宿区 山茶馆 ｜ 一楼｜ 時間：16:00\n* '+next+'：新宿区 紫藤馆 | 书店 | 氣象:晴天';
      const fields=structuredSceneFields(text);
      assert.deepEqual(fields.map(row=>row.kind),['location','time','destination','weather']);
      assert.deepEqual(fields.map(row=>row.value),['新宿区 山茶馆 ｜ 一楼','16:00','新宿区 紫藤馆 | 书店','晴天']);
      for (const field of fields) assert.equal(text.slice(field.valueStart,field.end),field.value);
    }
  }
  for(const [key,kind] of Object.entries({Time:'time',Date:'time',时间:'time',時間:'time',日期:'time',当前时间:'time',當前時間:'time',
      Weather:'weather',天气:'weather',天氣:'weather',气象:'weather',氣象:'weather'})){
    const json=JSON.stringify({Place:'新宿区 紫藤馆',[key]:'晴天'});
    assert.deepEqual(structuredSceneFields(json).map(row=>[row.kind,row.value]),[['location','新宿区 紫藤馆'],[kind,'晴天']]);
  }
  assert.deepEqual(structuredSceneFields('Please take your place: we have opened the doors.'),[]);
});

test('同区转场后含稿/收藏的旧楼分店无法借用新场景的同名店，旧地只进入退场诊断', () => {
  for (const next of ['Next Location','下一場景','Location']) {
    const [entry]=collect('<time_loc>Location: 东京都 新宿区 山茶馆\n'+next+': 新宿区 紫藤馆 ｜ 铃屋\nWeather:晴天</time_loc>');
    assert.equal(entry.locationBoundary,'新宿区 紫藤馆 ｜ 铃屋');
    const result=locate([entry]);
    assert.deepEqual(result.directPlaceIds,[shops[1].id]);
    assert.equal(result.matches[0].cascadedChain.containerId,b.id);
    assert.deepEqual(result.displacedPlaces.map(row=>[row.id,row.keptId,row.suppressionReason]),[[a.id,shops[1].id,'later_valid_place']]);
  }
  const [active]=collect('<UpdateVariable>{"Place":"新宿区 山茶馆","Destination":"新宿区 紫藤馆"}</UpdateVariable>回忆曾去山茶馆。');
  assert.deepEqual(locate([active]).directPlaceIds,[b.id]);
  const partial=engine.collectChannelEntries([{role:'assistant',content:'新宿区 山茶馆'}, {role:'assistant',content:'Location: 新宿区｜铃屋'}],'EX',4,'preview');
  assert.equal(locate(partial).matches[0].cascadedChain.containerId,ward.id);
  const [unknown]=collect('<time_loc>Location: 新宿区 山茶馆\nNext Place: 新宿区 无名小站</time_loc>');
  assert.deepEqual(locate([unknown]).directPlaceIds,[]);
  const entries=engine.collectChannelEntries([{role:'assistant',content:'新宿区 紫藤馆'}, {role:'assistant',content:'Location: 虚构城'}],'EX',4,'preview');
  assert.deepEqual(locate(entries).directPlaceIds,[]);
});
