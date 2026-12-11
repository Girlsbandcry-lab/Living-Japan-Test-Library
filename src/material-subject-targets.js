// An activity keeps its former binding address after its single-entry directory is removed.
const indexes = new WeakMap();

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
    if (!regional.has(id)) regional.set(id,{id,layer:category.layer,activationKeywords:fragment.activationKeywords});
  }
  return [...categories,...materialSubjectTargets(library).values(),...regional.values()];
}

export function materialSubjectTargets(library) {
  if (!library?.fragments) return new Map();
  if (indexes.has(library.fragments)) return indexes.get(library.fragments);
  const subjects = new Map();
  for (const f of Object.values(library.fragments)) {
    const scopedSlice = f.scopeNote && f.defaultEnabled === false;
    if (!f.subjectId && !scopedSlice) continue;
    const layer = library.categories[f.categoryId]?.layer;
    if (!layer) continue;
    const id = f.subjectId || f.id;
    let target = subjects.get(id);
    if (!target) {
      target = {id,layer,name:f.subjectName || f.title,parentId:f.categoryId,regionId:f.regionId,fragmentIds:[],activationKeywords:[],
        ...(scopedSlice && {scopeNote:f.scopeNote})};
      subjects.set(id,target);
    }
    target.fragmentIds.push(f.id);
    if (layer === 'TN' || layer === 'EV') {
      for (const word of f.activationKeywords || []) if (!target.activationKeywords.includes(word)) target.activationKeywords.push(word);
    }
  }
  indexes.set(library.fragments,subjects);
  return subjects;
}

export function materialBindingTarget(library,id) {
  return library?.categories?.[id] || materialSubjectTargets(library).get(id);
}
