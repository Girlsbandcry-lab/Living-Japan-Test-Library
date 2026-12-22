import { isOfficialPlaceNumber } from './place-numbers.js';

const fields = ['id','placeId','entityId','parentId','mapStationId','livingAreaSourceAdminId'];
const lists = ['favoritePlaceIds','unfavoritedPlaceIds','hiddenPlaceIds'];
const entries = table=>Object.entries(table || {});

// Area numbers and venue references are stored inside both an override and its inherited scope.
export function venueReferenceIds(library) {
  const ids=new Set();
  for(const fragment of Object.values(library?.fragments || {})){
    const p=fragment.eventPreview;
    if(!p)continue;
    for(const scope of [...(p.venueScopes || []),...(p.defaultVenueScopes || [])]){
      if(scope.areaId)ids.add(scope.areaId);
      for(const link of scope.links || [])if(link.id)ids.add(link.id);
    }
    for(const link of [...(p.placeLinks || []),...(p.defaultPlaceLinks || [])])if(link.id)ids.add(link.id);
  }
  return [...ids];
}

export function savedShortcutIds(state) {
  const slots=[state.extensionUi?.favorites,state.livingJapanUIPreferences?.transitFavoritePlaces?.slots];
  return slots.filter(Array.isArray).flat().map(slot=>slot?.entityId || slot?.endpoint?.id).filter(Boolean);
}

// LJ-PLACE-REDIRECT · 只按资料包登记的转号读取，改写和还原只处理同一地点的同一项。
export function savedNumberReferences(state) {
  const ids = new Set(), settings=state.livingJapanSettings || {}, library=state.materialLibrary || {};
  const add=id=>{if(isOfficialPlaceNumber(id) && !Object.hasOwn(state.placeEdits?.created || {},id)) ids.add(id);};
  for (const table of [state.environmentBook?.areas,state.personalPlaces,state.placeEdits?.overrides,state.placeEdits?.created,
    state.placeBodyOverrides,state.placeProseChoices,state.placeExclusiveEntries,state.placeExclusiveOrder,library.places,settings.placeSwitches])
    for (const [id,row] of entries(table)) {
      add(id);
      for (const key of fields) add(row?.[key]);
    }
  for (const table of [state.customSlots,library.bindings,state.livingJapanTextOverrides?.records,state.livingJapanTextOverrides?.orphans])
    for (const row of Object.values(table || {})) for (const key of fields) add(row?.[key]);
  for (const key of lists) for (const id of settings[key] || []) add(id);
  for (const id of savedShortcutIds(state)) add(id);
  for (const id of venueReferenceIds(library)) add(id);
  return [...ids];
}

export function projectSavedNumbers(state,aliases) {
  if (!state || !Object.keys(aliases).length) return state;
  const target=id=>Object.hasOwn(state.placeEdits?.created || {},id) ? id : aliases[id] || id;
  function record(row) {
    if (!row || typeof row!=='object') return row;
    const changes=fields.filter(key=>row[key]!==undefined && target(row[key])!==row[key]);
    return changes.length ? {...row,...Object.fromEntries(changes.map(key=>[key,target(row[key])]))} : row;
  }
  const values=(rows,project)=>Array.isArray(rows) ? rows.map(project) : Object.fromEntries(entries(rows).map(([key,value])=>[key,project(value)]));
  function keyed(rows,project=record) {
    const result={};
    for (const [id,row] of entries(rows).sort(([a],[b])=>Number(target(b)!==b)-Number(target(a)!==a))) {
      const key=target(id),value=project(row),old=result[key];
      if (Array.isArray(value) && old)
        result[key]=[...new Map([...old,...value].map(entry=>[entry.id,entry])).values()];
      else result[key]=old && value && typeof value==='object' ? {...old,...value} : value;
    }
    return result;
  }
  const out={...state}, settings=state.livingJapanSettings, library=state.materialLibrary;
  if (state.placeEdits) out.placeEdits={...state.placeEdits,overrides:keyed(state.placeEdits.overrides),created:keyed(state.placeEdits.created)};
  if (state.environmentBook) out.environmentBook={...state.environmentBook,areas:keyed(state.environmentBook.areas,row=>row)};
  if (state.personalPlaces) out.personalPlaces=keyed(state.personalPlaces);
  if (state.placeBodyOverrides) out.placeBodyOverrides=keyed(state.placeBodyOverrides,branches=>values(branches,record));
  if (state.placeProseChoices) out.placeProseChoices=keyed(state.placeProseChoices);
  if (state.placeExclusiveEntries) out.placeExclusiveEntries=keyed(state.placeExclusiveEntries,rows=>Object.values(rows || {}).map(record));
  if (state.placeExclusiveOrder) {
    const order = entries(state.placeExclusiveOrder).map(([id,value]) => [target(id),value]);
    const current = entries(state.placeExclusiveOrder).filter(([id]) => target(id) === id);
    out.placeExclusiveOrder=Object.fromEntries([...order,...current]);
  }
  if (library) out.materialLibrary={...library,places:keyed(library.places),bindings:values(library.bindings,record)};
  if (venueReferenceIds(library).some(id=>target(id)!==id)) {
    const project=scope=>{
      const next={...scope};
      if(scope.areaId) next.areaId=target(scope.areaId);
      for(const key of ['links','placeLinks','defaultPlaceLinks'])if(scope[key])next[key]=scope[key].map(record);
      for(const key of ['venueScopes','defaultVenueScopes'])if(scope[key])next[key]=scope[key].map(project);
      return next;
    };
    out.materialLibrary.fragments=values(library.fragments,row=>row.eventPreview?{...row,eventPreview:project(row.eventPreview)}:row);
  }
  if (state.customSlots) out.customSlots=values(state.customSlots,record);
  const projectSlots=slots=>slots.map(slot=>{
    if (slot?.entityId) return {...slot,entityId:target(slot.entityId)};
    if (slot?.endpoint?.id) return {...slot,endpoint:{...slot.endpoint,id:target(slot.endpoint.id)}};
    return slot;
  });
  if (Array.isArray(state.extensionUi?.favorites)) out.extensionUi={...state.extensionUi,favorites:projectSlots(state.extensionUi.favorites)};
  const transit=state.livingJapanUIPreferences?.transitFavoritePlaces;
  if (Array.isArray(transit?.slots)) out.livingJapanUIPreferences={...state.livingJapanUIPreferences,transitFavoritePlaces:{...transit,slots:projectSlots(transit.slots)}};
  if (settings) {
    out.livingJapanSettings={...settings};
    for (const key of lists) if (settings[key]) out.livingJapanSettings[key]=[...new Set(settings[key].map(target))];
    if (settings.placeSwitches) out.livingJapanSettings.placeSwitches=keyed(settings.placeSwitches);
  }
  const texts=state.livingJapanTextOverrides;
  if (texts) out.livingJapanTextOverrides={...texts,records:values(texts.records,record),orphans:values(texts.orphans,record)};
  return out;
}

export function readPlaceState(bridge) {
  return bridge.session?.runtime?.readPlaceData?.() || bridge.store.read();
}

export function editPlaceMarks(bridge,id,kind,update) {
  return bridge.store.update(draft=>{
    const settings=draft.livingJapanSettings ||= {};
    const ids=bridge.session?.runtime?.storedPlaceIds?.(id) || [id];
    const fields=kind==='hidden' ? ['hiddenPlaceIds'] : ['favoritePlaceIds','unfavoritedPlaceIds'];
    if(ids.length>1) for(const key of fields) {
      if(settings[key])settings[key]=[...new Set(settings[key].map(value=>ids.includes(value)?id:value))];
    }
    update(draft);
  });
}
