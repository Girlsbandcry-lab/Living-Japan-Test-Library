'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(path.join(process.env.USERPROFILE,
  '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const { startHostGate } = require('./host-readonly-gate.cjs');

const layout = process.argv[2] || 'desktop';
const windows = {desktop:[1360,850,'横版'],portrait:[760,1000,'竖窗'],mobile:[390,844,'手机窄屏']};
assert(Object.hasOwn(windows, layout));
const [width,height,title] = windows[layout], touch = layout === 'mobile';
const origin = 'http://127.0.0.1:8964';
const directory = path.resolve(__dirname, '../docs/轮次交接/assets/round32');
const evidence = fs.mkdtempSync(path.join(os.tmpdir(),'lj32-' + layout + '-'));
const report = {host:origin, layout, viewport:{width,height}, touch, method:'真实酒馆、临时聊天、隔离配置、Chrome 自动化', checks:{}};
const profileFiles = ['living-japan-user-data.json','living-japan-map-ui.json','living-japan-board-selection.json'];
async function profileHashes() {
  return Promise.all(profileFiles.map(async name => {
    const r = await fetch(origin + '/user/files/' + name,{cache:'no-store'});
    return r.status + '/' + crypto.createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex');
  }));
}

async function run() {
  const before = await profileHashes();
  const gate = await startHostGate(origin), memoryFiles = new Map();
  let browser, page, stage = '启动', screenshotNames = [];
  try {
    browser = await chromium.launch({args:gate.chromeArgs,headless:true,executablePath:
      path.join(process.env.ProgramFiles,'Google/Chrome/Application/chrome.exe')});
    const ctx = await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch,
      colorScheme:'light',serviceWorkers:'block'});
    const dataPaths = [], modelRequests = [];
    await ctx.route('**/*', async route => {
      const req = route.request(), u = new URL(req.url()), p = decodeURIComponent(u.pathname);
      if (!['http:','https:'].includes(u.protocol)) return route.continue();
      if (u.origin !== origin) return route.abort();
      if (/\/api\/(backends\/.+\/generate|horde\/generate|kobold\/generate)/.test(p)) {
        modelRequests.push(p); return route.abort();
      }
      if (req.method() === 'POST' && p === '/api/files/upload') {
        const d = req.postDataJSON();
        memoryFiles.set('/user/files/' + d.name,Buffer.from(d.data,'base64'));
        return route.fulfill({json:{path:'/user/files/' + d.name}});
      }
      if (memoryFiles.has(p)) return route.fulfill({contentType:'application/json',body:memoryFiles.get(p)});
      if (profileFiles.some(name => p === '/user/files/' + name)) return route.fulfill({status:404,body:''});
      if (req.method() === 'POST' && /\/api\/(?:settings\/save|chats\/(?:save|new|delete)|stats\/update|thumbnails\/invalidate|backgrounds\/set)$/.test(p))
        return route.fulfill({json:{ok:true}});
      if (req.method() === 'GET' && /\/(?:data\/|region-packs\/|chunks\/)/i.test(p)) dataPaths.push(p);
      return route.continue();
    });
    page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    const cdp = touch ? await ctx.newCDPSession(page) : null;
    const fab = page.locator('#living-japan-open'), control = page.locator('#living-japan-floating-control');
    const draft = page.locator('#send_textarea'), menu = page.locator('#living-japan-floating-menu');
    const wait = ms => page.waitForTimeout(ms);
    const setStage = name => { stage = name; console.log(layout,stage); };
    async function touchEvent(type,p) {
      await cdp.send('Input.dispatchTouchEvent', {type,touchPoints:p ? [{x:p.x,y:p.y,radiusX:2,radiusY:2}] : []});
    }
    async function activate(locator) { if (touch) await locator.tap(); else await locator.click(); }
    const now = () => page.evaluate(() => performance.now());
    const log = () => page.evaluate(() => window.shimaAudit.events.slice());
    const mounts = () => page.evaluate(() => window.shimaAudit.mounts);
    const waitAttr = (name,v,timeout=10000) => page.waitForFunction(([n,value]) =>
      document.querySelector('#living-japan-floating-control').getAttribute(n) === value,[name,v],{timeout});
    const pos = () => control.boundingBox();
    async function screenshot(label) {
      const name = title + '-' + label + '.png';
      await page.screenshot({path:path.join(evidence,name)});
      screenshotNames.push(name);
    }
    const activeEdge = () => control.getAttribute('data-edge-hidden');
    const center = r => ({x:r.x + r.width / 2,y:r.y + r.height / 2});
    function edgePoint(edge, offset, r) {
      const p = center(r);
      if (edge === 'left') p.x = r.x + offset;
      if (edge === 'right') p.x = r.x + r.width - offset;
      if (edge === 'top') p.y = r.y + offset;
      if (edge === 'bottom') p.y = r.y + r.height - offset;
      return p;
    }
    async function dragTo(target) {
      const rect = await pos(), edge = await activeEdge(), pivot = center(rect);
      const start = edge ? edgePoint(edge,10,rect) : pivot;
      const end = {x: Math.min(width-1,Math.max(1,start.x+target.x-pivot.x)),
        y: Math.min(height-1,Math.max(1,start.y+target.y-pivot.y))};
      if (touch) {
        await touchEvent('touchStart',start);
        for (let i=1;i<=6;i++) await touchEvent('touchMove',{
          x:start.x+(end.x-start.x)*i/6,y:start.y+(end.y-start.y)*i/6});
        await touchEvent('touchEnd');
      } else {
        await page.mouse.move(start.x,start.y); await page.mouse.down();
        await page.mouse.move(end.x,end.y,{steps:6}); await page.mouse.up();
        await page.mouse.move(Math.floor(width*.62),Math.floor(height*.62));
      }
      await draft.focus();
    }
    const middle = {x:Math.round(width*.72),y:Math.round(height*.56)};
    async function verifyShape(season,daypart,weather,options={}) {
      await waitAttr('data-weather',weather);
      const expected = {season,daypart,weather,showBadge:true,enabled:true,edge:'none',uiTheme:'day',...options};
      await page.waitForFunction(opts => window.shimaAudit.matches(opts), expected,{timeout:4500});
      return expected;
    }
    await page.goto(origin + '/__lj28_transport_check__');
    assert.match(await page.locator('body').innerText(),/isolated/);
    await page.goto(origin,{waitUntil:'domcontentloaded'});
    await fab.waitFor({timeout:90000});
    await page.waitForFunction(() => !!window.SillyTavern?.getContext?.().eventSource,null,{timeout:90000});
    await page.evaluate(async () => { const st = await import('/script.js'); await st.newAssistantChat({temporary:true}); });
    await page.waitForFunction(() => document.querySelector('#living-japan-open .lj-shima-svg'),null,{timeout:25000});
    await page.waitForFunction(() => window.LivingJapanBridge?.session?.runtime?.isBooted(),null,{timeout:90000});
    await page.evaluate(async () => {
      const ctl = document.querySelector('#living-japan-floating-control'), button = document.querySelector('#living-japan-open');
      const base = document.querySelector('#living-japan-entry-styles').href;
      const { buildShimaEnagaSvg } = await import(new URL('shima-enaga-svg.js',base));
      const canonical = s => s.replace(/ljg\d+/g,'ljg_');
      const audit = window.shimaAudit = {events:[],mounts:0,expected:new Map(),matches(opts) {
        const key = JSON.stringify(opts);
        if (!this.expected.has(key)) {
          const node = document.createElement('div');
          node.innerHTML = buildShimaEnagaSvg(opts);
          this.expected.set(key,canonical(node.firstElementChild.outerHTML));
        }
        return this.expected.get(key) === canonical(button.querySelector('svg')?.outerHTML || '');
      }};
      const add = (type,value) => audit.events.push({type,value,ms:performance.now()});
      new MutationObserver(records => {
        for (const r of records) if (r.type === 'childList') {
          audit.mounts++; add('svg',ctl.dataset.weather);
        } else if (ctl.getAttribute(r.attributeName)!==r.oldValue) add(r.attributeName,ctl.getAttribute(r.attributeName));
      }).observe(button,{childList:true});
      new MutationObserver(records => {
        for (const r of records) if (ctl.getAttribute(r.attributeName)!==r.oldValue)
          add(r.attributeName,ctl.getAttribute(r.attributeName));
      }).observe(ctl,{attributes:true,attributeOldValue:true,
        attributeFilter:['data-pulse','data-menu-open','data-panel-open','data-edge-hidden','data-dragging']});
      document.addEventListener('input', e=>{if(e.target.id==='send_textarea') add('input',null);},true);
      document.addEventListener('click', e=>{if(button.contains(e.target)) add('click',e.detail);},true);
      document.addEventListener('pointerdown', e=>{if(button.contains(e.target)) add('down',e.pointerType);},true);
    });
    await dragTo(middle);
    await wait(650);
    setStage('首次打开前的草稿、合并刷新、资源读取');
    const scriptsBefore = dataPaths.length, m0 = await mounts();
    const dayCases = [
      ['2024年4月5日清晨，天气晴朗。','spring','dawn','clear'],
      ['2024年7月9日正午，天气多云。','summer','day','cloudy'],
      ['2024年10月3日傍晚，下着小雨。','autumn','dusk','rain'],
      ['2024年1月8日深夜，下起大雪。','winter','night','snow'],
      ['2024年10月3日深夜，台风登陆。','autumn','night','wind']
    ];
    await draft.fill('');
    await verifyShape('none','none','none');
    const firstMounts = await mounts(), t0 = await now();
    await draft.fill('春'); await draft.fill('春天清晨'); await draft.fill(dayCases[0][0]);
    await verifyShape(...dayCases[0].slice(1));
    const events = (await log()).filter(e=>e.ms>=t0);
    const lastInput = events.filter(e=>e.type==='input').at(-1);
    const firstRender = events.find(e=>e.type==='svg');
    assert(lastInput && firstRender);
    const delay = firstRender.ms - lastInput.ms;
    assert(delay>=168 && delay<1000,'实际输入刷新耗时 '+delay);
    assert.equal(await mounts()-firstMounts,1,'连续输入只替换一次图标');
    for (const row of dayCases.slice(1)) { await draft.fill(row[0]); await verifyShape(...row.slice(1)); }
    assert.equal(await control.getAttribute('data-panel-open'),'false');
    const repeated = await mounts();
    await draft.fill(dayCases.at(-1)[0]+'风声不停。'); await wait(360);
    assert.equal(await mounts(),repeated);
    report.checks.coldInput = {beforePanel:true,debounceMs:Math.round(delay),burstReplacements:1,
      weather:dayCases.map(r=>r.slice(1)),sameSignatureReplacements:0,totalSvgReplacements:repeated-m0,
      dataRequests:dataPaths.slice(scriptsBefore)};
    assert.deepEqual(report.checks.coldInput.dataRequests,[],'草稿更新不应读取资料分片');

    if (layout === 'desktop') {
      setStage('仅输入钟点区间，核对结束时刻的天色');
      report.checks.clockRanges = [];
      for (const [range,expected] of [['11:00~12:00','day'],['15:30~17:30','dusk'],
        ['18:00~21:00','night'],['23:30~00:30','night'],['傍晚17:00~21:00','night']]) {
        await draft.fill(''); await verifyShape('none','none','none');
        const t = await now(), initial = await mounts(), n = dataPaths.length;
        await draft.pressSequentially(range,{delay:14});
        await verifyShape('none',expected,'none');
        const rows = (await log()).filter(e=>e.ms>=t);
        const typed=rows.filter(e=>e.type==='input').at(-1), drawn=rows.filter(e=>e.type==='svg').at(-1);
        assert(typed && drawn); assert.equal(await mounts()-initial,1); assert.equal(dataPaths.length,n);
        report.checks.clockRanges.push({input:range,daypart:expected,afterFinalKeyMs:Math.round(drawn.ms-typed.ms),
          svgReplacements:1,dataRequests:0});
      }
      await draft.fill(dayCases.at(-1)[0]); await verifyShape(...dayCases.at(-1).slice(1));
    }

    setStage('快捷开关、跳过草稿与菜单切换保持图形');
    async function openMenu() {
      if (touch) {
        const p = center(await pos()); await touchEvent('touchStart',p);
        await menu.waitFor(); await touchEvent('touchEnd');
      } else await fab.click({button:'right'});
      await menu.waitFor();
    }
    async function dismissMenu() {
      await page.keyboard.press('Escape');
      await menu.waitFor({state:'hidden'});
    }
    const startMenu = await now(), mMenu = await mounts();
    await openMenu();
    const openEvent = (await log()).filter(e=>e.ms>=startMenu && e.type==='data-menu-open' && e.value==='true').at(-1);
    const pressStart = (await log()).filter(e=>e.ms>=startMenu && e.type==='down').at(-1);
    if(touch) { assert(openEvent && pressStart); const ms=openEvent.ms-pressStart.ms;
      assert(ms>=520 && ms<1050,'长按耗时 '+ms); report.checks.longPressMs=Math.round(ms); }
    await wait(260);
    assert.equal(await control.getAttribute('data-panel-open'),'false');
    const unrelated = menu.locator('[data-wrapper-mode][aria-checked=false]').first();
    await activate(unrelated); await wait(200);
    assert.equal(await mounts(),mMenu,'无关快捷设置或开菜单重挂了图标');
    const skip = menu.locator('[data-setting=skipUserLocationInput]');
    await activate(skip); await verifyShape('none','none','none');
    await activate(skip); await verifyShape(...dayCases.at(-1).slice(1));
    await dismissMenu();
    await fab.focus(); await fab.press('Shift+F10'); await menu.waitFor(); await dismissMenu();
    await fab.focus(); await fab.press('ContextMenu'); await menu.waitFor(); await dismissMenu();
    report.checks.menu = {physical:touch?'长按':'右键',keyboard:['Shift+F10','ContextMenu'],
      unrelatedReplacements:0,skipAndRestore:true};

    setStage('双击开关与暂停、恢复脉冲');
    const style = () => fab.evaluate(b => {
      const s=getComputedStyle(b), r=b.getBoundingClientRect(), svg=b.querySelector('svg');
      return {width:r.width,height:r.height,filter:s.filter,overflow:s.overflow,svgOverflow:getComputedStyle(svg).overflow,
        sleepingLetters:!!svg.querySelector('.shima-zzz-a'),name:b.getAttribute('aria-label')};
    });
    async function doubleClick(enabled,pulse) {
      const t = await now();
      await fab.evaluate((button,kind)=>{
        const ctl=button.parentElement;
        function relativeSvgCenter() {
          const r=button.querySelector('svg').getBoundingClientRect();
          return r.top+r.height/2-ctl.getBoundingClientRect().top;
        }
        const baseline=relativeSvgCenter();
        const measured=window.shimaAudit.pulseMotion={samples:[],settled:null};
        let activeAt;
        function frame() {
          const dy=relativeSvgCenter()-baseline;
          if (ctl.dataset.pulse===kind) {
            activeAt ??= performance.now();
            measured.samples.push({ms:performance.now()-activeAt,dy});
          } else if (activeAt!==undefined) {
            measured.settled=dy;
            return;
          }
          requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
      },pulse);
      if(touch) { const p=center(await pos()); await page.touchscreen.tap(p.x,p.y); await page.touchscreen.tap(p.x,p.y); }
      else await fab.dblclick({delay:38});
      await waitAttr('data-pulse',pulse);
      assert.equal(await control.getAttribute('data-enabled'),String(enabled));
      await waitAttr('data-pulse',null);
      await page.waitForFunction(()=>window.shimaAudit.pulseMotion.settled!==null);
      const motion=await page.evaluate(()=>window.shimaAudit.pulseMotion);
      const nearMiddle=motion.samples.filter(s=>s.ms>=95&&s.ms<=275);
      assert(nearMiddle.length>0,'没有采到脉冲中段');
      const peak=nearMiddle.reduce((a,b)=>(enabled ? b.dy<a.dy : b.dy>a.dy) ? b:a);
      assert(enabled ? peak.dy<-2 : peak.dy>1,
        pulse+' 中段 SVG 实际纵向位移 '+peak.dy+'px');
      assert(Math.abs(motion.settled)<0.25,pulse+' 结束后未归位 '+motion.settled+'px');
      const skin = await style();
      assert.equal(skin.width,56); assert.equal(skin.height,56); assert.equal(skin.overflow,'visible');
      assert.equal(skin.svgOverflow,'visible'); assert(!skin.filter.includes('grayscale'));
      if(!enabled) assert.match(skin.name,/已暂停/);
      const rows = (await log()).filter(r=>r.ms>=t), on=rows.find(r=>r.type==='data-pulse'&&r.value===pulse),
        off=rows.find(r=>r.type==='data-pulse'&&r.value===null);
      assert(on && off); assert(off.ms-on.ms>=359 && off.ms-on.ms<700);
      assert(!rows.some(r=>r.type==='data-panel-open'&&r.value==='true'));
      const saved = memoryFiles.get('/user/files/living-japan-user-data.json');
      assert(saved); assert.equal(JSON.parse(saved).livingJapanSettings.masterEnabled,enabled);
      return {pulse,ms:Math.round(off.ms-on.ms),panelOpens:0,saved:true,style:skin,
        actualSvgMotion:{sampledFrames:motion.samples.length,midpointPeakMs:Math.round(peak.ms),
          yPixels:Number(peak.dy.toFixed(2)),settledYPixels:Number(motion.settled.toFixed(2))}};
    }
    report.checks.doubleClick=[await doubleClick(false,'sleep'),await doubleClick(true,'wake')];

    setStage('单击与键盘即时打开、实际布局');
    async function panelVisible() {
      const skip = page.locator('[data-workflow-role-exit]:visible').first();
      await page.waitForFunction(() => document.querySelector('[data-workflow-role-exit]')?.offsetWidth ||
        [...document.querySelectorAll('#living-japan-viewport iframe')].some(f=>f.offsetWidth && f.contentWindow?.LivingJapanView),
        null,{timeout:65000});
      if (await skip.count()) await skip.click();
      await waitAttr('data-panel-open','true',45000);
      if (await page.locator('#living-japan-viewport').getAttribute('data-layout') !== layout)
        await page.evaluate(async v => (await window.LivingJapanReady).setLayout(v),layout);
      await page.waitForFunction(l => document.querySelector('#living-japan-viewport')?.dataset.layout===l &&
        [...document.querySelectorAll('#living-japan-viewport iframe')].some(f=>f.offsetWidth&&f.contentWindow?.LivingJapanView),
        layout,{timeout:45000});
      const f = await (await page.locator('#living-japan-viewport iframe:visible').first().elementHandle()).contentFrame();
      await f.locator('#ljLoading:visible').waitFor({state:'hidden',timeout:65000});
      return f;
    }
    async function closePanel(f) {
      await activate(f.locator('button[title="关闭"]:visible,button[aria-label="关闭"]:visible').first());
      await waitAttr('data-panel-open','false');
    }
    const started = await now();
    await activate(fab);
    let frame = await panelVisible(); await closePanel(frame);
    const times = (await log()).filter(r=>r.ms>=started);
    const firstClick=times.find(r=>r.type==='click'), firstOpen=times.find(r=>r.type==='data-panel-open'&&r.value==='true');
    assert(firstClick && firstOpen && firstOpen.ms-firstClick.ms>=209);
    report.checks.open = {singleClickMs:Math.round(firstOpen.ms-firstClick.ms),actualLayout:layout,keyboard:[]};
    for (const key of ['Enter','Space']) {
      const t=await now();
      await fab.focus(); await fab.press(key);
      frame=await panelVisible();
      const rows=(await log()).filter(e=>e.ms>=t);
      const click=rows.find(r=>r.type==='click'&&r.value===0), opened=rows.find(r=>r.type==='data-panel-open'&&r.value==='true');
      assert(click && opened && opened.ms-click.ms<205, '键盘立即打开 '+key+' '+(opened?.ms-click?.ms));
      report.checks.open.keyboard.push({key,afterClickMs:Math.round(opened.ms-click.ms)});
      await closePanel(frame);
    }
    setStage('日夜外观与四边真实点击穿透');
    const theme = v=>page.evaluate(async value => {
      const b=await window.LivingJapanReady; await b.store.update(d=>{(d.extensionUi ||= {}).theme=value;});
    },v);
    const dayRow = dayCases[layout==='desktop'?0:layout==='portrait'?1:2];
    await theme('day'); await draft.fill(dayRow[0]); await verifyShape(...dayRow.slice(1));
    await draft.evaluate(e=>e.blur()); await wait(100);
    await screenshot('日间-' + ({desktop:'春晨晴',portrait:'夏昼多云',mobile:'秋暮细雨'})[layout]);
    await theme('night'); await waitAttr('data-theme','night');
    const nightRow=dayCases[layout==='portrait'?4:3]; await draft.fill(nightRow[0]);
    await verifyShape(...nightRow.slice(1),{uiTheme:'night'});
    const sizes=await page.evaluate(()=>({w:visualViewport.width,h:visualViewport.height}));
    assert(Math.abs(sizes.w-width)<2 && Math.abs(sizes.h-height)<2,JSON.stringify(sizes));
    report.checks.edges=[];
    for (const edge of ['left','right','top','bottom']) {
      const t=await now();
      const target={x:Math.round(width*.52),y:Math.round(height*.52)};
      if(edge==='left') target.x=29; if(edge==='right') target.x=width-29;
      if(edge==='top') target.y=29; if(edge==='bottom') target.y=height-29;
      await dragTo(target); await waitAttr('data-edge-hidden',edge,4500);
      await verifyShape(...nightRow.slice(1),{uiTheme:'night',edge});
      const rect=await pos(); assert.equal(rect.width,58); assert.equal(rect.height,58);
      const probes=await page.evaluate(coords=>coords.map(p=>{
        const el=document.elementFromPoint(p.x,p.y);
        return {offset:p.offset,hitsEntry:!!el?.closest('#living-japan-floating-control')};
      }),[2,12,24,33,48].map(offset=>({...edgePoint(edge,offset,rect),offset})));
      assert.deepEqual(probes.map(p=>p.hitsEntry),[true,true,true,false,false],edge+' '+JSON.stringify(probes));
      const empty=edgePoint(edge,39,rect);
      await page.evaluate(()=> {
        window.shimaAudit.tapTarget=null;
        const guard=e=>{ e.preventDefault();e.stopImmediatePropagation(); };
        const down=e=>{
          window.shimaAudit.tapTarget={entry:!!e.target.closest?.('#living-japan-floating-control'),tag:e.target.tagName,
            pointer:e.pointerType};
          guard(e); document.addEventListener('click',guard,{capture:true,once:true});
          setTimeout(()=>document.removeEventListener('click',guard,true),170);
        };
        document.addEventListener('pointerdown',down,{capture:true,once:true});
      });
      if(touch) await page.touchscreen.tap(empty.x,empty.y);
      else await page.mouse.click(empty.x,empty.y);
      const actual=await page.evaluate(()=>window.shimaAudit.tapTarget); assert(actual&&!actual.entry);
      assert.equal(await activeEdge(),edge);
      const hot=edgePoint(edge,10,rect);
      if(edge===({desktop:'right',portrait:'top',mobile:'bottom'})[layout]) {
        if(layout==='mobile') {
          await page.evaluate(async()=>{ const b=await window.LivingJapanReady;
            await b.store.update(d=>{d.livingJapanSettings.masterEnabled=false;}); });
          await verifyShape(...nightRow.slice(1),{uiTheme:'night',edge,enabled:false});
        }
        await screenshot('夜间-'+({desktop:'右侧探头雪夜',portrait:'顶边探头夜风',mobile:'下沿睡鸟雪夜'})[layout]);
        if(layout==='mobile') await page.evaluate(async()=>{const b=await window.LivingJapanReady;
          await b.store.update(d=>{d.livingJapanSettings.masterEnabled=true;});});
      }
      if(touch) {await touchEvent('touchStart',hot); await waitAttr('data-edge-hidden',null); await touchEvent('touchCancel');}
      else {await page.mouse.move(hot.x,hot.y); await waitAttr('data-edge-hidden',null);}
      const gestureEvents=(await log()).filter(e=>e.ms>=t);
      const start=gestureEvents.find(e=>e.type==='data-dragging'&&e.value==='true');
      const release=gestureEvents.find(e=>e.type==='data-dragging'&&e.value===null);
      const hidden=gestureEvents.find(e=>e.type==='data-edge-hidden'&&e.value===edge);
      assert(start && release && hidden);
      const whileDragging=gestureEvents.filter(e=>e.type==='svg'&&e.ms>start.ms&&e.ms<release.ms).length;
      assert.equal(whileDragging,0); assert(hidden.ms-release.ms>=1060);
      report.checks.edges.push({edge,probes,nativePointer:actual,svgReplacementsWhileDragging:whileDragging,
        msAfterRelease:Math.round(hidden.ms-release.ms),reveal:true});
      await dragTo(middle);
    }
    await wait(350);
    assert.equal(await control.getAttribute('data-panel-open'),'false');
    assert.equal(await control.getAttribute('data-menu-open'),'false');
    assert.deepEqual(modelRequests,[]);
    report.screenshots=screenshotNames;
    report.checks.isolation={temporaryChat:true,memoryOnlyWrites:[...memoryFiles.keys()].map(k=>path.basename(k)),
      modelRequests:modelRequests.length,deniedAtProxy:gate.blocked};
    await ctx.close();
  } catch (e) {
    report.failure={stage,error:String(e.stack||e)};
    if(page) {
      report.lastBrowserEvents=await page.evaluate(()=>window.shimaAudit?.events.slice(-30)).catch(()=>[]);
      await page.screenshot({path:path.join(evidence,'failure.png'),timeout:2500}).catch(()=>{});
    }
    throw e;
  } finally {
    await browser?.close(); await gate.close();
    report.personalProfilesUnchanged=JSON.stringify(before)===JSON.stringify(await profileHashes());
    fs.writeFileSync(path.join(evidence,'result.json'),JSON.stringify(report,null,2)+'\n');
    console.log('本轮临时记录',evidence);
    assert(report.personalProfilesUnchanged,'原宿主配置在本轮期间发生变化');
  }
  fs.mkdirSync(directory,{recursive:true});
  for (const name of screenshotNames) fs.copyFileSync(path.join(evidence,name),path.join(directory,name));
  fs.copyFileSync(path.join(evidence,'result.json'),path.join(directory,title+'-酒馆实测.json'));
  fs.rmSync(evidence,{recursive:true,force:true});
}
run().catch(e=>{console.error(e);process.exitCode=1;});
