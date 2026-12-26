// LJ-AUTHOR-FILE-20261119: the validator and the portable JSON Schema use the same field definitions.
import { WRAPPER_IDS } from './wrapper-modes.js';
import { isOfficialPlaceNumber, isWorkPlaceId, isWorkExclusiveId, legacyOfficialExclusiveId, parseLegacyOfficialExclusiveId,
  reserveWorkExclusiveId, workPlaceIdPattern, workIdentityPart, workNamespace } from './place-numbers.js';

import { text, label, identifier, shortId, boolean, list, record, inspect } from './file-format.js';
import { componentSchemas, validateComponentFile } from './portable-components.js';
import { spatialMaterialFormat } from './spatial-material-source.js';
import { activeConditionRow, validateConditions } from './material-conditions.js';
import {worldCalendarSchema, realmOverrideSchema, resolveWorldCalendar, validateCalendarDefinition} from './world-calendar.js';
import { normalizeLivingAreaBoundary } from './living-area-draw.js';
import { boardContainerTypeError } from './board-region-containers.js';

const coordinate = record({
  latitude: { type: 'number', minimum: -90, maximum: 90 },
  longitude: { type: 'number', minimum: -180, maximum: 180 },
  mapX: { type: 'number', minimum: 0, maximum: 1 },
  mapY: { type: 'number', minimum: 0, maximum: 1 },
  mapId: label,
});
const spatialFields = {
  id: { ...shortId, pattern: '^(?!0000[0-3]$)[0-9A-T][0-9A-Z]{4}$' },
  name: label,
  originalName: text,
  parentId: { type: ['string', 'null'], pattern: shortId.pattern },
  fullNames: list(label),
  searchAliases: list(label),
  type: label,
  displayType: label,
  typeId: label,
  regionCode: label,
  realmOverride: realmOverrideSchema,
  coordinates: { ...coordinate, type: ['object', 'null'] },
};
const mapPlace = record(spatialFields, ['id', 'name']);
const anchorCoordinates = record({latitude:coordinate.properties.latitude, longitude:coordinate.properties.longitude},
  ['latitude','longitude']);
const reserveAnchor = record({ id:spatialFields.id, name:label, type:label, typeId:{...label,type:['string','null']},
  anchorRole:label, regionCode:label, adminNodeId:{...shortId,type:['string','null']},
  coordinates:{...anchorCoordinates,type:['object','null']}, parentIds:list(spatialFields.id), referenceIds:list(spatialFields.id) },
  ['id','name','type','typeId','anchorRole','regionCode','adminNodeId','coordinates','parentIds']);
const authorExclusiveCondition = record({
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
const publicPlaceId = { type: 'string', pattern: '^(?:' + spatialFields.id.pattern.slice(1, -1) + '|' + workPlaceIdPattern + ')$' };
const workParentId = { type: ['string', 'null'], pattern: '^(?:[0-9A-T][0-9A-Z]{4}|' + workPlaceIdPattern + ')$' };
const workHeaderId = { type: 'string', pattern: '^' + workIdentityPart + '$' };
const legacyOfficialReference = record({placeId:spatialFields.id,seq:{type:'integer',minimum:1}},['placeId','seq']);
const lineageOf = file => file.lineageId || file.authorId + '/' + file.workId;
function matchesOfficialReference(row,ref,official) {
  const id = legacyOfficialExclusiveId(ref);
  return Boolean(id && ref.placeId===row.id && (official === undefined || official?.ids.has(id)));
}
function officialReferenceFromLegacy(row,id,official) {
  const ref = parseLegacyOfficialExclusiveId(id,row.id);
  if (!matchesOfficialReference(row,ref,official))
    throw new Error('地点 ' + row.id + ' 找不到可继承的官方旧词条，请从作品中移出该个人编号');
  return ref;
}
export function upgradeLegacyWorkExclusiveIds(source,official = null) {
  const file = structuredClone(source);
  for (const row of file.places) {
    for (const entry of row.exclusiveEntries || []) {
      if (entry.id.startsWith('@work:')) continue;
      if (entry.id.startsWith('pex_')) {
        const ref = officialReferenceFromLegacy(row,entry.id,official);
        const sequence = (ref.seq - 1) * 36 ** 5 + parseInt(ref.placeId,36);
        entry.id = '@work:' + official.lineageId + '/ex_' + String(sequence).padStart(4,'0');
        entry.legacyOfficialEntry = ref;
      } else entry.id = reserveWorkExclusiveId(file);
    }
    const oldWithdrawals = row.withdrawnExclusiveEntryIds?.filter(id=>id.startsWith('pex_'));
    if (oldWithdrawals?.length) {
      row.withdrawnLegacyOfficialEntries = [...(row.withdrawnLegacyOfficialEntries || []),
        ...oldWithdrawals.map(id=>officialReferenceFromLegacy(row,id,official))];
      row.withdrawnExclusiveEntryIds = row.withdrawnExclusiveEntryIds.filter(id=>!id.startsWith('pex_'));
      if (!row.withdrawnExclusiveEntryIds.length) delete row.withdrawnExclusiveEntryIds;
    }
  }
  return file;
}
const authorExclusiveEntry = record(
  {
    id: label,
    legacyOfficialEntry: legacyOfficialReference,
    title: label,
    typeId: label, type: label, summary: text,
    enabled: boolean,
    conditions: authorExclusiveCondition,
    activationKeywords: list(label),
    supersededEventIds: list(label),
    body: text,
  },
  ['id', 'title', 'body'],
);
const subMapPosition = record(
  {
    mapId: label,
    u: { type: 'number', minimum: 0, maximum: 1 },
    v: { type: 'number', minimum: 0, maximum: 1 },
  },
  ['u', 'v'],
);
const materialFileFields = componentSchemas['living-japan-materials'].properties;
const workbenchMaterialItem = record(
  {
    ...materialFileFields.fragments.items.properties,
    ch: { enum: ['TN', 'IN', 'EX', 'EV'] },
    branch: text,
    cond: text,
    eventVenueNames: list(label),
  },
  ['id', 'ch', 'title', 'body'],
);
const workbenchChecklistItem = record(
  {
    id: label,
    done: boolean,
    kind: { enum: ['PLACE', 'SLICE', 'MAT'] },
    name: label,
    parent: text,
    brief: text,
    targetRef: text,
  },
  ['id', 'done', 'kind', 'name'],
);
const workbenchEvalPackSuggestion = record(
  {
    category: { enum: ['official-mat', 'region-poi', 'author-work', 'personal-save'] },
    packId: text,
    label: text,
    reason: text,
  },
  ['category'],
);
const workbenchCopilotConfig = record(
  {
    selectedProfileId: text,
    followSharedProfile: boolean,
    worldNotes: text,
    stageProseEnabled: boolean,
    stageProseText: text,
    includeMainStory: boolean,
    surveyCustomText: text,
    scaleLabel: text,
    mountCharWorldbook: boolean,
    discussionStarted: boolean,
    bookNames: list(text),
    checkedBookKeys: list(text),
    mountWorkshopWorldbook: boolean,
    workshopWorldbookName: text,
    batchSize: { type: 'integer', minimum: 1, maximum: 64 },
    evalSummary: text,
    evalPackSuggestions: list(workbenchEvalPackSuggestion),
  },
  [],
);
const authorPlace = record(
  {
    ...spatialFields,
    id: publicPlaceId,
    parentId: workParentId,
    mapStationId: workParentId,
    subtype: text,
    hasSubMap: boolean,
    subMapImage: text,
    subMapTitle: text,
    subMapPos: { ...subMapPosition, type: ['object', 'null'] },
    livingAreaSourceAdminId: { ...label, type: ['string', 'null'] },
    boundaryGeometry: { ...record({
      type: { const: 'Polygon' },
      coordinates: list(list(list({ type: 'number' }))),
    }, ['type', 'coordinates']), type: ['object', 'null'] },
    summary: text,
    body: { type: ['string', 'null'] },
    defaultEnabled: boolean,
    exclusiveEntries: list(authorExclusiveEntry),
    exclusiveEntryOrder: list({ ...legacyOfficialReference, type:['string','object'],
      pattern:'^@work:' + workNamespace + '/ex_[0-9]{4,}$' }),
    withdrawnExclusiveEntryIds: list(label),
    withdrawnLegacyOfficialEntries: list(legacyOfficialReference),
  },
  ['id'],
);
const switches = record({ TN: boolean, EX: boolean, IN: boolean, EV: boolean });
const placeSource = record({
  placeId:publicPlaceId,authorId:identifier,workId:identifier,version:{type:'integer',minimum:1},
  title:label,exclusiveEntryIds:list(label),
},['placeId','authorId','workId','version']);
const packScope = {
  packKind: { enum: ['board-addon', 'standalone-board'] },
  calendarBase: { enum: ['gregorian', 'free'] },
  worldCalendar: worldCalendarSchema,
  fictionalStageBoost: boolean,
  targetBoardId: identifier,
  requiredRegionPackIds: list(identifier),
};
export const authorFileSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: '活点地图 地图作者文件',
  ...record(
    {
      $schema: text,
      format: { const: 'living-japan-author-places' },
      ...packScope,
      schemaVersion: { enum: [1,2] },
      mapId: identifier,
      authorId: identifier,
      workId: identifier,
      title: label,
      version: { type: 'integer', minimum: 1 },
      places: list(authorPlace),
      placeDependencies: list(placeSource),
      placeOrigins: list(placeSource),
      reserveAnchors: list(reserveAnchor),
      lineageId: { type: 'string', pattern: '^' + workNamespace + '$' },
      basedOn: record({ authorId: identifier, workId: identifier, version: { type: 'integer', minimum: 1 }, title: label },
        ['authorId', 'workId', 'version', 'title']),
      nextPlaceSeq: { type: 'integer', minimum: 1 },
      nextExclusiveSeq: { type: 'integer', minimum: 1 },
      withdrawnPlaceIds: list(publicPlaceId),
      credits: list(label),
      workbenchMaterials: list(workbenchMaterialItem),
      workbenchRegions: materialFileFields.regions,
      workbenchCategories: materialFileFields.categories,
      workbenchChecklist: list(workbenchChecklistItem),
      workbenchCopilot: workbenchCopilotConfig,
      defaultSettings: record({
        masterEnabled: boolean,
        namedPlaceBodiesEnabled: boolean,
        layers: switches,
        historyDepth: { type: 'integer', minimum: 0 },
        wrapperMode: { enum: WRAPPER_IDS },
        textScript: { enum: ['simplified', 'traditional'] },
      }),
    },
    ['format', 'schemaVersion', 'mapId', 'authorId', 'workId', 'title', 'version', 'places'],
  ),
};

const sheet = record(
  {
    id: identifier,
    name: label,
    image: { type: 'string', pattern: '^data:image/(png|jpeg|webp|svg[+]xml);base64,[A-Za-z0-9+/]+={0,2}$' },
  },
  ['id', 'name', 'image'],
);

// LJ-023: require actual PNG dimensions, image data and a complete end chunk.
function completePng(bytes) {
  if (!bytes.startsWith('\x89PNG\r\n\x1a\n') || bytes.length < 45) return false;
  const uint32 = offset => (
    bytes.charCodeAt(offset) * 0x1000000 + bytes.charCodeAt(offset + 1) * 0x10000 +
    bytes.charCodeAt(offset + 2) * 0x100 + bytes.charCodeAt(offset + 3)
  );
  if (uint32(8) !== 13 || bytes.slice(12, 16) !== 'IHDR' || !uint32(16) || !uint32(20)) return false;
  let hasImage = false;
  for (let offset = 33; offset + 12 <= bytes.length;) {
    const length = uint32(offset);
    const kind = bytes.slice(offset + 4, offset + 8);
    const next = offset + length + 12;
    if (next > bytes.length) return false;
    if (kind === 'IDAT' && length > 0) hasImage = true;
    if (kind === 'IEND') return length === 0 && next === bytes.length && hasImage;
    offset = next;
  }
  return false;
}
export const mapFileSchema = {
  $schema: authorFileSchema.$schema,
  title: '活点地图 地图地点文件',
  ...record(
    {
      $schema: text,
      format: { const: 'living-japan-map' },
      ...packScope,
      workId: identifier,
      schemaVersion: { const: 1 },
      mapId: identifier,
      baseBoardId: identifier,
      mapName: label,
      boardIntroduction: text,
      authorId: identifier,
      version: { type: 'integer', minimum: 1 },
      places: list(mapPlace),
      sheets: list(sheet),
      withdrawnIds: list(spatialFields.id),
    },
    ['format', 'schemaVersion', 'mapId', 'baseBoardId', 'mapName', 'authorId', 'version', 'places'],
  ),
};

// LJ-COORDINATE-TARGET-20261119: an authored position must use a coordinate system the selected map can display.
export function validateMapCoordinates(places, { baseBoardId, sheets, canProject } = {}) {
  const errors = [];
  const sheetIds = new Set((sheets || []).map(sheet => sheet.id || sheet.path));
  for (const [index, place] of places.entries()) {
    const c = place.coordinates;
    if (c == null) continue;
    const geographic = Number.isFinite(c.latitude) && Number.isFinite(c.longitude);
    const issue = message => errors.push({ path: `$.places[${index}].coordinates`, message: `地点 ${place.id}：${message}` });
    if (baseBoardId === 'japan') {
      if (!geographic) issue('日本底图使用经纬度，请填写经度和纬度');
      continue;
    }
    if (baseBoardId !== 'standalone' && sheets === undefined) continue;
    if (c.mapId) {
      if (!sheetIds.has(c.mapId)) issue('图内位置引用了不属于此地图的分片 ' + c.mapId);
    } else if (baseBoardId === 'standalone') issue('自带图幅使用图内位置，请选择已附的分片');
    else if (!geographic || !sheets.some(sheet => canProject?.(c, sheet))) issue('此经纬度无法定位到现有图幅，请填写有效图内位置');
  }
  return { valid: !errors.length, errors };
}

export function activePlaceConditions(file) {
  if (file?.format!=='living-japan-author-places') return file;
  const current={...file};
  for (const key of ['workbenchMaterials','workbenchCategories']) {
    if (Array.isArray(file[key])) current[key]=file[key].map(activeConditionRow);
  }
  if (Array.isArray(file.places)) current.places=file.places.map(row=>Array.isArray(row?.exclusiveEntries)
    ? {...row,exclusiveEntries:row.exclusiveEntries.map(activeConditionRow)} : row);
  return current;
}

export function validateContentFile(value, { knownBoards, strictWorkRelease = false, officialLegacyEntries, readingStoredRelease = false } = {}) {
  if (value?.format === spatialMaterialFormat || Object.hasOwn(componentSchemas, value?.format)) return validateComponentFile(value);
  const errors = [];
  const isMap = value?.format === 'living-japan-map';
  if (!isMap) value=activePlaceConditions(value);
  inspect(value, isMap ? mapFileSchema : authorFileSchema, '$', errors);
  if (errors.length) return { valid: false, errors };
  validateCalendarDefinition(value.worldCalendar,'$.worldCalendar',errors);
  const calendarData = value.worldCalendar || value.places.some(row=>row.realmOverride)
    ? {worldCalendar:value.worldCalendar,canonicalPlaceContexts:{rows:Object.fromEntries(value.places.map(row=>[row.id,row]))}} : null;
  if (value.targetBoardId && value.targetBoardId !== value.mapId)
    errors.push({ path: '$.targetBoardId', message: '母板块须与文件的地图编号一致' });
  if (isMap && value.packKind === 'board-addon')
    errors.push({ path: '$.packKind', message: '地图文件须使用独立板块类型' });
  if (isMap && knownBoards && value.baseBoardId !== 'standalone' && !knownBoards.includes(value.baseBoardId))
    errors.push({ path: '$.baseBoardId', message: '缺少所依赖的底图' });
  if (isMap && knownBoards?.includes(value.mapId) && value.mapId !== value.baseBoardId)
    errors.push({ path: '$.mapId', message: '这个地图标识已属于另一张内置底图' });
  const places = new Map(), checked = new Set(), workEntries = new Set();
  const publishedScope={mapId:value.mapId};
  if (!isMap && value.reserveAnchors) {
    if (value.schemaVersion !== 2) errors.push({path:'$.schemaVersion',message:'随稿地点资料须使用第二版作品格式'});
    const ids = new Set();
    for (const [i,anchor] of value.reserveAnchors.entries()) {
      const containerError=boardContainerTypeError(anchor.typeId,publishedScope);
      if(containerError)errors.push({path:'$.reserveAnchors[' + i + '].typeId',message:containerError});
      for (const id of [anchor.id,...(anchor.referenceIds || [])]) {
        if (ids.has(id)) errors.push({path:'$.reserveAnchors[' + i + '].id',message:'随稿地点编号重复或旧号对应多个有效地点'});
        ids.add(id);
      }
    }
  }
  const modern = !isMap && (strictWorkRelease || Boolean(value.lineageId || value.basedOn) ||
    ['nextPlaceSeq','nextExclusiveSeq','withdrawnPlaceIds'].some(key => Object.hasOwn(value, key)) ||
    value.places.some(row => isWorkPlaceId(row.id) || row.withdrawnLegacyOfficialEntries || row.exclusiveEntries?.some(entry=>isWorkExclusiveId(entry.id))));
  if (modern) {
    for (const key of ['authorId', 'workId']) inspect(value[key], workHeaderId, '$.' + key, errors);
  }
  value.places.forEach((row, i) => {
    validateCalendarDefinition(row.realmOverride?.worldCalendar,'$.places['+i+'].realmOverride.worldCalendar',errors);
    const issue = (field, message) => errors.push({ path: '$.places[' + i + '].' + field, message });
    const containerError=boardContainerTypeError(row.typeId,publishedScope);
    if(containerError)issue('typeId',containerError);
    if (!isOfficialPlaceNumber(row.id) && (isMap || !isWorkPlaceId(row.id))) issue('id', '地点编号占用了导航或个人地点的保留范围');
    if (places.has(row.id)) issue('id', '同图地点编号重复，首次位于第 ' + (places.get(row.id).index + 1) + ' 条');
    places.set(row.id, { row, index: i });
    if (!isMap && Object.keys(row).length === 1) issue('id', '此条没有填写任何作者内容');
    if (!isMap && Array.isArray(row.exclusiveEntries)) {
      const seenEntryIds = new Set();
      row.exclusiveEntries.forEach((entry, j) => {
        const field = 'exclusiveEntries[' + j + '].id';
        const namespaced = isWorkExclusiveId(entry.id);
        const legacy = entry.id.startsWith('pex_') ? parseLegacyOfficialExclusiveId(entry.id,row.id) : null;
        const legacyId = legacyOfficialExclusiveId(entry.legacyOfficialEntry);
        if (!namespaced && (modern || entry.id.startsWith('@work:'))) issue(field,'专属词条须使用作品编号');
        const storedOfficial = readingStoredRelease && officialLegacyEntries?.lineageId===lineageOf(value);
        if (entry.id.startsWith('pex_') && (!matchesOfficialReference(row,legacy,storedOfficial ? undefined : officialLegacyEntries) ||
              officialLegacyEntries && lineageOf(value)!==officialLegacyEntries.lineageId) ||
            entry.legacyOfficialEntry && (!namespaced || !matchesOfficialReference(row,entry.legacyOfficialEntry,officialLegacyEntries)))
          issue(field,'找不到可继承的官方旧词条');
        if (seenEntryIds.has(entry.id) || namespaced && workEntries.has(entry.id) || legacyId && seenEntryIds.has(legacyId))
          issue(field,'专属条件词条编号重复');
        seenEntryIds.add(entry.id);
        if (legacyId) seenEntryIds.add(legacyId);
        if (namespaced) workEntries.add(entry.id);
        try {
          validateConditions(entry.conditions || {},calendarData && resolveWorldCalendar(calendarData,row).calendarSpec);
        } catch (err) {
          issue('exclusiveEntries[' + j + '].conditions', err.message);
        }
      });
    }
    if (!isMap && row.withdrawnExclusiveEntryIds?.some(id => !isWorkExclusiveId(id)))
      issue('withdrawnExclusiveEntryIds','撤下词条须使用作品编号');
    if (!isMap && row.withdrawnLegacyOfficialEntries?.some(ref=>!matchesOfficialReference(row,ref,officialLegacyEntries)))
      issue('withdrawnLegacyOfficialEntries','找不到可撤下的官方旧词条');
    if (!isMap && row.boundaryGeometry && !normalizeLivingAreaBoundary(row.boundaryGeometry))
      issue('boundaryGeometry','生活带范围须有至少三个有效的顶点');
    const c = row.coordinates;
    if (c) {
      const geo = c.latitude !== undefined || c.longitude !== undefined,
        sheet = c.mapX !== undefined || c.mapY !== undefined || c.mapId !== undefined;
      if (
        (!geo && !sheet) ||
        (geo && (c.latitude === undefined || c.longitude === undefined)) ||
        (sheet && (c.mapX === undefined || c.mapY === undefined || !c.mapId))
      )
        issue('coordinates', '填写成对经纬度，或填写分片名及完整图内坐标');
    }
  });
  if (isMap) {
    if (value.baseBoardId === 'standalone' && !value.sheets?.length)
      errors.push({ path: '$.sheets', message: '独立地图须附至少一幅底图' });
    if (value.sheets !== undefined && value.baseBoardId !== 'standalone')
      errors.push({ path: '$.sheets', message: '自带底图时请使用 standalone；已有底图可直接引用' });
    const sheetIds = new Set();
    for (const [i, s] of (value.sheets || []).entries()) {
      if (sheetIds.has(s.id)) errors.push({ path: '$.sheets[' + i + '].id', message: '分片标识重复' });
      sheetIds.add(s.id);
      try {
        const [mime, encoded] = s.image.split(',');
        const isPng = mime.includes('png');
        const bytes = atob(isPng ? encoded : encoded.slice(0, 2048));
        const matches = mime.includes('svg+xml')
          ? /<svg[ \t\r\n>]/i.test(bytes)
          : isPng
            ? completePng(bytes)
            : mime.includes('jpeg')
              ? bytes.charCodeAt(0) === 255 && bytes.charCodeAt(1) === 216
              : bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WEBP';
        if (!matches) throw Error();
      } catch {
        errors.push({ path: '$.sheets[' + i + '].image', message: '图片内容与声明格式不符' });
      }
    }
    errors.push(...validateMapCoordinates(value.places, {
      baseBoardId: value.baseBoardId,
      sheets: value.baseBoardId === 'standalone' ? value.sheets : undefined,
    }).errors);
    const withdrawn = new Set();
    for (const [i, id] of (value.withdrawnIds || []).entries()) {
      if (places.has(id) || withdrawn.has(id))
        errors.push({ path: '$.withdrawnIds[' + i + ']', message: '撤下编号重复或仍在本版地点中' });
      withdrawn.add(id);
    }
  } else {
    if (value.mapId === 'japan') errors.push(...validateMapCoordinates(value.places, { baseBoardId: 'japan' }).errors);
    const targets=new Set();
    for (const [i,ref] of (value.placeDependencies || []).entries()) {
      const path='$.placeDependencies['+i+']';
      if (!places.has(ref.placeId)) errors.push({path,message:'找不到本次增补的地点，请核对目标。'});
      if (targets.has(ref.placeId)) errors.push({path,message:'同一地点重复指定了增补来源。'});
      if (ref.authorId===value.authorId && ref.workId===value.workId)
        errors.push({path,message:'不能把本作品指定为自己的增补来源。'});
      targets.add(ref.placeId);
    }
    const withdrawn = new Set();
    for (const [i, id] of (value.withdrawnPlaceIds || []).entries()) {
      if (places.has(id) || withdrawn.has(id)) errors.push({ path: '$.withdrawnPlaceIds[' + i + ']', message: '撤下编号重复或仍在本版地点中' });
      withdrawn.add(id);
    }
  }
  for (const id of places.keys()) {
    let current = id;
    const seen = new Set();
    while (places.has(current) && !checked.has(current)) {
      if (seen.has(current)) {
        errors.push({ path: '$.places[' + places.get(current).index + '].parentId', message: '上级关系构成循环' });
        break;
      }
      seen.add(current);
      current = places.get(current).row.parentId;
    }
    for (const key of seen) checked.add(key);
  }
  return { valid: !errors.length, errors };
}

export async function validatePlaceReferences(file, findBasePlace, acceptsAbsentParent) {
  const errors = [],
    ids = new Set(file.places.map((p) => p.id)),
    parents = new Map();
  for (const [i, place] of file.places.entries()) {
    const parent = place.parentId;
    if (!parent || parent === '00002' || ids.has(parent)) continue;
    if (!parents.has(parent)) parents.set(parent, await findBasePlace(parent));
    if (!parents.get(parent) && !await acceptsAbsentParent?.(place, parent))
      errors.push({ path: '$.places[' + i + '].parentId', message: '目标底图中找不到上级 ' + parent });
  }
  return { valid: !errors.length, errors };
}
