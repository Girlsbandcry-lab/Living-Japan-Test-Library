// LJ-R67-BINDINGS: keep automatic exceptions independent of manual links to the same target.
export const bindingKey = link => JSON.stringify([link.categoryId, Boolean(link.autoTypeOverride)]);
export const manualLink = (rows,id) => rows.find(row=>row.categoryId===id && !row.autoTypeOverride);
export const newPlaceBinding = (categoryId, library) => {
  const category=library?.categories?.[categoryId];
  const additive=['IN','EX'].includes(category?.layer) && category.nodeRole==='place_type';
  return {categoryId, enabled:true, ...(additive && {additive:true})};
};
export const bindingChoice = row => ({
  categoryId:row.categoryId, enabled:row.enabled!==false,
  ...(row.autoTypeOverride && {autoTypeOverride:true}), ...(row.additive && {additive:true}),
});

export function bindingMap(links=[]) {
  const result=new Map();
  for(const link of links) {
    const key=bindingKey(link);
    if(!result.has(key) || link.enabled===false) result.set(key,link);
  }
  return result;
}

export function stagePlaceBindings(patch, previous, desired) {
  const next=bindingMap(desired);
  // Legacy arrays, including [], deliberately replace the whole list. New saves mask individual targets.
  if (Array.isArray(patch.bindings) && !Array.isArray(patch.bindingRemovals)) {
    patch.bindings=[...next.values()].map(bindingChoice);
    return;
  }
  const before=bindingMap(previous), edits=bindingMap(patch.bindings), removed=bindingMap(patch.bindingRemovals);
  for (const [key,old] of before) {
    const row=next.get(key);
    if (row && (old.enabled!==false)===(row.enabled!==false) && Boolean(old.additive)===Boolean(row.additive)) continue;
    if (!edits.has(key)) removed.set(key,{categoryId:old.categoryId,...(old.autoTypeOverride && {autoTypeOverride:true})});
    if (!row) edits.delete(key);
  }
  for (const [key,row] of next) {
    const old=before.get(key);
    if (!old || (old.enabled!==false)!==(row.enabled!==false) || Boolean(old.additive)!==Boolean(row.additive)) edits.set(key,bindingChoice(row));
  }
  if (!edits.size && !removed.size) {
    delete patch.bindings;
    delete patch.bindingRemovals;
  } else {
    patch.bindings=[...edits.values()];
    patch.bindingRemovals=[...removed.values()];
  }
}

// Backups can contain both per-place edits and the older separate binding table.
export function mergeBindingEdits(previous,incoming,libraryLinks=[]) {
  const full=incoming.bindings && !incoming.bindingRemovals;
  if (full && !incoming.bindings.length) return incoming;
  if (full && libraryLinks.length && (!previous?.bindings || previous.bindingRemovals)) {
    const active=bindingMap(libraryLinks);
    for (const row of previous?.bindingRemovals || []) active.delete(bindingKey(row));
    for (const row of previous?.bindings || []) active.set(bindingKey(row),row);
    previous={bindings:[...active.values()].map(bindingChoice)};
  }
  if (!previous?.bindings) return incoming;
  const merged={...incoming};
  if (!incoming.bindings) {
    merged.bindings=previous.bindings;
    if (previous.bindingRemovals) merged.bindingRemovals=previous.bindingRemovals;
    return merged;
  }
  const edits=bindingMap(previous.bindings);
  for (const row of incoming.bindingRemovals || []) edits.delete(bindingKey(row));
  for (const row of incoming.bindings) edits.set(bindingKey(row),row);
  merged.bindings=[...edits.values()];
  if (previous.bindingRemovals && incoming.bindingRemovals) {
    merged.bindingRemovals=[...bindingMap([...previous.bindingRemovals,...incoming.bindingRemovals]).values()];
  } else delete merged.bindingRemovals;
  return merged;
}

export function importBindingRecord(container,source,link,old) {
  const owner=link.entityId, key=bindingKey(link);
  const patch=container.placeEdits.created[owner] || container.placeEdits.overrides[owner];
  const incoming=source.placeEdits.created[owner] || source.placeEdits.overrides[owner];
  if (!patch?.bindings || incoming?.bindings && (!incoming.bindingRemovals ||
      bindingMap(incoming.bindings).has(key) || bindingMap(incoming.bindingRemovals).has(key))) return old;
  const edits=bindingMap(patch.bindings);
  const previous=edits.get(key) || (patch.bindingRemovals && (bindingMap(patch.bindingRemovals).has(key) ?
    {removed:true} : old));
  if (patch.bindingRemovals) {
    edits.delete(key);
    patch.bindingRemovals=patch.bindingRemovals.filter(row=>bindingKey(row)!==key);
  } else edits.set(key,bindingChoice(link));
  patch.bindings=[...edits.values()];
  return previous;
}
