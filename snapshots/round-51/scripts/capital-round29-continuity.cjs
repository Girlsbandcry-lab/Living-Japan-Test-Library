'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const out=path.resolve(process.argv[2] || 'docs/轮次交接/assets/round29');
const checkLowOnly=process.argv.includes('--low-only');
process.env.LJ_PAINT_BASELINE_REF='9854e2e';
process.argv=[process.execPath,path.resolve('scripts/audit-capital-paint.cjs'),'after',out,'--matrix=desktop','--map-members','--density=shops'];
const probe=require('./capital-member-picks.cjs'),original=probe.instrument;
probe.instrument=source=>original(source).replace('function render() {',`function render() {
  window.__continuityReady=()=>!wheelActive&&wheelFrame===null&&pendingRefresh===null&&readingView===null&&!drag&&!pinch;
  window.__continuityTrace=(id)=>{
    const q=visible.find(e=>e.id===id) || viewportAnchors.find(e=>e.id===id);
    return {id,inWorker:visible.some(e=>e.id===id),anchor:viewportAnchors.some(e=>e.id===id),name:q?.name,kind:q?.kind,position:q?screenPoint(q):null,
       ownerKind:tenantBuildings[id]||null,buildingKind:buildingKinds[id]||null,rank:q?quotaProfile(q):null,layer:sourceLayers[id],written:q?!!bodyOf(q):null,star:q?!!favoriteOf(q):null,
       quotaDecision:(window.__density?.decisions || []).filter(step=>step.id===id),positionCheck:window.__probeR29?.[id] || null,
       lowNeighbours:q?labelHits.map(l=>({id:l.entity.id,name:l.entity.name,d:Math.hypot(...screenPoint(l.entity).map((v,i)=>v-screenPoint(q)[i]))})).sort((a,b)=>a.d-b.d).slice(0,4):[],
       marker:capitalMarkers.filter(m=>m.entity?.id===id).map(m=>({named:m.named,mini:!!m.standalone,r:m.radius,x:m.x,y:m.y})),dot:(window.__actualDotIds||[]).includes(id)};
  };
  window.__snapshotContinuity=()=>({view:getView(),controls:getPickObstacles(width,viewportHeight),size:[width,viewportHeight],theme,
       labels:[...new Set((window.__actualPlaceNames||[]))].sort(),groups:window.__memberMap().groups.filter(g=>g.chip).map(g=>g.ids.slice().sort().join('/')).sort(),
       rows:visible.map(e=>e.id).sort(),facilityGroups:[...facilityGroupsShown].sort()});`)
.replace('const paintLabel = label => {','window.__actualPlaceNames=[];const paintLabel = label => {')
.replace('if (!showLabel(label)) return;','if (!showLabel(label)) return;if(label.entity && !label.watermark)window.__actualPlaceNames.push(label.entity.id);')
.replace('const quotaRadius=(entity,profile)',`if (!visible.streetCheck){window.__probeR29={};window.__densityMode=true;window.__density={};window.__inspectDensityIds=['04GAI','07USN','07UTD'];}const observed29=id=>['04GAI','07USN','07UTD'].includes(id);
const record29=(id,prop,value)=>{if(!visible.streetCheck&&observed29(id))((window.__probeR29 ||= {})[id] ||= {})[prop]=value;};
const overlaps29=(index,rect)=>{const rows=[];index.forEachOverlap(rect,o=>{rows.push({id:o.id,kind:o.kind,left:o.left,top:o.top,right:o.right,bottom:o.bottom});});return rows;};
const quotaRadius=(entity,profile)`)
.replace('pool.push(candidate);','record29(entity.id,"offered",true);pool.push(candidate);')
.replace('let named=addNamedIcon(entity,...point,style,baseIcons,baseLabels,marker);',
 'if(observed29(entity.id))record29(entity.id,"nameAttempt",{radius,footprint,solid:overlaps29(solid,footprint),labels:overlaps29(placed,footprint)});let named=addNamedIcon(entity,...point,style,baseIcons,baseLabels,marker);')
.replace('if (miniCells.has(key)) continue;','record29(id,"priorMiniInCell",miniCells.has(key));if (miniCells.has(key)) continue;')
.replace('const badge=placeMarkGeometry(favoriteOf(entity),bodyOf(entity),x,y,0,{standalone:true});', '$& if(badge && observed29(id))record29(id,"miniAttempt",{box:badge,uncovered:labelFits(badge),withinTwoPixelsOfSolid:overlaps29(solid,badge),withinTwoPixelsOfLabel:overlaps29(placed,badge)});')
.replace('const dottedCells = new Set(), dottedIds = new Set(), stationSpots = new Set();','window.__actualDotIds=[];const dottedCells = new Set(), dottedIds = new Set(), stationSpots = new Set();')
.replace('dottedIds.add(dot.entity.id);','dottedIds.add(dot.entity.id);(window.__actualDotIds ||= []).push(dot.entity.id);');
probe.measure=async({page,f,aim,setFull,modules})=>{
 const file=path.join(out,'普通楼特色店与涩谷同镜验收.json'),report={modules,viewport:page.viewportSize(),paths:[],comparisons:[],shops:[]};
 if(fs.existsSync(file)){
   const previous=JSON.parse(fs.readFileSync(file,'utf8'));
   const gapCase=previous.shops?.find(s=>s.id==='07UTD'&&s.mode==='detail'&&s.scale===9.5&&!s.reached&&s.target.positionCheck?.miniAttempt);
   if(gapCase)report.priorClearance={map:previous.modules['src/national-map.js'],case:gapCase};
   else if(previous.priorClearance)report.priorClearance=previous.priorClearance;
 }
 fs.mkdirSync(out,{recursive:true});const write=()=>fs.writeFileSync(file,JSON.stringify(report,null,1)+'\n');
 const snapshot=()=>f.evaluate(()=>__snapshotContinuity());
 const wait=async()=>{await f.waitForFunction(()=>__continuityReady()&&__paintProbe.records.at(-1)?.scale===__inspectView().view.scale,null,{timeout:40000});await page.waitForTimeout(300);};
 const canvas=f.locator('.lj-map-surface canvas:visible').first();
 async function physical(p){const visual=await f.evaluate(()=>__memberMap()),b=await canvas.boundingBox();return {x:b.x+p.x*b.width/visual.w,y:b.y+p.y*b.width/visual.w};}
 async function tap(p){const at=await physical(p);await page.mouse.click(at.x,at.y);await page.waitForTimeout(380);}
 async function wheel(target){
  const cur=await f.evaluate(()=>__inspectView().view.scale),n=Math.max(1,Math.ceil(Math.abs(Math.log(target/cur))/.22));
  for(let i=0;i<n;i++){
   const from=await f.evaluate(()=>__inspectView().view.scale),d=-400*Math.log(target/from)/(n-i);
   if(Math.abs(d)<.00001)break;
   await page.mouse.wheel(0,d);await f.waitForFunction(prev=>Math.abs(__inspectView().view.scale/prev-1)>.00001,from,{timeout:7000});
  }
  await wait();return (await snapshot()).view.scale;
 }
 async function record(title){
  const s=await snapshot();const labeled=s.labels;const high=s.groups;const check={path:title,center:s.view.center,scale:s.view.scale,size:s.size,mode:s.view.mode,selected:s.view.selectedId,theme:s.theme,controls:s.controls,labels:labeled,groups:high,workerIDs:s.rows,facilityGroups:s.facilityGroups};
  report.paths.push(check);write();console.log(title,s.view.scale,labeled.length,high.length);
  if(report.paths.length>1){
    const ref=report.paths[0],diff=(a,b)=>a.filter(v=>!b.includes(v));
    const row={path:title,cameraPx:Math.hypot(...s.view.center.map((v,k)=>v-ref.center[k]))*s.view.scale,scaleDiff:s.view.scale-ref.scale,sameMode:ref.mode===check.mode,sameSelection:ref.selected===check.selected,sameControls:JSON.stringify(ref.controls)===JSON.stringify(s.controls),sameSize:JSON.stringify(ref.size)===JSON.stringify(s.size),scaleGte72:s.view.scale>=72,refScaleGte72:ref.scale>=72,lostNames:diff(ref.labels,labeled),newNames:diff(labeled,ref.labels),lostGroups:diff(ref.groups,high),newGroups:diff(high,ref.groups),lostRows:diff(ref.workerIDs,s.rows),newRows:diff(s.rows,ref.workerIDs),lostFacilityGroups:diff(ref.facilityGroups,s.facilityGroups),newFacilityGroups:diff(s.facilityGroups,ref.facilityGroups)};
    report.comparisons.push(row);write();console.log('delta',JSON.stringify({lost:row.lostNames,added:row.newNames,groupChanges:[row.lostGroups.length,row.newGroups.length],camPx:row.cameraPx,scaleDiff:row.scaleDiff,rows:[row.lostRows.length,row.newRows.length]}));
  }
  return s;
 }
 async function move(dx,dy,reverse){const box=await canvas.boundingBox();const x=Math.round(box.x+box.width*.44),y=Math.round(box.y+box.height*.45);await page.mouse.move(x+(reverse?dx:0),y+(reverse?dy:0));await page.mouse.down();await page.mouse.move(x+(reverse?0:dx),y+(reverse?0:dy),{steps:7});await page.mouse.up();await wait();}
 try {
  await setFull(true);
  if(checkLowOnly){
   const previous=JSON.parse(fs.readFileSync(file,'utf8'));
   assert.deepEqual(previous.modules,modules,'续测须与首次取景使用同版界面和地图');
   Object.assign(report,previous);delete report.error;
  }else{
  const center=await f.evaluate(()=>__memberXY('07TJH'));await aim({center,scale:9.5,mode:'ultra',viewHistory:[]});
  const b=await canvas.boundingBox();await page.mouse.move(Math.round(b.x+b.width/2),Math.round(b.y+b.height/2));
  for(const level of [18,35,72])await wheel(level);
  const first=await record('初次由9.5实滚入72');
  for(const level of [155,320,620,320,155,first.view.scale])await wheel(level);
  await record('实滚至620再退回');
  await aim({center:[center[0]+40,center[1]+30],scale:9.5,mode:'ultra',viewHistory:[]});await aim({center:first.view.center,scale:first.view.scale,mode:'ultra',viewHistory:[]});await record('其他视野直接恢复同镜');
  await move(58,24,false);await move(58,24,true);await record('实拖58与24像素往返');
  }
  const close=async()=>{const btn=f.locator('.lj-map-pick-list:visible .lj-map-pick-close');if(await btn.count())await btn.click();};
  const clear=async()=>{await close();if(await f.evaluate(()=>!!__inspectView().view.selectedId)){const blank=await f.evaluate(()=>__memberBlank());if(blank)await tap(blank);}};
  for(const [id,parent] of [['04GAI','04GAB'],['07USN','07USI'],['07UTD','07USP']]){
   const coords=await f.evaluate(key=>__memberXY(key),id);
   for(const mode of ['detail','ultra'])for(const scale of checkLowOnly?[9.5]:[9.5,35,72,155]){
    await clear();await aim({center:coords,mode,scale,viewHistory:[]});await wait();
    const scene=await f.evaluate(()=>__memberMap()),[target,owner]=await f.evaluate(ids=>ids.map(__continuityTrace),[id,parent]);
    const sameGroup=scene.groups.find(g=>g.chip&&g.ids.includes(id));const name=scene.labels.find(l=>l.id===id);
    const own=scene.markers.find(l=>l.id===id);const parentName=scene.labels.find(l=>l.id===parent);
    const mini=target.marker.find(m=>m.mini);
    const via=sameGroup?'数字角牌':name?'实绘店名':own?'自身图标':mini?'迷你章':parentName?'母楼目录':'无图上入口';
    const dest=sameGroup || name || own || mini || parentName;
    const chk={id,parent,name:target.name,mode,scale,startedSelected:scene.view.selectedId,target,owner,via,named:!!name,group:sameGroup?.ids,ownerNamed:!!parentName};
    if(dest){
      await tap(dest);const rows=()=>f.locator('.lj-map-pick-list:visible .lj-map-pick-row').evaluateAll(bs=>bs.map(b=>b.dataset.id));
      let hit=await f.evaluate(()=>__memberMap().view.selectedId),items=await rows();
      if(via==='母楼目录' && hit===parent && !items.length){await tap(dest);items=await rows();}
      chk.firstSelected=hit;chk.listIDs=items;
      const btn=f.locator('.lj-map-pick-list:visible [data-focus-key="entity-'+id+'"]');
      if(await btn.count()){await btn.first().click();await page.waitForTimeout(360);hit=await f.evaluate(()=>__memberMap().view.selectedId);}
      chk.selected=hit;chk.reached=hit===id;
    }else chk.reached=false;
    const previous=report.shops.findIndex(x=>x.id===id && x.scale===scale && x.mode===mode);
    if(previous<0)report.shops.push(chk);else report.shops[previous]=chk;
    write();console.log(id,scale,mode,via,chk.reached,'owner',chk.ownerNamed);
   }
  }
  const failures=report.comparisons.filter(c=>c.cameraPx>.02||Math.abs(c.scaleDiff)>.001||!c.sameControls||!c.sameMode||!c.sameSize||!c.sameSelection||c.lostNames.length||c.newNames.length||c.lostGroups.length||c.newGroups.length);
  report.assertions={equivalentPaths:failures.length===0,allShopClicks:report.shops.every(s=>s.reached),allShopDirect:report.shops.every(s=>s.via!=='母楼目录'&&s.reached),failedPaths:failures.map(f=>f.path)};
  write();assert.ok(report.assertions.equivalentPaths&&report.assertions.allShopDirect,JSON.stringify(report.assertions));
 }catch(e){if(!checkLowOnly || report.shops.length){report.error=e.message;write();}throw e;}
};
require('./audit-capital-paint.cjs');
