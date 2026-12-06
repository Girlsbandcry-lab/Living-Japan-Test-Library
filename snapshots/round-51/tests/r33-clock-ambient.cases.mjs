import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {createFloatingAmbient} from '../src/floating-ambient.js';
import {resolveDaypartFromState, resolveSeasonFromState} from '../src/shima-enaga-svg.js';

const engine = createBaselineEngine(JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url), 'utf8')));
const row = (mes, is_user = true) => ({mes, is_user});
function bird(...chat) {
  let visual;
  const doc = {addEventListener(){},removeEventListener(){},getElementById(){return null;}};
  const ambient = createFloatingAmbient({doc, getChat:()=>chat, getEngine:()=>engine, entry:{setAmbientState(v){visual=v;}}});
  ambient.settingsChanged({historyDepth:3});
  ambient.destroy();
  return visual;
}

test('中英日钟点和日本深夜车次使用同一时钟', () => {
  const cases = [
    ['AM 12:15',15], ['12:15 AM',15], ['12:15 a.m.',15], ['PM 12:15',735], ['12:15 PM',735],
    ['a.m. 7:30',450], ['7:30 a.m.',450], ['p.m. 4:15',975], ['4:15 p.m.',975],
    ['PM 6',1080], ['6 a.m.',360], ['午前4時半',270], ['午後4時半',990], ['午後十二時',720],
    ['下午兩點三刻',885], ['上午8点一刻',495], ['八時三刻頃',525], ['四時半ごろ',270],
    ['19時5分過ぎ',1145], ['18點15分前後',1095], ['14时半左右',870], ['一早就出门',360],
    ['24:00',0], ['24時',0], ['25:30',90], ['27時45分',225], ['29時59分',359], ['29:59',359],
  ];
  for (const [text, minutes] of cases) assert.equal(engine.parseTimeRangeState(text)?.endPoint.minutes,minutes,text);
  for (const text of ['30:00','30時','2:87','21時87分','用一刻钟写完','范例 sample'])
    assert.equal(engine.parseTimeRangeState(text),null,text);
  assert.equal(bird(row('午前1時半')).daypart,'night');
  assert.equal(bird(row('一早就出门')).daypart,'dawn');

  const plan = engine.plannedStoryTime([{source:'current_user',text:'4月2日午後4時半出发。4月3日25時15分归来。'}]);
  assert.deepEqual(plan.nodes.map(n=>n.state.clockEndpoint.minutes),[990,75]);
});

test('餐次不提供钟点或天色，真实的时间说明仍可生效', () => {
  for (const food of ['早饭','早餐','朝食','モーニング','午饭','午餐','ランチ','下午茶','晚饭','晚餐','夕食','ディナー','夜宵']) {
    assert.equal(engine.parseTimeRangeState('去吃'+food),null,food);
    assert.equal(bird(row('去吃'+food)).daypart,'none',food);
  }
  assert.equal(engine.parseTimeState('下午茶改在 4:15 PM').minutes,975);
});

test('跨日钟点区间保留右端原文与位置，日期里的短横不会被当成区间符', () => {
  for (const join of ['->','→','—>','～','~','至','到']) {
    for (const bar of ['|','｜']) {
      const input='2017-04-08 '+bar+' 土 23:40 '+join+' 2017-04-09 '+bar+' 日 00:25';
      const range=engine.parseTimeRangeState(input);
      assert.equal(range.kind,'range',input);
      assert.equal(range.start.minutes,1420,input);
      assert.equal(range.endPoint.minutes,25,input);
      assert.equal(range.endpointRaw,'00:25',input);
      assert.equal(range.endPointIndex,input.indexOf('00:25'),input);
    }
  }
  const range=engine.parseTimeRangeState('傍晚17:00 -> 2017-04-09 ｜ 日 00:25');
  assert.equal(resolveDaypartFromState({timeRange:range,clockEndpoint:range.endPoint}),'night');
  assert.equal(engine.parseTimeRangeState('下午三点一刻～四点半').endPoint.minutes,990);
});

test('春日地名、称呼和菜名只掩去所在词，有明确季节或月份时仍显示', () => {
  const season = text => resolveSeasonFromState(null,[{text}]);
  for (const name of ['春日站','春日駅','春日部','春日町','春日通','春日大社','春日神社',
    '春日先生','春日女士','春日小姐','春日同学','春日同學','春日君','春日さん','春日野',
    '秋刀鱼','秋刀魚','冬瓜','春卷','春捲','月见乌冬','月见荞麦','月见拉面','月见汉堡','月见丼'])
    assert.equal(season(name),'none',name);
  assert.equal(season('寒冬在春日站等春日同学'),'winter');
  assert.equal(season('春日在公园散步'),'spring');
  assert.equal(resolveSeasonFromState({date:{month:6}},[{text:'春日站'}]),'summer');
});

test('山雀跟随当前楼层的天色，跨日清空旧天气与旧时段', () => {
  assert.deepEqual(bird(row('4月3日 黄昏大雨。',false),row('4月4日到了。')),
    {season:'spring',daypart:'none',weather:'none'});
  assert.equal(bird(row('4月3日 黄昏。',false),row('4月3日还在那儿。')).daypart,'dusk');
  assert.equal(bird(row('4月3日23:40 -> 4月4日00:25')).daypart,'night');
});
