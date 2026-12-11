import {boolean, label, list, record} from './file-format.js';
import {inferClimateRegion} from './material-climate-region.js';
import {readPackAttributes} from './work-pack-attributes.js';
import {completePlaceNames} from './place-surface-names.js';

const positive = {type:'integer',minimum:1};
const daylight = {enum:['normal','reversed_season','sunless','endless_day']};
const named = {id:label,name:label,aliases:list(label)};
export const worldCalendarSchema = record({
  cycleMode:{enum:['gregorian','seasonal','months']},timeStasis:boolean,timekeepingNote:label,
  customPeriods:list(record({...named,startTime:label,endTime:label},['id','name'])),
  realmId:label,months:list(record({...named,index:positive,days:positive,season:label},['id','index','name','days'])),
  clockMode:{enum:['24h','twelve_shichen','eight_natural']},weekMode:{enum:['seven_day','ten_day_xun','custom_cycle','none']},
  weekNames:list(label),daylightProfile:daylight,customWeathers:list(record(named,['id','name'])),
});
export const realmOverrideSchema = record({
  realmId:label,worldCalendar:{...worldCalendarSchema,type:['string','object'],pattern:'^gregorian$'},
  daylightProfile:daylight,timeStasis:boolean,isolateParentUniversal:boolean,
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
    if (source.months) spec.months = [...source.months].sort((a,b)=>a.index-b.index);
    inherited.set(parent,spec);
  }
  return inherited.get(parent);
}
export function validateCalendarDefinition(source,path,errors) {
  if (!source || typeof source!=='object') return;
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
  const lookup = id => rows[contexts.aliases?.[id] || id] || contexts.adminNodes?.[id] || data.worldCalendarContext?.places?.[id] || regions[id]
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
    if (!regions[id] && containsRealmOverride(regions)) {
      const personal = data.materialLibrary?.places?.[id];
      const regionId = personal && Object.hasOwn(personal,'climateRegionId') ? personal.climateRegionId : inferClimateRegion(full,data.materialLibrary,data);
      if (regionId && regionId !== id) visit(regions[regionId]);
    } else if (full.climateRegionId && full.climateRegionId !== id) visit(regions[full.climateRegionId]);
    const parentId = full.parentId ?? full.related?.find(e=>e.kind==='within')?.id ?? idOf(full.parents?.[0]) ?? full.adminNodeId;
    if (parentId) visit(parentId);
    lineage.push({...full,...(regions[id]?.realmOverride && {realmOverride:regions[id].realmOverride})});
  }
  visit(focus);
  return lineage;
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
  const isolationRegionIds = [];
  // LJ-QUEUE34-REALM: the board's personal setting applies to its default realm, then districts refine it.
  const boardRule = data.materialLibrary?.boardRealmOverride;
  const baseId = data.worldCalendarContext?.mapId || data.boardId || 'japan';
  const scopes = boardRule && (!namedWork || namedWork.realmId===ctx?.board?.realmId)
    ? [{id:'@board:'+baseId,realmOverride:boardRule},...lineage] : lineage;
  for (const row of scopes) {
    const rule = row.realmOverride;
    if (rule) {
      if (rule.worldCalendar==='gregorian' || rule.realmId==='gregorian' && !rule.worldCalendar) {
        calendarSpec = null; calendarBase = 'gregorian'; realmId = 'gregorian'; daylightProfile = 'normal'; timeStasis = false;
      } else if (rule.worldCalendar) {
        calendarSpec = calendarSpecFor(rule.worldCalendar,rule.worldCalendar.cycleMode ? null : calendarSpec);
        calendarBase = calendarSpec.cycleMode==='gregorian' ? 'gregorian' : 'free';
        timeStasis = calendarSpec.timeStasis ?? timeStasis;
        realmId = rule.worldCalendar.realmId || (rule.worldCalendar.months ? realmId+'/region/'+idOf(row) : realmId);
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
      daylightProfile = rule.daylightProfile ?? daylightProfile;
      timeStasis = rule.timeStasis ?? timeStasis;
      if (rule.isolateParentUniversal !== undefined) {
        isolateParentUniversal = rule.isolateParentUniversal;
        isolationRegionIds.length = 0;
      }
    }
    if (isolateParentUniversal) isolationRegionIds.push(idOf(row));
  }
  return {realmId,calendarSpec,calendarBase,daylightProfile,timeStasis,isolateParentUniversal,isolationRegionIds};
}

export function materialRegionCalendar(base,regions,id) {
  if (!regions?.[id]) return calendarSpecFor(base);
  return resolveWorldCalendar({worldCalendar:base,materialLibrary:{regions}},id).calendarSpec;
}

export function realmMaterialVisible(context,fragment = {},category = {}) {
  const realm = fragment?.realmId || category?.realmId;
  if (realm && realm!==context.realmId) return false;
  if (!context.isolateParentUniversal) return true;
  const region = fragment?.regionId;
  if (!region || region==='@any') return realm===context.realmId;
  return context.isolationRegionIds.includes(region);
}
