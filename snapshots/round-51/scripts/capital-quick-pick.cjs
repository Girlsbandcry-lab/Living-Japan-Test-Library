'use strict';
const fs=require('node:fs'),path=require('node:path');
async function measure({out,page,f,c,aim,setFull,modules,layout}) {
  const stage=process.argv.find(a=>a.startsWith('--quick-pick=')).split('=')[1],after=stage==='修复后';
  const mobile=layout==='mobile',cdp=mobile?await c.newCDPSession(page):null;
  const touch=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(([x,y,id])=>({x,y,id,radiusX:2,radiusY:2}))});
  const file=path.join(out,'快速点选-'+stage+(mobile?'-mobile':'')+'.json'),runs=[];
  await setFull(true);
  const cases=['normal','drag-place','wheel-station','drag-menu','wheel-natural'];
  if(after)cases.push('wheel-jump');
  for(const [index,kind] of cases.entries()){
    const gated=kind!=='normal' && kind!=='wheel-natural';
    const cam={center:[613.5365+(index%2)*.09,457.1977],scale:kind==='drag-menu'?72:18,mode:'ultra'};
    await f.evaluate(async()=>{window.__quickGate=null;window.__quickWaiting=false;window.__quickBlit=null;
      const {ui,modules}=LivingJapanView; ui.state.selected=ui.state.selectedId=null;await modules.map.select(null);});
    await aim(cam);
    const can=f.locator('.lj-map-surface canvas:visible').first(),box=await can.boundingBox();
    const setup=await f.evaluate(()=>{
      const canvas=document.querySelector('.lj-map-surface canvas'),r=canvas.getBoundingClientRect();
      const {controls,w,h}=__inspectView();
      const owned=(x,y)=>x>=0&&x<w&&y>=0&&y<h&&document.elementFromPoint(r.left+x,r.top+y)===canvas;
      const prev=__paintProbe.records.at(-1);
      const all=[...prev.targets,...__quickGroups()].filter(t=>owned(t.x,t.y)).map(t=>({...t,hit:__quickDetails(t.x,t.y)}));
      const p=all.find(t=>t.x>w*.25&&t.x<w*.7&&t.y>h*.35&&t.y<h*.70);
      return {targets:all.filter(t=>t.id===t.hit.id||t.hit.ids.length>1),w,h,width:r.width,height:r.height,controls,anchor:[p.x,p.y]};
    });
    const ext=p=>[box.x+p[0]*box.width/setup.width,box.y+p[1]*box.height/setup.height];
    const [ax,ay]=ext(setup.anchor);
    if(gated) await f.evaluate(()=>{window.__quickGate=new Promise(ok=>{window.__quickRelease=ok;});});
    if(kind.startsWith('drag')){
      if(mobile){
        await touch('touchStart',[[ax,ay,1]]);
        for(let i=1;i<=4;i++)await touch('touchMove',[[ax+18*i,ay+6*i,1]]);
        await page.waitForTimeout(35);await touch('touchEnd',[]);
      } else {
        await page.mouse.move(ax,ay);await page.mouse.down();await page.mouse.move(ax+86,ay+44,{steps:5});
        await page.waitForTimeout(35);await page.mouse.up();
      }
    } else if(kind.startsWith('wheel')){
      if(mobile){
        await touch('touchStart',[[ax-16,ay,1],[ax+16,ay,2]]);
        await touch('touchMove',[[ax-21,ay,1],[ax+21,ay,2]]);await page.waitForTimeout(40);
        await touch('touchEnd',[]);
      } else {await page.mouse.move(ax,ay);await page.mouse.wheel(0,-100);}
    }
    if(kind!=='normal') await f.waitForFunction(()=>Boolean(__quickBlit),null,{timeout:3000});
    if(gated) await f.waitForFunction(()=>__quickWaiting,null,{timeout:4000});
    const selected=await f.evaluate(({targets,w,h,kind,mobile})=>{
      const b=window.__quickBlit || {x:0,y:0,z:1,w,h};
      const canvas=document.querySelector('.lj-map-surface canvas'),r=canvas.getBoundingClientRect();
      const {controls}=__inspectView();
      const inside=(p)=>p[0]>=0&&p[0]<=w&&p[1]>=0&&p[1]<=h;
      const rows=targets.map(t=>{const p=[t.x*b.z+b.x,t.y*b.z+b.y];return {...t,p,now:__quickDetails(...p)};});
      const masks=rows.filter(t=>inside(t.p)&&controls.some(q=>t.p[0]>=q.left&&t.p[0]<=q.right&&t.p[1]>=q.top&&t.p[1]<=q.bottom));
      const exposed=targets.filter(t=>t.x<b.x || t.y<b.y || t.x>(b.x+b.w*b.z) || t.y>(b.y+b.h*b.z)).map(t=>({id:t.id,x:t.x,y:t.y,now:__quickDetails(t.x,t.y)}));
      const clear=p=>(mobile?[[0,0],[-8,0],[8,0],[0,-8],[0,8]]:[[0,0]]).every(([dx,dy])=>document.elementFromPoint(r.left+p[0]+dx,r.top+p[1]+dy)===canvas);
      const ringOnly=['wheel-station','wheel-jump'].includes(kind) || mobile && kind==='wheel-natural';
      const valid=rows.filter(t=>inside(t.p)&&clear(t.p) && (kind==='drag-menu'?t.hit.ids.length>1:t.hit.id===t.id) && (!ringOnly || !t.name));
      valid.sort((a,c)=>Math.hypot(c.p[0]-c.x,c.p[1]-c.y)-Math.hypot(a.p[0]-a.x,a.p[1]-a.y));
      const t=valid[0];
      if(!t)throw Error('Missing '+kind+' target');
      return {target:t,blit:b,sampledAt:performance.now(),sampleDraws:__paintProbe.records.length,masked:masks.length,maskHits:masks.filter(t=>t.now.id||t.now.ids.length).length,exposed:exposed.length,exposedHits:exposed.filter(t=>t.now.id||t.now.ids.length).length};
    },{...setup,kind,mobile});
    const pre=await f.evaluate(()=>{window.__quickInputs=[];return {waiting:!!window.__quickWaiting,draws:__paintProbe.records.length,blits:__matrix.previews};});
    const aimAt=ext(selected.target.p);
    const beforeJump=await f.evaluate(()=>__inspectView().view.scale);
    if(mobile){
      await page.touchscreen.tap(...aimAt);
      if(kind==='wheel-jump')await page.touchscreen.tap(...aimAt);
    } else if(kind==='wheel-jump') await page.mouse.dblclick(...aimAt);
    else await page.mouse.click(...aimAt);
    const result=await f.evaluate(()=>({selected:__inspectView().selected,menu:__quickPopup(),inputs:window.__quickInputs,waiting:!!window.__quickWaiting,draws:__paintProbe.records.length}));
    if(gated) await f.evaluate(()=>{window.__quickGate=null;window.__quickRelease();});
    const expected=selected.target.hit;
    const ok=kind==='drag-menu'? Boolean(result.menu.visible && result.menu.point && selected.target.now.anchor && JSON.stringify(selected.target.now.ids)===JSON.stringify(expected.ids) && Math.hypot(...result.menu.point.map((v,i)=>v-selected.target.p[i]))<2) : result.selected===expected.id;
    if(kind==='wheel-jump'){
      await f.waitForFunction(s=>__inspectView().view.scale>s*1.1 && __inspectView().view.canReturnView,beforeJump,{timeout:3000});
      await page.waitForTimeout(500);await f.waitForFunction(()=>__inspectView().ready,null,{timeout:8000});
      const final=await f.evaluate(async id=>({view:__inspectView().view,anchor:await __quickAnchor(id)}),expected.id);
      result.jumpedScale=final.view.scale;result.startScale=beforeJump;result.jumpedCenter=final.view.center;
      result.expectedCenter=final.anchor;result.centerErrorPx=Math.hypot(...final.view.center.map((v,i)=>v-final.anchor[i]))*final.view.scale;
      if(result.centerErrorPx>.1)throw Error('Jump targeted another map location '+JSON.stringify(result));
    }
    runs.push({kind,gated,...selected,pre,result,ok});fs.writeFileSync(file,JSON.stringify({stage,modules,layout,runs},null,1)+'\n');
    console.log(kind,ok,expected.id,result.selected,'masked/exposed',selected.maskHits,selected.exposedHits);
    if(kind==='drag-menu' && result.menu.visible)await f.evaluate(()=>{document.querySelector('.lj-map-pick-list button[aria-label*=关闭]')?.click();});
    if(after && (!ok || selected.maskHits || selected.exposedHits))throw Error('Quick hit mismatch '+kind);
  }
}
module.exports={measure};
