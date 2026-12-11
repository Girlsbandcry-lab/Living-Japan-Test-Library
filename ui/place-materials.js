import {categoryBranchState} from './materials.js';
import {materialSubjectTargets} from '../src/material-subject-targets.js';
import {assignedPlaceTypeCategory,categoryPath,materialFragmentHasContent,resolveAutoPlaceTypeCategory,autoTypeReplaced} from '../src/material-library.js';
import { esc } from './dom.js';
import { drillButtonInnerHTML, renderDrillSlot, drillSlotKindForCounts } from './drill-button.js';
import { MATERIAL_LAYER_LABELS } from '../src/material-catalog.js';
import { buildEnvironmentSubjects } from '../src/environment-material-subjects.js';
import { tnWakeMode, tnLeafChoices } from '../src/tn-auto-regional.js';
import { normalizeMaterialLibrary, regionPath } from '../src/material-library.js';
import { placeIdentityIds, placeStorageId } from '../src/place-identities.js';
import { normalizeSearchText } from '../src/search-text.js';
import {loadMaterialPreview,renderMaterialPreview,previewClimateRegion,togglePreviewSlice} from './material-preview.js';
export {materialPreviewVersions} from './material-preview.js';

export const materialPickerLayerLabel = layer => layer === 'TN' ? '天气与环境' : MATERIAL_LAYER_LABELS[layer];
const layers = ['TN','EV','IN','EX'].map(id => [id,materialPickerLayerLabel(id)]);

// LJ-MATERIAL-PICKER-LABELS: both pickers describe the same categories and direct entries.
export function materialPickerHome(button, rememberFocus = false) {
  const cue = `<span class="lj-layer-drill-cue" aria-hidden="true">${drillButtonInnerHTML(null)}</span>`;
  const entry = (action, name, id) => {
    const attrs = id ? `data-layer="${esc(id)}"` : '';
    const focus = rememberFocus ? ` data-pm-focus="${id ? 'layer:' + esc(id) : 'types'}"` : '';
    return button(action, `<span>${esc(name)}</span>${cue}`, attrs + focus);
  };
  return `<p class="lj-place-note">可以按分类找，也可以搜索。分类和单条词条都能勾选。</p><div class="lj-material-layer-grid">${layers.map(([id, name]) => entry('layer', name, id)).join('')}</div>`;
}

export function materialContentLabels(info) {
  if (!info) return '';
  const own = info.ownHasProse ? '<span class="lj-pm-meta-pill is-own">本篇有正文</span>' : '';
  const entries = info.subCount ? `<span class="lj-pm-meta-pill is-sub">本分类下有 ${info.subCount} 条词条</span>` : '';
  return own + entries;
}
export function buildPlaceMaterialIndex(categories,library) {
  const source = [...(Array.isArray(categories) ? categories : Object.values(categories || {})),...materialSubjectTargets(library).values()];
  const categoryMap = new Map(source.map(row => [row.id, row]));
  const rows = source.map(category => {
    const path = [], seen = new Set();
    let ancestor = category;
    while (ancestor && !seen.has(ancestor.id)) {
      path.unshift(ancestor); seen.add(ancestor.id); ancestor = categoryMap.get(ancestor.parentId);
    }
    const pathText = [materialPickerLayerLabel(category.layer), ...path.map(row => row.name)].filter(Boolean).join(' › ');
    return { id: category.id, category, parentId: categoryMap.has(category.parentId) ? category.parentId : null, path, pathText, search: normalizeSearchText(pathText), children: [] };
  });
  const byId = new Map(rows.map(row => [row.id, row]));
  for (const row of rows) if (row.parentId) byId.get(row.parentId)?.children.push(row.id);
  return { rows, byId };
}

// Lightweight zero-IO prose metadata summary per category (never calls ensureBodies!)
export function summarizeCategoryContent(engine) {
  const data = engine?.data, library = data?.materialLibrary;
  const stats = new Map();
  if (!library?.fragments) return stats;
  const byFrag = new Map();
  for (const pkg of data.packages || []) {
    if (pkg.materialFragmentId) byFrag.set(pkg.materialFragmentId, pkg);
  }
  for (const frag of Object.values(library.fragments || {})) {
    if (['TN','EV'].includes(library.categories[frag.categoryId]?.layer)) continue;
    const entry = stats.get(frag.categoryId) || { ownHasProse: false, subCount: 0, subWithProse: 0 };
    const pkg = byFrag.get(frag.id);
    const hasText = materialFragmentHasContent(frag, pkg, data);
    if (frag.ownBody) {
      if (hasText) entry.ownHasProse = true;
    } else {
      entry.subCount += 1;
      if (hasText) entry.subWithProse += 1;
    }
    stats.set(frag.categoryId, entry);
    if (hasText) for (const category of categoryPath(library, frag.categoryId)) {
      const ancestor = stats.get(category.id) || { ownHasProse: false, subCount: 0, subWithProse: 0 };
      ancestor.hasSubtreeProse = true; stats.set(category.id, ancestor);
    }
  }
  // A weather or event subject may have several slices at the same place in the directory.
  for (const subject of buildEnvironmentSubjects(data)) {
    for (const category of categoryPath(library,subject.categoryId)) {
      const entry = stats.get(category.id) || {ownHasProse:false,subCount:0,subWithProse:0};
      entry.subCount++;
      entry.subWithProse++;
      entry.hasSubtreeProse = true;
      stats.set(category.id,entry);
    }
  }
  return stats;
}

// LJ-R23-MATERIAL-PICKER: keep the category tree and its optional regional weather branches together.
export function foldedRegionalRows(model, library, settings, bindings, pending = []) {
  const active = new Set(tnLeafChoices(library).filter(row=>tnWakeMode(row)==='auto_regional' &&
    !Object.values(row.regionWakeModes || {}).includes('keyword_or_bound')).map(row=>row.id));
  const keep = new Set([...bindings.map(row => row.categoryId),...pending]);
  const hidden = new Set();
  const weather = model.rows.filter(row => row.category.layer === 'TN').sort((a,b)=>b.path.length-a.path.length);
  for(const row of weather) {
    if(keep.has(row.id) || row.category.activationKeywords?.length) continue;
    if(row.children.length ? row.children.every(id=>hidden.has(id)) : active.has(row.id)) hidden.add(row.id);
  }
  return {hidden,count:[...active].filter(id=>hidden.has(id)).length};
}

export function regionalPickerNote(info, state, button) {
  if (!info?.count || state.list==='pending' || !(state.layer==='TN' || state.query?.trim())) return '';
  return '<div class="lj-material-result-count">'+(state.showGlobal?'已展开':'已自动收起')+' '+info.count+' 项随地区时令自动带出的词条 '+button('global',state.showGlobal?'收起自动项':'显示自动项')+'</div>';
}

export function materialPickerPage(model, state, pageSize = 48, regional) {
  const tokens = normalizeSearchText(state.query).split(' ').filter(Boolean);
  const pending = new Set(state.pending || []);
  let rows;
  if (state.list === 'pending') rows = model.rows.filter(row => pending.has(row.id));
  else if (tokens.length) rows = model.rows.filter(row => tokens.every(token => row.search.includes(token)));
  else rows = model.rows.filter(row => (!state.layer || row.category.layer === state.layer) && row.parentId === state.parentId);
  if (regional && !state.showGlobal && state.list !== 'pending') rows=rows.filter(row=>!regional.hidden.has(row.id));
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(Math.max(0, state.page || 0), pageCount - 1);
  return { rows: rows.slice(page * pageSize, (page + 1) * pageSize), total: rows.length, pageCount, page };
}

export function togglePendingMaterial(state, bindings, id) {
  if (bindings.some(row => row.categoryId === id)) return;
  state.pending ||= [];
  state.pending = state.pending.includes(id) ? state.pending.filter(value => value !== id) : [...state.pending, id];
}

export function commitPendingMaterials(draft) {
  const state = draft.materials;
  if (!state) return;
  const linked = new Set(draft.bindings.map(row => row.categoryId));
  for (const id of state.pending || []) if (!linked.has(id)) {
    draft.bindings.push({ categoryId: id, enabled: true }); linked.add(id);
  }
  state.pending = []; state.view = 'linked'; state.preview = null;
}

export function placeMaterialsState(draft) {
  return draft.materials ||= { view: 'linked', layer: '', parentId: null, query: '', list: 'browse', page: 0, pending: [], preview: null, positions: {} };
}

export function createPlaceMaterialsPanel(ui, { render, getHost, changed }) {
  const current = () => ui.state.placeEditor;
  let climateRequest = 0, climateSave = Promise.resolve();
  const state = () => placeMaterialsState(current());
  const index = () => buildPlaceMaterialIndex(ui.engine.data.materialLibrary?.categories,ui.engine.data.materialLibrary);
  const key = s => s.view === 'preview' ? `preview:${s.preview.categoryId}` : s.view === 'choose' ? `choose:${s.list}:${s.layer}:${s.parentId || ''}:${s.query}:${s.page}` : 'linked';

  function capture(host) {
    const draft = current();
    if (!draft?.materials || !host?.dataset.materialViewKey) return;
    const content = host.querySelector('.lj-place-content'), focused = host.contains(document.activeElement) ? document.activeElement : null;
    draft.materials.positions[host.dataset.materialViewKey] = { top: content?.scrollTop || 0, focus: focused?.dataset.pmFocus || '', start: focused?.selectionStart, end: focused?.selectionEnd };
  }

  function restore(host) {
    const s = state(); host.dataset.materialViewKey = key(s);
    const position = s.positions[key(s)]; if (!position) return;
    const content = host.querySelector('.lj-place-content'); if (content) content.scrollTop = position.top;
    const focus = [...host.querySelectorAll('[data-pm-focus]')].find(node => node.dataset.pmFocus === position.focus);
    if (focus) { focus.focus({ preventScroll: true }); if (typeof focus.setSelectionRange === 'function' && position.start != null) focus.setSelectionRange(position.start, position.end); }
  }

  const button = (action, label, extra = '') => `<button type="button" data-pm-action="${action}" ${extra}>${label}</button>`;
  const path = row => `<small class="lj-material-path">${esc(row?.pathText || '词条已不在当前分类中')}${row?.category.scopeNote ? ' · '+esc(row.category.scopeNote) : ''}</small>`;

  function draftEntity(draft) {
    return ui.bridge.catalog.get?.(draft.id) || { id: draft.id, ...draft.values };
  }

  function currentClimateRegionId(draft) {
    const library = ui.engine.data.materialLibrary;
    if (!library) return '';
    return previewClimateRegion(draftEntity(draft),ui.engine.data);
  }

  function saveClimateRegion(draft, nextRegionId) {
    if (draft.isNew) return;
    const request = ++climateRequest, isCurrent = () => request === climateRequest && current() === draft;
    const operation = climateSave.then(() => persistClimateRegion(draft, nextRegionId, isCurrent));
    climateSave = operation.catch(() => {});
    return operation;
  }

  async function persistClimateRegion(draft, nextRegionId, isCurrent) {
    if (!isCurrent()) return;
    const library = ui.engine.data.materialLibrary;
    if (!library) return;
    let entity;
    try { entity = await ui.bridge.catalog.resolve?.(draft.id, { regionCode: draft.values?.regionCode || ui.state.regionCode }) || draftEntity(draft); }
    catch (error) { if (isCurrent()) throw error; return; }
    if (!isCurrent()) return;
    const storageKey = placeStorageId(entity, ui.engine.data) || draft.id;
    const value = normalizeMaterialLibrary(ui.bridge.store.read().materialLibrary || {});
    const existing = value.places[storageKey] || library.places[storageKey] || {};
    value.places[storageKey] = {
      ...existing,
      id: storageKey,
      name: draft.values?.name || entity.name || entity.label || draft.id,
      aliases: entity.aliases || [],
      fullNames: draft.values?.fullNames?.length ? draft.values.fullNames : (entity.fullNames || [draft.values?.name || entity.name || draft.id]),
      ...(entity.legacyPlaceId ? { legacyPlaceId: entity.legacyPlaceId } : {}),
      sourceIds: placeIdentityIds(entity, ui.engine.data),
      adminPath: entity.adminPath || [],
      adminNodes: entity.adminNodes || [],
      regionCode: draft.values?.regionCode || entity.regionCode || null,
      coordinates: draft.values?.coordinates || entity.coordinates || null,
      type: draft.values?.type || entity.type || '',
      kind: entity.kind || '',
      climateRegionId: nextRegionId || null,
    };
    try { await ui.bridge.session.runtime.saveMaterialLibrary(value); }
    catch (error) { if (isCurrent()) throw error; return; }
    if (isCurrent()) { ui.notify('适用地域已保存'); render(); }
  }

  function climateRegionBar(draft, locked) {
    const library = ui.engine.data.materialLibrary;
    const regions = Object.values(library?.regions || {});
    if (!library || !regions.length || draft.isNew) return '';
    const activeId = currentClimateRegionId(draft);
    const options = regions.map(region => {
      const label = regionPath(library, region.id)
        .filter(row => library.isolatedBoard || row.id !== 'jp' || row.id === region.id)
        .map(row => row.name)
        .join(' › ');
      return `<option value="${esc(region.id)}" ${region.id === activeId ? 'selected' : ''}>${esc(label)}</option>`;
    }).join('');
    return `<div class="lj-climate-region-bar"><label for="lj-place-climate-region">适用地域（即时保存）</label><select id="lj-place-climate-region" data-pm-climate-region ${locked ? 'disabled' : ''}><option value="" ${activeId ? '' : 'selected'}>自动推断／待确认</option>${options}</select></div>`;
  }

  // Flat single-row inline actions: [预览] [去词条 ↗] [暂停/启用] [×移除]
  function linkedMarkup(draft, locked, restoreControl) {
    const model = index(), contentStats = summarizeCategoryContent(ui.engine);
    const entity = draftEntity(draft), typeId = draft.values?.typeId;
    const candidate = typeId ? { ...entity, materialTypeId:typeId, classificationId:typeId, typeId, typePathIds:[typeId] } : entity;
    const authored = ui.bridge.placeReadingIndex?.hasIndependentContent?.(entity) || Object.values(draft.bodies || {}).some(value => String(value || '').trim());
    const autoId = !authored && assignedPlaceTypeCategory(candidate, ui.engine.data.materialLibrary);
    const readableId = autoId && resolveAutoPlaceTypeCategory(candidate, ui.engine.data);
    const autoRow = model.byId.get(autoId);
    const manual = draft.bindings.filter(binding => binding.categoryId !== autoId);
    let autoSection = '';
    if (autoRow) {
      const paused = draft.bindings.some(binding => binding.categoryId === autoId && binding.enabled === false);
      const replaced = autoTypeReplaced(autoId, manual, ui.engine.data.materialLibrary);
      const gate = categoryBranchState(ui.engine.data.materialLibrary, autoRow.category, '', ui.engine.normalizeSettings(ui.bridge.store.read().livingJapanSettings));
      const source = readableId && readableId !== autoId ? model.byId.get(readableId)?.category.name : '';
      const status = paused ? '默认 · 本处已停用' : replaced ? '已由手动类型替代' : !gate.effective ? '词条页已暂停' : source ? '使用上层「' + esc(source) + '」的常设正文' : readableId ? '按类型自动生效' : '暂无通用正文';
      const attr = 'data-id="' + esc(autoId) + '"';
      const previewAttr = 'data-id="' + esc(readableId || autoId) + '" data-preview-scope="' + (source ? 'base' : 'subject') + '"';
      autoSection = `<section class="lj-material-auto-section"><strong>默认场所类型词条</strong><div class="lj-material-current"><div class="lj-material-title-row"><strong>${esc(autoRow.category.name)}</strong><span class="lj-material-status">${status}</span></div><div class="lj-material-actions">${button('preview','预览',previewAttr)}${button('jump-material','去词条 ↗',attr)}${locked || replaced ? '' : button('toggle-auto',paused ? '恢复启用' : '本处停用',attr)}</div></div></section>`;
    }
    const pausedCount = manual.filter(row => row.enabled === false).length;
    return `${climateRegionBar(draft, locked)}${autoSection}` +
      `<div class="lj-material-toolbar"><div><strong>已添加的词条</strong><span class="lj-material-count">${manual.length} 条${pausedCount ? ` · ${pausedCount} 暂停` : ''}</span></div>${locked ? '' : button('add', '＋添加词条', 'class="primary" data-pm-focus="add"')}</div>` +
      `<div class="lj-material-explanation"><p class="lj-place-note">暂停后，这个地点会暂时停用该词条。</p>${restoreControl}</div>` +
      `${manual.length ? `<div class="lj-material-list">${manual.map(binding => {
        const row = model.byId.get(binding.categoryId), id = esc(binding.categoryId), paused = binding.enabled === false;
        const cBadges = materialContentLabels(contentStats.get(binding.categoryId));
        return `<div class="lj-material-linked${paused ? ' is-paused' : ''}"><div class="lj-material-linked-main"><div class="lj-material-identity"><div class="lj-material-title-row"><i class="lj-material-dot${paused ? ' is-paused' : ''}"></i><strong>${esc(row?.category.name || '已移除的词条')}</strong>${cBadges}<span class="lj-material-status${paused ? ' is-paused' : ''}">${paused ? '本地点暂停' : '启用中'}</span></div>${path(row)}</div><div class="lj-material-actions">${row ? button('preview', '预览', `data-id="${id}" data-pm-focus="view:${id}" title="在当前面板内预览正文"`) + button('jump-material', '去词条 <span aria-hidden="true">↗</span>', `data-id="${id}" class="lj-cross-jump-btn" title="跳转到「词条」页定位此分类（当前地点草稿自动保留）"`) : ''}${locked ? '' : button('toggle', paused ? '启用' : '暂停', `data-id="${id}" title="${paused ? '恢复在本地点使用' : '仅在本地点暂停'}"`) + button('remove', '×移除', `data-clear-ready="true" data-id="${id}" class="is-danger" title="从这个地点移除词条"`)}</div></div></div>`;
      }).join('')}</div>` : `<div class="lj-material-empty"><strong>还没有通用词条</strong><p>${locked ? '内置地点的通用词条由资料包提供。' : '点「＋添加词条」，可以一次选多条。'}</p></div>`}`;
  }

  function candidateRow(row, draft, s, contentStats, drillSlotKind = '') {
    const binding = draft.bindings.find(item => item.categoryId === row.id), selected = s.pending.includes(row.id), id = esc(row.id);
    const cBadges = materialContentLabels(contentStats.get(row.id));
    const drillBtn = renderDrillSlot(row.children.length, `data-pm-action="children" data-id="${id}" data-pm-focus="children:${id}"`, drillSlotKind);
    return `<div class="lj-material-candidate"><label class="lj-material-choice"><input type="checkbox" data-pm-choice="${id}" data-pm-focus="choice:${id}" ${selected || binding ? 'checked' : ''} ${binding ? 'disabled' : ''}><span><span class="lj-material-title-row"><strong>${esc(row.category.name)}</strong>${cBadges}${binding ? `<span class="lj-material-status ${binding.enabled === false ? 'is-paused' : ''}">${binding.enabled === false ? '已添加 · 暂停' : '已添加'}</span>` : ''}</span>${path(row)}</span></label><div class="lj-material-actions">${button('preview', '预览', `data-id="${id}" data-pm-focus="view:${id}" title="在当前面板内预览正文与条件"`)}${button('jump-material', '去词条 <span aria-hidden="true">↗</span>', `data-id="${id}" class="lj-cross-jump-btn" title="跳转到「词条」页定位此分类（保留本地点草稿）"`)}${drillBtn}</div></div>`;
  }

  function chooserResults(draft) {
    const s = state(), model = index(), contentStats = summarizeCategoryContent(ui.engine);
    const search = Boolean(s.query.trim()), root = s.list === 'browse' && !search && !s.layer && !s.parentId;
    if (root) return materialPickerHome(button, true);
    const policy=ui.bridge.store.read().livingJapanSettings;
    const regional=foldedRegionalRows(model,ui.engine.data.materialLibrary,policy,draft.bindings,s.pending);
    const result = materialPickerPage(model,s,48,regional); s.page = result.page;
    const parent = model.byId.get(s.parentId), location = parent?.pathText || materialPickerLayerLabel(s.layer);
    const drillSlotKind = drillSlotKindForCounts(result.rows.map(row => row?.children?.length || 0));
    const rows = result.rows.map(row=>candidateRow(row,draft,s,contentStats,drillSlotKind)).join('');
    return `${!search && s.list === 'browse' ? `<div class="lj-material-location">${button('up', '‹ 上一级', 'class="lj-nav-back-accent" data-pm-focus="up"')}<span>${esc(location)}</span></div>` : ''}${regionalPickerNote(regional,s,button)}<div class="lj-material-result-count">${s.list === 'pending' ? '本次待添加' : search ? '搜索结果' : '当前分类'} · ${result.total} 项</div>${rows || `<div class="lj-material-empty"><strong>${s.list === 'pending' ? '还没有勾选词条' : search ? '没有匹配的词条' : '此分类暂无下级词条'}</strong>${s.list === 'pending' ? button('browse', '返回浏览', 'class="lj-nav-back-accent"') : search ? button('clear-search', '清空搜索', 'data-clear-ready="true"') : ''}</div>`}${result.pageCount > 1 ? `<div class="lj-material-pagination">${button('previous', '上一页', `${result.page === 0 ? 'disabled' : ''}`)}<span>${result.page + 1} / ${result.pageCount}</span>${button('next', '下一页', `${result.page === result.pageCount - 1 ? 'disabled' : ''}`)}</div>` : ''}`;
  }

  function chooserMarkup(draft) {
    const s = state();
    return `<div class="lj-material-picker-tools"><div class="lj-material-search"><label class="lj-sr-only" for="lj-place-material-query">搜索词条名称或分类</label><span>⌕</span><input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" id="lj-place-material-query" type="search" data-pm-query data-pm-focus="query" placeholder="搜索词条名称或分类…" value="${esc(s.query)}"><button type="button" data-clear-ready="true" data-pm-action="clear-search" aria-label="清空搜索" ${s.query ? '' : 'hidden'}>×</button></div><div class="lj-material-view-tabs" aria-label="选择范围">${button('browse', '分类浏览', `aria-pressed="${s.list === 'browse'}" data-pm-focus="browse"`)}${button('pending', `已勾选 (<span data-pm-pending-count>${s.pending.length}</span>)`, `aria-pressed="${s.list === 'pending'}" data-pm-focus="pending"`)}</div></div><div data-pm-results>${chooserResults(draft)}</div>`;
  }

  function previewMarkup(draft) {
    const p=state().preview, row=index().byId.get(p.categoryId);
    if (p.refreshOnReturn) { p.refreshOnReturn=false; queueMicrotask(()=>{if(current()===draft && state().preview===p)void loadPreview();}); }
    return path(row)+renderMaterialPreview(p,[currentClimateRegionId(draft)],button,ui.engine.data.materialLibrary);
  }

  function markup(draft, locked, restoreControl = '') {
    const s = placeMaterialsState(draft);
    const placeName = draft.values?.name || draft.snapshot?.values?.name || (draft.isNew ? '新地点' : draft.id);
    if (s.view === 'choose') return { immersive: true, header: `${button('cancel-choice', '‹ 返回通用词条', 'data-pm-focus="cancel-choice" class="lj-place-back lj-nav-back-accent"')}<strong>添加词条 · ${esc(placeName)}</strong>`, content: chooserMarkup(draft), footer: `<span role="status">已勾选 <b data-pm-pending-count>${s.pending.length}</b> 条</span>${button('cancel-choice', '取消')}${button('complete', `完成选择${s.pending.length ? ` (${s.pending.length})` : ''}`, `class="primary" data-pm-complete ${s.pending.length ? '' : 'disabled'}`)}` };
    if (s.view === 'preview') {
      const content = previewMarkup(draft), catName = index().byId.get(s.preview.categoryId)?.category.name || s.preview.categoryId;
      return { immersive: true, header: `${button('back-preview', '‹ 返回', 'data-pm-focus="back-preview" class="lj-place-back lj-nav-back-accent"')}<strong>预览词条 · ${esc(catName)}</strong>`, content, footer: `<span>已保留「${esc(placeName)}」的地点草稿</span>` };
    }
    return { immersive: false, content: linkedMarkup(draft, locked, restoreControl) };
  }

  function updateSearch(host) {
    const d = current(), s = state(), results = host.querySelector('[data-pm-results]');
    if (results) results.innerHTML = chooserResults(d);
    host.dataset.materialViewKey = key(s);
    const content = host.querySelector('.lj-place-content'); if (content) content.scrollTop = 0;
  }

  function input(event, host) {
    if (!event.target.hasAttribute('data-pm-query')) return false;
    const s = state(); s.query = event.target.value; s.page = 0; s.list = 'browse';
    const clearBtn = host.querySelector('.lj-material-search [data-pm-action="clear-search"]');
    if (clearBtn) clearBtn.hidden = !s.query;
    if (!event.isComposing) updateSearch(host);
    for (const node of host.querySelectorAll('[data-pm-action="browse"],[data-pm-action="pending"]')) node.setAttribute('aria-pressed', String(node.dataset.pmAction === s.list));
    return true;
  }

  async function loadPreview() {
    const d = current(), s = state(), p = s.preview;
    if (!p) return;
    const request = p.request = (p.request || 0) + 1;
    p.loading = true; p.error = ''; render();
    try { p.rows=await loadMaterialPreview(ui,p.categoryId,p.scope); }
    catch (error) { if (current() === d && s.preview === p && p.request === request) { p.error = error.message || '请重新读取。'; ui.notify('正文读取失败：' + p.error, 'error'); } }
    finally { if (current() === d && s.preview === p && p.request === request) { p.loading = false; render(); } }
  }

  async function change(event) {
    const n = event.target, d = current(), s = state();
    if (n.hasAttribute('data-pm-climate-region')) { await saveClimateRegion(d, n.value); return true; }
    if (n.dataset.pmChoice) { if (d.snapshot.permissions.structure) { togglePendingMaterial(s, d.bindings, n.dataset.pmChoice); render(); } return true; }
    return false;
  }

  async function action(n) {
    const d = current(), s = state(), cmd = n.dataset.pmAction, id = n.dataset.id, locked = !d.snapshot.permissions.structure;
    capture(getHost());
    if (['add', 'complete', 'toggle', 'toggle-auto', 'remove'].includes(cmd) && locked) return;
    if (cmd === 'add') Object.assign(s, { view: 'choose', pending: [], query: '', list: 'browse', layer: '', parentId: null, page: 0, preview: null });
    if (cmd === 'cancel-choice') { s.pending = []; s.view = 'linked'; s.preview = null; }
    if (cmd === 'complete') { commitPendingMaterials(d); changed(); }
    if (cmd === 'toggle-auto') {
      const previous = d.bindings.find(row => row.categoryId === id);
      if (previous?.enabled === false) d.bindings = d.bindings.filter(row => row !== previous);
      else if (previous) previous.enabled = false;
      else d.bindings.push({categoryId:id, enabled:false, autoTypeOverride:true});
      changed();
    }
    if (cmd === 'toggle') { const binding = d.bindings.find(row => row.categoryId === id); if (binding) binding.enabled = binding.enabled === false; changed(); }
    if (cmd === 'remove') { d.bindings = d.bindings.filter(row => row.categoryId !== id); changed(); }
    if (cmd === 'global') { s.showGlobal = !s.showGlobal; s.page = 0; }
    if (cmd === 'layer') Object.assign(s, { layer: n.dataset.layer, parentId: null, page: 0, list: 'browse', query: '' });
    if (cmd === 'children') { const row = index().byId.get(id); if (row) Object.assign(s, { layer: row.category.layer, parentId: id, page: 0, list: 'browse', query: '' }); }
    if (cmd === 'up') {
      const row = index().byId.get(s.parentId);
      if (row) s.parentId = row.parentId;
      else Object.assign(s, { layer: '', parentId: null });
      s.page = 0;
    }
    if (cmd === 'browse' || cmd === 'pending') { s.list = cmd; s.page = 0; }
    if (cmd === 'clear-search') { s.query = ''; s.page = 0; }
    if (cmd === 'previous') s.page = Math.max(0, s.page - 1);
    if (cmd === 'next') s.page++;
    if (cmd === 'preview') { s.preview = { categoryId: id, scope:n.dataset.previewScope, from: s.view, rows: [], loading: false }; s.view = 'preview'; await loadPreview(); return; }
    if (cmd === 'toggle-slice') { n.disabled=true; await togglePreviewSlice(ui,n.dataset.packageId); await loadPreview(); return; }
    if (cmd === 'retry-preview') { await loadPreview(); return; }
    if (cmd === 'back-preview') { s.view = s.preview.from; s.preview = null; }
    if (cmd === 'jump-material') { await ui.jumpToPlaceMaterialCategory?.(id, currentClimateRegionId(d)); return; }
    if (cmd === 'edit-material') { if (s.preview.loading) return; if (await ui.editPlaceMaterial(n.dataset.packageId,n.dataset.slotKey)) s.preview.refreshOnReturn=true; return; }
    render();
  }

  return { markup, capture, restore, input, change, action };
}
