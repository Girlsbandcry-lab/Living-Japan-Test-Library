import { DEFAULT_PEER_PLACE_QUOTA, introducedPlaceIds, normalizePeerPlaceQuotas, peerPlaceCategoryId } from './peer-place-selection.js';
import { canonicalPlaceTypeNode, canonicalPlaceTypePath, resolveCanonicalTypeId } from './place-taxonomy-v3.js';
import {pointSpatialType,pointTypeIndex} from './metro-point-categories.js';
import { effectivePeerQuota, isAdultPeerCategory, isPeerQuotaLocked, peerQuotaOwner, peerSceneSampling } from './peer-quota-profiles.js';
import { placeIntroduction } from './place-metadata.js';
import { chainPlaceIdentity } from './chain-place-names.js';
import { isFavoritePlace, normalizeFavoritePlaceIds } from './place-favorites.js';
import { isHiddenPlace, normalizeHiddenPlaceIds } from './place-hidden.js';
import { boardContainerLevel, isPausedBoardRegion } from './board-region-containers.js';
import { clock } from './material-conditions.js';
import { gregorianPeriods, TIME_SCHEDULES, usesDefaultGregorianPeriods } from './peer-period-profiles.js';
import {authoredGregorianPeriods,gregorianPeriodAt,gregorianPreset} from './gregorian-preset.js';
export { TIME_SCHEDULES, TIME_BAND_LABELS } from './peer-period-profiles.js';

const gregorianNames = new Map(gregorianPeriods.flatMap(([id,name])=>[[name,id],[id,id]]));
const wrapMinutes = value => ((Math.floor(value) % 1440) + 1440) % 1440;
export function extractStoryMinutes(state) {
  const point = state?.clockEndpoint ?? state?.timeRange?.endPoint;
  if (Number.isFinite(point?.minutes)) return wrapMinutes(point.minutes);
  if (Number.isInteger(point?.hour)) return wrapMinutes(point.hour*60 + Number(point.minute || 0));
  if (Number.isFinite(state?.time?.minutes)) return wrapMinutes(state.time.minutes);
  if (Number.isFinite(state?.minutes)) return wrapMinutes(state.minutes);
  if (Number.isInteger(state?.hour)) return wrapMinutes(state.hour*60 + Number(state.minute || 0));
  return null;
}

function during(period,minutes) {
  if (minutes===null) return false;
  const start=clock(period.startTime),end=clock(period.endTime);
  return start!==null && end!==null &&
    (start<=end ? minutes>=start && minutes<=end : minutes>=start || minutes<=end);
}

function peerPeriod(state) {
  if (typeof state === 'number') state = {minutes:state};
  if (typeof state === 'string') state = {periodTag:state};
  if (!state) return null;
  const spec = state.calendarSpec;
  const realmId = state.realmId || spec?.realmId || 'gregorian';
  const point = state.clockEndpoint ?? state.timeRange?.endPoint;
  const minutes = extractStoryMinutes(state);
  if (realmId !== 'gregorian') {
    const periods = spec?.customPeriods || [];
    const explicit = point?.periodId || point?.periodTag || state.periodTag;
    const period = explicit ? periods.find(p=>p.id===explicit) : periods.find(p=>during(p,minutes));
    if(period){
      let band=null;
      if(state.calendarBase!=='free' && !spec.months?.length){
        if(usesDefaultGregorianPeriods(realmId,spec))band=gregorianPeriodAt(minutes)?.id ?? null;
        else {
          const tags=authoredGregorianPeriods(spec);
          const tag=tags.includes(period)?period:tags.find(p=>during(p,minutes));
          if(tag)band=gregorianNames.get(tag.name);
        }
      }
      return {realmId,id:period.id,band};
    }
    if(point?.periodId || !usesDefaultGregorianPeriods(realmId,spec))return null;
  }
  if (state.calendarBase==='free' || spec?.months?.length || spec?.cycleMode && spec.cycleMode!=='gregorian') return null;
  const explicit = gregorianNames.get(point?.periodTag || state.periodTag || (!point?.periodId && point?.period));
  const id=explicit || gregorianPeriodAt(minutes)?.id;
  return id?{realmId:gregorianPreset.realmId,id,band:id}:null;
}

export function storyTimePeriod(state) {
  const period=peerPeriod(state);
  if(!period)return null;
  const rows=period.realmId===gregorianPreset.realmId ? gregorianPreset.periods : state.calendarSpec?.customPeriods;
  return {realmId:period.realmId,id:period.id,name:rows?.find(row=>row.id===period.id)?.name};
}

// A period ID need only be unique within its preset, including when no clock is available.
function periodKey(period) {
  if (!period) return null;
  return period.realmId==='gregorian' ? period.id : JSON.stringify([period.realmId,period.id,period.band]);
}
export function storyTimeBand(storyState) {
  return peerPeriod(storyState)?.band ?? null;
}
export function storyTimeSlot(storyState) {
  return periodKey(peerPeriod(storyState));
}

export function categoryScheduleKey(categoryId) {
  return canonicalPlaceTypeNode(resolveCanonicalTypeId(categoryId))?.schedule;
}
export function categoryTimeWindow(categoryId) {
  return TIME_SCHEDULES[categoryScheduleKey(categoryId)];
}

function timeDelta(categoryId,period,index) {
  if (!period) return 0;
  const type = index?.byId.get(categoryId);
  const path = type?.pathIds || canonicalPlaceTypePath(categoryId);
  for (let i=path.length-1;i>=0;i--) {
    const node = index?.byId.get(path[i]) || canonicalPlaceTypeNode(path[i]);
    const weight = node?.timeWeights?.[period.realmId]?.[period.id];
    if (Number.isFinite(weight)) return weight ? -weight : 0;
  }
  if (!period.band) return 0;
  const inherited = type?.standardId || path.findLast(id=>canonicalPlaceTypeNode(id));
  const weight = categoryTimeWindow(inherited || categoryId)?.weights[period.band];
  return weight ? -weight : 0;
}

// Lower pool ranks are selected first.
export function categoryTimeOfDayDelta(categoryId, timeInput, index) {
  return timeDelta(categoryId,peerPeriod(timeInput),index);
}

function drawSubset(rows, limit, random, weights) {
  if (rows.length <= limit) return rows;
  // Exponential races sample a fixed-size set without replacement. Existing rank tiers always win first.
  if (weights && rows.some(row=>weights.get(row.id) > 1)) {
    const tickets = rows.map(row=>({row,score:-Math.log1p(-random()) / weights.get(row.id)}));
    tickets.sort((a,b)=>a.score-b.score);
    const keep = new Set(tickets.slice(0,limit).map(ticket=>ticket.row.id));
    return rows.filter(row=>keep.has(row.id));
  }
  const shuffled = [...rows];
  for (let i = 0; i < limit; i++) {
    const at = i + Math.floor(random() * (shuffled.length - i));
    [shuffled[i], shuffled[at]] = [shuffled[at], shuffled[i]];
  }
  const selected = new Set(shuffled.slice(0, limit).map(row => row.id));
  return rows.filter(row => selected.has(row.id));
}

export function selectContextualPeerPlaces(rows, {
  quotas,
  favoritePlaceIds,
  hiddenPlaceIds,
  settings,
  internalLimit,
  totalLimit = Infinity,
  introducedOnly = false,
  data = {},
  contentIds,
  usedByCategory,
  boostedCategories,
  secondaryBoostedCategories,
  ignoreCategoryQuotas = false,
  storyState,
  capacityOnly = false,
  cache = {},
  random = Math.random,
} = {}) {
  const amounts = normalizePeerPlaceQuotas(quotas);
  const favorites = new Set(normalizeFavoritePlaceIds(favoritePlaceIds));
  const hidden = new Set(normalizeHiddenPlaceIds(hiddenPlaceIds));
  const categories = new Map();
  const copies = new Map();
  const records = [], candidateIds = [], adultIds = [], unintroducedIds = [];
  const typeIndex = pointTypeIndex(data);
  const quotaOpts = storyState !== undefined ? {storyState,typeIndex} : {typeIndex};
  const quotaSettings = settings || {peerPlaceQuotas:quotas};
  if (introducedOnly) contentIds ??= introducedPlaceIds(data, settings);
  for (const row of rows) {
    if (boardContainerLevel(row.typeId) || isPausedBoardRegion(row,settings) || isHiddenPlace(row, hidden, data)) continue;
    const type = pointSpatialType(row,typeIndex);
    const category = type?.id || (data.isolatedBoardRuntime ? 'other' : peerPlaceCategoryId(row));
    if (isPeerQuotaLocked(category,typeIndex)) continue;
    if (settings && isAdultPeerCategory(category,typeIndex) && !effectivePeerQuota(settings, category, undefined, quotaOpts)) {
      adultIds.push(row.id);
      continue;
    }
    candidateIds.push(row.id);
    const summary = placeIntroduction(row, data).trim();
    const marked = isFavoritePlace(row, favorites, data);
    if (introducedOnly && !marked && !summary && !contentIds.has(row.id)) {
      unintroducedIds.push(row.id);
      continue;
    }
    const brand = chainPlaceIdentity(row, data)?.chainBrand;
    const copy = brand && summary ? JSON.stringify([brand, summary]) : null;
    if (copy) copies.set(copy, (copies.get(copy) || 0) + 1);
    records.push({ row, marked, summary, copy, category, type });
  }
  const boosted = boostedCategories instanceof Set
    ? boostedCategories
    : Array.isArray(boostedCategories)
      ? new Set(boostedCategories)
      : null;
  const secondaryBoosted = secondaryBoostedCategories instanceof Set
    ? secondaryBoostedCategories
    : Array.isArray(secondaryBoostedCategories)
      ? new Set(secondaryBoostedCategories)
      : null;
  const period = !ignoreCategoryQuotas && settings?.placeExpansion?.timeOfDayWeighting !== false
    ? peerPeriod(storyState) : null;
  const slotToken = periodKey(period);
  const deltas = new Map();
  const sampling = peerSceneSampling(settings,typeIndex,{internalLimit,ignoreCategoryQuotas,usedByCategory});
  const ranks = new Map(), poolRanks = new Map(), weights = new Map();
  for (const { row, marked, summary, copy, category, type } of records) {
    const baseRank = marked ? (summary ? 0 : 1) : !summary ? 4 : copy && copies.get(copy) > 1 ? 3 : 2;
    const id = peerQuotaOwner(quotaSettings,category,typeIndex);
    const matches = set => set?.size && (set.has(category) || (type?.pathIds || canonicalPlaceTypePath(category)).some(key=>set.has(key)));
    // 本层有效词已含沿用项，不能再借祖先穿过本层单设或停用。
    const primaryBoost = boosted?.has(category);
    const secBoost = !primaryBoost && matches(secondaryBoosted);
    if (period && !deltas.has(category)) deltas.set(category,timeDelta(category,period,typeIndex));
    let poolRank;
    if (slotToken || secondaryBoosted?.size) {
      // Strict non-overlapping hierarchy:
      // 0..1: ★ Favorites | 2..6: Explicit chat venue intents | 7..11: Night adult boost | 15..26: Period weights
      poolRank = baseRank <= 1
        ? baseRank
        : primaryBoost
          ? 2 + baseRank
          : secBoost
            ? 5 + baseRank
            : 16 + baseRank + (deltas.get(category) || 0);
    } else {
      poolRank = boosted?.size
        ? (primaryBoost ? (baseRank <= 2 ? baseRank : baseRank + 2) : (baseRank <= 1 ? baseRank + 3 : baseRank + 5))
        : baseRank;
    }
    weights.set(row.id, sampling?.weight(category) || 1);
    ranks.set(row.id, baseRank);
    poolRanks.set(row.id, poolRank);
    if (!categories.has(id)) categories.set(id, []);
    categories.get(id).push(row);
  }
  const groups = [...categories].map(([categoryId, candidates]) => ({
    categoryId,
    quota: ignoreCategoryQuotas
      ? (Number.isFinite(totalLimit) ? totalLimit : candidates.length)
      : Math.max(0, (settings
        ? effectivePeerQuota(settings, categoryId, internalLimit, quotaOpts)
        : amounts[categoryId] ?? DEFAULT_PEER_PLACE_QUOTA) - (usedByCategory?.get(categoryId) || 0)),
    candidateIds: candidates.map(row => row.id),
    favoriteIds: candidates.filter(row => ranks.get(row.id) < 2).map(row => row.id),
  }));
  const pools = new Map();
  for (const group of groups) for (const id of sampling?.poolPath(group.categoryId) || []) {
    if (!pools.has(id)) pools.set(id,{id,level:typeIndex.byId.get(id).level,groups:[]});
    pools.get(id).groups.push(group.categoryId);
  }
  // First share the middle folder, then the root, including places attached to a folder directly.
  const orderedPools = [...pools.values()].sort((a,b)=>b.level-a.level);
  for (const pool of orderedPools) pool.remaining = sampling.remaining(pool.id);
  function applyPools(selected,draw) {
    for (const pool of orderedPools) {
      const available = pool.groups.flatMap(id=>selected.get(id));
      if (available.length <= pool.remaining) continue;
      const admitted = new Set(draw(available,pool.remaining));
      for (const id of pool.groups) selected.set(id,selected.get(id).filter(row=>admitted.has(row)));
    }
    return [...selected.values()].flat();
  }
  const capacityRows = new Map(groups.map(g=>[g.categoryId,g.candidateIds.slice(0,g.quota)]));
  const capacity = applyPools(capacityRows,(ids,limit)=>ids.slice(0,limit)).length;
  if (capacityOnly) return capacity;
  const groupTuple = groups.map(group => [group.categoryId, group.quota,
    group.candidateIds.map(id => [id, ranks.get(id),poolRanks.get(id),weights.get(id)]).sort(([a], [b]) => a.localeCompare(b)),
    sampling?.poolPath(group.categoryId).map(id=>[id,sampling.remaining(id)]),
  ]).sort(([a], [b]) => a.localeCompare(b));
  const key = JSON.stringify([totalLimit,sampling?.scene,slotToken,groupTuple]);
  function rankedDraw(candidates, limit, rankMap = ranks) {
    const selected = [];
    const tiers = [...new Set(candidates.map(row => rankMap.get(row.id)))].sort((a, b) => a - b);
    for (const rank of tiers) {
      if (selected.length >= limit) break;
      selected.push(...drawSubset(candidates.filter(row => rankMap.get(row.id) === rank), limit - selected.length, random, sampling ? weights : null));
    }
    return selected;
  }
  let chosen = cache.key === key ? cache.chosen : cache.prediction?.key === key ? cache.prediction.chosen : null;
  if (!chosen) {
    // Sibling categories can share one quota but have different weights for this period.
    const localRanks = period || boosted?.size ? poolRanks : ranks;
    const chosenByType = new Map(groups.map(group => [group.categoryId,rankedDraw(categories.get(group.categoryId), group.quota,localRanks)]));
    const available = applyPools(chosenByType,(entries,limit)=>rankedDraw(entries,limit,poolRanks));
    const retained = new Set(rankedDraw(available, totalLimit, poolRanks).map(row => row.id));
    chosen = Object.fromEntries([...chosenByType].map(([id,rows])=>[id,rows.map(row => row.id).filter(key => retained.has(key))]));
  }
  cache.key = key;
  cache.chosen = chosen;
  const byId = new Map(rows.map(row => [row.id, row]));
  return {
    candidateIds,
    adultIds,
    unintroducedIds,
    capacity,
    rows: Object.values(chosen).flat().sort((a, b) => poolRanks.get(a) - poolRanks.get(b) || ranks.get(a) - ranks.get(b)).map(id => byId.get(id)),
    groups: groups.map(group => ({ ...group, selectedIds: [...chosen[group.categoryId]] })),
  };
}
