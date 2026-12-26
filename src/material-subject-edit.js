import {environmentSubjectControlId, materialPackageId, materialScopedSwitchId, rememberEnvironmentRealm} from './material-library.js';
import {JAPAN_WEATHER_FRAGMENTS} from '../data/materials/japan-weather-seasons.js';
import {isEnvironmentLayer} from './environment-standing-body.js';
import {clearSubjectRules,sourceSubjectRules,subjectRuleKey} from './environment-subject-rules.js';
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
    JAPAN_WEATHER_FRAGMENTS.find(fragment=>fragment.id===id);
}

export function saveSubjectRules(raw,data,category,original,row,ids,changes,regionId,selectedRealm) {
  const source={...original,...row};
  if(!source.id)return;
  const key=subjectRuleKey(category,source);
  const saved=raw.categories[category.id] ||= {id:category.id};
  const previous=original && saved.subjectRules?.[subjectRuleKey(category,original)];
  if(!previous && !Object.keys(changes).length)return;
  const rule={...previous,...changes};
  if(original)clearSubjectRules(saved,category,original);
  const preset=sourceSubjectRules(category,source);
  const published=sourceFragment(data,source.id) || sourceFragment(data,source.subjectSourceId);
  for(const field of Object.keys(changes)){
    const empty=field==='transitionMinutes'?null:{};
    const initial=preset?.[field] ?? published?.[field] ?? empty;
    if(field==='transitionMinutes'){
      if(rule[field]===initial)delete rule[field];
    }else{
      const entries=obj=>Object.entries(obj || {}).filter(([,v])=>v!=null && (Array.isArray(v)?v.length:v!==''))
        .sort(([a],[b])=>a.localeCompare(b));
      const values=entries(rule[field]);
      if(JSON.stringify(values)===JSON.stringify(entries(initial)))delete rule[field];
      else rule[field]=Object.fromEntries(values);
    }
  }
  for(const id of ids) {
    const patch=raw.fragments[id];
    if(!patch)continue;
    for(const field of Object.keys(changes))delete patch[field];
    if(Object.keys(patch).every(k=>k==='id' || k==='categoryId') && sourceFragment(data,id))delete raw.fragments[id];
  }
  if('subjectConditions' in changes || 'subjectCalendar' in changes) {
    const calendar={...rule,regionId};
    rememberEnvironmentRealm(raw,data,calendar,{regionId,realmId:rule.realmId},category,selectedRealm);
    if(calendar.realmId)rule.realmId=calendar.realmId;
    else delete rule.realmId;
  }
  if(Object.keys(rule).length)(saved.subjectRules ||= {})[key]=rule;
  if(Object.keys(saved).every(k=>k==='id'))delete raw.categories[category.id];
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

// LJ-PILOT-RESTORE · 同目录下各自补回本条移除过的原片。
export function hiddenSubjectSlices(data,raw,categoryId,fragmentIds) {
  const hidden=raw?.categories?.[categoryId]?.hiddenSliceIds;
  if(!hidden?.length)return [];
  const live=data.materialLibrary,category=live.categories[categoryId];
  const originals=fragmentIds.map(id=>sourceFragment(data,id) || sourceFragment(data,raw.fragments?.[id]?.subjectSourceId)).filter(Boolean);
  const key=row=>environmentSubjectControlId(category,row);
  const matches=new Set((originals.length?originals:fragmentIds.map(id=>live.fragments[id])).filter(Boolean).map(key));
  return hidden.filter(id=>{
    const row=sourceFragment(data,id);
    return row && matches.has(key(row));
  });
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
      delete saved.eventLeadDays;
    } else {
      for (const id of ids)clearSubjectRules(saved,category,live.fragments[id]);
      if (saved.hiddenSliceIds) {
        const recover=new Set(hiddenSubjectSlices(data,raw,categoryId,[...ids]));
        saved.hiddenSliceIds=saved.hiddenSliceIds.filter(id=>!recover.has(id));
        if (!saved.hiddenSliceIds.length) delete saved.hiddenSliceIds;
      }
      // LJ-AREA-WAKE-RESTORE · 整类还原清历次地区选择，部分还原保留同区其他条目共用的设置。
      const others=pieces.filter(row=>!ids.has(row.id));
      if (!others.length) {
        for (const field of ['activationKeywords','keywordGate','keywordSliceIds','headingMode','displayTitle','wakeMode','regionWakeModes']) delete saved[field];
      } else if (saved.regionWakeModes && !others.some(row=>row.regionId===regionId)) {
        delete saved.regionWakeModes[regionId];
        if (!Object.keys(saved.regionWakeModes).length) delete saved.regionWakeModes;
      }
    }
    if (Object.keys(saved).every(field=>field==='id')) delete raw.categories[categoryId];
  }
  if (!environmental) removeMaterialBindings(state,[...ids].filter(id=>!live.fragments[id]?.builtin && !sourceFragment(data,id)));
  for (const id of ids) clearPiece(state,id);
}
