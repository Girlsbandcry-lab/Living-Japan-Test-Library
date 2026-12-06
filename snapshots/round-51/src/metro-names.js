// LJ-ZOMBIE-CLEANED-V13: surface names are pre-cleaned directly in SDQ20261126.3 shards.
let metroNames = {};
export function installMetroNames(value = {}) { metroNames = value || {}; }
export function currentMetroNames() { return metroNames; }
export function applyMetroName(entity, names = metroNames) {
  if (!entity || entity.nameSurfaceVersion === 1) return entity;
  const mapped = names?.[entity.id];
  return mapped ? { ...entity, name: mapped } : entity;
}
export function metroEntityTitle(entity, title) {
  return title || entity?.name || entity?.label || '';
}
