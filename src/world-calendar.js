import {boolean, label, list, record} from './file-format.js';
import {calendarRegionIdsForPlace,regionMemberIncludesChildren,regionReference,regionScopeOrder,scopeClockKey} from './region-groups.js';
import {calendarNumberConflict,numberedScopeId,scopeNumbers,scopeNumberQuery,workCalendarSpec,workRealmRule} from './scope-numbers.js';
import {gregorianPreset,weatherCalendar,usesGregorianWeather,builtinWeather} from './gregorian-preset.js';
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
  name:label,
  cycleMode:{enum:['gregorian','seasonal','months']},seasonNames:list(label),timeStasis:boolean,timekeepingNote:label,
  customPeriods:list(record({...named,startTime:label,endTime:label},['id','name'])),
  realmId:label,months:list(record({...named,index:positive,days:positive,season:label},['id','index','name','days'])),
  clockMode:{enum:['24h','twelve_shichen','eight_natural']},weekMode:{enum:['seven_day','ten_day_xun','custom_cycle','none']},
  weekNames:list(label),weekIds:list(label),daylightProfile:daylight,customWeathers:list(record({...named,hue:{type:'integer',minimum:0,maximum:359}},['id','name'])),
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
    const spec = {clockMode:gregorianPreset.clockMode,weekMode:gregorianPreset.weekMode,daylightProfile:'normal',...parent,...source};
    if (source.realmId && source.realmId!==parent?.realmId && !source.name) delete spec.name;
    if (parent && !source.customWeathers && (source.months || source.realmId && source.realmId!==parent.realmId)) delete spec.customWeathers;
    if (source.cycleMode && source.cycleMode!=='months') delete spec.months;
    if (source.months || source.cycleMode && source.cycleMode!=='seasonal') delete spec.seasonNames;
    if (source.months) spec.months = [...source.months].sort((a,b)=>a.index-b.index);
    if (source.weekNames && !source.weekIds) delete spec.weekIds;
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
  const message=calendarWeekProblem(source);
  if(message)errors.push({path:path+'.weekNames',message});
}

// LJ-CYCLE-DAY-ID：编辑时固定旧行，删除后另建的同名日不接替原引用。
export function calendarWeekProblem(spec) {
  if(spec?.weekMode!=='custom_cycle')return;
  const valid=items=>Array.isArray(items) && items.every(id=>typeof id==='string' && id.trim()) && new Set(items).size===items.length;
  if(!spec.weekNames?.length || !valid(spec.weekNames))return '自定义星期须依次填写各日的不同名称';
  if(spec.weekIds!==undefined && (!valid(spec.weekIds) || spec.weekIds.length!==spec.weekNames.length))
    return '每个循环日须使用独立编号';
}
export const cycleDayId=(spec,index)=>spec.weekIds?.[index] || 'day-'+index;
export function movedWeekday(index,prior,spec) {
  if(prior?.weekMode!=='custom_cycle' && spec?.weekMode!=='custom_cycle')return index;
  if(prior?.weekMode!=='custom_cycle' || spec?.weekMode!=='custom_cycle' || !prior.weekNames?.[index])return -1;
  if(spec.weekIds)return spec.weekIds.indexOf(cycleDayId(prior,index));
  return prior.weekIds?-1:(spec.weekNames || []).indexOf(prior.weekNames[index]);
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
    spec=workCalendarSpec(file,spec);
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
  const places = composedPlaces || [...(board.groups || []),...(board.places || []),...(board.mapFile?.places || []),...files.flatMap(f=>{
    const sourceCalendarWorkKey=calendarWorkKey(f);
    return (f.places || []).map(row=>({...row,sourceCalendarWorkKey}));
  })];
  const configured = Boolean(boardSpec || files.some(f=>f.worldCalendar) || places.some(row=>row.realmOverride));
  const ancestors = {};
  const sources=new Map(files.map(file=>[calendarWorkKey(file),file]));
  if (configured) for (const row of places) {
    const {id,realmOverride,sourceCalendarWorkKey,parentId,adminNodeId,adminPath,climateRegionId,related,parents} = row;
    const parent = parentId || related?.find(e=>e.kind==='within')?.id || idOf(parents?.[0]) || adminNodeId;
    const previous=ancestors[id];
    const keepRule=previous?.realmOverride && !Object.hasOwn(row,'realmOverride');
    ancestors[id] = {id,name:row.name || row.label,fullNames:completePlaceNames(row),
      parentId:parent,adminPath,climateRegionId,sourceCalendarWorkKey:keepRule?previous.sourceCalendarWorkKey:sourceCalendarWorkKey,
      realmOverride:keepRule?previous.realmOverride:composedPlaces?realmOverride:workRealmRule(sources.get(sourceCalendarWorkKey) || base,realmOverride)};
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
    if (typeof row === 'string') row = lookup(row) || {id:row};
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
  const matched=Object.create(null),ids=calendarRegionIdsForPlace(data,point,matched);
  const byDepth=new Map(),positions=new Map(lineage.map((row,index)=>[row.id,index]));
  for(const id of ids){
    if(positions.has(id) || !regions[id])continue;
    const row=regions[id],at=positions.get(matched[id]) ?? -1;
    if(!row.realmOverride && !matched[id])continue;
    if(!byDepth.has(at))byDepth.set(at,[]);
    const clockOnly=matched[id] && matched[id]!==idOf(point) && !regionMemberIncludesChildren(data,matched[id]);
    byDepth.get(at).push(clockOnly ? {...row,clockOnly:true} : row);
  }
  const atDepth=i=>{
    const nodes=byDepth.get(i);
    if(!nodes || nodes.length<2)return nodes || [];
    const levels=[];
    for(const node of nodes)(levels[regionScopeOrder(data.materialLibrary,node)] ||= []).push(node);
    return levels.flatMap(mergePeerScopes);
  };
  return [...atDepth(-1),...lineage.flatMap((row,i)=>{
    const members=atDepth(i);
    return [...members,{...row,localScopes:members.filter(r=>!r.clockOnly).map(r=>r.id)}];
  })];
}

function mergePeerScopes(rows){
  const calendars=rows.filter(row=>scopeClockKey(row.realmOverride));
  if(calendars.length<2)return rows;
  const keys=new Set(calendars.map(row=>scopeClockKey(row.realmOverride)));
  if(keys.size<2){
    const clockPeers=calendars.map(row=>row.id);
    return rows.map(row=>calendars.includes(row)?{...row,clockPeers}:row);
  }
  const calendarConflicts=calendars.map(row=>row.id).sort();
  return rows.map(row=>{
    if(!calendars.includes(row))return row;
    const {realmId,worldCalendar,daylightProfile,daylightRules,timeStasis,...other}=row.realmOverride;
    return {...row,calendarConflicts,realmOverride:other};
  });
}

// 同一条地点路径用于试读、保存前预览和正文。默认公历没有单独的地点记录。
export function calendarManagersForPlace(data,focus) {
  const source=placeLineage(data,focus).findLast(row=>scopeClockKey(row.realmOverride));
  if(!source)return [];
  return (source.clockPeers || [source.id]).map(id=>data.materialLibrary?.regions?.[id] || source);
}

export function registeredWorldCalendars(data = {}) {
  const rules = new Map([[gregorianPreset.realmId,gregorianPreset]]);
  function add(spec, realmId=spec?.realmId) {
    if(!realmId || realmId===gregorianPreset.realmId || !spec || typeof spec!=='object')return;
    if(calendarNumberConflict(realmId,spec))return;
    rules.set(realmId,spec);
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

export function calendarNumbers(data,registered=registeredWorldCalendars(data)){
  return scopeNumbers('CL_P',registered.keys(),false,data.materialLibrary?.numberBook);
}
export function calendarReference(data,id){
  if(!id || id.length<10)return id;
  const number=scopeNumberQuery(id);
  if(!number)return id;
  if(number==='CL_P000001')return 'gregorian';
  for(const [key,code] of calendarNumbers(data))if(code===number)return key;
  return null;
}

export function resolveWorldCalendar(data = {}, focus) {
  const source=idOf(focus),target=regionReference(data,source);
  if(target===null && source)return {realmId:'',calendarBase:'free',calendarSpec:null,missingRegion:true,missingCalendar:true,
    daylightProfile:'normal',timeStasis:false,isolateParentUniversal:false,isolationRegionIds:[]};
  if(source!==target)focus=target;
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
  let realmId = calendarSpec?.realmId || base?.realmId || (calendarBase==='free' ? data.boardId || 'free' : gregorianPreset.realmId);
  let daylightProfile = calendarSpec?.daylightProfile || 'normal', timeStasis = calendarSpec?.timeStasis ?? false, isolateParentUniversal = false;
  let daylightRules;
  const isolationRegionIds = [];
  let calendarConflicts,missingCalendar=false;
  // LJ-QUEUE34-REALM: the board's personal setting applies to its default realm, then districts refine it.
  const boardRule = data.materialLibrary?.boardRealmOverride;
  const baseId = data.worldCalendarContext?.mapId || data.boardId || 'japan';
  const scopes = boardRule && (!namedWork || namedWork.realmId===ctx?.board?.realmId)
    ? [{id:'@board:'+baseId,realmOverride:boardRule},...lineage] : lineage;
  for (const row of scopes) {
    let rule = row.realmOverride;
    if(row.calendarConflicts)calendarConflicts=row.calendarConflicts;
    if (rule) {
      const previousRealm=realmId;
      const marker=rule.realmId;
      if(marker || rule.worldCalendar){
        calendarConflicts=undefined;
        if(rule.worldCalendar || marker!==previousRealm)missingCalendar=false;
      }
      if(marker==='CL_P000001' && rule.worldCalendar==='gregorian')rule={...rule,realmId:'gregorian'};
      if(!rule.worldCalendar && scopeNumberQuery(marker) && marker!==realmId){
        const key=calendarReference(data,marker);
        if(key)rule={...rule,realmId:key};
        else missingCalendar=true;
      }
      if(calendarNumberConflict(marker,rule.worldCalendar))missingCalendar=true;
      if (missingCalendar) {
        calendarSpec=null;calendarBase='free';daylightProfile='normal';timeStasis=false;daylightRules=undefined;
      } else if (rule.worldCalendar==='gregorian' || rule.realmId==='gregorian' && !rule.worldCalendar) {
        calendarSpec = null; calendarBase = gregorianPreset.cycleMode; realmId = gregorianPreset.realmId; daylightProfile = 'normal'; timeStasis = false;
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
        } else if (numberedScopeId(rule.realmId) || rule.realmId.startsWith('@work:') || row.scopeKind==='group' || row.scopeKind==='direct' || row.realmOverride===boardRule ||
            data.materialLibrary?.regions?.[row.id] && !data.boardFolderRegions?.[row.id] &&
            !rule.daylightProfile && !rule.timeStasis && !rule.isolateParentUniversal) {
          missingCalendar=true;calendarSpec=null;calendarBase='free';daylightProfile='normal';timeStasis=false;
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
      if(!row.clockOnly)isolationRegionIds.push(idOf(row));
    }
  }
  if(calendarSpec && !calendarSpec.realmId && calendarSpec.cycleMode==='gregorian')calendarSpec=weatherCalendar({realmId},calendarSpec);
  return {realmId,calendarSpec,calendarBase,daylightProfile,timeStasis,isolateParentUniversal,isolationRegionIds,
    ...(daylightRules && {daylightRules}),
    ...(missingCalendar && {missingCalendar}),...(calendarConflicts && {calendarConflicts})};
}

export function materialRegionCalendar(base,regions,id,calendarBase) {
  const realm=resolveWorldCalendar({worldCalendar:base,workCalendarBase:calendarBase,materialLibrary:{regions}},regions?.[id] || scopeNumberQuery(id)?id:null);
  return realm.missingCalendar || calendarBase==='free' ? weatherCalendar(realm) : realm.calendarSpec;
}

const calendarKeys=['months','daysOfMonth','monthParts','startDate','endDate','weekdays','periodIds','seasons'];
const limitsWeather=c=>c?.weatherTypes?.length || c?.excludedWeatherTypes?.length;
export const weatherRestricted=row=>Boolean(limitsWeather(row?.conditions) || limitsWeather(row?.subjectConditions));
export function usesCalendar(row) {
  const limited=c=>calendarKeys.some(key=>c?.[key]?.length);
  return Boolean(weatherRestricted(row) || limited(row?.conditions) || limited(row?.subjectConditions) || limited(row?.eventPreview) ||
    row?.subjectCalendar?.start || (!row?.clearCalendar && (row?.calendar?.start || row?.calendar?.japanSolarTerm)) ||
    row?.eventPreview?.planning);
}

export function fitsLocalCalendar(context,fragment = {},category = {}) {
  if(context?.missingRegion)return false;
  const realm = fragment?.realmId || category?.realmId;
  const spec=context?.calendarSpec;
  const official=fragment.builtin || fragment.officialJapanEvent || fragment.bundledSource || fragment.materialSource?.bundled;
  if(context?.missingCalendar && (realm || usesCalendar(fragment) || usesCalendar(category)))return false;
  if((realm==='gregorian' || !realm && official) && (weatherRestricted(fragment) || weatherRestricted(category))){
    const sky=weatherCalendar(context);
    if(!usesGregorianWeather(sky))return false;
    if(sky?.customWeathers?.length && [fragment.conditions,fragment.subjectConditions,category.conditions,category.subjectConditions]
      .some(c=>[...(c?.weatherTypes || []),...(c?.excludedWeatherTypes || [])].some(id=>!builtinWeather(id,sky))))return false;
  }
  if(spec?.cycleMode==='gregorian' && (realm==='gregorian' || !realm && official)){
    const givenWeek=[fragment.conditions,fragment.subjectConditions,fragment.eventPreview?.planning,category.conditions,category.subjectConditions]
      .some(c=>c?.weekdays?.length);
    return !givenWeek || !spec.weekMode || spec.weekMode==='seven_day';
  }
  if (realm) return realm===(context?.realmId || spec?.realmId || 'gregorian');
  if (!(spec?.months?.length || spec?.cycleMode==='seasonal'))return true;
  return !official ||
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
