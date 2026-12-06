import test from 'node:test';
import assert from 'node:assert/strict';
import {createPagedPlaceOrder} from '../src/paged-place-order.js';

const byValue = (a, b) => a.value - b.value;

test('逆序插入三万地点，后页直接按序读出且不再比较或重排', () => {
  let comparisons = 0;
  const order = createPagedPlaceOrder((a, b) => { comparisons++; return byValue(a, b); });
  const expected = Array.from({length: 30000}, (_, value) => ({value}));
  for (const entry of [...expected].reverse()) order.add(entry);
  assert.equal(order.size, expected.length);
  assert.ok(comparisons < 30 * expected.length);
  const recorded = comparisons;
  for (const [start,end] of [[0,40],[47,118],[12704,12819],[29800,29940],[-56,-2],[50,40],[40000,41000]]) {
    assert.deepEqual(order.slice(start,end), expected.slice(start,end));
  }
  assert.deepEqual(order.slice(-3), expected.slice(-3));
  assert.equal(comparisons, recorded);
});

test('同值对象分居多块，保持插入顺序且准确移除选中的对象', () => {
  const order = createPagedPlaceOrder(byValue);
  const expected = Array.from({length: 1150}, (_, id) => ({id,value: 2}));
  for (const entry of expected) order.add(entry);
  assert.equal(order.remove({id: 740, value: 2}), false);
  assert.equal(order.indexOf({id: 740, value: 2}), -1);
  for (const entry of [expected[0],expected[48],expected[440],expected.at(-1)]) {
    assert.equal(order.indexOf(entry), expected.indexOf(entry));
    assert.equal(order.remove(entry), true);
    expected.splice(expected.indexOf(entry), 1);
    assert.equal(order.remove(entry), false);
  }
  const repeated = expected[456];
  order.add(repeated);
  expected.push(repeated);
  assert.equal(order.indexOf(repeated), expected.indexOf(repeated));
  assert.equal(order.remove(repeated), true);
  expected.splice(expected.indexOf(repeated), 1);
  assert.deepEqual(order.slice(), expected);
  assert.equal(order.size, expected.length);
  assert.equal(order.slice(-1)[0], repeated);
});

test('更换地点排序位置、整块收缩和清空重用后，每一页都与稳定参考序相同', () => {
  let seed = 37;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  const order = createPagedPlaceOrder(byValue), live = [];
  for (let step = 0; step < 7200; step++) {
    const op = next() % 5;
    if (live.length && op < 2) {
      const at = next() % live.length, entry = live.splice(at, 1)[0];
      assert.equal(order.remove(entry), true);
      if (op === 1) { entry.value = next() % 87; live.push(entry); order.add(entry); }
    } else {
      const entry = { id:step, value:next() % 87 };
      order.add(entry);
      live.push(entry);
    }
    if (step % 111 === 0) {
      const expected = [...live].sort(byValue);
      assert.equal(order.size, expected.length);
      const from = next() % expected.length;
      assert.equal(order.indexOf(expected[from]), from);
      assert.deepEqual(order.slice(from,from+40), expected.slice(from,from+40));
    }
  }
  const expected = [...live].sort(byValue);
  for (let from = 0; from < order.size; from += 73) assert.deepEqual(order.slice(from, from+73), expected.slice(from,from+73));
  for (const entry of expected) assert.ok(order.remove(entry));
  assert.equal(order.size, 0);
  assert.deepEqual(order.slice(), []);
  const last = {value: 5};
  order.add(last);
  assert.equal(order.slice()[0], last);
});
