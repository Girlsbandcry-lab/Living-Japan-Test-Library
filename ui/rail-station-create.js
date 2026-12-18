import {stationFromPlace} from '../src/rail-line-edits.js';
import {isEditableRailStationType} from '../src/place-edits.js';
import {placeTypeChoices} from '../src/place-type-choices.js';
import {canonicalPlaceTypeNode} from '../src/place-taxonomy-v3.js';
import {effectiveRailPlaces} from '../src/transit-service.js';

export function stationChoice(model,full,known=model.stations) {
  const stop=model.canonicalStop(stationFromPlace(full));
  if (!stop) return null;
  const prior=known.get(stop.stationId);
  return {...prior,...stop,label:full.name || stop.label,placeId:full.id,
    aliases:[...new Set([...(prior?.aliases || []),...(stop.aliases || []),full.id])]};
}

export async function readRailDrafts(model,records,catalog) {
  const places=await effectiveRailPlaces({lineEdits:records,stationFields:[]},catalog);
  const current=new Map(places.map(place=>[place.id,stationChoice(model,place)]));
  const drafts={};
  for (const [id,draft] of Object.entries(records)) {
    const stations={...draft.stations};
    for (const [key,snapshot] of Object.entries(stations)) {
      const stop=current.get(snapshot.placeId);
      if (stop && stop.stationId===key) stations[key]=stop;
    }
    drafts[id]={...draft,stations};
  }
  return drafts;
}

export function railStationTypes(data) {
  const choices = placeTypeChoices(data.materialLibrary?.categories || {}).filter(t=>isEditableRailStationType(t.id));
  if (!choices.length) return ['IN_C000347','IN_C000346','IN_C000349'].map(canonicalPlaceTypeNode);
  return choices;
}

export function stationWriter(bridge,existing=null) {
  const runtime=bridge.session.runtime;
  const writeTarget={type:'personal'};
  let reserved=null;
  return async ({coordinates,name,typeId})=>{
    if (!Number.isFinite(coordinates?.longitude) || !Number.isFinite(coordinates?.latitude))
      throw new Error('先在地图上点选车站位置。');
    const fields={coordinates};
    if (!existing) {
      if (!name?.trim()) throw new Error('请填写站名。');
      if (!isEditableRailStationType(typeId)) throw new Error('请选择铁路车站分类。');
      Object.assign(fields,{name:name.trim(),typeId});
      reserved ||= await runtime.readPlaceEdit(null,{isNew:true,writeTarget});
    }
    const id=existing?.id || reserved.id;
    const saved=await runtime.savePlaceEdit(id,{isNew:!existing,writeTarget,fields});
    const entity=await bridge.catalog.resolve(saved.id);
    const stop=stationFromPlace(entity);
    if (!stop) throw new Error('车站已保存，请在地区页核对落点后再添加。');
    return stop;
  };
}
