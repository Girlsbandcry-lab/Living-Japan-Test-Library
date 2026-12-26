import {createAdultMaterialAccess} from './material-adult-access.js';
import {environmentDecision} from './area-environment.js';
import {materialConditionReview} from './material-condition-overlap.js';
import {isManualSlice,materialBindingTarget,environmentSubjectControlId,environmentSubjectName,environmentBindingState,environmentBindingId,isEnvironmentDirectory} from './material-subject-targets.js';
import {createSmartTextScanner} from './smart-name-folding.js';
export {environmentSubjectControlId,isManualSlice};
import {regionIdsForPlace,regionalWakePath,regionMember,regionSelection,regionReference,projectRegionPreset,requestRegionData} from './region-groups.js';
export {inferClimateRegion} from './material-climate-region.js';
import {calendarSpecFor,calendarReference,hasWorldCalendar,realmMaterialVisible,resolveWorldCalendar,registeredWorldCalendars,usesCalendar,fitsLocalCalendar} from './world-calendar.js';
import {eventArticleBase} from './official-event-conditions.js';
import {calendarMemberFocus,materialCalendarChoices} from './calendar-scopes.js';
import {isEnvironmentLayer,projectStandingBodies} from './environment-standing-body.js';
import {folderScope,subjectScopeParent,resolveEventLead} from './environment-directory.js';
import {applySubjectRules} from './environment-subject-rules.js';
import {placeSlices,sceneTargets} from './official-place-scenes.js';
import {createEventVenueIndex, matchSceneEventVenues, matchesVenueType, requiresEventVenue} from './event-venues.js';
import {venueAtEntity} from './material-venue-gates.js';
import { completePlaceNames, normalizeSurfacePlaceEntity, storedPlaceNames, surfaceActivationNames, usesSurfaceNames } from './place-surface-names.js';
import { isSharedMaterialId } from './material-identifiers.js';
import { isPlaceEntityId } from './place-numbers.js';
import { BUILTIN_MATERIAL_CATEGORIES, isRetiredLegacyMaterialId, LEGACY_TN_CATEGORY_REDIRECTS, MATERIAL_LAYER_LABELS, MATERIAL_REGIONS } from './material-catalog.js';
import { keepPersonalNatureLinks, moveInsectSelections } from './tn-nature-keywords.js';
import { oldWeatherControl, oldWeatherRoot, retainedWeatherFolders } from './weather-upgrade.js';
import { weatherFamily, replacementIndex, weatherPolicy, weatherRegionIds, weatherRank } from './weather-inheritance.js';
import { tnWakeMode, tnWordTargetsSlice } from './tn-auto-regional.js';
import { JAPAN_WEATHER_FRAGMENTS } from '../data/materials/japan-weather-seasons.js';
import { ownCategory, purgeRetiredMaterialScaffolds } from './retired-material-migration.js';
import { spatialMaterialCategory } from './spatial-place-types.js';
import { LEGACY_CATEGORY_REDIRECTS, spatialCategoryId } from './legacy-spatial-ids.js';
import { canonicalPlaceContext, placeIdentityIds } from './place-identities.js';
import { isHiddenPlace } from './place-hidden.js';
import { isPausedBoardRegion } from './board-region-containers.js';
import { chainPlaceIdentity, chainPlaceTriggers } from './chain-place-names.js';
import { calendarWindowState,evaluateMaterialWindow,materialCalendarPhase, eventOccurrence, eventPhaseParagraphs, eventLeadPriority, cleanMaterialFragment, supersededCalendarEvents } from './material-leaf-import.js';

// LJ-MATERIAL-PIPELINE-20261030: empty taxonomy, explicit place tags and regional fragments share the existing macro route.
const clone = value => JSON.parse(JSON.stringify(value));
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const maps = ['categories', 'regions', 'fragments', 'places', 'bindings'];
const subjectFields = ['subjectId','subjectParentId','inheritRegion','subjectConditions','subjectCalendar','venueTypeIds','transitionMinutes','eventLeadDays'];
const emptyHash = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
export const materialPackageId = id => 'LJ_FRAGMENT_' + encodeURIComponent(id);
export const materialLayerGroupId = layer => 'LJ_MATERIAL_LAYER_' + layer;
export const materialScopedSwitchId = pid => 'LJ_MATERIAL_SCOPE_' + pid;
export function isPlaceBodyPackage(item) {
  return Boolean(item && !item.materialFragmentId &&
    (item.placeId || item.canonicalPlaceId || item.sourceObjectId || item.userSlotId || item.administrativeControlGroupIds?.length));
}
export const materialGroupId = (id, regionId = '') => 'LJ_MATERIAL_' + encodeURIComponent(regionId) + '/' + encodeURIComponent(id);
export const materialRegionGroupId = id => 'LJ_MATERIAL_REGION_' + encodeURIComponent(id);
export const materialCategoryNodeId = (id, regionId = '') => 'material:' + encodeURIComponent(regionId) + ':' + encodeURIComponent(id);
// LJ-MATERIAL-OWN-BODY-20261103: category text has stable fragment slots, independent from its branch and children.
export const materialOwnFragmentId = (categoryId, regionId = '') => '@own/' + encodeURIComponent(categoryId) + '/' + encodeURIComponent(regionId);
// LJ-UNIVERSAL-20261103: unrestricted text owns a separate scope, never a place's geographic region.
export const MATERIAL_ANY_REGION_ID = '@any';
const unrestrictedRegion = { id: MATERIAL_ANY_REGION_ID, name: '不限地域', parentId: null };
export const materialRegionRows = library => [unrestrictedRegion, ...Object.values(library.regions)];
const presetIds=new Set(MATERIAL_REGIONS.map(r=>r.id));
export const materialRegionPath = (library, id) => id === MATERIAL_ANY_REGION_ID ? [unrestrictedRegion] :
  !library.isolatedBoard && presetIds.has(id) && library.regions?.[id] ? [library.regions[id]] : regionPath(library,id);
export const isUniversalMaterial = fragment => fragment?.regionId === MATERIAL_ANY_REGION_ID && !fragment.calendar && !fragment.pendingCondition && !(fragment.manualOnly ?? fragment.scopeNote) && !fragment.activationKeywords?.length && fragment.defaultEnabled !== false && !Object.values(activeConditions(fragment.conditions) || {}).some(value => Array.isArray(value) ? value.length : Boolean(value));

// LJ-R43-PROMPT-TITLES: only the prompt hides management notes after U+00B7.
export function cleanMaterialDisplayTitle(rawTitle, categoryName = '') {
  const title = String(rawTitle || '').replace(/〔[大小]带〕/gu, '').trim();
  const short = stripMaterialVersion(title.split('·', 1)[0].trim());
  return short || String(categoryName || '').trim() || title.replace(/·/gu, '').trim();
}

export function stripMaterialVersion(title) {
  return title
    .replace(/[_＿](?:令和|平成|\d{4}年)[^_＿]*版$/u, '')
    .replace(/[（(](?:(?:令和|平成)(?:\d+月\d+日)?版|[vV]?[\d.]+版)[）)]$/u, '')
    .trim();
}

export function materialPromptHeading(fragment = {}, category = {}, categories) {
  const spatial = category.layer === 'IN' || category.layer === 'EX';
  const mode = (spatial && category.headingMode) || fragment.headingMode || category.headingMode ||
    (category.layer === 'TN' ? 'none' : category.layer === 'EV' ? 'formal' : 'category');
  if (category.layer === 'TN') {
    const custom=(fragment.displayTitle ?? category.displayTitle ?? '').trim();
    const title=mode==='none' ? '' : mode==='category' ? category.displayTitle || category.name :
      custom || environmentSubjectName(category,fragment);
    return {mode,title:(title || '').trim()};
  }
  const title = mode === 'none' ? '' : mode === 'category'
    ? category.displayTitle?.trim() || (categories && spatialMaterialCategory(categories,category.id)?.effectiveExpansionTag) || category.name?.trim() || ''
    : (spatial && category.headingMode ? category.displayTitle?.trim() || category.name || ''
      : fragment.displayTitle?.trim() || fragment.subjectName?.trim() || cleanMaterialDisplayTitle(fragment.title, category.name)).trim();
  return { mode, title };
}

export function normalizeMaterialLibrary(raw = {}, legacyContainer) {
  if (!object(raw)) throw new Error('词条登记必须是有效对象');
  if (Number(raw.schemaVersion || 1) !== 1) throw new Error('词条登记版本暂不支持');
  let hasRetiredCategory = false;
  const result = { schemaVersion: 1 };
  if (object(raw.numberBook)) result.numberBook = {...raw.numberBook};
  if (raw.calendarByRealm) result.calendarByRealm = clone(raw.calendarByRealm);
  if (raw.boardRealmOverride) result.boardRealmOverride = clone(raw.boardRealmOverride);
  for (const key of maps) {
    if (raw[key] !== undefined && !object(raw[key])) throw new Error('词条登记的' + key + '格式无效');
    result[key] = clone(raw[key] || {});
    for (const [id, row] of Object.entries(result[key])) {
      if (!id || !object(row) || (row.id && row.id !== id)) throw new Error('词条登记编号不一致：' + id);
      row.id = id;
      if (key === 'categories' || key === 'fragments') {
        if (row.conditions) row.conditions=activeConditions(row.conditions);
        if (row.subjectConditions) row.subjectConditions=activeConditions(row.subjectConditions);
        if (row.subjectRules) for(const rule of Object.values(row.subjectRules))
          if (rule?.subjectConditions) rule.subjectConditions=activeConditions(rule.subjectConditions);
      }
      if (legacyContainer && !hasRetiredCategory) {
        hasRetiredCategory = isRetiredLegacyMaterialId(row.categoryId) ||
          (key === 'categories' && (isRetiredLegacyMaterialId(id) || isRetiredLegacyMaterialId(row.parentId))) ||
          (key === 'fragments' && isRetiredLegacyMaterialId(ownCategory(id)));
      }
      if (key === 'fragments' && (row.sourceNotes !== undefined || row.sourceCondition !== undefined || row.sourcePath || typeof row.pendingCondition === 'string')) {
        const {body,...fields}=row;
        result[key][id] = cleanMaterialFragment(fields, result.categories?.[row.categoryId]?.layer);
        if (Object.hasOwn(row,'body')) result[key][id].body=body;
      }
    }
  }
  moveInsectSelections(result);
  if (hasRetiredCategory) {
    legacyContainer.livingJapanTextOverrides ??= { records: {}, orphans: {} };
    purgeRetiredMaterialScaffolds({ materialLibrary: result, livingJapanTextOverrides: legacyContainer.livingJapanTextOverrides });
  }
  return result;
}

function hierarchy(table, id) {
  const path = [], seen = new Set();
  while (id) {
    if (seen.has(id)) throw new Error('分类或地域不能循环包含');
    seen.add(id);
    const row = table[id];
    if (!row) throw new Error('找不到分类或地域：' + id);
    path.unshift(row); id = row.parentId;
  }
  return path;
}
export const categoryPath = (library, id) => hierarchy(library.categories, id);
export const materialFragmentPath = (library, fragment) => categoryPath(library, subjectScopeParent(fragment));
export const regionPath = (library, id) => hierarchy(library.regions, id);

export function materialCategoryControls(library, category, regionId, path = categoryPath(library,category.id)) {
  const global = path.map(row=>materialGroupId(row.id));
  if (category.layer !== 'TN' || !regionId) return global;
  const regions = regionId === MATERIAL_ANY_REGION_ID || library.regions?.[regionId] ? materialRegionPath(library,regionId) : [];
  const regional = regions.filter(row=>library.isolatedBoard || row.id!=='jp' || regionId==='jp');
  return [...regional.map(row=>materialRegionGroupId(row.id)),...global,
    ...regional.flatMap(region=>path.map(row=>materialGroupId(row.id,region.id)))];
}

export function defaultMaterialRegion(library) { return library.isolatedBoard ? MATERIAL_ANY_REGION_ID : 'jp'; }

import { activeConditions, validateConditions } from './material-conditions.js';
import { weatherCalendar } from './gregorian-preset.js';


export function materialCalendarFor(data, fragment = {}, category = {}) {
  const regionId=regionReference(data,fragment.regionId);
  if(fragment.regionId && regionId===null)return weatherCalendar({calendarBase:'free'});
  const saved=fragment.realmId || category.realmId;
  const realm=calendarReference(data,saved) || saved;
  const declared = realm && realm!=='gregorian' && registeredWorldCalendars(data).get(realm);
  if (declared) return weatherCalendar({realmId:realm},calendarSpecFor(declared));
  if (realm==='gregorian' || !realm && (fragment.builtin || fragment.officialJapanEvent || fragment.bundledSource || fragment.materialSource?.bundled)) return null;
  if (realm) return weatherCalendar({realmId:realm});
  return weatherCalendar(hasWorldCalendar(data)?resolveWorldCalendar(data,regionId):data);
}

export function environmentEditRealm(data, fragment = {}, category = {}) {
  const library = data.materialLibrary;
  const regionId=regionReference(data,fragment.regionId);
  if(fragment.regionId && regionId===null)return resolveWorldCalendar(data,fragment.regionId);
  const area=library?.regions?.[regionId];
  const choices=area?.memberIds?.length && materialCalendarChoices(data,regionId);
  const saved=fragment.realmId || category.realmId;
  const requested=calendarReference(data,saved) || saved;
  const local = choices ? choices.find(c=>c.realmId===requested) || choices[0] : resolveWorldCalendar(data,regionId);
  if(requested && requested!==local.realmId && !registeredWorldCalendars(data).has(requested))
    return {realmId:requested,calendarSpec:null,calendarBase:'free',missingCalendar:true};
  const path = library?.regions?.[regionId] ? materialRegionPath(library,regionId) : [];
  const specified = [library?.boardRealmOverride,...path.map(row=>row.realmOverride)].some(rule=>rule?.realmId || rule?.worldCalendar);
  if (choices || specified || !(fragment.realmId || category.realmId || fragment.officialJapanEvent || fragment.builtin)) return local;
  const calendarSpec = materialCalendarFor(data,fragment,category);
  return {realmId:requested || calendarSpec?.realmId || 'gregorian',calendarSpec};
}

export function retainedMaterialCalendar(data,realmId) {
  if(realmId && registeredWorldCalendars(data).has(realmId))
    return {realmId,calendarSpec:materialCalendarFor(data,{realmId})};
}

// Keep one authored month table per realm so a change to the active region can put its entries to sleep.
export function rememberEnvironmentRealm(raw,data,row,source,category,selectedId) {
  const reference=row.regionId || source?.regionId;
  const regionId=regionReference(data,reference);
  if(reference && regionId===null)throw Error('地区组合未匹配，请重新选择。原编号 '+reference);
  if(row.regionId)row.regionId=regionId;
  const changedRegion=source && row.regionId && regionId!==regionReference(data,source.regionId);
  selectedId=calendarReference(data,selectedId) || selectedId;
  const direct=raw.regions?.[regionId]?.scopeKind==='direct' && raw.regions[regionId];
  // LJ-AREA-OWN-CLOCK · 展开时借来的整条条件，不是本片的日期依据。
  const value={...source,subjectConditions:undefined,subjectCalendar:undefined,...row,regionId};
  if(value.realmId)value.realmId=calendarReference(data,value.realmId) || value.realmId;
  const sources=selectedId || changedRegion || direct ? materialCalendarChoices(data,regionId,direct) : null;
  const requested=selectedId || !changedRegion && value.realmId;
  // 公历日期可以在多套另名公历共用。保留用户选的日期依据，不按地点顺序锁定第一套。
  const shared=requested==='gregorian' && sources?.some(c=>c.calendarSpec?.cycleMode==='gregorian' &&
    fitsLocalCalendar(c,{...value,realmId:'gregorian'},category));
  const selection=sources?.find(c=>c.realmId===requested) || shared && {realmId:'gregorian',calendarSpec:null};
  const retained=!selection && retainedMaterialCalendar(data,requested);
  if(selectedId && !selection && !retained && (usesCalendar(value) || category?.realmId))
    throw Error('所选历法未匹配，请重新选择日期和天象的依据。');
  const {realmId,calendarSpec,missingCalendar} = selection || retained || !requested && sources?.[0] ||
    environmentEditRealm(data,changedRegion && !selectedId?{...value,realmId:undefined}:value,category);
  if(missingCalendar && (usesCalendar(value) || category?.realmId))throw Error('历法未匹配，请先指定历法。');
  if (!usesCalendar(value,calendarSpec) && !category?.realmId) {
    delete row.realmId;
    return;
  }
  row.realmId=realmId;
  if (calendarSpec) (raw.calendarByRealm ||= {})[realmId]=clone(calendarSpec);
}

export function retainPersonalMaterialCalendars(raw,data,updated) {
  // LJ-R79-LOCAL-RETENTION: only a change of calendar at a member can detach its dated drafts.
  const changed=new Map();
  const moved=focus=>{
    const id=focus?.id || focus;
    if(!changed.has(id))changed.set(id,resolveWorldCalendar(data,focus).realmId!==resolveWorldCalendar(updated,focus).realmId);
    return changed.get(id);
  };
  const affected=new Map();
  function changedAt(regionId) {
    if(!affected.has(regionId)){
      const {mode,memberIds}=regionSelection(data,regionId);
      affected.set(regionId,memberIds.length
        ? memberIds.some(id=>moved(calendarMemberFocus(data,id) || regionId))
        : moved(mode==='any'?null:regionId));
    }
    return affected.get(regionId);
  }
  for (const row of Object.values(raw.fragments || {})) {
    const source=data.materialLibrary?.fragments?.[row.id], category=data.materialLibrary?.categories?.[source?.categoryId];
    if (!source || !isEnvironmentLayer(category?.layer) || row.realmId ||
        !(row.conditions || row.calendar || row.subjectConditions || row.subjectCalendar || row.eventPreview)) continue;
    const regionId=source.regionId || row.regionId;
    if (updated && !changedAt(regionId)) continue;
    const original={...row,regionId};
    rememberEnvironmentRealm(raw,data,original,source,category);
    if(original.realmId)row.realmId=original.realmId;
  }
}

function overlayEnvironmentCategory(category, saved) {
  const merged = {...category, ...saved};
  if (category.regionWakeModes && saved.regionWakeModes) merged.regionWakeModes = {...category.regionWakeModes, ...saved.regionWakeModes};
  return merged;
}

const formerEventControls=new WeakMap();
export function retainedEventArticles(library,container) {
  if (!library?.fragments) return [];
  let controls=formerEventControls.get(library);
  if (!controls) {
    controls=Object.values(library.fragments).filter(f=>sceneTargets(f).length).map(f=>({
      id:f.id, pid:materialPackageId(f.id), control:environmentSubjectControlId(library.categories[f.categoryId],f),
    }));
    formerEventControls.set(library,controls);
  }
  const {livingJapanSettings:settings,livingJapanTextOverrides:texts}=container;
  return controls.filter(({pid,control})=>settings?.packages?.[pid]===false || settings?.groups?.[control]===false ||
    texts?.records?.['P/'+pid] || texts?.orphans?.['P/'+pid]).map(row=>row.id);
}

function projectPlaceScenes(library, saved, retained, edits) {
  const linked=new Set(Object.values(saved.bindings).map(b=>b.categoryId));
  for (const table of [edits?.created,edits?.overrides]) {
    for (const patch of Object.values(table || {})) for (const link of patch.bindings || []) linked.add(link.categoryId);
  }
  const customized=new Set(Object.values(saved.fragments).flatMap(f=>[f.subjectId,f.subjectSourceId]).filter(Boolean));
  for (const f of Object.values(library.fragments)) {
    if (!sceneTargets(f).length) continue;
    // Old personal subjects stay intact, including their original binding and editing addresses.
    if (saved.fragments[f.id] || customized.has(f.subjectId) || customized.has(f.id) ||
        linked.has(f.subjectId) || linked.has(f.id) || saved.categories[f.categoryId]?.hiddenSliceIds?.includes(f.id) ||
        retained.has(f.id)) continue;
    delete library.fragments[f.id];
    for (const row of placeSlices(f)) library.fragments[row.id]=row;
  }
}

export function boardMaterialRegistrations(data, personal, container={}) {
  if (data.sharedMaterials) {
    const combined = normalizeMaterialLibrary(data.sharedMaterials), overrides = normalizeMaterialLibrary(personal);
    if (overrides.numberBook) combined.numberBook={...combined.numberBook,...overrides.numberBook};
    if (overrides.calendarByRealm) combined.calendarByRealm = {...combined.calendarByRealm,...overrides.calendarByRealm};
    if (overrides.boardRealmOverride) combined.boardRealmOverride = overrides.boardRealmOverride;
    if (!data.isolatedBoardRuntime) projectPlaceScenes(combined,overrides,new Set(retainedEventArticles(data.sharedMaterials,container)),container.placeEdits);
    const unavailable = new Set();
    const personalBases=new Set(Object.values(overrides.fragments).filter(f=>f.environmentRole==='base' || f.standingBody)
      .map(f=>f.subjectId || combined.fragments[f.subjectSourceId]?.subjectId).filter(Boolean));
    for (const f of Object.values(combined.fragments)) {
      if (!data.isolatedBoardRuntime && f.bundledSource && f.materialTargetId && !f.manualOnly &&
          ['IN','EX'].includes(combined.categories[f.categoryId]?.layer) && Object.hasOwn(f,'sliceLabel')) {
        const saved=overrides.fragments[f.id];
        if (saved?.title && saved.title!==f.title && !Object.hasOwn(saved,'sliceLabel')) delete f.sliceLabel;
        if (container.livingJapanSettings?.groups?.[materialScopedSwitchId(materialPackageId(f.id))]===false) f.defaultEnabled=false;
        if (f.activationKeywords?.length && isManualSlice(saved) && !Object.hasOwn(saved,'activationKeywords')) delete f.activationKeywords;
      }
      if (!f.officialEventArticle) continue;
      if (personalBases.has(f.subjectId)) continue;
      const own=overrides.fragments[f.id];
      if (own?.environmentRole==='slice' || own?.sliceLabel || own?.eventPreview?.leadOnly) continue;
      if (own?.conditions) f.environmentRole='base';
      else eventArticleBase(f);
    }
    if(!data.isolatedBoardRuntime){
      const scopes=new Map();
      for(const saved of Object.values(overrides.fragments)){
        const source=combined.fragments[saved.id];
        if(source?.officialJapanEvent && Object.hasOwn(saved,'regionId'))
          scopes.set(source.subjectId,saved);
      }
      const inheritedSubjects=new Set();
      for(const f of Object.values(combined.fragments)){
        if(!f.officialJapanEvent || !f.inheritRegion)continue;
        const saved=scopes.get(f.subjectId);
        if(saved && !saved.inheritRegion){
          f.regionId=saved.regionId;
          f.inheritRegion=false;
          continue;
        }
        inheritedSubjects.add(f.subjectId);
      }
      // Old added slices copied their owner's region even if the owner was never edited.
      for(const row of Object.values(overrides.fragments)){
        if(!row.subjectSourceId || combined.fragments[row.id] || row.inheritRegion===false)continue;
        const source=combined.fragments[row.subjectSourceId];
        if(source?.subjectId && source.subjectId===row.subjectId && inheritedSubjects.has(row.subjectId)
           && row.regionId===source.regionId)row.inheritRegion=true;
      }
    }
    for (const key of maps) for (const [id, row] of Object.entries(overrides[key])) {
      const source = combined[key][id];
      if (key === 'regions' && source) {
        combined.regions[id] = {...source,...row};
        continue;
      }
      if (key === 'categories' && row.spatialSourceOnly && !source) { unavailable.add(id); continue; }
      if (!isSharedMaterialId(id) && !row.sharedBodyRef) {
        const sharesSubject = key === 'categories' && source?.canonicalId === id ||
          key === 'fragments' && source?.ownBody && source.sharedBodyRef && !Object.hasOwn(row,'body');
        if (key === 'categories' && isEnvironmentLayer(source?.layer)) combined[key][id] = overlayEnvironmentCategory(source,row);
        else if (key === 'fragments' && isEnvironmentLayer(combined.categories[source?.categoryId]?.layer)) combined[key][id] = {...source,...row};
        else combined[key][id] = sharesSubject ? {...source,...row} : row;
        continue;
      }
      if (!source) continue;
      if (key === 'categories' && isEnvironmentLayer(source.layer)) {
        for (const field of ['name','parentId','environmentKind','authorRegionId','subjectRules','keywordGate','eventLeadDays']) if (Object.hasOwn(row,field)) source[field]=row[field];
      }
      if (key === 'categories' && row.semanticEmission) source.semanticEmission = row.semanticEmission;
      if (key === 'categories' && row.hiddenSliceIds) source.hiddenSliceIds = row.hiddenSliceIds;
      if (key === 'categories' && row.activationKeywords) source.activationKeywords = row.activationKeywords;
      if (key === 'categories' && source.layer === 'TN') {
        if (Object.hasOwn(row,'transitionMinutes')) source.transitionMinutes=row.transitionMinutes;
        if (Object.hasOwn(row,'keywordSliceIds')) source.keywordSliceIds=row.keywordSliceIds;
        if (row.wakeMode) source.wakeMode = row.wakeMode;
        if (row.regionWakeModes) source.regionWakeModes = {...source.regionWakeModes,...row.regionWakeModes};
      }
      if (key === 'categories' && ['IN','EX'].includes(source.layer)) {
        for (const field of ['name','parentId','badgeText','expansionTag','priorityKeywords','defaultPriorityKeywords','timeWeights','spatialKind','canOwnBody','subjectConditions','subjectCalendar']) if (Object.hasOwn(row,field)) source[field]=row[field];
      }
      if (key === 'categories' || key === 'fragments') {
        for (const field of ['headingMode', 'displayTitle', 'adultOnly']) if (Object.hasOwn(row, field)) source[field] = row[field];
      }
      if (key === 'fragments') {
        if (row.title && row.title!==source.title && !Object.hasOwn(row,'sliceLabel') && source.officialJapanEvent && source.sliceLabel==='') delete source.sliceLabel;
        for(const key of ['sliceOrder','sliceLabel','manualOnly','scopeNote','defaultEnabled']) if (Object.hasOwn(row,key)) source[key]=row[key];
        if (source.sceneSourceId || ['IN','EX'].includes(combined.categories[source.categoryId]?.layer)) {
          for (const field of ['title','regionId','conditions','activationKeywords']) if (Object.hasOwn(row,field)) source[field]=row[field];
        } else {
          for (const field of ['title','regionId','conditions','subjectName','activationKeywords','keywordGate','keywordSliceIds','semanticEmission','environmentRole','dateTrigger','realmId',...subjectFields]) if (Object.hasOwn(row,field)) source[field]=row[field];
        }
        if (row.calendar) source.calendar = row.calendar;
        else if (row.clearCalendar) delete source.calendar;
        if (Object.hasOwn(row,'typeId')) source.typeId = row.typeId;
        if (Object.hasOwn(row, 'eventPreview')) source.eventPreview = row.eventPreview;
        if (row.clearPending) delete source.pendingCondition;
      }
    }
    function availableCategory(id, path = new Set()) {
      if (unavailable.has(id)) return false;
      const row = combined.categories[id];
      if (!row) return !isSharedMaterialId(id);
      if (!row.parentId || path.has(id)) return true;
      return availableCategory(row.parentId, path.add(id));
    }
    for (const id of Object.keys(combined.categories)) if (!availableCategory(id)) unavailable.add(id);
    for (const id of unavailable) delete combined.categories[id];
    for (const key of ['fragments','bindings']) for (const [id, row] of Object.entries(combined[key])) {
      if (unavailable.has(row.categoryId) || isSharedMaterialId(row.categoryId) && !combined.fragments[row.categoryId]?.sceneSourceId && !materialBindingTarget(combined,row.categoryId)) delete combined[key][id];
    }
    personal = combined;
  }
  if (!data.isolatedBoardRuntime) return personal;
  const seed = normalizeMaterialLibrary(data.boardMaterials);
  const saved = normalizeMaterialLibrary(personal);
  if (saved.numberBook) seed.numberBook={...seed.numberBook,...saved.numberBook};
  if (saved.calendarByRealm) seed.calendarByRealm = {...seed.calendarByRealm,...saved.calendarByRealm};
  if (saved.boardRealmOverride) seed.boardRealmOverride = saved.boardRealmOverride;
  for (const key of maps) for (const [id,row] of Object.entries(saved[key])) {
    const existing = seed[key][id];
    const layer = key==='categories' ? existing?.layer : key==='fragments' ? seed.categories[existing?.categoryId]?.layer : null;
    if (key === 'regions' && existing) seed.regions[id] = {...existing,...row};
    else if (key === 'categories' && isEnvironmentLayer(layer)) seed[key][id] = overlayEnvironmentCategory(existing,row);
    else seed[key][id] = layer ? {...existing,...row} : row;
  }
  for (const [id,region] of Object.entries(data.boardFolderRegions || {})) {
    seed.regions[id] = {...seed.regions[id],...region,...(saved.regions[id]?.realmOverride && {realmOverride:saved.regions[id].realmOverride})};
  }
  for (const place of Object.values(seed.places)) {
    const current = data.canonicalPlaceContexts?.rows?.[place.id];
    if (current && data.boardFolderRegions) place.climateRegionId = current.climateRegionId;
  }
  return seed;
}

function applySliceOrders(library) {
  const rows = Object.values(library.fragments), groups = new Map();
  rows.forEach((row,i) => {
    if (!Number.isInteger(row.sliceOrder)) return;
    const category = library.categories[row.categoryId];
    const key = isEnvironmentLayer(category?.layer) ? environmentSubjectControlId(category,row) : row.categoryId;
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(i);
  });
  if (!groups.size) return;
  for (const indices of groups.values()) {
    const ordered = indices.map(i=>rows[i]).sort((a,b)=>a.sliceOrder-b.sliceOrder);
    indices.forEach((slot,i)=>{rows[slot]=ordered[i];});
  }
  library.fragments=Object.fromEntries(rows.map(row=>[row.id,row]));
}

export function addMaterialLibraryToData(data, raw = {}, container = {}) {
  const user = normalizeMaterialLibrary(raw, data.isolatedBoardRuntime ? undefined : container);
  // LJ-VENUE-CLASS-20261101 & LJ-BUILTIN-TN-SDQ20261126.7: coalesce shared receipts onto builtin switches.
  const mergedBuiltinFields = new Map();
  const environmentRedirects=data.isolatedBoardRuntime ? {} : {...LEGACY_TN_CATEGORY_REDIRECTS};
  if (!data.isolatedBoardRuntime) {
    retainedWeatherFolders(user);
    const legacyRedirects = { ...LEGACY_CATEGORY_REDIRECTS, ...LEGACY_TN_CATEGORY_REDIRECTS };
    const canonicalCatIds = new Set(BUILTIN_MATERIAL_CATEGORIES.map(c => c.id));
    const knownIds = new Set(canonicalCatIds);
    for (const id of Object.keys(user.categories)) knownIds.add(id);
    const remap = id => {
      if (!id || knownIds.has(id)) return id;
      const current = spatialCategoryId(id);
      return current === id ? legacyRedirects[id] || id : current;
    };
    for (const cat of Object.values(user.categories)) { if (cat.parentId) cat.parentId = remap(cat.parentId); }
    for (const [fid, frag] of Object.entries({ ...user.fragments })) {
      const nextCat = remap(frag.categoryId);
      if (nextCat !== frag.categoryId) {
        frag.categoryId = nextCat;
        if (fid.startsWith('@own/') && !isEnvironmentLayer(BUILTIN_MATERIAL_CATEGORIES.find(c=>c.id===nextCat)?.layer)) {
          const regionPart = fid.split('/').slice(2).join('/');
          const nextFid = '@own/' + encodeURIComponent(nextCat) + '/' + regionPart;
          delete user.fragments[fid];
          frag.id = nextFid;
          user.fragments[nextFid] = frag;
        }
      }
    }
    for (const bind of Object.values(user.bindings)) { bind.categoryId = remap(bind.categoryId); }

    const tnCoalesce = new Map();
    for (const row of Object.values(user.categories)) {
      if (isEnvironmentLayer(row.layer) && isSharedMaterialId(row.id) && row.canonicalId && canonicalCatIds.has(row.canonicalId) &&
          BUILTIN_MATERIAL_CATEGORIES.some(c=>c.id===row.canonicalId && c.layer===row.layer)) tnCoalesce.set(row.id,row.canonicalId);
    }
    if (tnCoalesce.size) {
      const sourcePieces = new Map();
      for (const f of Object.values(user.fragments)) {
        if (!tnCoalesce.has(f.categoryId)) continue;
        if (!sourcePieces.has(f.categoryId)) sourcePieces.set(f.categoryId,[]);
        sourcePieces.get(f.categoryId).push(f);
      }
      for (const [oldId, targetId] of tnCoalesce) {
        const oldRow = user.categories[oldId];
        if (targetId && oldRow) {
          if (isEnvironmentLayer(oldRow.layer)) environmentRedirects[oldId]=targetId;
          const fields = mergedBuiltinFields.get(targetId) || {};
          const pieces=sourcePieces.get(oldId) || [];
          // 选中的整稿自带一套词和对应表。另设的词条、地区稿只管自己的切片。
          if (oldRow.layer==='TN' && pieces.length && ['activationKeywords','keywordGate','keywordSliceIds'].some(k=>Object.hasOwn(oldRow,k))) {
            const rule={activationKeywords:oldRow.activationKeywords ?? [],keywordGate:oldRow.keywordGate ?? false,keywordSliceIds:oldRow.keywordSliceIds ?? {}};
            for (const f of pieces) {
              if (!f.subjectId && f.materialTargetId===targetId && !f.supplement) Object.assign(fields,rule);
              else for (const [key,value] of Object.entries(rule)) if (!Object.hasOwn(f,key)) f[key]=value;
            }
          } else if (oldRow.activationKeywords?.length) {
            fields.extraKeywords=[...new Set([...(fields.extraKeywords || []), ...oldRow.activationKeywords])];
          }
          for (const key of ['headingMode', 'displayTitle','wakeMode','semanticEmission','adultOnly','subjectRules']) if (Object.hasOwn(oldRow, key)) fields[key] = oldRow[key];
          if (oldRow.regionWakeModes) fields.regionWakeModes={...fields.regionWakeModes,...oldRow.regionWakeModes};
          mergedBuiltinFields.set(targetId, fields);
        }
        delete user.categories[oldId];
      }
      for (const cat of Object.values(user.categories)) {
        if (cat.parentId && tnCoalesce.has(cat.parentId)) {
          const nextParent = tnCoalesce.get(cat.parentId);
          if (nextParent) cat.parentId = nextParent;
          else delete cat.parentId;
        }
      }
      for (const frag of Object.values(user.fragments)) {
        if (tnCoalesce.has(frag.categoryId) && tnCoalesce.get(frag.categoryId)) frag.categoryId = tnCoalesce.get(frag.categoryId);
      }
      for (const bind of Object.values(user.bindings)) {
        if (tnCoalesce.has(bind.categoryId) && tnCoalesce.get(bind.categoryId)) bind.categoryId = tnCoalesce.get(bind.categoryId);
      }
    }
  }
  let library;
  if (data.isolatedBoardRuntime) {
    library = { ...user, isolatedBoard: true };
  } else {
    const seededCategories = Object.fromEntries(BUILTIN_MATERIAL_CATEGORIES.map(c => {
      const shared = mergedBuiltinFields.get(c.id);
      const saved = user.categories[c.id];
      const category = {...c,...shared,...saved};
      const personalLinks=keepPersonalNatureLinks(c,saved);
      if (personalLinks) category.keywordSliceIds=personalLinks;
      if (shared?.regionWakeModes && saved?.regionWakeModes) category.regionWakeModes={...shared.regionWakeModes,...saved.regionWakeModes};
      if (shared?.extraKeywords) {
        if (saved?.activationKeywords === undefined) category.activationKeywords=[...new Set([...(category.activationKeywords || []), ...shared.extraKeywords])];
        delete category.extraKeywords;
      }
      return [c.id, category];
    }));
    const mergedFragments = {};
    if (!data.disableBuiltinMaterials) {
      const replacements=Object.values(user.fragments).filter(f=>isSharedMaterialId(f.id) && !f.supplement);
      const supersededSubjects=new Set(replacements.map(f=>f.materialTargetId).filter(Boolean));
      const supersededLeafRegions=new Set(replacements.filter(f=>!f.materialTargetId || f.materialTargetId===f.categoryId)
        .map(f=>`${f.categoryId}||${f.regionId}`));
      for (const bf of JAPAN_WEATHER_FRAGMENTS) {
        if (supersededSubjects.has(bf.categoryId) || supersededLeafRegions.has(`${bf.categoryId}||${bf.regionId}`)) continue;
        mergedFragments[bf.id] = {...bf};
      }
    }
    for (const [fid, u] of Object.entries(user.fragments)) {
      if (mergedFragments[fid]) {
        const base = mergedFragments[fid];
        const next = {
          ...base,
          title: u.title || base.title,
          ...Object.fromEntries(['headingMode', 'displayTitle', 'adultOnly','typeId','eventPreview','subjectName','environmentRole','dateTrigger','realmId','activationKeywords','keywordGate','keywordSliceIds','sliceOrder','sliceLabel',...subjectFields].filter(k => Object.hasOwn(u, k)).map(k => [k, u[k]])),
          regionId: u.regionId || base.regionId,
          inheritRegion:u.inheritRegion ?? (!u.regionId && base.inheritRegion),
          conditions: u.conditions ?? base.conditions ?? {},
        };
        if (u.title && u.title!==base.title && !Object.hasOwn(u,'sliceLabel')) delete next.sliceLabel;
        if (u.calendar) next.calendar = clone(u.calendar);
        else if (u.clearCalendar) delete next.calendar;
        if (u.clearPending) delete next.pendingCondition;
        mergedFragments[fid] = next;
      } else {
        mergedFragments[fid] = u;
      }
    }
    library = { ...user,
      categories: { ...user.categories, ...seededCategories },
      // LJ-R13-CLIMATE: legacy receipts keep the same built-in region IDs and use the current official labels.
      regions: { ...user.regions, ...Object.fromEntries(MATERIAL_REGIONS.map(region =>
        [region.id,projectRegionPreset(data,region,user.regions[region.id])])) },
      fragments: mergedFragments,
    };
  }
  const scopesData={...data,materialLibrary:library};
  function bindRegion(row,field) {
    const id=row[field];
    if(!id || id.length<10)return;
    const key=regionReference(scopesData,id);
    if(!key)throw Error('地区组合未匹配，请重新选择。原编号 '+id);
    if(key!==id)row[field]=key;
  }
  for(const place of Object.values(library.places))bindRegion(place,'climateRegionId');
  for(const fragment of Object.values(library.fragments))if(!fragment.inheritRegion)bindRegion(fragment,'regionId');
  for (const category of Object.values(library.categories)) {
    bindRegion(category,'authorRegionId');
    for (const id of category.hiddenSliceIds || []) {
      const slice = library.fragments[id];
      if (slice?.categoryId === category.id && !slice.ownBody) {
        delete library.fragments[id];
        for (const [key,link] of Object.entries(library.bindings)) if (link.categoryId===id) delete library.bindings[key];
      }
    }
    if (isEnvironmentLayer(category.layer)) {
      category.canOwnBody=false;
      continue;
    }
    if (category.canOwnBody !== false) {
      const id = materialOwnFragmentId(category.id);
      const saved = library.fragments[id] || {};
      library.fragments[id] = { regionId:MATERIAL_ANY_REGION_ID, conditions: {}, ...saved,
        id, title: saved.title || category.name, categoryId: category.id, ownBody: true, familyId: '@own' };
    }
  }
  data.materialTextRecords=projectStandingBodies(library,container[data.textOverrideKey],defaultMaterialRegion(library),environmentRedirects);
  const scopes=new Map();
  for (const fragment of Object.values(library.fragments)) {
    if (!fragment.inheritRegion || !isEnvironmentLayer(library.categories[fragment.categoryId]?.layer)) continue;
    const parent=subjectScopeParent(fragment);
    if (!scopes.has(parent)) scopes.set(parent,folderScope(library,parent).regionId);
    const next=scopes.get(parent);
    if(fragment.officialJapanEvent && fragment.regionId!==next){
      const category=library.categories[fragment.categoryId];
      const old=environmentSubjectControlId(category,fragment);
      (library.previousSubjectSwitches ||= {})[old]=environmentSubjectControlId(category,{...fragment,regionId:next});
    }
    fragment.regionId=next;
  }
  applySubjectRules(library,user.fragments);
  applySliceOrders(library);
  // A personal rule for a withdrawn region waits in storage until the region returns.
  for (const [id,row] of Object.entries(library.regions)) {
    if (!row.name && row.realmOverride && Object.keys(row).every(key=>key==='id' || key==='realmOverride')) {
      const member=data.canonicalPlaceContexts?.adminNodes?.[id] || data.canonicalPlaceContexts?.rows?.[id];
      if(member) Object.assign(row,{name:member.name || member.label,scopeKind:'calendar'});
      else delete library.regions[id];
    }
    if(!library.isolatedBoard && row.parentId && library.regions[row.parentId]?.scopeKind==='group' && presetIds.has(id)) row.parentId=null;
  }
  data.materialLibrary = library;
  if (data.sharedMaterials?.calendarByRealm) library.calendarByRealm = {...data.sharedMaterials.calendarByRealm,...user.calendarByRealm};
  for (const category of Object.values(library.categories)) {
    if(category.realmId)category.realmId=calendarReference(data,category.realmId) || category.realmId;
    if (!category.name?.trim() || !['TN', 'EX', 'IN', 'EV'].includes(category.layer)) throw new Error('分类缺少名称或所属资料');
    if (categoryPath(library, category.id).some(c => c.layer !== category.layer)) throw new Error('下级分类必须与上级属于同一词条通道');
    if (category.activationKeywords !== undefined) {
      if (!Array.isArray(category.activationKeywords) || category.activationKeywords.some(word => typeof word !== 'string')) throw new Error('独立有效词应为文字列表');
      category.activationKeywords = [...new Set(category.activationKeywords.map(word => word.trim()).filter(Boolean))];
    }
  }
  for (const region of Object.values(library.regions)) { if (!region.name?.trim()) throw new Error('适用地域缺少名称'); regionPath(library, region.id); }
  const groupsById = new Map(data.controlGroups.map(group => [group.controlGroupId,group]));
  const addGroup = (id, label, layer) => {
    if (!groupsById.has(id)) {
      const group = {controlGroupId:id,label,layer,kind:'material',mode:'material',memberPackageIds:[]};
      groupsById.set(id,group);
      data.controlGroups.push(group);
    }
    data.defaultSettings.groups[id] ??= true;
  };
  for (const [layer, label] of Object.entries(MATERIAL_LAYER_LABELS)) addGroup(materialLayerGroupId(layer), label, layer);
  for (const region of materialRegionRows(library)) addGroup(materialRegionGroupId(region.id), region.name, 'TN');
  for (const category of Object.values(library.categories)) {
    addGroup(materialGroupId(category.id),category.name,category.layer);
    if (category.layer==='TN' && !category.parentId && !library.isolatedBoard)
      addGroup(materialGroupId(category.id,'metro'),category.name,'TN');
  }
  for (const item of data.packages) if (!library.isolatedBoard && item.layer === 'TN' && !item.materialFragmentId) item.legacyMaterialRegionId = 'metro';
  let order = Math.max(...data.packages.map(p => p.order || 0), 0) + 1;
  for (const fragment of Object.values(library.fragments)) {
    const category = library.categories[fragment.categoryId];
    if (!category || (fragment.regionId !== MATERIAL_ANY_REGION_ID && !library.regions[fragment.regionId]) || !fragment.title?.trim()) throw new Error('片段缺少名称、分类或适用地域');
    if (!isEnvironmentLayer(category.layer) && fragment.id===category.id && fragment.ownBody===undefined && isUniversalMaterial(fragment))
      fragment.ownBody=true;
    if (fragment.clearCalendar) delete fragment.calendar;
    if (category.layer==='EV') resolveEventLead(library,fragment);
    if (fragment.clearPending) delete fragment.pendingCondition;
    if (fragment.activationKeywords !== undefined) {
      if (!Array.isArray(fragment.activationKeywords) || fragment.activationKeywords.some(word=>typeof word!=='string')) throw Error('词条触发词应为文字列表');
      fragment.activationKeywords=[...new Set(fragment.activationKeywords.map(word=>word.trim()).filter(Boolean))];
    }
    if(fragment.realmId)fragment.realmId=calendarReference(data,fragment.realmId) || fragment.realmId;
    const spec=materialCalendarFor(data,fragment,category);
    validateConditions(fragment.conditions,spec);
    if (fragment.subjectConditions || category.subjectConditions) validateConditions(fragment.subjectConditions || category.subjectConditions,spec);
    const id = materialPackageId(fragment.id), slotKey = 'P/' + id;
    const builtinText = typeof fragment.body === 'string' ? fragment.body : '';
    const hasBuiltinText = Boolean(builtinText.trim());
    const bodyRef = fragment.sharedBodyRef;
    const bodyHash = bodyRef?.hash || (hasBuiltinText && fragment.bodySha256 ? fragment.bodySha256 : emptyHash);
    const resolvedBody = bodyRef ? (data.sharedMaterialBodies?.[bodyHash] || '') : builtinText;
    if (bodyRef && Object.hasOwn(data.sharedMaterialBodies || {},bodyHash)) fragment.body=resolvedBody;
    const path=materialFragmentPath(library,fragment);
    const controls = materialCategoryControls(library,category,fragment.regionId,path);
    if (category.layer==='TN') {
      for (const region of materialRegionPath(library,fragment.regionId)) {
        for (const c of path) addGroup(materialGroupId(c.id,region.id),c.name,category.layer);
      }
    }
    if (isEnvironmentLayer(category.layer)) {
      const key = environmentSubjectControlId(category,fragment);
      addGroup(key,environmentSubjectName(category,fragment),category.layer);
      if (category.weatherFamily && !library.isolatedBoard) {
        const old=oldWeatherControl(category,fragment);
        if (old && old!==key) (library.weatherSwitches ||= {})[key]=old;
      }
      controls.push(key);
    }
    if (isManualSlice(fragment)) {
      const key = materialScopedSwitchId(id);
      addGroup(key,fragment.title,category.layer);
      controls.push(key);
    }
    const item = { id, order: order++, layer: category.layer, uiGroupId: controls.at(-1), displayName: fragment.title, promptHeading: materialPromptHeading(fragment, category, library.categories), parentGroup: category.name,
      matchMode: 'link_only', activation: null, directTriggers: [], conditionalTriggers: [], links: [], triggerLinks: [], controlGroupIds: controls,
      body: resolvedBody, ...(hasBuiltinText && !bodyRef ? { hasBody: true } : {}), bodySha256: bodyHash, ...(bodyRef ? {sharedBodyRef:bodyRef} : {}),
      allowEmptyBody: true, materialFragmentId: fragment.id, categoryId: category.id, regionId: fragment.regionId,
      placeId: null, sourceObjectId: null, bodyRecordId: 'body:' + id, defaultEnabled: !isManualSlice(fragment) && fragment.defaultEnabled !== false };
    data.packages.push(item); data.defaultSettings.packages[id] = item.defaultEnabled;
    data.editableTextSlots.slots[slotKey] = { slotKey, packageId: id, calendarSegmentId: null, bodySha256: bodyHash };
    data.editableTextSlots.staticCount += 1; data.editableTextSlots.slotCount += 1;
    data.bodyRecords.push({ bodyRecordId: item.bodyRecordId, packageId: id, ownerPlaceId: null, builtinStatus: (bodyRef?.hasText || hasBuiltinText) ? 'builtin' : 'empty', editableSlotKey: slotKey, fallbackRecordIds: [], bodySha256: bodyHash });
    for (const control of controls) groupsById.get(control)?.memberPackageIds.push(id);
  }
  for (const item of data.packages) {
    if (!Object.hasOwn(MATERIAL_LAYER_LABELS, item.layer) || item.materialAnchor || isPlaceBodyPackage(item)) continue;
    const root = materialLayerGroupId(item.layer);
    const previous = item.controlGroupIds?.length ? item.controlGroupIds : item.uiGroupId ? [item.uiGroupId] : [];
    item.controlGroupIds = [...new Set([root, ...previous])];
    groupsById.get(root).memberPackageIds.push(item.id);
  }
  for (const place of Object.values(library.places)) {
    if (!place.name?.trim()) throw new Error('已挂地点缺少名称');
    if (place.climateRegionId && !library.regions[place.climateRegionId]) throw new Error('已挂地点的适用地域不存在');
    const placeId = isPlaceEntityId(place.id) ? place.id : place.legacyPlaceId || place.id;
    if (data.packages.some(p => p.placeId === placeId && !p.materialFragmentId)) continue;
    const id = 'LJ_MATERIAL_ANCHOR_' + encodeURIComponent(place.id);
    const surfaceMode = usesSurfaceNames(place) || Boolean(data.isolatedBoardRuntime);
    const normPlace = surfaceMode ? normalizeSurfacePlaceEntity(place) : place;
    const chain = chainPlaceIdentity(normPlace, data), name = surfaceMode ? normPlace.name : (chain?.name || place.name);
    const fullNames = surfaceMode ? completePlaceNames(normPlace) : chainPlaceTriggers(chain, [place.name, ...(place.fullNames || []), ...(place.aliases || [])]);
    const directNames = surfaceMode ? surfaceActivationNames(normPlace) : fullNames;
    data.packages.push({ id, order: order++, layer: 'EX', uiGroupId: null, displayName: name, matchMode: 'direct', activation: null,
      directTriggers: directNames, fullTriggers: fullNames, declaredFullNames:storedPlaceNames(normPlace), ...(surfaceMode ? { nameSurfaceVersion: 1, inputDirectForms: directNames } : {}), aliasTriggers: [], conditionalTriggers: [], blockedTerms: [], links: [], triggerLinks: [], controlGroupIds: [],
      body: '', allowEmptyBody: true, materialAnchor: true, materialEntityId: place.id, placeId, placeKind: 'content_object',
      conflictGroup: place.type === '行政区' ? 'EX_MATERIAL_ADMIN' : 'EX_NAMED_VENUE', sourceObjectId: 'material:' + place.id, defaultEnabled: true });
    data.defaultSettings.packages[id] = true;
    if (!data.places.some(p => p.placeId === placeId)) data.places.push({ ...place, name, placeId, label: name, kind: 'content_object', bodyRecordIds: [], controlGroupIds: [], adminPath: place.adminPath || [], materialAnchor: true });
  }
  for (const [key, binding] of Object.entries(library.bindings)) {
    const target = materialBindingTarget(library,binding.categoryId);
    if (isEnvironmentDirectory(library,binding.categoryId)) { delete library.bindings[key]; continue; }
    if (!target && isSharedMaterialId(binding.categoryId)) { delete library.bindings[key]; continue; }
    if ((!library.places[binding.entityId] && !binding.shared) || !target) throw new Error('词条挂接缺少地点或分类');
  }
  return data;
}


export function pausedWeatherScope(category,fragment,regionIds,settings) {
  if (!category.weatherFamily || !regionIds.includes('metro') || !['jp','kanto','metro'].includes(fragment.regionId)) return null;
  const scope=materialGroupId(oldWeatherRoot(category),'metro');
  return settings.groups?.[scope]===false ? scope : null;
}

export function materialHasDateTrigger(fragment,layer) {
  if (fragment.dateTrigger!==undefined) return fragment.dateTrigger===true;
  if (layer!=='EV' || fragment.environmentRole || fragment.calendar?.start) return false;
  const venue=fragment.eventPreview;
  if (venue?.placeNames?.length || venue?.venueScopes?.length || venue?.venueTypeIds?.length || venue?.planning) return false;
  // Older event packages stored a complete festival date in the same fields now used for optional slice windows.
  const c=fragment.conditions || {};
  return Boolean(c.startDate && c.endDate || c.months?.length && c.daysOfMonth?.length);
}

const selectionIndexes = new WeakMap();
function selectionIndex(data, library) {
  const previous = selectionIndexes.get(data);
  if (previous?.library === library && previous.sourcePackages === data.packages &&
      previous.packageCount === data.packages.length && previous.fragments === library.fragments &&
      previous.categories === library.categories) return previous;
  const byCategory = new Map(), regional = [], dated = [];
  const regionalCategories = new Set(Object.values(library.categories).filter(c=>c.layer==='TN' &&
    (tnWakeMode(c)==='auto_regional' || Object.values(c.regionWakeModes || {}).includes('auto_regional'))).map(c=>c.id));
  for (const f of Object.values(library.fragments)) {
    const category = library.categories[f.categoryId];
    const env = isEnvironmentLayer(category?.layer);
    const targetId = f.subjectId || (env && f.activationKeywords?.length ? environmentSubjectControlId(category,f) : null);
    const targets = new Set([f.categoryId]);
    if (targetId) targets.add(targetId);
    if (!env && !f.ownBody) targets.add(f.id);
    for (const id of targets) {
      if (!byCategory.has(id)) byCategory.set(id, []);
      byCategory.get(id).push(f);
    }
    if (regionalCategories.has(f.categoryId)) regional.push(f);
    if (materialHasDateTrigger(f,category?.layer) || category?.layer==='EV' && f.venueTypeIds?.length || f.eventPreview?.placeNames?.length || f.eventPreview?.venueScopes?.length) dated.push(f);
  }
  const packages = new Map(), placePackages = new Map();
  for (const item of data.packages) {
    if (item.materialFragmentId) packages.set(item.materialFragmentId, item);
    else if (!item.materialAnchor && item.placeId) {
      for (const owner of new Set([item.placeId, item.canonicalPlaceId || item.placeId])) {
        if (!placePackages.has(owner)) placePackages.set(owner, []);
        placePackages.get(owner).push(item);
      }
    }
  }
  const result = {
    library, sourcePackages: data.packages, packageCount: data.packages.length, fragments: library.fragments, categories: library.categories,
    byCategory, regional, dated, packages, placePackages, weatherRules:replacementIndex(library),
  };
  selectionIndexes.set(data, result);
  return result;
}

export function materialFragmentHasContent(fragment, pkg, data) {
  const override = data.materialTextRecords?.['P/' + pkg?.id]?.body;
  if (typeof override === 'string') return Boolean(override.trim());
  return Boolean(pkg?.hasBody || pkg?.sharedBodyRef?.hasText || fragment?.sharedBodyRef?.hasText || String(pkg?.body || fragment?.body || '').trim());
}

function spatialWindow(f,data,state) {
  const category=data.materialLibrary.categories[f.categoryId];
  if (!fitsLocalCalendar(state,f,category))
    return {matched:false,reason:'realm_mismatch'};
  return evaluateMaterialWindow({...f,subjectConditions:category.subjectConditions,subjectCalendar:category.subjectCalendar},
    state || {},{calendarSegments:data.calendarSegments,transitionMinutes:0});
}

export function fragmentConditionReview(f,category,spec,transitionMinutes=0){
  const env=isEnvironmentLayer(category.layer);
  if(env && (f.environmentRole==='base' || category.layer==='EV' && f.environmentRole!=='slice'))return null;
  const common=env?f.subjectConditions:category.subjectConditions;
  if(!common || !f.conditions)return null;
  return materialConditionReview(common,f.conditions,spec,category.layer==='TN'?transitionMinutes:0);
}

export function fragmentConditionConflict(f,category,spec,transitionMinutes){
  return fragmentConditionReview(f,category,spec,transitionMinutes)?.reason || '';
}

function spatialMismatch(f,data,state,regionIds,trigger,entityId) {
  if (f.pendingCondition) return 'pending_condition';
  if (!f.ownBody && f.activationKeywords?.length && !trigger?.(f,entityId)) return 'keyword_mismatch';
  if (f.regionId !== MATERIAL_ANY_REGION_ID && !regionIds.includes(f.regionId)) return 'region_mismatch';
  if (f.calendar && !materialCalendarPhase(f.calendar,calendarWindowState(f.conditions,state),data.calendarSegments,f.title)) return 'calendar_mismatch';
  const window=spatialWindow(f,data,state);
  return window.matched?null:window.reason || 'time_or_weather_mismatch';
}

// LJ-R67-SPATIAL-TRIAL: use the same scene when deciding whether a child can supply its own text.
export function spatialBodyApplies(f,data,state,regionIds,trigger,entityId) {
  return !spatialMismatch(f,data,state,regionIds,trigger,entityId);
}

export function assignedPlaceTypeCategory(entity, library) {
  const path = [...(entity?.typePathIds || [])].reverse();
  return [entity?.typeId,entity?.materialTypeId,entity?.classificationId,...path].find(id => {
    const row = library?.categories?.[id];
    return id && (!library?.categories || row && ['IN','EX'].includes(row.layer) && row.nodeRole !== 'material_tag');
  }) || null;
}

export function effectivePlaceType(entity, data, hasCategoryContent, groups, bindings) {
  const library = data?.materialLibrary;
  if (!entity || !library) return null;
  const index = hasCategoryContent ? null : selectionIndex(data, library);
  const hasContent = hasCategoryContent || ((id, ownOnly) => index.byCategory.get(id)?.some(f =>
    (!ownOnly || f.ownBody) && materialFragmentHasContent(f, index.packages.get(f.id), data)));
  const path = [...(entity.typePathIds || [])].reverse();
  const id = assignedPlaceTypeCategory(entity, library);
  if (!id) return null;
  const ancestors = library.categories?.[id] ? categoryPath(library,id).slice(0,-1).reverse().map(c=>c.id) : path.filter(p=>p!==id);
  if (groups && [id,...ancestors].some(categoryId=>groups[materialGroupId(categoryId)] === false)) return null;
  if (bindings?.get(id)?.some(link => link.enabled === false) || hasContent(id, false)) return {id, ownOnly:false};
  for (const parent of ancestors) if (hasContent(parent, true)) return {id:parent, ownOnly:true};
  return null;
}

export function resolveAutoPlaceTypeCategory(entity, data, hasCategoryContent) {
  return effectivePlaceType(entity, data, hasCategoryContent)?.id || null;
}
export function autoTypeReplaced(autoId, links, library) {
  return links.some(link => !link.additive && !link.autoTypeOverride && link.categoryId !== autoId &&
    link.enabled !== false && library.categories?.[link.categoryId]?.nodeRole === 'place_type');
}

// Join the current binding table once. Its order determines both category priority and diagnostic binding IDs.
function bindingsForContexts(diagnostics, table, settings, data) {
  const byId = new Map(), byContext = new Map(), automaticOff = new Map();
  for (const context of diagnostics.contexts) {
    // LJ-R67-FOCUS: a location hint supplies region context, never a parent's manual links.
    if (context.climateOnly || context.attachedOnly) continue;
    if (settings.hiddenPlaceIds?.length && isHiddenPlace(context.entityId,settings.hiddenPlaceIds,data)) continue;
    const groups = new Map();
    byContext.set(context, groups);
    automaticOff.set(groups,new Set());
    for (const id of new Set(context.sourceIds)) {
      if (!byId.has(id)) byId.set(id, []);
      byId.get(id).push({groups,entityId:context.entityId});
    }
  }
  if (byId.size) for (const binding of Object.values(table)) {
    for (const {groups,entityId} of byId.get(binding.entityId) || []) {
      if (!binding.autoTypeOverride && isEnvironmentDirectory(data.materialLibrary,binding.categoryId)) continue;
      // A paused source and a suppressed passage differ when a second source also qualifies.
      if (binding.enabled===false) diagnostics.pausedBindings.push({entityId,targetId:binding.categoryId,
        bindingId:binding.id,source:binding.autoTypeOverride?'automatic':'manual'});
      if (binding.autoTypeOverride) {
        if (binding.enabled===false) automaticOff.get(groups).add(binding.categoryId);
        continue;
      }
      if (!groups.has(binding.categoryId)) groups.set(binding.categoryId, []);
      groups.get(binding.categoryId).push(binding);
    }
  }
  return {byContext,automaticOff};
}

// LJ-R62-TN-REASON: retain only the matched rule, so later edits cannot change a recorded diagnosis.
function selectedTnRule(library,fragment,context,phase) {
  const {regionId,conditions,calendar,subjectConditions,subjectCalendar}=fragment;
  const regionName=library.regions?.[regionId]?.name;
  const currentRegion=context.regionMembers?.[regionId] || (context.climateRegionId!==regionId ? library.regions?.[context.climateRegionId]?.name : undefined);
  const fields=['months','monthParts','daysOfMonth','weekdays','periodIds','seasons','startDate','endDate','startTime','endTime','weatherTypes','daylightProfile'];
  const limits=rule=>Object.fromEntries(fields.filter(key=>rule?.[key]?.length).map(key=>[key,rule[key]]));
  const common=limits(subjectConditions);
  return clone({regionName,currentRegion,conditions:limits(conditions),
    ...(Object.keys(common).length && {subjectConditions:common}),
    ...((subjectCalendar?.dayPart || subjectCalendar?.timeWindows?.length) &&
      {subjectCalendar:{dayPart:subjectCalendar.dayPart,timeWindows:subjectCalendar.timeWindows}}),
    ...(calendar && {calendar:{...phase?.matchedSpan,dayPart:calendar.dayPart,timeWindows:calendar.timeWindows}})});
}

export function selectedEventText(body,selected) {
  if(!selected?.length)return '';
  const paragraphs=body.split(/\r?\n\s*\r?\n/).map(p=>p.trim()).filter(Boolean);
  return selected.map(n=>paragraphs[n]).filter(Boolean).join('\n\n');
}

export function selectMaterialFragments({ data, settings, activeRealm, environmentFocus, environmentPath=[], eventVenueIds, eventStoryState, explicitText, explicitPlaceIds, spatialMessages, recognizedPackages = [], placeContexts = [], timeNodeFocusIds, keywordMatches = [], storyState = {}, resolveBody, blockReason, bodyPlan, phaseBodyIds, replacedEventIds }) {
  const library = data.materialLibrary;
  // LJ-MATERIAL-STATUS-20261103: permission and applicability are recorded independently of selection.
  const diagnostics = { contexts: [], keywordMatches, pausedBindings: [], evaluated: [], selected: [], skipped: [], legacyClimateSkipped: [] };
  if (!library || !settings.masterEnabled) return { packages: [], diagnostics, legacyAllowed: () => true };
  const adultAllowed = createAdultMaterialAccess(data,settings,{storyState,explicitText,explicitPlaceIds});
  const index = selectionIndex(data, library), contextMap = new Map();
  // LJ-R21-COLD-PLACE-PROSE: an unloaded authored body still takes precedence over its category.
  function hasPlaceBody(item) {
    if (!item.id || item.materialAnchor || item.materialFragmentId || item.placeExclusive || settings.packages?.[item.id] === false) return false;
    const effective = resolveBody?.(item);
    return Boolean(effective?.body?.trim() || (!effective?.custom &&
      (item.authorBodyRef?.hasText || (item.body == null && item.hasBody))));
  }
  const environmentPlaces=new Map();
  const areaData=data.environmentBook ? requestRegionData(data,[...placeContexts.map(row=>row.entity),...environmentPath]) : data;
  const contexts = [...placeContexts, ...recognizedPackages.filter(p => ['EX', 'IN'].includes(p.layer) && p.placeId).map(p => ({ package: p }))];
  for (const source of contexts) {
    const p = source.package || {};
    const explicit = library.places[p.materialEntityId || p.placeId] || (p.placeId && !isPlaceEntityId(p.placeId) && Object.values(library.places).find(e => e.legacyPlaceId === p.placeId));
    const canonical = canonicalPlaceContext(source.entity?.id || p.placeId, data);
    const entity = canonical || source.entity || explicit || data.places.find(e => e.placeId === p.placeId);
    if (!entity || isPausedBoardRegion(entity,settings)) continue;
    const entityId = canonical?.id || source.entity?.id || explicit?.id || p.placeId;
    if(!source.attachedOnly && data.environmentBook)environmentPlaces.set(entityId,entity);
    const sourceIds = canonical ? placeIdentityIds(canonical, data) : [entityId];
    const members={};
    const regionIds = regionIdsForPlace(data,entity,library,members);
    const regionMembers=Object.fromEntries(Object.entries(members).map(([id,key])=>[id,regionMember(data,key).name]));
    const climateRegionId = regionIds.at(-1) || null;
    const hasAuthoredBody = !sourceIds.some(id => settings.placeSwitches?.[id] === false) &&
      Boolean(source.hasAuthoredBody || hasPlaceBody(p) || index.placePackages.get(entityId)?.some(hasPlaceBody));
    const materialTypeId = assignedPlaceTypeCategory(entity,library);
    const typePathIds = Array.isArray(entity.typePathIds) ? entity.typePathIds : [];
    if (!contextMap.has(entityId)) contextMap.set(entityId, { entityId, name: entity.name || entity.label || p.displayName, climateRegionId, regionIds, regionMembers, sourceIds, canonical: Boolean(canonical), attachedOnly: Boolean(source.attachedOnly), climateOnly: Boolean(source.climateOnly), hasAuthoredBody, materialTypeId, typePathIds });
    else {
      if (!source.attachedOnly) contextMap.get(entityId).attachedOnly = false;
      if (!source.climateOnly) contextMap.get(entityId).climateOnly = false;
      if (hasAuthoredBody) contextMap.get(entityId).hasAuthoredBody = true;
    }
  }
  const focusId=environmentFocus?.id || environmentFocus;
  const focus=environmentPlaces.get(focusId) || environmentPlaces.values().next().value;
  const environment=environmentDecision(areaData,focus);
  // 多地点只用本次焦点的环境，不从其他命中地补回已被拦截的原稿。手挂仍按原地点判断。
  const useFocus=environment?.adjusted || environmentPlaces.size>1 &&
    [...environmentPlaces.values()].some(p=>p!==focus && environmentDecision(areaData,p)?.adjusted);
  if(environment?.adjusted)diagnostics.environmentPlace={entityId:focus.id,name:focus.name || focus.label};
  diagnostics.contexts = [...contextMap.values()];
  for (const context of diagnostics.contexts) {
    if (timeNodeFocusIds && !context.attachedOnly && !timeNodeFocusIds.has(context.entityId)) context.climateOnly=true;
    if (settings.hiddenPlaceIds?.length && isHiddenPlace(context.entityId,settings.hiddenPlaceIds,data)) context.hidden=true;
    if (placeContexts.some(c=>c.entity?.id===context.entityId && c.entity.isAdministrative)) context.administrative=true;
  }
  const hasStorySignal = Boolean(storyState?.date || storyState?.weekday || storyState?.clockEndpoint || storyState?.weather);
  const keywordsByCategory = new Map(keywordMatches.map(match => [match.categoryId, match]));
  if (keywordMatches.length && !library.isolatedBoard) {
    const regions=new Set(diagnostics.contexts.flatMap(c=>weatherRegionIds(library,c.regionIds)));
    diagnostics.keywordMatches=keywordMatches.filter(match=>{
      const c=library.categories[match.categoryId];
      if (!c?.weatherFamily || c.weatherFamily===c.id) return true;
      return index.byCategory.get(c.id)?.some(f=>regions.has(f.regionId));
    });
  }
  function subjectKeyword(category,fragment) {
    if (!isEnvironmentLayer(category.layer) || !fragment.activationKeywords) return keywordsByCategory.get(fragment.subjectId) || keywordsByCategory.get(category.id);
    const hit = keywordsByCategory.get(fragment.subjectId || environmentSubjectControlId(category,fragment));
    if (!hit) return null;
    if (!hit.natureKeywords) return fragment.activationKeywords.includes(hit.trigger) ? hit : null;
    const words=hit.natureKeywords.filter(word=>fragment.activationKeywords.includes(word));
    return words.length ? {...hit,trigger:words[0],natureKeywords:words} : null;
  }
  // LJ-R62-DIRECT: the player's own trigger selects a subject, never every conditional version of it.
  const directHits=new Map(), subjectSizes=new Map();
  let explicitScanner;
  function directHit(hit) {
    if (!hit || hit.natureKeywords || hit.source?.source!=='current_user' || !explicitText) return false;
    if (!directHits.has(hit)) {
      explicitScanner ||= createSmartTextScanner([explicitText]);
      directHits.set(hit,explicitScanner.hasMatch(hit.trigger));
    }
    return directHits.get(hit);
  }
  function standalone(category,fragment) {
    if (fragment.ownBody || fragment.standingBody || fragment.environmentRole==='base') return true;
    if (fragment.environmentRole==='slice') return false;
    const key=f=>isEnvironmentLayer(category.layer) ? environmentSubjectControlId(category,f) : category.id;
    const id=key(fragment);
    if (!subjectSizes.has(id)) {
      const parts=(index.byCategory.get(category.id) || []).filter(f=>key(f)===id && !f.eventPreview?.leadOnly &&
        !isManualSlice(f) && materialFragmentHasContent(f,index.packages.get(f.id),data));
      subjectSizes.set(id,parts.length);
    }
    return subjectSizes.get(id)===1;
  }
  // LJ-R62-GROUND-SCENE: scan the same stay as a place-exclusive entry, never the global activation index.
  const sceneScanners = new Map();
  function scannersForScene(layer,entityId) {
    const key = layer + ':' + (entityId || '');
    if (!sceneScanners.has(key)) {
      const messages = spatialMessages?.(entityId,layer) || [explicitText];
      const texts = messages.map(message=>typeof message === 'string' ? message : message?.text).filter(Boolean);
      sceneScanners.set(key, texts.map(text=>createSmartTextScanner([text])));
    }
    return sceneScanners.get(key);
  }
  function sceneTrigger(fragment,entityId) {
    const scanners=scannersForScene(library.categories[fragment.categoryId].layer,entityId);
    return fragment.activationKeywords.find(word=>scanners.some(scanner=>scanner.hasMatch(word)));
  }

  // LJ-SCENE-MENTIONS · 同次停留内逐条看词的位置。长词只保护它自身覆盖的那一次。
  function resolveSceneMentions(winners,entityId) {
    const scenes=[];
    for (const hit of winners) {
      if (hit.fragment.sceneSourceId && hit.evidence.sceneTrigger && !hit.evidence.blocker &&
          materialFragmentHasContent(hit.fragment,hit.item,data)) scenes.push(hit);
    }
    if (scenes.length<2) return;
    const independent=new Map();
    for (const layer of new Set(scenes.map(hit=>hit.evidence.layer))) {
      const local=scenes.filter(hit=>hit.evidence.layer===layer);
      if (local.length<2) continue;
      for (const scanner of scannersForScene(layer,entityId)) {
        const spans=[];
        for (const {fragment,evidence} of local) for (const word of fragment.activationKeywords) {
          if (scanner.hasMatch(word)) scanner.visitMatches(word,(_,start,end)=>spans.push({start,end,word,evidence}));
        }
        spans.sort((a,b)=>a.start-b.start || b.end-a.end);
        let outer;
        for (const span of spans) {
          if (outer && span.end<=outer.end && (span.start>outer.start || span.end<outer.end)) {
            if (span.evidence!==outer.evidence && !span.evidence.sceneCoveredBy) {
              span.evidence.sceneTrigger=span.word;
              span.evidence.sceneCoveredBy=outer.word;
            }
          } else {
            outer=span;
            if (!independent.has(span.evidence)) independent.set(span.evidence,span.word);
          }
        }
      }
    }
    for (const [evidence,word] of independent) {
      delete evidence.sceneCoveredBy;
      evidence.sceneTrigger=word;
    }
  }
  const directContexts = diagnostics.contexts.filter(context => !context.attachedOnly && !context.climateOnly);
  const fallbackRegionContexts = diagnostics.contexts.filter(context => !context.attachedOnly);
  const fallbackContexts = fallbackRegionContexts.length ? fallbackRegionContexts : [{entityId:null,climateRegionId:null}];
  const keywordContexts = keywordMatches.length ? fallbackContexts.map(context=>({...context,keywordOnly:true})) : [];
  const packagesByFragment = index.packages, resolvedBodies = new Map();
  function bodyFor(fragment,item) {
    if (!resolvedBodies.has(fragment.id)) resolvedBodies.set(fragment.id,resolveBody(item));
    return resolvedBodies.get(fragment.id);
  }
  eventVenueIds ??= matchSceneEventVenues(index.venues ??= createEventVenueIndex(library),data,[],{},contexts);
  const venueHere=venueAtEntity(eventVenueIds,directContexts.map(row=>row.entityId));
  const dateContexts = (storyState?.date || storyState?.weekday || eventVenueIds.size ||
    directContexts.length && index.dated.some(f=>f.venueTypeIds?.length)) && index.dated.length
    ? (fallbackRegionContexts.length ? fallbackRegionContexts : [{entityId:null,climateRegionId:null}]).map(c => ({...c,dateOnly:true})) : [];
  const {byContext:attachedBindings,automaticOff} = bindingsForContexts(diagnostics, library.bindings, settings, data);
  const emptyRows = [], paths = new Map();
  function regionIdsFor(id) {
    if (!id || !library.regions[id]) return emptyRows;
    if (!paths.has(id)) paths.set(id, regionPath(library, id).map(row => row.id));
    return paths.get(id);
  }
  const picked = new Map(), eligibleEvents = new Map();
  const leadRanks = new Map(), bestLead = new Map();
  function rankLead(fragment,evidence,phase,paragraphs) {
    if (!evidence.directKeyword && phase?.stage!=='before') return;
    const subject=environmentSubjectControlId(library.categories[fragment.categoryId],fragment);
    const rank=evidence.directKeyword ? 4 : eventLeadPriority(fragment,paragraphs);
    if ((leadRanks.get(fragment.id)?.rank ?? -1)>=rank) return;
    leadRanks.set(fragment.id,{subject,rank});
    bestLead.set(subject,Math.max(rank,bestLead.get(subject) ?? -1));
  }
  // LJ-R24-EMPTY-SLOT: operational category placeholders are not authored articles.
  const categoryText = new Map(), reportedBlank = new Set();
  function hasCategoryText(id) {
    if (!categoryText.has(id)) categoryText.set(id, (index.byCategory.get(id) || []).some(f =>
      materialFragmentHasContent(f, packagesByFragment.get(f.id), data)));
    return categoryText.get(id);
  }
  const tnFamily=f=>weatherFamily(library.categories[f.categoryId],f) ||
    (library.regions[f.regionId]?.scopeKind || f.subjectId
      ? environmentSubjectControlId(library.categories[f.categoryId],f) : f.categoryId);
  const climatePolicies=new Map();
  function policyFor(ids) {
    const key=JSON.stringify(ids);
    if (!climatePolicies.has(key)) climatePolicies.set(key,weatherPolicy(library,ids,index.weatherRules,(f,c)=>{
      const item=packagesByFragment.get(f.id);
      return item && !item.controlGroupIds?.some(id=>settings.groups?.[id]===false) &&
        settings.packages?.[item.id]!==false && !blockReason(item) && adultAllowed(f,c) &&
        (!activeRealm || realmMaterialVisible(activeRealm,f,c)) && materialFragmentHasContent(f,item,data);
    }));
    return climatePolicies.get(key);
  }
  const batches = [], closestTn = new Map(), pausedBranches = new Map(), pausedHands = [];
  function pausedBranch(category,regionId,fragment) {
    if (!settings.groups || category.layer!=='TN') return null;
    if (!pausedBranches.has(regionId)) pausedBranches.set(regionId,new Map());
    const local=pausedBranches.get(regionId);
    const parent=subjectScopeParent(fragment);
    if (!local.has(parent)) local.set(parent,materialCategoryControls(library,category,regionId,materialFragmentPath(library,fragment)).find(id=>settings.groups[id]===false));
    return local.get(parent);
  }
  // LJ-R63-GATES: only a slice clock can overlap. All other subject and location limits remain strict.
  const inheritedTransition=new Map();
  function conditionsFor(f,state) {
    const c=library.categories[f.categoryId];
    const owner=subjectScopeParent(f);
    if (c.layer==='TN' && !inheritedTransition.has(owner)) {
      let row=library.categories[owner];
      while (row && row.transitionMinutes==null) row=library.categories[row.parentId];
      inheritedTransition.set(owner,row?.transitionMinutes ?? 0);
    }
    if (!isEnvironmentLayer(c.layer)) return spatialWindow(f,data,state);
    return evaluateMaterialWindow(f,state || {},{calendarSegments:data.calendarSegments,
      transitionMinutes:c.layer==='TN' && f.environmentRole!=='base' ? f.transitionMinutes ?? inheritedTransition.get(owner) : 0});
  }
  // LJ-R75-SPATIAL-PROOF: keep failed spatial checks separate from the selected text and switch counts.
  function spatialMiss(f,reason,automatic) {
    const category=library.categories[f.categoryId];
    const owner=category.subjectConditions;
    const common=(owner || category.subjectCalendar) && evaluateMaterialWindow({
      subjectConditions:owner,subjectCalendar:category.subjectCalendar,title:f.title
    },storyState,{calendarSegments:data.calendarSegments});
    const subject=Boolean(common && !common.matched);
    const conflict=fragmentConditionConflict(f,category,storyState?.calendarSpec);
    const rule=subject?owner:f.conditions;
    const conditions=rule && Object.fromEntries(Object.entries(rule).map(([k,v])=>[k,Array.isArray(v)?[...v]:v]));
    return {subject,conditions,automatic,...(conflict && {conflict}),conditionReason:common?.reason || reason};
  }
  const regionalContexts=!fallbackRegionContexts.length && hasStorySignal ?
    [...diagnostics.contexts,{entityId:null,climateRegionId:null,climateOnly:true,globalOnly:true}] : diagnostics.contexts;
  for (const context of [...regionalContexts, ...keywordContexts, ...dateContexts]) {
    if (!closestTn.has(context.entityId)) closestTn.set(context.entityId,new Map());
    const closest = closestTn.get(context.entityId);
    if (context.climateOnly && !context.keywordOnly && !context.dateOnly && !hasStorySignal) continue;
    const regionIds = context.regionIds ?? regionIdsFor(context.climateRegionId);
    const focusRegions = activeRealm?.isolationRegionIds?.length ? regionIds.concat(activeRealm.isolationRegionIds) : regionIds;
    const applicable=policyFor(focusRegions);
    let bindings = attachedBindings.get(context);
    const autoOff = automaticOff.get(bindings);
    const locallyPaused = id => bindings?.get(id)?.some(link => link.enabled===false);
    const hasApplicableBody = (id, ownOnly) => index.byCategory.get(id)?.some(f => {
        if (locallyPaused(f.id) || locallyPaused(f.categoryId)) return false;
        const pkg = index.packages.get(f.id);
        if (isManualSlice(f) && !bindings?.get(f.id)?.some(b=>b.enabled!==false)) return false;
        if (ownOnly && !f.ownBody || !materialFragmentHasContent(f,pkg,data) || blockReason(pkg)) return false;
        return spatialBodyApplies(f,data,storyState,regionIds,sceneTrigger,context.entityId);
      });
    // LJ-R67-HIDDEN-FOCUS: only visible direct points have a binding table, even when empty.
    const matchedType = bindings && !context.keywordOnly && !context.dateOnly && !context.hasAuthoredBody
      ? effectivePlaceType(context, data, hasApplicableBody, settings.groups, bindings) : null;
    const matchedCatId = matchedType?.id;
    const inspectType=!bodyPlan && bindings && !context.hasAuthoredBody && context.materialTypeId &&
      !autoTypeReplaced(context.materialTypeId,Array.from(bindings.values()).flat(),library);
    if (inspectType && matchedCatId!==context.materialTypeId && !bindings.has(context.materialTypeId)) {
      // No active child survived the automatic category choice. Preserve the reason even if a parent supplies text.
      const category=library.categories[context.materialTypeId];
      for(const f of index.byCategory.get(context.materialTypeId) || []) {
        if(bindings.has(f.id) || isManualSlice(f) || !adultAllowed(f,category))continue;
        const item=packagesByFragment.get(f.id);
        if(!item)continue;
        const reason=spatialMismatch(f,data,storyState,regionIds,sceneTrigger,context.entityId) ||
          (!materialFragmentHasContent(f,item,data)?'empty_body':null);
        if (!reason || reason==='empty_body' && f.ownBody && hasCategoryText(f.categoryId))continue;
        (diagnostics.spatialMisses ||= []).push({packageId:item.id,entityId:context.entityId,reason,
          spatial:spatialMiss(f,reason,true)});
      }
    }
    // LJ-R68-SWITCH-PROOF: check only metadata for an automatic type suppressed before the ordinary match.
    if (inspectType && (!matchedCatId || autoOff?.has(context.materialTypeId) || autoOff?.has(matchedCatId))) {
      const matches = (f,ownOnly) => (!ownOnly || f.ownBody) && !isManualSlice(f) &&
        materialFragmentHasContent(f,index.packages.get(f.id),data) &&
        spatialBodyApplies(f,data,storyState,regionIds,sceneTrigger,context.entityId);
      const type = matchedType || effectivePlaceType(context,data,(id,only)=>index.byCategory.get(id)?.some(f=>matches(f,only)));
      if (type && !bindings.has(type.id)) {
        const group = categoryPath(library,context.materialTypeId).map(row=>materialGroupId(row.id)).find(id=>settings.groups?.[id]===false);
        const off = autoOff?.has(context.materialTypeId) || autoOff?.has(type.id);
        for (const f of index.byCategory.get(type.id) || []) {
          if (bindings.has(f.id) || !matches(f,type.ownOnly) || !adultAllowed(f,library.categories[type.id])) continue;
          const item = packagesByFragment.get(f.id);
          const blocker = group ? 'control_group_off:'+group : blockReason(item) || (off ? 'binding_off' : null);
          if (blocker) diagnostics.evaluated.push({id:f.id,packageId:item.id,entityId:context.entityId,regionId:f.regionId,
            title:f.title,base:Boolean(f.ownBody || f.standingBody),bindingTarget:context.materialTypeId,
            bindingName:library.categories[context.materialTypeId]?.name,
            layer:library.categories[type.id].layer,controlGroupIds:item.controlGroupIds || [],attached:true,typeReference:true,
            conditionsMatched:true,allowed:false,blocker,reason:blocker});
        }
      }
    }
    if (matchedCatId && !autoOff?.has(context.materialTypeId) && !autoOff?.has(matchedCatId)) {
      if (!bindings?.has(matchedCatId) && !autoTypeReplaced(context.materialTypeId, Array.from(bindings?.values() || []).flat(), library)) {
        const binding = {id: `auto:${context.entityId}:${matchedCatId}`, entityId: context.entityId, categoryId: matchedCatId, enabled: true, autoVenueFallback: true, ownOnly: matchedType.ownOnly};
        bindings = new Map([...(bindings || []), [matchedCatId, [binding]]]);
      }
    }
    for (const [id,links] of attachedBindings.get(context) || []) {
      const category = library.categories?.[id];
      if (!category?.parentId || !['IN','EX'].includes(category.layer) || category.nodeRole === 'material_tag' || links.some(link => link.enabled === false)) continue;
      const inherited = effectivePlaceType({typeId:id},data,hasApplicableBody,settings.groups);
      if (!inherited?.ownOnly || bindings.has(inherited.id)) continue;
      bindings = new Map(bindings).set(inherited.id,links.map(link => ({...link,categoryId:inherited.id,ownOnly:true})));
    }
    const candidates = [];
    let fragments = index.dated;
    if (!context.dateOnly) {
      const regional = !context.keywordOnly && !context.attachedOnly ? index.regional : emptyRows;
      if (context.keywordOnly || bindings?.size) {
        const ids = context.keywordOnly ? keywordsByCategory.keys() : bindings.keys();
        const bound = Array.from(ids).flatMap(id => index.byCategory.get(id) || emptyRows);
        fragments = new Set([...bound,...regional]);
      } else fragments = regional;
    }
    for (const fragment of fragments) {
      const category = library.categories[fragment.categoryId];
      if (context.globalOnly && fragment.regionId!==MATERIAL_ANY_REGION_ID) continue;
      if (context.dateOnly && category.layer==='TN' && hasStorySignal) continue;
      if (!adultAllowed(fragment,category)) continue;
      const local=category.layer==='TN' && !context.attachedOnly;
      const outside=local && useFocus && context.entityId!==focus.id;
      const decision=local && !outside && environment ? environment.decide(fragment,category) : 0;
      const chosen=decision>0;
      if (chosen ? !fitsLocalCalendar(activeRealm || storyState,fragment,category) :
        activeRealm && ['TN','EV'].includes(category.layer) && !realmMaterialVisible(activeRealm,fragment,category)) continue;
      // LJ-R63-PLACE: a hand-picked slice is a local attachment, never a request for its whole category.
      const spatial = !isEnvironmentLayer(category.layer);
      const subjectLinks = bindings?.get(spatial ? fragment.id : environmentBindingId(fragment));
      const categoryLinks = spatial && bindings?.get(fragment.categoryId);
      const hand = !spatial && bindings?.size && environmentBindingState(bindings,fragment,library);
      const links = hand?.paused ? emptyRows : (subjectLinks || categoryLinks || emptyRows).filter(b => !b.ownOnly || fragment.ownBody || fragment.standingBody);
      const attached = links.length > 0;
      if (spatial && !fragment.ownBody && !fragment.standingBody && !attached) continue;
      const suppressed=outside || decision<0 || (local && !chosen &&
        (data.environmentBook?.created[category.id] || !applicable(fragment,category)));
      if(suppressed && !attached)continue;
      const gated = !spatial && (fragment.keywordGate ?? category.keywordGate);
      const wakesByRegion = category.layer==='TN' && tnWakeMode(category,fragment.regionId,chosen?[fragment.regionId]:regionalWakePath(library,fragment.regionId,focusRegions))==='auto_regional';
      const needsMention = gated && category.layer==='TN' && !wakesByRegion;
      if (needsMention && !context.keywordOnly) continue;
      let keywordMatch = context.keywordOnly && subjectKeyword(category,fragment);
      if (gated && category.layer==='TN' && keywordMatch) {
        const trigger=(keywordMatch.natureKeywords || [keywordMatch.trigger]).find(word=>tnWordTargetsSlice(category,fragment,word));
        if (!trigger) continue;
        keywordMatch={...keywordMatch,trigger};
      }
      if (needsMention && !keywordMatch) continue;
      const keyword = Boolean(keywordMatch);
      const direct = !gated && !fragment.eventPreview?.leadOnly && directHit(keywordMatch);
      const regionUnspecified = !gated && keyword && !keywordMatch.natureKeywords &&
        !fragment.eventPreview?.localScope && !regionIds.length && fragment.regionId !== MATERIAL_ANY_REGION_ID;
      const regionMatchNote = regionUnspecified ? '未指定地域·按活动词匹配' : null;
      const atVenue=venueHere(fragment,context.entityId);
      const typeAllowed=matchesVenueType(fragment,context,library);
      const typeEvent=category.layer==='EV' && fragment.venueTypeIds?.length && typeAllowed;
      const localEvent = context.dateOnly && atVenue;
      const regionMatches = chosen || (direct && !fragment.eventPreview?.localScope) || (localEvent && !library.regions[fragment.regionId]?.scopeKind && !regionIds.length && !fragment.venueTypeIds?.length) ||
        fragment.regionId === MATERIAL_ANY_REGION_ID || regionIds.includes(fragment.regionId) ||
        context.entityId && activeRealm?.isolationRegionIds?.includes(fragment.regionId) || regionUnspecified;
      const scopedEvent=!spatial && requiresEventVenue(fragment,category.layer);
      const byDate=context.dateOnly && !scopedEvent && materialHasDateTrigger(fragment,category.layer);
      const calendar = Boolean(context.dateOnly && (category.layer!=='TN' || wakesByRegion) && (byDate || localEvent || typeEvent) ||
        wakesByRegion && hasStorySignal && !context.keywordOnly && !context.attachedOnly && fragment.dateTrigger);
      const regional = !suppressed && wakesByRegion && !context.dateOnly && !context.keywordOnly && !context.attachedOnly;
      const pausedHand = hand?.paused && !regional && !keyword && !calendar;
      if (!attached && !regional && !keyword && !calendar && !pausedHand) continue;
      const state = fragment.officialJapanEvent ? eventStoryState || storyState : storyState;
      if ((context.dateOnly || attached || pausedHand || gated && keyword) && fragment.eventPreview?.requiresYear && !state?.date?.year) continue;
      const item = packagesByFragment.get(fragment.id);
      const priorScope=local && !chosen && !attached && pausedWeatherScope(category,fragment,regionIds,settings);
      const closedBranch = item.controlGroupIds?.find(id=>settings.groups?.[id]===false) ||
        priorScope || pausedBranch(category,library.isolatedBoard && !library.regions[context.climateRegionId]?.scopeKind ? context.climateRegionId : fragment.regionId,fragment);
      const packageBlock = closedBranch ? 'control_group_off:'+closedBranch : blockReason(item);
      const scoped = isManualSlice(fragment);
      const localSlice = scoped && subjectLinks?.some(b=>b.enabled !== false);
      const pausedSlice = scoped && !localSlice && subjectLinks?.some(b=>b.enabled===false);
      if (scoped && !localSlice && !pausedSlice) continue;
      const locationOff = spatial && subjectLinks && categoryLinks?.some(b=>b.enabled===false);
      const bindingOff = attached && (locationOff || (context.canonical || fragment.categoryId === matchedCatId
        ? links.some(b => b.enabled === false) : !links.some(b => b.enabled !== false)));
      const blocker = ((localSlice || pausedSlice) && packageBlock === 'package_off' ? null : packageBlock) ||
        (bindingOff || pausedHand || pausedSlice ? 'binding_off' : null);
      const needsScene = !fragment.ownBody && !isEnvironmentLayer(category.layer) && fragment.activationKeywords?.length;
      const probeOnly = closedBranch || pausedHand || pausedSlice;
      if (probeOnly && bodyPlan) continue;
      const trigger = needsScene && (!blocker || !bodyPlan) && attached && sceneTrigger(fragment,context.entityId);
      const own = fragment.ownBody && !probeOnly && bodyFor(fragment,item);
      const emptyOwn = own && !own.body?.trim() && !(bodyPlan && item.sharedBodyRef?.hasText && !own.custom);
      if (emptyOwn && ((!attached && !keyword) || !regionMatches)) continue;
      if (emptyOwn && hasCategoryText(category.id)) continue;
      const independent=!chosen && direct && standalone(category,fragment);
      const event = !direct && category.layer==='EV' && eventOccurrence(fragment,state || {},data.calendarSegments,{venue:atVenue || attached || pausedHand,keyword:Boolean(subjectKeyword(category,fragment))});
      if(event?.reason==='floating_session')continue;
      const timeRule=fragment.calendar;
      const phase = independent ? null : event ? event.phase : timeRule && materialCalendarPhase(timeRule,calendarWindowState(fragment.conditions,state),data.calendarSegments,fragment.title);
      if (localEvent && !byDate && phase?.stage === 'after') continue;
      let window;
      if (independent) window={matched:true};
      else if (event) {
        const common=evaluateMaterialWindow({subjectConditions:fragment.subjectConditions,subjectCalendar:fragment.subjectCalendar},
          state || {},{calendarSegments:data.calendarSegments});
        window=common.matched ? event.window || {matched:false,reason:event.reason} : common;
      } else window=conditionsFor(fragment,state);
      const sceneMismatch = needsScene && !blocker && !trigger;
      const mismatch = sceneMismatch ? 'keyword_mismatch' : fragment.pendingCondition ? 'pending_condition' :
        !regionMatches ? 'region_mismatch' : !independent && !typeAllowed ? 'venue_type_mismatch' :
        scopedEvent && !independent && !atVenue ? 'venue_mismatch' : null;
      const outsideCalendar=!independent && timeRule && !phase;
      const reason = mismatch || (outsideCalendar || !window.matched ? 'time_or_weather_mismatch' : null);
      const conditionReason = mismatch || (outsideCalendar ? 'calendar_mismatch' : !window.matched ? window.reason : null);
      const evidence = { id: fragment.id, packageId: item.id, entityId: context.entityId, regionId: fragment.regionId,
        layer: category.layer, controlGroupIds: item.controlGroupIds || [], ...(conditionReason ? {conditionReason} : {}),
        ...(conditionReason==='daylight_mismatch' && {daylightMismatch:window.daylightMismatch}),
        attached, regional, keyword, calendar, matchMode: window.matchMode, overnightFromPreviousDay: window.overnightFromPreviousDay, ...(keyword ? { trigger: keywordMatch.trigger, source: keywordMatch.source } : {}),
        ...(direct && {directKeyword:true}), ...(trigger ? {sceneTrigger:trigger} : {}),
        ...(regionMatchNote ? { regionMatchNote } : {}), universal: isUniversalMaterial(fragment),
        allowed: !blocker, blocker, conditionsMatched: !reason && !(needsScene && !trigger), reason: reason || blocker };
      if (needsScene && blocker && !trigger) evidence.conditionReason = 'keyword_mismatch';
      if (spatial && !bodyPlan && attached && !evidence.conditionsMatched)
        evidence.spatial=spatialMiss(fragment,evidence.conditionReason,links.some(b=>b.autoVenueFallback));
      if (!spatial && !bodyPlan && !independent && reason==='time_or_weather_mismatch' && fragment.subjectConditions) {
        const transition=fragment.transitionMinutes ?? inheritedTransition.get(subjectScopeParent(fragment));
        const conflict=fragmentConditionConflict(fragment,category,state?.calendarSpec,transition);
        if(conflict)evidence.conditionConflict=conflict;
      }
      if (evidence.conditionsMatched) {
        evidence.title=fragment.title;
        evidence.base=Boolean(fragment.ownBody || fragment.standingBody || fragment.environmentRole==='base');
        evidence.bindingTarget=spatial ? (subjectLinks ? fragment.id : fragment.categoryId) : environmentBindingId(fragment);
        if (blocker==='binding_off') evidence.bindingName=spatial ? category.name : environmentSubjectName(category,fragment);
        if (links.some(b=>b.autoVenueFallback)) evidence.typeReference=true;
      }
      if (probeOnly) {
        if (closedBranch && !evidence.controlGroupIds.includes(closedBranch)) evidence.controlGroupIds=[...evidence.controlGroupIds,closedBranch];
        if (pausedHand) {
          if (evidence.conditionsMatched) pausedHands.push({...evidence,attached:true});
          continue;
        }
        diagnostics.evaluated.push(evidence);
        diagnostics.skipped.push({id:fragment.id,entityId:context.entityId,reason:reason || blocker});
        continue;
      }
      if (emptyOwn) {
        evidence.reason ||= 'empty_body';
        if (evidence.reason === 'empty_body') {
          if (item.sharedBodyRef?.hasText && !own.custom) evidence.bodyUnloaded=true;
          if (reportedBlank.has(category.id)) continue;
          reportedBlank.add(category.id);
        }
        diagnostics.evaluated.push(evidence);
        continue;
      }
      diagnostics.evaluated.push(evidence);
      if (reason) { diagnostics.skipped.push({ id: fragment.id, entityId: context.entityId, reason }); continue; }
      let specificity = regionIds.indexOf(fragment.regionId);
      if (category.layer==='TN') {
        const local = activeRealm?.isolationRegionIds?.indexOf(fragment.regionId) ?? -1;
        if (local>=0) specificity = regionIds.length + local;
        if (weatherFamily(category,fragment)) specificity=weatherRank(category,fragment.regionId,specificity);
        if (!blocker) {
          const effective = bodyFor(fragment,item);
          const available = effective.body?.trim() || !effective.custom && item.sharedBodyRef?.hasText && (bodyPlan || effective.metadataOnly);
          if (!available) {
            evidence.reason='empty_body';
            if (item.sharedBodyRef?.hasText && !effective.custom) evidence.bodyUnloaded=true;
            diagnostics.skipped.push({id:fragment.id,entityId:context.entityId,reason:evidence.reason});
            continue;
          }
          if(!chosen){
            const family=tnFamily(fragment);
            closest.set(family,Math.max(specificity,closest.get(family) ?? -Infinity));
          }
        }
      }
      candidates.push({fragment,item,links,evidence,phase:direct && category.layer==='EV' ? null : phase,specificity,chosen});
    }
    batches.push({context,candidates,matchedCatId});
  }
  const selectedSceneTexts=new Map(), replacedScenes=new Set(replacedEventIds);
  for (const {context,candidates,matchedCatId} of batches) {
    const families = new Map(), winners = new Set();
    const closest = closestTn.get(context.entityId);
    for (const item of candidates) {
      if (item.evidence.layer==='TN') {
        if (item.chosen || item.evidence.blocker || item.evidence.directKeyword || item.specificity===closest.get(tnFamily(item.fragment))) winners.add(item);
        continue;
      }
      const key = JSON.stringify(item.fragment.ownBody ? ['own', item.fragment.categoryId]
        : item.fragment.familyId ? ['family', item.fragment.categoryId, item.fragment.familyId] : ['fragment', item.fragment.id]);
      if (!families.has(key) || families.get(key).specificity < item.specificity) families.set(key, item);
    }
    for (const item of families.values()) winners.add(item);
    for (const candidate of candidates) {
      if (!winners.has(candidate)) candidate.evidence.reason = 'alternate_version';
    }
    resolveSceneMentions(winners,context.entityId);
    for (const { fragment, item, links, evidence, phase } of winners) {
      const reason = evidence.blocker;
      if (reason) { diagnostics.skipped.push({ id: fragment.id, entityId: context.entityId, reason }); continue; }
      const effective = bodyFor(fragment,item);
      if (fragment.sceneSourceId) {
        const key=fragment.sceneSourceId+'|'+(effective.body || fragment.sharedBodyRef.hash);
        const duplicate=selectedSceneTexts.has(key) && selectedSceneTexts.get(key)!==fragment.id;
        if (evidence.sceneCoveredBy || duplicate || replacedScenes.has(fragment.sceneSourceId)) {
          evidence.reason='alternate_version';
          diagnostics.skipped.push({id:fragment.id,entityId:context.entityId,reason:evidence.reason});
          continue;
        }
        selectedSceneTexts.set(key,fragment.id);
      }
      const eventSource=library.categories[fragment.categoryId]?.layer==='EV' && (fragment.officialEventSourceId || fragment.id);
      const phased=phase?.stage==='before' || phase?.stage==='after';
      const cold=!effective.custom && item.sharedBodyRef?.hasText;
      if(eventSource && cold && !phased)eligibleEvents.set(eventSource,fragment.id);
      if (bodyPlan && cold) {
        bodyPlan.add(item.id);
        if(eventSource && phased && (phase.stage==='before' || eventPhaseParagraphs(phase,effective.body || undefined)?.length))eligibleEvents.set(eventSource,fragment.id);
        continue;
      }
      if (!effective.body?.trim()) {
        const blank = !hasCategoryText(fragment.categoryId);
        if (blank && reportedBlank.has(fragment.categoryId)) {
          diagnostics.evaluated.splice(diagnostics.evaluated.indexOf(evidence), 1);
          continue;
        }
        if (blank) reportedBlank.add(fragment.categoryId);
        evidence.reason = 'empty_body';
        if (item.sharedBodyRef?.hasText && !effective.custom) evidence.bodyUnloaded=true;
        diagnostics.skipped.push({ id: fragment.id, entityId: context.entityId, reason: evidence.reason });
        continue;
      }
      let body = effective.body;
      let leadParagraphs;
      if (phased && !fragment.eventPreview?.leadOnly) {
        const selected = eventPhaseParagraphs(effective.custom?{stage:phase.stage}:phase,effective.metadataOnly?undefined:body);
        if(!selected && effective.metadataOnly)phaseBodyIds?.add(item.id);
        const excerpt = effective.metadataOnly && selected?.length ? body : selectedEventText(body,selected);
        if (excerpt) leadParagraphs=selected;
        if (excerpt || phase.stage!=='before' || !eventSource) body=excerpt;
        if (!body) {
          evidence.reason='no_phase_text';
          diagnostics.skipped.push({id:fragment.id,entityId:context.entityId,reason:evidence.reason});
          continue;
        }
      }
      if(eventSource){
        eligibleEvents.set(eventSource,fragment.id);
        rankLead(fragment,evidence,phase,leadParagraphs);
      }
      if (!picked.has(item.id) || evidence.directKeyword) picked.set(item.id, { ...item, body, materialFragmentId: fragment.id,
        ...(evidence.layer==='EV' && {calendarSpec:(fragment.officialJapanEvent ? eventStoryState || storyState : storyState)?.calendarSpec}),
        ...(phase?.matchedSpan ? {matchedCalendarSpan:phase.matchedSpan} : {}),
        ...(phase?.stage === 'before' && phase.startLabel ? {eventPreviewDate:phase.startLabel} : {}),
        ...(effective.custom ? { textOverride: { custom: true, slotKey: effective.slotKey, calendarSegmentId: effective.calendarSegmentId, baseChanged: effective.baseChanged } } : {}) });
      // One event at one stop can qualify through both a manual link and its date.
      if (context.dateOnly && evidence.layer==='EV') {
        const sameStop=diagnostics.selected.find(entry=>entry.id===fragment.id && entry.entityId===context.entityId && entry.attached);
        if (sameStop) { sameStop.calendar=true; continue; }
      }
      diagnostics.selected.push({ id: fragment.id, packageId: item.id, entityId: context.entityId, regionId: fragment.regionId,
        ...(phaseBodyIds && leadParagraphs?.length && {leadParagraphs}),
        ...(evidence.layer==='TN' && !evidence.keyword && !evidence.attached && (evidence.regional || evidence.calendar) &&
          {tnRule:selectedTnRule(library,fragment,context,phase)}),
        ...(evidence.directKeyword && {directKeyword:true}),
        attached: evidence.attached, regional: evidence.regional, keyword: evidence.keyword, calendar:evidence.calendar, matchMode:evidence.matchMode, overnightFromPreviousDay:evidence.overnightFromPreviousDay, ...(evidence.regionMatchNote ? { regionMatchNote: evidence.regionMatchNote } : {}),
        ...(phase?.label ? {phase:phase.label,phaseStage:phase.stage} : {}), ...(Number.isFinite(phase?.daysUntil) ? {daysUntil:phase.daysUntil} : {}),
        typeReference: evidence.attached && links.some(link=>link.autoVenueFallback),
        bindingIds: links.filter(b => b.enabled !== false).map(b => b.id) });
    }
  }
  const mutedEvents=new Set();
  for (const [id,{subject,rank}] of leadRanks) if (rank<bestLead.get(subject)) mutedEvents.add(id);
  for (const sourceId of supersededCalendarEvents(eligibleEvents,replacedEventIds))
    mutedEvents.add(eligibleEvents.get(sourceId));
  for (const id of mutedEvents) {
    const item = packagesByFragment.get(id);
    if (!item) continue;
    picked.delete(item.id);
    bodyPlan?.delete(item.id);
    diagnostics.selected = diagnostics.selected.filter(row=>row.id!==id);
    for (const row of diagnostics.evaluated) if (row.id===id && (!row.reason || row.reason==='empty_body')) row.reason='alternate_version';
    diagnostics.skipped = diagnostics.skipped.filter(row => row.id!==id || row.reason!=='empty_body');
    diagnostics.skipped.push({id,reason:'alternate_version'});
  }
  for (const evidence of pausedHands) {
    if (diagnostics.selected.some(hit=>hit.packageId===evidence.packageId && hit.entityId===evidence.entityId)) continue;
    diagnostics.evaluated.push(evidence);
  }
  function legacyAllowed(item) {
    if (library.isolatedBoard || item.layer !== 'TN' || item.materialFragmentId) return true;
    const appropriate = !diagnostics.contexts.length || diagnostics.contexts.some(c => (c.regionIds ?? regionIdsFor(c.climateRegionId)).includes('metro'));
    const open = materialRegionPath(library, 'metro').filter(r => r.id !== 'jp').every(r => settings.groups[materialRegionGroupId(r.id)] !== false);
    if (!appropriate || !open) diagnostics.legacyClimateSkipped.push({ id: item.id, reason: appropriate ? 'region_branch_off' : 'outside_legacy_metro_scope' });
    return appropriate && open;
  }
  // LJ-PILOT-SLICE-ORDER · 选取和去重完成后，只在同一主体占用的位置间按编辑顺序排，保留不同主体的先后。
  function orderPieces(rows,packageOf) {
    const groups=new Map();
    rows.forEach((row,i)=>{
      const item=packageOf(row);
      const f=library.fragments[item?.materialFragmentId];
      if(!f)return;
      const category=library.categories[f.categoryId];
      const key=isEnvironmentLayer(category.layer) ? environmentSubjectControlId(category,f) : category.id;
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push({i,row,base:Boolean(f.ownBody || f.standingBody || f.environmentRole==='base'),order:item.order});
    });
    for(const group of groups.values()) {
      if(group.length<2)continue;
      const sorted=group.slice().sort((a,b)=>Number(b.base)-Number(a.base) || a.order-b.order);
      group.forEach(({i},n)=>{rows[i]=sorted[n].row;});
    }
    return rows;
  }
  orderPieces(diagnostics.selected,row=>picked.get(row.packageId));
  return { packages: orderPieces([...picked.values()],item=>item), diagnostics, legacyAllowed };
}
