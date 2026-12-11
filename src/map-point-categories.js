import {isAdultPlaceRow} from './adult-place-types.js';
import { METRO_POINT_CATEGORIES, metroPointCategoryIds, pointSpatialType } from './metro-point-categories.js';
import { MAP_POINT_CATEGORIES_V3, MAP_POINT_GROUPS_V3, resolvePlaceTaxonomyNode } from './place-taxonomy-v3.js';

// LJ-MAP-POINT-CATEGORIES-V3: 46 pure single-Kanji prefixes & 10 map filter groups.
export const MAP_POINT_CATEGORIES = MAP_POINT_CATEGORIES_V3.map(({ id, label }) => ({ id, label }));
export const MAP_POINT_GROUPS = MAP_POINT_GROUPS_V3.map(({ id, label, categoryIds }) => ({ id, label, categoryIds: [...categoryIds] }));

const categoryIds = new Set(MAP_POINT_CATEGORIES.map(category => category.id));
const metroById = new Map(METRO_POINT_CATEGORIES.map(row => [row.id, row]));
const typesOf = target => String(target?.type || '').split('／').map(type => type.trim()).filter(Boolean);
const isRail = (target, types) => target?.kind === 'station' || Boolean(target?.officialRail) || types.includes('车站') || ['train_station', 'light_rail_and_subway_station'].includes(target?.subtype);

export function normalizeMapPointVisibility(value, index) {
  const visibility = {...value};
  for (const {id} of MAP_POINT_CATEGORIES) visibility[id] = value?.[id] !== false;
  if (index) for (const row of index.rows) {
    if (row.standardId === row.id) continue;
    const inherited = row.pathIds.findLast(id => Object.hasOwn(value || {},id));
    visibility[row.id] = value?.[inherited] !== false && value?.[row.prefix] !== false;
  }
  return visibility;
}

export function setMapPointVisibility(value,ids,shown,index) {
  const next={...value};
  for (const id of ids) next[id]=shown;
  for (const id of ids) {
    const row=index?.byId.get(id);
    if (!row || row.standardId===id || !row.parentId) continue;
    const ancestor=row.pathIds.slice(0,-1).findLast(key=>Object.hasOwn(next,key));
    if ((next[ancestor] !== false)===shown) delete next[id];
  }
  return next;
}

export function mapPointCategoryIds(target, index) {
  const types = typesOf(target);
  if (isRail(target, types)) return [];
  const live = pointSpatialType(target,index);
  if (live) return [live.prefix,live.id];
  const metroIds = metroPointCategoryIds(target);
  if (metroIds.length) {
    const node = metroById.get(metroIds[0]);
    return node?.prefix && categoryIds.has(node.prefix) ? [node.prefix, ...metroIds] : metroIds;
  }
  const resolved = resolvePlaceTaxonomyNode(target);
  if (resolved?.prefix && categoryIds.has(resolved.prefix)) return [resolved.prefix];
  if (categoryIds.has(target?.categoryCode)) return [target.categoryCode];
  return ['建'];
}

export function isMapPointVisible(target, visibility, index) {
  if (visibility?.hideAdultPlaces && isAdultPlaceRow(target,visibility.adultTypeIds)) return false;
  const explicit = target?.typeId || target?.materialTypeId || target?.classificationId || target?.typePathIds?.at(-1);
  // The map worker receives resolved switches, without a second copy of the board's tree.
  if (explicit && !metroById.has(explicit) && Object.hasOwn(visibility || {},explicit) && !isRail(target,typesOf(target))) return visibility[explicit] !== false;
  return mapPointCategoryIds(target,index).every(id => visibility?.[id] !== false);
}
