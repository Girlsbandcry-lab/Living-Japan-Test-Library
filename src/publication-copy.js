import { mapFileSchema, validateContentFile, validateMapCoordinates } from './content-file.js';
import { createCatalog } from './catalog.js';
import { spatialParentIds } from './map-document-composition.js';
import { captureWorkAnchors } from './work-reserve-anchors.js';
import { normalizeSurfacePlaceEntity, registeredAliasesOf, surfaceNameOf } from './place-surface-names.js';

const mapFormat = 'living-japan-map';
const workFormat = 'living-japan-author-places';
const spatialFields = mapFileSchema.properties.places.items.properties;
const coordinateFields = spatialFields.coordinates.properties;

function requireValid(result) {
  if (!result.valid)
    throw new Error(result.errors.map(issue => issue.path + ' ' + issue.message).join('\n'));
}

function spatialFieldsOf(row) {
  return Object.fromEntries(Object.entries(row).filter(([key]) => Object.hasOwn(spatialFields, key)));
}

function publicMapRow(row, id, withdrawn) {
  const fields = spatialFieldsOf(row);
  const spatialParents = spatialParentIds(row);
  const parents = [...spatialParents, row.adminNodeId, row.adminPath?.at(-1)]
    .map(parent => typeof parent === 'string' ? parent : parent?.id);
  const parentId = parents.find(parent => parent && parent !== id && !withdrawn.has(parent));
  const cleaned = normalizeSurfacePlaceEntity({ ...row, ...fields });
  const name = surfaceNameOf(cleaned) || fields.name || row.label;
  if (cleaned.originalName) fields.originalName = cleaned.originalName;
  else delete fields.originalName;
  const aliases = registeredAliasesOf(cleaned);
  if (aliases.length) fields.searchAliases = aliases;
  else delete fields.searchAliases;
  if (cleaned.fullNames?.length) fields.fullNames = cleaned.fullNames;
  else delete fields.fullNames;
  if (withdrawn.has(spatialParents[0])) fields.parentId = parentId ?? null;
  else if (parentId && !Object.hasOwn(fields, 'parentId')) fields.parentId = parentId;
  if (fields.coordinates) {
    const coordinates = Object.fromEntries(Object.entries(fields.coordinates).filter(([key]) => Object.hasOwn(coordinateFields, key)));
    if (Object.keys(coordinates).length) fields.coordinates = coordinates;
    else delete fields.coordinates;
  }
  return { ...fields, id, name };
}

function mapParents(ground, writing, needed) {
  const rows = new Map([...ground].filter(([id]) => needed.has(id)));
  for (const row of rows.values()) {
    const parent = writing.get(row.parentId);
    if (parent && !rows.has(parent.id) && (parent.name || parent.originalName)) {
      rows.set(parent.id, { ...spatialFieldsOf(parent), name: parent.name || parent.originalName });
    }
  }
  return [...rows.values()];
}

// LJ-PUBLICATION-COPY-20261119: copy from fixed public files, without a link to the source or a personal overlay.
export async function copyPublications({
  sourceMap, sourceWork, sourceBaseBoardId, sourceBasePlace, reserveStatus, placeIds, target = {}, withdrawnIds = [], knownBoards,
}) {
  if (!sourceMap && !sourceWork) throw new Error('请提供要复制的地图或地点作者稿');
  for (const [source, format] of [[sourceMap, mapFormat], [sourceWork, workFormat]]) {
    if (!source) continue;
    if (source.format !== format) throw new Error('请选择对应的公开地图或地点作者稿');
    requireValid(validateContentFile(source, { knownBoards }));
  }
  const sourceMapId = sourceMap?.mapId ?? sourceWork.mapId;
  if (sourceWork && sourceWork.mapId !== sourceMapId)
    throw new Error('提供的地图和地点作者稿属于不同地图');
  const mapId = target.mapId ?? sourceMapId;
  const { authorId } = target;
  const withdrawn = new Set([...(sourceMap?.withdrawnIds || []), ...withdrawnIds]);
  const available = (file) => new Map((file?.places || []).filter(row => !withdrawn.has(row.id)).map(row => [row.id, row]));
  const ground = available(sourceMap);
  const writing = available(sourceWork);
  const suppliedAnchors = new Map((sourceWork?.reserveAnchors || []).flatMap(anchor=>
    [anchor.id,...(anchor.referenceIds || [])].map(id=>[id,anchor])));
  const partial = placeIds !== undefined;
  const selection = new Set(partial ? placeIds : [...ground.keys(), ...writing.keys()]);
  const needed = new Set(selection);
  for (const id of needed) {
    if (withdrawn.has(id)) throw new Error('地点 ' + id + ' 已从所选地图版本撤下，无法复制');
    const base = await sourceBasePlace?.(id);
    const mapRow = ground.get(id), workRow = writing.get(id);
    if (base?.personalEdited || base?.personalPlace || base?.userCreated)
      throw new Error('地点 ' + id + ' 的来源包含个人覆盖，请使用未叠加个人资料的公开底图');
    const name = base?.name || base?.label || base?.originalName;
    const portable = sourceWork && (workRow || !selection.has(id)) &&
      (suppliedAnchors.has(id) || await reserveStatus?.(id) === 'installed');
    if (!mapRow && !workRow?.name && !workRow?.originalName && !name && !suppliedAnchors.has(id))
      throw new Error('找不到地点 ' + id + ' 的公开底图定义，请提供对应地图或底图版本');
    if (!portable && name && !base.isAdministrative && base.type !== '行政区') {
      ground.set(id, { ...publicMapRow(base, id, withdrawn), ...mapRow });
    }
    for (const row of [ground.get(id), writing.get(id)]) {
      const parent = row?.parentId;
      if (withdrawn.has(parent)) throw new Error('地点 ' + id + ' 指定的公开上级 ' + parent + ' 已撤下');
      if (parent && parent !== '00002' && (sourceBasePlace || ground.has(parent) || writing.has(parent)))
        needed.add(parent);
    }
  }

  const mapHeader = sourceMap || (ground.size || mapId !== sourceMapId && !knownBoards?.includes(mapId) ? {
    format: mapFormat, schemaVersion: 1, mapName: sourceWork.title,
    baseBoardId: sourceBaseBoardId ?? sourceMapId,
  } : null);
  const mapFile = mapHeader ? structuredClone({
    ...mapHeader, mapId, authorId, mapName: target.mapName ?? mapHeader.mapName,
    ...(sourceWork && sourceMap?.workId === sourceWork.workId && sourceMap.authorId === sourceWork.authorId
      ? {workId:target.workId ?? sourceWork.workId} : {}),
    version: target.mapVersion ?? 1, places: mapParents(ground, writing, needed),
  }) : null;
  const workRows = [];
  for (const [id, row] of writing) {
    if (selection.has(id)) workRows.push(row);
    else if (needed.has(id)) {
      const spatial = spatialFieldsOf(row);
      if (Object.keys(spatial).length > 1) workRows.push(spatial);
    }
  }
  const workFile = sourceWork ? await captureWorkAnchors(structuredClone({
    ...sourceWork, mapId, ...(sourceWork.targetBoardId ? {targetBoardId:mapId} : {}),
    authorId, workId: target.workId ?? sourceWork.workId,
    title: target.title ?? sourceWork.title, version: target.workVersion ?? 1, places: workRows,
  }),{reserveStatus,basePlace:sourceBasePlace},{requireAvailable:true}) : null;
  if (mapFile) {
    delete mapFile.withdrawnIds;
    if (!partial && withdrawn.size) mapFile.withdrawnIds = [...withdrawn].sort();
    if (partial && mapFile.sheets) {
      const used = new Set([...mapFile.places, ...workRows].map(row => row.coordinates?.mapId).filter(Boolean));
      if (used.size) mapFile.sheets = mapFile.sheets.filter(sheet => used.has(sheet.id));
      else mapFile.sheets = mapFile.sheets.slice(0, 1);
    }
    requireValid(validateContentFile(mapFile, { knownBoards }));
  }
  if (workFile) {
    requireValid(validateContentFile(workFile, { knownBoards }));
    if (mapFile) requireValid(validateMapCoordinates(workFile.places, { baseBoardId: mapFile.baseBoardId, sheets: mapFile.sheets }));
  }
  return { mapFile, workFile };
}

export async function copyPublicationsFromRuntime(args, { board, baseData, baseUrl, fetcher, packSnapshot, knownBoards }) {
  if (board.id === 'japan') {
    const publicCatalog = createCatalog({ baseData, baseUrl, fetcher, packSnapshot });
    try {
      return await copyPublications({
        ...args, knownBoards, sourceBaseBoardId: board.id, sourceBasePlace: id => publicCatalog.resolveBuiltin(id),
        reserveStatus:publicCatalog.reserveStatus,
      });
    } finally {
      publicCatalog.destroy();
    }
  }
  const publicPlaces = new Map([...(board.groups || []), ...(board.places || [])].map(row => [row.id, row]));
  return copyPublications({
    ...args, knownBoards, sourceBaseBoardId: board.id, sourceBasePlace: id => publicPlaces.get(id),
  });
}
