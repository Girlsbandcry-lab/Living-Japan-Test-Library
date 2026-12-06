import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {createBoardRuntime} from '../src/board-runtime.js';
import {createFloatingAmbient} from '../src/floating-ambient.js';
import {buildShimaEnagaSvg, resolveAmbientVisualState} from '../src/shima-enaga-svg.js';

const runtime = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url), 'utf8'));
const japan = createBaselineEngine(runtime);
const none = {season:'none', daypart:'none', weather:'none'};
const chatRow = (text, user = true) => ({mes:text,is_user:user});

function workspace(engine = japan, initial = {}) {
  const input = {id:'send_textarea', isConnected:true, readOnly:false, value:''};
  const preview = {...input, id:'preview-input'};
  const listeners = new Map();
  const doc = {
    addEventListener:(type, fn) => listeners.set(type, fn), removeEventListener:(type) => listeners.delete(type),
    getElementById:id => [input, preview].find(node => node.id === id),
  };
  const states = [], calls = {reads:0, parses:0, messages:0};
  let chat = [];
  const instrumented = Object.create(engine);
  instrumented.collectChannelEntries = (...args) => { calls.parses++; return engine.collectChannelEntries(...args); };
  instrumented.normalizeMessage = row => { calls.messages++; return engine.normalizeMessage(row); };
  const ambient = createFloatingAmbient({doc, getChat:() => { calls.reads++; return chat; },
    getEngine:() => instrumented, entry:{setAmbientState:state => states.push(state)}});
  ambient.settingsChanged(initial);
  return {ambient, states, calls, input, preview, listeners, inputEvent:target => listeners.get('input')?.({target}),
    chat(rows) { chat = rows; ambient.sessionChanged('chat-changed'); return states.at(-1); },
    text(value) { return this.chat([chatRow(value)]); }};
}

test('真实时令引擎的月份、季节词、自然时段、数字时刻与季节昼长', () => {
  const fixture = workspace();
  assert.deepEqual(fixture.states.at(-1), none);
  for (const [month, season] of ['winter','winter','spring','spring','spring','summer','summer','summer','autumn','autumn','autumn','winter'].entries()) {
    assert.equal(fixture.text(`2026年${month + 1}月4日`).season, season);
  }
  for (const [text, season] of Object.entries({初春:'spring',梅雨:'summer',深秋:'autumn',寒冬:'winter'})) {
    assert.equal(fixture.text(text).season, season, text);
  }
  for (const [part, words] of Object.entries({dawn:['清晨','拂晓'], day:['白昼','上午','正午','午后'],
    dusk:['傍晚','黄昏','夕阳','暮色'], night:['夜晚','入夜','深夜','凌晨']})) {
    for (const word of words) assert.equal(fixture.text(word).daypart, part, word);
  }
  assert.equal(fixture.text('6月4日 17:30').daypart,'dusk');
  assert.equal(fixture.text('12月4日 17:30').daypart,'night');
  assert.equal(fixture.text('12月4日 10:30，想看夕阳。').daypart,'day');
  assert.equal(fixture.text('今天打算去公园。').daypart,'none');
  assert.equal(fixture.chat([chatRow('21:00',false),chatRow('夕阳')]).daypart,'dusk');
  assert.equal(fixture.chat([chatRow('黄昏',false),chatRow('10:00')]).daypart,'day');
});

test('十五类引擎天气、空值及天气与天色组合实际 SVG', () => {
  const words = {晴天:['clear','clear'],台风过后:['post_typhoon','clear'],阴天:['cloudy','cloudy'],
    小雨:['light_rain','rain'],持续降雨:['steady_rain','rain'],大雨:['heavy_rain','rain'],下雨:['rain','rain'],
    小雪:['light_snow','snow'],大雪:['heavy_snow','snow'],积雪:['snow_cover','snow'],正在下雪:['snow','snow'],
    强风:['strong_wind','wind'],台风逼近:['typhoon_approach','wind'],台风登陆:['typhoon','wind'],雨停了:['not_raining','none']};
  for (const [word, [type, weather]] of Object.entries(words)) {
    assert.equal(japan.parseWeatherState(word)?.type, type, word);
    const state = resolveAmbientVisualState(japan,[chatRow(word)],japan.data.defaultSettings);
    assert.equal(state.weather,weather,word);
  }
  assert.deepEqual(resolveAmbientVisualState(japan,[],{}),none);
  const svg = (daypart, weather) => buildShimaEnagaSvg({enabled:true,daypart,weather});
  const crescent = /M 0.2 -4.55 A 4.60/;
  assert.match(svg('dusk','clear'),crescent);
  assert.match(svg('dusk','clear'),/wx-kinder-sun/);
  assert.match(svg('day','cloudy'),/wx-cloud/);
  assert.doesNotMatch(svg('day','cloudy'),crescent);
  assert.match(svg('night','cloudy'),/wx-cloud/);
  assert.match(svg('night','cloudy'),crescent);
  for (const weather of ['rain','snow','wind']) {
    const night = svg('night',weather);
    assert.match(night,crescent);
    assert.match(night,new RegExp('wx-' + weather + '-'));
  }
});

test('聊天时间段按结束时的天色显示，跨午夜、左端时段词与右端时段词各自归位', () => {
  const fixture = workspace();
  const cases = [
    ['04:30~06:40','dawn'],['09:30～12:10','day'],
    ['17:00~18:30','dusk'],['17:00-18:30','dusk'],['17:00至18:30','dusk'],
    ['18:00~21:00','night'],['23:30~00:30','night'],
    ['上午逛店，傍晚17:00~21:00','night'],['傍晚17:00～深夜23:10','night'],
    ['下午五点出门，到了晚上九点','night'],['比分18→21','none'],
    ['12月4日 17:00~18:30','night'],['6月4日 17:00~18:30','dusk'],
  ];
  for (const [text, expected] of cases) assert.equal(fixture.text(text).daypart, expected, text);
});

test('外部空板块不扫描聊天，加入时令正文后才显示天气', () => {
  const external = createBoardRuntime(runtime,{id:'outside'});
  const empty = workspace(createBaselineEngine(external));
  assert.deepEqual(empty.text('12月4日 深夜 大雪'), none);
  assert.equal(empty.calls.parses,0);
  assert.equal(empty.calls.reads,0);
  const registered = createBaselineEngine(external, {materialLibrary:{
    categories:{sky:{id:'sky',name:'时令',layer:'TN'}},
    fragments:{a:{id:'a',categoryId:'sky',title:'下雪',body:'测试',regionId:'@any'}},
  }});
  assert.equal(workspace(registered).text('大雪').weather,'snow');
});

test('草稿防抖、禁读、精确历史范围、同结果通知和销毁都不多算', async () => {
  const fixture = workspace(japan,{historyDepth:2});
  const {ambient, input, preview, calls} = fixture;
  const rows = Array.from({length:2000},() => chatRow('过去',false));
  rows.push(chatRow('12月4日 晚上九点 小雨',false), chatRow('路上',false));
  const walked = calls.messages;
  assert.deepEqual(fixture.chat(rows),{season:'winter',daypart:'night',weather:'rain'});
  assert.equal(calls.messages-walked,2);
  const before = calls.parses;
  for (const type of ['ready','generation','actual','preview','generation-ended','refreshed']) ambient.sessionChanged(type);
  ambient.settingsChanged({historyDepth:2,masterEnabled:false,peerQuotaScene:'dining'});
  assert.equal(calls.parses,before);
  for (const word of ['春','初春','初春 夕阳 大雪']) {input.value=word;fixture.inputEvent(input);}
  assert.equal(calls.parses,before);
  await delay(220);
  assert.equal(calls.parses,before+1);
  // Numeric dates in history take precedence over season words, as in the supplied resolver.
  assert.deepEqual(fixture.states.at(-1),{season:'winter',daypart:'dusk',weather:'snow'});
  preview.value='6月4日 正午 晴天';fixture.inputEvent(preview);
  await delay(220);
  assert.deepEqual(fixture.states.at(-1),{season:'summer',daypart:'day',weather:'clear'});
  ambient.settingsChanged({historyDepth:1,skipUserLocationInput:true});
  assert.deepEqual(fixture.states.at(-1),none);
  let count=calls.parses;
  fixture.inputEvent(input);await delay(210);assert.equal(calls.parses,count);
  preview.readOnly=true;
  ambient.settingsChanged({historyDepth:1});
  assert.deepEqual(fixture.states.at(-1),none);
  preview.readOnly=false;
  fixture.inputEvent(preview);
  count=calls.parses;
  ambient.destroy();
  await delay(210);
  assert.equal(fixture.listeners.size,0);assert.equal(calls.parses,count);
});

test('只读取所在通道允许的文字，忽略规划未来日期和路程用时', () => {
  const fixture=workspace(japan,{channelTags:{TN:{priority:['scene'],excluded:['secret']}},historyDepth:2});
  const old=chatRow('5月4日 10:30 晴天',false);
  assert.deepEqual(fixture.chat([old, chatRow('<secret>寒冬 夕阳 大雪</secret>')]), {season:'spring',daypart:'day',weather:'clear'});
  assert.deepEqual(fixture.chat([chatRow('12月4日 大雪 <scene>黄昏</scene>',false)]),{season:'none',daypart:'dusk',weather:'none'});
  assert.deepEqual(fixture.chat([chatRow('<!--traffic info： 从 A 出发，至 B（目的地），所需时间约7分钟 -->')]),none);
  const plan = [chatRow('5月4日 09:00 阴天',false),chatRow('计划6月5日夜晚大雪去甲地，7月6日大雨去乙地。')];
  assert.deepEqual(fixture.chat(plan),{season:'spring',daypart:'day',weather:'cloudy'});
});
