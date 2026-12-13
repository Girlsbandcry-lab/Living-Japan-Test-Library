import { directPlaceAreas,regionGroupUsage } from '../src/region-groups.js';
import {jumpLabel} from './jump-label.js';
import { boardCoordinateLabel } from '../src/board-map.js';
import { BOARD_ADMIN_LEVELS, allowsBoardRegionContainers, boardContainerLabel } from '../src/board-region-containers.js';
import { $, esc, confirmTextDraftExit, pulseCue } from './dom.js';
import { permitsPlaceField, isEditableRailStationType, livingAreaTypeRole } from '../src/place-edits.js';
import { resolveCanonicalTypeId } from '../src/place-taxonomy-v3.js';
import { isPlaceNumber, isWorkPlaceId } from '../src/place-numbers.js';
import { listPlaceExclusiveEntries, renderPlaceExclusiveSection, handlePlaceExclusiveAction, requestLeavePlaceExclusiveModal, toggleExclusiveProse } from '../src/place-exclusive-entries.js';
import { createPlaceMaterialsPanel, commitPendingMaterials, ensurePlaceEditorStyles } from './place-materials.js';
import {placeProsePill,placeProseDrawer,handleProseEdition} from './place-prose-pill.js';
import { interfaceMode } from './interface-mode.js';
import { openPlaceTypePicker } from './place-type-picker.js';
import { placeTypeChoices, searchPlaceTypes, typeBadges } from '../src/place-type-choices.js';
export { placeTypeChoices, searchPlaceTypes };
import { unassignedPlaceLabel } from './place-heading.js';

// LJ-R37-PERSONAL-DELETE: both entry points use the saved personal creation as their authority.
export async function canDeletePersonalPlace(ui, id) {
  return interfaceMode(ui) !== 'simple' && Object.hasOwn(ui.bridge.store.read().placeEdits?.created || {}, id)
    && !await ui.bridge.catalog.resolveBuiltin(id);
}
export async function confirmPersonalPlaceDeletion(ui, id) {
  if (interfaceMode(ui) === 'simple') return false;
  const state = ui.bridge.store.read(), edits=state.placeEdits || {};
  const saved = edits.created?.[id];
  if (!saved) return false;
  const children = new Set(), districtReturns = new Set();
  for (const table of [edits.created, edits.overrides]) {
    for (const [otherId, row] of Object.entries(table || {})) {
      if (otherId !== id && row.parentId === id) {
        children.add(otherId);
        if (row.livingAreaSourceAdminId) districtReturns.add(otherId);
      }
    }
  }
  const directReturns = children.size-districtReturns.size;
  const title = saved.name || id;
  const data=ui.engine.data;
  const groups=Object.values(state.materialLibrary?.regions || {}).filter(r=>r.scopeKind==='group' && r.memberIds.includes(id));
  const areas=directPlaceAreas(data,id);
  const usage=rows=>regionGroupUsage(data,new Set(rows.map(r=>r.id)));
  const direct=usage(areas);
  const ranges=[...groups,...areas.filter(row=>row.memberIds || direct.total || direct.folders)];
  const empty=ranges.filter(row=>(row.memberIds?.length ?? 1)===1).length;
  const links=[];
  if (groups.length) links.push({id:'groups',label:'地区组合·'+groups.length+' →'});
  if (direct.total) links.push({id:'direct',label:jumpLabel('region','package','直接指定·'+direct.total+' 条')});
  if (direct.folders) links.push({id:'folders',label:jumpLabel('region','package','直接指定·'+direct.folders+' 个目录')});
  const summary=({total,folders})=>[total && total+' 条词条',folders && folders+' 个目录'].filter(Boolean).join('、');
  const combined=ranges.length>3 && summary(usage(ranges));
  const affected=ranges.length<=3 ? ranges.map(r=>{
    const count=summary(usage([r]));
    return (r.scopeKind==='group'?'组合':'指定地区')+'「'+r.name+'」'+(count?' · '+count:'')+'，删除后剩 '+((r.memberIds?.length ?? 1)-1)+' 处。';
  }) : ['将从 '+ranges.length+' 个范围移除'+(combined?'，涉及 '+combined:'')+'。'];
  const message = [
    `将永久删除个人自建点位「${title}」（#${id}），并一并清理其常驻正文、专属切片、通用词条挂接与收藏记录。`,
    districtReturns.size ? `框选收编的 ${districtReturns.size} 处地点将退回原所属市区町村。` : '',
    directReturns ? (districtReturns.size ? `其余 ${directReturns} 处子点位将自动归到上一级。` : `该点位下现有的 ${directReturns} 处子点位将自动上移归属至上一级。`) : '',
    ...affected,
    empty?empty+' 个范围将缺少成员，相关词条暂停按地区自动带出，补选后恢复。':'',
    '删除后不可撤销。',
  ].filter(Boolean).join('\n');
  const answer = await ui.ask({title:`删除自建点位「${title}」？`, message,
    choices:[{id:'cancel',label:'取消'},...links,{id:'delete',label:'确认删除',primary:true}]});
  if (links.some(link=>link.id===answer)) await ui.showPlaceReferences(id,answer);
  return answer === 'delete' && interfaceMode(ui) !== 'simple';
}

// LJ-BINDING-TYPE-GROUP-20261102: display-only partition; selections and macro rules keep their existing identities.

const copy = value => value == null ? value : JSON.parse(JSON.stringify(value));
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);


export function createPlaceDraft(snapshot) {
  return {
    snapshot: copy(snapshot),
    id: snapshot.id,
    isNew: snapshot.isNew,
    // LJ-R70-NEW-PLACE-EXCLUSIVE
    ...(snapshot.isNew ? {exclusiveEntries:[]} : {}),
    writeTarget: copy(snapshot.writeTarget),
    personalShadowed: snapshot.personalShadowed,
    values: copy(snapshot.values),
    bodies: Object.fromEntries(snapshot.bodyVariants.map(v => [v.slotKey, v.body || ''])),
    bindings: copy(snapshot.bindings || []),
    restoreFields: [],
    restoreBodies: [],
    restoreAll: false,
    tab: 'data',
    bodyKey: snapshot.bodyVariants[0]?.slotKey || '',
    active: true,
  };
}

export function restorePlaceDraftField(draft, field) {
  draft.values[field] = copy(draft.snapshot.builtin?.[field] ?? (Array.isArray(draft.values[field]) ? [] : null));
  if (!draft.restoreFields.includes(field)) draft.restoreFields.push(field);
  if (field==='boundaryGeometry' || field==='parentId') delete draft.livingAreaMembership;
}

export function restorePlaceDraftAll(draft) {
  for (const field of Object.keys(draft.values)) if (Object.hasOwn(draft.snapshot.builtin || {}, field)) restorePlaceDraftField(draft, field);
  for (const variant of draft.snapshot.bodyVariants) if (!variant.userSlot) {
    draft.bodies[variant.slotKey] = variant.builtinBody || '';
    if (!draft.restoreBodies.includes(variant.slotKey)) draft.restoreBodies.push(variant.slotKey);
  }
  draft.bindings = copy(draft.snapshot.builtin?.bindings || []);
  draft.restoreAll = true;
  delete draft.livingAreaMembership;
}

export function placeDraftPayload(draft) {
  const restored = draft.restoreFields.filter(field => equal(field === 'bindings' ? draft.bindings : draft.values[field], draft.snapshot.builtin?.[field] ?? (field === 'bindings' || Array.isArray(draft.values[field]) ? [] : null)));
  const fields = Object.fromEntries(Object.entries(draft.values).filter(([field, value]) => draft.isNew || !restored.includes(field) && (!equal(value, draft.snapshot.values[field]) || draft.restoreAll && !equal(value, draft.snapshot.builtin?.[field]))));
  const restoreBodies = draft.restoreBodies.filter(key => draft.bodies[key] === (draft.snapshot.bodyVariants.find(v => v.slotKey === key)?.builtinBody || ''));
  const bodies = Object.fromEntries(Object.entries(draft.bodies).filter(([key, value]) => {
    const variant = draft.snapshot.bodyVariants.find(v => v.slotKey === key);
    return !restoreBodies.includes(key) && (value !== (variant?.body || '') || draft.restoreAll && !variant?.userSlot && value !== (variant?.builtinBody || ''));
  }));
  const bindingsChanged = !restored.includes('bindings') && (!equal(draft.bindings, draft.snapshot.bindings || []) || draft.restoreAll && !equal(draft.bindings, draft.snapshot.builtin?.bindings || []));
  return { isNew: draft.isNew, fields, bodies,
    ...(draft.isNew && draft.exclusiveEntries?.length ? {exclusiveEntries:copy(draft.exclusiveEntries)} : {}),
    ...(draft.writeTarget ? {writeTarget:copy(draft.writeTarget)} : {}),
    ...(draft.livingAreaMembership ? {livingAreaMembership:copy(draft.livingAreaMembership)} : {}),
    ...(bindingsChanged ? { bindings: copy(draft.bindings) } : {}), restoreFields: restored, restoreBodies, restoreAll: draft.restoreAll };
}

// LJ-PLACE-EDITOR-BATCH13: top-left direct back button, light clean/dirty exit guardrail, neutral POI wording & reserved exclusive-entry slot.
export function createPlaceEditor(ui) {
  const choicesFor = draft => {
    const choices=placeTypeChoices(ui.engine.data.materialLibrary?.categories || {});
    const allowRegions=draft.snapshot.allowRegionContainers ?? allowsBoardRegionContainers({boardId:ui.bridge.board?.id || ui.bridge.board?.mapId});
    return allowRegions ? choices.concat(placeTypeChoices(BOARD_ADMIN_LEVELS)) : choices;
  };
  ensurePlaceEditorStyles();
  let host = null, busy = false, parentResults = [], stationResults = [];
  let parentSearchTimer = null, stationSearchTimer = null, composingSearch = false;
  const current = () => ui.state.placeEditor;
  const runtime = () => ui.bridge.session.runtime;
  let wasDirty = false;
  const materials = createPlaceMaterialsPanel(ui, { render, getHost: () => host, changed: () => { updateFieldState('bindings'); syncSaveFooter(); } });
  const saveStatus = changed => changed ? '● 有未保存修改 · Ctrl+S 保存'
    : current()?.isNew ? '新地点尚未保存' : '已是最新保存 · 可继续编辑或返回';
  function syncSaveFooter() {
    if (!host) return;
    const isNowDirty = dirty();
    const statusEl = host.querySelector('footer>[role="status"]');
    if (statusEl && !busy) statusEl.textContent = saveStatus(isNowDirty);
    const saveBtn = host.querySelector('[data-place-edit="save"]');
    if (saveBtn) {
      saveBtn.classList.toggle('is-dirty-ready', isNowDirty && !busy);
      if (!wasDirty && isNowDirty) pulseCue(saveBtn, 'is-cue-pulse', 620);
    }
    wasDirty = isNowDirty;
  }

  const draftPanel = () => host?.parentElement?.querySelector('[data-lj-exclusive-draft]');
  function suspend() {
    if (draftPanel()) return;
    clearTimeout(parentSearchTimer); clearTimeout(stationSearchTimer);
    const d = current(), textarea = host?.querySelector('[data-place-body]');
    if (d && textarea) {
      d.bodyPositions ||= {};
      d.bodyPositions[textarea.dataset.placeBody] = { top: textarea.scrollTop, start: textarea.selectionStart, end: textarea.selectionEnd };
    }
    const textContent = host?.querySelector('.lj-place-content:has(.lj-place-body)');
    if (d && textContent) d.textScroll = textContent.scrollTop;
    materials.capture(host); host?.remove(); host = null; document.body.classList.remove('lj-place-editing');
  }

  function dirty() {
    const d = current(); if (!d) return false;
    if (d.materials?.pending?.length || d.livingAreaMembership?.adoptIds.length || d.livingAreaMembership?.releaseIds.length) return true;
    if (d.isNew) return Boolean(d.exclusiveEntries?.length || draftPanel()?.isExclusiveDirty?.()) || !equal(d.values, d.snapshot.values) || !equal(d.bindings, d.snapshot.bindings || []) || !equal(d.bodies, Object.fromEntries(d.snapshot.bodyVariants.map(v => [v.slotKey, v.body || ''])));
    const p = placeDraftPayload(d);
    return Boolean(p.restoreAll || p.restoreFields.length || p.restoreBodies.length || Object.keys(p.fields).length || Object.keys(p.bodies).length || p.bindings);
  }

  function discard() {
    const readerReturn = current()?.readerReturn;
    suspend();
    delete ui.state.placeEditor;
    return readerReturn;
  }

  async function requestLeave({ returnToSource = false, ask = ui.ask } = {}) {
    if (busy) return false; if (!current()) return true;
    if (draftPanel() && !await requestLeavePlaceExclusiveModal(document, ask)) return false;
    const answer = dirty() ? await confirmTextDraftExit(ui, current().materials?.pending?.length, ask) : 'discard';
    if (answer === 'save') return save({ navigate: returnToSource });
    if (answer !== 'discard') return false;
    const d = current(), readerReturn = discard();
    if (returnToSource) {
      if (readerReturn) await ui.restorePlaceReader(readerReturn);
      else if (d.wasCreatedInSession) await ui.locateSavedPlace(d.id);
      else await ui.refresh();
    }
    return true;
  }

  async function open(entity = null, options = {}) {
    const d = current(), unassigned = entity?.unassigned;
    if (interfaceMode(ui) === 'simple' && !unassigned) return false;
    if (d && d.id === entity?.id) {
      if (!(await ui.showPage('region', { keepPlaceDraft: true }))) return false;
      d.active = true; d.tab = options.tab || d.tab;
      d.unassigned = unassigned;
      if (d.snapshot.bodyVariants.some(v => v.slotKey === options.bodyKey)) d.bodyKey = options.bodyKey;
      if (options.readerReturn) d.readerReturn = options.readerReturn;
      if (d.tab === 'text') await readWorkExclusive(d);
      render(); return true;
    }
    if (d && !(await requestLeave())) return false;
    if (!(await ui.reader.leave())) return false;
    const snapshot = await runtime().readPlaceEdit(entity, { writeTarget: { type: 'personal' }, ...options });
    parentResults = []; stationResults = [];
    const draft = createPlaceDraft(snapshot);
    draft.allowSimple = Boolean(unassigned);
    draft.unassigned = unassigned;
    if (options.initialLivingArea) {
      const {livingAreaMembership,...range}=options.initialLivingArea;
      const type=choicesFor(draft).find(row=>row.id==='ex.living-belt.small-belt');
      Object.assign(draft.values,range,{typeId:type.id,type:type.name});
      draft.livingAreaMembership=copy(livingAreaMembership);
    }
    draft.tab = options.tab || 'data';
    if (snapshot.bodyVariants.some(v => v.slotKey === options.bodyKey)) draft.bodyKey = options.bodyKey;
    if (options.readerReturn) draft.readerReturn = options.readerReturn;
    if (snapshot.values.parentId) {
      const parent = await ui.bridge.catalog.browseNode(snapshot.values.parentId);
      draft.selectedParent = parentSummary(parent);
    }
    if (snapshot.values.mapStationId) {
      const station = await ui.bridge.catalog.resolve(snapshot.values.mapStationId);
      draft.stationLabel = station?.name || snapshot.values.mapStationId;
    }
    await readWorkExclusive(draft);
    if (!(await ui.showPage('region', { keepPlaceDraft: true }))) return false;
    ui.state.placeEditor = draft; render(); return true;
  }

  function captureEditorView() {
    const focused = host?.contains(document.activeElement) ? document.activeElement : null;
    const selector = focused?.id ? '#' + CSS.escape(focused.id)
      : focused?.dataset.placeEdit ? `[data-place-edit="${CSS.escape(focused.dataset.placeEdit)}"]` : null;
    return { top: host?.querySelector('.lj-place-content')?.scrollTop || 0, selector,
      start: focused?.selectionStart, end: focused?.selectionEnd };
  }

  function restoreEditorView(view) {
    const focused = view.selector && host?.querySelector(view.selector);
    focused?.focus({ preventScroll: true });
    if (focused && view.start != null) focused.setSelectionRange(view.start, view.end);
    const content = host?.querySelector('.lj-place-content');
    if (content) content.scrollTop = view.top;
  }

  // LJ-R45-PLACE-SAVE-STAY: start the next edit from the model actually written.
  async function save({ navigate = true, stayInEditor = false } = {}) {
    const d = current(); if (!d || busy) return false;
    if (stayInEditor && !d.isNew && !dirty()) {
      ui.notify('当前点位资料已是最新保存状态'); return true;
    }
    const view = captureEditorView();
    materials.capture(host);
    const { readerReturn, ...fields } = d, savingDraft = copy(fields);
    commitPendingMaterials(savingDraft,ui.engine.data.materialLibrary); busy = true; render();
    let saved;
    try { saved = await runtime().savePlaceEdit(d.id, placeDraftPayload(savingDraft)); }
    catch (error) { ui.notify(error.message, 'error'); return false; }
    finally { busy = false; if (!saved && current() === d) { render(); restoreEditorView(view); } }
    const placement = stayInEditor && !saved.removed && typeof ui.bridge.catalog.unassignedFor === 'function'
      ? await ui.bridge.catalog.unassignedFor(saved.id) : d.unassigned;
    if (stayInEditor && !saved.removed && (interfaceMode(ui) !== 'simple' || placement)) {
      suspend();
      const next = createPlaceDraft(saved);
      if (saved.bodyVariants.some(v => v.slotKey === d.bodyKey)) next.bodyKey = d.bodyKey;
      Object.assign(next, { tab: d.tab, compareBody: d.compareBody, readerReturn,
        selectedParent:d.selectedParent, namesOpen:d.namesOpen, stationLabel: d.stationLabel, allowSimple: Boolean(placement),
        unassigned: placement,
        wasCreatedInSession: Boolean(d.isNew || d.wasCreatedInSession), textScroll: d.textScroll,
        bodyPositions: { ...d.bodyPositions } });
      if (d.bodyPositions?.[d.bodyKey]) next.bodyPositions[next.bodyKey] = d.bodyPositions[d.bodyKey];
      if (d.materials) {
        next.materials = { ...d.materials, pending: [] };
        if (next.materials.view === 'choose') Object.assign(next.materials, { view: 'linked', preview: null });
      }
      ui.state.placeEditor = next;
      await readWorkExclusive(next);
      await ui.refresh();
      if (current() === next) {
        if (!host) render();
        restoreEditorView(view);
      }
    } else {
      discard();
      await ui.refresh();
      if (navigate) {
        if (readerReturn) await ui.restorePlaceReader(readerReturn, { id: saved.id || d.id, removed: saved.removed });
        else if (!saved.removed) await ui.locateSavedPlace(saved.id || d.id);
      }
    }
    ui.notify(saved.removed ? '个人点位资料已清除' : d.isNew ? '自建点位已保存' : '点位资料已保存');
    return true;
  }

  const permission = field => field === 'body' || permitsPlaceField(current().snapshot.permissions, field);

  function fieldState(field) {
    const d = current(), value = field === 'bindings' ? d.bindings : d.values[field], builtin = d.snapshot.builtin?.[field];
    const restored = d.restoreFields.includes(field) && equal(value, builtin ?? (field === 'bindings' ? [] : null));
    const changed = d.snapshot.overriddenFields.includes(field) || !equal(value, field === 'bindings' ? d.snapshot.bindings : d.snapshot.values[field]) || field === 'type' && ['typeId','displayType'].some(key => d.snapshot.overriddenFields.includes(key) || !equal(d.values[key], d.snapshot.values[key]));
    return { restored, changed };
  }

  function restoreButton(field) {
    const d = current(); if (!d.snapshot.hasBuiltin || !permission(field)) return '';
    const { restored, changed } = fieldState(field);
    return `<span class="lj-place-field-state" data-place-state="${field}" ${restored || changed ? '' : 'hidden'}><small>${restored ? '待存恢复' : '已改'}</small><button type="button" data-place-edit="restore-field" data-field="${field}" ${restored ? 'hidden' : ''} ${busy ? 'disabled' : ''}>恢复</button></span>`;
  }

  function updateFieldState(field) {
    const titleNode = host?.querySelector('[data-place-header-title]');
    if (titleNode && field === 'name') titleNode.textContent = editorTitle(current());
    const group = host?.querySelector(`[data-place-state="${field}"]`); if (!group) return;
    const { restored, changed } = fieldState(field);
    group.hidden = !restored && !changed;
    group.querySelector('small').textContent = restored ? '待存恢复' : '已改';
    group.querySelector('button').hidden = restored;
  }

  function bodyRestoreControl(variant) {
    const d = current(); if (!d.snapshot.hasBuiltin || !variant || variant.userSlot) return '';
    const restored = d.restoreBodies.includes(variant.slotKey) && d.bodies[variant.slotKey] === variant.builtinBody, changed = variant.custom || d.bodies[variant.slotKey] !== variant.body;
    return `<span class="lj-place-field-state" data-place-body-state ${restored || changed ? '' : 'hidden'}><small>${restored ? '待存恢复' : '已改'}</small><button type="button" data-place-edit="restore-body" ${restored ? 'hidden' : ''}>恢复内置</button></span>`;
  }

  function bodyPill(d, variant) {
    const body = d.bodies[variant?.slotKey] || '';
    const restored = d.restoreBodies.includes(variant?.slotKey) && body === variant?.builtinBody;
    return placeProsePill(ui.engine.data, variant?.packageId, d.compareBody ? variant?.builtinBody : body, {
      pending: body !== (variant?.body || '') || Boolean(restored && variant?.custom),
      draft: !restored && variant?.custom,
      original: Boolean(variant && d.compareBody),
      localBody:runtime().readPlaceData?.().placeBodyOverrides?.[d.id]?.main?.body,
    });
  }

  const bodyTotal = d => d.snapshot.bodyVariants.reduce((sum, row) => sum + String(d.bodies[row.slotKey] || '').trim().length, 0);

  function updateBodyState() {
    const group = host?.querySelector('[data-place-body-state]'), d = current(), variant = d.snapshot.bodyVariants.find(v => v.slotKey === d.bodyKey);
    if (!group || !variant) return;
    const restored = d.restoreBodies.includes(variant.slotKey) && d.bodies[variant.slotKey] === variant.builtinBody, changed = variant.custom || d.bodies[variant.slotKey] !== variant.body;
    group.hidden = !restored && !changed;
    group.querySelector('small').textContent = restored ? '待存恢复' : '已改';
    group.querySelector('button').hidden = restored;
  }

  function field(field, label, value, { multiline = false, rows = 2, readonly = false, extra = '' } = {}) {
    const disabled = readonly || !permission(field), id = 'lj-place-' + field;
    return `<div class="lj-place-field"><div class="lj-place-label"><label for="${id}">${label}</label>${restoreButton(field)}</div>${multiline ? `<textarea id="${id}" data-place-field="${field}" rows="${rows}" ${disabled ? 'disabled' : ''} ${extra}>${esc(value)}</textarea>` : `<input id="${id}" data-place-field="${field}" value="${esc(value)}" ${disabled ? 'disabled' : ''} ${extra}>`}</div>`;
  }

  // LJ-R75-PLACE-FORM: distinguish same-name parents using the path already in the results or the local catalog.
  function parentSummary(row) {
    if(!row)return null;
    const get=id=>ui.bridge.catalog.get?.(id);
    const chain=new Map();
    for(const node of row.adminNodes?.length ? row.adminNodes : (row.adminPath || []).map(get)){
      if(node && node.id!==row.id)chain.set(node.id,node.name || node.label);
    }
    const seen=new Set([row.id]), middle=[];
    for(let id=row.parentId;id && !seen.has(id) && !chain.has(id);){
      const next=get(id);
      if(!next)break;
      seen.add(id);middle.unshift(next.name || next.label);id=next.parentId;
    }
    return {id:row.id,name:row.name || row.label,path:[...chain.values(),...middle].filter(Boolean).join(' › ')};
  }

  function parentOptionsMarkup() {
    return parentResults.map(e => {
      const {name,path}=parentSummary(e);
      return `<button type="button" data-place-edit="parent" data-id="${esc(e.id)}"><b>${esc(name)}</b><small>${esc([path,e.displayType || e.type,'#'+e.id].filter(Boolean).join(' · '))}</small></button>`;
    }).join('');
  }

  function stationOptionsMarkup() {
    return stationResults.map(row => `<button type="button" data-place-edit="station-select" data-id="${esc(row.id)}"><b>${esc(row.name)}</b><small>${esc([row.regionName || row.regionCode || '', row.id].filter(Boolean).join(' · '))}</small></button>`).join('');
  }

  // In-place live search updates ONLY the candidate container without destroying input focus!
  async function findParents(query, inPlace = false) {
    const d = current(); if (!d) return;
    const term = String(query || '').trim();
    d.parentQuery = term;
    const box = host?.querySelector('[data-parent-options]');
    if (!term) {
      parentResults = [];
      if (inPlace && box) box.innerHTML = '';
      else if (!inPlace) render();
      return;
    }
    const catalog = ui.bridge.catalog, national = Boolean(catalog.searchMapStations);
    const workId = isWorkPlaceId(term), id = workId ? term : term.toUpperCase();
    const byId = workId || isPlaceNumber(id) ? await catalog.resolve(id) : null;
    const result = byId ? [byId] : await catalog.search(term, { regionCode: national ? '00' : d.values.regionCode || ui.state.regionCode, limit: 20, exactFirst: true });
    if (current() !== d || d.parentQuery !== term) return;
    parentResults = (Array.isArray(result) ? result : result?.items || []).filter(Boolean).map(item => item.entity || item).filter(e => e.id !== d.id);
    parentResults.sort((a, b) => Number(b.name === term) - Number(a.name === term) || Number(b.regionCode === d.values.regionCode) - Number(a.regionCode === d.values.regionCode));
    const liveBox = host?.querySelector('[data-parent-options]');
    if (inPlace && liveBox) {
      liveBox.innerHTML = parentResults.length ? parentOptionsMarkup() : '<div class="lj-place-opt-empty">无匹配上级点位或行政区</div>';
    } else {
      render();
    }
  }

  async function findStations(query, inPlace = false) {
    const d = current(); if (!d || !ui.bridge.catalog.searchMapStations) return;
    const term = String(query || '').trim();
    d.stationQuery = term;
    const box = host?.querySelector('[data-station-options]');
    if (!term) {
      stationResults = [];
      if (inPlace && box) box.innerHTML = '';
      else if (!inPlace) render();
      return;
    }
    const rows = await ui.bridge.catalog.searchMapStations(term);
    if (current() !== d || d.stationQuery !== term) return;
    stationResults = rows.filter(row => row.id !== d.id);
    const liveBox = host?.querySelector('[data-station-options]');
    if (inPlace && liveBox) {
      liveBox.innerHTML = stationResults.length ? stationOptionsMarkup() : '<div class="lj-place-opt-empty">无匹配地图车站</div>';
    } else {
      render();
    }
  }

  function openTypeSheet() {
    const trigger = host.querySelector('.lj-place-type-trigger');
    if (!trigger || trigger.disabled) return;
    const d = current(), {typeId} = d.values;
    openPlaceTypePicker({host,trigger,choices:choicesFor(d),currentId:typeId,currentLabel:trigger.querySelector('[data-type-name]').textContent,
      onCreate: runtime().createSpatialCategory && (fields=>runtime().createSpatialCategory(fields)),
      onPick(row) {
        if (current()!==d) return;
        const select=host.querySelector('[data-place-type]');
        if (!Array.from(select.options).some(option=>option.value===row.id)) select.add(new Option(row.name,row.id));
        select.value=row.id;
        if(row.section==='board') select.selectedOptions[0].textContent=row.name;
        select.dispatchEvent(new Event('change',{bubbles:true}));
      }});
  }

  function stationField(d) {
    if (!ui.bridge.catalog.searchMapStations || !(d.snapshot.permissions.builtinStation || isEditableRailStationType(d.values.typeId))) return '';
    const id = d.values.mapStationId, label = id ? ui.bridge.catalog.get(id)?.name || d.stationLabel || id : '未另选（使用自身或最近站）';
    return `<div class="lj-place-field"><div class="lj-place-label"><label for="lj-place-station-query">对应地图车站（选填）</label>${restoreButton('mapStationId')}</div><div class="lj-place-selected"><span class="lj-selected-pill ${id ? 'is-set' : ''}">${esc(label)}</span>${id ? '<button type="button" data-clear-ready="true" data-place-edit="station-clear">清空</button>' : ''}</div><div class="lj-place-inline"><input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" id="lj-place-station-query" type="search" data-place-station-query placeholder="输入站名或编号即时查找…" value="${esc(d.stationQuery || '')}"><button type="button" class="lj-inline-clear-btn" data-clear-ready="true" data-place-edit="station-query-clear" aria-label="清空车站搜索" ${d.stationQuery ? '' : 'hidden'}>×</button><button type="button" data-place-edit="station-search">查找</button></div><div class="lj-place-options" data-station-options>${stationOptionsMarkup()}</div></div>`;
  }

  function draftExclusiveEntity(d) {
    if (d.snapshot.administrativeReferenceOnly || d.values?.type === '行政区') return null;
    if (d.isNew) return {...d.values, id:d.id, name:editorTitle(d)};
    return ui.bridge.catalog.get?.(d.id) || { id: d.id, name: d.values?.name || d.id, type: d.values?.type || '具名地点' };
  }

  async function readWorkExclusive(d) {
    if (d.isNew || d.writeTarget?.type !== 'work' || !draftExclusiveEntity(d)) return;
    d.exclusiveEntries = await runtime().readPlaceExclusiveEntries?.(d.id,{writeTarget:d.writeTarget});
  }

  function editorTitle(d) {
    const name=d.values.name?.trim();
    return name || (d.isNew ? '新增地点' : d.snapshot.values?.name || d.id);
  }

  function placeParentLabel(d,short=false) {
    const v = d.values;
    if (v.parentId) {
      const row=d.selectedParent?.id===v.parentId ? d.selectedParent : parentSummary(ui.bridge.catalog.get?.(v.parentId));
      const known=[!short && row?.path,row?.name].filter(Boolean).join(' › ');
      const status = d.unassigned?.parentId === v.parentId ? d.unassigned : null;
      return status ? unassignedPlaceLabel(status) : known || ((short ? '#' : '上级 #') + v.parentId.replace(/^#/, ''));
    }
    const board = ui.bridge.board;
    const snapshot = d.snapshot.values;
    const openedIndependent = d.unassigned && d.unassigned.parentId === null;
    const creatingOrClearing = d.isNew || snapshot.parentId || snapshot.coordinates;
    return (!board || board.id === 'japan') && !v.coordinates && !v.boundaryGeometry
      && (openedIndependent || creatingOrClearing) ? '独立空间 · 未设上级' : '无上级';
  }

  function render() {
    if (draftPanel()) return;
    const d = current(); suspend();
    if (!d?.active || d.picker || d.rangeEditing || ui.state.page !== 'region'
        || interfaceMode(ui) === 'simple' && !d.allowSimple) return;
    host = document.createElement('section');
    host.className = 'lj-place-editor';
    host.setAttribute('aria-label', d.isNew ? '新增地点' : '编辑地点资料');
    const desktop = ui.layout === 'desktop', v = d.values, locked = !d.snapshot.permissions.structure;
    const renderedType = { type: v.type, typeId: v.typeId, displayType:v.displayType };
    const typeChoices = choicesFor(d);
    const typeById = new Map(typeChoices.map(row=>[row.id,row]));
    const choice = typeById.get(v.typeId) || typeById.get(resolveCanonicalTypeId(v.typeId));
    const currentTypeName = boardContainerLabel(v) || choice?.name || (!v.typeId && (!v.type || v.type==='具名地点') ? '未分类' : v.type);
    const selectedTypeId = choice?.id || '';
    // LJ-R75-PLACE-TYPE-CHOICE: 两页用同一分类选择器与变更事件。
    const typeControl = () => `<button id="lj-place-type-trigger" class="lj-place-type-trigger" type="button" data-place-edit="open-type-sheet" aria-haspopup="dialog" ${locked ? 'disabled' : ''}><span data-type-name>${esc(currentTypeName)}</span><small data-type-badge ${choice ? '' : 'hidden'}>${esc(typeBadges[choice?.section] || '')}</small><span>${choice?'更换分类':currentTypeName==='未分类'?'选分类以匹配同类资料':'选择分类'} ▾</span></button><select id="lj-place-type" data-place-type hidden ${locked ? 'disabled' : ''}><option value="" ${selectedTypeId ? '' : 'selected'}>${esc(v.type || '具名地点')}（当前）</option>${typeChoices.map(c => `<option value="${esc(c.id)}" ${selectedTypeId === c.id ? 'selected' : ''}>${esc(c.label || c.name)}</option>`).join('')}</select>`;
    if (desktop) { const dock = $('#loc10DetailBody'); if (!dock) return; dock.append(host); }
    else { $('#device').append(host); document.body.classList.add('lj-place-editing'); }

    const variants = d.snapshot.bodyVariants;
    const parentName = placeParentLabel(d);
    const exEntity = draftExclusiveEntity(d);
    const entries=exEntity ? d.exclusiveEntries ?? listPlaceExclusiveEntries(ui,exEntity) : [];
    let content = '', materialView = null;

    if (d.tab === 'data') {
      const modern = v.nameSurfaceVersion === 1;
      const coordinates = v.coordinates?.mapId ? boardCoordinateLabel(v.coordinates) : Number.isFinite(v.coordinates?.longitude) && Number.isFinite(v.coordinates?.latitude) ? `${v.coordinates.longitude.toFixed(5)}, ${v.coordinates.latitude.toFixed(5)}` : '尚未选点';
      const hasCoord = coordinates !== '尚未选点';
      const canClearCoordinate = hasCoord && (!ui.bridge.board || ui.bridge.board.id === 'japan')
        && !d.snapshot.hasBuiltin && d.snapshot.permissions.coordinates && !v.boundaryGeometry;
      const clearCoordinate = canClearCoordinate
        ? '<button type="button" class="lj-button" data-clear-ready="true" data-place-edit="clear-coordinate">清空落点</button>' : '';
      const typeField = `<div class="lj-place-field"><div class="lj-place-label"><label for="lj-place-type-trigger">点位分类${locked ? '' : '（选填）'}</label>${restoreButton('type')}</div>${typeControl()}</div>`;
      const beltRole = !ui.bridge.board?.id || ui.bridge.board.id==='japan' ? livingAreaTypeRole(v.typeId) : null;
      const coordField = `<div class="lj-place-field"><div class="lj-place-label"><label>地图落点${d.snapshot.permissions.coordinates ? '（选填）' : ''}</label>${restoreButton('coordinates')}</div><div class="lj-place-coord-box"><span class="lj-coord-badge ${hasCoord ? 'is-set' : 'is-unset'}">${hasCoord || !d.snapshot.permissions.coordinates ? esc(coordinates) : '地图标记需选点'}</span>${d.snapshot.permissions.coordinates ? '<button type="button" class="lj-pick-btn" data-place-edit="pick">📍 选点</button>' : '<small class="lj-place-note">固定锚点</small>'}${clearCoordinate}</div>${beltRole && d.snapshot.permissions.coordinates ? '<div class="lj-place-coordinate-actions"><button type="button" class="lj-button" data-place-edit="area-draw">'+(v.boundaryGeometry ? '调整大致范围圈' : '划定大致范围圈')+'</button>'+(v.boundaryGeometry ? restoreButton('boundaryGeometry') : '')+'</div>' : ''}</div>`;

      const extraNames=modern && (v.originalName || v.searchAliases?.length) || v.fullNames?.length;
      const namesOpen=d.namesOpen ?? Boolean(extraNames);
      const cardNames = `<section class="lj-place-card">` +
        field('name',modern?'表面名（必填）':'点位名称（必填）',v.name,{extra:'aria-required="true" placeholder="例：风铃馆。未翻译时可直接填原名"'})+
        `<details class="lj-place-other-names"${namesOpen?' open':''}><summary>${modern?'原名、别名与额外激活名':'完整激活词'}（选填）</summary>`+
        (modern ? field('originalName','原名（仅供对照，不参与搜索和激活）',v.originalName,{extra:'placeholder="例：風鈴館。未改译时留空"'})+
          '<div class="lj-place-grid-2">'+field('searchAliases','中文别名（每行一个）',(v.searchAliases || []).join('\n'),{multiline:true,extra:'placeholder="例：风铃博物馆。可搜索和激活"'}) : '')+
        field('fullNames',modern?'额外完整激活名（每行一个）':'完整激活词（每行一个）',(v.fullNames || []).join('\n'),{multiline:true,
          extra:modern?'placeholder="例：银月王都风铃馆。表面名仍可激活"':'placeholder="例：银月王都风铃馆"'})+
        (modern?'</div>':'')+'</details></section>';

      const parentSection = `<div class="lj-place-field"><div class="lj-place-label"><label for="lj-place-parent-query">直接上级${permission('parentId') && !v.parentId ? '（下辖地点推荐选，独立空间留空）' : ''}</label>${restoreButton('parentId')}</div>` +
        `<div class="lj-place-selected"><span class="lj-selected-pill ${v.parentId ? 'is-set' : ''}">${esc(parentName)}</span>${permission('parentId') && v.parentId ? '<button type="button" data-clear-ready="true" data-place-edit="parent-clear">清空</button>' : ''}</div>${d.unassigned?.parentId && d.unassigned.parentId === v.parentId ? '<small class="lj-place-note">直接保存会保留原上级。</small>' : ''}` +
        `${!permission('parentId') ? '' : `<div class="lj-place-inline"><input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" id="lj-place-parent-query" type="search" placeholder="搜名称或编号，再选所属地区或地点" data-place-parent-query value="${esc(d.parentQuery || '')}"><button type="button" class="lj-inline-clear-btn" data-clear-ready="true" data-place-edit="parent-query-clear" aria-label="清空上级搜索" ${d.parentQuery ? '' : 'hidden'}>×</button><button type="button" data-place-edit="parent-search">查找</button></div><div class="lj-place-options" data-parent-options>${parentOptionsMarkup()}</div>`}</div>`;

      const cardSpatial = `<section class="lj-place-card"><div class="lj-place-card-title">归属与分类</div>` +
        `${locked ? '<p class="lj-place-note">站区和地图车站各自保留固定编号。</p>' : ''}` +
        `${parentSection}<div class="lj-place-grid-2">${typeField}${coordField}</div>${stationField(d)}</section>`;

      content = cardNames + cardSpatial;
    } else if (d.tab === 'bindings') {
      materialView = materials.markup(d, locked, restoreButton('bindings'));
      content = materialView.content;
    } else {
      const variant = variants.find(row => row.slotKey === d.bodyKey) || variants[0];
      const comparison = variant?.builtinBody?.trim() ? `<button type="button" class="${d.compareBody ? 'lj-nav-back-accent' : ''}" data-place-edit="compare-body" aria-pressed="${Boolean(d.compareBody)}">${d.compareBody ? '返回修改稿' : '查看内置原文'}</button>` : '';
      const bodyField = !variant ? '<p>此点位暂无正文空位</p>' : comparison && d.compareBody
        ? `<pre class="lj-place-original" tabindex="0" aria-label="内置原文">${esc(variant.builtinBody || '此空位没有内置原文。')}</pre>`
        : `<textarea id="lj-place-body" data-place-body="${esc(variant.slotKey)}" spellcheck="false" placeholder="${d.snapshot.administrativeReferenceOnly ? '选填，仅供自己查阅' : '推荐填本地点独有的内容。启用后取代同类自动补充，留空仍可用专属切片和手挂词条。'}">${esc(d.bodies[variant.slotKey] || '')}</textarea>`;
      const sourceDrawer = d.writeTarget?.type==='work' ? '' : placeProseDrawer(ui.engine.data,variant?.packageId,runtime().readPlaceData?.().placeBodyOverrides?.[d.id]?.main?.body);
      const exclusiveHTML = exEntity ? renderPlaceExclusiveSection(ui, exEntity, {
        context: 'editor', simple: false, entries,
        ...(d.isNew ? {heading:'<strong>专属切片</strong><span class="lj-exclusive-badge">随地点保存</span>'} : {}),
      }) : '';
      content = `${d.snapshot.administrativeReferenceOnly ? '<p class="lj-place-note">行政区的一句话介绍与备注仅供自己查阅，不会注入 AI。</p>' : ''}` +
        `<section class="lj-place-card">${field('summary', '一句话介绍（展示于地图卡片与附近列表）', v.summary || '', { multiline: true, rows: 2, extra: 'placeholder="选填，例：商店街尽头的两层小馆，门前挂满玻璃风铃"' })}</section>` +
        `<section class="lj-place-card lj-place-body-card"><div class="lj-place-field lj-place-body"><div class="lj-place-label"><label for="lj-place-body">常驻正文 ${bodyPill(d,variant)}</label>${sourceDrawer}<span class="lj-place-body-actions">${comparison}${bodyRestoreControl(variant)}</span></div>${variants.length > 1 ? `<select data-place-body-select aria-label="选择正文">${variants.map(row => `<option value="${esc(row.slotKey)}" ${row.slotKey === d.bodyKey ? 'selected' : ''}>${esc(row.title || '正文')}</option>`).join('')}</select>` : ''}${bodyField}</div></section>` +
        `${exclusiveHTML}`;
    }

    const context = d.isNew && v.parentId ? `<small class="lj-place-parent-caption">上级 · ${esc(placeParentLabel(d,true))}</small>`
      : !d.isNew && isPlaceNumber(d.id) ? `<small class="lj-place-number">#<span>${esc(d.id)}</span></small>` : '';
    const titleName = esc(editorTitle(d));
    const backBtn = `<button type="button" class="lj-place-back lj-nav-back-accent" data-place-edit="cancel" title="${d.isNew ? '返回' : '返回详情'}（有修改时先确认）">← ${d.isNew ? '返回' : '返回详情'}</button>`;
    const addPlaceHeaderBtn = !d.isNew && interfaceMode(ui) !== 'simple'
      ? '<button type="button" class="is-accent" data-place-edit="add-place">＋新增</button>' : '';
    const headerAction = d.snapshot.hasBuiltin
      ? '<button type="button" data-place-edit="restore-all">恢复内置</button>'
      : d.snapshot.canDeletePersonalPlace
        ? '<button type="button" class="is-danger" data-place-edit="delete-place" title="永久删除此自建点位及其关联正文与专属切片">删除点位</button>'
        : '';
    const defaultHeader = `<strong data-place-header-title>${titleName}</strong>${backBtn}${context}${addPlaceHeaderBtn}${headerAction}`;
    const bodyChars = bodyTotal(d);
    const manualCount=d.bindings.filter(b=>!b.autoTypeOverride).length;
    const tabs = `<nav aria-label="地点编辑分页"><button type="button" data-place-edit="tab" data-tab="data" aria-pressed="${d.tab === 'data'}">点位资料</button><button type="button" data-place-edit="tab" data-tab="bindings" aria-pressed="${d.tab === 'bindings'}">通用词条${manualCount?'<span>手挂 '+manualCount+'</span>':''}</button><button type="button" data-place-edit="tab" data-tab="text" aria-pressed="${d.tab === 'text'}">正文与介绍 <span data-place-tab-body-count ${bodyChars ? '' : 'hidden'}>${bodyChars}字</span>${entries.length?'<span>专属 '+entries.length+'</span>':''}</button></nav>`;
    wasDirty = dirty();
    const defaultFooter = `<span role="status">${busy ? '正在保存…' : saveStatus(wasDirty)}</span><button type="button" class="lj-nav-back-accent" data-place-edit="cancel">返回</button><button type="button" data-place-edit="save-stay">保存</button><button type="button" class="primary${wasDirty && !busy ? ' is-dirty-ready' : ''}" data-place-edit="save">保存并返回</button>`;
    host.innerHTML = `<header class="lj-place-head${d.isNew ? ' is-new' : ''}">${materialView?.header || defaultHeader}</header>${materialView?.immersive ? '' : tabs}<div class="lj-place-content">${content}</div><footer>${materialView?.footer || defaultFooter}</footer>`;

    const names=host.querySelector('.lj-place-other-names');
    names?.addEventListener('toggle',()=>{if(names.isConnected)d.namesOpen=names.open;});
    if (d.tab === 'text') {
      host.querySelector('.lj-place-content').scrollTop = d.textScroll || 0;
      const body = host.querySelector('[data-place-body]'), position = d.bodyPositions?.[body?.dataset.placeBody];
      if (body && position) { body.setSelectionRange(position.start, position.end); body.scrollTop = position.top; }
    }
    if (materialView) {
      const quickType=host.querySelector('[data-place-choose-type]');
      if(quickType) quickType.outerHTML=typeControl();
      materials.restore(host);
    }
    if (busy) host.querySelectorAll('input,textarea,select,button').forEach(n => { n.disabled = true; });

    host.addEventListener('compositionstart', event => {
      if (event.target.hasAttribute('data-place-parent-query') || event.target.hasAttribute('data-place-station-query')) composingSearch = true;
    });
    host.addEventListener('compositionend', event => {
      if (event.target.hasAttribute('data-place-parent-query')) {
        composingSearch = false;
        clearTimeout(parentSearchTimer);
        parentSearchTimer = setTimeout(() => void findParents(event.target.value, true), 100);
      } else if (event.target.hasAttribute('data-place-station-query')) {
        composingSearch = false;
        clearTimeout(stationSearchTimer);
        stationSearchTimer = setTimeout(() => void findStations(event.target.value, true), 100);
      }
      materials.input(event, host);
      syncSaveFooter();
    });
    host.addEventListener('keydown', event => {
      if (event.isComposing) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault(); event.stopPropagation();
        if (!busy && !materialView?.immersive) void save({ navigate: false, stayInEditor: true });
        return;
      }
      if (event.key === 'Escape' && !document.querySelector('dialog[open]') && !busy && event.target.hasAttribute?.('data-pm-query') && event.target.value) {
        event.preventDefault(); event.stopPropagation();
        const clearBtn = host.querySelector('.lj-material-search [data-pm-action="clear-search"]');
        if (clearBtn) { clearBtn.click(); event.target.focus(); }
        return;
      }
      if (event.key === 'Escape' && !document.querySelector('dialog[open]') && !busy && !materialView?.immersive) {
        if (event.target.hasAttribute?.('data-place-parent-query') && event.target.value) {
          event.preventDefault(); event.stopPropagation(); event.target.value = ''; void findParents('', true); return;
        }
        if (event.target.hasAttribute?.('data-place-station-query') && event.target.value) {
          event.preventDefault(); event.stopPropagation(); event.target.value = ''; void findStations('', true); return;
        }
        event.preventDefault(); event.stopPropagation();
        void requestLeave({ returnToSource: true });
        return;
      }
      if (event.key === 'Enter' && event.target.hasAttribute('data-place-parent-query')) {
        event.preventDefault(); clearTimeout(parentSearchTimer); void findParents(event.target.value, true);
      } else if (event.key === 'Enter' && event.target.hasAttribute('data-place-station-query')) {
        event.preventDefault(); clearTimeout(stationSearchTimer); void findStations(event.target.value, true);
      }
    });
    host.addEventListener('input', event => {
      const n = event.target;
      if (n.dataset.placeField) {
        const key = n.dataset.placeField;
        d.values[key] = ['fullNames', 'searchAliases'].includes(key) ? n.value.split(/\n/).map(val => val.trim()).filter(Boolean) : n.value;
        updateFieldState(key);
      }
      if (n.dataset.placeBody) {
        d.bodies[n.dataset.placeBody] = n.value; updateBodyState();
        const variant = d.snapshot.bodyVariants.find(row => row.slotKey === n.dataset.placeBody);
        host.querySelector('[data-place-body-count]').outerHTML = bodyPill(d,variant);
        const total = bodyTotal(d), tabCount = host.querySelector('[data-place-tab-body-count]');
        tabCount.textContent = `${total}字`; tabCount.hidden = !total;
      }
      if (n.hasAttribute('data-place-parent-query')) {
        d.parentQuery = n.value;
        const clr = host.querySelector('[data-place-edit="parent-query-clear"]');
        if (clr) clr.hidden = !n.value;
        if (!composingSearch && !event.isComposing) {
          clearTimeout(parentSearchTimer);
          parentSearchTimer = setTimeout(() => void findParents(n.value, true), 140);
        }
      }
      if (n.hasAttribute('data-place-station-query')) {
        d.stationQuery = n.value;
        const clr = host.querySelector('[data-place-edit="station-query-clear"]');
        if (clr) clr.hidden = !n.value;
        if (!composingSearch && !event.isComposing) {
          clearTimeout(stationSearchTimer);
          stationSearchTimer = setTimeout(() => void findStations(n.value, true), 140);
        }
      }
      materials.input(event, host);
      syncSaveFooter();
    });
    host.addEventListener('change', event => {
      const n = event.target;
      if (n.hasAttribute('data-place-type')) {
        const type = typeById.get(n.value) || choicesFor(d).find(row=>row.id===n.value);
        if (type && !type.selectable && type.section !== 'board') { n.value = renderedType.typeId || ''; return; }
        if (type) {
          const title=type.section==='board' ? n.selectedOptions[0].textContent : type.name;
          Object.assign(d.values,{typeId:type.id,type:title,displayType:title});
        } else if (!n.value) { Object.assign(d.values,renderedType); }
        const railChanged = isEditableRailStationType(d.values.typeId)!==isEditableRailStationType(renderedType.typeId);
        const previousBelt = livingAreaTypeRole(renderedType.typeId), nextBelt = livingAreaTypeRole(d.values.typeId);
        if (previousBelt && !nextBelt) {
          delete d.livingAreaMembership;
          if (d.values.boundaryGeometry) d.values.boundaryGeometry=null;
        }
        if (d.tab==='bindings' || railChanged || previousBelt!==nextBelt) {
          if (railChanged && !isEditableRailStationType(d.values.typeId) && !d.snapshot.permissions.builtinStation) {
            if (Object.hasOwn(d.snapshot.values,'mapStationId')) d.values.mapStationId=null;
            else delete d.values.mapStationId;
            d.stationLabel=''; d.stationQuery=''; stationResults=[];
          }
          render();
        }
        else {
          updateFieldState('type');
          const row=type || choice;
          host.querySelector('[data-type-name]').textContent=boardContainerLabel(d.values) || row?.name || currentTypeName;
          host.querySelector('.lj-place-type-trigger > span:last-child').textContent=row?'更换分类 ▾':'选择分类 ▾';
          const badge=host.querySelector('[data-type-badge]'); badge.hidden=!row; badge.textContent=typeBadges[row?.section] || '';
        }
      }
      if (n.hasAttribute('data-place-body-select')) { d.bodyKey = n.value; render(); }
      void materials.change(event).catch(error => ui.notify(error.message, 'error'));
      syncSaveFooter();
    });
    host.addEventListener('click', event => {
      const edition = event.target.closest('[data-prose-preview],[data-prose-use]');
      if (edition && !busy) {
        void handleProseEdition(ui,edition,async (id,key)=>{
          const previous = d.snapshot.bodyVariants.find(v=>v.packageId===id);
          if (!previous) return;
          if (d.bodies[previous.slotKey] !== previous.body) {
            const answer = await ui.ask({title:'切换此地点的正文',message:'当前正文有尚未保存的改动。切换后将显示所选版本。',
              choices:[{id:'keep',label:'继续编辑'},{id:'switch',label:'放弃本次正文改动并切换'}]});
            if (answer!=='switch') return;
          }
          await runtime().choosePlaceProseSource(id,key);
          const refreshed = await runtime().readPlaceEdit(d.id,{writeTarget:d.writeTarget});
          const next = refreshed.bodyVariants.find(v=>v.slotKey===previous.slotKey);
          if (current()!==d || !next) return;
          Object.assign(previous,next);
          d.bodies[next.slotKey] = next.body;
          d.restoreBodies = d.restoreBodies.filter(k=>k!==next.slotKey);
          d.compareBody = false;
          render();
        }).catch(error=>ui.notify(error.message,'error'));
        return;
      }
      if (toggleExclusiveProse(ui,event)) return;
      const exBtn = event.target.closest('[data-exclusive-action]');
      if (exBtn && !busy) {
        event.stopPropagation();
        const entity = draftExclusiveEntity(d);
        const readCards = async () => {
          const view = captureEditorView();
          if (!d.isNew) {
            await readWorkExclusive(d);
            await ui.refreshExclusivePlace(entity);
          }
          return view;
        };
        const refreshCards = async () => {
          const view = await readCards();
          if (current() !== d) return;
          render();
          restoreEditorView(view);
        };
        const options = d.isNew
          ? {writeTarget:d.writeTarget, draft:{host,entries:d.exclusiveEntries,apply:rows => { d.exclusiveEntries = rows; return rows; }}}
          : {writeTarget:d.writeTarget,onAfterSave:refreshCards};
        void handlePlaceExclusiveAction(ui, exBtn, entity, options)
          .then(async updated => {
            if (updated) {
              const view = await readCards();
              if (current() === d) render();
              if (current() === d) restoreEditorView(view);
            }
            const action = CSS.escape(exBtn.dataset.exclusiveAction);
            const entry = exBtn.dataset.entryId;
            const replacement = host?.querySelector(`[data-exclusive-action="${action}"]${entry ? `[data-entry-id="${CSS.escape(entry)}"]` : ''}`);
            const row = replacement?.closest('[data-exclusive-entry]');
            if (current() === d) (replacement && !replacement.disabled ? replacement
              : row?.querySelector('[data-exclusive-action^="move-"]:not(:disabled)') || host?.querySelector('[data-exclusive-action="create"]'))?.focus({preventScroll:true});
          })
          .catch(error => ui.notify(error.message, 'error'));
        return;
      }
      const n = event.target.closest('[data-place-edit],[data-pm-action]');
      if (!n || busy) return;
      event.stopPropagation();
      void (n.dataset.pmAction ? materials.action(n) : action(n)).catch(error => ui.notify(error.message, 'error'));
    });
  }

  async function action(n) {
    const d = current(), cmd = n.dataset.placeEdit;
    if (cmd === 'open-type-sheet') { openTypeSheet(); return; }
    if (cmd === 'add-place') { await ui.addRegionPlace(d); return; }
    if (cmd === 'cancel') await requestLeave({ returnToSource: true });
    if (cmd === 'save') await save();
    if (cmd === 'save-stay') await save({ navigate: false, stayInEditor: true });
    if (cmd === 'tab') {
      if (n.dataset.tab === 'text') await readWorkExclusive(d);
      if (current() === d) { d.tab = n.dataset.tab; render(); }
    }
    if (cmd === 'compare-body') { d.compareBody = !d.compareBody; render(); host?.querySelector('[data-place-edit="compare-body"]')?.focus({ preventScroll: true }); }
    if (cmd === 'restore-field') {
      const latest = await runtime().readPlaceEdit(d.id,{writeTarget:d.writeTarget});
      d.snapshot.builtin = copy(latest.builtin);
      if (n.dataset.field === 'bindings') {
        d.bindings = copy(latest.builtin?.bindings || []);
        if (!d.restoreFields.includes('bindings')) d.restoreFields.push('bindings');
      } else {
        restorePlaceDraftField(d, n.dataset.field);
        if (n.dataset.field === 'type') {
          restorePlaceDraftField(d, 'typeId');
          restorePlaceDraftField(d, 'displayType');
        }
      }
      render();
    }
    if (cmd === 'restore-body') {
      const latest = await runtime().readPlaceEdit(d.id,{writeTarget:d.writeTarget});
      const v = latest.bodyVariants.find(v => v.slotKey === d.bodyKey);
      if (v) {
        const old = d.snapshot.bodyVariants.find(v => v.slotKey === d.bodyKey);
        old.builtinBody = v.builtinBody;
        d.bodies[d.bodyKey] = v.builtinBody || '';
        if (!d.restoreBodies.includes(d.bodyKey)) d.restoreBodies.push(d.bodyKey);
      }
      render();
    }
    if (cmd === 'delete-place') {
      if (!d.snapshot.canDeletePersonalPlace) return;
      if (!await confirmPersonalPlaceDeletion(ui, d.id)) return;
      busy = true; render();
      let deleted;
      try { deleted = await runtime().deletePlaceEdit(d.id,{writeTarget:d.writeTarget}); }
      catch (error) { ui.notify(error.message, 'error'); return; }
      finally { busy = false; if (!deleted && current()) render(); }
      discard();
      await ui.returnAfterPlaceDeletion(deleted);
      return;
    }
    if (cmd === 'restore-all') {
      const latest = await runtime().readPlaceEdit(d.id,{writeTarget:d.writeTarget}), labels = { name: d.values.nameSurfaceVersion === 1 ? '表面名' : '点位名称', originalName: '原名', searchAliases: '著名中文别名', type: '点位类型', fullNames: '完整激活词', parentId: '直接上级', coordinates: '地图位置', boundaryGeometry:'范围圈', mapStationId: '对应地图车站', summary: '一句话介绍' };
      const changed = Object.entries(labels).filter(([key]) => !equal(d.values[key], latest.builtin[key]) || latest.overriddenFields.includes(key)).map(([, label]) => label);
      if (!equal(d.bindings, latest.builtin.bindings || []) || latest.overriddenFields.includes('bindings')) changed.push('通用词条');
      const texts = latest.bodyVariants.filter(v => !v.userSlot && (v.custom || d.bodies[v.slotKey] !== v.builtinBody));
      if (!changed.length && !texts.length) { ui.notify('当前没有需要恢复的内置修改'); return; }
      const answer = await ui.ask({ title: '确认整体恢复内置', message: [changed.length ? '点位资料：' + changed.join('、') : '', texts.length ? '正文：' + texts.map(v => v.title || '常驻正文').join('、') : '', '确认后先更新本页草稿，点击保存后生效。'].filter(Boolean).join('\n'), choices: [{ id: 'cancel', label: '取消' }, { id: 'restore', label: '恢复到草稿', primary: true }] });
      if (answer !== 'restore') return;
      d.snapshot.builtin = copy(latest.builtin);
      for (const v of d.snapshot.bodyVariants) { v.builtinBody = latest.bodyVariants.find(row => row.slotKey === v.slotKey)?.builtinBody || ''; }
      restorePlaceDraftAll(d); render();
    }
    if (cmd === 'parent-search') await findParents(host.querySelector('[data-place-parent-query]').value, true);
    if (cmd === 'parent-query-clear') {
      const inp = host.querySelector('[data-place-parent-query]');
      if (inp) { inp.value = ''; d.parentQuery = ''; n.hidden = true; await findParents('', true); inp.focus(); }
      return;
    }
    if (cmd === 'parent') {
      if (d.values.parentId!==n.dataset.id) delete d.livingAreaMembership;
      d.values.parentId = n.dataset.id; d.selectedParent=parentSummary(parentResults.find(row=>row.id===n.dataset.id));
      d.parentQuery = ''; parentResults = []; render();
    }
    if (cmd === 'parent-clear') { d.values.parentId = null; delete d.livingAreaMembership; d.selectedParent = null; render(); }
    if (cmd === 'station-search') await findStations(host.querySelector('[data-place-station-query]').value, true);
    if (cmd === 'station-query-clear') {
      const inp = host.querySelector('[data-place-station-query]');
      if (inp) { inp.value = ''; d.stationQuery = ''; n.hidden = true; await findStations('', true); inp.focus(); }
      return;
    }
    if (cmd === 'station-select') { d.values.mapStationId = n.dataset.id; d.stationLabel = stationResults.find(row => row.id === n.dataset.id)?.name || ''; d.stationQuery = ''; stationResults = []; render(); }
    if (cmd === 'station-clear') { d.values.mapStationId = null; d.stationLabel = ''; render(); }
    if (cmd === 'clear-coordinate') { d.values.coordinates = null; render(); }
    if (cmd === 'pick') { suspend(); await ui.beginPositionPick(d.values.coordinates); }
    if (cmd === 'area-draw') await ui.beginLivingAreaDraw({draft:d});
  }

  document.defaultView?.addEventListener('beforeunload', event => { if (dirty()) { event.preventDefault(); event.returnValue = ''; } });
  return { open, render, resume: render, suspend, requestLeave, dirty, save };
}
