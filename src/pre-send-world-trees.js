import { categoryPath, cleanMaterialDisplayTitle, materialRegionPath, materialCategoryControls, materialLayerGroupId, materialPackageId } from './material-library.js';
import { isSharedMaterialId } from './material-identifiers.js';
import { isHiddenPlace } from './place-hidden.js';
import { placeIntroduction, shortPlaceIntroduction } from './place-metadata.js';
import { directSpaceParentIds, surfaceNameOf } from './place-surface-names.js';
import { isFloorSection } from './place-expansion-options.js';
import { foldSemanticTree } from './semantic-place-tree.js';
import {buildEnvironmentSubjects} from './environment-material-subjects.js';
import {TN_NINE_TIER_ORDER, tnWakeMode} from './tn-auto-regional.js';
import {createAdultMaterialAccess} from './material-adult-access.js';
export {semanticFocusRegion} from './pre-send-material-focus.js';
import {boardCalendarContext,calendarWorkKey,realmMaterialVisible} from './world-calendar.js';

const indexes = new WeakMap();
const japanEnvironment = new Set(TN_NINE_TIER_ORDER.flat());

export function usesStageSemanticCalendar(data = {}, realm) {
  if (realm) return realm.calendarBase === 'free' || Boolean(realm.calendarSpec);
  return data.workCalendarBase ? data.workCalendarBase === 'free' : data.boardCalendarMode === 'stage';
}

// LJ-3.2-WORLD-TREES: keep only names and active source identities across the runtime boundary.
export function semanticWorkDirectory(board, composed) {
  if (!board) return null;
  const files = [board.mapFile, ...(board.works || (board.work ? [board.work] : []))].filter(Boolean);
  const works = new Map();
  const calendar = boardCalendarContext(board,[]);
  for (const file of files) {
    const scope=file===board.mapFile ? calendar.board : calendar.works[calendarWorkKey(file)];
    if (scope.calendarBase !== 'free') continue;
    const keys = [file.workId, file.workId + '-materials'].map(id => JSON.stringify([file.authorId, id]));
    works.set(keys[0], {keys,realmId:scope.realmId});
  }
  if (!works.size) return null;
  const placeIds = (composed?.places || []).filter(row => row.sourceCalendarBase === 'free').map(row => row.id);
  return {works:[...works.values()], placeIds};
}

// LJ-QUEUE33-SUBJECT-DIRECTORY: only adopted prose can be selected by the model and resolved locally.
function hasCivilDate(fragment) {
  const {calendar, conditions = {}, eventPreview} = fragment;
  return Boolean(calendar?.start || calendar?.additionalDates?.length ||
    (!eventPreview?.planning?.floatingSession && eventPreview?.planning?.dates?.length) ||
    conditions.startDate || conditions.endDate || conditions.months?.length || conditions.daysOfMonth?.length || conditions.monthParts?.length);
}

const ordinaryWeather = new Set(['clear','cloudy','breeze','rain','rainstorm','light_rain','steady_rain','heavy_rain',
  'snow','light_snow','heavy_snow','snow_cover','typhoon_approach','typhoon','post_typhoon','strong_wind','not_raining']);

function materialIndex(data,realm,focusRegion) {
  const free = usesStageSemanticCalendar(data,realm);
  const calendarDriven = !free || Boolean(realm?.calendarSpec?.months?.length);
  const nativeStage = free && data.isolatedBoardRuntime && !data.workCalendarBase;
  const library = data.materialLibrary;
  if (!library?.fragments) return [];
  const works = data.semanticWorkDirectory?.works || [];
  const workRealms = new Map(works.flatMap(work => work.keys.map(key=>[key,work.realmId])));
  const weather = new Set([...ordinaryWeather,...(realm?.calendarSpec?.customWeathers || []).flatMap(w=>[w.id,w.name,...(w.aliases || [])])]);
  const focusPath = library.regions?.[focusRegion] ? materialRegionPath(library,focusRegion).map(region=>region.id) : [];
  const territory = new Set(['@any',...focusPath,...(realm?.isolationRegionIds || [])]);
  const belongs = (fragment,category) => {
    const key = fragment.semanticWorkKey || category.semanticWorkKey;
    const owner = category.realmId || workRealms.get(key);
    const activeRealm = realm || (!free && {realmId:'gregorian'});
    if (activeRealm && !realmMaterialVisible(activeRealm,fragment,{realmId:owner})) return false;
    if (!free) return !key || workRealms.get(key)===realm?.realmId;
    if (fragment.officialJapanEvent || fragment.officialEventSourceId) return false;
    if (key) return workRealms.has(key);
    return nativeStage || (data.isolatedBoardRuntime || realm) && !fragment.builtin && !isSharedMaterialId(fragment.id) ||
      Boolean(realm && (owner === realm.realmId || fragment.realmId === realm.realmId || realm.isolationRegionIds?.includes(fragment.regionId)));
  };
  const subjects = buildEnvironmentSubjects(data);
  const hasSubject = new Set(subjects.map(subject=>subject.categoryId));
  const rows = [];
  for (const {name:sourceName,layer,categoryId,regionId,base,slices} of subjects) {
    if (!territory.has(regionId || '@any')) continue;
    const path = categoryPath(library,categoryId), category = path.at(-1);
    if (path.some(part=>part.semanticEmission==='skip')) continue;
    const subjectOnly = path.some(part=>part.semanticEmission==='subject_only');
    const scriptedTn = layer==='TN' && calendarDriven && !subjectOnly;
    if (scriptedTn && japanEnvironment.has(category.canonicalId || category.id)) continue;
    const regional = scriptedTn && tnWakeMode(category,regionId,focusPath)==='auto_regional';
    const fragments = [base,...slices.map(slice=>slice.fragment)].filter(fragment=>fragment && !fragment.pendingCondition &&
      belongs(fragment,category) && !(regional && (fragment.conditions?.weatherTypes || []).every(type=>weather.has(type))));
    if (!fragments.length) continue;
    const controls = materialCategoryControls(library,category,regionId,path);
    if (layer==='TN' && focusRegion && focusRegion!==regionId) controls.push(...materialCategoryControls(library,category,focusRegion,path));
    const name = cleanMaterialDisplayTitle(sourceName);
    if (!name) continue;
    const parents = path.filter(part=>part.semanticEmission!=='flatten' && (hasSubject.has(part.id) || part.activationKeywords?.length))
      .map(part=>cleanMaterialDisplayTitle(part.name)).filter(label=>label && label!==name);
    const segments = [...parents,name];
    rows.push({layer,name,segments,controls,category,fragments,dated:layer==='EV' && calendarDriven});
  }
  return rows;
}

function compactMaterials(index, data, settings, context) {
  const allowed = createAdultMaterialAccess(data,settings,context);
  const byLayer = {TN:[],EV:[]}, included = [];
  for (const row of index.materialRows) {
    const {layer,controls,category} = row;
    if (settings.layers?.[layer]===false || settings.groups?.[materialLayerGroupId(layer)]===false ||
        controls.some(key=>settings.groups?.[key]===false)) continue;
    const fragments = row.fragments.filter(fragment=>(settings.packages?.[materialPackageId(fragment.id)] ?? fragment.defaultEnabled)!==false &&
      allowed(fragment,category));
    if (!fragments.length || row.dated && fragments.some(hasCivilDate)) continue;
    byLayer[layer].push({...row,fragments});
    for (const fragment of fragments) included.push(fragment.id);
  }
  const key = JSON.stringify(included);
  if (key===index.materialKey) return index.folded;
  function localIds(rows) {
    const ids = new Map();
    for (const {name,fragments} of rows) {
      if (!ids.has(name)) ids.set(name,[]);
      for (const fragment of fragments) ids.get(name).push(fragment.id);
    }
    return ids;
  }
  index.materialKey = key;
  index.folded = {seasonWeather:foldSemanticTree(byLayer.TN),eventList:foldSemanticTree(byLayer.EV),
    environmentIdsByTitle:localIds(byLayer.TN),eventIdsByTitle:localIds(byLayer.EV)};
  return index.folded;
}

function spatialRows(data, hidden, realm) {
  const contexts = data.canonicalPlaceContexts?.rows || {};
  const admin = data.canonicalPlaceContexts?.adminNodes || {};
  const free = usesStageSemanticCalendar(data,realm);
  const rows = [], selected = new Map(), stageParents = new Map();
  if (free) {
    const ids = data.semanticWorkDirectory?.placeIds ?? (data.isolatedBoardRuntime && !data.workCalendarBase ? Object.keys(contexts) : []);
    for (const id of ids) {
      if (contexts[id]) selected.set(id, contexts[id]);
    }
  } else {
    for (const stage of data.fictionalStages || []) {
      for (const root of stage.roots) {
        for (const node of [root, ...(root.children || [])]) {
          const row = contexts[node.id] || node;
          if (isFloorSection(row) || row.kind === 'facility_section' || /^(?:地下室|地下仓库|地下车库)$/u.test(surfaceNameOf(row))) continue;
          selected.set(node.id, row);
          if (node !== root) stageParents.set(node.id, root.id);
        }
      }
    }
  }
  const seenParent = new Set(), parentFor = row => row.parentId || directSpaceParentIds(row)[0] ||
    (row.parents?.[0]?.id ?? row.parents?.[0]) || stageParents.get(row.id);
  for (const row of selected.values()) seenParent.add(parentFor(row));
  const samples = new Map();
  for (const [placeId, row] of selected) {
    if (!surfaceNameOf(row) || (hidden.size && isHiddenPlace(row, hidden, data))) continue;
    const chain = [], visited = new Set();
    for (let part = row; part && !visited.has(part.id); part = contexts[parentFor(part)] || selected.get(parentFor(part))) {
      visited.add(part.id);
      if (!part.isNavigation && !(hidden.size && isHiddenPlace(part, hidden, data))) chain.unshift(part);
    }
    const names = [];
    const address = chain[0]?.adminNodes?.length ? chain[0].adminNodes :
      row.adminNodes?.length ? row.adminNodes : (row.adminPath || []).map(node => typeof node === 'string' ? admin[node] : node).filter(Boolean);
    for (const part of [...address, ...chain]) {
      const name = surfaceNameOf(part);
      if (name && part.kind !== 'country' && !names.includes(name) && !hidden.has(part.id)) names.push(name);
    }
    let description = shortPlaceIntroduction(placeIntroduction(row, data) || row.introduction);
    if (free && description && !seenParent.has(placeId)) {
      const parent = parentFor(row) || '';
      const count = samples.get(parent) || 0;
      if (count >= 2) description = '';
      samples.set(parent, count + 1);
    }
    rows.push({placeId, segments:names, ...(!free || row.fictionalStageBoost ? {fictionalStageBoost:true} : {}), ...(description ? {description} : {})});
  }
  return rows;
}

export function buildSemanticWorldTrees(data = {}, settings = {}, realm,focusRegion,context = {}) {
  let index = indexes.get(data);
  const scopeKey=JSON.stringify([realm?.realmId,realm?.calendarBase,realm?.calendarSpec,realm?.isolateParentUniversal,realm?.isolationRegionIds,focusRegion]);
  if (!index || index.scopeKey!==scopeKey) {
    index = {scopeKey,materialRows:materialIndex(data,realm,focusRegion)};
    indexes.set(data, index);
  }
  const hidden = settings.hiddenPlaceIds || [];
  const spatialKey = JSON.stringify(hidden);
  if (index.spatialKey !== spatialKey) {
    index.spaceRows = spatialRows(data, new Set(hidden),realm);
    index.spatialKey = spatialKey;
  }
  return {...compactMaterials(index,data,settings,context), spaceRows:index.spaceRows};
}
