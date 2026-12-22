import { spatialCategoryId } from './legacy-spatial-ids.js';
const independentPackage = pkg => Boolean(pkg && !pkg.materialFragmentId && !pkg.materialAnchor && (pkg.hasBody || String(pkg.body || '').trim()));
import { createSmartTextScanner, foldSmartKey } from './smart-name-folding.js';
import { createRegionalPlaceStore } from './regional-place-store.js';
import { createGeo2Viewport } from './geo2-viewport.js';
import { suggestPlaceCategories, placeCategoryChoices, placeCategoryPath } from './place-category-search.js';
import { canonicalPlaceTypeNode } from './place-taxonomy-v3.js';
import { isPlaceEntityId, isWorkPlaceId, parseShortPlaceIdQuery } from './place-numbers.js';
import {requestCache} from './request-cache.js';
import {mergePlaceTopology} from './place-topology.js';
import { hiddenPlaceId, normalizeHiddenPlaceIds } from './place-hidden.js';
import { usesSurfaceNames, surfaceNameOf, registeredAliasesOf, completePlaceNames, legacyPlaceActivationNames, searchableFullPlaceNames, placeRecallScanner, joinedAddressTerms } from './place-surface-names.js';
import { createLivingAreaBoundaryReader, isLivingArea, livingAreaGeometryParts } from './living-area-map.js';
import { isLivingAreaDistrict, withLivingAreaParentFallback } from './living-area-draw.js';
import { currentMetroNames } from './metro-names.js';
import { applyCapitalPlaceDirectory, capitalTenantOwners, changedFacilityParents } from './capital-map-directory.js';
import { getIdentityOverride, identityOverrides, sanitizeIdentity } from './place-identity-overrides.js';
import { displayRepresentativeId, isSecondaryDisplayPoint, augmentDisplayRepresentative, isHiddenAggregateDisplayPoint } from './place-display-representatives.js';
import { normalizeMapPointVisibility, isMapPointVisible } from './map-point-categories.js';
import { createFacilityGroups } from './facility-groups.js';
import { createGeographicDirectory } from './geographic-directory.js';
import { matchesRegionFilter } from './region-browse-order.js';
import {createPlaceRank,displayPlaceName,placeSearchNameTier,placeQueryIntent,registerAdministrativeName} from './place-ranking.js';
import { spatialParentIds } from './map-document-composition.js';
import { deduplicateMapPoints } from './map-point-dedup.js';
import { presentCatalogEntity } from './place-metadata.js';
import { createCanonicalPlaces, placeDistanceMeters } from './canonical-places.js';
import { searchPresentationKey } from './search-candidate-index.js';
import { buildStationNameRules, createStationPresenter, isRailStation } from './station-presentation.js';
import { normalizeCapitalZoom } from './map-levels.js';
import { createRegionalMapResources } from './regional-map-resources.js';
import { chooseRelatedPlaces, chooseRelatedIntroductions } from './related-place-selection.js';
import { mapLevelPolicy, presentationForRegion, capitalStationAnchors, capitalAnchorVisible, capitalShopTier, cutMapName, capitalOrdinaryWorldPitch, compareCapitalStreetPoints, capitalOrdinaryVisible, capitalPointPriority, capitalStreetSelection, capitalBuildingKind, capitalRailIdentity, capitalRailStationLines, capitalAreaLabels, capitalPeripheral, markMunicipalStations, formalPlaceType, isNonCuratedSummaryType } from './map-levels.js';
import { isRetiredLivingArea } from './living-area-retirement.js';
import { regionSelectionRelations, applyRegionSelection } from './region-selections.js';
import { createMapSearchSession } from './map-search-session.js';
import { mapCategoryIds } from './map-place-search.js';
import { createTextSearchSession } from './text-search-session.js';
import { createSearchResultItem } from './search-result.js';
import { lookupBuiltinAdminSummary } from './admin-summaries.js';
import { normalizeSearchText as normalize, matchesPlaceFragments, matchesPreparedSearchFields, prepareSearchFields, tokenizeSearchQuery,canMatchOwn,isLivingAreaSearchParent } from './search-text.js';
import { applyPlaceEdit, isEditableRailStationType, normalizePlaceEdits, placeEditCategorySignature, placeEditRecord, placeEditIdentityIds, placeEditPackageId } from './place-edits.js';
import { effectiveFavoritePlaceIds } from './place-favorites.js';
import { personalPlaceSnapshots } from './personal-place-data.js';
import { createWorkerReadMemory } from './worker-read-memory.js';
import { packJsonBytes, packSha256 } from './region-pack-resources.js';

// LJ-NATIONAL-01: source identities, official administration and sparse text slots.

export function mapPointId(point) {
  const ns = point[10] || 'unknown';
  if (point[8]) return `map:${ns}:${point[8]}`;
  return `map:${ns}:legacy:${point[0]},${point[1]}:${point[2]}:${encodeURIComponent(point[3] || '')}:${encodeURIComponent(point[6] || '')}:${encodeURIComponent(point[7] || '')}`;
}

const TYPE_NAMES = { 景: '景点', 馆: '博物馆', 社: '神社', 寺: '寺院', 大: '大学', 医: '医疗', 剧: '剧场', 商: '商场', 超: '超市', 图: '图书馆', 校: '学校', 便: '便利店', 咖: '咖啡', 包: '面包店', 书: '书店', 酒: '酒吧', 歌: '卡拉OK', 宿: '住宿', 食: '餐饮', 艺: '文化艺术', 游: '娱乐', 体: '体育', 园: '公园', 店: '商店', 宗: '宗教', 服: '服装店', 政: '公共服务', 办: '办公', 交: '交通', 住: '住宅', 工: '工业', 地: '地理地点', 建: '建筑' };
// LJ-BROWSE-CATEGORIES-01: display categories share original identities and official paths.
const railSubtype = new Set(['train_station', 'light_rail_and_subway_station']);
const isRailType = (type, subtype) => type === '车站' || railSubtype.has(subtype);
const isRailEntity = entity => isRailType(entity.type, entity.subtype);
const browseTypes = (type, subtype) => subtype === 'bus_station' ? ['公交站'] : [...new Set(String(type || '地点').split('／').map(label => label.trim()).filter(Boolean))];
const entityTypes = entity => browseTypes(entity.type, entity.subtype);
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const at = () => globalThis.performance?.now?.() ?? Date.now();
const oldUnassignedId = 'browse:unassigned';
const unassignedPart = part => !part.adminNodeIds || part.adminNodeIds.length === 0 || part.regionCodes?.includes('00');
const regionKey = code => String(code ?? '00').padStart(2, '0');
const nationalUrl = (baseUrl, name) => new URL(`data/national/${name}`, baseUrl || import.meta.url.replace(/src\/catalog\.js.*$/, '')).href;

export function projectCoordinates(coordinates, projection) {
  if (!coordinates) return null;
  if (Number.isFinite(coordinates.x) && Number.isFinite(coordinates.y)) return [coordinates.x, coordinates.y];
  const longitude = coordinates.longitude ?? coordinates.lng ?? coordinates.lon;
  const latitude = coordinates.latitude ?? coordinates.lat;
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude) || !projection?.xScale) return null;
  return [longitude * projection.xScale + projection.xOffset, latitude * projection.yScale + projection.yOffset];
}

function coordinatesAt(x, y, projection) {
  return { x, y, crs: 'japan-map-v3-local', ...(projection?.xScale ? {
    longitude: (x - projection.xOffset) / projection.xScale,
    latitude: (y - projection.yOffset) / projection.yScale,
    method: 'map-source-projection',
  } : {}) };
}

function administration(index) {
  const nodes = new Map((index.adminNodes || []).map(n => [n.id, n]));
  const names = new Map();
  for (const node of nodes.values()) {
    const path = [...(node.adminPath || []), node.id];
    const labelPath = path.map(id => nodes.get(id)?.nameJa || nodes.get(id)?.name || '').filter(Boolean);
    for (const label of new Set([node.name, node.nameJa, ...(node.aliases || [])])) {
      if (!label || !node.regionCode) continue;
      const key = `${node.regionCode}:${label}`;
      if (!names.has(key)) names.set(key, []);
      names.get(key).push(node);
    }
    if (node.kind === 'ward') {
      const parent = nodes.get(node.parentId);
      for (const label of [`${parent?.nameJa || ''}${node.nameJa || ''}`, `${parent?.name || ''}${node.name || ''}`]) names.set(`${node.regionCode}:${label}`, [node]);
    }
    node._labelPath = labelPath;
  }
  const resolve = (code, name = '') => {
    const candidates = names.get(`${code}:${name}`) || [];
    return candidates.length === 1 ? candidates[0] : [...nodes.values()].find(n => n.kind === 'prefecture' && n.regionCode === code);
  };
  const pathFor = node => node ? [...(node.adminPath || []), node.id] : [];
  const details = path => path.map(id => nodes.get(id)).filter(Boolean).map(n => ({ id: n.id, label: n.name, name: n.name, nameJa: n.nameJa, kind: n.kind, parentId: n.parentId, officialCode: n.officialCode }));
  return { nodes, resolve, pathFor, details };
}

function simplifyPath(path, tolerance = 1, thinExplicitLines = false) {
  let lastX = NaN, lastY = NaN, result = '';
  const tokens = String(path || '').match(/[MLZmlz]|-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/g) || [];
  let mode = 'M';
  for (let i = 0; i < tokens.length;) {
    if (/^[MLZ]$/i.test(tokens[i])) {
      mode = tokens[i++].toUpperCase();
      if (mode === 'Z') { result += 'Z'; lastX = lastY = NaN; continue; }
    }
    const x = Number(tokens[i++]), y = Number(tokens[i++]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (mode === 'M' || !Number.isFinite(lastX) || Math.hypot(x - lastX, y - lastY) >= tolerance || i >= tokens.length || (thinExplicitLines ? /^[MZ]$/i : /^[MLZ]$/i).test(tokens[i])) {
      result += `${mode}${x},${y}`; lastX = x; lastY = y;
    }
    mode = 'L';
  }
  return result;
}

/** Runs inside the dedicated worker in browsers; inline only for small Node fixtures. */
export function findPreparedWorkCandidates(entries,{tokens,seen,requiredOwn=[],exactWorkId=null,categoryMatches,manual=false}) {
  const candidates = [], couldMatch = !manual && !exactWorkId && !categoryMatches && canMatchOwn(tokens);
  for (const entry of entries) {
    const row = entry.row;
    if (seen.has(row.id)) continue;
    if (manual && !categoryMatches && !exactWorkId) {
      if (matchesPlaceFragments(entry.searchFields,tokens)) candidates.push({entry,direct:true});
    } else if (couldMatch) {
      if (!couldMatch(entry.searchFields)) continue;
      const direct = matchesPreparedSearchFields(entry.searchFields,tokens,entry.contextFields,requiredOwn);
      if (direct || !row.livingAreaRole) candidates.push({entry,direct});
    } else if (exactWorkId ? row.id===exactWorkId : categoryMatches(row)) candidates.push({entry,direct:true});
  }
  return candidates;
}

export function createRegionService({ index, baseUrl, fetcher = globalThis.fetch, staticFetcher = globalThis.fetch, mapAssets = null, stationNames = {}, placeMetadata, onSearchUpdate = () => {} }) {
  const unassignedId = index.identityScheme?.unassignedId || oldUnassignedId;
  const admin = administration(index), pending = new Map(), preparedRegions = new Map();
  let activeRegion;
  const pointCache = new Map(), pointPending = new Map();
  const facilityFiles = new Map();
  let landOverviewPromise, presentationPromise;
  let roadsIndexPromise, localStreetIndexPromise;
  const roadCache = new Map(), roadPending = new Map();
  const overlayCache = new Map(), overlayPending = new Map();
  const overlayBytes = () => [...overlayCache.values()].reduce((n, item) => n + item.jsonBytes, 0);
  let overviewSummary = null, overviewSerial = 0;
  let loadQueue = Promise.resolve();
  const specs = new Map([...(index.views || []), ...(index.regions || [])].map(r => [regionKey(r.code), r]));
  const projection = index.projection || {};
  let curatedPositions = new WeakMap();
  const overture = index.runtimeSource?.kind === 'overture';
  const presentStation = createStationPresenter(stationNames);
  const metadataContext = { placeMetadata };
  const presentPoint = row => { const entity = presentStation(row); return entity?.displayType === '铁路车站' ? entity : presentCatalogEntity(entity, metadataContext); };
  async function readFile(path, bundled = false) {
    if (!bundled && fetcher.readJson) return fetcher.readJson('data/national/' + path);
    const response = bundled ? await staticFetcher(new URL(path, baseUrl || new URL('../', import.meta.url))) : await fetcher(nationalUrl(baseUrl, path));
    if (!response.ok) throw new Error(`地区资料读取失败：${path} (${response.status})`);
    if (!path.endsWith('.gz')) return response.json();
    const reader = response.body.getReader(), initial = []; let initialSize = 0;
    while (initialSize < 2) { const next = await reader.read(); if (next.done) break; initial.push(next.value); initialSize += next.value.length; }
    const magic = new Uint8Array(initialSize); let cursor = 0; for (const chunk of initial) { magic.set(chunk, cursor); cursor += chunk.length; }
    const stream = new ReadableStream({ start(controller) { for (const chunk of initial) controller.enqueue(chunk); }, async pull(controller) { const next = await reader.read(); next.done ? controller.close() : controller.enqueue(next.value); }, cancel(reason) { return reader.cancel(reason); } });
    // Hosts may transparently decode HTTP gzip; peek without buffering the whole compressed file.
    if (magic[0] !== 0x1f || magic[1] !== 0x8b) return new Response(stream).json();
    if (!globalThis.DecompressionStream) throw new Error('此浏览器缺少压缩资料读取能力，请升级浏览器后重试。');
    return new Response(stream.pipeThrough(new DecompressionStream('gzip'))).json();
  }
  const districtStore = index.canonicalPlaces?.placeTables?.length ? createRegionalPlaceStore({
    spec:index.canonicalPlaces,read:readFile,peekTable:fetcher.peekTable,adminNodes:index.adminNodes,project:point=>projectCoordinates(point,projection),
  }) : null;
  const read = (path,bundled=false) => !bundled && districtStore?.has(path)
    ? districtStore.readTable(path) : readFile(path,bundled);
  const regionalMap = createRegionalMapResources({index,read,filterIds:districtStore?.filterAvailableIds});
  const readGeo2Viewport = createGeo2Viewport(index,read);
  const mediumMap = regionalMap;
  const canonical = index.canonicalPlaces ? createCanonicalPlaces({
    index, read, project: point => projectCoordinates(point, projection), present: presentPoint,
    mediumMap, districtStore,
    chunkFor: fetcher.chunkFor && (path => fetcher.chunkFor('data/national/' + path)),
    searchPresentation: () => searchPresentationKey({ stationNames, placeMetadata, metroNames: currentMetroNames() })
  }) : null;
  const areaBoundaries = createLivingAreaBoundaryReader({ parts: index.canonicalPlaces?.livingAreaGeometryIndex?.parts, read, project: point => projectCoordinates(point, projection) });
  const mapSearch = canonical ? createMapSearchSession({ scan: canonical.scanSearch, scanWindow:canonical.scanMapWindow, formatItem: item => canonical.searchResultItem(item),
    positionOf(item) {
      const entity = item.entity || item;
      if (entity.isAdministrative || entity.type === '行政区' || entity.id?.startsWith('admin:') || ['country', 'prefecture', 'city', 'ward', 'town', 'village', 'administrative'].includes(entity.kind)) return { point: entity.adminReferencePoint || null, kind: 'boundary' };
      const source = value => Array.isArray(value) ? { longitude: value[0], latitude: value[1] } : value;
      const real = projectCoordinates(source(entity.coordinates), projection), anchor = projectCoordinates(source(entity.displayAnchorCoordinates), projection);
      const useReal = entity.personalEdited || !anchor?.every(Number.isFinite), point = useReal ? real : anchor;
      return { point: point?.every(Number.isFinite) ? { x: point[0], y: point[1] } : null, kind: !point?.every(Number.isFinite) ? 'unlocated' : useReal ? 'point' : 'display-anchor' };
    }, onUpdate: onSearchUpdate }) : null;
  const textSearch = canonical ? createTextSearchSession({ scan: (query, options) => canonical.scanSearch(query, { ...options, previewExact: true }),
    formatItem: item => canonical.searchResultItem(item), onUpdate: onSearchUpdate }) : null;
  const searchJobs = new Map(), searchVersions = new Map();
  function cancelSearch(scope, version) {
    if (Number.isFinite(version)) { if (version < (searchVersions.get(scope) || 0)) return; searchVersions.set(scope, version); }
    searchJobs.get(scope)?.abort(); searchJobs.delete(scope);
    mapSearch?.cancel(scope);
    textSearch?.cancel(scope);
  }
  function startMapSearch(query, { requestScope = 'map-search', requestVersion, ...options } = {}) {
    if (!mapSearch) throw new Error('当前目录没有可用的标准地点搜索索引');
    if (Number.isFinite(requestVersion) && requestVersion < (searchVersions.get(requestScope) || 0)) return { cancelled: true, requestVersion };
    cancelSearch(requestScope, requestVersion);
    return mapSearch.start(query, { ...options, requestScope, requestVersion });
  }
  function startTextSearch(query, { requestScope = 'browse-search', requestVersion, ...options } = {}) {
    if (!textSearch) throw new Error('当前目录没有可用的轻量地点搜索索引');
    if (Number.isFinite(requestVersion) && requestVersion < (searchVersions.get(requestScope) || 0)) return { cancelled: true, requestVersion };
    cancelSearch(requestScope, requestVersion);
    return textSearch.start(query, { ...options, requestScope, requestVersion });
  }
  // LJ-VIEWPORT-ENVELOPE-20261130: eight recent views share ordered candidates before point deduplication.
  const viewportJobs = new Map(), viewportVersions = new Map(), recentViews = [];
  const newViewportStats = () => ({
    viewportRequests: 0, viewportExactHits: 0, viewportRecalculations: 0, viewportRecalculationsCompleted: 0,
    viewportCompleted: 0, viewportCancelledOrStale: 0, viewportFailed: 0, viewportCanonicalScans: 0,
    viewportSpatialFileReads: 0, viewportMediumTileReads: 0, viewportEnvelopeHits: 0, viewportPointReuses: 0,
    streetAlternateRequests: 0, streetAlternateRows: 0,
  });
  let viewportStats = newViewportStats();
  let streetSequence = 0;
  const streetCursor=(item,offset)=>({id:item.id,tier:item.tier,rank:item.rank,offset});
  const containsBox = (outer, inner) => inner[0] >= outer[0] && inner[1] >= outer[1] && inner[2] <= outer[2] && inner[3] <= outer[3];
  function cancelViewport(scope, version) {
    if (Number.isFinite(version)) { if (version < (viewportVersions.get(scope) || 0)) return; viewportVersions.set(scope, version); }
    viewportJobs.get(scope)?.abort(); viewportJobs.delete(scope);
  }
  const checkViewport = signal => { if (signal?.aborted) { const error = new Error('Viewport superseded'); error.name = 'AbortError'; throw error; } };
  async function pointBlock(part) {
    if (pointCache.has(part.path)) { const value = pointCache.get(part.path); pointCache.delete(part.path); pointCache.set(part.path, value); return value; }
    if (pointPending.has(part.path)) return pointPending.get(part.path);
    const request = read(part.path).then(value => { pointCache.set(part.path, value); while (pointCache.size > 4) pointCache.delete(pointCache.keys().next().value); return value; });
    pointPending.set(part.path, request); try { return await request; } finally { pointPending.delete(part.path); }
  }
  // LJ-PBF-OVERLAY-01: optional verified geometry stays in a bounded worker cache.
  async function overlayBlock(part, viewPaths, signal) {
    if (overlayCache.has(part.path)) { const entry = overlayCache.get(part.path); overlayCache.delete(part.path); overlayCache.set(part.path, entry); return entry.data; }
    if (overlayPending.has(part.path)) return overlayPending.get(part.path);
    const request = read(part.path).then(data => {
      if (signal?.aborted) return data;
      overlayCache.set(part.path, { data, jsonBytes: part.jsonBytes || JSON.stringify(data).length * 2 });
      // LJ-MAP-DRAG-CACHE-20261101: keep the current view's blocks within the existing byte budget.
      while (overlayBytes() > 32 * 1024 * 1024) {
        const oldest = [...overlayCache.keys()].find(path => !viewPaths.has(path)) ?? overlayCache.keys().next().value;
        overlayCache.delete(oldest);
      }
      return data;
    });
    overlayPending.set(part.path, request); try { return await request; } finally { overlayPending.delete(part.path); }
  }
  async function overlaysFor(code, bounds, mode, scale, signal, useRailways = true) {
    const spec = specs.get(code); if (!spec?.overlayParts?.length || mode === 'schem') return null;
    let level = scale >= 0.6 ? 'detail' : 'overview';
    if (level === 'detail' && !spec.overlayParts.some(p => p.level === 'detail')) level = 'overview';
    const bandScale = 2 ** Math.ceil(Math.log2(Math.max(0.0001, scale))), summaryKey = `${code}:${mode}:${level}:${bandScale}:${scale >= 1}:${scale >= 4}`;
    if (overviewSummary?.key === summaryKey && bounds[0] >= overviewSummary.bounds[0] && bounds[1] >= overviewSummary.bounds[1] && bounds[2] <= overviewSummary.bounds[2] && bounds[3] <= overviewSummary.bounds[3]) {
      return { ...overviewSummary.value, metrics: { ...overviewSummary.value.metrics, viewCacheHit: true, overviewCacheHit: level === 'overview' } };
    }
    const marginX = (bounds[2] - bounds[0]) * 0.2, marginY = (bounds[3] - bounds[1]) * 0.2;
    const query = [bounds[0] - marginX, bounds[1] - marginY, bounds[2] + marginX, bounds[3] + marginY];
    const intersects = b => !b || !(b[2] < query[0] || b[0] > query[2] || b[3] < query[1] || b[1] > query[3]);
    const parts = [...new Map(spec.overlayParts.filter(p => p.level === level && intersects(p.bounds)).map(p => [p.path, p])).values()];
    const viewPaths = new Set(parts.map(part => part.path));
    const rails = new Map(), borders = new Map(), seenRails = new Set(), seenBorders = new Set(), railwaysActive = useRailways && spec.overlayCoverage?.railwaysComplete === true;
    let railwayRecords = 0, boundaryRecords = 0;
    const maxAdminLevel = mode === 'map' ? 4 : mode === 'ultra' && scale >= (useRailways ? 1 : 0.45) ? 8 : scale >= 0.6 ? 7 : 4;
    const append = (groups, key, fields, d) => {
      if (!groups.has(key)) groups.set(key, { ...fields, segments: [] });
      if (level === 'overview') d = d.split(/(?=M)/).filter(Boolean).map(ring => {
        const smaller = simplifyPath(ring, 0.6 / bandScale, true);
        return ring.includes('Z') && (smaller.match(/L/g) || []).length < 3 ? ring : smaller;
      }).join(' ');
      groups.get(key).segments.push(d);
    };
    for (const part of parts) {
      checkViewport(signal);
      const data = await overlayBlock(part, viewPaths, signal);
      checkViewport(signal);
      if (railwaysActive) for (const rail of data.railways || []) {
        if (seenRails.has(rail.id) || !intersects(rail.b) || !rail.d || (mode === 'map' && rail.kind !== 'rail')) continue;
        const service = rail.service || '', branch = service && service !== 'main';
        if (branch && !(mode === 'ultra' && scale >= 4)) continue;
        seenRails.add(rail.id); append(rails, `${rail.kind}:${service}`, { kind: rail.kind, service }, rail.d); railwayRecords++;
      }
      for (const boundary of data.boundaries || []) {
        const adminLevel = Number(boundary.adminLevel);
        if (seenBorders.has(boundary.id) || !intersects(boundary.b) || !boundary.d || adminLevel > maxAdminLevel) continue;
        seenBorders.add(boundary.id); append(borders, adminLevel, { adminLevel }, boundary.d); boundaryRecords++;
      }
    }
    const paths = groups => [...groups.values()].map(({ segments, ...fields }) => ({ ...fields, d: segments.join(' ') }));
    const value = { level, railwaysActive, railways: paths(rails), boundaries: paths(borders), metrics: { parts: parts.length, referencedBytes: parts.reduce((n, p) => n + (p.bytes || 0), 0), railwayRecords, boundaryRecords, viewCacheHit: false, overviewCacheHit: false } };
    value.cacheKey = `${level}:${++overviewSerial}`;
    const bytes = [...value.railways, ...value.boundaries].reduce((n, record) => n + record.d.length * 2 + 128, 0);
    overviewSummary = bytes <= 32 * 1024 * 1024 ? { key: summaryKey, bounds: query, value, bytes } : null;
    return value;
  }
  async function* pointRows(region, filter = () => true) {
    if (region.raw.poi?.list?.length) { yield region.raw.poi.list; return; }
    for (const part of specs.get(region.code)?.poiParts || []) if (filter(part)) { yield (await pointBlock(part)).rows; await tick(); }
  }
  async function* pbfRows(region, filter = () => true) {
    for (const part of specs.get(region.code)?.pbfParts || []) if (filter(part)) { yield (await pointBlock(part)).rows || []; await tick(); }
  }
  function pbfEntity(row, code) {
    const node = admin.nodes.get(row.adminNodeId), path = admin.pathFor(node);
    return { ...row, aliases: row.aliases || [], regionCode: row.regionCode || code, adminPath: path, adminNodes: admin.details(path),
      coordinates: row.coordinates || null, legacyPlaceId: null, packageIds: row.packageIds || [], bodyStatus: row.bodyStatus || 'empty' };
  }
  async function facilityGroups(code) {
    const found = [];
    for (const part of specs.get(regionKey(code))?.facilityParts || []) {
      if (!facilityFiles.has(part.path)) facilityFiles.set(part.path, read(part.path));
      const data = await facilityFiles.get(part.path); found.push(...(data.groups || []));
    }
    return found;
  }
  async function landOverview() {
    if (index.packageMode && !index.landOverviewPath) return [];
    landOverviewPromise ||= read(index.landOverviewPath || 'land-overview.json.gz').then(data => data.land || []).catch(error => {
      landOverviewPromise = null;
      throw error;
    });
    return landOverviewPromise;
  }
  async function mapPresentation(code) {
    if (overture || !index.mapPresentationPath) return { regions: [], featured: [], schematicLandmarkIds: [] };
    presentationPromise ||= read(index.mapPresentationPath).catch(error => { presentationPromise = null; throw error; });
    return presentationForRegion(await presentationPromise, code, specs.get(code)?.regionCodes);
  }
  async function localRoads(bounds, signal, withStreets = false, region) {
    roadsIndexPromise ||= read(index.metroRoadsPath).catch(error => { roadsIndexPromise = null; throw error; });
    const intersects = b => b && b[2] >= bounds[0] && b[0] <= bounds[2] && b[3] >= bounds[1] && b[1] <= bounds[3];
    const parts = (await roadsIndexPromise).parts.filter(part => intersects(part.bounds)), rows = new Map();
    const streets = region?.renderAssets?.streets;
    if (withStreets && streets) {
      const directory = streets.folder;
      const bundled = streets.bundled;
      localStreetIndexPromise ||= read(streets.index,bundled).catch(error => { localStreetIndexPromise = null; throw error; });
      const {cellSize,parts: blocks} = await localStreetIndexPromise;
      checkViewport(signal);
      for (const [gx,gy,mask,jsonBytes] of blocks) {
        for (let i=0; i<4; i++) {
          if (!(mask & (1 << i))) continue;
          const x=(2*gx+i%2)*cellSize, y=(2*gy+Math.floor(i/2))*cellSize;
          if (!intersects([x,y,x+cellSize,y+cellSize])) continue;
          parts.push({path:directory+gx+'_'+gy+'.json.gz',jsonBytes,bundled});
          break;
        }
      }
    }
    for (let offset = 0; offset < parts.length; offset += 4) {
      checkViewport(signal);
      const values = await Promise.all(parts.slice(offset, offset + 4).map(async part => {
        let entry = roadCache.get(part.path);
        if (!entry) {
          if (!roadPending.has(part.path)) roadPending.set(part.path, read(part.path,part.bundled).then(value => ({ rows: value.roads, bytes: part.jsonBytes || 0 })).finally(() => roadPending.delete(part.path)));
          entry = await roadPending.get(part.path);
          checkViewport(signal);
        }
        roadCache.delete(part.path); roadCache.set(part.path, entry);
        let bytes = [...roadCache.values()].reduce((sum, item) => sum + item.bytes, 0);
        for (const [key, item] of roadCache) { if (bytes <= 8 * 1024 * 1024) break; roadCache.delete(key); bytes -= item.bytes; }
        return entry.rows;
      }));
      for (const value of values) for (const road of value) if (intersects(road.b)) rows.set(road.id, road);
    }
    checkViewport(signal); return [...rows.values()];
  }
  // LJ-ADMIN-BOUNDARY-20261030: official leaf polygons and unique complete PBF parent outlines retain their real rings.
  const unionBounds=parts=>parts.reduce((b,part)=>[Math.min(b[0],part.b[0]),Math.min(b[1],part.b[1]),Math.max(b[2],part.b[2]),Math.max(b[3],part.b[3])],[Infinity,Infinity,-Infinity,-Infinity]);
  async function adminReferenceBounds(id){
    const node=admin.nodes.get(id), spec=specs.get(node?.regionCode);
    if(!node || spec?.available===false)return null;
    const descendants=new Set([id]);
    for(const child of admin.nodes.values())if(child.adminPath?.includes(id))descendants.add(child.id);
    if(spec?.mapPath){
      const region=await ensure(node.regionCode), land=region.raw.geo?.land||[];
      const codes=new Set([...descendants].map(id=>admin.nodes.get(id)?.officialCode).filter(Boolean).map(String));
      const outlines=land.filter(part=>codes.has(String(part.code)) && part.b?.length===4);
      if(outlines.length)return unionBounds(outlines);
    }
    return canonical?.adminMemberBounds(descendants) || null;
  }
  async function adminBoundary(id) {
    const node = admin.nodes.get(id); if (!node?.regionCode) return null;
    const region = await ensure(node.regionCode), land = region.raw.geo?.land || [];
    const own = node.officialCode ? land.filter(part => String(part.code) === String(node.officialCode)) : [];
    const union=unionBounds;
    if (own.length) return { id, regionCode: node.regionCode, b: union(own), d: own.map(part => part.d).join(' '), source: 'MLIT-N03-2026' };
    const codes = new Set([...admin.nodes.values()].filter(child => child.adminPath?.includes(id) && child.officialCode).map(child => String(child.officialCode)));
    const children = land.filter(part => codes.has(String(part.code)));
    if (!children.length || !['city', 'prefecture'].includes(node.kind)) return null;
    const b = union(children), intersects = box => !box || !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]);
    const level = node.kind === 'prefecture' ? 4 : 7, matches = new Map();
    const names = new Set([node.nameJa || node.name, ...(node.kind === 'prefecture' && node.regionCode === '13' ? ['東京'] : [])]);
    for (const part of specs.get(node.regionCode)?.overlayParts || []) {
      if (part.level !== 'detail' || !intersects(part.bounds)) continue;
      for (const boundary of (await overlayBlock(part)).boundaries || []) {
        if (names.has(boundary.n) && Number(boundary.adminLevel) === level && boundary.d && intersects(boundary.b)) matches.set(boundary.id, boundary);
      }
    }
    if (matches.size !== 1) return null;
    const shape = [...matches.values()][0];
    return { id, regionCode: node.regionCode, b: shape.b, d: shape.d, source: shape.source, sourceId: shape.id };
  }
  function makeEntity(row, code, cats) {
    const node = admin.resolve(code, row[5]), path = admin.pathFor(node), category = TYPE_NAMES[cats[row[2]]] || '地点';
    return { id: mapPointId(row), name: row[3], aliases: row[4] || [], type: category, categoryCode: cats[row[2]], subtype: row[7] || '', regionCode: code,
      adminPath: path, adminNodes: admin.details(path), coordinates: coordinatesAt(row[0], row[1], projection), address: row[6] || '',
      source: { namespace: row[10], databaseId: row[8], version: index.mapVersion || '3.0.0', reference: 'data/national/sources.json' },
      legacyPlaceId: null, packageIds: [], bodyStatus: 'empty', access: row[9] || 'unknown' };
  }
  function storeEntity(store, code) {
    code = store.regionCode || code;
    const node = admin.resolve(code, store.city), path = admin.pathFor(node);
    const coordinates = Number.isFinite(store.longitude) && Number.isFinite(store.latitude) ? { longitude: store.longitude, latitude: store.latitude, method: 'clothing-source' } : null;
    return { id: `clothing:${store.id}`, name: store.name, aliases: store.aliases || [], type: '服装店', regionCode: code,
      adminPath: path, adminNodes: admin.details(path), coordinates, source: { namespace: 'clothing-v1.3.0', id: store.id, url: store.source, checkedAt: store.checkedAt, otherSources: store.otherSources || [] },
      legacyPlaceId: null, packageIds: [], bodyStatus: 'empty', brandIds: store.brandIds || [], address: store.verifiedAddress || store.address,
      addressQuality: store.addressQuality || null, originalAddress: store.address, addressEvidence: store.addressVerificationSources || store.addressSource || null,
      temporaryNote: store.temporaryNote || null };
  }
  function stationEntity(station, code) {
    return { id: `rail:${station.id}`, name: station.n, aliases: station.ja && station.ja !== station.n ? [station.ja] : [], type: '车站', regionCode: code,
      adminPath: [], adminNodes: [], coordinates: { ...coordinatesAt(station.x, station.y, projection), ...(Number.isFinite(station.longitude) ? { longitude: station.longitude, latitude: station.latitude, method: 'MLIT N02-25' } : {}) },
      source: { namespace: 'MLIT-N02-25', id: station.id, date: station.date, group: station.group }, legacyPlaceId: null, packageIds: [], bodyStatus: 'empty' };
  }
  async function ensure(code, preparing = false) {
    code = regionKey(code);
    if (activeRegion?.code === code) return activeRegion;
    if (pending.has(code)) return pending.get(code);
    if (!specs.has(code)) throw new Error(`没有地区分包：${code}`);
    const request = loadQueue.then(async () => {
      const start = at(), spec = specs.get(code);
      const [raw, storeData, schematic, presentation, renderAssets] = await Promise.all([spec.available === false ? {region:{defaultBounds:spec.bounds || [0,0,1600,1000]}} : read(spec.mapPath), !canonical && spec.storesPath ? read(spec.storesPath) : { stores: [] }, !overture && code === 'metro' && index.schematicMetroPath ? read(index.schematicMetroPath) : null, mapPresentation(code), regionalMap.has(code) ? regionalMap.config(code) : mapAssets]);
      const fetchedAt = at();
      const stores = (storeData.stores || []).map(s => storeEntity(s, code));
      const stations = (raw.transport?.stations || []).map(s => stationEntity(s, code));
      const capitalRail = raw.transport?.capitalRailVersion === 1;
      const railStations = capitalRail ? raw.transport.railStations.map(station => ({
        ...station, type:'车站', mapRole:'station', nameSurfaceVersion:1, canonicalPlace:true, canonicalIndexOnly:true,
        coordinates:{x:station.x,y:station.y,longitude:station.longitude,latitude:station.latitude},
      })) : [];
      const curated = renderAssets?.curatedRows || (renderAssets?.curated && await regionalMap.curated(code)) || [];
      const directory = renderAssets?.medium?.directory ? await regionalMap.placeDirectory(code) : null;
      const nativeIds = new Set(raw.mapAnchors?.map(row=>row.id));
      const mapAnchors = raw.mapAnchors?.flatMap(rawAnchor => {
        const anchor = applyCapitalPlaceDirectory(rawAnchor,directory);
        if (!anchor || anchor.id!==rawAnchor.id && nativeIds.has(anchor.id)) return [];
        const mapPriority = (capitalRail && renderAssets?.roles?.[anchor.id]) || anchor.mapPriority;
        const area = ['largeArea','smallArea'].includes(mapPriority);
        const point = {...coordinatesAt(anchor.x,anchor.y,projection)};
        return {...anchor,canonicalPlace:true,canonicalIndexOnly:true,nameSurfaceVersion:1,
          mapRole:area?'region':'featured', mapPriority, anchorRole:mapPriority, ...(area
            ? {livingAreaRole:anchor.mapPriority==='largeArea'?'large':'small',displayAnchorCoordinates:point}
            : {coordinates:point})};
      });
      const outlyingLines = new Set(railStations.filter(capitalPeripheral).flatMap(station => station.lineIds || []));
      const rawRailways = raw.transport?.railways || [];
      const railColors = new Map(), railTiers = new Map(), tierRank = { core: 0, major: 1, local: 2, branch: 3 };
      for (const oldFirst of [true, false]) for (const rail of rawRailways) {
        if ((rail.id || '').startsWith('rail-') !== oldFirst) continue;
        const identity = capitalRailIdentity(rail);
        if (!railColors.has(identity.name)) railColors.set(identity.name, identity.color);
        const previous = railTiers.get(identity.name);
        if (!previous || (tierRank[identity.railTier] ?? 2) < (tierRank[previous] ?? 2)) railTiers.set(identity.name, identity.railTier);
      }
      const tolerance = code === '00' ? 8 : 1;
      const map = { bounds: raw.geo?.bounds || raw.region?.defaultBounds, defaultBounds: raw.region?.defaultBounds || raw.geo?.bounds, schematic: capitalRail || overture ? null : schematic || raw.schematic || null, presentation,
        land: (raw.geo?.land || []).map(g => ({ n: g.n, code: g.code, b: g.b, d: simplifyPath(g.d, tolerance) })),
        rivers: (raw.geo?.rivers || []).map(g => ({ n: g.n, w: g.w, d: simplifyPath(g.d, tolerance) })),
        parks: (raw.geo?.parkPolys || []).map(g => ({ n: g.n, d: g.d, x: g.x, y: g.y, a: g.a })),
        labels: raw.geo?.labels || [],
        railways: rawRailways.map(g => {
          if (!capitalRail) return {n:g.n,c:g.c,d:simplifyPath(g.d,tolerance)};
          const identity = capitalRailIdentity(g);
          return {id:g.id,peripheral:outlyingLines.has(g.id),n:identity.name,sourceName:g.n,operators:g.operators,originalNames:g.ja,c:railColors.get(identity.name) || identity.color,b:g.b,d:g.d,railTier:railTiers.get(identity.name) || identity.railTier};
        }).sort((a, b) => Number(a.id?.startsWith('rail-')) - Number(b.id?.startsWith('rail-'))),
        ...(capitalRail ? {capitalRailVersion:1,areaLabels:capitalAreaLabels(mapAnchors,railStations)} : {}),
        pbfRailways: !capitalRail && spec.overlayCoverage?.railwaysComplete === true && Boolean(spec.overlayParts?.length) };
      if (capitalRail) for (const station of railStations) {
        station.railLines = capitalRailStationLines(station, map.railways);
        station.railLineCount = station.railLines.length;
      }
      map.regionCodes = spec.regionCodes || index.views?.find(view => view.code === code)?.regionCodes || [code];
      const region = { code, raw, stores, stations, map, directory, renderAssets,curated,indoorOwners:directory ? capitalTenantOwners(directory) : null,
        metrics: { fetchDecodeMs: +(fetchedAt - start).toFixed(1), prepareMs: +(at() - fetchedAt).toFixed(1), rawBytes: spec.jsonBytes || 0 } };
      if (capitalRail) {
        markMunicipalStations(railStations,raw.geo?.land);
        region.railStations=railStations;
        region.mapAnchors=mapAnchors;
        region.prioritizedRows=new Map([...railStations,...(mapAnchors || [])].map(row=>[row.id,row]));
      }
      if (!preparing && !activeRegion) activeRegion = region;
      return region;
    });
    loadQueue = request.then(() => undefined, () => undefined);
    pending.set(code, request);
    try { return await request; } finally { pending.delete(code); }
  }
  // LJ-MAP-ACTIVE-REGION: only a confirmed switch retires the previous map. Place lookups keep their own caches.
  function clearMapView() {
    for (const scope of viewportJobs.keys()) cancelViewport(scope);
    recentViews.length = 0;
    pointCache.clear(); overlayCache.clear(); roadCache.clear();
    roadsIndexPromise = null; localStreetIndexPromise = null; overviewSummary = null;
    readGeo2Viewport.clear();
    curatedPositions = new WeakMap();
    facilityMembers = new Map(); facilityReads = new Map();
  }
  function activateRegion(region) {
    if (activeRegion === region) return;
    clearMapView();
    activeRegion = region;
    if (!regionalMap.has(region.code)) regionalMap.clear();
  }
  function finishRegion(ticket, accepted) {
    const region = preparedRegions.get(ticket);
    preparedRegions.delete(ticket);
    if (accepted && region) activateRegion(region);
    else if (!regionalMap.has(activeRegion?.code) && !preparedRegions.size) regionalMap.clear();
  }
  async function loadRegion(code, ticket) {
    const r = await ensure(code, true);
    if (ticket === undefined) activateRegion(r);
    else preparedRegions.set(ticket, r);
    return { code:r.code, map:r.map,
      poiCount:overture ? (specs.get(r.code)?.poiCount || 0) : (specs.get(r.code)?.poiCount || r.raw.poi?.list?.length || 0) + (specs.get(r.code)?.pbfParts || []).reduce((n,part)=>n+(part.count||0),0),
      storeCount:r.stores.length, metrics:{...r.metrics,cachedRegions:[r.code],cachedPointBlocks:pointCache.size} };
  }
  const rowMatches = (row, cats, query) => {
    const type = TYPE_NAMES[cats[row[2]]] || '地点';
    return entityMatches({ id: mapPointId(row), name: row[3], aliases: row[4] || [], type: isRailType(type, row[7]) ? '车站' : type, subtype: row[7] }, query);
  };
  const entityMatches = (e, query) => {
    const shown = presentStation(e);
    const fields = [shown.name, e.name, ...(e.aliases || []), ...(shown.searchAliases || []), e.type, shown.displayType, e.subtype, ...browseTypes(e.type, e.subtype)];
    return Array.isArray(query) ? matchesPlaceFragments(prepareSearchFields(fields),query) : normalize(fields.join(' ')).includes(query);
  };
  async function search(query, { regionCode = '00', limit = 100, entityIds, excludedIds, requestScope, requestVersion, exactFirst=false, manual=false, stationsOnly=false } = {}) {
    if (canonical) {
      let controller;
      if (requestScope) {
        if (Number.isFinite(requestVersion) && requestVersion < (searchVersions.get(requestScope) || 0)) return [];
        cancelSearch(requestScope, requestVersion); controller = new AbortController(); searchJobs.set(requestScope, controller);
      }
      try { return await canonical.search(query, { regionCode, limit, entityIds, excludedIds, exactFirst, manual, stationsOnly, signal: controller?.signal }); }
      catch (error) { if (error.name === 'AbortError') return []; throw error; }
      finally { if (controller && searchJobs.get(requestScope) === controller) searchJobs.delete(requestScope); }
    }
    const allowed = Array.isArray(entityIds) ? new Set(entityIds) : null;
    if (allowed?.size === 0) return [];
    const region = await ensure(regionCode), q = manual ? tokenizeSearchQuery(query) : normalize(query).trim(), found = [], start = at();
    if (!q.length) return found;
    const max = Math.min(Math.max(limit, 1), 500), cats = region.raw.poi?.cats || '';
    for (const e of [...region.stores, ...region.stations]) if ((!stationsOnly || isRailStation(e)) && (!allowed || allowed.has(e.id)) && entityMatches(e, q)) { found.push(e); if (found.length >= max) return found; }
    for await (const rows of pointRows(region)) {
      for (const row of rows) if ((!stationsOnly || isRailType(TYPE_NAMES[cats[row[2]]],row[7])) && (!allowed || allowed.has(mapPointId(row))) && rowMatches(row, cats, q)) { found.push(makeEntity(row, region.code, cats)); if (found.length >= max) break; }
      if (found.length >= max) break;
    }
    if (found.length < max) for await (const rows of pbfRows(region)) {
      for (const row of rows) if ((!stationsOnly || isRailStation(row)) && (!allowed || allowed.has(row.id)) && entityMatches(row, q)) { found.push(pbfEntity(row, region.code)); if (found.length >= max) break; }
      if (found.length >= max) break;
    }
    if (region.code === 'metro' && found.length < max) {
      const seen = new Set(found.map(e => e.id));
      for (const code of specs.get('metro')?.regionCodes || []) {
        for (const e of await search(query, { regionCode: code, limit: max - found.length, entityIds, manual, stationsOnly })) if (!seen.has(e.id)) { found.push(e); seen.add(e.id); }
        if (found.length >= max) break;
      }
    }
    region.metrics.lastSearchMs = +(at() - start).toFixed(1);
    return found;
  }
  async function children(id, { offset = 0, limit = 100, regionCode } = {}) {
    if (canonical) return canonical.children(id, { offset, limit, regionCode, all: true });
    const node = admin.nodes.get(id), code = regionKey(regionCode || node?.regionCode), region = await ensure(code);
    const found = [], end = Math.max(0, offset) + Math.min(500, Math.max(1, limit)); let seen = 0;
    const belongs = e => e.adminPath.at(-1) === id;
    for (const entity of region.stores) if (belongs(entity)) { if (seen++ >= offset) found.push(entity); if (seen >= end) return found; }
    const cats = region.raw.poi?.cats || '', nameNodes = new Map();
    for await (const rows of pointRows(region, part => id !== unassignedId && (!part.municipalities || part.municipalities.some(name => admin.resolve(code, name)?.id === id)))) {
      for (const row of rows) {
        if (!nameNodes.has(row[5])) nameNodes.set(row[5], admin.resolve(code, row[5])?.id);
        if (nameNodes.get(row[5]) === id) { if (seen++ >= offset) found.push(makeEntity(row, code, cats)); }
        if (seen >= end) break;
      }
      if (seen >= end) break;
    }
    return found;
  }
  async function visitBrowseItems(id, { regionCode, entityIds, excludedIds = [] } = {}, visitor) {
    const allowed = Array.isArray(entityIds) ? new Set(entityIds) : null;
    const excluded = new Set(excludedIds);
    if (allowed?.size === 0) return;
    const code = regionKey(regionCode || admin.nodes.get(id)?.regionCode), region = await ensure(code);
    for (const entity of region.stores) if (id !== unassignedId && entity.adminPath.at(-1) === id && !excluded.has(entity.id) && (!allowed || allowed.has(entity.id))) {
      if (visitor(entity.type, entity.subtype, () => entity, () => entity.id) === false) return;
    }
    const cats = region.raw.poi?.cats || '', nameNodes = new Map();
    for await (const rows of pointRows(region, part => id !== unassignedId && (!part.municipalities || part.municipalities.some(name => admin.resolve(code, name)?.id === id)))) {
      for (const row of rows) {
        if (!nameNodes.has(row[5])) nameNodes.set(row[5], admin.resolve(code, row[5])?.id);
        if (nameNodes.get(row[5]) !== id || excluded.has(mapPointId(row)) || (allowed && !allowed.has(mapPointId(row)))) continue;
        if (visitor(TYPE_NAMES[cats[row[2]]] || '地点', row[7], () => makeEntity(row, code, cats), () => mapPointId(row)) === false) return;
      }
    }
    for await (const rows of pbfRows(region, part => id === unassignedId ? unassignedPart(part) : !part.adminNodeIds || part.adminNodeIds.includes(id))) {
      for (const row of rows) {
        if ((id === unassignedId ? row.adminNodeId != null : row.adminNodeId !== id) || excluded.has(row.id) || (allowed && !allowed.has(row.id))) continue;
        if (visitor(row.type, row.subtype, () => pbfEntity(row, region.code), () => row.id) === false) return;
      }
    }
  }
  async function geographicNodes(code) {
    if (canonical) return canonical.geographicNodes(code);
    const nodes = new Map(), region = await ensure(code);
    const save = entity => nodes.set(entity.id, { ...entity, adminNodeId: entity.adminNodeId || entity.adminPath?.at(-1) || null,
      parents: (entity.containedBy || []).map(id => ({ id, regionCode: entity.regionCode })) });
    for (const node of admin.nodes.values()) if (node.regionCode === code) await visitBrowseItems(node.id, { regionCode: code }, (_type, _subtype, make) => { save(make()); });
    if (code === '00') await visitBrowseItems(unassignedId, { regionCode: code }, (_type, _subtype, make) => { save(make()); });
    for (const group of await facilityGroups(code)) {
      if (!group.entityId) continue;
      if (group.entityRef) save(group.entityRef);
      for (const ref of group.memberRefs || []) {
        const row = nodes.get(ref.id) || ref;
        nodes.set(ref.id, { ...row, adminNodeId: row.adminNodeId || group.adminNodeId,
          parents: [...(row.parents || []), { id: group.entityId, regionCode: group.regionCode }] });
      }
    }
    return { nodes: [...nodes.values()] };
  }
  async function resolve(id, { regionCode = '00', path } = {}) {
    if (canonical) return canonical.resolve(id);
    const region = await ensure(regionCode);
    if (id.startsWith('osm:')) {
      const [, osmType, number] = id.split(':'), osmId = Number(number);
      for await (const rows of pbfRows(region, part => {
        if (path) return part.path === path;
        const range = part.idRanges?.[osmType];
        return !part.idRanges || (range && osmId >= range[0] && osmId <= range[1]);
      })) { const row = rows.find(row => row.id === id); if (row) return pbfEntity(row, region.code); }
      return null;
    }
    const e = region.stores.find(e => e.id === id) || region.stations.find(e => e.id === id); if (e) return e;
    const cats = region.raw.poi?.cats || '';
    for await (const rows of pointRows(region)) for (const row of rows) if (mapPointId(row) === id) return makeEntity(row, region.code, cats);
    return null;
  }
  // Each service owns one pack snapshot. A canonical facility ID belongs to one directory in that snapshot.
  let facilityMembers = new Map(), facilityReads = new Map();
  async function countFacilityAnchors(anchors, signal) {
    const members = facilityMembers, reads = facilityReads;
    const pending = new Map();
    for (const owner of anchors) {
      if (!members.has(owner.id) && mediumMap?.members.has(owner.id)) members.set(owner.id,mediumMap.members.get(owner.id));
      if (!members.has(owner.id) && (owner.kind === 'facility' || (owner.anchorRole || owner.mapPriority) === 'facility')) pending.set(owner.id,owner);
    }
    if (!pending.size) return;
    const owners = [...pending.values()].map(owner => {
      const district = !owner.adminNodeId && mediumMap?.districts.get(owner.id);
      return district ? {...owner,adminNodeId:district} : owner;
    }).sort((a,b) => String(a.adminNodeId).localeCompare(String(b.adminNodeId)));
    const unlocated = owners.filter(row => !row.adminNodeId && !reads.has(row.id));
    const located = unlocated.length && canonical.resolveLights(unlocated.map(row=>row.id)).then(rows => new Map(rows.map(row=>[row.id,row])));
    for (let start=0; start<owners.length; start+=12) {
      checkViewport(signal);
      await Promise.all(owners.slice(start,start+12).map(async owner => {
        if (members.has(owner.id)) return;
        let request=reads.get(owner.id);
        if (!request) {
          request=(async () => {
            const row = !owner.adminNodeId && located ? (await located).get(owner.id) || owner : owner;
            let ids=await canonical.facilityMemberIds(row.id,row);
            if (!ids) {
              const full=await canonical.resolve(row.id);
              const links=(full?.related || []).filter(edge=>edge.kind==='contains' && edge.membershipKind==='facility_member');
              ids=[...new Set(links.map(edge=>edge.id))];
            }
            members.set(row.id,ids);
          })().finally(()=>reads.delete(owner.id));
          reads.set(owner.id,request);
        }
        await request;
      }));
    }
  }
  async function viewportRows(code, bounds, { limit = 700, detail = 'standard', mode = 'detail', focusRegionCode, scale = 800 / Math.max(1, bounds[2] - bounds[0]), includeOverlays = true, pointVisibility, editedIds, streetClip, signal } = {}, previous, memo) {
    const region = await ensure(code), [minX, minY, maxX, maxY] = bounds, result = [], bins = new Set();
    checkViewport(signal);
    const max = Math.min(1200, Math.max(50, limit)), cats = region.raw.poi?.cats || '', visibility = normalizeMapPointVisibility(pointVisibility);
    const policy = mapLevelPolicy(mode, scale), presentation = region.map.presentation;
    const filtered = Object.values(visibility).includes(false);
    const visiblePoint = row => !region.prioritizedRows?.has(row.id) && (!filtered || isMapPointVisible(row, visibility));
    // LJ-MAP-CLOSE-COMPLETE-20261101: close ultra views keep every eligible point inside the real viewport.
    const completeNearView = region.railStations ? mode === 'ultra' && policy.capitalBand >= 5 : mode === 'ultra' && policy.close;
    const displayed = (previous?.displayed || [...presentation.regions, ...(policy.featured ? presentation.featured : [])]).filter(row => {
      const point = projectCoordinates(row.displayAnchorCoordinates || row.coordinates, projection);
      return point && point[0] >= minX && point[0] <= maxX && point[1] >= minY && point[1] <= maxY && (row.mapRole === 'region' || isMapPointVisible(row, visibility));
    });
    const stations = previous ? previous.stations.filter(station => station.x >= minX && station.x <= maxX && station.y >= minY && station.y <= maxY)
      : region.railStations ? capitalStationAnchors(region.railStations, bounds, mode, scale, region.map.railways) : [];
    const anchors = [...displayed, ...stations], contextAreas = [];
    const capitalPool = region.railStations && mode !== 'schem' && scale >= 0.45;
    if (memo) Object.assign(memo, { displayed, stations, mapAnchors: [] });
    if (region.mapAnchors) {
      const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
      for (const anchor of previous?.mapAnchors || region.mapAnchors) {
        const area = ['largeArea', 'smallArea'].includes(anchor.mapPriority), b = anchor.livingAreaBounds;
        if (area && b && cx >= b[0] && cx <= b[2] && cy >= b[1] && cy <= b[3]) contextAreas.push(anchor);
        const intersects = area && b ? !(b[2] < minX || b[0] > maxX || b[3] < minY || b[1] > maxY) : anchor.x>=minX && anchor.x<=maxX && anchor.y>=minY && anchor.y<=maxY;
        if (intersects && memo) memo.mapAnchors.push(anchor);
        if (!intersects || !isMapPointVisible(anchor,visibility)) continue;
        if (capitalPool || capitalAnchorVisible(anchor,mode,scale)) anchors.push(anchor);
      }
    } else if (canonical) anchors.push(...await canonical.livingAreas(region.code, bounds, signal));
    // LJ-MAP-STABLE-POINTS-01: nested geographic cells retain representatives while panning.
    const spanX = Math.max(0.0001, maxX - minX), spanY = Math.max(0.0001, maxY - minY);
    let cell = 2 ** Math.ceil(Math.log2(Math.sqrt(spanX * spanY / max)));
    while ((Math.ceil(spanX / cell) + 2) * (Math.ceil(spanY / cell) + 2) > max) cell *= 2;
    const grid = [Math.floor(minX / cell), Math.floor(minY / cell), Math.floor(maxX / cell), Math.floor(maxY / cell)];
    const scan = [grid[0] * cell, grid[1] * cell, (grid[2] + 1) * cell, (grid[3] + 1) * cell];
    const intersectsScan = part => !part.bounds || !(part.bounds[2] < scan[0] || part.bounds[0] > scan[2] || part.bounds[3] < scan[1] || part.bounds[1] > scan[3]);
    const selectionView = region.railStations && (mode === 'detail' || mode === 'ultra') && scale >= 2.9;
    const readLocal = region.railStations ? selectionView : policy.stations || policy.ordinary;
    const curatedOnly = selectionView && (mode === 'detail' || scale < 5.2);
    function curatedLocal(row) {
      if (isNonCuratedSummaryType(formalPlaceType(row))) return Boolean(row.capitalWritten || row.capitalFavorite || row.capitalPersonalFavorite);
      const metadata = placeMetadata?.entities?.[row.id] || placeMetadata?.detailLinks?.[row.id];
      return capitalShopTier(row) >= 2 || Boolean(metadata?.summary || metadata?.hasSummary) || scale>=35 && capitalStreetSelection(row);
    }
    const visibleLocal = row => visiblePoint(row) && (!curatedOnly || curatedLocal(row));
    const localMode = region.railStations || policy.ordinary ? 'ultra' : 'detail';
    const spec = specs.get(region.code);
    let sources;
    if (memo) {
      if (canonical) sources = readLocal ? canonical.viewportSources(region.code, scan, localMode) : '';
      else sources = JSON.stringify([spec.poiParts || [], spec.pbfParts || []].map(parts => parts.filter(intersectsScan).map(part => part.path)));
    }
    const sourceLayers = region.railStations ? {} : null;
    const stationIds = new Set(stations.map(row => row.id));
    if (sourceLayers) for (const row of anchors) {
      const layer = stationIds.has(row.id) ? 1 : 2;
      sourceLayers[row.id] = layer;
    }
    const samples = memo ? [] : null;
    const stableCells=canonical && region.railStations && !completeNearView && !curatedOnly ? new Map() : null;
    let truncated = false;
    const keep = (x, y, make, layer) => {
      const row = make();
      result.push(row);
      if (sourceLayers) sourceLayers[row.id] = Math.min(sourceLayers[row.id] || 4,layer);
      if (samples) samples.push({ x, y, row, layer });
    };
    const consider = (x, y, make, raw) => {
      const layer = selectionView && raw && curatedLocal(raw) ? 3 : 4;
      if (completeNearView || curatedOnly || layer === 3) {
        if (x >= minX && x <= maxX && y >= minY && y <= maxY) keep(x, y, make, layer);
        return;
      }
      const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
      if (gx < grid[0] || gx > grid[2] || gy < grid[1] || gy > grid[3]) return;
      const key = `${gx},${gy}`;
      if (stableCells && raw) {
        if (x<minX || x>maxX || y<minY || y>maxY) return;
        const rank=capitalPointPriority(raw,mode,scale), previous=stableCells.get(key);
        if (!previous || rank>previous.rank || rank===previous.rank && raw.id<previous.id)
          stableCells.set(key,{id:raw.id,rank,x,y,make,layer});
        return;
      }
      if (bins.has(key)) return; bins.add(key);
      if (x >= minX && x <= maxX && y >= minY && y <= maxY) keep(x, y, make, layer);
    };
    // Cropping off the winning point of an edge cell can expose a different runner-up.
    const cutWinner=stableCells && previous?.samples?.some(({x,y,layer})=>layer===4 &&
      (x<minX || x>maxX || y<minY || y>maxY) && Math.floor(x/cell)>=grid[0] && Math.floor(x/cell)<=grid[2] &&
      Math.floor(y/cell)>=grid[1] && Math.floor(y/cell)<=grid[3]);
    // A changed cell size, changed shard sequence, truncated scan, or legacy regional subquery must run its own selection.
    const reusePoints = !cutWinner && previous?.samples && previous.sources === sources && previous.curatedOnly === curatedOnly && (completeNearView || curatedOnly || previous.cell === cell)
      && (canonical || region.code !== 'metro' || mode !== 'ultra');
    if (reusePoints) {
      (memo?.stats || viewportStats).viewportPointReuses++;
      for (const sample of previous.samples) {
        if (sample.x < minX || sample.x > maxX || sample.y < minY || sample.y > maxY) continue;
        result.push(sample.row); samples.push(sample);
        if (sourceLayers) sourceLayers[sample.row.id] = Math.min(sourceLayers[sample.row.id] || 4,sample.layer);
      }
    } else if (canonical) {
      if (readLocal) {
        const stats = memo?.stats || viewportStats;
        stats.viewportCanonicalScans++;
        await canonical.viewport(region.code, scan, { mode: localMode, visible: visibleLocal, consider, signal,
          medium: selectionView && !completeNearView && !curatedOnly && !filtered && cell >= 8,
          onFileRead: kind => { if (kind === 'medium') stats.viewportMediumTileReads++; else stats.viewportSpatialFileReads++; } });
      }
    } else {
      if (policy.stations) for (const station of region.stations) consider(station.coordinates.x, station.coordinates.y, () => station);
      if (policy.ordinary) {
      for (const store of region.stores) { if (!isMapPointVisible(store, visibility)) continue; const xy = projectCoordinates(store.coordinates, projection); if (xy) consider(...xy, () => store); }
      for await (const rows of pointRows(region, intersectsScan)) {
        for (const row of rows) { if (!isMapPointVisible({ categoryCode: cats[row[2]], subtype: row[7] }, visibility)) continue; consider(row[0], row[1], () => makeEntity(row, region.code, cats)); if (!completeNearView && result.length >= max) { truncated = true; break; } }
        if (!completeNearView && result.length >= max) break;
      }
      for await (const rows of pbfRows(region, part => part.spatial !== false && intersectsScan(part))) {
        for (const row of rows) { if (!isMapPointVisible(row, visibility)) continue; const xy = projectCoordinates(row.coordinates, projection); if (xy) consider(...xy, () => pbfEntity(row, region.code)); if (!completeNearView && result.length >= max) { truncated = true; break; } }
        if (!completeNearView && result.length >= max) break;
      }
      }
    }
    if(stableCells?.size) {
      const ordered=[...stableCells.values()].sort((a,b)=>a.id.localeCompare(b.id));
      for(const {x,y,make,layer} of ordered)keep(x,y,make,layer);
    }
    if (memo) Object.assign(memo, { cell, sources, curatedOnly, samples: truncated ? null : samples });
    if (canonical && capitalPool && region.code === 'metro') {
      const existing = new Set([...anchors,...result].map(row=>row.id));
      const curated = region.curated;
      if (!curatedPositions.has(curated)) curatedPositions.set(curated,curated.map(([, ,longitude,latitude])=>projectCoordinates({longitude,latitude},projection)));
      const positions = curatedPositions.get(curated);
      for (let i=0;i<curated.length;i++) {
        const [id,name,longitude,latitude,type,classificationId,kind] = curated[i];
        if (existing.has(id)) {
          sourceLayers[id] = Math.min(sourceLayers[id] || 3,3);
          continue;
        }
        const position = positions[i];
        if (!position || position[0] < minX || position[0] > maxX || position[1] < minY || position[1] > maxY) continue;
        const coordinates = {longitude,latitude};
        const row = applyCapitalPlaceDirectory({id,name,type,classificationId,materialTypeId:classificationId,kind,coordinates,hasSummary:true,canonicalPlace:true,canonicalIndexOnly:true},region.directory);
        if (!row) continue;
        if (!isMapPointVisible(row,visibility)) continue;
        sourceLayers[id] = 3; result.push(row);
      }
    }
    let roads = mode === 'ultra' && (maxX - minX) < 250 ? (region.raw.roads || []).filter(r => !r.b || !(r.b[2] < minX || r.b[0] > maxX || r.b[3] < minY || r.b[1] > maxY)).slice(0, 160).map(r => ({ d: r.d, k: r.k })) : [];
    const streetView = region.railStations && mode !== 'schem';
    let capitalLocalRoads=false;
    const capitalCodes = specs.get('metro')?.regionCodes || ['11','12','13','14'];
    const capitalRoadRegion = region.code === 'metro' || specs.get(region.code)?.packageId === 'metro' || capitalCodes.includes(region.code);
    if (index.metroRoadsPath && capitalRoadRegion && (policy.ordinary || streetView) && (maxX - minX < 250 || streetView && scale >= 5.2)) {
      roads = await localRoads(bounds, signal, streetView && scale >= 18,region);
      capitalLocalRoads=Boolean(streetView);
      if (mode === 'map') roads = roads.filter(road => ['mw','tr','pr'].includes(road.k) || road.id?.startsWith('local:'));
    }
    if (!canonical && region.code === 'metro' && mode === 'ultra' && maxX - minX < 900) {
      const center = [(minX + maxX) / 2, (minY + maxY) / 2], covered = specs.get('metro')?.coverage || [];
      const target = covered.find(r => r.code === focusRegionCode) || covered.filter(r => center[0] >= r.bounds[0] && center[0] <= r.bounds[2] && center[1] >= r.bounds[1] && center[1] <= r.bounds[3]).sort((a, b) => (a.bounds[2] - a.bounds[0]) * (a.bounds[3] - a.bounds[1]) - (b.bounds[2] - b.bounds[0]) * (b.bounds[3] - b.bounds[1]))[0];
      if (target) { const finer = await viewportRows(target.code, bounds, { limit, detail, mode, scale, includeOverlays: false, pointVisibility: visibility, signal }); for (const entity of finer.entities) { const xy = projectCoordinates(entity.coordinates, projection); if (xy) consider(...xy, () => entity); } roads = finer.roads; }
    }
    checkViewport(signal);
    let overlays = includeOverlays ? await overlaysFor(region.code, bounds, mode, scale, signal, !region.railStations) : null;
    if (includeOverlays && index.geo2Offline) {
      const terrain = await readGeo2Viewport(specs.get(region.code),bounds,mode,scale,signal);
      if (terrain) {
        roads = terrain.roads.length ? terrain.roads : roads;
        overlays = {...overlays, terrain};
      }
    }
    checkViewport(signal);
    const combined = [...anchors, ...result];
    if (sourceLayers) combined.sort((a,b) => sourceLayers[a.id] - sourceLayers[b.id]);
    const identities = new Set();
    let entities = capitalPool ? combined.filter(row=>{
      if (identities.has(row.id)) return false;
      identities.add(row.id);
      return true;
    }) : deduplicateMapPoints(combined);
    const editedPriorities = region.prioritizedRows && editedIds?.length
      ? Object.fromEntries(editedIds.filter(id=>region.prioritizedRows.has(id)).map(id=>[id,region.prioritizedRows.get(id)])) : undefined;
    // Regional membership files are needed for an opened building or a tenant in view, not for every raw map anchor.
    const countedRows = region.directory ? [] : !capitalPool || scale >= 155 ? [...anchors] : anchors.filter(row=>row.childCount == null);
    if (editedPriorities) for (const row of Object.values(editedPriorities)) {
      if (row.x >= minX && row.x <= maxX && row.y >= minY && row.y <= maxY) countedRows.push(row);
    }
    const tenantBuildings={}, buildingKinds={};
    if (region.directory) {
      for (const row of entities) {
        const kind = region.directory.indoor[row.id] || capitalBuildingKind(row);
        if (kind) buildingKinds[row.id]=kind;
        const owner = region.indoorOwners.get(row.id);
        if (owner) tenantBuildings[row.id]=owner;
      }
      for (const id of editedIds || []) {
        const kind = region.indoorOwners.get(id);
        if (kind) tenantBuildings[id]=kind;
      }
    } else if (canonical && (mode === 'detail' || mode === 'ultra' || region.railStations && mode === 'map')) {
      if (capitalPool) for (const row of anchors) {
        const kind = capitalBuildingKind(row);
        if (kind) buildingKinds[row.id]=kind;
      }
      const owners = new Map(countedRows.map(row=>[row.id,row]));
      if (region.railStations && scale<155) {
        const priorities=new Set(editedIds);
        const queue = entities.filter(row=>sourceLayers[row.id] !== 4 || priorities.has(row.id));
        const visited = new Set();
        for (let i=0;i<queue.length;i++) {
          const row = queue[i];
          if (visited.has(row.id)) continue;
          visited.add(row.id);
          for (const parentId of row.activationParentIds || []) {
            const parent=region.prioritizedRows?.get(parentId);
            if (parent?.kind==='facility') { owners.set(parentId,parent); queue.push(parent); }
          }
        }
      }
      if (region.railStations && scale < 5.2 && owners.size) {
        // The overview uses the same registered members as a detailed view. Read their small shared index once.
        const indexed = await mediumMap?.overviewFacilities(region.code);
        checkViewport(signal);
        if (indexed) for (const id of owners.keys()) {
          if (!facilityMembers.has(id) && indexed.has(id)) facilityMembers.set(id,indexed.get(id));
        }
      }
      await countFacilityAnchors([...owners.values()], signal);
      checkViewport(signal);
      const children = {};
      for (const owner of owners.values()) {
        const kind=capitalBuildingKind(owner);
        if (kind) buildingKinds[owner.id]=kind;
        if (facilityMembers.has(owner.id)) children[owner.id]=facilityMembers.get(owner.id);
      }
      const inherited = capitalTenantOwners({children,indoor:buildingKinds});
      for (const id of [...entities.map(row=>row.id),...(editedIds || [])])
        if (inherited.has(id)) tenantBuildings[id]=inherited.get(id);
    }
    const mapMemberCounts = {};
    for (const row of (region.directory ? entities : [...anchors,...countedRows])) {
      if (row.kind !== 'facility' && (row.anchorRole || row.mapPriority) !== 'facility') continue;
      if (region.directory) mapMemberCounts[row.id] = row.directoryChildCount ?? region.directory.counts[row.id] ?? 0;
      else if (facilityMembers.has(row.id)) mapMemberCounts[row.id] = facilityMembers.get(row.id).length;
      else if (Number.isFinite(row.childCount)) mapMemberCounts[row.id] = row.childCount;
    }
    let streetSample;
    if (capitalPool && mode === 'ultra' && scale >= 13 && scale < 72) {
      // LJ-R26-STREET-SAMPLES: the worker keeps its full spatial sample for later views and co-located clusters.
      const kept = new Set(editedIds);
      const cells = new Map(), pitch = capitalOrdinaryWorldPitch(scale);
      for (const row of entities) {
        if (sourceLayers[row.id] !== 4 || kept.has(row.id) || capitalShopTier(row) >= 2) {
          kept.add(row.id);
          continue;
        }
        if (tenantBuildings[row.id] === 'venue' || !capitalOrdinaryVisible(row,scale)) continue;
        const xy = projectCoordinates(row.displayAnchorCoordinates || row.coordinates,projection);
        if (!xy) continue;
        const col=Math.floor(xy[0]/pitch), line=Math.floor(xy[1]/pitch);
        if (streetClip && (col<streetClip[0] || line<streetClip[1] || col>streetClip[2] || line>streetClip[3])) continue;
        const key = col+':'+line;
        if (!cells.has(key)) cells.set(key,[]);
        cells.get(key).push({row,id:row.id,tier:capitalShopTier(row),rank:capitalPointPriority(row,'ultra',scale),x:xy[0],y:xy[1],owner:tenantBuildings[row.id]});
      }
      const overflow = new Map();
      for (const [key,cell] of cells) {
        cell.sort(compareCapitalStreetPoints);
        for (const item of cell.slice(0,8)) kept.add(item.id);
        if (cell.length>8) overflow.set(key,cell.slice(8));
      }
      if (overflow.size && memo) {
        memo.streetOverflow=overflow;
        streetSample={id:++streetSequence,cells:[...overflow].map(([key,rows])=>[key,streetCursor(rows[0],0)])};
      }
      entities = entities.filter(row=>{
        if (kept.has(row.id)) return true;
        delete sourceLayers[row.id];
        delete tenantBuildings[row.id];
        return false;
      });
    }
    return { entities, anchors, ...(streetSample ? {streetSample} : {}), ...(sourceLayers ? {sourceLayers,tenantBuildings,buildingKinds,capitalLocalRoads,capitalCanonical:Boolean(canonical)} : {}), mapMemberCounts, contextAreas, roads, count: entities.length, overlays, ...(editedPriorities ? {editedPriorities} : {}) };
  }
  function streetAlternates(id, requests, frame) {
    viewportStats.streetAlternateRequests++;
    const overflow=recentViews.find(m=>m.value.streetSample?.id===id)?.streetOverflow;
    const rows=[], owners={}, next={};
    if (!overflow) return {rows,owners,next};
    const {center,scale,width,height,boxes,controls,gap}=frame;
    const metrics=new Map(frame.metrics), hints=new Set();
    const bins=new Map();
    for (const b of boxes) {
      for (let i=Math.floor((b[0]-gap-2)/64);i<=Math.floor((b[2]+gap+2)/64);i++) {
        for (let j=Math.floor((b[1]-gap-2)/64);j<=Math.floor((b[3]+gap+2)/64);j++) {
          const k=i+':'+j;
          if (!bins.has(k)) bins.set(k,[]);
          bins.get(k).push(b);
        }
      }
    }
    function collides(l,t,r,b,label=false) {
      for (let i=Math.floor(l/64);i<=Math.floor(r/64);i++) for (let j=Math.floor(t/64);j<=Math.floor(b/64);j++) {
        if (bins.get(i+':'+j)?.some(o=>{
          const pad=label && o[4] ? gap : 2;
          return r>o[0]-pad && l<o[2]+pad && b>o[1]-pad && t<o[3]+pad;
        })) return true;
      }
      return false;
    }
    function textFits(x,y,w) {
      const half=w/2;
      return [[x+12,y-7.5],[x-12-w,y-7.5],[x-half,y+12],[x-half,y-27]].some(([l,t])=>
        l>=0 && t>=0 && l+w<=width && t+15<=height &&
        !controls.some(b=>l+w>b[0] && l<b[2] && t+15>b[1] && t<b[3]) && !collides(l,t,l+w,t+15,true));
    }
    for (const [key,start,needsDot,pageSize=8] of requests) {
      const cell=overflow.get(key);
      if (!cell) continue;
      let i=start, sent=0;
      for (;i<cell.length && sent<pageSize;i++) {
        const item=cell[i], x=(item.x-center[0])*scale+width/2, y=(item.y-center[1])*scale+height/2;
        // Only fixed stronger layers may rule out a circle. A later ordinary name can move on the next placement pass.
        if (!(needsDot && !sent) && (x<9 || y<9 || x+9>width || y+9>height ||
          collides(x-9,y-9,x+9,y+9) || !textFits(x,y,metrics.get(cutMapName(item.row.name || item.row.n,12)) || 0))) continue;
        rows.push(item.row); sent++;
        if (item.owner) owners[item.id]=item.owner;
      }
      if (i<cell.length) {
        next[key]=streetCursor(cell[i],i);
        for (let probe=i;probe<Math.min(i+96,cell.length);probe++) {
          const text=cutMapName(cell[probe].row.name || cell[probe].row.n,12);
          if (!metrics.has(text)) hints.add(text);
        }
      }
    }
    viewportStats.streetAlternateRows += rows.length;
    return {rows,owners,next,hints:[...hints]};
  }
  async function viewport(code, bounds, options = {}) {
    const stats = viewportStats;
    stats.viewportRequests++;
    const { requestScope, requestVersion, ...view } = options;
    const empty = () => ({ entities: [], roads: [], count: 0, overlays: null });
    let controller;
    if (requestScope) {
      if (Number.isFinite(requestVersion) && requestVersion < (viewportVersions.get(requestScope) || 0)) {
        stats.viewportCancelledOrStale++;
        return empty();
      }
      cancelViewport(requestScope, requestVersion); controller = new AbortController(); viewportJobs.set(requestScope, controller);
    }
    const mode = view.mode ?? 'detail', inputScale = view.scale ?? 800 / Math.max(1, bounds[2] - bounds[0]);
    const scale = code === 'metro' ? normalizeCapitalZoom(inputScale) : inputScale;
    const signature = JSON.stringify([code, mode, view.detail, mapLevelPolicy(mode, scale), view.limit, view.focusRegionCode,
      view.includeOverlays, normalizeMapPointVisibility(view.pointVisibility), view.editedIds]);
    try {
      const streetClipKey=(view.streetClip || []).join(',');
      const exact = recentViews.findIndex(item => item.signature === signature && item.scale === scale && item.streetClipKey===streetClipKey && item.bounds.every((n, i) => n === bounds[i]));
      if (exact >= 0) {
        stats.viewportExactHits++; stats.viewportCompleted++;
        const [item] = recentViews.splice(exact, 1); recentViews.unshift(item); return item.value;
      }
      const previous = recentViews.find(item => item.signature === signature && containsBox(item.bounds, bounds));
      const memo = { signature, scale, streetClipKey, bounds: [...bounds], stats };
      stats.viewportRecalculations++;
      memo.value = await viewportRows(code, bounds, { ...view, scale, signal: controller?.signal }, previous, memo);
      checkViewport(controller?.signal);
      const used = recentViews.indexOf(previous);
      if (used >= 0) { recentViews.splice(used, 1); recentViews.unshift(previous); }
      if (previous) stats.viewportEnvelopeHits++;
      recentViews.unshift(memo); if (recentViews.length > 8) recentViews.pop();
      stats.viewportRecalculationsCompleted++; stats.viewportCompleted++;
      return memo.value;
    } catch (error) {
      if (error.name === 'AbortError') { stats.viewportCancelledOrStale++; return empty(); }
      stats.viewportFailed++; throw error;
    }
    finally { if (controller && viewportJobs.get(requestScope) === controller) viewportJobs.delete(requestScope); }
  }
  return { loadRegion, finishRegion, search, cancelSearch, startMapSearch, startTextSearch,
    textSearchPage: (queryId, options) => textSearch.page(queryId, options), textSearchStats: () => textSearch?.stats() || {},
    mapSearchPage: (queryId, options) => { if (!mapSearch) throw new Error('当前目录没有可用的标准地点搜索索引'); return mapSearch.page(queryId, options); }, mapSearchStats: () => mapSearch?.stats() || {},
    children, resolve, viewport, streetAlternates, facilityGroups, landOverview, adminBoundary,adminReferenceBounds, livingAreaBoundary: (entity, options) => areaBoundaries.get(entity, options),
    geographicNodes,
    // LJ-3.2-DIRECTORY: the directory consumes nodes; lazy table methods stay in the worker.
    geographicRead: async path => ({nodes:(await read(path)).nodes}),
    geographicResolve: ref => canonical?.resolveReference(ref), geographicLookup: id => canonical?.resolveLight(id),
    async directoryParentIds(ids, scopes) {
      const result = await Promise.all(ids.map(async id => {
        const row = districtStore ? await districtStore.reference(id) : await canonical?.resolveLight(id);
        return row?.id || null;
      }));
      if (!districtStore && result.includes(null)) {
        // Earlier geographic shards can carry a directory parent that has no alias/light lookup.
        const absent = new Map(ids.flatMap((id,i)=>result[i] ? [] : [[id,i]]));
        for (const part of index.canonicalPlaces?.geographicIndex?.parts || []) {
          const wanted = [...absent.keys()].some(id=>scopes[id]?.some(scope=>part.adminNodeIds?.includes(scope.adminNodeId) ||
            !part.adminNodeIds?.length && part.regionCodes?.includes(scope.regionCode)));
          if (!wanted) continue;
          for (const node of (await read(part.path)).nodes || []) if (absent.has(node.id)) {
            result[absent.get(node.id)] = node.id;
            absent.delete(node.id);
          }
        }
      }
      return result;
    },
    searchSpatialContext:rows=>canonical?.searchSpatialContext(rows) || [],
    canonicalResolve: id => canonical?.resolve(id) || null, canonicalResolveLight: id => canonical?.resolveLight(id) || null,
    canonicalResolveLights: (ids, owner) => canonical?.resolveLights(ids, owner) || [],
    canonicalPeerRows: (ids, owner) => canonical?.peerRows(ids, owner) || [],
    canonicalFacilityMemberIds: (id, owner) => canonical?.facilityMemberIds(id, owner) || null,
    async changedMapParents(code, edits) {
      const directory=(await ensure(code)).directory;
      return directory ? changedFacilityParents(directory,edits) : [];
    },
    async mapStationChoices() {
      if (!specs.has('metro')) return [];
      const region = await ensure('metro');
      return (region.railStations || []).map(({id,railGroup,name})=>({id,railGroup,name}));
    },
    canonicalPeerDetails: (ids, owners) => canonical?.peerDetails(ids, owners) || [],
    canonicalPeerAreaRows: owner => canonical?.peerAreaRows(owner) || [],
    peekPublic: path => districtStore?.peekPublic(path),
    reserveStatus: id => districtStore?.reserveStatus(id) || null,
    resolvePlaceAliases: (ids,carried) => districtStore?.resolvePlaceAliases(ids,carried) || {},
    async reserveVenueCandidates(names) {
      return districtStore ? (await districtStore.reserveVenueCandidates(names)).map(presentPoint) : [];
    },
    async reserveAreaCandidates(value,id,excludedIds) {
      return districtStore ? (await districtStore.reserveAreaCandidates(value,id,excludedIds)).map(presentPoint) : [];
    },
    async resolveReserveInScope(value,scope) {
      const row = await districtStore?.resolveReserveInScope(value,scope);
      return Array.isArray(row) ? row.map(presentPoint) : row ? presentPoint(row) : null;
    },
    updateAdministrativeAliases: changes => canonical?.updateAdministrativeAliases(changes),
    updateCategoryNames: changes => canonical?.updateCategoryNames(changes),
    activationCandidates: (texts,joined) => canonical?.activationCandidates(texts,joined) || [], nearby: (entity, options) => canonical?.nearby(entity, options) || [], cancelViewport,
    clear() {
      for (const scope of searchJobs.keys()) cancelSearch(scope);
      clearMapView(); activeRegion = null; preparedRegions.clear();
      mapSearch?.clear(); textSearch?.clear(); regionalMap.clear(); viewportStats = newViewportStats();
      canonical?.clear(); areaBoundaries.clear(); facilityFiles.clear(); landOverviewPromise = null;
    },
    stats() { return { ...viewportStats, viewportCacheEntries: recentViews.length, cachedRegions: activeRegion ? [activeRegion.code] : [], pendingRegions: [...pending.keys()], cachedPointBlocks: pointCache.size, cachedOverlayBlocks: overlayCache.size, cachedOverlayBytes: overlayBytes(), cachedOverlayViewBytes: overviewSummary?.bytes || 0, cachedOverviewBytes: overviewSummary?.value.level === 'overview' ? overviewSummary.bytes : 0 }; } };
}

function workerClient(index, baseUrl, names, packSnapshot, onSearchUpdate, onChunkError, startupThread) {
  const worker = startupThread?.parked || new Worker(new URL('./national-worker.js', import.meta.url), { type: 'module', name: '活点地图 全国资料' });
  if (startupThread) { startupThread.parked = null; startupThread.active = worker; }
  let closed = false, initialized = false;
  let sequence = 0; const pending = new Map();
  worker.onmessage = ({ data }) => {
    if (data.event === 'map-search-update') { onSearchUpdate(data.update); return; }
    if (data.event === 'region-chunk-error') { onChunkError?.(data.chunkId, data.problem); return; }
    const request = pending.get(data.id);
    if (!request) return;
    pending.delete(data.id);
    data.error ? request.reject(new Error(data.error)) : request.resolve(data.result);
  };
  worker.onerror = event => { for (const p of pending.values()) p.reject(new Error(event.message || '全国资料工作线程发生错误')); pending.clear(); };
  const cancellation = method => method === 'cancelViewport' || method === 'cancelSearch';
  const call = (method, ...args) => new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { method, resolve, reject });
    worker.postMessage({ id, method, args });
  });
  if (packSnapshot) packSnapshot = { files: packSnapshot.files, chunks: packSnapshot.chunks };
  const ready = call('init', { index, baseUrl: String(baseUrl), ...names, packSnapshot }).then(() => { initialized = true; });
  return {
    ready,
    async call(method, ...args) {
      await ready;
      if (closed) {
        if (cancellation(method)) return;
        throw new Error('资料已关闭');
      }
      return call(method, ...args);
    },
    destroy(next) {
      if (closed) return;
      closed = true;
      worker.onmessage = worker.onerror = null;
      if (startupThread?.active === worker) startupThread.active = null;
      if (next && initialized && !pending.size) next.parked = worker;
      else worker.terminate();
      for (const request of pending.values()) {
        if (cancellation(request.method)) request.resolve();
        else request.reject(new Error('资料已关闭'));
      }
      pending.clear();
    },
  };
}

// Count original tenants through internal floors. A station represents its own contents independently.
export function notableTenantCounts(markedIds, memberParents, favoriteParents, writtenParents) {
  const counts = new Map();
  for (const sourceId of new Set(markedIds)) {
    const seen = new Set([sourceId]), ancestors = [sourceId];
    for (let cursor = 0; cursor < ancestors.length; cursor++) {
      for (const parentId of memberParents.get(ancestors[cursor]) || []) {
        const kind = favoriteParents.get(parentId) || writtenParents.get(parentId);
        if (!kind || seen.has(parentId)) continue;
        seen.add(parentId);
        counts.set(parentId, (counts.get(parentId) || 0) + 1);
        if (kind === 'facility') ancestors.push(parentId);
      }
    }
  }
  return counts;
}

export function createCatalog({ baseData = {}, baseUrl, fetcher = globalThis.fetch, useWorker = true, packSnapshot, onChunkError, placeCacheFormat, startupThread, warmChatNames = false } = {}) {
  const entities = new Map(), baselineIds = new Set();
  let activeView, regionTicket = 0;
  const builtinEntities = new Map();
  // LJ-050: Keep readily reloadable catalog records bounded separately from pinned author and administrative rows.
  const rawBuiltinLimit = 5000, rawBuiltinEntities = new Map();
  const originalEntity = id => {
    const pinned = builtinEntities.get(id);
    if (pinned) return pinned;
    const row = rawBuiltinEntities.get(id);
    if (row) {
      rawBuiltinEntities.delete(id);
      rawBuiltinEntities.set(id, row);
    }
    return row;
  };
  let personalState = { placeEdits: normalizePlaceEdits() }, editSignature = '', spatialCategories;
  let favoriteIds = [], favoriteSignature = '[]', favoriteRevision = 0;
  const editedParents = new Map(), personalChildren = new Map();
  function projectPersonal(entity) {
    const row = displayPlaceName(applyPlaceEdit(entity, personalState));
    if (!row || !editedParents.size) return row;
    const children = personalChildren.get(row.id) || [];
    const relations = row.related || [];
    if (!children.length && !relations.some(edge => edge.kind === 'contains' && editedParents.has(edge.id))) return row;
    const retained = relations.filter(edge => edge.kind !== 'contains' || !editedParents.has(edge.id));
    for (const id of children) retained.push({ id, kind:'contains', ...(['station','facility'].includes(row.kind) ? {membershipKind:'facility_member'} : {}) });
    return { ...row, related: retained };
  }
  let regionSelections = new Map();
  const districts = new Map();
  const district = id => districts.get(displayRepresentativeId(typeof id === 'string' ? id : id?.id));
  // LJ-PRIVATE-PLACE-20261030: retired public points remain accessible only from saved personal snapshots.
  const personalPlaces = new Map();
  const authorPlaces = new Map(), authorRows = new Map(), authorByRegion = new Map(), authorByName = new Map(), authorPointTiles = new Map();
  const boardAddonEntries = [];
  personalState.activeWorkPlaces = authorPlaces;
  const authorTopology = new Map();
  function completeAuthorPlace(id) {
    if (!index.canonicalPlaces || isWorkPlaceId(id)) return Promise.resolve(authorPlaces.get(id));
    if (authorTopology.has(id)) return authorTopology.get(id);
    const overlay=authorPlaces.get(id);
    const read=runRemembered('canonicalResolve',id).then(base=>{
      if (authorPlaces.get(id)!==overlay) return authorPlaces.get(id);
      const merged=mergePlaceTopology(base,overlay);
      authorPlaces.set(id,merged);
      builtinEntities.set(id,merged);
      const entry=authorRows.get(id);
      if (entry) {entry.row=projectPersonal(merged);entities.set(id,entry.row);}
      return merged;
    }).catch(error=>{if(authorTopology.get(id)===read)authorTopology.delete(id);throw error;});
    authorTopology.set(id,read);
    return read;
  }
  const withdrawnPlaces = new Set();
  const withdrawnFallback = id => personalPlaces.get(id) || null;
  const personalIds = () => [...new Set([...personalPlaces.keys(), ...Object.keys(personalState.placeEdits.overrides),
    ...Object.keys(personalState.placeEdits.created)])];
  const privateIds = () => personalIds().filter(id => !authorPlaces.has(id));
  const normalizeActivation = value => String(value || '').normalize('NFKC').toLocaleLowerCase();
  const activationNames = row => (usesSurfaceNames(row)
    ? [...completePlaceNames(row), ...(row.chainBrand ? [row.chainBrand, ...(row.chainBrandAliases || []), surfaceNameOf(row).replace(/\s+/gu, '')] : [])]
    : legacyPlaceActivationNames(row)).filter(Boolean).map(normalizeActivation);
  const append = (map, key, item) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  };
  // LJ-AUTHOR-CATALOG-SCOPE-20261119: index loaded text and map overlays once per active author geometry.
  const authorMapCoordinates = row => row?.personalEdited && row.coordinates ? row.coordinates : row?.displayAnchorCoordinates || row?.coordinates;
  // LJ-ADMIN-ALIAS-INDEX · 改名或还原只把变动的行政别名传给检索服务。
  const lastAdminAliases = new Map(), pendingAdminAliases = new Map();
  function refreshAdministrativeAliases() {
    const ids = new Set([...lastAdminAliases.keys(), ...authorPlaces.keys(), ...Object.keys(personalState.placeEdits.overrides)]);
    for (const id of ids) {
      const node = admin.nodes.get(id);
      if (!node) continue;
      const original = node.searchAliases ?? node.aliases ?? [];
      const names = entities.get(id)?.searchAliases ?? original;
      const previous = lastAdminAliases.get(id) ?? original;
      if (names.length === previous.length && names.every((value,i)=>value===previous[i])) continue;
      pendingAdminAliases.set(id,names);
      if (names === original || names.length === original.length && names.every((value,i)=>value===original[i])) lastAdminAliases.delete(id);
      else lastAdminAliases.set(id,names);
    }
    if (adminSearchTerms.size && !pendingAdminAliases.size) return;
    adminSearchTerms.clear();
    searchOwnFields = new WeakMap();
    for (const [id,node] of admin.nodes) {
      const current = entities.get(id) || node;
      for (const name of [surfaceNameOf(current), ...registeredAliasesOf(current)]) registerAdministrativeName(adminSearchTerms,name);
    }
  }
  function indexAuthorPlaces() {
    authorRows.clear(); authorByRegion.clear(); authorByName.clear(); authorPointTiles.clear();
    boardAddonEntries.length = 0;
    if (!index || !admin) return;
    for (const entity of authorPlaces.values()) {
      if (admin.nodes.has(entity.id)) rememberAdministration(admin.nodes.get(entity.id), entity);
    }
    refreshAdministrativeAliases();
    for (const entity of authorPlaces.values()) {
      if (admin.nodes.has(entity.id)) continue;
      const row = projectPersonal(entity);
      const names = activationNames(row);
      const entry = { row, names };
      authorRows.set(entity.id, entry);
      if (!row.authorSearchMatchesBase || row.personalEdited || row.fictionalStageBoost) {
        entry.searchFields = prepareSearchFields(supplementFields(row, { includeActivationNames:true }));
        entry.contextFields = prepareSearchFields(supplementContextFields(row));
        append(authorByRegion, regionKey(row.regionCode), entry);
        if (row.boardAddon) boardAddonEntries.push(entry);
      }
      const prefixes = new Set();
      for (const name of names) {
        prefixes.add(Array.from(name).slice(0, 2).join(''));
        const fk = foldSmartKey(name, { stripHanKanaConnector: true, compactSpaces: true });
        if (fk) prefixes.add(Array.from(fk).slice(0, 2).join(''));
      }
      for (const prefix of prefixes) if (prefix) append(authorByName, prefix, entry);
      const point = projectCoordinates(authorMapCoordinates(row), index.projection);
      if (point?.every(Number.isFinite)) {
        const x = Math.floor(point[0] / 100), y = Math.floor(point[1] / 100);
        const key = x + '/' + y;
        if (!authorPointTiles.has(key)) authorPointTiles.set(key, { x, y, entries: [] });
        authorPointTiles.get(key).entries.push({ row, point });
      }
    }
  }
  function authorScopeCodes(code) {
    const key = regionKey(code);
    if (key === '00') return null;
    return new Set(index.views?.find(view => view.code === key)?.regionCodes || [key]);
  }
  function scopedAuthorEntries(code, allowed, acrossAddons) {
    const codes = authorScopeCodes(code);
    if (allowed) return Array.from(allowed,id=>authorRows.get(id)).filter(entry=>entry?.searchFields &&
      (!codes || codes.has(regionKey(entry.row.regionCode)) || acrossAddons && entry.row.boardAddon));
    if (!codes) return [...authorByRegion.values()].flat();
    const local = [...codes].flatMap(region => authorByRegion.get(region) || []);
    if (!acrossAddons) return local;
    return [...local,...boardAddonEntries.filter(entry=>!codes.has(regionKey(entry.row.regionCode)))];
  }
  function visibleAuthorPoints(code, bounds, visibility) {
    const codes = authorScopeCodes(code), found = new Map();
    for (const tile of authorPointTiles.values()) {
      if (bounds && (tile.x * 100 > bounds[2] || (tile.x + 1) * 100 < bounds[0] || tile.y * 100 > bounds[3] || (tile.y + 1) * 100 < bounds[1])) continue;
      for (const { row, point } of tile.entries) {
        if (codes && !codes.has(regionKey(row.regionCode))) continue;
        if (bounds && (point[0] < bounds[0] || point[0] > bounds[2] || point[1] < bounds[1] || point[1] > bounds[3])) continue;
        if (isMapPointVisible(row, visibility)) found.set(row.id, { ...row, coordinates: { ...row.coordinates, x: point[0], y: point[1] } });
      }
    }
    return found;
  }
  const canonicalIds = new Map(), resolvedOldIds = new Set(), searchVersions = new Map();
  let activeWorkAliases = {}, previewOverlayActive = false;
  let committedWorkAliases = {}, committedWithdrawnPlaces = new Set(), committedAuthorPlaces = new Map(), committedAuthorRows = new Map(), committedAuthorByName = new Map();
  const nextSearchVersion = scope => { const version = (searchVersions.get(scope) || 0) + 1; searchVersions.set(scope, version); return version; };
  const searchListeners = new Map();
  function presentSearchPage(snapshot) {
    if (!snapshot?.items) return snapshot;
    return { ...snapshot, items: snapshot.items.map(item => {
      const input = item.entity || item, {unassigned:status,...source} = input;
      const coordinates = Array.isArray(source.coordinates) ? { longitude: source.coordinates[0], latitude: source.coordinates[1] } : source.coordinates;
      const current=remember(coordinates===source.coordinates ? source : {...source,coordinates});
      const shown=source.hasChildren && current && !current.hasChildren ? {...current,hasChildren:true} : current;
      const entity=status && shown ? {...shown,unassigned:status} : shown;
      return entity ? { ...item, ...createSearchResultItem(entity), coordinates: entity.coordinates || null } : item;
    }) };
  }
  // LJ-R18-SEARCH-DIRECTORY: use the displayed page's direct membership, including personal parent changes.
  async function presentMapSearchPage(snapshot) {
    const page = presentSearchPage(snapshot);
    if (!page?.items?.length) return page;
    const graph = await getDirectory();
    const items = await Promise.all(page.items.map(async item => {
      const node = await graph.node(browseEntryId(item.entity));
      const childCount = node?.childCount || 0;
      return { ...item, entity: { ...item.entity, childCount, hasChildren: childCount > 0 } };
    }));
    return { ...page, items };
  }
  function publishSearchUpdate(event) {
    const listener = searchListeners.get(event.requestScope);
    const current = () => listener?.version === event.requestVersion && searchListeners.get(event.requestScope) === listener && listener.version === searchVersions.get(event.requestScope);
    if (!listener?.onUpdate || !current()) return;
    if (!listener.map) {
      listener.onUpdate({ ...event, result: presentSearchPage(event.result) });
      return;
    }
    // First results, progress and completion keep their order while directory shards arrive.
    listener.delivery = (listener.delivery || Promise.resolve()).then(async () => {
      if (!current()) return;
      const result = await presentMapSearchPage(event.result);
      if (current()) listener.onUpdate({ ...event, result });
    }).catch(error => {
      if (current()) listener.onUpdate({ ...event, type: 'error', result: { message: error.message } });
    });
  }
  const viewportVersions = new Map();
  const nextViewportVersion = scope => { const version = (viewportVersions.get(scope) || 0) + 1; viewportVersions.set(scope, version); return version; };
  let navigationRoot = 'navigation:root', unassignedId = oldUnassignedId, countryId = 'admin:jp';
  const navigation = new Map(), groupByRegion = new Map();
  // LJ-BROWSE-PERF-20261101: index direct administration once; refresh supplements only after their data changes.
  const administrativeIds = [], administrativeChildren = new Map(), directGeographicCounts = new Map();
  let directory, directoryRefresh, supplementVersion = 0, directoryVersion = -1, personalSignature = '[]';
  let mapCountRevision = -1, mapTopologyKey, changedMapParents;
  const facilities = createFacilityGroups(), facilityRegions = new Map();
  const unassigned = { id: unassignedId, name: '未分区 / 独立空间', type: '未分区', kind: 'browse-unassigned', browseOnly: true, parentId: navigationRoot, regionCode: '00' };
  const publicUnassigned = () => index?.canonicalPlaces ? index.canonicalPlaces.parts.some(part => part.regionCodes?.includes('00') && part.count !== 0)
    : index?.regions?.find(region => region.code === '00')?.pbfParts?.some(unassignedPart);
  let index, admin, loading, remote, local, activeCode = '00';
  let readMemory;
  const basePackages = new Map((baseData.packages || []).map(p => [p.id, p]));
  function personalParent(entity) {
    return [entity.adminNodeId, ...(entity.adminPath || []).slice().reverse()]
      .map(ref=>typeof ref === 'string' ? ref : ref?.id).find(id=>admin?.nodes.has(id)) || unassignedId;
  }
  let searchHiddenIds = new Set(), hiddenSignature = '[]';
  function syncLivingAreaParents() {
    editedParents.clear(); personalChildren.clear();
    for (const [id, record] of Object.entries({...personalState.placeEdits.overrides, ...personalState.placeEdits.created})) {
      const patch = withLivingAreaParentFallback(record,authorPlaces);
      if (!Object.hasOwn(patch,'parentId')) continue;
      editedParents.set(id,patch.parentId);
      if (patch.parentId) append(personalChildren,patch.parentId,id);
    }
  }
  function setPersonalPlaces(container = {}, categories) {
    if (categories) spatialCategories = categories;
    const currentCategories = spatialCategories || container.materialLibrary?.categories;
    const hidden = normalizeHiddenPlaceIds(container.livingJapanSettings?.hiddenPlaceIds).sort();
    const visibility = JSON.stringify(hidden);
    if (hiddenSignature !== visibility) {
      searchHiddenIds = new Set(hidden.flatMap(id => [id, hiddenPlaceId(id, baseData)]));
      hiddenSignature = visibility;
    }
    const nextFavorites = effectiveFavoritePlaceIds(container.livingJapanSettings, baseData).sort(), nextFavoriteSignature = JSON.stringify(nextFavorites);
    if (nextFavoriteSignature !== favoriteSignature) { favoriteIds = nextFavorites; favoriteSignature = nextFavoriteSignature; favoriteRevision++; }
    const nextEdits = normalizePlaceEdits(container.placeEdits), nextSignature = JSON.stringify(nextEdits) + placeEditCategorySignature(currentCategories);
    if (nextSignature !== editSignature) {
      personalState = { placeEdits: nextEdits, activeWorkPlaces:authorPlaces, spatialCategories:currentCategories }; editSignature = nextSignature; supplementVersion++;
      refreshCategoryChoices();
      syncLivingAreaParents();
      for (const [id, row] of builtinEntities) entities.set(id, projectPersonal(row));
      for (const [id, row] of rawBuiltinEntities) if (entities.has(id)) entities.set(id, projectPersonal(row));
      for (const [id, row] of Object.entries(nextEdits.created)) entities.set(id, projectPersonal({ id, kind: 'content_object', canonicalPlace: true, personalPlace: true, userCreated: true, packageIds: [placeEditPackageId(id)], ...row }));
      for (const [id, row] of entities) if (row.userCreated && !Object.hasOwn(nextEdits.created, id)) entities.delete(id);
      indexAuthorPlaces();
    }
    const snapshots = personalPlaceSnapshots(container), packages = new Map(), nextPlaces = new Map();
    for (const slot of Object.values(container.customSlots || {})) {
      if (!slot?.entityId || isRetiredLivingArea(slot.entityId)) continue;
      snapshots.set(slot.entityId, { ...slot, ...snapshots.get(slot.entityId), id: slot.entityId });
      if (!packages.has(slot.entityId)) packages.set(slot.entityId, []);
      packages.get(slot.entityId).push('LJ_USER_' + encodeURIComponent(slot.id));
    }
    for (const [id, row] of Object.entries(container.materialLibrary?.places || {})) snapshots.set(id, { ...snapshots.get(id), ...row, id });
    const fields = ['id', 'name', 'nameSurfaceVersion', 'surfaceNeedsContext', 'originalNeedsContext', 'typePathIds', 'displayType', 'shortName', 'originalName', 'originalNames', 'activationName', 'aliases', 'searchAliases', 'activationAliases', 'fullNames', 'chainBrand', 'chainBrandAliases', 'chainNameSource', 'chainSearchOnlyNames', 'type', 'typeId', 'subtype', 'regionCode', 'adminNodeId', 'adminPath', 'adminNodes', 'coordinates', 'summary', 'legacyPlaceId', 'climateRegionId','parentId','parents','related'];
    for (const [id, row] of snapshots) {
      const name = surfaceNameOf(row);
      if (!name || isRetiredLivingArea(row)) continue;
      const entity = Object.fromEntries(fields.filter(key => row[key] !== undefined).map(key => [key, row[key]]));
      entity.name = name;
      if (!entity.related?.length && entity.parentId && entity.parentId !== entity.adminNodeId) {
        entity.related = [{ id: entity.parentId, kind: 'within' }];
      }
      entity.adminPath = (row.adminPath || []).map(node => typeof node === 'string' ? node : node.id).filter(Boolean);
      entity.adminNodes = row.adminNodes || admin?.details(entity.adminPath) || [];
      entity.regionCode ||= entity.adminPath.map(id => admin?.nodes.get(id)?.regionCode).find(Boolean) || null;
      nextPlaces.set(id, projectPersonal(presentCatalogEntity({ ...entity, type: row.type || '具名地点', aliases: row.aliases || [], canonicalPlace:true,personalPlace: true, packageIds: [...new Set([...(packages.get(id) || []),placeEditPackageId(id)])], bodyStatus: 'empty' }, baseData)));
    }
    const signature = JSON.stringify([...nextPlaces].sort(([a], [b]) => a.localeCompare(b)));
    if (signature === personalSignature) return;
    for (const [id, entity] of entities) if (entity.personalPlace && !Object.hasOwn(nextEdits.created, id)) entities.delete(id);
    personalPlaces.clear();
    for (const [id, entity] of nextPlaces) personalPlaces.set(id, entity);
    personalSignature = signature;
    supplementVersion++;
  }
  async function personalFallbacks({ query, regionCode, adminNodeId, entityIds, isCurrent = () => true, manualTokens } = {}) {
    const allowed = Array.isArray(entityIds) ? new Set(entityIds) : null;
    const codes = index.views?.find(view => view.code === regionCode)?.regionCodes || [regionCode];
    const result = [];
    for (const snapshot of personalPlaces.values()) {
      if (!isCurrent()) return [];
      if (allowed && !allowed.has(snapshot.id)) continue;
      if (adminNodeId && personalParent(snapshot) !== adminNodeId) continue;
      if (regionCode && regionCode !== '00' && snapshot.regionCode && !codes.includes(snapshot.regionCode)) continue;
      if (query && !(manualTokens ? matchesEditedFragments(snapshot,manualTokens) : await matchesEditedSearch(snapshot,query))) continue;
      const entity = await directoryLookup(snapshot.id);
      if (!isCurrent()) return [];
      if (entity?.personalPlace) result.push(entity);
    }
    return result;
  }
  function registeredAdminNames(row) {
    // LJ-ADMIN-SEARCH-NAMES-20261124: reviewed administrative rows also use separate fields in packs predating the marker.
    if (usesSurfaceNames(row) || row && Object.hasOwn(row, 'originalName') && Array.isArray(row.searchAliases)) {
      return [surfaceNameOf(row), ...registeredAliasesOf(row)].filter(Boolean);
    }
    return null;
  }
  function supplementFields(entity, { includeActivationNames = false, manual=false } = {}) {
    if (admin.nodes.has(entity.id)) {
      const names = registeredAdminNames(entity);
      const own = names || [entity.name, entity.nameJa, ...(entity.aliases || [])].filter(Boolean);
      const parent = entity.kind === 'ward' && (entities.get(entity.parentId) || admin.nodes.get(entity.parentId));
      if (!parent || manual) return own;
      const cities = registeredAdminNames(parent) || [parent.nameJa].filter(Boolean);
      const wards = names || [entity.nameJa].filter(Boolean);
      return [...own, ...cities.flatMap(city => wards.map(ward => city + ward))];
    }
    if (usesSurfaceNames(entity) || index?.canonicalPlaces?.nameSurfaceVersion === 1) return [
      surfaceNameOf(entity), ...registeredAliasesOf(entity),
      ...(includeActivationNames ? searchableFullPlaceNames(entity) : []),
      entity.displayType, ...placeCategoryPath(entity).map(id=>categoryNames.get(id)),
    ];
    return [entity.name, entity.nameJa, entity.activationName, entity.shortName,
      ...(entity.aliases || []), ...(entity.searchAliases || []), ...searchableFullPlaceNames(entity), ...(entity.chainSearchOnlyNames || []),
      entity.type, entity.displayType, entity.subtype].filter(Boolean);
  }
  function supplementContextFields(entity) {

    const effectiveAdmin = id => admin.nodes.has(id) && (entities.get(id) || admin.nodes.get(id));
    const node = effectiveAdmin(entity.adminNodeId) || entity;
    const path = node.adminPath || entity.adminPath || [];
    const parents = path.map(id => effectiveAdmin(typeof id === 'string' ? id : id.id)).filter(parent => parent && parent.id !== entity.id);
    if (node.id !== entity.id) parents.push(node);
    if(entity.livingAreaRole)return parents.flatMap(parent=>[surfaceNameOf(parent),...registeredAliasesOf(parent)]);
    const group = groupByRegion.get(entity.regionCode);
    if (group && group.id !== entity.id) parents.push(group);
    const parentId = entity.parentId || entity.related?.find(edge => edge.kind === 'within')?.id;
    const authorParent = authorPlaces.get(parentId);
    const container = authorParent ? projectPersonal(authorParent) : entities.get(parentId);
    if (isLivingAreaSearchParent(container)) parents.push(container);
    return parents.flatMap(parent=>[surfaceNameOf(parent),...registeredAliasesOf(parent)]);
  }
  const concreteTerms=query=>placeQueryIntent(query,adminSearchTerms,categoryNames).requiredOwn;
  function matchesEditedFragments(row,tokens) {
    return matchesPlaceFragments(prepareSearchFields(supplementFields(row,{includeActivationNames:true,manual:true})),tokens);
  }
  async function matchesEditedSearch(row,query,requiredOwn=concreteTerms(query)){
    const tokens=tokenizeSearchQuery(query),own=prepareSearchFields(supplementFields(row,{includeActivationNames:true})),context=prepareSearchFields(supplementContextFields(row));
    if(matchesPreparedSearchFields(own,tokens,context,requiredOwn))return true;
    if(row.livingAreaRole || !canMatchOwn(tokens)(own))return false;
    const graph=await getDirectory();
    const paths=await graph.ancestorPaths(row.id);
    const names=paths.flat().filter(parent=>isLivingAreaSearchParent(parent) || admin.nodes.has(parent.id)).flatMap(parent=>[surfaceNameOf(parent),...registeredAliasesOf(parent)]);
    return matchesPreparedSearchFields(own,tokens,[...context,...prepareSearchFields(names)],requiredOwn);
  }
  let searchOwnFields = new WeakMap();
  const manualAdminFields = new WeakMap();
  async function searchSupplements(query, {regionCode,categoryId,entityIds,acrossAddons=false,limit=Infinity,isCurrent=()=>true,manual=false} = {}) {
    if (!isCurrent()) return [];
    const allowed = Array.isArray(entityIds) ? new Set(entityIds) : null, viewRegions = index.views?.find(v => v.code === regionCode)?.regionCodes;
    const tokens = categoryId ? null : tokenizeSearchQuery(query);
    const couldMatch = !manual && tokens && canMatchOwn(tokens);
    function matches(row) {
      if (categoryId) return Array.isArray(categoryId)
        ? placeCategoryPath(row).some(id=>categoryId.includes(id)) : placeCategoryPath(row).includes(categoryId);
      const cache=manual && admin.nodes.has(row.id) ? manualAdminFields : searchOwnFields;
      let fields=cache.get(row);
      if (!fields) cache.set(row,fields=prepareSearchFields(supplementFields(row,{manual})));
      if (manual) return matchesPlaceFragments(fields,tokens);
      return couldMatch(fields) && matchesPreparedSearchFields(fields,tokens,prepareSearchFields(supplementContextFields(row)));
    }
    const existing = index.runtimeSource?.kind === 'overture'
      ? [...admin.nodes.keys(), ...districts.keys()].map(id => entities.get(id)).filter(Boolean) : entities.values();
    const baseline = categoryId ? [] : [...existing, ...navigation.values()].filter(e => !searchHiddenIds.has(e.id) && ((baselineIds.has(e.id) && !index.canonicalPlaces) || e.kind === 'map-region' && e.id.startsWith('map-region:') || admin.nodes.has(e.id) || navigation.has(e.id)) && (!allowed || allowed.has(e.id)) && (!regionCode || regionCode === '00' || e.regionCode === regionKey(regionCode) || viewRegions?.includes(e.regionCode) || e.regionCodes?.some(code => (viewRegions || [regionKey(regionCode)]).includes(code))) && matches(e)).slice(0, limit);
    if (baseline.length < limit) baseline.push(...(await personalFallbacks({ query: categoryId ? '' : query, regionCode, entityIds, isCurrent,manualTokens:manual && tokens })).filter(row=>!searchHiddenIds.has(row.id) && (!categoryId || matches(row))).slice(0, limit - baseline.length));
    if (!isCurrent()) return [];
    const seen = new Set(baseline.map(row => row.id));
    const {isolated} = await placePlacements();
    for (const [id,node] of isolated) {
      if (baseline.length >= limit) break;
      if (seen.has(id) || allowed && !allowed.has(id) || searchHiddenIds.has(id)) continue;
      if (categoryId ? matches(node) : manual ? matchesEditedFragments(node,tokens) : await matchesEditedSearch(node,query)) {
        baseline.push(node);
        seen.add(id);
      }
    }
    const requiredOwn=!manual && tokens?.length>1 ? concreteTerms(query) : [];
    const exactWorkId = !categoryId && isWorkPlaceId(query) ? query : null;
    const shortQueryId = !categoryId ? parseShortPlaceIdQuery(query) : null;
    const exactWorkName = !categoryId && normalizeActivation(query), exactAuthorMatches = new Set();
    if (shortQueryId && !seen.has(shortQueryId) && (!allowed || allowed.has(shortQueryId)) && !searchHiddenIds.has(shortQueryId) && !withdrawnPlaces.has(shortQueryId)) {
      const directRow = authorRows.get(shortQueryId)?.row || entities.get(shortQueryId) || await resolveLight(shortQueryId);
      if (!isCurrent()) return [];
      if (directRow && (!regionCode || regionCode === '00' || (viewRegions || [regionKey(regionCode)]).includes(directRow.regionCode))) {
        seen.add(directRow.id);
        baseline.unshift(directRow);
        exactAuthorMatches.add(directRow.id);
      }
    }
    const scope = exactWorkId && (!allowed || allowed.has(exactWorkId)) ? new Set([exactWorkId]) : allowed;
    const hits = findPreparedWorkCandidates(scopedAuthorEntries(regionCode,scope,acrossAddons),{
      tokens,seen,requiredOwn,exactWorkId,categoryMatches:categoryId ? matches : null,manual,
    });
    const candidates = [];
    for (const hit of hits) {
      const { entry,direct } = hit, row = entry.row;
      if (!direct && (editedParents.has(row.id) || row.authoredParentOverride)) {
        if (await matchesEditedSearch(row,query,requiredOwn)) candidates.push({entry,direct:true});
      } else candidates.push(hit);
    }
    // Author text overlays retain their real parent paths, including the grandparent living area.
    const pending=candidates.filter(({entry,direct})=>!entry.spatial && (!direct || entry.row.kind==='facility'));
    if(pending.length && index.canonicalPlaces){
      const spatial=await run('searchSpatialContext',pending.map(({entry})=>({id:entry.row.id,regionCode:entry.row.regionCode,adminNodeId:entry.row.adminNodeId})));
      if(!isCurrent())return [];
      pending.forEach(({entry},i)=>{entry.spatial=spatial[i] || {};});
    }
    for(const {entry,direct} of candidates){
      const row=entry.row, extra=entry.spatial;
      if(searchHiddenIds.has(row.id) || (baseline.length>=limit && !row.fictionalStageBoost))continue;
      if(direct || matchesPreparedSearchFields(entry.searchFields,tokens,[...entry.contextFields,...(extra?.context||[])],requiredOwn)){
        seen.add(row.id);baseline.push(extra?.hasChildren ? {...row,hasChildren:true} : row);
        if (direct && (row.id===exactWorkId || exactWorkName && entry.names.includes(exactWorkName))) exactAuthorMatches.add(row.id);
      }
    }
    const editedIds = new Set([...Object.keys(personalState.placeEdits.overrides), ...Object.keys(personalState.placeEdits.created)]);
    for (const id of editedIds) {
      if (baseline.length >= limit) break;
      if (searchHiddenIds.has(id) || authorRows.has(id) || seen.has(id) || allowed && !allowed.has(id)) continue;
      const entity = await resolveLight(id);
      if (!isCurrent()) return [];
      if (!entity || regionCode && regionCode !== '00' && !(viewRegions || [regionKey(regionCode)]).includes(entity.regionCode)) continue;
      if (categoryId ? matches(entity) : manual ? matchesEditedFragments(entity,tokens) : await matchesEditedSearch(entity,query,requiredOwn)) { seen.add(entity.id); baseline.push(entity); }
    }
    baseline.sort((a,b) => Number(!!b.fictionalStageBoost)-Number(!!a.fictionalStageBoost));
    const visible=await Promise.all(baseline.slice(0,limit).map(row=>isolated.get(row.id) || (row.isAdministrative && !acrossAddons ? withAdminReference(row) : row)));
    return visible.map(entity => ({ id: entity.id, name: entity.name, type: entity.displayType || entity.type, regionCode: entity.regionCode,
      ...(exactAuthorMatches.has(entity.id) ? {exactAuthorMatch:true} : {}),
      searchSource: navigation.has(entity.id) ? 'navigation' : admin.nodes.has(entity.id) ? 'administration' : entity.kind === 'map-region' ? 'district' : entity.personalPlace ? 'personal' : 'baseline', entity }));
  }
  const byPlace = new Map();
  for (const p of baseData.packages || []) { if (!p.placeId) continue; if (!byPlace.has(p.placeId)) byPlace.set(p.placeId, []); byPlace.get(p.placeId).push(p.id); }
  const stationByLegacy = new Map(), railLegacy = new Map();
  for (const s of baseData.stationAdministration?.stations || []) for (const id of s.legacyStationIds || []) stationByLegacy.set(id, s);
  const remember = entity => {
    if (!entity || isRetiredLivingArea(entity) || isHiddenAggregateDisplayPoint(entity)) return null;
    if (isSecondaryDisplayPoint(entity)) return entities.get(displayRepresentativeId(entity.id)) || null;
    // LJ-ADMIN-IDENTITY-20261119: a point result never replaces the administrative master row.
    if (admin?.nodes.has(entity.id)) return entities.get(entity.id) || null;
    if (withdrawnPlaces.has(entity.id)) return null;
    if (authorRows.has(entity.id)) return authorRows.get(entity.id).row;
    entity = applyRegionSelection(sanitizeIdentity(augmentDisplayRepresentative(entity)), regionSelections);
    const complete = entities.get(entity.id);
    if (entity.source?.namespace === 'living-japan-map-presentation') {
      if (entity.mapRole === 'region' && complete) return applyRegionSelection({ ...complete, mapRole: 'region' }, regionSelections);
      entity = { ...entity, canonicalPlace: true, ...(entity.kind === 'map-region' ? {} : { canonicalIndexOnly: true }) };
    }
    if (entity.canonicalIndexOnly && complete?.canonicalPlace && !complete.canonicalIndexOnly) return applyRegionSelection(complete, regionSelections);
    if (entity.canonicalPlace) {
      const sourceIds = [...new Set([entity.id, ...(entity.allSourceIds || entity.sourceIds || []), entity.legacyPlaceId].filter(Boolean))];
      const packageIds = [...new Set([...(entity.packageIds || []), ...(isPlaceEntityId(entity.id) ? [entity.id] : sourceIds).flatMap(id => byPlace.get(id) || [])])].filter(id => !baseData.runtimeTextManifest || basePackages.has(id) || id.startsWith('LJ_USER_') || id.startsWith('LJ_MATERIAL_'));
      const legacyPlaceId = entity.legacyPlaceId || sourceIds.find(id => baselineIds.has(id));
      entity = { ...entity, allSourceIds: sourceIds, packageIds, ...(legacyPlaceId ? { legacyPlaceId } : {}), bodyStatus: packageIds.some(id => independentPackage(basePackages.get(id))) ? 'builtin' : entity.bodyStatus || 'empty' };
      for (const id of sourceIds) canonicalIds.set(id, entity.id);
    }
    const legacy = !isPlaceEntityId(entity.id) && entity.type === '车站' && railLegacy.get(`n02_station_${entity.source?.group}`);
    if (legacy) entity = { ...entity, legacyPlaceId: legacy.id, packageIds: legacy.packageIds, adminPath: legacy.adminPath, adminNodes: legacy.adminNodes, bodyStatus: legacy.bodyStatus };
    if (entity.personalEdited) entity = originalEntity(entity.id) || entity;
    entity = presentCatalogEntity(entity, baseData);
    if (!entity.userCreated) {
      if (builtinEntities.has(entity.id)) builtinEntities.set(entity.id, entity);
      else {
        rawBuiltinEntities.delete(entity.id);
        rawBuiltinEntities.set(entity.id, entity);
        if (rawBuiltinEntities.size > rawBuiltinLimit) {
          const oldest = rawBuiltinEntities.keys().next().value;
          rawBuiltinEntities.delete(oldest);
          entities.delete(oldest);
        }
      }
    }
    entity = projectPersonal(entity);
    entities.set(entity.id, entity);
    if (entities.size > baselineIds.size + 6000) for (const [id] of entities) { if (!baselineIds.has(id) && !admin?.nodes.has(id)) { entities.delete(id); if (entities.size <= baselineIds.size + 4000) break; } }
    return entity;
  };
  const resolveOfficialPath = names => {
    let parentId = countryId; const path = [countryId];
    for (const name of names || []) {
      const node = [...admin.nodes.values()].find(n => n.parentId === parentId && (n.nameJa === name || n.name === name));
      if (!node) break; path.push(node.id); parentId = node.id;
    }
    return path;
  };
  function addBaseline() {
    for (const place of baseData.places || []) {
      if (admin.nodes.has(place.placeId) || withdrawnPlaces.has(place.placeId) || isRetiredLivingArea(place) || isSecondaryDisplayPoint(place) || isHiddenAggregateDisplayPoint(place)) continue;
      let path = (place.adminPath || []).filter(id => admin.nodes.has(id));
      if (path.length && path[0] !== countryId) path.unshift(countryId);
      const official = stationByLegacy.get(place.stationId || place.mapStationId);
      if (official?.officialAdminPathsJa?.[0]) path = resolveOfficialPath(official.officialAdminPathsJa[0]);
      const packageIds = byPlace.get(place.placeId) || [], pref = path.map(id => admin.nodes.get(id)).find(n => n?.kind === 'prefecture');
      const objectTypes = baseData.placePresentation?.objectTypes?.[place.sourceObjectId] || [];
      const e = { id: place.placeId, name: place.label, aliases: place.aliases || [], type: place.kind === 'station' ? '车站' : place.kind === 'editorial_area' ? '生活带' : objectTypes.join('／') || '具名地点', kind: place.kind,
        adminPath: path, adminNodes: admin.details(path), coordinates: place.coordinates || null, source: { namespace: 'living-japan-v3.6', objectId: place.sourceObjectId },
        legacyPlaceId: place.placeId, packageIds, regionCode: pref?.regionCode || null, bodyStatus: packageIds.some(id => independentPackage(basePackages.get(id))) ? 'builtin' : 'empty',
        containedBy: (baseData.locationRelations?.crossObject || []).filter(r => r.kind === 'parent_child' && r.sourceObjectId === place.sourceObjectId).map(r => `place:content_object:${r.targetObjectId}`) };
      const presented = presentCatalogEntity(e, baseData);
      builtinEntities.set(e.id, presented);
      entities.set(e.id, presented); baselineIds.add(e.id);
      if (official) railLegacy.set(official.railStationId, presented);
    }
  }

  const adminReferences=new Map(), adminReferenceReads=new Map(), categoryNames=new Map(),adminSearchTerms=new Set();
  function indexReferenceBounds() {
    for(const part of index.canonicalPlaces?.spatialIndex?.parts || []){
      if(!part.adminNodeIds?.length || !part.bounds?.every(Number.isFinite))continue;
      const nodes=part.adminNodeIds.map(id=>admin.nodes.get(id));
      if(nodes.some(node=>!node))continue;
      for(const id of new Set([nodes[0].id,...(nodes[0].adminPath||[])])){
        if(!nodes.every(node=>node.id===id || node.adminPath?.includes(id)))continue;
        const b=part.bounds, prev=adminReferences.get(id);
        adminReferences.set(id,prev ? [Math.min(prev[0],b[0]),Math.min(prev[1],b[1]),Math.max(prev[2],b[2]),Math.max(prev[3],b[3])] : [...b]);
      }
    }
  }
  async function withAdminReference(row){
    if(!row?.isAdministrative || !admin.nodes.get(row.id)?.regionCode)return row;
    if(!adminReferenceReads.has(row.id)){
      const request=run('adminReferenceBounds',row.id).then(bounds=>{
        if(!bounds)return;
        adminReferences.set(row.id,bounds);
        rememberAdministration(admin.nodes.get(row.id),authorPlaces.get(row.id));
      }).catch(err=>{adminReferenceReads.delete(row.id);throw err;});
      adminReferenceReads.set(row.id,request);
    }
    await adminReferenceReads.get(row.id);
    return entities.get(row.id) || row;
  }
  function administrationEntity(node, authorNote) {
    const packageIds = authorNote?.packageIds || [];
    const bounds=adminReferences.get(node.id);
    const authorSummary = typeof authorNote?.summary === 'string' ? authorNote.summary.trim() : '';
    const nodeSummary = typeof node?.summary === 'string' ? node.summary.trim() : '';
    const fallbackSummary = lookupBuiltinAdminSummary(node);
    const finalSummary = authorSummary || nodeSummary || fallbackSummary;
    const hasExplicitSummaryField = Boolean(finalSummary) || typeof authorNote?.summary === 'string';
    const names = authorNote?.searchAliases ?? node.searchAliases;
    return { ...node, type: '行政区', isAdministrative: true, aliases: names ?? node.aliases ?? [],
      ...(Array.isArray(names) ? { nameSurfaceVersion:1, searchAliases:names } : {}),
      ...(bounds ? {adminReferenceBounds:bounds, adminReferencePoint:{x:(bounds[0]+bounds[2])/2,y:(bounds[1]+bounds[3])/2}} : {}),
      source: node.source || { namespace: 'MLIT-N03-2026' }, packageIds, legacyPlaceId: null,
      bodyStatus: packageIds.some(id => independentPackage(basePackages.get(id))) ? 'builtin' : 'empty',
      adminNodes: admin.details(node.adminPath || []),
      ...(hasExplicitSummaryField ? { summary: finalSummary, hasSummary: Boolean(finalSummary) } : {}) };
  }
  function rememberAdministration(node, authorNote) {
    const builtin = administrationEntity(node, authorNote);
    builtinEntities.set(node.id, builtin);
    entities.set(node.id, projectPersonal(builtin));
  }

  function excludedReserveIds(ignorePreview) {
    const committed = ignorePreview && previewOverlayActive;
    const withdrawn = committed ? committedWithdrawnPlaces : withdrawnPlaces;
    const places = committed ? committedAuthorPlaces : authorPlaces;
    // LJ-RESERVE-VISIBLE · 原表的失效名字须在比较长短和登记来源之前让位。
    return new Set([...withdrawn, ...searchHiddenIds, ...places.keys(), ...editedParents.keys(),
      ...Object.keys(personalState.placeEdits.overrides)]);
  }

  async function loadIndex() {
    if (loading) return loading; if (index) return index;
    loading = (async () => {
      if (startupThread?.editorOnly && fetcher.regionIndex) index = fetcher.regionIndex;
      else {
        const response = await fetcher(nationalUrl(baseUrl, 'manifest.json'));
        if (!response.ok) throw new Error(`全国资料目录读取失败 (${response.status})`);
        index = await response.json();
      }
      admin = administration(index);
      refreshCategoryChoices();
      indexReferenceBounds();
      countryId = index.identityScheme?.rootId || index.adminNodes?.find(node => node.kind === 'country' && !node.parentId)?.id || countryId;
      navigationRoot = index.identityScheme?.navigationRootId || navigationRoot;
      unassignedId = index.identityScheme?.unassignedId || unassignedId;
      Object.assign(unassigned, {id:unassignedId, parentId:navigationRoot});
      administrativeIds.length = 0; administrativeChildren.clear(); directGeographicCounts.clear();
      for (const group of index.navigationRegions || []) {
        const navSummary = (typeof group?.summary === 'string' && group.summary.trim()) || lookupBuiltinAdminSummary(group);
        const node = {
          ...group,
          type: '地理大区',
          kind: 'navigation-region',
          browseOnly: true,
          parentId: navigationRoot,
          ...(navSummary ? { summary: navSummary, hasSummary: true } : {}),
        };
        navigation.set(node.id, node);
        for (const code of node.regionCodes) groupByRegion.set(code, node);
      }
      for (const node of admin.nodes.values()) {
        rememberAdministration(node, authorPlaces.get(node.id));
        if (node.id === countryId) continue;
        administrativeIds.push(node.id);
        if (!administrativeChildren.has(node.parentId)) administrativeChildren.set(node.parentId, []);
        administrativeChildren.get(node.parentId).push(node.id);
      }
      for (const part of index.canonicalPlaces?.geographicIndex?.parts || []) for (const [id, count] of Object.entries(part.adminCounts || {})) directGeographicCounts.set(id, (directGeographicCounts.get(id) || 0) + count);
      for (const id of admin.nodes.keys()) withdrawnPlaces.delete(id);
      indexAuthorPlaces();
      for (const [id, entry] of authorRows) entities.set(id, entry.row);
      if (index.runtimeSource?.kind !== 'overture') addBaseline();
      if (index.runtimeSource?.kind !== 'overture' && index.mapPresentationPath) {
        const response = await fetcher(nationalUrl(baseUrl, index.mapPresentationPath));
        if (!response.ok) throw new Error('地图重点目录读取失败：' + response.status);
        const presentation = await response.json();
        regionSelections = regionSelectionRelations(presentation.regions, presentation.featured);
        baseData.mapRegions = (presentation.regions || []).map(row => applyRegionSelection(row, regionSelections));
        for (const row of baseData.mapRegions) { remember(row); districts.set(row.id, row); }
      }
      const stationNames = buildStationNameRules(baseData);
      // 工程只读本体借出的公开资料；另起检索线程会重新读取同一批地区包。
      if (useWorker && !startupThread?.editorOnly && typeof Worker !== 'undefined' && (fetcher === globalThis.fetch || packSnapshot)) {
        const names = { stationNames, placeMetadata: baseData.placeMetadata, metroNames: currentMetroNames() };
        remote = workerClient(index, String(baseUrl || new URL('../', import.meta.url).href), names, packSnapshot, publishSearchUpdate, onChunkError, startupThread);
        await remote.ready;
        // Prime only the installed chat dictionary. A concurrent send joins its pending load.
        if (warmChatNames && index.canonicalPlaces?.placeActivationPaths?.length) {
          void remote.call('activationCandidates', []).catch(() => {}); // A failed read is retried by the next send.
        }
        if (packSnapshot && placeCacheFormat) {
          const identity = packSha256(packJsonBytes([placeCacheFormat,packSnapshot.schemaVersion,
            packSnapshot.manifests?.map(pack=>[pack.id,pack.contentSha256 || pack.version]),names]));
          readMemory = createWorkerReadMemory(()=>identity);
        }
      } else local = createRegionService({ index, baseUrl, fetcher, stationNames, placeMetadata: baseData.placeMetadata, onSearchUpdate: publishSearchUpdate });
      return index;
    })();
    try { return await loading; } catch (error) { index = null; loading = null; throw error; }
  }
  const dispatch = (method, ...args) => remote ? remote.call(method, ...args) : local[method](...args);
  const run = async (method, ...args) => {
    await loadIndex();
    if (pendingCategoryNames) {
      const changes = pendingCategoryNames;
      pendingCategoryNames = null;
      await dispatch('updateCategoryNames',changes);
    }
    if (pendingAdminAliases.size) {
      const changes = [...pendingAdminAliases];
      pendingAdminAliases.clear();
      await dispatch('updateAdministrativeAliases', changes);
    }
    return dispatch(method, ...args);
  };
  const runRemembered = async (method, ...args) => {
    await loadIndex();
    const read = () => readMemory ? readMemory.through(method, args, () => remote.call(method, ...args)) : run(method, ...args);
    const rows = method === 'canonicalResolve' && (!warmChatNames || startupThread?.editorOnly) && startupThread?.publicRows;
    if (!rows) return read();
    const id = args[0];
    if (rows.has(id)) return structuredClone(rows.get(id));
    const result = await read();
    if (result) rows.set(id,structuredClone(result));
    return result;
  };
  async function loadRegion(code, current = () => true) {
    const ticket = ++regionTicket;
    await loadIndex();
    code = regionKey(code);
    if (ticket !== regionTicket || !current()) return null;
    if (activeView?.code === code) return activeView;
    const view = await run('loadRegion', code, ticket);
    if (ticket !== regionTicket || !current()) {
      await run('finishRegion', ticket, false);
      return null;
    }
    // A new request during the worker acknowledgement must see the new region, even when going back.
    const committed = run('finishRegion', ticket, true);
    viewportSelection = null;
    viewportFacilityGroups.clear();
    activeCode = code;
    activeView = view;
    await committed;
    return ticket === regionTicket && current() ? view : null;
  }
  // LJ-PILOT-PLACE-ID · 同一编号转向只解一次，随后走现用地点的名单、隐藏和作者覆盖。
  async function currentPlaceQuery(query) {
    const id=parseShortPlaceIdQuery(query);
    return id ? (await api.resolvePlaceAliases([id]))[id] || query : query;
  }
  async function search(query, { regionCode = activeCode, limit = 100, entityIds, requestScope, exactFirst=false, manual=false, stationsOnly=false } = {}) {
    const requestVersion = requestScope ? nextSearchVersion(requestScope) : undefined;
    await loadIndex(); const q = await currentPlaceQuery(String(query || '').trim());
    if (!q) { if (requestScope) await run('cancelSearch', requestScope, requestVersion); return []; }
    const max = Math.min(500, Math.max(1, limit)), allowed = Array.isArray(entityIds) ? new Set(entityIds) : null;
    if (allowed?.size === 0) { if (requestScope) await run('cancelSearch', requestScope, requestVersion); return []; }
    const extra = (await searchSupplements(q, { regionCode, entityIds, limit: exactFirst || stationsOnly ? Infinity : max, manual })).map(item => item.entity);
    const baseline = stationsOnly ? extra.filter(isRailStation) : extra;
    const directId = manual && (parseShortPlaceIdQuery(q) || isWorkPlaceId(q) && q);
    const direct = directId && baseline.find(row=>row.id===directId);
    if (direct) {
      if (requestScope) await run('cancelSearch', requestScope, requestVersion);
      return [direct];
    }
    const key = exactFirst && !parseShortPlaceIdQuery(q) && !isWorkPlaceId(q) && normalize(q);
    const ordered = rows => (key ? rows.sort((a,b)=>placeSearchNameTier(a,key,q)-placeSearchNameTier(b,key,q)) : rows).slice(0,max);
    if (!index.regions?.length || !key && baseline.length >= max) {
      if (requestScope) await run('cancelSearch', requestScope, requestVersion);
      return ordered(baseline);
    }
    const found = await run('search', q, { regionCode, limit: key ? max : max - baseline.length, entityIds, requestScope, requestVersion, exactFirst, manual, stationsOnly, excludedIds: excludedPublicPlaces() });
    return ordered([...new Map([...baseline, ...found.map(remember).filter(Boolean)].map(row => [row.id, row])).values()]);
  }
  let stationMap;
  const mapStationChoices = () => stationMap ||= run('mapStationChoices').catch(error=>{stationMap=null;throw error;});
  async function searchMapStations(query) {
    if (!String(query || '').trim()) return [];
    // LJ-STATION-ID-SEARCH · Apply the station filter before limiting the current place results.
    const rows=await search(query,{regionCode:'00',stationsOnly:true,manual:true,exactFirst:true,limit:30,requestScope:'rail-stations'});
    const regions=new Map((index.regions || []).map(r=>[r.code,r.name]));
    return rows.map(({id,name,regionCode})=>({id,name,regionCode,regionName:regions.get(regionCode)||''}));
  }
  async function startSearchSession(method, query, { regionCode = activeCode, requestScope, pageSize, entityIds, onUpdate, ...options }) {
    const requestVersion = nextSearchVersion(requestScope);
    searchListeners.set(requestScope, { version: requestVersion, onUpdate, map: method === 'startMapSearch' });
    await loadIndex();
    const isCurrent = () => searchVersions.get(requestScope) === requestVersion;
    if (!isCurrent()) return { cancelled: true, requestVersion };
    if (options.directoryId && options.directoryId !== navigationRoot) {
      const {ids:descendants,paths} = await (await getDirectory()).descendantScope(options.directoryId);
      options.directoryPaths = paths;
      const {isolated} = await placePlacements();
      if (!isCurrent()) return { cancelled: true, requestVersion };
      const scope = new Set([...descendants,...isolated.keys()]);
      entityIds = entityIds ? entityIds.filter(id => scope.has(id)) : [...scope];
    }
    if (!options.categoryId) query=await currentPlaceQuery(query);
    const directId = !options.categoryId && (parseShortPlaceIdQuery(query) || isWorkPlaceId(query) && query);
    const windowTypes = !directId && options.viewWindow && options.priorityBounds
      ? mapCategoryIds(query,options.categoryId,categoryChoices) : [];
    if (windowTypes.length) options.windowTypes=windowTypes;
    let supplemental = await searchSupplements(String(query || '').trim(), {
      regionCode,categoryId:options.windowTypes || options.categoryId,entityIds,isCurrent,acrossAddons:method==='startMapSearch',manual:true,
    });
    if (!isCurrent()) return { cancelled: true, requestVersion };
    if (directId && supplemental.some(row=>row.id===directId)) {
      supplemental = supplemental.filter(row=>row.id===directId);
      entityIds = [directId];
    }
    const supplementalSignature = JSON.stringify(supplemental.slice().sort((a, b) => a.id.localeCompare(b.id)));
    const rankContext={...await rankingContext(),placePicker:Boolean(options.placePicker),queryIntent:options.categoryId || options.windowTypes ? null : placeQueryIntent(query,adminSearchTerms,categoryNames)};
    if (!isCurrent()) return {cancelled:true,requestVersion};
    const excludedIds = excludedPublicPlaces();
    return run(method, query, { ...options, regionCode, requestScope, requestVersion, pageSize, supplemental, supplementalSignature, entityIds, excludedIds,rankContext });
  }
  const startMapSearch = (query, { regionCode = activeCode, priorityBounds = null, viewWindow, requestScope = 'map-search', pageSize = 40, categoryId, entityIds, onUpdate, regionFilter } = {}) =>
    startSearchSession('startMapSearch', query, { regionCode, priorityBounds, viewWindow, requestScope, pageSize, categoryId, entityIds, onUpdate, regionFilter });
  const startTextSearch = (query, { regionCode = activeCode, directoryId, requestScope = 'browse-search', pageSize = 48, categoryId, entityIds, onUpdate,placePicker=false,regionFilter } = {}) =>
    startSearchSession('startTextSearch', query, { regionCode: directoryId ? '00' : regionCode, directoryId, requestScope, pageSize, categoryId, entityIds, onUpdate,placePicker,regionFilter });
  async function ensureFacilities(code) {
    if (!code || index.canonicalPlaces) return;
    code = regionKey(code);
    if (!facilityRegions.has(code)) facilityRegions.set(code, run('facilityGroups', code).then(groups => { for (const group of groups) facilities.add(group); }).catch(error => { facilityRegions.delete(code); throw error; }));
    await facilityRegions.get(code);
  }
  const browseEntryId = entity => canonicalIds.get(entity?.id) || displayRepresentativeId(entity?.id);
  function localEntity(id) {
    if (withdrawnPlaces.has(id)) return withdrawnFallback(id);
    if (authorRows.has(id)) return authorRows.get(id).row;
    if (Object.hasOwn(personalState.placeEdits.created, id)) return entities.get(id) || projectPersonal({ id, ...personalState.placeEdits.created[id], canonicalPlace: true, userCreated: true });
    if (admin.nodes.has(id) || navigation.has(id) || districts.has(id) || id === navigationRoot || id === unassignedId) return getEntity(id) || null;
    if (index.canonicalPlaces) {
      const cached = entities.get(canonicalIds.get(id) || id);
      if (cached?.canonicalPlace && !cached.canonicalIndexOnly && !cached.personalPlace) {
        originalEntity(cached.id);
        return cached;
      }
    }
  }
  function finishCanonicalRead(id, row) {
    if (row) return remember(row);
    resolvedOldIds.add(id);
    return personalPlaces.get(id) || (baselineIds.has(id) ? entities.get(id) : null);
  }
  async function resolveEntity(id, options = {}) {
    if (!id || isRetiredLivingArea(id) || isHiddenAggregateDisplayPoint(id)) return null;
    id = activeWorkAliases[id] || displayRepresentativeId(id);
    await loadIndex();
    if (authorRows.has(id)) return projectPersonal(await completeAuthorPlace(id));
    const known = localEntity(id);
    if (known !== undefined) return known?.isAdministrative ? withAdminReference(known) : known;
    if (index.canonicalPlaces) return finishCanonicalRead(id, await runRemembered('canonicalResolve', id));
    const existing = entities.get(id) || personalPlaces.get(id);
    return existing || remember(await run('resolve', id, { regionCode: options.regionCode || activeCode, ...options }));
  }
  async function resolvePeerDetails(ids, owners) {
    const result = new Map(), missing = [];
    if (!index.canonicalPlaces) {
      for (const id of ids) result.set(id, await resolveEntity(id));
      return result;
    }
    for (const id of ids) {
      if (!id || isRetiredLivingArea(id) || isHiddenAggregateDisplayPoint(id)) continue;
      const canonical = displayRepresentativeId(id), row = localEntity(canonical);
      if (row === undefined) missing.push({ id, canonical });
      else result.set(id, row);
    }
    if (missing.length) {
      const rows = await run('canonicalPeerDetails', missing.map(item => item.canonical), owners);
      missing.forEach(({ id, canonical }, index) => {
        const current = localEntity(canonical);
        result.set(id, current === undefined ? finishCanonicalRead(canonical, rows[index]) : current);
      });
    }
    return result;
  }
  async function directoryLookup(id) {
    if (withdrawnPlaces.has(id)) return withdrawnFallback(id);
    if (authorRows.has(id)) return authorRows.get(id).row;
    const own = entities.get(canonicalIds.get(id) || id) || navigation.get(id) || districts.get(id);
    if (own && (!index.canonicalPlaces || own.canonicalPlace || own.type === '行政区' || own.browseOnly || districts.has(id))) return own;
    const row = index.canonicalPlaces ? await run('geographicLookup', id) : await resolveEntity(id);
    if (row) return remember(row);
    resolvedOldIds.add(id);
    return personalPlaces.get(id) || null;
  }
  async function resolveLight(id) {
    id = activeWorkAliases[id] || id;
    await loadIndex();
    if (withdrawnPlaces.has(id) || authorRows.has(id) || admin.nodes.has(id) || navigation.has(id) || id === navigationRoot || id === unassignedId ||
        Object.hasOwn(personalState.placeEdits.created, id)) return resolveEntity(id);
    return remember(await run('canonicalResolveLight', id));
  }
  // LJ-MACRO-PEER-20261119: bounded raw request records are projected against the current save, never retained in the editing graph.
  const requestDetails = requestCache(64, 8000, row => 1 + (row.related?.length || 0));
  const requestPeers = requestCache(32, 6000, rows => rows.length);
  // LJ-R30-PEER-AREAS: cache the installed district list before applying personal and author changes.
  const peerAreas = requestCache(32, 6000, rows => rows.length);
  const pendingPeerAreas = new Map();
  function clearPeerAreas() {
    peerAreas.clear();
    pendingPeerAreas.clear();
  }
  const viewportFacilityGroups = requestCache(128, 8000, record => 1 + record.group.members.length);

  const readCanonical = id => runRemembered('canonicalResolve', id);
  async function resolveRequestPlace(id, readRaw = readCanonical, { ignorePreview = false } = {}) {
    const useCommitted = ignorePreview && previewOverlayActive;
    const aliases = useCommitted ? committedWorkAliases : activeWorkAliases;
    const withdrawn = useCommitted ? committedWithdrawnPlaces : withdrawnPlaces;
    const rowsMap = useCommitted ? committedAuthorRows : authorRows;
    const placesMap = useCommitted ? committedAuthorPlaces : authorPlaces;
    id = aliases[id] || id;
    await loadIndex();
    if (admin.nodes.has(id) || navigation.has(id)) return null;
    if (withdrawn.has(id)) return withdrawnFallback(id);
    let row;
    if (rowsMap.has(id)) {
      if (useCommitted) {
        const overlay = placesMap.get(id);
        row = (!index.canonicalPlaces || isWorkPlaceId(id)) ? overlay : mergePlaceTopology(await readRaw(id), overlay);
      } else {
        row = await completeAuthorPlace(id);
      }
    } else {
      const builtin = useCommitted ? rawBuiltinEntities.get(id) : originalEntity(id);
      row = builtin && !builtin.canonicalIndexOnly ? builtin : requestDetails.get(id);
    }
    if (!row) {
      row = await readRaw(id);
      if (row) requestDetails.set(id, row);
    }
    const entity = row ? projectPersonal(row) : await (useCommitted ? Promise.resolve(null) : resolveEntity(id));
    if (!entity || !editedParents.has(id) || !entity.related?.some(edge=>edge.kind==='within' && !edge.membershipKind)) return entity;
    const parent = await resolveEntity(editedParents.get(id));
    if (!['facility','station'].includes(parent?.kind)) return entity;
    return { ...entity, related:entity.related.map(edge=>edge.kind==='within' && edge.id===parent.id ? {...edge,membershipKind:'facility_member'} : edge) };
  }
  async function requestPeerRows(ids, owner, { includeSummaries = false, mapPositions = false, memberTopology = false, ignorePreview = false } = {}, read = run) {
    const useCommitted = ignorePreview && previewOverlayActive;
    const withdrawn = useCommitted ? committedWithdrawnPlaces : withdrawnPlaces;
    const rowsMap = useCommitted ? committedAuthorRows : authorRows;
    const placesMap = useCommitted ? committedAuthorPlaces : authorPlaces;
    const key = JSON.stringify([owner.id, owner.adminNodeId, owner.regionCode, ids, includeSummaries, mapPositions, memberTopology, useCommitted]);
    let rows = requestPeers.get(key);
    if (!rows) {
      const method = includeSummaries ? 'canonicalResolveLights' : 'canonicalPeerRows';
      rows = await read(method, ids.filter(id => !withdrawn.has(id)), { adminNodeId: owner.adminNodeId, regionCode: owner.regionCode,
        ...(mapPositions ? {mapPositions:true} : {}), ...(memberTopology ? {memberTopology:true} : {}) });
      requestPeers.set(key, rows);
    }
    const found = new Map(rows.map(row => {
      if (row.facilityMemberCoordinates) {
        const {facilityMemberCoordinates, ...member} = row;
        // Preserve the complete-record precedence of the original coordinate lookup.
        const complete = entities.get(row.id);
        row = {...member, coordinates:complete?.canonicalPlace && !complete.canonicalIndexOnly ? complete.coordinates : facilityMemberCoordinates};
      }
      return [row.id, projectPersonal(placesMap.has(row.id) ? mergePlaceTopology(row,placesMap.get(row.id)) : row)];
    }));
    const result = await Promise.all(ids.map(id => withdrawn.has(id) ? withdrawnFallback(id) : found.get(id) || rowsMap.get(id)?.row || (editedParents.has(id) ? resolveRequestPlace(id, readCanonical, { ignorePreview }) : null)));
    return result.filter(Boolean);
  }
  // LJ-FACILITY-MEMBERS-20261122: the map hands over the row it holds for a building, and the district directory,
  // already loaded for the view, then names the members without the building's complete row. That holds for an
  // unedited indexed row only, and only while the directory has as many members as the building counts; every other
  // building is read whole.
  function canUseMemberDirectory(id, owner) {
    if (owner?.id !== id || owner.kind !== 'facility' || !owner.adminNodeId || !owner.canonicalIndexOnly || owner.personalEdited || owner.userCreated) return false;
    if (withdrawnPlaces.has(id) || authorRows.has(id) || admin.nodes.has(id) || navigation.has(id)) return false;
    const builtin = originalEntity(id);
    return !builtin || builtin.canonicalIndexOnly;
  }
  async function directoryFacilityMembers(id, owner, read) {
    const ids = await read('canonicalFacilityMemberIds', id, { adminNodeId: owner.adminNodeId, regionCode: owner.regionCode });
    if (!ids || !editedParents.size) return ids;
    return [...new Set([...ids.filter(child => !editedParents.has(child)), ...(personalChildren.get(id) || [])])];
  }
  async function requestMemberIds(id, owner, { ignorePreview = false } = {}) {
    await loadIndex();
    if (index.canonicalPlaces?.schemaVersion !== 2 || !owner?.canonicalPlace) return null;
    const useCommitted = ignorePreview && previewOverlayActive;
    const withdrawn = useCommitted ? committedWithdrawnPlaces : withdrawnPlaces;
    const ids = await directoryFacilityMembers(id, owner, run);
    return ids ? ids.filter(child => !withdrawn.has(child)) : null;
  }
  async function requestFacilityGroup(id, options = {}) {
    await loadIndex();
    const dataRevision = supplementVersion, starsRevision = favoriteRevision;
    const {containers:favoriteContainers, contentContainers, revision} = await favoriteMemberContainers(options.favoriteIds || [],options.bodyIds || []);
    const owner = options.owner;
    const stationOwner = owner?.mapRole === 'station' && (owner.capitalFavoriteContainer || owner.capitalContentContainer) &&
      (owner.id === id || owner.favoriteStationSections?.some(section => section.place.id === id));
    const markContainer = row => {
      if(!row)return row;
      const favorite=favoriteContainers.has(row.id) || stationOwner && row.id===owner.id && owner.capitalFavoriteContainer;
      const content=contentContainers.has(row.id) || stationOwner && row.id===owner.id && owner.capitalContentContainer;
      return favorite || content ? {...row,...(favorite?{capitalFavoriteContainer:true}:{}),...(content?{capitalContentContainer:true}:{})} : row;
    };
    const directory = canUseMemberDirectory(id, owner);
    const key = owner && JSON.stringify([dataRevision, id, starsRevision, revision, Boolean(stationOwner), owner.capitalFavoriteContainer === true,
      directory ? [owner.adminNodeId, owner.regionCode] : null]);
    const cached = key && viewportFacilityGroups.get(key);
    if (cached) return cached.fromOwner ? { ...cached.group, parent: markContainer(owner) } : cached.group;
    const read = owner?.capitalFavoriteContainer === true ? runRemembered : run;
    const listed = directory ? await directoryFacilityMembers(id, owner, read) : null;
    const parent = markContainer(listed ? options.owner : await resolveRequestPlace(id));
    if (parent?.kind !== 'facility' && !(stationOwner && parent?.kind === 'station')) return { parent, members: [], memberIds: [] };
    // A complete v2 parent carries only its official children. An installed reserve supplies its own memberships.
    const memberships = !listed && index.canonicalPlaces?.schemaVersion === 2 && parent.canonicalPlace
      ? await directoryFacilityMembers(id, parent, read) : null;
    const contained = (parent.related || []).filter(edge => edge.kind === 'contains' && edge.membershipKind === 'facility_member' && edge.id).map(edge => edge.id);
    const ids = listed || [...new Set([...(memberships || []), ...contained])];
    const peers = ids.length ? await requestPeerRows(ids, parent, {includeSummaries:!owner, mapPositions:Boolean(owner && options.overview)}, read) : [];
    const missing = peers.filter(row => row?.canonicalIndexOnly && !row.coordinates);
    let positioned = peers;
    if (missing.length) {
      // District peer rows omit geometry; the parent's district directory points at the light rows that carry it, in one worker request.
      const resolved = await read('canonicalResolveLights', missing.map(row => row.id), { adminNodeId: parent.adminNodeId, regionCode: parent.regionCode });
      const coordinates = new Map(resolved.map(row => [row.id, remember(row)?.coordinates]).filter(([, point]) => point));
      positioned = peers.map(row => row?.canonicalIndexOnly && !row.coordinates && coordinates.has(row.id) ? { ...row, coordinates: coordinates.get(row.id) } : row);
    }
    const members = positioned.map(markContainer);
    const group = { parent, members, memberIds: members.map(row => row.id) };
    if (key) viewportFacilityGroups.set(key, { group, fromOwner: Boolean(listed) });
    return group;
  }
  async function requestFacilityGroups(ids, options = {}) {
    const entries = await Promise.all([...new Set(ids)].map(async id => [id, await requestFacilityGroup(id, options)]));
    return new Map(entries);
  }

  let favoriteContainerKey = '', favoriteContainerPromise, membershipRevision = 0;
  const noFavoriteContainers = { memberParents:new Map(),notableMembers:new Map(), containers:new Map(),contentContainers:new Map(),stationSections:new Map(),contentStationSections:new Map(),revision:0 };
  function favoriteMemberContainers(favoriteIds,bodyIds=[]) {
    if (!favoriteIds.length && !bodyIds.length) return noFavoriteContainers;
    const key = JSON.stringify([supplementVersion, [...new Set(favoriteIds)].sort(), [...new Set(bodyIds)].sort()]);
    if (key === favoriteContainerKey) return favoriteContainerPromise;
    favoriteContainerKey = key;
    const revision = ++membershipRevision;
    favoriteContainerPromise = (async () => {
      const containers=new Map(),contentContainers=new Map(),stationSections=new Map(),contentStationSections=new Map();
      const memberParents = new Map();
      const visited=new Map(),flags=new Map(),queue=[];
      const STAR=1,BOOK=2;
      function enqueue(id,bits){
        const previous=flags.get(id) || 0;
        if((previous|bits)===previous)return;
        flags.set(id,previous|bits);queue.push(id);
      }
      for(const id of favoriteIds)enqueue(id,STAR);
      for(const id of bodyIds)enqueue(id,BOOK);
      // LJ-SHARED-STATION-STAR-20261124: an explicitly linked section keeps its own identity and members.
      function recordStationSection(place,bits) {
        const ringId = place?.officialRail?.mapStationId;
        if (place?.kind !== 'station' || !ringId || ringId === place.id) return;
        for(const sections of [bits&STAR ? stationSections:null,bits&BOOK ? contentStationSections:null]){
          if(!sections)continue;
          if(!sections.has(ringId))sections.set(ringId,new Map());
          sections.get(ringId).set(place.id,place);
        }
      }
      const needsParent = (edge,id,bits) => edge.kind==='within' && edge.membershipKind==='facility_member' && edge.id && edge.id!==id &&
        (bits&STAR && !containers.has(edge.id) || bits&BOOK && !contentContainers.has(edge.id));
      // LJ-FAVORITE-PARENT-PREFETCH-20261130: prefetch raw replies by generation, then apply edits, aliases and station membership in queue order.
      function prefetch(generation) {
        const pending = new Map();
        const skip = id => !admin || admin.nodes.has(id) || navigation.has(id) || withdrawnPlaces.has(id);
        const peek = id => {
          const builtin = builtinEntities.get(id) || rawBuiltinEntities.get(id);
          return builtin && !builtin.canonicalIndexOnly ? builtin : requestDetails.peek(id);
        };
        function start(id) {
          if (pending.has(id)) return;
          const reply = readCanonical(id);
          // An alias can make a speculative read unnecessary. The first actual reader still receives its failure.
          reply.catch(() => {});
          pending.set(id, reply);
        }
        for (const id of generation) {
          const bits=flags.get(id)&~(visited.get(id)||0);
          if (!bits || skip(id)) continue;
          const row = peek(id);
          if (!row) { start(id); continue; }
          let projected;
          try { projected = projectPersonal(row); } catch { continue; }
          for (const edge of projected?.related || []) {
            if (needsParent(edge,id,bits) && !skip(edge.id) && !peek(edge.id)) start(edge.id);
          }
        }
        return id => {
          const reply = pending.get(id);
          pending.delete(id);
          return reply || readCanonical(id);
        };
      }
      while (queue.length) {
        const generation = queue.splice(0), readRaw = prefetch(generation);
        for (const id of generation) {
          const bits=flags.get(id)&~(visited.get(id)||0);
          if (!bits) continue;
          visited.set(id,flags.get(id));
          let row;
          try { row = await resolveRequestPlace(id, readRaw); } catch { continue; }
          recordStationSection(row,bits);
          for (const edge of row?.related || []) {
            if (edge.kind === 'within' && edge.membershipKind === 'facility_member' && edge.id !== id) {
              if (!memberParents.has(id)) memberParents.set(id, new Set());
              memberParents.get(id).add(edge.id);
            }
            if (!needsParent(edge,id,bits)) continue;
            let parent;
            try { parent = await resolveRequestPlace(edge.id, readRaw); } catch { continue; }
            if (parent?.kind !== 'facility' && parent?.kind !== 'station') continue;
            if(bits&STAR)containers.set(parent.id,parent.kind);
            if(bits&BOOK)contentContainers.set(parent.id,parent.kind);
            recordStationSection(parent,bits);
            // A station represents its own contents. Only a favorite on the station itself reaches a building above it.
            if (parent.kind === 'facility') enqueue(parent.id,bits);
          }
        }
      }
      const notableMembers = notableTenantCounts([...favoriteIds, ...bodyIds], memberParents, containers, contentContainers);
      return { memberParents,containers,contentContainers,stationSections,contentStationSections,notableMembers,revision };
    })().catch(() => ({ ...noFavoriteContainers, revision }));
    return favoriteContainerPromise;
  }

  async function requestPeerAreaRows(owner) {
    const { regionCode, adminNodeId } = owner;
    const key = JSON.stringify([regionCode, adminNodeId]);
    let rows = peerAreas.get(key);
    if (!rows) {
      let reading = pendingPeerAreas.get(key);
      if (!reading) {
        reading = run('canonicalPeerAreaRows', { regionCode, adminNodeId }).then(items => {
          if (pendingPeerAreas.get(key) === reading) peerAreas.set(key, items);
          return items;
        }).finally(() => {
          if (pendingPeerAreas.get(key) === reading) pendingPeerAreas.delete(key);
        });
        pendingPeerAreas.set(key, reading);
      }
      rows = await reading;
    }
    return rows.filter(row => !withdrawnPlaces.has(row.id)).map(row => authorRows.get(row.id)?.row || projectPersonal(row));
  }
  // LJ-R50-UNASSIGNED: keep the saved parent on the place and project its currently available directory edges.
  let placementsVersion = -1, placementsPromise;
  async function placePlacements() {
    for (;;) {
      const version = supplementVersion;
      if (placementsVersion !== version || !placementsPromise) {
        placementsVersion = version;
        const reading = buildPlacePlacements().catch(error => {
          if (placementsPromise === reading) placementsPromise = null;
          throw error;
        });
        placementsPromise = reading;
      }
      const placements = await placementsPromise;
      if (version === supplementVersion) return placements;
    }
  }
  async function buildPlacePlacements() {
    const rows = new Map(), declared = new Map(), isolated = new Map();
    function add(entity, adminNodeId) {
      if (!entity || admin.nodes.has(entity.id)) return;
      const parents = spatialParentIds(entity);
      const node = {...entity,adminNodeId};
      if (parents.length || Object.hasOwn(entity,'parentId')) node.parents = parents.map(id=>({id,regionCode:entity.regionCode}));
      else delete node.parents;
      rows.set(node.id,node);
      // Sparse edits without a spatial declaration inherit their official directory record.
      if (parents.length || Object.hasOwn(entity,'parentId') || entity.userCreated || entity.personalPlace || isWorkPlaceId(entity.id))
        declared.set(node.id,parents);
    }
    for (const row of await personalFallbacks()) add(row,personalParent(row));
    for (const {row} of authorRows.values()) add(row,row.adminNodeId);
    for (const id of new Set([...Object.keys(personalState.placeEdits.overrides),...Object.keys(personalState.placeEdits.created)])) {
      if (admin.nodes.has(id)) continue;
      const row = await resolveEntity(id);
      if (row) add(row,row.adminNodeId ?? row.adminPath?.at(-1));
    }
    const targets = new Map(), missing = [];
    for (const id of new Set([...declared.values()].flat())) {
      const effective = activeWorkAliases[id] || id;
      if (rows.has(effective) || admin.nodes.has(effective) || navigation.has(effective) || districts.has(effective) ||
          effective === navigationRoot || !index.canonicalPlaces && baselineIds.has(effective)) targets.set(id,effective);
      else if (effective !== unassignedId && !withdrawnPlaces.has(effective)) missing.push(id);
    }
    if (missing.length) {
      const values = missing.map(id=>activeWorkAliases[id] || id), scopes = Object.create(null);
      if (!index.canonicalPlaces?.placeTables?.length) {
        for (const [child,parents] of declared) for (const parent of parents) {
          const row = rows.get(child), key = activeWorkAliases[parent] || parent;
          (scopes[key] ||= []).push({adminNodeId:row.adminNodeId,regionCode:row.regionCode});
        }
      }
      const actual = index.canonicalPlaces ? await run('directoryParentIds',values,scopes) :
        await Promise.all(values.map(async id=>(await resolveEntity(id))?.id));
      missing.forEach((id,i)=>{ if (actual[i] && !withdrawnPlaces.has(actual[i])) targets.set(id,actual[i]); });
    }
    for (const [id,parents] of declared) {
      const node = rows.get(id);
      const available = [...new Set(parents.map(parent=>targets.get(parent)).filter(Boolean))];
      if (available.length) {
        node.parents = available.map(parent=>({id:parent}));
        continue;
      }
      const adminId = personalParent(node);
      if (!parents.length && adminId !== unassignedId) continue;
      const status = {parentId:parents.find(parent=>parent !== unassignedId) || null};
      if (adminId !== unassignedId) Object.assign(status,{adminNodeId:adminId,adminName:admin.nodes.get(adminId).name});
      isolated.set(id,{...node,unassigned:status});
      node.parents = [{id:unassignedId}];
      node.unassigned = status;
    }
    return {rows,isolated};
  }
  // LJ-R79-INDEPENDENT: only the root belongs in the directory slot. Follow saved parents for a recalled name.
  function independentAncestors(id, rows) {
    const path = [], seen = new Set();
    let node = rows.get(id);
    while (node && !seen.has(node.id) && personalParent(node) === unassignedId) {
      if (node.unassigned) return node.unassigned.parentId ? null : path;
      if (node.parents?.length !== 1 || node.parentIsNavigation) break;
      seen.add(node.id);
      node = rows.get(node.parents[0].id);
      if (node) path.push(node.id);
    }
    return null;
  }
  async function unassignedFor(entity) {
    const id = typeof entity === 'string' ? entity : entity?.id;
    await loadIndex();
    if (!authorRows.has(id) && !personalPlaces.has(id) && !Object.hasOwn(personalState.placeEdits.created,id) &&
        !Object.hasOwn(personalState.placeEdits.overrides,id)) return null;
    return (await placePlacements()).isolated.get(id)?.unassigned || null;
  }
  async function directorySupplements() {
    const {rows,isolated} = await placePlacements(), nodes = [];
    for (const group of navigation.values()) nodes.push({ ...group, isNavigation: true, parents: [{ id: navigationRoot }] });
    for (const entity of adminChildrenAll()) {
      const parentId = entity.parentId === countryId ? groupByRegion.get(entity.regionCode)?.id || navigationRoot : entity.parentId || navigationRoot;
      const childCount = (directGeographicCounts.get(entity.id) || 0) + (administrativeChildren.get(entity.id)?.length || 0);
      nodes.push({ ...entity, isAdministrative: true, childCount, parents: [{ id: parentId, regionCode: entity.regionCode }] });
    }
    if (isolated.size || publicUnassigned()) nodes.push({ ...unassigned, isNavigation: true,
      childCount: directGeographicCounts.get(unassignedId) || 0, parents: [{ id: navigationRoot }] });
    for (const entity of districts.values()) {
      if (!entity.id.startsWith('map-region:')) continue;
      nodes.push({ ...entity, adminNodeId: entity.adminNodeId || entity.adminPath?.at(-1), parents: [] });
    }
    if (!index.canonicalPlaces) for (const id of baselineIds) {
      const entity = entities.get(id);
      nodes.push({ ...entity, adminNodeId: entity.adminPath?.at(-1), parents: (entity.containedBy || []).map(id => ({ id, regionCode: entity.regionCode })) });
    }
    for (const row of rows.values()) nodes.push(row);
    if (index.canonicalPlaces && index.runtimeSource?.kind !== 'overture') for (const row of identityOverrides) {
      if (index.packageMode && !index.activeRegionCodes?.includes(row.regionCode)) continue;
      const entity = remember({ ...row, canonicalPlace: true, adminPath: [...(admin.nodes.get(row.adminNodeId)?.adminPath || []), row.adminNodeId].filter(Boolean) });
      if (entity) nodes.push({ ...entity, parents: (row.related || []).filter(e => e.kind === 'within').map(e => ({ id: e.id, regionCode: row.regionCode })) });
    }
    return nodes;
  }
  const adminChildrenAll = () => administrativeIds.map(id => entities.get(id));
  function directoryNode(node) {
    if (!node?.id || isRetiredLivingArea(node) || isHiddenAggregateDisplayPoint(node) || isSecondaryDisplayPoint(node)) return null;
    if (node.ref && (admin.nodes.has(node.id) || withdrawnPlaces.has(node.id))) return null;
    if (withdrawnPlaces.has(node.id) && !personalPlaces.has(node.id)) return null;
    const override = getIdentityOverride(node.id);
    return override ? { ...node, name: override.name, adminNodeId: override.adminNodeId, regionCode: override.regionCode } : node;
  }
  async function getDirectory() {
    await loadIndex();
    for (;;) {
      if (!directory) {
        let view = index;
        if (!index.canonicalPlaces?.geographicIndex) {
          const codes = new Set(index.canonicalPlaces?.catalogIndex?.parts.flatMap(p => p.regionCodes || ['00']) || index.regions?.map(r => r.code) || []);
          view = { ...index, canonicalPlaces: { ...index.canonicalPlaces, geographicIndex: { version: 1, parts: [...codes].map(code => ({ path: '@experiment/' + code, regionCodes: [code] })) } } };
        }
        directory = createGeographicDirectory({ index: view,
          read: path => path.startsWith('@experiment/') ? run('geographicNodes', path.slice(12)) : run('geographicRead', path),
          lookup: directoryLookup, mapTenantRows:(ids,owner)=>requestPeerRows(ids,owner,{includeSummaries:true}),
          readSummaryFlags:async (nodes, owner) => {
            const rows = await requestPeerRows(nodes.map(row => row.id), owner, {includeSummaries:true});
            return new Set(rows.filter(row => row.hasSummary || row.summary || baseData.placeMetadata?.entities?.[row.id]?.summary).map(row => row.id));
          },
          supplements: directorySupplements, normalizeNode: directoryNode, rootId: navigationRoot, unassignedId });
      }
      if (directoryVersion === supplementVersion) return directory;
      if (!directoryRefresh) {
        const graph = directory, version = supplementVersion;
        const pending = graph.refreshSupplements()
          .then(() => { if (directory === graph) directoryVersion = version; })
          .finally(() => { if (directoryRefresh === pending) directoryRefresh = null; });
        directoryRefresh = pending;
      }
      await directoryRefresh;
    }
  }
  async function hydrateDirectoryNode(node) {
    if (!node) return null;
    const withdrawn = withdrawnPlaces.has(node.id);
    let entity = withdrawn ? withdrawnFallback(node.id) : entities.get(canonicalIds.get(node.id) || node.id) || navigation.get(node.id);
    if (!withdrawn && node.ref && (!entity || entity.personalPlace)) entity = remember(await run('geographicResolve', node.ref));
    if (!entity && node.unassigned) entity = (await placePlacements()).isolated.get(node.id);
    if (!entity) entity = remember(node);
    if (!entity) return null;
    const isReserveNode = Boolean(entity.isReserve || String(node.ref?.path || '').includes('/reserve/'));
    const value = displayPlaceName({
      ...entity,
      ...(isReserveNode ? { isReserve: true } : {}),
      parents: (node.parents || []).map(ref => ({ ...ref })),
      hasChildren: Boolean(node.hasChildren || node.childCount),
      childCount: node.childCount || 0,
    });
    if (node.unassigned) return {...value,unassigned:node.unassigned};
    entities.set(value.id, value);
    return value;
  }
  const mappedIds = ids => ids?.map(id => isPlaceEntityId(id) ? id : canonicalIds.get(id) || id);
  const excludedPublicPlaces = () => [...new Set([...withdrawnPlaces, ...searchHiddenIds, ...Array.from(authorRows.values(),entry=>entry.searchFields && entry.row.id).filter(Boolean), ...mappedIds(Object.keys(personalState.placeEdits.overrides))])];
  let rankSource, rankSourceVersion, rankSnapshot, rankSignature, rankVersion=0,rankPending;
  function refreshRank(){
    const version=rankSource?.version() ?? 0;
    const stamp=[version,supplementVersion,favoriteRevision,hiddenSignature].join('/');
    if(rankSourceVersion===stamp)return;
    rankSourceVersion=stamp;
    const snapshot=rankSource?.read() || {favorites:favoriteIds};
    const signature=JSON.stringify([supplementVersion,hiddenSignature,snapshot]);
    if(signature!==rankSignature){
      rankSignature=signature;rankSnapshot=snapshot;rankVersion++;rankPending=null;
    }
  }
  function rankingRevision(){refreshRank();return rankVersion;}
  function rankingContext(){
    refreshRank();
    if(!rankPending){
      const snapshot=rankSnapshot,version=rankVersion;
      rankPending=Promise.resolve(favoriteMemberContainers(snapshot.favorites||[],snapshot.bodies||[])).then(m=>({...snapshot,version,
        favoriteContainers:[...m.containers.keys()],bodyContainers:[...m.contentContainers.keys()]}));
    }
    return rankPending;
  }
  const directoryOptions = async options => {
    refreshRank();
    const rankContext = options.regionOrder ? {...rankSnapshot, version:rankVersion} : await rankingContext();
    return {...options, favoriteIds:mappedIds(options.favoriteIds), entityIds:mappedIds(options.entityIds), rankContext};
  };
  let anchorTableLanes;
  function anchorSourceLane(node) {
    if (!node) return undefined;
    if (authorRows.has(node.id) || Object.hasOwn(personalState.placeEdits.created,node.id)) return 0;
    anchorTableLanes ||= new Map((index.canonicalPlaces?.placeTables || []).map(table=>[table.path,table.reserve ? 1 : 0]));
    return node.reserveLane ?? (typeof node.isReserve==='boolean' ? Number(node.isReserve) : anchorTableLanes.get(node.ref?.path))
      ?? (String(node.ref?.path || '').includes('/reserve/') ? 1 : undefined);
  }
  async function browsePage(id, options = {}) {
    const graph = await getDirectory(), result = await graph.page(id, await directoryOptions(options));
    if (!options.anchorFormalOnly) return { ...result, items: (await Promise.all(result.items.map(hydrateDirectoryNode))).filter(Boolean) };
    const excludedIds = [];
    const items = await Promise.all(result.items.map(async node=>{
      const lane = anchorSourceLane(node);
      if (searchHiddenIds.has(node.id) || lane===1) {
        excludedIds.push(node.id);
        return null;
      }
      const row = options.anchorStructureOnly ? node : await hydrateDirectoryNode(node);
      return lane===0 && row && (row.isReserve!==false || row.reserveLane===1) ? {...row,isReserve:false,reserveLane:0} : row;
    }));
    return {...result, items:items.filter(Boolean), excludedIds, nextOffset:result.offset+result.items.length};
  }
  async function browseChildren(id, options = {}) { return (await browsePage(id, options)).items; }
  async function livingAreaDirectory(districtId, targetId = null) {
    const graph = await getDirectory(), district = await browseNode(districtId);
    if (!isLivingAreaDistrict(district)) return null;
    const owner = {...district,adminNodeId:district.id};
    async function members(id) {
      const nodes = await graph.directMembers(id);
      const byId = new Map((await requestPeerRows(nodes.filter(row=>row.ref).map(row=>row.id),owner,{includeSummaries:true}))
        .map(row=>[row.id,row]));
      return Promise.all(nodes.map(async node => {
        const row = byId.get(node.id) || await hydrateDirectoryNode(node) || node;
        return {...row,adminNodeId:node.adminNodeId,parents:node.parents,childCount:node.childCount};
      }));
    }
    const [direct, previous, official] = await Promise.all([
      members(districtId), targetId ? members(targetId) : [], requestPeerAreaRows(owner),
    ]);
    const areas = new Map();
    const allAreas = [...official,...[...authorRows.values()].map(entry=>entry.row),
      ...direct,...Object.keys(personalState.placeEdits.created).map(getEntity)];
    for (const row of allAreas) if (row?.adminNodeId===districtId && isLivingArea(row)) areas.set(row.id,row);
    return {district,direct,previous,areas:[...areas.values()]};
  }
  async function mapDirectChildren(parent, favoriteIds) {
    const graph=await getDirectory();
    const {items}=await graph.page(parent.id,await directoryOptions({limit:Number.MAX_SAFE_INTEGER,favoriteIds}));
    const rows=await requestPeerRows(items.map(item=>item.id),parent,{includeSummaries:true});
    const byId=new Map(rows.map(row=>[row.id,row]));
    const members=await Promise.all(items.map(async node=>{
      const row=byId.get(node.id) || await hydrateDirectoryNode(node);
      return row && {...row,childCount:node.childCount,directoryChildCount:node.childCount};
    }));
    return {parent,members:members.filter(Boolean),fromDirectory:true};
  }
  async function currentMapCounts(code, base, points) {
    if (code !== 'metro' || !index.canonicalPlaces?.geographicIndex?.parts?.length) return base;
    if (mapCountRevision !== supplementVersion) {
      mapCountRevision = supplementVersion;
      const changed = new Map();
      for (const row of authorPlaces.values()) {
        const ids = spatialParentIds(row);
        if (!ids.length && !Object.hasOwn(row,'parentId')) continue;
        changed.set(row.id,ids);
      }
      for (const id of withdrawnPlaces) changed.set(id,[]);
      for (const [id,parent] of editedParents) changed.set(id,parent ? [parent] : []);
      const edits=[...changed], key=JSON.stringify(edits);
      if (key!==mapTopologyKey) {
        mapTopologyKey=key;
        changedMapParents=edits.length ? run('changedMapParents',code,edits).then(ids=>new Map(ids.map(id=>[id,null]))) : new Map();
      }
    }
    const parents = await changedMapParents;
    if (!parents.size) return base;
    const counts={...base};
    for (const id of parents.keys()) {
      if (points.get(id)?.kind!=='facility' && !Object.hasOwn(base,id)) continue;
      if (!parents.get(id)) parents.set(id,getDirectory().then(graph=>graph.page(id,{limit:1})).then(page=>page.total));
      counts[id]=await parents.get(id);
    }
    return counts;
  }
  const children = browseChildren;
  async function browseNode(id) { return hydrateDirectoryNode(await (await getDirectory()).node(id)); }
  async function browseParent(entity, options = {}) {
    const path = await (await getDirectory()).path(typeof entity === 'string' ? entity : browseEntryId(entity), options);
    return path.at(-2)?.id || navigationRoot;
  }
  async function browseLocation(entity, options = {}) {
    return (await getDirectory()).locate(browseEntryId(entity), await directoryOptions(options));
  }
  const adminChildren = id => (administrativeChildren.get(id) || []).map(childId => entities.get(childId));
  const navigationChildren = (id = navigationRoot, options = {}) => browseChildren(id, options);
  async function navigationPath(id, options = {}) {
    if (id === countryId || id === navigationRoot) return [];
    const nodes = await (await getDirectory()).path(id, options);
    if (options.directory) return nodes;
    return (await Promise.all(nodes.map(hydrateDirectoryNode))).filter(Boolean);
  }
  async function ancestorPaths(id, options = {}) {
    const graph = await getDirectory();
    if (id === countryId || id === navigationRoot) return [];
    const trails = await graph.ancestorPaths(id, options);
    if (options.directory) return trails;
    return trails.map(trail => {
      const spatial = trail.filter(node => !node.isNavigation && !node.browseOnly);
      const first = spatial[0]?.id || id;
      const ancestors = admin.nodes.get(first)?.adminPath || [];
      return [...ancestors.map(getEntity).filter(Boolean), ...spatial];
    });
  }
  async function normalizeBrowseState(state = {}) {
    await loadIndex();
    const translate = async id => {
      if (!id || id === countryId) return navigationRoot;
      if (id.startsWith('browse-category:')) {
        const part = id.slice('browse-category:'.length).split(':')[0];
        return decodeURIComponent(part);
      }
      if (id.startsWith('facility:base:')) return id.slice('facility:base:'.length);
      if (id.startsWith('facility:')) {
        if (state.regionCode) await ensureFacilities(state.regionCode);
        return facilities.get(id)?.entityId || navigationRoot;
      }
      return id;
    };
    const normalizeSnapshot = async snapshot => {
      if (!snapshot) return snapshot;
      const current = await translate(snapshot.current);
      const pathIds = (await Promise.all((snapshot.pathIds || []).map(translate))).filter(id => id !== navigationRoot);
      return { ...snapshot, current, offset: current === snapshot.current ? snapshot.offset || 0 : 0,
        selectedId: snapshot.selectedId ? await translate(snapshot.selectedId) : null, pathIds };
    };
    return { ...await normalizeSnapshot(state), expanded: [...new Set(await Promise.all((state.expanded || []).map(translate)))].filter(id => id !== navigationRoot),
      ...(state.searchHistory ? { searchHistory: { origin: await normalizeSnapshot(state.searchHistory.origin), results: await normalizeSnapshot(state.searchHistory.results) } } : {}) };
  }
  function geometryIdentity(entity) {
    if (!entity?.id || entity.userCreated) return null;
    const builtin = originalEntity(canonicalIds.get(entity.id) || entity.id);
    if (builtin?.livingAreaRole && builtin.adminNodeId && !builtin.personalEdited) return builtin;
    return entity.personalEdited || placeEditRecord(entity, personalState) ? null : entity;
  }
  const geometryParts = () => index?.canonicalPlaces?.livingAreaGeometryIndex?.parts || [];
  async function livingAreaBoundary(entity, options) {
    if (!entity?.id) return null;
    await loadIndex();
    const current = getEntity(entity.id) || entity;
    const inline = isLivingArea(current) && current.boundaryGeometry ? current : entity;
    if (isLivingArea(inline) && inline.boundaryGeometry) {
      const { id, adminNodeId, livingAreaRole, boundaryGeometry, regionCode } = inline;
      const boundary = await run('livingAreaBoundary',{id,adminNodeId,livingAreaRole,boundaryGeometry},options);
      if (boundary) return {...boundary,regionCode};
    }
    if (current.userCreated || !geometryParts().length) return null;
    let source = geometryIdentity(entity);
    if (!source?.adminNodeId || !source.livingAreaRole) source = await run('canonicalResolveLight', entity.id);
    // LJ-AREA-SHARED-OUTLINE-20261122: a reference-point area is drawn with the outline of the area it refers to.
    if (source?.mapAreaMode === 'referencePoint' && source.mapReferenceOf) source = await run('canonicalResolveLight', source.mapReferenceOf);
    if (!source || !livingAreaGeometryParts(source, geometryParts()).length) return null;
    const { id, adminNodeId, livingAreaRole, regionCode } = source;
    const boundary = await run('livingAreaBoundary', { id, adminNodeId, livingAreaRole }, options);
    return boundary ? { ...boundary, regionCode } : null;
  }
  function hasLivingAreaBoundaryPart(entity) {
    if (isLivingArea(entity) && entity.boundaryGeometry) return true;
    if (!entity?.livingAreaRole || entity.userCreated) return false;
    const source = geometryIdentity(entity);
    // A restored edited selection can precede its original identity in the cache. Resolve it only on explicit location.
    return source?.adminNodeId ? livingAreaGeometryParts(source, geometryParts()).length > 0 : geometryParts().length > 0;
  }
  function getEntity(id) {
    id = activeWorkAliases[id] || id;
    if (id === navigationRoot) return {id, name:'地区', type:'地理大区', kind:'navigation-region', isNavigation:true, browseOnly:true, parents:[]};
    if (isRetiredLivingArea(id) || isHiddenAggregateDisplayPoint(id)) return null;
    id = displayRepresentativeId(id);
    if (withdrawnPlaces.has(id)) return withdrawnFallback(id);
    if (authorRows.has(id)) return authorRows.get(id).row;
    if (authorPlaces.has(id) && !admin?.nodes.has(id)) return projectPersonal(authorPlaces.get(id));
    const canonical = entities.get(canonicalIds.get(id)); if (canonical) return canonical;
    if (index?.canonicalPlaces && baselineIds.has(id) && !resolvedOldIds.has(id)) return null;
    return entities.get(id) || navigation.get(id) || (id === unassignedId ? unassigned : null) || (resolvedOldIds.has(id) ? personalPlaces.get(id) : null) || null;
  }
  async function related(entity, { limit = 8, radiusMeters = 800 } = {}) {
    await loadIndex(); if (!entity?.id || isRetiredLivingArea(entity) || entity.browseOnly || entity.type === '行政区') return [];
    const source = await resolveEntity(entity.id, { regionCode: entity.regionCode || activeCode }) || entity;
    if (index.runtimeSource?.kind === 'overture') {
      const peers = new Map(), parents = (source.related || []).filter(edge => edge.kind === 'within');
      const containers = await Promise.all(parents.map(ref => resolveEntity(ref.id)));
      const edited = Object.keys({ ...personalState.placeEdits.overrides, ...personalState.placeEdits.created });
      const requested = new Set(parents.length ? edited : []);
      for (const parent of containers) for (const edge of parent?.related || []) {
        if (edge.kind === 'contains' && edge.id !== source.id) requested.add(edge.id);
      }
      const targets = await resolvePeerDetails(requested, containers.filter(Boolean).map(row => ({ regionCode:row.regionCode, adminNodeId:row.adminNodeId })));
      for (const [index, ref] of parents.entries()) {
        const parent = containers[index];
        for (const edge of parent?.related || []) if (edge.kind === 'contains' && edge.id !== source.id) {
          const target = targets.get(edge.id);
          if (target && (!Object.hasOwn(placeEditRecord(target, personalState)?.fields || {}, 'parentId') || target.related?.some(edge => edge.kind === 'within' && edge.id === ref.id))) peers.set(target.id, { ...target, relationKind: 'same_parent' });
        }
        for (const id of edited) {
          const target = targets.get(id);
          if (target && target.id !== source.id && target.related?.some(edge => edge.kind === 'within' && edge.id === ref.id)) peers.set(target.id, { ...target, relationKind: 'same_parent' });
        }
      }
      if (!parents.length && source.adminNodeId) {
        for (const target of await browseChildren(source.adminNodeId, { limit: Number.MAX_SAFE_INTEGER }))
          if (target.id !== source.id && target.kind === source.kind) peers.set(target.id, { ...target, relationKind: 'same_parent' });
      }
      return [...peers.values()];
    }
    const sourceIds = new Set([source.id, source.legacyPlaceId, ...(source.allSourceIds || source.sourceIds || [])].filter(Boolean));
    // LJ-REVIEWED-RELATED-20261031: an empty reviewed selection stays empty; only ordinary places discover nearby candidates.
    const selected = regionSelections.get(displayRepresentativeId(source.id)), reviewed = selected !== undefined;
    const edges = reviewed ? selected : [...(source.related || [])];
    if (!reviewed) for (const relation of baseData.walkingInterests || []) if (sourceIds.has(relation.anchorPlaceId)) edges.push({ id: relation.targetPlaceId, kind: 'walking_interest', evidence: relation.relationId });
    if (!reviewed && !index.canonicalPlaces) {
      await ensureFacilities(source.regionCode);
      const group = facilities.ownedBy(source.id) || facilities.get(facilities.parentOf(source.id));
      if (group) for (const ref of [group.entityRef, ...group.memberRefs].filter(Boolean)) edges.push({ id: ref.id, kind: group.kind === 'station' ? 'station_area' : 'facility_member', evidence: group.evidence, regionCode: ref.regionCode || group.regionCode, path: ref.path });
    }
    const result = new Map();
    const add = (target, relationKind, evidence, priority, sourceSelectionOrder) => {
      if (!target || target.browseOnly || target.type === '行政区' || sourceIds.has(target.id) || (target.allSourceIds || []).some(id => sourceIds.has(id))) return;
      if (index.canonicalPlaces && !target.canonicalPlace) return;
      if (result.has(target.id) && result.get(target.id).priority <= priority) return;
      result.set(target.id, { ...target, relationKind, relationEvidence: evidence, distanceMeters: placeDistanceMeters(source, target), priority, ...(Number.isFinite(sourceSelectionOrder) ? { sourceSelectionOrder } : {}) });
    };
    for (const edge of edges) add(await resolveEntity(edge.id, { regionCode: edge.regionCode || source.regionCode || activeCode, ...(edge.path ? { path: edge.path } : {}) }), edge.kind || 'related', edge.evidence, 0, edge.kind === 'source-selected' ? edge.order : undefined);
    const max = Math.max(0, Math.min(100, Number(limit) || 0));
    if (!reviewed) for (const target of await run('nearby', source, { radiusMeters, limit: 64 })) add(remember(target), 'nearby', null, 1);
    return chooseRelatedPlaces([...result.values()], max).map(({ priority, ...target }) => target);
  }
  // LJ-RELATED-CONTAINERS-20261102: UI relations show actual containers, then favorites; macro relations retain their original order.
  async function relatedDisplay(entity) {
    await loadIndex();
    const overture = index.runtimeSource?.kind === 'overture' || Boolean(entity?.livingAreaRole);
    const rows = await related(entity, overture ? {} : { limit: 7 });
    const peers = overture ? rows : chooseRelatedIntroductions(rows);
    if (!peers.length) return peers;
    const graph=await getDirectory(), ranker=createPlaceRank(await rankingContext());
    return ranker.sort(await Promise.all(peers.map(async row=>({...row,hasChildren:Boolean((await graph.node(row.id))?.hasChildren)}))));
  }
  // LJ-RELATED-PAGES-20261119
  async function relatedPage(entity, options = {}) {
    await loadIndex();
    const jurisdiction = admin.nodes.get(entity?.id);
    if (jurisdiction) {
      // LJ-ADMIN-PEERS: use the official parent, including Japan itself above the prefectures.
      const ranker=createPlaceRank({...await rankingContext(),favorites:options.favoriteIds ?? favoriteIds});
      const peers=ranker.sort((administrativeChildren.get(jurisdiction.parentId) || [])
        .filter(id=>id!==jurisdiction.id && admin.nodes.get(id).kind!=='unassigned_area').map(id=>entities.get(id))).map(row=>row.id);
      const offset = Math.max(0, Math.floor(Number(options.offset) || 0));
      const limit = Math.max(1, Math.floor(Number(options.limit) || 24));
      const items = await Promise.all(peers.slice(offset, offset + limit).map(browseNode));
      return { items, total: peers.length, offset, hasMore: offset + limit < peers.length };
    }
    if (index.runtimeSource?.kind === 'overture' && entity?.id && !entity.browseOnly) {
      return browsePage(null, { ...options, favoriteIds, siblingsOf: entity.id });
    }
    const peers = await relatedDisplay(entity);
    const rows = options.regionFilter ? peers.filter(row => matchesRegionFilter(row, options.regionFilter)) : peers;
    const offset = options.offset || 0, limit = options.limit || 24;
    return { items: rows.slice(offset, offset + limit), total: rows.length, offset, hasMore: offset + limit < rows.length };
  }
  let lastCategoryQuery, lastSuggestions, categoryChoices;
  let categoryRenameKey='[]', pendingCategoryNames;
  function refreshCategoryChoices() {
    categoryChoices = placeCategoryChoices(index, personalState.spatialCategories);
    categoryNames.clear();
    for (const c of index?.canonicalPlaces?.categories || []) categoryNames.set(spatialCategoryId(c.id),c.name);
    // LJ-CATEGORY-MOVE · 顺着现行目录同步移动的整支，纯自建分类不读原厂地点表。
    const affected = new Set();
    for (const {id,name,pathIds} of categoryChoices) {
      categoryNames.set(id,name);
      const original=canonicalPlaceTypeNode(id);
      if (!original) continue;
      if (original.name!==name || pathIds) affected.add(id);
      for (const parent of pathIds || []) if (!canonicalPlaceTypeNode(parent)) affected.add(parent);
    }
    const changes=categoryChoices.filter(row=>affected.has(row.id)).map(({id,name,pathIds})=>[id,name,pathIds]);
    const nextKey=JSON.stringify(changes);
    if (nextKey!==categoryRenameKey) {
      categoryRenameKey=nextKey;
      pendingCategoryNames=changes;
    }
    searchOwnFields = new WeakMap();
    lastCategoryQuery = undefined;
  }
  // LJ-R26-PRIORITY-PREPARATION: the region's public anchors and personal geometry change independently of the camera.
  let viewportSelection;
  const defaultMapStars = new Set(baseData.defaultSettings?.builtinFavoritePlaceIds || []);
  const displayAnchor = (row,entity) => ({...row,...entity,mapRole:row.mapRole,anchorRole:row.anchorRole,mapPriority:row.mapPriority,railTier:row.railTier,railLineCount:row.railLineCount,railLines:row.railLines,lineIds:row.lineIds,interchange:row.interchange,childCount:row.childCount});
  function prepareViewportSelection(code,options) {
    const key=JSON.stringify([code,supplementVersion,favoriteRevision,options.priorityIds || [],options.favoriteIds || [],options.bodyIds || [],options.proseIds ?? null]);
    if (viewportSelection?.key===key) return viewportSelection.ready;
    const selection={key};
    viewportSelection=selection;
    selection.ready=(async()=>{
      const priorityIds=[...new Set((options.priorityIds || []).filter(id=>typeof id==='string' && id))];
      const priorities=new Set(priorityIds);
      const favoriteIds=[...new Set((options.favoriteIds || []).filter(id=>priorities.has(id)))];
      const bodyIds=[...new Set((options.bodyIds || []).filter(id=>priorities.has(id)))];
      const proseIds=new Set(options.proseIds ?? bodyIds);
      const personal=privateIds();
      const resolved=await Promise.all(priorityIds.map(id=>resolveEntity(id,{regionCode:code})));
      const privateRows=await Promise.all(personal.map(id=>resolveEntity(id)));
      const membership=await favoriteMemberContainers(favoriteIds,bodyIds);
      const {containers,contentContainers,stationSections,contentStationSections}=membership;
      const notableMembers=bodyIds.every(id=>proseIds.has(id)) ? membership.notableMembers :
        notableTenantCounts([...favoriteIds,...proseIds],membership.memberParents,containers,contentContainers);
      const staticIds=[...new Set([...personal,...priorityIds,...containers.keys(),...stationSections.keys(),...contentContainers.keys(),...contentStationSections.keys()])];
      const movedIds=new Set(Object.entries(personalState.placeEdits.overrides).filter(([,patch])=>Object.hasOwn(patch,'coordinates')).map(([id])=>id));
      return {priorityIds,priorities,resolved,personal,privateRows,membership,notableMembers,staticIds,movedIds,proseIds,savedPlaces:new Set(favoriteIds)};
    })().catch(error=>{if (viewportSelection===selection) viewportSelection=null;throw error;});
    return selection.ready;
  }
  function viewportGeometry(selection,bases) {
    if (selection.geometry) return selection.geometry;
    const {priorityIds,priorities,resolved,personal,privateRows,membership,notableMembers}=selection;
    const {containers,contentContainers,stationSections,contentStationSections}=membership;
    const hasStationRing=id=>bases?.[id]?.mapRole==='station' ||
      isEditableRailStationType(personalState.placeEdits.created[id]?.typeId) && !personalState.placeEdits.created[id].mapStationId;
    const asRings=group=>new Set([...group].filter(([id,kind])=>kind==='facility'||hasStationRing(id)).map(([id])=>id));
    const favoriteContainerIds=asRings(containers),contentContainerIds=asRings(contentContainers);
    const ringSections=new Map();
    for (const id of new Set([...stationSections.keys(),...contentStationSections.keys()])) {
      if (!hasStationRing(id)) continue;
      const saved=stationSections.get(id),written=contentStationSections.get(id);
      if (saved) favoriteContainerIds.add(id);
      if (written) contentContainerIds.add(id);
      const sections=new Map([...(saved || []),...(written || [])]);
      ringSections.set(id,[...sections.values()].map(place=>({place,hasFavoriteMembers:containers.has(place.id),hasContentMembers:contentContainers.has(place.id)})));
    }
    const flagsFor=id=>({capitalNotableMemberCount:notableMembers.get(id) || 0,
      ...(favoriteContainerIds.has(id) ? {capitalFavoriteContainer:true} : {}),...(contentContainerIds.has(id) ? {capitalContentContainer:true} : {})});
    const containerIds=[...new Set([...favoriteContainerIds,...contentContainerIds])].filter(id=>!priorities.has(id));
    function locate(id,current,own=false) {
      const basis=bases?.[id] || (!own && bases?.[current?.id]);
      if (!current && !own) current=basis;
      if (!current || !own && withdrawnPlaces.has(current.id)) return null;
      const entity=basis ? displayAnchor(basis,current) : current;
      const point=projectCoordinates(own || entity.personalEdited ? entity.coordinates : entity.displayAnchorCoordinates || entity.coordinates,index.projection);
      return {id,entity,point,anchor:Boolean(basis || entity.mapPriority)};
    }
    selection.geometry=(async()=>{
      const direct=priorityIds.map((id,i)=>locate(id,resolved[i])).filter(Boolean);
      const privateLocations=personal.map((id,i)=>locate(id,privateRows[i],true)).filter(Boolean);
      const parents=(await Promise.all(containerIds.map(async id=>{
        const entry=locate(id,await resolveRequestPlace(id));
        return entry ? {...entry,entity:{...entry.entity,...flagsFor(id)}} : null;
      }))).filter(Boolean);
      return {direct,privateLocations,parents,flagsFor,favoriteContainerIds,contentContainerIds,ringSections};
    })().catch(error=>{selection.geometry=null;throw error;});
    return selection.geometry;
  }
  function searchCategories(query) {
    if (lastCategoryQuery !== query || !lastSuggestions) {
      lastCategoryQuery = query;
      lastSuggestions = suggestPlaceCategories(index,query,3,categoryChoices);
    }
    return lastSuggestions;
  }
  const searchCategoryName=id=>categoryNames.get(id);
  const api = { loadIndex, loadRegion, search, searchCategories, searchCategoryName, startTextSearch, textSearchPage: async (queryId, options) => presentSearchPage(await run('textSearchPage', queryId, options)), textSearchStats: () => run('textSearchStats'),
    administrativeNodes:adminChildrenAll,
    startMapSearch, mapSearchPage: async (queryId, options) => presentMapSearchPage(await run('mapSearchPage', queryId, options)), mapSearchStats: () => run('mapSearchStats'),
    cancelSearch: scope => { searchListeners.delete(scope); return run('cancelSearch', scope, nextSearchVersion(scope)); }, children, browsePage, browseChildren, browseNode, browseParent, browseLocation, browseEntryId, normalizeBrowseState, adminChildren, get navigationRoot() { return navigationRoot; }, navigationChildren, navigationPath, ancestorPaths, district,
    availability: code => { const spec=[...(index?.views || []),...(index?.regions || [])].find(row=>row.code===String(code)); return {available:spec?.available !== false,packageId:spec?.packageId || index?.regionPackageIds?.[String(code)]}; },
    get unassignedId() { return unassignedId; }, unassignedFor,
    get: getEntity, isPlaceHidden:id=>searchHiddenIds.has(id), related, relatedDisplay, relatedPage, relatedDisplayRevision:rankingRevision, rankingRevision, setPlaceRankSource(source){rankSource=source;rankSourceVersion=null;}, setPersonalPlaces, personalIds,
    setAuthorPlaces(rows, withdrawnIds = [], aliases = {}, { previewOnly = false } = {}) {
      activeWorkAliases = aliases;
      const previousWithdrawals = new Set(withdrawnPlaces);
      for (const id of authorPlaces.keys()) {
        if (admin?.nodes.has(id)) rememberAdministration(admin.nodes.get(id));
        else { entities.delete(id); builtinEntities.delete(id); rawBuiltinEntities.delete(id); }
      }
      authorPlaces.clear(); authorTopology.clear(); withdrawnPlaces.clear(); requestDetails.clear(); requestPeers.clear(); clearPeerAreas();
      for (const id of withdrawnIds) {
        if (admin?.nodes.has(id)) continue;
        withdrawnPlaces.add(id); entities.delete(id); builtinEntities.delete(id); rawBuiltinEntities.delete(id);
      }
      for (const record of rows) {
        const { body, bodyId, bodySha256, defaultEnabled, ...row } = record;
        if (withdrawnPlaces.has(row.id) && !admin?.nodes.has(row.id)) continue;
        const entity = { ...row, canonicalPlace: true, type: row.type || '地点', kind: row.kind || 'content_object',
          ...(Array.isArray(row.fullNames) ? {declaredFullNames:row.fullNames} : {}),
          packageIds: [...new Set([...(row.packageIds || []), ...(byPlace.get(row.id) || [])])] };
        authorPlaces.set(row.id, entity);
        if (!admin?.nodes.has(row.id)) { rawBuiltinEntities.delete(row.id); builtinEntities.set(row.id, entity); }
      }
      syncLivingAreaParents();
      for (const [id,row] of entities) {
        if (!row.livingAreaSourceAdminId) continue;
        const raw = builtinEntities.get(id) || rawBuiltinEntities.get(id) || personalState.placeEdits.created[id];
        if (raw) entities.set(id,projectPersonal({...row,...raw,id}));
      }
      indexAuthorPlaces();
      for (const [id, entry] of authorRows) entities.set(id, entry.row);
      previewOverlayActive = Boolean(previewOnly);
      if (!previewOverlayActive) {
        committedWorkAliases = { ...activeWorkAliases };
        committedWithdrawnPlaces = new Set(withdrawnPlaces);
        committedAuthorPlaces = new Map(authorPlaces);
        committedAuthorRows = new Map(authorRows);
        committedAuthorByName = new Map([...authorByName].map(([k, v]) => [k, [...v]]));
      }
      // LJ-WITHDRAWAL-DIRECTORY-20261119: changed source exclusions rebuild loaded edges; stale refreshes own only their old graph.
      if (previousWithdrawals.size !== withdrawnPlaces.size || [...previousWithdrawals].some(id => !withdrawnPlaces.has(id))) {
        directory = null; directoryRefresh = null;
      }
      supplementVersion++; directoryVersion = -1;
    },
    peekPublic: path => remote || local ? dispatch('peekPublic',path) : undefined,
    async reserveStatus(id, options) {
      if (options?.anchorFormalOnly) {
        const lane = anchorSourceLane(await (await getDirectory()).node(id));
        if (lane===0) return 'formal';
        if (lane===1) return 'installed';
      }
      return run('reserveStatus',id);
    },
    async resolvePlaceAliases(ids,carried=[]) {
      if (!ids.length) return {};
      const stored = Object.fromEntries(ids.filter(id=>activeWorkAliases[id]).map(id=>[id,activeWorkAliases[id]]));
      return {...stored,...await run('resolvePlaceAliases',ids,[...new Set([...carried,...Object.keys(stored)])])};
    },
    async venueCandidates(names,{ignorePreview=false}={}) {
      const [registered,reserve]=await Promise.all([
        api.activationCandidates(names,{ignorePreview}),run('reserveVenueCandidates',names)
      ]);
      const excluded=excludedReserveIds(ignorePreview);
      for (const row of registered) excluded.add(row.id);
      return registered.concat(reserve.filter(row=>!excluded.has(row.id)));
    },
    async reserveAreaCandidates(name,id,{ ignorePreview = false } = {}) {
      return run('reserveAreaCandidates',name,id,excludedReserveIds(ignorePreview));
    },
    async resolveReserveInScope(name,scope,{ ignorePreview = false } = {}) {
      return run('resolveReserveInScope',name,{...scope,excludedIds:excludedReserveIds(ignorePreview)});
    },
    async resolveTerrain(id) {
      if (isWorkPlaceId(id)) return null;
      await loadIndex();
      if (admin.nodes.has(id)) return admin.nodes.get(id);
      return index.canonicalPlaces ? runRemembered('canonicalResolve',id) : rawBuiltinEntities.get(id) || null;
    },
    async resolveBuiltin(id, { ignorePreview = false } = {}) {
      const useCommitted = ignorePreview && previewOverlayActive;
      const aliases = useCommitted ? committedWorkAliases : activeWorkAliases;
      const withdrawn = useCommitted ? committedWithdrawnPlaces : withdrawnPlaces;
      const placesMap = useCommitted ? committedAuthorPlaces : authorPlaces;
      id = aliases[id] || id;
      await loadIndex();
      if (withdrawn.has(id)) return null;
      if (admin.nodes.has(id)) return useCommitted
        ? administrationEntity(admin.nodes.get(id), placesMap.get(id))
        : builtinEntities.get(id) || null;
      if (placesMap.has(id)) {
        if (useCommitted) {
          const overlay = placesMap.get(id);
          return (!index.canonicalPlaces || isWorkPlaceId(id)) ? overlay : mergePlaceTopology(await runRemembered('canonicalResolve', id), overlay);
        }
        return completeAuthorPlace(id);
      }
      if (index.canonicalPlaces && Object.hasOwn(personalState.placeEdits.created, id)) {
        // A personal creation can shadow an older official number before its raw row enters memory.
        return (useCommitted ? rawBuiltinEntities.get(id) : originalEntity(id)) || await runRemembered('canonicalResolve', id);
      }
      if (useCommitted) {
        return rawBuiltinEntities.get(id) || (index.canonicalPlaces ? await runRemembered('canonicalResolve', id) : null);
      }
      const resolved = await resolveEntity(id);
      return originalEntity(resolved?.id) || null;
    },
    resolve: resolveEntity, resolveLight, resolveRequestPlace: (id, readRaw, opts) => resolveRequestPlace(id, readRaw, opts), requestPeerRows, requestMemberIds: (id, owner, opts) => requestMemberIds(id, owner, opts), requestFacilityGroup, requestFacilityGroups, mapDirectChildren, requestPeerAreaRows, mapStationChoices, searchMapStations,
    placeEditRevision:()=>editSignature,
    requestCacheStats: () => ({ details: requestDetails.stats(), peers: requestPeers.stats() }),
    resolveLights: async ids => (await Promise.all(ids.map(resolveLight))).filter(Boolean),
    async activationCandidates(texts,{ignorePreview=false,addresses=[]}={}) {
      const recalled=await collect(texts,false);
      if (!addresses.length) return recalled;
      const more=await collect(addresses,true);
      const valid=new Set(addresses.flatMap(value=>[...joinedAddressTerms(value,more).keys()]));
      const seen=new Set(recalled.map(row=>row.id));
      return recalled.concat(more.filter(row=>valid.has(row.id) && !seen.has(row.id)));

      async function collect(texts,joined) {
        const useCommitted = ignorePreview && previewOverlayActive;
        const byNameMap = useCommitted ? committedAuthorByName : authorByName;
        const rowsMap = useCommitted ? committedAuthorRows : authorRows;
        const withdrawn = useCommitted ? committedWithdrawnPlaces : withdrawnPlaces;
        const resolveCandidateEntity = id => useCommitted ? resolveRequestPlace(id, readCanonical, { ignorePreview: true }) : resolveEntity(id);
        const candidates = await run('activationCandidates', texts, joined), found = new Map();
        const scanner = placeRecallScanner(texts, joined);
        const text = scanner.normalizedInputs;
        const matches = row => {
          const rawTerms = usesSurfaceNames(row)
            ? [...completePlaceNames(row), ...(row.chainBrand ? [row.chainBrand, ...(row.chainBrandAliases || []), surfaceNameOf(row).replace(/\s+/gu, '')] : [])]
            : legacyPlaceActivationNames(row);
          return rawTerms.some(term => term && scanner.hasMatch(term));
        };
        const authored = new Set();
        for (const value of text) {
          for (const form of [value, foldSmartKey(value, { stripHanKanaConnector: true, compactSpaces: true })]) {
            const chars = Array.from(form);
            for (let at = 0; at < chars.length; at++) {
              for (const key of [chars[at], chars[at] + (chars[at + 1] || '')]) {
                for (const entry of byNameMap.get(key) || []) authored.add(entry);
              }
            }
          }
        }
        const matchedAuthors = [...authored].filter(({ row }) => matches(row));
        for (const row of await Promise.all(matchedAuthors.map(({ row }) => resolveCandidateEntity(row.id)))) {
          if (row) found.set(row.id, row);
        }
        // 补齐作者覆盖对象的实际空间关系后，按当前登记的整词再核对。
        const canonicalAuthored = candidates.filter(c => rowsMap.has(c.id) && !withdrawn.has(c.id) && !found.has(c.id));
        if (canonicalAuthored.length) {
          for (const row of await Promise.all(canonicalAuthored.map(c => resolveCandidateEntity(c.id)))) {
            if (row && matches(row)) found.set(row.id, row);
          }
        }
        // LJ-PILOT-SAVED-NAMES · 旧词表混有表面名和别名，改过的点只按下方实际保存的资料认一次。
        const registered = new Set(privateIds());
        const overrides = personalState.placeEdits.overrides;
        const eligible = candidates.filter(candidate => {
          if (rowsMap.has(candidate.id) || withdrawn.has(candidate.id)) return false;
          if (!usesSurfaceNames(candidate) || !Object.hasOwn(overrides,candidate.id)) return true;
          registered.add(candidate.id);
          return false;
        });
        const activationRows = index?.canonicalPlaces?.activationIndex?.registeredTermsOnly ? eligible : await Promise.all(eligible.map(async candidate => {
          if (!usesSurfaceNames(candidate) || matches(candidate)) return candidate;
          // Old shards could list a registered term without its matching details.
          const row = await resolveCandidateEntity(candidate.id);
          const builtin = useCommitted ? rawBuiltinEntities.get(row?.id) : originalEntity(row?.id);
          return builtin ? { ...candidate, activationAliases:builtin.activationAliases, activationName:builtin.activationName,
            ...(builtin.fullNames ? {fullNames:builtin.fullNames} : {}) } : candidate;
        }));
        for (const candidate of activationRows) {
          const projected = projectPersonal(candidate);
          if (!Array.isArray(projected.personalFullTriggers) || matches(projected)) found.set(projected.id,projected);
        }
        if (index.canonicalPlaces?.schemaVersion===2) for (const id of favoriteIds) if (!defaultMapStars.has(id)) registered.add(id);
        for (const id of registered) {
          if (admin.nodes.has(id) || searchHiddenIds.has(id) || found.has(id)) continue;
          const row = await (Object.hasOwn(overrides,id) ? resolveCandidateEntity(id) : resolveEntity(id));
          if (row && matches(row)) found.set(row.id, row);
        }
        const {rows,isolated} = await placePlacements();
        for (const node of isolated.values()) {
          if (useCommitted && !committedAuthorPlaces.has(node.id) && !personalPlaces.has(node.id) && !Object.hasOwn(personalState.placeEdits.created, node.id)) continue;
          if (searchHiddenIds.has(node.id)) { found.delete(node.id); continue; }
          if (![surfaceNameOf(node),...registeredAliasesOf(node)].some(term=>term && scanner.hasMatch(term))) continue;
          const saved = found.get(node.id) || node;
          // Older private records can have registered aliases without a name-surface version.
          found.set(node.id,{...saved,nameSurfaceVersion:1,unassigned:node.unassigned});
        }
        return [...found.values()].filter(row => !searchHiddenIds.has(row.id)).map(row => {
          if (!rows.has(row.id)) return row;
          const path = independentAncestors(row.id,rows);
          return path ? {...row,independentAncestors:path} : row;
        });
      }
    }, landOverview: () => run('landOverview'), adminBoundary: id => run('adminBoundary', id),
    livingAreaBoundary, hasLivingAreaBoundaryPart, livingAreaDirectory,
    initialRegionCode: () => index?.defaultView || 'metro',
    regions: () => [...(index?.views || []), ...(index?.regions || [])].map(region => { const group = groupByRegion.get(region.code); return group ? { ...region, groupId: group.id, groupCode: group.code, groupName: group.name } : region; }),
    schematicEntity: (id, fallback) => presentCatalogEntity(getEntity(id) || (!withdrawnPlaces.has(id) && fallback) || null, baseData) || null,
    async viewport(code, bounds, options = {}) {
      const requestVersion = options.requestScope ? nextViewportVersion(options.requestScope) : undefined;
      await loadIndex();
      const authored = visibleAuthorPoints(code, bounds, options.pointVisibility);
      const selection=await prepareViewportSelection(code,options);
      const {movedIds,proseIds,savedPlaces}=selection;
      const editedIds=[...new Set([...authored.keys(),...selection.staticIds])];
      const result = await run('viewport', code, bounds, { ...options, requestVersion, ...(editedIds.length ? {editedIds} : {}) });
      if (options.requestScope && viewportVersions.get(options.requestScope)!==requestVersion) return {entities:[],anchors:[],roads:[],overlays:null};
      const {direct,privateLocations,parents,flagsFor,favoriteContainerIds,contentContainerIds,ringSections}=await viewportGeometry(selection,result.editedPriorities);
      const points = [];
      let sliceEnd=performance.now()+8;
      for (let i=0; i<result.entities.length; i++) {
        if (i && i%128===0 && performance.now()>=sliceEnd) {
          if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
          else await new Promise(done=>setTimeout(done,0));
          if (options.requestScope && viewportVersions.get(options.requestScope)!==requestVersion) return {entities:[],anchors:[],roads:[],overlays:null};
          sliceEnd=performance.now()+8;
        }
        const row=result.entities[i];
        if (movedIds.has(row.id) || withdrawnPlaces.has(row.id)) continue;
        let entity;
        if (authorRows.has(row.id)) entity=authored.has(row.id) ? displayAnchor(row,authored.get(row.id)) : null;
        else entity=(row.railTier || row.mapPriority) && row.canonicalIndexOnly
          ? displayAnchor(row,getEntity(row.id) || projectPersonal(row)) : remember(row);
        if (entity && isMapPointVisible(entity,options.pointVisibility)) points.push(entity);
      }
      for (const [id, row] of authored) {
        const basis = result.editedPriorities?.[id];
        points.push(basis ? displayAnchor(basis, row) : row);
      }
      const movedAnchors = [];
      for (const {id,entity,point} of privateLocations) {
        if (point && (!bounds || point[0] >= bounds[0] && point[0] <= bounds[2] && point[1] >= bounds[1] && point[1] <= bounds[3]) && isMapPointVisible(entity, options.pointVisibility)) {
          const positioned = { ...entity, coordinates:{...entity.coordinates,x:point[0],y:point[1]} };
          points.push(positioned);
          if (movedIds.has(id) && result.editedPriorities?.[id]) movedAnchors.push(positioned);
        }
      }
      // Saved/written places are directed lookups, never a full-map geographic scan or body injection.
      const anchors = [...(result.anchors || []).filter(row=>!movedIds.has(row.id) && !withdrawnPlaces.has(row.id)),...movedAnchors], contextAreas = [...(result.contextAreas || []).filter(row=>!movedIds.has(row.id) && !withdrawnPlaces.has(row.id))];
      const cx = bounds ? (bounds[0] + bounds[2]) / 2 : null, cy = bounds ? (bounds[1] + bounds[3]) / 2 : null;
      for (const {entity,point,anchor} of direct) {
        if (!isMapPointVisible(entity, options.pointVisibility)) continue;
        const kind = entity.anchorRole || entity.mapPriority, area = ['largeArea', 'smallArea'].includes(kind), areaBounds = entity.livingAreaBounds;
        const intersects = area && areaBounds && bounds
          ? !(areaBounds[2] < bounds[0] || areaBounds[0] > bounds[2] || areaBounds[3] < bounds[1] || areaBounds[1] > bounds[3])
          : point && (!bounds || point[0] >= bounds[0] && point[0] <= bounds[2] && point[1] >= bounds[1] && point[1] <= bounds[3]);
        if (!intersects) continue;
        points.push(entity);
        if (anchor) anchors.push(entity);
        if (area && areaBounds && cx >= areaBounds[0] && cx <= areaBounds[2] && cy >= areaBounds[1] && cy <= areaBounds[3]) contextAreas.push(entity);
      }
      for (const {entity,point,anchor} of parents) {
        if (!point || bounds && (point[0] < bounds[0] || point[0] > bounds[2] || point[1] < bounds[1] || point[1] > bounds[3]) || !isMapPointVisible(entity,options.pointVisibility)) continue;
        points.push(entity);
        if (anchor) anchors.push(entity);
      }
      const mapRows = result.sourceLayers && new Map([...result.entities,...(result.anchors || [])].map(row => [row.id,row]));
      function mapPresentation(row) {
        if (!mapRows || authorRows.has(row.id) || personalState.placeEdits.overrides[row.id]) return row;
        const basis = mapRows.get(row.id) || result.editedPriorities?.[row.id];
        if (!basis) return row;
        // Reading a drawer can enrich the detail cache with alternate names and slightly different coordinates.
        // The viewport keeps one stable name and location for its labels and collision boxes.
        return {...row,name:basis.name || row.name,coordinates:basis.coordinates || row.coordinates,
          displayAnchorCoordinates:basis.displayAnchorCoordinates || basis.coordinates || row.displayAnchorCoordinates};
      }
      const currentPoints = new Map(points.map(row => [row.id, mapPresentation(row)]));
      const mergeCurrent = rows => [...new Map(rows.map(row => {
        const current = currentPoints.get(row.id), entity = current ? displayAnchor(row, current) : row;
        return [entity.id, entity];
      })).values()];
      function markContainer(row) {
        const marks = {};
        if (favoriteContainerIds.has(row.id) || contentContainerIds.has(row.id)) Object.assign(marks,flagsFor(row.id));
        if (ringSections.has(row.id)) marks.favoriteStationSections=ringSections.get(row.id);
        if (result.sourceLayers) {
          if (proseIds.has(row.id)) marks.capitalWritten = true;
          if (savedPlaces.has(row.id)) {
            marks.capitalFavorite = true;
            if (!defaultMapStars.has(row.id)) marks.capitalPersonalFavorite = true;
          }
        }
        return Object.keys(marks).length ? {...row,...marks} : row;
      }
      const sourceLayers = result.sourceLayers && {...result.sourceLayers};
      if (sourceLayers) for (const id of editedIds) sourceLayers[id] = Math.min(sourceLayers[id] || 2,2);
      const tenantBuildings={...result.tenantBuildings};
      if (sourceLayers) for (const [id,parentId] of editedParents) {
        if (!currentPoints.has(id)) continue;
        delete tenantBuildings[id];
        if (!parentId) continue;
        const owner=currentPoints.get(parentId) || await resolveRequestPlace(parentId);
        const kind=tenantBuildings[parentId]==='venue' ? 'venue' : capitalBuildingKind(owner);
        if (kind) tenantBuildings[id]=kind;
      }
      const mapMemberCounts = sourceLayers ? await currentMapCounts(code,result.mapMemberCounts || {},currentPoints) : result.mapMemberCounts;
      return { ...result, mapMemberCounts, ...(sourceLayers ? {sourceLayers,tenantBuildings} : {}),
        favoriteContainerIds:[...favoriteContainerIds],contentContainerIds:[...contentContainerIds],
        entities: [...currentPoints.values()].map(markContainer),
        anchors: mergeCurrent(anchors).map(markContainer),
        contextAreas: mergeCurrent(contextAreas) };
    },
    async streetAlternates(id,requests,frame) {
      const result=await run('streetAlternates',id,requests,frame);
      return {...result,rows:result.rows.flatMap(row=>{
        if (withdrawnPlaces.has(row.id)) return [];
        const current=remember(row);
        return current ? [{...current,name:row.name||current.name,coordinates:row.coordinates,
          displayAnchorCoordinates:row.displayAnchorCoordinates||row.coordinates}] : [];
      })};
    },
    cancelViewport: scope => run('cancelViewport', scope, nextViewportVersion(scope)),
    projection: () => index?.projection || {},
    stats: () => ({ mode: remote ? 'worker' : 'inline', entities: entities.size, rawBuiltinEntries: rawBuiltinEntities.size, regions: activeView ? [activeView.code] : [] }),
    workerStats: () => run('stats'),
    destroy(next) { ++regionTicket; activeView=null; viewportSelection=null; readMemory?.close(); remote?.destroy(next); local?.clear(); requestDetails.clear(); requestPeers.clear(); clearPeerAreas(); viewportFacilityGroups.clear(); authorTopology.clear(); authorPlaces.clear(); withdrawnPlaces.clear(); authorRows.clear(); authorByRegion.clear(); authorByName.clear(); authorPointTiles.clear(); boardAddonEntries.length=0; searchListeners.clear(); entities.clear(); builtinEntities.clear(); rawBuiltinEntities.clear(); personalPlaces.clear(); canonicalIds.clear(); resolvedOldIds.clear(); navigation.clear(); groupByRegion.clear(); administrativeIds.length = 0; administrativeChildren.clear(); directGeographicCounts.clear(); facilities.clear(); facilityRegions.clear(); } };
  api.forSession = {
    ...api,
    activationCandidates: (texts,{addresses}={}) => api.activationCandidates(texts, { ignorePreview: true, addresses }),
    venueCandidates: names => api.venueCandidates(names, { ignorePreview: true }),
    reserveAreaCandidates: (name, id) => api.reserveAreaCandidates(name, id, { ignorePreview: true }),
    resolveReserveInScope: (name, scope) => api.resolveReserveInScope(name, scope, { ignorePreview: true }),
    resolveRequestPlace: id => api.resolveRequestPlace(id, undefined, { ignorePreview: true }),
    requestPeerRows: (ids, owner, opts) => api.requestPeerRows(ids, owner, { ...opts, ignorePreview: true }),
    requestMemberIds: (id, owner) => api.requestMemberIds(id, owner, { ignorePreview: true }),
    resolveBuiltin: id => api.resolveBuiltin(id, { ignorePreview: true }),
    async resolve(id) {
      if (!previewOverlayActive) return api.resolve(id);
      await loadIndex();
      if (admin.nodes.has(id)) return projectPersonal(await api.resolveBuiltin(id, {ignorePreview:true}));
      return api.resolveRequestPlace(id, undefined, { ignorePreview: true });
    },
  };
  return api;
}
