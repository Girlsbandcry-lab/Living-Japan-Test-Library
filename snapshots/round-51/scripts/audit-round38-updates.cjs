'use strict';
// Real 8964 host. Version/catalog fixtures exercise update states without writing the installed program or personal files.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const {chromium} = require(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const {startHostGate} = require('./host-readonly-gate.cjs');
const base = 'http://127.0.0.1:8964', out = path.resolve(__dirname,'../docs/轮次交接/assets/round38');
const sizes = {desktop:[1360,850],portrait:[760,1000],mobile:[390,844]};
const layout = process.argv[2] || 'desktop', [width,height] = sizes[layout];
const programName = '啾！本体有新版本，点我更新 ↻', bothName = '啾！本体和资料包都有更新啦 ✦';
async function main() {
  const gate = await startHostGate();
  const browser = await chromium.launch({executablePath:path.join(process.env.ProgramFiles,'Google/Chrome/Application/chrome.exe'),args:gate.chromeArgs});
  const catalogUrl='https://raw.githubusercontent.com/Girlsbandcry-lab/Living-Japan/802ff6af1214efbd84c577acf1a71d5b4bc243a0/region-packs/catalog.json';
  const catalog=await (await fetch(catalogUrl)).json();
  fs.mkdirSync(out,{recursive:true});
  try { for (const theme of ['day','night']) {
    const context = await browser.newContext({viewport:{width,height},isMobile:layout==='mobile',hasTouch:layout==='mobile',colorScheme:theme==='day'?'dark':'light',serviceWorkers:'block'});
    const writes = new Map(), counts={version:0,catalog:0,updates:0}, fixture = {program:false,packs:false}, results=[];
    const pack = catalog.packages.find(entry=>entry.id==='metro');
    await context.route('**/*',async route=>{
      const req=route.request(), u=new URL(req.url()), k=u.pathname;
      if(k==='/api/extensions/version'){
        counts.version++; return route.fulfill({json:{isUpToDate:!fixture.program,remoteUrl:'https://github.com/Girlsbandcry-lab/Living-Japan',currentCommitHash:'c9c3256034e08ef58fdc581d804446e92b3e395f',remoteCommitHash:fixture.program?'ddddddd':null}});
      }
      if(k==='/api/extensions/update'){
        counts.updates++; fixture.program=false;
        return route.fulfill({json:{isUpToDate:false,shortCommitHash:'ddddddd'}});
      }
      if(u.hostname==='raw.githubusercontent.com' && k.endsWith('/catalog.json')){
        counts.catalog++;
        const packages = catalog.packages.map(entry=>{
          const item={...entry};
          if(item.id==='metro' && fixture.packs){item.contentSha256='a'.repeat(64);item.version='SDQ20261205.9';item.chunks=[...entry.chunks,{id:'new-index',sha256:'b'.repeat(64),bytes:1470000}];}
          return item;
        });
        return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{schemaVersion:1,packages,changelog:[{summary:'首都圈地点索引修订'}]}});
      }
      if(u.origin!==base) return route.abort();
      if(k==='/api/files/upload') {const d=req.postDataJSON();writes.set('/user/files/'+d.name,Buffer.from(d.data,'base64'));return route.fulfill({json:{path:'/user/files/'+d.name}});}
      if(writes.has(k))return route.fulfill({body:writes.get(k)});
      if(k==='/api/settings/save')return route.fulfill({json:{ok:true}});
      return route.continue();
    });
    const page=await context.newPage(), bird=page.locator('#living-japan-open'), control=page.locator('#living-japan-floating-control'), speech=page.locator('.lj-shima-speech-bubble');
    page.setDefaultTimeout(8000);
    const note=(name,extra={})=>results.push({name,...extra});
    const summary=()=>page.evaluate(async()=>LivingJapanBridge.updateNotices.getState().kind);
    async function state(kind){
      fixture.program=kind==='program'||kind==='both';fixture.packs=kind==='packs'||kind==='both';
      await page.evaluate(async()=>{const app=await LivingJapanReady;await Promise.all([LivingJapanBridge.updates.check(),app.packManager.refreshCatalog()]);});
      assert.equal(await summary(),kind);
    }
    async function drag(x,y){
      await bird.hover();
      const r=await bird.boundingBox();await page.mouse.move(r.x+r.width/2,r.y+r.height/2);await page.mouse.down();await page.mouse.move(x,y,{steps:9});await page.mouse.up();
      await page.mouse.move(width/2,height/2);
      await page.locator('#send_textarea').focus();
      await page.waitForFunction(()=>document.querySelector('#living-japan-floating-control').hasAttribute('data-edge-hidden'),null,{timeout:6000});
    }
    async function checkSpeech(side,text){
      await speech.waitFor({state:'visible'});
      assert.equal(await page.locator('.lj-shima-speech-action').innerText(),text);
      const view=await page.evaluate(()=>{
        const $=s=>document.querySelector(s),bubble=$('.lj-shima-speech-bubble'),dot=$('.lj-shima-update-dot'),bird=$('#living-japan-open'),rect=bubble.getBoundingClientRect(),point=$('.lj-shima-speech-action').getBoundingClientRect(),style=getComputedStyle(dot);
        const hit=document.elementFromPoint(point.x+point.width/2,point.y+point.height/2);
        return {side:bird.parentElement.dataset.bubbleSide,rect:[rect.left,rect.top,rect.right,rect.bottom].map(Math.round),color:style.backgroundColor,dotWidth:dot.offsetWidth,hop:getComputedStyle($('.lj-shima-svg')).animationName,buttonReachable:bubble.contains(hit),theme:bird.parentElement.dataset.theme,viewport:[innerWidth,innerHeight]};
      });
      assert.equal(view.side,side);assert.equal(view.theme,theme);assert.equal(view.dotWidth,11);assert.match(view.hop,/chirp-hop/);assert(view.buttonReachable);
      assert(view.rect[0]>=0 && view.rect[1]>=0 && view.rect[2]<=width+1 && view.rect[3]<=height+1,JSON.stringify(view));
      return view;
    }
    try {
      await page.goto(base,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.LivingJapanBridge?.session?.runtime?.isBooted(),null,{timeout:120000});
      await page.evaluate(async t=>{await (await LivingJapanReady).store.update(s=>{(s.extensionUi||={}).theme=t;return s;});},theme);
      await page.waitForFunction(()=>LivingJapanBridge.updateNotices.getState().packs.checkedAt,null,{timeout:24000});assert.equal(await summary(),'none');
      await drag(width-17,height*.52);await state('program');
      const right=await checkSpeech('left',programName);assert.equal(right.color,theme==='day'?'rgb(27, 92, 158)':'rgb(126, 194, 250)');
      note('右边半藏后自动唤醒，气泡朝左',right);
      const autoStart=Date.now();await speech.waitFor({state:'hidden',timeout:9500});const duration=Date.now()-autoStart;
      assert(duration>6600 && duration<9500);note('自动收起，圆点保留',{observedMs:duration});
      await bird.hover();await checkSpeech('left',programName);await page.locator('.lj-shima-speech-dismiss').click();await bird.hover();assert(!await speech.isVisible());note('关闭后同版悬停不再弹');
      await state('none');await drag(19,22);await state('packs');
      const left=await checkSpeech('right','啾！'+(pack.name||'metro')+'资料有更新 ✦');assert.equal(left.color,theme==='day'?'rgb(196, 75, 18)':'rgb(239, 163, 92)');
      note('左上角半藏后自动唤醒，气泡朝右',left);
      await page.locator('.lj-shima-speech-action').click();
      const banner=page.locator('.lj-pack-update-banner');await banner.waitFor();await banner.scrollIntoViewIfNeeded();const bannerBox=await banner.boundingBox();
      assert((await banner.innerText()).includes(pack.name));
      const all=page.getByRole('button',{name:/一键更新全部/});assert(await all.isVisible());assert(bannerBox.x>=0 && bannerBox.x+bannerBox.width<=width+1);
      if((layout==='portrait'&&theme==='night')||(layout==='mobile'&&theme==='day'))await page.screenshot({path:path.join(out,layout+'-'+theme+'-地区提醒.png')});
      note('单包气泡直达对应的待更卡片',{banner:await banner.innerText(),cards:await page.locator('[data-has-update="true"]').count()});
      await page.getByRole('button',{name:'关闭地区资料包页面'}).click();
      await state('both');await bird.hover();const both=await checkSpeech('right',bothName);assert.equal(both.color,left.color);
      if(layout==='desktop'&&theme==='day') await page.screenshot({path:path.join(out,'desktop-day-双更气泡.png')});
      const confirm=page.locator('.lj-program-update-dialog');
      await page.locator('.lj-shima-speech-action').click();await confirm.waitFor();
      assert.equal(await confirm.getAttribute('data-theme'),theme);
      await confirm.getByRole('button',{name:'取消'}).click();
      await bird.click({button:'right'});const menu=page.locator('#living-japan-floating-menu');await menu.waitFor();assert(!await speech.isVisible());
      await menu.getByText('立即更新刷新',{exact:true}).click();
      await confirm.waitFor();await confirm.getByRole('button',{name:'取消'}).click();assert.equal(counts.updates,0);
      note('双更只显示一个气泡，快捷行优先程序，取消无写入');
      const setting=page.locator('#extensions-settings-button > .drawer-toggle');await setting.click();const panel=page.locator('#living-japan-settings-entry');
      await panel.locator('.inline-drawer-toggle').click();const action=panel.getByRole('button',{name:'更新并刷新页面'});
      await action.click();const startUpdates=counts.updates;await confirm.getByRole('button',{name:'更新并刷新',exact:true}).click();
      const success=page.locator('dialog[data-phase="reloading"]');await success.waitFor();assert.equal(await success.getAttribute('data-theme'),theme);
      if(layout==='mobile'&&theme==='night') await page.screenshot({path:path.join(out,'mobile-night-更新完成.png')});
      let navigation=0;page.on('framenavigated',f=>{if(f===page.mainFrame())navigation++;});
      await page.waitForFunction(()=>performance.getEntriesByType('navigation')[0]?.type==='reload',null,{timeout:35000});
      assert.equal(counts.updates,startUpdates+1);assert.equal(navigation,1);
      note('抽屉按钮确认后一次更新、一次酒馆整页重载',{topNavigations:navigation});
      const report={layout,theme,width,height,origin:base,server:'真实 SillyTavern，更新返回值与远端目录为隔离样本，宿主文件写入限于浏览器内存',counts,results};
      fs.writeFileSync(path.join(out,layout+'-'+theme+'.json'),JSON.stringify(report,null,2)+'\n');
      console.log(layout,theme,results.length,'PASS');
    } finally {await context.close();}
  }}finally{await browser.close();await gate.close();}
}
main().catch(err=>{console.error(err);process.exitCode=1;});