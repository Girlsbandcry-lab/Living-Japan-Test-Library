import {esc} from './dom.js';
import {castAvatarScope, createCastAvatarPreferences, rasterizeCastAvatar} from '../src/map-cast-avatar.js';
import {buildMapCastRows,collectCastAnchors} from './map-cast-roster-rows.js';
export {buildMapCastRows};

function avatarOptions(row) {
  const option = (value,label,disabled) => '<option value="'+value+'"'+(row.avatarSource === value ? ' selected' : '')+(disabled?' disabled':'')+'>'+label+'</option>';
  return '<div class="lj-roster-avatar-options"><label>图钉样式 <select data-roster-option="source">'+
    option('card','酒馆头像',false)+option('upload','自定义头像',!row.hasUpload)+option('pin','纯图钉 📌',false)+'</select></label>'+
    '<button type="button" data-roster-act="upload">'+(row.hasUpload?'替换头像':'上传头像')+'</button>'+
    '<input type="file" data-roster-file accept="image/*" hidden>'+
    (row.hasUpload?'<button type="button" data-roster-act="clear">清除自定义头像</button>':'')+
    (!row.cardUrl && row.avatarSource==='card'?'<span class="lj-roster-no-avatar">暂无对应头像，显示图钉。</span>':'')+'</div>';
}
function rowHtml(row,selectedId,editingId,showDestination) {
  const selected = row.id === selectedId, editing = row.id === editingId;
  const face = '<span aria-hidden="true">📌</span>'+(row.avatarUrl?'<img src="'+esc(row.avatarUrl)+'" alt="" decoding="async">':'');
  const disabled = value => value ? '' : ' disabled';
  return '<li data-roster-id="'+esc(row.id)+'"'+(selected?' data-current="true"':'')+'>'+
    '<div class="lj-roster-identity"><button type="button" class="lj-roster-face" data-roster-act="avatar" aria-expanded="'+editing+
      '" aria-label="设置'+esc(row.name)+'的头像" title="设置头像">'+face+'</button>'+
    '<div class="lj-roster-copy"><b title="'+esc(row.name)+'">'+esc(row.nickname)+'</b><span>'+esc(row.placeLabel)+'</span>'+
    (row.activity?'<small>'+esc(row.activity)+'</small>':'')+'</div></div>'+
    '<div class="lj-roster-actions"><button type="button" data-roster-act="focus"'+disabled(row.canFocus)+'>定焦</button>'+
    (showDestination?'<button type="button" data-roster-act="destination"'+disabled(row.canDestination)+'>设为终点</button>':'')+
    '<label><input type="checkbox" data-roster-option="visible"'+(row.visible?' checked':'')+'>显示图钉</label></div>'+
    (editing?avatarOptions(row):'')+'</li>';
}
function anchorsHtml(anchors,open) {
  if (!anchors.length) return '';
  return '<details class="lj-roster-anchors"'+(open?' open':'')+'><summary>常驻据点（'+anchors.length+'）</summary><ul>'+
    anchors.map((a,i)=>'<li><button type="button" data-roster-anchor="'+i+'"><small>'+esc(a.name)+' · '+esc(a.kind)+
      '</small><span>'+esc(a.placeLabel)+'</span></button></li>').join('')+'</ul></details>';
}

// A drawer owns its list scroll, keyboard focus, file inputs and listeners.
export function createMapCastRoster({root,bridge,onFocus,onOverview,onDestination,onJump,onChange}) {
  const doc = root.ownerDocument;
  root.classList.add('lj-map-cast-roster');
  let rows=[], anchors=[], snapshot={}, options={}, selectedId='', editingId='', last='', scope='', preferences;
  let alive=true, revision=0, listScroll=0;
  const pendingUploads=new Map();
  let expanded=doc.body?.dataset.layout==='desktop';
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
      revision++; pendingUploads.clear(); editingId=''; selectedId=''; last=''; accounts=context.accountStorage; scope=nextScope; storyChat=chat;
    }
    preferences = createCastAvatarPreferences(context,scope);
    if (Object.hasOwn(options,'selectedId')) selectedId = options.selectedId || '';
    const validSnapshot = !snapshot.chatId || !chat || String(snapshot.chatId)===chat ? snapshot : {};
    let selectedAvatar;
    if (validSnapshot.anchoredCharacters?.some(c=>c.isPlayerPersona)) {
      selectedAvatar = doc.defaultView?.parent?.document?.querySelector('#user_avatar_block .avatar-container.selected')?.dataset.avatarId;
    }
    anchors=collectCastAnchors(validSnapshot);
    rows=buildMapCastRows(validSnapshot,{...options,mapId,context,anchors,preferences,selectedAvatar});
    if (!rows.some(r=>r.id===editingId)) editingId='';
    if (!rows.some(r=>r.id===selectedId)) selectedId='';
    const showDestination = mapId==='japan' && Boolean(onDestination);
    const overviewDisabled = !onOverview || !rows.some(r=>r.canFocus);
    const markup = '<div class="lj-roster-head"><button type="button" data-roster-act="fold" aria-expanded="'+expanded+'">角色名录 <small>'+rows.length+'</small></button>'+
      '<button type="button" data-roster-act="overview"'+(overviewDisabled?' disabled':'')+'>鸟瞰角色</button></div>'+
      '<div data-roster-body'+(expanded?'':' hidden')+'>'+
      (rows.length?'<ul class="lj-roster-list">'+rows.map(r=>rowHtml(r,selectedId,editingId,showDestination)).join('')+'</ul>':'<p class="lj-roster-empty">当前没有追踪角色。</p>')+
      anchorsHtml(anchors,false)+'<span data-roster-error role="status"></span></div>';
    if (markup!==last) {
      const list=root.querySelector('.lj-roster-list');
      if (list?.clientHeight) listScroll=list.scrollTop;
      const open=Boolean(root.querySelector('.lj-roster-anchors')?.open);
      const focused=doc.activeElement, focusRow=focused?.closest('[data-roster-id]')?.dataset.rosterId;
      const token=focused?.dataset.rosterAct || focused?.dataset.rosterOption;
      root.innerHTML=markup;
      last=markup;
      const fresh=root.querySelector('.lj-roster-list'); if (fresh && expanded) fresh.scrollTop=listScroll;
      const details=root.querySelector('.lj-roster-anchors'); if (details) details.open=open;
      if (token && root.contains(focused)===false && focusRow) {
        const item=findRow(focusRow);
        const target=[...(item?.querySelectorAll('button,input,select') || [])].find(n=>n.dataset.rosterAct===token || n.dataset.rosterOption===token);
        target?.focus({preventScroll:true});
      }
    }
    return rows;
  }
  function findRow(id) { return [...root.querySelectorAll('[data-roster-id]')].find(n=>n.dataset.rosterId===id); }
  function setExpanded(next) {
    const list=root.querySelector('.lj-roster-list');
    if (expanded && list?.clientHeight) listScroll=list.scrollTop;
    expanded=next;
    const body=root.querySelector('[data-roster-body]');
    if (body) body.hidden=!expanded;
    root.querySelector('[data-roster-act="fold"]')?.setAttribute('aria-expanded',String(expanded));
    if (list && expanded) list.scrollTop=listScroll;
  }
  function select(id,{reveal=false}={}) {
    selectedId=rows.some(r=>r.id===id) ? id : '';
    options={...options,selectedId};
    for(const li of root.querySelectorAll('[data-roster-id]')) {
      if (li.dataset.rosterId===selectedId) li.dataset.current='true'; else delete li.dataset.current;
    }
    const node=findRow(selectedId), list=node?.parentElement;
    if (reveal && list) {
      setExpanded(true);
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
  function targetRow(target){ return rows.find(row=>row.id===target.closest('[data-roster-id]')?.dataset.rosterId); }
  function click(event) {
    const button=event.target.closest('button');
    if (!button || !root.contains(button) || button.disabled) return;
    const row=targetRow(button), act=button.dataset.rosterAct;
    if (button.hasAttribute('data-roster-anchor')) { const anchor=anchors[Number(button.dataset.rosterAnchor)]; if(anchor) onJump?.(anchor); return; }
    if (act==='fold') { setExpanded(!expanded); return; }
    if (act==='overview') { onOverview?.(); return; }
    if (!row) return;
    if (act==='focus' && row.canFocus) { select(row.id); onFocus?.(row); }
    if (act==='destination' && row.canDestination) onDestination?.(row);
    if (act==='avatar') { editingId=editingId===row.id?'':row.id; update(snapshot,options); }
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
      } else if (target.dataset.rosterOption==='visible') save(row,{visible:target.checked});
      else if (target.dataset.rosterOption==='source') { pendingUploads.delete(row.id); save(row,{source:target.value}); }
    } catch(error) { if(alive) showError(error); }
  }
  function imageError(event) {
    if (event.target.matches?.('.lj-roster-face img')) event.target.hidden=true;
  }
  root.addEventListener('click',click); root.addEventListener('change',change); root.addEventListener('error',imageError,true);
  return {update,select,getRows:()=>rows,destroy(){alive=false;revision++;root.removeEventListener('click',click);root.removeEventListener('change',change);root.removeEventListener('error',imageError,true);root.replaceChildren();}};
}
