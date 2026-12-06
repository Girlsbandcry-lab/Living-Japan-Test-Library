'use strict';

const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { startHostGate } = require('./host-readonly-gate.cjs');

const origin = 'http://127.0.0.1:8964';
const extension = '/scripts/extensions/third-party/Living-Japan/';
const viewports = {desktop:{width:1360,height:850},portrait:{width:760,height:1000},mobile:{width:360,height:844}};
const mime = {'.js':'text/javascript; charset=utf-8','.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8',
  '.json':'application/json','.gz':'application/gzip','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const publicFiles = new Set(['README.md','assets','data','index.js','manifest.json','src','style.css','ui']);
const regionFile = name => name === 'living-japan-region-packs.json' || /^living-japan-pack-[0-9a-f]+\.json\.gz$/.test(name);

function authHeaders(requestHeaders) {
  const keys=['cookie','x-csrf-token','origin','referer'];
  return { 'content-type':'application/json', ...Object.fromEntries(keys.filter(key => requestHeaders[key]).map(key => [key,requestHeaders[key]])) };
}

function officialPackFixture(root) {
  if (!root) return null;
  const entries = new Map();
  const registry = {schemaVersion:1,setupComplete:true,packages:{},chunks:{}};
  for (const id of ['common','metro']) {
    const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifests',id+'.json'),'utf8'));
    assert.equal(manifest.id,id);
    if (id==='metro') assert.equal(manifest.version,'SDQ20261206.1');
    registry.packages[id]={enabled:true,installed:{version:manifest.version,manifestUrl:manifestPath(id),manifest}};
    for (const chunk of manifest.chunks) {
      assert.match(chunk.sha256,/^[a-f0-9]{64}$/);
      const name='living-japan-pack-'+chunk.sha256+'.json.gz';
      const file=path.join(root,'chunks',chunk.sha256+'.json.gz');
      assert.equal(fs.statSync(file).size,chunk.bytes);
      registry.chunks[chunk.sha256]={url:'/user/files/'+name,bytes:chunk.bytes,sha256:chunk.sha256,verified:true};
      entries.set(name,file);
    }
  }
  return {registry:JSON.stringify(registry),entries};
}

function candidatePackFixture(root, ids, catalogFile = 'catalog.json') {
  if (!root) return null;
  const catalog = JSON.parse(fs.readFileSync(path.join(root, catalogFile), 'utf8'));
  assert.equal(catalog.schemaVersion, 2);
  const registry = { schemaVersion: 2, setupComplete: true, packages: {}, chunks: {} };
  const entries = new Map();
  for (const id of ids) {
    const entry = catalog.packages.find(pack => pack.id === id);
    assert(entry, '候选目录缺少 ' + id);
    const raw = fs.readFileSync(path.join(root, entry.manifestUrl));
    assert.equal(sha(raw), entry.manifestSha256);
    const manifest = JSON.parse(raw);
    assert.equal(manifest.id, id);
    assert.equal(manifest.version, entry.version);
    assert.equal(manifest.schemaVersion, 2);
    assert(manifest.dependencies.every(dependency => ids.includes(dependency)));
    registry.packages[id] = { enabled: true, installed: {
      version: manifest.version, manifestUrl: new URL(entry.manifestUrl, 'https://example.invalid/region-packs-v2/').href,
      manifestSha256: entry.manifestSha256, manifest,
    } };
    for (const chunk of manifest.chunks) {
      assert.match(chunk.sha256, /^[a-f0-9]{64}$/);
      const name = 'living-japan-pack-' + chunk.sha256 + '.json.gz';
      const file = path.resolve(root, path.dirname(entry.manifestUrl), chunk.url);
      assert.equal(fs.statSync(file).size, chunk.bytes);
      registry.chunks[chunk.sha256] = { url: '/user/files/' + name, bytes: chunk.bytes, sha256: chunk.sha256, verified: true };
      entries.set(name, file);
    }
  }
  return { registry: JSON.stringify(registry), entries, expected: ids.map(id => ({id,version:registry.packages[id].installed.version})) };
}

function manifestPath(id) {
  return 'https://raw.githubusercontent.com/Girlsbandcry-lab/Living-Japan/region-data/region-packs/manifests/'+id+'.json';
}

async function isolateContext(context, root, report, fixture, packIO) {
  const scope = 'test-' + (packIO ? 'r51-packs-' : fixture?.expected ? 'r49-' : 'r48-') + randomUUID() + '-';
  const files = new Map();
  const writes = report.nativeWrites = [], reads = report.nativeReads = [];
  let headers;
  if (packIO) report.packDownloads = [];
  await context.route('**/*', async route => {
    const request=route.request(), url=new URL(request.url());
    if (!['http:','https:'].includes(url.protocol)) return route.continue();
    if (url.origin !== origin) {
      const resource = request.method() === 'GET' && packIO?.remote.get(url.href);
      if (!resource) return route.abort();
      if (resource.chunk) report.packDownloads.push({pack:resource.pack,status:resource.status || 200,bytes:resource.bytes});
      return route.fulfill(resource.status ? {status:resource.status,body:''} : {
        path:resource.path, contentType:resource.chunk ? 'application/gzip' : 'application/json'
      });
    }
    const pathname=decodeURIComponent(url.pathname);
    if (pathname.startsWith(extension)) {
      const relative=pathname.slice(extension.length);
      if (!publicFiles.has(relative.split('/')[0]) || relative.split('/').some(part=>!part || part==='.' || part==='..' || part.includes('\\'))) return route.abort();
      const local=path.join(root,...relative.split('/'));
      if (!fs.existsSync(local) || !fs.statSync(local).isFile()) return route.fulfill({status:404,body:''});
      return route.fulfill({path:local,contentType:mime[path.extname(local)] || 'application/octet-stream'});
    }
    if (pathname === '/api/files/upload') {
      const {name,data}=request.postDataJSON();
      const isPackFile = regionFile(name);
      if (isPackFile) {
        assert(packIO,'地区资料文件禁止进入真实测试写入');
        if (name === 'living-japan-region-packs.json') {
          assert.equal(JSON.parse(Buffer.from(data,'base64')).schemaVersion,2);
        } else {
          const chunkHash = /^living-japan-pack-([a-f0-9]{64})\.json\.gz$/.exec(name)?.[1];
          assert(packIO.writeChunks.has(chunkHash),'仅允许写入本轮认证的地区块');
          assert.equal(sha(Buffer.from(data,'base64')),chunkHash);
        }
      } else assert.match(name,/^living-japan-[A-Za-z0-9_.-]+\.json$/);
      headers=authHeaders(await request.allHeaders());
      const isolated=scope+name;
      const response=await fetch(origin+pathname,{method:'POST',headers,body:JSON.stringify({name:isolated,data}),signal:AbortSignal.timeout(15000)});
      if (!response.ok) return route.fulfill({status:response.status,json:{error:'8964 未确认隔离测试写入'}});
      const saved=await response.json();
      assert(saved.path.endsWith('/'+isolated));
      files.set(name,{nativePath:saved.path,isolated});
      const confirmation=await fetch(origin+'/user/files/'+isolated,{headers,cache:'no-store',signal:AbortSignal.timeout(15000)});
      assert.equal(confirmation.status,200,'8964 测试文件真实落盘回读');
      const bytes=Buffer.from(await confirmation.arrayBuffer());
      assert.deepEqual(bytes,Buffer.from(data,'base64'));
      writes.push({name,bytes:bytes.length,sha256:sha(bytes)});
      return route.fulfill({json:{path:'/user/files/'+name}});
    }
    if (packIO && pathname === '/api/files/delete' && request.method() === 'POST') {
      const name = request.postDataJSON()?.path?.split('/')?.at(-1);
      const saved = files.get(name);
      if (!saved || !regionFile(name)) return route.fulfill({status:404,body:''});
      assert(saved.isolated.startsWith(scope) && saved.nativePath.endsWith('/'+saved.isolated));
      const response=await fetch(origin+pathname,{method:'POST',headers,body:JSON.stringify({path:saved.nativePath}),signal:AbortSignal.timeout(15000)});
      return route.fulfill({status:response.status,body:''});
    }
    if (pathname.startsWith('/user/files/')) {
      const name=pathname.slice('/user/files/'.length);
      if (files.has(name)) {
        const saved=files.get(name);
        const response=await fetch(origin+'/user/files/'+saved.isolated,{headers,cache:'no-store',signal:AbortSignal.timeout(15000)});
        if (!response.ok) return route.fulfill({status:response.status,body:''});
        const bytes=Buffer.from(await response.arrayBuffer());
        reads.push({name,bytes:bytes.length});
        return route.fulfill({body:bytes,contentType:name.endsWith('.gz') ? 'application/gzip' : 'application/json'});
      }
      if (fixture && name==='living-japan-region-packs.json') return route.fulfill({body:fixture.registry,contentType:'application/json'});
      if (fixture && regionFile(name)) {
        const file=fixture.entries.get(name);
        return file ? route.fulfill({path:file,contentType:'application/gzip'}) : route.fulfill({status:404,body:''});
      }
      if (name.startsWith('living-japan-') && !regionFile(name)) return route.fulfill({status:404,body:''});
    }
    if (request.method()==='POST' && /\/api\/(settings\/save|chats\/(save|new|delete)|stats\/update)$/.test(pathname)) return route.fulfill({json:{ok:true}});
    return route.continue();
  });
  return async () => {
    const cleaned=report.cleanedFiles=[];
    for (const [name,{nativePath,isolated}] of files) {
      assert(isolated.startsWith(scope) && nativePath.endsWith('/'+isolated));
      const response=await fetch(origin+'/api/files/delete',{method:'POST',headers,body:JSON.stringify({path:nativePath}),signal:AbortSignal.timeout(15000)});
      cleaned.push({name,status:response.status});
    }
    assert(cleaned.every(item=>[200,404].includes(item.status)),'本轮隔离测试文件清理失败');
  };
}

async function workFrame(page, layout) {
  await page.waitForFunction(name => {
    const viewport = document.getElementById('living-japan-viewport');
    return viewport?.dataset.layout === name && Array.from(viewport.querySelectorAll('iframe')).some(frame=>frame.offsetWidth && frame.contentWindow?.LivingJapanView?.ui);
  },layout,{timeout:60000});
  const frame=await (await page.locator('#living-japan-viewport iframe:visible').first().elementHandle()).contentFrame();
  await frame.locator('#ljLoading:visible').waitFor({state:'hidden',timeout:60000});
  return frame;
}

async function openCandidate(page, layout) {
  await page.goto(origin,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.LivingJapanReady,null,{timeout:60000});
  await page.evaluate(async name=>{
    const bridge=await LivingJapanReady;
    await bridge.store.update(s=>{s.extensionUi||={};return s;});
    await bridge.open({offerTour:false});
    await bridge.setLayout(name);
  },layout);
  const invitation=page.locator('#living-japan-workflow-tour[open] [data-workflow-role-exit]');
  if (await invitation.isVisible()) await invitation.click();
  return workFrame(page,layout);
}

async function run({layout,theme,kind,runCases,expectedVersion='20261206.3',expectedMetroVersion='SDQ20261206.3',candidateCatalog='catalog.json',packIds=['common','metro'],preparePackIO}) {
  assert(viewports[layout]);
  assert(['day','night'].includes(theme));
  const regionV2=process.env.LJ_R49_REGION_PACKS;
  const round=regionV2 ? 'round49' : 'round48';
  const root=path.resolve(process.env.LJ_R49_CANDIDATE || process.env.LJ_R48_CANDIDATE || path.join(__dirname,'..'));
  const out=path.resolve(process.env.LJ_R49_OUTPUT || process.env.LJ_R48_OUTPUT || path.join(root,'docs/轮次交接/assets',round));
  fs.mkdirSync(out,{recursive:true});
  const file=path.join(out,`${layout}-${theme}-${kind}.json`);
  const report={host:origin,extension:'候选原始文件在隔离浏览器加载',layout,theme,kind,viewport:viewports[layout],
    touchSimulated:layout==='mobile',scenes:[],pageErrors:[]};
  const gate=await startHostGate();
  let browser, context, cleanup;
  const registryOnDisk = async () => {
    const response = await fetch(origin+'/user/files/living-japan-region-packs.json',{cache:'no-store'});
    return [response.status,sha(Buffer.from(await response.arrayBuffer()))];
  };
  const registryBefore = preparePackIO && await registryOnDisk();
  const diskBefore=sha(await (await fetch(origin+'/user/files/living-japan-user-data.json',{cache:'no-store'})).arrayBuffer().then(Buffer.from));
  try {
    const {chromium}=require(process.env.PLAYWRIGHT_MODULE || path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
    browser=await chromium.launch({args:gate.chromeArgs,executablePath:path.join(process.env.ProgramFiles,'Google/Chrome/Application/chrome.exe'),headless:true});
    context=await browser.newContext({viewport:viewports[layout],hasTouch:layout==='mobile',isMobile:layout==='mobile',serviceWorkers:'block',acceptDownloads:true});
    const fixture=regionV2 ? candidatePackFixture(regionV2,packIds,candidateCatalog) : officialPackFixture(process.env.LJ_R48_REGION_PACKS);
    const packIO = preparePackIO && await preparePackIO(fixture, regionV2);
    cleanup=await isolateContext(context,root,report,fixture,packIO);
    const page=await context.newPage();
    const failedRequests=[];
    context.on('requestfailed',request=>{
      if (failedRequests.length >= 40 || request.failure()?.errorText === 'net::ERR_ABORTED') return;
      const url=new URL(request.url());
      failedRequests.push({path:url.pathname,error:request.failure()?.errorText});
    });
    report.failedRequests=failedRequests;
    page.setDefaultTimeout(14000);
    page.on('pageerror',error=>report.pageErrors.push(String(error.message)));
    const frame=await openCandidate(page,layout);
    const manifest=await page.evaluate(async url=>(await fetch(url)).json(),extension+'manifest.json');
    assert.equal(manifest.version,expectedVersion);
    report.version=manifest.version;
    report.regionPacks=await frame.evaluate(()=>{
      const snapshot=LivingJapanView.ui.bridge.packages?.manager?.getRuntimeSnapshot();
      return (snapshot?.manifests || []).map(({id,version})=>({id,version}));
    });
    if (fixture?.expected) {
      assert.deepEqual(report.regionPacks.toSorted((a,b)=>a.id.localeCompare(b.id)),fixture.expected.toSorted((a,b)=>a.id.localeCompare(b.id)));
      if (packIds.includes('metro')) assert.equal(report.regionPacks.find(pack=>pack.id==='metro').version,expectedMetroVersion,'须使用匹配版本的首都圈提交');
    } else {
      assert.equal(report.regionPacks.find(pack=>pack.id==='metro')?.version,'SDQ20261206.1','须使用施工单的正式地区包');
    }
    const themeButton=frame.locator('#themeButton:visible,button[title^="切换明暗"]:visible').first();
    if (await frame.locator('body').getAttribute('data-theme')!==theme) {
      await (layout==='mobile' ? themeButton.tap() : themeButton.click());
      await frame.waitForFunction(name=>document.body.dataset.theme===name,theme);
    }
    assert.equal(await page.evaluate(()=>navigator.maxTouchPoints>0),layout==='mobile');
    assert.deepEqual(page.viewportSize(),viewports[layout]);
    report.frame=await frame.evaluate(()=>[innerWidth,innerHeight,document.body.dataset.layout]);
    const click=async locator=>layout==='mobile'?locator.tap():locator.click();
    const scene=async (name,action)=>{
      const started=performance.now();
      try {
        const result=await action();
        report.scenes.push({name,ok:true,milliseconds:Math.round(performance.now()-started),result});
        console.log('PASS',layout,theme,name);
        return result;
      } catch (error) {
        report.scenes.push({name,ok:false,error:error.message});
        throw error;
      }
    };
    await runCases({page,frame,context,click,scene,out,report,layout,theme});
    assert.deepEqual(report.pageErrors,[]);
  } catch (error) {
    report.error=error.stack || String(error);
    throw error;
  } finally {
    await context?.close();
    let cleanupError;
    try { await cleanup?.(); } catch (error) { cleanupError=error; report.cleanupError=error.message; }
    await browser?.close();
    await gate.close();
    const diskAfter=sha(await (await fetch(origin+'/user/files/living-japan-user-data.json',{cache:'no-store'})).arrayBuffer().then(Buffer.from));
    report.originalProfileUnchanged=diskBefore===diskAfter;
    if (preparePackIO) report.originalPackRegistryUnchanged = JSON.stringify(registryBefore) === JSON.stringify(await registryOnDisk());
    fs.writeFileSync(file,JSON.stringify(report,null,2)+'\n');
    assert(report.originalProfileUnchanged,'原 8964 个人文件发生了变化');
    if (preparePackIO) assert(report.originalPackRegistryUnchanged,'原 8964 地区安装登记发生了变化');
    if (cleanupError) throw cleanupError;
  }
}

module.exports={run,workFrame,candidatePackFixture};
