'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
async function measure({out,page,f,aim,setFull,drag,modules}){
  const version=process.argv.find(a=>a.startsWith('--mode-commit=')).split('=')[1];
  const result={version,modules,steps:[]},strict=version==='P2';
  const save=()=>fs.writeFileSync(path.join(out,'同投影切档-'+version+'.json'),JSON.stringify(result,null,1)+'\n');
  const frame=()=>f.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
  const snap=()=>f.evaluate(async()=>{
    const v=__inspectView(),last=__paintProbe.records.at(-1);
    const b=document.querySelector('.lj-map-surface canvas'),r=b.getBoundingClientRect();
    const pixels=new Uint32Array(b.getContext('2d').getImageData(0,0,b.width,b.height).data.buffer);
    let fingerprint=2166136261;
    for(const p of pixels) fingerprint=Math.imul(fingerprint^p,16777619);
    const targets=(last?.targets||[]).filter(t=>t.name && t.id===__r27Hit(t.x,t.y) &&
      document.elementFromPoint(r.left+t.x,r.top+t.y)===b).map(t=>({id:t.id,x:t.x,y:t.y}));
    const worker=await (await parent.LivingJapanReady).catalog.workerStats();
    return {mode:v.view.mode,active:document.querySelector('[data-map-mode].on')?.dataset.mapMode,selected:v.selected,center:v.view.center,scale:v.view.scale,
      pixels:fingerprint>>>0,names:last?.names||[],targets,width:r.width,height:r.height,asked:worker.viewportRequests,computed:worker.viewportRecalculations};
  });
  async function clickMode(mode){
    const target=f.locator('[data-map-mode="'+mode+'"]:visible').first();
    if(!await target.isVisible())await f.locator('[data-map-mode].on:visible').first().click();
    await f.evaluate(m=>{
      const button=[...document.querySelectorAll('[data-map-mode="'+m+'"]')].find(b=>b.getBoundingClientRect().width);
      window.__modeClock={};
      button.addEventListener('click',e=>{__modeClock.start=e.timeStamp;
        const check=()=>{if(button.getAttribute('aria-pressed')==='true'){__modeClock.highlight=performance.now();o.disconnect();}};
        const o=new MutationObserver(check);o.observe(button,{attributes:true,attributeFilter:['aria-pressed','class']});check();
      },{capture:true,once:true});
    },mode);
    await target.click();
  }
  async function end(mode){
    await f.waitForFunction(m=>__inspectView().ready && __inspectView().view.mode===m && __paintProbe.records.at(-1)?.mode===m,mode,{timeout:15000});
    await frame();await page.waitForTimeout(80);
  }
  const clocks=()=>f.evaluate(()=>{
    const t=__modeClock.start;
    return {highlightMs:__modeClock.highlight-t,frames:__paintProbe.records.filter(r=>r.startAt>=t).map(r=>({
      at:r.startAt-t,done:r.endAt-t,next:r.presentAt-t,ms:r.ms,ids:r.names}))};
  });
  function slim(s){const {targets,...rest}=s;return rest;}
  async function turn(name,target){
    const old=await snap();await clickMode(target);await end(target);
    const next=await snap(),times=await clocks();
    result.steps.push({name,old:slim(old),next:slim(next),requests:next.asked-old.asked,recalculations:next.computed-old.computed,...times});save();
    if(strict)assert.equal(times.frames.length,1,name);
  }
  await setFull(false);
  const starting={center:[613.5365,457.1977],scale:.45,mode:'detail'};
  await aim(starting);
  const [dx,dy]=await f.evaluate(()=>{const m=document.querySelector('.lj-map-surface').getBoundingClientRect(),s=document.querySelector('.side7').getBoundingClientRect();
    return [Math.round((s.left+s.right)/2-m.left-m.width/2),Math.round((s.top+s.bottom)/2-m.top-m.height/2)];});
  await drag(dx,dy,{...starting,center:starting.center.map((x,i)=>x-[dx,dy][i]/starting.scale)});
  await turn('cold-3-to-4','ultra');
  const cold=result.steps[0];assert.ok(cold.old.names.every(id=>cold.next.names.includes(id)));assert.ok(cold.old.names.length<cold.next.names.length);
  await turn('warm-4-to-3','detail');await turn('warm-3-to-4','ultra');
  if(!strict)return;
  assert.equal(result.steps[2].requests,0,'exact local cache reuse');
  await turn('warm-4-to-2','map');
  async function gate(mode){await f.evaluate(m=>{window.__switchGate={mode:m,promise:new Promise(ok=>{window.__switchResume=ok;})};},mode);}
  const waiting=()=>f.waitForFunction(()=>window.__switchGate?.started,null,{timeout:10000});
  const release=reason=>f.evaluate(a=>{const resolve=window.__switchResume;window.__switchGate=null;resolve(a);},reason);
  const old=await snap();await gate('detail');await clickMode('detail');await waiting();await frame();
  const held=await snap(),beforeClick=await clocks();
  assert.equal(held.active,'detail');assert.equal(held.pixels,old.pixels);
  assert.equal(beforeClick.frames.length,0);assert.deepEqual(held.names,old.names);
  const available=held.targets.find(t=>old.targets.some(p=>p.id===t.id)),canvas=await f.locator('.lj-map-surface canvas:visible').first().boundingBox();
  assert.ok(available);await page.mouse.click(canvas.x+available.x*canvas.width/held.width,canvas.y+available.y*canvas.height/held.height);
  await f.waitForFunction(id=>__inspectView().selected===id,available.id,{timeout:6000});await frame();
  const selected=await snap();assert.equal(selected.pixels,old.pixels);
  await release('ok');await end('detail');
  const landed=await snap(),times=await clocks();assert.equal(landed.selected,available.id);assert.equal(times.frames.length,1);
  result.steps.push({name:'pending-click',old:slim(old),held:slim(held),afterClick:slim(selected),next:slim(landed),id:available.id,framesWhileWaiting:beforeClick.frames.length,...times});save();
  await gate('ultra');await clickMode('ultra');await waiting();await clickMode('map');await end('map');
  const latest=await snap();await release('ok');await frame();const afterStale=await snap();
  assert.equal(afterStale.mode,'map');assert.deepEqual(afterStale.names,latest.names);assert.equal(latest.pixels,afterStale.pixels);
  result.steps.push({name:'late-superseded-return',requested:['ultra','map'],latest:slim(latest),afterStale:slim(afterStale)});save();
  await gate('detail');await clickMode('detail');await waiting();await release('fail');await end('map');
  const failed=await snap();assert.equal(failed.active,'map');assert.equal(failed.selected,latest.selected);
  result.steps.push({name:'failed-returns-to-painted-mode',next:slim(failed)});save();
  await turn('retry-same-button','detail');
}
module.exports={measure};
