// HD-STUDIO-SHELF · 分类只写通用正文，环境和活动可追加条件片。
import {archivedCategory,projectMaterials,saveMaterial,supportsTerms,checkTerm} from './materials.mjs';
import {termFields,mountTermFields} from './term-controls.mjs';
import {termNames,termWriters} from './term-work.mjs';
import {draftOf,projectClocks} from './calendars.mjs';
import {categoryName,log,pathOf} from './ledger.mjs';
import {btn,esc,opt} from './layout.mjs';
import {icon} from './map.mjs';

const layers={IN:'场馆与店铺',EX:'街区与户外'};
const checked=value=>value?'checked':'';
const button=(key,title,extra='')=>`<button type="button" data-material="${esc(key)}" ${extra}>${title}</button>`;
function typeEditor(r,places,env,p){
  const layer=r.layer||'IN';
  const list=places.filter(row=>!row.typeId?.startsWith('board-admin:')).map(row=>{
    const parent=pathOf(env,p,row.parentId).slice(1).join(' / ');
    const label=categoryName(env,p,row),test=[row.name,parent,label].join(' ');
    return `<label class="matPlace" data-place-text="${esc(test)}">
      <input type="checkbox" name="placeIds" aria-label="选择地点 ${esc(row.name+' '+parent)}" value="${esc(row.id)}" ${checked(r.id&&row.typeId===r.id)}>
      <span>${esc(row.name)}${parent?'<small>'+esc(parent)+'</small>':''}</span><small>${esc(label)}</small></label>`;
  });
  const badge=r.id&&p.materials?.types.find(t=>t.id===r.id)?.badgeText||'';
  return `<div class="matNames"><label>分类名称<input name="name" aria-label="分类名称" required autofocus value="${esc(r.name)}" placeholder="例如 藏书室"></label>
    <label data-badge><span>图标缩略字 <small>选填</small></span><input name="badgeText" value="${esc(badge)}" placeholder="1～3 字，留空自动取"></label></div>
    <div class="matPair"><label>分类归属<select name="layer">${Object.keys(layers).map(k=>opt(k,layers[k],layer)).join('')}</select></label>
      <label>上级分类<select name="typeParent"></select></label></div>
    ${list.length?`<div class="matPick"><div class="labelLine"><span>归入此分类 <small data-pick></small></span>
      <details class="matBulk"><summary>批量勾选</summary><div>${button('all','全选')}${button('invert','反选')}${button('none','取消勾选')}</div></details></div>
      <input type="search" placeholder="查地点、所属地区或现有分类" aria-label="筛选可选地点" data-find-place>
      <div class="matPlaceList">${list.join('')}<p data-no-place class="meta" hidden>没有匹配的地点</p></div>
    </div>`:'<p class="meta">可先保存分类，建地点时再选用。</p>'}`;
}
function natureEditor(source,r){
  const id=r.regionId||'@any';
  return `<label>词条标题<input name="title" required autofocus aria-label="词条标题" value="${esc(r.title)}" placeholder="例如 河岸夜雾"></label>
    <label>适用地区<select name="regionId">${source.regions.map(t=>opt(t.id,t.id==='@any'?'不限地区':t.path.join(' / '),id)).join('')}</select></label>
    <small data-coverage></small>
    <label>正文<textarea name="body" required rows="5" placeholder="写下当地能看到、听到或感受到的变化">${esc(r.body)}</textarea></label>
    <details class="matWeather" ${r.startTime||r.endTime||r.weatherTypes?.length?'open':''}><summary>生效条件　<span data-when></span></summary>
      <div class="matPair"><label>开始时间<input type="time" name="startTime" value="${esc(r.startTime)}"></label><label>结束时间<input type="time" name="endTime" value="${esc(r.endTime)}"></label></div>
      <div class="labelLine"><span>天气 <small>可多选，留空不限</small></span>${button('always','清空条件','class="bare"')}</div>
      <div class="matChecks"></div>
    </details>`;
}
const modes={type:'点位分类',...termNames};
function directory(source,items,kind,current,rows,full){
  const groups=new Map(),byId=new Map(items.map(r=>[r.id,r]));
  if(full)for(const t of items)if(t.baseId&&byId.has(t.baseId)){
    if(!groups.has(t.baseId))groups.set(t.baseId,[]);
    groups.get(t.baseId).push(t);
  }
  const ordered=groups.size?items.filter(t=>!t.baseId||!byId.has(t.baseId)).flatMap(t=>[t,...groups.get(t.id)||[]]):items;
  const region=id=>!id||id==='@any'?'不限地区':source.regions.find(t=>t.id===id)?.path.join(' / ')||'重选地区';
  return ordered.map(row=>{
    const parent=byId.get(row.baseId);
    const slices=groups.get(row.id)?.length||0;
    const path=kind==='type'?row.pathNames:source.typeById.get(row.typeId)?.pathNames;
    const name=kind==='type'?(full?row.name:path.join(' / ')):row.sliceLabel||row.title;
    const lineage=full&&path&&[kind==='category'&&layers[source.typeById.get(row.typeId)?.layer],...path.slice(0,-1)].filter(Boolean).join(' / ');
    const venue=kind==='event'&&row.venueId&&rows.find(t=>t.id===row.venueId)?.name;
    const info=kind==='type'?[layers[row.layer],lineage,rows.filter(t=>t.typeId===row.id).length+' 处'].filter(Boolean).join(' · '):
      !full?region(row.regionId)+(row.sliceNumber?' · 有条件':' · 常驻'):
      [lineage,parent?.title,region(row.regionId),venue,slices?'切片 '+slices:row.leadOnly?'仅预热':row.startTime||row.weatherTypes?.length?'有条件':row.schedule?.split('\n')[0]].filter(Boolean).join(' · ');
    const index=full?'data-mat-match="'+esc([name,path?.join(' '),info,row.number,row.sliceNumber,...row.keywords||[]].join(' ').toLowerCase())+'"':'';
    return button('row:'+row.id,esc(name)+'<small>'+esc(info)+'</small>',index+' aria-pressed="'+(row.id===current)+'"'+(row.baseId?' class="matPiece"':''));
  }).join('');
}
function jumpActions(kind,source,r){
  if(!r.id)return '';
  if(kind==='type'){
    const own=source.terms.find(t=>t.kind==='category'&&t.typeId===r.id&&!t.baseId);
    return button('prose',own?'查看通用正文':'写通用正文','class="bare"');
  }
  if(kind==='category')return '';
  if(r.baseId)return button('row:'+r.baseId,'返回整条','class="bare"');
  return button('append',icon('plus',16)+' 追加切片','class="bare"');
}
function writingFields(project,row){
  const hint=row.baseId?'只写这条切片生效时的变化':row.kind==='category'?'单篇通用常驻，写同类场所共有的格局与陈设':row.kind==='nature'?'写当地能看到、听到或感受到的变化':'写活动现场的布置与人群动线';
  return '<div class="termControls">'+termFields(project,row)+'</div>'+
    '<label class="matBody"><span>正文 <small>手填保存时必填，交给写手时可留空</small></span>'+
    '<textarea name="body" aria-label="正文" rows="6" placeholder="'+hint+'">'+esc(row.body)+'</textarea></label>';
}
export function materialView({modal,read,env,revise,close,orderTerm}){
  const box=document.querySelector('#sheet');
  let kind='type',current='',form,source,before,next,full=false,getTerm,held;
  const filters=new Map(),offsets=new Map();
  const parents=new Map(),weatherNames=new Map();
  const data=()=>new FormData(form);
  const stamp=()=>JSON.stringify([...data()]);
  const footer=()=>box.querySelector('.sheetFoot');
  const note=(msg,warn=false)=>{
    const el=footer().querySelector('[role=status]');
    el.textContent=msg;el.classList.toggle('unsaved',warn);
    if(full)footer().querySelector('.primary').classList.toggle('matDirty',warn);
  };
  function go(call){
    if(form&&stamp()!==before){
      next=call;
      note('还有改动没保存',true);
      footer().querySelector('[data-material=discard]').hidden=false;
      return;
    }
    call();
  }
  function show(target='type',id='',suggestion='',message='',seed={}){
    const p=read(),rows=draftOf(p).places;
    const scroll=box.querySelector('.matEntries')?.scrollTop||0;
    if(full&&form?.isConnected)offsets.set(kind,scroll);
    full=supportsTerms(p);
    kind=target;source=projectMaterials(p);next=null;
    source.terms=source.terms.filter(t=>!archivedCategory(t));
    current=id;
    parents.clear();weatherNames.clear();
    const type=kind==='type';
    const items=type?source.types:full?source.terms.filter(t=>t.kind===kind):source.terms;
    const selected=items.find(t=>t.id===current);
    const row=type?selected||{name:suggestion}:{kind,...selected,...seed};
    const hints=type?[...new Set(p.jobs.filter(j=>j.hint&&j.placeId&&rows.some(r=>r.id===j.placeId&&!r.typeId))
      .map(j=>j.hint).filter(n=>!items.some(t=>t.name===n)))]:[];
    const tabs=(full?Object.keys(modes):['type','nature']).map(k=>{
      let total=k==='type'?source.types.length:source.terms.length;
      if(full&&k!=='type'){
        const all=source.terms.filter(t=>t.kind===k),pieces=all.filter(t=>t.baseId).length;
        total=(all.length-pieces)+' 条'+(pieces?' · '+pieces+' 片':'');
      }
      return button(k,modes[k]+' '+(full?'<small>'+total+'</small>':total),'aria-pressed="'+(k===kind)+'"');
    }).join('');
    const entries=directory(source,items,kind,current,rows,full);
    const waiting=hints.length?'<p class="meta" data-hints>分类待整理</p>'+hints.map(t=>button('suggest:'+t,esc(t),'data-mat-match="'+esc(t.toLowerCase())+'"')).join(''):'';
    const noun=type?'分类':modes[kind];
    const heading=row.baseId?'切片':noun;
    const fields=type?typeEditor(row,rows,env(),p):full?writingFields(p,row):natureEditor(source,row);
    const search=full&&items.length+hints.length?'<input type="search" data-mat-find aria-label="筛选'+noun+'" placeholder="查名称、归属或编号" value="'+esc(filters.get(kind))+'">':'';
    const tools=full?jumpActions(kind,source,row):'';
    const writer=full&&!type?'<button type="submit" form="materialFields" value="writer" class="outline matWrite" title="先核对要求与资料，再确认派发">'+icon('send',16)+' 交给'+termWriters[kind]+'</button>':'';
    const identifier=full&&row.sliceNumber||row.number||p.boardName;
    modal('materials','分类与词条','<div class="matLayout'+(full?' matBoard':'')+'">'+
      (full?'<div class="segmented matModes">'+tabs+'</div>':'')+
      '<aside>'+(full?'':'<div class="segmented">'+tabs+'</div>')+
      button('new',icon('plus',16)+' 新建'+noun,'class="outline"')+search+
      '<div class="matEntries">'+entries+waiting+
      (!entries&&!waiting?'<p class="meta">还没有'+noun+'，在右边填写后保存。</p>':'')+
      (search?'<p hidden class="meta" data-no-entry>没有匹配的'+noun+'</p>':'')+'</div></aside>'+
      '<form id="materialFields"><div class="labelLine"><strong>'+(current?'编辑':'新建')+heading+'</strong>'+
      '<small>'+esc(identifier)+'</small>'+tools+'</div>'+fields+'</form></div>',
      '<span role="status"></span>'+button('discard','放弃改动','class="bare" hidden')+btn('close','返回工程','ghost')+
        '<button type="submit" class="primary" form="materialFields">保存'+heading+'</button>'+writer,
      full?'matSheet matStock':'matSheet');
    form=box.querySelector('#materialFields');
    getTerm=null;
    if(type){
      setParent(row.parentId);count();
    }else if(full)getTerm=mountTermFields(form.querySelector('.termControls'),p,row,modified);
    else updateRegion(row.weatherTypes||[]);
    before=stamp();note(message||(!current?'仅存到本工程':''));
    const list=box.querySelector('.matEntries');
    const find=box.querySelector('[data-mat-find]');
    if(find){
      function filter(){
        const q=find.value.trim().toLowerCase().split(/\s+/);
        filters.set(kind,find.value);
        for(const node of list.querySelectorAll('[data-mat-match]'))node.hidden=!q.every(w=>node.dataset.matMatch.includes(w));
        list.querySelector('[data-no-entry]').hidden=!!list.querySelector('button:not([hidden])');
        const hint=list.querySelector('[data-hints]');
        if(hint)hint.hidden=!list.querySelector('[data-material^="suggest:"]:not([hidden])');
      }
      filter();
      if(list.querySelector('[aria-pressed=true][hidden]')){find.value='';filter();}
      find.oninput=filter;
    }
    list.scrollTop=full?offsets.get(kind)||0:scroll;
    list.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
    if(!message)form.querySelector('[autofocus],[data-term-field="sliceLabel"],[data-term-field="title"],[data-term-field="typeName"],[name="body"]')?.focus({preventScroll:true});
    box.querySelector('.matLayout').addEventListener('click',event=>{
      const k=event.target.closest('[data-material]')?.dataset.material;
      if(!k)return;
      if(k==='new')go(()=>show(kind));
      else if(Object.hasOwn(modes,k)){if(k!==kind)go(()=>show(k));}
      else if(k==='prose'){
        const existing=source.terms.find(t=>t.kind==='category'&&t.typeId===current&&!t.baseId);
        go(()=>show('category',existing?.id,'','',{typeId:current}));
      }else if(k==='append'&&kind!=='category')go(()=>show(kind,'','','',{baseId:current}));
      else if(k.startsWith('row:'))go(()=>show(kind,k.slice(4)));
      else if(k.startsWith('suggest:'))go(()=>show('type','',k.slice(8)));
      else if(k==='always'){
        form.elements.startTime.value='';form.elements.endTime.value='';
        for(const el of form.querySelectorAll('[name=weather]'))el.checked=false;
        modified();
      }else if(['all','invert','none'].includes(k)){
        for(const el of form.querySelectorAll('.matPlace:not([hidden]) input'))el.checked=k==='all'||k==='invert'&&!el.checked;
        modified();
      }
    });
    footer().querySelector('[data-material=discard]').onclick=()=>next?.();
    form.addEventListener('input',event=>{
      const el=event.target;
      if(el.hasAttribute('data-find-place')){
        for(const t of form.querySelectorAll('[data-place-text]'))t.hidden=!t.dataset.placeText.toLowerCase().includes(el.value.trim().toLowerCase());
        count();return;
      }
      if(el.name==='typeParent')parents.set(form.elements.layer.value,el.value);
      if(el.name==='layer')setParent(parents.get(el.value));
      if(el.name==='regionId')updateRegion(data().getAll('weather'));
      modified();
    });
  }
  function modified(){
    if(kind==='type')form.querySelector('[data-badge]').hidden=Boolean(form.elements.typeParent.value);
    if(kind==='type')count();else if(!full)updateWhen();
    next=null;
    footer().querySelector('[data-material=discard]').hidden=true;
    note(stamp()===before?'':'未保存',stamp()!==before);
    box.querySelector('#sheetError').hidden=true;
  }
  function setParent(value){
    const layer=form.elements.layer.value;
    parents.set(layer,value);
    const below=t=>{for(;t;t=source.typeById.get(t.parentId))if(t.id===current)return true;return false;};
    form.elements.typeParent.innerHTML=opt('','无上级',value)+source.types.filter(t=>t.layer===layer&&!below(t)).map(t=>opt(t.id,t.pathNames.join(' / '),value)).join('');
    form.querySelector('[data-badge]').hidden=Boolean(form.elements.typeParent.value);
  }
  function count(){
    const el=form.querySelector('[data-pick]');
    if(!el)return;
    const visible=form.querySelectorAll('.matPlace:not([hidden])').length;
    const total=form.querySelectorAll('.matPlace').length;
    el.textContent='已选 '+data().getAll('placeIds').length+' 处'+(visible!==total?' · 批量只改这 '+visible+' 处':'');
    form.querySelector('[data-no-place]').hidden=Boolean(visible);
  }
  function updateRegion(chosen){
    const id=form.elements.regionId.value;
    const labels=source.weatherFor(id);
    for(const w of labels)weatherNames.set(w.id,w.name);
    const foreign=chosen.filter(k=>!labels.some(t=>t.id===k));
    form.querySelector('.matChecks').innerHTML=labels.map(w=>`<label class="check"><input type="checkbox" name="weather" value="${esc(w.id)}" ${checked(chosen.includes(w.id))}>${esc(w.name)}</label>`).join('')||'<small>当前历法没有可选天气</small>';
    if(foreign.length){
      form.querySelector('.matWeather').open=true;
      form.querySelector('.matChecks').insertAdjacentHTML('beforeend',foreign.map(k=>`<label class="check matMismatch"><input type="checkbox" name="weather" value="${esc(k)}" checked>${esc(weatherNames.get(k)||k)}（当地无此天气，请取消或切回原地区）</label>`).join(''));
    }
    const clock=projectClocks(read())(id==='@any'?null:id).label;
    form.querySelector('[data-coverage]').textContent=(id==='@any'?'整个板块':'所选地区及其下辖地点')+' · '+clock+'。地区可在地点的「点位分类」里设置。';
    updateWhen();
  }
  function updateWhen(){
    const {startTime,endTime}=form.elements,parts=[];
    if(startTime.value||endTime.value)parts.push((startTime.value||'…')+' 至 '+(endTime.value||'…'));
    const labels=[...form.querySelectorAll('[name=weather]:checked')].map(el=>el.parentElement.textContent);
    if(labels.length)parts.push(labels.join('、'));
    form.querySelector('[data-when]').textContent=parts.join(' · ')||'常驻';
  }
  async function save(intent){
    const input=data();
    const change=kind==='type'?{kind,id:current,name:input.get('name'),layer:input.get('layer'),badgeText:input.get('badgeText'),parentId:input.get('typeParent'),placeIds:input.getAll('placeIds')}
      :getTerm?{...getTerm(),body:input.get('body')}
      :{kind,id:current,title:input.get('title'),body:input.get('body'),regionId:input.get('regionId'),weatherTypes:input.getAll('weather'),startTime:input.get('startTime'),endTime:input.get('endTime')};
    const shown=new Set([...form.querySelectorAll('[name=placeIds]')].map(el=>el.value));
    const pane=box.querySelector('.matLayout'),foot=footer();
    pane.inert=foot.inert=true;
    try{
      if(getTerm&&intent==='writer'){
        checkTerm(read(),change);
        const body=form.elements.body;
        offsets.set(kind,box.querySelector('.matEntries').scrollTop);
        held={owner:read().id,change:structuredClone(change),before,top:form.scrollTop,
          open:[...form.querySelectorAll('details[open]')].map(d=>d.className),
          filter:form.querySelector('[data-term-field="find"]')?.value,places:form.querySelector('.tcPlaces')?.scrollTop,
          bodyTop:body.scrollTop,start:body.selectionStart,end:body.selectionEnd};
        return await orderTerm(change);
      }
      const item=await revise(async p=>{
        if(current&&change.kind==='type'){
          for(const r of draftOf(p).places)if(r.typeId===current&&!shown.has(r.id))change.placeIds.push(r.id);
        }
        const t=await saveMaterial(p,change);
        log(p,'保存'+(kind==='type'?'分类':modes[kind])+' · '+(t.name||t.title));
        return t;
      },{materials:true});
      show(kind,item.id,'',kind==='type'?'已保存 · '+change.placeIds.length+' 处使用':(change.baseId?'切片':modes[kind])+'已保存');
    }finally{pane.inert=foot.inert=false;}
  }
  function open(target='type',id=''){
    held=null;filters.clear();offsets.clear();
    show(target,id);
  }
  function resume(change){
    if(!held||held.owner!==read()?.id)return false;
    const draft=held;
    const row={...draft.change,...change,body:draft.change.body};
    show(row.kind,row.id,'','',row);
    for(const d of form.querySelectorAll('details'))if(draft.open.includes(d.className))d.open=true;
    const find=form.querySelector('[data-term-field="find"]');
    if(find&&draft.filter){find.value=draft.filter;find.dispatchEvent(new Event('input',{bubbles:true}));}
    if(find)form.querySelector('.tcPlaces').scrollTop=draft.places||0;
    const body=form.elements.body;
    body.setSelectionRange(draft.start,draft.end);
    body.scrollTop=draft.bodyTop;
    form.scrollTop=draft.top;
    before=draft.before;
    modified();
    held=null;
    return true;
  }
  function editing(id){
    if(!id||!full||!box.open||!form?.isConnected)return false;
    if(id===current)return true;
    if(getTerm){
      const r=getTerm();
      return r.baseId===id||r.typeId===id||r.venueId===id||!!r.placeIds?.includes(id);
    }
    return [...form.querySelectorAll('[name=placeIds]')].some(el=>el.value===id&&(el.checked||el.defaultChecked));
  }
  return {open,resume,editing,leave:()=>go(close),save};
}
