import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {daylightFor,fixedDaylightAnchors,fixedDaylightPeriods} from '../src/realm-daylight.js';
import {calendarWindowState,materialCalendarPhase} from '../src/material-leaf-import.js';
import {resolveDaypartFromState} from '../src/shima-enaga-svg.js';

const runtime=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url)));
const anchors={dawn:'05:30',sunrise:'06:00',sunset:'18:00',nightfall:'18:30'};
runtime.calendarSegments=[{id:'june',month:6,anchors,daylightRanges:[
  {packageId:'bright',start:'06:00',end:'17:59'},{packageId:'dark',start:'18:00',end:'05:59'}]}];
const engine=createBaselineEngine(runtime);
const fixed=(sunrise='22:00',sunset='05:00')=>({profile:'fixed',sunrise,sunset});
const months={cycleMode:'months',months:[
  {id:'lake',name:'湖月',index:1,days:20,season:'雨季'},
  {id:'wind',name:'风月',index:2,days:20,season:'雨季'},
  {id:'ice',name:'冰月',index:3,days:20,season:'冬季'}]};
const point=minutes=>({minutes,hour:Math.floor(minutes/60),minute:minutes%60});
const at=(minutes,rule=fixed())=>({date:{month:6,day:12},clockEndpoint:point(minutes),daylightRules:[{monthIds:['6'],...rule}]});
const hits=(state,calendar)=>Boolean(materialCalendarPhase(calendar,state,runtime.calendarSegments));
const windowFor=key=>({timeWindows:[{from:key,to:key}]});

test('按实际地区的优先顺序选择日照，固定时间不覆盖普通月和反季日照',()=>{
  const state={calendarSpec:months,daylightProfile:'reversed_season',daylightRules:[
    {monthIds:['wind'],...fixed()},{seasons:['雨季'],profile:'sunless'},{monthIds:['lake'],profile:'endless_day'}]};
  assert.deepEqual(daylightFor({...state,date:{month:1}}),{profile:'sunless'});
  assert.deepEqual(daylightFor({...state,date:{month:2}}),fixed());
  assert.deepEqual(daylightFor({...state,date:{month:3}}),{profile:'reversed_season'});
  assert.deepEqual(daylightFor({...state,date:{season:'冬天'},daylightRules:[{seasons:['winter'],...fixed()}]}),fixed());
  assert.deepEqual(daylightFor({...state,date:{season:'雨季'},calendarSpec:{cycleMode:'seasonal'}}),{profile:'sunless'});
  assert.deepEqual(daylightFor({...at(0),daylightRules:[{seasons:['summer'],...fixed()}]}),fixed());
  assert.deepEqual(daylightFor({date:{month:6}}),{profile:'normal'});
  assert.equal(hits({...at(0),daylightRules:[]},{dayPart:'night'}),true);
});

test('仅知一个季名时，所有可能月份须一致，带日期的切片也不猜月份',()=>{
  const state={calendarSpec:months,date:{season:'雨季'},clockEndpoint:point(60),
    daylightRules:[{monthIds:['lake'],...fixed()},{monthIds:['wind'],...fixed('21:00')}]};
  assert.deepEqual(daylightFor(state),{profile:'unknown'});
  assert.equal(hits(state,{dayPart:'day'}),false);
  assert.equal(hits(state,{dayPart:'night'}),false);
  assert.equal(hits(state,{dayPart:'day',start:{month:1,day:1},end:{month:2,day:20}}),false);
  assert.equal(resolveDaypartFromState(state),'none');
  assert.equal(engine.resolveLocationTimeFocusState(state),null);
  state.daylightRules[1].sunrise='22:00';
  assert.deepEqual(daylightFor(state),fixed());
  assert.ok(hits(state,{dayPart:'day'}));
  assert.equal(engine.resolveLocationTimeFocusState(state).phase,'midday');
  assert.equal(resolveDaypartFromState(state),'day');
});

test('固定日照跨午夜，词条和日照时段按日出含、日落不含判断，钟点与日期不移动',()=>{
  assert.deepEqual(fixedDaylightAnchors(fixed('06:00','18:00')),anchors);
  assert.equal(fixedDaylightAnchors({profile:'sunless'}),null);
  assert.equal(fixedDaylightPeriods(fixed('03:00','03:00')),null);
  for(const [minutes,day] of [[1319,false],[1320,true],[1439,true],[0,true],[299,true],[300,false],[720,false]]){
    const state=at(minutes);
    assert.equal(hits(state,{dayPart:'day'}),day);
    assert.equal(hits(state,{dayPart:'night'}),!day);
    assert.equal(hits(state,windowFor('daylight')),day);
    assert.equal(hits(state,windowFor('night')),!day);
    assert.equal(hits(state,{start:{month:6,day:12},dayPart:'day'}),day);
    assert.equal(hits(state,{start:{month:6,day:11},dayPart:'day'}),false);
    const focus=engine.resolveLocationTimeFocusState(state);
    assert.equal(focus.endpointMinutes,minutes);
    assert.deepEqual([focus.month,focus.day],[6,12]);
    assert.equal(engine.evaluateConditionRule({activation:{kind:'date_time_window',startMinute:0,endMinute:300}},state).matched,minutes<300);
    for(const id of ['bright','dark'])assert.equal(engine.evaluateConditionRule({id,activation:{kind:'calendar_and_clock_variant'}},state).matched,id==='bright'?day:!day);
  }
  assert.equal(resolveDaypartFromState({...at(60),timeRange:{raw:'凌晨1点'}}),'day');
  assert.equal(resolveDaypartFromState({...at(720),timeRange:{raw:'中午12点'}}),'night');
  const watch={...at(1300),clockEndpoint:{...point(1300),periodStart:1300,periodEnd:1330}};
  assert.ok(hits(watch,{dayPart:'day'}));
  assert.ok(hits(watch,{dayPart:'night'}));
});

test('极短的白昼、黑夜和早日落不会把长度为零的时段误判为全天',()=>{
  for(const rule of [fixed('00:01','00:02'),fixed('13:00','13:01'),fixed('23:59','00:00'),fixed('12:01','12:00'),fixed('02:00','09:30')]){
    const periods=fixedDaylightPeriods(rule);
    const phases=['predawn','dawn','morning','midday','afternoon','pre_sunset','twilight','early_night','late_night'];
    for(let minute=0;minute<1440;minute++){
      const active=phases.filter(key=>{
        const [start,end]=periods[key];
        return start<=end ? minute>=start && minute<end : minute>=start || minute<end;
      });
      assert.equal(active.length,1);
      assert.equal(engine.resolveLocationTimeFocusState(at(minute,rule)).phase,active[0]);
    }
    for(const key of phases)if(periods[key][0]===periods[key][1])assert.equal(hits(at(700,rule),windowFor(key)),false);
  }
});

test('无日落的永昼永夜不借普通日落触发活动，固定日落到点才触发',()=>{
  const rule={activation:{kind:'calendar_and_time',windows:[{startMonth:6,endMonth:6,relativeStart:'sunset',startMinute:600,endMinute:1380}]}};
  for(const profile of ['sunless','endless_day']){
    const state=at(1200,{profile});
    assert.equal(engine.evaluateConditionRule(rule,state).matched,false);
    assert.equal(hits(state,windowFor('evening')),false);
    assert.equal(hits(state,{dayPart:'day'}),profile==='endless_day');
    assert.equal(resolveDaypartFromState(state),profile==='endless_day'?'day':'night');
  }
  assert.equal(engine.evaluateConditionRule(rule,at(299)).matched,false);
  assert.equal(engine.evaluateConditionRule(rule,at(300)).matched,true);
  assert.equal(engine.evaluateConditionRule(rule,{...at(1079),daylightRules:[]}).matched,false);
  assert.equal(engine.evaluateConditionRule(rule,{...at(1080),daylightRules:[]}).matched,true);
});

test('跨月夜场仍归前一天，实际天色按故事当天判断',()=>{
  const state={calendarSpec:months,date:{month:2,day:1},clockEndpoint:point(60),
    daylightRules:[{monthIds:['lake'],profile:'sunless'},{monthIds:['wind'],profile:'endless_day'}]};
  const night=calendarWindowState({startTime:'21:00',endTime:'03:00'},state);
  assert.deepEqual([night.date.month,night.date.day],[1,20]);
  assert.ok(hits(night,{start:{month:1,day:20},dayPart:'day'}));
  assert.equal(hits(night,{start:{month:1,day:20},dayPart:'night'}),false);
});

test('地点解析把地区规则传到故事状态，试算换日期时按新日期重算',()=>{
  const realm={realmId:'sky',calendarSpec:months,daylightProfile:'normal',daylightRules:[{monthIds:['lake'],profile:'sunless'}]};
  const {state}=engine.resolveTimeStateDetailed([{text:'<time_loc>Time：湖月3日 12:00</time_loc>',source:'current_user'}],realm);
  assert.deepEqual(state.daylightRules,realm.daylightRules);
  assert.equal(state.date.month,1);
  assert.equal(daylightFor(state).profile,'sunless');
  assert.equal(engine.resolveLocationTimeFocusState(state).phase,'late_night');
  assert.equal(daylightFor({...state,date:{month:2,day:3}}).profile,'normal');
});
