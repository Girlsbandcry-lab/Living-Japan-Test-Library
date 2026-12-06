'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {spawnSync,execFileSync}=require('node:child_process');
const {assertDialogRecord}=require('./audit-round30-host-rounds.cjs');
const candidateVersion=process.env.LJ_R37_VERSION || '20261204.4';
const dir=path.resolve(__dirname,'../docs/轮次交接/assets/round37',process.env.LJ_R37_EVIDENCE || '.');
const file=path.join(dir,'8964-真实聊天与地图.json');
const origin='http://127.0.0.1:8964',ext='/scripts/extensions/third-party/Living-Japan/';
const raw='地点：神奈川县川崎市中原区元住吉一户建·一楼起居室\n天气：晴朗\ntime:2024.06.11.星期二☆17:40-18:20';
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
async function catalogState(){
 const j=await (await fetch(origin+ext+'manifest.json',{cache:'no-store'})).json();
 const data=Buffer.from(await (await fetch(origin+'/user/files/living-japan-region-packs.json',{cache:'no-store'})).arrayBuffer());
 const reg=JSON.parse(data);
 return {version:j.version,registryHash:hash(data),chunks:Object.keys(reg.chunks).length,packs:Object.fromEntries(Object.entries(reg.packages).map(([id,p])=>[id,{version:p.installed.version,enabled:p.enabled}]))};
}
async function host(h){
 const {page,actions}=h;
 fs.mkdirSync(dir,{recursive:true});
 const baseline=await catalogState();
 const report={host:origin,baseline},save=()=>fs.writeFileSync(file,JSON.stringify(report,null,2)+'\n');
 const counter={remote:0,chunkReads:0,packWrites:0};
 page.on('request',q=>{const u=new URL(q.url());if(!['http:','https:'].includes(u.protocol))return;
  if(u.origin!==origin && /chunk|pack|material/i.test(u.pathname))counter.remote++;
  if(/\/user\/files\/living-japan-pack-[a-f\d]+\.json\.gz/.test(u.pathname))counter.chunkReads++;
  if(u.pathname.endsWith('/api/files/upload')){const t=q.postDataJSON();if(/^living-japan-(pack-|region-packs)/.test(t?.name||''))counter.packWrites++;}
 });
 if(baseline.version==='20261204.3'){
  await actions.newChat({historyDepth:2,masterEnabled:true});
  const sent=await actions.send(raw,'他们留在起居室聊着天。'),r=sent.actual;
  report.before={direct:r.diagnostics.placeMatch?.directPlaceIds||[],prompt:r.prompt,clock:r.diagnostics.restoredStoryState?.clockEndpoint,ids:r.packageIds};
  save();console.log('R37 actual .3 scene captured');
  for(let spins=0;spins<240;spins++){
   const version=(await (await fetch(origin+ext+'manifest.json',{cache:'no-store'})).json()).version;
   if(version===candidateVersion&&fs.existsSync(path.join(os.tmpdir(),'lj-r37-host-ready.flag')))break;
   await new Promise(r=>setTimeout(r,3000));
  }
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.LivingJapanBridge?.session?.runtime?.isBooted(),null,{timeout:95000});
  await page.evaluate(async()=>{const h=await import('/scripts/horde.js');h.horde_settings.models=['LivingJapanLocalAudit'];await h.getHordeModels(true);});
 }else if(fs.existsSync(file)){
  const previous=JSON.parse(fs.readFileSync(file));
  if(previous.baseline?.version==='20261204.3'){report.baseline=previous.baseline;report.before=previous.before;}
 }
 report.candidate=await catalogState();assert.equal(report.candidate.version,candidateVersion);
 await auditScenes({h,report,dir,raw,save,hash});
 report.network=counter;assert.equal(counter.remote,0);assert.equal(counter.packWrites,0);assert.equal(report.baseline.registryHash,report.candidate.registryHash);save();return {reportFile:file};
}

async function auditScenes({h,report,dir,raw,save}){
 const {page,actions}=h;
 const visible=(f,s)=>f.locator(s).filter({visible:true}).first();
 const cases=report.cases=[];
 async function send(title,text,overrides={}){
  await actions.newChat({historyDepth:2,masterEnabled:true,...overrides});
  let preview;
  if(title==='原报三行'){
   await page.locator('#send_textarea').fill(text);
   const preFrame=await actions.open();
   const original=await page.evaluate(async()=>({floor:SillyTavern.getContext().chat.length,record:await LivingJapanBridge.session.preview()}));
   const view=await assertDialogRecord(preFrame,'preview',original.record.prompt);
   assert.equal(view.prompt,original.record.prompt);
   const query=visible(preFrame,'[data-lj-diag-query]');await query.fill('一户建');
   const panelRows=preFrame.locator('[data-diag-row-id]:visible').filter({hasText:'现代都市三层小户建'});
   await panelRows.nth(1).waitFor({timeout:12000});
   const labels=await panelRows.evaluateAll(nodes=>nodes.map(n=>({id:n.dataset.diagRowId,text:n.innerText})));
   assert.equal(labels.length,2);assert(labels.every(x=>x.text.includes('会带出')));
   const d=original.record.diagnostics;
   preview={input:text,floor:original.floor,date:d.restoredStoryState.date,clock:d.restoredStoryState.clockEndpoint,
    focus:d.placeMatch.directPlaceIds,labels,prompt:view.prompt,visibleMatches:true,
    selected:d.materialPipeline.selected.filter(x=>labels.some(y=>y.id===x.packageId)).map(x=>({id:x.id,packageId:x.packageId}))};
   report.preview=preview;save();
   await page.screenshot({path:path.join(dir,'元住吉-当前聊天会带出.png')});await query.fill('');
  }
  const turn=await actions.send(text,'他们留在原处继续说话。'),a=turn.actual,d=a.diagnostics,story=d.restoredStoryState;
  const f=await actions.open(), ui=await assertDialogRecord(f,'actual',a.prompt);
  const row={title,input:text,focus:d.placeMatch?.directPlaceIds||[],date:story.date,clock:story.clockEndpoint,weather:story.weather,
    transmittedMatches:turn.outgoing.match(/<background_element>[\s\S]*?<\/background_element>/)?.[0]===a.prompt,
    visiblePromptMatches:ui.prompt===a.prompt,prompt:a.prompt,ids:a.packageIds,
    expansion:(d.livingAreaExpansion?.sections||[]).map(x=>({owner:x.ownerId,layer:x.layer,ids:x.outputIds})),applied:d.materialPipeline?.selected||[],hits:d.materialPipeline?.keywordMatches||[],events:turn.events.map(x=>x.name)};
  if(preview){
   const floor=turn.floors.find(row=>row.role==='user'&&row.text===text);
   assert.equal(floor.index,preview.floor);preview.actualUserFloor=floor.index;
   preview.sameFocus=JSON.stringify(preview.focus)===JSON.stringify(row.focus);assert(preview.sameFocus);
   preview.sameFinalTime=JSON.stringify(preview.clock)===JSON.stringify(row.clock);assert(preview.sameFinalTime);
   preview.samePrompt=preview.prompt===row.prompt;assert(preview.samePrompt,'同一原报草稿预览与实际发送的全文');
   preview.sameGenericArticles=preview.selected.every(x=>row.applied.some(y=>x.id===y.id));assert(preview.sameGenericArticles);
  }
  row.genericDecisions=(d.materialPipeline?.evaluated||[]).filter(item=>item.genericFallback).map(({id,categoryId,layer,reason,selected})=>({id,categoryId,layer,reason,selected}));
  const section=d.livingAreaExpansion?.sections?.find(x=>x.layer==='in');
  row.listedChildren=await f.evaluate(async ids=>Promise.all(ids.map(async id=>{const r=await LivingJapanView.ui.bridge.catalog.resolve(id);return {id,name:r?.name,category:r?.materialTypeId||r?.typeId};})),section?.outputIds||[]);
  row.childCounts=section&&{candidates:section.totalCandidateCount,eligible:section.eligibleCount,pools:section.sourcePools,selected:section.outputIds.length,limit:section.limit};
  cases.push(row);save();assert(row.transmittedMatches && row.visiblePromptMatches);
  await visible(f,'[data-lj-diag-tab="results"]').click();
  await f.locator('[data-diag-row-id]').first().waitFor({timeout:15000});
  row.diagnosticRows=await f.locator('[data-diag-row-id]').evaluateAll(nodes=>nodes.map(e=>({id:e.dataset.diagRowId,kind:e.dataset.diagKind,text:e.textContent.trim().slice(0,220)})));
  save();console.log('R37:',title,row.focus,'len',a.prompt.length);
  return {f,row};
 }
 const a=await send('原报三行',raw);
 const materialRows=a.row.diagnosticRows.filter(x=>x.text.includes('现代都市三层小户建') && x.text.includes('已带出'));
 assert.equal(materialRows.length,2,'常设与晚间两条实际诊断');
 const filter=visible(a.f,'[data-lj-diag-query]');await filter.fill('一户建');await visible(a.f,'[data-diag-row-id="'+materialRows[0].id+'"]').waitFor();
 await page.screenshot({path:path.join(dir,'元住吉-实际诊断.png')});
 a.row.readers=[];
 for(const selected of materialRows){
  const opener=visible(a.f,'[data-diag-row-id="'+selected.id+'"] [data-lj-diag-package]');
  await opener.click();
  const article=visible(a.f,'article.text-view');
  await article.waitFor({timeout:18000});
  const body=(await article.innerText()).trim();
  const exact=a.row.prompt.includes(body),withoutBlankLines=value=>value.split(/\r?\n/).filter(line=>line.trim()).join('\n');
  const sameParagraphs=withoutBlankLines(a.row.prompt).includes(withoutBlankLines(body));
  a.row.readers.push({id:selected.id,title:selected.text.split('场馆店铺')[0],body,fullTextInPrompt:exact,sameParagraphs});save();
   if(report.preview){
   const shownInPreview=withoutBlankLines(report.preview.prompt).includes(withoutBlankLines(body));
   assert(shownInPreview,'当前预览没有对应的正式全文 '+selected.id);
   const record=report.preview.selected.find(x=>x.packageId===selected.id);
   assert(record);record.readerParagraphsMatch=shownInPreview;record.readerVerbatim=report.preview.prompt.includes(body);save();
  }
 assert(body.length>30&&sameParagraphs,'正式正文与实际提示词不一致 '+selected.id);
  if(selected.text.includes('晚间'))await page.screenshot({path:path.join(dir,'晚间一户建-词条全文.png')});
  const back=visible(a.f,'[data-reader="close"]');if(await back.count())await back.click();
  await visible(a.f,'[data-go="diagnostic"]').click();await visible(a.f,'[data-lj-diag-tab="results"]').click();
  await visible(a.f,'[data-lj-diag-query]').fill('一户建');
 }
 await visible(a.f,'[data-lj-diag-query]').fill('');

 const b=await send('同场加拉面店和钱汤',raw+'\n晚饭想去附近的拉面店，顺便找家钱汤泡澡。');
 const suffix=await send('结构化地址内同时提三类',raw.replace('一户建·一楼起居室','一户建·一楼起居室，附近有拉面店和钱汤'));
 const standalone=await send('只提钱汤',raw.replace('一户建·一楼起居室','的钱汤'));
 assert(standalone.row.applied.some(x=>x.genericFallback),'单提钱汤应选入泛称正文');
 const attached=await send('类别限额为零与总数上限',raw+'\n晚饭想去附近的拉面店，顺便找家钱汤泡澡。',{placeExpansion:{members:'all',memberLimit:6,memberPerCategory:1,memberSceneQuotas:true},peerPlaceQuotas:{'in.dining.noodles.ramen':0,'in.culture-leisure.sports-onsen.sento':0}});
 assert(attached.row.listedChildren.length<=6,'下辖总名额');assert(!attached.row.listedChildren.some(x=>['in.dining.noodles.ramen','in.culture-leisure.sports-onsen.sento'].includes(x.category)),'分类零名额');
 for(const {row} of [b,suffix]){
   assert.deepEqual(new Set(row.hits.map(x=>x.trigger)),new Set(['一户建','拉面店','钱汤']));
   assert(row.listedChildren.some(x=>x.category==='in.dining.noodles.ramen'));
   assert(row.listedChildren.some(x=>x.category==='in.culture-leisure.sports-onsen.sento'));
   const admitted=row.applied.filter(x=>x.genericFallback);
   assert.equal(admitted.length,2);
   for(const s of admitted)assert(row.diagnosticRows.some(x=>x.id===s.packageId&&x.text.includes('钱汤')));
   assert(row.genericDecisions.some(x=>x.reason==='generic_venue_limit'));
 }
 assert(standalone.row.hits.every(x=>x.trigger==='钱汤')&&standalone.row.hits.length>0);
 if(process.env.LJ_R37_BASE_ONLY==='1')return;
 await auditEditor({h,send,raw,report,dir,save,visible});
}

async function auditEditor({h,send,raw,report,dir,save,visible}){
 const {actions,page}=h, f=await actions.open(), v=s=>visible(f,s);
 await v('[data-mode-switch="author"]').click();
 await v('[data-go="map"]').click();
 await v('[data-map-query]').fill('元住吉一带');
 await v('[data-lj-map="search-choose"][data-map-entity="0BL0X"]').click();
 await v('[data-go="region"]').click();
 await v('[data-action="browse-add"]').click();
 await v('[data-place-field="name"]').fill('东仪宅');
 const aliases=v('[data-place-field="searchAliases"]');
 if(await aliases.count()) await aliases.fill('东仪家');
 else await v('[data-place-field="fullNames"]').fill('东仪宅\n东仪家');
 await v('[data-place-parent-query]').fill('木月北部住宅街');
 await v('[data-place-edit="parent-search"]').click();
 const parent=f.locator('[data-place-edit="parent"]:visible').filter({hasText:'木月北部住宅街'}).first();await parent.waitFor({timeout:30000});
 const parentId=await parent.getAttribute('data-id'); const parentInfo=await f.evaluate(async id=>{const row=await LivingJapanView.ui.bridge.catalog.resolve(id);return {id:row.id,name:row.name,parentId:row.parentId,related:row.related?.filter(x=>x.kind==='within')};},parentId);assert.equal(parentInfo.name,'木月北部住宅街');
 await parent.click();
 await v('[data-place-edit="open-type-sheet"]').click();
 await v('[data-type-query]').fill('一户建');
 await v('[data-type-option="in.living-work.housing-interior.ikkodate"]').click();
 await v('[data-place-edit="pick"]').click();
 const canvas=v('.lj-map-surface canvas');await canvas.waitFor();
 const box=await canvas.boundingBox();await canvas.click({position:{x:Math.round(box.width*.5),y:Math.round(box.height*.48)}});
 await v('[data-lj-map="pick-confirm"]').click();
 await v('[data-place-edit="tab"][data-tab="text"]').click();
 await v('[data-place-field="summary"]').fill('元住吉的东仪家。');
 const id=await f.evaluate(()=>LivingJapanView.ui.state.placeEditor.id);
 await v('[data-place-edit="tab"][data-tab="data"]').click();
 await v('[data-place-field="searchAliases"],[data-place-field="fullNames"]').waitFor();
 await page.screenshot({path:path.join(dir,'作者-东仪宅保存前.png')});
 await v('[data-place-edit="save"]').click();
 await f.waitForFunction(()=>!LivingJapanView.ui.state.placeEditor,null,{timeout:25000});
 const verified=await f.evaluate(async id=>{
  const row=await LivingJapanView.ui.bridge.catalog.resolve(id);
  return {id:row.id,name:row.name,aliases:row.searchAliases,fullNames:row.fullNames,parentId:row.parentId,coordinates:row.coordinates};
 },id);
 report.author={...verified,parentInfo};save();assert.equal(verified.parentId,parentId);
 const before=await send('自建别名在地址后',raw.replace('元住吉一户建','元住吉·东仪家'));
 const after=await send('自建别名在括号地址前',raw.replace('神奈川县川崎市中原区元住吉一户建·一楼起居室','东仪家（神奈川县川崎市中原区元住吉）'));
 for(const {row} of [before,after]){
  assert.deepEqual(row.focus,[id]);assert(!row.applied.some(x=>x.genericFallback));
  assert(row.applied.some(x=>x.entityId===id&&x.typeReference));
 }
}

async function auditUpgrade({page,actions}) {
 const file=upgradeFile;
 const oldRoot=path.resolve(__dirname,'..');
 const former=process.env.LJ_R37_UPGRADE_FROM || 'be4e96be';
 const previousVersion=JSON.parse(execFileSync('git',['-C',oldRoot,'show',former+':manifest.json'])).version;
 fs.mkdirSync(dir,{recursive:true});
 const prefix=ext;
 const report={host:origin,previousCommit:former,stages:[]},save=()=>fs.writeFileSync(file,JSON.stringify(report,null,2)+'\n');
 const changed=new Map();let phase;
 const matcher=u=>u.origin===origin&&u.pathname.toLowerCase().includes(prefix.toLowerCase());
 await page.route(matcher,async route=>{
   const rel=decodeURIComponent(new URL(route.request().url()).pathname).split(/\/living-japan\//i).at(-1);
   if(phase?.label!=='同窗回放原版' || !/^(?:manifest\.json|index\.js|style\.css|(?:ui|src)\/[^?#]+\.(?:js|css|html))$/.test(rel))return route.fallback();
   if(!changed.has(rel))changed.set(rel,execFileSync('git',['-C',oldRoot,'show',former+':'+rel],{maxBuffer:8*1024*1024}));
   phase.oldFiles++;return route.fulfill({status:200,contentType:rel.endsWith('.js')?'text/javascript':rel.endsWith('.css')?'text/css':rel.endsWith('.html')?'text/html':'application/json',body:changed.get(rel)});
 });
 page.on('request', req=>{
   if(!phase)return;const u=new URL(req.url());
   if (/^https?:$/.test(u.protocol)&&u.origin!==origin) phase.external.push(u.host);
   if(/\/user\/files\/living-japan-pack-[a-f0-9]+\.json\.gz$/i.test(u.pathname))phase.localChunks++;
   if(/\/api\/files\/upload$/.test(u.pathname)){const data=req.postDataJSON();if(/^living-japan-(pack-|region-packs)/.test(data?.name||''))phase.packageWrites++;}
 });
 const registry=async()=>{const r=await fetch(origin+'/user/files/living-japan-region-packs.json');const buf=Buffer.from(await r.arrayBuffer()),v=JSON.parse(buf);return {hash:require('node:crypto').createHash('sha256').update(buf).digest('hex'),packs:Object.fromEntries(Object.entries(v.packages).map(([id,p])=>[id,p.installed.version])),chunks:Object.keys(v.chunks).length};};
 for(const [label,wanted] of [['同窗回放原版',previousVersion],['同窗刷新实际候选',candidateVersion]]){
   phase={label,external:[],localChunks:0,packageWrites:0,oldFiles:0};report.stages.push(phase);
   await page.reload({waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>window.LivingJapanBridge?.session?.runtime?.isBooted(),null,{timeout:95000});
   await page.evaluate(async()=>{const h=await import('/scripts/horde.js');h.horde_settings.models=['LivingJapanLocalAudit'];await h.getHordeModels(true);});
   const f=await actions.open(),v=s=>f.locator(s).filter({visible:true}).first();
   if(!await v('[data-lj-settings-tab="backup"]').count())await v('#settingsButton,.tools7 button[title="设置"]').click();
   await v('[data-lj-settings-tab="backup"]').click();
   await f.waitForFunction(ver=>document.querySelector('[data-program-update-note]')?.textContent.includes(ver),wanted,{timeout:20000});
   phase.versionNote=await v('[data-program-update-note]').innerText();
   phase.registry=await registry();save();console.log(label,phase.versionNote,phase.localChunks,phase.packageWrites);
   if(label==='同窗回放原版'){assert(phase.oldFiles>5);continue;}
   await page.screenshot({path:path.join(dir,'版本与资料-备份说明.png')});
   await v('[data-settings-action="workflow-all"]').click();
   const root=page.locator('#living-japan-workflow-tour');await root.waitFor({timeout:15000});
   const choices=root.locator('[data-workflow-role]');report.guide={choices:await choices.allInnerTexts()};assert.equal(report.guide.choices.length,2);
   await root.locator('[data-workflow-role="user"]').click();
   const el=root.locator('iframe');await el.waitFor({timeout:25000});const frame=await (await el.elementHandle()).contentFrame();
   await frame.waitForFunction(()=>window.workflowDemo?.progress.stepIndex>=0,null,{timeout:60000});
   report.guide.chapter=await frame.locator('#workflowTitle').innerText();assert(report.guide.chapter.trim());save();
   await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.LivingJapanBridge?.session?.runtime?.isBooted(),null,{timeout:95000});
   await page.evaluate(async()=>{const h=await import('/scripts/horde.js');h.horde_settings.models=['LivingJapanLocalAudit'];await h.getHordeModels(true);});
   await actions.newChat({masterEnabled:true,historyDepth:2});const sent=await actions.send('地点：神奈川县川崎市中原区元住吉一户建·一楼起居室\n天气：晴朗\ntime:2024.06.11.星期二☆17:40-18:20','我们继续坐在这里。');
   assert(sent.actual.diagnostics.restoredStoryState.clockEndpoint);
   const fresh=await actions.open(), visible=s=>fresh.locator(s).filter({visible:true}).first();
   await visible('[data-story-peek-toggle]').click();await fresh.waitForFunction(()=>document.querySelector('.lj-calendar')?.inert===false);
   if(await visible('[data-cal-return]').count())await visible('[data-cal-return]').click();
   await visible('[data-cal-day="11"]').click();
   await fresh.waitForFunction(()=>LivingJapanView.ui.storyCalendar.result?.packageIds,null,{timeout:45000});
   report.calendar=await fresh.evaluate(()=>({params:LivingJapanView.ui.storyCalendar.params,ids:LivingJapanView.ui.storyCalendar.result.packageIds,excerpt:document.querySelector('.lj-calendar').innerText.slice(0,600)}));
   save();
   const currentDay={...report.calendar};
   const eventButton=visible('.lj-calendar [data-cal-day].has-event');
   for(let months=0;months<6&&!await eventButton.count();months++){
     await visible('[data-cal-month="1"]').click();
   }
   if(await eventButton.count()){
     const dayName=await eventButton.getAttribute('aria-label');await eventButton.click();
     await fresh.waitForFunction(()=>LivingJapanView.ui.storyCalendar.result?.packageIds,null,{timeout:45000});
     report.calendar={currentDay,selectedDay:dayName,trial:await fresh.evaluate(()=>({params:LivingJapanView.ui.storyCalendar.params,ids:LivingJapanView.ui.storyCalendar.result.packageIds,excerpt:document.querySelector('.lj-calendar').innerText.slice(-450)}))};
   }
   assert(currentDay.params && currentDay.excerpt.includes('日'),'实开小日历且可手选日期');
   if(await visible('.lj-cal-output>summary').count()){
     await visible('.lj-cal-output>summary').click();
     await fresh.waitForFunction(()=>LivingJapanView.ui.storyCalendar.result?.prompt,null,{timeout:45000});
     report.calendar.promptChars=await visible('.lj-cal-output pre').evaluate(el=>el.textContent.length);
   } save();await page.screenshot({path:path.join(dir,'故事小日历-冬至试算.png')});
 }
 assert.equal(report.stages[0].registry.hash,report.stages[1].registry.hash);
 assert(report.stages.every(s=>s.packageWrites===0 && s.external.length===0 && s.localChunks>0));
 save();return {reportFile:file};
}

const upgradeFile=path.join(dir,'8964-升级导览与小日历.json');
const upgrade=process.argv.includes('--upgrade')||process.env.LJ_R37_UPGRADE==='1';
module.exports=upgrade?auditUpgrade:host;
if(require.main===module){
 const r=spawnSync(process.execPath,[path.join(__dirname,'audit-settings-runtime.cjs'),'desktop','round30-host'],{
   stdio:'inherit',env:{...process.env,LJ_R37_UPGRADE:upgrade?'1':'0',LJ_ROUND30_DRIVER:__filename,LJ_ROUND30_PROOF:upgrade?upgradeFile:file}
 });
 process.exitCode=r.status??1;
}
