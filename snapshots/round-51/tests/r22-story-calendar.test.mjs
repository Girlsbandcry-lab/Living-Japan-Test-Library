import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {storyDatesIn} from '../src/story-time-nodes.js';
import {createSharedMaterials} from '../src/shared-materials.js';
import {matchPlaceExclusiveEntry} from '../src/place-exclusive-entries.js';
import {materialCalendarPhase} from '../src/material-leaf-import.js';
import {calendarForecast,enabledCalendarEvents} from '../ui/story-calendar.js';
import {diagnosticWording} from '../ui/diagnostic-reasons.js';

const load=async file=>JSON.parse(await readFile(new URL('../data/'+file,import.meta.url),'utf8'));
const [base,places,events,rules]=await Promise.all([
  load('empty-runtime.json'),load('materials/japan-metro-places-SDQ20261130-v4.json'),
  load('materials/japan-ev-SDQ20261126.4.json'),load('../scripts/japan-event-review.json'),
]);
const terms=createSharedMaterials({mapId:'japan',bundledRelease:events,transportFor:()=>({read:async()=>null})});
await terms.load();
const engine=createBaselineEngine({...base,usesOfficialJapanEvents:true,sharedMaterials:terms.registration()});
const settings=engine.normalizeSettings({});

test('混写日期和多时点使用同一套年月日，交通注释只保留终点',()=>{
  for(const text of ['2013年十一月 18日','２０１３ 年 １１ 月 十八日','二零一三年十一月十八日','二千零一十三年11月18号']){
    const date=engine.parseDateState(text);
    assert.deepEqual([date.year,date.month,date.day,date.weekday],[2013,11,18,1],text);
    assert.deepEqual(storyDatesIn(text+'，十一月二十日')[0].slice(1,4),['2013','11','18']);
  }
  assert.equal(engine.parseDateState('路口有十一家店'),null);
  const messages=[{is_user:true,mes:'2013年十一月 18日 下午五点 <!--traffic info： 从 一月一日商店处出发 步行，至 上野恩赐公园（目的地），所需时间约31分钟 -->'}];
  for(const layer of ['TN','EX','IN','EV']){
    const text=engine.collectChannelEntries(messages,layer,4,'preview',settings)[0].text;
    assert.equal(text.includes('一月一日'),false);
    assert.equal(text.includes('31分钟'),false);
    assert.equal(text.includes('上野恩赐公园'),layer!=='TN');
  }
});

test('每月缘日只在签收日期匹配，普通时段和剧情关键词不会涂满月历',()=>{
  for(const [id,days] of [['06CF5',[1,15,28]],['08UAB',[4,14,24]],['0AWOT',[28]],['0BHMH',[20,21]],['0F0FU',[13]]]){
    const entry=places.places.find(p=>p.id===id).exclusiveEntries[0];
    const matches=Array.from({length:31},(_,i)=>i+1).filter(day=>matchPlaceExclusiveEntry(entry,{date:{year:2013,month:5,day},clockEndpoint:{hour:10,minute:0}}).matched);
    assert.deepEqual(matches,days);
  }
  const e=places.places.find(p=>p.id==='064DS');
  const month={year:2013,month:12,day:11},forecast=calendarForecast({month,anchor:month,events:enabledCalendarEvents(engine,settings,e),entries:e.exclusiveEntries,calendarSegments:engine.data.calendarSegments});
  assert.deepEqual(forecast.marks.get('2013-12-21'),['local']);
  assert.ok(forecast.marks.get('2013-12-22').includes('annual'));
  assert.ok(forecast.marks.get('2013-12-22').includes('local'));
  assert.equal(forecast.marks.has('2013-12-20'),false,'同区另一会场不替上野显示预告');
  assert.equal(forecast.marks.has('2013-12-11'),false);
});

test('国立天文台日本时历表约束已知年份；无年份与表外沿用原件范围',()=>{
  for(const [id,month,days] of [['F1JXY098B',3,[21,20,20]],['FIZVXVHOV',9,[24,23,23]],['FH4IB765Z',12,[23,22,22]]]){
    const calendar=events.fragments.find(f=>f.id===id).calendar;
    for(const [i,year] of [1951,2013,2050].entries()){
      const actual=[19,20,21,22,23,24].filter(day=>materialCalendarPhase(calendar,{date:{year,month,day}}));
      assert.deepEqual(actual,[days[i]]);
    }
    for(const year of [null,2090]){
      const actual=[19,20,21,22,23,24].filter(day=>materialCalendarPhase(calendar,{date:{year,month,day}}));
      assert.deepEqual(actual,[calendar.start.day,calendar.additionalDates[0].start.day]);
    }
  }
});

test('真实缘日诊断区分每月日期与时段，命中后注明两种条件',()=>{
  const place=places.places.find(p=>p.id==='06CF5'),entry=place.exclusiveEntries[0];
  const reason=(day,hour)=>{
    const match=matchPlaceExclusiveEntry(entry,{date:{year:2013,month:5,day},clockEndpoint:{hour,minute:0}});
    return diagnosticWording({status:match.matched?'injected':'unmet',kind:'exclusive',originName:place.name,
      evidence:{attached:true,conditions:entry.conditions,conditionReason:match.reason}}).reason;
  };
  assert.match(reason(2,12),/每月1、15、28日才会触发/);
  assert.match(reason(1,12),/日期与时段条件/);
  assert.doesNotMatch(reason(1,23),/每月/);
  assert.match(reason(1,23),/\d\d:\d\d–\d\d:\d\d才会触发/);
});

test('浅草羽子板市在浅草寺按12月17至19日及实际天气显示，同区上野与雨天不入选',()=>{
  const place={id:'test',name:'上野恩赐公园',adminPath:['东京都','台东区']},month={year:2013,month:12,day:11};
  assert.ok(!enabledCalendarEvents(engine,settings,place).some(row=>row.sourceId==='FTHULYVL5'));
  const shrine={...place,name:'浅草寺'};
  const event=enabledCalendarEvents(engine,settings,shrine).find(row=>row.sourceId==='FTHULYVL5');
  assert.ok(event);
  const thirteen=enabledCalendarEvents(engine,settings,shrine).find(row=>row.title==='十三参拜');
  assert.ok(thirteen.annual && thirteen.priority===1);
  const rainy=calendarForecast({month,anchor:month,story:{clockEndpoint:{minutes:900},weather:{type:'rain'}},events:[event]});
  assert.equal(rainy.dots.size,0);
  for(const story of [{},{clockEndpoint:{minutes:900},weather:{type:'clear'}}]){
    const forecast=calendarForecast({month,anchor:month,story,events:[event]});
    assert.deepEqual([...forecast.dots],['2013-12-17','2013-12-18','2013-12-19']);
    assert.deepEqual(forecast.marks.get('2013-12-17'),['festival']);
  }
});

test('官方节庆原件与发布条件的预热、尾期及赛事新旧档一致',()=>{
  const byName=new Map(rules.map(r=>[r.name,r])), byId=new Map(events.categories.map(c=>[c.id,c.name]));
  const registered=new Map(Object.values(engine.data.materialLibrary.fragments).map(f=>[f.officialEventSourceId,f]));
  for(const f of events.fragments){
    const reviewed=byName.get(byId.get(f.categoryId));
    if(!f.calendar?.start || !reviewed)continue;
    assert.equal(f.calendar.leadDays || 0,reviewed.lead,f.title);
    assert.equal(f.calendar.tailDays || 0,0,f.title);
    assert.equal(registered.get(f.id).calendar.tailDays,0,f.title);
  }
  for(const id of ['FE3066SG2','FBGEI9UBB','F2M2OLQAM','F8V9XQ0GW']){
    assert.equal(events.fragments.find(f=>f.id===id).calendar.additionalDates?.length || 0,0);
    assert.deepEqual(registered.get(id).calendar.additionalDates,[]);
  }
});

test('十六个日常时段词与日历时钟逐一对应，具体数字和自然句界优先',()=>{
  const samples=[['凌晨',120],['清晨',360],['早上',480],['早晨',480],['上午',570],['中午',720],['正午',720],['下午',900],['午后',900],['傍晚',1080],['晚上',1200],['晚间',1200],['夜里',1200],['夜间',1200],['深夜',1380],['半夜',1380],['午夜',1380],['半夜里',1380]];
  for(const [word,minutes] of samples)assert.equal(engine.parseTimeRangeState(word+'再出发').endPoint.minutes,minutes,word);
  for(const [word,minutes] of [['下午5点',1020],['凌晨2点半',150],['晚上19:30',1170],['凌晨十二点',0],['深夜两点半',150],['晚上12点',0],['17:45，这是下午',1065],['17:45出门。深夜回家',1380]])assert.equal(engine.parseTimeRangeState(word).endPoint.minutes,minutes,word);
  const r=engine.parseTimeRangeState('上午10:15–11:30');assert.deepEqual([r.kind,r.start.minutes,r.endPoint.minutes],['range',615,690]);
  for(const word of ['早点休息','吃早点','早晚会知道','吃午饭','午餐','午睡','午休','火车晚点','晚点再说','去夜里酒吧','读《夜里开出的花》'])assert.equal(engine.parseTimeRangeState(word),null,word);
});

test('日期阶段优先，正日须符合时刻和指定天气，日历和普通选择都排除没有节前段的正文',async()=>{
  const {selectMaterialFragments}=await import('../src/material-library.js');
  const {eventOccurrence}=await import('../src/material-leaf-import.js');
  const window={start:{month:11,day:22},end:{month:11,day:22},event:true,leadDays:3};
  const venues={placeNames:['测试馆'],planning:{dates:[window]}};
  const mk=(id,body,cal=window)=>({id,title:id,categoryId:id,regionId:'@any',calendar:cal,body,dateTrigger:true,eventPreview:venues,conditions:{startTime:'14:00',endTime:'18:00',weatherTypes:['clear']}});
  const before=mk('有节前段','节前准备横幅。\n\n庆典当天向旅客开门。'),noBefore=mk('没有节前段','日常介绍这里的历史。');
  const local=mk('同日节庆','活动当天放映。',{...window,start:{month:11,day:20},end:{month:11,day:20},leadDays:0});
  local.eventPreview={placeNames:['测试馆']};
  const rows=[before,noBefore,local],items=rows.map(f=>({id:'包'+f.id,layer:'EV',materialFragmentId:f.id}));
  const data={packages:items,materialLibrary:{categories:Object.fromEntries(rows.map(f=>[f.id,{id:f.id,layer:'EV'}])),regions:{},fragments:Object.fromEntries(rows.map(f=>[f.id,f])),bindings:{}}};
  const state=(day,hour,weather)=>({date:{year:2021,month:11,day},clockEndpoint:{hour,minute:0,minutes:60*hour},weather:weather?{type:weather}:null});
  const go=story=>selectMaterialFragments({data,settings:{masterEnabled:true},eventVenueIds:new Set(rows.map(f=>f.id)),storyState:story,resolveBody:p=>({body:data.materialLibrary.fragments[p.materialFragmentId].body}),blockReason:()=>null});
  const early=go(state(20,17,'clear'));assert.equal(early.packages.find(p=>p.id==='包有节前段').body,'节前准备横幅。');
  assert(!early.packages.some(p=>p.id==='包没有节前段'));assert(early.diagnostics.skipped.some(r=>r.reason==='no_phase_text'));
  for(const [hour,weather,expected] of [[15,'clear',2],[6,'clear',0],[15,'heavy_snow',0],[15,null,2]]){
    const r=go(state(22,hour,weather));assert.equal(r.packages.length,expected,JSON.stringify([hour,weather]));
    assert(r.diagnostics.selected.every(e=>e.phaseStage==='during'));assert(r.packages.every(p=>!p.eventPreviewDate));
  }
  const forecastEvents=enabledCalendarEvents({data,packageEnabled:()=>true},{},{id:'v',name:'测试馆'});
  const anchor=state(20,17,'clear').date;
  const forecast=calendarForecast({month:anchor,anchor,events:forecastEvents,story:state(20,17,'clear')});
  assert.deepEqual(forecast.marks.get('2021-11-20').sort(),['festival','notice']);
  assert.equal(forecast.list.find(x=>x.id==='有节前段').kind,'节前预告');
  assert(!forecast.list.some(x=>x.id==='没有节前段' && x.preview));
  const planOnly={...before,calendar:{dayPart:'night'}};
  assert.equal(eventOccurrence(planOnly,state(22,15,'clear'),base.calendarSegments,{venue:true}).reason,'calendar_mismatch');
  assert.equal(eventOccurrence({...planOnly,calendar:null},state(22,15,'clear'),[],{venue:true}).phase.stage,'planning');
});


test('未带节前分段索引的旧资料只补读当天两条，收起、展开、普通预览一致',async()=>{
  const {createSession}=await import('../src/session.js');
  const originals=['女儿节','元日','山之日'].map(title=>events.fragments.find(f=>f.title===title));
  const window={start:{month:3,day:3},end:{month:3,day:3},leadDays:2,tailDays:0,event:true};
  const custom=originals.map((f,i)=>i===2?f:{...f,calendar:window,body:i===0?'节前筹备期间，扎一条彩带。\n\n庆典当天点灯。':'庆典当天点灯。',conditions:{},eventPreview:{placeNames:[]},dateTrigger:true});
  const local=createSharedMaterials({mapId:'japan',bundledRelease:{...events,fragments:custom},transportFor:()=>({read:async()=>null})});
  await local.load();
  const data={...structuredClone(base),usesOfficialJapanEvents:true,sharedMaterials:local.registration()};
  const chat=[{is_user:false,mes:'2021年3月2日 15:00 晴朗'}],reads=[];
  const s=createSession({engine:createBaselineEngine(data),store:{read:()=>({})},context:()=>({chat}),
    ensureSharedBodies:async ids=>{reads.push([...ids]);return local.ensureBodies(ids,data);}});
  const trial={text:chat[0].mes,includeBodies:false};
  const plan=await s.preview(undefined,{calendarTrial:trial});
  assert.deepEqual(plan.titles,['女儿节']);assert.equal(reads.length,1);assert.equal(reads[0].length,2);
  trial.includeBodies=true;
  const full=await s.preview(undefined,{calendarTrial:trial}),daily=await s.preview();
  assert.deepEqual(plan.packageIds,full.packageIds);assert.deepEqual(full.packageIds,daily.packageIds);
  assert.equal(full.prompt,daily.prompt);assert(full.prompt.includes('扎一条彩带'));
  assert(!full.prompt.includes('庆典当天点灯'));
});


test('沙盘天气选择优先于地名和文字推断，快读与全文使用同一选择',()=>{
  const input=[{is_user:false,mes:'2021年5月3日 15:00 大雪 山下公园'}];
  for (const weather of [{type:'typhoon',trigger:'台风'},null]) {
    for (const plan of [false,true]) {
      const r=engine.runEngine(input,settings,{requestType:'preview',calendarSandbox:true,calendarWeather:weather,
        textOverrides:engine.normalizeTextOverrides(),planBodies:plan,calendarPlan:plan});
      assert.equal(r.diagnostics.restoredStoryState.weather?.type,weather?.type);
    }
  }
  assert.equal(engine.runEngine(input,settings,{requestType:'preview'}).diagnostics.restoredStoryState.weather.type,'heavy_snow');
});


test('连续地图追加的两个地址分行，手写句子和手工标点照原样衔接',()=>{
  const input={tagName:'TEXTAREA',value:'先去'};
  const doc={getElementById:()=>input};
  const append=name=>assert.equal(engine.appendPlaceNameToChatInput(doc,name).ok,true);
  append('甲区 甲商场'); assert.equal(input.value,'先去甲区 甲商场');
  append('乙区 乙餐馆'); assert.equal(input.value,'先去甲区 甲商场\n乙区 乙餐馆');
  input.value+='，再去';append('丙公园'); assert.ok(input.value.endsWith('，再去丙公园'));
  input.value='';append('新地点');assert.equal(input.value,'新地点');
});
