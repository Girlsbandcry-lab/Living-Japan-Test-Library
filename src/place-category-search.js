import { spatialCategoryId } from './legacy-spatial-ids.js';
import { canonicalPlaceTypeNode, canonicalPlaceTypePath } from './place-taxonomy-v3.js';
import { normalizeSearchText } from './search-text.js';
import { spatialPlaceTypeIndex } from './spatial-place-types.js';

// LJ-METRO-CATEGORY-SEARCH: explicit type queries read only the requested category's lists.
export function placeCategoryPath(row, directory) {
  const path = (row.typePathIds || []).filter(id => !id.startsWith('layer:'));
  const id = spatialCategoryId(path.at(-1) || row.typeId || row.materialTypeId || row.classificationId);
  const current = directory?.get(id)?.pathIds;
  if (current) return current;
  if (path.length > 1) return path.map(spatialCategoryId);
  if (id) {
    const parents = canonicalPlaceTypePath(id);
    return parents.length ? parents : [id];
  }
  const type = row.displayType || row.type;
  return type ? ['type:' + type] : [];
}

// LJ-R75-CATEGORY-SEARCH: 地图和地区以本板块当前分类为准，保留地区包的分类检索词。
export function placeCategoryChoices(index, current) {
  const spec = index?.canonicalPlaces;
  const base = spec?.categorySearchIndex?.categories || spec?.categories || [];
  const rows = new Map();
  for (const item of base) {
    const id = spatialCategoryId(item.id);
    if (item.id !== id && rows.has(id)) continue;
    const parentId = spatialCategoryId(item.parentId);
    const label=canonicalPlaceTypeNode(id)?.name;
    if (label && label!==item.name) rows.set(id,{id,name:label,parentId});
    else rows.set(id, item.id === id && item.parentId === parentId ? item : {...item,id,...(parentId && {parentId})});
  }
  for (const {id,name,parentId,pathIds} of spatialPlaceTypeIndex(current).rows) {
    const previous = rows.get(id);
    const original = canonicalPlaceTypePath(id);
    const moved = original.length !== pathIds.length || pathIds.some((key,i) => original[i] !== key);
    if (previous?.name !== name || moved) {
      rows.set(id,{...(previous?.name === name && previous),id,name,parentId,...(moved && {pathIds})});
    }
  }
  return [...rows.values()];
}

export function suggestPlaceCategories(index, query, limit = 6, categories = placeCategoryChoices(index)) {
  const key = normalizeSearchText(query);
  if (!key) return [];
  return categories.map(row => {
    const name = normalizeSearchText(row.name);
    const terms = [name, ...(row.typeNames || []).map(normalizeSearchText)];
    const rank = name === key ? 0 : terms.includes(key) ? 1 : terms.some(term => term.startsWith(key)) ? 2 :
      terms.some(term => term.includes(key)) ? 3 : 4;
    return { id: row.id, name: row.name, rank };
  }).filter(row => row.rank < 4 && !row.id.startsWith('layer:'))
    .sort((a, b) => a.rank - b.rank || a.name.length - b.name.length || a.id.localeCompare(b.id)).slice(0, limit);
}

export function packCategoryItem(row, name) {
  const extra = {};
  for (const key of ['livingAreaRole', 'livingAreaBounds', 'displayAnchorCoordinates', 'categoryCode', 'subtype', 'packageIds', 'bodyStatus'])
    if (row[key] && row[key] !== 'empty' && (!Array.isArray(row[key]) || row[key].length)) extra[key] = row[key];
  return [row.id, name, row.displayType || row.type || '地点', row.kind, row.adminNodeId || null, row.coordinates || null, extra];
}

export function unpackCategoryItem(tuple, part) {
  const [id, name, type, kind, adminNodeId, coordinates, extra] = tuple;
  return { ...extra, id, name, type, displayType: type, kind, adminNodeId, coordinates,
    nameSurfaceVersion: 1, regionCode: part.regionCodes[0], typePathIds: part.typePathIds?.map(spatialCategoryId) };
}
