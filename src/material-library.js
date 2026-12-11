import {createAdultMaterialAccess} from './material-adult-access.js';
import {materialBindingTarget,environmentSubjectControlId,environmentSubjectName} from './material-subject-targets.js';
import {createSmartTextScanner} from './smart-name-folding.js';
export {environmentSubjectControlId};
import {inferClimateRegion} from './material-climate-region.js';
export {inferClimateRegion} from './material-climate-region.js';
import {calendarSpecFor,hasWorldCalendar,realmMaterialVisible,resolveWorldCalendar} from './world-calendar.js';
import {isEnvironmentLayer,projectStandingBodies} from './environment-standing-body.js';
import { completePlaceNames, normalizeSurfacePlaceEntity, storedPlaceNames, surfaceActivationNames, usesSurfaceNames } from './place-surface-names.js';
import { GENERIC_IN_FALLBACK_LIMIT, GENERIC_EX_FALLBACK_LIMIT } from './generic-venue-intents.js';
import { isSharedMaterialId } from './material-identifiers.js';
import { isPlaceEntityId } from './place-numbers.js';
import { BUILTIN_MATERIAL_CATEGORIES, isRetiredLegacyMaterialId, LEGACY_TN_CATEGORY_REDIRECTS, MATERIAL_LAYER_LABELS, MATERIAL_REGIONS } from './material-catalog.js';
import { tnWakeMode } from './tn-auto-regional.js';
import { natureFragmentMatches } from './tn-nature-keywords.js';
import { BUILTIN_METRO_TN_FRAGMENTS } from './builtin-metro-tn-materials.js';
import { ownCategory, purgeRetiredMaterialScaffolds } from './retired-material-migration.js';
import { spatialMaterialCategory } from './spatial-place-types.js';
import { LEGACY_CATEGORY_REDIRECTS } from './place-taxonomy-v3.js';
import { canonicalPlaceContext, placeIdentityIds, personalPlaceRecord } from './place-identities.js';
import { isPausedBoardRegion } from './board-region-containers.js';
import { chainPlaceIdentity, chainPlaceTriggers } from './chain-place-names.js';
import { calendarWindowState,materialCalendarPhase, eventOccurrence, eventPhaseParagraphs, cleanMaterialFragment, supersededCalendarEvents } from './material-leaf-import.js';

// LJ-MATERIAL-PIPELINE-20261030: empty taxonomy, explicit place tags and regional fragments share the existing macro route.
const clone = value => JSON.parse(JSON.stringify(value));
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const maps = ['categories', 'regions', 'fragments', 'places', 'bindings'];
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
export const materialRegionPath = (library, id) => id === MATERIAL_ANY_REGION_ID ? [unrestrictedRegion] : regionPath(library, id);
export const isUniversalMaterial = fragment => fragment?.regionId === MATERIAL_ANY_REGION_ID && !fragment.calendar && !fragment.pendingCondition && !fragment.scopeNote && !fragment.activationKeywords?.length && fragment.defaultEnabled !== false && !Object.values(fragment.conditions || {}).some(value => Array.isArray(value) ? value.length : Boolean(value));

// LJ-R43-PROMPT-TITLES: only the prompt hides management notes after U+00B7.
export function cleanMaterialDisplayTitle(rawTitle, categoryName = '') {
  const title = String(rawTitle || '').replace(/〔[大小]带〕/gu, '').trim();
  const short = title.split('·', 1)[0].trim()
    .replace(/[_＿](?:令和|平成|\d{4}年)[^_＿]*版$/u, '')
    .replace(/[（(](?:(?:令和|平成)(?:\d+月\d+日)?版|[vV]?[\d.]+版)[）)]$/u, '')
    .trim();
  return short || String(categoryName || '').trim() || title.replace(/·/gu, '').trim();
}

export function materialPromptHeading(fragment = {}, category = {}, categories) {
  const spatial = category.layer === 'IN' || category.layer === 'EX';
  const mode = (spatial && category.headingMode) || fragment.headingMode || category.headingMode ||
    (category.layer === 'TN' ? 'none' : category.layer === 'EV' ? 'formal' : 'category');
  const title = mode === 'none' ? '' : mode === 'category'
    ? cleanMaterialDisplayTitle(category.displayTitle) || (categories && spatialMaterialCategory(categories,category.id)?.effectiveExpansionTag) || cleanMaterialDisplayTitle(category.name)
    : (spatial && category.headingMode ? category.displayTitle || cleanMaterialDisplayTitle(category.name)
      : fragment.displayTitle || cleanMaterialDisplayTitle(fragment.subjectName || fragment.title, category.name)).trim();
  return { mode, title };
}

export function normalizeMaterialLibrary(raw = {}, legacyContainer) {
  if (!object(raw)) throw new Error('词条登记必须是有效对象');
  if (Number(raw.schemaVersion || 1) !== 1) throw new Error('词条登记版本暂不支持');
  let hasRetiredCategory = false;
  const result = { schemaVersion: 1 };
  if (raw.calendarByRealm) result.calendarByRealm = clone(raw.calendarByRealm);
  if (raw.boardRealmOverride) result.boardRealmOverride = clone(raw.boardRealmOverride);
  for (const key of maps) {
    if (raw[key] !== undefined && !object(raw[key])) throw new Error('词条登记的' + key + '格式无效');
    result[key] = clone(raw[key] || {});
    for (const [id, row] of Object.entries(result[key])) {
      if (!id || !object(row) || (row.id && row.id !== id)) throw new Error('词条登记编号不一致：' + id);
      row.id = id;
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

import { evaluateConditionWindow,validateConditions } from './material-conditions.js';


export function materialCalendarFor(data, fragment = {}, category = {}) {
  const realm = fragment.realmId || category.realmId;
  const declared = realm && (data.materialLibrary?.calendarByRealm?.[realm] || data.sharedMaterials?.calendarByRealm?.[realm]);
  if (declared) return calendarSpecFor(declared);
  if (fragment.builtin || fragment.officialJapanEvent || realm==='gregorian' || !hasWorldCalendar(data)) return null;
  return resolveWorldCalendar(data,fragment.regionId).calendarSpec;
}

export function environmentEditRealm(data, fragment = {}, category = {}) {
  const local = resolveWorldCalendar(data,fragment.regionId);
  const library = data.materialLibrary;
  const path = library?.regions?.[fragment.regionId] ? regionPath(library,fragment.regionId) : [];
  const specified = [library?.boardRealmOverride,...path.map(row=>row.realmOverride)].some(rule=>rule?.realmId || rule?.worldCalendar);
  if (specified || !(fragment.realmId || category.realmId || fragment.officialJapanEvent || fragment.builtin)) return local;
  const calendarSpec = materialCalendarFor(data,fragment,category);
  return {realmId:fragment.realmId || category.realmId || calendarSpec?.realmId || 'gregorian',calendarSpec};
}

// Keep one authored month table per realm so a change to the active region can put its entries to sleep.
export function rememberEnvironmentRealm(raw,data,row,source,category) {
  const {realmId,calendarSpec} = environmentEditRealm(data,{...source,...row},category);
  const conditions = row.conditions || source?.conditions || {};
  const authoredConditions = row.calendar || source?.calendar || Object.values(conditions).some(value=>Array.isArray(value) ? value.length>0 : Boolean(value));
  if (!calendarSpec && !source?.realmId && !category?.realmId && !authoredConditions) return;
  row.realmId=realmId;
  if (calendarSpec) (raw.calendarByRealm ||= {})[realmId]=clone(calendarSpec);
}

export function retainPersonalMaterialCalendars(raw,data) {
  for (const row of Object.values(raw.fragments || {})) {
    const source=data.materialLibrary.fragments[row.id], category=data.materialLibrary.categories[source?.categoryId];
    if (!source || !isEnvironmentLayer(category?.layer) || row.realmId || !row.conditions && !row.calendar) continue;
    rememberEnvironmentRealm(raw,data,row,source,category);
  }
}

function overlayEnvironmentCategory(category, saved) {
  const merged = {...category, ...saved};
  if (category.regionWakeModes && saved.regionWakeModes) merged.regionWakeModes = {...category.regionWakeModes, ...saved.regionWakeModes};
  return merged;
}

export function boardMaterialRegistrations(data, personal) {
  if (data.sharedMaterials) {
    const combined = normalizeMaterialLibrary(data.sharedMaterials), overrides = normalizeMaterialLibrary(personal);
    if (overrides.calendarByRealm) combined.calendarByRealm = {...combined.calendarByRealm,...overrides.calendarByRealm};
    if (overrides.boardRealmOverride) combined.boardRealmOverride = overrides.boardRealmOverride;
    const unavailable = new Set();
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
        for (const field of ['name','parentId','environmentKind','authorRegionId']) if (Object.hasOwn(row,field)) source[field]=row[field];
      }
      if (key === 'categories' && row.semanticEmission) source.semanticEmission = row.semanticEmission;
      if (key === 'categories' && row.hiddenSliceIds) source.hiddenSliceIds = row.hiddenSliceIds;
      if (key === 'categories' && row.activationKeywords) source.activationKeywords = row.activationKeywords;
      if (key === 'categories' && source.layer === 'TN') {
        if (row.wakeMode) source.wakeMode = row.wakeMode;
        if (row.regionWakeModes) source.regionWakeModes = {...source.regionWakeModes,...row.regionWakeModes};
      }
      if (key === 'categories' && ['IN','EX'].includes(source.layer)) {
        for (const field of ['name','parentId','badgeText','expansionTag','spatialKind','canOwnBody']) if (Object.hasOwn(row,field)) source[field]=row[field];
      }
      if (key === 'categories' || key === 'fragments') {
        for (const field of ['headingMode', 'displayTitle', 'adultOnly']) if (Object.hasOwn(row, field)) source[field] = row[field];
      }
      if (key === 'fragments') {
        if (Object.hasOwn(row,'sliceOrder')) source.sliceOrder = row.sliceOrder;
        if (['IN','EX'].includes(combined.categories[source.categoryId]?.layer)) {
          for (const field of ['title','regionId','conditions','activationKeywords']) if (Object.hasOwn(row,field)) source[field]=row[field];
        } else {
          for (const field of ['title','regionId','conditions','subjectName','activationKeywords','semanticEmission','environmentRole','dateTrigger','realmId']) if (Object.hasOwn(row,field)) source[field]=row[field];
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
      if (unavailable.has(row.categoryId) || isSharedMaterialId(row.categoryId) && !materialBindingTarget(combined,row.categoryId)) delete combined[key][id];
    }
    personal = combined;
  }
  if (!data.isolatedBoardRuntime) return personal;
  const seed = normalizeMaterialLibrary(data.boardMaterials);
  const saved = normalizeMaterialLibrary(personal);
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
  // LJ-VENUE-CLASS-20261101 & LJ-BUILTIN-TN-SDQ20261126.7: align dispatched IN & 110 builtin TN nodes; coalesce shared TN receipts onto builtin switches.
  const mergedBuiltinFields = new Map();
  const environmentRedirects=data.isolatedBoardRuntime ? {} : {...LEGACY_TN_CATEGORY_REDIRECTS};
  if (!data.isolatedBoardRuntime) {
    const legacyRedirects = { ...LEGACY_CATEGORY_REDIRECTS, ...LEGACY_TN_CATEGORY_REDIRECTS };
    const canonicalCatIds = new Set(BUILTIN_MATERIAL_CATEGORIES.map(c => c.id));
    const knownIds = new Set(canonicalCatIds);
    for (const id of Object.keys(user.categories)) knownIds.add(id);
    const remap = id => (id && !knownIds.has(id) && legacyRedirects[id]) ? legacyRedirects[id] : id;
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

    const builtinByLayerParentAndName = new Map(
      BUILTIN_MATERIAL_CATEGORIES.filter(c => ['TN', 'IN', 'EX'].includes(c.layer)).map(c => [`${c.layer}||${c.parentId || ''}||${c.name}`, c.id])
    );
    builtinByLayerParentAndName.set('TN||tn.light||月光', 'tn.light.moonlight');
    builtinByLayerParentAndName.set('TN||tn.weather||旬期气候与空气', 'tn.weather.climate-baseline');
    const tnCoalesce = new Map();
    const resolveSharedBuiltinCategory = (catId, seen = new Set()) => {
      if (!catId || seen.has(catId)) return catId;
      if (tnCoalesce.has(catId)) return tnCoalesce.get(catId);
      const row = user.categories[catId];
      if (!row || !['TN', 'IN', 'EX'].includes(row.layer) || !isSharedMaterialId(catId)) return catId;
      seen.add(catId);
      if (row.canonicalId && canonicalCatIds.has(row.canonicalId)) {
        tnCoalesce.set(catId, row.canonicalId);
        return row.canonicalId;
      }
      const effParent = row.parentId ? resolveSharedBuiltinCategory(row.parentId, seen) : '';
      if ((row.layer === 'IN' && !effParent && row.name === '场馆与店铺') || (row.layer === 'EX' && !effParent && row.name === '街区与户外')) {
        tnCoalesce.set(catId, '');
        return '';
      }
      const matched = builtinByLayerParentAndName.get(`${row.layer}||${effParent || ''}||${String(row.name || '').trim()}`);
      if (matched) tnCoalesce.set(catId, matched);
      return matched || catId;
    };
    for (const catId of Object.keys(user.categories)) resolveSharedBuiltinCategory(catId);
    if (tnCoalesce.size) {
      for (const [oldId, targetId] of tnCoalesce) {
        const oldRow = user.categories[oldId];
        if (targetId && oldRow) {
          if (isEnvironmentLayer(oldRow.layer)) environmentRedirects[oldId]=targetId;
          const fields = mergedBuiltinFields.get(targetId) || {};
          if (oldRow.activationKeywords?.length) fields.activationKeywords = [...new Set([...(fields.activationKeywords || []), ...oldRow.activationKeywords])];
          for (const key of ['headingMode', 'displayTitle','wakeMode','semanticEmission','adultOnly']) if (Object.hasOwn(oldRow, key)) fields[key] = oldRow[key];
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
      if (shared?.regionWakeModes && saved?.regionWakeModes) category.regionWakeModes={...shared.regionWakeModes,...saved.regionWakeModes};
      if (c.activationKeywords?.length && saved?.activationKeywords === undefined) {
        category.activationKeywords = [...new Set([...c.activationKeywords, ...(shared?.activationKeywords || [])])];
      }
      return [c.id, category];
    }));
    const mergedFragments = {};
    if (!data.disableBuiltinMaterials) {
      const supersededLeafRegions = new Set(
        Object.values(user.fragments)
          .filter(f => isSharedMaterialId(f.id))
          .map(f => `${f.categoryId}||${f.regionId}`)
      );
      for (const bf of BUILTIN_METRO_TN_FRAGMENTS) {
        if (supersededLeafRegions.has(`${bf.categoryId}||${bf.regionId}`)) continue;
        mergedFragments[bf.id] = {...bf};
      }
    }
    for (const [fid, u] of Object.entries(user.fragments)) {
      if (mergedFragments[fid]) {
        const base = mergedFragments[fid];
        const next = {
          ...base,
          title: u.title || base.title,
          ...Object.fromEntries(['headingMode', 'displayTitle', 'adultOnly','typeId','eventPreview','subjectName','environmentRole','dateTrigger','realmId','activationKeywords','sliceOrder'].filter(k => Object.hasOwn(u, k)).map(k => [k, u[k]])),
          regionId: u.regionId || base.regionId,
          conditions: u.conditions ?? base.conditions ?? {},
        };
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
        [region.id, { ...user.regions[region.id], ...region }])) },
      fragments: mergedFragments,
    };
  }
  for (const category of Object.values(library.categories)) {
    for (const id of category.hiddenSliceIds || []) {
      const slice = library.fragments[id];
      if (slice?.categoryId === category.id && !slice.ownBody) delete library.fragments[id];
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
  applySliceOrders(library);
  // A personal rule for a withdrawn region waits in storage until the region returns.
  for (const [id,row] of Object.entries(library.regions)) {
    if (!row.name && row.realmOverride && Object.keys(row).every(key=>key==='id' || key==='realmOverride')) delete library.regions[id];
  }
  data.materialLibrary = library;
  if (data.sharedMaterials?.calendarByRealm) library.calendarByRealm = {...data.sharedMaterials.calendarByRealm,...user.calendarByRealm};
  for (const category of Object.values(library.categories)) {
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
    for (const regionId of category.layer === 'TN' ? ['',...materialRegionRows(library).map(region => region.id)] : ['']) addGroup(materialGroupId(category.id, regionId), category.name, category.layer);
  }
  for (const item of data.packages) if (!library.isolatedBoard && item.layer === 'TN' && !item.materialFragmentId) item.legacyMaterialRegionId = 'metro';
  let order = Math.max(...data.packages.map(p => p.order || 0), 0) + 1;
  for (const fragment of Object.values(library.fragments)) {
    const category = library.categories[fragment.categoryId];
    if (!category || (fragment.regionId !== MATERIAL_ANY_REGION_ID && !library.regions[fragment.regionId]) || !fragment.title?.trim()) throw new Error('片段缺少名称、分类或适用地域');
    if (fragment.clearCalendar) delete fragment.calendar;
    if (fragment.clearPending) delete fragment.pendingCondition;
    if (fragment.activationKeywords !== undefined) {
      if (!Array.isArray(fragment.activationKeywords) || fragment.activationKeywords.some(word=>typeof word!=='string')) throw Error('词条触发词应为文字列表');
      fragment.activationKeywords=[...new Set(fragment.activationKeywords.map(word=>word.trim()).filter(Boolean))];
    }
    validateConditions(fragment.conditions,materialCalendarFor(data,fragment,category));
    const id = materialPackageId(fragment.id), slotKey = 'P/' + id;
    const builtinText = typeof fragment.body === 'string' ? fragment.body : '';
    const hasBuiltinText = Boolean(builtinText.trim());
    const bodyRef = fragment.sharedBodyRef;
    const bodyHash = bodyRef?.hash || (hasBuiltinText && fragment.bodySha256 ? fragment.bodySha256 : emptyHash);
    const resolvedBody = bodyRef ? (data.sharedMaterialBodies?.[bodyHash] || '') : builtinText;
    if (bodyRef && Object.hasOwn(data.sharedMaterialBodies || {},bodyHash)) fragment.body=resolvedBody;
    const controls = materialCategoryControls(library,category,fragment.regionId);
    if (isEnvironmentLayer(category.layer)) {
      const key = environmentSubjectControlId(category,fragment);
      addGroup(key,environmentSubjectName(category,fragment),category.layer);
      controls.push(key);
    }
    if (fragment.scopeNote && fragment.defaultEnabled === false) {
      const key = materialScopedSwitchId(id);
      addGroup(key,fragment.title,category.layer);
      controls.push(key);
    }
    const item = { id, order: order++, layer: category.layer, uiGroupId: controls.at(-1), displayName: fragment.title, promptHeading: materialPromptHeading(fragment, category, library.categories), parentGroup: category.name,
      matchMode: 'link_only', activation: null, directTriggers: [], conditionalTriggers: [], links: [], triggerLinks: [], controlGroupIds: controls,
      body: resolvedBody, ...(hasBuiltinText && !bodyRef ? { hasBody: true } : {}), bodySha256: bodyHash, ...(bodyRef ? {sharedBodyRef:bodyRef} : {}),
      allowEmptyBody: true, materialFragmentId: fragment.id, categoryId: category.id, regionId: fragment.regionId,
      placeId: null, sourceObjectId: null, bodyRecordId: 'body:' + id, defaultEnabled: fragment.defaultEnabled !== false };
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
    if (!target && isSharedMaterialId(binding.categoryId)) { delete library.bindings[key]; continue; }
    if ((!library.places[binding.entityId] && !binding.shared) || !target) throw new Error('词条挂接缺少地点或分类');
  }
  return data;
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
    const targetId = f.subjectId || (f.scopeNote && f.defaultEnabled === false ? f.id :
      f.activationKeywords?.length && isEnvironmentLayer(category?.layer) ? environmentSubjectControlId(category,f) : null);
    for (const id of targetId ? [f.categoryId,targetId] : [f.categoryId]) {
      if (!byCategory.has(id)) byCategory.set(id, []);
      byCategory.get(id).push(f);
    }
    if (regionalCategories.has(f.categoryId)) regional.push(f);
    if (materialHasDateTrigger(f,library.categories[f.categoryId]?.layer) || f.eventPreview?.placeNames?.length || f.eventPreview?.venueScopes?.length) dated.push(f);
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
    byCategory, regional, dated, packages, placePackages,
  };
  selectionIndexes.set(data, result);
  return result;
}

export function materialFragmentHasContent(fragment, pkg, data) {
  const override = data.materialTextRecords?.['P/' + pkg?.id]?.body;
  if (typeof override === 'string') return Boolean(override.trim());
  return Boolean(pkg?.hasBody || pkg?.sharedBodyRef?.hasText || fragment?.sharedBodyRef?.hasText || String(pkg?.body || fragment?.body || '').trim());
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
  return links.some(link => link.categoryId !== autoId && link.enabled !== false && library.categories?.[link.categoryId]?.nodeRole === 'place_type');
}

// Join the current binding table once. Its order determines both category priority and diagnostic binding IDs.
function bindingsForContexts(contexts, table) {
  const byId = new Map(), byContext = new Map();
  for (const context of contexts) {
    if (context.climateOnly) continue;
    const groups = new Map();
    byContext.set(context, groups);
    for (const id of new Set(context.sourceIds)) {
      if (!byId.has(id)) byId.set(id, []);
      byId.get(id).push(groups);
    }
  }
  if (byId.size) for (const binding of Object.values(table)) {
    for (const groups of byId.get(binding.entityId) || []) {
      if (!groups.has(binding.categoryId)) groups.set(binding.categoryId, []);
      groups.get(binding.categoryId).push(binding);
    }
  }
  return byContext;
}

export function selectMaterialFragments({ data, settings, activeRealm, semanticEventIds, semanticEnvironmentIds, semanticRegionId, eventVenueIds, eventStoryState, explicitText, explicitPlaceIds, spatialMessages, recognizedPackages = [], placeContexts = [], keywordMatches = [], storyState = {}, resolveBody, blockReason, bodyPlan, phaseBodyIds, replacedEventIds }) {
  const library = data.materialLibrary;
  // LJ-MATERIAL-STATUS-20261103: permission and applicability are recorded independently of selection.
  const diagnostics = { contexts: [], keywordMatches, evaluated: [], selected: [], skipped: [], legacyClimateSkipped: [] };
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
  const contexts = [...placeContexts, ...recognizedPackages.filter(p => ['EX', 'IN'].includes(p.layer) && p.placeId).map(p => ({ package: p }))];
  for (const source of contexts) {
    const p = source.package || {};
    const explicit = library.places[p.materialEntityId || p.placeId] || (p.placeId && !isPlaceEntityId(p.placeId) && Object.values(library.places).find(e => e.legacyPlaceId === p.placeId));
    const canonical = canonicalPlaceContext(source.entity?.id || p.placeId, data);
    const entity = canonical || source.entity || explicit || data.places.find(e => e.placeId === p.placeId);
    if (!entity || isPausedBoardRegion(entity,settings)) continue;
    const entityId = canonical?.id || source.entity?.id || explicit?.id || p.placeId;
    const sourceIds = canonical ? placeIdentityIds(canonical, data) : [entityId];
    const personal = canonical ? personalPlaceRecord(canonical, data, 'climateRegionId') : null;
    const climateRegionId = personal ? personal.climateRegionId : Object.hasOwn(entity, 'climateRegionId') ? entity.climateRegionId : inferClimateRegion(entity, library, data);
    const hasAuthoredBody = !sourceIds.some(id => settings.placeSwitches?.[id] === false) &&
      Boolean(source.hasAuthoredBody || hasPlaceBody(p) || index.placePackages.get(entityId)?.some(hasPlaceBody));
    const materialTypeId = assignedPlaceTypeCategory(entity,library);
    const typePathIds = Array.isArray(entity.typePathIds) ? entity.typePathIds : [];
    if (!contextMap.has(entityId)) contextMap.set(entityId, { entityId, name: entity.name || entity.label || p.displayName, climateRegionId, sourceIds, canonical: Boolean(canonical), attachedOnly: Boolean(source.attachedOnly), climateOnly: Boolean(source.climateOnly), areaFallbackOnly: Boolean(source.areaFallbackOnly), hasAuthoredBody, materialTypeId, typePathIds });
    else {
      if (!source.attachedOnly) contextMap.get(entityId).attachedOnly = false;
      if (!source.climateOnly) contextMap.get(entityId).climateOnly = false;
      if (hasAuthoredBody) contextMap.get(entityId).hasAuthoredBody = true;
    }
  }
  diagnostics.contexts = [...contextMap.values()];
  const hasStorySignal = Boolean(storyState?.date || storyState?.weekday || storyState?.clockEndpoint || storyState?.weather);
  const keywordsByCategory = new Map(keywordMatches.map(match => [match.categoryId, match]));
  function subjectKeyword(category,fragment) {
    if (!isEnvironmentLayer(category.layer) || !fragment.activationKeywords) return keywordsByCategory.get(fragment.subjectId) || keywordsByCategory.get(category.id);
    const hit = keywordsByCategory.get(fragment.subjectId || environmentSubjectControlId(category,fragment));
    if (hit && fragment.activationKeywords.includes(hit.trigger)) return hit;
    return fragment.subjectId ? keywordsByCategory.get(category.id) : null;
  }
  // LJ-R62-GROUND-SCENE: scan the same stay as a place-exclusive entry, never the global activation index.
  const sceneScanners = new Map();
  function sceneTrigger(fragment,entityId) {
    const layer = library.categories[fragment.categoryId].layer;
    const key = layer + ':' + (entityId || '');
    if (!sceneScanners.has(key)) {
      const messages = spatialMessages?.(entityId,layer) || [explicitText];
      const texts = messages.map(message=>typeof message === 'string' ? message : message?.text).filter(Boolean);
      sceneScanners.set(key, texts.map(text=>createSmartTextScanner([text])));
    }
    return fragment.activationKeywords.find(word=>sceneScanners.get(key).some(scanner=>scanner.hasMatch(word)));
  }
  const directContexts = diagnostics.contexts.filter(context => !context.attachedOnly && !context.climateOnly);
  const fallbackRegionContexts = diagnostics.contexts.filter(context => !context.attachedOnly);
  const semanticFragments = [];
  for (const [layer,ids] of [['EV',semanticEventIds],['TN',semanticEnvironmentIds]]) {
    for (const id of ids || []) {
      const fragment = library.fragments[id];
      if (library.categories[fragment?.categoryId]?.layer === layer) semanticFragments.push(fragment);
    }
  }
  const fallbackContexts = fallbackRegionContexts.length ? fallbackRegionContexts : [{entityId:null,climateRegionId:null}];
  const keywordContexts = keywordMatches.length ? fallbackContexts.map(context=>({...context,keywordOnly:true})) : [];
  const semanticContexts = [];
  if (semanticFragments.length) {
    const local = fallbackRegionContexts.filter(context=>library.regions[context.climateRegionId]);
    const targets = local.length ? local : fallbackContexts.map(context=>({...context,climateRegionId:semanticRegionId}));
    for (const context of targets) semanticContexts.push({...context,keywordOnly:true,semanticOnly:true});
  }
  const packagesByFragment = index.packages, resolvedBodies = new Map();
  function bodyFor(fragment,item) {
    if (!resolvedBodies.has(fragment.id)) resolvedBodies.set(fragment.id,resolveBody(item));
    return resolvedBodies.get(fragment.id);
  }
  const dateContexts = (storyState?.date || storyState?.weekday) && index.dated.length
    ? (fallbackRegionContexts.length ? fallbackRegionContexts : [{entityId:null,climateRegionId:null}]).map(c => ({...c,dateOnly:true})) : [];
  const attachedBindings = bindingsForContexts(diagnostics.contexts, library.bindings);
  const emptyRows = [], paths = new Map();
  function regionIdsFor(id) {
    if (!id || !library.regions[id]) return emptyRows;
    if (!paths.has(id)) paths.set(id, regionPath(library, id).map(row => row.id));
    return paths.get(id);
  }
  const picked = new Map(), eligibleEvents = new Map();
  const genericLimits = { IN:GENERIC_IN_FALLBACK_LIMIT, EX:GENERIC_EX_FALLBACK_LIMIT };
  const genericSelected = { IN:new Set(), EX:new Set() };
  function allowGeneric(evidence, item) {
    if (!evidence.genericFallback || picked.has(item.id) || bodyPlan?.has(item.id)) return true;
    const chosen = genericSelected[evidence.layer];
    if (chosen.has(item.id)) return true;
    if (chosen.size < genericLimits[evidence.layer]) {
      chosen.add(item.id);
      return true;
    }
    evidence.reason = 'generic_venue_limit';
    diagnostics.skipped.push({id:evidence.id,entityId:evidence.entityId,reason:evidence.reason});
    return false;
  }
  // LJ-R24-EMPTY-SLOT: operational category placeholders are not authored articles.
  const categoryText = new Map(), reportedBlank = new Set();
  function hasCategoryText(id) {
    if (!categoryText.has(id)) categoryText.set(id, (index.byCategory.get(id) || []).some(f =>
      materialFragmentHasContent(f, packagesByFragment.get(f.id), data)));
    return categoryText.get(id);
  }
  const batches = [], closestTn = new Map(), pausedBranches = new Map();
  function pausedBranch(category,regionId) {
    if (!settings.groups || category.layer!=='TN') return null;
    if (!pausedBranches.has(regionId)) pausedBranches.set(regionId,new Map());
    const local=pausedBranches.get(regionId);
    if (!local.has(category.id)) local.set(category.id,materialCategoryControls(library,category,regionId).find(id=>settings.groups[id]===false));
    return local.get(category.id);
  }
  for (const context of [...diagnostics.contexts, ...keywordContexts, ...semanticContexts, ...dateContexts]) {
    if (!closestTn.has(context.entityId)) closestTn.set(context.entityId,new Map());
    const closest = closestTn.get(context.entityId);
    if (context.climateOnly && !context.keywordOnly && !context.dateOnly && !hasStorySignal) continue;
    const regionIds = regionIdsFor(context.climateRegionId);
    const focusRegions = activeRealm?.isolationRegionIds?.length ? regionIds.concat(activeRealm.isolationRegionIds) : regionIds;
    let bindings = attachedBindings.get(context);
    const hasApplicableBody = (id, ownOnly) => index.byCategory.get(id)?.some(f => {
        const pkg = index.packages.get(f.id);
        if (ownOnly && !f.ownBody || !materialFragmentHasContent(f,pkg,data) || blockReason(pkg) || f.pendingCondition) return false;
        if (!f.ownBody && f.activationKeywords?.length && !sceneTrigger(f,context.entityId)) return false;
        if (f.regionId !== MATERIAL_ANY_REGION_ID && !regionIds.includes(f.regionId)) return false;
        if (f.calendar && !materialCalendarPhase(f.calendar,calendarWindowState(f.conditions,storyState),data.calendarSegments,f.title)) return false;
        return evaluateConditionWindow(f.conditions,storyState,{allowPartialDate:true}).matched;
      });
    const matchedType = !context.keywordOnly && !context.dateOnly && !context.climateOnly && !context.attachedOnly && !context.areaFallbackOnly && !context.hasAuthoredBody
      ? effectivePlaceType(context, data, hasApplicableBody, settings.groups, bindings) : null;
    const matchedCatId = matchedType?.id;
    if (matchedCatId) {
      if (!bindings?.has(matchedCatId) && !autoTypeReplaced(matchedCatId, Array.from(bindings?.values() || []).flat(), library)) {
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
    if (context.semanticOnly) fragments = semanticFragments;
    else if (!context.dateOnly) {
      const regional = !context.keywordOnly && !context.attachedOnly ? index.regional : emptyRows;
      if (context.keywordOnly || bindings?.size) {
        const ids = context.keywordOnly ? keywordsByCategory.keys() : bindings.keys();
        const bound = Array.from(ids).flatMap(id => index.byCategory.get(id) || emptyRows);
        fragments = new Set([...bound,...regional]);
      } else fragments = regional;
    }
    for (const fragment of fragments) {
      const category = library.categories[fragment.categoryId];
      if (!adultAllowed(fragment,category)) continue;
      if (activeRealm && ['TN','EV'].includes(category.layer) && !realmMaterialVisible(activeRealm,fragment,category)) continue;
      const subjectLinks = bindings?.get(fragment.subjectId || fragment.id);
      const links = (subjectLinks || bindings?.get(fragment.categoryId) || emptyRows).filter(b => !b.ownOnly || fragment.ownBody || fragment.standingBody);
      const attached = links.length > 0;
      const keywordMatch = context.semanticOnly
        ? {trigger:category.name,source:category.layer==='TN' ? 'pre_send_environment' : 'pre_send_event'}
        : context.keywordOnly && subjectKeyword(category,fragment);
      const keyword = Boolean(keywordMatch);
      const regionUnspecified = !context.semanticOnly && keyword && !keywordMatch.natureKeywords && !keywordMatch.genericFallback && !regionIds.length && fragment.regionId !== MATERIAL_ANY_REGION_ID;
      const regionMatchNote = regionUnspecified ? '未指定地域·按活动词匹配' : null;
      const localEvent = context.dateOnly && eventVenueIds?.has(fragment.id);
      const regionMatches = localEvent || fragment.regionId === MATERIAL_ANY_REGION_ID || regionIds.includes(fragment.regionId) ||
        activeRealm?.isolationRegionIds?.includes(fragment.regionId) || regionUnspecified;
      const wakesByRegion = category.layer==='TN' && tnWakeMode(category,fragment.regionId,focusRegions)==='auto_regional';
      const byDate=context.dateOnly && materialHasDateTrigger(fragment,category.layer);
      const calendar = Boolean(context.dateOnly && (category.layer!=='TN' || wakesByRegion) && (byDate || localEvent));
      const regional = wakesByRegion && !context.dateOnly && !context.keywordOnly && !context.attachedOnly;
      if (!attached && !regional && !keyword && !calendar) continue;
      if (context.dateOnly && fragment.eventPreview?.requiresYear && !storyState?.date?.year) continue;
      const item = packagesByFragment.get(fragment.id);
      const closedBranch = item.controlGroupIds?.find(id=>settings.groups?.[id]===false) || pausedBranch(category,context.climateRegionId);
      if (closedBranch) {
        const blocker='control_group_off:'+closedBranch;
        diagnostics.evaluated.push({id:fragment.id,packageId:item.id,entityId:context.entityId,regionId:fragment.regionId,
          layer:category.layer,controlGroupIds:[...new Set([...(item.controlGroupIds || []),closedBranch])],
          attached,regional,keyword,calendar,allowed:false,blocker,reason:blocker});
        diagnostics.skipped.push({id:fragment.id,entityId:context.entityId,reason:blocker});
        continue;
      }
      const packageBlock = blockReason(item);
      const localSlice = fragment.scopeNote && fragment.defaultEnabled === false && subjectLinks?.some(b=>b.enabled !== false);
      const blocker = (localSlice && packageBlock === 'package_off' ? null : packageBlock) || ((attached && (context.canonical || fragment.categoryId === matchedCatId ? links.some(b => b.enabled === false) : !links.some(b => b.enabled !== false))) ? 'binding_off' : null);
      const needsScene = !fragment.ownBody && !isEnvironmentLayer(category.layer) && fragment.activationKeywords?.length;
      const trigger = needsScene && !blocker && (attached || keywordMatch?.genericFallback) && sceneTrigger(fragment,context.entityId);
      const own = fragment.ownBody && bodyFor(fragment,item);
      const emptyOwn = own && !own.body?.trim() && !(bodyPlan && item.sharedBodyRef?.hasText && !own.custom);
      if (emptyOwn && ((!attached && !keyword) || !regionMatches)) continue;
      if (emptyOwn && hasCategoryText(category.id)) continue;
      const state = fragment.officialJapanEvent ? eventStoryState || storyState : storyState;
      const event = category.layer==='EV' && eventOccurrence(fragment,state || {},data.calendarSegments,{venue:eventVenueIds?.has(fragment.id),keyword:context.semanticOnly || Boolean(subjectKeyword(category,fragment))});
      if(event?.reason==='floating_session')continue;
      const phase = event ? event.phase : fragment.calendar && materialCalendarPhase(fragment.calendar,calendarWindowState(fragment.conditions,state),data.calendarSegments,fragment.title);
      if (localEvent && !byDate && phase?.stage === 'after') continue;
      const window = context.semanticOnly && event?.phase?.stage === 'before'
        ? evaluateConditionWindow(fragment.conditions,state || {},{allowPartialDate:true,allowUnknownWeather:true})
        : event ? event.window || {matched:false,reason:event.reason} : evaluateConditionWindow(fragment.conditions,state || {},{allowPartialDate:true});
      const sceneMismatch = needsScene && !blocker && !trigger;
      const reason = sceneMismatch ? 'keyword_mismatch' : fragment.pendingCondition ? 'pending_condition' : !regionMatches ? 'region_mismatch' :
        (fragment.calendar && !phase || !window.matched) ? 'time_or_weather_mismatch' : null;
      const conditionReason = sceneMismatch ? 'keyword_mismatch' : fragment.pendingCondition ? 'pending_condition' : !regionMatches ? 'region_mismatch'
        : (fragment.calendar && !phase) ? 'calendar_mismatch' : !window.matched ? window.reason : null;
      const evidence = { id: fragment.id, packageId: item.id, entityId: context.entityId, regionId: fragment.regionId,
        layer: category.layer, controlGroupIds: item.controlGroupIds || [], ...(conditionReason ? {conditionReason} : {}),
        attached, regional, keyword, calendar, matchMode: window.matchMode, overnightFromPreviousDay: window.overnightFromPreviousDay, ...(keyword ? { trigger: keywordMatch.trigger, source: keywordMatch.source } : {}),
        ...(trigger ? {sceneTrigger:trigger} : {}), ...(keywordMatch?.genericFallback ? {genericFallback:true} : {}),
        ...(regionMatchNote ? { regionMatchNote } : {}), universal: isUniversalMaterial(fragment),
        allowed: !blocker, blocker, conditionsMatched: !reason, reason: reason || blocker };
      if (emptyOwn) {
        evidence.reason ||= 'empty_body';
        if (evidence.reason === 'empty_body') {
          if (reportedBlank.has(category.id)) continue;
          reportedBlank.add(category.id);
        }
        diagnostics.evaluated.push(evidence);
        continue;
      }
      if (keywordMatch?.natureKeywords) {
        const effective = bodyFor(fragment,item);
        const readable = effective?.body && !effective.metadataOnly ? {...fragment,body:effective.body} : fragment;
        const trigger = keywordMatch.natureKeywords.find(word=>natureFragmentMatches(category.id,[word],readable));
        if (!trigger) {
          // Shared packs can load only metadata first. Recheck the actual body on the emission pass.
          if (!reason && !blocker && !effective?.custom && item.sharedBodyRef?.hasText && (!readable.body || effective?.metadataOnly)) {
            (bodyPlan || phaseBodyIds)?.add(item.id);
          }
          continue;
        }
        evidence.trigger = trigger;
      }
      diagnostics.evaluated.push(evidence);
      if (reason) { diagnostics.skipped.push({ id: fragment.id, entityId: context.entityId, reason }); continue; }
      let specificity = regionIds.indexOf(fragment.regionId);
      if (category.layer==='TN') {
        const local = activeRealm?.isolationRegionIds?.indexOf(fragment.regionId) ?? -1;
        if (local>=0) specificity = regionIds.length + local;
        if (!blocker) {
          const effective = bodyFor(fragment,item);
          const available = effective.body?.trim() || !effective.custom && item.sharedBodyRef?.hasText && (bodyPlan || effective.metadataOnly);
          if (!available) {
            evidence.reason='empty_body';
            diagnostics.skipped.push({id:fragment.id,entityId:context.entityId,reason:evidence.reason});
            continue;
          }
          closest.set(category.id,Math.max(specificity,closest.get(category.id) ?? -Infinity));
        }
      }
      candidates.push({fragment,item,links,evidence,phase,specificity});
    }
    batches.push({context,candidates,matchedCatId});
  }
  for (const {context,candidates,matchedCatId} of batches) {
    const families = new Map(), winners = new Set();
    const closest = closestTn.get(context.entityId);
    for (const item of candidates) {
      if (item.evidence.layer==='TN') {
        if (item.evidence.blocker || item.specificity===closest.get(item.fragment.categoryId)) winners.add(item);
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
    for (const { fragment, item, links, evidence, phase } of winners) {
      const reason = evidence.blocker;
      if (reason) { diagnostics.skipped.push({ id: fragment.id, entityId: context.entityId, reason }); continue; }
      const effective = bodyFor(fragment,item);
      const eventSource=library.categories[fragment.categoryId]?.layer==='EV' && (fragment.officialEventSourceId || fragment.id);
      const phased=phase?.stage==='before' || phase?.stage==='after';
      const cold=!effective.custom && item.sharedBodyRef?.hasText;
      if(eventSource && cold && !phased)eligibleEvents.set(eventSource,fragment.id);
      if (bodyPlan && cold) {
        if (!allowGeneric(evidence,item)) continue;
        bodyPlan.add(item.id);
        if(eventSource && phased && eventPhaseParagraphs(phase,effective.body || undefined)?.length)eligibleEvents.set(eventSource,fragment.id);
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
        diagnostics.skipped.push({ id: fragment.id, entityId: context.entityId, reason: evidence.reason });
        continue;
      }
      let body = effective.body;
      if (phase?.stage === 'before' || phase?.stage === 'after') {
        const selected = eventPhaseParagraphs(effective.custom?{stage:phase.stage}:phase,effective.metadataOnly?undefined:body);
        if(!selected && effective.metadataOnly)phaseBodyIds?.add(item.id);
        const paragraphs = effective.metadataOnly ? [] : body.split(/\r?\n\s*\r?\n/).map(p=>p.trim()).filter(Boolean);
        body = effective.metadataOnly && selected?.length ? body : (selected || []).map(n=>paragraphs[n]).filter(Boolean).join('\n\n');
        if (!body) {
          evidence.reason='no_phase_text';
          diagnostics.skipped.push({id:fragment.id,entityId:context.entityId,reason:evidence.reason});
          continue;
        }
      }
      if (!allowGeneric(evidence,item)) continue;
      if(eventSource)eligibleEvents.set(eventSource,fragment.id);
      if (!picked.has(item.id)) picked.set(item.id, { ...item, body, materialFragmentId: fragment.id,
        ...(phase?.matchedSpan ? {matchedCalendarSpan:phase.matchedSpan} : {}),
        ...(phase?.stage === 'before' && phase.startLabel ? {eventPreviewDate:phase.startLabel} : {}),
        ...(effective.custom ? { textOverride: { custom: true, slotKey: effective.slotKey, calendarSegmentId: effective.calendarSegmentId, baseChanged: effective.baseChanged } } : {}) });
      diagnostics.selected.push({ id: fragment.id, packageId: item.id, entityId: context.entityId, regionId: fragment.regionId,
        ...(evidence.genericFallback ? {genericFallback:true} : {}),
        attached: evidence.attached, regional: evidence.regional, keyword: evidence.keyword, calendar:evidence.calendar, matchMode:evidence.matchMode, overnightFromPreviousDay:evidence.overnightFromPreviousDay, ...(evidence.regionMatchNote ? { regionMatchNote: evidence.regionMatchNote } : {}),
        ...(phase?.label ? {phase:phase.label,phaseStage:phase.stage} : {}), ...(Number.isFinite(phase?.daysUntil) ? {daysUntil:phase.daysUntil} : {}),
        typeReference: evidence.attached && (fragment.categoryId === matchedCatId || library.categories[fragment.categoryId]?.nodeRole === 'place_type'),
        bindingIds: links.filter(b => b.enabled !== false).map(b => b.id) });
    }
  }
  for (const sourceId of supersededCalendarEvents(eligibleEvents,(eventStoryState || storyState).date,replacedEventIds)) {
    const id = eligibleEvents.get(sourceId);
    const item = packagesByFragment.get(id);
    if (!item) continue;
    picked.delete(item.id);
    bodyPlan?.delete(item.id);
    diagnostics.selected = diagnostics.selected.filter(row=>row.id!==id);
    for (const row of diagnostics.evaluated) if (row.id===id && (!row.reason || row.reason==='empty_body')) row.reason='alternate_version';
    diagnostics.skipped = diagnostics.skipped.filter(row => row.id!==id || row.reason!=='empty_body');
    diagnostics.skipped.push({id,reason:'alternate_version'});
  }
  function legacyAllowed(item) {
    if (library.isolatedBoard || item.layer !== 'TN' || item.materialFragmentId) return true;
    const appropriate = !diagnostics.contexts.length || diagnostics.contexts.some(c => regionIdsFor(c.climateRegionId).includes('metro'));
    const open = regionPath(library, 'metro').filter(r => r.id !== 'jp').every(r => settings.groups[materialRegionGroupId(r.id)] !== false);
    if (!appropriate || !open) diagnostics.legacyClimateSkipped.push({ id: item.id, reason: appropriate ? 'region_branch_off' : 'outside_legacy_metro_scope' });
    return appropriate && open;
  }
  return { packages: [...picked.values()], diagnostics, legacyAllowed };
}
