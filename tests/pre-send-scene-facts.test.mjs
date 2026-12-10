import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createBaselineEngine } from '../src/baseline.js';
import { calibrateSemanticClock } from '../src/pre-send-scene-facts.js';

const engine = createBaselineEngine(JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url))));
const assistant = mes => ({role:'assistant',mes});
const player = (mes, hint) => ({role:'user',mes,...(hint && {ljPreSendScene:hint})});
const card = time => assistant('<time_loc>Time: '+time+'\nWeather: 晴</time_loc>');
const run = chat => engine.runEngine(chat,engine.normalizeSettings({historyDepth:5}),{requestType:'normal'}).diagnostics.restoredStoryState;
const resolve = (chat, raw, input='', freeCalendar=false, paceSignal) => calibrateSemanticClock(raw,{chat,userIdx:chat.length,input,freeCalendar,paceSignal});

test('只沿用正文时间栏实写过的年，跨过年末后连续沿用新年', () => {
  const chat = [card('2024年12月30日'),card('12月31日'),card('01-01 08:00'),card('01-02 09:00'),card('01-03 10:00')];
  const time = resolve(chat,'2099-01-04 18:00','第二天傍晚');
  assert.equal(time.dateYear,2025);
  const state = run([...chat,player('第二天傍晚\nTime: '+time.time,{dateYear:time.dateYear})]);
  assert.deepEqual([state.date.year,state.date.month,state.date.day,state.clockEndpoint.hour],[2025,1,4,18]);
  assert.equal(resolve([card('2024-12-31')],'01-01 20:00','翌日').dateYear,2025);
});

test('工具楼、题词和正文比喻里的年份不能填进当前时间', () => {
  const chat = [assistant('<time_loc>Epigraph: 像1984年7月1日一样。\nTime: 12月31日 08:00</time_loc>像1993年一样。'),
    {role:'tool',content:'<time_loc>Time: 2012年7月1日</time_loc>'},assistant('唱片封面写着1999年3月2日。')];
  const result = resolve(chat,'2040年1月1日 06:00','她想起1997年；天亮了。');
  assert.equal(result.dateYear,null);
  assert.doesNotMatch(result.time,/2040|1997/);
  const state = run([...chat,player('她想起1997年；天亮了。\nTime: '+result.time,{dateYear:result.dateYear})]);
  assert.deepEqual([state.date.year,state.date.month,state.date.day],[null,1,1]);
});

test('明确的多年跳转按玩家实写的跨度推算，模糊长跳留空，自由历法保留原文', () => {
  const chat = [card('2024年2月1日')];
  assert.equal(resolve(chat,'02-01 16:00','十年后，她回到家乡。').dateYear,2034);
  assert.equal(resolve(chat,'02-01 16:00','多年后，她回到家乡。').dateYear,null);
  assert.equal(resolve(chat,'02-01 16:00','三年前，她回到家乡。').dateYear,2021);
  assert.equal(resolve([], '02-01 16:00','十年后').dateYear,null);
  assert.deepEqual(resolve([], '2087年 16:00'),{time:'16:00'});
  assert.deepEqual(resolve([], '2087 16:00'),{time:'16:00'});
  assert.equal(resolve([], '11-30 08:00','转眼到了2031年11月30日。').dateYear,2031);
  assert.equal(resolve(chat,'02-01 16:00','她笑说十年后再来。',false,'slow').dateYear,2024);
  assert.deepEqual(resolve(chat,'星历一二三四年 红月第六夜','十年后',true),{time:'星历一二三四年 红月第六夜'});
});

test('只有语义明确维持天气时才跳过本轮玩家天气抓词，实际变化仍覆盖前卡', () => {
  const previous = card('2026年6月15日 12:00');
  for (const mes of ['她问：“明天会不会刮台风？”','他说起上个月的暴雨。']) {
    assert.equal(run([previous,player(mes,{keepWeather:true})]).weather?.type,'clear');
  }
  assert.equal(run([previous,player('她问：“明天会不会刮台风？”')]).weather?.type,'typhoon');
  assert.equal(run([previous,player('暴雨终于过去了。\nWeather：雨停，紫阳花仍在滴水')]).weather?.type,'not_raining');
});
