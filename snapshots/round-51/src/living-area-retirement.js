// LJ-ZOMBIE-CLEANED-V13: retired living-area overrides baked into SDQ20261126.3 shards.
export function isRetiredLivingArea() { return false; }
export function createLivingAreaRetirement() { return { isRetired: () => false }; }
export function retireLivingAreaRuntime(data = {}) { return data; }
export const livingPlaceDisplayRepresentatives = [];
