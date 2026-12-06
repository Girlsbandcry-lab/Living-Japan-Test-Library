'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const layout=process.argv[2];
const dir=path.join(__dirname,'../docs/轮次交接/assets/round30/11');
const short={desktop:'横版',portrait:'电脑竖版',mobile:'手机'}[layout];
const target=process.env.LJ_ROUND30_PROOF || path.join(os.tmpdir(),'lj-expansion-ui-'+layout+'.json');
const row='.set12-row,.set-row';
const sel=k=>'[data-place-expansion="'+k+'"]';
const titles=['上级区域与附近区域','所属片区与附近片区','命中地点及其附近场所','下辖地点','名录筛选范围'];
async function regionButtons({page,actions,hash}){
 const p={layout,method:'8964独立会话，通过地区详情中的按钮完成切换，实际酒馆请求由本机接收。',cases:[],state:''};
 const resume=process.env.LJ_R30_REGION_BUTTONS==='admin';if(resume)p.cases=JSON.parse(fs.readFileSync(target)).cases;
 const save=()=>fs.writeFileSync(target,JSON.stringify(p,null,2)+'\n');p.state='开始';save();
 await actions.newChat();let f=await actions.open();
 const v=s=>f.locator(s).filter({visible:true}).first();
 async function press(s){const b=v(s);await b.waitFor({timeout:12000});await b.click();}
 await press('#settingsButton,.tools7 button[title="设置"]');await press('[data-lj-settings-tab="common"]');
 await v('[data-settings-common="interfaceMode"]').selectOption('author');await press('[data-go="region"]');
 const step=s=>{p.state=s;save();};
 const detail='[data-browse-detail] ';
 const action=k=>detail+'[data-action="'+k+'"]';
 async function go(name,id){
   step('搜索 '+name);
   const root=v('.lj-crumb-link[data-path="[]"]');if(await root.count())await root.click();
   const field=v('#loc10Search,#regionSearch,input[placeholder*="搜索当前目录"]');await field.fill(name);
   const row=id?v('[data-entity-row="'+id+'"] .lj-namebutton'):f.locator('[data-entity-row]:visible .lj-namebutton').filter({hasText:name}).first();
   await row.waitFor({timeout:40000});const choice=await row.innerText();const hit=await row.locator('..').getAttribute('data-entity-row');
   await row.click();await f.locator(detail+'[data-action="browse-map"][data-id="'+hit+'"],'+detail+'[data-action="browse-own-body-switch"][data-id="'+hit+'"],'+detail+'[data-action="browse-hidden"][data-id="'+hit+'"],'+detail+'[data-action="browse-admin-switch"][data-id="'+hit+'"]').first().waitFor({state:'attached',timeout:20000});
   return {name:choice,id:hit};
 }
 async function proof(place,day='2021年11月20日 17:00'){
   const done=await actions.send(day+' '+place,'街上行人慢慢散去。');f=await actions.open();
   const r=done.actual,d=r.diagnostics;return {sha:hash(r.prompt),sent:done.outgoing.includes(r.prompt),source:d.livingAreaExpansion?.outputContexts?.map(x=>x.id),ids:r.packageIds,
    exclusiveSelected:d.placeExclusiveEntries?.selected?.map(x=>x.id),exclusiveRejected:d.placeExclusiveEntries?.blocked?.map(x=>[x.id,x.blocker])};
 }
 async function pair(name,s,read,labelName,compare){
   step('实点 '+name);
   const b=v(s);const before={text:await b.innerText(),status:await read()};await press(s);
   await f.waitForFunction(([sel,old])=>{const btn=[...document.querySelectorAll(sel)].find(n=>n.getClientRects().length);return btn&&btn.innerText!==old;},[s,before.text],{timeout:12000});
   const changed={text:await b.innerText(),status:await read()};
   let paused,restored;
   if(labelName)paused=await proof(labelName);
   await press(s);
   await f.waitForFunction(([sel,t])=>[...document.querySelectorAll(sel)].some(n=>n.getClientRects().length && n.innerText===t),[s,before.text],{timeout:12000});
   const after={text:await b.innerText(),status:await read()};
   if(labelName)restored=await proof(labelName);
   const equal=JSON.stringify(before.status)===JSON.stringify(after.status);
   const item={name,before,changed,after,pass:equal && JSON.stringify(before.status)!==JSON.stringify(changed.status) && (!labelName || paused.sent&&restored.sent),
      ...(labelName?{actualPaused:paused,actualRestored:restored}: {})};
   if(compare)item.comparison=compare(paused,restored);
   p.cases.push(item);save();
 }
 const toy=await go('博品馆TOY PARK银座本店','04CL6');let park,noodle;
 const readState=async s=>v(s).getAttribute('aria-pressed');
 if(!resume){
 await pair('收藏并取消',action('browse-favorite'),()=>readState(action('browse-favorite')));
 await pair('暂停与恢复单点常驻正文',action('browse-own-body-switch'),()=>readState(action('browse-own-body-switch')),'东京都 中央区 博品馆TOY PARK银座本店',(a,b)=>({pausedEmitted:a.source?.includes(toy.id),restoredEmitted:b.source?.includes(toy.id),pausedBody:a.ids.filter(x=>x.includes(toy.id)),restoredBody:b.ids.filter(x=>x.includes(toy.id))}));
 await pair('真正隐藏后恢复',action('browse-hidden'),()=>readState(action('browse-hidden')),'东京都 中央区 博品馆TOY PARK银座本店',(a,b)=>({pausedEmitted:a.source?.includes(toy.id),restoredEmitted:b.source?.includes(toy.id)}));
 park=await go('姆明谷公园','00XXL');
 const exclusive=detail+'[data-exclusive-action="toggle"][data-entry-id="pex_00xxl_02"]';
 if(await v(exclusive).count()===0 && await f.locator(exclusive).count()){
   const link=f.locator(exclusive);const inside=await link.evaluate(e=>Array.from(e.closest('article').querySelectorAll('details')).filter(n=>n.contains(e)&&!n.open).map(n=>n.outerHTML.slice(0,100)));p.exclusiveFold=inside;save();
 }
 await pair('地点专属逐条暂停与恢复',exclusive,()=>v(exclusive).innerText(),'埼玉县 饭能市 姆明谷公园',(a,b)=>({entry:'pex_00xxl_02',paused:a.exclusiveSelected.includes('pex_00xxl_02'),restored:b.exclusiveSelected.includes('pex_00xxl_02')}));
 noodle=await go('東京スタイルみそらーめん ど・みそ');const auto=action('browse-toggle-auto-bind');
 const cat=await v(auto).getAttribute('data-category-id');
 await pair('公共类型词条仅在本处停用后恢复',auto,()=>v(auto).innerText(),'东京都 千代田区 丸之内仲通周边 JP Tower KITTE丸之内 KITTE GRANCHE 拉面激战区 東京スタイルみそらーめん ど・みそ',(a,b)=>({category:cat,off:a.ids.includes('LJ_FRAGMENT_%40F80KUH4UA'),on:b.ids.includes('LJ_FRAGMENT_%40F80KUH4UA')}));
 }
 const adminId=await f.evaluate(async id=>(await LivingJapanView.ui.bridge.catalog.resolve(id)).adminPath.at(-1),toy.id);
 step('进入实际行政区 '+adminId);
 // Open the exact administrative record via a normal directory breadcrumb, preserving like-named wards.
 const canonical=await f.evaluate(async id=>{const c=LivingJapanView.ui.bridge.catalog;const e=await c.resolve(id);return {id:e?.id,name:e?.name,entry:c.browseEntryId(e),location:await c.browseLocation(e)};},adminId);p.adminRecord=canonical;save();
 const root=v('.lj-crumb-link[data-path="[]"]');if(await root.count())await root.click();
 const search=v('#loc10Search,#regionSearch');await search.fill(canonical.name||'中央区');
 const choice=f.locator('[data-entity-row="'+canonical.entry+'"] .lj-namebutton,[data-entity-row="'+adminId+'"] .lj-namebutton').filter({visible:true}).first();
 if(await choice.waitFor({timeout:8000}).then(()=>true,()=>false))await choice.click();
 else await f.evaluate(async id=>{const ui=LivingJapanView.ui,c=ui.bridge.catalog;await ui.browse.locate(await c.resolve(id));},adminId);
 await page.waitForTimeout(300);p.adminActions=await f.locator('[data-browse-detail] [data-action], [data-action="browse-admin-switch"]').evaluateAll(a=>a.map(e=>[e.dataset.action,e.dataset.id,e.innerText]).slice(0,20));save();
 const admin=detail+'[data-action="browse-admin-switch"]';
 await pair('行政区暂停并恢复',admin,()=>readState(admin),'东京都 中央区 博品馆TOY PARK银座本店',(a,b)=>({paused:a.source.includes(toy.id),restored:b.source.includes(toy.id)}));
 p.state='完成';p.objects={toy,park,noodle,adminId};save();return {reportFile:target};
}
async function numericContrast({page,actions}){
 const result={layout,modes:{},screens:[],method:'从常用设置切换日夜，以相邻「总数」为同窗对照，测量同一数字框在场景分配开启和关闭时的真实前景色、背景、边框和鼠标指针。'};
 if(layout==='portrait')await page.setViewportSize({width:760,height:1000});
 await actions.newChat({placeExpansion:{memberSceneQuotas:true}});const f=await actions.open();const v=s=>f.locator(s).filter({visible:true}).first();
 await v('#settingsButton,.tools7 button[title="设置"]').click();
 const sample=b=>b.evaluate(e=>{const s=getComputedStyle(e);return {disabled:e.disabled,color:s.color,background:s.backgroundColor,border:s.borderColor,opacity:s.opacity,cursor:s.cursor};});
 const input=v(sel('memberPerCategory'));const other=v(sel('memberLimit'));
 for(const theme of ['day','night']){
   await v('[data-lj-settings-tab="common"]').click();const themeBox=v('[data-settings-common="theme"]');await themeBox.selectOption(theme);
   await f.waitForFunction(t=>document.body.dataset.theme===t,theme);
   await v('[data-lj-settings-tab="favorites"]').click();const card=f.locator('[data-settings-card="expansion"]');if(!await card.evaluate(e=>e.open))await card.locator('summary').click();
   const toggle=v(sel('memberSceneQuotas'));
   if(!await toggle.isChecked()){const h=await toggle.elementHandle();await toggle.click();await f.waitForFunction(e=>!e.isConnected,h);}
   await input.evaluate(e=>e.closest('.set-row,.set12-row').scrollIntoView({block:'center'}));
   const disabled=await sample(input),next=await sample(other);
   const name=short+'-地点展开下辖'+(theme==='night'?'夜间':'')+'.png';
   await f.locator('#ljRuntimeStatus:visible').waitFor({state:'hidden',timeout:9000});
   if(theme==='day'||layout==='mobile'){await page.screenshot({path:path.join(dir,name)});result.screens.push(name);}
   if(theme==='day'){const upper=short+'-地点展开上层.png';await card.locator('summary').evaluate(e=>e.scrollIntoView({block:'start',behavior:'instant'}));await page.screenshot({path:path.join(dir,upper)});result.screens.push(upper);}
   const h=await toggle.elementHandle();await toggle.click();await f.waitForFunction(e=>!e.isConnected,h);
   const enabled=await sample(input);result.modes[theme]={disabled,next,enabled,different:disabled.color!==enabled.color||disabled.background!==enabled.background||disabled.opacity!==enabled.opacity};
 }
 fs.writeFileSync(target,JSON.stringify(result,null,2)+'\n');return {reportFile:target};
}
module.exports=async function({page,actions,hash}){
 if(process.env.LJ_R30_STYLE_ONLY)return numericContrast({page,actions});
 if(process.env.LJ_R30_REGION_BUTTONS)return regionButtons({page,actions,hash});
 const p={layout,checks:[],screenshots:[]};
 const save=()=>fs.writeFileSync(target,JSON.stringify(p,null,2)+'\n');save();
 const check=(name,pass,detail)=>{p.checks.push({name,pass:!!pass,detail});save();};
 if(layout==='portrait')await page.setViewportSize({width:760,height:1000});
 await actions.newChat({placeExpansion:{parentPeersEnabled:true,grandparentPeersEnabled:true,outerAreaEnabled:true}});
 let f=await actions.open();
 const v=s=>f.locator(s).filter({visible:true}).first();
 const press=async s=>{const b=v(s);await b.waitFor();if(layout==='mobile')await b.tap();else await b.click();};
 const settings=async tab=>{if(!await v('[data-lj-settings-tab]').count())await press('#settingsButton,.tools7 button[title="设置"]');await press('[data-lj-settings-tab="'+tab+'"]');};
 const state=()=>f.evaluate(()=>LivingJapanView.ui.engine.normalizeSettings(LivingJapanView.ui.bridge.store.read().livingJapanSettings));
 const fold=async key=>{const b=f.locator('[data-settings-card="'+key+'"]'); if(!await b.evaluate(el=>el.open))await press('[data-settings-card="'+key+'"]>summary');};
 const shot=async id=>{const name=short+'-'+id+'.png';await f.locator('#ljRuntimeStatus:visible').waitFor({state:'hidden',timeout:8500});await page.screenshot({path:path.join(dir,name)});p.screenshots.push(name);save();};
 const change=async(key,value)=>{
   const b=v(sel(key)),type=await b.evaluate(e=>e.tagName==='SELECT'?'select':e.type);
   if(type==='checkbox' && await b.isChecked()===value || type!=='checkbox' && await b.inputValue()===String(value))return;
   const handle=await b.elementHandle();
   if(type==='select')await b.selectOption(value);
   else if(type==='checkbox')await press(sel(key));
   else{await b.fill(String(value));await b.press('Tab');}
   await f.waitForFunction(e=>!e.isConnected,handle,{timeout:9000});
 };
 const focusKey=async key=>v(sel(key)).evaluate(e=>e.closest('.set-row,.set12-row').scrollIntoView({block:'center',behavior:'instant'}));
 p.view=await f.evaluate(()=>({host:parent.document.querySelector('#living-japan-viewport').dataset.layout,outer:[parent.innerWidth,parent.innerHeight],frame:[innerWidth,innerHeight]}));check('实际宿主布局与选择相同',p.view.host===layout,p.view);
 await settings('common');
 p.common=await f.locator('[data-settings-common="namedPlaceBodiesEnabled"],[data-settings-common="diagnostics"]').evaluateAll(a=>a.map(b=>b.closest('.set12-row,.set-row').innerText.replace(/\s+/g,' ')));
 check('常用设置两个副注均可直接阅读',p.common.some(x=>x.includes('专属词条')&&x.includes('周边'))&&p.common.some(x=>x.includes('不')&&x.includes('发给 AI')),p.common);
 if(layout==='desktop'){await v('[data-settings-common="diagnostics"]').evaluate(e=>e.closest('.set12-row,.set-row').scrollIntoView({block:'center'}));await shot('常用两项副注');}
 await settings('favorites');await fold('expansion');
 p.card=await f.locator('[data-settings-card="expansion"]').evaluate((e,row)=>Array.from(e.querySelectorAll(row),r=>({title:r.querySelector('.set12-copy strong,.set-label b').innerText,text:r.innerText,fields:Array.from(r.querySelectorAll('[data-place-expansion]'),i=>i.dataset.placeExpansion)})),row);
 check('五组标题按真实层次依次出现',JSON.stringify(p.card.map(s=>s.title))===JSON.stringify(titles),p.card.map(s=>s.title));
 p.options={};for(const key of ['members','currentSummary'])p.options[key]=await v(sel(key)).locator('option').allTextContents();
 check('下辖与本处介绍选择完整',p.options.currentSummary[0]==='仅无常驻正文时显示（默认）' && JSON.stringify(p.options.members)===JSON.stringify(['列出全部下辖场所与点位（默认）','仅街区与园区展开，楼宇车站商场不列','不列出下辖地点']),p.options);
 await change('memberSceneQuotas',true);
 p.fields={};
 for(const key of p.card.flatMap(s=>s.fields)){
   const b=v(sel(key));await focusKey(key);
   if(layout!=='mobile')await b.locator('xpath=ancestor-or-self::*[@title][1]').first().count() && await b.locator('xpath=ancestor-or-self::*[@title][1]').first().hover();
   const meta=await b.evaluate(i=>{
      const r=i.getBoundingClientRect(),owner=i.closest('.set12-row,.set-row'),bounds=owner.getBoundingClientRect(),label=i.closest('label');
      return {title:(label?.getAttribute('title')||i.title||''),caption:label?.querySelector('span:last-child')?.innerText||i.getAttribute('aria-label')||'',disabled:i.disabled,
       client:[Math.round(r.left),Math.round(r.right)],row:[Math.round(bounds.left),Math.round(bounds.right)],view:innerWidth};
   });
   p.fields[key]=meta;
 }
 check('全部控件实际位于行内且两端未超出视口',Object.values(p.fields).every(x=>x.client[0]>=Math.max(x.row[0],0)-2 && x.client[1]<=Math.min(x.row[1],x.view)+2),Object.entries(p.fields).filter(([,x])=>x.client[0]<Math.max(x.row[0],0)-2 || x.client[1]>Math.min(x.row[1],x.view)+2).map(([k,x])=>({k,...x})));
 const hints=Object.entries(p.fields).filter(([,x])=>x.title).map(([k,x])=>[k,x.title]);check('10个实际控件均附有本层或例外规则的原生提示',hints.length>=10,hints);
 await f.locator('[data-settings-card="expansion"]>summary').evaluate(e=>e.scrollIntoView({block:'start',behavior:'instant'}));await shot('地点展开上层');
 await focusKey('memberSceneQuotas');await shot('地点展开下辖');
 check('按场景分配时每类最多禁用',await v(sel('memberPerCategory')).isDisabled(),await v(sel('memberPerCategory')).locator('..').getAttribute('title'));
 await change('memberSceneQuotas',false);await change('memberPerCategory',3);const s1=await state();
 check('关闭场景分配后每类最多可填并实际保存',await v(sel('memberPerCategory')).isEnabled()&&s1.placeExpansion.memberPerCategory===3,s1.placeExpansion.memberPerCategory);
 for(const [limit,subs] of [['grandparentPeerLimit','grandparentPeerSummaries'],['parentPeerLimit','parentPeerSummaries'],['peerLimit','peerSummaries'],['memberLimit','memberSummaries']]){
   await change(limit,4);await change(subs,3);await change(limit,1);const cur=await state();check(limit+'减为1同步限制简介数',cur.placeExpansion[subs]===1 && await v(sel(subs)).inputValue()==='1',{saved:cur.placeExpansion[subs],max:await v(sel(subs)).getAttribute('max')});
 }
 await fold('quotas');
 const q=v('[data-quota-field="adultPlacesMode"]');
 const setAdult=async val=>{const h=await q.elementHandle();if(await q.inputValue()!==val){await q.selectOption(val);await f.waitForFunction(e=>!e.isConnected,h,{timeout:9000});}};
 const adults=[];
 for(const [source,value] of [['menu','night_open'],['check',false],['check',true],['menu','hidden'],['menu','preset']]){
   if(source==='menu')await setAdult(value);else await change('includeAdultPlaces',value);
   adults.push({source,value,saved:(await state()).adultPlacesMode,check:await v(sel('includeAdultPlaces')).isChecked(),menu:await q.inputValue()});
 }
 check('两处成人设置双向同步（含夜场）',adults.every(x=>x.menu===x.saved && x.check===(x.saved!=='hidden')) && adults.map(x=>x.saved).join(',')==='night_open,hidden,preset,hidden,preset',adults);
 const qCard=f.locator('[data-settings-card="quotas"] > summary');p.quotaTitle=await qCard.innerText();
 check('分类方案标题与副注可见',p.quotaTitle.includes('附近与下辖地点分类名额')&&p.quotaTitle.includes('下辖地点'),p.quotaTitle);
 await press('[data-quota-manager]');const dialog=v('.lj-quota-dialog');
 const manager={title:await dialog.locator('h3').innerText(),aria:await dialog.getAttribute('aria-label'),visible:await dialog.isVisible()};check('方案管理弹窗的可见标题与读屏名',manager.title==='附近与下辖名额方案管理' && manager.aria===manager.title,manager);
 if(layout==='mobile')await shot('方案管理实开');
 await press('[data-quota-close]');
 for(const key of ['grandparentEnabled','parentPeersEnabled','peers'])await change(key,false);await change('members','areas');
 const raw='2021年11月20日 17:00 大雪。东京都 中央区 博品馆TOY PARK银座本店。';
 const sent=await actions.send(raw,'书架旁有一盏灯。');
 f=await actions.open();await press('[data-go="diagnostic"]');await press('[data-lj-diag-record="actual"]');await press('[data-lj-diag-filter="closed"]');
 while(await v('[data-lj-diag-action="more"]').count())await press('[data-lj-diag-action="more"]');
 const closed=await f.locator('.check11-row-v4:visible,.lj-diag-row-v4:visible').evaluateAll(a=>a.filter(r=>r.dataset.diagKind==='expansion').map(r=>r.innerText.replace(/\s+/g,' ')));
 p.real=sent.actual.diagnostics.livingAreaExpansion.sections.map(s=>({layer:s.layer,source:s.sourceId,control:s.disabledControl,mode:s.disabledValue,reason:s.hiddenReason,total:s.outputIds.length}));
 check('点击开关后的实际出站与可见诊断逐层对应',sent.outgoing.includes(sent.actual.prompt)&&closed.some(x=>x.includes('列出附近场所'))&&closed.some(x=>x.includes('列出附近片区'))&&closed.some(x=>x.includes('上级区域')),closed);
 await settings('backup');await press('[data-settings-action="guide-all"]');
 const card=page.locator('.lj-guide-card:visible').first();const topics=card.locator('[data-guide-directory]');await topics.waitFor();
 const options=await topics.locator('option').evaluateAll(a=>a.map(o=>({id:o.value,title:o.innerText})));
 const targets=options.filter(x=>/附近与下辖地点分类名额|列出上级区域的附近区域|隐藏地点／恢复显示|具名地点正文/.test(x.title));p.guide=[];
 for(const t of targets){
   await topics.selectOption(t.id);await card.locator('header strong').filter({hasText:t.title}).waitFor({timeout:6000});
   const body=card.locator('[data-guide-mechanism]');if(!await body.evaluate(n=>n.open))await body.locator('summary').click();
   p.guide.push({name:t.title,text:await card.locator('.lj-guide-copy').innerText()});
 }
 check('实际导览涵盖上级同层、附近补齐和单点隐藏',p.guide.some(x=>x.text.includes('列出附近区域')) && p.guide.some(x=>x.text.includes('同楼')&&x.text.includes('片区')) && p.guide.some(x=>x.text.includes('隐藏')),p.guide);
 if(await card.isVisible())await card.locator('[data-guide="close"]').click();
 p.original=hash(sent.actual.prompt);save();
 return {reportFile:target};
};
if(require.main===module && process.argv[2]==='--collect'){
 const perLayout=Object.fromEntries(['desktop','portrait','mobile'].map(k=>[k,JSON.parse(fs.readFileSync(path.join(os.tmpdir(),'lj-expansion-ui-'+k+'.json')))]));
 const regionFile=path.join(os.tmpdir(),'lj-region-buttons-desktop.json');
 const region=fs.existsSync(regionFile) ? JSON.parse(fs.readFileSync(regionFile)) : null;
 const ref=perLayout.desktop;
 for(const x of Object.values(perLayout))assert(x.transport?.unchanged && x.checks.length===17 && x.checks.every(c=>c.pass) && x.original);
 const record={environment:'实际 8964。各布局在独立会话中打开设置、输入名额、选择场景，再实际发送到本机接收端，并打开诊断与页面讲解。',
   method:'每端逐组滚动。检查24项控件实际行边界、10处绑定的悬浮文字。桌面和电脑竖版在对应标签上实际悬停；原生浏览器提示是窗口浮层，不在页面截图内。手机未把 title 当作点按可叫出的提示。',sectionFields:ref.card.map(s=>({title:s.title,fields:s.fields})),
   hints:Object.fromEntries(Object.entries(ref.fields).filter(([,v])=>v.title).map(([k,v])=>[k,v.title])),selectOptions:ref.options,common:ref.common,guide:ref.guide,
   layouts:Object.fromEntries(Object.entries(perLayout).map(([key,v])=>[key,{size:v.view,checks:v.checks.map((c,i)=>({case:c.name,pass:c.pass,...([0,4,5].includes(i)?{}:[6,7,8,9,10,11,12,14,15].includes(i)?{evidence:c.detail}:{})})),bounds:Object.fromEntries(Object.entries(v.fields).map(([k,f])=>[k,{field:f.client,row:f.row}])),
   screenshots:v.screenshots,sections:v.real,promptSHA256:v.original,officialProfileUnchanged:v.transport.unchanged}]))};
 if(region?.cases?.length){const {transport,adminActions,adminRecord,...detail}=region;record.region={...detail,admin:{id:adminRecord?.id,name:adminRecord?.name,entered:adminActions?.find(a=>a[0]==='browse-admin-switch')},officialProfileUnchanged:transport?.unchanged};}
 for(const key of Object.keys(perLayout)){const styleFile=path.join(os.tmpdir(),'lj-expansion-disabled-'+key+'.json');
   if(fs.existsSync(styleFile)){const {transport,method,...style}=JSON.parse(fs.readFileSync(styleFile));(record.disabledAppearance??={})[key]={...style,officialProfileUnchanged:transport?.unchanged};}}
 record.focusScope='本表实际发出的聊天只使用最后一个有效地点。多个地点身份输入空间函数时的重复地点处理由单独函数用例验证。两项的验证范围分别记录。';
 const output=path.join(dir,'设置导览与地区开关实操.json');fs.writeFileSync(output,JSON.stringify(record,null,2)+'\n');console.log(output);
}
