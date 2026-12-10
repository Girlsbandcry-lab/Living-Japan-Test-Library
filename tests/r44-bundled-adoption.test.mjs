import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSharedMaterials } from '../src/shared-materials.js';
import {materialOwnFragmentId, materialPackageId} from '../src/material-library.js';
import {addUserDataToData} from '../src/baseline.js';

const [events, venues, outdoors] = await Promise.all([
  'japan-ev-SDQ20261126.4.json', 'japan-venues-gemini-v2.json', 'japan-outdoor-gemini-v2.json',
].map(async name => JSON.parse(await readFile(new URL('../data/materials/' + name, import.meta.url), 'utf8'))));
const indexName = 'living-japan-material-receipts-japan.json';

function receiptStore() {
  const files = new Map();
  const transportFor = name => ({
    read: async () => structuredClone(files.get(name) ?? null),
    write: async value => files.set(name, structuredClone(value)),
  });
  return {
    files,
    old: () => createSharedMaterials({ mapId:'japan', transportFor }),
    current: (installedVenue = venues) => createSharedMaterials({
      mapId:'japan', transportFor, bundledRelease:events, otherBundledReleases:[installedVenue,outdoors],
    }),
  };
}

test('旧收稿中的未采用节庆和较低场馆版本，分别恢复到内置版本并能读取全部正文', async () => {
  const store = receiptStore(), old = store.old();
  await old.load();
  await old.receive(events);
  const v1 = await old.receive({ ...venues, version:1 });
  await old.adopt(v1.key, 1);
  const current = store.current();
  await current.load();
  assert.deepEqual(current.list().filter(row => row.active).map(row => [row.workId, row.version, row.fragments.length]), [
    [events.workId,events.version,1006], [venues.workId,venues.version,764], [outdoors.workId,outdoors.version,237],
  ]);
  const data = { sharedMaterials:current.registration() };
  const fragments = Object.values(data.sharedMaterials.fragments);
  const ids = fragments.map(row => 'LJ_FRAGMENT_' + encodeURIComponent(row.id));
  assert.equal(await current.ensureBodies(ids, data), true);
  assert.equal(fragments.length, 2007);
  for (const row of fragments) assert.ok(data.sharedMaterialBodies[row.sharedBodyRef.hash]?.trim(), row.title);
  await current.adopt(v1.key, 1);
  assert.equal(store.files.get(indexName).works.find(row => row.key === v1.key).active, venues.version);
});

test('旧空目录追上内置版；显式停用跨重开、重复停用和新内置版本仍有效，再采用会恢复', async () => {
  const store = receiptStore();
  const initial = store.current();
  await initial.load();
  const { key } = initial.list().find(row => row.workId === venues.workId);
  const work = { key, authorId:venues.authorId, workId:venues.workId, active:1, versions:[] };
  store.files.set(indexName, { version:2, works:[work] });
  const first = store.current();
  await first.load();
  assert.equal(first.list().find(row => row.key === key && row.active).version, venues.version);
  await first.adopt(key, null);
  const persisted = () => store.files.get(indexName).works.find(row => row.key === key);
  assert.equal(persisted().disabledByUser, true);
  assert.equal(persisted().active, null);
  const nextVersion = venues.version+1;
  const reopened = store.current({ ...venues, version:nextVersion });
  await reopened.load();
  assert.ok(!reopened.list().some(row => row.key === key && row.active));
  await reopened.adopt(key, null);
  assert.equal(persisted().disabledByUser, true);
  await reopened.adopt(key, nextVersion);
  assert.ok(!Object.hasOwn(persisted(), 'disabledByUser'));
  assert.equal(persisted().active, nextVersion);
  await reopened.load();
  assert.equal(reopened.list().find(row => row.key === key && row.active).version, nextVersion);
});

test('官方基底保留独立正文槽与按需读取；调过条件的副本随作品停用，重新采用时恢复',async()=>{
  const store = receiptStore(), works = store.current();
  await works.load();
  const categoryId = 'in.retail.convenience-super.konbini', id = materialOwnFragmentId(categoryId);
  const source = venues.subjects[categoryId].base;
  const active = works.list().find(work=>work.workId===venues.workId && work.active);
  const receipt = active.fragments.find(row=>row.id===source.id);
  assert.equal(receipt.termId,categoryId);
  assert.equal(receipt.runtimeId,id);
  const runtime = JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  const saved = {materialLibrary:{fragments:{}}};
  const build = () => addUserDataToData({...runtime,sharedMaterials:works.registration()},saved);
  const first = build();
  assert.equal(await works.ensureBodies([materialPackageId(id)],first),true);
  assert.equal(first.sharedMaterialBodies[first.materialLibrary.fragments[id].sharedBodyRef.hash],source.body);
  saved.materialLibrary.fragments[id] = {...first.materialLibrary.fragments[id],body:source.body,conditions:{weekdays:[4]}};
  assert.deepEqual(build().materialLibrary.fragments[id].conditions,{weekdays:[4]});
  await works.adopt(active.key,null);
  const withdrawn = build().materialLibrary.fragments[id];
  assert.ok(withdrawn.ownBody);
  assert.ok(!withdrawn.sharedBodyRef && !withdrawn.body);
  await works.adopt(active.key,venues.version);
  assert.deepEqual(build().materialLibrary.fragments[id].conditions,{weekdays:[4]});
});

test('高于内置的测试版继续采用；外部新稿维持手动采用', async () => {
  const store = receiptStore();
  const old = store.old();
  await old.load();
  const higher = await old.receive({ ...events, version:3 });
  await old.adopt(higher.key, 3);
  const external = await old.receive({ ...events, workId:'independent-author-copy' });
  const current = store.current();
  await current.load();
  const active = key => current.list().filter(row => row.key === key && row.active).map(row => row.version);
  assert.deepEqual(active(higher.key), [3]);
  assert.deepEqual(active(external.key), []);
  await current.adopt(external.key, 1);
  assert.deepEqual(active(external.key), [1]);
  await current.adopt(external.key, null);
  await current.load();
  assert.deepEqual(active(external.key), []);
});
