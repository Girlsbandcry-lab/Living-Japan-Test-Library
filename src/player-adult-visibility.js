import {isAdultPeerCategory,isAdultPlaceRow} from './adult-place-types.js';
export {isAdultPlaceRow} from './adult-place-types.js';
import { allowsAdultPlaces } from './peer-quota-profiles.js';
import { pointTypeIndex } from './metro-point-categories.js';
import { interfaceMode, directoryPreferences } from './ui-preferences.js';

const byTypeIndex = new WeakMap(), unrestricted = {
  showPlaces:true, regionFilter:undefined, acceptsPlace:()=>true, mapVisibility:value=>value,
};

// LJ-FINAL-ADULT-DIRECTORIES: filter by the registered place category before pagination or rendering.
export function playerAdultVisibility(ui) {
  const preferences = directoryPreferences(ui);
  if (interfaceMode(ui,preferences) !== 'simple') return unrestricted;
  const mode = preferences.adultPlacesMode || 'hidden';
  if (allowsAdultPlaces(mode, mode === 'night_open' ? ui.bridge.session?.runtime?.directoryStoryState?.() : null)) return unrestricted;
  const index = pointTypeIndex(ui.engine?.data);
  if (!byTypeIndex.has(index)) {
    const adultTypes = index.rows.filter(row=>isAdultPeerCategory(row.id,index));
    const adultTypeIds = adultTypes.filter(row=>!isAdultPeerCategory(row.id)).map(row=>row.id);
    const regionFilter = {hideAdultPlaces:true, adultTypeIds};
    const hidden = {...regionFilter, '风':false};
    byTypeIndex.set(index, {showPlaces:false, regionFilter, acceptsPlace:row=>!isAdultPlaceRow(row,adultTypeIds),
      mapVisibility:value=>({...value,...hidden})});
  }
  return byTypeIndex.get(index);
}
