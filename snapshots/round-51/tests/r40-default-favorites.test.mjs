import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import curated from './fixtures/round47-capital/capital-map-curated.js';
import { effectiveFavoritePlaceIds, toggleFavoriteInSettings } from '../src/place-favorites.js';

const publicJSON = async filename => JSON.parse(await readFile(new URL('../data/' + filename, import.meta.url), 'utf8'));

test('一句话精选保留在地图，默认收藏限有正文的正式收藏', async () => {
  const [framework, work, stars] = await Promise.all([
    publicJSON('empty-runtime.json'), publicJSON('materials/japan-metro-places-SDQ20261130-v4.json'),
    publicJSON('materials/japan-metro-place-favorites-v3.json'),
  ]);
  const bodies = new Set(work.places.filter(row => row.body?.trim()).map(row => row.id));
  const shortOnly = curated.map(row => row[0]).filter(id => !bodies.has(id));
  const defaults = framework.defaultSettings;
  const finalStars = new Set([...defaults.builtinFavoritePlaceIds, ...stars.targetIds]);
  assert.ok(shortOnly.length > 0);
  assert.ok(shortOnly.every(id => !finalStars.has(id) && !defaults.favoritePlaceIds.includes(id)));
  assert.ok(stars.targetIds.every(id => bodies.has(id)));
  assert.ok(finalStars.has('07NY8')); // 名曲喫茶Lion同时有一句话和独立正文。
});

test('升级时采用新默认收藏，保留手动加星和取消记录', () => {
  const data = { defaultSettings: { builtinFavoritePlaceIds: ['WITH-BODY', 'MUTED'] } };
  const old = { builtinFavoritePlaceIds:['SHORT','OWN','MUTED'], favoritePlaceIds:['OWN'], unfavoritedPlaceIds:['MUTED'] };
  const settings = structuredClone(old);
  assert.deepEqual(effectiveFavoritePlaceIds(settings, data), ['OWN','WITH-BODY']);
  assert.deepEqual(settings, old);
  toggleFavoriteInSettings(settings, 'SHORT', data);
  assert.deepEqual(effectiveFavoritePlaceIds(settings, data), ['OWN','SHORT','WITH-BODY']);
  toggleFavoriteInSettings(settings, 'SHORT', data);
  assert.deepEqual(effectiveFavoritePlaceIds(settings, data), ['OWN','WITH-BODY']);
});
