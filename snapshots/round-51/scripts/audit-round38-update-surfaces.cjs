// Runs the shipped extension in a fresh Chromium profile against the 8964 SillyTavern.
// Two installed optional packs, their common dependency, all downloads and writes stay in this browser's transport.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
const { gzipSync } = require('node:zlib');
const { createHash } = require('node:crypto');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));

const origin='http://127.0.0.1:8964';
const registryPath='/user/files/living-japan-region-packs.json';
const out=process.env.LJ_EVIDENCE_DIR || path.join(os.tmpdir(),'living-japan-r38-visible-updates');
const layouts={desktop:[1360,850],portrait:[760,1000],mobile:[390,844]};
const wait = (page,fn,arg) => page.waitForFunction(fn,arg,{timeout:60000});
function prepare(base) {
  const registry=structuredClone(base), chunks=new Map(), manifests=new Map();
  const examples=new Map([['r38-shared','共用底图'],['hokkaido','北海道'],['kinki','近畿'],['shikoku','四国']]);
  const packages=Object.entries(base.packages).filter(([id,p])=>p.installed&&!examples.has(id)).map(([,p])=>({...p.installed.manifest,manifestUrl:p.installed.manifestUrl}));
  for(const [id,name] of examples) {
    const old={id,name,version:'v1',schemaVersion:2,dependencies:id==='r38-shared'?[]:['r38-shared'],files:{},chunks:[]};
    delete registry.packages[id];
    if (id!=='shikoku') registry.packages[id]={enabled:false,installed:{manifest:old,version:old.version}};
    const gz=gzipSync(JSON.stringify({id}));
    const sha256=createHash('sha256').update(gz).digest('hex');
    const chunk={id,bytes:gz.length,sha256,url:id+'.gz'};
    const row={...old,version:'v2',internal:id==='r38-shared',chunks:[chunk],contentSha256:sha256,manifestUrl:id+'.json'};
    packages.push(row);manifests.set(row.manifestUrl,row);chunks.set(chunk.url,gz);
  }
  return {registry,chunks,manifests,catalog:{schemaVersion:2,packages,changelog:[{summary:'补全地区车站入口。'}]}};
}
async function check(browser,base,layout,theme,writeScreenshot) {
  const [width,height]=layouts[layout];
  const c=await browser.newContext({viewport:{width,height},colorScheme:theme==='night'?'dark':'light',isMobile:layout==='mobile',hasTouch:layout==='mobile',serviceWorkers:'block'});
  const page=await c.newPage(), {registry,chunks,manifests,catalog}=prepare(base);
  const files=new Map([[registryPath,Buffer.from(JSON.stringify(registry))]]);
  const downloads=[],steps=[];
  try {
    await c.route('**/*',async route=>{
      const req=route.request(), u=new URL(req.url()), p=decodeURIComponent(u.pathname);
      if(u.origin!==origin) return route.abort();
      if(p.endsWith('/data/region-pack-source.json')) return route.fulfill({json:{schemaVersion:1,catalogUrl:origin+'/__lj38__/catalog.json'}});
      if(p.startsWith('/__lj38__/')) {
        const key=p.split('/').pop();
        if(key==='catalog.json')return route.fulfill({json:catalog});
        if(manifests.has(key))return route.fulfill({json:manifests.get(key)});
        if(chunks.has(key)){downloads.push(key);return route.fulfill({body:chunks.get(key)});}
        return route.abort();
      }
      if(p==='/api/extensions/version')return route.fulfill({json:{currentCommitHash:'fixture-local',remoteCommitHash:'fixture-remote',remoteUrl:'fixture',isUpToDate:false}});
      if(p==='/api/files/upload') {const {name,data}=req.postDataJSON(), local='/user/files/'+name;files.set(local,Buffer.from(data,'base64'));return route.fulfill({json:{path:local}});}
      if(p==='/api/files/delete'){files.delete('/'+req.postDataJSON().path.replace(/^\//,''));return route.fulfill({json:{}});}
      if(files.has(p)) return route.fulfill({body:files.get(p)});
      if(p==='/user/files/living-japan-user-data.json') {
        const response=await route.fetch();
        const data=response.ok()?await response.json():{};
        data.extensionUi={...data.extensionUi,theme};
        return route.fulfill({json:data});
      }
      if(req.method()==='POST' && /\/(?:save|update|upload|delete|generate|import|create)(?:\/|$)/.test(p))return route.fulfill({json:{}});
      return route.continue();
    });
    await page.goto(origin,{waitUntil:'domcontentloaded'});
    await wait(page,()=>document.querySelector('.lj-host-badge')?.textContent==='2 项可更新');
    steps.push('程序和资料均有更新');
    await page.locator('#extensions-settings-button .drawer-toggle').first().click();
    const drawer=page.locator('#living-japan-settings-entry');
    await drawer.locator('.inline-drawer-header').click();
    await drawer.locator('[data-lj-host-action="packages"]').click();
    const dialog=page.locator('#living-japan-region-pack-panel'), banner=dialog.locator('.lj-pack-update-banner'), all=banner.locator('button');
    await banner.waitFor();
    assert.equal(await dialog.getAttribute('data-theme'),theme);
    assert.equal(await all.innerText(),'一键更新全部（2）');
    const bannerText=await banner.innerText(),bytes=['r38-shared.gz','hokkaido.gz','kinki.gz'].reduce((sum,k)=>sum+chunks.get(k).length,0);
    assert(bannerText.includes('北海道、近畿')&&bannerText.includes(bytes+' B')&&bannerText.includes('补全地区车站入口'));
    assert.equal(await dialog.locator('[data-has-update="true"]').count(),2);
    assert(await all.evaluate(el=>{const r=el.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===el;}));
    steps.push('从宿主抽屉直达一键更新');
    if(writeScreenshot)await page.screenshot({path:path.join(out,layout+'-'+theme+'-地区更新.png')});
    await dialog.locator('[data-pack-action="close"]').click();
    await page.locator('#living-japan-open').click();
    await wait(page,()=>document.querySelector('[data-workflow-role-exit]')?.offsetWidth || document.querySelector('#living-japan-viewport iframe')?.offsetWidth);
    const invitation=page.locator('[data-workflow-role-exit]:visible');
    if(await invitation.count())await invitation.click();
    await wait(page,()=>[...document.querySelectorAll('#living-japan-viewport iframe')].some(f=>f.offsetWidth&&f.contentWindow?.LivingJapanView));
    if(await page.locator('#living-japan-viewport').getAttribute('data-layout')!==layout) await page.evaluate(async l=>(await LivingJapanReady).setLayout(l),layout);
    await wait(page,l=>document.querySelector('#living-japan-viewport')?.dataset.layout===l && [...document.querySelectorAll('#living-japan-viewport iframe')].some(f=>f.offsetWidth && f.contentWindow?.LivingJapanView),layout);
    const frame=await (await page.locator('#living-japan-viewport iframe:visible').first().elementHandle()).contentFrame();
    const settings=frame.locator('#settingsButton:visible,.tools7 button[title="设置"]:visible').first();
    await settings.locator('.lj-update-indicator').waitFor();
    await settings.click();
    const pill=frame.locator('.lj-update-pill:visible');
    const pillStyle=await pill.evaluate(el=>{const s=getComputedStyle(el);return {background:s.backgroundColor,border:s.borderStyle,radius:s.borderRadius};});
    assert.equal(pillStyle.border,'solid');assert.notEqual(pillStyle.background,'rgba(0, 0, 0, 0)');
    await pill.click();
    const installButton=frame.locator('[data-settings-action="update"]:visible');
    assert.equal(await installButton.innerText(),'更新并刷新');
    assert.equal(await installButton.evaluate(el=>el.closest('.lj-backup-row').dataset.updateTrack),'program');
    if(writeScreenshot)await page.screenshot({path:path.join(out,layout+'-'+theme+'-设置更新.png')});
    const showPacks=frame.locator('[data-settings-action="region-packs"]:visible');
    assert.equal(await showPacks.evaluate(el=>el.closest('.lj-backup-row').dataset.updateTrack),'packs');
    await showPacks.click();await banner.waitFor();
    steps.push('顶栏设置圆点、设置胶囊、双轨高亮、资料弹窗可点击');
    await all.click();
    await wait(page,()=>document.querySelector('.lj-host-badge')?.textContent==='程序可更新' && document.querySelector('.lj-pack-update-banner')?.hidden);
    assert.deepEqual(downloads,['r38-shared.gz','hokkaido.gz','kinki.gz']);
    const after=JSON.parse(files.get(registryPath));
    assert.equal(after.packages.hokkaido.enabled,false);assert.equal(after.packages.kinki.installed.version,'v2');assert(!after.packages.shikoku);
    await dialog.locator('[data-pack-action="close"]').click();
    assert(await page.locator('#living-japan-viewport').isVisible(),'从设置打开资料窗口，关闭后应回到同一工作区');
    steps.push('两个停用地区保留停用、共用块只下载一次、关闭后回到工作区');
    return {layout,theme,width,height,bytes,downloads,pillStyle,steps};
  } catch(error) {
    await page.screenshot({path:path.join(out,layout+'-'+theme+'-failed.png')}).catch(()=>{});
    console.error(layout,theme,steps);throw error;
  } finally {await c.close();}
}
(async()=>{
  await fs.mkdir(out,{recursive:true});
  const r=await fetch(origin+registryPath);assert(r.ok);const base=await r.json();
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||path.join(process.env.ProgramFiles,'Google/Chrome/Application/chrome.exe')});
  try{
    const results=[];
    for(const layout of (process.env.LJ_LAYOUTS||'desktop,portrait,mobile').split(','))for(const theme of (process.env.LJ_THEMES||'day,night').split(',')){
      const row=await check(browser,base,layout,theme,true);results.push(row);console.log(JSON.stringify(row));
      await fs.writeFile(path.join(out,'实机结果.json'),JSON.stringify(results,null,2));
    }
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
