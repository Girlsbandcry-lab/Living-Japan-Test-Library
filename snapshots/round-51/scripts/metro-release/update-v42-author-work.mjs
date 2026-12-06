// node update-v42-author-work.mjs OLD_WORK SHOPS_JSON SKELETON_JSON CLASSES_JSON OUTPUT_WORK
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { IN_PLACE_TAXONOMY_V3, EX_PLACE_TAXONOMY_V3 } from '../../src/place-taxonomy-v3.js';
import { canonicalContent, createContentReleases } from '../../src/content-releases.js';
import { cleanAuthorFile } from '../../src/author-prose.js';

const [previous, shops, skeleton, patches, output] = process.argv.slice(2);
const read = file => JSON.parse(fs.readFileSync(file));
const work = read(previous);
const official = await createContentReleases().hash(canonicalContent(cleanAuthorFile(work)));
assert.equal(official, '9394f36a328e4a41616f697af719fa4ceed6ec041b2eead6fc7e54cfcb662301');
const items = new Map([...read(shops).items, ...read(skeleton).items].map(row => [row.id, row]));
const types = new Map(read(patches).pointPatches.map(row => [row.id, row.typeId]));
const nodes = new Map([...IN_PLACE_TAXONOMY_V3, ...EX_PLACE_TAXONOMY_V3].map(node => [node.id, node]));
assert.equal(items.size, 16597);
assert.equal(types.size, 4963);
function key(value) {
  const text = String(value || '').trim().normalize('NFKC').toLocaleLowerCase().replace(/\s+/gu, ' ');
  return ['无', '無', '暂无'].includes(text) ? '' : text;
}
const renamed = [], explicitTypes = [];
for (const row of work.places) {
  const item = items.get(row.id);
  assert.ok(item, row.id);
  const name = item.surfaceName.replace(/〔(?:大带|小带)〕$/u, '').trim();
  const original = [row.originalName, item.originalName, row.name].find(value => key(value) && key(value) !== key(name));
  if (row.name !== name) renamed.push(row.id);
  if (original) row.originalName = original.trim();
  else delete row.originalName;
  row.name = name;
  row.summary = item.summary.trim();
  if (types.has(row.id) && Object.hasOwn(row, 'typeId')) {
    const node = nodes.get(types.get(row.id));
    row.typeId = node.id;
    row.type = node.name;
    explicitTypes.push(row.id);
  }
}
assert.equal(renamed.length, 24);
assert.deepEqual(explicitTypes.sort(), ['007RU','028JV','058R4','08AKP','0F0FH']);
assert.equal(work.places.filter(row => Object.hasOwn(row, 'typeId')).length, 150);
assert.equal(work.places.reduce((sum, row) => sum + (row.exclusiveEntries?.length || 0), 0), 871);
assert.equal(work.places.length, 605);
fs.writeFileSync(output, JSON.stringify(work, null, 2) + '\n');
console.log({ places:work.places.length, renamed:renamed.length, explicitTypes });
