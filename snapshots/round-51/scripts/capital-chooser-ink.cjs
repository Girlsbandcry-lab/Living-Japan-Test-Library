'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { deflateSync, inflateSync } = require('node:zlib');

async function measure({f,page,aim,run,save,layout,phase,mobileFull}) {
  const ids = ['04DV7','04H1C'], mobile = layout === 'mobile', candidate = phase === 'after';
  run.expectedLayout=mobile ? (mobileFull?'390×844 手机全图':'390×844 手机普通地图') : '1360×850 横版全图';
  run.method=candidate?'8964 已安装地图，屏幕坐标真实点击；复制实际可见画布比对像素':'同一 8964 宿主、当次界面与真实目录，只在隔离浏览器回放保存的旧 national-map.js';
  const canvas = f.locator('.lj-map-surface canvas:visible').first();
  const sheet = f.locator('.lj-map-pick-list:visible').last();
  const center = await f.evaluate(id=>__memberXY(id),ids[0]);
  const camera = {center,scale:620,mode:'ultra',viewHistory:[]};
  const touch = mobile && await page.context().newCDPSession(page);
  await f.evaluate(()=>{window.__chooserEvents=[];for(const type of ['pointerdown','pointerup','click'])document.addEventListener(type,e=>{
    const n=document.querySelector('.lj-map-surface canvas:not([hidden])'),r=n?.getBoundingClientRect(),v=__memberMap();
    window.__chooserEvents.push({type,x:e.clientX,y:e.clientY,canvas:n===e.target,target:e.target?.className,relative:r && [e.clientX-r.left,e.clientY-r.top],hit:r && __hitLabel29(e.clientX-r.left,e.clientY-r.top),width:v.w,height:v.h});
  },true);});
  async function coords(point) {
    const box=await canvas.boundingBox(), s=await f.evaluate(()=>__memberMap());
    const factor=box.width/s.w;
    return {x:box.x+point[0]*factor,y:box.y+point[1]*factor};
  }
  async function click(point) {
    const p=await coords(point);
    const target=await canvas.evaluate((n,pt)=>{const s=__memberMap(),r=n.getBoundingClientRect(),factor=r.width/s.w,x=r.left+pt[0]*factor,y=r.top+pt[1]*factor,el=document.elementFromPoint(x,y);return {canvas:el===n,actual:el?.outerHTML.slice(0,110),width:r.width,height:r.height,w:s.w,h:s.h};},point);
    assert.ok(target.canvas,JSON.stringify({point,p,target}));
    if(mobile) await page.touchscreen.tap(p.x,p.y);
    else await page.mouse.click(p.x,p.y);
  }
  async function row(id) {
    await sheet.locator('[data-focus-key="entity-'+id+'"]')[mobile?'tap':'click']();
    await f.waitForFunction(id=>__memberMap().view.selectedId===id,id);
    await page.waitForTimeout(320);
  }
  async function capture(key,ref) {
    return f.evaluate(async ({key,ref,ids})=>{
      const obs=__chooserObserve(), scene=__memberMap(), group=__group29().find(g=>ids.every(id=>g.ids.includes(id)));
      if(!group)throw Error('未找到银座两店角牌');
      const surface=Array.from(document.querySelectorAll('.lj-map-surface canvas')).find(el=>el.getBoundingClientRect().width && !el.hidden);
      // Compare the two map drawing layers. The sheet's separate, locally positioned geographic paper is measured independently.
      const layers=[...surface.parentElement.children].filter(el=>(el===surface || el.classList.contains('lj-map-group-ink'))&&!el.hidden);
      const raster=document.createElement('canvas');
      raster.width=surface.width;raster.height=surface.height;
      const ctx=raster.getContext('2d',{willReadFrequently:true});
      for(const layer of layers)ctx.drawImage(layer,0,0);
      const w=raster.width,h=raster.height,ratio=w/scene.w,pix=ctx.getImageData(0,0,w,h).data;
      const own=obs.labels.filter(l=>l.ids && ids.every(id=>l.ids.includes(id)));
      const source=ref && window.__chooserRasters[ref];
      const target=source?source.target:own[0]?.rect;
      if(!target)throw Error('没有可用于像素比对的标签区域');
      const [l,t,r,b]=target;
      const bounds=[Math.floor((l-6)*ratio),Math.floor((t-6)*ratio),Math.ceil((r+6)*ratio),Math.ceil((b+6)*ratio)];
      let difference;
      if(source){
        difference={titlePixels:0,outsidePixels:0,markerCenterPixels:0,countCenterPixels:0,maxChannel:0,examples:[]};
        for(let i=0;i<pix.length;i+=4){
          const delta=Math.max(...[0,1,2,3].map(c=>Math.abs(pix[i+c]-source.pix[i+c])));
          if(!delta)continue;
          const x=(i/4)%w,y=Math.floor(i/(4*w)),inside=x>=bounds[0]&&x<bounds[2]&&y>=bounds[1]&&y<bounds[3];
          difference[inside?'titlePixels':'outsidePixels']++;
          if(!inside && difference.examples.length<3)difference.examples.push([x,y,delta]);
          difference.maxChannel=Math.max(difference.maxChannel,delta);
          if(Math.hypot(x/ratio-group.point[0],y/ratio-group.point[1])<3)difference.markerCenterPixels++;
          if(Math.hypot(x/ratio-group.chip[0],y/ratio-group.chip[1])<3)difference.countCenterPixels++;
        }
      }
      (window.__chooserRasters ||= {})[key]={pix,w,h,target};
      const stats=await(await parent.LivingJapanReady).catalog.workerStats();
      return {camera:scene.view.center,scale:scene.view.scale,selected:scene.view.selectedId,kind:scene.pick,own:own.map(l=>l.id),
        remaining:obs.labels.filter(l=>!own.includes(l)).map(l=>l.id).sort(),target,point:group.point,chip:group.chip,
        badgeHit:__hitLabel29(...group.chip).sort(),tailHit:__hitLabel29(r-2,(t+b)/2).sort(),difference,
        layers:obs.canvases,rasterWidth:w,rasterHeight:h,counters:{full:obs.full,layouts:obs.layouts,partial:obs.partial,views:stats.viewportRequests,workerCalculations:stats.viewportRecalculations}};
    },{key,ref,ids});
  }
  async function baselinePixels(key,state) {
    const encoded=await f.evaluate(key=>{
      const x=window.__chooserRasters[key].pix;
      let str=''; for(let i=0;i<x.length;i+=8192)str+=String.fromCharCode(...x.subarray(i,i+8192));
      return btoa(str);
    },key);
    const temp=path.join(os.tmpdir(),'lj29-chooser-'+(mobileFull?'mobile-full':layout)+'-'+key+'.deflate'),data=Buffer.from(encoded,'base64');
    state.colorHash=crypto.createHash('sha256').update(data).digest('hex');
    if(!candidate){fs.writeFileSync(temp,deflateSync(data));return;}
    if(!fs.existsSync(temp))return;
    const old=inflateSync(fs.readFileSync(temp));
    assert.equal(old.length,data.length);
    const hist=[0,0,0,0], examples=[];
    for(let i=0;i<data.length;i+=4){
      const d=Math.max(Math.abs(old[i]-data[i]),Math.abs(old[i+1]-data[i+1]),Math.abs(old[i+2]-data[i+2]));
      hist[d===0?0:d<=2?1:d<=8?2:3]++;
      if(d>8&&examples.length<4)examples.push([(i/4)%state.rasterWidth,Math.floor(i/4/state.rasterWidth),d]);
    }
    state.previousProgramPixelDifference={same:hist[0],withinTwo:hist[1],threeToEight:hist[2],aboveEight:hist[3],examples};
  }
  function costs(a,b) {return Object.fromEntries(Object.entries(b.counters).map(([k,v])=>[k,v-a.counters[k]]));}
  async function cycle(label) {
    const title=label+'-closed',s={};run.cases.push(s);s.title=label;
    const before=s.closed=await capture(title);
    await baselinePixels(title,before);
    await click(before.chip);await page.waitForTimeout(135);
    s.clickedState=await f.evaluate(()=>({selected:__memberMap().view.selectedId,pick:__memberMap().pick,events:__chooserEvents.slice(-3),menu:document.querySelector('.lj-map-pick-list')?.outerHTML.slice(0,200)}));
    save();await sheet.waitFor({timeout:4000});await page.waitForTimeout(110);
    const opened=s.open=await capture(label+'-open',title);
    s.entries=await sheet.locator('.lj-map-pick-row').evaluateAll(ns=>ns.map(n=>n.dataset.id));
    s.openCost=costs(before,opened);save();
    assert.deepEqual(s.entries.slice().sort(),ids.slice().sort());
    assert.deepEqual(opened.badgeHit,ids.slice().sort());
    if(!mobileFull)assert.deepEqual(opened.remaining,before.remaining);
    assert.equal(opened.difference.markerCenterPixels,0);
    assert.equal(opened.difference.countCenterPixels,0);
    if(mobileFull){assert.ok(s.openCost.full<=1 && s.openCost.layouts<=1);}else {assert.equal(s.openCost.full,0);assert.equal(s.openCost.layouts,0);}
    assert.equal(s.openCost.views,0);
    if(candidate){
      assert.equal(opened.own.length,0);assert.ok(!opened.tailHit.some(id=>ids.includes(id)));
      assert.ok(opened.difference.titlePixels>0);
      if(!mobileFull)assert.equal(opened.difference.outsidePixels,0);
    }else if(!mobileFull)assert.equal(opened.difference.titlePixels+opened.difference.outsidePixels,0);
    await sheet.locator('.lj-map-pick-close')[mobile?'tap':'click']();
    await page.waitForTimeout(125);
    const cancelled=s.cancelled=await capture(label+'-cancel',title);
    s.cancelCost=costs(opened,cancelled);save();
    assert.deepEqual(cancelled.own,before.own);assert.deepEqual(cancelled.tailHit,before.tailHit);
    assert.equal(cancelled.difference.titlePixels+cancelled.difference.outsidePixels,0,'关闭应逐像素还原');
    if(mobileFull){assert.ok(s.cancelCost.full<=1 && s.cancelCost.layouts<=1);}else {assert.equal(s.cancelCost.full,0);assert.equal(s.cancelCost.layouts,0);}
    assert.equal(s.cancelCost.views,0);
    return cancelled;
  }
  await aim(camera);
  if(await f.evaluate(()=>!!__memberMap().view.selectedId)){
    const p=await f.evaluate(()=>__memberBlank());await click([p.x,p.y]);await page.waitForTimeout(400);
  }
  const neutral=await cycle('neutral');
  await click(neutral.chip);await sheet.waitFor();await row(ids[1]);
  const picked=await cycle('selected');
  assert.deepEqual(picked.own,[ids[1]]);
  await click(picked.chip);await sheet.waitFor();await row(ids[0]);
  const changed=run.changed=await capture('changed');
  assert.deepEqual(changed.own,[ids[0]]);assert.equal(changed.selected,ids[0]);save();
  const p=await f.evaluate(()=>__memberBlank()),start=await coords([p.x,p.y]);
  const target={x:start.x+26,y:start.y+9};
  if(mobile){
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...start,id:1}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...target,id:1}]});
  }else{
    await page.mouse.move(start.x,start.y);await page.mouse.down();await page.mouse.move(target.x,target.y,{steps:4});
  }
  await page.waitForTimeout(110);
  run.drag=await f.evaluate(()=>{
    const obs=__chooserObserve(),s=window.__chooserRasters.changed,scene=__memberMap(),r=s.w/scene.w;
    if(!obs.blit)return {blit:null};
    const {x,y,zoom,obstacles}=obs.blit,base=document.querySelector('.lj-map-surface canvas:not([hidden])');
    const expected=document.createElement('canvas');expected.width=s.w;expected.height=s.h;
    expected.getContext('2d').putImageData(new ImageData(s.pix,s.w,s.h),0,0);
    const probe=document.createElement('canvas');probe.width=s.w;probe.height=s.h;
    const c=probe.getContext('2d',{willReadFrequently:true});
    c.drawImage(expected,x*r,y*r,s.w*zoom,s.h*zoom);
    const pixels=c.getImageData(0,0,s.w,s.h).data;
    c.clearRect(0,0,s.w,s.h);c.drawImage(base,0,0);
    const actual=c.getImageData(0,0,s.w,s.h).data;
    let compared=0,exact=0,close=0,overEight=0;
    for(let yy=Math.max(4,Math.ceil(y*r)+3);yy<Math.min(s.h-4,Math.floor((y*r)+s.h*zoom)-3);yy++)
    for(let xx=Math.max(4,Math.ceil(x*r)+3);xx<Math.min(s.w-4,Math.floor((x*r)+s.w*zoom)-3);xx++){
      if(obstacles.some(o=>xx/r>=o.left-2&&xx/r<=o.right+2&&yy/r>=o.top-2&&yy/r<=o.bottom+2))continue;
      const i=(yy*s.w+xx)*4;
      const d=Math.max(Math.abs(pixels[i]-actual[i]),Math.abs(pixels[i+1]-actual[i+1]),Math.abs(pixels[i+2]-actual[i+2]));
      compared++;if(d===0)exact++;else if(d<=8)close++;else overEight++;
    }
    return {offset:[x,y],zoom,compared,exact,withinEight:close,overEight,counters:{full:obs.full,layouts:obs.layouts},layers:obs.canvases};
  });
  save();
  if(mobile)await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});else await page.mouse.up();
  await page.waitForTimeout(430);
  assert.ok(run.drag.compared>1000,'按住拖动需要观测到真实缓存位移');
  assert.equal(run.drag.counters.full,changed.counters.full);
  await aim({...camera,scale:.25,mode:'schem'});
  run.noGroups=await f.evaluate(()=>({layers:__chooserObserve().canvases,groups:__group29().length}));
  assert.equal(run.noGroups.layers.length,1);
  run.viewport=page.viewportSize();
  save();
}
function summarize(report) {
  const checks=report.chooserInk;
  const summary=[];
  for(const key of ['desktop','mobile','mobileFull']) {
    const {before,after}=checks[key];
    assert.ok(before.completed && after.completed);
    const stages=after.cases.map((scene,index)=>{
      const reference=before.cases[index];
      for(const phase of ['closed','open','cancelled']) {
        for(const field of ['remaining','badgeHit','selected','camera','scale'])assert.deepEqual(scene[phase][field],reference[phase][field],key+' '+phase+' '+field);
      }
      for(const action of ['openCost','cancelCost']){
        for(const k of ['full','layouts','views','workerCalculations'])assert.equal(scene[action][k],reference[action][k],key+' '+action+' '+k);
      }
      return {initial:scene.title,ownDuring:[reference.open.own,scene.open.own],changedPixels:scene.open.difference,restoredPixelsDifferent:scene.cancelled.difference.titlePixels+scene.cancelled.difference.outsidePixels,
        otherDrawnLabelsIdenticalAcrossPrograms:true,otherNamesAddedByHostDock:scene.open.remaining.filter(id=>!scene.closed.remaining.includes(id)),
        openBeforeAfter:[reference.openCost,scene.openCost],cancelBeforeAfter:[reference.cancelCost,scene.cancelCost],closedImage:scene.closed.previousProgramPixelDifference};
    });
    assert.deepEqual(before.changed.own,after.changed.own);
    assert.equal(after.changed.selected,'04DV7');
    assert.equal(after.drag.compared,after.drag.exact);
    const layer=after.cases[0].closed.layers[1];
    summary.push({layout:key,stages,selectedAfterCommit:after.changed.selected,dragVerifiedPixels:after.drag.exact,
      sourcePixelsDuringDrag:before.drag.exact,foregroundRGBABytesAtDPR1:layer.width*layer.height*4,
      noGroupCanvasCount:after.noGroups.layers.length});
    for(const run of [before,after]){
      run.expectedLayout=key==='desktop'?'1360×850 横版全图':key==='mobile'?'390×844 手机普通地图':'390×844 手机全图';
      run.method=run===after?'8964 已安装地图，屏幕坐标真实点击；复制实际可见画布比对像素':'同一 8964 宿主、当次界面与真实目录，只在隔离浏览器回放保存的旧 national-map.js';
    }
  }
  checks.comparison={note:'手机全图原有底栏在清单开关时会切换模式，新增的可见名称逐一与旧版核对。手机为 Chromium 触屏模拟。拖动统计排除了移入的地图底图与控件遮罩。仅按实际画布面积估算一个 RGBA 像素缓冲，不估计显卡内部占用。',summary};
}
module.exports={measure,summarize};
