import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { companionWorldbookName, downloadCompanionWorldbook } from '../src/companion-worldbook.js';
import { bookTimeLocState } from '../src/companion-time-loc.js';
import { createFloatingMapPreferences, normalizeBirdScale } from '../src/ui-preferences.js';
import { createUserStore } from '../src/storage.js';

test('配套原件的六条挂载位置与校验值保持，默认下载生成新的现代极简副本', async () => {
  const original = new URL('../data/' + companionWorldbookName, import.meta.url);
  const bytes = await readFile(original);
  let downloaded, appended, removed = false;
  const link = {click() {downloaded = fetch(this.href).then(r => r.json());}, remove() {removed = true;}};
  await downloadCompanionWorldbook({createElement(tag) {assert.equal(tag, 'a'); return link;}, body:{append(a) {appended = a;}}},
    {fetcher:async url => {assert.equal(url,original.href); return new Response(bytes);}});
  assert.equal(appended, link);
  assert.ok(removed);
  assert.equal(link.download, '【Living Japan】世界书_自带时间地点栏和展开宏位置.json');
  assert.equal(bookTimeLocState(await downloaded).mode,'modern_minimal');
  assert.equal(bytes.length, 12410);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), '5d1aaf61e40946a9b3d3478a81a6a92ff9ddc4d2284137949b7dca17f9eb18d2');
  const entries = Object.values(JSON.parse(bytes).entries);
  assert.deepEqual(entries.map(e => [e.uid, e.constant, e.disable]), [
    [0, true, false], [1, true, false], [2, true, true], [3, false, true], [4, false, true], [5, true, false],
  ]);
  assert.ok(entries.every(e => e.excludeRecursion && e.preventRecursion));
  assert.ok([entries[0], entries[1], entries[2], entries[5]].every(e => e.ignoreBudget));
  for (const e of [entries[0], entries[2]]) assert.deepEqual([e.position, e.depth, e.role, e.order], [4, 4, 0, 140]);
  assert.deepEqual([entries[5].position, entries[5].depth, entries[5].role, entries[5].order], [4, 4, 0, 141]);
  assert.equal(entries[5].comment, '【不用关闭】由拓展本体开关控制的正文角色定位器');
  assert.equal(entries[5].content, '{{ljworldcast}}');
  assert.deepEqual([entries[1].position, entries[1].order], [0, 1]);
  assert.match(entries[1].content, /{{livingjapan}}/);
});

function memory(initial = null) {
  let data = structuredClone(initial);
  return {writes:0, async read() {return structuredClone(data);}, async write(v) {data = structuredClone(v); this.writes++;}};
}

test('倍率拖动即时预览，松手写入地图偏好与用户备份，刷新及导入恢复，旧备份不改倍率', async () => {
  const shared = memory({schemaVersion:1, positions:{}, keepBirdWithPanel:true});
  const prefs = createFloatingMapPreferences(shared), store = createUserStore({transport:memory()});
  await Promise.all([prefs.load(), store.load()]);
  const savedEvents = [], prefsEvents = [];
  store.subscribe((_, key) => savedEvents.push(key));
  prefs.subscribe(key => prefsEvents.push([key, prefs.getBirdScale()]));
  assert.equal(prefs.getBirdScale(), 1);
  prefs.previewBirdScale(1.2);
  prefs.previewBirdScale(1.4);
  assert.equal(shared.writes, 0);
  assert.equal(prefs.getBirdScale(), 1.4);
  await prefs.setBirdScale(1.4, store);
  assert.deepEqual(prefsEvents, [['birdScale', 1.2], ['birdScale', 1.4]]);
  assert.equal(shared.writes, 1);
  assert.deepEqual(savedEvents, ['birdScale']);
  assert.equal(store.read().extensionUi.birdScale, 1.4);
  const reread = createFloatingMapPreferences(shared);
  await reread.load();
  assert.equal(reread.getBirdScale(), 1.4);
  assert.equal(reread.getKeepBirdWithPanel(), true);
  const backup = JSON.parse(store.exportBackup(prefs));
  assert.equal(backup.data.extensionUi.birdScale, 1.4);
  const other = createUserStore({transport:memory()});
  await other.load();
  assert.equal(JSON.parse(other.exportBackup(prefs)).data.extensionUi.birdScale, 1.4);
  await prefs.setBirdScale(3, other);
  const preview = other.importBackup(backup);
  assert.equal(prefs.getBirdScale(), 3);
  await other.applyImport(preview, prefs);
  assert.equal(other.read().extensionUi.birdScale, 1.4);
  await reread.load();
  assert.equal(reread.getBirdScale(), 1.4);
  delete backup.data.extensionUi.birdScale;
  const writes = shared.writes;
  await other.applyImport(other.importBackup(backup), prefs);
  assert.equal(shared.writes, writes);
  assert.equal(other.read().extensionUi.birdScale, 1.4);
  assert.deepEqual(['1.39', 0, 4, 'abc', Infinity, null, [], 1.45].map(normalizeBirdScale), [1.4,1,3,1,1,1,1,1.5]);
});
