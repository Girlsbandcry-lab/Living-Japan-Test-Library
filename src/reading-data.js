import { canonicalPlaceContext, placeIdentityIds } from './place-identities.js';
import {materialNumber} from './material-numbers.js';
import { buildEnvironmentSubjects } from './environment-material-subjects.js';
import { materialFragmentHasContent, materialPackageId } from './material-library.js';

const inventories = new WeakMap(), bindingIndexes = new WeakMap();
const append = (map,key,value) => {
  if (!map.has(key)) map.set(key,[]);
  map.get(key).push(value);
};

export function readingData(data) {
  if (inventories.has(data)) return inventories.get(data);
  const packages=new Map(), packagesByPlaceId=new Map(), spatialPackagesByCategory=new Map(), placesById=new Map(), sharedByHash=new Map();
  for (const p of data.packages || []) {
    packages.set(p.id,p);
    if (p.placeId && !p.materialAnchor && !p.materialFragmentId) append(packagesByPlaceId,p.placeId,p);
    if (p.materialFragmentId && (p.layer === 'IN' || p.layer === 'EX')) append(spatialPackagesByCategory,p.categoryId,p);
    if (p.sharedBodyRef) append(sharedByHash,p.sharedBodyRef.hash,p);
  }
  for (const place of data.places || []) {
    for (const id of [place.placeId,place.sourceObjectId]) if (id && !placesById.has(id)) placesById.set(id,place);
  }
  const index={packages,packagesByPlaceId,spatialPackagesByCategory,placesById,sharedByHash,
    controls:new Map((data.controlGroups || []).map(g=>[g.controlGroupId,g])),
    segments:new Map((data.calendarSegments || []).map(s=>[s.id,s]))};
  inventories.set(data,index);
  return index;
}

// LJ-SPATIAL-SUBJECT-READER: directory and diagnostic links open the same category, with each slice independently addressable.
export function spatialReadingSubject(data, entity, readingOnly) {
  const library = data.materialLibrary;
  const categoryId = library?.fragments?.[entity.materialFragmentId]?.categoryId;
  const category = library?.categories?.[categoryId];
  if (category?.layer !== 'IN' && category?.layer !== 'EX') return entity;
  const packages = readingData(data).spatialPackagesByCategory.get(categoryId) || [];
  const fragments = library.fragments;
  const visible = readingOnly ? packages.filter(p => materialFragmentHasContent(fragments[p.materialFragmentId], p, data)) : packages;
  const own = visible.find(p => fragments[p.materialFragmentId].ownBody);
  const packageIds = [...(own ? [own.id] : []), ...visible.filter(p => p !== own).map(p => p.id)];
  return { ...entity, id: 'material-category:' + categoryId, name: category.name, spatialCategoryId: categoryId, packageIds };
}

// LJ-SLICE-LABEL · 正式短名可留空，独立阅读时按片号区分。
export function readingSliceName(library,fragment,legacy) {
  return Object.hasOwn(fragment,'sliceLabel') ? String(fragment.sliceLabel ?? '').trim() || materialNumber(library,fragment,'S') : legacy;
}

const environmentReaders = new WeakMap();
export function environmentReadingSubject(data, entity) {
  const library = data.materialLibrary;
  const category = library?.categories?.[library.fragments[entity.materialFragmentId]?.categoryId];
  if (!category || !['TN','EV'].includes(category.layer)) return entity;
  let entries = environmentReaders.get(data);
  if (!entries) {
    entries = new Map();
    for (const subject of buildEnvironmentSubjects(data)) {
      const rows = subject.base ? [{fragment:subject.base,title:'常设基底'}, ...subject.slices] : subject.slices;
      const titles = Object.fromEntries(rows.map(({fragment,title})=>[materialPackageId(fragment.id),fragment===subject.base ? title : readingSliceName(library,fragment,title)]));
      const info = {id:'environment-subject:'+subject.id,name:subject.name,environmentTitles:titles,packageIds:Object.keys(titles)};
      for (const {fragment} of rows) entries.set(fragment.id,info);
    }
    environmentReaders.set(data,entries);
  }
  return {...entity,...entries.get(entity.materialFragmentId)};
}

export function readingPackageIds(data,entity) {
  if (!entity) return [];
  const {packages,packagesByPlaceId}=readingData(data);
  const ids=new Set(entity.packageIds || []);
  for(const placeId of placeIdentityIds(entity,data))for(const p of packagesByPlaceId.get(placeId)||[])ids.add(p.id);
  return [...ids].filter(id=>packages.has(id) && !packages.get(id).materialAnchor);
}

function bindingIndex(data) {
  const table=data.materialLibrary?.bindings,old=bindingIndexes.get(data);
  if (old && old.table===table) return old;
  const byCategory=new Map(),byPlace=new Map();
  for (const b of Object.values(table || {})) {
    if (!b?.categoryId || !b.entityId) continue;
    const id=canonicalPlaceContext(b.entityId,data)?.id || b.entityId;
    if (!byPlace.has(id)) byPlace.set(id,new Map());
    append(byPlace.get(id),b.categoryId,b);
    if (b.autoTypeOverride) continue;
    if (!byCategory.has(b.categoryId)) byCategory.set(b.categoryId,new Map());
    const places=byCategory.get(b.categoryId);
    places.set(id,b.enabled!==false && places.get(id)!==false);
  }
  const index={table,byPlace,byCategory};
  bindingIndexes.set(data,index);
  return index;
}
export function bindingsByCategory(data) {return bindingIndex(data).byCategory;}
export function bindingsByPlace(data) {return bindingIndex(data).byPlace;}
