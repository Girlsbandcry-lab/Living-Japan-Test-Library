import {areaWeatherRows,weatherPath,areaWeather,weatherAreaForPlace} from './area-weather.js';
import {termKey,areaState,environmentConflict,groupTarget} from '../src/area-environment.js';
import {regionMemberIncludesChildren,rememberRegionMember,regionMember,regionMemberPlace,regionSelection} from '../src/region-groups.js';
import {materialPackageId} from '../src/material-library.js';
import {fitsLocalCalendar} from '../src/world-calendar.js';
import {acknowledge,pointNext,showChange,stopCue} from './guide-feedback.js';
import {esc} from './dom.js';

const action=(id,label,cls='')=>'<button type="button" class="lj-button '+cls+'" data-env="'+id+'">'+esc(label)+'</button>';
const subjectKey=(model,n)=>{
  const s=n.environmentSubject;
  return termKey(s.base || s.slices[0].fragment,model.library.categories[n.categoryId]);
};
const fragmentIds=n=>n?[n.environmentSubject.base?.id,...n.environmentSubject.slices.map(s=>s.fragment.id)].filter(Boolean):[];
const areaName=(model,n)=>n.regionId==='@any'?'不限地域':model.library.regions[n.regionId]?.name || '地区未匹配';
const statusOf=(r,own)=>r.kind==='auto'?'沿用':(own?'':r.source+' · ')+
  (r.kind==='hide'?'已屏蔽':r.kind==='replace'?'改用':r.loan?'借用':'追加');
const button=(host,id)=>host.querySelector('[data-env="'+id+'"]');

export function areaActions({ui,state,root,list,panel,searchRow,input,desktop,modelOf,detail,read,edit,render,snapshot,restore,pageSize,markup,focusCard,allowNavigation}){
  const tools=document.createElement('div');
  tools.className='lj-mat-tools lj-env-tools';
  tools.hidden=true;
  searchRow.append(tools);
  const bar=document.createElement('div');
  bar.className='lj-selectbar lj-env-range';
  bar.hidden=true;
  (desktop?searchRow.closest('.loc10-pagehead'):searchRow).after(bar);
  let records,terms,settings,available=[],sourceOptions=[],scopedRows=[],missing=[];
  const here=()=>state.weatherArea;
  const enabled=()=>!!here()?.entity && !state.drill;
  const picking=()=>enabled() && here().pick;
  const targetOf=()=>here().target || here().entity;
  function destination(){
    const {id,name,label,groupId}=targetOf();
    return {id,name:name || label,...(groupId && {groupId})};
  }
  const persist=changes=>ui.bridge.session.runtime.saveAreaChoices(destination(),changes);
  const groupMode=()=>enabled() && !!here().target;
  const owns=r=>!!r && r.owner===targetOf().id;
  const current=()=>modelOf().nodes.get(state.highlighted);
  const key=n=>subjectKey(modelOf(),n);
  const label=r=>statusOf(r,owns(r));
  const chosen=r=>terms.get(r.term)||terms.get(r.slot);
  const selectRow=id=>list.querySelector('[data-material-node="'+CSS.escape(id)+'"]');
  const next=id=>pointNext(button(panel,id) || button(tools,id));
  // HD-GROUP-ENV · 组合决定写给谁，实际成员决定看谁的沿用和试算。
  async function groupScope(id,focusId){
    const data=ui.engine.data,group=data.materialLibrary.regions[id];
    const members=regionSelection(data,id).memberIds.map(k=>regionMember(data,k));
    const member=members.find(m=>m.id===focusId) || members.find(m=>m.available) || members[0];
    if(!member)throw Error('请先在地区组合里选择成员');
    const route=await ui.bridge.catalog.navigationPath(member.id,{directory:true}).catch(()=>[]);
    const place=route.at(-1) || regionMemberPlace(data,member.id) || member;
    const path=weatherPath(ui,place,route);
    const scope=areaWeather(data,path.at(-1),path);
    if(!scope || scope.entity.id!==member.id)throw Error('找不到这个成员，请在地区组合里核对');
    const labels=route.map(n=>n.name || n.label).filter(Boolean);
    if(path[0].kind==='country' && labels.length && labels[0]!==path[0].name)labels.unshift(path[0].name);
    return {...scope,target:groupTarget(group),members,name:group.name,layer:'TN',labels};
  }
  function conditionOf(n){
    const r=records.get(n.id);
    if(owns(r))return 'changed';
    if(r?.owner && (r.memberId===here().entity.id || r.kind==='hide'))return 'other';
    return 'kept';
  }
  const originalOf=r=>terms.get(r.slot) || terms.get(r.original);
  function rows(model,controls){
    const scope=here(),{entity,pick}=scope,data=ui.engine.data;
    for(const n of scope.path)rememberRegionMember(data,n);
    settings=areaState(data,entity);
    settings.own=data.environmentBook?.areas?.[targetOf().id];
    const all=[...model.nodes.values()].filter(n=>n.environmentSubject && n.layer==='TN' && model.termNodes.has(n.id));
    terms=new Map(all.map(n=>[key(n),n]));
    const actual=areaWeather(data,entity,scope.path);
    settings.realm=actual.realm;
    missing=Object.entries(settings.own?.rules || {}).filter(([slot,r])=>!terms.has(slot) && !terms.has(r.term));
    const automatic=areaWeatherRows(model,actual,'',controls).filter(n=>!settings.created[n.categoryId]);
    const changes=settings.changes;
    const used=new Set();
    records=new Map();
    for(const r of changes){
      const n=chosen(r);
      used.add(r.slot);used.add(r.term);
      for (const id of [r.slot,r.term]) {
        const family=model.library.categories[id]?.weatherFamily;
        if (family) used.add(family);
      }
      if(n && !records.has(n.id))records.set(n.id,r);
    }
    if(!settings.localOnly)for(const n of automatic){
      const slot=key(n);
      if(!used.has(slot) && !used.has(model.library.categories[n.categoryId]?.weatherFamily))records.set(n.id,{slot,term:slot,base:n.name,source:areaName(model,n),kind:'auto',keep:[]});
    }
    const filter=state.query?new Set(model.search(state.query).map(n=>n.id)):null;
    const inFolder=n=>state.currentId==='layer:TN' || model.path(n.id).some(p=>p.id===state.currentId);
    if(pick){
      const allowed=n=>inFolder(n) && (!filter || filter.has(n.id)) && key(n)!==pick.slot && !changes.some(r=>r.kind==='replace' && r.slot===key(n)) &&
        (!records.has(n.id) || records.get(n.id).kind==='hide' || key(n)===pick.previous);
      const family=model.library.categories[pick.slot]?.weatherFamily;
      const rank=n=>{
        const row=model.library.categories[n.categoryId];
        if (!row?.weatherFamily) return 0;
        return row.weatherFamily===family?1:2;
      };
      const choices=all.filter(allowed).sort((a,b)=>rank(a)-rank(b));
      sourceOptions=[...new Map(choices.map(n=>[n.regionId,areaName(model,n)]))];
      scopedRows=available=choices.filter(n=>!pick.from || n.regionId===pick.from);
      return available;
    }
    const order=new Map(automatic.map((n,i)=>[key(n),i]));
    available=[...records].flatMap(([id,r])=>{
      const n=model.nodes.get(id),base=originalOf(r) || n;
      return inFolder(base) && (!filter || filter.has(n.id) || filter.has(base.id))?[n]:[];
    });
    if(groupMode())available.sort((a,b)=>
      (order.get(records.get(a.id).slot)??-1)-(order.get(records.get(b.id).slot)??-1));
    scopedRows=available.filter(n=>!scope.filter || scope.filter===conditionOf(n));
    return scopedRows;
  }
  function row(n){
    if(!enabled())return null;
    const r=records.get(n.id);
    if(picking())return '<span class="lj-meta">'+esc(areaName(modelOf(),n))+'</span>';
    if(!r)return '';
    const text=!terms.has(r.term)?'原稿失联':label(r);
    return '<span class="lj-env-status" data-kind="'+r.kind+'" data-env-own="'+owns(r)+'">'+esc(text)+'</span>';
  }
  function trail(n){
    if(!groupMode() || picking())return null;
    const r=records.get(n.id);
    if(r?.kind==='replace')return '替换「'+r.base+'」'+(r.keep?.length?' · 保留 '+r.keep.length+' 片':'');
    if(!r || state.currentId!=='layer:TN')return '';
    return modelOf().path(n.id).slice(1,-1).map(p=>p.name).join(' › ');
  }
  function batchCheck(n){
    if(!enabled() || !here().batch)return '';
    return '<input type="checkbox" class="lj-material-pick" data-env-check="'+esc(n.id)+'" aria-label="选择'+esc(n.name)+'" '+(here().batch.includes(n.id)?'checked':'')+'>';
  }
  function paintBar(author){
    const scope=here(),{members,entity,pick,batch}=scope;
    const range=members.length+' 处'+(members.every(m=>regionMemberIncludesChildren(ui.engine.data,m.id))?'及下辖':'');
    const options=members.map(m=>'<option value="'+esc(m.id)+'" '+(entity.id===m.id?'selected':'')+'>'+esc(members.some(k=>k!==m && k.name===m.name)?m.path:m.name)+'</option>').join('');
    const target='<span class="lj-env-target"><strong>'+esc(scope.name)+'</strong> · '+range+'</span>';
    let html=(scope.fromFolder?action('leave-folder','← 返回目录','lj-nav-back-accent'):'')+target;
    if(!pick && !batch)html+='<label>预览成员 <select data-env-preview aria-label="预览成员">'+options+'</select></label>';
    if(pick && !batch){
      const option=([id,name])=>'<option value="'+esc(id)+'" '+(id===pick.from?'selected':'')+'>'+esc(name)+'</option>';
      html+='<label>原稿地区 <select data-env-from aria-label="原稿地区"><option value="">全部地区</option>'+sourceOptions.map(option).join('')+
        (pick.from && !sourceOptions.some(([id])=>id===pick.from)?option([pick.from,modelOf().library.regions[pick.from]?.name || '已选地区']):'')+'</select></label>';
    }
    if(batch){
      const selected=scopedRows.filter(n=>batch.includes(n.id));
      const kept=pick?0:selected.filter(n=>!owns(records.get(n.id)) && records.get(n.id).kind!=='hide').length;
      const changed=pick?0:selected.filter(n=>owns(records.get(n.id))).length;
      const command=(id,name,count)=>'<button type="button" class="lj-button is-accent" data-env="'+id+'"'+(count?'':' disabled')+'>'+name+(count?' · '+count:'')+'</button>';
      html+='<span class="lj-env-batch"><span>已选 '+batch.length+'</span>'+action('all','全选')+action('none','清空')+
        (pick?command('many-add','追加所选',selected.length):command('many-hide','屏蔽沿用',kept)+command('many-restore','恢复调整',changed))+action('finish','完成')+'</span>';
    }else{
      const changed=available.filter(n=>conditionOf(n)==='changed').length;
      const other=available.filter(n=>conditionOf(n)==='other').length;
      const tab=(value,text,count)=>'<button type="button" data-env="filter" data-show="'+value+'" aria-pressed="'+((scope.filter||'')===value)+'">'+text+' '+count+'</button>';
      if(!pick)html+='<span class="lj-env-tabs">'+tab('','全部',available.length)+tab('kept','沿用',available.length-changed-other)+tab('changed',other?'本组调整':'已调整',changed)+(other?tab('other','其他调整',other):'')+'</span>';
      else html+='<span class="lj-meta">可选 '+available.length+' 条</span>';
      if(author && !pick?.slot && scopedRows.length && (pick || scope.filter!=='other'))html+=action('batch',pick?'批量借用':'批量调整');
    }
    bar.innerHTML=html;
  }
  function paint(author,crumbs,back,allRows){
    const on=enabled(),scope=here(),group=groupMode();
    root.classList.toggle('lj-area-terms',on);
    root.classList.toggle('lj-env-group',group);
    tools.hidden=!on || !author;
    bar.hidden=!group;
    if(!on)return;
    if(scope.batch)scope.batch=scope.batch.filter(id=>scopedRows.some(n=>n.id===id));
    const {pick,entity,path}=scope;
    const takeover=settings.own?.localOnly;
    const filter=state.currentId!=='layer:TN'?modelOf().nodes.get(state.currentId).name:'';
    const range=regionMemberIncludesChildren(ui.engine.data,entity)?'含下辖':'仅本处';
    const title=group && scope.labels?.length ? scope.labels.map((s,i)=>i===scope.labels.length-1?'<b>'+esc(s)+'</b>':'<span>'+esc(s)+'</span>').join('<span>›</span>'):path.map((p,i)=>i===path.length-1?'<b>'+esc(p.name)+'</b>':group?'<span>'+esc(p.name)+'</span>':
      '<button type="button" class="lj-detail-ancestor" data-env="up" data-place="'+esc(p.id)+'">'+esc(p.name)+'</button>').join('<span>›</span>');
    crumbs.innerHTML=pick?'<b>'+esc((pick.slot?'替换「'+pick.base+'」':'追加到「'+scope.name+'」'))+'</b>':
      title+(group?'':'<span class="lj-meta">'+range+'</span>');
    if(filter)crumbs.insertAdjacentHTML('beforeend','<span>·</span><b>'+esc(filter)+'</b>');
    if(pick || filter || group){
      back.textContent=pick?'← 取消选稿':filter?'← 全部目录':scope.fromFolder?'← 返回目录':'← 返回组合';
      back.setAttribute('aria-label',back.textContent);
    }
    const switchText=group?'只用本组环境':'只用本地环境';
    const switcher='<label class="lj-material-switch-cell" title="切断所有上级环境，活动和历法照旧">'+switchText+
      '<button type="button" data-env="only" class="'+(desktop?'pkg10-switch':'switch')+' lj-paper-switch '+(takeover?'on':'')+'" role="switch" aria-checked="'+!!takeover+'" aria-label="'+switchText+'"></button></label>';
    tools.innerHTML=scope.batch?'':pick?action('create','＋ 新写一条','is-accent'):
      switcher+action('append','借用词条','is-accent')+action('create','＋ 新写一条','lj-material-add')+
      (missing.length?action('missing','失联 '+missing.length+' 条'):'');
    if(group)paintBar(author);
    tools.dataset.envArea=targetOf().id;
    tools.toggleAttribute('data-env-choosing',!!pick);
    input.placeholder=pick?'搜索可用的其他地区词条':scope.name+' · 搜索环境词条';
  }
  function showEmpty(){
    const pick=picking(),filter=state.currentId!=='layer:TN';
    const empty=list.querySelector('.lj-empty');
    if(!empty)return;
    empty.textContent=state.query?'没找到匹配的环境词条':pick?'这里没有可借用的新稿':here().filter==='changed'?'这个目录还没有调整':
      settings.localOnly?'只用'+(groupMode()?'本组':'本地')+'环境，尚未指定词条':filter?'本目录暂无匹配词条':'本地区暂无适用词条';
    if(!pick && here().filter)empty.insertAdjacentHTML('beforeend',action('filter','查看全部'));
    else if(filter)empty.insertAdjacentHTML('beforeend',action('root','全部目录'));
  }
  function setBatch(ids){
    here().batch=ids;
    paintBar(true);
    for(const c of list.querySelectorAll('[data-env-check]')){
      c.checked=ids.includes(c.dataset.envCheck);
      c.closest('.lj-material-row').classList.toggle('selected',c.checked);
    }
  }
  function toggle(id){
    const ids=here().batch;
    setBatch(ids.includes(id)?ids.filter(k=>k!==id):[...ids,id]);
  }
  function hideRule(r){return {kind:'hide',base:r.base,original:r.term,term:r.term};}
  async function applyBatch(id){
    const scope=here(),pick=scope.pick,changes=[];
    for(const n of scopedRows){
      if(!scope.batch.includes(n.id))continue;
      const r=records.get(n.id);
      if(id==='many-add'){
        const slot=key(n);
        changes.push({slot,value:{kind:'add',slot,term:slot,original:slot,base:n.name,label:n.name,loan:true,keep:[]}});
      }else if(id==='many-hide' && !owns(r) && r.kind!=='hide')changes.push({slot:r.slot,value:hideRule(r)});
      else if(id==='many-restore' && owns(r))changes.push({slot:r.slot,value:null});
    }
    if(!changes.length)return ui.notify(id==='many-hide'?'请选择仍沿用的词条':'请选择本组调整过的词条');
    await persist(changes);
    scope.batch=null;
    scope.filter='';
    if(pick)await update(changes[0].slot,pick.saved,'restore','已追加');
    else {render();await start();}
    showChange(bar.querySelector('.lj-env-tabs'));
    ui.notify(({ 'many-add':'已追加','many-restore':'已恢复','many-hide':'已屏蔽' })[id]+' '+changes.length+' 条');
  }
  bar.addEventListener('change',async event=>{
    const el=event.target,scope=here();
    try{
      if(!await allowNavigation())return paintBar(true);
      if(el.hasAttribute('data-env-preview')){
        const next=await groupScope(scope.target.groupId,el.value);
        state.weatherArea={...scope,...next};
      }else if(el.hasAttribute('data-env-from'))scope.pick.from=el.value;
      else return;
      state.offset=0;state.highlighted=null;
      render();list.scrollTop=0;await start();
    }catch(err){ui.notify(err.message,'error');paintBar(true);}
  });
  function keepLabel(total){
    return (groupMode()?'本组 '+here().members.length+' 处 · ':'')+(total?'保留 '+total+' 片，其余原片不补用':'不保留原片，新稿未命中时留空');
  }
  function retained(pick,article){
    const original=terms.get(pick.original);
    if(!original || settings.own?.localOnly || !pick.slot)return;
    const tmp=document.createElement('template');
    tmp.innerHTML=markup(original);
    const sections=[...tmp.content.querySelectorAll('.lj-mat-card')].filter(c=>!c.querySelector('.lj-mat-empty'));
    if(!sections.length)return;
    const block=document.createElement('div');
    block.className='lj-env-keep';
    block.innerHTML='<div class="lj-mat-line lj-mat-slices"><strong>保留「'+esc(original.name)+'」原片</strong><span class="lj-meta">可多选</span></div>';
    for(const card of sections){
      const id=card.dataset.sliceCard || original.environmentSubject.base?.id;
      if(!id)continue;
      const selected=pick.keep.includes(id);
      card.removeAttribute('data-slice-card');
      card.removeAttribute('data-base-card');
      card.dataset.envOriginal=id;
      const caption=card.querySelector('.lj-mat-caption');
      if(caption){
        caption.removeAttribute('data-detail-action');
        caption.dataset.env='fold';
        caption.setAttribute('aria-expanded','false');
        card.querySelector('.lj-mat-body').hidden=true;
      }
      card.querySelector('.lj-detail-card-tools')?.remove();
      const label=document.createElement('label');
      label.innerHTML='<input type="checkbox" data-env-keep="'+esc(id)+'" '+(selected?'checked':'')+'>保留';
      card.querySelector('header').prepend(label);
      block.append(card);
    }
    const confirm=document.createElement('div');
    confirm.className='lj-mat-line lj-env-confirm';
    confirm.innerHTML='<output>'+keepLabel(pick.keep.length)+'</output>';
    if(groupMode())confirm.append(button(article,'copy'));
    confirm.append(button(article,'apply'));
    article.append(block,confirm);
  }
  function unavailable(s,piece){
    if(s.blockedBy)return s.blockedBy+'已停用';
    if(!s.enabled)return '词条已停用';
    const parts=(piece?[piece]:[s.base,...s.slices]).filter(p=>p?.hasText);
    if(!parts.length)return '没有可用正文';
    if(!parts.some(p=>p.on))return piece?'本片已停用':'正文已停用';
    if(!parts.some(p=>p.on && fitsLocalCalendar(settings.realm,p.fragment,s.cat)))return '与当地历法不符';
    return '';
  }
  function decorate(node,author,summary){
    if(!enabled())return;
    const {entity,pick,path}=here(),r=records.get(node.id);
    const article=panel.querySelector('.lj-mat-detail');
    if(!article)return;
    article.dataset.envArea=targetOf().id;
    const line=article.querySelector('.lj-mat-line'), tools=line.querySelector('.lj-mat-tools');
    const lost=r && !terms.has(r.term);
    const own=owns(r),local=!lost && !!settings.created[node.categoryId] && own && !r.loan;
    const original=r && terms.get(r.original || r.slot);
    const buttons=[];
    if(pick && !desktop){
      const back=article.querySelector('[data-detail-action="back"]');
      if(back)back.textContent='← 另选稿';
    }
    if(here().batch)author=false;
    if(author && pick){
      if(!desktop)buttons.push(action('cancel','取消选稿','lj-nav-back-accent'));
      buttons.push(action('copy','另存为本地稿'),action('apply',pick.slot?'确认改用':'确认追加','is-accent'));
    }else if(author && r){
      if(local)buttons.push(action('edit','✎ 编辑词条'));
      if(r.kind!=='hide')buttons.push(action('replace','改用…','is-accent'));
      if(!own && r.kind==='hide')buttons.push(action('replace','另选词条','is-accent'));
      if(!own && r.kind!=='hide')buttons.push(action('hide','屏蔽'));
      if(own)buttons.push(action('restore',r.kind==='add'?'移除':'恢复沿用','lj-nav-back-accent'));
      if(r.loan && !local && !lost)buttons.push(action('copy','另存为本地稿'));
    }
    tools.innerHTML=buttons.join('');
    article.querySelectorAll('[data-detail-action="slices-on"],[data-detail-action="slices-off"],[data-detail-action="source"],[data-detail-action="edit"],[data-detail-action="delete"],[data-detail-action="restore"]').forEach(b=>b.remove());
    const where=esc(here().name)+(groupMode()?' · '+here().members.length+' 处':'');
    if(pick || r){
      if(pick || r.loan){
        for(const tag of article.querySelectorAll('.lj-detail-card-title small,small.lj-mat-source:not([data-number])')){
          if(tag.textContent.endsWith('自建'))tag.textContent=tag.textContent.replace(/自建$/u,'原稿');
        }
      }
      article.querySelector('.lj-mat-origin')?.remove();
      article.querySelector('.lj-mat-lead .meaning')?.remove();
      if(!article.querySelector('.lj-mat-lead .lj-mat-fact'))article.querySelector('.lj-mat-lead')?.remove();
    }
    let message='';
    if(pick){
      message=where+' · '+(pick.slot?'改用此稿替换「'+esc(pick.base)+'」':'追加此稿')+' · 原稿在'+esc(areaName(modelOf(),node));
      article.querySelectorAll('[data-detail-action="try"],.lj-mat-trial').forEach(b=>b.remove());
      retained(pick,article);
    }else if(r){
      const parent=path.slice(0,-1).findLast(p=>regionMemberIncludesChildren(ui.engine.data,p));
      const hint=r.kind==='auto'?'沿用'+(!groupMode() && parent?parent.name+' · 原稿在':'')+r.source:r.kind==='hide'?'已屏蔽「'+r.base+'」':
        r.kind==='replace'?'替换「'+r.base+'」'+(r.keep.length?' · 保留 '+r.keep.length+' 片':''):(r.loan?'借用':'追加');
      message=where+' · '+(!own && r.owner?'沿用'+esc(r.source)+' · ':'')+esc(hint);
      if(r.loan && !lost)message+=' · 来自'+esc(areaName(modelOf(),node));
      if(r.kind==='replace' && original)message+=' '+action('original','查看原片');
      if(own && original && !lost && r.kind==='replace' && !settings.own?.localOnly)message+=' '+action('retain','选留原片');
      if(r.kind==='replace' && r.keep.length){
        const ids=r.keep.filter(id=>modelOf().library.fragments[id]);
        for(const id of ids){
          const f=modelOf().library.fragments[id];
          const name=(f.sliceLabel || f.title)+(f.conditions?.startDate?' · '+f.conditions.startDate+' 至 '+f.conditions.endDate:'');
          message+=' <button type="button" class="lj-detail-ancestor" data-env="original" data-piece="'+esc(id)+'">'+esc(name)+'</button>';
        }
      }
      if(lost)message+=' · 找不到「'+esc(r.label || r.base)+'」';
      else if(!original && r.kind==='replace')message+=' · 原稿失联';
    }
    const reason=!lost && r?.kind!=='hide' && unavailable(summary);
    if(reason && message)message+=' · '+esc(reason);
    if(message)line.insertAdjacentHTML('afterend','<div class="lj-mat-meta lj-env-source">'+message+'</div>');
  }
  async function openPick(replace,retain=false){
    if(!await allowNavigation())return;
    const scope=here(),n=current(),r=replace && n && records.get(n.id);
    const saved=snapshot();
    const parent=r && settings.changes.find(a=>a.slot===r.slot);
    const own=owns(parent);
    const original=r && (own?parent.original||r.slot:r.term);
    const pick={saved,slot:r?.slot,previous:r?.term,base:r?.base,original,keep:own?[...parent.keep]:[]};
    const prior=terms.get(original);
    if(prior)await ui.bridge.session.ensureBodies?.(prior.bodyControls.map(c=>c.id));
    state.weatherArea={...scope,pick};
    state.currentId='layer:TN';
    state.offset=0;state.query=input.value='';state.highlighted=null;
    render();list.scrollTop=0;
    const first=list.querySelector('[data-material-read]');
    if(retain && n){pick.retain=true;await read(n.id);}
    else if(desktop && first){
      await read(first.dataset.materialRead);
      showChange(first);
    }else pointNext(first || button(tools,'create'));
  }
  function cancel(){
    const pick=picking();
    if(enabled() && here().batch){here().batch=null;render();return true;}
    if(pick){restore(pick.saved,{retainDetail:true});showChange(panel.querySelector('.lj-mat-line'));return true;}
    if(enabled() && state.currentId!=='layer:TN'){filterAt('layer:TN');return true;}
    if(groupMode() && !here().fromFolder && ui.state.contextReturn){void ui.triggerContextReturn();return true;}
    return false;
  }
  function filterAt(id){
    here().batch=null;here().filter='';
    state.currentId=id;
    state.offset=0;state.highlighted=null;
    render();list.scrollTop=0;
    pointNext(list.querySelector('[data-material-read]') || button(tools,'create'));
  }
  function choice(pick,term,label,loan,own){
    const slot=pick?.slot || term;
    const keep=own?.localOnly && own.rules[slot]?.keep || pick?.keep || [];
    return {slot,value:{kind:pick?.slot?'replace':'add',slot,term,label,base:pick?.base || label,
      original:pick?.original || term,loan,keep}};
  }
  async function update(slot,saved,receipt,words){
    const before=saved || snapshot();
    if(saved)restore(saved,{retainDetail:true});
    else render();
    if(here().filter)here().filter='';
    let all;
    const find=()=>{
      all=rows(modelOf());
      return all.find(n=>records.get(n.id)?.slot===slot || key(n)===slot);
    };
    let n=find();
    if(!n && state.query){state.query=input.value='';n=find();}
    if(!n && state.currentId!=='layer:TN' && settings.own?.rules[slot]){
      state.currentId='layer:TN';n=find();
    }
    if(n)state.offset=Math.floor(all.indexOf(n)/pageSize)*pageSize;
    state.highlighted=null;
    render();
    list.scrollTop=before.scrollTop || 0;
    if(n){
      const row=selectRow(n.id);
      row?.scrollIntoView({block:'nearest'});
      await read(n.id);
      showChange(row);
      acknowledge(button(panel,receipt)||button(panel,'restore')||button(panel,'replace'),words);
      pointNext(panel.querySelector('.lj-mat-head [data-detail-action="try"]'));
    }else{
      acknowledge(button(tools,'append'),words);
      pointNext(list.querySelector('[data-material-read]') || button(tools,'create'));
    }
  }
  async function write(copy,existing=false){
    const scope=here(),n=current(),r=n && records.get(n.id);
    const pick=scope.pick || copy && r && {slot:r.kind==='add'?null:r.slot,base:r.base,original:r.original,keep:r.keep};
    if(pick?.slot){
      const conflict=environmentConflict(ui.engine.data,targetOf());
      if(conflict)throw Error(conflict);
    }
    const saved=scope.pick?.saved || snapshot();
    const model=modelOf();
    const dir=model.nodes.get(copy?n.parentId:pick?.slot?terms.get(pick.original)?.parentId:state.currentId) || model.nodes.get('layer:TN');
    const target=destination(),own=settings.own;
    const remove=copy && !scope.pick && r?.kind==='add' && owns(r);
    const localEnvironment={entity:targetOf(),copy:copy?n:null,
      save(categoryId,name){
        const changes=remove?[{slot:r.slot,value:null}]:[];
        changes.push({...choice(pick,categoryId,name,false,own),categoryId});
        return {target,changes};
      }};
    await edit(existing?n:dir,{creating:!existing,initialKind:'leaf',localEnvironment:existing?{entity:targetOf()}:localEnvironment,
      async returnToArea(id,focus){
        if(id)await update(existing?r.slot:pick?.slot || modelOf().packageNodes.get(id)?.categoryId,saved,'edit','已保存');
        else {render();if(!desktop && current())await read(current().id,focus);}
      }});
  }
  async function doAction(target){
    const id=target.dataset.env,{entity,pick,path}=here(),n=current(),r=n && records.get(n.id);
    const scope=here(),owner=targetOf();
    if(id==='leave-folder'){if(await allowNavigation())restore(state.source,{retainDetail:true});return;}
    if(['all','none','finish','batch','filter','root'].includes(id) || id.startsWith('many-')){
      if(!await allowNavigation())return;
      if(id==='root')return filterAt('layer:TN');
      if(id==='all' || id==='none')return setBatch(id==='all'?scopedRows.map(n=>n.id):[]);
      if(id.startsWith('many-'))return applyBatch(id);
      scope.batch=id==='batch'?[]:null;
      if(id==='filter')scope.filter=target.dataset.show||'';
      state.offset=0;state.highlighted=null;
      render();list.scrollTop=0;
      if(!scope.batch)await start();
      return;
    }
    if(id==='cancel')return cancel();
    if(id==='fold'){
      const body=target.closest('.lj-mat-card').querySelector('.lj-mat-body');
      body.hidden=!body.hidden;target.setAttribute('aria-expanded',String(!body.hidden));return;
    }
    if(id==='up'){
      if(!await allowNavigation())return;
      const parent=path.find(p=>p.id===target.dataset.place);
      state.weatherArea=await weatherAreaForPlace(ui,parent);
      state.offset=0;state.highlighted=null;
      render();await start();return;
    }
    if(id==='retain')return openPick(true,true);
    if(['replace','hide'].includes(id) || id==='only' && !settings.own?.localOnly){
      const conflict=environmentConflict(ui.engine.data,owner);
      if(conflict)throw Error(conflict);
    }
    if(id==='append' || id==='replace')return openPick(id==='replace');
    if(id==='create' || id==='copy' || id==='edit')return write(id==='copy',id==='edit');
    if(id==='original')return locateFragment(target.dataset.piece || fragmentIds(terms.get(r.original || r.slot))[0]);
    if(!await allowNavigation())return;
    if(id==='missing'){
      const names=missing.map(([,rule])=>'「'+(rule.label || rule.base)+'」').join('、');
      const result=await ui.ask({title:'移除失联的 '+missing.length+' 条调整？',message:'「'+owner.name+'」找不到原稿 '+names+'。保留调整，原稿恢复后仍可使用。',choices:[{id:'cancel',label:'保留调整'},{id:'remove',label:'移除失联调整',primary:true}]});
      if((result?.id || result)!=='remove')return;
      await persist(missing.map(([slot])=>({slot,value:null})));
      render();return;
    }
    if(id==='only'){
      const localOnly=!settings.own?.localOnly;
      if(localOnly && groupMode()){
        const choice=await ui.ask({title:'只用「'+owner.name+'」的环境？',message:'这会停止沿用全部环境目录，影响所选 '+scope.members.length+' 处和适用下辖。仅用本组指定的词条，未指定时留空。活动和历法照旧。关闭后恢复沿用。',choices:[{id:'cancel',label:'取消'},{id:'only',label:'只用本组',primary:true}]});
        if((choice?.id||choice)!=='only')return;
      }
      await persist([{slot:'only',value:localOnly}]);
      scope.filter='';
      state.offset=0;state.highlighted=null;state.query=input.value='';
      render();
      showChange(button(tools,'only')?.parentElement);
      await start();return;
    }
    if(id==='hide'){
      await persist([{slot:r.slot,value:hideRule(r)}]);
      return update(r.slot,null,'restore','已屏蔽');
    }
    if(id==='restore'){
      await persist([{slot:r.slot,value:null}]);
      return update(r.slot,null,'replace',r.kind==='add'?'已移除':'已恢复');
    }
    if(id==='apply'){
      const change=choice(pick,key(n),n.name,!(pick.retain && settings.created[n.categoryId]),settings.own);
      await persist([change]);
      return update(change.slot,pick.saved,'replace',pick.slot?'已改用':'已追加');
    }
  }
  async function start(){
    if(!enabled())return;
    const first=list.querySelector('[data-material-read]');
    if(!first){next('append');return;}
    if(desktop)await read(first.dataset.materialRead);
    else pointNext(first);
  }
  function guide(node){
    if(!enabled())return;
    showChange(panel.querySelector('.lj-mat-body:not([hidden]),.lj-mat-caption') || panel.querySelector('.lj-mat-line'));
    if(picking()){
      const keep=panel.querySelector('.lj-env-keep');
      if(keep){
        showChange(keep.querySelector('.lj-mat-line'));
        pointNext(keep.querySelector('label'));
      }else next('apply');
    }else if(records.has(node.id))next(records.get(node.id).kind==='hide'?'restore':'replace');
  }
  panel.addEventListener('change',e=>{
    const c=e.target;
    if(!c.hasAttribute('data-env-keep'))return;
    const pick=picking();
    pick.keep=[...panel.querySelectorAll('[data-env-keep]:checked')].map(i=>i.dataset.envKeep);
    const output=panel.querySelector('.lj-env-confirm output');
    stopCue(panel.querySelector('.lj-env-keep label'));
    output.textContent=keepLabel(pick.keep.length);
    const card=c.closest('.lj-mat-card'),caption=card.querySelector('.lj-mat-caption');
    if(caption){
      caption.setAttribute('aria-expanded',String(c.checked));
      card.querySelector('.lj-mat-body').hidden=!c.checked;
    }
    showChange(output);
    showChange(c.checked?card.querySelector('.lj-mat-body'):card);
    const apply=button(panel,'apply');
    if(!apply.classList.contains('is-dirty-ready'))pointNext(apply);
    apply.classList.add('is-dirty-ready');
  });
  async function locateFragment(id){
    const model=modelOf(),piece=model.packageNodes.get(materialPackageId(id));
    if(!piece)return;
    const n=model.nodes.get(piece.parentId);
    if(!n)return;
    const before=snapshot();
    if(!(await read(n.id,id)))return;
    if(n.id!==before.highlighted){
      const nav=panel.querySelector('.lj-mat-crumbs');
      const b=nav.querySelector('[data-detail-action="back"]');
      b?.remove();
      const back=document.createElement('button');
      back.type='button';back.className='lj-button lj-nav-back-accent';
      back.textContent='← 返回'+(model.nodes.get(before.highlighted)?.name || here().name);
      back.onclick=()=>restore(before,{retainDetail:true});
      nav.prepend(back);pointNext(back);
    }
    focusCard(id);
    const card=panel.querySelector('[data-slice-card="'+CSS.escape(id)+'"]') || panel.querySelector('[data-base-card]');
    showChange(card?.querySelector('.lj-mat-body'));
  }
  function trial(node,piece){
    const r=records.get(node.id);
    const ids=piece?[piece.fragment.id]:[...fragmentIds(node),...r?.keep || []];
    const adjusted={};
    if(groupMode() && !piece)for(const change of settings.changes){
      if(change.kind==='hide' || !owns(change) || change.slot===r?.slot)continue;
      const source=terms.get(change.term);
      for(const id of fragmentIds(source))adjusted[id]=source.name;
    }
    const reason=r && !terms.has(r.term)?'原稿失联':unavailable(detail(node).summary,piece);
    return {place:here().entity,path:here().path,adjusted,ids:ids.map(materialPackageId),primary:fragmentIds(node),keep:piece?[]:r?.keep||[],locateFragment,hidden:r?.kind==='hide',reason};
  }
  return {enabled,picking,groupScope,groupMode,trail,batchCheck,toggle,paint,showEmpty,decorate,start,guide,doAction,row,rows,filterAt,cancel,trial};
}
