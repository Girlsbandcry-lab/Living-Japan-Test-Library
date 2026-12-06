import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegionPackPanel } from '../src/region-pack-panel.js';

function panelFixture({ offline = false } = {}) {
  const elements = [];
  const element = () => {
    const node = {
      dataset: {}, attributes: new Map(), events: new Map(),
      setAttribute(key, value) { this.attributes.set(key, value); },
      addEventListener(key, handler) { this.events.set(key, handler); },
      append() {}, replaceChildren() {}, focus() {},
    };
    elements.push(node);
    return node;
  };
  const document = { head: element(), body: element(), createElement: element, getElementById: () => null };
  const state = { loaded: true, ready: false, sourceUrl: 'https://example.test/catalog.json', packages: {}, catalog: null };
  let requests = 0;
  const manager = {
    getState: () => state, subscribe: () => () => {},
    async refreshCatalog() {
      requests++;
      if (offline && requests === 1) throw Error('暂时无法连接');
      state.catalog = { packages: [{ id: 'metro', name: '首都圈', manifestUrl: 'metro.json' }] };
    },
  };
  const panel = createRegionPackPanel({ manager, document });
  const action = key => elements.find(n => n.attributes.get('data-pack-action') === key);
  return { panel, action, requests: () => requests, notice: () => elements.find(n => n.attributes.get('role') === 'alert') };
}

test('first-install panel waits for an explicit open and enables the metro download after one catalog request', async () => {
  const f = panelFixture();
  assert.equal(f.requests(), 0);
  await Promise.all([f.panel.open({required:true}), f.panel.open({required:true})]);
  assert.equal(f.requests(), 1);
  assert.equal(f.action('install:metro').disabled, false);
  assert.equal(f.action('install:metro').textContent, '下载首都圈资料');
  assert.equal(f.action('continue').disabled, true);
  await f.panel.open({required:false});
  assert.equal(f.requests(), 1);
});

test('an offline first-install panel explains the error and permits a successful retry', async () => {
  const f = panelFixture({offline:true});
  await f.panel.open({required:true});
  assert.equal(f.notice().hidden, false);
  assert.equal(f.notice().textContent, '暂时无法连接');
  assert.equal(f.action('refresh').disabled, false);
  assert.equal(f.action('install:metro').disabled, true);
  f.action('refresh').events.get('click')();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.requests(), 2);
  assert.equal(f.notice().hidden, true);
  assert.equal(f.action('install:metro').disabled, false);
});
