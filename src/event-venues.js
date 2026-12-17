import { isLivingBeltType } from './spatial-place-types.js';
import {venueKey,venueLine,venueRow,linkedVenueId,lookupVenue} from './venue-links.js';
export {venueKey} from './venue-links.js';
import {eventRegionTree} from './event-regions.js';
import { canonicalPlaceContext } from './place-identities.js';
import { registeredActivationNames, surfaceNameOf } from './place-surface-names.js';
import { foldSmartKey } from './smart-name-folding.js';

// LJ-R63-VENUE: follow actual place classifications, never their abbreviated display tags.
export function matchesVenueType(fragment,entity,library) {
  const required=fragment?.venueTypeIds;
  if (!required?.length) return true;
  if (!entity || entity.climateOnly || entity.attachedOnly) return false;
  const seen=new Set();
  for (let id of [entity.typeId,entity.materialTypeId,entity.classificationId,...(entity.typePathIds || [])]) {
    while (id && !seen.has(id)) {
      if (required.includes(id)) return true;
      seen.add(id);
      id=library?.categories?.[id]?.parentId;
    }
  }
  return false;
}

// LJ-JAPAN-EVENT-VENUE: compare a venue and the administrative path of the same scene.
function areaNames(entity, data) {
  if (!entity) return [];
  const nodes = data.canonicalPlaceContexts?.adminNodes || {};
  const path = [...(entity.adminPath?.length ? entity.adminPath : entity.adminNodes || []), entity.adminNodeId].filter(Boolean).map(ref => {
    const node = typeof ref === 'object' ? ref : nodes[ref] || entity.adminNodes?.find?.(row=>row.id===ref) || data.adminNodes?.find?.(row => row.id === ref);
    return node?.name || node?.label || (typeof ref==='string' && !ref.startsWith('admin:')?ref:null);
  }).filter(Boolean);
  if (path.length) {
    const own=entity.isAdministrative && surfaceNameOf(entity);
    if (own && !path.includes(own) && !/\s/u.test(own)) path.push(own);
    return path.map(foldSmartKey);
  }
  return entity.isAdministrative ? String(entity.name || '').split(/\s+/).filter(Boolean).map(foldSmartKey) : [];
}
const level = label => /[都道府县県]$/.test(label) ? 'pref' : /市$/.test(label) ? 'city' : /区$/.test(label) ? 'ward' : /[町村]$/.test(label) ? 'town' : null;
function inArea(rule, actual, shortName) {
  if (!rule?.length || !actual.length) return !shortName;
  const wanted = rule.map(foldSmartKey);
  for (const part of wanted) {
    if (!level(part) && !actual.includes(part) && (shortName || actual.some(label=>!level(label)))) return false;
    const sameLevel = actual.filter(label => level(part) && level(label) === level(part));
    if (sameLevel.length && !sameLevel.includes(part)) return false;
  }
  return !shortName || actual.includes(wanted.at(-1));
}

// LJ-R62-EVENT-AREA: only an explicit area-only rule authorises the whole administrative branch.
export const isEventAreaRule = rule => Boolean(rule.area?.length && !rule.anchors?.length && !rule.names?.length);
export const isEventScoped = preview => Boolean(preview?.localScope || preview?.venueScopes?.some(isEventAreaRule));
// LJ-R66-SCOPE: category and named venue constrain the same stop. A regional date notice can still list its host.
export function requiresEventVenue(fragment,layer='EV') {
  const preview=fragment.eventPreview;
  if (!preview?.placeNames?.length && !preview?.venueScopes?.length) return false;
  return Boolean(layer==='TN' || fragment.venueTypeIds?.length || isEventScoped(preview));
}

function venueMatches() {
  const result=new Set();
  Object.defineProperty(result,'byEntity',{value:new Map()});
  return result;
}
function note(result,id,row) {
  result.add(id);
  if (!row?.id) return;
  if (!result.byEntity.has(row.id)) result.byEntity.set(row.id,new Set());
  result.byEntity.get(row.id).add(id);
}
const areaRules = new WeakMap();
export function matchingEventAreas(library,data,contexts,currentLocation) {
  const result=venueMatches();
  if (!library) return result;
  let rules=areaRules.get(library);
  if (!rules) {
    rules=[];
    for (const fragment of Object.values(library.fragments || {})) {
      for (const rule of fragment.eventPreview?.venueScopes || []) {
        if (isEventAreaRule(rule)) rules.push({id:fragment.id,area:rule.area.map(foldSmartKey),areaId:rule.areaId});
      }
    }
    areaRules.set(library,rules);
  }
  if (!rules.length) return result;
  const places=(contexts || []).filter(row=>!row.attachedOnly && !row.climateOnly)
    .map(row=>row.entity || canonicalPlaceContext(row.package?.placeId,data));
  const tree=eventRegionTree(data);
  const location=areaNames(currentLocation,data);
  for(const row of [...places,currentLocation]) {
    if(!row)continue;
    const path=tree?.branch(row);
    const names=tree?[]:areaNames(row,data);
    if (!tree && !inArea(location,names,false)) continue;
    let ids;
    for (const {id,area,areaId} of rules) {
      if (areaId) {
        ids??=new Set(venueLine(data,row).map(n=>n.id));
        if(ids.has(areaId)) note(result,id,row);
      } else if(tree) {
        const target=tree.resolve(area,library.fragments[id].regionId).at(-1);
        if(target && path.some(node=>node.id===target.id)) note(result,id,row);
      } else {
        let i=0;
        for(const name of names) if(name===area[i]) i++;
        if(i===area.length) note(result,id,row);
      }
    }
  }
  return result;
}
const indexedLibraries=new WeakMap();
// LJ-R65-VENUE: use whole registered names for the resolved site, including table spellings with spaces.
export function createEventVenueIndex(library) {
  const index = new Map(), byPlace = new Map(), byId = new Map();
  indexedLibraries.set(index,{library,byPlace,byId});
  const add = (name, id, group, short) => {
    if (!name) return;
    const {area=[],areaId}=group;
    const target=linkedVenueId(group,name);
    if (target) {
      if(!byId.has(target)) byId.set(target,[]);
      byId.get(target).push({id,area,areaId,short:false});
      return;
    }
    if (!index.has(name)) index.set(name, []);
    const rule={id,area,areaId,short,group,name};
    index.get(name).push(rule);
    const key=venueKey(name);
    if (!byPlace.has(key)) byPlace.set(key,[]);
    byPlace.get(key).push(rule);
  };
  for (const f of Object.values(library?.fragments || {})) {
    const venue = f.eventPreview;
    if (!venue) continue;
    const scoped = new Set();
    for (const rule of venue.venueScopes || []) {
      for (const name of rule.anchors || []) { scoped.add(name); add(name, f.id, rule, false); }
      for (const name of rule.names || []) { scoped.add(name); add(name, f.id, rule, true); }
    }
    for (const name of venue.placeNames || []) if (!scoped.has(name)) add(name, f.id, {links:venue.placeLinks}, false);
  }
  return index;
}

function laterVenueHit(previous, hit, rules, administrativeName) {
  if (!previous || hit.end > previous.end || hit.end === previous.end && hit.length > previous.length) {
    return { ...hit, rules, administrativeName };
  }
  if (hit.end === previous.end && hit.length === previous.length) {
    return { ...previous, rules: [...previous.rules, ...rules], administrativeName: previous.administrativeName && administrativeName };
  }
  return previous;
}

export function matchSceneEventVenues(index, data, entries, placeMatch, spatialContexts, scan) {
  const currentLocation = placeMatch?.activeAdministrativeContext;
  const focus = placeMatch?.selectedEntry, admin = currentLocation?.evidence;
  const currentArea = areaNames(currentLocation, data);
  const direct = (spatialContexts || []).filter(row => !row.attachedOnly && !row.climateOnly);
  const primaryArea = currentArea.length ? currentArea : areaNames(direct[0]?.entity, data);
  const {library,byPlace,byId}=indexedLibraries.get(index) || {};
  const areas=matchingEventAreas(library,data,spatialContexts,currentLocation);
  const tree=eventRegionTree(data);
  if (tree && placeMatch?.stopReason==='ambiguous_named_place' && !direct.length) return areas;
  const here=tree?.branch(currentLocation || direct[0]?.entity);
  const ambiguous=new Map();
  function inScene(rules,area,entity) {
    if (!rules.length) return rules;
    rules=rules.filter(rule=>{
      if(!rule.group)return true;
      if(!ambiguous.has(rule)) {
        const match=lookupVenue(data,rule.group,rule.name,library.fragments[rule.id]?.regionId);
        ambiguous.set(rule,match.status==='ambiguous');
      }
      return !ambiguous.get(rule);
    });
    if (!tree) return rules.filter(rule=>{
      if (rule.areaId) return venueLine(data,entity || currentLocation || direct[0]?.entity).some(n=>n.id===rule.areaId);
      return inArea(rule.area,area,rule.short) && (!entity || inArea(rule.area,primaryArea,false));
    });
    const path=entity ? tree.branch(entity) : here;
    const targets=new Set();
    const matches=rules.filter(rule=>{
      const owner=library.fragments[rule.id]?.regionId;
      if(rule.areaId) return venueLine(data,entity || currentLocation || direct[0]?.entity).some(node=>node.id===rule.areaId);
      const target=tree.resolve(rule.area,owner).at(-1);
      if (!target) return !rule.area.length && !tree.folders.has(owner);
      if (path.length) return path.some(node=>node.id===target.id);
      if (rule.short) return false;
      targets.add(target.id);
      return true;
    });
    return targets.size>1?[]:matches;
  }
  const result = venueMatches();
  for (const entry of entries) {
    const atFocus = focus && entry.messageIndex === focus.messageIndex;
    const atAdmin = admin && entry.source === admin.source && entry.historyIndex === admin.historyIndex;
    const area = (!focus || entry.messageIndex <= focus.messageIndex || atAdmin) ? primaryArea : [];
    const locationEnd = atFocus ? Math.max(-1,...(placeMatch.matches || []).map(m => m.triggerEnd ?? -1)) : -1;
    const find = scan(entry.text);
    let latest, venue;
    for (const [name, rules] of index) {
      const hit = find(name);
      if (!hit || hit.end < locationEnd) continue;
      if (atFocus && placeMatch.matches?.some(m=>m.triggerEnd===hit.end && m.position<hit.index)) continue;
      const matches = inScene(rules,area);
      if (!matches.length) continue;
      const nameKey = foldSmartKey(name);
      const administrativeName = area.includes(nameKey) ? nameKey : null;
      latest = laterVenueHit(latest, hit, matches, administrativeName);
      if (!administrativeName) venue = laterVenueHit(venue, hit, matches, null);
    }
    for (const rule of latest?.rules || []) result.add(rule.id);
    if (latest?.administrativeName && venue?.end <= latest.index) {
      // LJ-EVENT-VENUE-ADMIN-QUALIFIER: a same-sentence administrative suffix can identify the preceding venue.
      const text = String(entry.text ?? '').normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').toLocaleLowerCase();
      if (!/[。.!?;\n]/u.test(text.slice(venue.end, latest.index))) {
        for (const rule of venue.rules) {
          if (rule.area?.some(part => foldSmartKey(part) === latest.administrativeName)) result.add(rule.id);
        }
      }
    }
    if (result.size && focus && entry.messageIndex > focus.messageIndex) return result;
    if (result.size || atFocus || atAdmin) break;
  }
  const actual=[...(spatialContexts || [])];
  if (!actual.length) for(const id of placeMatch?.directPlaceIds || []) {
    const entity=venueRow(data,id);
    if (entity) actual.push({entity});
  }
  for (const context of actual) {
    if (context.climateOnly) continue;
    const row = context.entity || canonicalPlaceContext(context.package?.placeId, data);
    if (!row) continue;
    const area = areaNames(row,data);
    const path = area.length ? area : primaryArea;
    if (byId?.size) {
      for (const target of venueLine(data,row)) {
        const rules=byId.get(target.id);
        if (!rules || target.id!==row.id && !target.livingAreaRole && target.kind!=='life_area' && !isLivingBeltType(target.typeId) && !target.typePathIds?.some(isLivingBeltType)) continue;
        for(const rule of inScene(rules,path,row)) note(result,rule.id,row);
      }
    }
    for (const name of [surfaceNameOf(row),...registeredActivationNames(row),...(tree?[]:path)]) {
      const rules=byPlace?.get(venueKey(name)) || index.get(name) || [];
      for (const rule of inScene(rules,path,row)) note(result,rule.id,row);
    }
  }
  for (const [id,matches] of areas.byEntity) for(const match of matches) note(result,match,{id});
  for (const id of areas) result.add(id);
  return result;
}
