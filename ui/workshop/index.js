import {boardDetails} from '../../src/board-presentation.js';
// HD-WORKSHOP-DOOR · 仅在本体横版作者模式挂接，关台交还原窗口。
import {interfaceMode} from '../../src/ui-preferences.js';

export function installDesk() {
if (window.huodianStudio || document.getElementById('hd-workshop')) return;
let disposed=false,opening=false;
const styleLink=document.createElement('link');
styleLink.rel='stylesheet';
styleLink.href=new URL('./entry.css',import.meta.url).href;
document.head.append(styleLink);
const $=s=>document.querySelector(s),key='hd-workshop:active',shell=document.createElement('dialog');
shell.id='hd-workshop';
shell.setAttribute('aria-label','活点地图 · 批量制作台');
shell.addEventListener('cancel',e=>{e.preventDefault();if(packSheet)packSheet();});
shell.addEventListener('click',e=>e.stopPropagation());
document.body.append(shell);
const landscape=matchMedia('(orientation:landscape) and (min-width:601px) and (any-pointer:fine)');
let prior,packSheet,managingRegions=false;
// HD-STUDIO-ZIP · 用酒馆的外层页面提供原生下载，保留原工程和试装入口。
function presentPackage({blob,name,title,version,rows,boardName,existingBoardName,clockLabel,counts,termRows,waiting,theme,tryIt,closed,author,authorId,beforeExport,required,editionBoard,source}){
  const frame=shell.querySelector('iframe');
  if(!frame||!shell.open)return;
  packSheet?.();
  const focus=frame.contentDocument?.activeElement;
  const url=URL.createObjectURL(blob);
  const titlePart=Array.from((title||'活点地图').replace(/[<>:"/\\|?*\x00-\x1f]+/g,' ').trim()).slice(0,58).join('');
  const short=name.match(/__([a-z0-9-]+)_v\d+\.zip$/i)?.[1]?.slice(-6);
  name='活点地图_'+(titlePart||'未命名作品')+'_v'+version+(short?'_'+short:'')+'.zip';
  const mask=document.createElement('div');
  mask.className='hd-zip';mask.dataset.theme=theme;
  const bundled=!boardName&&(!!existingBoardName||counts.length>0);
  const edition=existingBoardName?'已有板块作品':'地点与词条';
  const heading=required?'打包地点增补':boardName?'打包独立板块':bundled?'打包'+edition:'打包地点作品';
  mask.innerHTML=`<section role="dialog" aria-modal="true" aria-label="${heading}">
    <header>${heading}<button type="button" aria-label="关闭打包窗口">×</button></header>
    <div class="zipBody"><h3></h3><p class="board"></p><details><summary></summary><ol></ol></details>
      <p class="warning"></p><p class="file"></p><p>${required?'只导出改动的栏位和切片。':boardName?'导出板块、已保存的地点和词条。':bundled?'导出清单中的资料，沿用本体的底图。':'只导出已保存的地点作品。'}参考原文、讨论和模型连接留在制作台。</p>
    </div>
    <footer><span>试装不写个人档，结束即清空</span><button type="button">在临时本体试装</button><a>导出 ZIP</a></footer>
  </section>`;
  const part=s=>mask.querySelector(s);
  part('h3').textContent=title;
  part('.board').textContent=(boardName?boardName+' · 独立板块':(existingBoardName||boardDetails({id:'japan'}).name)+(bundled?' · '+edition:' · 地点补充包'))+' · 第 '+version+' 版 · '+(author||'作者 '+(authorId==='trial'?'旧试作':authorId.slice(-6)));
  if(required||source){
    const ref=required||source,line=document.createElement('p');
    line.textContent=(required?'需要原作':'整套改编自')+'《'+ref.title+'》第 '+ref.version+' 版'+(required?'。试装时会先在临时本体载入原作。':'。载入时与原作择一。');
    part('.board').after(line);
    if(required){
      part('.board').textContent=(editionBoard||boardDetails({id:'japan'}).name)+' · 地点增补 · 第 '+version+' 版 · '+(author||'作者 '+authorId.slice(-6));
      part('footer button').textContent='连同原作试装';
    }
  }
  if(clockLabel){
    const clocks=document.createElement('p');clocks.textContent='历法　'+clockLabel;part('.board').after(clocks);
  }
  const count=k=>rows.filter(r=>r[k]).length;
  const label=bundled?'地点':'';
  const stats=['地点 '+rows.length,label+'介绍 '+count('brief'),label+'常驻正文 '+count('body'),label+'专属切片 '+rows.reduce((n,r)=>n+r.slices,0)];
  stats.push(...counts);
  for(const text of stats){
    const value=document.createElement('span');
    value.textContent=text;
    part('summary').append(value);
  }
  for(const row of rows){const li=document.createElement('li');li.textContent=row.name+(row.slices?'　·　'+row.slices+' 片':'');part('ol').append(li);}
  for(const label of termRows){const li=document.createElement('li');li.textContent=label;part('ol').append(li);}
  if(waiting)part('.warning').textContent='另有 '+waiting+' 项未完成，暂不打包。';
  else part('.warning').remove();
  part('.file').textContent=name+'　'+(blob.size/1024).toFixed(1)+' KB';
  const link=part('a');
  link.href=url;link.download=name;
  let downloading=false;
  link.addEventListener('click',async e=>{
    e.preventDefault();
    if(downloading)return;
    downloading=true;
    try{
      await beforeExport();
      if(!mask.isConnected)return;
      const save=document.createElement('a');
      save.href=url;save.download=name;save.click();
      part('footer span').textContent='已请求下载 · 第 '+version+' 版';
    }catch(err){part('footer span').textContent=err.message||'未能导出，请重新打包。';}
    finally{downloading=false;}
  });
  function done(test=false){
    if(!mask.isConnected)return;
    packSheet=null;frame.inert=false;
    mask.remove();
    URL.revokeObjectURL(url);
    if(focus?.isConnected)focus.focus({preventScroll:true});
    if(test)tryIt();else closed();
  }
  packSheet=()=>done();
  part('header button').onclick=packSheet;
  mask.onclick=e=>{if(e.target===mask)done();};
  part('footer button').onclick=()=>done(true);
  shell.append(mask);frame.inert=true;
  part('header button').focus({preventScroll:true});
}
const originKey=key+':from';
const returnView=()=>JSON.parse(sessionStorage.getItem(originKey)||'{}');
// HD-DESK-RETURN · 刷新恢复制作台时一并打开底下的原地图，普通进出保留原窗口。
function prepareReturn(){
  const bridge=window.LivingJapanBridge;
  const origin=returnView();
  if(bridge.isOpen()||bridge.packages?.required||origin.page!=='map')return;
  Object.assign(bridge.state,origin);
  void bridge.open({offerTour:false});
}
function authorMode(){
  const bridge=window.LivingJapanBridge;
  return Boolean(bridge)&&interfaceMode({bridge})==='author';
}
function available(){
  if(!authorMode()||window.LivingJapanBridge.phoneLayoutOnly)return false;
  if(!landscape.matches||navigator.userAgentData?.mobile)return false;
  if(navigator.maxTouchPoints>0&&Math.min(screen.width,screen.height)<=600)return false;
  const mode=$('#living-japan-shell')?.dataset.layout||window.LivingJapanBridge.store.read()?.extensionUi?.layout||'auto';
  return mode==='auto'||mode==='desktop';
}

async function openDesk(project=''){
  if(disposed||opening||shell.open||managingRegions||!available())return;
  const panel=$('#living-japan-region-pack-panel[open]');
  if(panel){panel.addEventListener('close',sync,{once:true});return;}
  if(!window.huodianStudio){
    opening=true;
    try{
      const {hostAdapter}=await import('./host.mjs');
      if(disposed || !available())return;
      window.huodianStudio=Object.freeze({...hostAdapter(),...controls});
    }catch(error){
      console.error('[活点地图] 制作台未打开',error);
      window.toastr?.error('制作台未能载入，请刷新酒馆后再试。');
      return;
    }finally{opening=false;}
  }
  const restoring=!shell.firstElementChild&&sessionStorage.getItem(key);
  if(!shell.firstElementChild){
    const origin=$('#living-japan-shell iframe[data-layout=desktop]');
    prior=origin?.contentDocument?.activeElement;
    if(!sessionStorage.getItem(key)){
      origin?.contentWindow?.LivingJapanView?.ui?.captureSessionMemory?.();
      const {page,sessionViewMemory}=window.LivingJapanBridge.state;
      sessionStorage.setItem(originKey,JSON.stringify({page,sessionViewMemory}));
    }
    const frame=document.createElement('iframe');
    frame.title='批量制作台';
    frame.src=new URL('./desk.html'+(project?'#'+encodeURIComponent(project):''),import.meta.url).href;
    shell.replaceChildren(frame);
    sessionStorage.setItem(key,project||'lobby');
  }
  shell.dataset.theme=$('#living-japan-shell iframe[data-layout=desktop]')?.contentDocument?.body?.dataset.theme||'day';
  shell.showModal();
  if(restoring)prepareReturn();
}
function placeEntry(frame){
  const doc=frame?.contentDocument;
  if(!doc?.body||frame.dataset.layout!=='desktop')return;
  const enabled=available()&&!frame.hidden&&doc.body.dataset.interfaceMode==='author';
  const enter=()=>{if(!frame.hidden&&doc.body.dataset.interfaceMode==='author')openDesk();};
  for(const group of doc.querySelectorAll('.top7 .tools7 .lj-mode-seg')){
    let button=group.parentElement.querySelector('[data-batch-studio]');
    if(!button&&enabled){
      button=doc.createElement('button');
      button.type='button';button.dataset.batchStudio='';button.textContent='批量制作台';
      button.onclick=enter;group.after(button);
    }
    if(button&&!enabled)button.remove();
  }
  const holder=doc.querySelector('[data-settings-action="choose-local-work"]')?.closest('.lj-work-settings-actions');
  if(!holder)return;
  const existing=holder.querySelector('[data-open-studio]');
  if(!enabled){existing?.remove();return;}
  if(existing)return;
  const btn=doc.createElement('button');
  btn.type='button';btn.textContent='批量制作台';btn.dataset.openStudio='';
  btn.className=holder.querySelector('button')?.className||'lj-button';
  btn.onclick=enter;
  holder.append(btn);
}

function sync(){
  placeEntry($('#living-japan-shell iframe[data-layout=desktop]'));
  if(!available()){
    if(shell.open)shell.close();
    return;
  }
  const last=sessionStorage.getItem(key);
  if(last&&!shell.open)openDesk(last==='lobby'?'':last);
}
const observed=new WeakSet(), observers=new Set();
function watchDaily(frame){
  if(!(frame instanceof HTMLIFrameElement)||frame.parentElement?.id!=='living-japan-shell'||frame.dataset.layout!=='desktop')return;
  const doc=frame.contentDocument;
  if(!doc?.body||observed.has(doc)||!doc.querySelector('.top7 .tools7'))return;
  observed.add(doc);
  const observer=new MutationObserver(sync);
  observer.observe(frame.parentElement,{attributes:true,attributeFilter:['data-layout']});
  observer.observe(frame,{attributes:true,attributeFilter:['hidden']});
  observer.observe(doc.body,{attributes:true,attributeFilter:['data-interface-mode']});
  for(const tools of doc.querySelectorAll('.top7 .tools7'))observer.observe(tools,{childList:true});
  const page=doc.querySelector('#ljSettingsPage');
  if(page)observer.observe(page,{subtree:true,childList:true});
  observers.add(observer);
  frame.contentWindow.addEventListener('pagehide',()=>{observer.disconnect();observers.delete(observer);},{once:true});
  const style=doc.createElement('style');
  style.textContent=`body[data-layout=desktop] .v7 .top7 .tools7 [data-batch-studio]{
  flex:none;white-space:nowrap;height:28px;min-height:28px;padding:0 8px;border:1px solid transparent!important;border-radius:4px;
  font-size:13px;line-height:1.2;font-weight:500;color:var(--on-accent)!important;background:var(--origin)!important
}
body[data-layout=desktop] .top7 [data-batch-studio]:hover{filter:brightness(.92)}
body[data-layout=desktop] .top7 [data-batch-studio]:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
body[data-layout=desktop] .top7 [data-batch-studio][hidden]{display:none!important}`;
  doc.head.append(style);

  sync();
}
const controls={presentPackage,
  async boardSource(){return (await window.LivingJapanReady).editorSources;},
  async downloads(focusId,returnLabel,deskTheme){
    const body=await window.LivingJapanReady;
    managingRegions=true;
    try{
      await new Promise((resolve,reject)=>{
        body.openPackages({manageRegions:true,focusId,returnLabel,deskTheme,onReturn:resolve}).catch(reject);
      });
    }finally{
      managingRegions=false;
      sync();
    }
  },
  theme:()=>shell.dataset.theme,
  mark:id=>sessionStorage.setItem(key,id||'lobby'),
  async close(){
    const origin=returnView(),bridge=window.LivingJapanBridge;
    packSheet?.();sessionStorage.removeItem(key);sessionStorage.removeItem(originKey);
    shell.close();shell.replaceChildren();
    if(bridge&&!bridge.isOpen()){
      if(origin.page)Object.assign(bridge.state,origin);
      await bridge.open({offerTour:false});
    }else if(prior?.isConnected)prior.focus({preventScroll:true});
    prior=null;
  }
};
const onFrame=e=>watchDaily(e.target);
landscape.addEventListener('change',sync);
document.addEventListener('load',onFrame,true);
watchDaily($('#living-japan-shell iframe[data-layout=desktop]'));
const unsubscribe=window.LivingJapanBridge?.interfacePreferences?.subscribe(name=>{if(name==='interfaceMode')sync();});
sync();
return ()=>{
  disposed=true;
  unsubscribe?.();
  landscape.removeEventListener('change',sync);
  document.removeEventListener('load',onFrame,true);
  for(const observer of observers)observer.disconnect();
  packSheet?.();
  shell.remove();
  styleLink.remove();
  if(window.huodianStudio?.close===controls.close)delete window.huodianStudio;
};
}
