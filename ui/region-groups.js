import {esc,confirmTextDraftExit} from './dom.js';
import {pointNext,showChange,saveLabel,stopCue} from './guide-feedback.js';
import {jumpLabel} from './jump-label.js';
import {interfaceMode} from '../src/ui-preferences.js';
import {normalizeSearchText} from '../src/search-text.js';
import {scopeNumberQuery} from '../src/scope-numbers.js';
import {calendarPresetTitle} from './realm-calendar-name.js';
import {materialCalendarChoices} from '../src/calendar-scopes.js';
import {environmentConflict,environmentUsage,groupTarget} from '../src/area-environment.js';
import {directPlaceAreas,rememberRegionMember,regionMemberIncludesChildren,groupsForPlace,regionGroups,regionGroupUsage,regionMember,memberClockConflict} from '../src/region-groups.js';
import {paintMemberPaths} from './region-member-picker.js';
import {canEditRegionCalendar} from './realm-calendar-editor.js';

const channels={TN:'天气与环境',EV:'节庆与活动',IN:'场馆与店铺',EX:'街区与户外'};
const sourceName=g=>!g.builtin?'自建':g.modified?'内置·已改':'内置';
const control=(action,title,extra='',cls='')=>
  `<button type="button" class="lj-button ${cls}" data-rg="${action}" ${extra}>${title}</button>`;
const regionLink=(id,label)=>control('open',esc(label)+' →',`data-rg-id="${esc(id)}"`,'lj-rg-chip');

export function regionGroupLinks(data,entity) {
  if (entity.browseOnly) return '';
  const region=regionMemberIncludesChildren(data,entity);
  const groups=groupsForPlace(data,entity).filter(group=>region || group.memberIds.includes(entity.id));
  const selected=groups.filter(g=>g.memberIds.includes(entity.id));
  const areas=directPlaceAreas(data,entity.id);
  const usage=areas.length ? regionGroupUsage(data,new Set(areas.map(area=>area.id))) : {};
  if (!groups.length && !usage.total && !usage.folders) return '';
  const chip=(type,label)=>control(type,type==='groups'?label+' →':jumpLabel('region','package',label),`data-rg-place="${esc(entity.id)}"`,'lj-rg-chip');
  const buttons=groups.filter(g=>selected.length<2 || !selected.includes(g)).map(g=>regionLink(g.id,g.name)).join('');
  return '<div class="lj-rg-links">'+(groups.length?'<span>所属组合</span>'+buttons:'')+
    (selected.length>1 ? chip('groups','已加入·'+selected.length):'')+
    (usage.total ? chip('direct','直接指定·'+usage.total+' 条'):'')+
    (usage.folders ? chip('folders','直接指定·'+usage.folders+' 个目录'):'')+'</div>';
}

const usageText=usage=>Object.entries(channels).filter(([id])=>usage[id])
  .map(([id,name])=>name+' '+usage[id]+' 条').join('、');

function changes(from,to) {
  const before=new Set(from),after=new Set(to);
  return {added:to.filter(id=>!before.has(id)),removed:from.filter(id=>!after.has(id))};
}

// HD-GROUP-ENTRY · 直接读取本组的环境决定，与引用本组的普通词条分开。
function environmentLabel(data,g) {
  const {count,localOnly,memberIds}=environmentUsage(data,groupTarget(g));
  if(!count && !localOnly)return '';
  return !memberIds.length?'环境暂停':localOnly?'只用本地':'环境 · '+count;
}

function memberConflict(data,group,memberIds) {
  return memberClockConflict(data,group,memberIds) || (group?environmentConflict(data,groupTarget(group),{memberIds}):'');
}

export function groupImpactMessage(action,group,usage,next) {
  const references=[usage.total && `${usage.total} 条词条（${usageText(usage)}）`,usage.folders && usage.folders+' 个目录',
    usage.calendarBindings && usage.calendarBindings+' 处共用此历法'].filter(Boolean);
  const used=references.length ? '关联 '+references.join('、')+'。' :
    usage.calendarRules ? (action==='delete'?'组合的历法设置会撤销，成员改用当地其余设置。':'成员变化也会影响当地历法。') : usage.environment?'':'此组合暂无引用。';
  const sync=usage.environment?'本组环境调整将随成员变化。':'';
  if (action==='delete') {
    const keep=references.length ? (group.memberIds?.length===0?'原范围继续暂停，直到重新指定地区。':'将改为直接指定当前成员，适用范围保持不变。') : '';
    return used+keep+(usage.environment?'本组的环境调整将撤销，原稿保留。':'')+'地区和地点都会保留。';
  }
  if (action==='restore') return used+'将恢复内置名称和成员。'+(references.length?'适用范围将同步更新。':'')+sync;
  const {added,removed}=changes(group.memberIds,next.memberIds);
  if(!next.memberIds.length)return '清空后此组合暂不生效。'+used+(usage.environment?'本组环境调整也会暂停。':'')+'重新勾选成员后恢复。';
  const diff=[added.length && '增加 '+added.length+' 个',removed.length && '移除 '+removed.length+' 个'].filter(Boolean).join('，');
  return (diff ? `成员${diff}，调整后共 ${next.memberIds.length} 个。` : '仅修改组合名称。')+
    used+(diff && references.length ? '适用范围将同步更新。' : '')+(diff?sync:'');
}

function groupChanged(old,draft) {
  if (!draft) return false;
  if (draft.name!==(old?.name || '')) return true;
  const {added,removed}=changes(old?.memberIds || [],draft.memberIds);
  return Boolean(added.length || removed.length);
}

async function writeGroup(ui,panel,current,payload,ask=ui.ask) {
  const {action}=payload;
  if (action==='save' && (!payload.name || !current && !payload.memberIds.length)) {
    if (!payload.name) panel.querySelector('[data-rg-name]')?.focus();
    throw Error(!payload.name?'请填写组合名称':'请至少选择一个地区或地点');
  }
  if (current) {
    const conflict=action==='save' && memberConflict(ui.engine.data,current,payload.memberIds);
    if(conflict)throw Error(conflict);
    const usage=regionGroupUsage(ui.engine.data,current.id);
    usage.environment=environmentLabel(ui.engine.data,current);
    if (action!=='save' || usage.total || usage.folders || usage.calendarRules || usage.environment) {
      const verb={save:'保存修改',delete:'删除组合',restore:'恢复内置'}[action];
      const choice=await ask({title:verb+' · '+current.name,message:groupImpactMessage(action,current,usage,payload),
        choices:[{id:'cancel',label:'取消'},{id:'apply',label:verb,primary:true}]});
      if (choice!=='apply') return null;
    }
  }
  panel.inert=true;
  try {return await ui.bridge.session.runtime.saveRegionGroup(payload);}
  finally {panel.inert=false;}
}

function groupRows(rows,view,data) {
  const query=normalizeSearchText(view.query);
  const number=scopeNumberQuery(view.query);
  const matches=rows.filter(g=>(!view.memberId || g.memberIds.includes(view.memberId)) &&
    (number?g.shortNumber===number:!query || normalizeSearchText(g.shortNumber).includes(query) || normalizeSearchText(g.name).includes(query) ||
      g.memberIds.some(id=>normalizeSearchText(regionMember(data,id)?.name || '').includes(query))));
  return matches.map(g=>{
    const status=environmentLabel(data,g);
    return control('select',
    `<span class="lj-rg-name" title="${esc(g.shortNumber)}">${esc(g.name)}<small class="lj-rg-code">${esc(g.shortNumber)}</small></span><span class="lj-rg-type">${sourceName(g)}${status?'<span class="lj-rg-setting">'+status+'</span>':''}</span>`+
    (g.memberIds.length ? `<span class="lj-rg-total">· ${g.memberIds.length} 处</span>` : '<span class="lj-rg-total is-empty">缺少成员</span>'),
    `data-rg-id="${esc(g.id)}" aria-pressed="${g.id===view.id}"`,'lj-rg-item');
  }).join('') ||
    '<p class="lj-empty">'+(query?'没有匹配的组合':view.memberId?'此地点已不在任何组合中':'尚未建立地区组合')+'</p>';
}

const groupSearch=query=>`<div class="lj-rg-search"><input type="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" value="${esc(query)}" placeholder="搜组合、成员或短号" aria-label="搜组合、成员或短号"><button type="button" data-rg-clear class="lj-search-clear-btn lj-nav-back-accent" aria-label="清空搜索" title="清空搜索"${query?'':' hidden'}>×</button></div>`;
function bindSearch(panel,view,draw) {
  const input=panel.querySelector('.lj-rg-search input'),clear=panel.querySelector('[data-rg-clear]');
  input.oninput=()=>{view.query=input.value;view.top=0;clear.hidden=!input.value;draw();};
  clear.onclick=()=>{input.value='';input.oninput();input.focus();};
}

// LJ-PILOT-GROUP · 现成组合在调用处选，增改复用当前地区页。
function chooseGroup(ui,id,source) {
  const doc=ui.doc || document;
  if (doc.querySelector('dialog[data-rg-editor]')) return null;
  const data=ui.engine.data,rows=regionGroups(data);
  const view={id,query:''};
  const dialog=doc.createElement('dialog');
  dialog.dataset.rgEditor='pick';
  const form=doc.activeElement?.closest('.lj-material-editor') || [...doc.querySelectorAll('.lj-material-editor')].find(el=>el.clientHeight);
  const position=()=>{
    if(!form?.clientHeight)return;
    const {x,y,width,height}=form.getBoundingClientRect();
    Object.assign(dialog.style,{left:x+'px',top:y+'px',width:width+'px',height:height+'px'});
  };
  const observer=form && new doc.defaultView.ResizeObserver(position);
  if(form)observer.observe(form);
  dialog.setAttribute('aria-label','选择地区组合');
  dialog.innerHTML=`<section class="lj-region-groups is-choosing">
    <header class="lj-rg-head"><h3>选择地区组合<span class="lj-rg-origin">用于${esc(source.target)}${source.name?' · '+esc(source.name):''}</span></h3>
    ${control('close','×','aria-label="关闭组合选择"')}</header>
    <aside class="lj-rg-side">${groupSearch('')}<div class="lj-rg-list"></div></aside>
    <article class="lj-rg-main" hidden></article>
    <footer class="lj-rg-head"><span role="status"></span>${control('use','选用组合','','primary')}</footer></section>`;
  const list=dialog.querySelector('.lj-rg-list'),main=dialog.querySelector('article');
  const use=dialog.querySelector('[data-rg=use]');
  const selection=()=>list.querySelector('[aria-pressed=true]') && rows.find(g=>g.id===view.id);
  let shown;
  function draw() {
    list.innerHTML=groupRows(rows,view,data);
    list.scrollTop=view.top || 0;
    show();
  }
  function show() {
    const g=selection();
    use.disabled=!g?.memberIds.length;
    main.hidden=!g;
    dialog.querySelector('[role=status]').textContent=g?(g.memberIds.length?'已选 · '+g.name:'这个组合还没有成员'):'选择一组查看成员';
    if (g===shown && main.hasChildNodes()) return;
    shown=g;
    main.innerHTML=g?`<h4>${esc(g.name)} · ${esc(g.shortNumber)} · ${g.memberIds.length} 处</h4><div class="lj-rg-body">`+
      g.memberIds.map(key=>{
        const member=regionMember(data,key);
        return `<div class="lj-rg-choice-path"><span data-region-trail="${esc(key)}">${esc(member.path || member.name)}</span>${member.available?'':' · 未载入'}</div>`;
      }).join('')+'</div>':'';
    if (g) paintMemberPaths(main,ui);
  }
  bindSearch(dialog,view,draw);
  doc.body.append(dialog);position();dialog.showModal();
  draw();
  list.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
  dialog.querySelector('input').focus({preventScroll:true});
  return new Promise(resolve=>{
    const finish=g=>{observer?.disconnect();dialog.close();dialog.remove();resolve(g);};
    dialog.oncancel=event=>{event.preventDefault();finish(null);};
    dialog.onclick=event=>{
      const btn=event.target.closest('[data-rg]');
      if(!btn || btn.disabled)return;
      if(btn.dataset.rg==='select'){
        view.id=btn.dataset.rgId;
        for(const row of list.querySelectorAll('[data-rg-id]'))row.setAttribute('aria-pressed',String(row===btn));
        show();
        showChange(main);
        pointNext(use);
      }else finish(btn===use?selection():null);
    };
  });
}

// LJ-PAPER-GROUPS · 组合只借用当前目录的勾选状态，原列表、详情和树保留原位。
export function mountRegionGroups(ui,root,{beforeOpen,returnToTree,locateMember,showMembers,leaveMember,readDirectory,showDirectory,keepDirectory}) {
  ui.editRegionGroup=(id,source)=>visit(id,source);
  ui.chooseRegionGroup=(id,source)=>chooseGroup(ui,id,source);
  const desktop=ui.layout==='desktop';
  const page=desktop?root.querySelector('.loc10-body'):root;
  const entry=root.querySelector(desktop?'.loc10-pagehead .loc10-pagetitle':'#openRegionDrawer');
  const browse=control('tree','地区浏览','aria-pressed="true"','lj-rg-browse');
  const combo=control('open',desktop?'地区组合 <em></em>':'<span>地区</span>组合','aria-label="地区组合" aria-pressed="false"','lj-rg-entry');
  if(desktop) entry.innerHTML=browse+combo;
  else entry.insertAdjacentHTML('afterend',combo);
  const anchor=desktop?entry:entry.nextElementSibling;
  anchor.insertAdjacentHTML('afterend',control('calendar-home','<span>地区与</span>历法 ↗',
    'aria-label="地区与历法" aria-haspopup="dialog" hidden','lj-region-calendar-entry'));
  const home=root.querySelector('[data-rg="calendar-home"]'), tab=root.querySelector('.lj-rg-entry');
  const panel=root.ownerDocument.createElement('section');
  panel.className='lj-rg-bar';
  panel.setAttribute('aria-label','地区组合');
  panel.hidden=true;
  if(desktop) entry.parentElement.after(panel);
  else entry.closest('.region-search').append(panel);
  const scroll=root.querySelector(desktop?'#loc10List':'.region-list-scroll');
  const detail=desktop && root.querySelector('#loc10DetailBody');
  let draft=null,busy=false,rows=[],cachedData,view,editing=false,countsFor,lastGroup,partial=new Set(),marked=new Set();
  const data=()=>ui.engine.data;
  const author=()=>interfaceMode(ui)==='author';
  const group=()=>rows.find(g=>g.id===view?.id);
  const current=()=>draft || group();
  const get=s=>panel.querySelector(s);
  const list=()=>get('.lj-rg-list');
  let trip=null;
  async function visit(id,source={target:'词条'}) {
    const doc=root.ownerDocument;
    if(!author() || busy || trip || doc.querySelector('dialog[data-rg-editor]'))return null;
    const item=id && regionGroups(data()).find(row=>row.id===id);
    if(id && !item)return null;
    readPosition();
    const directory=await keepDirectory();
    const {state}=ui;
    const previous={view:state.regionGroupView,draft,editing,lastGroup,hidden:root.hidden,active:root.classList.contains('active'),
      linked:state.linkedMaterial,place:state.placeEditor,selected:state.selected,id:state.selectedId,regionCode:state.regionCode,
      browser:state.browser,read:detail?.scrollTop,focus:doc.activeElement};
    if(previous.place){ui.placeEditor.suspend();delete state.placeEditor;}
    delete state.linkedMaterial;
    const dialog=doc.createElement('dialog');
    dialog.dataset.rgEditor='visit';
    dialog.setAttribute('aria-label',(item?'编辑':'新建')+'地区组合 · 来自'+source.target);
    root.replaceWith(dialog);
    dialog.append(root);
    root.hidden=false;
    root.classList.add('active');
    dialog.showModal();
    const directoryView=previous.view?.directory || directory.origin;
    const start=previous.linked ? {...directoryView,query:'',categoryId:'',offset:0,selectedId:null}:directoryView;
    state.regionGroupView={id:id || '',query:'',only:false,borrowed:true,directory:start};
    editing=true;
    const selected=!item && source.memberId ? [source.memberId] : [];
    draft={id,name:item?.name || '',memberIds:[...(item?.memberIds || selected)]};
    return new Promise(resolve=>{
      const finish=async value=>{
        if(!trip)return;
        trip=null;
        const wasInert=root.inert;
        root.inert=true;
        const returnToPosition=directory.restore();
        state.regionGroupView=previous.view;
        state.linkedMaterial=previous.linked;
        draft=previous.draft;
        editing=previous.editing;
        lastGroup=previous.lastGroup;
        try{
          render(true);
          if(!previous.view?.only) await showDirectory(directory.origin);
          else await showMembers(current(),previous.view);
        }finally{
          dialog.close();
          dialog.replaceWith(root);
          root.hidden=previous.hidden;
          root.classList.toggle('active',previous.active);
          root.inert=wasInert;
          Object.assign(state,{selected:previous.selected,selectedId:previous.id,browser:previous.browser,regionCode:previous.regionCode});
          if(previous.place){state.placeEditor=previous.place;ui.placeEditor.render();}
          returnToPosition();
          if(!root.hidden)scroll.scrollTop=previous.view?.only?previous.view.detailTop || 0:directory.origin.scrollTop;
          if(detail)detail.scrollTop=previous.read;
          if(previous.focus?.isConnected)previous.focus.focus({preventScroll:true});
          resolve(value);
        }
      };
      trip={source,finish,initial:!item && selected.length?{name:'',memberIds:selected}:null};
      dialog.oncancel=event=>{event.preventDefault();void endVisit('back');};
      render(true);
      showDirectory(start).then(()=>{
        if(!trip)return;
        const initial=item?root.querySelector('.loc10-search input, #regionSearch'):get('[data-rg-name]');
        initial?.focus({preventScroll:true});
      }).catch(error=>{ui.notify(error.message,'error');void finish(null);});
    });
  }
  async function endVisit(action){
    if(!trip || busy)return;
    if(action==='back' || action==='discard'){
      busy=true;
      try{
        action=isDirty()?await ui.ask({
          title:'地区组合还没保存',
          message:'返回'+trip.source.target+'时，原来的填写内容会保留。',
          choices:[
            {id:'cancel',label:'继续编辑'},
            {id:'discard',label:'放弃组合修改'},
            {id:'save',label:'保存组合并返回',primary:true}
          ]
        }):'discard';
      }finally{busy=false;}
    }
    if(action==='discard')return trip.finish(null);
    if(action!=='done' && action!=='save')return;
    const payload={action:'save',id:draft.id,name:draft.name.trim(),memberIds:[...draft.memberIds]};
    if(!isDirty() && draft.id)return trip.finish({...payload});
    busy=true;
    try{
      const result=await writeGroup(ui,panel,group(),payload);
      if(result)await trip.finish({id:result.id,name:payload.name,memberIds:payload.memberIds});
    }catch(error){
      if(trip){
        get('[data-rg-status]').textContent=!payload.memberIds.length && payload.name?memberStep().message:error.message;
        const target=!payload.name?get('[data-rg-name]'):!payload.memberIds.length?memberStep().target:get('[data-rg-status]');
        pointNext(target);
      }
    }finally{busy=false;if(!trip)updateStatus();}
  }
  function readPosition() {
    if(!view)return;
    if(list()?.clientHeight)view.top=list().scrollTop;
    if(view.only){
      if(scroll.clientHeight)view.detailTop=scroll.scrollTop;
      if(detail?.clientHeight)view.readTop=detail.scrollTop;
    }else if(readDirectory)view.directory=readDirectory();
  }
  function clearEditor() {
    if(editing && !draft?.id && view){view.id=view.previous || '';delete view.previous;}
    draft=null;editing=false;
  }
  const isDirty=()=>groupChanged(group() || trip?.initial,draft);
  function drawList() {
    list().innerHTML=groupRows(rows,view,data());
    list().scrollTop=view.top || 0;
  }
  function menu(show) {
    const box=get('.lj-rg-menu');
    if(!box)return;
    if(!show && !box.hidden)view.top=list().scrollTop;
    box.hidden=!show;
    const trigger=get('[data-rg="list"]');
    trigger.setAttribute('aria-expanded',String(show));
    if(show){
      stopCue(trigger);
      list().scrollTop=view.top || 0;
      get('.lj-rg-search input').focus({preventScroll:true});
    }
  }
  function paintMarks(){
    for(const box of root.querySelectorAll('[data-rg="toggle"]')){
      const id=box.dataset.rgId;
      box.setAttribute('aria-checked',marked.has(id)?'true':partial.has(id)?'mixed':'false');
    }
  }
  function markMembers(){
    const ids=current()?.memberIds || [];
    marked=new Set(ids);
    const parents=partial=new Set();
    const catalog=ui.bridge.catalog;
    for(const id of ids){
      let parent=regionMember(data(),id).parentId;
      while(parent && !parents.has(parent)){
        parents.add(parent);
        parent=regionMember(data(),parent).parentId;
      }
    }
    paintMarks();
    if(catalog?.navigationPath && ids.length){
      Promise.all(ids.map(id=>catalog.navigationPath(id,{directory:true}).catch(()=>[]))).then(paths=>{
        if(parents!==partial || !view)return;
        for(const path of paths)for(const node of path.slice(0,-1))parents.add(node.id);
        paintMarks();
      });
    }
  }
  function checkbox(row,tree=false){
    if(!view || !current() || row.isNavigation || row.browseOnly || ['navigation-region','browse-unassigned'].includes(row.kind))return '';
    const checked=marked.has(row.id),state=checked?'true':partial.has(row.id)?'mixed':'false';
    const label=trip?.source.calendar || regionMemberIncludesChildren(data(),row)?'含下辖':'仅本处';
    const title=esc((row.name || row.label || row.id)+' · '+(trip?.source.calendar?'下辖沿用本处历法':label));
    return '<button type="button" class="lj-rg-check" role="checkbox" data-rg="toggle" data-rg-id="'+esc(row.id)+'" aria-checked="'+state+
      '" aria-label="'+title+'" title="'+title+'"'+(author()?'':' disabled')+'>'+(tree?'':'<small>'+label+'</small>')+'</button>';
  }
  function memberStep(){
    const visible=selector=>[...root.querySelectorAll(selector)].find(node=>node.getClientRects().length && !node.disabled);
    const choice=visible('#loc10List [data-rg=toggle],#regionList [data-rg=toggle],.loc10-tree [data-rg=toggle]');
    if(choice)return {message:'至少勾一处',target:choice};
    const next=visible('#loc10List .lj-rg-member [data-enter],#regionList .lj-rg-member [data-enter]');
    if(next)return {message:'点行尾数字，至少勾一处',target:next};
    return {message:'搜地区，至少勾一处',target:root.querySelector('.loc10-search input, #regionSearch')};
  }
  function updateStatus(){
    if(!view || panel.hidden)return;
    const dirty=isDirty(),count=current()?.memberIds.length || 0;
    const incomplete=editing && (!draft.name.trim() || !count && !draft.id);
    const conflict=dirty && memberConflict(ui.engine.data,group(),draft.memberIds);
    const warning=get('[data-rg-conflict]');
    if(warning)warning.textContent=conflict || '';
    const status=get('[data-rg-status]');
    if(status){
      status.textContent=incomplete?(!draft.name.trim()?'待填组合名':memberStep().message):conflict || (dirty?(count?'未保存':'清空后暂停'):'');
      status.classList.toggle('is-dirty',dirty || !!incomplete);
    }
    const mark=get('[data-rg-mark]');
    if(mark){mark.textContent=draft.name.trim()?'✓':'必';mark.classList.toggle('is-set',!!draft.name.trim());}
    const save=get('[data-rg=save]');
    if(save){
      saveLabel(save,editing?'保存':dirty?'保存组合':'✓ 已同步',dirty);
      save.disabled=busy || !!conflict || (!dirty && !editing);
      save.classList.toggle('is-dirty',dirty && !incomplete);
    }
    const done=get('[data-rg=done]');
    if(done){
      done.disabled=busy || !!conflict || (!dirty && !!draft?.id);
      done.classList.toggle('is-dirty',dirty && !incomplete);
    }
    const discard=get('[data-rg=discard]');
    if(discard && !editing)discard.hidden=!dirty;
    const only=get('[data-rg=only]');
    if(only){
      only.disabled=!count && !view.only;
      const next='只看已勾 · '+count;
      if(only.textContent!==next){
        const changed=only.dataset.count!=null;
        only.textContent=next;only.dataset.count=String(count);
        if(changed)showChange(only);
      }
      only.setAttribute('aria-pressed',String(Boolean(view.only)));
    }
    for(const n of panel.querySelectorAll('[data-rg-total]'))n.textContent=count+' 处';
    const selected=list()?.querySelector('[aria-pressed=true] .lj-rg-total');
    if(selected)selected.textContent='· '+count+' 处';
  }
  function refreshMembers(){
    updateStatus();
    markMembers();
    if(view.only && current())showMembers?.(current(),view).catch(error=>ui.notify(error.message,'error'));
  }
  function channelMarkup(g){
    if(!g)return '';
    const usage=regionGroupUsage(data(),g.id);
    const labels={TN:'天气',EV:'节庆',IN:'场馆',EX:'街区'};
    const link=(layer,count,role)=>count?'<span class="lj-rg-channel">'+
      control('materials',jumpLabel('region','package',labels[layer]+(role==='folder'?'目录':'')+' · '+count),
        'data-rg-channel="'+layer+'" data-rg-role="'+role+'" aria-label="查看'+channels[layer]+' · '+count+(role==='folder'?' 个目录':' 条')+'"')+'</span>':'';
    const links=Object.keys(channels).map(layer=>link(layer,usage.foldersByLayer[layer],'folder')+link(layer,usage[layer],'subject')).join('');
    const calendars=materialCalendarChoices(data(),g.id);
    const name=calendars.length>1?'成员用 '+calendars.length+' 套历法':calendarPresetTitle(calendars[0]);
    const calendar=canEditRegionCalendar(ui) && ui.openRegionCalendar ? control('calendar',
      esc(name)+' ↗','aria-haspopup="dialog" title="地区与历法 · '+esc(calendars.map(c=>c.label).join('、'))+'"'):'';
    return links || calendar ? '<nav class="lj-rg-summary" aria-label="已关联">'+
      (links?'<span class="lj-rg-channel"><span>使用这组</span></span>'+links:'')+calendar+'</nav>':'';
  }
  function environmentMarkup(g){
    if(!g || !author())return '';
    const status=environmentLabel(data(),g);
    return control('environment',jumpLabel('region','package','调整环境'),
      'data-rg-id="'+esc(g.id)+'" title="'+esc(g.name)+(status?' · '+status:'')+'"','primary');
  }
  function drawBar(){
    const g=group();
    if(editing){
      const target=trip?.source.target;
      const label=target?'← 返回'+target:'← 返回';
      const action=target?control('done','保存组合并返回'+esc(target),'','primary'):
        control('done','保存并返回')+control('save','保存','','primary');
      panel.innerHTML='<article class="lj-rg-main lj-rg-edit"><div class="lj-rg-head">'+control(trip?'discard':'back',esc(label),'','lj-nav-back-accent')+
        '<label>'+(draft.id?'组合名':'新组合')+'<i data-rg-mark></i><input data-rg-name aria-required="true" aria-label="组合名称" value="'+esc(draft.name)+'" placeholder="例：沿河各区" autocomplete="off"></label>'+
        control('only','只看已勾','aria-pressed="false"')+
        '<div class="lj-rg-tools"><span data-rg-status role="status"></span>'+action+'</div></div></article>';
      get('[data-rg-name]').oninput=event=>{
        const filled=!!draft.name.trim();
        draft.name=event.target.value;updateStatus();
        if(!filled && draft.name.trim()){
          showChange(get('[data-rg-mark]'));
          pointNext(draft.memberIds.length?get(trip?'[data-rg=done]':'[data-rg=save]'):memberStep().target);
        }
      };
      refreshMembers();
      return;
    }
    const manage=author()?(!view.memberId?control('add','＋新建组合'):'')+(g?control('edit','改名')+
      (g.builtin?g.modified?control('restore','恢复内置'):'':control('delete','删除这个组合','','is-danger')):''):'';
    const title=g?esc(g.name):view.memberId?esc(view.memberName)+' · 所属组合':author()?'选择或新建组合':'选择地区组合';
    const setting=g && author() && environmentLabel(data(),g);
    const label='<h3>'+title+'</h3>'+(g?'<small><span>'+sourceName(g)+' · </span>'+esc(g.shortNumber)+'<span> · <span data-rg-total></span></span></small>':'')+
      (setting?'<span class="lj-rg-setting">'+setting+'</span>':'')+' ▾';
    const actions=g?control('only','只看已勾')+(author()?control('discard','放弃修改','hidden','lj-nav-back-accent')+control('save','✓ 已同步'):''):'';
    panel.innerHTML='<article class="lj-rg-main"><div class="lj-rg-head lj-rg-body">'+
      '<div class="lj-rg-side">'+(!view.memberId || g?'<span>当前组合</span>':'')+control('list',label,'aria-expanded="false" title="'+title+'"')+
      '<div class="lj-rg-menu" hidden>'+groupSearch(view.query)+'<div class="lj-rg-list"></div>'+
      (manage?'<div class="lj-rg-actions">'+manage+'</div>':'')+'</div></div>'+
      environmentMarkup(g)+channelMarkup(g)+'<div class="lj-rg-tools">'+actions+'</div>'+
      '<span data-rg-conflict role="status"></span></div></article>';
    bindSearch(panel,view,drawList);drawList();
    refreshMembers();
    if(!g && view.memberId)menu(true);
  }
  function render(force=false) {
    const previous=view;
    if(countsFor!==data()){
      countsFor=data();
      if(desktop)tab.querySelector('em').textContent=regionGroups(countsFor).length;
    }
    view=ui.state.regionGroupView;
    home.hidden=Boolean(trip) || !canEditRegionCalendar(ui) || !ui.openRegionCalendar || Boolean(ui.state.linkedMaterial);
    panel.parentElement.classList.toggle('lj-region-groups',Boolean(view));
    if(!desktop)scroll.classList.toggle('lj-region-groups',Boolean(view));
    page.classList.toggle('lj-rg-active',Boolean(view));
    panel.hidden=!view;
    tab.setAttribute('aria-pressed',String(Boolean(view)));
    if(desktop)entry.querySelector('[data-rg=tree]').setAttribute('aria-pressed',String(!view));
    else{
      tab.dataset.rg=view?'tree':'open';
      tab.textContent=view?'← 浏览':'组合';
      tab.setAttribute('aria-label',view?'返回地区浏览':'地区组合');
    }
    if(!view){
      if(previous){clearEditor();panel.replaceChildren();}
      return false;
    }
    const same=view===previous && view.layout===ui.layout;
    if(force || !same || cachedData!==data() || panel.dataset.author!==String(author())){
      if(same)readPosition();
      view.layout=ui.layout;
      cachedData=data();
      panel.dataset.author=String(author());
      rows=regionGroups(cachedData);
      if(!group() && !draft){
        // LJ-PILOT-GROUP-CHOICE · 首次打开指向选择键，只记住本人选过的那一组。
        view.id=view.memberId?'':rows.find(r=>r.id===lastGroup)?.id || '';
        if(!view.id)view.only=false;
      }
      drawBar();
    }
    return Boolean(view.only);
  }
  async function persist(action,returnAfter=true,ask=ui.ask) {
    if (busy || !author()) return false;
    const current=group();
    const saving=action==='save';
    if (saving && (!draft || !isDirty() && draft.id)) return true;
    if (!saving && (!current || (action==='delete' ? current.builtin : !current.builtin || !current.modified))) return false;
    const payload=saving ? {action,id:draft.id,name:draft.name.trim(),memberIds:[...draft.memberIds]} : {action,id:current.id};
    busy=true;
    readPosition();
    try {
      const result=await writeGroup(ui,panel,current,payload,ask);
      if (!result) return false;
      const keepName=editing && saving && !returnAfter;
      clearEditor();
      view.id=action==='delete'?'':result.id;
      lastGroup=view.id;
      if (saving && !current) {view.query='';view.top=0;}
      if (keepName) {editing=true;draft={id:result.id,name:payload.name,memberIds:payload.memberIds};}
      render(true);
      if (!view.only) await showDirectory?.(view.directory);
      if(saving){busy=false;updateStatus();}
      ui.notify({save:'地区组合已保存',restore:'已恢复内置组合',delete:'地区组合已删除'}[action],
        '',saving && !returnAfter?get('[data-rg=save]'):null,'已保存');
      return true;
    } catch(error) {
      if(get('[data-rg-status]')){
        const message=get('[data-rg-status]');
        message.textContent=draft.name.trim() && !draft.memberIds.length?memberStep().message:error.message;
        pointNext(!draft.name.trim()?get('[data-rg-name]'):!draft.memberIds.length?memberStep().target:message);
      }else ui.notify(error.message,'error');
      return false;
    } finally {
      busy=false;
      if(!saving)updateStatus();
    }
  }
  async function leave(ask=ui.ask) {
    if (busy) return false;
    if (!draft) {readPosition();return true;}
    const answer=isDirty()?await confirmTextDraftExit(ui,0,ask):'discard';
    if (answer==='save') return persist('save',true,ask);
    if (answer!=='discard') return false;
    clearEditor();
    drawBar();
    if(!group())await showDirectory?.(view.directory);
    return true;
  }
  async function close() {
    if (!ui.state.regionGroupView) return true;
    if (await leaveMember?.()===false) return false;
    if (!await leave()) return false;
    lastGroup=view?.id;
    delete ui.state.regionGroupView;
    render();
    return true;
  }
  async function open(id,member) {
    if (id && ui.state.regionGroupReturn?.id===id) return ui.triggerContextReturn();
    if (view && await leaveMember?.()===false) return false;
    if (!await leave() || (!view && !await beforeOpen())) return false;
    if (ui.state.regionGroupReturn) {delete ui.state.regionGroupReturn;ui.renderContextReturn?.();}
    const old=ui.state.regionGroupView;
    const directory=old?.directory || readDirectory?.();
    ui.state.regionGroupView=id && old?.id===id && !member ? old : {id:id || '',query:old?.query || '',top:old?.top || 0,
      directory,only:Boolean(id),selectedId:id?null:directory?.selectedId,...(member && {memberId:member.id,memberName:member.name})};
    render(true);
    if (!view.only) await showDirectory?.(directory);
    if(!group() && !member && get('.lj-rg-menu')?.hidden)pointNext(get('[data-rg=list]'));
    else if(group() && author())pointNext(get('[data-rg=environment]'));
    return true;
  }
  async function only(show){
    readPosition();
    view.only=show;
    if(show){
      view.selectedId=view.directory?.selectedId;
      const index=current().memberIds.indexOf(view.selectedId);
      view.offset=Math.floor(Math.max(0,index)/48)*48;
      view.detailTop=0;
      view.readTop=detail?.scrollTop || 0;
      await showMembers?.(current(),view,{reveal:index>=0});
    }else{
      view.selectedId=view.directory?.selectedId;
      await showDirectory?.(view.directory);
    }
    updateStatus();
  }
  function toggle(id){
    if(!author() || !current())return;
    const g=group(),first=!isDirty() || !draft?.memberIds?.length;
    draft ||= {id:g.id,name:g.name,memberIds:[...g.memberIds]};
    const i=draft.memberIds.indexOf(id);
    if(i>=0)draft.memberIds.splice(i,1);
    else{
      const row=ui.bridge.catalog?.get?.(id);
      if(row)rememberRegionMember(data(),row);
      draft.memberIds.push(id);
    }
    if(!editing && !isDirty())draft=null;
    if(view.only)readPosition();
    refreshMembers();
    const checked=[...root.querySelectorAll('[data-rg=toggle]')].find(b=>b.dataset.rgId===id && b.clientHeight);
    showChange(checked?.closest('.lj-row') || checked);
    if(first && isDirty() && draft.name.trim() && draft.memberIds.length)pointNext(get(trip?'[data-rg=done]':'[data-rg=save]'));
  }
  async function act(button) {
    const {rg:action,rgId:id,rgChannel:layer}=button.dataset;
    if (busy || button.disabled) return;
    if(trip && ['back','discard','done','save','tree','open'].includes(action))return endVisit(action==='tree'||action==='open'?'back':action);
    if(trip && action==='member'){
      if(view.only)await only(false);
      const member=await ui.bridge.catalog.browseNode(id);
      if(member)return locateMember(id,draft.name,true);
      return;
    }
    if (action==='calendar-home' && author()) return ui.openRegionCalendar();
    if (action==='groups' || action==='direct' || action==='folders') return ui.showPlaceReferences(button.dataset.rgPlace,action);
    if (action==='open') return view && !id ? (editing?leave():menu(get('.lj-rg-menu').hidden)) : open(id);
    if (action==='list') return menu(get('.lj-rg-menu').hidden);
    if (action==='toggle') return toggle(id);
    if (action==='only') {
      if (await leaveMember?.()!==false)return only(!view.only);
      return;
    }
    if (action==='tree') {
      if(!view)return;
      const source=view.memberId;
      if (await close()) return returnToTree(source);
      return;
    }
    if (action==='member') {
      if(!await leave())return;
      readPosition();
      if(group())return locateMember(id,group().name);
      return;
    }
    if (action==='calendar' && author()) {readPosition();return ui.openRegionCalendar(group().id);}
    if (action==='materials' || action==='environment') {
      const environment=action==='environment';
      if(environment && !author())return;
      if(await leaveMember?.()===false || !await leave())return;
      readPosition();
      const target=group(),saved={...view};
      if (!await ui.showRegionGroupMaterials(target.id,environment?'TN':layer,environment?'environment':button.dataset.rgRole,environment?view.selectedId:undefined)) return false;
      ui.pushContextReturn?.({sourcePage:'region',activeOnPage:'package',targetName:target.name,
        label:'返回地区组合 · '+target.name,onReturn:async()=>{
          if(!await ui.showPage('region'))return false;
          ui.state.regionGroupView=saved;
          render(true);
          if(!view.only)await showDirectory?.(view.directory);
          if(environment)showChange(get('[data-rg=environment]'));
          return true;
        }});
      return true;
    }
    if (action==='back') return leave();
    if (action==='discard') {clearEditor();drawBar();return;}
    if (await leaveMember?.()===false) return;
    if (action==='prev' || action==='next') {
      view.offset=(view.offset || 0)+(action==='next'?48:-48);
      view.detailTop=view.readTop=0;view.selectedId=null;
      return showMembers(current(),view);
    }
    if (action==='select' || action==='add' && author()){
      if (!await leave()) return;
      readPosition();
      const first=!group();
      if(action==='select'){
        view.id=id;lastGroup=id;
        view.detailTop=view.readTop=view.offset=0;
        if(view.only)view.selectedId=null;
      }else{
        if(view.only)await only(false);
        view.previous=view.id;
        view.id='';
        editing=true;
        draft={name:'',memberIds:[]};
      }
      drawBar();
      if(first)await showDirectory?.(view.directory);
      if(action==='select' && author())pointNext(get('[data-rg=environment]'));
      get('[data-rg-name]')?.focus();
      return;
    }
    if (action==='edit' && author()) {
      readPosition();
      const g=group();
      draft ||= {id:g.id,name:g.name,memberIds:[...g.memberIds]};
      editing=true;
      drawBar();
      get('[data-rg-name]').select();
      return;
    }
    if(action==='delete' || action==='restore'){
      if(!await leave())return;
      menu(false);
    }
    return persist(action==='done'?'save':action,action!=='save');
  }
  const click=event=>{
    const button=event.target.closest('[data-rg]');
    if (button) act(button).catch(error=>ui.notify(error.message,'error'));
  };
  root.addEventListener('click',click);

  const dismiss=event=>{
    if(!view)return;
    if(!event.target.closest('.lj-rg-side'))menu(false);
  };
  root.ownerDocument.addEventListener('pointerdown',dismiss,true);
  const keydown=event=>{
    if(!view || ui.state.placeEditor)return;
    if(event.key==='Escape'){
      if(!get('.lj-rg-menu')?.hidden && get('.lj-rg-menu')){menu(false);get('[data-rg=list]').focus();return;}
    }
    if (draft && (event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='s') {
      event.preventDefault();
      if (!event.isComposing) {
        if(trip)void endVisit('done');
        else void persist('save',false);
      }
    }
  };
  root.addEventListener('keydown',keydown);
  return {open,close,leave,render,readPosition,checkbox,only,updateStatus,
    destroy(){
      root.removeEventListener('click',click);
      root.removeEventListener('keydown',keydown);
      root.ownerDocument.removeEventListener('pointerdown',dismiss,true);
      clearEditor();panel.remove();
    }};
}
