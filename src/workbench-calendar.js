import {boardContainerLevel} from './board-region-containers.js';
import {weatherCalendar} from './gregorian-preset.js';
import {boardCalendarContext, resolveWorldCalendar} from './world-calendar.js';
import {readPackAttributes} from './work-pack-attributes.js';
import {workbenchMapId} from './workbench-spatial-categories.js';

const regionPlace=row=>row.hasSubMap || row.realmOverride || boardContainerLevel(row.typeId) || row.isAdministrative || row.type==='行政区';
function descriptor(row) {
  const {id,name,parentId,prefectureCodes,realmOverride}=row;
  return {id,name:name || id,...(parentId && {parentId}),...(prefectureCodes && {prefectureCodes}),...(realmOverride && {realmOverride})};
}

// LJ-WB51-CALENDAR: a project owns its calendar; the target board contributes its published region names.
export function workbenchCalendarData(draft,referenceData) {
  const boardId=workbenchMapId(draft);
  const target=draft.packKind!=='standalone-board' && boardId===(referenceData?.worldCalendarContext?.mapId || referenceData?.boardId) ? referenceData : null;
  const places=draft.places || [], regions={};
  for (const row of Object.values(target?.materialLibrary?.regions || {})) {
    const {realmOverride,...region}=descriptor(row);
    regions[row.id]=region;
  }
  for (const row of [...places.filter(regionPlace),...(draft.workbenchRegions || [])]) regions[row.id]=descriptor(row);
  const byId=new Map(places.map(row=>[row.id,row]));
  for (const row of Object.values(regions)) {
    const seen=new Set([row.id]);
    let parent=row.parentId;
    while (parent && !regions[parent] && !seen.has(parent)) {
      seen.add(parent);
      parent=byId.get(parent)?.parentId;
    }
    if (parent && !seen.has(parent)) row.parentId=parent; else delete row.parentId;
  }
  const attributes=readPackAttributes(draft);
  const worldCalendarContext=boardCalendarContext({id:boardId,...attributes,places});
  return {boardId,realmScopeId:'@work:'+draft.authorId+'/'+draft.workId,worldCalendarContext,
    canonicalPlaceContexts:{rows:Object.fromEntries(byId)},workCalendarBase:attributes.calendarBase,materialLibrary:{regions}};
}

export function workbenchConditionSpec(draft,focusId,referenceData){
  return weatherCalendar(workbenchCalendarContext(draft,focusId,referenceData));
}

export function workbenchCalendarContext(draft,focusId,referenceData) {
  return resolveWorldCalendar(workbenchCalendarData(draft,referenceData),focusId);
}

export function workbenchBoardRule(draft) {
  const spec=draft.worldCalendar;
  if (!spec) return readPackAttributes(draft).calendarBase==='gregorian' ? {worldCalendar:'gregorian'} : {};
  return {worldCalendar:spec,...(spec.realmId && {realmId:spec.realmId}),...(spec.daylightProfile && {daylightProfile:spec.daylightProfile}),
    ...(spec.timeStasis!==undefined && {timeStasis:spec.timeStasis})};
}

export function applyWorkbenchCalendar(draft,changes,referenceData) {
  const next={...draft};
  const {materialLibrary:{regions}}=workbenchCalendarData(draft,referenceData);
  const authored=new Map((draft.workbenchRegions || []).map(row=>[row.id,{...row}]));
  for (const [id,rule] of changes) {
    if (!id) {
      const input=rule?.worldCalendar;
      next.calendarBase=input==='gregorian' || input?.cycleMode==='gregorian' ? 'gregorian' : input ? 'free' : readPackAttributes({...next,calendarBase:undefined,worldCalendar:undefined}).calendarBase;
      const spec=typeof input==='object' ? {...input} : {};
      for (const key of ['daylightProfile','timeStasis','realmId']) if (rule?.[key]!==undefined) spec[key]=rule[key];
      if (Object.keys(spec).length) {
        if (!spec.cycleMode && !spec.months && next.calendarBase==='gregorian') spec.cycleMode='gregorian';
        next.worldCalendar=spec;
      } else delete next.worldCalendar;
      continue;
    }
    const row=regions[id];
    if (!row) continue;
    if (next.places?.some(place=>place.id===id)) {
      next.places=next.places.map(place=>{
        if (place.id!==id) return place;
        const {realmOverride,...fields}=place;
        return rule ? {...fields,realmOverride:rule} : fields;
      });
    }
    // Component files also resolve material conditions by region even if places load separately.
    if (rule || authored.has(id)) {
      for (let current=row;current && !authored.has(current.id);current=regions[current.parentId]) authored.set(current.id,descriptor(current));
      const entry={...authored.get(id)};
      if (rule) entry.realmOverride=rule; else delete entry.realmOverride;
      authored.set(id,entry);
    }
  }
  if (authored.size) next.workbenchRegions=[...authored.values()];
  return next;
}
