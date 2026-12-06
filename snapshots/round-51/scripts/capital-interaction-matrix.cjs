/* Browser interaction matrix for audit-capital-paint.cjs --matrix=desktop|portrait|mobile.
   Browser instrumentation is read-only. Use node scripts/capital-interaction-matrix.cjs to recheck all JSONs. */
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
function monitor(){
  const m=window.__matrix={inputs:{},previews:0,calls:[]};
  m.rotationPaint=(canvas,points,awaiting)=>{
    const record=window.__rotation;
    if (!record) return;
    // Reading the live canvas can switch Chromium's raster backend and alter antialiasing.
    const copy=record.copy ||= document.createElement('canvas');
    if (copy.width!==canvas.width) copy.width=canvas.width;
    if (copy.height!==canvas.height) copy.height=canvas.height;
    const ctx=copy.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(canvas,0,0);
    const bytes=ctx.getImageData(0,0,copy.width,copy.height).data;
    const row={at:performance.now()-record.start,width:copy.width,height:copy.height,points,awaiting};
    record.frames.push(row);
    record.hashes.push(crypto.subtle.digest('SHA-256',bytes).then(hash=>{
      row.sha256=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
    }));
  };
  for(const event of ['wheel','click','pointerup','touchend'])addEventListener(event,e=>{
    if(e.isTrusted)m.inputs[event]=e.timeStamp;
  },{capture:true,passive:true});
  for(const event of ['pointerdown','pointermove','pointerup','click','dblclick','touchstart','touchend']){
    addEventListener(event,e=>{if(!window.__r27trace)return;const c=document.querySelector('.lj-map-surface canvas'),r=c?.getBoundingClientRect();
      const x=e.clientX??e.changedTouches?.[0]?.clientX,y=e.clientY??e.changedTouches?.[0]?.clientY;
      window.__r27trace.push({type:e.type,detail:e.detail??null,trusted:e.isTrusted,at:e.timeStamp,client:[x,y],local:r?[x-r.x,y-r.y]:null,pointer:e.pointerType,
        id:e.pointerId,target:e.target?.localName,targetClass:e.target?.className,targetRole:e.target?.dataset?.ljMap,scale:window.__inspectView?.().view.scale,hit:r&&window.__r27Hit?__r27Hit(x-r.x,y-r.y):null});
    },{capture:true,passive:true});
  }
  const native=Worker.prototype.postMessage;
  const watched=new WeakMap();
  Worker.prototype.postMessage=function(message,...rest){
    if(window.__r27Chain && message?.method && message.method!=='stats')m.methods[message.method]=(m.methods[message.method]||0)+1;
    if(message?.method==='viewport' || message?.method==='streetAlternates'){
      if(message.method==='viewport')m.worker=this;
      let pending=watched.get(this);
      if(!pending){pending=new Map();watched.set(this,pending);
        this.addEventListener('message',event=>{
          const record=pending.get(event.data?.id);if(!record)return;
          record.end=performance.timeOrigin+performance.now();const value=event.data.result;
          record.points=Array.isArray(value?.entities)?value.entities.length:Array.isArray(value?.rows)?value.rows.length:null;
          if(m.captureIds && value?.entities?.length<3000)record.ids=value.entities.map(row=>row.id).sort();
          pending.delete(event.data.id);
        });
      }
      const record={method:message.method,start:performance.timeOrigin+performance.now()};
      pending.set(message.id,record);m.calls.push(record);if(m.calls.length>120)m.calls.shift();
    }
    return native.call(this,message,...rest);
  };

}
async function measure({root,out,scratch,page,f,c,aim,setFull,modules,layout,errors,phase}){
  const mobile=layout==='mobile',cdp=mobile?await c.newCDPSession(page):null;
  const {CAPITAL_ZOOM_STEPS,CAPITAL_FULL_BOUNDS,capitalFitScale}=await import(pathToFileURL(path.join(root,'src/map-levels.js')).href);
  const round29=process.argv.includes('--round29-matrix');
  const result={layout,viewport:page.viewportSize(),steps:CAPITAL_ZOOM_STEPS,modules,runs:[],errors};
  const dest=path.join(out,'三端交互-'+layout+'.json');
  const actual=await f.evaluate(()=>document.body.dataset.layout);
  // Both tall layouts use the same portrait template. Confirm the outer host's actual layout independently.
  const outer=await page.locator('#living-japan-viewport').getAttribute('data-layout');
  if(outer!==layout)throw Error('Host selected '+outer+' for '+layout);
  result.template=actual;result.effectiveLayout=outer;
  const save=()=>fs.writeFileSync(dest,JSON.stringify(result,null,1)+'\n');
  async function stats(){
    return f.evaluate(async()=>{
      const w=window.__matrix.worker || parent.__matrix.worker;if(!w)return null;
      const id='r27-stats-'+String(performance.now())+Math.random();
      return new Promise((ok,bad)=>{const timer=setTimeout(()=>{w.removeEventListener('message',got);bad(Error('Worker counters timed out'));},6000);
        function got(e){if(e.data?.id===id){clearTimeout(timer);w.removeEventListener('message',got);const t=e.data.result;
          ok([t.viewportRequests,t.viewportRecalculations,t.viewportExactHits,t.viewportEnvelopeHits,t.viewportPointReuses,t.viewportCanonicalScans,t.viewportSpatialFileReads,t.viewportMediumTileReads,t.probeStages]);}}
        w.addEventListener('message',got);w.postMessage({id,method:'stats',args:[]});
      });
    });
  }
  const counterNames=['requests','recalculations','exactHits','envelopeHits','pointReuses','canonicalScans','spatialReads','mediumReads'];
  result.counterNames=counterNames;
  async function pose(){
    return f.evaluate(()=>{const {view,frame,w,h,selected}=__inspectView();return {scale:view.scale,center:view.center,selected,mode:view.mode,w,h,frame};});
  }
  async function hitPoint(){
    const bounds=await f.locator('.lj-map-surface canvas:visible').first().boundingBox();
    const local=await f.evaluate(()=>{
      const canvas=document.querySelector('.lj-map-surface canvas'),r=canvas.getBoundingClientRect();
      const a=__inspectView(),fr=a.frame;let best=null;
      const ok=(x,y)=>{const n=document.elementFromPoint(r.left+x,r.top+y);return n===canvas;};
      // Find a draggable patch which also admits a 32 px two-finger gesture.
      for(let y=25;y<Math.min(r.height,a.h)-14;y+=13)for(let x=26;x<r.width-26;x+=13){
        if(!ok(x,y)||!ok(x-20,y)||!ok(x+20,y)||!ok(x+11,y+7)) continue;
        const dist=(fr.x-x)**2+(fr.y-y)**2;
        if(!best||dist<best.dist)best={x,y,dist};
      } return best;
    });
    if(!local)throw Error('No visible pointer target '+layout);
    const inner=await f.locator('.lj-map-surface canvas:visible').first().evaluate(c=>[c.getBoundingClientRect().width,c.getBoundingClientRect().height]);
    return {x:bounds.x+local.x*bounds.width/inner[0],y:bounds.y+local.y*bounds.height/inner[1]};
  }
  async function touch(type,arr){
    await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:arr.map(([x,y,id])=>({x,y,id,radiusX:3,radiusY:3}))});
  }
  async function gesture(p,kind,dir,logMotion,travel){
    if(kind==='drag'){
      const [dx,dy]=travel || [11*dir,7*dir];
      if(mobile){await touch('touchStart',[[p.x,p.y,1]]);
        await touch('touchMove',[[p.x+dx/2,p.y+dy/2,1]]); await page.waitForTimeout(20);
        await touch('touchMove',[[p.x+dx,p.y+dy,1]]);await page.waitForTimeout(23);await touch('touchEnd',[]);
      }else{await page.mouse.move(p.x,p.y);await page.mouse.down();await page.mouse.move(p.x+dx,p.y+dy,{steps:2});await page.waitForTimeout(25);await page.mouse.up();}
    }else if(kind==='pick'){
      if(mobile)await page.touchscreen.tap(p.x,p.y);else await page.mouse.click(p.x,p.y);
    }else if(kind==='bookmark'){
      if(mobile)await p.button.tap();else await p.button.click();
    }else if(kind==='continuous'){
      if(mobile){
        const initial=17,last=17*Math.exp(logMotion*dir);
        await touch('touchStart',[[p.x-initial,p.y,1],[p.x+initial,p.y,2]]);
        await touch('touchMove',[[p.x-last,p.y,1],[p.x+last,p.y,2]]);await page.waitForTimeout(30);await touch('touchEnd',[]);
      }else{await page.mouse.move(p.x,p.y);await page.mouse.wheel(0,-400*dir*logMotion);}
    }else{
      const button=f.locator('[data-lj-map="'+(dir>0?'zoom-in':'zoom-out')+'"]:visible').first();
      if(await button.count()===0)throw Error('Visible zoom control missing');
      if(mobile)await button.tap();else await button.click();
    }
  }
  async function observe(kind,dir,p,logMotion=.095,travel){
    const before=await pose(),base=await stats();
    await f.evaluate(()=>{__paintProbe.records=[];__matrix.previews=0;__matrix.inputs={};__matrix.calls=[];parent.__matrix.calls=[];});
    if(round29 && kind==='continuous')await f.evaluate(()=>{window.__r29WheelEvents=[];});
    const chain=process.argv.includes('--timing-chain');
    if(chain)await f.evaluate(()=>{for(const w of new Set([window,parent])){w.__r27Chain=[];w.__r27FacilityCalls=0;w.__r27HydrationYields=0;w.__r27YieldMs=0;w.__matrix.methods={};}});
    await gesture(p,kind,dir,logMotion,travel);
    const event=['discrete','bookmark'].includes(kind)?'click':mobile?'touchend':kind==='continuous'?'wheel':'pointerup';
    await f.waitForFunction(ev=>Number.isFinite(__matrix.inputs[ev]),event,{timeout:3500});
    await f.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
    await f.waitForFunction(()=>!__inspectView().busy,null,{timeout:15000});
    await f.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
    if((kind==='pick'||kind==='bookmark')&&p.expected)await f.waitForFunction(id=>__inspectView().selected===id,p.expected,{timeout:1800}).catch(()=>{});
    if(kind==='bookmark'||kind==='pick'){await f.waitForFunction(()=>!__inspectView().busy,null,{timeout:15000});await f.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));}
    const frame=await f.evaluate(ev=>{
      const rows=__paintProbe.records,input=__matrix.inputs[ev],last=rows.at(-1);
      const calls=[...parent.__matrix.calls,...__matrix.calls].map(c=>({method:c.method,afterInput:c.start-performance.timeOrigin-input,roundTrip:c.end==null?null:c.end-c.start,points:c.points??null,untilPaint:c.end!=null&&last?performance.timeOrigin+last.startAt-c.end:null}));
      return {calls,fullPaints:rows.length,whileHeld:rows.filter(r=>r.pointer).length,previews:__matrix.previews,
        postInputWait:last?Math.max(0,last.startAt-input):null,finalPaint:last?.ms??null,nextFrameAfterInput:last?.presentAt!=null?Math.max(0,last.presentAt-input):null,
        postInputRaster:last?.endAt!=null?Math.max(0,last.endAt-input):null,
        coveredDots:last?.blockedDots??null,coveredIcons:last?.coveredIcons??null,coveredTrials:last?(last.coveredNamed+last.coveredLabels):null};
    },event);

    const chainData=chain?await f.evaluate(()=>{
      const w=[...new Set([window,parent])],raw=w.flatMap(o=>o.__r27Chain).sort((a,b)=>a[1]-b[1]);
      const methods=w.map(o=>({...o.__matrix.methods})),facility=w.reduce((a,o)=>a+o.__r27FacilityCalls,0),origin=raw[0]?.[1]||0;
      w.forEach(o=>{o.__r27Chain=null;});
      return {parts:raw.map(([k,t,d])=>[k,t-origin,d]),facility,methods};
    }):null;
    const after=await pose(),end=await stats();
    const limits=round29 && kind==='continuous' ? await f.evaluate(()=>window.__r29WheelEvents) : null;
    return {kind,dir,travel,input:event,expected:p.expected,selected:after.selected,from:before.scale,to:after.scale,fromCenter:before.center,toCenter:after.center,selectionChanged:before.selected!==after.selected,...(limits?.length?{limits}:{}),
      ...frame,...(chainData?{chain:chainData}:{}),workerStages:end?.[8]?.filter(stage=>!base?.[8]?.some(x=>x.t===stage.t)),work:base&&end?Object.fromEntries(counterNames.map((key,i)=>[key,end[i]-base[i]])):null};
  }
  async function visibleTarget() {
    return f.evaluate(()=>{
      const canvas=document.querySelector('.lj-map-surface canvas'),r=canvas.getBoundingClientRect();
      const rows=__paintProbe.records.at(-1)?.targets || [],selected=__inspectView().selected;
      const visible=(v,delta)=>[-delta,0,delta].every(dx=>[-delta,0,delta].every(dy=>
        document.elementFromPoint(r.x+v.x+dx,r.y+v.y+dy)===canvas));
      const pick=rows.filter(v=>v.id!==selected && visible(v,9) && __r27Hit(v.x,v.y)===v.id)
        .sort((a,b)=>Math.hypot(a.x-r.width*.48,a.y-r.height*.42)-Math.hypot(b.x-r.width*.48,b.y-r.height*.42))[0];
      return pick?{...pick,n:rows.length,width:r.width,height:r.height}:{n:rows.length};
    });
  }
  if (process.argv.includes('--rotate-phone')) {
    const rotations=[];
    const fonts=process.argv.find(a=>a.startsWith('--rotation-fonts='))?.split('=')[1];
    const readFrame=()=>f.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    for (const full of [false,true]) {
      await setFull(full);
      for (const mode of ['map','detail','ultra']) {
        console.log('Phone rotation',full?'full':'normal',mode);
        await aim({mode,scale:2.9,center:[613.5365,457.1977]});
        for (const [width,height] of [[844,390],[390,844]]) {
          const previous=await pose(),base=await stats();
          await f.evaluate(fonts=>{
            __paintProbe.records=[];
            if (fonts) window.__rotation={start:performance.now(),fonts:[],frames:[],hashes:[]};
          },fonts);
          await page.setViewportSize({width,height});
          await readFrame();
          await f.waitForFunction(()=>!__inspectView().busy);
          await readFrame();
          const pixels=fonts && await f.evaluate(async()=>{
            await document.fonts.ready;
            await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)));
            const r=window.__rotation;
            window.__rotation=null;
            await Promise.all(r.hashes);
            return {frames:r.frames,fonts:r.fonts};
          });
          const rotated=await pose(),end=await stats();
          const paints=await f.evaluate(()=>__paintProbe.records.map(row=>({ms:row.ms,names:row.names?.length})));
          const screen=await hitPoint();
          const pan=await observe('drag',1,screen,.095,[18,0]);
          const zoom=await observe('continuous',1,screen,.095);
          const target=await visibleTarget();
          const box=await f.locator('.lj-map-surface canvas:visible').first().boundingBox();
          const pick=target.id?await observe('pick',0,{x:box.x+target.x*box.width/target.width,y:box.y+target.y*box.height/target.height,expected:target.id}):null;
          rotations.push({full,mode,width,height,previous,rotated,paints,...(pixels?{pixels}:{}),
            resizeWork:Object.fromEntries(counterNames.map((key,i)=>[key,end[i]-base[i]])),pan,zoom,pick});
        }
      }
    }
    const filename=fonts?'手机转屏字体-'+fonts+'.json':'手机横竖旋转与点选.json';
    fs.writeFileSync(path.join(out,filename),JSON.stringify({modules,rotations},null,1)+'\n');
    if (rotations.length!==12) throw Error('转屏镜头数不符');
    for (const run of rotations) {
      const {previous,rotated,pan,zoom,pick}=run;
      if (previous.mode!==rotated.mode || previous.scale!==rotated.scale || previous.selected!==rotated.selected ||
          previous.center.some((coord,i)=>coord!==rotated.center[i]) || pan.whileHeld || pan.selectionChanged ||
          !(zoom.to>zoom.from) || !pick?.expected || pick.selected!==pick.expected)
        throw Error('旋转后相机、选中、拖动、缩放或点选异常 '+[run.full,run.mode,run.width]);
    }
    if (fonts==='after') {
      const before=JSON.parse(fs.readFileSync(path.join(out,'手机转屏字体-before.json')));
      if (before.rotations.length!==12) throw Error('转屏对照镜头数不符');
      for (const [i,row] of rotations.entries()) {
        const old=before.rotations[i],frames=row.pixels.frames,previous=old.pixels.frames;
        if (row.mode!==old.mode || row.full!==old.full || row.width!==old.width ||
            !frames.length || !previous.length || frames[0].sha256!==previous[0].sha256 ||
            frames.at(-1).sha256!==previous.at(-1).sha256)
          throw Error('转屏首幅或末幅图像不一致 '+[row.full,row.mode,row.width]);
      }
    }
    return;
  }
  if(process.argv.includes('--worker-fields')){
    await setFull(true);
    const snapshots=[];
    for(const mode of ['map','detail','ultra'])for(const scale of [.40921782051070416,.45]){
      for(const [site,center] of [['东京',[613.5365,457.1977]],['全境南',[534,700]]]){
        await aim({mode,scale,center});const shot=await f.evaluate(()=>{
          const last=__paintProbe.records.at(-1);return {center:last.center,scale:last.scale,mode:last.mode,
            names:last.names,painted:Object.values(last.members||{}).sort((a,b)=>a.id.localeCompare(b.id))};
        });
        snapshots.push({site,...shot});
      }
    }
    const fname='远景实绘设施字段-'+(process.argv.includes('--reference-worker')?'旧':'新')+'.json';
    fs.writeFileSync(path.join(out,fname),JSON.stringify({modules,snapshots},null,1)+'\n');
    if (!process.argv.includes('--reference-worker')) {
      const reference = JSON.parse(fs.readFileSync(path.join(out,'远景实绘设施字段-旧.json'),'utf8'));
      const candidate = JSON.parse(fs.readFileSync(path.join(out,fname),'utf8'));
      require('node:assert/strict').deepStrictEqual(candidate.snapshots,reference.snapshots,
        '同一中心及倍率下，地点编号、实绘顺序、成员数、母设施、正文及星标须与旧 Worker 相同');
    }
    return;
  }
  if(process.argv.includes('--touch-debug')){
    await setFull(false);await aim({mode:'schem',scale:.45,center:[613.5365,457.1977]});
    const info=await pose(),min=capitalFitScale(info.frame.width,info.frame.height);
    await aim({mode:'schem',scale:min,center:[613.5365,457.1977]});
    const p=await hitPoint();await f.evaluate(()=>{window.__r27trace=[];});
    const motions=[];
    for(const travel of [[-12,0],[12,0],[0,-12],[0,12]])motions.push(await observe('drag',1,p,.095,travel));
    await page.waitForTimeout(330);
    const motionTrace=await f.evaluate(()=>window.__r27trace);
    await aim({mode:'schem',scale:.14,center:[613.5365,457.1977]});
    const target=await f.evaluate(()=>{const c=document.querySelector('.lj-map-surface canvas'),r=c.getBoundingClientRect(),t=__paintProbe.records.at(-1).targets||[];
      const a=t.find(v=>v.id==='02OKG' && __r27Hit(v.x,v.y)===v.id) || t.find(v=>__r27Hit(v.x,v.y)===v.id);return {a,t,canvas:[r.x,r.y,r.width,r.height],vv:[visualViewport.offsetLeft,visualViewport.offsetTop,visualViewport.scale],window:[innerWidth,innerHeight]};});
    const box=await f.locator('.lj-map-surface canvas:visible').first().boundingBox(),fr=await (await f.frameElement()).boundingBox();
    const parentBox=await page.evaluate(()=>({vv:[visualViewport.offsetLeft,visualViewport.offsetTop,visualViewport.scale],size:[innerWidth,innerHeight],dpr:devicePixelRatio,iframes:[...document.querySelectorAll('#living-japan-viewport iframe')].map(f=>[f.offsetWidth,f.offsetHeight,f.getBoundingClientRect().width,f.getBoundingClientRect().height])}));
    await f.evaluate(()=>{window.__r27trace=[];});
    const click=target.a?await observe('pick',0,{x:box.x+target.a.x,y:box.y+target.a.y,expected:target.a.id}):null;
    const clickTrace=await f.evaluate(()=>window.__r27trace);
    await setFull(true);await aim({mode:'detail',scale:2.9,center:[613.5365,457.1977]});
    const ok=await visibleTarget(),tapRect=await f.locator('.lj-map-surface canvas:visible').first().boundingBox();
    const trueClick=ok.id?await observe('pick',0,{x:tapRect.x+ok.x*tapRect.width/ok.width,y:tapRect.y+ok.y*tapRect.height/ok.height,expected:ok.id}):null;
    await setFull(false);await aim({mode:'schem',scale:.14,center:[613.5365,457.1977]});
    const pReal=await hitPoint();await page.waitForTimeout(550);
    await f.evaluate(()=>{window.__r27trace=[];});
    const doubleFrom=await pose();await page.touchscreen.tap(pReal.x,pReal.y); await page.waitForTimeout(72);await page.touchscreen.tap(pReal.x,pReal.y);
    await page.waitForTimeout(600);const doubleTo=await pose(),doubleTrace=await f.evaluate(()=>window.__r27trace);
    const dump={p,min,box,fr,parentBox,target,click,clickTrace,trueClick,doubleFrom,doubleTo,doubleTrace,motions,motionTrace,modules};
    fs.writeFileSync(path.join(out,phase==='before'?'移动触控定位修前.json':'移动触控定位诊断.json'),JSON.stringify(dump,null,1)+'\n');console.log('DEBUG',dump.click?.expected,dump.click?.selected,dump.motionTrace.map(e=>[e.type,e.detail]));return;
  }
  if(process.argv.includes('--navigation')){
    const evidence={layout,viewport:page.viewportSize(),runs:[],modules}, file=path.join(out,'三端点选定位-'+layout+'.json');
    for(const full of [false,true]){
      await setFull(full);
      for(const mode of ['schem','map','detail','ultra']){
        await aim({mode,scale:.45,center:[613.5365,457.1977]});
        const start=await pose(),min=capitalFitScale(start.frame.width,start.frame.height);
        const steps=[min,...CAPITAL_ZOOM_STEPS.filter(n=>n>min+1e-6)], run={full,mode,visits:[]};evidence.runs.push(run);
        for(const [index,scale] of steps.entries()){
          await aim({mode,scale,center:[613.5365,457.1977]});
          let target=await visibleTarget(),fallback=null;
          if(!target.id){
            // Place a station actually rendered by this mode in the unobstructed map if the original close-up is empty.
            await aim({mode,scale:.28,center:[613.5365,457.1977]});
            const anchor=await f.evaluate(()=>{const t=__paintProbe.records.at(-1).targets||[],p=t.find(v=>v.id==='03YE5'&&!v.name)||t.find(v=>!v.name);
              return p?{id:p.id,world:__r27World(p.x,p.y)}:null;});
            if(anchor){
              const hinge=await hitPoint(),bounds=await f.locator('.lj-map-surface canvas:visible').first().boundingBox();
              const css=await f.locator('.lj-map-surface canvas:visible').first().evaluate(c=>[c.getBoundingClientRect().width,c.getBoundingClientRect().height]);
              const adjusted=[anchor.world[0]+(start.w/2-(hinge.x-bounds.x)*css[0]/bounds.width)/scale,anchor.world[1]+(start.h/2-(hinge.y-bounds.y)*css[1]/bounds.height)/scale];
              await aim({mode,scale,center:adjusted});target=await visibleTarget();fallback={reference:anchor.id,original:[613.5365,457.1977],adjusted};
            }else await aim({mode,scale,center:[613.5365,457.1977]});
          }
          const visit={scale,visibleTargets:target.n,fallback},box=await f.locator('.lj-map-surface canvas:visible').first().boundingBox();
          if(target.id){
            await f.evaluate(()=>{window.__r27trace=[];});visit.pick=await observe('pick',0,{x:box.x+target.x*box.width/target.width,y:box.y+target.y*box.height/target.height,expected:target.id});
            const trace=await f.evaluate(()=>{const t=window.__r27trace;window.__r27trace=null;return t;});
            if(visit.pick.expected!==visit.pick.selected)visit.pick.trace=trace;
            visit.pick.canvasInput=trace.some(e=>e.type==='pointerdown'&&e.target==='canvas');
          }
          const items=f.locator('[data-lj-map="favorite"].is-filled:visible'),count=await items.count();
          if(count){
            const n=index%count, button=items.nth(n),slot=Number(await button.getAttribute('data-map-favorite'));
            const expected=await f.evaluate(i=>{const st=parent.LivingJapanBridge.store.read(),s=(st.extensionUi?.favorites || st.livingJapanUIPreferences?.transitFavoritePlaces?.slots || [])[i];return s?.entityId || s?.endpoint?.id || null;},slot);
            const old=await pose();
            visit.jump=await observe('bookmark',0,{button,expected});visit.jump.slot=slot;visit.jump.oldMode=old.mode;
          }
          run.visits.push(visit);
        }
        fs.writeFileSync(file,JSON.stringify(evidence,null,1)+'\n');
        console.log('NAV',layout,full,mode,run.visits.filter(r=>r.pick?.expected===r.pick?.selected&&r.pick).length,run.visits.filter(r=>r.jump?.expected===r.jump?.selected&&r.jump).length,'of',steps.length);
      }
    }return;
  }
  if(process.argv.includes('--focus')){
    // Repeat the slowest settled interaction from each layout in a fresh, single browser context.
    const all=JSON.parse(fs.readFileSync(dest));
    const list=all.runs.flatMap(run=>run.actions.filter(a=>a.work?.recalculations && a.nextFrameAfterInput!=null)
      .map(row=>({row,full:run.full,mode:run.mode}))).sort((a,b)=>b.row.nextFrameAfterInput-a.row.nextFrameAfterInput);
    const anchorPath=path.join(out,'远景母体读取修前.json');
    const worst=layout==='desktop' && fs.existsSync(anchorPath)?JSON.parse(fs.readFileSync(anchorPath)):list[0];
    const samples=[],row=worst.source || worst.row;
    await f.evaluate(()=>{__matrix.captureIds=true;parent.__matrix.captureIds=true;});
    await setFull(worst.full);
    for(let i=0;i<(process.argv.includes('--timing-chain')?3:5);i++){
      await aim({mode:worst.mode,scale:row.from,center:row.fromCenter});
      const sample=await observe(row.kind,row.dir,await hitPoint(),Math.abs(Math.log(row.to/row.from)));
      const poseInfo=await f.evaluate(async()=>{const c=document.querySelector('.lj-map-surface canvas'), digest=await crypto.subtle.digest('SHA-256',c.getContext('2d').getImageData(0,0,c.width,c.height).data);
        const ids=[...parent.__matrix.calls,...__matrix.calls].filter(call=>Array.isArray(call.ids)).at(-1)?.ids;const paint=__paintProbe.records.at(-1);
        return {canvas:Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join(''),destinations:paint?.names,hitLabels:paint?.targets?.map(v=>[v.id,v.name]),ids};});
      samples.push({...sample,visual:poseInfo});
    }
    console.log('SINGLE',layout,worst.mode,worst.full,row.kind,samples.map(a=>[a.to,a.postInputWait,a.finalPaint,a.nextFrameAfterInput,a.work?.recalculations]));
    fs.writeFileSync(path.join(out,process.argv.includes('--timing-chain')?'竖版首访分段.json':process.argv.includes('--reference-worker')?'远景同镜旧Worker.json':'单窗慢项复核-'+layout+'.json'),JSON.stringify({layout,mode:worst.mode,full:worst.full,source:row,samples,modules},null,1)+'\n');return;
  }
  if(process.argv.includes('--round29-wheel-check')){
    const original=JSON.parse(fs.readFileSync(dest)),review=[];
    for(const run of original.runs){
      const matches=run.actions.filter(a=>a.kind==='continuous' && !a.edge && (a.to-a.from)*a.dir<1e-7);
      if(!matches.length)continue;
      await setFull(run.full);
      for(const row of matches){
        await aim({center:row.fromCenter,scale:row.from,mode:run.mode});
        const next=run.steps[run.steps.indexOf(row.stop)+row.dir];
        const motion=Math.min(.095,Math.abs(Math.log(next/row.from))*.4);
        const sample=await observe('continuous',row.dir,await hitPoint(),motion);
        review.push({full:run.full,mode:run.mode,stop:row.stop,dir:row.dir,fromCenter:row.fromCenter,
          from:sample.from,to:sample.to,limits:sample.limits||[]});
      }
    }
    fs.writeFileSync(path.join(out,'滚轮边界复核-'+layout+'.json'),JSON.stringify(review)+'\n');
    console.log('WHEEL GUARD',layout,review.length,review.filter(a=>a.limits.length).length);return;
  }
  const short=process.env.R27_MATRIX_SMOKE==='1';
  const modes=short?['ultra']:['schem','map','detail','ultra'];
  for(const full of short?[true]:[false,true]){
    await setFull(full);await page.waitForTimeout(240);
    for(const mode of modes){
      // Fix the initial center; every subsequent camera change in this run is driven by actual input.
      await aim({center:[613.5365,457.1977],scale:.45,mode});
      const info=await pose(),min=capitalFitScale(info.frame.width,info.frame.height);
      const steps=[min,...CAPITAL_ZOOM_STEPS.filter(n=>n>min+1e-6)];
      const start=short?steps.indexOf(.45):0,end=short?start+1:steps.length-1;
      await aim({center:[613.5365,457.1977],scale:steps[start],mode});
      const run={full,mode,bounds:info.frame,minimum:min,steps,actions:[],visits:[],failures:[]};
      result.runs.push(run);
      const p=await hitPoint();
      for(const dir of [1,-1]){
        let i=dir===1?start:end,last=dir===1?end:start;
        for(;;i+=dir){
          const current=await pose(),want=steps[i];
          run.visits.push({dir,target:want,scale:current.scale});
          if(Math.abs(current.scale-want)>Math.max(1e-6,want*.00001))run.failures.push({dir,target:want,actual:current.scale,reason:'按钮档位偏差'});
          const firstAction=run.actions.length;
          if(dir===1){
            const length=[12,28,46][i%3];
            for(const vector of [[-length,0],[length,0],[0,-length],[0,length]])
              run.actions.push(await observe('drag',Math.sign(vector[0] || vector[1]),p,.095,vector));
          }
          if(round29)for(const action of run.actions.slice(firstAction))action.stop=want;
          if(round29 && (dir===1 && i===start || dir===-1 && i===end)){
            const bound=await observe('continuous',-dir,p);
            run.actions.push({...bound,stop:want,edge:dir===1?'min':'max'});
          }
          if(i===last)break;
          const next=steps[i+dir], logMotion=Math.min(.095,Math.abs(Math.log(next/current.scale))*.4);
          const continuous=await observe('continuous',dir,p,logMotion);
          if(round29)continuous.stop=want;
          run.actions.push(continuous);
          if((continuous.to-continuous.from)*dir<1e-7)continuous.noScaleChange=true;
          for(let attempt=0;attempt<2;attempt++){
            const now=(await pose()).scale;
            if(Math.abs(now-next)<Math.max(1e-6,next*.00001))break;
            const discrete=await observe('discrete',Math.sign(next-now),p);
            if(round29)discrete.stop=want;
            run.actions.push(discrete);
            if(Math.abs(discrete.to-steps[i+dir])<Math.max(1e-6,steps[i+dir]*.00001))break;

          }
        }
      }
      if(round29){
        const [west,north,east,south]=CAPITAL_FULL_BOUNDS, cx=(west+east)/2,cy=(north+south)/2;
        for(const [edge,center,vector] of [['west',[west,cy],[24,0]],['east',[east,cy],[-24,0]],
          ['north',[cx,north],[0,24]],['south',[cx,south],[0,-24]]]){
          await aim({mode,scale:1.6,center});
          for(const moving of [1,-1]){
            const travel=vector.map(n=>n*moving), sample=await observe('drag',moving,p,.095,travel);
            run.actions.push({...sample,stop:1.6,edge,moving:moving===1?'out':'in'});
          }
        }
      }
      save();
      console.log('MATRIX',layout,full?'full':'normal',mode,'actions',run.actions.length,'visits',run.visits.length,'warnings',run.failures.length);
    }
  }
  if(errors.length)throw Error(errors.join('\n'));
}
module.exports={measure,monitor};

function reportMatrix() {
  const out=process.argv[2] || path.resolve(__dirname,'../docs/轮次交接/assets/round27/P1');
  const files=['desktop','portrait','mobile'].map(l=>JSON.parse(fs.readFileSync(path.join(out,'三端交互-'+l+'.json'))));
  const names={desktop:'电脑横版',portrait:'电脑竖版',mobile:'窄屏触控'},modes={schem:'动线',map:'舞台',detail:'选材',ultra:'排摸'};
  const acts={drag:'拖动',continuous:'滚轮／双指',discrete:'缩放按钮'};
  const texts=['# 三端逐级缩放、拖动与重算','',
    '在 8964 的真实首都圈地图逐项输入，电脑横竖两窗均为 1360 × 850，窄屏为 Chrome 的 390 × 844 触控设备模拟。每种布局都运行普通视图与全图，每个视图都遍历四个地图模式。各窗口底限取实际可用工作框。以该底限加上官方倍率表中所有高于底限的倍率为行程，逐级放大到 620，再逐级缩回。在每个上行停靠点实际按住、拖动、松手。相邻停靠点之间，先发一次真实滚轮或双指缩放，再点界面加减按钮对准标准倍率。',
    '',
    '每动作对比 Worker 原生统计。后端请求、真实重算、精确命中、范围复用、空间文件读取及中景切片读取分别保存。无完整绘制的动作按实保留，三个耗时字段为空。等待从最后一条相应的可信输入事件计划时间算到最终完整绘制开始；呈现代理取绘制后的下一次浏览器动画帧，衡量页面交付给合成器的机会。三套隔离浏览器可并行，因此耗时反映本次测试负载。单帧分段和 .6/P1 精细同镜对照见地图绘制报告。',
    '',
    '原始数据逐动作列出相机中心及倍率、完整绘制次数、按住期间重排次数、预览帧数、输入到绘制开始／绘完／下一动画帧时间及后台计数。单位为毫秒。零查询且仍需在新位置摆字的动作会保留其实际绘制次数。',
    '',
    '| 布局 | 视图 | 模式 | 实际底限 | 到达倍率数（上／下） | 最高倍率 | 实际拖动数 | 按住重排 | 误选 | 未命中目标 |',
    '|---|---|---|---:|---:|---:|---:|---:|---:|---:|'];
  const issues=[], all=[], tails=[];
  for(const data of files){
    if(data.runs.length!==8)issues.push(names[data.layout]+' 只完成 '+data.runs.length+' 组');
    for(const run of data.runs){
      const key=names[data.layout]+'/'+(run.full?'全图':'普通')+'/'+modes[run.mode];
      const hits=dir=>run.visits.filter(v=>v.dir===dir&&Math.abs(v.target-v.scale)<Math.max(.000001,v.target*.00001));
      const drag=run.actions.filter(r=>r.kind==='drag');
      const wrong=run.actions.filter(r=>r.selectionChanged).length;
      const held=drag.reduce((n,a)=>n+a.whileHeld,0);
      const polluted=run.actions.filter(r=>r.coveredDots || r.coveredIcons || r.coveredTrials);
      if(drag.some(a=>Math.abs(a.to-a.from)>1e-7))issues.push(key+' 拖动改变倍率 '+drag.filter(a=>Math.abs(a.to-a.from)>1e-7).length+' 次');
      if(run.failures.length || wrong || held || polluted.length)issues.push(key+' 停靠未中 '+run.failures.length+'、误选 '+wrong+'、按住重排 '+held+'、遮挡区异常 '+polluted.length);
      if(run.actions.some(r=>!r.work))issues.push(key+' 有动作缺后台计数');
      if(run.actions.some(a=>a.nextFrameAfterInput!=null && a.postInputRaster>a.nextFrameAfterInput+.001))issues.push(key+' 下一帧早于绘完');
      texts.push('| '+[names[data.layout],run.full?'全图':'普通',modes[run.mode],run.minimum.toFixed(5),hits(1).length+'／'+hits(-1).length,Math.max(...run.visits.map(r=>r.scale)).toFixed(2),drag.length,held,wrong,run.failures.length].join(' | ')+' |');
      for(const action of run.actions)all.push({...action,layout:data.layout,full:run.full,mode:run.mode});
    }
  }
  const quant=(a,q)=>{const v=a.filter(Number.isFinite).sort((x,y)=>x-y);return v.length?v[Math.max(0,Math.ceil(q*v.length)-1)]:null;};
  const stats=(rows,key)=>[.5,.95,1].map(q=>{const n=quant(rows.map(r=>r[key]),q);return n===null?'—':n.toFixed(1);}).join('／');
  texts.push('','## 各布局、模式与动作的等候、绘制与后台工作','','下表合并同一布局和模式下的普通与全图。三项耗时均按中位数／P95／最大排列。精确命中数和范围复用数分别记录，范围复用仍可能进行视口重算。','','| 布局·档 | 操作 | 次数 | 绘制前等候 | 最终完整绘制 | 到下一帧 | 请求／重算／精确命中／范围复用 | 完整绘制／预览 |','|---|---|---:|---:|---:|---:|---:|---:|');
  for(const layout of Object.keys(names))for(const mode of Object.keys(modes))for(const kind of Object.keys(acts)){
    const rows=all.filter(r=>r.layout===layout&&r.mode===mode&&r.kind===kind);
    const sums=['requests','recalculations','exactHits','envelopeHits'].map(k=>rows.every(r=>r.work)?rows.reduce((v,r)=>v+r.work[k],0):'缺');
    texts.push('| '+[names[layout]+'·'+modes[mode],kind==='continuous'?(layout==='mobile'?'双指':'滚轮'):acts[kind],rows.length,stats(rows,'postInputWait'),stats(rows,'finalPaint'),stats(rows,'nextFrameAfterInput'),
      sums.join('／'),rows.reduce((v,r)=>v+r.fullPaints,0)+'／'+rows.reduce((v,r)=>v+r.previews,0)].join(' | ')+' |');
  }
  const tail=all.filter(r=>Number.isFinite(r.nextFrameAfterInput)).sort((a,b)=>b.nextFrameAfterInput-a.nextFrameAfterInput).slice(0,3);
  for(const r of tail)tails.push(names[r.layout]+' '+(r.full?'全图':'普通')+' '+modes[r.mode]+' '+acts[r.kind]+' '+r.from.toFixed(2)+'→'+r.to.toFixed(2)+'，等候 '+r.postInputWait.toFixed(1)+'、最终绘制 '+r.finalPaint.toFixed(1)+'、下一动画帧 '+r.nextFrameAfterInput.toFixed(1)+' ms，后台请求 '+r.work?.requests+'、重算 '+r.work?.recalculations+'。');
  texts.push('','## 极端记录与断言','','按输入到下一动画帧选出最长三项。','',...tails.map(t=>'- '+t),'',
    '共有 '+all.length+' 个可信输入动作。保护或达边界而没有改变倍率的连续缩放有 '+all.filter(r=>r.noScaleChange).length+' 次，原表注明，后续通过加减按钮核对对应倍率。');
  if(issues.length)texts.push('',...issues.map(i=>'- '+i));else texts.push('','所有可达标准倍率正反往返均已核对。实际按住拖动完整重排、误选、控件下画点或圆标以及控件内试排均为零。');
  for(const layout of Object.keys(names))texts.push('','['+names[layout]+'逐动作 JSON](三端交互-'+layout+'.json)');
  texts.push('','## 每操作的后台重算及重复完整绘制','',
    '| 真实输入 | 总次数 | 完整绘制 1 次／2 次／其他 | 请求合计 | 真正重算合计 | 输入至下一帧中位／P95／最大 ms |',
    '|---|---:|---:|---:|---:|---:|');
  for(const kind of Object.keys(acts)){
    const group=all.filter(a=>a.kind===kind),sums=group.reduce((acc,a)=>[acc[0]+a.work.requests,acc[1]+a.work.recalculations],[0,0]);
    texts.push('| '+[acts[kind],group.length,[1,2].map(n=>group.filter(a=>a.fullPaints===n).length).concat(group.filter(a=>a.fullPaints!==1&&a.fullPaints!==2).length).join('／'),...sums,stats(group,'nextFrameAfterInput')].join(' | ')+' |');
  }
  const twice=all.filter(a=>a.kind==='continuous'&&a.fullPaints===2);
  const guarded=twice.filter(a=>a.layout!=='mobile'&&[155,320].includes(a.from)&&Math.abs(a.from-a.to)<.0001&&a.work.requests===1&&a.work.recalculations===1);
  texts.push('','连续输入中有 '+twice.length+' 项完整绘制两次，其中 '+guarded.length+' 项为电脑在 155 或 320 倍继续放大后，相机保护恢复原倍率。每项实际只请求和重算一次。');
  const read=name=>JSON.parse(fs.readFileSync(path.join(out,name+'.json')));
  texts.push('','## 四向拖动与点选、书签定位','',
    '每个上行停靠点向左、右、上、下各拖一次。按倍率轮换 12、28、46 像素。点选使用真实存在的圆标或文字，浏览器实际接收输入的元素也必须是画布。近景原本没有可点地点时，用同一档位将已在广域画出的车站移入可操作区域再点。各次补测都在 JSON 记录原始及替代镜头。书签按真实收藏槽轮换，结果与持久化前的正式收藏编号逐项对应。','',
    '| 布局 | 视图 | 模式 | 四向实拖 | 无移动／误缩放 | 地图点中／点按 | 换镜后点按 | 书签定位成功／点按 | 点选等候P50／P95／最大 | 定位等候P50／P95／最大 |',
    '|---|---|---|---:|---:|---:|---:|---:|---:|---:|');
  for(const layout of Object.keys(names)){
    const nav=read('三端点选定位-'+layout);if(nav.runs.length!==8)issues.push(names[layout]+' 点选未完成8组');
    for(const run of nav.runs){
      const obs=all.filter(a=>a.layout===layout&&a.full===run.full&&a.mode===run.mode&&a.kind==='drag');
      const still=obs.filter(a=>a.fromCenter.every((x,i)=>Math.abs(x-a.toCenter[i])<1e-7)).length,zoom=obs.filter(a=>Math.abs(a.to-a.from)>1e-7).length;
      const picks=run.visits.map(v=>v.pick).filter(Boolean), jumps=run.visits.map(v=>v.jump).filter(Boolean);
      const ok=picks.filter(v=>v.canvasInput&&v.expected&&v.expected===v.selected).length,found=jumps.filter(v=>v.expected&&v.expected===v.selected).length;
      const expected=files.find(v=>v.layout===layout).runs.find(v=>v.full===run.full&&v.mode===run.mode)?.steps.length;
      const alt=run.visits.filter(v=>v.fallback);
      if(still || zoom || ok!==expected || found!==expected)issues.push([layout,run.full,run.mode].join('/')+' 实拖不移动 '+still+'，拖动误缩放 '+zoom+'，地图点中 '+ok+'/'+expected+'，定位正确 '+found+'/'+expected);
      texts.push('| '+[names[layout],run.full?'全图':'普通',modes[run.mode],obs.length,still+'／'+zoom,ok+'／'+picks.length,alt.length,found+'／'+jumps.length,stats(picks,'postInputWait'),stats(jumps,'postInputWait')].join(' | ')+' |');
    }
    texts.push('','['+names[layout]+'逐次点选、定位、实际相机及后台统计](三端点选定位-'+layout+'.json)','');
  }
  const oldTouch=read('移动触控定位修前'), newTouch=read('移动触控定位诊断');
  texts.push('','## 窄屏拖动与真双击','',
    '在普通地图最小倍率上，用实际触摸输入向四个方向各拖 12 像素。Chrome 在第二次短拖后生成双击，.6 相机从 '+oldTouch.motions[0].from.toFixed(5)+' 变成 '+oldTouch.motions[1].to.toFixed(5)+'；候选四次松手倍率均为 '+newTouch.motions[0].to.toFixed(5)+'。单独测试双击地图空处，候选从 '+newTouch.doubleFrom.scale+' 放大至 '+newTouch.doubleTo.scale+'。点按正文地图圆标，预期 '+newTouch.trueClick?.expected+'，实际 '+newTouch.trueClick?.selected+'。另一个点落在分栏滑杆上，浏览器把输入交给滑杆并保持地图选择。','',
    '[修前可信输入序列](移动触控定位修前.json) · [候选可信输入序列](移动触控定位诊断.json)');
  if(!oldTouch.motions.some(a=>a.to!==a.from) || newTouch.motions.some(a=>a.to!==a.from) || newTouch.doubleTo.scale<=newTouch.doubleFrom.scale || !newTouch.trueClick?.expected || newTouch.trueClick.expected!==newTouch.trueClick.selected)issues.push('窄屏拖动与真双击断言未过');
  const oldFocus=read('远景同镜旧Worker').samples[0], nowFocus=read('单窗慢项复核-desktop').samples[0];
  const diag=[['.6 首次定位',read('远景母体读取修前').samples[0]],['第一次缩小读取范围',read('远景母体读取初修').samples[0]],['.6 同前端复测',oldFocus],['最终候选同前端',nowFocus]];
  texts.push('','## 远景慢读的成因与同镜复核','',
    '以下是从 0.45 倍滚回约 0.409 倍的舞台档。同镜两组都使用当前前端。改变 Worker 代码后打开新的浏览器上下文，先跑原表的同一个相机，再送同一个真实滚轮输入。','',
    '| 条件 | 检查设施组 | 成员读取 ms | 后台总往返 ms | 返回地点 | 输入到画完 ms |','|---|---:|---:|---:|---:|---:|');
  for(const [name,a] of diag){const stage=a.workerStages?.[0];texts.push('| '+[name,stage?.ownerCount??'—',stage?.parts.find(x=>x[0]==='read-members')?.[1]?.toFixed(1)??'—',a.calls?.[0]?.roundTrip?.toFixed(1)??'—',a.calls?.[0]?.points??'—',a.postInputRaster?.toFixed(1)??'—'].join(' | ')+' |');}
  const checks=['ids','destinations','hitLabels','canvas'].map(k=>[k,JSON.stringify(oldFocus.visual?.[k])===JSON.stringify(nowFocus.visual?.[k])]);
  if(checks.some(x=>!x[1]))issues.push('远景受测相机的数据或画面不一致');
  texts.push('','同镜检查后台返回的 '+(nowFocus.visual?.ids?.length||0)+' 个地点编号、实绘地标、'+(nowFocus.visual?.hitLabels?.length||0)+' 个环形标记或可见非空文字及最终画布像素。相等项为 '+checks.filter(x=>x[1]).map(x=>x[0]).join('、')+'。','',
    '[旧后台同镜](远景同镜旧Worker.json) · [最终后台同镜](单窗慢项复核-desktop.json) · [首次慢读原始](远景母体读取修前.json) · [中间候选原始](远景母体读取初修.json)');
  texts.push('','## 竖版与手机的慢项复访','',
    '从各端全档位矩阵中选择到下一帧最慢、确实触发后台重算的一项，打开新浏览器，复现同一倍率、同一相机、同一输入五次。下表第一次单列，其余四次取中位。','',
    '| 布局 | 档位与操作 | 条件 | 真实重算（合计） | 最后输入到开画 | 完整绘制 | 下一帧机会 |','|---|---|---|---:|---:|---:|---:|');
  for(const layout of ['portrait','mobile']){const v=read('单窗慢项复核-'+layout);
    for(const [title,group] of [['首次',v.samples.slice(0,1)],['后四次',v.samples.slice(1)]]){
      texts.push('| '+[names[layout],modes[v.mode]+' '+v.source.from.toFixed(3)+'→'+v.source.to.toFixed(3)+' '+acts[v.source.kind],title,
        group.reduce((n,x)=>n+x.work.recalculations,0),...['postInputWait','finalPaint','nextFrameAfterInput'].map(k=>quant(group.map(a=>a[k]),.5)?.toFixed(1)??'—')].join(' | ')+' |');
      if(group.some(a=>a.nextFrameAfterInput!=null&&a.postInputRaster>a.nextFrameAfterInput+.001))issues.push(names[layout]+' 单窗复核的下一帧早于绘完');
    }
    texts.push('','['+names[layout]+'五次慢项复访](单窗慢项复核-'+layout+'.json)','');
  }
  const chain=read('竖版首访分段').samples;
  const first=chain[0], phases=Object.fromEntries(first.chain.parts.map(p=>[p[0],p]));
  const ms=(a,b)=>(phases[b][1]-phases[a][1]).toFixed(1);
  const methods=first.chain.methods.reduce((out,context)=>{for(const [name,n] of Object.entries(context))out[name]=(out[name]||0)+n;return out;},{});
  texts.push('','## 电脑竖版首次进 0.45 倍的逐段等待','',
    '从选材档 '+first.from.toFixed(3)+' 倍点击加号到 '+first.to+' 倍。一并记录同一浏览器内目录客户端、地图、设施成员及 Worker 三处时间。以下为一次冷访问及相同镜头再次点击时的计数。','',
    '| 真正工作 | 冷访问 ms | 数量 |','|---|---:|---|',
    '| 后台视口往返 | '+first.calls[0].roundTrip.toFixed(1)+' | '+first.calls[0].points+' 条记录 |',
    '| 收到结果至完成目录整合 | '+ms('worker-received','catalog-return')+' | '+phases['catalog-return'][2][0]+' 个当前地点；其中逐地点整理 '+ms('geometry-ready','rows-hydrated')+' ms |',
    '| 探查设施组及启动成员读取 | '+ms('groups-enter','facility-ipc-wait')+' | '+phases['facility-ipc-wait'][2][0]+' 个母体，启动 '+phases['facility-ipc-wait'][2][1]+' 个读取任务 |',
    '| 等待设施分组返回 | '+ms('facility-ipc-wait','facility-ipc-ready')+' | 其中实际请求设施组 '+first.chain.facility+' 次，读同组成员 '+(methods.canonicalPeerRows||0)+' 次，后台批取简版实体 '+(methods.canonicalResolveLights||0)+' 次 |',
    '| 等待地理层级标签 | '+ms('groups-ready','breadcrumb-ready')+' | '+(phases['groups-ready'][2][1]?'已启动':'此倍率没有启动')+' |',
    '| 最后一次输入至开画／完整绘制 | '+first.postInputWait.toFixed(1)+'／'+first.finalPaint.toFixed(1)+' | '+first.fullPaints+' 次完整绘制 |','',
    '同相机再次点击的两次开画前等待分别为 '+chain.slice(1).map(a=>a.postInputWait.toFixed(1)).join('、')+' ms，均直接使用备好的视口和成员组。冷访问耗时集中在少量带标记的设施展开读取后，多批实际实体查询的等待。若继续优化，可单独比较按当前可见候选读取与合并后台成员查询，同时复核绘出的成员标记与抽屉。','',
    '[独占复测的真实阶段、请求种类和数量](竖版首访分段.json)');
  const oldFields=read('远景实绘设施字段-旧'),newFields=read('远景实绘设施字段-新');
  texts.push('','## 远景重算对实绘场馆的影响','',
    '东京和南侧两个视口在约 0.409 与 0.45 倍分别跑舞台、选材、排摸。每次真正画分类圆标时读取实体编号、名称、静态下级数、后台成员数、所属楼宇类型及收藏和正文标记。','',
    '| 镜头 | 档位 | 倍率 | .6／候选实体数 | 实绘实体、数量、归属及标记不同条数 |','|---|---|---:|---:|---:|');
  for(const [n,a] of oldFields.snapshots.entries()){
    const b=newFields.snapshots[n],by=rows=>Object.fromEntries(rows.map(x=>[x.id,x])),aa=by(a.painted),bb=by(b.painted);
    const mismatch=[...new Set([...Object.keys(aa),...Object.keys(bb)])].filter(id=>JSON.stringify(aa[id])!==JSON.stringify(bb[id]));
    if(mismatch.length)issues.push(a.site+'/'+a.mode+'/'+a.scale+' 实绘设施字段不同 '+mismatch.join('、'));
    texts.push('| '+[a.site,modes[a.mode],a.scale.toFixed(3),a.painted.length+'／'+b.painted.length,mismatch.length].join(' | ')+' |');
  }
  texts.push('','[旧后台实绘设施明细](远景实绘设施字段-旧.json) · [当前后台实绘设施明细](远景实绘设施字段-新.json)');
  texts.push('','复测入口为 `scripts/audit-capital-paint.cjs`，以 `after`、上述报告目录、`--matrix=desktop|portrait|mobile` 运行逐档动作。对同一入口加 `--navigation` 复现逐档点选和书签，加 `--focus` 复现独立的冷热访问；在电脑竖版 `--focus` 后加 `--timing-chain` 可复现设施成员分段。最终按实际 JSON 用 `scripts/capital-interaction-matrix.cjs` 汇总。');
  if(issues.length)texts.push('','## 待复核的实际差异','',...issues.map(i=>'- '+i));
  fs.writeFileSync(path.join(out,'三端缩放拖动与后台重算.md'),texts.join('\n')+'\n');
  console.log('Checked '+all.length+' trusted actions; '+issues.length+' issues');
  if(issues.length){console.log(issues.join('\n'));process.exitCode=1;}
}
function reportCurrentMatrix(rawDir,output){
  const report={
    environment:'8964 模拟酒馆，浏览器可信鼠标或模拟触屏输入。三种布局并发验证功能，耗时不作单窗性能比较。',
    method:'用地图本身的布局和视图入口固定普通/全图、模式、初始中心与倍率，再送真实鼠标和缩放按钮或浏览器模拟触屏输入。每一视图从同一东京中心起步，连续放大/缩小后按实际按钮到下一档。每档向四侧拖动。缩放极限各多送一次输入，另在四个陆域边界各向外、向内拖一次。手机用双指缩放，未用物理手机。',
    stopColumns:['倍率','到达成功/应到','四向拖成功/实测','连续缩放成功/实测（含可读范围保护）','按钮成功/实测','极限及边界成功/实测'],
    layouts:[],issues:[],total:{arrivals:0,actions:0,passedActions:0,viewportRequests:0,recalculations:0,exactHits:0}
  };
  const close=(a,b)=>Math.abs(a-b)<Math.max(1e-6,Math.abs(b)*1e-5);
  const add=(layout,full,mode,scale,kind,reasons,data)=>report.issues.push({layout,full,mode,scale,kind,reasons,...data});
  for(const layout of ['desktop','portrait','mobile']){
    const data=JSON.parse(fs.readFileSync(path.join(rawDir,'三端交互-'+layout+'.json')));
    const proofFile=path.join(rawDir,'滚轮边界复核-'+layout+'.json');
    const proof=fs.existsSync(proofFile)?JSON.parse(fs.readFileSync(proofFile)):[];
    const section={layout,viewport:data.viewport,template:data.template,modules:data.modules,groups:[]};report.layouts.push(section);
    if(data.runs.length!==8 || data.effectiveLayout!==layout || data.errors?.length)
      add(layout,null,null,null,'宿主',['实际布局、脚本错误或运行组数不符'],{effective:data.effectiveLayout,runs:data.runs.length,errors:data.errors});
    for(const run of data.runs){
      const stats=new Map(run.steps.map(n=>[n,Array.from({length:5},()=>[0,0])]));
      const totals=Object.fromEntries(data.counterNames.map(k=>[k,0]));
      Object.assign(totals,{fullPaints:0,previews:0,whileHeld:0,covered:0,readableLimits:0});
      const protectedStops=[];
      for(const v of run.visits){
        const cell=stats.get(v.target)[0];cell[1]++;report.total.arrivals++;
        if(close(v.target,v.scale))cell[0]++;
        else add(layout,run.full,run.mode,v.target,'倍率停靠',['实际倍率不同'],{dir:v.dir,actual:v.scale});
      }
      for(const a of run.actions){
        const reasons=[],dz=a.to-a.from,delta=a.toCenter.map((v,i)=>v-a.fromCenter[i]);
        if(!a.work)reasons.push('缺少后台统计');
        if(a.selectionChanged)reasons.push('意外改变所选地点');
        if(a.whileHeld)reasons.push('按住期间重排');
        if(a.coveredDots||a.coveredIcons||a.coveredTrials)reasons.push('控件遮挡区出现排布或点位');
        if(a.edge==='min'||a.edge==='max'){
          if(!close(a.to,a.stop))reasons.push('越过缩放极限');
        }else if(a.kind==='drag'){
          if(Math.abs(dz)>1e-7)reasons.push('拖动改变倍率');
          const axis=a.travel[0]===0?1:0,along=delta[axis],across=delta[1-axis];
          if(a.moving==='out'){
            if(Math.abs(along)>1e-5 || Math.abs(across)>1e-5)reasons.push('向外拖动越过陆域边界');
          }else if(!(along*a.travel[axis]<0) || Math.abs(across)>1e-5)reasons.push('中心未沿拖动方向的反向平移');
        }else if(!(dz*a.dir>1e-7)){
          const match=a.kind==='continuous' && proof.find(v=>v.full===run.full && v.mode===run.mode && v.stop===a.stop &&
            v.dir===a.dir && v.fromCenter.every((v,i)=>Math.abs(v-a.fromCenter[i])<.00001) && close(v.from,v.to));
          const limits=a.limits?.length?a.limits:match?.limits;
          if(close(a.from,a.to) && a.dir===1 && limits?.length){
            totals.readableLimits++;
            protectedStops.push({stop:a.stop,fromCenter:a.fromCenter,reason:limits.map(n=>n.reason).join(' / ')});
          }else reasons.push('缩放方向或倍率错误，未确认触发可读范围保护');
        }
        const group=a.edge?4:a.kind==='drag'?1:a.kind==='continuous'?2:3;
        const count=stats.get(a.stop)[group];count[1]++;report.total.actions++;
        if(reasons.length)add(layout,run.full,run.mode,a.stop,a.kind,reasons,{edge:a.edge,moving:a.moving,dir:a.dir,travel:a.travel,from:a.from,to:a.to,fromCenter:a.fromCenter,toCenter:a.toCenter,work:a.work});
        else{count[0]++;report.total.passedActions++}
        for(const key of data.counterNames)totals[key]+=a.work?.[key]||0;
        totals.fullPaints+=a.fullPaints||0;totals.previews+=a.previews||0;
        totals.whileHeld+=a.whileHeld || 0;totals.covered+=(a.coveredDots||0)+(a.coveredIcons||0)+(a.coveredTrials||0);
      }
      for(const [scale,counts] of stats){
        if(counts[0][1]!==2 || counts[1][1]!==4)add(layout,run.full,run.mode,scale,'覆盖',['缺少倍率往返或四向拖动'],{counts});
      }
      if(run.actions.filter(a=>a.edge).length!==10)add(layout,run.full,run.mode,null,'边界',['缺少陆域或缩放极限检查'],{});
      report.total.viewportRequests+=totals.requests;report.total.recalculations+=totals.recalculations;report.total.exactHits+=totals.exactHits;
      section.groups.push({full:run.full,mode:run.mode,minimum:run.minimum,totals,protectedStops,stops:[...stats].map(([n,counts])=>[n,...counts.map(v=>v.join('/'))])});
    }
  }
  fs.writeFileSync(output,JSON.stringify(report,null,1)+'\n');
  console.log(JSON.stringify({totals:report.total,issues:report.issues.length}));
  if(report.issues.length)process.exitCode=1;
}
if(require.main===module){
  if(process.argv[2]==='--round29-report')reportCurrentMatrix(process.argv[3],process.argv[4]);
  else reportMatrix();
}
