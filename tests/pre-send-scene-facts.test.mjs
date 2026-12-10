import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createBaselineEngine } from '../src/baseline.js';
import { createPreSendFastSemanticController } from '../src/cast-sub-api-runtime.js';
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

test('玩家自带当前输入边界、优先标签和多段日期时，当轮真实时间和气象均采用校准结果', async t => {
  const ctx = {chatId:'overlay',ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'sem'}]}};
  const control = createPreSendFastSemanticController({document:null,getContext:()=>ctx,
    customSender:()=>({content:'=== FAST_SEMANTIC ===\n折算时间: 01-01 08:00\n折算天气: 小雨，紫阳花湿亮\n时间跨度信号: day_jump\n=== END ==='})});
  t.after(()=>control.destroy());
  for (const [text, priority] of [
    ['<time_loc>Location: 港口</time_loc>\n次日天亮，开始下雨。'],
    ['<time_loc>Time: 12月30日</time_loc><title>旧年</title><time_loc>Time: 12月31日</time_loc>\n次日天亮。'],
    ['<本轮用户输入><turn>12月30日备好船。12月31日到了港口。</turn>\n次日出发。</本轮用户输入><turn>外侧无关内容</turn>',['turn']],
  ]) {
    const chat=[assistant('选择开场。'),player('去港口。'),card('2054年12月31日 07:00'),player(text)];
    const settings = engine.normalizeSettings({preSendSemanticMode:'light',preSendSemanticTrigger:'always',
      subApiBindings:{fuzzyTimePlace:'st_profile:sem'},...(priority && {channelTags:{TN:{priority}}})});
    const result = await control.runPreSend({chat,settings,engine,userMessageConfirmed:true});
    assert.equal(result.status,'applied');
    const {diagnostics} = engine.runEngine(result.augmentedChat,settings,{requestType:'normal'});
    const {date,clockEndpoint,weather} = diagnostics.restoredStoryState;
    assert.deepEqual([date.year,date.month,date.day,clockEndpoint.hour,weather.type],[2055,1,1,8,'light_rain']);
    assert.equal(diagnostics.timeNodes?.length || 0,0);
    assert.equal(chat.at(-1).mes,text);
  }
});

test('多日期计划按语义判定保留当天天气，预报和旧闻不能重写每个计划节点', async t => {
  const ctx = {chatId:'weather-plan',ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'sem'}]}};
  let decision;
  const control = createPreSendFastSemanticController({document:null,getContext:()=>ctx,
    customSender:()=>({content:'=== FAST_SEMANTIC ===\n折算天气: '+decision+'\n=== END ==='})});
  t.after(()=>control.destroy());
  const settings=engine.normalizeSettings({preSendSemanticMode:'light',preSendSemanticTrigger:'always',
    subApiBindings:{fuzzyTimePlace:'st_profile:sem'}});
  for (const [weather,expected] of [['无','clear'],['小雨','light_rain']]) {
    decision=weather;
    const chat=[assistant('开场'),player('出门'),card('2024年6月1日 07:00'),player('她问：“6月1日会刮台风吗？6月2日会下暴雨吗？”')];
    const result=await control.runPreSend({chat,settings,engine,userMessageConfirmed:true});
    const entries=engine.collectChannelEntries(result.augmentedChat,'TN',5,'normal',settings);
    const plan=engine.plannedStoryTime(entries);
    assert.equal(plan.anchor.state.weather.type,expected);
    assert.deepEqual(plan.nodes.map(node=>node.state.weather?.type ?? null),[expected,null]);
  }
});
