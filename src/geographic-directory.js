import { shortPlaceTypeReferences } from './legacy-spatial-ids.js';
import {createPlaceRank,displayPlaceName} from './place-ranking.js';
import {createPagedPlaceOrder} from './paged-place-order.js';
import {compareRegionOrder, matchesRegionFilter, regionOrderKey} from './region-browse-order.js';
import {capitalTenantTier} from './map-levels.js';
// Campuses, museums and stadiums listed directly under area-only map subdivisions.
const promotedLandmarks = new Set(['IN_C000275', 'IN_C000276', 'IN_C000277', 'IN_C000281', 'IN_C000282', 'IN_C000283', 'IN_C000287', 'IN_C000305', 'IN_C000539', 'IN_C000540', 'IN_C000777', 'IN_C000816']);
// LJ-GEO-DIRECTORY: direct geographic edges drive browsing; identities and text stay separate.
export function createGeographicDirectory({ index, read, lookup = async () => null, mapTenantRows,
  supplements = async () => [], normalizeNode = value => value,
  readSummaryFlags, rootId = 'navigation:root', unassignedId = 'browse:unassigned' }) {
  const parts = index.canonicalPlaces?.geographicIndex?.parts || [];
  // LJ-DISTRICT-DIRECTORY-20261118
  const byDistrict = index.runtimeSource?.kind === 'overture' && parts.length > 0 &&
    parts.every(part => Array.isArray(part.adminNodeIds) && part.adminCounts);
  // LJ-COLD-DIRECT-MEMBERS-20261129: optional shard membership makes counts exact before geographic rows arrive.
  const directByAdmin = new Map(), loadedRegions = new Set(), coldNestedPlaces = new Map();
  for (const part of parts) {
    if (part.adminNodeIds?.length !== 1 || !Number.isFinite(part.count)) continue;
    const [id] = part.adminNodeIds, direct = part.adminCounts?.[id];
    if (Number.isFinite(direct)) coldNestedPlaces.set(id, (coldNestedPlaces.get(id) || 0) + Math.max(0, part.count - direct));
  }
  if (byDistrict) for (const part of parts) for (const id of part.adminNodeIds) {
    if (directByAdmin.get(id) === null) continue;
    const ids = part.adminDirectIds?.[id];
    if (!Array.isArray(ids)) { directByAdmin.set(id, null); continue; }
    const direct = directByAdmin.get(id) || new Set();
    for (const child of ids) direct.add(child);
    directByAdmin.set(id, direct);
  }
  const sources = new Map(), additional = new Map(), discovered = new Map();
  const nodes = new Map(), children = new Map(), parentRefs = new Map(), aliases = new Map();
  const reads = new Map(), regionReads = new Map(), lookups = new Map();
  let initialized = false, refreshPending, revision = 0, filterCache;
  const code = value => value == null ? '' : String(value);
  const idOf = value => typeof value === 'string' ? value : value?.id;
  const nameKey = value => String(value.name || value.label || value.nameJa || value.id).normalize('NFKC').toLocaleLowerCase();
  const compareText = (a, b) => a < b ? -1 : a > b ? 1 : 0;

  function normalizeReference(value) {
    const ref = typeof value === 'string' ? { id: value } : value;
    if (!ref?.id) return null;
    const normalized = normalizeNode({ ...ref });
    if (!normalized?.id) return null;
    aliases.set(ref.id, normalized.id);
    return { id: normalized.id, ...(ref.regionCode ? { regionCode: code(ref.regionCode) } : {}) };
  }
  function canonicalId(id) {
    if (aliases.has(id)) return aliases.get(id);
    return normalizeReference({ id })?.id || null;
  }
  function normalize(value) {
    if (!value?.id) return null;
    const row = displayPlaceName(shortPlaceTypeReferences(normalizeNode({ ...value })));
    if (!row?.id) return null;
    aliases.set(value.id, row.id);
    const { body, ...metadata } = row;
    if (row.peer) metadata.peer = shortPlaceTypeReferences(row.peer);
    metadata.name ||= row.label || row.nameJa || row.id;
    metadata.adminNodeId ||= idOf(row.adminPath?.at(-1)) || null;
    if (row.regionCode != null) metadata.regionCode = code(row.regionCode);
    if (Array.isArray(row.parents)) metadata.parents = row.parents.map(normalizeReference).filter(Boolean);
    else if (row.parentId) metadata.parents = [normalizeReference(row.parentId)].filter(Boolean);
    return metadata;
  }
  function references(row) {
    if (row.id === rootId) return [];
    if (row.parents?.length) return row.parents;
    const parent = row.adminNodeId && row.adminNodeId !== row.id ? row.adminNodeId
      : row.isAdministrative || row.isNavigation || row.id === unassignedId ? rootId : unassignedId;
    return [{ id: parent }];
  }
  function sync(id) {
    for (const ref of parentRefs.get(id) || []) {
      children.get(ref.id)?.delete(id);
      if (!children.get(ref.id)?.size) children.delete(ref.id);
    }
    parentRefs.delete(id);
    const base = sources.get(id) || discovered.get(id), extra = additional.get(id);
    if (!base && !extra) { nodes.delete(id); revision++; return; }
    const row = { ...base, ...extra };
    const textOnly = extra && !Array.isArray(extra.parents) && !extra.isAdministrative && !extra.isNavigation &&
      !extra.personalPlace && !extra.userCreated && directByAdmin.get(scope(base || extra));
    if (textOnly && base) {
      row.adminNodeId = base.adminNodeId;
      row.regionCode = base.regionCode;
    }
    nodes.set(id, row);
    const placement = textOnly ? base : row;
    const refs = [...new Map((placement ? references(placement) : []).filter(ref => ref.id !== id).map(ref => [ref.id, ref])).values()];
    parentRefs.set(id, refs);
    for (const ref of refs) {
      if (!children.has(ref.id)) children.set(ref.id, new Set());
      children.get(ref.id).add(id);
    }
    revision++;
  }
  function storeSource(raw) {
    const row = normalize(raw);
    if (!row) return;
    const previous = sources.get(row.id);
    const combined = { ...previous, ...row };
    if (previous?.parents?.length && row.parents?.length) combined.parents = [...new Map([...previous.parents, ...row.parents].map(ref => [ref.id, ref])).values()];
    sources.set(row.id, combined); sync(row.id);
  }
  async function refreshSupplements() {
    if (refreshPending) return refreshPending;
    refreshPending = (async () => {
      const values = await supplements();
      const affected = new Set([...additional.keys(), ...discovered.keys()]);
      additional.clear();
      discovered.clear();
      for (const raw of values || []) {
        const row = normalize(raw);
        if (!row) continue;
        additional.set(row.id, row); affected.add(row.id);
      }
      if (!additional.has(rootId)) { additional.set(rootId, { id: rootId, name: '地区', isNavigation: true, parents: [] }); affected.add(rootId); }
      for (const id of affected) sync(id);
      lookups.clear();
      initialized = true;
    })();
    try { await refreshPending; } finally { refreshPending = null; }
  }
  async function init() {
    if (!initialized) await refreshSupplements();
    if (refreshPending) await refreshPending;
  }
  function scope(row) {
    return byDistrict ? (row?.isAdministrative ? row.id : row?.adminNodeId) : code(row?.regionCode);
  }
  async function loadRegion(region) {
    if (!region || regionReads.has(region)) return regionReads.get(region);
    const selected = parts.filter(part => byDistrict ? part.adminNodeIds.includes(region) : (part.regionCodes || []).map(code).includes(region));
    const pending = Promise.all(selected.map(part => {
      if (!reads.has(part.path)) reads.set(part.path, (async () => {
        const payload = await read(part.path);
        for (const row of payload.nodes || []) storeSource(row);
      })().catch(error => { reads.delete(part.path); throw error; }));
      return reads.get(part.path);
    })).then(() => { loadedRegions.add(region); });
    regionReads.set(region, pending);
    try { await pending; } catch (error) { regionReads.delete(region); throw error; }
  }
  async function ensure(id, hint, expand = false) {
    await init();
    id = canonicalId(id);
    if (!id) return null;
    let row = nodes.get(id);
    if (!byDistrict && hint?.regionCode && (!row || !row.isAdministrative && !row.isNavigation)) await loadRegion(hint.regionCode);
    row = nodes.get(id) || row;
    if (!row) {
      if (!lookups.has(id)) lookups.set(id, Promise.resolve(lookup(id)));
      const found = await lookups.get(id), normalized = normalize(found);
      if (normalized) {
        await loadRegion(scope(normalized));
        id = normalized.id;
        if (!nodes.has(id)) { discovered.set(id, normalized); sync(id); }
        row = nodes.get(id);
      }
    }
    if (row?.regionCode && ((!row.isAdministrative && !row.isNavigation) || expand && (!row.isNavigation || row.id === unassignedId))) await loadRegion(scope(row));
    row = nodes.get(id) || row;
    if (!row && id === unassignedId && children.has(id)) {
      additional.set(id, { id, name: '未分区 / 独立空间', kind:'browse-unassigned', browseOnly:true, isNavigation:true, parents: [{ id: rootId }] });
      sync(id); row = nodes.get(id);
    }
    return row || null;
  }
  function coldDirectCount(baseIds, known) {
    const direct = new Set(known);
    for (const id of baseIds) {
      const base = normalizeNode({ id, ref: {} });
      if (base?.id && !Array.isArray(additional.get(base.id)?.parents)) direct.add(base.id);
    }
    return direct.size;
  }
  function metadata(row) {
    if (!row) return null;
    const known = children.get(row.id), count = known?.size || 0, district = scope(row);
    const baseIds = row.isAdministrative && directByAdmin.get(row.id);
    const loaded = !district || (baseIds ? loadedRegions.has(district) : regionReads.has(district));
    const childCount = loaded ? count : baseIds ? coldDirectCount(baseIds, known) : Math.max(count, Number(row.childCount) || 0);
    return { ...row, parents: (parentRefs.get(row.id) || []).map(ref => ({ ...ref })), childCount,
      hasChildren: childCount > 0 || !baseIds && !loaded && row.hasChildren === true };
  }
  function compare(a, b) {
    const rank = row => row.isAdministrative || row.isNavigation ? 0 : metadata(row).hasChildren ? 1 : 2;
    return rank(a) - rank(b) || compareText(nameKey(a), nameKey(b)) || compareText(a.id, b.id);
  }
  async function parents(id) {
    const row = await ensure(id);
    if (!row) return [];
    const values = await Promise.all((parentRefs.get(row.id) || []).map(ref => ensure(ref.id, ref)));
    return values.filter(Boolean).sort(compare).map(metadata);
  }
  async function allowed(entityIds) {
    if (!Array.isArray(entityIds)) return null;
    const key = JSON.stringify([...new Set(entityIds)].sort());
    if (filterCache?.key === key && filterCache.revision === revision) return filterCache.ids;
    const ids = new Set(), queue = entityIds.map(id => ({ id }));
    while (queue.length) {
      const ref = queue.pop(), id = canonicalId(ref.id);
      if (!id || ids.has(id)) continue;
      const row = await ensure(id, ref);
      if (!row) continue;
      ids.add(row.id);
      queue.push(...(parentRefs.get(row.id) || []));
    }
    filterCache = { key, revision, ids };
    return ids;
  }
  // Browse and map relatives each retain one order, shared by paging and locating a row.
  const lastOrder = new Map();
  function regionKeyBuilder(mode, favoriteIds, bodyIds) {
    const favorites = new Set(favoriteIds), bodies = new Set(bodyIds);
    const marked = (row, ids) => ids.has(row.id) || ids.has(row.legacyPlaceId) || (row.sourceIds || []).some(id => ids.has(id));
    return row => {
      const directFavorite = marked(row, favorites);
      if (mode === 'name') return regionOrderKey(row, {places:0,prose:0,favorites:0}, directFavorite);
      const seen = new Set(), stack = [row.id], countedNested = new Map();
      let places = 0, prose = 0, stars = 0;
      while (stack.length) {
        const id = stack.pop();
        if (seen.has(id)) continue;
        seen.add(id);
        const node = nodes.get(id);
        if (!node) {
          places++;
          if (bodies.has(id)) prose++;
          if (favorites.has(id)) stars++;
          continue;
        }
        if (!node.isAdministrative && !node.isNavigation && !node.browseOnly) {
          places++;
          const district = scope(node);
          if (!loadedRegions.has(district) && coldNestedPlaces.has(district) && (node.ref || node.canonicalPlace) && !directByAdmin.get(district)?.has(id)) {
            countedNested.set(district, (countedNested.get(district) || 0) + 1);
          }
        }
        if (marked(node, bodies) || node.bodyStatus === 'builtin' || node.bodyStatus === 'custom') prose++;
        if (marked(node, favorites)) stars++;
        const known = children.get(id);
        for (const child of known || []) stack.push(child);
        if (!loadedRegions.has(scope(node))) {
          const cold = directByAdmin.get(id);
          if (cold) {
            for (const child of cold) {
              if (known?.has(child)) continue;
              const base = normalizeNode({id:child,ref:{}});
              if (base?.id && !Array.isArray(additional.get(base.id)?.parents)) stack.push(base.id);
            }
          } else {
            places += Math.max(0, (Number(node.childCount) || 0) - (known?.size || 0));
          }
        }
      }
      for (const id of seen) {
        if (coldNestedPlaces.has(id) && !loadedRegions.has(id)) places += Math.max(0, coldNestedPlaces.get(id) - (countedNested.get(id) || 0));
      }
      return regionOrderKey(row, {places, prose, favorites:stars}, directFavorite);
    };
  }
  async function orderedMembers(parentId, options = {}) {
    const {entityIds, favoriteIds = [], rankContext, siblingsOf, administrativeOnly = false,
      mapChildren = false, regionOrder, regionFilter} = options;
    const parentIds = siblingsOf ? (await parents(siblingsOf)).map(row => row.id) : [parentId];
    const owners = (await Promise.all(parentIds.map(id => ensure(id, undefined, true)))).filter(Boolean);
    const included = await allowed(entityIds);
    const key = JSON.stringify([owners.map(row => row.id), siblingsOf, administrativeOnly, mapChildren, favoriteIds, regionOrder, regionFilter]);
    const version = rankContext?.version ?? rankContext;
    const slot = siblingsOf ? 'siblings' : mapChildren ? 'mapChildren' : regionOrder ? 'regions' : 'children', previous = lastOrder.get(slot);
    if (previous?.key === key && previous.revision === revision && previous.version === version && previous.included === included)
      return previous.order;
    const buildRevision = revision;
    const ranker = createPlaceRank({...rankContext, favorites:favoriteIds.length ? favoriteIds.map(canonicalId) : rankContext?.favorites});
    const members = new Set(owners.flatMap(owner => [...(children.get(owner.id) || [])]));
    if (siblingsOf) members.delete(canonicalId(siblingsOf));
    const build = async () => {
      // LJ-R24-RELATED-PLACES: promote real places through empty map subdivisions, preserving directory edges.
      const promoted = new Set();
      if (mapChildren && members.size && [...members].every(id => {
        const row = nodes.get(id);
        return (row?.peer?.livingAreaRole || row?.livingAreaRole) === 'small' && ranker.prepare(row).word !== 0;
      })) {
        for (const shellId of [...members]) {
          await ensure(shellId,undefined,true);
          for (const id of children.get(shellId) || []) {
            const row = nodes.get(id);
            const place = row?.peer || row;
            if (!place || place.livingAreaRole) continue;
            const rank = ranker.prepare(row);
            if (rank.star === 0 || rank.word === 0 || place.kind === 'station' ||
                promotedLandmarks.has(place.materialTypeId || place.classificationId)) {
              promoted.add(id);
              members.add(id);
            }
          }
        }
      }
      const buildingList=mapChildren && owners.length===1 && (owners[0].kind==='facility' || owners[0].peer?.kind==='facility');
      const lightRows=buildingList && mapTenantRows ? await mapTenantRows([...members],owners[0]) : [];
      const tenantRows=new Map(lightRows.map(row=>[row.id,row]));
      let summaryFlags;
      if (regionFilter?.oneLiner && readSummaryFlags) {
        const missing = [...members].map(id => nodes.get(id)).filter(row => row?.ref &&
          row.hasSummary == null && row.summary == null && !row.isAdministrative && !row.isNavigation);
        if (missing.length) summaryFlags = await readSummaryFlags(missing, owners[0]);
      }
      const regionKey = regionOrder && regionKeyBuilder(regionOrder, favoriteIds.length ? favoriteIds : rankContext?.favorites || [], rankContext?.bodies || []);
      const byId = new Map(), ordered = createPagedPlaceOrder((a,b) => regionOrder
        ? compareRegionOrder(a.region, b.region, regionOrder) || compareText(a.id, b.id)
        : buildingList
        ? a.tenantTier-b.tenantTier || String(a.id).localeCompare(String(b.id))
        : Number(promoted.has(b.id))-Number(promoted.has(a.id)) || ranker.compare(a.rank,b.rank) || ranker.natural(a.rank,b.rank));
      let started = performance.now(), count = 0;
      for (const id of members) {
        const row = nodes.get(id);
        if (!row || included && !included.has(id) ||
            administrativeOnly && (!(row.isAdministrative || row.type === '行政区') || row.isNavigation || row.browseOnly)) continue;
        const item = metadata(row), rank = ranker.prepare(item);
        if (summaryFlags?.has(id)) item.hasSummary = true;
        if (regionFilter && !matchesRegionFilter(item, regionFilter, rank.word === 0, true)) continue;
        const entry = {id,rank};
        if (regionKey) entry.region = regionKey(item);
        if (buildingList) entry.tenantTier=capitalTenantTier(tenantRows.get(id) || row.peer || row,entry.rank.word===0,entry.rank.star===0);
        byId.set(id,entry); ordered.add(entry);
        if (++count % 16 === 0 && members.size > 128 && performance.now() - started >= 1) {
          if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
          else await new Promise(resolve => setTimeout(resolve,0));
          started = performance.now();
        }
      }
      if (revision !== buildRevision) return orderedMembers(parentId,options);
      return {ordered,byId};
    };
    const order = build();
    lastOrder.set(slot,{key,revision:buildRevision,version,included,order});
    try { return await order; }
    catch (error) { if (lastOrder.get(slot)?.order === order) lastOrder.delete(slot); throw error; }
  }
  async function page(parentId, options = {}) {
    const {ordered} = await orderedMembers(parentId,options);
    const limit = Math.max(1, Math.floor(Number(options.limit) || 48));
    const requested = Math.max(0, Math.floor(Number(options.offset) || 0));
    const offset = options.regionOrder && requested >= ordered.size ? Math.max(0, Math.ceil(ordered.size / limit) - 1) * limit : requested;
    return {items:ordered.slice(offset,offset+limit).map(entry => metadata(nodes.get(entry.id))), total:ordered.size, offset, hasMore:offset+limit<ordered.size};
  }
  async function directMembers(id, {limit = Infinity, include} = {}) {
    const parent = await ensure(id, undefined, true);
    const result = [];
    for (const child of children.get(parent?.id) || []) {
      const row = nodes.get(child);
      if (!row || (include && !include(row))) continue;
      result.push(metadata(row));
      if (result.length >= limit) break;
    }
    return result;
  }
  let lastSubtree;
  async function descendantScope(id) {
    await init();
    if (id === rootId) return undefined;
    if (lastSubtree?.id === id && lastSubtree.revision === revision) return lastSubtree.scope;
    const start = await ensure(id, undefined, true);
    if (!start) return {ids:[], paths:[]};
    const visited = new Set([start.id]), stack = [start], paths = new Set();
    let pathsComplete = byDistrict;
    while (stack.length) {
      const parent = stack.pop(), district = scope(parent);
      if (district && !regionReads.has(district)) await ensure(parent.id, undefined, true);
      for (const childId of children.get(parent.id) || []) {
        if (visited.has(childId)) continue;
        visited.add(childId);
        const child = nodes.get(childId);
        if (child?.ref?.path) paths.add(child.ref.path);
        else if (sources.has(childId) && !child?.isAdministrative && !child?.isNavigation) pathsComplete = false;
        if (child && (child.isAdministrative || child.isNavigation || child.hasChildren || child.childCount || children.has(childId))) stack.push(child);
      }
    }
    visited.delete(start.id);
    const result = {ids:[...visited], paths:pathsComplete ? [...paths] : undefined};
    lastSubtree = {id, revision, scope:result};
    return result;
  }
  async function path(id, { pathIds = [] } = {}) {
    const preferred = pathIds.map(canonicalId).filter(value => value && value !== rootId);
    async function walk(current, prefix, seen) {
      if (current === rootId) return [];
      if (seen.has(current)) return null;
      const row = await ensure(current);
      if (!row) return null;
      const nextSeen = new Set([...seen, row.id]);
      const values = await parents(row.id), at = prefix.lastIndexOf(row.id);
      const wanted = at >= 0 ? prefix[at - 1] : prefix.at(-1);
      values.sort((a, b) => Number(b.id === wanted) - Number(a.id === wanted) || compare(a, b));
      for (const parent of values) {
        const upper = await walk(parent.id, at >= 0 ? prefix.slice(0, at) : prefix, nextSeen);
        if (upper) return [...upper, metadata(row)];
      }
      return null;
    }
    await init();
    return await walk(canonicalId(id), preferred, new Set()) || [];
  }
  async function locate(id, options = {}) {
    const {pageSize = 48, entityIds, pathIds} = options;
    const row = await ensure(id), unavailable = { status: 'unavailable', parentId: null, offset: 0, pathIds: [], entryId: row?.id || id };
    if (!row) return unavailable;
    const included = await allowed(entityIds);
    if (included && !included.has(row.id)) return { ...unavailable, status: 'filtered' };
    const chain = await path(row.id, { pathIds });
    if (!chain.length) return unavailable;
    const container = chain.slice(0, -1), parentId = container.at(-1)?.id || rootId;
    const siblings = await orderedMembers(parentId, options);
    const entry = siblings.byId.get(row.id);
    const position = entry ? siblings.ordered.indexOf(entry) : -1;
    if (position < 0) return { ...unavailable, status: included || options.regionFilter ? 'filtered' : 'unavailable' };
    const size = Math.max(1, Math.floor(Number(pageSize) || 48));
    return { status: 'found', parentId, offset: Math.floor(position / size) * size,
      pathIds: container.map(item => item.id), entryId: row.id };
  }
  // LJ-DETAIL-ANCESTORS-20261119: show every reachable parent once, with a real route for each link.
  async function ancestorPaths(id, options = {}) {
    const primary = await path(id, options);
    if (!primary.length) return [];
    const trails = [primary.slice(0, -1)], visited = new Set(), pending = new Set();
    function inspect(chain) {
      for (const row of chain) { visited.add(row.id); pending.delete(row.id); }
      for (const row of chain) for (const ref of row.parents || []) {
        if (ref.id !== rootId && !visited.has(ref.id)) pending.add(ref.id);
      }
    }
    inspect(primary);
    for (const parentId of pending) {
      pending.delete(parentId);
      visited.add(parentId);
      const branch = await path(parentId, options);
      if (!branch.length || branch.some(row => row.id === primary.at(-1).id)) continue;
      trails.push(branch);
      inspect(branch);
    }
    return trails;
  }
  return { page, directMembers, parents, path, ancestorPaths, locate, descendantScope, node: async id => metadata(await ensure(id)), refreshSupplements };
}
