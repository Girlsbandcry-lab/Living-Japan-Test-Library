// HD-STUDIO-CHECKOUT · 只在工程里试用。ZIP 载入的确认交给临时本体。
import {btn,esc} from './layout.mjs';
import {host} from './models.mjs';
import {todo,active} from './ledger.mjs';
import {projectClocks} from './calendars.mjs';
import {materialCounts} from './lineage.mjs';
import {isStockBoard} from './materials.mjs';
// HD-STUDIO-TERM-CONTENTS · 折叠清单只列压缩包实际读回的分类和词条。
function materialTitles(file){
  if(!file||!isStockBoard(file.mapId))return [];
  const groups=new Map(file.categories.map(c=>[c.id,[]]));
  for(const f of file.fragments)groups.get(f.categoryId).push(f);
  return file.categories.map(c=>{
    const rows=groups.get(c.id),main=rows.find(f=>!f.sliceLabel);
    const kind=c.layer==='TN'?'环境词条':c.layer==='EV'?'活动词条':main?'分类正文':'点位分类';
    const names=[c.name,main?.title!==c.name&&main?.title].filter(Boolean);
    const slices=rows.map(r=>r.sliceLabel).filter(Boolean);
    return kind+'　'+names.join(' › ')+(slices.length?'　·　切片 '+slices.join('、'):'');
  });
}
const viewText=(text,names)=>{
  if(!text)return '<p class="meta">这句话没有带出资料。</p>';
  const terms=[...new Set(names.filter(Boolean))].sort((a,b)=>b.length-a.length);
  const source=terms.map(t=>t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|');
  if(!source)return esc(text);
  const namesSet=new Set(terms);
  return text.split(new RegExp('('+source+')','g')).map(t=>namesSet.has(t)?'<mark>'+esc(t)+'</mark>':esc(t)).join('');
};
export function exportView({modal,read,places,current,districtFor,ready,closeSheet,reportError,recordRelease}){
  let parcel,activeView,trialKey,trialPlace,previousTest;
  const trials=new Map();
  const assert=async()=>{
    const core=await ready();
    const p=read();
    if(!current())throw Error('另一页已经更新，请从工程簿重新打开。');
    if(active(p))throw Error('先暂停工作或等写手交完这一单。');
    if(core.dirty())throw Error('地点表单里还有未保存的修改，请先保存或返回详情。');
    if(!places().length)throw Error('先在工程里保存一处地点。');
    return core;
  };
  function trialTerms(report){
    const labels=items=>items.map(t=>'<p>'+esc(t.title)+'　<small>'+esc([t.regionName,t.reason].filter(Boolean).join(' · '))+'</small></p>').join('');
    const groups=[['分类正文',['IN','EX']],['环境词条',['TN']],['活动词条',['EV']]];
    return groups.map(([name,layers])=>{
      const ofKind=t=>layers.includes(t.layer);
      const found=report.materials.filter(ofKind),skipped=report.missedMaterials.filter(ofKind);
      return (found.length?'<div class="trialTerms">读到'+name+' · '+found.length+labels(found)+'</div>':'')+
        (skipped.length?'<details class="missedTerms" '+(!found.length&&(!read().existingBoard||skipped.length<=3)?'open':'')+'><summary>未读到的'+name+' · '+skipped.length+'</summary>'+labels(skipped)+'</details>':'');
    }).join('');
  }
  function sliceResult(report){
    const items=report.pieces||[];
    const used=items.filter(r=>r.selected),other=items.filter(r=>!r.selected);
    const show=r=>esc([r.place,r.title].filter(Boolean).join(' › '));
    return (used.length?'<div class="trialTerms">读到专属切片 · '+used.length+used.map(r=>'<p>'+show(r)+'</p>').join('')+'</div>':'')+
      (other.length?'<details class="missedTerms" '+(!used.length?'open':'')+'><summary>未读到的专属切片 · '+other.length+'</summary>'+other.map(r=>'<p>'+show(r)+'　<small>'+esc(r.reason)+'</small></p>').join('')+'</details>':'');
  }
  function trialForm(example,installed){
    return `<form id="trial"><label>${installed?'用已启用的作品试读':'试一句聊天内容'}<textarea name="sentence" rows="2" required>${esc(example)}</textarea></label>
      <div class="labelLine"><span class="meta" id="trialStatus" role="status">${installed?'临时本体只读这一句':'只比较这一句'}，不发进聊天。</span><button class="primary mini">查看效果</button></div></form>
      <div id="trialResult"></div>`;
  }
  // HD-STUDIO-TRIAL-COMPARE · 改字保留旧结果，试读成功才换成新结果。
  function trackTrial(){
    const field=document.querySelector('#trial textarea');
    const hint=document.querySelector('#trialStatus'),initial=hint.textContent;
    const result=document.querySelector('#trialResult');
    field.addEventListener('input',()=>{
      trials.set(trialKey,field.value);
      activeView=null;
      const changed=result.hasChildNodes()&&result.dataset.sentence!==field.value.trim();
      hint.classList.toggle('changed',changed);
      hint.textContent=changed?'句子已改，下方仍是上次结果。':initial;
      const add=result.querySelector('[data-district]');
      if(add)add.disabled=changed;
    });
    result.addEventListener('click',event=>{
      const add=event.target.closest('[data-district]');
      if(!add||add.disabled)return;
      field.value=add.dataset.district+'，'+field.value.trim();
      field.dispatchEvent(new Event('input',{bubbles:true}));
      field.focus();
    });
  }
  function placeNames(rows){
    const byId=new Map(),counts=new Map();
    for(const row of rows){
      byId.set(row.id,row);
      counts.set(row.name,(counts.get(row.name)||0)+1);
    }
    const repeated=row=>counts.get(row.name)>1;
    function path(row){
      const labels=[],seen=new Set();
      for(let at=row;at&&!seen.has(at.id);at=byId.get(at.parentId)){
        seen.add(at.id);
        if(at.name)labels.unshift(at.name);
      }
      const district=districtFor(row);
      if(district&&!labels.includes(district))labels.unshift(district);
      return labels;
    }
    const label=row=>repeated(row)?path(row).join(' › '):row.name;
    return {byId,repeated,path,label};
  }
  function trialExample(selected,installed){
    const rows=places(),owner=read().id,model=placeNames(rows);
    const last=installed&&previousTest?.owner===owner?previousTest:null;
    const pick=model.byId.get(selected)||(installed&&model.byId.get(parcel?.selected))||model.byId.get(last?.place)||rows.find(r=>r.body)||rows[0];
    trialPlace=pick.id;
    trialKey=owner+(installed?'/zip/':'/')+trialPlace;
    const saved=trials.get(trialKey)??(last?.place===trialPlace?last.text:null);
    if(saved!=null)return saved;
    const district=districtFor(pick);
    const name=model.repeated(pick)?model.path(pick).join('的'):(district&&district!==pick.name?district+'的':'')+pick.name;
    return '我来到了'+name+'。';
  }
  const showTrial=async()=>{
    const api=await assert();
    const example=trialExample(api.selected(),false);
    modal('trial',read().existingBoard&&read().materials?.terms?.length?'试用地点和词条':'试用地点',trialForm(example,false),(read().comparison?'':btn('pack','打包','outline'))+btn('close','回到工程','ghost'),'trialCheck');
    trackTrial();
  }
  async function compare(text){
    const api=await assert();
    if(!text.trim())throw Error('请填一句试用的话。');
    const trialText=text.trim();
    const result=document.querySelector('#trialResult'),button=document.querySelector('#trial button');
    const stamp=activeView={};
    const rows=places(),names=rows.map(r=>r.name);
    const frame=document.querySelector('#tryMap');
    const status=document.querySelector('#trialStatus');
    status.classList.remove('changed');
    status.textContent=frame?'正在读取临时本体…':'正在比较这句话的读取结果…';
    button.disabled=true;
    try{
      const installed=frame&&await frame.contentWindow.trySentence(trialText);
      const {before,after,report}=installed?{after:installed.prompt,report:installed}:await api.trial(trialText);
      if(activeView!==stamp||!result.isConnected)return;
      if(read())previousTest={owner:read().id,place:trialPlace,text:trialText};
      const model=placeNames(rows);
      const hit=rows.filter(r=>report.direct.includes(r.id));
      const direct=hit.map(model.label).join('、');
      const named=report.needsRegion?rows.filter(r=>report.missingIds?.includes(r.id)):[];
      const ties=(report.ambiguous||[]).map(id=>model.byId.get(id)).filter(Boolean);
      const similar=hit.length?[]:(ties.length?ties:named).filter(model.repeated);
      const regions=new Set(named.map(districtFor));
      const district=!read().boardName&&regions.size===1&&!similar.length&&[...regions][0];
      const diff=hit.length?'识别到　'+direct:similar.length?'工程里有同名地点':district?'只读这一句时，「'+named.map(r=>r.name).join('、')+'」缺少地区线索。':report.reason;
      const assist=!hit.length&&district&&!trialText.includes(district)?'<button class="mini outline" type="button" data-district="'+esc(district)+'">补上'+esc(district)+'</button>':'';
      const alternatives=similar.length?'<div class="missedTerms">请在试用句里补上所属地区或地点，再查看效果。'+
        rows.filter(row=>similar.some(t=>t.name===row.name)).map(row=>'<p>'+esc(model.label(row))+'</p>').join('')+'</div>':'';
      const used=rows.filter(r=>report.used.includes(r.id));
      const message=used.length?'读到常驻正文　'+used.map(model.label).join('、'):
        report.area?'本体只把这里当作地区线索，未读入地点正文。':
        hit.length&&hit.every(r=>!r.body?.trim())?'这里还没写工程常驻正文。':
        !hit.length&&report.ambiguous?.length?'请在试用句里补上所属地区或地点。':
        installed?'本次未读到地点正文。':after===before?'两次读取的内容相同':'两次读取的内容有变化';
      const detail=!after?'<details><summary>查看读取情况</summary><p>读过 '+report.read+' 条发言。已收录 '+report.names.length+' 处工程正文'+(report.names.length?'　'+esc(report.names.join('、')):'')+'。</p></details>':'';
      const section=(title,content,open)=>`<details ${open?'open':''}><summary>${title} · ${content.length} 字</summary><div class="copy">${viewText(content,names)}</div></details>`;
      const clocks=report.clocks.map(x=>'<p class="meta">'+esc(x.name)+'　·　'+esc(x.calendar)+'</p>').join('');
      const reading=report.reading?.date||report.reading?.clock||report.clocks.length?'<p class="meta">本次试读　'+
        esc(report.reading?.date||'未读到日期')+' · '+esc(report.reading?.clock||'未读到时刻')+'</p>':'';
      result.innerHTML=`<div class="trialVerdict${!hit.length&&!report.area?' missed':''}">${esc(diff)}${assist}</div>`+(alternatives||'<p class="meta">'+esc(message)+'</p>')+
        reading+clocks+sliceResult(report)+trialTerms(report)+detail+section(installed?'临时本体实际读入':'试用本工程',after,true)+(installed?'':section(read().amends?'只启用原作':'未载入工程',before,false));
      result.dataset.sentence=trialText;
      result.scrollTop=0;
      status.textContent=frame?'临时本体只读这一句，不发进聊天。':'只比较这一句，不发进聊天。';
    }catch(error){
      if(activeView===stamp&&result.isConnected){
        status.classList.add('changed');
        status.textContent=error.message+(result.hasChildNodes()?' 下方仍是上次结果。':'');
      }
    }
    finally{button.disabled=false;}
  }
  async function packagePage(){
    const core=await assert();
    const p=read();
    if(p.comparison)throw Error('这是本机对照。要发布下一版，请打开原工程或从作品 ZIP 新建改编。');
    const output=await core.pack();
    if(read().id!==p.id||read().version!==p.version)throw Error('工程刚有变化，请重新打包。');
    parcel={...output,owner:p.id,version:p.version,selected:core.selected()};
    showPackage();
  }
  function showPackage(){
    const {file,name,blob}=parcel;
    closeSheet();activeView=null;
    const model=placeNames(places()),clock=projectClocks(read());
    const calendars=[...new Set(file.places.map(r=>clock(r.id).label))];
    const clockLabel=calendars.some(label=>label!=='公历')?calendars.join('、'):'';
    host.presentPackage({
      clockLabel,
      blob,name,title:file.title,version:file.version,waiting:todo(read()).length,
      boardName:parcel.mapFile?.mapName,existingBoardName:read().existingBoard?read().boardName:'',
      required:read().amends?.file,editionBoard:read().boardName,source:file.basedOn,
      counts:materialCounts(parcel.materialsFile),termRows:materialTitles(parcel.materialsFile),
      theme:document.documentElement.dataset.theme,
      rows:file.places.map(r=>({name:model.label(model.byId.get(r.id)||r)||r.id,brief:!!r.summary?.trim(),body:!!r.body?.trim(),slices:r.exclusiveEntries?.length||0})),
      author:read().authorName,authorId:file.authorId,
      async beforeExport(){
        checkCurrent();
        await recordRelease(parcel);
        parcel.version=read().version;
      },
      tryIt(){try{tryZip();}catch(e){reportError(e);}},
      closed(){parcel=null;}
    });
  }
  function checkCurrent(){
    if(!parcel||read().id!==parcel.owner||read().version!==parcel.version||!current())throw Error('工程刚有变化，请重新打包。');
  }
  function tryZip(){
    checkCurrent();
    for(const key of trials.keys())if(key.startsWith(read().id+'/zip/'))trials.delete(key);
    modal('testLoad','临时本体试装',`<iframe id="tryMap" title="试装作品"></iframe><section class="trialCheck" id="tryRead" hidden></section>`,
      `<span class="meta" id="tryState" role="status">正在打开临时本体…</span>${btn('readLoaded','试读一句','outline mini','','hidden')}${btn('again','载入本包','outline mini','','disabled')}${btn('backToZip','结束试装','primary mini')}`,'tryLoad');
    const frame=document.querySelector('#tryMap');
    frame.src='./work.html?verify#'+parcel.owner;
  }
  function readLoaded(){
    const slot=document.querySelector('#tryRead');
    const frame=document.querySelector('#tryMap');
    const open=slot.hidden;
    document.querySelector('[data-do=readLoaded]').textContent=open?'回到临时本体':'试读一句';
    document.querySelector('[data-do=chooseInTrial]').hidden=open;
    if(!open){
      slot.hidden=true;frame.inert=false;activeView=null;
      return;
    }
    const example=trialExample(frame.contentWindow.trialSelection?.(),true);
    slot.innerHTML=trialForm(example,true);
    slot.hidden=false;frame.inert=true;
    trackTrial();
    slot.querySelector('textarea').focus();slot.scrollTop=0;
  }
  function report(text,available=false,installed=false,enabled=false){
    const check=document.querySelector('[data-do=readLoaded]');
    if(check)check.hidden=!enabled;
    const status=document.querySelector('#tryState');
    if(status)status.textContent=text;
    const b=document.querySelector('[data-do=again],[data-do=chooseInTrial]');
    if(b){b.disabled=!available;b.textContent=installed?'选择作品':'载入本包';b.dataset.do=installed?'chooseInTrial':'again';}
  }
  const load=async()=>{
    const frame=document.querySelector('#tryMap');
    if(!frame?.contentWindow?.readBundle)return;
    const checked=parcel;
    report(read().amends?'临时本体会先读原作，再请你确认启用增补。':checked.mapFile?'要直接试读，请选「载入并切换到此板块」。':'要直接试读，请选「载入并启用」。');
    try{
      const original=read().amends;
      await frame.contentWindow.readBundle(new File([checked.blob],checked.name,{type:'application/zip'}),checked.file,{
        mapFile:original?.mapFile||checked.mapFile,materialsFile:original?.materialsFile||checked.materialsFile,
        existingBoard:read().existingBoard,
        original,reportFile:original?{...checked.file,places:places()}:checked.file
      });
    }catch(e){if(frame.isConnected)report('未能载入。'+e.message,true);}
  };
  const bridge={
    opened(win){if(document.querySelector('#tryMap')?.contentWindow===win)void load();},
    report(win,text,enabled,stored,active){if(document.querySelector('#tryMap')?.contentWindow===win)report(text,enabled,stored,active);}
  };
  const actions={readLoaded,trial:showTrial,pack:packagePage,chooseInTrial:()=>document.querySelector('#tryMap')?.contentWindow?.manageBundle?.(),tryZip,backToZip:showPackage,again:()=>{void load();}};
  return {actions,bridge,compare,suspend(){activeView=null;parcel=null;}};
}
