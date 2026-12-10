/* Offline catalogue + real 8964 canvas coverage. Run from source:
   node scripts/audit-capital-coverage.cjs --state <living-japan-region-packs.json> --out <directory>
   Optional PLAYWRIGHT_MODULE, CHROME_PATH, LIVING_JAPAN_HOST, --phase current|old and --zones comma-separated area keys.
   --recheck <JSON> repeats all output assertions against a saved measurement without launching the browser.
   No screenshots, account changes or edits to the installed extension. */
'use strict';
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const cp = require('node:child_process');
const {gunzipSync} = require('node:zlib');
const ROOT = path.resolve(__dirname,'..');
const BASE = '04df73cc1a32460b2eada11d789494a1f0f22de9';
const args = {};
for (let i=2; require.main===module && i<process.argv.length; i+=2) {
  const name=process.argv[i], value=process.argv[i+1];
  if (!name.startsWith('--') || value===undefined) throw Error('Options require a name and value');
  args[name.slice(2)]=value;
}
const OUT = path.resolve(args.out || path.join(ROOT,'docs/轮次交接/assets/round26/P2'));
const HOST = process.env.LIVING_JAPAN_HOST || 'http://127.0.0.1:8964/';
const zones = [
  ['hanno','饭能／日高','00XAQ 01UMY'],['chichibu','秩父／长瀞','00SEA 01Z0M'],
  ['ome','青梅／奥多摩','0AG70 0BD8B'],['kawagoe','川越外围','00IN2'],
  ['odawara','小田原／箱根','0DT99 0EF8R'],['kamakura','镰仓／逗子','0DKUO 0DYKT'],
  ['miura','三浦／三崎','0DZHO 0DZB9'],['kisarazu','木更津','02OKG'],
  ['tateyama','馆山／南房总','02NTX 03PLN'],['choshi','铫子','02CNG'],
  ['narita','成田／佐原','02YLO 03QRV'],['takao','高尾','0A46H 0A3ZR'],
  ['gyoda','行田','00S25 00RHM'],['mobara','茂原','02WFV'],
  ['ginza','银座','048BJ'],['shinjuku','新宿','05DK2'],
].map(([key,name,ids])=>({key,name,ids:ids.split(' '),city:key==='ginza'||key==='shinjuku'}));
const categories='body star public intro carrier'.split(' ');
const reviewViews=[
  {zone:'city25',scale:2.5,center:[533.3237189112697,478.659095061681]},
  {zone:'city45',scale:4.5,center:[563.878941422794,464.9836037492205]},
  {zone:'ginza',scale:2.5,center:[613.5365,457.1977]},
  {zone:'ginza',scale:4,center:[613.5365,457.1977]},
  {zone:'hanno',scale:2.5,center:[-631,-211]}, {zone:'hanno',scale:4,center:[-631,-211]},
  {zone:'chichibu',scale:2.5,center:[-1280,-649]},
];
const excludeArea = r=>Boolean(r.livingAreaRole || ['largeArea','smallArea'].includes(r.mapPriority || r.anchorRole) || ['life_area','living_area','administration','map-region'].includes(r.kind));
const excludeStation = r=>Boolean(r.kind==='station'||r.mapRole==='station'||r.railTier||r.categoryCode==='站'||['铁路车站','车站'].includes(r.displayType || r.type));
function publicAnchor(r,canonicalType) {
  if (!['landmark','facility'].includes(r.mapPriority || r.anchorRole) || excludeArea(r) || excludeStation(r)) return false;
  const raw=r.materialTypeId||r.classificationId||'', id=canonicalType(raw)||raw;
  const type=[r.displayType,r.type,r.subtype].filter(Boolean).join(' ');
  if(/\.playground-dog-park\.|\.(?:animal-cafe|temple-office|shamusho)$/.test(id))return false;
  return /^(?:ex\.(?:parks-gardens|mountains-rural|waterfront-coast|historic-sando|commercial-street|nightlife-alley)\.|in\.(?:religion\.(?:shrine|temple|church-cemetery)|culture-leisure\.(?:museum-gallery|library-workshop|zoo-theme-tower)|entertainment\.cinema-stage)\.)/.test(id)
    || /\.(?:soccer-stadium|baseball-dome|civic-gym-budokan|ball-court-ground|kominkan|convention-expo|airport-terminal|ferry-waterbus)$/.test(id)
    || r.childCount>=50 && /^in\.complex-amenities\.mall-building\.(?!zakkyo-biru)/.test(id)
    || /(?:综合公园|城市公园|滨水公园|海滨公园|自然公园|庭园|庭院|自然景胜|展望台|观景台|山岳|山峰|沙滩|海水浴场|海岬|瀑布|城址|城迹|史迹|遗迹|古坟|寺院|神社|博物馆|美术馆|资料馆|公共图书馆|文化会馆|水族馆|动物园|植物园|历史建筑|会展中心)/u.test(type)
    || /(?:大型购物中心|超大型综合体|区域级商业综合体)/u.test(type);
}
function loadPack(statePath) {
  const raw=JSON.parse(fs.readFileSync(statePath,'utf8')), manifest=raw.packages.metro.installed.manifest;
  const index=manifest.nationalManifestFragment, cache=new Map();
  function read(relative) {
    const key='data/national/'+relative, cid=manifest.files[key].chunkId;
    let bundle=cache.get(cid);
    if (!bundle) {bundle=JSON.parse(gunzipSync(fs.readFileSync(path.join(path.dirname(statePath),'living-japan-pack-'+cid+'.json.gz')))).files;cache.set(cid,bundle);if(cache.size>6)cache.delete(cache.keys().next().value);}
    const bytes=Buffer.from(bundle[key],'base64');
    return JSON.parse(bytes[0]===31&&bytes[1]===139?gunzipSync(bytes):bytes);
  }
  const map=read(index.views.find(v=>v.code==='metro').mapPath);
  const rail=new Map(map.transport.railStations.map(r=>[r.id,r]));
  return {index,manifest,read,map,rail};
}
function ledger(pack,marks) {
  const wanted=new Set([...marks.body,...marks.star,...marks.carrier]), entries=new Map();
  const flags=Object.fromEntries(['body','star','carrier'].map(k=>[k,new Set(marks[k])]));
  const anchors=new Map(pack.map.mapAnchors.map(r=>[r.id,r]));
  const stationIds=new Set(pack.map.transport.railStations.map(r=>r.id));
  let introTotal=0,readRows=0;
  function add(r,intro=false) {
    if (stationIds.has(r.id) || excludeArea(r) || excludeStation(r)) return;
    const anchor=anchors.get(r.id), loc=anchor || r.displayAnchorCoordinates || r.coordinates || r;
    if (!Number.isFinite(loc.x)||!Number.isFinite(loc.y)) return;
    const previous=entries.get(r.id), isPublic=!!anchor&&publicAnchor(anchor,pack.canonicalType);
    if (!wanted.has(r.id) && !intro && !isPublic && !previous) return;
    entries.set(r.id,{id:r.id,name:anchor?.name||r.name,x:loc.x,y:loc.y,body:flags.body.has(r.id),star:flags.star.has(r.id),
      carrier:flags.carrier.has(r.id),public:isPublic,intro:intro||previous?.intro||false});
  }
  for(const r of pack.map.mapAnchors)add(r);
  for(const part of pack.index.canonicalPlaces.catalogIndex.parts) {
    const rows=pack.read(part.path).rows;readRows+=rows.length;
    for(const r of rows){
      const intro=typeof r.summary==='string'&&r.summary.trim().length>0;if(intro)introTotal++;
      if(intro||wanted.has(r.id))add(r,intro);
    }
  }
  return {entries,readRows,introTotal,marks:{body:marks.body.length,star:marks.star.length,carrier:marks.carrier.length}};
}
function cropCandidates(ledger,b,mode){
  const counts=Object.fromEntries(categories.map(k=>[k,0])),examples=Object.fromEntries(categories.map(k=>[k,[]]));let unique=0;
  for(const e of ledger.entries.values())if(e.x>=b[0]&&e.x<=b[2]&&e.y>=b[1]&&e.y<=b[3]){
    for(const k of categories)if(e[k]){counts[k]++;if(examples[k].length<2)examples[k].push(e.id);}
    if(e.body||e.star||e.public||e.carrier||(mode!=='map'&&e.intro))unique++;
  }
  return {counts,eligible:unique,examples};
}
function hasPlaceName(value) {
  const text=String(value ?? '').trim();
  return Boolean(text) && !/^(?:[·・･•]\s*(?:[0-9０-９]+|[NＮ])\s*[处處]\s*)+$/iu.test(text);
}
function classifyPaint(raw) {
  if (!raw) return null;
  const icons=new Set(raw.icons), names=new Set(raw.names);
  const iconOnly=[...icons].filter(id=>!names.has(id));
  const nameOnly=[...names].filter(id=>!icons.has(id));
  const clipped=new Set(raw.clipped),covered=new Set(raw.covered);
  return {icons:[...icons],names:[...names],iconOnly,nameOnly,
    nameWithClippedIcon:nameOnly.filter(id=>clipped.has(id)),
    nameWithCoveredIcon:nameOnly.filter(id=>covered.has(id)),nameWithoutIcon:nameOnly.filter(id=>!clipped.has(id)&&!covered.has(id)),
    invalidNames:[...new Set(raw.invalidNames)],locations:raw.locations || {}};
}
function instruments(source) {
  function insert(needle,extra) {if(!source.includes(needle))throw Error('Missing official renderer marker '+needle);source=source.replace(needle,needle+extra);}
  insert(source.match(/function paintCapitalScene\(mapData, points, view, visible(?:, controls)?\) \{/)?.[0],
    " window.__auditQuota=null; const audit={icons:new Map(),rings:new Set(),labels:new Map(),nameCount:0,watermarks:0,tags:{adminWatermark:0,areaWatermark:0,adminLabel:0,railLine:0,stationName:0,areaTitle:0,destinationName:0,other:0}}; const auditInside=p=>p.x-p.radius>=0&&p.x+p.radius<=width&&p.y-p.radius>=0&&p.y+p.radius<=viewportHeight; const auditText=r=>r.right>0&&r.left<width&&r.bottom>0&&r.top<viewportHeight; const auditFullText=r=>r.left>=0&&r.right<=width&&r.top>=0&&r.bottom<=viewportHeight; ");
  insert('drawCircleIcon(ctx,icon.entity,icon.x,icon.y,icon.radius,pal,color,typeIndex);',
    " if (auditInside(icon)) audit.icons.set(icon.entity.id,[icon.entity.name||icon.entity.n||'',icon.entity.kind||'',icon.entity.mapRole||'',icon.entity.mapPriority||icon.entity.anchorRole||'',!!icon.entity.livingAreaRole,!!icon.entity.railTier]); "+
    "if(auditDestination(icon.entity)){const blocked=auditControls().some(r=>Math.hypot(icon.x-Math.max(r.left,Math.min(r.right,icon.x)),icon.y-Math.max(r.top,Math.min(r.bottom,icon.y)))<icon.radius); "+
    "(!auditInside(icon)?audit.clippedIcons:blocked?audit.coveredIcons:audit.placeIcons).add(icon.entity.id); "+
    "auditLocation(icon.entity).circle=[icon.x,icon.y,icon.radius].map(Math.round);} ");
  insert('window.__auditQuota=null;',` const hasPaintName=${hasPlaceName.toString()};
    const auditControls=()=>typeof controlRects==='undefined'?getPickObstacles(width,height)||[]:controlRects;
    const auditLocation=e=>audit.locations[e.id] ||= {name:e.name||e.n||'',icon:mapPointIconId(e,typeIndex)};
    const auditDestination=e=>e && !isLivingArea(e) && roleOf(e)!=='station' && !e.railTier &&
      !['largeArea','smallArea','station'].includes(e.anchorRole || e.mapPriority) && !['administration','map-region','living_area','life_area','station'].includes(e.kind);`);
  const actualText=source.match(/ctx\.fillStyle = label\.selected \? pal\.accent : label\.color; (?:drawText\(false\)|paintSpacedText\((?:ctx, )?label\.text, label\.x, label\.y, label\.spacing\));/)?.[0];
  if (!actualText) throw Error('Missing actual canvas text paint');
  insert(actualText,` if(auditFullText(label.rect) && !auditControls().some(r=>label.rect.left<r.right && label.rect.right>r.left && label.rect.top<r.bottom && label.rect.bottom>r.top)
    && !label.watermark && auditDestination(label.entity)){
    (hasPaintName(label.text)?audit.placeNames:audit.invalidNames).add(label.entity.id);
    const where=auditLocation(label.entity),r=label.rect;
    where.text=label.text;where.label=[r.left,r.top,r.right,r.bottom].map(Math.round);
    if(label.leader)where.leader=label.leader.map(point=>point.map(Math.round));
  } `);
  insert('icons:new Map(),','locations:{},placeIcons:new Set(),clippedIcons:new Set(),coveredIcons:new Set(),placeNames:new Set(),invalidNames:new Set(),');
  insert('const paintRing = ring => {'," if(auditInside(ring)) audit.rings.add(ring.entity.id); ");
  const rated=source.match(/for\s*\(const entity of rankedAnchors\)\s*\{\s*const profile=quotaProfile\(entity\);/)?.[0];
  if(rated)insert(rated,`
    const auditPoint=screenPoint(entity);
    if(auditPoint && auditPoint[0]>=0 && auditPoint[0]<=width && auditPoint[1]>=0 && auditPoint[1]<=viewportHeight){
      const layers=audit.profile ||= {two:0,three:0,four:0,none:0};
      layers[!profile?'none':profile.layer===2?'two':profile.layer===3?'three':'four']++;
    }`);
  insert('const command = {', ' auditId:options.id,');
  insert('for (const label of areaWatermarks) {', " if(label.text && auditText({left:label.x,right:label.x+label.w,top:label.y-label.fontSize,bottom:label.y+3})){audit.watermarks++;audit.tags[adminWatermarks.includes(label)?'adminWatermark':'areaWatermark']++;} ");
  insert(actualText,` if(auditText(label.rect) && label.text){
    audit.nameCount++;const e=label.entity;const key=e?(roleOf(e)==='station'?'stationName':isLivingArea(e)?'areaTitle':'destinationName'):
      label.auditId?.startsWith('admin-')?'adminLabel':label.auditId?.startsWith('rail-')?'railLine':'other';
    audit.tags[key]++;if(e && !label.watermark && auditFullText(label.rect) && hasPaintName(label.text))audit.labels.set(e.id,label.text);
  } `);
  const end=source.match(/labelHits = \[\.\.\.baseLabels[^\n]+;/)?.[0];
  if(!end)throw Error('Missing completed capital place layout');
  insert(end,` window.__auditMarks={body:[...prosePlaceIds],star:[...favoritePlaceIds]};
    const read=window.__auditResolved;
    window.__auditRendered={ready:readingView===null&&pendingRefresh===null&&read?.epoch===viewEpoch&&read.mode===mode&&read.scale===scale&&read.x===center[0]&&read.y===center[1],epoch:viewEpoch,mode,scale,center:[...center],width,height:viewportHeight,
      bounds:[center[0]-width/scale/2,center[1]-viewportHeight/scale/2,center[0]+width/scale/2,center[1]+viewportHeight/scale/2],
      classifiedPaint:{icons:[...audit.placeIcons],names:[...audit.placeNames],clipped:[...audit.clippedIcons],covered:[...audit.coveredIcons],invalidNames:[...audit.invalidNames],locations:audit.locations},
      icons:[...audit.icons].filter(([id])=>audit.labels.has(id)).map(([id,row])=>[id,...row,audit.labels.get(id)]),
      namedRings:[...audit.rings].filter(id=>audit.labels.has(id)).length,names:audit.nameCount+audit.watermarks,watermarks:audit.watermarks,tagCounts:audit.tags,quota:window.__auditQuota,profile:audit.profile};`);
  const complete='facilityGroupsShown = groupsWanted || new Set();';
  insert(complete," window.__auditResolved={epoch,mode,scale,x:center[0],y:center[1]}; window.__auditCarriers=[...new Set([...(result.favoriteContainerIds||[]),...(result.contentContainerIds||[])])]; ");
  return source;
}
function observeQuota(source) {
  const marker='return placed;';
  if(!source.includes(marker)) throw Error('Missing shared world-cell placement result');
  source=source.replace('const waiting = new Set();','const waiting = new Set(),auditRejected=new Map();')
    .replace('if (!hasRoom(counts,key,layer,1) || !hasRoom(parentCounts,parent,layer,2)) {',
      "if (!hasRoom(counts,key,layer,1) || !hasRoom(parentCounts,parent,layer,2)) { auditRejected.set(row.id,!hasRoom(counts,key,layer,1)?'child-quota':'parent-quota');")
    .replace('if (used >= quotas[layer] || parentUsed >= 2 * quotas[layer]) {',
      "if (used >= quotas[layer] || parentUsed >= 2 * quotas[layer]) { auditRejected.set(row.id,used>=quotas[layer]?'child-quota':'parent-quota');")
    .replace('selectedParents.has(parent)) {',"selectedParents.has(parent)) { auditRejected.set(row.id,'local-selection-filled');")
    .replace('if (misses.get(key) >= 3) {', "if (misses.get(key) >= 3) { auditRejected.set(row.id,'saturated');")
    .replace('if (!place(row,layer)) {',"if (!place(row,layer)) { auditRejected.set(row.id,'placement');")
    .replace('if (result!==true) {',"if (result!==true) { auditRejected.set(row.id,result==='reserved'?'reservation':'placement');")
    .replace('if (!place(row,layer)) continue;', "if (!place(row,layer)) {auditRejected.set(row.id,'placement');continue;}");
  return source.replace(marker,`
    const auditRows = new Map([...occupied,...candidates].map(row=>[row.id,row]));
    window.__auditQuota={pitch,offered:candidates.map(row=>[row.id,row.layer,row.x,row.y,typeof auditRejected==='undefined'?null:auditRejected.get(row.id)]),occupied:occupied.filter(row=>!row.retainedLayer).map(row=>[row.x,row.y]),
      placed:[...placed].map(([id,layer])=>[id,layer,auditRows.get(id).x,auditRows.get(id).y])};
    `+marker);
}
function auditCells(scan,mode,shown,bounds) {
  if(!scan)return null;
  const pitch=scan.pitch, key=(x,y)=>Math.floor(x/pitch)+','+Math.floor(y/pitch);
  const taken=new Set(scan.occupied.map(([x,y])=>key(x,y))), levels=new Map(), bad=[];
  const posted=new Set(scan.placed.map(row=>row[0]));
  for(const id of shown)if(!posted.has(id))bad.push({id,reason:'named destination drawn without a slot'});
  for(const [id,layer,x,y] of scan.placed){
    const cell=key(x,y),layers=levels.get(cell)||[0,0,0];
    if(![2,3,4].includes(layer) || layer>({map:2,detail:3,ultra:4})[mode])bad.push({id,cell,layer});
    else layers[layer-2]++;
    levels.set(cell,layers);
  }
  const parents=new Map();
  let mostStage=0,mostDetail=0,mostUltra=0,mostParentStage=0,mostParentDetail=0,mostParentUltra=0;
  for(const cell of new Set([...taken,...levels.keys()])){
    const [two,three,four]=levels.get(cell)||[0,0,0], inherited=Number(taken.has(cell));
    mostStage=Math.max(mostStage,inherited+two);mostDetail=Math.max(mostDetail,inherited+two+three);
    mostUltra=Math.max(mostUltra,inherited+two+three+four);
    if(inherited+two>2||inherited+two+three>4||inherited+two+three+four>6)bad.push({cell,inherited,two,three,four});
    const parent=cell.split(',').map(n=>Math.floor(Number(n)/2)).join(',');
    const group=parents.get(parent)||{inherited:0,two:0,three:0,four:0};
    group.inherited+=inherited;group.two+=two;group.three+=three;group.four+=four;
    parents.set(parent,group);
  }
  for(const [parent,group] of parents){
    const stage=Math.min(2,group.inherited)+group.two, detail=stage+group.three;
    mostParentStage=Math.max(mostParentStage,stage);mostParentDetail=Math.max(mostParentDetail,detail);
    mostParentUltra=Math.max(mostParentUltra,detail+group.four);
    if(stage>4||detail>8||detail+group.four>12)bad.push({parent,...group});
  }
  const supply={byLayer:{2:0,3:0,4:0},rejected:{},cells:{}};
  for(const [id,layer,x,y,reason] of scan.offered || []){
    if(layer>({map:2,detail:3,ultra:4})[mode] || x<bounds[0] || y<bounds[1] || x>bounds[2] || y>bounds[3])continue;
    supply.byLayer[layer]++;
    if(posted.has(id) || !reason)continue;
    supply.rejected[reason]=(supply.rejected[reason]||0)+1;
    const cell=key(x,y);supply.cells[cell] ||= {};supply.cells[cell][reason]=(supply.cells[cell][reason]||0)+1;
  }
  return {pitch,occupiedCells:taken.size,allocated:scan.placed.length,mostStage,mostDetail,mostUltra,mostParentStage,mostParentDetail,mostParentUltra,supply,bad};
}
function findState(){
  if(args.state)return path.resolve(args.state);
  const folder=path.resolve(ROOT,'../测试'),hosts=fs.readdirSync(folder).filter(s=>s.startsWith('8964'));
  if(hosts.length!==1)throw Error('Pass --state with the installed metro pack state path');
  return path.join(folder,hosts[0],'data/default-user/user/files/living-japan-region-packs.json');
}
function playwright() {
  if(process.env.PLAYWRIGHT_MODULE)return require(process.env.PLAYWRIGHT_MODULE);
  try{return require('playwright')}catch{
    return require(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
  }
}
async function stableFrame(frame,view) {
  await frame.evaluate(async camera=>{
    window.__auditResolved=null;
    window.__auditRendered=null;
    const {ui,modules}=LivingJapanView;
    await modules.map.suspendLayout();
    ui.state.mapView={...ui.state.mapView,...camera,selectedId:null,outlineId:null,regionCode:'metro'};
    await modules.map.activateLayout();
    await modules.map.render();
  },view);
  await frame.waitForFunction(camera=>{
    const result=window.__auditRendered;
    return result?.ready && result.mode===camera.mode && Math.abs(result.scale-camera.scale)<1e-5 &&
      Math.hypot(result.center[0]-camera.center[0],result.center[1]-camera.center[1])<.01;
  },view,{timeout:60000});

  let previous='', matches=0;
  for(let attempt=0;attempt<14;attempt++){
    const signature=await frame.evaluate(()=>{
      const paint=window.__auditRendered;
      const paired=paint.classifiedPaint;
      return JSON.stringify([paint.epoch,paint.names,paired.icons,paired.names,paired.clipped,paired.covered,paired.invalidNames]);
    });
    matches=signature===previous ? matches+1 : 0;
    if(matches>=3)return frame.evaluate(()=>window.__auditRendered);
    previous=signature;
    await frame.page().waitForTimeout(130);
  }
  throw Error('Paint did not settle at '+JSON.stringify(view));
}
async function measure(phase,pack) {
  const br=await playwright().chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||path.join(process.env.ProgramFiles,'Google/Chrome/Application/chrome.exe')});
  try{
    const ctx=await br.newContext({viewport:{width:1360,height:850},locale:'zh-CN',serviceWorkers:'block'}), shadow=new Map(),errors=[];
    await ctx.route('**/api/files/upload',async r=>{const {name,data}=r.request().postDataJSON(),u='/user/files/'+name;shadow.set(u,Buffer.from(data,'base64'));await r.fulfill({json:{path:u}})});
    await ctx.route('**/user/files/**',r=>{const u=decodeURIComponent(new URL(r.request().url()).pathname);return shadow.has(u)?r.fulfill({body:shadow.get(u)}):r.continue()});
    await ctx.route('**/api/settings/save',r=>r.fulfill({json:{ok:true}}));
    const oldFiles=new Set(['catalog.js','canonical-places.js','map-levels.js','national-map.js']), modules={};
    await ctx.route('**/src/*.js*',async r=>{
      const fn=new URL(r.request().url()).pathname.split('/').at(-1); let source;
      if(phase==='old'&&oldFiles.has(fn))source=cp.execFileSync('git',['-C',ROOT,'show',BASE+':src/'+fn],{encoding:'utf8',maxBuffer:8e6});
      else if(oldFiles.has(fn)||fn==='capital-map-quota.js'){
        const headers={...r.request().headers()};delete headers['if-none-match'];delete headers['if-modified-since'];
        const resp=await r.fetch({headers});if(resp.status()!==200)throw Error('Map source returned HTTP '+resp.status());source=await resp.text();
      }else return r.continue();
      modules[fn]=createHash('sha256').update(source).digest('hex');
      return r.fulfill({contentType:'text/javascript',body:fn==='national-map.js'?instruments(source):fn==='capital-map-quota.js'?observeQuota(source):source});
    });
    const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(60000);
    await p.goto(HOST,{waitUntil:'domcontentloaded'});await p.locator('#living-japan-open').click({force:true,timeout:90000});
    await p.waitForFunction(()=>window.LivingJapanBridge?.open||document.querySelector('#living-japan-workflow-tour[open]'),null,{timeout:90000});
    const exit=p.locator('#living-japan-workflow-tour[open] [data-workflow-role-exit]');if(await exit.isVisible())await exit.click();
    await p.evaluate(async()=>{const b=await LivingJapanReady;await b.open({offerTour:false});await b.setLayout('desktop')});
    // The normal resize handle restores the fitted desktop size after a user's smaller saved window.
    await p.locator('#living-japan-viewport [data-resize-edge="corner"]').press('Home');
    await p.waitForFunction(()=>[...document.querySelectorAll('#living-japan-viewport iframe')].some(fr=>fr.offsetWidth&&fr.contentWindow?.LivingJapanView));
    const f=await(await p.locator('#living-japan-viewport iframe:visible').first().elementHandle()).contentFrame();
    await f.evaluate(async()=>{const {ui,modules}=LivingJapanView;await ui.showPage('map');await modules.map.setFullMap(true)});
    const dock=f.locator('[data-lj-map="collapse-card"][aria-expanded="true"]:visible').first();if(await dock.isVisible())await dock.click();
    const targets=zones.filter(z=>(!args.zones||args.zones.split(',').includes(z.key))&&(phase!=='old'||z.city)).sort((a,b)=>Number(b.city)-Number(a.city));
    let corpus;const panes=[],extraPanes=[],names={};
    async function readPane(zone,center,scale,mode){
        const draw=await stableFrame(f,{center,scale,mode});
        if(!corpus){const marks=await f.evaluate(()=>({...__auditMarks,carrier:__auditCarriers||[]}));corpus=ledger(pack,marks)}
        const candidates=cropCandidates(corpus,draw.bounds,mode), shown=[], displayLabels={};
        const classifiedPaint=classifyPaint(draw.classifiedPaint);
        const fullyDrawn=new Set(classifiedPaint.icons.filter(id=>Object.hasOwn(classifiedPaint.locations,id)&&classifiedPaint.names.includes(id)));
        for(const [id,name,kind,role,priority,area,rail,label] of draw.icons){
          if(!id||area||rail||role==='station'||['station','life_area','living_area','administration','map-region'].includes(kind)||['smallArea','largeArea','station'].includes(priority)||pack.rail.has(id))continue;
          if(phase==='current'&&!fullyDrawn.has(id))continue;
          shown.push(id);names[id]=name;
          if(label!==name)displayLabels[id]=label;
        }
        for(const ids of Object.values(candidates.examples))for(const id of ids)names[id]=corpus.entries.get(id).name;
        return {zone,center,scale,mode,bounds:draw.bounds.map(x=>Math.round(x*1000)/1000),counts:candidates.counts,eligible:candidates.eligible,candidateExamples:candidates.examples,
          destinations:shown.length,knownCandidatesShown:shown.filter(id=>corpus.entries.has(id)).length,iconsAndNames:draw.icons.length,stationRings:draw.namedRings,
          allNamed:draw.names,watermarks:draw.watermarks,tagCounts:draw.tagCounts,canvas:[draw.width,draw.height],candidateProfile:draw.profile,quota:auditCells(draw.quota,mode,shown,draw.bounds),classifiedPaint,shown,displayLabels};
    }
    for(const zone of targets){
      const stations=zone.ids.map(id=>{const r=pack.rail.get(id);if(!r)throw Error('Unknown station '+id);return r});
      const center=['x','y'].map(k=>stations.reduce((n,r)=>n+r[k],0)/stations.length);
      for(const scale of [1.6,2.9]){
        for(const mode of ['map','detail'])panes.push(await readPane(zone.key,center,scale,mode));
        if(phase==='current' && !zone.city)extraPanes.push(await readPane(zone.key,center,scale,'ultra'));
      }
      console.log(phase,zone.key,panes.slice(-4).map(p=>p.destinations+'/'+p.eligible+' names='+p.allNamed+' cell='+p.quota?.mostDetail).join(' | '));
    }
    if(phase==='current')for(const view of reviewViews.filter(v=>!args.zones||args.zones.split(',').includes(v.zone))){
      for(const mode of ['map','detail','ultra'])extraPanes.push(await readPane(view.zone,view.center,view.scale,mode));
    }
    if(errors.length)throw Error('Browser errors '+JSON.stringify(errors));
    return {phase,source:pack.manifest.version,readRows:corpus.readRows,introRows:corpus.introTotal,marks:corpus.marks,panes,extraPanes,names,modules,
      centers:Object.fromEntries(targets.map(z=>[z.key,z.ids.map(id=>{const {name,x,y}=pack.rail.get(id);return [id,name,x,y]})]))};
  } finally {await br.close()}
}
function report(current,old){
  const fails=[],title={map:'舞台',detail:'选材',ultra:'排摸'};
  const targets=zones.filter(z=>!args.zones||args.zones.split(',').includes(z.key));
  const allPanes=current.panes.concat(current.extraPanes || []);
  const windows=new Set(allPanes.map(p=>[p.zone,p.scale,p.mode].join('/')));
  const pitches=new Map();
  for(const z of targets)for(const scale of [1.6,2.9])for(const mode of ['map','detail'])
    if(!windows.has([z.key,scale,mode].join('/')))fails.push({type:'missing',zone:z.key,scale,mode});
  if(current.extraPanes){
    for(const z of targets.filter(z=>!z.city))for(const scale of [1.6,2.9])
      if(!windows.has([z.key,scale,'ultra'].join('/')))fails.push({type:'missing',zone:z.key,scale,mode:'ultra'});
    for(const v of reviewViews.filter(v=>!args.zones||args.zones.split(',').includes(v.zone)))for(const mode of ['map','detail','ultra'])
      if(!windows.has([v.zone,v.scale,mode].join('/')))fails.push({type:'missing',zone:v.zone,scale:v.scale,mode});
  }
  for(const p of allPanes){
    const v={zone:p.zone,scale:p.scale,mode:p.mode};
    const drawn=p.classifiedPaint;
    if (!drawn) fails.push({type:'unmeasured-classification-pairs',...v});
    else if(!Array.isArray(drawn.nameWithCoveredIcon)) fails.push({type:'unmeasured-covered-icons',...v});
    else if(drawn.iconOnly.length || drawn.nameOnly.length || drawn.invalidNames.length)
      fails.push({type:'unpaired-classification',...v,iconOnly:drawn.iconOnly,nameOnly:drawn.nameOnly,nameWithClippedIcon:drawn.nameWithClippedIcon,nameWithCoveredIcon:drawn.nameWithCoveredIcon,nameWithoutIcon:drawn.nameWithoutIcon,invalidNames:drawn.invalidNames});
    if(p.eligible>0&&!p.destinations)fails.push({type:'blank',...v});
    if(Object.values(p.tagCounts).reduce((n,count)=>n+count,0)!==p.allNamed)fails.push({type:'label-total',...v});
    if(p.canvas.join('/')!=='1345/794')fails.push({type:'canvas',...v,canvas:p.canvas});
    const pitch=p.quota?.pitch;
    if(!p.quota||p.quota.bad.length||!Number.isInteger(Math.log2(pitch))||pitches.has(p.scale)&&pitches.get(p.scale)!==pitch)fails.push({type:'quota',...v});
    else pitches.set(p.scale,pitch);
  }
  if(pitches.get(1.6)<pitches.get(2.9))fails.push({type:'quota',reason:'world cells grew while zooming in'});
  const inheritance=[];
  for(const stage of allPanes.filter(p=>p.mode!=='ultra')){
    const next=stage.mode==='map'?'detail':'ultra';
    const selection=allPanes.find(p=>p.mode===next&&p.zone===stage.zone&&p.scale===stage.scale);
    if(!selection)continue;
    const ids=new Set(selection.shown), lost=stage.shown.filter(id=>!ids.has(id));
    const previous=new Set(stage.shown),added=selection.shown.filter(id=>!previous.has(id));
    inheritance.push({zone:stage.zone,scale:stage.scale,from:stage.mode,to:next,stage:stage.shown.length,kept:stage.shown.length-lost.length,added,lost});
    if(lost.length)fails.push({type:'stage-inheritance',zone:stage.zone,scale:stage.scale,lost});
    if(!added.length && current.extraPanes)fails.push({type:'no-layer-gain',zone:stage.zone,scale:stage.scale,from:stage.mode,to:next,supply:selection.quota?.supply});
  }
  const city=[];
  for(const p of current.panes.filter(row=>zones.find(z=>z.key===row.zone)?.city)){
    const q=old?.panes.find(v=>v.zone===p.zone&&v.scale===p.scale&&v.mode===p.mode);
    if(!q){fails.push({type:'missing-baseline',zone:p.zone,scale:p.scale,mode:p.mode});continue;}
    const cap=q.allNamed+Math.max(4,Math.ceil(q.allNamed*.2));
    city.push({zone:p.zone,scale:p.scale,mode:p.mode,was:q.allNamed,now:p.allNamed,cap,delta:p.allNamed-q.allNamed,
      percentage:Math.round((p.allNamed-q.allNamed)*1000/q.allNamed)/10,wasDest:q.destinations,nowDest:p.destinations});
    if(p.allNamed>cap)fails.push({type:'city-density',zone:p.zone,scale:p.scale,mode:p.mode,was:q.allNamed,now:p.allNamed,cap});
  }
  const full={schema:3,viewport:[1360,850],catalog:current.source,oldSource:old?.sourceRef || BASE,currentModules:current.modules,readRows:current.readRows,introRows:current.introRows,marks:current.marks,centers:current.centers,
    panes:current.panes,extraPanes:current.extraPanes??null,city,cityOld:old?.panes,inheritance,ids:{...old?.names,...current.names},failures:fails};
  fs.writeFileSync(path.join(OUT,'全域郊县盲测.json'),JSON.stringify(full));
  const text=['# 首都圈郊县目的地盲测','','浏览器窗口 1360 × 850，首都圈地图展开。每个镜头的中心取正式站点投影，两个站点的镜头取两站坐标中点。各方向使用相同的 1.6 和 2.9 倍、舞台与选材两档。','',
    '从真实 8964 读取首都圈资料包 '+current.source+'。完整扫描 '+current.readRows+' 条轻量目录记录，其中 '+current.introRows+' 条有一句话。实际会话给出 '+current.marks.body+' 个独立正文、'+current.marks.star+' 个收藏编号。各窗只计有坐标、属于本窗的非车站和非片区地点。公共锚点按正式分类与显示类型识别。不同分类可以重叠。选材另计正式目录一句话。','',
    '目的地须在最终画布同一帧内画出完整分类图标和对应名称。站环、微点、聚合数字、片区水印和菜单条目均不计。各格为“底库重点候选／实际绘出的所有目的地”。底库重点候选统计用户要求的四类和含稿星的具名母体。图上也可容纳其他达到展示条件的正式地点。分项例证、实绘编号、显示简称和原站坐标见同目录 JSON。','',
    '| 方向 | 1.6 舞台 | 1.6 选材 | 2.9 舞台 | 2.9 选材 |','|---|---:|---:|---:|---:|'];
  for(const z of zones){const rows=current.panes.filter(v=>v.zone===z.key);if(rows.length)text.push('| '+z.name+' | '+rows.map(v=>v.eligible+'／'+v.destinations).join(' | ')+' |')}
  text.push('','## 底库候选分项','','同一中心和倍率下，两档共享相同的底库候选。下表按视口去重列出，保留每一类的原始数。一句话可以同时属于正文或收藏。','',
    '| 方向 | 倍率 | 独立正文 | 收藏 | 公共锚点 | 一句话 | 含稿星的具名母体 |','|---|---:|---:|---:|---:|---:|---:|');
  for(const p of current.panes.filter(p=>p.mode==='map'))text.push('| '+[zones.find(z=>z.key===p.zone).name,p.scale,...categories.map(k=>p.counts[k])].join(' | ')+' |');
  text.push('','## 都心与原版本对照','','同中心同窗比较实际画出的全部地名，包括站名、线路文字与片区水印。事先规定的上限为原数加上 4 或原数的 20% 向上取整，取二者较大值。','',
    '| 都心 | 倍率 | 档 | 原地名 | 现地名 | 增减 | 变幅 | 上限 | 完整目的地（原／现） |','|---|---:|---|---:|---:|---:|---:|---:|---:|');
  for(const c of city)text.push('| '+[zones.find(v=>v.key===c.zone).name,c.scale,title[c.mode],c.was,c.now,c.delta,c.percentage+'%',c.cap,c.wasDest+'／'+c.nowDest].join(' | ')+' |');
  const cells=allPanes.map(p=>p.quota).filter(Boolean);
  const paired=allPanes.filter(p=>p.classifiedPaint);
  const total=key=>paired.reduce((sum,p)=>sum+(p.classifiedPaint[key]?.length||0),0);
  text.push('','## 分类圆标与地名分别计数','',
    '完整分类圆在实际绘制圆标时记录，完整地名在实际绘制文字时独立记录。车站、片区、微点、楼内扇叶和搜索编号均不计。仅有楼内数量的字符串不算地名。',
    '','已独立记录 '+paired.length+' 窗。'+(paired.length?'有完整圆而无有效名称 '+total('iconOnly')+' 次，有完整名称而圆标跨过画布边缘 '+total('nameWithClippedIcon')+' 次，有名称但圆标被控件覆盖 '+total('nameWithCoveredIcon')+' 次，有完整名称而未绘圆标 '+total('nameWithoutIcon')+' 次，空白或仅数量的地名 '+total('invalidNames')+' 次。':'')+
    (paired.length<allPanes.length?'其余 '+(allPanes.length-paired.length)+' 窗的旧记录仅保留交集，单边差集未知。':''));
  text.push('','## 切档后新增和保留的完整地点','','| 镜头 | 倍率 | 切换 | 原有 | 保留 | 新增 | 退出 |','|---|---:|---|---:|---:|---:|---:|');
  for(const h of inheritance){
    const name=zones.find(z=>z.key===h.zone)?.name || (h.zone==='city25'?'南青山至银座':'六本木至日本桥');
    text.push('| '+[name,h.scale,title[h.from]+' → '+title[h.to],h.stage,h.kept,h.added.length,h.lost.length].join(' | ')+' |');
  }
  for(const gap of fails.filter(x=>x.type==='no-layer-gain'))text.push('',
    gap.zone+' '+gap.scale+' 倍，'+title[gap.from]+' → '+title[gap.to]+' 新增 0。各档窗内可供给数及按格实测的排位或碰撞原因见 JSON。');
  text.push('','## 自动断言','','本轮实测 '+allPanes.length+' 个窗口，含 '+current.panes.length+' 个原对照窗口和 '+(current.extraPanes?.length||0)+' 个排摸及指定镜头。原版另测 '+(old?.panes.length||0)+' 个都心窗口。有候选而目的地留白 '+fails.filter(x=>x.type==='blank').length+' 窗。都心地名超过上限 '+fails.filter(x=>x.type==='city-density').length+' 窗。',
    '','每个视口按同一世界原点和实际倍率重算格子，逐个反查实绘目的地的名额。舞台每个子格最多 2 槽，选材含舞台最多 4 槽。每四个相邻子格共用父格，舞台和选材上限分别为 4 槽与 8 槽。已有主枢纽在每个子格占 1 槽，在同一父格最多计 2 槽。实际取得配额数据 '+cells.length+' 窗，配额断言异常 '+fails.filter(x=>x.type==='quota').length+' 窗。',
    '','同中心、同倍率逐个比对相邻档的完整分类圆与名称。共核对 '+inheritance.length+' 对窗口，前一档合计 '+inheritance.reduce((n,p)=>n+p.stage,0)+' 次展示，后一档保留 '+inheritance.reduce((n,p)=>n+p.kept,0)+' 次、新增 '+inheritance.reduce((n,p)=>n+p.added.length,0)+' 次，丢失 '+inheritance.reduce((n,p)=>n+p.lost.length,0)+' 次。');
  const inspected=(current.extraPanes || []).filter(p=>p.mode==='ultra' && (p.zone==='city25' || p.zone==='city45' || p.zone==='ginza' && p.scale===2.5));
  if(inspected.length) {
    text.push('','## 指定镜头的购物袋与 EXPO 圆标','','坐标从地图画布左上角起算。这是三个排摸镜头中两种实际绘出图标的完整清单。用圆心和文字框可逐一核对国会议事堂、神田、竹下通、表参道、涩谷、六本木、东京巨蛋城和东云附近的标记。','',
      '| 镜头 | 分类图标 | 圆心 | 实际显示的名称 | 文字框（左、上、右、下） | 地点编号 |','|---|---|---|---|---|---|');
    for(const p of inspected)for(const id of p.classifiedPaint?.icons || []) {
      const v=p.classifiedPaint.locations[id];
      if(!v?.label || !['mall_dept','expo_mice'].includes(v.icon))continue;
      const shot=p.zone==='city25'?'都心 2.5':p.zone==='city45'?'都心 4.5':'银座 2.5';
      text.push('| '+[shot,v.icon==='expo_mice'?'EXPO':'购物袋',v.circle.slice(0,2).join('，'),v.text.replaceAll('|','\\|'),v.label.join('，'),id].join(' | ')+' |');
    }
  }
  fs.writeFileSync(path.join(OUT,'全域郊县盲测.md'),text.join('\n')+'\n');
  return fails;
}
module.exports={hasPlaceName,classifyPaint,instruments,observeQuota,auditCells};
if(require.main===module)(async()=>{
  fs.mkdirSync(OUT,{recursive:true});
  if(args.recheck){
    const saved=JSON.parse(fs.readFileSync(args.recheck,'utf8'));
    const current={...saved,source:saved.catalog,modules:saved.currentModules,names:saved.ids};
    const failures=report(current,{panes:saved.cityOld||[],names:saved.ids,sourceRef:saved.oldSource});
    if(failures.length){console.error(JSON.stringify(failures));process.exitCode=1;}
    return;
  }
  const pack=loadPack(findState());let current,old;
  pack.canonicalType=(await import(pathToFileURL(path.join(ROOT,'src/place-taxonomy-v3.js')).href)).resolveCanonicalTypeId;
  if(args.phase!=='current'){old=await measure('old',pack);if(args.phase==='old'){fs.writeFileSync(path.join(OUT,'old.json'),JSON.stringify(old));return;}}
  if(args.phase!=='old')current=await measure('current',pack);
  if(args.baseline){
    const saved=JSON.parse(fs.readFileSync(args.baseline,'utf8'));
    old={panes:saved.panes.filter(row=>zones.find(z=>z.key===row.zone)?.city),names:saved.ids || saved.names,sourceRef:args['baseline-ref'] || BASE};
  }
  const failures=report(current,old);
  if(failures.length){console.error(JSON.stringify(failures));process.exitCode=1;}
})().catch(e=>{console.error(e);process.exitCode=2});
