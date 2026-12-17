import { canonicalPlaceTypeNode, canonicalPlaceTypePath } from './place-taxonomy-v3.js';
import { spatialBadgeId } from './spatial-category-badge.js';

const emptyCategories = Object.freeze({});
const placeIndexes = new WeakMap(), tagIndexes = new WeakMap();

// LJ-R62-BELT: keep the classification for management, never group an area under a venue caption.
export const isLivingBeltType = id => canonicalPlaceTypePath(id)[0] === 'EX_C000001';

// LJ-QUEUE-2.2: derive every spatial view from the same board's current category snapshot.
export function spatialPlaceTypeIndex(categories) {
  return spatialIndex(categories,false);
}

// LJ-R62-STREETSCAPE: material tags share inheritance rules, never the location picker.
export function spatialMaterialCategory(categories,id) {
  return spatialIndex(categories,categories?.[id]?.nodeRole === 'material_tag').byId.get(id);
}

// LJ-PILOT-LEAF-TAG · 保留交换资料中的原签，原为末端的官方细类升为目录时仍随上级。
export function spatialDefaultExpansionTag(node) {
  const tag = node?.defaultExpansionTag;
  if (!tag) return '';
  const original = canonicalPlaceTypeNode(node.id);
  // null 表示原末端继续继承，空串表示普通未设签的目录可用自己的名称。
  return original?.isLeaf && original.defaultExpansionTag === tag ? null : tag;
}

// LJ-PILOT-TAG · 自建目录没有专用签时，目录名就是下级末梢沿用的签。
export function inheritedTagSource(parent, leaf, defaultTag) {
  if (!parent?.effectiveExpansionTag) return null;
  if (parent.nodeRole === 'material_tag' && !parent.expansionTagSourceId) return null;
  if (leaf || defaultTag === null) return parent.expansionTagSourceId || parent.id;
  return parent.authoredExpansionTag || !defaultTag ? parent.expansionTagSourceId : null;
}

// LJ-PILOT-PRIORITY · 签名只管显示。沿用上级时保留本类预填词，自定（含空表）在本支替换。
export function spatialPriorityAvailable(node, parent) {
  return node.nodeRole !== 'material_tag' && !node.peerQuotaZero && !parent?.peerQuotaZero &&
    !node.isPrivatePlace && node.id !== 'EX_C000001' && !parent?.pathIds?.includes('EX_C000001');
}

export function spatialPriorityState(node, parent) {
  const eligible=spatialPriorityAvailable(node,parent);
  const inherited = eligible ? [...(parent?.priorityKeywordSources || [])] : [];
  if (eligible && node.defaultPriorityKeywords?.length) {
    inherited.push({id:node.id,keywords:node.defaultPriorityKeywords,builtin:true});
  }
  const own = eligible && Array.isArray(node.priorityKeywords);
  const sources = own ? [{id:node.id,keywords:node.priorityKeywords,builtin:false}] : inherited;
  const combined = rows => [...new Set(rows.flatMap(row=>row.keywords))];
  const inheritedPriorityKeywords = combined(inherited);
  return {priorityKeywordSources:sources, inheritedPriorityKeywordSources:inherited,
    inheritedPriorityKeywords, effectivePriorityKeywords:own ? combined(sources) : inheritedPriorityKeywords};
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
    const isBelt = pathIds.includes('EX_C000001');
    const spatialKind = node.spatialKind === 'folder' || parents.has(id) ? 'folder' : 'leaf';
    const ownTag = node.expansionTag?.trim();
    const defaultTag = spatialDefaultExpansionTag(node);
    const explicitTag = !isBelt && (ownTag || parent?.authoredExpansionTag);
    const inherited = !ownTag && inheritedTagSource(parent,spatialKind === 'leaf',defaultTag);
    const tagSourceId = isBelt ? null : inherited || (ownTag || defaultTag ? id : null);
    const tag = inherited ? parent.effectiveExpansionTag : ownTag || defaultTag;
    const prefix = node.prefix || node.categoryCode || parent?.prefix || node.layer;
    const standard = node.prefix && node.iconId && canonicalPlaceTypeNode(id);
    const row = {...node, ...spatialPriorityState(node,parent), id, name, label:name, parentId:parent?.id || null, level:pathIds.length,
      spatialKind, expansionTagSourceId:tagSourceId,
      authoredExpansionTag:explicitTag || '', effectiveExpansionTag:isBelt ? '' : tagSourceId ? tag : name,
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
  const byName = new Map(), duplicateNames = new Set();
  for (const row of rows) {
    if (!byName.has(row.name)) byName.set(row.name,row);
    else {
      duplicateNames.add(row.name);
      if (byName.get(row.name)?.effectiveExpansionTag !== row.effectiveExpansionTag) byName.set(row.name,null);
    }
  }
  const index = {rows,byId,byName,duplicateNames};
  indexes.set(categories,index);
  return index;
}
