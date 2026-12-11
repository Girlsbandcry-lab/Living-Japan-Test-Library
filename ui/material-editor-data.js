import { materialCalendarFor, materialOwnFragmentId, materialCategoryNodeId, materialPackageId, materialRegionRows, materialRegionPath, environmentEditRealm, MATERIAL_ANY_REGION_ID } from '../src/material-library.js';
import { environmentSliceTitle, environmentSubjectName, isEnvironmentBase } from '../src/environment-material-subjects.js';
import { tnWakeMode } from '../src/tn-auto-regional.js';
import { BUILTIN_MATERIAL_CATEGORIES } from '../src/material-catalog.js';
import { environmentConditionForm } from './environment-condition-editor.js';

export const emissionOptions=[
  ['auto','智能自动判定'],['skip','自动随时间天气免发'],['flatten','纯整理夹（发轻语义时跳过本层夹名）'],['subject_only','需轻语义识别主体'],
].map(([value,label])=>({value,label}));
export const wakeOptions=[{value:'auto_regional',label:'随地区时令自动带出'},{value:'keyword_or_bound',label:'提词或关联场所唤醒'}];
export const valuesOf=fields=>Object.fromEntries(fields.map(field=>[field.id,field.value ?? '']));
export const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export const lines=text=>[...new Set(String(text || '').split(/\r?\n/u).map(line=>line.trim()).filter(Boolean))];
function shortName(value,subject) {
  const title=String(value || '').trim();
  return subject && title.startsWith(subject+'·') ? title.slice(subject.length+1).trim() : title;
}

export function regionOptions(library) {
  return materialRegionRows(library).map(row=>({value:row.id,label:row.id===MATERIAL_ANY_REGION_ID ? '通用·不限地域' :
    materialRegionPath(library,row.id).filter(r=>library.isolatedBoard || r.id!=='jp' || row.id==='jp').map(r=>r.name).join(' › ')}));
}

const copyFields=['title','subjectId','activationKeywords','subjectName','environmentRole','regionId','headingMode','displayTitle','conditions','calendar','clearCalendar','dateTrigger','eventPreview','clearPending'];
function changedFragment(before,next) {
  const patch={id:next.id,categoryId:next.categoryId};
  for(const key of copyFields) if (Object.hasOwn(next,key) && !same(before?.[key],next[key])) patch[key]=next[key];
  if(before?.calendar && !next.calendar) patch.clearCalendar=true;
  if(before?.pendingCondition && !next.pendingCondition) patch.clearPending=true;
  return Object.keys(patch).length>2 ? patch : null;
}

export function materialDraftCalendar(data,draft,regionId=draft.regionId) {
  return draft.spatial ? materialCalendarFor(data,{},draft.category)
    : environmentEditRealm(data,{...draft.sample,regionId},draft.category).calendarSpec;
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
    if (descendants.has(piece.categoryId)) affected.add(piece.regionId || MATERIAL_ANY_REGION_ID);
  }
  return regionOptions(library).filter(row=>affected.has(row.value));
}

export async function readMaterialDraft(ui,node,creating,canModify) {
  const {layer,categoryId}=node, lib=ui.engine.data.materialLibrary;
  const parentId=categoryId || null, current=lib.categories[categoryId];
  if (layer==='IN' || layer==='EX') {
    const original=creating ? null : await ui.bridge.session.runtime.readSpatialSubject(categoryId);
    const subject=original || {layer,parentId,kind:'leaf',nodeRole:current?.nodeRole==='material_tag'?'material_tag':'place_type',
      name:'',expansionTag:'',body:'',slices:[]};
    return {spatial:true,creating,category:current,subject,original,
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
  const regionId=node.regionId || MATERIAL_ANY_REGION_ID;
  const source=[entry?.base,...(entry?.slices || []).map(row=>row.fragment)].filter(Boolean);
  if (source.length) await ui.bridge.session.ensureBodies?.(source.map(row=>materialPackageId(row.id)));
  const sample=source[0] || {}, baseVersion=textVersion(ui,entry?.base?.id);
  const versions=new Map();
  const slices=(entry?.slices || []).map(({fragment,title})=>{
    const {body,original}=textVersion(ui,fragment.id);
    if (!ui.materialEditor?.isUserFragment?.(fragment.id)) versions.set(fragment.id,original);
    return {...fragment,title,body};
  });
  const selectedIds=new Set(source.map(row=>row.id));
  const single=!entry || !Object.values(lib.fragments).some(row=>row.categoryId===category.id && !selectedIds.has(row.id));
  const folder=!creating && !entry;
  const categoryNode=materialCategoryNodeId(category.id,layer==='TN'?regionId:'');
  const separateDirectory=entry && node.parentId===categoryNode;
  const sharedDirectory=Boolean(entry && (!single || separateDirectory || Object.values(lib.categories).some(row=>row.parentId===category.id)));
  const regions=!creating && (folder || sharedDirectory) ? movingRegions(lib,category.id) : [];
  const originalCategory=ui.engine.data.sharedMaterials?.categories?.[category.id] ||
    ui.engine.data.boardMaterials?.categories?.[category.id] || BUILTIN_MATERIAL_CATEGORIES.find(row=>row.id===category.id);
  const originalParent=originalCategory ? originalCategory.parentId || null : undefined;
  const activationKeywords=[...new Set(source.flatMap(row=>row.activationKeywords || []))];
  const subject={
    id:category.id,layer,kind:folder?'folder':'leaf',name:entry?.name || category.name || '',
    parentId:category.parentId || null,
    semanticEmission:category.semanticEmission || 'auto',regionId,
    wakeMode:tnWakeMode(category,regionId,materialRegionPath(lib,regionId).map(row=>row.id)),
    headingMode:sample.headingMode || category.headingMode || (layer==='EV'?'formal':'none'),
    displayTitle:sample.displayTitle ?? category.displayTitle ?? '',
    activationKeywords:source.some(row=>Object.hasOwn(row,'activationKeywords')) ? activationKeywords : category.activationKeywords || [],
    body:baseVersion.body,slices,
  };
  return {spatial:false,creating,entry,category,sample,subject,regionId,sharedDirectory,regions,originalParent,
    baseVersion:canModify ? undefined : baseVersion.original,versions};
}

function eventTemplate(sample) {
  const calendar={...sample.calendar};
  delete calendar.timeWindows;
  delete calendar.dayPart;
  return {...(Object.keys(calendar).length && {calendar}), ...(sample.eventPreview && {eventPreview:sample.eventPreview}),
    ...(calendar.start && sample.dateTrigger && {dateTrigger:true})};
}

export async function saveEnvironmentDraft(ui,draft,edit,eventChanges={}) {
  const {category,entry,creating,subject:initial,sample,sharedDirectory,originalParent}=draft;
  const {layer,name,regionId,parentId}=edit;
  if (!name) throw Error('请填写名称');
  const fields=creating ? {id:category.id,layer,name,parentId,environmentKind:edit.kind==='folder'?'folder':'subject'} : {id:category.id};
  const moved=!creating && parentId!==initial.parentId;
  const restoreParent=moved && parentId===originalParent;
  if (moved) fields.parentId=parentId;
  if (!creating && !sharedDirectory && initial.name!==name) fields.name=name;
  if (entry && !sharedDirectory && (moved || fields.name)) fields.environmentKind='subject';
  if (edit.kind==='folder') {
    if (creating || edit.semanticEmission!==initial.semanticEmission) fields.semanticEmission=edit.semanticEmission;
    if (layer==='TN' && parentId && (creating || moved && !draft.regions.length)) {
      fields.authorRegionId=regionId;
      fields.environmentKind='folder';
    }
    if (Object.keys(fields).length>1) await ui.bridge.session.runtime.saveEnvironmentEdit({layer,category:fields,restoreParent});
    const targetRegion=draft.regions.some(row=>row.value===regionId) ? regionId : draft.regions[0]?.value || regionId;
    return materialCategoryNodeId(category.id,layer==='TN' && parentId ? targetRegion : '');
  }
  const wordsChanged=!same(edit.activationKeywords,initial.activationKeywords);
  if (!sharedDirectory && wordsChanged) fields.activationKeywords=edit.activationKeywords;
  if (layer==='TN' && (creating || edit.wakeMode!==initial.wakeMode || regionId!==initial.regionId)) {
    fields.regionWakeModes={[regionId]:edit.wakeMode};
    if (creating) fields.wakeMode=edit.wakeMode;
  }
  const spec=materialDraftCalendar(ui.engine.data,draft,regionId);
  const fragments=[],bodies=[],orderedSliceIds=[];
  const initialSlices=new Map(initial.slices.map(row=>[row.id,row]));
  const storedRows=new Map((entry?.slices || []).map(({fragment})=>[fragment.id,fragment]));
  function stage(before,piece,base) {
    const id=before?.id || crypto.randomUUID();
    const original=base ? initial : initialSlices.get(id);
    const next={...(before || (layer==='EV' ? eventTemplate(sample) : {})),id,categoryId:category.id,regionId};
    if (!before && sample.subjectId) next.subjectId=sample.subjectId;
    if (!before || name!==initial.name || layer==='EV' && edit.displayTitle!==initial.displayTitle) next.subjectName=name;
    if (!before) next.environmentRole=base?'base':'slice';
    if (base) {
      if (!before || name!==initial.name && before.environmentRole==='base') next.title=name;
    } else {
      const title=shortName(piece.title,name);
      if (!title) throw Error('请填写切片短名');
      if (!before || title!==original.title) {
        next.title=title;
        next.subjectName=name;
        next.environmentRole='slice';
      }
      for (const key of ['conditions','calendar','clearCalendar','clearPending','dateTrigger']) {
        if (Object.hasOwn(piece,key)) next[key]=piece[key];
      }
      if (!before && !next.conditions) next.conditions={};
      if (piece.clearCalendar) delete next.calendar;
      orderedSliceIds.push(id);
    }
    if (wordsChanged || !before && edit.activationKeywords.length) next.activationKeywords=edit.activationKeywords;
    for (const key of ['headingMode','displayTitle']) {
      if (edit[key]!==initial[key] || !before && edit[key]) next[key]=edit[key];
    }
    if (layer==='EV' && Object.keys(eventChanges).length) {
      const form=environmentConditionForm(next,layer,spec,{part:'event'});
      const updated=form.apply({...valuesOf(form.fields),...eventChanges});
      if (!updated.calendar) delete next.calendar;
      Object.assign(next,updated);
    }
    if (before && !before.environmentRole && isEnvironmentBase(next)!==base) next.environmentRole=base?'base':'slice';
    const patch=changedFragment(before,next);
    if (patch) fragments.push(patch);
    if (piece.body!==(original?.body || '')) bodies.push([id,piece.body]);
    return id;
  }
  const baseId=entry?.base || creating || edit.body || !edit.slices.length ? stage(entry?.base,edit,true) : null;
  for (const piece of edit.slices) stage(storedRows.get(piece.id),piece,false);
  const removedSliceIds=[...storedRows.keys()].filter(id=>!orderedSliceIds.includes(id));
  const reordered=!same([...storedRows.keys()],orderedSliceIds);
  if (Object.keys(fields).length>1 || fragments.length || bodies.length || reordered) {
    const subjectFragmentIds=[entry?.base?.id,...storedRows.keys()].filter(Boolean);
    await ui.bridge.session.runtime.saveEnvironmentEdit({layer,category:fields,fragments,bodies,removedSliceIds,restoreParent,subjectFragmentIds,
      ...(reordered && {orderedSliceIds})});
  }
  return materialPackageId(baseId || orderedSliceIds[0]);
}
