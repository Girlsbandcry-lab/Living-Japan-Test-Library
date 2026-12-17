import { readPlaceState, editPlaceMarks } from '../src/personal-place-aliases.js';
import { jumpLabel } from './jump-label.js';
import {currentFavoriteSlot} from './favorite-place-picker.js';
import {renderPlaceCategoryStrip, updateCategoryOverflow} from './search-category-strip.js';
import {playerAdultVisibility} from '../src/player-adult-visibility.js';
import {pointTypeIndex} from '../src/metro-point-categories.js';
import {paintEntityCircleIcon} from '../src/national-map.js';
import { boardCoordinateLabel, sheetId } from '../src/board-coordinates.js';
import {readingAction} from '../src/place-reading.js';
import {isHiddenPlace} from '../src/place-hidden.js';
import {focusHeading,focusMetadata,searchNumber,searchMetadata,updateFocusFavorite,updateDockCornerMedal} from './place-heading.js';
import { createMapRenderer } from '../src/map-renderer.js';
import { createRelatedPanel } from './related-panel.js';
import { createPlaceSummary } from './place-summary.js';
import { mountMapIntroHover } from './map-intro-hover.js';
import { ancestorLinks } from './ancestor-links.js';
import { mountMapBottomSheet } from './map-bottom-sheet.js';
import { mountMapSplitter } from './map-splitter.js';
import {mapPagerMarkup,bindMapPager,closeMapPager} from './map-pager.js';
import { compactTravelLabel, mountNarrowRouteDetails } from './narrow-route-details.js';
import { geo2TransitVersion, isAdministrativeEndpoint, loadTransitService, physicalRouteCoordinates } from '../src/transit-service.js';
import { canAppendRoute, isSameStationWalk } from '../src/traffic-comment.js';
import { createSearchResultItem } from '../src/search-result.js';
import { mountToolbarClearance } from './map-toolbar-clearance.js';
import { createCastRoutePlan, selectCastRouteActor, reconcileCastRouteActors, getCastDepartureView, departMapCastRoute } from '../src/map-cast-departure.js';
import { prepareInjectionEndpoints } from '../src/injection-names.js';
import { directSpaceParentIds, resolveSpatialParentChain } from '../src/place-surface-names.js';
import { isLivingArea, navigationCoordinates } from '../src/living-area-map.js';
import { isLivingAreaDistrict } from '../src/living-area-draw.js';
import { livingAreaTypeRole } from '../src/place-edits.js';
import { createLivingAreaDraw } from './living-area-draw.js';
import { effectiveFavoritePlaceIds, isFavoritePlace, normalizeFavoritePlaceIds, toggleFavoriteInSettings } from '../src/place-favorites.js';
import { openRailLineEditor } from './rail-line-editor.js';
import { isRailStation } from '../src/station-presentation.js';
import { interfaceMode } from './interface-mode.js';
import { flashActionFeedback, pulseCue } from './dom.js';
import { resolveCastPlacePath } from '../src/cast-tag-parser.js';
import { createMapCastTracking } from './map-cast-tracking.js';

// LJ-EXT-MAP: frozen layout controls share real selection, map layers and v3.6 trip estimates.
const MODES = [['schem', '示意'], ['map', '地图'], ['detail', '精细'], ['ultra', '超精细']];
const MODE_HELP = { schem: '重点铁路、大地区与少量标志', map: '大地区与地理轮廓', detail: '大地区；放大查看精选地点和车站', ultra: '地区文字；近景展开分类场所' };
const CAPITAL_MODE_LABELS = {schem:'电车档',map:'舞台档',detail:'选材档',ultra:'全览档'};
const CAPITAL_MODE_HELP = {schem:'全国干线和门户车站；设起点、终点后显示本次行程',map:'挑街区、公园和场馆作为舞台',detail:'找有稿地点、收藏名店与特色去处',ultra:'逐街逐楼查看所有地点'};
const TRAVEL = [['public_transit', '公共交通'], ['driving', '驾车'], ['walking', '步行'], ['bicycle', '自行车']];
const MODE_IDS = { transit: 'public_transit', drive: 'driving', walk: 'walking', bike: 'bicycle', '公共交通': 'public_transit', '驾车': 'driving', '步行': 'walking', '自行车': 'bicycle' };
const coordinates = point => Array.isArray(point) ? { longitude: point[0], latitude: point[1] } : point;

// LJ-ROUTE-STATION-20261119: resolve a station's network identity when the user selects it for a trip.
export async function resolveRouteEntity(entity, catalog) {
  if (isAdministrativeEndpoint(entity)) return entity;
  if (!isRailStation(entity) && entity?.mapRole !== 'station') {
    let source = entity;
    if (source.canonicalIndexOnly && !physicalRouteCoordinates(source)) source = await catalog.resolve(entity.id) || entity;
    if (!physicalRouteCoordinates(source)) {
      const path = await resolveSpatialParentChain(source, catalog, physicalRouteCoordinates);
      const anchor = path.at(-1);
      if (physicalRouteCoordinates(anchor)) source = { ...source, routeAnchor:anchor };
    }
    if (source.personalParentEdited && source.parentId && !source.parentIsNavigation && source.parentId !== source.adminNodeId) {
      const parent = await catalog.resolve(source.parentId);
      if (isRailStation(parent)) return { ...source, railAccessStation:await resolveRouteEntity(parent, catalog) };
    }
    return source;
  }
  const source = entity.canonicalIndexOnly && !entity.officialRail?.sourceGroupCodes?.length
    ? await catalog.resolve(entity.id, { regionCode:entity.regionCode }) || entity : entity;
  if (!source.mapStationId || source.mapStationId === source.id) return source;
  const selected = await catalog.resolve(source.mapStationId);
  return { ...source, officialRail:{ ...source.officialRail, mapStationId:source.mapStationId, sourceGroupCodes:selected?.officialRail?.sourceGroupCodes || [] } };
}

export function createRelatedSelection(load, onChange, onError = () => {}) {
  let selectedId = null, selectedRevision, epoch = 0, rows = [], dead = false;
  return {
    rows: () => rows,
    select(entity, revision) {
      if (dead || (entity?.id || null) === selectedId && revision === selectedRevision) return;
      selectedId = entity?.id || null; selectedRevision = revision; rows = []; const token = ++epoch;
      if (!entity) return;
      Promise.resolve(load(entity)).then(value => { if (!dead && token === epoch) { rows = value; onChange(rows); } }, error => { if (!dead && token === epoch) onError(error); });
    },
    destroy() { dead = true; ++epoch; rows = []; },
  };
}

export function nextEndpoints(origin, destination, kind, entity) {
  if (kind === 'origin') return { origin: origin?.id === entity.id ? null : entity, destination: destination?.id === entity.id ? null : destination };
  return { origin: origin?.id === entity.id ? null : origin, destination: destination?.id === entity.id ? null : entity };
}

// LJ-ROUTE-ENDPOINT-REFRESH-20261103: latest catalog endpoints and their actual navigation inputs own the route cache.
export function createRouteRefresh({ state: initialState, getState=()=>initialState, getLatest, loadService, prepareEndpoint, networkVersion=()=>'', canEstimate=()=>true, onChange }) {
  let key=null,epoch=0,dead=false,result={estimates:{},selectedEndpoints:null,status:''};
  const input=entity=>{
    if(!entity)return null;
    const point=physicalRouteCoordinates(entity);
    return [entity.id,entity.name||entity.label||'',entity.legacyPlaceId||'',entity.sourceIds||[],entity.allSourceIds||[],
      entity.type||'',entity.kind||'',entity.source?.namespace||'',entity.regionCode||'',entity.regionId||'',
      !point && directSpaceParentIds(entity),
      Boolean(entity.officialRail),entity.mapStationId,entity.officialRail?.sourceGroupCodes||[],entity.personalParentEdited ? entity.parentId : null,point?.longitude??null,point?.latitude??null];
  };
  const publish=value=>{result=value;onChange(result);};
  async function refresh() {
    if(dead)return result;
    const state=getState();
    const latest=entity=>entity?(getLatest(entity)||entity):null;
    const origin=state.routeOrigin=latest(state.routeOrigin),destination=state.routeDestination=latest(state.routeDestination);
    const nextKey=JSON.stringify([input(origin),input(destination),networkVersion()]);
    if(nextKey===key)return result;
    key=nextKey;const request=++epoch;
    if (origin && destination && !canEstimate(origin, destination)) {
      publish({estimates:{},selectedEndpoints:null,status:'仅记录目的地'});
      return result;
    }
    publish({estimates:{},selectedEndpoints:null,pending:Boolean(origin&&destination),status:origin&&destination?'正在读取参考耗时':'选择起点和终点后估算'});
    if(!origin||!destination)return result;
    try {
      const [service,start,end]=await Promise.all([loadService(),prepareEndpoint?.(origin) ?? origin,prepareEndpoint?.(destination) ?? destination]);
      if(dead||request!==epoch)return result;
      const calculated=await service.estimateAll({origin:start,destination:end});
      if(dead||request!==epoch)return result;
      publish({estimates:calculated.estimates,selectedEndpoints:{origin:calculated.origin,destination:calculated.destination},status:''});
    } catch(error) {
      if(!dead&&request===epoch){key=null;publish({estimates:{},selectedEndpoints:null,status:error.message});}
    }
    return result;
  }
  return {refresh,snapshot:()=>result,destroy(){dead=true;++epoch;}};
}

export function toTransitEndpoint(entity, data, fields) {
  if (isAdministrativeEndpoint(entity)) return null;
  const placeId = entity.legacyPlaceId || entity.id;
  const place = data.places.find(item => item.placeId === placeId);
  const crosswalk = (data.stationAdministration?.contentStationCrosswalk || []).find(item => item.placeId === placeId);
  const railId = crosswalk?.railStationId || (placeId.startsWith('place:rail_station:') ? placeId.slice(19) : null);
  const stationId = railId || place?.railStationId || place?.mapStationId || place?.stationId;
  const station = fields.transitTime.stationAnchors.find(item => [item.stationId, item.railStationId, item.mapStationId, ...(item.aliases || [])].includes(stationId));
  const areaId = place?.editorialAreaIds?.[0];
  const area = fields.transitTime.areaAnchors.find(item => item.areaId === areaId);
  if (station && (place?.kind === 'station' || railId)) { const name = station.nameJa || station.label || entity.name; return { type: 'station', id: station.stationId, label: /[站駅]$/.test(name) ? name : name + '駅', stationIds: [station.stationId], regionId: station.regionId, coordinates: { longitude: station.longitude, latitude: station.latitude } }; }
  const point = coordinates(navigationCoordinates(entity) || place?.coordinates) || (area ? { longitude: area.longitude, latitude: area.latitude } : null);
  if (!point || !Number.isFinite(point.longitude) || !Number.isFinite(point.latitude)) return null;
  return { type: place?.sourceObjectId ? 'object' : place?.kind === 'editorial_area' ? 'area' : 'place', id: place?.sourceObjectId || (place?.kind === 'editorial_area' ? areaId : placeId), label: place?.label || entity.name || placeId, areaId: areaId || null, regionId: place?.regionId || area?.regionId || '', stationIds: area?.stationIds || [], coordinates: point };
}

// The visible map controls that lie over `surface`, as rectangles in a width × height frame laid over it.
function mapControlBlocks(surface, width, height, watch, extraSelector = '') {
  const page = surface.closest('#ljMapPage, [data-page-root]'), mapBox = surface.getBoundingClientRect();
  if (!page || !mapBox.width || !mapBox.height) return null;
  const selectors = page.id === 'ljMapPage'
    ? '.search7,.recent7,.fav7,.density7,.zoom7,.lj-route-idle-strip,#ljMapRouteTools,.travel7,.depart7,#mapCompact7,#mapFullSearch7,#mapFullRelated7,.side7'
    : '.search,.search-results,.search-history,.fav,.level,.zoom,.place-dock,#fullMapRelated,.full-route,.routebar,.lj-map-splitter';
  const blocks = [];
  for (const control of page.querySelectorAll(selectors + ',.lj-map-view-back:not([hidden])' + extraSelector)) {
    watch?.(control);
    if (control.checkVisibility && !control.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const r = control.getBoundingClientRect();
    const left = Math.max(0, (r.left - mapBox.left) * width / mapBox.width);
    const right = Math.min(width, (r.right - mapBox.left) * width / mapBox.width);
    // Chromium also targets the separator when a finger lands just outside its rectangle.
    const contact = control.matches?.('.lj-map-splitter') && page.ownerDocument?.defaultView?.matchMedia('(any-pointer: coarse)').matches ? 9 : 0;
    const top = Math.max(0, (r.top - contact - mapBox.top) * height / mapBox.height);
    const bottom = Math.min(height, (r.bottom + contact - mapBox.top) * height / mapBox.height);
    if (right > left && bottom > top) blocks.push({ left, right, top, bottom });
  }
  return blocks;
}

// LJ-DESKTOP-POINT-LOCATE: place a single target slightly right of the visible map's midpoint.
export function desktopPointViewportRatio(surface, side) {
  const mapBox = surface.getBoundingClientRect(), sideBox = side?.getBoundingClientRect();
  if (!sideBox?.width || sideBox.left <= mapBox.left || sideBox.left >= mapBox.right) return null;
  return 0.55 * (sideBox.left - mapBox.left) / mapBox.width;
}

// LJ-PAPER-MAP-READER: move only the visible focus, keeping the map's own zoom, selection and search page.
export function readerFocusView(view,frame,point,available) {
  if (!point?.visible || !frame?.scaleX || !frame.scaleY || !(available > 0 && available < frame.width)) return null;
  const dx = point.x - available / 2, dy = point.y - frame.height / 2;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return null;
  const x = (frame.width / 2 - frame.offsetX + dx) / frame.scaleX;
  const y = (frame.height / 2 - frame.offsetY + dy) / frame.scaleY;
  return Array.isArray(view.center) ? {...view,center:[x,y]} : {...view,centerX:x,centerY:y};
}

// The map surface already starts below the fixed header and ends at the interaction viewport's lower edge.
export function capitalFocusFrame(surface, side, width, height) {
  let available = width;
  if (side) {
    const mapBox = surface.getBoundingClientRect(), panel = side.getBoundingClientRect();
    const right = side.offsetParent?.getBoundingClientRect().right ?? panel.right;
    const edge = right - panel.width;
    if (panel.width && mapBox.width && edge > mapBox.left && edge < mapBox.right) {
      available = width * (edge - mapBox.left) / mapBox.width;
    }
  }
  return {x:available / 2, y:height / 2, width:available, height};
}

export function livingAreaFitFrame(surface, spanX, spanY, width, height, extraSelector = '') {
  const blocks = mapControlBlocks(surface, width, height, null, extraSelector);
  if (!blocks) return null;
  return unobstructedFrame(blocks, spanX, spanY, width, height);
}
function unobstructedFrame(blocks, spanX, spanY, width, height) {
  blocks.sort((a, b) => a.top - b.top);
  let best = null, bestScale = 0, bestArea = 0, bestDistance = Infinity;
  function consider(left, right, top, bottom) {
    if (bottom <= top) return;
    const w = right - left, h = bottom - top, scale = Math.min(w / spanX, h / spanY);
    const x = (left + right) / 2, y = (top + bottom) / 2;
    const area = w * h, distance = Math.hypot(x - width / 2, y - height / 2);
    if (scale > bestScale || scale === bestScale && (area > bestArea || area === bestArea && distance < bestDistance)) {
      best = { x, y, width: w, height: h }; bestScale = scale; bestArea = area; bestDistance = distance;
    }
  }
  const leftEdges = new Set([0, ...blocks.map(rect => rect.right)]);
  const rightEdges = new Set([width, ...blocks.map(rect => rect.left)]);
  for (const left of leftEdges) {
    for (const right of rightEdges) {
      if (right <= left) continue;
      let top = 0;
      for (const rect of blocks) {
        if (rect.left >= right || rect.right <= left) continue;
        consider(left, right, top, rect.top);
        top = Math.max(top, rect.bottom);
      }
      consider(left, right, top, height);
    }
  }
  return best;
}

// LJ-MAP-PIN-OCCLUSION: snapshot for the query, live rectangles for drawing the current page.
function searchControlBlocks(surface,width,height) {
  return mapControlBlocks(surface,width,height,null,
    ',.lj-map-breadcrumb,.lj-area-breadcrumb,.lj-map-pick-list,.lj-map-cast-drawer:not([hidden]),.lj-cast-map-pick-bar,.lj-position-picker');
}

// LJ-MAP-VIEW-SEARCH: freeze the interactive viewport with the submitted query, independently of the loaded basemap.
export function mapSearchWindow(surface, bounds, pointVisibility) {
  const [x0,y0,x1,y1] = bounds;
  const {width,height} = surface.getBoundingClientRect();
  const blocks = searchControlBlocks(surface,width,height);
  if (!blocks) return {obstacles:[],center:[(x0+x1)/2,(y0+y1)/2],pointVisibility};
  const rx = (x1-x0)/width, ry = (y1-y0)/height;
  const focus = unobstructedFrame(blocks,width,height,width,height);
  return {
    obstacles:blocks.map(rect=>[x0+rect.left*rx,y0+rect.top*ry,x0+rect.right*rx,y0+rect.bottom*ry]),
    center:[x0+(focus?.x ?? width/2)*rx,y0+(focus?.y ?? height/2)*ry],
    pointVisibility,
  };
}
export function shouldRecenterSearch(result, bounds) {
  const previous = result?.priorityBounds;
  if (!result?.complete || !previous || !bounds) return false;
  return bounds.some((value,index)=>Math.abs(value-previous[index]) >= 0.000001);
}

export function mountMap(ui, initialState = ui.state) {
  let state = initialState;
  const { bridge, esc } = ui, { catalog } = bridge, desktop = ui.layout === 'desktop';
  let visibility = playerAdultVisibility(ui);
  const narrowRouteDetails = desktop ? null : mountNarrowRouteDetails(document);
  const viewportScope = state === ui.state ? 'map-viewport' : 'map-viewport-' + ui.layout;
  let searchScope = 'map-search-' + ui.layout, normalMapCache = null;
  const $ = selector => document.querySelector(selector), $$ = selector => [...document.querySelectorAll(selector)];
  const board = bridge.board?.id && bridge.board.id !== 'japan' ? bridge.board : null;
  let local = state.mapUi ||= { mode: 'detail', full: false, details: true, query: '', history: [] };
  if (!desktop && local.full && local.normalMapReturn) searchScope += '-full';
  local.mode ||= 'detail'; local.history ||= []; state.regionCode ||= 'metro';
  local.regionCode ||= state.mapView?.regionCode || state.regionCode;
  let renderedQuery = '', splitter, bottomSheet, packageNotice, lastRouteIdle = null, lastReadyRouteKey = '', lastBothSet = false;
  let sideRailButton, idleRailButton, fullRailButton;
  let map, mounting, dead = false, focusRequest = 0, timer = null, searchEpoch = 0, searchPageRequest = 0, composingInput = null, transitPromise, estimates = {}, routeStatus = '', selectedEndpoints = null;
  let regionRequest = 0, regionLoading = null, returningPathFocus = null;
  let desktopPointFocus = null, areaDrawing = null;
  let livingOutlineKey = '', livingOutlineTicket = 0, livingOutlineTimer;
  let firstHistoryPress = null, delayedHistory = null;
  let layoutActive = true, mapReady = false, castTracking;
  const endpointRequests = { origin:0, destination:0 };
  let searchState = { query: '', queryId: null, result: null, progress: null, busy: false, paging: false, counts: {} };
  const entities = new Map(), renderedSearchRows = new WeakMap(), hosts = desktop ? [$('.map7')] : [$('#mapCanvas'), $('#fullMapCanvas')];
  const interactionViewport = desktop ? null : hosts[0];
  const normalSurfaceHost = interactionViewport?.parentElement || hosts[0];
  const surface = document.createElement('div'); surface.className = 'lj-map-surface'; surface.style.position = 'absolute'; if (desktop) surface.style.right = 'var(--edge,0px)';
  const recenterButton = document.createElement('button');
  let recenterPlacementPending = false;
  recenterButton.type = 'button'; recenterButton.className = 'lj-search-recenter-btn';
  recenterButton.dataset.ljMap = 'search-recenter'; recenterButton.textContent = '↻ 按当前视野重搜'; recenterButton.hidden = true;
  const remember = entity => { if (entity?.id) entities.set(entity.id, entity); return entity; };
  const current = () => {
    const row = catalog.get(state.selected?.id || state.selectedId) || state.selected;
    return row && visibility.acceptsPlace(row) ? row : null;
  };
  // LJ-FULLMAP-OVERLAYS: switching a panel changes its visibility without changing the search or selection.
  function setFullMapOverlay(kind) {
    if (!local.full || state.placeEditor?.picker) return;
    const search = kind === 'search', related = kind === 'related', pick = kind === 'pick';
    const changed = local.fullSearchOpen !== search || local.fullRelatedOpen !== related || local.fullPickOpen !== pick;
    local.fullSearchOpen = search;
    local.fullRelatedOpen = related;
    local.fullPickOpen = pick;
    if (!related && !pick) local.dockYielded = false;
    if (!desktop && !pick && kind !== 'none' && changed) map?.closePickList?.();
    if (changed || kind === 'card') {
      renderSelection();
      renderSearch();
      if (searchState.result?.items?.length) map?.refreshSearchPins?.();
    }
  }
  function closeMapPanel() {
    if (!local.full || state.placeEditor?.picker || !(local.fullRelatedOpen || !desktop && local.fullSearchOpen)) return false;
    setFullMapOverlay('none');
    return true;
  }
  function focusIntent(id = null) { map?.releaseLivingFocus(id); return ++focusRequest; }
  const focusCurrent = ticket => !dead && ticket === focusRequest;
  const resolve = async id => entities.get(id) || catalog.get(id) || await catalog.resolve(id, { regionCode: local.regionCode });
  const regionLabel = jumpLabel('map','region','查看地点');
  const attr = entity => `data-map-entity="${esc(entity.id)}"`;
  const action = (name, text, entity = null, extra = '') => `<button type="button" data-lj-map="${name}" ${entity ? attr(entity) : ''} ${extra}>${esc(text)}</button>`;
  const pin = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-6.1 7-12A7 7 0 1 0 5 9c0 5.9 7 12 7 12Z"/><circle cx="12" cy="9" r="2.3"/></svg>';
  const routeArrow = '<svg class="lj-cta-arr" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10h13m-6-6 6 6-6 6"/></svg>';
  const locateButton = (entity, className, disabled = false) => `<button type="button" class="${className}" data-lj-map="locate" ${entity ? attr(entity) : ''} ${disabled ? 'disabled' : ''} aria-label="只定位${esc(entity?.name || '当前地点')}" title="只移动地图，不替换当前地点">${pin}</button>`;
  const run = operation => Promise.resolve().then(operation).catch(error => ui.notify(error.message, 'error'));
  const parentContext = entity => local.parentContext?.id === entity.id ? local.parentContext.pathIds : [];
  const parentSelection = createRelatedSelection(
    entity => catalog.ancestorPaths(entity.id, {pathIds:parentContext(entity)}),
    () => {
      const feed = !local.full && returningPathFocus === focusRequest ? $('#mapFeed') : null;
      const top = feed?.scrollTop;
      returningPathFocus = null;
      const html = placePathMarkup(current());
      for (const node of $$('.side7 .eyebrow7, #mapCompact7 .lj-full-path, #mainPlaceKind, #dockPlaceMeta')) updatePath(node, html);
      if (feed) feed.scrollTop = top;
    },
    error => ui.notify(error.message, 'error')
  );
  const renderedPaths = new WeakMap();
  function updatePath(node, html) {
    if (!node || renderedPaths.get(node) === html) return;
    node.innerHTML = html;
    renderedPaths.set(node, html);
  }
  function placePathMarkup(entity) {
    if (!entity) return '在地图点选场所、楼宇，或输入关键词搜索';
    const trails=parentSelection.rows();
    const links = ancestorLinks(trails, (node, ids) => {
      if (!board && node.kind === 'country') return '';
      const label = String(node.name || node.label || node.nameJa || '').replace(/\s*[·・]\s*/g, '');
      return `<a href="#${desktop ? (local.full ? 'mapCompact7' : 'ljMapPage') : (local.full ? 'dockPlaceName' : 'mainPlaceName')}" class="lj-ancestor-link" data-admin-target="${esc(node.id)}" data-map-path="${esc(JSON.stringify(ids))}" data-lj-map="choose" data-map-entity="${esc(node.id)}">${esc(label)}</a>`;
    });
    return focusMetadata(entity,trails,links);
  }
  const summarize = createPlaceSummary(ui), summary = entity => summarize(entity).text;
  const narrowReadLabels = new WeakMap();
  const labelMeasure = document.createElement('canvas').getContext('2d');
  const readResize = new ResizeObserver(entries => {
    for (const { target, contentRect } of entries) fitReadLabel(target, contentRect.width);
  });
  function fitReadLabel(node, width) {
    const labels = narrowReadLabels.get(node);
    if (!labels || width <= 0) return;
    const style = getComputedStyle(node);
    labelMeasure.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
    labelMeasure.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
    const label = labels.find(text => labelMeasure.measureText(text).width <= width) || labels.at(-1);
    if (node.textContent !== label) node.textContent = label;
  }
  function setReadButton(node, info) {
    node.disabled = info.disabled;
    node.title = info.title;
    node.setAttribute('aria-label', info.title);
    const labels = info.labels || [info.text];
    const previous = narrowReadLabels.get(node);
    if (previous && labels.length === previous.length && labels.every((text, i) => text === previous[i])) return;
    if (!previous) readResize.observe(node);
    narrowReadLabels.set(node, labels);
    const style = getComputedStyle(node);
    const width = node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    if (width > 0) fitReadLabel(node, width);
    else node.textContent = labels[0];
  }
  function proseButtonState(entity) {
    if (!entity) return { text: '阅读正文', disabled: true, empty: false, write: false, title: '请先在地图或搜索列表中点选地点' };
    const stats=bridge.placeReadingIndex.stats(entity);
    const action=readingAction(stats,interfaceMode(ui)==='author');
    if (action.write) action.text=jumpLabel('map','region',action.text);
    const { chars, indepCount, hasProse } = stats;
    const genCount=stats.genericSubjects?.length ?? stats.genCount;
    let labels;
    if (action.write) {
      labels = [action.text, jumpLabel('map','region','撰写正文'), jumpLabel('map','region','撰写')];
    } else if (hasProse) {
      const length = chars ? ' ' + chars + '字' : '';
      const counts = indepCount || genCount ? ' · ' + indepCount + '/' + genCount : '';
      labels = ['正文' + length + counts, '正文' + length, '正文'];
      if (desktop) labels.unshift(action.text);
    } else if (indepCount || genCount) {
      const kind = indepCount ? '独立' : '通用', count = indepCount || genCount;
      labels = [kind + '词条 ' + count + (indepCount && genCount ? ' · 通用 ' + genCount : ''), kind + '词条 ' + count, kind + ' ' + count];
      if (desktop) labels.unshift(action.text);
    }
    return {...action, labels, title:action.text+' · '+entity.name};
  }
  function syncProseButtons(entity) {
    const info = proseButtonState(entity);
    $$('[data-lj-map="read"]').filter(node => !node.dataset.mapEntity).forEach(node => {
      setReadButton(node, info);
      node.classList.toggle('is-empty-prose', Boolean(info.empty));
      node.classList.toggle('is-generic-prose', Boolean(info.genericOnly));
      node.classList.toggle('is-write-prose', Boolean(info.write));
    });
  }
  const formatFavLabel = text => esc(text).replace(/(?<![A-Za-z0-9])(\d{1,2})(?![A-Za-z0-9])/g, '<i class="lj-tcy">$1</i>');
  function favorites() {
    const data = readPlaceState(bridge), source = data.extensionUi?.favorites || data.livingJapanUIPreferences?.transitFavoritePlaces?.slots || [];
    return Array.from({ length: 4 }, (_, index) => {
      const item=currentFavoriteSlot(catalog,source[index] || {},index);
      const target=item.entityId && catalog.get(item.entityId);
      if (target && (!visibility.acceptsPlace(target) || catalog.isPlaceHidden?.(target.id))) return {displayName:`常用${index + 1}`,hidden:true};
      return {...item,displayName:item.displayName || `常用${index + 1}`};
    });
  }
  const regionOptions = () => {
    if(board) return (board.maps || []).map(sheet=>`<option value="${esc(sheetId(sheet))}">${esc(sheet.name)}</option>`).join('');
    const regions = catalog.regions(), groups = new Map();
    const option = region => `<option value="${esc(region.code)}" ${String(region.code) === local.regionCode ? 'selected' : ''}>${esc(region.name || region.label || region.code)}${region.available===false?' · 未载入':''}</option>`;
    const views = ['metro', '00'].map(code => regions.find(region => String(region.code) === code)).filter(Boolean);
    const remaining = regions.filter(region => !['metro', '00'].includes(String(region.code)));
    for (const region of remaining) {
      if (!region.groupId) continue;
      if (!groups.has(region.groupId)) groups.set(region.groupId, { name: region.groupName, regions: [] });
      groups.get(region.groupId).regions.push(region);
    }
    return views.map(option).join('') + [...groups.values()].map(group => `<optgroup label="${esc(group.name)}">${group.regions.map(option).join('')}</optgroup>`).join('') + remaining.filter(region => !region.groupId).map(option).join('');
  };
  // Normal map on Portrait/Mobile renders search rows inside #mapFeedSearch (bottom half), keeping #mapCanvas 100% unobstructed.
  function searchMarkup(full = false) {
    const floatResults = full ? '<div class="search-results" data-map-results hidden></div>' : '';
    return `<div class="search-float"><div class="search"><span>⌕</span><input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" class="search-input" data-map-query type="search" placeholder="搜索地点名、分类或5位短号" aria-label="搜索地图地点"><button type="button" class="v-map-search-exit" data-lj-map="exit-search" aria-label="退出搜索" hidden>×</button><select data-map-region class="lj-select" style="max-width:8em;font-size:12px" aria-label="选择底图">${regionOptions()}</select></div>${floatResults}<div class="search-history" data-map-history hidden></div></div><div class="fav" data-map-favorites></div><div class="level" data-expanded="${full}" data-map-level-control>${MODES.map(([id, name]) => `<button type="button" data-lj-map="mode" data-map-mode="${id}">${name}</button>`).join('')}</div><div class="zoom"><button type="button" data-lj-map="zoom-in" aria-label="放大">＋</button><button type="button" data-lj-map="zoom-out" aria-label="缩小">−</button><button type="button" data-lj-map="fit" title="只复原地图视野" aria-label="只复原地图视野">◎</button></div>`;
  }
  function prepare() {
    $(desktop ? '.side7 .side-head7' : '#mapFeed .place-head').insertAdjacentHTML('beforebegin',
      '<div class="lj-search-return" data-map-resume-bar hidden><button type="button" data-lj-map="resume-search"></button><button type="button" data-lj-map="exit-search">× 清空</button></div>');
    if (desktop) {
      $('.map7 .map-art7')?.remove(); $('.map7')?.prepend(surface);
      const input = $('#search7'); input.dataset.mapQuery = ''; input.placeholder = '搜索地点名、分类或5位短号';
      $('.search7 .scope7').innerHTML = `<button type="button" data-lj-map="exit-search" aria-label="退出地点搜索" hidden>×</button><select data-map-region class="lj-select" style="max-width:110px" aria-label="选择底图">${regionOptions()}</select>`;
      $('.recent7').dataset.mapHistory = ''; $('.fav7').dataset.mapFavorites = '';
      $$('.density7 button').forEach((node, index) => { node.dataset.ljMap = 'mode'; node.dataset.mapMode = MODES[index][0]; });
      $$('.zoom7 button').forEach((node, index) => node.dataset.ljMap = ['zoom-in', 'zoom-out', 'fit'][index]);
      $('#searchResults7').dataset.mapResults = '';
      const drawerTabs = '<span class="lj-fullmap-tabs" hidden><button type="button" data-map-slot="search" data-lj-map="show-full-search">搜索结果 <small data-map-search-count></small></button><button type="button" data-map-slot="related" data-lj-map="details">地点目录</button></span>';
      $('#mapFullSearch7').innerHTML = '<div class="map-compact-head"><b class="map-compact-title">搜索结果</b>' + drawerTabs + '<button type="button" class="map-compact-close" data-lj-map="close-full-search" aria-label="收起搜索结果" title="收起搜索结果">×</button></div><div class="map-search-list7" data-map-results></div>';
      $('#mapFullRelated7').innerHTML = '<div class="map-compact-head"><b class="map-compact-title"></b>' + drawerTabs + '<button type="button" class="map-compact-close" data-lj-map="close-related" aria-label="关闭地点目录">×</button></div><div class="lj-related-panel" data-drawer-list></div>';
      $('.side7 .action7.primary').dataset.ljMap = 'read';
      $('.side7 [data-current-map-locate]').dataset.ljMap = 'locate'; $('.side7 [data-current-map-locate]').title = '只定位当前地点';
      $('.place7h').dataset.mapTitle = '';
      $('.side7 .sub7').classList.add('lj-place-summary', 'lj-selected-summary'); $('#mapCompact7').classList.add('lj-live-place-card');
      $('#mapCompact7').innerHTML = `<div class="map-compact-head"><div class="map-compact-title"><strong data-map-title></strong></div>
        ${locateButton(null, 'lj-search-pin')}<button type="button" class="lj-full-detail-toggle" data-lj-map="details" aria-controls="mapFullRelated7"></button><button type="button" data-lj-map="collapse-card" aria-label="收起地点卡片">▾</button></div>
        <div class="lj-full-detail"><div class="lj-full-path"></div><p class="lj-place-summary lj-selected-summary" hidden></p>
        <div class="map-compact-actions">${action('read', '阅读正文')}${action('locate-region', regionLabel)}${action('append', '＋追加')}</div>
        <div class="lj-full-route-row" aria-label="当前地点路线操作">${action('origin', '设为起点', null, 'data-map-endpoint="origin"')}<button type="button" class="lj-ep-swap" data-lj-map="swap-route" title="互换起点与终点" aria-label="互换起点与终点" hidden>⇄</button>${action('destination', '设为终点', null, 'data-map-endpoint="destination"')}</div>
        <div class="lj-map-cast-strip" data-map-cast-strip hidden></div>
        </div>`;
      $('.side7 .route-set7')?.insertAdjacentHTML('afterend', '<div class="lj-map-cast-strip lj-side7-cast-strip" data-map-cast-strip hidden></div>');
      $$('.tools7 [title="进入全地图"]').forEach(node => node.dataset.ljMap = 'full');
      $('#ljMapRouteTools .lj-route-summary button:not([data-lj-map])').dataset.ljMap = 'clear-route';
      $('#ljMapRouteTools .lj-route-names')?.insertAdjacentHTML('afterend', '<span class="lj-route-detail-inline" data-route-detail-inline hidden></span>');
      $('.side7 .route-set7 [data-lj-map="origin"]')?.insertAdjacentHTML('afterend', '<button type="button" class="lj-ep-swap" data-lj-map="swap-route" title="互换起点与终点" aria-label="互换起点与终点" hidden>⇄</button>');
      $('.depart7').dataset.ljMap = 'depart';
      syncDesktopRouteHost();
    } else {
      hosts.forEach(host => {
        const isFull = host.id === 'fullMapCanvas';
        host.innerHTML = searchMarkup(isFull);
        host.querySelector('[data-map-level-control]').dataset.expanded = String(isFull);
        host.querySelector('[data-map-history]').setAttribute('data-search-history', '');
      }); normalSurfaceHost.prepend(surface);
      for (const selector of ['#mainPlaceName', '#dockPlaceName']) $(selector).dataset.mapTitle = '';
      for (const selector of ['#mainPlaceLocate', '#dockPlaceLocate']) $(selector).dataset.ljMap = 'locate';
      $('#mainPlaceDetail').dataset.ljMap = 'read';
      $('#setOrigin').dataset.ljMap = 'origin'; $('#setDestination').dataset.ljMap = 'destination';
      $('#setOrigin')?.insertAdjacentHTML('afterend', '<button type="button" class="lj-ep-swap" data-lj-map="swap-route" title="互换起点与终点" aria-label="互换起点与终点" hidden>⇄</button>');
      $('#mainPlaceIntro').classList.add('lj-place-summary', 'lj-selected-summary');
      for (const selector of ['#routeClear', '#fullRouteClear']) $(selector).dataset.ljMap = 'clear-route';
      $$('.route-actions>.btn.primary,.full-route-line>.btn.primary').forEach(node => node.dataset.ljMap = 'depart');
      // Co-locate Normal Map .routebar right below .endpoint inside #mapFeed for zero-travel side-docked companion use!
      const normalRouteBar = $('[data-page-root="map"]>.routebar');
      const normalEndpoint = $('#mapFeed .endpoint');
      if (normalRouteBar && normalEndpoint) normalEndpoint.after(normalRouteBar);
    }
    const pins = desktop ? '.side7 [data-current-map-locate],#mapCompact7 .lj-search-pin' : '#mainPlaceLocate,#dockPlaceLocate';
    for (const locate of $$(pins)) locate.insertAdjacentHTML('beforebegin','<button type="button" class="lj-focus-favorite" data-lj-map="toggle-favorite" disabled></button>');
    for (const host of $$('[data-map-results]')) {
      host.addEventListener('pointerover', event => map?.setHoveredSearchEntity?.(event.target.closest('[data-map-search-row]')?.dataset.mapSearchRow || null));
      host.addEventListener('pointerleave', () => map?.setHoveredSearchEntity?.(null));
    }
    if(!board){
      const css=document.createElement('link');css.rel='stylesheet';css.href=new URL('./rail-line-editor.css',import.meta.url).href;document.head.append(css);
      const groups=desktop?$$('.side7 .route-set7,#ljMapRouteTools .lj-route-summary,[data-route-idle-strip]'):$$('.route-actions,.full-route-line');
      for(const group of groups)group.insertAdjacentHTML('beforeend','<button type="button" class="lj-edit-rail-launch" data-lj-map="edit-rail-lines">电车线</button>');
      if(desktop){
        sideRailButton=$('.side7 .route-set7 .lj-edit-rail-launch');
        idleRailButton=$('[data-route-idle-strip] .lj-edit-rail-launch');
        fullRailButton=$('#ljMapRouteTools .lj-route-summary .lj-edit-rail-launch');
      }
    }
    $$('[data-travel],.travel-modes7 [data-mode]').forEach(node => { node.dataset.ljMap = 'travel'; node.dataset.mapTravel = MODE_IDS[node.dataset.travel || node.dataset.mode]; });
    if (!desktop) for (const label of $$('.lj-route-ends .lj-route-ep')) {
      label.dataset.ljRouteDetail = 'toggle';
      label.tabIndex = 0;
      label.setAttribute('role','button');
      label.setAttribute('aria-expanded','false');
    }
    $$('[data-map-query]').forEach(input => {
      const openResults = () => {
        if (local.normalSearchSuspended) {
          local.normalSearchSuspended = false;
          renderSearch(); renderRoute();
        }
        if (local.full && (desktop || input.closest('#fullMapCanvas'))) setFullMapOverlay('search');
      };
      input.addEventListener('focus', () => { focusIntent(); openResults(); });
      input.addEventListener('click', openResults);
      input.addEventListener('compositionstart', () => { openResults(); composingInput = input; invalidateSearch(); searchState.busy = true; renderSearch(); });
      input.addEventListener('compositionend', () => { composingInput = null; setQuery(input.value); });
      input.addEventListener('input', event => { if (composingInput !== input && !event.isComposing) { openResults(); setQuery(input.value); } });
      input.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); composingInput = null; if (!closeMapPanel()) setQuery(''); }
        else if (event.key === 'ArrowDown' && !composingInput && !event.isComposing) {
          const visibleHost = $$('[data-map-results]').find(h => !h.hidden && !h.closest('[hidden]'));
          const first = visibleHost?.querySelector('[data-lj-map="search-choose"]');
          if (first) { event.preventDefault(); first.focus(); }
        }
        else if (event.key === 'Enter' && !composingInput && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); local.query = input.value; invalidateSearch(); renderControls(); run(search); }
      });
    });
    if(board) {
      for(const node of $$('[data-map-mode]')) node.hidden=true;
      for(const n of $$('[data-map-region]')) { n.setAttribute('aria-label','本板块底图'); n.title=board.name; n.hidden=!board.maps?.length; n.style.maxWidth='13em'; }
    }
    $$('[data-map-region]').forEach(select => select.addEventListener('change', () => run(async()=>{
      if(!board) return setRegion(select.value);
      desktopPointFocus = null;
      await ensureMap();map.showSheet(select.value);renderControls();
    })));
  }
  function syncPlaceMarks() {
    if (!map) return;
    const settings=readPlaceState(bridge);
    const favoritePlaceIds=effectiveFavoritePlaceIds(settings.livingJapanSettings,bridge.session.engine.data);
    const readingIndex=bridge.placeReadingIndex;
    map.setPlaceMarks?.({favoriteIds:favoritePlaceIds,bodyIds:readingIndex.bodyIds,proseIds:readingIndex.proseIds,hasContent:readingIndex.hasIndependentContent,placeEditRevision:catalog.placeEditRevision?.()});
    map.setReadingFilter?.(local.readingFilter===true);
  }
  async function ensureMap() {
    if (mounting) return mounting;
    mounting = (async () => {
      const savedView = state.mapView, savedMode = local.mode;
      map = createMapRenderer(surface, {
        board, baseUrl:bridge.baseUrl, catalog, interactionViewport, viewportScope,
        preparationSize() {
          const node=window.frameElement;
          if (!node?.hidden || !node.dataset.warming) return null;
          const style=getComputedStyle(document.body);
          const top=(parseFloat(style.getPropertyValue('--lj-topbar-h'))||0)+(parseFloat(style.getPropertyValue('--lj-return-h'))||0);
          const width=parseFloat(node.style.width)-(parseFloat(getComputedStyle(surface).right)||0);
          const height=parseFloat(node.style.height)-top;
          const viewportHeight=interactionViewport && !local.full ? local.splitHeights?.[ui.layout] || Math.min(319,height*.45) : height;
          return {width,height,viewportHeight};
        },
        isCastRosterOpen: () => Boolean(castTracking?.isOpen()),
        onCameraFrame: frame => { if (layoutActive) castTracking?.frame(frame); },
        getCastFrame: (...args) => livingAreaFitFrame(interactionViewport && !local.full ? interactionViewport : surface, ...args, ',.lj-map-cast-drawer:not([hidden])'),
        getLivingAreaFrame: (...args) => livingAreaFitFrame(interactionViewport && !local.full ? interactionViewport : surface, ...args),
        getFocusFrame:(width,height)=>capitalFocusFrame(surface, desktop && !local.full ? $('#work7 .side7') : null, width, height),
        onSearchHover(ids) {
          for (const host of $$('[data-map-results]')) {
            const rows = renderedSearchRows.get(host)?.rows;
            if (rows) for (const [id,row] of rows) row.classList.toggle('is-search-pin-hover',ids.includes(id));
          }
        },
        onSelect(entity, origin) {
          if (state.placeEditor?.picker) return;
          const ticket = focusIntent(entity.id);
          // LJ-R29-CANVAS-SEARCH: an ordinary map point shows its card without discarding the current search page.
          run(async () => {
            if (!(await choose(entity,false,ticket))) {
              if (focusCurrent(ticket)) map?.syncSelection(current());
              return;
            }
            if (origin?.searchResult || !local.query.trim()) return;
            local.lastSearchTap=null;
            if (local.full) setFullMapOverlay('none');
            else {
              local.normalSearchSuspended=true;
              renderSelection();renderSearch();
            }
          });
        },
        onEndpoint:(kind,entity)=>run(()=>endpoint(kind,entity)),
        getRouteEndpoints:()=>({origin:state.routeOrigin,destination:state.routeDestination,board:Boolean(board),isAdmin:isAdministrativeEndpoint}),
        onOpenDetail:(...args)=>run(()=>openEntityFocusCard(...args)),
        async revealFacilityChildren(parent, showOnMap, diving=false) {
          // LJ-R29-FACILITY-SEARCH: the building selection and directory share one accepted reader transition.
          if (state.placeEditor?.picker || !(await choose(parent,false,focusIntent(parent.id)))) return;
          if (diving || local.full) { showOnMap(); return; }
          const panel = $(desktop ? '.related-list7' : '#mapRelated');
          if (!panel) { showOnMap(); return; }
          if (local.query.trim()) {
            local.normalSearchSuspended=true;
            renderSearch();
          }
          relatedSelection.showOwnChildren();
          panel.scrollIntoView({block:'nearest',behavior:'smooth'});
          if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
            panel.animate?.([{outline:'2px solid var(--accent)'},{outline:'2px solid transparent'}], {duration:700});
        },
        onPickListChange(open) {
          if (desktop || !layoutActive || !local.full || state.placeEditor?.picker) return;
          if (open) setFullMapOverlay('pick');
          else if (local.fullPickOpen) setFullMapOverlay('none');
        },
        onEmptyClick() { if (castTracking?.onEmptyTap()) return true; focusIntent(); dismissContextLivingOutline(); return closeMapPanel(); },
        onDeselect: () => run(clearSelection),
        getPickObstacles: (width, height, reference=surface, watch) => mapControlBlocks(reference, width, height, watch) || [],
        getSearchObstacles: (width,height) => searchControlBlocks(searchViewport(),width,height) || [],
        onAppend(entity) { if (!state.placeEditor?.picker) ui.append(entity); },
        onPickPosition: position => previewPosition(position, false),
        onError: error => ui.notify(error.message || String(error), 'error'),
        onViewChange(view, userNavigated = false) {
          if (!layoutActive) return;
          if (userNavigated) desktopPointFocus = null;
          if (userNavigated && !board) {
            local.userNavEpoch = (local.userNavEpoch || 0) + 1;
            if (local.lastSearchTap) {
              local.lastSearchTap = null;
              syncSearchTapHints();
            }
          }
          const prior = state.mapView;
          state.mapView = view;
          local.regionCode = view.regionCode;
          local.mode = view.mode;
          if (prior?.mode!==view.mode || prior?.regionCode!==view.regionCode) syncModeButtons();
          if (prior?.regionCode !== view.regionCode || prior?.mapId !== view.mapId) {
            if (!board) state.regionCode = view.regionCode;
            for (const select of $$('[data-map-region]')) select.value = board ? view.mapId : view.regionCode;
          }
          syncSearchRecenter();
        },
      });
      map.onLivingAreaSelection=syncContextLivingArea;
      map.cancelLivingOutlineSync=cancelLivingOutlineSync;
      map.setTheme(document.body.dataset.theme);
      await map.setPointVisibility(visibility.mapVisibility(bridge.store.read().extensionUi?.mapPointVisibility),pointTypeIndex(ui.engine.data));
      map.setHiddenPlaces(readPlaceState(bridge).livingJapanSettings?.hiddenPlaceIds,ui.engine.data);
      syncPlaceMarks();
      map.syncSelection(current());
      if (savedView) await map.setView({ ...savedView, regionCode: savedView.regionCode || local.regionCode, mode: savedView.mode || savedMode });
      else { map.setMode(savedMode, true); await map.setRegion(local.regionCode); }
      map.setRoute(state.routeOrigin, state.routeDestination);
      mapReady = true;
      if (layoutActive) castTracking?.refresh(true);
      const availability=catalog.availability?.(savedView?.regionCode || local.regionCode);
      if(availability?.available===false) { const note=document.createElement('aside'); note.className='lj-package-map-empty';note.innerHTML='<strong>此地区资料尚未载入</strong><p>载入地区资料后，可显示地图、搜索地点与阅读内置正文。</p><button class="lj-button primary">下载／载入地区资料</button>'; note.querySelector('button').onclick=()=>bridge.openPackages({focusId:availability.packageId||'metro',required:bridge.packages?.required});packageNotice = note; (interactionViewport && !local.full ? interactionViewport : surface).append(note); }
    })().catch(error => { map?.destroy(); map = null; mounting = null; throw error; });
    return mounting;
  }
  let railKey='',railInputs=null,hadPersonalRails=false;
  function syncRailInputs(){
    const saved=readPlaceState(bridge);
    const lineEdits=saved.railLineEdits||{},placeEdits={...saved.placeEdits?.created,...saved.placeEdits?.overrides};
    const stationFields=Object.entries(placeEdits).filter(([,p])=>p.coordinates||p.name||p.mapStationId||isRailStation(p))
      .map(([id,p])=>[id,p.name,p.coordinates,p.mapStationId,p.type]);
    const key=JSON.stringify([geo2TransitVersion(bridge.fetcher),lineEdits,stationFields]);
    if(key!==railKey){railKey=key;railInputs={lineEdits,stationFields};transitPromise=null;}
    return railInputs;
  }
  async function transitService() {
    const {lineEdits,stationFields}=syncRailInputs(),version=railKey;
    if(!transitPromise)transitPromise=(async()=>{
      const ids=new Set(stationFields.map(([id])=>id));
      for(const line of Object.values(lineEdits))for(const stop of Object.values(line.stations||{}))if(stop.placeId)ids.add(stop.placeId);
      const effectivePlaces=(await Promise.all([...ids].map(async id=>await catalog.resolve(id)||catalog.get(id)))).filter(isRailStation);
      return loadTransitService({ baseline:bridge.baseline,baseData:ui.engine.data,baseUrl:bridge.baseUrl,fetcher:bridge.fetcher,railLineEdits:lineEdits,effectivePlaces });
    })().catch(error=>{if(railKey===version)transitPromise=null;throw error;});
    return transitPromise;
  }
  const routeRefresh=createRouteRefresh({getState:()=>state,getLatest:entity=>remember(catalog.get(entity.id)||entity),loadService:transitService,
    networkVersion:()=>[geo2TransitVersion(bridge.fetcher),railKey,[state.routeOrigin,state.routeDestination].some(entity=>entity && !physicalRouteCoordinates(entity)) ? bridge.viewRevision : null],
    canEstimate:(origin,destination)=>!board && origin.id!==destination.id,
    prepareEndpoint:entity=>resolveRouteEntity(entity,catalog),
    onChange(result){estimates=result.estimates;selectedEndpoints=result.selectedEndpoints;routeStatus=result.status;renderRoute();}});
  const refreshRoute=()=>routeRefresh.refresh();
  function renderRoute() {
    const origin = state.routeOrigin, destination = state.routeDestination, selected = current(), mode = state.travelMode || 'public_transit', estimate = estimates[mode];
    const fromLabel = origin?.routeLabel || selectedEndpoints?.origin?.routeLabel || origin?.name;
    const toLabel = destination?.routeLabel || selectedEndpoints?.destination?.routeLabel || destination?.name;
    const idle = !origin && !destination;
    const halfStep = !idle && (!origin || !destination);
    const durationLabel = estimate?.ok ? (estimate.hasUntimedAccess ? '站间约 ' : '约 ') + estimate.minutes + ' 分钟' : '';
    const stepHint = origin && !destination ? '点选另一处设为「终点」' : !origin && destination ? '点选一处设为「起点」' : '';
    const names = idle
      ? '路线未设 · 点「设为起点／终点」估算耗时'
      : halfStep
        ? `${fromLabel || '待选起点'} → ${toLabel || '待选终点'}`
        : `${fromLabel} → ${toLabel}`;
    const detail = idle
      ? ''
      : halfStep
        ? `下一步：${stepHint}`
        : origin.id === destination.id ? '起终点相同，请选择另一处地点'
        : isSameStationWalk(mode,estimate) ? `约 ${estimate.minutes} 分钟 · 同站圈步行直达（无需乘车）`
        : (routeStatus || (estimate?.ok ? `${durationLabel} · ${estimate.routeSummary || estimate.methodLabel}${estimate.roughRailTime?' · 含站间粗估':''}${estimate.accessReference ? ' · 含步行接驳粗估' : ''}` : '当前范围没有此方式的参考路线'));
    map?.setRoute(origin, destination, estimate, selectedEndpoints);
    const bothSet = Boolean(origin && destination);
    const newlyBothSet = bothSet && !lastBothSet;
    lastBothSet = bothSet;
    const ready = canAppendRoute(origin,destination,mode,estimate,selectedEndpoints);
    const unavail = Boolean(bothSet && !ready && !String(routeStatus || '').startsWith('正在'));
    const readyKey = ready ? `${origin?.id || ''}->${destination?.id || ''}:${mode}:${estimate?.minutes ?? ''}` : '';
    const newlyReady = Boolean(readyKey && readyKey !== lastReadyRouteKey);
    lastReadyRouteKey = readyKey;
    const simpleMode = interfaceMode(ui) === 'simple';
    $$('.lj-edit-rail-launch').forEach(btn => { btn.hidden = simpleMode; });
    $$('.route-set7, .lj-full-route-row, #mapFeed .endpoint, #placeDock .dock-route-actions').forEach(box => {
      box.classList.toggle('is-ep-idle', idle);
      box.classList.toggle('is-ep-active', !idle);
    });
    if (desktop) {
      $('#work7')?.classList.toggle('route-ready', ready);
      $('#work7')?.classList.toggle('is-route-idle', idle);
      $('#work7')?.classList.toggle('is-route-half', halfStep);
      $('#work7')?.classList.toggle('is-route-unavail', unavail);
      $('#work7')?.classList.toggle('is-both-set', bothSet);
      $('#ljMapRouteTools')?.classList.toggle('is-route-idle', idle);
      $('#ljMapRouteTools')?.classList.toggle('is-route-half', halfStep);
      $('#ljMapRouteTools')?.classList.toggle('is-route-unavail', unavail);
      $('#ljMapRouteTools')?.classList.toggle('is-both-set', bothSet);
      const idleStrip = $('[data-route-idle-strip]');
      if (idleStrip) idleStrip.hidden = true;
      if (!simpleMode) {
        if (sideRailButton) sideRailButton.hidden = local.full || !idle;
        if (idleRailButton) idleRailButton.hidden = true;
        if (fullRailButton) fullRailButton.hidden = !local.full && idle;
      }
      const fullIdleCopy = $('[data-full-route-idle-copy]');
      if (fullIdleCopy) fullIdleCopy.hidden = !idle;
      const hasDedicatedEndpointSlots = (!local.full && (!local.query.trim() || local.normalSearchSuspended)) || (local.full && Boolean(current()) && !local.fullSearchOpen);
      const showSummaryNames = !idle && !hasDedicatedEndpointSlots;
      const fullNamesBox = $('#ljMapRouteTools .lj-route-names');
      if (fullNamesBox) fullNamesBox.hidden = !showSummaryNames;
      const detailInline = $('[data-route-detail-inline]');
      if (detailInline) {
        detailInline.hidden = idle || showSummaryNames;
        detailInline.textContent = detail || '选择起点和终点后估算耗时';
        detailInline.title = detail || '';
        detailInline.classList.toggle('is-half-hint', halfStep);
      }
      const sideClear = $('.lj-side-route-clear');
      if (sideClear) sideClear.hidden = true;
      const oNode = $('#ljRouteOrigin7'), dNode = $('#ljRouteDestination7');
      if (oNode) { oNode.textContent = origin?.name || '待选起点'; oNode.title = origin?.name || '待选起点'; oNode.classList.toggle('is-awaiting-step', !origin && Boolean(destination)); }
      if (dNode) { dNode.textContent = destination?.name || '待选终点'; dNode.title = destination?.name || '待选终点'; dNode.classList.toggle('is-awaiting-step', !destination && Boolean(origin)); }
      $('#ljMapRouteTools').title = detail || '选择起点和终点后估算交通参考';
    } else {
      $$('.routebar, .full-route').forEach(bar => {
        bar.classList.toggle('is-route-idle', idle);
        bar.classList.toggle('route-ready', ready);
        bar.classList.toggle('is-route-half', halfStep);
        bar.classList.toggle('is-route-unavail', unavail);
        bar.classList.toggle('is-both-set', bothSet);
      });
      const idleLabel = '路线未设 · 点上方设起终点估算耗时';
      const routeTitle = names + '\n' + detail;
      for (const bar of $$('.routebar,.full-route')) {
        const line = bar.querySelector('.route-status-line');
        const label = bar.querySelector('.route-status-line > b'), ends = bar.querySelector('.lj-route-ends');
        label.textContent = idleLabel;
        label.hidden = !idle;
        ends.hidden = idle;
        const from = ends.querySelector('.is-origin'), to = ends.querySelector('.is-dest');
        from.textContent = origin?.name || '待选起点';
        to.textContent = destination?.name || '待选终点';
        from.classList.toggle('is-empty', !origin);
        to.classList.toggle('is-empty', !destination);
        ends.querySelector('.lj-route-half-arrow').hidden = bothSet && !board;
        for (const slot of ends.querySelectorAll('.lj-route-ep')) slot.title = routeTitle;
        let detailBtn = line?.querySelector('.lj-route-detail-trigger');
        if (!detailBtn && line) {
          detailBtn = document.createElement('button');
          detailBtn.type = 'button';
          detailBtn.className = 'btn text lj-route-detail-trigger';
          detailBtn.dataset.ljRouteDetail = 'toggle';
          detailBtn.setAttribute('aria-expanded', 'false');
          detailBtn.textContent = '▾ 明细';
          const clearBtn = line.querySelector('.route-clear');
          if (clearBtn) line.insertBefore(detailBtn, clearBtn);
          else line.append(detailBtn);
        }
        if (detailBtn) {
          detailBtn.hidden = !(bothSet && detail);
          detailBtn.title = bothSet && detail ? routeTitle : '';
        }
      }
    }
    $$('[data-lj-map="clear-route"]').forEach(btn => {
      if (btn.classList.contains('lj-side-route-clear')) { btn.hidden = true; return; }
      btn.hidden = idle;
      btn.dataset.clearReady = String(!idle);
      btn.classList.toggle('is-route-active-clear', !idle);
      btn.classList.toggle('is-both-set-clear', bothSet);
      btn.textContent = !desktop && btn.id === 'fullRouteClear' ? '×' : bothSet ? '× 清空' : '清空';
      btn.title = bothSet ? `清空当前起终点（${origin.name} → ${destination.name}）` : '清空已设路线端点';
      btn.setAttribute('aria-label', btn.title);
      if (newlyBothSet) pulseCue(btn, 'is-cue-pulse', 560);
    });
    $$('[data-lj-map="travel"]').forEach(node => {
      const id = node.dataset.mapTravel, value = estimates[id], name = TRAVEL.find(item => item[0] === id)?.[1] || id;
      node.classList.toggle('on', id === mode); node.classList.toggle('active', id === mode); node.setAttribute('aria-pressed', String(id === mode));
      const text = value?.ok ? `${value.hasUntimedAccess?'站间':''}${value.roughRailTime?'粗估':'约'}${value.minutes}分` : origin && destination ? '暂无' : '—';
      if (desktop) node.innerHTML = `<strong>${name}</strong><small>${text}</small>`;
      else node.textContent = compactTravelLabel(id, value, bothSet);
      node.title = value?.ok ? [value.methodLabel,value.formula].filter(Boolean).join('；') : origin && destination ? '当前参考资料未覆盖此路线' : '请先设起点和终点';
      if (!desktop && value?.ok) node.title = `${name} · ${text}钟 · ${node.title}`;
    });
    $$('[data-lj-map="swap-route"]').forEach(node => {
      const inEndpointGrid = !desktop && node.closest('.lj-route-ends');
      node.hidden = inEndpointGrid ? !bothSet || Boolean(board) : idle;
      node.disabled = Boolean(board) || !bothSet;
    });
    $$('[data-lj-map="depart"]').forEach(node => {
      node.disabled = !ready;
      node.hidden = !desktop && idle;
      node.classList.toggle('is-ready-cta', ready);
      node.classList.toggle('is-half-cta', halfStep);
      node.classList.toggle('is-unavail-cta', unavail);
      node.title = detail || '请先设置起点与终点';
      const heading = ready ? `追加路线 ${routeArrow}` : halfStep ? `待设${!origin ? '起点' : '终点'}` : unavail ? '暂无路线' : '计算中…';
      const hint = ready ? `${durationLabel} · 点击注入` : halfStep ? stepHint : unavail ? '可切其他出行方式' : (routeStatus || '注入交通参考');
      const label = desktop ? `<span>${heading}</span><small>${esc(hint)}</small>` : heading;
      if (node.dataset.ljOrigHtml === undefined) node.innerHTML = label;
      else node.dataset.ljOrigHtml = label;
      if (newlyReady) pulseCue(node, 'is-just-ready', 760);
    });
    $$('[data-lj-map="origin"],[data-lj-map="destination"]').forEach(node => {
      const entity = node.dataset.mapEntity ? entities.get(node.dataset.mapEntity) || catalog.get(node.dataset.mapEntity) : selected;
      const isOriginBtn = node.dataset.ljMap === 'origin';
      const endpoint = isOriginBtn ? origin : destination;
      const otherEndpoint = isOriginBtn ? destination : origin;
      const role = isOriginBtn ? '起点' : '终点';
      const shortPrefix = isOriginBtn ? '起' : '终';
      const active = entity?.id === endpoint?.id && Boolean(entity);
      node.disabled = Boolean(board) || !entity || isAdministrativeEndpoint(entity);
      if (active && !node.disabled) node.dataset.clearReady = 'true';
      else delete node.dataset.clearReady;
      const isNextStep = !node.disabled && !active && !endpoint && Boolean(otherEndpoint) && otherEndpoint.id !== entity?.id;
      node.setAttribute('aria-pressed', String(active));
      node.classList.toggle('v-endpoint-selected', active);
      node.classList.toggle('selected', active);
      node.classList.toggle('is-next-step', isNextStep);
      if (node.closest('[data-map-search-row]')) {
        node.textContent = active ? '✓' : shortPrefix;
      } else if (node.dataset.shortRole) {
        node.textContent = active ? `✓${node.dataset.shortRole}` : node.dataset.shortRole;
      } else {
        node.classList.add('lj-ep-slot');
        node.classList.toggle('is-ep-idle', idle);
        node.classList.toggle('is-ep-self', active);
        if (idle) {
          node.innerHTML = `<span class="lj-ep-verb"><span>${shortPrefix} · 设为${role}</span></span>`;
        } else {
          let verb, hint = '', who = '';
          if (active) {
            verb = `✓ 当前为${role}`;
            hint = '× 取消';
            who = endpoint.name || '';
          } else if (endpoint) {
            verb = entity ? `↻ 换此为${role}` : `当前${role}`;
            who = `现：${endpoint.name || ''}`;
          } else if (isNextStep) {
            verb = `● 设为${role} ←`;
            hint = '连线';
            who = `${isOriginBtn ? '至' : '自'}：${otherEndpoint?.name || ''}`;
          } else {
            verb = `${shortPrefix} · 待选${role}`;
            who = '请点选另一处地点';
          }
          const fullName = endpoint?.name || (isNextStep ? otherEndpoint?.name : '');
          const nameHint = !desktop && fullName ? ` title="${esc(fullName)}" data-lj-route-detail="hold"` : '';
          node.innerHTML = `<span class="lj-ep-verb"><span>${esc(verb)}</span>${hint ? `<em class="lj-ep-hint">${esc(hint)}</em>` : ''}</span><span class="lj-ep-who"${nameHint}>${esc(who)}</span>`;
        }
      }
      node.title = `${active ? `当前已是${role}，再次点击取消` : endpoint ? `将当前浏览地点替换为新${role}（原${role}：${endpoint.name}）` : isNextStep ? `下一步：将当前地点设为${role}` : `设为${role}`}${entity && !active ? `：${entity.name}` : ''}`;
    });
    if (!desktop && lastRouteIdle !== idle) {
      lastRouteIdle = idle;
      splitter?.refresh();
    }
    for(const host of $$('.lj-map-unified'))relatedSelection.refreshEndpoints(host);
    narrowRouteDetails?.sync();
    castTracking?.syncRoute();
  }
  const relatedSelection = createRelatedPanel({
    getRegionFilter:()=>visibility.regionFilter, mapUnifiedRows:!board, paintRowIcon:(canvas,entity,theme)=>paintEntityCircleIcon(canvas,entity,theme,pointTypeIndex(ui.engine.data)),
    getRouteEndpoints:()=>({origin:state.routeOrigin,destination:state.routeDestination,board:Boolean(board),isAdmin:isAdministrativeEndpoint}),
    showDetailButton:true,
    catalog, preferOwnChildren: !board, selectOnChildren: false, summaries: rows => bridge.session.ensureSummaries?.(rows),
    favoriteIds: () => effectiveFavoritePlaceIds(readPlaceState(bridge).livingJapanSettings, bridge.session?.engine?.data),
    summary: row => summarize(row, {selected:true}).text,
    mapListType: row => row.displayType || row.type || '',
    marksRevision: () => bridge.viewRevision,
    placeMarks: () => {
      const settings=readPlaceState(bridge).livingJapanSettings;
      const data=bridge.session.engine.data, ids=new Set(effectiveFavoritePlaceIds(settings,data));
      const index=bridge.placeReadingIndex;
      const hidden = new Set(settings?.hiddenPlaceIds);
      return row=>({favorite:isFavoritePlace(row,ids,data),hasContent:index.hasIndependentContent(row),
        hidden:Boolean(hidden.size && isHiddenPlace(row,hidden,data))});
    },
    escape: esc,
    redraw: () => { if (!dead) { renderRelated(); renderSummary(); splitter?.refresh(); } }, onError: error => ui.notify(error.message, 'error')
  });
  function dockCollapsed() {
    return Boolean(local.dockYielded && ui.layout !== 'desktop' || local.dockDetailLayout !== ui.layout &&
      (local.fullMapDock?.[ui.layout]?.collapsed ?? (ui.layout === 'desktop' && local.details === false)));
  }
  function setDockCollapsed(collapsed) {
    local.dockDetailLayout = null;
    local.dockYielded = false;
    if (ui.layout === 'desktop') local.details = !collapsed;
    local.fullMapDock ||= {};
    if (local.fullMapDock[ui.layout]?.collapsed !== collapsed) {
      local.fullMapDock[ui.layout] = {collapsed};
      bridge.store.update(data => {
        const prefs = data.livingJapanUIPreferences ||= {};
        (prefs.fullMapDock ||= {})[ui.layout] = {collapsed};
      }).catch(error => ui.notify(error.message,'error'));
    }
    renderSelection();
  }
  function renderRelated() {
    const list = desktop ? $('.related-list7') : $('#mapRelated');
    const drawer = desktop ? $('#mapFullRelated7') : $('#fullMapRelated');
    const opened = Boolean(local.full && local.fullRelatedOpen && !state.placeEditor?.picker);
    const directory = relatedSelection.directory(opened), total = directory?.total || 0;
    const control = $(desktop ? '#mapCompact7 [data-lj-map="details"]' : '#placeDock [data-lj-map="details"]');
    const countButton = !desktop && $('#placeDock [data-lj-map="dock-count"]');
    const returnFocus = !opened && drawer.contains(document.activeElement);
    if (local.full) list?.replaceChildren(); else relatedSelection.render(list);
    control.disabled = !total;
    control.textContent = total ? (directory.own ? '下辖 ' : '附近 ') + total + (desktop ? '' : ' ▾') : '目录';
    control.setAttribute('aria-expanded',String(opened));
    if (countButton) {
      // LJ-R30-DOCK-COUNT: the collapsed card keeps its current place while opening its directory.
      const subject = relatedSelection.directory(), count = subject?.total || 0;
      countButton.hidden = !(local.full && dockCollapsed() && current() && count);
      countButton.textContent = count ? String(count) : '';
      countButton.dataset.digits = String(Math.min(4, countButton.textContent.length));
      countButton.title = '查看' + (subject?.own ? '下辖 ' : '附近 ') + count + ' 处';
      countButton.setAttribute('aria-label',countButton.title);
      countButton.setAttribute('aria-expanded',String(opened));
    }
    drawer.hidden = !opened;
    if (desktop) {
      const hasSearch = Boolean(local.query.trim());
      const ownerName=current()?.name;
      const heading=drawer.querySelector('.map-compact-title');
      const name=ownerName || '当前地点';
      const nested=directory?.nested && ownerName;
      if (heading.textContent!==(nested?'当前 · '+name:name+' · 目录') || Boolean(heading.firstElementChild)!==Boolean(ownerName)) {
        const formatted=ownerName?'<span class="lj-directory-owner-name">'+esc(name)+'</span>':name;
        heading.innerHTML = nested?'当前 · '+formatted:formatted+' · 目录';
      }
      for (const tabs of $$('.lj-fullmap-tabs')) {
        tabs.hidden = !hasSearch;
        for (const tab of tabs.querySelectorAll('button')) {
          tab.setAttribute('aria-pressed',String(tab.dataset.mapSlot === (opened ? 'related' : 'search')));
          if (tab.dataset.mapSlot === 'related') tab.disabled = !total && !opened;
        }
      }
      $('#mapFullSearch7 .map-compact-title').hidden = hasSearch;
    }
    if (opened) {
      const host = desktop ? drawer.querySelector('[data-drawer-list]') : drawer;
      relatedSelection.render(host);
      if (!desktop) {
        const toolbar = host.querySelector?.('.lj-related-toolbar') || host;
        if (toolbar.insertAdjacentHTML && !toolbar.querySelector('[data-lj-map="close-related"]')) {
          toolbar.insertAdjacentHTML('beforeend','<button type="button" class="lj-drawer-close" data-lj-map="close-related" aria-label="关闭地点目录">×</button>');
        }
      }
    }
    if (returnFocus) {
      const target = !desktop && dockCollapsed() ? (countButton.hidden ? $('#dockToggle') : countButton) : control;
      if (!target.disabled) target.focus({preventScroll:true});
    }
    if (!desktop && bottomSheet) bottomSheet.watch(opened ? drawer : local.fullPickOpen ? surface.querySelector('.lj-map-pick-list') : null);
  }
  function renderSummary() {
    const preview = summarize(current(), {selected:true}).text;
    for (const node of $$('.side7 .sub7, #mapCompact7 .lj-selected-summary, #mainPlaceIntro, [data-map-dock-summary]')) {
      node.textContent = preview;
      node.hidden = !preview.trim() || (node.hasAttribute('data-map-dock-summary') && dockCollapsed());
    }
  }
  function renderSelection() {
    const entity = remember(current()); relatedSelection.select(entity, catalog.relatedDisplayRevision());
    if (local.query) for (const row of $$('[data-map-search-row]')) row.classList.toggle('is-active-search-row', row.dataset.mapSearchRow === entity?.id);
    parentSelection.select(entity, JSON.stringify([catalog.relatedDisplayRevision(), entity && parentContext(entity)]));
    const name = entity?.name || '未选地点', meta = placePathMarkup(entity), preview = summarize(entity, { selected: true });
    const placeSettings = entity && readPlaceState(bridge).livingJapanSettings;
    const favorite = entity && isFavoritePlace(entity, effectiveFavoritePlaceIds(placeSettings, ui.engine.data), ui.engine.data);
    const hasContent = Boolean(entity && bridge.placeReadingIndex?.hasIndependentContent?.(entity));
    if (desktop) {
      updatePath($('.side7 .eyebrow7'), meta); $('.side7 .eyebrow7').hidden = false; $('.side7 .sub7').textContent = preview.text; $('.side7 .sub7').hidden = !preview.text.trim();
      const compactCard = $('#mapCompact7');
      const expanded = !dockCollapsed();
      compactCard.dataset.collapsed = String(!expanded);
      updatePath(compactCard.querySelector('.lj-full-path'),meta);
      const compactSummary=compactCard.querySelector('.lj-selected-summary');
      compactSummary.textContent=preview.text;
      compactSummary.hidden=!expanded || !preview.text.trim();
      compactCard.querySelector('.lj-full-detail').hidden = !expanded;
      const fold = compactCard.querySelector('[data-lj-map="collapse-card"]');
      fold.textContent = expanded ? '收起 ▾' : '展开 ▴';
      fold.setAttribute('aria-expanded',String(expanded));
      fold.setAttribute('aria-label',expanded ? '收起地点卡片' : '展开地点卡片');

    } else {
      updatePath($('#mainPlaceKind'), meta); $('#mainPlaceKind').hidden = false; updatePath($('#dockPlaceMeta'), meta); $('#dockPlaceMeta').hidden = false; $('#mainPlaceIntro').textContent = preview.text; $('#mainPlaceIntro').hidden = !preview.text.trim(); $('[data-map-dock-summary]').textContent = preview.text;
      const dock = $('#placeDock'), expanded = !dockCollapsed();
      dock.dataset.collapsed = String(!expanded);
      const fold = $('#dockToggle');
      updateDockCornerMedal(dock.querySelector('[data-dock-corner-medal]'), !expanded && Boolean(entity), favorite, hasContent);
      fold.textContent = expanded ? '▾' : '展';
      fold.setAttribute('aria-expanded', String(expanded));
      fold.title = expanded ? '收起地点卡片' : '展开地点卡片';
      fold.setAttribute('aria-label', fold.title);
      dock.querySelector('.lj-dock-scroll').hidden = !expanded;
      dock.querySelector('[data-dock-hud]').hidden = expanded;
      $('[data-map-dock-summary]').hidden = !expanded || !preview.text.trim();
    }
    const hidden = Boolean(entity && isHiddenPlace(entity,placeSettings?.hiddenPlaceIds,ui.engine.data));
    $$('[data-map-title]').forEach(node => {
      node.classList.toggle('lj-map-hidden-place',hidden);
      node.classList.toggle('lj-title-favorite', Boolean(favorite));
      node.classList.toggle('lj-place-heading',Boolean(entity));
      if(node.textContent!==name)node.innerHTML=focusHeading(name);
      node.classList.toggle('is-placeholder-title', !entity);
      node.title = entity ? `${name} · 双击追加名称` : '点击地图上的地点或输入关键词搜索';
    });
    for(const button of $$('[data-lj-map="toggle-favorite"]')) updateFocusFavorite(button,entity,favorite,hasContent);
    $$('[data-lj-map="locate"],[data-lj-map="append"],[data-lj-map="locate-region"]').filter(node => !node.dataset.mapEntity).forEach(node => node.disabled = !entity);

    $$('[data-lj-map="locate-region"]').forEach(node => {
      if (node.textContent !== regionLabel) node.textContent = regionLabel;
    });

    syncProseButtons(entity);
    for (const card of $$('[data-map-search-focus]')) syncSearchFocus(card, entity);
    if (typeof renderCastMapPickBar === 'function') renderCastMapPickBar(entity);
    renderCastPositions(entity);
    ui.renderContextReturn?.();
    renderRelated(); renderRoute(); splitter?.refresh();
  }

  function isBindableCastPlace(entity) {
    return Boolean(
      entity &&
      entity.id &&
      entity.id !== 'admin:jp' &&
      !entity.isNavigation &&
      !entity.browseOnly &&
      !entity.isAdministrative &&
      entity.type !== '行政区'
    );
  }

  function ensureNarrowCastStrips() {
    if (desktop) return;
    const normalEndpoint = $('#mapFeed .endpoint');
    if (normalEndpoint && !$('#mapFeed [data-map-cast-strip]')) {
      normalEndpoint.insertAdjacentHTML('afterend', '<div class="lj-map-cast-strip lj-narrow-cast-strip" data-map-cast-strip hidden></div>');
    }
    const dockActions = $('#dockScroll #dockActions');
    if (dockActions && !$('#dockScroll [data-map-cast-strip]')) {
      dockActions.insertAdjacentHTML('afterend', '<div class="lj-map-cast-strip lj-dock-cast-strip" data-map-cast-strip hidden></div>');
    }
  }

  function renderCastMapPickBar(entity = current()) {
    surface.querySelector('[data-cast-map-picker]')?.remove();
    interactionViewport?.querySelector?.('[data-cast-map-picker]')?.remove();
    const pick = state.castPlacePick;
    if (!pick || state.placeEditor?.picker) return;
    // When the unified top .lj-context-return-bar is active in Focus Pick Mode, avoid covering the map canvas with a duplicate floating bar
    if (document.body?.dataset?.castFocusPick === 'place') return;
    const canBind = isBindableCastPlace(entity);
    const targetDesc = pick.slotLabel ? `「${pick.charName}」的${pick.slotLabel}` : `「${pick.charName}」`;
    const bar = document.createElement('div');
    bar.className = 'lj-cast-map-pick-bar';
    bar.dataset.castMapPicker = '';
    bar.innerHTML =
      `<div class="lj-cast-pick-copy" role="status">` +
        `<strong>正在为${esc(targetDesc)}选定位置</strong>` +
        `<span>${canBind ? `当前已选：<b>${esc(entity.name)}</b>` : '请在地图点选、从目录展开或搜索目标地点'}</span>` +
      `</div>` +
      `<div class="lj-cast-pick-btns">` +
        `<button type="button" class="lj-button" data-lj-map="cast-pick-cancel">取消</button>` +
        `<button type="button" class="lj-button primary" data-lj-map="cast-pick-confirm" ${canBind ? '' : 'disabled'}>${canBind ? `✓ 绑定「${esc(entity.name)}」` : '请先选地点'}</button>` +
      `</div>`;
    const host = !desktop && !local.full && interactionViewport ? interactionViewport : surface;
    host.append(bar);
  }

  function renderFocusCardCastStrip(entity = current()) {
    ensureNarrowCastStrips();
    const strips = $$('[data-map-cast-strip]');
    if (!strips.length) return;
    const pick = state.castPlacePick;
    const canBind = isBindableCastPlace(entity);
    if (state.placeEditor?.picker || !canBind || !pick) {
      for (const s of strips) { s.hidden = true; s.replaceChildren(); }
      return;
    }
    const targetLabel = pick.slotLabel ? `${pick.charName}（${pick.slotLabel}）` : pick.charName;
    const html =
      `<div class="lj-map-cast-pick-row">` +
        `<button type="button" class="lj-button primary lj-cast-card-bind-btn" data-lj-map="cast-pick-confirm">✓ 选定此地点给 ${esc(targetLabel)}</button>` +
        `<button type="button" class="lj-button" data-go="region">${jumpLabel('map','region','查看地区目录')}</button>` +
      `</div>`;
    for (const s of strips) { s.hidden = false; s.innerHTML = html; }
  }

  function renderCastPositions(entity = current()) {
    renderFocusCardCastStrip(entity);
    if (layoutActive) castTracking?.refresh();
  }

  async function jumpCastAnchor({ entityId, path, query }) {
    const ticket = focusIntent(entityId || null);
    const chat = bridge.castTracker?.getState?.()?.chatId;
    let found = entityId && (catalog.get?.(entityId) || await catalog.resolve?.(entityId));
    if (!found && (path || query)) {
      const match = await resolveCastPlacePath(path || query, { catalog, engine: ui.engine,
        mainScenePlace: bridge.castTracker?.getState?.()?.mainPlace || null });
      found = match?.placeEntity;
    }
    if (!focusCurrent(ticket) || chat !== bridge.castTracker?.getState?.()?.chatId) return;
    if (found) await choose(found, false, ticket, [], false, true);
    else ui.notify('当前已加载的地图资料中暂未找到该角色据点。');
  }
  function syncModeButtons() {
    const capital=!board && ['metro','11','12','13','14'].includes(String(local.regionCode));
    for (const button of $$('[data-map-mode]')) {
      const id=button.dataset.mapMode;
      const active=id===local.mode;
      button.classList.toggle('on',active);
      button.setAttribute('aria-pressed',String(active));
      const japanLabel=capital || (!board && id==='schem');
      button.title=(japanLabel ? CAPITAL_MODE_HELP : MODE_HELP)[id];
      const label=japanLabel ? CAPITAL_MODE_LABELS[id] : MODES.find(([mode])=>mode===id)?.[1];
      if (label && button.textContent!==label) button.textContent=label;
    }
  }
  function renderControls() {
    if (local.searchCategoryId) local.query=catalog.searchCategoryName?.(local.searchCategoryId) || local.query;
    for (const controls of $$(desktop ? '.zoom7' : '.zoom')) {
      if (!controls.querySelector('[data-lj-map="previous-view"]')) controls.insertAdjacentHTML('beforeend','<button type="button" hidden class="lj-nav-back-accent lj-map-view-back" data-lj-map="previous-view" aria-label="回上一视野" title="回上一视野"><span class="lj-back-icon" aria-hidden="true">↶</span><span class="lj-back-text">回上一视野</span></button>');
    }
    for (const controls of $$(desktop?'.density7':'.zoom')) {
      if(!controls.querySelector('[data-lj-map="reading-filter"]')) controls.insertAdjacentHTML(desktop?'beforeend':'afterbegin','<button type="button" data-lj-map="reading-filter" aria-pressed="false" aria-label="只看有稿" title="只看有稿：淡化无独立常驻正文与专属词条的点位（通用类型词条与单纯收藏不计入有稿）">有稿</button>');
    }
    $$(`[data-lj-map="reading-filter"]`).forEach(button=>button.setAttribute('aria-pressed',String(local.readingFilter===true)));
    const sel = current(), canQuickSave = Boolean(sel && !board && !isAdministrativeEndpoint(sel));
    syncModeButtons();
    $$('[data-map-region]').forEach(node => { if(board){ node.value=state.mapView?.mapId || (board.maps?.[0] && sheetId(board.maps[0])) || '';return; } if (node.options.length !== catalog.regions().length) node.innerHTML = regionOptions(); node.value = local.regionCode; });
    $$('[data-map-favorites]').forEach(host => host.innerHTML = favorites().map((item, index) => {
      if (item.hidden) return '';
      const filled = Boolean(item.entityId);
      const hint = filled
        ? `${item.displayName} · ${item.name || item.entityId}（${catalog.get(item.entityId)?'点击选择并定位':'待定位'}）`
        : canQuickSave
          ? `${item.displayName}（空槽 · 点击将当前「${sel.name}」就地存入）`
          : `${item.displayName}（空槽 · 点击前往设置选择常用地点）`;
      const currentFav = Boolean(filled && sel?.id && sel.id === item.entityId);
      const slotLabel = text => filled || canQuickSave ? text : jumpLabel('map','settings',text);
      return `<button type="button" class="${filled ? 'is-filled' : 'is-empty-fav'}${currentFav ? ' is-current-fav' : ''}" data-lj-map="favorite" data-map-favorite="${index}" data-compact-label="${slotLabel('常'+(index+1))}" title="${esc(hint)}"><span class="lj-fav-label">${formatFavLabel(slotLabel(item.displayName))}</span></button>`;
    }).join(''));
    const visibleHistory = local.history.map(row=>catalog.get(row.id)).filter(row=>row && !catalog.isPlaceHidden?.(row.id) && visibility.acceptsPlace(row));
    $$('[data-map-history]').forEach(host => {
      host.hidden = !visibleHistory.length || Boolean(local.query.trim());
      host.dataset.covered = String(Boolean(local.query.trim()));
      const entries = visibleHistory.slice(0,4).map(item => `<button type="button" data-lj-map="history" ${attr(item)} title="${esc(item.name)}"><span class="lj-quick-label">${esc(item.name)}</span></button>`);
      if (!desktop) while (entries.length < 4) entries.push('<span aria-hidden="true"></span>');
      host.innerHTML = entries.join('');
      if (host === delayedHistory) host.hidden = true;
      else if (firstHistoryPress && !host.hidden && host.offsetWidth) {
        const {x,y,until}=firstHistoryPress, remaining=until-performance.now();
        firstHistoryPress=null;
        const rect=host.getBoundingClientRect();
        if (remaining>0 && x>=rect.left && x<=rect.right && y>=rect.top && y<=rect.bottom) {
          // LJ-R29-HISTORY-PRESS: let the original canvas receive the second click under the first recent-place row.
          host.hidden=true; delayedHistory=host;
          setTimeout(()=>{
            delayedHistory=null;
            if (dead) return;
            host.hidden=!visibleHistory.length || Boolean(local.query.trim());
            if (layoutActive && host.offsetWidth) map?.paintLayout?.();
          },remaining);
        }
      }
    });
    $$('[data-map-query]').forEach(input => { if (input !== composingInput && input.value !== local.query) input.value = local.query; });
    $$('[data-lj-map="exit-search"]').forEach(node => {
      node.dataset.clearReady = String(Boolean(local.query));
      if (!node.classList.contains('map-compact-close') && !node.classList.contains('lj-search-exit7')) node.hidden = !local.query;
    });
  }
  function renderSearchResult({ entity, name, metaText }) {
    const nameClass = desktop ? 'map-search-name7' : 'search-result-name', metaTag = desktop ? 'small' : 'span';
    const content = `<button type="button" class="${nameClass}" data-lj-map="search-choose" ${attr(entity)}><i class="lj-search-number" aria-hidden="true"></i><span class="lj-search-copy"><b>${esc(name)}</b><${metaTag} class="lj-place-summary">${esc(metaText)}</${metaTag}></span></button>`;
    const count = Number(entity.childCount) || 0;
    const firstAction = count > 0
      ? action('search-children',count+'›',entity,`title="查看下辖（${count} 处）" aria-label="查看「${esc(name)}」下辖（${count} 处）"`)
      : desktop ? action('search-read','文',entity,`title="阅读「${esc(name)}」正文与词条"`) : '';
    const actions = firstAction
      + action('origin','起',entity,'aria-label="设为起点"')
      + action('destination','终',entity,'aria-label="设为终点"')
      + action('append','＋',entity,'aria-label="追加地点名称" title="追加地点名称"');
    return `<div class="${desktop ? 'map-search-row7' : 'search-result lj-compact-search-row'}" data-map-search-row="${esc(entity.id)}" data-child-count="${count}">${content}<div class="${desktop ? 'result-actions7 map-search-actions7 lj-result-actions' : 'lj-inline-search-actions'}">${actions}</div></div>`;
  }
  function schoolTierBadge(categoryId) {
    if (categoryId === 'IN_C000509') return ['elem', '小'];
    if (categoryId === 'IN_C000517') return ['mid', '中'];
    if (categoryId === 'IN_C000539') return ['univ', '大'];
    return null;
  }
  function renderCategoryStrip(strip, spec) {
    renderPlaceCategoryStrip(strip, spec, local.searchCategoryId, (item,label) => {
      const tier = schoolTierBadge(item.id);
      const badge = tier ? `<i class="lj-school-tier-dot" data-school-tier="${tier[0]}" aria-hidden="true">${tier[1]}</i>` : '';
      return `<button type="button" class="lj-button" data-lj-map="search-category" data-category-id="${esc(item.id)}" data-category-name="${esc(item.name)}"${tier ? ` data-school-tier="${tier[0]}"` : ''}>${badge}${esc(label)}</button>`;
    });
  }
  function syncSearchTapHints() {
    const tap=local.lastSearchTap;
    const show=!desktop && tap && tap.navEpoch===(local.userNavEpoch||0) && Date.now()-tap.at<=2500;
    for(const summary of $$('.lj-search-summary')) {
      const hint=summary.querySelector('.lj-search-reclick-hint');
      if(!show && hint) summary.textContent=summary.firstElementChild.textContent;
      else if(show && !hint) {
        const counts=document.createElement('span');
        counts.textContent=summary.textContent;summary.replaceChildren(counts);
        summary.insertAdjacentHTML('beforeend','<small class="lj-search-reclick-hint"> · 再点开卡</small>');
      }
    }
  }
  function focusPlaceHeading() {
    const heading=local.full ? $(desktop?'#mapCompact7 [data-map-title]':'#dockPlaceName') : $(desktop?'.side7 [data-map-title]':'#mainPlaceName');
    const locate=local.full ? $(desktop?'#mapCompact7 .lj-search-pin':'#dockPlaceLocate') : $(desktop?'.side7 [data-current-map-locate]':'#mainPlaceLocate');
    const target=[heading,locate].find(node=>node && !node.disabled && node.getClientRects().length);
    if (target===heading && heading) heading.tabIndex=-1;
    target?.focus();
  }
  async function openEntityFocusCard(entity,expand=false,areaVisit=false,focusTitle=false) {
    if (!entity || state.placeEditor?.picker) return false;
    if (!(await choose(entity,false,focusIntent(entity.id),[],false,true,areaVisit))) return false;
    local.lastSearchTap=null;
    if(local.full) {
      local.dockDetailLayout = expand ? ui.layout : null;
      setFullMapOverlay(expand?'card':'none');
    } else if(local.query.trim()) {
      local.normalSearchSuspended=true;
    }
    renderSelection();renderSearch();
    if (focusTitle) {
      focusPlaceHeading();
    } else {
      const focusTarget=local.full ? $(desktop?'#mapCompact7 [data-lj-map="collapse-card"]':'#dockToggle') :
        $('[data-map-resume-bar]:not([hidden]) [data-lj-map="resume-search"]');
      focusTarget?.focus({preventScroll:true});
    }
    return true;
  }
  function invalidateSearch() {
    if (timer !== null) clearTimeout(timer); timer = null; ++searchEpoch; ++searchPageRequest;
    Promise.resolve(catalog.cancelSearch?.(searchScope)).catch(error => { if (!dead) ui.notify(error.message, 'error'); });
    searchState = { query: '', queryId: null, result: null, progress: null, busy: false, paging: false, counts: {} };
    recenterButton.hidden = true;
    map?.setHoveredSearchEntity?.(null);
    map?.setSearchResults([]);
  }
  // LJ-R11-MAP-SEARCH-CLEANUP: each layout reconciles its own markers and search session with the shared map controls.
  function ensureSearchCleared() {
    if (!local.query.trim() && (timer !== null || searchState.query || searchState.result || searchState.busy ||
        searchState.paging || !recenterButton.hidden || map?.hasSearchResults?.())) {
      invalidateSearch();
      return true;
    }
    return false;
  }
  function clearSearch() {
    if (local.query || renderedQuery) setQuery('');
    else ensureSearchCleared();
  }
  function matchesSearch(query, regionCode, categoryId) {
    return local.query.trim() === query && (board ? local.regionCode : '00') === regionCode && (local.searchCategoryId || '') === categoryId && searchState.rankVersion===catalog.rankingRevision?.() && searchState.regionFilter === visibility.regionFilter;
  }
  function reconcileSearch() {
    if (layoutActive && !dead && local.query.trim() && timer === null && !composingInput && !regionLoading &&
        !matchesSearch(searchState.query, searchState.regionCode, searchState.categoryId)) {
      invalidateSearch();
      return search();
    }
    renderSearch();
  }
  function searchRegionSummary(found, regionCounts) {
    const labels = new Map(catalog.regions().map(region => [String(region.code), region.name || region.label || region.nameJa || String(region.code)]));
    const regions = Object.entries(regionCounts).filter(([, count]) => count > 0).sort(([left], [right]) => left.localeCompare(right));
    return [`已搜到 ${found}`, ...regions.map(([code, count]) => `${code === '00' ? '其他' : (labels.get(code) || code).replace(/[都府县県]$/, '')}${count}`)].join(' · ');
  }
  // LJ-R12-SEARCH-FOCUS: the selected card shares the map selection and sits outside the scrolling result list.
  function syncSearchFocus(card, entity) {
    if (!card) return;
    card.hidden = !entity || local.searchFocusId !== entity.id;
    if (card.hidden) return;
    if (!card.firstElementChild) {
      card.innerHTML = `<div class="lj-search-focus-head"><strong></strong><button type="button" class="lj-focus-favorite" data-lj-map="toggle-favorite"></button><button type="button" data-lj-map="collapse-search-focus" aria-label="收起卡片">收起卡片 ▴</button></div>
        <div class="lj-search-focus-actions">${action('read','阅读正文')}${action('locate-region',regionLabel)}${action('append','＋追加')}</div>
        <div class="lj-search-focus-route">${action('origin','设为起点')}${action('swap-route','⇄',null,'aria-label="互换起终点" title="互换起终点"')}${action('destination','设为终点')}</div>`;
    }
    card.querySelector('strong').textContent = entity.name;
    const data = ui.engine.data, settings = readPlaceState(bridge).livingJapanSettings;
    updateFocusFavorite(card.querySelector('[data-lj-map="toggle-favorite"]'), entity,
      isFavoritePlace(entity, effectiveFavoritePlaceIds(settings, data), data), bridge.placeReadingIndex.hasIndependentContent(entity));
    const read = card.querySelector('[data-lj-map="read"]'), info = proseButtonState(entity);
    setReadButton(read, info);
    card.querySelector('[data-lj-map="locate-region"]').textContent = regionLabel;
    for (const button of card.querySelectorAll('[data-lj-map="origin"],[data-lj-map="destination"]')) button.disabled = Boolean(board) || isAdministrativeEndpoint(entity);
  }
  function renderSearchRows(host, list, items, page, empty) {
    const key = `${searchEpoch}:${page}`;
    let rendered = renderedSearchRows.get(host);
    if (!rendered || rendered.key !== key) {
      list.innerHTML = ''; rendered = { key, rows: new Map(), empty: '' }; renderedSearchRows.set(host, rendered);
    }
    const favoriteIds=effectiveFavoritePlaceIds(readPlaceState(bridge).livingJapanSettings,ui.engine.data);
    const indexOfReading=bridge.placeReadingIndex;
    const selectedId = current()?.id;
    const visibleIds = new Set(items.map(item => item.id));
    for (const [id,row] of rendered.rows) if (!visibleIds.has(id)) { row.remove();rendered.rows.delete(id); }
    if (!items.length) {
      if (!rendered.rows.size && rendered.empty !== empty) { list.innerHTML = `<div class="search-empty">${empty}</div>`; rendered.empty = empty; }
      return;
    }
    if (!rendered.rows.size) list.innerHTML = '';
    rendered.empty = '';
    items.forEach((item, index) => {
      let row = rendered.rows.get(item.id);
      if (row && Number(row.dataset?.childCount || 0) !== Number(item.entity.childCount || 0)) {
        row.remove(); row = null;
      }
      if (!row) {
        list.insertAdjacentHTML('beforeend', renderSearchResult(item));
        row = list.lastElementChild; rendered.rows.set(item.id, row);
      }
      if (list.children[index] !== row) list.insertBefore(row,list.children[index] || null);
      row.classList.toggle('is-active-search-row', item.id === selectedId);
      const name = row.querySelector('b'), meta = row.querySelector('.lj-place-summary'), number = row.querySelector('.lj-search-number');
      name.classList.add('lj-place-heading');
      if (name.textContent !== item.name) name.textContent = item.name;
      const favorite = isFavoritePlace(item.entity, favoriteIds, ui.engine.data);
      const hasContent = Boolean(indexOfReading?.hasIndependentContent?.(item.entity));
      const numberKey = [index + 1, favorite, hasContent].join('/');
      if (number.dataset.markKey !== numberKey) {
        number.innerHTML = searchNumber(index + 1, favorite, hasContent);
        number.dataset.markKey = numberKey;
      }
      const metadata=searchMetadata(item.type,[item.entity.unassigned ? '未分区' : '',item.metaText].filter(Boolean).join(' · '));
      if (meta.dataset.readingMeta!==metadata) { meta.innerHTML=metadata; meta.dataset.readingMeta=metadata; }
      const pin = row.querySelector('[data-lj-map="locate"]');
      if (pin) {
        pin.disabled = (board || item.entity.type !== '行政区') && !map?.hasAnchor(item.entity);
        pin.setAttribute('aria-label', `只定位${item.name}`);
      }
      const picking=Boolean(ui.state?.placeEditor?.picker);
      const children=row.querySelector('[data-lj-map="search-children"]');
      if (children) children.disabled=picking;
      const read=row.querySelector('[data-lj-map="search-read"]');
      if (read) {
        read.disabled=picking;
        read.title=picking?'选择坐标时只定位地点':`阅读「${item.name}」正文与词条`;
      }
      row.querySelector('[data-lj-map="search-choose"]').title = item.name +
        (picking?'（点击定位，以此选择坐标）':'（单击定位 · 再点直接打开卡片）');
    });
  }
  function renderSearch() {
    const active = Boolean(local.query.trim());
    const showingSearchPanel = active && !local.normalSearchSuspended;
    if (!active) ensureSearchCleared();
    const result = searchState.result, progress = searchState.progress || {}, complete = result?.complete === true;
    const found = complete ? result.total : progress.matched ?? result?.matchedSoFar ?? 0;
    const regionCounts = progress.regionCounts ?? result?.regionCounts ?? {}, summaryText = searchRegionSummary(found, regionCounts), sameQuery = renderedQuery === local.query;
    const located = progress.located ?? result?.located ?? 0, near = progress.near ?? result?.near ?? 0;
    const outside = progress.outside ?? result?.outside ?? Math.max(0, located - near), page = result?.page || 0, pages = result?.pages;
    const items = result?.items || [], models = items.map(item => createSearchResultItem(item.entity || item));
    const busy = searchState.busy || searchState.paging;
    const empty = !complete ? (searchState.error ? '搜索未完成，请重试' : '正在搜索…')
      : result.viewOnly ? '当前视野内没有匹配的地点'
      : board && local.searchCategoryId ? '这个地区没有该分类的地点' : '没有匹配的地点';
    const markup = () => `<div class="lj-search-category-strip" data-map-category-options></div><div class="lj-search-status" role="status"><span class="lj-search-summary"></span><i class="lj-search-busy" aria-label="正在搜索"></i><button type="button" class="lj-feed-search-exit" data-lj-map="exit-search">× 退出</button></div><div class="lj-search-list" data-map-search-list></div><div class="lj-search-pages">${mapPagerMarkup({extra:'<button type="button" data-lj-map="search-fit" title="总览本页" aria-label="总览本页">总</button>'})}</div>`;
    const audit = { query: searchState.query || local.query.trim(), queryId: searchState.queryId, total: complete ? result.total : null, matchedSoFar: found, located, unlocated: progress.unlocated ?? result?.unlocated ?? null, boundaryCount: progress.boundaryCount ?? result?.boundaryCount ?? 0, near, outside, page, pages: pages ?? null, pageSize: result?.pageSize || 40, complete, busy, scope: result?.region || searchState.regionCode || local.regionCode,
      priorityBounds: result?.priorityBounds ?? searchState.priorityBounds ?? null, regionCounts, sourceCounts: progress.sourceCounts ?? result?.sourceCounts ?? {}, reusedCache: Boolean(result?.reusedCache), scanned: progress.scanned ?? result?.scanned ?? 0, scanMs: result?.scanMs ?? null, priorityMs: result?.priorityMs ?? null,
      phase: progress.phase ?? result?.phase ?? null, requestVersion: result?.requestVersion ?? searchState.requestVersion ?? null, firstResultMs: progress.firstResultMs ?? result?.firstResultMs ?? null, counts: searchState.counts };
    const openedLists=[];
    $$('[data-map-results]').forEach(host => {
      const fullResults = desktop ? host.closest('#mapFullSearch7') : host.closest('#fullMapCanvas');
      const hostVisible = active && (fullResults
        ? local.full && (local.fullSearchOpen || state.placeEditor?.picker)
        : !local.full && showingSearchPanel);
      const previous = host.querySelector('[data-map-search-list]');
      const scrollHost = (desktop ? 'desktop' : 'narrow') + (fullResults ? '-full' : '-normal');
      const scrollKey = [searchEpoch,local.query,searchState.regionCode || local.regionCode,local.searchCategoryId,page].join('/');
      const saved = local.searchListScroll?.[scrollHost];
      const top = previous && host.dataset.scrollKey === scrollKey ? previous.scrollTop : saved?.key === scrollKey ? saved.top : 0;
      const summaryLeft = sameQuery ? host.querySelector('.lj-search-summary')?.scrollLeft || 0 : 0;
      host.classList.add('lj-map-search-results'); host.hidden = !hostVisible;
      host.setAttribute('aria-busy', String(busy)); host.dataset.searchAudit = JSON.stringify(audit);
      if (!hostVisible) {
        closeMapPager(host);
        if (previous && host.dataset.scrollKey === scrollKey && top) {
          (local.searchListScroll ||= {})[scrollHost] = {key:scrollKey,top};
        }
        host.replaceChildren(); renderedSearchRows.delete(host); return;
      }
      host.dataset.scrollKey = scrollKey;
      if (!previous) {
        host.innerHTML = markup();
        const list = host.querySelector('[data-map-search-list]');
        list.addEventListener('scroll', () => {
          if (list.isConnected && !host.hidden) (local.searchListScroll ||= {})[scrollHost] = {key:host.dataset.scrollKey,top:list.scrollTop};
        },{passive:true});
      }
      const options = host.querySelector('[data-map-category-options]');
      if (options) {
        const spec = local.searchCategoryId ? [{id:'',name:local.query.trim()}] : (catalog.searchCategories?.(local.query.trim()) || []).filter(item=>visibility.acceptsPlace({typeId:item.id}));
        renderCategoryStrip(options,spec);
      }
      const list = host.querySelector('[data-map-search-list]'); renderSearchRows(host, list, models, page, empty);
      if(previous) list.scrollTop=top;
      else openedLists.push({list,top});
      const status = host.querySelector('.lj-search-status'); status.hidden = desktop && host.id === 'searchResults7';
      const summary = status.querySelector('.lj-search-summary'); summary.textContent = (local.searchCategoryId ? '分类 · '+local.query+'　' : '') + summaryText; summary.scrollLeft = summaryLeft;
      host.querySelector('.lj-search-busy').hidden = !busy;
      const feedExit = host.querySelector('.lj-feed-search-exit');
      if (feedExit) feedExit.hidden = host.id !== 'mapFeedSearch';
      const footer=host.querySelector('.lj-search-pages');
      footer.hidden=!items.length && !(pages>1);
      bindMapPager(footer,host,{page:page+1,pages:pages || 1,busy:!complete || searchState.paging,onPage:n=>run(()=>searchPage(n,true))});
      host.querySelector('[data-lj-map="search-fit"]').disabled = !items.length;
    });
    renderedQuery = local.query;
    if (desktop) {
      $('#work7').classList.toggle('searching', showingSearchPanel); $('#work7').classList.toggle('searching7', showingSearchPanel);
      $('.side7 .search-view7').style.display = showingSearchPanel ? 'flex' : 'none'; $('.side7 .detail7').hidden = showingSearchPanel;
      if(sideRailButton){
        const sideActions=$(showingSearchPanel?'.side7 .search-title7':'.side7 .route-set7');
        if (sideRailButton.parentElement !== sideActions) sideActions.append(sideRailButton);
      }
      const count = $('#searchCount7');
      if (!count.querySelector('.lj-search-summary')) count.innerHTML = '<span class="lj-search-summary"></span><i class="lj-search-busy" aria-label="正在搜索"></i>';
      const summary = count.querySelector('.lj-search-summary'), summaryLeft = sameQuery ? summary.scrollLeft : 0;
      summary.textContent = (local.searchCategoryId ? '分类 · '+local.query+'　' : '') + summaryText; summary.scrollLeft = summaryLeft; count.querySelector('.lj-search-busy').hidden = !busy;
      $('#mapFullSearch7').hidden = !local.full || !active || !(local.fullSearchOpen || state.placeEditor?.picker);
      for(const label of $$('.lj-fullmap-tabs [data-map-search-count]')) label.textContent=String(found);
      const closeSearch=$('#mapFullSearch7 [data-lj-map="close-full-search"]');
      if(closeSearch) closeSearch.disabled=Boolean(state.placeEditor?.picker);
      if (local.full && !sameQuery) renderRelated();
      syncDesktopRouteHost();
    } else {
      const feed = $('#mapFeed');
      const normalSearching = showingSearchPanel && !local.full;
      const wasSearching = feed?.classList.contains('is-searching');
      feed?.classList.toggle('is-searching', normalSearching);
      if (wasSearching !== normalSearching) splitter?.refresh();
    }
    const returnBar = $('[data-map-resume-bar]');
    if (returnBar) {
      returnBar.hidden = !active || !local.normalSearchSuspended || local.full;
      if (!returnBar.hidden) returnBar.firstElementChild.textContent = `← 返回「${local.query}」搜索结果`;
    }
    // Returning from a yielded directory changes the full-map search viewport immediately.
    if (openedLists.length && local.full && !desktop) bottomSheet?.refresh();
    for(const {list,top} of openedLists) list.scrollTop=top;
    if(openedLists.length && models.length) renderRoute();
    if (local.lastSearchTap) syncSearchTapHints();
    if (!board) {
      if (result?.priorityBounds) syncSearchRecenter();
      positionRecenterButton();
    }
  }
  function searchPanelMode() {
    return !local.full ? 'normal' : local.fullSearchOpen ? 'search' : local.fullRelatedOpen ? 'related' : 'map';
  }
  function syncSearchRecenter() {
    for (const button of $$('[data-lj-map="previous-view"]')) button.hidden = !state.mapView?.canReturnView;
    if (board || !map || !searchState.result?.complete || searchState.busy || searchState.paging) {
      recenterButton.hidden = true;
      return;
    }
    const show = searchState.panelMode !== searchPanelMode() || shouldRecenterSearch(searchState.result, map.getSearchBounds());
    const wasHidden = recenterButton.hidden;
    recenterButton.hidden = !show;
    if (show && wasHidden) positionRecenterButton();
    if (show && !recenterPlacementPending) {
      recenterPlacementPending = true;
      queueMicrotask(() => requestAnimationFrame(() => {
        recenterPlacementPending = false;
        if (!dead && !recenterButton.hidden) positionRecenterButton();
      }));
    }
  }
  function positionRecenterButton() {
    const host = hosts[Number(!desktop && local.full)];
    if (!desktop) {
      const status = local.full && !recenterButton.hidden && host.querySelector('[data-map-results]:not([hidden]) .lj-search-status');
      const target = status || host;
      if (recenterButton.parentElement !== target) target.append(recenterButton);
      if (status || recenterButton.hidden) return;
      const hostTop = host.getBoundingClientRect().top;
      const crumb = surface.querySelector('.lj-map-breadcrumb:not([hidden])');
      const control = crumb?.getClientRects().length ? crumb : host.querySelector('.search');
      recenterButton.style.top = Math.ceil(control.getBoundingClientRect().bottom - hostTop + 3) + 'px';
      return;
    }
    const fullStatus=local.full && local.fullSearchOpen && !recenterButton.hidden && $('#mapFullSearch7:not([hidden]) .lj-search-status');
    const target=fullStatus || host;
    if(recenterButton.parentElement!==target) target.append(recenterButton);
    if(fullStatus) return;
    if (recenterButton.hidden) return;
    const box = host.getBoundingClientRect();
    const edge = desktop && !local.full ? $('.side7').getBoundingClientRect().left : box.right;
    const center = (box.left + Math.min(box.right, edge)) / 2;
    const half = recenterButton.offsetWidth / 2;
    let top = box.top + 8;
    const obstacles = $$('.search7,.search-float>.search,.search-float>[data-map-results],.lj-map-breadcrumb,.lj-area-breadcrumb').map(node => ({
      rect:node.getBoundingClientRect(), crumb:node.matches('.lj-map-breadcrumb,.lj-area-breadcrumb'),
    })).filter(({rect}) => rect.width && rect.left < center + half && rect.right > center - half).sort((a,b) => a.rect.top - b.rect.top);
    for (const {rect,crumb} of obstacles) {
      if (rect.bottom > top && (rect.top < top + recenterButton.offsetHeight || crumb && rect.top < box.top + 120)) top = rect.bottom + 4;
    }
    recenterButton.style.left = (center - box.left) + 'px';
    recenterButton.style.top = (top - box.top) + 'px';
  }
  function acceptSearchResult(result, counts = {}) {
    searchState.queryId = result.queryId; searchState.result = result; searchState.progress = null;
    searchState.busy = !result.complete; searchState.paging = false; searchState.error = false; searchState.counts = counts;
    const entities = (result.items || []).map(item => remember(item.entity || item));
    map?.setSearchResults(entities, `${searchEpoch}:${result.page ?? 0}`); renderSearch(); renderRoute();
    if (result.complete && searchState.returnPosition) {
      const {page,top} = searchState.returnPosition;
      const target = Math.min(page,Math.max(0,(result.pages || 1)-1));
      if (target !== (result.page || 0)) run(() => searchPage(target + 1,true));
      else {
        delete searchState.returnPosition;
        const list = $('#mapFeed [data-map-search-list]');
        if (list) list.scrollTop = top;
      }
    }
  }
  function searchViewport() {
    return interactionViewport && !local.full ? interactionViewport : surface;
  }
  function currentSearchWindow(bounds) {
    return mapSearchWindow(searchViewport(),bounds,map.getPointVisibility());
  }
  async function search(priorityBounds = null, viewWindow = null) {
    if (timer !== null) clearTimeout(timer); timer = null;
    const epoch = searchEpoch, query = local.query.trim();
    if (!query || composingInput || dead) { renderSearch(); return; }
    const regionCode = board ? local.regionCode : '00', categoryId = local.searchCategoryId || '';
    const current = () => layoutActive && !dead && epoch === searchEpoch && matchesSearch(query, regionCode, categoryId);
    Object.assign(searchState,{query, regionCode, categoryId, regionFilter:visibility.regionFilter, rankVersion:catalog.rankingRevision?.(), busy:true, error:false});
    if (!priorityBounds) renderSearch();
    try { await ensureMap(); if (!priorityBounds) while (regionLoading) await regionLoading; }
    catch (error) { if (!current()) return; searchState.busy = false; searchState.error = true; renderSearch(); throw error; }
    if (!current()) return;
    searchState.priorityBounds = priorityBounds || map.getSearchBounds();
    searchState.viewWindow = board ? null : viewWindow || currentSearchWindow(searchState.priorityBounds);
    searchState.panelMode = board ? null : searchPanelMode();
    const started = await catalog.startMapSearch(query, { categoryId, regionCode, regionFilter:visibility.regionFilter, priorityBounds: searchState.priorityBounds,
      ...(!board && {viewWindow:searchState.viewWindow}), requestScope: searchScope, pageSize: 40,
      onUpdate(event) {
        if (!current() || searchState.queryId && searchState.queryId !== event.queryId) return;
        searchState.queryId = event.queryId; searchState.requestVersion = event.requestVersion; searchState.counts = event.counts || {};
        if (event.type === 'first' || event.type === 'complete') acceptSearchResult(event.result, event.counts);
        else if (event.type === 'progress') { searchState.progress = event.result; renderSearch(); }
        else if (event.type === 'error' || event.type === 'aborted') { searchState.busy = false; searchState.error = true; renderSearch(); if (event.type === 'error') ui.notify(event.result.message, 'error'); }
      },
    }).catch(error => { if (!current()) return null; searchState.busy = false; searchState.error = true; renderSearch(); throw error; });
    if (current() && started && !started.cancelled) { searchState.queryId = started.queryId; searchState.requestVersion = started.requestVersion; }
  }
  async function searchPage(change, absolute = false) {
    const result = searchState.result; if (!result?.complete || searchState.busy || searchState.paging) return;
    const nextPage = Math.max(0, Math.min(result.pages - 1, absolute ? Math.trunc(Number(change) || 1) - 1 : result.page + change));
    if (absolute) $$('[data-map-search-page]').forEach(input => input.value = String(nextPage + 1));
    if (nextPage === result.page) { renderSearch(); return; }
    const epoch = searchEpoch, queryId = searchState.queryId, ticket = ++searchPageRequest;
    searchState.paging = true; searchState.requestedPage = nextPage;
    recenterButton.hidden = true; map?.setHoveredSearchEntity?.(null); renderSearch();
    try {
      const next = await catalog.mapSearchPage(queryId, { page: nextPage, pageSize: 40 });
      if (epoch !== searchEpoch || ticket !== searchPageRequest || queryId !== searchState.queryId || dead || !layoutActive ||
          !matchesSearch(searchState.query,searchState.regionCode,searchState.categoryId)) return;
      renderedQuery = ''; acceptSearchResult(next, next.counts || searchState.counts);
    } catch (error) { if (epoch === searchEpoch && ticket === searchPageRequest && queryId === searchState.queryId && !dead) { searchState.paging = false; renderSearch(); throw error; } }
  }
  function setQuery(value) {
    local.normalSearchSuspended = false;
    local.lastSearchTap = null;
    if (value !== local.query) local.searchFocusId = null;
    if (!String(value || '').trim()) {
      local.searchCategoryId = ''; local.query = '';
      if (local.full && local.fullSearchOpen) setFullMapOverlay('none');
      ensureSearchCleared(); renderControls(); renderSearch();
      return;
    }
    if (local.query === value && timer !== null) return;
    local.searchCategoryId = ''; local.query = value; invalidateSearch(); searchState.busy = Boolean(value.trim()); renderControls(); renderSearch();
    if (value.trim()) timer = setTimeout(() => { timer = null; run(search); }, 400);
  }
  async function setRegion(code) {
    focusIntent();
    const availability=catalog.availability?.(code); if(availability?.available===false) { await bridge.openPackages({focusId:availability.packageId}); renderControls(); return; }
    const request = ++regionRequest, current = () => request === regionRequest && !dead;
    if(!map) { local.regionCode=code;mounting=null; }
    const loading = regionLoading = (async () => {
      await ensureMap();
      if (!current()) return false;
      const result = await map.setRegion(code);
      if (!current() || result === null) return false;
      const view = map.getView();
      state.regionCode = local.regionCode = view.regionCode || String(code);
      state.mapView = view;
      renderControls();
      return true;
    })();
    try { if (await loading && current()) syncSearchRecenter(); }
    catch (error) { if (current()) throw error; }
    finally { if (regionLoading === loading) regionLoading = null; }
  }
  async function clearSelection() {
    if (state.placeEditor?.picker) { map?.syncSelection(current()); return false; }
    const ticket = focusIntent();
    if (!(await ui.reader.close())) { if (focusCurrent(ticket)) map?.syncSelection(current()); return false; }
    if (!focusCurrent(ticket)) return false;
    await ui.selectEntity(null);
    state.selected = null; state.selectedId = null; local.parentContext = null;
    renderSelection(); map?.syncSelection(null);
    dismissContextLivingOutline();
    if (map) state.mapView = map.getView();
    renderControls(); return true;
  }
  async function choose(entity, clear = false, ticket = focusIntent(entity?.id), pathIds = [], searchFocus = false, locateSelection = searchFocus, areaVisit = false) {
    if (!entity || !visibility.acceptsPlace(entity) || !(await ui.reader.close()) || !focusCurrent(ticket)) return false;
    if (clear) setQuery('');
    remember(entity); local.history = [entity, ...local.history.filter(item => item.id !== entity.id)].slice(0, 4);
    local.searchFocusId = searchFocus ? entity.id : null;
    await ui.selectEntity(entity, { locate: locateSelection, animate: locateSelection, pathIds, ...(areaVisit && {areaVisit}) }, ticket);
    renderControls(); return focusCurrent(ticket);
  }
  async function select(entity, options = {}) {
    const ticket = options.focusTicket ?? focusIntent(entity?.id);
    local.dockDetailLayout = null;
    local.parentContext = options.pathIds?.length ? {id:entity.id, pathIds:options.pathIds} : null;
    const handoff = options.showMap && local.full && local.normalMapReturn;
    if (handoff) {
      Object.assign(handoff,{selectedId:entity?.id || null,parentContext:local.parentContext,directory:null,
        query:'',category:'',focus:null,suspended:false,searchPage:0,searchTop:0,feedTop:0,
        region:local.regionCode,bounds:null,mapView:null});
      normalMapCache = {saved:handoff,subject:entity,search:{}};
    }
    remember(entity); renderSelection(); await ensureMap();
    if (!focusCurrent(ticket)) return;
    map.syncSelection(entity);
    if (entity && !(typeof isLivingArea === 'function' && isLivingArea(entity)) && typeof dismissContextLivingOutline === 'function') dismissContextLivingOutline();
    map.onLivingAreaSelection?.();
    if (options.locate === true && (!entity.unassigned || map.hasAnchor(entity))) {
      await locate(entity, ticket, true, options.animate === true, options.areaVisit === true);
    }
    if (!focusCurrent(ticket)) return;
    state.mapView = map.getView(); local.mode = state.mapView.mode; renderControls();
  }
  async function locate(entity, ticket = focusIntent(entity?.id), showAreaOutline = true, animate = false, areaVisit = false) {
    if (!entity || !visibility.acceptsPlace(entity)) return; await ensureMap();
    if (!focusCurrent(ticket)) return;
    if (!map.hasAnchor(entity) && (board || entity.type !== '行政区')) { ui.notify('此地点暂无可定位坐标'); return; }
    desktopPointFocus = desktop && !state.placeEditor?.picker && !isLivingArea(entity) && !isAdministrativeEndpoint(entity)
      ? {entity,ticket} : null;
    const pointViewportRatio = desktopPointFocus && !local.full
      ? desktopPointViewportRatio(board ? surface.querySelector('.lj-board-viewport') : surface, $('#work7 .side7')) : null;
    const result = await map.locate(entity, { showAreaOutline, animate, areaVisit, pointViewportRatio, isCurrent: () => focusCurrent(ticket) });
    if (!focusCurrent(ticket)) return;
    if (showAreaOutline && result === 'area-anchor') ui.notify('此生活带暂无轮廓，已定位到现有参考点附近');
    if (result === 'admin-reference') ui.notify('已定位到辖区参考位置，此行政区暂无完整边界');
    if (result === 'area-point') ui.notify('此街区按点定位，没有单独轮廓');
    if (result === 'no-area-location') ui.notify(showAreaOutline ? '此生活带暂无轮廓或可用定位点' : '此生活带尚无可用定位点');
    state.regionCode = map.getView().regionCode; state.mapView = map.getView(); local.mode = state.mapView.mode; renderControls();
  }
  const routeChat = () => String(bridge.castTracker?.getState?.()?.chatId || bridge.context?.chatId || '');
  function rosterPlan() {
    const chat = routeChat();
    if (state.castDeparture?.chat !== chat) state.castDeparture = createCastRoutePlan(chat);
    return state.castDeparture;
  }
  const castMapId = board?.id || 'japan';
  const castRouteRefresh = createRouteRefresh({
    getState:rosterPlan, getLatest:entity=>entity, loadService:transitService, prepareEndpoint:entity=>resolveRouteEntity(entity,catalog),
    networkVersion:()=>{
      const plan=rosterPlan();
      return [plan.chat,plan.originActor?.boardId,plan.destinationActor?.boardId,geo2TransitVersion(bridge.fetcher),railKey,
        [plan.routeOrigin,plan.routeDestination].some(entity=>entity && !physicalRouteCoordinates(entity)) ? bridge.viewRevision : null];
    },
    canEstimate:(origin,destination)=>{
      const plan=rosterPlan();
      return !board && origin.id!==destination.id && plan.originActor?.boardId==='japan' && plan.destinationActor?.boardId==='japan';
    },
    onChange:()=>castTracking?.syncRoute(),
  });
  function syncCastRoute() {
    const pending=castRouteRefresh.refresh();
    castTracking?.syncRoute();
    return pending;
  }
  function updateCastRows(rows, chat) {
    if (String(chat || '') !== routeChat()) return;
    reconcileCastRouteActors(rosterPlan(),rows,castMapId);
    return syncCastRoute();
  }
  function castEndpoint(kind,row) {
    selectCastRouteActor(rosterPlan(),kind,row,castMapId);
    return syncCastRoute();
  }
  function rosterRoute() {
    const plan=rosterPlan(), result=castRouteRefresh.snapshot();
    return getCastDepartureView({
      origin:plan.routeOrigin, destination:plan.routeDestination, originActor:plan.originActor, destinationActor:plan.destinationActor,
      estimates:result.estimates, mode:plan.mode,
      pending:result.pending, independentBoard:Boolean(board) || [plan.originActor,plan.destinationActor].some(actor=>actor && actor.boardId!=='japan'),
    });
  }
  function chooseCastTravel(mode) {
    const plan=rosterPlan();
    if (!rosterRoute().modes.some(item=>item.id===mode) || plan.mode===mode) return;
    plan.mode=mode;
    ++plan.revision;
    castTracking?.syncRoute();
  }
  function clearCastEndpoints() {
    state.castDeparture=createCastRoutePlan(routeChat());
    return syncCastRoute();
  }
  async function clearEndpoints() {
    ++endpointRequests.origin;
    ++endpointRequests.destination;
    state.routeOrigin = state.routeDestination = null;
    await refreshRoute();
  }
  async function departFromRoster() {
    const plan=rosterPlan(), revision=plan.revision, view=rosterRoute(), result=castRouteRefresh.snapshot();
    if (!view.ready) return {ok:false};
    const selection = {origin:view.origin, destination:view.destination};
    const endpoints = await prepareInjectionEndpoints(result.selectedEndpoints || selection, selection, ui.engine.data, catalog);
    if (dead || !layoutActive || plan!==rosterPlan() || revision!==plan.revision || result!==castRouteRefresh.snapshot()) return {ok:false};
    const textarea = (bridge.guideHost?.document || chatDocument || document).querySelector('#send_textarea');
    const action=departMapCastRoute({view, endpoints, textarea});
    if (action.ok) bridge.rememberRoute?.(view.destination,action.geoComment);
    return action;
  }
  async function endpoint(kind, entity) {
    if (!entity || isAdministrativeEndpoint(entity) || board) return;
    const request = ++endpointRequests[kind], chat = routeChat();
    const [resolved, service] = await Promise.all([resolveRouteEntity(entity, catalog), transitService()]);
    if (dead || request !== endpointRequests[kind] || chat !== routeChat()) return;
    if (!service.resolveEndpoint(resolved)) { ui.notify('此地点暂无可用的交通地理锚点'); return; }
    entity = remember(resolved.railAccessStation || resolved.routeAnchor ? entity : resolved);
    const previous = {origin:state.routeOrigin, destination:state.routeDestination};
    const next = nextEndpoints(previous.origin,previous.destination,kind,entity);
    state.routeOrigin=next.origin; state.routeDestination=next.destination;
    if (state.routeOrigin || state.routeDestination) dismissContextLivingOutline();
    if (previous.origin?.id === state.routeOrigin?.id && previous.destination?.id === state.routeDestination?.id) renderRoute();
    await refreshRoute();
  }
  // The reparented canvas must receive its new dimensions before fitting the selected search location.
  async function refreshFullSearchViewport() {
    if (desktop || !local.full || !local.query.trim() || state.placeEditor?.picker) return;
    const entity = current(), ticket = focusRequest, query = local.query;
    const isCurrent = () => focusCurrent(ticket) && layoutActive && state.page === 'map' && local.full &&
      local.query === query && !state.placeEditor?.picker && current()?.id === entity?.id;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (!isCurrent()) return;
    positionRecenterButton();
    if (entity && (map.hasAnchor(entity) || !board && entity.type === '行政区')) {
      await map.locate(entity,{showAreaOutline:true, avoidControls:true, isCurrent});
    }
  }
  // LJ-NARROW-NORMAL-RETURN: the normal map owns its place, directory and search position.
  function rememberNormalMap() {
    const subject = current(), feed = $('#mapFeed');
    const searchPage = searchState.result?.page || 0;
    const previousScroll = local.searchListScroll?.['narrow-normal'];
    const scrollKey = [searchEpoch,local.query,searchState.regionCode || local.regionCode,local.searchCategoryId,searchPage].join('/');
    const saved = local.normalMapReturn = {
      selectedId:subject?.id || null, parentContext:local.parentContext, directory:relatedSelection.bookmark($('#mapRelated')),
      feedTop:feed.scrollTop, query:local.query, category:local.searchCategoryId, focus:local.searchFocusId,
      suspended:local.normalSearchSuspended, searchPage:searchState.paging ? searchState.requestedPage : searchPage,
      searchTop:searchState.paging ? 0 : feed.querySelector('[data-map-search-list]')?.scrollTop ?? (previousScroll?.key === scrollKey ? previousScroll.top : 0),
      region:local.regionCode, bounds:searchState.priorityBounds, viewWindow:searchState.viewWindow, mapView:local.query ? map?.getView() : null,
    };
    normalMapCache = {saved, subject, search:{...searchState}};
    ++focusRequest; ++searchEpoch; ++searchPageRequest;
    searchScope = 'map-search-' + ui.layout + '-full';
    if (searchState.result?.complete && !searchState.busy) searchState = {...searchState,paging:false};
    else invalidateSearch();
  }
  function restoreNormalMap(saved) {
    const cache = normalMapCache?.saved === saved ? normalMapCache : null;
    const label=saved.category && catalog.searchCategoryName?.(saved.category);
    if (label && label!==saved.query) saved={...saved,query:label};
    normalMapCache = null; delete local.normalMapReturn;
    const ticket = ++focusRequest;
    returningPathFocus = ticket;
    map?.releaseLivingFocus?.(saved.selectedId);
    const changingRegion = Boolean(saved.query && regionLoading);
    if (saved.query) { ++regionRequest; regionLoading = null; }
    invalidateSearch();
    searchScope = 'map-search-' + ui.layout;
    Object.assign(local,{query:saved.query, searchCategoryId:saved.category, searchFocusId:saved.focus,
      normalSearchSuspended:saved.suspended, lastSearchTap:null, parentContext:saved.parentContext});
    if (saved.query) state.regionCode = local.regionCode = saved.region;
    const subject = saved.selectedId ? catalog.get(saved.selectedId) || cache?.subject || entities.get(saved.selectedId) ||
      local.history.find(row => row.id === saved.selectedId) || null : null;
    state.selected = subject; state.selectedId = saved.selectedId;
    relatedSelection.restoreBookmark(saved.directory,subject,catalog.relatedDisplayRevision());
    map?.syncSelection(subject);
    const validSearch = saved.query && cache?.search.query===saved.query && cache.search.result?.complete && cache.search.rankVersion === catalog.rankingRevision?.();
    if (validSearch) {
      searchState = {...cache.search, paging:false, busy:false};
      map?.setSearchResults(searchState.result.items.map(item=>item.entity || item), `${searchEpoch}:${searchState.result.page}`);
    }
    if (saved.query) {
      const key = [searchEpoch,saved.query,searchState.regionCode || saved.region,saved.category,saved.searchPage].join('/');
      (local.searchListScroll ||= {})['narrow-normal'] = {key,top:saved.searchTop};
    }
    renderControls();
    return async () => {
      const active = () => focusCurrent(ticket) && !local.full && state.page === 'map';
      if (!active()) return;
      if (saved.query && saved.mapView && (changingRegion || saved.mapView.regionCode !== map.getView().regionCode)) {
        await map.setView(saved.mapView); if (!active()) return;
        state.mapView = map.getView(); local.mode = state.mapView.mode;
      }
      if (saved.selectedId && !subject) {
        const resolved = await resolve(saved.selectedId); if (!active()) return;
        state.selected = resolved || null; state.selectedId = resolved?.id || null;
        relatedSelection.restoreBookmark(saved.directory,resolved,catalog.relatedDisplayRevision());
        map.syncSelection(resolved); renderSelection();
      }
      if (!saved.query || saved.query !== local.query || saved.category !== local.searchCategoryId) return;
      if (!validSearch) {
        searchState.returnPosition = {page:saved.searchPage || 0,top:saved.searchTop};
        await search(saved.bounds,saved.viewWindow);
      } else if (saved.searchPage !== searchState.result.page) await searchPage(saved.searchPage + 1,true);
    };
  }
  async function setFullMap(value) {
    map?.setHoveredSearchEntity?.(null);
    if (!(await ui.reader.close())) return;
    if (state.page !== 'map') { await ui.showPage('map'); if (state.page !== 'map') return; }
    if (Boolean(value) !== !!local.full) map?.cancelCastFlight?.();
    const entering = Boolean(value) && !local.full;
    const leaving = !value && local.full;
    const point = desktop && (entering || leaving) && desktopPointFocus;
    const saved = !desktop && !value && local.normalMapReturn;
    if (!desktop && entering && !state.placeEditor?.picker) rememberNormalMap();
    if (entering || !value) {
      local.dockDetailLayout = null;
      local.dockYielded = false;
      local.fullSearchOpen = Boolean(entering && desktop && local.query.trim() && !local.normalSearchSuspended);
      local.fullRelatedOpen = false;
      local.fullPickOpen = false;
      map?.closePickList?.();
    }
    local.full = Boolean(value);
    const finish = saved ? restoreNormalMap(saved) : null;
    applyFullMap(false);
    renderSelection();
    renderSearch();
    if (!desktop && !local.full) {
      splitter?.refresh();
      if (saved) $('#mapFeed').scrollTop = saved.feedTop;
      document.defaultView?.requestAnimationFrame(() => splitter?.refresh());
    }
    if (!desktop && (entering || leaving)) map?.paintLayout?.({measure:true});
    await ensureMap();
    if (point && desktopPointFocus === point && focusCurrent(point.ticket)) {
      await locate(point.entity, focusIntent(point.entity.id));
    }
    if (finish) await finish();
    if (entering && local.full && !desktop && local.query.trim() && !state.placeEditor?.picker) {
      await reconcileSearch();
      await refreshFullSearchViewport();
    }
    if (searchState.result?.priorityBounds) syncSearchRecenter();
  }
  // The borrowing editor shares the full map but owns its temporary range and return view.
  async function beginLivingAreaDraw({district,draft} = {}) {
    if (board || areaDrawing || state.placeEditor?.picker) return false;
    if (interfaceMode(ui)==='simple') return false;
    const ticket = {draft, returnPage:state.page, writeTarget:structuredClone(draft?.writeTarget || {type:'personal'})};
    areaDrawing=ticket;
    try {
      if (draft) {
        const parent = draft.values.parentId ? await catalog.browseNode(draft.values.parentId) : null;
        const adminId = isLivingAreaDistrict(parent) ? parent.id : parent?.adminNodeId || draft.values.adminNodeId;
        district = adminId ? await catalog.browseNode(adminId) : null;
      }
      if (!isLivingAreaDistrict(district)) {
        ui.notify('先为生活带选择所属市区町村');
        await cancelLivingAreaDraw({returnToSource:false});
        ui.placeEditor?.render();
        return false;
      }
      if (areaDrawing!==ticket) return false;
      await ensureMap();
      if (areaDrawing!==ticket) return false;
      ticket.saved = {view:map.getView(),full:local.full,fullSearchOpen:local.fullSearchOpen,
        fullRelatedOpen:local.fullRelatedOpen,fullPickOpen:local.fullPickOpen};
      if (!(await ui.showPage('map',{keepPlaceDraft:Boolean(draft)}))) {
        await cancelLivingAreaDraw({returnToSource:false}); return false;
      }
      if (areaDrawing!==ticket) return false;
      if (draft) draft.rangeEditing=true;
      local.full=true;
      local.fullSearchOpen=local.fullRelatedOpen=local.fullPickOpen=false;
      map.closePickList?.();
      local.areaDrawingActive=true;
      document.body.classList.add('lj-living-area-drawing');
      applyFullMap();
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      if (areaDrawing!==ticket) return false;
      const target = draft && {...catalog.get(draft.id),...draft.values,id:draft.id,
        livingAreaRole:livingAreaTypeRole(draft.values.typeId)};
      await map.locate(target && map.hasAnchor(target) ? target : district,{avoidControls:true,
        isCurrent:()=>areaDrawing===ticket});
      if (areaDrawing!==ticket) return false;
      ticket.control=createLivingAreaDraw({surface,map,catalog,district,draft,returnPage:ticket.returnPage,notify:(...args)=>ui.notify(...args),
        onCancel:()=>cancelLivingAreaDraw(),
        onCommit:async ({action,geometry,anchor,membership,targetId})=>{
          if (areaDrawing!==ticket) return;
          if (action==='existing') {
            await bridge.session.runtime.savePlaceEdit(targetId,{writeTarget:ticket.writeTarget,livingAreaMembership:membership});
          } else if (draft) {
            draft.values.boundaryGeometry=geometry;
            draft.values.coordinates=anchor;
            draft.livingAreaMembership=membership;
          }
          await cancelLivingAreaDraw();
          if (action==='new') {
            await ui.placeEditor.open(null,{isNew:true,parentId:district.id,writeTarget:ticket.writeTarget,
              initialLivingArea:{boundaryGeometry:geometry,coordinates:anchor,livingAreaMembership:membership}});
          } else if (action==='existing') await ui.refresh();
        },
      });
      return true;
    } catch (error) {
      if (areaDrawing===ticket) await cancelLivingAreaDraw();
      throw error;
    }
  }
  async function cancelLivingAreaDraw({returnToSource=true} = {}) {
    const ticket=areaDrawing;
    if (!ticket) return;
    const returnFocus=focusRequest, leavingPage=state.page;
    areaDrawing=null;
    ticket.control?.destroy();
    delete local.areaDrawingActive;
    document.body.classList.remove('lj-living-area-drawing');
    if (ticket.draft) delete ticket.draft.rangeEditing;
    if (ticket.saved && map) {
      const {view,...layout}=ticket.saved;
      Object.assign(local,layout);
      applyFullMap();
      await map.setView(view);
      state.mapView=map.getView(); local.mode=state.mapView.mode;
      state.regionCode=local.regionCode=state.mapView.regionCode;
    }
    // Restoring the view can still be loading when the next location is selected.
    if (returnToSource && focusCurrent(returnFocus) && state.page===leavingPage)
      await ui.showPage(ticket.returnPage,{keepPlaceDraft:Boolean(ticket.draft)});
  }
  ui.beginLivingAreaDraw=beginLivingAreaDraw;

  const chatDocument=document.defaultView?.frameElement?.ownerDocument;
  function currentChatOutline() {
    const chat=chatDocument?.defaultView?.SillyTavern?.getContext?.()?.chat || bridge.context?.chat || [];
    const draft=chatDocument?.getElementById('send_textarea')?.value || '';
    return {chat,draft,key:JSON.stringify([chat.length,chat.slice(-8).map(item=>item?.mes),draft])};
  }
  function dismissContextLivingOutline() {
    local.dismissedChatOutlineKey=currentChatOutline().key;
    livingOutlineKey='';
    clearTimeout(livingOutlineTimer);
    ++livingOutlineTicket;
    map?.setContextLivingOutline?.(null);
  }
  function syncContextLivingArea() {
    if (board || dead || !layoutActive || !map || areaDrawing || state.placeEditor?.picker || state.page!=='map') return;
    const selection=current(), selected=isLivingArea(selection) && catalog.get(selection.id) ? selection : null;
    if (isLivingArea(selection) && !selected) map.releaseLivingFocus?.();
    const {chat,draft,key:chatKey}=currentChatOutline();
    // LJ-MAP-FIRST-OUTLINE · 首开有时早于宿主恢复历史。新输入、首次发言和手选仍正常联动。
    if (local.dismissedChatOutlineKey===undefined) {
      local.dismissedChatOutlineKey=chatKey;
      if (!chat.length) local.initialOutlineDraft=draft;
    } else if (local.dismissedChatOutlineKey && chatKey!==local.dismissedChatOutlineKey) {
      const restored=local.initialOutlineDraft===draft && chat.length && !(chat.length===1 && chat[0]?.is_user);
      local.dismissedChatOutlineKey=restored ? chatKey : '';
      delete local.initialOutlineDraft;
    }
    if (!selected && (state.routeOrigin || state.routeDestination || chatKey===local.dismissedChatOutlineKey)) {
      livingOutlineKey='';
      clearTimeout(livingOutlineTimer);
      ++livingOutlineTicket;
      map.setContextLivingOutline?.(null);
      return;
    }
    const key=JSON.stringify([selected?.id,selected?.boundaryGeometry,bridge.store.read().revision,
      catalog.relatedDisplayRevision(),chatKey]);
    if (key===livingOutlineKey && map.hasContextLivingOutline?.()) return;
    livingOutlineKey=key;
    const own=++livingOutlineTicket;
    const currentTicket=()=>own===livingOutlineTicket && !dead && layoutActive && !areaDrawing && state.page==='map';
    clearTimeout(livingOutlineTimer);
    livingOutlineTimer=setTimeout(async()=>{
      try {
        let area=selected;
        if (!area) {
          const context=await bridge.session.preview(undefined,{calendarContext:true});
          if (!currentTicket()) return;
          const focus=context?.focusPlace;
          if (focus) {
            const spatial=await catalog.resolve(focus.id) || focus;
            area=isLivingArea(spatial) ? spatial : (await resolveSpatialParentChain(spatial,catalog,isLivingArea)).findLast(isLivingArea);
          }
        }
        if (!currentTicket()) return;
        const boundary=area && await catalog.livingAreaBoundary(area,{purpose:'display'});
        if (currentTicket()) map.setContextLivingOutline?.(boundary);
      } catch {
        if (currentTicket()) map.setContextLivingOutline?.(null);
      }
    },selected ? 0 : 180);
  }
  function cancelLivingOutlineSync() {
    ++livingOutlineTicket; livingOutlineKey=''; clearTimeout(livingOutlineTimer);
  }
  function composerChanged(event) {
    if (event.target.id==='send_textarea') syncContextLivingArea();
  }
  async function resolvePickFocusTarget(draft) {
    const resolveNode = async id => {
      if (!id) return null;
      return (await catalog.resolve?.(id)) || (await catalog.browseNode?.(id)) || catalog.get?.(id) || null;
    };
    const canLocateNode = node => {
      if (!node || node.browseOnly) return false;
      if (board) return Boolean(map?.hasAnchor?.(node));
      if (map?.hasAnchor?.(node)) return true;
      if (isLivingArea(node)) return Boolean(catalog.hasLivingAreaBoundaryPart?.(node) || navigationCoordinates(node));
      return Boolean(node.type === '行政区' || node.isAdministrative || catalog.district?.(node.id));
    };
    const chain = [];
    const seen = new Set();
    let cur = await resolveNode(draft?.values?.parentId);
    while (cur && !seen.has(cur.id) && seen.size < 16) {
      seen.add(cur.id);
      chain.push(cur);
      const nextId = cur.parentId && cur.parentId !== cur.id ? cur.parentId : null;
      cur = nextId ? await resolveNode(nextId) : null;
    }
    // 1. Direct parent or nearest spatial container place (non-living-area, non-administrative)
    for (const node of chain) {
      if (!isLivingArea(node) && !node.isAdministrative && node.type !== '行政区' && canLocateNode(node)) {
        return { entity: node };
      }
    }
    // 2. Enclosing living area (所属生活带)
    if (!board) {
      for (const node of chain) {
        if (isLivingArea(node) && canLocateNode(node)) {
          return { entity: node };
        }
      }
    }
    // 3. Enclosing administrative city/ward/town (所属市区町村行政区)
    const adminCandidates = [
      ...chain.filter(node => node.isAdministrative || node.type === '行政区').map(node => node.id),
      ...chain.flatMap(node => [node.adminNodeId, ...([...(node.adminPath || [])].reverse())]),
      draft?.values?.adminNodeId,
    ].filter(Boolean);
    const checkedAdmins = new Set();
    for (const adminId of adminCandidates) {
      if (checkedAdmins.has(adminId)) continue;
      checkedAdmins.add(adminId);
      const adminNode = chain.find(node => node.id === adminId) || await resolveNode(adminId);
      if (!adminNode) continue;
      if (canLocateNode(adminNode)) return { entity: adminNode };
      if (board) {
        const sheets = board.maps || [];
        const label = String(adminNode.name || adminNode.label || '').trim();
        const matchedSheet = label && sheets.find(s => String(s.name || '').trim() === label || sheetId(s).endsWith('/' + label));
        if (matchedSheet) return { sheet: sheetId(matchedSheet) };
        const anchoredDescendant = (catalog.mapPlaces?.() || []).find(item =>
          (item.parentId === adminNode.id || item.adminNodeId === adminNode.id || item.adminPath?.includes(adminNode.id)) && map?.hasAnchor?.(item));
        if (anchoredDescendant) return { entity: anchoredDescendant };
      }
    }
    return null;
  }
  const waitLayoutTick = () => new Promise(resolve => {
    let settled = false;
    const done = () => { if (!settled) { settled = true; resolve(); } };
    requestAnimationFrame(done);
    setTimeout(done, 32);
  });
  async function beginPositionPick(position){
    const draft=state.placeEditor;if(!draft)return;
    focusIntent();
    await ensureMap();
    if (dead || state.placeEditor !== draft) return;
    const picker = {view:map.getView(), full:local.full, returnPage:state.page, candidate:position ? {...position} : null, original:position ? {...position} : null};
    draft.picker = picker;
    const opened = await ui.showPage('map', {keepPlaceDraft:true});
    if (dead || state.placeEditor !== draft || draft.picker !== picker) return;
    if (!opened) { delete draft.picker; ui.placeEditor.render(); return; }
    local.full = true;
    local.fullSearchOpen = local.fullRelatedOpen = local.fullPickOpen = false;
    map.closePickList?.();
    await map.setMode(local.mode === 'schem' ? 'detail' : local.mode);
    if (dead || state.placeEditor !== draft || draft.picker !== picker) return;
    const refTarget = await resolvePickFocusTarget(draft);
    if (dead || state.placeEditor !== draft || draft.picker !== picker) return;
    picker.parentEntity = refTarget?.entity || null;
    map.setPositionPick(true, picker.candidate, picker.parentEntity);
    applyFullMap();
    renderPicker();
    if (!picker.candidate && refTarget) {
      await waitLayoutTick();
      await waitLayoutTick();
      if (dead || state.placeEditor !== draft || draft.picker !== picker || picker.candidate) return;
      map.paintLayout?.({ measure: true });
      const target = refTarget;
      if (dead || state.placeEditor !== draft || draft.picker !== picker || picker.candidate || !target) return;
      const isCurrent = () => !dead && state.placeEditor === draft && draft.picker === picker && !picker.candidate;
      if (target.sheet && map.showSheet) {
        map.showSheet(target.sheet);
      } else if (target.entity) {
        await map.locate(target.entity, {
          showAreaOutline: !board && isLivingArea(target.entity),
          avoidControls: true,
          select: false,
          isCurrent,
        });
      }
      if (!isCurrent()) return;
      state.mapView = map.getView();
      state.regionCode = local.regionCode = state.mapView.mapId || state.mapView.regionCode;
      local.mode = state.mapView.mode;
      renderControls();
    }
  }
  function previewPosition(position, updateMarker = true) {
    const picker = state.placeEditor?.picker;
    if (dead || !picker || !position) return false;
    picker.candidate = {...position};
    if (updateMarker) map.setPositionPick(true, picker.candidate, picker.parentEntity || null);
    renderPicker();
    return true;
  }
  async function finishPositionPick(confirm){
    const draft=state.placeEditor,picker=draft?.picker;if(!picker)return;
    if(confirm&&!picker.candidate)return;
    if(confirm)draft.values.coordinates={...picker.candidate};
    map.setPositionPick(false);
    if (!isLivingArea(current())) map.releaseLivingFocus?.();
    delete draft.picker;surface.querySelector('[data-position-picker]')?.remove();
    document.body.classList.remove('lj-position-picking');
    local.full=picker.full;await map.setView(picker.view);state.mapView=map.getView();state.regionCode=local.regionCode=state.mapView.mapId||state.mapView.regionCode;applyFullMap();renderControls();await ui.showPage(picker.returnPage||'region',{keepPlaceDraft:true});ui.placeEditor.render();
  }
  function renderPicker(){
    surface.querySelector('[data-position-picker]')?.remove();const draft=state.placeEditor,picker=draft?.picker;if(!picker)return;
    document.body.classList.add('lj-position-picking');
    const targetName = draft.values?.name?.trim() || draft.snapshot?.values?.name || (draft.isNew ? '新地点' : draft.id);
    const coordText = picker.candidate
      ? (picker.candidate.mapId ? boardCoordinateLabel(picker.candidate) : `${Number(picker.candidate.longitude).toFixed(5)}, ${Number(picker.candidate.latitude).toFixed(5)}`)
      : '';
    const parentHint = picker.parentEntity?.name ? `（虚线圈为默认上级「${picker.parentEntity.name}」参考范围）` : '';
    const returnLabel = text => jumpLabel('map',picker.returnPage || 'region',text);
    const toolbar=document.createElement('div');toolbar.className='lj-position-picker';toolbar.dataset.positionPicker='';
    toolbar.innerHTML=`<div class="lj-picker-copy" role="status"><strong>选定落点 · ${esc(targetName)}</strong><span>${coordText ? `已选坐标：<b>${esc(coordText)}</b>${esc(parentHint)}` : `在地图上单击目标位置落针${esc(parentHint)}`}</span></div><div class="lj-picker-btns"><button type="button" class="lj-button" data-lj-map="pick-cancel">${returnLabel('取消')}</button><button type="button" class="lj-button primary" data-lj-map="pick-confirm" ${picker.candidate?'':'disabled'}>${returnLabel('确认此位置')}</button></div>`;
    surface.append(toolbar);
  }
  function syncDesktopRouteHost() {
    if (!desktop) return;
    const tools = $('#ljMapRouteTools');
    if (!tools) return;
    if (local.full) {
      const rightDock = $('#ljFullMapRightDock');
      if (rightDock && tools.parentElement !== rightDock) rightDock.prepend(tools);
    } else if (local.query.trim() && !local.normalSearchSuspended) {
      const searchView = $('.side7 .search-view7');
      const resultsList = $('#searchResults7');
      if (searchView && resultsList && tools.nextElementSibling !== resultsList) searchView.insertBefore(tools, resultsList);
    } else {
      const routeSet = $('.side7 .route-set7');
      if (routeSet && routeSet.nextElementSibling !== tools) routeSet.after(tools);
    }
  }
  function applyFullMap(updateCast = true) {
    if (!board) {
      const host = hosts[Number(!desktop && local.full)];
      if (!host.contains(recenterButton)) host.append(recenterButton);
    }
    if (local.full && local.fullOverlayLayout !== ui.layout) {
      local.dockDetailLayout = null;
      local.dockYielded = false;
      local.fullOverlayLayout = ui.layout;
      local.fullSearchOpen = Boolean(desktop && local.query.trim() && !local.normalSearchSuspended);
      local.fullRelatedOpen = false;
      local.fullPickOpen = false;
    }
    if (desktop) {
      if (local.full) splitter?.finishDrag?.();
      $('#work7').classList.toggle('side-off', local.full);
      $('#ljFullMapPanels').hidden = !local.full;
      syncDesktopRouteHost();
      $$('.tools7 [data-lj-map="full"]').forEach(btn => {
        btn.classList.toggle('active', local.full);
        btn.classList.toggle('on', local.full);
        btn.setAttribute('aria-pressed', String(local.full));
        btn.title = local.full ? '退出全地图（恢复右侧栏）' : '进入全地图';
        const svg = btn.querySelector('svg');
        if (svg) btn.replaceChildren(svg, document.createTextNode(local.full ? '退出全图' : '全地图'));
      });
    } else {
      if (local.full) splitter?.finishDrag?.();
      $('[data-page-root="map"]').hidden = local.full; $('[data-page-root="fullmap"]').hidden = !local.full; (local.full ? hosts[1] : normalSurfaceHost).prepend(surface); $('#device').classList.toggle('fullmap', local.full);
    }
    if (!desktop && local.full) bottomSheet?.refresh();
    if (packageNotice && interactionViewport) (local.full ? surface : interactionViewport).append(packageNotice);
    toolbarClearance.refresh();
    renderCastMapPickBar();
    if (updateCast && layoutActive) castTracking?.refresh();
    renderBrandControl();
    renderRoute();
  }
  function renderBrandControl() {
    if (desktop) return;
    const full = state.page === 'map' && local.full, brand = $('#brandButton');
    brand.dataset.ljMap = full ? 'normal' : 'full';
    brand.dataset.icon = full ? 'return' : 'expand';
    brand.innerHTML = `<span class="lj-map-expand" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/></svg><span>${full ? '返' : '大'}</span></span>`;
    brand.title = full ? '返回普通地图' : '进入无边全地图';
    brand.setAttribute('aria-label', brand.title);
  }
  async function saveEmptyFavoriteSlot(index, defaultLabel) {
    const sel = current();
    if (!sel || board || isAdministrativeEndpoint(sel)) {
      await ui.openSettings('slots');
      return;
    }
    const answer = await ui.ask({
      title: `存入${defaultLabel}`,
      message: `将当前选中地点「${sel.name}」存入${defaultLabel}，之后可在「设置 → 地点设置 → 地图四个常用槽」更换。`,
      fields: [{ id: 'displayName', label: '按钮简称（最多 8 字，超长自动渐隐）', value: String(sel.name || '').slice(0, 8) }],
      choices: [
        { id: 'cancel', label: '取消' },
        { id: 'settings', label: jumpLabel('map','settings','设置常用地点') },
        { id: 'save', label: '存入此槽', primary: true },
      ],
    });
    if (!answer || answer.id === 'cancel') return;
    if (answer.id === 'settings') {
      await ui.openSettings('slots');
      return;
    }
    const displayName = String(answer.values?.displayName || '').trim().slice(0, 8) || String(sel.name || defaultLabel).slice(0, 8);
    await bridge.store.update(data => {
      data.extensionUi ||= {};
      const prior=data.extensionUi.favorites || data.livingJapanUIPreferences?.transitFavoritePlaces?.slots || [];
      const slots = Array.from({ length: 4 }, (_, i) => ({ ...(prior[i] || {}), slotId: `favorite_${i + 1}` }));
      slots[index] = {
        slotId: `favorite_${index + 1}`,
        displayName,
        entityId: sel.id,
        regionCode: sel.regionCode || local.regionCode || 'metro',
        name: sel.name,
      };
      data.extensionUi.favorites = slots;
    });
    renderControls();
    ui.notify(`已将「${sel.name}」存入「${displayName}」`);
  }
  async function depart() {
    const mode = state.travelMode || 'public_transit', estimate = estimates[mode];
    const selected = { origin: state.routeOrigin, destination: state.routeDestination }, route = selectedEndpoints;
    if (!canAppendRoute(selected.origin,selected.destination,mode,estimate,route)) return;
    const service = await transitService(), endpoints = await prepareInjectionEndpoints(route, selected, ui.engine.data, catalog);
    const comment = service.format({ ...endpoints, mode, estimate, forChatInput:true });
    if (!comment) { ui.notify('当前路线缺少可用的交通说明'); return; }
    const result = await bridge.appendTraffic(comment,selected.destination);
    const ok = result !== false && result?.ok !== false;
    if (ok) {
      $$('[data-lj-map="depart"]').forEach(btn => {
        if (!btn.hidden && btn.offsetParent) {
          flashActionFeedback(btn, desktop ? '✓ 已注入路线<small>已追加至聊天框</small>' : '✓ 已追加');
        }
      });
    }
    ui.notify(!ok ? result?.error || '没有找到聊天输入框' : result?.warning || '交通参考已追加到输入框', !ok ? 'error' : undefined);
  }
  async function openMapReading(entity) {
    if (state.placeEditor?.picker || !entity || !(await ui.openReader(entity))) return;
    focusIntent();
    if (!desktop || !map || !current()) return;
    const overlay = $('.lj-reader-overlay'), frame = map.getCameraFrame();
    if (!overlay || !frame) return;
    const canvas = (board ? surface.querySelector('.lj-board-viewport') : surface).getBoundingClientRect();
    const edge = Math.min(overlay.getBoundingClientRect().left,local.full ? canvas.right : $('#work7 .side7').getBoundingClientRect().left);
    const available = (edge-canvas.left)*frame.width/canvas.width;
    const view = readerFocusView(map.getView(),frame,map.projectEntity(current()),available);
    if (view) await map.setView(view);
  }
  async function click(target, fromMapList = false) {
    const relatedButton = target.closest('[data-related-action]');
    if (relatedButton && (fromMapList || relatedButton.closest('#ljMapPage, [data-page-root="map"], [data-page-root="fullmap"]'))) {
      const inDrawer = Boolean(relatedButton.closest('#fullMapRelated,#mapFullRelated7'));
      return relatedSelection.act(relatedButton,async row=>{
        if(inDrawer || !board) {
          const entity=await catalog.resolve(row.id) || row;
          return openEntityFocusCard(entity,false,false,!board && current()?.id!==entity.id);
        }
        const ticket=focusIntent(row.id);
        return choose(await catalog.resolve(row.id)||row,false,ticket);
      },async row=>{
        if (board) return ui.append(row,relatedButton);
        const result=await ui.append(row);
        if (result?.ok) flashActionFeedback(relatedButton,'✓');
        return result;
      },{drillContainers:false,
        onDetail:async row=>openMapReading(await catalog.resolve(row.id)||row),
        onEndpoint:async(kind,row)=>endpoint(kind,await catalog.resolve(row.id)||row),
      });
    }
    const node = target.closest('[data-lj-map]'); if (!node) return;
    const cmd = node.dataset.ljMap;
    if (local.areaDrawingActive && !['zoom-in','zoom-out'].includes(cmd)) return;
    if(cmd==='edit-rail-lines'){if(interfaceMode(ui)==='simple')return;await openRailLineEditor({ui,service:await transitService(),afterSave:render});return;}
    if(cmd==='reading-filter'){local.readingFilter=!local.readingFilter;map?.setReadingFilter?.(local.readingFilter);renderControls();return;}
    if (cmd === 'search-recenter' && !recenterButton.hidden) {
      const bounds = map.getSearchBounds();
      recenterButton.hidden = true;
      ++searchEpoch; ++searchPageRequest; searchState.queryId = null; renderedQuery = '';
      local.lastSearchTap = null;
      map.setHoveredSearchEntity?.(null);
      await search(bounds,currentSearchWindow(bounds)); return;
    }
    if (cmd === 'close-full-search') {
      if (!state.placeEditor?.picker) {
        setFullMapOverlay('none');
        $('.search7 [data-lj-map="exit-search"]')?.focus({preventScroll:true});
      }
      return;
    }
    if (cmd === 'search-category') {
      local.normalSearchSuspended=false;
      local.lastSearchTap=null;
      if (local.full) setFullMapOverlay('search');
      local.searchFocusId = null; invalidateSearch(); local.searchCategoryId = node.dataset.categoryId; local.query = node.dataset.categoryName;
      renderControls(); await search(); return;
    }
    const changeTarget = ['choose','history','search-choose','search-children','locate','favorite'].includes(cmd);
    const ticket = changeTarget ? focusIntent(node.dataset.mapEntity || (cmd === 'favorite' ? null : current()?.id)) : null;
    const id = node.dataset.mapEntity;
    const searchItem = id && node.closest?.('[data-map-search-row]') && searchState.result?.items?.find(row => row.id === id);
    const entity = cmd==='history' ? (catalog.get(id) || await catalog.resolve(id)) :
      id ? searchItem?.entity || await resolve(id) : current();
    if (changeTarget && !focusCurrent(ticket)) return;
    if(cmd==='pick-confirm'||cmd==='pick-cancel'){await finishPositionPick(cmd==='pick-confirm');return;}
    if(cmd==='cast-pick-cancel'){await bridge.cancelCastMapPick?.();renderCastMapPickBar();renderFocusCardCastStrip();return;}
    if(cmd==='cast-pick-confirm'){
      const pickedEntity = entity || current();
      if (isBindableCastPlace(pickedEntity)) {
        await bridge.completeCastMapPick?.(pickedEntity);
        renderCastMapPickBar();
        renderFocusCardCastStrip();
      }
      return;
    }
    if(state.placeEditor?.picker){if(['read','locate-region','append','origin','destination','depart','clear-route','swap-route'].includes(cmd))return;if(['full','normal'].includes(cmd)){await finishPositionPick(false);return;}if(cmd==='mode'&&node.dataset.mapMode==='schem')return;if(['choose','history','search-choose'].includes(cmd)){await locate(entity,ticket,false);return;}}
    if (cmd === 'search-choose') {
      if (entity?.unassigned && !map?.hasAnchor(entity)) {
        await openEntityFocusCard(entity,true);
        return;
      }
      const now=Date.now(), tap=local.lastSearchTap, navEpoch=local.userNavEpoch||0;
      if(entity && tap?.id===entity.id && now-tap.at<=2500 && tap.navEpoch===navEpoch) {
        local.lastSearchTap=null;
        await openEntityFocusCard(entity,true);
      } else {
        const currentTap=local.lastSearchTap={id:entity?.id,at:now,navEpoch};
        if(target.closest('.lj-compact-search-row')) {
          syncSearchTapHints();
          setTimeout(()=>{
            if(local.lastSearchTap!==currentTap)return;
            local.lastSearchTap=null;
            if(!dead && layoutActive)syncSearchTapHints();
          },2501);
        }
        await choose(entity,false,ticket,[],false,true);
      }
    }
    else if (cmd === 'search-children') {
      if (state.placeEditor?.picker || !(await choose(entity,false,ticket,[],false,true))) return;
      local.lastSearchTap=null;
      relatedSelection.showOwnChildren(true);
      if (local.full) setFullMapOverlay('related');
      else { local.normalSearchSuspended=true; renderSelection(); renderSearch(); }
    }
    else if (cmd === 'resume-search') {
      local.normalSearchSuspended=false;renderSearch();renderRoute();
      const host=$$('[data-map-results]').find(el=>!el.hidden&&!el.closest('[hidden]'));
      host?.querySelector('.is-active-search-row [data-lj-map="search-choose"]')?.focus({preventScroll:true});
    }
    else if (cmd === 'search-read') {
      // LJ-PILOT-MAP-READ · 搜索行直接阅读该行，保留当前选择和原查询。
      local.lastSearchTap=null;
      await openMapReading(entity);
    }
    else if (cmd === 'choose' || cmd === 'history') {
      const path=node.dataset.mapPath;
      const focusTitle=!board && cmd==='choose' && path && entity && current()?.id!==entity.id;
      if (await choose(entity, cmd === 'history' && Boolean(local.query.trim()), ticket, path ? JSON.parse(path) : []) && focusTitle) focusPlaceHeading();
    }
    else if (cmd === 'collapse-search-focus') {
      local.searchFocusId = null;
      const host = node.closest('[data-map-results]');
      syncSearchFocus(host.querySelector('[data-map-search-focus]'), current());
      host.querySelector('.is-active-search-row [data-lj-map="search-choose"]')?.focus({ preventScroll: true });
    }
    else if (cmd === 'toggle-favorite' && entity?.id && entity.id!=='admin:jp') {
      await editPlaceMarks(bridge,entity.id,'favorite',draft=>{
        toggleFavoriteInSettings(draft.livingJapanSettings,entity,ui.engine.data);
      });
      await bridge.session.refresh?.();
      syncPlaceMarks();
      renderSelection();
      if(local.query.trim())renderSearch();
      flashActionFeedback(node);
    }
    else if (cmd === 'locate') {
      if (local.dockDetailLayout) { local.dockDetailLayout=null; renderSelection(); }
      await locate(entity, ticket);
    }
    else if (cmd === 'locate-region') { if (entity) await ui.locateRegion(entity); }
    else if (cmd === 'append') { if (entity) await ui.append(entity, node); }
    else if (cmd === 'read') {
      if (!entity) return;
      const info = proseButtonState(entity);
      if (info.disabled) return;
      if (info.write) {
        const resolved = entity.canonicalIndexOnly ? await catalog.resolve(entity.id, { regionCode: entity.regionCode || local.regionCode }) || entity : entity;
        if (await ui.placeEditor.open(resolved, { tab: 'text' })) {
          ui.pushContextReturn?.({
            sourcePage: 'map',
            activeOnPage: 'region',
            label: `返回地图：${resolved.name || ''}`,
            note: '撰写保存后可一键回图',
            onReturn: async () => ui.showPage('map'),
          });
        }
        return;
      }
      await openMapReading(entity);
    }
    else if (cmd === 'origin' || cmd === 'destination') { pulseCue(node, 'is-cue-pulse', 420); await endpoint(cmd, entity); }
    else if (cmd === 'swap-route') { if (!state.routeOrigin && !state.routeDestination) return; ++endpointRequests.origin; ++endpointRequests.destination; const prevO = state.routeOrigin; state.routeOrigin = state.routeDestination; state.routeDestination = prevO; pulseCue(node, 'is-cue-pulse', 420); renderRoute(); await refreshRoute(); }
    else if (cmd === 'clear-route') await clearEndpoints();
    else if (cmd === 'mode') {
      const control = node.closest('[data-map-level-control]');
      if (control?.dataset.expanded === 'false' && node.dataset.mapMode === local.mode) {
        control.dataset.expanded = 'true';
        splitter?.refresh();
        return;
      }
      desktopPointFocus = null;
      const requestedMode=node.dataset.mapMode;
      await ensureMap();
      await map.setMode(requestedMode);
      if (control && !local.full) {
        control.dataset.expanded = 'false';
        splitter?.refresh();
      }
      state.mapView = map.getView();
      local.mode=state.mapView.mode;
      renderControls();
    }
    else if (cmd === 'travel') { state.travelMode=node.dataset.mapTravel; renderRoute(); }
    else if (cmd === 'depart') await depart();
    else if (cmd === 'full' || cmd === 'normal') await setFullMap(cmd === 'full' && !(local.full && state.page === 'map'));
    else if (cmd === 'details' || cmd === 'dock-count') {
      if (local.fullRelatedOpen) {
        if (!node.dataset.mapSlot) setFullMapOverlay('none');
      } else {
        relatedSelection.showOwnChildren();
        setFullMapOverlay('related');
        $(desktop ? (local.query.trim() ? '#mapFullRelated7 .map-compact-head [data-lj-map="close-related"]' : '#mapFullRelated7 .lj-related-toolbar [data-lj-map="close-related"]') : '#fullMapRelated [data-lj-map="close-related"]')?.focus({preventScroll:true});
      }
    }
    else if (cmd === 'close-related') setFullMapOverlay('none');
    else if (cmd === 'show-full-search') {
      setFullMapOverlay('search');
      $('#mapFullSearch7 [data-map-slot="search"]')?.focus({preventScroll:true});
    }
    else if (cmd === 'collapse-card') setDockCollapsed(!dockCollapsed());
    else if (cmd === 'collapse-dock') {
      if (dockCollapsed()) { setDockCollapsed(false); setFullMapOverlay('card'); }
      else setDockCollapsed(true);
    }
    else if (cmd === 'exit-search') setQuery('');
    else if (cmd === 'search-prev' || cmd === 'search-next') await searchPage(cmd === 'search-prev' ? -1 : 1);
    else if (cmd === 'search-fit') { focusIntent(); await ensureMap(); await map.fitSearchResults(); state.mapView = map.getView(); }
    else if (cmd === 'previous-view') map?.previousView?.();
    else if (cmd === 'zoom-in' || cmd === 'zoom-out' || cmd === 'fit') { await ensureMap(); if (cmd === 'fit') { focusIntent(); map.fit(); } else map.zoom(cmd === 'zoom-in' ? 1 : -1); state.mapView = map.getView(); }
    else if (cmd === 'favorite') {
      const index = Number(node.dataset.mapFavorite);
      const favorite=favorites()[index];
      if(!favorite || favorite.hidden)return;
      if(!favorite.entityId){await saveEmptyFavoriteSlot(index, favorite.displayName);return;}
      const target=catalog.get(favorite.entityId) || await catalog.resolve(favorite.entityId);
      if(!focusCurrent(ticket))return;
      if(!target || catalog.isPlaceHidden?.(target.id) || !visibility.acceptsPlace(target)){ui.notify('常用地点暂不可用，已保留绑定');return;}
      if (!(await choose(target, Boolean(local.query.trim()), ticket))) return; await locate(target, ticket);
    }
  }
  let touchedPlace = null;
  const touchEvents = new AbortController();
  if (!board) chatDocument?.addEventListener('input',composerChanged,{signal:touchEvents.signal});
  if (!desktop && !board) surface.addEventListener('pointerup', event=>{
    if (!local.history.length && event.target.tagName==='CANVAS' && event.button===0) {
      firstHistoryPress={x:event.clientX,y:event.clientY,until:performance.now()+(event.pointerType==='touch'?350:500)};
    }
  },{capture:true,signal:touchEvents.signal});
  const dismissIntro = mountMapIntroHover(document, () => current()?.displayType || current()?.type, touchEvents.signal);
  if (narrowRouteDetails) touchEvents.signal.addEventListener('abort', narrowRouteDetails.destroy, {once:true});
  function startTouch(event) {
    touchedPlace = null;
    if (event.pointerType !== 'touch' || !event.isPrimary) return;
    const button = event.target.closest('[data-admin-target][data-map-path], [data-lj-map="search-choose"][data-map-entity], [data-related-action="choose"][data-related-id]');
    if (!button?.closest('#ljMapPage, [data-page-root="map"], [data-page-root="fullmap"]')) return;
    touchedPlace = {button, subject: current()?.id, id: event.pointerId, x: event.clientX, y: event.clientY};
  }
  function moveTouch(event) {
    if (touchedPlace?.id === event.pointerId &&
        (event.type === 'pointercancel' || Math.hypot(event.clientX - touchedPlace.x, event.clientY - touchedPlace.y) > 10)) touchedPlace = null;
  }
  document.addEventListener('pointerdown', startTouch, {capture:true, signal:touchEvents.signal});
  for (const type of ['pointermove', 'pointerup', 'pointercancel']) document.addEventListener(type, moveTouch, {capture:true, signal:touchEvents.signal});
  const handleClick = event => {
    if (event.target.closest('a.lj-ancestor-link')) event.preventDefault();
    const touch = touchedPlace;
    touchedPlace = null;
    const fromTouch = event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents;
    const retainPlace = touch && fromTouch && touch.subject === current()?.id && state.page === 'map';
    run(() => click(retainPlace ? touch.button : event.target, Boolean(retainPlace)));
  };
  const doubleClick = event => { const titleEl = event.target.closest('[data-map-title]'); if (titleEl && current()) { pulseCue(titleEl, 'is-cue-pulse', 520); const nearBtn = $$('[data-lj-map="append"]:not([data-map-entity])').find(b => b.offsetParent); void ui.append(current(), nearBtn); } };
  const pageChange = event => { if (event.target.matches('[data-map-search-page]')) run(() => searchPage(event.target.value, true)); };
  const pageKeyDown = event => {
    if (areaDrawing && event.key==='Escape' && !event.defaultPrevented) {
      event.preventDefault(); event.stopPropagation(); run(()=>cancelLivingAreaDraw()); return;
    }
    if (state.castPlacePick && event.key==='Escape' && !event.defaultPrevented) {
      event.preventDefault(); event.stopPropagation(); run(async()=>{ await bridge.cancelCastMapPick?.(); renderCastMapPickBar(); renderFocusCardCastStrip(); }); return;
    }
    if (event.key === ' ' && event.target.matches?.('a.lj-ancestor-link')) {
      event.preventDefault();event.target.click();return;
    }
    if (event.key === 'Escape' && !event.defaultPrevented && closeMapPanel()) {
      event.preventDefault(); event.stopPropagation(); return;
    }
    if (event.key === 'Enter' && event.target.matches('[data-map-search-page]')) {
      event.preventDefault(); run(() => searchPage(event.target.value, true)); return;
    }
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && event.target.matches?.('[data-lj-map="search-choose"]')) {
      const list = event.target.closest('[data-map-search-list],[data-map-results]');
      if (!list) return;
      const items = [...list.querySelectorAll('[data-lj-map="search-choose"]')];
      const idx = items.indexOf(event.target);
      if (idx < 0) return;
      event.preventDefault();
      if (event.key === 'ArrowDown' && idx + 1 < items.length) items[idx + 1].focus();
      else if (event.key === 'ArrowUp') {
        if (idx > 0) items[idx - 1].focus();
        else {
          const visibleInput = $$('[data-map-query]').find(inp => !inp.closest('[hidden]'));
          visibleInput?.focus();
        }
      }
    }
  };
  prepare();
  castTracking = createMapCastTracking({
    bridge, board, controls: $$(desktop ? '.zoom7' : '.zoom'),
    getSelectedPlace: () => isBindableCastPlace(current()) ? current() : null,
    getMap: () => mapReady ? map : null, isFull: () => !!local.full,
    getPinObstacles: (surface,width,height,watch) => mapControlBlocks(surface,width,height,watch,
      ',.lj-map-cast-drawer,#mapFeed,.lj-map-breadcrumb,.lj-map-pick-list') || [],
    isActive: () => layoutActive && !dead && state.page === 'map',
    allowTracking: () => !state.placeEditor?.picker && !local.areaDrawingActive &&
      (bridge.store.read()?.livingJapanSettings?.castTrackingEnabled !== false || !!state.castPlacePick),
    focusIntent, focusCurrent, jumpAnchor:jumpCastAnchor,
    onFocusPlace:(entity,ticket)=>choose(entity,false,ticket),
    getRouteView:rosterRoute, onEndpoint:castEndpoint, onRowsChange:updateCastRows, onCapacityChange:()=>splitter?.refresh(),
    onMode:chooseCastTravel, onClear:clearCastEndpoints, onDepart:departFromRoster,
    notify: message => ui.notify(message),
  });
  const toolbarClearance = mountToolbarClearance($$(desktop ? '.zoom7' : '.zoom'), () => castTracking.reposition());
  syncModeButtons();
  if (desktop) $('.density7').hidden = false;
  const categoryResize=new ResizeObserver(entries=>{
    for(const {target} of entries)updateCategoryOverflow(target.querySelector('[data-map-category-options]'));
    if (searchState.result?.items?.length) map?.refreshSearchPins?.();
  });
  for(const target of $$('[data-map-results]'))categoryResize.observe(target);
  if (desktop) categoryResize.observe($('.side7'));
  touchEvents.signal.addEventListener('abort',()=>categoryResize.disconnect(),{once:true});
  local.fullMapDock = {...local.fullMapDock,...bridge.store.read().livingJapanUIPreferences?.fullMapDock};
  if (desktop && local.fullMapDock.desktop) local.details = !local.fullMapDock.desktop.collapsed;
  if (desktop) {
    const page = $('#work7'), sidebar = $('.side7');
    hosts[0].id = 'ljMapDesktopCanvas';
    sidebar.id = 'ljMapDesktopSide';
    const desktopSize = {desktop:bridge.store.read().livingJapanUIPreferences?.mapSideWidth};
    splitter = mountMapSplitter({page,map:hosts[0],feed:sidebar,state:desktopSize,layout:'desktop',
      onCommit:width => bridge.saveMapSideWidth(width).catch(error => ui.notify(error.message,'error'))});
  } else {
    bottomSheet = mountMapBottomSheet({
      page:$('[data-page-root="fullmap"]'), dock:$('#placeDock'), footer:$('.full-route'),
      canYield:()=>layoutActive && local.full && (local.dockDetailLayout === ui.layout || !local.fullMapDock?.[ui.layout]?.collapsed),
      onYield(value) {
        if (Boolean(local.dockYielded) === value) return;
        local.dockYielded = value; renderSelection();
      },
    });
    local.splitHeights ||= {};
    const saved = bridge.store.read().livingJapanUIPreferences?.mapSplitHeights || {};
    for (const mode of ['portrait', 'mobile']) if (!Number.isFinite(local.splitHeights[mode]) && Number.isFinite(saved[mode]) && saved[mode] >= 104 && saved[mode] <= 700) local.splitHeights[mode] = saved[mode];
    splitter = mountMapSplitter({ page: $('[data-page-root="map"]'), map: $('#mapCanvas'), feed: $('#mapFeed'), related: $('#mapRelated'), route: $('#mapFeed>.routebar') || $('[data-page-root="map"]>.routebar'), state: local.splitHeights, layout: ui.layout, getMinMapHeight:()=>castTracking.minMapHeight(),
      // LJ-R28-BOARD-SPLIT: only the capital renderer needs a frozen preview while the divider moves.
      onResizeGesture: (active, commitView) => map?.setSplitResizing?.(active, commitView),
      onCommit: height => bridge.saveMapSplitHeight(ui.layout, height).catch(error => ui.notify(error.message, 'error')),
    });
  }
  document.addEventListener('click', handleClick); document.addEventListener('dblclick', doubleClick);
  document.addEventListener('change', pageChange); document.addEventListener('keydown', pageKeyDown);
  const leaveMapWindow = () => focusIntent();
  document.defaultView?.addEventListener('blur', leaveMapWindow);
  async function render() {
    const nextVisibility = playerAdultVisibility(ui);
    if (nextVisibility !== visibility) {
      visibility = nextVisibility;
      if (!visibility.acceptsPlace(state.selected)) { state.selected = null; state.selectedId = null; }
      if (local.searchCategoryId && !visibility.acceptsPlace({typeId:local.searchCategoryId})) local.searchCategoryId = '';
      if (local.normalMapReturn && !visibility.acceptsPlace(catalog.get(local.normalMapReturn.selectedId) || normalMapCache?.subject)) local.normalMapReturn.selectedId = null;
      normalMapCache = null;
      if (local.query) invalidateSearch();
    }
    if (local.normalMapReturn && !local.full && !desktop && state.page === 'map') await setFullMap(false);
    renderControls(); applyFullMap(false); renderSelection(); await ensureMap();
    const refs=new Set([...favorites().map(item=>item.entityId),...local.history.map(row=>row.id)].filter(id=>id && !catalog.get(id)));
    if(refs.size) void Promise.allSettled([...refs].map(id=>catalog.resolve(id))).then(()=>{
      if(!dead && layoutActive)renderControls();
    });
    map?.setGeographyVisible?.(layoutActive && state.page === 'map');
    ensureSearchCleared();
    if (!layoutActive || dead) return;
    if(!board){
      const {lineEdits}=syncRailInputs(),version=railKey;
      const rows=Object.keys(lineEdits).length?(await transitService()).railModel.editedRailways:null;
      if(version===railKey && (rows||hadPersonalRails))map.setPersonalRailways?.(rows||[]);
      hadPersonalRails=Boolean(rows);
    }
    const entity = state.selected = remember(current()); if (entity) state.selectedId = entity.id;
    map.syncSelection(entity);
    map.setTheme(document.body.dataset.theme); await map.setPointVisibility(visibility.mapVisibility(bridge.store.read().extensionUi?.mapPointVisibility),pointTypeIndex(ui.engine.data));
    map.setHiddenPlaces(readPlaceState(bridge).livingJapanSettings?.hiddenPlaceIds,ui.engine.data);
    syncPlaceMarks();
    if(state.placeEditor?.picker){local.full=true;if(local.mode==='schem')await map.setMode('detail');map.setPositionPick(true,state.placeEditor.picker.candidate);applyFullMap();renderPicker();}
    else if (!local.areaDrawingActive) {map.setPositionPick(false);surface.querySelector('[data-position-picker]')?.remove();document.body.classList.remove('lj-position-picking');}
    map.onLivingAreaSelection?.();
    await reconcileSearch();
    const activePair=state.castDeparture?.originActor && state.castDeparture?.destinationActor;
    await Promise.all([refreshRoute(),activePair && castRouteRefresh.refresh()]);
  }
  function suspendLayout() {
    splitter?.finishDrag?.();
    ensureSearchCleared();
    if (!layoutActive) return;
    if (mapReady) state.mapView = map.getView();
    map?.setHoveredSearchEntity?.(null);
    map?.closePickList?.();
    dismissIntro();
    readResize?.disconnect();
    layoutActive = false; ++focusRequest; ++regionRequest;
    map?.cancelLivingOutlineSync?.();
    map?.suspendLayout?.();
    if (timer !== null || searchState.busy || searchState.paging) invalidateSearch();
  }
  async function activateLayout() {
    const cleared = ensureSearchCleared();
    if (layoutActive) return;
    layoutActive = true;
    if (readResize) for (const button of document.querySelectorAll('button')) {
      if (narrowReadLabels.has(button)) readResize.observe(button);
    }
    if (!map) return;
    const saved = state.mapView;
    map.setGeographyVisible?.(state.page === 'map');
    await map.activateLayout?.();
    if (layoutActive && mapReady && !dead) castTracking?.refresh(true);
    if (layoutActive && saved && JSON.stringify(saved) !== JSON.stringify(map.getView())) {
      map.syncSelection(current());
      await map.setView(saved);
    }
    map.onLivingAreaSelection?.();
    if (layoutActive && !dead && (cleared || renderedQuery !== local.query ||
        local.query.trim() && !matchesSearch(searchState.query,searchState.regionCode,searchState.categoryId))) {
      renderControls();
      await reconcileSearch();
    }
  }
  async function prewarm() { await ensureMap(); map?.paintLayout?.(); }
  function useLiveState() {
    const preparedHeights=local.splitHeights, savedDock=local.fullMapDock;
    state = ui.state; local = state.mapUi ||= local;
    local.fullMapDock = {...savedDock,...local.fullMapDock,...bridge.store.read().livingJapanUIPreferences?.fullMapDock};
    if (desktop && local.fullMapDock.desktop) local.details = !local.fullMapDock.desktop.collapsed;
    if (splitter && !desktop) splitter.useState(local.splitHeights ||= preparedHeights || {});
  }
  return { setPageVisible: visible => map?.setGeographyVisible?.(visible && layoutActive), render, renderCastPositions, select, locate, clearSearch, focusIntent, focusCurrent, setRegion, setFullMap, renderBrandControl, beginPositionPick, previewPosition, beginLivingAreaDraw, cancelLivingAreaDraw, isLivingAreaDrawing:()=>Boolean(areaDrawing), prewarm, useLiveState, suspendLayout, activateLayout, destroy() { toolbarClearance.destroy(); castTracking?.destroy(); areaDrawing?.control?.destroy(); clearTimeout(livingOutlineTimer); touchEvents.abort(); readResize?.disconnect(); ++focusRequest; dead = true; if (layoutActive) invalidateSearch(); composingInput = null; splitter?.destroy(); bottomSheet?.destroy(); parentSelection.destroy(); relatedSelection.destroy(); routeRefresh.destroy(); castRouteRefresh.destroy(); if (map && layoutActive) state.mapView = map.getView(); map?.destroy(); document.defaultView?.removeEventListener('blur', leaveMapWindow); document.removeEventListener('click', handleClick); document.removeEventListener('dblclick', doubleClick); document.removeEventListener('change', pageChange); document.removeEventListener('keydown', pageKeyDown); } };
}
