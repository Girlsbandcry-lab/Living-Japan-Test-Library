/* node scripts/audit-capital-paint.cjs before|after [output directory].
   Run on the 8964 installation using desktop Chrome and Playwright.
   Screens contain the full application viewport. Probes exist only in an isolated browser context. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const root = path.resolve(__dirname,'..');
const baseline = process.env.LJ_PAINT_BASELINE_REF || 'aabdfdf05a7e1241df4cade71fed542136b83e79';
const phase = process.argv[2];
const matrixLayout=process.argv.find(arg=>arg.startsWith('--matrix='))?.split('=')[1];
if (!['before','after','report'].includes(phase)) throw Error('Pass before, after, or report.');
const out = path.resolve(process.argv[3] || path.join(root,'docs/轮次交接/assets/round27/P1'));
const host = process.env.LIVING_JAPAN_HOST || 'http://127.0.0.1:8964/';
const scratch = path.resolve(process.env.TEMP || '/tmp','living-japan-round27-paint');
function dependency(name) {
  if (name==='playwright' && process.env.PLAYWRIGHT_MODULE) return require(process.env.PLAYWRIGHT_MODULE);
  try { return require(name); } catch {
    return require(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',name));
  }
}
const label={schem:'动线',map:'舞台',detail:'选材',ultra:'排摸'};
const tokyo=[613.5365,457.1977];
const sha = data => createHash('sha256').update(data).digest('hex');
function instrument(source) {
  if(process.argv.includes('--map-members'))return require('./capital-member-picks.cjs').instrument(source);
  if(process.argv.includes('--view-back'))return require('./capital-view-back.cjs').instrument(source);
  function replace(a,b) {
    if (!source.includes(a)) throw Error('Missing paint marker '+a);
    source=source.replace(a,b);
  }
  let quickControls='';
  if(process.argv.includes('--round29-matrix')){
    replace('gesture.rolledBack=true;', 'gesture.rolledBack=true;window.__r29WheelEvents?.push({reason:"退回上个可读视野",scale,center:[...center]});');
    replace('wheelCeiling=gesture.pointer; return;', 'wheelCeiling=gesture.pointer;window.__r29WheelEvents?.push({reason:"当前位置无可读地标",scale,center:[...center]}); return;');
  }
  if(process.argv.some(a=>a.startsWith('--mode-commit='))){
    const ready='if (dead || epoch !== viewEpoch || region !== code) return;\n      const nextAreas=';
    if(!source.includes(ready)) source=source.replaceAll('\r\n','\n');
    replace(ready,'const gate=window.__switchGate;if(gate&&!gate.started&&gate.mode===sourceMode){gate.started=true;const answer=await gate.promise;if(answer==="fail")throw Error("模拟视口读取失败");} '+ready);
  }
  if(process.argv.some(arg=>arg.startsWith('--quick-pick='))){
    quickControls=`
    window.__quickDetails=(x,y)=>{const v=hit([x,y]);return {id:v?.id||v?.fanLeaf?.id||v?.searchVisual?.entity?.id||null,ids:v?.capitalPickList?.map(r=>r.id)||[],anchor:v?.capitalPickPoint||null};};
    window.__quickPopup=()=>({point:pickState?.point,visible:!!pickLayer});
    window.__quickAnchor=async id=>xy(await catalog.resolve(id));
    window.__quickGroups=()=>capitalClusters.map(c=>({x:(c.rect.left+c.rect.right)/2,y:(c.rect.top+c.rect.bottom)/2,id:c.members[0]?.id}));`;
    const patient='const result = cached?.result || await catalog.viewport';
    replace(patient,'if(window.__quickGate){window.__quickWaiting=true;await window.__quickGate;if(epoch!==viewEpoch)return;} '+patient);
    const blit='ctx.drawImage(surface,x,y,drawnWidth,drawnHeight);';
    replace(blit,blit+' window.__quickBlit={x,y,z:zoom,w:gestureRaster.width,h:gestureRaster.viewportHeight};');
    const pick='const was = drag; touches.delete(event.pointerId);';
    replace(pick,'if(window.__quickInputs){const p=localPoint(event);window.__quickInputs.push({point:p,open:drag?.pickOpen,moved:drag?.moved,blit:gestureRaster?.blit ? {x:gestureRaster.blit.x,y:gestureRaster.blit.y,z:gestureRaster.blit.zoom}:null,raw:window.__quickDetails(...p),time:performance.now()});} '+pick);
  }
  const memberTargets=source.includes('function visibleShopFan(')
    ? 'fanTargets.filter(i=>i.fanDrawer).map(i=>({id:i.fanDrawer.parent?.id,members:i.fanDrawer.members.length,x:(i.left+i.right)/2,y:(i.top+i.bottom)/2}))'
    : 'capitalMarkers.filter(m=>m.named && m.entity.kind==="facility").map(m=>({id:m.entity.id,members:facilityGroups.get(m.entity.id)?.members.length ?? countedAnchors[m.entity.id] ?? m.entity.childCount,x:m.x,y:m.y})).filter(m=>m.members>0)';
  if(process.argv.includes('--panel-proof'))quickControls+=`window.__panelEntity=async id=>{const e=await catalog.resolve(id);return e?{id:e.id,name:e.name,kind:e.kind,xy:xy(e),p:screenPoint(e),childCount:e.childCount}:null;};window.__panelFans=()=>${memberTargets};window.__panelPoints=()=>({groups:capitalClusters.map(c=>({x:(c.rect.left+c.rect.right)/2,y:(c.rect.top+c.rect.bottom)/2}))});window.__panelHit=(x,y)=>{const v=hit([x,y]);return {id:v?.id,kind:v?.kind,group:v?.capitalPickList?.length||0};};`;
  if(process.argv.includes('--panel-touch')){
    replace('function hideCapitalPickList() {','function hideCapitalPickList() { if(pickLayer)window.__sheetTrace?.push({action:"close",t:performance.now(),stack:new Error().stack});');
    replace('function startCapitalPick(state) {','function startCapitalPick(state) {window.__sheetTrace?.push({action:"open",t:performance.now(),kind:state.kind,stack:new Error().stack});');
  }
  const start='function render() {';
  replace(start, start+`
    window.__paintAgain=()=>render();
    window.__inspectView=()=>({view:getView(),ready:readingView===null && pendingRefresh===null,active:layoutActive,
      controls:getPickObstacles(width,height),w:width,h:viewportHeight,frame:capitalViewportFrame(),busy:Boolean(readingView || pendingRefresh!==null || dragPreview || wheelActive),selected:selected?.id || null});
    const probe=window.__paintProbe;
    window.__r27World=(x,y)=>world([x,y]);
    ${quickControls}
    window.__r27Hit=(x,y)=>{const e=hit([x,y]);return e?.id || e?.fanLeaf?.id || null;};
        const tick=performance.now();`);
  if(process.argv.includes('--timing-chain')){
    const m=(key,data='null')=>" globalThis.__r27Chain?.push(['"+key+"',performance.timeOrigin+performance.now(),"+data+"]); ";
    const around=(find,key,data)=>replace(find,m(key,data)+find);
    around('const result = cached?.result || await catalog.viewport','viewport-enter');
    around('const nextAreas=result.contextAreas || [], nextAnchors=result.anchors || [];','catalog-return','[result.entities.length,result.anchors?.length]');
    around('const groupsWanted = cached?.request.mode===sourceMode','groups-enter');
    around('if (breadcrumbReady) await breadcrumbReady;','groups-ready','[groupsWanted?.size,Boolean(breadcrumbReady)]');
    replace('if (breadcrumbReady) await breadcrumbReady;','if (breadcrumbReady) await breadcrumbReady;'+m('breadcrumb-ready'));
    around('await Promise.all(reads);','facility-ipc-wait','[owners.size,reads.length,facilityGroups.size]');
    replace('await Promise.all(reads);','await Promise.all(reads);'+m('facility-ipc-ready'));
    replace('if (catalog.requestFacilityGroup) group = await catalog.requestFacilityGroup', 'if (catalog.requestFacilityGroup && (!globalThis.__r27Chain || ++globalThis.__r27FacilityCalls)) group = await catalog.requestFacilityGroup');
    around(source.includes('endDragPreview(true); schedule();')?'endDragPreview(true); schedule();':'endDragPreview(); schedule();','schedule-final');
  }
  if(process.argv.includes('--typeface')){
    replace('const areaWatermarks = [], adminWatermarks = [];', 'const areaWatermarks = [], adminWatermarks = []; if(measure){measure.type = []; window.__r27Project=project;window.__r27Selected=()=>({xy:selected&&screenPoint(selected),obstacles:getPickObstacles(width,height),ranges:selected && labelHits.filter(x=>x.entity.id===selected.id).map(x=>[x.left,x.top,x.right,x.bottom])});window.__r27Large=(visible.anchors||[]).filter(a=>a.livingAreaRole==="large" && bodyOf(a)).map(a=>({id:a.id,xy:xy(a),name:a.name}));}');
    replace('ctx.fillStyle = label.color; paintSpacedText(label.text', 'if(measure)measure.type.push({group:"watermark",text:label.text,font:ctx.font,alpha:ctx.globalAlpha,color:label.color,spacing:label.spacing});ctx.fillStyle = label.color; paintSpacedText(label.text');
    replace('ctx.fillStyle = label.selected ? pal.accent : label.color; paintSpacedText', 'if(measure){measure.type.push({id:label.entity?.id,group:isLivingArea(label.entity)?"area":label.outlineWidth?"area":roleOf(label.entity||{}),size:label.entity?.livingAreaRole,text:label.text,font:ctx.font,alpha:ctx.globalAlpha,color:label.color,spacing:label.spacing,outline:label.outlineWidth,rect:label.rect,hit:label.entity ? {x:(label.rect.left+label.rect.right)/2,y:(label.rect.top+label.rect.bottom)/2} : null});}ctx.fillStyle = label.selected ? pal.accent : label.color; paintSpacedText');
  }
  if(process.argv.includes('--ink-regression')){
    const shown='if (!showLabel(label)) return;';
    replace(shown,shown+" if(measure && label.entity && String(label.text||'').trim() && label.rect.left>=0 && label.rect.top>=0 && label.rect.right<=width && label.rect.bottom<=viewportHeight)(measure.printed ||= []).push(label.entity.id);");
  }
  const scene=source.match(/function paintCapitalScene\(mapData, points, view, visible(?:, controls)?\) \{/)?.[0]; if(!scene)throw Error('Capital scene missing');
  replace(scene,scene+`
    const a=window.__paintProbe, measure= !visible.streetCheck && a.current;
    if(measure){measure.sceneStart=performance.now(); measure.pointCount=points.length;} if(window.__hidePaint && !visible.streetCheck)return;
    `);
  const frameStart='labelCandidates = []; markerRects = []; searchHits = [];';
  replace(frameStart,frameStart+`
    if(probe){probe.begin(tick,ctx,canvas,center,scale,mode,width,viewportHeight,getPickObstacles(width,height)||[]);}`);
  const drawStart='frameProfiles=map.capitalRailVersion===1';
  replace(drawStart,'if(probe?.current)probe.current.displayStart=performance.now(); '+drawStart);
  const cachedImage=source.match(/ctx\.drawImage\(surface,x,y,(drawnWidth,drawnHeight|width\*zoom,height\*zoom)\);/);
  if(cachedImage) replace(cachedImage[0],'if(window.__rasterSentinel){ctx.fillStyle="#e600bb";ctx.fillRect(x,y,'+cachedImage[1]+');}else '+cachedImage[0]);
  if(source.includes('if (gestureRaster) {'))replace('if (gestureRaster) {','if (gestureRaster) { if(window.__matrix)window.__matrix.previews++;');
  const names='function addNamedIcon(entity, x, y, options, icons, labels, marker) {';
  replace(names,names+' if(measure){measure.named++; if(!options.selected && measure.obstructed(x,y))measure.coveredNamed++; if(!options.selected && (x<0||y<0||x>width||y>viewportHeight))measure.outsideNamed++;}');
  const labels='function addLabel(entity, text, x, y, options = {}, target = baseLabels) {';
  replace(labels,labels+' if(measure){measure.labels++; if(entity && !options.selected && measure.obstructed(x,y))measure.coveredLabels++; if(entity && !options.selected && (x<0||y<0||x>width||y>viewportHeight))measure.outsideLabels++;}');
  const quota='const fixedMarkers = baseMarkers.slice();';
  replace(quota,'if(measure)measure.ordinaryStart=performance.now(); '+quota);
  const distribution=source.includes('const shopFan=visibleShopFan(ordinaryClusters);') ? 'const shopFan=visibleShopFan(ordinaryClusters);' : 'const showLabel=label=>{';
  replace(distribution,'if(measure)measure.paintStart=performance.now(); '+distribution);
  const street='paintCapitalStreets(roads, scale, palette, drawPath);';
  replace(street,'{const t=performance.now();'+street+'if(window.__paintProbe?.current)window.__paintProbe.current.streetMs+=performance.now()-t;}');
  const dotCall=/ctx\.arc\(dot\.x,\s*dot\.y,([^,]+),\s*0,\s*Math\.PI\s*\*\s*2\);/;
  if(!dotCall.test(source)) throw Error('Missing microdot arc');
  source=source.replace(dotCall,(full,radius)=>full+' if(measure)measure.dot(dot.x,dot.y,roleOf(dot.entity)==="station" || Boolean(dot.entity?.railTier),'+radius+',ctx.globalAlpha,dot.entity.id, scale>=18 ? xy(dot.entity).map(v=>Math.floor(v/capitalOrdinaryWorldPitch(scale))).join(\",\") : null,ctx.fillStyle);');
  const leader='const [start,end]=label.leader;';
  if(source.includes(leader)) replace(leader,leader+' if(measure){measure.leaders++;measure.longest=Math.max(measure.longest,Math.hypot(end[0]-start[0],end[1]-start[1]));}');
  const icon='drawCircleIcon(ctx,icon.entity,icon.x,icon.y,icon.radius,pal,color,typeIndex);';
  replace(icon,icon+' if(measure && icon.x>=0 && icon.x<=width && icon.y>=0 && icon.y<=viewportHeight){if(measure.obstructed(icon.x,icon.y))measure.coveredIcons++; else measure.names.push(icon.entity.id);}');
  if(process.argv.includes('--worker-fields'))replace(icon,icon+" if(measure){(measure.members ||= {})[icon.entity.id]={id:icon.entity.id,name:icon.entity.name||icon.entity.n,kind:icon.entity.kind,static:icon.entity.childCount??null,count:countedAnchors[icon.entity.id]??null,tenant:tenantBuildings[icon.entity.id]??null,body:bodyOf(icon.entity),favorite:favoriteOf(icon.entity)};}");
  if(process.argv.includes('--layer-check')){
    const pointStart='const overviewCentres=[...activeRings];';
    replace(pointStart,pointStart+" if(measure){measure.trace={inFrame:points.filter(p=>['01M5I','0F0A9'].includes(p.entity.id)).map(p=>[p.entity.id,p.entity.name,p.x,p.y]),retained:typeof held==='undefined'?[]:[...held.keys()],prior:typeof lastPanLayout!=='undefined'&&lastPanLayout?{center:lastPanLayout.center,mode:lastPanLayout.mode,pan:lastPanLayout.pan}:null,obstacles:controlRects};}");
    replace(icon,icon+" if(measure)(measure.placed ||= []).push([icon.entity.id,icon.x,icon.y]);");
  }
  const ring='const paintRing = ring => {';replace(ring,ring+' if(window.__matrix&&measure)(measure.targets ||= []).push({id:ring.entity.id,x:ring.x,y:ring.y});');
  const pointLabel='if (!showLabel(label)) return;';
  replace(pointLabel,pointLabel+` if(window.__matrix && measure && label.entity?.id && !label.watermark){
    const r=label.rect, id=label.entity.id,p=[(r.left+r.right)/2,(r.top+r.bottom)/2]; if(r.left>=0&&r.top>=0&&r.right<=width&&r.bottom<=viewportHeight && !measure.obstructed(...p))
      (measure.targets ||= []).push({id,name:label.text,x:p[0],y:p[1]});
  }`);
    if(process.argv.includes('--touch-debug') || process.argv.includes('--navigation')){
    const dive='function dive(entity,point) {';
    replace(dive,dive+" window.__r27trace?.push({type:'dive',id:entity?.id,point,scale,stack:new Error().stack.split('\\n').slice(1,3)});");
    const ptr='const pointerEnd = event => {';
    replace(ptr,ptr+" window.__r27trace?.push({type:'end-handler',id:event.pointerId,client:[event.clientX,event.clientY],point:localPoint(event),scale,moved:drag?.moved,start:drag?.start});");
    const chosen='function selectLocal(entity, searchResult = false, openingPickList = false) {';
    replace(chosen,chosen+" window.__r27trace?.push({type:'select-handler',id:entity?.id,scale});");
  }
  const done='paintedView = { center: [...center], scale };';
  replace(done,'if(probe?.current)probe.end(); '+done);
  if (process.argv.some(a=>a.startsWith('--rotation-fonts='))) {
    if (process.argv.includes('--rotation-fonts=before')) replace('if (!resizeAwaitingView) schedule();','schedule();');
    replace('const onFontLoaded = () => {','const onFontLoaded = event => { if (window.__rotation) __rotation.fonts.push({at:performance.now()-__rotation.start,faces:Array.from(event?.fontfaces||[],face=>[face.family,face.weight])});');
    replace(done,'window.__matrix.rotationPaint(canvas,visible.length,resizeAwaitingView); '+done);
  }
  return process.argv.some(arg=>arg.startsWith('--density=')) ? require('./capital-density.cjs').instrument(source) : source;
}
function instrumentWorker(src) {
  if(process.argv.includes('--timing-chain')){
    const p=(key,data='null')=>" globalThis.__r27Chain?.push(['"+key+"',performance.timeOrigin+performance.now(),"+data+"]); ";
    for(const [target,label,data] of [
      ["const result = await run('viewport', code, bounds","worker-request",null],
      ['const {direct,privateLocations,parents,flagsFor,favoriteContainerIds,contentContainerIds,ringSections}=await viewportGeometry','worker-received','[result.entities.length,result.anchors.length]'],
      ['let sliceEnd=performance.now()+8;','geometry-ready','[direct.length,privateLocations.length,parents.length]'],
      ['for (const [id, row] of authored) {','rows-hydrated','[points.length,globalThis.__r27HydrationYields||0,globalThis.__r27YieldMs||0]'],
      ['const mapRows = result.sourceLayers && new Map','edits-and-priorities'],
      ['const currentPoints = new Map(points.map','presentation-enter'],
      ['const sourceLayers = result.sourceLayers && {...result.sourceLayers};','presentation-ready','currentPoints.size'],
      ['return { ...result, ...(sourceLayers ? {sourceLayers,tenantBuildings} : {}),','output-marks','[currentPoints.size,anchors.length]']
    ]){
      const start=src.indexOf('async viewport(code, bounds, options = {}) {'),idx=src.indexOf(target,start);if(idx<0)throw Error('Missing client chain marker '+target);
      src=src.slice(0,idx)+p(label,data||'null')+src.slice(idx);
    }
    src=src.replace('if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();', 'const yielded=performance.now();if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();')
      .replace('          sliceEnd=performance.now()+8;', '          globalThis.__r27HydrationYields=(globalThis.__r27HydrationYields||0)+1;globalThis.__r27YieldMs=(globalThis.__r27YieldMs||0)+performance.now()-yielded; sliceEnd=performance.now()+8;');
  }
  const probes=[
    ['const region = await ensure(code), [minX, minY, maxX, maxY] = bounds','const r27Stages={scale,mode,t:performance.now(),parts:[]}; const r27Mark=key=>{const n=performance.now();r27Stages.parts.push([key,n-r27Stages.t]);r27Stages.t=n;}; const region = await ensure(code), [minX, minY, maxX, maxY] = bounds'],
    ['const anchors = [...displayed, ...stations], contextAreas = [];','r27Mark("region-and-stations"); const anchors = [...displayed, ...stations], contextAreas = [];'],
    ['// LJ-MAP-STABLE-POINTS-01:','r27Mark("map-anchors"); // LJ-MAP-STABLE-POINTS-01:'],
    ['const overlays = includeOverlays ? await overlaysFor','r27Mark("spatial-and-roads"); const overlays = includeOverlays ? await overlaysFor'],
    ['const combined = [...anchors, ...result];','r27Mark("overlays"); const combined = [...anchors, ...result];'],
    ['await countFacilityAnchors([...owners.values()], signal);','r27Mark("dedupe-and-owners");r27Stages.ownerCount=owners.size; await countFacilityAnchors([...owners.values()], signal);r27Mark("read-members");'],
    ['return { entities, anchors, ...(streetSample','r27Mark("finish"); r27Stages.count=entities.length; (globalThis.__r27Stages ||= []).push(r27Stages); if(globalThis.__r27Stages.length>32)globalThis.__r27Stages.shift(); return { entities, anchors, ...(streetSample'],
    ['stats() { return { ...viewportStats,','stats() { return { probeStages:globalThis.__r27Stages||[], ...viewportStats,'],
  ];
  for(const [a,b] of probes){if(!src.includes(a))throw Error('Worker stage missing '+a);src=src.replace(a,b);}
  return src;
}
function setupProbe(){
  const probe={records:[],current:null,scrollActive:false,pointer:false, auditPhase:'idle'};
  window.__paintProbe=probe;
  const measureText=CanvasRenderingContext2D.prototype.measureText;
  CanvasRenderingContext2D.prototype.measureText=function(...args){
    const frame=probe.current;
    if(frame?.context===this) frame.native++;
    return measureText.apply(this,args);
  };
  addEventListener('pointerdown',()=>{probe.pointer=true;},true);
  addEventListener('pointerup',()=>{probe.pointer=false;},true);
  addEventListener('pointercancel',()=>{probe.pointer=false;},true);
  probe.begin=(ts,context,canvas,center,scale,mode,w,h,controls)=>{
    const panel=canvas.closest('[data-page-root],#ljMapPage')?.querySelector('.side7');
    const rect=canvas.getBoundingClientRect(), p=panel?.getBoundingClientRect();
    const right=p && panel.checkVisibility() && p.right>rect.left && p.left<rect.right && p.top<rect.bottom && p.bottom>rect.top ?
      {left:(p.left-rect.left)*w/rect.width,right:(p.right-rect.left)*w/rect.width,top:(p.top-rect.top)*h/rect.height,bottom:(p.bottom-rect.top)*h/rect.height}:null;
    const inside=(r,x,y)=>r && x>=r.left && x<=r.right && y>=r.top && y<=r.bottom;
    const f={ts,context,w,h,mode,scale,center:[...center],controls:controls.length,right,
      pointer:probe.pointer, phase:probe.auditPhase,named:0,labels:0,coveredNamed:0,coveredLabels:0,outsideNamed:0,outsideLabels:0,native:0,
      dots:0,stationDots:0,placeDots:0,blockedDots:0,rightDots:0,outsideDots:0,coveredIcons:0,names:[],leaders:0,longest:0,streetMs:0,styles:{},cellCounts:{},colors:{},
      obstructed(x,y){return controls.some(r=>inside(r,x,y)) || inside(right,x,y);},
      dot(x,y,station,radius,alpha,id,cell,color){
        if(x<0||y<0||x>w||y>h){this.outsideDots++;return;}
        this.dots++; if(station)this.stationDots++;else this.placeDots++;
        if(this.obstructed(x,y))this.blockedDots++;
        if(inside(right,x,y))this.rightDots++; if(!station && cell!==null){this.cellCounts[cell]=(this.cellCounts[cell]||0)+1;this.colors[id]=color;}
        const style=(station?'站':'地点')+'/'+radius+'/'+Math.round(alpha*100)/100;
        this.styles[style]=(this.styles[style]||0)+1;
      }};
    probe.current=f;
  };
  probe.end=()=>{
    const f=probe.current,t=performance.now();
    if(!f || !f.sceneStart) {probe.current=null;return;}
    f.ms=t-f.ts;if(window.__matrix || window.__r27LayerClock){f.startAt=f.ts; f.endAt=t; requestAnimationFrame(()=>{f.presentAt=performance.now();});}
    f.times={background:f.displayStart-f.ts,street:f.streetMs,display:f.sceneStart-f.displayStart,anchors:f.ordinaryStart-f.sceneStart,
      ordinary:f.paintStart-f.ordinaryStart,ink:t-f.paintStart};
    for(const name of ['ts','context','sceneStart','displayStart','ordinaryStart','paintStart','streetMs','dot','obstructed']) delete f[name];
    f.maxDotsInCell=Math.max(0,...Object.values(f.cellCounts));delete f.cellCounts;if(f.scale<18)delete f.colors;
    f.names=Array.from(new Set(f.names)).sort();
    probe.records.push(f); if(probe.records.length>120)probe.records.shift();probe.current=null;
  };
}
async function run(){
  const fixedRaster=process.argv.some(a=>a.startsWith('--rotation-fonts='));
  const gate=new URL(host).protocol==='http:' ? await require('./host-readonly-gate.cjs').startHostGate(host) : null;
  let browser;
  try{
    browser=await dependency('playwright').chromium.launch({executablePath:process.env.CHROME_PATH || path.join(process.env.ProgramFiles,'Google/Chrome/Application/chrome.exe'),headless:true,
      args:[...(gate?.chromeArgs || []),...(fixedRaster?['--disable-accelerated-2d-canvas']:[])]});
    const mobile=matrixLayout==='mobile';
    const portrait=matrixLayout==='portrait' && process.argv.includes('--round29-matrix');
    const viewport=mobile ? {width:390,height:844} : portrait ? {width:850,height:1110} : {width:1360,height:850};
    const c=await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile || process.argv.includes('--touch-desktop'),locale:'zh-CN',deviceScaleFactor:1,serviceWorkers:'block'});
    const writes=new Map(),modules={},errors=[];
    await c.addInitScript(setupProbe);
    if(matrixLayout) await c.addInitScript(require('./capital-interaction-matrix.cjs').monitor);
    await c.route('**/api/files/upload',r=>{const {name,data}=r.request().postDataJSON();writes.set('/user/files/'+name,Buffer.from(data,'base64'));return r.fulfill({json:{path:'/user/files/'+name}});});
    await c.route('**/user/files/**',r=>{const u=decodeURIComponent(new URL(r.request().url()).pathname);return writes.has(u)?r.fulfill({body:writes.get(u)}):r.continue();});
    await c.route('**/api/settings/save',r=>r.fulfill({json:{ok:true}}));
    const differences=execFileSync('git',['diff',baseline,'--name-only','--','src','ui','index.js','style.css'],{cwd:root,encoding:'utf8'}).trim().split(/\r?\n/);
    const tracked=new Set(['src/national-map.js','src/capital-map-quota.js','ui/map.js',...differences.filter(f=>phase==='before' || /^(?:src|ui)\/(?:national-map|capital-map|map-levels|map-controls)/.test(f))].filter(Boolean));
    if(process.argv.includes('--focus') || process.argv.includes('--worker-fields'))tracked.add('src/catalog.js');
    if(process.argv.includes('--view-back'))tracked.add('ui/runtime.css');
    if(process.argv.includes('--panel-proof'))for(const name of ['ui/runtime.css','ui/reader.css','ui/materials.css','ui/place-editor.css','ui/browse.js','ui/related-panel.js','ui/diagnostics.js','ui/map.js','src/national-map.js'])tracked.add(name);
    if(process.argv.includes('--typeface') || process.argv.includes('--ink-regression'))for(const name of ['src/capital-area-colors.js','src/map-palette.js','ui/controller.js'])tracked.add(name);
    if(process.argv.includes('--focus-bar')){tracked.add('ui/map-splitter.js');tracked.add('src/app.js');}
    await c.route('**/Living-Japan/**',async r=>{
      const name=decodeURIComponent(new URL(r.request().url()).pathname.split('/Living-Japan/').at(-1));
      if(!tracked.has(name))return r.continue();
      let src;
      if(name==='src/national-map.js' && process.argv.includes('--mode-commit=P1'))src=execFileSync('git',['show','57eba2f:'+name],{cwd:root,maxBuffer:8e6});
      else if(process.argv.includes('--old-mode-controls') && name==='ui/map.js')src=execFileSync('git',['show','889fe09:'+name],{cwd:root,maxBuffer:12e6});
      else if(process.argv.includes('--panel-p2-control'))src=execFileSync('git',['show','f7483a1d4f436337fab4a78c61511e86c316cb8b:'+name],{cwd:root,maxBuffer:12e6});
      else if(phase==='before' || name==='src/catalog.js' && process.argv.includes('--reference-worker'))src=execFileSync('git',['show',baseline+':'+name],{cwd:root,maxBuffer:8e6});
      else {
        const response=await r.fetch({headers:{'cache-control':'no-cache'}});
        if(response.status()!==200)throw Error('Unexpected HTTP '+response.status()+' '+name);
        src=await response.body();
        const fixed=process.env.R27_MAP_SHA && JSON.parse(fs.readFileSync(path.join(out,'地图实测-after.json'))).modules;
        const expected=fixed && (name==='src/national-map.js'?process.env.R27_MAP_SHA:fixed[name]);
        if(expected) {
          if(!sha(src).startsWith(expected.toLowerCase())) throw Error('8964 installation differs from measured digest '+name);
        } else {
          const local=fs.readFileSync(path.join(process.env.R27_HOST_ROOT || root,name));
          if(!src.equals(local) && (!/\.(?:js|css)$/.test(name)
              || src.toString('utf8').replace(/\r\n/g,'\n')!==local.toString('utf8').replace(/\r\n/g,'\n'))) {
            throw Error('8964 installation differs from measured source '+name);
          }
        }
      }
      modules[name]=sha(src);
      if(name==='src/capital-map-quota.js' && process.argv.some(arg=>arg.startsWith('--density='))) return r.fulfill({contentType:'text/javascript',body:require('./capital-density.cjs').instrumentQuota(src.toString())});
      return r.fulfill({contentType:name.endsWith('.css')?'text/css':'text/javascript',body:name==='src/national-map.js'?instrument(src.toString()):name==='src/catalog.js' && process.argv.includes('--focus')?instrumentWorker(src.toString()):src});
    });
    const page=await c.newPage();
    if(gate){
      const check=await page.goto(new URL('/__lj28_transport_check__',host).href);
      if(!(await check.json()).isolated)throw Error('地图测试未连到隔离的酒馆入口');
    }
    if(process.argv.includes('--ink-regression'))page.on('response',r=>{if(r.status()>=500)errors.push('HTTP '+r.status()+' '+new URL(r.url()).pathname);});
    page.on('pageerror',e=>errors.push(process.argv.includes('--ink-regression') ? e.stack || e.message : e.message));page.setDefaultTimeout(60000);
    await page.goto(host,{waitUntil:'domcontentloaded'});
    await page.locator('#living-japan-open').click({force:true,timeout:90000});
    await page.waitForFunction(()=>window.LivingJapanBridge?.open||document.querySelector('#living-japan-workflow-tour[open]'));
    const quit=page.locator('#living-japan-workflow-tour[open] [data-workflow-role-exit]');if(await quit.isVisible())await quit.click();
    await page.evaluate(async layout=>{const b=await LivingJapanReady;await b.open({offerTour:false});await b.setLayout(layout);},matrixLayout || 'desktop');
    await page.waitForFunction(()=>[...document.querySelectorAll('#living-japan-viewport iframe')].some(e=>e.offsetWidth && e.contentWindow?.LivingJapanView));
    const f=await(await page.locator('#living-japan-viewport iframe:visible').first().elementHandle()).contentFrame();
    await f.evaluate(async()=>await LivingJapanView.ui.showPage('map'));
    const scenes=[];
    let fullMap;
    async function setFull(value){
      if(fullMap===value)return;
      await f.evaluate(async v=>LivingJapanView.modules.map.setFullMap(v),value);
      const dock=f.locator('[data-lj-map="collapse-card"][aria-expanded="true"]:visible').first();
      if(value && await dock.isVisible())await dock.click();
      await page.waitForTimeout(420);fullMap=value;
    }
    async function settled(cam){
      await f.waitForFunction(v=>{
        const a=window.__inspectView?.(),p=window.__paintProbe.records.at(-1);
        return a?.ready && a.active && p && p.mode===v.mode && Math.abs(p.scale-v.scale)<.0001 && (!v.center || Math.hypot(...p.center.map((n,i)=>n-v.center[i]))<.1);
      },cam,{timeout:60000});
      await page.waitForTimeout(220);
    }
    async function aim(cam){
      await f.evaluate(async camera=>{const {ui,modules}=LivingJapanView;await modules.map.suspendLayout();
        ui.state.mapView={...ui.state.mapView,...camera,selectedId:null,outlineId:null,regionCode:'metro'};
        await modules.map.activateLayout();await modules.map.render();},cam);
      await settled(cam);
    }
    async function drag(dx,dy,cam) {
      const rect=await f.locator('.lj-map-surface canvas:visible').first().boundingBox();
      const x=rect.x+rect.width*.45,y=rect.y+rect.height*.48;
      await page.mouse.move(x,y);await f.evaluate(()=>{__paintProbe.records=[];__paintProbe.auditPhase='gesture';});
      await page.mouse.down();for(let n=1;n<=8;n++){await page.mouse.move(x+dx*n/8,y+dy*n/8);await page.waitForTimeout(24);}
      await page.waitForTimeout(160);
      const active=await f.evaluate(()=>__paintProbe.records.filter(f=>f.phase==='gesture').length);
      await f.evaluate(()=>{__paintProbe.auditPhase='released';});await page.mouse.up();await settled(cam);await page.waitForTimeout(230);
      return {pointerHeld:active,afterRelease:await f.evaluate(()=>__paintProbe.records.filter(f=>f.phase==='released').length)};
    }
    async function capture(key,cam,dx=0,dy=0) {
      const initial={...cam,center:cam.center.map((v,i)=>v+[dx,dy][i]/cam.scale)};
      await aim(initial);const dragCounts=dx||dy?await drag(dx,dy,cam):null;
      const frames=await f.evaluate(async()=>{
        const a=__paintProbe;a.records=[];a.auditPhase='steady';
        for(let i=0;i<5;i++){await new Promise(requestAnimationFrame);__paintAgain();}
        return a.records.filter(f=>f.phase==='steady');
      });
      if(frames.length<5)throw Error('Incomplete full paints '+key+' '+frames.length);
      const five=frames.slice(-5).sort((a,b)=>a.ms-b.ms);
      const shot=path.join(scratch,phase,key+'.png');
      await page.screenshot({path:shot,animations:'allow'});
      const sample=five[2];scenes.push({key,fullMap,drag:dragCounts,sample,ms:five.map(x=>x.ms)});
      fs.writeFileSync(path.join(scratch,phase,'progress.json'),JSON.stringify(scenes));
      console.log(phase,key,'dots',sample.dots,sample.blockedDots,'named',sample.named,'labels',sample.labels,'native',sample.native,'ms',sample.ms.toFixed(1),'drag',dragCounts);
    }
    if(matrixLayout && process.argv.some(arg=>arg.startsWith('--mode-commit='))){
      await require('./capital-mode-commit.cjs').measure({out,page,f,aim,setFull,drag,modules});return;
    }
    if(matrixLayout && process.argv.includes('--map-members')){
      await require('./capital-member-picks.cjs').measure({out,page,f,aim,setFull,modules,layout:matrixLayout});return;
    }
    if(matrixLayout && process.argv.includes('--view-back')){
      await require('./capital-view-back.cjs').measure({out,page,f,aim,setFull,modules,layout:matrixLayout});return;
    }
    if(matrixLayout && process.argv.includes('--panel-proof')){
      await require('./capital-panel-typeface.cjs').measure({out,page,f,aim,setFull,modules,layout:matrixLayout,errors,sharp:dependency('sharp')});return;
    }
    if(matrixLayout && process.argv.some(arg=>arg.startsWith('--quick-pick='))){
      await require('./capital-quick-pick.cjs').measure({out,page,f,c,aim,setFull,modules,layout:matrixLayout});return;
    }
    if(process.argv.includes('--ink-regression')){
      await require('./capital-typeface.cjs').regression({out,page,f,c,aim,setFull,modules,errors,mobile});return;
    }
    if(process.argv.includes('--typeface')){
      await require('./capital-typeface.cjs').measure({out,page,f,aim,setFull,modules,errors,sharp:dependency('sharp')});return;
    }
    if(matrixLayout && process.argv.includes('--focus-bar')){
      await require('./capital-focus-bar.cjs').measure({out,page,f,c,aim,setFull,modules,layout:matrixLayout,errors,phase,sharp:dependency('sharp')});return;
    }
    if(matrixLayout && process.argv.some(arg=>arg.startsWith('--density='))){
      await require('./capital-density.cjs').measure({page,f,aim,setFull,modules,layout:matrixLayout,errors});return;
    }
    if(matrixLayout){await require('./capital-interaction-matrix.cjs').measure({root,out,scratch,page,f,c,aim,setFull,modules,layout:matrixLayout,errors,phase});return;}
    if(process.argv.includes('--layer-check')){
      await f.evaluate(()=>{window.__r27LayerClock=true;});await setFull(false);
      const area=await f.evaluate(()=>{const s=document.querySelector('.lj-map-surface').getBoundingClientRect(),b=document.querySelector('.side7').getBoundingClientRect();
        return [s.width,s.height,(b.left+b.right)/2-s.left,(b.top+b.bottom)/2-s.top];});
      const dx=Math.round(area[2]-area[0]/2),dy=Math.round(area[3]-area[1]/2);
      const end={center:[tokyo[0]-dx/.45,tokyo[1]-dy/.45],scale:.45},record={dx,dy,area,end,modules,steps:[]};
      const snapshot=async action=>{const x=await f.evaluate(()=>{const rows=__paintProbe.records,a=rows.at(-1),t=window.__r27SwitchAt;return {times:t==null?null:rows.filter(r=>r.startAt>=t).map(r=>({mode:r.mode,inputToPaint:r.startAt-t,paint:r.ms,inputToRaster:r.endAt-t,inputToOpportunity:r.presentAt-t})),covered:[a.coveredNamed,a.coveredLabels,a.coveredIcons,a.blockedDots],center:a.center,scale:a.scale,mode:a.mode,names:a.names,trace:a.trace,placed:a.placed,history:rows.slice(-6).map(v=>({mode:v.mode,center:v.center,held:v.trace?.retained.length,shown:v.names.length}))};});record.steps.push({action,...x});};
      for(const [i,mode] of ['detail','ultra'].entries()){
        await aim({mode,center:tokyo,scale:.45}); await snapshot('start-'+mode);
        await drag(dx,dy,{...end,mode});await snapshot('independent-'+mode);if(i===0)await page.screenshot({path:path.join(scratch,phase,'045-button-detail.png')});
        if(i===0){
          const action=f.locator('[data-lj-map="mode"][data-map-mode="ultra"]:visible').first();
          if(!await action.isVisible())await f.locator('[data-lj-map="mode"].on:visible').first().click();
          await f.evaluate(()=>{__paintProbe.records=[];addEventListener('click',e=>{window.__r27SwitchAt=e.timeStamp;},{capture:true,once:true});});
          await action.click();await settled({...end,mode:'ultra'});await snapshot('actual-mode-button');
          await page.screenshot({path:path.join(scratch,phase,'045-button-ultra.png')});await f.evaluate(()=>{window.__r27SwitchAt=null;});
        }
      }
      fs.writeFileSync(path.join(out,phase==='before'?'右栏同镜升档与独立拖动-修前.json':'右栏同镜升档与独立拖动.json'),JSON.stringify(record,null,1)+'\n');return;
    }
    if(process.argv.includes('--sentinel')){
      await setFull(false);
      const c0={mode:'ultra',scale:.45,center:tokyo};
      await aim(c0);
      const panel=await f.locator('.side7:visible').boundingBox(), map=await f.locator('.lj-map-surface canvas:visible').first().boundingBox();
      const x=map.x+.4*map.width,y=map.y+.45*map.height;
      const dx=Math.round(panel.x+panel.width/2-(map.x+map.width/2));
      await page.mouse.move(x,y);await page.mouse.down();
      for(let k=1;k<=8;k++){await page.mouse.move(x+dx*k/8,y);await page.waitForTimeout(24);}
      await page.waitForTimeout(100);
      const top=Math.ceil(panel.y+145),h=Math.floor(panel.y+panel.height-8-top);
      const regs={inside:{left:Math.ceil(panel.x)+8,top,width:Math.floor(panel.width)-16,height:h},
        outside:{left:Math.ceil(map.x)+15,top,width:Math.floor(panel.x-map.x)-28,height:h}};
      const imgs=[];
      for(const val of [false,true,false]){
        await f.evaluate(flag=>{window.__rasterSentinel=flag;__paintAgain();},val);
        const png=await page.screenshot(),sharp=dependency('sharp'),row={};
        for(const [k,rect] of Object.entries(regs))row[k]=await sharp(png).extract(rect).removeAlpha().raw().toBuffer();
        imgs.push(row);
      }
      await page.mouse.up();
      const delta={};
      for(const [key,rect] of Object.entries(regs)){
        const a=imgs[0][key],b=imgs[1][key],c=imgs[2][key];
        let changed=0,restored=0;
        for(let j=0;j<a.length;j+=3){
          if(a[j]!==b[j]||a[j+1]!==b[j+1]||a[j+2]!==b[j+2])changed++;
          if(a[j]!==c[j]||a[j+1]!==c[j+1]||a[j+2]!==c[j+2])restored++;
        }
        delta[key]={rect,compared:a.length/3,changed,restored};
      }
      console.log('SAME-GESTURE AB-A',phase,JSON.stringify(delta));
      fs.writeFileSync(path.join(out,'拖动按住右栏像素核对.json'),JSON.stringify({phase,camera:c0,dx,mode:'single pointer held, original/magenta capture/original, unchanged background',delta},null,1)+'\n');
      if(delta.inside.changed!==0 || delta.inside.restored!==0 || delta.outside.changed<5000 || delta.outside.restored!==0)throw Error('Gesture raster leaked through panel or snapshots unstable');
      return;
    }
    if(process.argv.includes('--extra')){
      const extra={scenes:[],panel:{},pixels:{}};
      const panelMetrics=async()=>f.evaluate(()=>{const s=document.querySelector('.lj-map-surface').getBoundingClientRect(),p=document.querySelector('.side7').getBoundingClientRect();
        return {dx:Math.round((p.left+p.right)/2-s.left-s.width/2),dy:Math.round((p.top+p.bottom)/2-s.top-s.height/2)};});
      await setFull(false);
      const {dx,dy}=await panelMetrics();
      const cam={scale:.45,mode:'ultra',center:[tokyo[0]-dx/.45,tokyo[1]-dy/.45]};
      await setFull(true);await aim(cam);
      const beforeOpen=await f.evaluate(()=>{const p=__paintProbe.records.at(-1);__paintProbe.records=[];return {names:p.names.length,dots:p.dots};});
      const control=f.getByRole('button',{name:/退出全图/}).first();
      if(!await control.isVisible())throw Error('Full map exit control missing');
      await control.click();
      await f.waitForFunction(()=>!document.querySelector('#work7').classList.contains('side-off'));
      const summarize=()=>__paintProbe.records.map(f=>({ms:f.ms,coveredIcons:f.coveredIcons,coveredDots:f.blockedDots,canvas:[f.w,f.h],right:f.right}));
      const first=await f.evaluate(summarize);
      await page.waitForTimeout(300);const at300=await f.evaluate(summarize);
      await page.waitForTimeout(750);const at1050=await f.evaluate(summarize);
      extra.panel={beforeOpen,first,at300,at1050};
      console.log('PANEL-TOGGLE',phase,JSON.stringify(extra.panel));
      fullMap=false;
      const side=await f.locator('.side7:visible').boundingBox(),frame=await f.locator('.lj-map-surface canvas:visible').first().boundingBox();
      const top=Math.ceil(side.y+Math.min(145,side.height/3)),height=Math.floor(side.y+side.height-8-top);
      const inside={left:Math.ceil(side.x)+8,top,width:Math.floor(side.width)-16,height};
      const outside={left:Math.ceil(frame.x)+15,top,width:Math.floor(side.x-frame.x)-28,height};
      const crops={inside,outside};
      async function images(){
        const png=await page.screenshot(),sharp=dependency('sharp'),rows={};
        for(const [key,rect] of Object.entries(crops))rows[key]=await sharp(png).extract(rect).removeAlpha().raw().toBuffer();
        return rows;
      }
      const pairs=[];
      for(const hide of [false,true]){
        await f.evaluate(()=>{window.__hidePaint=false;});
        await aim({mode:'ultra',scale:.45,center:tokyo});
        await f.evaluate(flag=>{window.__hidePaint=flag;__paintAgain();},hide);
        const rect=await f.locator('.lj-map-surface canvas:visible').first().boundingBox();
        const x=rect.x+rect.width*.4,y=rect.y+rect.height*.48;
        await page.mouse.move(x,y);await page.mouse.down();
        for(let n=1;n<=8;n++){await page.mouse.move(x+dx*n/8,y+dy*n/8);await page.waitForTimeout(24);}
        await page.waitForTimeout(150);
        const moving=await images();
        await page.mouse.up();await page.waitForTimeout(650);
        const stopped=await images();
        pairs.push({moving,stopped});
      }
      await f.evaluate(()=>{window.__hidePaint=false;});
      for(const t of ['moving','stopped'])for(const k of ['inside','outside']){
        const a=pairs[0][t][k],b=pairs[1][t][k];let diff=0;
        for(let j=0;j<a.length;j+=3)if(a[j]!==b[j] || a[j+1]!==b[j+1] || a[j+2]!==b[j+2])diff++;
        extra.pixels[t+'-'+k]={rect:crops[k],compared:a.length/3,changed:diff};
      }
      console.log('PIXELS',phase,JSON.stringify(extra.pixels));
      await setFull(true);
      for(const [key,scale] of [['025',.25],['085',.85],['160',1.6],['7200',72]]){
        await capture(key+'-extra-ultra',{mode:'ultra',scale,center:tokyo},-70,35);
      }
      const theme=f.locator('button[title="切换明暗配色"]:visible').first();
      if(await f.evaluate(()=>document.body.dataset.theme)!=='night')await theme.click();
      await f.waitForFunction(()=>document.body.dataset.theme==='night');await setFull(false);
      await capture('045-night-ultra',cam,dx,dy);
      await setFull(true);
      await capture('7200-night-ultra',{mode:'ultra',scale:72,center:tokyo},-70,35);
      extra.scenes=scenes;extra.modules=modules;
      if(errors.length)throw Error(errors.join('\n'));
      fs.writeFileSync(path.join(out,'地图补测-'+phase+'.json'),JSON.stringify(extra,null,1)+'\n');return;
    }
    await setFull(true);
    for(const mode of ['detail','ultra']) await capture('045-full-'+mode,{scale:.45,mode,center:tokyo});
    for(const mode of ['schem','map','detail','ultra']) await capture('100-full-'+mode,{scale:1,mode,center:tokyo});
    for(const mode of ['detail','ultra']) await capture('100-left-'+mode,{scale:1,mode,center:[tokyo[0]+460,tokyo[1]-230]},-460,230);
    await setFull(false);
    for(const scale of [.45,1])for(const mode of scale===.45?['detail','ultra']:['ultra']){
      const size=await f.evaluate(()=>{const s=document.querySelector('.lj-map-surface').getBoundingClientRect();const p=document.querySelector('.side7').getBoundingClientRect();return [s.width,s.height,(p.left+p.right)/2-s.left,(p.top+p.bottom)/2-s.top];});
      const dx=Math.round(size[2]-size[0]/2),dy=Math.round(size[3]-size[1]/2);
      if(dx<=100 || dx>size[0]/2)throw Error('Side panel not visible '+size);
      await capture((scale===.45?'045':'100')+'-panel-'+mode,{scale,mode,center:[tokyo[0]-dx/scale,tokyo[1]-dy/scale]},dx,dy);
    }
    await setFull(true);
    await capture('7200-ginza-ultra',{scale:72,mode:'ultra',center:tokyo});
    if(errors.length)throw Error(errors.join('\n'));
    fs.writeFileSync(path.join(out,'地图实测-'+phase+'.json'),JSON.stringify({phase,host,viewport:[1360,850],baseline,modules,scenes},null,1)+'\n');
  }finally{try{await browser?.close();}finally{await gate?.close();}}
}
fs.mkdirSync(out,{recursive:true});
fs.mkdirSync(path.join(scratch,phase),{recursive:true});
if(phase!=='report')run().catch(e=>{console.error(e);process.exitCode=1;});

async function report() {
  const data = Object.fromEntries(['before','after'].map(p=>[p,JSON.parse(fs.readFileSync(path.join(out,'地图实测-'+p+'.json')))]));
  const pictures = [
    ['0.45倍全图-修前修后选材排摸', '045-full'],
    ['0.45倍右栏-修前修后选材排摸', '045-button'],
    ['0.45倍右栏-独立拖动轨迹对照', '045-panel'],
    ['1倍左下角-修前修后选材排摸', '100-left'],
    ['1倍首都圈-四档原窗', '100-full'],
    ['1倍右栏-排摸修前修后', '100-panel'],
  ];
  const sharp = dependency('sharp');
  for(const [name,prefix] of pictures) {
    const inputs = prefix==='100-full' ? Object.keys(label).map(m=>['after',prefix+'-'+m]) :
      prefix==='100-panel' ? ['before','after'].map(p=>[p,prefix+'-ultra']) :
        ['detail','ultra'].flatMap(m=>['before','after'].map(p=>[p,prefix+'-'+m]));
    const png=path.join(out,name+'.png');
    const overlays=inputs.map(([p,key],i)=>({input:path.join(scratch,p,key+'.png'),left:i%2*1360,top:Math.floor(i/2)*850}));
    await sharp({create:{width:2720,height:inputs.length/2*850,channels:3,background:'#fff'}}).composite(overlays).png().toFile(png);
    for (const overlay of overlays) {
      const a=await sharp(png).extract({left:overlay.left,top:overlay.top,width:1360,height:850}).removeAlpha().raw().toBuffer();
      const b=await sharp(overlay.input).removeAlpha().raw().toBuffer();
      if(!a.equals(b)) throw Error('Window mosaic altered pixels '+name);
    }
  }
  const results={};
  for(const p of ['before','after'])results[p]=Object.fromEntries(data[p].scenes.map(s=>[s.key,s]));
  const keys=Object.keys(results.before), issues=[];
  const modeName=(key)=>{const [s,p,m]=key.split('-');return ({'045':'0.45','100':'1','7200':'72'})[s]+'× '+({full:'全图',left:'左下角',panel:'分栏',ginza:'银座'})[p]+' '+label[m];};
  const intro=[
    '# 8964 全窗地图实测',
    '',
    'Chrome 桌面视口 1360 × 850，设备像素比 1，扩展工作区 958 × 552。全图和分栏各使用应用内真实切换；分栏是地图覆盖式右栏，5 次平移均实际按住鼠标分 8 段移动。相机使用同一投影中心和倍率，银座四丁目取正式目录的投影坐标。每个小图均为完整原窗。两版使用相同的 8964 资料、个人状态和布局；写入只在隔离上下文内生效。修前取签发版本 `aabdfdf`，修后取 8964 当时安装的工程候选，每份地图脚本在 JSON 留有校验值。',
    '',
    '下列各图的每个象限均为 1360 × 850，程序逐像素校验与原窗一致。选材／排摸对照图上排选材，下排排摸，左列 .6、右列 P1。首都圈四档图依次为动线／舞台／选材／排摸。单排右栏对照图左 .6 右 P1。'
  ];
  for(const [name] of pictures)intro.push('', '['+name+']('+name+'.png)');
  intro.push('','## 同镜完整绘制','',
    '每镜取五次驻留原位的完整绘制，以耗时居中的实帧报告；“实绘微点”按真正调用圆弧绘制且圆心在可视画布中计数，包含次级站环。控件列既查生产控件边界，也独立查可见右栏的实际 DOM 范围。试排次数为该帧完整调用次数，测字为浏览器原生调用次数。毫秒计时包含本次计数器开销。',
    '',
    '| 镜头 | 圆标试排 .6→P1 | 文字试排 | 原生测字 | 微点（全部） | 控件下微点 | 其中右栏下 | 完整绘制 ms |',
    '|---|---:|---:|---:|---:|---:|---:|---:|');
  for(const key of keys){
    const b=results.before[key].sample,a=results.after[key].sample;
    const pair=(v,ms=false)=>{const format=n=>ms?n.toFixed(1):n;return format(b[v])+' → '+format(a[v]);};
    if(a.outsideNamed || a.outsideLabels)issues.push(key+' 画布外发生试排 '+(a.outsideNamed+a.outsideLabels));
    if(a.blockedDots || a.coveredIcons || a.coveredNamed || a.coveredLabels)issues.push(key+' 控件内存在微点/图标/圆标试排 '+[a.blockedDots,a.coveredIcons,a.coveredNamed].join('/'));
    const count=a.names.length;
    if(key.endsWith('ultra') && key.startsWith('100-full') && count<=results.after['100-full-detail'].sample.names.length)issues.push('1 倍排摸没有具名增量');
    intro.push('| '+[modeName(key),pair('named'),pair('labels'),pair('native'),pair('dots'),pair('blockedDots'),pair('rightDots'),pair('ms',true)].join(' | ')+' |');
  }
  intro.push('','## 画面与拖动','',
    '| 镜头 | 非站点微点 .6→P1 | 实绘具名地点 .6→P1 | 最长点位引线(px) .6→P1 | 按住重排 .6→P1 | 松手整绘 .6→P1 |',
    '|---|---:|---:|---:|---:|---:|');
  for(const key of keys){
    const b=results.before[key],a=results.after[key];
    const left=b.sample,right=a.sample;
    intro.push('| '+[modeName(key),left.placeDots+' → '+right.placeDots,left.names.length+' → '+right.names.length,left.longest.toFixed(1)+' → '+right.longest.toFixed(1),
      a.drag?b.drag.pointerHeld+' → '+a.drag.pointerHeld:'—',a.drag?b.drag.afterRelease+' → '+a.drag.afterRelease:'—'].join(' | ')+' |');
    if(a.drag && (a.drag.pointerHeld!==0 || a.drag.afterRelease!==1))issues.push(key+' 按住/松手重排 '+[a.drag.pointerHeld,a.drag.afterRelease].join('/'));
    if(right.scale<18 && right.placeDots)issues.push(key+' 广域或中景非站点微点 '+right.placeDots);
    if(right.longest>16)issues.push(key+' 仍有长引线 '+right.longest.toFixed(1));
  }
  for(const prefix of ['045-full','100-full','100-left','045-panel']){
    const modes=prefix==='100-full'?['map','detail','ultra']:['detail','ultra'];
    for(let i=1;i<modes.length;i++){
      const first=results.after[prefix+'-'+modes[i-1]].sample.names,next=results.after[prefix+'-'+modes[i]].sample.names;
      const lost=first.filter(id=>!next.includes(id)),gains=next.filter(id=>!first.includes(id));
      intro.push('',modeName(prefix+'-'+modes[i-1])+' → '+label[modes[i]]+'，已有 '+first.length+'，保留 '+(first.length-lost.length)+'，增加 '+gains.length+'，退出 '+lost.length+'。');
      if(lost.length && prefix!=='045-panel')issues.push(prefix+' '+modes[i-1]+'→'+modes[i]+' 有退出 '+lost.join(','));
    }
  }
  const histories=['右栏同镜升档与独立拖动-修前','右栏同镜升档与独立拖动'].map(name=>JSON.parse(fs.readFileSync(path.join(out,name+'.json'))));
  intro.push('','## 右栏的实际升档与两条独立拖动路径','',
    '主图使用同一条实际操作路径。先在选材档向右拖到面板覆盖都心，松手后仅点击排摸档，拍下第三、第四档原窗。独立拖动对照则从初始中心分别以第三、第四档出发，两次都移动相同距离。','',
    '| 版本 | 位移（px） | 选材拖后 | 原地实按排摸 | 旧点退出 | 直接以排摸拖入 | 另一拖动路径中未出现的上一档地点 |','|---|---:|---:|---:|---:|---:|---|');
  for(const [index,d] of histories.entries()){
    const [start,selected,switched,high,dragged]=d.steps,old=selected.names.filter(x=>!switched.names.includes(x)),different=selected.names.filter(x=>!dragged.names.includes(x));
    const samePosition=[switched,dragged].every(s=>s.center.every((v,i)=>Math.abs(v-selected.center[i])<.001)&&s.scale===selected.scale);
    if(!samePosition||index&&old.length)issues.push('右栏真实按钮的倍率、中心或继承偏差 '+old.join(','));
    if(index&&[selected,switched,dragged].some(s=>s.covered.some(n=>n)))issues.push('右栏实切经过遮挡区试排或绘制');
    if(index && !different.every(id=>dragged.trace.inFrame.some(p=>p[0]===id)))issues.push('独立拖动差异有实体在画布外');
    const t=switched.times?.at(-1);if(t?.inputToOpportunity<t?.inputToRaster)issues.push('档位切换的呈现时刻早于绘成');
    intro.push('| '+[index?'P1':'.6',[d.dx,d.dy].join('，'),selected.names.length,switched.names.length,old.length,dragged.names.length,different.join('、')||'无'].join(' | ')+' |');
  }
  const h=histories[1].steps, t=h[2].times?.at(-1); const miss=h[1].names.filter(id=>!h[4].names.includes(id));
  const visibleMiss=h[4].trace.inFrame.filter(row=>miss.includes(row[0]));
  const clearance=r=>Math.min(...h[4].trace.obstacles.map(o=>Math.hypot(r[2]-Math.max(o.left,Math.min(o.right,r[2])),r[3]-Math.max(o.top,Math.min(o.bottom,r[3])))));
  if(visibleMiss.some(r=>clearance(r)<=0))issues.push('独立拖动差异点实际上落在控件内部');
  intro.push('','候选的相机停在 '+h[1].center.map(x=>x.toFixed(5)).join('、')+'。在已摆好的选材档上直接升档，原有 '+h[1].names.length+' 处全部保留。若先回到起点，再用排摸档独立拖入，沿途先保留 '+h[4].trace.retained.length+' 处，选材档独立拖入先保留 '+h[1].trace.retained.length+' 处。这两条路径结束时的可用区域相同。'+visibleMiss.map(r=>r[1]+'（'+r[0]+'）的屏内坐标为 '+r[2].toFixed(1)+'、'+r[3].toFixed(1)+'，圆心离最近障碍 '+clearance(r).toFixed(1)+' px').join('。')+'。两处都未被面板裁切，差异来自已保留地点占用的空间。','',
    '同镜实际升档后完整绘制 '+h[2].times?.length+' 次，最后一次距按钮输入 '+t?.inputToPaint.toFixed(1)+' ms 开画、'+t?.inputToRaster.toFixed(1)+' ms 绘完、'+t?.inputToOpportunity.toFixed(1)+' ms 到达下一次浏览器呈现机会。按下前后非选中点在遮挡区的名称试排及实际绘点均为零。','',
    '[修前同镜输入和各帧](右栏同镜升档与独立拖动-修前.json) · [候选同镜输入、障碍区和逐点位置](右栏同镜升档与独立拖动.json)');
  intro.push('','## 银座 72 倍单帧分段','',
    '各值取本轮 5 帧中实际总耗时居中的同一帧。背景包含底图、路网和站线。实体准备含取出本帧显示集合。分类锚点阶段含投影、控件、站点、片区与高权候选排布。普通地点含分格、碰撞、聚合与重排。画面输出含显示筛查、光栅化、文字及点击热区。街道绘制是背景的一部分。','',
    '| 版本 | 背景（其中街道） | 实体准备 | 投影与锚点 | 普通地点排布 | 画面输出 | 合计 ms |',
    '|---|---:|---:|---:|---:|---:|---:|');
  for(const p of ['before','after']){const a=results[p]['7200-ginza-ultra'].sample,t=a.times;
    intro.push('| '+[p==='before'?'.6':'P1',t.background.toFixed(1)+' ('+t.street.toFixed(1)+')',t.display.toFixed(1),t.anchors.toFixed(1),t.ordinary.toFixed(1),t.ink.toFixed(1),a.ms.toFixed(1)].join(' | ')+' |');
  }
  const extra={};
  for(const p of ['before','after'])extra[p]=JSON.parse(fs.readFileSync(path.join(out,'地图补测-'+p+'.json')));
  const pixels=JSON.parse(fs.readFileSync(path.join(out,'拖动按住右栏像素核对.json'))).delta;
  intro.push('','## 点击展开右栏、邻档拖动与夜间','',
    '把都心先放在即将被右栏覆盖的位置，仅点击「退出全图」。展开后没有移动鼠标或要求地图重绘。首个浏览器观测、300 ms、1,050 ms 分别读取自然绘制记录。',
    '',
    '| 版本 | 展开后首次观测的完整绘制次数 | 300 ms 累计 | 1,050 ms 累计 | 首次更新时全部控件下微点 |',
    '|---|---:|---:|---:|---:|');
  for(const p of ['before','after']){
    const check=extra[p].panel;
    intro.push('| '+[p==='before'?'.6':'P1',check.first.length,check.at300.length,check.at1050.length,check.at300.at(-1)?.coveredDots].join(' | ')+' |');
  }
  const panel=extra.after.panel;
  if(!panel.at300.length || panel.at300.some(f=>!f.right || f.coveredIcons || f.coveredDots))issues.push('展开右栏后的自然绘制不满足遮挡条件');
  intro.push('','保持按键与相机位置不动，用同一份预览底图，把正在平移的缓存图像暂时填成品红，再恢复正常。真实右栏内逐像素检查 '+pixels.inside.compared.toLocaleString('en-US')+' 个像素，换色改变 '+pixels.inside.changed+' 个。栏外对照区 '+pixels.outside.compared.toLocaleString('en-US')+' 个像素里，'+pixels.outside.changed.toLocaleString('en-US')+' 个随之变色。恢复后两区分别有 '+pixels.inside.restored+'、'+pixels.outside.restored+' 个像素有差异。另一次松手后的对照仅隐藏地点、车站与文字图层，右栏内部变化 .6／P1 为 '+extra.before.pixels['stopped-inside'].changed.toLocaleString('en-US')+'／'+extra.after.pixels['stopped-inside'].changed+' 个像素。[同手势像素证据](拖动按住右栏像素核对.json)',
    '',
    '两次独立拖动的预览底图可能从不同位置开始采样，跨手势像素差包含道路栅格化差异。运动中的遮挡结论仅使用上述同一次手势的换色与恢复。',
    '',
    '| 补测排摸镜头 | 按住时重排 .6→P1 | 松手后重排 .6→P1 | 非站点微点 .6→P1 | 控件下微点 .6→P1 |',
    '|---|---:|---:|---:|---:|');
  const extraLabels=['0.25×','0.85×','1.6×','72×','0.45× 夜间右栏','72× 夜间'];
  const detailChecks=[];
  extra.after.scenes.forEach((s,i)=>{
    const b=extra.before.scenes[i];
    if(s.key!==b.key)throw Error('Mismatched extra view '+s.key);
    if(s.drag.pointerHeld || s.drag.afterRelease!==1 || s.sample.coveredIcons || s.sample.coveredNamed || s.sample.coveredLabels || s.sample.blockedDots)issues.push(s.key+' 拖动或遮挡异常');
    if(s.sample.scale>=18){
      const oldColors=b.sample.colors||{},colors=s.sample.colors||{},shared=Object.keys(colors).filter(id=>Object.hasOwn(oldColors,id));
      const changed=shared.filter(id=>oldColors[id]!==colors[id]);
      detailChecks.push([extraLabels[i],s.sample.maxDotsInCell,Object.keys(colors).length,shared.length,changed.length,Object.entries(s.sample.styles).filter(([k])=>k.startsWith('地点')).map(([k])=>k).join('、')]);
      if(s.sample.maxDotsInCell!==1 || !shared.length || changed.length || Object.keys(s.sample.styles).some(k=>k.startsWith('地点/')&&k!=='地点/1.4/0.8'))issues.push(s.key+' 微点密度、颜色或尺寸变化');
    }
    if(s.sample.scale<18 && s.sample.placeDots)issues.push(s.key+' 街区之前仍有非车站微点');
    intro.push('| '+[extraLabels[i],b.drag.pointerHeld+' → '+s.drag.pointerHeld,b.drag.afterRelease+' → '+s.drag.afterRelease,b.sample.placeDots+' → '+s.sample.placeDots,b.sample.blockedDots+' → '+s.sample.blockedDots].join(' | ')+' |');
  });
  intro.push('','## 近景微点大小、密度与日夜颜色','',
    '| 镜头 | 单个世界子格最多 | 有效地点数 | 两版共有可核同一编号 | 实际填充颜色改变数 | 实绘半径／透明度 |','|---|---:|---:|---:|---:|---|',
    ...detailChecks.map(line=>'| '+line.join(' | ')+' |'));
  intro.push('','## 自动对照结果','',issues.length?issues.map(e=>'- '+e).join('\n'):'本次控件内试排、控件下实绘、长引线、非车站广域微点、升档继承、拖动中零重排与松手一次完整绘制的断言全部通过。','',
    '重跑使用工程内 `scripts/audit-capital-paint.cjs`，分别运行 `before`、`after` 生成同镜统计。两阶段另传入相同输出目录，分别用 `--extra` 采集邻档及开栏、用 `--layer-check` 采集按钮同镜及两条独立拖动路径。候选再运行 `--sentinel` 采集按住时像素。最后运行 `report` 校验数值与原窗。所有原始指标及各镜头的地点编号见 [修前数据](地图实测-before.json) 与 [候选数据](地图实测-after.json)。');
  fs.writeFileSync(path.join(out,'地图绘制与拖动实测.md'),intro.join('\n')+'\n');
  if(issues.length)throw Error(issues.join('\n'));
  console.log('Confirmed '+keys.length+' paired views and '+pictures.length+' original-window comparisons.');
}
if(phase==='report')report().catch(e=>{console.error(e);process.exitCode=1;});
