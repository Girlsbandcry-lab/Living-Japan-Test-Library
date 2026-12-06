import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const data = new URL('../data/materials/', import.meta.url);
const work = JSON.parse(await readFile(new URL('japan-metro-places-SDQ20261130-v4.json', data)));
const stars = JSON.parse(await readFile(new URL('japan-metro-place-favorites-v3.json', data)));
const hash = rows => createHash('sha256').update(JSON.stringify(rows)).digest('hex');

test('扩展自带的 605 处地点采用双册定稿，保留原文、专属、归属、坐标与默认收藏', () => {
  assert.equal(work.places.length, 605);
  assert.equal(work.places.filter(row => row.typeId).length, 150);
  const v42 = work.places.map(row => [row.id,row.name,row.originalName ?? null,row.summary,row.typeId ?? null]);
  assert.equal(hash(v42), 'f2ba5bc2507d62a38afbc274c9ca4592a922b38fc1c38332838150131cd5de8f');
  const previousContent = work.places.map(row => [row.id,row.parentId,row.coordinates,row.body,row.exclusiveEntries,row.searchAliases,row.defaultEnabled]);
  assert.equal(hash(previousContent), 'afaaee909b8bb128ff6b1cdee6c8f10a9ba38f21cac2dfe93b21bd5683f67a47');
  assert.equal(new Set(stars.targetIds).size, 580);
  assert.equal(work.places.find(row => row.id === '07NY8').originalName, '名曲喫茶ライオン');
});
