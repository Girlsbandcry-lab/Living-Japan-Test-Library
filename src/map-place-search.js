import { GENERIC_VENUE_INTENTS } from './generic-venue-intents.js';
import { normalizeSearchText } from './search-text.js';
import { isMapPointVisible } from './map-point-categories.js';
import { isAdultPlaceRow } from './adult-place-types.js';

// LJ-MAP-WINDOW-20261215: the input must be a whole category term. Names and IDs retain board-wide lookup.
const categoriesByTerm = new Map();
for (const {categoryId,terms,nonPoiInterior} of GENERIC_VENUE_INTENTS) {
  if (nonPoiInterior) continue;
  for (const term of terms) {
    const key=normalizeSearchText(term);
    const types=categoriesByTerm.get(key) || new Set();
    types.add(categoryId);
    categoriesByTerm.set(key,types);
  }
}
// The umbrella includes pastry shops. Only the two café branches answer these everyday names.
for (const term of ['咖啡店','咖啡馆','咖啡厅']) categoriesByTerm.set(normalizeSearchText(term),new Set(['IN_C000058','IN_C000060']));

export function mapCategoryIds(query,categoryId,choices) {
  if (categoryId) return [categoryId];
  const key=normalizeSearchText(String(query || '').trim());
  if (!key) return [];
  const ids=new Set(categoriesByTerm.get(key));
  for (const item of choices || []) if (normalizeSearchText(item.name)===key) ids.add(item.id);
  return [...ids];
}

export function visiblePoint(x,y,bounds,view) {
  return x>=bounds[0] && x<bounds[2] && y>=bounds[1] && y<bounds[3] &&
    !view.obstacles?.some(([left,top,right,bottom])=>x>=left && x<=right && y>=top && y<=bottom);
}

export function mapPointAllowed(row,view,filter) {
  return !row.livingAreaRole && !(filter?.hideAdultPlaces && isAdultPlaceRow(row,filter.adultTypeIds))
    && isMapPointVisible(row,view.pointVisibility);
}
