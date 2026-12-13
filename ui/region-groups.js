import {esc,confirmTextDraftExit} from './dom.js';
import {jumpLabel} from './jump-label.js';
import {interfaceMode} from '../src/ui-preferences.js';
import {normalizeSearchText} from '../src/search-text.js';
import {directPlaceAreas,regionMemberIncludesChildren,groupsForPlace,regionGroups,regionGroupUsage,regionMember} from '../src/region-groups.js';
import {mountRegionMemberPicker,paintMemberPaths} from './region-member-picker.js';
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

export function groupImpactMessage(action,group,usage,next) {
  const references=[usage.total && `${usage.total} 条词条（${usageText(usage)}）`,usage.folders && usage.folders+' 个目录',
    usage.calendarBindings && usage.calendarBindings+' 处共用此历法'].filter(Boolean);
  const used=references.length ? '关联 '+references.join('、')+'。' :
    usage.calendarRules ? (action==='delete'?'组合的历法设置会撤销，成员改用当地其余设置。':'成员变化也会影响当地历法。') : '此组合暂无引用。';
  if (action==='delete') {
    const keep=references.length ? (group.memberIds?.length===0?'原范围继续暂停，直到重新指定地区。':'将改为直接指定当前成员，适用范围保持不变。') : '';
    return used+keep+'地区和地点都会保留。';
  }
  if (action==='restore') return used+'将恢复内置名称和成员。'+(references.length?'适用范围将同步更新。':'');
  const {added,removed}=changes(group.memberIds,next.memberIds);
  const diff=[added.length && '增加 '+added.length+' 个',removed.length && '移除 '+removed.length+' 个'].filter(Boolean).join('，');
  return (diff ? `成员${diff}，调整后共 ${next.memberIds.length} 个。` : '仅修改组合名称。')+
    used+(diff && references.length ? '适用范围将同步更新。' : '');
}

function groupChanged(old,draft) {
  if (!draft) return false;
  if (draft.name!==(old?.name || '')) return true;
  const {added,removed}=changes(old?.memberIds || [],draft.memberIds);
  return Boolean(added.length || removed.length);
}

// LJ-R80-GROUP-PURPOSE
function editMarkup(draft,source) {
  const top=source ? control('close','×','aria-label="关闭组合编辑"') : control('save','保存');
  const back=source ? '' : control('back',draft.id?'← 返回详情':'← 返回列表','','lj-nav-back-accent');
  const purpose=source ? '<span class="lj-rg-origin">来自'+esc(source.target)+(source.name?' · '+esc(source.name):'')+'</span>' : '';
  const save=source?.calendar?'保存组合并返回历法':source?jumpLabel('region','package',
    draft.id?'保存组合并返回'+source.target:'创建并用于'+source.target):'保存并返回';
  return `<header class="lj-rg-head">${back}<h3>${draft.id?'编辑组合':'新建地区组合'}${purpose}</h3>${top}</header>
    <div class="lj-rg-body lj-rg-edit">
    <label>组合名称（必填）<input data-rg-name aria-required="true" value="${esc(draft.name)}" placeholder="例：沿河各区" autocomplete="off"></label>
    <div class="lj-rg-picker"></div></div>
    <footer class="lj-rg-head"><span data-rg-status role="status"></span>${control('discard',source?'取消':'放弃修改','','lj-nav-back-accent')}${control('done',save,'','primary')}</footer>`;
}

function editMembers(main,ui,draft,update) {
  main.querySelector('[data-rg-name]').oninput=event=>{draft.name=event.target.value;update();};
  const picker=mountRegionMemberPicker(main.querySelector('.lj-rg-picker'),ui,{
    open:true,workspace:true,ids:[...draft.memberIds],onChange(ids){draft.memberIds=[...ids];update();}
  });
  if (draft.id) {
    const used=regionGroupUsage(ui.engine.data,draft.id);
    const refs=[used.total && used.total+' 条词条',used.folders && used.folders+' 个目录',used.calendarRules && '当地历法'].filter(Boolean);
    if (refs.length) main.querySelector('.lj-rg-selected h4').insertAdjacentHTML('beforeend',
      '<span class="lj-rg-usage">关联 '+refs.join(' · ')+'</span>');
  }
  update();
  return picker;
}

async function writeGroup(ui,panel,current,payload,ask=ui.ask) {
  const {action}=payload;
  if (action==='save' && (!payload.name || !payload.memberIds.length)) {
    if (!payload.name) panel.querySelector('[data-rg-name]')?.focus();
    throw Error(!payload.name?'请填写组合名称':'请至少选择一个地区或地点');
  }
  if (current) {
    const usage=regionGroupUsage(ui.engine.data,current.id);
    if (action!=='save' || usage.total || usage.folders || usage.calendarRules) {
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

const pickingForCast=ui=>Boolean(ui.state?.castPlacePick || ui.state?.castScopePick);
function groupRows(rows,view,data) {
  const query=normalizeSearchText(view.query);
  const matches=rows.filter(g=>(!view.memberId || g.memberIds.includes(view.memberId)) &&
    (!query || normalizeSearchText(g.name).includes(query) ||
      g.memberIds.some(id=>normalizeSearchText(regionMember(data,id)?.name || '').includes(query))));
  return matches.map(g=>control('select',
    `<span class="lj-rg-name">${esc(g.name)}</span><span class="lj-rg-type">${sourceName(g)}</span>`+
    (g.memberIds.length ? `<span class="lj-rg-total">成员·${g.memberIds.length}</span>` : '<span class="lj-rg-total is-empty">缺少成员</span>'),
    `data-rg-id="${esc(g.id)}" aria-pressed="${g.id===view.id}"`,'lj-rg-item')).join('') ||
    '<p class="lj-empty">'+(query?'没有匹配的组合':view.memberId?'此地点已不在任何组合中':'尚未建立地区组合')+'</p>';
}

const groupSearch=query=>`<div class="lj-rg-search"><input type="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" value="${esc(query)}" placeholder="搜索组合或成员名称" aria-label="搜索组合或成员名称"><button type="button" data-rg-clear class="lj-search-clear-btn lj-nav-back-accent" aria-label="清空搜索" title="清空搜索"${query?'':' hidden'}>×</button></div>`;
function bindSearch(panel,view,draw) {
  const input=panel.querySelector('.lj-rg-search input'),clear=panel.querySelector('[data-rg-clear]');
  input.oninput=()=>{view.query=input.value;view.top=0;clear.hidden=!input.value;draw();};
  clear.onclick=()=>{input.value='';input.oninput();input.focus();};
}

function chooseGroup(ui,id,source) {
  const doc=ui.doc || document;
  if (pickingForCast(ui) || doc.querySelector('dialog[data-rg-editor]')) return null;
  const data=ui.engine.data,rows=regionGroups(data);
  const view={id,query:''};
  const dialog=doc.createElement('dialog');
  dialog.dataset.rgEditor='pick';
  dialog.setAttribute('aria-label','选择地区组合');
  dialog.innerHTML=`<section class="lj-region-groups is-choosing">
    <header class="lj-rg-head"><h3>选择地区组合<span class="lj-rg-origin">用于${esc(source.target)}${source.name?' · '+esc(source.name):''}</span></h3>
    ${control('close','×','aria-label="关闭组合选择"')}</header>
    <aside class="lj-rg-side">${groupSearch('')}<div class="lj-rg-list"></div></aside>
    <article class="lj-rg-main"></article>
    <footer class="lj-rg-head"><span role="status"></span>${control('discard','取消','','lj-nav-back-accent')}${control('use',jumpLabel('region','package','选用并返回'+source.target),'','primary')}</footer></section>`;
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
    if (g===shown && main.hasChildNodes()) return;
    shown=g;
    main.innerHTML=g?`<h4>${esc(g.name)} · ${g.memberIds.length} 处</h4><div class="lj-rg-body">`+
      g.memberIds.map(key=>{
        const member=regionMember(data,key);
        return `<div class="lj-rg-choice-path"><span data-region-trail="${esc(key)}">${esc(member.path || member.name)}</span>${member.available?'':' · 未载入'}</div>`;
      }).join('')+'</div>':'<div class="lj-empty">选择组合查看成员</div>';
    if (g) paintMemberPaths(main,ui);
  }
  bindSearch(dialog,view,draw);
  doc.body.append(dialog);dialog.showModal();
  draw();
  list.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
  dialog.querySelector('input').focus({preventScroll:true});
  return new Promise(resolve=>{
    const finish=g=>{dialog.close();dialog.remove();resolve(g);};
    dialog.oncancel=event=>{event.preventDefault();finish(null);};
    dialog.onclick=event=>{
      const btn=event.target.closest('[data-rg]');
      if(!btn || btn.disabled)return;
      if(btn.dataset.rg==='select'){
        view.id=btn.dataset.rgId;
        for(const row of list.querySelectorAll('[data-rg-id]'))row.setAttribute('aria-pressed',String(row===btn));
        show();
      }else finish(btn===use?selection():null);
    };
  });
}

export function editRegionGroup(ui,id,source={target:'词条'}) {
  const doc=ui.doc || document;
  if (interfaceMode(ui)!=='author' || pickingForCast(ui) || doc.querySelector('dialog[data-rg-editor]')) return null;
  const current=id && regionGroups(ui.engine.data).find(row=>row.id===id);
  if (id && !current) return null;
  const draft={id,name:current?.name || '',memberIds:[...(current?.memberIds || [])]};
  const dialog=doc.createElement('dialog');
  dialog.dataset.rgEditor='';
  dialog.setAttribute('aria-label',id?'编辑组合':'新建地区组合');
  dialog.innerHTML='<section class="lj-region-groups is-focus is-editing"><div class="lj-rg-main">'+editMarkup(draft,source)+'</div></section>';
  doc.body.append(dialog);
  dialog.showModal();
  const status=dialog.querySelector('[data-rg-status]'), done=dialog.querySelector('[data-rg="done"]');
  let busy=false;
  function update() {
    done.disabled=busy || !groupChanged(current,draft);
    status.textContent=source.calendar?'组合单独保存，历法另存':'组合单独保存，'+source.target+'仍是草稿';
  }
  const picker=editMembers(dialog,ui,draft,update);
  dialog.querySelector(id?'.lj-region-query input':'[data-rg-name]').focus();
  return new Promise(resolve=>{
    function close(value) {
      picker.destroy();
      dialog.close();
      dialog.remove();
      resolve(value);
    }
    async function finish(action) {
      if (busy) return;
      busy=true;
      try {
        if (action==='close' && groupChanged(current,draft)) action=await confirmTextDraftExit(ui);
        if (action==='cancel') return;
        if (action==='discard' || action==='close') return close(null);
        if (done.disabled) return;
        const payload={...draft,name:draft.name.trim(),action:'save'};
        const result=await writeGroup(ui,dialog,current,payload);
        if (result) close({id:result.id,name:payload.name,memberIds:payload.memberIds});
      } catch(error) {
        status.textContent=error.message;
      } finally {busy=false;}
    }
    dialog.onclick=event=>{
      const button=event.target.closest('[data-rg]');
      if (button) void finish(button.dataset.rg);
    };
    dialog.oncancel=event=>{event.preventDefault();void finish('close');};
    dialog.onkeydown=event=>{
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='s') {
        event.preventDefault();event.stopPropagation();
        if (!event.isComposing) void finish('done');
      }
    };
  });
}

// LJ-R70-REGION-GROUPS: the directory keeps its own cursor while a group is open.
export function mountRegionGroups(ui,root,{beforeOpen,returnToTree,locateMember,showMembers,leaveMember}) {
  ui.editRegionGroup=(id,source)=>editRegionGroup(ui,id,source);
  ui.chooseRegionGroup=(id,source)=>chooseGroup(ui,id,source);
  const desktop=ui.layout==='desktop';
  const page=desktop?root.querySelector('.loc10-body'):root;
  const entry=root.querySelector(desktop?'#loc10AdminHead b':'#openRegionDrawer');
  entry?.insertAdjacentHTML('afterend',control('open','<span>地区</span>组合','aria-label="地区组合"','lj-rg-entry'));
  const calendarAnchor=desktop?root.querySelector('.loc10-pagehead .loc10-pagetitle'):entry?.nextElementSibling;
  calendarAnchor?.insertAdjacentHTML('afterend',control('calendar-home','<span>地区与</span>历法',
    'aria-label="地区与历法" aria-haspopup="dialog" hidden','lj-region-calendar-entry'));
  const home=root.querySelector('[data-rg="calendar-home"]');
  const panel=root.ownerDocument.createElement('section');
  panel.className='lj-region-groups';
  panel.setAttribute('aria-label','地区组合');
  panel.hidden=true;
  page.append(panel);
  // LJ-R79-GROUP-READ：组合借用地区列表和详情，只有「去地区」才切回行政目录。
  const scroll=root.querySelector(desktop?'#loc10List':'.region-list-scroll');
  const detailPane=desktop && root.querySelector('.loc10-detailpane');
  const borrowed=[scroll,detailPane].filter(Boolean).map(node=>({node,parent:node.parentNode,next:node.nextSibling}));
  function release() {
    for(const {node,parent,next} of borrowed)if(panel.contains(node))parent.insertBefore(node,next);
    panel.classList.remove('is-reading');
  }
  let draft=null,picker,busy=false,rows=[],cachedData,view;
  const data=()=>ui.engine.data;
  const author=()=>interfaceMode(ui)==='author' && !pickingForCast(ui);
  const group=()=>rows.find(g=>g.id===view.id);
  const list=()=>panel.querySelector('.lj-rg-list');
  const body=()=>panel.querySelector('.lj-rg-body');
  const readPosition=()=>{
    if (view && list() && list().clientHeight) view.top=list().scrollTop;
    if (view && panel.classList.contains('is-reading') && scroll.clientHeight) {
      view.detailTop=scroll.scrollTop;
      if (desktop) view.readTop=detailPane.querySelector('#loc10DetailBody').scrollTop;
    }
  };
  function clearEditor() {
    picker?.destroy();
    picker=null;
    draft=null;
  }
  const isDirty=()=>groupChanged(group(),draft);
  function updateStatus() {
    const footer=panel.querySelector('[data-rg-status]');
    if (!footer) return;
    const dirty=isDirty();
    footer.classList.toggle('is-dirty',dirty);
    footer.textContent=dirty?'● 有未保存修改':'未修改';
    for (const el of panel.querySelectorAll('[data-rg="save"],[data-rg="done"]')) {
      el.disabled=busy || !dirty;
    }

  }
  function drawList() {
    list().innerHTML=groupRows(rows,view,data());
    list().scrollTop=view.top || 0;
  }
  function detail(g) {
    if (!g) return '<div class="lj-empty">选择组合，查看成员和关联词条</div>';
    const usage=regionGroupUsage(data(),g.id);
    const calendar=canEditRegionCalendar(ui) && typeof ui.openRegionCalendar==='function' ? control('calendar','地区与历法','aria-haspopup="dialog"') : '';
    const manage=!author()?'':(g.builtin?(g.modified?control('restore','恢复内置'):''):control('delete','删除','','is-danger'))+
      control('edit','✎ 编辑组合','','primary');
    const link=(layer,name,count,role)=>`<div class="lj-rg-channel"><span>${name}</span>`+
      (count ? control('materials',jumpLabel('region','package',count),`data-rg-channel="${layer}" data-rg-role="${role}" aria-label="查看${name} · ${count}${role==='folder'?' 个目录':' 条'}"`,'lj-rg-jump')
        : '<span>0</span>')+'</div>';
    const links=Object.entries(channels).map(([layer,name])=>link(layer,name,usage[layer],'subject')).join('')+
      Object.entries(usage.foldersByLayer).filter(([,count])=>count)
        .map(([layer,count])=>link(layer,channels[layer]+'目录',count,'folder')).join('');
    return `<header class="lj-rg-head">${desktop?'':control('list','← 组合列表','','lj-nav-back-accent')}<h3>${esc(g.name)}</h3>
      <div class="lj-rg-tools">${calendar}${manage}</div></header>
      <div class="lj-rg-body"><div class="lj-rg-summary"><h4>关联词条 <span>${usage.total} 条${usage.folders?' · '+usage.folders+' 个目录':''}</span></h4><div class="lj-rg-channels">${links}</div>
      <h4>成员 <span>${g.memberIds.length} 处</span></h4></div></div>`;
  }
  function drawMain() {
    release();
    picker?.destroy();picker=null;
    panel.classList.toggle('is-focus',Boolean(view.id || draft));
    panel.classList.toggle('is-editing',Boolean(draft));
    const main=panel.querySelector('.lj-rg-main');
    main.innerHTML=draft?editMarkup(draft):detail(group());
    if (draft) {
      picker=editMembers(main,ui,draft,updateStatus);
      main.querySelector(draft.id?'.lj-region-query input':'[data-rg-name]').focus({preventScroll:true});
    } else if (group()) {
      panel.classList.add('is-reading');
      const summary=main.querySelector('.lj-rg-summary');
      body().append(scroll);
      if (desktop) panel.append(detailPane);
      showMembers(group(),view,summary).catch(error=>ui.notify(error.message,'error'));
    }
  }
  function render(force=false) {
    const previous=view;
    view=pickingForCast(ui)?null:ui.state.regionGroupView;
    if (home) home.hidden=!canEditRegionCalendar(ui) || !ui.openRegionCalendar || Boolean(ui.state.linkedMaterial || view);
    panel.hidden=!view;
    page.classList.toggle('lj-show-region-groups',Boolean(view));
    if (!view) {release();return false;}
    const sameView=view===previous && view.layout===ui.layout;
    if (!force && sameView && (cachedData===data() || draft) && panel.dataset.author===String(author())) return true;
    if (sameView) readPosition();
    view.layout=ui.layout;
    release();
    cachedData=data();
    panel.dataset.author=String(author());
    rows=regionGroups(cachedData);
    if (!group() && !draft) view.id='';
    panel.innerHTML=`<aside class="lj-rg-side"><header class="lj-rg-head">${control('tree',view.memberId?'← 返回地点':'← 行政结构','','lj-nav-back-accent')}<strong>${view.memberId?esc(view.memberName)+' · 所属组合':'地区组合'}</strong>${author() && !view.memberId?control('add','＋ 新增'):''}</header>
      ${groupSearch(view.query)}<div class="lj-rg-list"></div></aside><article class="lj-rg-main"></article>`;
    bindSearch(panel,view,drawList);
    drawList();
    drawMain();
    return true;
  }
  async function persist(action,returnAfter=true,ask=ui.ask) {
    if (busy || !author()) return false;
    const current=group();
    const saving=action==='save';
    if (saving && (!draft || !isDirty())) return true;
    if (!saving && (!current || (action==='delete' ? current.builtin : !current.builtin || !current.modified))) return false;
    const payload=saving ? {action,id:draft.id,name:draft.name.trim(),memberIds:[...draft.memberIds]} : {action,id:current.id};
    busy=true;
    readPosition();
    try {
      const result=await writeGroup(ui,panel,current,payload,ask);
      if (!result) return false;
      clearEditor();
      view.id=action==='delete'?'':result.id;
      if (saving && !current) {view.query='';view.top=0;}
      if (saving && !returnAfter) draft={id:result.id,name:payload.name,memberIds:payload.memberIds};
      render(true);
      list().querySelector('[aria-pressed="true"]')?.scrollIntoView({block:'nearest'});
      ui.notify({save:'地区组合已保存',restore:'已恢复内置组合',delete:'地区组合已删除'}[action]);
      return true;
    } catch(error) {
      ui.notify(error.message,'error');
      return false;
    } finally {
      busy=false;updateStatus();
    }
  }
  async function leave(ask=ui.ask) {
    if (busy) return false;
    if (!draft) {readPosition();return true;}
    const answer=isDirty()?await confirmTextDraftExit(ui,0,ask):'discard';
    if (answer==='save') return persist('save',true,ask);
    if (answer!=='discard') return false;
    clearEditor();
    drawMain();
    return true;
  }
  async function close() {
    if (!ui.state.regionGroupView) return true;
    if (await leaveMember?.()===false) return false;
    if (!await leave()) return false;
    delete ui.state.regionGroupView;
    render();
    return true;
  }
  async function open(id,member) {
    if (pickingForCast(ui)) return false;
    if (id && ui.state.regionGroupReturn?.id===id) return ui.triggerContextReturn();
    if (view && await leaveMember?.()===false) return false;
    if (!await leave() || (!view && !await beforeOpen())) return false;
    if (ui.state.regionGroupReturn) {delete ui.state.regionGroupReturn;ui.renderContextReturn?.();}
    const old=ui.state.regionGroupView;
    ui.state.regionGroupView=id && old?.id===id && !member ? old : {id:id || '',query:old?.query || '',top:old?.top || 0,
      ...(member && {memberId:member.id,memberName:member.name})};
    render(true);
    if (id) list().querySelector('[aria-pressed="true"]')?.scrollIntoView({block:'nearest'});
    return true;
  }
  async function act(button) {
    const {rg:action,rgId:id,rgChannel:layer}=button.dataset;
    if (busy || button.disabled || pickingForCast(ui)) return;
    if (action==='calendar-home' && author()) return ui.openRegionCalendar();
    if (action==='groups' || action==='direct' || action==='folders') return ui.showPlaceReferences(button.dataset.rgPlace,action);
    if (action==='open') return open(id);
    if (action==='tree') {
      const source=view.memberId;
      if (await close()) return returnToTree(source);
      return;
    }
    if (action==='member') {readPosition();return locateMember(id,group().name);}
    if (action==='calendar' && author()) {readPosition();return ui.openRegionCalendar(group().id);}
    if (action==='materials') {
      readPosition();
      const target=group(),saved={...view};
      if (!await ui.showRegionGroupMaterials(target.id,layer,button.dataset.rgRole)) return false;
      ui.pushContextReturn?.({sourcePage:'region',activeOnPage:'package',targetName:target.name,
        label:'返回地区组合 · '+target.name,onReturn:async()=>{
          if(!await ui.showPage('region'))return false;
          ui.state.regionGroupView=saved;
          render(true);
          return true;
        }});
      return true;
    }
    if (action==='back') return leave();
    if (action==='discard') {clearEditor();drawMain();return;}
    if (await leaveMember?.()===false) return;
    if (action==='prev' || action==='next') {
      view.offset=(view.offset || 0)+(action==='next'?48:-48);
      view.detailTop=view.readTop=0;view.selectedId=null;
      drawMain();return;
    }
    if (action==='select' || action==='add' || action==='list') {
      if (!await leave()) return;
      view.id=id || '';
      view.detailTop=view.readTop=view.offset=0;view.selectedId=null;
      if (action==='add' && author()) draft={name:'',memberIds:[]};
      drawList();drawMain();
      return;
    }
    if (action==='edit' && author()) {
      readPosition();
      const g=group();
      draft={id:g.id,name:g.name,memberIds:[...g.memberIds]};
      drawMain();return;
    }
    return persist(action==='done'?'save':action,action!=='save');
  }
  const click=event=>{
    const button=event.target.closest('[data-rg]');
    if (button) act(button).catch(error=>ui.notify(error.message,'error'));
  };
  root.addEventListener('click',click);

  panel.addEventListener('keydown',event=>{
    if (draft && (event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='s') {
      event.preventDefault();
      if (!event.isComposing) void persist('save',false);
    }
  });
  return {open,close,leave,render,readPosition,destroy(){root.removeEventListener('click',click);clearEditor();release();panel.remove();}};
}
