import {subjectScopeParent} from './environment-directory.js';

// An activity keeps its former binding address after its single-entry directory is removed.
const indexes = new WeakMap();
const ownedSubjects = new WeakMap();

export function environmentSubjectName(category, fragment) {
  if (fragment.subjectName) return fragment.subjectName;
  if (category.layer === 'TN') return category.name;
  if (fragment.standingBody) return fragment.title.trim() || category.name;
  if (fragment.title === category.name || fragment.title.startsWith(category.name + '·')) return category.name;
  return fragment.displayTitle?.trim() || fragment.title.split('·')[0].trim() || category.name;
}

export function environmentSubjectKey(category,fragment) {
  const name = environmentSubjectName(category,fragment);
  return JSON.stringify([category.layer,category.id,fragment.regionId,fragment.subjectId || (name === category.name ? '' : name)]);
}

export const environmentSubjectControlId = (category,fragment) => 'LJ_MATERIAL_SUBJECT_' + encodeURIComponent(environmentSubjectKey(category,fragment));

// Legacy leaf activities keep their binding IDs. Regional keywords never become place-binding targets.
export function materialKeywordTargets(library) {
  const categories = Object.values(library?.categories || {});
  const regional = new Map();
  for (const fragment of Object.values(library?.fragments || {})) {
    if (!fragment.activationKeywords?.length || fragment.subjectId) continue;
    const category = library.categories[fragment.categoryId];
    if (category?.layer !== 'TN' && category?.layer !== 'EV') continue;
    const id = environmentSubjectControlId(category,fragment);
    if (!regional.has(id)) regional.set(id,{id,layer:category.layer,activationKeywords:[],
      keywordGate:fragment.keywordGate ?? category.keywordGate});
    const words=regional.get(id).activationKeywords;
    for (const word of fragment.activationKeywords) if (!words.includes(word)) words.push(word);
  }
  return [...categories,...materialSubjectTargets(library).values(),...regional.values()];
}

// LJ-R69-MANUAL: a note is optional. Only original fragments without a mode infer it from their old paired values.
export function isManualSlice(fragment) {
  return fragment?.manualOnly ?? (fragment?.defaultEnabled === false && Boolean(fragment.scopeNote));
}

export function materialSubjectTargets(library) {
  if (!library?.fragments) return new Map();
  if (indexes.has(library.fragments)) return indexes.get(library.fragments);
  const subjects = new Map(), owners=new Map();
  for (const f of Object.values(library.fragments)) {
    const scopedSlice = isManualSlice(f);
    const category=library.categories[f.categoryId], layer = category?.layer;
    const spatial = layer === 'IN' || layer === 'EX';
    const spatialSlice = spatial && !f.ownBody;
    if (!layer || !f.subjectId && !(spatialSlice || spatial && scopedSlice)) continue;
    const id = spatialSlice ? f.id : f.subjectId || f.id;
    const owned=!spatial && category.environmentKind==='subject' && id!==f.categoryId;
    if (owned) owners.set(f.categoryId,id);
    let target = subjects.get(id);
    if (!target) {
      const name = spatialSlice ? f.sliceLabel ?? f.title : f.subjectName || f.title;
      const parentId=owned && !Object.hasOwn(f,'subjectParentId') ? category.parentId || null : subjectScopeParent(f);
      target = {id,layer,name,parentId,regionId:f.regionId,fragmentIds:[],activationKeywords:[],
        ...(layer==='TN' && {keywordGate:f.keywordGate ?? category.keywordGate}),
        ...(spatialSlice && {spatialSlice:true}),
        ...(scopedSlice && {manualOnly:true,scopeNote:f.scopeNote || ''})};
      subjects.set(id,target);
    }
    target.fragmentIds.push(f.id);
    if (layer === 'TN' || layer === 'EV') {
      for (const word of f.activationKeywords || []) if (!target.activationKeywords.includes(word)) target.activationKeywords.push(word);
    }
  }
  indexes.set(library.fragments,subjects);
  ownedSubjects.set(library.fragments,owners);
  return subjects;
}

// The storage record of a personal subject is not another selectable place attachment.
export function materialSubjectAddress(library,id) {
  if (library?.categories?.[id]?.environmentKind!=='subject' || !library.fragments) return id;
  materialSubjectTargets(library);
  return ownedSubjects.get(library.fragments).get(id) || id;
}

// LJ-R67-TARGET: a weather or event folder organizes subjects but is never a place attachment.
const environmentTargets = new WeakMap();
export function isEnvironmentDirectory(library,id) {
  const target=library?.categories?.[id];
  if (!target || target.layer!=='TN' && target.layer!=='EV') return false;
  if (target.environmentKind) return target.environmentKind==='folder';
  let index=environmentTargets.get(library);
  if (!index || index.categories!==library.categories || index.fragments!==library.fragments) {
    const leaves=new Set(), directories=new Set();
    for (const c of Object.values(library.categories)) {
      if (c.parentId) directories.add(c.parentId);
      if (c.environmentKind==='subject') leaves.add(c.id);
    }
    for (const f of Object.values(library.fragments || {})) {
      if (f.subjectId) directories.add(f.categoryId);
      else leaves.add(f.categoryId);
    }
    for (const key of directories) leaves.delete(key);
    index={categories:library.categories,fragments:library.fragments,leaves};
    environmentTargets.set(library,index);
  }
  return !index.leaves.has(id);
}

export function canAddPlaceBinding(library,id) {
  return Boolean(materialBindingTarget(library,id)) && materialSubjectAddress(library,id)===id && !isEnvironmentDirectory(library,id);
}

// A published activity has its own ID. A regional weather term shares one ID across regions.
export const environmentBindingId = f => f.subjectId || f.categoryId;

export function environmentBindingState(linksByTarget,fragment,library) {
  const state={attached:false,paused:false};
  const id=environmentBindingId(fragment);
  const links=linksByTarget?.get(id);
  if (!links || isEnvironmentDirectory(library,id)) return state;
  for (const link of links) {
    if (link.autoTypeOverride) continue;
    if (link.enabled===false) state.paused=true;
    else state.attached=true;
  }
  return state;
}

export function materialBindingTarget(library,id) {
  return library?.categories?.[id] || materialSubjectTargets(library).get(id);
}
