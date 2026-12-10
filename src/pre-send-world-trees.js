import { categoryPath, inferClimateRegion, materialCategoryControls, materialLayerGroupId, materialPackageId } from './material-library.js';
import { isSharedMaterialId } from './material-identifiers.js';
import { isHiddenPlace } from './place-hidden.js';
import { placeIntroduction, shortPlaceIntroduction } from './place-metadata.js';
import { directSpaceParentIds, surfaceNameOf } from './place-surface-names.js';
import { isFloorSection } from './place-expansion-options.js';
import { foldSemanticTree } from './semantic-place-tree.js';
import {scenePlaceReader} from './story-realm-scene.js';
import {boardCalendarContext,calendarWorkKey,realmMaterialVisible} from './world-calendar.js';

const indexes = new WeakMap();
const isSemanticLayer = layer => layer === 'TN' || layer === 'EV';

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
    const headers = (file.workbenchMaterials || []).filter(row => isSemanticLayer(row.ch || 'TN'))
      .map(({ch, branch, title}) => ({layer:ch || 'TN', branch, title}));
    works.set(keys[0], {keys, headers,realmId:scope.realmId});
  }
  if (!works.size) return null;
  const placeIds = (composed?.places || []).filter(row => row.sourceCalendarBase === 'free').map(row => row.id);
  return {works:[...works.values()], placeIds};
}

function hasCivilDate(fragment) {
  const c = fragment.conditions || {};
  return Boolean(fragment.calendar || c.startDate || c.endDate || c.months?.length ||
    c.daysOfMonth?.length || c.monthParts?.length);
}

function hasActualEntry(fragment, data) {
  if (!fragment.ownBody) return true;
  const text = data.materialTextRecords?.['P/' + materialPackageId(fragment.id)]?.body;
  return typeof text === 'string' ? Boolean(text.trim()) : Boolean(fragment.body?.trim() || fragment.sharedBodyRef?.hasText);
}

export function semanticFocusRegion(data, {mapPlaceId, playerText, lastLocation} = {}) {
  const library=data.materialLibrary;
  if (!library) return null;
  const place=scenePlaceReader(data);
  const focus=(mapPlaceId && (data.canonicalPlaceContexts?.rows?.[mapPlaceId] || library.places?.[mapPlaceId] ||
      library.regions?.[mapPlaceId] || data.worldCalendarContext?.places?.[mapPlaceId])) ||
    (playerText && place({text:playerText,source:'current_user'})) ||
    (lastLocation && place({text:'Location：'+lastLocation}));
  return focus && (library.regions?.[focus.id] ? focus.id : inferClimateRegion(focus,library,data));
}

function materialIndex(data,realm,focusRegion) {
  const free = usesStageSemanticCalendar(data,realm);
  const nativeStage = free && data.isolatedBoardRuntime && !data.workCalendarBase;
  const library = data.materialLibrary || {};
  const categories = library.categories || {};
  const works = data.semanticWorkDirectory?.works || [];
  const accepted = new Set(works.flatMap(work => work.keys));
  const workRealms = new Map(works.flatMap(work => work.keys.map(key=>[key,work.realmId])));
  const present = new Set(), rows = [];
  const isFreeMaterial = entry => entry.semanticWorkKey ? accepted.has(entry.semanticWorkKey) :
    nativeStage || data.isolatedBoardRuntime && !isSharedMaterialId(entry.id) ||
      realm && (entry.realmId === realm.realmId || realm.isolationRegionIds?.includes(entry.regionId));
  function register(layer, names, controls = [], fragment, category = {}) {
    if (realm && !realmMaterialVisible(realm,fragment,{realmId:category.realmId || workRealms.get(fragment?.semanticWorkKey || category.semanticWorkKey)})) return;
    const segments = names.filter((name, i) => name && name !== names[i-1]);
    if (segments.length) rows.push({layer, segments, controls, packageKey:fragment && materialPackageId(fragment.id),
      fragmentId:fragment?.id, enabled:fragment?.defaultEnabled !== false});
  }
  const paths = new Map();
  function ancestry(category) {
    if (!paths.has(category.id)) paths.set(category.id, categoryPath(library, category.id));
    return paths.get(category.id);
  }
  const represented = new Set();
  for (const fragment of Object.values(library.fragments || {})) {
    const category = categories[fragment.categoryId];
    if (!category || !fragment.title || !(category.layer === 'EV' || free && category.layer === 'TN')) continue;
    if (free) {
      if (fragment.officialJapanEvent || fragment.officialEventSourceId) {
        if (nativeStage) for (const part of ancestry(category)) represented.add(part.id);
        continue;
      }
      if (!(isFreeMaterial(fragment) || isFreeMaterial(category))) continue;
      present.add(fragment.semanticWorkKey || category.semanticWorkKey);
    } else if (hasCivilDate(fragment)) continue;
    if (!hasActualEntry(fragment, data)) continue;
    const path = ancestry(category);
    if (free) for (const part of path) represented.add(part.id);
    const labels = free ? path.map(part => part.name) : [path[0].name];
    const controls = materialCategoryControls(library,category,fragment.regionId,path);
    if (category.layer==='TN' && focusRegion && focusRegion!==fragment.regionId) controls.push(...materialCategoryControls(library,category,focusRegion,path));
    register(category.layer, [...labels, fragment.title], controls, fragment,category);
  }
  if (free) {
    // A directory with no prose still names a season or activity on its own board.
    for (const category of Object.values(categories)) {
      if (!isSemanticLayer(category.layer) || !isFreeMaterial(category)) continue;
      present.add(category.semanticWorkKey);
      if (represented.has(category.id)) continue;
      const path = ancestry(category);
      register(category.layer,path.map(part=>part.name),materialCategoryControls(library,category,focusRegion,path),undefined,category);
    }
    for (const work of works) {
      if (work.keys.some(key => present.has(key))) continue;
      for (const {layer, branch, title} of work.headers) {
        if (title && isSemanticLayer(layer)) register(layer, [...String(branch || '').split(/\s*[>＞／]\s*/u), title],[],undefined,work);
      }
    }
  }
  return rows;
}

function compactMaterials(index, settings) {
  const missing = [];
  for (const [i, row] of index.materialRows.entries()) {
    const {layer, packageKey, controls} = row;
    if (settings.layers?.[layer] === false || settings.groups?.[materialLayerGroupId(layer)] === false ||
        (settings.packages?.[packageKey] ?? row.enabled) === false || controls.some(key => settings.groups?.[key] === false)) missing.push(i);
  }
  const key = missing.join(',');
  if (key === index.materialKey) return index.folded;
  const omit = new Set(missing), byTag = {seasonWeather:[], eventList:[]};
  for (const [i, row] of index.materialRows.entries()) {
    if (omit.has(i)) continue;
    const target = row.layer === 'EV' ? byTag.eventList : byTag.seasonWeather;
    target.push(row);
  }
  index.materialKey = key;
  index.folded = Object.fromEntries(Object.entries(byTag).map(([tag, rows]) => [tag, foldSemanticTree(rows)]));
  const eventIdsByTitle = new Map();
  for (const row of byTag.eventList) {
    if (!row.fragmentId) continue;
    const title = row.segments.at(-1);
    if (!eventIdsByTitle.has(title)) eventIdsByTitle.set(title,[]);
    eventIdsByTitle.get(title).push(row.fragmentId);
  }
  index.folded.eventIdsByTitle = eventIdsByTitle;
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

export function buildSemanticWorldTrees(data = {}, settings = {}, realm,focusRegion) {
  let index = indexes.get(data);
  const scopeKey=JSON.stringify([realm?.realmId,realm?.calendarBase,realm?.isolateParentUniversal,realm?.isolationRegionIds,focusRegion]);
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
  return {...compactMaterials(index, settings), spaceRows:index.spaceRows};
}
