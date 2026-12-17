import {matchesPlaceFragments,prepareSearchFields,tokenizeSearchQuery} from './search-text.js';
import {surfaceNameOf,registeredAliasesOf} from './place-surface-names.js';
import {compareNaturalPlaceName} from './place-ranking.js';
import {isAdultPlaceRow} from './adult-place-types.js';

// LJ-QUEUE-4.4: directory-only presentation, independent of map and search relevance.
function isContainer(row) {
  return Boolean(row.browseOnly || row.isNavigation || row.isAdministrative || row.type === '行政区' ||
    row.hasChildren || row.childCount || row.livingAreaRole || row.peer?.livingAreaRole);
}

export function matchesMemberName(row,term) {
  const tokens=Array.isArray(term) ? term : tokenizeSearchQuery(term);
  return matchesPlaceFragments(prepareSearchFields([surfaceNameOf(row),...registeredAliasesOf(row)]),tokens);
}

export function matchesRegionFilter(item, {oneLiner, packCodes, hideAdultPlaces, adultTypeIds, memberName} = {}, hasProse = false, allowDirectories = false) {
  if (hideAdultPlaces && isAdultPlaceRow(item, adultTypeIds)) return false;
  if (memberName && !matchesMemberName(item.entity || item,memberName)) return false;
  if (!oneLiner && !packCodes?.length) return true;
  const row = item.entity || item;
  const codes = (row.regionCodes || [row.regionCode]).filter(Boolean).map(String);
  if (packCodes?.length && codes.length && !codes.some(code => code === '00' || packCodes.includes(code))) return false;
  if (!oneLiner) return true;
  if (row.isAdministrative || row.isNavigation || row.browseOnly || row.type === '行政区') {
    return allowDirectories && Boolean(row.hasChildren || row.childCount);
  }
  return !hasProse && Boolean(row.hasSummary || row.summary?.trim() || row.peer?.summary?.trim());
}

export function regionOrderKey(row, {places, prose, favorites}, directFavorite) {
  return {starred: directFavorite, container: isContainer(row), name: row.name || row.label || row.id,
    heat: places + prose * 50 + favorites * 120};
}

export function compareRegionOrder(a, b, mode) {
  return Number(b.starred) - Number(a.starred) || Number(b.container) - Number(a.container) ||
    (mode === 'heat' ? b.heat - a.heat : 0) || compareNaturalPlaceName(a.name, b.name);
}
