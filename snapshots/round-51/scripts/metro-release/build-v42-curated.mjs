// node build-v42-curated.mjs <region-packs> <v4.2 shops JSON> <capital-map-curated.js>
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { capitalCandidateProfile, formalPlaceType, isNonCuratedSummaryType } from '../../src/map-levels.js';

const [base, shopsFile, output] = process.argv.slice(2);
const manifest = JSON.parse(fs.readFileSync(path.join(base, 'manifests/metro.json')));
assert.equal(manifest.version, 'SDQ20261206.1');
const shops = new Map(JSON.parse(fs.readFileSync(shopsFile)).items.map(item => [item.id, item]));
assert.equal(shops.size, 8000);
const entries = manifest.nationalManifestFragment.canonicalPlaces.catalogIndex.parts.map(part => {
  const name = 'data/national/' + part.path;
  return { name, ...manifest.files[name] };
}).sort((a,b) => a.chunkId.localeCompare(b.chunkId));
const seen = new Set(), districts = new Set(), candidates = [], excluded = [];
let lastId, chunk;
for (const part of entries) {
  if (part.chunkId !== lastId) {
    const bytes = fs.readFileSync(path.join(base, 'chunks', part.chunkId + '.json.gz'));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), part.chunkId);
    chunk = JSON.parse(gunzipSync(bytes)).files;
    lastId = part.chunkId;
  }
  const bytes = Buffer.from(chunk[part.name], 'base64');
  assert.equal(createHash('sha256').update(bytes).digest('hex'), part.sha256);
  for (const row of JSON.parse(gunzipSync(bytes)).rows) {
    const item = shops.get(row.id);
    if (!item) continue;
    assert.ok(!seen.has(row.id), row.id);
    seen.add(row.id);
    assert.equal(row.summary, item.summary.trim(), row.id);
    assert.equal(row.hasSummary, true, row.id);
    const { longitude, latitude } = row.coordinates || {};
    const profile = capitalCandidateProfile(row, { scale:0.45 });
    if (![longitude, latitude].every(Number.isFinite) || ![2, 3].includes(profile?.layer) ||
        isNonCuratedSummaryType(formalPlaceType(row)) && profile.rank < 500) {
      excluded.push(row.id);
      continue;
    }
    assert.ok(row.adminNodeId, row.id);
    districts.add(row.adminNodeId);
    candidates.push([row.id, row.name, longitude, latitude, row.displayType || row.type, row.classificationId, row.kind]);
  }
}
// These two shops are authored map points. Their coordinates and independent prose are bundled with the extension.
assert.deepEqual([...shops.keys()].filter(id => !seen.has(id)).sort(), ['0F0FE', '0F0FH']);
assert.equal(districts.size, 251);
candidates.sort((a,b) => a[0].localeCompare(b[0], 'en'));
fs.writeFileSync(output, [
  '// Generated from SDQ20261206.1 catalog rows and the approved v4.2 shop IDs by build-v42-curated.mjs.',
  '// [id, display name, longitude, latitude, display type, classification id, kind].',
  'export default [', ...candidates.map(row => '  ' + JSON.stringify(row) + ','), '];', ''
].join('\n'));
console.log(JSON.stringify({ eligible:candidates.length, municipalities:districts.size, excluded }));
