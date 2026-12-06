import { IN_PLACE_TAXONOMY_V3, EX_PLACE_TAXONOMY_V3, resolveCanonicalTypeId, resolvePlaceTaxonomyNode } from './place-taxonomy-v3.js';

export const METRO_POINT_CATEGORIES = [...IN_PLACE_TAXONOMY_V3, ...EX_PLACE_TAXONOMY_V3]
  .map(({ id, name, parentId, layer, prefix, iconId }) => ({ id, label: name, parentId, layer, prefix, iconId }));

const byId = new Map(METRO_POINT_CATEGORIES.map(row => [row.id, row]));
const rootOf = row => row.parentId && byId.has(row.parentId) ? rootOf(byId.get(row.parentId)) : row;

export const METRO_POINT_GROUPS = METRO_POINT_CATEGORIES.filter(row => !row.parentId)
  .map(row => ({
    id: row.id,
    label: row.label,
    layer: row.layer,
    categoryIds: METRO_POINT_CATEGORIES.filter(child => rootOf(child).id === row.id).map(child => child.id),
  }));

export function normalizeMetroPointVisibility(value) {
  return Object.fromEntries(METRO_POINT_CATEGORIES.map(({ id }) => [id, value?.[id] !== false]));
}

export function metroPointCategoryIds(target) {
  const path = target?.typePathIds;
  if (Array.isArray(path) && ['layer:IN', 'layer:EX'].includes(path[0])) {
    for (let i = path.length - 1; i >= 1; i--) {
      const mapped = resolveCanonicalTypeId(path[i]);
      if (mapped && byId.has(mapped)) return [mapped];
    }
  }
  const direct = resolveCanonicalTypeId(target?.typeId || target?.materialTypeId);
  if (direct && byId.has(direct)) return [direct];
  return [];
}

export function metroMapPointAppearance(target) {
  const node = resolvePlaceTaxonomyNode(target);
  if (!node) return null;
  return { category: node.prefix, glyph: node.prefix, iconId: node.iconId };
}

export const metroMapPointGlyph = target => metroMapPointAppearance(target)?.glyph || null;
