import { JAPAN_SPATIAL_DIRECTORY } from '../data/materials/japan-spatial-directory.js';
import { BOARD_ADMIN_LEVELS, allowsBoardRegionContainers } from './board-region-containers.js';
import { placeTypeChoices } from './place-type-choices.js';
import { foldSemanticTree } from './semantic-place-tree.js';
import { checkedBadgeText } from './spatial-category-badge.js';
import { withBuiltinPriorityKeywords } from './generic-venue-intents.js';

export const spatialLayer = layer => layer === 'IN' || layer === 'EX';
export function workbenchMapId(draft) {
  return draft.packKind === 'standalone-board'
    ? (draft.standaloneMapId || (draft.mapId !== 'japan' && draft.mapId) || `${draft.authorId}-${draft.workId}`).slice(0,60)
    : draft.targetBoardId || draft.mapId || 'japan';
}

// A draft carries its empty folders and the paths it uses from its host board when published.
export function workbenchSpatialDescriptor(row) {
  const category = {id:row.id,name:row.name,layer:row.layer,nodeRole:row.nodeRole === 'material_tag' ? 'material_tag' : 'place_type'};
  if (row.parentId) category.parentId = row.parentId;
  for (const key of ['spatialKind','badgeText','expansionTag','defaultExpansionTag','headingMode','displayTitle','realmId']) {
    if (row[key] !== undefined) category[key] = row[key];
  }
  for (const key of ['activationKeywords','priorityKeywords','defaultPriorityKeywords']) {
    if (Array.isArray(row[key])) category[key] = [...row[key]];
  }
  for (const key of ['subjectConditions','subjectCalendar','transitionMinutes','timeWeights']) {
    if (row[key] !== undefined) category[key]=structuredClone(row[key]);
  }
  return category;
}
export function workbenchSpatialTree(draft = {}, bridge) {
  const mapId = workbenchMapId(draft);
  const hostId = bridge?.board?.id || bridge?.board?.mapId || 'japan';
  const live = hostId === mapId && (bridge?.session?.engine || bridge?.engine)?.data.materialLibrary?.categories;
  const board = live ? Object.values(live) : mapId === 'japan' ? JAPAN_SPATIAL_DIRECTORY.map(withBuiltinPriorityKeywords) : [];
  const categories = new Map();
  for (const row of board) if (spatialLayer(row.layer)) categories.set(row.id,row);
  for (const row of draft.workbenchCategories || []) if (spatialLayer(row.layer)) {
    const inherited=categories.get(row.id);
    if (!live || !inherited || row.id.startsWith(`wb:${draft.authorId}/${draft.workId}/`)) categories.set(row.id,{...inherited,...row});
  }
  // Unnumbered paths in older drafts describe place types. Only an explicit material ID selects a tag.
  const rows = new Map([...categories].filter(([,row])=>row.nodeRole !== 'material_tag'));
  const paths = new Map([...rows.values()].map(row=>[JSON.stringify([row.layer,row.parentId || '',row.name]),row.id]));
  const materialIds = new Map();
  for (const item of draft.workbenchMaterials || []) {
    if (!spatialLayer(item.ch)) continue;
    if (item.categoryId && categories.get(item.categoryId)?.layer === item.ch) {
      materialIds.set(item, item.categoryId);
      continue;
    }
    // Existing author drafts store a human-readable path instead of category identifiers.
    const names = String(item.branch || '本包通用支系').split(/\s*[／/>＞›]\s*/u).map(s=>s.trim()).filter(Boolean);
    let parentId = '';
    const path = [];
    for (const name of names) {
      path.push(encodeURIComponent(name));
      const key = JSON.stringify([item.ch,parentId,name]);
      let id = paths.get(key);
      if (!id) {
        id = `wb:${draft.authorId}/${draft.workId}/${item.ch}/${path.join('/')}`;
        const row = workbenchSpatialDescriptor({id,name,layer:item.ch,parentId});
        rows.set(id,row);
        categories.set(id,row);
        paths.set(key,id);
      }
      parentId = id;
    }
    if (parentId) materialIds.set(item,parentId);
  }
  return {rows,categories,materialIds};
}

export function workbenchTypeChoices(draft = {}, bridge) {
  const {rows} = workbenchSpatialTree(draft,bridge);
  const choices = placeTypeChoices([...rows.values()]);
  return allowsBoardRegionContainers(draft) ? choices.concat(placeTypeChoices(BOARD_ADMIN_LEVELS)) : choices;
}

export function workbenchTypeDirectory(rows) {
  const choices = placeTypeChoices([...rows.values()]);
  return foldSemanticTree(choices.map(row => ({segments:[row.layer === 'IN' ? '场馆与店铺' : '街区与户外',
    ...row.pathNames.map((name,index)=>name+' ['+row.pathIds[index]+']')]})));
}

export function requestsPlaceTypes(taskKind, userMessage = '') {
  return taskKind === 'place-batch' || taskKind === 'tree-pack' || taskKind==='general-mat' ||
    /(?:地点|点位|场馆|店铺|业态)[^。！？\n]{0,8}(?:分类|类别)|(?:分类|类别)[^。！？\n]{0,6}(?:地点|点位|场馆|店铺|业态)/u.test(userMessage);
}

export const needsWorkbenchTypeDirectory = row => row.kind==='PLACE' || row.kind==='MAT' && !['TN','EV'].includes(row.channel);

export function recordWorkbenchType(draft, id, rows) {
  const directory = draft.workbenchCategories ||= [];
  const known = new Set(directory.map(row=>row.id));
  const path = [];
  for (let row=rows.get(id); row && !known.has(row.id); row=rows.get(row.parentId)) {
    known.add(row.id);
    path.unshift(workbenchSpatialDescriptor(row));
  }
  directory.push(...path);
}

export function createWorkbenchCategory(draft, {name,layer,parentId,badgeText,expansionTag}, bridge) {
  const {rows} = workbenchSpatialTree(draft,bridge);
  const label = name.trim();
  if (!label || !spatialLayer(layer)) throw Error('请填写空间分类的名称和通道。');
  if (parentId && rows.get(parentId)?.layer !== layer) throw Error('上级分类已变更，请重新选择。');
  if ([...rows.values()].some(row=>row.layer===layer && (row.parentId || '')===(parentId || '') && row.name===label)) throw Error('该目录下已有同名分类。');
  const id = `wb:${draft.authorId}/${draft.workId}/${crypto.randomUUID()}`;
  const row = workbenchSpatialDescriptor({id,name:label,parentId,layer,...(expansionTag?.trim() && {expansionTag:expansionTag.trim()}),
    ...(!parentId && badgeText && {badgeText:checkedBadgeText(badgeText)})});
  rows.set(id,row);
  recordWorkbenchType(draft,id,rows);
  return row;
}
