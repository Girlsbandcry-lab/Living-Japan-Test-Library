import { deferred } from './helpers/deferred.mjs';
import assert from 'node:assert/strict';
import { parseMaterialLeaves } from '../src/material-leaf-import.js';
import { createTextSearchSession } from '../src/text-search-session.js';
import { selectMaterialFragments } from '../src/material-library.js';
import { createTransitService } from '../src/transit-service.js';
import { prepareInjectionPlace, qualifiedInjectionName, prepareInjectionEndpoints } from '../src/injection-names.js';
import { resolveRouteEntity } from '../ui/map.js';
import { administrativePlaceGroupId, placeChannelLayer, placeTextGroupBlockReason, placeTextBlockReason } from '../src/living-area-expansion.js';

const tests = [];
const test = (name, testCase) => tests.push([name,testCase]);

test('LJ-013 真实 EV 选择器按 leadDays/tailDays 分段且未预填索引', () => {
  const body = '节前筹备期间，扎好彩带。\n\n庆典当天，开灯。\n\n活动结束后，收拾装饰。';
  const fragment = { id:'ev-frag', title:'测试庆典', categoryId:'event', regionId:'@any', body, dateTrigger:true,
    calendar: { event:true, start:{month:7,day:7}, end:{month:7,day:7}, leadDays:2, tailDays:2 } };
  const data = { materialLibrary:{ categories:{event:{id:'event',layer:'EV'}}, regions:{},
    fragments:{[fragment.id]:fragment}, bindings:{} }, places:[], packages:[{id:'pkg',materialFragmentId:fragment.id}] };
  const select = day => selectMaterialFragments({ data, settings:{masterEnabled:true}, storyState:{date:{month:7,day}},
    resolveBody:()=>({body}), blockReason:()=>null });
  for (const [day, expected, phase] of [[6,'节前筹备期间，扎好彩带。','节前准备'],[7,body,'活动期间'],[8,'活动结束后，收拾装饰。','节后回顾']]) {
    const result = select(day);
    assert.equal(result.packages[0]?.body, expected);
    assert.equal(result.diagnostics.selected[0]?.phase, phase);
  }
  assert.equal(select(4).packages.length,0);
});

test('LJ-028 实际收稿支持空格范围、每周三、有空格的或', async () => {
  const make = (title, day) => ['条目名：'+title,'挂载说明：无','限定前置：','  星期：'+day,'激活时段：不限','','【正文开始】','测试句。','【正文结束】'].join('\n');
  const markdown = ['资料类型：词条','对象名：月光与星辰','',make('连续五日','周一 至 周五'),'',make('周三','每周三'),'',make('三五','每周三 或 周五')].join('\n');
  const work = await parseMaterialLeaves([{name:'月光与星辰.md',text:async()=>markdown}],{mapId:'japan',authorId:'audit',workId:'weekday-regression',version:1,title:'每周文法回归',layer:'TN',regionId:'metro'});
  assert.deepEqual(work.fragments.map(f=>[f.title,f.conditions.weekdays,f.pendingCondition || null]),[
    ['连续五日',[1,2,3,4,5],null],['周三',[3],null],['三五',[3,5],null],
  ]);
});

test('LJ-043 切目录重扫，同目录不同顺序复用', async () => {
  let complete;
  const session = createTextSearchSession({
    scan: async (_, options) => {
      const dirs = options.directoryPaths ?? ['all'];
      options.onBatch(dirs.map(id => ({id, name:'测试'})), {scanned:dirs.length});
      return {scanned:dirs.length};
    },
    onUpdate: ({type,result})=>{ if(type==='complete') complete.resolve(result); else if(type==='error') complete.reject(new Error(result.message)); },
  });
  const request = paths => {
    complete = deferred();
    session.start('测试',{directoryPaths:paths});
    return complete.promise;
  };
  const first = await request(['乙','甲']);
  const second = await request(['甲','乙','乙']);
  const third = await request(['丙']);
  const empty = await request([]);
  const unfiltered = await request(undefined);
  assert.deepEqual([first.items.length,second.reusedCache,third.items.map(row=>row.id),empty.total,unfiltered.items[0]?.id],[2,true,['丙'],0,'all']);
  assert.equal(session.stats().scanStarts,4);
});

test('LJ-054 同显示分钟仍选最快实际秒数，同批重复编号留首条并报告', () => {
  const station = (name, n) => ({stationId:'n02_station_'+name,label:name,regionId:'tokyo',longitude:139.7+n*0.01,latitude:35.7});
  const edge = (edgeId, from, seconds) => ({edgeId, lineId:'L', fromStationId:'n02_station_'+from, toStationId:'n02_station_end', referenceTravelSeconds:seconds, trackDistanceKm:1});
  const line = {lineId:'L',label:'验证线'};
  const fields = {transitTime:{stationAnchors:[station('slow',0),station('end',2)],railNetwork:{lines:[line],edges:[edge('slow_edge','slow',67)],transferLinks:[]},
    model:{rail:{initialWaitMinutes:0}}}};
  const extra = station('fast',1);
  const supplement = {stations:[extra,{...extra,label:'重复'}],lines:[line,{...line,label:'重复'}],
    edges:[edge('fast_edge','fast',61),edge('fast_edge','fast',1200)]};
  const service = createTransitService({fields,supplement});
  const endpoint = (...sourceGroupCodes) => ({id:sourceGroupCodes.join('|'),type:'station',officialRail:{sourceGroupCodes}});
  const destination = endpoint('end');
  const slow = service.estimateAll({origin:endpoint('slow'),destination}).estimates.public_transit;
  const result = service.estimateAll({origin:endpoint('slow','fast'),destination});
  const fast = result.estimates.public_transit;
  assert.equal(slow.minutes,fast.minutes);
  assert.equal(slow.referenceSeconds-fast.referenceSeconds,6);
  assert.deepEqual(fast.railPath.edgeIds,['fast_edge']);
  assert.deepEqual(result.coverage.duplicateSupplementIds,{stationIds:['n02_station_fast'],lineIds:['L'],edgeIds:['fast_edge']});
  assert.equal(service.railModel.data.stationAnchors.find(s=>s.stationId===extra.stationId).label,'fast');
});

test('LJ-031 关闭多级时诊断报告从总开关往下第一个', () => {
  const place = {id:'05Z7B',adminPath:['admin:13','admin:13106']};
  const pref = administrativePlaceGroupId('admin:13');
  const ward = administrativePlaceGroupId('admin:13106');
  const flags = {masterEnabled:false,namedPlaceBodiesEnabled:false,layers:{EX:false,IN:false},groups:{[pref]:false,[ward]:false},placeSwitches:{'05Z7B':false}};
  assert.equal(placeTextBlockReason(flags,place),'master_off');
  flags.masterEnabled = true;
  assert.equal(placeTextBlockReason(flags,place),'layer_off');
  flags.layers.EX = flags.layers.IN = true;
  flags.groups.LJ_MATERIAL_LAYER_EX = false;
  assert.equal(placeTextBlockReason(flags,place),'control_group_off:LJ_MATERIAL_LAYER_EX');
  flags.groups.LJ_MATERIAL_LAYER_EX = true;
  assert.equal(placeTextBlockReason(flags,place),'named_places_off');
  flags.namedPlaceBodiesEnabled = true;
  assert.equal(placeTextBlockReason(flags,place),'control_group_off:'+pref);
  flags.groups[pref]=true;
  assert.equal(placeTextBlockReason(flags,place),'control_group_off:'+ward);
  flags.groups[ward]=true;
  assert.equal(placeTextBlockReason(flags,place),'package_off');
  assert.equal(placeTextGroupBlockReason(flags,place),null);
  for (const key of ['materialTypeId','classificationId','typeId']) assert.equal(placeChannelLayer({[key]:'in.sport'}),'IN');
  assert.equal(placeChannelLayer({typePathIds:['layer:IN']}),'IN');
  assert.equal(placeChannelLayer({classificationId:'in.sport'},'EX'),'EX');
  flags.placeSwitches['05Z7B']=true;
  assert.equal(placeTextBlockReason(flags,place),null);
});

test('LJ-052 同族选最具体，同族具体款暂停时不回退全国通稿', () => {
  const category = {id:'event',name:'地区场景',layer:'EV'};
  const regions = {jp:{id:'jp',parentId:null},metro:{id:'metro',parentId:'jp'},kinki:{id:'kinki',parentId:'jp'}};
  const types = [['general','@any'],['nation','jp'],['local','metro']];
  const fragments = Object.fromEntries(types.map(([id,regionId])=>[id,{id,title:id,categoryId:category.id,regionId,familyId:'same'}]));
  const data = {materialLibrary:{categories:{event:category},regions,fragments,places:{},bindings:{}},places:[],
    packages:types.map(([id])=>({id,materialFragmentId:id}))};
  const pick = pause => selectMaterialFragments({ data, settings:{masterEnabled:true},
    placeContexts:[{entity:{id:'regression-place',climateRegionId:'metro'}}],
    keywordMatches:[{categoryId:'event',trigger:'地区场景'}],
    resolveBody:item=>({body:item.id}), blockReason:item=>item.id===pause?'package_off':null });
  assert.deepEqual(pick().packages.map(item=>item.id),['local']);
  const paused = pick('local');
  assert.equal(paused.packages.length,0);
  assert.ok(paused.diagnostics.evaluated.some(row=>row.id==='local'&&row.blocker==='package_off'));
  assert.ok(paused.diagnostics.evaluated.some(row=>row.id==='nation'&&row.reason==='alternate_version'));
});

test('楼内子店借最近的空间坐标，估算与路线名称保留子店本尊', async () => {
  const region = {id:'00001',kind:'ward',name:'涩谷区'};
  const area = {id:'00002',kind:'life_area',livingAreaRole:'small',name:'宇田川町一带',displayAnchorCoordinates:{longitude:139.7,latitude:35.66},parentId:'00001'};
  const building = {id:'00003',kind:'facility',name:'商场',parentId:area.id,coordinates:{longitude:139.698,latitude:35.662}};
  const floor = {id:'00004',kind:'facility',name:'六楼',parentId:building.id};
  const child = {id:'00005',kind:'poi',name:'文具店',nameSurfaceVersion:1,adminNodeId:region.id,regionCode:'13',parentId:floor.id};
  const places = new Map([region,area,building,floor,child].map(x=>[x.id,x]));
  const catalog = {resolve:async id=>places.get(id),resolveLight:async id=>places.get(id)};
  const service = createTransitService({fields:{transitTime:{stationAnchors:[],railNetwork:{lines:[],edges:[],transferLinks:[]}}}});
  const prepared = await resolveRouteEntity(child,catalog);
  const end = service.resolveEndpoint(prepared);
  assert.equal(end.id,child.id);
  assert.equal(end.sourceId,child.id);
  assert.equal(end.label,'文具店');
  assert.deepEqual(end.coordinates,building.coordinates);
  assert.equal(child.coordinates,undefined);
  const own={...child,coordinates:{longitude:139.71,latitude:35.67}};
  assert.equal(await resolveRouteEntity(own,catalog),own);
  assert.deepEqual(service.resolveEndpoint(own).coordinates,own.coordinates);
  const meta = {adminNodes:[region]};
  const expect = '涩谷区 宇田川町一带 商场 六楼 文具店';
  assert.equal(qualifiedInjectionName(await prepareInjectionPlace(child,catalog),meta),expect);
  const endpoints=await prepareInjectionEndpoints({destination:end},{destination:child},meta,catalog);
  assert.equal(endpoints.destination.label,expect);
  assert.equal(endpoints.destination.sourceId,child.id);
  delete building.coordinates;
  assert.deepEqual(service.resolveEndpoint(await resolveRouteEntity(child,catalog)).coordinates,area.displayAnchorCoordinates);
  floor.name=building.name;
  assert.equal(qualifiedInjectionName(await prepareInjectionPlace(child,catalog),meta),'涩谷区 宇田川町一带 商场 文具店');
  area.parentId=floor.id;
  delete area.displayAnchorCoordinates;
  assert.equal(service.resolveEndpoint(await resolveRouteEntity(child,catalog)),null);
  child.parentId=region.id;
  assert.equal(service.resolveEndpoint(await resolveRouteEntity(child,catalog)),null);
});

test('同级候选按楼内成员关系优先，失效或循环的支路允许下一个有效父级', async () => {
  const child={id:'A',name:'店',kind:'poi',related:[{id:'C',kind:'within',membershipKind:'district_member'},{id:'B',kind:'within',membershipKind:'facility_member'}]};
  const building={id:'B',kind:'facility',name:'楼',parentId:child.id,coordinates:{longitude:1,latitude:2}};
  const district={id:'C',kind:'life_area',name:'片区',livingAreaRole:'small',displayAnchorCoordinates:{longitude:3,latitude:4}};
  const rows=new Map([child,building,district].map(row=>[row.id,row]));
  const catalog={resolveLight:async id=>rows.get(id)};
  assert.equal((await resolveRouteEntity(child,catalog)).routeAnchor.id,building.id);
  delete building.coordinates;
  assert.equal((await resolveRouteEntity(child,catalog)).routeAnchor.id,district.id);
  rows.delete(building.id);
  assert.equal((await resolveRouteEntity(child,catalog)).routeAnchor.id,district.id);
});

let failures = 0;
for (const [name,run] of tests) {
  try { await run(); console.log('PASS',name); }
  catch (error) { failures++; console.log('FAIL',name,error.stack); }
}
console.log(JSON.stringify({passes:tests.length-failures,failures}));
process.exitCode = Number(failures > 0);

