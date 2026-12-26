import {ownsDraft,withPlaceOrigins} from './identity.mjs';
// HD-LAB-PROJECT · 工程独占一份原版运行环境。只有它自己的草稿文件可以离开这个页面。
import {createPlaceReadingLookup} from '../../src/place-reading.js';
import {boardCalendarContext} from '../../src/world-calendar.js';
import {workCalendarState} from '../../src/work-calendar.js';
import {coreRoot} from './geo.mjs';
import {supportsTerms,prepareMaterials,overlayMaterials} from './materials.mjs';
import {materialPackageId} from '../../src/material-library.js';
import {blankMap,blankBoard,existingBoard} from './blank-board.mjs';
const checking=new URLSearchParams(location.search).has('verify');
const sitePort=window.frameElement?.sitePort, port=sitePort||parent.workPort, frame=document.querySelector('#editor'), progress=document.querySelector('#progress');
// HD-EDITOR-READY · 久等只提供重开，不截断仍在路上的地区页。重开仅替换本次工作窗口。
const statusText=progress.querySelector('span'),retry=progress.querySelector('button');
const surface=checking?'临时本体':sitePort?'地区页':'编辑区';
let retired=false,waitTimer;
const attached=()=>!retired&&window.frameElement?.contentDocument===document&&port.read()?.id===projectId;
function retire(){
  retired=true;
  clearTimeout(waitTimer);
}
function showEditor(){
  clearTimeout(waitTimer);
  frame.removeAttribute('tabindex');
  frame.classList.add('ready');
  progress.hidden=true;
}
function offerRetry(message){
  if(!attached())return;
  progress.hidden=false;
  statusText.textContent=message;
  retry.textContent='重新打开'+surface;
  retry.hidden=false;
  retry.onclick=()=>{
    if(!attached())return;
    if(checking)port.verification.report(window,'正在重新打开临时本体…',false);
    retire();
    location.reload();
  };
}
window.addEventListener('pagehide',retire,{once:true});
// HD-LAB-WIDE · 电脑沿用横版三栏，按可用空间整体缩放，调整窗口不重载草稿。
function fitEditor(){
  const width=document.documentElement.clientWidth,height=document.documentElement.clientHeight;
  if(!width||!height)return;
  const ratio=Math.min(1,width/960,height/600);
  frame.style.width=Math.round(width/ratio)+'px';
  frame.style.height=Math.round(height/ratio)+'px';
  frame.style.transform=ratio<1?'scale('+ratio+')':'';
}
fitEditor();
new ResizeObserver(fitEditor).observe(document.documentElement);
const projectId=location.hash.slice(1),net=window.fetch.bind(window),scratch=new Map();
const draftName=key=>key.replace(/^huodian-map-/,'living-japan-');
const project=()=>{
  const p=port.read();
  if(!p||p.id!==projectId||!p.mapId)throw Error('工程已切换。');
  return p;
};
let workingFiles,bridge,view,target,regionFiles;
let prose=new Map(),slices=new Map(),draftRows=new Map(),readingRevision=0;
const currentFiles=()=>workingFiles||project().files;
const json=value=>Response.json(value);
const absent=()=>new Response(null,{status:404});
const isDraft=name=>/^living-japan-author-draft(s)?-/.test(name);
function localFile(name){
  if(isDraft(name))return !checking&&Object.hasOwn(currentFiles(),name)?json(currentFiles()[name]):absent();
  if(scratch.has(name))return new Response(scratch.get(name),{headers:{'Content-Type':'application/json'}});
  return absent();
}
// HD-STUDIO-FRAME · 只读本体已经启用的地区文件。自己的底图在临时库中准备，试装用空白页等待 ZIP。
async function startBody(p){
  Object.defineProperties(window,{indexedDB:{value:undefined},localStorage:{value:undefined}});
  const [{startLivingJapan},source]=await Promise.all([import('../../src/bootstrap.js'),port.source()]);
  const {regions,emptyRuntime,publicRows,base}=source;
  const own=p.mapId!=='japan'&&!p.existingBoard;
  const boardId=own&&checking?'standalone':p.mapId;
  regionFiles=new Set(Object.values(regions?.snapshot.chunks||{}).map(row=>row.url));
  const mapFile=own?(checking?null:blankMap(p,fileOf(p))):base?.mapFile;
  if(mapFile){
    const [{createMapContentLibrary},{createSillyTavernTransport},{BOARD_DEFINITIONS}]=await Promise.all([
      import('../../src/map-content-library.js'),import('../../src/storage.js'),
      import('../../src/boards.js')]);
    const transportFor=filename=>createSillyTavernTransport({context,fetcher:window.fetch,filename});
    const library=createMapContentLibrary({transportFor,knownBoards:BOARD_DEFINITIONS.map(b=>b.id)});
    await library.install(structuredClone(mapFile));
  }
  const editor={boardId,regions,emptyRuntime,publicRows,base,editorOnly:!checking};
  window.LivingJapanReady=startLivingJapan({baseUrl:coreRoot,context,editor});
  await window.LivingJapanReady;
  await eventSource.emit(eventTypes.APP_READY);
  bridge=window.LivingJapanBridge;
  if(bridge?.board.mapId!==boardId)throw Error('未能打开工程所选的板块。');
  bridge.editorOnly=!checking;
  if(boardId==='standalone')bridge.state.page='region';
}
window.fetch=async(input,options={})=>{
  const url=new URL(input instanceof Request?input.url:input,location.href),path=url.pathname;
  if(url.origin!==location.origin)return new Response(null,{status:503});
  const method=options.method||input.method||'GET',reading=method==='GET'||method==='HEAD';
  if(path.startsWith('/user/files/')){
    if(!reading)return absent();
    if(regionFiles?.has(path))return net(input,options);
    return localFile(draftName(decodeURIComponent(path.split('/').at(-1))));
  }
  if(path==='/api/files/upload'){
    const {name,data}=JSON.parse(options.body);
    const key=draftName(name),bytes=Uint8Array.from(atob(data),x=>x.charCodeAt(0));
    if(isDraft(key)){
      if(!workingFiles||!Object.hasOwn(workingFiles,key))throw Error('这份文件不属于当前工程。');
      workingFiles[key]=JSON.parse(new TextDecoder().decode(bytes));
    }else scratch.set(key,bytes);
    return json({path:'user/files/'+name});
  }
  if(path==='/api/files/delete'){
    const key=draftName(JSON.parse(options.body).path.split('/').at(-1));
    if(isDraft(key))throw Error('不能从地点编辑页删除工程。');
    scratch.delete(key);return json({});
  }
  if(path==='/api/extensions/discover')return json([{name:'third-party/'+decodeURIComponent(coreRoot.pathname.split('/').filter(Boolean).at(-1)),type:'local'}]);
  if(path==='/api/extensions/version')return json({isUpToDate:true});
  if(path.startsWith('/api/'))return new Response(null,{status:501});
  return reading&&path.startsWith(coreRoot.pathname)?net(input,options):absent();
};
const listeners=new Map(),macros=new Map();
const eventTypes=Object.fromEntries(['APP_READY','GENERATION_AFTER_COMMANDS','MESSAGE_SENT','GENERATE_AFTER_DATA','GENERATION_ENDED','GENERATION_STOPPED','CHAT_CHANGED'].map(t=>[t,t]));
const eventSource={
  on(k,fn){if(!listeners.has(k))listeners.set(k,new Set());listeners.get(k).add(fn);},
  off(k,fn){listeners.get(k)?.delete(fn);},removeListener(k,fn){this.off(k,fn);},
  async emit(k,...args){for(const fn of listeners.get(k)||[])await fn(...args);}
};
const context={chat:[],extensionSettings:{},eventSource,event_types:eventTypes,eventTypes,
  getRequestHeaders:()=>({'Content-Type':'application/json'}),saveSettingsDebounced(){},stopGeneration(){},
  macros:{register:(k,v)=>macros.set(k,v),registry:{unregisterMacro:k=>macros.delete(k)}}};
window.SillyTavern={getContext:()=>context};

function fileOf(p){
  const list=Object.values(p.files).filter(x=>x?.format==='living-japan-author-places');
  const file=list[0];
  if(p.id!==projectId||list.length!==1||!ownsDraft(p,file)||file.mapId!==p.mapId)throw Error('请核对当前工程的草稿。');
  const {workshopOrigins,...publicFile}=file;
  return structuredClone(publicFile);
}
// HD-LAB-READ · 地区详情、地图和编辑页读同一份工程。日常宿主和发信引擎不接收这些值。
function readingView(){
  const base=bridge.session;
  let lastEngine,lastRevision,engine,read;
  const getEngine=()=>{
    if(lastEngine===base.engine&&lastRevision===readingRevision)return engine;
    lastEngine=base.engine;lastRevision=readingRevision;
    const data={...base.engine.data,...areaView};
    data.authorPlaceExclusiveEntries={...(data.authorPlaceExclusiveEntries||data.placeExclusiveEntries),...Object.fromEntries(slices)};
    const bodies=Object.fromEntries([...prose].map(([id,body])=>[id,{main:{body}}]));
    engine=Object.create(base.engine,{
      data:{value:data},
      placeExclusiveEntriesFor:{value:(id,saved)=>slices.get(id)??base.engine.placeExclusiveEntriesFor(id,saved)}
    });
    read=createPlaceReadingLookup({engine,runtime:{readPlaceData:()=>({...base.runtime.readPlaceData(),placeBodyOverrides:bodies})}},
      bridge.store,()=>bridge.viewRevision);
    return engine;
  };
  Object.defineProperty(bridge,'placeReadingIndex',{get(){getEngine();return read();}});
  return getEngine;
}
// HD-STUDIO-BOARD-EDIT · 工作帧沿用本体的点位分类。地区详情只读工程词条，试装另从 ZIP 载入。
let categoryVersion=0,categoryKey='',areaView,publicMaterials;
async function syncTypes(p,file,board){
  const key=JSON.stringify(p.materials?.types||[]);
  if(key===categoryKey&&!p.materials?.terms?.length)return;
  const bundle=await prepareMaterials(p,file,port);
  if(key!==categoryKey){
    const categories=(bundle.file?.categories||[]).filter(x=>x.layer==='IN'||x.layer==='EX');
    if(categories.length||categoryVersion){
      const seed={...bundle.header,categories,version:++categoryVersion};
      const rec=await bridge.sharedMaterials.receive(seed);
      await bridge.sharedMaterials.adopt(rec.key,rec.version);
    }
    categoryKey=key;
  }
  if(!bundle.file?.fragments.length)return;
  const {createBaselineEngine}=await import('../../src/baseline.js');
  const japan=p.mapId==='japan';
  const data={...bridge.baseline.data,sharedMaterials:japan?overlayMaterials(publicMaterials,bundle.registration):bundle.registration,
    sharedMaterialBodies:{...bridge.baseline.data.sharedMaterialBodies},
    worldCalendarContext:boardCalendarContext(board),workCalendarBase:workCalendarState(board).calendarBase};
  await bundle.terms.ensureBodies(Object.keys(bundle.registration.fragments).map(materialPackageId),data);
  if(!japan){
    const {createBoardCatalog}=await import('../../src/board-catalog.js');
    createBoardCatalog({...board,places:file.places},{data});
  }
  const {materialLibrary,boardFolderRegions,canonicalPlaceContexts}=createBaselineEngine(data).data;
  return japan?{materialLibrary}:{materialLibrary,boardFolderRegions,canonicalPlaceContexts};
}
async function preview(p){
  if(p.mapId!==bridge.board.mapId||p.mapId!==project().mapId)throw Error('工程板块已切换。');
  const file=withPlaceOrigins(fileOf(p),bridge.board,p);
  const texts=new Map(),entries=new Map();
  workingFiles=p.files;
  try{
    for(const row of file.places){
      if(Object.hasOwn(row,'body'))texts.set(row.id,row.body);
      if(row.exclusiveEntries||row.exclusiveEntryOrder||row.withdrawnExclusiveEntryIds||row.withdrawnLegacyOfficialEntries)
        entries.set(row.id,await bridge.session.runtime.readPlaceExclusiveEntries(row.id));
    }
  }finally{workingFiles=null;}
  const own=p.mapId!=='japan'&&!p.existingBoard;
  const board=own?blankBoard(blankMap(p,file),[file]):existingBoard(p.mapId,bridge.board,[file]);
  const areas=await syncTypes(p,file,board);
  await bridge.activateDraftPreviews([file]);
  const data=bridge.session.engine.data;
  data.worldCalendarContext=boardCalendarContext(board);
  data.workCalendarBase=workCalendarState(board).calendarBase;
  areaView=areas;prose=texts;slices=entries;draftRows=new Map(file.places.map(row=>[row.id,row]));readingRevision++;
  const refs=[],seen=new Set();
  async function collect(id){
    if(!id||seen.has(id)||id.startsWith('@work:'))return;
    seen.add(id);
    const row=await bridge.catalog.resolveBuiltin(id,{ignorePreview:true});
    if(!row)return;
    const parentId=row.parentId||row.related?.find(x=>x.kind==='within')?.id;
    const {name,type,kind,regionCode,adminNodeId,adminPath,coordinates,typeId,isAdministrative}=row;
    refs.push({id,name,parentId,type,kind,regionCode,adminNodeId,adminPath,coordinates,typeId,isAdministrative});
    await collect(parentId);
  }
  for(const r of file.places){await collect(r.id);await collect(r.parentId);}
  return refs;
}
// HD-STUDIO-HAND · 编辑窗用打开时的整组切片保存。同一处的来稿先留在回件里。
let sliceEditorId;
const editing=id=>!!id&&(id===sliceEditorId||id===view.ui.state.placeEditor?.id&&view.ui.placeEditor.dirty());
async function editSlice(call,args){
  await port.settled();
  sliceEditorId=typeof args[0]==='string'?args[0]:args[0]?.id;
  try{return await call(...args);}
  finally{sliceEditorId=undefined;}
}
function routeEdits(){
  const w=bridge.workshop,update=w.update.bind(w);
  w.update=async(key,change,options={})=>{
    if(key!==target.key)throw Error('请重新打开要编辑的工程。');
    return port.transaction(projectId,async next=>{
      workingFiles=next.files;
      try{
        const result=await update(key,change,{refresh:false});
        return result;
      }finally{workingFiles=null;}
    },options.refresh!==false);
  };
  const runtime=bridge.session.runtime;
  if(!supportsTerms(project()))runtime.createSpatialCategory=undefined;
  else{
    runtime.createSpatialCategory=fields=>port.transaction(projectId,async next=>{
      const [{saveMaterial},{log}]=await Promise.all([import('./materials.mjs'),import('./ledger.mjs')]);
      const row=await saveMaterial(next,{kind:'type',...fields},port);
      log(next,'新建点位分类 · '+row.name);
      return row;
    },false);
  }
  const methods={readPlaceEdit:1,savePlaceEdit:1,readPlaceExclusiveEntries:1,savePlaceExclusiveEntries:2,movePlaceExclusiveEntry:3,
    togglePlaceExclusive:2,restoreWithdrawnExclusive:2,openPlaceExclusiveEditor:3};
  for(const [name,at] of Object.entries(methods)){
    const call=runtime[name].bind(runtime);
    runtime[name]=(...args)=>{
      args[at]={...args[at],writeTarget:target};
      if(name==='openPlaceExclusiveEditor'&&!args[at].draft)return editSlice(call,args);
      return call(...args);
    };
  }
}
async function refreshEditor(materials,editedPlace){
  const {ui}=view,editor=ui.state.placeEditor;
  if(!editor)return ui.refresh();
  const {id,tab,bodyKey,readerReturn}=editor;
  if(!id||editor.isNew||editing(id))return;
  if(materials&&editor.active){
    if(await ui.placeEditor.requestLeave())await open(id,{tab,bodyKey,readerReturn});
    return;
  }
  if(id!==editedPlace||!draftRows.has(id))return;
  const [snapshot,{createPlaceDraft}]=await Promise.all([
    bridge.session.runtime.readPlaceEdit(id),import('../../ui/place-editor.js')
  ]);
  if(editor!==ui.state.placeEditor||editing(id))return;
  const next=createPlaceDraft(snapshot);
  if(snapshot.bodyVariants.some(v=>v.slotKey===editor.bodyKey))next.bodyKey=editor.bodyKey;
  const doc=frame.contentDocument,focus=doc.activeElement;
  const focused=focus?.closest('.lj-place-editor')?focus:null;
  const scroll=doc.querySelector('.lj-place-content')?.scrollTop;
  Object.assign(editor,next,{tab:editor.tab,active:editor.active,exclusiveEntries:slices.get(id)||[]});
  if(!editor.active||editor.picker||editor.rangeEditing)return;
  ui.placeEditor.render();
  const content=doc.querySelector('.lj-place-content');
  if(content&&scroll!=null)content.scrollTop=scroll;
  const field=focused?.id?doc.getElementById(focused.id):null;
  if(field){
    field.focus({preventScroll:true});
    if(focused.selectionStart!=null)field.setSelectionRange(focused.selectionStart,focused.selectionEnd);
  }
}
async function open(id,options={}){
  const ui=view.ui;
  if(id&&ui.state.placeEditor?.id!==id&&!await locate(id))return false;
  const entity=id?await bridge.catalog.resolve(id):null;
  if(id&&!entity)throw Error('本体还没读到这个地点。');
  const ok=await ui.placeEditor.open(entity,{...options,writeTarget:target});
  if(ok&&entity)port.focus(projectId,entity.id);
  if(ok&&options.sliceId){
    const item=[...frame.contentDocument.querySelectorAll('[data-exclusive-section="editor"] [data-exclusive-entry]')]
      .find(row=>row.dataset.exclusiveEntry===options.sliceId);
    if(item){
      item.querySelector('[data-exclusive-prose="one"][aria-expanded="false"]')?.click();
      item.focus({preventScroll:true});
      item.scrollIntoView({block:'start',inline:'nearest'});
    }else port.notify('这张专属切片已经移出，请核对当前地点。',true);
  }
  return ok;
}
async function locate(id){
  const ui=view.ui;
  if(!await ui.placeEditor.requestLeave())return false;
  await ui.locateSavedPlace(id);
  port.focus(projectId,id);
  return true;
}
async function theme(value){
  document.body.dataset.theme=value;
  const d=frame.contentDocument;
  if(d?.body){
    d.body.dataset.theme=value;
    for(const sheet of d.querySelectorAll('.v7'))sheet.dataset.theme=value;
  }
  if(bridge&&bridge.store.read().extensionUi?.theme!==value){
    await bridge.store.update(data=>{data.extensionUi={...data.extensionUi,theme:value};return data;});
  }
}
function connectView(win,getEngine){
  const d=win.document;
  view=win.LivingJapanView;
  const {ui}=view;
  const patch=!sitePort&&!!project().amends;
  if(!sitePort&&project().mapId==='japan'){
    bridge.openPackages=({focusId}={})=>port.tool(projectId,'downloads',focusId);
  }
  d.body.toggleAttribute('data-studio-amendment',patch);
  ui.append=async()=>false;
  // HD-WORK-NATIVE · 仅工程工作帧提供草稿归属和分类提示，不改本体个人来源。
  if(!sitePort)ui.studio={
    sections:{IN:'场馆与店铺',EX:'街区与户外'},
    nameNotice:(draft,result)=>port.nameNotice(draft.values,draft.id,result),
    ownsBody:(id,text)=>prose.has(id)&&prose.get(id)===text,
    sliceLabel(placeId,id,kind){
      const editor=kind==='editor'?ui.state.placeEditor:null;
      if(editor?.isNew&&editor.exclusiveEntries?.some(e=>e.id===id))return '随地点保存';
      if(draftRows.get(editor?.id||placeId)?.exclusiveEntries?.some(e=>e.id===id))return '工程草稿';
    },
    suggestion(id){
      const hint=project().jobs.find(j=>j.placeId===id&&j.op!=='slice'&&j.op!=='editSlice')?.hint;
      return hint?'建议「'+hint+'」':'';
    }
  };
  const notify=ui.notify;
  ui.notify=(msg,...args)=>notify(['自建点位已保存','点位资料已保存'].includes(msg)?'已保存到本工程':msg,...args);
  for(const bar of d.querySelectorAll('#ljMapPage .top7,#ljLocationsPage .top7')){
    const tools=d.createElement('div');
    tools.className='labTools';
    for(const [id,text] of [['directory','工程目录'],['batch','批量建点']]){
      if(patch&&id==='batch')continue;
      const button=d.createElement('button');
      button.type='button';button.className='lj-button';button.dataset.lab=id;
      button.textContent=text;button.addEventListener('click',()=>port.tool(projectId,id));
      tools.append(button);
    }
    bar.append(tools);
  }
  d.addEventListener('dblclick',event=>{
    if(event.target.closest('[data-map-title],#mainPlaceName,#dockPlaceName,[data-select],[data-related-action]'))event.stopImmediatePropagation();
  },true);
  const region=d.querySelector('#ljLocationsPage');
  const independent=bridge.board.mapId!=='japan';
  function alignLabels(){
    if(sitePort)return;
    const help=region.querySelector('#loc10DetailBody > .lj-empty');
    if(!patch&&help?.textContent==='点中栏名称看详情，点行末的数量进入下辖。')help.textContent='选地点看详情。点「＋新增」可建同级或下级。行末有数量时，点它查看下辖。';
    const card=region.querySelector('#loc10DetailBody > .lj-detail');
    const edit=card?.querySelector('[data-action="browse-edit"][data-id]');
    const id=edit?.dataset.id,actions=card?.querySelector('.lj-detail-actions');
    if(patch&&card&&id)card.toggleAttribute('data-studio-reference',!draftRows.has(id));
    if(!patch&&id&&draftRows.has(id)&&actions&&!card.querySelector('[data-lab=under]')&&!bridge.catalog.get(id)?.childCount){
      const child=d.createElement('button');
      child.className='lj-button';child.type='button';child.dataset.lab='under';
      child.textContent='＋新增下辖';
      child.title='在「'+draftRows.get(id).name+'」下新增地点';
      child.addEventListener('click',()=>port.tool(projectId,'under',id));
      actions.prepend(child);
    }
    if(!independent)return;
    const current=ui.state.placeEditor;
    if(current&&!current.values.parentId){
      for(const node of region.querySelectorAll('.lj-place-editor .lj-selected-pill:not(.is-set),[data-place-tab-info]')){
        if(node.textContent==='无归属')node.textContent='板块顶层';
        if(node.title==='无归属')node.title='板块顶层';
      }
    }
    const hint=region.querySelector('#lj-place-type-trigger > span:last-child');
    if(hint?.textContent==='选分类以匹配同类资料'){
      hint.textContent='地区请选地域容器';
      hint.title='按地区设环境，选「地域与行政容器」';
    }
    const sibling=d.querySelector('.lj-creation-menu [data-create-at="0"] span > em:first-child');
    if(sibling?.textContent==='独立空间 · 未设归属'&&!sibling.previousSibling)sibling.textContent='板块顶层';
    const empty=region.querySelector('#loc10List:not([data-search-results]) > .lj-empty');
    if(!patch&&empty?.textContent==='本层没有符合筛选的点位。'&&!ui.state.regionGroupView){
      const id=region.querySelector('#loc10ListHead [data-enter][aria-current="location"]')?.dataset.enter;
      if(id&&id!==bridge.catalog.navigationRoot&&bridge.catalog.get(id)?.childCount===0)
        empty.textContent='这里还没有下级，点「＋新增」继续。';
    }
  }
  const labels=new MutationObserver(alignLabels);
  if(region&&frame.isConnected&&win===frame.contentWindow){
    labels.observe(region,{childList:true,subtree:true});
    if(independent)labels.observe(d.body,{childList:true});
    alignLabels();
    win.addEventListener('pagehide',()=>labels.disconnect(),{once:true});
  }
  Object.defineProperty(ui,'engine',{get:getEngine});
  const variants=ui.reader.variantsFor.bind(ui.reader);
  ui.reader.variantsFor=entity=>prose.has(entity.id)?[
    {slotKey:'W/'+entity.id,body:prose.get(entity.id),packageId:null,title:entity.name,writeTarget:target}
  ]:variants(entity);
  const read=ui.reader.open.bind(ui.reader);
  ui.reader.open=async(entity,...args)=>{
    if(!prose.has(entity?.id)&&!slices.has(entity?.id))return read(entity,...args);
    if(!await locate(entity.id))return false;
    const head=d.querySelector(prose.has(entity.id)?'[data-browse-fold="body"]':'[data-browse-fold="exclusive"]');
    if(head?.getAttribute('aria-expanded')==='false')head.click();
    head?.scrollIntoView({block:'nearest'});
    return true;
  };
  const original=ui.placeEditor.open.bind(ui.placeEditor);
  ui.placeEditor.open=(entity,opts={})=>{
    if(patch&&!draftRows.has(entity?.id)){
      port.notify('这份增补只改原作中的地点。要新增地点，请用「整套改编」。',true);
      return Promise.resolve(false);
    }
    return original(entity,{...opts,tab:opts.tab==='bindings'?'data':opts.tab,writeTarget:target});
  };
  const style=d.createElement('link');style.rel='stylesheet';style.href=new URL('./native.css',import.meta.url).href;d.head.append(style);
  const go=ui.showPage.bind(ui);
  ui.showPage=(name,...args)=>{
    if(!['map','region'].includes(name)){port.notify('当前工程先制作地点。');return Promise.resolve(false);}
    return go(name,...args);
  };
}
function beginWait(){
  document.body.dataset.theme=port.theme();
  progress.hidden=false;
  retry.hidden=true;
  statusText.textContent='正在打开'+surface+'…';
  waitTimer=setTimeout(()=>offerRetry(surface+'还在加载，准备好后会自动打开。'),12000);
}
async function mountEditor(getEngine){
  bridge.state.page='region';
  await new Promise((resolve,reject)=>{
    bridge.layoutFailed=(win,error)=>{
      if(win===frame.contentWindow&&attached())reject(error);
    };
    bridge.layoutReady=win=>{
      if(win!==frame.contentWindow||!attached())return;
      try{connectView(win,getEngine);resolve();}catch(error){reject(error);}
    };
    frame.src=new URL('ui/desktop.html',coreRoot).href;
  });
}
async function openPicker(getEngine){
  await mountEditor(getEngine);
  await sitePort.connect(view.ui,bridge,frame);
  await theme(port.theme());
  if(!attached())return;
  showEditor();
  if(!sitePort.reusable)return;
  sitePort.park=()=>{
    sitePort.park=null;
    view.dispose();
    view=null;
    frame.classList.remove('ready');
    frame.setAttribute('tabindex','-1');
    frame.removeAttribute('src');
    bridge.catalog.cancelSearch?.('browse-search');
  };
}
async function start(){
  const p=project();
  beginWait();
  await startBody(p);
  if(!attached())return;
  if(checking){
    const {verifyLoad}=await import('./test-load.mjs');
    await verifyLoad({bridge,port,progress,coreRoot,theme,context,attached});
    clearTimeout(waitTimer);
    return;
  }

  const w=bridge.workshop;
  publicMaterials=bridge.baseline.data.sharedMaterials||{};
  const item=w?.list().find(row=>ownsDraft(p,row));
  if(!item)throw Error('未找到当前工程，请重新打开。');
  target=await w.setTarget(item.key);
  await bridge.interfacePreferences.setMode('author');
  await theme(port.theme());
  routeEdits();
  const getEngine=readingView();
  if(retry.hidden)statusText.textContent=sitePort?'正在加载可选的地区和地点…':'正在加载工程里的地区和地点…';
  const refs=await preview(p);
  if(!attached())return;
  if(sitePort){
    // HD-LOBBY-AREA · 同一问卷保留公开资料，选址页每次独立，不带入上一栏的选中或搜索。
    if(sitePort.reusable){
      const initial=structuredClone(bridge.state);
      sitePort.resume=()=>{
        for(const key of Object.keys(bridge.state))if(!Object.hasOwn(initial,key))delete bridge.state[key];
        Object.assign(bridge.state,structuredClone(initial));
        fitEditor();
        beginWait();
        openPicker(getEngine).catch(failed);
      };
    }
    return openPicker(getEngine);
  }
  await mountEditor(getEngine);
  const id=port.selected(projectId);
  if(id)await locate(id);
  await theme(port.theme());
  if(!attached())return;
  showEditor();
  port.ready(projectId,{open,locate,preview,theme,leave:()=>view.leave(),editing,dirty:()=>!!sliceEditorId||view.ui.placeEditor.dirty(),
    pack:async()=>{const {packWork}=await import('./release.mjs');return packWork(bridge,target,project(),port);},
    trial:async text=>{const {tryWork}=await import('./release.mjs');return tryWork(bridge,target,text,project(),port,publicMaterials);},
    count:n=>{for(const b of frame.contentDocument.querySelectorAll('[data-lab="directory"]'))b.dataset.count=n;},
    refresh:refreshEditor,
    selected:()=>{
      const s=view.ui.state;
      return s.placeEditor?.active?s.placeEditor.id||null:s.page==='region'?s.browser?.selectedId||null:s.page==='map'?s.selectedId||null:null;
    }},refs);
}
function failed(error){
  clearTimeout(waitTimer);
  if(!attached())return;
  offerRetry(surface+'未能打开。'+error.message);
  if(checking)port.verification.report(window,'可以重新打开临时本体，或结束试装。',false);
  console.error(error);
}
if(!port)progress.textContent='请从活点地图的批量制作台打开工程。';
else start().catch(failed);
