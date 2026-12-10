import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {timeLocTemplates, normalizeTimeLocMode, originalTimeMode, isInjectedTimeRule} from '../src/companion-time-loc.js';
import {isMainStoryTimeRule, isTimeRuleOwner} from '../src/sub-api-worldbook-sources.js';

const originalBook = JSON.parse(await readFile(new URL('../data/【Living Japan】世界书_自带时间地点栏和展开宏位置.json', import.meta.url), 'utf8'));
const pool = text => text.match(/\{\{random::([^}]+)\}\}/u)?.[1].split('::');

test('四套规范保留时地字段、天气观察与转场次序，题记只占开头三行', () => {
  assert.deepEqual(Object.keys(timeLocTemplates), ['modern_minimal', 'modern_epigraph', 'stage_minimal', 'stage_epigraph']);
  for (const [mode, {content, calendar}] of Object.entries(timeLocTemplates)) {
    const fields = content.match(/\n<time_loc>\n([^<]+)\n<\/time_loc>/u)[1].split('\n').map(line => line.split('：')[0]);
    const epigraph = mode.endsWith('_epigraph');
    assert.deepEqual(fields, [...(epigraph ? ['No','Title','Epigraph'] : []), 'Time','Location','Weather','Activity']);
    assert.match(content, /Activity.*三[至到五～—]+.{0,4}字/u);
    assert.match(content, /日常闲聊.*省略/u);
    assert.match(content, /Location 下增写 Next Location/u);
    assert.match(content, /封闭室内.*只写已知气象主词/u);
    assert.match(content, /气温与日照天色照实写/u);
    assert.match(content, /不猜摄氏度数.*黄昏/u);
    assert.doesNotMatch(content, /体感冷暖|下北泽|千叶|2017|都道县府/u);
    if (calendar === 'modern') {
      assert.match(content, /都道府县·市区町村/u);
      assert.match(content, /完整字尾/u);
      assert.match(content, /跨过午夜/u);
    } else {
      assert.doesNotMatch(content, /日本|公历|都道府县|市区町村|星期|24 小时制/u);
      assert.match(content, /沿用故事自己的纪年和计时/u);
    }
    assert.equal(Boolean(pool(content)), epigraph);
  }
});

test('现代题记逐人沿用封存 B 的混合池，架空题记只选匿名观察者', () => {
  const original = pool(originalBook.entries[2].content);
  assert.deepEqual(pool(timeLocTemplates.modern_epigraph.content), original);
  const stage = pool(timeLocTemplates.stage_epigraph.content);
  assert.ok(stage.includes('守夜抄书人') && stage.includes('远航的领航员'));
  assert.ok(stage.every(voice => !original.includes(voice)));
  assert.doesNotMatch(timeLocTemplates.stage_epigraph.content, /日本|NHK|昭和|神道教/u);
});

test('四型按精确正文认领，作者修改、独立复制、封存原件各自保留', () => {
  for (const [mode, {title,content}] of Object.entries(timeLocTemplates)) {
    const entry = {comment:title, content};
    assert.equal(normalizeTimeLocMode(mode),mode);
    assert.equal(originalTimeMode(entry),mode);
    assert.equal(isInjectedTimeRule(entry),true);
    assert.equal(isTimeRuleOwner(mode),true);
    assert.equal(isMainStoryTimeRule(entry),true);
    assert.equal(originalTimeMode({...entry,comment:'玩家改过标题',livingJapanOwned:mode}),mode);
    assert.equal(isInjectedTimeRule({...entry,content:content+'。',livingJapanOwned:mode}),false);
    assert.equal(isInjectedTimeRule({...entry,comment:'玩家自己抄用的格式'}),false);
  }
  assert.equal(normalizeTimeLocMode('modern'),'modern_minimal');
  assert.equal(normalizeTimeLocMode('stage'),'stage_minimal');
  assert.equal(normalizeTimeLocMode('off'),'off');
  assert.equal(normalizeTimeLocMode('toString'),'');
  for (const [uid, mode] of [[0,'modern_minimal'],[2,'modern_epigraph']]) {
    const row = originalBook.entries[uid];
    assert.equal(originalTimeMode(row),mode);
    assert.equal(isInjectedTimeRule(row),false);
    assert.equal(originalTimeMode({...row,content:'改'+row.content.slice(1)}),'');
  }
  for (const uid of [3,4]) assert.equal(originalTimeMode(originalBook.entries[uid]),'');
});
