import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { canonicalPlaceTypeNode } from '../src/place-taxonomy-v3.js';

const data = new URL('../data/materials/', import.meta.url);
const work = JSON.parse(await readFile(new URL('japan-metro-places-SDQ20261130-v4.json', data)));
const stars = JSON.parse(await readFile(new URL('japan-metro-place-favorites-v3.json', data)));
const hash = rows => createHash('sha256').update(JSON.stringify(rows)).digest('hex');

test('扩展自带的 605 处地点采用双册定稿，保留原文、专属、归属、坐标与默认收藏', () => {
  assert.equal(work.places.length, 605);
  assert.equal(work.places.filter(row => row.typeId).length, 605);
  const publishedNames = work.places.map(row => [row.id,row.name,row.originalName ?? null,row.summary]);
  assert.equal(hash(publishedNames), '6f111943a692caa8fcf6bcbb27ca34ac28dde447edf7da831998bf7c1a85b176');
  const independent = work.places.filter(row => row.id >= '0F0F9' && row.id <= '0F0G7');
  assert.equal(independent.length,35);
  assert.equal(hash(independent.map(row=>[row.id,row.typeId,canonicalPlaceTypeNode(row.typeId)?.name])), 'c78f6f2a551c7ed6289f5b7ba8d85b8fe66a24773bf95ae16c942d6ead2ff729');
  const previousContent = work.places.map(row => [row.id,row.parentId,row.coordinates,row.body,row.exclusiveEntries,row.searchAliases,row.defaultEnabled !== false]);
  assert.equal(hash(previousContent), 'afaaee909b8bb128ff6b1cdee6c8f10a9ba38f21cac2dfe93b21bd5683f67a47');
  assert.equal(new Set(stars.targetIds).size, 580);
  assert.equal(work.places.find(row => row.id === '07NY8').originalName, '名曲喫茶ライオン');
});
