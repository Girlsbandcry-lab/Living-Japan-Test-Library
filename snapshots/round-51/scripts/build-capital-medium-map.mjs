// node scripts/build-capital-medium-map.mjs <installed-region-packs.json> [output-directory] [--overview-only]
// --positions-only rebuilds tenant coordinates from the existing owner directory. --verify-positions
// compares every point with the original district lookup. --probe-overview / --probe-positions time real 8964 reads.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createCanonicalPlaces } from '../src/canonical-places.js';
import { createCapitalMediumMap, overviewSourceIdentity } from '../tests/fixtures/round47-capital/capital-medium-map.js';
import { capitalShopTier } from '../src/map-levels.js';
import { buildCapitalPlaceDirectory } from '../src/capital-map-directory.js';
import capitalCuratedPlaces from '../tests/fixtures/round47-capital/capital-map-curated.js';
import { isRetiredLivingArea } from '../src/living-area-retirement.js';
import { isSecondaryDisplayPoint, isHiddenAggregateDisplayPoint } from '../src/place-display-representatives.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const officialWork = JSON.parse(fs.readFileSync(path.join(repo, 'data/materials/japan-metro-places-SDQ20261130-v4.json')));
const capitalWorkTypes = Object.fromEntries(officialWork.places.filter(place => place.typeId)
  .map(place => [place.id, place.parentId ? [place.typeId,place.type,place.name,place.parentId] : [place.typeId,place.type]]));
const statePath = process.argv[2];
const outputDir = process.argv.slice(3).find(arg => !arg.startsWith('--')) || path.join(repo, 'tests/fixtures/round47-capital/capital-map-medium');
const manifest = JSON.parse(fs.readFileSync(statePath)).packages.metro.installed.manifest;
const index = manifest.nationalManifestFragment;
const spatial = index.canonicalPlaces.spatialIndex;
const mapSpec = index.views.find(view => view.code === 'metro');
const directories = index.canonicalPlaces.geographicIndex.parts;
const hashes = parts => parts.map(part => part.sha256);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const sourceDigest = hash(JSON.stringify([mapSpec.sha256, ...hashes(spatial.stationParts), ...hashes(spatial.parts), ...hashes(directories)]));
const bundles = new Map();

function read(resourcePath) {
  const name = 'data/national/' + resourcePath;
  const file = manifest.files[name];
  if (!bundles.has(file.chunkId)) {
    const source = path.join(path.dirname(statePath), 'living-japan-pack-' + file.chunkId + '.json.gz');
    bundles.set(file.chunkId, JSON.parse(gunzipSync(fs.readFileSync(source))).files);
    if (bundles.size > 3) bundles.delete(bundles.keys().next().value);
  }
  const bytes = Buffer.from(bundles.get(file.chunkId)[name], 'base64');
  if (hash(bytes) !== file.sha256) throw new Error('原包分片与清单不符 ' + resourcePath);
  return JSON.parse(gunzipSync(bytes));
}

if (process.argv.includes('--place-directory-only')) {
  const raw = read(mapSpec.mapPath);
  const canonical = createCanonicalPlaces({index,read:async resource=>read(resource),chunkFor:name=>manifest.files['data/national/'+name]?.chunkId});
  const ids = [...raw.mapAnchors.map(row=>row.id),...capitalCuratedPlaces.map(row=>row[0])];
  const table = await buildCapitalPlaceDirectory(directories,read,ids,id=>canonical.resolveLight(id),capitalWorkTypes);
  const identity = overviewSourceIdentity(index);
  if (!identity) throw Error('资料包缺少正式目录来源摘要');
  const buffer=gzipSync(JSON.stringify({sourceDigest:hash(identity),...table}),{level:9});
  fs.mkdirSync(outputDir,{recursive:true});
  fs.writeFileSync(path.join(outputDir,'place-directory.json.gz'),buffer);
  console.log({places:Object.keys(table.places).length, indoor:Object.keys(table.indoor).length, redirects:Object.keys(table.redirects).length,bytes:buffer.length});
} else if (process.argv.includes('--probe-overview') || process.argv.includes('--probe-positions')) {
  const base = process.env.LIVING_JAPAN_HOST || 'http://127.0.0.1:8964/';
  const samples = [];
  const directory = createCapitalMediumMap(index, {}, async (resource, bundled) => {
    if (!bundled) throw Error('预期独立的扩展索引资源');
    const url = new URL('scripts/extensions/third-party/Living-Japan/' + resource, base);
    const sample = {start: performance.now()};
    samples.push(sample);
    const response = await fetch(url, {cache:'no-store'});
    if (!response.ok) throw Error('索引 HTTP ' + response.status);
    sample.headers = performance.now();
    sample.contentBytes = Number(response.headers.get('content-length'));
    const stream = response.headers.get('content-encoding')?.includes('gzip')
      ? response.body : response.body.pipeThrough(new DecompressionStream('gzip'));
    const payload = await new Response(stream).json();
    sample.parsed = performance.now();
    return payload;
  });
  const calls = [];
  for (let i = 0; i < 4; i++) {
    const begin = performance.now(), before = samples.length;
    const positions = process.argv.includes('--probe-positions');
    const table = await (positions ? directory.overviewMemberPositions() : directory.overviewFacilities());
    const ready = performance.now();
    if (!table) throw Error('该资料包与已安装的索引不匹配');
    calls.push({call:i + 1, ...(positions ? {table:'positions'} : {owners:table.size}), actualReads:samples.length - before, toUsableMs:ready-begin});
    if (i === 0) {
      const first = samples[0];
      Object.assign(calls[0], {sourceCheckMs:first.start-begin, responseHeadersMs:first.headers-first.start,
        bodyInflateAndJsonMs:first.parsed-first.headers, buildMapMs:ready-first.parsed,
        fetchToUsableMs:ready-first.start, bytes:first.contentBytes});
    }
  }
  console.log(JSON.stringify({environment:'fresh Node client, real 8964 HTTP, streaming gzip and JSON', calls}));
} else {
const map = read(mapSpec.mapPath);
async function buildOverviewFacilities() {
  const isOwner = row => row.kind === 'facility' || ['facility', 'landmark'].includes(row.anchorRole || row.mapPriority);
  const raw = new Map([...map.transport.railStations, ...map.mapAnchors].map(row => [row.id, row]));
  const owners = new Map([...raw].filter(([, row]) => isOwner(row)));
  const canonical = createCanonicalPlaces({ index, read: async source => read(source),
    chunkFor: source => manifest.files['data/national/' + source]?.chunkId });
  // Rail markers do not carry a kind. Use canonical identity, exactly as countFacilityAnchors does.
  const unresolved = new Set([...owners.values()].filter(row => !row.adminNodeId).map(row => row.id));
  for (const row of map.transport.railStations) unresolved.add(row.id);
  for (const row of await canonical.resolveLights([...unresolved])) {
    if (raw.has(row.id) && (owners.has(row.id) || isOwner(row))) owners.set(row.id, row);
  }
  const ordered = [...owners.values()].sort((a, b) => String(a.adminNodeId).localeCompare(String(b.adminNodeId)) || a.id.localeCompare(b.id));
  const members = {};
  let fallbackCount = 0;
  for (const owner of ordered) {
    let ids = await canonical.facilityMemberIds(owner.id, owner);
    if (!ids) {
      const full = await canonical.resolve(owner.id);
      ids = [...new Set((full?.related || []).filter(edge =>
        edge.kind === 'contains' && edge.membershipKind === 'facility_member').map(edge => edge.id))];
      fallbackCount++;
    }
    members[owner.id] = ids;
  }
  const identity = overviewSourceIdentity(index);
  if (!identity) throw Error('正式首都圈地图和目录分片缺少来源摘要');
  const sourceDigest = hash(identity);
  const compressed = gzipSync(JSON.stringify({sourceDigest, members}), {level: 9});
  fs.mkdirSync(outputDir, {recursive: true});
  fs.writeFileSync(path.join(outputDir, 'overview-facilities.json.gz'), compressed);
  fs.writeFileSync(path.join(outputDir, 'overview-source.js'),
    '// Generated by scripts/build-capital-medium-map.mjs from canonical owner memberships.\n' +
    'export const overviewSourceDigest = ' + JSON.stringify(sourceDigest) + ';\n');
  console.log({overviewOwners: ordered.length, directoryOwners: ordered.length - fallbackCount, fallbackCount,
    empty: Object.values(members).filter(ids => !ids.length).length, memberships: Object.values(members).flat().length,
    overviewBytes: compressed.length, sourceDigest});
}
// The map uses the real light-row positions of *all* tenants for its median radius.
// Keep the exact coordinate objects, including genuine missing positions, in a separately loaded resource.
async function buildOverviewMemberPositions() {
  const digest = hash(overviewSourceIdentity(index));
  const directory = JSON.parse(gunzipSync(fs.readFileSync(path.join(outputDir, 'overview-facilities.json.gz'))));
  if (directory.sourceDigest !== digest) throw Error('成员目录与正式资料包版本不一致');
  const ids = new Set(Object.values(directory.members).flat());
  const canonical = createCanonicalPlaces({index, read: async source => read(source),
    chunkFor: source => manifest.files['data/national/' + source]?.chunkId});
  const positions = {}, coordinateTypes = [], typeIds = new Map();
  for (const row of await canonical.resolveLights([...ids])) {
    if (ids.has(row.id) && !isSecondaryDisplayPoint(row) && !isHiddenAggregateDisplayPoint(row) && !isRetiredLivingArea(row)) {
      const point = row.coordinates;
      if (!point || ![point.x, point.y, point.longitude, point.latitude].every(Number.isFinite)) {
        positions[row.id] = point || null;
        continue;
      }
      const {x,y,longitude,latitude,...properties} = point;
      const key = JSON.stringify(properties);
      if (!typeIds.has(key)) {
        typeIds.set(key, coordinateTypes.length);
        coordinateTypes.push(properties);
      }
      positions[row.id] = [x,y,longitude,latitude,typeIds.get(key)];
    }
  }
  const compressed = gzipSync(JSON.stringify({sourceDigest:digest, coordinateTypes, positions}), {level:9});
  fs.writeFileSync(path.join(outputDir, 'overview-member-positions.json.gz'),compressed);
  console.log({overviewPositionIds:ids.size, indexedPositionIds:Object.keys(positions).length,
    noPosition:Object.values(positions).filter(point => !point).length, positionBytes:compressed.length});
}
if (process.argv.includes('--verify-positions')) {
  let reads = 0;
  const resource = async name => {
    reads++;
    return JSON.parse(gunzipSync(fs.readFileSync(path.join(outputDir,path.basename(name)))));
  };
  const lookup = createCapitalMediumMap(index,{},resource);
  const point = await lookup.overviewMemberPositions();
  assert.equal(await lookup.overviewMemberPositions(), point);
  assert.equal(reads,1);
  const members = await lookup.overviewFacilities();
  const canonical = createCanonicalPlaces({index, read:async name=>read(name), chunkFor:name=>manifest.files['data/national/'+name]?.chunkId});
  const owners = new Map([...map.mapAnchors,...map.transport.railStations].map(row => [row.id,row]));
  for (const row of await canonical.resolveLights([...members.keys()])) owners.set(row.id,row);
  const byDistrict = new Map();
  for (const id of members.keys()) {
    const owner = owners.get(id) || {};
    const key = JSON.stringify([owner.regionCode,owner.adminNodeId]);
    if (!byDistrict.has(key)) byDistrict.set(key,{owner,ids:new Set()});
    for (const child of members.get(id)) byDistrict.get(key).ids.add(child);
  }
  const checked = new Set();
  for (const {owner,ids} of byDistrict.values()) {
    for (const row of ids.size ? await canonical.resolveLights([...ids],owner) : []) {
      assert.deepEqual(point(row.id),row.coordinates || null,row.id);
      checked.add(row.id);
    }
  }
  assert.deepEqual(checked,new Set([...members.values()].flat()));
  lookup.clear();
  assert.deepEqual((await lookup.overviewMemberPositions())([...checked][0]),point([...checked][0]));
  assert.equal(reads,3);
  const changed = structuredClone(index);
  changed.views.find(view=>view.code==='metro').sha256='changed';
  assert.equal(await createCapitalMediumMap(changed,{},resource).overviewMemberPositions(),null);
  assert.equal(reads,3);
  assert.equal(await createCapitalMediumMap(index,{},async()=>({sourceDigest:'different'})).overviewMemberPositions(),null);
  console.log({verified:checked.size,ownerDistricts:byDistrict.size,coldReads:1,warmReads:0,clearReload:true,sourceChangeMiss:true,digestMismatchMiss:true});
  process.exit(0);
}
if (!process.argv.includes('--positions-only')) await buildOverviewFacilities();
await buildOverviewMemberPositions();
if (process.argv.includes('--positions-only')) process.exit(0);
if (process.argv.includes('--overview-only')) process.exit(0);

const priority = new Set([...map.transport.railStations, ...map.mapAnchors, ...index.adminNodes].map(row => row.id));
const facilities = map.mapAnchors.filter(row => row.kind === 'facility' || row.mapPriority === 'facility');
const facilityIds = new Set(facilities.map(row => row.id));
const districts = new Map(), groups = new Map();
const wanted = new Set(facilities.filter(row => row.childCount == null).map(row => row.id));
function keepParentDirectories(row) {
  for (const id of row.activationParentIds || []) if (facilityIds.has(id)) wanted.add(id);
}
for (const row of [...map.mapAnchors, ...map.transport.railStations]) keepParentDirectories(row);

// Keep duplicates and representative links in the stream. They cannot safely fill a cell
// before the runtime knows which preceding source shards intersect the requested box.
const preserve = new Set(spatial.stationParts.flatMap(part => read(part.path).rows.map(row => row.id)));
const seen = new Set(), counts = new Map();
let independentPositions = true;
const tileFor = (x, y) => Math.floor(x / 128) + '_' + Math.floor(y / 128);
for (const part of spatial.parts) {
  const [west, north, east, south] = part.bounds;
  const tile = tileFor(west, north);
  if (tile !== tileFor(east, south)) throw new Error('原分片跨越了128单位地理格 ' + part.path);
  counts.set(tile, (counts.get(tile) || 0) + part.count);
  for (const row of read(part.path).rows) {
    if (facilityIds.has(row.id) && row.adminNodeId) districts.set(row.id, row.adminNodeId);
    if (capitalShopTier(row) >= 2) keepParentDirectories(row);
    if (seen.has(row.id)) { preserve.add(row.id); independentPositions = false; }
    seen.add(row.id);
    if (row.writingRepresentativeId && row.writingRepresentativeId !== row.id) {
      independentPositions = false;
      preserve.add(row.id);
      preserve.add(row.writingRepresentativeId);
    }
  }
}

// Read the exact same verified owner membership as the running map. An incomplete
// directory stays in the ordinary runtime lookup instead of being stored as empty.
const canonical = createCanonicalPlaces({ index, read: async source => read(source) });
const owners = facilities.filter(row => wanted.has(row.id) && districts.has(row.id))
  .sort((a, b) => districts.get(a.id).localeCompare(districts.get(b.id)));
for (const owner of owners) {
  const members = await canonical.facilityMemberIds(owner.id, { regionCode: owner.regionCode, adminNodeId: districts.get(owner.id) });
  if (members) groups.set(owner.id, members);
}

const cells = new Set(), dense = new Map();
for (const part of spatial.parts) {
  const tile = tileFor(part.bounds[0], part.bounds[1]);
  if (counts.get(tile) < 4000) continue;
  if (!dense.has(tile)) dense.set(tile, {});
  const output = dense.get(tile)[part.path] = [];
  for (const row of read(part.path).rows) {
    if (isRetiredLivingArea(row) || isSecondaryDisplayPoint(row) || isHiddenAggregateDisplayPoint(row)) continue;
    if (row.writingRepresentativeId && row.writingRepresentativeId !== row.id) {
      output.push(row);
      continue;
    }
    if (priority.has(row.id)) continue;
    const { x, y } = row.coordinates || {};
    if (!Number.isFinite(x) || !Number.isFinite(y) || tileFor(x, y) !== tile) {
      throw new Error('原包坐标未落在登记的世界格 ' + row.id);
    }
    if (capitalShopTier(row) >= 2 || preserve.has(row.id)) {
      output.push(row);
      continue;
    }
    const key = Math.floor(x / 8) + ',' + Math.floor(y / 8);
    if (!cells.has(key)) {
      cells.add(key);
      output.push(row);
    }
  }
}

fs.mkdirSync(outputDir, { recursive: true });
let bytes = 0, rows = 0;
for (const [tile, parts] of dense) {
  const districtsHere = Object.fromEntries(facilities.filter(row => tileFor(row.x, row.y) === tile && districts.has(row.id))
    .map(row => [row.id, districts.get(row.id)]));
  const members = Object.fromEntries(Object.keys(districtsHere).filter(id => groups.has(id)).map(id => [id, groups.get(id)]));
  const data = gzipSync(JSON.stringify({ parts, districts: districtsHere, members }), { level: 9 });
  fs.writeFileSync(path.join(outputDir, tile + '.json.gz'), data);
  bytes += data.length;
  rows += Object.values(parts).reduce((sum, records) => sum + records.length, 0);
}
fs.writeFileSync(path.join(outputDir, 'index.js'), [
  '// Generated by scripts/build-capital-medium-map.mjs from the installed metro package.',
  'export const mediumSourceDigest = ' + JSON.stringify(sourceDigest) + ';',
  'export const capitalWorkTypes = ' + JSON.stringify(capitalWorkTypes) + ';',
  'export const independentPositions = ' + independentPositions + ';',
  'export const mediumTiles = new Set(' + JSON.stringify([...dense.keys()].sort()) + ');',
  '',
].join('\n'));
console.log({ tiles: dense.size, rows, bytes, sourceDigest });
}
