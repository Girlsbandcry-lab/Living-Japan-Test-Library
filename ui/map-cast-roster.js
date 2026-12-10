import {esc} from './dom.js';
import {castAvatarScope, createCastAvatarPreferences, rasterizeCastAvatar} from '../src/map-cast-avatar.js';
import {buildMapCastRows,collectCastAnchors} from './map-cast-roster-rows.js';
export {buildMapCastRows};

export const pinIcon = '<svg viewBox="0 0 24 24" aria-hidden="true" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.2"/></svg>';

function avatarOptions(row) {
  const option = (value,label,disabled) => '<option value="'+value+'"'+(row.avatarSource === value ? ' selected' : '')+(disabled?' disabled':'')+'>'+label+'</option>';
  return '<div class="lj-roster-avatar-options"><button type="button" data-roster-act="visible" aria-pressed="'+row.visible+
    '" aria-label="'+esc((row.visible?'隐藏':'显示')+row.name+'的图钉')+'">'+(row.visible?'隐藏图钉':'显示图钉')+'</button><label>图钉样式 <select data-roster-option="source">'+
    option('card','酒馆头像',false)+option('upload','自定义头像',!row.hasUpload)+option('pin','名字首字',false)+'</select></label>'+
    '<button type="button" data-roster-act="upload">'+(row.hasUpload?'替换头像':'上传头像')+'</button>'+
    '<input type="file" data-roster-file accept="image/*" hidden>'+
    (row.hasUpload?'<button type="button" data-clear-ready="true" data-roster-act="clear">清除自定义头像</button>':'')+
    (row.isManuallyBound?'<button type="button" data-roster-act="unbind" data-clear-ready="true">解除手动指派</button>':'')+
    (!row.cardUrl && row.avatarSource==='card'?'<span class="lj-roster-no-avatar">暂无对应头像，显示名字首字。</span>':'')+'</div>';
}
// LJ-CAST-ROSTER-ROW: one actor, independent map, route and avatar actions.
function rowHtml(row,editingId) {
  const editing = row.id === editingId;
  const face = '<button type="button" class="lj-roster-face" data-roster-act="avatar" data-cast-tone="'+row.tone+
    '" aria-expanded="'+editing+'" aria-label="'+esc(row.name+'的头像与图钉设置')+'" title="头像与图钉设置">'+esc(Array.from(row.nickname.trim())[0] || '人')+
    (row.avatarUrl?'<img src="'+esc(row.avatarUrl)+'" alt="" decoding="async">':'')+'</button>';
  const endpoint=(kind,short)=>'<button type="button" data-roster-act="'+kind+'"'+(row.canDestination?'':' disabled')+'>'+short+'</button>';
  const focusAttrs=' data-roster-act="focus" aria-label="'+esc('快速定位'+row.name)+'"'+(row.canFocus?'':' disabled');
  return '<li data-roster-id="'+esc(row.id)+'">'+
    '<div class="lj-roster-identity">'+face+'<button type="button" class="lj-roster-copy lj-roster-name"'+focusAttrs+
    ' title="'+esc([row.name,row.stamp,row.placeLabel].filter(Boolean).join(' · '))+'"><b>'+esc(row.nickname)+'</b></button>'+
    endpoint('origin','起')+endpoint('destination','终')+
    '<button type="button" class="lj-roster-quick-focus"'+focusAttrs+' title="'+esc('快速定位'+row.name)+'">'+pinIcon+'</button></div>'+
    '<div class="lj-roster-location">'+(row.placeType?'<span class="lj-roster-type" title="'+esc(row.placeType)+'">'+esc(row.placeType)+'</span>':'')+
    '<span class="lj-roster-place" title="'+esc(row.placeLabel)+'">'+esc(row.placeLabel)+'</span>'+
    '<button type="button" data-roster-act="assign" hidden>移到这</button></div>'+
    (row.intro?'<span class="lj-roster-intro" title="'+esc(row.intro)+'">'+esc(row.intro)+'</span>':'')+
    (editing?avatarOptions(row):'')+'</li>';
}
function anchorsHtml(anchors,open) {
  if (!anchors.length) return '';
  return '<details class="lj-roster-anchors"'+(open?' open':'')+'><summary>常驻据点（'+anchors.length+'）</summary><ul>'+
    anchors.map((a,i)=>'<li><button type="button" data-roster-anchor="'+i+'"><small>'+esc(a.name)+' · '+esc(a.kind)+
      '</small><span>'+esc(a.placeLabel)+'</span></button></li>').join('')+'</ul></details>';
}

// A drawer owns its list scroll, keyboard focus, file inputs and listeners.
export function createMapCastRoster({root,bridge,onFocus,onEndpoint,onAssign,onJump,onChange}) {
  const doc = root.ownerDocument;
  root.classList.add('lj-map-cast-roster');
  let rows=[], anchors=[], snapshot={}, options={}, selectedId='', editingId='', last='', scope='', preferences;
  let alive=true, revision=0, focusPlace=null, routeView={};
  const rowViews=new Map();
  root.innerHTML='<div data-roster-body class="lj-cast-roster-list lj-scroll"><ul class="lj-roster-list"></ul><p class="lj-roster-empty">当前没有追踪角色。</p><div data-roster-anchors></div><span data-roster-error role="status"></span></div>';
  const list=root.querySelector('.lj-roster-list'), anchorsHost=root.querySelector('[data-roster-anchors]');
  const pendingUploads=new Map();
  let accounts, storyChat='';
  const showError = error => { const n=root.querySelector('[data-roster-error]'); if (n) n.textContent=error.message || String(error); };
  function update(nextSnapshot = {}, nextOptions = {}) {
    snapshot = nextSnapshot || {};
    options = nextOptions;
    const context = bridge?.context || {};
    const mapId = options.mapId || bridge?.board?.mapId || bridge?.board?.id || 'japan';
    const nextScope = castAvatarScope(context,mapId,options.workKey);
    const chat = String(context.chatId || context.getCurrentChatId?.() || '');
    if (scope !== nextScope || accounts !== context.accountStorage || storyChat !== chat) {
      revision++; pendingUploads.clear(); editingId=''; selectedId=''; last=null;
      rowViews.clear(); list.replaceChildren(); list.parentElement.scrollTop=0; anchorsHost.replaceChildren();
      accounts=context.accountStorage; scope=nextScope; storyChat=chat;
    }
    preferences = createCastAvatarPreferences(context,scope);
    if (Object.hasOwn(options,'selectedId')) selectedId = options.selectedId || '';
    const validSnapshot = !snapshot.chatId || !chat || String(snapshot.chatId)===chat ? snapshot : {};
    let selectedAvatar;
    if (validSnapshot.anchoredCharacters?.some(c=>c.isPlayerPersona)) {
      selectedAvatar = doc.defaultView?.parent?.document?.querySelector('#user_avatar_block .avatar-container.selected')?.dataset.avatarId;
    }
    anchors=collectCastAnchors(validSnapshot);
    rows=buildMapCastRows(validSnapshot,{...options,data:bridge?.engine?.data || options.data,mapId,context,anchors,preferences,selectedAvatar});
    if (!rows.some(r=>r.id===editingId)) editingId='';
    if (!rows.some(r=>r.id===selectedId)) selectedId='';
    render();
    return rows;
  }
  function render() {
    list.hidden=!rows.length;
    root.querySelector('.lj-roster-empty').hidden=Boolean(rows.length);
    const retained=new Set();
    for(const [index,row] of rows.entries()) {
      const html=rowHtml(row,editingId);
      let view=rowViews.get(row.id);
      if(!view || view.html!==html) {
        const active=doc.activeElement, wasFocused=view?.node.contains(active);
        const token=active?.dataset.rosterAct || active?.dataset.rosterOption;
        const item=doc.createElement('template');item.innerHTML=html;
        const fresh=item.content.firstElementChild, node=view?.node || fresh;
        if(view) node.replaceChildren(...fresh.childNodes);
        view={node,html};rowViews.set(row.id,view);
        if(wasFocused && token) [...node.querySelectorAll('button,input,select')]
          .find(n=>n.dataset.rosterAct===token || n.dataset.rosterOption===token)?.focus({preventScroll:true});
      }
      const placeId=row.entity?.id || '';
      if(view.placeId!==placeId) {view.placeId=placeId;applyContext(row,view.node);}
      if (row.id===selectedId) view.node.dataset.current='true'; else delete view.node.dataset.current;
      if(list.children[index]!==view.node)list.insertBefore(view.node,list.children[index] || null);
      retained.add(row.id);
    }
    for(const [id,view] of rowViews) if(!retained.has(id)){view.node.remove();rowViews.delete(id);}
    const markup=anchorsHtml(anchors,false);
    if(markup!==last) {
      const open=anchorsHost.querySelector('details')?.open;
      anchorsHost.innerHTML=markup;last=markup;
      if(open && anchorsHost.firstElementChild)anchorsHost.firstElementChild.open=true;
    }
  }
  function findRow(id) { return rowViews.get(id)?.node; }
  function select(id,{reveal=false}={}) {
    selectedId=rows.some(r=>r.id===id) ? id : '';
    options={...options,selectedId};
    for(const li of root.querySelectorAll('[data-roster-id]')) {
      if (li.dataset.rosterId===selectedId) li.dataset.current='true'; else delete li.dataset.current;
    }
    const node=findRow(selectedId);
    if (reveal && node) {
      for (let parent=list; parent && parent!==doc.body; parent=parent.parentElement) {
        if (!/(?:auto|scroll)/u.test(doc.defaultView.getComputedStyle(parent).overflowY)) continue;
        const box=parent.getBoundingClientRect(), target=node.getBoundingClientRect();
        if (target.top<box.top) parent.scrollTop-=box.top-target.top;
        else if (target.bottom>box.bottom) parent.scrollTop+=target.bottom-box.bottom;
      }
    }
    return Boolean(node);
  }
  function save(row,patch) {
    preferences.change(row.characterKey,patch);
    update(snapshot,options); onChange?.(rows);
  }
  // LJ-R62D-ROSTER-ENDPOINT: after a phone endpoint tap, keep the nearest pair of rows readable.
  function showEndpointPair(id) {
    const row=findRow(id), viewport=list.parentElement;
    if (!row || !viewport.clientHeight) return;
    const view=viewport.getBoundingClientRect();
    let best=Infinity;
    for(const [first,last] of [[row.previousElementSibling,row],[row,row.nextElementSibling]]) {
      if (!first || !last) continue;
      const bottom=last.getBoundingClientRect().bottom-view.bottom;
      const top=first.getBoundingClientRect().top-view.top;
      if (bottom>top+1) continue;
      const delta=Math.min(top,Math.max(0,bottom));
      if (Math.abs(delta)<Math.abs(best)) best=delta;
    }
    if (Number.isFinite(best) && Math.abs(best)>.5) viewport.scrollTop+=best;
  }
  function targetRow(target){ return rows.find(row=>row.id===target.closest('[data-roster-id]')?.dataset.rosterId); }
  function click(event) {
    const button=event.target.closest('button');
    if (!button || !root.contains(button) || button.disabled) return;
    const row=targetRow(button), act=button.dataset.rosterAct;
    if (button.hasAttribute('data-roster-anchor')) { const anchor=anchors[Number(button.dataset.rosterAnchor)]; if(anchor) onJump?.(anchor); return; }
    if (!row) return;
    if (act==='focus' && row.canFocus) { select(row.id); onFocus?.(row); }
    if ((act==='origin'||act==='destination') && row.canDestination) {
      onEndpoint?.(act,row);
      if (root.closest('[data-roster-layout="mobile"]')) doc.defaultView.requestAnimationFrame(()=>showEndpointPair(row.id));
    }
    if (act==='assign' && focusPlace) onAssign?.(row,focusPlace);
    if (act==='unbind' && row.isManuallyBound) onAssign?.(row,null);
    if (act==='visible') { try { save(row,{visible:!row.visible}); } catch(error) { showError(error); } }
    if (act==='avatar') { editingId=editingId===row.id?'':row.id; render(); }
    if (act==='upload') button.closest('[data-roster-id]').querySelector('[data-roster-file]')?.click();
    if (act==='clear') {
      pendingUploads.delete(row.id);
      try { save(row,{upload:'',...(row.avatarSource==='upload'?{source:'card'}:{})}); } catch(error) { showError(error); }
    }
  }
  async function change(event) {
    const target=event.target, row=targetRow(target);
    if (!row) return;
    try {
      if (target.hasAttribute('data-roster-file')) {
        const file=target.files?.[0]; target.value='';
        if (!file) return;
        const at=revision, op={};
        pendingUploads.set(row.id,op);
        const data=await rasterizeCastAvatar(file,doc);
        if (!alive || at!==revision || op!==pendingUploads.get(row.id) || !rows.some(r=>r.id===row.id)) return;
        pendingUploads.delete(row.id);
        const ctx=bridge?.context || {};
        if (ctx.accountStorage!==accounts || castAvatarScope(ctx,options.mapId || bridge?.board?.mapId || bridge?.board?.id || 'japan',options.workKey)!==scope ||
            String(ctx.chatId || ctx.getCurrentChatId?.() || '')!==storyChat) return;
        save(row,{source:'upload',upload:data});
      } else if (target.dataset.rosterOption==='source') { pendingUploads.delete(row.id); save(row,{source:target.value}); }
    } catch(error) { if(alive) showError(error); }
  }
  function imageError(event) {
    if (event.target.matches?.('.lj-roster-face img')) event.target.hidden=true;
  }
  root.addEventListener('click',click); root.addEventListener('change',change); root.addEventListener('error',imageError,true);
  function toggleAll() {
    const visible=rows.some(row=>!row.visible);
    try {
      for (const row of rows) if (row.visible!==visible) preferences.change(row.characterKey,{visible});
      update(snapshot,options); onChange?.(rows);
    } catch(error) { showError(error); }
  }
  function setContext(focus,route={}) {
    const changed=focus?.id!==focusPlace?.id || ['origin','destination','originActor','destinationActor'].some(key=>route[key]?.id!==routeView[key]?.id);
    focusPlace=focus; routeView=route;
    if (changed) for(const row of rows) applyContext(row,findRow(row.id));
  }
  function applyContext(row,node) {
    for(const [kind,label,other] of [['origin','起点','destination'],['destination','终点','origin']]) {
      const button=node.querySelector('[data-roster-act="'+kind+'"]');
      const chosen=routeView[kind+'Actor']?.id===row.id;
      if(button.getAttribute('aria-pressed')!==String(chosen)) {
        button.setAttribute('aria-pressed',String(chosen));
        const description=(chosen?'取消':'设为')+label+'：'+row.name;
        button.setAttribute('aria-label',description);
        button.title=description;
        if(chosen)button.dataset.clearReady='true';else delete button.dataset.clearReady;
      }
      button.toggleAttribute('data-guide',Boolean(row.canDestination && !routeView[kind] && routeView[other+'Actor'] && routeView[other+'Actor'].id!==row.id));
    }
    const assign=node.querySelector('[data-roster-act="assign"]');
    const here=Boolean(focusPlace && row.entity?.id===focusPlace.id);
    assign.hidden=!focusPlace;
    assign.disabled=here;
    assign.classList.toggle('lj-roster-here',here);
    const label=here?'✓ 在此':'移到这';
    if(assign.textContent!==label)assign.textContent=label;
  }
  return {update,select,setContext,toggleAll,getRows:()=>rows,destroy(){alive=false;revision++;root.removeEventListener('click',click);root.removeEventListener('change',change);root.removeEventListener('error',imageError,true);root.replaceChildren();}};
}
