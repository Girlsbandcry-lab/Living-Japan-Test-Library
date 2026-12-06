import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {evaluateConditionWindow} from '../src/material-conditions.js';

const data=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
const engine=createBaselineEngine(data);
const entries=(...lines)=>lines.map((text,i)=>({source:i?'assistant_history':'current_user',text}));
const state=(...lines)=>engine.resolveTimeState(entries(...lines));
const instant=s=>[s.date?.year,s.date?.month,s.date?.day,s.effectiveWeekday,s.clockEndpoint?.minutes];
const night=(day,s)=>evaluateConditionWindow({weekdays:[day],startTime:'22:00',endTime:'05:00'},s);

test('24～29时制保留原表记的日偏移，公历日只跟随同楼层的结束时刻推进一次',()=>{
  assert.deepEqual(engine.parseTimeRangeState('23:59').endPoint,{hour:23,minute:59,minutes:1439});
  for(const text of ['24:00','25:30','29時59分']) assert.equal(engine.parseTimeRangeState(text).endPoint.dayOffset,1,text);
  for(const [text,expected] of [
    ['2016-12-31 (土) 24:00',[2017,1,1,0,0]],
    ['2016-02-28 (日) 29:59',[2016,2,29,1,359]],
    ['2016-02-29 (月) 25時半',[2016,3,1,2,90]],
    ['2017-02-28 25:30',[2017,3,1,3,90]],
    ['2017-04-08 (土) 25:30 -> 2017-04-09 (日) 01:45',[2017,4,9,0,105]],
    ['2017-04-08 (土) 23:40 -> 2017-04-09 (日) 25:30',[2017,4,10,1,90]],
  ]) assert.deepEqual(instant(state(text)),expected,text);
  assert.equal(state('4月10日 25:30').date.monthPart,1);
  assert.equal(state('4月20日 25:30').date.monthPart,2);
  assert.equal(state('25:30','2017-04-08 (土)').date.day,8);
  assert.equal(state('夜深了','2017-04-08 (土) 25:30').date.day,9);
  assert.equal(state('25:30','土曜').effectiveWeekday,6);
});

test('周六25:30与周日01:30归入同一个周六夜场，不会落入周五夜场',()=>{
  for(const [late,civil] of [
    ['2017-04-08 (土) 25:30','2017-04-09 (日) 01:30'],
    ['4月8日（土）25:30','4月9日（日）01:30'],
    ['土曜 25:30','日曜 01:30'],
  ]){
    const s=state(late), ordinary=state(civil);
    assert.deepEqual(instant(s),instant(ordinary),late);
    assert.equal(s.weekdayCorrected,false);
    assert.deepEqual(night(6,s),night(6,ordinary));
    assert.equal(night(6,s).matchMode,'overnight_prev_day');
    assert.equal(night(6,s).attributedWeekday,6);
    assert.equal(night(5,s).matched,false);
  }
  assert.equal(state('2017年4月8日（金）25:30').weekdayCorrected,true);
  assert.equal(state('4月8日 25:30').effectiveWeekday,null);
});

test('多节点计划按子句单独归一公历日，跨年进位不会改写后一节点的字面日期',()=>{
  const cases=[
    ['4月8日(土) 25:30去听现场，4月10日(月)上午八点去公园','4月9日(日) 01:30去听现场，4月10日(月)上午八点去公园'],
    ['2016年12月31日25:30去听现场，2017年1月2日9点出发','2017年1月1日1:30去听现场，2017年1月2日9点出发'],
    ['2月29日(月) 25:30去听现场，3月2日(水)上午八点去公园','3月1日(火) 01:30去听现场，3月2日(水)上午八点去公园'],
    ['土曜 25:30去听现场，月曜 8:00去公园','日曜 01:30去听现场，月曜 8:00去公园'],
  ];
  for(const [late,civil] of cases){
    const a=engine.plannedStoryTime(entries(late)).nodes,b=engine.plannedStoryTime(entries(civil)).nodes;
    assert.deepEqual(a.map(n=>instant(n.state)),b.map(n=>instant(n.state)),late);
    assert.deepEqual(a.map(n=>n.label),b.map(n=>n.label),late);
  }
  const first=engine.plannedStoryTime(entries(cases[0][0])).nodes[0];
  assert.equal(night(6,first.state).matchMode,'overnight_prev_day');
  assert.equal(night(5,first.state).matched,false);
});
