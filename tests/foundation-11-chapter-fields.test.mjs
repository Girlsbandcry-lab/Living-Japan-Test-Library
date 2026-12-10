import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createBaselineEngine } from '../src/baseline.js';
import { createPreSendFastSemanticController } from '../src/cast-sub-api-runtime.js';
import { semanticAnchorPeople, semanticCue, semanticFloorContext } from '../src/pre-send-semantic.js';

const data = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url), 'utf8'));
const engine = createBaselineEngine(data);
const layers = ['EX', 'IN', 'TN', 'EV'];
const block = body => '<time_loc>\n' + body + '\n</time_loc>';
const collect = (mes, layer, settings, role = 'assistant') =>
  engine.collectChannelEntries([{role, mes}], layer, 3, 'normal', settings);

test('章节栏四通道都跳过回次、标题和题记；真地点、日期和天气的原文位置保持准确', () => {
  const chapter = 'No：10\r\nTitle：北海道初雪\r\nEpigraph：像鸭川的夏蝉与七夕的暴雨。';
  const facts = 'Time：2021-11-20 17:00\r\nLocation：神奈川县·川崎市\r\nWeather：晴天';
  const source = chapter + '\r\n' + facts;
  for (const role of ['assistant', 'user']) {
    for (const layer of layers) {
      const [entry] = collect(block(source) + '北海道暴雨', layer, undefined, role);
      assert.equal(entry.text, chapter.replace(/[^\r\n]/gu, ' ') + '\r\n' + facts);
      assert.equal(entry.text.indexOf('川崎市'), source.indexOf('川崎市'));
      assert.equal(entry.locationBoundary, '神奈川县·川崎市');
    }
  }
  const state = engine.resolveTimeState(collect(block(source), 'TN'));
  assert.deepEqual([state.date.year, state.date.month, state.date.day, state.clockEndpoint.minutes, state.weather.type],
    [2021, 11, 20, 1020, 'clear']);
});

test('简繁题记、紧凑字段和带引语的题词均隔离，栏外散文与独立标题标签沿用原来的读法', () => {
  for (const label of ['回次', '标题', '標題', '题记', '題記', '题词', '題詞', '序言', 'ePiGrApH']) {
    const source = 'Location：川崎｜**' + label + '**：“鸭川，Weather: 暴雨”——北海道初雪｜Weather: 晴天';
    const mes = block(source);
    for (const layer of layers) {
      const [entry] = collect(mes, layer);
      assert.doesNotMatch(entry.text, /北海道|鸭川|暴雨/u);
      assert.equal(entry.locationBoundary, '川崎');
      assert.equal(entry.text.indexOf('晴天'), source.indexOf('晴天'));
      const [visible] = collect('题记：栏外散文' + mes, layer, {channelTags:{[layer]:{priority:[]}}});
      assert.equal(visible.text.length, ('题记：栏外散文' + mes).length);
      assert.match(visible.text, /栏外散文/u);
      assert.doesNotMatch(visible.text, /鸭川/u);
    }
  }
  const [standalone] = collect('<title>Title: 川崎</title>', 'EV');
  assert.equal(standalone.text, 'Title: 川崎');
});

test('发信前读取近期可见正文，题词不会制造天气、日期或寻人信号', () => {
  const chapter = block('No：06\nTitle：台风\nEpigraph：黄金周要去京都找她。');
  const actual = block('题词：暴雪像往事。\nLocation：川崎\nWeather：晴天');
  const floors = semanticFloorContext({settings:{}, freeCalendar:true, userIdx:2, chat:[
    {is_user:false, mes:chapter}, {is_user:false, mes:actual + '桌边有人等候。'},
  ]});
  assert.equal(floors.stageTime, '');
  assert.doesNotMatch(floors.texts.join(''), /题词|台风|京都|暴雪/u);
  assert.match(floors.texts[0], /桌边有人等候/u);
  assert.equal(semanticCue(chapter, {checkPeople:true}), false);
  assert.deepEqual(semanticAnchorPeople(chapter,{anchoredCharacters:[{name:'京都'}]}), []);
  assert.equal(semanticCue(actual), true);
});

test('独占一行的题记写了 Weather、Location 或内嵌标签，四通道和副接口仍只读下一行的真字段', () => {
  const literary = 'Epigraph：她写下，Weather：暴雨，Location：北海道；<title>七夕夜里的台风</title>｜Weather：初雪。';
  const facts = 'Time：2021-11-20 17:00\nLocation：川崎';
  for (const mes of [block(literary + '\n' + facts), block('Epigraph：她写下，Weather：暴雨，Location：北海道。')]) {
    for (const layer of layers) {
      const [entry] = collect(mes, layer);
      assert.doesNotMatch(entry.text, /Weather|北海道|暴雨|七夕|台风|初雪/u);
      assert.equal(entry.locationBoundary, mes.includes(facts) ? '川崎' : null);
      assert.equal(engine.resolveTimeState([entry]).weather, null);
    }
    const floors = semanticFloorContext({settings:{}, freeCalendar:true, userIdx:1, chat:[{is_user:false, mes}]});
    assert.doesNotMatch(floors.texts.join('') + floors.stageTime, /北海道|暴雨|七夕|台风|初雪/u);
    assert.equal(floors.stageTime, mes.includes(facts) ? '2021-11-20 17:00' : '');
  }
});

test('玩家输入与剧情推进粘有题记时，实际发送的语义请求与地点查询都只用实况，聊天原件仍完整', async t => {
  const original = block('Title：北海道的暴雨\nTime：17:00\nLocation：川崎') + ' 我们停在窗边。';
  const progression = block('Epigraph：鸭川的夏蝉。\nWeather：晴天') + ' 她看了一眼钟。';
  const chat = [{is_user:false, mes:'请选择开场'}, {is_user:true,mes:'开始'},
    {is_user:false,mes:block('Time：16:00')+'她走进车站。'}, {is_user:true, mes:original}];
  const queries = [], packets = [];
  const control = createPreSendFastSemanticController({
    document:null,
    getContext:() => ({chatId:'chapter', chat, ConnectionManagerRequestService:{getSupportedProfiles:() => [{id:'sem'}]}}),
    getCatalog:() => ({activationCandidates:async texts => { queries.push(...texts); return []; }}),
    customSender:({messages}) => {
      packets.push(messages.map(m => m.content).join('\n'));
      return {content:'=== FAST_SEMANTIC ===\n折算时间: 17:00\n=== END ==='};
    },
  });
  t.after(() => control.destroy());
  const result = await control.runPreSend({chat, userMessageConfirmed:true, originalInput:original, progressionInput:progression,
    settings:{preSendSemanticMode:'global', subApiBindings:{fuzzyTimePlace:'st_profile:sem'}}});
  assert.equal(result.status, 'applied');
  assert.equal(packets.length, 1);
  for (const text of [packets[0], queries.join('\n')]) {
    assert.doesNotMatch(text, /北海道|鸭川|夏蝉/u);
    for (const fact of ['17:00', '川崎', '晴天', '我们停在窗边', '她看了一眼钟']) assert.ok(text.includes(fact), fact);
  }
  assert.equal(chat.at(-1).mes, original);
});
