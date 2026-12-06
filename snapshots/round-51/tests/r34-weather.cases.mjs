import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createBaselineEngine } from '../src/baseline.js';
import { evaluateConditionWindow } from '../src/material-conditions.js';
import { resolveAmbientVisualState } from '../src/shima-enaga-svg.js';

const runtime = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url), 'utf8'));
const engine = createBaselineEngine(runtime);
const ordinary = '<time_loc>Time: 4月5日 18:00\n「暴雪纷飞的旧梦」\nWeather：初春夜晚微凉</time_loc>';
const oldRain = '<time_loc>Time: 4月5日 08:00\nWeather：大雨</time_loc>';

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
  check({ history: [oldRain, '天气：小雨\nWeather：微凉'], type: null, visual: 'none', source: 'assistant_history' });
  check({ history: [oldRain, '天气：微凉'], type: null, visual: 'none', source: 'assistant_history' });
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
  check({ history: [oldRain, 'Weather: 微凉\n4月5日 大雨 → 4月6日 小雨'], type: 'light_rain', visual: 'rain', source: 'assistant_history' });
  check({ history: [oldRain, 'Weather: 阴\n题词「暴雪纷飞的旧梦」'], type: 'cloudy', visual: 'cloudy', source: 'assistant_history' });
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
