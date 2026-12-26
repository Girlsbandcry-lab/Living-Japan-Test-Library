// HD-STUDIO-TRYZIP · 本体原版的载入、确认和切换，仅用这个窗口内的临时作品库。
import {trialReport,sourceArchive} from './release.mjs';
import {materialCounts} from './lineage.mjs';
const withTerms=parts=>!parts.original&&!!parts.materialsFile;

function installedState(host,source,contents){
  if(!host||!source||host.board.mapId!==source.mapId)return 'map';
  const same=(row,file)=>row.authorId===file.authorId&&row.workId===file.workId&&row.version===file.version;
  const {mapFile,materialsFile}=contents;
  if(mapFile&&(!host.board.mapFile||!same(host.board.mapFile,mapFile)))return 'map';
  if(!(host.board.works||[host.board.work].filter(Boolean)).some(row=>same(row,source)))return 'places';
  if(source.placeDependencies?.length){
    const enabled=host.board.works||[host.board.work].filter(Boolean);
    if(source.placeDependencies.some(ref=>!enabled.some(base=>same(base,ref)&&base.places?.some(row=>
      row.id===ref.placeId&&(ref.exclusiveEntryIds||[]).every(id=>row.exclusiveEntries?.some(s=>s.id===id))))))return 'source';
  }
  if(materialsFile&&!host.sharedMaterials?.list().some(row=>row.active&&same(row,materialsFile)))return 'terms';
  return 'ready';
}
const inUse=(host,source,contents)=>installedState(host,source,contents)==='ready';
// HD-STUDIO-RELOAD-READ · 只读当前启用的那一版，不替临时本体重建目录或重装词条。
export async function previewInstalled(current,context,source,contents,text){
  const sentence=String(text??'').trim();
  if(!sentence)throw Error('请先写一句试读的话。');
  const host=current();
  if(!inUse(host,source,contents))throw Error('请先在临时本体启用这份作品和随包词条。');
  const previous=context.chat;
  context.chat=[{is_user:true,is_system:false,mes:sentence}];
  try{
    const result=await host.session.preview(undefined,{silent:true,includeDraft:false});
    if(host!==current()||!inUse(host,source,contents))throw Error('试装作品已切换，请重新试读。');
    return trialReport(host.session,result,contents.reportFile||source,contents.materialsFile);
  }finally{context.chat=previous;}
}

export async function verifyLoad({bridge,port,progress,coreRoot,theme,context,attached}){
  const style=document.createElement('link');
  style.rel='stylesheet';style.href=new URL('style.css',coreRoot).href;
  document.head.append(style);document.body.classList.add('verify');
  await theme(port.theme());
  const {loadLocalWork}=await import('../../ui/interface-mode.js');
  const say=(text,enabled,installed,active)=>port.verification.report(window,text,enabled,installed,active);
  const current=()=>globalThis.LivingJapanBridge;
  const editor=()=>document.querySelector('#living-japan-shell iframe:not([hidden])')?.contentWindow?.LivingJapanView;
  let published,contents={},loading,reading,observed,unsubscribe,lastState,showRegions;
  async function status(){
    if(!published||loading||!current())return;
    const host=current();
    const {authorId,workId,mapId}=published;
    const same=row=>row.authorId===authorId&&row.workId===workId;
    const {maps}=await host.localWorks.list();
    if(host!==current()||loading)return;
    const map=maps.find(m=>m.mapId===mapId);
    const stored=map?.works.find(same);
    const enabled=map?.enabledWorks.includes(JSON.stringify([authorId,workId]));
    lastState=installedState(host,published,contents);
    const active=!!enabled&&lastState==='ready';
    if(showRegions&&enabled&&(active||lastState==='terms')){
      showRegions=false;
      await host.runGuardAction('region');
      if(host!==current())return;
    }
    const counts=active&&withTerms(contents)?materialCounts(contents.materialsFile):[];
    const message=!stored?'未载入。可重新载入本包。'
      :counts.length?['已启用',published.places.length+' 处地点',...counts].join(' · ')+'。结束试装后清空。'
      :active?'已在临时本体启用 · '+published.places.length+' 处地点。结束试装后清空。'
      :!enabled&&contents.mapFile?'仅入库。点「选择作品」，选地图、勾选作品，再点「打开此地图」。'
      :!enabled?'仅入库。点「选择作品」勾选这份作品。'
      :lastState==='map'?'点「选择作品」选中这张地图，再点「打开此地图」。'
      :lastState==='source'?'这条增补所需的原版地点或切片还未启用，请核对原作版本。'
      :lastState==='terms'?'地点已启用。到「词条 → 词条收稿 → 查看所选版本」选「采用本版」。'
      :'点「选择作品」启用本包的地点。';
    say(message,true,!!stored,active);
  }
  function observe(){
    const shell=document.querySelector('#living-japan-shell'),host=current();
    if(!shell||!host||observed===host)return;
    unsubscribe?.();
    observed=host;
    // HD-STUDIO-TRY-ADOPTION · 在临时本体手动采用词条后，更新试读状态。
    unsubscribe=host.subscribe(()=>{
      if(published&&!loading&&host===current()&&installedState(host,published,contents)!==lastState)void status();
    });
    void status();
  }
  const watch=new MutationObserver(observe);
  watch.observe(document.body,{childList:true});
  window.addEventListener('pagehide',()=>{unsubscribe?.();watch.disconnect();},{once:true});
  const original=bridge.layoutReady;
  const started=new Promise((resolve,reject)=>{
    bridge.layoutFailed=(win,error)=>{
      if(attached()&&win.frameElement&&!win.frameElement.hidden)reject(error);
    };
    bridge.layoutReady=win=>{
      if(!attached())return;
      original.call(bridge,win);
      if(win.LivingJapanView!==editor())return;
      resolve();
    };
  });
  await Promise.all([bridge.open({offerTour:false}),started]);
  if(!attached())return;
  observe();progress.hidden=true;
  async function prepareBase(original){
    if(!original||inUse(current(),original.file,original))return;
    const ui=editor()?.ui;
    if(!ui)throw Error('原版还没打开，请稍后试装。');
    say('正在把原作载入临时本体…',false,false,false);
    const blob=await sourceArchive(current(),original);
    const first=Object.create(ui);
    first.ask=question=>{
      const id=original.mapFile?'install-and-switch':'load';
      if(question.choices?.some(c=>c.id===id))return id;
      return ui.ask(question);
    };
    await loadLocalWork(first,[new File([blob],'base.zip',{type:'application/zip'})]);
    const until=Date.now()+20000;
    while(!(editor()?.ui?.bridge===current()&&inUse(current(),original.file,original))){
      if(Date.now()>until)throw Error('原作没有在临时本体启用，请核对原版和板块。');
      await new Promise(resolve=>setTimeout(resolve,90));
    }
    say('原作已就位，请确认载入本次增补。',false,false,false);
  }
  window.readBundle=async(file,source,parts={})=>{
    if(loading||reading)return;
    published=source;contents=parts;loading=true;showRegions=!!parts.mapFile||!!parts.existingBoard||withTerms(parts);
    try{
      if(!current().isOpen())await current().open({offerTour:false});
      await prepareBase(parts.original);
      const ui=editor()?.ui;
      if(!ui)throw Error('本体还在打开，请稍后再试。');
      const trial=Object.create(ui);
      trial.ask=question=>{
        if(!question.choices?.some(c=>['install-and-switch','load'].includes(c.id)))return ui.ask(question);
        const info=question.message.split('\n');
        const identity=info[1]?.split(' · ');
        if(identity?.length>=3)info.splice(1,1,'作者编号　'+identity[0],identity.slice(1).join(' · '));
        return ui.ask({...question,title:'临时试装 · '+(parts.original?'地点增补':parts.mapFile?'独立板块':parts.existingBoard?'已有板块作品':withTerms(parts)?'地点与词条':'地点作品'),
          message:info.join('\n').replace('作品库','临时作品库')+'\n结束试装后清空，个人档保持不变。'});
      };
      await loadLocalWork(trial,[file]);
    }finally{loading=false;}
    observe();await status();
  };
  window.trialSelection=()=>{
    const state=editor()?.ui?.state;
    if(!state||loading||!inUse(current(),published,contents))return null;
    if(state.placeEditor?.active)return state.placeEditor.id;
    return state.page==='region'?(state.regionGroupView||state.browser)?.selectedId:state.page==='map'?state.selectedId:null;
  };
  window.trySentence=async text=>{
    if(loading||reading)throw Error('临时本体正在读取，请稍候。');
    reading=true;
    try{return await previewInstalled(current,context,published,contents,text);}
    finally{reading=false;}
  };
  window.manageBundle=async()=>{
    if(loading||reading)return;
    if(!current().isOpen())await current().open({offerTour:false});
    const ui=editor()?.ui;
    if(!ui)return;
    if(await ui.showPage('settings',{settingsTab:'common'})===false)return;
    const doc=document.querySelector('#living-japan-shell iframe:not([hidden])')?.contentDocument;
    doc?.querySelector('[data-settings-action="choose-local-work"]')?.click();
  };
  port.verification.opened(window);
}
