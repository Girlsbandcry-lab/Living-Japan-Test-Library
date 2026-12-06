import { canonicalPlaceContext, placeIdentityIds } from './place-identities.js';

const inventories = new WeakMap(), bindingIndexes = new WeakMap();
const append = (map,key,value) => {
  if (!map.has(key)) map.set(key,[]);
  map.get(key).push(value);
};

export function readingData(data) {
  if (inventories.has(data)) return inventories.get(data);
  const packages=new Map(), packagesByPlaceId=new Map(), placesById=new Map(), sharedByHash=new Map();
  for (const p of data.packages || []) {
    packages.set(p.id,p);
    if (p.placeId && !p.materialAnchor && !p.materialFragmentId) append(packagesByPlaceId,p.placeId,p);
    if (p.sharedBodyRef) append(sharedByHash,p.sharedBodyRef.hash,p);
  }
  for (const place of data.places || []) {
    for (const id of [place.placeId,place.sourceObjectId]) if (id && !placesById.has(id)) placesById.set(id,place);
  }
  const index={packages,packagesByPlaceId,placesById,sharedByHash,
    controls:new Map((data.controlGroups || []).map(g=>[g.controlGroupId,g])),
    segments:new Map((data.calendarSegments || []).map(s=>[s.id,s]))};
  inventories.set(data,index);
  return index;
}

export function readingPackageIds(data,entity) {
  if (!entity) return [];
  const {packages,packagesByPlaceId}=readingData(data);
  const ids=new Set(entity.packageIds || []);
  for(const placeId of placeIdentityIds(entity,data))for(const p of packagesByPlaceId.get(placeId)||[])ids.add(p.id);
  return [...ids].filter(id=>packages.has(id) && !packages.get(id).materialAnchor);
}

export function bindingsByCategory(data) {
  if (bindingIndexes.has(data)) return bindingIndexes.get(data);
  const index=new Map();
  for (const b of Object.values(data.materialLibrary?.bindings || {})) {
    if (!b?.categoryId || !b.entityId) continue;
    const id=canonicalPlaceContext(b.entityId,data)?.id || b.entityId;
    if (!index.has(b.categoryId)) index.set(b.categoryId,new Map());
    const places=index.get(b.categoryId);
    places.set(id,b.enabled!==false && places.get(id)!==false);
  }
  bindingIndexes.set(data,index);
  return index;
}
