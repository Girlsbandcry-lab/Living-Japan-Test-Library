import {materialCalendarFor, materialOwnFragmentId, materialPackageId, MATERIAL_ANY_REGION_ID} from './material-library.js';
import {validateConditions} from './material-conditions.js';
import {BUILTIN_MATERIAL_CATEGORIES} from './material-catalog.js';
import {checkedBadgeText} from './spatial-category-badge.js';
import {spatialPlaceTypeIndex} from './spatial-place-types.js';
import {removeMaterialSlices, setScopedSliceEnabled, stageSliceOrder} from './material-subject-edit.js';

const japanCategories = new Set(BUILTIN_MATERIAL_CATEGORIES.map(row=>row.id));
const isSpatial = row => row?.layer === 'IN' || row?.layer === 'EX';
const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const keywords = values => [...new Set((values || []).map(word=>word.trim()).filter(Boolean))];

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
    nodeRole:category.nodeRole === 'material_tag' ? 'material_tag' : 'place_type',
    kind:category.spatialKind==='folder' || hasChildren ? 'folder' : 'leaf',
    effectiveExpansionTag:spatialPlaceTypeIndex(library.categories).byId.get(id)?.effectiveExpansionTag || '',
    activationKeywords:[...(category.activationKeywords || [])],headingMode:category.headingMode || 'category',displayTitle:category.displayTitle || '',
    badgeText:category.badgeText || '', expansionTag:category.expansionTag || '', body:own ? readBody(own) : '',
    slices:rows.filter(row=>!row.ownBody).map(row=>({id:row.id,title:shortTitle(row.title,category.name),
      activationKeywords:[...(row.activationKeywords || [])],...(row.calendar && {calendar:structuredClone(row.calendar)}),
      ...(row.scopeNote && {scopeNote:row.scopeNote,enabled:settings?.packages?.[materialPackageId(row.id)] ?? row.defaultEnabled !== false}),
      body:readBody(row),conditions:structuredClone(row.conditions || {})}))};
}

// LJ-QUEUE-2.3: stage one subject's registration and write its changed prose to the existing editable slots.
export function stageSpatialSubject(state,data,input,original) {
  const live = data.materialLibrary, library = state.materialLibrary;
  const id = input.id || crypto.randomUUID(), name = String(input.name || '').trim();
  const layer = input.layer, parentId = input.parentId || null;
  const existing = live?.categories[id], parent = live?.categories[parentId];
  if (!name || !isSpatial(input)) throw Error('请选择场馆或户外通道，并填写分类名称');
  if (input.id && (!existing || existing.layer !== layer)) throw Error('当前空间分类已变更，请重新打开');
  const nodeRole = (existing?.nodeRole || input.nodeRole || parent?.nodeRole) === 'material_tag' ? 'material_tag' : 'place_type';
  if (parentId && (parent?.layer !== layer || (parent.nodeRole==='material_tag') !== (nodeRole==='material_tag'))) throw Error('请选择同通道中的上层分类');
  if (input.kind==='leaf' && Object.values(live.categories).some(row=>row.parentId===id)) throw Error('有下级的分类需保留为文件夹');
  const category = {...library.categories[id]};
  if (!existing) Object.assign(category,{id,layer,nodeRole,name,parentId});
  const changes = {name,parentId,kind:input.kind || 'leaf',expansionTag:String(input.expansionTag || '').trim()};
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
    const sliceId = slice.id || crypto.randomUUID();
    const source = live.fragments[sliceId], before = existingSlices.get(sliceId);
    if (sliceIds.has(sliceId) || source && (source.categoryId!==id || source.ownBody) || before && !source) throw Error('条件切片已变更，请重新打开');
    if (source?.scopeNote && typeof slice.enabled === 'boolean' && slice.enabled !== before?.enabled) {
      const settings = state.livingJapanSettings ||= {};
      setScopedSliceEnabled(settings,materialPackageId(sliceId),slice.enabled);
    }
    sliceIds.add(sliceId);
    removed.delete(sliceId);
    const title = shortTitle(shortTitle(slice.title,name),original?.name);
    if (!title) throw Error('请填写条件切片名称');
    const conditions = slice.conditions || {};
    validateConditions(conditions,materialCalendarFor(data,source,existing || parent));
    const words=keywords(slice.activationKeywords ?? before?.activationKeywords);
    const calendar=slice.clearCalendar ? undefined : slice.calendar ?? before?.calendar;
    if (!before || before.title!==title || !equal(before.conditions,conditions) || !equal(before.activationKeywords,words) || !equal(before.calendar,calendar)) {
      const row = {...library.fragments[sliceId], id:sliceId, categoryId:id,regionId:source?.regionId || MATERIAL_ANY_REGION_ID};
      if (!before || before.title!==title) row.title = title;
      if (!before || !equal(before.conditions,conditions)) row.conditions = structuredClone(conditions);
      if (!equal(before?.activationKeywords || [],words)) row.activationKeywords=words;
      if (!equal(before?.calendar,calendar)) {
        if (calendar) {row.calendar=structuredClone(calendar);delete row.clearCalendar;}
        else {delete row.calendar;row.clearCalendar=true;}
      }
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
  if (Object.keys(category).length) library.categories[id] = {id,...category};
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
