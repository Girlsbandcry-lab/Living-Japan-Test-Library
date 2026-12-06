// Run against an isolated 8964 session. Geometry, selection and catalog reads are observers.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const [layout='desktop', folder, ...options] = process.argv.slice(2);
const out = path.resolve(folder || 'docs/轮次交接/assets/round29');
process.argv = [process.execPath,path.resolve('scripts/audit-capital-paint.cjs'),'after',out,'--matrix='+layout,'--map-members','--round29-matrix'];
process.env.LJ_PAINT_BASELINE_REF ||= '9854e2e';
const probe = require('./capital-member-picks.cjs'), original = probe.instrument;
probe.instrument = source => original(source).replace('window.__memberXY=', `window.__relations29=async (id,kind)=>{const row=await catalog.resolve(id);
  const call=(offset)=>{const options={offset,limit:100,mapChildren:true,favoriteIds:[...favoritePlaceIds]};return kind==='children'?catalog.browsePage(catalog.browseEntryId?.(row)||id,options):catalog.relatedPage(row,options);};
  const first=await call(0);let items=[...first.items];while(items.length<first.total){const next=await call(items.length);if(!next.items.length)break;items.push(...next.items);}
  return {name:row.name,total:first.total,items:items.map(r=>({id:r.id,name:r.name,count:r.childCount||0}))};};window.__facilityHit29=(x,y)=>hit([x,y])?.id;window.__memberXY=`);
const hash = ids => crypto.createHash('sha256').update(ids.slice().sort().join('|')).digest('hex').slice(0,16);
if(options.includes('--plain-cases')){
  const base=probe.instrument;
  probe.instrument=source=>base(source).replace('window.__memberXY=',`window.__plainTargets=()=>{
    const rows=[],r=canvas.getBoundingClientRect();
    function add(entity,x,y,source,extra={}) {
      if(!entity || !Number.isFinite(x) || !Number.isFinite(y))return;
      if(document.elementFromPoint(r.left+x*r.width/width,r.top+y*r.width/width)!==canvas)return;
      const target=hit([x,y]),pin=target?.searchVisual;
      if((source==='pin'?pin?.entity?.id:target?.id)!==entity.id)return;
      rows.push({id:entity.id,name:entity.name||entity.n,kind:entity.kind,type:entity.type,count:countedAnchors[entity.id]??entity.childCount??null,source,x,y,rx:x/width,ry:y*r.width/(width*r.height),...extra});
    }
    for(const pin of searchHits)if(pin.kind==='pin')add(pin.entity,pin.x,pin.y,'pin');
    for(const marker of capitalMarkers)add(marker.entity,marker.x,marker.y,marker.standalone?'mini':'circle',{favorite:!!favoriteOf(marker.entity),written:!!bodyOf(marker.entity)});
    for(const label of labelHits)add(label.entity,(label.left+label.right)/2,(label.top+label.bottom)/2,'text');
    return rows;
  };window.__memberXY=`);
}

async function inspectBuildingClick({page,f,aim,setFull,modules}){
  const extra=options.includes('--plain-cases'),plain=options.includes('--plain-search')||extra;
  const building='08YXG',prior='064DS',queryText='三鹰',cases=[];
  const mobile=layout==='mobile', desktop=layout==='desktop';
  const query=f.locator('[data-map-query]:visible').first();
  const results=f.locator('[data-map-results]:visible').first();
  const click=node=>node[mobile?'tap':'click']({timeout:6500});
  const mapCanvas=f.locator('.lj-map-surface canvas:visible').first();
  async function point(){
    const t=await f.evaluate(id=>{const canvas=document.querySelector('.lj-map-surface canvas');
      const data=__memberMap(),p=data.markers.find(m=>m.id===id);if(!p)return null;
      const r=canvas.getBoundingClientRect(),x=p.x/data.w*r.width,y=p.y/data.w*r.width;
      const top=document.elementFromPoint(r.left+x,r.top+y);return {rx:x/r.width,ry:y/r.height,covered:top!==canvas,tag:top?.className||top?.tagName,hit:__facilityHit29(p.x,p.y)};
    },building);
    assert.ok(t&&!t.covered && t.hit===building,'母楼圆标不在可点画布 '+JSON.stringify(t));
    const box=await mapCanvas.boundingBox(),x=box.x+box.width*t.rx,y=box.y+box.height*t.ry;
    await(mobile?page.touchscreen.tap(x,y):page.mouse.click(x,y));
  }
  async function readSearch(){
    const val=await query.inputValue();if(!await results.isVisible())return {val};
    return results.evaluate((el,val)=>({val,page:el.querySelector('[data-page-menu]')?.textContent,cursor:JSON.parse(el.dataset.searchAudit).queryId,scrollKey:el.dataset.scrollKey,scroll:el.querySelector('[data-map-search-list]')?.scrollTop,
      ids:[...el.querySelectorAll('[data-map-search-row]')].map(n=>n.dataset.mapSearchRow)}),val);
  }
  const snapshot=()=>f.evaluate(()=>{const visible=n=>n.getClientRects().length && getComputedStyle(n).visibility==='visible';
    const rows=sel=>[...document.querySelectorAll(sel)].filter(visible).map(n=>n.textContent.trim()).filter(Boolean);
    return {selected:LivingJapanView.ui.state.selectedId,canvas:__memberMap().view.selectedId,kind:document.querySelector('.lj-map-pick-list')?.dataset.kind||null,
      popup:rows('.lj-map-pick-title'),inline:rows('.lj-related-toolbar b'),titles:rows('[data-map-title]'),query:document.querySelector('[data-map-query]:not([hidden])')?.value};});
  const plans=extra ? [
    {full:false,kind:'facility',scale:9.5},{full:false,kind:'facility',scale:18},{full:true,kind:'facility',scale:35},
    {full:true,kind:'facility',mode:'map',scale:155},
    {full:false,kind:'zero',scale:155,center:'048MH'},{full:true,kind:'ordinary',scale:72,center:'04DV7'},
    {full:false,kind:'station',scale:9.5,center:'04DV7'},{full:true,kind:'mini',scale:1,center:'04DV7'},
    {full:false,kind:'pin',scale:72},{full:false,kind:'cancel',scale:18,center:'08YXG'}
  ] : [{full:false},{full:true}];
  const only=options.find(a=>a.startsWith('--only='))?.split('=')[1].split(',');
  for(const spec of plans.filter(x=>!only||only.includes(x.kind))){
    const {full}=spec;
    await setFull(full);
    const scene={...spec};cases.push(scene);
    try{
      if(await query.inputValue())await query.fill('');
      await click(f.locator('[data-map-favorite="0"]:visible').first());
      await f.waitForFunction(id=>LivingJapanView.ui.state.selectedId===id,prior);
      const center=await f.evaluate(id=>__memberXY(id),spec.center||building);
      await aim({center,mode:spec.mode||'ultra',scale:spec.scale||(plain?72:155),viewHistory:[]});
      await query.fill(queryText);
      const next=results.locator('[data-page-step="1"]');
      await next.waitFor({timeout:35000});
      await click(next);await f.waitForFunction(()=>[...document.querySelectorAll('[data-map-results]')].some(el=>el.offsetWidth&&el.querySelector('[data-page-menu]')?.textContent.startsWith('2 /')));
      const list=results.locator('[data-map-search-list]'), box=await list.boundingBox();
      await page.mouse.move(box.x+box.width*.6,box.y+box.height*.5);await page.mouse.wheel(0,178);
      await f.waitForFunction(()=>[...document.querySelectorAll('[data-map-search-list]')].some(n=>n.offsetWidth&&n.scrollTop>0),null,{timeout:3500});
      if(spec.kind==='pin'){
        const pageState=await readSearch(),mid=await f.evaluate(ids=>Promise.all(ids.map(__memberXY)).then(a=>a.find(Boolean)),pageState.ids);
        await aim({center:mid,mode:'ultra',scale:spec.scale,viewHistory:[]});
        if(!await results.isVisible())await click(query);
        await results.locator('[data-map-search-row]').first().waitFor({timeout:20000});
      }
      scene.before=await readSearch();assert.ok(scene.before.ids.length);
      if(spec.kind==='cancel'){
        const toggle=f.locator('[data-mode-cycle]:visible').first();
        if(await f.evaluate(()=>document.body.dataset.interfaceMode==='simple'))await click(toggle);
        await f.evaluate(async id=>{const ui=LivingJapanView.ui;await ui.openReader(await ui.bridge.catalog.resolve(id),null,true);},prior);
        const draft=f.locator('.lj-reader-overlay textarea.text-editor:visible');await draft.fill('尚未保存的隔离测试文字',{timeout:6000});
      }
      let expected=building;
      if(extra){
        const candidates=await f.evaluate(()=>__plainTargets()), byDistance=(a,b)=>Math.hypot(a.rx-.5,a.ry-.5)-Math.hypot(b.rx-.5,b.ry-.5);
        const filter={facility:r=>r.kind==='facility'&&r.count>0,zero:r=>r.kind==='facility'&&(r.count===0||r.id===spec.center),ordinary:r=>r.kind==='poi'&&r.source==='circle',station:r=>r.kind==='station'||r.type==='车站',mini:r=>r.source==='mini',pin:r=>r.source==='pin',cancel:r=>r.kind==='facility'&&r.count>0};
        const pick=candidates.filter(r=>r.id!==prior&&filter[spec.kind](r)).sort(byDistance)[0];
        if(!pick)throw Error('无遮挡画布未找到'+spec.kind+'；实绘样例 '+JSON.stringify(candidates.slice(0,5)));
        scene.target=pick;expected=pick.id;
        if(spec.kind==='zero'){
          const official=await f.evaluate(id=>__relations29(id,'children'),pick.id);assert.equal(official.total,0);scene.confirmedChildren=official.total;
        }
        const rect=await mapCanvas.boundingBox(),x=rect.x+rect.width*pick.rx,y=rect.y+rect.height*pick.ry;
        await(mobile?page.touchscreen.tap(x,y):page.mouse.click(x,y));
      }else await point();
      if(spec.kind==='cancel'){
        await click(f.getByRole('button',{name:'继续编辑',exact:true}));
        assert.equal(await f.locator('.lj-reader-overlay textarea.text-editor:visible').inputValue(),'尚未保存的隔离测试文字');
        scene.readerRetained=true;expected=prior;
      }
      await page.waitForTimeout(650);
      scene.first=await snapshot();
      if(plain){
        assert.equal(scene.first.selected,expected);assert.equal(scene.first.canvas,expected);assert.equal(scene.first.kind,null);
        assert.equal(scene.first.query,queryText,'地图非编号圆标不应清空原搜索');
        if(['pin','cancel'].includes(spec.kind))assert.equal(await results.isVisible(),true,'编号点与取消操作保留原搜索可见');
        else if(full)await click(query);else await click(f.locator('[data-lj-map="resume-search"]:visible').first());
        await results.waitFor({timeout:5000});await page.waitForTimeout(180);scene.returned=await readSearch();
        assert.deepEqual(scene.returned,scene.before,'原查询、页、完整ID和滚动须一并恢复');
        scene.pass=true;
      }else{
      if(full){
        const popup=f.locator('.lj-map-pick-list[data-kind=facility]:visible');await popup.waitFor({timeout:7000});
        await click(popup.locator('.lj-map-pick-close'));
      }
      await page.waitForTimeout(450);await point();await page.waitForTimeout(500);scene.second=await snapshot();
      if(full){await click(f.locator('.lj-map-pick-list:visible .lj-map-pick-close').first());await click(query);}
      else await click(f.locator('[data-lj-map="resume-search"]:visible').first());
      await results.waitFor({timeout:5000});await page.waitForTimeout(180);scene.returned=await readSearch();
      assert.deepEqual(scene.returned,scene.before,'原查询、页、完整ID和滚动须一并恢复');
      for(const display of [scene.first,scene.second]){
        assert.equal(display.selected,building);assert.equal(display.canvas,building);
        assert.equal(display.kind,full?'facility':null);
        assert.ok(full?display.popup.some(t=>t.includes('旧古河')):display.inline.some(t=>t.includes('下级')));
      }
      scene.pass=true;
      }
    }catch(e){scene.error=e.message.slice(0,600);scene.last=await snapshot().catch(()=>null);}
    fs.writeFileSync(path.join(out,(extra?'各类地图选点保搜索-':plain?'三鹰第二页点单圆标-':'有词点母楼-')+layout+'.json'),JSON.stringify({layout,modules,cases},null,2));
    console.log('有词点母楼',layout,full,scene.pass||scene.error);
  }
  if(cases.some(v=>!v.pass))process.exitCode=1;
}

async function inspectNestedDirectory({page,f,setFull,modules}){
  const checks=[],desktop=layout==='desktop', mobile=layout==='mobile';
  const click=n=>n[mobile?'tap':'click']({timeout:6000});
  const input=f.locator('[data-map-query]:visible').first();
  const full=options.includes('--full') || (desktop&&!options.includes('--normal'));
  await setFull(full);
  const drawer=f.locator(full?(desktop?'#mapFullRelated7 [data-drawer-list]':'#fullMapRelated'):(desktop?'.related-list7':'#mapRelated'));
  const upper=f.locator('#mapFullRelated7 .map-compact-title');
  const title=async()=>desktop&&full?(await upper.innerText()).trim():null;
  const capture=async()=>({upper:await title(),lower:(await drawer.locator('.lj-related-toolbar b').innerText()).trim(),
    selected:await f.evaluate(()=>LivingJapanView.ui.state.selectedId),marks:await drawer.locator('[data-related-action="choose"][aria-current="true"]').evaluateAll(nodes=>nodes.map(n=>[n.dataset.relatedId,n.querySelector('.lj-map-pick-current')?.textContent]))});
  async function findOnPages(selector){
    for(let i=0;i<12;i++){const target=drawer.locator(selector);if(await target.isVisible())return target;
      const next=drawer.locator('[data-page-step="1"]');if(!await next.isVisible()||await next.isDisabled())break;
      const previous=await drawer.locator('[data-page-menu]').innerText();await click(next);
      await drawer.locator('[data-page-menu]').filter({hasNotText:previous}).waitFor({timeout:3000});}
    throw Error('目录里没有 '+selector);
  }
  for(const row of [{id:'024KW',name:'千叶港站西口',parent:'024JK',test:'024KW',parentName:'千叶港站',mark:true},
                    {id:'0CP8E',name:'武居商店',parent:'0CP5M',test:'0CP67',parentName:'横滨南部市场',mark:false}]){
    const sample={...row};checks.push(sample);
    try{
      const dismiss=f.locator('[data-lj-map="close-related"]:visible').first();if(await dismiss.isVisible())await click(dismiss);
      await input.fill(row.name);await click(f.locator('[data-lj-map="search-choose"][data-map-entity="'+row.id+'"]:visible').first());
      await f.waitForFunction(id=>LivingJapanView.ui.state.selectedId===id,row.id);await click(f.locator('[data-lj-map="exit-search"]:visible').first());
      if(full&&!await drawer.isVisible()){
        const open=f.locator(desktop?'#mapCompact7 [data-lj-map="details"]:visible':'#placeDock [data-lj-map="details"]:visible').first();
        if(!await open.isVisible())await click(f.locator(desktop?'[data-lj-map="collapse-card"]:visible':'#dockToggle:visible').first());
        await click(open);
      }
      const drill=await findOnPages('[data-related-action="children"][data-related-id="'+row.parent+'"]');
      sample.before=await capture();await click(drill);await drawer.locator('.lj-related-toolbar .lj-directory-owner-name').waitFor({timeout:5000});
      const item=await findOnPages('[data-related-action="choose"][data-related-id="'+row.test+'"]');
      await item.scrollIntoViewIfNeeded();
      sample.nested=await capture();sample.rowName=await item.locator('.lj-map-pick-name').innerText();
      const marked=sample.nested.marks;
      assert.equal(sample.nested.selected,row.id);assert.equal(sample.rowName,row.name);
      assert.ok(sample.nested.lower.includes(row.parentName+'的下辖地点'));assert.deepEqual(marked,row.mark?[[row.id,'✓ 当前']]:[]);
      assert.equal(await item.getAttribute('aria-current'),row.mark?'true':null);
      if(row.mark){
        sample.markVisiblyInsideRow=await item.evaluate(button=>{
          const mark=button.querySelector('.lj-map-pick-current'), bounds=mark.getBoundingClientRect(), row=button.getBoundingClientRect();
          return mark.checkVisibility({visibilityProperty:true}) && bounds.width>0 && bounds.height>0 && bounds.left>=row.left && bounds.right<=row.right && bounds.top>=row.top && bounds.bottom<=row.bottom;
        });
        assert.ok(sample.markVisiblyInsideRow,'当前标记超出实际行边缘');
      }
      if(desktop&&full){assert.equal(sample.before.upper,row.name+' · 目录');assert.equal(sample.nested.upper,'当前 · '+row.name);}
      await click(drawer.locator('[data-related-action="back"]'));await drawer.locator('.lj-related-toolbar .lj-directory-owner-name').waitFor({state:'hidden',timeout:5000});
      sample.back=await capture();assert.deepEqual(sample.back,sample.before);sample.pass=true;
    }catch(e){sample.error=e.message.slice(0,450);}
    fs.writeFileSync(path.join(out,'嵌套目录-'+layout+'-'+(full?'全图':'普通')+'.json'),JSON.stringify({layout,full,modules,checks},null,2));
    console.log('嵌套目录',layout,row.id,sample.pass||sample.error);
  }
  if(checks.some(v=>!v.pass))process.exitCode=1;
}
probe.measure = async({page,f,aim,setFull,modules}) => {
  if(options.includes('--nested'))return inspectNestedDirectory({page,f,setFull,modules});
  if(options.includes('--building-search') || options.some(a=>a.startsWith('--plain-')))return inspectBuildingClick({page,f,aim,setFull,modules});
  const mobile=layout==='mobile', desktop=layout==='desktop';
  const report={layout,viewport:page.viewportSize(),modules,cases:[]};
  const save=()=>fs.writeFileSync(path.join(out,'目录往返-'+layout+'.json'),JSON.stringify(report,null,2)+'\n');
  const top=(sel)=>f.locator(sel+':visible').first();
  const input=top('[data-map-query]');
  const catalog=(id,kind)=>f.evaluate(([id,k])=>__relations29(id,k),[id,kind]);
  async function selected(id){
    await f.waitForFunction(id=>__memberMap().view.selectedId===id && __inspectView().ready,id,{timeout:10000});
    await page.waitForTimeout(400);
    await f.waitForFunction(id=>__memberMap().view.selectedId===id && __inspectView().ready,id,{timeout:10000});
  }
  const state=()=>f.evaluate(()=>{const a=document.activeElement,v=__memberMap().view;
    const heads=[...document.querySelectorAll('[data-map-title]')].filter(h=>h.getClientRects().length&&getComputedStyle(h).visibility==='visible');
    return {id:v.selectedId,mode:v.mode,heading:heads.map(h=>h.textContent.trim()),focus:a.id||a.dataset.ljMap||a.dataset.relatedAction||a.tagName,focusLabel:a.getAttribute('aria-label')||a.title||null,
      collapsed:[...document.querySelectorAll('[data-lj-map="collapse-dock"],[data-lj-map="collapse-card"]')].filter(n=>n.getClientRects().length).map(n=>n.getAttribute('aria-expanded'))};});
  let trace, keyboardSelection;
  async function click(n,action){await n.waitFor({timeout:8500});
    if(keyboardSelection && ['点同母楼邻店','点归属路径中的母楼','点下属子店'].includes(action)){
      await n.focus();await page.keyboard.press('Enter');trace.push(action+'（Enter）');
    }else{await n[mobile?'tap':'click']({timeout:8500});trace.push(action);}
  }
  async function onward(){
    const snap=await state();
    if(options.includes('--focus')){
      assert.ok(await f.evaluate(()=>document.activeElement?.hasAttribute('data-map-title')&&getComputedStyle(document.activeElement).visibility==='visible'),'选完未聚焦可见题名 '+JSON.stringify(snap));
      await page.keyboard.press('Tab');
      snap.next=await f.evaluate(()=>{const a=document.activeElement;return {action:a.dataset.ljMap||a.dataset.relatedAction||a.id||a.tagName,label:a.getAttribute('aria-label')||a.title||a.textContent.trim().slice(0,55),visible:a.getClientRects().length>0&&getComputedStyle(a).visibility==='visible'};});
      assert.ok(snap.next.visible && snap.next.action==='toggle-favorite' && snap.heading.some(name=>snap.next.label.includes(name)),'题名后按Tab未到当前地点的收藏操作');
    }
    return snap;
  }
  const waitList=async(host)=>host.locator('.lj-related-toolbar b').waitFor({timeout:9000});
  async function directory(full){const host=f.locator(full?(desktop?'#mapFullRelated7 [data-drawer-list]':'#fullMapRelated'):(desktop?'.related-list7':'#mapRelated'));
    if(full && !await host.isVisible()){
      const btn=top('[data-lj-map="details"]');
      if(!await btn.isVisible()){const toggle=top(desktop?'[data-lj-map="collapse-card"]':'[data-lj-map="collapse-dock"]');await click(toggle,'展开地点卡');}
      await click(btn,'打开地点目录');
    }
    await waitList(host);return host;
  }
  async function parent(id,full){const link=top('[data-admin-target="'+id+'"]');
    if(!await link.isVisible() && full){const drawer=top('[data-lj-map="close-related"]');if(await drawer.isVisible())await click(drawer,'收起同级目录');
      if(!await link.isVisible())await click(top(desktop?'[data-lj-map="collapse-card"]':'[data-lj-map="collapse-dock"]'),'展开归属路径');}
    await click(link,'点归属路径中的母楼');await selected(id);return onward();
  }
  async function readList(host,expected,kind,allPages){
    const toolbar=host.locator('.lj-related-toolbar b'), label=(await toolbar.innerText()).trim();
    const count=Number(label.match(/(\d+)\s*$/)?.[1]||0);
    assert.equal(count,expected.total,'页面计数 '+label+' vs '+expected.total);
    assert.ok(label.includes(kind),'目录类别 '+label);
    const buttons=host.locator('[data-related-action="choose"]');
    const ids=()=>buttons.evaluateAll(ns=>ns.map(n=>n.dataset.relatedId));
    let actual=await ids(), collected=[...actual];assert.equal(new Set(actual).size,actual.length);
    const expectedIds=expected.items.map(r=>r.id);
    assert.ok(actual.every(id=>expectedIds.includes(id)),'第一页有错误ID');
    const first=actual.slice(), pages=Math.ceil(count/24);
    if(allPages && pages>1){
      for(let n=2;n<=pages;n++){const previous=actual[0];await click(host.locator('[data-page-step="1"]'),'目录下一页');
        await f.waitForFunction(([h,p])=>document.querySelector(h+' [data-related-action="choose"]')?.dataset.relatedId!==p,[await host.evaluate(n=>n.id?'#'+n.id:n.hasAttribute('data-drawer-list')?'#mapFullRelated7 [data-drawer-list]':'.related-list7'),previous],{timeout:4500});
        actual=await ids();collected.push(...actual);}
      assert.deepEqual(collected.slice().sort(),expectedIds.slice().sort(),'全页目录身份有差异');
      await click(host.locator('[data-page-menu]'),'打开页码');await click(top('[data-jump-page="1"]'),'返回目录第1页');
      await host.locator('[data-related-action="choose"][data-related-id="'+first[0]+'"]').waitFor({timeout:5500});
    }
    return {label,total:count,pagesVisited:allPages?pages:1,idsChecked:collected.length,idDigest:hash(collected),first,ordinalMatches:first.every((id,i)=>id===expectedIds[i])};
  }
  for(const full of (options.includes('--normal')?[false]:options.includes('--full')?[true]:[false,true])){
    await setFull(full);
    for(const mode of (options.find(o=>o.startsWith('--mode='))?.slice(7).split(',')||['map','detail','ultra'])){
      for(const owner of ['06HNI','07TJH']){
      const kids=await catalog(owner,'children');
      const seed=owner==='07TJH'?kids.items.find(r=>r.id==='07TL8'):kids.items.find(r=>!r.count);
      assert.ok(seed);
      const result={full,mode,owner,ownerName:kids.name,seed:seed.id,seedName:seed.name,steps:[],snapshots:{}};report.cases.push(result);trace=result.steps;keyboardSelection=mode==='detail';
      try{
        const center=await f.evaluate(id=>__memberXY(id),owner);await aim({mode,center,scale:35,viewHistory:[]});
        await input.fill(seed.name);trace.push('搜索 '+seed.name);const found=top('[data-lj-map="search-choose"][data-map-entity="'+seed.id+'"]');
        await click(found,'在搜索结果点店名');await selected(seed.id);
        const exit=top('[data-lj-map="exit-search"]');await click(exit,'退出搜索');result.snapshots.seed=await state();
        const peers=await catalog(seed.id,'peers'), ownSeed=await catalog(seed.id,'children');assert.equal(ownSeed.total,0);
        let host=await directory(full);
        result.seedPeers=await readList(host,peers,'同级',true);
        const neighbor=result.seedPeers.first.find(id=>id!==seed.id&&kids.items.some(k=>k.id===id&&!k.count));
        assert.ok(neighbor,'第一页无同母楼邻店');result.neighbor=neighbor;
        await click(host.locator('[data-related-action="choose"][data-related-id="'+neighbor+'"]'),'点同母楼邻店');await selected(neighbor);
        result.snapshots.neighbor=await onward();result.snapshots.owner=await parent(owner,full);
        host=await directory(full);result.childList=await readList(host,kids,'下级',true);
        const child=result.childList.first.find(id=>id!==seed.id&&id!==neighbor&&!kids.items.find(k=>k.id===id)?.count);
        assert.ok(child);result.child=child;
        await click(host.locator('[data-related-action="choose"][data-related-id="'+child+'"]'),'点下属子店');await selected(child);
        result.snapshots.child=await onward();result.snapshots.ownerAgain=await parent(owner,full);
        for(const [key,id] of Object.entries({seed:seed.id,neighbor,owner,child,ownerAgain:owner})){
          assert.equal(result.snapshots[key].id,id);const n=id===owner?kids.name:kids.items.find(r=>r.id===id)?.name;
          assert.ok(n&&result.snapshots[key].heading.includes(n),'地点标题不匹配 '+key+' '+JSON.stringify(result.snapshots[key]));}
        result.pass=true;
      }catch(e){result.error=e.message.slice(0,520);result.last=await state().catch(()=>null);
        result.debug=await f.evaluate(()=>[...document.querySelectorAll('[data-admin-target],[data-lj-map="details"],.lj-related-toolbar b,[data-lj-map="collapse-dock"],[data-lj-map="collapse-card"]')].filter(n=>n.getClientRects().length).map(n=>[n.id||n.dataset.adminTarget||n.dataset.ljMap||null,n.textContent.trim().slice(0,65)]));}
      save();console.log(layout,full,mode,result.pass||result.error,result.steps.length);
      }
    }
  }
  if(report.cases.some(scenario=>!scenario.pass))process.exitCode=1;
};
require('./audit-capital-paint.cjs');
