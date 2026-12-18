import {esc} from './dom.js';
import {playerAdultVisibility} from '../src/player-adult-visibility.js';
import {pointTypeIndex} from '../src/metro-point-categories.js';
import {createMapRenderer} from '../src/map-renderer.js';
import {projectCoordinates} from '../src/catalog.js';
import {pathSegments,pointInSegments} from '../src/map-levels.js';
import {railBends} from '../src/rail-line-edits.js';
import {nextStop} from '../src/rail-line-drafts.js';
import {stationWriter,railStationTypes} from './rail-station-create.js';

const location = ([longitude,latitude])=>({longitude,latitude});
const pointOf = station => station && Number.isFinite(station.longitude) && Number.isFinite(station.latitude)
  ? [station.longitude,station.latitude] : null;
const cmd = (id,label,attrs='')=>`<button type="button" data-rail-tool="${id}" ${attrs}>${esc(label)}</button>`;

export async function railMapRegion(catalog,initial,markers) {
  if (!markers.length) return initial;
  const choices=catalog.regions().filter(row=>row.available!==false);
  let land;
  const projection=catalog.projection(), rings=new Map(), codes=new Set();
  for (const {point,placeId} of markers) {
    const station=placeId && catalog.get(placeId);
    if (station?.regionCode && station.regionCode!=='00' && !station.userCreated && !station.personalEdited) {
      codes.add(station.regionCode);
      continue;
    }
    const xy=projectCoordinates(location(point),projection);
    if (!xy) continue;
    const [x,y]=xy;
    land ||= await catalog.landOverview();
    const hits=land.filter(row=>{
      const [w,n,e,s]=row.b;
      if (x<w || x>e || y<n || y>s) return false;
      if (!rings.has(row)) rings.set(row,pathSegments(row.d));
      return pointInSegments(x,y,rings.get(row));
    });
    if (hits.length===1) codes.add(hits[0].code);
    else if (station?.regionCode && station.regionCode!=='00' && !station.userCreated) codes.add(station.regionCode);
  }
  if (!codes.size) return initial;
  const matches=row=>[...codes].every(code=>row.code===code || row.regionCodes?.includes(code));
  return choices.find(row=>row.code===initial && matches(row))?.code ||
    choices.find(row=>row.regionCodes?.length && matches(row))?.code ||
    choices.find(matches)?.code || choices.find(row=>row.code==='00')?.code || initial;
}

export function railScene(model,sheet,segment=null,turns=null) {
  const {id,stops}=sheet, paths=[], pins=new Map();
  function station(key,endpoint) {
    const s=stops.get(key), point=pointOf(s);
    if (!point) return;
    const previous=pins.get(key);
    if (!previous || endpoint) pins.set(key,{point,placeId:s.placeId,label:s.label || key,endpoint});
  }
  function path(section,a,b) {
    const value=model.leg(id,section,a,b,stops);
    if (value.points.length>1) paths.push(value.points);
  }
  if (segment) {
    const [a,b]=segment;
    station(a,true); station(b,true);
    const section=sheet.sections[sheet.selected];
    if (turns?.length) paths.push([pointOf(stops.get(a)),...turns,pointOf(stops.get(b))]);
    else path(turns ? {...section,bends:undefined} : section,a,b);
  } else {
    for (const s of sheet.sections) for (const [i,a] of s.stops.entries()) {
      const b=nextStop(s,i);
      station(a,i===0 || !b);
      if (b) path(s,a,b);
    }
  }
  const markers=[...pins.values()].sort((a,b)=>Number(b.endpoint)-Number(a.endpoint));
  return {paths,markers};
}

// One camera transform for the paper, the stations and the route. No trip endpoints are changed.
function routeInk(layer,catalog,night) {
  const ctx=layer.getContext('2d');
  const ink=night?'#83d9ff':'#07529c',halo=night?'#102134':'#ffffff';
  const accent=night?'#ffbf7b':'#b84013';
  let frame, path, pins=[], turns=[], candidate;
  function redraw(camera=frame) {
    if (!camera || !path) return;
    frame=camera;
    const {width,height,scaleX,scaleY,offsetX,offsetY}=frame;
    const ratio=Math.min(window.devicePixelRatio||1,2);
    const w=Math.round(width*ratio),h=Math.round(height*ratio);
    if (layer.width!==w) layer.width=w;
    if (layer.height!==h) layer.height=h;
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.clearRect(0,0,width,height);
    ctx.lineJoin='round'; ctx.lineCap='round';
    ctx.save();ctx.translate(offsetX,offsetY);ctx.scale(scaleX,scaleY);
    for (const [color,size] of [[halo,7],[ink,3.5]]) {
      ctx.lineWidth=size/scaleX;
      ctx.strokeStyle=color;
      ctx.stroke(path);
    }
    ctx.restore();
    const screen=([x,y])=>[x*scaleX+offsetX,y*scaleY+offsetY];
    const circle=(x,y,r,fill,border,lw=2)=>{
      ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);
      ctx.fillStyle=fill;ctx.fill();ctx.lineWidth=lw;ctx.strokeStyle=border;ctx.stroke();
    };
    const labels=[];
    ctx.font='600 13px system-ui, sans-serif';
    ctx.textBaseline='middle';
    for (const {point,label,endpoint} of pins) {
      const [x,y]=screen(point);
      if (x < -6 || x>width+6 || y < -6 || y>height+6) continue;
      circle(x,y,endpoint?6:4,halo,ink,endpoint?3:2);
      const len=Math.min(ctx.measureText(label).width,Math.max(50,Math.min(176,width-28)));
      const right=y>height-155 ? 54 : 4;
      const left=Math.max(4,Math.min(x-len/2,width-len-right));
      const cy=[y-21,y+21].find(mid=>mid>10 && mid<height-10 &&
        !labels.some(p=>Math.abs(p.mid-mid)<21 && left<p.right+6 && left+len+6>p.left));
      if (!cy) continue;
      labels.push({left,mid:cy,right:left+len});
      ctx.strokeStyle=halo;ctx.lineWidth=4;ctx.strokeText(label,left,cy,len);
      ctx.fillStyle=ink;ctx.fillText(label,left,cy,len);
    }
    for (const point of turns) {
      const [x,y]=screen(point);
      circle(x,y,5,accent,halo);
    }
    if (candidate) {
      const [x,y]=screen(candidate);
      circle(x,y,7,halo,accent,3);
      circle(x,y,2,accent,accent);
    }
  }
  function update(lines,stations,bends,position,camera) {
    const projection=catalog.projection();
    const project=p=>projectCoordinates(location(p),projection);
    path=new Path2D();
    for (const line of lines) {
      let start=true;
      for (const p of line) {
        const point=project(p);
        if (!point) { start=true; continue; }
        if (start) path.moveTo(...point); else path.lineTo(...point);
        start=false;
      }
    }
    pins=stations.map(s=>({...s,point:project(s.point)})).filter(s=>s.point);
    turns=bends.map(project).filter(Boolean);
    candidate=position && project(position);
    redraw(camera);
  }
  return {redraw,update};
}

export function openRailMap({ui,dialog,sheet,model,mode,segment,existing,term='',view,regionOptions,done,saved=false}) {
  const catalog=ui.bridge.catalog;
  const station=mode==='station', drawing=mode==='draw', viewing=mode==='view';
  const scene=railScene(model,sheet,segment);
  const section=sheet.sections[sheet.selected];
  const [a,b]=segment || [];
  const nameOf=key=>sheet.stops.get(key)?.label || key;
  const title=station ? (existing?'补车站落点':'地图建站') : drawing?'画走向':saved?'线路已保存':'查看线路';
  const lineName=sheet.name.trim() || '未命名线路';
  const caption=drawing ? nameOf(a)+' → '+nameOf(b) : lineName;
  const types=station && !existing ? railStationTypes(ui.engine.data) : [];
  const stationForm=existing ? `<strong>${esc(existing.name)}<small> · ${esc(existing.id)}</small></strong>` :
    `<label><span>站名</span><input data-rail-station-name placeholder="输入新站站名" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" value="${esc(term)}"></label>`+
    `<label><span>分类</span><select data-rail-station-type>${types.map(t=>`<option value="${esc(t.id)}" ${t.id==='IN_C000347'?'selected':''}>${esc(t.name)}</option>`).join('')}</select></label>`;
  const stage=document.createElement('section');
  stage.className='lj-rail-stage';
  stage.dataset.railStage=mode;
  stage.innerHTML=`<header><div class="lj-rail-heading"><span>${esc(title)}</span><b>${esc(caption)}</b></div>`+
    `<select aria-label="切换底图地区" data-rail-region>${regionOptions()}</select>`+
    cmd('cancel',viewing?'关闭':'取消')+'</header>'+
    `<div class="lj-rail-plan"><div class="lj-rail-base"></div><canvas class="lj-rail-ink" aria-hidden="true"></canvas>`+
    `<div class="lj-rail-zoom">${cmd('in','＋','aria-label="放大线路地图"')}${cmd('out','−','aria-label="缩小线路地图"')}${cmd('fit',station?'复位':drawing?'全段':'全线')}</div></div>`+
    `<div class="lj-rail-map-actions"><div role="status" aria-live="polite">正在打开地图…</div>`+
    (station ? `<div class="lj-rail-station-fields">${stationForm}${cmd('apply',existing?'补点并加入':'保存车站并加入','disabled')}</div>` :
      drawing ? `<div>${cmd('undo','撤一步','disabled')}${cmd('reset','自动连线','disabled')}${cmd('apply','用此走向','disabled')}</div>` :
      `<div>${cmd('list','线路管理')}${cmd('edit',saved?'继续编辑':'返回编辑')}</div>`)+'</div>';
  const get=q=>stage.querySelector(q);
  const tool=k=>get('[data-rail-tool="'+k+'"]');
  const tip=message=>{get('[role=status]').textContent=message;};
  const stageMap=get('.lj-rail-base');
  const selector=get('[data-rail-region]');
  const focusBefore=document.activeElement;
  dialog.classList.add('is-rail-map');
  dialog.setAttribute('aria-label',title);
  dialog.append(stage);
  const night=document.body.dataset.theme==='night';
  const overlay=routeInk(get('.lj-rail-ink'),catalog,night);
  const writer=station ? stationWriter(ui.bridge,existing) : null;
  const manual=drawing ? railBends(section,a,b) : [];
  let points=manual;
  let candidate=null,ready=false,busy=false,closed=false,switched=false;
  const undo=[];
  const scope='rail-line-map-'+ui.layout;
  const renderer=createMapRenderer(stageMap,{
    catalog,viewportScope:scope,
    getCastFrame:(_x,_y,w,h)=>({x:(w-48)/2,y:h/2,width:w-48,height:h}),
    onCameraFrame:overlay.redraw,
    onPickPosition(p) {
      renderer.setPositionPick(true);
      if (!ready || closed || busy || viewing) return;
      const next=[p.longitude,p.latitude];
      if (drawing) change([...points,next]);
      else {candidate=next;update();}
    },
    onError:err=>tip(err.message || '底图读取失败'),
  });
  renderer.setTheme(night?'night':'day');
  const baseCanvas=stageMap.querySelector('canvas');
  baseCanvas.setAttribute('aria-label',viewing?'线路预览地图，可拖动和缩放':drawing?'点击地图依次添加转弯点':'点击地图选择车站位置');
  function paths() {
    if (drawing) return railScene(model,sheet,segment,points).paths;
    if (station && candidate && section.stops.length) {
      const prev=pointOf(sheet.stops.get(section.stops.at(-1)));
      if (prev) return [...scene.paths,[prev,candidate]];
    }
    return scene.paths;
  }
  function change(next) {
    undo.push(points);
    points=next;
    update();
  }
  function update() {
    if (closed) return;
    overlay.update(paths(),scene.markers,points,candidate,renderer.getCameraFrame());
    if (station) {
      tip(candidate ? '已落点，再点地图可移动。保存后车站独立保留。' : '点击地图选择车站位置，可拖动和缩放。');
      tool('apply').disabled=!ready || !candidate || busy;
    } else if (drawing) {
      tip(points.length ? '已标 '+points.length+' 个转弯点，可继续点图或撤回。' : '从前站往后站依次点转弯处，途中不停靠。');
      tool('undo').disabled=!undo.length && !points.length;
      tool('reset').disabled=!points.length;
      tool('apply').disabled=!ready;
    } else {
      tip(scene.markers.length+' 站'+(sheet.sections.length>1?' · '+sheet.sections.length+' 个站段':'')+' · 可拖动和缩放');
    }
  }
  async function fit() {
    const all=paths().flat().concat(scene.markers.map(marker=>marker.point));
    if (candidate) all.push(candidate);
    if (!all.length) {renderer.fit();return;}
    let loX=Infinity,loY=Infinity,hiX=-Infinity,hiY=-Infinity;
    for (const [x,y] of all) {loX=Math.min(loX,x);loY=Math.min(loY,y);hiX=Math.max(hiX,x);hiY=Math.max(hiY,y);}
    const bounds=[[loX,loY],[hiX,hiY]].map(p=>({coordinates:location(p)}));
    await renderer.fitCastEntities(bounds,{animate:false,isCurrent:()=>!closed});
  }
  async function load(region) {
    ready=false;
    selector.disabled=true;
    try {
      if (!region) {
        const icons=ui.bridge.store.read().extensionUi?.mapPointVisibility;
        await renderer.setPointVisibility(playerAdultVisibility(ui).mapVisibility(icons),pointTypeIndex(ui.engine.data));
      }
      const code=region || (view.continueHere ? view.regionCode :
        await railMapRegion(catalog,view.regionCode,scene.markers));
      if (closed) return;
      if (code!==view.originalRegion) switched=true;
      if (!region && code===view.regionCode && view.center) {
        const {center,scale,detail,castExtent}=view;
        await renderer.setView({regionCode:code,center,scale,detail,castExtent,mode:'detail'});
      } else await renderer.setRegion(code);
      if (closed) return;
      selector.value=code;
      renderer.setPositionPick(true);
      if (viewing) baseCanvas.style.cursor='grab';
      renderer.paintLayout({measure:true});
      if (!region && (!station || (!view.continueHere && scene.markers.length))) await fit();
      if (closed) return;
      ready=true;
      update();
    } catch (error) { if (!closed) tip(error.message || '底图读取失败，请切换地区。'); }
    finally {selector.disabled=false;}
  }
  async function finish(result={}) {
    if (closed) return;
    closed=true;
    const last=renderer.getView();
    renderer.destroy();
    catalog.cancelViewport?.(scope);
    if (switched || view.regionCode!==view.originalRegion) {
      try { await catalog.loadRegion(view.originalRegion); }
      catch (error) {ui.notify(error.message,'error');}
    }
    stage.remove();
    dialog.classList.remove('is-rail-map');
    dialog.setAttribute('aria-label','电车线编辑');
    if (focusBefore?.isConnected) focusBefore.focus({preventScroll:true});
    await done({...result,...(station && ready ? {view:last} : {})});
  }
  async function apply() {
    if (!ready || busy || closed) return;
    if (drawing) return finish({points});
    if (!candidate || !station) return;
    busy=true;
    tool('apply').disabled=true;
    tip('正在保存车站…');
    try {
      const stop=await writer({name:get('[data-rail-station-name]')?.value,typeId:get('[data-rail-station-type]')?.value,coordinates:location(candidate)});
      await finish({stop});
    } catch (e) {
      tip(e.message);
      tool('apply').disabled=false;
    } finally { busy=false; }
  }
  const cancel=()=>busy ? false : finish({cancel:true});
  stage.addEventListener('click',event=>{
    const action=event.target.closest('[data-rail-tool]')?.dataset.railTool;
    if (!action || busy || closed) return;
    if (action==='cancel' || action==='edit' || action==='list') {
      void finish({cancel:action==='cancel',list:action==='list'});return;
    }
    if (!ready) return;
    if (action==='in' || action==='out') renderer.zoom(action==='in'?1:-1);
    if (action==='fit') void fit().catch(e=>tip(e.message));
    if (action==='undo') {points=undo.pop() || points.slice(0,-1);update();}
    if (action==='reset') change([]);
    if (action==='apply') void apply();
  });
  selector.addEventListener('change',()=>{void load(selector.value);});
  void load();
  tool('cancel').focus({preventScroll:true});
  return {cancel};
}
