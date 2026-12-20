import { calendarSandboxTime,calendarSceneReader } from './calendar-sandbox.js';
import { floorPlace, priorCalendarFloor } from './story-realm-scene.js';
import { hasWorldCalendar } from './world-calendar.js';
import {checkPlaceAddress} from './place-address-check.js';
import { isPlaceEntityId } from './place-numbers.js';
import { getIdentityOverride, sanitizeIdentity } from './place-identity-overrides.js';
import { displayRepresentativeId, isSecondaryDisplayPoint, augmentDisplayRepresentative } from './place-display-representatives.js';
// LJ-CANONICAL-USER-IDENTITY-20261030: source identities share runtime lookup while personal records keep their original keys.
import { presentStation } from './station-presentation.js';
import { boardContainerLevel, boardContainerLabel } from './board-region-containers.js';
import { isRetiredLivingArea } from './living-area-retirement.js';
import { regionBackgroundRelations } from './region-selections.js';
import { bindingKey } from './place-binding-edits.js';
import { applyPlaceEdit, placeEditRecord } from './place-edits.js';
import { hasPersonalPlaceWork } from './personal-place-data.js';
import { calendarFocusPlace, isSpatialPlace } from './place-admin-context.js';
import { storyDatesIn } from './story-time-nodes.js';
import { createLivingAreaExpansion, placeListPolicy, placeTextGroupBlockReason, spatialScopes } from './living-area-expansion.js';
import { expandInternalPlaces, logicalRelatives, isAreaBoundary, nearbyPlacesEnabled, normalizePlaceExpansion, namedFloorParts } from './place-expansion-options.js';
import { isNightAdultWindow } from './peer-quota-profiles.js';
import { selectContextualPeerPlaces, storyTimeSlot } from './peer-time-weights.js';
import { effectiveFavoritePlaceIds, normalizeFavoritePlaceIds } from './place-favorites.js';
import { isHiddenPlace, normalizeHiddenPlaceIds } from './place-hidden.js';
import { channelVenueIntents, boostedCategorySetFromIntents } from './generic-venue-intents.js';
import { placeScanText } from './structured-scene-fields.js';
import { resolveScopedReserveMatch } from './reserve-chat.js';
import { bindMapSelection, markAppendedPlace } from './diagnostic-reading.js';
import { savedNumberReferences, savedShortcutIds, projectSavedNumbers, venueReferenceIds } from './personal-place-aliases.js';
import { mergePlaceExclusiveEntriesForPlace } from './place-exclusive-entries.js';
import { compactBrandKey, completePersonalMatchParents, guardPersonalActivationNames, surfaceNameOf } from './place-surface-names.js';
const unique = values => [...new Set(values.filter(value => typeof value === 'string' && value))];
const ownIds = entity => unique([entity?.legacyPlaceId, entity?.id, ...(entity?.sourceIds || []), ...(entity?.allSourceIds || [])]);

export function canonicalPlaceContext(entity, data = {}) {
  if (isRetiredLivingArea(entity)) return null;
  const index = data.canonicalPlaceContexts;
  if (!index) return null;
  const recordId = typeof entity === 'string' ? entity : entity?.id;
  if (isPlaceEntityId(recordId)) return index.rows?.[recordId] || null;
  for (const id of typeof entity === 'string' ? [entity] : ownIds(entity)) {
    const target = getIdentityOverride(id)?.id || displayRepresentativeId(id);
    const row = index.rows?.[index.aliases?.[target] || target];
    if (row) return row;
  }
  return null;
}

export function placeIdentityIds(entity) {
  const id = typeof entity === 'string' ? entity : entity?.id;
  return isPlaceEntityId(id) ? [id] : [];
}

export function placeStorageId(entity) {
  return isPlaceEntityId(entity?.id) ? entity.id : null;
}

export function personalPlaceRecord(entity, data = {}, field) {
  for (const id of placeIdentityIds(entity, data)) {
    const row = data.materialLibrary?.places?.[id];
    if (row && (field === undefined || Object.hasOwn(row, field))) return row;
  }
  return null;
}

export function placeParentContexts(entity, data = {}) {
  if (!entity) return [];
  const source = canonicalPlaceContext(entity, data) || entity, result = new Map();
  for (const edge of source.related || []) {
    if (edge.kind !== 'within') continue;
    const parent = canonicalPlaceContext(edge.id, data);
    if (parent && parent.id !== source.id && !boardContainerLevel(parent.typeId)) result.set(parent.id, { ...parent, relationKind: 'within' });
  }
  const nodes = new Map([...(data.adminNodes || []), ...Object.values(data.canonicalPlaceContexts?.adminNodes || {}), ...(source.adminNodes || [])].map(node => [node.id, node]));
  for (const id of source.adminPath || []) {
    const node = nodes.get(typeof id === 'string' ? id : id.id);
    if (!node || node.kind === 'country' && !boardContainerLevel(node.typeId) || node.id === 'admin:jp' || node.id === source.id) continue;
    result.set(node.id, { ...node, name: node.name || node.label || node.nameJa, type:boardContainerLabel(node) || '行政区', relationKind: 'administrative_parent' });
  }
  return [...result.values()];
}

export function placeDistrictContexts(entity, data = {}) {
  if (!entity) return [];
  const regions = new Map((data.mapRegions || []).map(row => [displayRepresentativeId(row.id), row]));
  const relations = regionBackgroundRelations(data.mapRegions), own = new Set(placeIdentityIds(entity, data).map(displayRepresentativeId)), result = new Map();
  for (const id of own) for (const districtId of relations.get(id) || []) {
    if (own.has(districtId) || result.has(districtId)) continue;
    const region = regions.get(districtId);
    result.set(districtId, { ...region, ...canonicalPlaceContext(districtId, data), name: region.name, relationKind: 'district_context' });
  }
  return [...result.values()];
}

export function placeBindingGroups(entity, data = {}) {
  const ids = new Set(placeIdentityIds(entity, data));
  const bindings = Object.values(data.materialLibrary?.bindings || {}).filter(binding => ids.has(binding.entityId));
  if (!canonicalPlaceContext(entity, data) && !entity.canonicalPlace) return bindings.map(binding => ({ ...binding, bindingIds: [binding.id] }));
  const groups = new Map();
  for (const binding of bindings) {
    const key = bindingKey(binding);
    if (!groups.has(key)) groups.set(key, { ...binding, enabled: true, bindingIds: [] });
    const group = groups.get(key);
    group.bindingIds.push(binding.id);
    if (binding.enabled === false) group.enabled = false;
  }
  return [...groups.values()];
}

export async function createCanonicalContextPreparer({ data, catalog, index, baseUrl, fetcher = globalThis.fetch }) {
  if (!index.canonicalPlaces) return undefined;
  const overture = index.runtimeSource?.kind === 'overture';
  const contexts = { aliases: {}, rows: {}, navigationRegions: index.navigationRegions || [], adminNodes: Object.fromEntries((index.adminNodes || []).map(node => [node.id, node])) }, resolved = new Set(), expanded = new Set(), baselineIds = new Set();
  // HD-WORK-CHILDREN · 只取已启用作品最终指定的归属，目录里临时打开的草稿不参与聊天。
  const workParentOverrides = new Set(), workChildren = new Map();
  for (const [id, row] of Object.entries(data.canonicalPlaceContexts?.rows || {})) {
    if (row.authoredParentOverride) {
      workParentOverrides.add(id);
      if (row.parentId) {
        if (!workChildren.has(row.parentId)) workChildren.set(row.parentId, []);
        workChildren.get(row.parentId).push(id);
      }
    }
    // LJ-ADMIN-EDITION: carry the selected author's aliases into the immutable base for personal restores.
    const node = contexts.adminNodes[id];
    if (!node) continue;
    const author = catalog.resolveBuiltin ? await catalog.resolveBuiltin(id) : row;
    const names = author?.searchAliases;
    if (Array.isArray(names)) contexts.adminNodes[id] = {...node, searchAliases:names, aliases:names};
  }
  let revision = 0;
  let personalContainer = {}, spatialCategories;
  const register = source => {
    if (!source?.id || isRetiredLivingArea(source) || isSecondaryDisplayPoint(source)) return null;
    source = sanitizeIdentity(augmentDisplayRepresentative(source));
    source = presentStation(source, data);
    const previous=contexts.rows[source.id];
    if (!previous || previous.canonicalIndexOnly && !source.canonicalIndexOnly || previous.needsCatalogTopology && !source.needsCatalogTopology) {
      const keys = ['id', 'name', 'nameSurfaceVersion', 'originalName', 'originalNeedsContext', 'surfaceNeedsContext', 'searchAliases', 'activationAliases', 'activationParentIds', 'parentId', 'activationName', 'conditionalTriggers', 'displayType', 'legacyPlaceId', 'aliases', 'fullNames', 'chainBrand', 'chainBrandAliases', 'chainNameSource', 'chainSearchOnlyNames', 'packageIds', 'type', 'subtype', 'typePathIds', 'categoryCode', 'kind', 'regionCode', 'adminNodeId', 'adminPath', 'adminNodes', 'coordinates', 'xy', 'bodyStatus', 'summary', 'hasSummary', 'hasBody', 'technicalShell', 'floorLabel', 'floor', 'childCount', 'needsCatalogTopology', 'officialRail', 'livingAreaRole', 'displayAnchorCoordinates', 'livingAreaBounds', 'livingAreaAnchorSource', 'materialTypeId'];
      const row = Object.fromEntries(keys.filter(key => source[key] !== undefined).map(key => [key, source[key]]));
      if (source.typeId) row.typeId = source.typeId;
      if (source.isAdministrative) row.isAdministrative = true;
      if (source.isNavigation) row.isNavigation = true;
      if (source.personalPlace) row.personalPlace = true;
      row.sourceIds = ownIds(source); row.canonicalPlace = true;
      if (source.canonicalIndexOnly) row.canonicalIndexOnly = true;
      row.related = (source.related || []).filter(edge => !isRetiredLivingArea(edge)).map(edge => ({ id: edge.id, ...(edge.kind ? { kind: edge.kind } : {}), ...(edge.membershipKind ? { membershipKind: edge.membershipKind } : {}), ...(edge.evidence !== undefined ? { evidence: edge.evidence } : {}), ...(Number.isFinite(edge.order) ? { order: edge.order } : {}), ...(Number.isFinite(edge.distanceMeters) ? { distanceMeters: edge.distanceMeters } : {}) }));
      contexts.rows[row.id] = row; revision++;
    }
    const row = contexts.rows[source.id];
    for (const id of ownIds(source)) if (contexts.aliases[id] !== row.id) { contexts.aliases[id] = row.id; revision++; }
    return row;
  };
  if (index.runtimeSource?.kind !== 'overture' && (data.runtimeTextManifest?.contextsPath || index.canonicalPlaces.baselineContextPath)) {
    const response = await fetcher(new URL(data.runtimeTextManifest?.contextsPath || 'data/national/' + index.canonicalPlaces.baselineContextPath, baseUrl));
    if (!response.ok) throw new Error('地点身份对照读取失败：' + response.status);
    const payload = await response.json();
    for (const row of Array.isArray(payload.rows) ? payload.rows : Object.values(payload.rows || {})) {
      register(row);
      // LJ-BASELINE-CONTEXT-ANCHORS-20261030: nearby snapshots expand when users later register them.
      if (row.packageIds?.length) baselineIds.add(row.id);
    }
    for (const [id, target] of Object.entries(payload.aliases || {})) if (!isRetiredLivingArea(id) && !isSecondaryDisplayPoint(id) && !getIdentityOverride(id) && contexts.rows[target]) {
      contexts.aliases[id] = target;
      contexts.rows[target].sourceIds = unique([...contexts.rows[target].sourceIds, id]);
    }
  }
  if (index.runtimeSource?.kind !== 'overture') for (const row of data.mapRegions || []) register(row);
  data.canonicalPlaceContexts = contexts;
  async function resolve(id) {
    if (isRetiredLivingArea(id)) return null;
    id = getIdentityOverride(id)?.id || displayRepresentativeId(id);
    const known = contexts.rows[contexts.aliases[id] || id];
    if (known && !known.canonicalIndexOnly && !known.needsCatalogTopology) return known;
    if (resolved.has(id)) return null;
    const entity = await catalog.resolveBuiltin?.(id) || await catalog.resolve(id);
    resolved.add(id);
    return entity?.canonicalPlace ? register(entity) : null;
  }
  async function prepareSavedAncestors(ids) {
    const visited = new Set(), queue = [...ids];
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const id = queue[cursor];
      if (visited.has(id)) continue;
      visited.add(id);
      const row = applyPlaceEdit(await resolve(id), personalContainer);
      if (row) for (const edge of row.related || []) if (edge.kind === 'within') queue.push(edge.id);
    }
  }

  async function requestPlace(id, stable, spatialCache = null) {
    if (Object.hasOwn(stable.adminNodes, id)) return null;
    const known = stable.rows[id];
    if (known && !known.canonicalIndexOnly && !known.needsCatalogTopology && !known.personalPlace) return known;
    if (spatialCache?.has(id)) return spatialCache.get(id);
    const loaded = catalog.resolveRequestPlace ? await catalog.resolveRequestPlace(id)
      : applyPlaceEdit(await catalog.resolveBuiltin?.(id) || await catalog.resolve(id), personalContainer);
    spatialCache?.set(id, loaded);
    return loaded;
  }

  // LJ-STREET-AREA-SUFFIX: keep a winning street's administrative pair and use its real enclosing living area.
  async function applyStreetRange(matchResult, engine) {
    const match = matchResult.matches?.[0];
    if (!match?.streetRange) return matchResult;
    const stable = engine.data?.canonicalPlaceContexts || contexts;
    const administrativeId = match.administrativePair.id;
    const within = row => (row.related || []).filter(edge => edge.kind === 'within').map(edge => edge.id);
    const seen = new Set([match.id]);
    const street = await requestPlace(match.id, stable);
    let next = street ? within(street) : [], firstLarge = [];
    while (next.length) {
      const ids = unique(next).filter(id => !seen.has(id));
      ids.forEach(id => seen.add(id));
      const rows = (await Promise.all(ids.map(id => requestPlace(id, stable))))
        .filter(row => isSpatialPlace(row, stable.adminNodes) && row.adminNodeId === administrativeId);
      const small = rows.filter(row => row.livingAreaRole === 'small');
      if (small.length) return streetRangeResult(matchResult, match, small.length === 1 ? small[0] : null);
      if (!firstLarge.length) firstLarge = rows.filter(row => row.livingAreaRole === 'large');
      next = rows.filter(row => row.livingAreaRole !== 'large').flatMap(within);
    }
    return streetRangeResult(matchResult, match, firstLarge.length === 1 ? firstLarge[0] : null);
  }

  function streetRangeResult(result, match, owner) {
    if (!owner) return { ...result, directPlaceIds: [], matches: [], displacedPlaces:[], addressPrefixes:[],
      stopReason: 'street_range_without_living_area', unresolvedStreetRange: match.streetRange };
    const displacedPlaces=(result.displacedPlaces || []).filter(row=>row.id!==owner.id)
      .map(row=>({...row,keptId:owner.id,keptDisplayName:owner.name}));
    return { ...result, directPlaceIds: [owner.id], displacedPlaces, matches: [{ ...match, id: owner.id, displayName: owner.name, reason: 'street_range' }] };
  }

  // LJ-MACRO-PEER-20261119: request context never enters the persistent editing graph.
  async function prepareLivingRequest(directIds, settings, engine, peerPlaceSelectionCache, explicitAdministrativePlace = null, focusedPlace = null, normalizedSettings = false, boostedPeerCategories = null, storyState = undefined, spatialPlaceCache = null) {
    const compiled = engine.data || data, stable = compiled.canonicalPlaceContexts || contexts;
    const requestRows = Object.create(null);
    if (explicitAdministrativePlace) requestRows[explicitAdministrativePlace.id] = explicitAdministrativePlace;
    const requestData = { ...compiled, canonicalPlaceContexts: { ...stable, rows: requestRows } };
    const editRows = { ...compiled.placeEdits?.overrides, ...compiled.placeEdits?.created };
    const moved = new Map();
    for (const [id, patch] of Object.entries(editRows)) {
      const row = stable.rows[id];
      if (!row || !Object.hasOwn(patch, 'parentId')) continue;
      moved.set(id, row);
    }
    const eligible = row => isSpatialPlace(row, stable.adminNodes);
    const parents = row => (row?.related || []).filter(edge => edge.kind === 'within').map(edge => requestRows[edge.id]).filter(eligible);
    const selectionSettings = normalizedSettings ? settings : engine.normalizeSettings?.(settings) || {
      ...settings, masterEnabled: settings.masterEnabled !== false, layers: settings.layers || {}, groups: settings.groups || {},
    };
    const expansion = normalizePlaceExpansion(selectionSettings.placeExpansion);
    const listPolicy=placeListPolicy(requestData,selectionSettings,personalContainer.livingJapanTextOverrides?.records,personalContainer,storyState);
    const full = new Set();
    const movedInto = new Map();
    for (const [childId,edited] of moved) for (const edge of edited.related || []) if (edge.kind==='within') {
      if (!movedInto.has(edge.id)) movedInto.set(edge.id,[]);
      movedInto.get(edge.id).push({id:childId,kind:'contains'});
    }
    function currentEdges(id,edges) {
      if (!moved.size && !workParentOverrides.size) return edges;
      const pending = workChildren.has(id) ? new Set(workChildren.get(id)) : null;
      const next = edges.filter(edge => {
        if (edge.kind !== 'contains') return true;
        if (moved.has(edge.id)) return false;
        // 同一归属保留原有顺序和关系信息，改挂或解除归属时移除原位置。
        return !workParentOverrides.has(edge.id) || pending?.delete(edge.id);
      });
      for (const childId of pending || []) {
        if (!moved.has(childId)) next.push({id:childId, kind:'contains'});
      }
      return next.concat(movedInto.get(id) || []);
    }
    async function retainFull(id) {
      if (full.has(id)) return requestRows[id];
      const place = focusedPlace?.id === id ? focusedPlace : await requestPlace(id, stable, spatialPlaceCache);
      if (!eligible(place)) return null;
      let edges = place.related || [];
      if (index.canonicalPlaces?.schemaVersion === 2 && place.canonicalPlace && catalog.requestMemberIds) {
        const memberIds = await catalog.requestMemberIds(place.id, place);
        if (memberIds?.length) {
          const knownContains = new Set(edges.filter(edge => edge.kind === 'contains').map(edge => edge.id));
          const membershipKind = ['facility', 'station'].includes(place.kind) ? 'facility_member' : undefined;
          const extra = memberIds.filter(childId => childId !== place.id && !knownContains.has(childId))
            .map(childId => ({ id: childId, kind: 'contains', ...(membershipKind ? { membershipKind } : {}) }));
          if (extra.length) edges = [...edges, ...extra];
        }
      }
      const nextEdges = currentEdges(place.id, edges);
      const containsCount = nextEdges.filter(edge => edge.kind === 'contains').length;
      const row = { ...place, related: nextEdges, ...(containsCount > (place.childCount || 0) ? { childCount: containsCount } : {}) };
      requestRows[id] = requestRows[row.id] = row;
      full.add(id); full.add(row.id);
      return row;
    }
    const queue = [...directIds], visited = new Set();
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const id = queue[cursor];
      if (visited.has(id)) continue;
      visited.add(id);
      const row = await retainFull(id);
      for (const edge of row?.related || []) if (edge.kind === 'within') queue.push(edge.id);
    }

    const up = row => logicalRelatives(row, parents, listPolicy.shell);
    const loadedOwners = [new Set(), new Set(), new Set(), new Set()];
    const hiddenSet = new Set(normalizeHiddenPlaceIds(selectionSettings.hiddenPlaceIds));
    const ancestry = new Set(queue);
    async function retainChildren(owner,allowTenants=true,ownMembers=false) {
      const promote=allowTenants && expansion.onlyIntroducedOrFavorite;
      const penetrateSubAreas = Boolean(ownMembers && owner?.livingAreaRole === 'large' && expansion.members === 'all');
      const directSubAreaIds = penetrateSubAreas ? new Set((owner.related || []).filter(e => e.kind === 'contains').map(e => e.id)) : null;
      const terminalBelts = new Set();
      const expandedOwners=loadedOwners[Number(promote) + (penetrateSubAreas ? 2 : 0)];
      let frontier = [owner];
      while (frontier.length) {
        const groups = new Map(), candidateIds = new Set(), expandableIds = new Set();
        for (const subject of frontier) {
          if (!subject || expandedOwners.has(subject.id)) continue;
          expandedOwners.add(subject.id);
          const key = subject.adminNodeId || subject.regionCode;
          const mayExpand = !terminalBelts.has(subject.id);
          const topology = mayExpand && (promote || penetrateSubAreas && subject === owner);
          if (!groups.has(key)) groups.set(key,{owner:subject, ids:new Set(), topology});
          else if (topology) groups.get(key).topology = true;
          for (const edge of subject.related || []) if (edge.kind === 'contains') {
            candidateIds.add(edge.id);
            if (mayExpand) expandableIds.add(edge.id);
            if (!requestRows[edge.id] || (penetrateSubAreas && subject === owner && !requestRows[edge.id].listedMemberIds && !full.has(edge.id))) {
              groups.get(key).ids.add(edge.id);
            }
          }
        }
        for (const group of groups.values()) {
          const ids = [...group.ids].filter(id=>!moved.has(id));
          const rows = !ids.length ? [] : catalog.requestPeerRows
            ? await catalog.requestPeerRows(ids,group.owner,{memberTopology:group.topology})
            : catalog.resolveLights ? await catalog.resolveLights(ids) : await Promise.all(ids.map(id=>catalog.resolveLight?.(id) || catalog.resolve(id)));
          for (const row of rows) if (eligible(row)) {
            const nextRow = {...row};
            if (workChildren.has(row.id) || movedInto.has(row.id) || row.related?.length && workParentOverrides.size)
              nextRow.related = currentEdges(row.id, row.related || []);
            requestRows[row.id] = requestRows[row.id] ? {...nextRow, ...requestRows[row.id], ...(nextRow.listedMemberIds ? {listedMemberIds: nextRow.listedMemberIds} : {})} : nextRow;
          }
        }
        for (const id of candidateIds) if (!requestRows[id] && moved.has(id)) requestRows[id]=moved.get(id);
        const candidates = [...candidateIds].map(id=>requestRows[id]).filter(eligible);
        const namedFloors=new Map(candidates.filter(namedFloorParts).map(r=>[r.id,r]));
        if(namedFloors.size) for(const parent of frontier) for(const edge of parent?.related || []) {
          const child=edge.kind==='contains' && namedFloors.get(edge.id);
          if (child && !child.related?.some(link=>link.kind==='within' && link.id===parent.id)) {
            child.related=[...(child.related || []),{kind:'within',id:parent.id}];
          }
        }
        if (promote) await hydrateIntros(candidates);
        else if(namedFloors.size) await hydrateIntros([...namedFloors.values()]);
        frontier = [];
        for (const row of candidates) {
          if (!expandableIds.has(row.id) || expandedOwners.has(row.id)) continue;
          const stepIntoSmallBelt = Boolean(directSubAreaIds?.has(row.id) && row.livingAreaRole === 'small' && !isHiddenPlace(row, hiddenSet, requestData) && !placeTextGroupBlockReason(selectionSettings, row));
          if (!stepIntoSmallBelt && !listPolicy.shell(row) && (!promote || ancestry.has(row.id) || !listPolicy.promote(row))) continue;
          if (stepIntoSmallBelt) terminalBelts.add(row.id);
          const known = new Set((row.related || []).filter(edge=>edge.kind==='contains').map(edge=>edge.id));
          if (full.has(row.id)) frontier.push(row);
          else if (row.listedMemberIds) {
            const missing=row.listedMemberIds.filter(id=>!known.has(id));
            row.related=currentEdges(row.id,[...(row.related || []),...missing.map(id=>({id,kind:'contains'}))]);
            frontier.push(row);
          } else if (known.size && !(row.canonicalIndexOnly && row.childCount>known.size)) {
            row.related=currentEdges(row.id,row.related);
            frontier.push(row);
          } else frontier.push(await retainFull(row.id));
        }
      }
    }
    const topAreasByAdmin=new Map();
    async function retainSiblings(row) {
      const owners = up(row);
      for (const owner of owners) await retainChildren(owner,false);
      if (!owners.length && row.livingAreaRole === 'large' && row.adminNodeId && !topAreasByAdmin.has(row.adminNodeId)) {
        const areas = catalog.requestPeerAreaRows ? await catalog.requestPeerAreaRows(row)
          : await catalog.browseChildren(row.adminNodeId, {limit: Number.MAX_SAFE_INTEGER});
        const sameLevel=areas.filter(area=>area.livingAreaRole==='large' && area.adminNodeId===row.adminNodeId);
        topAreasByAdmin.set(row.adminNodeId,sameLevel);
        for (const area of sameLevel) if (!requestRows[area.id]) requestRows[area.id] = {...area};
      }
    }
    for (const id of directIds) {
      const subject = requestRows[id];
      if (!subject) continue;
      if (placeTextGroupBlockReason(selectionSettings,subject))continue;
      const {venues,areas,regions,outer}=spatialScopes(subject,up);
      const ownChildren=expandInternalPlaces(subject, expansion) && expansion.memberLimit>0;
      if (ownChildren) await retainChildren(subject,true,true);
      if (expansion.peerLimit && nearbyPlacesEnabled(subject, expansion)) {
        for (const parent of venues) await retainChildren(parent);
        // A physical room may satisfy the entire quota. Count only known direct siblings so an unseen floor can never prevent fallback.
        const excluded=new Set(ancestry);
        if(ownChildren) {
          const pending=[subject];
          for(let i=0;i<pending.length;i++)for(const edge of pending[i].related || []) {
            if(edge.kind!=='contains' || excluded.has(edge.id))continue;
            excluded.add(edge.id);
            const child=requestRows[edge.id];
            if(child && (listPolicy.shell(child) || listPolicy.promote(child)))pending.push(child);
          }
        }
        const owners = new Map();
        for (const venue of venues) for (const edge of venue.related || []) {
          if (edge.kind === 'contains' && !owners.has(edge.id)) owners.set(edge.id,venue);
        }
        const siblings=[...owners.keys()].map(id=>requestRows[id]).filter(row=>surfaceNameOf(row) && !excluded.has(row.id) && !listPolicy.shell(row) && !isAreaBoundary(row) && !placeTextGroupBlockReason(selectionSettings,row));
        const distinct = listPolicy.contained(siblings,row=>owners.get(row.id),undefined,{focus:subject});
        const capacity=selectContextualPeerPlaces(distinct,{settings:selectionSettings,storyState,capacityOnly:true,introducedOnly:expansion.onlyIntroducedOrFavorite,
          contentIds:expansion.onlyIntroducedOrFavorite?listPolicy.content():null,favoritePlaceIds:selectionSettings.favoritePlaceIds,hiddenPlaceIds:selectionSettings.hiddenPlaceIds,data:requestData});
        if(capacity<expansion.peerLimit) for(const area of areas.length?areas:!venues.length?regions:[])await retainChildren(area);
      }
      if (expansion.parentEnabled && expansion.parentPeersEnabled && expansion.parentPeerLimit) {
        for (const area of areas) await retainSiblings(area);
      }
      if (expansion.grandparentEnabled && expansion.grandparentPeersEnabled && expansion.grandparentPeerLimit) {
        for (const area of [...regions,...(expansion.outerAreaEnabled?outer:[])]) await retainSiblings(area);
      }
    }
    async function hydrateIntros(rows) {
      const intros = new Map();
      for (const row of rows) {
        if (!row || (!row.canonicalIndexOnly && !row.hasSummary) || row.hasSummary === false || full.has(row.id) || Object.hasOwn(row, 'summary')) continue;
        if (Object.hasOwn(placeEditRecord(row, requestData)?.fields || {}, 'summary') || personalPlaceRecord(row, requestData, 'summary') ||
          placeIdentityIds(row).some(id => typeof requestData.placeMetadata?.entities?.[id]?.summary === 'string')) continue;
        const key = row.adminNodeId || row.regionCode;
        if (!intros.has(key)) intros.set(key, { owner: { adminNodeId: row.adminNodeId, regionCode: row.regionCode }, selected: new Map() });
        intros.get(key).selected.set(row.id, row);
      }
      for (const { owner, selected } of intros.values()) {
        const details = catalog.requestPeerRows
          ? await catalog.requestPeerRows([...selected.keys()], owner, { includeSummaries: true })
          : await Promise.all([...selected.keys()].map(id => catalog.resolveRequestPlace ? catalog.resolveRequestPlace(id) : catalog.resolve(id)));
        for (const detail of details) {
          const row = selected.get(detail?.id);
          if (row) row.summary = detail.summary || '';
        }
      }
    }
    await hydrateIntros(Object.values(requestRows));
    return createLivingAreaExpansion(requestData, directIds, selectionSettings, {
      peerPlaceSelectionCache, listPolicy, topAreasByAdmin, boostedPeerCategories, storyState,
      explicitAdministrativePlaceIds: explicitAdministrativePlace ? [explicitAdministrativePlace.id] : [],
    });
  }
  let savedAliases={}, numbersKey;
  const prepare = async container => {
    if (catalog.resolvePlaceAliases) {
      const ids=savedNumberReferences(container), key=JSON.stringify(ids);
      if (key!==numbersKey) {
        savedAliases=ids.length ? await catalog.resolvePlaceAliases(ids) : {};
        numbersKey=key;
      }
      container=projectSavedNumbers(container,savedAliases);
    }
    personalContainer = {...container, spatialCategories};
    catalog.setPersonalPlaces?.(container);
    const shortcutTargets=unique(savedShortcutIds(container).filter(isPlaceEntityId));
    if (shortcutTargets.length) await Promise.all(shortcutTargets.filter(id=>!catalog.get?.(id)).map(id=>catalog.resolve(id)));
    for(const [id,row]of Object.entries(contexts.rows))if(row.personalPlace&&!hasPersonalPlaceWork(container,id)){delete contexts.rows[id];resolved.delete(id);expanded.delete(id);revision++;}
    const before = revision, library = container.materialLibrary || {};
    const edits = container.placeEdits || {};
    const ids = unique([...Object.keys(container.personalPlaces || {}),...Object.keys(container.placeBodyOverrides || {}),...Object.values(container.customSlots || {}).map(slot => slot.entityId), ...Object.keys(library.places || {}), ...Object.values(library.bindings || {}).map(binding => binding.entityId),
      ...Object.values(library.regions || {}).flatMap(row=>row.memberIds || []).filter(id=>!Object.hasOwn(contexts.adminNodes,id) && !id.startsWith('jp:pref:')),
      ...venueReferenceIds(library).filter(id=>!Object.hasOwn(contexts.adminNodes,id)),
      ...Object.keys(edits.overrides || {}), ...Object.keys(edits.created || {}), ...Object.values({ ...edits.overrides, ...edits.created }).map(row => row.parentId)]);
    if (overture) {
      await prepareSavedAncestors(ids);
      return revision !== before;
    }
    for (const id of ids) {
      const row = await resolve(id);
      if (!row || expanded.has(row.id)) continue;
      if (baselineIds.has(row.id)) {
        for (const edge of row.related) await resolve(edge.id);
      } else {
        const parents = row.related.filter(edge => edge.kind === 'within');
        for (const edge of parents) await resolve(edge.id);
        const targets = await catalog.related(row, { limit: 8, radiusMeters: 800 });
        row.related = [...parents, ...targets.filter(target => !parents.some(edge => edge.id === target.id)).map(target => {
          register(target);
          return { id: target.id, kind: target.relationKind || 'related', ...(target.relationEvidence !== undefined ? { evidence: target.relationEvidence } : {}), ...(Number.isFinite(target.sourceSelectionOrder) ? { order: target.sourceSelectionOrder } : {}), ...(Number.isFinite(target.distanceMeters) ? { distanceMeters: target.distanceMeters } : {}) };
        })];
        revision++;
      }
      expanded.add(row.id);
    }
    return revision !== before;
  };
  prepare.resolve = id => catalog.resolve(id);
  if(catalog.venueCandidates)prepare.venueCandidates = names => catalog.venueCandidates(names);
  else if(catalog.activationCandidates)prepare.venueCandidates = names => catalog.activationCandidates(names);
  prepare.venueRevision = catalog.placeEditRevision;
  prepare.setSpatialCategories = (categories, state) => {
    spatialCategories = categories;
    personalContainer = {...state, spatialCategories:categories};
    catalog.setPersonalPlaces?.(state, categories);
  };
  prepare.runtimeState = state=>projectSavedNumbers(state,savedAliases);
  prepare.storedPlaceIds = id=>[id,...Object.keys(savedAliases).filter(old=>old!==id && savedAliases[old]===id)];
  prepare.resolveBuiltin = id => catalog.resolveBuiltin?.(id);
  prepare.officialPlaceHighWater = index.identityScheme?.highWater;
  prepare.nameSurfaceVersion = index.canonicalPlaces?.nameSurfaceVersion;
  const contextBrands = new Set((index.canonicalPlaces?.contextBrandNames || []).map(compactBrandKey));
  prepare.checkPlaceAddress=options=>checkPlaceAddress({...options,catalog,contextBrands});
  prepare.browseNode = id => catalog.browseNode(id);
  // LJ-R17-CALENDAR-FOCUS: a chosen calendar location is already identified, including its explicit administrative scope.
  function expansionTime(engine,entries,focus,diagnostics,projection,choice){
    const read=calendarSceneReader(engine.data,engine.resolveRealmScene,projection,focus);
    const scene=read ? read(entries,focus,diagnostics) : {entries,realm:null};
    if(choice)return calendarSandboxTime(choice,scene.realm,scene.entries[0]);
    const timeline=scene.entries[0]?.source==='current_user'?engine.plannedStoryTime?.(scene.entries,scene.realm,diagnostics):null;
    return {timeline,state:(timeline?.anchor || engine.resolveTimeStateDetailed(scene.entries,scene.realm,diagnostics)).state};
  }
  async function prepareCalendarFocus(id,settings,engine,peerCache,spatial,normalizedSettings,messages,projection,choice) {
    if (spatial && spatial.contextRevision !== revision) {
      spatial.contextRevision = revision;
      spatial.focusById = new Map();
      spatial.resolvedPlaces = new Map();
    }
    const stable=engine.data.canonicalPlaceContexts || contexts;
    const spatialPlaceCache = spatial ? (spatial.resolvedPlaces ||= new Map()) : null;
    const place=calendarFocusPlace(stable.adminNodes[id],stable.adminNodes) || await requestPlace(id,stable,spatialPlaceCache);
    let storyState = undefined;
    const useClock = settings.placeExpansion?.timeOfDayWeighting !== false || settings.adultPlacesMode === 'night_open';
    if (useClock && Array.isArray(messages) && engine?.collectChannelEntries && engine?.resolveTimeStateDetailed) {
      const tnEntries = engine.collectChannelEntries(messages, 'TN', settings.historyDepth, 'preview', settings, normalizedSettings)
        .map(entry => ({ ...entry, text: engine.maskTrafficDurationForTimeChannel ? engine.maskTrafficDurationForTimeChannel(entry.text) : entry.text }));
      storyState=expansionTime(engine,tnEntries,place || id,undefined,projection,choice).state;
    }
    const cacheKey = storyState !== undefined ? `${id}:slot=${storyTimeSlot(storyState)}:night=${isNightAdultWindow(storyState)}` : id;
    if (spatial?.focusById?.has(cacheKey)) return spatial.focusById.get(cacheKey);
    const admin=place && (place.isAdministrative || place.type==='行政区' || stable.adminNodes[id]) ? place : null;
    const hasAdminText=admin && (Object.values(personalContainer?.placeBodyOverrides?.[id] || {}).some(r=>r.body?.trim()) ||
      [engine.data.authorPlaceExclusiveEntries?.[id],engine.data.placeExclusiveEntries?.[id],personalContainer?.placeExclusiveEntries?.[id]]
        .some(entries=>Object.values(entries||{}).some(r=>r.enabled!==false && r.body?.trim())) ||
      engine.data.packages?.some(p=>p.placeId===id && !p.materialFragmentId && !p.materialAnchor && ['EX','IN'].includes(p.layer)));
    const directPlaceIds=place && (!admin || hasAdminText)?[id]:[];
    const source={source:'calendar_focus',messageIndex:0,historyIndex:0};
    const placeMatchDiagnostics={directPlaceIds,matches:directPlaceIds.map(id=>({id,displayName:place.name||place.label,source})),
      selectedEntry:source,stayDirectLocations:[{messageIndex:0,placeIds:directPlaceIds}],activeAdministrativeContext:admin};
    const livingExpansion=await prepareLivingRequest(directPlaceIds,settings,engine,peerCache,hasAdminText?admin:null,place,normalizedSettings,null,storyState,spatialPlaceCache);
    if(admin && !hasAdminText)livingExpansion.materialContexts.push({entity:admin,climateOnly:true});
    // LJ-R77-FOCUS: an on-demand place may never enter the persistent table. Keep its local ancestry for this turn.
    const focus={directPlaceIds,focusPlace:place,placeMatchDiagnostics,livingExpansion,changed:false};
    spatial?.focusById?.set(cacheKey, focus);
    return focus;
  }
  if (overture) prepare.prepareRequest = async (messages, settings, { engine, requestType = 'normal', peerPlaceSelectionCache = {}, timeNode = false, focusPlaceId, exclusiveFocus = false, matchOnly = false, calendarTrial = false, calendarLocation, calendarProjection, calendarState, normalizedSettings = false } = {}) => {
    const before = revision;
    if (settings.masterEnabled === false) return { directPlaceIds: [], changed: false,
      placeMatchDiagnostics: { directPlaceIds: [], matches: [], stopReason: 'master_disabled' } };
    if(calendarTrial && focusPlaceId)return prepareCalendarFocus(focusPlaceId,settings,engine,peerPlaceSelectionCache,calendarLocation,normalizedSettings,messages,calendarProjection,calendarState);
    const entries = engine.collectChannelEntries(messages, 'EX', settings.historyDepth, requestType, settings, normalizedSettings);
    const currentEntry = entries[0]?.source === 'current_user' ? entries[0] : null;
    const sharedEntry = timeNode?.sharedPlaceText && currentEntry ? {...currentEntry,text:timeNode.sharedPlaceText} : null;
    if (timeNode && currentEntry) currentEntry.itineraryDestination = true;
    bindMapSelection(catalog,messages,currentEntry);
    const prior=entries.at(-1)?.previousTaggedLocation;
    const recallEntries = [...entries,sharedEntry,prior].filter(Boolean);
    const addresses=recallEntries.map(entry=>entry===prior ? entry.text : entry.locationBoundary)
      .filter(name=>name && /[a-z0-9]{2}/iu.test(name.normalize('NFKC')));
    const recalled=await catalog.activationCandidates(recallEntries.map(entry=>placeScanText(entry.text)),{addresses});
    const guarded = await completePersonalMatchParents(guardPersonalActivationNames(recalled,contextBrands),catalog);
    const candidates = catalog.unassignedFor ? await Promise.all(guarded.map(async row => {
      const unassigned = row.unassigned || await catalog.unassignedFor(row);
      return unassigned ? {...row,unassigned,adminNodeId:row.adminNodeId || unassigned.adminNodeId} : row;
    })) : guarded;
    let storyState = timeNode?.state, timeEntries, timeline;
    const needTimeForExpansion = !matchOnly && (settings.placeExpansion?.timeOfDayWeighting !== false || settings.adultPlacesMode === 'night_open');
    const needTimeForMatch = candidates.some(row => row.dateConditionalTriggers?.length);
    if (storyState === undefined && (needTimeForMatch || needTimeForExpansion) &&
        engine?.collectChannelEntries && engine?.resolveTimeStateDetailed) {
      timeEntries = engine.collectChannelEntries(messages, 'TN', settings.historyDepth, requestType, settings, normalizedSettings)
        .map(entry => ({ ...entry, text: engine.maskTrafficDurationForTimeChannel ? engine.maskTrafficDurationForTimeChannel(entry.text) : entry.text }));
      if (needTimeForMatch) storyState = (timeEntries[0]?.source === 'current_user' && engine.plannedStoryTime?.(timeEntries)?.anchor?.state) ||
        engine.resolveTimeStateDetailed(timeEntries).state;
    }
    // LJ-PLACE-MATCH-REQUEST-20261101 + LJ-CHAIN-CONTAINER-CASCADE-V3: pass unique-body & favorite signals into cascading place resolution.
    const favoritePlaceIds = effectiveFavoritePlaceIds(settings, engine?.data);
    const authoredBodyPlaceIds = new Set();
    for (const [pid, branches] of Object.entries(personalContainer?.placeBodyOverrides || {})) {
      if (Object.values(branches || {}).some(rec => typeof rec?.body === 'string' && rec.body.trim())) authoredBodyPlaceIds.add(pid);
    }
    const authorEntries = engine.data?.authorPlaceExclusiveEntries || engine.data?.placeExclusiveEntries || {};
    const userEntries = personalContainer?.placeExclusiveEntries || {};
    const exclusiveById = new Map();
    function exclusiveFor(id) {
      if (!isPlaceEntityId(id)) return [];
      if (!exclusiveById.has(id)) exclusiveById.set(id, mergePlaceExclusiveEntriesForPlace(id,authorEntries[id],userEntries[id]));
      return exclusiveById.get(id);
    }
    function hasExclusiveBody(id) {
      return (authorEntries[id] || userEntries[id]) && exclusiveFor(id).some(item => item.enabled !== false && item.body.trim());
    }
    for (const item of engine.data?.packages || []) {
      if (item?.placeId && !item.materialFragmentId && !item.materialAnchor && ['EX', 'IN'].includes(item.layer)) authoredBodyPlaceIds.add(item.placeId);
    }
    for (const row of candidates) {
      if (row?.id && ((row.bodyStatus && row.bodyStatus !== 'empty') || hasExclusiveBody(row.id))) authoredBodyPlaceIds.add(row.id);
    }
    const adminNodes = engine.data?.canonicalPlaceContexts?.adminNodes || contexts.adminNodes;
    const match = (list, extra = []) => {
      const rows = extra.length ? [...candidates,...extra.filter(row=>!candidates.some(candidate=>candidate.id===row.id))] : candidates;
      for (const row of extra) if (hasExclusiveBody(row.id)) authoredBodyPlaceIds.add(row.id);
      const matchOptions = { favoritePlaceIds, authoredBodyPlaceIds: [...authoredBodyPlaceIds], adminNodes };
      return engine.resolveCanonicalPlaceMatchDetailed
        ? engine.resolveCanonicalPlaceMatchDetailed(list, rows, storyState, matchOptions)
        : { directPlaceIds: engine.resolveCanonicalPlaceMatches(list, rows), matches: [] };
    };
    const resolveEntries = list => resolveScopedReserveMatch({entries:list,candidates,catalog,nodes:adminNodes,
      match,engine});
    let scoped = await resolveEntries(entries), matchDiagnostics = scoped.diagnostics;
    if (sharedEntry && matchDiagnostics.selectedEntry?.source !== 'current_user' &&
        matchDiagnostics.activeAdministrativeContext?.evidence?.source !== 'current_user' &&
        !matchDiagnostics.administrativeRejections?.some(row=>row.source?.source==='current_user') &&
        !matchDiagnostics.ambiguousPlaceIds?.length) {
      scoped = await resolveEntries([currentEntry,sharedEntry,...entries.slice(1)]);
      matchDiagnostics = scoped.diagnostics;
    }
    const placeMatchDiagnostics = await applyStreetRange(matchDiagnostics, engine);
    markAppendedPlace(currentEntry,placeMatchDiagnostics.matches);
    const admin = placeMatchDiagnostics.activeAdministrativeContext;
    const explicitAdministrativePlace = !placeMatchDiagnostics.directPlaceIds.length && admin && (authoredBodyPlaceIds.has(admin.id) || hasExclusiveBody(admin.id)) ? admin : null;
    if (explicitAdministrativePlace) {
      const selectedEntry = entries.find(entry => entry.historyIndex === admin.evidence?.historyIndex && entry.source === admin.evidence?.source);
      placeMatchDiagnostics.directPlaceIds = [admin.id];
      placeMatchDiagnostics.selectedEntry = selectedEntry ? { source: selectedEntry.source, historyIndex: selectedEntry.historyIndex, messageIndex: selectedEntry.messageIndex } : null;
    }
    const directPlaceIds = (exclusiveFocus && focusPlaceId)
      ? [focusPlaceId]
      : unique([focusPlaceId, ...placeMatchDiagnostics.directPlaceIds]);
    if (focusPlaceId) placeMatchDiagnostics.directPlaceIds = directPlaceIds;
    const id = directPlaceIds[0];
    const matchedPlace = scoped.rows?.find(row=>row.id===id) || candidates.find(row=>row.id===id) || (id && id!==admin?.id ? undefined : admin);
    // LJ-030: use the same canonical resolver on each relevant older floor, with the context available at that point.
    const calendarPrior=prior && hasWorldCalendar(engine.data);
    if (calendarPrior || entries.length>1 && (directPlaceIds.length && !matchOnly || hasWorldCalendar(engine.data))) {
      const stayDirectLocations = [];
      const floors=calendarPrior ? [...entries,prior] : entries;
      for (const [index,entry] of floors.entries()) {
        if (!entry.text.trim()) continue;
        const scope=index===0 ? scoped : await resolveEntries(entry===prior ? [prior] : entries.slice(index));
        const floor=index===0 ? placeMatchDiagnostics : await applyStreetRange(scope.diagnostics,engine);
        const here=floor.selectedEntry?.messageIndex === entry.messageIndex ? floor.directPlaceIds : [];
        const area=floor.activeAdministrativeContext;
        const local=area?.evidence?.historyIndex===entry.historyIndex ? area : null;
        if (here.length || local || entry.locationBoundary!=null || floor.ambiguousPlaceIds?.length || floor.ambiguousAdministrativeContext) {
          const owner=here.length ? scope.rows?.find(row=>row.id===here[0]) || candidates.find(row=>row.id===here[0]) || here[0] : local;
          const record={messageIndex:entry.messageIndex,placeIds:here,[floorPlace]:owner};
          if (entry===prior) placeMatchDiagnostics[priorCalendarFloor]=record;
          else stayDirectLocations.push(record);
        }
      }
      if (entries.length>1) placeMatchDiagnostics.stayDirectLocations = stayDirectLocations;
    }
    if (!matchOnly && !timeNode?.state && timeEntries) {
      ({timeline,state:storyState}=expansionTime(engine,timeEntries,matchedPlace || id,placeMatchDiagnostics,calendarProjection,calendarState));
    }
    if (matchOnly) return {directPlaceIds, placeMatchDiagnostics, changed:revision!==before, focusPlace:matchedPlace};
    const inEntries = settings.layers?.IN === false ? [] : engine.collectChannelEntries(messages, 'IN', settings.historyDepth, requestType, settings, normalizedSettings);
    const genericVenueIntents = channelVenueIntents(inEntries, settings.layers?.EX === false ? [] : entries,engine.data,settings);
    const boostedPeerCategories = boostedCategorySetFromIntents(genericVenueIntents);
    const livingExpansion=await prepareLivingRequest(directPlaceIds,settings,engine,peerPlaceSelectionCache,explicitAdministrativePlace,null,normalizedSettings,boostedPeerCategories,storyState);
    livingExpansion.genericVenueIntents = genericVenueIntents;
    const current = !timeNode && entries[0]?.source === 'current_user' ? messages[entries[0].messageIndex] : null;
    if (current && storyDatesIn(String(current.mes ?? current.content ?? current.text ?? ''),2).length === 2) {
      timeEntries ||= engine.collectChannelEntries(messages,'TN',settings.historyDepth,requestType,settings,normalizedSettings);
      if (timeline===undefined) timeline = engine.plannedStoryTime?.(timeEntries,undefined,placeMatchDiagnostics);
      if (timeline) {
        livingExpansion.timeNodePlaces = {};
        for (const node of timeline.nodes) {
          const messagesForNode = messages.slice(), last = messagesForNode.at(-1);
          if (!last || typeof last !== 'object') continue;
          messagesForNode[messagesForNode.length-1] = {...last,mes:node.text,content:node.text,text:node.text};
          const result = await prepare.prepareRequest(messagesForNode,settings,{engine,requestType,peerPlaceSelectionCache,timeNode:node,normalizedSettings});
          livingExpansion.timeNodePlaces[node.key] = {directPlaceIds:result.directPlaceIds,focusPlace:result.focusPlace,placeMatchDiagnostics:result.placeMatchDiagnostics,livingExpansion:result.livingExpansion};
        }
      }
    }
    if (!directPlaceIds.length && admin) {
      livingExpansion.materialContexts.push({ entity: admin, climateOnly: true });
    }
    const focusPlace = livingExpansion.entries?.find(entry=>entry.entity.id===id)?.entity || matchedPlace;
    return { directPlaceIds, focusPlace, placeMatchDiagnostics, livingExpansion, changed: revision !== before };
  };
  return prepare;
}
