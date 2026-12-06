import assert from 'node:assert/strict';
import test from 'node:test';
import { clearLegacyMetroCaches, LEGACY_CACHE_MARK, PLACE_CACHE_FORMAT } from '../src/metro-cache-migration.js';
import { createWorkerReadMemory } from '../src/worker-read-memory.js';

function browserStores(t) {
  const stores = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'indexedDB', previous);
    else delete globalThis.indexedDB;
  });
  const database = {
    open(database) {
      const request = {};
      const store = stores.get(database) || {data:new Map(), clears:0};
      const connection = {
        close() {},
        createObjectStore(_table, options) { store.keyPath = options?.keyPath; stores.set(database,store); },
        transaction() {
          const tx = {
            objectStore() {
              return {
                clear() { store.clears++; store.data.clear(); },
                get(key) {
                  const read = {result:store.data.get(JSON.stringify(key))};
                  queueMicrotask(() => read.onsuccess());
                  return read;
                },
                getAll() { return {result:[...store.data.values()]}; },
                put(value, key) {
                  store.data.set(JSON.stringify(key ?? store.keyPath.map(field => value[field])),value);
                },
                delete(key) { store.data.delete(JSON.stringify(key)); },
              };
            },
          };
          queueMicrotask(() => queueMicrotask(() => tx.oncomplete()));
          return tx;
        },
      };
      queueMicrotask(() => {
        request.result = connection;
        if (!stores.has(database)) request.onupgradeneeded();
        request.onsuccess();
      });
      return request;
    },
  };
  Object.defineProperty(globalThis, 'indexedDB', {configurable:true, value:database});
  return stores;
}

test('地图优先级热修采用新缓存格式，两个旧派生库只清一次', async t => {
  const stores = browserStores(t);
  assert.equal(PLACE_CACHE_FORMAT, '20261206.2');
  await clearLegacyMetroCaches();
  assert.equal(stores.size,2);
  for (const item of stores.values()) {
    assert.equal(item.clears,1);
    item.data.set(JSON.stringify('fresh'),{name:'更新后的地点'});
  }
  const worker = stores.get('living-japan-worker-reads');
  worker.data.delete(JSON.stringify('fresh'));
  const memo = createWorkerReadMemory(async () => 'current-pack');
  assert.equal(await memo.through('lookup', [1], async () => '新资料'), '新资料');
  memo.close();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(worker.data.has(JSON.stringify([LEGACY_CACHE_MARK,''])));
  await clearLegacyMetroCaches();
  for (const item of stores.values()) assert.equal(item.clears,1);
  assert.equal(stores.get('living-japan-compositions').data.get(JSON.stringify('fresh')).name,'更新后的地点');
  assert.ok([...worker.data.values()].some(row => row.value === '新资料'));
});

test('浏览器不提供缓存时，清理操作正常返回', async () => {
  await assert.doesNotReject(clearLegacyMetroCaches());
});
