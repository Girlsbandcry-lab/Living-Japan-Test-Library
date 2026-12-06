// LJ-ZOMBIE-CLEANED-V13: display representatives unified in SDQ20261126.3 shards.
export const secondaryDisplayDetailPaths = [];
export const hiddenAggregateDisplayIds = [];
export const displayRepresentativeId = value => (typeof value === 'string' ? value : value?.id || '');
export const isSecondaryDisplayPoint = () => false;
export const isHiddenAggregateDisplayPoint = () => false;
export function augmentDisplayRepresentative(row) { return row; }
