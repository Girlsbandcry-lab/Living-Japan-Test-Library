// LJ-ZOMBIE-CLEANED-V13: lightweight v3 displayType presentation adapter.
export function metroPurposeType(entity) {
  if (!entity) return '';
  if (entity.kind === 'station' || entity.officialRail || entity.type === '车站') return '车站';
  return entity.displayType || entity.type || '';
}
export function presentMetroPurpose(entity) {
  if (!entity || typeof entity !== 'object') return entity;
  const nextType = metroPurposeType(entity);
  return nextType && nextType !== entity.type ? { ...entity, type: nextType } : entity;
}
export function applyMetroPurposeOverride(row) { return row; }
