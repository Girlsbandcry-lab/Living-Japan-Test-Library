// Uses the same 8964 host, isolated writes and actual paint probes as the gesture matrix.
'use strict';
const path=require('node:path'), fs=require('node:fs');

async function measure({out,page,f,c,aim,setFull,modules,layout,errors,phase,sharp}) {
  const stage=process.argv.find(arg=>arg.startsWith('--focus-stage='))?.slice('--focus-stage='.length) || phase;
  const mobile=layout==='mobile', cdp=mobile && await c.newCDPSession(page);
  const handle=f.locator('.lj-map-splitter:visible');
  const result={layout,phase,stage,viewport:page.viewportSize(),modules,fullMap:null,runs:[],errors};
  const counterKeys=['viewportRequests','viewportRecalculations','viewportExactHits','viewportEnvelopeHits','viewportSpatialFileReads','viewportMediumTileReads'];
  const save=()=>fs.writeFileSync(path.join(out,'竖版焦点栏-'+stage+'-'+layout+'.json'),JSON.stringify(result,null,1)+'\n');
  async function snap(){
    return f.evaluate(async keys=>{
      const {view,w,h}=__inspectView(), bar=document.querySelector('.lj-map-splitter');
      const stats=await (await parent.LivingJapanReady).catalog.workerStats();
      return {center:view.center,scale:view.scale,selected:view.selectedId,height:h,width:w,
        barHeight:Number(bar.getAttribute('aria-valuenow')),previews:__matrix.previews,
        draws:__paintProbe.records.length,work:Object.fromEntries(keys.map(k=>[k,stats[k]]))};
    },counterKeys);
  }
  const frames=()=>f.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
  async function waitQuiet(){await frames();await f.waitForFunction(()=>!__inspectView().busy,null,{timeout:12000});await frames();}
  async function input(type,x,y){
    if(mobile) return cdp.send('Input.dispatchTouchEvent',{type:({down:'touchStart',move:'touchMove',up:'touchEnd'})[type],touchPoints:type==='up'?[]:[{x,y,id:1,radiusX:3,radiusY:3}]});
    if(type==='down'){await page.mouse.move(x,y);return page.mouse.down();}
    if(type==='move')return page.mouse.move(x,y);
    return page.mouse.up();
  }
  function diff(a,b){
    return {height:[a.height,b.height],draws:b.draws-a.draws,previews:b.previews-a.previews,
      work:Object.fromEntries(counterKeys.map(k=>[k,b.work[k]-a.work[k]]))};
  }
  async function visiblePick(){
    return f.evaluate(()=>{
      const canvas=document.querySelector('.lj-map-surface canvas'), rect=canvas.getBoundingClientRect();
      const row=(__paintProbe.records.at(-1)?.targets || []).find(t=>
        t.id!==__inspectView().selected && document.elementFromPoint(rect.left+t.x,rect.top+t.y)===canvas &&
        __r27Hit(t.x,t.y)===t.id);
      return row && {id:row.id,x:row.x,y:row.y,localWidth:rect.width,localHeight:rect.height};
    });
  }
  async function drag(mode,selected,direction){
    const geometry=await handle.evaluate(el=>({min:+el.getAttribute('aria-valuemin'),max:+el.getAttribute('aria-valuemax'),now:+el.getAttribute('aria-valuenow'),height:el.closest('[data-page-root]').clientHeight,screenHeight:el.closest('[data-page-root]').getBoundingClientRect().height}));
    const box=await handle.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
    const room=direction>0 ? geometry.max-geometry.now : geometry.now-geometry.min;
    if(room<15)throw Error('No travel in selected direction '+JSON.stringify(geometry));
    const distance=Math.min(64,room)*geometry.screenHeight/geometry.height*direction;
    await f.evaluate(()=>{__paintProbe.records=[];__matrix.previews=0;__matrix.inputs={};});
    const start=await snap();
    if ((start.selected==='04B85')!==selected || (!selected && start.selected)) throw Error('Unexpected starting selection '+JSON.stringify(start));
    await input('down',x,y);await frames();const down=await snap();
    for(let i=1;i<=6;i++){
      await input('move',x,y+distance*i/6);
      // Include one ordinary thinking pause to expose re-reads while the handle is still held.
      await page.waitForTimeout(i===3?150:24);
    }
    await frames();const held=await snap();
    const evidenceFrame=stage==='修复后' && mode==='ultra' && selected && direction>0 ? await page.screenshot() : null;
    await input('up',x,y+distance);const up=await snap();
    // A trailing resize debounce may not yet be scheduled before the first animation frame.
    await page.waitForTimeout(180);await waitQuiet();const done=await snap();
    if(evidenceFrame){
      const complete=await page.screenshot(), box=await sharp(complete).metadata();
      await sharp({create:{width:box.width*2,height:box.height,channels:3,background:'#ffffff'}})
        .composite([{input:evidenceFrame,left:0,top:0},{input:complete,left:box.width,top:0}]).png()
        .toFile(path.join(out,'竖版焦点栏-拖动与松手-'+layout+'.png'));
    }
    const paint=await f.evaluate(()=>{
      const release=__matrix.inputs.pointerup,rows=__paintProbe.records,last=rows.at(-1);
      return {heldFullPaints:rows.filter(p=>p.pointer).length,latestPaintFromUpMs:last?Math.round((last.endAt-release)*10)/10:null,
        lastPaintMs:last?Math.round(last.ms*10)/10:null,paintTimes:rows.map(p=>({held:p.pointer,ms:+p.ms.toFixed(1)}))};
    });
    if(start.height===done.height || start.selected!==done.selected || start.scale!==done.scale || Math.hypot(start.center[0]-done.center[0],start.center[1]-done.center[1])>.001) throw Error('Handle changed selection/camera or did not move '+JSON.stringify({start,done}));
    const previewHit=await visiblePick();
    const run={mode,selected,direction:direction<0?'up':'down',steps:6,geometry,start,done,phases:{down:diff(start,down),move:diff(down,held),up:diff(held,up),settled:diff(up,done)},...paint,previewHit:previewHit || null};
    result.runs.push(run);save();
    if(stage==='修复后' && (held.draws!==start.draws || held.work.viewportRequests!==start.work.viewportRequests ||
        held.work.viewportRecalculations!==start.work.viewportRecalculations || held.previews<=start.previews ||
        done.draws-held.draws!==1 || done.work.viewportRequests-held.work.viewportRequests>1)) throw Error('Unexpected splitter work '+JSON.stringify(run));
  }
  await setFull(true);
  result.fullMap={visibleHandle:await handle.count(),dockPresent:await f.locator('#placeDock:visible').count()};
  await setFull(false);
  for(const mode of ['map','detail','ultra']){
    for(const selected of [false,true]){
      await aim({mode,scale:18,center:[613.5365,457.1977]});
      await f.evaluate(async select=>{
        const {ui,modules}=LivingJapanView,b=await parent.LivingJapanReady;
        const row=select ? await b.catalog.resolve('04B85') : null;
        if(select && !row)throw Error('Missing test facility');
        if(row) await ui.selectEntity(row,{locate:false});
        else {ui.state.selected=null;ui.state.selectedId=null;await modules.map.select(null);}
      },selected);
      await waitQuiet();
      const initial=await handle.evaluate(el=>({min:+el.getAttribute('aria-valuemin'),max:+el.getAttribute('aria-valuemax'),now:+el.getAttribute('aria-valuenow')}));
      const dir=initial.max-initial.now>=initial.now-initial.min ? 1 : -1;
      await drag(mode,selected,dir);await drag(mode,selected,-dir);
      console.log(layout,mode,selected,result.runs.slice(-2).map(r=>[r.heldFullPaints,r.done.work.viewportRecalculations-r.start.work.viewportRecalculations]));
    }
  }
  result.other=[];
  if(stage==='修复后'){
    const state=()=>f.evaluate(()=>({dragging:!!document.querySelector('.lj-map-split-dragging'),...__inspectView().view}));
    await handle.press('ArrowDown');await page.waitForTimeout(220);await waitQuiet();
    const keyStart=await snap();
    await handle.press('ArrowUp');await page.waitForTimeout(220);await waitQuiet();
    const keyEnd=await snap();
    if(keyStart.height===keyEnd.height || keyStart.selected!==keyEnd.selected)throw Error('Keyboard resize failed');
    result.other.push({operation:'keyboard',phases:diff(keyStart,keyEnd),selected:keyEnd.selected});
    for(const operation of [mobile?'touchcancel':'blur','switchFull']){
      const box=await handle.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2, start=await snap();
      const dir=await handle.evaluate(el=>+el.getAttribute('aria-valuemax')-+el.getAttribute('aria-valuenow')>32?1:-1);
      await input('down',x,y);await input('move',x,y+dir*30);await page.waitForTimeout(180);
      const held=await snap(), heldState=await state();
      if(!heldState.dragging || held.draws!==start.draws || held.height===start.height)throw Error('Interrupted drag failed '+operation);
      if(operation==='touchcancel')await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
      if(operation==='blur'){await f.evaluate(()=>window.dispatchEvent(new Event('blur')));await input('up',x,y+dir*30);}
      if(operation==='switchFull'){await setFull(true); await input('up',x,y+dir*30);}
      await page.waitForTimeout(220);await waitQuiet();const done=await snap(), final=await state();
      if(final.dragging || (!operation.includes('Full') && (start.selected!==done.selected || start.scale!==done.scale || Math.hypot(start.center[0]-done.center[0],start.center[1]-done.center[1])>.001)))throw Error('Interrupted drag did not clear '+operation);
      result.other.push({operation,held:diff(start,held),settled:diff(held,done),start,done,stillDragging:final.dragging});
      if(operation==='switchFull')await setFull(false);
    }
    await page.waitForTimeout(220);await waitQuiet();
    const target=await visiblePick(),canvas=await f.locator('.lj-map-surface canvas:visible').first().boundingBox();
    if(!target)throw Error('No visible target after normal view restored');
    const at=[canvas.x+target.x*canvas.width/target.localWidth,canvas.y+target.y*canvas.height/target.localHeight];
    if(mobile)await page.touchscreen.tap(...at);else await page.mouse.click(...at);
    await f.waitForFunction(id=>__inspectView().selected===id,target.id,{timeout:4000});
    result.other.push({operation:'pickAfterResize',expected:target.id,selected:(await snap()).selected});
    const selectedLabel=await f.evaluate(async id=>(await (await parent.LivingJapanReady).catalog.resolve(id)).name,target.id);
    await f.waitForFunction(name=>document.querySelector('#mainPlaceName').textContent.trim()===name,selectedLabel,{timeout:5000});
    const locate=f.locator('#mainPlaceLocate:visible');
    const before=await snap();await locate.click();await page.waitForTimeout(300);await waitQuiet();const located=await snap();
    if(located.selected!==target.id || (located.scale===before.scale && Math.hypot(located.center[0]-before.center[0],located.center[1]-before.center[1])<.001))throw Error('Focus card did not locate selected map target');
    result.other.push({operation:'cardLocateAfterPick',selectedLabel,selected:located.selected,fromCenter:before.center,toCenter:located.center,fromScale:before.scale,toScale:located.scale});
  }
  save();
}
function report(out) {
  const lines=['# 竖版地图焦点栏拖动实测','',
    '在 8964 模拟酒馆里运行正式扩展。电脑竖版用鼠标，窗口 1360 × 850。手机布局用 Chromium 模拟 390 × 844 的触摸屏。两端都在银座 18 倍的普通地图测试舞台、选材、排摸三档，分别空选及选中 GINZA SIX，向上、向下各拖一次。每次拖动经过六段，第三段停 150 毫秒后继续。原始 JSON 保存每次按下、移动、松手、稳定的计数、相机、倍率及选中编号。','',
    '| 布局与版本 | 手势数 | 按住整绘 | 按住贴图 | 按住视口请求／后台重算 | 松手后整绘 | 松手后请求／重算 | 松手至最后整绘中位数／最慢，毫秒 |',
    '|---|---:|---:|---:|---:|---:|---:|---:|'];
  const entries=[];
  for(const layout of ['portrait','mobile']) for(const stage of ['修复前','修复后']){
    const j=JSON.parse(fs.readFileSync(path.join(out,'竖版焦点栏-'+stage+'-'+layout+'.json'),'utf8'));
    if(j.runs.length!==12 || j.errors.length || (stage==='修复后' && j.other.length!==5)) throw Error('Incomplete '+layout+stage);
    const sum=fn=>j.runs.reduce((v,r)=>v+fn(r),0);
    const work=(phases,k)=>sum(r=>phases.reduce((v,p)=>v+r.phases[p].work[k],0));
    const count=(phases,k)=>sum(r=>phases.reduce((v,p)=>v+r.phases[p][k],0));
    const active=['down','move'],ending=['up','settled'];
    const times=j.runs.map(r=>r.latestPaintFromUpMs).filter(Number.isFinite).sort((a,b)=>a-b);
    const median=times.length?((times[Math.floor((times.length-1)/2)]+times[Math.floor(times.length/2)])/2).toFixed(1):'无松手后整绘';
    const label=layout==='portrait'?'电脑竖版':'手机布局';
    lines.push('| '+[label+' '+stage,12,count(active,'draws'),count(active,'previews'),work(active,'viewportRequests')+'／'+work(active,'viewportRecalculations'),count(ending,'draws'),work(ending,'viewportRequests')+'／'+work(ending,'viewportRecalculations'),median+'／'+(times.at(-1)??'无')].join(' | ')+' |');
    if(stage==='修复后') entries.push([label,j]);
  }
  lines.push('','原先改变栏高的每一步都会触发地图重新排字，保存高度后又会通知整个地图页面更新路线。现在拖动期间复用已有地图，缺口补地形、道路和铁道。松手后才按最终窗口读资料、安排名称和刷新点击范围。详情栏高度还是会保存。','',
    '24 次普通地图拖动均维持原相机中心、倍率和选中对象。横版没有这条分隔栏。两种竖版的全地图都有地点卡片，均未显示此分隔栏。','');
  for(const [label,j] of entries){
    const full=j.other[2],click=j.other[3],card=j.other[4];
    lines.push('- '+label+'键盘调高正常，'+(j.layout==='mobile'?'触摸取消':'窗口失焦')+'后解除拖动，保持选中。中途切全图时旧分隔条解除，目的页面绘制 '+full.settled.draws+' 次、后台重算 '+full.settled.work.viewportRecalculations+' 次。回普通地图后点图选中 '+click.selected+'，下方地点卡的定位按钮实际移镜至「'+card.selectedLabel+'」。');
  }
  lines.push('','每张对照图左边为尚未松手的末段，右边为松手稳定后的同尺寸原窗。GINZA SIX、银座四丁目标题、街道和分隔线可对齐核对，松手后新露出的空间补上分类图标与名称。','',
    '两组均为本机 Chrome 自动化实测，手机采用触摸仿真。截图开着正常的焦点栏，个人写入保留在浏览器临时副本里。');
  fs.writeFileSync(path.join(out,'竖版焦点栏实测.md'),lines.join('\n')+'\n');
}
module.exports={measure};
if(require.main===module)report(path.resolve(process.argv[2]));
