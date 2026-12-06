'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const layout = process.argv[2] || 'desktop';
const theme = process.env.LJ_DELETE_THEME || process.argv[3] || 'day';
const dir = path.join(__dirname, '../docs/轮次交接/assets/round37/删除与原位更新');
const file = path.join(dir,layout+'-'+theme+'.json');
const raw = '地点：神奈川县川崎市中原区元住吉一户建·一楼起居室\n天气：晴朗\ntime:2024.06.11.星期二☆17:40-18:20';
async function audit({page,actions}) {
 fs.mkdirSync(dir,{recursive:true});
 assert.equal((await (await fetch('http://127.0.0.1:8964/scripts/extensions/third-party/Living-Japan/manifest.json')).json()).version,'20261204.5');
 if(layout==='portrait') await page.setViewportSize({width:760,height:1000});
 const core=await fetch('http://127.0.0.1:8964/scripts/extensions/third-party/Living-Japan/src/session.js',{cache:'no-store'});
 const sessionHash=require('node:crypto').createHash('sha256').update(Buffer.from(await core.arrayBuffer())).digest('hex');
 const result={layout,theme,viewport:page.viewportSize(),sessionHash,scenes:[],routes:[],steps:[]};
 const save=()=>fs.writeFileSync(file,JSON.stringify(result,null,2)+'\n');
 const trace=s=>{result.steps.push(s);save();console.log(layout,theme,s)};
 let frame;
 const v=s=>frame.locator(s).filter({visible:true}).first();
 async function open(){frame=await actions.open();return frame;}
 async function click(s){const node=v(s);await node.waitFor({timeout:12000});await node.click({timeout:8000});}
 async function themeMode(){await actions.close();await page.evaluate(async t=>{const b=await LivingJapanReady;await b.store.update(s=>{s.extensionUi||={};s.extensionUi.theme=t;return s;});},theme);await open();result.rendered=await page.evaluate(()=>({layout:document.querySelector('#living-japan-viewport')?.dataset.layout,theme:document.querySelector('#living-japan-viewport')?.dataset.theme}));assert.equal(result.rendered.layout,layout);assert.equal(result.rendered.theme,theme);}
 async function mode(target){
  const direct=v('[data-mode-switch="'+target+'"]');
  if(await direct.count())await direct.click();else{
   if(!await v('[data-settings-common="interfaceMode"]').count()){await click('#settingsButton,[title="设置"],[data-go="setting"],[data-go="settings"]');if(await v('[data-lj-settings-tab="common"]').count())await click('[data-lj-settings-tab="common"]');}
   await v('[data-settings-common="interfaceMode"]').selectOption(target);
  }
  await frame.waitForFunction(m=>document.body.dataset.interfaceMode===m,target,{timeout:18000});
 }
 async function locate(id,children=false){
  await frame.evaluate(async ({id,children})=>{const u=LivingJapanView.ui;await u.showPage('region');const entity=await u.bridge.catalog.resolve(id);if(!entity)throw Error('未找到 '+id);const ok=await LivingJapanView.modules.region.locate(entity,{openPage:true,children});if(ok===false)throw Error('定位失败 '+id);},{id,children});
 }
 async function newPlace(name,parentId,parentName,rich=false){
  await locate(parentId);await click('[data-action="browse-add"]');
  await v('[data-place-field="name"]').fill(name);const alias=v('[data-place-field="searchAliases"]');if(await alias.count())await alias.fill(name+'别称');
  await v('[data-place-parent-query]').fill(parentId);await click('[data-place-edit="parent-search"]');
  await click('[data-place-edit="parent"][data-id="'+parentId+'"]');
  await click('[data-place-edit="open-type-sheet"]');await v('[data-type-query]').fill('一户建');await click('[data-type-option="in.living-work.housing-interior.ikkodate"]');
  await click('[data-place-edit="pick"]');const canvas=v('.lj-map-surface canvas');const box=await canvas.boundingBox();
  await canvas.click({position:{x:Math.round(box.width*.46),y:Math.round(box.height*.49)}});await click('[data-lj-map="pick-confirm"]');
  await click('[data-place-edit="tab"][data-tab="text"]');await v('[data-place-field="summary"]').fill(name+'说明。');
  await v('[data-place-body]').fill(name+'独立正文，走廊尽头有一张长桌。');
  if(rich){await click('[data-place-edit="tab"][data-tab="bindings"]');await click('[data-pm-action="add"]');await v('[data-pm-query]').fill('钱汤');
   const choice=v('[data-pm-choice="in.culture-leisure.sports-onsen.sento"]');await choice.waitFor({timeout:20000});await choice.click();await frame.waitForFunction(()=>document.querySelector('[data-pm-pending-count]')?.textContent==='1',null,{timeout:5000});await click('[data-pm-action="complete"]');}
  const id=await frame.evaluate(()=>LivingJapanView.ui.state.placeEditor.id);
  await click('[data-place-edit="save"]');await frame.waitForFunction(()=>!LivingJapanView.ui.state.placeEditor,null,{timeout:30000});
  return id;
 }
 async function readPlace(id){return frame.evaluate(async id=>{const u=LivingJapanView.ui,b=u.bridge,s=b.store.read(),r=await b.catalog.resolve(id);return {known:Boolean(r),directParent:r?.parentId,raw:s.placeEdits?.created?.[id]?.parentId,links:s.placeEdits?.created?.[id]?.bindings?.length,manual:Object.values(s.materialLibrary?.bindings||{}).filter(x=>x.entityId===id).length};},id);}
 async function exclusive(id,name){
   await locate(id);await v('[data-action="browse-edit"]').click();await click('[data-place-edit="tab"][data-tab="text"]');
   const cmd=async(action,title)=>{await click('.lj-place-editor [data-exclusive-action="'+action+'"]');await v('[data-ex-title]').fill(title);await v('[data-ex-body]').fill(name+'的雨夜回声。');await v('[data-ex-kw]').fill('雨夜回声');await click('[data-ex-save]');await frame.locator('#lj-place-exclusive-editor:visible').waitFor({state:'hidden',timeout:10000});await frame.waitForFunction(text=>{const n=document.querySelector('[data-place-edit="tab"][data-tab="text"][aria-pressed="true"]');return !!n&&[...document.querySelectorAll('.lj-place-editor [data-exclusive-action="edit"]')].some(b=>b.offsetWidth&&b.parentElement.parentElement.innerText.includes(text));},title,{timeout:16000});};
   const title=name+'的条件词条';await cmd('create',title);await cmd('edit',title+'改');assert.equal(await frame.locator('.lj-place-editor [data-exclusive-action="edit"]:visible').count(),1);
   return {title:title+'改',count:1,activeTab:await v('[data-place-edit="tab"][aria-pressed="true"]').getAttribute('data-tab'),visible:(await frame.locator('body').innerText()).split('\n').filter(l=>l.includes(title)||l.includes('专属条件词条')).slice(-7)};
 }
 async function byMap(name,id,expected,remainingId){
  await frame.evaluate(()=>LivingJapanView.ui.showPage('map'));
  const field=v('[data-map-query]');if(!await field.count()){const open=v('[data-lj-map="search"],[data-lj-map="open-search"]');if(await open.count())await open.click();}
  await field.fill(name);if(expected)await v('[data-map-search-row="'+id+'"],[data-map-entity="'+id+'"][data-lj-map="search-choose"]').waitFor({timeout:18000});
  else await v('[data-map-search-row="'+remainingId+'"],[data-map-entity="'+remainingId+'"][data-lj-map="search-choose"]').waitFor({timeout:18000});

  const present=await frame.locator('[data-map-search-row="'+id+'"]:visible,[data-map-entity="'+id+'"][data-lj-map="search-choose"]:visible').count();assert.equal(present>0,expected);return present;
 }
 async function backup(){
   if(!await v('[data-lj-settings-tab="backup"]').count())await click('#settingsButton,[title="设置"],[data-go="settings"]');
   await click('[data-lj-settings-tab="backup"]');await click('[data-settings-action="export"]');
   const anchor=v('[data-settings-backup-download]');await anchor.waitFor({timeout:15000});return anchor.evaluate(async e=>(await fetch(e.href)).json());
 }
 async function route(which){
  const n=which==='editor'?'越桥庭院':'流川庭院',id=await newPlace(n,'0BLE3','木月北部住宅街',true),r={which,id,name:n};result.routes.push(r);trace('建母点'+which);
  const child=await newPlace(n+'别馆',id,n);r.child=child;assert.equal((await readPlace(child)).raw,id);
  await locate(id);await click('[data-action="browse-favorite"][data-id="'+id+'"]');r.mapBefore=await byMap(n,id,true);
  await mode('simple');await locate(id);await frame.locator('[data-action="browse-delete"]:visible,[data-place-edit="delete-place"]:visible').first().waitFor({state:'hidden',timeout:10000});r.simpleDelete=await frame.locator('[data-action="browse-delete"]:visible,[data-place-edit="delete-place"]:visible').count();assert.equal(r.simpleDelete,0);await mode('author');
  r.beforeDelete=await frame.evaluate(id=>{const b=LivingJapanView.ui.bridge,s=b.store.read();const config=s[LivingJapanView.ui.engine.data.settingsKey];return {starred:config.favoritePlaceIds.includes(id),body:JSON.stringify(s.placeBodyOverrides?.[id]||s[LivingJapanView.ui.engine.data.textOverrideKey]||{}).includes('走廊尽头'),bindings:s.placeEdits?.created?.[id]?.bindings?.length||Object.values(s.materialLibrary?.bindings||{}).filter(x=>x.entityId===id).length};},id);
  assert(r.beforeDelete.starred&&r.beforeDelete.body&&r.beforeDelete.bindings>0);r.exclusive=await exclusive(id,n);trace('专属原位新增及改名'+which);
  if(layout==='mobile'&&theme==='night'&&which==='detail')await page.screenshot({path:path.join(dir,'手机夜间-正文页专属更新.png')});
  if(which==='detail'){await click('[data-place-edit="cancel"]');await locate(id);}
  const button=which==='editor'?'[data-place-edit="delete-place"]':'[data-action="browse-delete"][data-id="'+id+'"]';
  await click(button);const confirm=v('[data-choice="delete"]');r.confirmText=await confirm.evaluate(b=>b.closest('dialog,[role="dialog"],.lj-dialog')?.innerText||b.parentElement.parentElement.innerText);
  if(layout==='desktop'&&theme==='day'||layout==='mobile'&&theme==='night'&&which==='editor')await page.screenshot({path:path.join(dir,layout+'-'+theme+'-'+which+'.png')});
  await click('[data-choice="cancel"]');assert((await readPlace(id)).known);await click(button);await click('[data-choice="delete"]');
  await frame.waitForFunction(id=>!LivingJapanView.ui.bridge.store.read().placeEdits?.created?.[id],id,{timeout:22000});
  await frame.waitForFunction(id=>LivingJapanView.ui.state.browser.current===id,'0BLE3',{timeout:18000});
  r.returnState=await frame.evaluate(()=>({current:LivingJapanView.ui.state.browser.current,search:LivingJapanView.ui.state.browser.query,selected:LivingJapanView.ui.state.selectedId,editing:LivingJapanView.ui.state.placeEditor?.id||null}));
  assert(!r.returnState.search&&r.returnState.selected!==id&&!r.returnState.editing);r.childAfter=await readPlace(child);assert.equal(r.childAfter.raw,'0BLE3');assert.equal(r.childAfter.directParent,'0BLE3');r.targetAfter=await readPlace(id);assert(!r.targetAfter.known);
  r.directoryRows=await frame.locator('[data-entity-row="'+id+'"]:visible').count();assert.equal(r.directoryRows,0);
  await click('label:has(#loc10ModifiedOnly),label:has(#regionModifiedOnly)');assert(await v('#loc10ModifiedOnly,#regionModifiedOnly').isChecked());await frame.waitForFunction(id=>[...document.querySelectorAll('[data-entity-row]')].some(x=>x.offsetWidth&&x.dataset.entityRow===id),child,{timeout:18000});
  r.modifiedRows=await frame.locator('[data-entity-row="'+id+'"]:visible').count();assert.equal(r.modifiedRows,0);await click('label:has(#loc10ModifiedOnly),label:has(#regionModifiedOnly)');assert(!await v('#loc10ModifiedOnly,#regionModifiedOnly').isChecked());
  const q=v('#loc10Search,#regionSearch');await q.fill(n);await frame.waitForFunction(id=>[...document.querySelectorAll('[data-result]')].some(x=>x.offsetWidth&&x.dataset.result===id),child,{timeout:18000});r.search=await frame.locator('[data-result="'+id+'"]:visible').count();assert.equal(r.search,0);
  r.mapAfter=await byMap(n,id,false,child);const exported=await backup();r.exportKeys=Object.keys(exported);const json=JSON.stringify(exported);r.exportHasId=json.includes(id);assert(!r.exportHasId,'备份含已删除点编号');assert(json.includes(child));trace('删除并复查完成'+which);
 }
 try{
  await actions.newChat({masterEnabled:true,historyDepth:2});await themeMode();
  if(process.env.LJ_DELETE_EDITOR_ONLY==='1'&&fs.existsSync(file))result.scenes=JSON.parse(fs.readFileSync(file,'utf8')).scenes||[];
  else for(const [key,text] of [['元住吉原报',raw],['完整车站',raw.replace('元住吉一户建·一楼起居室','元住吉站')],['银座画廊',raw.replace('神奈川县川崎市中原区元住吉一户建·一楼起居室','东京都中央区银座的画廊')]]){
   await actions.newChat({masterEnabled:true,historyDepth:2});const sent=await actions.send(text,'他们继续留在原处。');const d=sent.actual.diagnostics;
   const row={key,focus:d.placeMatch.directPlaceIds,clock:d.restoredStoryState.clockEndpoint,selected:d.materialPipeline.selected.filter(x=>x.genericFallback||x.typeReference).map(x=>({id:x.id,fallback:x.genericFallback||false,attached:x.typeReference||false})),macroMatches:sent.outgoing.includes(sent.actual.prompt)};
   assert.deepEqual(row.focus,[{'元住吉原报':'0BL0X','完整车站':'0BL0Y','银座画廊':'048BJ'}[key]]);assert(row.macroMatches);
   if(key==='元住吉原报')assert.equal(row.selected.filter(x=>x.fallback).length,2);result.scenes.push(row);save();
  }
  await open();await mode('author');
  result.protected=[];
  for(const [id,kind] of [['0BLE3','内置'],['07DF2','作者点位']]){
   await locate(id);const detail=await frame.locator('[data-action="browse-delete"]:visible').count();
   await click('[data-action="browse-edit"]');const editor=await frame.locator('[data-place-edit="delete-place"]:visible').count();await click('[data-place-edit="cancel"]');
   const refused=await frame.evaluate(async id=>{try{await LivingJapanView.ui.bridge.session.runtime.deletePlaceEdit(id);return false;}catch(e){return e.message;}},id);
   result.protected.push({id,kind,detail,editor,refused});assert.equal(detail+editor,0);assert.match(refused,/只能删除个人自建点位/);
  }
  await route('editor');await route('detail');result.ok=true;
 }catch(e){result.error=String(e.stack||e);if(frame&&!frame.isDetached())result.visible=(await frame.locator('body').innerText()).slice(-900);if(frame&&!frame.isDetached())result.screenState=await frame.evaluate(()=>({editor:LivingJapanView.ui.state.placeEditor?.id,interfaceMode:document.body.dataset.interfaceMode,parentQuery:document.querySelector('[data-place-parent-query]')?.value,options:document.querySelector('[data-parent-options]')?.innerHTML,ask:document.querySelector('dialog[open]')?.innerText}));save();console.error('R37 deletion:',result.error,result.visible);throw e;}
 save();return {reportFile:file};
}
module.exports=audit;
if(require.main===module){
 fs.mkdirSync(dir,{recursive:true});const run=spawnSync(process.execPath,[path.join(__dirname,'audit-settings-runtime.cjs'),layout,'round30-host'],{stdio:'inherit',env:{...process.env,LJ_DELETE_THEME:theme,LJ_ROUND30_DRIVER:__filename,LJ_ROUND30_PROOF:file}});
 process.exitCode=run.status??1;
}