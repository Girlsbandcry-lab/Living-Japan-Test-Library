import { canonicalPlaceContext } from './place-identities.js';
import { foldSmartKey } from './smart-name-folding.js';

// LJ-JAPAN-EVENT-VENUE: compare a venue and the administrative path of the same scene.
function areaNames(entity, data) {
  if (!entity) return [];
  const nodes = data.canonicalPlaceContexts?.adminNodes || {};
  const path = [...(entity.adminPath || []), entity.adminNodeId].filter(Boolean).map(ref => {
    const node = typeof ref === 'object' ? ref : nodes[ref] || data.adminNodes?.find?.(row => row.id === ref);
    return node?.name || node?.label || (typeof ref==='string' && !ref.startsWith('admin:')?ref:null);
  }).filter(Boolean);
  if (path.length) return path.map(foldSmartKey);
  return entity.isAdministrative ? String(entity.name || '').split(/\s+/).filter(Boolean).map(foldSmartKey) : [];
}
const level = label => /[都道府县県]$/.test(label) ? 'pref' : /市$/.test(label) ? 'city' : /区$/.test(label) ? 'ward' : /[町村]$/.test(label) ? 'town' : null;
function inArea(rule, actual, shortName) {
  if (!rule?.length || !actual.length) return !shortName;
  const wanted = rule.map(foldSmartKey);
  for (const part of wanted) {
    const sameLevel = actual.filter(label => level(part) && level(label) === level(part));
    if (sameLevel.length && !sameLevel.includes(part)) return false;
  }
  return !shortName || actual.includes(wanted.at(-1));
}

export function createEventVenueIndex(library) {
  const index = new Map();
  const add = (name, id, area, short) => {
    if (!name) return;
    if (!index.has(name)) index.set(name, []);
    index.get(name).push({id,area,short});
  };
  for (const f of Object.values(library?.fragments || {})) {
    const venue = f.eventPreview;
    if (!venue) continue;
    const scoped = new Set();
    for (const rule of venue.venueScopes || []) {
      if(!rule.anchors?.length && !rule.names?.length && rule.area?.length)add(rule.area.at(-1),f.id,rule.area,true);
      for (const name of rule.anchors || []) { scoped.add(name); add(name, f.id, rule.area, false); }
      for (const name of rule.names || []) { scoped.add(name); add(name, f.id, rule.area, true); }
    }
    for (const name of venue.placeNames || []) if (!scoped.has(name)) add(name, f.id, [], false);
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
  const result = new Set();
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
      const matches = rules.filter(rule => inArea(rule.area, area, rule.short));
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
  for (const context of spatialContexts || []) {
    if (context.climateOnly) continue;
    const row = context.entity || canonicalPlaceContext(context.package?.placeId, data);
    if (!row) continue;
    const area = areaNames(row,data);
    const path = area.length ? area : primaryArea;
    for (const name of [row.name || row.label,...(row.activationAliases || []),...(row.searchAliases || []),...path]) {
      for (const rule of index.get(name) || []) if (inArea(rule.area,path,rule.short) && inArea(rule.area,primaryArea,false)) result.add(rule.id);
    }
  }
  return result;
}
