'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

module.exports = async function audit({page, f, actions}) {
  const layout = process.argv[2];
  const output = path.resolve(__dirname, '../docs/轮次交接/assets/round31/P1');
  fs.mkdirSync(output, {recursive:true});
  const file = path.join(output, layout+'-操作与尺寸.json');
  const result = {layout, sizes:[], checks:[]};
  const save = () => fs.writeFileSync(file, JSON.stringify(result, null, 2)+'\n');
  const visible = selector => f.locator(selector).filter({visible:true}).first();
  const opener = visible('[data-quick-controls-toggle]');
  const outer = f.locator('#lj-panel-quick-controls');
  const calendar = visible('[data-story-peek-toggle]');
  const story = f.locator('.lj-story-peek-pop');
  const active = async () => page.evaluate(async () => {
    const b=await LivingJapanReady;
    const s=b.session.engine.normalizeSettings(b.store.read().livingJapanSettings);
    return {mode:s.wrapperMode, scene:s.peerQuotaScene, master:s.masterEnabled, saved:s.peerSceneOverrides};
  });
  const check = async (name, operation) => {
    const data = await operation(); result.checks.push({name, passed:true, data}); save();
  };
  const open = async () => { if(!await outer.isVisible()){await opener.click(); await outer.waitFor({state:'visible'});} };
  const close = async () => { if(await outer.isVisible()){await outer.locator('button:visible').first().press('Escape');await outer.waitFor({state:'hidden'});} };
  const readField = f.locator('[data-settings-reading="wrapperMode"]');
  async function settings(tab) {
    if(!await visible('[data-lj-settings-tab]').count()) await visible('#settingsButton,.tools7 button[title="设置"]').click();
    await visible('[data-lj-settings-tab="'+tab+'"]').click();
  }
  await settings('common');
  const pinned=visible('[data-settings-common="pinned"]');
  if(await pinned.getAttribute('aria-pressed')!=='true')await pinned.click();
  await check('锁定时可开快捷浮层；日历双向互斥，Esc 和点外可收起',async()=>{
    await open(); assert.equal(await outer.locator('[data-wrapper-mode]').count(),5);
    assert.equal(await outer.locator('[data-interface-mode],.lj-entry-open-panel').count(),0);
    await calendar.click();await story.waitFor();assert(!await outer.isVisible());
    await opener.click();await outer.waitFor();assert(!await story.isVisible());
    await close();assert(await opener.evaluate(n=>n===document.activeElement));
    await open();await visible('[data-lj-settings-tab="common"]').click();await outer.waitFor({state:'hidden'});
    return {singleOpens:true,mutuallyExclusive:true,escapeRestoresFocus:true};
  });
  await check('一击开档位与暂停动作分开，右键可直接拉出菜单', async()=>{
    const before=await active();
    const master=layout==='desktop'?visible('.auto-scan7'):opener;
    if(layout==='desktop')await master.click();else await opener.dblclick({delay:90});
    await f.waitForFunction(v=>LivingJapanView.ui.bridge.store.read().livingJapanSettings.masterEnabled===v,!before.master);
    assert(!await outer.isVisible());
    const paused=await opener.innerText();
    if(layout!=='desktop')assert.match(paused,/停/);
    await master.click({button:'right'});await outer.waitFor();
    await outer.locator('[data-setting="masterEnabled"]').click();
    await f.waitForFunction(v=>LivingJapanView.ui.bridge.store.read().livingJapanSettings.masterEnabled===v,before.master);
    assert(await outer.isVisible());await close();
    return {before:before.master,after:(await active()).master,paused};
  });
  await check('读取设置无草稿即时跟随；已手改的草稿留在输入框',async()=>{
    await settings('reading');
    await open();await outer.locator('[data-wrapper-mode="guided"]').click();
    await f.waitForFunction(()=>document.querySelector('[data-settings-reading="wrapperMode"]').value==='guided');
    await close();
    await readField.selectOption('brief');
    await open();await outer.locator('[data-wrapper-mode="detailed"]').click();
    await f.waitForFunction(()=>LivingJapanView.ui.bridge.store.read().livingJapanSettings.wrapperMode==='detailed');
    assert.equal(await readField.inputValue(),'brief');await close();
    await visible('[data-settings-action="discard-all"]').click();
    assert.equal(await readField.inputValue(),'detailed');
    return {saved:'detailed',inProgress:'brief',afterDiscard:'detailed'};
  });
  await check('在设置页改名额后从快捷层切走，再切回仍留在原方案',async()=>{
    await settings('favorites');
    const card=f.locator('details[data-settings-card="quotas"]');
    if(!await card.evaluate(n=>n.open))await card.locator('summary').click();
    const input=card.locator('[data-peer-place-quota]:visible').first();
    const key=await input.getAttribute('data-peer-place-quota'), prior=Number(await input.inputValue());
    const old=(await active()).scene, next=old==='shopping'?'daily':'shopping';
    const intended=prior===19?18:19;
    await input.fill(String(intended));await open();
    const select=outer.locator('select[aria-label="周边倾向"]');
    await select.selectOption(next);
    await f.waitForFunction(id=>document.querySelector('[data-quota-field="peerQuotaScene"]').value===id,next);
    const switched=await active();assert.equal(switched.saved[old][key],intended);
    await select.selectOption(old);
    await f.waitForFunction(([id,value])=>document.querySelector('[data-peer-place-quota="'+id+'"]').value===value,[key,String(intended)]);
    assert(await outer.locator('.lj-entry-scene-dot').isVisible());
    await close();return {category:key,originalScene:old,nextScene:next,original:prior,edited:intended,restored:Number(await input.inputValue())};
  });
  await check('连续点选期间落盘延迟 250 毫秒，最后的档位和场景有效',async()=>{
    await open();
    const writes=[];
    const pattern='**/__lj28_audit__/api/files/upload';
    const delay=async route=>{
      const d=route.request().postDataJSON();
      if(d.name==='living-japan-user-data.json'){
        await new Promise(done=>setTimeout(done,250));
        const v=JSON.parse(Buffer.from(d.data,'base64').toString('utf8')).livingJapanSettings;
        writes.push([v.wrapperMode,v.peerQuotaScene]);
      }
      await route.fallback();
    };
    await page.route(pattern,delay);
    try{
      const times=[];
      for(const mode of ['brief','guided']){
        times.push(performance.now());
        await outer.locator('[data-wrapper-mode="'+mode+'"]').click();
      }
      const choice=outer.locator('select[aria-label="周边倾向"]');
      for(const id of ['night','uniform','daily']){
        times.push(performance.now());await choice.selectOption(id);
      }
      await f.waitForFunction(()=>{const n=document.querySelector('#lj-panel-quick-controls');return n.getAttribute('aria-busy')!=='true' && LivingJapanView.ui.bridge.store.read().livingJapanSettings.wrapperMode==='guided' && LivingJapanView.ui.bridge.store.read().livingJapanSettings.peerQuotaScene==='daily';},null,{timeout:12000});
      assert(writes.length>=5 && writes.some(([m])=>m==='brief') && writes.some(([,q])=>q==='uniform'),JSON.stringify(writes));
      assert.equal(await choice.inputValue(),'daily');
      await close();return {delayMs:250,inputIntervalsMs:times.slice(1).map((t,i)=>Math.round(t-times[i])),writes};
    }finally{await page.unroute(pattern,delay);}
  });
  await check('只开关快捷面板的显示耗时与地图重算',async()=>{
    const stats=()=>f.evaluate(async()=>{const b=LivingJapanView.ui.bridge;
      const s=await b.catalog.workerStats();return {revision:b.store.read().revision,queries:s.viewportRequests,layouts:s.viewportRecalculations,reads:s.viewportSpatialFileReads};});
    const before=await stats(),ms=[];
    for(let i=0;i<3;i++){
      const t=performance.now();await open();
      await f.evaluate(()=>new Promise(done=>requestAnimationFrame(done)));
      ms.push(Math.round(performance.now()-t));await close();
    }
    const after=await stats();assert.deepEqual(after,before);
    return {samplesMs:ms,before,after};
  });
  await check('宿主浮球菜单与工作台设置共用档位；方向键可走完整五格',async()=>{
    await actions.close();
    const fab=page.locator('#living-japan-open'),host=page.locator('#living-japan-floating-menu');
    if(layout==='mobile'){
      const rect=await fab.boundingBox(),cdp=await page.context().newCDPSession(page);
      try{
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:rect.x+rect.width/2,y:rect.y+rect.height/2}]});
        await host.waitFor({state:'visible'});
      }finally{await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();}
    }else await fab.click({button:'right'});
    await host.waitFor();
    assert.equal(await host.locator('[data-interface-mode]').count(),2);
    assert.equal(await host.locator('.lj-entry-open-panel').count(),1);
    assert.equal(await host.locator('[data-wrapper-mode]').count(),5);
    const row=host.locator('[data-wrapper-mode="brief"]');
    await row.focus(); await row.press('ArrowRight');
    const next=host.locator('[data-wrapper-mode="standard"]');
    assert(await next.evaluate(n=>n===document.activeElement));
    await next.press('Enter');
    await host.locator('[data-wrapper-mode="standard"][aria-checked=true]').waitFor();
    await host.locator('.lj-entry-open-panel').click();
    await opener.waitFor();await settings('reading');
    await f.waitForFunction(()=>document.querySelector('[data-settings-reading="wrapperMode"]').value==='standard');
    return {method:layout==='mobile'?'触控长按':'右键',saved:(await active()).mode,reading:await readField.inputValue()};
  });
  // Measure the actual shell first. Exact desktop CSS breakpoints additionally constrain the installed iframe.
  const sizeOfHeader=()=>f.evaluate(()=>{
    const header=[...document.querySelectorAll('.top7,.top')].find(n=>n.getClientRects().length);
    const rect=n=>{const r=n.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,height:r.height,width:r.width};};
    const nav=[...header.querySelectorAll('nav [data-go]')].filter(n=>n.getClientRects().length).map(n=>({label:n.innerText,...rect(n)}));
    const controls=[...header.querySelectorAll('.lj-header-status button,.lj-injection-pair button,[data-story-peek-toggle]')].filter(n=>n.getClientRects().length).map(n=>({label:n.innerText,...rect(n)}));
    const pair=header.querySelector('.lj-injection-pair');
    return {innerWidth,header:rect(header),nav,controls,pair:pair && rect(pair),tools:rect(header.querySelector('.tools7,.win'))};
  });
  function verifySize(row) {
    assert.equal(row.nav.length,4);
    assert(row.nav.every(n=>Math.abs(n.top-row.nav[0].top)<2 && n.width>0));
    const first=Math.min(...row.controls.map(n=>n.left));
    assert(row.nav.at(-1).right<=first+1 && row.tools.right<=row.innerWidth+1,JSON.stringify(row));
    if(layout==='desktop') {
      const calendar=row.controls.at(-1);
      assert.equal(row.pair.height,28);
      assert.equal(calendar.height,28);
      assert(Math.abs(row.pair.top-calendar.top)<=1 && row.pair.right<=calendar.left);
      assert(row.controls.slice(0,2).every(b=>b.height>=26 && b.top>=row.pair.top && b.bottom<=row.pair.bottom));
    }
    else assert(row.controls.length===3 && row.controls.every(n=>n.right<=row.innerWidth+1));
  }
  const view=page.locator('#living-japan-viewport iframe:visible');
  async function sizes(label) {
    const r=await sizeOfHeader();verifySize(r);result.sizes.push({label,...r});save();
  }
  if(layout==='desktop'){
    for(const section of ['map','region','package','diagnostic','settings']){
      if(section==='settings')await settings('common');
      else await visible('.top7 nav [data-go="'+section+'"]').click();
      for(const width of [840,1050]){
        await view.evaluate((n,w)=>{n.style.width=w+'px';},width);
        await f.waitForFunction(w=>innerWidth===w,width);await sizes(section+' · 实机框内断点');
      }
    }
    await view.evaluate(n=>n.style.removeProperty('width'));
  }else if(layout==='mobile'){
    for(const width of [360,390,430]){
      await page.setViewportSize({width,height:844});
      await page.waitForFunction(w=>Math.abs(document.querySelector('#living-japan-viewport iframe:not([hidden])').getBoundingClientRect().width-w)<12,width);
      await sizes('宿主视窗 '+width);
    }
  }else await sizes('宿主电脑竖窗');
  save();
  return {reportFile:file};
};
