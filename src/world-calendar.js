import {boolean, label, list, record} from './file-format.js';
import {regionIdsForPlace} from './region-groups.js';
import {readPackAttributes} from './work-pack-attributes.js';
import {completePlaceNames} from './place-surface-names.js';
import {calendarSeasonKey} from './realm-daylight.js';
import {calendarSeasons} from './calendar-seasons.js';

const positive = {type:'integer',minimum:1};
const daylight = {enum:['normal','reversed_season','sunless','endless_day']};
const clockTime={type:'string',pattern:'^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'};
const lightRule=record({profile:{enum:['sunless','endless_day','fixed']},monthIds:list(label),
  seasons:list(label),sunrise:clockTime,sunset:clockTime},['profile']);
const named = {id:label,name:label,aliases:list(label)};
export const worldCalendarSchema = record({
  cycleMode:{enum:['gregorian','seasonal','months']},seasonNames:list(label),timeStasis:boolean,timekeepingNote:label,
  customPeriods:list(record({...named,startTime:label,endTime:label},['id','name'])),
  realmId:label,months:list(record({...named,index:positive,days:positive,season:label},['id','index','name','days'])),
  clockMode:{enum:['24h','twelve_shichen','eight_natural']},weekMode:{enum:['seven_day','ten_day_xun','custom_cycle','none']},
  weekNames:list(label),daylightProfile:daylight,customWeathers:list(record({...named,hue:{type:'integer',minimum:0,maximum:359}},['id','name'])),
});
export const realmOverrideSchema = record({
  realmId:label,worldCalendar:{...worldCalendarSchema,type:['string','object'],pattern:'^gregorian$'},
  daylightProfile:daylight,daylightRules:list(lightRule),timeStasis:boolean,isolateParentUniversal:boolean,
});

export function hasCalendarCycle(spec) {
  return Boolean(spec && (spec.cycleMode==='seasonal' || spec.cycleMode==='gregorian' || spec.months?.length));
}

const compiledCalendars = new WeakMap();
export function calendarSpecFor(source, parent = null) {
  if (!source || typeof source !== 'object') return null;
  let inherited = compiledCalendars.get(source);
  if (!inherited) compiledCalendars.set(source,inherited = new Map());
  if (!inherited.has(parent)) {
    const spec = {clockMode:'24h',weekMode:'seven_day',daylightProfile:'normal',...parent,...source};
    if (source.cycleMode && source.cycleMode!=='months') delete spec.months;
    if (source.months || source.cycleMode && source.cycleMode!=='seasonal') delete spec.seasonNames;
    if (source.months) spec.months = [...source.months].sort((a,b)=>a.index-b.index);
    inherited.set(parent,spec);
  }
  return inherited.get(parent);
}
export function validateCalendarDefinition(source,path,errors) {
  if (!source || typeof source!=='object') return;
  if (Array.isArray(source.seasonNames)) {
    const ids=source.seasonNames.map(name=>calendarSeasonKey(String(name).trim()));
    if (!ids.length || ids.includes('') || new Set(ids).size!==ids.length)
      errors.push({path:path+'.seasonNames',message:'请填写不同的季名，同一季只需写一次。'});
  }
  if (source.months) {
    const ids = new Set(source.months.map(m=>m.id));
    const ordered = [...source.months].sort((a,b)=>a.index-b.index);
    if (!ordered.length || ordered.some((m,i)=>m.index!==i+1) || ids.size!==ordered.length)
      errors.push({path:path+'.months',message:'月份须使用独立编号，序号从 1 起连续排列'});
  }
  for (const period of source.customPeriods || []) {
    const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/u;
    if ((period.startTime || period.endTime) && (!time.test(period.startTime) || !time.test(period.endTime)))
      errors.push({path:path+'.customPeriods',message:'时段起止请同时填写有效时刻，或都留空'});
  }
  if (source.weekMode==='custom_cycle' && (!source.weekNames?.length || new Set(source.weekNames).size!==source.weekNames.length))
    errors.push({path:path+'.weekNames',message:'自定义星期须依次填写各日的不同名称'});
}

// LJ-R79-LOCAL-LIGHT: month identity follows the selected calendar, daylight stays local.
export function lightCalendarTargets(spec) {
  const months=spec?.cycleMode==='seasonal'?[]:spec?.months ||
    Array.from({length:12},(_,i)=>({id:String(i+1),name:i+1+'月'}));
  return {monthIds:months,seasons:calendarSeasons(spec?.months || spec?.cycleMode==='seasonal'?spec:{cycleMode:'seasonal'})};
}

const idOf = row => typeof row === 'string' ? row : row?.id || row?.placeId;
export const calendarWorkKey = file => JSON.stringify([file.mapId || '',file.authorId || '',file.workId || '']);
export const realmOfWork = file => file.worldCalendar?.realmId || (file.workId ? '@work:'+file.authorId+'/'+file.workId : file.mapId || file.id);
const rowsOf = data => data.canonicalPlaceContexts?.rows || {};

export function effectiveWorkCalendar(file, board) {
  if (file.worldCalendar) return file.worldCalendar;
  const base = board.mapFile || board;
  const boardSpec = base.worldCalendar || board.worldCalendar;
  if (!boardSpec) return null;
  const paired = file.authorId && file.authorId===base.authorId && file.workId &&
    (file.workId===base.workId || !base.workId && base.mapId===file.authorId+'-'+file.workId);
  return file===base || paired || !file.calendarBase ? boardSpec : null;
}

// LJ-QUEUE-3.1-REALM: choose the selected place's world without leaking a neighbouring work's calendar.
export function boardCalendarContext(board = {}, composedPlaces) {
  const mapId = board.mapId || board.id || 'japan';
  const base = board.mapFile || board;
  const boardSpec = base.worldCalendar || board.worldCalendar;
  const scope = (file,spec) => {
    const calendarBase = spec ? spec.cycleMode==='gregorian' ? 'gregorian' : 'free' : readPackAttributes(file,board).calendarBase;
    const realmId = spec?.realmId || (calendarBase==='free' ? realmOfWork(file) || mapId : 'gregorian');
    return {realmId,calendarSpec:spec || null,calendarBase};
  };
  const works = {};
  const files = board.works || (board.work ? [board.work] : []);
  const boardScope = scope(base,boardSpec);
  for (const file of files) {
    const spec = effectiveWorkCalendar(file,board);
    works[calendarWorkKey(file)] = spec && spec===boardSpec && !file.worldCalendar ? boardScope : scope(file,spec);
  }
  const places = composedPlaces || [...(board.groups || []),...(board.places || []),...(board.mapFile?.places || []),...files.flatMap(f=>f.places || [])];
  const configured = Boolean(boardSpec || files.some(f=>f.worldCalendar) || places.some(row=>row.realmOverride));
  const ancestors = {};
  if (configured) for (const row of places) {
    const {id,realmOverride,sourceCalendarWorkKey,parentId,adminNodeId,adminPath,climateRegionId,related,parents} = row;
    const parent = parentId || related?.find(e=>e.kind==='within')?.id || idOf(parents?.[0]) || adminNodeId;
    ancestors[id] = {id,name:row.name || row.label,fullNames:completePlaceNames(row),
      parentId:parent,adminPath,climateRegionId,sourceCalendarWorkKey,realmOverride};
  }
  return {board:boardScope,works,configured,mapId,places:ancestors};
}

const localScopes = new WeakMap();
function containsRealmOverride(table) {
  if (!table) return false;
  if (!localScopes.has(table)) localScopes.set(table,Object.values(table).some(row=>row?.realmOverride || row?.realmId));
  return localScopes.get(table);
}
export function hasWorldCalendar(data = {}) {
  const shared = data.sharedMaterials?.calendarByRealm, local = data.materialLibrary?.calendarByRealm;
  return Boolean(data.worldCalendarContext?.configured || data.worldCalendar || data.materialLibrary?.boardRealmOverride ||
    shared && Object.keys(shared).length || local && Object.keys(local).length ||
    [data.materialLibrary?.regions,data.materialLibrary?.places,data.materialLibrary?.categories,data.materialLibrary?.fragments,
      data.canonicalPlaceContexts?.rows,data.canonicalPlaceContexts?.adminNodes,
      data.placeEdits?.created,data.placeEdits?.overrides].some(containsRealmOverride));
}

function placeLineage(data, focus) {
  const contexts = data.canonicalPlaceContexts || {}, rows = rowsOf(data), regions = data.materialLibrary?.regions || {};
  const lookup = id => rows[contexts.aliases?.[id] || id] || contexts.adminNodes?.[id] || data.boardFolderRegions?.[id] || data.worldCalendarContext?.places?.[id] || regions[id]
    || data.materialLibrary?.places?.[id] || (data.placeEdits?.created?.[id] || data.placeEdits?.overrides?.[id] ? {id} : null);
  const seen = new Set(), lineage = [];
  function visit(row) {
    if (typeof row === 'string') row = lookup(row);
    const id = idOf(row);
    if (!id || seen.has(id)) return;
    seen.add(id);
    const full = {...data.worldCalendarContext?.places?.[id],...lookup(id),...row,
      ...data.placeEdits?.created?.[id],...data.placeEdits?.overrides?.[id]};
    for (const parent of full.adminNodes?.length ? full.adminNodes : full.adminPath || []) {
      if (idOf(parent)!==id) visit(parent);
    }
    const parentId = full.parentId ?? full.related?.find(e=>e.kind==='within')?.id ?? idOf(full.parents?.[0]) ?? full.adminNodeId;
    if (parentId) visit(parentId);
    lineage.push({...full,...(regions[id]?.realmOverride && {realmOverride:regions[id].realmOverride})});
  }
  const point=typeof focus==='string'?lookup(focus):focus;
  visit(focus);
  if(!point || !containsRealmOverride(regions) && !lineage.some(row=>row.realmOverride?.isolateParentUniversal))return lineage;
  // LJ-R77-MEMBER: apply each group at the member that actually contains the focus.
  const matched=Object.create(null),ids=regionIdsForPlace(data,point,data.materialLibrary,matched);
  const byDepth=new Map(),positions=new Map(lineage.map((row,index)=>[row.id,index]));
  for(const id of ids){
    if(positions.has(id) || !regions[id])continue;
    const row=regions[id],at=positions.get(matched[id]) ?? -1;
    if(!row.realmOverride && !matched[id])continue;
    if(!byDepth.has(at))byDepth.set(at,[]);
    byDepth.get(at).push(row);
  }
  const atDepth=i=>{
    const nodes=byDepth.get(i) || [],ordinary=[],groups=[],direct=[];
    for(const node of nodes){
      if(node.scopeKind==='group')groups.push(node);
      else if(node.scopeKind==='direct')direct.push(node);
      else ordinary.push(node);
    }
    return [...ordinary,...mergePeerScopes(groups),...mergePeerScopes(direct)];
  };
  return [...atDepth(-1),...lineage.flatMap((row,i)=>{
    const members=atDepth(i);
    return [...members,{...row,localScopes:members.map(r=>r.id)}];
  })];
}

function mergePeerScopes(rows){
  const calendars=rows.filter(row=>row.realmOverride?.realmId || row.realmOverride?.worldCalendar);
  if(calendars.length<2)return rows;
  const keys=new Set(calendars.map(({realmOverride:r})=>r.realmId || r.worldCalendar?.realmId || r.worldCalendar));
  if(keys.size<2)return rows;
  const calendarConflicts=calendars.map(row=>row.id).sort();
  return rows.map(row=>{
    if(!calendars.includes(row))return row;
    const {realmId,worldCalendar,...other}=row.realmOverride;
    return {...row,calendarConflicts,realmOverride:other};
  });
}

export function registeredWorldCalendars(data = {}) {
  const rules = new Map();
  function add(spec, realmId=spec?.realmId) {
    if (realmId && spec && typeof spec==='object') rules.set(realmId,spec);
  }
  const ctx = data.worldCalendarContext || {};
  for (const [id,spec] of Object.entries(data.sharedMaterials?.calendarByRealm || {})) add(spec,id);
  for (const [id,spec] of Object.entries(data.materialLibrary?.calendarByRealm || {})) add(spec,id);
  for (const work of Object.values(ctx.works || {})) add(work.calendarSpec,work.realmId);
  add(ctx.board?.calendarSpec,ctx.board?.realmId);
  add(data.worldCalendar);
  for(const row of Object.values(ctx.places || {})){
    const rule=row.realmOverride;
    if(rule?.worldCalendar)add(rule.worldCalendar,rule.realmId || rule.worldCalendar.realmId);
  }
  const personal=data.materialLibrary?.boardRealmOverride;
  add(personal?.worldCalendar,personal?.realmId || personal?.worldCalendar?.realmId);
  for (const row of Object.values(data.materialLibrary?.regions || {})) {
    const rule=row.realmOverride;
    add(rule?.worldCalendar,rule?.realmId || rule?.worldCalendar?.realmId);
  }
  return rules;
}

export function resolveWorldCalendar(data = {}, focus) {
  const ctx = data.worldCalendarContext;
  const lineage = placeLineage(data,focus);
  const owner = lineage.findLast(row=>row.sourceCalendarWorkKey || idOf(row)?.startsWith('@work:'));
  const pieces = idOf(owner)?.match(/^@work:([^/]+)\/([^/]+)\//u);
  const ownerKey = owner?.sourceCalendarWorkKey || (pieces && calendarWorkKey({mapId:ctx?.mapId,authorId:pieces[1],workId:pieces[2]}));
  const namedWork = ctx?.works?.[ownerKey];
  const legacyWork = !focus && !ctx?.configured && data.workCalendarBase==='free'
    ? Object.values(ctx?.works || {}).findLast(work=>work.calendarBase==='free') : null;
  const base = namedWork || legacyWork || ctx?.board;
  let calendarSpec = calendarSpecFor(base?.calendarSpec || data.worldCalendar);
  let calendarBase = calendarSpec ? calendarSpec.cycleMode==='gregorian' ? 'gregorian' : 'free' : (!focus && !ctx?.configured && data.workCalendarBase) || base?.calendarBase || data.workCalendarBase || 'gregorian';
  let realmId = calendarSpec?.realmId || base?.realmId || (calendarBase==='free' ? data.boardId || 'free' : 'gregorian');
  let daylightProfile = calendarSpec?.daylightProfile || 'normal', timeStasis = calendarSpec?.timeStasis ?? false, isolateParentUniversal = false;
  let daylightRules;
  const isolationRegionIds = [];
  let calendarConflicts;
  // LJ-QUEUE34-REALM: the board's personal setting applies to its default realm, then districts refine it.
  const boardRule = data.materialLibrary?.boardRealmOverride;
  const baseId = data.worldCalendarContext?.mapId || data.boardId || 'japan';
  const scopes = boardRule && (!namedWork || namedWork.realmId===ctx?.board?.realmId)
    ? [{id:'@board:'+baseId,realmOverride:boardRule},...lineage] : lineage;
  for (const row of scopes) {
    const rule = row.realmOverride;
    if(row.calendarConflicts)calendarConflicts=row.calendarConflicts;
    if (rule) {
      const previousRealm=realmId;
      if(rule.realmId || rule.worldCalendar)calendarConflicts=undefined;
      if (rule.worldCalendar==='gregorian' || rule.realmId==='gregorian' && !rule.worldCalendar) {
        calendarSpec = null; calendarBase = 'gregorian'; realmId = 'gregorian'; daylightProfile = 'normal'; timeStasis = false;
      } else if (rule.worldCalendar) {
        calendarSpec = calendarSpecFor(rule.worldCalendar,rule.worldCalendar.cycleMode ? null : calendarSpec);
        calendarBase = calendarSpec.cycleMode==='gregorian' ? 'gregorian' : 'free';
        timeStasis = calendarSpec.timeStasis ?? timeStasis;
        realmId = rule.worldCalendar.realmId || (rule.worldCalendar.months || rule.worldCalendar.cycleMode==='seasonal' ? realmId+'/region/'+idOf(row) :
          rule.worldCalendar.cycleMode==='gregorian'?'gregorian':realmId);
        daylightProfile = calendarSpec.daylightProfile || daylightProfile;
      } else if (rule.realmId && rule.realmId !== realmId) {
        const bound = registeredWorldCalendars(data).get(rule.realmId);
        if (bound) {
          calendarSpec = calendarSpecFor(bound);
          calendarBase = calendarSpec.cycleMode==='gregorian' ? 'gregorian' : 'free';
          timeStasis = calendarSpec.timeStasis ?? false;
          daylightProfile = calendarSpec.daylightProfile;
        }
      }
      realmId = rule.realmId ?? realmId;
      if(rule.daylightProfile || rule.worldCalendar || rule.realmId && rule.realmId!==previousRealm)daylightRules=undefined;
      if(rule.daylightRules?.length) {
        const local=rule.daylightRules;
        daylightRules=[...local.filter(r=>r.monthIds?.length),...local.filter(r=>r.seasons?.length),...(daylightRules || [])];
      }
      daylightProfile = rule.daylightProfile ?? daylightProfile;
      timeStasis = rule.timeStasis ?? timeStasis;
      if (rule.isolateParentUniversal !== undefined) {
        isolateParentUniversal = rule.isolateParentUniversal;
        isolationRegionIds.length = 0;
      }
    }
    if (isolateParentUniversal) {
      if(rule?.isolateParentUniversal) isolationRegionIds.push(...(row.localScopes || []));
      isolationRegionIds.push(idOf(row));
    }
  }
  return {realmId,calendarSpec,calendarBase,daylightProfile,timeStasis,isolateParentUniversal,isolationRegionIds,
    ...(daylightRules && {daylightRules}),
    ...(calendarConflicts && {calendarConflicts})};
}

export function materialRegionCalendar(base,regions,id) {
  if (!regions?.[id]) return calendarSpecFor(base);
  return resolveWorldCalendar({worldCalendar:base,materialLibrary:{regions}},id).calendarSpec;
}

const calendarKeys=['months','daysOfMonth','monthParts','startDate','endDate','weekdays','periodIds','seasons'];
export function usesCalendar(row,spec) {
  const limited=c=>calendarKeys.some(key=>c?.[key]?.length) ||
    c?.weatherTypes?.some(id=>spec?.customWeathers?.some(item=>item.id===id));
  return Boolean(limited(row?.conditions) || limited(row?.subjectConditions) || limited(row?.eventPreview) ||
    row?.subjectCalendar?.start || (!row?.clearCalendar && (row?.calendar?.start || row?.calendar?.japanSolarTerm)) ||
    row?.eventPreview?.planning);
}

export function fitsLocalCalendar(context,fragment = {},category = {}) {
  const realm = fragment?.realmId || category?.realmId;
  const spec=context?.calendarSpec;
  if(spec?.cycleMode==='gregorian' && (realm==='gregorian' || !realm &&
    (fragment.builtin || fragment.officialJapanEvent || fragment.bundledSource || fragment.materialSource?.bundled))){
    const givenWeek=[fragment.conditions,fragment.subjectConditions,fragment.eventPreview?.planning,category.conditions,category.subjectConditions]
      .some(c=>c?.weekdays?.length);
    return !givenWeek || !spec.weekMode || spec.weekMode==='seven_day';
  }
  if (realm) return realm===(context?.realmId || spec?.realmId || 'gregorian');
  if (!(spec?.months?.length || spec?.cycleMode==='seasonal'))return true;
  return !(fragment.builtin || fragment.officialJapanEvent || fragment.bundledSource || fragment.materialSource?.bundled) ||
    (!usesCalendar(fragment) && !usesCalendar(category));
}
export function realmMaterialVisible(context,fragment = {},category = {}) {
  if(!fitsLocalCalendar(context,fragment,category))return false;
  if (!context.isolateParentUniversal) return true;
  const realm = fragment?.realmId || category?.realmId;
  const region = fragment?.regionId;
  if (!region || region==='@any') return realm===context.realmId;
  return context.isolationRegionIds.includes(region);
}
