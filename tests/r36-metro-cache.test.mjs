import assert from 'node:assert/strict';
import test from 'node:test';
import { releaseUninstalledRegionCaches, clearLegacyMetroCaches, upgradeBrowserCaches, LEGACY_CACHE_MARK, PLACE_CACHE_FORMAT } from '../src/metro-cache-migration.js';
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
  assert.equal(PLACE_CACHE_FORMAT, '20261211.35');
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

test('新格式淘汰上个版本的缓存标记与旧分类，保留当前分类、私人连接与快照',async t=>{
  const stores=browserStores(t);
  const data=new Map(['living_japan_wb_quick_tags_v2','living_japan_worldbook_categories_v3','living_japan_worldbook_categories_v4',
    'living_japan_sub_api_private_fields_v1','living_japan_sub_cast_snapshots_v1','other'].map(key=>[key,'value']));
  const storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  await clearLegacyMetroCaches();
  for(const item of stores.values()) {
    item.data.clear();
    item.data.set(JSON.stringify('旧标记'),true);
    item.data.set(JSON.stringify('旧缓存'),true);
  }
  await upgradeBrowserCaches(storage);
  assert.deepEqual([...data.keys()].sort(),['living_japan_worldbook_categories_v4','living_japan_sub_api_private_fields_v1',
    'living_japan_sub_cast_snapshots_v1','other','living_japan_browser_cleanup_version'].sort());
  for(const item of stores.values()) {
    assert.equal(item.clears,2);assert.equal(item.data.size,1);
    item.data.set(JSON.stringify('fresh'),true);
  }
  await upgradeBrowserCaches(storage);
  for(const item of stores.values()) assert.ok(item.data.has(JSON.stringify('fresh')));
});

test('浏览器不提供缓存时，清理操作正常返回', async () => {
  await assert.doesNotReject(clearLegacyMetroCaches());
});

test('卸清地区时只删日本合成和地区查询，旧视图的延迟写入不能回填', async t=>{
  const stores=browserStores(t);
  await clearLegacyMetroCaches();
  const maps=stores.get('living-japan-compositions').data, worker=stores.get('living-japan-worker-reads').data;
  maps.set(JSON.stringify('japan'),{places:[1,2]}); maps.set(JSON.stringify('elsewhere'),{places:[3]});
  const memo=createWorkerReadMemory(async()=>'old-japan');
  await memo.through('find',['Tokyo'],async()=>1);
  assert.equal(await releaseUninstalledRegionCaches(),true);
  memo.close();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual([...maps.keys()].sort(),[LEGACY_CACHE_MARK,'elsewhere'].map(JSON.stringify).sort());
  assert.deepEqual([...worker.values()],[{identity:LEGACY_CACHE_MARK,key:'',generation:1}]);
  const next=createWorkerReadMemory(async()=>'next-japan');
  assert.equal(await next.through('find',['Tokyo'],async()=>2),2);next.close();
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok([...worker.values()].some(row=>row.value===2));
});

test('升级已发布中间版时只对卸空的日本回收，一次读取，登记读失败可重试',async t=>{
  const stores=browserStores(t);
  await clearLegacyMetroCaches();
  const cache=stores.get('living-japan-compositions').data;
  const values=new Map(), storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  const marker='living_japan_browser_cleanup_version';
  values.set(marker,PLACE_CACHE_FORMAT);cache.set(JSON.stringify('japan'),1);cache.set(JSON.stringify('elsewhere'),2);
  const base={id:'metro'};
  let reads=0;
  await assert.rejects(upgradeBrowserCaches(storage,async()=>{throw Error('磁盘暂不可读');}));
  assert.equal(values.get(marker),PLACE_CACHE_FORMAT);assert.equal(cache.get(JSON.stringify('japan')),1);
  await upgradeBrowserCaches(storage,async()=>({packages:{metro:{installed:{manifest:base},enabled:false}}}));
  assert.equal(cache.get(JSON.stringify('japan')),1);
  values.set(marker,PLACE_CACHE_FORMAT);
  const load=async()=>{reads++;return {packages:{common:{installed:{manifest:{id:'common'}}},reserve:{installed:{manifest:{id:'metro-reserve',optionalFor:'metro'}}}}};};
  await upgradeBrowserCaches(storage,load);await upgradeBrowserCaches(storage,load);
  assert.equal(reads,1);assert.equal(cache.has(JSON.stringify('japan')),false);assert.equal(cache.get(JSON.stringify('elsewhere')),2);
});
