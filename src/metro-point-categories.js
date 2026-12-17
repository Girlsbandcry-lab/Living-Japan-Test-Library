import { IN_PLACE_TAXONOMY_V3, EX_PLACE_TAXONOMY_V3, resolveCanonicalTypeId, resolvePlaceTaxonomyNode } from './place-taxonomy-v3.js';
import { spatialPlaceTypeIndex } from './spatial-place-types.js';

export function pointTypeIndex(data) {
  return spatialPlaceTypeIndex(data?.materialLibrary?.categories ?? ((data?.isolatedBoardRuntime || data?.materialLibrary?.isolatedBoard) ? undefined : METRO_POINT_CATEGORIES));
}

export function pointSpatialType(target, index) {
  if (!index || !target) return null;
  const find = id => index.byId.get(id) || index.byId.get(resolveCanonicalTypeId(id));
  const direct = find(target.typeId) || find(target.materialTypeId) || find(target.classificationId) || find(target.peer?.materialTypeId);
  const path = target.typePathIds || target.peer?.typePathIds || [];
  for (let i = path.length - 1; i >= 0; i--) {
    const type = find(path[i]);
    if (type && (!direct || type.pathIds.includes(direct.id))) return type;
  }
  return direct || null;
}

export const METRO_POINT_CATEGORIES = [...IN_PLACE_TAXONOMY_V3, ...EX_PLACE_TAXONOMY_V3]
  .map(({ name, ...node }) => ({ ...node, label: name }));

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
  const explicit = resolveCanonicalTypeId(target?.typeId);
  if (explicit && byId.has(explicit)) return [explicit];
  const path = target?.typePathIds;
  if (Array.isArray(path) && ['layer:IN', 'layer:EX'].includes(path[0])) {
    for (let i = path.length - 1; i >= 1; i--) {
      const mapped = resolveCanonicalTypeId(path[i]);
      if (mapped && byId.has(mapped)) return [mapped];
    }
  }
  const direct = resolveCanonicalTypeId(target?.typeId || target?.materialTypeId);
  if (direct && byId.has(direct)) return [direct];
  if (target?.kind === 'station' || target?.officialRail) return ['IN_C000345'];
  return [];
}

export function metroMapPointAppearance(target, index) {
  const node = pointSpatialType(target,index) || resolvePlaceTaxonomyNode(target);
  if (!node) return null;
  return { category: node.prefix, glyph: node.prefix, iconId: node.iconId };
}

export const metroMapPointGlyph = target => metroMapPointAppearance(target)?.glyph || null;
