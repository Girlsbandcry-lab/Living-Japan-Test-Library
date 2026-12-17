import { cleanNameList, createSmartTextScanner, isPlaceholderNone } from './smart-name-folding.js';
import { matchesWholeField, normalizeSearchText } from './search-text.js';
import { isSpatialPlace } from './place-admin-context.js';

// LJ-METRO-SURFACE-NAMES: lean surface names + dual search/activation famous aliases + additive personal fullNames; originalName never searches or activates.
export const usesSurfaceNames = entity => entity?.nameSurfaceVersion === 1;

const text = value => typeof value === 'string' ? value.trim() : '';
const cleanText = value => {
  const t = text(value);
  return isPlaceholderNone(t) ? '' : t;
};
const key = value => cleanText(value).normalize('NFKC').toLocaleLowerCase().replace(/\s+/gu, ' ');

// LJ-PILOT-LITERAL-NAME · 登记的单字店名「無」和空容器、原名、别名中的占位符分开。
export function registeredSurfaceText(entity) {
  const value=text(entity?.name);
  if(value==='無' && usesSurfaceNames(entity) && (!entity.kind || entity.kind==='poi' || entity.kind==='content_object') &&
    !entity.livingAreaRole && !entity.hasChildren && !entity.childCount)return value;
  return cleanText(value);
}
export function surfaceNameOf(entity) {
  return registeredSurfaceText(entity) || cleanText(entity?.label);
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

// LJ-NAME-TIER · 整词范围和登记来源分开。别名也保护完整字串，但不能代替它自己的上级。
export function matchesRegisteredAlias(entity, term) {
  if (!term || !entity?.searchAliases?.length) return false;
  const word = normalizeSearchText(term);
  const matches = name => matchesWholeField(normalizeSearchText(name),word);
  return Boolean(word) && !matches(surfaceNameOf(entity)) &&
    registeredAliasesOf(entity).some(matches) && !declaredPlaceNames(entity).some(matches);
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

// LJ-PILOT-JOINED-ADDRESS · 连写只在地点栏内按真实父子拆词；普通检索仍保留英文词界。
const joinText=value=>value.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/gu,'').toLocaleLowerCase();
export function placeRecallScanner(texts,joined=false) {
  const scanner=createSmartTextScanner(texts || []);
  if (!joined) return scanner;
  return {...scanner,hasMatch:term=>scanner.hasMatch(term) ||
    Boolean(term && scanner.normalizedInputs.some(line=>line.includes(joinText(term))))};
}

function addressParents(row) {
  return [...directSpaceParentIds(row),...(row.activationParentIds || []),...(row.independentAncestors || []),row.parentId];
}
export function joinedAddressTerms(value,rows,parentsOf=addressParents) {
  const joined=new Map();
  if (!value) return joined;
  const text=joinText(value);
  if (!/[a-z0-9]{2}/u.test(text)) return joined;
  const spans=[];
  for (const row of rows) {
    for (const name of completePlaceNames(row)) {
      const term=joinText(name);
      if (!term || !/^[a-z0-9]|[a-z0-9]$/u.test(term)) continue;
      for (let start=text.indexOf(term);start>=0;start=text.indexOf(term,start+1)) {
        const end=start+term.length;
        const left=/[a-z0-9]/u.test(term[0]) && /[a-z0-9]/u.test(text[start-1] || '');
        const right=/[a-z0-9]/u.test(term.at(-1)) && /[a-z0-9]/u.test(text[end] || '');
        if (left || right) spans.push({id:row.id,term,start,end,left,right,parents:new Set(parentsOf(row))});
      }
    }
  }
  // Both ends of a joined sequence must belong to whole words, even on three or more levels.
  const connects=(p,c)=>p.end===c.start && p.id!==c.id && c.parents.has(p.id);
  spans.sort((a,b)=>a.start-b.start);
  for(const hit of spans) hit.startOK=!hit.left || spans.some(p=>p.startOK && connects(p,hit));
  for(const hit of spans.reverse()){
    hit.endOK=!hit.right || spans.some(c=>c.endOK && connects(hit,c));
    if (!hit.startOK || !hit.endOK) continue;
    if (!joined.has(hit.id)) joined.set(hit.id,new Set());
    joined.get(hit.id).add(hit.term);
  }
  return joined;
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
  const surface = surfaceNameOf(out);
  if (surface) out.name = surface;
  const orig = cleanText(out.originalName);
  if (orig && key(orig) !== key(surface)) {
    out.originalName = orig;
  } else {
    delete out.originalName;
    delete out.originalNeedsContext;
  }
  const mergedAliases = cleanNameList(out.searchAliases ?? out.aliases ?? []);
  out.searchAliases = registeredAliasesOf({ ...out, searchAliases: mergedAliases });
  out.aliases = out.searchAliases;
  if (Array.isArray(out.fullNames)) {
    out.fullNames = storedPlaceNames({ fullNames:out.fullNames, originalName:out.originalName });
    out.declaredFullNames = out.fullNames;
  }
  return out;
}
