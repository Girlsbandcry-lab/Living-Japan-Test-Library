import test from 'node:test';
import assert from 'node:assert/strict';
import {calendarMonthDays,calendarShift,calendarWeekday,calendarMonthPart} from '../src/material-calendar-axis.js';
import {evaluateConditionWindow,validateConditions} from '../src/material-conditions.js';
import {materialCalendarPhase,eventOccurrence,parseMaterialLeaves} from '../src/material-leaf-import.js';
import {validateComponentFile} from '../src/portable-components.js';
import {matchPlaceExclusiveEntry,normalizePlaceExclusiveEntry} from '../src/place-exclusive-entries.js';

const spec = {months:Array.from({length:13},(_,i)=>({id:'m'+(i+1),index:i+1,name:i===12?'霜之月':(i+1)+'月',days:i===12?40:30,season:i===12?'霜季':'花季'})),
  weekMode:'custom_cycle',weekNames:['金曜','树曜','冰曜','炎曜','水曜','风曜','石曜','月曜','日曜'],
  customWeathers:[{id:'red-rain',name:'赤雨',aliases:['红雨']}],daylightProfile:'normal'};
const state=(month,day,extra={})=>({calendarSpec:spec,date:{year:3,month,day},...extra});
const timed={startTime:'22:00',endTime:'04:00'};
const matches=(c,s,options)=>evaluateConditionWindow(c,s,options).matched;

test('自定义历元逐日推进；第十三月四十日、年首凌晨、不同长度曜日和旬共用同一计日',()=>{
  const prior={year:2,month:13,day:40};
  assert.deepEqual(calendarShift(prior,1,spec),{year:3,month:1,day:1});
  assert.deepEqual(calendarShift({year:null,month:1,day:1},-1,spec),{year:null,month:13,day:40});
  const day=calendarWeekday(prior,spec);
  const current=state(1,1,{minutes:100,weather:{type:'红雨'}});
  const selected={months:[13],daysOfMonth:[40],weekdays:[day],startDate:'13-20',endDate:'01-10',weatherTypes:['red-rain'],...timed};
  assert.doesNotThrow(()=>validateConditions(selected,spec));
  assert.throws(()=>validateConditions(selected));
  assert.throws(()=>validateConditions({...selected,startDate:'13-41'},spec));
  const hit=evaluateConditionWindow(selected,current);assert.equal(hit.matched,true);assert.deepEqual(hit.attributedDate,prior);assert.equal(hit.attributedWeekday,day);
  assert.equal(matches({...selected,weatherTypes:['clear']},current),false);
  const rule=normalizePlaceExclusiveEntry({id:'test',title:'夜场',body:'示例',conditions:selected});
  assert.ok(matchPlaceExclusiveEntry(rule,current).matched);
  const xun={...spec,weekMode:'ten_day_xun'};
  assert.deepEqual([13,14,26,27,40].map(day=>calendarMonthPart({month:13,day},xun)),[0,1,1,2,2]);
  assert.ok(matches({weekdays:[8],monthParts:[2]},state(13,27,{calendarSpec:xun})));
  assert.ok(matches({weekdays:[8]},state(6,3,{calendarSpec:{...spec,weekMode:'none'}})));
  assert.equal(calendarMonthDays(2024,2),29);assert.equal(calendarMonthDays(2023,2),28);
});

test('闰月折入下旬；模糊时辰按实际区间，跨午夜区间按对应日期，明确分钟仍精确',()=>{
  const leap=state(4,3);
  leap.date.monthPart=2;
  assert.equal(matches({monthParts:[0]},leap),false);
  assert.ok(matches({monthParts:[2]},leap));
  assert.ok(matches({monthParts:[2],...timed},{...leap,minutes:60}));
  const leapDay={calendarSpec:{clockMode:'twelve_shichen'},date:{year:2024,month:2,day:29}};
  assert.ok(matches({startDate:'02-29',endDate:'02-29'},leapDay));
  const chou=state(4,3,{clockEndpoint:{minutes:60,periodStart:60,periodEnd:179}});
  const window={startTime:'01:30',endTime:'02:30'};
  assert.ok(matches(window,chou));
  const atDawn=state(4,3,{clockEndpoint:{minutes:300,periodStart:300,periodEnd:419}});
  const anchors=[{month:4,anchors:{dawn:'05:15',sunrise:'06:00',sunset:'18:00',nightfall:'19:00'}}];
  const daylight={dayPart:'day',timeWindows:[{from:'dawn',to:'dawn'}]};
  assert.ok(materialCalendarPhase(daylight,atDawn,anchors));
  assert.equal(materialCalendarPhase(daylight,{...atDawn,clockEndpoint:{minutes:300}},anchors),null);
  assert.equal(matches(window,{...chou,clockEndpoint:{minutes:60}}),false);
  const zi=state(13,40,{clockEndpoint:{minutes:1380,periodStart:1380,periodEnd:59}});
  assert.ok(matches({months:[1],daysOfMonth:[1],startTime:'00:30',endTime:'00:45'},zi));
  assert.equal(matches({months:[13],startTime:'00:30',endTime:'00:45'},zi),false);
  assert.ok(matches({months:[13],daysOfMonth:[40],...timed},zi));
});

test('粗粒度按作者月份归属，跨年节庆按实际年长预热、举办和收尾；永昼永夜接受对应日照窗口',()=>{
  const range={startDate:'13-20',endDate:'01-10'};
  assert.ok(matches(range,state(13,undefined),{allowPartialDate:true}));
  assert.ok(matches(range,{calendarSpec:spec,date:{season:'霜季'}},{allowPartialDate:true}));
  assert.equal(matches({...range,months:[6]},{calendarSpec:spec,date:{season:'霜季'}},{allowPartialDate:true}),false);
  assert.ok(matches({daysOfMonth:[20]},state(13,undefined),{allowPartialDate:true}));
  assert.equal(evaluateConditionWindow({daysOfMonth:[20]},state(13,undefined),{allowPartialDate:true}).attributedDate,null);
  const event={title:'会期',calendar:{event:true,start:{month:1,day:2},end:{month:1,day:3},leadDays:2,tailDays:1}};
  for(const [month,day,stage,offset] of [[13,39,null],[13,40,'before',2],[1,2,'during',0],[1,4,'after',-2],[1,5,null]]){
    const result=eventOccurrence(event,state(month,day));
    assert.equal(result.phase?.stage||null,stage);
    if(stage)assert.equal(result.phase.startOffset,offset);
  }
  const overnight={title:'闭幕夜',conditions:timed,calendar:{event:true,start:{month:13,day:40},end:{month:13,day:40}}};
  assert.equal(eventOccurrence(overnight,state(1,1,{minutes:60})).phase?.stage,'during');
  assert.equal(eventOccurrence(overnight,state(1,1,{minutes:300})).phase,undefined);
  const withProfile=daylightProfile=>({calendarSpec:spec,daylightProfile});
  assert.ok(materialCalendarPhase({dayPart:'night',timeWindows:[{from:'late_night',to:'late_night'}]},withProfile('sunless')));
  assert.equal(materialCalendarPhase({dayPart:'day'},withProfile('sunless')),null);
  assert.ok(materialCalendarPhase({dayPart:'day',timeWindows:[{from:'midday',to:'midday'}]},withProfile('endless_day')));
});

test('自定义月名、日长、天气别名从收稿到作品校验再到实际条件匹配',async()=>{
  const raw='对象名：静园\n日期：霜之月20日至1月10日\n天气：红雨\n【正文开始】\n测试。';
  const work=await parseMaterialLeaves([{name:'静园.md',text:async()=>raw}],{mapId:'board',authorId:'author',workId:'weather',version:1,title:'示例',layer:'TN',calendarSpec:spec});
  assert.equal(work.fragments.length,1);
  const fragment=work.fragments[0];
  assert.deepEqual(fragment.conditions,{startDate:'13-20',endDate:'01-10',weatherTypes:['red-rain']});
  assert.equal(fragment.pendingCondition,undefined);
  const result=validateComponentFile(work);
  assert.deepEqual(result.errors,[]);
  assert.ok(matches(fragment.conditions,state(13,40,{weather:{type:'red-rain'}})));
  assert.equal(validateComponentFile({...work,worldCalendar:undefined}).valid,false);
  const region={id:'inner',name:'内境',realmOverride:{worldCalendar:{weekMode:'none'}}};
  const local={...work,regions:[region,{id:'child',parentId:'inner',name:'遗迹'}],fragments:[{...fragment,regionId:'child'}]};
  assert.deepEqual(validateComponentFile(local).errors,[]);
  assert.equal(validateComponentFile({...local,regions:[{...region,realmOverride:{worldCalendar:'gregorian'}},local.regions[1]]}).valid,false);
});
