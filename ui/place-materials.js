import { readPlaceState } from '../src/personal-place-aliases.js';
import { jumpLabel } from './jump-label.js';
import {newPlaceBinding,manualLink} from '../src/place-binding-edits.js';
import {materialNumber,parseMaterialNumberQuery} from '../src/material-numbers.js';
import {bindingDisplayName} from './material-reading-labels.js';
import {categoryBranchState} from './materials.js';
import {materialSubjectTargets,materialSubjectAddress,canAddPlaceBinding,isEnvironmentDirectory} from '../src/material-subject-targets.js';
import {isManualSlice, categoryPath,materialFragmentPath,materialFragmentHasContent,autoTypeReplaced} from '../src/material-library.js';
import { esc } from './dom.js';
import { drillButtonInnerHTML, renderDrillSlot, drillSlotKindForCounts } from './drill-button.js';
import { MATERIAL_LAYER_LABELS } from '../src/material-catalog.js';
import { buildEnvironmentSubjects } from '../src/environment-material-subjects.js';
import { tnWakeMode, tnLeafChoices } from '../src/tn-auto-regional.js';
import { normalizeSearchText } from '../src/search-text.js';
import {loadMaterialPreview,renderMaterialPreview,previewRegionIds,placeBindingPlan,placeBindingStatus} from './material-preview.js';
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
  return `<p class="lj-place-note">天气和活动请进入目录勾选具体词条。</p><div class="lj-material-layer-grid">${layers.map(([id, name]) => entry('layer', name, id)).join('')}</div>`;
}

// LJ-R67-PICKER: weather and event folders navigate to their subjects in both pickers.
function pickerRowInfo(row,state,info,fullPath) {
  if (!['TN','EV'].includes(row.category.layer))
    return {className:'lj-material-candidate',path:fullPath(row),badges:materialContentLabels(info)};
  const parts=[];
  if (state.query.trim() || state.list==='pending')
    parts.push([materialPickerLayerLabel(row.category.layer),...row.path.slice(0,-1).map(c=>c.name)].join(' › '));
  if (row.category.scopeNote) parts.push(row.category.scopeNote);
  const total=info?.subCount;
  const badges=row.children.length && total && total!==row.children.length
    ? '<span class="lj-pm-meta-pill is-sub" title="本分类下有 '+total+' 条词条">词条·'+total+'</span>' : '';
  const path=parts.length ? '<small class="lj-material-path">'+esc(parts.join(' · '))+'</small>' : '';
  return {className:'lj-material-candidate lj-environment-choice',path,badges};
}

function pickerDirectoryRow(row, attributes, {className,path,badges}, slotKind) {
  const hasChildren=row.children.length>0;
  const title=`<span><span class="lj-material-title-line"><span class="lj-material-folder" aria-hidden="true"></span><strong>${esc(row.category.name)}</strong>${hasChildren?badges:'<span class="lj-pm-meta-pill is-sub">空目录</span>'}</span>${path}</span>`;
  const name=hasChildren ? `<button type="button" class="lj-material-choice lj-material-folder-open" ${attributes}>${title}</button>`
    : `<div class="lj-material-identity">${title}</div>`;
  const drill=renderDrillSlot(row.children.length,attributes,slotKind,'下辖');
  return `<div class="${className}">${name}<div class="lj-material-actions">${drill}</div></div>`;
}

export function materialContentLabels(info) {
  if (!info) return '';
  if (info.slice) return '<span class="lj-pm-meta-pill is-sub">'+(info.optional?'仅手动挂接':'条件切片')+'</span>';
  const own = info.ownHasProse ? '<span class="lj-pm-meta-pill is-own">本篇有正文</span>' : '';
  const entries = info.subCount ? `<span class="lj-pm-meta-pill is-sub">本分类下有 ${info.subCount} 条词条</span>` : '';
  return own + entries;
}
export function buildPlaceMaterialIndex(categories,library) {
  const visible=(Array.isArray(categories) ? categories : Object.values(categories || {}))
    .filter(c=>materialSubjectAddress(library,c.id)===c.id);
  const source = [...visible,...materialSubjectTargets(library).values()];
  const categoryMap = new Map(source.map(row => [row.id, row]));
  const rows = source.map(category => {
    const path = [], seen = new Set();
    let ancestor = category;
    while (ancestor && !seen.has(ancestor.id)) {
      path.unshift(ancestor); seen.add(ancestor.id); ancestor = categoryMap.get(ancestor.parentId);
    }
    const pathLabel = () => [materialPickerLayerLabel(category.layer), ...path.map(row => row.name)].filter(Boolean).join(' › ');
    const leaf=(category.layer==='TN'||category.layer==='EV') && !isEnvironmentDirectory(library,category.id);
    const number=materialNumber(library,category,leaf?'T':undefined);
    let pathText=pathLabel();
    // LJ-PILOT-BINDING-SEARCH · 条件摘要只用于辨识无名切片，挂接仍按登记名和编号搜索。
    const search=normalizeSearchText([pathText,number].filter(Boolean).join(' '));
    const name=bindingDisplayName(category,library);
    if(name!==category.name){
      category={...category,name};
      path[path.length-1]=category;
      pathText=pathLabel();
    }
    return { number, id: category.id, category, parentId: categoryMap.has(category.parentId) ? category.parentId : null, path, pathText, search, children: [] };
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
      stats.set(frag.id,{slice:true,optional:isManualSlice(frag)});
    }
    stats.set(frag.categoryId, entry);
    if (hasText) for (const category of categoryPath(library, frag.categoryId)) {
      const ancestor = stats.get(category.id) || { ownHasProse: false, subCount: 0, subWithProse: 0 };
      ancestor.hasSubtreeProse = true; stats.set(category.id, ancestor);
    }
  }
  // A weather or event subject may have several slices at the same place in the directory.
  for (const subject of buildEnvironmentSubjects(data)) {
    const piece=subject.base || subject.slices[0].fragment;
    const path=materialFragmentPath(library,piece);
    if (piece.subjectId && piece.subjectId!==piece.categoryId) path.push({id:piece.subjectId});
    for (const category of path) {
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
    !Object.values(row.regionWakeModes || {}).includes('keyword_or_bound')).map(row=>materialSubjectAddress(library,row.id)));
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
  if (!info?.count || state.list==='pending' || state.layer!=='TN' || state.query?.trim()) return '';
  return '<div class="lj-material-result-count">'+(state.showGlobal?'已展开':'已自动收起')+' '+info.count+' 项随地区时令自动带出的词条 '+button('global',state.showGlobal?'收起自动项':'显示自动项')+'</div>';
}

export function materialPickerPage(model, state, pageSize = 48, regional) {
  const number=parseMaterialNumberQuery(state.query);
  const tokens = normalizeSearchText(state.query).split(' ').filter(Boolean);
  const pending = new Set(state.pending || []);
  let rows;
  if (state.list === 'pending') rows = model.rows.filter(row => pending.has(row.id));
  else if(number) rows=model.rows.filter(row=>row.number===number);
  else if (tokens.length) rows = model.rows.filter(row => tokens.every(token => row.search.includes(token)));
  else rows = model.rows.filter(row => (!state.layer || row.category.layer === state.layer) && row.parentId === state.parentId);
  if (regional && !tokens.length && !state.showGlobal && state.list !== 'pending') rows=rows.filter(row=>!regional.hidden.has(row.id));
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(Math.max(0, state.page || 0), pageCount - 1);
  return { rows: rows.slice(page * pageSize, (page + 1) * pageSize), total: rows.length, pageCount, page };
}

export function togglePendingMaterial(state, bindings, id, library) {
  if (!canAddPlaceBinding(library,id) || manualLink(bindings,id)) return;
  state.pending ||= [];
  state.pending = state.pending.includes(id) ? state.pending.filter(value => value !== id) : [...state.pending, id];
}

export function commitPendingMaterials(draft,library) {
  const state = draft.materials;
  if (!state) return;
  const linked = new Set(draft.bindings.filter(row=>!row.autoTypeOverride).map(row => row.categoryId));
  for (const id of state.pending || []) if (!linked.has(id) && canAddPlaceBinding(library,id)) {
    draft.bindings.push(newPlaceBinding(id,library)); linked.add(id);
  }
  state.pending = []; state.view = 'linked'; state.preview = null;
}

export function placeMaterialsState(draft) {
  return draft.materials ||= { view: 'linked', layer: '', parentId: null, query: '', list: 'browse', page: 0, pending: [], preview: null, positions: {} };
}

// LJ-R67-PICKER-UI: single and bulk selection share the same controls, list and place editor styles.
export function ensurePlaceEditorStyles() {
  if (!document.head || document.getElementById('ljPlaceEditorStyle')) return;
  const link=document.createElement('link');
  link.id='ljPlaceEditorStyle';
  link.rel='stylesheet';
  link.href=new URL('./place-editor.css',import.meta.url).href;
  document.head.append(link);
}

const pickerPath = row => `<small class="lj-material-path">${esc(row?.pathText || '词条已不在当前分类中')}${row?.category.scopeNote ? ' · '+esc(row.category.scopeNote) : ''}</small>`;

export function materialPickerTools(s,button,modeButtons='') {
  const bulk=Boolean(modeButtons), key=bulk?'bp':'pm', id=bulk?'lj-bulk-material-query':'lj-place-material-query';
  const tab=(value,label)=>button(bulk?'tab-'+value:value,label,
    `aria-pressed="${s.list===value}" data-${key}-${bulk?'tab':'focus'}="${value}"`);
  return `<div class="lj-material-picker-tools">
    <div class="lj-picker-search-row"><div class="lj-material-search"><label class="lj-sr-only" for="${id}">搜索词条名称或分类</label><span>⌕</span><input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" id="${id}" type="search" data-${key}-query ${bulk?'':'data-pm-focus="query"'} placeholder="搜索词条名称或分类…" value="${esc(s.query)}"><button type="button" data-clear-ready="true" data-${key}-action="clear-search" aria-label="清空搜索" ${s.query?'':'hidden'}>×</button></div>${modeButtons}</div>
    <div class="lj-material-view-tabs" aria-label="选择范围">${tab('browse','分类浏览')}${tab('pending',`已勾选 (<span data-${key}-pending-count>${s.pending.length}</span>)`)}</div>
  </div>`;
}

export function materialPickerResults({state:s,model,library,contentStats,policy,button,bindings,coverage,placeCount}) {
  const bulk=Boolean(coverage), key=bulk?'bp':'pm', search=Boolean(s.query.trim()), pending=s.list==='pending';
  if (!pending && !search && !s.layer && !s.parentId) return materialPickerHome(button,!bulk);
  const regional=bulk && s.actionMode==='remove' ? null : foldedRegionalRows(model,library,policy,bindings,s.pending);
  const result=materialPickerPage(model,s,bulk?40:48,regional);
  s.page=result.page;
  const location=model.byId.get(s.parentId)?.pathText || materialPickerLayerLabel(s.layer);
  const slot=drillSlotKindForCounts(result.rows.map(row=>row.children.length));
  const rows=result.rows.map(row=>{
    const id=esc(row.id), info=pickerRowInfo(row,s,contentStats.get(row.id),pickerPath);
    const focus=action=>bulk?'':` data-pm-focus="${action}:${id}"`;
    const attributes=`data-${key}-action="children" data-id="${id}"${focus('children')}`;
    if (!canAddPlaceBinding(library,row.id)) return pickerDirectoryRow(row,attributes,info,slot);
    const binding=!bulk && manualLink(bindings,row.id), checked=binding || s.pending.includes(row.id);
    const count=coverage?.get(row.id);
    const status=count ? `<span class="lj-pm-meta-pill is-cov">已添加 ${count}/${placeCount} 处</span>`
      : binding ? `<span class="lj-material-status ${binding.enabled===false?'is-paused':''}">${binding.enabled===false?'已添加 · 暂停':'已添加'}</span>` : '';
    const preview=button('preview','预览',`data-id="${id}"${focus('view')} title="在当前面板内预览正文与条件"`);
    const jump=bulk?'':button('jump-material',jumpLabel('region','package','查看词条'),`data-id="${id}" class="lj-cross-jump-btn" title="跳转到「词条」页定位此分类（保留本地点草稿）"`);
    return `<div class="${info.className}"><label class="lj-material-choice"><input type="checkbox" data-${key}-choice="${id}"${focus('choice')} ${checked?'checked':''} ${binding?'disabled':''}><span><span class="lj-material-title-row"><strong>${esc(row.category.name)}</strong>${info.badges}${status}</span>${info.path}</span></label><div class="lj-material-actions">${preview}${jump}${renderDrillSlot(row.children.length,attributes,slot)}</div></div>`;
  }).join('');
  const crumb=!search && !pending ? `<div class="lj-material-location">${button('up','← 上一级','class="lj-nav-back-accent"'+(bulk?'':' data-pm-focus="up"'))}<span>${esc(location)}</span></div>` : '';
  const label=pending ? (bulk?'本次已勾选':'本次待添加') : search?'搜索结果':'当前分类';
  const empty=`<div class="lj-material-empty"><strong>${pending?'还没有勾选词条':search?'没有匹配的词条':'此分类暂无下级词条'}</strong>${pending?button('browse','返回浏览','class="lj-nav-back-accent"'):search?button('clear-search','清空搜索','data-clear-ready="true"'):''}</div>`;
  const pager=result.pageCount>1 ? `<div class="lj-material-pagination">${button('previous','上一页',result.page===0?'disabled':'')}<span>${result.page+1} / ${result.pageCount}</span>${button('next','下一页',result.page===result.pageCount-1?'disabled':'')}</div>` : '';
  return `${crumb}${regionalPickerNote(regional,s,button)}<div class="lj-material-result-count">${label} · ${result.total} 项</div>${rows||empty}${pager}`;
}

export function createPlaceMaterialsPanel(ui, { render, getHost, changed }) {
  const current = () => ui.state.placeEditor;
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
  const path = pickerPath;

  function draftEntity(draft) {
    return ui.bridge.catalog.get?.(draft.id) || { id: draft.id, ...draft.values };
  }

  const currentRegionIds = draft => previewRegionIds(draftEntity(draft),ui.engine.data);

  // LJ-PILOT-BIND · 分类格、页签和详情从同一份草稿判断补充来源。
  function bindingState(draft) {
    const model=index();
    const entity = draftEntity(draft), typeId = draft.values?.typeId;
    const candidate = typeId ? { ...entity, materialTypeId:typeId, classificationId:typeId, typeId, typePathIds:[typeId] } : entity;
    const authored = draft.snapshot.bodyVariants?.length
      ? draft.snapshot.bodyVariants.some(v=>!v.calendarSegmentId && draft.bodies?.[v.slotKey]?.trim())
      : ui.bridge.placeReadingIndex?.stats?.(entity)?.hasProse;
    const settings=ui.engine.normalizeSettings(readPlaceState(ui.bridge).livingJapanSettings);
    const hasProse=authored && settings.placeSwitches?.[draft.id]!==false;
    const {typeId:autoId,sourceId:readableId,manual,manualOff,override,extraOverrides}=placeBindingPlan(candidate,ui.engine.data,draft.bindings,hasProse,settings);
    const autoRow = model.byId.get(autoId);
    const base={model,typeId,autoId,readableId,manual,override,extraOverrides,autoRow,settings};
    if(draft.snapshot.administrativeReferenceOnly)return {...base,autoRow:null,readableId:'',short:'仅供查阅',status:'区情备注仅供查阅'};
    if(autoRow){
      const paused = override?.enabled===false;
      const replaced = autoTypeReplaced(autoId, manual, ui.engine.data.materialLibrary);
      const gate = categoryBranchState(ui.engine.data.materialLibrary, autoRow.category, '', settings);
      const source = readableId && readableId !== autoId ? model.byId.get(readableId)?.category.name : '';
      const inactive = paused || manualOff || replaced || !gate.effective;
      const status = paused ? '本处已停用' : manualOff ? '本处已暂停这条词条' : replaced ? '已改用手挂分类' : !gate.effective ? '词条页已暂停' :
        source ? '沿用「' + source + '」正文' : readableId ? '符合条件时补充' : '暂无通用正文';
      const short=paused?'本处已停':manualOff?'手挂已停':replaced?'用手挂':!gate.effective?'词条已停':
        source?'沿用上级':readableId?'同类可补':'同类无稿';
      return {...base,source,inactive,paused,replaced,status,short};
    }
    const own=hasProse && model.byId.has(typeId);
    return {...base,short:own?'同类不补':!typeId?'未分类':'',status:own?'已有地点正文，不自动补充同类资料':''};
  }

  function linkedMarkup(draft, locked, restoreControl) {
    const contentStats = summarizeCategoryContent(ui.engine);
    const {model,typeId,autoId,readableId,manual,override,extraOverrides,autoRow,source,inactive,paused,replaced,status,settings}=bindingState(draft);
    let autoSection = '';
    if (autoRow) {
      const attr = 'data-id="' + esc(autoId) + '"';
      const previewAttr = 'data-id="' + esc(readableId || autoId) + '" data-preview-scope="' + (source ? 'base' : 'subject') + '"';
      autoSection = `<section class="lj-material-auto-section"><strong>同类自动补充</strong><div class="lj-material-current"><div class="lj-material-title-row"><strong>${esc(autoRow.category.name)}</strong><span class="lj-material-status${inactive ? ' is-paused' : ''}">${esc(status)}</span></div><div class="lj-material-actions">${button('preview','预览',previewAttr)}${button('jump-material',jumpLabel('region','package','查看词条'),attr)}${locked || replaced && !paused ? '' : button('toggle-auto',paused ? '恢复启用' : '本处停用',`data-id="${esc(override?.categoryId || autoId)}" aria-pressed="${!paused}"`)}</div></div></section>`;
    }
    // LJ-PILOT-BIND-READ · 锁定的车站仍能看分类来源和已有挂接。
    if (!autoRow && !draft.snapshot.administrativeReferenceOnly) {
      const assigned=model.byId.get(typeId)?.category;
      if(!typeId && !locked) autoSection='<div class="lj-place-quick-type"><span data-place-choose-type>未分类</span></div>';
      else if(assigned && status) autoSection='<section class="lj-material-auto-section"><div class="lj-material-current"><div class="lj-material-title-row"><strong>'+esc(assigned.name)+'</strong></div><div class="lj-material-actions">'+button('jump-material',jumpLabel('region','package','查看词条'),'data-id="'+esc(typeId)+'"')+'</div></div><p class="lj-place-note">'+esc(status)+'</p></section>';
    }
    for (const exception of extraOverrides) {
      const id=exception.categoryId, old=model.byId.get(id);
      const attr='data-id="'+esc(id)+'"';
      autoSection+=`<div class="lj-material-current"><div class="lj-material-title-row"><strong>${esc(old?.category.name || id)}</strong><span class="lj-material-status is-paused">原分类 · 自动已停</span></div><div class="lj-material-actions">${old?button('jump-material',jumpLabel('region','package','查看词条'),attr):''}${locked?'':button('toggle-auto','恢复自动',attr+' aria-pressed="false"')}</div></div>`;
    }
    const regionIds=currentRegionIds(draft);
    const pausedCount = manual.filter(row => row.enabled === false).length;
    const hasEnvironment=manual.some(link=>['TN','EV'].includes(model.byId.get(link.categoryId)?.category.layer));
    const lockedNote=locked ? '<p class="lj-place-note">'+(draft.snapshot.administrativeReferenceOnly?'区情备注仅供查阅，不能在这里挂接词条。':'内置车站不能在这里新增或移除挂接。')+'</p>' : '';
    const manualHead=locked && !manual.length ? '' :
      `<div class="lj-material-toolbar"><div><strong>手动挂接</strong>${manual.length ? `<span class="lj-material-count">${manual.length} 条${pausedCount ? ` · ${pausedCount} 暂停` : ''}</span>` : ''}</div>${locked ? '' : button('add', '＋挂接词条', 'class="is-accent" data-pm-focus="add"')}</div>`;
    return autoSection+manualHead+lockedNote+
      `<div class="lj-material-explanation">${hasEnvironment?'<p class="lj-place-note">天气和活动的手挂暂停后，仍可按地区和日期自动带出。</p>':''}${restoreControl}</div>` +
      `${manual.length ? `<div class="lj-material-list">${manual.map(binding => {
        const row = model.byId.get(binding.categoryId), id = esc(binding.categoryId), paused = binding.enabled === false;
        const {reason}=placeBindingStatus(row?.category,draft.bindings,ui.engine.data.materialLibrary,settings,regionIds);
        const legacy=autoId && row?.category.nodeRole==='place_type' && !binding.additive && binding.categoryId!==autoId;
        const status=paused?'手挂已停':reason || (legacy?'替代默认补充':'启用中');
        const cBadges = materialContentLabels(contentStats.get(binding.categoryId));
        return `<div class="lj-material-linked${paused ? ' is-paused' : ''}"><div class="lj-material-linked-main"><div class="lj-material-identity"><div class="lj-material-title-row"><strong>${esc(row?.category.name || '已移除的词条')}</strong>${cBadges}<span class="lj-material-status${paused ? ' is-paused' : ''}">${esc(status)}</span></div>${path(row)}</div><div class="lj-material-actions">${row ? button('preview', '预览', `data-id="${id}" data-pm-focus="view:${id}" title="在当前面板内预览正文"`) + button('jump-material', jumpLabel('region','package','查看词条'), `data-id="${id}" class="lj-cross-jump-btn" title="跳转到「词条」页定位此分类（当前地点草稿自动保留）"`) : ''}${locked ? '' : button('toggle', paused ? '启用' : '暂停', `data-id="${id}" aria-pressed="${!paused}" title="${paused ? '恢复在本地点使用' : '仅在本地点暂停'}"`) + button('remove', '×移除', `data-clear-ready="true" data-id="${id}" class="is-danger" title="从这个地点移除词条"`)}</div></div></div>`;
      }).join('')}</div>` : ''}`;
  }

  function chooserResults(draft) {
    return materialPickerResults({state:state(),model:index(),library:ui.engine.data.materialLibrary,
      contentStats:summarizeCategoryContent(ui.engine),policy:readPlaceState(ui.bridge).livingJapanSettings,
      button,bindings:draft.bindings});
  }

  function chooserMarkup(draft) {
    return materialPickerTools(state(),button)+`<div data-pm-results>${chooserResults(draft)}</div>`;
  }

  function previewMarkup(draft) {
    const p=state().preview, row=index().byId.get(p.categoryId);
    if (p.refreshOnReturn) { p.refreshOnReturn=false; queueMicrotask(()=>{if(current()===draft && state().preview===p)void loadPreview();}); }
    const selection=id=>{
      const link=manualLink(draft.bindings,id);
      if (link) return '<span>'+(link.enabled===false?'本处暂停':'本处已挂接')+'</span>';
      if (p.from!=='choose' || !draft.snapshot.permissions.structure || !canAddPlaceBinding(ui.engine.data.materialLibrary,id)) return '';
      const picked=state().pending.includes(id);
      return button('pick-slice',picked?'取消勾选':'勾选此片',`data-id="${esc(id)}" aria-pressed="${picked}"`);
    };
    return path(row)+renderMaterialPreview(p,currentRegionIds(draft),button,ui.engine.data.materialLibrary,selection);
  }

  function markup(draft, locked, restoreControl = '') {
    const s = placeMaterialsState(draft);
    if (s.pending.length) s.pending=s.pending.filter(id=>canAddPlaceBinding(ui.engine.data.materialLibrary,id));
    const placeName = draft.values?.name || draft.snapshot?.values?.name || (draft.isNew ? '新地点' : draft.id);
    if (s.view === 'choose') return { immersive: true, header: `${button('cancel-choice', '← 返回通用词条', 'data-pm-focus="cancel-choice" class="lj-place-back lj-nav-back-accent"')}<strong>挂接词条 · ${esc(placeName)}</strong>`, content: chooserMarkup(draft), footer: `<span role="status">已勾选 <b data-pm-pending-count>${s.pending.length}</b> 条</span>${button('cancel-choice', '取消')}${button('complete', `完成选择${s.pending.length ? ` (${s.pending.length})` : ''}`, `class="primary" data-pm-complete ${s.pending.length ? '' : 'disabled'}`)}` };
    if (s.view === 'preview') {
      const content = previewMarkup(draft), catName = index().byId.get(s.preview.categoryId)?.category.name || s.preview.categoryId;
      return { immersive: true, header: `${button('back-preview', '← 返回', 'data-pm-focus="back-preview" class="lj-place-back lj-nav-back-accent"')}<strong>预览词条 · ${esc(catName)}</strong>`, content, footer: `<span>已保留「${esc(placeName)}」的地点草稿</span>` };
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
    if (n.dataset.pmChoice) { if (d.snapshot.permissions.structure) { togglePendingMaterial(s,d.bindings,n.dataset.pmChoice,ui.engine.data.materialLibrary); render(); } return true; }
    return false;
  }

  async function action(n) {
    const d = current(), s = state(), cmd = n.dataset.pmAction, id = n.dataset.id, locked = !d.snapshot.permissions.structure;
    capture(getHost());
    if (['add', 'complete', 'toggle', 'toggle-auto', 'remove'].includes(cmd) && locked) return;
    if (cmd === 'add') Object.assign(s, { view: 'choose', pending: [], query: '', list: 'browse', layer: '', parentId: null, page: 0, preview: null });
    if (cmd === 'cancel-choice') { s.pending = []; s.view = 'linked'; s.preview = null; }
    if (cmd === 'complete') { commitPendingMaterials(d,ui.engine.data.materialLibrary); changed(); }
    if (cmd === 'toggle-auto') {
      const previous = d.bindings.find(row => row.autoTypeOverride && row.categoryId === id);
      if (previous?.enabled === false) d.bindings = d.bindings.filter(row => row !== previous);
      else if (previous) previous.enabled = false;
      else d.bindings.push({categoryId:id, enabled:false, autoTypeOverride:true});
      changed();
    }
    if (cmd === 'toggle') { const binding = manualLink(d.bindings,id); if (binding) binding.enabled = binding.enabled === false; changed(); }
    if (cmd === 'remove') { d.bindings = d.bindings.filter(row => row.autoTypeOverride || row.categoryId !== id); changed(); }
    if (cmd === 'global') { s.showGlobal = !s.showGlobal; s.page = 0; }
    if (cmd === 'layer') Object.assign(s, { layer: n.dataset.layer, parentId: null, page: 0, list: 'browse', query: '' });
    if (cmd === 'children') {
      const row=index().byId.get(id);
      if (row) {
        if (row.category.layer==='TN' && s.query.trim()) s.showGlobal=true;
        Object.assign(s,{layer:row.category.layer,parentId:id,page:0,list:'browse',query:''});
      }
    }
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
    if (cmd === 'preview' && canAddPlaceBinding(ui.engine.data.materialLibrary,id)) { s.preview = { categoryId: id, scope:n.dataset.previewScope || 'subject', from: s.view, rows: [], loading: false }; s.view = 'preview'; await loadPreview(); return; }
    if (cmd === 'pick-slice' && !locked) togglePendingMaterial(s,d.bindings,id,ui.engine.data.materialLibrary);
    if (cmd === 'retry-preview') { await loadPreview(); return; }
    if (cmd === 'back-preview') { s.view = s.preview.from; s.preview = null; }
    if (cmd === 'jump-material') { await ui.jumpToPlaceMaterialCategory?.(id, index().byId.get(id)?.category?.regionId || currentRegionIds(d).at(-1)); return; }
    if (cmd === 'edit-material') { if (s.preview.loading) return; if (await ui.editPlaceMaterial(n.dataset.packageId,n.dataset.slotKey)) s.preview.refreshOnReturn=true; return; }
    render();
  }

  return { markup, bindingState, capture, restore, input, change, action };
}
