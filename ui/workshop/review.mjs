// HD-STUDIO-REVIEW · 从讨论到派发共用这张工作单。写入去向、随单原文与发送预览都取自勾选结果。
import {opLabels,workLabel,isSlice,placeNameNotice,newJob,checkAssignment,proposalType,pathOf,todo,log,accompanies,packet,itemDetails,authorRequest,reviseFields,updateOrder} from './ledger.mjs';
import {esc,btn,opt,paths,sourceName} from './layout.mjs';
import {textPreview} from './delivery.mjs';
import {termFields,mountTermFields} from './term-controls.mjs';
import {checkTerm} from './materials.mjs';
import {termPlan,isTerm,termWriters,termTitle,termLocation,termRole,jobScope} from './term-work.mjs';
import {writerRoutes,modesFor} from './writer-routes.mjs';
const labels={pass:'路过 · 只补介绍',regular:'常去',main:'主舞台'};
const getPlace=(env,p,id)=>env.current(p).find(r=>r.id===id);
const optionList=(obj,value)=>Object.entries(obj).map(([id,t])=>opt(id,t,value)).join('');
const short=(id,peers)=>peers.length>1?' · '+id.split('/').at(-1).slice(-6):'';
const parseWords=value=>[...new Set(value.split(/[、,，；;\n]/).map(x=>x.trim()).filter(Boolean))];
const {place:placeLabel,...amendOps}=opLabels;
const allowedOps=op=>termRole(op)||Object.hasOwn(opLabels,op);
function draftRow(env,p,job,index,editing){
  const op=job.op||'place';
  const targetId=job.targetId||'';
  const row={...structuredClone(job),op,targetId,index,include:true,keywords:[...job.keywords||[]],conditions:structuredClone(job.conditions||{}),
    key:editing?job.id:crypto.randomUUID(),hint:job.hint||job.kind||'',level:job.level||'regular',open:false};
  const refs=p.refs.filter(r=>r.selected&&r.scope!=='all');
  row.options=editing?refs.filter(r=>accompanies(r.scope,job.id)).map(r=>r.id):[...new Set(job.refs||[])].filter(id=>refs.some(r=>r.id===id));
  row.attached=editing?[...row.options]:[];
  if(!editing&&op==='place'){
    const exists=p.boardName&&row.parentId===null||getPlace(env,p,row.parentId)||env.basePlace(row.parentId);
    if(!exists){row.parentId='';row.include=false;}
  }
  if(p.amends&&op==='place'||!allowedOps(op)||op!=='place'&&!isTerm(row)&&!getPlace(env,p,targetId))row.include=false;
  return row;
}
export function prepareReview(env,p,key,editing=false){
  const item=editing?todo(p).find(j=>j.id===key):p.notes.find(n=>n.id===key);
  if(!item||!editing&&item.queued)throw Error('这份清单已处理，请重新打开。');
  const rows=(editing?[item]:item.jobs).map((j,i)=>draftRow(env,p,j,i,editing)).filter(r=>!item.added?.includes(r.index));
  const state={owner:p.id,key,editing,rows,orderId:editing?item.orderId:crypto.randomUUID(),instruction:authorRequest((editing?item.request:item.instruction)??p.instruction)};
  if(!editing){
    const seen=new Set();
    for(const row of rows){
      const why=duplicate(env,p,row,seen);
      if(why&&row.op!=='place'){row.include=false;row.warning=why;}
      seen.add(sameKey(row));
    }
  }
  return state;
}
const sameKey=r=>isTerm(r)?JSON.stringify([r.op,...(r.term.id?[r.term.id]:
  r.op==='category'?[jobScope(r.term),r.term.layer]:
  [jobScope(r.term),termTitle(r.term),r.term.regionId,r.term.schedule,r.term.leadOnly,r.term.startTime,r.term.endTime,r.term.weatherTypes,r.term.keywords])]):JSON.stringify([r.op||'place',r.op==='editSlice'?r.sliceId:r.op==='edit'?r.targetId:r.op==='slice'?r.targetId:r.parentId,
  ['edit','editSlice'].includes(r.op)?'':r.name.trim()]);
function duplicate(env,p,r,seen){
  if(r.op==='place')return placeNameNotice(env,p,r.parentId,[r.name],{omit:r.key,repeated:seen.has(sameKey(r))});
  const location=getPlace(env,p,r.targetId);
  if(seen.has(sameKey(r))||todo(p).some(j=>j.id!==r.key&&sameKey(j)===sameKey(r)))return '清单中已有同一项';
  if(isTerm(r)&&!r.term.id&&p.materials?.terms.some(t=>t.kind===r.op&&sameKey({op:t.kind,term:{...t,id:''}})===sameKey(r)))return '这里已有同名同条件的词条';
  if(r.op==='slice'&&location?.exclusiveEntries?.some(s=>s.title===r.name.trim()))return '这里已有同名切片';
  return '';
}
function workRow(env,p,r,s){
  if(isTerm(r))return newJob({id:r.key,op:r.op,name:termTitle(r.term),term:structuredClone(r.term),
    parentLabel:termLocation(p,r.term).join(' / '),brief:r.brief?.trim()||'',basis:r.basis?.trim()||'',lengthBrief:r.lengthBrief?.trim()||'',
    adviceId:s.editing?r.adviceId:s.direct?'':s.key,adviceIndex:s.editing?r.adviceIndex:r.index,
    orderId:s.orderId,request:s.instruction.trim()});
  const piece=isSlice(r),loc=getPlace(env,p,r.targetId);
  const parentId=piece?r.targetId:r.op==='edit'?loc?.parentId??null:r.parentId;
  const prior=s.editing?p.jobs.find(j=>j.id===r.key):null;
  const type=r.op!=='place'?{}:r.typeMode==='manual'?{typeId:r.typeId||'',typeMode:'manual'}:
    proposalType(env,p,r.rematch?null:prior,r);
  return newJob({id:r.key,op:r.op,name:r.name.trim(),level:piece?'regular':r.level,
    parentId,parentLabel:pathOf(env,p,parentId).join(' / '),
    targetId:r.op==='place'?'':r.targetId,sliceId:r.op==='editSlice'?r.sliceId:'',
    ...type,hint:r.op==='place'&&r.typeMode!=='manual'&&(!prior||prior.name===r.name.trim())?r.hint:'',keywords:piece?[...r.keywords]:[],conditions:piece?structuredClone(r.conditions):{},
    brief:r.brief?.trim()||'',basis:r.basis?.trim()||'',lengthBrief:r.lengthBrief?.trim()||'',
    adviceId:s.editing?r.adviceId:s.key,adviceIndex:s.editing?r.adviceIndex:r.index,
    orderId:s.orderId,request:s.instruction.trim(),summary:r.summary||'',body:r.body||''});
}
function reviewedTerms(p,s){
  const rows=s.rows.filter(r=>r.include);
  if(s.editing)rows.push(...todo(p).filter(j=>j.id!==s.key&&!j.held&&j.orderId===s.orderId));
  return termPlan(p,rows);
}
export function applyReview(env,n,s,preview=false){
  const rows=s.rows.filter(r=>r.include);
  if(!rows.length)throw Error('请勾选本次要做的项目。');
  if(n.id!==s.owner)throw Error('请回到原工程核对。');
  const source=s.direct?{jobs:s.rows}:s.editing?todo(n).find(j=>j.id===s.key):n.notes.find(t=>t.id===s.key);
  if(!source||source.queued)throw Error('这份清单已经处理。');
  const jobs=[],seen=new Set(),plan=reviewedTerms(n,s);
  for(const r of rows){
    const job=workRow(env,n,isTerm(r)?{...r,term:checkTerm(plan.view,plan.inherit(r.term))}:r,s);
    const prior=s.editing?source:s.direct?undefined:source.jobs[r.index];
    const before=authorRequest((s.editing?source.request:source.instruction)??n.instruction);
    const changed=['request','brief','basis','lengthBrief'].filter(key=>
      (key==='request'?before:prior?.[key]||'')!==job[key]);
    if(prior?.revisions)job.revisions=prior.revisions;
    const recent=r.recent||[];
    reviseFields(job,[...changed.filter(k=>!recent.includes(k)),...recent.filter(k=>changed.includes(k))]);
    const why=duplicate(env,n,r,seen);
    if(why&&(['edit','editSlice'].includes(r.op)&&!preview||isTerm(r)&&(r.term.id||r.op==='category')))throw Error('「'+r.name+'」已在待做清单里，请修改原单。');
    if(!preview&&why&&r.op!=='place'&&s.approved!==JSON.stringify(rows.map(sameKey))){
      s.approved=JSON.stringify(rows.map(sameKey));
      throw Error('「'+r.name+'」'+why+'。若要分别保留，请再确认一次。');
    }
    seen.add(sameKey(r));
    if(s.editing){
      if(source.version!==r.version)throw Error('这项已变化，请重新打开。');
      Object.assign(source,job,{version:source.version+1});
      updateOrder(n,source.orderId,job.request);
    }else{
      if(source.added?.includes(r.index))throw Error('此项已存入工程。');
      (source.added??=[]).push(r.index);
      n.jobs.push(job);
    }
    jobs.push(job);
    for(const id of r.options){
      const ref=n.refs.find(x=>x.id===id);
      if(!ref?.selected&&r.attached.includes(id))throw Error('这条原文已变更，请重新核对。');
      if(!ref||ref.scope==='all')continue;
      const ids=new Set((ref.scope||'').split(' ').filter(x=>x&&x!=='lead'));
      if(r.attached.includes(id))ids.add(job.id);else ids.delete(job.id);
      ref.scope=[...ids].join(' ')||'lead';
    }
  }
  checkAssignment(env,n,jobs,plan);
  if(s.editing&&jobs[0].op==='event'&&jobs[0].term.id&&!jobs[0].term.baseId){
    for(const job of todo(n)){
      if(!job.held&&job.op==='event'&&job.orderId===s.orderId&&job.term.baseId===jobs[0].term.id)
        job.term=checkTerm(plan.view,plan.inherit(job.term));
    }
  }
  if(!s.editing)source.queued=source.added.length===source.jobs.length;
  if(!preview)log(n,(s.editing?'已调整':'已核对')+'工作单 · '+jobs.length+' 项');
  return jobs;
}

export function reviewPanel({project,context,modal,mode,previewOrder,orderNote}){
  const snapshots=new Map();
  let s,config,profile,signatureOf;
  const root=()=>document.querySelector('#adoptJobs');
  const rs=i=>s.rows.find(r=>r.index===Number(i));
  function controls(group){
    return [['all','全选'],['invert','反选'],['none','取消勾选']].map(([type,label])=>btn('reviewBulk',label,'bare mini',group+' '+type)).join('');
  }
  function renderRow(r){
    const p=project(),env=context(),rows=env.current(p),piece=isSlice(r);
    const target=rows.find(t=>t.id===r.targetId);
    const selector=isTerm(r)?'':r.op==='place'?paths(env,p,r.parentId):
      opt('',rows.length?'请选择工程地点':'尚无工程地点',r.targetId)+rows.map(t=>{
        const title=pathOf(env,p,t.id).slice(-3).join(' / ');
        return opt(t.id,title+short(t.id,rows.filter(x=>x.name===t.name)),r.targetId);
      }).join('');
    const pieces=target?.exclusiveEntries||[];
    const notes=r.options.map(id=>p.refs.find(x=>x.id===id&&x.selected)).filter(Boolean);
    const label=r.op==='place'?'所属地区或地点':r.op==='edit'?'补写哪一处':'所属地点';
    const makeName=()=>'<input name="name" aria-label="'+(piece?'片名':'表面名')+'" placeholder="'+(piece?'片名':'表面名')+'" value="'+esc(r.name)+'" '+(['edit','editSlice'].includes(r.op)?'readonly':'')+'>';
    const checkbox=s.editing?'':'<input type="checkbox" name="include" aria-label="派发 '+esc(r.name)+'" '+(r.include?'checked':'')+'>';
    const detail='<label>写作要点<textarea name="brief" rows="2" placeholder="只适用于这一项">'+esc(r.brief)+'</textarea></label>'+
      '<label>沿用的设定<textarea name="basis" rows="2" placeholder="本项可直接采用的事实">'+esc(r.basis)+'</textarea></label>'+
      '<label>篇幅<input name="lengthBrief" value="'+esc(r.lengthBrief)+'" placeholder="按本项需要填写，可留空"></label>';
    const category=r.op==='place'&&p.existingBoard&&env.types.length?
      '<select name="typeId" aria-label="点位分类">'+opt('@auto','按名称匹配',r.typeMode==='manual'?r.typeId:'@auto')+
      opt('','未分类',r.typeMode==='manual'?r.typeId:null)+env.types.map(t=>opt(t.id,t.pathNames.join(' / '),r.typeMode==='manual'?r.typeId:null)).join('')+'</select>':'';
    const triggers=piece?'<div class="rvTrigger"><label>场内词<input name="keywords" value="'+esc(r.keywords.join('、'))+'" placeholder="多个词用顿号隔开"></label>'+
      '<label>开始<input name="startTime" type="time" value="'+esc(r.conditions.startTime)+'"></label><label>结束<input name="endTime" type="time" value="'+esc(r.conditions.endTime)+'"></label>'+
      btn('clearLimits','清除条件','bare mini',String(r.index),Object.keys(r.conditions).length?'':'hidden')+'</div>':'';
    const choices=notes.map(t=>'<div class="rvDoc"><input type="checkbox" name="attach" value="'+esc(t.id)+'" aria-label="随单附上 '+esc(sourceName(t,p.refs))+'" '+(r.attached.includes(t.id)?'checked':'')+'>'+textPreview(t)+'</div>').join('');
    const heading=isTerm(r)?'<div class="rvLine">'+checkbox+'<strong>'+esc(workLabel(r))+'</strong><b data-term-heading>'+esc(termTitle(r.term))+'</b></div>'+
      '<details class="rvScope" '+(s.rows.length===1?'open':'')+'><summary>'+(r.op==='category'?'修改分类与地区':'修改归属与条件')+'</summary><div class="termControls">'+termFields(p,r.term)+'</div></details>':
      '<div class="rvLine">'+checkbox+
      (s.editing?'<strong>'+esc(workLabel(r))+'</strong>':'<select aria-label="工作类型" name="op">'+optionList(p.amends?amendOps:opLabels,r.op)+'</select>')+
      makeName()+'<label class="rvTo"><span>'+label+'</span><select name="'+(r.op==='place'?'parentId':'targetId')+'">'+selector+'</select></label>'+
      (!piece?'<select name="level" aria-label="写法">'+optionList(labels,r.level)+'</select>':'')+'</div>'+
      (r.op==='editSlice'?'<label class="rvOriginal">原切片<select name="sliceId">'+opt('',pieces.length?'请选择原切片':'此处还没有切片',r.sliceId)+pieces.map(t=>opt(t.id,t.title+short(t.id,pieces.filter(x=>x.title===t.title))+' · '+t.body.slice(0,24),r.sliceId)).join('')+'</select></label>':'');
    return heading+'<div class="rvDestination">'+category+'<div class="rvFacts"></div></div>'+triggers+
      '<details class="rvSpec" '+(r.open?'open':'')+'><summary>写作要点与依据'+(r.brief||r.basis?' · 已填':'')+(r.lengthBrief?' · '+esc(r.lengthBrief):'')+'</summary>'+detail+'</details>'+
      (choices?'<div class="rvAttachments"><span class="rvDocTitle"></span>'+choices+'</div>':'');
  }
  function paint(){
    const node=root();if(!node)return;
    const p=project(),env=context();
    const selected=s.rows.filter(r=>r.include),count=selected.length;
    const signature=[...new Set(selected.map(r=>isTerm(r)?r.op:'write'))].join('|');
    if(!config||signatureOf!==signature){
      const next=writerRoutes(selected);
      const picker=document.querySelector('#reviewMode');
      const key=JSON.stringify(Object.entries(next.writers).map(([role,v])=>[role,v.mode]));
      if(s.setting!==key){
        s.mode=signature==='write'&&mode()!=='separate'?mode():next.mode;
        s.setting=key;
      }
      signatureOf=signature;config=next;profile=config.profile;
      if(picker)picker.innerHTML=optionList(modesFor(config),s.mode);
      const button=document.querySelector('.rvProfile button');
      if(button)button.title=button.textContent=config.label||'选择写手';
    }
    const seen=new Set();
    const plan=reviewedTerms(p,s);
    let docs=0,total=0;
    for(const elem of node.querySelectorAll('section[data-number]')){
      const r=rs(elem.dataset.number);
      elem.classList.toggle('omitted',!r.include);
      const attached=elem.querySelectorAll('[name=attach]');
      for(const box of attached)box.disabled=!r.include;
      if(r.include){total+=attached.length;docs+=r.attached.length;}
      const clear=elem.querySelector('[data-do=clearLimits]');if(clear)clear.hidden=!Object.keys(r.conditions).length;
      const mark=elem.querySelector('.rvDocTitle');
      if(mark)mark.textContent='另附原文　'+r.attached.length+' / '+attached.length;
      const dest=elem.querySelector('.rvFacts');
      if(r.op==='event'&&r.term.baseId){
        const host=elem.querySelector('.termControls'),days=String(plan.inherit(r.term).leadDays??'');
        if(host&&host.dataset.days!==days){
          const timing=host.querySelector('.tcTiming')?.open;
          host.innerHTML=termFields(plan.view,r.term);
          if(timing)host.querySelector('.tcTiming').open=true;
          mountTermFields(host,plan.view,r.term,t=>{r.term=t;r.name=termTitle(t);paint();});
          host.dataset.days=days;
        }
      }
      const j=workRow(env,p,r,s),info=itemDetails(env,plan.view,j);
      const warn=duplicate(env,p,r,seen);
      if(r.include)seen.add(sameKey(r));
      const where=info.path.slice(-2).join(' / ')||'未选择位置';
      const clock=info.realm.split('　')[0];
      if(isTerm(j)){
        elem.querySelector('[data-term-heading]').textContent=j.name||'待填写';
        const include=elem.querySelector('[name=include]');if(include)include.setAttribute('aria-label','派发 '+j.name);
      }
      const parts=isTerm(j)?[info.action+' · '+info.path.slice(2).join(' / '),info.conditionLabel,
        j.op!=='category'&&info.keywords?.length?'激活词 '+info.keywords.join('、'):'',
        info.placeNames.length?'归入 '+info.placeNames.join('、'):'',clock,warn]:[isSlice(j)?'只写入「'+(info.path.at(-1)||'未选地点')+'」的专属切片':info.wanted.join('、')||'这处已写齐',
        isSlice(j)?info.conditionLabel||(!r.keywords.length?'未设场内词和条件':''):r.op==='place'&&r.typeMode==='manual'&&p.existingBoard&&env.types.length?'':info.kind,clock,warn];
      dest.innerHTML=parts.filter(Boolean).map(v=>'<span class="'+(v===warn||v.startsWith('未设')?'rvWarn':'')+'" title="'+esc(where)+'">'+esc(v)+'</span>').join('');
    }
    const totalEl=node.querySelector('#rvCount');totalEl.textContent='本单 '+count+' / '+s.rows.length;
    const meta=node.querySelector('#rvDocCount');
    if(meta)meta.textContent='另附原文 '+docs+' / '+total;
    const submit=document.querySelector('[data-do=reviewSend]');
    if(submit){
      submit.disabled=!count;
      submit.textContent=profile?'确认派发 '+count+' 项':'选择写手';
    }
    const only=document.querySelector('[data-do=reviewSave]');if(only)only.disabled=!count;
    const detail=node.querySelector('#reviewPreview');
    if(detail.open)showPreview();
  }
  function showPreview(){
    const el=root()?.querySelector('#rvPaper');if(!el)return;
    try{
      const n=structuredClone(project()),env=context();
      const jobs=applyReview(env,n,s,true);
      const view=s.editing?reviewedTerms(n,s).view:n;
      previewOrder(el,packet(env,view,jobs),config,s.mode);
    }catch(e){el.textContent=e.message;}
  }
  function render(){
    const p=project(),key=s.key;
    config=null;
    const shared=p.refs.filter(t=>t.selected&&t.scope==='all').map(t=>textPreview(t));
    const fixed=shared.length;
    for(const n of p.notes)if(n.status==='decision'&&n.scope==='all')shared.push('<p class="copy">拍板　'+esc(n.text)+'</p>');
    const actions='<div class="rvTools"><div><strong id="rvCount"></strong>'+(!s.editing&&s.rows.length>1?controls('items'):'')+'</div>'+
      (s.rows.some(t=>t.options.length)?'<div><strong id="rvDocCount"></strong>'+controls('refs')+'</div>':'')+'</div>';
    const modePicker='<select name="mode" id="reviewMode" aria-label="接收方式"></select>';
    const send=s.editing?btn('reviewSave','保存修改','primary'):btn('reviewSave','只存清单，不派发','outline')+modePicker+btn('reviewSend','确认派发','primary');
    modal('jobs',s.editing?'调整工作单':s.direct?'核对并派发 · '+termWriters[s.rows[0].op]:'核对并派发', '<form id="adoptJobs" data-key="'+esc(key)+'">'+
      '<label>'+(s.editing?'整单共用要求':'本单给写手的要求')+'<textarea name="instruction" rows="3">'+esc(s.instruction)+'</textarea></label>'+
      (shared.length?'<details><summary>每项固定收到 · 原文 '+fixed+' 条，拍板 '+(shared.length-fixed)+' 条</summary>'+shared.join('')+'</details>':'')+
      actions+s.rows.map(r=>'<section data-number="'+r.index+'">'+renderRow(r)+'</section>').join('')+
      '<details id="reviewPreview"><summary>查看写手将收到的内容</summary><div id="rvPaper"></div></details></form>',
      '<div class="rvProfile">'+btn('models','选择写手','bare mini')+'</div>'+send,'workReview');
    for(const elem of root().querySelectorAll('section[data-number] .termControls')){
      const r=rs(elem.closest('section[data-number]').dataset.number);
      mountTermFields(elem,p,r.term,t=>{r.term=t;r.name=termTitle(t);paint();});
    }
    root().querySelector('#reviewPreview').addEventListener('toggle',e=>{if(e.target.open)showPreview();});
    root().addEventListener('input',handle);
    root().addEventListener('change',e=>{if(e.target.tagName==='SELECT')handle(e);});
    root().addEventListener('toggle',e=>{
      if(e.target.matches('.rvSpec'))rs(e.target.closest('section').dataset.number).open=e.target.open;
    },true);
    const picker=document.querySelector('#reviewMode');if(picker)picker.onchange=()=>{s.mode=picker.value;paint();};
    paint();
  }
  function handle(event){
    const el=event.target,field=el.name,section=el.closest('section[data-number]');
    if(el.closest('.termControls'))return;
    const touch=(row,key)=>{row.recent=[...(row.recent||[]).filter(k=>k!==key),key];};
    if(!section){
      if(field==='instruction'&&s.instruction!==el.value){
        s.instruction=el.value;
        for(const row of s.rows)touch(row,'request');
        paint();
      }
      return;
    }
    if(!field||el.tagName==='SELECT'&&event.type==='input'||el.value==='_search'&&field==='parentId')return;
    const r=rs(section.dataset.number);
    if(field==='include')r.include=el.checked;
    else if(field==='attach')r.attached=[...section.querySelectorAll('[name=attach]:checked')].map(x=>x.value);
    else if(field==='typeId'){
      r.rematch=el.value==='@auto';
      r.typeMode=r.rematch?'auto':'manual';
      r.typeId=r.rematch?'':el.value;
      r.hint='';
    }
    else if(field==='keywords')r.keywords=parseWords(el.value);
    else if(field==='startTime'||field==='endTime'){
      if(el.value)r.conditions[field]=el.value;else delete r.conditions[field];
    }else if(field==='parentId'){r.parentId=el.value==='@root'?null:el.value;}
    else if(['lengthBrief','brief','name','level','basis'].includes(field)){
      if(r[field]!==el.value)touch(r,field);
      r[field]=el.value;
    }
    else if(['op','targetId','sliceId'].includes(field)){
      const env=context(),p=project();
      if(field==='op'){
        if(r.op==='place')r.targetId=getPlace(env,p,r.parentId)?.id||'';
        else if(el.value==='place'&&r.targetId)r.parentId=r.targetId;
        r.op=el.value;
        if(r.op==='slice'&&!r.keywords.length)r.keywords=[r.name];
      }
      if(field==='targetId'){
        r.targetId=el.value;
        if(r.op!=='editSlice')r.conditions={};
      }
      const place=getPlace(env,p,r.targetId);
      if(r.op==='edit')r.name=place?.name||'';
      if(r.op==='editSlice'){
        const items=place?.exclusiveEntries||[];
        const orig=field==='sliceId'?items.find(x=>x.id===el.value):items.length===1?items[0]:null;
        r.sliceId=orig?.id||'';r.name=orig?.title||'';
        r.keywords=[...orig?.activationKeywords||[]];r.conditions=structuredClone(orig?.conditions||{});
      }
      section.innerHTML=renderRow(r);
      section.querySelector('[name='+field+']')?.focus({preventScroll:true});
    }
    paint();
  }
  function bulk(key){
    const [group,op]=key.split(' ');
    const picks=group==='items'?'[name=include]':'[name=attach]:enabled';
    for(const node of root().querySelectorAll(picks))node.checked=op==='invert'?!node.checked:op==='all';
    for(const el of root().querySelectorAll('section[data-number]')){
      const r=rs(el.dataset.number);r.include=el.querySelector('[name=include]')?.checked??true;
      r.attached=[...el.querySelectorAll('[name=attach]:checked')].map(n=>n.value);
    }
    paint();
  }
  function open(key,editing=false,back=false){
    const p=project(),id=[p.id,key,editing].join('|');
    s=snapshots.get(id)??prepareReview(context(),p,key,editing);
    // HD-STUDIO-ORDER-DRAFT · 重进单项沿用同单最新要求，切模型返回时保留正在写的内容。
    if(editing){
      const saved=authorRequest(todo(p).find(j=>j.id===key)?.request??p.instruction);
      const current=orderNote?.(s.orderId)??saved;
      if(current!==(s.requestSource??saved)){
        s.instruction=current;
        for(const row of s.rows)row.recent=[...(row.recent||[]).filter(k=>k!=='request'),'request'];
      }
      s.requestSource=current;
    }
    s.mode??=mode();s.back=back;s.token=id;
    snapshots.set(id,s);
    render();
  }
  function openTerm(term){
    const p=project(),key=crypto.randomUUID(),refs=p.refs.filter(x=>x.selected).map(x=>x.id);
    const row=draftRow(context(),p,{name:termTitle(term),op:term.kind,term,refs},0,false);
    row.open=true;
    s={direct:true,owner:p.id,key,rows:[row],orderId:key,instruction:authorRequest(p.instruction)};
    render();
  }
  function snapshot(){
    if(!root()||!s||s.owner!==project().id)throw Error('请重新打开清单。');
    return {profile,config,mode:s.mode,back:s.back,editing:s.editing,state:s};
  }
  return {open,openTerm,reopen:render,snapshot,bulk,checked:()=>snapshots.delete(s.token),clear:()=>snapshots.clear(),
    clearLimits(key){const r=rs(key);r.conditions={};root().querySelector('section[data-number="'+r.index+'"]').innerHTML=renderRow(r);paint();},
    chooseParent:el=>handle({target:el,type:'change'})};
}
