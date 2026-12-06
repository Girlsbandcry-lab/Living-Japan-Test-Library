import { normalizeSearchText } from './search-text.js';

// LJ-METRO-CATEGORY-SEARCH: explicit type queries read only the requested category's lists.
export function placeCategoryPath(row) {
  const path = (row.typePathIds || []).filter(id => !id.startsWith('layer:'));
  if (path.length) return path;
  const type = row.displayType || row.type;
  return type ? ['type:' + type] : [];
}

export function suggestPlaceCategories(index, query, limit = 6) {
  const key = normalizeSearchText(query);
  if (!key) return [];
  const spec = index?.canonicalPlaces;
  const categories = spec?.categorySearchIndex?.categories || spec?.categories || [];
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
