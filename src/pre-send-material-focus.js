import { regionIdsForPlace } from './region-groups.js';
import { scenePlaceReader } from './story-realm-scene.js';
import { completePlaceNames } from './place-surface-names.js';
import { personalPlaceRecord } from './place-identities.js';
import { semanticDestinationText } from './structured-scene-fields.js';

// LJ-QUEUE-3.3-SCOPE: scope the menu to this turn's destination or the last confirmed scene.
export function semanticMaterialFocus(data, {mapPlaceId, mapDestination, playerText = '', lastLocation, castState = {}, catalog, seeds, mapPlace} = {}) {
  const places = data.canonicalPlaceContexts;
  const library = data.materialLibrary;
  const read = scenePlaceReader(data);
  const lookup = id => id && (places?.rows?.[id] || catalog?.get?.(id) || places?.adminNodes?.[id] ||
    library?.places?.[id] || library?.regions?.[id] || data.worldCalendarContext?.places?.[id]);
  const match = value => value && read({text:'Location：'+value});
  const destination = semanticDestinationText(playerText);
  const bare = playerText.trim();
  const named = match(destination || bare);
  const exact = row => row && completePlaceNames(row).some(name => name === bare);
  const arrived = destination ? named || seeds?.current?.find(row=>completePlaceNames(row).some(name=>destination.includes(name))) :
    exact(named) ? named : seeds?.current?.find(exact);
  const last = castState.hasMainStage !== false && castState.mainPlace;
  const picked = mapPlace || lookup(mapPlaceId) || seeds?.current?.find(row=>row.id===mapPlaceId) || match(mapDestination) ||
    (mapDestination && seeds?.current?.find(row=>completePlaceNames(row).some(name=>mapDestination.includes(name))));
  const focus = picked || arrived || match(lastLocation) || seeds?.previous?.[0] ||
    last || match(castState.hasMainStage !== false && (castState.fullStageLabel || castState.mainLocationLabel));
  const personal = focus && personalPlaceRecord(focus,data,'climateRegionId');
  // LJ-PILOT-FOCUS · 预选和正式取用都按这个地点实际加入的所有范围判断。
  const regionIds=focus && library && !library.regions?.[focus.id]
    ? regionIdsForPlace(data,personal ? {...focus,climateRegionId:personal.climateRegionId} : focus,library) : undefined;
  const region=regionIds?.at(-1) || (library?.regions?.[focus?.id] && focus.id);
  return {focus,region:region || null,regionIds,explicitPlaceIds:[mapPlaceId || picked?.id,arrived?.id].filter(Boolean)};
}

export function semanticFocusRegion(data, options) {
  return semanticMaterialFocus(data,options).region;
}
