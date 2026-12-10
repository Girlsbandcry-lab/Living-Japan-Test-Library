import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createBaselineEngine} from '../src/baseline.js';

const data = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url)));
const engine = createBaselineEngine(data);
const ai = mes => ({role:'assistant',mes});
const player = mes => ({role:'user',mes});
const card = body => '<time_loc>'+body+'</time_loc>';
const layers = ['TN','EX','IN','EV'];
const collect = (chat,layer,settings={},depth=4) => engine.collectChannelEntries(chat,layer,depth,'normal',settings);

test('同一回看窗口里，漏打标签的新楼和无标签旧楼都让位于最近的有效标签', () => {
  const chat = [ai(card('Time：2026-07-15 12:00\nLocation：街角咖啡厅')), ai('主题公园办了旧夏祭。'),
    ai('正文有旧物。'+card('Time：14:32')), ai('新楼漏标，提到开会和公园。'), player('玩家当前输入')];
  for (const layer of layers) {
    const rows = collect(chat,layer);
    assert.deepEqual(rows.map(r=>r.messageIndex),layer==='TN'?[4,2,0]:[4,2]);
    assert.equal(rows[0].source,'current_user');
    assert.deepEqual(rows.slice(1).map(r=>r.historyIndex),layer==='TN'?[2,4]:[2]);
    assert.ok(rows.slice(1).every(r=>r.hasPriorityTags));
  }
  const state = engine.runEngine(chat,{},{}).diagnostics.restoredStoryState;
  assert.deepEqual([state.date.year,state.date.month,state.date.day,state.clockEndpoint.hour,state.clockEndpoint.minute],
    [2026,7,15,14,32]);
  assert.deepEqual(collect(chat,'IN',{},1).map(r=>r.messageIndex),[4,3]);
  assert.deepEqual(collect(chat,'IN',{},0).map(r=>r.messageIndex),[4]);
});

test('回看内全无有效标签时读可见正文，空卡、只剩题记或排除块、注释里的卡都不挡回退', () => {
  for (const invalid of [card(''),card('Time：\nLocation： '),card('<think>秘密的花火大会</think>'),
    card('Epigraph：京都的旧故事'), '<time_format>Epigraph：京都的旧故事</time_format>',
    card('&nbsp; &#160; &#xA0;'), card('Time：&nbsp;<br>Location：&#160;'),
    '<!--'+card('Location：京都')+'-->']) {
    const chat = [ai('街角咖啡厅。'), ai(invalid+'这楼只有对白。')];
    for (const layer of layers) {
      const rows = collect(chat,layer);
      assert.deepEqual(rows.map(r=>r.messageIndex),[1,0]);
      assert.ok(rows.every(r=>!r.hasPriorityTags));
      assert.ok(rows[0].text.includes('这楼只有对白'));
      assert.equal(rows[0].locationBoundary,null,'空地点行不能让本通道停止回看');
      assert.doesNotMatch(rows[0].text,/京都|秘密/u);
    }
  }
});

test('各通道按自己的标签查找，可读旧的自定义纯文字标签和新版无字段名时间栏', () => {
  const chat = [ai('<festival>旧庙会</festival>'), ai(card('2026年7月15日 下午两点')), ai('新楼漏标')];
  const settings = {channelTags:{EV:{priority:['festival']},IN:{priority:[]}}};
  assert.deepEqual(collect(chat,'EX',settings).map(r=>r.messageIndex),[1]);
  assert.deepEqual(collect(chat,'EV',settings).map(r=>r.messageIndex),[0]);
  assert.deepEqual(collect(chat,'IN',settings).map(r=>r.messageIndex),[2,1,0]);
});

test('最近有效栏和回看深度真正停止读取，重生成、隐藏楼及托管卡照常保留索引', () => {
  const outside = {role:'assistant', get mes() { throw new Error('读取了窗口之外的旧楼'); }};
  const newest = ai(card('Time：14:32'));
  for (const layer of ['IN','EX','EV']) {
    assert.deepEqual(collect([outside,newest],layer).map(r=>r.messageIndex),[1]);
  }
  const chat = [outside,ai('无标签。'),{role:'tool',content:'工具'},{...newest,hidden:true},newest,player('玩家输入')];
  assert.deepEqual(collect(chat,'TN',{},2).map(r=>r.messageIndex),[5,4]);
  chat.push(ai('忽略重生成时被替换的 AI 楼。'));
  for (const type of ['regenerate','swipe']) {
    assert.deepEqual(engine.collectChannelEntries(chat,'IN',2,type,{}).map(r=>r.messageIndex),[5,4]);
    assert.deepEqual(engine.collectChannelEntries([newest],'TN',3,type,{}).map(r=>r.messageIndex),[0]);
  }
  const managed = {...newest,ljManagedSceneCard:true};
  assert.deepEqual(collect([outside,managed,player('玩家输入')],'TN',{},0).map(r=>r.messageIndex),[2,1]);
});

test('只有当前卡明确写了地点，才另取上一张有效卡的地点行协助分辨同名地址', () => {
  const old = ai(card('Location：港区\nNext Location：川崎市\nWeather：旧雨。'));
  const untagged = ai('旧主题公园。');
  const place = ai(card('Location：同名车站'));
  for (const layer of ['EX','IN']) {
    const [latest] = collect([old,untagged,place],layer);
    assert.equal(latest.messageIndex,2);
    assert.doesNotMatch(latest.text,/川崎市|公园|旧雨/u);
    assert.deepEqual(latest.previousTaggedLocation,{text:'川崎市',source:'assistant_history',historyIndex:3,messageIndex:0});
    assert.equal(collect([old,untagged,place],layer,{},2)[0].previousTaggedLocation,undefined);
    const noPlace = ai(card('Time：09:30'));
    assert.equal(collect([old,noPlace,place],layer)[0].previousTaggedLocation,undefined);
    assert.equal(collect([old,noPlace],layer)[0].previousTaggedLocation,undefined);
  }
});
