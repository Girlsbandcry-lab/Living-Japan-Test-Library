import { esc } from './dom.js';
import { manualLink, newPlaceBinding, stagePlaceBindings } from '../src/place-binding-edits.js';
import { placeBindingGroups } from '../src/place-identities.js';
import { placeEditPermissions } from '../src/place-edits.js';
import { capturePersonalPlace, hasPersonalPlaceWork } from '../src/personal-place-data.js';
import { isPlaceEntityId } from '../src/place-numbers.js';
import { categoryPath } from '../src/material-library.js';
import { buildPlaceMaterialIndex, summarizeCategoryContent, materialPickerTools, materialPickerResults, ensurePlaceEditorStyles, togglePendingMaterial } from './place-materials.js';
import {loadMaterialPreview,renderMaterialPreview,previewClimateRegion} from './material-preview.js';
import {bindingDisplayName} from './material-reading-labels.js';
import {materialBindingTarget,canAddPlaceBinding} from '../src/material-subject-targets.js';
import { interfaceMode } from './interface-mode.js';

// LJ-BULK-PLACE-MATERIAL-V3: review additions and removals per place before saving.
const nameOf = row => row.name || row.originalName || row.label || row.id;
const eligible = row => Boolean(row && isPlaceEntityId(row.id) && !row.browseOnly && !row.isNavigation &&
  placeEditPermissions(row, row.userCreated).structure);
const control = (action, label, attrs = '') => {
  let cls = 'lj-button', rest = String(attrs || '');
  rest = rest.replace(/\bclass="([^"]*)"/g, (_, c) => { cls += ' ' + c; return ''; }).trim();
  return `<button type="button" class="${cls.trim()}" data-bulk-action="${action}"${rest ? ' ' + rest : ''}>${esc(label)}</button>`;
};

export function planBulkPlaceBindings(bindings,targets,remove,library) {
  const changed=new Set(), notes=[];
  for (const target of targets) {
    if (!canAddPlaceBinding(library,target.id)) continue;
    const existing=manualLink(bindings,target.id);
    const disabled=bindings.some(row=>row.autoTypeOverride && row.categoryId===target.id && row.enabled===false);
    const op=remove ? (existing?'移除':'未添加') : existing ? (existing.enabled===false?'已添加（暂停）':'已添加') : '添加';
    notes.push(target.name+'：'+op+(disabled?'（保留默认停用）':''));
    if (Boolean(existing)===remove) changed.add(target.id);
  }
  const desired=remove ? bindings.filter(row=>row.autoTypeOverride || !changed.has(row.categoryId))
    : [...bindings,...[...changed].map(id=>newPlaceBinding(id,library))];
  return {desired,count:changed.size,notes};
}

export function openBulkMaterialPicker(ui, places, {savedState,onEdit,onReturn}={}) {
  const library = ui.engine.data.materialLibrary;
  if (!library) return Promise.resolve([]);
  ensurePlaceEditorStyles();
  const model = buildPlaceMaterialIndex(library.categories,library);
  const contentStats = summarizeCategoryContent(ui.engine);
  const storeSnap = ui.bridge.store.read();
  const coverage = new Map();
  for (const p of places) {
    const targets=new Set(placeBindingGroups(p,ui.engine.data).filter(b=>!b.autoTypeOverride).map(b=>b.categoryId));
    for (const id of targets) if (canAddPlaceBinding(library,id)) coverage.set(id,(coverage.get(id) || 0)+1);
  }
  const sample = places.slice(0,2).map(nameOf).join('、')+(places.length>2?' 等':'');
  const bindings=[...coverage.keys()].map(categoryId=>({categoryId}));
  const climateRegions=[...new Set(places.map(p=>previewClimateRegion(p,ui.engine.data)))];
  const state = savedState || { actionMode: 'add', layer: '', parentId: null, query: '', list: 'browse', page: 0, pending: [], preview: null };

  const allowed=id=>canAddPlaceBinding(ui.engine.data.materialLibrary,id);
  if (state.preview && !allowed(state.preview.categoryId)) state.preview=null;
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = 'lj-dialog lj-bulk-picker-dialog';
    dialog.setAttribute?.('aria-labelledby','lj-bulk-title');
    let finished = false, confirming = false;
    const finish = (ids, actionMode = 'add') => {
      if (finished) return;
      finished = true;
      dialog.close?.();
      dialog.remove();
      const out = [...ids];
      out.actionMode = actionMode;
      resolve(out);
    };

    async function cancel() {
      if (finished || confirming) return;
      if (state.pending.length && typeof ui.ask === 'function') {
        confirming = true;
        let answer;
        try {
          answer = await ui.ask({
            title: `放弃已勾选的 ${state.pending.length} 条词条？`,
            message: '当前勾选尚未应用到点位。',
            choices: [{id:'cancel', label:'继续选择', primary:true}, {id:'discard', label:'放弃并关闭'}],
          });
        } finally { confirming = false; }
        if (answer !== 'discard') return;
      }
      finish([], state.actionMode);
    }

    const btn = (action, label, extra = '') => {
      let cls = 'lj-button', rest = String(extra || '');
      rest = rest.replace(/\bclass="([^"]*)"/g, (_, c) => { cls += ' ' + c; return ''; }).trim();
      if (action==='back-preview') cls+=' lj-nav-back-accent';
      return `<button type="button" class="${cls.trim()}" data-bp-action="${action}"${rest ? ' ' + rest : ''}>${label}</button>`;
    };
    const pathHTML = row => `<small class="lj-material-path">${esc(row?.pathText || '')}</small>`;
    function renderResults() {
      return materialPickerResults({state,model,library,contentStats,policy:storeSnap.livingJapanSettings,
        button:btn,bindings,coverage,placeCount:places.length});
    }

    function renderPreview() {
      const p = state.preview, row = model.byId.get(p.categoryId);
      const checked = state.pending.includes(p.categoryId);
      const selection=id=>id===p.categoryId || !allowed(id)?'':btn('toggle-preview-choice',state.pending.includes(id)?'取消勾选':'勾选此片',`data-id="${esc(id)}" aria-pressed="${state.pending.includes(id)}"`);
      return `<div class="lj-bulk-preview-head">${btn('back-preview', '← 返回列表')}<strong>预览词条：${esc(row?.category.name || p.categoryId)}</strong>${btn('toggle-preview-choice', checked ? '✓ 已勾选' : '＋勾选此条', `data-id="${esc(p.categoryId)}" class="lj-button ${checked ? 'primary' : ''}"`)}</div>${pathHTML(row)}${renderMaterialPreview(p,climateRegions,btn,ui.engine.data.materialLibrary,selection)}`;
    }

    const confirmLabel = () => `核对${state.actionMode==='remove'?'移除':'添加'} (${state.pending.length})`;
    const modeButtons = () => `<div class="lj-bulk-mode" role="group" aria-label="批量操作">${['add','remove'].map(mode=>
      btn('mode-'+mode,mode==='add'?'添加':'移除',`data-bp-mode="${mode}" aria-pressed="${state.actionMode===mode}"`)).join('')}</div>`;

    function paint(keepInputFocus = false, keepScroll = false) {
      if (state.pending.length) state.pending=state.pending.filter(allowed);
      if (state.preview && !allowed(state.preview.categoryId)) state.preview=null;
      if (keepInputFocus && dialog.querySelector('[data-bp-results]')) {
        const results=dialog.querySelector('[data-bp-results]');
        results.innerHTML=renderResults();
        if (!keepScroll) results.scrollTop=0;
        dialog.querySelectorAll('[data-bp-pending-count]').forEach(n => { n.textContent = String(state.pending.length); });
        const confirmBtn = dialog.querySelector('[data-bp-action="confirm"]');
        if (confirmBtn) {
          confirmBtn.disabled = !state.pending.length;
          confirmBtn.textContent = confirmLabel();
        }
        dialog.querySelectorAll('[data-bp-tab]').forEach(n => n.setAttribute('aria-pressed', String(n.dataset.bpTab === state.list)));
        dialog.querySelectorAll('[data-bp-mode]').forEach(n => n.setAttribute('aria-pressed', String(n.dataset.bpMode === state.actionMode)));
        return;
      }
      const content=state.preview ? `<div class="lj-bulk-dialog-body">${renderPreview()}</div>`
        : materialPickerTools(state,btn,modeButtons())+`<div class="lj-bulk-dialog-body" data-bp-results>${renderResults()}</div>`;
      dialog.innerHTML = `<header class="lj-bulk-dialog-head"><h3 id="lj-bulk-title">批量选词条</h3><span class="lj-bulk-total">${places.length} 处</span><span class="lj-bulk-targets" title="${esc(sample)}">${esc(sample)}</span>${btn('cancel','×','aria-label="关闭"')}</header>
        ${content}
        <footer class="lj-dialog-actions">${btn('cancel','取消')}${btn('confirm',confirmLabel(),`class="primary" ${state.pending.length?'':'disabled'}`)}</footer>`;
    }

    async function loadPreview(categoryId) {
      if (!allowed(categoryId)) return;
      const preview=state.preview={categoryId,loading:true,rows:[]}; paint();
      try { preview.rows=await loadMaterialPreview(ui,categoryId,'subject'); }
      catch (error) { preview.error=error.message || '正文读取失败，请重新读取。'; }
      if (!finished && state.preview===preview) { preview.loading=false; paint(); }
    }

    async function editVersion(button) {
      const packageId=button.dataset.packageId;
      onEdit?.(state);finish([]);
      if (!(await ui.locateMaterialNode(packageId,{editing:true}))) return;
      if (onReturn) ui.pushContextReturn({sourcePage:'region',activeOnPage:'package',label:'返回批量选词条',onReturn:async()=>{
        if (!(await ui.showPage('region'))) return false;
        void onReturn(); return true;
      }});
    }

    dialog.addEventListener('input', event => {
      if (!event.target.hasAttribute('data-bp-query') || event.isComposing) return;
      state.query = event.target.value; state.page = 0; state.list = 'browse';
      const clearBtn = dialog.querySelector('.lj-material-search [data-bp-action="clear-search"]');
      if (clearBtn) clearBtn.hidden = !state.query;
      paint(true);
    });
    dialog.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !event.isComposing && event.target.hasAttribute?.('data-bp-query') && event.target.value) {
        event.preventDefault(); event.stopPropagation();
        event.target.value = ''; state.query = ''; state.page = 0;
        const clearBtn = dialog.querySelector('.lj-material-search [data-bp-action="clear-search"]');
        if (clearBtn) clearBtn.hidden = true;
        paint(true);
      }
    });
    dialog.addEventListener('compositionend', event => {
      if (!event.target.hasAttribute('data-bp-query')) return;
      state.query = event.target.value; state.page = 0; state.list = 'browse';
      paint(true);
    });
    dialog.addEventListener('change', event => {
      const choice = event.target.dataset?.bpChoice;
      if (choice) {
        togglePendingMaterial(state,[],choice,ui.engine.data.materialLibrary);
        paint(true,true);
        return;
      }
    });
    dialog.addEventListener('click', event => {
      const n = event.target.closest('[data-bp-action]');
      if (!n || n.disabled) return;
      const cmd = n.dataset.bpAction, id = n.dataset.id;
      if (cmd === 'global') { state.showGlobal=!state.showGlobal; state.page=0; paint(); return; }
      if (cmd === 'cancel') { void cancel(); return; }
      if (cmd === 'confirm') { finish(state.pending.filter(allowed),state.actionMode); return; }
      if (cmd === 'mode-add') state.actionMode = 'add';
      else if (cmd === 'mode-remove') state.actionMode = 'remove';
      else if (cmd === 'layer') Object.assign(state, { layer: n.dataset.layer, parentId: null, page: 0, list: 'browse', query: '' });
      else if (cmd === 'children') {
        const row=model.byId.get(id);
        if (row) {
          if (row.category.layer==='TN' && state.query.trim()) state.showGlobal=true;
          Object.assign(state,{layer:row.category.layer,parentId:id,page:0,list:'browse',query:''});
        }
      }
      else if (cmd === 'up') {
        const row = model.byId.get(state.parentId);
        if (row) state.parentId = row.parentId;
        else Object.assign(state, { layer: '', parentId: null });
        state.page = 0;
      }
      else if (cmd === 'tab-browse' || cmd === 'browse') { state.list = 'browse'; state.page = 0; }
      else if (cmd === 'tab-pending') { state.list = 'pending'; state.page = 0; }
      else if (cmd === 'clear-search') { state.query = ''; state.page = 0; }
      else if (cmd === 'previous') state.page = Math.max(0, state.page - 1);
      else if (cmd === 'next') state.page += 1;
      else if (cmd === 'preview') {
        state.listTop=dialog.querySelector('[data-bp-results]').scrollTop;
        void loadPreview(id); return;
      }
      else if (cmd === 'edit-material') { void editVersion(n).catch(error=>ui.notify(error.message,'error')); return; }
      else if (cmd === 'retry-preview') { void loadPreview(state.preview.categoryId); return; }
      else if (cmd === 'back-preview') {
        const previous=state.preview.categoryId;
        state.preview=null;
        paint();
        const results=dialog.querySelector('[data-bp-results]');
        results.scrollTop=state.listTop || 0;
        results.querySelector('[data-bp-action="preview"][data-id="'+CSS.escape(previous)+'"]')?.focus({preventScroll:true});
        return;
      }
      else if (cmd === 'toggle-preview-choice') {
        const top=dialog.querySelector('.lj-bulk-dialog-body').scrollTop;
        togglePendingMaterial(state,[],id,ui.engine.data.materialLibrary);
        paint();
        dialog.querySelector('.lj-bulk-dialog-body').scrollTop=top;
        return;
      }
      paint();
    });
    dialog.addEventListener('cancel', event => { event.preventDefault(); void cancel(); });
    paint();
    document.body.append(dialog);
    dialog.showModal?.();
    if (savedState?.preview) void loadPreview(savedState.preview.categoryId);
  });
}

export function createBulkPlaceMaterial(ui, list, redraw) {
  // LJ-R67-BULK-SCOPE: each reverse lookup owns a temporary selection across pages and layouts.
  const owner = () => ui.state.linkedMaterial || ui.state;
  const current = () => owner().bulkPlaces;
  let page = [];
  const store = ui.bridge.store;
  function syncPage(found) {
    if (interfaceMode(ui) === 'simple' || !ui.engine.data.materialLibrary) {
      delete owner().bulkPlaces;
      page = [];
      return 0;
    }
    page = found.map(row => row.entity || row).filter(eligible);
    return page.length;
  }
  function headerTrigger() {
    if (current() || interfaceMode(ui) === 'simple' || !ui.engine.data.materialLibrary || !page.length) return '';
    return `<button type="button" class="lj-button lj-bulk-trigger" data-bulk-action="start" title="为多个地点添加或移除词条">批量选词条 (${page.length})</button>`;
  }
  function tools() {
    const batch = current();
    if (!batch) return '';
    const {selected, showSelected, working} = batch;
    const all = page.length > 0 && page.every(row => selected.has(row.id));
    const items = showSelected && selected.size ? `<ul class="lj-bulk-names">${[...selected.values()].map(row =>
      `<li><span>${esc(nameOf(row))} · ${esc(row.id)}</span>${control('remove', '移除', `data-clear-ready="true" data-id="${esc(row.id)}" aria-label="移除${esc(nameOf(row))}"`)}</li>`).join('')}</ul>` : '';
    return control('page', all ? '取消本页' : '全选本页', all ? 'data-clear-ready="true"' : page.length ? '' : 'disabled') +
      control('list', `已选 ${selected.size} 处`, `aria-expanded="${showSelected}" ${selected.size ? '' : 'disabled'}`) +
      control('review', '选词条 →', selected.size && !working ? 'class="lj-button primary"' : 'disabled') + control('exit', '取消') + items;
  }
  function toolbar(found) {
    syncPage(found);
    if (!current()) return '';
    const tag = ui.layout === 'desktop' ? 'li' : 'div';
    return `<${tag} class="lj-bulk-tools" data-bulk-tools aria-label="为多个地点选择词条">${tools()}</${tag}>`;
  }
  function selection(entity, text) {
    const batch = current();
    if (!batch || interfaceMode(ui) === 'simple' || !eligible(entity)) return '';
    const {selected} = batch;
    return `<button type="button" class="lj-bulk-point" data-bulk-action="point" data-id="${esc(entity.id)}" aria-pressed="${selected.has(entity.id)}"><span class="lj-bulk-check" aria-hidden="true"></span><span><b class="lj-name">${esc(nameOf(entity))}</b><small class="lj-meta">${esc(text)}</small></span></button>`;
  }
  function sync() {
    const {selected} = current();
    const bar = list.querySelector('[data-bulk-tools]');
    if (bar) bar.innerHTML = tools();
    for (const node of list.querySelectorAll('[data-bulk-action="point"]')) node.setAttribute('aria-pressed', String(selected.has(node.dataset.id)));
  }
  async function review(batch) {
    const {selected, savedPicker} = batch;
    const fixed = [...selected.keys()];
    const scope=fixed.join('|'), savedState=savedPicker?.scope===scope?savedPicker.state:null;
    batch.savedPicker=null;
    const categoryIds = await openBulkMaterialPicker(ui, [...selected.values()],{savedState,
      onEdit:state=>{batch.savedPicker={scope,state};},onReturn:()=>current()===batch && act('review')});
    if (!categoryIds?.length) return;
    const isRemove = categoryIds.actionMode === 'remove';
    const before = store.read(), data = ui.engine.data, library = data.materialLibrary;
    const validCategories = categoryIds.filter(id=>canAddPlaceBinding(library,id)).map(id=>materialBindingTarget(library,id)).filter(Boolean);
    if (!validCategories.length) throw new Error('所选词条已发生变化，请重新选择。');
    const placePlans = [], listed = [];
    let totalChanges = 0;
    for (const id of fixed) {
      const place = await ui.bridge.catalog.browseNode(id);
      if (place?.id === id && eligible(place)) {
        const bindings=placeBindingGroups(place,data);
        const {desired,count,notes}=planBulkPlaceBindings(bindings,validCategories,isRemove,library);
        if (count) placePlans.push({place,bindings,desired});
        totalChanges+=count;
        listed.push({ label: `${nameOf(place)} · ${id}`, notes: [notes.join('；')] });
      } else {
        listed.push({ label: `${nameOf(place || selected.get(id))} · ${id} · 当前不可操作` });
      }
    }
    const catSummary = validCategories.slice(0, 3).map(cat => cat.fragmentIds ? bindingDisplayName(cat,library) : categoryPath(library, cat.id).map(r => r.name).join(' › ')).join('；') + (validCategories.length > 3 ? ` 等 ${validCategories.length} 条` : '');
    const actionNoun = isRemove ? '移除' : '添加';
    const choice = await ui.ask({
      title: `确认批量${actionNoun}（${fixed.length} 处点位 × ${validCategories.length} 条词条）`,
      message: `所选词条：${catSummary}\n预计${actionNoun} ${totalChanges} 项（涉及 ${placePlans.length} 处点位）。`,
      sections: [{ label: '逐个核对地点', rows: listed, open: true }],
      choices: [{ id: 'cancel', label: '返回重选' }, ...(placePlans.length ? [{ id: 'apply', label: `确认${actionNoun} (${totalChanges})`, primary: true }] : [])],
    });
    if (choice !== 'apply' || !placePlans.length) return;
    await store.update(draft => {
      for (const { place, bindings, desired } of placePlans) {
        const table = Object.hasOwn(draft.placeEdits.created, place.id) ? draft.placeEdits.created : draft.placeEdits.overrides;
        const patch = table[place.id] ||= {};
        stagePlaceBindings(patch,bindings,desired);
        if (table===draft.placeEdits.overrides && Object.keys(patch).every(k=>k==='nameSurfaceVersion')) delete table[place.id];
        if (hasPersonalPlaceWork(draft,place.id)) capturePersonalPlace(data, draft, place);
        else delete draft.personalPlaces[place.id];
      }
    }, { expectedRevision: before.revision });
    if (current()===batch) delete owner().bulkPlaces;
    await ui.bridge.session.refresh();
    ui.notify(`已为 ${placePlans.length} 处地点${actionNoun}词条，共 ${totalChanges} 项。`);
    await redraw();
  }
  async function act(action, id) {
    const batch = current();
    if (batch?.working) return;
    if (action === 'start' || action === 'exit') {
      if (action === 'start') owner().bulkPlaces = {selected:new Map(), showSelected:false, working:false};
      else delete owner().bulkPlaces;
      await redraw(); return;
    }
    if (!batch) return;
    const {selected} = batch;
    if (action === 'review') {
      if (!selected.size) return;
      batch.working = true; sync();
      try { await review(batch); } finally {
        batch.working = false;
        if (current()===batch) {
          sync();
          list.querySelector('[data-bulk-action="review"]')?.focus({ preventScroll: true });
        }
      }
      return;
    }
    if (action === 'list') batch.showSelected = !batch.showSelected;
    else if (action === 'remove') selected.delete(id);
    else if (action === 'point') {
      const place = page.find(row => row.id === id);
      if (place) { if (selected.has(id)) selected.delete(id); else selected.set(id, place); }
    } else if (action === 'page') {
      const all = page.every(row => selected.has(row.id));
      for (const place of page) { if (all) selected.delete(place.id); else selected.set(place.id, place); }
    }
    if (!selected.size) batch.showSelected = false;
    sync();
  }
  return { syncPage, headerTrigger, toolbar, selection, act, get active() { return Boolean(current()) && interfaceMode(ui) !== 'simple'; } };
}
