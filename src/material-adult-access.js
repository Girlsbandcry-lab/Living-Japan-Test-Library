import { isAdultPeerCategory, isNightAdultWindow } from './peer-quota-profiles.js';
import { environmentSubjectName } from './environment-material-subjects.js';
import { pointTypeIndex } from './metro-point-categories.js';
import { registeredAliasesOf, surfaceNameOf, searchableFullPlaceNames } from './place-surface-names.js';

const venueIndexes = new WeakMap();
const normalized = name => String(name || '').trim().normalize('NFKC').toLowerCase();
const namedVenues = preview => [...(preview?.placeNames || []), ...(preview?.venueScopes || []).flatMap(scope=>[...(scope.names || []),...(scope.anchors || [])])];

function venueIndex(data, types) {
  const library = data.materialLibrary || {}, canonical = data.canonicalPlaceContexts?.rows;
  const cached = venueIndexes.get(library);
  if (cached && cached.canonical === canonical && cached.places === library.places && cached.types === types && cached.bindings === library.bindings && cached.legacy === data.places) return cached;
  const rows = new Map();
  for (const row of data.places || []) if (row.placeId || row.id) rows.set(row.placeId || row.id,row);
  for (const [id,row] of Object.entries(canonical || {})) rows.set(id,row);
  for (const [id,row] of Object.entries(library.places || {})) rows.set(id,{...rows.get(id),...row});
  const byId = new Map(), byName = new Map();
  function names(row) {
    return [surfaceNameOf(row), ...registeredAliasesOf(row), ...searchableFullPlaceNames(row)].map(normalized).filter(Boolean);
  }
  for (const [id,row] of rows) {
    const direct = row.materialTypeId || row.typeId || row.classificationId || row.peer?.materialTypeId;
    const paths = (direct ? [direct,...(types.byId.get(direct)?.pathIds || [])] : row.typePathIds || row.peer?.typePathIds || [row.categoryCode]).filter(id=>typeof id==='string');
    if (!paths.some(type=>isAdultPeerCategory(type,types))) continue;
    const place = {id,paths,names:names(row)};
    byId.set(id,place);
    for (const name of place.names) {
      if (!byName.has(name)) byName.set(name,[]);
      byName.get(name).push(place);
    }
  }
  if (byName.size) for (const [id,row] of rows) {
    if (byId.has(id)) continue;
    for (const name of names(row)) byName.delete(name);
  }
  const bound = new Map();
  for (const b of Object.values(library.bindings || {})) {
    if (b.enabled === false || !byId.has(b.entityId)) continue;
    if (!bound.has(b.categoryId)) bound.set(b.categoryId,[]);
    bound.get(b.categoryId).push(byId.get(b.entityId));
  }
  const result = {byId,byName,bound,canonical,places:library.places,types,bindings:library.bindings,legacy:data.places};
  venueIndexes.set(library,result);
  return result;
}

// LJ-QUEUE-3.3: both the semantic directory and runtime use the same authored associations and story clock.
export function createAdultMaterialAccess(data = {},settings = {},{storyState,explicitText,explicitPlaceIds = []} = {}) {
  const mode = settings.adultPlacesMode || 'hidden';
  if (mode === 'preset' || (mode === 'night_open' && isNightAdultWindow(storyState))) return ()=>true;
  const library = data.materialLibrary || {}, categories = library.categories || {};
  const types = pointTypeIndex(data), text = normalized(explicitText);
  const ids = new Set(explicitPlaceIds);
  const named = value => Boolean(value && text.includes(normalized(value)));
  let venues, explicitVenues;
  const getVenues = () => venues ||= venueIndex(data,types);
  const hasBindings = Object.keys(library.bindings || {}).length > 0;
  return (fragment,category = categories[fragment?.categoryId]) => {
    if (category?.layer !== 'TN' && category?.layer !== 'EV') return true;
    let marked = fragment?.adultOnly === true;
    const visited = new Set();
    for (let at=category; at && !visited.has(at.id); at=categories[at.parentId]) {
      visited.add(at.id);
      if (at.adultOnly === true) {marked=true;break;}
    }
    const venueTypes = [fragment?.typeId,...(fragment?.eventPreview?.venueTypeIds || [])].filter(id=>isAdultPeerCategory(id,types));
    const places = hasBindings ? [...(getVenues().bound.get(category.id) || []),...(getVenues().bound.get(fragment.subjectId) || [])] : [];
    for (const name of namedVenues(fragment?.eventPreview)) places.push(...(getVenues().byName.get(normalized(name)) || []));
    if (!marked && !venueTypes.length && !places.length) return true;
    if (mode !== 'night_open') return false;
    if (fragment?.title && named(environmentSubjectName(category,fragment))) return true;
    if (places.some(p=>ids.has(p.id) || p.names.some(name=>getVenues().byName.has(name) && named(name)))) return true;
    if (!venueTypes.length || (!text && !ids.size)) return false;
    explicitVenues ||= [...getVenues().byId.values()].filter(p=>ids.has(p.id) || p.names.some(name=>getVenues().byName.has(name) && named(name)));
    return explicitVenues.some(p=>venueTypes.some(t=>p.paths.includes(t) || p.paths.some(id=>id.startsWith(t+'.'))));
  };
}
