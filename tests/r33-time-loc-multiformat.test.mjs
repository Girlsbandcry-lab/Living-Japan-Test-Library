import './r33-date-weekday.cases.mjs';
import './r33-clock-ambient.cases.mjs';
import './r33-structured-scene-fields.cases.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createBaselineEngine } from '../src/baseline.js';

const data = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url),'utf8'));
const engine = createBaselineEngine(data);
const settings = engine.normalizeSettings({historyDepth:6});
const block = text => '<time_loc>\n'+text+'\n</time_loc>';
function read(latest, ...history) {
  const chat = history.reverse().map(mes => ({is_user:false,mes}));
  chat.push({is_user:true,mes:latest});
  const entries = engine.collectChannelEntries(chat,'TN',6,'preview',settings);
  return {...engine.resolveTimeStateDetailed(entries), timeline:engine.plannedStoryTime(entries)};
}

test('四行状态优先；同层散文、变量和另一天的旧气象不能污染当下',()=>{
  const fields = 'Date: Apr 4, 1999 (日)\nTime: 4:15 PM\nWeather: 大雪\nLocation: 银座 ｜ 店内';
  for(const raw of [block(fields)+' 2000-05-05 23:00 暴雨', '<UpdateVariable>\n'+fields+'\n</UpdateVariable>\n2020年5月5日23:00 大雨']) {
    const {state} = read(raw);
    assert.deepEqual([state.date.year,state.date.month,state.date.day,state.effectiveWeekday,state.clockEndpoint.minutes,state.weather.type],
      [1999,4,4,0,975,'heavy_snow']);
  }
});
test('同日能补钟点与天气，跨日、跨年、跨午夜及无日期相对推进只取本日',()=>{
  const old = block('Time: 2026-12-31 23:40\nWeather: 大雨');
  const same = read(block('Time: 12/31 (木)'), '街边还有人。', old);
  assert.equal(same.state.clockEndpoint.minutes,1420);
  assert.equal(same.state.weather.type,'heavy_rain');
  assert.equal(same.sources.weather.historyIndex,2);
  for(const latest of ['Time: 2027-01-01', 'Time: 次日', 'Time: 隔天']) {
    const {state} = read(block(latest),'现在正下着大雪。',old);
    assert.deepEqual([state.date.year,state.date.month,state.date.day,state.clockEndpoint,state.weather],[2027,1,1,null,null]);
  }
  const sameNew = read('天晴了。',block('Time: 2027-01-01'),old);
  assert.equal(sameNew.state.clockEndpoint,null);
  const unknown = read('次日。','昨晚23:40，大雨。');
  assert.equal(unknown.state.clockEndpoint,null); assert.equal(unknown.state.weather,null);
  const reordered = read(block('Weather: 大雪\nTime: 07:15\nDate: 次日'),old);
  assert.deepEqual([reordered.state.date.day,reordered.state.clockEndpoint.minutes,reordered.state.weather.type],[1,435,'heavy_snow']);
  const mixed = read('次日。','次日。',old);
  assert.deepEqual([mixed.state.date.month,mixed.state.date.day],[1,1]);
  const stepped = read('次日。',block('Time: 次日'),old);
  assert.deepEqual([stepped.state.date.month,stepped.state.date.day],[1,2]);
});
test('完整钟点区间推进到终点，只在真正的未来计划中生成时间节点',()=>{
  for (const join of ['->','→','—>','～','~','至','到']) {
    for(const bar of ['|','｜']) {
      const {state,timeline} = read('2017-04-08 '+bar+' 土 23:40 '+join+' 2017-04-09 '+bar+' 日 00:25');
      assert.equal(timeline,null,join);
      assert.deepEqual([state.date.day,state.effectiveWeekday,state.clockEndpoint.minutes,state.timeRange.kind],[9,0,25,'range'],join);
    }
  }
  const result = read('4月3日 周一 23:40 -> 4月4日 00:25');
  assert.equal(result.state.scannedWeekday,null);
  assert.equal(result.state.effectiveWeekday,null);
  assert.equal(read('周日去博物馆，周三到公园，周五去看夜赛。','2026年5月2日').timeline.nodes.length,3);
});

test('计划与倒扫在缺省钟点和结构化状态旁的异日叙述下仍对齐',()=>{
  for(const text of ['4月3日 周一23:40 大雨 → 4月4日','4月3日23:40 大雨 → 4月4日00:25']) {
    assert.equal(read(text).timeline,null);
    assert.equal(read(text).state.weather,null);
  }
  const {state}=read('Time: 4月3日 周一 23:40 -> 4月4日 00:25\n叙述说4月5日周三10:30');
  assert.equal(state.scannedWeekday,null);
  assert.equal(state.clockEndpoint.minutes,25);
  assert.equal(read('Time: 4月3日 08:30 晴天\n午后下起大雨').state.weather.type,'clear');
  const same=read('4月3日08:30大雨，仍是4月3日');
  assert.equal(same.state.clockEndpoint.minutes,510);
  assert.equal(same.state.weather.type,'heavy_rain');
});
