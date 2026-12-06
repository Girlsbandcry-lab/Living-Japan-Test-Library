import { METRO_POINT_CATEGORIES, metroPointCategoryIds } from './metro-point-categories.js';
import { MAP_POINT_CATEGORIES_V3, MAP_POINT_GROUPS_V3, resolvePlaceTaxonomyNode } from './place-taxonomy-v3.js';

// LJ-MAP-POINT-CATEGORIES-V3: 46 pure single-Kanji prefixes & 10 map filter groups.
export const MAP_POINT_CATEGORIES = MAP_POINT_CATEGORIES_V3.map(({ id, label }) => ({ id, label }));
export const MAP_POINT_GROUPS = MAP_POINT_GROUPS_V3.map(({ id, label, categoryIds }) => ({ id, label, categoryIds: [...categoryIds] }));

const categoryIds = new Set(MAP_POINT_CATEGORIES.map(category => category.id));
const metroById = new Map(METRO_POINT_CATEGORIES.map(row => [row.id, row]));
const typesOf = target => String(target?.type || '').split('／').map(type => type.trim()).filter(Boolean);
const isRail = (target, types) => target?.kind === 'station' || Boolean(target?.officialRail) || types.includes('车站') || ['train_station', 'light_rail_and_subway_station'].includes(target?.subtype);

export function normalizeMapPointVisibility(value) {
  return Object.fromEntries([
    ...MAP_POINT_CATEGORIES,
    ...METRO_POINT_CATEGORIES.filter(({ id }) => Object.hasOwn(value || {}, id)),
  ].map(({ id }) => [id, value?.[id] !== false]));
}

export function mapPointCategoryIds(target) {
  const types = typesOf(target);
  if (isRail(target, types)) return [];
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

export function isMapPointVisible(target, visibility) {
  return mapPointCategoryIds(target).every(id => visibility?.[id] !== false);
}
