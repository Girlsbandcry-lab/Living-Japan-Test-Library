import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarForecast, calendarMonth, createStoryCalendar, enabledCalendarEvents, shiftCalendarDate } from '../ui/story-calendar.js';
import { createSession } from '../src/session.js';

test('月历按公历排星期，未知年份按平年排二月',()=>{
  assert.equal(calendarMonth(2026,5).offset,4);
  assert.equal(calendarMonth(2024,2).days.length,29);
  assert.equal(calendarMonth(2026,2).days.length,28);
  assert.equal(calendarMonth(null,2).days.length,28);
  assert.equal(calendarMonth(4,2).days.at(-1).day,29);
  assert.equal(calendarMonth(4,2).offset,6);
  assert.deepEqual(shiftCalendarDate({year:99,month:12,day:31},1),{year:100,month:1,day:1});
  assert.equal(calendarMonth(999600,2).days.length,29);
});

test('节前预告、跨月与本地点周期活动共用日历；暂停的活动不出现',()=>{
  const month={year:2026,month:4,day:1},anchor={...month,day:29};
  const festival={id:'festival',title:'五月活动',dateWindow:{start:{month:5,day:2},event:true,leadDays:2,tailDays:2},dayConditions:{}};
  const local={id:'night',title:'周六放映',body:'影片',enabled:true,conditions:{weekdays:[6],startTime:'22:00',endTime:'05:00'}};
  const unscheduled={...local,id:'weatherOnly',conditions:{weatherTypes:['rain']}};
  const r=calendarForecast({anchor,month,story:{weather:{type:'rain'}},events:[festival],entries:[local,{...local,id:'paused',enabled:false},unscheduled]});
  assert.deepEqual(r.list.map(a=>[a.id,a.date.month,a.date.day,a.kind]),[['night',5,2,'本地点活动'],['festival',5,2,'节庆活动']]);
  assert.ok(!r.dots.has('2026-4-30')); assert.ok(r.dots.has('2026-5-2'));
  const frag={id:'a',title:'活动',dateTrigger:true,calendar:{start:{month:5,day:2},dayPart:'night'},conditions:{startTime:'20:00',endTime:'23:00'}};
  const engine={data:{materialLibrary:{fragments:{a:frag}},packages:[{id:'on',layer:'EV',materialFragmentId:'a'},{id:'off',layer:'EV',materialFragmentId:'a'}]},packageEnabled:item=>item.id==='on'};
  const enabled=enabledCalendarEvents(engine,{layers:{EV:true}});assert.equal(enabled.length,1);assert.equal(enabled[0].dateWindow.dayPart,'night');assert.equal(enabled[0].dayConditions.startTime,'20:00');
  assert.equal(enabledCalendarEvents(engine,{layers:{EV:false}}).length,0);
});

test('沙盘调用真实预览入口，仅使用给定情景；不读取聊天、不通知、不写存档',async()=>{
  const calls=[];
  const engine={data:{},normalizeSettings:s=>s||{},normalizeTextOverrides:()=>({}),normalizeUIPreferences:()=>({}),runEngine:(messages,settings,options)=>{calls.push([messages,settings,options]);return {prompt:'仅临时试算',packageIds:[]};}};
  const session=createSession({engine,store:{read:()=>({}),update:()=>assert.fail('不应写入')},context:()=>assert.fail('不应读聊天'),onChange:()=>assert.fail('不应发布诊断')});
  const text='2026年5月3日 02:00 小雨';const a=await session.preview(undefined,{calendarTrial:{text,placeId:'park'}});
  assert.equal(a.prompt,'仅临时试算');assert.deepEqual(calls[0][0],[{is_user:false,mes:text}]);assert.deepEqual(calls[0][2].directPlaceIds,['park']);
  assert.equal(session.runtime.getLastPreview(),null);assert.equal(session.runtime.getLastActualInjection(),null);
});

test('退出、横竖暂停后，旧试算的异步结果不会重新打开沙盘',async()=>{
  let finish;let renders=0;
  const ui={state:{},engine:{data:{packages:[]}},bridge:{store:{read:()=>({})},session:{preview:()=>new Promise(resolve=>{finish=resolve;})}}};
  const calendar=createStoryCalendar(ui,{},()=>{renders++});
  const state={date:{year:2026,month:5,day:4},weekdayCorrected:true,scannedWeekday:{exact:6},effectiveWeekday:1};
  const html=calendar.markup(state,{},{});assert.ok(html.includes('文内字面：周六 → 实际采用：周一'));assert.ok(html.includes('当日及未来 7 天'));
  const pending=calendar.action({hasAttribute:()=>false,dataset:{calDay:'3'}});assert.ok(calendar.trial);calendar.reset();finish({packageIds:['x']});await pending;
  assert.equal(calendar.trial,null);assert.equal(calendar.result,null);assert.equal(renders,1);
});

test('模拟雨停使用内置天气识别词；同日同地同名的活动仅列一次',async()=>{
  let sample;
  const ui={state:{},engine:{data:{packages:[]}},bridge:{store:{read:()=>({})},session:{preview:async(_,args)=>{sample=args.calendarTrial.text;return {prompt:'',packageIds:[]};}}}};
  const calendar=createStoryCalendar(ui,{not_raining:'雨停'},()=>{});
  calendar.markup({date:{year:2026,month:5,day:4}}, {}, {});
  await calendar.changeWeather('not_raining');assert.match(sample,/雨停了/);
  const festival={title:'例大祭',id:'1',location:'东京',dateWindow:{start:{month:5,day:5},event:true},dayConditions:{}};
  const date={year:2026,month:5,day:4};const forecast=calendarForecast({anchor:date,month:date,events:[festival,{...festival,id:'2'},{...festival,id:'3',location:'仙台'}]});
  assert.deepEqual(forecast.list.map(r=>[r.location,r.dates.length]),[['东京',1],['仙台',1]]);
});
