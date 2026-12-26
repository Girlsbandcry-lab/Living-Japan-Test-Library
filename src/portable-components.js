import { text, label, identifier, shortId, boolean, list, record, inspect } from './file-format.js';
import { WRAPPER_IDS } from './wrapper-modes.js';
import {calendarMonthDays,calendarWeekLength} from './material-calendar-axis.js';
import { activeConditionRow, authorTimePeriods, materialDaylightLabels, validateConditions } from './material-conditions.js';
import { spatialMaterialFormat, spatialMaterialRelease } from './spatial-material-source.js';
import {isEnvironmentDirectory} from './material-subject-targets.js';
import {isMaterialNumber,publishedAddress} from './material-numbers.js';
import {builtinPlaceParent} from './place-taxonomy-v3.js';
import {TIME_BAND_LABELS} from './peer-period-profiles.js';
import {tnWakeModes} from './tn-auto-regional.js';
import {worldCalendarSchema, realmOverrideSchema, validateCalendarDefinition,materialRegionCalendar} from './world-calendar.js';

// LJ-PORTABLE-COMPONENTS-20261119: publication files describe reusable content and exact component versions.
const base = {
  mapId: identifier,
  authorId: identifier,
  workId: identifier,
  title: label,
  version: { type: 'integer', minimum: 1 },
};
const layers = ['TN', 'EX', 'IN', 'EV'];
const switchMap = record(Object.fromEntries(layers.map((key) => [key, boolean])));
const key = label,
  nonnegative = { type: 'integer', minimum: 0 };
const condition = record({
  months: list({ type: 'integer', minimum: 1 }),
  monthParts: list({ type: 'integer', minimum: 0, maximum: 2 }),
  weekdays: list({ type: 'integer', minimum: 0 }),
  daysOfMonth: list({ type: 'integer', minimum: 1 }),
  startDate: text,
  endDate: text,
  startTime: text,
  endTime: text,
  weatherTypes: list(label),periodIds:list(label),seasons:list(label),
});
const headingMode = { enum: ['formal', 'category', 'none'] };
const timeWeights = {type:'object',propertyNames:label,additionalProperties:{
  type:'object',propertyNames:label,additionalProperties:{type:'integer',minimum:-6,maximum:3},
}};
export const spatialCategoryFields = {realmId:label,spatialKind:{enum:['folder','leaf']},badgeText:text,expansionTag:text,defaultExpansionTag:text,
  activationKeywords:list(label),priorityKeywords:list(label),defaultPriorityKeywords:list(label),headingMode,displayTitle:text,timeWeights};
const region = record({ id: key, name: label, parentId: key, prefectureCodes: list(label),realmOverride:realmOverrideSchema }, ['id', 'name']);
const calendarPoint = record({ month: {type:'integer',minimum:1}, day: {type:'integer',minimum:-1},
  weekday:{type:'integer',minimum:0}, ordinal:{type:'integer',minimum:-1}, offsetDays:{type:'integer'} }, ['month']);
const paragraphNumbers = list(nonnegative);
const eventCalendar = record({ start: calendarPoint, end: calendarPoint, event:boolean, leadDays: nonnegative, tailDays: nonnegative, dayPart: {enum:['day','night']},
  japanSolarTerm: boolean, additionalDates: list(record({start:calendarPoint,end:calendarPoint},['start','end'])),
  timeWindows: list(record({from:{enum:authorTimePeriods},to:{enum:authorTimePeriods}},['from','to'])),
  phaseParagraphs: record({before:paragraphNumbers,during:paragraphNumbers,after:paragraphNumbers}) });
const transitionMinutes={type:['integer','null'],minimum:0};
const commonRules={subjectConditions:condition,subjectCalendar:eventCalendar,transitionMinutes,
  eventLeadDays:{type:['integer','null'],minimum:0,maximum:15},
  keywordGate:boolean,keywordSliceIds:{type:'object',propertyNames:label,additionalProperties:list(key)}};

// LJ-PILOT-KEYWORD-IDS · 没挑到的切片留下空表。删词键反而会让该词匹配整条。
export function remapKeywordSliceIds(assignments,resolve) {
  return Object.fromEntries(Object.entries(assignments).map(([word,ids])=>
    [word,[...new Set(ids.map(resolve).filter(Boolean))]]));
}
const environmentConditions=record({...condition.properties,daylightProfile:{enum:['',...Object.keys(materialDaylightLabels)]}});
const workOrigin = record({
  authorId:identifier, workId:identifier, version:base.version, title:label, sourceId:key,
},['authorId','workId','version']);
const sourceFields={targetId:key,origin:workOrigin,upstream:list(workOrigin)};
const category = record(
  { id:key, name:label, parentId:key, layer:{enum:layers}, adultOnly:boolean, wakeMode:{enum:tnWakeModes}, semanticEmission:{enum:['auto','skip','flatten','subject_only']}, environmentKind:{enum:['folder','subject']},authorRegionId:key, regionWakeModes:{type:'object',additionalProperties:{enum:tnWakeModes}}, canonicalId:key,
    nodeRole:{enum:['place_type','material_tag','category']}, ...spatialCategoryFields,...commonRules,...sourceFields },
  ['id', 'name', 'layer'],
);
const eventPlanning = record({
  leadDays: nonnegative, note: text, weekdays: list({ type: 'integer', minimum: 0 }),
  months: list({ type: 'integer', minimum: 1 }), floatingSession: boolean,
  dates: list(record({ start: calendarPoint, end: calendarPoint }, ['start','end'])), yearCycle: list(nonnegative),
});
const venueLinks = list(record({name:label,id:text},['name','id']));
const venueScopes = list(record({ area: list(label), areaId:text, areaNames:list(label), names: list(label), anchors: list(label), links:venueLinks }));
const eventPreview = record({
  placeNames: list(label), venueTypeIds:list(key), planning: eventPlanning, requiresYear: boolean, timingNote: text,
  startTime:text,endTime:text,weatherTypes:list(label),defaultVenueTypeIds:list(key),scheduledAccess:{enum:['automatic','linked']},
  scheduledLeadDays:{type:'integer',minimum:0,maximum:15},
  venueScopes, placeLinks:venueLinks, leadOnly:boolean, localScope:boolean, defaultVenueScopes:venueScopes, defaultPlaceNames:list(label), defaultPlaceLinks:venueLinks,
});
const placeScene=record({
  sliceLabel:text, activationKeywords:list(label), conditions:condition, calendar:eventCalendar,
  destinations:list(record({categoryId:key,shortNumber:key},['categoryId','shortNumber'])),
},['sliceLabel','activationKeywords','destinations']);
const fragment = record(
  { id: key, title: label, headingMode, displayTitle: text, categoryId: key, regionId: key, inheritRegion:boolean, realmId:label, body: text, conditions: condition, calendar:eventCalendar, eventPreview,...sourceFields,supplement:boolean,
    typeId:label, type:label, summary:text, subjectName:label, environmentRole:{enum:['base','slice']}, adultOnly:boolean, ownBody:boolean,standingBody:boolean,familyId:label,
    ...commonRules,subjectConditions:environmentConditions,venueTypeIds:list(key),subjectId:key, activationKeywords:list(label), bodyRef:record({hash:{type:'string',pattern:'^[a-f0-9]{64}$'},hasText:boolean,charCount:nonnegative},['hash','hasText','charCount']),
    pendingCondition:boolean, sourcePath:text, dateTrigger:boolean, defaultEnabled:boolean, manualOnly:boolean, scopeNote:text, sliceLabel:text, placeScene },
  ['id', 'title', 'categoryId', 'regionId', 'body'],
);
const binding = record({ entityId: shortId, categoryId: key, enabled: boolean }, ['entityId', 'categoryId']);
const settings = record({
  masterEnabled: boolean,
  diagnostics: boolean,
  namedPlaceBodiesEnabled: boolean,
  migratedCurrentSummaryDefaultV3: boolean,
  placeExpansion: record({
    currentSummary: { enum: ['always','withoutBody','off'] },
    grandparentEnabled: boolean, grandparentSummary: boolean, grandparentPeersEnabled: boolean,
    grandparentPeerLimit: nonnegative, grandparentPeerSummaries: nonnegative, outerAreaEnabled: boolean,
    parentEnabled: boolean, parentSummary: boolean, parentPeersEnabled: boolean, parentPeerLimit: nonnegative, parentPeerSummaries: nonnegative,
    onlyIntroducedOrFavorite: boolean, showOmitted: boolean, timeOfDayWeighting: boolean, memberSceneQuotas: boolean, compactBranchNames: boolean,
    members: { enum: ['all','areas','off'] }, memberPerCategory: nonnegative,
    memberSummaries: nonnegative, memberLimit: nonnegative, peers: boolean, peerSummaries: nonnegative,
    peerLimit: nonnegative, containerPeers: boolean,
  }),
  skipUserLocationInput: boolean,
  peerSelectionMode: { enum: ['fixed', 'redraw'] },
  historyDepth: nonnegative,
  wrapperMode: { enum: WRAPPER_IDS },
  favoritePlaceIds: list(shortId),
  hiddenPlaceIds: list(shortId),
  placeSwitches: { type: 'object', propertyNames: shortId, additionalProperties: boolean },
  layers: switchMap,
  textScript: { enum: ['simplified', 'traditional'] },
  peerQuotaScene: label,
  peerUniformQuota: { type: 'integer', minimum: 0, maximum: 20 },
  adultPlacesMode: { enum: ['hidden','preset','night_open'] },
  peerQuotaProfiles: list(record({ id: identifier, name: label, baseScene: identifier, quotas: { type: 'object', additionalProperties: nonnegative } }, ['id','name','quotas'])),
  peerSceneOverrides: { type: 'object', additionalProperties: { type: 'object', additionalProperties: nonnegative } },
  peerPlaceQuotas: { type: 'object', additionalProperties: nonnegative },
  currentUserBoundary: record({ start: text, end: text }, ['start', 'end']),
  channelTags: record(Object.fromEntries(layers.map((k) => [k, record({ priority: list(label), excluded: list(label) })]))),
});
const wrapper = record({ top: text, bottom: text }, ['top', 'bottom']);
const wrappers = record(
  Object.fromEntries(WRAPPER_IDS.map((k) => [k, wrapper])),
);
const component = record(
  {
    type: { enum: ['map', 'places', 'materials', 'config'] },
    mapId: identifier,
    authorId: identifier,
    workId: identifier,
    version: base.version,
    use: { enum: ['required', 'recommended', 'optional'] },
    group: identifier,
  },
  ['type', 'mapId', 'authorId', 'version', 'use'],
);
const group = record({ id: identifier, label: label, mode: { enum: ['one', 'together'] } }, [
  'id',
  'label',
  'mode',
]);
function schema(format, title, fields, required) {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title,
    ...record({ $schema: text, format: { const: format }, schemaVersion: { const: 1 }, ...base, ...fields }, [
      'format',
      'schemaVersion',
      ...Object.keys(base),
      ...required,
    ]),
  };
}
export const componentSchemas = {
  'living-japan-materials': schema(
    'living-japan-materials',
    '活点地图 词条包',
    { precompiled:{const:1},worldCalendar:worldCalendarSchema,realmId:label,calendarWorkId:identifier,categories: list(category), regions: list(region), fragments: list(fragment), bindings: list(binding),
      lineageId:{type:'string',pattern:'^[a-zA-Z0-9][a-zA-Z0-9_-]*/[a-zA-Z0-9][a-zA-Z0-9_-]*$'},basedOn:workOrigin,upstream:list(workOrigin) },
    ['categories', 'fragments'],
  ),
  'living-japan-config': schema('living-japan-config', '活点地图 可分享配置', { settings, wrappers }, []),
  'living-japan-collection': schema(
    'living-japan-collection',
    '活点地图 整合包清单',
    { components: list(component), groups: list(group) },
    ['components'],
  ),
};
export function componentKey(r) {
  return JSON.stringify([r.type, r.mapId, r.authorId, r.type === 'map' ? null : r.workId]);
}
export function validateComponentFile(file) {
  if (file?.format === spatialMaterialFormat) {
    try { file = spatialMaterialRelease(file); }
    catch (error) { return {valid:false, errors:[{path:'$.subjects',message:error.message}]}; }
  }
  if (!Object.hasOwn(componentSchemas, file?.format)) {
    return {valid:false, errors:[{path:'$.format', message:'不支持的作品文件格式'}]};
  }
  const errors = [],
    issue = (path, message) => errors.push({ path, message });
  if (file.format==='living-japan-materials' && Array.isArray(file.fragments)) {
    // Earlier author files can include external notes. The current portable schema describes only retained fields.
    if (Array.isArray(file.categories)) file={...file,categories:file.categories.map(activeConditionRow)};
    file={...file,fragments:file.fragments.map(row=>{
      if(!row || typeof row!=='object')return row;
      const {sourceNotes,sourceCondition,pendingCondition,...fragment}=activeConditionRow(row);
      if(pendingCondition!==undefined)fragment.pendingCondition=typeof pendingCondition==='string'?Boolean(pendingCondition):pendingCondition;
      return fragment;
    })};
  }
  inspect(file, componentSchemas[file.format], '$', errors);
  if (!errors.length && file.format==='living-japan-materials') {
    validateCalendarDefinition(file.worldCalendar,'$.worldCalendar',errors);
    for (const [i,region] of (file.regions || []).entries()) validateCalendarDefinition(region.realmOverride?.worldCalendar,'$.regions['+i+'].realmOverride.worldCalendar',errors);
  }
  if (errors.length) return { valid: false, errors };
  function table(name) {
    const map = new Map();
    for (const [i, row] of (file[name] || []).entries()) {
      if (map.has(row.id)) issue('$.' + name + '[' + i + '].id', '同类记录编号重复');
      map.set(row.id, row);
    }
    return map;
  }
  function tree(name, map) {
    const checked = new Set();
    for (const [i, r] of (file[name] || []).entries()) {
      let cur = r;
      const path = new Set();
      while (cur && !checked.has(cur.id)) {
        if (path.has(cur.id)) {
          issue('$.' + name + '[' + i + '].parentId', '上级关系循环');
          break;
        }
        path.add(cur.id);
        const parent = map.get(cur.parentId);
        if (!parent && name==='categories' && builtinPlaceParent(file,cur)) break;
        if (cur.parentId && (!parent || (r.layer && parent.layer !== r.layer))) {
          issue('$.' + name + '[' + i + '].parentId', '缺少相同词条通道的上级');
          break;
        }
        cur = parent;
      }
      for (const id of path) checked.add(id);
    }
  }
  if (file.format === 'living-japan-materials') {
    const categories = table('categories'),
      regions = table('regions');
    const regionTable=Object.fromEntries(regions);
    const subjects = new Set(file.fragments.map(f=>f.subjectId).filter(Boolean));
    const pieces=table('fragments');
    for (const f of pieces.values()) {
      if (['IN','EX'].includes(categories.get(f.categoryId)?.layer) && !f.ownBody) subjects.add(f.id);
    }
    tree('categories', categories);
    tree('regions', regions);
    for (const [i,c] of file.categories.entries()) {
      for (const period of Object.keys(c.timeWeights?.gregorian || {})) {
        if (!Object.hasOwn(TIME_BAND_LABELS,period)) issue('$.categories['+i+'].timeWeights.gregorian.'+period,'找不到该公历时段');
      }
    }
    const sceneNumbers=new Set();
    for (const [i, f] of file.fragments.entries()) {
      const at = '$.fragments[' + i + ']';
      if (f.placeScene) {
        const destinations=f.placeScene.destinations;
        if (categories.get(f.categoryId)?.layer!=='EV' || !destinations.length) issue(at+'.placeScene','活动缺少对应的场所分类');
        const types=new Set();
        for (const [j,{categoryId,shortNumber}] of destinations.entries()) {
          const target=at+'.placeScene.destinations['+j+']';
          if (!/^(IN|EX)_C/.test(categoryId) || !publishedAddress(categoryId) || types.has(categoryId))
            issue(target+'.categoryId','场所分类未登记或在同一篇中重复');
          if (!shortNumber.startsWith(categoryId.slice(0,3)+'S') || !publishedAddress(shortNumber) || sceneNumbers.has(shortNumber))
            issue(target+'.shortNumber','场所切片编号未登记、层级不符或重复');
          types.add(categoryId);
          sceneNumbers.add(shortNumber);
        }
      }
      if (!categories.has(f.categoryId)) issue(at + '.categoryId', '找不到词条分类');
      if (f.regionId !== '@any' && !regions.has(f.regionId)) issue(at + '.regionId', '找不到适用地域');
      const spec=materialRegionCalendar(file.worldCalendar,regionTable,f.regionId);
      try {
        validateConditions(f.conditions || {},spec);
        validateConditions(f.subjectConditions || categories.get(f.categoryId)?.subjectConditions || {},spec);
        if (f.eventPreview?.planning) validateConditions(f.eventPreview.planning,spec);
      } catch (e) {
        issue(at + '.conditions', e.message);
      }
      const calendar = f.calendar, c = f.conditions || {};
      if (f.dateTrigger && !(calendar?.start || c.startDate || c.months?.length || c.monthParts?.length)) issue(at+'.dateTrigger','按日期独立取用需有日期条件');
      if (calendar || f.eventPreview?.planning?.dates?.length) {
        if (calendar && !calendar.start && (calendar.end || calendar.event || calendar.leadDays || calendar.tailDays || calendar.phaseParagraphs || calendar.additionalDates?.length)) issue(at+'.calendar.start','活动日期缺少起点');
        const points=[['start',calendar?.start],['end',calendar?.end]];
        for (const [index,span] of (f.eventPreview?.planning?.dates || []).entries()) points.push(['planning.dates['+index+'].start',span.start],['planning.dates['+index+'].end',span.end]);
        for (const [index,span] of (calendar?.additionalDates||[]).entries()) {
          points.push(['additionalDates['+index+'].start',span.start],['additionalDates['+index+'].end',span.end]);
        }
        for (const [name,point] of points) {
          if (!point) continue;
          const last=calendarMonthDays(2000,point.month,spec), cycle=calendarWeekLength(spec);
          const fixed=last && point.day!==undefined && (point.day===-1 || point.day>=1 && point.day<=last);
          const weekday=last && point.weekday!==undefined && point.weekday < cycle && (point.ordinal===-1 || point.ordinal>=1 && point.ordinal<=(spec ? Math.ceil(last/cycle) : 5));
          if (!(fixed && point.weekday===undefined && point.ordinal===undefined && point.offsetDays===undefined ||
            weekday && point.day===undefined && Number.isSafeInteger(point.offsetDays ?? 0))) issue(at+'.calendar.'+name,'请填写有效月日，或指定该月第几个星期几及前后天数');
        }
      }
    }
    const pairs = new Set();
    const library=file.bindings?.length && {categories:Object.fromEntries(categories),fragments:Object.fromEntries(pieces)};
    for (const [i, b] of (file.bindings || []).entries()) {
      const pair = JSON.stringify([b.entityId, b.categoryId]);
      if (pairs.has(pair) || !(categories.has(b.categoryId) || subjects.has(b.categoryId) || isMaterialNumber(b.categoryId.split('/').at(-1))))
        issue('$.bindings[' + i + ']', '地点与词条分类的挂接重复或缺少分类');
      else if (!subjects.has(b.categoryId) && isEnvironmentDirectory(library,b.categoryId))
        issue('$.bindings[' + i + ']', '天气与活动的目录不能挂接，请选择具体词条');
      pairs.add(pair);
    }
  } else if (file.format === 'living-japan-config') {
    const boundary = file.settings?.currentUserBoundary;
    if (boundary && Boolean(boundary.start.trim()) !== Boolean(boundary.end.trim()))
      issue('$.settings.currentUserBoundary', '本轮输入的开始、结束标签应成对填写，或同时留空');
    if (!Object.keys(file.settings || {}).length && !Object.keys(file.wrappers || {}).length)
      issue('$', '缺少可分享的设置或包裹提示词');
  } else {
    const groups = table('groups'),
      refs = new Set(),
      members = new Map();
    if (!file.components.length) issue('$.components', '整合包需引用组件');
    for (const [i, r] of file.components.entries()) {
      const at = '$.components[' + i + ']',
        id = componentKey(r);
      if (r.type === 'map' ? r.workId !== undefined : !r.workId)
        issue(at + '.workId', '地图按地图和作者识别，其他组件须填作品编号');
      if (refs.has(id)) issue(at, '同一组件重复或版本冲突');
      refs.add(id);
      if (r.group) {
        if (!groups.has(r.group)) issue(at + '.group', '找不到所属选择组');
        members.set(r.group, (members.get(r.group) || 0) + 1);
      }
    }
    for (const g of groups.values())
      if ((members.get(g.id) || 0) < 2) issue('$.groups', '选择组 ' + g.id + ' 需要至少两个成员');
  }
  return { valid: !errors.length, errors };
}
// LJ-PUBLICATION-CONFLICT-20261119: object ordering does not change a release; same-version content changes require confirmation.
export function samePublicationContent(left, right) {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length &&
      left.every((value, index) => samePublicationContent(value, right[index]));
  }
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  const keys = Object.keys(left);
  const numbered = left.format === right.format && ['living-japan-map','living-japan-author-places'].includes(left.format);
  return keys.length === Object.keys(right).length &&
    keys.every(key => {
      if (!Object.hasOwn(right, key)) return false;
      if (numbered && key === 'places' && Array.isArray(left.places) && Array.isArray(right.places)) {
        if (left.places.length !== right.places.length) return false;
        const byId = new Map(right.places.map(row => [row.id, row]));
        return left.places.every(row => samePublicationContent(row, byId.get(row.id)));
      }
      return samePublicationContent(left[key], right[key]);
    });
}

const publicationTypes = {
  'living-japan-map': 'map',
  'living-japan-author-places': 'places',
  'living-japan-materials': 'materials',
  [spatialMaterialFormat]: 'materials',
  'living-japan-config': 'config',
  'living-japan-collection': 'collection',
};
export function publicationVersionKey(file) {
  const type = publicationTypes[file.format];
  return type ? componentKey({ ...file, type }) + '@' + file.version : null;
}
export function indexPublications(files) {
  const supplied = new Map();
  for (const file of files) {
    const key = publicationVersionKey(file);
    if (!key) continue;
    const existing = supplied.get(key);
    if (!existing) supplied.set(key, { file, conflict: false });
    else if (!existing.conflict && !samePublicationContent(existing.file, file)) existing.conflict = true;
  }
  return supplied;
}
export function checkCollectionFiles(collection, files) {
  const supplied = indexPublications(files);
  return collection.components.map((ref) => {
    const entry = supplied.get(componentKey(ref) + '@' + ref.version);
    return { ...ref, available: Boolean(entry && !entry.conflict), ...(entry?.conflict && { conflict: true, sameVersionModified: true }) };
  });
}
