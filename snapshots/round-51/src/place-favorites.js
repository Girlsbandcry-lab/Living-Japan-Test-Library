import { canonicalPlaceContext, placeIdentityIds } from './place-identities.js';

// LJ-PLACE-FAVORITES-V13: supports built-in curated favorite inheritance + personal unfavorite overrides.
export function normalizeFavoritePlaceIds(value) {
  return Array.isArray(value) ? [...new Set(value.filter(id => typeof id === 'string' && id.trim()))] : [];
}

export function effectiveFavoritePlaceIds(settings = {}, data = {}) {
  // LJ-R40-DEFAULT-STARS: the current release owns built-ins; explicit personal additions and removals survive upgrades.
  const builtin = normalizeFavoritePlaceIds(
    data?.defaultSettings?.builtinFavoritePlaceIds ?? settings?.builtinFavoritePlaceIds ?? []
  );
  const manual = normalizeFavoritePlaceIds(settings?.favoritePlaceIds);
  const unfavorited = new Set(normalizeFavoritePlaceIds(settings?.unfavoritedPlaceIds));
  const merged = [];
  const seen = new Set();
  for (const id of [...manual, ...builtin]) {
    if (!id || seen.has(id) || unfavorited.has(id)) continue;
    seen.add(id);
    merged.push(id);
  }
  return merged;
}

export function toggleFavoriteInSettings(draftSettings = {}, entity, data = {}) {
  const targetId = favoritePlaceId(entity, data);
  if (!targetId) return draftSettings;
  const identitySet = new Set([targetId, ...placeIdentityIds(entity, data)]);
  const currentEffective = effectiveFavoritePlaceIds(draftSettings, data);
  const currentlyMarked = isFavoritePlace(entity, currentEffective, data);
  const manual = normalizeFavoritePlaceIds(draftSettings.favoritePlaceIds);
  const unfavorited = normalizeFavoritePlaceIds(draftSettings.unfavoritedPlaceIds);
  const builtinSet = new Set(normalizeFavoritePlaceIds(data?.defaultSettings?.builtinFavoritePlaceIds));

  if (currentlyMarked) {
    draftSettings.favoritePlaceIds = manual.filter(id => !identitySet.has(id));
    const toMute = [...identitySet].filter(id => builtinSet.has(id));
    draftSettings.unfavoritedPlaceIds = [...new Set([...unfavorited, ...(toMute.length ? toMute : [targetId])])];
  } else {
    draftSettings.unfavoritedPlaceIds = unfavorited.filter(id => !identitySet.has(id));
    draftSettings.favoritePlaceIds = [...new Set([...manual, targetId])];
  }
  return draftSettings;
}

export function favoritePlaceId(entity, data = {}) {
  const value = typeof entity === 'string' ? { id: entity } : entity;
  return canonicalPlaceContext(value, data)?.id || value?.id || '';
}

export function isFavoritePlace(entity, ids, data = {}) {
  const favorites = ids instanceof Set ? ids : new Set(normalizeFavoritePlaceIds(ids));
  return favorites.has(favoritePlaceId(entity, data)) || placeIdentityIds(entity, data).some(id => favorites.has(id));
}
