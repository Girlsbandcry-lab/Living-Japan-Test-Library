const path=require('node:path');
process.env.LJ_PAINT_BASELINE_REF='9854e2e';
const phase=process.argv[2]||'after',layout=process.argv[3]||'desktop',out=path.resolve(process.argv[4]||'docs/轮次交接/assets/round29');
process.argv=[process.execPath,path.resolve('scripts/audit-capital-paint.cjs'),phase,out,'--matrix='+layout,'--map-members'];
const probe=require('./capital-member-picks.cjs'),base=probe.instrument;
probe.instrument=source=>base(source)
.replace('function render() {', `function render() {
  const start29=performance.now();
  window.__r29names=[];
  window.__r29ready=()=>!wheelActive && wheelFrame===null && pendingRefresh===null && readingView===null;
  window.__r29scene=()=>({
    v:getView(), names:window.__r29names, rows:visible.length,
    groups:capitalClusters.map(c=>c.members.map(e=>e.id))
      .concat(capitalMarkers.filter(m=>m.group).map(m=>m.group.map(e=>e.id)))
  });`)
.replace('if (!showLabel(label)) return;',
  'if (!showLabel(label)) return; if(label.entity?.id)window.__r29names.push(label.entity.id);')
.replace('paintedView = { center: [...center], scale };',
  'paintedView = { center: [...center], scale };(window.__timings29 ||= []).push({start:start29,end:performance.now(),held:!!drag?.moved});');
probe.measure=async({page,f,aim,setFull})=>{
 await setFull(true);
 await f.evaluate(()=>{addEventListener('wheel',e=>{if(e.isTrusted)window.__r29wheel=(window.__r29wheel||0)+1;},{capture:true,passive:true});});
 const cap=f.locator('.lj-map-surface canvas:visible').first(),b=await cap.boundingBox();
 const step=async(target)=>{
   const prev=await f.evaluate(()=>__inspectView().view.scale);
   const ratio=Math.log(target/prev),count=Math.ceil(Math.abs(ratio)/.225),dy=-400*ratio/count;
   for(let j=0;j<count;j++){
     const before=await f.evaluate(()=>__inspectView().view.scale);
     await page.mouse.wheel(0,dy);
     await f.waitForFunction(n=>Math.abs(__inspectView().view.scale/n-1)>.0005,before,{timeout:2000});
   }
   // Capture the completed stable street view. Save actual scale in case a camera rollback applies.
   await f.waitForFunction(()=>__r29ready() && __paintProbe.records.at(-1)?.scale===__inspectView().view.scale,null,{timeout:12000});

 };
 const results=[];
 const workerCounters=()=>f.evaluate(async()=>{
   const stats=await (await parent.LivingJapanReady).catalog.workerStats();
   return Object.fromEntries(['viewportRequests','viewportRecalculations','viewportExactHits','viewportEnvelopeHits','viewportSpatialFileReads','viewportMediumTileReads','streetAlternateRequests'].map(key=>[key,stats[key]||0]));
 });
 async function measure(site,action,run,event){
  const previous=await workerCounters();
  await f.evaluate(()=>{
    window.__timings29=[];__matrix.calls=[];parent.__matrix.calls=[];
    window.__r29frames=[];
    const tick=stamp=>{if(window.__r29tracking){window.__r29frames.push(stamp);window.__r29raf=requestAnimationFrame(tick);}};
    window.__r29tracking=true;window.__r29raf=requestAnimationFrame(tick);
  });
  await run();await f.waitForFunction(()=>__r29ready());
  await f.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
  const sample=await f.evaluate(event=>{
   window.__r29tracking=false;cancelAnimationFrame(window.__r29raf);
   const lastInput=__matrix.inputs[event],frames=__r29frames.filter(t=>t<=lastInput);
   const activeFrameMs=frames.slice(1).map((t,i)=>+(t-frames[i]).toFixed(1));
   const p=__timings29.at(-1),calls=[...parent.__matrix.calls,...__matrix.calls],s=__r29scene();
   return {activeFrameMs,scale:s.v.scale,center:s.v.center,names:s.names.sort(),groups:s.groups.map(g=>g.sort().join('/')).sort(),rows:s.rows,paints:__timings29.length,held:__timings29.filter(p=>p.held).length,viewport:calls.filter(c=>c.method==='viewport').length, transferred:calls.filter(c=>c.method==='viewport').reduce((sum,c)=>sum+(c.points||0),0),alternates:calls.filter(c=>c.method==='streetAlternates').length,paintMs:p?+(p.end-p.start).toFixed(1):null,releaseMs:p?+(p.end-__matrix.inputs[event]).toFixed(1):null};},event);
  const current=await workerCounters();
  const work=Object.fromEntries(Object.keys(current).map(k=>[k,current[k]-previous[k]]));
  results.push({site,action,...sample,work});
 }
 for(const site of ['07TJH','04DV7','00XAW']){
  const center=await f.evaluate(id=>__memberXY(id),site);await aim({center,scale:9.5,mode:'ultra',viewHistory:[]});
  const x=b.x+b.width/2,y=b.y+b.height/2;await page.mouse.move(x,y);
  for(const s of site==='07TJH'?[18,35,72,155,320,620,320,155,72,35,18,9.5]:[18,35,72,35,18,9.5])await measure(site,'wheel',()=>step(s),'wheel');
  for(const dx of [55,-55])await measure(site,'drag',async()=>{await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y+dx/5,{steps:5});await page.mouse.up();},'pointerup');
 }
 require('node:fs').mkdirSync(out,{recursive:true});
 require('node:fs').writeFileSync(path.join(out,'滚轮拖动-'+phase+'-'+layout+'.json'),JSON.stringify(results)+'\n');
 console.log(phase,layout,results.length);
};
require('./audit-capital-paint.cjs');
