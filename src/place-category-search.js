import { normalizeSearchText } from './search-text.js';
import { spatialPlaceTypeIndex } from './spatial-place-types.js';

// LJ-METRO-CATEGORY-SEARCH: explicit type queries read only the requested category's lists.
export function placeCategoryPath(row) {
  const path = (row.typePathIds || []).filter(id => !id.startsWith('layer:'));
  if (path.length) return path;
  if (row.typeId) return [row.typeId];
  const type = row.displayType || row.type;
  return type ? ['type:' + type] : [];
}

// LJ-R75-CATEGORY-SEARCH: 地图和地区以本板块当前分类为准，保留地区包的分类检索词。
export function placeCategoryChoices(index, current) {
  const spec = index?.canonicalPlaces;
  const base = spec?.categorySearchIndex?.categories || spec?.categories || [];
  if (!current) return base;
  const rows = new Map(base.map(item => [item.id, item]));
  for (const {id,name} of spatialPlaceTypeIndex(current).rows) {
    if (rows.get(id)?.name !== name) rows.set(id, {id,name});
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
    nameSurfaceVersion: 1, regionCode: part.regionCodes[0], typePathIds: part.typePathIds };
}
