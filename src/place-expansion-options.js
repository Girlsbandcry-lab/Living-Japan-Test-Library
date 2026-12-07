import {surfaceNameOf} from './place-surface-names.js';
import { resolveCanonicalTypeId } from './place-taxonomy-v3.js';

// LJ-R8-QUOTAS: the same limits apply to stored profiles and visible inputs.
export const expansionCountLimits = {
  grandparentPeerLimit: 30, grandparentPeerSummaries: 15, parentPeerLimit: 40, parentPeerSummaries: 20, memberPerCategory: 20, memberLimit: 60, peerLimit: 60,
  memberSummaries: 30, peerSummaries: 30,
};
export function clampPlaceCount(value, maximum, fallback = 0) {
  if (value == null || typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return fallback;
  const number = Number(value);
  return Number.isNaN(number) ? fallback : Math.min(maximum, Math.max(0, Math.trunc(number)));
}

// LJ-R22-SPATIAL: each displayed generation owns its sibling quota and introduction budget.
export const expansionDefaults = {
  grandparentEnabled: true, grandparentSummary: true, grandparentPeersEnabled: false,
  grandparentPeerLimit: 6, grandparentPeerSummaries: 2, outerAreaEnabled: false,
  parentEnabled: true, parentSummary: true, parentPeersEnabled: false, parentPeerLimit: 8, parentPeerSummaries: 3,
  currentSummary: 'withoutBody', peers: true, peerLimit: 15, peerSummaries: 6, containerPeers: false,
  members: 'all', memberPerCategory: 4, memberLimit: 24, memberSummaries: 8, memberSceneQuotas: false,
  onlyIntroducedOrFavorite: false, timeOfDayWeighting: true,
};
export const summaryLimits = {
  grandparentPeerSummaries: 'grandparentPeerLimit', parentPeerSummaries: 'parentPeerLimit',
  peerSummaries: 'peerLimit', memberSummaries: 'memberLimit',
};
export function normalizePlaceExpansion(input = {}) {
  const value = input || {}, result = { ...expansionDefaults };
  for (const key of Object.keys(expansionDefaults)) {
    if (typeof result[key] === 'boolean' && typeof value[key] === 'boolean') result[key] = value[key];
  }
  if (['always','withoutBody','off'].includes(value.currentSummary)) result.currentSummary = value.currentSummary;
  if (['all','areas','off'].includes(value.members)) result.members = value.members;
  for (const [key, maximum] of Object.entries(expansionCountLimits)) result[key] = clampPlaceCount(value[key], maximum, result[key]);
  for (const [summary, limit] of Object.entries(summaryLimits)) result[summary] = Math.min(result[summary], result[limit]);
  return result;
}

// A physical floor sits inside its building and does not consume a spatial generation.
export function logicalRelatives(subject, adjacent, transparent = isFloorSection) {
  const seen = new Set([subject.id]), result = [], pending = [...adjacent(subject)];
  for (let index = 0; index < pending.length; index++) {
    const row = pending[index];
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    if (transparent(row)) pending.push(...adjacent(row));
    else result.push(row);
  }
  return result;
}
export const isStreetArea = row => Boolean(row?.livingAreaRole || ['street','neighborhood'].includes(row?.kind));
export const isAreaBoundary = row => isStreetArea(row) || ['area','life_area'].includes(row?.kind);
export const isBuilding = row => ['station','facility','facility_section'].includes(row?.kind);
export const isPlaceContainer = row => isStreetArea(row) || row?.kind === 'station' || row?.childCount > 0 || row?.related?.some(edge => edge.kind === 'contains');
// LJ-R30-NEARBY-KINDS: this switch follows the place's identity, independently of its registered children.
const nearbyFacilityTypes = new Set([
  'in.transport.rail-station.mega-terminal',
  'in.transport.rail-station.commuter-station',
  'in.transport.rail-station.subway-concourse',
  'in.transport.rail-station.unmanned-station',
  'in.complex-amenities.mall-building.ekibiru',
  'in.complex-amenities.mall-building.shopping-mall',
  'in.complex-amenities.mall-building.department-store',
  'in.complex-amenities.mall-building.outlet-mall',
  'in.complex-amenities.mall-building.fashion-building',
]);
export function nearbyPlacesEnabled(row, options) {
  const type = row.typeId || row.materialTypeId || row.classificationId || row.typePathIds?.at(-1);
  const controlled = isStreetArea(row) || row.kind === 'station' || row.officialRail || nearbyFacilityTypes.has(type);
  return options.peers && (!controlled || options.containerPeers);
}
const outdoorParkOrCampusExact = new Set([
  'in.culture-leisure.zoo-theme-tower.zoo',
  'in.culture-leisure.zoo-theme-tower.botanical-garden',
  'in.culture-leisure.zoo-theme-tower.theme-park',
  'in.education.nursery-elementary.elem-school',
  'in.education.middle-high.middle-high-school',
  'in.education.university-vocational.university-campus',
  'ex.historic-sando.castle-heritage.tenshu-castle-park',
  'ex.historic-sando.castle-heritage.palace-villa-heritage',
]);
export function isParkOrCampusArea(row) {
  const types = [row?.typeId, row?.materialTypeId, row?.classificationId, ...(row?.typePathIds || [])];
  for (const raw of types) {
    if (typeof raw !== 'string' || !raw) continue;
    if (raw === '园' || (row?.kind === 'facility' && (raw === '大' || raw === '校'))) return true;
    const canon = resolveCanonicalTypeId(raw) || raw;
    if (canon === 'ex.parks-gardens' || canon.startsWith('ex.parks-gardens.') || outdoorParkOrCampusExact.has(canon)) return true;
  }
  return false;
}
export function expandInternalPlaces(row, options) {
  return options.members !== 'off' && (isStreetArea(row) || isParkOrCampusArea(row) || options.members === 'all' && isPlaceContainer(row));
}
const floorToken=/(?:(?:地下|地上|[负負B])?[一二三四五六七八九十百\d]+[楼樓层層阶階F]|(?:B|地下)\d+)(?:[东東西南北][区區])?/iu;
const floorOnly=new RegExp('^(?:'+floorToken.source+')$','iu');
const namedFloor=new RegExp('^(.+?)\\s*('+floorToken.source+')$','iu');
export function isFloorSection(row) {
  return row?.kind === 'floor' || floorOnly.test(String(row?.name || '').normalize('NFKC').trim());
}

// LJ-R30-NAMED-FLOOR: only shorten a floor when its actual building chain accounts for its entire name.
export function namedFloorParts(row) {
  if (!['floor','facility','facility_section'].includes(row?.kind)) return null;
  const name=surfaceNameOf(row).normalize('NFKC');
  if (isFloorSection({name})) return null;
  const match=namedFloor.exec(name);
  return match && {prefix:match[1].trim(),level:match[2]};
}

export function matchingFloorLevel(parts,parent,grandparent) {
  if (!parts || !parent) return '';
  const compact=text=>text.normalize('NFKC').toLowerCase().replace(/\s+/gu,'');
  const prefix=compact(parts.prefix), near=compact(surfaceNameOf(parent));
  if (!near || !prefix) return '';
  if (prefix===near) return parts.level;
  const upper=compact(surfaceNameOf(grandparent));
  if (!upper || !prefix.startsWith(upper)) return '';
  let common=0;
  while(common<near.length && near[common]===upper[common])common++;
  const qualifier=near.slice(common);
  return qualifier && prefix===upper+qualifier ? parts.level : '';
}

export function isSpatialShell(row,hasContent) {
  if (!row || isAreaBoundary(row)) return false;
  const structural = isFloorSection(row) || row.technicalShell || ['technical_shell','wrapper'].includes(row.kind) ||
    !surfaceNameOf(row) && (isBuilding(row) || isPlaceContainer(row));
  if (!structural) return false;
  return !(hasContent ?? (row.summary?.trim() || row.hasSummary || row.body?.trim() || row.hasBody || row.packageIds?.length ||
    row.exclusiveEntries?.some(entry=>entry.enabled!==false && entry.body?.trim())));
}
