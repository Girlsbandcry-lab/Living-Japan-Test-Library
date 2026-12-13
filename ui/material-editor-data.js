import {nextPersonalNumber} from '../src/material-numbers.js';
import {folderScope,subjectScopeParent} from '../src/environment-directory.js';
import {isEnvironmentDirectory} from '../src/material-subject-targets.js';
import { materialCalendarFor, materialOwnFragmentId, materialCategoryNodeId, materialPackageId, materialRegionRows, materialRegionPath, materialHasDateTrigger, MATERIAL_ANY_REGION_ID } from '../src/material-library.js';
import { environmentSliceTitle, environmentSubjectName, isEnvironmentBase } from '../src/environment-material-subjects.js';
import { tnWakeMode } from '../src/tn-auto-regional.js';
import { BUILTIN_MATERIAL_CATEGORIES } from '../src/material-catalog.js';
import { environmentConditionForm } from './environment-condition-editor.js';
import { eventScope, inheritedEventScope } from './material-event-scope.js';
import { isEventAreaRule } from '../src/event-venues.js';
import {usesCalendar} from '../src/world-calendar.js';
import {availableCalendarViews,materialCalendarChoices,calendarLabel} from '../src/calendar-scopes.js';
import {regionGroups,regionSelection} from '../src/region-groups.js';

export const emissionOptions=[
  ['auto','自动判断'],['skip','不发送给 AI'],['flatten','跳过本层目录名'],['subject_only','发送词条名称供 AI 识别'],
].map(([value,label])=>({value,label}));
export const wakeOptions=[{value:'auto_regional',label:'按地区自动带出'},{value:'keyword_or_bound',label:'提到激活词或手动挂接'}];
export const valuesOf=fields=>Object.fromEntries(fields.map(field=>[field.id,field.value ?? '']));
export const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export const lines=text=>[...new Set(String(text || '').split(/\r?\n/u).map(line=>line.trim()).filter(Boolean))];
function shortName(value,subject) {
  const title=String(value || '').trim();
  return subject && title.startsWith(subject+'·') ? title.slice(subject.length+1).trim() : title;
}

export function regionOptions(library) {
  const groups=new Set(regionGroups({materialLibrary:library}).map(group=>group.id));
  return materialRegionRows(library).map(row=>({value:row.id,label:row.id===MATERIAL_ANY_REGION_ID ? '不限地区' : groups.has(row.id) ? row.name :
    materialRegionPath(library,row.id).filter(r=>library.isolatedBoard || r.id!=='jp' || row.id==='jp').map(r=>r.name).join(' › ')}));
}

const copyFields=['title','sliceLabel','subjectId','activationKeywords','subjectName','environmentRole','regionId','headingMode','displayTitle','conditions','calendar','clearCalendar','dateTrigger','eventPreview','clearPending',
  'subjectParentId','inheritRegion','subjectConditions','subjectCalendar','venueTypeIds','transitionMinutes'];
function changedFragment(before,next) {
  const patch={id:next.id,categoryId:next.categoryId};
  for(const key of copyFields) if (Object.hasOwn(next,key) && !same(before?.[key],next[key])) patch[key]=next[key];
  if (Object.hasOwn(patch,'inheritRegion')) patch.regionId=next.regionId;
  if(before?.calendar && !next.calendar) patch.clearCalendar=true;
  if(before?.pendingCondition && !next.pendingCondition) patch.clearPending=true;
  return Object.keys(patch).length>2 ? patch : null;
}

export function effectiveCalendarRegion(data,regionId,direct) {
  const scope=direct ? {mode:'direct',memberIds:direct.memberIds} : regionSelection(data,regionId);
  return scope.mode==='direct' ? scope.memberIds[0] || regionId : regionId;
}

export function draftCalendars(data,draft,regionId=draft.regionId,direct,selected) {
  const choices=materialCalendarChoices(data,draft.spatial?'@any':regionId,direct);
  const owner=draft.category || {};
  const stored=draft.sample?.realmId || draft.subject?.slices?.find(s=>s.realmId)?.realmId || owner.realmId;
  const saved=stored || (draft.sample?.builtin || draft.sample?.officialJapanEvent ? 'gregorian' : '');
  if(saved && !draft.creating && (draft.spatial || regionId===draft.regionId) && !choices.some(c=>c.realmId===saved)){
    const calendarSpec=materialCalendarFor(data,{realmId:saved},owner);
    const elsewhere=availableCalendarViews(data).some(c=>c.realmId===saved);
    const label=calendarLabel(calendarSpec)+(elsewhere?'（本地区未使用）':'（原历法，已停用）');
    choices.push({realmId:saved,calendarSpec,label,inactive:true,elsewhere});
  }
  const current=choices.find(c=>c.realmId===selected) || choices.find(c=>c.realmId===saved) || choices[0];
  return {choices,current,saved};
}

export function materialDraftCalendar(data,draft,regionId=draft.regionId,direct,selected) {
  return draftCalendars(data,draft,regionId,direct,selected).current.calendarSpec;
}

function textVersion(ui,id) {
  if (!id) return {body:''};
  const variant=ui.engine.editableVariantsForPackage?.(materialPackageId(id))[0];
  if (!variant) return {body:''};
  const original=variant.body || '';
  return {body:ui.bridge.store.read().livingJapanTextOverrides?.records?.[variant.slotKey]?.body ?? original,original};
}

function movingRegions(library,categoryId) {
  const descendants=new Set([categoryId]), children=new Map();
  for (const category of Object.values(library.categories)) {
    if (!children.has(category.parentId)) children.set(category.parentId,[]);
    children.get(category.parentId).push(category.id);
  }
  for (const id of descendants) for (const child of children.get(id) || []) descendants.add(child);
  const affected=new Set();
  for (const id of descendants) {
    const region=library.categories[id]?.authorRegionId;
    if (region) affected.add(region);
  }
  for (const piece of Object.values(library.fragments)) {
    if (descendants.has(subjectScopeParent(piece))) affected.add(piece.regionId || MATERIAL_ANY_REGION_ID);
  }
  return regionOptions(library).filter(row=>affected.has(row.value));
}

export async function readMaterialDraft(ui,node,creating,canModify) {
  const {layer,categoryId}=node, lib=ui.engine.data.materialLibrary;
  const settings=ui.engine.normalizeSettings?.(ui.bridge.store.read().livingJapanSettings) || ui.bridge.store.read().livingJapanSettings || {};
  const enabled=creating || !node.control || (node.control.kind==='package'?settings.packages:settings.groups)?.[node.control.id]!==false;
  const pieceOn=id=>!id || settings.packages?.[materialPackageId(id)]!==false;
  const parentId=categoryId || null, current=lib.categories[categoryId];
  if (layer==='IN' || layer==='EX') {
    const original=creating ? null : await ui.bridge.session.runtime.readSpatialSubject(categoryId);
    const subject=original || {layer,parentId,kind:'leaf',nodeRole:current?.nodeRole==='material_tag'?'material_tag':'place_type',
      name:'',expansionTag:'',body:'',slices:[]};
    return {spatial:true,creating,category:current,subject,original,enabled:subject.enabled ?? enabled,baseEnabled:subject.baseEnabled ?? (creating || pieceOn(materialOwnFragmentId(categoryId))),
      baseVersion:!canModify && original ? textVersion(ui,materialOwnFragmentId(categoryId)).original : undefined,
      versions:new Map(subject.slices.filter(row=>!ui.materialEditor?.isUserFragment?.(row.id))
        .map(row=>[row.id,textVersion(ui,row.id).original]))};
  }

  const category=creating ? {id:crypto.randomUUID(),layer,parentId} : current;
  let entry=creating ? null : node.environmentSubject;
  if (!creating && node.emptyEnvironmentEntry) {
    const fragment=lib.fragments[node.fragmentId];
    const name=environmentSubjectName(category,fragment);
    entry=isEnvironmentBase(fragment) ? {name,base:fragment,slices:[]} :
      {name,slices:[{fragment,title:environmentSliceTitle(fragment,name)}]};
  }
  const source=[entry?.base,...(entry?.slices || []).map(row=>row.fragment)].filter(Boolean);
  if (source.length) await ui.bridge.session.ensureBodies?.(source.map(row=>materialPackageId(row.id)));
  const sample=source[0]?.eventPreview?.localScope ? {...source[0],eventPreview:inheritedEventScope(source[0].eventPreview),
    venueTypeIds:source[0].eventPreview.defaultVenueTypeIds || []} : source[0] || {};
  const baseVersion=textVersion(ui,entry?.base?.id);
  const versions=new Map();
  const slices=(entry?.slices || []).map(({fragment,title})=>{
    const {body,original}=textVersion(ui,fragment.id);
    if (!ui.materialEditor?.isUserFragment?.(fragment.id)) versions.set(fragment.id,original);
    return {...fragment,title,body,active:pieceOn(fragment.id)};
  });
  const selectedIds=new Set(source.map(row=>row.id));
  const single=!entry || !Object.values(lib.fragments).some(row=>row.categoryId===category.id && !selectedIds.has(row.id));
  const folder=!creating && !entry;
  const separateDirectory=entry && isEnvironmentDirectory(lib,category.id);
  const independent=Boolean(separateDirectory && sample.subjectId);
  const sharedDirectory=Boolean(entry && !independent && (!single || separateDirectory));
  const owner=independent ? subjectScopeParent(sample) : category.parentId || null;
  const regionId=entry ? sample.regionId : folderScope(lib,creating ? owner : category.id).regionId;
  const inheritRegion=Boolean(owner && (creating || (folder ? !category.authorRegionId : sample.inheritRegion)));
  const regions=!creating && (folder || sharedDirectory) ? movingRegions(lib,category.id) : [];
  const originalCategory=ui.engine.data.sharedMaterials?.categories?.[category.id] ||
    ui.engine.data.boardMaterials?.categories?.[category.id] || BUILTIN_MATERIAL_CATEGORIES.find(row=>row.id===category.id);
  const originalParent=independent ? category.id : originalCategory ? originalCategory.parentId || null : undefined;
  const activationKeywords=[...new Set(source.flatMap(row=>row.activationKeywords || []))];
  const subject={
    id:independent ? sample.subjectId : category.id,layer,kind:folder?'folder':'leaf',name:entry?.name || category.name || '',
    parentId:owner,inheritRegion,
    semanticEmission:category.semanticEmission || 'auto',regionId,
    subjectConditions:sample.subjectConditions || {},subjectCalendar:sample.subjectCalendar || {},
    transitionMinutes:(folder?category:sample).transitionMinutes ?? null,venueTypeIds:sample.venueTypeIds || [],
    wakeMode:tnWakeMode(category,regionId,materialRegionPath(lib,regionId).map(row=>row.id)),
    headingMode:sample.headingMode || category.headingMode || (layer==='EV'?'formal':'none'),
    displayTitle:sample.displayTitle ?? category.displayTitle ?? '',
    activationKeywords:source.some(row=>Object.hasOwn(row,'activationKeywords')) ? activationKeywords : category.activationKeywords || [],
    body:baseVersion.body,slices,
  };
  return {spatial:false,creating,entry,category,sample,subject,regionId,sharedDirectory,independent,regions,originalParent,enabled,baseEnabled:pieceOn(entry?.base?.id),
    controlGroupId:creating?undefined:node.control?.id,baseVersion:canModify ? undefined : baseVersion.original,versions};
}

function eventTemplate(sample) {
  const calendar={...sample.calendar};
  delete calendar.timeWindows;
  delete calendar.dayPart;
  const eventPreview={...sample.eventPreview};
  delete eventPreview.leadOnly;
  delete eventPreview.timingNote;
  if (eventPreview.planning?.note) {
    eventPreview.planning={...eventPreview.planning};
    delete eventPreview.planning.note;
  }
  return {...(Object.keys(calendar).length && {calendar}), ...(Object.keys(eventPreview).length && {eventPreview}),
    ...(calendar.start && sample.dateTrigger && {dateTrigger:true})};
}

export function applyEventChanges(fragment,spec,changes) {
  const form=environmentConditionForm(fragment,'EV',spec,{part:'event'});
  const result=form.apply({...valuesOf(form.fields),...changes});
  if (changes.scope) {
    const {venueScopes,placeNames,placeLinks}=changes.scope;
    result.eventPreview=result.eventPreview?.localScope ?
      {...result.eventPreview,defaultVenueScopes:venueScopes,defaultPlaceNames:placeNames,defaultPlaceLinks:placeLinks} :
      {...result.eventPreview,venueScopes,placeNames,placeLinks};
  }
  return result;
}

export function eventWakeSummary(draft,spec,changes,venueTypeIds=draft.sample?.venueTypeIds) {
  const source=draft.entry ? [draft.entry.base,...draft.entry.slices.map(row=>row.fragment)].filter(Boolean) : [draft.sample];
  const labels=new Set();
  for (const item of source) {
    const row=Object.keys(changes).length ? applyEventChanges(item,spec,changes) : item;
    const venue=row.eventPreview;
    const required=venue?.localScope ? row.venueTypeIds : venueTypeIds;
    if (venue?.localScope || venue?.venueScopes?.some(isEventAreaRule)) {
      if (row.calendar?.start) labels.add('会期限定');
      if(!venue.localScope || venue.venueScopes?.length || venue.placeNames?.length) labels.add(venue.localScope?'切片单独限定地点':'影响范围内唤醒');
    }
    else if (materialHasDateTrigger(row,'EV')) labels.add('按日期唤醒');
    else {
      if (row.calendar?.start) labels.add('会期限定');
      if (venue?.placeNames?.length || venue?.venueScopes?.length) labels.add('场馆关联');
      else if (!required?.length) labels.add('提词／关联唤醒');
    }
    if (required?.length) labels.add(venue?.localScope?'切片限定场所类别':'场所类别关联');
    if (venue?.requiresYear) labels.add('需年份');
  }
  return [...labels].join(' · ');
}

export async function saveEnvironmentDraft(ui,draft,edit,eventChanges={}) {
  const {category,entry,creating,subject:initial,sample,sharedDirectory,independent,originalParent}=draft;
  const {layer,name,parentId}=edit;
  const inherited=folderScope(ui.engine.data.materialLibrary,parentId).regionId;
  const inheritRegion=Boolean(parentId && edit.inheritRegion &&
    (edit.regionId===initial.regionId || edit.regionId===inherited));
  const regionId=inheritRegion ? inherited : edit.regionId;
  if (!name) throw Error('请填写名称');
  if (creating && edit.kind==='folder') category.id=nextPersonalNumber(ui.engine.data.materialLibrary,layer,'D');
  const fields=creating ? {id:category.id,layer,name,parentId,environmentKind:edit.kind==='folder'?'folder':'subject'} : {id:category.id};
  const switches={};
  if (typeof edit.enabled==='boolean' && edit.enabled!==draft.enabled) switches.enabled=edit.enabled;
  const moved=!creating && parentId!==initial.parentId;
  const restoreParent=moved && !independent && parentId===originalParent;
  if (moved && !independent) fields.parentId=parentId;
  if (!creating && !sharedDirectory && !independent && initial.name!==name) fields.name=name;
  if (entry && !sharedDirectory && !independent && (moved || fields.name)) fields.environmentKind='subject';
  if (edit.kind==='folder') {
    if (creating || edit.semanticEmission!==initial.semanticEmission) fields.semanticEmission=edit.semanticEmission;
    if (layer==='TN' && edit.transitionMinutes!==initial.transitionMinutes) fields.transitionMinutes=edit.transitionMinutes;
    if (creating || inheritRegion!==initial.inheritRegion || regionId!==initial.regionId)
      fields.authorRegionId=inheritRegion ? null : regionId;
    if (Object.keys(fields).length>1 || switches.enabled!==undefined) await ui.bridge.session.runtime.saveEnvironmentEdit({layer,category:fields,restoreParent,...switches,
      directRegion:edit.directRegion,...(!creating && {controlGroupId:draft.controlGroupId})});
    return materialCategoryNodeId(category.id);
  }
  const wordsChanged=!same(edit.activationKeywords,initial.activationKeywords);
  if (!sharedDirectory && !independent && wordsChanged) fields.activationKeywords=edit.activationKeywords;
  if (layer==='TN' && (creating || edit.wakeMode!==initial.wakeMode || regionId!==initial.regionId)) {
    fields.regionWakeModes={[regionId]:edit.wakeMode};
    // A single authored subject keeps its own choice when its folder changes scope.
    if (!sharedDirectory && !independent) {
      fields.wakeMode=edit.wakeMode;
      for (const key of Object.keys(category.regionWakeModes || {})) fields.regionWakeModes[key]=edit.wakeMode;
    }
  }
  const {current,saved}=draftCalendars(ui.engine.data,draft,regionId,edit.directRegion,edit.calendarRealmId);
  const spec=current.calendarSpec;
  const dateBasisChanged=edit.calendarRealmId && saved && current.realmId!==saved;
  const fragments=[],bodies=[],orderedSliceIds=[],sliceEnabled={};
  const initialSlices=new Map(initial.slices.map(row=>[row.id,row]));
  const storedRows=new Map((entry?.slices || []).map(({fragment})=>[fragment.id,fragment]));
  function stage(before,piece,base) {
    const id=before?.id || (!base && piece.id) || crypto.randomUUID();
    const original=base ? initial : initialSlices.get(id);
    const next={...(before || (layer==='EV' ? eventTemplate(sample) : {})),id,categoryId:category.id,regionId};
    if (!before || inheritRegion!==initial.inheritRegion) next.inheritRegion=inheritRegion;
    if (independent && (moved || Object.hasOwn(sample,'subjectParentId'))) next.subjectParentId=parentId;
    if (!before && sample.subjectId) next.subjectId=sample.subjectId;
    if (!before || name!==initial.name || layer==='EV' && edit.displayTitle!==initial.displayTitle) next.subjectName=name;
    if (!before) next.environmentRole=base?'base':'slice';
    if (base) {
      if (!before || name!==initial.name && before.environmentRole==='base') next.title=name;
      if (edit.baseRules) {
        next.conditions=edit.baseRules.conditions;
        if (edit.baseRules.calendar) next.calendar=edit.baseRules.calendar;
        else if (before?.calendar) delete next.calendar;
        if (edit.baseRules.clearPending) next.clearPending=true;
      }
    } else {
      const title=shortName(piece.title,name) || '依条件显示';
      if (Object.hasOwn(piece,'sliceLabel')) next.sliceLabel=piece.sliceLabel;
      if (typeof piece.active==='boolean' && piece.active!==(original?.active!==false)) sliceEnabled[id]=piece.active;
      if (!before || title!==original.title) {
        next.title=title;
        next.subjectName=name;
        next.environmentRole='slice';
      }
      for (const key of ['conditions','clearCalendar','clearPending','dateTrigger']) {
        if (Object.hasOwn(piece,key)) next[key]=piece[key];
      }
      // A new slice owns its daylight window, while the subject supplies its event dates.
      if (piece.calendar) next.calendar=!before && layer==='EV' ? {...next.calendar,...piece.calendar} : piece.calendar;
      if (!before && !next.conditions) next.conditions={};
      if (piece.clearCalendar) delete next.calendar;
      orderedSliceIds.push(id);
    }
    if (wordsChanged || !before && edit.activationKeywords.length) next.activationKeywords=edit.activationKeywords;
    for (const key of ['subjectConditions','subjectCalendar','transitionMinutes']) {
      if (edit[key]===undefined || key==='transitionMinutes' && layer!=='TN') continue;
      if (!same(edit[key],initial[key]) || !before && (key==='transitionMinutes' ? edit[key]!=null : Object.keys(edit[key]).length)) next[key]=edit[key];
    }
    if (layer==='TN') {
      const scope=eventChanges.scope || (!before && sample.eventPreview && eventScope(sample.eventPreview));
      if (scope) next.eventPreview={...next.eventPreview,...scope};
    }
    if (edit.venueTypeIds && (!same(edit.venueTypeIds,initial.venueTypeIds) || !before && edit.venueTypeIds.length)) {
      if (next.eventPreview?.localScope) next.eventPreview={...next.eventPreview,defaultVenueTypeIds:edit.venueTypeIds};
      else next.venueTypeIds=edit.venueTypeIds;
    }
    for (const key of ['headingMode','displayTitle']) {
      if (edit[key]!==initial[key] || !before && edit[key]) next[key]=edit[key];
    }
    if (layer==='EV' && Object.keys(eventChanges).length) {
      const updated=applyEventChanges(next,spec,eventChanges);
      if (!updated.calendar) delete next.calendar;
      Object.assign(next,updated);
    }
    if (!base && layer==='EV' && Object.hasOwn(piece,'localVenue')) {
      const inherited=eventChanges.scope || eventScope(sample.eventPreview);
      const preview=inheritedEventScope(next.eventPreview);
      const {venueTypeIds=[],...local}=piece.localVenue || {};
      next.venueTypeIds=piece.localVenue ? venueTypeIds : edit.venueTypeIds || [];
      next.eventPreview=piece.localVenue ? {...preview,...local,localScope:true,
        defaultVenueTypeIds:edit.venueTypeIds || [],defaultVenueScopes:inherited.venueScopes,defaultPlaceNames:inherited.placeNames,
        defaultPlaceLinks:inherited.placeLinks} : {...preview,...inherited};
    }
    if (!base && layer==='EV' && Object.hasOwn(piece,'leadOnly')) {
      next.eventPreview={...next.eventPreview};
      if (piece.leadOnly) next.eventPreview.leadOnly=true;
      else delete next.eventPreview.leadOnly;
    }
    if (before && !before.environmentRole && isEnvironmentBase(next)!==base) next.environmentRole=base?'base':'slice';
    const patch=changedFragment(before,next) || (dateBasisChanged && usesCalendar(next,spec) ? {id,categoryId:category.id} : null);
    if (patch) fragments.push(patch);
    if (piece.body!==(original?.body || '')) bodies.push([id,piece.body]);
    return id;
  }
  const baseId=entry?.base || creating || edit.body || !edit.slices.length ? stage(entry?.base,edit,true) : null;
  for (const piece of edit.slices) stage(storedRows.get(piece.id),piece,false);
  const removedSliceIds=[...storedRows.keys()].filter(id=>!orderedSliceIds.includes(id));
  const reordered=!same([...storedRows.keys()],orderedSliceIds);
  if (baseId && typeof edit.baseEnabled==='boolean' && edit.baseEnabled!==draft.baseEnabled) switches.baseEnabled=edit.baseEnabled;
  if (Object.keys(sliceEnabled).length) switches.sliceEnabled=sliceEnabled;
  if (Object.keys(fields).length>1 || fragments.length || bodies.length || reordered || Object.keys(switches).length) {
    const subjectFragmentIds=[entry?.base?.id,...storedRows.keys()].filter(Boolean);
    await ui.bridge.session.runtime.saveEnvironmentEdit({layer,category:fields,fragments,bodies,removedSliceIds,restoreParent,subjectFragmentIds,
      ...(edit.calendarRealmId && !current.inactive && {calendarRealmId:current.realmId, dateBasisChanged:Boolean(dateBasisChanged)}),
      ...switches,baseId,subjectFragmentId:baseId || orderedSliceIds[0],...(reordered && {orderedSliceIds}),
      ...(edit.directRegion && {directRegion:edit.directRegion})});
  }
  return materialPackageId(baseId || orderedSliceIds[0]);
}
