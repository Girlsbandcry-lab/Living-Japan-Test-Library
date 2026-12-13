import { EX_PLACE_TAXONOMY_V3, IN_PLACE_TAXONOMY_V3, canonicalPlaceTypeNode, reconcileCanonicalPlaceTaxonomy } from './place-taxonomy-v3.js';
import { createSmartTextScanner, foldSmartKey } from './smart-name-folding.js';
import { extractLivingAreaStems } from './living-area-stems.js';
import { placeCategoryPath, unpackCategoryItem } from './place-category-search.js';
import {displayPlaceName,placeQueryIntent,registerAdministrativeName} from './place-ranking.js';
import { archivedOnlyPlaceName, searchableFullPlaceNames, storedPlaceNames, usesSurfaceNames, surfaceNameOf, registeredAliasesOf } from './place-surface-names.js';
import { getIdentityOverride, identityOverrides, sanitizeIdentity } from './place-identity-overrides.js';
import { displayRepresentativeId, isSecondaryDisplayPoint, augmentDisplayRepresentative, secondaryDisplayDetailPaths, isHiddenAggregateDisplayPoint } from './place-display-representatives.js';
import { isRetiredLivingArea } from './living-area-retirement.js';
import { metroPurposeType } from './metro-purpose-presentation.js';
import { createSearchResultItem } from './search-result.js';
import { normalizeSearchText as normalized, tokenizeSearchQuery, prepareSearchFields, matchesPreparedSearchFields,canMatchOwn,isLivingAreaSearchParent } from './search-text.js';
import { createSearchCandidateLookup, searchVocabularyKey } from './search-candidate-index.js';
import { parseShortPlaceIdQuery } from './place-numbers.js';
// LJ-CANONICAL-CATALOG-20261030: one writing place per row; original source IDs stay resolvable.
const hiddenDisplayRow = row => isRetiredLivingArea(row) || isSecondaryDisplayPoint(row) || isHiddenAggregateDisplayPoint(row);
const secondaryPaths = new Set(secondaryDisplayDetailPaths);
const sources = row => [...new Set([row.id, ...(row.sourceIds || []), row.legacyPlaceId].filter(Boolean))];
const rail = row => row.type === '车站' || ['train_station', 'light_rail_and_subway_station'].includes(row.subtype);
const intersects = (a, b) => !a || !b || !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]);
const coordinate = value => Array.isArray(value) ? { longitude: value[0], latitude: value[1] } : value;
const searchBatchSize=16;

export function canonicalAliasBucket(id) {
  let hash = 2166136261;
  for (const byte of new TextEncoder().encode(String(id))) hash = Math.imul(hash ^ byte, 16777619);
  return (hash >>> 0) & 255;
}

export function placeDistanceMeters(left, right) {
  const a = coordinate(left?.coordinates), b = coordinate(right?.coordinates);
  if (![a?.longitude, a?.latitude, b?.longitude, b?.latitude].every(Number.isFinite)) return Infinity;
  const rad = Math.PI / 180, lat = (b.latitude - a.latitude) * rad, lon = (b.longitude - a.longitude) * rad;
  const h = Math.sin(lat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(lon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

export function createCanonicalPlaces({ index, read, chunkFor, project, present = entity => entity, searchPresentation, mediumMap, districtStore }) {
  const overture = index.runtimeSource?.kind === 'overture';
  const unassignedId = index.identityScheme?.unassignedId || 'browse:unassigned';
  const legacyOverrides = overture ? [] : identityOverrides;
  const overrideFor = overture ? () => null : getIdentityOverride;
  const displayId = overture ? id => id : displayRepresentativeId;
  const spec = index.canonicalPlaces, cache = new Map(), pending = new Map(), summaries = new Map();
  // LJ-LIGHT-CATALOG-20261030: search and page references do not scan complete source records.
  const lightweight = spec.catalogIndex, lightCache = new Map();
  const lightParts = lightweight?.parts || [], lightPaths = new Map(lightParts.map(part => [part.path, part]));
  // LJ-COMPLETE-PLACE-SEARCH-20261118: indexed rows are candidates; scoped matching and personal results retain their usual owners.
  const lookupCandidates = overture && lightweight && spec.searchIndex && createSearchCandidateLookup({
    spec: spec.searchIndex, read, lightParts, index, presentationKey: searchPresentation
  });
  const byDetailPath = new Map(lightParts.map((part, number) => [part.detailPath, number]));
  // LJ-SPATIAL-INDEX-20261030: maps and nearby read bounded spatial rows; detail mode reads stations only.
  const spatial = spec.spatialIndex, spatialCache = new Map(), stationCache = new Map();
  const areaPaths = new Map((spec.livingAreaIndex?.parts || []).map(part => [part.path, part])), areaCache = new Map();
  const spatialPaths = new Map((spatial?.parts || []).map(part => [part.path, part]));
  const stationPaths = new Map((spatial?.stationParts || []).map(part => [part.path, part]));
  const admin = new Map((index.adminNodes || []).map(row => [row.id, row]));
  // LJ-ADMIN-IDENTITY-20261119: administrative IDs cannot be canonical point rows.
  const excludePlaceRow = row => admin.has(row.id) || hiddenDisplayRow(row);
  const categories = new Map([...IN_PLACE_TAXONOMY_V3, ...EX_PLACE_TAXONOMY_V3, ...(spec.categories || [])].map(row => [row.id, row]));
  const categoryTerms=[...categories.values(),...(spec.categorySearchIndex?.categories||[])].map(c=>({id:c.id,fields:prepareSearchFields([c.name,...(c.typeNames||[])])}));
  const typeWords=[...new Set(categoryTerms.flatMap(c=>c.fields))];
  const geographicParts = spec.geographicIndex?.parts || [], geographicLoads = new Map();
  const districtIndex = overture && geographicParts.length > 0 && geographicParts.every(part => Array.isArray(part.adminNodeIds) && part.adminCounts);
  const parentNames = new Map(), geographicContexts = new Map(), administrativeNames = new Map();
  const districtParts = new Map();
  if (districtIndex) for (const part of geographicParts) for (const id of part.adminNodeIds) {
    if (!districtParts.has(id)) districtParts.set(id, []);
    districtParts.get(id).push(part);
  }
  let searchDocuments = new WeakMap();
  const nameFields = row => usesSurfaceNames(row) || spec.nameSurfaceVersion===1 ? [surfaceNameOf(row), ...registeredAliasesOf(row)] : [row?.name, row?.label, row?.nameJa, row?.shortName, row?.activationName,
    ...(row?.aliases || []), ...searchableFullPlaceNames(row), ...(row?.searchAliases || []), ...(row?.chainSearchOnlyNames || [])].filter(Boolean);
  const aliasParts = new Map();
  const activationParts = new Map((spec.activationIndex?.parts || []).map(part => [part.prefix, part]));
  const activationCache = new Map();
  const declaredNamesByMode = new WeakMap();
  for (const part of spec.aliasParts || []) { const key=Number(part.bucket); if(!aliasParts.has(key)) aliasParts.set(key,[]); aliasParts.get(key).push(part); }
  const check = signal => { if (signal?.aborted) { const error = new Error('Search superseded'); error.name = 'AbortError'; throw error; } };
  const scanYield = signal => {
    let deadline = performance.now() + 10;
    return async () => {
      check(signal);
      if (!signal || performance.now() < deadline) return;
      await new Promise(resolve => setTimeout(resolve, 0)); check(signal);
      deadline = performance.now() + 10;
    };
  };
  async function block(path,onFileRead) {
    if (districtStore?.has(path)) return districtStore.readTable(path,onFileRead);
    const target = lightPaths.has(path) ? lightCache : spatialPaths.has(path) ? spatialCache : stationPaths.has(path) ? stationCache : areaPaths.has(path) ? areaCache : cache;
    if (target.has(path)) { const entry = target.get(path); target.delete(path); target.set(path, entry); return entry.value; }
    if (!pending.has(path)) onFileRead?.('spatial');
    if (!pending.has(path)) pending.set(path, read(path).then(rawValue => {
      const value = Array.isArray(rawValue?.rows) && rawValue.rows[0] && typeof rawValue.rows[0] === 'object' && !Array.isArray(rawValue.rows[0])
        ? { ...rawValue, rows: rawValue.rows.map(reconcileCanonicalPlaceTaxonomy) }
        : rawValue;
      const bytes = (lightPaths.get(path) || spatialPaths.get(path) || stationPaths.get(path) || areaPaths.get(path))?.jsonBytes || 0;
      target.set(path, { value, bytes });
      if (target === cache) { while (target.size > 8) target.delete(target.keys().next().value); }
      else {
        const budget = (target === lightCache ? 64 : target === spatialCache ? 32 : 8) * 1024 * 1024;
        let total = [...target.values()].reduce((sum, entry) => sum + entry.bytes, 0);
        while (target.size > 1 && (target.size > 256 || total > budget)) { const key = target.keys().next().value; total -= target.get(key).bytes; target.delete(key); }
      }
      return value;
    }).finally(() => pending.delete(path)));
    return pending.get(path);
  }
  let hydratedRows = new WeakMap();
  function hydrate(row, indexOnly = false) {
    const saved = districtStore && hydratedRows.get(row);
    if (saved?.[Number(indexOnly)]) return saved[Number(indexOnly)];
    const original = row;
    row = reconcileCanonicalPlaceTaxonomy(row);
    row = displayPlaceName(sanitizeIdentity(augmentDisplayRepresentative(row)));
    if (usesSurfaceNames(row)) {
      const category = categories.get(row.typePathIds?.at(-1));
      if (category?.name) row = { ...row, displayType: category.name };
    }
    const node = admin.get(row.adminNodeId), path = row.adminPath?.length ? row.adminPath : node ? [...(node.adminPath || []), node.id] : [];
    const result = present({ ...row, ...(indexOnly ? { canonicalIndexOnly: true } : {}), aliases: row.aliases || [], allSourceIds: sources(row), canonicalPlace: true,
      adminPath: path, adminNodes: path.map(id => admin.get(id)).filter(Boolean).map(node => ({ ...node, label: node.label || node.name })),
      packageIds: row.packageIds || [], bodyStatus: row.bodyStatus || 'empty' });
    if (districtStore) {
      const values = saved || [];
      values[Number(indexOnly)] = result;
      hydratedRows.set(original,values);
    }
    return result;
  }
  function partsFor({ regionCode, adminNodeId, bounds, directoryPaths } = {}, parts = spec.parts) {
    const directoryFiles = directoryPaths && parts === lightParts ? new Set(directoryPaths) : null;
    const code = regionCode == null ? '00' : String(regionCode).padStart(2, '0');
    const view = [...(index.views || []), ...(index.regions || [])].find(region => region.code === code);
    const codes = new Set(view?.regionCodes || [code]);
    return parts.filter(part => (!directoryFiles || directoryFiles.has(part.path)) && (code === '00' || !part.regionCodes || part.regionCodes.some(code => codes.has(code))) &&
      (!adminNodeId || !part.adminNodeIds || (adminNodeId === unassignedId ? part.regionCodes?.includes('00') : part.adminNodeIds.includes(adminNodeId))) && intersects(part.bounds, bounds));
  }
  function overrideMatches(row, options = {}) {
    if (index.packageMode && !index.activeRegionCodes.includes(row.regionCode)) return false;
    const code = options.regionCode == null ? '00' : String(options.regionCode).padStart(2, '0');
    const view = [...(index.views || []), ...(index.regions || [])].find(region => region.code === code);
    return (code === '00' || (view?.regionCodes || [code]).includes(row.regionCode)) && (!options.adminNodeId || options.adminNodeId === row.adminNodeId) && (!options.bounds || intersects(options.bounds, [...project(row.coordinates), ...project(row.coordinates)]));
  }
  async function aliasRef(id) {
    if (districtStore) return districtStore.reference(id);
    for (const part of aliasParts.get(canonicalAliasBucket(id)) || []) { const ref=(await block(part.path)).aliases?.[id]; if(ref) return ref; }
    return null;
  }
  function groupedByBundle(items, pathOf) {
    const groups = new Map();
    for (const item of items) {
      const path = pathOf(item), key = chunkFor?.(path) || path;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    return groups.values();
  }
  async function allowedRefs(ids, signal, byInput = false) {
    if (districtStore) {
      const found = new Map();
      for (const id of ids) {
        check(signal);
        const ref = await districtStore.reference(id);
        if (ref) found.set(byInput ? id : ref.id,ref);
      }
      return found;
    }
    const buckets = new Map(), found = new Map();
    for (const originalId of ids) { const id = displayId(originalId), override = overrideFor(id); if (override) { found.set(override.id, { id: override.id, path: '@override' }); continue; } const bucket = canonicalAliasBucket(id); if (!buckets.has(bucket)) buckets.set(bucket, []); buckets.get(bucket).push(id); }
    const tasks = [];
    for (const [bucket, identities] of buckets) {
      for (const part of aliasParts.get(bucket) || []) tasks.push({ part, identities, hits: [] });
    }
    for (const group of groupedByBundle(tasks, task => task.part.path)) for (const task of group) {
      check(signal);
      const aliases = (await block(task.part.path)).aliases || {}; check(signal);
      for (const id of task.identities) if (aliases[id]) task.hits.push([id, aliases[id]]);
    }
    for (const { hits } of tasks) for (const [id, ref] of hits) {
      if (!byInput) found.set(ref.id, ref);
      else if (!found.has(id)) found.set(id, ref);
    }
    return found;
  }
  async function* rows(options = {}, useIndex = false, candidates, selectedParts) {
    const yieldScan = scanYield(options.signal), seen = new Set();
    const indexed = useIndex && lightweight;
    const references = indexed && !options.directoryPaths && Array.isArray(options.entityIds) ? await allowedRefs(options.entityIds, options.signal) : null;
    const allowed = references ? new Set(references.keys()) : Array.isArray(options.entityIds) ? new Set(options.entityIds) : null;
    if (allowed?.size === 0) return;
    const allowedParts = references ? new Set([...references.values()].map(ref => ref.path)) : null;
    for (const part of selectedParts || partsFor(options, indexed ? lightParts : spec.parts)) {
      check(options.signal);
      if (allowedParts && !allowedParts.has(part.detailPath)) continue;
      const positions = candidates?.get(part.path);
      if (positions?.size === 0) continue;
      const payload = await block(part.path), records = payload.rows || [];
      // A v2 search projection keeps IDs so it does not open any district table until this scan.
      const indices = positions && payload.byId
        ? [...positions].map(id=>payload.byId.get(id)).filter(index=>index!==undefined).sort((a,b)=>a-b)
        : positions;
      let scanned = 0;
      for (const position of indices || records.keys()) {
        check(options.signal);
        if (++scanned % 512 === 0) await yieldScan();
        const original = records[position];
        const override = overrideFor(original.id), row = override || original;
        if (override && !overrideMatches(row, options)) continue;
        if (options.adminNodeId && (options.adminNodeId === unassignedId ? row.adminNodeId != null : row.adminNodeId !== options.adminNodeId)) continue;
        if (allowed && !(indexed ? allowed.has(row.id) : sources(row).some(id => allowed.has(id)))) continue;
        if (!excludePlaceRow(row) && !seen.has(row.id)) { seen.add(row.id); yield row; }
      }
      await yieldScan();
    }
    for (const row of legacyOverrides) if (!seen.has(row.id) && overrideMatches(row, options) && (!allowed || allowed.has(row.id) || sources(row).some(id => allowed.has(id)))) { seen.add(row.id); yield row; }
  }
  async function* searchRows(options, candidates, scope) {
    if (!chunkFor || !overture || options.entityIds || !scope.every(part=>candidates.has(part.path))) {
      yield* rows(options,true,candidates); return;
    }
    const hits=scope.filter(part=>candidates.get(part.path).size);
    if (hits.length<16) {yield* rows(options,true,candidates);return;}
    // Read each shared physical bundle together, restoring the original catalog order before publishing.
    yield* rows(options,true,candidates,[hits[0]]);
    for (let begin=1;begin<hits.length;) {
      const groups=new Map(), buckets=new Map();
      let end=begin, count=0;
      while (end<hits.length && count<12000) {
        const part=hits[end++], chunk=chunkFor(part.path) || part.path;
        if (!groups.has(chunk)) groups.set(chunk,[]);
        groups.get(chunk).push(part);count+=candidates.get(part.path).size;
      }
      for (const parts of groups.values()) for (const part of parts) {
        check(options.signal);
        const batch=[];
        for await (const row of rows(options,true,candidates,[part])) batch.push(row);
        buckets.set(part.path,batch);
      }
      for (;begin<end;begin++) {
        const path=hits[begin].path;
        for (const row of buckets.get(path)) {check(options.signal);yield row;}
        buckets.delete(path);
      }
    }
  }
  async function resolve(id) {
    if (admin.has(id) || isRetiredLivingArea(id) || isHiddenAggregateDisplayPoint(id)) return null;
    id = displayId(id);
    const override = overrideFor(id); if (override) return overrideMatches(override) ? hydrate(override) : null;
    if (districtStore) {
      const row = await districtStore.resolve(id);
      return row && !excludePlaceRow(row) ? hydrate(row) : null;
    }
    const ref = await aliasRef(id); if (!ref || isRetiredLivingArea(ref.id)) return null;
    const row = (await block(ref.path)).rows?.find(row => row.id === ref.id);
    return row && !excludePlaceRow(row) ? hydrate(row) : null;
  }
  let foldedActivationPrefixes = null;
  // LJ-BASE-1.2-PLACE-INDEX: frequent two-character buckets only recheck rows with a matching longer prefix.
  const indexedBuckets = new WeakMap();
  const bucketPrefixLength = 4;
  function recallTerms(row) {
    return row.chainBrand ? [row.name,...(row.fullNames || []),...(row.searchAliases || []),...(row.declaredFullNames || [])]
      : [...(row.lookupTerms || row.fullNames || [row.name]),...(row.searchAliases || [])];
  }
  function indexBucket(rows) {
    let index = indexedBuckets.get(rows);
    if (index) return index;
    index = new Map();
    for (const [position,row] of rows.entries()) {
      const terms = [...recallTerms(row),...extractLivingAreaStems(row).map(s=>s.term),row.chainBrand,...(row.chainBrandAliases || [])];
      const prefixes = new Set();
      for (const term of terms) {
        if (!term) continue;
        const key = foldSmartKey(term);
        prefixes.add(Array.from(key).slice(0,bucketPrefixLength).join(''));
        if (/\s/u.test(key)) prefixes.add(Array.from(key.replace(/\s+/gu,'')).slice(0,bucketPrefixLength).join(''));
      }
      for (const prefix of prefixes) {
        if (!index.has(prefix)) index.set(prefix,[]);
        index.get(prefix).push(position);
      }
    }
    indexedBuckets.set(rows,index);
    return index;
  }
  let adminPrefixes;
  const childrenByParent = new Map();
  for (const node of admin.values()) {
    if (!node.parentId) continue;
    if (!childrenByParent.has(node.parentId)) childrenByParent.set(node.parentId, []);
    childrenByParent.get(node.parentId).push(node.id);
  }
  function mentionedAdminNodes(scanner) {
    if (!adminPrefixes) {
      adminPrefixes = new Map();
      for (const node of admin.values()) {
        if (node.kind === 'country') continue;
        for (const term of new Set([node.name,node.label,...(node.searchAliases || []),...(node.aliases || [])].filter(Boolean))) {
          const prefix = Array.from(foldSmartKey(term)).slice(0,2).join('');
          if (!prefix) continue;
          if (!adminPrefixes.has(prefix)) adminPrefixes.set(prefix,[]);
          adminPrefixes.get(prefix).push({term,node});
        }
      }
    }
    const found = new Set();
    for (const prefix of scanner.dictionaryPrefixes()) {
      for (const {term,node} of adminPrefixes.get(prefix) || []) if (scanner.hasMatch(term)) found.add(node);
    }
    return found;
  }
  function getFoldedActivationPrefixes(parts) {
    if (foldedActivationPrefixes) return foldedActivationPrefixes;
    foldedActivationPrefixes = new Map();
    const addPref = (fkey, rawKey) => {
      if (!fkey) return;
      let list = foldedActivationPrefixes.get(fkey);
      if (!list) { list = []; foldedActivationPrefixes.set(fkey, list); }
      if (!list.includes(rawKey)) list.push(rawKey);
    };
    for (const rawKey of parts.keys()) {
      const fk = foldSmartKey(rawKey, { stripHanKanaConnector: false, compactSpaces: true });
      if (fk) addPref(Array.from(fk).slice(0, 2).join(''), rawKey);
      const fkNoKe = foldSmartKey(rawKey, { stripHanKanaConnector: true, compactSpaces: true });
      if (fkNoKe && fkNoKe !== fk) addPref(Array.from(fkNoKe).slice(0, 2).join(''), rawKey);
    }
    return foldedActivationPrefixes;
  }

  async function activationCandidates(texts) {
    const scanner = createSmartTextScanner(texts || []);
    const text = scanner.normalizedInputs;
    const wanted = new Set(), found = new Map();
    const vocabulary = await districtStore?.activationVocabulary();
    const activePrefixes = vocabulary || activationParts;
    const foldedPrefMap = getFoldedActivationPrefixes(activePrefixes);
    for (const value of text) {
      const chars = [...value];
      for (let i = 0; i < chars.length; i++) {
        if (activePrefixes.has(chars[i])) wanted.add(chars[i]);
        if (i + 1 < chars.length && activePrefixes.has(chars[i] + chars[i + 1])) wanted.add(chars[i] + chars[i + 1]);
      }
      for (const foldedForm of [
        foldSmartKey(value, { stripHanKanaConnector: false, compactSpaces: true }),
        foldSmartKey(value, { stripHanKanaConnector: true, compactSpaces: true }),
      ]) {
        const fchars = [...foldedForm];
        for (let i = 0; i < fchars.length; i++) {
          for (const probe of [fchars[i], i + 1 < fchars.length ? fchars[i] + fchars[i + 1] : '']) {
            if (!probe) continue;
            for (const rk of foldedPrefMap.get(probe) || []) wanted.add(rk);
          }
        }
      }
    }
    // Pass 0: Identify administrative nodes mentioned anywhere in texts via smart CJK + ヶ/ケ/々 folding
    const activeAdminIds = new Set();
    const addAdminTree = (id, target) => {
      if (!id || target.has(id)) return;
      target.add(id);
      for (const childId of childrenByParent.get(id) || []) addAdminTree(childId, target);
    };
    const directSubPrefAdminIds = new Set();
    for (const node of mentionedAdminNodes(scanner)) {
      addAdminTree(node.id, activeAdminIds);
      if (node.kind !== 'prefecture') addAdminTree(node.id, directSubPrefAdminIds);
    }

    const prefixes = [...wanted];
    const loadedPayloads = [];
    for (let start = 0; start < prefixes.length; start += 8) {
      const batch = await Promise.all(prefixes.slice(start, start + 8).map(async prefix => {
        if (vocabulary) return {rows:vocabulary.get(prefix) || []};
        const part = activationParts.get(prefix);
        if (!activationCache.has(prefix)) activationCache.set(prefix, read(part.path).catch(error => {
          activationCache.delete(prefix);
          // LJ-050: identify the failed shard in the session's existing error receipt.
          throw new Error('地点识别资料读取失败：' + part.path + '（' + (error?.message || String(error)) + '）', {cause:error});
        }));
        return activationCache.get(prefix);
      }));
      loadedPayloads.push(...batch);
      while (activationCache.size > 256) activationCache.delete(activationCache.keys().next().value);
    }

    const isContainerKind = row => Boolean(row.livingAreaRole || ['street', 'neighborhood', 'station', 'facility'].includes(row.kind));
    const checkDeclared = new Map();
    const deferredBrandRows = [];
    const containerAdminIds = new Set();
    const mergeFound = row => {
      const previous = found.get(row.id);
      found.set(row.id, { ...row, ...(previous || {}), declaredFullNames:row.declaredFullNames ?? previous?.declaredFullNames ?? [],
        fullNames: [...new Set([...(previous?.fullNames || []), ...(row.fullNames || [row.name])])] });
    };

    // Pass 1: Direct/smart-folded place, famous searchAliases & container matches
    let longPrefixes;
    const possibleRows = new Set();
    for (const payload of loadedPayloads) {
      const rows = payload?.rows || [];
      if (rows.length <= 64) {
        for (const row of rows) possibleRows.add(row);
        continue;
      }
      longPrefixes ||= scanner.dictionaryPrefixes(bucketPrefixLength);
      const bucket = indexBucket(rows);
      const positions = new Set();
      for (const prefix of longPrefixes) for (const position of bucket.get(prefix) || []) positions.add(position);
      for (const position of [...positions].sort((a,b)=>a-b)) possibleRows.add(rows[position]);
    }
    for (const row of possibleRows) {
      if (excludePlaceRow(row)) continue;
      const baseTerms = row.chainBrand ? [row.name,...(row.searchAliases || []),...(row.declaredFullNames || [])] : recallTerms(row);
      const stems = extractLivingAreaStems(row);
      const directHit = baseTerms.some(term => term && scanner.hasMatch(term))
        || stems.some(s => scanner.hasMatch(s.term));
      if (!row.declaredFullNames && !checkDeclared.has(row.id) && (directHit || row.chainBrand) &&
          ((row.fullNames || [row.name]).some(term => term && scanner.hasMatch(term)) ||
           row.lookupTerms?.some(term => term && scanner.hasMatch(term)))) checkDeclared.set(row.id, row);
      if (directHit) {
        mergeFound(row);
        if (isContainerKind(row) && row.adminNodeId) {
          activeAdminIds.add(row.adminNodeId);
          containerAdminIds.add(row.adminNodeId);
        }
        continue;
      }
      if (row.chainBrand) {
        const brandTerms = [row.chainBrand, ...(row.chainBrandAliases || [])];
        if (brandTerms.some(bt => bt && scanner.hasMatch(bt))) deferredBrandRows.push(row);
      }
    }

    // Pass 1b: Recall dual-core / second-segment living belts in active municipalities (e.g. '御茶之水' -> '神保町·御茶之水')
    const areaScopeIds = directSubPrefAdminIds.size ? directSubPrefAdminIds : containerAdminIds;
    if (!vocabulary?.size && areaScopeIds.size && spec.livingAreaIndex?.parts?.length) {
      const areaParts = spec.livingAreaIndex.parts.filter(p => p.adminNodeIds?.some(id => areaScopeIds.has(id)));
      for (let start = 0; start < areaParts.length; start += 8) {
        const areaPayloads = await Promise.all(areaParts.slice(start, start + 8).map(p => block(p.path)));
        for (const payload of areaPayloads) {
          for (const areaRow of payload?.rows || []) {
            if (!areaScopeIds.has(areaRow.adminNodeId) || found.has(areaRow.id) || excludePlaceRow(areaRow)) continue;
            const stems = extractLivingAreaStems(areaRow);
            if (scanner.hasMatch(areaRow.name) || stems.some(s => scanner.hasMatch(s.term))) {
              mergeFound(hydrate(areaRow, true));
            }
          }
        }
      }
    }

    // Pass 2: Recall chain-brand candidates scoped to active administrative areas
    if (deferredBrandRows.length && activeAdminIds.size) {
      for (const row of deferredBrandRows) {
        if (!row.adminNodeId || activeAdminIds.has(row.adminNodeId)) mergeFound(row);
      }
    }
    // Older lookup shards fold display names and aliases into fullNames. Confirm the actual place's stored field once per matched row.
    await Promise.all([...checkDeclared].map(async ([id, mode]) => {
      if (!declaredNamesByMode.has(mode)) {
        const owner = districtStore?.resolveActivationOwner ? districtStore.resolveActivationOwner(mode) : resolve(id);
        declaredNamesByMode.set(mode, owner.then(detail => ({
          names:storedPlaceNames(detail), archived:archivedOnlyPlaceName(detail),
        })).catch(error => { declaredNamesByMode.delete(mode); throw error; }));
      }
      const {names,archived} = await declaredNamesByMode.get(mode);
      if (!found.has(id) && names.some(term => scanner.hasMatch(term))) mergeFound(mode);
      const candidate = found.get(id);
      if (!candidate) return;
      candidate.declaredFullNames = names;
      if (archived && scanner.hasMatch(archived)) {
        candidate.fullNames = storedPlaceNames({fullNames:candidate.fullNames,originalName:archived});
        if (candidate.lookupTerms) candidate.lookupTerms = storedPlaceNames({fullNames:candidate.lookupTerms,originalName:archived});
        if (candidate.searchAliases) candidate.searchAliases = storedPlaceNames({fullNames:candidate.searchAliases,originalName:archived});
        if (![...recallTerms(candidate),...extractLivingAreaStems(candidate).map(s => s.term),
          candidate.chainBrand,...(candidate.chainBrandAliases || [])].some(term => term && scanner.hasMatch(term))) found.delete(id);
      }
    }));
    return [...found.values()];
  }
  async function livingAreas(regionCode, bounds, signal) {
    const result = [];
    for (const part of partsFor({ regionCode, bounds }, spec.livingAreaIndex?.parts || [])) {
      check(signal);
      const payload = await block(part.path);
      check(signal);
      for (const row of payload.rows || []) {
        const xy = project(row.displayAnchorCoordinates);
        if (xy && xy[0] >= bounds[0] && xy[0] <= bounds[2] && xy[1] >= bounds[1] && xy[1] <= bounds[3]) result.push(hydrate(row, true));
      }
    }
    return result;
  }
  function orderedSpatialParts(options, stationsOnly) {
    const parts = partsFor(options, stationsOnly ? spatial.stationParts : spatial.parts);
    if (options.searchPriorityCenter) {
      const [x, y] = options.searchPriorityCenter;
      const distance = part => {
        const box = part.bounds, dx = Math.max(box[0] - x, 0, x - box[2]), dy = Math.max(box[1] - y, 0, y - box[3]);
        return dx * dx + dy * dy;
      };
      let nearest = 0, best = Infinity;
      for (let index = 0; index < parts.length; index++) {
        const value = distance(parts[index]);
        if (value < best) { best = value; nearest = index; }
      }
      if (nearest > 0) parts.unshift(parts.splice(nearest, 1)[0]);
    }
    return parts;
  }
  async function* spatialRows(options, stationsOnly = false, selected) {
    if (!spatial) { yield* rows(options); return; }
    const yieldScan = scanYield(options.signal), seen = new Set();
    for (const part of selected || orderedSpatialParts(options, stationsOnly)) {
      check(options.signal); let scanned = 0;
      for (const row of (await block(part.path,options.onFileRead)).rows || []) {
        check(options.signal);
        if (++scanned % 512 === 0) await yieldScan();
        const resolved = overrideFor(row.id) || row;
        if (resolved !== row && !overrideMatches(resolved, options) || stationsOnly && !rail(resolved)) continue;
        if (!excludePlaceRow(row) && !seen.has(resolved.id)) { seen.add(resolved.id); yield resolved; }
      }
      await yieldScan();
    }
    // LJ-STATION-SPATIAL-20261031: restore independent station identities absent from the merged spatial index.
    for (const row of legacyOverrides) if (!seen.has(row.id) && overrideMatches(row, options) && (!stationsOnly || rail(row))) { seen.add(row.id); yield row; }
  }
  async function mapPreviewOrder(items, parts, center, signal) {
    if (items.length < 2 || !parts.length) return items;
    // Map sessions pin at most 40 visible results. Recover their original spatial order using only tiles with hits.
    const byAdmin = new Map(), shared = [], hits = new Map(), ambiguous = new Set();
    for (const part of parts) {
      if (!part.adminNodeIds?.length) shared.push(part);
      else for (const id of part.adminNodeIds) {
        if (!byAdmin.has(id)) byAdmin.set(id, []);
        byAdmin.get(id).push(part);
      }
    }
    const yieldScan = scanYield(signal);
    for (let i = 0; i < items.length; i++) {
      if (i % 512 === 0) await yieldScan();
      const item = items[i], {x, y} = item.coordinates, point = [x, y, x, y];
      let count = 0;
      for (const part of [...(byAdmin.get(item.adminNodeId) || []), ...shared]) {
        if (!intersects(part.bounds, point)) continue;
        if (!hits.has(part)) hits.set(part, new Map());
        hits.get(part).set(item.id, item);
        if (++count > 1) ambiguous.add(item.id);
      }
    }
    const ordered = new Map();
    for (const part of parts) {
      if (ordered.size >= Math.min(40, items.length)) break;
      const found = hits.get(part);
      if (!found) continue;
      if (found.size === 1) {
        const [id, item] = found.entries().next().value;
        if (!ambiguous.has(id)) { ordered.set(id, item); continue; }
      }
      check(signal);
      let records;
      try { records = (await block(part.path)).rows || []; }
      catch (error) { check(signal); continue; }
      for (const row of records) {
        if (found.has(row.id)) ordered.set(row.id, found.get(row.id));
        if (ordered.size >= 40) break;
      }
    }
    const distance = item => (item.coordinates.x - center[0]) ** 2 + (item.coordinates.y - center[1]) ** 2;
    return [...ordered.values(), ...items.filter(item => !ordered.has(item.id)).sort((a, b) => distance(a) - distance(b))];
  }
  function administrativeContext(row) {
    function nodeFields(ref, seen = new Set()) {
      const node = typeof ref === 'string' ? admin.get(ref) : admin.get(ref?.id) || ref;
      if (!node || seen.has(node.id)) return [];
      if (administrativeNames.has(node.id)) return administrativeNames.get(node.id);
      seen.add(node.id);
      const fields = prepareSearchFields(nameFields(node));
      for (const parent of [...(node.adminPath || []), node.parentId].filter(Boolean)) fields.push(...nodeFields(parent, seen));
      const result = [...new Set(fields)];
      if (admin.has(node.id)) administrativeNames.set(node.id, result);
      return result;
    }
    return [...new Set([...(row.adminPath || []), row.adminNodeId].filter(Boolean).flatMap(ref => nodeFields(ref)))];
  }
  // LJ-DISTRICT-SEARCH-CONTEXT-20261118
  function contextRead(cache, key, load, limit) {
    let pending = cache.get(key);
    if (pending) cache.delete(key);
    else pending = load().catch(error => {
      if (cache.get(key) === pending) cache.delete(key);
      throw error;
    });
    cache.set(key, pending);
    if (cache.size > limit) cache.delete(cache.keys().next().value);
    return pending;
  }
  const districtContainers=new Map();
  function loadGeographicContext(regionCode, adminNodeId) {
    const district = districtIndex && adminNodeId;
    const key = district ? 'district:' + district : 'region:' + (regionCode || '00');
    return contextRead(geographicContexts, key, async () => {
      const selected = district ? districtParts.get(district) || [] : partsFor({ regionCode }, geographicParts);
      const nodes = new Map();
      for (const part of selected) {
        const payload = await contextRead(geographicLoads, part.path, () => read(part.path), districtIndex ? 4 : Infinity);
        for (const rawNode of payload.nodes || []) {
          if (excludePlaceRow(rawNode)) continue;
          let node = rawNode;
          if (rawNode.peer && (rawNode.peer.materialTypeId || rawNode.peer.typePathIds?.length)) {
            const fixedPeer = reconcileCanonicalPlaceTaxonomy({ ...rawNode.peer, name: rawNode.name });
            if (fixedPeer.materialTypeId !== rawNode.peer.materialTypeId || fixedPeer.type !== rawNode.peer.type) {
              node = { ...rawNode, peer: { ...rawNode.peer, materialTypeId: fixedPeer.materialTypeId, type: fixedPeer.type, typePathIds: fixedPeer.typePathIds } };
            }
          }
          const previous = nodes.get(node.id);
          if (previous && !districtIndex) {
            const refs = [...(previous.parents || []), ...(node.parents || [])];
            nodes.set(node.id, { ...previous, ...node, parents: [...new Map(refs.map(ref => [typeof ref === 'string' ? ref : ref.id, ref])).values()] });
          } else nodes.set(node.id, node);
        }
      }
      if(district && !districtContainers.has(district)){
        const ids=new Set();
        for(const node of nodes.values())if(node.hasChildren || node.childCount>0)ids.add(node.id);
        districtContainers.set(district,ids);
      }
      return { nodes, ancestors: new Map() };
    }, districtIndex ? 3 : Infinity);
  }
  async function parentNameFields(node) {
    if (!parentNames.has(node.id)) parentNames.set(node.id, (async () => {
      const fields = isLivingAreaSearchParent(node) ? nameFields(node) : [];
      if (districtStore) {
        const shown = fields.length ? present(augmentDisplayRepresentative(sanitizeIdentity(node))) : null;
        return prepareSearchFields(shown ? [...fields,...nameFields(shown)] : fields);
      }
      if (!lightPaths.has(node.ref?.path) || !Number.isInteger(node.ref?.index)) return prepareSearchFields(fields);
      const row = (await block(node.ref.path)).rows?.[node.ref.index];
      if (!row || row.id !== node.id || !isLivingAreaSearchParent(row)) return prepareSearchFields(fields);
      return prepareSearchFields([...fields, ...nameFields(row), ...nameFields(present(augmentDisplayRepresentative(sanitizeIdentity(row))))]);
    })().catch(error => { parentNames.delete(node.id); throw error; }));
    return parentNames.get(node.id);
  }
  const directAncestorNames = new Map();
  async function facilityContext(row, options) {
    const source = districtStore ? null : await loadGeographicContext(row.regionCode || options.regionCode, row.adminNodeId);
    check(options.signal);
    const entry = districtStore ? row : source.nodes.get(row.id);
    if (!entry?.parents?.length) return [];
    // The compiled district graph is acyclic. Siblings with the same parents share the same set of ancestor names.
    const cacheKey = districtIndex || districtStore ? JSON.stringify(entry.parents) : row.id;
    const ancestors = source?.ancestors || directAncestorNames;
    if (ancestors.has(cacheKey)) return ancestors.get(cacheKey);
    const fields = [], pending = [], seen = new Set([row.id]);
    function enqueue(child, context) {
      for (const raw of child.parents || []) pending.push({ ref: typeof raw === 'string' ? {id: raw} : raw, child, context });
    }
    enqueue(entry, source);
    while (pending.length) {
      const { ref, child, context } = pending.pop();
      if (seen.has(ref.id)) continue;
      seen.add(ref.id);
      if (admin.has(ref.id)) { fields.push(...administrativeContext({ adminNodeId: ref.id })); continue; }
      let owner = context, parent = districtStore ? await districtStore.resolve(ref.id) : owner.nodes.get(ref.id);
      if (!parent && !districtStore) {
        owner = await loadGeographicContext(districtIndex ? child.regionCode : ref.regionCode || child.regionCode || options.regionCode, child.adminNodeId);
        check(options.signal); parent = owner.nodes.get(ref.id);
      }
      if (!parent) continue;
      fields.push(...await parentNameFields(parent)); check(options.signal); enqueue(parent, owner);
    }
    const result = [...new Set(fields)]; ancestors.set(cacheKey, result);
    return result;
  }

  async function adminMemberBounds(ids){
    const bounds=[Infinity,Infinity,-Infinity,-Infinity];
    function extend(b){bounds[0]=Math.min(bounds[0],b[0]);bounds[1]=Math.min(bounds[1],b[1]);bounds[2]=Math.max(bounds[2],b[2]);bounds[3]=Math.max(bounds[3],b[3]);}
    for(const part of spatial?.parts || []){
      const districts=part.adminNodeIds || [];
      if(!districts.some(id=>ids.has(id)))continue;
      if(districts.every(id=>ids.has(id)) && part.bounds?.length===4){extend(part.bounds);continue;}
      for(const row of (await block(part.path)).rows || []){
        if(!ids.has(row.adminNodeId))continue;
        const xy=project(coordinate(row.coordinates));
        if(xy?.every(Number.isFinite))extend([...xy,...xy]);
      }
    }
    return bounds.every(Number.isFinite)?bounds:null;
  }
  async function searchSpatialContext(rows) {
    const byId=new Map();
    for(const row of [...rows].sort((a,b)=>String(a.adminNodeId).localeCompare(String(b.adminNodeId)))){
      const context=await facilityContext(row,{});
      const graph=await loadGeographicContext(row.regionCode,row.adminNodeId);
      const node=graph.nodes.get(row.id);
      const hasChildren=Boolean(node?.childCount || node?.hasChildren);
      byId.set(row.id,{context,hasChildren});
    }
    return rows.map(row=>byId.get(row.id));
  }
  function searchDocument(original) {
    let document = searchDocuments.get(original);
    if (!document) {
      const reconciled = reconcileCanonicalPlaceTaxonomy(original);
      const row = displayPlaceName(sanitizeIdentity(reconciled)), shown = present(augmentDisplayRepresentative(row)), strict = usesSurfaceNames(row) || spec.nameSurfaceVersion===1;
      const purpose = strict ? '' : metroPurposeType(row);
      const own = strict ? prepareSearchFields([...nameFields(row), row.displayType, ...placeCategoryPath(row).map(id => categories.get(id)?.name)]) : prepareSearchFields([...nameFields(row), ...nameFields(shown), ...(purpose ? [purpose] : [row.type, shown.displayType]),
        row.subtype, ...(row.typePathIds || []).map(id => categories.get(id)?.name || '')]);
      document = { row, shown, own, context:null, parentsReady:!geographicParts.length };
      searchDocuments.set(original, document);
    }
    return document;
  }
  async function searchIndexFields(original, options = {}) {
    const document = searchDocument(original);
    document.context ||= administrativeContext(document.row);
    if (!document.parentsReady) {
      document.context = [...new Set([...document.context, ...await facilityContext(document.row, options)])];
      document.parentsReady = true;
    }
    return { own: document.own, context: document.context };
  }
  let searchAdministrativeNames;
  function requiredOwnTerms(query,tokens){
    if(tokens.length<2)return [];
    if(!searchAdministrativeNames){
      searchAdministrativeNames=new Set();
      for(const node of admin.values())for(const name of [surfaceNameOf(node),...registeredAliasesOf(node)])registerAdministrativeName(searchAdministrativeNames,name);
    }
    return placeQueryIntent(query,searchAdministrativeNames,categories).requiredOwn;
  }
  async function searchMatch(original, tokens, options, couldMatch, requiredOwn) {
    if (options.excludedIds?.includes(original.id)) return null;
    const document = searchDocument(original);
    document.context ||= administrativeContext(document.row);
    if(requiredOwn.some(token=>!document.own.some(field=>field.includes(token))))return null;
    if(document.row.livingAreaRole){
      const administrative=administrativeContext(document.row);
      const byCity=document.row.livingAreaRole==='large' && tokens.length && tokens.every(t=>administrative.some(parent=>parent.includes(t)));
      return byCity || matchesPreparedSearchFields(document.own,tokens,administrative) ? document : null;
    }
    if (!couldMatch(document.own)) return null;
    if (matchesPreparedSearchFields(document.own, tokens, document.context)) return document;
    if (document.parentsReady) return null;
    await searchIndexFields(original, options);
    return matchesPreparedSearchFields(document.own, tokens, document.context) ? document : null;
  }
  function searchResultItem(item) {
    if (item.entity) return { ...item, ...createSearchResultItem(item.entity) };
    const node = admin.get(item.adminNodeId), path = item.adminPath?.length ? item.adminPath : node ? [...(node.adminPath || []), node.id] : [];
    const entity = { ...item, canonicalPlace: true, canonicalIndexOnly: true, adminPath: path, adminNodes: path.map(id => admin.get(id)).filter(Boolean).map(node => ({ ...node, label: node.label || node.name })) };
    return { ...item, ...createSearchResultItem(entity) };
  }
  // LJ-EARLY-PLACE-SEARCH-20261118

  function listedResult(row, shown) {
    row = reconcileCanonicalPlaceTaxonomy(row);
    shown = reconcileCanonicalPlaceTaxonomy(shown);
    const coordinates = coordinate(row.coordinates), point = project(coordinates);
    return { id: row.id, ...(usesSurfaceNames(row) ? { nameSurfaceVersion:1 } : {}), name: usesSurfaceNames(row) ? surfaceNameOf(row) : shown.name || row.name, type: shown.displayType || shown.type || row.type || '地点', kind: row.kind, subtype: row.subtype, categoryCode: row.categoryCode, typePathIds: row.typePathIds,
          legacyPlaceId: row.legacyPlaceId, packageIds: row.packageIds, bodyStatus: row.bodyStatus, sourceIds: row.sourceIds, adminNodeId: row.adminNodeId, adminPath: row.adminPath, regionCode: row.regionCode || '00', searchSource: 'canonical',
          searchAliases:registeredAliasesOf(row), materialTypeId:row.materialTypeId, hasChildren:row.hasChildren || row.childCount>0, hasSummary:Boolean(row.hasSummary || row.summary), originalName:row.originalName,
          livingAreaRole: row.livingAreaRole, displayAnchorCoordinates: row.displayAnchorCoordinates, livingAreaBounds: row.livingAreaBounds,
          coordinates: point && point.every(Number.isFinite) ? { ...coordinates, x: point[0], y: point[1] } : null };
  }
  async function resolveShortIdHit(query, options = {}) {
    const shortId = parseShortPlaceIdQuery(query);
    if (!shortId || options.excludedIds?.includes(shortId)) return null;
    if (options.entityIds && !options.entityIds.includes(shortId)) return null;
    const row = await resolveLight(shortId);
    if (!row || excludePlaceRow(row) || !overrideMatches(row, { regionCode: options.regionCode, adminNodeId: options.adminNodeId })) return null;
    const shown = displayPlaceName(row);
    const item = listedResult(shown, shown);
    if (districtIndex && item.adminNodeId && !districtContainers.has(item.adminNodeId)) await loadGeographicContext(item.regionCode, item.adminNodeId);
    item.hasChildren ||= districtContainers.get(item.adminNodeId)?.has(item.id) || false;
    return item;
  }
  async function exactPreview(query, options) {
    const directHit = await resolveShortIdHit(query, options);
    if (directHit) return [directHit];
    if (!overture || !lightweight || options.entityIds?.length === 0) return [];
    const raw = String(query).normalize('NFKC').trim().toLowerCase(), key = normalized(query);
    const prefix = Array.from(raw).slice(0, 2).join('');
    const part = activationParts.get(prefix);
    const vocabulary = await districtStore?.activationVocabulary();
    if (!vocabulary && !part) return [];
    const allowed = options.entityIds && (options.directoryPaths ? new Set(options.entityIds) : await allowedRefs(options.entityIds, options.signal));
    const candidates = new Set(), scope = { regionCode: options.regionCode, adminNodeId: options.adminNodeId };
    for (const hint of (vocabulary ? vocabulary.get(prefix) : (await block(part.path)).rows) || []) {
      if (excludePlaceRow(hint) || allowed && !allowed.has(hint.id) || options.excludedIds?.includes(hint.id) || !overrideMatches(hint, scope)) continue;
      const names = usesSurfaceNames(hint) || spec.nameSurfaceVersion === 1 ? [surfaceNameOf(hint), ...registeredAliasesOf(hint)] : [hint.name,...(hint.lookupTerms || [])];
      if (!names.some(term => typeof term === 'string' && normalized(term) === key)) continue;
      candidates.add(hint.id);
      if (candidates.size >= 40) break;
    }
    check(options.signal);
    if (!candidates.size) return [];
    const found = [];
    for (const row of await resolveLights([...candidates])) {
      const shown=displayPlaceName(row);
      if (overrideMatches(row, scope) && nameFields(shown).some(name => normalized(name) === key)) found.push(listedResult(shown,shown));
    }
    check(options.signal);
    return found;
  }
  let categoryVocabulary;
  async function scanCategory(options) {
    const {categoryId,signal} = options, allowed = options.entityIds && new Set(options.entityIds);
    const excluded = new Set(options.excludedIds), seen = new Set(), yieldScan = scanYield(signal);
    const entry = spec.categorySearchIndex;
    let batch = [];
    const flush = () => {
      if (batch.length) options.onBatch?.(batch,{phase:'remainder',scanned:seen.size,matched:seen.size});
      batch = [];
    };
    const add = async (row,shown) => {
      if (excludePlaceRow(row) || seen.has(row.id) || excluded.has(row.id) || allowed && !allowed.has(row.id)) return;
      seen.add(row.id);
      const item=listedResult(displayPlaceName(row),displayPlaceName(shown));
      if(districtIndex && row.adminNodeId){
        if(!districtContainers.has(row.adminNodeId))await loadGeographicContext(row.regionCode,row.adminNodeId);
        item.hasChildren ||= districtContainers.get(row.adminNodeId)?.has(row.id) || false;
      }
      batch.push(item);
      if (seen.size === 1 || batch.length >= searchBatchSize) flush();
    };
    // 作者新增的分类只会在本地补充结果中，不必遍历全部原厂地区。
    let indexed = !categoryId.startsWith('type:') && !categoryTerms.some(row=>row.id===categoryId);
    let candidates, scopedParts;
    if (districtStore && spec.placeSearchPaths?.length && canonicalPlaceTypeNode(categoryId) && !directIdSearch(options)) {
      scopedParts = partsFor(options,lightParts);
      const prefix = categoryId+'.';
      const typeMatches = type => type===categoryId || type?.startsWith(prefix);
      candidates = await districtStore.searchIdsByTable(scopedParts.map(part=>part.path),
        row=>typeMatches(row.type),signal,{tokens:[],typeMatches});
    } else if (!indexed && entry?.version === 1 && entry.vocabularyKey) {
      categoryVocabulary ||= searchVocabularyKey(index,lightParts);
      if (entry.vocabularyKey === await categoryVocabulary) {
        try {
          for (const part of partsFor(options,entry.parts).filter(part=>part.categoryIds.includes(categoryId))) {
            check(signal);
            const records = (await block(part.path)).rows;
            if (!Array.isArray(records) || records.length !== part.count) throw Error('分类点位清单与目录不符');
            for (let i=0;i<records.length;i++) {
              if (i%256===0) await yieldScan();
              const row = unpackCategoryItem(records[i],part);
              await add(row,row);
            }
          }
          indexed = true;
        } catch (error) {
          check(signal);
          console.warn('[Living Japan] 分类索引读取失败，改读地区轻目录。',error);
        }
      }
    }
    if (!indexed) {
      for await (const row of rows(options,true,candidates,scopedParts)) {
        if (placeCategoryPath(row).includes(categoryId)) await add(row,present(row));
      }
    }
    check(signal);flush();
    options.onPhase?.({phase:'priority',complete:true,scanned:seen.size,matched:seen.size});
    return {scanned:seen.size,matched:seen.size,complete:true};
  }
  async function scanSearch(query, options = {}) {
    if (options.categoryId) return scanCategory(options);
    const q = normalized(query).trim(), tokens = tokenizeSearchQuery(query), checked = new Set(); let scanned = 0, matched = 0, phase = 'priority', batch = [], progressAt = performance.now();
    const flush = () => { if (batch.length) { options.onBatch?.(batch, { scanned, matched, phase }); batch = []; } };
    const couldMatch = canMatchOwn(tokens), requiredOwn=requiredOwnTerms(query,tokens);
    const publish = item => {
      batch.push(item); matched++;
      if (matched === 1 || batch.length >= searchBatchSize) flush();
    };
    const consider = async (original, delayed) => {
      if (checked.has(original.id)) return; checked.add(original.id); scanned++;
      const match = await searchMatch(original, tokens, options, couldMatch,requiredOwn); check(options.signal);
      if (match) {
        const item = listedResult(match.row, match.shown);
        if(districtIndex && item.adminNodeId && !districtContainers.has(item.adminNodeId))await loadGeographicContext(item.regionCode,item.adminNodeId);
        item.hasChildren ||= districtContainers.get(item.adminNodeId)?.has(item.id) || false;

        if (delayed) delayed.push(item);
        else publish(item);
      }
      if (performance.now() - progressAt >= 100) { flush(); options.onProgress?.({ scanned, matched, phase }); progressAt = performance.now(); }
    };
    let exactVisible = false;
    if (q && options.previewExact && options.onBatch) {
      let exact = [];
      try { exact = await exactPreview(query, options); }
      catch (error) { check(options.signal); console.warn('[Living Japan] 精确名称索引读取失败，继续查找地区目录。', error); }
      if (exact.length) { exactVisible = true; options.onBatch(exact, { phase: 'exact-preview', scanned, matched }); }
    }
    if (q) {
      const directHit = await resolveShortIdHit(query, options);
      check(options.signal);
      if (directHit && !checked.has(directHit.id)) {
        checked.add(directHit.id);
        scanned++;
        publish(directHit);
      }
    }
    const bounds = options.priorityBounds;
    const inside = row => {
      const point = project(coordinate(row.coordinates));
      return point && point[0] >= bounds[0] && point[0] <= bounds[2] && point[1] >= bounds[1] && point[1] <= bounds[3];
    };
    const center = bounds && [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2];
    const mapOptions = bounds && { ...options, bounds, searchPriorityCenter: center };
    const mapParts = q && bounds && spatial ? orderedSpatialParts(mapOptions, false) : [];
    async function nearbyFirst(limit) {
      const source = spatial ? spatialRows(mapOptions, false, limit ? mapParts.slice(0, limit) : mapParts) : rows(options, true);
      for await (const row of source) {
        check(options.signal); if (inside(row)) await consider(row);
        if (limit && matched) break;
      }
    }
    const priority = q && bounds;
    // A street-size view can return its first nearby results before a regional index is read.
    const smallView = priority && spatial && !options.entityIds && mapParts.length <= 4;
    if (smallView) await nearbyFirst();
    else if (lookupCandidates && priority && spatial && !options.entityIds && !exactVisible) await nearbyFirst(4);
    function finishPriority() {
      check(options.signal); flush(); options.onPhase?.({ phase: 'priority', complete: true, scanned, matched });
      phase = 'remainder';
    }
    if (!priority || smallView) finishPriority();
    const scopedParts = partsFor(options, lightParts);
    if (lookupCandidates && q && !priority && !exactVisible && options.onBatch && !options.entityIds && scopedParts.length) {
      // Show an ordinary substring hit from the opening catalog page while larger candidate shards are still cold.
      for await (const row of rows(options, true, null, [scopedParts[0]])) {
        await consider(row);
        if (matched) break;
      }
    }
    const candidates = await searchCandidates(tokens, options, scopedParts);
    const indexedView = priority && !smallView && lookupCandidates && (directIdSearch(options) ||
      candidates.size && scopedParts.every(part => candidates.has(part.path)));
    const delayed = [];
    const publishBatch = async items => {
      const yieldScan = scanYield(options.signal);
      for (let i = 0; i < items.length; i++) {
        if (i % 128 === 0) await yieldScan();
        publish(items[i]);
      }
    };
    if (indexedView) {
      const nearby = [];
      for await (const row of searchRows(options,candidates,scopedParts)) await consider(row, inside(row) ? nearby : delayed);
      await publishBatch(await mapPreviewOrder(nearby, mapParts, center, options.signal));
    } else if (priority && !smallView) {
      await nearbyFirst();
    }
    if (phase === 'priority') finishPriority();
    if (indexedView) await publishBatch(delayed);
    else if (q) {
      for await (const row of searchRows(options,candidates,scopedParts)) { check(options.signal); await consider(row); }
    }
    check(options.signal); flush(); return { scanned, matched, complete: true };
  }
  const directIdSearch = options => options.entityIds?.length <= 40;
  async function searchCandidates(tokens, options, scopedParts) {
    if (districtStore && spec.placeSearchPaths?.length && tokens.length && !directIdSearch(options)) {
      const couldMatch = canMatchOwn(tokens), ownContext = new Map(), byType = new Map();
      function typeMatches(type) {
        if (!byType.has(type)) {
          const path = String(type || '').split('.'), names = [];
          for (let length=1;length<=path.length;length++) names.push(categories.get(path.slice(0,length).join('.'))?.name);
          byType.set(type,couldMatch(prepareSearchFields(names)));
        }
        return byType.get(type);
      }
      return districtStore.searchIdsByTable(scopedParts.map(part=>part.path),row=>{
        if (couldMatch(row.fields) || typeMatches(row.type)) return true;
        if (row.livingAreaRole !== 'large') return false;
        if (!ownContext.has(row.adminNodeId)) ownContext.set(row.adminNodeId,administrativeContext(row));
        return tokens.every(token=>ownContext.get(row.adminNodeId).some(parent=>parent.includes(token)));
      },options.signal,{tokens,typeMatches});
    }
    // A small explicit selection already has a direct ID-to-catalog lookup.
    if (!lookupCandidates || !tokens.length || directIdSearch(options)) return new Map();
    try {
      const modern = spec.nameSurfaceVersion === 1;
      // Whole-district name coverage (including possible joined suffixes) bounds old name-only scans.
      // A directory-limited search may omit a parent's shard, so it keeps the conservative row fallback.
      const coverage=modern && districtIndex && tokens.length>1 && !options.directoryPaths && !options.entityIds ? new Map() : null;
      const hits = await lookupCandidates(tokens, { signal: options.signal, paths: new Set(scopedParts.map(part => part.path)), expandedFields:modern,tokenCoverage:coverage });
      if (!modern || !hits.size) return hits;
      // Old shards contain names only. Add the positive category references and the living areas
      // of a named district, then pass their real light rows to the same final AND matcher.
      let eligible = new Set(scopedParts.map(part=>part.path));
      if(coverage && scopedParts.every(part=>coverage.has(part.path) && part.adminNodeIds?.length===1)){

        const typePossible=tokens.map(t=>canMatchOwn([t])(typeWords));
        const districtWords=new Map();
        for(const part of scopedParts){
          const id=part.adminNodeIds[0], nameHints=coverage.get(part.path);
          if(!districtWords.has(id)){
            const admins=administrativeContext({adminNodeId:id});
            districtWords.set(id,tokens.map((t,i)=>typePossible[i] || admins.some(n=>n.includes(t))));
          }
          const seen=districtWords.get(id);
          for(let i=0;i<seen.length;i++)seen[i] ||= nameHints[i];
        }
        eligible=new Set(scopedParts.filter(part=>districtWords.get(part.adminNodeIds[0]).every(Boolean)).map(part=>part.path));
        for(const part of scopedParts)if(!eligible.has(part.path))hits.set(part.path,new Set());
      }
      const eligibleDistricts=eligible.size===scopedParts.length ? null : new Set(scopedParts.filter(p=>eligible.has(p.path)).flatMap(p=>p.adminNodeIds));
      const categoryIndex = spec.categorySearchIndex;
      const matchesType = canMatchOwn(tokens);
      const typeIds = new Set(categoryTerms.filter(c=>matchesType(c.fields)).map(c=>c.id));
      if (typeIds.size && (!categoryIndex?.vocabularyKey || categoryIndex.vocabularyKey !== await (categoryVocabulary ||= searchVocabularyKey(index,lightParts)))) return new Map();
      const districts = new Map();
      function addDistrict(id,region) {
        if (!districts.has(id)) districts.set(id,{region,ids:new Set()});
        return districts.get(id);
      }
      if (typeIds.size) for (const part of partsFor(options,categoryIndex.parts).filter(p=>p.typePathIds?.some(id=>typeIds.has(id)))) {
        check(options.signal);
        for (const tuple of (await block(part.path)).rows) {
          const id=tuple[4];
          if(!eligibleDistricts || eligibleDistricts.has(id))addDistrict(id,part.regionCodes[0]).ids.add(tuple[0]);
        }
      }
      for (const part of scopedParts) for (const id of part.adminNodeIds || []) {
        const context = administrativeContext({adminNodeId:id});
        if (tokens.every(token=>context.some(name=>name.includes(token)))) addDistrict(id,part.regionCodes[0]).areas=true;
      }
      if (districts.size && !geographicParts.length) return new Map();
      for (const [id,probe] of districts) {
        check(options.signal);
        const graph=await loadGeographicContext(probe.region,id);
        const add=node=>{
          const ref=node?.ref;
          if (ref && eligible.has(ref.path) && hits.has(ref.path)) hits.get(ref.path).add(ref.index);
        };
        for (const key of probe.ids) {
          const node=graph.nodes.get(key);
          if (node?.ref && Number.isInteger(node.ref.index)) add(node);
          else for (const part of scopedParts) if (!part.adminNodeIds || part.adminNodeIds.includes(id)) hits.delete(part.path);
        }
        if (probe.areas) for (const node of graph.nodes.values()) if (node.peer?.livingAreaRole || node.livingAreaRole || node.kind==='life_area') add(node);
      }
      return hits;
    } catch (error) {
      check(options.signal);
      console.warn('[Living Japan] 地点索引读取失败，改查原地区目录。', error);
      return new Map();
    }
  }
  async function search(query, options = {}) {
    const q = normalized(query).trim(), tokens = tokenizeSearchQuery(query), found = [], limit = Math.min(500, Math.max(1, options.limit || 100));
    if (!q) return found;
    const exactIds = new Set();
    const directHit = await resolveShortIdHit(query, options);
    if (directHit) {
      found.push({ ...directHit, canonicalPlace: true, canonicalIndexOnly: true });
      exactIds.add(directHit.id);
      if (found.length >= limit) return found;
    }
    if (options.exactFirst) for (const row of await exactPreview(query, options)) {
      found.push({...row,canonicalPlace:true,canonicalIndexOnly:true}); exactIds.add(row.id);
      if (found.length >= limit) return found;
    }
    const couldMatch = canMatchOwn(tokens), requiredOwn=requiredOwnTerms(query,tokens);
    const candidates = await searchCandidates(tokens, options, partsFor(options, lightParts));
    for await (const original of rows(options, true, candidates)) {
      if (exactIds.has(original.id)) continue;
      const match = await searchMatch(original, tokens, options, couldMatch,requiredOwn);
      if (match) found.push(hydrate(match.row, Boolean(lightweight)));
      if (found.length >= limit) break;
    }
    return found;
  }
  async function resolveReference(ref) {
    if (!ref?.path || !Number.isInteger(ref.index)) return null;
    const row = (await block(ref.path)).rows?.[ref.index];
    return row && !excludePlaceRow(row) ? hydrate(overrideFor(row.id) || row, lightPaths.has(ref.path)) : null;
  }
  async function resolveLight(id) {
    if (admin.has(id) || isRetiredLivingArea(id) || isHiddenAggregateDisplayPoint(id)) return null;
    id = displayId(id);
    const override = overrideFor(id);
    if (override) return overrideMatches(override) ? hydrate(override) : null;
    if (districtStore) {
      const row = await districtStore.resolve(id);
      return row && !excludePlaceRow(row) ? hydrate(row,true) : null;
    }
    const ref = await aliasRef(id);
    if (!ref) return null;
    const part = byDetailPath.get(ref.path), path = part === undefined ? ref.path : lightParts[part].path;
    const row = (await block(path)).rows?.find(row => row.id === ref.id);
    return row && !excludePlaceRow(row) ? hydrate(row, part !== undefined) : null;
  }
  async function rowsAtReferences(references, lightweight) {
    const groups = new Map(), result = new Map();
    for (const ref of references.values()) {
      if (ref.path === '@override') { result.set(ref.id, hydrate(overrideFor(ref.id))); continue; }
      const light = lightweight && lightParts[byDetailPath.get(ref.path)];
      const path = light?.path || ref.path;
      if (!groups.has(path)) groups.set(path, { path, light: Boolean(light), wanted: new Set(), hits: [] });
      groups.get(path).wanted.add(ref.id);
    }
    for (const group of groupedByBundle(groups.values(), entry => entry.path)) for (const entry of group) {
      for (const row of (await block(entry.path)).rows || []) {
        if (entry.wanted.has(row.id) && !excludePlaceRow(row)) entry.hits.push([row.id, hydrate(row, entry.light)]);
      }
    }
    for (const { hits } of groups.values()) for (const [id, row] of hits) result.set(id, row);
    return result;
  }
  // Light rows where the district directory points. A reference that no longer names its row leaves the id to the alias table.
  async function rowsAtDirectoryRefs(lightRefs, chosen, remaining) {
    for (const group of groupedByBundle(lightRefs, ([path]) => path)) for (const [path, items] of group) {
      const rows = (await block(path)).rows || [];
      for (const node of items) {
        const row = rows[node.ref.index];
        if (row?.id === node.id && !excludePlaceRow(row)) chosen.set(node.id, hydrate(row, true));
        else remaining.push(node.id);
      }
    }
  }
  // LJ-DISTRICT-LIGHT-ROWS-20261122: with an owner district, ids are read where its directory points; only the rest go through the alias table.
  async function resolveLights(ids, owner) {
    if (!districtIndex || !owner?.adminNodeId) return [...(await rowsAtReferences(await allowedRefs(ids), true)).values()];
    const { nodes } = await loadGeographicContext(owner.regionCode, owner.adminNodeId);
    const chosen = new Map(), lightRefs = new Map(), remaining = [];
    for (const id of new Set(ids)) {
      const node = nodes.get(id);
      if (lightPaths.has(node?.ref?.path) && Number.isInteger(node.ref.index)) {
        if (!lightRefs.has(node.ref.path)) lightRefs.set(node.ref.path, []);
        lightRefs.get(node.ref.path).push(node);
      } else remaining.push(id);
    }
    await rowsAtDirectoryRefs(lightRefs, chosen, remaining);
    for (const row of remaining.length ? await resolveLights(remaining) : []) chosen.set(row.id, row);
    return [...chosen.values()];
  }
  // LJ-SIBLING-DETAILS: use directory references for bulk reads but return complete rows in the caller's order.
  async function peerDetails(ids, owners) {
    const refs = new Map(), missing = new Set(ids);
    if (districtIndex) {
      for (const owner of owners) {
        if (!owner.adminNodeId || !missing.size) continue;
        const { nodes } = await loadGeographicContext(owner.regionCode, owner.adminNodeId);
        for (const id of missing) {
          const detailPath = lightPaths.get(nodes.get(id)?.ref?.path)?.detailPath;
          if (detailPath) { refs.set(id, {id, path:detailPath}); missing.delete(id); }
        }
      }
    }
    if (missing.size) {
      for (const [id, ref] of await allowedRefs(missing, undefined, true)) refs.set(id, ref);
    }
    const rows = await rowsAtReferences(refs, false);
    return ids.map(id => rows.get(refs.get(id)?.id) || null);
  }
  // LJ-MACRO-PEER-20261119: select exact member IDs from one district light directory.
  async function peerRows(ids, owner) {
    const requested = [...new Set(ids)].filter(id => !admin.has(id) && !excludePlaceRow({ id }));
    if (!requested.length) return [];
    if (!districtIndex || !owner.adminNodeId) return resolveLights(requested);
    const [{nodes}, positions] = await Promise.all([loadGeographicContext(owner.regionCode, owner.adminNodeId),
      owner.mapPositions ? mediumMap?.overviewMemberPositions(owner.regionCode) : null]);
    const chosen = new Map(), lightRefs = new Map(), remaining = [];
    for (const id of requested) {
      const node = nodes.get(id), peer = node?.peer;
      // A row without a specific type path still gets its legacy category code from the light row.
      if (peer && (peer.typePathIds?.length || peer.materialTypeId || peer.livingAreaRole)) {
        const { name, regionCode, adminNodeId, nameSurfaceVersion } = node;
        const row = { id, name, regionCode, adminNodeId, nameSurfaceVersion, ...peer, canonicalPlace: true, canonicalIndexOnly: true };
        const member = present(row), point = !member.coordinates && positions?.(id);
        chosen.set(id, point ? {...member, facilityMemberCoordinates:point} : member);
      } else if (node?.ref) {
        if (!lightRefs.has(node.ref.path)) lightRefs.set(node.ref.path, []);
        lightRefs.get(node.ref.path).push(node);
      } else remaining.push(id);
    }
    await rowsAtDirectoryRefs(lightRefs, chosen, remaining);
    for (const row of remaining.length ? await resolveLights(remaining) : []) chosen.set(row.id, row);
    if (owner.memberTopology) for (const [id,row] of chosen) {
      if (districtStore) {
        const local = await facilityMemberIds(id,row);
        if (local?.length) chosen.set(id,{...row,childCount:Math.max(row.childCount || 0,local.length),listedMemberIds:local});
        continue;
      }
      const node = nodes.get(id);
      if (!node || !Number.isInteger(node.childCount)) continue;
      const physical = !row.livingAreaRole && !['area','life_area','street','neighborhood'].includes(row.kind);
      const local = node.childCount && physical ? await facilityMemberIds(id,owner) : null;
      chosen.set(id,{...row,childCount:node.childCount,...(local ? {listedMemberIds:local} : {})});
    }
    return requested.map(id => chosen.get(id)).filter(Boolean);
  }
  // LJ-FACILITY-MEMBERS-20261122: the members of a building as its own district directory names them, each node by
  // its parents. A member filed under another district is missing there, so the list stands only when it is as long
  // as the count kept on the building's node; otherwise the caller reads the building's complete row.
  async function facilityMemberIds(id, owner) {
    if (districtStore) return districtStore.memberIds(id,owner);
    if (!districtIndex || !owner?.adminNodeId) return null;
    const context = await loadGeographicContext(owner.regionCode, owner.adminNodeId);
    const count = context.nodes.get(id)?.childCount;
    if (!Number.isInteger(count)) return null;
    if (!context.members) {
      context.members = new Map();
      for (const node of context.nodes.values()) for (const ref of node.parents || []) {
        const parentId = typeof ref === 'string' ? ref : ref?.id;
        if (!context.members.has(parentId)) context.members.set(parentId, []);
        context.members.get(parentId).push(node.id);
      }
    }
    const ids = context.members.get(id) || [];
    return ids.length === count ? ids : null;
  }
  async function peerAreaRows(owner) {
    const scope = { regionCode: owner.regionCode, adminNodeId: owner.adminNodeId };
    const { nodes } = await loadGeographicContext(owner.regionCode, owner.adminNodeId);
    const areas = [];
    for (const part of partsFor(scope, spec.livingAreaIndex?.parts || [])) {
      for (const row of (await block(part.path)).rows || []) {
        if (row.livingAreaRole !== 'large' || excludePlaceRow(row) || row.adminNodeId !== owner.adminNodeId) continue;
        const parents = nodes.get(row.id)?.parents || [];
        if (!parents.length || parents.some(parent => parent.id === owner.adminNodeId)) areas.push(hydrate(row, true));
      }
    }
    return areas;
  }
  async function geographicNodes(regionCode) {
    const nodes = new Map();
    for (const part of partsFor({ regionCode }, lightParts.length ? lightParts : spec.parts)) {
      const records = (await block(part.path)).rows || [];
      for (let position = 0; position < records.length; position++) {
        const original = records[position];
        if (excludePlaceRow(original)) continue;
        const row = overrideFor(original.id) || original;
        const presented = hydrate(row, Boolean(lightParts.length));
        nodes.set(row.id, { id: row.id, name: presented.name, regionCode: row.regionCode, adminNodeId: row.adminNodeId,
          ref: { path: part.path, index: position }, parents: [] });
      }
    }
    return { nodes: [...nodes.values()] };
  }
  const matchesCategory = (row, options) => !options.categoryId || (options.categoryIds || [options.categoryId]).includes(row.typePathIds?.at(-1));
  // Flat row queries remain available for consumers; geographic navigation lives in geographic-directory.
  async function children(adminNodeId, options = {}) {
    const found = [], offset = Math.max(0, options.offset || 0), limit = Math.min(500, Math.max(1, options.limit || 48)); let seen = 0;
    for await (const row of rows({ ...options, adminNodeId }, true)) {
      if (!matchesCategory(row, options)) continue;
      if (seen++ >= offset) found.push(hydrate(row, Boolean(lightweight)));
      if (found.length >= limit) break;
    }
    return found;
  }
  async function position(adminNodeId, id, options = {}) {
    if (isRetiredLivingArea(id) || isHiddenAggregateDisplayPoint(id)) return -1;
    id = displayId(id);
    const ref = await aliasRef(id), target = ref?.id || id;
    let position = 0;
    for await (const row of rows({ ...options, adminNodeId }, true)) {
      if (!matchesCategory(row, options)) continue;
      if (row.id === target || !ref && !overrideFor(id) && sources(row).includes(id)) return position;
      position++;
    }
    return -1;
  }
  async function summary(adminNodeId, options = {}) {
    const key = JSON.stringify([adminNodeId, options.regionCode, options.entityIds]);
    if (summaries.has(key)) return summaries.get(key);
    const ids = new Set(); let stationCount = 0;
    for await (const row of rows({ ...options, adminNodeId }, true)) {
      if (rail(row)) stationCount++;
      else for (const id of row.typePathIds || []) ids.add(id);
    }
    const value = { categoryIds: [...ids], stationCount };
    summaries.set(key, value); while (summaries.size > 24) summaries.delete(summaries.keys().next().value);
    return value;
  }
  // A sample belongs to the actual decoded spatial block of one pack; eviction or a new pack drops it.
  let projectedBlocks = new WeakMap();
  function pointsInWorldCells(block, bounds) {
    const [west,north,east,south] = bounds.map(value => Math.floor(value/16));
    if (!block.cells) {
      block.cells = new Map();
      for (const sample of block.samples) {
        if (!sample.xy) continue;
        const key = Math.floor(sample.xy[0]/16) + ':' + Math.floor(sample.xy[1]/16);
        if (!block.cells.has(key)) block.cells.set(key,[]);
        block.cells.get(key).push(sample);
      }
    }
    if ((east-west+1)*(south-north+1) >= block.cells.size) return block.samples;
    const found = [];
    for (let x=west;x<=east;x++) for (let y=north;y<=south;y++) {
      const group = block.cells.get(x+':'+y);
      if (group) found.push(...group);
    }
    return found.sort((left,right) => left.order-right.order);
  }
  // Keep the centre shards already decoded at the beginning of an outward zoom, even
  // when reading the new outer ring evicts their ordinary cache entries.
  async function* viewportBlocks(parts, stored, signal, medium, onFileRead) {
    const ready = parts.map(part => ({part, data:stored.get(part.path)?.value}));
    for (let start = 0; start < ready.length; start += 4) {
      check(signal);
      const batch = ready.slice(start,start+4);
      const blocks = await Promise.all(batch.map(async ({part,data}) => {
        const sample = medium && await mediumMap?.block?.(part,onFileRead);
        if (sample || data) return sample || data;
        return block(part.path,onFileRead);
      }));
      for (const data of blocks) {
        check(signal);
        yield data;
      }
    }
  }
  async function viewport(regionCode, bounds, { mode, visible, consider, signal, medium, onFileRead } = {}) {
    const seen = new Set();
    if (regionCode === 'metro' && mode === 'ultra' && spatial && overture) {
      const options = {regionCode,bounds,signal}, yieldScan = scanYield(signal);
      // Omitting an off-screen duplicate or redirected source could change a later winner.
      // The package generator verifies both properties before enabling this shortcut.
      const narrow = !medium && (bounds[2]-bounds[0])*(bounds[3]-bounds[1])<=8192;
      const indexed = narrow && (districtStore || await mediumMap?.independentPointStream?.());
      for (const stationsOnly of [true,false]) {
        const passed = new Set();
        const parts = orderedSpatialParts(options,stationsOnly);
        for await (const data of viewportBlocks(parts,stationsOnly ? stationCache : spatialCache,signal,medium && !stationsOnly,onFileRead)) {
          let block = projectedBlocks.get(data);
          if (!block) {
            const samples = [];
            for (const raw of data.rows || []) {
              if (excludePlaceRow(raw)) continue;
              samples.push({row:raw,xy:project(raw.coordinates),station:rail(raw),order:samples.length});
            }
            block = {samples};
            projectedBlocks.set(data,block);
          }
          const samples = indexed && !stationsOnly && block.samples.length>=256 ? pointsInWorldCells(block,bounds) : block.samples;
          for (const sample of samples) {
            const row=sample.row;
            if (passed.has(row.id) || stationsOnly && !sample.station) continue;
            passed.add(row.id);
            const redirect = row.writingRepresentativeId && row.writingRepresentativeId !== row.id;
            if (redirect && !sample.writingPlace) sample.writingPlace=await resolve(row.writingRepresentativeId);
            const point=redirect ? sample.writingPlace : reconcileCanonicalPlaceTaxonomy(row);
            if (!point || seen.has(point.id) || !visible(point)) continue;
            seen.add(point.id);
            const xy=redirect ? project(point.coordinates) : sample.xy;
            if (xy && xy[0] >= bounds[0] && xy[0] <= bounds[2] && xy[1] >= bounds[1] && xy[1] <= bounds[3]) {
              consider(...xy,()=>redirect ? point : (sample.hydrated ||= hydrate(row,true)),point);
            }
          }
          await yieldScan();
        }
      }
      return;
    }
    for (const stationsOnly of mode === 'ultra' ? [true, false] : [true]) for await (const row of spatialRows({ regionCode, bounds, signal, onFileRead }, stationsOnly)) {
      const redirected = row.writingRepresentativeId && row.writingRepresentativeId !== row.id;
      const representative = redirected ? await resolve(row.writingRepresentativeId) : reconcileCanonicalPlaceTaxonomy(row);
      if (!representative || seen.has(representative.id) || mode !== 'ultra' && !rail(row) || !visible(representative)) continue;
      seen.add(representative.id);
      const xy = project(representative.coordinates); if (xy) consider(...xy, () => redirected ? representative : hydrate(row, Boolean(spatial)), representative);
    }
  }
  // A redirected representative can originate in another shard. Preserve the stream's shard order on a nested view.
  function viewportSources(regionCode, bounds, mode) {
    if (!overture || !spatial) return JSON.stringify(bounds);
    const options = { regionCode, bounds };
    return JSON.stringify((mode === 'ultra' ? [true, false] : [true]).map(stations =>
      orderedSpatialParts(options, stations).map(part => part.path)));
  }
  async function nearby(entity, { radiusMeters = 800, limit = 8 } = {}) {
    const point = coordinate(entity.coordinates); if (!Number.isFinite(point?.longitude) || !Number.isFinite(point?.latitude)) return [];
    const latitude = radiusMeters / 110500, longitude = radiusMeters / (110500 * Math.max(0.01, Math.cos(point.latitude * Math.PI / 180)));
    const a = project({ longitude: point.longitude - longitude, latitude: point.latitude - latitude }), b = project({ longitude: point.longitude + longitude, latitude: point.latitude + latitude });
    const bounds = a && b ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])] : undefined;
    const found = [];
    for await (const row of spatialRows({ bounds })) {
      if (row.id === entity.id || sources(row).includes(entity.id)) continue;
      const distanceMeters = placeDistanceMeters(entity, row);
      if (distanceMeters <= radiusMeters) found.push({ ...hydrate(row, Boolean(spatial)), distanceMeters });
    }
    return found.sort((a, b) => a.distanceMeters - b.distanceMeters || a.id.localeCompare(b.id)).slice(0, limit);
  }
return { resolve, resolveLight, resolveLights, peerDetails, peerRows, facilityMemberIds, peerAreaRows, resolveReference, geographicNodes, activationCandidates, livingAreas, search, scanSearch, searchResultItem, searchSpatialContext, adminMemberBounds, searchIndexFields, summary, children, position, viewport, viewportSources, nearby, clear() { mediumMap?.clear(); districtStore?.clear(); foldedActivationPrefixes = null; hydratedRows = new WeakMap(); projectedBlocks = new WeakMap(); cache.clear(); lightCache.clear(); spatialCache.clear(); stationCache.clear(); areaCache.clear(); activationCache.clear(); summaries.clear(); geographicLoads.clear(); parentNames.clear(); directAncestorNames.clear(); geographicContexts.clear(); districtContainers.clear(); administrativeNames.clear(); lookupCandidates?.clear?.(); searchDocuments = new WeakMap(); } };
}
