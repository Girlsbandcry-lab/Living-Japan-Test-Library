'use strict';
// Compare the original and a one-variable change in one real iframe, with panel geometry in canvas CSS pixels.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const mode=process.argv[2] || 'after',out=path.resolve(process.argv[3] || 'docs/轮次交接/assets/round29');
assert.ok(['before','after'].includes(mode));
const oldMap=process.argv[4] || process.env.LJ_RED_LABEL_BASELINE;
const resume=process.argv.includes('--resume');
const nearbyOnly=process.argv.includes('--neighbour-only');
const timingOnly=process.argv.includes('--timing-only');
const flight=process.argv.find(v=>v.startsWith('--flight='))?.split('=')[1];
const chooserInk=process.argv.find(v=>v.startsWith('--chooser-ink='))?.split('=')[1];
const layout=process.argv.find(v=>v.startsWith('--layout='))?.split('=')[1] || 'desktop';
const mobileFull=process.argv.includes('--full-mobile'), chooserKey=mobileFull?'mobileFull':layout;
const summarize=process.argv.includes('--summarize-flight');
const summarizeChooser=process.argv.includes('--summarize-chooser');
if(mode==='before'&&!oldMap)throw Error('请传修前 national-map.js 文件路径（第4个参数或 LJ_RED_LABEL_BASELINE）');
const srcBefore=mode==='before' && fs.readFileSync(oldMap,'utf8');
const flightMap=(flight==='before' || chooserInk==='before')&&fs.readFileSync(process.env.LJ_FLIGHT_REF,'utf8');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
function compareFlight(report){
 const before=report.flight.before,after=report.flight.after;
 assert.ok(before.completed&&after.completed);
 const rounds=r=>[r.earlierClickTiming.at(-1),r.clickTiming];
 const result=[];
 for(let i=0;i<2;i++){
   const a=before.targets[i].arrived,b=after.targets[i].arrived;
   for(const key of ['center','scale','selected','size','labels','groups'])assert.deepEqual(a[key],b[key],key);
   assert.deepEqual(after.targets[i].direct,b);assert.deepEqual(after.targets[i].repeated,b);
   assert.ok(b.nameHits.every(([id,...hits])=>hits.includes(id)));
   result.push({cache:i?'数次交互后同一画布复用':'新浏览器首次读取',names:b.labels.length,groups:b.groups.length,
     verifiedNameHits:b.nameHits.length,verifiedCountHits:b.countHits.length,
     actions:rounds(after)[i].map((n,index)=>{const p=rounds(before)[i][index];assert.deepEqual(n.initial,p.initial);assert.deepEqual(n.final,p.final);
       return {action:n.title,paints:[p.fullPaints,n.fullPaints],savedPaints:p.fullPaints-n.fullPaints,
         lastPaintMs:[p.lastPaintAfterInputMs,n.lastPaintAfterInputMs],viewportRequests:[p.workerDeltas.requests,n.workerDeltas.requests],workerRecalculations:[p.workerDeltas.recalculations,n.workerDeltas.recalculations]};})});
 }
 report.flight.comparison=result;
}
process.env.LJ_PAINT_BASELINE_REF='9854e2e';
process.argv=[process.execPath,path.resolve('scripts/audit-capital-paint.cjs'),'after',out,'--matrix='+layout,'--map-members','--view-back'];
const probe=require('./capital-member-picks.cjs'),base=probe.instrument;
probe.instrument=source=>{
 let code=base(flightMap || srcBefore || source);
 function replace(find,to){assert.ok(code.includes(find),'Missing render hook '+find);code=code.replace(find,to);}
 if(mode==='before'){
  const original='markActive(first,[],[capitalMapBaseName(first)+facilityLabelSuffix(first),...descriptions]);';
  replace(original,'if(window.__onlySelected29 && selected && !route.some(Boolean) && group.some(m=>m.id===selected.id))markActive(first,[],[capitalMapBaseName(selected)]);else '+original);
 }
 replace('function render() {',`function render() {const actionPaintStart=performance.now();
  window.__chooserObserve=()=>({labels:labelHits.map(h=>({id:h.entity.id,ids:h.group?.map(m=>m.id),rect:[h.left,h.top,h.right,h.bottom]})),canvases:[...container.querySelectorAll('canvas')].map(c=>({width:c.width,height:c.height,hidden:c.hidden})),preview:!!gestureRaster?.blit,blit:gestureRaster?.blit&&{x:gestureRaster.blit.x,y:gestureRaster.blit.y,zoom:gestureRaster.blit.zoom,obstacles:gestureRaster.blit.obstacles},full:window.__chooserFull||0,layouts:window.__chooserLayouts||0,partial:window.__chooserPartial||0});
  window.__runLabel29=()=>render();
  window.__hitLabel29=(x,y)=>{const r=hit([x,y]);return r?.capitalPickList?.map(m=>m.id) || (r?.id ? [r.id] : []);};
  window.__group29=()=>capitalMarkers.filter(m=>m.named && m.group && m.number).map(m=>({id:m.entity.id,n:m.entity.name,point:[m.x,m.y],ids:m.group.map(e=>e.id),names:m.group.map(e=>e.name),chip:[m.number.x,m.number.y]}));`);
 replace('const paintLabel = label => {','window.__ink29=[];const paintLabel = label => {');
 replace('if (!showLabel(label)) return;', 'if (!showLabel(label)) return;if(label.entity&&!label.watermark)window.__ink29.push({id:label.entity.id,text:label.text,red:!!label.selected,x:label.x,y:label.y,rect:{...label.rect},point:screenPoint(label.entity)});');
 replace('await flyFrom(start, current);','{window.__inFlight29=true;try{await flyFrom(start,current);}finally{window.__inFlight29=false;}}');
 replace('paintedView = { center: [...center], scale };','$& if(window.__selectedTiming)window.__selectedTiming.push({start:actionPaintStart,end:performance.now(),scale,center:[...center],animation:!!window.__inFlight29,selected:selected?.id||null,names:__ink29.map(l=>l.id).sort()});');
 if(chooserInk){
   replace('paintedView = { center: [...center], scale };','$& window.__chooserFull=(window.__chooserFull||0)+1;');
   replace('function paintCapitalScene(mapData, points, view, visible, controls) {','$& window.__chooserLayouts=(window.__chooserLayouts||0)+1;');
   if(chooserInk==='after')replace('ctx = ink;','$& if(!full)window.__chooserPartial=(window.__chooserPartial||0)+1;');
 }
 return code;
};
probe.measure=async({f,page,aim,setFull,modules})=>{
 fs.mkdirSync(out,{recursive:true});const name='选中红框与附近可点地点',file=path.join(out,name+'.json');
 const report=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{};
 const identity=(flightMap||srcBefore)?hash(flightMap||srcBefore):modules['src/national-map.js'];
 if(mode==='after' && !nearbyOnly && !timingOnly && !flight && !chooserInk && report.after?.observedMap!==identity && report.after?.completed){
   const former=report.after;(report.previousDeployments ||= {})[former.observedMap]={modules:former.served,clickTiming:former.clickTiming,summary:former.cases.map(c=>({title:c.title,effect:c.effect})),restoredNeighbour:former.restoredNeighbour};
 }
 if(nearbyOnly||timingOnly)assert.equal(report[mode]?.observedMap,identity,'只补实点时应匹配原镜头的程序版本');
 const run=(resume||nearbyOnly||timingOnly) && report[mode]?.observedMap===identity?report[mode]:{observedMap:identity,served:modules,expectedLayout:'1360×850 横版全图，控件开启状态随保存安装',cases:[]};
 if(resume && run.failure)(run.previousAttempts ||= []).push({completedCases:run.cases.map(s=>s.title),error:run.failure});
 if(chooserInk)((report.chooserInk ||= {})[chooserKey] ||= {})[chooserInk]=run;else if(flight)(report.flight ||= {})[flight]=run;else report[mode]=run;
 delete run.failure;delete run.skipped;
 const save=()=>{
   const current=chooserInk && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : report;
   if(chooserInk)((current.chooserInk ||= {})[chooserKey] ||= {})[chooserInk]=run;
   fs.writeFileSync(file,JSON.stringify(current,null,1)+'\n');
 };
 const cv=f.locator('.lj-map-surface canvas:visible').first(),sheet=f.locator('.lj-map-pick-list:visible').last();
 const setShort=async v=>{if(mode==='before')await f.evaluate(v=>{window.__onlySelected29=v;__runLabel29();},v);};
 async function tap(p){const box=await cv.boundingBox(),s=await f.evaluate(()=>__memberMap());const x=box.x+p[0]*box.width/s.w,y=box.y+p[1]*box.width/s.w;await page.mouse.click(x,y);await page.waitForTimeout(210);}
 async function close(){if(await sheet.isVisible())await sheet.locator('.lj-map-pick-close').click();}
 async function rows(){return sheet.locator('.lj-map-pick-row').evaluateAll(ns=>ns.map(n=>n.dataset.id));}
 async function pick(id){await sheet.locator('[data-focus-key="entity-'+id+'"]').click();await f.waitForFunction(id=>__memberMap().view.selectedId===id,id,{timeout:6000});await page.waitForTimeout(220);}
 async function group(ids){const gs=await f.evaluate(()=>__group29());return gs.find(g=>ids.every(id=>g.ids.includes(id)));}
 async function snap(key,p,includeSheet){
   return f.evaluate(({key,p,includeSheet})=>{
    const {view,w,h}=__memberMap(),canvas=document.querySelector('.lj-map-surface canvas:not([hidden])'),canvasBounds=canvas.getBoundingClientRect(),z=w/canvasBounds.width, list=document.querySelector('.lj-map-pick-list');
    const rx=r=>({left:(r.left-canvasBounds.left)*z,top:(r.top-canvasBounds.top)*z,right:(r.right-canvasBounds.left)*z,bottom:(r.bottom-canvasBounds.top)*z});
    const listRect=includeSheet&&list ? rx(list.getBoundingClientRect()) : null;
    const overlap=(a,b)=>{if(!b)return null;const width=Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left)),height=Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top));return {width,height,area:width*height};};
    const active=__ink29.filter(l=>l.red).map(l=>{const r=l.rect,b={left:r.left-4,right:r.right+4,top:r.top-2,bottom:r.bottom+2};
      return {text:l.text,id:l.id,rect:b,width:b.right-b.left,height:b.bottom-b.top,intersection:overlap(b,listRect),tail:[r.right-2,(r.top+r.bottom)/2],tailHit:__hitLabel29(r.right-2,(r.top+r.bottom)/2)};});
    return {key,view:{scale:view.scale,center:view.center,mode:view.mode,selected:view.selectedId},canvas:[w,h],listRect,active,
       ids:[...new Set(__ink29.map(l=>l.id))].sort(),names:__ink29.filter(l=>!l.red).map(l=>[l.id,l.text]),chipHit:__hitLabel29(...p)};
   },{key,p,includeSheet});
 }
 async function variant(c,key,short,screen){
   await close();await setShort(short);const g=await group(c.ids);assert.ok(g,c.title+' missing selected group');
   const v=await snap(key,g.chip,false);
   assert.ok(v.active.length,'no red label');assert.deepEqual([...v.chipHit].sort(),[...g.ids].sort());
   // Exercise the name as well as the numeric badge. Confirm menu item identity on the real DOM.
   await tap(v.active[0].tail);await sheet.waitFor({timeout:3500});const tailNames=await rows();await close();
   await tap(g.chip);await sheet.waitFor({timeout:3500});const actual=await rows();assert.deepEqual(actual,tailNames);
   const opened=await snap(key,g.chip,true);opened.names=v.names;opened.ids=v.ids;opened.tailList=tailNames;opened.actualList=actual;
   opened.chip=g.chip;opened.anchor=g.point;opened.listTitle=await sheet.locator('.lj-map-pick-title').innerText();
   opened.listEntries=await sheet.locator('.lj-map-pick-row').evaluateAll(rows=>rows.map(row=>{const n=row.querySelector('.lj-map-pick-name'),style=getComputedStyle(n),r=n.getBoundingClientRect();const range=document.createRange();range.selectNodeContents(n);return {id:row.dataset.id,name:n.textContent,current:row.querySelector('.lj-map-row-main')?.getAttribute('aria-current'),lineCount:range.getClientRects().length,width:r.width,height:r.height,whiteSpace:style.whiteSpace,overflow:style.textOverflow,scrollWidth:n.scrollWidth,clientWidth:n.clientWidth};}));
   if(mode==='after')assert.deepEqual(opened.listEntries.filter(e=>e.current&&e.current!=='false').map(e=>e.id),[c.target]);
   if(screen && mode==='after')await page.screenshot({path:path.join(out,'银座620倍-选中店与点选清单.png')});
   if(mode==='after'){await pick(c.target);assert.equal((await f.evaluate(()=>__memberMap())).view.selectedId,c.target);}
   else await close();
   return opened;
 }
 function difference(a,b){const names=x=>new Map(x.names),pa=names(a),pb=names(b);return {gained:[...pb].filter(([id])=>!pa.has(id)),lost:[...pa].filter(([id])=>!pb.has(id)),width:[a.active.map(l=>l.width),b.active.map(l=>l.width)],beforeOverlap:a.active.map(l=>l.intersection),afterOverlap:b.active.map(l=>l.intersection),identicalCamera:JSON.stringify(a.view)===JSON.stringify(b.view),identicalList:JSON.stringify(a.actualList)===JSON.stringify(b.actualList)};}
 async function markedRoles(){
   const a='04DV7',b='04H1C',ids=[a,b],center=await f.evaluate(id=>__memberXY(id),a);
   const rec=run.markedRoles={ids,states:[]};const camera=()=>aim({center,scale:620,mode:'ultra',viewHistory:[]});
   async function open(){const g=await group(ids);assert.ok(g,'数牌应保留两家');await tap(g.chip);await sheet.waitFor({timeout:4500});assert.deepEqual((await rows()).sort(),[...ids].sort());}
   async function select(id){await open();await pick(id);}
   async function toggleStar(){const btn=f.locator('[data-lj-map="toggle-favorite"]:visible').first();
     if(!await btn.count())await f.locator('[data-lj-map="collapse-card"]:visible,[data-lj-map="collapse-dock"]:visible').first().click();
     await btn.click();await page.waitForTimeout(350);}
   async function blank(){await close();const p=await f.evaluate(()=>__memberBlank());assert.ok(p);await tap([p.x,p.y]);await f.waitForFunction(()=>!__memberMap().view.selectedId);}
   async function state(title){await page.waitForTimeout(240);const s=await f.evaluate(ids=>{const v=__memberMap();return {selected:v.view.selectedId,route:v.route,groups:__group29().filter(g=>ids.every(id=>g.ids.includes(id))),labels:__ink29.filter(l=>ids.includes(l.id)).map(l=>({id:l.id,text:l.text,red:l.red})),markers:v.markers.filter(m=>ids.includes(m.id)).map(m=>({id:m.id,star:m.star,body:m.body}))};},ids);rec.states.push({title,...s});save();return s;}
   async function endpoint(id,role){await open();await sheet.locator('[data-row-id="'+id+'"][data-list-endpoint="'+role+'"]').click();await close();await page.waitForTimeout(300);}
   await close();await camera();await select(a);const before=await state('实点A收藏前');
   assert.ok(!before.markers.find(m=>m.id===a)?.star);
   await toggleStar();await camera();await blank();await camera();
   const normal=await state('收藏A后地图失焦');assert.equal(normal.groups[0].id,a);assert.ok(normal.markers.find(m=>m.id===a)?.star);
   await select(b);await camera();const chosen=await state('名册选B');assert.equal(chosen.groups[0].id,b);assert.equal(chosen.selected,b);assert.equal(chosen.markers.find(m=>m.id===b)?.star,false);assert.ok(chosen.labels.find(l=>l.id===b&&l.red));
   await open();rec.selectedRows=await sheet.locator('.lj-map-pick-row').evaluateAll(rows=>rows.map(r=>[r.dataset.id,r.querySelector('.lj-map-row-main').getAttribute('aria-current')]));
   assert.deepEqual(rec.selectedRows,[[a,null],[b,'true']]);await close();
   await blank();await camera();const restored=await state('B失焦后恢复A');assert.equal(restored.groups[0].id,a);assert.ok(restored.markers.find(m=>m.id===a)?.star);
   await endpoint(b,'origin');await camera();const origin=await state('只给B设起点');assert.equal(origin.route[0],b);assert.ok(origin.labels.some(l=>l.text.includes('起点')&&l.text.includes('ISE-UDON')));assert.ok(!origin.labels.some(l=>l.text.includes('和酒')||l.text.includes('选中')));
   await endpoint(a,'destination');await camera();const both=await state('B起点与A终点');assert.deepEqual(both.route,[b,a]);
   const words=both.labels.map(l=>l.text).join(' / ');assert.ok(words.includes('起点')&&words.includes('终点')&&words.includes('ISE-UDON')&&words.includes('和酒'));assert.equal(words.split('和酒').length,2);
   await open();rec.routeList=await rows();await close();
   const clear=f.locator('[data-lj-map="clear-route"]:visible').first();if(!await clear.count())await f.locator('[data-lj-map="collapse-card"]:visible,[data-lj-map="collapse-dock"]:visible').first().click();
   await clear.click();await camera();const cleared=await state('清空路线');assert.ok(cleared.route.every(id=>!id));assert.ok(!cleared.labels.some(l=>l.text.includes('起点')||l.text.includes('终点')));
   await select(a);await toggleStar();await blank();await camera();const unstared=await state('撤下测试收藏');assert.ok(!unstared.markers.some(m=>m.star));save();
 }
 async function restoredNeighbour(){
   const source=(flight?report.after.cases:run.cases).find(c=>c.title==='银座第一组'),id='04DU9';
   assert.ok(source.effect.gained.some(r=>r[0]===id));
   const original=(source.deployed || source.original).view;
   await close();
   if(await f.evaluate(()=>!!__memberMap().view.selectedId)){const p=await f.evaluate(()=>__memberBlank());if(p)await tap([p.x,p.y]);}
   await aim({center:original.center,scale:original.scale,mode:original.mode,viewHistory:[]});
   const stats=()=>f.evaluate(async()=>{const t=await(await parent.LivingJapanReady).catalog.workerStats();return [t.viewportRequests,t.viewportRecalculations,t.viewportExactHits,t.viewportEnvelopeHits];});
   async function timed(title,action){
     const before=await stats();
     const initial=await f.evaluate(()=>__memberMap().view);
     await f.evaluate(()=>{window.__selectedTiming=[];__matrix.calls=[];parent.__matrix.calls=[];__matrix.inputs={};});
     await action();await page.waitForTimeout(500);
     await f.waitForFunction(()=>__inspectView().ready);await f.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
     const observation=await f.evaluate(()=>{const input=__matrix.inputs.pointerup,now=performance.now(),times=__selectedTiming;window.__selectedTiming=null;
       return {fullPaints:times.length,frames:times.map(t=>({center:t.center,scale:t.scale,animation:t.animation,selected:t.selected,names:t.names,sinceInputMs:+(t.start-input).toFixed(1),paintMs:+(t.end-t.start).toFixed(1)})),lastPaintAfterInputMs:times.length?+(times.at(-1).end-input).toFixed(1):null,
         observationMs:+(now-input).toFixed(1),workerMessages:[...__matrix.calls,...parent.__matrix.calls].map(m=>({method:m.method,points:m.points||0}))};});
     const final=await f.evaluate(()=>__memberMap().view),after=await stats();(run.clickTiming ||= []).push({title,initial:{center:initial.center,scale:initial.scale,selected:initial.selectedId},final:{center:final.center,scale:final.scale,selected:final.selectedId},...observation,workerDeltas:Object.fromEntries(['requests','recalculations','exactHits','envelopeHits'].map((k,i)=>[k,after[i]-before[i]]))});save();
   }
   let menu=await group(source.ids);if(run.clickTiming?.length)(run.earlierClickTiming ||= []).push(run.clickTiming);run.clickTiming=[];
   await timed('未选中时打开原组数牌',async()=>{await tap(menu.chip);await sheet.waitFor({timeout:4000});});
   await timed('真实点击清单第二行选中04H1C',()=>pick(source.target));
   if(flight) {
     const capture=()=>f.evaluate(()=>{const m=__memberMap(),groups=m.groups.filter(g=>g.chip).sort((a,b)=>a.ids.join('/').localeCompare(b.ids.join('/'))),
       labels=[...__ink29].sort((a,b)=>a.id.localeCompare(b.id)||a.text.localeCompare(b.text));return {center:m.view.center,scale:m.view.scale,mode:m.view.mode,selected:m.view.selectedId,size:[m.w,m.h],
       labels:labels.map(l=>[l.id,l.text]),groups:groups.map(g=>g.ids.join('/')),nameHits:labels.map(l=>[l.id,...__hitLabel29(l.rect.right-2,(l.rect.top+l.rect.bottom)/2)]),
       countHits:groups.map(g=>[g.ids,...__hitLabel29(g.x,g.y)])};});
     const arrived=await capture();
     menu=await group(source.ids);await tap(menu.chip);await sheet.waitFor({timeout:4000});
     await timed('在精确终点重选同一行',()=>pick(source.target));
     const repeated=await capture();assert.deepEqual(repeated,arrived,'原位同选必须保留原画面');
     await aim({center:[arrived.center[0]+12,arrived.center[1]+7],scale:35,mode:arrived.mode,viewHistory:[]});
     await aim({center:arrived.center,scale:arrived.scale,mode:arrived.mode,viewHistory:[]});
     await f.evaluate(()=>__runLabel29());
     const direct=await capture();const item={arrived,direct,repeated,same:JSON.stringify(direct)===JSON.stringify(arrived)};(run.targets ||= []).push(item);save();
     assert.deepEqual(direct,arrived,'精确目标恢复的实绘名称与角牌成员应逐一相同');return;
   }
   if(timingOnly)return;
   await aim({center:original.center,scale:original.scale,mode:original.mode,viewHistory:[]});menu=await group(source.ids);await tap(menu.chip);await sheet.waitFor({timeout:4000});
   const test=await f.evaluate(id=>{const target=__ink29.find(l=>l.id===id),r=target?.rect;if(!r)return null;
     const p=[(r.left+r.right)/2,(r.top+r.bottom)/2],map=__memberMap(),canvas=Array.from(document.querySelectorAll('.lj-map-surface canvas')).find(n=>n.offsetWidth),b=canvas.getBoundingClientRect(),ratio=b.width/map.w;
     return {id,label:target.text,center:map.view.center,selected:map.view.selectedId,p,hit:__hitLabel29(...p),exposed:document.elementFromPoint(b.left+p[0]*ratio,b.top+p[1]*ratio)===canvas};},id);
   assert.ok(test?.exposed);assert.deepEqual(test.center,original.center);assert.equal(test.selected,original.selected);assert.ok(test.hit.includes(id));
   await tap(test.p);
   if(!await sheet.isVisible() && (await f.evaluate(()=>__memberMap().view.selectedId))!==id){test.firstTapDismissed=true;await tap(test.p);}
   if(await sheet.isVisible()){test.actualList=await rows();assert.ok(test.actualList.includes(id));await pick(id);}
   test.finalSelected=await f.evaluate(()=>__memberMap().view.selectedId);assert.equal(test.finalSelected,id);run.restoredNeighbour=test;save();
 }
 async function check(title,centerID,s,explicitIds,dynamic=0){
    if(resume && run.cases.some(c=>c.title===title))return;
    await close();await setShort(false);
    const center=await f.evaluate(id=>__memberXY(id),centerID);
    // The original receipt first selects the second row at 310 and reopens the same numbered position at 620.
    let initial=s===620?310:s;
    await aim({mode:'ultra',center,scale:initial,viewHistory:[]});
    let gs=await f.evaluate(()=>__group29());
    if(!explicitIds){await aim({mode:'ultra',center,scale:s,viewHistory:[]});gs=await f.evaluate(()=>__group29());
      const w=await f.evaluate(()=>__memberMap().w),h=await f.evaluate(()=>__memberMap().h);
      gs=gs.filter(g=>g.point[0]>w*.08&&g.point[0]<w*.92&&g.point[1]>h*.13&&g.point[1]<h*.85).sort((a,b)=>(b.names.join('').length-a.names.join('').length)||a.id.localeCompare(b.id));
    }
    let g=explicitIds?gs.find(g=>explicitIds.every(id=>g.ids.includes(id))):gs[dynamic];
    if(!g && explicitIds && initial!==s){initial=s;await aim({mode:'ultra',center,scale:s,viewHistory:[]});gs=await f.evaluate(()=>__group29());g=gs.find(g=>explicitIds.every(id=>g.ids.includes(id)));}
    if(!g){run.skipped??=[];run.skipped.push({title,reason:'筛选范围内没有该顺位可点角牌',available:(await f.evaluate(()=>__group29())).map(g=>[g.ids,g.names,g.point])});save();return;}
    const c={title,scale:s,centerID,ids:g.ids,target:explicitIds?.[1]||g.ids[1]};await tap(g.chip);await sheet.waitFor({timeout:3500});const opening=await rows();await pick(c.target);
    await aim({mode:'ultra',center,scale:s,viewHistory:[]});
    g=await group(c.ids);
    if(!g && !explicitIds && s<620){(run.skipped ||= []).push({title,ids:c.ids,target:c.target,reason:'选中后原角牌没有保留完整同组，不能作为同一角牌的长短文字对照',actual:await f.evaluate(()=>__group29().map(x=>x.ids))});save();return;}
    assert.ok(g);
    if((await f.evaluate(()=>__memberMap().view.selectedId))!==c.target){await tap(g.chip);await sheet.waitFor({timeout:3500});await pick(c.target);}
    c.preselection={scale:explicitIds?initial:s,list:opening};
    if(mode==='before'){c.original=await variant(c,'原版',false);c.textOnly=await variant(c,'仅换当前选中的名称',true);c.effect=difference(c.original,c.textOnly);}
    else {c.deployed=await variant(c,'修后实装',false,title==='银座第一组');const old=report.before?.cases.find(x=>x.title===title);if(old)c.effect=difference(old.original,c.deployed);}
    run.cases.push(c);save();console.log(c.title,s,c.effect?.width,'gained',c.effect?.gained,'lost',c.effect?.lost,'covered',c.effect?.afterOverlap);
 }
 try{
   await setFull(!chooserInk || layout!=='mobile' || mobileFull);
   if(chooserInk){await require('./capital-chooser-ink.cjs').measure({f,page,aim,run,save,layout,phase:chooserInk,mobileFull});run.completed=true;save();return;}
   if(flight){await restoredNeighbour();await restoredNeighbour();run.completed=true;if(flight==='after' && report.flight.before?.completed)compareFlight(report);save();return;}
   if(nearbyOnly || timingOnly){await restoredNeighbour();if(timingOnly)await restoredNeighbour();return;}
   await check('银座第一组','04DV7',620,['04DV7','04H1C']);
   await check('银座第二组','04D1G',620,['04D1G','04D4J']);
   await check('新宿南口代代木二丁目','085IB',620,null);
   if (run.cases.length<3)await check('新宿站密集街区155倍','05DK2',155,null);
   if(mode==='before' && !run.cases.some(c=>c.effect.gained.length || c.effect.lost.length) || mode==='after' && report.before?.cases?.length>4){
     await check('银座第一组310倍','04DV7',310,['04DV7','04H1C']);
   }
   assert.ok(run.cases.length>=3);
   for(const c of run.cases){assert.ok(c.effect.identicalCamera&&c.effect.identicalList,JSON.stringify([c.title,c.effect]));}
   if(mode==='after'){await markedRoles();await restoredNeighbour();}
   run.completed=true;save();
 }catch(e){run.failure=e.message;save();throw e;}
};
if(summarize || summarizeChooser){const file=path.join(out,'选中红框与附近可点地点.json'),report=JSON.parse(fs.readFileSync(file,'utf8'));
  if(summarizeChooser)require('./capital-chooser-ink.cjs').summarize(report);else compareFlight(report);
  fs.writeFileSync(file,JSON.stringify(report,null,1)+'\n');}
else require('./audit-capital-paint.cjs');
