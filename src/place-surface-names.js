import { cleanNameList, isPlaceholderNone } from './smart-name-folding.js';
import { isSpatialPlace } from './place-admin-context.js';

// LJ-METRO-SURFACE-NAMES: lean surface names + dual search/activation famous aliases + additive personal fullNames; originalName never searches or activates.
export const usesSurfaceNames = entity => entity?.nameSurfaceVersion === 1;

const text = value => typeof value === 'string' ? value.trim() : '';
const cleanText = value => {
  const t = text(value);
  return isPlaceholderNone(t) ? '' : t;
};
const key = value => cleanText(value).normalize('NFKC').toLocaleLowerCase().replace(/\s+/gu, ' ');

export function surfaceNameOf(entity) {
  return cleanText(entity?.name) || cleanText(entity?.label);
}

export function registeredAliasesOf(entity) {
  const seen = new Set([key(surfaceNameOf(entity))]); // LJ-007: archived names do not change registered aliases.
  seen.delete('');
  return (entity?.searchAliases || []).flatMap(value => {
    const name = cleanText(value), normalized = key(name);
    if (!normalized || seen.has(normalized)) return [];
    seen.add(normalized);
    return [name];
  });
}

const uniqueNames = names => [...new Set(names.map(cleanText).filter(Boolean))];

export function registeredActivationNames(entity) {
  const surface = surfaceNameOf(entity), archived = cleanText(entity?.originalName);
  // Famous searchAliases participate in both search and chat activation so they never need to be duplicated into fullNames.
  return uniqueNames([
    ...registeredAliasesOf(entity),
    ...(entity?.activationAliases || []).filter(name => cleanText(name) !== surface && cleanText(name) !== archived),
    cleanText(entity?.activationName) !== surface && cleanText(entity?.activationName) !== archived ? entity?.activationName : '',
    ...searchableFullPlaceNames(entity).filter(name => cleanText(name) !== surface),
  ]);
}

export function surfaceContextActivationNames(entity) {
  const surface = surfaceNameOf(entity), archived = cleanText(entity?.originalName);
  const registered = registeredActivationNames(entity);
  return uniqueNames([
    entity?.surfaceNeedsContext ? surface : '',
    ...(entity?.conditionalTriggers || []).filter(name => cleanText(name) !== archived ||
      cleanText(name) === surface && entity.surfaceNeedsContext || !entity.originalNeedsContext && registered.includes(cleanText(name))),
    ...(entity?.personalContextActivationNames || []),
  ]);
}

export function completePlaceNames(entity) {
  // Surface name always remains active; custom fullNames (personalActivationAliases) and famous searchAliases add onto it.
  return uniqueNames([surfaceNameOf(entity), ...registeredActivationNames(entity), ...surfaceContextActivationNames(entity)]);
}

export function searchableFullPlaceNames(entity) {
  const archived = key(entity?.originalName);
  return cleanNameList([...(entity?.fullNames || []), ...(entity?.personalActivationAliases || [])]).filter(name => key(name) !== archived);
}

// LJ-BASE12-DECLARED-PLACE: a stored complete activation name has authority that an index spelling does not.
export function declaredPlaceNames(entity) {
  if (entity?.personalActivationAliases || entity?.declaredFullNames) return storedPlaceNames(entity);
  const surface = key(surfaceNameOf(entity));
  return storedPlaceNames(entity).filter(name=>key(name)!==surface);
}

// Complete entities keep the original registered list, even when a player registered the surface spelling itself.
export function storedPlaceNames(entity) {
  const names = entity?.personalActivationAliases ?? entity?.declaredFullNames ?? entity?.fullNames;
  if (!names?.length) return [];
  const archived = key(entity.originalName);
  return cleanNameList(names).filter(name=>key(name)!==archived);
}

export function archivedOnlyPlaceName(entity) {
  const name = cleanText(entity?.originalName);
  if (!name) return '';
  const archived = key(name);
  return [surfaceNameOf(entity), ...registeredAliasesOf(entity)].some(term => key(term) === archived) ? '' : name;
}

export function legacyPlaceActivationNames(entity) {
  const names = entity.personalFullTriggers ?? [entity.activationName || entity.name, ...(entity.fullNames || [])];
  const archived = archivedOnlyPlaceName(entity);
  return archived ? storedPlaceNames({fullNames:names, originalName:archived}) : names;
}

export function surfaceActivationNames(entity) {
  const contextual = new Set(surfaceContextActivationNames(entity));
  return completePlaceNames(entity).filter(name => !contextual.has(name));
}

export function directSpaceParentIds(entity) {
  if (!entity || entity.parentIsNavigation) return [];
  const administrative = new Set([entity.id, entity.adminNodeId, ...(entity.adminPath || []).map(ref => ref?.id || ref)]);
  const edges = (entity.related || []).filter(edge => edge.kind === 'within');
  const ids = entity.parentId ? [entity.parentId] : [
    ...edges.filter(edge => edge.membershipKind === 'facility_member').map(edge => edge.id),
    ...edges.map(edge => edge.id), ...(entity.activationParentIds || []),
  ];
  return [...new Set(ids.filter(id => id && !administrative.has(id)))];
}

// LJ-INDOOR-PLACE-PATH: follow the selected place's real containment links in order, never a navigation directory.
export async function resolveSpatialParentChain(entity, catalog, accepts) {
  const seen = new Set([entity.id]);
  async function visit(child) {
    let firstPath = [];
    for (const id of directSpaceParentIds(child)) {
      if (seen.has(id)) continue;
      seen.add(id);
      const parent = catalog.resolveLight ? await catalog.resolveLight(id) : await catalog.resolve(id);
      if (!isSpatialPlace(parent) || parent.browseOnly) continue;
      if (parent.id !== id && seen.has(parent.id)) continue;
      seen.add(parent.id);
      if (accepts(parent)) return [parent];
      const rest = await visit(parent);
      const path = [parent, ...rest];
      if (rest.length && accepts(rest.at(-1))) return path;
      if (!firstPath.length) firstPath = path;
    }
    return firstPath;
  }
  return visit(entity);
}

export function compactBrandKey(name) {
  return key(name).replace(/\s+/gu, '');
}

export function guardPersonalActivationNames(rows, contextBrands) {
  if (!rows.some(row => row.personalActivationNames?.length)) return rows;
  const guarded = new Set();
  for (const row of rows) if (usesSurfaceNames(row)) {
    for (const term of surfaceContextActivationNames(row)) guarded.add(key(term));
  }
  return rows.map(row => {
    if (!row.personalActivationNames?.length) return row;
    const needsContext = name => guarded.has(key(name)) || contextBrands?.has(compactBrandKey(name));
    if (!row.personalActivationNames.some(needsContext)) return row;
    const result = { ...row };
    if (needsContext(row.name)) result.surfaceNeedsContext = true;
    result.personalContextActivationNames = row.personalActivationNames.filter(needsContext);
    result.personalFullTriggers = surfaceActivationNames(result);
    return result;
  });
}

export async function completePersonalMatchParents(rows, catalog) {
  const changed = new Map();
  for (const row of rows) for (const name of row.personalActivationNames || []) {
    const term = row.adminNodeId + '|' + key(name);
    if (!changed.has(term)) changed.set(term, new Set());
    changed.get(term).add(row.id);
  }
  if (!changed.size) return rows;
  return Promise.all(rows.map(async row => {
    if (!usesSurfaceNames(row) || Object.hasOwn(row, 'activationParentIds') || Array.isArray(row.related)) return row;
    const collision = (row.personalFullTriggers || row.fullNames || surfaceActivationNames(row)).some(name => {
      const ids = changed.get(row.adminNodeId + '|' + key(name));
      return ids && (ids.size > 1 || !ids.has(row.id));
    });
    if (!collision) return row;
    const full = await catalog.resolve(row.id);
    return full ? { ...row, activationParentIds: directSpaceParentIds(full) } : row;
  }));
}

export function normalizeSurfacePlaceEntity(entity) {
  if (!entity || typeof entity !== 'object') return entity;
  const out = { ...entity, nameSurfaceVersion: 1 };
  const surface = cleanText(out.name) || cleanText(out.label);
  if (surface) out.name = surface;
  const orig = cleanText(out.originalName);
  if (orig && key(orig) !== key(surface)) {
    out.originalName = orig;
  } else {
    delete out.originalName;
    delete out.originalNeedsContext;
  }
  const mergedAliases = cleanNameList([...(out.searchAliases || []), ...(out.aliases || [])]);
  out.searchAliases = registeredAliasesOf({ ...out, searchAliases: mergedAliases });
  out.aliases = out.searchAliases;
  if (Array.isArray(out.fullNames)) {
    out.fullNames = storedPlaceNames({ fullNames:out.fullNames, originalName:out.originalName });
    out.declaredFullNames = out.fullNames;
  }
  return out;
}
