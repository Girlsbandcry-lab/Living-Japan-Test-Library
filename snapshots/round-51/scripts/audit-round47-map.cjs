// Usage: node scripts/audit-round47-map.cjs <pack-directory> <output> <desktop|portrait|mobile> <day|night> [tokyo|id] [full|split]
// Summarize seven matching browser reports: node scripts/audit-round47-map.cjs --summarize <output>
// Uses the 8964 installation; each browser context has its own unsaved profile and reads a fixed pack.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {startHostGate} = require('./host-readonly-gate.cjs');
const {candidatePackFixture} = require('./audit-round48-host.cjs');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || path.join(process.env.USERPROFILE,
  '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const [packDir, out, layout, theme, scenario = 'tokyo', surface = 'full'] = process.argv.slice(2);
assert.ok(['full','split'].includes(surface));
if(surface==='split') assert.equal(layout,'desktop');
const sizes = {desktop:[1360,850], portrait:[760,1000], mobile:[360,844]};
const [width,height] = sizes[layout] || [];
const scales = [.45,.85,1.6,2.9,4,5.2,9.5];
const origin = 'http://127.0.0.1:8964';
const excluded = ['00OP1','05AKI','05DNW','04HLC','04LPL','04LI9','02F3Z','088IH'];
const pref = layout+'-'+theme+'-'+scenario+(surface==='split'?'-split':'');
fs.mkdirSync(out,{recursive:true});

// Runs inside the browser using the official circle and badge painters. Fully opaque subpixels
// establish ink contact even if two neighbouring anti-aliased edges touch the same CSS pixel.
function measureInk(target,neighbours,paint) {
  if(!neighbours.length)return [];
  const sampling=16,side=48,pixels=side*sampling,left=Math.floor(target.x-side/2),top=Math.floor(target.y-side/2);
  function mask(mark) {
    const ctx=new OffscreenCanvas(pixels,pixels).getContext('2d',{willReadFrequently:true});
    ctx.setTransform(sampling,0,0,sampling,-left*sampling,-top*sampling);
    paint(ctx,mark);
    return ctx.getImageData(0,0,pixels,pixels).data;
  }
  const base=mask(target),contacts=[];
  for(const neighbour of neighbours){
    const other=mask(neighbour);
    let subpixels=0;
    for(let i=3;i<base.length;i+=4)if(base[i]===255&&other[i]===255)subpixels++;
    if(subpixels)contacts.push({...neighbour.info,distance:Math.hypot(target.x-neighbour.x,target.y-neighbour.y),
      targetRadius:target.paintRadius,otherRadius:neighbour.paintRadius,sampling,fullyCoveredSubpixels:subpixels,
      overlapAreaPx2:subpixels/(sampling*sampling)});
  }
  return contacts;
}

function observeQuota(source) {
  const start='const inherited = new Set(), selectedParents = new Set(), placed = new Map();';
  const probe='const key = keyOf(row, pitch), parent = keyOf(row, 2 * pitch);';
  for(const marker of [start,probe])assert.equal(source.split(marker).length,2,'须能逐帧读取真实父格名额');
  return source.replace(start,start+`
    const parentEvidence=window.__round47ParentQuota=new Map();
    const candidateById=new Map(candidates.map(c=>[c.id,c]));
  `).replace(probe,probe+`
    if(row.retainedLayer && row.rank>=500 && layer>=3 && quotas[layer]>=4 && parentCounts.get(parent)?.[layer]>=2*quotas[layer]){
      const winners=[];
      for(const [id,winningLayer] of placed){
        const winner=candidateById.get(id);
        if(winningLayer<=layer && winner && keyOf(winner,2*pitch)===parent)
          winners.push({id,name:winner.name,rank:winner.rank,layer:winningLayer,world:[winner.x,winner.y]});
      }
      parentEvidence.set(row.id,{parent,key,pitch,layer,retainedLayer:row.retainedLayer,quota:quotas[layer],
        parentUsed:parentCounts.get(parent)[layer],parentCap:2*quotas[layer],winners});
    }
  `);
}

function observe(source) {
  function insert(after,addition) {
    assert.equal(source.split(after).length,2,'画布审计入口应唯一：'+after);
    source=source.replace(after,after+addition);
  }
  insert('function paintCapitalScene(mapData, points, view, visible, controls) {',`
    const draws=window.__round47Draws=[], stationInk=window.__round47Stations=[],paintedInk=[];
    const recordDraw=(kind,mark,stationRadius)=>{
      const e=mark.entity||mark.members?.[0], w=e && xy(e);
      if(!w) throw Error('实绘对象没有投影：'+(e?.id||kind));
      const expected=screen(w), actual=kind==='badge'?mark.badge:mark;
      const error=Math.hypot(actual.x-expected[0],actual.y-expected[1]);
      draws.push([e.id,kind,w[0],w[1],actual.x,actual.y,error]);
      if(kind==='icon')paintedInk.push({...mark,kind,paintRadius:iconPaintRadius(mark.radius,mark.selected),
        info:{kind,id:e.id,name:e.name||e.n,rank:quotaProfile(e)?.rank||0}});
      if(stationRadius && roleOf(e)==='station') {
        const b=kind==='station' ? mark.badge : null;
        const info={id:e.id,name:e.name||e.n,x:mark.x,y:mark.y,radius:stationRadius,kind,
          badge:b && [b.left,b.top,b.right,b.bottom],named:visibleNames.has(e.id),
          trunk:!!isTrunkStation(e),emphasized:!!emphasizedStation(e),star:!!starOf(e),prose:!!contentMarkOf(e)};
        stationInk.push(info);
        paintedInk.push({...mark,badge:b,kind,paintRadius:stationRadius,
          info:{...info,protected:kind==='station'||info.named||info.trunk||info.emphasized||info.star||info.prose}});
      }
    };
  `);
  insert('const paintRing = ring => {',"recordDraw('station',ring,ring.radius+(ring.selected?1:.75));");
  insert('const paintIcon = icon => {',"recordDraw('icon',icon);");
  insert('const paintMicroDot = (dot,secondaryRing) => {',"recordDraw('dot',dot,secondaryRing?1.9:1.4);");
  insert('for (const marker of compactMarks) {',"recordDraw('badge',marker);");
  insert('const visibleNames = new Set(visibleLabels.keys());',`
    const actualById=new Map([...points.map(p=>p.entity),...(visible.anchors||[])].map(e=>[e.id,e]));
    const targetInk=source=>{
      const entity=actualById.get(source.id)||source,point=screenPoint(entity),p=quotaProfile(entity);
      if(!point || !p)return null;
      const radius=quotaRadius(entity,p),group=markedGroups.get(entity.id)||neutralActive.get(entity.id);
      return {entity,kind:'icon',rank:p.rank,radius,...iconGeometry(entity,...point,radius,false,group)};
    };
    window.__round47InkContacts=entity=>{
      const target=targetInk(entity);
      if(!target || target.rank<500 || !iconFits(target.x,target.y,target))return [];
      const near=paintedInk.filter(m=>m.info.id!==entity.id && Math.hypot(m.x-target.x,m.y-target.y)<48);
      return (${measureInk.toString()})(target,near,(ctx,mark)=>{
        if(mark.kind==='icon'){
          drawCircleIcon(ctx,mark.entity,mark.x,mark.y,mark.radius,pal,mark.color||capitalPointColor(mark.entity,pal,theme));
          drawPlaceMark(ctx,mark.badge,pal);
          if(mark.number){
            const n=mark.number;roundedBox(ctx,n.left,n.top,n.right,n.bottom,6);
            ctx.fillStyle=pal.clusterBg||pal.land;ctx.fill();ctx.strokeStyle=pal.clusterBorder||pal.ink;ctx.lineWidth=1;ctx.stroke();
          }
        }else{
          ctx.beginPath();ctx.arc(mark.x,mark.y,mark.paintRadius,0,Math.PI*2);ctx.fill();
          drawPlaceMark(ctx,mark.badge,pal);
        }
      });
    };
    window.__round47Shape=e=>{
      e=actualById.get(e.id)||e;
      const world=xy(e), p=world && screen(world), profile=quotaProfile(e);
      if(!p || !profile)return null;
      const radius=quotaRadius(e,profile),group=markedGroups.get(e.id)||neutralActive.get(e.id);
      const {paintRadius,badge,number}=iconGeometry(e,p[0],p[1],radius,false,group);
      const rect=b=>b&&[b.left,b.top,b.right,b.bottom];
      return {x:p[0],y:p[1],world,rank:profile.rank,radius:paintRadius,badge:rect(badge),number:rect(number && expand(number,.5))};
    };
    window.__round47Controls=controlRects.map(r=>({left:r.left,right:r.right,top:r.top,bottom:r.bottom,id:r.id||null}));
  `);
  const marker = 'function render() {';
  insert(marker,`
    window.__map47 = {
      position: async id => xy(await catalog.resolve(id)),
      shape: async id => window.__round47Shape(await catalog.resolve(id)),
      align: (target,value) => capitalAlignedCenter(target,value,capitalViewportFrame()),
      focus: () => capitalViewportFrame(),
      view: () => ({...getView(),ready:!!paintedView && paintedView.mode===mode && paintedView.scale===scale &&
        readingView===null && pendingRefresh===null && !wheelActive && !dragPreview && !pinch && layoutActive}),
      sample: (prior=[]) => {
        const labels=new Set(labelHits.map(l=>l.entity?.id));
        const old=window.__round47Entities ||= new Map();
        const origins=Object.fromEntries(prior.map(id=>[id,old.has(id)?window.__round47Shape(old.get(id)):null]));
        const inkContacts=Object.fromEntries(prior.filter(id=>old.has(id)&&!labels.has(id)).map(id=>[id,window.__round47InkContacts(old.get(id))]));
        const parentQuota=Object.fromEntries(prior.filter(id=>window.__round47ParentQuota?.has(id)).map(id=>[id,window.__round47ParentQuota.get(id)]));
        return {center:[...center],size:[width,viewportHeight],scale,mode,theme,
          controls:window.__round47Controls,origins,inkContacts,parentQuota,draws:window.__round47Draws,stations:window.__round47Stations,
          named:capitalMarkers.filter(m=>m.named && labels.has(m.entity.id)).map(m=>{
            const e=m.entity, p=quotaProfile(e);
            old.set(e.id,e);
            return {id:e.id,name:e.name,world:xy(e),x:m.x,y:m.y,
              rank:m.quotaRank??p?.rank,layer:m.quotaLayer??p?.layer,
              star:!!favoriteOf(e),prose:identityHas(prosePlaceIds,e),written:!!bodyOf(e)};
          })};
      }
    };`);
  return source;
}

function geometry(shape,b) {
    const {x,y,radius,badge,number}=shape,[w,h]=b.size,reasons=[];
    const circleRect=(cx,cy,cr,[l,t,r,d])=>Math.hypot(cx-Math.max(l,Math.min(r,cx)),cy-Math.max(t,Math.min(d,cy)))<cr;
    const rectangles=([l,t,r,d],[L,T,R,D])=>l<R&&r>L&&t<D&&d>T;
    const inFrame=x>=0&&y>=0&&x<w&&y<h;
    const covered=b.controls.some(r=>x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom);
    if(x-radius<0||y-radius<0||x+radius>w||y+radius>h) reasons.push('circle-canvas');
    if(b.controls.some(r=>Math.hypot(x-Math.max(r.left,Math.min(r.right,x)),y-Math.max(r.top,Math.min(r.bottom,y)))<radius)) reasons.push('circle-control');
    for(const [name,part] of [['badge',badge],['number',number]]) {
      if(!part)continue;
      const [l,t,r,d]=part;
      if(l<0||t<0||r>w||d>h)reasons.push(name+'-canvas');
      if(b.controls.some(o=>l<o.right&&r>o.left&&t<o.bottom&&d>o.top))reasons.push(name+'-control');
    }
    const stationContacts=[];
    for(const station of b.stations) {
      const distance=Math.hypot(x-station.x,y-station.y),parts=[];
      if(distance<radius+station.radius)parts.push('circle-circle');
      if(station.badge && circleRect(x,y,radius,station.badge))parts.push('circle-stationBadge');
      for(const [part,rect] of [['badge',badge],['number',number]])if(rect) {
        if(circleRect(station.x,station.y,station.radius,rect))parts.push(part+'-stationCircle');
        if(station.badge && rectangles(rect,station.badge))parts.push(part+'-stationBadge');
      }
      if(parts.length)stationContacts.push({...station,distance,parts,
        protected:station.kind==='station'||station.named||station.trunk||station.emphasized||station.star||station.prose});
    }
    return {inFrame,covered,fits:reasons.length===0,reasons,shape,stationContacts};
}
function compare(a,b) {
  const named=new Set(b.named.map(m=>m.id));
  const namedById=new Map(b.named.map(m=>[m.id,m]));
  const realIcons=new Set(b.draws.filter(d=>d[1]==='icon').map(d=>d[0]));
  return a.named.filter(m=>m.rank>=300).map(m=>{
    const shape=b.origins[m.id];
    assert.ok(shape,'上一帧地点缺少当前原位几何：'+m.id);
    const q=b.parentQuota[m.id];
    const fullHigherParent=q && (m.written||m.star) && q.winners.length===q.parentCap && q.parentUsed===q.parentCap && q.winners.every(w=>{
      const icon=namedById.get(w.id);
      return realIcons.has(w.id)&&icon?.rank===w.rank&&icon.layer===w.layer&&w.layer<=q.layer&&w.rank>shape.rank &&
        icon.world.map(value=>Math.floor(value/(2*q.pitch))).join(',')===q.parent;
    }) ? q : null;
    return {id:m.id,name:m.name,rank:m.rank,named:named.has(m.id),inkContacts:b.inkContacts[m.id]||[],fullHigherParent,...geometry(shape,b)};
  });
}
function verifyProjection(view) {
  const [w,h]=view.size,[cx,cy]=view.center;
  return Math.max(0,...view.draws.map(([, ,wx,wy,x,y,error])=>
    Math.max(error,Math.hypot(x-(w/2+(wx-cx)*view.scale),y-(h/2+(wy-cy)*view.scale)))));
}

async function main() {
  const gate=await startHostGate(origin);
  let browser;
  const errs=[];let mapRuntimeSha256,quotaRuntimeSha256;
  try {
    browser=await chromium.launch({executablePath:path.join(process.env.ProgramFiles,'Google/Chrome/Application/chrome.exe'),
      headless:true,args:gate.chromeArgs});
    const c=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,isMobile:layout==='mobile',
      hasTouch:layout==='mobile',locale:'zh-CN',serviceWorkers:'block'});
    const writes=new Map([['living-japan-board-selection.json',Buffer.from(JSON.stringify({boardId:'japan'}))]]);
    const candidate=process.env.LJ_R49_CANDIDATE;
    const fixture=candidate && candidatePackFixture(packDir,['common','metro','metro-reserve']);
    const installed=JSON.parse(fixture ? fixture.registry : fs.readFileSync(path.join(packDir,'living-japan-region-packs.json')));
    assert.equal(installed.packages.metro.installed.version,fixture?'SDQ20261206.3':'SDQ20261206.1');
    await c.route('**/api/files/upload',r=>{
      const {name,data}=r.request().postDataJSON(); writes.set(name,Buffer.from(data,'base64'));
      return r.fulfill({json:{path:'/user/files/'+name}});
    });
    await c.route('**/api/settings/save',r=>r.fulfill({json:{ok:true}}));
    await c.route('**/user/files/**',r=>{
      const name=path.basename(new URL(r.request().url()).pathname);
      if(writes.has(name)) return r.fulfill({body:writes.get(name)});
      if(fixture && name==='living-japan-region-packs.json') return r.fulfill({body:fixture.registry,contentType:'application/json'});
      if(name==='living-japan-region-packs.json' || /^living-japan-pack-[0-9a-f]+\.json\.gz$/.test(name)) {
        const file=fixture ? fixture.entries.get(name) : path.join(packDir,name);
        if(file && fs.existsSync(file)) return r.fulfill({path:file});
      }
      if(/^living-japan-/.test(name)) return r.fulfill({status:404,body:''});
      return r.continue();
    });
    if (fixture) {
      const extension='/scripts/extensions/third-party/Living-Japan/';
      const allowed=new Set(['README.md','assets','data','index.js','manifest.json','src','style.css','ui']);
      await c.route(origin+extension+'**',async route=>{
        const relative=decodeURIComponent(new URL(route.request().url()).pathname).slice(extension.length);
        const parts=relative.split('/');
        if (!allowed.has(parts[0]) || parts.some(part=>!part || part==='.' || part==='..' || part.includes('\\') || part.includes(':'))) return route.abort();
        const file=path.join(candidate,...parts);
        return fs.existsSync(file) && fs.statSync(file).isFile() ? route.fulfill({path:file}) : route.fulfill({status:404,body:''});
      });
    }
    async function probe(route,file,transform) {
      if (fixture) {
        const source=fs.readFileSync(path.join(candidate,'src',file),'utf8');
        await route.fulfill({body:transform(source),contentType:'text/javascript; charset=utf-8'});
      } else {
        const reply=await route.fetch({headers:{'cache-control':'no-cache'}});
        assert.equal(reply.status(),200);
        await route.fulfill({response:reply,body:transform(await reply.text())});
      }
    }
    await c.route('**/Living-Japan/src/national-map.js*',r=>probe(r,'national-map.js',source=>{
      mapRuntimeSha256=createHash('sha256').update(source).digest('hex');
      return observe(source);
    }));
    await c.route('**/Living-Japan/src/capital-map-quota.js*',r=>probe(r,'capital-map-quota.js',source=>{
      quotaRuntimeSha256=createHash('sha256').update(source).digest('hex');
      return observeQuota(source);
    }));
    const page=await c.newPage();
    page.on('pageerror',e=>errs.push(e.message));
    page.setDefaultTimeout(20000);
    assert.equal((await (await page.goto(origin+'/__lj28_transport_check__')).json()).isolated,true);
    await page.goto(origin,{waitUntil:'domcontentloaded'});
    await page.locator('#living-japan-open').click({timeout:90000});
    const quit=page.locator('#living-japan-workflow-tour[open] [data-workflow-role-exit]');
    await quit.waitFor({state:'visible',timeout:60000});
    await quit.click();
    await page.locator('#living-japan-workflow-tour[open]').waitFor({state:'hidden'});
    await page.evaluate(async l=>{const b=await LivingJapanReady;await b.open({offerTour:false});await b.setLayout(l);},layout);
    await page.waitForFunction(()=>[...document.querySelectorAll('#living-japan-viewport iframe')].some(n=>n.offsetWidth && n.contentWindow?.LivingJapanView),null,{timeout:60000}).catch(async error=>{
      console.error(await page.locator('dialog[open],#living-japan-viewport').allInnerTexts(),errs);
      throw error;
    });
    const f=await (await page.locator('#living-japan-viewport iframe:visible').first().elementHandle()).contentFrame();
    await f.evaluate(async full=>{await LivingJapanView.ui.showPage('map');await LivingJapanView.modules.map.setFullMap(full);},surface==='full');
    const themeButton=f.locator('#themeButton:visible,button[title^="切换明暗"]:visible').first();
    if(await f.locator('body').getAttribute('data-theme')!==theme) await themeButton.click();
    const card=f.locator('[data-lj-map="collapse-card"]:visible,#dockToggle:visible').first();
    if(surface==='full' && await card.count() && await card.getAttribute('aria-expanded')==='false') await card.click();
    const camera={center:[613.5365,457.1977],scale:.45,mode:'detail'};
    await f.waitForFunction(()=>window.__map47);
    if(scenario!=='tokyo') camera.center=await f.evaluate(id=>__map47.position(id),scenario);
    camera.center=await f.evaluate(cam=>__map47.align(cam.center,cam.scale),camera);
    await f.evaluate(async cam=>{const {ui,modules}=LivingJapanView;await modules.map.suspendLayout();
      ui.state.mapView={...ui.state.mapView,...cam,selectedId:null,outlineId:null,regionCode:'metro',viewHistory:[]};
      await modules.map.activateLayout();await modules.map.render();
    },camera);
    async function settle(scale,mode) {
      await f.waitForFunction(input=>{const v=window.__map47?.view();return v?.ready && v.mode===input.mode && Math.abs(v.scale-input.scale)<.007;},
        {scale,mode},{timeout:50000});
      await f.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    }
    await settle(.45,'detail');
    const version=await page.evaluate(async()=> (await (await fetch('/scripts/extensions/third-party/Living-Japan/manifest.json')).json()).version);
    const panes=await f.evaluate(()=>{
      const box=el=>{const r=el?.getBoundingClientRect();return r?.width&&r?.height?{x:r.x,y:r.y,width:r.width,height:r.height}:null;};
      const map=[...document.querySelectorAll('.lj-map-surface canvas:not(.lj-map-group-ink)')].find(el=>el.offsetWidth);
      const work=document.querySelector('#work7'),surface=map?.closest('.lj-map-surface'),rightPanel=work?.querySelector(':scope:not(.side-off) > .side7');
      const right=box(rightPanel),mapBox=box(map);
      const rightHit=right && rightPanel.contains(document.elementFromPoint(right.x+right.width/2,right.y+right.height/2));
      const toggle=work?.querySelector('.tools7 [data-lj-map="full"]');
      return {map:mapBox,surface:box(surface),work:box(work),workClass:work?.className,right,rightHit,
        fullMapButton:toggle?{label:toggle.getAttribute('aria-label')||toggle.title||toggle.textContent.trim(),pressed:toggle.getAttribute('aria-pressed'),box:box(toggle)}:null,
        visibleMapWidth:right ? Math.min(mapBox.width,right.x-mapBox.x) : mapBox.width};
    });
    assert.ok(panes.map?.width>0);
    if(surface==='split') assert.ok(panes.fullMapButton?.box && panes.fullMapButton.pressed==='false' && panes.rightHit && panes.visibleMapWidth>0 && panes.right.width>0 &&
      Math.abs(panes.right.x+panes.right.width-panes.work.x-panes.work.width)<=2 &&
      Math.abs(panes.right.height-panes.map.height)<=2,'必须是非全图，右栏固定占据地图右侧全高 '+JSON.stringify(panes));
    assert.ok(quotaRuntimeSha256 && mapRuntimeSha256);
    const report={version,mapRuntimeSha256,quotaRuntimeSha256,region:installed.packages.metro.installed.version,layout,theme,scenario,surface,panes,viewport:{width,height},
      drawColumns:['id','kind','worldX','worldY','screenX','screenY','projectionErrorPx'],
      panel:await card.count()?await card.getAttribute('aria-expanded'):null,frames:[],transitions:[],hierarchy:[],errors:errs};
    if(layout==='desktop' && surface==='full') assert.equal(report.panel,'true','东京取景须打开地点面板');
    function save(){fs.writeFileSync(path.join(out,pref+'.json'),JSON.stringify(report,null,1)+'\n');}
    const plus=f.locator('[data-lj-map="zoom-in"]:visible').first();
    for(const scale of scales) {
      if(scale===4) {
        const rect=await f.locator('.lj-map-surface canvas:visible').first().boundingBox();
        const s=await f.evaluate(()=>__map47.sample());
        const focus=await f.evaluate(()=>__map47.focus());
        await page.mouse.move(rect.x+focus.x*rect.width/s.size[0],rect.y+focus.y*rect.height/s.size[1]);
        for(const target of [Math.sqrt(2.9*4),4]) {
          const prev=await f.evaluate(()=>__map47.view().scale);
          await page.mouse.wheel(0,-400*Math.log(target/prev));
          await f.waitForFunction(p=>Math.abs(__map47.view().scale-p)>.01,prev);
        }
      } else if(scale!==.45) await plus.click();
      await settle(scale,'detail');
      const prior=(report.frames.at(-1)?.named || []).filter(m=>m.rank>=300).map(m=>m.id);
      const snap=await f.evaluate(ids=>__map47.sample(ids),prior);
      assert.equal(snap.theme,theme);
      assert.ok(snap.named.length,'画布必须有可点击且带名称的实际地点');
      assert.ok(snap.draws.length,'必须捕捉到画布绘制的真实标记');
      snap.maxErrorPx=verifyProjection(snap);
      const actualIcons=new Set(snap.draws.filter(d=>d[1]==='icon').map(d=>d[0]));
      assert.ok(snap.named.every(m=>!(m.rank>=300)||actualIcons.has(m.id)),'带名重点地点需有实际绘出的圆标');
      if(layout==='mobile' && theme==='day' && scenario==='tokyo' && scale===9.5) {
        const id='04G4C',shape=await f.evaluate(id=>__map47.shape(id),id);
        snap.edgeCase={id,name:'筑地市场',...geometry(shape,snap),draws:snap.draws.filter(d=>d[0]===id),named:snap.named.some(m=>m.id===id)};
      }
      if(report.frames.length) report.transitions.push(compare(report.frames.at(-1),snap));
      if(scenario!=='tokyo') {
        const world=await f.evaluate(id=>__map47.position(id),scenario);
        const pixel=[snap.size[0]/2+(world[0]-snap.center[0])*snap.scale,snap.size[1]/2+(world[1]-snap.center[1])*snap.scale];
        const focus=await f.evaluate(()=>__map47.focus());
        snap.focused={id:scenario,world,pixel,usableCenter:[focus.x,focus.y],drawn:snap.named.find(m=>m.id===scenario)||null};
      }
      report.frames.push(snap);save();
      if(layout==='desktop' && theme==='day' && scenario==='tokyo' && surface==='split') {
        if (!fixture) await page.screenshot({path:path.join(out,'东京选材-'+scale+'x.png')});
      }
    }
    async function chooseMode(mode,scale) {
      const modeButton=f.locator('[data-map-mode="'+mode+'"]:visible').first();
      if(await modeButton.count()) await modeButton.click();
      else {
        const cycle=f.locator('[data-lj-map="mode-cycle"]:visible,[data-map-mode-cycle]:visible').first();
        for(let i=0;i<4 && (await f.evaluate(()=>__map47.view().mode))!==mode;i++) await cycle.click();
      }
      await settle(scale,mode);
    }
    report.inheritance=[[],[]];
    for(const cam of scenario==='tokyo'?[...report.frames].reverse():[]) {
      if(cam!==report.frames.at(-1)) {
        await f.evaluate(async ({center,scale})=>{const {ui,modules}=LivingJapanView;await modules.map.suspendLayout();
          ui.state.mapView={...ui.state.mapView,mode:'map',center,scale,regionCode:'metro',selectedId:null,outlineId:null};
          await modules.map.activateLayout();await modules.map.render();
        },cam);
      }
      const layers=[];
      for(const mode of ['map','detail','ultra']) {
        await chooseMode(mode,cam.scale);
        const view=await f.evaluate(()=>__map47.sample());
        assert.ok(Math.hypot(view.center[0]-cam.center[0],view.center[1]-cam.center[1])<.02,'切档必须保持同一镜头');
        const maxErrorPx=verifyProjection(view);
        (report.modeProjection ||= []).push({scale:view.scale,mode,center:view.center,size:view.size,
          drawn:view.draws.length,maxErrorPx,draws:view.draws});
        layers.push(view.named.filter(m=>m.rank!=null).map(m=>m.id));
      }
      report.hierarchy.push({scale:cam.scale,center:cam.center,stage:layers[0],selection:layers[1],survey:layers[2]});
      for(let i=0;i<2;i++) report.inheritance[i].push(...layers[i].filter(id=>!layers[i+1].includes(id)).map(id=>[cam.scale,id]));
      save();
    }
    report.illegal=report.frames.flatMap(s=>s.named.filter(m=>excluded.includes(m.id)).map(m=>[s.scale,m.name]));
    report.lost=report.transitions.map((rows,i)=>({scale:scales[i+1],items:rows.filter(m=>m.fits && !m.named)}));
    report.physicalExits=report.transitions.map((rows,i)=>({scale:scales[i+1],items:rows.filter(m=>!m.fits && !m.named).map(({id,name,rank,reasons})=>({id,name,rank,reasons}))}));
    report.retention=report.transitions.map((rows,i)=>{
      const core=rows.filter(m=>m.rank>=500),clear=core.filter(m=>m.fits);
      const blocked=clear.filter(m=>!m.named).map(m=>({id:m.id,name:m.name,rank:m.rank,
        contacts:m.inkContacts.filter(c=>c.protected || c.kind==='icon'&&c.rank>m.rank)})).filter(m=>m.contacts.length);
      const afterInk=clear.filter(m=>!m.named&&!blocked.some(b=>b.id===m.id));
      const higherParents=afterInk.filter(m=>m.fullHigherParent).map(m=>({id:m.id,name:m.name,rank:m.rank,...m.fullHigherParent}));
      return {scale:scales[i+1],previous:core.length,viewportExits:core.length-clear.length,clear:clear.length,
        verifiedInkExits:blocked,fullHigherParents:higherParents,eligible:clear.length-blocked.length-higherParents.length,named:clear.filter(m=>m.named).length,
        missing:afterInk.filter(m=>!m.fullHigherParent).map(m=>({id:m.id,name:m.name}))};
    });
    save();console.log(JSON.stringify({viewport:pref,marks:report.frames.map(s=>s.named.length),lost:report.lost.map(x=>x.items.length),inheritance:report.inheritance.map(x=>x.length),illegal:report.illegal.length,errors:errs}));
    if(version==='20261206.2' || fixture) {
      assert.ok([...report.frames,...(report.modeProjection||[])].every(r=>Number.isFinite(r.maxErrorPx)&&r.maxErrorPx<=.01),'圆标绘制位置偏离真实投影超过0.01像素');
      assert.deepEqual(report.illegal,[],'禁入行业出现在选材地图');
      assert.deepEqual(report.inheritance,[[],[]],'同一视野从舞台到选材再到全览应保留已画地点');
      assert.deepEqual(errs,[],'酒馆页面发生未捕获的异常');
      const lostCore=report.retention.flatMap(f=>f.missing.map(m=>[f.scale,m.id,m.name]));
      assert.deepEqual(lostCore,[],'放大后仍在可见地图中的有稿收藏地标必须保留');
    }
  } finally {await browser?.close();await gate.close();}
}
function summarize(directory) {
  const names=['desktop-day-tokyo-split',...Object.keys(sizes).flatMap(layout=>['day','night'].map(theme=>layout+'-'+theme+'-tokyo'))];
  const reports=names.map(name=>JSON.parse(fs.readFileSync(path.join(directory,name+'.json'),'utf8')));
  const {version,region,mapRuntimeSha256,quotaRuntimeSha256}=reports[0];
  assert.ok(mapRuntimeSha256 && quotaRuntimeSha256 && reports.every(r=>r.mapRuntimeSha256===mapRuntimeSha256 &&
    r.quotaRuntimeSha256===quotaRuntimeSha256 && r.version===version && r.region===region &&
    r.retention?.length===6 && r.modeProjection?.length===21 && r.frames.length===7),'七组须来自同一完整版本');
  const groups=reports.map((report,index)=>{
    const steps=report.transitions.map((rows,i)=>{
      const exits=rows.filter(m=>!m.fits&&!m.named);
      const reasons={};
      for(const mark of exits)for(const reason of mark.reasons)reasons[reason]=(reasons[reason]||0)+1;
      const clipped=exits.filter(m=>m.inFrame&&!m.covered);
      const hard=report.retention[i].verifiedInkExits;
      return {scale:scales[i+1],physicalExits:exits.length,centerOutside:exits.filter(m=>!m.inFrame).length,
        centerUnderControl:exits.filter(m=>m.inFrame&&m.covered).length,
        centerClearButInkClipped:clipped.length,reasons,examples:clipped.slice(0,2).map(({id,name,rank,shape,reasons})=>({id,name,rank,shape,reasons})),
        eligibleStrong:report.retention[i].eligible,namedStrong:report.retention[i].named,
        verifiedInkExits:hard,fullHigherParents:report.retention[i].fullHigherParents,missing:report.retention[i].missing};
    });
    return {report:names[index]+'.json',viewport:report.viewport,map:report.panes.map,visibleMapWidth:report.panes.visibleMapWidth,
      splitPanel:report.panes.right,draws:report.frames.reduce((n,f)=>n+f.draws.length,0),
      modeDraws:report.modeProjection.reduce((n,f)=>n+f.drawn,0),maxErrorPx:Math.max(...[...report.frames,...report.modeProjection].map(f=>f.maxErrorPx)),steps};
  });
  const edgeCase=reports.find(r=>r.layout==='mobile'&&r.theme==='day').frames.at(-1).edgeCase;
  assert.equal(edgeCase.id,'04G4C');
  const evidence={version,region,mapRuntimeSha256,quotaRuntimeSha256,host:origin,unit:'地图画布 CSS 像素',
    method:'每组以隔离个人存档开启真实酒馆。依次操作七个倍率，逐个读取实际绘出的标记，用世界坐标、镜头中心、倍率和画布尺寸独立复算圆心。先按原位圆与徽章判断画布及控件可见范围，再用正式画笔分别重绘未留存地标和附近实绘点位。每个 CSS 像素细分为 16×16 个子像素，只有双方完全覆盖的同一个子像素计入相交面积。受保护车站或更高分地标须有实测相交面积才能计作容量退场。',
    note:'同一个地点可能同时越过画布、碰到面板，或有多种图形受遮挡。原始明细包含每个地点。此处的边缘示例选取圆心尚露出、完整标记已受遮挡的地点。',
    parentRule:'第三层起、子格常规名额至少四个时，只有在上帧强地点竞争时父格已满，而且每个名额都能对应本帧严格更高分的实绘具名地点，才能计作父格退场。明细列出全部胜出地点、分数、层与世界坐标。',
    screenshots:{source:names[0]+'.json',mapWidths:[reports[0].panes.map.width,reports[0].panes.visibleMapWidth],
      files:scales.map(s=>'东京选材-'+s+'x.png')},
    previousCase:{layout:'mobile',theme:'day',scale:9.5,...edgeCase},groups};
  fs.writeFileSync(path.join(directory,'贴边地标点击.json'),JSON.stringify(evidence,null,1)+'\n');
}
if(packDir==='--summarize') summarize(out);
else main().catch(e=>{console.error(e);process.exitCode=1;});
