import {placeMarkIcon} from './favorite-star.js';
import {mapPalette} from './map-palette.js';
import {isMapPointVisible, normalizeMapPointVisibility} from './map-point-categories.js';
import {pointSpatialType} from './metro-point-categories.js';
import {drawMapPointIcon, mapPointIconId} from './map-point-icons.js';
import {spatialBadgeGraphic} from './spatial-category-badge.js';
import { sheetId, positionOnSheet, coordinatesInSheet } from './board-coordinates.js';
import { createBoardVectorLayer } from './board-vector-layer.js';
import { createModernBoardLayer, isModernBoardSheet, releaseModernGeography } from './board-modern-layer.js';
import {createCameraFrames,createCastFlights,fitCastCamera,projectToCamera} from './cast-map-camera.js';
export { sheetId, boardCoordinateLabel, positionOnSheet, coordinatesInSheet } from './board-coordinates.js';

// LJ-BOARD-DETAIL: labels and place picks share one camera in the original sheet coordinates.
const maximumZoom = 4096;
const limitZoom = (value,minimum=.6) => Math.max(minimum, Math.min(maximumZoom, value));

export function createBoardMap(surface, {board, baseUrl, catalog, interactionViewport, getPickObstacles, getSearchObstacles = getPickObstacles, getLivingAreaFrame, getCastFrame, onSelect, onSearchHover, onAppend, onEmptyClick, isCastRosterOpen, onPickPosition, onViewChange,onCameraFrame}) {
  const doc = surface.ownerDocument, win = doc.defaultView;
  const layer = doc.createElement('div'), artwork = doc.createElement('div'), marks = doc.createElement('div');
  const source = doc.createElement('a'), error = doc.createElement('p');
  const sheets = board.maps?.length ? board.maps : [{id:board.id+'/blank',name:board.name}];
  let sheet = sheets[0], zoom = 1, center = [.5,.5], legacyOffset = null;
  let dimensions = [1000,700], base = null, raster = null, revision = 0, frameId = 0, layoutActive = true;
  let alignWhenLoaded = null;
  let gesture = null, picking = false, picked = null, pickRef = null, selected = null, results = [], hidden = new Set(), pins = [];
  let sourceLayoutDirty=true;
  let castMinZoom=.6;
  const castFrames=createCameraFrames(onCameraFrame);
  const castFlights=createCastFlights(fn=>win.requestAnimationFrame(fn),id=>win.cancelAnimationFrame(id));

  layer.className = 'lj-board-viewport';
  Object.assign(layer.style,{position:'absolute',inset:'0',overflow:'hidden',touchAction:'none',background:'#e6efee',cursor:'grab'});
  for (const node of [artwork,marks]) Object.assign(node.style,{position:'absolute',inset:'0',overflow:'hidden',pointerEvents:'none'});
  Object.assign(source.style,{position:'absolute',right:'4px',bottom:'2px',color:'#425956',background:'rgba(250,249,242,.91)',font:'10px/1.4 sans-serif',padding:'1px 4px',borderRadius:'2px',textDecoration:'underline'});
  source.target = '_blank'; source.rel = 'noopener noreferrer';
  error.hidden = true; error.setAttribute('role','alert');
  Object.assign(error.style,{position:'absolute',top:'30%',left:'12px',right:'12px',textAlign:'center',padding:'8px',color:'#642720',background:'#fff4e9'});
  layer.append(artwork,marks,source,error); surface.append(layer);

  function frame() {
    const upper = interactionViewport?.parentElement === surface.parentElement && interactionViewport.clientHeight && interactionViewport.clientWidth;
    const viewport = upper ? interactionViewport : layer;
    const width = viewport.clientWidth || 1, height = viewport.clientHeight || 1;
    const scale = Math.min(width / dimensions[0], height / dimensions[1]) * zoom;
    const sheetWidth = dimensions[0] * scale, sheetHeight = dimensions[1] * scale;
    const left = legacyOffset ? (width-sheetWidth)/2 + legacyOffset[0] : width/2 - center[0]*sheetWidth;
    const top = legacyOffset ? (height-sheetHeight)/2 + legacyOffset[1] : height/2 - center[1]*sheetHeight;
    return {width,height,left,top,sheetWidth,sheetHeight,zoom};
  }
  function settleCenter(f) {
    center = [(f.width/2-f.left)/f.sheetWidth, (f.height/2-f.top)/f.sheetHeight];
    legacyOffset = null;
  }
  function view() {
    const f = frame();
    const v = {regionCode:board.id,mapId:sheetId(sheet),mode:'detail',zoom,...(castMinZoom<.6 ? {castMinZoom} : {}),
      dx:f.left-(f.width-f.sheetWidth)/2,dy:f.top-(f.height-f.sheetHeight)/2};
    if (!legacyOffset) [v.centerX,v.centerY] = center;
    return v;
  }
  const changed = (userNavigated = false) => onViewChange?.(view(), userNavigated);
  function render() {
    if (!layer.clientWidth || !layer.clientHeight) return;
    const f = frame();
    if (legacyOffset && (base || sheet.geoReference || raster?.naturalWidth)) settleCenter(f);
    artwork.style.width = marks.style.width = f.width+'px';
    artwork.style.height = marks.style.height = f.height+'px';
    base?.render(f);
    if (raster) Object.assign(raster.style,{left:f.left+'px',top:f.top+'px',width:f.sheetWidth+'px',height:f.sheetHeight+'px'});
    const controls = searchNodes.size ? getSearchObstacles?.(f.width,f.height) || [] : [];
    for (const {node,xy,isRefRing,number} of pins) {
      const x = f.left + xy[0]*f.sheetWidth, y = f.top + xy[1]*f.sheetHeight;
      if (isRefRing) {
        const diameter = Math.round(Math.max(76, Math.min(220, Math.min(f.sheetWidth, f.sheetHeight) * 0.22)));
        node.style.width = node.style.height = diameter + 'px';
        node.hidden = false;
        node.style.left = x + 'px'; node.style.top = y + 'px';
        continue;
      }
      node.hidden = number
        ? x < 0 || x >= f.width || y < 0 || y >= f.height ||
          controls.some(r=>x>=r.left && x<=r.right && y>=r.top && y<=r.bottom)
        : x < -12 || x > f.width+12 || y < -12 || y > f.height+12;
      if (number && node.hidden && hoveredPinId && searchNodes.get(hoveredPinId)?.node === node) reportPinHover();
      if (!node.hidden) { node.style.left = x+'px'; node.style.top = y+'px'; }
    }
    castFrames.publish('board:'+board.id+':'+sheetId(sheet),f.left,f.top,f.sheetWidth,f.sheetHeight,f.width,f.height);
    if (!source.hidden && sourceLayoutDirty) {
      sourceLayoutDirty=false;
      const blocks=getPickObstacles?.(layer.clientWidth,layer.clientHeight,layer,node=>resize.observe(node)) || [];
      const position=boardSourcePosition(f.width,f.height,source.offsetWidth,source.offsetHeight,blocks);
      source.style.visibility=position?'':'hidden';
      if(position) {
        source.style.right=(layer.clientWidth-position.right)+'px';
        source.style.bottom=(layer.clientHeight-position.bottom)+'px';
      }
    }
  }
  function schedule() {
    if (layoutActive && !frameId) frameId = win.requestAnimationFrame(() => { frameId = 0; render(); });
  }
  let favoriteMarks=new Set(), contentMarks=new Set(), readingFilter=false, hasContent=null;
  let typeIndex, pointVisibility=normalizeMapPointVisibility(), visibilityKey='';
  const searchNodes=new Map();
  let hoveredSearchId=null, hoveredPinId=null, searchPage='', palette=mapPalette('day');
  function reportPinHover(id=null) {
    if (id===hoveredPinId) return;
    hoveredPinId=id;
    onSearchHover?.(id?[id]:[]);
  }
  function paintSearchNode(id) {
    const pin=searchNodes.get(id);
    if (!pin) return;
    const hover=id===hoveredSearchId, active=hover || id===selected?.id;
    Object.assign(pin.node.style,{
      background:active?palette.searchPinActive:palette.searchPin,
      borderColor:active?palette.searchPinActiveRim:palette.searchPinRim,
      color:palette.searchPinText,opacity:active?'1':pin.opacity,zIndex:hover?'6':active?'5':'4',
      boxShadow:active?'0 0 0 2px '+palette.searchPinActive+', 0 2px 8px rgba(0,0,0,.28)':'0 0 0 1px '+palette.searchPin,
    });
  }
  function setHoveredSearchEntity(id) {
    const previous=hoveredSearchId;
    hoveredSearchId=searchNodes.has(id)?id:null;
    if (previous===hoveredSearchId) return;
    paintSearchNode(previous); paintSearchNode(hoveredSearchId);
  }
  function markers() {
    sourceLayoutDirty=true;
    reportPinHover();
    searchNodes.clear();
    const numbers=new Map(results.map((entity,index)=>[entity.id,index+1]));
    pins = []; marks.replaceChildren();
    if (picking && pickRef) {
      const refXy = positionOnSheet(pickRef.coordinates, sheet);
      if (refXy) {
        const ring = doc.createElement('div');
        ring.className = 'lj-board-pick-ref';
        ring.setAttribute('aria-hidden', 'true');
        Object.assign(ring.style, {
          position: 'absolute', transform: 'translate(-50%,-50%)', borderRadius: '50%',
          border: '2px dashed rgba(27,92,158,.62)', background: 'rgba(27,92,158,.10)',
          boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.45)', pointerEvents: 'none', zIndex: '0',
        });
        pins.push({ node: ring, xy: refXy, isRefRing: true });
        marks.append(ring);
      }
    }
    const all = new Map([...catalog.mapPlaces(),...results,...(selected?[selected]:[])].map(e=>[e.id,e]));
    if (picking && picked) all.set('@pick',{id:'@pick',name:'所选位置',coordinates:picked});
    const hasFocusedStage = Boolean(selected?.id && !picking);
    for (const entity of all.values()) {
      if (hidden.has(entity.id)) continue;
      if (entity.id !== '@pick' && !isMapPointVisible(entity,pointVisibility,typeIndex)) continue;
      const xy = positionOnSheet(entity.coordinates,sheet);
      if (!xy) continue;
      const node = doc.createElement('button'), active = entity.id === selected?.id || entity.id === '@pick';
      node.type='button'; node.className='lj-board-marker'; node.title=node.ariaLabel=entity.name;
      Object.assign(node.style,{position:'absolute',transform:'translate(-50%,-50%)',height:active?'16px':'11px',width:active?'16px':'11px',padding:'0',minWidth:'0',border:'2px solid white',borderRadius:'50%',background:active?'#bb442b':'#23695b',boxShadow:active?'0 0 0 1.5px #bb442b, 0 2px 8px rgba(0,0,0,.28)':'0 0 0 1px #304b4a',zIndex:active?'3':'1',pointerEvents:picking?'none':'auto'});
      const favorite=favoriteMarks.has(entity.id), content=contentMarks.has(entity.id)||(entity.exclusiveEntries?.length && hasContent?.(entity));
      node.style.opacity=readingFilter && !active && !content ? '.24' : (hasFocusedStage && !active ? '.76' : '1');
      node.innerHTML=placeMarkIcon(favorite,content);
      const number=numbers.get(entity.id);
      if (number) {
        node.dataset.searchNumber=String(number);
        node.prepend(String(number));
        Object.assign(node.style,{width:'24px',height:'24px',font:'bold 12px/1 sans-serif',textAlign:'center'});
        searchNodes.set(entity.id,{node,opacity:node.style.opacity});
        paintSearchNode(entity.id);
        node.onpointerenter=event=>{if(event.pointerType!=='touch')reportPinHover(entity.id);};
        node.onpointerleave=node.onblur=()=>reportPinHover();
        node.onfocus=()=>reportPinHover(entity.id);
      } else if (pointSpatialType(entity,typeIndex)) {
        const icon=doc.createElement('canvas');
        icon.width=icon.height=32;
        icon.dataset.pointIcon=mapPointIconId(entity,typeIndex);
        icon.setAttribute('aria-hidden','true');
        const context=icon.getContext?.('2d');
        const stamp=spatialBadgeGraphic(icon.dataset.pointIcon);
        if (context) drawMapPointIcon(context,icon.dataset.pointIcon,16,16,stamp?32:28,'#fff');
        Object.assign(node.style,{width:active?'24px':'20px',height:active?'24px':'20px'});
        if (stamp) node.style.background=stamp.ink;
        Object.assign(icon.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none'});
        node.prepend(icon);
      }
      if(favorite||content)node.setAttribute('aria-label',entity.name+'，'+[favorite?'收藏':'',content?'有稿':''].filter(Boolean).join('，'));
      node.onclick = () => number ? onSelect?.(entity,{searchResult:true}) : onSelect?.(entity);
      node.ondblclick = () => onAppend?.(entity);
      pins.push({node,xy,number}); marks.append(node);
    }
    schedule();
  }
  function fail(message) { error.textContent = message+' · '+(sheet.name||board.name); error.hidden=false; }
  function clearLayers() {
    base?.destroy?.();
    if (raster) raster.onload = raster.onerror = null;
    base = raster = null; alignWhenLoaded=null; artwork.replaceChildren();
  }
  let geographyIdle, geographyReleased = false;
  function setGeographyVisible(visible) {
    if (!isModernBoardSheet(sheet)) return;
    if (visible) {
      clearTimeout(geographyIdle);
      geographyIdle = null;
      if (geographyReleased) {
        geographyReleased = false;
        void loadVector(sheet, null, ++revision);
      }
    } else if (!geographyIdle && !geographyReleased && (win.top?.innerWidth || win.innerWidth) <= 768) {
      geographyIdle = setTimeout(() => {
        geographyIdle = null;
        if (!isModernBoardSheet(sheet)) return;
        ++revision;
        clearLayers();
        releaseModernGeography(baseUrl);
        geographyReleased = true;
      }, 1500);
    }
  }
  function sheetReady() {
    alignWhenLoaded?.(); alignWhenLoaded=null;
    render(); changed();
  }
  async function loadVector(current, url, ticket) {
    // LJ-BOARD-SHARED-BOUNDARY: each sheet mounts one geographic drawing in its original frame.
    const modern = isModernBoardSheet(current);
    let next;
    try {
      if (current.japanLandBounds) {
        const {createJapanReferenceLayer} = await import('./japan-land-seams.js');
        next = await createJapanReferenceLayer({sheet:current,document:doc});
      } else {
        next = modern
          ? await createModernBoardLayer({sheet:current, baseUrl, document:doc})
          : await createBoardVectorLayer({sheet:current, url, document:doc});
      }
    } catch {
      if (ticket === revision) fail('未能载入本板块底图');
      return;
    }
    if (ticket !== revision) { next.destroy?.(); return; }
    base = next;
    if (!modern) dimensions = [base.width,base.height];
    base.element.classList.add('lj-board-vector-layer');
    artwork.append(base.element);
    sheetReady();
  }
  function show(id,deferView=false) {
    const next = sheets.find(s=>sheetId(s)===id);
    if (!next) return;
    castFlights.cancel();
    clearTimeout(geographyIdle); geographyIdle = null; geographyReleased = false;
    const ticket = ++revision;
    castMinZoom=.6;
    clearLayers(); sheet=next; zoom=1; center=[.5,.5]; legacyOffset=null; picked=null; error.hidden=true;
    dimensions = [sheet.geoReference?.width||1000,sheet.geoReference?.height||700];
    const path = sheet.path, url = path && new URL(path.startsWith('data/')?path:'data/boards/'+board.id+'/'+path,baseUrl).href;
    const builtIn = !sheet.image && path?.startsWith('data/boards/');
    source.hidden = !builtIn;
    if (builtIn) {
      const modern = isModernBoardSheet(sheet);
      source.href = url; source.title = '在新窗口查看原图与图源';
      source.textContent = modern ? '© OSM · Overture · Natural Earth｜原图' : '查看历史原图';
      void loadVector(sheet,url,ticket);
    } else if (sheet.japanLandBounds) {
      void loadVector(sheet,null,ticket);
    } else if (sheet.image || url) {
      const img = raster = doc.createElement('img');
      img.alt = sheet.name||board.name; img.draggable=false;
      Object.assign(img.style,{position:'absolute',display:'block',maxWidth:'none',maxHeight:'none',pointerEvents:'none'});
      img.onload = () => { if (ticket!==revision) return; dimensions=[img.naturalWidth,img.naturalHeight]; sheetReady(); };
      img.onerror = () => fail('未能载入本板块底图');
      artwork.append(img); img.src=sheet.image||url;
    }
    if (!deferView) { markers(); changed(); }
  }
  function magnify(factor, point) {
    castFlights.cancel();
    const f=frame(), [x,y]=point||[f.width/2,f.height/2];
    const anchorX=(x-f.left)/f.sheetWidth, anchorY=(y-f.top)/f.sheetHeight;
    const next=limitZoom(zoom*factor,castMinZoom), ratio=next/zoom;
    center=[anchorX-(x-f.width/2)/(f.sheetWidth*ratio),anchorY-(y-f.height/2)/(f.sheetHeight*ratio)];
    zoom=next; legacyOffset=null; schedule(); changed(true);
  }
  function focus(x,y,pointViewportRatio,isCurrent) {
    castFlights.cancel();
    center=[x,y]; legacyOffset=null; alignWhenLoaded=null;
    if (Number.isFinite(pointViewportRatio)) {
      const camera=center;
      const align=()=>{
        if (center!==camera || !layoutActive || !isCurrent()) return;
        const f=frame();
        camera[0]=x+(.5-pointViewportRatio)*f.width/f.sheetWidth;
      };
      align();
      if (!base && (raster ? !raster.naturalWidth : sheet.path || sheet.japanLandBounds)) alignWhenLoaded=align;
    }
    schedule(); changed();
  }
  function locate(entity,{pointViewportRatio,isCurrent=()=>true,select=true}={}) {
    if (!isCurrent()) return;
    castMinZoom=.6;
    let xy=positionOnSheet(entity?.coordinates,sheet);
    if (!xy) {
      const other=sheets.find(s=>positionOnSheet(entity?.coordinates,s));
      if (!other) return;
      show(sheetId(other),true); xy=positionOnSheet(entity.coordinates,other);
    }
    if (select) selected=entity;
    zoom=Math.max(1.5,zoom); markers(); focus(...xy,pointViewportRatio,isCurrent);
  }
  function pointer(e) {
    const r=layer.getBoundingClientRect();
    return [(e.clientX-r.left)*layer.clientWidth/r.width,(e.clientY-r.top)*layer.clientHeight/r.height];
  }
  layer.onpointerdown = e => {
    if (e.button!==0 || gesture || e.target.closest('button,a')) return;
    castFlights.cancel();
    const f=frame(), [x,y]=pointer(e);
    settleCenter(f); gesture={id:e.pointerId,x,y,clientX:e.clientX,clientY:e.clientY,rosterTap:isCastRosterOpen?.(),center:[...center],drag:false};
    layer.setPointerCapture(e.pointerId);
  };
  layer.onpointermove = e => {
    if (gesture?.id!==e.pointerId) return;
    const [x,y]=pointer(e), mx=x-gesture.x, my=y-gesture.y;
    if (gesture.rosterTap ? Math.hypot(e.clientX-gesture.clientX,e.clientY-gesture.clientY)>6 : Math.hypot(mx,my)>4) gesture.drag=true;
    if (gesture.drag) {
      const f=frame(); center=[gesture.center[0]-mx/f.sheetWidth,gesture.center[1]-my/f.sheetHeight];
      schedule();
    }
  };
  layer.onpointerup = e => {
    if (gesture?.id!==e.pointerId) return;
    const start=gesture; gesture=null;
    const [x,y]=pointer(e);
    const moved=start.rosterTap ? Math.hypot(e.clientX-start.clientX,e.clientY-start.clientY)>6 : Math.hypot(x-start.x,y-start.y)>4;
    if (start.drag || moved) { changed(true); return; }
    if (!picking) {
      // Pointer capture retargets the release to the layer even over a marker or source link.
      const releasedOn=doc.elementFromPoint(e.clientX,e.clientY);
      if (releasedOn && layer.contains(releasedOn) && !releasedOn.closest('button,a')) onEmptyClick?.();
      return;
    }
    const f=frame(), point=coordinatesInSheet((x-f.left)/f.sheetWidth,(y-f.top)/f.sheetHeight,sheet);
    if (point) { picked=point; markers(); onPickPosition?.(point); }
  };
  layer.onpointercancel = () => { gesture=null; };
  layer.addEventListener('wheel', e => { e.preventDefault(); magnify(e.deltaY>0?.85:1.18,pointer(e)); },{passive:false});
  const resize=new win.ResizeObserver(()=>{sourceLayoutDirty=true;schedule();});
  resize.observe(surface); resize.observe(layer);
  if (interactionViewport) resize.observe(interactionViewport);
  show(sheetId(sheet));
  async function fitCastEntities(entities,{animate=true,isCurrent=()=>true}={}) {
    if (!layoutActive || !isCurrent()) return false;
    const onSheet = value => entities.map(row=>positionOnSheet(row?.coordinates,value)).filter(Boolean);
    let chosen=sheet, points=onSheet(sheet);
    for (const other of sheets) {
      if (points.length===entities.length) break;
      if (other===sheet) continue;
      const candidates=onSheet(other);
      if (candidates.length>points.length) { chosen=other; points=candidates; }
    }
    if (!points.length) return false;
    if (chosen!==sheet) show(sheetId(chosen));
    const current=castFlights.begin(()=>layoutActive && chosen===sheet && isCurrent());
    alignWhenLoaded=null;
    const start=frame(); settleCenter(start);
    function destination() {
      const f=frame(), baseWidth=f.sheetWidth/zoom, baseHeight=f.sheetHeight/zoom;
      const target=fitCastCamera(points.map(([x,y])=>[x*baseWidth,y*baseHeight]),f.width,f.height,
        getCastFrame || getLivingAreaFrame,2.9,maximumZoom);
      if (!target) return null;
      return {center:[target.center[0]/baseWidth,target.center[1]/baseHeight],scale:target.scale};
    }
    const target=destination();
    if (!target) return false;
    function apply(view) { zoom=view.scale; castMinZoom=Math.min(.6,zoom); center=view.center; legacyOffset=null; schedule(); }
    const finished=await castFlights.move({center:[...center],scale:zoom},target,
      animate && !win.matchMedia?.('(prefers-reduced-motion: reduce)').matches,current,apply);
    if (!finished || !current()) return false;
    // A custom image can report its natural aspect ratio after the button was clicked.
    const align=()=>{ if(current()) {const view=destination();if(view)apply(view);} };
    align();
    if (!base && (raster ? !raster.naturalWidth : sheet.path || sheet.japanLandBounds)) alignWhenLoaded=align;
    changed(); return {total:entities.length,located:points.length};
  }
  return {
    getView:view,
    fitCastEntities,cancelCastFlight:castFlights.cancel,castOverlayHost:()=>layer,getCameraFrame:castFrames.get,
    canLocateCast:entity=>sheets.some(s=>positionOnSheet(entity?.coordinates,s)),
    projectEntity(entity) {
      const drawn=castFrames.get();
      return drawn?.key==='board:'+board.id+':'+sheetId(sheet) ? projectToCamera(positionOnSheet(entity?.coordinates,sheet),drawn) : null;
    },
    paintLayout({measure=false}={}) {
      if (!measure || !layoutActive) return;
      sourceLayoutDirty=true;
      win.cancelAnimationFrame(frameId);
      frameId=0;
      render();
    },
    setPlaceMarks({favoriteIds,bodyIds,hasContent:effectiveContent}){favoriteMarks=new Set(favoriteIds);contentMarks=new Set(bodyIds);hasContent=effectiveContent;markers();},
    setReadingFilter(value){if(readingFilter!==value){readingFilter=value;markers();}},
    setGeographyVisible,
    suspendLayout(){reportPinHover();setHoveredSearchEntity(null);setGeographyVisible(false);castFlights.cancel();layoutActive=false;resize.disconnect();win.cancelAnimationFrame(frameId);frameId=0;},
    activateLayout(){layoutActive=true;resize.observe(surface);resize.observe(layer);if(interactionViewport)resize.observe(interactionViewport);schedule();},
    setView(v) {
      castFlights.cancel();
      if (v.mapId && v.mapId!==sheetId(sheet)) show(v.mapId);
      castMinZoom=Number.isFinite(v.castMinZoom) && v.castMinZoom>0 ? Math.min(.6,v.castMinZoom) : .6;
      zoom=limitZoom(v.zoom||1,castMinZoom);
      if (Number.isFinite(v.centerX) && Number.isFinite(v.centerY)) { center=[v.centerX,v.centerY]; legacyOffset=null; }
      else legacyOffset=[v.dx||0,v.dy||0];
      schedule(); changed();
    },
    showSheet:show,locate,hasAnchor:e=>sheets.some(s=>positionOnSheet(e?.coordinates,s)),getSearchBounds:()=>null,
    getPointVisibility:()=>pointVisibility,setHoveredSearchEntity,
    refreshSearchPins:schedule,
    fit(){castMinZoom=.6;zoom=1;focus(.5,.5);},zoom:dir=>magnify(dir>0?1.5:1/1.5),
    syncSelection(e){selected=e;markers();},
    hasSearchResults:()=>results.length>0,
    setSearchResults(items,pageKey=''){
      if(!items?.length && !results.length)return {total:0,located:0};
      if(pageKey!==searchPage || !items?.some(item=>item.id===hoveredSearchId))hoveredSearchId=null;
      searchPage=pageKey;
      results=items||[];markers();
      return {total:results.length,located:searchNodes.size};
    },
    fitSearchResults(){
      const points=results.map(e=>positionOnSheet(e.coordinates,sheet)).filter(Boolean);
      if (!points.length) return;
      const xs=points.map(p=>p[0]), ys=points.map(p=>p[1]);
      zoom=Math.min(8,.8/Math.max(.01,Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys)));
      focus((Math.max(...xs)+Math.min(...xs))/2,(Math.max(...ys)+Math.min(...ys))/2);
    },
    setHiddenPlaces(ids){hidden=new Set(ids||[]);markers();},
    setPositionPick(active,candidate,referenceEntity=null){picking=active;picked=candidate;pickRef=active?referenceEntity:null;layer.style.cursor=active?'crosshair':'grab';markers();},
    setRegion(){},setMode(){},setTheme(value){
      const next=mapPalette(value);
      if (next===palette) return;
      palette=next; searchNodes.forEach((_,id)=>paintSearchNode(id));
    },setPointVisibility(value,index){
      const next=normalizeMapPointVisibility(value,index), key=JSON.stringify(next);
      if (key===visibilityKey && index===typeIndex) return;
      typeIndex=index; pointVisibility=next; visibilityKey=key; markers();
    },setRoute(){},releaseLivingFocus(){},
    destroy(){reportPinHover();searchNodes.clear();clearTimeout(geographyIdle);if(isModernBoardSheet(sheet))releaseModernGeography(baseUrl);castFlights.cancel();layoutActive=false;++revision;resize.disconnect();win.cancelAnimationFrame(frameId);clearLayers();layer.remove();}
  };
}

// LJ-R28-BOARD-SOURCE: keep the attribution in the nearest clear part of the visible map.
export function boardSourcePosition(width,height,linkWidth,linkHeight,blocks) {
  const rightEdge=width-4,bottomEdge=height-2;
  const rights=[rightEdge,...blocks.map(r=>r.left-4)];
  const bottoms=[bottomEdge,...blocks.map(r=>r.top-4)];
  let best=null,bestDistance=Infinity;
  for(const right of rights)for(const bottom of bottoms) {
    const left=right-linkWidth,top=bottom-linkHeight;
    if(left<2 || top<2 || right>rightEdge || bottom>bottomEdge)continue;
    const distance=(rightEdge-right)**2+(bottomEdge-bottom)**2;
    if(distance>=bestDistance || blocks.some(r=>left<r.right&&right>r.left&&top<r.bottom&&bottom>r.top))continue;
    best={right,bottom};bestDistance=distance;
  }
  return best;
}
