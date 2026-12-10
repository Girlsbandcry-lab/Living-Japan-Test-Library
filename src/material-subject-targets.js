// An activity keeps its former binding address after its single-entry directory is removed.
const indexes = new WeakMap();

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
    for (const word of f.activationKeywords || []) if (!target.activationKeywords.includes(word)) target.activationKeywords.push(word);
  }
  indexes.set(library.fragments,subjects);
  return subjects;
}

export function materialBindingTarget(library,id) {
  return library?.categories?.[id] || materialSubjectTargets(library).get(id);
}
