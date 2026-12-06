import { overviewSourceDigest } from './capital-map-medium/overview-source.js';
import { mediumSourceDigest, mediumTiles, independentPositions } from './capital-map-medium/index.js';
import { packSha256 } from '../../../src/region-pack-resources.js';

// LJ-R27-OVERVIEW-DIRECTORY: the index only represents the exact sources used by canonical membership.
export function overviewSourceIdentity(index) {
  const view = index.views?.find(row => row.code === 'metro');
  const spec = index.canonicalPlaces;
  if (!view?.sha256 || !spec || index.runtimeSource?.kind !== 'overture') return null;
  const regions = new Set(view.regionCodes);
  const parts = [spec.parts, spec.aliasParts, spec.catalogIndex?.parts, spec.geographicIndex?.parts];
  if (parts.some(group => !group?.length)) return null;
  const identity = [];
  for (const group of parts) {
    const rows = group.filter(part => !part.regionCodes || part.regionCodes.some(code => regions.has(code)));
    if (!rows.length || rows.some(part => !part.sha256)) return null;
    identity.push(rows.map(part => [part.path, part.sha256, part.detailPath, part.bucket, part.regionCodes,
      part.adminNodeIds, Boolean(part.adminCounts)]));
  }
  return JSON.stringify([view.mapPath, view.sha256, view.regionCodes, (index.adminNodes || []).map(row => row.id), identity]);
}

// These samples retain the first ordinary source row of each eight-unit world cell,
// all reviewed introductions, and identities shared with the station stream.
export function createCapitalMediumMap(index, placeMetadata, read) {
  const metro = index.views?.find(view => view.code === 'metro');
  const spatial = index.canonicalPlaces?.spatialIndex;
  const overrides = [placeMetadata?.entities, placeMetadata?.detailLinks].some(table =>
    Object.values(table || {}).some(row => row?.summary || row?.hasSummary));
  if (!metro?.sha256 || !spatial?.parts || overrides) return null;

  let matchingSource, matchingOverview, overviewRequest, positionRequest, directoryRequest;
  const tiles = new Map(), districts = new Map(), members = new Map();
  function checkSource() {
    const regions = new Set(metro.regionCodes);
    const hashes = parts => (parts || []).filter(part =>
      !part.regionCodes || part.regionCodes.some(code => regions.has(code))).map(part => part.sha256);
    const identity = JSON.stringify([metro.sha256, ...hashes(spatial.stationParts), ...hashes(spatial.parts),
      ...hashes(index.canonicalPlaces.geographicIndex?.parts)]);
    return packSha256(new TextEncoder().encode(identity)).then(hash => hash === mediumSourceDigest);
  }
  async function block(part,onFileRead) {
    if (!part.bounds) return null;
    const tile = Math.floor(part.bounds[0]/128) + '_' + Math.floor(part.bounds[1]/128);
    if (!mediumTiles.has(tile) || !(await (matchingSource ||= checkSource()))) return null;
    if (!tiles.has(tile)) {
      onFileRead?.('medium');
      const request = read('data/capital-map-medium/' + tile + '.json.gz',true).then(data => {
        if (tiles.get(tile) !== request) return null;
        for (const [id, district] of Object.entries(data.districts)) districts.set(id,district);
        for (const [id, children] of Object.entries(data.members)) members.set(id,children);
        return new Map(Object.entries(data.parts).map(([path, rows]) => [path,{rows}]));
      }).catch(() => null);
      tiles.set(tile,request);
    }
    return (await tiles.get(tile))?.get(part.path);
  }
  async function overviewTable(name) {
    if (!matchingOverview) {
      const source = overviewSourceIdentity(index);
      matchingOverview = source && packSha256(new TextEncoder().encode(source)).then(hash => hash === overviewSourceDigest);
    }
    if (!await matchingOverview) return null;
    const payload = await read('data/capital-map-medium/' + name + '.json.gz', true);
    return payload.sourceDigest === overviewSourceDigest ? payload : null;
  }
  const overviewFacilities = () => overviewRequest ||= overviewTable('overview-facilities')
    .then(data => data && new Map(Object.entries(data.members))).catch(() => null);
  const placeDirectory = () => directoryRequest ||= overviewTable('place-directory').catch(() => null);
  const overviewMemberPositions = () => positionRequest ||= overviewTable('overview-member-positions').then(data => {
    // LJ-R27-FACILITY-POSITIONS: only materialize requested coordinates, including their original source metadata.
    if (!data) return null;
    return id => {
      const point = data.positions[id];
      if (!Array.isArray(point)) return point;
      const [x,y,longitude,latitude,type] = point;
      return {x,y,longitude,latitude,...data.coordinateTypes[type]};
    };
  }).catch(() => null);
  return { block, districts, members, overviewFacilities, overviewMemberPositions, placeDirectory, independentPointStream: () => independentPositions && (matchingSource ||= checkSource()),
    clear() { tiles.clear(); districts.clear(); members.clear(); matchingOverview = overviewRequest = positionRequest = directoryRequest = undefined; } };
}
