import {nextPersonalNumber} from '../src/material-numbers.js';
import {folderScope,subjectScopeParent} from '../src/environment-directory.js';
import {sourceSubjectRules} from '../src/environment-subject-rules.js';
import {activeConditionRow} from '../src/material-conditions.js';
import {isEnvironmentDirectory} from '../src/material-subject-targets.js';
import { materialCalendarFor, materialOwnFragmentId, materialCategoryNodeId, materialPackageId, materialRegionRows, materialRegionPath, materialHasDateTrigger, MATERIAL_ANY_REGION_ID } from '../src/material-library.js';
import { environmentSliceTitle, environmentSubjectName, isEnvironmentBase } from '../src/environment-material-subjects.js';
import { tnWakeMode } from '../src/tn-auto-regional.js';
import { BUILTIN_MATERIAL_CATEGORIES } from '../src/material-catalog.js';
import { environmentConditionForm } from './environment-condition-editor.js';
import { eventScope, inheritedEventScope } from './material-event-scope.js';
import { isEventAreaRule } from '../src/event-venues.js';
import {calendarReference,usesCalendar,fitsLocalCalendar} from '../src/world-calendar.js';
import {availableCalendarViews,materialCalendarChoices,calendarPresetTitle,calendarLabel} from '../src/calendar-scopes.js';
import {regionGroups,regionSelection} from '../src/region-groups.js';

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

const copyFields=['title','sliceLabel','subjectId','activationKeywords','keywordGate','keywordSliceIds','eventLeadDays','subjectName','environmentRole','regionId','headingMode','displayTitle','conditions','calendar','clearCalendar','dateTrigger','eventPreview','clearPending',
  'subjectParentId','inheritRegion','venueTypeIds'];
function changedFragment(before,next) {
  const patch={id:next.id,categoryId:next.categoryId};
  for(const key of copyFields) if (Object.hasOwn(next,key) && !same(before?.[key],next[key])) patch[key]=next[key];
  if (patch.calendar && Object.hasOwn(next,'eventLeadDays')) {
    // 预热单独存。只改天数时不把整套会期、历法抄成个人设置。
    const {leadDays,...dates}=patch.calendar;
    const previous={...before?.calendar};
    delete previous.leadDays;
    if (before?.calendar && same(previous,dates)) delete patch.calendar;
    else {
      patch.calendar=next.eventLeadDays==null ? dates : {...dates,leadDays:next.eventLeadDays};
      patch.eventLeadDays=next.eventLeadDays;
    }
  }
  if (patch.regionId && next.inheritRegion) patch.inheritRegion=true;
  if (Object.hasOwn(patch,'inheritRegion')) patch.regionId=next.regionId;
  if(before?.calendar && !next.calendar) patch.clearCalendar=true;
  if(before?.pendingCondition && !next.pendingCondition) patch.clearPending=true;
  return Object.keys(patch).length>2 ? patch : null;
}

export function effectiveCalendarRegion(data,regionId,direct) {
  const scope=direct ? {mode:'direct',memberIds:direct.memberIds} : regionSelection(data,regionId);
  return scope.mode==='direct' ? scope.memberIds[0] || regionId : scope.regionId || regionId;
}

import {weatherCalendar} from '../src/gregorian-preset.js';

export function draftCalendars(data,draft,regionId=draft.regionId,direct,selected) {
  const choices=materialCalendarChoices(data,draft.spatial?'@any':regionId,direct);
  const owner=draft.category || {};
  const original=draft.sample?.realmId || draft.subject?.slices?.find(s=>s.realmId)?.realmId || owner.realmId;
  const stored=calendarReference(data,original) || original;
  selected=calendarReference(data,selected) || selected;
  const pieces=[draft.sample,...(draft.subject?.slices || [])].filter(Boolean);
  const dated=pieces.filter(row=>usesCalendar(row) || usesCalendar(owner));
  const implicit=dated.some(row=>row.builtin || row.officialJapanEvent || row.bundledSource || row.materialSource?.bundled);
  let saved=stored || (implicit?'gregorian':'');
  if(choices.length && choices.every(c=>c.missingCalendar)){
    const current={...choices[0],inactive:true,calendarSpec:weatherCalendar(choices[0])};
    return {choices,current,saved,scopeText:''};
  }
  // LJ-PILOT-EV-CALENDARS · 先按各地实际使用的历法算适用面，再把原稿的日期依据放回选单。
  const relevant=dated.length?dated:pieces;
  const compatible=choices.filter(c=>relevant.every(row=>fitsLocalCalendar(c,row,owner)));
  const scopeText=!draft.spatial && choices.length>1 && compatible.length ?
    (compatible.length===choices.length?'各按当地历法':'仅适用「'+compatible.map(calendarPresetTitle).join('」「')+'」'):'';
  if(implicit || saved==='gregorian'){
    const civil=saved==='gregorian'?compatible:choices.filter(c=>relevant.every(row=>fitsLocalCalendar(c,{...row,realmId:'gregorian'},owner)));
    const index=choices.findIndex(c=>c.realmId==='gregorian');
    if(!draft.spatial && (civil.length>1 || civil.length && stored==='gregorian' && index<0)){
      const localBasis=stored!=='gregorian';
      const label=!localBasis?'公历（本条原设）':civil.length===choices.length?'各按当地历法':'按当地公历';
      if(index>=0)choices.splice(index,1);
      choices.unshift({realmId:'gregorian',calendarBase:'gregorian',calendarSpec:null,label,localBasis,
        locals:civil.map(calendarPresetTitle)});
    }else if(index<0 && saved==='gregorian' && compatible.length)saved=compatible[0].realmId;
  }
  if(saved && !draft.creating && (draft.spatial || regionId===draft.regionId) && !choices.some(c=>c.realmId===saved)){
    const calendarSpec=materialCalendarFor(data,{realmId:saved},owner);
    const elsewhere=availableCalendarViews(data).some(c=>c.realmId===saved);
    const title=calendarPresetTitle({realmId:saved,calendarSpec});
    const months=calendarSpec?.months?.length && calendarLabel(calendarSpec);
    const name=months && months!==title?title+' · '+months:title;
    const label=name+(elsewhere?'（本地区未使用）':'（原历法，已停用）');
    choices.push({realmId:saved,calendarSpec,label,name,inactive:true,elsewhere});
  }
  if(selected && !choices.some(c=>c.realmId===selected))
    choices.push({realmId:selected,label:'历法未匹配',calendarBase:'free',missingCalendar:true,inactive:true});
  const current=choices.find(c=>c.realmId===selected) || choices.find(c=>c.realmId===saved) || choices[0];
  return {choices,current:{...current,calendarSpec:weatherCalendar(current)},saved,scopeText};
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
  const inheritRegion=Boolean(creating ? owner : folder ? owner && !category.authorRegionId : sample.inheritRegion);
  const regions=!creating && (folder || sharedDirectory) ? movingRegions(lib,category.id) : [];
  const originalCategory=ui.engine.data.sharedMaterials?.categories?.[category.id] ||
    ui.engine.data.boardMaterials?.categories?.[category.id] || BUILTIN_MATERIAL_CATEGORIES.find(row=>row.id===category.id);
  const originalParent=independent ? category.id : originalCategory ? originalCategory.parentId || null : undefined;
  const activationKeywords=[...new Set(source.flatMap(row=>row.activationKeywords || []))];
  const subject={
    id:independent ? sample.subjectId : category.id,layer,kind:folder?'folder':'leaf',name:entry?.name || category.name || '',
    parentId:owner,inheritRegion,
    regionId,
    subjectConditions:sample.subjectConditions || {},subjectCalendar:sample.subjectCalendar || {},
    transitionMinutes:(folder?category:sample).transitionMinutes ?? null,venueTypeIds:sample.venueTypeIds || [],
    ...(layer==='EV' && {eventLeadDays:(folder?category:sample).eventLeadDays ?? null}),
    wakeMode:tnWakeMode(category,regionId,materialRegionPath(lib,regionId).map(row=>row.id)),
    headingMode:sample.headingMode || category.headingMode || (creating || layer==='EV'?'formal':'none'),
    displayTitle:sample.displayTitle ?? category.displayTitle ?? '',
    activationKeywords:source.some(row=>Object.hasOwn(row,'activationKeywords')) ? activationKeywords : category.activationKeywords || [],
    keywordGate:sample.keywordGate ?? category.keywordGate ?? false,
    ...(layer==='TN' && {keywordSliceIds:sample.keywordSliceIds ?? category.keywordSliceIds ?? {}}),
    body:baseVersion.body,slices,
  };
  return {spatial:false,creating,entry,category,sample,subject,subjectDefaults:sourceSubjectRules(category,sample),regionId,sharedDirectory,independent,regions,originalParent,enabled,baseEnabled:pieceOn(entry?.base?.id),
    controlGroupId:creating?undefined:node.control?.id,baseVersion:canModify ? undefined : baseVersion.original,versions};
}

// LJ-LOCAL-ENVIRONMENT-EDITOR · 用原稿填表，保存时仍与空白新稿比较，原稿的编号和地区不随稿带入。
export async function copyLocalEnvironmentDraft(ui,fresh,node) {
  const source=await readMaterialDraft(ui,node,false,true);
  const {subject,entry,baseEnabled}=source;
  const pick=(row,keys)=>activeConditionRow(structuredClone(Object.fromEntries(keys.filter(key=>Object.hasOwn(row,key)).map(key=>[key,row[key]]))));
  const rules=['conditions','calendar','dateTrigger'];
  const base=entry?.base && pick(entry.base,rules);
  const ids=new Map();
  const slices=subject.slices.map((slice,index)=>{
    const id=nextPersonalNumber(ui.engine.data.materialLibrary,'TN','S',index+1);
    ids.set(slice.id,id);
    return {id,...pick(slice,['title','sliceLabel','body','active',...rules])};
  });
  const keywordSliceIds=Object.fromEntries(Object.entries(subject.keywordSliceIds).map(([word,links])=>
    [word,links.map(id=>ids.get(id)).filter(Boolean)]));
  return {...fresh,fresh,entry:base?{base}:null,baseEnabled,sample:base || {},
    subject:{...fresh.subject,...pick(subject,['name','body','subjectConditions','subjectCalendar','transitionMinutes',
      'venueTypeIds','headingMode','displayTitle','activationKeywords','keywordGate','wakeMode']),keywordSliceIds,slices}};
}

function eventTemplate(sample) {
  const calendar={...sample.calendar};
  delete calendar.timeWindows;
  delete calendar.dayPart;
  if (sample.eventLeadDays===null) delete calendar.leadDays;
  const eventPreview={...sample.eventPreview};
  delete eventPreview.leadOnly;
  delete eventPreview.timingNote;
  if (eventPreview.planning?.note) {
    eventPreview.planning={...eventPreview.planning};
    delete eventPreview.planning.note;
  }
  return {...(Object.keys(calendar).length && {calendar}), ...(Object.keys(eventPreview).length && {eventPreview}),
    ...(sample.eventLeadDays!==undefined && {eventLeadDays:sample.eventLeadDays}),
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

export async function saveEnvironmentDraft(ui,draft,edit,eventChanges={},onCreate) {
  const {category,entry,creating,subject:initial,sample,sharedDirectory,independent,originalParent}=draft;
  const {layer,name,parentId}=edit;
  const inherited=folderScope(ui.engine.data.materialLibrary,parentId).regionId;
  const inheritRegion=Boolean((parentId || layer==='TN') && edit.inheritRegion &&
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
    if (layer==='TN' && edit.transitionMinutes!==initial.transitionMinutes) fields.transitionMinutes=edit.transitionMinutes;
    if (layer==='EV' && edit.eventLeadDays!==initial.eventLeadDays) fields.eventLeadDays=edit.eventLeadDays;
    // LJ-PILOT-SCOPE-MOVE · 还原未单设的根目录时，不能把默认空值写成主动「不限」。
    if (creating || inheritRegion!==initial.inheritRegion || regionId!==initial.regionId ||
        (moved && parentId && !inheritRegion && !category.authorRegionId)) {
      if(!inheritRegion || category.authorRegionId)fields.authorRegionId=inheritRegion ? null : regionId;
    }
    if (Object.keys(fields).length>1 || switches.enabled!==undefined) await ui.bridge.session.runtime.saveEnvironmentEdit({layer,category:fields,restoreParent,...switches,
      directRegion:edit.directRegion,...(!creating && {controlGroupId:draft.controlGroupId})});
    return materialCategoryNodeId(category.id);
  }
  const wordsChanged=!same(edit.activationKeywords,initial.activationKeywords);
  const localWords=sharedDirectory || independent;
  if (!localWords && wordsChanged) fields.activationKeywords=edit.activationKeywords;
  const wordFields=layer==='TN'?['keywordGate','keywordSliceIds']:['keywordGate'];
  const wordRules={};
  for (const key of wordFields) {
    // 新词单一并保存对应关系，包含作者主动选择的整条和未指定。
    if (edit[key]!==undefined && (!same(edit[key],initial[key]) || key==='keywordSliceIds' && wordsChanged)) wordRules[key]=edit[key];
  }
  if (!localWords) Object.assign(fields,wordRules);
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
  const subjectRules={};
  for (const key of ['subjectConditions','subjectCalendar','transitionMinutes']) {
    if (edit[key]===undefined || key==='transitionMinutes' && layer!=='TN')continue;
    if (!same(edit[key],initial[key]) || dateBasisChanged && key!=='transitionMinutes' && Object.keys(edit[key]).length)
      subjectRules[key]=edit[key];
  }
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
        if (creating && Object.hasOwn(edit.baseRules,'dateTrigger')) next.dateTrigger=edit.baseRules.dateTrigger;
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
    for (const key of wordFields) {
      if (localWords && !before && edit[key]!==undefined) next[key]=edit[key];
      else if ((localWords || Object.hasOwn(next,key)) && Object.hasOwn(wordRules,key)) next[key]=wordRules[key];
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
  if (Object.keys(fields).length>1 || fragments.length || bodies.length || reordered || Object.keys(switches).length || Object.keys(subjectRules).length) {
    const subjectFragmentIds=[entry?.base?.id,...storedRows.keys()].filter(Boolean);
    await ui.bridge.session.runtime.saveEnvironmentEdit({layer,category:fields,fragments,bodies,removedSliceIds,restoreParent,subjectFragmentIds,subjectRules,subjectRegionId:regionId,
      ...((edit.calendarRealmId || current.inactive) && {calendarRealmId:current.realmId, dateBasisChanged:Boolean(dateBasisChanged)}),
      ...switches,baseId,subjectFragmentId:baseId || orderedSliceIds[0],...(reordered && {orderedSliceIds}),
      ...(edit.directRegion && {directRegion:edit.directRegion}),
      ...(creating && onCreate && {areaChoices:onCreate(category.id,name)})});
  }
  return materialPackageId(baseId || orderedSliceIds[0]);
}
