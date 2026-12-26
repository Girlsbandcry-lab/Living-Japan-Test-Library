import {revisionView,revisionRows} from './review-inbox-view.mjs';
import {reviewQueue,reviewDecision as decideRevision,acknowledgeReceipts,receiptStatus} from './ledger.mjs';
import {boardDetails} from '../../src/board-presentation.js';
import {authorActions,bookActions,workDetails} from './author-view.mjs';
import {ownsDraft} from './identity.mjs';
import {destinations} from './destinations.mjs';
import {materialView} from './material-view.mjs';
import {exportView} from './export-view.mjs';
import {bindCore,bindBlank} from './body.mjs';
import {district,coreRoot,regionKey} from './geo.mjs';
import {reviewPanel,storeReview} from './review.mjs';
import {orderPlan} from './order-plan.mjs';
import {queryCount} from './lead-reply.mjs';
import {receiptForReading} from './round-codes.mjs';
import {exchange,editable,beforeQuestion,removeExchange,restartQuestion,stopQuestion,openingExample,changeMemo,lookupHistory} from './discussion.mjs';
import {summaryView} from './summary-view.mjs';
import {summaryLabel} from './discussion-summary.mjs';
import {consult,leadPreview,leadScope,leadData} from './planning.mjs';
import {defaultSearches,searchLimit,prepareLeadCatalog,readLogRows,readingCount} from './research.mjs';
import {openPrompts} from './prompts.mjs';
import {supportsTerms} from './materials.mjs';
import {isTerm,termRole,writerRole,isWriter,termLocation,delivered,beingEdited} from './term-work.mjs';
import {writerRoutes,modesFor,receiveMode,modeText,syncReceiveMode} from './writer-routes.mjs';
import {dialogue,answerDialogue,textPreview,deliveryView,progressReviews,messageList,recordView,closeReceipt,receiptBody,responseFlow,flowText} from './delivery.mjs';
import {sitesOf,sitePanel,blankPanel,projectFields,locationData,sampleSites,chooseSite,bindSites,releasePicker,areasOf,requirePlaces,prepareSites,requireProjectPlaces,directoryRows} from './sites.mjs';
import {editCalendars,draftOf,projectClocks} from './calendars.mjs';
import {amendment} from './lineage.mjs';
import {writingMessages,readReply} from './writer.mjs';
import {host,roles,names as modelNames,configured,selected as selectedModel,saveChoices,model,receivedAs,defaultOutput,outputBudget,storeModes,sentAs,thinkingName,thinkingMode} from './models.mjs';
import {icon} from './map.mjs';
import {catalogue,titleRanges,titleFilter,filteredGroups,catalogueStamp,toggleChoice,flashTask,selection} from './titles.mjs';
import {isSlice,sameDraftSlice,workLabel,journal,omitBlankPlaceBodies,memoDrafts,placeNameNotice,makeProject,savePlace,proposalType,newJob,note,reference,scopeTargets,active,todo,nextBatch,log,pathOf,dispatch,packet,orderParts,previewBatch,confirmBatch,prepareGroup,markIssue,receiveOne,recheckParts,acceptRechecked,finish,stop} from './ledger.mjs';
import {home,entryChoices,workspace,projects,projectTools,projectCaption,placeTree,rightPane,journalView,dock,lookupView,readItems,sourceName,esc,when,clock,btn,pill,trail,paths,workerView,liveStatus,writerPhase,receiving,progressCount,jobOptions} from './layout.mjs';
const app=document.querySelector('#app'), dialog=document.querySelector('#sheet'), hint=document.querySelector('#toast');
const $=s=>document.querySelector(s),formData=form=>Object.fromEntries(new FormData(form));
const snow=()=>({sites:[{parent:"",anchor:""}],orderDrafts:new Map(),page:'places',tab:'notes',mode:receivedAs('write'),fold:new Set(),scroll:new Map(),spot:'',memo:'',peek:'',sample:false,fiction:false,boardName:'',boardIntroduction:''});
let native=null,filesQueue=Promise.resolve(),japanEnv,emptyBoard,boardSource,env,db,p=null,ui=snow(),writerRun,clockTimer,toastTimer,backTo,sheetName='',editState,sourceTab,projectQueue=Promise.resolve();
const parentValue=value=>value==='@root'?null:value;
const baseCurrent=project=>draftOf(project)?.places||[];
const catalogueOnly={current:baseCurrent};
let regionState;
const resolveBoard=id=>boardSource.board(id);
async function openBoard(project,base){
  if(project.existingBoard)base??=await resolveBoard(project.mapId);
  const section=await bindBlank(project,emptyBoard,base);
  section.editorSource=()=>({emptyRuntime:emptyBoard,base});
  return section;
}
// HD-STUDIO-BOARD-CHOICE · 选板块只换工程使用的公开资料，问卷、原作和已有工程都从这里取用。
async function japan(required=true){
  const source=await boardSource.regions(japanEnv?.geo.source);
  if(!japanEnv||regionKey(japanEnv.geo.source)!==regionKey(source)){
    const section=await bindCore(district(source),emptyBoard,coreRoot);
    section.current=project=>workRows(section,project);
    section.editorSource=()=>({regions:source,emptyRuntime:emptyBoard,publicRows:source?.publicRows});
    japanEnv=section;
  }
  if(required&&!source)throw japanEnv.geo.missing();
  return japanEnv;
}
async function selectSource(id){
  const {current,boards}=boardSource.list();
  const selected=ui.sample?'japan':id||current;
  if(selected!=='japan')await resolveBoard(selected);
  env=selected==='japan'?await japan(false):catalogueOnly;
  releasePicker(env);
  ui.choice={current,boards,selected,sample:ui.sample,regionState};
  if(!ui.sample)ui.preferred=selected;
  if(selected==='japan'&&env.geo.source){
    if(ui.sample&&!ui.changedSites)ui.sites=sampleSites();
    try{
      await requirePlaces(env,ui.sites.flatMap(s=>[s.parent,s.anchor]));
    }catch(error){
      if(!error.needsRegions)throw error;
    }
  }
}
function bindLobby(){
  if($('.lobby .siteList'))bindSites(env,app,ui.sites,detached=>{
    ui.changedSites=true;
    if(detached)redrawSource();else syncStart();
  },null,key=>run(async()=>{
    await manageRegions(key);
    return env;
  }));
  syncStart();
}
function redrawSource(){
  const previous=$('.lobby .sitePanel');
  if(!previous||ui.fiction)return;
  const top=previous.querySelector('.siteList')?.scrollTop;
  previous.outerHTML=sitePanel(env,ui.sites,false,null,ui.choice);
  bindLobby();
  if(top&&$('.lobby .siteList'))$('.lobby .siteList').scrollTop=top;
}
async function manageRegions(key){
  const focusId=key||(ui.sample?'metro':undefined);
  const retry=sheetName==='missingSource'?ui.retryProject:p?.id;
  if(p&&!p.boardName&&(retry!==p.id||native?.dirty()||active(p)||leadRun)){
    if(!await leave())return;
    await homePage();
  }
  const owner=ui;
  await host.downloads(focusId,retry?'返回工程':'返回问卷',document.documentElement.dataset.theme);
  if(ui!==owner)return;
  if(p&&retry===p.id&&!p.boardName&&await japan(false)!==env){
    if(!await leave())return;
    return openProject(retry);
  }
  if(!p&&!ui.fiction&&ui.choice.selected==='japan'){
    const prior=env,status=ui.choice.regionState;
    await selectSource('japan');
    if(prior!==env||status!==ui.choice.regionState)redrawSource();
    $('.lobby [data-do=downloads]')?.focus({preventScroll:true});
  }
  if(retry)await openProject(retry);
}
function watchRegions(){
  const unsubscribe=boardSource.observeRegions(next=>{
    const previous=regionState;
    regionState=next;
    if(!previous||p||ui.fiction||ui.choice?.selected!=='japan')return;
    void run(async()=>{
      if(p||ui.fiction||ui.choice?.selected!=='japan'||next!==regionState||ui.choice.regionState===next)return;
      await selectSource('japan');
      redrawSource();
    });
  });
  window.addEventListener('pagehide',unsubscribe,{once:true});
}
async function homePage(){
  await selectSource();
  render();
}
const drafts=memoDrafts(sessionStorage,localStorage);
function setMemo(text){
  drafts.write(p.id,text,ui.memo);
  ui.memo=text;
  const field=$('#memo textarea');
  if(field&&field.value!==text)field.value=text;
}
function finishMemo(id,original){
  if(p?.id===id&&ui.memo===original)setMemo('');
}
const uiKey=id=>'hd-studio-view:'+id;
const themeKey='hd-studio-paper';
const positionKey=id=>'hd-lab-selected:'+id;
// HD-STUDIO-LEAD-FOCUS · 编辑尚未就绪时，试拼、发件和编辑页按同一个位置开始。
function openingPlace(project){
  const places=baseCurrent(project),last=localStorage.getItem(positionKey(project.id));
  return places.find(r=>r.id===last)?.id||places[0]?.id||project.parent||'';
}
const leadPlace=()=>native?native.selected()||ui.spot:openingPlace(p);
const workRows=(section,project)=>baseCurrent(project).map(row=>{
  const base=section.basePlace(row.id);
  return {...base,parentId:section.parentOf(base),...row};
});
const placeUpdated=(a,b)=>a.boardName!==b.boardName||a.boardIntroduction!==b.boardIntroduction||JSON.stringify(draftOf(a))!==JSON.stringify(draftOf(b))
  ||JSON.stringify(a.materials)!==JSON.stringify(b.materials);
function extendGeo(refs){
  for(const r of refs)if(!r.id.startsWith('@work:')&&!env.refs.has(r.id)&&(p.boardName||env.geo.has(r.id)))env.refs.set(r.id,r);
}
function pendingNative(){
  if(!native)throw Error('本体还在打开，请稍候。');
  return native;
}
function transaction(id,change,visible){
  return revise(async n=>{
    if(id!==n.id)throw Error('工程已切换，请回到原工程。');
    const before=baseCurrent(n);
    const result=await change(n);
    omitBlankPlaceBodies(env,n);
    const old=new Map(before.map(x=>[x.id,x])),rows=baseCurrent(n);
    // HD-STUDIO-SLICE-EDITION · 没改过的片沿用原样，保留本次调整的新顺序。
    for(const row of rows){
      const source=old.get(row.id)?.exclusiveEntries;
      if(!source?.length||!row.exclusiveEntries?.length)continue;
      const prior=new Map(source.map(part=>[part.id,part]));
      row.exclusiveEntries=row.exclusiveEntries.map(part=>{
        const saved=prior.get(part.id);
        return sameDraftSlice(saved,part)?saved:part;
      });
    }
    if(visible){
      const after=new Map(rows.map(x=>[x.id,x]));
      const changed=[...new Set([...old.keys(),...after.keys()])].filter(k=>JSON.stringify(old.get(k))!==JSON.stringify(after.get(k)));
      for(const key of changed){
        const row=after.get(key);
        const name=row?.name||env.basePlace(key)?.name||old.get(key)?.name||key;
        log(n,(row?'已保存 · ':'恢复内置 · ')+name);
      }
    }
    return result;
  },{nativeSave:visible,fromNative:true});
}
function districtFor(place){
  const local=new Map(env.current(p).map(row=>[row.id,row])),seen=new Set();
  if(p.boardName)return local.get(place.parentId)?.name||'';
  for(let row=place;row&&!seen.has(row.id);){
    seen.add(row.id);
    const base=env.basePlace(row.id);
    const admin=env.basePlace(row.adminNodeId||base?.adminNodeId);
    if(admin?.name)return admin.name;
    if(base?.isAdministrative)return base.name;
    const id=row.parentId||env.parentOf(base);
    row=local.get(id)||env.basePlace(id);
  }
  return '';
}
const authors=authorActions({read:()=>p,db:()=>db,modal,projects:showProjects,japan,resolveBoard,openBoard,openProject,revise,ready:()=>native,toast});
const materials=materialView({modal,read:()=>p,env:()=>env,revise,close,orderTerm:change=>review.openTerm(change)});
const editingAny=id=>materials.editing(id)||!!native?.editing(id);
const publication=exportView({modal,read:()=>p,districtFor,closeSheet:()=>close(true),reportError:report,places:()=>env.current(p),current:()=>currentVersion(),
  ready:async()=>{await filesQueue;await db.refresh();return pendingNative();},
  recordRelease:async parcel=>{
    if(p.issued?.stamp===parcel.stamp)return;
    await revise(n=>{
      if(n.id!==parcel.owner||n.version!==parcel.version)throw Error('工程刚有变化，请重新打包。');
      n.issued={stamp:parcel.stamp,version:parcel.file.version};
      log(n,'导出作品 · 第 '+n.issued.version+' 版');
    });
  }});
window.workPort={
  basePlace:id=>env.basePlace(id),
  source:()=>env.editorSource(),
  verification:publication.bridge,
  nameNotice:({parentId,name},omit,address)=>placeNameNotice(env,p,parentId,[name||''],{omit,address}),
  tool(id,name,key){if(id===p?.id&&native)run(()=>click(name,key));},
  read:()=>p,theme:()=>document.documentElement.dataset.theme,transaction,notify:toast,settled:()=>filesQueue,
  selected:id=>id===p?.id?openingPlace(p):'',
  focus(id,key){if(id===p?.id){ui.spot=key;localStorage.setItem(positionKey(id),key);}},
  ready(id,api,refs){
    if(id!==p?.id)return;
    extendGeo(refs);native=api;$('#work').dataset.ready='true';
    if(dialog.open&&sheetName==='settings')paintSettingsClock();
    render();
  },
  failed(id,msg){if(id===p?.id)toast(msg,true);}
};
function toast(msg,err=false){
  clearTimeout(toastTimer);
  hint.textContent=msg;hint.className=err?'show error':'show';toastTimer=setTimeout(()=>hint.className='',3500);
}
function report(e){
  const msg=e.message||String(e);
  if(dialog.open && $('#sheetError')){$('#sheetError').textContent=msg;$('#sheetError').hidden=false;}
  else toast(msg,true);
  if(e.name!=='InvalidStateError')console.error(e);
}
function run(fn){
  const promise=projectQueue.then(fn);
  projectQueue=promise.catch(report);
  return promise;
}
let releaseRun;
const runKey=id=>'hd-lab-receiving:'+id;
async function reserveRun(id){
  if(!navigator.locks)return true;
  return new Promise((resolve,reject)=>{
    navigator.locks.request(runKey(id),{ifAvailable:true},lock=>{
      if(!lock){resolve(false);return;}
      return new Promise(done=>{releaseRun=done;resolve(true);});
    }).catch(reject);
  });
}
function stopTimers(){
  writerRun?.controller.abort();writerRun=null;
  clearInterval(clockTimer);releaseRun?.();releaseRun=null;
}
const currentVersion=()=>p&&db.read(p.id)?.version===p.version;
function scrolls(){
  for(const node of app.querySelectorAll('[data-scroll]')){
    if(node.clientHeight)ui.scroll.set(node.dataset.scroll,node.scrollTop);
  }
  return ui.scroll;
}
function remember(){
  if(!p)return;
  sessionStorage.setItem(uiKey(p.id),JSON.stringify({page:ui.page,tab:ui.tab,peek:ui.peek,edit:ui.edit,memoEdit:ui.memoEdit}));
}
function render({bottom=false,replyStart=false}={}){
  if(p||ui.fiction)releasePicker();
  const scroll=scrolls();
  const conversation=$('[data-scroll=notes]');
  const readingOlder=conversation&&conversation.scrollHeight-conversation.scrollTop-conversation.clientHeight>64;
  const activeEl=app.contains(document.activeElement)?document.activeElement:null;
  if(!p){
    app.innerHTML=home(env,db.list(),ui);document.title='新建工程 · 活点地图';
    bindLobby();
    return;
  }
  remember();
  syncReceiveMode(p,ui,nextBatch(p));
  ui.recovery=availableOriginals();
  document.title=p.title+' · 批量制作台';
  if(!$('#work')){
    app.innerHTML=workspace(env,p,ui,writerRun);
    $('#work').src='./work.html#'+p.id;
  }else{
    const chooser=$('.projectName [data-do=projects]');
    chooser.title=p.title;chooser.querySelector('b').textContent=projectCaption(p);
    $('.workspace').dataset.panel=ui.page;
    $('#projectTools').innerHTML=projectTools(env,p,ui);
    const field=$('#memo textarea');
    if(ui.tab==='notes'&&field){
      const history=$('[data-scroll=notes]');
      const next=journalView(p,ui);
      if(next!==ui.lastJournal)history.innerHTML=next;
      ui.lastJournal=next;
      const launch=$('#rightTitle [data-do=summarize]'),label=summaryLabel(p);
      launch.disabled=!label;
      launch.textContent=label||'总结讨论';
      if(field.value!==ui.memo)field.value=ui.memo;
    }else{
      ui.lastJournal=null;
      $('.rightPane').outerHTML=rightPane(env,p,ui);
    }
    $('.dock').outerHTML=dock(env,p,ui,writerRun);
  }
  paintLead();
  for(const b of app.querySelectorAll('[data-do=page]'))b.setAttribute('aria-pressed',String(b.dataset.key===ui.page));
  $('#directory').hidden=!ui.directory;
  $('#projectTools').hidden=!ui.directory;
  native?.count(env.current(p).length);
  $('#work').inert=Boolean(ui.directory);
  $('#work').style.visibility=ui.directory?'hidden':'visible';
  if(ui.directory)$('#directory').innerHTML=placeTree(env,p,ui);
  for(const b of app.querySelectorAll('[data-do=order],[data-do=new],[data-do=batch],[data-do=materials],[data-do=trial],[data-do=pack]'))b.disabled=!native;
  for(const d of app.querySelectorAll('[data-scroll]'))d.scrollTop=bottom&&d.dataset.scroll==='notes'?d.scrollHeight:scroll.get(d.dataset.scroll)||0;
  if(replyStart&&!readingOlder)ui.newReply=true;
  if(ui.newReply&&ui.tab==='notes'){
    const area=$('[data-scroll=notes]'),latest=[...area.querySelectorAll('.leadReply')].at(-1);
    if(latest&&area.clientHeight){
      area.scrollTop+=latest.getBoundingClientRect().top-area.getBoundingClientRect().top-8;
      ui.newReply=false;
    }
  }
  if(activeEl?.name==='memoEdit'&&!activeEl.isConnected){
    const field=$('[name=memoEdit]');
    field?.focus({preventScroll:true});
    field?.setSelectionRange(activeEl.selectionStart,activeEl.selectionEnd,activeEl.selectionDirection);
  }
  if(activeEl?.dataset.do&&!activeEl.isConnected){
    const target=[...app.querySelectorAll('[data-do]')].find(b=>b.dataset.do===activeEl.dataset.do&&b.dataset.key===activeEl.dataset.key);
    target?.focus({preventScroll:true});
  }
}
// HD-LAB-SAVES · 取号、手动保存与写手回件排入同一个工程，保存成功才更新界面。
function revise(fn,options={}){
  const owner=p?.id;
  const action=async()=>{
    if(!p||p.id!==owner)throw Error('这次改动属于另一份工程。');
    const next=structuredClone(p);
    let changed=false,editedPlace;
    const checkpoint=async row=>{
      const touched=placeUpdated(row,p);
      if(!row.boardName&&(touched||JSON.stringify(sitesOf(row))!==JSON.stringify(sitesOf(p)))){
        await requireProjectPlaces(await japan(),row);
      }
      if(touched&&row.amends)amendment(row,draftOf(row),{editing:true});
      let refs;
      if(touched&&native){
        const id=native.selected();
        if(id&&!options.fromNative){
          const here=project=>JSON.stringify(draftOf(project).places.find(r=>r.id===id));
          if(here(row)!==here(p))editedPlace=id;
        }
        refs=await native.preview(row);
      }
      try{
        row.areaIds=areasOf(env,row);
        const saved=await db.write(row);
        p=structuredClone(saved);row.version=p.version;row.at=p.at;
        if(touched&&supportsTerms(p))env.syncMaterials(p);
      }catch(e){
        if(touched&&native)await native.preview(p);
        throw e;
      }
      if(refs)extendGeo(refs);
      changed||=touched;
    };
    let result;
    try{
      result=await fn(next,checkpoint);
      await checkpoint(next);
    }finally{
      if(changed&&!options.fromNative)await native?.refresh(options.materials,editedPlace);
      if(!options.fromNative||options.nativeSave)render(options);
      if(dialog.open&&sheetName==='progress')showProgress();
      if(dialog.open&&(sheetName==='sent'||sheetName==='receipt'||sheetName==='refs'&&sourceTab==='sent'))refreshTransmission();
    }
    if(options.nativeSave){
      const savedId=native?.selected();
      if(savedId)window.workPort.focus(owner,savedId);
    }
    return result;
  };
  const job=filesQueue.then(action);
  filesQueue=job.catch(()=>{});
  return job;
}
function modal(name,title,html,footer='',size=''){
  if(dialog.open&&sheetName==='refs'&&$('#refSearch')){
    ui.refPage={word:$('#refSearch').value,opened:[...dialog.querySelectorAll('details[data-ref-view][open]')].map(e=>e.dataset.refView),top:$('.sheetBody').scrollTop};
  }
  if(dialog.open&&sheetName==='book'&&name!=='book'&&bookState)bookState.top=$('.sheetBody').scrollTop;
  const same=dialog.open&&sheetName===name;
  const top=same?$('.sheetBody')?.scrollTop:0;
  if(!dialog.open)backTo=document.activeElement;
  sheetName=name; dialog.className=size;
  dialog.innerHTML=`<div class="sheetHead"><h2 id="sheetTitle">${esc(title)}</h2>${btn('close',icon('close',21),'square ghost','','aria-label="关闭"')}</div>
    <div class="sheetBody">${html}</div><div id="sheetError" role="alert" hidden></div>${footer?'<div class="sheetFoot">'+footer+'</div>':''}`;
  if(!dialog.open)dialog.showModal();
  $('.sheetBody').scrollTop=top||0;
  if(!same)dialog.querySelector('[autofocus],input:not([type=hidden]),textarea,button[data-do="close"]')?.focus({preventScroll:true});
}
// HD-STUDIO-LIST · 按当前列表刚打开的内容定高，筛选时保留控件位置。
function fitList(height){
  const panel=$('.sheetBody');
  panel.classList.add('pickerBody');
  const full=height||panel.scrollHeight;
  panel.style.height=full+'px';
  return full;
}
function close(keepPackage=false){
  stopFlash();
  if(dialog.open)dialog.close();sheetName='';editState=null;
  if(keepPackage)dialog.replaceChildren();else publication.suspend();
  if(backTo?.isConnected)backTo.focus({preventScroll:true});
}
async function flipTheme(){
  const el=document.documentElement;
  el.dataset.theme=el.dataset.theme==='night'?'day':'night';localStorage.setItem(themeKey,el.dataset.theme);
  $('[data-do=theme]').innerHTML=icon(el.dataset.theme==='night'?'sun':'moon',20);
  await native?.theme(el.dataset.theme);
}
async function showModels(check,role){
  const {issues,notice}=check||await host.checkConnections();
  const fields=Object.entries(roles).filter(([key])=>!termRole(key)||supportsTerms(p)).map(([key,title])=>{
    const picked=configured(key),current=selectedModel(key),available=modelNames(key);
    const missing=picked&&!current?'<option value="" selected disabled>'+esc(picked)+(available.includes(picked)?' · 请重选':' · 暂不可用')+'</option>':'';
    const options=available.map(name=>`<option value="${esc(name)}" ${current===name?'selected':''} ${issues[name]?'disabled':''}>${esc(name)}${issues[name]?' · '+esc(issues[name]):''}</option>`).join('');
    const mode=receivedAs(key),format=key==='sort'?'<span class="fixedMode">非流式</span>':'<select name="'+key+'Mode" aria-label="'+title+'接收方式"><option value="stream"'+(mode==='stream'?' selected':'')+'>流式</option><option value="whole"'+(mode==='whole'?' selected':'')+'>非流式</option></select>';
    return `<div class="routeLine" data-route="${key}"><label for="model-${key}">${title}</label>
      <select name="${key}" id="model-${key}" title="${esc(picked||'不用模型')}"><option value="">不用模型</option>${missing}${options}</select>
      ${format}
      <input type="number" inputmode="numeric" step="1" min="1" name="${key}Limit" aria-label="${title}输出上限" value="${outputBudget(key,picked)}" placeholder="${defaultOutput}" ${picked?'':'disabled'}>
      <select class="routeInfo" name="${key}Thinking" aria-label="${title}思考" data-thinking></select></div>`;
  }).join('');
  modal('models','模型连接',`<form id="models"><div class="routeLine routeHead"><span>分工</span><span>酒馆连接</span><span>默认接收</span><span>输出上限</span><span>思考</span></div>${fields}
    <label class="leadSearches">山雀每次提问最多查阅 <input type="number" name="leadSearches" step="1" min="0" max="2" inputmode="numeric" value="${searchLimit()}" placeholder="${defaultSearches}"> 次<span>0 次直接答复</span></label></form><p class="meta">上限留空恢复默认 ${defaultOutput.toLocaleString('zh-CN')} token。千帆的思考和答复共用上限。</p>`,'<button form="models" class="primary">保存选择</button>','modelSheet');
  for(const node of document.querySelectorAll('#models [data-route]')){
    const key=node.dataset.route,select=node.querySelector('select'),input=node.querySelector('input');
    const thinking=node.querySelector('[data-thinking]'),drafts=new Map();
    let prior=select.value;
    const update=()=>{
      const info=prior?sentAs(key,prior):{},draft=drafts.get(prior);
      select.title=prior||'不用模型';input.disabled=!prior;
      input.value=prior?draft?.limit??outputBudget(key,prior):'';
      thinking.disabled=!prior||!!info.plain;
      const modes=!prior?{auto:'—'}:info.forced?{on:'开启思考（渠道默认）',off:'关闭思考（仅预设拦思考）'}:info.plain?{auto:'默认'}:{auto:'默认',on:'开启思考',off:'关闭思考'};
      thinking.replaceChildren(...Object.entries(modes).map(([value,label])=>new Option(label,value)));
      const selected=draft?.mode||info.mode||'auto';
      thinking.value=Object.hasOwn(modes,selected)?selected:Object.keys(modes)[0];
    };
    update();
    select.addEventListener('change',()=>{
      if(prior)drafts.set(prior,{limit:input.value,mode:thinking.value});
      prior=select.value;update();
    });
  }
  if(notice){
    $('#sheetError').textContent=(role?roles[role]+' · ':'')+notice;
    $('#sheetError').hidden=false;
  }
  if(role)$('#models').elements[role]?.focus();
}
const currentReports=new Map();
function receivingStatus(id){
  const task=leadRun?.receipt===id?leadRun:writerRun?.receipt===id?writerRun:null;
  return flowText(task?.flow);
}
function updateReceivingStatus(task){
  if(!task?.receipt||!task.flow||!dialog.open)return;
  const label=$('[data-fold="d-record-'+task.receipt+'"] > summary .dl-state');
  const text=flowText(task.flow);
  if(label&&label.textContent!==text)label.textContent=text;
}
function displayReceipt(record){
  const updates=currentReports.get(record.id);
  record=receiptForReading(record,p.notes);
  return recordView(updates?{...record,...updates,status:receivingStatus(record.id)||record.status}:record);
}
const parsedReturns=new WeakMap();
function parsedRecord(record){
  if(!parsedReturns.has(record))parsedReturns.set(record,readReply(record.unread||record.reply||''));
  return parsedReturns.get(record);
}
function recoverable(record){
  if(!record||!isWriter(record.role)||record.runId!==p.run?.id||active(p))return [];
  const parts=orderParts(p);
  return recheckParts(env,p,record,parsedRecord(record)).filter(({entry})=>!ui.orderDrafts.has(parts.get(entry.job)));
}
function editingPlace(entry){
  const job=p.jobs.find(j=>j.id===entry.job);
  if(!job||!beingEdited(job,editingAny))return '';
  return isSlice(job)?entry.path?.at(-1)||'所属地点':entry.name;
}
function availableOriginals(){
  const batch=nextBatch(p);
  if(!batch.resume||active(p))return null;
  const jobs=new Set(batch.jobs.map(j=>j.id));
  const codes=new Set(),ids=new Set();
  for(const rec of p.outgoing||[]){
    for(const {entry} of recoverable(rec))if(jobs.has(entry.job)){ids.add(rec.id);codes.add(entry.code);}
  }
  return codes.size?{id:ids.size===1?[...ids][0]:'',codes,count:codes.size}:null;
}
async function collectOriginal(id,button){
  pendingNative();
  const offered=button.dataset.codes.split(',');
  const source=p.outgoing.find(r=>r.id===id);
  const parsed=parsedRecord(source);
  button.disabled=true;
  try{
    for(const code of offered)await revise(async n=>{
      const record=n.outgoing.find(t=>t.id===id);
      if(!record||(record.unread||record.reply)!==(source.unread||source.reply))throw Error('回件已变化，请重新核对。');
      await acceptRechecked(env,n,record,parsed,code,editingAny);
      closeReceipt(record,n.run);
    },{materials:isWriter(source.role)&&termRole(source.role)});
    showProgress();
    const pending=p.run.entries.filter(e=>e.pending&&offered.includes(e.code)).length;
    toast(pending?'已补收 '+offered.length+' 项，其中 '+pending+' 项待审。':'已从原回件保存 '+offered.length+' 项，未重新请求写手。');
  }catch(e){
    if(sheetName==='receipt')viewReceipt(id);
    throw e;
  }finally{button.disabled=false;}
}
function viewReceipt(id,previewThought=false){
  const record=p?.outgoing?.find(t=>t.id===id);
  if(!record)return sources('sent');
  if(sheetName!=='receipt'){
    ui.returnReceipt=dialog.open&&['progress','order'].includes(sheetName)?sheetName:'';
    ui.returnPaper=ui.returnReceipt?paperState($('.sheetBody')):null;
  }
  const collect=recoverable(record);
  const back=btn('close',ui.returnReceipt==='progress'?'返回进度':ui.returnReceipt==='order'?'返回工作单':'返回工程','outline');
  const ready=collect.filter(({entry})=>!editingPlace(entry));
  const names=collect.map(({entry})=>{
    const place=editingPlace(entry);
    return entry.code+' '+entry.name+(place?'（等「'+place+'」编辑结束）':'');
  }).join('、');
  const notice=ready.length===collect.length?'只用这份原回复，不再请求写手。':ready.length?'只补收未在编辑的项目。其余来稿会保留。':'请先保存或关闭编辑窗，再回来补收，不用重发。';
  const confirm=collect.length?'<div class="collectNames"><small>'+notice+'</small><span>'+esc(names)+'</span></div>'+
    (ready.length?btn('collectOriginal','确认补收 '+ready.length+' 项','primary',id,'data-codes="'+ready.map(x=>x.entry.code).join(',')+'"'):''):'';
  const review=record.runId&&reviewQueue(p,env).find(r=>r.runId===record.runId&&record.codes?.includes(r.code));
  const compare=review?btn('viewRevision','核对改稿',confirm?'outline':'primary',review.runId+'/'+review.code):'';
  modal('receipt','本次发送与回复',displayReceipt(record),back+compare+confirm,'receiptSheet');
  const d=$('.receiptSheet .dl-record');
  d.open=true;
  if(previewThought)d.querySelector('.dl-return details[data-fold^="d-thought-"]')?.setAttribute('open','');
  if(collect.length||record.reason||record.unread)d.querySelector('.dl-return details[data-fold^="d-response-"]')?.setAttribute('open','');
}
function refreshReceipt(record,content){
  const block=document.querySelector('[data-fold="d-record-'+record.id+'"] .dl-return');
  if(!block)return;
  const followed=new Set(Array.from(block.querySelectorAll('.dl-text')).filter(t=>t.clientHeight&&t.scrollHeight-t.clientHeight-t.scrollTop<8).map(t=>t.getAttribute('aria-label')));
  updatePaper(block,receiptBody({...record,...content}));
  block.querySelectorAll('.dl-text').forEach(t=>{if(followed.has(t.getAttribute('aria-label')))t.scrollTop=t.scrollHeight;});
}
const missingRole=config=>Object.keys(config.writers).find(role=>!config.writers[role].profile);
async function readyWriters(config){
  const senders={};
  for(const [role,route] of Object.entries(config.writers)){
    const sender=await readySender(route.profile,role);
    if(!sender)return null;
    senders[role]=sender;
  }
  return senders;
}
async function readySender(profile,role,{summary=false}={}){
  const checked=await host.checkConnections(profile);
  if(checked.issues[profile] || selectedModel(role)!==profile){
    if(sheetName==='order')orderDraft();
    ui.afterModels=sheetName;
    await showModels(checked,role);
    return null;
  }
  const owner=p.id,maxTokens=outputBudget(role,profile),thinking=summary?'off':thinkingMode(role,profile);
  let first=true;
  return async ({title,stamp,runId,...options})=>{
    const status=first?checked:await host.checkConnections(profile);
    first=false;
    if(status.issues[profile])throw Error(status.notice);
    options.signal?.throwIfAborted();
    if(selectedModel(role)!==profile)throw Error('连接已变动，请重新核对「模型连接」。');
    if(p?.id!==owner)throw Error('已切换工程，未发送。');
    const id=crypto.randomUUID();
    let started=false;
    const onStart=info=>revise(n=>{
      if(n.id!==owner)return;
      const {messages:outgoing,...meta}=info||{...sentAs(role,profile),maxTokens,stream:!!options.stream};
      const messages=(outgoing||options.messages).map(({role,content,label,arrangement})=>({role,content,...(label?{label}:{}),...(arrangement?{arrangement}:{})}));
      (n.outgoing??=[]).push({id,at:Date.now(),profile,role,title,runId,messages,...meta,thinkingMode:thinkingName(meta),status:'已交给酒馆，等待回复'});
      stamp?.(n,id);
      started=true;
    });
    let result,failed;
    const onReport=content=>{
      currentReports.set(id,content);
      const task=role==='lead'?leadRun:isWriter(role)?writerRun:null;
      if(task?.receipt===id){
        task.flow=responseFlow(task.flow,content);
        updateReceivingStatus(task);
      }
      if(!dialog.open)return;
      const record=p?.outgoing?.find(x=>x.id===id);
      if(record)refreshReceipt(record,content);
    };
    try{
      result=await status.ask({...options,scope:owner,role,maxTokens,profile,thinking,onStart,onReport});
      return result;
    }catch(err){failed=err;throw err;}
    finally{
      const snapshot=currentReports.get(id);
      try{
        if(started&&owner===p?.id)await revise(n=>{
          const record=n.outgoing?.find(x=>x.id===id);
          if(!record)return;
          if(snapshot)Object.assign(record,snapshot);
          else{record.ended=Date.now();if(result)record.reply=result;}
          const status=!failed?'已收到回复':options.signal?.aborted?'已停止':snapshot?.finish==='length'?'达到输出上限':
            snapshot?.phaseBoundary==='unfinished'?'未识别正式交付':snapshot?.phaseBoundary==='closed'&&!snapshot.reply?.trim()?'未收到正式交付':
            snapshot?.checklist&&!snapshot?.reply?.trim()?'只收到制作核对':snapshot?.thought&&!snapshot?.reply?.trim()?'只收到思考':'未收到完整回复';
          if(failed)record.reason=failed.message;
          if(failed||!isWriter(role))closeReceipt(record,n.run,status);
          else closeReceipt(record,n.run);
        });
      }finally{currentReports.delete(id);}
    }
  };
}
async function showProjects(){
  await db.refresh();
  modal('projects','工程簿',bookActions(p)+(p?workDetails(p):'')+(projects(db.list(),env)||'<p>还没有已存工程。</p>'),btn('home',icon('plus')+' 新建工程','primary'),'authorSheet');
}
async function leave(){
  close();
  if(p&&native){
    const {page,directory}=ui;
    if(native.dirty()){ui.page='places';ui.directory=false;render();}
    if(!await native.leave()){Object.assign(ui,{page,directory});render();return false;}
  }
  summaries.leave();
  if(leadRun)await cancelLead('离开工程，统筹已暂停');
  await filesQueue;
  if(p&&active(p)&&currentVersion())await pauseWriting('离开工程，工作暂停');
  stopTimers();
  review.clear();cardId='';shelf=[];bookState=null;native=null;app.replaceChildren();p=null;ui=snow();
  env=catalogueOnly;
  host?.mark('');
  return true;
}
async function openProject(id){
  if(native&&p?.id===id&&currentVersion()&&(p.boardName||await japan(false)===env))return close();
  if(active(db.read(id)||{})&&navigator.locks){
    const busy=(await navigator.locks.query()).held.some(lock=>lock.name===runKey(id));
    if(busy&&p?.id!==id){
      if(!p&&!$('#create'))await homePage();
      if(!p)host?.mark('');
      const msg='这份工程正在另一页收稿。请在那一页继续，或等收完再打开。';
      if(dialog.open){$('#sheetError').hidden=false;$('#sheetError').textContent=msg;}
      else toast(msg,true);
      return;
    }
  }
  await db.refresh(id);
  const next=db.read(id);
  if(!next){if(!p)await homePage();return;}
  let nextEnv;
  try{
    nextEnv=next.boardName?await openBoard(next):await japan();
    await prepareSites(nextEnv,next);
    omitBlankPlaceBodies(nextEnv,next);
  }catch(error){
    if(!p&&!$('#create')){host.mark('');await homePage();}
    if(!error.needsRegions)throw error;
    ui.retryProject=id;
    modal('missingSource','工程需要地区资料','<p>「'+esc(next.title)+'」的原位置会保留。</p><p>'+esc(error.message)+'</p>',
      btn('close','稍后再开','ghost')+btn('downloads','管理地区资料包','primary',error.packId));
    return;
  }
  if(p){if(!await leave())return;}else close();
  ui=snow();p=next;env=nextEnv;
  env.syncMaterials(p);
  Object.assign(ui,JSON.parse(sessionStorage.getItem(uiKey(id))||'{}'));
  ui.memo=drafts.read(id);
  if(ui.tab==='lead')await prepareLeadCatalog(env,p);
  if(ui.memoEdit&&findNote(ui.memoEdit.id)?.status!=='memo')ui.memoEdit=null;
  if(ui.edit){
    const turn=exchange(p,ui.edit.id);
    if(turn.lock&&!turn.linked)ui.edit=null;
  }
  host?.mark(id);
  if(active(p)||p.notes.some(q=>q.pending||q.change?.pending)||p.outgoing?.some(r=>r.status==='已交给酒馆，等待回复'))await revise(n=>{
    if(active(n))stop(n,'重新打开，未交完的工作已暂停');
    for(const r of n.outgoing||[])if(r.status==='已交给酒馆，等待回复'){
      closeReceipt(r,n.run,r.codes?.length&&r.runId===n.run?.id?'中断':'中断，未记录最终结果');
    }
    for(const q of n.notes)if(q.pending||q.change?.pending)stopQuestion(q,'上次提问未完成，可以重新提问。');
  });
  else render();
}
function missingRegions(){
  return !ui.fiction&&ui.choice?.selected==='japan'&&(!env.geo.source||ui.sample&&!env.geo.activePackIds.includes('metro'));
}
// HD-STUDIO-SAMPLE-SITE · 示例要把校园放在默认所属下，普通工程仍可稍后选址。
function needsSampleParent(){
  return ui.sample&&!ui.sites[0]?.parent;
}
function syncStart(){
  const start=$('#entryActions');
  if(start)start.innerHTML=missingRegions()?btn('downloads',ui.sample?'管理首都圈资料':'选择地区资料','primary wide'):entryChoices(ui.sample,!!$('#create').elements.goal.value.trim(),needsSampleParent());
}
async function create(skip=false){
  const data=formData($('#create'));
  if(skip&&ui.sample&&!ui.changed?.has('title'))data.title='';
  if(missingRegions())return manageRegions();
  if(!skip&&needsSampleParent()){
    const field=$('.lobby [data-site-index="0"][data-site-field="parent"]');
    field.focus();
    field.click();
    return;
  }
  const selected=ui.choice.selected;
  const existingBoard=!ui.fiction&&selected!=='japan'?ui.choice.boards.find(b=>b.id===selected):null;
  const places=ui.fiction||existingBoard||skip&&ui.sample&&!ui.changedSites?{}:locationData(ui.sites);
  if(!ui.fiction&&!existingBoard){
    const fresh=await japan(false);
    if(fresh!==env){await selectSource('japan');redrawSource();}
    if(missingRegions())return manageRegions();
    await requirePlaces(env,sitesOf(places).flatMap(s=>[s.parent,s.anchor]));
  }
  const project=await makeProject(env,{...data,...places,goal:skip?'':data.goal,sample:!skip&&ui.sample,fiction:ui.fiction,existingBoard},openBoard,db.list());
  project.areaIds=areasOf(env,project);
  await db.write(project);
  await openProject(project.id);
}
function paintSettingsClock(){
  const button=$('#projectSettings [data-do=calendar]');
  if(!button)return;
  const week=draftOf(p).worldCalendar;
  const cycle=week?.weekMode==='custom_cycle'&&week.weekNames?.length?' · '+week.weekNames.length+' 天一轮':'';
  $('#clockLabel').textContent=projectClocks(p)(null).label+cycle;
  button.disabled=!native;button.textContent=native?'查看或修改':'打开中…';
}
function settings(){
  ui.settings=structuredClone(sitesOf(p));
  modal('settings','工程设置',`<div class="projectFields">${p.boardName?blankPanel(p.boardName,paths(env,p,p.parent),!!p.amends,!!p.existingBoard,boardDetails(p).introduction):sitePanel(env,ui.settings,true,p)}
    <form id="projectSettings">${projectFields(p.title,p.goal)}
      ${workDetails(p)}
      <div class="labelLine"><span>工程默认历法<small id="clockLabel">${p.amends?esc(projectClocks(p)(null).label)+' · 沿用原作':''}</small></span>${p.amends?'':btn('calendar','查看或修改','bare')}</div>
    </form></div>`,btn('close','取消','ghost')+'<button form="projectSettings" class="primary">保存设置</button>','settingsSheet');
  if(!p.boardName)bindSites(env,dialog,ui.settings,null,p);
  paintSettingsClock();
}
async function saveSettings(data){
  const title=data.title.trim()||'未命名工程';
  await revise(async n=>{
    n.title=title;n.goal=data.goal.trim();
    if(n.boardName){
      if(!n.amends&&!n.existingBoard){
        n.boardName=data.boardName.trim()||n.title;
        n.boardIntroduction=data.boardIntroduction.trim();
      }
      n.parent=parentValue(data.parentId);
    }else Object.assign(n,locationData(ui.settings));
    draftOf(n).title=title;
    for(const file of Object.values(n.files)){
      const item=file?.drafts?.find(row=>ownsDraft(n,row));
      if(item)item.title=title;
    }
    await (await env.session(n)).verify();
    log(n,'已更新工程设置');
  });
  close();toast('工程设置已保存');
}
async function calendar(id){
  const api=pendingNative();
  if(api.dirty())throw Error('地点表单有未存改动，请先保存或返回详情。');
  const editing=sheetName==='settings';
  const saved=await editCalendars(env,p,id,editing,change=>revise(async n=>{
    change(n);
    await (await env.session(n)).verify();
    log(n,'已保存地区与历法');
  }));
  if(editing)paintSettingsClock();
  if(saved&&!editing)toast('地区与历法已保存');
}
function directoryList(query,root=''){
  const list=directoryRows(env,p),term=query.trim();
  const rows=root?list.filter(r=>env.parentOf(r)===root):
    term?list.filter(r=>r.name.includes(term)||r.id===term.toUpperCase()).sort((a,b)=>Number(b.name===term)-Number(a.name===term)):
    list.filter(r=>r.isAdministrative);
  const parents=new Set(list.map(r=>env.parentOf(r)));
  const draw=r=>`<div class="geoRow"><div><b>${esc(r.name)}</b> ${pill(r.displayType||r.type||(r.kind==='life_area'?'地区':'地点'))}${trail(env.geoPath(r.id).slice(0,-1))}</div>
    <div class="tools">${parents.has(r.id)?btn('children','展开','bare',r.id):''}${!r.isAdministrative?btn('edit','编辑','bare',r.id):''}${btn('under','新增下级','outline mini',r.id)}</div></div>`;
  return `<p class="meta">${root?esc(env.basePlace(root).name)+' 的下一级':term?'查询结果':'工程涉及的地区'} · ${rows.length} 项</p>`+rows.map(draw).join('');
}
function browse(){
  const ids=areasOf(env,p);
  modal('browse','查本体目录',`<div class="search">${icon('search')}<input type="search" autofocus id="geoQuery" placeholder="在工程涉及的地区查地点" aria-label="查找地点"></div>
    <div class="tools flat">${ids.map(id=>btn('children',esc(env.basePlace(id).name),'bare',id)).join('')}${btn('settings','选择地区','outline mini')}</div>
    <div id="matches">${directoryList('')}</div>`);
  fitList();
}
function typeLabel(id){return env.typeById.get(id)?.name||'未分类';}
const suggestType=(name,parent,hint='')=>env.suggest(name,hint,pathOf(env,p,parent));
function showNameNotice(form){
  const field=form.elements.names||form.elements.name;
  const note=form.querySelector('.nameNotice');
  note.textContent=placeNameNotice(env,p,parentValue(form.elements.parentId.value),field.value.split(/\r?\n/),
    {omit:form.id==='location'?editState.job:undefined});
  note.hidden=!note.textContent;
}
function showProposedType(){
  showNameNotice($('#location'));
  const name=$('#placeName').value.trim();
  const job=p.jobs.find(j=>j.id===editState.job);
  if(editState.typeMode!=='manual'){
    const prior=editState.rematch?null:job;
    const match=proposalType(env,p,prior,{name,parentId:parentValue($('#parent').value),hint:job?.hint});
    Object.assign(editState,match);
  }
  $('#chosenType').textContent=typeLabel(editState.typeId);
  if($('#pendingType'))$('#pendingType').hidden=!!editState.typeId||name!==job?.name;
}
function showBatchCalendar(){
  const picker=$('#batch [name="parentId"]');
  const target=$('#batchCalendar');
  if(!picker||!target)return;
  showNameNotice(picker.form);
  target.textContent=picker.value?'本批沿用'+projectClocks(p)(parentValue(picker.value)).label:'';
}
function refreshSiting(el){
  if(el.form?.id==='batch')showBatchCalendar();
  if(el.form?.id==='location')showProposedType();
}
function pickTypes(q){
  if(!q.trim())return '<p class="meta">输入分类名称，可以拆开几个词查找。</p>';
  const hits=env.searchTypes(q.trim());
  const list=hits.slice(0,40);
  return `<p class="meta">${hits.length?'找到 '+hits.length+' 项'+(hits.length>40?'，显示前 40 项':''):'暂无匹配。可拆词搜索，或先未分类。'}</p>`+
    list.map(t=>btn('type',esc(t.name)+'<small>'+esc(t.pathNames.slice(0,-1).join(' / '))+'</small>','typeChoice',t.id)).join('');
}
async function editPlace(kind,key){
  const job=kind==='proposal'?p.jobs.find(j=>j.id===key):null;
  if(job?.placeId)return editPlace('edit',job.placeId);
  if(!job){
    const api=pendingNative();close();
    ui.page='places';ui.directory=false;render();
    if(kind==='details')return api.locate(key);
    if(kind==='edit')return api.open(key);
    const parentId=kind==='under'?key:p.parent;
    return api.open(null,{isNew:true,parentId});
  }
  const row=job;
  editState={fromOrder:sheetName==='order',directory:ui.directory,job:job.id,version:job.version,placeId:job.placeId,typeId:row.typeId||'',typeMode:row.typeMode};
  modal('edit','编辑拟建地点',`<form id="location">
    <div class="labelLine"><strong>点位资料</strong>${pill('拟建','orange')}</div>
    <label>表面名<input name="name" id="placeName" value="${esc(row.name)}" autocomplete="off" required><small class="nameNotice" role="status" hidden></small></label>
    <label>所属地区或地点<select name="parentId" id="parent">${paths(env,p,row.parentId)}</select></label>
    <div class="formblock"><span>点位分类</span>${btn('chooseType','<span id="chosenType">'+esc(typeLabel(row.typeId))+'</span>'+icon('down',15),'choice')}
      ${row.hint?'<small id="pendingType" '+(row.typeId?'hidden':'')+'>建议「'+esc(row.hint)+'」</small>':''}
      <div id="typeList" hidden><div class="search">${icon('search')}<input id="typeQuery" aria-label="搜索点位分类" placeholder="名称或拆词，如 天文 部室"></div>
      <div class="tools">${btn('clearType','未分类','bare')}${btn('autoType','按名称匹配','bare')}</div><div id="types"></div></div>
    </div>
    <label>一句话介绍 <small>地图卡片与附近列表</small><textarea name="summary" rows="2">${esc(row.summary)}</textarea></label>
    <label>常驻正文<textarea name="body" rows="4" placeholder="由你填写">${esc(row.body)}</textarea></label>
    </form>`,`${btn('saveProposed','保存拟建修改','outline')}<button form="location" class="primary">手动建成</button>`);
  showNameNotice($('#location'));
}
async function commitPlace(propose){
  const f=$('#location');
  if(!f.reportValidity())return;
  const form={...formData(f),typeId:editState.typeId,typeMode:editState.typeMode,id:editState.id};
  form.parentId=parentValue(form.parentId);
  const j=editState.job;
  const id=await revise(n=>{
    const current=n.jobs.find(x=>x.id===j);
    if(!current||current.version!==editState.version||current.placeId!==editState.placeId)
      throw new DOMException('这处地点刚刚有了新稿。这里的输入还在，请先复制要保留的内容，再从工程目录打开新稿。','InvalidStateError');
    if(current.name!==form.name.trim())current.hint='';
    return savePlace(env,n,form,j,propose?'propose':'save');
  });
  if(editState.fromOrder){editState=null;return showOrder();}
  const returnToDirectory=editState.directory;
  close();ui.spot=id||j||p.jobs.at(-1)?.id;ui.page='places';ui.directory=returnToDirectory;if(returnToDirectory)ui.fold=new Set();
  render();
  $('.spot')?.scrollIntoView({block:'nearest'});toast(propose?'已更新拟建清单':'已保存到本工程');
}
function showBatch(){
  const parentId=p.parent||(p.boardName?null:'');
  modal('batch','批量建点',`<form id="batch"><label>本批所属地区或地点<select name="parentId" required>${paths(env,p,parentId)}</select><small id="batchCalendar" aria-live="polite"></small></label>
    <label><span>表面名 <small>每行一处</small></span><textarea name="names" rows="7" placeholder="依次填写想建立的地点" required></textarea><small class="nameNotice" role="status" hidden></small><small>按名称匹配分类，没匹配到就留为未分类。加入拟建清单后可写要求，确认派发才交给写手。</small></label></form>`,
    '<button form="batch" class="outline" value="queue">加入拟建清单</button><button class="primary" form="batch" value="manual">直接建成，正文留空</button>','narrow');
  showBatchCalendar();
}
// HD-STUDIO-ORDER-NOTE · 同单分次和续做沿用本单要求。
function writingBrief(value){
  return `<label><span>本单给写手的要求 <small>分次派发和续做都沿用，不带到新单</small></span><textarea name="instruction" aria-label="本单给写手的要求" rows="3">${esc(value)}</textarea></label>`;
}
const orderKey=batch=>batch.partId;
function orderActions(batch,times){
  if(!batch.jobs.length)return btn('close','返回工程','outline');
  const label=ui.orderProfile?(batch.resume?'确认续做':'确认派发')+' '+batch.jobs.length+' 项'+(times>1?' · 分 '+times+' 次':''):'选择写手';
  const confirm=`<div class="sendChoice"><select id="confirmMode" aria-label="收稿方式">${Object.entries(modesFor(ui.orderConfig)).map(([id,text])=>'<option value="'+id+'" '+(ui.mode===id?'selected':'')+'>'+text+'</option>').join('')}</select>${btn('sendNow',label,'primary')}</div>`;
  return `<button class="outline" form="order">仅保存要求</button>${confirm}`;
}
// HD-STUDIO-DISPATCH · 核对和实际派发由同一份资料生成。每次交给酒馆后单独记下消息。
function paperState(node){
  const folds=new Map();
  for(const d of node.querySelectorAll('details[data-fold]')){
    const texts=[...d.querySelectorAll('.dl-text')].map(el=>el.scrollTop);
    folds.set(d.dataset.fold,{open:d.open,texts});
  }
  const stages=new Set([...node.querySelectorAll('.dl-after:checked')].map(el=>el.name));
  return {top:$('.sheetBody').scrollTop,folds,stages};
}
function restorePaper(node,state){
  if(!state)return;
  for(const el of node.querySelectorAll('.dl-after'))if(state.stages?.has(el.name))el.checked=true;
  for(const d of node.querySelectorAll('details[data-fold]')){
    const before=state.folds.get(d.dataset.fold);
    if(!before)continue;
    d.open=before.open;
    const texts=d.querySelectorAll('.dl-text');
    before.texts.forEach((y,i)=>{if(texts[i])texts[i].scrollTop=y;});
  }
  $('.sheetBody').scrollTop=state.top;
}
function updatePaper(node,html){
  const state=paperState(node);
  node.innerHTML=html;
  restorePaper(node,state);
}
// HD-STUDIO-PREVIEW · 只在展开时试算。预设页、统筹与逐组派单共用发送前的酒馆处理。
async function preparePreview(role,messages,mode=receivedAs(role),profile=selectedModel(role)){
  if(!profile)return {messages,note:'未选连接，当前显示组装稿。'};
  return host.preview({scope:p.id,role,profile,thinking:thinkingMode(role,profile),messages,stream:mode==='stream',maxTokens:outputBudget(role,profile)});
}
async function showPrepared(node,key,prepare,state){
  node.textContent='正在准备预览…';
  try{
    const {messages,post,note,processed}=await prepare();
    if(!node.isConnected||!dialog.open)return;
    node.innerHTML=(note?'<p class="meta">'+esc(note)+'</p>':'')+messageList(messages,key,post,processed);
    if(state)restorePaper(node,{...state,top:$('.sheetBody').scrollTop});
  }catch(e){if(node.isConnected)node.textContent=e.message;}
}
async function previewLead(project,question,edit=false){
  const owner=p.id,prepared=await leadPreview({env,p:project,current:leadPlace(),question});
  if(p?.id!==owner)return;
  const caption=!question?'还没写问题，先看已备资料':prepared.limit?'按需查阅，最多 '+prepared.limit+' 次':'直接答复';
  modal('leadPreview',(edit?'重答':'山雀统筹')+' · 发送预览',
    '<p class="meta" id="leadCaption">'+esc([selectedModel('lead'),caption].filter(Boolean).join(' · '))+'</p><div id="leadPrepared"></div>',
    btn('close',edit?'返回编辑':'回到统筹视角','primary'));
  return showPrepared($('#leadPrepared'),'lead-first',()=>preparePreview('lead',prepared.messages));
}
function previewOrder(node,inputs,config,mode,authorInstruction){
  const state=paperState(node);
  node.innerHTML=deliveryView(inputs,{profile:config.profile||'未选写手',config,mode,editable:true,authorInstruction});
  restorePaper(node,state);
  for(const row of node.querySelectorAll('details[data-send-group]')){
    const box=row.querySelector('.dl-request');
    const load=()=>{
      if(!row.isConnected||!row.open||!dialog.open||box.childNodes.length)return;
      const codes=inputs.groups[Number(row.dataset.sendGroup)];
      const role=writerRole(inputs.items.find(item=>item.code===codes[0])),route=config.writers[role];
      void showPrepared(box,row.dataset.fold,()=>preparePreview(role,writingMessages(inputs,codes,config),
        receiveMode(mode,route),route.profile),state);
    };
    row.addEventListener('toggle',()=>{
      if(!row.open||box.childNodes.length)return;
      if(state.folds.get(row.dataset.fold)?.open)setTimeout(load,250);
      else load();
    });
  }
}
function orderPreview(){
  const node=$('#orderPreview');
  if(!node)return;
  const batch=nextBatch(p),key=orderKey(batch);
  const dirty=ui.orderDrafts.has(key);
  ui.orderConfirmation=previewBatch(env,p,orderDraft(),batch);
  if(dirty!==ui.orderDrafts.has(key)){
    ui.recovery=availableOriginals();
    if($('#orderReturn'))$('#orderReturn').innerHTML=pauseInfo(p.run);
    $('.dock').outerHTML=dock(env,p,ui,writerRun);
  }
  previewOrder(node,ui.orderConfirmation.inputs,ui.orderConfig,ui.mode,ui.orderConfirmation.value);
}
function pauseInfo(run,footerId=''){
  if(!run||!['paused','partial'].includes(run.state))return '';
  const sent=p.outgoing?.filter(r=>r.runId===run.id)||[];
  const failed=sent.filter(r=>r.codes?.some(c=>run.issues?.[c]&&!run.committed.includes(c)));
  return (failed.length?failed:[sent.at(-1)]).map(record=>{
    const retry=recoverable(record);
    const cause=retry.length?retry[0].entry.name+(retry.length>1?'等 '+retry.length+' 项':'')+(retry.some(({entry})=>editingPlace(entry))?' · 这一项正在编辑，原稿已保留':' · 原回件可补收'):
      run.pauseReason||record?.reason||record?.status;
    const label=retry.length?'核对原稿':record?.thought||record?.checklist||record?.reply||record?.unread?'查看回件':'查看发送记录';
    return cause&&cause!=='已暂停'?'<div class="pauseLine"><span>'+esc(cause)+'</span>'+(record&&record.id!==footerId?btn('receipt',label,'bare mini',record.id):'')+'</div>':'';
  }).join('');
}
function showOrder(){
  const jobs=todo(p);
  if(active(p)||!jobs.length){
    if(!p.run)return showBatch();
    return modal('sent','本单与发送记录',runView(p.run),btn('sourceTab','全部转交记录','ghost','sent')+btn('progress','查看进度','outline'),'orderCheck');
  }
  const batch=nextBatch(p),inputs=packet(env,p),key=orderKey(batch);
  const draft=ui.orderDrafts.get(key)??batch.instruction;
  syncReceiveMode(p,ui,batch);
  ui.orderConfig=writerRoutes(batch.jobs);ui.orderProfile=ui.orderConfig.profile;
  const order=inputs.items.length?`${writingBrief(draft)}<div id="orderPreview"></div>`:'';
  const ordered=[...batch.jobs,...jobs.filter(j=>!batch.jobs.includes(j))];
  const plan=orderPlan(p,jobs);
  const postponed=new Set(jobs.filter(j=>j.held).map(j=>j.id));
  for(const j of [...jobs].sort((a,b)=>plan.wave.get(a.id)-plan.wave.get(b.id)))
    if(plan.parents.get(j.id)?.some(parent=>postponed.has(parent.id)))postponed.add(j.id);
  modal('order',batch.resume?'核对续做':'核对派发',`<form id="order" data-batch="${esc(key)}">
    <div class="labelLine"><strong>${inputs.items.length?'这次发给写手':'这一单已全部暂缓'}</strong>${btn('models',esc(ui.orderConfig.label||'选择写手'),'bare mini')}</div>
    ${batch.resume?'<div id="orderReturn">'+pauseInfo(p.run)+'</div>':''}${order}
    <details data-fold="order-edit" ${inputs.items.length?'':'open'}><summary>调整工作单或暂不派发 · ${jobs.length} 项</summary>${ordered.map(j=>{
      const item=inputs.items.find(x=>x.job===j.id);
      return `<div class="job"><div><b>${esc(workLabel(j))} · ${esc(j.name)}</b> ${item?pill('第 '+item.group+' 次','green'):pill(j.held?'暂不派':postponed.has(j.id)?'上级暂缓':plan.blocked.has(j.id)?'请重选上级':'下一单','orange')}${trail(isTerm(j)?termLocation(plan.view,j.term):pathOf(env,plan.view,j.parentId))}</div><div class="tools">${btn('proposal','修改','bare',j.id)}${btn('exclude',j.held?'恢复派发':'暂不派','bare',j.id)}</div></div>`;
    }).join('')}</details></form>`,orderActions(batch,inputs.groups.length),'orderCheck');
  orderPreview();
  if(ui.orderPage){
    const {state,control}=ui.orderPage;
    restorePaper($('#order'),state);
    const target=[...dialog.querySelectorAll('[data-do]')].find(b=>b.dataset.key===control);
    if(target&&control){target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'});}
    ui.orderPage=null;
  }
}
function orderDraft(){
  const form=$('#order');
  if(!form?.elements.instruction)return '';
  const instruction=form.elements.instruction.value.trim();
  if(instruction===nextBatch(p).instruction)ui.orderDrafts.delete(form.dataset.batch);
  else ui.orderDrafts.set(form.dataset.batch,instruction);
  return instruction;
}
// HD-STUDIO-CONSULT · 统筹只给建议。讨论、拍板、拟建与派发分开。
let leadRun;
const findNote=id=>p.notes.find(n=>n.id===id);
const summaries=summaryView({
  project:()=>p,revise,modal,close,toast,report,
  shown:()=>dialog.open&&sheetName==='discussionSummary',editor:()=>$('#summaryText'),
  async prepare(){
    const profile=selectedModel('lead');
    if(!profile){await showModels(null,'lead');return;}
    const send=await readySender(profile,'lead',{summary:true});
    if(send)return options=>send({...options,stream:receivedAs('lead')==='stream'});
  }
});
function paintLead(){
  updateReceivingStatus(leadRun);
  const bar=$('#leadStatus'),button=$('[data-do=consult]');
  if(!bar||!button)return;
  const area=$('[data-scroll=notes]');
  const following=area&&area.scrollHeight-area.scrollTop-area.clientHeight<10;
  bar.hidden=!leadRun;
  const text=leadRun?(leadRun.batch||'')+(flowText(leadRun.flow)||leadRun.stage)+' · '+Math.floor((Date.now()-leadRun.since)/1000)+' 秒':'';
  const label=bar.querySelector('span'),receipt=bar.querySelector('button');
  if(label.textContent!==text)label.textContent=text;
  receipt.hidden=!leadRun?.receipt;
  receipt.dataset.key=leadRun?.receipt||'';
  const preview=leadRun?.flow?.kind==='思考'?'查看思考':'查看接收';
  if(receipt.textContent!==preview)receipt.textContent=preview;
  button.classList.toggle('stopTask',!!leadRun);
  button.classList.toggle('primary',!leadRun);
  const action=leadRun?'stop':'ask';
  if(button.dataset.state!==action){
    button.dataset.state=action;
    button.innerHTML=leadRun?icon('pause',15)+' 停止':icon('send',15)+' 问统筹';
  }
  if(following)area.scrollTop=area.scrollHeight;
  const mode=$('.composer .leadMode');if(mode)mode.textContent=receivedAs('lead')==='stream'?'流式':'非流式';
  button.title=leadRun?'停止本次讨论':selectedModel('lead')||'先选择统筹连接';
}
function endLead(task){
  if(leadRun!==task)return;
  clearInterval(task.timer);leadRun=null;paintLead();
}
async function cancelLead(reason='已停止本次讨论'){
  const task=leadRun;if(!task)return;
  task.controller.abort();endLead(task);
  if(p?.id===task.owner)await revise(n=>{
    const q=n.notes.find(t=>t.id===task.qid);if(q)stopQuestion(q,reason);
    log(n,reason);
  });
}
function editQuestion(id){
  if(leadRun)return toast('请先等统筹答完，或停止这次讨论。');
  const {q}=editable(p,id,true);
  if(ui.edit&&ui.edit.id!==id)return toast('还有一条提问在编辑，请先完成或取消。');
  ui.removing='';
  ui.edit={id,text:q.change?.text??q.text};
  render();
  const field=$('[name=rewrite]');
  field?.focus({preventScroll:true});
  field?.scrollIntoView({block:'nearest'});
}
function showVersions(id){
  const html=[...findNote(id).versions].reverse().map(t=>{
    const rows=t.lines||[{status:'question',time:t.time,text:t.question},{status:'lead',text:t.answer,receipt:t.receipt}];
    return '<section class="passage">'+rows.map(row=>{
      const who=row.status==='lead'?'统筹':row.status==='memo'?'手记':'你';
      return '<h3>'+who+(row.time?'　'+when(row.time):'')+'</h3>'+
        (row.status==='lead'?answerDialogue(row,p.outgoing):dialogue(row.text));
    }).join('')+'</section>';
  }).join('');
  modal('versions','此前的问答',html,btn('close','返回讨论','outline'));
}
async function askLead(retry=''){
  if(leadRun)return;
  const turn=retry?editable(p,retry,true):null;
  const question=(retry?(ui.edit?.id===retry?ui.edit.text:turn.q.change?.text??turn.q.text):ui.memo).trim();
  if(!question)return retry?toast('先写下要问的内容。'):guideLead();
  const owner=p.id,editing=ui.edit;
  const profile=selectedModel('lead');
  if(!profile)return showModels();
  const sendToLead=await readySender(profile,'lead');
  if(!sendToLead||p?.id!==owner||leadRun||retry&&editing!==ui.edit)return;
  if(!retry&&question!==ui.memo.trim())return toast('问题已改动，请重新点「问统筹」。');
  if(retry&&ui.edit?.id===retry&&ui.edit.text.trim()!==question)return toast('问题已改动，请重新发送。');
  const current=leadPlace(),original=ui.memo;
  let snapshot;
  const own=await revise(n=>{
    snapshot=structuredClone(retry?beforeQuestion(n,retry):n);
    if(retry)return restartQuestion(n,retry,question);
    const pending={...note(question,'question'),pending:true};
    n.notes.push(pending);
    return pending;
  },{bottom:true});
  if(retry){
    ui.edit=null;
    if(ui.memoEdit&&!findNote(ui.memoEdit.id))ui.memoEdit=null;
    ui.removing='';
    remember();
  }else finishMemo(owner,original);
  const controller=new AbortController(),task=leadRun={controller,owner,qid:own.id,stage:'统筹正在读资料',since:Date.now()};
  task.timer=setInterval(paintLead,1000);paintLead();
  if(!retry)requestAnimationFrame(()=>{const area=$('[data-scroll=notes]');if(area&&leadRun===task)area.scrollTop=area.scrollHeight;});
  const onStage=s=>{task.stage=s;paintLead();};
  const stream=receivedAs('lead')==='stream';
  const subject=question.slice(0,60);
  const ask=(messages,round,step)=>{
    controller.signal.throwIfAborted();
    if(round===1)task.lookupFrom=task.receipt;
    const title=step.kind==='final'?'正式答复':round?'核对资料':'问统筹';
    Object.assign(task,{since:Date.now(),receipt:'',flow:null,batch:title+' · ',stage:'正在发送'});
    paintLead();
    let length=0;
    return sendToLead({messages,stamp:(n,id)=>{
      task.receipt=id;
      const record=n.outgoing.at(-1);
      record.step=step;
      if(task.lookupFrom)record.lookupFrom=task.lookupFrom;
      const q=n.notes.find(m=>m.id===own.id);
      if(q)q.receipt=id;
    },title:title+' · '+subject,stream,signal:controller.signal,
      onThinking:()=>{if(leadRun===task)onStage('统筹正在思考');},
      onText:part=>{if(leadRun===task&&(!length||part.length-length>=40)){length=part.length;onStage('已收到 '+length+' 字');}}});
  };
  const onReply=(reply,raw,step)=>leadRun===task&&revise(n=>{
    const record=n.outgoing?.find(x=>x.id===task.receipt);
    if(!record)return;
    if(!reply){record.status='收到回复，格式未识别';record.unread=raw;delete record.reply;return;}
    if(raw)record.reply=raw;
    if(step.kind==='final'&&reply.queries){
      record.status='查阅已结束，未交正式答复';
      return;
    }
    const count=queryCount(reply.queries);
    record.title=(count?'查阅目录 '+(step.round+1)+'/'+step.limit:reply.queries?'结束查阅':'正式答复')+' · '+subject;
    record.status=count?'已收到 '+count+' 项查询':reply.queries?'无需继续查阅':
      reply.jobs.length?'已读出 '+reply.jobs.length+' 项工作':'已读出答复';
  });
  const onRead=rows=>leadRun===task&&revise(n=>{
    const record=n.outgoing?.find(x=>x.id===task.receipt);
    if(!record)return;
    record.findings=rows;
    record.status='已查阅 '+readingCount(rows)+' 项';
  });
  void consult({env,p:snapshot,current,question,ask,onStage,onReply,onRead,signal:controller.signal}).then(reply=>run(async()=>{
    if(leadRun!==task||p?.id!==owner)return;
    try{
      await revise(n=>{
        const entry={...note(reply.text,'lead'),...reply,profile,receipt:task.receipt,questionId:own.id};
        const record=reply.usedSources&&n.outgoing.find(r=>r.id===task.receipt);
        if(record){record.usedSources=reply.usedSources;delete entry.usedSources;}
        delete n.notes.find(q=>q.id===own.id).pending;
        n.notes.push(entry);
        acknowledgeReceipts(n,snapshot);
        log(n,'本轮选用 '+reply.titles.length+' 条资料，提出 '+reply.jobs.length+' 项工作。');
      },{replyStart:true});
    }catch(e){
      task.saveError=true;
      throw e;
    }
    endLead(task);
  })).catch(error=>run(async()=>{
    if(leadRun!==task)return;
    endLead(task);
    if(p?.id!==owner)return;
    const reason=task.saveError?'收到回复，未能保存到讨论。'+error.message:error.message;
    await revise(n=>{
      const q=n.notes.find(x=>x.id===own.id);
      if(q)stopQuestion(q,reason);
      const record=n.outgoing?.find(x=>x.id===task.receipt);
      if(task.saveError&&record)record.status='收到回复，未存入讨论';
      log(n,reason);
    },{bottom:true});
    toast(reason,true);
  }));
}
function readLog(key){
  const n=findNote(key);
  const look=lookupView(readLogRows(n));
  modal('readLog','随信资料与查阅记录',`<p class="meta">${esc(n.profile)} · ${when(n.time)}</p>${look}${readItems(n)}`,btn('sources','管理资料','outline')+btn('close','返回讨论','primary'),'narrow');
}
// HD-STUDIO-DECISION · 原回复留在历史，拍板和还要讨论的内容由作者定。
function reviewDecision(key){
  const entry=findNote(key);
  const saved=entry.status==='decision'?entry:entry.confirmed?findNote(entry.confirmed):null;
  const pending=saved?.open??entry.open??'';
  modal('decision',saved?'修改拍板':'核对拍板',`<form id="adoptDecision" data-key="${key}"><label>定下来的事<textarea name="text" rows="5" required>${esc(saved?.text??entry.decision)}</textarea></label>
    <label>使用范围<select name="scope">${jobOptions(p,saved?.scope||'lead')}</select></label>
    <label><span>留待讨论 <small>已解决的可以删掉</small></span><textarea name="pending" rows="3" placeholder="没有待定问题时留空">${esc(pending)}</textarea></label></form>`,
    btn('close','返回讨论','ghost')+'<button class="primary" form="adoptDecision">'+(saved?'保存修改':'确认拍板')+'</button>');
}
async function confirmDecision(form){
  const {text,scope,pending}=formData(form),id=form.dataset.key;
  if(!text.trim())throw Error('请保留想拍板的部分。');
  await revise(n=>{
    const original=n.notes.find(r=>r.id===id);
    if(!original)throw Error('这条拍板已经变化。');
    const prior=original.status==='lead'?(original.confirmed?n.notes.find(x=>x.id===original.confirmed):null):original;
    if(prior&&prior.status!=='decision')throw Error('这次拍板已撤回，请重新核对。');
    const decision=prior||note(text,'decision',scope);
    Object.assign(decision,{text:text.trim(),scope,open:pending.trim()});
    if(!prior&&original.decisionMentions?.text?.text===decision.text)
      decision.refMentions=structuredClone(original.decisionMentions);
    if(decision.refMentions?.text?.text!==decision.text)delete decision.refMentions;
    if(!prior){decision.from=id;original.confirmed=decision.id;n.notes.push(decision);}
    log(n,prior?'已更新拍板和待定事项':'已确认拍板');
  },{bottom:findNote(id).status==='lead'&&!findNote(id).confirmed});
  close();toast('已保存拍板，尚未派发');
}
function afterDecision(key){
  const box=$('#memo textarea');
  if(!box)return;
  const n=findNote(key),prior=findNote(n.from);
  if(prior?.jobs?.some((j,i)=>!prior.added?.includes(i)))return review.open(prior.id);
  if(ui.memo.trim()){box.focus();return toast('输入框里还有你写的内容，已保留。');}
  setMemo('按刚确认的约定，拟出现在就能做的第一份工作单。只列本轮能直接写入的项目，其他留到下一步。');
  box.focus();box.select();
}
const review=reviewPanel({project:()=>p,context:()=>env,modal,mode:()=>ui.mode,orderNote:key=>ui.orderDrafts.get(key||'initial'),previewOrder});
async function confirmJobs(sendNow=false){
  const {state,profile,mode,config,editing,back}=review.snapshot();
  const selected=state.rows.filter(r=>r.include);
  const labels=selected.filter(j=>j.typeOnly).length;
  if(!sendNow||editing||selected.length===labels){
    const length=await revise(async n=>{
      const jobs=await storeReview(env,n,state);
      if(!editing)for(const job of jobs)job.receiveMode=mode;
      if(!editing&&jobs.length)log(n,'只存清单，尚未派发');
      return jobs.length;
    },{materials:labels>0});
    review.checked();
    if(editing)ui.orderDrafts.delete(state.partId);
    ui.mode=mode;
    if(editing&&back)showOrder();else close();
    toast(editing?'已保存工作单，尚未派发':[labels&&'已保存 '+labels+' 项分类',length&&'已存 '+length+' 项，尚未派发'].filter(Boolean).join(' · '));
    return;
  }
  pendingNative();
  if(active(p))throw Error('上一单还在接收中，可以先存清单。');
  if(!profile){ui.afterModels='jobs';return showModels(null,missingRole(config));}
  if(JSON.stringify(config)!==JSON.stringify(writerRoutes(state.rows.filter(r=>r.include)))){
    review.reopen();throw Error('写手连接或提示词已变化，请核对后派发。');
  }
  const before=JSON.stringify(state);
  const sendToWriter=await readyWriters(config);
  if(!sendToWriter)return;
  await startWriter({mode,profile,config,sendToWriter},async n=>{
    if(before!==JSON.stringify(state))throw Error('工作单内容已变化，请再确认一次。');
    const jobs=await storeReview(env,n,state,true);
    return jobs.map(j=>j.id);
  });
  review.checked();
}
function guideLead(){
  const count=p.refs.filter(r=>r.selected).length;
  const intro=count?'已选 '+count+' 条资料。可以先核对资料，或填入示例再改写。':
    '有世界书或聊天记录，可以先挑资料。只有想法也能直接讨论。';
  const choices=count?btn('sources','核对已选资料','outline')+btn('guideText','填入示例','primary'):
    btn('guideText','填入示例','outline')+btn('pickSource','挑选资料','primary');
  modal('leadStart','这次想从哪里开始？','<p class="copy">'+intro+'</p>'+
    (p.goal?'<p class="leadIntent">'+esc(p.goal)+'</p>':''),choices,'narrow');
}
function startQuestion(){
  close();
  const box=$('#memo textarea');
  if(!box)return;
  const draft=openingExample(p,box.value);
  const fill=draft!==box.value;
  if(fill)setMemo(draft);
  box.focus();
  if(fill)box.select();
}
function showGoal(){
  modal('goal','创作意向',`<form id="goal"><label>现在想做什么<textarea rows="6" name="goal">${esc(p.goal)}</textarea></label></form>`,'<button form="goal" class="primary">保存意向</button>','narrow');
}
async function memo(status){
  const text=ui.memo.trim();
  if(!text){$('#memo textarea').focus();toast('先写下内容');return;}
  const owner=p.id,original=ui.memo;
  await revise(n=>{n.notes.push(note(text,status));},{bottom:true});
  finishMemo(owner,original);
  if(status==='memo')toast('已存为手记，下次问统筹时会带上。');
}
async function memoAction(action,key){
  const row=findNote(key);
  if(row?.status!=='memo')throw Error('这条手记已变化，请重新选择。');
  if(action==='editMemo'){
    if(ui.memoEdit&&ui.memoEdit.id!==key)return toast('还有一条手记在编辑，请先保存或取消。');
    ui.memoEdit={id:key,text:row.text};
    ui.memoRemoving='';
    render();
    const field=$('[name=memoEdit]');
    field?.focus({preventScroll:true});
    field?.scrollIntoView({block:'nearest'});
    return;
  }
  if(action==='removeMemo'||action==='keepMemo'){
    ui.memoRemoving=action==='removeMemo'?key:'';
    return render();
  }
  if(action==='cancelMemo'){ui.memoEdit=null;return render();}
  if(action==='deleteMemo'&&ui.memoRemoving!==key)return;
  const text=ui.memoEdit?.id===key?ui.memoEdit.text:undefined;
  await revise(n=>changeMemo(n,key,action,text));
  if(action==='deleteMemo')ui.memoRemoving='';
  if(action==='saveMemo'&&ui.memoEdit?.id===key&&ui.memoEdit.text===text){
    ui.memoEdit=null;
    render();
  }
}

// HD-STUDIO-SOURCES · 来源自己选，标题和正文分两步取用。
let bookState=null,shelf=[],cardId='',flashRun;
const sourceKind={card:'卡内嵌书',book:'关联世界书',chat:'聊天记录'};
// HD-STUDIO-CARDS · 只在资料页选卡，搜索和返回不切换酒馆角色。
function findCards(text){
  const finder=$('#cardFinder');
  if(!finder.style.minHeight)finder.style.minHeight=finder.offsetHeight+'px';
  const words=text.normalize('NFKC').toLowerCase().trim().split(/\s+/);
  let count=0;
  for(const row of $('#cardMatches').children){
    row.hidden=!words.every(w=>row.dataset.find.includes(w));
    if(!row.hidden)count++;
  }
  $('#cardCount').textContent=count+' 张';
  $('#noCardMatch').hidden=!!count;
  $('#cardMatches').scrollTop=0;
}
function chooseCard(open){
  const pane=$('.pickSource .sheetBody'),finder=$('#cardFinder'),current=$('#sourceCurrent');
  if(open)finder.dataset.top=pane.scrollTop;
  current.hidden=open;finder.hidden=!open;
  pane.scrollTop=open?0:Number(finder.dataset.top);
  if(open){
    const input=$('#cardQuery');
    input.focus({preventScroll:true});input.select();
  }else current.querySelector('button').focus({preventScroll:true});
}
async function pickSource(requested){
  const cards=host.cards(),names=new Map();
  for(const c of cards)names.set(c.name,(names.get(c.name)||0)+1);
  const previous=sheetName==='book'?bookState?.book.card:'';
  const selected=[requested,previous,cardId,p.cardId].map(id=>cards.find(c=>c.id===id)).find(Boolean)||cards.find(c=>c.current);
  cardId=selected?.id||'';
  const label=c=>'<span>'+esc(c.name)+(names.get(c.name)>1?'<small>'+esc(c.id)+'</small>':'')+'</span>'+(c.current?'<small>酒馆当前</small>':'');
  const rows=cards.map(c=>btn('useCard',label(c)+icon('next',15),'shelfLine',c.id,
    'data-find="'+esc((c.name+' '+c.id).normalize('NFKC').toLowerCase())+'" aria-pressed="'+(c.id===cardId)+'"')).join('');
  const current=selected?'<div class="cardLine">角色卡'+label(selected)+btn('changeCard','换卡','outline mini')+'</div>':'';
  const selector='<div id="sourceCurrent" '+(selected?'':'hidden')+'>'+current+'<div id="sourceList" aria-live="polite"></div></div>'+
    (rows?'<div id="cardFinder" '+(selected?'hidden':'')+'><div class="cardLine">'+
      '<input id="cardQuery" type="search" aria-label="查找角色卡" placeholder="查角色卡名或文件名" autocomplete="off">'+
      '<small id="cardCount" role="status">'+cards.length+' 张</small>'+(selected?btn('keepCard','取消换卡','bare mini'):'')+
      '</div><div id="cardMatches">'+rows+'</div><p id="noCardMatch" hidden>没有找到匹配的角色卡。</p></div>':
      '<p>酒馆里还没有可选的角色卡，可以从文件选世界书。</p>');
  const pick='<input type="file" accept=".json,application/json" id="bookFile" hidden>'+btn('bookFile','从文件选世界书','outline mini');
  modal('pickSource','选择酒馆资料',selector,btn(bookState?'book':'sources','返回'+(bookState?'勾选':'资料'),'ghost')+pick,'pickSource');
  $('.sheetBody').scrollTop=0;
  const query=$('#cardQuery');
  if(!cardId)return query?.focus();
  query.onkeydown=e=>{
    if(e.key==='Escape'&&!e.isComposing){e.preventDefault();chooseCard(false);}
  };
  $('#sourceCurrent button').focus({preventScroll:true});
  $('#sourceList').textContent='正在读取资料目录…';
  const choice=cardId;
  let options;
  try{options=await host.sources(choice);}
  catch(e){if(sheetName==='pickSource'&&cardId===choice)$('#sourceList').innerHTML='<p>'+esc(e.message)+'</p>'+btn('pickSource','重新读取','outline mini');return;}
  if(sheetName!=='pickSource'||choice!==cardId)return;
  shelf=options;
  $('#sourceList').innerHTML=Object.entries(sourceKind).map(([kind,label])=>{
    const rows=options.filter(o=>o.kind===kind);
    if(!rows.length)return '';
    return `<h3>${label}</h3>${rows.map(o=>btn('fromShelf',icon(kind==='chat'?'paper':'book',18)+'<span>'+esc(o.name.replace(/^卡内嵌 · /,''))+'</span>'+(o.count?'<small>'+o.count.toLocaleString('zh-CN')+' 条</small>':o.current?'<small>当前</small>':'')+icon('next',15),'shelfLine',o.id)).join('')}`;
  }).join('')||'<p class="meta">这张卡还没有关联资料。</p>';
  if(options.notice)$('#sourceList').insertAdjacentHTML('beforeend','<p class="meta">'+esc(options.notice)+'</p>'+btn('pickSource','重新读取','outline mini'));
}
async function fromShelf(id){
  const row=shelf.find(r=>r.id===id);
  if(!row)throw Error('请重新选择资料。');
  const choice=cardId;
  const data=await host.read(id);
  if(sheetName!=='pickSource'||choice!==cardId)return;
  return offerBook({...catalogue(data,data.name),kind:row.kind,source:row.id,card:choice,cardName:data.cardName});
}
async function chooseBook(book){
  const owner=p.id;
  const [{openBook},sig]=await Promise.all([import('./titles.mjs'),catalogueStamp(book)]);
  if(p?.id!==owner)return;
  bookState=openBook(p,book,sig);
  showBook();
}
function showBook(start=false){
  const b=bookState;
  if(!b)return pickSource();
  const chat=b.book.kind==='chat',profile=selectedModel('sort');
  const tools=chat?'':flashRun?btn('flash','停止分拣','stopTask mini'):btn('sortPreview','预览分拣','outline mini','','title="'+esc(profile||'可先预览，再选分拣连接')+' · 只发标题"');
  const hint=chat?'只把选中的发言用作工程资料。':profile?'分拣只发标题，预览时可切换范围。':'可以手选，也可以先预览标题，再选分拣连接。';
  const header=`<div class="bookTitle"><strong title="${esc(b.book.book)}">${esc(b.book.book)}</strong><small>${b.book.rows.length.toLocaleString('zh-CN')} 条</small>${btn('pickSource','换资料','outline mini','',flashRun?'disabled':'')}</div>
    ${chat?'':`<div id="findTitles"><input type="search" id="words" autocomplete="off" value="${esc(b.query)}" placeholder="查标题或 #编号，多个词用空格隔开" aria-label="筛标题或编号">
    ${tools}</div>`}
    <div class="bookHints"><div id="bookUse"></div><p class="meta" id="flashState" role="status">${esc(b.feedback||hint)}</p>${!chat&&!flashRun&&b.groups?.scope.length<b.book.rows.length&&p.directories?.[b.sig]?btn('restoreGroups','恢复全书分组','bare'):''}</div>
    <div id="bookFilters"></div><div id="bookBulk"></div>`;
  const foot='<div id="bookDelta" role="status"></div>'+btn('sources','返回资料','ghost')+btn('adoptBook','应用选择','primary','','id="adopt"');
  const top=start?0:b.top??(sheetName==='book'?$('.sheetBody').scrollTop:0);
  modal('book',chat?'聊天记录':'世界书',`<div class="bookHeader">${header}</div><section id="bookRows"></section>`,foot,'bookPicker'+(chat?' chatPick':''));
  paintBook();
  b.height=fitList(b.height);
  const panel=$('.sheetBody');
  panel.scrollTop=top;b.top=null;
  rememberBook(b,panel.scrollTop);
  let ticking=false;
  panel.addEventListener('scroll',()=>{
    if(ticking)return;
    ticking=true;
    requestAnimationFrame(()=>{
      ticking=false;
      if(panel.isConnected&&sheetName==='book'&&b===bookState)rememberBook(b,panel.scrollTop);
    });
  },{passive:true});
}
function rememberBook(b,top){
  if(!b.remember(top))$('#flashState').textContent='浏览器未能暂存，请先应用选择。';
}
function stopFlash(){
  if(!flashRun)return;
  clearInterval(flashRun.timer);flashRun.controller.abort();flashRun=null;
  if(bookState)bookState.feedback='分组已停止，原勾选保留。';
}
function sortPreview(){
  const b=bookState,profile=selectedModel('sort');
  const {ranges,active}=titleRanges(b);
  const {rows:scope,count}=active,omitted=scope.length-count;
  const job=count?flashTask(scope):null;
  b.preview={scope,job,profile};
  const pick=ranges.map(r=>btn('sortRange',r.name+' '+r.count.toLocaleString('zh-CN'),'',
    r.key,'aria-pressed="'+(r===active)+'"')).join('');
  const ok=!profile&&job?btn('models','选择分拣连接','primary'):btn('flash','确认分拣 · '+count+' 条','primary','',job?'':'disabled');
  modal('sortPreview','分拣前预览','<strong>'+esc(b.book.book)+'</strong><div class="segmented" id="scopeTitles" role="group" aria-label="分拣范围">'+pick+'</div>'+
    '<p>'+esc(profile||'未选连接')+' · 只发分拣规则、临时序号和标题。'+(omitted?'略过 '+omitted+' 条空标题或编号待核的条目。':'')+'</p>'+
    (job?'<details><summary>分拣规则</summary><div class="copy">'+esc(job.messages[0].content)+'</div></details><div class="copy titleList">'+esc(job.messages[1].content)+'</div>':'<p>这里没有可分拣的标题，请换个范围。</p>'),
    btn('book','返回勾选','ghost')+ok,'orderCheck');
  $('.sheetBody').scrollTop=0;
  $('#scopeTitles [aria-pressed=true]').focus({preventScroll:true});
}

async function flash(){
  if(flashRun){stopFlash();return showBook();}
  const b=bookState,preview=b?.preview;
  if(sheetName!=='sortPreview'||!preview?.job)return;
  const {profile,job,scope}=preview,owner=p.id;
  if(model('sort')!==profile)return sortPreview();
  const sendToFlash=await readySender(profile,'sort');
  if(!sendToFlash||b!==bookState||b.preview!==preview||sheetName!=='sortPreview')return;
  b.preview=null;
  const controller=new AbortController(),since=Date.now();
  const task=flashRun={controller};
  b.feedback='正在给 '+job.count+' 个标题分组…';
  showBook();
  const elapsed=()=>Math.round((Date.now()-since)/1000);
  task.timer=setInterval(()=>{if($('#flashState'))$('#flashState').textContent=profile+' · '+job.count+' 个标题 · '+elapsed()+' 秒';},1000);
  void sendToFlash({messages:job.messages,title:b.book.book+' · '+job.count+' 个标题',stream:false,signal:controller.signal}).then(async raw=>{
    if(flashRun!==task||b!==bookState||p?.id!==owner)return;
    const report={...job.parse(raw),profile,elapsed:elapsed()};
    await revise(n=>{
      if(flashRun!==task||n.id!==owner)return;
      if(report.scope.length===b.book.rows.length)(n.directories??={})[b.sig]=report;
      log(n,profile+' · '+job.count+' 个标题，分成 '+report.groups.length+' 类，待核 '+Object.keys(report.issues).length);
    });
    b.groups=report;b.page=0;b.previous=null;b.filter=scope.length<b.book.rows.length?'scope':'all';
    b.feedback=profile+' · '+job.count+' 个标题 · '+report.groups.length+' 类 · '+report.elapsed+' 秒'+(report.bad?' · 有 '+report.bad+' 处编号未采用':'');
  }).catch(error=>{
    if(flashRun===task)b.feedback=error.message;
  }).finally(()=>{
    clearInterval(task.timer);
    if(flashRun!==task)return;
    flashRun=null;
    if(sheetName==='book'&&b===bookState)showBook(true);
  });
}
function bulkButtons(target,title,count,on,open,onlyRemove=false){
  const disabled=count?'':'disabled';
  const tools=onlyRemove?'':btn(target+'Bulk','全选','bare','all',on===count?'disabled':'')+btn(target+'Bulk','反选','bare','invert',disabled);
  return `<div class="bulkTools">${btn(target+'Bar',icon(open?'up':'down',14)+'批量勾选','bare','','aria-expanded="'+open+'"')}
    <span>${esc(title)} · ${on} / ${count}</span>
    ${open?'<div class="tools">'+tools+btn(target+'Bulk','取消勾选','bare','none',on?'':'disabled')+'</div>':''}</div>`;
}
const targets=destinations({read:()=>p,env:()=>env,modal,bulk:bulkButtons});
function chooseTargets(select){
  const prev=dialog.open?{content:[...dialog.childNodes],top:$('.sheetBody').scrollTop,name:sheetName,css:dialog.className}:null;
  targets.show(select,prev);
  fitList();
}
async function backFromTargets(keep){
  const {prev,select,value}=targets.end(keep);
  const {scope,decision}=select.dataset;
  if(prev){
    sheetName=prev.name;dialog.className=prev.css;dialog.replaceChildren(...prev.content);
    $('.sheetBody').scrollTop=prev.top;
  }else close();
  if(keep&&(scope||decision)){
    await revise(n=>{
      const row=scope?n.refs.find(r=>r.id===scope):n.notes.find(r=>r.id===decision);
      if(row)row.scope=value;
    });
    if(prev?.name==='refs')sources(sourceTab);
  }
  const focus=select.isConnected?select:(dialog.open?dialog:app).querySelector('[data-'+(scope?'scope':'decision')+'="'+(scope||decision)+'"]');
  focus?.focus({preventScroll:true});
}
function applyBookBulk(mode,b,list){
  if(b!==bookState||sheetName!=='book')return;
  b.restored=false;
  for(const r of list){
    if(toggleChoice(mode,b.chosen.has(r.no)))b.chosen.add(r.no);
    else b.chosen.delete(r.no);
  }
  paintBook();
}
function resumedAttachments(resume){
  const ids=new Set(resume), jobs=new Set(todo(p).map(j=>j.id));
  const total=p.refs.filter(r=>ids.has(r.id)&&(r.scope==='all'||scopeTargets(r.scope).ids.some(id=>jobs.has(id)))).length;
  return total?' · 恢复后仍随单 '+total+' 条':'';
}
function applicationLabel({add,resume,pause,restoreNames}){
  return [add.length?'新增 '+add.length:'',resume.length?'恢复 '+resume.length:'',pause.length?'停用 '+pause.length:'',
    restoreNames.length?'补回卡名 '+restoreNames.length:''].filter(Boolean).join(' · ');
}
function paintBook(toTop=false){
  const b=bookState;
  const {book,chosen,index}=b,{groups,current,list,check}=filteredGroups(b);
  const scroll=$('.sheetBody'),top=toTop?0:scroll.scrollTop;
  const limit=48,pages=Math.max(1,Math.ceil(list.length/limit));
  b.filter=current.key;
  b.page=Math.max(0,Math.min(pages-1,b.page));
  const visible=list.slice(b.page*limit,(b.page+1)*limit);
  const focus=$('#bookRows :focus')?.dataset?.bookNo;
  const pinned=groups.find(g=>g.key==='chosen');
  const tab=(g,count=g.rows.length)=>btn('bookFilter',esc(g===pinned?(book.kind==='chat'?'全部已勾':'全书已勾'):g.name)+' '+count,g===pinned?'chosenTab bare':g.usage?'bare':'',g.key,'aria-pressed="'+(current===g)+'"');
  const counts={joined:index.linked.size,using:index.active.size,paused:index.linked.size-index.active.size};
  const apart=index.refs.length-counts.joined;
  $('#bookUse').innerHTML=groups.filter(g=>g.usage).map(g=>tab(g,counts[g.key])).join('')+
    (apart?'<small>另 '+apart+' 份副本请在资料速览核对</small>':'');
  $('#bookFilters').innerHTML=`<nav aria-label="查看目录" class="bookFilters">${groups.filter(g=>!g.usage&&g!==pinned).map(g=>tab(g)).join('')}</nav>`;
  const preview=$('#findTitles [data-do="sortPreview"]');
  if(preview){
    const {active}=titleRanges(b,{current,list});
    preview.textContent=(b.groups?'预览重分':'预览分拣')+' · '+(active.key==='all'?'全书':active.name)+' '+active.count.toLocaleString('zh-CN')+' 个标题';
  }
  const within=list.filter(r=>chosen.has(r.no)).length;
  const selectedOnly=current.key==='chosen';
  $('#bookBulk').innerHTML=bulkButtons('book',current.name,list.length,within,b.bulk,selectedOnly)+tab(pinned,chosen.size);
  const scope=$('#bookBulk .bulkTools>span');
  const area=b.query.trim()?'当前结果':current.key==='all'?'全部':selectedOnly?'已勾列表':'本组';
  scope.textContent=area+(selectedOnly?' ':'已勾 '+within+' / ')+list.length+' 条'+(pages>1?' · 含各页':'');
  if(selectedOnly&&list.length<chosen.size)scope.innerHTML+=btn('allChosen','查看全部已勾','bare');
  else if(selectedOnly&&b.previous)scope.innerHTML+=btn('returnFilter','返回筛选','bare');
  const pager=pages>1?`<div class="pageNav">${btn('bookPrev','上一页','bare','',b.page===0?'disabled':'')}<span>${b.page+1} / ${pages}</span>${btn('bookNext','下一页','bare','',b.page===pages-1?'disabled':'')}</div>`:'';
  const plan=selection(p,book,chosen,index,true);
  const changed=new Set(plan.changes.map(item=>item.row.no)),empty=new Set(plan.empty);
  function stateOf(row){
    const ref=index.linked.get(row.no),tick=chosen.has(row.no);
    const edited=ref?.origin?.sourceText!==undefined&&(ref.origin.sourceText!==ref.text||ref.origin.sourceTitle&&ref.origin.sourceTitle!==ref.title);
    const action=ref?(ref.selected?(tick?'':'待停用'):(tick?'待恢复':'暂停')):tick&&!changed.has(row.no)&&!empty.has(row.no)?'待加入':'';
    const note=empty.has(row.no)?'正文空白':changed.has(row.no)&&ref?'原书有变化':edited?'已改副本':'';
    return [note,action].filter(Boolean).map(value=>'<small class="bookMark'+(value.startsWith('待')?' pending':'')+'">'+value+'</small>').join('');
  }
  const content=visible.map(r=>`<section class="bookRow"><div>
    <input type="checkbox" aria-label="${esc((r.title||'无标题')+(book.kind==='chat'?'':' #'+(r.uid||r.no)))}" data-book-no="${r.no}" ${chosen.has(r.no)?'checked':''}>
    ${btn('readBook','<span>'+esc(r.title||'无标题')+(book.kind==='chat'?'':' <small>'+(r.uid?'#'+esc(r.uid):'第 '+r.no+' 项')+'</small>')+'</span>','refTitle',String(r.no),'aria-expanded="'+b.open.has(r.no)+'"')}
    ${stateOf(r)}${check[r.no]||r.reason?pill(check[r.no]||r.reason,'orange'):''}
    ${btn('readBook',b.open.has(r.no)?'收起':'原文','bare',String(r.no),'aria-expanded="'+b.open.has(r.no)+'"')}</div>
    ${b.open.has(r.no)?'<p class="copy">'+esc(book.read(r.no)||'这条没有正文。')+'</p>':''}</section>`).join('');
  const none=b.query?'当前列表没有相符的标题。':selectedOnly?'还没勾选条目。':'当前分组没有条目。';
  $('#bookRows').innerHTML=pager+(content||'<div class="empty">'+none+'</div>')+pager;
  const label=applicationLabel(plan),review=plan.changes.length;
  const changedPicks=chosen.size!==index.active.size||[...chosen].some(n=>!index.active.has(n));
  const active=p.refs.filter(r=>r.selected).length,count=active+plan.add.length+plan.resume.length-plan.pause.length;
  const hint=b.restored&&changedPicks?'上次未应用 · ':changedPicks?'尚未应用 · ':'';
  $('#bookDelta').textContent=hint+(changedPicks?'应用后':'')+'统筹用 '+count+' 条'+(review?' · 待核 '+review:'')+(plan.empty.length?' · 空白 '+plan.empty.length:'')+resumedAttachments(plan.resume);
  $('#adopt').textContent=(review?'核对选择':'应用选择')+(label?' · '+label:'');
  $('#adopt').disabled=!(label||review)||!!flashRun;
  const header=$('.bookHeader');
  header.classList.toggle('loose',header.offsetHeight>scroll.clientHeight*.58);
  scroll.style.scrollPaddingTop=header.classList.contains('loose')?'0':header.offsetHeight+'px';
  scroll.scrollTop=top;
  if(focus)$('#bookRows [data-book-no="'+focus+'"]')?.focus({preventScroll:true});
  rememberBook(b,scroll.scrollTop);
}
async function loadBook(file){
  if(!file)return;
  const id=p.id;
  let data;
  try{data=JSON.parse((await file.text()).replace(/^\uFEFF/,''));}
  catch{throw Error('未能读取，请选酒馆导出的世界书 JSON 文件。');}
  if(p?.id!==id||sheetName!=='pickSource')return;
  return offerBook(catalogue(data,file.name));
}
function offerBook(incoming){
  return chooseBook(incoming);
}
async function adoptBook(checked=false){
  const b=bookState;
  if(!b||flashRun||sheetName!==(checked?'confirmBook':'book'))return;
  const {book,chosen}=b;
  const summary=selection(p,book,chosen,b.index);
  const {add,changes,empty,resume,pause}=summary;
  const label=applicationLabel(summary);
  if(changes.length&&!checked){
    const compare=changes.map(({row,ref,old})=>`<section class="bookDiff">
      <label class="check"><input type="checkbox" data-copy="${row.no}">另存「${esc(ref.title)}」</label>
      <p class="meta">${esc(book.book)} ${row.uid?'#'+esc(row.uid):''} · ${esc(row.reason||'书内编号相同，原文有变化')}</p>
      ${old?'<small>工程现稿 · '+esc(old.title)+'</small><p class="copy">'+esc(old.text)+'</p>':''}
      <small>本次选中</small><p class="copy">${esc(ref.text)}</p>
    </section>`).join('');
    return modal('confirmBook',book.kind==='chat'?'核对聊天发言':'核对世界书条目',`<p>工程现稿保留。另存的副本先暂停，不自动给统筹。</p>${compare}`,
      btn('book','返回勾选','ghost')+btn('saveBook','确认应用'+(label?' · '+label:''),'primary'));
  }
  const extra=changes.filter(({row})=>$('#sheet [data-copy="'+row.no+'"]')?.checked).map(({ref})=>({...ref,selected:false}));
  const top=checked?b.top||0:$('.sheetBody').scrollTop;
  const result=[label,extra.length?'另存 '+extra.length+' 条，已暂停':'',empty.length?'空白原文 '+empty.length+' 条':'',
    changes.length>extra.length?'保留工程现稿':''].filter(Boolean).join('。');
  if(label||extra.length)await revise(n=>{
    const use=new Set(resume),stop=new Set(pause),restore=new Set(summary.restoreNames);
    for(const ref of n.refs){
      if(restore.has(ref.id))ref.origin.cardName=book.cardName;
      if(use.has(ref.id))ref.selected=true;
      else if(stop.has(ref.id))ref.selected=false;
    }
    for(const ref of [...add,...extra])ref.origin.sourceText=ref.text;
    n.refs.push(...add,...extra);
    if(book.card)n.cardId=book.card;
    log(n,(book.kind==='chat'?'聊天记录':'世界书')+' · '+book.book+' · '+result);
  });
  b.remember(top,true);
  sources();$('#bookResult').textContent=result+resumedAttachments(resume)+(add.length?'。新增资料默认按单随附（山雀点名时自动勾选）。':'');
}

function runView(r){
  const requests=(p.outgoing||[]).filter(item=>item.runId===r.id);
  const sent=requests.length?requests.map(displayReceipt).join(''):'<p class="meta">'+(r.requested?.length?'当时未留存消息全文。':'这单还没有发送记录。')+'</p>';
  return deliveryView(r.inputs,{run:r,records:p.outgoing})+'<h3>实际交给酒馆</h3>'+sent;
}
function records(){
  const list=[...(p.outgoing||[])].reverse().map(displayReceipt).join('');
  const history=[...p.history,p.run].filter(Boolean).reverse().map(r=>`<details data-fold="run-${r.id}"><summary>${when(r.started)} · ${modeText[r.mode]} · ${esc(receiptStatus({codes:r.entries.map(e=>e.code)},r))}</summary>${deliveryView(r.inputs,{run:r,records:p.outgoing})}</details>`).join('');
  const earlier=lookupHistory(p,true);
  return (earlier.length?'<details><summary>旧版查阅存档</summary>'+lookupView(earlier)+'</details>':'')+(list?'<h3>实际交给酒馆</h3>'+list:'<p class="meta">本工程还没有留存的消息全文。</p>')+(history?'<h3>确认过的工作单</h3>'+history:'');
}
function refreshTransmission(){
  if(sheetName==='sent')updatePaper($('.sheetBody'),runView(p.run));
  else if($('#recordList'))updatePaper($('#recordList'),records());
  else if(sheetName==='receipt'){
    const item=p.outgoing?.find(r=>'d-record-'+r.id===$('.dl-record')?.dataset.fold);
    if(item&&leadRun?.receipt&&leadRun.lookupFrom&&item.id!==leadRun.receipt&&
      (item.id===leadRun.lookupFrom||item.lookupFrom===leadRun.lookupFrom)){
      viewReceipt(leadRun.receipt);
      $('.sheetBody').scrollTop=0;
      return;
    }
    if(item)updatePaper($('.sheetBody'),displayReceipt(item));
  }
}
function sources(tab='sources'){
  stopFlash();
  const filter=tab==='sources'?($('#refSearch')?.value??ui.refPage?.word??''):'';
  const opened=new Set($('#refSearch')?[...dialog.querySelectorAll('details[data-ref-view][open]')].map(el=>el.dataset.refView):ui.refPage?.opened||[]);
  sourceTab=tab;
  const tabs=`<div class="subtabs sheetTabs">${[['sources','参考资料'],['decisions','拍板记录'],['sent','转交记录']].map(([k,v])=>btn('sourceTab',v,'',k,'aria-pressed="'+(k===tab)+'"')).join('')}</div>`;
  const deck=p.refs.map(r=>`<section class="ref" data-ref-id="${r.id}">
   <div class="refCaption"><input type="checkbox" data-ref="${r.id}" aria-label="选用${esc(sourceName(r,p.refs))}" ${r.selected?'checked':''}>
    <button type="button" class="refTitle" data-do="previewRef" data-key="${r.id}">${esc(sourceName(r,p.refs))}</button></div>
   ${textPreview(r,{open:opened.has(r.id),asSource:true})}
   <div class="tools"><select data-scope="${r.id}" aria-label="${esc(sourceName(r,p.refs))}的使用范围" ${r.selected?'':'disabled'}>${jobOptions(p,r.scope||'auto',{allowAuto:true})}</select>${btn('editRef',r.origin?'改副本':'修改','bare',r.id)}</div>
   </section>`).join('');
  const choice=`<div class="labelLine refActions"><span>已选 ${p.refs.filter(r=>r.selected).length} / ${p.refs.length}</span><div class="tools">${btn('book',icon('book',16)+' 酒馆资料','outline mini')}${btn('newRef',icon('plus',16)+' 添资料','outline mini')}</div></div><div id="bookResult" role="status"></div>
  ${p.refs.some(r=>r.origin)?'<input type="search" aria-label="筛选已加入的资料" placeholder="查条目名、书名或 #编号" id="refSearch">':p.sample?'<p class="meta">学院示例使用演练资料，未读取酒馆世界书。</p>':''}<div id="refBulk"></div>${deck||'<p class="meta">可手动添加参考原文。</p>'}<p id="noSource" hidden>没有相符的资料。</p>`;
  const decisions=p.notes.filter(n=>['decision','retired'].includes(n.status)).map(n=>`<section class="ref"><div class="labelLine">${pill(n.status==='retired'?'已撤回':'当前有效',n.status==='retired'?'':'green')}<small>${when(n.time)}</small></div><p class="copy">${esc(n.text)}</p>${n.status==='decision'?`<select data-decision="${n.id}" aria-label="这条决定的使用范围">${jobOptions(p,n.scope||'lead')}</select>`:''}</section>`).join('');
  const sent=tab==='sent'?'<div id="recordList">'+records()+'</div>':'';
  modal('refs','资料速览',tabs+(tab==='sources'?choice:tab==='decisions'?decisions||'<p>还没有已拍板的决定。</p>':sent||'<p>尚未派发工作。</p>'),
    btn('viewWriter','查看工作视角','outline')+btn('close','完成','primary'),'referenceBook');
  if(tab!=='sources')$('.sheetBody').scrollTop=0;
  if(tab==='sources'){
    if($('#refSearch'))$('#refSearch').value=filter;
    filterReferences('');
    fitList();
    if(filter)filterReferences(filter);
    if(ui.refPage) $('.sheetBody').scrollTop=ui.refPage.top;
  }
}
function filterReferences(text){
  const q=text.trim().toLowerCase(),filter=/[#＃][0-9０-９]/.test(q)?titleFilter(q):null;
  const items=new Map(p.refs.map(r=>[r.id,r]));
  let visible=0;
  for(const el of dialog.querySelectorAll('[data-ref-id]')){
    const r=items.get(el.dataset.refId);
    el.hidden=filter?!filter(r.title+' '+(r.origin?.book||''),r.origin?.uid):![r.title,r.origin?.book||'',String(r.origin?.uid??'')].some(t=>t.toLowerCase().includes(q));
    if(!el.hidden)visible++;
  }
  $('#noSource').hidden=visible>0||p.refs.length===0;
  const selected=[...dialog.querySelectorAll('[data-ref-id]:not([hidden]) input[data-ref]:checked')].length;
  $('#refBulk').innerHTML=p.refs.length?bulkButtons('ref',q?'筛选结果':'全部资料',visible,selected,ui.refBulk):'';
}
async function applyRefBulk(mode,owner,ids){
  if(p?.id!==owner||sheetName!=='refs'||!ids.size)return;
  await revise(n=>{for(const r of n.refs)if(ids.has(r.id))r.selected=toggleChoice(mode,r.selected);});
  sources();
}
function editRef(id){
  const ref=p.refs.find(r=>r.id===id);
  modal('editRef',ref?'编辑资料':'添加参考资料',`<form id="ref" data-key="${id||''}"><label>资料名称<input name="title" required value="${esc(ref?.title)}"></label>
  <label>${ref?.origin?'工程副本':'内容'}<textarea rows="6" name="text" required>${esc(ref?.text)}</textarea></label>
  <label>使用范围<select name="scope">${jobOptions(p,ref?.scope||'auto',{allowAuto:true})}</select></label></form>`,
    btn('sources','返回资料','ghost')+'<button form="ref" class="primary">保存资料</button>');
}
function showRevision(row){
  if(!row)return showProgress();
  const {body,foot}=revisionView(env,p,row);
  modal('revision','核对改稿 · '+row.name,body,foot,'revisionSheet');
}
async function settleRevision(key,decision){
  const row=reviewQueue(p,env).find(r=>r.runId+'/'+r.code===key);
  if(!row)return showProgress();
  pendingNative();
  const job=p.jobs.find(j=>j.id===row.job);
  await revise(n=>decideRevision(env,n,row.runId,row.code,decision,editingAny),{materials:!!isTerm(job)});
  showProgress();
  toast((decision==='accept'?'已采用改稿 · ':'已保留现稿 · ')+row.name);
}
function showProgress(){
  const run=p.run,now=writerRun&&active(p)?run.entries.find(e=>e.code===writerRun.code):receiving(p),places=new Map(env.current(p).map(r=>[r.id,r]));
  const recovery=ui.recovery;
  const attention=p.conflicts.filter(c=>!c.seen);
  const upperPath=names=>!names.length?'已移出':names.length>1?trail(names.slice(1)):trail(p.boardName?['板块顶层 · '+names[0]]:names);
  const changes=p.conflicts.slice().reverse().map(c=>{
    const t=p.jobs.find(j=>j.id===c.job);
    const path=isTerm(t)?termLocation(p,t.term):isSlice(t)?pathOf(env,p,t.targetId):t?.placeId?pathOf(env,p,t.placeId).slice(0,-1):t?pathOf(env,p,t.parentId):[];
    return {seen:c.seen,body:`<section class="ref diff"><div class="labelLine"><b>${esc(c.name)}</b>${!c.seen?btn('seen','保留当前','outline mini',c.runId+'/'+c.job):pill('已保留当前','green')}</div>
     <p>${esc(c.reason)}</p> <small>来稿原属</small>${upperPath(c.oldPath)}<small>当前归属</small>${upperPath(path)}${c.part?'<details><summary>展开这份来稿</summary><p class="copy">'+esc(c.part.summary)+'</p><p class="copy">'+esc(c.part.termBody||c.part.sliceBody||c.part.body)+'</p></details>':''}</section>`};
  });
  const reviews=reviewQueue(p,env),pending=new Set(reviews.map(row=>row.job));
  const current=[],queued=[],done=[],badges=progressReviews(p,places);
  const batch=new Set(nextBatch(p).jobs.map(j=>j.id));
  const view=orderPlan(p,todo(p)).view;
  for(const j of p.jobs){
    if(pending.has(j.id))continue;
    const row=isTerm(j)?p.materials?.terms.find(t=>t.id===j.materialId):places.get(j.placeId),entry=run?.entries.find(e=>e.job===j.id);
    const partial=entry&&entry.code===run.partial&&!row,collect=now?.job===j.id&&!row;
    const compare=attention.some(c=>c.job===j.id&&c.runId===run?.id);
    const available=entry&&recovery?.codes.has(entry.code);
    const hand=available&&editingPlace(entry);
    const issue=entry&&!available&&run.issues?.[entry.code];
    const pendingType=!isTerm(j)&&!isSlice(j)&&!(row||j).typeId&&j.hint;
    const label=row?(j.method==='keep'?'已保留现稿':j.method==='hand'?'手动完成':j.method==='model'?'写手已交稿':'已保存'):j.held?'暂不派':compare?'待比对':hand?'等编辑结束':available?'可补收':issue?.startsWith('待上级')?'待上级':issue?'待核':collect?writerPhase(p,writerRun):active(p)&&entry?(run.requested.includes(entry.code)?'同批已派发':'待派发'):partial?'待续做':active(p)||!batch.has(j.id)?'下一单':'待做';
    const group=row?done:!j.held&&(collect||partial||compare||issue||available)?current:queued;
    const route=isTerm(j)?termLocation(view,row||j.term):pathOf(env,view,isSlice(j)?j.targetId:row?row.parentId:j.parentId);
    group.push(btn(row?(isTerm(j)?'openTerm':isSlice(j)?'openSlice':'details'):'proposal',`<span>${esc(workLabel(j))} · ${esc(isTerm(j)?row?.title||j.name:isSlice(j)?j.name:row?.name||j.name)}<small>${esc(route.slice(-2).join(' / '))}</small>${pendingType?'<small>未分类 · 建议「'+esc(j.hint)+'」</small>':''}${issue&&!row?'<small class="issue">'+esc(issue)+'</small>':''}</span>
      ${badges.get(j.id)||''}${pill(label,row?'green':group===current?'orange':'')}${icon('next',14)}`,'progressRow',isTerm(j)||isSlice(j)?j.id:row?.id||j.id));
  }
  const reviewed=changes.filter(c=>c.seen),latest=run&&p.outgoing?.findLast(r=>r.runId===run.id&&(!active(p)||r.id===writerRun?.receipt));
  modal('progress','工程进度',`<div class="progressHead"><b>${progressCount(env,p)}${p.jobs.length?' 已完成':''}</b><span data-status>${recovery?'可补收 '+recovery.count+' 项':esc(liveStatus(p,writerRun))}</span></div>
    ${pauseInfo(run,recovery?.id)|| (latest?btn('receipt',active(p)?'查看接收中的回复':'查看上次回件','bare mini',latest.id):'')}
    ${revisionRows(reviews)}
    ${attention.length?'<h3>待比对 · '+attention.length+'</h3>'+changes.filter(c=>!c.seen).map(c=>c.body).join(''):''}
    ${current.join('')}${queued.join('')}${done.length?'<h3>已完成 · '+done.length+'</h3>'+done.join(''):''}
    ${!p.jobs.length&&!places.size?'<p>还没有地点。</p>':''}
    ${!p.jobs.length&&places.size?btn('directory','查看工程目录'+icon('next',14),'bare'):''}
    ${reviewed.length?'<details><summary>已比对 · '+reviewed.length+'</summary>'+reviewed.map(c=>c.body).join('')+'</details>':''}
    <h3>工作记录</h3><ol class="events">${p.events.slice().reverse().map(ev=>`<li><time>${clock(ev.at)}</time> <span>${esc(ev.text)}</span></li>`).join('')}</ol>`,
    (active(p)?btn('pause',icon('pause')+' 暂停','stopTask'):recovery?btn('order','改为重新派发','outline')+(recovery.id?btn('receipt','核对原稿','primary',recovery.id):''):nextBatch(p).jobs.length?btn('order',nextBatch(p).resume?'核对续做':'核对派发','primary'):btn('close','回到工程','outline')),'drawer');
}
// HD-STUDIO-RECEIPT · 等酒馆、思考、收文、落稿分别依据实际进展。
function tickWriter(){
  if(!active(p)||!writerRun)return;
  const r=writerRun,phase=writerPhase(p,r);
  updateReceivingStatus(r);
  if(r.lastCode!==r.code||r.lastPhase!==phase){
    r.lastCode=r.code;r.lastPhase=phase;
    if(dialog.open&&sheetName==='progress')showProgress();
  }
  const status=liveStatus(p,r);
  for(const span of document.querySelectorAll('[data-status]')){
    if(span.textContent!==status)span.textContent=status;
    span.title=status;
  }
}
const ownsRun=task=>writerRun===task&&p?.run?.id===task.id&&active(p)&&!task.controller.signal.aborted;
async function pauseWriting(reason='已暂停'){
  const code=writerRun?.code;
  stopTimers();
  if(active(p))await revise(n=>stop(n,reason,code));
}
async function writeBatch(task){
  const {id,controller,sendToWriter}=task;
  try{
    for(const group of task.inputs.groups){
      await filesQueue;
      if(!ownsRun(task))return;
      const codes=await revise(n=>ownsRun(task)?prepareGroup(env,n,group):[]);
      if(!codes.length||!ownsRun(task))continue;
      const inputs=task.inputs=p.run.inputs;
      const role=writerRole(inputs.items.find(item=>item.code===codes[0]));
      const mode=receiveMode(task.mode,task.config.writers[role]);
      Object.assign(task,{currentMode:mode,role,since:Date.now(),words:0,code:codes[0],thinking:false,partial:'',receipt:'',flow:null});tickWriter();
      const sent=new Set();
      let previous='';
      async function accept(text){
        if(!ownsRun(task))return;
        if(!text.startsWith(previous))throw Error('这次返回的前文有变化，已停在最后一项完整来稿');
        previous=text;task.words=text.length;
        const {complete,partial}=readReply(text);
        task.partial=codes.includes(partial)&&!sent.has(partial)?partial:'';
        if(task.partial)task.code=task.partial;
        tickWriter();
        for(const item of complete){
          if(!ownsRun(task))return;
          if(!codes.includes(item.code)||sent.has(item.code))continue;
          task.code=item.code;task.saving=true;tickWriter();
          await revise(n=>ownsRun(task)&&receiveOne(env,n,id,item,editingAny),{materials:termRole(role)});
          sent.add(item.code);task.saving=false;task.code=task.partial||codes.find(c=>!sent.has(c))||'';
          tickWriter();
        }
      }
      const result=await sendToWriter[role]({messages:writingMessages(inputs,codes,task.config),codes,runId:id,title:inputs.items.filter(i=>codes.includes(i.code)).map(i=>i.name).join('、'),
        stream:mode==='stream',signal:controller.signal,onText:accept,
        onThinking:()=>{if(ownsRun(task)&&!task.words){task.thinking=true;tickWriter();}},
        stamp:(n,receipt)=>{
          if(n.run?.id!==id)return;
          task.receipt=receipt;n.run.requested.push(...codes);
          n.outgoing.at(-1).codes=codes;
        }});
      await accept(result);
      if(!ownsRun(task))return;
      await revise(n=>{
        if(!ownsRun(task))return;
        for(const c of codes)if(!sent.has(c))markIssue(n,c,'回件不完整，可单独续做');
        const record=n.outgoing?.find(x=>x.id===task.receipt);
        if(record)closeReceipt(record,n.run,'',result);
      });
    }
    if(!ownsRun(task))return;
    await revise(n=>{if(ownsRun(task))finish(n);});
    if(writerRun!==task)return;
    stopTimers();
    toast(p.run.entries.some(e=>e.pending)?'有改稿待审，请在工程进度里核对':p.run.state==='done'?'本单已完成':'还有未收齐的项目，请查看工程进度');
  }catch(error){
    if(!ownsRun(task))return;
    if(currentVersion())await pauseWriting(error.message.replace(/。$/,''));else stopTimers();
    toast(error.message,true);
  }
}
async function send(mode,instruction=''){
  pendingNative();
  if(active(p)||!nextBatch(p).jobs.length)return;
  const profile=ui.orderProfile;
  if(!profile){ui.afterModels=sheetName||'order';return showModels(null,missingRole(ui.orderConfig));}
  const config=ui.orderConfig,shown=ui.orderConfirmation;
  if(JSON.stringify(config)!==JSON.stringify(writerRoutes(nextBatch(p).jobs))){
    showOrder();throw Error('写手连接或提示词已变动，请重新核对。');
  }
  const sendToWriter=await readyWriters(config);
  if(!sendToWriter)return;
  if(shown?.value!==instruction||instruction!==orderDraft())
    throw new DOMException('工作要求已改动，请重新确认派发。','InvalidStateError');
  await startWriter({mode,profile,config,sendToWriter},n=>confirmBatch(env,n,shown));
  ui.orderDrafts.delete(shown.partId);
}
async function startWriter({mode,profile,config,sendToWriter},prepare){
  if(!await reserveRun(p.id))throw Error('另一页已经在接收这份工程的工作。');
  ui.peek='';ui.mode=mode;
  try{
    await revise(async n=>{
      const ids=await prepare(n);
      const jobs=ids?ids.map(id=>n.jobs.find(j=>j.id===id)):nextBatch(n).jobs;
      if(JSON.stringify(config)!==JSON.stringify(writerRoutes(jobs)))throw Error('分工、连接或提示词已变化，请重新核对。');
      dispatch(env,n,mode,profile,ids);
      n.run.writers=Object.fromEntries(Object.entries(config.writers).map(([role,row])=>[role,{profile:row.profile,mode:receiveMode(mode,row)}]));
    },{materials:true});
  }catch(error){stopTimers();throw error;}
  close();
  const {id,inputs}=p.run;
  const task=writerRun={id,inputs,config,mode,profile,sendToWriter,controller:new AbortController(),since:Date.now(),words:0};
  clockTimer=setInterval(tickWriter,1000);
  void writeBatch(task).catch(report);
}

async function click(action,key,button){
  if(Object.hasOwn(summaries.actions,action))return summaries.actions[action]();
  if(action==='close'&&sheetName==='discussionSummary')return summaries.back();
  if(Object.hasOwn(authors.buttons,action))return authors.buttons[action](key);
  if(sheetName==='order'&&$('#order')){
    orderDraft();
    ui.orderPage=['exclude','proposal','models'].includes(action)?{state:paperState($('#order')),control:key}:null;
  }
  if(Object.hasOwn(publication.actions,action))return publication.actions[action]();
  switch(action){
    case 'openTerm':{
      const j=p.jobs.find(t=>t.id===key);
      if(pendingNative().dirty())throw Error('有地点尚未保存，请先保存地点或返回详情。');
      return materials.open(j.op,j.materialId);
    }
    case 'materials':
      if(pendingNative().dirty())throw Error('有地点尚未保存，请先保存地点或返回详情。');
      return materials.open();
    case 'prompts':
      if(p)await prepareLeadCatalog(env,p);
      return openPrompts({modal,close,toast,role:key||'lead',withTerms:supportsTerms(p),preparePreview,
      leadContext:p?()=>{
        const edit=ui.edit,project=edit?beforeQuestion(p,edit.id):p;
        return leadScope(leadData(env,project,leadPlace(),(edit?edit.text:ui.memo).trim()));
      }:null,
      profile:task=>selectedModel(task)||(configured(task)?configured(task)+' · 暂不可用':'未选连接'),
      preview:async(task,config)=>{
        if(!p)return {note:'打开工程后，可以用工程里的资料试拼。'};
        if(task==='lead'){
          const edit=ui.edit,question=(edit?edit.text:ui.memo).trim();
          const project=edit?beforeQuestion(p,edit.id):p;
          const {messages}=await leadPreview({env,p:project,current:leadPlace(),question,config});
          return {messages,
            note:edit?'重答时的第一封消息':question?'本次提问的第一封消息':'尚未填写提问'};
        }
        const batch=nextBatch(p);
        const {inputs}=previewBatch(env,p,ui.orderDrafts.get(orderKey(batch)),batch);
        if(!inputs.items.length)return {note:'当前没有待派项目。核对工作单时也能查看实际要发的全文。'};
        const index=inputs.groups.findIndex(codes=>writerRole(inputs.items.find(i=>i.code===codes[0]))===task);
        if(index<0)return {note:'下一单没有交给'+roles[task]+'的任务。'};
        return {messages:writingMessages(inputs,inputs.groups[index],config),note:'下一单的第 '+(index+1)+' 次发送 · 只预览'};
      }});
    case 'settings':return settings();
    case 'calendar':return calendar(key);
    case 'theme':return flipTheme();
    case 'models':ui.afterModels=sheetName;return showModels(null,key||undefined);
    case 'close':if(sheetName==='receipt'&&ui.returnReceipt){
      if(ui.returnReceipt==='order')showOrder();else showProgress();
      return restorePaper($('.sheetBody'),ui.returnPaper);
    }
    if(sheetName==='models'&&ui.afterModels==='jobs'){ui.afterModels='';return review.reopen();}if(sheetName==='jobs'){
      const {state,back}=review.snapshot();
      if(state.direct&&materials.resume(state.rows[0].term))return;
      if(back)return showOrder();
    }if(sheetName==='materials')return materials.leave();if(sheetName==='sortPreview'){bookState.preview=null;return showBook();}if(sheetName==='models'&&ui.afterModels==='sortPreview'){ui.afterModels='';return sortPreview();}if(sheetName==='targets')return backFromTargets(false);if(sheetName==='testLoad')return publication.actions.backToZip();if(sheetName==='edit'&&editState?.fromOrder){editState=null;return showOrder();}if(sheetName==='models'&&ui.afterModels==='order'){ui.afterModels='';return showOrder();}if(sheetName==='models'&&ui.afterModels==='book'){ui.afterModels='';return showBook();}return close();
    case 'projects':return showProjects();
    case 'home':if(await leave())await homePage();return;
    case 'downloads':return manageRegions(key);
    case 'exit':if(await leave()){if(host)host.close();else location.replace('/');}return;
    case 'directory':
      if(dialog.open){close();ui.directory=true;ui.page='places';}
      else ui.directory=!ui.directory;
      return render();
    case 'template':{
      if(ui.sample===(key==='sample')&&ui.fiction===(key==='fiction'))return;
      const before=formData($('#create'));
      if(ui.fiction){ui.boardName=before.boardName;ui.boardIntroduction=before.boardIntroduction;}
      ui.sample=key==='sample';ui.fiction=key==='fiction';
      if(!ui.changedSites)ui.sites=ui.sample?sampleSites():[{parent:'',anchor:''}];
      if(!ui.fiction)await selectSource(ui.preferred);
      render();
      for(const name of ['title','goal'])if(ui.changed?.has(name))$('#create').elements.namedItem(name).value=before[name];
      syncStart();
      return;
    }
    case 'skip':return create(true);
    case 'open':return openProject(key);
    case 'browse':return browse();
    case 'children':$('#geoQuery').value='';$('#matches').innerHTML=directoryList('',key);$('.sheetBody').scrollTop=0;return;
    case 'fold':ui.fold.has(key)?ui.fold.delete(key):ui.fold.add(key);return render();
    case 'page':ui.page=key;return render();
    case 'tab':
      ui.tab=key;
      if(key==='lead')await prepareLeadCatalog(env,p);
      return render();
    case 'openSlice':{
      const body=pendingNative();close();ui.page='places';ui.directory=false;render();
      const j=p.jobs.find(t=>t.id===key);
      return body.open(j.placeId,{tab:'text',sliceId:j.savedSliceId});
    }
    case 'viewRevision':return showRevision(reviewQueue(p,env).find(r=>r.runId+'/'+r.code===key));
    case 'keepRevision':case 'adoptRevision':return settleRevision(key,action==='adoptRevision'?'accept':'keep');
    case 'proposal':{
      const draft=reviewQueue(p,env).find(r=>r.job===key);
      if(draft)return showRevision(draft);
      const j=todo(p).find(j=>j.id===key);
      if(j?.op&&j.op!=='place'||j?.brief||j?.basis||j?.level){
        if(active(p)&&p.run.entries.some(t=>t.job===key))return showOrder();
        return review.open(key,true,sheetName==='order');
      }
      return editPlace(action,key);
    }
    case 'new':case 'details':case 'edit':case 'under':return editPlace(action,key);
    case 'batch':return showBatch();
    case 'chooseType':{
      const list=$('#typeList');list.hidden=!list.hidden;
      if(!list.hidden){
        const hint=p.jobs.find(j=>j.id===editState.job)?.hint;
        $('#typeQuery').value=hint||$('#placeName').value.trim();
        $('#types').innerHTML=pickTypes($('#typeQuery').value);
        $('#typeQuery').focus();$('#typeQuery').select();
      }return;
    }
    case 'type':case 'clearType':case 'autoType':{
      const t=action==='type'?key:action==='autoType'?suggestType($('#placeName').value.trim(),parentValue($('#parent').value)):'';
      if(action==='autoType'&&!t){$('#types').innerHTML='<p>暂无确定结果。拆词查找或未分类。</p>'+pickTypes($('#placeName').value.trim());return;}
      Object.assign(editState,{typeId:t,typeMode:action==='autoType'?'auto':'manual',rematch:action==='autoType'});
      showProposedType();$('#typeList').hidden=true;$('.choice').focus();return;
    }
    case 'saveProposed':return commitPlace(true);
    case 'decision':return memo('decision');
    case 'editMemo':case 'cancelMemo':case 'saveMemo':case 'toggleMemo':
    case 'removeMemo':case 'keepMemo':case 'deleteMemo':return memoAction(action,key);
    case 'decide':case 'retire':return revise(n=>{
      const target=action==='decide'?changeMemo(n,key,action):n.notes.find(x=>x.id===key);
      if(action==='retire')target.status='retired';
      log(n,(action==='decide'?'确认决定':'撤回决定')+' · '+target.text);
    });
    case 'goal':return showGoal();
    case 'leadPreview':{
      return previewLead(p,ui.memo.trim());
    }
    case 'consult':return leadRun?cancelLead():askLead();
    case 'versions':return showVersions(key);
    case 'editQuestion':return editQuestion(key);
    case 'cancelQuestion':{
      const {q}=editable(p,key,true);
      if(q.change?.pending)return;
      if(q.change)await revise(n=>{delete editable(n,key,true).q.change;});
      ui.edit=null;
      return render();
    }
    case 'removeQuestion':
      if(leadRun)return toast('请先等统筹答完，或停止这次讨论。');
      editable(p,key);ui.removing=key;return render();
    case 'keepQuestion':ui.removing='';return render();
    case 'deleteQuestion':
      if(leadRun||ui.removing!==key)return;
      await revise(n=>{removeExchange(n,key);log(n,'已从讨论移除一次提问及对应回复。');});
      ui.removing='';
      return toast('已从讨论中删除。');
    case 'previewQuestion':{
      const value=ui.edit?.text.trim();
      if(!value)return toast('先写下要问的内容。');
      const copy=beforeQuestion(p,key);
      return previewLead(copy,value,true);
    }
    case 'retryQuestion':case 'redoQuestion':return askLead(key);
    case 'reviewDecision':return reviewDecision(key);
    case 'afterDecision':return afterDecision(key);
    case 'reviewJobs':return review.open(key);
    case 'reviewBulk':return review.bulk(key);
    case 'clearLimits':return review.clearLimits(key);
    case 'reviewSave':return confirmJobs(false);
    case 'reviewSend':return confirmJobs(true);
    case 'guideText':return startQuestion();
    case 'readLog':return readLog(key);
    case 'sources':return sources();
    case 'book':
      if(bookState&&sheetName==='refs')return chooseBook(bookState.book);
      if(bookState)bookState.preview=null;
      return showBook();
    case 'bookFile':$('#bookFile').value='';return $('#bookFile').click();
    case 'pickSource':return pickSource();
    case 'changeCard':return chooseCard(true);
    case 'keepCard':return chooseCard(false);
    case 'useCard':return key===cardId?chooseCard(false):pickSource(key);
    case 'fromShelf':return fromShelf(key);
    case 'sortPreview':return sortPreview();
    case 'sortRange':
      bookState.sortRange=key;
      rememberBook(bookState,bookState.top||0);
      return sortPreview();
    case 'restoreGroups':Object.assign(bookState,{groups:p.directories[bookState.sig],filter:'all',query:'',previous:null,page:0,feedback:'已恢复全书分组'});return showBook(true);
    case 'flash':return flash();
    case 'bookFilter':{
      const b=bookState;
      if(key==='chosen'&&b.filter!=='chosen'){
        b.previous={query:b.query,filter:b.filter,page:b.page,scroll:$('.sheetBody').scrollTop};
      }
      if(['chosen','joined','using','paused'].includes(key)&&$('#words'))b.query=$('#words').value='';
      b.filter=key;b.page=0;
      return paintBook(true);
    }
    case 'returnFilter':{
      const b=bookState,prev=b.previous;
      if(!prev)return;
      b.previous=null;b.filter=prev.filter;b.query=prev.query;b.page=prev.page;
      if($('#words'))$('#words').value=b.query;
      paintBook();$('.sheetBody').scrollTop=prev.scroll;
      rememberBook(b,$('.sheetBody').scrollTop);return;
    }
    case 'bookPrev':case 'bookNext':bookState.page+=action==='bookPrev'?-1:1;return paintBook(true);
    case 'allChosen':bookState.query='';if($('#words'))$('#words').value='';bookState.page=0;return paintBook(true);
    case 'bookBar':bookState.bulk=!bookState.bulk;return paintBook();
    case 'refBar':ui.refBulk=!ui.refBulk;return filterReferences($('#refSearch')?.value||'');
    case 'readBook':{
      const open=bookState.open,id=Number(key);
      if(open.has(id))open.delete(id);else open.add(id);
      const title=button.classList.contains('refTitle');
      paintBook();$('#bookRows .'+(title?'refTitle':'bare')+'[data-key="'+id+'"]')?.focus({preventScroll:true});return;
    }
    case 'adoptBook':case 'saveBook':return adoptBook(action==='saveBook');
    case 'receipt':return viewReceipt(key,button?.closest('#leadStatus')&&button.textContent==='查看思考');
    case 'collectOriginal':return collectOriginal(key,button);
    case 'sourceTab':return sources(key);
    case 'targetBar':return targets.toggle();
    case 'targetBulk':return targets.toggle(key);
    case 'saveTargets':return backFromTargets(true);
    case 'previewRef':{
      const details=button.closest('[data-ref-id]').querySelector('details[data-ref-view]');
      details.open=!details.open;
      return;
    }
    case 'newRef':case 'editRef':return editRef(key);
    case 'viewWriter':close();ui.page='desk';ui.tab='work';ui.peek='';render();$('.reading').scrollTop=0;return;
    case 'order':return showOrder();
    case 'exclude':{
      await revise(n=>{const j=n.jobs.find(t=>t.id===key);if(j&&!delivered(j)){j.held=!j.held;log(n,(j.held?'暂不派 · ':'恢复派发 · ')+j.name);}});
      if(todo(p).length)showOrder();else close();
      return;
    }
    case 'sendNow':{
      const choice=$('#confirmMode').value,instruction=orderDraft();
      return send(choice,instruction);
    }
    case 'progress':return showProgress();
    case 'pause':return pauseWriting();
    case 'seen':return revise(n=>{const c=n.conflicts.find(c=>c.runId+'/'+c.job===key);if(c)c.seen=true;});
  }
}
async function submit(form,intent){
  const data=formData(form);
  if(Object.hasOwn(authors.forms,form.id))return authors.forms[form.id](data);
  switch(form.id){
    case 'models':saveChoices(data);const changed=receivedAs('write')!==data.writeMode;storeModes(data);if(changed)ui.mode=receivedAs('write');if(ui.afterModels==='sortPreview'){ui.afterModels='';sortPreview();}else if(ui.afterModels==='book'){ui.afterModels='';showBook();}else if(ui.afterModels==='jobs'){ui.afterModels='';review.reopen();}else if(ui.afterModels==='order'){ui.afterModels='';showOrder();}else close();if(p)render();toast('已保存模型选择');return;
    case 'create':return create();
    case 'projectSettings':return saveSettings(data);
    case 'materialFields':return materials.save(intent);
    case 'memo':return memo('memo');
    case 'trial':void publication.compare(data.sentence).catch(report);return;
    case 'adoptDecision':return confirmDecision(form);
    case 'adoptJobs':return;
    case 'goal':await revise(n=>{n.goal=data.goal.trim();});close();return;
    case 'location':return commitPlace(false);
    case 'batch':{
      const names=data.names.split(/\r?\n/).map(n=>n.trim()).filter(Boolean);
      if(!names.length)throw Error('请每行填写一处地点。');
      const manual=intent==='manual';
      data.parentId=parentValue(data.parentId);
      // HD-STUDIO-BATCH-HAND · 直接建成时，未建的行留在输入框，不进入写手队列。
      const orderId=crypto.randomUUID();
      try{
        await revise(async(n,checkpoint)=>{
          for(const [index,name] of names.entries()){
            const j=newJob({name,parentId:data.parentId,typeId:suggestType(name,data.parentId),typeMode:'auto',orderId,request:n.instruction});
            n.jobs.push(j);
            if(!manual)continue;
            await savePlace(env,n,j,j.id);
            if(index+1<names.length)await checkpoint(n);
          }
          log(n,(manual?'批量手建':'加入拟建清单')+' · '+names.length+' 项');
        });
      }catch(error){
        if(!manual)throw error;
        const done=p.jobs.filter(j=>j.orderId===orderId&&j.placeId).length;
        form.elements.names.value=names.slice(done).join('\n');
        showNameNotice(form);
        form.elements.names.focus();
        if(done===names.length)throw Error('已建成 '+done+' 处。'+error.message);
        throw Error((done?'已建成 '+done+' 处。':'')+'「'+names[done]+'」未建成，剩余行已保留。'+error.message);
      }
      close();ui.page='places';ui.directory=true;ui.fold.clear();render();toast(manual?'已手动建立 '+names.length+' 处':'已加入拟建清单');return;
    }
    case 'ref':{
      if(!data.title.trim()||!data.text.trim())throw Error('请补齐资料名称和原文。');
      await revise(n=>{
        const old=n.refs.find(r=>r.id===form.dataset.key);
        if(old)Object.assign(old,data);else n.refs.push(reference(data.title,data.text,data.scope));
      });
      return sources();
    }
    case 'order':{
      const shown=ui.orderConfirmation;
      if(shown?.value!==data.instruction.trim())throw Error('工作要求已改动，请重新核对。');
      await revise(n=>confirmBatch(env,n,shown));ui.orderDrafts.delete(form.dataset.batch);
      close();toast('工作指令已更新，尚未派发');return;
    }
  }
}
let currentSource;
function hideSourceName(){
  if(currentSource)delete currentSource.dataset.side;
  currentSource=null;
}
function showSourceName(e){
  const button=e.target.closest?.('.sourceNumber');
  if(!button)return;
  hideSourceName();
  const rect=button.getBoundingClientRect(),above=rect.top>innerHeight/2;
  button.style.setProperty('--source-x',(rect.left+rect.width/2)+'px');
  button.style.setProperty('--source-y',(above?rect.top-6:rect.bottom+6)+'px');
  button.dataset.side=above?'above':'below';
  currentSource=button;
}
for(const event of ['pointerover','focusin','click'])document.addEventListener(event,showSourceName);
document.addEventListener('pointerout',e=>{if(e.target===currentSource&&!currentSource.matches(':focus'))hideSourceName();});
document.addEventListener('focusout',e=>{if(e.target===currentSource)hideSourceName();});
document.addEventListener('scroll',hideSourceName,true);
window.addEventListener('resize',hideSourceName);
document.addEventListener('click',e=>{
  const b=e.target.closest('button[data-do]');
  if(!b)return;
  e.preventDefault();
  const {do:action,key}=b.dataset;
  if(action==='consult'&&e.detail>1)return;
  if(action==='bookBulk'){
    const old=bookState,{list}=filteredGroups(old);
    return run(()=>applyBookBulk(key,old,list));
  }
  if(action==='refBulk'){
    const owner=p.id,ids=new Set([...dialog.querySelectorAll('[data-ref-id]:not([hidden])')].map(el=>el.dataset.refId));
    return run(()=>applyRefBulk(key,owner,ids));
  }
  run(()=>b.isConnected?click(action,key||'',b):null);
});
document.addEventListener('submit',e=>{
  e.preventDefault();const form=e.target;
  const intent=e.submitter?.value;
  run(()=>form.isConnected?submit(form,intent):null);
});
dialog.addEventListener('cancel',e=>{
  e.preventDefault();
  if(sheetName==='pickSource'){
    if(cardId&&!$('#cardFinder').hidden)return chooseCard(false);
    return run(()=>click(bookState?'book':'sources'));
  }
  run(()=>click('close'));
});
dialog.addEventListener('click',e=>{
  if(e.target!==dialog)return;
  const r=dialog.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)run(()=>click('close'));
});
document.addEventListener('input',e=>{
  const el=e.target;
  if(el.form?.id==='create'){(ui.changed??=new Set()).add(el.name);if(el.name==='goal')syncStart();}
  if(el.id==='placeName')showProposedType();
  if(el.form?.id==='batch'&&el.name==='names')showNameNotice(el.form);
  if(el.form?.id==='order'&&el.name==='instruction')return orderPreview();
  if(el.id==='searchDest')return targets.search(el.value);
  if(el.id==='cardQuery')return findCards(el.value);
  if(el.id==='words'&&bookState){bookState.query=el.value;bookState.page=0;$('#sheetError').hidden=true;paintBook(true);}
  if(el.name==='rewrite'&&ui.edit){ui.edit.text=el.value;remember();}
  if(el.name==='memoEdit'&&ui.memoEdit){ui.memoEdit.text=el.value;remember();}
  if(el.name==='memo')setMemo(el.value);
  else if(el.id==='refSearch')filterReferences(el.value);
  else if(el.id==='geoQuery')$('#matches').innerHTML=directoryList(el.value);
  else if(el.id==='typeQuery')$('#types').innerHTML=pickTypes(el.value);
});
document.addEventListener('change',e=>{
  const el=e.target;
  if(el.id==='boardPicker'){
    const id=el.value;
    return run(async()=>{
      if(!el.isConnected)return;
      try{await selectSource(id);}
      finally{redrawSource();$('#boardPicker')?.focus({preventScroll:true});}
    });
  }
  if(Object.hasOwn(authors.inputs,el.id)){const file=el.files?.[0];return run(()=>authors.inputs[el.id](file));}
  if(el.id==='bookFile'){const file=el.files?.[0];run(()=>loadBook(file));return;}
  if(el.dataset.bookNo){
    const id=Number(el.dataset.bookNo),b=bookState;b.restored=false;
    if(el.checked)b.chosen.add(id);else b.chosen.delete(id);
    paintBook();return;
  }
  if(el.id==='mode'||el.id==='confirmMode'){
    ui.mode=el.value;
    if($('#mode')){$('#mode').value=ui.mode;$('#mode').title=modeText[ui.mode];}
    if(el.id==='confirmMode')orderPreview();
    return;
  }
  if(el.id==='peek'){ui.peek=el.value;render();$('.reading').scrollTop=0;return;}
  if(el.name==='parentId'&&el.tagName==='SELECT'){
    if(el.value==='_search'){
      const old=el.dataset.previous??el.querySelector('option[selected]')?.value??'';
      el.value=old;
      return run(async()=>{
        const value=await chooseSite(env,{current:old,project:p});
        if(!value||!el.isConnected)return;
        el.innerHTML=paths(env,p,value);el.value=value;el.dataset.previous=value;
        refreshSiting(el);
        if(el.form?.id==='adoptJobs')review.chooseParent(el);
      });
    }
    el.dataset.previous=el.value;refreshSiting(el);
  }
  if(el.closest('#destinations'))return targets.paint();
  if(el.tagName==='SELECT'&&(el.name==='scope'||el.dataset.scope||el.dataset.decision)){
    if(el.value==='_choose')return chooseTargets(el);
    el.dataset.previous=el.value;
  }
  const {ref,scope,decision}=el.dataset;
  if(ref||scope||decision)run(async()=>{
    await revise(n=>{
      if(decision)n.notes.find(r=>r.id===decision).scope=el.value;
      else{const item=n.refs.find(r=>r.id===(scope||ref));if(ref)item.selected=el.checked;else item.scope=el.value;}
    });
    if(dialog.open && sheetName==='refs')sources(sourceTab);
    (dialog.open?dialog:app).querySelector('[data-'+(ref?'ref':scope?'scope':'decision')+'="'+(ref||scope||decision)+'"]')?.focus({preventScroll:true});
  });
});
matchMedia('(max-width:912px), (max-height:540px)').addEventListener('change',({matches})=>{
  if(!p)return;
  $('.dock').outerHTML=dock(env,p,ui,writerRun);
  if(!native&&$('[data-do=order]'))$('[data-do=order]').disabled=true;
  if(matches&&dialog.open&&sheetName==='order'&&!$('#confirmMode')){
    $('#sheet .sheetFoot').innerHTML=orderActions(nextBatch(p),packet(env,p).groups.length);
  }
});
async function init(){
  document.documentElement.dataset.theme=localStorage.getItem(themeKey)||host.theme?.()||(matchMedia('(prefers-color-scheme: dark)').matches?'night':'day');
  [boardSource,db]=await Promise.all([host.boardSource(),journal()]);
  emptyBoard=boardSource.template();
  env=catalogueOnly;
  watchRegions();
  const id=location.hash.slice(1);
  if(id&&db.read(id))await openProject(id);
  else await homePage();
}
if(!host)location.replace('/');
else init().catch(e=>{app.innerHTML='<div class="boot">未能打开制作台。'+esc(e.message)+'<br>'+btn('exit','返回本体','outline')+'</div>';console.error(e);});
