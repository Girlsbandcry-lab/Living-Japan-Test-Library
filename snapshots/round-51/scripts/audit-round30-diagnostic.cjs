'use strict';
// Reuse audit-settings-runtime.cjs with LJ_ROUND30_DRIVER pointing to this module.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

async function auditPlaceTransitions({page,actions,hash}){
  const layout=process.argv[2],phase=process.env.LJ_R30_REPLACED;
  if(layout==='portrait')await page.setViewportSize({width:760,height:1000});
  const parentPlace='埼玉县 饭能市 宫泽湖周边 姆明谷公园',child=parentPlace+' POSTI',toy='东京都 中央区 博品馆TOY PARK银座本店';
  const tags={priority:['正文'],excluded:['幕后']},scopes=Object.fromEntries(['TN','EX','EV','IN'].map(k=>[k,tags]));
  // Real messages go through the host; the local model makes the first response an actual AI floor.
  const cases=[
    {key:'two-places',text:parentPlace+'。随后来到'+toy+'。',winner:'04CL6',before:'00XXL'},
    {key:'history',history:'<正文>今天下午在'+parentPlace+'散步。</正文>',text:'现在来到'+toy+'。',winner:'04CL6',before:'00XXL'},
    {key:'prefix',text:'今天走进'+child+'。',winner:'00XXM',prefix:'00XXL'},
    {key:'excluded-history',history:'<正文>今天下午散步。</正文><幕后>今天来到'+parentPlace+'。</幕后>',text:'现在来到'+toy+'。',winner:'04CL6',missing:'00XXL'},
    {key:'parent-last',text:child+'。然后回到'+parentPlace+'。',winner:'00XXL',before:'00XXM'},
  ];
  const os=require('node:os'),target=process.env.LJ_ROUND30_PROOF||path.join(os.tmpdir(),'lj-r30-diag-place-'+phase+'-'+layout+'.json');
  const p={layout,phase,cases:[]},save=()=>fs.writeFileSync(target,JSON.stringify(p,null,2)+'\n');
  save();
  for(const c of cases){
    await actions.newChat({historyDepth:4,channelTags:scopes});
    if(c.history)await actions.send('接着讲上一段。',c.history);
    const sent=await actions.send('2021年11月20日，下午5点。'+c.text,'树下飘着淡淡的花香。');const f=await actions.open();
    const v=s=>f.locator(s).filter({visible:true}).first();await v('[data-go="diagnostic"]').click();await v('[data-lj-diag-record="actual"]').click();
    await v('[data-lj-diag-tab="results"]').click();await v('[data-lj-diag-filter="injected"]').click();
    const box=v('.lj-diagnostic-reading-place');const preview=await box.innerText();
    for(const reasons of await box.locator('details').all())if(!await reasons.evaluate(n=>n.open))await reasons.locator('summary').click();
    const text=await box.innerText();const d=sent.actual.diagnostics.placeMatch;
    const row={...c,history:c.history||null,actual:d.directPlaceIds,suppressed:d.suppressedMatches?.map(x=>({id:x.id,name:x.displayName,reason:x.suppressionReason,kept:x.keptId,source:x.source?.source,history:x.source?.historyIndex,...(x.explicitDisposition?{disposition:x.explicitDisposition}:{})})),
      study:Object.fromEntries(Object.entries(d).filter(([k])=>/transition|displaced|evidence|preced|prefix|supersed|replac|overrid/i.test(k))),
      disclosed:await box.locator('[data-place-reason]').evaluateAll(a=>a.map(n=>({id:n.dataset.placeId,kind:n.dataset.placeReason,text:n.innerText}))),
      kept:d.matches?.map(x=>({id:x.id,name:x.displayName,source:x.source?.source,h:x.source?.historyIndex})),beforeExpanding:preview,card:text,received:sent.outgoing.includes(sent.actual.prompt),focus:d.directPlaceIds.length===1&&d.directPlaceIds[0]===c.winner,
      requestDigest:hash(sent.actual.prompt)};
    const expectedKind=c.key==='history'?'older_floor_place':c.prefix?'address_prefix':'later_valid_place';
    row.verified=Boolean(row.focus && row.received && (c.missing ? !row.disclosed.some(x=>x.id===c.missing) : row.disclosed.some(x=>x.id===(c.before||c.prefix) && x.kind===expectedKind)));
    p.cases.push(row);save();
    if(phase==='after'&&((c.key==='history'&&layout==='desktop')||(c.key==='prefix'&&layout==='mobile'))){await box.evaluate(n=>n.scrollIntoView({block:'center',behavior:'instant'}));
      const file=path.join(__dirname,'../docs/轮次交接/assets/round30/11','地点退场-'+layout+'.png');await page.screenshot({path:file});row.screenshot=path.basename(file);save();}
    if(phase==='after'){
      await v('[data-lj-diag-tab="channels"]').click();const summary=v('.lj-diagnostic-reading-place');
      if(await summary.count())for(const d of await summary.locator('details').all())if(!await d.evaluate(n=>n.open))await d.locator('summary').click();
      const channelRows=await summary.locator('[data-place-reason]').evaluateAll(a=>a.map(n=>({id:n.dataset.placeId,kind:n.dataset.placeReason,text:n.innerText})));
      row.channelSame=JSON.stringify(row.disclosed)===JSON.stringify(channelRows);row.verified&&=row.channelSame;save();
    }
  }
  return {reportFile:target};
}
module.exports = async function({page,actions,hash}) {
  if(process.env.LJ_R30_REPLACED)return auditPlaceTransitions({page,actions,hash});
  const layout = process.argv[2], day = 20;
  const dir=path.join(__dirname,'../docs/轮次交接/assets/round30/11');
  fs.mkdirSync(dir,{recursive:true});
  const focus = '东京都 中央区 博品馆TOY PARK银座本店';
  const input = '2021年11月20日 17:00 大雪 '+focus;
  if (layout === 'portrait') await page.setViewportSize({width:760,height:1000});
  await actions.newChat({placeExpansion:{parentPeersEnabled:true,grandparentPeersEnabled:true,outerAreaEnabled:true,onlyIntroducedOrFavorite:true}});
  const sent = await actions.send(input, input+'。我们沿着人行道步行。');
  assert(sent.outgoing.includes(sent.actual.prompt) && sent.actual.prompt.includes('<background_element>'));
  await page.locator('#send_textarea').fill(input);
  let f = await actions.open();
  const activeLayout=await f.evaluate(()=>({host:parent.document.querySelector('#living-japan-viewport').dataset.layout,
    app:LivingJapanView.ui.layout,template:document.body.dataset.layout}));
  assert.equal(activeLayout.host,layout);assert.equal(activeLayout.app,layout);
  const el = selector=>f.locator(selector).filter({visible:true}).first();
  const click = async selector=>{const node=el(selector);if(layout==='mobile')await node.tap();else await node.click();};
  const displayed = async (filter)=>{
    await click('[data-lj-diag-filter="'+filter+'"]');
    while (await el('[data-lj-diag-action="more"]').count()) await click('[data-lj-diag-action="more"]');
    return f.locator('.check11-row-v4:visible,.lj-diag-row-v4:visible').evaluateAll(rows=>rows.map(n=>({
      id:n.dataset.diagRowId,kind:n.dataset.diagKind,layer:n.querySelector('.lj-layer-chip')?.dataset.layer,
      name:n.querySelector('.check11-name>strong,.lj-diag-title-line>.name')?.innerText,
      state:n.querySelector('.check11-status,.tag')?.innerText,
      source:n.querySelector('.check11-source,.meta')?.innerText,reason:n.querySelector('.check11-reason,.reason')?.innerText
    })));
  };
  async function readMode(kind) {
    const record = await f.evaluate(k=>{
      const ui=LivingJapanView.ui;
      return k==='calendar'?ui.storyCalendar.result:k==='actual'?ui.bridge.session.runtime.getLastActualInjection():ui.bridge.session.runtime.getLastPreview();
    },kind);
    assert(record.prompt.includes('<background_element>'));
    const included=await displayed('injected'),closed=await displayed('closed'),all=await displayed('all');
    const expected = record.diagnostics.livingAreaExpansion?.outputContexts || [];
    const groupNames=expected.map(row=>row.name);
    for (const context of expected) {
      assert(record.prompt.includes('### 【'+context.name+'】'),context.name+'标题');
      assert(included.some(row=>row.name===context.name),kind+'缺少空间行 '+context.name);
    }
    const pids = new Set(record.packageIds), data=await f.evaluate(ids=>{
      const wanted=new Set(ids);return Object.fromEntries(LivingJapanView.ui.engine.data.packages.filter(p=>wanted.has(p.id)).map(p=>[p.id,{place:p.placeId,anchor:p.materialAnchor}]));
    },record.packageIds);
    const materialIds = record.packageIds.filter(id=>!data[id]?.anchor && (!data[id]?.place || /^LJ_PEX_|^LJ_FRAGMENT_/.test(id)));
    const actualIds=new Set(included.map(row=>row.id));
    for(const id of materialIds)assert(actualIds.has(id),kind+'缺少词条 '+id);
    const spatial=record.diagnostics.livingAreaExpansion.sections.map(s=>({layer:s.layer,owner:s.ownerName,out:s.outputIds.length,reason:s.hiddenReason,filtered:s.filteredByIntroducedOnly}));
    for(const row of all.filter(r=>r.kind==='expansion' && r.reason.includes('「只列有介绍或已收藏」'))) {
      assert.equal(row.state,row.reason.includes('实际 0 处')?'筛选后收起':'部分筛除');
    }
    for(const row of included.filter(x=>x.kind==='material'||x.kind==='exclusive'||x.kind==='legacy'))assert(pids.has(row.id),kind+'错误点亮 '+row.id);
    return {mode:kind,recordStatus:record.status||'calendar',promptSha256:hash(record.prompt),promptChars:record.prompt.length,groupNames,packageIds:record.packageIds,
      materialIds,spatial,shown:included,closed,other:all.filter(row=>row.kind==='expansion'&&!closed.some(x=>x.id===row.id))};
  }
  await click('[data-go="diagnostic"]');
  await click('[data-lj-diag-record="actual"]');
  const actual=await readMode('actual');
  const shots={desktop:'诊断-横版-中央区关闭.png',portrait:'诊断-电脑竖版-实际带出.png',mobile:'诊断-手机-筛空去向.png'};
  if(layout==='portrait') {
    await displayed('injected');
    await page.screenshot({path:path.join(dir,shots[layout])});
  }
  if(layout==='mobile') {
    await displayed('all');
    const query=el('[data-lj-diag-query]');
    await query.fill('只列有介绍');
    await el('[data-diag-kind="expansion"]').waitFor();
    await query.blur();
    await page.screenshot({path:path.join(dir,shots[layout])});
    await query.fill('');
  }
  await click('[data-lj-diag-action="preview"]:not(:disabled)');
  await f.waitForFunction(()=>document.querySelector('[data-lj-diag-record="preview"][aria-pressed=true]') && LivingJapanView.ui.bridge.session.runtime.getLastPreview()?.prompt);
  const preview=await readMode('preview');
  await click('[data-story-peek-toggle]');
  await el('.lj-calendar').waitFor();
  await f.waitForFunction(()=>document.querySelector('.lj-calendar')?.inert===false);
  if(await el('[data-cal-return]').count())await click('[data-cal-return]');
  await click('[data-cal-day="'+day+'"]');
  await f.waitForFunction(()=>LivingJapanView.ui.storyCalendar.result?.packageIds,null,{timeout:45000});
  const plan=await f.evaluate(()=>{const r=LivingJapanView.ui.storyCalendar.result;return {ids:r.packageIds,focus:r.diagnostics.emittedPlaces,blocks:r.diagnostics.livingAreaExpansion?.outputContexts};});
  await click('[data-story-peek-action="diagnostic"]');
  await el('[data-lj-diag-record="calendar"][aria-pressed=true]').waitFor();
  const calendar=await readMode('calendar');
  assert.deepEqual(plan.ids,calendar.packageIds);
  assert(plan.focus.length && plan.blocks.length);
  const proof={layout,activeLayout,viewport:page.viewportSize(),host:'8964；隔离宿主写入与模型回包',input,actual,preview,calendar,
    plan:{packageIds:plan.ids,emittedPlaces:plan.focus,blocks:plan.blocks},actualModelRequest:true,screenshot:shots[layout]};
  if (layout==='desktop') {
    const toy='04CL6',city=await f.evaluate(async id=>(await LivingJapanView.ui.bridge.catalog.resolve(id)).adminPath.at(-1),toy);
    const cases=[
      ['行政区关闭',input,{groups:{['LJ_ADMIN_PLACE_'+city]:false}},'closed',/全组地点开关已关闭/],
      ['室内词条层关闭',input,{layers:{IN:false}},'closed',/分支已关闭|词条层开关/],
      ['地点正文关闭',input,{placeSwitches:{[toy]:false}},'closed',/单独关掉/],
      ['不展开下辖',input,{placeExpansion:{members:'off'}},'closed',/下辖地点.*开关已关闭/],
      ['真实类别同类参考','2021年11月20日17:00 大雪 东京都 千代田区 丸之内仲通周边 JP Tower KITTE丸之内 KITTE GRANCHE 拉面激战区 東京スタイルみそらーめん ど・みそ。',{},'injected',/同类参考/],
      ['正式活动出场','2021年3月3日 下午3点 晴朗 东京都 中央区 博品馆TOY PARK银座本店',{},'injected',/女儿节|雏祭/],
      ['手工挂接与专属',input,{},'injected',/地点挂接/]
    ];
    proof.cases=[];
    for(const [name,text,settings,filter,match] of cases) {
      const prepared={groups:{['LJ_ADMIN_PLACE_'+city]:true},layers:{IN:true},placeSwitches:{[toy]:true},...settings};
      await actions.newChat(prepared);
      if(name==='手工挂接与专属') await page.evaluate(async toy=>{
        const b=await LivingJapanReady,rt=b.session.runtime,id='r30-diag-bind',cat='r30-diag-cat';
        const lib=b.store.read().materialLibrary || {};
        for(const field of ['categories','fragments','places','bindings'])lib[field]||={};
        lib.categories[cat]={id:cat,name:'诊断测试分类',layer:'EX'};
        lib.fragments[id]={id,categoryId:cat,regionId:'@any',title:'诊断挂接条目',body:'可核对的手工挂接内容。',enabled:true};
        lib.places[toy]={id:toy,name:(await b.catalog.resolve(toy)).name};
        lib.bindings[id]={id,entityId:toy,categoryId:cat,enabled:true};
        await rt.saveMaterialLibrary(lib);
        const existing=b.session.engine.placeExclusiveEntriesFor(toy,b.store.read());
        await rt.savePlaceExclusiveEntries(toy,[...existing,{id:'r30-diag-own',placeId:toy,title:'诊断专属条目',body:'可核对的专属内容。',enabled:true}]);
      },toy);
      const result=await actions.send(text,text+'。');
      f=await actions.open();await click('[data-go="diagnostic"]');await click('[data-lj-diag-record="actual"]');
      const shown=await displayed(filter),matched=shown.filter(r=>match.test(r.name+' '+r.reason+' '+r.source));
      assert(matched.length,name+' '+JSON.stringify(result.actual.diagnostics.switchSnapshot)+'：'+JSON.stringify(shown).slice(0,1300));
      if(name==='行政区关闭') {
        assert.equal(shown.filter(row=>row.kind==='expansion').length,0);
        await page.screenshot({path:path.join(dir,shots[layout])});
      }
      if(name==='正式活动出场')assert(matched.some(row=>row.layer==='EV'&&result.actual.packageIds.includes(row.id)),JSON.stringify({matched,ids:result.actual.packageIds}));
      if(name==='真实类别同类参考')assert(matched.some(row=>row.layer==='IN'&&result.actual.packageIds.includes(row.id)));
      if(name==='手工挂接与专属'){
        assert(result.actual.prompt.includes('可核对的手工挂接内容。')&&result.actual.prompt.includes('可核对的专属内容。'));
        assert(matched.some(row=>row.layer==='EX'&&row.source.includes('全局词条')));
        const exclusive=shown.find(row=>row.kind==='exclusive'&&row.name==='诊断专属条目');
        assert(exclusive && exclusive.source.includes('专属'));matched.push(exclusive);
      }
      proof.cases.push({name,filter,visibleCount:shown.length,matched});
    }
  }
  const reportFile=path.join(dir,'诊断-'+layout+'.json');
  fs.writeFileSync(reportFile,JSON.stringify(proof,null,1)+'\n');
  return {reportFile};
};

if(require.main===module && process.argv[2]==='--place-receipt'){
  const os=require('node:os');
  const load=(phase,layout)=>JSON.parse(fs.readFileSync(path.join(os.tmpdir(),'lj-r30-diag-place-'+phase+'-'+layout+'.json')));
  const before=load('before','desktop'),fields=({key,actual,card,disclosed,screenshot,verified,channelSame,received,requestDigest})=>({key,actual,card,disclosed,screenshot,verified,channelSame,received,requestDigest});
  const proof={method:'8964真实发送，独立读写环境和本机收件。在「诊断 → 上一轮实际发送 → 会带出」读取所在地点，再点开「读取通道」逐项核对。',scenarios:before.cases.map(({key,history,text,winner,before,prefix,missing})=>({key,history,text,winner,earlier:before,prefix,tagExcluded:missing})),
    before:{layout:'desktop',profileUnchanged:before.transport?.unchanged,cases:before.cases.map(x=>({...fields(x),rawCandidateReasons:x.suppressed.reduce((m,v)=>(m[v.reason]=(m[v.reason]||0)+1,m),{})}))},after:{}};
  for(const layout of ['desktop','portrait','mobile']){const r=load('after',layout);
    proof.after[layout]={profileUnchanged:r.transport?.unchanged,cases:r.cases.map(fields)};
    assert.equal(r.cases.length,proof.scenarios.length);assert.ok(r.transport?.unchanged && r.cases.every(c=>c.verified),layout+' 有未核合的实际地点或页面显示');}
  const file=path.join(__dirname,'../docs/轮次交接/assets/round30/11/聊天地点替代与地址前缀实测.json');fs.writeFileSync(file,JSON.stringify(proof,null,2)+'\n');console.log(file);
}
