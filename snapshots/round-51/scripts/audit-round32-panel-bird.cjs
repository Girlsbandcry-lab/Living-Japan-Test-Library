'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

const layout = process.argv[2] || 'desktop';
const names = {desktop:'横版', portrait:'竖窗', mobile:'手机窄屏'};
assert(Object.hasOwn(names,layout));
const output = path.resolve(__dirname,'../docs/轮次交接/assets/round32/共显开关');
const file = path.join(output,names[layout]+'-酒馆实测.json');

async function verify({page,f,endpoint}) {
  fs.mkdirSync(output,{recursive:true});
  const hashPreferences=async()=>{
    const response=await fetch('http://127.0.0.1:8964/user/files/living-japan-map-ui.json',{cache:'no-store'});
    return response.status+'/'+require('node:crypto').createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');
  };
  const originalPreferences=await hashPreferences();
  const mobile = layout==='mobile';
  if (layout==='portrait') await page.setViewportSize({width:760,height:1000});
  const cdp = mobile ? await page.context().newCDPSession(page) : null;
  const fab = page.locator('#living-japan-open'), ctl = page.locator('#living-japan-floating-control');
  const drawer = page.locator('#living-japan-viewport'), menu = page.locator('#living-japan-floating-menu');
  const field = '[data-settings-common=keepBirdWithPanel]';
  const wording='打开面板时同时保留小山雀';
  const visible = sel => f.locator(sel).filter({visible:true}).first();
  const click = locator => mobile ? locator.tap() : locator.click();
  const result = {layout,host:'8964',viewport:page.viewportSize(),touchSimulated:mobile,themes:{},screens:[]};
  async function settings(){
    if (!await visible('[data-lj-settings-tab=common]').count()) await click(visible('#settingsButton,.tools7 button[title="设置"]'));
    await click(visible('[data-lj-settings-tab=common]'));
    await visible(field).waitFor();
  }
  let lastBirdPoint;
  async function expectState(on) {
    await f.waitForFunction(({field,on})=>document.querySelector(field)?.getAttribute('aria-pressed')===String(on),{field,on});
    await page.waitForFunction(on=>{
      const b=document.querySelector('#living-japan-open'),s=getComputedStyle(b.parentElement);
      return (s.visibility!=='hidden' && Number(s.opacity)>0.99 && b.getClientRects().length>0)===on;
    },on);
    assert.equal(await ctl.getAttribute('data-panel-open'),'true');
    if(on) lastBirdPoint=pt(await fab.boundingBox());
    else {
      const probe=await fab.evaluate((b,p)=>{b.focus();return {
        hit:!!document.elementFromPoint(p.x,p.y)?.closest('#living-japan-open'), focused:document.activeElement===b,
        actual:getComputedStyle(b).visibility,host:getComputedStyle(b.parentElement).visibility,
        pointerEvents:getComputedStyle(b).pointerEvents};},lastBirdPoint);
      assert(!probe.focused,'隐藏的山雀仍能获得键盘焦点');
      assert.equal(probe.hit,false,'隐藏的山雀仍是点击目标 '+JSON.stringify(probe));
    }
  }
  async function toggleAndMeasure(on) {
    const mapCounters=()=>f.evaluate(async()=>{
      const {catalog,store}=LivingJapanView.ui.bridge;
      const {viewportRequests,viewportRecalculations,viewportSpatialFileReads}=await catalog.workerStats();
      return {viewportRequests,viewportRecalculations,viewportSpatialFileReads,revision:store.read().revision};
    });
    await page.evaluate(async()=>{
      const button=document.querySelector('#living-japan-open'),engine=(await window.LivingJapanReady).session.engine;
      const original=engine.collectChannelEntries;
      const p={tn:0,svg:0};const observer=new MutationObserver(list=>{p.svg+=list.length;});
      observer.observe(button,{childList:true});
      engine.collectChannelEntries=function(...args){if(args[1]==='TN')p.tn++;return original.apply(this,args);};
      window.finishBirdProbe=()=>{p.svg+=observer.takeRecords().length;observer.disconnect();engine.collectChannelEntries=original;return p;};
    });
    const before=await mapCounters();
    await click(f.getByText(wording,{exact:true}));await expectState(on);
    await page.waitForTimeout(260);
    const after=await mapCounters(),state=await page.evaluate(()=>window.finishBirdProbe());
    assert.deepEqual(after,before,'仅修改悬浮图标显示触发了地图或资料存档变化');
    assert.deepEqual(state,{tn:0,svg:0},'修改共显设置重算了时令或重新挂载了小山雀');
    return {state,mapDelta:Object.fromEntries(Object.keys(after).map(k=>[k,after[k]-before[k]]))};
  }
  async function open() {
    lastBirdPoint=pt(await fab.boundingBox());await click(fab);
    const frameHandle=page.locator('#living-japan-viewport iframe:visible').first();
    await frameHandle.waitFor({timeout:55000});
    if (await drawer.getAttribute('data-layout')!==layout)
      await page.evaluate(async l=>(await window.LivingJapanReady).setLayout(l),layout);
    await page.waitForFunction(l=>document.querySelector('#living-japan-viewport')?.dataset.layout===l &&
      [...document.querySelectorAll('#living-japan-viewport iframe')].some(x=>x.offsetWidth && x.contentWindow?.LivingJapanView),layout);
    f=await (await frameHandle.elementHandle()).contentFrame();
    await f.locator('#ljLoading:visible').waitFor({state:'hidden',timeout:65000});
    await settings();
  }
  async function close(){
    await click(visible('button[title="关闭"],button[aria-label="关闭"]'));
    await drawer.waitFor({state:'hidden'});
    await fab.waitFor();
  }
  const pt = box=>({x:box.x+box.width/2,y:box.y+box.height/2});
  async function touch(type,p){await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:p?[{...p,radiusX:2,radiusY:2}]:[]});}
  async function toPanel() {
    const fr=await page.locator('#living-japan-viewport iframe:visible').first().boundingBox();
    const v=page.viewportSize(),start=pt(await fab.boundingBox());
    const end={x:Math.min(v.width-36,fr.x+fr.width*.78),y:Math.min(v.height-38,fr.y+fr.height*.73)};
    if(mobile) {
      await touch('touchStart',start);
      for(let k=1;k<=8;k++)await touch('touchMove',{x:start.x+(end.x-start.x)*k/8,y:start.y+(end.y-start.y)*k/8});
      await touch('touchEnd');
    }else{
      await page.mouse.move(start.x,start.y);await page.mouse.down();
      await page.mouse.move(end.x,end.y,{steps:8});await page.mouse.up();
    }
    await page.waitForTimeout(520);
    const actual=pt(await fab.boundingBox());assert(Math.hypot(actual.x-end.x,actual.y-end.y)<3,'拖动后山雀未到面板上');
    const hit=await page.evaluate(p=>{
      const hits=document.elementsFromPoint(p.x,p.y);return {topIsBird:!!hits[0]?.closest('#living-japan-open'),
        panelUnder:hits.some(x=>x.matches('#living-japan-viewport iframe'))};
    },actual);
    assert.deepEqual(hit,{topIsBird:true,panelUnder:true});return hit;
  }
  async function modes(theme){
    await visible('[data-settings-common=theme]').selectOption(theme);
    await f.waitForFunction(t=>document.body.dataset.theme===t,theme);
    return measureRow();
  }
  async function measureRow(){
    await visible(field).evaluate(n=>n.scrollIntoView({block:'nearest',behavior:'instant'}));
    const geo=await visible(field).evaluate(b=>{
      const row=b.closest('.set12-row,.set-row'),select=document.querySelector('[data-settings-common=interfaceMode]');
      const modeRow=select.closest('.set12-row,.set-row'),r=b.getBoundingClientRect(),s=select.getBoundingClientRect();
      const bothInRow=(row&&row===modeRow)||!!modeRow?.contains(b);
      const rect=n=>[n.x,n.y,n.width,n.height].map(v=>Math.round(v*10)/10);
      const name=b.getAttribute('aria-label'),copy=b.closest('label').querySelector('span');
      const word=copy.innerText,range=document.createRange();range.selectNodeContents(copy);
      const lines=Array.from(range.getClientRects()).filter(l=>l.width>0),bounds=copy.getBoundingClientRect(),box=row.getBoundingClientRect();
      const completeTextInRow=lines.length>0&&lines.every(l=>l.left>=bounds.left-1&&l.right<=bounds.right+1&&
        l.top>=box.top&&l.bottom<=box.bottom&&l.left>=0&&l.right<=innerWidth);
      return {sameRow:bothInRow,name,visibleWording:word,completeTextInRow,lines:new Set(lines.map(l=>Math.round(l.top))).size,width:innerWidth,switchRect:rect(r),selectRect:rect(s),
        overlap:Math.max(0,Math.min(r.right,s.right)-Math.max(r.left,s.left)),
        centerOffsetY:Math.abs((r.top+r.height/2)-(s.top+s.height/2)),
        visibleInFrame:r.left>=0&&s.left>=0&&r.right<=innerWidth&&s.right<=innerWidth,
        rowFits:modeRow.scrollWidth<=modeRow.clientWidth+1};
    });
    assert(geo.sameRow&&geo.rowFits&&geo.visibleInFrame&&geo.overlap===0&&geo.centerOffsetY<=4,
      '同行布局异常 '+JSON.stringify(geo));
    assert.equal(geo.name,wording);assert.equal(geo.visibleWording,wording);assert(geo.completeTextInRow,JSON.stringify(geo));return geo;
  }
  await settings();
  if(await visible('[data-settings-common=pinned]').getAttribute('aria-pressed')==='true')
    await click(visible('[data-settings-common=pinned]'));
  await close();await open();await expectState(false);
  result.defaultPanelHidesBird=true;
  for(const theme of ['day','night']){
    console.log(layout,'常用设置',theme);
    const geo=await modes(theme);
    if(mobile && theme==='day'){
      result.narrowWidths=[];
      for(const w of [320,360,390]){
        await page.setViewportSize({width:w,height:844});
        await page.waitForFunction(w=>Math.abs(visualViewport.width-w)<2,w);
        await f.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
        const hostSize=await page.evaluate(()=>({inner:innerWidth,visual:visualViewport.width,frame:document.querySelector('#living-japan-viewport iframe:not([hidden])').getBoundingClientRect().width}));
        console.log(layout,'窄屏复查',w,hostSize,'内框',await f.evaluate(()=>innerWidth));
        assert(Math.abs(hostSize.frame-w)<8,'缩放后的框宽超出手机屏幕 '+JSON.stringify(hostSize));
        const measured=await measureRow();
        measured.hostViewportWidth=w;measured.visibleFrameWidth=hostSize.frame;
        result.narrowWidths.push(measured);
      }
    }
    const recompute=await toggleAndMeasure(true);
    console.log(layout,'共显通过',theme);const hit=await toPanel();
    const beforeWindow=await f.evaluateHandle(()=>window);
    await click(fab);await page.waitForTimeout(280);
    assert(await f.evaluate(w=>w===window,beforeWindow));await beforeWindow.dispose();
    assert(await visible(field).isVisible());await expectState(true);
    const before=await ctl.getAttribute('data-enabled');
    if(mobile) {
      const p=pt(await fab.boundingBox());await page.touchscreen.tap(p.x,p.y);await page.touchscreen.tap(p.x,p.y);
    }else await fab.dblclick({delay:45});
    await page.waitForFunction(old=>document.querySelector('#living-japan-floating-control').dataset.enabled!==old,before);
    assert.equal(await ctl.getAttribute('data-panel-open'),'true');
    if(mobile) {
      await touch('touchStart',pt(await fab.boundingBox()));await menu.waitFor();await touch('touchEnd');
    }else await fab.click({button:'right'});
    await menu.waitFor();
    assert.equal(await ctl.getAttribute('data-panel-open'),'true');
    await click(menu.locator('[data-setting=masterEnabled]'));
    await page.waitForFunction(old=>document.querySelector('#living-japan-floating-control').dataset.enabled===old,before);
    await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'});
    await f.waitForFunction(v=>{
      const master=document.querySelector('[data-settings-common=masterEnabled]');
      return master?.getAttribute('aria-pressed')===v && master.classList.contains('on')===(v==='true');
    },before);
    if(theme===(layout==='mobile'?'night':'day')) {
      const name=names[layout]+'-'+(theme==='day'?'日间':'夜间')+'-常用设置.png';
      await page.screenshot({path:path.join(output,name),animations:'disabled'});result.screens.push(name);
    }
    result.themes[theme]={geometry:geo,hit,recompute,unPinnedPanelStayedOpen:true,singleKeptSettingsOpen:true,shortcutToggledInjection:true};
    if(theme==='day'){await click(visible(field));await expectState(false);}
  }
  console.log(layout,'关闭面板、重新打开与刷新');await close();await open();await expectState(true);
  result.reopened=true;
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.LivingJapanBridge?.session?.runtime?.isBooted(),null,{timeout:90000});
  await open();await expectState(true);
  result.enabledSurvivesReload=true;
  await click(visible(field));await expectState(false);await close();
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.LivingJapanBridge?.session?.runtime?.isBooted(),null,{timeout:90000});
  await open();await expectState(false);
  result.disabledSurvivesReload=true;result.modelCalls=endpoint.length;
  assert.equal(result.modelCalls,0);
  result.personalMapPreferencesUnchanged=(await hashPreferences())===originalPreferences;
  assert(result.personalMapPreferencesUnchanged,'个人界面设置文件在实测期间发生改变');
  fs.writeFileSync(file,JSON.stringify(result,null,2)+'\n');
  return {reportFile:file};
}

module.exports=verify;
if(require.main===module){
  const r=spawnSync(process.execPath,[path.join(__dirname,'audit-settings-runtime.cjs'),layout,'round30-host'],
    {stdio:'inherit',env:{...process.env,LJ_ROUND30_DRIVER:__filename,LJ_ROUND30_PROOF:file}});
  process.exitCode=r.status??1;
}
