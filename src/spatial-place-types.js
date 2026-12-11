import { canonicalPlaceTypeNode } from './place-taxonomy-v3.js';
import { spatialBadgeId } from './spatial-category-badge.js';

const emptyCategories = Object.freeze({});
const placeIndexes = new WeakMap(), tagIndexes = new WeakMap();

// LJ-R62-BELT: keep the classification for management, never group an area under a venue caption.
export const isLivingBeltType = id => typeof id === 'string' && (id === 'ex.living-belt' || id.startsWith('ex.living-belt.'));

// LJ-QUEUE-2.2: derive every spatial view from the same board's current category snapshot.
export function spatialPlaceTypeIndex(categories) {
  return spatialIndex(categories,false);
}

// LJ-R62-STREETSCAPE: material tags share inheritance rules, never the location picker.
export function spatialMaterialCategory(categories,id) {
  return spatialIndex(categories,categories?.[id]?.nodeRole === 'material_tag').byId.get(id);
}

function spatialIndex(categories, tagsOnly) {
  categories ||= emptyCategories;
  const indexes = tagsOnly ? tagIndexes : placeIndexes;
  if (indexes.has(categories)) return indexes.get(categories);
  const source = new Map(Object.values(categories)
    .filter(row => row && (row.layer === 'IN' || row.layer === 'EX') && (row.nodeRole === 'material_tag') === tagsOnly)
    .map(row => [row.id,row]));
  const byId = new Map(), visiting = new Set();
  const parents = new Set([...source.values()].map(row=>row.parentId));
  function resolve(id) {
    if (byId.has(id)) return byId.get(id);
    const node = source.get(id);
    if (!node || visiting.has(id)) return null;
    visiting.add(id);
    const parent = node.parentId ? resolve(node.parentId) : null;
    visiting.delete(id);
    if (node.parentId && (!parent || parent.layer !== node.layer)) return null;
    const name = node.name || node.label;
    if (!name) return null;
    const pathIds = [...(parent?.pathIds || []),id], pathNames = [...(parent?.pathNames || []),name];
    const isBelt = pathIds.some(isLivingBeltType);
    const explicitTag = !isBelt && (node.expansionTag?.trim() || parent?.authoredExpansionTag);
    const defaultTag = pathIds.map(key=>source.get(key)?.defaultExpansionTag).findLast(Boolean);
    const prefix = node.prefix || node.categoryCode || parent?.prefix || node.layer;
    const standard = node.prefix && node.iconId && canonicalPlaceTypeNode(id);
    const row = {...node, id, name, label:name, parentId:parent?.id || null, level:pathIds.length,
      spatialKind:node.spatialKind === 'folder' || parents.has(id) ? 'folder' : 'leaf',
      authoredExpansionTag:explicitTag || '', effectiveExpansionTag:isBelt ? '' : explicitTag || defaultTag || name,
      pathIds, pathNames, groupId:pathIds[0], groupLabel:pathNames[0],
      middleId:pathIds.length > 2 ? pathIds.at(-2) : null, middleLabel:pathIds.length > 2 ? pathNames.at(-2) : null,
      prefix, categoryCode:prefix, iconId:node.iconId || parent?.iconId || spatialBadgeId(id,name,node.badgeText,node.layer),
      standardId:standard ? id : parent?.standardId || null,
      isPrivatePlace:Boolean(node.isPrivatePlace || parent?.isPrivatePlace),
      peerQuotaZero:Boolean(node.peerQuotaZero || parent?.peerQuotaZero || node.isPrivatePlace || parent?.isPrivatePlace)};
    byId.set(id,row);
    return row;
  }
  const rows = [...source.keys()].map(resolve).filter(Boolean);
  // Older points sometimes carry the formal category name without its ID.
  const byName = new Map();
  for (const row of rows) {
    if (!byName.has(row.name)) byName.set(row.name,row);
    else if (byName.get(row.name)?.effectiveExpansionTag !== row.effectiveExpansionTag) byName.set(row.name,null);
  }
  const index = {rows,byId,byName};
  indexes.set(categories,index);
  return index;
}
