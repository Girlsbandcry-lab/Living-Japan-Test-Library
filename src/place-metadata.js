// LJ-PLACE-METADATA-01: reviewed identity mappings share source summaries, one name and complete triggers.
import { placeIdentityIds, personalPlaceRecord, canonicalPlaceContext } from './place-identities.js';
import { presentStation, isRailStation } from './station-presentation.js';
import { presentMetroPurpose } from './metro-purpose-presentation.js';
import { applyMetroName } from './metro-names.js';
import { chainPlaceTriggers, withoutChainBrands } from './chain-place-names.js';
import { pointSpatialType, pointTypeIndex } from './metro-point-categories.js';
import { isLivingBeltType } from './spatial-place-types.js';
import { MAP_POINT_CATEGORIES } from './map-point-categories.js';
import { applyPlaceEdit, placeEditRecord } from './place-edits.js';
import { completePlaceNames, registeredAliasesOf, surfaceNameOf, usesSurfaceNames } from './place-surface-names.js';
const unique = values => [...new Set(values.filter(Boolean))];

export function applyPlaceMetadata(data, metadata) {
  const names = { ...metadata.names }, packageNames = { ...metadata.packageNames }, groupNames = {};
  const places = new Map(data.places.map(place => [place.placeId, place]));
  for (const [id, translation] of Object.entries(data.placePresentation?.translations || {})) {
    if (['existing_common_name', 'existing_full_name'].includes(translation.translationKind)) names[id] = translation.zh;
  }
  for (const [id, entry] of Object.entries(metadata.entities || {})) if (entry.displayName) names[id] = entry.displayName;
  for (const [id, entry] of Object.entries(metadata.detailLinks || {})) if (entry.displayName) names[id] = entry.displayName;
  for (const item of data.packages) {
    if (item.placeKind === 'station' && item.fullTriggers?.includes(item.displayName)) names[item.placeId] ||= item.displayName;
    if (names[item.placeId] && item.displayName === places.get(item.placeId)?.label) packageNames[item.id] ||= names[item.placeId];
  }
  for (const place of data.places) if (names[place.placeId]) for (const id of place.controlGroupIds || []) {
    const group = data.controlGroups.find(value => value.controlGroupId === id);
    if (group?.label === place.label) groupNames[id] = names[place.placeId];
  }
  const additions = new Map();
  for (const item of metadata.fullTriggerAdditions || []) for (const id of item.packageIds) {
    const target = data.packages.find(value => value.id === id && value.placeId === item.placeId);
    if (target) additions.set(id, unique([...(additions.get(id) || []), item.name]));
  }
  return {
    ...data, placeMetadata: { ...metadata, names, packageNames, groupNames },
    packages: data.packages.map(item => {
      const triggers = additions.get(item.id);
      return triggers ? { ...item, fullTriggers: unique([...(item.fullTriggers || []), ...triggers]) } : item;
    }),
  };
}

export const packageDisplayName = (item, data) => {
  const edit = placeEditRecord({ id: item?.canonicalPlaceId || item?.placeId }, data);
  if (Object.hasOwn(edit?.fields || {}, 'name')) return edit.fields.name || canonicalPlaceContext(item?.placeId,data)?.name || item?.displayName;
  return data.placeMetadata?.packageNames?.[item?.id] || item?.displayName;
};

// LJ-EXPLICIT-DETAIL-LINKS-20261031: only reviewed package IDs attach; source and canonical identities stay separate.
export function placeDetailPackageIds(entity, data = {}) {
  const packages = new Set((data.packages || []).map(item => item.id));
  return unique(placeIdentityIds(entity, data).flatMap(id => data.placeMetadata?.detailLinks?.[id]?.packageIds || [])).filter(id => packages.has(id));
}

// LJ-PLACE-INTRODUCTION-20261030: independent introductions never fall back to named-place detail bodies.
export function placeIntroduction(entity, data = {}) {
  if (!entity) return '';
  const edit = placeEditRecord(entity, data);
  if (edit && Object.hasOwn(edit.fields, 'summary')) return edit.fields.summary;
  const ids = placeIdentityIds(entity, data), saved = personalPlaceRecord(entity, data, 'summary');
  if (saved) return typeof saved.summary === 'string' ? saved.summary : '';
  for (const id of ids) {
    const summary = data.placeMetadata?.entities?.[id]?.summary;
    if (typeof summary === 'string') return summary;
  }
  return typeof entity.summary === 'string' ? entity.summary : '';
}

export function shortPlaceIntroduction(text) {
  const sentence = String(text || '').split(/[。！？!?\r\n]/u, 1)[0].replace(/\s+/gu, ' ').trim();
  const chars = Array.from(sentence);
  return chars.length <= 30 ? sentence : chars.slice(0, 29).join('').replace(/[，、；：,;:]$/u, '') + '…';
}

// LJ-QUEUE-2.4: use the live board's expansion label wherever a place type reaches a story prompt.
const referenceTypeLabels = new Map(MAP_POINT_CATEGORIES.map(({ id, label }) => [id, label]));
function storedTypeLabels(row) {
  return [row.displayType,row.subtype,row.type,row.peer?.type]
    .filter(value => typeof value === 'string' && value.trim()).map(value => value.trim());
}

export function placeReferenceCategory(row, data) {
  // LJ-PLACE-UNASSIGNED · 分类清空或来源停用都不借同名签，仅无编号的历史描述按名称查。
  if (row.typeId === '') return null;
  const index = pointTypeIndex(data);
  const category = pointSpatialType(row,index);
  if (category || row.typeId || row.materialTypeId || row.classificationId || row.peer?.materialTypeId ||
      row.typePathIds?.length || row.peer?.typePathIds?.length) return category;
  return storedTypeLabels(row).map(label => index.byName.get(label)).find(Boolean);
}

function carriesBeltType(row) {
  return isLivingBeltType(row.typeId) || isLivingBeltType(row.materialTypeId) || isLivingBeltType(row.classificationId) ||
    isLivingBeltType(row.peer?.materialTypeId) || (row.typePathIds || row.peer?.typePathIds || []).some(isLivingBeltType);
}

export function isLivingBeltReference(row, data) {
  const role = row.livingAreaRole || row.peer?.livingAreaRole;
  return role === 'large' || role === 'small' || row.kind === 'life_area' || carriesBeltType(row) ||
    placeReferenceCategory(row,data)?.groupId === 'EX_C000001';
}

export function placeReferenceType(row, data) {
  const category = placeReferenceCategory(row,data);
  if (category) return category.effectiveExpansionTag;
  if (carriesBeltType(row)) return '';
  const index = pointTypeIndex(data);
  return storedTypeLabels(row).find(label => row.typeId === '' || !index.byName.has(label)) || referenceTypeLabels.get(row.categoryCode) ||
    (row.livingAreaRole === 'small' ? '周边街圈' : row.livingAreaRole === 'large' ? '大片区' : '地点');
}

export function formatPlaceReference(row, introduction, data, prose = text=>text) {
  const name = row.name || row.label;
  const summary = String(introduction || '').trim();
  if (summary) return name + '：' + prose(summary);
  return isLivingBeltReference(row,data) ? name : name + '（' + prose(placeReferenceType(row,data)) + '）';
}

function presentCatalogEntityMetadata(entity, data) {
  if (!entity) return entity;
  entity = presentMetroPurpose(presentStation(entity, data));
  const metadata = data.placeMetadata;
  if (!metadata) return entity;
  // LJ-SOURCE-INTRODUCTIONS-20261031: explicit source identities share presentation; body packages remain separate.
  const ids = placeIdentityIds(entity, data), entries = ids.flatMap(id => [metadata.entities?.[id], metadata.detailLinks?.[id]]).filter(Boolean);
  const entry = entries.find(row => typeof row.summary === 'string');
  const name = usesSurfaceNames(entity) ? surfaceNameOf(entity) : isRailStation(entity) ? entity.name : withoutChainBrands(entity, ids.map(id => metadata.names?.[id] || metadata.entities?.[id]?.displayName || metadata.detailLinks?.[id]?.displayName))[0] || entity.name;
  if (!entries.length && name === entity.name) return entity;
  const rawOrig = typeof entity.originalName === 'string' ? entity.originalName.trim() : '';
  const originalName = rawOrig && rawOrig !== name ? rawOrig : '';
  const linkedPackages = placeDetailPackageIds(entity, data);
  const names = usesSurfaceNames(entity)
    ? { name, ...(originalName ? { originalName } : {}) }
    : { name, ...(originalName ? { originalName } : {}), aliases: unique([...(entity.aliases || []), ...entries.flatMap(row => row.aliases || [])]).filter(a => a !== name && a !== originalName),
      fullNames: unique([...(entity.fullNames || []), ...entries.flatMap(row => row.fullNames || [])]) };
  return { ...entity, ...names,
    ...(entry ? { summary: entry.summary } : {}),
    ...(entries.some(row => row.hasSummary || typeof row.summary === 'string' && row.summary.trim()) ? { hasSummary: true } : {}),
    ...(linkedPackages.length ? { packageIds: unique([...(entity.packageIds || []), ...linkedPackages]),
      ...(data.packages.some(item => linkedPackages.includes(item.id) && !item.materialFragmentId && !item.materialAnchor && (item.hasBody || String(item.body || '').trim())) ? { bodyStatus: 'builtin' } : {}),
    } : {}),
  };
}

export function presentCatalogEntity(entity, data) {
  const row = applyPlaceEdit(applyMetroName(presentCatalogEntityMetadata(entity, data)), data);
  const name = row?.typeId && pointTypeIndex(data).byId.get(row.typeId)?.name;
  return name && name !== row.type ? {...row, type:name} : row;
}

export function placeIdentityInfo(entity, item, data) {
  if (usesSurfaceNames(entity)) {
    const surface = surfaceNameOf(entity), orig = typeof entity.originalName === 'string' ? entity.originalName.trim() : '';
    return { originalName: orig && orig !== surface ? orig : '', aliases: registeredAliasesOf(entity), fullTriggers: completePlaceNames(entity), sourceName: '' };
  }
  const ids = new Set(placeIdentityIds(entity, data));
  const entries = [...ids].flatMap(id => [data.placeMetadata?.entities?.[id], data.placeMetadata?.detailLinks?.[id]]).filter(Boolean);
  const place = (data.places || []).find(value => ids.has(value.placeId));
  const stationId = place?.railStationId || data.stationAdministration?.stations?.find(value => value.legacyStationIds?.includes(place?.stationId || place?.mapStationId))?.railStationId;
  const metropolitan = ['11', '12', '13', '14'].includes(entity.regionCode);
  const candOrig = metropolitan ? entity.originalName || entity.originalNames?.[0] || '' : entity.originalName || '';
  const originalName = candOrig && candOrig !== entity.name ? candOrig : '';
  const aliases = unique([...(entity.aliases || []), ...(place?.aliases || []),
    ...((data.placeNameAliases?.objects || {})[place?.sourceObjectId] || []),
    ...((data.placeNameAliases?.stations || {})[stationId] || []),
    ...(item?.aliasTriggers || []), ...entries.flatMap(row => row.aliases || []),
    ...(metropolitan ? [...(entity.originalNames || []), originalName, ...(entity.fullNames || []), ...(entity.searchAliases || []), entity.activationName, item?.displayName, ...(item?.fullTriggers || [])] : []),
  ]).filter(name => name !== (metropolitan ? entity.name : originalName));
  const linkedPackages = new Set([...(entity.packageIds || []), ...placeDetailPackageIds(entity, data)]);
  const packages = item ? [item] : (data.packages || []).filter(value => ids.has(value.placeId) || linkedPackages.has(value.id));
  const source = entries.find(row => row.sourceName);
  const edit = placeEditRecord(entity, data);
  const fullTriggers = Object.hasOwn(edit?.fields || {}, 'fullNames') && !(entity.builtinStationLocked ?? isRailStation(entity)) ? [...edit.fields.fullNames] : chainPlaceTriggers(entity, unique([...packages.flatMap(value => value.fullTriggers || []), ...(metropolitan ? [entity.activationName, ...(entity.fullNames || [])] : [])]));
  return { originalName, aliases: metropolitan ? unique([...aliases, ...fullTriggers]).filter(name => name !== entity.name) : aliases, sourceName: source?.sourceName || '', fullTriggers };
}
