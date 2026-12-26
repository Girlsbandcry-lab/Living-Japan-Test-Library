import {boardDetails} from '../../src/board-presentation.js';
// HD-STUDIO-CREDITS · 作者身份只管署名和续更。所有原件都以新工程打开。
import {btn,esc} from './layout.mjs';
import {active,log} from './ledger.mjs';
import {draftOf} from './calendars.mjs';
import {localAuthor,storeAuthor,workKey,workIdentity} from './identity.mjs';
import {readEdition,comparisonOf,fromEdition,materialCounts} from './lineage.mjs';
import {BOARD_DEFINITIONS} from '../../src/boards.js';
const element=s=>document.querySelector(s);
const code=value=>'<span class="workNumber">'+esc(value)+'</span>';
const sourceText=ref=>'《'+esc(ref.title)+'》第 '+ref.version+' 版';
const row=(label,html)=>'<dt>'+label+'</dt><dd>'+html+'</dd>';
const profileText=author=>author?(author.name||'未署名')+' · '+author.id.slice(-6):'还没有作者号';
export function workDetails(p){
  if(!p)return '';
  const file=draftOf(p),{authorId,workId}=workIdentity(p),base=p.amends?.file;
  if(!file)return '';
  const stage=p.comparison?'本机对照':base?'地点增补':file.basedOn?'整套改编':p.continuedFrom?'原作者续更':authorId==='trial'?'旧试作':'原创';
  const upstream=base||file.basedOn;
  const version=p.comparison?'只供本机使用':p.issued?'最近导出第 '+p.issued.version+' 版':authorId==='trial'?'旧版未留导出记录':'尚未导出';
  const numbered=file.places.map(t=>'<li>'+esc(t.name||'原地点')+' '+code(t.id)+(t.exclusiveEntries||[]).map(x=>'<small>专属 · '+esc(x.title)+' '+code(x.id)+'</small>').join('')+'</li>').join('');
  return '<details class="workCredits"><summary>作者与来源　'+esc(p.authorName||stage)+' · '+esc(version)+'</summary><dl>'+
    row('本机工程号',code(p.id))+row('作者号',code(authorId))+row('作品号',code(workId))+row('所属板块',esc(boardDetails(p).name)+' '+code(p.mapId))+
    row('作品关系',stage+(p.comparison?' · 来自《'+esc(p.comparison.title)+'》':''))+
    (upstream?row(base?'需要原版':'改编自',sourceText(upstream)+' '+code(workKey(upstream))):'')+
    (p.continuedFrom?row('续写自',sourceText(p.continuedFrom)):'')+
    row('整套来源',code(base?workKey(p):file.lineageId||workKey(p)))+
    (p.termsAncestry?.lineageId?row('词条来源',code(p.termsAncestry.lineageId)):'')+
    '</dl>'+(numbered?'<details><summary>地点和专属切片的编号</summary><ol>'+numbered+'</ol></details>':'')+'</details>';
}
export function bookActions(p){
  return '<div class="workActions">'+btn('creator','作者身份','bare mini')+
    (p?btn('makeCopy','另存对照','bare mini'):'')+btn('openEdition','从作品 ZIP 新建','outline mini')+
    '<input type="file" id="editionFile" hidden accept=".zip,application/zip"></div>';
}
export function authorActions({read,db,modal,projects,japan,openBoard,resolveBoard,openProject,revise,ready,toast}){
  let source,restore;
  const activeDraft=()=>{
    const p=read();
    if(p&&(active(p)||p.notes.some(n=>n.pending)||ready()?.dirty()))throw Error('请先保存手头的修改，并等本轮讨论或收稿结束。');
    return p;
  };
  function creator(){
    const owner=localAuthor(),p=read();
    const match=p&&owner?.id===workIdentity(p).authorId;
    const info=owner?'<dl>'+row('本机作者号',code(owner.id))+'</dl>':'<p>新建工程时会自动生成作者号。</p>';
    const form=owner?'<form id="creditForm"><label>作者署名<input name="authorName" value="'+esc(owner.name)+'" placeholder="可留空"></label>'+
      (match&&!p.comparison?'<label class="check"><input type="checkbox" name="here" checked>这份工程也用这个署名</label>':'')+'</form>':'';
    const controls='<div class="workActions">'+(owner?btn('saveIdentity','备份作者身份','outline mini'):'')+
      btn('pickIdentity','恢复作者身份','bare mini')+'<input type="file" id="identityFile" hidden accept=".json,application/json"></div>';
    modal('creator','作者身份',info+form+controls+'<p class="meta">署名可以修改。换设备续更时，先恢复身份，再打开原作 ZIP。身份文件只含作者号和署名。</p>'+workDetails(p),
      btn('projects','回到工程簿','ghost')+(owner?'<button class="primary" form="creditForm">保存署名</button>':''),'authorSheet');
  }
  function saveIdentity(){
    const owner=localAuthor();
    if(!owner)throw Error('还没有本机作者号。');
    const name=document.querySelector('#creditForm [name=authorName]');
    if(name&&name.value.trim()!==owner.name)throw Error('署名刚改过。请先保存署名，再备份作者身份。');
    const a=document.createElement('a');
    const blob=new Blob([JSON.stringify({format:'huodian-author',version:1,id:owner.id,name:owner.name})],{type:'application/json'});
    const url=URL.createObjectURL(blob);a.href=url;a.download='活点地图_作者身份_'+owner.id.slice(-6)+'.json';
    a.click();setTimeout(()=>URL.revokeObjectURL(url),1200);
    toast('已请求下载当前保存的作者身份');
  }
  async function loadIdentity(file){
    if(!file)return;
    let item;
    try{item=JSON.parse((await file.text()).replace(/^\uFEFF/,''));}catch{}
    if(item?.format!=='huodian-author'||item.version!==1||typeof item.name!=='string'||!/^[0-9a-f]{32}$/.test(item.id))throw Error('请选择制作台备份的作者身份文件。');
    restore={id:item.id,name:item.name};
    modal('restore','核对作者身份','<dl>'+row('当前身份',esc(profileText(localAuthor())))+row('恢复为',esc(profileText(restore)))+row('恢复的作者号',code(restore.id))+'</dl><p>新工程会用这个作者号，已有工程的作者号不变。</p>',
      btn('creator','取消','ghost')+btn('confirmIdentity','恢复此身份','primary'),'authorSheet');
  }
  async function saveProfile(data){
    const owner=localAuthor();
    if(!owner)throw Error('请重新打开作者身份页。');
    const name=data.authorName.trim();
    if(data.here&&read()&&workIdentity(read()).authorId===owner.id)
      await revise(n=>{n.authorName=name;log(n,'已修改作品署名');});
    storeAuthor({...owner,name});await projects();toast('已保存署名');
  }
  function makeCopy(){
    const p=activeDraft();
    if(!p)throw Error('请先打开需要另存的工程。');
    modal('copyProject','另存对照','<form id="copyProject"><label>本机对照名称<input name="title" value="'+esc(p.title+' · 对照')+'"></label></form>'+
      '<p class="meta">保留当前地点、资料、讨论和进度。可以独立修改和试用。对照副本不占用原作的下一版，不能直接发布。</p>',
      btn('projects','取消','ghost')+'<button class="primary" form="copyProject">另存并打开</button>','narrow');
  }
  async function saveCopy(data){
    const p=activeDraft();
    await db().refresh();
    if(db().read(p.id)?.version!==p.version)throw Error('工程刚有更新，请重新打开。');
    const next=comparisonOf(p,db().list(),data.title);
    await db().write(next);await openProject(next.id);toast('已打开本机对照，原工程保留');
  }
  function renderOptions(){
    const {file,mapFile,materialsFile}=source;
    const same=db().list().find(x=>!x.comparison&&workKey(x)===workKey(file));
    const own=file.authorId===localAuthor()?.id&&file.authorId!=='trial';
    const name=mapFile?.mapName||boardDetails(BOARD_DEFINITIONS.find(row=>row.id===file.mapId)).name||file.mapId;
    const sourceName=sourceText(file)+' · '+esc(name);
    const counts=[file.places.length+' 处地点',file.places.reduce((n,t)=>n+(t.exclusiveEntries?.length||0),0)+' 张专属切片',
      ...(mapFile&&materialsFile?[materialsFile.fragments.length+' 条环境词条']:materialCounts(materialsFile))].join(' · ');
    const choice=(id,label,desc)=>btn('takeEdition','<strong>'+label+'</strong><span>'+desc+'</span>','editionChoice',id);
    modal('startEdition','从作品 ZIP 新建','<h3>'+sourceName+'</h3><p class="meta">'+counts+'</p><dl>'+row('作品编号',code(workKey(file)))+
       row('整套来源',code(file.lineageId||workKey(file)))+'</dl>'+
       (same?btn('open','打开本机原工程 · '+esc(same.title),'outline mini',same.id):own?
       choice('iterate','原作者续更','沿用作品编号，从第 '+(file.version+1)+' 版续写。'):'')+
       choice('derive','整套改编','保留原地点和切片编号。作为同一套作品的新分支，载入时与原作择一。')+
       choice('patch','只增补已有地点','只导出改动的栏位和增改的切片，使用时需要原作第 '+file.version+' 版。'),
       btn('projects','返回工程簿','outline'),'authorSheet');
  }
  async function openZip(file){
    if(!file)return;
    activeDraft();await db().refresh();
    source=await readEdition(file);
    if(element('#editionFile'))renderOptions();
  }
  async function takeEdition(action){
    activeDraft();await db().refresh();
    const title=source.file.title+(action==='patch'?' · 增补':' · 改编');
    const next=await fromEdition(source,action,title,{japan,openBoard,resolveBoard,list:db().list()});
    await db().write(next);source=null;await openProject(next.id);toast('已建立工程，原作品包保留');
  }
  return {buttons:{creator,saveIdentity,makeCopy,takeEdition,confirmIdentity(){storeAuthor(restore);restore=null;creator();toast('已恢复作者身份');},
    pickIdentity(){const input=element('#identityFile');input.value='';input.click();},
    openEdition(){activeDraft();const input=element('#editionFile');input.value='';input.click();}},
    forms:{copyProject:saveCopy,creditForm:saveProfile},inputs:{identityFile:loadIdentity,editionFile:openZip}};
}
