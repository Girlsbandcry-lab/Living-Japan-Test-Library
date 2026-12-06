import { METRO_POINT_CATEGORIES, METRO_POINT_GROUPS, metroPointCategoryIds } from './metro-point-categories.js';
import { MAP_POINT_CATEGORIES, MAP_POINT_GROUPS, mapPointCategoryIds } from './map-point-categories.js';
import { effectivePeerQuota, isAdultPeerCategory, normalizeQuotaValues } from './peer-quota-profiles.js';
import { placeIntroduction } from './place-metadata.js';
import { chainPlaceIdentity } from './chain-place-names.js';
import { isFavoritePlace, normalizeFavoritePlaceIds } from './place-favorites.js';
import { isHiddenPlace, normalizeHiddenPlaceIds } from './place-hidden.js';

// LJ-PEER-QUOTAS-20261102: one concrete category owns each peer quota; category ancestors never inherit it.
export const DEFAULT_PEER_PLACE_QUOTA = 5;
export const PEER_PLACE_CATEGORIES = [
  ...METRO_POINT_CATEGORIES,
  ...MAP_POINT_CATEGORIES.map(row => ({ ...row, layer: 'legacy' })),
];
export const PEER_PLACE_GROUPS = [
  ...METRO_POINT_GROUPS,
  ...MAP_POINT_GROUPS.map(row => ({ ...row, layer: 'legacy' })),
];

export function normalizePeerPlaceQuotas(value) {
  return normalizeQuotaValues(value);
}

const categoryIds = new Set(PEER_PLACE_CATEGORIES.map(row => row.id));
export function peerPlaceCategoryId(row) {
  const specific = row?.typePathIds?.findLast(id => categoryIds.has(id));
  if (specific) return specific;
  const concrete = metroPointCategoryIds(row)[0];
  if (concrete) return concrete;
  if (categoryIds.has(row?.materialTypeId)) return row.materialTypeId;
  if (row?.kind === 'station' || row?.officialRail) return 'in.transport.station';
  return mapPointCategoryIds(row)[0] || 'other';
}

function draw(rows, limit, random) {
  if (rows.length <= limit) return rows;
  const shuffled = [...rows];
  for (let i = 0; i < limit; i++) {
    const at = i + Math.floor(random() * (shuffled.length - i));
    [shuffled[i], shuffled[at]] = [shuffled[at], shuffled[i]];
  }
  const selected = new Set(shuffled.slice(0, limit).map(row => row.id));
  return rows.filter(row => selected.has(row.id));
}

export function introducedPlaceIds(data, settings = {}, textOverrides = {}, saved = {}) {
  const ids = new Set();
  const overrides = {...textOverrides, ...data.personalTextOverrides};
  const branchBodies = new Set(Object.entries(overrides)
    .filter(([key, record]) => key.startsWith('V/') && record.body?.trim())
    .map(([, record]) => record.packageId));
  for (const item of data.packages || []) {
    const id = item.canonicalPlaceId || item.placeId;
    if (!id || item.materialAnchor || item.materialFragmentId || settings.placeSwitches?.[id] === false ||
      settings.layers?.[item.layer] === false || settings.packages?.[item.id] === false ||
      (item.controlGroupIds || []).some(group => settings.groups?.[group] === false)) continue;
    const body = overrides['P/'+item.id]?.body ?? item.body;
    const hasText = body == null
      ? item.hasBody || item.authorBodyRef?.hasText || item.authorBodyRef?.length > 0 || data.runtimeTextManifest?.bodies?.[item.id]
      : Boolean(body.trim());
    if (hasText || branchBodies.has(item.id)) ids.add(id);
  }
  const bodyIds = new Set([...Object.keys(data.placeBodyOverrides || {}), ...Object.keys(saved.placeBodyOverrides || {})]);
  for (const id of bodyIds) {
    const branches = {...data.placeBodyOverrides?.[id], ...saved.placeBodyOverrides?.[id]};
    if (settings.placeSwitches?.[id] !== false && Object.values(branches).some(record => record?.body?.trim())) ids.add(id);
  }
  const sources = [data.authorPlaceExclusiveEntries, data.placeExclusiveEntries, saved.placeExclusiveEntries].filter(Boolean);
  const exclusiveIds = new Set(sources.flatMap(source => Object.keys(source)));
  for (const id of exclusiveIds) {
    const entries = new Map();
    for (const source of sources) for (const entry of Object.values(source[id] || {})) {
      const key = entry.id || entry;
      if (entry.withdrawn) entries.delete(key);
      else if (entry.stateOnly) {
        if (entries.has(key)) entries.set(key, {...entries.get(key), enabled:entry.enabled !== false});
      } else entries.set(key,entry);
    }
    if ([...entries.values()].some(entry => entry.enabled !== false && entry.body?.trim())) ids.add(id);
  }
  return ids;
}

export function selectPeerPlaces(rows, { quotas, favoritePlaceIds, hiddenPlaceIds, settings, internalLimit, totalLimit = Infinity, introducedOnly = false, data = {}, contentIds, usedByCategory, boostedCategories, capacityOnly=false, cache = {}, random = Math.random } = {}) {
  const amounts = normalizePeerPlaceQuotas(quotas), favorites = new Set(normalizeFavoritePlaceIds(favoritePlaceIds));
  const hidden = new Set(normalizeHiddenPlaceIds(hiddenPlaceIds)), categories = new Map(), copies = new Map();
  const records = [], candidateIds=[], adultIds=[], unintroducedIds=[];
  if (introducedOnly) contentIds ??= introducedPlaceIds(data,settings);
  for (const row of rows) {
    if (isHiddenPlace(row, hidden, data)) continue;
    const category=peerPlaceCategoryId(row);
    if(settings && isAdultPeerCategory(category) && !effectivePeerQuota(settings,category)) {adultIds.push(row.id);continue;}
    candidateIds.push(row.id);
    const summary = placeIntroduction(row, data).trim(), marked = isFavoritePlace(row, favorites, data);
    if (introducedOnly && !marked && !summary && !contentIds.has(row.id)) {unintroducedIds.push(row.id);continue;}
    const brand = chainPlaceIdentity(row, data)?.chainBrand;
    const copy = brand && summary ? JSON.stringify([brand, summary]) : null;
    if (copy) copies.set(copy, (copies.get(copy) || 0) + 1);
    records.push({ row, marked, summary, copy });
  }
  const boosted = boostedCategories instanceof Set ? boostedCategories : Array.isArray(boostedCategories) ? new Set(boostedCategories) : null;
  function isBoostedCategory(id) {
    if (!boosted?.size) return false;
    while (id) {
      if (boosted.has(id)) return true;
      const end = id.lastIndexOf('.');
      if (end < 0) break;
      id = id.slice(0,end);
    }
    return false;
  }
  const ranks = new Map(), poolRanks = new Map();
  for (const { row, marked, summary, copy } of records) {
    const baseRank = marked ? (summary ? 0 : 1) : !summary ? 4 : copy && copies.get(copy) > 1 ? 3 : 2;
    const id = peerPlaceCategoryId(row);
    const catBoost = isBoostedCategory(id);
    // Relative priority boost across categories when competing for totalLimit, while preserving per-category quotas.
    const poolRank = catBoost ? (baseRank <= 2 ? baseRank : baseRank + 2)
      : (baseRank <= 1 ? baseRank + 3 : baseRank + 5);
    ranks.set(row.id, baseRank);
    poolRanks.set(row.id, boosted?.size ? poolRank : baseRank);
    if (!categories.has(id)) categories.set(id, []);
    categories.get(id).push(row);
  }
  const maxPoolRank = boosted?.size ? 9 : 4;
  const groups = [...categories].map(([categoryId, candidates]) => ({
    categoryId, quota: Math.max(0,(settings ? effectivePeerQuota(settings, categoryId, internalLimit) : amounts[categoryId] ?? DEFAULT_PEER_PLACE_QUOTA) - (usedByCategory?.get(categoryId) || 0)),
    candidateIds: candidates.map(row => row.id), favoriteIds: candidates.filter(row => ranks.get(row.id) < 2).map(row => row.id),
  }));
  if(capacityOnly)return groups.reduce((total,group)=>total+Math.min(group.quota,group.candidateIds.length),0);
  const boostKey = boosted?.size ? [...boosted].sort() : null;
  const key = JSON.stringify([totalLimit, boostKey, groups.map(group => [group.categoryId, group.quota,
    group.candidateIds.map(id => [id, ranks.get(id)]).sort(([a], [b]) => a.localeCompare(b))
  ]).sort(([a], [b]) => a.localeCompare(b))]);
  function rankedDraw(candidates, limit, rankMap = ranks, maxRank = 4) {
    const selected = [];
    for (let rank = 0; rank <= maxRank && selected.length < limit; rank++) {
      selected.push(...draw(candidates.filter(row => rankMap.get(row.id) === rank), limit - selected.length, random));
    }
    return selected;
  }
  let chosen = cache.key === key ? cache.chosen : cache.prediction?.key === key ? cache.prediction.chosen : null;
  if (!chosen) {
    const chosenByType = groups.map(group => rankedDraw(categories.get(group.categoryId), group.quota, ranks, 4));
    const retained = new Set(rankedDraw(chosenByType.flat(), totalLimit, poolRanks, maxPoolRank).map(row => row.id));
    chosen = Object.fromEntries(groups.map((group, index) => [group.categoryId, chosenByType[index].map(row => row.id).filter(id => retained.has(id))]));
  }
  cache.key = key; cache.chosen = chosen;
  const byId = new Map(rows.map(row => [row.id, row]));
  return { candidateIds, adultIds, unintroducedIds, rows: Object.values(chosen).flat().sort((a,b) => poolRanks.get(a) - poolRanks.get(b) || ranks.get(a) - ranks.get(b)).map(id => byId.get(id)),
    groups: groups.map(group => ({ ...group, selectedIds: [...chosen[group.categoryId]] })) };
}
