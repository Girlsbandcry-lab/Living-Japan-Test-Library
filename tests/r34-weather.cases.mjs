import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createBaselineEngine } from '../src/baseline.js';
import { evaluateConditionWindow } from '../src/material-conditions.js';
import { resolveAmbientVisualState } from '../src/shima-enaga-svg.js';
import { mountDiagnostics } from '../ui/diagnostics.js';

const runtime = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url), 'utf8'));
const engine = createBaselineEngine(runtime);
const ordinary = '<time_loc>Time: 4月5日 18:00\n「暴雪纷飞的旧梦」\nWeather：初春夜晚微凉</time_loc>';
const oldRain = '<time_loc>Time: 4月5日 08:00\nWeather：大雨</time_loc>';
const oldRainProse = 'Time: 4月5日 08:00\nWeather：大雨';

function check({ history = [oldRain, ordinary], user = '我们去买杯热饮吧', skip = false, type, visual, source }) {
  const chat = [...history.map(mes => ({ is_user: false, mes })), { is_user: true, mes: user }];
  const settings = engine.normalizeSettings({ historyDepth: 5, skipUserLocationInput: skip });
  const entries = engine.collectChannelEntries(chat, 'TN', 5, 'preview', settings);
  assert.equal(entries[0].source, skip ? 'assistant_history' : 'current_user');
  const { state, sources } = engine.resolveTimeStateDetailed(entries);
  assert.equal(state.weather?.type ?? null, type, JSON.stringify(chat));
  assert.equal(sources.weather?.source, source);
  const { diagnostics } = engine.runEngine(chat, settings, { requestType: 'preview' });
  assert.deepEqual(diagnostics.restoredStoryState.weather, state.weather);
  assert.equal(resolveAmbientVisualState(engine, chat, settings).weather, visual);
  return state;
}

test('AI 显式天气封顶，玩家的天气仍可覆盖，跳过玩家时不偷读旧雨或题词', () => {
  check({ type: null, visual: 'none', source: 'assistant_history' });
  check({ history: [oldRainProse, '天气：小雨\nWeather：微凉'], type: null, visual: 'none', source: 'assistant_history' });
  check({ history: [oldRainProse, '天气：微凉'], type: null, visual: 'none', source: 'assistant_history' });
  check({ history: [oldRain, '天气：微凉'], type: 'heavy_rain', visual: 'rain', source: 'assistant_history' });
  check({ user: '突然下起了暴雨', type: 'rainstorm', visual: 'rain', source: 'current_user' });
  check({ user: '突然下起了暴雨', skip: true, type: null, visual: 'none', source: 'assistant_history' });
  check({ user: 'Weather: 微凉\n转眼下起小雨', type: 'light_rain', visual: 'rain', source: 'current_user' });
});

test('空白或省略天气字段仍从同日补天气，跨日之前的声明不封住新场景', () => {
  for (const last of ['<time_loc>Time: 4月5日 10:00\nWeather:   </time_loc>', '<UpdateVariable>Time: 4月5日 10:00</UpdateVariable>', '我们一起出了车站。']) {
    check({ history: [oldRain, last], type: 'heavy_rain', visual: 'rain', source: 'assistant_history' });
  }
  check({ history: [oldRain, '<time_loc>Time: 4月5日 10:00 小雨</time_loc>'], type: 'light_rain', visual: 'rain', source: 'assistant_history' });
  check({ history: [oldRain, '<time_loc>Time: 4月5日 10:00 暴雪\nWeather: 微凉</time_loc>'], type: null, visual: 'none', source: 'assistant_history' });
  check({ history: [oldRainProse, 'Weather: 微凉\n4月5日 大雨 → 4月6日 小雨'], type: 'light_rain', visual: 'rain', source: 'assistant_history' });
  check({ history: [oldRainProse, 'Weather: 阴\n题词「暴雪纷飞的旧梦」'], type: 'cloudy', visual: 'cloudy', source: 'assistant_history' });
});

test('暴雨命中现有大雨资料条件与显式天气包，仍可与小雨和一般大雨区分', () => {
  const storm = check({ user: '突然下起了暴雨', type: 'rainstorm', visual: 'rain', source: 'current_user' });
  const heavy = check({ user: '刚出站突然下起了大雨', type: 'heavy_rain', visual: 'rain', source: 'current_user' });
  for (const [state, condition, expected] of [[storm, 'heavy_rain', true], [storm, 'rainstorm', true], [storm, 'light_rain', false], [heavy, 'rainstorm', false]]) {
    assert.equal(evaluateConditionWindow({ weatherTypes: [condition] }, state).matched, expected);
    const activation = { kind: 'explicit_weather', weatherTypes: [condition] };
    assert.equal(engine.evaluateConditionRule({ activation }, state, []).matched, expected);
  }
});

test('天气栏识别日常主词、阴晴转换与微风修饰，正文维持原有词界', () => {
  for (const [value, expected] of [
    ['晴，微风','clear'], ['晴好','clear'], ['多雲','cloudy'], ['晴转阴','cloudy'], ['陰轉晴','clear'],
    ['晴间多云','cloudy'], ['多云转晴','clear'], ['雨停','not_raining'], ['雨過後微風','not_raining'],
    ['初夏傍晚天光微暗，室外微风温和','breeze'], ['初春傍晚微凉，阴转小雨','light_rain'],
    ['初秋深夜台风过境，狂风暴雨闷热','typhoon'], ['暴雨伴微风','rainstorm'],
  ]) {
    const chat = [{role:'assistant', content:`<time_loc>Time: 4月5日\nWeather：${value}</time_loc>她的心里下着暴雨。`}];
    const {state} = engine.resolveTimeStateDetailed(engine.collectChannelEntries(chat,'TN',4,'preview'));
    assert.equal(state.weather?.type,expected,value);
  }
  for (const text of ['她的名字是微風。','校刊题为《晴好》。']) assert.equal(engine.parseWeatherState(text),null,text);
});

test('降雪口语只作天气栏主词，否定、花色和正文比喻不报雪', () => {
  const weather = value => {
    const content = `<time_loc>Time：2月3日 16:00\nWeather：${value}</time_loc>`;
    const entries = engine.collectChannelEntries([{role:'assistant', content}], 'TN', 4, 'preview');
    return engine.resolveTimeStateDetailed(entries).state.weather?.type ?? null;
  };
  for (const word of ['下雪','飘雪','飄雪','落雪']) {
    assert.equal(weather(word), 'snow', word);
    assert.equal(weather(word + '，杉枝泛白。'), 'snow', word);
    assert.equal(weather('没有' + word), null, word);
    assert.equal(engine.parseWeatherState('她心里像在' + word + '。'), null, word);
  }
  for (const phrase of ['没下雪','没有下雪','不下雪']) assert.equal(weather(phrase), null, phrase);
  assert.equal(weather('晴，树下雪白的绣球开了。'), 'clear');
  assert.equal(weather('零星飘雪'), 'light_snow');
  assert.equal(weather('小雪'), 'light_snow');
  assert.equal(weather('下雪转晴'), 'clear');
});

test('同日场景天气栏优先于其他标签和散文，空栏及省略栏不取本层正文比喻', () => {
  const earlier = '<time_loc>Time: 4月5日 08:00\nWeather: 晴好</time_loc>';
  const resolve = (history,priority) => {
    const chat = history.map(content => ({role:'assistant', content}));
    const entries = engine.collectChannelEntries(chat,'TN',5,'preview',{channelTags:{TN:{priority}}});
    return engine.resolveTimeStateDetailed(entries).state.weather?.type ?? null;
  };
  for (const priority of [[], ['time_loc','title']]) {
    const outside = '<title>Weather: 暴雨</title>她的目光仿佛暴雨。';
    assert.equal(resolve(['<time_loc>Time: 4月5日\nWeather: 多云</time_loc>'+outside],priority),'cloudy');
    for (const field of ['', '\nWeather:  ']) {
      const scene = '<time_loc>Time: 4月5日 12:00\nLocation: 川崎'+field+'</time_loc>'+outside;
      assert.equal(resolve([scene],priority),null);
      assert.equal(resolve([earlier,scene],priority),'clear');
      assert.equal(resolve([earlier,scene.replace('4月5日','4月6日')],priority),null);
    }
  }
  assert.equal(resolve([earlier,'她的心里下着暴雨。'],[]),'clear');
  assert.equal(resolve(['窗外下起了暴雨。'],[]),'rainstorm');
});

test('诊断天气卡分清实际带出的天气词条、普通声明和未读取，关闭特殊词条仍显示已读天气', t => {
  const categoryId = 'tn.weather.heavy-rain';
  const fragment = {id:'rain-note',title:'强降雨测试',categoryId,regionId:'@any',conditions:{weatherTypes:['heavy_rain']},body:'雨珠打在窗上。'};
  const local = createBaselineEngine(runtime,{materialLibrary:{fragments:{[fragment.id]:fragment},
    categories:{[categoryId]:{...engine.data.materialLibrary.categories[categoryId],activationKeywords:['测试车站']}}}});
  const nodes = new Map();
  const doc = {querySelector:()=>null,querySelectorAll:()=>[],getElementById(id) {
    if (!nodes.has(id)) nodes.set(id,{innerHTML:'',classList:{toggle(){}},querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){}});
    return nodes.get(id);
  }};
  const previous = globalThis.document;
  globalThis.document = doc;
  t.after(()=>{globalThis.document=previous;});
  let record;
  const panel = mountDiagnostics({layout:'desktop',esc:String,state:{},engine:local,bridge:{
    catalog:{},store:{read:()=>({})},session:{runtime:{readDiagnosticRecord:()=>record}},
  }},{renderInitially:false});
  for (const [value,enabled,triggered,label,notice] of [
    ['暴雨',true,true,'暴雨','已触发特殊天气词条'], ['暴雨',false,false,'暴雨','未触发特殊天气词条'],
    ['晴朗',true,false,'晴朗','未触发特殊天气词条'], ['微凉',true,false,'已读到天气栏','未触发特殊天气词条'],
    ['',true,false,'未读到天气字段',''],
  ]) {
    const chat = [{role:'assistant',content:`<time_loc>Location: 测试车站\nWeather: ${value}</time_loc>`}];
    const id = 'LJ_FRAGMENT_rain-note';
    const result = local.runEngine(chat,{packages:{[id]:enabled}},{requestType:'preview'});
    assert.equal(result.packageIds.includes(id),triggered);
    assert.equal(result.diagnostics.specialWeatherTriggered,triggered);
    record = {status:'preview',...result};
    panel.openChatPreview();
    const card = doc.getElementById('check11Content').innerHTML.match(/class="lj-diag-tile is-weather[^]*?<\/dd>/u)?.[0];
    assert.ok(card?.includes(label),card);
    if (notice) assert.ok(card.includes(notice),card);
    else assert.ok(!card.includes('特殊天气'),card);
  }
});
