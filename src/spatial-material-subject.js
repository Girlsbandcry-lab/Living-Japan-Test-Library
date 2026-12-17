import {isManualSlice,materialCalendarFor,retainedMaterialCalendar, materialGroupId, materialOwnFragmentId, materialPackageId, materialScopedSwitchId, MATERIAL_ANY_REGION_ID} from './material-library.js';
import {validateConditions} from './material-conditions.js';
import {calendarReference,usesCalendar} from './world-calendar.js';
import {materialCalendarChoices} from './calendar-scopes.js';
import {nextPersonalNumber} from './material-numbers.js';
import {BUILTIN_MATERIAL_CATEGORIES} from './material-catalog.js';
import {checkedBadgeText} from './spatial-category-badge.js';
import {spatialMaterialCategory} from './spatial-place-types.js';
import {removeMaterialSlices, stageSliceOrder} from './material-subject-edit.js';

const japanCategories = new Set(BUILTIN_MATERIAL_CATEGORIES.map(row=>row.id));
const isSpatial = row => row?.layer === 'IN' || row?.layer === 'EX';
const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const keywords = values => [...new Set((values || []).map(word=>word.trim()).filter(Boolean))];

// LJ-PILOT-TAG-RESET · 只有清除作品原有自设签，才需要保存空串覆盖。
export function redundantSpatialTag(data,id,row) {
  if (row?.expansionTag!=='') return false;
  const shared=data.sharedMaterials?.categories?.[id];
  if (row.spatialSourceOnly && !shared) return false;
  const board=data.isolatedBoardRuntime ? data.boardMaterials?.categories?.[id] : null;
  return !(shared?.expansionTag ?? board?.expansionTag)?.trim();
}

function shortTitle(title,name) {
  const text = String(title || '').trim();
  if (!name || !text.startsWith(name)) return text;
  const tail = text.slice(name.length).trimStart();
  return /^[·・]/u.test(tail) ? tail.slice(1).trim() : text;
}

export function spatialSubjectRows(data,id) {
  if (!isSpatial(data.materialLibrary?.categories[id])) throw Error('找不到当前板块的空间分类');
  return Object.values(data.materialLibrary.fragments).filter(row=>row.categoryId === id);
}

export function readSpatialDraft(engine,id,overrides,settings) {
  const library = engine.data.materialLibrary;
  const rows = spatialSubjectRows(engine.data,id), category = library.categories[id];
  const hasChildren = Object.values(library.categories).some(row=>row.parentId===id);
  const readBody = row => {
    const variant = engine.editableVariantsForPackage(materialPackageId(row.id))[0];
    return overrides?.records?.[variant?.slotKey]?.body ?? variant?.body ?? '';
  };
  const own = rows.find(row=>row.ownBody);
  return {id,layer:category.layer,name:category.name,parentId:category.parentId || null,
    ...(Array.isArray(category.priorityKeywords) && {priorityKeywords:[...category.priorityKeywords]}),
    ...(category.defaultPriorityKeywords?.length && {defaultPriorityKeywords:[...category.defaultPriorityKeywords]}),
    ...(category.timeWeights && {timeWeights:structuredClone(category.timeWeights)}),
    subjectConditions:structuredClone(category.subjectConditions || {}),subjectCalendar:structuredClone(category.subjectCalendar || {}),
    enabled:settings?.groups?.[materialGroupId(id)]!==false,
    baseEnabled:settings?.packages?.[materialPackageId(own?.id || materialOwnFragmentId(id))]!==false,
    nodeRole:category.nodeRole === 'material_tag' ? 'material_tag' : 'place_type',
    kind:category.spatialKind==='folder' || hasChildren ? 'folder' : 'leaf',
    effectiveExpansionTag:spatialMaterialCategory(library.categories,id)?.effectiveExpansionTag || '',
    activationKeywords:[...(category.activationKeywords || [])],headingMode:category.headingMode || 'category',displayTitle:category.displayTitle || '',
    badgeText:category.badgeText || '', expansionTag:category.expansionTag || '', body:own ? readBody(own) : '',
    slices:rows.filter(row=>!row.ownBody).map(row=>({id:row.id,title:shortTitle(row.title,category.name),
      ...(row.sliceLabel!==undefined && {sliceLabel:row.sliceLabel}),
      manualOnly:isManualSlice(row),...(row.realmId && {realmId:row.realmId}),
      active:isManualSlice(row) ? settings?.groups?.[materialScopedSwitchId(materialPackageId(row.id))]!==false
        : (settings?.packages?.[materialPackageId(row.id)] ?? row.defaultEnabled)!==false,
      activationKeywords:[...(row.activationKeywords || [])],...(row.calendar && {calendar:structuredClone(row.calendar)}),
      ...(row.scopeNote && {scopeNote:row.scopeNote}),
      body:readBody(row),conditions:structuredClone(row.conditions || {})}))};
}

// LJ-QUEUE-2.3: stage one subject's registration and write its changed prose to the existing editable slots.
export function stageSpatialSubject(state,data,input,original) {
  const live = data.materialLibrary, library = state.materialLibrary;
  const id = input.id || nextPersonalNumber(library,input.layer,'C'), name = String(input.name || '').trim();
  const layer = input.layer, parentId = input.parentId || null;
  const existing = live?.categories[id], parent = live?.categories[parentId];
  if (!name || !isSpatial(input)) throw Error('请选择场馆或户外通道，并填写分类名称');
  if (input.id && (!existing || existing.layer !== layer)) throw Error('当前空间分类已变更，请重新打开');
  const nodeRole = (existing?.nodeRole || input.nodeRole || parent?.nodeRole) === 'material_tag' ? 'material_tag' : 'place_type';
  if (parentId && (parent?.layer !== layer || (parent.nodeRole==='material_tag') !== (nodeRole==='material_tag'))) throw Error('请选择同通道中的上层分类');
  if (input.kind==='leaf' && Object.values(live.categories).some(row=>row.parentId===id)) throw Error('有下级的分类需保留为文件夹');
  const category = {...library.categories[id]};
  const selected=calendarReference(data,input.calendarRealmId) || input.calendarRealmId;
  const dates=selected && (materialCalendarChoices(data,'@any').find(c=>c.realmId===selected) || retainedMaterialCalendar(data,selected));
  function setCalendar(row,source){
    if(!selected)return;
    if(usesCalendar(source)){
      if(!dates || dates.missingCalendar)throw Error('所选历法未匹配，请重新选择日期和天象的依据。');
      row.realmId=dates.realmId;
      if(dates.calendarSpec)(library.calendarByRealm ||= {})[dates.realmId]=structuredClone(dates.calendarSpec);
    }else delete row.realmId;
  }
  if (typeof input.enabled==='boolean' && input.enabled!==(original?.enabled ?? true)) {
    ((state.livingJapanSettings ||= {}).groups ||= {})[materialGroupId(id)]=input.enabled;
  }
  if (typeof input.baseEnabled==='boolean' && input.baseEnabled!==(original?.baseEnabled ?? true)) {
    ((state.livingJapanSettings ||= {}).packages ||= {})[materialPackageId(materialOwnFragmentId(id))]=input.baseEnabled;
  }
  if (!existing) Object.assign(category,{id,layer,nodeRole,name,parentId});
  const changes = {name,parentId,kind:input.kind || 'leaf'};
  if (input.expansionTag!==undefined) changes.expansionTag=String(input.expansionTag || '').trim();
  // 个人自设只存本层，沿用时撤销覆盖，不把继承结果抄到子级。
  if (nodeRole === 'place_type' && Object.hasOwn(input,'priorityKeywords')) {
    const words = input.priorityKeywords == null ? undefined : keywords(input.priorityKeywords);
    if (!equal(original?.priorityKeywords,words)) {
      const source = data.sharedMaterials?.categories?.[id] || data.boardMaterials?.categories?.[id];
      if (equal(source?.priorityKeywords,words)) delete category.priorityKeywords;
      else category.priorityKeywords = words ?? null;
    }
  }
  if (input.timeWeights!==undefined) changes.timeWeights = structuredClone(input.timeWeights);
  if (input.subjectConditions!==undefined) {
    validateConditions(input.subjectConditions || {},dates?dates.calendarSpec:materialCalendarFor(data,{},existing || parent));
    changes.subjectConditions=structuredClone(input.subjectConditions || {});
  }
  if (input.subjectCalendar!==undefined) changes.subjectCalendar=structuredClone(input.subjectCalendar || {});
  if (input.subjectConditions!==undefined || input.subjectCalendar!==undefined) setCalendar(category,{...existing,...changes});
  if (input.activationKeywords!==undefined) changes.activationKeywords=keywords(input.activationKeywords);
  if (input.headingMode!==undefined) changes.headingMode=input.headingMode;
  if (input.displayTitle!==undefined) changes.displayTitle=input.displayTitle.trim();
  if (!parentId && nodeRole === 'place_type' && !japanCategories.has(id) && input.badgeText !== undefined) changes.badgeText = checkedBadgeText(input.badgeText);
  for (const [key,value] of Object.entries(changes)) {
    if (!equal(original?.[key],value)) category[key==='kind' ? 'spatialKind' : key] = value;
  }
  const removed = new Set((original?.slices || []).map(slice=>slice.id));
  const bodies = new Map(), sliceIds = new Set();
  const existingSlices = new Map((original?.slices || []).map(slice=>[slice.id,slice]));
  for (const slice of input.slices || []) {
    const sliceId = slice.id || nextPersonalNumber(library,layer,'S',sliceIds.size+1);
    const source = live.fragments[sliceId], before = existingSlices.get(sliceId);
    if (sliceIds.has(sliceId) || source && (source.categoryId!==id || source.ownBody) || before && !source) throw Error('条件切片已变更，请重新打开');
    const scopeNote=String(slice.scopeNote ?? before?.scopeNote ?? '').trim();
    const scopeChanged=scopeNote!==(before?.scopeNote || '');
    const wasManual=before?.manualOnly ?? isManualSlice(source);
    const manualOnly=slice.manualOnly ?? wasManual;
    const changedMode=manualOnly!==wasManual;
    const active=slice.active ?? before?.active ?? true;
    if (changedMode || active!==(before?.active ?? true)) {
      const settings=state.livingJapanSettings ||= {};
      const pid=materialPackageId(sliceId),key=materialScopedSwitchId(pid);
      if (changedMode) {
        delete settings.packages?.[pid];
        delete settings.groups?.[key];
      }
      if (manualOnly) {
        if (active) delete settings.groups?.[key];
        else (settings.groups ||= {})[key]=false;
      } else (settings.packages ||= {})[pid]=active;
    }
    sliceIds.add(sliceId);
    removed.delete(sliceId);
    const requested = shortTitle(shortTitle(slice.title,name),original?.name);
    const title = requested || before?.title || name;
    const label = slice.sliceLabel ?? (requested ? before?.sliceLabel : '');
    const conditions = slice.conditions || {};
    validateConditions(conditions,dates?dates.calendarSpec:materialCalendarFor(data,source,existing || parent));
    const words=keywords(slice.activationKeywords ?? before?.activationKeywords);
    const calendar=slice.clearCalendar ? undefined : slice.calendar ?? before?.calendar;
    const moved=dates && source?.realmId && source.realmId!==dates.realmId && usesCalendar({conditions,calendar},dates.calendarSpec);
    if (!before || moved || before.title!==title || before.sliceLabel!==label || changedMode || scopeChanged || !equal(before.conditions,conditions) || !equal(before.activationKeywords,words) || !equal(before.calendar,calendar)) {
      const row = {...library.fragments[sliceId], id:sliceId, categoryId:id,regionId:source?.regionId || MATERIAL_ANY_REGION_ID};
      if (!before || before.title!==title) row.title = title;
      if (label!==before?.sliceLabel) row.sliceLabel=label;
      if (scopeChanged) row.scopeNote=scopeNote;
      if (!before || scopeChanged || changedMode) row.manualOnly=manualOnly;
      if (changedMode) row.defaultEnabled=!manualOnly;
      if (!before || !equal(before.conditions,conditions)) row.conditions = structuredClone(conditions);
      // LJ-SCENE-MODE · 切换挂接方式时一并保存眼前的词，包括主动留空。
      if (changedMode || !equal(before?.activationKeywords || [],words)) row.activationKeywords=words;
      if (!equal(before?.calendar,calendar)) {
        if (calendar) {row.calendar=structuredClone(calendar);delete row.clearCalendar;}
        else {delete row.calendar;row.clearCalendar=true;}
      }
      setCalendar(row,{conditions,calendar});
      library.fragments[sliceId] = row;
    }
    if ((before?.body || '') !== (slice.body || '')) bodies.set(sliceId,slice.body || '');
  }
  if (removed.size) {
    category.id=id;
    removeMaterialSlices(state,data,category,removed);
  }
  stageSliceOrder(state,data,id,[...sliceIds]);
  if ((original?.body || '') !== (input.body || '')) {
    if (existing?.canOwnBody === false) category.canOwnBody=true;
    bodies.set(materialOwnFragmentId(id),input.body || '');
  }
  const requiresSharedSource = key => Boolean(data.sharedMaterials?.categories?.[key] && (data.isolatedBoardRuntime || !japanCategories.has(key)));
  if (requiresSharedSource(id)) category.spatialSourceOnly=true;
  if (requiresSharedSource(parentId)) library.categories[parentId]={...library.categories[parentId],id:parentId,spatialSourceOnly:true};
  if (redundantSpatialTag(data,id,category)) delete category.expansionTag;
  if (Object.keys(category).some(key=>key!=='id')) library.categories[id] = {id,...category};
  else delete library.categories[id];
  return {id,name,layer,parentId,nodeRole,bodies};
}

export function writeMaterialBodies(engine,state,bodies) {
  const overrides = state.livingJapanTextOverrides;
  for (const [id,body] of bodies) {
    const variant = engine.editableVariantsForPackage(materialPackageId(id))[0];
    if (!variant) throw Error('找不到该词条的正文位置');
    const hasSourceText = engine.data.materialLibrary.fragments[id]?.sharedBodyRef?.hasText;
    if (body === variant.body && (body || !hasSourceText)) delete overrides.records[variant.slotKey];
    else overrides.records[variant.slotKey] = engine.createOverrideRecord(variant,body);
    delete overrides.orphans[variant.slotKey];
  }
}
