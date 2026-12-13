import {environmentSubjectControlId, materialPackageId, materialScopedSwitchId} from './material-library.js';
import {BUILTIN_METRO_TN_FRAGMENTS} from './builtin-metro-tn-materials.js';
import {isEnvironmentLayer} from './environment-standing-body.js';
import {prunePersonalPlaces} from './personal-place-data.js';

// LJ-R62-GROUND-SUBJECT: only the touched subject's overlays, order and prose slots are written.
export function stageSliceOrder(state,data,categoryId,orderedIds) {
  if (!orderedIds?.length) return;
  const rows=state.materialLibrary.fragments, live=data.materialLibrary.fragments;
  const selected=new Set(orderedIds);
  if (selected.size!==orderedIds.length) throw Error('切片顺序中存在重复编号');
  for (const id of orderedIds) {
    const row = live[id] || rows[id];
    if (row?.categoryId!==categoryId || row.ownBody || row.environmentRole==='base') throw Error('条件切片已变更，请重新打开');
  }
  const previous=Object.keys(live).filter(id=>selected.has(id)).concat(Object.keys(rows).filter(id=>!live[id] && selected.has(id)));
  if (orderedIds.every((id,i)=>id===previous[i])) return;
  orderedIds.forEach((id,sliceOrder)=>{rows[id]={...rows[id],id,categoryId,sliceOrder};});
}

function clearPiece(state,id) {
  const pid=materialPackageId(id);
  delete state.materialLibrary.fragments[id];
  for (const table of ['records','orphans']) delete state.livingJapanTextOverrides[table]['P/'+pid];
}

// LJ-R63-BINDINGS: a deleted target can also be recorded in a place's saved binding list.
export function removeMaterialBindings(state,targetIds) {
  const removed=new Set(targetIds);
  if (!removed.size) return;
  const links=state.materialLibrary?.bindings,affected=new Set();
  for (const [id,link] of Object.entries(links || {})) {
    if (removed.has(link.categoryId)) {affected.add(link.entityId);delete links[id];}
  }
  for (const table of [state.placeEdits?.created,state.placeEdits?.overrides]) {
    for (const [id,patch] of Object.entries(table || {})) {
      if (![patch.bindings,patch.bindingRemovals].some(rows=>rows?.some(link=>removed.has(link.categoryId)))) continue;
      affected.add(id);
      if (patch.bindingRemovals) patch.bindingRemovals=patch.bindingRemovals.filter(link=>!removed.has(link.categoryId));
      patch.bindings=(patch.bindings || []).filter(link=>!removed.has(link.categoryId));
      if (!patch.bindings.length && !patch.bindingRemovals?.length && (patch.bindingRemovals || !Object.values(links || {}).some(link=>link.entityId===id))) {
        delete patch.bindings;
        delete patch.bindingRemovals;
      }
      if (table===state.placeEdits.overrides && Object.keys(patch).every(k=>k==='nameSurfaceVersion')) delete table[id];
    }
  }
  if (affected.size) prunePersonalPlaces(state,affected);
}

export function removeMaterialSlices(state,data,category,removedIds) {
  const hidden = new Set(category.hiddenSliceIds || []);
  for (const id of removedIds) {
    const source = data.materialLibrary.fragments[id];
    if (source?.categoryId!==category.id || source.ownBody || source.environmentRole==='base') throw Error('条件切片已变更，请重新打开');
    if (source.builtin || data.sharedMaterials?.fragments?.[id] || data.boardMaterials?.fragments?.[id]) hidden.add(id);
    clearPiece(state,id);
  }
  removeMaterialBindings(state,removedIds);
  if (hidden.size) category.hiddenSliceIds=[...hidden];
}

export function setScopedSliceEnabled(settings,pid,enabled) {
  (settings.packages ||= {})[pid]=enabled;
  // A default-off facility may be requested by one venue. A manual stop also blocks that request.
  const key=materialScopedSwitchId(pid);
  if (!enabled) (settings.groups ||= {})[key]=false;
  else if (settings.groups) delete settings.groups[key];
}

function sourceFragment(data,id) {
  if (!id) return;
  return data.sharedMaterials?.fragments?.[id] || data.boardMaterials?.fragments?.[id] ||
    BUILTIN_METRO_TN_FRAGMENTS.find(fragment=>fragment.id===id);
}

// Keep the original subject identifiable if its last published slice is replaced by a local base.
export function subjectSourceId(data,categoryId,ids) {
  for (const id of ids) {
    const row=data.materialLibrary.fragments[id];
    if (row?.categoryId!==categoryId) continue;
    if (sourceFragment(data,id)) return id;
    if (sourceFragment(data,row.subjectSourceId)) return row.subjectSourceId;
  }
}

export function restoreSubject(state,data,{categoryId,fragmentIds,regionId}) {
  const live=data.materialLibrary, category=live.categories[categoryId], raw=state.materialLibrary;
  if (!category) throw Error('词条已变更，请重新打开');
  const environmental=isEnvironmentLayer(category.layer);
  const pieces=Object.values(live.fragments).filter(row=>row.categoryId===categoryId);
  const ids=new Set(environmental ? fragmentIds || [] : pieces.map(row=>row.id));
  if (environmental && [...ids].some(id=>live.fragments[id]?.categoryId!==categoryId)) throw Error('所属词条已变更，请重新打开');
  const saved=raw.categories[categoryId];
  if (saved) {
    if (environmental && (!ids.size || saved.environmentKind==='subject' && pieces.every(row=>ids.has(row.id)))) {
      for (const field of ['name','parentId','environmentKind','authorRegionId']) delete saved[field];
    }
    if (!environmental) delete raw.categories[categoryId];
    else if (!ids.size) {
      delete saved.semanticEmission;
      delete saved.transitionMinutes;
    } else {
      const key=row=>environmentSubjectControlId(category,row);
      if (saved.hiddenSliceIds) {
        const originals=[...ids].map(id=>sourceFragment(data,id) || sourceFragment(data,raw.fragments[id]?.subjectSourceId)).filter(Boolean);
        const matches=new Set((originals.length ? originals : [...ids].map(id=>live.fragments[id])).map(key));
        saved.hiddenSliceIds=saved.hiddenSliceIds.filter(id=>{
          const row=sourceFragment(data,id);
          return !row || !matches.has(key(row));
        });
        if (!saved.hiddenSliceIds.length) delete saved.hiddenSliceIds;
      }
      if (saved.regionWakeModes) {
        delete saved.regionWakeModes[regionId];
        if (!Object.keys(saved.regionWakeModes).length) delete saved.regionWakeModes;
      }
      if (pieces.every(row=>ids.has(row.id))) {
        for (const field of ['activationKeywords','headingMode','displayTitle','wakeMode']) delete saved[field];
      }
    }
    if (Object.keys(saved).every(field=>field==='id')) delete raw.categories[categoryId];
  }
  if (!environmental) removeMaterialBindings(state,[...ids].filter(id=>!live.fragments[id]?.builtin && !sourceFragment(data,id)));
  for (const id of ids) clearPiece(state,id);
}
