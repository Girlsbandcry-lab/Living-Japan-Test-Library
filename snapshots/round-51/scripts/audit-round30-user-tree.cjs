'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {assertDialogRecord,readCalendar}=require('./audit-round30-host-rounds.cjs');
const target=path.resolve(__dirname,'../docs/轮次交接/assets/round30/11/自建双地图空间树.json');
const settings={historyLookback:0,peerQuotaScene:'uniform',peerUniformQuota:12,placeExpansion:{
  members:'all',memberLimit:10,memberPerCategory:10,containerPeers:true,peers:true,peerLimit:3,
  parentEnabled:true,parentPeersEnabled:true,parentSummary:true,grandparentEnabled:true,grandparentPeersEnabled:true,
  grandparentSummary:true,outerAreaEnabled:true,onlyIntroducedOrFavorite:true,currentSummary:'always'
}};
const TYPES={big:'ex.living-belt.large-belt.multi-station-belt',small:'ex.living-belt.small-belt.landmark-shuhen',
  building:'in.complex-amenities.mall-building.shopping-mall',shop:'in.specialty.books-craft-music.local-bookstore'};
const structure=[
  ['world','海湾总圈',null,'big','说明'],['outer','潮风外圈','world','big','说明'],['outPeer','灯台外圈','world','big','说明'],['outBlank','白浜外圈','world','big'],
  ['region','秋汐上区','outer','big','说明'],['regPeer','岩町上区','outer','big','说明'],['regBlank','西亭上区','outer','big'],
  ['small','藤河街区','region','small','说明'],['sPeer','松帆街区','region','small','说明'],['sBlank','北渡街区','region','small'],
  ['building','朱雀大厦','small','building','说明'],['floor','B2F','building','building'],
  ['focus','栖月书肆','floor','shop','说明','独立正文'],['tenant','青篱文具','focus','shop','说明'],
  ['shop','枫桥画坊','floor','shop'],['neighbor','星汀茶坊','floor','shop',null,'独立正文'],
  ['areaPoint','星罗文具','small','shop','说明'],['exclusivePeer','听潮墨舍','small','shop'],
];
const where=process.env.LJ_R30_TREE || 'japan';
async function introductionBudgets({page,actions,hash,tree}){
  const names=['memberSummaries','peerSummaries','parentPeerSummaries','grandparentPeerSummaries'],scopes=['in','out','p1','p2'];
  const focus=tree.nodes.focus,input='2021年11月20日下午5点。今天到了'+focus.name+'。';
  const proof={method:'同一座独立作品中的自建楼内店、相同子级及邻居；仅通过设置页改动指定的简介数量，实际从酒馆发送并核对原文。',focus,cases:[]};
  let baseline;
  for(const setting of ['allZero',...names]){
    const f=await actions.open();const v=s=>f.locator(s).filter({visible:true}).first();
    await v('#settingsButton,.tools7 button[title="设置"]').click();
    await v('[data-lj-settings-tab="favorites"]').click();
    const fold=f.locator('[data-settings-card="expansion"]');if(!await fold.evaluate(n=>n.open))await fold.locator('summary').click();
    for(const key of names){
      const input=fold.locator('[data-place-expansion="'+key+'"]'),val=setting===key?1:0;
      if(Number(await input.inputValue())===val)continue;
      const old=await input.elementHandle();await input.fill(String(val));await input.press('Tab');
      await f.waitForFunction(el=>!el.isConnected,old);
      await f.waitForFunction(([key,val])=>LivingJapanView.ui.bridge.store.read().livingJapanSettings.placeExpansion[key]===val,[key,val]);
    }
    const turn=await actions.send(input,'园中落叶慢慢飘下。');
    const act=turn.actual,sections=act.diagnostics.livingAreaExpansion.sections.filter(s=>s.sourceId===focus.id);
    const sampled=Object.fromEntries(sections.filter(s=>s.outputIds.length).map(s=>[s.layer,{visible:s.outputIds,withIntroduction:s.introductionIds}]));
    const ids=Object.fromEntries(Object.entries(sampled).map(([type,s])=>[type,s.visible]));
    if(!baseline)baseline=JSON.stringify(ids);
    const ok=Object.fromEntries(scopes.map((scope,index)=>[scope,sampled[scope]?.withIntroduction.length===(names[index]===setting?1:0)]));
    const check={setting,lists:sampled,unchangedIds:JSON.stringify(ids)===baseline,extraSummaryCounts:ok,
      outerSharesUpper:sampled.outer?.withIntroduction.length===(setting==='grandparentPeerSummaries'?1:0),
      endpoint:act.prompt.includes('<background_element>') && turn.outgoing.includes(act.prompt),actual:hash(act.prompt)};
    for(const s of Object.values(sampled))for(const id of s.withIntroduction){
      const name=Object.values(tree.nodes).find(n=>n.id===id)?.name;
      assert.ok(name && act.prompt.includes(name+'的自建简介'),name+'的简介应见于出站正文');
    }
    proof.cases.push(check);
    const d=JSON.parse(fs.readFileSync(target));fs.writeFileSync(target,JSON.stringify({...d,introductionBudgets:proof},null,2)+'\n');
    assert.ok(check.unchangedIds && check.outerSharesUpper && check.endpoint && Object.values(ok).every(Boolean),JSON.stringify(check));
  }
  return {reportFile:target};
}
async function sharedExclusive({page,actions,hash}) {
  const id='00XXL',authorId='pex_00xxl_02',personalId='r3011-private';
  const input='2021年11月20日下午5点，大雪。今天来到埼玉县 饭能市 宫泽湖周边 姆明谷公园。';
  const privateText='临时验证个人地点专属。',editText='临时验证同编号个人改文。';
  const reportFile=path.resolve(__dirname,'../docs/轮次交接/assets/round30/11/作者与个人专属同地点叠加.json');
  const report={method:'8964临时酒馆会话及浏览器内存档，在同一正式地点逐步保存专属状态、实际发送、查看诊断与故事日历。',id,authorId,personalId,input,cases:[]};
  const save=()=>fs.writeFileSync(reportFile,JSON.stringify(report,null,2)+'\n');
  await actions.newChat(settings);
  for(const [mode,wantAuthor,wantPrivate] of [['mixed',true,true],['custom',true,true],['pause-author',false,true],['resume-author',true,true],['withdraw',false,true],['restore',true,true],['pause-private',true,false]]){
    const state=await page.evaluate(async ({id,authorId,personalId,privateText,editText,mode})=>{
      const b=await LivingJapanReady,r=b.session.runtime,e=b.session.engine,original=e.authorPlaceExclusiveEntriesFor(id).find(x=>x.id===authorId);
      let rows=e.placeExclusiveEntriesFor(id,b.store.read());if(!original)throw Error('缺少正式专属');
      if(mode==='mixed')rows=[...rows.filter(x=>x.id!==personalId),{id:personalId,title:'个人专属测试',enabled:true,body:privateText}];
      if(mode==='custom')rows=rows.map(x=>x.id===authorId?{...x,body:editText,customized:true}:x);
      if(mode==='pause-author'||mode==='resume-author')rows=rows.map(x=>x.id===authorId?{...x,enabled:mode==='resume-author'}:x);
      if(mode==='withdraw')rows=rows.filter(x=>x.id!==authorId);
      if(mode==='pause-private')rows=rows.map(x=>x.id===personalId?{...x,enabled:false}:x);
      if(mode==='restore')await r.restoreWithdrawnExclusive(id,authorId);else await r.savePlaceExclusiveEntries(id,rows);
      rows=b.session.engine.placeExclusiveEntriesFor(id,b.store.read());
      const author=rows.find(x=>x.id===authorId),personal=rows.find(x=>x.id===personalId);
      return {title:original.title,original:original.body,current:author?.body||null,enabled:author?.enabled??null,
        private:personal?.body,privateEnabled:personal?.enabled,officialUnchanged:b.session.engine.authorPlaceExclusiveEntriesFor(id).find(x=>x.id===authorId).body===original.body};
    },{id,authorId,personalId,privateText,editText,mode});
    const composer=page.locator('#send_textarea');await composer.fill(input);
    const preview=await page.evaluate(async()=> (await LivingJapanReady).session.preview());
    const f=await actions.open(),preView=await assertDialogRecord(f,'preview',preview.prompt),cal=await readCalendar(f,20);
    const turn=await actions.send(input,'他们沿着园路继续走。');
    const act=turn.actual,diag=await assertDialogRecord(await actions.open(),'actual',act.prompt),list=act.diagnostics.placeExclusiveEntries?.selected || [];
    const selected=list.map(x=>x.id);
    const authorHash=hash(state.original),effectiveHash=state.current==null?null:hash(state.current);
    const output={mode,authorTitle:state.title,authorHash,effectiveHash,userTextUnchanged:state.private===privateText,formalUnchanged:state.officialUnchanged,
      enabled:state.enabled,personalEnabled:state.privateEnabled,selected,chars:act.prompt.length,preview:hash(preview.prompt),actual:hash(act.prompt),calendar:hash(cal.full?.prompt),
      visibleListed:diag.rows.filter(v=>v.name===state.title || v.name==='个人专属测试'),
      assertions:{officialAndPersonalIds:selected.includes(authorId)===wantAuthor && selected.includes(personalId)===wantPrivate,
        privateAppearance:act.prompt.includes(privateText)===wantPrivate,personalEditAppearance:act.prompt.includes(editText)===['custom','resume-author'].includes(mode),
        preservesFormalText:state.officialUnchanged && state.private===privateText,
        restoresOrKeepsContent:mode==='withdraw'?effectiveHash===null:effectiveHash===(['custom','pause-author','resume-author'].includes(mode)?hash(editText):authorHash),
        sameBackground:act.prompt.includes('<background_element>') && turn.outgoing.includes(act.prompt) && [preView.prompt,preview.prompt,diag.prompt,cal.full?.prompt,cal.quick,cal.prompt].every(s=>s===act.prompt)}};
    report.cases.push(output);save();console.log(mode,selected,output.assertions);assert.ok(Object.values(output.assertions).every(Boolean));await actions.close();
  }
  return {reportFile};
}
module.exports=async function({page,actions,hash}){
  if(where==='official-exclusive')return sharedExclusive({page,actions,hash});
  const layout=process.argv[2] || 'desktop',variant=layout==='desktop'?where:where+'-'+layout;
  const chunks=[],recordFetch=req=>{const pathname=new URL(req.url()).pathname;
    if(req.method()==='GET' && /\/living-japan-pack-[^/]+\.json\.gz$/u.test(pathname))chunks.push(pathname.split('/').at(-1));};
  page.context().on('request',recordFetch);
  const record=fs.existsSync(target)?JSON.parse(fs.readFileSync(target)):{};
  const old=record[variant],before=old?.before || (old?.tree && old.tree.nodes.small.role==null ? {small:old.tree.nodes.small,region:old.tree.nodes.region,
    recognized:old.cases[0]?.recognized,missingScopes:old.cases[0]?.failures.filter(m=>/^(?:p1|p2|outer)/.test(m)),input:old.cases[0]?.input}:null);
  const run=record[variant]={layout,method:'8964原模拟酒馆。地图文件经实际载入与采用弹窗。地点在该地图的地点编辑器运行时逐条获取新编号、写入、保存和回读。实际发送由本地接收器读出，选中预演及诊断全文，与日历快读和全文取同一草稿核对。读取数按浏览器发出的正式压缩分片GET计数，包括同名重复请求。',before,cases:[],errors:[]};
  function save(){const previous=fs.existsSync(target)?JSON.parse(fs.readFileSync(target)):{};fs.writeFileSync(target,JSON.stringify({...previous,[variant]:run},null,2)+'\n');}
  try{
    await actions.newChat(settings);
    if(where==='standalone'){
      const f=await actions.open();
      const button=s=>f.locator(s).filter({visible:true}).first();
      await button('#settingsButton,.tools7 button[title="设置"]').click();
      await button('[data-lj-settings-tab="common"]').click();
      const choice=page.waitForEvent('filechooser');
      await button('[data-settings-action="load-local-work"]').click();
      const img=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="ivory"/></svg>').toString('base64');
      const map={format:'living-japan-map',schemaVersion:1,baseBoardId:'standalone',mapId:'r3011-blank-harbor',mapName:'临海空图',authorId:'audit',version:1,
        sheets:[{id:'master',name:'海岸',image:'data:image/svg+xml;base64,'+img}],places:[]};
      await (await choice).setFiles({name:'深层空图.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(map))});
      await button('dialog [data-choice="load"]').click();
      await f.waitForFunction(async()=> (await LivingJapanView.ui.bridge.localWorks.list()).maps.some(m=>m.mapId==='r3011-blank-harbor'));
      await button('[data-settings-action="choose-local-work"]').click();
      const select=button('dialog select[name="work"]');
      await select.waitFor();const v=await select.locator('option').evaluateAll(items=>items.find(x=>x.textContent.includes('临海空图'))?.value);assert.ok(v!=null,await select.innerText());
      await select.selectOption(v);await button('dialog [data-choice="apply"]').click();
      await page.waitForFunction(async()=> (await LivingJapanReady).currentBoard?.mapId==='r3011-blank-harbor',null,{timeout:45000});
      await page.evaluate(async layout=>{const b=await LivingJapanReady;await b.selectBoard('r3011-blank-harbor');await b.setLayout(layout);},layout);
      await page.waitForFunction(layout=>document.querySelector('#living-japan-viewport')?.dataset.layout===layout &&
        [...document.querySelectorAll('#living-japan-viewport iframe')].some(n=>n.offsetWidth && n.contentWindow?.LivingJapanView?.ui?.bridge?.board?.mapId==='r3011-blank-harbor'),layout,{timeout:45000});
      run.observedLayout=await page.locator('#living-japan-viewport').getAttribute('data-layout');
      await actions.newChat(settings);
    }
    console.log('建树',where);
    const tree=await page.evaluate(async ({structure,TYPES,where})=>{
      const b=await LivingJapanReady,rt=b.session.runtime,nodes={}, root=where==='japan'?'04CK4':null;
      const prefix=where==='japan'?'澄川':'雪湾';
      const countBefore=Object.keys(b.store.read().placeEdits?.created || {}).length;
      for(const [key,base,p,t,summary,body] of structure){
        const parentId=p?nodes[p].id:root;
        const draft=await rt.readPlaceEdit(null,{isNew:true,parentId});const name=key==='floor'?base:prefix+base;
        const coordinates=where==='japan'?{latitude:35.67,longitude:139.76}:{mapId:'master',mapX:.46,mapY:.42};
        await rt.savePlaceEdit(draft.id,{isNew:true,fields:{name,parentId,coordinates,typeId:TYPES[t],summary:summary?name+'的自建简介。':''},
          bodies:body?{[draft.bodyVariants[0].slotKey]:name+'的个人独立正文。'}:{}});
        if(key==='focus' || key==='exclusivePeer')await rt.savePlaceExclusiveEntries(draft.id,[{id:'place-term',title:name+'专属',body:name+'的个人专属正文。',enabled:true}]);
        const row=await b.catalog.resolve(draft.id);
        nodes[key]={id:draft.id,name:row.name,kind:row.kind,role:row.livingAreaRole||null,typeId:row.typeId,parentId:row.parentId||null};
      }
      return {nodes,countBefore,countAfter:Object.keys(b.store.read().placeEdits?.created || {}).length,mapId:b.currentBoard.mapId};
    },{structure,TYPES,where});
    if(process.env.LJ_R30_INTROS==='1')return await introductionBudgets({page,actions,hash,tree});
    run.tree=tree;save();
    const nodes=tree.nodes;
    assert.ok(tree.countAfter>=tree.countBefore+structure.length);
    for(const [key,title,mode] of [['focus','有下级、个人独立正文和专属','all'],['shop','无下级的楼内地点','all'],['focus','关闭个人独立正文、专属、焦点简介','off']]){
      const focus=nodes[key],input='2021年11月20日 下午5点。今天来到'+(where==='japan'?'东京都 中央区 ':'')+[nodes.small,nodes.building,nodes.floor,focus].map(n=>n.name).join(' ')+'。';
      if(mode==='off'){
        await page.evaluate(async ({id,name,settings})=>{const b=await LivingJapanReady,r=b.session.runtime;
          const old=b.session.engine.placeExclusiveEntriesFor(id,b.store.read());
          await r.savePlaceExclusiveEntries(id,old.map(e=>e.id==='place-term'?{...e,enabled:false}:e));
          await r.saveSettings(b.session.engine.normalizeSettings({...settings,placeSwitches:{[id]:false},placeExpansion:{...settings.placeExpansion,currentSummary:'off'}}));
        },{id:focus.id,name:focus.name,settings});
      }
      await page.locator('#send_textarea').fill(input);
      const firstRead=chunks.length;
      const preview=await page.evaluate(async()=> (await LivingJapanReady).session.preview());
      const previewRead=chunks.length;
      const f=await actions.open();
      run.observedLayout=await page.locator('#living-japan-viewport').getAttribute('data-layout');
      assert.equal(run.observedLayout,layout);
      const previewView=await assertDialogRecord(f,'preview',preview.prompt);
      const cal=await readCalendar(f,20);
      if(layout==='mobile'){
        await actions.close();
        const covered=await page.locator('#send_but').evaluate(n=>{
          const b=n.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2;
          return document.elementFromPoint(x,y)?.closest('#living-japan-open')?{x,y}:null;
        });
        if(covered){
          const touch=await page.context().newCDPSession(page),{x,y}=covered,to=Math.round(y*.42);
          try{
            await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
            for(let i=1;i<=6;i++)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:Math.round(y+(to-y)*i/6)}]});
            await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
          }finally{await touch.detach();}
          run.launcherMoved={before:covered,destination:{x,y:to},reason:'空白作品默认浮球覆盖真实发送按钮，使用实际触摸向上拖动后点击发送。'};
          save();
          // Dragging deliberately suppresses compatibility clicks for 500 ms, including an immediate reopen after a fast local reply.
          await page.waitForTimeout(550);
        }
      }
      const sendRead=chunks.length;
      const turn=await actions.send(input,'纸上多了一个地点。');
      const sentRead=chunks.length;
      const actual=turn.actual,actualView=await assertDialogRecord(await actions.open(),'actual',actual.prompt);
      const exp=actual.diagnostics.livingAreaExpansion || {},focusSections=(exp.sections||[]).filter(s=>s.sourceId===focus.id);
      const result={title,key,mode,input,recognized:actual.diagnostics.placeMatch?.directPlaceIds,events:turn.events.map(e=>e.name),
        status:actual.status,error:actual.error,placeReason:actual.diagnostics.placeMatch?.stopReason,
        resourceReads:{preview:previewRead-firstRead,throughVisibleDiagnosticAndCalendar:sendRead-previewRead,send:sentRead-sendRead,
          distinctThroughSend:new Set(chunks.slice(firstRead,sentRead)).size},
        counts:{preview:preview.prompt.length,calendarQuick:cal.quick?.length,calendarFull:cal.full?.prompt?.length,sent:actual.prompt.length},
        hashes:{preview:hash(preview.prompt),previewVisible:hash(previewView.prompt),calendarQuick:hash(cal.quick),calendarFull:hash(cal.full?.prompt),
          calendarDiagnostic:hash(cal.prompt),sent:hash(actual.prompt),sentVisible:hash(actualView.prompt)},endpointMatches:actual.prompt.includes('<background_element>') && turn.outgoing.includes(actual.prompt),
        lists:focusSections.map(s=>({layer:s.layer,owner:s.ownerName,ids:s.outputIds,reason:s.hiddenReason,sourcePools:s.sourcePools})),
        emitted:exp.outputContexts,visibleRows:actualView.rows.filter(r=>Object.values(nodes).some(n=>r.name?.includes(n.name))),
        contains:{body:actual.prompt.includes(focus.name+'的个人独立正文'),exclusive:actual.prompt.includes(focus.name+'的个人专属正文'),intro:actual.prompt.includes(focus.name+'的自建简介')}};
      const wanted={p1:nodes.sPeer,p2:nodes.regPeer,outer:nodes.outPeer};
      result.failures=[];
      const requireCheck=(description,ok)=>{if(!ok)result.failures.push(description);};
      requireCheck('实际焦点命中',result.recognized?.includes(focus.id));
      requireCheck('诊断出站相同',result.endpointMatches && actual.prompt===preview.prompt && actualView.prompt===actual.prompt && previewView.prompt===preview.prompt);
      requireCheck('日历同条件全文相同',cal.full?.prompt===preview.prompt && cal.prompt===preview.prompt && cal.quick===preview.prompt);
      requireCheck('下辖数量与对象',focusSections.find(s=>s.layer==='in')?.outputIds.length===(key==='focus'?1:0));
      for(const [layer,node] of Object.entries(wanted))requireCheck(layer+'应列相同级别'+node.name,focusSections.some(s=>s.layer===layer && s.outputIds.includes(node.id)));
      requireCheck('焦点附近从所属片区递补',focusSections.some(s=>s.layer==='out' && s.sourcePools.some(p=>p.kind==='area' && p.selectedCount)));
      if(key==='focus')for(const [text,v] of Object.entries(result.contains))requireCheck('焦点'+text+'开关',v===(mode==='all'));
      run.cases.push(result);save();console.log(where,title,result.failures);
      await actions.close();
      if(mode==='off'){
        await page.locator('#send_textarea').fill(input);
        run.restoreExclusive=await page.evaluate(async ({id,name})=>{const b=await LivingJapanReady,r=b.session.runtime;
          const disabled=b.session.engine.placeExclusiveEntriesFor(id,b.store.read()),item=disabled.find(e=>e.id==='place-term');
          const current=await r.savePlaceExclusiveEntries(id,disabled.map(e=>e.id==='place-term'?{...e,enabled:true}:e));
          const restored=current.find(e=>e.id==='place-term'),prompt=(await b.session.preview()).prompt;
          return {sameBody:item?.body===restored?.body && restored?.body===name+'的个人专属正文。',sameId:item?.id===restored?.id,
            switched:item?.enabled===false && restored?.enabled===true,appears:prompt.includes(restored.body),individualStillOff:!prompt.includes(name+'的个人独立正文')};
        },{id:focus.id,name:focus.name});
        assert.ok(Object.values(run.restoreExclusive).every(Boolean),JSON.stringify(run.restoreExclusive));save();
      }
    }
    assert.deepEqual(run.cases.flatMap(c=>c.failures),[],'同一地图的全部实发、可见诊断和日历步骤必须一致');
    return {reportFile:target};
  }catch(e){
    if(process.env.LJ_R30_INTROS==='1'){
      const d=fs.existsSync(target)?JSON.parse(fs.readFileSync(target)):{};
      (d.introductionBudgets ||= {}).error=e.stack.slice(0,1300);fs.writeFileSync(target,JSON.stringify(d,null,2)+'\n');
    }else{run.errors.push(e.stack.slice(0,1300));save();}
    throw e;
  }finally{page.context().off('request',recordFetch);}
};
if (require.main===module && process.argv[2]==='--review'){
  const {createHash}=require('node:crypto'),{gunzipSync}=require('node:zlib');
  const pathFor=name=>path.join(path.dirname(target),name);
  const read=name=>JSON.parse(fs.readFileSync(pathFor(name)));
  const host=read('真实对话与三端结果.json'),calendarText=JSON.parse(gunzipSync(fs.readFileSync(pathFor('实发背景与试算全文.json.gz'))));
  const old=read('../多地区追加与出发.json'),deep=read('depth.json'),quotas=read('boundaries.json');
  const materials=read('materials.json'),diag=read('诊断-desktop.json'),tree=read(path.basename(target));
  const authorPath='作者与个人专属同地点叠加.json',author=read(authorPath);
  const hashesOK=Object.entries(calendarText).every(([k,s])=>createHash('sha256').update(s).digest('hex')===k);
  const canvases=Object.values(tree).filter(item=>item.tree),trials=canvases.flatMap(item=>item.cases);
  const prefectures=[...new Set(deep.cases.map(c=>c.input.match(/(东京都|千叶县|埼玉县|神奈川县)/u)?.[1]).filter(Boolean))];
  assert.ok(hashesOK && host.totals.failed.length===0 && materials.failures.length===0 && quotas.failures.length===0 && deep.failures.length===0);
  assert.equal(prefectures.length,4);assert.equal(trials.length,18);assert.ok(trials.every(c=>!c.failures.length && c.endpointMatches && c.counts.sent>0 && new Set(Object.values(c.hashes)).size===1));
  assert.equal(author.cases.length,7);assert.ok(author.cases.every(c=>Object.values(c.assertions).every(Boolean)));
  assert.equal(tree.introductionBudgets.cases.length,5);assert.ok(tree.introductionBudgets.cases.every(c=>Object.values(c.extraSummaryCounts).every(Boolean) && c.unchangedIds && c.outerSharesUpper));
  author.coverageReview={
    historical:{source:'../多地区追加与出发.json',version:'.10',appendCount:old.places.length,routeCount:old.routes.length,
      note:'此前版本的地图实点与路线，有独立时间及背景档案。'},
    current:{version:'.11',sameInputLocalSendCases:host.totals.cases,checks:host.totals.checks,uniqueArchivedTexts:Object.keys(calendarText).length,
      archivedHashesVerified:hashesOK,prefectures,officialDepthCases:deep.cases.length,officialFocusDepth:'成田逐层1至7',
      personalMaps:{maps:2,layouts:3,eachCreated:18,sendReceipts:trials.length},samePlaceAuthorPlusPersonal:author.cases.length,
      quotas:{fieldTests:quotas.cases.length,individualSummaryEdits:tree.introductionBudgets.cases.length,
        listTotals:'下辖60 / 焦点附近12 / 附近片区7 / 附近区域9 达限的独立样本。',
        summaries:'正式地点实际出现3/4/2/0；独立空地图0→1逐栏只影响对应简介，名单ID不变；外圈随上级。'},
      dates:Object.fromEntries(Object.entries(host.coverage.index).map(([phase,groups])=>[phase,Object.fromEntries(Object.entries(groups).map(([name,kind])=>[name,{regionalExamples:kind.regional.length,conditionalExamples:kind.conditional.length}]))])),
      officialEntryConstraints:host.coverage.library,administrativeDisable:diag.cases.find(c=>c.name==='行政区关闭')?.matched,
      history:host.cases.filter(c=>['history','limited-history','turn','key-excluded','key-history'].includes(c.id)).map(c=>({id:c.id,confirmed:c.assertions.filter(a=>/倒数|深度|排除|口语|关键词/.test(a.name)&&a.ok).map(a=>a.name)}))},
    limits:['各地区为东京、千叶、埼玉、神奈川的实际样例；未遍历每一处地点或全部作者条目。','三日段为普通日、节前、正日；EX/IN按地点与类别，正式TN/LC无关键词或手工绑定入口。','口语节庆关键词属于聊天内容，日历只比较自己接收的日期、时刻、天气及地点。','多次追加检验两行地址及最后所在地点；这一组实际命中为04CL6。','模型请求由本机记录器接收。']
  };
  fs.writeFileSync(pathFor(authorPath),JSON.stringify(author,null,2)+'\n');
}
