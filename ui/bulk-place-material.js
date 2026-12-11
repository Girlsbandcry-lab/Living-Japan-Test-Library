import { esc } from './dom.js';
import { renderDrillSlot, drillSlotKindForCounts } from './drill-button.js';
import { placeBindingGroups } from '../src/place-identities.js';
import { placeEditPermissions } from '../src/place-edits.js';
import { capturePersonalPlace } from '../src/personal-place-data.js';
import { isPlaceEntityId } from '../src/place-numbers.js';
import { categoryPath } from '../src/material-library.js';
import { materialPickerLayerLabel, buildPlaceMaterialIndex, materialPickerPage, summarizeCategoryContent, materialContentLabels, materialPickerHome, foldedRegionalRows, regionalPickerNote } from './place-materials.js';
import {loadMaterialPreview,renderMaterialPreview,previewClimateRegion,togglePreviewSlice} from './material-preview.js';
import {materialBindingTarget} from '../src/material-subject-targets.js';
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

export function openBulkMaterialPicker(ui, places, {savedState,onEdit,onReturn}={}) {
  const library = ui.engine.data.materialLibrary;
  if (!library) return Promise.resolve([]);
  const model = buildPlaceMaterialIndex(library.categories,library);
  const contentStats = summarizeCategoryContent(ui.engine);
  const storeSnap = ui.bridge.store.read();
  const coverage = new Map();
  for (const p of places) {
    const patch = storeSnap.placeEdits?.created?.[p.id] || storeSnap.placeEdits?.overrides?.[p.id];
    const bindings = patch?.bindings || placeBindingGroups(p, ui.engine.data) || [];
    for (const b of bindings) {
      coverage.set(b.categoryId, (coverage.get(b.categoryId) || 0) + 1);
    }
  }
  const sample = places.slice(0, 2).map(nameOf).join('、') + (places.length > 2 ? ` 等 ${places.length} 处点位` : `（共 ${places.length} 处点位）`);
  const climateRegions=[...new Set(places.map(p=>previewClimateRegion(p,ui.engine.data)))];
  const state = savedState || { actionMode: 'add', layer: '', parentId: null, query: '', list: 'browse', page: 0, pending: [], preview: null };

  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = 'lj-dialog lj-bulk-picker-dialog';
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
      if (['up','back-preview','browse'].includes(action)) cls+=' lj-nav-back-accent';
      return `<button type="button" class="${cls.trim()}" data-bp-action="${action}"${rest ? ' ' + rest : ''}>${label}</button>`;
    };
    const pathHTML = row => `<small class="lj-material-path">${esc(row?.pathText || '')}</small>`;
    const metaBadges = categoryId => {
      const pills = [materialContentLabels(contentStats.get(categoryId))];
      const linkedCount = coverage.get(categoryId) || 0;
      if (linkedCount > 0) pills.push(`<span class="lj-pm-meta-pill is-cov">已添加 ${linkedCount}/${places.length} 处</span>`);
      return pills.join('');
    };

    function renderResults() {
      const search = Boolean(state.query.trim());
      const root = state.list === 'browse' && !search && !state.layer && !state.parentId;
      if (root) return materialPickerHome(btn);
      const bindings=[...coverage.keys()].map(categoryId=>({categoryId}));
      const regional=state.actionMode==='add' ? foldedRegionalRows(model,library,storeSnap.livingJapanSettings,bindings,state.pending) : null;
      const page = materialPickerPage(model,state,40,regional);
      state.page = page.page;
      const parent = model.byId.get(state.parentId);
      const location = parent?.pathText || materialPickerLayerLabel(state.layer);
      const drillSlotKind = drillSlotKindForCounts(page.rows.map(row => row?.children?.length || 0));
      const rowsHTML = page.rows.map(row => {
        const checked = state.pending.includes(row.id), id = esc(row.id);
        const drillBtn = renderDrillSlot(row.children.length, `data-bp-action="children" data-id="${id}"`, drillSlotKind);
        return `<div class="lj-material-candidate"><label class="lj-material-choice"><input type="checkbox" data-bp-choice="${id}" ${checked ? 'checked' : ''}><span><span class="lj-material-title-row"><strong>${esc(row.category.name)}</strong>${metaBadges(row.id)}</span>${pathHTML(row)}</span></label><div class="lj-material-actions">${btn('preview', '预览', `data-id="${id}"`)}${drillBtn}</div></div>`;
      }).join('');
      return `${!search && state.list === 'browse' ? `<div class="lj-material-location">${btn('up', '‹ 上一级')}<span>${esc(location)}</span></div>` : ''}${regionalPickerNote(regional,state,btn)}<div class="lj-material-result-count">${state.list === 'pending' ? '本次已勾选' : search ? '搜索结果' : '当前分类'} · ${page.total} 项</div>${rowsHTML || `<div class="lj-material-empty"><strong>${state.list === 'pending' ? '尚未勾选任何词条' : search ? '没有匹配的词条' : '此分类下暂无下级词条'}</strong>${state.list === 'pending' ? btn('browse', '返回分类浏览') : search ? btn('clear-search', '清空搜索词', 'data-clear-ready="true"') : ''}</div>`}${page.pageCount > 1 ? `<div class="lj-material-pagination">${btn('previous', '上一页', page.page === 0 ? 'disabled' : '')}<span>${page.page + 1} / ${page.pageCount}</span>${btn('next', '下一页', page.page >= page.pageCount - 1 ? 'disabled' : '')}</div>` : ''}`;
    }

    function renderPreview() {
      const p = state.preview, row = model.byId.get(p.categoryId);
      const checked = state.pending.includes(p.categoryId);
      return `<div class="lj-bulk-preview-head">${btn('back-preview', '‹ 返回列表')}<strong>预览词条：${esc(row?.category.name || p.categoryId)}</strong>${btn('toggle-preview-choice', checked ? '✓ 已勾选' : '＋勾选此条', `data-id="${esc(p.categoryId)}" class="lj-button ${checked ? 'primary' : ''}"`)}</div>${pathHTML(row)}${renderMaterialPreview(p,climateRegions,btn,ui.engine.data.materialLibrary)}`;
    }

    const confirmLabel = () => state.actionMode === 'remove'
      ? `下一步：核对移除 (${state.pending.length})`
      : `下一步：核对添加 (${state.pending.length})`;

    function paint(keepInputFocus = false) {
      if (state.preview) {
        dialog.innerHTML = `<header class="lj-bulk-dialog-head"><h3>批量管理词条 · 目标：${esc(sample)}</h3><button type="button" class="lj-button" data-bp-action="cancel" aria-label="关闭">×</button></header><div class="lj-bulk-dialog-body">${renderPreview()}</div><footer class="lj-dialog-actions"><span class="lj-meta" style="margin-right:auto">已勾选 <b>${state.pending.length}</b> 条词条</span>${btn('cancel', '取消')}${btn('confirm', confirmLabel(), `class="lj-button primary" ${state.pending.length ? '' : 'disabled'}`)}</footer>`;
        return;
      }
      if (keepInputFocus && dialog.querySelector('[data-bp-results]')) {
        dialog.querySelector('[data-bp-results]').innerHTML = renderResults();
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
      dialog.innerHTML = `<header class="lj-bulk-dialog-head"><h3>批量管理词条 · 目标：${esc(sample)}</h3><button type="button" class="lj-button" data-bp-action="cancel" aria-label="关闭">×</button></header><div class="lj-bulk-picker-bar"><div class="lj-material-search"><span>⌕</span><input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" type="search" data-bp-query placeholder="搜索词条名称或分类" value="${esc(state.query)}"><button type="button" data-clear-ready="true" data-bp-action="clear-search" aria-label="清空搜索" ${state.query ? '' : 'hidden'}>×</button></div><div class="lj-bulk-tabs"><button type="button" class="lj-button" data-bp-action="mode-add" data-bp-mode="add" aria-pressed="${state.actionMode === 'add'}">批量添加</button><button type="button" class="lj-button" data-bp-action="mode-remove" data-bp-mode="remove" aria-pressed="${state.actionMode === 'remove'}">批量移除</button><button type="button" class="lj-button" data-bp-action="tab-browse" data-bp-tab="browse" aria-pressed="${state.list === 'browse'}">分类浏览</button><button type="button" class="lj-button" data-bp-action="tab-pending" data-bp-tab="pending" aria-pressed="${state.list === 'pending'}">已勾选 (<span data-bp-pending-count>${state.pending.length}</span>)</button></div></div><div class="lj-bulk-dialog-body" data-bp-results>${renderResults()}</div><footer class="lj-dialog-actions"><span class="lj-meta" style="margin-right:auto">${state.actionMode === 'remove' ? '批量移除' : '批量添加'} · 已选 <b data-bp-pending-count>${state.pending.length}</b> 条</span>${btn('cancel', '取消')}${btn('confirm', confirmLabel(), `class="lj-button primary" ${state.pending.length ? '' : 'disabled'}`)}</footer>`;
    }

    async function loadPreview(categoryId) {
      const preview=state.preview={categoryId,loading:true,rows:[]}; paint();
      try { preview.rows=await loadMaterialPreview(ui,categoryId); }
      catch (error) { preview.error=error.message || '正文读取失败，请重新读取。'; }
      if (!finished && state.preview===preview) { preview.loading=false; paint(); }
    }

    async function editVersion(button) {
      const packageId=button.dataset.packageId,slotKey=button.dataset.slotKey;
      onEdit?.(state);finish([]);
      if (!(await ui.locateMaterialNode(packageId))) return;
      if (!(await ui.reader.open(ui.getEntityForPackage(packageId),packageId,true,{mode:'edit',slotKey}))) return;
      if (onReturn) ui.pushContextReturn({sourcePage:'region',activeOnPage:'package',label:'← 返回批量选词条',onReturn:async()=>{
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
        state.pending = state.pending.includes(choice) ? state.pending.filter(x => x !== choice) : [...state.pending, choice];
        paint(true);
        return;
      }
    });
    dialog.addEventListener('click', event => {
      const n = event.target.closest('[data-bp-action]');
      if (!n || n.disabled) return;
      const cmd = n.dataset.bpAction, id = n.dataset.id;
      if (cmd === 'global') { state.showGlobal=!state.showGlobal; state.page=0; paint(); return; }
      if (cmd === 'cancel') { void cancel(); return; }
      if (cmd === 'confirm') { finish([...state.pending], state.actionMode); return; }
      if (cmd === 'mode-add') state.actionMode = 'add';
      else if (cmd === 'mode-remove') state.actionMode = 'remove';
      else if (cmd === 'layer') Object.assign(state, { layer: n.dataset.layer, parentId: null, page: 0, list: 'browse', query: '' });
      else if (cmd === 'children') { const row = model.byId.get(id); if (row) Object.assign(state, { layer: row.category.layer, parentId: id, page: 0, list: 'browse', query: '' }); }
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
      else if (cmd === 'preview') { void loadPreview(id); return; }
      else if (cmd === 'edit-material') { void editVersion(n).catch(error=>ui.notify(error.message,'error')); return; }
      else if (cmd === 'toggle-slice') { n.disabled=true; void togglePreviewSlice(ui,n.dataset.packageId).then(()=>loadPreview(state.preview.categoryId)).catch(error=>ui.notify(error.message,'error')); return; }
      else if (cmd === 'retry-preview') { void loadPreview(state.preview.categoryId); return; }
      else if (cmd === 'back-preview') state.preview = null;
      else if (cmd === 'toggle-preview-choice') {
        state.pending = state.pending.includes(id) ? state.pending.filter(x => x !== id) : [...state.pending, id];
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
  const selected = new Map();
  let savedPicker=null;
  let active = false, working = false, showSelected = false, page = [];
  const store = ui.bridge.store;
  function syncPage(found) {
    if (interfaceMode(ui) === 'simple' || !ui.engine.data.materialLibrary) {
      active = false; selected.clear(); showSelected = false; page = [];
      return 0;
    }
    page = found.map(row => row.entity || row).filter(eligible);
    return page.length;
  }
  function headerTrigger() {
    if (active || interfaceMode(ui) === 'simple' || !ui.engine.data.materialLibrary || !page.length) return '';
    return `<button type="button" class="lj-button lj-bulk-trigger" data-bulk-action="start" title="为多个地点添加或移除词条">批量选词条 (${page.length})</button>`;
  }
  function tools() {
    if (!active) return '';
    const all = page.length > 0 && page.every(row => selected.has(row.id));
    const items = showSelected && selected.size ? `<ul class="lj-bulk-names">${[...selected.values()].map(row =>
      `<li><span>${esc(nameOf(row))} · ${esc(row.id)}</span>${control('remove', '移除', `data-clear-ready="true" data-id="${esc(row.id)}" aria-label="移除${esc(nameOf(row))}"`)}</li>`).join('')}</ul>` : '';
    return control('page', all ? '取消本页' : '全选本页', all ? 'data-clear-ready="true"' : page.length ? '' : 'disabled') +
      control('list', `已选 ${selected.size} 处`, `aria-expanded="${showSelected}" ${selected.size ? '' : 'disabled'}`) +
      control('review', '选词条 ›', selected.size && !working ? 'class="lj-button primary"' : 'disabled') + control('exit', '取消') + items;
  }
  function toolbar(found) {
    syncPage(found);
    if (!active) return '';
    const tag = ui.layout === 'desktop' ? 'li' : 'div';
    return `<${tag} class="lj-bulk-tools" data-bulk-tools aria-label="为多个地点选择词条">${tools()}</${tag}>`;
  }
  function selection(entity, text) {
    if (!active || interfaceMode(ui) === 'simple' || !eligible(entity)) return '';
    return `<button type="button" class="lj-bulk-point" data-bulk-action="point" data-id="${esc(entity.id)}" aria-pressed="${selected.has(entity.id)}"><span class="lj-bulk-check" aria-hidden="true"></span><span><b class="lj-name">${esc(nameOf(entity))}</b><small class="lj-meta">${esc(text)}</small></span></button>`;
  }
  function sync() {
    const bar = list.querySelector('[data-bulk-tools]');
    if (bar) bar.innerHTML = tools();
    for (const node of list.querySelectorAll('[data-bulk-action="point"]')) node.setAttribute('aria-pressed', String(selected.has(node.dataset.id)));
  }
  async function review() {
    const fixed = [...selected.keys()];
    const scope=fixed.join('|'), savedState=savedPicker?.scope===scope?savedPicker.state:null;
    savedPicker=null;
    const categoryIds = await openBulkMaterialPicker(ui, [...selected.values()],{savedState,
      onEdit:state=>{savedPicker={scope,state};},onReturn:()=>act('review')});
    if (!categoryIds?.length) return;
    const isRemove = categoryIds.actionMode === 'remove';
    const before = store.read(), data = ui.engine.data, library = data.materialLibrary;
    const validCategories = categoryIds.map(id => materialBindingTarget(library,id)).filter(Boolean);
    if (!validCategories.length) throw new Error('所选词条已发生变化，请重新选择。');
    const placePlans = [], listed = [];
    let totalChanges = 0;
    for (const id of fixed) {
      const place = await ui.bridge.catalog.browseNode(id);
      if (place?.id === id && eligible(place)) {
        const patch = before.placeEdits.created[id] || before.placeEdits.overrides[id];
        const bindings = patch?.bindings || placeBindingGroups(place, data);
        const toChange = [], notes = [];
        for (const cat of validCategories) {
          const existing = bindings.find(row => row.categoryId === cat.id);
          if (isRemove) {
            if (existing) { toChange.push(cat.id); notes.push(`${cat.name}：移除`); totalChanges += 1; }
            else notes.push(`${cat.name}：未添加`);
          } else {
            if (existing) notes.push(`${cat.name}：${existing.enabled === false ? '已添加（暂停）' : '已添加'}`);
            else { toChange.push(cat.id); notes.push(`${cat.name}：添加`); totalChanges += 1; }
          }
        }
        if (toChange.length) placePlans.push({ place, bindings, toChange });
        listed.push({ label: `${nameOf(place)} · ${id}`, notes: [notes.join('；')] });
      } else {
        listed.push({ label: `${nameOf(place || selected.get(id))} · ${id} · 当前不可操作` });
      }
    }
    const catSummary = validCategories.slice(0, 3).map(cat => cat.fragmentIds ? cat.name : categoryPath(library, cat.id).map(r => r.name).join(' › ')).join('；') + (validCategories.length > 3 ? ` 等 ${validCategories.length} 条` : '');
    const actionNoun = isRemove ? '移除' : '添加';
    const choice = await ui.ask({
      title: `确认批量${actionNoun}（${fixed.length} 处点位 × ${validCategories.length} 条词条）`,
      message: `所选词条：${catSummary}\n预计${actionNoun} ${totalChanges} 项（涉及 ${placePlans.length} 处点位）。`,
      sections: [{ label: '逐个核对地点', rows: listed, open: true }],
      choices: [{ id: 'cancel', label: '返回重选' }, ...(placePlans.length ? [{ id: 'apply', label: `确认${actionNoun} (${totalChanges})`, primary: true }] : [])],
    });
    if (choice !== 'apply' || !placePlans.length) return;
    await store.update(draft => {
      for (const { place, bindings, toChange } of placePlans) {
        const table = Object.hasOwn(draft.placeEdits.created, place.id) ? draft.placeEdits.created : draft.placeEdits.overrides;
        const patch = table[place.id] ||= {};
        const baseList = patch.bindings || bindings.map(({ categoryId, enabled }) => ({ categoryId, enabled: enabled !== false }));
        if (isRemove) {
          const removeSet = new Set(toChange);
          patch.bindings = baseList.filter(row => !removeSet.has(row.categoryId));
        } else {
          patch.bindings = [...baseList];
          for (const categoryId of toChange) patch.bindings.push({ categoryId, enabled: true });
        }
        capturePersonalPlace(data, draft, place);
      }
    }, { expectedRevision: before.revision });
    active = false; selected.clear(); showSelected = false;
    await ui.bridge.session.refresh();
    ui.notify(`已为 ${placePlans.length} 处地点${actionNoun}词条，共 ${totalChanges} 项。`);
    await redraw();
  }
  async function act(action, id) {
    if (working) return;
    if (action === 'start' || action === 'exit') {
      savedPicker=null; active = action === 'start'; selected.clear(); showSelected = false;
      await redraw(); return;
    }
    if (!active) return;
    if (action === 'review') {
      if (!selected.size) return;
      working = true; sync();
      try { await review(); } finally {
        working = false; sync();
        if (active) list.querySelector('[data-bulk-action="review"]')?.focus({ preventScroll: true });
      }
      return;
    }
    if (action === 'list') showSelected = !showSelected;
    else if (action === 'remove') selected.delete(id);
    else if (action === 'point') {
      const place = page.find(row => row.id === id);
      if (place) { if (selected.has(id)) selected.delete(id); else selected.set(id, place); }
    } else if (action === 'page') {
      const all = page.every(row => selected.has(row.id));
      for (const place of page) { if (all) selected.delete(place.id); else selected.set(place.id, place); }
    }
    if (!selected.size) showSelected = false;
    sync();
  }
  return { syncPage, headerTrigger, toolbar, selection, act, get active() { return active && interfaceMode(ui) !== 'simple'; } };
}
