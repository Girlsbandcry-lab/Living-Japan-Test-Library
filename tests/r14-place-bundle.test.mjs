import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createMapContentLibrary} from '../src/map-content-library.js';
import {createContentReleases, canonicalContent} from '../src/content-releases.js';
import {cleanAuthorFile} from '../src/author-prose.js';

const bundle = JSON.parse(await readFile(new URL('../data/materials/japan-metro-places-SDQ20261130-v4.json', import.meta.url)));
const source = await readFile(new URL('../src/bootstrap.js', import.meta.url), 'utf8');
const official = [...source.match(/previousReleaseHashes:\[([^\]]*)\]/)[1].matchAll(/'([a-f0-9]{64})'/g)].map(m => m[1]);

test('官方历代地点档（含 v3 正式版）自动升级采用最新 v4 作品，个人改版不被替换', async () => {
  const {mapId, authorId, workId} = bundle;
  assert.ok(official.includes('a9bd16d27d6c1520cd4c000242599d87bb9b41b0d059673dd12766c8c90a10cb'));
  assert.ok(official.includes('cf095dfeafefb01a08f8a825131d54997931cd9019ee3782156aa8b18fcccb00'));

  const saved = new Map();
  const transportFor = name => ({
    read: async () => structuredClone(saved.get(name) ?? null),
    write: async value => saved.set(name, structuredClone(value)),
  });
  const releases = createContentReleases(transportFor);

  // 1. Official v3 release hash in user catalog upgrades cleanly to bundled v4 (605 places, 东京角色街)
  for (const [prevHash,version] of [['a9bd16d27d6c1520cd4c000242599d87bb9b41b0d059673dd12766c8c90a10cb',3], ['cf095dfeafefb01a08f8a825131d54997931cd9019ee3782156aa8b18fcccb00',3], ['d9001a190f79e93ce1f7356a8c19710a722528c1cce9374727d3aa0259e7d491',4]]) {
    const selected = JSON.stringify([authorId, workId]);
    const catalog = {format:'living-japan-author-catalog', schemaVersion:2, maps:[
      {mapId, selected, geometries:[], works:[{authorId, workId, version, title:bundle.title, hash:prevHash, indexHash:'idx', proseVersion:1}]},
    ]};
    saved.set('living-japan-author-catalog.json', catalog);
    const library = createMapContentLibrary({knownBoards:[mapId], transportFor, loadBundledPlaces:async () => ({work:bundle, favoriteIds:[], previousReleaseHashes:official})});
    const active = await library.active(mapId);
    assert.deepEqual(saved.get('living-japan-author-catalog.json'), catalog);
    assert.equal(active.version, 4);
    assert.equal(active.places.length, 605);
    const row = active.places.find(p => p.id === '03YUH');
    assert.equal(row.name, '东京角色街');
    assert.deepEqual(row.searchAliases, ['东京动漫画人物街']);
    assert.equal(row.originalName, '東京キャラクターストリート');
  }

  // 2. Personal modified same-version work is NOT in official hashes and is preserved
  const personalWork = structuredClone(bundle);
  personalWork.places.find(p => p.id === '03YUH').name = '个人改名';
  const file = canonicalContent(cleanAuthorFile(personalWork));
  const hash = await releases.hash(file), plan = await releases.planAuthor(file);
  await releases.save(file, hash, plan);
  assert.ok(!official.includes(hash));
  const selected = JSON.stringify([authorId, workId]);
  const personalCatalog = {format:'living-japan-author-catalog', schemaVersion:2, maps:[
    {mapId, selected, geometries:[], works:[{authorId, workId, version:bundle.version, title:personalWork.title, hash, indexHash:plan.indexHash, proseVersion:1}]},
  ]};
  saved.set('living-japan-author-catalog.json', personalCatalog);
  const library = createMapContentLibrary({knownBoards:[mapId], transportFor, loadBundledPlaces:async () => ({work:bundle, favoriteIds:[], previousReleaseHashes:official})});
  const active = await library.active(mapId);
  assert.equal(active.places.find(p => p.id === '03YUH').name, '个人改名');
});
