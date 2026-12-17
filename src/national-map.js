import { spatialCategoryId } from './legacy-spatial-ids.js';
import {mapPagerMarkup, bindMapPager, closeMapPager} from '../ui/map-pager.js';
import {updateListRouteButtons} from './map-list-route.js';
import { projectCoordinates } from './catalog.js';
import {createCameraFrames,createCastFlights,fitCastCamera,projectToCamera} from './cast-map-camera.js';
import { capitalQuotaPitch, fillCapitalMapQuota } from './capital-map-quota.js';
import { capitalBuildingKind, capitalMapBaseName, normalizeCapitalZoom, cutMapName } from './map-levels.js';
import { personalMapRailways } from './rail-line-edits.js';
import { normalizeMapPointVisibility, isMapPointVisible, mapPointCategoryIds, MAP_POINT_CATEGORIES, MAP_POINT_GROUPS } from './map-point-categories.js';
import { metroMapPointAppearance } from './metro-point-categories.js';
import { resolvePlaceTaxonomyNode } from './place-taxonomy-v3.js';
import { mapPointIconId, drawMapPointIcon } from './map-point-icons.js';
import { spatialBadgeGraphic } from './spatial-category-badge.js';
import { capitalAreaColor, capitalGeographicColor, capitalPrefixColor } from './capital-area-colors.js';
import { paintCapitalStreets } from './capital-road-paint.js';
import { mapPalette, capitalMapPalette, schematicLineColor, capitalCategoryColor } from './map-palette.js';
import { createJapanLandSeamPainter } from './japan-land-seams.js';
import {japanLandGroups} from '../data/japan-land-seams/index.js';
import {paintRailPaperBase,paintRailPaper,railPaperPalette} from './rail-paper-map.js';
import {buildTransitRouteOverlay} from './transit-route-overlay.js';
import { deduplicateMapPoints, sameMapPoint } from './map-point-dedup.js';
import { mapLevelPolicy, mapPointRole, mapRolePriority, capitalRailLevel, capitalRailVisible, capitalRailWidth, capitalPointPriority, capitalAnchorVisible, capitalEmphasizedVisible, capitalStationLineCount, capitalStationAnchorVisible, capitalStationLabelVisible, capitalClusterThreshold, capitalZoomBand, CAPITAL_ZOOM_BANDS, CAPITAL_MAX_SCALE, CAPITAL_AREA_SUFFIX, CAPITAL_FULL_BOUNDS, capitalFitScale, minCapitalScale, capitalOverviewGateway, capitalBroadHub, capitalPrincipalStage, capitalOrdinaryVisible, capitalOrdinaryWorldPitch, compareCapitalStreetPoints, capitalStepScale, capitalPeripheral, capitalModeAllows, isCapitalCompassLandmark, capitalShopTier, capitalTenantTier, capitalCandidateProfile, pathSegments, pointInSegments } from './map-levels.js';
import { isLivingArea, livingAreaMapVisible, navigationCoordinates, capitalAreaPresentation } from './living-area-map.js';
import { isHiddenPlace } from './place-hidden.js';
import { placeMarkLayers, placeMarkGeometry, placeMarkIcon } from './favorite-star.js';
import { layoutSearchPins, drawSearchPin, hitSearchPin } from './search-pins.js';

// LJ-R61C-RAIL-PAPER: all four modes use the national geography projection and the same CSS pixel camera.
const railCountryBounds=japanLandGroups.reduce(([w,n,e,s],{b})=>
  [Math.min(w,b[0]),Math.min(n,b[1]),Math.max(e,b[2]),Math.max(s,b[3])],[Infinity,Infinity,-Infinity,-Infinity]);

const categoryColors = Object.fromEntries([
  [['食', '面', '摊'], '#b85c28'],
  [['咖', '甜', '包'], '#a65d37'],
  [['酒'], '#8e4978'],
  [['商', '便', '药', '店'], '#2d6a9f'],
  [['超'], '#287a58'],
  [['服', '美'], '#b04876'],
  [['书', '趣', '旧'], '#5e6b4d'],
  [['漫', '剧', '歌', '游'], '#7e52a6'],
  [['风'], '#9e3b68'],
  [['馆', '图', '艺'], '#3d6ea3'],
  [['体'], '#2e857d'],
  [['汤'], '#b8542e'],
  [['社', '寺', '宗'], '#b74f48'],
  [['站', '交', 'bus'], '#2f6f8f'],
  [['医'], '#c24646'],
  [['修', '政', '警', '邮', 'svc'], '#4d7a78'],
  [['大', '校'], '#4f6d9e'],
  [['宿'], '#8b6343'],
  [['住', '建', '办', '工', 'other'], '#647280'],
  [['带'], '#2b5f96'],
  [['街'], '#9c5a2e'],
  [['园'], '#368252'],
  [['桥'], '#556e85'],
  [['水'], '#29799c'],
  [['山', '景', '地'], '#4d7844'],
].flatMap(([ids, color]) => ids.map(id => [id, color])));
const nightIconColors = Object.fromEntries(Object.entries(categoryColors).map(([id, color]) => [id,
  '#' + color.slice(1).match(/../g).map(channel => Math.round(parseInt(channel, 16) * 0.7 + 255 * 0.3).toString(16).padStart(2, '0')).join('')]));

function clipSegment(a, b, left, top, right, bottom) {
  const dx = b[0] - a[0], dy = b[1] - a[1]; let enter = 0, leave = 1;
  for (const [step, room] of [[-dx, a[0] - left], [dx, right - a[0]], [-dy, a[1] - top], [dy, bottom - a[1]]]) {
    if (step === 0) { if (room < 0) return null; continue; }
    const t = room / step;
    if (step < 0) { if (t > leave) return null; if (t > enter) enter = t; }
    else { if (t < enter) return null; if (t < leave) leave = t; }
  }
  return [[a[0] + dx * enter, a[1] + dy * enter], [a[0] + dx * leave, a[1] + dy * leave]];
}
function capitalAdministrativeLabels(map) {
  const byName = new Map();
  for (const land of map?.land || []) {
    const code = String(land.code || '');
    if (!/^\d{5}$/.test(code) || code.endsWith('000') || land.n === '所属未定地') continue;
    if (!byName.has(land.n)) byName.set(land.n, []);
    byName.get(land.n).push(land);
  }
  const labels = (map?.labels || []).filter(label => !String(label.id || '').startsWith('capital-pref-')).map((label, index) => {
    const candidates = byName.get(label.n) || [];
    const land = candidates.find(row => label.x >= row.b?.[0] && label.x <= row.b?.[2] && label.y >= row.b?.[1] && label.y <= row.b?.[3]) || (candidates.length === 1 ? candidates[0] : null);
    const code = String(land?.code || '');
    const span = land?.b ? Math.hypot(land.b[2] - land.b[0], land.b[3] - land.b[1]) : 0;
    return { ...label, id: label.id || 'capital-admin-' + (code || index), pref: label.pref || (code ? code.slice(0, 2) + '000' : null), span };
  });
  const names = { 11000: '埼玉县', 12000: '千叶县', 13000: '东京都', 14000: '神奈川县' }, prefLabelPositions = {};
  const median = values => { const sorted = [...values].sort((a, b) => a - b), middle = Math.floor(sorted.length / 2); return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2; };
  for (const [pref, name] of Object.entries(names)) {
    const group = labels.filter(label => label.pref === pref && label.n !== '所属未定地');
    if (!group.length) continue;
    const label = { ...group[0], id: 'capital-pref-' + pref, pref, n: name, k: 0, x: median(group.map(row => row.x)), y: median(group.map(row => row.y)) };
    labels.push(label); prefLabelPositions[pref] = label;
  }
  return { labels, prefLabelPositions };
}
const pointInPathData = (x, y, d) => pointInSegments(x, y, pathSegments(d));
function roundedBox(ctx, left, top, right, bottom, radius = 5) {
  const r = Math.min(radius, (right - left) / 2, (bottom - top) / 2);
  ctx.beginPath(); ctx.moveTo(left + r, top); ctx.lineTo(right - r, top); ctx.quadraticCurveTo(right, top, right, top + r);
  ctx.lineTo(right, bottom - r); ctx.quadraticCurveTo(right, bottom, right - r, bottom); ctx.lineTo(left + r, bottom);
  ctx.quadraticCurveTo(left, bottom, left, bottom - r); ctx.lineTo(left, top + r); ctx.quadraticCurveTo(left, top, left + r, top); ctx.closePath();
}
function traceMarkPoly(ctx, cx, cy, scale, pts) {
  ctx.beginPath();
  pts.forEach(([dx, dy], index) => {
    const px = cx + dx * scale, py = cy + dy * scale;
    if (index === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();
}

const markHaloWidth = b => b.micro ? Math.min(1.55,b.radius*.40) : 2;
const markSeparatorWidth = (b,pal) => b.micro ? Math.min(b.radius*.35,pal.markHalo ? 1.35 : 1.1) : (pal.markHalo ? 1.85 : 1.5);
const markEdgeWidth=(b,layer,pal)=>Math.max(b.stroke,pal.markHalo?markHaloWidth(b):0,layer.sep&&pal.markSep?markSeparatorWidth(b,pal):0);
function segmentDistance(x,y,[ax,ay],[bx,by]) {
  const dx=bx-ax,dy=by-ay,length=dx*dx+dy*dy;
  const t=length?Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/length)):0;
  return Math.hypot(x-ax-t*dx,y-ay-t*dy);
}
function circleHitsMark(x,y,r,b,pal) {
  if(x+r<b.left-1 || x-r>b.right+1 || y+r<b.top-1 || y-r>b.bottom+1)return false;
  const px=(x-b.x)/b.radius,py=(y-b.y)/b.radius;
  return placeMarkLayers(b.favorite,b.content,b.micro).some(layer=>{
    const polygon=layer.pts;
    if (pointInSegments(px,py,[polygon])) return true;
    const reach=(r+markEdgeWidth(b,layer,pal)/2)/b.radius;
    return polygon.some((a,i)=>segmentDistance(px,py,a,polygon[(i+1)%polygon.length])<reach);
  });
}
function circleHitsCount(x,y,r,b) {
  const corner=Math.min(6,(b.right-b.left)/2,(b.bottom-b.top)/2);
  const dx=Math.max(b.left+corner-x,x-b.right+corner),dy=Math.max(b.top+corner-y,y-b.bottom+corner);
  const reach=r+.5; // One-pixel outline around the filled number badge.
  if (dx<=0 || dy<=0) return Math.max(dx,dy)<corner+reach;
  // roundedBox draws a quadratic from (0,corner) to (corner,0) via (corner,corner).
  const u=dx/corner,v=dy/corner;
  if (u<=1 && v<=1 && v<=1-(1-Math.sqrt(1-u))**2) return true;
  let lo=0,hi=1;
  for(let i=0;i<24;i++) {
    const t=(lo+hi)/2;
    if ((2*t-t*t-u)*(1-t)-(1-t*t-v)*t<0) lo=t;
    else hi=t;
  }
  const t=(lo+hi)/2;
  return Math.hypot(2*t-t*t-u,1-t*t-v)*corner<reach;
}
function inkPolygons(icon,pal) {
  const b=icon.badge,n=icon.number;
  const parts=b?placeMarkLayers(b.favorite,b.content,b.micro).map(layer=>({
    points:layer.pts.map(([x,y])=>[b.x+x*b.radius,b.y+y*b.radius]),edge:markEdgeWidth(b,layer,pal)/2
  })):[];
  if (n) {
    const radius=Math.min(6,(n.right-n.left)/2,(n.bottom-n.top)/2);
    const points=[];
    for(const [x,y,sx,sy] of [[n.right-radius,n.top+radius,1,-1],[n.right-radius,n.bottom-radius,1,1],
      [n.left+radius,n.bottom-radius,-1,1],[n.left+radius,n.top+radius,-1,-1]]) {
      // Subdivide the same quadratic used by roundedBox to within 0.01 CSS pixels.
      for(let i=0;i<=16;i++) {
        const t=sx===sy?1-i/16:i/16;
        points.push([x+sx*radius*(2*t-t*t),y+sy*radius*(1-t*t)]);
      }
    }
    parts.push({points,edge:.5});
  }
  return parts;
}
function polygonsTouch(a,b) {
  if(pointInSegments(...a.points[0],[b.points]) || pointInSegments(...b.points[0],[a.points])) return true;
  const side=([x,y],[u,v],[p,q])=>(u-x)*(q-y)-(v-y)*(p-x);
  const reach=a.edge+b.edge;
  return a.points.some((p,i)=>{
    const q=a.points[(i+1)%a.points.length];
    return b.points.some((s,j)=>{
      const t=b.points[(j+1)%b.points.length];
      return side(p,q,s)*side(p,q,t)<0 && side(s,t,p)*side(s,t,q)<0 ||
        Math.min(segmentDistance(...p,s,t),segmentDistance(...q,s,t),segmentDistance(...s,p,q),segmentDistance(...t,p,q))<reach;
    });
  });
}
function drawPlaceMark(ctx, b, pal) {
  if (!b) return;
  const layers = placeMarkLayers(b.favorite, b.content, b.micro);
  if (!layers.length) return;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (pal.markHalo) {
    for (const layer of layers) {
      traceMarkPoly(ctx, b.x, b.y, b.radius, layer.pts);
      ctx.strokeStyle = pal.markHalo;
      ctx.lineWidth = markHaloWidth(b);
      ctx.stroke();
    }
  }
  for (const layer of layers) {
    if (layer.sep && pal.markSep) {
      traceMarkPoly(ctx, b.x, b.y, b.radius, layer.pts);
      ctx.strokeStyle = pal.markSep;
      ctx.lineWidth = markSeparatorWidth(b,pal);
      ctx.stroke();
    }
    traceMarkPoly(ctx, b.x, b.y, b.radius, layer.pts);
    ctx.strokeStyle = layer.kind === 'star' ? pal.favoriteStroke : pal.bookStroke;
    ctx.lineWidth = b.stroke;
    ctx.stroke();
    ctx.fillStyle = layer.kind === 'star' ? pal.favoriteFill : pal.bookFill;
    ctx.fill();
    if (layer.fold) {
      const [[x1, y1], [x2, y2]] = layer.fold;
      ctx.beginPath();
      ctx.moveTo(b.x + x1 * b.radius, b.y + y1 * b.radius);
      ctx.lineTo(b.x + x2 * b.radius, b.y + y2 * b.radius);
      ctx.strokeStyle = pal.bookFold;
      ctx.lineWidth = Math.max(0.9, b.radius * 0.14);
      ctx.stroke();
    }
  }
  ctx.restore();
}
function drawCircleIcon(ctx,entity,x,y,radius,pal,color,index){
  const iconId = mapPointIconId(entity,index);
  if (spatialBadgeGraphic(iconId)) { drawMapPointIcon(ctx,iconId,x,y,radius*2,color); return; }
  ctx.beginPath();ctx.arc(x,y,radius,0,Math.PI*2);
  ctx.fillStyle=pal.land;ctx.fill();ctx.strokeStyle=color;ctx.lineWidth=radius>=11?1.65:1.45;ctx.stroke();
  drawMapPointIcon(ctx,iconId,x,y,radius*2,color);
}
const mapSans = '"LJ Sans", "Noto Sans CJK SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei UI", sans-serif';
const mapSerif = '"LJ Serif", "Noto Serif CJK SC", "Source Han Serif SC", "Songti SC", Georgia, serif';
const labelFont = (weight, size, serif) => weight + ' ' + size + 'px ' + (serif ? mapSerif : mapSans);
function livingAreaType(area, selected = false) {
  const large = area.livingAreaRole === 'large' || (area.anchorRole || area.mapPriority) === 'largeArea';
  const fontSize = large ? 15 : 12.5;
  return {serif:true,outlineWidth:large ? 2.6 : 2.2,fontSize,weight:selected ? 700 : 500,spacing:fontSize*(large ? .14 : .08),alpha:selected ? 1 : .94};
}
const capitalCategory = (entity,index) => metroMapPointAppearance(entity,index)?.category || mapPointCategoryIds(entity,index)[0];
function capitalGroup(entity,category) {
  return MAP_POINT_GROUPS.find(group => group.categoryIds.includes(category))?.id || 'other';
}
function schoolPointColor(entity, theme) {
  const raw = resolvePlaceTaxonomyNode(entity)?.id || entity?.typeId || entity?.materialTypeId || entity?.classificationId || entity?.typePathIds?.at(-1);
  if (raw === 'IN_C000509') return theme === 'night' ? '#5eead4' : '#0f766e';
  if (raw === 'IN_C000517') return theme === 'night' ? '#7ec2fa' : '#1d4ed8';
  if (raw === 'IN_C000539') return theme === 'night' ? '#b4bcff' : '#4338ca';
  return null;
}
function capitalPointColor(entity, pal, theme, index) {
  const geographic = capitalGeographicColor(entity,theme,isLivingArea(entity));
  if (geographic) return geographic;
  const appearance = metroMapPointAppearance(entity,index);
  const stamp = spatialBadgeGraphic(appearance?.iconId);
  if (stamp) return stamp.ink;
  const school = schoolPointColor(entity, theme);
  if (school) return school;
  const category = appearance?.category || mapPointCategoryIds(entity,index)[0];
  return capitalPrefixColor(category,theme) || capitalCategoryColor(capitalGroup(entity,category),pal);
}

export function paintEntityCircleIcon(canvas,entity,theme='day',index) {
  const dpr=canvas.ownerDocument?.defaultView?.devicePixelRatio || 1;
  canvas.width=canvas.height=Math.max(1,Math.round(26*dpr));
  const iconContext=canvas.getContext?.('2d');
  if (!iconContext) return;
  iconContext.setTransform(canvas.width/26,0,0,canvas.height/26,0,0);
  const pal=capitalMapPalette(theme);
  drawCircleIcon(iconContext,entity,13,13,11.5,pal,capitalPointColor(entity,pal,theme,index),index);
}

// LJ-NATIONAL-MAP-01: canvas viewport; selection and name append are separate actions.
export function createNationalMap(container, { catalog, interactionViewport, viewportScope = 'map-viewport', preparationSize, getLivingAreaFrame = () => null, getCastFrame, getFocusFrame, onSelect = () => {}, onSearchHover, onAppend = () => {}, onEmptyClick = () => {}, isCastRosterOpen, onError = () => {}, onViewChange = () => {}, onCameraFrame, onPickPosition = () => {}, onPickListChange, revealFacilityChildren, onEndpoint, getRouteEndpoints, onOpenDetail, onDeselect = null, getPickObstacles = () => [], getSearchObstacles } = {}) {
  if (!container || !catalog) throw new Error('地图缺少容器或资料目录');
  const canvas = container.ownerDocument.createElement('canvas');
  canvas.setAttribute('aria-label', '活点地图 地图，可拖动、缩放和选择地点');
  canvas.setAttribute('role', 'img');
  Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', touchAction: 'none', cursor: 'grab' });
  if (!container.style.position) container.style.position = 'relative';
  container.appendChild(canvas);
  const mainContext = canvas.getContext('2d'), handlers = [], paths = new Map(), overlayPaths = new Map(), touches = new Map();
  let ctx = mainContext, groupInk, setOpenGroupInk;
  let geographyClip, pickGeography, pickGeographyView, pickSizeObserver;
  let hiddenGroupHits = [];
  function releaseGroupInk() {
    setOpenGroupInk = null;
    hiddenGroupHits = [];
    if (!groupInk) return;
    groupInk.width = groupInk.height = 0;
    groupInk.remove();
    groupInk = null;
  }
  // LJ-R27-TEXT-WIDTH: layout, outline and fill share advances until the font changes.
  const textWidths = new Map();
  let fontVersion = 0, fontDirty = false, resizeAwaitingView = false;
  function measureWidth(text, spacing = 0) {
    const key = ctx.font + '\u0000' + spacing + '\u0000' + text;
    if (textWidths.has(key)) return textWidths.get(key);
    let result;
    if (spacing) {
      const chars = Array.from(text);
      result = chars.reduce((sum, ch) => sum + measureWidth(ch), 0) + Math.max(0, chars.length - 1) * spacing;
    } else result = ctx.measureText(text).width;
    if (textWidths.size >= 4000) textWidths.delete(textWidths.keys().next().value);
    textWidths.set(key, result);
    return result;
  }
  function paintSpacedText(text, x, y, spacing, align = 'left', stroke = false) {
    let cursor = align === 'center' ? x - measureWidth(text, spacing) / 2 : x;
    for (const char of text) {
      if (stroke) ctx.strokeText(char, cursor, y);
      else ctx.fillText(char, cursor, y);
      cursor += measureWidth(char) + spacing;
    }
  }
  let width = 800, height = 500, center = [0, 0], scale = 1, detail = 'standard', mode = 'detail', code = 'metro', map = null, focusRegionCode = null;
  // LJ-PORTRAIT-MAP-BACKGROUND: the canvas continues below the interactive map's center.
  let viewportHeight = height;
  let originalRails=[],personalRailways=[];
  function applyRailways(){
    if(!map?.capitalRailVersion)return;
    const railways=personalMapRailways(originalRails,personalRailways,([longitude,latitude])=>projectCoordinates({longitude,latitude},catalog.projection()));
    map={...map,railways};
  }
  let selected = null, route = [null, null], visible = [], roads = [], dead = false, regionEpoch = 0, viewEpoch = 0, pendingRefresh = null, frame = null;
  let railNetwork, railNetworkRead, railHits=[], retainRailCamera=false, railEnds=null;
  let journeyEstimate=null, journeyFrom=null, journeyTo=null, journey=null;
  const journeyOwners=new WeakMap();
  let layoutActive = true, refreshOnReturn = false;
  const preparedViews=[];
  let completedQuota = null, quotaReadyEpoch = -1;
  // LJ-R47-MAP-CONTINUITY: a zoom inherits only named winners of the last settled geographic frame.
  function quotaPriority() {
    const last = completedQuota;
    if (!last || last.regionEpoch !== regionEpoch || last.detail !== detail || last.focus !== focusRegionCode ||
        last.visibility !== visibilityKey || last.hidden !== hiddenIds || last.marks !== facilityMarkRevision ||
        last.reading !== readingFilter || mode === 'schem') return null;
    if (last.scale === scale && last.center[0] === center[0] && last.center[1] === center[1]) return last.priority;
    return last.mode === mode && scale > last.scale + 1e-6 && scale / last.scale <= 4 ? last.winners : null;
  }
  let presentationAnchors = new Map(), anchorPairs = new Map();
  const renderedRegionIds = new Set();
  // LJ-DISTRICT-LABELS-20261031: readable district names share one anchor slot and last four zoom steps beyond ordinary street detail.
  const pairOf = entity => anchorPairs.get(entity?.id) || anchorPairs.get(entity?.legacyPlaceId);
  const displayEntity = entity => { if (isLivingArea(entity)) return entity; const pair = pairOf(entity); return pair ? mapLevelPolicy(mode, scale).regionAnchor ? pair.anchor : pair.region : entity; };
  const anchorOf = entity => pairOf(entity) ? displayEntity(entity) : presentationAnchors.get(entity?.id) || presentationAnchors.get(entity?.legacyPlaceId);
  const roleOf = (entity, displayMode = mode) => { if (entity?.livingAreaRole === 'large' || map?.capitalRailVersion === 1 && entity?.livingAreaRole === 'small') return 'region'; const role = mapPointRole(anchorOf(entity) || entity); return pairOf(entity) && mapLevelPolicy(displayMode, scale).regionAnchor && role === 'ordinary' ? 'featured' : role; };
  const stripAreaSuffix = name => { const s = String(name || '').replace(CAPITAL_AREA_SUFFIX, ''); return s.length >= 2 && !/[站駅]$/.test(s) ? s : name; };
  const displayName = entity => { const row = anchorOf(entity) || entity; return roleOf(entity) === 'region' ? mapLevelPolicy(mode, scale).near ? row.name : row.shortName || stripAreaSuffix(row.name) : entity.name; };
  let drag = null, lastTouch = null, pinch = null, suppressDoubleClickUntil = 0, pendingDeselect = null, refreshDeferred = false, readingView = null, labelHits = [];
  let tapsSinceDrag = 2;
  let labelCandidates = [], markerRects = [], shownLabelKeys = new Set(), wheelActive = false;
  let overlays = null, overviewLand = [], overviewPromise, theme = 'day', palette = mapPalette(theme);
  let landRevision = 0;
  const paintLandSeams = createJapanLandSeamPainter(() => { ++landRevision; if (!dead) schedule(); }, onError);
  let typeIndex, pointVisibility = normalizeMapPointVisibility(), visibilityKey = JSON.stringify(pointVisibility);
  let hasSize = false, pendingFit = null, pendingFitAvoidControls = false, outline = null, locateEpoch = 0;
  // LJ-LIVING-AREA-FOCUS-20261118: only explicit location owns a temporary outline, independent of the details selection.
  let livingFocusId = null, contextLivingOutline = null;
  let livingAreaDrawing = null, rangeStroke = null;
  const outlinePaths = new Map(), contextOutlinePaths = new Map(), drawingPaths = new Map();
  function releaseLivingFocus(nextId = null) {
    let cleared = false;
    if (nextId == null && contextLivingOutline) {
      contextLivingOutline = null;
      contextOutlinePaths.clear();
      cleared = true;
    } else if (nextId && contextLivingOutline && contextLivingOutline.id !== nextId) {
      contextLivingOutline = null;
      contextOutlinePaths.clear();
      cleared = true;
    }
    if (livingFocusId && nextId !== livingFocusId) {
      ++locateEpoch;
      livingFocusId = null;
      if (outline?.livingArea) {
        if (pendingFit === outline.b) pendingFit = null;
        outline = null;
        outlinePaths.clear();
        if (map && hasSize) onViewChange(getView());
        cleared = true;
      }
    }
    if (cleared) schedule();
  }
  let searchResults = [], searchHits = [], pendingSearchResults = null, hoveredSearchId = null;
  let hoveredPin = null;
  let markerTopHost = null;
  let expandedSearch = null;
  let overviewPage = '', previousCore = null;
  // LJ-PLACE-MAP-EDIT-20261102: hidden markers stay out of every point layer; picks remain draft-only.
  let hiddenIds=new Set(),hiddenData={},positionPicking=false,pickedPosition=null,pickReferenceEntity=null;
  let lastCrumbSignature='',lastCrumbWidthText='',crumbActions=new Map();
  const hidden=entity=>isHiddenPlace(entity,hiddenIds,hiddenData)||isHiddenPlace(pairOf(entity)?.region,hiddenIds,hiddenData)||isHiddenPlace(pairOf(entity)?.anchor,hiddenIds,hiddenData);
  let favoritePlaceIds = new Set(), bodyPlaceIds = new Set(), prosePlaceIds = new Set(), contextAreas = [], viewportAnchors = [], priorityRoles = {}, countedAnchors = {}, sourceLayers = {};
  const viewHistory = [];
  let lastBuildingTap=null;
  let capitalMarkers = [], capitalClusters = [], pickLayer = null, pickBackdrop = null, pickState = null, pickToken = 0, breadcrumb = null;
  const facilityGroups = new Map(), facilityGroupReads = new Map();
  let lastPlaceEditRevision;
  // The buildings of the view on screen and of the view being read stay in that cache whatever their number.
  let facilityGroupsShown = new Set(), facilityGroupsWanted = new Set();
  // Buildings that stand in for a saved member in the frame being drawn; facilityOccupancy names them.
  let facilityStars = new Set(), facilityContents = new Set(), facilityMarkRevision=0;
  // LJ-AREA-BREADCRUMB-20261122: the breadcrumb names the small area whose outline holds the view center and the
  // large area that small area belongs to. Outlines and parents missing from the current anchors are read once and kept.
  const areaOutlines = new Map(), areaParents = new Map();
  let breadcrumbView=null;
  function areaRecord(cache, id, load) {
    if (cache.has(id)) {
      const known=cache.get(id); cache.delete(id); cache.set(id,known); return known;
    }
    const reading=Promise.resolve().then(load).catch(() => null).then(value => {
      if (!dead && cache.get(id)===reading) cache.set(id,value || null);
      return value || null;
    });
    cache.set(id,reading);
    if (cache.size>64) cache.delete(cache.keys().next().value);
    return reading;
  }
  const areaOutline = area => catalog.livingAreaBoundary ? areaRecord(areaOutlines, area.id, async () => {
    const boundary = await catalog.livingAreaBoundary(area);
    return boundary?.d ? { b: boundary.b, segments: pathSegments(boundary.d) } : null;
  }) : null;
  const areaParent = (id, shown) => shown.find(area => area.id === id) || (catalog.resolveLight ? areaRecord(areaParents, id, () => catalog.resolveLight(id)) : null);
  const identityHas = (set, entity) => entity && [entity.id, entity.legacyPlaceId, ...(entity.sourceIds || []), ...(entity.allSourceIds || [])].some(id => id && set.has(id));
  const favoriteOf = entity => identityHas(favoritePlaceIds, entity);
  let readingFilter=false, hasContent=null;
  const bodyOf = entity => identityHas(bodyPlaceIds, entity) || (entity?.exclusiveEntries?.length && hasContent?.(entity));
  const opacityOf = (entity,active=false) => {
    if (readingFilter && entity && !active && entity.id!==selected?.id && !route.some(end=>end?.id===entity.id) && !contentMarkOf(entity) && ['ordinary','featured','station'].includes(roleOf(entity))) return .24;
    if (!active && entity && selected?.id && entity.id!==selected.id && !selected.isAdministrative && selected.type!=='行政区' && !isLivingArea(selected) && !searchResults.length && scale >= 1.6 && !route.some(end=>end?.id===entity.id) && ['ordinary','featured'].includes(roleOf(entity))) return .8;
    return 1;
  };
  const memberRepresentedOf = entity => favoriteOf(entity) || bodyOf(entity);
  const compareBuildingMembers = (a,b) => capitalTenantTier(a,bodyOf(a),favoriteOf(a)) - capitalTenantTier(b,bodyOf(b),favoriteOf(b)) ||
    String(a.id).localeCompare(String(b.id));
  const emphasizedOf = entity => bodyOf(entity) || (favoriteOf(entity) && roleOf(entity) !== 'ordinary');
  let tenantBuildings={}, buildingKinds={};
  const isNamedVenue = entity => buildingKinds[entity?.id]==='venue';
  const starOf = entity => favoriteOf(entity) || facilityStars.has(entity?.id) || isNamedVenue(entity) && entity.capitalFavoriteContainer;
  const contentMarkOf=entity=>bodyOf(entity) || facilityContents.has(entity?.id) || isNamedVenue(entity) && entity.capitalContentContainer;
  const rimBadge = (entity, x, y, rim) => placeMarkGeometry(starOf(entity), contentMarkOf(entity), x, y, rim);
  const iconPaintRadius = (radius, selected) => radius + (selected ? 3 : radius >= 11 ? 0.825 : 0.725);
  const iconBadge = (entity, x, y, radius, selected) => rimBadge(entity,x,y,iconPaintRadius(radius,selected));
  const searchBadge = (entity, x, y, radius) => rimBadge(entity, x, y, radius + 1);
  const leadingOf = entity => starOf(entity) || contentMarkOf(entity);
  // LJ-STATION-MEMBER-STAR-20261124: a station can represent a saved member without becoming a saved place itself.
  const holdsMarkedMember=row=>row?.capitalFavoriteContainer || row?.capitalContentContainer;
  const stationContainer = row => row?.mapRole === 'station' && Boolean(row?.capitalFavoriteContainer);
  const emphasizedStation = row => favoriteOf(row) || stationContainer(row);
  const stationMemberGroup = row => row?.mapRole === 'station' && holdsMarkedMember(row);
  const maxScale = () => map?.capitalRailVersion === 1 ? CAPITAL_MAX_SCALE : 120;
  const coarseLayout = () => globalThis.matchMedia?.('(pointer: coarse)')?.matches || width < 560;
  let paintedView = null, dragPreview = null, gestureRaster = null;
  let restoreModeFrame = null;
  let splitResize = null;
  const frameRequest = globalThis.requestAnimationFrame || (fn => setTimeout(fn, 16));
  const frameCancel = globalThis.cancelAnimationFrame || clearTimeout;
  const castFrames = createCameraFrames(onCameraFrame), castFlights = createCastFlights(frameRequest, frameCancel);
  let castExtent = null, castPreview = false, castOwner = null;
  function cancelCastFlight() { castFlights.cancel(); castPreview = false; castOwner = null; }
  function publishCameraFrame() {
    castFrames.publish('japan:'+code+':'+mode,width/2-center[0]*scale,viewportHeight/2-center[1]*scale,
      scale,scale,width,viewportHeight);
  }
  let wheelFrame = null, wheelDelta = 0, wheelPoint, wheelTime, cameraIslands = [], cameraPlace = null;
  const wheelSettleMs=190;
  let wheelReference=null, wheelCeiling=null, verifyWheelView=false;
  const cameraRings = new WeakMap();
  const project = value => {
    const point = projectCoordinates(Array.isArray(value) ? { longitude: value[0], latitude: value[1] } : value, catalog.projection());
    return point?.every(Number.isFinite) ? point : null;
  };
  const xy = entity => {
    const anchor = anchorOf(entity);
    if (map?.capitalRailVersion===1 && entity?.personalEdited && entity.coordinates) return project(entity.coordinates);
    return project(anchor?.displayAnchorCoordinates || entity?.displayAnchorCoordinates || entity?.coordinates || anchor?.coordinates);
  };
  const screen = point => [(point[0] - center[0]) * scale + width / 2, (point[1] - center[1]) * scale + viewportHeight / 2];
  const screenPoint = entity => { const point = xy(entity); return point ? screen(point) : null; };
  const world = point => [(point[0] - width / 2) / scale + center[0], (point[1] - viewportHeight / 2) / scale + center[1]];
  const bounds = (bottom = height) => [center[0] - width / scale / 2, center[1] - viewportHeight / scale / 2, center[0] + width / scale / 2, center[1] + (bottom - viewportHeight / 2) / scale];
  // LJ-R26-PAN-LABELS: the neighbours of an edge label participate before they enter the viewport.
  const labelMargin = () => map?.capitalRailVersion===1 && mode!=='schem' && scale>=.45 ? 160 : 0;
  const localPoint = event => { const r = dragPreview?.rect || canvas.getBoundingClientRect(); return [event.clientX - r.left, event.clientY - r.top]; };
  function coordinatesAt(point) {
    const projection=catalog.projection(), [x,y]=world(point);
    if (!projection?.xScale || !projection?.yScale) return null;
    return [(x-projection.xOffset)/projection.xScale,(y-projection.yOffset)/projection.yScale];
  }
  function drawingOutline(geometry) {
    const ring=geometry?.coordinates?.[0]?.map(project);
    if (!ring?.length || ring.some(point=>!point)) return null;
    const x=ring.map(point=>point[0]), y=ring.map(point=>point[1]);
    return {b:[Math.min(...x),Math.min(...y),Math.max(...x),Math.max(...y)],d:'M'+ring.join('L')+'Z'};
  }
  const path = (d, cache = paths) => { if (typeof Path2D === 'undefined') return null; if (!cache.has(d)) cache.set(d, new Path2D(d)); return cache.get(d); };
  function insideGeographyClip(row) {
    const b=row.b, view=geographyClip;
    return !b || b[2]>=view[0] && b[0]<=view[2] && b[3]>=view[1] && b[1]<=view[3];
  }
  function drawPath(record, fill, stroke, strokeWidth, cache = paths) {
    // LJ-MAP-VIEWPORT-GEOMETRY-20261031: preserve source bounds and skip only offscreen geometry.
    const b = record.b, view = geographyClip || bounds(), margin = strokeWidth / scale;
    if (b && (b[2] < view[0] - margin || b[0] > view[2] + margin || b[3] < view[1] - margin || b[1] > view[3] + margin)) return;
    const p = path(record.d, cache); if (!p) return;
    if (fill) { ctx.fillStyle = fill; ctx.fill(p); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = strokeWidth / scale; ctx.stroke(p); }
    return true;
  }
  // LJ-MAP-STABLE-LABELS-20261031: fixed positions share measured collision space; gestures only retain existing names until settled.
  const overlaps = (a, b) => a.left < b.right + 2 && a.right > b.left - 2 && a.top < b.bottom + 2 && a.bottom > b.top - 2;
  function rectangleIndex() {
    const cells = new Map(), all = [], size=64;
    function visit(rect,fn) {
      for(let x=Math.floor((rect.left-2)/size);x<=Math.floor((rect.right+2)/size);x++)
        for(let y=Math.floor((rect.top-2)/size);y<=Math.floor((rect.bottom+2)/size);y++)
          if(fn(x+','+y))return true;
      return false;
    }
    return {
      add(rect){all.push(rect);visit(rect,key=>{if(!cells.has(key))cells.set(key,[]);cells.get(key).push(rect);});},
      remove(rect){
        const index=all.indexOf(rect);if(index<0)return;
        all.splice(index,1);
        visit(rect,key=>{const rows=cells.get(key);rows.splice(rows.indexOf(rect),1);});
      },
      hits(rect,accept){return visit(rect,key=>cells.get(key)?.some(other=>(!accept||accept(other))&&overlaps(rect,other)));},
      forEachOverlap(rect,fn){
        const seen=new Set();
        visit(rect,key=>{for (const other of cells.get(key) || []) if (!seen.has(other) && overlaps(rect,other)) { seen.add(other);fn(other); }});
      },
      rectangles(){return all;},
      fork(){const copy=rectangleIndex();for(const rect of all)copy.add(rect);return copy;},
    };
  }
  function paintLabels() {
    const placed = rectangleIndex(), markers=rectangleIndex(), areaLabels=rectangleIndex(), next = new Set(), interacting = touches.size > 0 || wheelActive;
    markerRects.forEach(rect=>markers.add(rect));
    // LJ-MAP-CLOSE-ICON-SPACE-20261101: close ultra icons take space before unselected names.
    const iconsFirst = mode === 'ultra' && mapLevelPolicy(mode, scale).close;
    labelCandidates.sort((a, b) => a.priority - b.priority || a.rank - b.rank || Number(shownLabelKeys.has(b.key)) - Number(shownLabelKeys.has(a.key)) || a.key.localeCompare(b.key));
    for (const candidate of labelCandidates) {
      if (next.has(candidate.key)) continue;
      if (interacting && !candidate.active && !shownLabelKeys.has(candidate.key)) continue;
      const avoidIcons = map.capitalRailVersion === 1 ? !candidate.active && candidate.entity : candidate.entity?.livingAreaRole === 'large' || iconsFirst && !candidate.active;
      if (avoidIcons && markers.hits(candidate.rect,rect => rect.id !== candidate.entity?.id && (map.capitalRailVersion !== 1 || rect.priority <= candidate.priority))) continue;
      if (map.capitalRailVersion===1 && candidate.entity && (candidate.rect.left < 0 || candidate.rect.right > width || candidate.rect.top < 0 || candidate.rect.bottom > height)) continue;
      if (map.capitalRailVersion===1 && candidate.entity?.livingAreaRole && !candidate.active) {
        const gap=mode==='schem'?34:scale<1.5?30:12;
        const {left,right,top,bottom}=candidate.rect;
        if (areaLabels.hits({left:left-gap,right:right+gap,top:top-gap/2,bottom:bottom+gap/2})) continue;
      }
      if (placed.hits(candidate.rect)) continue;
      placed.add(candidate.rect); next.add(candidate.key); candidate.draw();
      if (candidate.entity?.livingAreaRole) areaLabels.add(candidate.rect);
      if (candidate.entity) {
        labelHits.push({ entity: candidate.entity, ...candidate.rect });
        if (roleOf(candidate.entity) === 'region' && !candidate.active) renderedRegionIds.add(candidate.entity.id);
      }
    }
    shownLabelKeys = next;
  }
  const ranking = new Map();
  const displayIdentityKeys = new WeakMap();
  function pointPriority(entity, layer) {
    let scores=ranking.get(layer);
    if (!scores) { scores=new WeakMap(); ranking.set(layer,scores); }
    if (!scores.has(entity)) scores.set(entity,capitalPointPriority(entity,layer,scale));
    return scores.get(entity);
  }
  function uncovered(x, y, controls) {
    return x >= 0 && x < width && y >= 0 && y < viewportHeight &&
      !controls.some(r => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
  }
  function displayPoints(controls) {
    ranking.clear();
    const capital = map?.capitalRailVersion === 1, view=bounds();
    const eligible = entity => entity && !hidden(entity) && (capital || livingAreaMapVisible(entity,view)) && (roleOf(entity) === 'region' || isMapPointVisible(entity, pointVisibility,typeIndex)) && xy(entity);
    const active = deduplicateMapPoints([selected, ...route].map(displayEntity).filter(eligible));
    const policy = mapLevelPolicy(mode,scale);
    const occupancy = capital ? facilityOccupancy(policy) : { closed:new Set(),starred:new Set(),contented:new Set() };
    facilityStars = occupancy.starred;
    facilityContents=occupancy.contented;
    const available = visible.map(displayEntity).filter(entity => eligible(entity) && !occupancy.closed.has(entity.id) &&
      (!capital || capitalLevelShown(entity,policy)));
    // Choose the same representative even if its old ID or alternate name also occurs behind a panel.
    let ordinary = deduplicateMapPoints([...active, ...available], displayIdentityKeys).slice(active.length);
    if (controls) ordinary = ordinary.filter(entity => isLivingArea(entity) || uncovered(...screen(xy(entity)), controls));
    if (capital) {
      const ordered=ordinary.map(entity=>({entity,rank:pointPriority(entity,mode)}));
      ordered.sort((a,b) => b.rank-a.rank || (b.entity.childCount || 0)-(a.entity.childCount || 0) || a.entity.id.localeCompare(b.entity.id));
      ordinary=ordered.map(item=>item.entity);
    } else ordinary.sort((a, b) => {
      const left = pairOf(a)?.region || anchorOf(a) || a, right = pairOf(b)?.region || anchorOf(b) || b, roleOrder = mapRolePriority(left) - mapRolePriority(right);
      return roleOrder || (mapPointRole(left) === 'region' ? (left.displayPriority ?? 1000) - (right.displayPriority ?? 1000) || a.id.localeCompare(b.id) : 0);
    });
    return [...ordinary.map(entity => ({ entity, active: false })), ...active.reverse().map(entity => ({ entity, active: true, isSelected: sameMapPoint(entity, displayEntity(selected)),
      roles: route.map((endpoint, i) => sameMapPoint(entity, displayEntity(endpoint)) ? i ? '终点' : '起点' : '').filter(Boolean) }))];
  }
  function facilityGroupOpen(record) {
    if (!record || record.members.length < 2) return true;
    const positioned = record.members.map(member => xy(member)).filter(Boolean);
    if (positioned.length < 2) return true;
    const middle = values => {
      const sorted = [...values].sort((a, b) => a - b), half = Math.floor(sorted.length / 2);
      return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
    };
    const cx = middle(positioned.map(point => point[0])), cy = middle(positioned.map(point => point[1]));
    const radius = middle(positioned.map(point => Math.hypot(point[0] - cx, point[1] - cy)));
    if (!(radius > 0)) return false;
    return (2 * radius * scale) ** 2 / positioned.length >= 55 ** 2;
  }
  // LJ-STATION-RING-BANDS: station prose decorates its ring; only a favorite advances the ring's normal interchange threshold.
  function capitalLevelShown(entity, policy = mapLevelPolicy(mode, scale), otherRoles = true) {
    const role = roleOf(entity);
    if (role === 'station') return emphasizedStation(entity) ? capitalEmphasizedVisible(entity, mode, scale)
      : capitalStationAnchorVisible(entity, mode, scale);
    return buildingTenantAllowed(entity,mode);
  }
  const usesQuota = () => scale>=.45;
  let frameProfiles=null;
  function quotaProfile(entity) {
    if (frameProfiles?.has(entity)) return frameProfiles.get(entity);
    const owner=tenantBuildings[entity.id];
    let profile=null;
    if (owner!=='venue' || scale>=155) {
      const written=identityHas(prosePlaceIds,entity), favorite=Boolean(favoriteOf(entity));
      profile=capitalCandidateProfile(entity,{scale,written,favorite});
      if (profile && owner==='ordinary' && capitalTenantTier(entity,written,favorite)<3) profile={...profile,layer:3};
      const supplied=sourceLayers[entity.id] || 2;
      if (profile && supplied>profile.layer) profile={...profile,layer:supplied};
    }
    frameProfiles?.set(entity,profile);
    return profile;
  }
  function buildingTenantAllowed(entity,layer) {
    if (usesQuota() && !isLivingArea(entity)) {
      const profile=quotaProfile(entity);
      return Boolean(profile && profile.layer<=({map:2,detail:3,ultra:4}[layer] || 0));
    }
    const owner=tenantBuildings[entity.id], written=bodyOf(entity), favorite=favoriteOf(entity);
    if (owner==='venue' && scale<155) return false;
    if (scale>=5.2 && isNamedVenue(entity) && (entity.capitalFavoriteContainer || entity.capitalContentContainer)) return layer!=='schem';
    if (owner==='ordinary' && scale>=2.9 && capitalTenantTier(entity,written,favorite)<3) return layer==='detail' || layer==='ultra';
    return capitalModeAllows(entity,layer,scale,written,favorite);
  }
  function facilityParentPlaced(entity) {
    if (!entity || (entity.kind !== 'facility' && !stationMemberGroup(entity)) || hidden(entity) || !isMapPointVisible(entity, pointVisibility,typeIndex)) return false;
    return capitalLevelShown(entity, undefined, false);
  }
  // LJ-FACILITY-OCCUPANCY-20261122: a visible building represents the favorites and prose of members hidden
  // inside it. Independently drawn stations, anchors, the selection and route ends keep their own marks.
  const sharedFacilityGroup = (parent,anchorIds) => holdsMarkedMember(parent) ||
    memberRepresentedOf(parent) && !anchorIds.has(parent.id);
  function facilityOccupancy(policy) {
    const closed = new Set(), starred = new Set(), contented=new Set(), current = new Map([...visible, ...viewportAnchors].map(row => [row.id, row]));
    // LJ-R13-STABLE-MARKS: the installed anchor role and zoom decide whether a member stands alone, even beyond the current screen.
    const withRole = row => {
      if (!row) return row;
      const basis = priorityRoles[row.id] || current.get(row.id);
      if (!basis?.mapPriority && !basis?.mapRole) return row;
      return { ...row, mapPriority:basis.mapPriority, anchorRole:basis.anchorRole, mapRole:basis.mapRole,
        childCount:basis.childCount, railLineCount:basis.railLineCount, displayAnchorCoordinates:basis.displayAnchorCoordinates || row.displayAnchorCoordinates };
    };
    const anchorIds = new Set(viewportAnchors.map(row => row.id));
    function entryLayer(row) {
      if (roleOf(row) === 'station') return 1;
      if (usesQuota()) return quotaProfile(row)?.layer || 4;
      const source = sourceLayers[row.id] || 2;
      const written = bodyOf(row), favorite = favoriteOf(row);
      if (source <= 2 && capitalModeAllows(row,'map',scale,written,favorite)) return 2;
      if (source <= 3 && capitalModeAllows(row,'detail',scale,written,favorite)) return 3;
      return 4;
    }
    const picked = [selected, ...route].filter(Boolean);
    const represented = row => memberRepresentedOf(row) && !hidden(row) && isMapPointVisible(row, pointVisibility,typeIndex) && !(xy(row) && picked.some(entity => sameMapPoint(entity, row)));
    const inherit = (id,row)=>{if(favoriteOf(row))starred.add(id);if(bodyOf(row))contented.add(id);};
    const tops = [], representedSections = new Set();
    // LJ-R29-VIEW-GROUPS: the current viewport owns the set used for layout.
    for (const id of facilityGroupsShown) {
      const record=facilityGroups.get(id);
      const parent = withRole(current.get(id) || record?.parent);
      if (!record && !parent?.favoriteStationSections?.length) continue;
      if (!facilityParentPlaced(parent)) continue;
      if (record) tops.push({ id, record, shut: !facilityGroupOpen(record) });
      for (const section of parent.favoriteStationSections || []) {
        representedSections.add(section.place.id);
        if (represented(section.place)) { inherit(id,section.place); closed.add(section.place.id); }
        const branch = (section.hasFavoriteMembers||section.hasContentMembers) && facilityGroupsShown.has(section.place.id) && facilityGroups.get(section.place.id);
        if (branch) tops.push({ id, record: branch, shut: !facilityGroupOpen(branch) });
      }
    }
    const shutIds = new Set(tops.filter(top => top.shut).map(top => top.id));
    const walk = (record, top, shut, trail) => {
      if (!record || trail.has(record.parent.id)) return;
      const next = new Set(trail).add(record.parent.id);
      for (const member of record.members) {
        if (representedSections.has(member.id)) continue;
        const row = withRole(member), nested = facilityGroupsShown.has(member.id) && facilityGroups.get(member.id), marked = top !== null && represented(row);
        const station = roleOf(row) === 'station';
        const anchored = ['facility','landmark'].includes(row.anchorRole || row.mapPriority);
        const owner = withRole(current.get(record.parent.id) || record.parent);
        const ownerLayer = sharedFacilityGroup(owner,anchorIds) ? entryLayer(owner) : 4;
        const tenant = current.get(member.id) || row;
        const independentTenant = tenantBuildings[row.id]==='ordinary' && (mode==='detail' || mode==='ultra') &&
          capitalTenantTier(tenant,bodyOf(tenant),favoriteOf(tenant))<3;
        const inherited = buildingKinds[owner.id]==='open' || independentTenant || sourceLayers[row.id] && entryLayer(row) < ownerLayer;
        if (shut && !station && !anchored && !inherited) closed.add(member.id);
        if (!marked && !nested) continue;
        // Besides the members of a collapsed building, a member without a position and one that the current mode
        // or band leaves out are not drawn on their own either, so their building stands in for them as well.
        const alone = (!shut || station || anchored || inherited) && Boolean(xy(row)) && capitalLevelShown(row, policy);
        if (marked && !alone) inherit(top,row);
        // A collapsed building drawn inside this one carries the star for what it holds itself.
        if (nested && !station && (shut || !alone)) walk(nested, alone && shutIds.has(row.id) ? null : top, shut, next);
      }
    };
    for (const top of tops) walk(top.record, top.id, top.shut, new Set());
    return { closed,starred,contented };
  }
  function facilityLabelSuffix(entity, anchored = false) {
    const count = countedAnchors[entity?.id] ?? entity?.directoryChildCount;
    const facility = anchored ? (entity?.anchorRole || entity?.mapPriority) === 'facility' : entity?.kind === 'facility';
    return facility && count > 1 ? '·下辖' + count + '处' : '';
  }
  function facilityHasMark(target,field,test,trail = new Set()) {
    const id = typeof target === 'string' ? target : target?.id;
    if (!id || trail.has(id)) return false;
    if (typeof target === 'object' && target[field]) return true;
    const record = facilityGroupsShown.has(id) && facilityGroups.get(id);
    if (!record) return false;
    const next = new Set(trail).add(id);
    return record.members.some(member => test(member) || facilityHasMark(member,field,test,next));
  }
  const facilityHasFavorite=entity=>facilityHasMark(entity,'capitalFavoriteContainer',favoriteOf);
  const facilityHasContent=entity=>facilityHasMark(entity,'capitalContentContainer',bodyOf);

  // LJ-MAP-VISUAL-20261031: reference zoom bands share screen-size markers and matching hit targets.
  const markerRadius = (role, active, policy) => role === 'region' ? 0 : role === 'featured' || mode === 'ultra' && role === 'ordinary' ? policy.close ? 11 : 9 : active ? 7 :
    role === 'station' ? policy.close ? 4.2 : 3.5 : policy.close ? 7 : 5.2;
  function dot(entity, active = false, label = false, color = null, text = displayName(entity) || '', isSelected = false) {
    if (map.capitalRailVersion !== 1 && !livingAreaMapVisible(entity, bounds()) || outline?.livingArea && outline.id === entity.id) return;
    const role = roleOf(entity), policy = mapLevelPolicy(mode, scale);
    if (role !== 'region' && !isMapPointVisible(entity, pointVisibility,typeIndex)) return;
    const p = xy(entity); if (!p) return;
    const [x, y] = screen(p); if (x < -200 || y < -30 || x > width + 200 || y > height + 30) return;
    const capital=map.capitalRailVersion===1;
    const priority=active ? isSelected ? -2 : -1 : capital ? capitalPointPriority(entity,mode) : undefined;
    const radius = markerRadius(role, active, policy)+(capital&&entity.interchange&&!active?1.5:0);
    if (radius > 0) markerRects.push({ id: entity.id, priority, left: x - radius, right: x + radius, top: y - radius, bottom: y + radius });
    ctx.save();ctx.globalAlpha=opacityOf(entity,active);
    ctx.fillStyle = color || (active ? palette.selected : role === 'featured' ? '#e4572e' : role === 'station' || role === 'region' ? palette.station : palette.point);
    const appearance = (role === 'featured' || role === 'ordinary') && metroMapPointAppearance(entity,typeIndex);
    const stampId = appearance?.iconId;
    if (spatialBadgeGraphic(stampId)) {
      drawMapPointIcon(ctx,stampId,x,y,radius * 2);
      if (active) {
        ctx.beginPath();ctx.arc(x,y,radius + 1,0,Math.PI*2);ctx.lineWidth=2;ctx.strokeStyle=color || palette.selected;ctx.stroke();
      }
    } else if (role === 'featured' || mode === 'ultra' && role === 'ordinary') {
      // LJ-FEATURED-PICTOGRAMS-20261031: curated landmarks retain their real category drawing, including selection.
      const category = appearance?.category || mapPointCategoryIds(entity,typeIndex)[0];
      const iconColors = theme === 'night' ? nightIconColors : categoryColors;
      const schoolTone = schoolPointColor(entity, theme);
      const iconColor = schoolTone || iconColors[category] || iconColors.other;
      ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = palette.halo; ctx.fill(); ctx.strokeStyle = active ? color || palette.selected : iconColor; ctx.lineWidth = active ? 2 : 1; ctx.stroke();
      drawMapPointIcon(ctx, mapPointIconId(entity,typeIndex), x, y, radius * 2, iconColor);
    } else if (role === 'ordinary' && !active) {
      // LJ-METRO-CATEGORIES-20261031: precise metro uses share existing marker geometry and palette.
      const category = appearance?.category || mapPointCategoryIds(entity,typeIndex)[0], glyph = appearance?.glyph || (category?.length === 1 ? category : category === 'bus' ? '交' : category === 'svc' ? '服' : '·');
      ctx.fillStyle = categoryColors[category] || categoryColors.other; ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = `${policy.close ? 11 : 8}px "LJ Sans", "Noto Sans CJK SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei UI", sans-serif`; ctx.fillText(glyph, x - measureWidth(glyph) / 2, y + (policy.close ? 4 : 3));
    } else if (role !== 'region') {
      ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2);
      if (role === 'station' && !active) { ctx.fillStyle = palette.halo; ctx.fill(); ctx.strokeStyle = palette.station; ctx.lineWidth = 1.5; ctx.stroke(); }
      else { ctx.fill(); ctx.strokeStyle = palette.halo; ctx.lineWidth = 2; ctx.stroke(); }
    }
    if (!capital && radius > 0) drawPlaceMark(ctx, placeMarkGeometry(starOf(entity), contentMarkOf(entity), x, y, radius, {centered:radius <= 2.5}), capitalMapPalette(theme));
    if (label || active) {
      const livingArea = entity.livingAreaRole === 'large';
      const fontSize = livingArea ? 16 : capital && entity.mapPriority==='smallArea' ? 13 : active ? 13 : role === 'region' ? 16 : policy.close ? role === 'ordinary' ? 14 : 15 : role === 'ordinary' ? 11 : role === 'station' ? 12 : 13;
      const font = `${!active && (role === 'region' || role === 'featured' || policy.close) ? '600 ' : ''}${fontSize}px "LJ Sans", "Noto Sans CJK SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei UI", sans-serif`;
      ctx.font = font;
      const offset = Math.max(13, radius + 6);
      const textWidth = measureWidth(text);
      const positions = livingArea || capital && (active || entity.mapPriority || entity.railTier) ? [[x + offset, y], [x - textWidth - offset, y], [x - textWidth / 2, y - 24], [x - textWidth / 2, y + 24]] : [[x + offset, y]];
      for (const [left, baseline] of positions) {
      const labelRect = { entity, left: left - 4, right: left + textWidth + 4, top: role === 'region' ? baseline - 14 : baseline - Math.max(12, fontSize - 3), bottom: baseline + (role === 'region' ? 13 : 11) };
      labelCandidates.push({ key: entity.id, entity, active, rect: labelRect, priority: priority ?? (livingArea ? 6 : active ? isSelected ? -2 : -1 : ({ region: 0, featured: 1, station: 2, ordinary: 3 })[role]), rank: capital ? -(entity.childCount || 0) : role === 'region' ? (anchorOf(entity) || entity).displayPriority ?? 1000 : 0, draw() {
        ctx.save();ctx.globalAlpha=opacityOf(entity,active);ctx.font = font;
        if (active && role !== 'region') { ctx.fillStyle = palette.selectedSurface; ctx.fillRect(left - 4, baseline - 10, textWidth + 8, 21); }
        else { ctx.strokeStyle = palette.halo; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeText(text, left, baseline + 5); }
        ctx.fillStyle = active ? palette.selectedText : role === 'featured' ? theme === 'night' ? '#ff8a65' : '#b8401f' : palette.text; ctx.fillText(text, left, baseline + 5);ctx.restore();
      } });
      }
    }
    ctx.restore();
  }
  function hideCapitalPickList(dismissed = false) {
    const wasOpen = Boolean(pickLayer);
    const returnTo = dismissed === true && pickState?.kind === 'generic' && pickState.returnTo;
    ++pickToken; pickState = null;
    if(wasOpen)setOpenGroupInk?.(null);
    releasePickGeography();
    if (pickLayer) { closeMapPager(pickLayer); pickLayer.remove(); pickLayer = null; }
    if (pickBackdrop) { pickBackdrop.remove(); pickBackdrop = null; }
    if (wasOpen) onPickListChange?.(false);
    if (returnTo) {
      const target=returnTo.isConnected && !returnTo.disabled && returnTo.getClientRects().length ? returnTo : canvas;
      if (target===canvas) canvas.tabIndex=-1;
      target.focus({preventScroll:true});
    }
  }
  const capitalAreaName = (area, full = false) => (!full && map?.areaLabels?.[area.id]) || area.name || area.n;
  function breadcrumbAreas([cx,cy],listed,anchors) {
    const prior=breadcrumbView;
    if (prior?.map===map && prior.x===cx && prior.y===cy && prior.scale===scale && prior.listed===listed &&
      prior.anchors===anchors && prior.hidden===hiddenIds && prior.data===hiddenData) return prior;
    const record=breadcrumbView={map,x:cx,y:cy,scale,listed,anchors,hidden:hiddenIds,data:hiddenData};
    const boxed = listed.filter(area => {
      const b = area.livingAreaBounds; return !hidden(area) && b && cx >= b[0] && cx <= b[2] && cy >= b[1] && cy <= b[3];
    });
    function areaAt(role) {
      const areas=boxed.filter(area=>(area.anchorRole || area.mapPriority)===role);
      const outlines=areas.map(areaOutline);
      function containing(shapes) {
        const holding=(x,y)=>areas.filter((_,i)=>{
          const shape=shapes[i]; if (!shape) return false;
          const [w,n,e,s]=shape.b;
          return x>=w && x<=e && y>=n && y<=s && pointInSegments(x,y,shape.segments);
        });
        let hits=holding(cx,cy);
        // A sub-pixel step resolves shared edges. Areas without a readable outline keep the box fallback.
        if (!hits.length && shapes.filter(Boolean).length>1) hits=holding(cx+.05/record.scale,cy+.03/record.scale);
        return hits.sort((a,b)=>String(a.id).localeCompare(String(b.id)))[0] || areas.find((_,i)=>!shapes[i]) || null;
      }
      return outlines.some(shape=>shape instanceof Promise) ? Promise.all(outlines).then(containing) : containing(outlines);
    }
    function findParent(small) {
      if (dead || record.map!==map) return;
      record.small=small;
      const large=small?.parentLargeAreaId ? areaParent(small.parentLargeAreaId,[...listed,...anchors]) : areaAt('largeArea');
      const keep=area=>{record.large=area && !hidden(area) ? area : null;};
      return large instanceof Promise ? large.then(keep) : keep(large);
    }
    const small=areaAt('smallArea');
    const pending=small instanceof Promise ? small.then(findParent) : findParent(small);
    if (pending) record.ready=pending.then(()=>{record.ready=null;});
    return record;
  }
  function capitalBreadcrumbRect(view, visible, band) {
    if (map?.capitalRailVersion !== 1 || band < 6) { if (breadcrumb) breadcrumb.hidden = true; breadcrumbView=null; return null; }
    const doc = canvas.ownerDocument || globalThis.document;
    if (!doc || !container.appendChild) return null;
    if (!breadcrumb) {
      breadcrumb = doc.createElement('div'); breadcrumb.className = 'lj-map-breadcrumb';
      Object.assign(breadcrumb.style, { position: 'absolute', top: '8px', left: '50%', transform: 'translateX(-50%)', zIndex: '4', pointerEvents: 'auto', whiteSpace: 'nowrap' });
      breadcrumb.addEventListener?.('click', event => {
        const btn = event.target?.closest?.('[data-map-crumb]');
        if (!btn) return;
        event.preventDefault?.(); event.stopPropagation?.();
        const act = crumbActions.get(btn.dataset.mapCrumb);
        act?.();
      });
      container.appendChild(breadcrumb);
    }
    const [cx,cy]=view.center;
    const admin = (map.land || []).filter(feature => feature.n && feature.n !== '所属未定地' && cx >= feature.b[0] && cx <= feature.b[2] && cy >= feature.b[1] && cy <= feature.b[3]).find(feature => pointInPathData(cx, cy, feature.d));
    const record=breadcrumbAreas(view.center,visible.contextAreas || contextAreas,visible.anchors || viewportAnchors);
    if (record.ready && record.redrawEpoch!==viewEpoch) {
      const epoch=record.redrawEpoch=viewEpoch;
      record.ready.then(()=>{if (!dead && epoch===viewEpoch && record===breadcrumbView && readingView===null) schedule();});
    }
    const {small,large}=record;
    const prefCode = admin?.code?.slice(0, 2) + '000';
    const prefInfo = admin?.code ? map.prefLabelPositions?.[prefCode] : null;
    const prefecture = prefInfo?.n;
    const smallName = small && capitalAreaName(small, true), largeName = large && capitalAreaName(large, true);
    const steps = [];
    if (prefecture) steps.push({ key: 'pref:' + prefCode, label: prefecture, run: () => {
      const adminNode = catalog.get?.('admin:' + prefCode) || catalog.get?.('admin:' + admin.code?.slice(0, 2));
      if (adminNode) { onSelect?.(adminNode); void locate(adminNode); }
      else if (Number.isFinite(prefInfo?.x) && Number.isFinite(prefInfo?.y)) { center = [prefInfo.x, prefInfo.y]; scale = Math.min(scale, 0.85); schedule(); changed(true); }
    } });
    if (admin?.n) steps.push({ key: 'admin:' + (admin.code || admin.n), label: admin.n, run: () => {
      const adminNode = admin.code && (catalog.get?.('admin:' + admin.code) || catalog.district?.('admin:' + admin.code));
      if (adminNode) { onSelect?.(adminNode); void locate(adminNode); }
      else if (admin.b?.length === 4) {
        center = [(admin.b[0] + admin.b[2]) / 2, (admin.b[1] + admin.b[3]) / 2];
        const span = Math.max(1, admin.b[2] - admin.b[0], admin.b[3] - admin.b[1]);
        scale = Math.max(0.45, Math.min(9.5, Math.min(width, viewportHeight) * 0.62 / span));
        schedule(); changed(true);
      }
    } });
    if (smallName) steps.push({ key: 'small:' + small.id, label: smallName, run: () => { onSelect?.(small); void locate(small, { showAreaOutline: true }); } });
    if (largeName && largeName !== smallName) steps.push({ key: 'large:' + large.id, label: largeName, run: () => { onSelect?.(large); void locate(large, { showAreaOutline: true }); } });
    // While an outline or a parent is still being read the previous line stays, so no guessed name flashes by.
    if (!record.ready || breadcrumb.hidden || !lastCrumbWidthText) {
      const fallback = CAPITAL_ZOOM_BANDS[band - 1].name;
      const sig = steps.length ? steps.map(s => s.key + ':' + s.label).join('|') : 'band:' + fallback;
      lastCrumbWidthText = steps.length ? steps.map(s => s.label).join(' · ') : fallback;
      if (sig !== lastCrumbSignature) {
        lastCrumbSignature = sig;
        crumbActions = new Map();
        if (typeof breadcrumb.appendChild !== 'function') {
          breadcrumb.textContent = lastCrumbWidthText;
        } else {
          if (typeof breadcrumb.replaceChildren === 'function') breadcrumb.replaceChildren();
          else breadcrumb.innerHTML = '';
          breadcrumb.textContent = steps.length ? '' : fallback;
          steps.forEach((step, idx) => {
            if (idx > 0) {
              const sep = doc.createElement('span');
              sep.className = 'lj-map-crumb-sep';
              sep.setAttribute?.('aria-hidden', 'true');
              sep.textContent = ' · ';
              breadcrumb.appendChild(sep);
            }
            const btn = doc.createElement('button');
            btn.type = 'button';
            btn.className = 'lj-map-crumb-btn';
            if (btn.dataset) btn.dataset.mapCrumb = step.key;
            btn.textContent = step.label;
            btn.title = `跳回「${step.label}」`;
            crumbActions.set(step.key, step.run);
            breadcrumb.appendChild(btn);
          });
        }
      }
    }
    breadcrumb.hidden = false;
    ctx.font = '500 11px "LJ Sans", "Noto Sans CJK SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei UI", sans-serif';
    const w = Math.min(width - 16, measureWidth(lastCrumbWidthText) + 22);
    return { left: (width - w) / 2, top: 6, right: (width + w) / 2, bottom: 32, id: '__breadcrumb' };
  }
  function paintCapitalScene(mapData, points, view, visible, controls) {
    const band = capitalZoomBand(scale), pal = palette, coarse = coarseLayout(), gap = coarse ? 10 : 8;
    const baseLabels = [], baseIcons = [], baseDots = [], baseRings = [], baseMarkers = [], activeLabels = [], activeIcons = [], activeRings = [];
    const activeLabelRequests = [];
    let solid = rectangleIndex(), placed = rectangleIndex();
    const activeIds = new Set(),coveredStationDots=new Set();
    const controlText = rectangleIndex();
    const controlRects=[...controls];
    for (const obstacle of controlRects) {
      controlText.add(obstacle);
      if (scale < 0.28) solid.add({...obstacle,kind:'control'});
    }
    const priority = quotaPriority();
    const layoutMargin=labelMargin();
    const breadcrumbRect = capitalBreadcrumbRect(view, visible, band);
    if (breadcrumbRect) {
      controlText.add(breadcrumbRect);
      if (!layoutMargin) solid.add(breadcrumbRect);
      controlRects.push(breadcrumbRect);
    }
    // LJ-R27-CONTROL-CULL: layout and picking share the uncovered part of the actual viewport.
    const pointFits=(x,y)=>uncovered(x,y,controlRects);
    const visiblePoints=[];
    for (const entry of points) {
      const world=xy(entry.entity);
      if (!world) continue;
      const [x,y]=screen(world);
      if (pointFits(x,y)) visiblePoints.push({...entry,x,y,mapX:world[0],mapY:world[1],role:roleOf(entry.entity)});
    }
    points=visiblePoints;
    // LJ-R28-MARKED-GROUP: reserve the whole street group before its marked member enters the higher map layer.
    const markedGroups = new Map(), neutralActive = new Map(), placedGroups=new Map();
    if ((mode==='ultra' || mode==='detail') && scale>=72) {
      const sites = new Map(), marked = [], activeSingles=[];
      const distance = mode==='ultra' && band>=8 ? 23 : 0;
      const key=(p,dx=0,dy=0)=>distance ? (Math.floor(p.x/distance)+dx)+','+(Math.floor(p.y/distance)+dy) : p.mapX+','+p.mapY;
      const mother=e=>e.kind==='facility' && (isNamedVenue(e) || (countedAnchors[e.id] ?? e.childCount)>1);
      for (const p of points) {
        if (p.role==='station' || p.role==='region' || isLivingArea(p.entity) || !capitalMapBaseName(p.entity)) continue;
        if (mode==='detail' && !buildingTenantAllowed(p.entity,mode)) continue;
        const k=key(p);if (!sites.has(k)) sites.set(k,[]);sites.get(k).push(p);
        if (favoriteOf(p.entity) || bodyOf(p.entity)) marked.push(p);
        else if (mode==='ultra' && p.active && !mother(p.entity)) activeSingles.push(p);
      }
      marked.sort((a,b)=>compareBuildingMembers(a.entity,b.entity));
      for (const p of [...marked,...activeSingles]) {
        if (markedGroups.has(p.entity.id) || neutralActive.has(p.entity.id)) continue;
        const members=[p.entity], span=distance ? 1 : 0;
        for(let dx=-span;dx<=span;dx++) for(let dy=-span;dy<=span;dy++) for(const other of sites.get(key(p,dx,dy)) || []) {
          if (other.entity.id===p.entity.id || markedGroups.has(other.entity.id) || neutralActive.has(other.entity.id)) continue;
          const exact=other.mapX===p.mapX && other.mapY===p.mapY;
          if (!exact && (!distance || mother(p.entity) || mother(other.entity) || Math.hypot(other.x-p.x,other.y-p.y)>distance)) continue;
          members.push(other.entity);
        }
        if (members.length<2) continue;
        if (favoriteOf(p.entity) || bodyOf(p.entity)) {
          members.sort(compareBuildingMembers);
          for(const member of members)markedGroups.set(member.id,members);
        } else if (members.length>=capitalClusterThreshold(scale) && members.every(e=>!mother(e) && capitalShopTier(e,bodyOf(e),favoriteOf(e))===1)) {
          members.sort(compareBuildingMembers);
          for (const member of members) neutralActive.set(member.id,members);
        }
      }
    }
    const textWidth = measureWidth;
    const expand = (rect, padding) => ({ ...rect, left: rect.left - padding, top: rect.top - padding, right: rect.right + padding, bottom: rect.bottom + padding });
    const intersects = (left, right) => left.left < right.right && left.right > right.left && left.top < right.bottom && left.bottom > right.top;
    const square = (x, y, radius) => ({ left: x - radius, top: y - radius, right: x + radius, bottom: y + radius });
    // LJ-R29-PICK-BADGE: one number denotes the complete list available at this position.
    function countBadge(x,y,radius,count) {
      if (!count || count<2) return null;
      const w=7+String(count).length*6,h=13, cx=x+radius*.75,cy=y-radius*.75;
      return {left:cx-w/2,right:cx+w/2,top:cy-h/2,bottom:cy+h/2,x:cx,y:cy,count};
    }
    const badgeBounds = (x, y, radius, badge) => {
      const rect = square(x, y, radius);
      if (badge) {
        rect.left = Math.min(rect.left, badge.left); rect.bottom=Math.max(rect.bottom,badge.bottom);
        rect.right = Math.max(rect.right, badge.right);
        rect.top = Math.min(rect.top, badge.top);
      }
      return rect;
    };
    const ringBadge = (entity, x, y, radius, selected) => rimBadge(entity, x, y, radius + (selected ? 1 : 0.75));
    const dotBadge = (entity, x, y, radius) => placeMarkGeometry(starOf(entity), contentMarkOf(entity), x, y, radius, { centered:true });
    const paintBadge=b=>drawPlaceMark(ctx,b,pal);
    const circleHitsRect=(x,y,r,rect)=>Math.hypot(Math.max(rect.left-x,0,x-rect.right),Math.max(rect.top-y,0,y-rect.bottom))<r;
    const circleFits=(x,y,r)=>x-r>=0 && y-r>=0 && x+r<=width && y+r<=viewportHeight &&
      !controlRects.some(rect=>circleHitsRect(x,y,r,rect));
    const labelFits=r=>r.left>=0 && r.top>=0 && r.right<=width && r.bottom<=viewportHeight && !controlText.hits(r,obstacle=>intersects(r,obstacle));
    const quotaRadius=(entity,profile)=>profile.layer===3 && scale<5.2 ? 7 :
      (entity.anchorRole || entity.mapPriority)==='landmark' ? (profile.rank>=500 ? 11 : 10) : 9;
    function iconGeometry(entity,x,y,radius,selected=false,group) {
      const paintRadius=iconPaintRadius(radius,selected),badge=iconBadge(entity,x,y,radius,selected);
      const number=countBadge(x,y,radius,group?.length),rect=badgeBounds(x,y,radius+(selected?3:0),badge);
      if(number){rect.right=Math.max(rect.right,number.right);rect.top=Math.min(rect.top,number.top);}
      return {x,y,paintRadius,badge,number,rect};
    }
    function iconFits(x,y,{paintRadius,badge,number}) {
      return circleFits(x,y,paintRadius) && (!badge || labelFits(badge)) && (!number || labelFits(expand(number,.5)));
    }
    function stationHitsRect(station,rect) {
      return circleHitsRect(station.x,station.y,station.radius,rect) || Boolean(station.badge && intersects(station.badge,rect));
    }
    function stationHitsIcon(station,icon) {
      return Math.hypot(station.x-icon.x,station.y-icon.y)<station.radius+icon.paintRadius ||
        Boolean(station.badge && circleHitsMark(icon.x,icon.y,icon.paintRadius,station.badge,pal)) ||
        Boolean(icon.badge && circleHitsMark(station.x,station.y,station.radius,icon.badge,pal)) ||
        Boolean(icon.number && circleHitsCount(station.x,station.y,station.radius,icon.number)) ||
        Boolean(station.badge && (icon.badge && intersects(station.badge,icon.badge) || icon.number && intersects(station.badge,expand(icon.number,.5))));
    }
    function iconsTouch(a,b) {
      if (!intersects(expand(a.rect,1),expand(b.rect,1)))return false;
      if (Math.hypot(a.x-b.x,a.y-b.y)<a.paintRadius+b.paintRadius ||
        a.badge && circleHitsMark(b.x,b.y,b.paintRadius,a.badge,pal) || b.badge && circleHitsMark(a.x,a.y,a.paintRadius,b.badge,pal) ||
        a.number && circleHitsCount(b.x,b.y,b.paintRadius,a.number) || b.number && circleHitsCount(a.x,a.y,a.paintRadius,b.number)) return true;
      if (![a.badge,a.number].some(x=>x&&[b.badge,b.number].some(y=>y&&intersects(expand(x,1),expand(y,1))))) return false;
      const other=inkPolygons(b,pal);
      return inkPolygons(a,pal).some(part=>other.some(next=>polygonsTouch(part,next)));
    }
    function iconTouchesLabel(icon,rect) {
      if(circleHitsRect(icon.x,icon.y,icon.paintRadius,rect)) return true;
      if(!(icon.badge && intersects(icon.badge,rect) || icon.number && intersects(expand(icon.number,.5),rect))) return false;
      const label={points:[[rect.left,rect.top],[rect.right,rect.top],[rect.right,rect.bottom],[rect.left,rect.bottom]],edge:0};
      return inkPolygons(icon,pal).some(part=>polygonsTouch(part,label));
    }
    const readableLabel=(entity,text)=>Boolean(capitalMapBaseName({name:text}) && (!entity || capitalMapBaseName(entity)));
    function attachedStart(center,cross,length,thickness,vertical,id,ignore,relaxStation,labelGap) {
      // Slide along the tangent while the text box still meets the icon's centre line.
      const [lo,hi,crossLo,crossHi]=vertical?['top','bottom','left','right']:['left','right','top','bottom'];
      let start=Math.max(2,center-length),end=Math.min((vertical?viewportHeight:width)-2,center+length);
      const strip={[lo]:start,[hi]:end,[crossLo]:cross,[crossHi]:cross+thickness};
      function exclude(rect,padding) {
        if (rect.id===id || strip[crossLo]>=rect[crossHi]+padding || strip[crossHi]<=rect[crossLo]-padding) return;
        if (rect[hi]+padding<=center) start=Math.max(start,rect[hi]+padding);
        else if (rect[lo]-padding>=center) end=Math.min(end,rect[lo]-padding);
        else end=start;
      }
      solid.forEachOverlap(expand(strip,2),r=>{
        if (ignore?.(r,strip)) return;
        if (relaxStation && r.secondary) {
          exclude(r.body,0);
        } else exclude(r,2);
      });
      placed.forEachOverlap(expand(strip,labelGap),r=>exclude(r,labelGap));
      controlText.forEachOverlap(strip,r=>exclude(r,0));
      return end-start<length ? null : Math.max(start,Math.min(end-length,center-length/2));
    }
    const previousIcons = rectangleIndex(), previousNames=rectangleIndex(), settledNames=new Set(),previousGeometry=new Map();
    const hasPreviousIcons = priority?.size > 0;
    if (hasPreviousIcons) {
      const seen = new Set();
      for (const entity of [...points.map(p=>p.entity), ...(visible.anchors || [])]) {
        if (!priority.has(entity.id) || seen.has(entity.id) || hidden(entity) || !isMapPointVisible(entity,pointVisibility,typeIndex)) continue;
        seen.add(entity.id);
        const profile = quotaProfile(entity), point = screenPoint(entity);
        if (!profile || profile.rank < 300 || !point || !pointFits(...point)) continue;
        const geometry=iconGeometry(entity,...point,quotaRadius(entity,profile),false,markedGroups.get(entity.id)||neutralActive.get(entity.id));
        if (!iconFits(...point,geometry)) continue;
        previousGeometry.set(entity.id,geometry);
        previousIcons.add({...geometry.rect,id:entity.id,rank:profile.rank});
        const before=priority.get(entity.id);
        const name={left:point[0]+before.left,right:point[0]+before.right,top:point[1]+before.top,bottom:point[1]+before.bottom,id:entity.id,rank:profile.rank};
        if (labelFits(name)) previousNames.add(name);
      }
    }
    const reservedName=(rect,id,rank=0)=>previousNames.hits(rect,r=>r.id!==id && r.rank>=rank && !settledNames.has(r.id));
    function addLabel(entity, text, x, y, options = {}, target = baseLabels) {
      if (!readableLabel(entity,text)) return false;
      const fs = options.fontSize || 11, weight = options.weight || 400, spacing = options.spacing || 0, radius = options.radius || 0;
      ctx.font = labelFont(weight,fs,options.serif);
      const lines=options.lines;
      const w = Math.ceil(lines ? Math.max(...lines.map(line=>textWidth(line,spacing))) : textWidth(text, spacing));
      const h = Math.ceil(fs + 4 + (lines ? fs + 2 : 0)), offset = options.offset ?? 3;
      if (w>width || h>viewportHeight) return false;
      const positions = options.center ? ['center'] : options.positions || (hasPreviousIcons && entity && !options.selected
        ? ['right','left','bottom','top','right-above','right-below','left-above','left-below','top-start','top-end','bottom-start','bottom-end']
        : ['right','left','bottom','top']);
      const margin=entity && !options.selected && !(scale<2 && (entity.anchorRole || entity.mapPriority)==='landmark') ? layoutMargin : 0;
      const labelGap=options.allowReserved ? 2 : gap;
      let fallback, fallbackCost=Infinity, overPrevious;
      const choices=options.previous && !lines ? ['prior',...positions] : positions;
      for (const position of choices) {
        let left, top;
        if (position === 'prior') { left=x+options.previous.left;top=y+options.previous.top; }
        else if (position === 'center') { left = x - w / 2; top = y - h / 2; }
        else if (position.startsWith('right') || position.startsWith('left')) {
          left = position.startsWith('right') ? x + radius + offset : x - radius - offset - w;
          top = position.endsWith('above') ? y - h : position.endsWith('below') ? y : y - h/2;
        } else {
          left = position.endsWith('start') ? x - 2 : position.endsWith('end') ? x + 2 - w : x - w/2;
          top = position.startsWith('bottom') ? y + radius + offset : y - radius - offset - h;
        }
        const number=options.countBadge;
        if(number && position==='right')left=Math.max(left,number.right+3);
        if(number && position==='top')top=Math.min(top,number.top-3-h);
        const badge=options.markerBadge,badgeGap=options.selected ? 4 : 2;
        if (badge && position.startsWith('left') && top<badge.bottom+badgeGap && top+h>badge.top-badgeGap)
          left=Math.min(left,badge.left-badgeGap-w);
        if (badge && position.startsWith('top') && left<badge.right+badgeGap && left+w>badge.left-badgeGap)
          top=Math.min(top,badge.top-badgeGap-h);
        if (options.attachWidth && (position==='top' || position==='bottom')) {
          left=attachedStart(x,top,w,h,false,entity.id,options.ignore,options.relaxStation,labelGap);
          if (left===null) continue;
        }
        if (options.allowReserved && (position==='right' || position==='left')) {
          top=attachedStart(y,left,h,w,true,entity.id,options.ignore,options.relaxStation,labelGap);
          if (top===null) continue;
        }
        const rect = { left, top, right: left + w, bottom: top + h, id: entity?.id || options.id, kind: 'label' };
        if (position==='prior') {
          const dx=Math.max(left-x,0,x-rect.right),dy=Math.max(top-y,0,y-rect.bottom);
          if (intersects(rect,square(x,y,radius+1)) || (dx>0 && dy>0) || Math.max(dx,dy)>radius+offset+2) continue;
        }
        if (!margin && (rect.left<2 || rect.top<2 || rect.right>width-2 || rect.bottom>height-2)) continue;
        if (badge && intersects(expand(rect,badgeGap),badge)) continue;
        if(number && intersects(expand(rect,2),number))continue;
        const bounds = options.selected ? { ...rect, left:left-4, top:top-2, right:rect.right+4, bottom:rect.bottom+2 } : rect;
        if (!labelFits(bounds)) continue;
        const cost=Number(options.avoid?.(bounds) || 0);
        const blocked = cost || placed.hits(expand(bounds,labelGap-2)) || solid.hits(bounds, other => other.id !== entity?.id && !options.ignore?.(other, bounds));
        if (blocked) {
          if (options.force && cost<fallbackCost) {fallback=rect;fallbackCost=cost;}
          continue;
        }
        if (options.reservedLabel?.(bounds))continue;
        if (hasPreviousIcons && (previousIcons.hits(bounds,r=>r.id!==entity?.id) || reservedName(bounds,entity?.id,options.rank))) {
          overPrevious ||= rect;
          continue;
        }
        return place(rect);
      }
      const protectsStronger = overPrevious && !options.selected && !options.allowReserved && roleOf(entity)!=='station' &&
        (previousIcons.hits(overPrevious,r=>r.id!==entity?.id && r.rank>=(options.rank || 0)) || reservedName(overPrevious,entity?.id,options.rank));
      if (overPrevious && !options.deferPrevious && !protectsStronger) return place(overPrevious);
      return fallback ? place(fallback) : false;
      function place(rect) {
        const {left,top} = rect;
        const command = { entity, text, lines, x: left, y: top + h / 2 + fs * 0.35, rect, fontSize: fs, weight, spacing, serif:options.serif, outlineWidth:options.outlineWidth, color: options.color || pal.ink, selected: !!options.selected, watermark: !!options.watermark, alpha: options.alpha ?? 1, badge: options.badge };
        target.push(command); placed.add(options.selected ? expand(rect,4) : rect); return true;
      }
    }
    function decorationRadius(entity, radius, selected) { return radius + (selected ? 3 : 0); }
    function addNamedIcon(entity, x, y, options, icons, labels, marker) {
      const radius = options.radius, hitRadius = decorationRadius(entity, radius, options.selected);
      const group=options.group || markedGroups.get(entity.id) || neutralActive.get(entity.id);
      const geometry=iconGeometry(entity,x,y,radius,options.selected,group);
      if (!iconFits(x,y,geometry)) return false;
      if (!capitalMapBaseName(entity)) {
        if (options.selected) icons.push({entity,x,y,radius,selected:true});
        return false;
      }
      const {badge,number}=geometry;
      const rect={...geometry.rect,id:entity.id,kind:'icon',geometry};
      const retain = options.selected;
      if (!retain) {
        const building=entity.kind==='facility' && (isNamedVenue(entity) || (countedAnchors[entity.id] ?? entity.childCount)>1);
        const precise=Boolean(options.previous && options.rank>=300);
        const blocks=other=>other.id!==entity.id && !options.ignore?.(other,rect,geometry) &&
          !(precise && other.geometry && !iconsTouch(geometry,other.geometry)) &&
          !(building && other.kind==='icon' && activeIds.has(other.id) && !intersects(rect,other));
        if(options.avoid?.(rect) || solid.hits(rect,blocks) || placed.hits(rect,precise ? label=>iconTouchesLabel(geometry,label) : undefined))return false;
        if(options.reservedIcon?.(geometry))return false;
      }
      const name = options.text || cutMapName(entity.name || entity.n);
      const full = options.groupParts?.join(' / ') || name;
      const compact = group ? full : full.replace(/·下辖\d+处$/u, '');
      const everyday = mode === 'ultra' && options.survey && !options.selected &&
        entity.kind !== 'facility' && roleOf(entity) === 'ordinary' && capitalShopTier(entity,bodyOf(entity),favoriteOf(entity)) === 1;
      const placement = {fontSize: everyday ? 11 : options.fontSize, weight: everyday ? 400 : options.weight, radius: hitRadius, force: options.force, selected: options.selected, markerBadge: badge, countBadge:number, color: options.selected ? pal.accent : everyday ? pal.surveyInk : pal.ink, avoid: options.labelAvoid || options.avoid, attachWidth:options.attachWidth, ignore:options.labelIgnore, relaxStation:options.relaxStation, rank:options.rank,previous:options.previous,allowReserved:options.allowReserved,deferPrevious:options.deferPrevious,reservedLabel:options.reservedLabel};
      const placeLabel = () => {
        if (options.groupParts) ctx.font=labelFont(placement.weight || 400,placement.fontSize || 11);
        if ((!(options.groupParts?.length>1) || textWidth(full)<=activeLabelWidth) && addLabel(entity,full,x,y,placement,labels)) return true;
        if (options.groupParts?.length>1) {
          let placedAny=false;
          for(const part of options.groupParts) if(addLabel(entity,part,x,y,placement,labels))placedAny=true;
          return placedAny;
        }
        if (compact!==full && addLabel(entity,compact,x,y,placement,labels)) return true;
        if (!options.wrap || compact.length<4) return false;
        const chars=Array.from(compact), mid=Math.ceil(chars.length/2);
        const spaces=chars.map((c,i)=>c===' ' && i>1 && i<chars.length-2 ? i : -1).filter(i=>i>=0);
        const cut=spaces.length ? spaces.sort((a,b)=>Math.abs(a-mid)-Math.abs(b-mid))[0] : mid;
        const lines=[chars.slice(0,cut).join('').trimEnd(),chars.slice(cut).join('').trimStart()];
        return addLabel(entity,compact,x,y,{...placement,lines},labels);
      };
      if (options.selected) activeLabelRequests.push(placeLabel);
      else if (!placeLabel()) { if (marker) marker.nameBlocked=true; return false; }
      if (options.coverStationDots) {
        const covered=[];
        solid.forEachOverlap(expand(rect,1),other=>{
          if (other.canYield && stationHitsIcon(other.body,geometry)) covered.push(other);
        });
        for(const station of covered){coveredStationDots.add(station.id);solid.remove(station);}
      }
      solid.add(rect); icons.push({ entity, x, y, radius, badge, number, selected: options.selected, color: options.color });
      if (marker) { marker.radius = hitRadius; marker.badge = badge; if(group){marker.group=group;marker.number=number;placedGroups.set(entity.id,group);} }
      return true;
    }
    // A favorite or body place that stays a plain dot carries its star or ring around the dot, and so does a building
    // that stands in for a saved member; the hit target and the space kept clear both cover that decoration.
    const dotReach = (entity, radius) => (leadingOf(entity) ? Math.max(6, radius) : radius) + 2;
    function addDot(entity, x, y, radius, target, color, members) {
      const dot = { entity, members, x, y, radius, color: color || capitalPointColor(entity, pal, theme,typeIndex) }; target.push(dot);
      const reach = members ? radius + 2 : dotReach(entity, radius);
      const badge = members ? null : dotBadge(entity, x, y, radius);
      solid.add({ ...badgeBounds(x, y, reach, badge), id: entity?.id || members?.[0]?.id, kind: 'dot' });
      return { entity: members ? null : entity, members, x, y, radius: reach, badge };
    }
    const nearbyBuildings=rectangleIndex();
    if(selected || route.some(Boolean)) for(const point of points) {
      const e=point.entity;
      if(e.kind==='facility' && (isNamedVenue(e) || (countedAnchors[e.id] ?? e.childCount)>1 || e.mapPriority==='facility' || e.anchorRole==='facility')) {
        nearbyBuildings.add({...square(point.x,point.y,10),id:e.id,members:Math.max(1,countedAnchors[e.id] || e.childCount || 0)});
      }
    }
    // LJ-R29-FOCUS-NAME: bound the map caption; the drawer and endpoints retain their full names.
    const activeLabelWidth = Math.max(106,Math.min(132,width*.26));
    function focusName(entity,roles=[]) {
      const name=capitalMapBaseName(entity);
      const prefix=roles.length ? roles.join('/')+' · ' : '';
      const suffix=facilityLabelSuffix(entity);
      ctx.font=labelFont(600,12);
      if (textWidth(name+suffix)<=activeLabelWidth) return prefix+name+suffix;
      let low=1, high=Math.min(32,Array.from(name).length), best=cutMapName(name,1);
      while (low<=high) {
        const mid=Math.floor((low+high)/2), candidate=cutMapName(name,mid);
        if (textWidth(candidate+suffix)<=activeLabelWidth) { best=candidate; low=mid+1; }
        else high=mid-1;
      }
      return prefix+best+suffix;
    }
    function markActive(entity, roles = [], groupParts) {
      if (!entity || hidden(entity) || activeIds.has(entity.id) || capitalAreaPresentation(entity,bodyOf(entity)) === 'directory') return;
      const point = screenPoint(entity); if (!point) return;
      activeIds.add(entity.id);
      const text = focusName(entity,roles);
      if (isLivingArea(entity)) {
        activeLabelRequests.push(()=>addLabel(entity,text,...point,{center:true,...livingAreaType(entity,true),force:true,color:capitalAreaColor(entity,theme)},activeLabels));
        return;
      }
      const station = mapPointRole(entity) === 'station', count = capitalStationLineCount(entity);
      if (station) {
        const radius = count >= 8 ? 6.5 : count >= 5 ? 5 : count >= 3 ? 4 : count >= 2 ? 3 : 2.25;
        const [x, y] = point, badge = ringBadge(entity, x, y, radius, true);
        activeRings.push({ entity, x, y, radius, badge, selected: true });
        baseMarkers.push({ entity, x, y, radius: radius + 4, badge });
        solid.add({ ...badgeBounds(x, y, radius + 4, badge), id: entity.id, kind: 'active' });
        activeLabelRequests.push(() => addLabel(entity, text, x, y, { fontSize: 12, weight: 700, radius: radius + 4, force: true, selected: true, markerBadge: badge }, activeLabels));
      } else {
        const marker = { entity, x: point[0], y: point[1], radius: 15 }; baseMarkers.push(marker);
        addNamedIcon(entity, point[0], point[1], { radius: (entity.anchorRole || entity.mapPriority) === 'landmark' ? 11 : 10, fontSize: 12, weight: 600, force: true, selected: true, text,groupParts,
          labelAvoid:rect=>{
            let covered=0;nearbyBuildings.forEachOverlap(rect,other=>{if(other.id!==entity.id)covered+=other.members;});return covered;
          } }, activeIcons, activeLabels, marker);
      }
    }
    const active = new Map();
    for (const [entity, role] of [[selected,null],[route[0],'起点'],[route[1],'终点']]) {
      if (!entity) continue;
      if (!active.has(entity.id)) active.set(entity.id,{entity,roles:[]});
      if (role) active.get(entity.id).roles.push(role);
    }
    for (const {entity,roles} of active.values()) {
      const group=markedGroups.get(entity.id) || neutralActive.get(entity.id);
      if (!group) { markActive(entity,roles);continue; }
      const first=group[0];
      if (activeIds.has(first.id)) continue;
      const endpoints=[...active.values()].filter(item=>item.roles.length && group.some(member=>member.id===item.entity.id));
      if (endpoints.length) {
        const focus=endpoints.find(item=>item.entity.id===selected?.id) || endpoints[0];
        markActive(focus.entity,[],endpoints.map(item=>focusName(item.entity,item.roles)));
      } else {
        markActive(entity);
      }
      for (const member of group) activeIds.add(member.id);
    }
    for (const placeLabel of activeLabelRequests) placeLabel();
    if (searchResults.length) {
      searchHits = layoutSearchResults();
      for (const v of searchHits) {
        const halfW = v.w / 2 || v.radius + 2, halfH = v.h / 2 || v.radius + 2;
        solid.add({left: Math.min(v.x-halfW,v.tipX,v.badge?.left ?? Infinity), right: Math.max(v.x+halfW,v.tipX),
          top: Math.min(v.y-halfH,v.tipY,v.badge?.top ?? Infinity), bottom: Math.max(v.y+halfH,v.tipY),
          id: v.entity?.id || v.members[0].entity.id, kind:'search'});
      }
    }
    const allStations = points.filter(point=>point.role==='station' && (sourceLayers[point.entity.id] || 1)<=2 && !activeIds.has(point.entity.id));
    allStations.sort((a,b)=>{
      const lines=capitalStationLineCount(b.entity)-capitalStationLineCount(a.entity);
      const priority=scale<.28 ? Number(capitalOverviewGateway(b.entity))-Number(capitalOverviewGateway(a.entity))
        : Number(emphasizedStation(b.entity))-Number(emphasizedStation(a.entity));
      return priority || lines || String(a.entity.id).localeCompare(String(b.entity.id));
    });
    const overviewCentres=[...activeRings];
    const stations=scale>=.28 ? allStations : allStations.filter(point=>{
      if (overviewCentres.some(accepted=>Math.hypot(accepted.x-point.x,accepted.y-point.y)<10)) return false;
      overviewCentres.push(point);return true;
    });
    const stationRadius = entity => { const count = capitalStationLineCount(entity); return count >= 8 ? 6.5 : count >= 5 ? 5 : count >= 3 ? 4 : count >= 2 ? 3 : 2.25; };
    const deferredStationNames = scale >= 2.9;
    const isTrunkStation = entity => capitalBroadHub(entity) || capitalStationLineCount(entity) >= 5;
    const stationNameVisible = entity => scale < 2.9 ? capitalBroadHub(entity) :
      emphasizedStation(entity) ? capitalEmphasizedVisible(entity,mode,scale,{label:true}) : capitalStationLabelVisible(entity,mode,scale);
    const earlyStations=[], lateStations=[];
    const stationBadges = new Map();
    for (const point of stations) {
      const { entity, x, y } = point, radius = stationRadius(entity), emphasized = emphasizedStation(entity);
      const badge = ringBadge(entity, x, y, radius, false);
      stationBadges.set(entity.id, badge);
      const trunk=isTrunkStation(entity),expectsName=stationNameVisible(entity);
      const secondary = deferredStationNames && !trunk;
      const fullRing = secondary && expectsName;
      const canYield=!trunk && !expectsName && !emphasized && !badge && !entity.capitalWritten && !entity.capitalFavorite && !entity.capitalPersonalFavorite;
      (secondary ? lateStations : earlyStations).push(point);
      baseRings.push({ entity, x, y, radius, badge, secondary, fullRing, selected: false });
      baseMarkers.push({entity,x,y,radius:radius+2,badge,stationDot:canYield});
      const bodyRadius=fullRing ? radius+.75 : 1.9,bodyBadge=fullRing ? badge : null;
      const body = secondary || canYield ? {...badgeBounds(x,y,bodyRadius,bodyBadge),x,y,radius:bodyRadius,badge:bodyBadge,id:entity.id} : null;
      solid.add({ ...badgeBounds(x, y, radius + 2, badge), id: entity.id, kind: 'station', lines: capitalStationLineCount(entity), emphasized, secondary, body,canYield });
    }
    // The catalog hands back saved, written and favorite-holding places in every band and mode; their two-band head start is applied here.
    function placeTransitLabels(batch = earlyStations) {
      // Interchange hubs sit a few pixels apart on wide views, so the rings of smaller neighbours can close every slot
      // around the largest station. Its name first gives up the clearance of those rings, then covers them; a covered
      // ring leaves the frame together with its own name instead of showing through the text.
      const coveringLabels = [], coveredStations = new Set();
      for (const point of batch) {
        const count = capitalStationLineCount(point.entity), emphasized = emphasizedStation(point.entity), radius = stationRadius(point.entity);
        if (!emphasized && coveringLabels.some(label => label.lines > count && label.rect.left < point.x + radius && label.rect.right > point.x - radius && label.rect.top < point.y + radius && label.rect.bottom > point.y - radius)) { coveredStations.add(point.entity.id); continue; }
        if (!stationNameVisible(point.entity)) continue;
        const fontSize = count >= 8 ? 13 : count >= 5 ? 12 : count >= 3 ? 11.5 : count >= 2 ? 11 : 10.5;
        const name = point.entity.name || point.entity.n, options = { fontSize, weight: count >= 8 ? 700 : count >= 3 ? 600 : 400, radius: radius + 2, markerBadge: stationBadges.get(point.entity.id) };
        if (addLabel(point.entity, name, point.x, point.y, options)) continue;
        const smaller = other => other.kind === 'station' && !other.emphasized && other.lines < count;
        const clearOf = (other, rect) => smaller(other) && (other.secondary ? !intersects(rect,other.body) :
          !(rect.left < other.right - 2 && rect.right > other.left + 2 && rect.top < other.bottom - 2 && rect.bottom > other.top + 2));
        if (addLabel(point.entity, name, point.x, point.y, { ...options, ignore: clearOf })) continue;
        if (!deferredStationNames && addLabel(point.entity, name, point.x, point.y, { ...options, ignore: smaller })) coveringLabels.push({ lines: count, rect: baseLabels[baseLabels.length - 1].rect });
      }
      if (coveredStations.size) for (const list of [baseRings, baseMarkers]) for (let i = list.length - 1; i >= 0; i--) if (coveredStations.has(list[i].entity?.id)) list.splice(i, 1);
    }
    if (scale >= 0.28) placeTransitLabels();
    const candidateAnchors = new Map();
    function considerAnchor(entity) {
      const group=markedGroups.get(entity.id);if(group && group[0].id!==entity.id)return;
      if (tenantBuildings[entity.id]==='venue' && scale<155) return;
      const point=screenPoint(entity);
      if (!point || !pointFits(...point) || hidden(entity) || !isMapPointVisible(entity,pointVisibility,typeIndex) ||
          activeIds.has(entity.id) || isLivingArea(entity) || roleOf(entity)==='station') return;
      candidateAnchors.set(entity.id,entity);
    }
    for (const entity of visible.anchors || []) if (usesQuota() || ['facility','landmark'].includes(entity.anchorRole || entity.mapPriority)) considerAnchor(entity);
    for (const point of points) if (usesQuota() || point.role === 'ordinary' || ['facility','landmark'].includes(point.entity.anchorRole || point.entity.mapPriority)) considerAnchor(point.entity);
    const anchorMarkers = new Map();
    const areaWatermarks = [], adminWatermarks = [];
    const overview = scale < 0.28;
    const principalFootprints = rectangleIndex();
    if (!overview && scale < 2.9) {
      for (const entity of candidateAnchors.values()) {
        if (usesQuota() ? quotaProfile(entity)?.layer!==2 : !capitalPrincipalStage(entity)) continue;
        const [x,y] = screenPoint(entity), radius = 10;
        principalFootprints.add(badgeBounds(x,y,radius,iconBadge(entity,x,y,radius,false)));
      }
    }
    const isPrefecture = label => mapData.prefLabelPositions?.[label.pref]?.id === label.id;
    const administrativeLabels = [...(mapData.labels || [])].sort((a, b) => Number(isPrefecture(b)) - Number(isPrefecture(a)) || (b.span || 0) - (a.span || 0));
    for (const label of administrativeLabels) {
      const prefecture = isPrefecture(label);
      if (label.n === '所属未定地' || (overview && !prefecture)) continue;
      // Administrative label positions are already projected map coordinates, unlike entity coordinate records.
      const point = screen([label.x, label.y]);
      if (!pointFits(...point)) continue;
      if (overview) {
        const fs=12, colors=theme==='night'?'#b3c8cc':'#556f74';
        const preferred = {11000:'饭能市',12000:'东金市',13000:'青梅市',14000:'秦野市'}[label.pref];
        const ref = administrativeLabels.find(a=>a.n===preferred);
        const [x,y] = ref ? screen([ref.x,ref.y]) : point;
        addLabel(null,label.n,x,y,{fontSize:fs,weight:650,radius:3,color:colors,id:'admin-'+label.id,positions:['right','top','left','bottom'],ignore:other=>other.kind==='station'});
      } else if (prefecture || band <= 2) {
        // Band 1 names only districts whose territory is wide enough on screen to carry a name.
        if (!prefecture && band === 1 && (label.span || 0) * scale < 64) continue;
        const fontSize = prefecture ? 15 : 13, spacing = fontSize * (prefecture ? 0.4 : 0.15);
        const style = { fontSize, weight:600, spacing, color:pal.secondaryInk, id:'admin-' + label.id };
        let coversLandmark = false;
        const avoid = rect => (coversLandmark = principalFootprints.hits(rect));
        if (!addLabel(null,label.n,...point,{...style,center:true,avoid}) && coversLandmark)
          addLabel(null,label.n,...point,{...style,radius:10,avoid});
      } else {
        const fontSize = 12.5, spacing = fontSize * 0.3; ctx.font = labelFont(500,fontSize,true);
        const w = Math.ceil(textWidth(label.n, spacing));
        if (point[0] - w / 2 < 2 || point[0] + w / 2 > width - 2) continue;
        adminWatermarks.push({ text: label.n, x: point[0] - w / 2, y: point[1] + fontSize * 0.35, w, fontSize, weight: 500, serif:true, spacing, alpha: 0.75, color: pal.subtle });
      }
    }
    if (overview) placeTransitLabels();
    if (scale >= 0.28 && !usesQuota()) {
      const landmarks = [...candidateAnchors.values()].filter(isCapitalCompassLandmark)
        .sort((a,b)=>Number(capitalPrincipalStage(b))-Number(capitalPrincipalStage(a)) || a.id.localeCompare(b.id));
      for (const entity of landmarks) {
        const [x,y] = screenPoint(entity);
        const marker={entity,x,y,radius:10};
        const text = entity.name || entity.n;
        const core = scale < 2.9 && capitalPrincipalStage(entity);
        const ignore = core ? other=>other.canYield : undefined;
        if (addNamedIcon(entity,x,y,{radius:10,fontSize:12.5,weight:650,text,ignore,labelIgnore:ignore},baseIcons,baseLabels,marker)) {
          baseMarkers.push(marker); anchorMarkers.set(entity.id,marker);
        }
      }
    }
    const areaPitch=2**Math.round(Math.log2((scale<5.2 ? 330 : 220)/scale));
    const areaCell=([x,y])=>Math.floor(x/areaPitch)+':'+Math.floor(y/areaPitch);
    const namedAreaCells=new Set(), watermarkIndex=rectangleIndex();
    const watermarkRect=mark=>({left:mark.x-6,top:mark.y-mark.fontSize-6,right:mark.x+mark.w+6,bottom:mark.y+10});
    for (const mark of adminWatermarks) {
      const rect=watermarkRect(mark);
      if (!labelFits(rect) || watermarkIndex.hits(rect) || placed.hits(rect)) continue;
      watermarkIndex.add(rect);areaWatermarks.push(mark);
    }
    const areaSize=row=>{const [l,t,r,b]=row.livingAreaBounds;return Math.abs((r-l)*(b-t));};
    const areaPriority=row=>2*Number(identityHas(prosePlaceIds,row))+Number(Boolean(favoriteOf(row)));
    const areas = (visible.anchors || []).filter(entity => !hidden(entity) && ['largeArea', 'smallArea'].includes(entity.anchorRole || entity.mapPriority) && entity.livingAreaBounds &&
      (usesQuota() && identityHas(prosePlaceIds,entity) || capitalAnchorVisible(entity,mode,scale)))
      .sort((a,b)=>areaPriority(b)-areaPriority(a) || (b.childCount || 0)-(a.childCount || 0) || areaSize(b)-areaSize(a) || String(a.id).localeCompare(String(b.id)));
    for (const area of areas) {
      if (activeIds.has(area.id)) continue;
      // Area bounds are already projected map coordinates, unlike entity coordinate records.
      const b = area.livingAreaBounds, leftTop = screen([b[0], b[3]]), rightBottom = screen([b[2], b[1]]);
      const left = Math.max(0, Math.min(leftTop[0], rightBottom[0])), right = Math.min(width, Math.max(leftTop[0], rightBottom[0]));
      const top = Math.max(0, Math.min(leftTop[1], rightBottom[1])), bottom = Math.min(height, Math.max(leftTop[1], rightBottom[1]));
      if (right < -layoutMargin || left > width+layoutMargin || bottom < -layoutMargin || top > height+layoutMargin) continue;
      const fullWidth = Math.abs(rightBottom[0] - leftTop[0]);
      if (!bodyOf(area) && (fullWidth >= width || fullWidth < 60)) continue;
      const presentation = capitalAreaPresentation(area,identityHas(prosePlaceIds,area));
      if (presentation === 'directory' || presentation === 'watermark' && scale < 0.85) continue;
      if (presentation === 'stage' && !usesQuota()) continue;
      const watermark = presentation === 'watermark';
      const areaPoint = screenPoint(area);
      if (watermark && areaPoint && stations.some(s => s.entity.name?.replace(/[站駅]$/u,'') === area.name && Math.hypot(s.x-areaPoint[0],s.y-areaPoint[1]) < 65)) continue;
      const type = livingAreaType(area), {fontSize} = type;
      if (!watermark && (!areaPoint || areaPoint[0]<-layoutMargin || areaPoint[0]>width+layoutMargin || areaPoint[1]<-layoutMargin || areaPoint[1]>viewportHeight+layoutMargin)) continue;
      const worldAnchor=xy(area)||[(b[0]+b[2])/2,(b[1]+b[3])/2];
      const cell=areaCell(worldAnchor);
      if (namedAreaCells.has(cell)) continue;
      const [x,y]=areaPoint || screen(worldAnchor);
      if (!pointFits(x,y)) continue;
      const options = { center: true, ...type, watermark, alpha: watermark ? 0.30 : type.alpha, color: watermark ? pal.subtle : pal.ink };
      const name = capitalAreaName(area, band >= 5 || watermark);
      if (watermark) {
        ctx.font = labelFont(options.weight,fontSize,options.serif);
        const w = Math.ceil(textWidth(name, options.spacing));
        const mark={text:name,x:x-w/2,y:y+fontSize*.35,w,...options},rect=watermarkRect(mark);
        if (!labelFits(rect) || watermarkIndex.hits(rect) || placed.hits(rect) || solid.hits(rect)) continue;
        watermarkIndex.add(rect);areaWatermarks.push(mark);namedAreaCells.add(cell);
      } else if (addLabel(area,name,x,y,{...options,color:capitalAreaColor(area,theme),avoid:rect=>watermarkIndex.hits(rect)})) {
        namedAreaCells.add(cell);
      }
    }
    // LJ-R25-MAP-INHERITANCE: lay out each lower level before offering its unused space to the next one.
    const quotaActive=usesQuota();
    const rankedAnchors=[...candidateAnchors.values()], compactMarks=[];
    if (quotaActive) {
      const maxQuotaLayer = mode === 'map' ? 2 : mode === 'ultra' && scale < 5.2 ? 4 : 3;
      const pool=[], nextMarks=rectangleIndex(), smallShops=[], miniOnly=rectangleIndex();
      const nearMisses = new Map(), dotPitch=capitalOrdinaryWorldPitch(scale);
      // Existing venue membership can collapse a shop's own icon at the next layer. Use the same
      // visible source records for the stronger neighbours in every layer so the stage cannot move.
      const markedNeighbours=new Map((visible.entities || []).map(entity=>[entity.id,entity]));
      for (const entity of rankedAnchors) if (!markedNeighbours.has(entity.id)) markedNeighbours.set(entity.id,entity);
      for (const entity of markedNeighbours.values()) {
        const point=screenPoint(entity);
        if (!point || !pointFits(...point)) continue;
        const profile=quotaProfile(entity);
        if (profile?.layer!==3 || profile.rank<500 || activeIds.has(entity.id) || hidden(entity) || !isMapPointVisible(entity,pointVisibility,typeIndex)) continue;
        if (scale<9.5 && profile.rank===500 && capitalShopTier(entity)===1) continue;
        const radius=quotaRadius(entity,profile), badge=iconBadge(entity,...point,radius,false);
        nextMarks.add({...badgeBounds(...point,radius,badge),rank:profile.rank});
      }
      for (const entity of rankedAnchors) {
        const profile=quotaProfile(entity);
        if (!profile || profile.layer>Math.max(3,maxQuotaLayer) && !(maxQuotaLayer===3 && profile.rank>0)) continue;
        const [x,y]=xy(entity), point=screenPoint(entity);
        const radius=quotaRadius(entity,profile);
        const badge=iconBadge(entity,...point,radius,false);
        const footprint={...badgeBounds(...point,radius,badge),id:entity.id,rank:profile.rank};
        const candidate={...profile,id:entity.id,name:capitalMapBaseName(entity),x,y,point,entity,radius,footprint,
          retainedLayer:profile.rank >= 300 ? priority?.get(entity.id)?.layer : undefined};
        if (profile.layer===3 && profile.rank>=500 && mode!=='map' && !markedGroups.has(entity.id)) {
          smallShops.push(candidate);
          if (scale<9.5 && profile.rank===500 && capitalShopTier(entity)===1) {
            miniOnly.add({...square(...point,0),entity});continue;
          }
        }
        pool.push(candidate);
      }
      const namedCenters = new Set();
      const parentPitch=2*capitalQuotaPitch(scale);
      const place=(candidate,layer,pendingRetention)=>{
        const {entity,point,radius,rank,footprint}=candidate;
        const centerKey=candidate.x+','+candidate.y;
        // A second named circle on the identical map coordinate has a guaranteed icon collision.
        if (namedCenters.has(centerKey)) return false;
        if (layer===2 && nextMarks.hits(footprint,other=>other.rank>rank)) return 'reserved';
        const marker={entity,x:point[0],y:point[1],radius,quotaLayer:layer,quotaRank:rank};
        const style={radius,fontSize:radius>=10 ? 12.5 : 11.5,weight:radius>=10 ? 600 : 500};
        let waitingForRetention=false;
        if(pendingRetention?.size) {
          const reserved=[];
          for(const old of pendingRetention) {
            if(old.id===entity.id || old.rank<rank || (old.rank===rank && candidate.retainedLayer))continue;
            if(Math.floor(old.x/parentPitch)!==Math.floor(candidate.x/parentPitch) ||
              Math.floor(old.y/parentPitch)!==Math.floor(candidate.y/parentPitch))continue;
            const shape=previousGeometry.get(old.id);
            if(shape)reserved.push(shape);
          }
          if(reserved.length) {
            const waitIfBlocked=blocked=>{
              if(blocked)waitingForRetention=true;
              return blocked;
            };
            style.reservedIcon=icon=>waitIfBlocked(reserved.some(old=>iconsTouch(old,icon)));
            style.reservedLabel=rect=>waitIfBlocked(reserved.some(old=>iconTouchesLabel(old,rect)));
          }
        }
        if (miniOnly.rectangles().length) {
          const nearby=[];
          miniOnly.forEachOverlap(square(...point,radius),other=>{
            if (!anchorMarkers.has(other.entity.id) && Math.hypot(other.left-point[0],other.top-point[1])<=radius) nearby.push(other.entity);
          });
          if (nearby.length) style.group=[entity,...nearby.sort(compareBuildingMembers)];
        }
        const text=cutMapName(candidate.name,radius>=10 ? 16 : 14)+facilityLabelSuffix(entity,true);
        const labelAvoid=layer===2 ? rect=>nextMarks.hits(rect,other=>other.rank>rank) : undefined;
        const priorityPlace=candidate.layer===2 || rank>=500;
        const relaxStation=deferredStationNames && priorityPlace;
        const coverStationDots=rank>=500 || (candidate.layer===2 && Boolean(candidate.retainedLayer));
        const ignore=priorityPlace && scale<2.9 ? (other,rect,icon)=>other.canYield &&
          (!icon || coverStationDots || !stationHitsIcon(other.body,icon)) :
          relaxStation ? (other,rect,icon)=>other.secondary && (icon && coverStationDots && other.canYield ||
            !(icon ? stationHitsIcon(other.body,icon) : stationHitsRect(other.body,rect))) : undefined;
        const deferPrevious=hasPreviousIcons && rank>=300;
        Object.assign(style,{text,rank,previous:priority?.get(entity.id),wrap:Boolean(candidate.retainedLayer),ignore,labelIgnore:ignore,relaxStation,coverStationDots,labelAvoid,survey:layer===4,attachWidth:layer>=3 && scale<5.2,deferPrevious});
        let named=addNamedIcon(entity,...point,style,baseIcons,baseLabels,marker);
        if (!named && style.group) {
          delete style.group; delete marker.nameBlocked;
          named=addNamedIcon(entity,...point,style,baseIcons,baseLabels,marker);
        }
        if (!named && deferPrevious && marker.nameBlocked) {
          // LJ-R47-GEOGRAPHIC-ICON: only the text may try additional attached positions.
          Object.assign(style,{allowReserved:true,attachWidth:true,wrap:true});
          named=addNamedIcon(entity,...point,style,baseIcons,baseLabels,marker);
          if (!named) named=addNamedIcon(entity,...point,{...style,deferPrevious:false,allowReserved:Boolean(candidate.retainedLayer)},baseIcons,baseLabels,marker);
        }
        if (!named) {
          if (waitingForRetention) return 'retention';
          if (scale>=18) {
            const key=Math.floor(candidate.x/dotPitch)+':'+Math.floor(candidate.y/dotPitch);
            if (!nearMisses.has(key)) nearMisses.set(key,candidate);
          }
          return layer===2 && marker.nameBlocked ? 'reserved' : false;
        }
        namedCenters.add(centerKey);settledNames.add(entity.id);
        for (const member of style.group || [entity]) anchorMarkers.set(member.id,marker);
        baseMarkers.push(marker);return true;
      };
      const namedStationIds=new Set(baseLabels.filter(label=>label.entity && roleOf(label.entity)==='station').map(label=>label.entity.id));
      const occupied=baseRings.filter(ring=>namedStationIds.has(ring.entity.id) && capitalStationLineCount(ring.entity)>=8)
        .map(ring=>{const [x,y]=xy(ring.entity);return {id:ring.entity.id,x,y};});
      fillCapitalMapQuota(pool,scale,maxQuotaLayer,place,occupied);
      // The named map is already laid out. Give independent shops an uncovered mark in the remaining space.
      const miniCells=new Set(), miniPitch=capitalQuotaPitch(scale)/2;
      smallShops.sort((a,b)=>Number(Boolean(b.entity.capitalPersonalFavorite))-Number(Boolean(a.entity.capitalPersonalFavorite)) ||
        b.rank-a.rank || (a.id<b.id ? -1 : a.id>b.id ? 1 : 0));
      for (const candidate of smallShops) {
        const {id,entity,point:[x,y]}=candidate;
        if (anchorMarkers.has(id)) continue;
        const key=Math.floor(candidate.x/miniPitch)+','+Math.floor(candidate.y/miniPitch);
        if (miniCells.has(key)) continue;
        const badge=placeMarkGeometry(favoriteOf(entity),bodyOf(entity),x,y,0,{standalone:true});
        if (!badge || !labelFits(badge) || placed.hits(badge)) continue;
        const iconClearance=expand(badge,1);
        if (solid.hits(badge,other=>other.kind!=='icon' || intersects(iconClearance,other))) continue;
        const marker={entity,x,y,radius:badge.reach,badge,standalone:true};
        compactMarks.push(marker);baseMarkers.push(marker);anchorMarkers.set(id,marker);
        solid.add({...badge,id,kind:'medal'});miniCells.add(key);
      }
      for (const {entity,point} of nearMisses.values()) {
        if (!anchorMarkers.has(entity.id)) baseMarkers.push(addDot(entity,...point,1.4,baseDots));
      }
    }
    if (lateStations.length) placeTransitLabels(lateStations);
    if (coveredStationDots.size) for (const rows of [baseRings,baseMarkers]) {
      for(let i=rows.length-1;i>=0;i--) if(coveredStationDots.has(rows[i].entity?.id)) rows.splice(i,1);
    }
    const fixedMarkers = baseMarkers.slice();
    let ordinaryLabels = [], ordinaryIcons = [], ordinaryDots = [], ordinaryClusters = [], ordinaryMarkers = [];
    const holdsFavorite = point => point.role === 'ordinary' && holdsMarkedMember(point.entity) && !leadingOf(point.entity) && !anchorMarkers.has(point.entity.id);
    const fillPoints = [];
    if (mode === 'ultra' && scale >= 5.2) {
      // Count distinct geographical positions, so a true co-located group retains every member for the drawer.
      const worldPitch = capitalOrdinaryWorldPitch(scale);
      const cell = ([x,y]) => Math.floor(x/worldPitch)+':'+Math.floor(y/worldPitch);
      const fixedCells = new Map();
      if (scale>=35 && scale<72) for (const label of baseLabels) {
        const point=label.entity && xy(label.entity);
        if (point) fixedCells.set(cell(point),true);
      }
      const fixedSolid=solid, fixedLabels=placed, filling=[];
      function offer(point) {
        const row=point.entity;
        const group=markedGroups.get(row.id);if(group && group[0].id!==row.id)return;
        if (!pointFits(point.x,point.y) || activeIds.has(row.id) || anchorMarkers.has(row.id) || point.role==='station' || isLivingArea(row) ||
            !capitalOrdinaryVisible(row,scale) || (quotaActive ? quotaProfile(row)?.layer!==4 : !capitalModeAllows(row,'ultra',scale,bodyOf(row),favoriteOf(row)))) return;
        const key=cell([point.mapX,point.mapY]);
        if (fixedCells.has(key)) return;
        filling.push({point,key,id:row.id,tier:capitalShopTier(row,bodyOf(row),favoriteOf(row)),rank:pointPriority(row,'ultra')});
      }
      for (const point of points) offer(point);
      function placeStreet(cursors,extras=[]) {
        if (cursors) {
          solid=fixedSolid.fork(); placed=fixedLabels.fork();
          ordinaryIcons=[]; ordinaryLabels=[]; ordinaryMarkers=[];
          if (extras.length) {
            // The same deduplication and closed-building rules must decide both the refill and the painted result.
            filling.length=0;
            for (const {entity} of displayPoints()) {
              const pos=xy(entity); if (!pos) continue;
              const [x,y]=screen(pos);
              offer({entity,x,y,mapX:pos[0],mapY:pos[1],role:roleOf(entity)});
            }
          }
        }
        const occupied=new Map(fixedCells), unnamedByCell=new Map(), misses=new Map(), orderedBoxes=[];
        filling.sort(compareCapitalStreetPoints);
        for (const sample of filling) {
          const {point,key}=sample;
          if (scale>=72) {
            const pos=point.mapX+','+point.mapY, sites=occupied.get(key) || new Set();
            if (!sites.has(pos) && sites.size >= (scale<155 ? 2 : 3)) continue;
            sites.add(pos); occupied.set(key,sites); fillPoints.push(point); continue;
          }
          if (occupied.has(key) || misses.get(key)>=3) continue;
          const marker={entity:point.entity,x:point.x,y:point.y,radius:4};
          const named=addNamedIcon(point.entity,point.x,point.y,{radius:9,fontSize:11,weight:400,survey:true,
            text:cutMapName(point.entity.name || point.entity.n,12)+facilityLabelSuffix(point.entity)},ordinaryIcons,ordinaryLabels,marker);
          if (named) {
            occupied.set(key,sample); ordinaryMarkers.push(marker);
            if (cursors) orderedBoxes.push([sample,solid.rectangles().at(-1),placed.rectangles().at(-1)]);
          } else {
            misses.set(key,(misses.get(key)||0)+1);
            if (!unnamedByCell.has(key)) unnamedByCell.set(key,point);
          }
        }
        if (cursors) {
          const requests=[];
          let first;
          for (const [key,next] of cursors) {
            const winner=occupied.get(key);
            if (misses.get(key)>=3 || winner===true || winner && compareCapitalStreetPoints(winner,next)<=0) continue;
            const [col,row]=key.split(':').map(Number), a=screen([col*worldPitch,row*worldPitch]), b=screen([(col+1)*worldPitch,(row+1)*worldPitch]);
            if (b[0]<0 || b[1]<0 || a[0]>width || a[1]>viewportHeight) continue;
            requests.push([key,next.offset,!winner && !unnamedByCell.has(key),next.offset>0 ? 64 : 8]);
            if (!first || compareCapitalStreetPoints(next,first)<0) first=next;
          }
          const boundsOf=(r,label=0)=>[r.left,r.top,r.right,r.bottom,label];
          const boxes=[...fixedSolid.rectangles().map(r=>boundsOf(r)),...fixedLabels.rectangles().map(r=>boundsOf(r,1))];
          if (first) for (const [sample,icon,label] of orderedBoxes) {
            if (compareCapitalStreetPoints(sample,first)>=0) break;
            boxes.push(boundsOf(icon),boundsOf(label,1));
          }
          return {requests,frame:{center:[...center],scale,width,height:viewportHeight,boxes,gap,controls:controlRects.map(r=>boundsOf(r))}};
        }
        for (const [key,point] of unnamedByCell) {
          if (scale>=18 && !occupied.has(key)) ordinaryMarkers.push(addDot(point.entity,point.x,point.y,2,ordinaryDots));
        }
      }
      if (visible.streetCheck) return placeStreet;
      placeStreet();
    }
    function layoutOrdinary(fixed = [], removed = new Set()) {
      ordinaryLabels = []; ordinaryIcons = []; ordinaryDots = []; ordinaryClusters = []; ordinaryMarkers = [];
      const oldPlaced = placed, oldSolid = solid; placed = oldPlaced.fork(); solid = oldSolid.fork();
      function placeCluster({members,x,y}) {
        members.sort(compareBuildingMembers);
        const entity=members[0],radius=band>=8 ? 11 : 9;
        const marker={entity,x,y,radius};
        if(addNamedIcon(entity,x,y,{radius,group:members,survey:true},ordinaryIcons,ordinaryLabels,marker)){
          ordinaryMarkers.push(marker);
          return;
        }
        ordinaryDots.push({entity,x,y,radius:1.4});
        ordinaryClusters.push({members,x,y,rect:square(x,y,6)});
      }
      for (const group of fixed) placeCluster(group);
      const ordinary = fillPoints.filter(point => !removed.has(point.entity.id));
      // Favorites/body places are independent hit targets and never join a count chip. Every dot takes its space
      // before any name is placed, so a neighbour's icon or name is never laid over a dot that stays unnamed.
      // Places on the very same spot still share one icon: the first is named and the rest sit beneath it.
      const takeSpace = point => {
        const { entity, x, y } = point, reach = dotReach(entity, 2), badge = dotBadge(entity, x, y, 2);
        const marker = { entity, x, y, radius: reach, badge };
        ordinaryDots.push({ entity, x, y, radius: 2 }); ordinaryMarkers.push(marker);
        solid.add({ ...badgeBounds(x, y, reach, badge), id: entity.id, kind: 'ordinary', x, y });
        return { point, marker };
      };
      const sameSpot = point => other => other.kind === 'ordinary' && other.x === point.x && other.y === point.y;
      const buildingStyle = point => ({ radius: 9, fontSize: 11.5, weight: 500, text: cutMapName(point.entity.name || point.entity.n, 14) + facilityLabelSuffix(point.entity) });
      const activeLeadingOf = entity => readingFilter ? contentMarkOf(entity) : leadingOf(entity);
      const leading = ordinary.filter(point => activeLeadingOf(point.entity)).sort((a, b) =>
        Number(contentMarkOf(b.entity)) - Number(contentMarkOf(a.entity)) || Number(starOf(b.entity)) - Number(starOf(a.entity))).map(takeSpace);
      for (const { point, marker } of leading) {
        const written = bodyOf(point.entity), facility = point.entity.kind === 'facility';
        const style = facility && !written ? buildingStyle(point) : { radius: written ? 11 : 9, fontSize: 11, weight: written ? 600 : 500, text: cutMapName(point.entity.name || point.entity.n, 10) + facilityLabelSuffix(point.entity) };
        addNamedIcon(point.entity, point.x, point.y, { ...style, ignore: sameSpot(point) }, ordinaryIcons, ordinaryLabels, marker);
      }
      const activeHoldsMarked = point => holdsFavorite(point) && (!readingFilter || point.entity.capitalContentContainer);
      const holders = ordinary.filter(activeHoldsMarked).map(takeSpace);
      for (const { point, marker } of holders) addNamedIcon(point.entity, point.x, point.y, { ...buildingStyle(point), ignore: sameSpot(point) }, ordinaryIcons, ordinaryLabels, marker);
      const regular = ordinary.filter(point => !activeLeadingOf(point.entity) && !activeHoldsMarked(point));
      const piles = new Map();
      for (const point of regular) { const key = String(point.mapX) + ',' + String(point.mapY); if (!piles.has(key)) piles.set(key, []); piles.get(key).push(point); }
      const singles = [], leftovers = [];
      for (const pile of piles.values()) {
        if (pile.length > 1) { const group = { members: pile.map(point => point.entity), x: pile[0].x, y: pile[0].y }; placeCluster(group); leftovers.push(group); }
        else {
          const point = pile[0], marker = { entity: point.entity, x: point.x, y: point.y, radius: 4 };
          ordinaryDots.push({ entity: point.entity, x: point.x, y: point.y, radius: 2 }); ordinaryMarkers.push(marker);
          solid.add({ left: point.x - 4, top: point.y - 4, right: point.x + 4, bottom: point.y + 4, id: point.entity.id, kind: 'ordinary' }); singles.push({ point, marker });
        }
      }
      singles.sort((a, b) => Number(emphasizedOf(b.point.entity)) - Number(emphasizedOf(a.point.entity)) || pointPriority(b.point.entity,'ultra')-pointPriority(a.point.entity,'ultra') || String(a.point.entity.id).localeCompare(String(b.point.entity.id)));
      for (const { point, marker } of singles) {
        const named = addNamedIcon(point.entity, point.x, point.y, { radius: band >= 8 ? 11 : 9, fontSize: 11, weight: 400, survey: true, text: cutMapName(point.entity.name || point.entity.n, 10) + facilityLabelSuffix(point.entity) }, ordinaryIcons, ordinaryLabels, marker);
        if (!named) leftovers.push({ members: [point.entity], x: point.x, y: point.y });
      }
      placed = oldPlaced; solid = oldSolid; layoutOrdinary.leftovers = leftovers;
    }
    if (fillPoints.length) {
      layoutOrdinary();
      if (band >= 8 && layoutOrdinary.leftovers?.length) {
        const near = 23, sources = layoutOrdinary.leftovers, used = new Set(), merged = [], removed = new Set(); let changed = false;
        const cells = new Map();
        const key = (x,y) => x + ':' + y;
        for (const [i, point] of sources.entries()) {
          const cell = key(Math.floor(point.x/near),Math.floor(point.y/near));
          if (!cells.has(cell)) cells.set(cell,[]);
          cells.get(cell).push(i);
        }
        for (let i = 0; i < sources.length; i++) {
          if (used.has(i)) continue; const group = { members: [...sources[i].members], x: sources[i].x, y: sources[i].y }; used.add(i);
          const col=Math.floor(group.x/near), row=Math.floor(group.y/near);
          const neighbours=[];
          for(let dx=-1;dx<=1;dx++) for(let dy=-1;dy<=1;dy++) {
            for(const j of cells.get(key(col+dx,row+dy)) || []) if(j>i) neighbours.push(j);
          }
          neighbours.sort((a,b)=>a-b);
          for (const j of neighbours) {
            if (used.has(j) || Math.hypot(sources[i].x - sources[j].x, sources[i].y - sources[j].y) > near) continue;
            group.members.push(...sources[j].members); used.add(j); changed = true;
          }
          if (group.members.length > 1) for (const entity of group.members) removed.add(entity.id);
          merged.push(group);
        }
        if (changed) layoutOrdinary(merged.filter(group => group.members.length > 1), removed);
      }
    }
    const showLabel=label=>{
      if ((label.entity || 'text' in label) && !readableLabel(label.entity,label.text)) return false;
      const r=label.rect;
      if (layoutMargin && label.entity && (r.left<0 || r.top<0 || r.right>width || r.bottom>viewportHeight || controlRects.some(rect=>intersects(rect,r)))) return false;
      return true;
    };
    capitalMarkers = fixedMarkers.concat(ordinaryMarkers);
    for (const label of areaWatermarks) {
      ctx.save(); ctx.globalAlpha = label.alpha*opacityOf(label.entity,label.selected); ctx.font = labelFont(label.weight,label.fontSize,label.serif);
      ctx.fillStyle = label.color; paintSpacedText(label.text, label.x, label.y, label.spacing); ctx.restore();
    }
    capitalClusters = ordinaryClusters;
    const visibleLabels=new Map([...baseLabels,...ordinaryLabels].filter(showLabel).map(label=>[label.entity?.id,label]));
    const visibleNames = new Set(visibleLabels.keys());
    const dottedCells = new Set(), dottedIds = new Set(), stationSpots = new Set();
    const dotPitch=capitalOrdinaryWorldPitch(scale);
    const paintMicroDot = (dot,secondaryRing) => {
      ctx.save();ctx.globalAlpha=opacityOf(dot.entity)*.8;ctx.fillStyle=dot.color || capitalPointColor(dot.entity,pal,theme,typeIndex);
      ctx.beginPath();ctx.arc(dot.x,dot.y,1.4,0,Math.PI*2);
      if (secondaryRing) {
        ctx.fillStyle=pal.land;ctx.fill();ctx.strokeStyle=pal.rail;ctx.lineWidth=1;ctx.stroke();
      } else ctx.fill();
      ctx.restore();
    };
    const microDot = (dot,secondaryRing = false,prepareOnly = false) => {
      const station=roleOf(dot.entity)==='station';
      if (!circleFits(dot.x,dot.y,1.4)) return;
      if (station) {
        const key=Math.round(dot.x/3)+':'+Math.round(dot.y/3);
        if (stationSpots.has(key)) return;
        stationSpots.add(key);
      } else {
        if (scale<18 && !dot.selected) return;
        const [x,y]=xy(dot.entity), key=Math.floor(x/dotPitch)+':'+Math.floor(y/dotPitch);
        if (!dot.selected && dottedCells.has(key)) return;
        dottedCells.add(key);
      }
      dottedIds.add(dot.entity.id);
      if (!prepareOnly) paintMicroDot(dot,secondaryRing);
      return true;
    };
    for (const ring of baseRings) if (!ring.fullRing && !visibleNames.has(ring.entity.id)) microDot(ring,ring.secondary || scale < 2.9 && !capitalBroadHub(ring.entity));
    for (const icon of [...baseIcons,...ordinaryIcons]) if (!visibleNames.has(icon.entity.id)) microDot(icon);
    for (const dot of [...baseDots,...ordinaryDots]) if (!visibleNames.has(dot.entity?.id)) microDot(dot);
    for (const marker of compactMarks) {
      ctx.save();ctx.globalAlpha=opacityOf(marker.entity);paintBadge(marker.badge);ctx.restore();
    }
    const paintRing = ring => {
      ctx.save();ctx.globalAlpha=opacityOf(ring.entity,ring.selected);
      ctx.beginPath(); ctx.arc(ring.x, ring.y, ring.radius, 0, Math.PI * 2); ctx.fillStyle = pal.land; ctx.fill(); ctx.strokeStyle = ring.selected ? pal.accent : pal.ink; ctx.lineWidth = ring.selected ? 2 : 1.5; ctx.stroke();
      paintBadge(ring.badge);ctx.restore();
    };
    for (const ring of baseRings) {
      if (visibleNames.has(ring.entity.id)) paintRing(ring);
      else if (ring.fullRing && circleFits(ring.x,ring.y,ring.radius)) {
        paintRing(ring);
        dottedIds.add(ring.entity.id);
      }
    }
    const paintIcon = icon => {
      ctx.save();ctx.globalAlpha=opacityOf(icon.entity,icon.selected);
      const color = icon.color || capitalPointColor(icon.entity, pal, theme,typeIndex);
      drawCircleIcon(ctx,icon.entity,icon.x,icon.y,icon.radius,pal,color,typeIndex);
      if (icon.selected) {
        ctx.beginPath(); ctx.arc(icon.x, icon.y, icon.radius + 3.4, 0, Math.PI * 2);
        ctx.strokeStyle = theme === 'night' ? 'rgba(126,194,250,.36)' : 'rgba(27,92,158,.26)'; ctx.lineWidth = 3.2; ctx.stroke();
        ctx.beginPath(); ctx.arc(icon.x, icon.y, icon.radius + 2, 0, Math.PI * 2);
        ctx.strokeStyle = pal.accent; ctx.lineWidth = 2; ctx.stroke();
      }
      paintBadge(icon.badge);
      const n=icon.number;
      if(n){
        roundedBox(ctx,n.left,n.top,n.right,n.bottom,6);
        ctx.fillStyle=pal.clusterBg || pal.land;ctx.fill();
        ctx.strokeStyle=pal.clusterBorder || pal.ink;ctx.lineWidth=1;ctx.stroke();
        ctx.fillStyle=pal.ink;ctx.font=labelFont(700,9);ctx.textAlign='center';ctx.textBaseline='middle';
        ctx.fillText(String(n.count),n.x,n.y+.5);
      }
      ctx.restore();
    };
    const paintLabel = label => {
      if (!showLabel(label)) return;
      ctx.save(); ctx.globalAlpha = label.alpha*opacityOf(label.entity,label.selected); ctx.font = labelFont(label.weight,label.fontSize,label.serif); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      const drawText=stroke=>{
        if (!label.lines) return paintSpacedText(label.text,label.x,label.y,label.spacing,'left',stroke);
        const half=(label.fontSize+2)/2;
        paintSpacedText(label.lines[0],label.x,label.y-half,label.spacing,'left',stroke);
        paintSpacedText(label.lines[1],label.x,label.y+half,label.spacing,'left',stroke);
      };
      if (label.badge) { roundedBox(ctx, label.rect.left - 4, label.rect.top - 1, label.rect.right + 4, label.rect.bottom + 1, 4); ctx.fillStyle = label.badge; ctx.fill(); }
      else if (label.selected) { roundedBox(ctx, label.rect.left - 4, label.rect.top - 2, label.rect.right + 4, label.rect.bottom + 2, 4); ctx.fillStyle = pal.land; ctx.fill(); ctx.strokeStyle = pal.accent; ctx.lineWidth = 1.5; ctx.stroke(); }
      else if (!label.watermark) { ctx.strokeStyle = pal.land; ctx.lineWidth = label.outlineWidth || 3; ctx.lineJoin = 'round'; drawText(true); }
      ctx.fillStyle = label.selected ? pal.accent : label.color; drawText(false); ctx.restore();
    };
    const groupOf = label => placedGroups.get(label.entity?.id) || markedGroups.get(label.entity?.id) || neutralActive.get(label.entity?.id);
    const ordinaryText = [...baseLabels,...ordinaryLabels];
    const switchable = label => groupOf(label)?.length > 1 && showLabel(label);
    const firstGroup = ordinaryText.findIndex(switchable);
    for (const icon of [...baseIcons, ...ordinaryIcons]) if (visibleNames.has(icon.entity.id)) paintIcon(icon);
    const ordinaryTop = firstGroup < 0 ? [] : ordinaryText.slice(firstGroup);
    for (let i = 0; i < (firstGroup < 0 ? ordinaryText.length : firstGroup); i++) paintLabel(ordinaryText[i]);
    const activeNames = new Set(activeLabels.filter(showLabel).map(label=>label.entity.id));
    const activeSymbols = [];
    for (const [symbols, paint, ring] of [[activeRings,paintRing,true],[activeIcons,paintIcon,false]]) {
      for (const symbol of symbols) {
        if (activeNames.has(symbol.entity.id)) activeSymbols.push(() => paint(symbol));
        else if (microDot(symbol,ring,true)) activeSymbols.push(() => paintMicroDot(symbol,ring));
      }
    }
    capitalMarkers=capitalMarkers.filter(m=>m.entity && (m.standalone || visibleNames.has(m.entity.id) || dottedIds.has(m.entity.id) || activeIds.has(m.entity.id)));
    capitalClusters=capitalClusters.filter(c=>c.w || dottedIds.has(c.members[0].id));
    for(const marker of capitalMarkers) marker.named=visibleNames.has(marker.entity.id) || activeNames.has(marker.entity.id);
    let allHits, hiddenTitle;
    function finishForeground() {
      if (firstGroup < 0 && !activeLabels.some(switchable)) {
        releaseGroupInk();
        for (const paint of activeSymbols) paint();
        for (const label of activeLabels) paintLabel(label);
        drawSearchResults();
        return;
      }
      // LJ-R29-CHOOSER-INK: replay the original draw order in just the chosen title's bounds.
      if (!groupInk) {
        groupInk = canvas.ownerDocument.createElement('canvas');
        groupInk.className = 'lj-map-group-ink';
        groupInk.setAttribute('aria-hidden','true');
        Object.assign(groupInk.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none'});
        container.appendChild(groupInk);
      }
      if (groupInk.width !== canvas.width) groupInk.width = canvas.width;
      if (groupInk.height !== canvas.height) groupInk.height = canvas.height;
      groupInk.hidden = false;
      const grouped = [...ordinaryTop,...activeLabels].filter(switchable);
      const ink = groupInk.getContext('2d');
      let muted = [];
      setOpenGroupInk = (state, full = false) => {
        const members = state?.kind === 'generic' && state.members;
        const matches = group => members && group && (members === group || members.length === group.length && members.every(member => group.some(row => row.id === member.id)));
        const next = members ? grouped.filter(label => matches(groupOf(label))) : [];
        if (!full && next.length === muted.length && next.every((label,i) => label === muted[i])) return;
        const dirty = [...muted,...next].map(label => expand(label.rect,6));
        muted = next;
        hiddenTitle = next.length ? matches : null;
        if (allHits) updateTitleHits();
        const paintText = label => {
          if (!muted.includes(label) && (full || dirty.some(r => intersects(r,expand(label.rect,5))))) paintLabel(label);
        };
        const ratio = Math.min(globalThis.devicePixelRatio || 1,2);
        ctx = ink;
        ctx.save();
        try {
          ctx.setTransform(ratio,0,0,ratio,0,0);
          if (!full) {
            ctx.beginPath();
            for (const r of dirty) {
              const x = Math.floor(r.left*ratio), y = Math.floor(r.top*ratio);
              ctx.rect(x/ratio,y/ratio,(Math.ceil(r.right*ratio)-x)/ratio,(Math.ceil(r.bottom*ratio)-y)/ratio);
            }
            ctx.clip();
          }
          ctx.clearRect(0,0,width,height);
          ordinaryTop.forEach(paintText);
          for (const paint of activeSymbols) paint();
          activeLabels.forEach(paintText);
          drawSearchResults();
          paintPositionCursor();
        } finally {
          ctx.restore();
          ctx = mainContext;
        }
        if (!full && gestureRaster?.blit && (dragPreview || splitResize?.moved || wheelActive)) schedule();
      };
      setOpenGroupInk(pickState,true);
    }
    finishForeground();
    labelHits = [...baseLabels, ...ordinaryLabels, ...activeLabels].filter(label=>label.entity && !label.watermark && showLabel(label)).map(label=>({...label.rect,entity:label.entity,group:groupOf(label)}));
    allHits = labelHits;
    updateTitleHits();
    function updateTitleHits() {
      hiddenGroupHits = hiddenTitle ? allHits.filter(hit => hiddenTitle(hit.group)) : [];
      labelHits = hiddenGroupHits.length ? allHits.filter(hit => !hiddenGroupHits.includes(hit)) : allHits;
    }
    if (!quotaActive || quotaReadyEpoch !== viewEpoch || touches.size || dragPreview || wheelActive || splitResize?.moved) return null;
    const winners = new Map();
    for (const marker of capitalMarkers) {
      const r=visibleLabels.get(marker.entity.id)?.rect;
      if (!r || !marker.named || !(marker.quotaRank>=300)) continue;
      winners.set(marker.entity.id,{layer:marker.quotaLayer,left:r.left-marker.x,right:r.right-marker.x,
        top:r.top-marker.y,bottom:r.bottom-marker.y});
    }
    return {regionEpoch,detail,focus:focusRegionCode,visibility:visibilityKey,hidden:hiddenIds,marks:facilityMarkRevision,
      reading:readingFilter,mode,scale,center:[...center],priority,winners};
  }
  async function openPickEntity(entity,expand,searchResult=false,areaVisit=false) {
    const token=pickToken;
    if (onOpenDetail) {
      const opened=await onOpenDetail(entity,expand,areaVisit,pickState?.kind==='generic');
      if(opened === true && token===pickToken)hideCapitalPickList();
    } else {
      hideCapitalPickList();selectLocal(entity,searchResult);
      if (areaVisit) await locate(entity,{areaVisit:true});
    }
  }
  function fillCapitalPick(focusKey = null) {
    const state = pickState;
    if (!state || !pickLayer) return;
    const doc = pickLayer.ownerDocument, root = pickLayer;
    const arriving = state.kind === 'facility' && state.status === 'ready' && root.dataset.pickStatus === 'loading';
    const focusMembers = arriving && (!doc.activeElement || doc.activeElement === root || doc.activeElement === doc.body);
    closeMapPager(root);root.replaceChildren(); root.dataset.kind = state.kind; root.dataset.pickStatus = state.status;
    const element = (tag, className, text) => {
      const node = doc.createElement(tag); if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const button = (className, text, action, key) => {
      const node = element('button', className, text); node.type = 'button';
      if (key) node.dataset.focusKey = key;
      node.addEventListener('click', event => { event.stopPropagation(); action(event); });
      return node;
    };
    const header = element('div', 'lj-map-pick-head');
    if (state.stack?.length) {
      const backBtn = button('lj-map-pick-back', '← 返回', () => {
        const previous = state.stack[state.stack.length - 1], stack = state.stack.slice(0, -1);
        startCapitalPick({...previous, stack});
        const items=pickLayer?.querySelector('.lj-map-pick-items');if(items)items.scrollTop=previous.scroll || 0;
      }, 'back');
      backBtn.title = '返回上一级'; backBtn.setAttribute('aria-label', '返回上一级');
      header.appendChild(backBtn);
    }
    const parent = state.record?.parent || state.parent;
    const titleName=state.kind==='search'?'搜索结果':state.kind==='generic'?'此处可选':parent?.name || parent?.n || '设施清单';
    const count=state.kind==='facility'?state.record?.members.length:state.members.length;
    const countText=count==null?'':(state.kind==='facility'?'·下辖':'·附近')+count+'处';
    const titleText=titleName+countText;
    // LJ-R29-DIRECTORY-CURRENT: a focus ring follows keyboard input; the check follows the real place ID.
    const markCurrent = (target, host) => {
      target.setAttribute('aria-current','true');
      const mark=element('span','lj-map-pick-current','✓ 当前');
      mark.setAttribute('aria-hidden','true');
      host.appendChild(mark);
    };
    const parentCurrent = state.kind==='facility' && parent?.id && parent.id===selected?.id;
    const title = element('div','lj-map-pick-title');
    title.appendChild(element('span','lj-map-pick-title-name',titleName));
    if(count!=null)title.appendChild(element('span','lj-map-pick-title-count',countText));
    if(parentCurrent)markCurrent(title,title);
    title.id = 'lj-map-pick-heading'; title.title = titleText; header.appendChild(title);
    if (state.kind === 'facility' && state.status === 'ready' && parent) {
      if (!parentCurrent) {
        const building=['ordinary','venue'].includes(capitalBuildingKind(parent)) && !String(spatialCategoryId(parent.materialTypeId || parent.classificationId)).startsWith('EX_C');
        const selfBtn = button('lj-map-pick-self',building?'选本楼':'选此处',()=>openPickEntity(parent,false),'self');
        selfBtn.title = '选中'+titleName; header.appendChild(selfBtn);
      }
      const headAppend = button('lj-map-pick-head-append', '＋追加', () => onAppend(parent), 'head-append');
      headAppend.title = '追加'+titleName+'到输入框'; header.appendChild(headAppend);
    }
    if (state.kind === 'search') header.appendChild(button('lj-map-pick-self lj-map-pick-spread', '放大散开', () => spreadSearchGroup(state), 'spread'));
    const closeBtn = button('lj-map-pick-close', '×', () => hideCapitalPickList(true), 'close');
    closeBtn.title = '关闭清单'; closeBtn.setAttribute('aria-label', '关闭');
    header.appendChild(closeBtn);
    root.appendChild(header); root.setAttribute('aria-labelledby', title.id);
    if (state.status === 'loading') {
      root.appendChild(element('div', 'lj-map-pick-status', '正在读取楼内成员…'));
      root.focus?.(); return;
    }
    if (state.status === 'error') {
      root.appendChild(element('div', 'lj-map-pick-status lj-map-pick-error', '成员读取失败，请重试。'));
      root.appendChild(button('lj-map-pick-retry', '重新读取', () => showCapitalFacilityList(state.parent, state.point, state.stack, state.restore), 'retry'));
      root.focus?.(); return;
    }
    const source = state.kind === 'facility' ? state.record.members : state.members;
    const members = state.kind === 'facility' ? [...source].sort(compareBuildingMembers) : source;
    if (state.kind === 'facility') {
      const groups = MAP_POINT_GROUPS.filter(group => members.some(entity => capitalGroup(entity,capitalCategory(entity,typeIndex)) === group.id));
      if (groups.length > 1) {
        const field = element('label', 'lj-map-pick-filter-field');
        field.appendChild(element('span', 'lj-map-pick-filter-label', '类型'));
        const select = element('select', 'lj-map-pick-filter'); select.setAttribute('aria-label', '筛选楼内成员类型');
        const all = element('option', '', '全部类型（' + members.length + '）'); all.value = ''; select.appendChild(all);
        for (const group of groups) {
          const option = element('option', '', group.label + '（' + members.filter(entity => capitalGroup(entity,capitalCategory(entity,typeIndex)) === group.id).length + '）');
          option.value = group.id; select.appendChild(option);
        }
        select.value = state.filter === 'all' ? '' : state.filter;
        select.addEventListener('change', event => { event.stopPropagation(); state.filter = select.value || 'all'; state.page = 1; renderCapitalPick('filter'); });
        select.dataset.focusKey = 'filter'; field.appendChild(select); root.appendChild(field);
      }
    }
    const filtered = state.kind === 'facility' && state.filter !== 'all' ? members.filter(entity => capitalGroup(entity,capitalCategory(entity,typeIndex)) === state.filter) : members;
    if (focusMembers && !state.restore && !parentCurrent && selected?.id) {
      const currentIndex=filtered.findIndex(entity=>entity.id===selected.id);
      if(currentIndex>=0)state.page=Math.floor(currentIndex/30)+1;
    }
    const pageCount = Math.max(1, Math.ceil(filtered.length / 30)); state.page = Math.max(1, Math.min(state.page || 1, pageCount));
    const list = element('div', 'lj-map-pick-items'); list.setAttribute('role', 'list');
    const pageMembers = filtered.slice((state.page - 1) * 30, state.page * 30);
    const layout=doc.body?.dataset?.layout, showDetailButton=layout!=='portrait' && layout!=='mobile';
    for (const entity of pageMembers) {
      const name = entity.name || entity.n || entity.id, category = MAP_POINT_CATEGORIES.find(row => row.id === mapPointCategoryIds(entity,typeIndex)[0]);
      const typeName = entity.type || category?.label || MAP_POINT_GROUPS.find(group => group.id === capitalGroup(entity,capitalCategory(entity,typeIndex)))?.label || '地点';
      const row = element('div', 'lj-map-pick-row lj-map-list-row'); row.dataset.id = entity.id; row.setAttribute('role', 'listitem');
      const nestedCount=Number(entity.directoryChildCount ?? countedAnchors[entity.id] ?? entity.nestedCount ?? entity.childCount);
      const canDrill=nestedCount>0;
      const drill=()=>{
        const previous={...state,scroll:list.scrollTop};
        showCapitalFacilityList(entity,state.point,[...(state.stack || []),previous],null,nestedCount);
      };
      const open=expand=>openPickEntity(entity,expand,state.kind==='search');
      const choose=button('lj-map-pick-choice lj-map-row-main','',()=>open(false), 'entity-'+entity.id);
      if (state.kind === 'search') choose.appendChild(element('span','lj-map-pick-index','#' + state.numbers.get(entity.id)));
      const fav=favoriteOf(entity) || facilityHasFavorite(entity), content=bodyOf(entity) || facilityHasContent(entity);
      choose.title=name;choose.setAttribute('aria-label',[name,typeName,fav?'收藏':'',content?'有稿':''].filter(Boolean).join('，'));
      const iconHost=element('span','lj-map-pick-icon-wrap'),icon=element('canvas','lj-map-pick-icon');
      icon.setAttribute('aria-hidden','true');
      paintEntityCircleIcon(icon,entity,theme,typeIndex);
      iconHost.appendChild(icon);iconHost.insertAdjacentHTML('beforeend',placeMarkIcon(fav,content));choose.appendChild(iconHost);
      const copy=element('span','lj-map-pick-copy'),nameLine=element('span','lj-map-pick-name',name);
      copy.appendChild(nameLine);
      const info=catalog.get?.(entity.id) || facilityGroups.get(entity.id)?.parent;
      const admin=entity.adminNodes?.at?.(-1) || info?.adminNodes?.at?.(-1) || entity.adminNodeId || info?.adminNodeId || entity.adminPath?.at?.(-1) || info?.adminPath?.at?.(-1);
      const floor=entity.floorLabel || entity.floor || info?.floorLabel || info?.floor;
      const hint=state.kind==='generic' ? ''
        : state.kind==='facility' ? floor || entity.shortIntro || info?.shortIntro || entity.summary || info?.summary || ''
        : entity.areaName || info?.areaName || admin?.name || (typeof admin==='string' && catalog.get?.(admin)?.name) || info?.districtName || '';
      const meta=element('span','lj-map-pick-meta');
      if (state.kind!=='search' && !parentCurrent && selected?.id===entity.id) markCurrent(choose,meta);
      meta.appendChild(element('i','lj-place-chip',typeName));
      if(typeof hint==='string' && hint && hint!==name) {
        meta.appendChild(element('span','lj-map-row-secondary',hint));
        if(state.kind==='facility' && !floor) copy.dataset.mapIntroType=typeName;
      }
      copy.appendChild(meta);choose.appendChild(copy);row.appendChild(choose);
      const actions=element('div','lj-map-row-actions');
      if(canDrill || showDetailButton) {
        const mainAction=canDrill ? button('lj-map-pick-members',nestedCount+'›',drill,'members-'+entity.id)
          : button('lj-map-pick-detail','详',()=>open(true),'detail-'+entity.id);
        mainAction.title=canDrill?'查看下辖（'+nestedCount+' 处）':'打开「'+name+'」详情';
        mainAction.setAttribute('aria-label',mainAction.title);actions.appendChild(mainAction);
      }
      for(const kind of ['origin','destination']) {
        const node=button('lj-map-pick-endpoint',kind==='origin'?'起':'终',()=>onEndpoint?.(kind,entity),kind+'-'+entity.id);
        node.dataset.listEndpoint=kind;node.dataset.rowId=entity.id;actions.appendChild(node);
      }
      const rowAppend=button('lj-map-pick-append','＋',()=>onAppend(entity),'append-'+entity.id);
      rowAppend.title='追加「'+name+'」到聊天输入框';rowAppend.setAttribute('aria-label',rowAppend.title);
      actions.appendChild(rowAppend);row.appendChild(actions);
      list.appendChild(row);
    }
    if (!pageMembers.length) list.appendChild(element('div', 'lj-map-pick-status', '没有符合当前条件的成员。'));
    root.appendChild(list);
    state.rowById=new Map(pageMembers.map(entity=>[entity.id,entity]));
    updateListRouteButtons(root,getRouteEndpoints?.(),id=>state.rowById.get(id));
    if(pageCount>1) {
      const footer=element('div','lj-map-pick-pages');footer.setAttribute('aria-label','清单分页');
      footer.innerHTML=mapPagerMarkup({page:state.page,pages:pageCount});
      root.appendChild(footer);
      bindMapPager(footer,root,{page:state.page,pages:pageCount,onPage:page=>{
        state.page=page;renderCapitalPick();root.querySelector('[data-page-menu]')?.focus({preventScroll:true});
      }});
    }
    if (focusKey) {
      const find = node => node.dataset?.focusKey === focusKey ? node : Array.from(node.children || []).map(find).find(Boolean);
      find(root)?.focus?.();
    } else if (focusMembers) {
      const choice = list.querySelector('.lj-map-pick-choice[aria-current="true"]') || list.querySelector('.lj-map-pick-choice');
      choice?.focus?.({preventScroll:true});
    }
  }
  // Every change to the content of the list changes its height, so the list is placed again after each of them.
  function renderCapitalPick(focusKey = null) { fillCapitalPick(focusKey); positionCapitalPick(); }
  function pickSubjectBounds() {
    const source=pickState.stack?.[0] || pickState;
    const members=source.members || [source.parent];
    const ids=new Set(members.map(e=>e?.id).filter(Boolean));
    const belongs=item=>ids.has(item.entity?.id) || (item.group || item.members)?.some(e=>ids.has(e.id));
    const boxes=[], names=[];
    const circle=(x,y,r)=>({left:x-r,right:x+r,top:y-r,bottom:y+r});
    if (source.kind==='search') {
      const pin=searchHits.find(v=>v.kind==='cluster' && v.members?.some(m=>ids.has(m.entity.id)));
      if (pin) boxes.push(circle(pin.x,pin.y,pin.radius));
    } else {
      // Keep the sheet's reference bounds stable while the group's ink and hit target are hidden.
      for(const label of labelHits.concat(hiddenGroupHits)) if(belongs(label)) names.push({left:label.left-5,right:label.right+5,top:label.top-3,bottom:label.bottom+3});
      boxes.push(...names);
      for(const marker of capitalMarkers) if(belongs(marker)) {
        boxes.push(circle(marker.x,marker.y,marker.radius+3));
        if(marker.badge)boxes.push(marker.badge);
        if(marker.number)boxes.push(marker.number);
      }
      for(const cluster of capitalClusters) if(belongs(cluster))boxes.push(cluster.rect);
    }
    if (!boxes.length) return null;
    const blit=gestureRaster?.blit;
    const shownBounds=rects=>{
      const bounds=rects.reduce((b,r)=>({left:Math.min(b.left,r.left),right:Math.max(b.right,r.right),top:Math.min(b.top,r.top),bottom:Math.max(b.bottom,r.bottom)}));
      return blit ? {left:blit.x+bounds.left*blit.zoom,right:blit.x+bounds.right*blit.zoom,top:blit.y+bounds.top*blit.zoom,bottom:blit.y+bounds.bottom*blit.zoom} : bounds;
    };
    return {...shownBounds(boxes),name:names.length ? shownBounds(names) : null};
  }
  // LJ-PICK-LIST-FIT-20261122: the list opens beside the clicked point, inside the part of the map that shows and
  // clear of the page controls laid over the map. Its greatest height is 640, or less where that part of the map is lower; where no clear
  // place holds the whole list, the list is shortened until one does.
  function positionCapitalPick(onlyIfChanged=false) {
    if (!pickLayer || !pickState) return;
    placeCapitalPick(onlyIfChanged);
    syncPickGeography();
  }
  function releasePickGeography() {
    if (!pickGeography) return;
    pickSizeObserver?.disconnect();
    pickSizeObserver = null;
    pickGeography.width = pickGeography.height = 0;
    pickGeography.remove();
    pickGeography = pickGeographyView = null;
  }
  // LJ-R29-PICK-GEOGRAPHY: only the sheet's actual bounds get a clean base beneath its single paper surface.
  function syncPickGeography() {
    if (!pickLayer || !map || (pickState?.kind !== 'generic' && pickState?.kind !== 'facility')) {
      releasePickGeography();
      return;
    }
    const mapRect=canvas.getBoundingClientRect(),sheet=pickLayer.getBoundingClientRect();
    if (!mapRect.width || !sheet.width || !sheet.height) return;
    const factor=width/mapRect.width;
    const x=(sheet.left-mapRect.left)*factor,y=(sheet.top-mapRect.top)*factor,w=sheet.width*factor,h=sheet.height*factor;
    const ratio=Math.min(globalThis.devicePixelRatio || 1,2);
    const view=[x,y,w,h,width,viewportHeight,center[0],center[1],scale,mode,theme,ratio,map,roads,overlays,overviewLand,landRevision];
    if (pickGeographyView && view.every((value,i)=>value===pickGeographyView[i])) return;
    if (!pickGeography) {
      pickGeography=canvas.ownerDocument.createElement('canvas');
      pickGeography.className='lj-map-pick-geography';
      pickGeography.setAttribute('aria-hidden','true');
      const radius=canvas.ownerDocument.defaultView?.getComputedStyle(pickLayer).borderRadius;
      Object.assign(pickGeography.style,{position:'absolute',pointerEvents:'none',zIndex:'6',borderRadius:radius});
      container.appendChild(pickGeography);
      if (typeof ResizeObserver !== 'undefined') {
        pickSizeObserver=new ResizeObserver(syncPickGeography);
        pickSizeObserver.observe(pickLayer);
      }
    }
    pickGeographyView=view;
    Object.assign(pickGeography.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});
    const pixelsW=Math.max(1,Math.round(w*ratio)),pixelsH=Math.max(1,Math.round(h*ratio));
    if (pickGeography.width!==pixelsW) pickGeography.width=pixelsW;
    if (pickGeography.height!==pixelsH) pickGeography.height=pixelsH;
    const prior=ctx, local=pickGeography.getContext('2d');
    // The widest capital street edge is 12px; include paths whose stroke just enters the crop.
    geographyClip=[...world([x-6,y-6]),...world([x+w+6,y+h+6])];
    ctx=local;
    try {
      const sx=pixelsW/w,sy=pixelsH/h;
      local.setTransform(1,0,0,1,0,0);
      local.fillStyle=palette.sea;local.fillRect(0,0,pixelsW,pixelsH);
      local.setTransform(sx*scale,0,0,sy*scale,sx*(width/2-center[0]*scale-x),sy*(viewportHeight/2-center[1]*scale-y));
      paintGeographicBase();
    } finally {
      ctx=prior;
      geographyClip=null;
    }
  }
  function placeCapitalPick(onlyIfChanged=false) {
    if (!pickLayer || !pickState) return;
    const subject=pickSubjectBounds(), signature=subject && [subject.left,subject.top,subject.right,subject.bottom,subject.name?.left,subject.name?.top,subject.name?.right,subject.name?.bottom].join(',');
    if (onlyIfChanged===true && signature===pickState.drawnSubject) return;
    pickState.drawnSubject=signature;
    const style = pickLayer.style, shown = Math.min(height, viewportHeight);
    const overlap=(r,x,y,w,h)=>r ? Math.max(0,Math.min(x+w,r.right)-Math.max(x,r.left))*Math.max(0,Math.min(y+h,r.bottom)-Math.max(y,r.top)) : 0;
    const narrow=pickLayer.ownerDocument.body?.dataset.layout!=='desktop', full=narrow && container.closest?.('#fullMapCanvas');
    if (full || narrow && pickLayer.className.includes('lj-map-pick-sheet')) {
      let upper,lower;
      if (full) {
        const sheetStyle=pickLayer.ownerDocument.defaultView.getComputedStyle(pickLayer);
        upper=parseFloat(sheetStyle.getPropertyValue('--lj-list-top')) || 46;
        lower=Math.min(shown,parseFloat(sheetStyle.getPropertyValue('--lj-fullmap-sky-h')) || shown)-6;
      } else {
        const strips=(getPickObstacles(width,height) || []).filter(r=>r.right-r.left>width*.5 && r.top<shown && r.bottom>0).sort((a,b)=>a.top-b.top);
        let start=0; upper=0; lower=0;
        for (const block of [...strips,{top:shown,bottom:shown}]) {
          if (block.top-start>lower-upper) {upper=start;lower=block.top;}
          start=Math.max(start,block.bottom);
        }
        upper+=8;lower-=8;
        style.maxHeight=Math.max(0,Math.min(640,lower-upper))+'px';
      }
      let h=pickLayer.offsetHeight;
      const end=Math.max(upper,lower-h);
      const preferred=full?upper:end;
      let y=preferred;
      if (subject) {
        const x=pickLayer.offsetLeft,w=pickLayer.offsetWidth;
        const candidates=[preferred,upper,end,...[subject,subject.name].filter(Boolean).flatMap(r=>[r.top-h-4,r.bottom+4])];
        let best=null;
        for(const candidate of candidates){
          const top=Math.max(upper,Math.min(end,candidate));
          const text=overlap(subject.name,x,top,w,h),total=overlap(subject,x,top,w,h),distance=Math.abs(top-preferred);
          if (!best || text<best.text || text===best.text && (total<best.total || total===best.total && distance<best.distance)) best={top,text,total,distance};
        }
        y=best.top;
        if (best.text>0 && !full && width<560 && globalThis.matchMedia?.('(pointer: coarse)')?.matches) {
          const list=pickLayer.querySelector('.lj-map-pick-items'),first=list?.firstElementChild;
          if (first) {
            const above=subject.name.top-4-upper,below=lower-subject.name.bottom-4;
            const space=Math.floor(Math.max(above,below));
            const required=h-list.clientHeight+first.offsetHeight+(first.nextElementSibling ? 8 : 0);
            if (space>=required && space<h) {
              style.maxHeight=space+'px';h=pickLayer.offsetHeight;
              y=below>=above ? lower-h : upper;
            }
          }
        }
      }
      if(full) {
        style.setProperty('--lj-pick-top',y+'px');
        style.setProperty('--lj-pick-height',h+'px');
      } else style.bottom=height-y-h+'px';
      return;
    }
    const point = pickState.point, edge = 8, tallest = Math.max(120, Math.min(640, shown - edge * 2));
    style.maxHeight = tallest + 'px';
    const w = pickLayer.offsetWidth || 316, natural = pickLayer.offsetHeight || 320;
    const blocks = (getPickObstacles(width, height) || []).filter(block => block.right > block.left && block.bottom > block.top);
    const covered = (x, y, h) => blocks.reduce((sum, block) => sum + Math.max(0, Math.min(x + w, block.right) - Math.max(x, block.left)) * Math.max(0, Math.min(y + h, block.bottom) - Math.max(y, block.top)), 0);
    const clampX = x => Math.max(edge, Math.min(Math.max(edge, width - w - edge), x));
    let best = null;
    for (let limit = tallest; !best; limit = Math.max(200, limit - 20)) {
      const h = Math.min(natural, limit), clampY = y => Math.max(edge, Math.min(Math.max(edge, shown - h - edge), y));
      // First right of the point and below it, or the other side where the list does not fit there; then every place that touches a control.
      const right = (subject?.right ?? point[0]) + edge, left = (subject?.left ?? point[0]) - edge - w, below = (subject?.bottom ?? point[1]) + edge, above = (subject?.top ?? point[1]) - edge - h;
      const edges=subject?.name ? [...blocks,subject.name] : blocks;
      const xs = [right + w <= width - edge ? right : left, right, left, ...edges.flatMap(block => [block.left - w - 4, block.right + 4])].map(clampX);
      const ys = [below + h <= shown - edge ? below : above, below, above, ...edges.flatMap(block => [block.top - h - 4, block.bottom + 4])].map(clampY);
      let clear = null, least = null;
      for (const x of xs) for (const y of ys) {
        const area = covered(x, y, h), cost = Math.abs(x - xs[0]) + Math.abs(y - ys[0]);
        const text=overlap(subject?.name,x,y,w,h),total=overlap(subject,x,y,w,h);
        const better=old=>!old || text<old.text || text===old.text && (total<old.total || total===old.total && cost<old.cost);
        if (!area && better(clear)) clear = { x, y, text,total,cost };
        if (!least || area < least.area || area === least.area && better(least)) least = { x, y, area, text,total,cost };
      }
      if (clear || limit <= 200 || natural <= 200) best = { ...(clear || least), limit };
    }
    style.maxHeight = best.limit + 'px'; style.left = best.x + 'px'; style.top = best.y + 'px';
  }
  function startCapitalPick(state) {
    const doc = canvas.ownerDocument || globalThis.document; if (!doc || !container.appendChild) return null;
    const sheet = coarseLayout(), point = state.point || [width / 2, viewportHeight / 2];
    const generic=state.kind==='generic', opener=doc.activeElement;
    const returnTo=generic && (pickState?.returnTo || (opener && opener!==doc.body && opener!==doc.documentElement && !pickLayer?.contains(opener) ? opener : canvas));
    const selectedIndex=generic && selected ? state.members.findIndex(member=>member.id===selected.id) : -1;
    const page=state.page || (selectedIndex>=0 ? Math.floor(selectedIndex/30)+1 : 1);
    pickState = { ...state, point, page, returnTo, filter: state.filter || 'all', epoch: viewEpoch, token: ++pickToken };
    setOpenGroupInk?.(pickState);
    // LJ-R29-CHOOSER-FOCUS: focus a decision without committing it or replacing the current place.
    function focusOpening() {
      const choice=generic && (pickLayer.querySelector('.lj-map-pick-choice[aria-current="true"]') || pickLayer.querySelector('.lj-map-pick-choice'));
      (choice || pickLayer).focus?.({preventScroll:true});
    }
    if (pickLayer) {
      renderCapitalPick();
      focusOpening();
      return pickState.token;
    }
    pickLayer = doc.createElement('div'); pickLayer.className = sheet ? 'lj-map-pick-list lj-map-pick-sheet' : 'lj-map-pick-list';
    pickLayer.tabIndex = -1; pickLayer.setAttribute('role', 'dialog'); pickLayer.setAttribute('aria-label', '地点清单');
    Object.assign(pickLayer.style, { position: 'absolute', zIndex: '8' });
    pickLayer.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); hideCapitalPickList(true); } });
    if (sheet) {
      pickBackdrop = doc.createElement('div'); pickBackdrop.className = 'lj-map-pick-backdrop';
      Object.assign(pickBackdrop.style, { position: 'absolute', inset: '0', zIndex: '7' });
      // A touch that opens the sheet can deliver its subsequent click to the new backdrop.
      pickBackdrop.addEventListener('pointerdown', event => {
        const tap=lastBuildingTap;
        const p=event && localPoint(event);
        if (tap && p && Date.now()-tap.time<360 && Math.hypot(p[0]-tap.point[0],p[1]-tap.point[1])<18) {
          lastBuildingTap=null; hideCapitalPickList(); dive(tap.entity,p);
        } else pickBackdrop.addEventListener('click',hideCapitalPickList,{once:true});
      }); container.appendChild(pickBackdrop);
    }
    container.appendChild(pickLayer);
    onPickListChange?.(true);
    if (!pickLayer) return null;
    renderCapitalPick();
    focusOpening();
    return pickState.token;
  }
  function showCapitalPickList(members, point) {
    startCapitalPick({ kind: 'generic', status: 'ready', members, point, stack: [] });
  }
  // LJ-PICK-OPENING-TOUCH: a touch can release on the canvas and send its mouse events to the newly opened list.
  function captureOpeningTouch(layer, opening, parent, began = Date.now()) {
    const x = opening.clientX, y = opening.clientY;
    lastTouch = null;
    const listeners = new AbortController(), capture = {capture:true, signal:listeners.signal};
    let pending = true, repeat = false;
    const finish = () => { pending = repeat = false; listeners.abort(); };
    const distance = event => Math.hypot(event.clientX - x, event.clientY - y);
    if (parent) lastBuildingTap = {entity:parent, point:localPoint(opening), time:began};
    layer.addEventListener('pointerdown', event => {
      pending = false;
      if (!repeat && parent && pickState?.parent?.id === parent.id && event.pointerType === 'touch' && Date.now() - began < 360 && distance(event) < 18) repeat = true;
      else finish();
    }, capture);
    layer.addEventListener('pointercancel', finish, capture);
    function mouseEvent(event) {
      // Embedded Chromium may only supply a MouseEvent, with integer screen coordinates.
      const touch = event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents ||
        (!event.pointerType && !event.sourceCapabilities && distance(event) < (repeat ? 18 : 2));
      if ((!pending && !repeat) || !event.detail || !touch) { finish(); return; }
      if (repeat && distance(event) >= 18) { finish(); return; }
      event.preventDefault(); event.stopImmediatePropagation();
      if (event.type !== 'click') return;
      if (repeat) {
        finish(); lastBuildingTap = null; hideCapitalPickList(); dive(parent, localPoint(event));
      } else { pending = false; if (!parent) finish(); }
    }
    // A native select can open on the compatibility mousedown, before the click arrives.
    layer.addEventListener('mousedown', mouseEvent, capture);
    if (pickState?.kind==='generic' && pickBackdrop)
      pickBackdrop.addEventListener('mousedown',mouseEvent,{...capture,once:true});
    layer.addEventListener('click', mouseEvent, capture);
  }
  async function showCapitalFacilityList(parent, point, stack = [], restore = null, childCount = 0, knownGroup = null) {
    const token = startCapitalPick({ kind: 'facility', status: 'loading', parent, point, stack, restore, page: restore?.page, filter: restore?.filter });
    if (token === null) return;
    const epoch = viewEpoch;
    try {
      // A shopping street inside a building can own directory children through a different membership relation.
      let record = catalog.mapDirectChildren ? await catalog.mapDirectChildren(parent,[...favoritePlaceIds]) :
        knownGroup || (parent.kind==='facility' || !childCount ? await facilityGroup(parent.id, true) : null);
      if (!record && childCount>0) {
        const children=await catalog.browsePage(parent.id,{limit:childCount,favoriteIds:[...favoritePlaceIds]});
        record={parent,members:children.items};
      }
      if (dead || token !== pickToken || epoch !== viewEpoch) return;
      if (!record?.members.length) { const leaf=record?.parent || parent;await openPickEntity(leaf,false);return; }
      pickState = { ...pickState, status: 'ready', record, parent: record.parent, page: restore?.page || 1, filter: restore?.filter || 'all' };
      renderCapitalPick();
    } catch {
      if (dead || token !== pickToken || epoch !== viewEpoch) return;
      pickState = { ...pickState, status: 'error' }; renderCapitalPick();
    }
  }
  // LJ-MAP-SEARCH-PAGE-20261101: one current-page layer keeps list numbers at their actual positions, outside ordinary point sampling.
  const searchPoints = (rows = searchResults) => rows.map((entity, index) => ({ entity, number: index + 1,
    point: xy(entity) }))
    .filter(row => row.point && !hidden(row.entity) && !isLivingArea(row.entity) && isMapPointVisible(row.entity, pointVisibility,typeIndex));
  function hasSearchResults() {
    return Boolean(searchResults.length || pendingSearchResults || searchHits.length || hoveredSearchId || expandedSearch);
  }
  function setSearchResults(rows = [], pageKey = '') {
    if (!rows.length && !hasSearchResults()) return {total:0,located:0};
    const next = [...rows];
    if (touches.size && next.length) pendingSearchResults = { rows: next, pageKey };
    else {
      const append = next.length >= searchResults.length && searchResults.every((entity, index) => entity.id === next[index]?.id);
      const pageChanged = !next.length || !append || overviewPage !== pageKey;
      overviewPage = pageKey;
      pendingSearchResults = null; searchResults = next;
      if (pageChanged) {
        previousCore = null;
        expandedSearch = null;
        searchHits = []; hoveredSearchId = null;
        if (typeof onSearchHover === 'function') reportPinHover();
        canvas.dataset.searchMarkerCount = canvas.dataset.searchVisualCount = '0';
        if (pickState?.kind === 'search') hideCapitalPickList();
      }
      schedule();
    }
    return { total: next.length, located: searchPoints(next).length };
  }
  async function fitSearchResults() {
    expandedSearch = null;
    releaseLivingFocus();
    const rows = searchPoints(); if (!rows.length || !map) return false;
    // LJ-R10-SEARCH-OVERVIEW: the first overview fits the local majority; a repeat can include distant islands.
    const points = rows.map(row => row.point);
    const pointBounds = group => {
      const xs = group.map(p => p[0]), ys = group.map(p => p[1]);
      return [Math.min(...xs) - 1, Math.min(...ys) - 1, Math.max(...xs) + 1, Math.max(...ys) + 1];
    };
    let area = pointBounds(points);
    if (points.length >= 4) {
      const middle = axis => {
        const sorted = points.map(p => p[axis]).sort((a, b) => a - b);
        return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
      };
      const x = middle(0), y = middle(1);
      const distances = points.map(p => Math.hypot(p[0] - x, p[1] - y));
      const sorted = [...distances].sort((a, b) => a - b);
      const cutoff = Math.max(12, 3.5 * sorted[Math.floor((sorted.length - 1) * 0.8)]);
      const core = points.filter((_, i) => distances[i] <= cutoff);
      if (core.length < points.length && core.length >= Math.ceil(points.length * 0.75)) {
        const key = JSON.stringify(rows.map(({entity, point}) => [entity.id, ...point]));
        const local = pointBounds(core);
        if (previousCore !== key) area = local;
        else {
          const frame = getLivingAreaFrame(local[2] - local[0], local[3] - local[1], width, viewportHeight);
          const view = frame ? [...world([frame.x - frame.width / 2, frame.y - frame.height / 2]),
            ...world([frame.x + frame.width / 2, frame.y + frame.height / 2])] : bounds(viewportHeight);
          if (view[0] > local[0] || view[1] > local[1] || view[2] < local[2] || view[3] < local[3]) area = local;
        }
        previousCore = key;
      } else previousCore = null;
    } else previousCore = null;
    outline = null; fit(area, 100, true);
    scale = Math.min(maxScale(), scale); changed(); await refresh(); return true;
  }
  function viewportSearchRows() {
    if (!searchResults.length) return [];
    const controls = getSearchObstacles?.(width,viewportHeight) || getPickObstacles(width,height) || [];
    return searchPoints().map(row => {
      const [x,y] = screen(row.point);
      return {...row,x,y};
    }).filter(row => uncovered(row.x,row.y,controls));
  }
  function getVisibleSearchCount() { return viewportSearchRows().length; }
  // LJ-MAP-PIN-LINK: use exactly the single pin or merged group that would receive the click.
  function reportPinHover(pin = null) {
    if (pin === hoveredPin) return;
    hoveredPin = pin;
    onSearchHover?.(pin?.members ? pin.members.map(row => row.entity.id) : pin ? [pin.entity.id] : []);
  }
  function setHoveredSearchEntity(id) {
    const next = id && searchResults.some(row => row.id === id) ? id : null;
    if (next === hoveredSearchId) return;
    hoveredSearchId = next;
    schedule();
  }
  function clearSearchMarkerTop() {
    markerTopHost?.style.removeProperty('--lj-search-marker-top');
    markerTopHost = null;
  }
  function syncSearchMarkerTop(rows, visuals) {
    const host = container.parentElement;
    const centered = host?.id === 'fullMapCanvas' && host.clientHeight > 0 && !dragPreview && selected && rows.some(row =>
      row.entity.id === selected.id && Math.abs(row.x - width / 2) <= 1 && Math.abs(row.y - viewportHeight / 2) <= 1);
    if (!centered) { clearSearchMarkerTop(); return; }
    const cluster = visuals.find(v => v.kind === 'cluster' && v.members.some(row => row.entity.id === selected.id));
    let top = Infinity;
    for (const v of visuals) {
      if (v === cluster) {
        // The rear rim projects 2.35 px above the cluster face; its tip has an 11 px aura.
        top = Math.min(top, v.y - v.h / 2 - 2.35, v.tipY - 11, v.badge?.top ?? Infinity);
      } else if (v.kind === 'pin' && (v.entity.id === selected.id || v.active && cluster?.members.some(row => row.entity.id === v.entity.id))) {
        top = Math.min(top, v.y - v.radius - (v.active ? 1.2 : 0) - 1.5, v.tipY - 1.5, v.badge?.top ?? Infinity);
      }
    }
    if (!Number.isFinite(top)) { clearSearchMarkerTop(); return; }
    if (markerTopHost !== host) clearSearchMarkerTop();
    markerTopHost = host;
    const value = Math.floor(top * host.clientHeight / height) + 'px';
    if (host.style.getPropertyValue('--lj-search-marker-top') !== value) host.style.setProperty('--lj-search-marker-top', value);
  }
  function layoutSearchResults() {
    const rows = viewportSearchRows();
    if (hoveredPin && (hoveredPin.members || [hoveredPin]).some(pin => !rows.some(row => row.entity.id === pin.entity.id))) reportPinHover();
    canvas.dataset.searchMarkerCount = String(rows.length);
    const visuals = layoutSearchPins(rows, width, viewportHeight, selected?.id, hoveredSearchId, expandedSearch);
    canvas.dataset.searchVisualCount = String(visuals.length);
    for (const v of visuals) {
      if (v.kind === 'pin') v.badge = searchBadge(v.entity, v.x, v.y, v.radius + (v.active ? 1.2 : 0));
      else v.badge = placeMarkGeometry(v.members.some(row => starOf(row.entity)), v.members.some(row => contentMarkOf(row.entity)),
        v.x - v.w / 2 + v.h / 2, v.y, v.h / 2 + 1);
    }
    syncSearchMarkerTop(rows, visuals);
    return visuals;
  }
  function drawSearchResults() {
    const markPalette = capitalMapPalette(theme);
    for (const visual of searchHits) if (visual.expanded) drawSearchPin(ctx, visual, palette, theme, roundedBox, true);
    for (const visual of searchHits) {
      drawSearchPin(ctx, visual, palette, theme, roundedBox);
      drawPlaceMark(ctx, visual.badge, markPalette);
    }
  }
  function showSearchGroup(visual, point) {
    startCapitalPick({kind:'search', status:'ready', members:visual.members.map(row => row.entity),
      numbers:new Map(visual.members.map(row => [row.entity.id,row.number])), points:visual.members.map(row => row.point), point});
  }
  function spreadSearchGroup({points,members}) {
    hideCapitalPickList();
    releaseLivingFocus();
    outline = null;
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    const area = [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
    fit(area, 0, true);
    const frame = getLivingAreaFrame(Math.max(1,area[2]-area[0]),Math.max(1,area[3]-area[1]),width,viewportHeight)
      || {x:width/2,y:viewportHeight/2,width,height:viewportHeight};
    expandedSearch = {ids:new Set(members.map(row=>row.id)),frame};
    schedule();
  }
  // A zoom-out exposes land beyond the captured labels. Paint that wider background once, then
  // reproject it along with the last complete frame until the camera leaves its coverage.
  function gestureBackground(view,ratio) {
    let background=gestureRaster.background;
    if (!background || view[0]<background.b[0] || view[1]<background.b[1] || view[2]>background.b[2] || view[3]>background.b[3]) {
      const backScale=scale/2, x=(view[0]+view[2])/2, y=(view[1]+view[3])/2;
      const b=[x-width/backScale/2,y-height/backScale/2,x+width/backScale/2,y+height/backScale/2];
      const surface=canvas.ownerDocument.createElement('canvas');
      surface.width=canvas.width;surface.height=canvas.height;
      const back=surface.getContext('2d');
      back.fillStyle=palette.sea;back.fillRect(0,0,surface.width,surface.height);
      back.setTransform(ratio*backScale,0,0,ratio*backScale,-b[0]*ratio*backScale,-b[1]*ratio*backScale);
      paintLandSeams(back,b,backScale,palette);
      back.fillStyle=palette.land;
      for (const land of map.land || []) {
        const box=land.b;
        if (box && (box[2]<b[0] || box[0]>b[2] || box[3]<b[1] || box[1]>b[3])) continue;
        const shape=path(land.d);if(shape)back.fill(shape);
      }
      // Include the rail and road network under fixed controls and newly uncovered edges.
      if (map.capitalRailVersion === 1) {
        const strokeLine = (row, ink, weight) => {
          const box = row.b;
          if (box && (box[2]<b[0] || box[0]>b[2] || box[3]<b[1] || box[1]>b[3])) return;
          const shape = path(row.d);
          if (shape) { back.strokeStyle=ink; back.lineWidth=weight/scale; back.stroke(shape); }
        };
        const level=capitalRailLevel(mode,scale);
        for (const rail of map.railways || []) if (capitalRailVisible(rail,level,scale,mode)) {
          strokeLine(rail,palette.rail,capitalRailWidth(mode,rail.railTier));
        }
        for (const road of roads) strokeLine(road,palette.road,1);
      }
      background=gestureRaster.background={surface,b};
    }
    const {surface,b}=background,[left,top]=screen(b);
    ctx.drawImage(surface,left,top,(b[2]-b[0])*scale,(b[3]-b[1])*scale);
  }
  // Both the map and the paper's underlay use the same physical map at the same zoom.
  function viewIncludesRegion(region) {
    if (map?.regionCodes?.length) return map.regionCodes.includes(region);
    // Earlier capital maps did not declare view membership; keep their offshore camera extent.
    return code === 'metro' && ['11','12','13','14'].includes(region);
  }
  function paintGeographicBase() {
    paintLandSeams(ctx, bounds(), scale, palette);
    const detailedCodes = new Set((map.land || []).map(land => String(land.code || '').slice(0, 2)));
    for (const land of overviewLand) if (!detailedCodes.has(land.code)) drawPath(land, palette.land, null, 0);
    for (const land of map.land || []) drawPath(land, palette.land, null, 0);
    if (map.capitalRailVersion===1 && scale<0.28) for (const land of overviewLand) {
      if (viewIncludesRegion(String(land.code))) drawPath(land,null,palette.boundary,0.8);
    }
    if (!(map.capitalRailVersion === 1 && scale < 0.28)) {
      for (const park of map.parks || []) drawPath(park, palette.park, null, 0);
      for (const river of (map.rivers || []).filter(r => mode !== 'map' || !r.w || r.w >= 4)) drawPath(river, null, palette.river, 1.6);
      for (const park of overlays?.terrain?.park || []) drawPath(park, palette.park, null, 0, overlayPaths);
      for (const river of overlays?.terrain?.river || []) drawPath(river, null, palette.river, 1.6, overlayPaths);
      for (const water of overlays?.terrain?.water || []) drawPath(water, palette.river, null, 0, overlayPaths);
    }
    const usePbf = map.pbfRailways;
    const level = capitalRailLevel(mode,scale);
    const rails = map.capitalRailVersion === 1 ? map.railways.filter(rail => capitalRailVisible(rail,level,scale,mode))
      : usePbf ? [] : mode === 'map' ? (map.railways || []).filter(r => /山手|中央|東海道|东海道|東北|东北|総武|总武|京浜|京滨/.test(r.n)) : map.railways || [];
    ctx.save();
    if (overlays?.terrain?.railways?.length) {
      ctx.globalAlpha = scale >= 18 ? 0.24 : 0.32;
      for (const rail of overlays.terrain.railways) drawPath(rail,null,palette.rail,0.85,overlayPaths);
      ctx.globalAlpha = 1;
    }
    if (map.capitalRailVersion === 1 && scale >= 18) ctx.globalAlpha = 0.38;
    for (const rail of rails) {
      const capital = map.capitalRailVersion === 1;
      const color = capital ? palette.rail : rail.c ? schematicLineColor(rail.c, theme) : palette.rail;
      if(rail.schematic)ctx.setLineDash([5/scale,3/scale]);
      drawPath(rail, null, color, capital ? capitalRailWidth(mode, rail.railTier) : 0.8);
      if(rail.schematic)ctx.setLineDash([]);
    }
    ctx.restore();
    if (map.capitalRailVersion === 1 && scale >= 5.2) {
      ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      if (geographyClip) paintCapitalStreets(roads.filter(insideGeographyClip),scale,palette,drawPath);
      else paintCapitalStreets(roads, scale, palette, drawPath);
      ctx.restore();
    } else for (const road of roads) drawPath(road, null, palette.road, mode === 'map' ? 0.85 : 1);
    // LJ-PBF-RENDER-01: verified lines replace old rail strokes; viewport paths are disposable.
    for (const boundary of overlays?.boundaries || []) if (map.capitalRailVersion !== 1 || scale >= 0.28 || boundary.adminLevel === 4) drawPath(boundary, null, boundary.adminLevel === 4 ? palette.boundary : palette.minorBoundary, boundary.adminLevel === 4 ? 0.9 : 0.6, overlayPaths);
    if (usePbf && overlays?.railwaysActive) for (const rail of overlays.railways) {
      const color = { rail: palette.rail, subway: palette.subway, light_rail: palette.lightRail, tram: palette.tram }[rail.kind] || palette.rail;
      const branch = rail.service && rail.service !== 'main';
      drawPath(rail, null, branch ? palette.branch : color, branch ? 0.55 : rail.kind === 'subway' ? 1.1 : 0.9, overlayPaths);
    }
  }
  function captureGestureRaster() {
    if (mode==='schem' || gestureRaster || !paintedView) return;
    const surface=canvas.ownerDocument.createElement('canvas');
    surface.width=canvas.width; surface.height=canvas.height;
    const capture=surface.getContext('2d');
    if (capture?.drawImage) {
      capture.drawImage(canvas,0,0);
      gestureRaster={surface,ink:groupInk && !groupInk.hidden ? groupInk : null,view:paintedView,width,height,viewportHeight,controls:getPickObstacles(width,height) || []};
    }
  }
  const wheelPreviewAvailable=()=>mode!=='schem' && map?.capitalRailVersion===1 && paintedView;
  function renderRailPaper() {
    const ratio=Math.min(globalThis.devicePixelRatio || 1,2);
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.clearRect(0,0,width,height);
    ctx.fillStyle=railPaperPalette(theme).sea;ctx.fillRect(0,0,width,height);
    ctx.setTransform(ratio*scale,0,0,ratio*scale,ratio*(width/2-center[0]*scale),ratio*(viewportHeight/2-center[1]*scale));
    paintRailPaperBase({ctx,theme,scale,bounds:bounds(),paintLandSeams,land:overviewLand.length ? overviewLand : map.land || [],drawPath});
    ctx.setTransform(ratio,0,0,ratio,0,0);
    railHits=railNetwork ? paintRailPaper({ctx,theme,scale,width,height:viewportHeight,screen,project,
      network:railNetwork,journey,personal:personalRailways,selected,endpoints:route,endpointAnchors:railEnds,obstacles:getPickObstacles(width,viewportHeight) || []}) : [];
    paintedView={center:[...center],scale,mode};
    publishCameraFrame();
    fontDirty=false;
  }
  function clearRailSurface() {
    railHits=[]; searchHits=[]; labelHits=[]; clearSearchMarkerTop();
    releaseGroupInk(); releasePickGeography(); setOpenGroupInk=null;
    if (breadcrumb) breadcrumb.hidden=true;
    hideCapitalPickList(); gestureRaster=null; paintedView=null; clearRefreshTimer();
    if (readingView!==null) { catalog.cancelViewport?.(viewportScope); readingView=null; }
    canvas.dataset.searchMarkerCount=canvas.dataset.searchVisualCount='0';
    canvas.dataset.livingAreaOutline='';
  }
  function render() {
    frame = null; if (dead) return;
    if (mode==='schem' && map) { renderRailPaper(); return; }
    // LJ-R27-PAN: keep the captured map until the final viewport is available.
    if (dragPreview || castPreview || splitResize?.moved || wheelActive && wheelPreviewAvailable()) {
      captureGestureRaster();
      if (gestureRaster) {
        const {surface,view}=gestureRaster, ratio=Math.min(globalThis.devicePixelRatio || 1,2), zoom=scale/view.scale;
        const drawnWidth=gestureRaster.width*zoom, drawnHeight=gestureRaster.height*zoom;
        const x=(width-drawnWidth)/2+(view.center[0]-center[0])*scale;
        const y=(viewportHeight-gestureRaster.viewportHeight*zoom)/2+(view.center[1]-center[1])*scale;
        ctx.setTransform(ratio,0,0,ratio,0,0);
        if (x>0 || y>0 || x+drawnWidth<width || y+drawnHeight<height) {
          gestureBackground(bounds(),ratio);
        }
        ctx.drawImage(surface,x,y,drawnWidth,drawnHeight);
        if(gestureRaster.ink){gestureRaster.ink.hidden=true;ctx.drawImage(gestureRaster.ink,x,y,drawnWidth,drawnHeight);}
        const obstacles=splitResize ? getPickObstacles(width,height) || [] : gestureRaster.controls;
        gestureRaster.blit={x,y,zoom,obstacles};
        if (obstacles.length) {
          ctx.save(); ctx.beginPath();
          for (const r of obstacles) ctx.rect(r.left,r.top,r.right-r.left,r.bottom-r.top);
          ctx.clip();
          gestureBackground(bounds(),ratio);
          ctx.restore();
        }
        publishCameraFrame();
        return;
      }
      if (dragPreview || splitResize) return;
    }
    if (restoreModeFrame && paintedView) return;
    gestureRaster=null;setOpenGroupInk=null;
    if(!map || map.capitalRailVersion!==1)releaseGroupInk();
    labelHits = []; labelCandidates = []; markerRects = []; searchHits = []; canvas.dataset.searchMarkerCount = canvas.dataset.searchVisualCount = '0'; renderedRegionIds.clear();
    if (!map || !searchResults.length) clearSearchMarkerTop();
    const ratio = Math.min(globalThis.devicePixelRatio || 1, 2);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.clearRect(0, 0, width, height); ctx.fillStyle = palette.sea; ctx.fillRect(0, 0, width, height);
    if (!map) return;
    ctx.setTransform(ratio * scale, 0, 0, ratio * scale, ratio * (width / 2 - center[0] * scale), ratio * (viewportHeight / 2 - center[1] * scale));
    paintGeographicBase();
    const livingRed = theme === 'night' ? '#ffca70' : '#b83f22';
    const visibleOutline = livingAreaDrawing ? null : outline?.livingArea ? outline : contextLivingOutline || outline;
    let paintedLivingArea='';
    if (visibleOutline) {
      ctx.save();
      if (visibleOutline.livingArea) ctx.lineJoin = 'round';
      const painted=drawPath(visibleOutline, null, livingRed, visibleOutline.livingArea ? 2.5 : 2,
        visibleOutline===contextLivingOutline ? contextOutlinePaths : visibleOutline.livingArea ? outlinePaths : paths);
      if (painted && visibleOutline.livingArea) paintedLivingArea=visibleOutline.id;
      ctx.restore();
    }
    canvas.dataset.livingAreaOutline=paintedLivingArea;
    if (livingAreaDrawing) {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.setLineDash([5/scale,5/scale]);
      for (const other of livingAreaDrawing.others || [])
        drawPath(other,null,theme==='night' ? '#9da6b2a5' : '#626e7c75',1.5,drawingPaths);
      ctx.setLineDash([]);
      if (livingAreaDrawing.outline)
        drawPath(livingAreaDrawing.outline,null,livingRed,2.5,drawingPaths);
      const anchor = project(livingAreaDrawing.anchor);
      if (anchor) {
        ctx.beginPath(); ctx.arc(anchor[0],anchor[1],5/scale,0,Math.PI*2);
        ctx.fillStyle = livingRed; ctx.fill();
        ctx.lineWidth=2/scale; ctx.strokeStyle=palette.land; ctx.stroke();
      }
      ctx.restore();
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (rangeStroke?.points.length>1) {
      const points=rangeStroke.points;
      ctx.save();
      ctx.strokeStyle=livingRed; ctx.lineWidth=2; ctx.lineJoin='round'; ctx.lineCap='round';
      ctx.beginPath();
      if (livingAreaDrawing.mode==='box') {
        const [x,y]=points[0], [u,v]=points.at(-1);
        const left=Math.min(x,u), top=Math.min(y,v), w=Math.abs(x-u), h=Math.abs(y-v);
        ctx.roundRect(left,top,w,h,Math.min(14,w*.2,h*.2));
      } else {
        ctx.moveTo(...points[0]);
        for (const point of points.slice(1)) ctx.lineTo(...point);
      }
      ctx.stroke(); ctx.restore();
    }
    ctx.font = '13px "LJ Sans", "Noto Sans CJK SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei UI", sans-serif'; ctx.textBaseline = 'alphabetic';
    if (map.capitalRailVersion !== 1 && (mode !== 'schem' || map.capitalRailVersion === 1)) {
      ctx.font = '12px "LJ Sans", "Noto Sans CJK SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei UI", sans-serif';
      const districtCells = new Set();
      for (const label of map.labels || []) {
        const [x, y] = screen([label.x, label.y]), text = label.n || '';
        if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > width - 25 || y < 14 || y > height) continue;
        if (map.capitalRailVersion === 1 && (mode === 'schem' || mode === 'map' && scale < 0.8)) {
          const key = Math.floor(label.x*scale/135)+','+Math.floor(label.y*scale/75);
          if (districtCells.has(key)) continue;
          districtCells.add(key);
        }
        const rect = { left: x - 2, right: x + measureWidth(text) + 2, top: y - 12, bottom: y + 3 };
        labelCandidates.push({ key: `admin:${label.n}:${label.x}:${label.y}`, rect, priority: 4, rank: 0, draw() { ctx.font = '12px "LJ Sans", "Noto Sans CJK SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei UI", sans-serif'; ctx.fillStyle = palette.boundary; ctx.fillText(text, x, y); } });
      }
      for (const park of mode !== 'schem' && pointVisibility.园 ? map.parks || [] : []) {
        if (!park.n || !Number.isFinite(park.x) || !Number.isFinite(park.y) || park.a * scale * scale < 500 || (mode === 'map' && park.a < 300)) continue;
        const [x, y] = screen([park.x, park.y]); if (x < 0 || x > width || y < 0 || y > height) continue;
        const textWidth = measureWidth(park.n), left = x - textWidth / 2;
        const rect = { left: left - 2, right: left + textWidth + 2, top: y - 10, bottom: y + 8 };
        labelCandidates.push({ key: `park:${park.n}:${park.x}:${park.y}`, rect, priority: 5, rank: 0, draw() { ctx.font = '12px "LJ Sans", "Noto Sans CJK SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei UI", sans-serif'; ctx.strokeStyle = palette.halo; ctx.lineWidth = 3; ctx.strokeText(park.n, left, y + 5); ctx.fillStyle = palette.parkText; ctx.fillText(park.n, left, y + 5); } });
      }
    }
    frameProfiles=map.capitalRailVersion===1 ? new WeakMap() : null;
    const controls=map.capitalRailVersion===1 ? (getPickObstacles(width,height) || []) : null;
    const displayed = displayPoints(controls);
    const endpointPosition = endpoint => xy(displayed.find(entry => sameMapPoint(entry.entity, endpoint))?.entity || endpoint);
    const a = endpointPosition(route[0]), b = endpointPosition(route[1]);
    if (journey?.paths.length) {
      // LJ-R62D-ROUTE-ACCESS: all map modes share the railway and its known access legs.
      ctx.save(); ctx.lineJoin = 'round';
      for (const {points,schematic,kind} of journey.paths) {
        ctx.lineCap = schematic && kind === 'access' ? 'butt' : 'round';
        if(schematic)ctx.setLineDash([6,4]);
        ctx.beginPath(); points.forEach((point, i) => { const p = projectCoordinates({ longitude: point[0], latitude: point[1] }, catalog.projection()); if (!p) return; const [x, y] = screen(p); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
        ctx.strokeStyle = theme === 'night' ? '#192a30' : '#fffdf6'; ctx.lineWidth = 10; ctx.globalAlpha = 0.96; ctx.stroke();
        ctx.strokeStyle = theme === 'night' ? '#b28cff' : '#7c3aed'; ctx.lineWidth = 6; ctx.globalAlpha = 0.94; ctx.stroke();
        if(schematic)ctx.setLineDash([]);
      }
      ctx.restore();
    } else if (a && b) {
      const [ax, ay] = screen(a), [bx, by] = screen(b); ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
      ctx.strokeStyle = palette.route; ctx.lineWidth = 2; ctx.setLineDash([6, 5]); ctx.stroke(); ctx.setLineDash([]);
      if (Math.hypot(bx-ax,by-ay) >= 76) { ctx.fillStyle = palette.route; ctx.fillText('端点连线', (ax+bx)/2+5, (ay+by)/2-5); }
    }
    let quotaFrame;
    if (map.capitalRailVersion === 1) {
      labelCandidates = []; markerRects = [];
      quotaFrame=paintCapitalScene(map, displayed, { center }, { anchors: viewportAnchors, contextAreas, entities:visible },controls);
      frameProfiles=null;
    } else {
      if (breadcrumb) breadcrumb.hidden = true;
      const policy = mapLevelPolicy(mode, scale);
      const activePoints = displayed.filter(entry => entry.active).map(entry => ({ ...entry, text: entry.roles.length ? `${entry.roles.join(' / ')} · ${displayName(entry.entity)}` : displayName(entry.entity) }));
      const namesVisible = mode === 'schem' || mode !== 'map' && policy.near;
      for (const { entity: e, active } of displayed) {
        if (active) continue;
        dot(e, false, roleOf(e) === 'region' || Boolean(pairOf(e)) || namesVisible);
      }
      for (const { entity: e, text, isSelected } of activePoints) dot(e, true, true, isSelected ? null : palette.endpoint, text, isSelected);
      paintLabels();
      if (searchResults.length) searchHits = layoutSearchResults();
      drawSearchResults();
    }
    if(!setOpenGroupInk){paintPickReference();paintPositionCursor();}
    paintedView = { center: [...center], scale };
    publishCameraFrame();
    if (pickLayer) positionCapitalPick(true);
    paintedView.mode=mode;
    if (map.capitalRailVersion!==1) paintedView.points=displayed;
    fontDirty = false;
    if (verifyWheelView && verifyWheelReference()) return;
    if (quotaFrame) completedQuota=quotaFrame;
    else if ((quotaReadyEpoch===viewEpoch && !usesQuota()) || mode==='schem') completedQuota=null;
  }
  function beginDragPreview() {
    if (mode==='schem' || dragPreview || !map || !paintedView) return;
    clearSearchMarkerTop();
    dragPreview = { rect: canvas.getBoundingClientRect() };
    clearRefreshTimer();
    ++viewEpoch; catalog.cancelViewport?.(viewportScope); readingView = null;
  }
  function paintPickReference(){
    if (!positionPicking || !pickReferenceEntity) return;
    const refStroke = theme === 'night' ? 'rgba(126,194,250,.72)' : 'rgba(27,92,158,.62)';
    const refFill = theme === 'night' ? 'rgba(126,194,250,.11)' : 'rgba(27,92,158,.08)';
    const boundsBox = pickReferenceEntity.livingAreaBounds?.length === 4 ? pickReferenceEntity.livingAreaBounds
      : pickReferenceEntity.adminReferenceBounds?.length === 4 ? pickReferenceEntity.adminReferenceBounds : null;
    ctx.save();
    ctx.setLineDash?.([7, 5]);
    if (boundsBox) {
      const [x1, y1] = screen([boundsBox[0], boundsBox[1]]), [x2, y2] = screen([boundsBox[2], boundsBox[3]]);
      const left = Math.min(x1, x2), top = Math.min(y1, y2), w = Math.max(36, Math.abs(x2 - x1)), h = Math.max(36, Math.abs(y2 - y1));
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(left, top, w, h, Math.min(22, w * 0.18, h * 0.18));
      else ctx.rect?.(left, top, w, h);
      ctx.fillStyle = refFill; ctx.fill();
      ctx.strokeStyle = refStroke; ctx.lineWidth = 1.8; ctx.stroke();
    } else {
      const pt = xy(pickReferenceEntity) || project(pickReferenceEntity.coordinates || pickReferenceEntity.displayAnchorCoordinates);
      if (pt) {
        const [rx, ry] = screen(pt);
        const radius = Math.max(44, Math.min(136, Math.round(22 * Math.sqrt(Math.max(1, scale)))));
        ctx.beginPath(); ctx.arc(rx, ry, radius, 0, Math.PI * 2);
        ctx.fillStyle = refFill; ctx.fill();
        ctx.strokeStyle = refStroke; ctx.lineWidth = 1.8; ctx.stroke();
        ctx.setLineDash?.([]);
        ctx.beginPath(); ctx.arc(rx, ry, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = refStroke; ctx.fill();
      }
    }
    ctx.setLineDash?.([]);
    ctx.restore();
  }
  function paintPositionCursor(){
    const p=positionPicking && pickedPosition && project(pickedPosition);
    if(!p)return;
    const [x,y]=screen(p);ctx.beginPath();ctx.arc(x,y,10,0,Math.PI*2);ctx.fillStyle=palette.selected;ctx.fill();ctx.strokeStyle=palette.halo;ctx.lineWidth=3;ctx.stroke();
    ctx.beginPath();ctx.moveTo(x-17,y);ctx.lineTo(x+17,y);ctx.moveTo(x,y-17);ctx.lineTo(x,y+17);ctx.strokeStyle=palette.selected;ctx.lineWidth=2;ctx.stroke();
  }
  function endDragPreview() {
    dragPreview = null;
  }
  function schedule() {
    if (dead || !layoutActive || frame != null) return;
    frame = frameRequest(render);
  }
  function clearRefreshTimer() {
    if (pendingRefresh !== null) clearTimeout(pendingRefresh);
    pendingRefresh = null;
  }
  // A record that is read or used again moves to the end; beyond the records the two views need, the 256 used most
  // recently stay.
  function keepFacilityGroup(id, record) {
    facilityGroups.delete(id); facilityGroups.set(id, record);
    for (const key of facilityGroups.keys()) {
      if (facilityGroups.size <= 256) break;
      if (key !== id && !facilityGroupsShown.has(key) && !facilityGroupsWanted.has(key)) facilityGroups.delete(key);
    }
  }
  // LJ-FACILITY-MEMBERS-20261122: `owner` is the row the viewport returned for the building; with it the catalog names
  // the members from the district directory instead of reading the building's complete row. A fresh read asks for
  // the complete row, whose order of members the list keeps.
  function facilityGroup(id, fresh = false, owner = null) {
    if (!fresh && facilityGroups.has(id)) { const record = facilityGroups.get(id); keepFacilityGroup(id, record); return Promise.resolve(record); }
    const pending = facilityGroupReads.get(id), complete = fresh || !owner;
    if (pending && (pending.complete || !fresh)) return pending.reading;
    const readingRegion = regionEpoch, readRevision = facilityMarkRevision;
    const reading = (async () => {
      let group;
      if (catalog.requestFacilityGroup) group = await catalog.requestFacilityGroup(id, { favoriteIds: [...favoritePlaceIds], bodyIds:[...bodyPlaceIds], ...(complete ? {} : { owner, overview:scale < 5.2 }) });
      else {
        const parent = await catalog.resolveRequestPlace(id);
        const ids = parent?.kind === 'facility' || (stationMemberGroup(owner) && parent?.kind === 'station') ? [...new Set((parent.related || []).filter(edge => edge.kind === 'contains' && edge.membershipKind === 'facility_member').map(edge => edge.id))] : [];
        const members = ids.length ? await catalog.requestPeerRows(ids, parent) : [];
        group = { parent, members, memberIds: members.map(row => row.id) };
      }
      const parentKind = group?.parent?.kind;
      const record = (parentKind === 'facility' || (stationMemberGroup(owner) && parentKind === 'station')) && group.members.length
        ? { parent: group.parent, members: group.members, memberIds: new Set(group.memberIds || group.members.map(row => row.id)) } : null;
      if (readingRegion === regionEpoch && readRevision === facilityMarkRevision) keepFacilityGroup(id, record);
      return record;
    })().finally(() => { if (facilityGroupReads.get(id)?.reading === reading) facilityGroupReads.delete(id); });
    facilityGroupReads.set(id, { reading, complete });
    return reading;
  }
  async function prepareFacilityGroups(result, epoch, sourceMode) {
    if (map?.capitalRailVersion !== 1 || epoch !== viewEpoch) return null;
    const drawBuildings = sourceMode !== 'schem';
    // Read visible buildings that may hide ordinary members or carry a marked member. A marked building
    // outside the anchor list also needs a group read for the member count beside its own name.
    const anchorIds = new Set((result.anchors || []).map(row => row.id));
    // LJ-STATION-GROUP-READ-20261124: a non-anchor station stays independent when the surrounding buildings close.
    const bandShowsOrdinary = capitalZoomBand(scale) >= 5;
    const loose = scale >= 155 && sourceMode === 'ultra' && (result.entities || []).some(row => !anchorIds.has(row.id) &&
      !favoriteOf(row) && !bodyOf(row) && (bandShowsOrdinary || !['ordinary', 'station'].includes(roleOf(row))));
    const owners = new Map();
    for (const row of [...(result.entities || []), ...(result.anchors || [])]) {
      if (owners.has(row.id)) continue;
      const readBuilding = drawBuildings && row.kind === 'facility' && (loose || holdsMarkedMember(row) || memberRepresentedOf(row));
      if ((stationMemberGroup(row) || readBuilding) && capitalLevelShown(row, undefined, false)) owners.set(row.id, row);
    }
    const wanted = facilityGroupsWanted = new Set(owners.keys());
    const markedContainers = new Set([...(result.favoriteContainerIds || []),...(result.contentContainerIds || [])]);
    const expandedBranches = new Set();
    async function readOwner(row, id = row.id) {
      const group = await facilityGroup(id, false, row).catch(() => null);
      if (!group || epoch !== viewEpoch || !markedContainers.size || expandedBranches.has(id)) return;
      expandedBranches.add(id);
      // A nested building can be absent from this band while a member inside still needs a representative.
      const children = group.members.filter(child => child.kind === 'facility' && markedContainers.has(child.id));
      for (const child of children) wanted.add(child.id);
      await Promise.all(children.map(child => readOwner(child)));
    }
    const reads = [];
    for (const row of owners.values()) {
      reads.push(readOwner(row));
      for (const section of row.favoriteStationSections || []) {
        if (!section.hasFavoriteMembers && !section.hasContentMembers) continue;
        wanted.add(section.place.id);
        reads.push(readOwner(row, section.place.id));
      }
    }
    await Promise.all(reads);
    return wanted;
  }

  // Check unresolved ordinary cells against the same collisions used by the final canvas. Only surplus candidates in those cells cross the worker boundary.
  async function completeStreetSample(sample,epoch,sampledFont) {
    const cursors=new Map(sample.cells);
    frameProfiles=new WeakMap();
    const controls=getPickObstacles(width,height) || [];
    const layout=paintCapitalScene(map,displayPoints(controls),{center},{anchors:viewportAnchors,contextAreas,entities:visible,streetCheck:true},controls);
    frameProfiles=null;
    let extras=[];
    const metrics=new Map();
    while (cursors.size && epoch===viewEpoch && !dead) {
      const check=layout(cursors,extras);
      if (!check.requests.length) break;
      check.frame.metrics=[...metrics];
      const more=await catalog.streetAlternates(sample.id,check.requests,check.frame);
      if (epoch!==viewEpoch || dead || sampledFont!==fontVersion) return;
      for (const [key] of check.requests) {
        if (key in more.next) cursors.set(key,more.next[key]);
        else cursors.delete(key);
      }
      for (const row of more.rows) {visible.push(row);sourceLayers[row.id]=4;}
      Object.assign(tenantBuildings,more.owners);
      extras=more.rows;
      if (more.hints?.length) {
        ctx.font='400 11px "LJ Sans", "Noto Sans CJK SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei UI", sans-serif';
        for (const text of more.hints) metrics.set(text,Math.ceil(measureWidth(text)));
      }
    }
  }
  function capitalRequest() {
    const rect=bounds(),margin=labelMargin()/scale;
    if(margin) {
      const cell=2*capitalQuotaPitch(scale);
      for(let axis=0;axis<2;axis++) {
        rect[axis]=Math.floor((rect[axis]-margin)/cell)*cell;
        rect[axis+2]=Math.ceil((rect[axis+2]+margin)/cell)*cell;
      }
    }
    const pitch=mode==='ultra' && scale>=13 && scale<72 ? capitalOrdinaryWorldPitch(scale) : 0;
    const streetClip=pitch ? bounds().map((n,i)=>Math.floor((n+(i<2?-3:3)/scale)/pitch)) : null;
    const flags=[map,regionEpoch,code,focusRegionCode,detail,scale,width,height,viewportHeight,visibilityKey,facilityMarkRevision,
      hiddenIds,hiddenData,selected?.id,route[0]?.id,route[1]?.id,outline?.id,livingFocusId,
      theme,readingFilter,searchResults,positionPicking];
    return {rect,flags,mode,streetClip,center:[...center]};
  }
  function preparedView(request) {
    if (!request) return null;
    const exact=(a,b)=>a.length===b.length && a.every((v,i)=>v===b[i]);
    for (let i=preparedViews.length-1;i>=0;i--) {
      const entry=preparedViews[i],old=entry.request;
      if (!exact(old.flags,request.flags) || !exact(old.rect,request.rect)) continue;
      const downgrade=old.mode==='ultra' && request.mode==='detail' && scale>=.45 && scale<5.2 ||
        ['ultra','detail'].includes(old.mode) && request.mode==='map' && scale>=.45 && scale<=1/.62;
      if (old.mode!==request.mode && (!downgrade || !entry.result.capitalCanonical ||
        entry.result.roads?.length && !entry.result.capitalLocalRoads)) continue;
      if (request.streetClip && (!old.streetClip || !exact(old.streetClip,request.streetClip))) continue;
      // The ordinary shortlist depends on screen collisions. A reversed drag can return to the
      // same physical pixel with a tiny arithmetic residue. The canvas still carries its visible pairs.
      if(entry.sampled && (old.center.some((value,axis)=>Math.abs(value-request.center[axis])*scale>1e-6) ||
        entry.obstacles!==streetObstacles())) continue;
      if(i<preparedViews.length-1) preparedViews.push(...preparedViews.splice(i,1));
      if(old.mode===request.mode)return entry;
      const result=entry.result,toMap=request.mode==='map',maxAdmin=toMap ? 4 : scale>=.6 ? 7 : 4;
      // In these bands the railway pack supplies the same stations, curated places and marked owners.
      // Its lower modes still have their own administrative and road layers.
      const overlay=result.overlays;
      const filtered=overlay && {...overlay,cacheKey:overlay.cacheKey+':'+request.mode,
        railways:(overlay.railways || []).filter(r=>(!toMap || r.kind==='rail') && (!r.service || r.service==='main')),
        boundaries:(overlay.boundaries || []).filter(row=>Number(row.adminLevel)<=maxAdmin)};
      return {...entry,result:{...result,overlays:filtered,roads:toMap ? (result.roads || []).filter(r=>['mw','tr','pr'].includes(r.k)||r.id?.startsWith('local:')) : result.roads}};
    }
    return null;
  }
  const streetObstacles=()=>JSON.stringify((getPickObstacles(width,height) || []).map(r=>[r.left,r.top,r.right,r.bottom]));
  // LJ-VIEWPORT-LATENCY: schedule a single read for the newest view; explicit gesture ends can commit immediately.
  async function refresh() {
    clearRefreshTimer();
    if (wheelActive && wheelFrame!==null && wheelPreviewAvailable()) {
      pendingRefresh=setTimeout(refresh,wheelSettleMs);
      return;
    }
    if (!wheelPreviewAvailable()) wheelActive=false;
    if (!layoutActive) { refreshOnReturn = true; return; }
    if (!map || dead || splitResize?.held && splitResize.moved) return;
    if (touches.size) { refreshDeferred = true; return; }
    refreshOnReturn = false;
    const epoch = ++viewEpoch, region = code;
    if (mode==='schem') {
      try {
        railNetworkRead ||= import('./national-rail-skeleton.js').then(module=>module.getNationalRailSkeleton())
          .catch(error=>{railNetworkRead=null;throw error;});
        railNetwork=await railNetworkRead;
        if (dead || !layoutActive || mode!=='schem' || epoch!==viewEpoch) return;
        endDragPreview(); wheelActive=false; resizeAwaitingView=false; schedule();
      } catch (error) { if (!dead && epoch===viewEpoch) onError(error); }
      return;
    }
    const request=map.capitalRailVersion===1 ? capitalRequest() : null;
    const rect=request?.rect || bounds();
    readingView = epoch;
    try {
      const capital = map.capitalRailVersion === 1, limit = capital ? capitalZoomBand(scale) >= 5 ? 4000 : 1200 : detail === 'detailed' ? 1000 : detail === 'fine' ? 700 : 350;
      const sourceMode = mode;
      const streetClip=request?.streetClip,cached=preparedView(request);
      const priorityIds = capital && !cached ? [...new Set([...favoritePlaceIds, ...bodyPlaceIds])] : [];
      const favoriteIds = capital && !cached ? [...favoritePlaceIds] : [];
      const result = cached?.result || await catalog.viewport(region, rect, { detail, mode:sourceMode, ...(streetClip ? {streetClip} : {}), focusRegionCode, scale, pointVisibility, requestScope: viewportScope, limit, ...(capital && priorityIds.length ? { priorityIds } : {}), ...(capital && favoriteIds.length ? { favoriteIds } : {}), ...(capital ? {bodyIds:[...bodyPlaceIds],proseIds:[...prosePlaceIds]} : {}) });
      if (dead || epoch !== viewEpoch || region !== code) return;
      const nextAreas=result.contextAreas || [], nextAnchors=result.anchors || [];
      // The breadcrumb is a street-label obstacle. Resolve its boundaries and selected parent before
      // laying out the candidate streets, so the committed hit regions use the actual width.
      const breadcrumbReady=capital && capitalZoomBand(scale)>=6 ? breadcrumbAreas(center,nextAreas,nextAnchors).ready : null;
      if(cached){
        facilityGroupsWanted=cached.groups;
        for(const [id,record] of cached.records) if(!facilityGroups.has(id))keepFacilityGroup(id,record);
      }
      const groupsWanted = cached?.request.mode===sourceMode ? cached.groups : await prepareFacilityGroups(result, epoch, capital && mode === 'ultra' && scale < 5.2 ? 'detail' : sourceMode);
      if (breadcrumbReady) await breadcrumbReady;
      if (dead || epoch !== viewEpoch || region !== code) return;
      if (touches.size) { refreshDeferred = true; return; }
      facilityGroupsShown = groupsWanted || new Set(); visible = result.entities; viewportAnchors = nextAnchors; priorityRoles = result.editedPriorities || {}; contextAreas = nextAreas; roads = result.roads || [];
      countedAnchors = result.mapMemberCounts || {};
      sourceLayers = result.sourceLayers || {};
      tenantBuildings = result.tenantBuildings || {}; buildingKinds = result.buildingKinds || {};
      if (!overlays?.cacheKey || overlays.cacheKey !== result.overlays?.cacheKey) overlayPaths.clear();
      overlays = result.overlays || null;
      if (!cached && result.streetSample && catalog.streetAlternates) {
        const originalCount = visible.length;
        for (;;) {
          const sampledFont = fontVersion;
          await completeStreetSample(result.streetSample,epoch,sampledFont);
          if (epoch!==viewEpoch || dead) return;
          if (sampledFont===fontVersion) break;
          for (const row of visible.splice(originalCount)) {
            delete sourceLayers[row.id];
            delete tenantBuildings[row.id];
          }
        }
      }
      if(request && !cached && [...groupsWanted].every(id=>facilityGroups.has(id))) {
        const records=new Map([...groupsWanted].map(id=>[id,facilityGroups.get(id)]));
        preparedViews.push({request,groups:groupsWanted,records,sampled:Boolean(result.streetSample),obstacles:result.streetSample ? streetObstacles() : null,
          result:{...result,entities:visible,sourceLayers,tenantBuildings,streetSample:undefined}});
        if(preparedViews.length>10)preparedViews.shift();
      }
      verifyWheelView=Boolean(wheelReference && (scale>=155 || wheelReference.rolledBack));
      if (!verifyWheelView) wheelReference=null;
      else if (!wheelReference.rolledBack && verifyWheelReference(true)) return;
      if (wheelFrame===null) wheelActive=false;
      restoreModeFrame=null;
      resizeAwaitingView=false;
      quotaReadyEpoch=epoch;
      endDragPreview(); schedule();
    } catch (error) {
      if (!dead && epoch === viewEpoch) {
        if (restoreModeFrame) {
          restoreModeFrame();
          restoreModeFrame=null;
          onViewChange(getView());
        }
        refreshOnReturn = true;
        resizeAwaitingView=false;
        endDragPreview();
        if (wheelFrame===null) wheelActive=false;
        schedule();
        onError(error);
      }
    }
    finally { if (readingView === epoch) readingView = null; }
  }
  function getView() { return { regionCode: code, center: [...center], scale, detail, mode, ...(retainRailCamera ? {retainRailCamera:true} : {}), ...(castExtent ? {castExtent:[...castExtent]} : {}), canReturnView:viewHistory.length > 0, viewHistory:viewHistory.map(v=>({...v,center:[...v.center]})),  selectedId: selected?.id || null, outlineId: outline?.id || null, ...(outline?.livingArea ? {outlineKind: 'livingArea', ...(livingFocusId !== outline.id ? {outlineFocusId:livingFocusId} : {})} : {}) }; }
  function changed(draw = true, delay = 100, eventTime = performance.now(), userNavigated = false, measuredFrame = null) {
    reportPinHover();
    verifyWheelView=false;
    if (userNavigated) retainRailCamera=false;
    constrainCamera(measuredFrame);
    if (!layoutActive) { refreshOnReturn = true; return; }
    hideCapitalPickList();
    ++viewEpoch; if (map && hasSize) onViewChange(getView(), userNavigated); if (draw) schedule();
    clearRefreshTimer();
    if (readingView !== null) { catalog.cancelViewport?.(viewportScope); readingView = null; }
    if (touches.size) { refreshDeferred = true; return; }
    if (delay === null || !map) return;
    if (delay === 0) return refresh();
    const elapsed = eventTime > 0 ? Math.max(0, performance.now() - eventTime) : 0;
    pendingRefresh = setTimeout(refresh, Math.max(0, delay - elapsed));
  }
  // LJ-R27-SPLIT: resize the live surface while keeping the last paint until the final viewport is ready.
  function setSplitResizing(active, commitView = true) {
    if (active) {
      if (!splitResize?.held) {
        splitResize = { held:true, moved:false };
      }
      return;
    }
    if (!splitResize?.held) return;
    if (commitView) resize();
    splitResize.held = false;
    if (splitResize.moved && commitView && layoutActive && !dead) {
      const pending = splitResize;
      Promise.resolve(changed(false, 0)).then(() => {
        if (splitResize !== pending) return;
        splitResize = null;
        schedule();
      });
    } else {
      splitResize = null;
      if (!dragPreview && !wheelActive) gestureRaster = null;
    }
  }
  function resize() {
    if (!layoutActive) return;
    const liveBox = container.getBoundingClientRect();
    const box = liveBox.width && liveBox.height ? liveBox : preparationSize?.();
    if (!(box?.width > 0 && box.height > 0)) return;
    const ratio = Math.min(globalThis.devicePixelRatio || 1, 2);
    const upper = interactionViewport && interactionViewport.parentElement === container.parentElement ? interactionViewport.getBoundingClientRect() : null;
    const nextViewportHeight = box.viewportHeight ?? (upper?.width > 0 && upper.height > 0 ? upper.height : box.height);
    if (hasSize && width === box.width && height === box.height && viewportHeight === nextViewportHeight && canvas.width === Math.round(width * ratio) && canvas.height === Math.round(height * ratio)) return;
    cancelCastFlight();
    if (splitResize?.held) {
      if (!splitResize.moved) {
        captureGestureRaster();
        cancelWheel();
        splitResize.moved = true;
        clearRefreshTimer();
        ++viewEpoch;
        if (readingView !== null) { catalog.cancelViewport?.(viewportScope); readingView = null; }
      }
    } else {
      cancelWheel();
      endDragPreview(); paintedView = null;
    }
    if (width !== box.width || viewportHeight !== nextViewportHeight) expandedSearch = null;
    width = box.width; height = box.height; viewportHeight = nextViewportHeight; hasSize = true;
    const pixelWidth = Math.round(width * ratio), pixelHeight = Math.round(height * ratio);
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    if (!splitResize?.held && map) resizeAwaitingView=true;
    if (splitResize?.held) schedule();
    else if (pendingFit) { const area = pendingFit; pendingFit = null; fit(area, 100, pendingFitAvoidControls); } else changed();
  }
  // LJ-MAP-TOKYO-HOME-20261031: Tokyo is the subject; nearby Kawasaki and the edges of Yokohama and Chiba remain in the frame.
  function fit(area, delay = 100, avoidControls = false, previousAreaView = null, publish = true) {
    if (!map) return;
    retainRailCamera=false;
    castExtent = null;
    cancelWheel();
    if (!area) expandedSearch = null;
    endDragPreview();
    if (!area && mode==='schem') {
      if (!hasSize) { pendingFit=railCountryBounds; pendingFitAvoidControls=true; return; }
      const f=railCountryFrame(), targetScale=railCountryScale(f);
      const [w,n,e,s]=railCountryBounds;
      center=capitalAlignedCenter([(w+e)/2,(n+s)/2],targetScale,f);scale=targetScale;
      if (publish) changed(true,delay);
      return;
    }
    if (!area && code === 'metro' && map.capitalRailVersion === 1 && hasSize) {
      const core = [569.5, 427.5], currentCore = capitalAlignedCenter(core,0.45,capitalViewportFrame());
      const atCore = Math.abs(scale - 0.45) < 1e-5 && Math.hypot(center[0]-currentCore[0],center[1]-currentCore[1]) < 1;
      const full = atCore && delay !== null;
      const frame = capitalViewportFrame(), targetScale = full ? capitalFitScale(frame.width,frame.height) : 0.45;
      const target = {center:capitalAlignedCenter(full ? capitalFullCenter() : core,targetScale,frame), scale:targetScale, mode};
      if (delay === null) { center = target.center; scale = target.scale; if (publish) changed(true, null); }
      else travelToView(target);
      return;
    }
    area ||= code === 'metro' ? [14, -222, 1125, 1077] : map.defaultBounds || map.bounds || [0, 0, 1000, 1000];
    if (!hasSize) { pendingFit = area; pendingFitAvoidControls = avoidControls; return; }
    const [x1, y1, x2, y2] = area;
    const spanX = Math.max(1, x2 - x1), spanY = Math.max(1, y2 - y1);
    const frame = previousAreaView ? navigationFrame() : avoidControls || (outline?.livingArea && area === outline.b) ? getLivingAreaFrame(spanX, spanY, width, viewportHeight) : null;
    scale = Math.max(0.0001, Math.min(maxScale(), Math.min((frame?.width ?? width) / spanX, (frame?.height ?? viewportHeight) / spanY) * 0.92));
    center = [(x1 + x2) / 2, (y1 + y2) / 2];
    if (frame) { center[0] += (width / 2 - frame.x) / scale; center[1] += (viewportHeight / 2 - frame.y) / scale; }
    if (previousAreaView) rememberAreaMove(previousAreaView);
    if (publish) changed(true, delay);
  }
  function capitalViewportFrame() {
    return getLivingAreaFrame(5700,4770,width,viewportHeight) || {x:width/2,y:viewportHeight/2,width,height:viewportHeight};
  }
  // LJ-R29-NAVIGATION: clicks use the permanent map pane independently of label and search obstacles.
  function navigationFrame() {
    return getFocusFrame?.(width,viewportHeight) || {x:width/2,y:viewportHeight/2,width,height:viewportHeight};
  }
  function capitalAlignedCenter(point,value,frame) {
    return [point[0]+(width/2-frame.x)/value,point[1]+(viewportHeight/2-frame.y)/value];
  }
  function capitalFullCenter() {
    const [west,north,east,south] = CAPITAL_FULL_BOUNDS;
    return [(west+east)/2, (north+south)/2];
  }
  function onCapitalIsland(x, y) {
    return cameraIslands.some(land => {
      const [w,n,e,s] = land.b;
      if (x < w || x > e || y < n || y > s) return false;
      let rings = cameraRings.get(land);
      if (!rings) { rings = pathSegments(land.d); cameraRings.set(land, rings); }
      return pointInSegments(x, y, rings);
    });
  }
  function visibleWheelReference(point,f) {
    const a=world([f.x-f.width/2,f.y-f.height/2]), b=world([f.x+f.width/2,f.y+f.height/2]);
    let best=null, distance=Infinity;
    const consider=(x,y)=>{
      const d=(x-point[0])**2+(y-point[1])**2;
      if (d<distance) { best=[x,y]; distance=d; }
    };
    for (const marker of [...capitalMarkers,...capitalClusters,...searchHits]) {
      const [x,y]=world([marker.x,marker.y]);
      if (x>=a[0] && x<=b[0] && y>=a[1] && y<=b[1]) {
        consider(x,y);
      }
    }
    if (best && distance<=Math.min(48/scale,12)**2) return best;
    const lines=mode==='schem' ? map.railways : [...roads,...map.railways];
    for (const row of lines) {
      if (row.railTier && !capitalRailVisible(row,capitalRailLevel(mode,scale),scale,mode)) continue;
      const box=row.b;
      if (box && (box[0]>b[0] || box[2]<a[0] || box[1]>b[1] || box[3]<a[1])) continue;
      if (box && Math.max(box[0]-point[0],0,point[0]-box[2])**2+Math.max(box[1]-point[1],0,point[1]-box[3])**2>=distance) continue;
      let parts=cameraRings.get(row);
      if (!parts) { parts=pathSegments(row.d); cameraRings.set(row,parts); }
      for (const part of parts) for (let i=1;i<part.length;i++) {
        const segment=clipSegment(part[i-1],part[i],...a,...b);
        if (!segment) continue;
        const [[x,y],[xx,yy]]=segment, dx=xx-x, dy=yy-y;
        const t=Math.max(0,Math.min(1,((point[0]-x)*dx+(point[1]-y)*dy)/(dx*dx+dy*dy || 1)));
        consider(x+t*dx,y+t*dy);
      }
    }
    return best;
  }
  function wheelLabelPoint(entity, f) {
    const point=xy(entity);
    if (!point) return null;
    const [x,y]=screen(point);
    const left=f.x-f.width/2, top=f.y-f.height/2, right=left+f.width, bottom=top+f.height;
    return x<left+8 || x>right-8 || y<top+6 || y>bottom-6 ? null : point;
  }
  function readableWheelAnchor(f, hits) {
    const left=f.x-f.width/2, top=f.y-f.height/2, right=left+f.width, bottom=top+f.height;
    let nearestLabel=null, labelDistance=Infinity;
    for (const hit of hits) {
      const point=wheelLabelPoint(hit.entity,f);
      if (!point) continue;
      const [x,y]=screen(point);
      const distance=(x-f.x)**2+(y-f.y)**2;
      if (distance<labelDistance) { nearestLabel=point; labelDistance=distance; }
    }
    if (nearestLabel) return nearestLabel;
    const a=world([left,top]), b=world([right,bottom]), junctions=new Map();
    const mid=world([f.x,f.y]), rx=f.width*.32/scale, ry=f.height*.32/scale;
    const lines=mode==='schem' ? map.railways : [...map.railways,...roads];
    for (const row of lines) {
      const box=row.b;
      if (box && (box[0]>b[0] || box[2]<a[0] || box[1]>b[1] || box[3]<a[1])) continue;
      const rail=Boolean(row.railTier && row.n);
      if (rail && !capitalRailVisible(row,capitalRailLevel(mode,scale),scale,mode)) continue;
      let parts=cameraRings.get(row);
      if (!parts) { parts=pathSegments(row.d); cameraRings.set(row,parts); }
      for (const line of parts) {
        let visibleLength=0;
        for (let i=1;i<line.length;i++) {
          const seg=clipSegment(line[i-1],line[i],...a,...b);
          if (!seg) continue;
          const [[x,y],[xx,yy]]=seg;
          const length=Math.hypot(xx-x,yy-y)*scale;
          if (rail) {
            visibleLength+=length;
            if (visibleLength>=40) return [(x+xx)/2,(y+yy)/2];
          } else if (length>=3) {
            for (const [p,q] of [[line[i-1],line[i]],[line[i],line[i-1]]]) {
              if (Math.abs(p[0]-mid[0])>rx || Math.abs(p[1]-mid[1])>ry) continue;
              const key=p[0]+','+p[1];
              if (!junctions.has(key)) junctions.set(key,new Set());
              const branches=junctions.get(key);
              const angle=Math.atan2(q[1]-p[1],q[0]-p[0]);
              if ([...branches].some(other=>Math.cos(other-angle)>.77)) continue;
              branches.add(angle);
              if (branches.size>=3) return p;
            }
          }
        }
      }
    }
    return false;
  }
  function verifyWheelReference(beforePaint=false) {
    const gesture=wheelReference;
    if (!gesture) return;
    const f=capitalViewportFrame(), point=world([f.x,f.y]);
    // LJ-R28-WHEEL-RETURN: only reject a target early when even its unfiltered candidates cannot supply a readable label.
    if (beforePaint && (selected || route.some(Boolean) || searchResults.length ||
        visible.some(row=>wheelLabelPoint(displayEntity(row),f)) || viewportAnchors.some(row=>wheelLabelPoint(row,f)))) return;
    verifyWheelView=false;
    wheelReference=null;
    if (cameraPlace && Math.abs(cameraPlace[0]-point[0])*scale<f.width/2 && Math.abs(cameraPlace[1]-point[1])*scale<f.height/2) return;
    const anchor=readableWheelAnchor(f,beforePaint ? [] : labelHits);
    if (anchor) {
      if (gesture.rolledBack) {
        wheelCeiling=gesture.pointer;
        if (Math.hypot(anchor[0]-point[0],anchor[1]-point[1])*scale>4) {
          center=capitalAlignedCenter(anchor,scale,f);
          changed(true,0,performance.now(),true);
        }
      }
      return;
    }
    if (gesture.target) {
      center=capitalAlignedCenter(gesture.target,scale,f);
      gesture.target=null;
    } else if (gesture.history.length) {
      const earlier=gesture.history.pop();
      center=earlier.center; scale=earlier.scale;
      gesture.rolledBack=true;
    } else { wheelCeiling=gesture.pointer; return; }
    wheelReference=gesture;
    changed(!beforePaint,0,performance.now(),true);
    return true;
  }
  // LJ-R26-CAMERA: the working frame sets the zoom floor; panning clamps the actual camera center.
  function constrainCamera(measuredFrame = null) {
    if (mode==='schem' || retainRailCamera || map?.capitalRailVersion !== 1 || !hasSize) return;
    const frame = measuredFrame || capitalViewportFrame(), [w,n,e,s] = castExtent || CAPITAL_FULL_BOUNDS;
    scale = Math.max(cameraMinimum(frame), Math.min(CAPITAL_MAX_SCALE, scale));
    const [x,y] = center;
    if (x >= w && x <= e && y >= n && y <= s) return;
    // Registered islands and explicitly located island piers keep their own coordinates.
    const islandTarget = cameraPlace && (cameraPlace[0] < w || cameraPlace[0] > e || cameraPlace[1] < n || cameraPlace[1] > s);
    if ((islandTarget && Math.abs(x - cameraPlace[0]) * scale < frame.width * .4 &&
        Math.abs(y - cameraPlace[1]) * scale < frame.height * .4) || onCapitalIsland(x, y)) return;
    const boundedX = Number.isFinite(x) ? Math.max(w, Math.min(e, x)) : (w + e) / 2;
    const boundedY = Number.isFinite(y) ? Math.max(n, Math.min(s, y)) : (n + s) / 2;
    center = [boundedX, boundedY];
  }
  function cameraMinimum(frame) {
    return Math.min(minCapitalScale(frame.width,frame.height),castExtent?.[4] ?? Infinity);
  }
  function railCountryFrame() {
    const [w,n,e,s]=railCountryBounds;
    return getLivingAreaFrame(e-w,s-n,width,viewportHeight) || navigationFrame();
  }
  function railCountryScale(f) {
    const [w,n,e,s]=railCountryBounds;
    return Math.min(f.width/(e-w),f.height/(s-n))*.92;
  }
  function zoomRail(delta,anchor,eventTime,continuous) {
    const f=railCountryFrame(),minimum=railCountryScale(f), oldScale=scale;
    anchor||=[f.x,f.y];
    const at=world(anchor);
    let next=scale*Math.exp(delta*.25);
    if (!continuous && !pinch && Math.abs(delta)===1) {
      // Below the former metropolitan floor keep useful intermediate country zoom stops.
      next=scale<.08 || delta<0 && scale<=.08 ? scale*(delta>0?1.8:1/1.8) : capitalStepScale(scale,delta,minimum);
    }
    scale=Math.max(minimum,Math.min(maxScale(),next));
    if (scale===oldScale) return;
    if (delta<0 && scale===minimum) {
      const [w,n,e,s]=railCountryBounds;
      center=capitalAlignedCenter([(w+e)/2,(n+s)/2],scale,f);
    } else {
      const after=world(anchor);center=[center[0]+at[0]-after[0],center[1]+at[1]-after[1]];
    }
    changed(true,100,eventTime,true);
  }
  function zoom(delta, anchor, eventTime = performance.now(), continuous = false, measuredFrame = null) {
    cancelCastFlight();
    if (mode==='schem') return zoomRail(delta,anchor,eventTime,continuous);
    if (retainRailCamera) { retainRailCamera=false;constrainCamera(measuredFrame);schedule(); }
    const capital = map?.capitalRailVersion === 1;
    const viewportFrame = capital ? measuredFrame || capitalViewportFrame() : null;
    const minimum = capital ? cameraMinimum(viewportFrame) : 0.0001;
    if (capital && (delta<0 && scale<=minimum || delta>0 && scale>=maxScale())) {
      if (!continuous && wheelFrame!==null) cancelWheel(false);
      if (pendingRefresh===null && readingView===null) wheelActive=false;
      if (delta<0 && expandedSearch) {expandedSearch=null;schedule();}
      return;
    }
    cancelWheel(!continuous);
    if (delta < 0) expandedSearch = null;
    if (!pinch) endDragPreview();
    if (!anchor && capital && scale >= 155 && (mode === 'detail' || mode === 'ultra') && selected?.kind === 'facility') {
      const place = screenPoint(selected);
      if (place && Math.abs(place[0]-viewportFrame.x) < viewportFrame.width/2 && Math.abs(place[1]-viewportFrame.y) < viewportFrame.height/2) anchor = place;
    }
    anchor ||= viewportFrame ? [viewportFrame.x,viewportFrame.y] : [width/2,viewportHeight/2];
    const before = world(anchor);
    const previousScale = scale;
    scale = capital && !continuous && Math.abs(delta) === 1 && !pinch ? capitalStepScale(scale,delta,minimum)
      : Math.max(minimum, Math.min(maxScale(), scale * Math.exp(delta * 0.25)));
    if (capital && continuous) scale = Math.max(minimum, normalizeCapitalZoom(scale));
    const after = world(anchor);
    if (capital && delta < 0 && previousScale > minimum + 1e-6 && scale <= minimum + 1e-6) center = capitalAlignedCenter(capitalFullCenter(),scale,viewportFrame);
    else { center[0] += before[0] - after[0]; center[1] += before[1] - after[1]; }
    const preview=continuous && wheelActive && wheelPreviewAvailable();
    if (capital && !continuous && !touches.size && preparedView(capitalRequest())) {
      return changed(false,0,eventTime,true,viewportFrame);
    }
    if (capital && !continuous && !touches.size && !pinch && wheelPreviewAvailable()) {
      wheelActive=true;
      return changed(true,0,eventTime,true,viewportFrame);
    }
    // The wheel camera was just applied in its animation frame. Present it in that frame and
    // measure the quiet period from here, even if the OS event waited in the main-thread queue.
    changed(!preview,continuous && capital ? wheelSettleMs : 100,preview ? 0 : eventTime,true,viewportFrame);
    if (preview) {
      if (frame!==null) frameCancel(frame);
      render();
    }
  }
  function travelToView(target) {
    cancelCastFlight();
    cancelWheel();
    const start={center:[...center],scale};
    const ticket=++locateEpoch;
    clearRefreshTimer(); hideCapitalPickList();
    const epoch=++viewEpoch;
    center=[...target.center]; scale=target.scale;
    if (mode!==target.mode) restoreModeFrame=null;
    mode=target.mode;
    constrainCamera();
    const current=()=>!dead && ticket===locateEpoch && epoch===viewEpoch;
    const finish=()=>{if(current())changed(true,0,performance.now(),true);};
    if (!hasSize || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) finish();
    else flyFrom(start,current).then(finish);
  }
  function rememberView(previous) {
    viewHistory.push(previous);
    if (viewHistory.length > 5) viewHistory.shift();
  }
  function rememberAreaMove(previous) {
    if (previous.mode!==mode || Math.abs(previous.scale-scale)>1e-8 || Math.hypot(previous.center[0]-center[0],previous.center[1]-center[1])>1e-8) rememberView(previous);
  }
  function dive(entity,point) {
    if (map?.capitalRailVersion !== 1) return false;
    const target = (entity?.id && xy(entity)) || (point && world(point));
    if (!target) return false;
    if (entity?.id) cameraPlace=target;
    rememberView({center:[...center],scale,mode});
    const building = entity?.kind === 'facility';
    const nextScale = capitalStepScale(scale,scale < 5.2 ? 3 : 2);
    if (building && selected?.id!==entity.id) selectLocal(entity);
    const zoom = building ? Math.max(155,nextScale) : nextScale;
    const focus = capitalAlignedCenter(target,zoom,navigationFrame());
    travelToView({center:focus,scale:zoom,mode:building && mode !== 'ultra' ? 'detail' : mode});
    return true;
  }
  function previousView() {
    const previous = viewHistory.pop();
    if (!previous) return;
    travelToView(previous);
  }
  function focusRailStation(entity) {
    cancelDeselect();
    setMode('detail',true);
    retainRailCamera=false;
    if (selected?.id!==entity.id) selectLocal(entity);
    void locate(entity,{avoidControls:true}).catch(onError);
  }
  function hit(point, searchOnly = false) {
    if (searchOnly && (mode === 'schem' || !searchHits.length)) return null;
    if (mode==='schem') {
      const [x,y]=point;
      const hit=railHits.find(row=>Math.hypot(row.x-x,row.y-y)<=7 ||
        x>=row.left && x<=row.right && y>=row.top && y<=row.bottom);
      return hit?.entity || null;
    }
    // LJ-R27-PREVIEW-PICK: inverse-project the frame actually drawn, including the two control masks.
    const tap=point, raster=gestureRaster, blit=raster?.blit;
    if (blit) {
      const covered=(rects,[x,y])=>rects.some(r=>x>=r.left && x<=r.right && y>=r.top && y<=r.bottom);
      if (tap[0]<0 || tap[1]<0 || tap[0]>width || tap[1]>viewportHeight || covered(blit.obstacles,tap)) return null;
      point=[(tap[0]-blit.x)/blit.zoom,(tap[1]-blit.y)/blit.zoom];
      if (point[0]<0 || point[1]<0 || point[0]>raster.width || point[1]>raster.viewportHeight || covered(raster.controls,point)) return null;
    }
    const drawnScreen=p=>blit ?
      [(p[0]-raster.view.center[0])*raster.view.scale+raster.width/2,(p[1]-raster.view.center[1])*raster.view.scale+raster.viewportHeight/2] : screen(p);
    const head = expandedSearch && searchHits.findLast(v => v.expanded && Math.hypot(v.x-point[0],v.y-point[1]) <= v.radius + (v.active ? 2.7 : 1.5));
    const pin = head || searchHits.findLast(v => hitSearchPin(v,point[0],point[1]));
    if (pin) return {searchVisual:pin};
    if (searchOnly) return null;
    if (map?.capitalRailVersion === 1) {
      const areaLabel=labelHits.findLast(label=>isLivingArea(label.entity) && point[0]>=label.left && point[0]<=label.right && point[1]>=label.top && point[1]<=label.bottom);
      if (areaLabel) return areaLabel.entity;
      const deferredEntities = new Map();
      const deferFacility = entity => { if (entity?.kind === 'facility') { deferredEntities.set(entity.id, entity); return true; } return false; };
      const hitsMarker = (marker, minimum) => {
        const { x, y, radius, badge } = marker;
        return Math.hypot(x - point[0], y - point[1]) <= Math.max(minimum, radius) ||
          badge && Math.hypot(badge.x - point[0], badge.y - point[1]) <= badge.reach ||
          marker.number && point[0]>=marker.number.left && point[0]<=marker.number.right && point[1]>=marker.number.top && point[1]<=marker.number.bottom;
      };
      const directLabel=labelHits.findLast(label=>point[0]>=label.left && point[0]<=label.right && point[1]>=label.top && point[1]<=label.bottom);
      const dot=capitalMarkers.find(m=>m.stationDot && !m.named && Math.hypot(m.x-point[0],m.y-point[1])<=1.9);
      if(dot)return dot.entity;
      if(directLabel?.group) return {capitalPickList:directLabel.group,capitalPickPoint:tap};
      if(directLabel?.entity.kind==='facility') return directLabel.entity;
      const direct=capitalMarkers.filter(marker=>(marker.named || marker.standalone) && hitsMarker(marker,0)).sort((a,b)=>
        Math.hypot(a.x-point[0],a.y-point[1])-Math.hypot(b.x-point[0],b.y-point[1]));
      const primary=direct[0];
      if (primary?.group) return {capitalPickList:primary.group,capitalPickPoint:tap};
      if (primary?.standalone) return primary.entity;
      if (primary?.entity.kind==='facility' && !capitalClusters.some(c=>c.x===primary.x && c.y===primary.y) && !direct.slice(1).some(m=>m.x===primary.x && m.y===primary.y) &&
          !capitalMarkers.some(m=>m!==primary && m.x===primary.x && m.y===primary.y)) return primary.entity;
      const active = capitalMarkers.filter(marker => sameMapPoint(marker.entity, selected) || Object.values(route).some(endpoint => sameMapPoint(marker.entity, endpoint)));
      for (const marker of active.reverse()) if (hitsMarker(marker, 12) && !deferFacility(marker.entity)) return marker.entity;
      for (let i = labelHits.length - 1; i >= 0; i--) { const label = labelHits[i]; if ((sameMapPoint(label.entity, selected) || Object.values(route).some(endpoint => sameMapPoint(label.entity, endpoint))) && point[0] >= label.left && point[0] <= label.right && point[1] >= label.top && point[1] <= label.bottom && !deferFacility(label.entity)) return label.entity; }
      for (let i = labelHits.length - 1; i >= 0; i--) { const label = labelHits[i]; if (point[0] >= label.left && point[0] <= label.right && point[1] >= label.top && point[1] <= label.bottom) deferredEntities.set(label.entity.id, label.entity); }
      const found = new Map(), touch = coarseLayout() ? 14 : 8;
      for (const cluster of capitalClusters) if (point[0] >= cluster.rect.left - 3 && point[0] <= cluster.rect.right + 3 && point[1] >= cluster.rect.top - 3 && point[1] <= cluster.rect.bottom + 3) for (const entity of cluster.members) found.set(entity.id, entity);
      for (const marker of capitalMarkers) if (marker.entity && hitsMarker(marker, touch)) {
        for (const member of marker.group || [marker.entity]) found.set(member.id, member);
      }
      for (const [id, entity] of deferredEntities) found.set(id, entity);
      if (found.size === 1) return found.values().next().value;
      if (found.size > 1) {
        const members = [...found.values()];
        if (members.some(entity => entity.kind === 'facility')) {
          // A nearby circle can share the tap radius without sharing the tapped building's position.
          const centers = members.map(entity => {
            const p=xy(entity), anchor=p && drawnScreen(p);
            return {entity, distance:anchor ? Math.hypot(anchor[0]-point[0],anchor[1]-point[1]) : Infinity};
          }).sort((a,b) => a.distance-b.distance);
          const [first, second] = centers;
          if (first.distance <= touch && first.entity.kind === 'facility' && first.distance < second.distance)
            return first.entity;
          if (first.distance > touch) {
            const label = labelHits.findLast(row => point[0]>=row.left && point[0]<=row.right && point[1]>=row.top && point[1]<=row.bottom);
            if (label?.entity.kind === 'facility') return label.entity;
          }
        }
        return { capitalPickList: members, capitalPickPoint: tap };
      }
      return null;
    }
    const hitMode=restoreModeFrame && paintedView ? paintedView.mode : mode;
    const policy=mapLevelPolicy(hitMode,blit ? raster.view.scale : scale);
    const hitRole=entity=>roleOf(entity,hitMode);
    const displayed=(restoreModeFrame && paintedView?.points || displayPoints()).filter(entry => entry.active || hitRole(entry.entity) !== 'region' || renderedRegionIds.has(entry.entity.id)).reverse();
    for (const { entity: e, active } of displayed) {
      if (!active) continue;
      const label = labelHits.findLast(item => item.entity.id === e.id);
      if (label && point[0] >= label.left && point[0] <= label.right && point[1] >= label.top && point[1] <= label.bottom) return e;
      const p = xy(e); if (!p || hitRole(e) === 'region') continue;
      const s = drawnScreen(p), radius = markerRadius(hitRole(e), true, policy);
      if (Math.hypot(s[0] - point[0], s[1] - point[1]) <= radius) return e;
    }
    if(map.capitalRailVersion===1){
      const labels=new Map(labelHits.map(item=>[item.entity.id,item]));
      for(const {entity} of displayed){
        const box=labels.get(entity.id);
        if(box && point[0]>=box.left && point[0]<=box.right && point[1]>=box.top && point[1]<=box.bottom)return entity;
        const role=hitRole(entity),p=xy(entity);
        if(!p || role==='region')continue;
        const s=drawnScreen(p),radius=markerRadius(role,false,policy)+(entity.interchange?1.5:0);
        if(Math.hypot(s[0]-point[0],s[1]-point[1])<=radius)return entity;
      }
    }
    for (let i = labelHits.length - 1; i >= 0; i--) {
      const label = labelHits[i];
      if (hitRole(label.entity) !== 'region') continue;
      const entry = displayed.find(item => item.entity.id === label.entity.id);
      if (entry && point[0] >= label.left && point[0] <= label.right && point[1] >= label.top && point[1] <= label.bottom) return entry.entity;
    }
    for (const { entity: e, active } of displayed) {
      if (hitRole(e) === 'region') continue;
      const p = xy(e); if (!p) continue;
      const s = drawnScreen(p), role = hitRole(e), radius = Math.max(markerRadius(role, active, policy), role === 'featured' ? 7 : 0);
      if (Math.hypot(s[0] - point[0], s[1] - point[1]) <= radius) return e;
    }
    for (let i = labelHits.length - 1; i >= 0; i--) {
      const label = labelHits[i];
      const entry = displayed.find(item => item.entity.id === label.entity.id); if (!entry) continue;
      if (point[0] >= label.left && point[0] <= label.right && point[1] >= label.top && point[1] <= label.bottom) return entry.entity;
    }
    let closest = null, distance = 18;
    for (const { entity: e } of displayed) { if (hitRole(e) === 'region') continue; const p = xy(e); if (!p) continue; const s = drawnScreen(p), d = Math.hypot(s[0] - point[0], s[1] - point[1]); if (d < distance) { closest = e; distance = d; } }
    return closest;
  }
  function syncSelection(entity) {
    if (entity?.id !== selected?.id) releaseLivingFocus(entity?.id);
    else if (livingFocusId && livingFocusId===entity?.id && entity.boundaryGeometry!==selected?.boundaryGeometry &&
        JSON.stringify(entity.boundaryGeometry)!==JSON.stringify(selected?.boundaryGeometry)) releaseLivingFocus();
    selected = entity; schedule();
  }
  // LJ-MAP-DESELECT-20261122: on the capital map a click on open ground, or one more click on the selected place,
  // lets go of the selection once the host takes that report. The second case waits out the double-click and
  // double-tap window, because those gestures append the name of the place and keep it selected. Only the main
  // button lets go of a selection.
  const deselectable = () => map?.capitalRailVersion === 1 && typeof onDeselect === 'function';
  function cancelDeselect() { if (pendingDeselect !== null) { clearTimeout(pendingDeselect); pendingDeselect = null; } }
  function deselectLocal() { cancelDeselect(); releaseLivingFocus(); syncSelection(null); onDeselect(); }
  function scheduleDeselect(id) {
    cancelDeselect();
    pendingDeselect = setTimeout(() => { pendingDeselect = null; if (!dead && selected?.id === id) deselectLocal(); }, 350);
  }
  function selectLocal(entity, searchResult = false, openingPickList = false) {
    cancelDeselect(); releaseLivingFocus(entity?.id); syncSelection(entity);
    if (searchResult) onSelect(entity,{searchResult:true});
    else if (openingPickList) onSelect(entity,{openingPickList:true});
    else onSelect(entity);
  }
  const listen = (name, handler, options) => { canvas.addEventListener(name, handler, options); handlers.push([name, handler, options]); };
  function cancelWheel(clearReference=true) {
    if (wheelFrame!==null) { frameCancel(wheelFrame); wheelActive=false; }
    wheelFrame=null; wheelDelta=0;
    if (clearReference) {
      wheelReference=null; wheelCeiling=null; verifyWheelView=false; wheelActive=false;
      if (gestureRaster) schedule();
    }
  }
  listen('wheel', event => {
    event.preventDefault();
    if (rangeStroke) return;
    const delta=-event.deltaY/(event.deltaMode===1 ? 3 : 100);
    wheelActive=true;
    if (map?.capitalRailVersion!==1) {
      zoom(Math.max(-3,Math.min(3,delta)),localPoint(event),event.timeStamp,true);
      return;
    }
    wheelDelta+=delta; wheelPoint=localPoint(event); wheelTime=event.timeStamp;
    if (wheelFrame===null) wheelFrame=frameRequest(()=>{
      const step=Math.max(-1,Math.min(1,wheelDelta));
      wheelFrame=null; wheelDelta=0;
      if (!step || dead) {wheelActive=false;return;}
      if (mode==='schem') { zoom(step,wheelPoint,wheelTime,true);return; }
      const viewportFrame=capitalViewportFrame();
      if (step>0) {
        const previousPointer=wheelCeiling || (wheelReference?.rolledBack && wheelReference.pointer);
        if (previousPointer) {
          if (Math.hypot(wheelPoint[0]-previousPointer[0],wheelPoint[1]-previousPointer[1])<24) { wheelActive=false; return; }
          wheelCeiling=wheelReference=null;
        }
        if (scale>=2 && scale<maxScale()) {
          wheelReference ||= {target:visibleWheelReference(world(wheelPoint),viewportFrame),history:[]};
          wheelReference.pointer=[...wheelPoint];
          const history=wheelReference.history;
          if (!history.length || scale/history.at(-1).scale>=1.10) history.push({center:[...center],scale});
        }
      }
      if (step<0) wheelReference=wheelCeiling=null;
      zoom(step,wheelPoint,wheelTime,true,viewportFrame);
    });
  }, { passive: false });
  listen('pointerleave', () => reportPinHover());
  listen('pointerdown', event => {
    reportPinHover();
    cancelCastFlight();
    if (livingAreaDrawing) {
      if (event.button!==0 || rangeStroke || !livingAreaDrawing.interactive) return;
      event.preventDefault();
      cancelWheel();
      canvas.setPointerCapture?.(event.pointerId);
      rangeStroke={id:event.pointerId,points:[localPoint(event)]};
      return;
    }
    const awaitingWheel=wheelActive && wheelPreviewAvailable() && (pendingRefresh!==null || readingView!==null);
    cancelWheel();
    wheelActive=Boolean(awaitingWheel);
    const p = localPoint(event); touches.set(event.pointerId, p); canvas.setPointerCapture?.(event.pointerId);
    drag = { id: event.pointerId, start: p, point: p, moved: false, rosterTap:isCastRosterOpen?.(), inheritedPreview:Boolean(dragPreview), pickOpen: Boolean(pickLayer) }; canvas.style.cursor = 'grabbing';
    if (drag.rosterTap && touches.size>1) drag.moved=true;
    if (touches.size === 2) { beginDragPreview(); const [a, b] = [...touches.values()]; pinch = { distance: Math.hypot(a[0] - b[0], a[1] - b[1]), center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; }
  });
  listen('pointermove', event => {
    if (livingAreaDrawing) {
      if (rangeStroke?.id!==event.pointerId || livingAreaDrawing.pickAnchor) return;
      const point=localPoint(event), last=rangeStroke.points.at(-1);
      if (livingAreaDrawing.mode==='box') rangeStroke.points.splice(1,1,point);
      else if (Math.hypot(point[0]-last[0],point[1]-last[1])>=3) rangeStroke.points.push(point);
      schedule();
      return;
    }
    if (!touches.has(event.pointerId)) {
      if (onSearchHover && layoutActive && !positionPicking && !touches.size && event.pointerType !== 'touch' && (searchHits.length || hoveredPin)) {
        reportPinHover(hit(localPoint(event), true)?.searchVisual);
      }
      return;
    }
    const p = localPoint(event); touches.set(event.pointerId, p);
    if (touches.size === 2 && pinch) {
      const [a, b] = [...touches.values()], distance = Math.hypot(a[0] - b[0], a[1] - b[1]), middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (distance > 0 && pinch.distance > 0) zoom(Math.log(distance / pinch.distance) * 4, middle); pinch = { distance, center: middle }; if (drag) drag.moved = true; return;
    }
    if (drag?.id !== event.pointerId) return;
    if (p[0] === drag.point[0] && p[1] === drag.point[1]) return;
    if (!drag.moved && Math.hypot(p[0] - drag.start[0], p[1] - drag.start[1]) > (drag.rosterTap ? 6 : 4)) {
      drag.moved = true;
    }
    if (drag.rosterTap && !drag.moved) return;
    beginDragPreview();
    center[0] -= (p[0] - drag.point[0]) / scale; center[1] -= (p[1] - drag.point[1]) / scale; drag.point = p; changed(true, 100, event.timeStamp, drag.moved);
  });
  function finishRangePointer(event) {
    if (rangeStroke?.id!==event.pointerId) return;
    const {points}=rangeStroke;
    rangeStroke=null;
    if (canvas.hasPointerCapture?.(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    schedule();
    if (event.type!=='pointerup') return;
    const end=localPoint(event);
    if (livingAreaDrawing.pickAnchor) {
      const point=coordinatesAt(end);
      if (point) livingAreaDrawing.onAnchor({longitude:point[0],latitude:point[1]});
    } else livingAreaDrawing.onStroke([...points,end],coordinatesAt);
  }
  const pointerEnd = event => {
    if (livingAreaDrawing) { finishRangePointer(event); return; }
    const was = drag; touches.delete(event.pointerId); canvas.releasePointerCapture?.(event.pointerId); if (touches.size < 2) pinch = null;
    if (was?.rosterTap && was.id===event.pointerId) {
      const end=localPoint(event);
      if (Math.hypot(end[0]-was.start[0],end[1]-was.start[1])>6) was.moved=true;
    }
    const committed = !touches.size && Boolean(dragPreview) && (was?.moved || !was?.inheritedPreview);
    // Chrome can send a native double-click after two short touch drags.
    if (was?.moved || event.type === 'pointercancel') {
      // A cancelled pointer produces no click. The next input device can start a fresh click sequence.
      tapsSinceDrag=event.type === 'pointercancel' ? 2 : 0;
      lastTouch=null; lastBuildingTap=null;
    } else if (was?.id === event.pointerId) tapsSinceDrag=Math.min(2,tapsSinceDrag+1);
    if (was?.id === event.pointerId && !was.moved && event.type !== 'pointercancel') {
      const previousLayer = pickLayer;
      // With a pick list open, the click that lands outside it only closes the list and touches nothing beneath.
      if (was.pickOpen) {
        const p=localPoint(event);
        const repeat=lastBuildingTap && Date.now()-lastBuildingTap.time<360 && Math.hypot(p[0]-lastBuildingTap.point[0],p[1]-lastBuildingTap.point[1])<18;
        hideCapitalPickList();
        if (repeat) dive(lastBuildingTap.entity,p);
        lastBuildingTap=null; suppressDoubleClickUntil = Date.now() + 500;
      }
      else if(positionPicking){const projection=catalog.projection(),[x,y]=world(localPoint(event));if(projection?.xScale&&projection?.yScale){pickedPosition={longitude:(x-projection.xOffset)/projection.xScale,latitude:(y-projection.yOffset)/projection.yScale};schedule();onPickPosition({...pickedPosition});}}
      else {const point = localPoint(event), target = hit(point), pin = target?.searchVisual, entity = pin?.entity || target;
      if (mode==='schem') {
        if (entity) {
          const now=Date.now(),second=event.pointerType==='touch' && lastTouch?.id===entity.id && now-lastTouch.time<350;
          if (second) {lastTouch=null;suppressDoubleClickUntil=now+500;focusRailStation(entity);}
          else {
            selectLocal(entity);
            if (event.pointerType==='touch') lastTouch={id:entity.id,time:now};
          }
        } else {lastTouch=null;onEmptyClick();}
      } else if (pin?.kind === 'cluster') showSearchGroup(pin,point);
      else if (entity?.capitalPickList) {
        showCapitalPickList(entity.capitalPickList, entity.capitalPickPoint);
      } else if (!pin && map?.capitalRailVersion===1 && isLivingArea(entity)) {
        void openPickEntity(entity,true,false,true).catch(onError);
      } else if (!pin && map?.capitalRailVersion === 1 && entity?.kind === 'facility') {
        const memberCount = countedAnchors[entity.id] ?? facilityGroups.get(entity.id)?.members.length ?? entity.childCount;
        const showMembers = scale >= 155 && ['detail','ultra'].includes(mode) && memberCount !== 0;
        const now=Date.now(), second=event.pointerType==='touch' && lastTouch?.id===entity.id && now-lastTouch.time<350;
        lastBuildingTap={entity,point,time:now};
        if (event.pointerType==='touch') lastTouch=second ? null : {id:entity.id,time:now};
        if (second) suppressDoubleClickUntil=now+500;
        const token=pickToken, epoch=viewEpoch, hosted=showMembers && revealFacilityChildren;
        const stillHere=()=>!dead && pickToken===token && viewEpoch===epoch && selected?.id===entity.id;
        const showOnMap=()=>{
          if (!stillHere()) return;
          if (second) { dive(entity,point); return; }
          if (!showMembers) return;
          const showList=group=>{
            void showCapitalFacilityList(entity,point,[],null,group?.members.length || memberCount,group);
            if ((hosted || group) && event.pointerType==='touch' && pickLayer) captureOpeningTouch(pickLayer,event,entity,now);
          };
          if (memberCount>0) showList();
          else if (memberCount==null) void facilityGroup(entity.id,true).then(group=>{
            if (stillHere() && group?.members.length) showList(group);
          }).catch(onError);
        };
        if (hosted) {
          void revealFacilityChildren(entity,showOnMap,second).catch(onError);
        } else {
          if (selected?.id!==entity.id) selectLocal(entity,false,showMembers);
          showOnMap();
        }
      } else if (entity) {
        hideCapitalPickList();
        const now = Date.now(), second = event.pointerType === 'touch' && lastTouch?.id === entity.id && now - lastTouch.time < 350;
        if (!pin && !second && !event.button && deselectable() && sameMapPoint(entity, selected)) scheduleDeselect(selected.id); else selectLocal(entity,Boolean(pin));
        if (second) { if (!dive(entity)) onAppend(entity); suppressDoubleClickUntil = now + 500; lastTouch = null; }
        else if (event.pointerType === 'touch') lastTouch = { id: entity.id, time: now };
      } else if (event.pointerType==='touch' && lastTouch?.id==='@map' && Date.now()-lastTouch.time<350 && Math.hypot(point[0]-lastTouch.point[0],point[1]-lastTouch.point[1])<18 && dive(null,point)) {
        lastTouch=null; suppressDoubleClickUntil=Date.now()+500;
      } else { if(event.pointerType==='touch')lastTouch={id:'@map',point,time:Date.now()}; hideCapitalPickList(); releaseLivingFocus(); const consumed = onEmptyClick() === true; if (!consumed && !event.button && deselectable() && selected) deselectLocal(); }}
      if (event.pointerType === 'touch' && pickLayer && pickLayer !== previousLayer) {
        captureOpeningTouch(pickLayer, event, pickState?.parent);
      }
    }
    if (touches.size === 1 && was?.moved) {
      const [id, point] = touches.entries().next().value;
      drag = { id, start: point, point, moved: true, pickOpen: false };
    } else drag = null;
    canvas.style.cursor = touches.size ? 'grabbing' : 'grab';
    if (!touches.size && (was?.moved || refreshDeferred || committed)) { refreshDeferred = false; changed(!committed,0,performance.now()); }
    if (!touches.size && pendingSearchResults !== null) {
      const { rows, pageKey } = pendingSearchResults;
      pendingSearchResults = null; setSearchResults(rows, pageKey);
    }
  };
  listen('pointerup', pointerEnd); listen('pointercancel', pointerEnd);
  listen('lostpointercapture', event => { if (livingAreaDrawing) finishRangePointer(event); });
  listen('dblclick', event => { event.preventDefault(); cancelDeselect(); if (livingAreaDrawing || positionPicking || tapsSinceDrag<2 || Date.now() < suppressDoubleClickUntil) return;
    const point = localPoint(event), target = hit(point), pin = target?.searchVisual, entity = pin?.entity || target;
    if (mode==='schem') { if (entity) focusRailStation(entity); return; }
    if (pin?.kind === 'cluster') showSearchGroup(pin,point);
    else if (entity?.capitalPickList) showCapitalPickList(entity.capitalPickList, entity.capitalPickPoint);
    else if (dive(entity,point)) hideCapitalPickList();
    else if (entity) { hideCapitalPickList(); selectLocal(entity,Boolean(pin)); onAppend(entity); } });
  const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null; observer?.observe(container);
  if (interactionViewport) observer?.observe(interactionViewport);
  resize();
  const fontSet = container.ownerDocument?.fonts;
  // LJ-R27-ROTATE-FONTS: a resized viewport paints the current type once its data arrives.
  const onFontLoaded = () => {
    fontVersion++; fontDirty=true;
    textWidths.clear(); preparedViews.length=0;
    if (!resizeAwaitingView) schedule();
  };
  if (fontSet) {
    fontSet.ready?.then?.(onFontLoaded);
    fontSet.addEventListener?.('loadingdone', onFontLoaded);
  }
  async function setRegion(nextCode, locateTicket = null, deferRefresh = false, intentCurrent = null) {
    if (!intentCurrent) cancelCastFlight();
    restoreModeFrame=null;
    cancelWheel(); cameraPlace=null;
    endDragPreview();
    const epoch = ++regionEpoch, requested = String(nextCode).padStart(2, '0');
    cancelDeselect();
    if (locateTicket === null) releaseLivingFocus();
    const ticket = locateTicket ?? ++locateEpoch;
    const current = () => !dead && epoch === regionEpoch && ticket === locateEpoch && (!intentCurrent || intentCurrent());
    try {
      overviewPromise ||= Promise.resolve().then(() => catalog.landOverview?.() || []).then(land => { overviewLand = land; }).catch(error => { overviewPromise = null; throw error; });
      await overviewPromise;
      if (!current()) return null;
      const result = await catalog.loadRegion(requested, current);
      if (!result || !current()) return null;
      clearRefreshTimer();
      if (readingView !== null) { catalog.cancelViewport?.(viewportScope); readingView = null; }
      facilityGroups.clear(); facilityGroupReads.clear(); preparedViews.length=0; breadcrumbView=null;
      paintedView = null; expandedSearch = null; searchHits = []; reportPinHover();
      canvas.dataset.searchMarkerCount = canvas.dataset.searchVisualCount = '0';
      code = requested; ++viewEpoch; outline = null; pendingFit = null;
      viewHistory.length = 0;
      roads = []; viewportAnchors = []; contextAreas = []; capitalMarkers = []; capitalClusters = []; hideCapitalPickList(); labelHits = []; shownLabelKeys.clear(); wheelActive = false; overlays = null; overlayPaths.clear(); areaOutlines.clear(); areaParents.clear();
      map = result.map;
      originalRails=map.railways||[];
      if(personalRailways.length)applyRailways();
      palette = map.capitalRailVersion === 1 ? capitalMapPalette(theme) : mapPalette(theme);
      const [w,n,e,s] = CAPITAL_FULL_BOUNDS;
      cameraIslands = (map.capitalRailVersion === 1 ? map.land || [] : []).filter(row =>
        row.d && row.b?.length === 4 && viewIncludesRegion(String(row.code).slice(0,2)) &&
        (row.b[0] < w || row.b[1] < n || row.b[2] > e || row.b[3] > s));
      if (map.capitalRailVersion === 1) Object.assign(map, capitalAdministrativeLabels(map));
      presentationAnchors = new Map([...(map.presentation?.regions || []), ...(map.presentation?.featured || [])].map(row => [row.id, row]));
      const realAnchors = new Map((map.presentation?.anchorPlaces || []).map(row => [row.id, row])); anchorPairs = new Map();
      for (const region of [...(map.presentation?.regions || [])].sort((a, b) => (a.displayPriority ?? 1000) - (b.displayPriority ?? 1000))) {
        const anchor = realAnchors.get(region.displayAnchorPlaceId); if (!anchor || !projectCoordinates(anchor.coordinates, catalog.projection())) continue;
        const pair = { region, anchor }; anchorPairs.set(region.id, pair);
        for (const id of [anchor.id, anchor.legacyPlaceId, ...(anchor.sourceIds || []), ...(anchor.allSourceIds || [])].filter(Boolean)) if (!anchorPairs.has(id)) anchorPairs.set(id, pair);
      }
      paths.clear(); visible = []; roads = [];
      fit(undefined, null, false, null, !deferRefresh);
      if (!deferRefresh) await refresh();
      return result;
    } catch (error) { if (!current()) return null; onError(error); throw error; }
  }
  function setMode(value, deferView = false) {
    if (!['schem', 'map', 'detail', 'ultra'].includes(value)) return;
    if (mode === value) return;
    cancelCastFlight();
    cancelWheel();
    endDragPreview();
    // The paper scene swaps layers without changing the geographic camera.
    if (mode==='schem' || value==='schem') {
      clearRailSurface();
      retainRailCamera=mode==='schem';
    }
    // LJ-R27-MODE-FRAME: the old map and its hit regions stay together until the requested mode is ready.
    const hold=!deferView && paintedView && paintedView.mode!=='schem' && value!=='schem' && mode!=='schem';
    if (hold && !restoreModeFrame) {
      const prior={mode:paintedView.mode,visible,viewportAnchors,priorityRoles,contextAreas,roads,countedAnchors,sourceLayers,
        tenantBuildings,buildingKinds,overlays,facilityGroupsShown};
      restoreModeFrame=()=>{({mode,visible,viewportAnchors,priorityRoles,contextAreas,roads,countedAnchors,sourceLayers,
        tenantBuildings,buildingKinds,overlays,facilityGroupsShown}=prior);overlayPaths.clear();};
    } else if (!hold) {
      restoreModeFrame=null;roads=[];overlays=null;overlayPaths.clear();
      if (map?.capitalRailVersion===1) visible=[];
    }
    mode=value; ++viewEpoch;
    if (!deferView) { changed(!hold,null); return refresh(); }
  }
  async function setPointVisibility(value, index) {
    const next = normalizeMapPointVisibility(value,index), key = JSON.stringify(next);
    if (key === visibilityKey && index === typeIndex) return;
    reportPinHover();
    typeIndex = index;
    pointVisibility = next; visibilityKey = key; ++viewEpoch; labelHits = []; lastTouch = null;
    visible = visible.filter(entity => roleOf(entity) === 'region' || isMapPointVisible(entity, pointVisibility,typeIndex));
    if (pendingRefresh) { clearTimeout(pendingRefresh); pendingRefresh = null; }
    schedule(); await refresh();
  }
  async function flyFrom(start, current) {
    const target = {center, scale}, epoch = viewEpoch;
    if (start.scale === scale && start.center[0] === center[0] && start.center[1] === center[1]) return;
    const startTime = performance.now();
    const halfPixel = .5 / Math.min(globalThis.devicePixelRatio || 1, 2);
    let lastCenter, lastScale;
    const advancing = () => layoutActive && current() && viewEpoch === epoch && !touches.size;
    while (advancing()) {
      const elapsed = Math.min(1, (performance.now() - startTime) / 180);
      if (elapsed >= 1) {
        center = target.center; scale = target.scale; schedule(); break;
      }
      const t = 1 - (1 - elapsed) ** 3;
      center = start.center.map((value, index) => value + (target.center[index] - value) * t);
      scale = start.scale * (target.scale / start.scale) ** t;
      constrainCamera();
      // LJ-R29-LOCATE-PIXELS: compare the furthest canvas corner with the last scheduled view.
      const zoom = lastCenter ? Math.abs(scale / lastScale - 1) : 0;
      if (!lastCenter || Math.hypot(
        Math.abs(center[0] - lastCenter[0]) * scale + width * zoom / 2,
        Math.abs(center[1] - lastCenter[1]) * scale + viewportHeight * zoom / 2
      ) >= halfPixel) {
        schedule(); lastCenter = center; lastScale = scale;
      }
      await new Promise(resolve => frameRequest(resolve));
    }
  }
  async function locate(entity, { showAreaOutline = true, animate = false, avoidControls = false, pointViewportRatio = null, areaVisit = false, isCurrent = () => true } = {}) {
    if (!entity || dead) return;
    cancelCastFlight(); castExtent=null; retainRailCamera=false;
    cancelWheel(); cameraPlace=null;
    endDragPreview();
    releaseLivingFocus();
    if (outline) { outline = null; pendingFit = null; schedule(); }
    const ticket = ++locateEpoch, current = () => !dead && ticket === locateEpoch && isCurrent();
    const area = isLivingArea(entity);
    let boundary = null, anchor = null, pointArea = false;
    if (area) {
      livingFocusId = entity.id;
      try { if (showAreaOutline) boundary = await catalog.livingAreaBoundary?.(entity, { purpose: 'display' }); }
      catch (error) { if (current()) { releaseLivingFocus(); throw error; } return; }
      if (!current()) return;
      anchor = project(navigationCoordinates(entity));
      if (!boundary && !anchor) { releaseLivingFocus(); return 'no-area-location'; }
    }
    const targetRegion = boundary?.regionCode || entity.regionCode;
    const switching = targetRegion && (targetRegion !== code || !map) && !viewIncludesRegion(targetRegion);
    if (switching && (!(await setRegion(targetRegion, ticket, true, current)) || !current())) return;
    focusRegionCode = targetRegion;
    const start = {center: [...center], scale, mode};
    const previousAreaView = areaVisit && area && map?.capitalRailVersion===1 ? start : null;
    let adminFrame = null;
    const administrative = entity.type === '行政区' || entity.source?.namespace === 'administration';
    if (!area && administrative) {
      boundary = await catalog.adminBoundary?.(entity.id); if (!current()) return;
      if (!boundary) {
        adminFrame = entity.adminReferenceBounds;
        const point = entity.adminReferencePoint;
        if (point) anchor = [point.x, point.y];
        if (!adminFrame && !anchor) { onError(new Error('此行政区尚无可用的边界或参考点')); return; }
      }
    }
    if (adminFrame || boundary) {
      if (!previousAreaView) {
        if (area && mode !== 'ultra') setMode('ultra', true);
        else if (mode === 'schem') setMode('detail', true);
      }
      outline = boundary; fit(boundary?.b || adminFrame, 100, avoidControls,previousAreaView);
    } else {
      // A nested neighbourhood has no outline by design: its own point is shown at street level.
      pointArea = area && showAreaOutline && entity.mapAreaMode === 'neighborhoodPoint' && map?.capitalRailVersion === 1 && Boolean(anchor);
      if (!previousAreaView) {
        if (pointArea) setMode('ultra', true);
      }
      // The street-level view centers on the point the map draws, which can sit apart from the area's own coordinates.
      const p = pointArea && xy(entity) || anchor || xy(entity);
      if (p) {
        cameraPlace=p;
        pendingFit = null;
        scale = Math.max(scale, pointArea ? CAPITAL_ZOOM_BANDS[5].min : mode === 'schem' ? 1 : 1.6);
        const frame = avoidControls ? getLivingAreaFrame(1,1,width,viewportHeight) : map?.capitalRailVersion===1 ? navigationFrame() : null;
        if (frame) center = capitalAlignedCenter(p,scale,frame);
        else if (pointViewportRatio != null && !area && !administrative) center = [p[0] + width * (0.5 - pointViewportRatio) / scale, p[1]];
        else center = p;
        if (previousAreaView) rememberAreaMove(previousAreaView);
        changed();
      }
    }
    if (pendingRefresh) { clearTimeout(pendingRefresh); pendingRefresh = null; wheelActive = false; }
    if (animate && !switching && hasSize && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) await flyFrom(start, current);
    if (!current() || !layoutActive) return;
    await refresh();
    if (adminFrame || anchor && entity.type === '行政区' && !boundary) return 'admin-reference';
    if (area && !boundary && current()) return pointArea ? 'area-point' : 'area-anchor';
  }
  function castPoint(entity) {
    return xy(entity) || project(navigationCoordinates(entity));
  }
  function setRailJourney(origin,destination,estimate) {
    const from=origin?.id || origin, to=destination?.id || destination;
    if (from===journeyFrom && to===journeyTo && estimate===journeyEstimate) return;
    journeyFrom=from; journeyTo=to; journeyEstimate=estimate; journey=null;
    if (!from || !to || !estimate?.ok) return;
    const owner=journeyOwners.get(estimate);
    if (owner && (owner.from!==from || owner.to!==to)) return;
    if (!owner) journeyOwners.set(estimate,{from,to});
    journey=buildTransitRouteOverlay(estimate);
  }
  async function fitCastEntities(entities, {animate = true, isCurrent = () => true} = {}) {
    if (!map || !hasSize || !layoutActive || dead || !isCurrent()) return false;
    const rows = entities.filter(entity => entity && castPoint(entity));
    if (!rows.length) return false;
    cancelWheel(); endDragPreview();
    cancelCastFlight();
    const current = castOwner = castFlights.begin(() => !dead && layoutActive && isCurrent());
    const start = {center:[...center], scale};
    const regions=[...new Set(rows.map(row=>row.regionCode).filter(Boolean).map(String))];
    if (mode!=='schem' && regions.length && !regions.every(region=>region===code || viewIncludesRegion(region))) {
      const loadedRegions=(catalog.regions?.() || []).filter(row=>row.available!==false);
      const common=regions.length===1 && loadedRegions.find(row=>String(row.code)===regions[0]) ||
        loadedRegions.find(row=>regions.every(region=>row.regionCodes?.includes(region)));
      if (common && (!await setRegion(common.code,++locateEpoch,true,current) || !current())) return false;
    }
    const points = rows.map(castPoint).filter(Boolean);
    if (!points.length) return false;
    const target = fitCastCamera(points,width,viewportHeight,getCastFrame || getLivingAreaFrame,35,maxScale());
    if (!target) return false;
    const [w,n,e,s] = CAPITAL_FULL_BOUNDS, [x,y] = target.center;
    const frame = capitalViewportFrame();
    const extent=[Math.min(w,x),Math.min(n,y),Math.max(e,x),Math.max(s,y),target.scale];
    for (const [px,py] of points) {
      extent[0]=Math.min(extent[0],px); extent[1]=Math.min(extent[1],py);
      extent[2]=Math.max(extent[2],px); extent[3]=Math.max(extent[3],py);
    }
    castExtent = map.capitalRailVersion === 1 && (extent[0]<w || extent[1]<n || extent[2]>e ||
      extent[3]>s || target.scale < minCapitalScale(frame.width,frame.height)) ? extent : null;
    ++locateEpoch; ++viewEpoch; clearRefreshTimer();
    if (readingView !== null) { catalog.cancelViewport?.(viewportScope); readingView = null; }
    hideCapitalPickList(); pendingFit=null;
    const moving=animate && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    castPreview=moving && !!paintedView;
    const finished = await castFlights.move(start,target,moving,current,view=>{
      center=view.center; scale=view.scale; schedule();
    });
    if (!finished || !current()) {
      if (castOwner===current) { cancelCastFlight(); schedule(); }
      return false;
    }
    castPreview=false; castOwner=null;
    await changed(true,0);
    return current() ? {total:entities.length,located:points.length} : false;
  }
  return { setRegion, fitCastEntities, cancelCastFlight, getCameraFrame:castFrames.get, castOverlayHost:()=>container,
    canLocateCast:entity=>Boolean(entity && castPoint(entity)),
    projectEntity:entity=>entity && map ? projectToCamera(castPoint(entity),castFrames.get()) : null,
    setPersonalRailways(rows){if(rows===personalRailways)return;personalRailways=rows;applyRailways();paths.clear();schedule();},
    setHiddenPlaces(ids,data={}) {
      const next=new Set(ids || []);
      if (hiddenIds.size===next.size && [...next].every(id=>hiddenIds.has(id)) && (!next.size || hiddenData===data)) return;
      hiddenIds=next; hiddenData=data; endDragPreview();
      if (map?.capitalRailVersion===1 && mode==='ultra' && scale>=13 && scale<72) return refresh();
      schedule();
    },
    setPlaceMarks({ favoriteIds = [], bodyIds = [], proseIds = bodyIds, hasContent:effectiveContent, placeEditRevision } = {}) {
      hasContent=effectiveContent;
      const nextFavorites = new Set(favoriteIds), nextBodies = new Set(bodyIds), nextProse = new Set(proseIds);
      const same = (a, b) => a.size === b.size && [...a].every(id => b.has(id));
      const edited=placeEditRevision!==lastPlaceEditRevision;
      if (!edited && same(favoritePlaceIds, nextFavorites) && same(bodyPlaceIds, nextBodies) && same(prosePlaceIds,nextProse)) return;
      lastPlaceEditRevision=placeEditRevision;facilityMarkRevision++;facilityGroups.clear();facilityGroupReads.clear();preparedViews.length=0;
      favoritePlaceIds = nextFavorites; bodyPlaceIds = nextBodies; prosePlaceIds=nextProse;
      if (!map || map.capitalRailVersion !== 1) { schedule(); return; }
      ++viewEpoch; clearRefreshTimer();
      if (readingView !== null) { catalog.cancelViewport?.(viewportScope); readingView = null; }
      schedule(); refresh();
    },
    setContextLivingOutline(value) {
      if (contextLivingOutline?.d===value?.d && contextLivingOutline?.id===value?.id) return;
      contextLivingOutline=value || null; contextOutlinePaths.clear(); schedule();
    },
    hasContextLivingOutline: () => Boolean(contextLivingOutline),
    setLivingAreaDrawing(value) {
      const previous=livingAreaDrawing;
      livingAreaDrawing=value ? {...value,outline:drawingOutline(value.geometry)} : null;
      if (!value && rangeStroke) {
        const {id}=rangeStroke;
        rangeStroke=null;
        if (canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id);
      }
      if (previous?.geometry!==value?.geometry || previous?.others!==value?.others) drawingPaths.clear();
      canvas.style.cursor=value?.interactive ? 'crosshair' : 'grab';
      cancelDeselect(); schedule();
    },
    setPositionPick(value,position=null,referenceEntity=null){positionPicking=Boolean(value);pickedPosition=position;pickReferenceEntity=positionPicking?referenceEntity:null;lastTouch=null;cancelDeselect();if(positionPicking){releaseLivingFocus();if(mode==='schem')setMode('detail');}canvas.style.cursor=positionPicking?'crosshair':'grab';endDragPreview();schedule();},
    async select(entity, { locate: shouldLocate = !isLivingArea(entity) } = {}) {
      releaseLivingFocus(entity?.id);
      if (!entity) { cancelDeselect(); syncSelection(null); return; }
      selectLocal(entity);
      if (shouldLocate) return locate(entity);
    },
    locate, syncSelection, releaseLivingFocus, setMode, setPointVisibility, setSearchResults, hasSearchResults, setHoveredSearchEntity, getVisibleSearchCount, fitSearchResults,
    getSearchBounds: () => bounds(viewportHeight),
    refreshSearchPins: schedule,
    getPointVisibility: () => pointVisibility,
    hasAnchor: entity => isLivingArea(entity) ? Boolean(project(navigationCoordinates(entity)) || catalog.hasLivingAreaBoundaryPart?.(entity)) : Boolean(xy(entity)),
    setReadingFilter(value){if(readingFilter!==value){readingFilter=value;schedule();}},
    setTheme(value) { const next = value === 'night' ? 'night' : 'day'; if (next === theme) return; theme = next; palette = map?.capitalRailVersion === 1 ? capitalMapPalette(next) : mapPalette(next); if(pickState)renderCapitalPick();schedule(); },
    closePickList: hideCapitalPickList,
    setRoute(origin, destination, estimate = null, anchors = null) { railEnds=anchors; route = [origin, destination]; setRailJourney(origin,destination,estimate); if (pickState?.rowById) {
        updateListRouteButtons(pickLayer,getRouteEndpoints?.(),id=>pickState.rowById.get(id));
        // The host updates its visible route panel after sending the new endpoints.
        pickLayer.ownerDocument.defaultView.requestAnimationFrame(positionCapitalPick);
      }
      schedule(); }, zoom, fit(...args){cancelCastFlight();return fit(...args);}, previousView,
    setDetail(value) { const names = { 0: 'overview', 1: 'standard', 2: 'fine', 3: 'detailed' }; detail = names[value] || (['overview', 'standard', 'fine', 'detailed'].includes(value) ? value : 'standard'); changed(); },
    getView, setSplitResizing,
    suspendLayout() {
      cancelCastFlight();
      cancelWheel();
      clearSearchMarkerTop();
      reportPinHover();
      hoveredSearchId = expandedSearch = null;
      layoutActive = false;
      refreshOnReturn ||= readingView !== null || pendingRefresh !== null || resizeAwaitingView;
      ++viewEpoch; clearRefreshTimer(); cancelDeselect();
      if (readingView !== null) { catalog.cancelViewport?.(viewportScope); readingView = null; }
      if (frame !== null) { frameCancel(frame); frame = null; }
      observer?.disconnect();
    },
    activateLayout() {
      layoutActive = true;
      observer?.observe(container); if (interactionViewport) observer?.observe(interactionViewport);
      resize();
      if (fontDirty && !resizeAwaitingView) schedule();
      if (selected && searchResults.length && container.parentElement?.id === 'fullMapCanvas') schedule();
      if (refreshOnReturn || pendingRefresh !== null) { refreshOnReturn = false; return refresh(); }
    },
    // LJ-R18-MAP-FIRST-FRAME: use the destination viewport before showing the moved canvas.
    paintLayout({measure = false} = {}) {
      if (measure) {
        resize();
        if (frame === null) return;
      }
      if (frame !== null) frameCancel(frame);
      render();
    },
    async setView(value) {
      cancelCastFlight();
      restoreModeFrame=null;
      cancelWheel(); cameraPlace=null;
      endDragPreview(); releaseLivingFocus();
      const ticket = ++locateEpoch;
      if (value.regionCode && (value.regionCode !== code || !map) && !(await setRegion(value.regionCode, ticket, true))) return;
      if (dead || ticket !== locateEpoch) return;
      let restored = null;
      if (value.outlineId) {
        restored = value.outlineKind === 'livingArea'
          ? await catalog.livingAreaBoundary?.({id:value.outlineFocusId || value.outlineId}, {purpose:'display'})
          : await catalog.adminBoundary?.(value.outlineId);
      }
      if (dead || ticket !== locateEpoch) return;
      pendingFit = null;
      if (Array.isArray(value.viewHistory)) viewHistory.splice(0,viewHistory.length,...value.viewHistory.slice(-5).map(v=>({...v,center:[...v.center]})));
      if (value.mode && value.mode!==mode && (value.mode==='schem' || mode==='schem')) clearRailSurface();
      retainRailCamera=Boolean(value.retainRailCamera);
      if (value.mode) mode = value.mode;
      if (Array.isArray(value.center)) center = [...value.center];
      if (Number.isFinite(value.scale) && value.scale > 0) {
        scale = Math.min(maxScale(), map?.capitalRailVersion === 1 ? normalizeCapitalZoom(value.scale) : value.scale);
      }
      if (value.detail) detail = value.detail;
      castExtent=Array.isArray(value.castExtent) && value.castExtent.length===5 && value.castExtent.every(Number.isFinite) && value.castExtent[4]>0
        ? [...value.castExtent] : null;
      outline = restored || null;
      if (outline?.livingArea) livingFocusId = value.outlineFocusId || value.outlineId;
      changed(true, null); await refresh();
    },
    destroy() { reportPinHover(); cancelCastFlight(); clearSearchMarkerTop(); fontSet?.removeEventListener?.('loadingdone', onFontLoaded); endDragPreview(); cancelDeselect(); dead = true; ++regionEpoch; ++viewEpoch; observer?.disconnect(); if (frame != null) frameCancel(frame); if (pendingRefresh) clearTimeout(pendingRefresh); for (const args of handlers) canvas.removeEventListener(...args); canvas.remove(); releaseGroupInk(); releasePickGeography(); pickLayer?.remove(); pickBackdrop?.remove(); breadcrumb?.remove(); pickLayer = null; pickBackdrop = null; pickState = null; breadcrumb = null; paths.clear(); overlayPaths.clear(); areaOutlines.clear(); areaParents.clear(); overlays = null; visible = []; viewportAnchors = []; contextAreas = []; capitalMarkers = []; capitalClusters = []; searchResults = []; searchHits = []; hoveredSearchId = null; pendingSearchResults = null; map = null; breadcrumbView=null; } };
}
