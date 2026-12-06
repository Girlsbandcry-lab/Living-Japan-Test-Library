'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const h = require('./full-flow-map-check.cjs');

// Order is a closed trip. Each stop is appended, then used once at either end of a departure.
const stops = [
  ['0F081','东京·港区','独立街店'], ['04CL6','东京·中央区','有稿母楼'],
  ['04CK4','东京·中央区','小生活带'], ['0481J','东京·中央区','大生活带'], ['0EHVW','东京·中央区','与上层生活带同名的街坊'],
  ['06HNE','东京·江东区','综合体'], ['06HNI','东京·江东区','综合体内的母楼'],
  ['06HNJ','东京·江东区','两层母楼内的书店'], ['07TL8','东京·涩谷区','百货内的专门店'],
  ['03MD4','千叶·袖浦市','郊外景区'], ['03MD5','千叶·袖浦市','景区内的面包店'],
  ['02Y5Y','千叶·成田市','寺院'], ['02Y66','千叶·成田市','表面名自带寺院名称的总门'], ['00XXL','埼玉·饭能市','主题公园'],
  ['00XXM','埼玉·饭能市','园内小店'], ['0F0DL','埼玉·饭能市','独立街店'],
  ['0CEY1','神奈川·横滨市','小生活带'], ['0DUAX','神奈川·小田原市','商业母楼'],
  ['0DUB0','神奈川·小田原市','综合体嵌套子店'],
  ['02XG0','千叶·成田市','机场、航站楼、卫星楼与楼层内餐馆'],
  ['03XAM','东京·千代田区','塔楼、商场与美食区内的拉面店'],
  ['03JLX','千叶·浦安市','海洋乐园深层游乐设施'],
];
const dir = path.resolve('docs/轮次交接/assets/round30');
const only = process.env.LJ_ACTION_SAMPLE;
const output = only ? path.join(require('node:os').tmpdir(), 'lj30-sample.json') : path.join(dir,'多地区追加与出发.json');
const date = '2021年11月20日 下午5点 大雪';
const result = {host:'8964',date,places:[],routes:[],failures:[]};
const prompts = new Map();
const hash = text => createHash('sha256').update(text).digest('hex');
const cmd = id => '[data-lj-map="' + id + '"]';
function save() { fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(output, JSON.stringify(result,null,2)+'\n'); }
async function snapshot(id) {
  return h.page.evaluate(async id=>{
    const {catalog} = await window.LivingJapanReady;
    const row = await catalog.resolve(id);
    if (!row?.name) throw Error('正式目录缺少 '+id);
    const ancestors = [], seen = new Set([id]);
    let current = row;
    while(current) {
      const edges = (current.related||[]).filter(e=>e.kind==='within');
      const edge = edges.find(e=>e.membershipKind==='facility_member') || edges[0];
      if (!edge || seen.has(edge.id)) break;
      current = await catalog.resolve(edge.id);
      if (!current?.name) break;
      seen.add(current.id); ancestors.unshift({id:current.id,name:current.name});
      if (current.kind==='life_area') break;
    }
    const admin = [];
    for(const ref of row.adminPath||[]) {const item = await catalog.resolve(ref.id||ref); if(item?.name) admin.push(item.name);}
    return {id,name:row.name,kind:row.kind,admin,ancestors,children:Math.max(row.childCount||0,new Set((row.related||[]).filter(e=>e.kind==='contains').map(e=>e.id)).size)};
  },id);
}
async function rowFor(stop) {
  const query = h.f.locator('[data-map-query]:visible').first();
  await query.fill(stop.name);
  const row = h.f.locator('[data-map-search-row="'+stop.id+'"]:visible').first();
  await row.waitFor({timeout:35000});
  return row;
}
async function preview(stop, action) {
  const started=Date.now();
  const response = await h.page.evaluate(async()=>{
    const bridge=await window.LivingJapanReady;
    const r=await bridge.session.preview();
    if(!r) throw Error('草稿诊断被另一次刷新中断');
    return {prompt:r.prompt,packageIds:r.packageIds,direct:r.diagnostics.placeMatch?.directPlaceIds||[],
      previewInput:r.diagnostics.previewInput,
    };
  });
  const text=response.prompt, digest=hash(text);
  const summary={direct:response.direct,packageIds:response.packageIds,promptHash:digest,characters:text.length,
    layerNames:text.split('\n').filter(x=>x.startsWith('## ')),elapsedMs:Date.now()-started};
  if (!response.direct.includes(stop.id) || response.previewInput!=='draft' || !text.includes('<background_element>'))
    result.failures.push({action,id:stop.id,direct:response.direct,source:response.previewInput,chars:text.length});
  if(!prompts.has(digest)) prompts.set(digest,text);
  return summary;
}
async function clickAndRead(node) {
  const composer = h.page.locator('#send_textarea');
  await composer.fill(date+'\n');
  await node.click();
  await h.page.waitForFunction(before=>document.querySelector('#send_textarea').value.trim()!==before, date,{timeout:20000});
  return (await composer.inputValue()).slice(date.length).trim();
}
async function main() {
  await h.boot('desktop');
  const objects=[];
  for (const [id,region,level] of (only?stops.filter(x=>only.split(',').includes(x[0])):stops))
    objects.push({...await snapshot(id),region,level});
  for(const dest of objects){
    const entry={...dest}; result.places.push(entry);
    try {
      const row=await rowFor(dest);
      entry.append=await clickAndRead(row.locator(cmd('append')));
      assert.ok(entry.append.endsWith(dest.name), entry.append);
      for(const a of dest.ancestors)assert.ok(entry.append.includes(a.name),a.name+' 未进入 '+entry.append);
      if (dest.id==='02Y66') assert.equal(entry.append.split('成田山新胜寺').length,2,'寺院名应只出现一次');
      entry.activation=await preview(dest,'追加');
    } catch(e) {result.failures.push({action:'追加',id:dest.id,error:e.message.slice(0,480)});}
    save();console.log('追加',dest.id,dest.name,entry.append,JSON.stringify(entry.activation?.direct));
  }
  for(let i=0;i<objects.length;i++){
    const from=objects[i],to=objects[(i+1)%objects.length];
    const route={from:from.id,to:to.id,mode:'driving'}; result.routes.push(route);
    try {
      await (await rowFor(from)).locator(cmd('origin')).click();
      await (await rowFor(to)).locator(cmd('destination')).click();
      await h.f.locator('[data-map-query]:visible').first().fill('');
      const choices=h.f.locator(cmd('travel')+':visible');
      const ready = choices.filter({hasText:/约\s*\d+分|粗估\s*\d+分/}).first();
      try { await ready.waitFor({timeout:15000}); } catch {
        throw Error('该路线四种方式显示为 '+(await choices.allTextContents()).join(' / '));
      }
      route.alternatives=await choices.evaluateAll(nodes=>Object.fromEntries(nodes.map(n=>[n.dataset.mapTravel,n.innerText.replace(/\s+/g,' ').trim()])));
      const usable=['driving','public_transit','walking','bicycle'].find(mode=>/约\s*\d+分|粗估\s*\d+分/.test(route.alternatives[mode]||''));
      assert.ok(usable,'没有可用方式：'+JSON.stringify(route.alternatives));route.mode=usable;
      await h.f.locator(cmd('travel')+'[data-map-travel="'+usable+'"]:visible').first().click();
      route.draft=await clickAndRead(h.f.locator(cmd('depart')+':enabled:visible').first());
      const parsed=/^<!--traffic info： 从 (.+?)处出发 (?:驾车（或出租）|乘坐（[^）]+）|步行|骑自行车)(?:，将途经.*?)?，至 (.+?)（目的地），所需时间约(\d+)分钟(?:（含站间粗估）)? -->$/u.exec(route.draft);
      assert.ok(parsed,'路线草稿：'+route.draft);
      route.minutes=Number(parsed[3]);
      assert.equal(parsed[1], result.places.find(x=>x.id===from.id).append);
      assert.equal(parsed[2], result.places.find(x=>x.id===to.id).append);
      route.activation=await preview(to,'出发');
      if(from.id==='0F081' && to.id==='04CL6')assert.equal(route.minutes,7);
    } catch(e){result.failures.push({action:'出发',from:from.id,to:to.id,error:e.message.slice(0,480)});}
    save();console.log('出发',route.from,route.to,route.minutes,JSON.stringify(route.activation?.direct));
  }
  if(!only) fs.writeFileSync(path.join(dir,'实跑背景全文.json.gz'),require('node:zlib').gzipSync(Buffer.from(JSON.stringify(Object.fromEntries(prompts))),{level:9}));
  console.log('失败项',JSON.stringify(result.failures));assert.equal(result.failures.length,0);
}

// Timers are injected into the isolated browser's module responses. None is installed in the extension.
function profileSource(name,source) {
  const targets={
    'src/session.js':['preparePlaceRequest','prepareGenerationBodies','ensureBodies','refreshCaches'],
    'src/place-identities.js':['prepareLivingRequest','retainChildren','hydrateIntros'],
    'src/living-area-expansion.js':['createLivingAreaExpansion','renderLivingAreaExpansion','placeListPolicy'],
    'src/peer-place-selection.js':['selectPeerPlaces','introducedPlaceIds'],
    'src/material-library.js':['selectMaterialFragments'],
    'src/legacy/engine.js':['normalizeSettings','clone'],
    'src/catalog.js':['requestPeerRows','resolveRequestPlace'],
  };
  for(const fn of targets[name]||[]) {
    const re=new RegExp('((?:export )?)(async )?function '+fn+'\\(');
    if(!re.test(source))throw Error('Timing source marker missing: '+name+' '+fn);
    source=source.replace(re,(match,exported,asyncPrefix)=>{
      const impl='__round30_'+fn;
      const key=name.split('/').at(-1)+'.'+fn;
      const count=fn==='selectPeerPlaces'||fn==='requestPeerRows'||fn==='hydrateIntros'?'args[0]?.length||0':'0';
      return exported+(asyncPrefix||'')+'function '+fn+'(...args){const active=globalThis.__round30Metrics;if(!active)return '+impl+'(...args);const start=performance.now();try{return '+(asyncPrefix?'await ':'')+impl+'(...args)}finally{const item=active["'+key+'"]||={calls:0,ms:0,rows:0};item.calls++;item.ms+=performance.now()-start;item.rows+='+count+'}} '+(asyncPrefix||'')+'function '+impl+'(';
    });
  }
  if(name==='src/session.js') {
    const expr='const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));';
    assert(source.includes(expr));
    source=source.replace(expr,'const clone=value=>{const metrics=globalThis.__round30Metrics,start=metrics?performance.now():0;try{return value===undefined?undefined:JSON.parse(JSON.stringify(value))}finally{if(metrics){const row=metrics["session.js.clone"]||={calls:0,ms:0,rows:0};row.calls++;row.ms+=performance.now()-start;}}};');
  }
  if(name==='src/catalog.js') {
    const defs='async function read(path, bundled = false) {',stats='return { ...viewportStats, viewportCacheEntries:';
    assert(source.includes(defs)&&source.includes(stats));
    const dispatch='const run = async (method, ...args) => { await loadIndex(); return remote ? remote.call(method, ...args) : local[method](...args); };';
    assert(source.includes(dispatch));
    source=source.replace(dispatch,`const run = async (method,...args)=>{await loadIndex();const metrics=globalThis.__round30Metrics,start=metrics?performance.now():0;try{return await (remote ? remote.call(method,...args):local[method](...args));}finally{if(metrics){const item=metrics['dispatch.'+method]||={calls:0,ms:0,rows:0};item.calls++;item.ms+=performance.now()-start;}}};`);
    source=source.replace(defs,'let __auditReads=0,__auditReadTime=0; async function read(path,bundled=false){const start=performance.now();try{return await __auditReadImpl(path,bundled)}finally{__auditReads++;__auditReadTime+=performance.now()-start;}} async function __auditReadImpl(path, bundled = false) {');
    source=source.replace(stats,'return { ...viewportStats, workerResourceReadCalls:__auditReads,workerResourceReadMs:__auditReadTime, viewportCacheEntries:');
    if(process.argv.includes('--after-area-cache')){
      const hit='let rows = peerAreas.get(key);';assert(source.includes(hit));
      source=source.replace(hit,'let rows = globalThis.__round30BypassPeerAreas ? undefined : peerAreas.get(key);');
    }
  }
  return source;
}

async function timings(revision) {
  const historical=revision!=='current';
  const profile=process.argv.includes('--profile');
  if(profile)process.env.LJ_MAP_CHECK_RESULT=path.join(require('node:os').tmpdir(),'lj30-timing-'+process.pid+'.json');
  const rework=process.argv.includes('--r3011');
  const baseline=rework?'b3dc27303d243d6e3462759bef889a49d2c74cb1':'087ec479d392328d91bbdaeba3449d0be949a66f';
  const oldFiles=new Map();
  if(historical){
    const git=require('node:child_process').execFileSync;
    for(const name of git('git',['diff','--diff-filter=MTD','--name-only','-z',baseline,'--','src','ui','data/empty-runtime.json','manifest.json']).toString().split('\0').filter(Boolean)){
      oldFiles.set(name,git('git',['show',baseline+':'+name],{maxBuffer:32e6}));
    }
  }
  await h.boot('desktop',async context=>{
    if(!historical&&!profile)return;
    await context.route(/\/Living-Japan\//i,async route=>{
      const name=decodeURIComponent(new URL(route.request().url()).pathname).split(/\/Living-Japan\//i).pop();
      let old=oldFiles.get(name);
      const instrument=profile && /^(?:src\/(?:session|place-identities|living-area-expansion|peer-place-selection|material-library|catalog)|src\/legacy\/engine)\.js$/.test(name);
      if(!old&&!instrument)return route.fallback();
      if(instrument){
        const body=old?old.toString('utf8'):await(await fetch(route.request().url())).text();
        old=Buffer.from(profileSource(name,body));
      }
      await route.fulfill({body:old,contentType:name.endsWith('.js')?'text/javascript':name.endsWith('.json')?'application/json':name.endsWith('.css')?'text/css':'text/html'});
    });
  });
  const focus=process.argv.find(v=>v.startsWith('--focus='))?.slice(8);
  const fixtures = focus?[focus]:['0F081','04CL6','06HNJ','00XXL'];
  const samples=[];
  for(const id of fixtures){
    const stop=await snapshot(id);
    const target=await rowFor(stop);
    const appended=await clickAndRead(target.locator(cmd('append')));
    const values=await h.page.evaluate(async ({profile,verifyAreaCache,equivalenceOnly})=>{
      const b=await LivingJapanReady;
      const rows=[];
      const engine=b.session.engine, run=engine.runEngine, keys=['viewportRequests','viewportRecalculations','viewportSpatialFileReads','viewportCanonicalScans'];
      if(profile)keys.push('workerResourceReadCalls','workerResourceReadMs');
      let runs=0;
      engine.runEngine=function(...args){
        runs++;const metrics=globalThis.__round30Metrics;
        if(!metrics)return run.apply(this,args);
        const key=args[2]?.planBodies?'engine.plan':'engine.final',start=performance.now();
        try{return run.apply(this,args)}finally{const s=metrics[key]||={calls:0,ms:0,rows:0};s.calls++;s.ms+=performance.now()-start;}
      };
      const originals=new Map();
      if(profile)for(const key of ['activationCandidates','requestPeerAreaRows','resolveRequestPlace','requestPeerRows']){
        if(typeof b.catalog[key]!=='function')continue;
        const old=b.catalog[key];originals.set(key,old);
        b.catalog[key]=async function(...args){
          const metrics=globalThis.__round30Metrics;if(!metrics)return old.apply(this,args);
          const start=performance.now();try{return await old.apply(this,args)}finally{
            const s=metrics['catalog.'+key]||={calls:0,ms:0,rows:0};s.calls++;s.ms+=performance.now()-start;s.rows+=Array.isArray(args[0])?args[0].length:0;}
        };
      }
      try{
        for(let repeat=0;repeat<(equivalenceOnly?0:4);repeat++){
          const before=await b.catalog.workerStats(), beforeCache=b.catalog.requestCacheStats?.(),prior=runs;
          if(profile)globalThis.__round30Metrics={};
          const start=performance.now(),result=await b.session.preview(),elapsed=performance.now()-start;
          const spans=globalThis.__round30Metrics;delete globalThis.__round30Metrics;
          const after=await b.catalog.workerStats(),afterCache=b.catalog.requestCacheStats?.();
          if(profile && before.workerResourceReadCalls===undefined)throw Error('Worker read instrumentation unavailable');
          rows.push({ms:Math.round(elapsed),engineRuns:runs-prior,chars:result.prompt.length,
            matched:result.diagnostics.placeMatch.directPlaceIds,worker:Object.fromEntries(keys.map(k=>[k,Math.round(((after[k]||0)-(before[k]||0))*10)/10])),
            ...(profile?{spans:Object.fromEntries(Object.entries(spans).map(([k,v])=>[k,{...v,ms:Math.round(v.ms*10)/10}])),beforeCache,afterCache}:{} )});
        }
      }finally{engine.runEngine=run;delete globalThis.__round30Metrics;for(const [k,v] of originals)b.catalog[k]=v;}
      let equivalence;
      if(verifyAreaCache){
        const hit=await b.session.preview();let bypass;
        globalThis.__round30BypassPeerAreas=true;
        try{bypass=await b.session.preview();}finally{delete globalThis.__round30BypassPeerAreas;}
        const digest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
        equivalence={chars:hit.prompt.length,fullTextEqual:hit.prompt===bypass.prompt,hashes:await Promise.all([digest(hit.prompt),digest(bypass.prompt)]),
          idsEqual:JSON.stringify(hit.packageIds)===JSON.stringify(bypass.packageIds),
          sectionsEqual:JSON.stringify(hit.diagnostics.livingAreaExpansion.sections)===JSON.stringify(bypass.diagnostics.livingAreaExpansion.sections)};
      }
      return {lead:engine.data.wrappers.background.top,rows,equivalence};
    },{profile,verifyAreaCache:process.argv.includes('--after-area-cache'),equivalenceOnly:process.argv.includes('--equivalence-only')});
    assert.equal(values.lead.startsWith('下面是相关的'),rework||!historical);
    if(values.equivalence)assert(values.equivalence.fullTextEqual && values.equivalence.idsEqual && values.equivalence.sectionsEqual);
    samples.push({id,name:stop.name,appended,values:values.rows,...(values.equivalence?{equivalence:values.equivalence}:{})});
  }
  const file=path.join(rework?path.join(dir,'11'):dir,(profile?'逆序分段计时-':'提示词计时-')+(historical?'修前':'修后')+(focus?'-'+focus:'')+(process.argv.includes('--after-area-cache')?'-缓存后':'')+'.json');
  if(process.argv.includes('--equivalence-only')){
    const previous=JSON.parse(fs.readFileSync(file,'utf8'));
    for(const sample of samples)previous.samples.find(row=>row.id===sample.id).equivalence=sample.equivalence;
    fs.writeFileSync(file,JSON.stringify(previous,null,2)+'\n');
    console.log(file,samples.map(s=>s.equivalence));return;
  }
  fs.writeFileSync(file,JSON.stringify({layout:await h.f.locator('body').getAttribute('data-layout'),
    ...(profile?{spans:'分段含各自子调用，不能直接相加。Worker资源读取为已安装地区包的资源访问及解析，可能并行，其毫秒数为各项累计；未直接测物理磁盘I/O。'}:{}),basis:'8964 单独浏览器会话，每处实点追加后连续诊断4次；第1次单列，后3次为热读。',revision:historical?baseline:rework?'.11':'.10',samples},null,2)+'\n');
  console.log(file,samples.map(s=>s.values.map(x=>x.ms)));
}
(process.argv[2]==='--timing'?timings(process.argv[3]):main()).catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>h.close());
