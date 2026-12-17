import { readPlaceState } from '../src/personal-place-aliases.js';
import {bindHeightSession} from './textarea-heights.js';
import { normalizedPreSendMode, setWorkSemanticMode } from '../src/work-calendar.js';
import {spatialBadgeImage} from './place-type-icon.js';
import {isMaterialNumber,materialNumber} from '../src/material-numbers.js';
import {materialBindingTarget} from '../src/material-subject-targets.js';
import {semanticWorldChoice, semanticWorldScope, setSemanticWorldChoice} from '../src/semantic-world-setting.js';
import {pickSemanticWorldSetting} from './semantic-world-setting-choice.js';
import {frameEditorHtml, pickFrameBlocks} from './sub-api-frame-picker.js';
import { restoreSubApiLocalFields, saveSubApiLocalFields, splitSubApiLocalFields } from '../src/sub-api-options-local.js';
import { describeSubApiPreset } from '../src/sub-api-config.js';
import { effortOptions, presetEditorHtml, validatePresetEditor } from './sub-api-preset-editor.js';
import { classifierControl, subApiBindingOptions } from './sub-api-binding-select.js';
import { subApiProfileInventory, WORLDBOOK_CLASSIFIER_LABEL } from '../src/sub-api-bindings.js';
import { BUILTIN_WRAPPER_SET, resolveActiveWrapper, resolveWrapperChoices } from '../src/wrapper-modes.js';
import { clampPlaceCount, expansionCountLimits, normalizePlaceExpansion } from '../src/place-expansion-options.js';
import { MAP_POINT_CATEGORIES, MAP_POINT_GROUPS, normalizeMapPointVisibility, setMapPointVisibility } from '../src/map-point-categories.js';
import { pointTypeIndex } from '../src/metro-point-categories.js';
import { MATERIAL_LAYER_LABELS } from '../src/material-catalog.js';
import { configuredAdultQuota, configuredQuota, defaultAdultModeQuota, isAdultPeerCategory, isPeerQuotaLocked, peerScenes, quotaDifferences, sceneQuota, switchQuotaScene } from '../src/peer-quota-profiles.js';
import { placeExpansionCard, syncExpansionCount, syncExpansionCardDom, renderExpansionQuickviewInner, scopeForExpansionField } from './place-expansion-settings.js';
import { mountQuotaActions, quotaGroupControls, quotaSceneControls } from './peer-quota-controls.js';
import { GUIDE_CHAPTERS } from './guide.js';
import { normalizeBirdScale, readThemePreference } from '../src/ui-preferences.js';
import { WORKFLOW_CHAPTER_OPTIONS } from './workflow-chapters.js';
import { interfaceMode, changeInterfaceMode, loadLocalWork, chooseLocalWork } from './interface-mode.js';
import {
  deleteSubApiPresetKey,
  fetchSubApiModels,
  listSubApiProfiles,
  normalizeSubApiBindings,
  normalizeSubApiPreset,
  normalizeSubApiPresets,
  readSubApiPresetHeaders,
  writeSubApiPresetHeaders,
  readSubApiPresetKey,
  testSubApiConnection,
  writeSubApiPresetKey,
} from '../src/sub-api-client.js';
import { mountTaskSystemPromptEditor } from './task-system-prompt-editor.js';
import { mountSmartTooltips, renderTipLabelHtml } from '../src/lj-smart-tooltip.js';

import {createFavoritePlacePicker,currentFavoriteSlot} from './favorite-place-picker.js';
const clone = value => JSON.parse(JSON.stringify(value));
const CHANNELS = Object.entries(MATERIAL_LAYER_LABELS);
const LAYER_SHORT = { TN: '天气环境', EX: '街区户外', IN: '场馆店铺', EV: '节庆活动' };
// LJ-R76-SETTINGS: 常用保留本地开关，外部 AI 任务与连接只在 API 页展开。
const TABS = [['common', '常用设置'], ['reading', '读取设置'], ['favorites', '地点设置'], ['api', 'API 相关'], ['backup', '资料与管理']];
const READING_KEYS = ['textScript', 'historyDepth', 'currentUserBoundary', 'channelTags'];
const splitTags = value => [...new Set(String(value).split(/[，,、;；\n]+/).map(item => item.trim()).filter(Boolean))];
const updateBytes = value => Number.isFinite(value) ? value >= 1_000_000 ? `${(value / 1_000_000).toFixed(1)} MB` : value >= 1_000 ? `${(value / 1_000).toFixed(1)} kB` : `${value} B` : '待检查';
const updateVersion = value => value && !/[a-f0-9]{12,}/i.test(String(value)) ? String(value) : '';
const updateText = value => String(value || '').replace(/(?:overture-test-)?[a-f0-9]{12,}/gi, '（内部标识已省略）');

function pointManagementDirectory(index, isolated) {
  const parents = new Set(index.rows.map(row=>row.parentId).filter(Boolean));
  const scopes = [['IN','场馆与店铺'],['EX','街区与户外']].map(([id,label])=>{
    const categories = index.rows.filter(row=>row.layer===id);
    const groups = categories.filter(row=>!row.parentId).map(row=>({id:row.id,label:row.name,categoryIds:[]}));
    const byGroup = new Map(groups.map(group=>[group.id,group]));
    for (const category of categories) byGroup.get(category.groupId).categoryIds.push(category.id);
    return {id,label,categories,groups};
  });
  if (!isolated) scopes.push({id:'legacy',label:'通用分类',categories:MAP_POINT_CATEGORIES,groups:MAP_POINT_GROUPS});
  const groups = new Map(), all = [];
  for (const scope of scopes) {
    const names = new Map(scope.categories.map(row=>[row.id,row.label]));
    for (const group of scope.groups) {
      const ids = [...group.categoryIds].sort((a,b)=>Number(parents.has(a))-Number(parents.has(b)));
      const rows = ids.map(id=>{
        const label=names.get(id)+(parents.has(id)?'（未细分）':'');
        const ancestors=index.byId.get(id)?.pathNames.slice(0,-1).join(' · ');
        const path=scope.label+' · '+(ancestors || group.label);
        return {id,label,path,key:(label+' '+path).toLowerCase()};
      });
      groups.set(group,rows);all.push(...rows);
    }
  }
  return {index,scopes,parents,groups,all};
}

function reviewExcerpts(previous, incoming) {
  let difference = 0;
  while (difference < previous.length && previous[difference] === incoming[difference]) difference++;
  const start = Math.max(0, difference - 16);
  const excerpt = value => value ? (start ? '…' : '') + value.slice(start, start + 76) + (value.length > start + 76 ? '…' : '') : '（空正文）';
  return previous === incoming ? ['正文相同，适用条件将更新。'] : ['当前　' + excerpt(previous), '备份　' + excerpt(incoming)];
}

async function backupReview(preview, ui) {
  const { changes, summary } = preview, data = ui.engine.data || {}, catalog = ui.bridge.catalog;
  const packages = new Map((data.packages || []).map(item => [item.id, item]));
  const segments = new Map((data.calendarSegments || []).map(item => [item.id, item.label]));
  const names = new Map();
  const bodies = [], places = [], other = [];
  for (const item of changes.overwritten) {
    const article = packages.get(item.packageId);
    const placeId = item.placeId || article?.placeId;
    let placeName = item.placeName;
    if (placeId && !placeName) {
      if (!names.has(placeId)) {
        let row = catalog?.get?.(placeId) || data.canonicalPlaceContexts?.rows?.[placeId];
        if (!row) {
          try { row = await catalog?.resolve?.(placeId); } catch { /* offline */ }
        }
        names.set(placeId, row?.name || row?.originalName || row?.label || '');
      }
      placeName = names.get(placeId);
    }
    const owner = placeId ? [placeName, placeId].filter(Boolean).join(' · ') : '';
    const branch = item.branch === 'main' ? '主正文' : item.branch?.replace(/^segment:/, '');
    const materialId=item.materialId || article?.materialFragmentId || (['词条分类','词条片段资料'].includes(item.kind) && item.id);
    const library=data.materialLibrary;
    const material=materialId && (library?.fragments?.[materialId] || materialBindingTarget(library,materialId));
    const title = item.title || article?.displayName || material?.name || material?.title;
    const label = [owner, item.kind, title, segments.get(item.segmentId || branch) || item.segmentId || branch].filter(Boolean);
    if (materialId) {
      const number=isMaterialNumber(materialId) ? materialId : materialNumber(library,material);
      if (number) label.push(number);
    } else if (item.id && item.id !== placeId && !item.packageId?.startsWith('LJ_FRAGMENT_')) label.push(item.id);
    if (item.unresolved) label.push('未对应旧稿');
    const entry = { label: [...new Set(label)].join(' · ') };
    if (typeof item.incomingBody === 'string') {
      entry.notes = reviewExcerpts(item.previousBody, item.incomingBody);
      bodies.push(entry);
    } else if (placeId) places.push(entry);
    else other.push(entry);
  }
  const changedNumbers=changes.materialNumbers || [];
  const sections = [
    { label: '词条编号对应（备份 → 本地）', rows: changedNumbers.map(({from,to})=>({label:from+' → '+to})) },
    { label: '会覆盖的正文', rows: bodies, open: true },
    { label: '会覆盖的地点资料与挂接', rows: places, open: !bodies.length },
    { label: '会覆盖的其他词条登记', rows: other, open: !bodies.length && !places.length },
  ].filter(section => section.rows.length);
  const message = [
    changedNumbers.length ? `本地已使用其中 ${changedNumbers.length} 个编号，按下表对应，相关挂接一同调整。` : '',
    changes.overwritten.length ? `有 ${changes.overwritten.length} 项会覆盖当前记录。` : '没有会被覆盖的地点、正文或词条登记。',
    `新增 ${changes.added} 项，内容相同 ${changes.unchanged} 项。`,
    summary.unresolved ? `${summary.unresolved} 段未对应旧稿会保留。` : '',
    summary.baseChanged ? `${summary.baseChanged} 段的内置原文基准已变化。` : '',
    summary.settingsIncluded ? '备份中的开关、收藏及界面偏好也会合并。' : '',
  ].join('');
  return { message, sections };
}

// LJ-PAPER-SETTINGS: one active place workspace, shared drafts and the original live preview.
export function mountSettings(ui,{renderInitially=true}={}) {
  const { store, session, catalog, updates } = ui.bridge;
  const esc = ui.esc;
  const desktop = ui.layout === 'desktop';
  const mobile = !desktop;
  const content = document.getElementById(desktop ? 'set12Content' : 'settingsScroll');
  const tabs = document.getElementById(desktop ? 'set12Tabs' : 'settingsTabs');
  if (!content || !tabs) return { render() {} };
  content.classList.add('lj-settings-live');
  const settingsRoot = desktop ? document.getElementById('ljSettingsPage') : content.closest('[data-page-root="settings"]');
  if (mobile && settingsRoot) settingsRoot.classList.add('mobile-settings');

  // Mount unified bottom sticky floating save bar on narrow layouts as sibling of #settingsScroll
  let narrowSaveBar = null;
  if (!desktop && settingsRoot) {
    narrowSaveBar = document.createElement('footer');
    narrowSaveBar.className = 'lj-settings-float-savebar';
    narrowSaveBar.hidden = true;
    settingsRoot.append(narrowSaveBar);
  }

  let tab = 'common', reading = null, favorites = null, readingDirty = false, favoritesDirty = false, busy = false;
  let wrapperEditorOpen = false, wrapperDraft = null, wrapperDirty = false;
  let openSubApiDrawerId = '', subApiTavernDrawerOpen = false, subApiDraft = null, subApiDraftDirty = false;
  let subApiPulledModels = [], subApiModelDropdownOpen = false, subApiModelFilter = '', subApiActionBusy = false;
  let modelRequest = null, openedPresetSignature = '';
  const modelSourceFields = new Set(['mode','format','url','apiKey','viaTavern','extraHeaders']);
  const pullModelsLabel = desktop ? '↻ 拉取模型列表' : '↻ 拉取';
  const subApiTestStatus = new Map();
  const keyStorage = () => (typeof parent !== 'undefined' && parent?.localStorage) || globalThis.localStorage;
  const hostContext = () => ui.bridge.context || globalThis.SillyTavern?.getContext?.() || null;
  const smartTooltips = mountSmartTooltips(document);
  const tipLabel = (label, tip) => renderTipLabelHtml(esc, label, tip);
  let status = '', tone = '', updateResult = updates?.getState?.() || null;
  let backupDownload = null;
  const packManager = ui.bridge.packages?.manager;
  let packUpdates = packManager?.getUpdateSummary?.() || { available: false, items: [] }, updateLog = null, logFocus = null;
  const favoritePicker=createFavoritePlacePicker(document,catalog,'settings-favorites-'+ui.layout,(index,entity,input)=>{
    Object.assign(favorites[index],{entityId:entity.id,regionCode:entity.regionCode || '',name:entity.name});
    input.value=entity.name;
    favoriteHint(index,'✓ 已绑定',true);
    syncFavoriteClear(index);
    syncFavoritePreview(index);
    closeSlotPicker();
    markDraft('favorites');
  },id=>favorites.flatMap((item,i)=>item.entityId===id?[i+1]:[]));
  const favoriteHasValue=item=>Boolean(item.entityId || item.name || item.displayName);
  function syncFavoriteClear(index){
    const clear=content.querySelector(`[data-settings-action="favorite-clear"][data-index="${index}"]`);
    if(clear)clear.dataset.clearReady=String(favoriteHasValue(favorites[index]));
  }
  function favoriteHint(index,label,bound=false){
    const hint=document.getElementById('lj-favorite-hint-'+index);
    if(hint){hint.textContent=label;hint.classList.toggle('is-ok',bound);}
  }
  const quotaDrafts = new Map();
  const pendingQuotaFields = new Map();
  let writingQuotaFields = null;
  const scrolls = {};

  let lastPointIndex, pointDirectory;
  const liveTypeIndex = () => pointTypeIndex(ui.engine.data);
  function currentPointDirectory() {
    const index = liveTypeIndex();
    if (index !== lastPointIndex) {
      lastPointIndex = index;
      pointDirectory = pointManagementDirectory(index,ui.engine.data?.isolatedBoardRuntime || ui.engine.data?.materialLibrary?.isolatedBoard);
    }
    return pointDirectory;
  }
  const savedCategoryView = store.read().extensionUi?.placeCategoryView || {};
  const makeBrowserState = (scopes, initScope, initGroups = {}) => ({
    scope: scopes.some(s => s.id === initScope) ? initScope : 'IN',
    groups: Object.fromEntries(scopes.map(s => [s.id, s.groups.some(g => g.id === initGroups?.[s.id]) ? initGroups[s.id] : s.groups[0]?.id])),
    query: '',
    scrolls: {},
  });
  const mapCard = makeBrowserState(currentPointDirectory().scopes, savedCategoryView.mapScope || savedCategoryView.scope, savedCategoryView.mapGroups || savedCategoryView.groups);
  const quotaCard = makeBrowserState(currentPointDirectory().scopes, savedCategoryView.quotaScope || savedCategoryView.scope, savedCategoryView.quotaGroups || savedCategoryView.groups);
  const lastPlaceView = savedCategoryView.expansionOpen ? 'expansion' :
    savedCategoryView.quotasOpen || savedCategoryView.mode === 'introductions' ? 'quotas' :
    savedCategoryView.slotsOpen ? 'slots' : savedCategoryView.mapOpen ? 'map' : 'expansion';
  const cardOpen = Object.fromEntries(['expansion','quotas','slots','map'].map(key=>[key, key===lastPlaceView]));
  const expansionPreview = {
    get categories() { return ui.engine.data?.materialLibrary?.categories; },
    sourceMode: 'auto',
    foldOpen: false,
    scope: 'current',
    lastField: '',
    liveLiving: null,
    liveSourceLabel: '',
    liveBusy: false,
    liveChecked: false,
  };
  let expansionPreviewTimer = null, expansionPreviewTicket = 0;
  let expansionCommitTimer = null, pendingExpansionDraft = null, expansionDirtyEmpty = false, writingExpansionPromise = null;
  let writingQuotaPromise = null, quotaActions = null;

  const settings = () => ui.engine.normalizeSettings(store.read().livingJapanSettings);
  const worldSettingScope = () => semanticWorldScope(ui.bridge.board, hostContext() || {});
  const taskPromptEditor = mountTaskSystemPromptEditor({ content, settings, message, context:hostContext,
    workbenchState:()=>ui.bridge.workbenchInstance?.state, save:value=>session.runtime.saveSettings(value) });
  const maxHistoryDepth = ui.engine.normalizeSettings({ historyDepth: Number.MAX_SAFE_INTEGER }).historyDepth;
  const scroller = () => desktop ? content.querySelector('.set12-scroll') || content : content;
  const rememberScroll = () => { scrolls[tab] = scroller().scrollTop || 0; };
  content.addEventListener('scroll', rememberScroll, { capture: true, passive: true });

  const group = (title, note, body, id = '') => desktop
    ? `<section class="set12-group"${id ? ` id="${id}"` : ''}><div class="set12-grouphead"><h3>${esc(title)}</h3>${note ? `<span class="set12-savekind">${esc(note)}</span>` : ''}</div>${body}</section>`
    : `<section class="set-group"${id ? ` id="${id}"` : ''}><h3>${esc(title)}${note ? `<span class="save-note">${esc(note)}</span>` : ''}</h3>${body}</section>`;

  const button = (action, text, primary = false, extra = '', classes = '') =>
    `<button type="button" class="${desktop ? 'set12-button' : 'btn'}${primary ? ' primary' : ''}${classes ? ` ${classes}` : ''}" data-settings-action="${action}" ${extra}>${esc(text)}</button>`;

  const row = (label, control, note = '', inline = false) => desktop
    ? `<div class="set12-row"><div class="set12-copy"><strong>${esc(label)}</strong>${note ? `<p>${esc(note)}</p>` : ''}</div><div class="set12-control">${control}</div></div>`
    : `<div class="set-row"><div class="set-label"><b>${esc(label)}</b>${inline ? control : ''}</div>${note ? `<p>${esc(note)}</p>` : ''}${inline ? '' : `<div class="set-control">${control}</div>`}</div>`;

  const select = (key, value, choices, scope = 'common') =>
    `<select${desktop ? '' : ' class="input grow"'} data-settings-${scope}="${key}" aria-label="${esc(key)}">${choices.map(([id, label]) => `<option value="${esc(id)}"${id === value ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select>`;

  const optionClass = (on, master=false) => `${master ? desktop?'pkg10-switch':'switch' : 'lj-setting-check'}${on?' on':''}`;
  const toggle = (key, on, label) => `<button type="button" class="${optionClass(on,key==='masterEnabled')}" data-settings-common="${key}" aria-label="${esc(label)}" aria-pressed="${Boolean(on)}"></button>`;
  const controlButtons = choices => `${desktop ? '<div class="set12-segment">' : ''}${choices.map(([id, label]) => `<button type="button" class="${desktop ? (ui.layout === id ? 'on' : '') : `btn${ui.layout === id ? ' soft' : ''}`}" data-settings-common="layout" data-settings-value="${id}" aria-pressed="${ui.layout === id}">${esc(label)}</button>`).join('')}${desktop ? '</div>' : ''}`;

  const dirtyScopeLabels = () => [
    wrapperDirty ? '外围提示词' : '',
    readingDirty ? '读取设置' : '',
    favoritesDirty ? '常用地点' : '',
    quotaDrafts.size > 0 ? '附近配额' : '',
    (subApiDraftDirty && subApiDraft) ? '副接口预设' : '',
  ].filter(Boolean);
  const hasUnsaved = () => wrapperDirty || readingDirty || favoritesDirty || quotaDrafts.size > 0 || Boolean(subApiDraftDirty && subApiDraft);

  function floatingSaveBarInner() {
    const scopes = dirtyScopeLabels();
    if (!scopes.length) return '';
    const detail = '有未保存修改（' + esc(scopes.join('、')) + '）';
    const summary = (scopes.length === 1 ? esc(scopes[0]) : scopes.length + ' 项') + '未保存';
    return `<span class="lj-settings-savebar-msg" data-settings-dirty="all" role="status" title="${detail}" aria-label="${detail}"><span class="lj-save-detail">${detail}</span><span class="lj-save-summary">${summary}</span></span>` +
      `<div class="lj-settings-savebar-btns">` +
      `<button type="button" class="${desktop ? 'set12-button' : 'btn'}" data-settings-action="discard-all" ${busy ? 'disabled' : ''}>放弃更改</button>` +
      `<button type="button" class="${desktop ? 'set12-button' : 'btn'} primary is-dirty-ready" data-settings-action="${wrapperDirty && scopes.length===1 ? 'wrapper-save':'save-all'}" ${busy ? 'disabled' : ''}>● 保存修改</button>` +
      `</div>`;
  }

  function syncSaveBar() {
    const active = hasUnsaved();
    const local=wrapperEditorOpen && content.querySelector('[data-wrapper-only]');
    if (local) {
      const separate=wrapperDirty && dirtyScopeLabels().length>1;
      local.innerHTML=separate ? button('wrapper-discard','放弃本档修改')+button('wrapper-save','只保存本档') : '';
      local.hidden=!separate;
    }
    if (desktop) {
      const bar = content.querySelector('#ljSettingsSaveBar');
      if (bar) {
        bar.hidden = !active;
        bar.innerHTML = active ? floatingSaveBarInner() : '';
      }
    } else if (narrowSaveBar) {
      narrowSaveBar.hidden = !active;
      narrowSaveBar.innerHTML = active ? floatingSaveBarInner() : '';
      content.classList.toggle('has-float-savebar', active);
    }
  }

  const builtinWrappers = () => ui.engine?.data?.wrappers || {};
  function syncWrapperDraft(current = settings()) {
    const active = resolveActiveWrapper(current, builtinWrappers());
    if (!wrapperDraft || (!wrapperDirty && wrapperDraft.modeId !== active.id)) {
      wrapperDraft = { modeId: active.id, label: active.shortLabel, top: active.top, bottom: active.bottom };
      wrapperDirty = false;
    }
    return { active, draft: wrapperDraft };
  }
  function isWrapperDraftModified(current = settings()) {
    if (!wrapperDraft) return false;
    const active = resolveActiveWrapper(current, builtinWrappers());
    if (wrapperDraft.modeId !== active.id) return true;
    return wrapperDraft.label.trim() !== active.shortLabel ||
      wrapperDraft.top !== active.top ||
      wrapperDraft.bottom !== active.bottom;
  }
  function buildWrapperPatch(baseSettings) {
    const current = clone(baseSettings);
    const label = String(wrapperDraft?.label || '').trim();
    if (!label) throw new Error('请填写外围提示词档位名称');
    const modeId = wrapperDraft.modeId;
    const top = String(wrapperDraft.top ?? '');
    const bottom = String(wrapperDraft.bottom ?? '');
    if (BUILTIN_WRAPPER_SET.has(modeId) || Object.hasOwn(builtinWrappers(), modeId)) {
      const defaults = resolveWrapperChoices({}, builtinWrappers()).find(item => item.id === modeId);
      const nextWrappers = { ...(current.wrappers || {}) };
      const sameDefaultLabel = !defaults || label === defaults.shortLabel || label === defaults.defaultLabel;
      if (defaults && sameDefaultLabel && top === defaults.defaultTop && bottom === defaults.defaultBottom) {
        delete nextWrappers[modeId];
      } else {
        nextWrappers[modeId] = {
          ...(sameDefaultLabel ? {} : { label }),
          top,
          bottom,
        };
      }
      if (Object.keys(nextWrappers).length) current.wrappers = nextWrappers;
      else delete current.wrappers;
      current.wrapperMode = modeId;
    } else {
      const profiles = Array.isArray(current.wrapperProfiles) ? current.wrapperProfiles.map(item =>
        item.id === modeId ? { ...item, label, top, bottom } : item) : [];
      if (profiles.length) current.wrapperProfiles = profiles;
      else delete current.wrapperProfiles;
      current.wrapperMode = modeId;
    }
    return current;
  }

  function initDrafts() {
    syncWrapperDraft();
    if (!reading || !readingDirty) {
      const saved = settings();
      reading = Object.fromEntries(READING_KEYS.map(key => [key, clone(saved[key])]));
    }
    if (!favorites || !favoritesDirty) {
      const saved = readPlaceState(ui.bridge);
      const existing = saved.extensionUi?.favorites || saved.livingJapanUIPreferences?.transitFavoritePlaces?.slots || [];
      favorites = Array.from({length:4},(_,index)=>currentFavoriteSlot(catalog,existing[index] || {},index));
    }
  }

  let pendingBirdChoice;
  function keepBirdWithPanel() {
    return pendingBirdChoice?.enabled ?? ui.bridge.interfacePreferences?.getKeepBirdWithPanel?.() ?? (store.read().extensionUi?.keepBirdWithPanel === true);
  }
  function syncBirdSwitch() {
    const field = content.querySelector('[data-settings-common="keepBirdWithPanel"]');
    const on = keepBirdWithPanel();
    if (field && field.getAttribute('aria-pressed') !== String(on)) {
      field.classList.toggle('on', on);
      field.setAttribute('aria-pressed', String(on));
    }
  }

  function resolveCastMode(value) {
    if (value.castTrackingEnabled === false) return 'off';
    return value.castSourceMode === 'sub_api' ? 'sub_api' : 'inline';
  }

  function syncModelRequestControls() {
    for (const control of content.querySelectorAll('[data-settings-action="subapi-test-conn"],[data-settings-action="subapi-pull-models"]')) {
      control.disabled = busy || subApiActionBusy;
      if (control.dataset.settingsAction === 'subapi-pull-models') control.textContent = modelRequest ? '拉取中…' : pullModelsLabel;
    }
  }
  // LJ-R62A-MODELS: anchor a top-layer model picker without moving the settings form.
  function positionModelMenu() {
    if (!subApiModelDropdownOpen) return;
    const pop = content.querySelector('[data-subapi-model-pop]');
    const anchor = content.querySelector('[data-settings-action="subapi-pull-models"]');
    if (!pop || !anchor) return;
    const rect = anchor.getBoundingClientRect();
    const viewport = document.documentElement;
    const width = Math.min(460, viewport.clientWidth - 16);
    const left = Math.min(Math.max(8, rect.right - width), viewport.clientWidth - width - 8);
    const above = rect.top - 12, below = viewport.clientHeight - rect.bottom - 12;
    const openAbove = below < 170 && above > below;
    Object.assign(pop.style, {
      width: width + 'px', left: left + 'px',
      top: openAbove ? 'auto' : rect.bottom + 4 + 'px',
      bottom: openAbove ? viewport.clientHeight - rect.top + 4 + 'px' : 'auto',
      maxHeight: Math.max(50, openAbove ? above : below) + 'px',
    });
  }
  function showModelMenu(focus = false) {
    const pop = content.querySelector('[data-subapi-model-pop]');
    if (!pop) return;
    subApiModelDropdownOpen = true;
    pop.hidden = false;
    pop.showPopover?.();
    positionModelMenu();
    if (focus) pop.querySelector('input')?.focus({preventScroll:true});
  }
  function hideModelMenu() {
    subApiModelDropdownOpen = false;
    const pop = content.querySelector('[data-subapi-model-pop]');
    if (pop) { pop.hidePopover?.(); pop.hidden = true; }
  }
  function onModelOutside(event) {
    if (subApiModelDropdownOpen && !event.target.closest?.('.lj-api-model-wrap')) hideModelMenu();
  }
  function onModelEscape(event) {
    if (subApiModelDropdownOpen && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      hideModelMenu();
      content.querySelector('[data-settings-action="subapi-pull-models"]')?.focus({preventScroll:true});
    }
  }
  function clearModelSource() {
    if (modelRequest) {
      const previous = modelRequest;
      modelRequest = null;
      subApiActionBusy = false;
      previous.abort();
      syncModelRequestControls();
    }
    subApiPulledModels = [];
    hideModelMenu();
    subApiModelFilter = '';
  }
  function openSubApiDrawer(preset) {
    clearModelSource();
    openedPresetSignature = JSON.stringify(preset);
    if (!preset) {
      openSubApiDrawerId = '';
      subApiDraft = null;
      subApiDraftDirty = false;
      return;
    }
    openSubApiDrawerId = preset.id;
    subApiDraft = { ...restoreSubApiLocalFields(preset, keyStorage()), apiKey: readSubApiPresetKey(preset.id, keyStorage(), preset),
      extraHeaders: readSubApiPresetHeaders(preset.id, keyStorage(), preset) };
    subApiDraftDirty = false;
  }

  function renderRichRow(labelHtml, controlHtml, note = '', extraClass = '') {
    return desktop
      ? `<div class="set12-row${extraClass ? ` ${extraClass}` : ''}"><div class="set12-copy"><strong>${labelHtml}</strong>${note ? `<p>${esc(note)}</p>` : ''}</div><div class="set12-control">${controlHtml}</div></div>`
      : `<div class="set-row${extraClass ? ` ${extraClass}` : ''}"><div class="set-label"><b>${labelHtml}</b></div>${note ? `<p>${esc(note)}</p>` : ''}<div class="set-control">${controlHtml}</div></div>`;
  }

  function renderSubApiModelListItemsHtml(selectedModel = '') {
    const q = subApiModelFilter.trim().toLowerCase();
    const filtered = subApiPulledModels.filter(m => !q || m.toLowerCase().includes(q));
    if (!filtered.length) return `<div class="lj-api-model-empty">无匹配模型名称</div>`;
    return filtered.map(m =>
      `<button type="button" class="lj-api-model-item${m === selectedModel ? ' is-on' : ''}" data-settings-action="subapi-pick-model" data-model="${esc(m)}">${esc(m)}</button>`
    ).join('');
  }

  function apiHtml() {
    const value = settings(), mode = interfaceMode(ui);
    const castMode = resolveCastMode(value);
    const presets = normalizeSubApiPresets(value?.subApiPresets, value?.subApi);
    const saved = store.read().livingJapanSettings;
    const inventory = subApiProfileInventory(hostContext());
    const bindings = normalizeSubApiBindings(value?.subApiBindings, presets, value?.subApi, inventory);
    bindings.worldbookClassifier = normalizeSubApiBindings(saved?.subApiBindings, presets, saved?.subApi, inventory).worldbookClassifier;
    const { profiles: tavernProfiles } = listSubApiProfiles(hostContext());

    if (openSubApiDrawerId && !presets.some(p => p.id === openSubApiDrawerId)) {
      openSubApiDrawer(null);
    } else if (openSubApiDrawerId) {
      const saved = presets.find(p => p.id === openSubApiDrawerId);
      if (!subApiDraft || subApiDraft.id !== saved.id || (!subApiDraftDirty && openedPresetSignature !== JSON.stringify(saved))) {
        openSubApiDrawer(saved);
      }
    }

    const castSegChoices = desktop
      ? [['off', '关闭'], ['inline', '由正文 AI 顺带记录'], ['sub_api', '由独立副接口后台记录']]
      : [['off', '关闭'], ['inline', '正文顺带'], ['sub_api', '独立副接口']];
    const castSegHtml = `<div class="set12-segment lj-cast-mode-seg">` +
      castSegChoices.map(([id, lbl]) =>
        `<button type="button" class="${castMode === id ? 'on' : ''}" data-settings-action="set-cast-mode" data-cast-mode="${id}" aria-pressed="${castMode === id}">${esc(lbl)}</button>`
      ).join('') +
      `</div>`;

    let castRows = renderRichRow(
      tipLabel('角色定位记录方式', '① 关闭：停用人物卷轴与位置标签；② 由正文 AI 顺带记录：不调副接口，正文末尾顺带输出位置；③ 由独立副接口后台记录：正文零额外规则负担，回复后由副接口写入楼层末尾。'),
      castSegHtml
    );

    if (castMode !== 'off') {
      if (castMode === 'inline') {
        castRows += renderRichRow(
          `<span class="lj-subrow-accent">↳ ${tipLabel('场外角色独立日常动向提示', '提醒正文 AI 场外角色各自过着独立日常而非事事围绕主角打转；若当前使用的酒馆主预设已自带同类防围转规则，可在此关闭避免重复。')}</span>`,
          toggle('castIndependentLifeHint', value.castIndependentLifeHint !== false, '场外角色独立日常动向提示'),
          '',
          'lj-mode-subrow'
        );
      } else if (castMode === 'sub_api') {
        castRows += renderRichRow('场外时间切片',
          select('castTimeSliceMode', value.castTimeSliceMode || 'three_slices',
            [['three_slices','每天 3 段 · 深夜连算'], ['five_slices','每天 5 段 · 午夜单列'], ['days','按生活日 · 06:00 换日']]));
        castRows += renderRichRow(tipLabel('至少间隔几楼检查', '只数 AI 正文楼。填 0 表示每楼检查；满楼后仍在同段慢聊时继续暂缓。'),
          `<input type="number" min="0" step="1" list="lj-cast-cadence" aria-label="场外检查间隔楼数" data-cast-cadence value="${esc(String(value.castOffstageCadenceFloors ?? 0))}"><datalist id="lj-cast-cadence">${[0,3,6,10,15].map(n=>'<option value="'+n+'"></option>').join('')}</datalist>`);
        const slowSettlement = '慢一步（只静默分析到倒数第二楼）';
        castRows += renderRichRow(tipLabel(slowSettlement,'开启后，下次真正发出玩家回复时结算上一正文楼。关闭时，点楼尾提醒才更新。'),
          toggle('castOffstageSettlement',value.castOffstageSettlement === 'next_send',slowSettlement));
        castRows += renderRichRow(
          `<span class="lj-subrow-accent">↳ 回复后角色定位与场外生活</span>`,
          `<select class="${desktop ? '' : 'input grow '}lj-subapi-slot-select" data-subapi-slot="postReplyCast" aria-label="回复后角色定位与场外生活副接口">${subApiBindingOptions(value, bindings.postReplyCast, hostContext())}</select>`,
          '',
          'lj-mode-subrow'
        );
      }
      castRows += renderRichRow(
        tipLabel('故事视角与玩家（{{user}}）身份', '默认「不作为场内人物登场」：完全忽略酒馆 {{user}} 人设框并自动收起所有 {{user}} 相关按钮，适合小说合写、群像或卡内角色主视角；选「作为故事内登场角色」才纳入排据点并禁止后台替玩家编造场外行动。'),
        select('castNarrativeIdentity', value.castNarrativeIdentity || 'no_user', [
          ['no_user', '{{user}} 不作为场内人物登场（合写／群像／卡内主视角）'],
          ['user_in_story', '{{user}} 作为故事内登场角色（第一／二／三人称代入）'],
        ])
      );
      const farMode = value.castFarFloorMode === 'keep_recent' ? 'keep_recent' : 'follow_hide';
      const farControls = `<div class="lj-farfloor-controls"><div class="set12-segment lj-cast-mode-seg">` +
        `<button type="button" class="${farMode === 'follow_hide' ? 'on' : ''}" data-settings-action="set-far-floor" data-far-mode="follow_hide" aria-pressed="${farMode === 'follow_hide'}">${desktop ? '跟随酒馆远楼层隐藏（推荐）' : '跟随酒馆隐藏'}</button>` +
        `<button type="button" class="${farMode === 'keep_recent' ? 'on' : ''}" data-settings-action="set-far-floor" data-far-mode="keep_recent" aria-pressed="${farMode === 'keep_recent'}">仅发送最近几轮</button>` +
        `</div>` +
        (farMode === 'keep_recent'
          ? select('castHistoryKeepTurns', String(value.castHistoryKeepTurns || 4), [['3', '近 3 轮'], ['4', '近 4 轮'], ['5', '近 5 轮']])
          : '') +
        `</div>`;
      castRows += renderRichRow(
        tipLabel('旧楼层角色位置记录的发送范围', '默认跟随酒馆自身的远楼层隐藏，方便历史大总结完整读取未隐藏楼层的角色移动轨迹；未装隐藏工具又想省流时，可切到「仅发送最近几轮」。'),
        farControls
      );
    }

    const castGroupHtml = desktop
      ? `<section class="set12-group" id="lj-settings-cast-group"><div class="set12-grouphead"><h3>角色定位与故事视角</h3>${castMode !== 'off' ? button('open-cast-panel', '管理角色常驻据点', false, '', 'soft lj-set-head-btn') : '<span class="set12-savekind">已关闭</span>'}</div>${castRows}</section>`
      : `<section class="set-group" id="lj-settings-cast-group"><h3 class="lj-mob-head-flex"><span>角色定位与故事视角</span>${castMode !== 'off' ? button('open-cast-panel', '管理角色常驻据点', false, '', 'soft lj-mob-head-action') : '<span class="save-note">已关闭</span>'}</h3>${castRows}</section>`;

    // Group 2: 聊天读取与时间地点识别
    const semanticMode = normalizedPreSendMode(value);
    const fuzzyOn = semanticMode !== 'off';
    let readingRows = renderRichRow(
      tipLabel('发信前时空校准', '轻语义结合本轮输入和近期剧情，辨认转场、时间与天气变化。'),
      select('preSendSemanticMode', semanticMode, [['off', '关 · 本地识别'], ['light', '发信前 · 轻语义']])
    );
    if (fuzzyOn) {
      const scope = worldSettingScope(), core = semanticWorldChoice(store.read(), scope);
      readingRows += renderRichRow('核心世界观（选填）', button('choose-world-setting', core?.title || '选择一条总纲', false,
        scope ? '' : 'disabled title="请先打开角色卡或启用作品包"', 'lj-world-setting-choice'));
      readingRows += renderRichRow('校准时机', select('preSendSemanticTrigger', value.preSendSemanticTrigger || 'smart',
        [['smart', '智能按需'], ['always', '每轮校准']]));
      readingRows += renderRichRow('发信前回看近期剧情', select('preSendRecentFloors', String(value.preSendRecentFloors ?? 2),
        [0, 1, 2, 3, 4, 5].map(n => [String(n), n ? n + ' 楼' : '不附带'])));
      const waitOpts = [3, 5, 6, 8, 12, value.preSendFastSemanticTimeoutSec || 6].filter((n, i, a) => a.indexOf(n) === i).sort((a,b) => a-b).map(n => [String(n), '最多等 ' + n + ' 秒']);
      const curWait = String(value.preSendFastSemanticTimeoutSec || 6);
      readingRows += renderRichRow(
        `<span class="lj-subrow-accent">↳ 发信前校准接口</span>`,
        `<div class="lj-fuzzy-sub-controls"><select class="${desktop ? '' : 'input grow '}lj-subapi-slot-select" data-subapi-slot="fuzzyTimePlace" aria-label="发信前时空校准副接口">${subApiBindingOptions(value, bindings.fuzzyTimePlace, hostContext())}</select>${select('preSendFastSemanticTimeoutSec', curWait, waitOpts)}</div>`,
        '',
        'lj-mode-subrow'
      );
    }
    const chatReadGroupHtml = group('聊天读取与时间地点识别', '即时生效', readingRows, 'lj-settings-chatread-group');

    // Group 3: 多渠道副接口预设库
    const activeSlots = [];
    if (castMode !== 'off') activeSlots.push(['anchorPlanner', '安排角色常驻据点', '选址']);
    if (castMode === 'sub_api') activeSlots.push(['postReplyCast', '回复后角色定位与场外生活', '回复后定位']);
    if (fuzzyOn) activeSlots.push(['fuzzyTimePlace', '发信前时空校准', '发信前校准']);
    if (mode === 'author') activeSlots.push(['authorWorkbench', '作者独立制作台：AI 辅助创作', '制作台']);

    activeSlots.push(['worldbookClassifier', WORLDBOOK_CLASSIFIER_LABEL, '目录分类']);

    const usageNamesFor = targetRef => activeSlots
      .filter(([slotKey]) => bindings[slotKey] === targetRef)
      .map(([, , shortName]) => shortName);

    function taskEffortControl(slot, label) {
      const preset = presets.find(item => bindings[slot] === 'custom:' + item.id);
      const effort = value.subApiTaskReasoning?.[slot] ?? preset?.reasoningEffort ?? 'default';
      const fast = slot === 'fuzzyTimePlace' || slot === 'postReplyCast';
      const hint = fast ? '发前校准与回复后定位建议选关或低。' : '本任务的思考强度';
      return '<label class="lj-task-effort" title="'+hint+'"><span>思考</span><select class="lj-task-effort-select" data-subapi-task-effort="'+slot+'" aria-label="'+esc(label)+'思考强度">'+
        effortOptions.map(([key,name])=>'<option value="'+key+'"'+(key===effort?' selected':'')+'>'+name+'</option>').join('')+'</select></label>';
    }
    const slotRowsHtml = activeSlots.length
      ? activeSlots.map(([slotKey, label]) => renderRichRow(
          esc(label),
          `<div class="lj-fuzzy-sub-controls lj-task-binding"><select class="${desktop ? '' : 'input grow '}lj-subapi-slot-select" data-subapi-slot="${slotKey}" aria-label="${esc(label)}">${subApiBindingOptions(value, bindings[slotKey], hostContext(), slotKey === 'worldbookClassifier')}</select>${taskEffortControl(slotKey,label)}</div>`
        )).join('')
      : `<div class="lj-subapi-idle-note">当前未开启需要调用副接口的功能（未启用功能的接口分配行已自动收起；下方预设抽屉仍可随时新建备用）</div>`;

    const customDrawersHtml = presets.length
      ? presets.map(p => {
          const isOpen = openSubApiDrawerId === p.id;
          const customRef = `custom:${p.id}`;
          const usages = usageNamesFor(customRef);
          const conn = subApiTestStatus.get(customRef);
          const draft = isOpen && subApiDraft ? subApiDraft : p;
          return (
            `<div class="lj-api-drawer" data-open="${isOpen}" data-preset-drawer="${esc(p.id)}">` +
              `<div class="lj-api-drawer-head" data-settings-action="subapi-toggle-drawer" data-preset-id="${esc(p.id)}">` +
                `<div class="lj-api-drawer-title">` +
                  `<strong>${isOpen ? '▾' : '▸'} ${esc(p.name)}</strong>` +
                  `<span class="lj-api-pill">${esc(describeSubApiPreset(p) + (p.model && p.mode === 'custom_direct' ? ' · ' + p.model : ''))}</span>` +
                  (usages.length
                    ? `<span class="lj-api-pill is-ok">正用于：${esc(usages.join('、'))}</span>`
                    : `<span class="lj-api-pill is-muted">闲置备用</span>`) +
                  (conn
                    ? `<span class="lj-api-pill ${conn.ok ? 'is-ok' : 'is-err'}" data-subapi-conn-badge="${esc(customRef)}">${esc(conn.text)}</span>`
                    : `<span class="lj-api-pill" data-subapi-conn-badge="${esc(customRef)}" hidden></span>`) +
                `</div>` +
                `<div class="lj-api-drawer-actions">` +
                  `<button type="button" class="${desktop ? 'set12-button' : 'btn'} lj-api-mini-btn" data-settings-action="subapi-test-conn" data-preset-id="${esc(p.id)}" ${subApiActionBusy ? 'disabled' : ''}>测试连接</button>` +
                  `<span class="lj-api-expand-hint">${isOpen ? '收起 ▴' : (desktop ? '展开编辑 ▾' : '编辑 ▾')}</span>` +
                `</div>` +
              `</div>` +
              (isOpen ? (
                `<div class="lj-api-drawer-body">` +
                  presetEditorHtml({ draft, profiles: tavernProfiles, modelPicker:
                    `<div class="lj-api-field lj-api-model-wrap">` +
                      `<span>模型名称</span>` +
                      `<div class="lj-api-model-row">` +
                        `<input type="text" data-subapi-field="model" value="${esc(draft.model)}" placeholder="deepseek-chat / gemini-2.5-flash" aria-label="模型名称" />` +
                        `<button type="button" class="${desktop ? 'set12-button' : 'btn'} lj-api-mini-btn" data-settings-action="subapi-pull-models" ${subApiActionBusy ? 'disabled' : ''}>${modelRequest ? '拉取中…' : pullModelsLabel}</button>` +
                      `</div>` +
                      `<div class="lj-api-model-pop" popover="manual" data-subapi-model-pop ${subApiModelDropdownOpen ? '' : 'hidden'}>` +
                        `<div class="lj-api-model-pop-head">` +
                          `<input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" type="search" data-subapi-model-filter value="${esc(subApiModelFilter)}" placeholder="搜索拉取到的模型名（共 ${subApiPulledModels.length} 项）…" aria-label="搜索拉取到的模型" />` +
                          `<button type="button" class="${desktop ? 'set12-button' : 'btn'} lj-api-mini-btn" data-settings-action="subapi-close-models">收起</button>` +
                        `</div>` +
                        `<div class="lj-api-model-list">${renderSubApiModelListItemsHtml(draft.model)}</div>` +
                      `</div>` +
                    `</div>` }) +
                  `<div class="lj-api-drawer-foot">` +
                    frameEditorHtml(draft.presetFrame) +
                    `<div class="lj-api-foot-btns">` +
                      `<button type="button" class="${desktop ? 'set12-button' : 'btn'}" data-settings-action="subapi-copy-preset">复制另存</button>` +
                      `<button type="button" class="${desktop ? 'set12-button' : 'btn'} lj-api-del-btn" data-settings-action="subapi-delete-preset">删除</button>` +
                      `<button type="button" class="${desktop ? 'set12-button' : 'btn'} primary" data-settings-action="subapi-save-preset">${subApiDraftDirty ? '● 保存此预设' : '✓ 保存此预设'}</button>` +
                    `</div>` +
                  `</div>` +
                `</div>`
              ) : '') +
            `</div>`
          );
        }).join('')
      : `<div class="lj-api-empty-drawer">暂无独立预设。可在上方新建，或选用酒馆连接。</div>`;

    const tavernDrawerHtml =
      `<div class="lj-api-drawer is-tavern" data-open="${subApiTavernDrawerOpen}">` +
        `<div class="lj-api-drawer-head" data-settings-action="subapi-toggle-tavern-drawer">` +
          `<div class="lj-api-drawer-title"><strong class="is-muted">${subApiTavernDrawerOpen ? '▾' : '▸'} 酒馆连接方案（${tavernProfiles.length} 项 · 只读）</strong></div>` +
          `<span class="lj-api-expand-hint is-muted">${subApiTavernDrawerOpen ? '收起 ▴' : '展开查看 ▾'}</span>` +
        `</div>` +
        (subApiTavernDrawerOpen ? (
          `<div class="lj-api-drawer-body is-tavern-list">` +
            (tavernProfiles.length ? tavernProfiles.map(tp => {
              const ref = `st_profile:${tp.id}`;
              const usages = usageNamesFor(ref);
              const conn = subApiTestStatus.get(ref);
              return (
                `<div class="lj-api-tavern-row">` +
                  `<div class="lj-api-drawer-title">` +
                    `<strong>🔗 ${esc(tp.rawName || tp.name)}</strong>` +
                    (tp.model ? `<span class="lj-api-pill">${esc(tp.model)}</span>` : '') +
                    (usages.length ? `<span class="lj-api-pill is-ok">正用于：${esc(usages.join('、'))}</span>` : '') +
                    (conn ? `<span class="lj-api-pill ${conn.ok ? 'is-ok' : 'is-err'}" data-subapi-conn-badge="${esc(ref)}">${esc(conn.text)}</span>` : `<span class="lj-api-pill" data-subapi-conn-badge="${esc(ref)}" hidden></span>`) +
                  `</div>` +
                  `<button type="button" class="${desktop ? 'set12-button' : 'btn'} lj-api-mini-btn" data-settings-action="subapi-test-conn" data-profile-id="${esc(tp.id)}" ${subApiActionBusy ? 'disabled' : ''}>测试连接</button>` +
                `</div>`
              );
            }).join('') : `<div class="lj-api-model-empty">酒馆暂无连接方案。可在上方新建独立预设。</div>`) +
          `</div>`
        ) : '') +
      `</div>`;

    const drawersWrapHtml =
      `<div class="lj-api-drawers-box">` +
        `<div class="lj-api-drawers-caption">已保存的连接</div>` +
        customDrawersHtml +
        tavernDrawerHtml +
      `</div>`;

    const subApiGroupHtml = desktop
      ? `<section class="set12-group" id="lj-settings-subapi-group"><div class="set12-grouphead"><h3>多渠道副接口预设库</h3><span class="lj-set-group-sub">已存 ${presets.length} 份独立预设 · ${tavernProfiles.length} 份酒馆连接</span>${button('subapi-new-preset', '＋ 新建独立副接口预设', false, '', 'soft lj-set-head-btn')}</div>${slotRowsHtml}${drawersWrapHtml}</section>`
      : `<section class="set-group" id="lj-settings-subapi-group"><h3 class="lj-mob-head-flex"><span>多渠道副接口预设库</span>${button('subapi-new-preset', '＋ 新建预设', false, '', 'soft lj-mob-head-action')}</h3>${slotRowsHtml}${drawersWrapHtml}</section>`;

    return subApiGroupHtml + castGroupHtml + chatReadGroupHtml + taskPromptEditor.html();
  }

  function commonHtml() {
    const saved = store.read(), value = settings(), mode = interfaceMode(ui);
    const safeEsc = typeof esc === 'function' ? esc : String;
    const modes = '<select class="input" data-settings-common="interfaceMode" aria-label="界面模式">' +
      [['simple', '用户模式（日常游玩）'], ['author', '作者模式（建库修稿）']].map(([id, label]) => '<option value="' + id + '"' + (id === mode ? ' selected' : '') + '>' + label + '</option>').join('') + '</select>';
    const bird = '<label class="lj-entry-setting"><span>打开面板时<wbr>同时保留小山雀</span>' +
      toggle('keepBirdWithPanel', keepBirdWithPanel(), '打开面板时同时保留小山雀') + '</label>';
    const themes=[['auto','跟随系统'],['day','和纸日间'],['night','深夜墨色']];
    const activeTheme=readThemePreference(saved);
    const themeChoices=desktop ? '<div class="set12-segment lj-theme-choices">'+themes.map(([key,label])=>
      `<button type="button" data-settings-common="theme" data-settings-value="${key}" class="${activeTheme===key?'on':''}" aria-pressed="${activeTheme===key}">${label}</button>`).join('')+'</div>' :
      select('theme',activeTheme,themes);
    const promptRows =
      row('提示注入', toggle('masterEnabled', value.masterEnabled, '提示注入'), '自动读取聊天并带出背景资料。关掉后仍可手动追加地点和路线。', true) +
      wrapperPromptRowHtml(value) +
      row('跳过用户输入', toggle('skipUserLocationInput', value.skipUserLocationInput === true, '跳过用户输入'), '本地脚本略过本轮输入。若开启发信前时空校准，校准时仍会读取。', true) +
      row('具名地点正文', toggle('namedPlaceBodiesEnabled', value.namedPlaceBodiesEnabled, '具名地点正文'), '控制地点正文、专属词条、介绍、周边与下辖名录。只关一处可去「地区」。', true) +
      row('地点名无用定位尾去重', toggle('compactBranchNames', value.placeExpansion?.compactBranchNames !== false, '地点名无用定位尾去重'), '', true) +
      row('详细诊断', toggle('diagnostics', value.diagnostics, '详细诊断'), '记录读取来源、筛选原因和注入全文。关掉后仍可手动试算。', true);

    const labels = new Map(CHANNELS);
    const channelRows = ['TN', 'EV', 'IN', 'EX'].map(key => {
      const name = labels.get(key);
      return `<label class="lj-common-channel"><span class="lj-layer-chip" data-layer="${key}">${safeEsc(name)}</span>${toggle('layer:' + key, value.layers?.[key], name)}</label>`;
    }).join('');

    const interfaceRows =
      row('界面模式', '<div class="lj-interface-controls">' + (desktop ? bird + modes : modes + bird) + '</div>') +
      (ui.bridge.phoneLayoutOnly ? row('界面布局', '<span class="lj-layout-fixed">手机竖屏</span>') : row('界面布局', controlButtons([['desktop', '横版'], ['portrait', '竖版'], ['mobile', '手机版']]))) +
      row('界面主题', themeChoices) +
      row('纸纹', toggle('paperTexture', saved.extensionUi?.paperTexture !== false, '纸纹'), '', true) +
      row('锁定界面', toggle('pinned', saved.extensionUi?.pinned ?? saved.livingJapanUIPreferences?.panelPinned, '锁定界面'), '点面板外部时保持打开，仍可移动窗口。', true) +
      row('悬浮小山雀大小', typeof birdSizeControls === 'function' ? birdSizeControls() : '');

    const tools =
      row('角色主世界书', '<div class="lj-work-settings-actions">' +
        button('patch-companion-worldbook', '配置角色书') + button('clean-companion-worldbook', '清理注入条目') + '</div>') +
      (ui.bridge.localWorks ? row('资料与作品管理', '<div class="lj-work-settings-actions">' + button('load-local-work', '载入文件') + button('choose-local-work', '选择作品') + '</div>') : '') +
      row('新人导览与教程', '<div class="lj-work-settings-actions">' + button('workflow-all', '▶ 新人流程导览') + button('guide-all', '？ 界面按钮讲解') + button('open-guide-archive', '分章复看 ↗') + '</div>');

    return '<div class="lj-common-board"><div>' +
      group('背景资料与诊断', '开关即时生效', promptRows, 'settings-common') +
      group('词条通道总开关', '关闭后保留各项设置', '<div class="lj-common-channels">' + channelRows + '</div>', 'lj-settings-channels') +
      '</div><div>' + group('界面与布局', '', interfaceRows, 'lj-settings-appearance') +
      group('常用工具', '', tools, 'lj-settings-tools') + '</div></div>';
  }

  // 即使总开关关闭，也保留各项原值和可编辑状态。
  function showInjectionState(enabled) {
    const board = content.querySelector('.lj-common-board');
    if (!board) return;
    board.classList.toggle('is-injection-off', !enabled);
    const note = board.querySelector('#lj-settings-channels :is(.set12-savekind,.save-note)');
    if (note) note.textContent = enabled ? '关闭后保留各项设置' : '随注入停，原设置保留';
  }

  function wrapperPromptRowHtml(value = {}) {
    const safeEsc = typeof esc === 'function' ? esc : String;
    const isOpen = typeof wrapperEditorOpen === 'boolean' ? wrapperEditorOpen : false;
    const isDirty = typeof wrapperDirty === 'boolean' ? wrapperDirty : false;
    const choices = typeof resolveWrapperChoices === 'function'
      ? resolveWrapperChoices(value, typeof builtinWrappers === 'function' ? builtinWrappers() : {})
      : [['background', '背景'], ['brief', '简写'], ['standard', '标准'], ['detailed', '细写'], ['guided', '引导']].map(([id, label]) => ({ id, label, shortLabel: label, top: '', bottom: '', builtin: true, customized: false }));
    const { active, draft } = typeof syncWrapperDraft === 'function'
      ? syncWrapperDraft(value)
      : { active: choices[0], draft: { modeId: choices[0].id, label: choices[0].shortLabel, top: '', bottom: '' } };
    const builtins = choices.filter(item => item.builtin);
    const derived = choices.filter(item => !item.builtin);
    const renderOpts = list => list.map(item => `<option value="${safeEsc(item.id)}"${item.id === active.id ? ' selected' : ''}>${safeEsc(item.label)}</option>`).join('');
    const optionMarkup = derived.length
      ? `<optgroup label="内置五档">${renderOpts(builtins)}</optgroup><optgroup label="自建档位">${renderOpts(derived)}</optgroup>`
      : renderOpts(builtins);
    const picker = `<div class="lj-wrapper-bar"><select class="${desktop ? '' : 'input grow '}lj-wrapper-select" data-settings-common="wrapperMode" aria-label="外围提示词">${optionMarkup}</select>` +
      `<button type="button" class="${desktop ? 'set12-button' : 'btn'} lj-wrapper-edit-btn${isOpen ? ' soft on' : ''}" data-settings-action="toggle-wrapper-edit" aria-expanded="${isOpen}">${isOpen ? '收起' : isDirty ? '✎ 继续编辑 ●' : '✎ 编辑'}</button></div>`;
    const headRow = row('外围提示词', picker, '放在背景资料前后的写作说明。');
    if (!isOpen) return headRow;
    const resetOrDelete = active.builtin
      ? button('wrapper-restore', '恢复内置默认', false, !active.customized && !isDirty ? 'disabled' : '')
      : button('wrapper-delete', '删除此档位');
    const editor = `<div class="lj-wrapper-editor" data-wrapper-editor>` +
      `<label class="lj-wrapper-field"><span>档位名称</span><input${desktop ? '' : ' class="input"'} type="text" maxlength="24" data-wrapper-field="label" value="${safeEsc(draft.label)}" aria-label="档位名称"></label>` +
      `<label class="lj-wrapper-field"><span>资料前导说明</span><textarea${desktop ? '' : ' class="input"'} rows="3" data-wrapper-field="top" aria-label="资料前导说明">${safeEsc(draft.top)}</textarea></label>` +
      `<label class="lj-wrapper-field"><span>资料后收尾说明</span><textarea${desktop ? '' : ' class="input"'} rows="3" data-wrapper-field="bottom" aria-label="资料后收尾说明">${safeEsc(draft.bottom)}</textarea></label>` +
      `<div class="lj-wrapper-editor-actions">${resetOrDelete}<div class="lj-wrapper-editor-save"><span data-wrapper-only hidden></span>${button('wrapper-save-as', '另存新档位')}</div></div>` +
      `</div>`;
    return headRow + editor;
  }

  const mapPointVisibility = value => normalizeMapPointVisibility(value, liveTypeIndex());
  const persistCategoryView = () => store.update(draft => {
    draft.extensionUi ||= {};
    draft.extensionUi.placeCategoryView = {
      mapOpen: cardOpen.map,
      expansionOpen: cardOpen.expansion,
      quotasOpen: cardOpen.quotas,
      slotsOpen: cardOpen.slots,
      mapScope: mapCard.scope,
      mapGroups: { ...mapCard.groups },
      quotaScope: quotaCard.scope,
      quotaGroups: { ...quotaCard.groups },
    };
  });
  const mapPointButton = (text, attrs) => `<button type="button" class="${desktop ? 'set12-button' : 'btn'}" ${attrs}>${text}</button>`;
  const mapPointCount = visibility => {
    const mapPointCategories=currentPointDirectory().all;
    const shown = mapPointCategories.filter(item => visibility[item.id] !== false).length;
    return shown === mapPointCategories.length ? `全部已显示（${shown} 类）` : `已显示 ${shown} / ${mapPointCategories.length} 类`;
  };

  function renderCategoryBrowser(kind, visibility) {
    const isQuota = kind === 'quotas';
    const state = isQuota ? quotaCard : mapCard;
    const directory = currentPointDirectory(), {scopes,index} = directory;
    const scope = scopes.find(s => s.id === state.scope) || scopes[0];
    const current = scope.groups.find(g => g.id === state.groups[scope.id]) || scope.groups[0] || {id:'',label:scope.label,categoryIds:[]};
    const query = state.query.trim().toLowerCase();
    const quotas = isQuota ? settings() : null;
    const count = item => item.categoryIds.filter(id => visibility[id] !== false).length;
    const groupCount = item => isQuota ? `${item.categoryIds.length} 类` : `${count(item)} / ${item.categoryIds.length}`;
    const items = query ? directory.all.filter(item => item.key.includes(query)) : directory.groups.get(current) || [];
    const prefix = isQuota ? 'quota' : 'map';
    const adultMode = quotas?.adultPlacesMode || 'hidden';
    const adultLocked = adultMode === 'hidden';
    const configuredFor = id => isAdultPeerCategory(id,index) ? configuredAdultQuota(quotas,id,index) : configuredQuota(quotas,id,index);
    const baselineFor = id => isAdultPeerCategory(id,index) ? defaultAdultModeQuota(quotas,id,index) : sceneQuota(quotas,id,index);
    const quotaControl = item => {
      const streetLocked = isPeerQuotaLocked(item.id,index);
      const locked = streetLocked || (isAdultPeerCategory(item.id,index) && adultLocked);
      const shownVal = locked ? 0 : (quotaDrafts.has(item.id) ? quotaDrafts.get(item.id) : configuredFor(item.id));
      const edited = !locked && (quotas.peerQuotaScene === 'auto'
        ? quotaDrafts.has(item.id) || Object.hasOwn(quotas.peerPlaceQuotas,item.id)
        : Number(shownVal) !== baselineFor(item.id));
      if (streetLocked) return '<span class="lj-quota-off" title="街边随机抽取固定为 0，可手动指定地点">固定 0</span>';
      if (locked) return '<button type="button" class="lj-quota-off" data-place-go="expansion" title="成人场所已设为不出现，前往修改">去开启 →</button>';
      const adjust=(delta,label)=>`<button type="button" data-quota-step="${delta}" data-step-id="${esc(item.id)}" aria-label="${esc(item.label)}名额${label}">${delta>0?'＋':'−'}</button>`;
      return `<div class="lj-peer-quota-control">${adjust(-1,'减一')}<label class="${edited?'has-quota-edit':''}"><input type="number" min="0" max="20" step="1" inputmode="numeric" data-peer-place-quota="${esc(item.id)}" value="${esc(shownVal)}" aria-label="${esc(item.label)}附近名额"></label>${adjust(1,'加一')}</div>`;
    };
    const groupAllAdult = isQuota && !query && current.categoryIds.length && current.categoryIds.every(id=>isAdultPeerCategory(id,index));
    const quotaHeadingSub = groupAllAdult
      ? (adultLocked ? `${current.categoryIds.length} 类 · 成人场所已设为「不出现」` : adultMode === 'night_open' ? `${current.categoryIds.length} 类 · 18:00–05:00 按下列数字放开并提权（白天归 0）` : `${current.categoryIds.length} 类 · 全天按下列数字生效`)
      : `${current.categoryIds.length} 类 · 0＝不附带该类对象`;

    return `<div class="lj-map-point-tabs" aria-label="地点大类">${scopes.map(item => `<button type="button" data-cat-card="${prefix}" data-map-point-select-scope="${item.id}" aria-pressed="${item.id === scope.id}">${esc(item.label)}</button>`).join('')}</div>` +
      `<div class="lj-map-point-browser${query ? ' searching' : ''}"><nav class="lj-map-point-groups" aria-label="分类组" data-cat-scroll="${prefix}:groups"><span>选择分类</span>${scope.groups.map(item => `<button type="button" data-cat-card="${prefix}" data-map-point-select-group="${esc(item.id)}" aria-pressed="${item.id === current.id}"><span>${esc(item.label)}</span><small>${groupCount(item)}</small></button>`).join('')}</nav>` +
      `<div class="lj-map-point-content"><div class="lj-map-point-select"><label>分类组</label><select data-cat-card="${prefix}" data-map-point-group-select>${scope.groups.map(item => `<option value="${esc(item.id)}"${item.id === current.id ? ' selected' : ''}>${esc(item.label)}　${groupCount(item)}</option>`).join('')}</select></div>` +
      `<div class="lj-map-point-heading"><div><strong>${esc(query ? `“${state.query.trim()}”的匹配结果` : current.label)}</strong><small>${query ? `共 ${items.length} 类` : isQuota ? quotaHeadingSub : `已显示 ${count(current)} / ${current.categoryIds.length} 类`}</small></div>${query || !current.categoryIds.length ? '' : isQuota ? quotaGroupControls(current,quotas,esc,index) : `<div class="lj-map-point-actions">${mapPointButton('本组显示', `data-map-point-toggle-group="${esc(current.id)}" data-map-point-value="show"`)}${mapPointButton('本组隐藏', `data-map-point-toggle-group="${esc(current.id)}" data-map-point-value="hide"`)}</div>`}</div>` +
      `<div class="lj-map-point-results" data-cat-scroll="${prefix}:categories" tabindex="0"><div class="lj-map-point-grid">${items.length ? items.map(item => `<div class="lj-map-point-row"><span>${spatialBadgeImage(content.ownerDocument,index.byId.get(item.id)?.iconId)}${esc(item.label)}${isQuota && directory.parents.has(item.id) ? '<small>新建子类沿用上级名额，单独调整后分开计数</small>' : ''}${query ? `<small>${esc(item.path)}</small>` : ''}</span>${isQuota ? quotaControl(item) : `<button type="button" class="${optionClass(visibility[item.id] !== false)}" data-map-point-category="${esc(item.id)}" aria-label="在地图显示${esc(item.label)}" aria-pressed="${visibility[item.id] !== false}"></button>`}</div>`).join('') : '<p class="lj-map-point-empty">没有找到相应分类，换个关键词试试。</p>'}</div></div></div></div>`;
  }

  function mapIconCardHtml(value) {
    const visibility = mapPointVisibility(value);
    return `<details name="lj-place-setting" data-settings-card="map" ${cardOpen.map ? 'open' : ''}>` +
      `<summary data-place-category-mode="map">地图图标显隐<span class="lj-fold-badge" data-map-point-count>${esc(mapPointCount(visibility))}</span></summary>` +
      `<div class="lj-place-panel lj-map-point-settings" data-cat-panel="map">` +
      `<div class="lj-map-point-search"><input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" type="search" data-cat-card="map" data-map-point-search value="${esc(mapCard.query)}" placeholder="搜索要开关的地图点位分类">${mapPointButton('清空', `data-cat-card="map" data-clear-ready="true" data-map-point-clear-search${mapCard.query ? '' : ' hidden'}`)}<div class="lj-map-point-actions">${mapPointButton('全部显示', 'data-map-point-all="show"')}${mapPointButton('全部隐藏', 'data-map-point-all="hide"')}</div></div>` +
      `<div data-cat-browser="map">${renderCategoryBrowser('map', visibility)}</div><p class="lj-map-point-note">只改变地图上的图标显隐，词条与聊天注入不受影响。</p>` +
      `</div></details>`;
  }

  function quotaBadge(config) {
    const scene=peerScenes.find(([id])=>id===config.peerQuotaScene)?.[1] || config.peerQuotaProfiles.find(p=>p.id===config.peerQuotaScene)?.name;
    const edits=quotaDifferences(config,Object.fromEntries([...quotaDrafts].map(([id,value])=>
      [id,clampPlaceCount(value,20,configuredForId(config,id))])),liveTypeIndex());
    const count=Object.keys(edits).length;
    return (config.peerQuotaScene==='auto'?'自动随剧情':scene || '')+(count?' · 改 '+count:'');
  }

  function peerQuotaCardHtml(value) {
    const visibility = mapPointVisibility(value);
    const config = settings();
    const peerMode = config.peerSelectionMode;
    const badge=quotaBadge(config);
    const autoScene = config.peerQuotaScene === 'auto';
    const quotaHelp = autoScene
      ? '轻语义顺带选景，关闭或没选到时用日常街景。下方显示日常名额，手调值对每轮自动选景都生效。'
      : '数字是各分类的名额上限，填 0 就不出现。内置剧情预设让同一大类、中类共用名额，优先选符合场景的常见场所。';
    return `<details name="lj-place-setting" class="lj-quota-group" data-settings-card="quotas" ${cardOpen.quotas ? 'open' : ''}>` +
      `<summary data-place-category-mode="introductions">分类名额与场景<span class="lj-fold-badge" data-quota-badge title="${esc(badge)}">${esc(badge)}</span></summary>` +
      `<div class="lj-place-panel lj-map-point-settings lj-peer-quota-mode" data-cat-panel="quotas">` + quotaSceneControls(config,esc) +
      `<div class="lj-map-point-search"><label class="lj-quota-mode-inline">抽取方式<select data-settings-common="peerSelectionMode"><option value="fixed" ${peerMode !== 'redraw' ? 'selected' : ''}>固定名单</option><option value="redraw" ${peerMode === 'redraw' ? 'selected' : ''}>每轮重新抽</option></select></label><input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" type="search" data-cat-card="quotas" data-quota-card-search value="${esc(quotaCard.query)}" placeholder="搜索要调整名额的地点分类">${mapPointButton('清空', `data-cat-card="quotas" data-clear-ready="true" data-map-point-clear-search${quotaCard.query ? '' : ' hidden'}`)}</div>` +
      `<div data-cat-browser="quotas">${renderCategoryBrowser('quotas', visibility)}</div>` +
      `<p class="lj-map-point-note">${quotaHelp} 收藏优先。铜色点表示手动调整。</p>` +
      `</div></details>`;
  }

  function rememberBrowserScrolls() {
    content.querySelectorAll('[data-cat-scroll]').forEach(node => {
      const [prefix, part] = node.dataset.catScroll.split(':');
      (prefix === 'quota' ? quotaCard : mapCard).scrolls[part] = node.scrollTop;
    });
  }

  function restoreBrowserScrolls() {
    content.querySelectorAll('[data-cat-scroll]').forEach(node => {
      const [prefix, part] = node.dataset.catScroll.split(':');
      node.scrollTop = (prefix === 'quota' ? quotaCard : mapCard).scrolls[part] || 0;
    });
  }

  function refreshCategoryPanel(prefix, keepCategoryScroll = false) {
    rememberBrowserScrolls();
    const isQuota = prefix === 'quotas' || prefix === 'quota';
    const state = isQuota ? quotaCard : mapCard;
    if (!keepCategoryScroll) state.scrolls.categories = 0;
    const visibility = mapPointVisibility(store.read().extensionUi?.mapPointVisibility);
    const hostKey = isQuota ? 'quotas' : 'map';
    const browserHost = content.querySelector(`[data-cat-browser="${hostKey}"]`);
    if (browserHost) browserHost.innerHTML = renderCategoryBrowser(isQuota ? 'quotas' : 'map', visibility);
    const panel = content.querySelector(`[data-cat-panel="${hostKey}"]`);
    if (panel) {
      const inp = panel.querySelector('input[type="search"]');
      if (inp && inp.value !== state.query) inp.value = state.query;
      const clr = panel.querySelector('[data-map-point-clear-search]');
      if (clr) clr.hidden = !state.query;
    }
    restoreBrowserScrolls();
  }

  function readingHtml() {
    const text = select('textScript', reading.textScript, [['simplified', '简体界面 · 原文输出'], ['traditional', '繁體中文（港台）']], 'reading');
    const history = `<input${desktop ? '' : ' class="input grow"'} type="number" min="0" max="${maxHistoryDepth}" step="1" data-settings-reading="historyDepth" value="${esc(reading.historyDepth)}" aria-label="回看 AI 回复层数">`;
    const boundaries = [['start', '开始'], ['end', '结束']].map(([key, label]) => `<label>${label}<input${desktop ? '' : ' class="input"'} type="text" data-settings-boundary="${key}" value="${esc(reading.currentUserBoundary[key])}" aria-label="本轮输入${label}标签"></label>`).join('');
    // LJ-QUEUE-1.4-READING: share the reading rules across the three layouts.
    const historyHelp = '本地脚本最多往前看这么多条 AI 回复，填 0 就不回看。找到有效状态栏就按最近一栏判断，跳过更早的无标签正文。日期可从更早的有效栏补齐。范围内全无有效栏时才读正文。';
    const boundaryHelp = '本地脚本和轻语义读你这轮输入时，取最后一对完整标签之间的文字。留空或没找到完整的一对，就读整条输入中未被排除的部分。';
    const channelHelp = '优先标签填状态栏名称，排除标签填想略过的片段，如弹幕。本地脚本按各通道排除，两种语义 AI 合用四个通道的排除标签。三者都会自动略过思考和 MVU 变量更新块。';
    const channels = CHANNELS.map(([key, name]) => `<section class="${desktop ? 'set12-channel' : mobile ? 'mobile-reading-channel' : 'settings-channel lj-settings-channel'} lj-channel-setting-card" data-layer="${key}" id="lj-channel-${key}">${desktop ? `<h4><i class="lj-layer-chip" data-layer="${key}">${esc(LAYER_SHORT[key] || key)}</i>${esc(name)}</h4>` : `<b><i class="lj-layer-chip" data-layer="${key}">${esc(LAYER_SHORT[key] || key)}</i>${esc(name)}</b>`}${[['priority', '优先'], ['excluded', '排除']].map(([kind, label]) => `<label><span class="lj-setting-tag-label"><span class="lj-tag-role ${kind === 'priority' ? 'is-prio' : 'is-excl'}">${label}</span>标签</span><input${desktop ? '' : ' class="input"'} type="text" data-settings-channel="${key}" data-tag-kind="${kind}" value="${esc(reading.channelTags[key][kind].join('、'))}" aria-label="${name}${label}标签"></label>`).join('')}</section>`).join('');
    if (desktop) {
      return group('文字与读取范围', '',
        row('界面与新输出文字', text) +
        row('回看 AI 回复层数', history, historyHelp) +
        row('本轮用户输入边界', `<div class="set12-boundary">${boundaries}</div>`, boundaryHelp)) +
        group('四条读取通道', '多标签用顿号或逗号分隔', `<div class="set12-copy"><p>${channelHelp}</p></div><div class="set12-channelgrid">${channels}</div>`);
    }
    const options = mobile
      ? `<div class="set-row"><div class="mobile-reading-options"><label>正文文字${text}</label><label>回看层数${history}</label></div><p>${historyHelp}</p></div>`
      : row('界面与新输出文字', text) + row('回看 AI 回复层数', history, historyHelp);
    return group('读取设置', '', options +
      `<div class="set-row"><div class="set-label"><b>本轮用户输入边界</b></div><p>${boundaryHelp}</p><div class="${mobile ? 'mobile-reading-boundary' : 'set-control lj-settings-boundary'}">${boundaries}</div></div>` +
      `<div class="set-row" id="settingsChannels"><div class="set-label"><b>四条读取通道</b></div><p>${channelHelp}多个标签用顿号或逗号分隔。</p>${channels}</div>`, 'settings-reading');
  }

  function slotLabel(item,index) {
    return item.displayName || '常用'+(index+1);
  }

  function refreshBoundSlots(){
    const slots=favorites;
    slots.forEach(async (item,index)=>{
      const id=item.entityId;
      if(!id || catalog.get(id))return;
      const target=await catalog.resolve(id).catch(()=>null);
      if(favorites!==slots || tab!=='favorites' || slots[index].entityId!==id)return;
      const input=content.querySelector('[data-favorite-index="'+index+'"][data-favorite-field="name"]');
      if(!input)return;
      if(!target){favoriteHint(index,'暂不可用');return;}
      Object.assign(item,{entityId:target.id,name:target.name,regionCode:target.regionCode || item.regionCode});
      input.value=item.name;
      favoriteHint(index,'✓ 已绑定',true);
      syncFavoritePreview(index);
    });
  }

  function syncFavoritePreview(index) {
    const item=favorites[index];
    const caption=content.querySelector(`[data-slot-place="${index}"]`);
    caption.textContent=item.name || '未选地点';
    const slot=content.querySelector(`[data-slot-preview="${index}"]`);
    slot.textContent=slotLabel(item,index);
    slot.classList.toggle('is-bound',Boolean(item.entityId));
    content.querySelector('[data-slot-counter]').textContent=`已绑定 ${favorites.filter(x=>x.entityId).length} / 4`;
  }

  function closeSlotPicker() {
    favoritePicker.close();
    const open = content.querySelector('[data-slot-pick][aria-expanded="true"]');
    if (!open) return;
    open.setAttribute('aria-expanded','false');
    open.textContent='选地点';
    document.getElementById(open.getAttribute('aria-controls')).hidden=true;
  }

  function favoritesHtml() {
    const preview=favorites.map((item,i)=>`<span class="${item.entityId?'is-bound':''}" data-slot-preview="${i}">${esc(slotLabel(item,i))}</span>`).join('');
    const rows = favorites.map((item, index) => {
      const name = `<input type="text" maxlength="8" placeholder="8 字内简称" data-favorite-index="${index}" data-favorite-field="displayName" value="${esc(item.displayName)}" aria-label="常用地点${index + 1}自定义名">`;
      const place = `<input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" type="text" placeholder="搜索已有地点全名" role="combobox" aria-haspopup="listbox" aria-autocomplete="list" aria-expanded="false" data-favorite-index="${index}" data-favorite-field="name" value="${esc(item.name)}" aria-label="常用地点${index + 1}地点全名">`;
      const statusBadge = `<span class="lj-fav-slot-hint ${item.entityId ? 'is-ok' : ''}" id="lj-favorite-hint-${index}">${item.entityId ? '✓ 已绑定' : item.name?'待选地点':'未选点'}</span>`;
      return `<div class="lj-slot-row">
        <span class="lj-fav-num">${index+1}</span>${name}<span data-slot-place="${index}">${esc(item.name || '未选地点')}</span>${statusBadge}
        <div class="lj-slot-actions"><button type="button" class="lj-button" data-slot-pick="${index}" aria-controls="lj-slot-picker-${index}" aria-expanded="false">选地点</button>${button('favorite-current','用当前点',false,`data-index="${index}"`)}${button('favorite-clear','清空',false,`data-clear-ready="${favoriteHasValue(item)}" data-index="${index}"`)}</div>
        <div class="lj-slot-search" id="lj-slot-picker-${index}" hidden>${place}</div>
      </div>`;
    }).join('');
    return `<details name="lj-place-setting" data-settings-card="slots" ${cardOpen.slots?'open':''}><summary>地图四个常用槽<span class="lj-fold-badge" data-slot-counter>已绑定 ${favorites.filter(x=>x.entityId).length} / 4</span></summary>
      <div class="lj-place-panel lj-slot-panel"><div class="lj-slot-preview">${preview}</div><p>地图贴边常用槽与地区页的 ★ 收藏独立。也可在地图上直接点空槽存入。</p>${rows}</div></details>`;
  }

  function readDraftExpansionSettings(commitDom = false) {
    const base = settings();
    const card = content.querySelector('.lj-expansion-card');
    if (!card) return base;
    const rawExp = { ...base.placeExpansion };
    let adultMode = base.adultPlacesMode;
    card.querySelectorAll('[data-place-expansion]').forEach(node => {
      const k = node.dataset.placeExpansion;
      if (k === 'adultPlacesMode') {
        adultMode = ['preset', 'night_open'].includes(node.value) ? node.value : 'hidden';
      } else if (k === 'includeAdultPlaces') {
        adultMode = node.checked ? (adultMode === 'hidden' ? 'night_open' : adultMode) : 'hidden';
      } else if (node.type === 'checkbox') {
        rawExp[k] = node.checked;
      } else if (node.type === 'number') {
        if (node.value !== '' || commitDom) rawExp[k] = clampPlaceCount(node.value, expansionCountLimits[k] ?? 60, rawExp[k]);
      } else {
        rawExp[k] = node.value;
      }
    });
    const normalizedExp = normalizePlaceExpansion(rawExp);
    if (commitDom) {
      card.querySelectorAll('input[type="number"][data-place-expansion]').forEach(node => {
        const k = node.dataset.placeExpansion;
        if (k in normalizedExp) {
          const nextVal = String(normalizedExp[k]);
          if (node.value !== nextVal) node.value = nextVal;
        }
      });
    }
    const next = { ...base, adultPlacesMode: adultMode, placeExpansion: normalizedExp };
    syncExpansionCardDom(card, next);
    return next;
  }

  const renderedQuickviews = new WeakMap();
  function paintExpansionQuickview(effectiveSettings = readDraftExpansionSettings()) {
    const host = content.querySelector('[data-expansion-quickview]');
    if (!host) return;
    const markup = renderExpansionQuickviewInner(effectiveSettings, expansionPreview);
    if (renderedQuickviews.get(host) === markup) return;
    renderedQuickviews.set(host, markup);
    const previous = host.querySelector('.lj-expand-quick-body');
    const previousTop = previous?.scrollTop || 0;
    const previousStats = host.querySelector('.lj-expand-quick-pill')?.textContent;
    const focused = host.contains(document.activeElement) ? document.activeElement.dataset : null;
    host.innerHTML = markup;
    const next = host.querySelector('.lj-expand-quick-body');
    const sameSection = previous?.dataset.quickSection === next.dataset.quickSection;
    if (sameSection) next.scrollTop = previousTop;
    if (focused?.expandQuickSource) host.querySelector(`[data-expand-quick-source="${focused.expandQuickSource}"]`)?.focus({preventScroll:true});
    if (focused?.expandQuickScope) host.querySelector(`[data-expand-quick-scope="${focused.expandQuickScope}"]`)?.focus({preventScroll:true});
    if (focused?.expandQuickFold != null) host.querySelector('[data-expand-quick-fold]')?.focus({preventScroll:true});
    syncExpansionCardDom(content.querySelector('.lj-expansion-card'), effectiveSettings);
    if (expansionPreview.lastField && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const stats = host.querySelector('.lj-expand-quick-pill');
      if (stats.textContent !== previousStats) stats.animate([{backgroundColor:'var(--soft)'},{backgroundColor:'transparent'}],{duration:900});
      const oldLines = new Set(Array.from(previous?.children || [],node=>node.textContent));
      const changed = Array.from(next.children).filter(line=>line.textContent && !oldLines.has(line.textContent));
      if (sameSection && changed.length) {
        for (const line of changed) line.animate([{backgroundColor:'var(--soft)'},{backgroundColor:'transparent'}],{duration:900});
      } else if (!sameSection || previous.textContent!==next.textContent) {
        next.animate([{boxShadow:'inset 3px 0 var(--accent)'},{boxShadow:'inset 3px 0 transparent'}],{duration:600});
      }
    }
  }

  function scheduleLiveExpansionPreview(effectiveSettings = readDraftExpansionSettings(), delayMs = 0) {
    clearTimeout(expansionPreviewTimer);
    if (expansionPreview.sourceMode === 'sample' || typeof session?.preview !== 'function') {
      paintExpansionQuickview(effectiveSettings);
      return;
    }
    const ticket = ++expansionPreviewTicket;
    expansionPreview.liveBusy = true;
    if (!expansionPreview.liveChecked) paintExpansionQuickview(effectiveSettings);
    expansionPreviewTimer = setTimeout(async () => {
      try {
        const res = await session.preview(pendingExpansionDraft || expansionDirtyEmpty ? effectiveSettings : undefined, { silent: true });
        if (ticket !== expansionPreviewTicket) return;
        const living = res?.diagnostics?.livingAreaExpansion || null;
        expansionPreview.liveLiving = living?.directPlaceIds?.length ? living : null;
        expansionPreview.liveSourceLabel = res?.diagnostics?.previewInput === 'draft' ? '输入框草稿' : '聊天记录';
      } catch {
        if (ticket !== expansionPreviewTicket) return;
        expansionPreview.liveLiving = null;
      } finally {
        if (ticket === expansionPreviewTicket) {
          expansionPreview.liveBusy = false;
          expansionPreview.liveChecked = true;
          paintExpansionQuickview(readDraftExpansionSettings());
        }
      }
    }, delayMs);
  }

  function extractExpansionPatch(draft) {
    return { adultPlacesMode: draft.adultPlacesMode, placeExpansion: draft.placeExpansion };
  }

  function flushExpansionCommit(commitDom = true, forceRead = false) {
    const hadPending = Boolean(expansionCommitTimer || pendingExpansionDraft || expansionDirtyEmpty || forceRead);
    clearTimeout(expansionCommitTimer);
    expansionCommitTimer = null;
    expansionDirtyEmpty = false;
    if (hadPending && content.querySelector('.lj-expansion-card')) {
      pendingExpansionDraft = extractExpansionPatch(readDraftExpansionSettings(commitDom));
    }
    if (writingExpansionPromise) return writingExpansionPromise;
    if (!pendingExpansionDraft) return Promise.resolve();
    writingExpansionPromise = (async () => {
      try {
        while (pendingExpansionDraft) {
          const patch = pendingExpansionDraft;
          pendingExpansionDraft = null;
          const current = settings();
          const prevAdult = current.adultPlacesMode;
          const next = { ...current, adultPlacesMode: patch.adultPlacesMode, placeExpansion: patch.placeExpansion };
          await session.runtime.saveSettings(next);
          await session.refresh();
          if (patch.adultPlacesMode !== prevAdult) refreshCategoryPanel('quotas', true);
          if (cardOpen.expansion) {
            if (expansionPreview.sourceMode !== 'sample' && typeof session?.preview === 'function') {
              clearTimeout(expansionPreviewTimer);
              const ticket = ++expansionPreviewTicket;
              const res = await session.preview(undefined, { silent: true });
              if (ticket === expansionPreviewTicket && !pendingExpansionDraft) {
                const living = res?.diagnostics?.livingAreaExpansion || null;
                expansionPreview.liveLiving = living?.directPlaceIds?.length ? living : null;
                expansionPreview.liveSourceLabel = res?.diagnostics?.previewInput === 'draft' ? '输入框草稿' : '聊天记录';
                expansionPreview.liveChecked = true;
                expansionPreview.liveBusy = false;
                paintExpansionQuickview(readDraftExpansionSettings());
              }
            } else if (!pendingExpansionDraft) {
              paintExpansionQuickview(readDraftExpansionSettings());
            }
          }
        }
      } catch (error) {
        message(error.message || String(error), 'error');
      } finally {
        writingExpansionPromise = null;
      }
    })();
    return writingExpansionPromise;
  }

  function scheduleExpansionCommit(delayMs = 420) {
    clearTimeout(expansionCommitTimer);
    expansionCommitTimer = null;
    expansionDirtyEmpty = false;
    pendingExpansionDraft = extractExpansionPatch(readDraftExpansionSettings(false));
    if (delayMs <= 0) {
      void flushExpansionCommit(true, true);
      return;
    }
    expansionCommitTimer = setTimeout(() => { void flushExpansionCommit(true, true); }, delayMs);
  }

  async function flushPendingLiveInputs() {
    quotaActions?.flush?.();
    if (writingQuotaPromise) await writingQuotaPromise;
    await flushExpansionCommit(true, false);
  }

  function placesHtml() {
    const rawVis = store.read().extensionUi?.mapPointVisibility;
    return '<div class="lj-place-board">' + placeExpansionCard(settings(),row,cardOpen.expansion,expansionPreview) + peerQuotaCardHtml(rawVis) + favoritesHtml() + mapIconCardHtml(rawVis) + '</div>';
  }

  const birdPreferences = ui.bridge.interfacePreferences;
  const birdScale = () => birdPreferences?.getBirdScale?.() ?? normalizeBirdScale(store.read().extensionUi?.birdScale);
  function syncBirdScale(scale = birdScale()) {
    const slider = content.querySelector('[data-bird-scale]');
    if (!slider) return;
    slider.value = scale;
    const formatted = scale.toFixed(1) + '×';
    slider.setAttribute('aria-valuetext', formatted);
    content.querySelector('[data-bird-scale-value]').value = formatted;
    content.querySelectorAll('[data-bird-scale-preset]').forEach(button => {
      button.setAttribute('aria-pressed', String(Number(button.dataset.birdScalePreset) === scale));
    });
  }
  async function saveBirdScale(raw) {
    const scale = normalizeBirdScale(raw);
    syncBirdScale(scale);
    try {
      if (birdPreferences?.setBirdScale) await birdPreferences.setBirdScale(scale, store);
      else await store.update(draft => { (draft.extensionUi ||= {}).birdScale = scale; }, {changed:'birdScale'});
    } catch (error) {
      syncBirdScale();
      message(error.message, 'error');
    }
  }
  function birdSizeControls() {
    const scale = birdScale(), formatted = scale.toFixed(1) + '×';
    const presets = [1, 1.4, 2].map(value => button('bird-scale-preset', value.toFixed(1) + (value === 1 ? '× 默认' : '×'), false,
      `data-bird-scale-preset="${value}" aria-pressed="${value === scale}"`)).join('');
    return `<div class="lj-bird-scale-controls"><label><input aria-label="悬浮小山雀大小" aria-valuetext="${formatted}" type="range" data-bird-scale min="1" max="3" step="0.1" value="${scale}"><output data-bird-scale-value>${formatted}</output></label><div class="lj-bird-scale-presets">${presets}</div></div>`;
  }
  function backupHtml() {
    const state = store.read(), overrides = ui.engine.normalizeTextOverrides(state.livingJapanTextOverrides);
    const curSettings = settings();
    const customWrappersCount = Object.keys(curSettings.wrappers || {}).length + (Array.isArray(curSettings.wrapperProfiles) ? curSettings.wrapperProfiles.length : 0);
    const library = state.materialLibrary || {};
    const materialCount = [['categories', '分类'], ['regions', '地域'], ['fragments', '片段'], ['places', '地点'], ['bindings', '挂接']].map(([key, label]) => `${Object.keys(library[key] || {}).length} ${label}`).join(' · ');
    const placeEdits = state.placeEdits || {};
    const exclusiveCount = Object.values(state.placeExclusiveEntries || {}).reduce((sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0), 0);
    const approxBytes = (() => { try { return new TextEncoder().encode(JSON.stringify(state)).length; } catch { return 0; } })();
    const sizeHint = approxBytes > 0 ? `（约 ${Math.max(1, Math.ceil(approxBytes / 1024))} KB 独立小 JSON，不夹杂原厂数兆底表）` : '（独立轻量小 JSON，不夹杂原厂数兆底表）';
    const backupNote = `包含个人外围提示词${customWrappersCount ? `（含 ${customWrappersCount} 项自定义／改写档位）` : ''}、常用与读取设置、自建点位（${Object.keys(placeEdits.created || {}).length} 处）、点位覆写（${Object.keys(placeEdits.overrides || {}).length} 处）、专属条件词条（${exclusiveCount} 条）、正文修改稿（${Object.keys(overrides.records).length} 段）与个人词条挂接（${materialCount}）${sizeHint}。`;
    const file = '<input type="file" accept="application/json,.json" data-settings-file hidden>';
    const download = backupDownload ? `<a class="lj-update-link" data-settings-backup-download href="${esc(backupDownload.url)}" download="${esc(backupDownload.filename)}">保存备份文件</a>` : '';
    const exportControls = button('export', '导出个人配置与点位') + download;
    const updateButtons = button('check-update', '检查程序更新') + button('update', '更新并刷新', true, !updateResult?.available ? 'disabled' : '');
    function backupRow(label, note, controls, guide = false) {
      return `<div class="lj-backup-row"><div class="lj-backup-copy"><strong>${esc(label)}</strong>${note}</div><div class="lj-backup-actions${guide ? ' lj-backup-guide' : ''}">${controls}</div></div>`;
    }
    const programRow = backupRow('程序框架', '<p data-program-update-note role="status"></p>', updateButtons);
    const packageRow = ui.bridge.packages ? backupRow('地区资料',
      '<p data-package-update-note role="status"></p><p data-update-summary></p><p data-update-notice></p>',
      button('check-pack-updates', '检查资料更新') + button('region-packs', '地区资料包') + button('update-log', '更新记录')) : '';
    const chapterSelect = (chapters, attribute, label) => `<select ${attribute} aria-label="${label}">${chapters.map(({ id, label }) => `<option value="${esc(id)}">${esc(label)}</option>`).join('')}</select>`;
    const workflowControls = chapterSelect(WORKFLOW_CHAPTER_OPTIONS, 'data-workflow-chapter', '选择流程章节') + button('workflow-chapter', '看这一章') + button('workflow-all', '从头看完整流程', true);
    const pageGuideControls = chapterSelect(GUIDE_CHAPTERS, 'data-page-guide-chapter', '选择页面讲解') + button('guide-page', '讲解这一页') + button('guide-all', '顺读全部页面讲解');
    const guideRows = backupRow('完整流程演示', '<p>选一章直接练习，章内可跳到小节。示例里的保存只在练习时有效。</p>', workflowControls, true) +
      backupRow('页面讲解 · 查按钮用途', '<p>选一个页面，再按按钮名称查用途。讲解会指出它在界面上的位置。</p>', pageGuideControls, true);
    const backup = backupRow(desktop ? '个人配置与自建点位 JSON' : '个人配置与自建点位', `<p>${esc(backupNote)}</p>`, exportControls + button('import', '导入个人 JSON') + file);
    const orphanList = `<ul>${Object.entries(overrides.orphans).map(([key, item]) => {
      const title = String(item.retiredMaterial?.title || '').trim();
      return `<li>${esc(title || item.packageId || key)} · ${esc(key)}</li>`;
    }).join('')}</ul>`;
    if (desktop) {
      return group('用户资料备份', `${Object.keys(overrides.records).length} 段修改稿`, backup) +
        group('扩展与资料包更新', '保留个人保存', programRow + packageRow) +
        group('分章教程复看', '', guideRows) +
        (Object.keys(overrides.orphans).length ? group('未对应旧稿', '仍在备份中保留', `<div class="set12-guide">${orphanList}</div>`) : '');
    }
    return group('资料与管理', '', backup +
      programRow + packageRow + guideRows + (Object.keys(overrides.orphans).length ? `<div class="set-row"><div class="set-label"><b>未对应旧稿</b></div><p>仍在备份中保留。</p>${orphanList}</div>` : ''), 'settings-backup');
  }

  function patchUpdateStatus() {
    const header = document.getElementById(desktop ? 'set12Headnote' : 'lj-settings-status');
    if (header) {
      if (packUpdates.available || updateResult?.available) {
        if (!header.querySelector('[data-settings-action="open-update-section"]')) {
          header.innerHTML = '<button type="button" class="lj-update-pill" data-settings-action="open-update-section">✦ 发现可用更新 · 点击查看</button>';
        }
        const pill = header.querySelector('[data-settings-action="open-update-section"]');
        pill.dataset.updateTrack = updateResult?.available ? (packUpdates.available ? 'both' : 'program') : 'packs';
        header.hidden = false;
      } else {
        header.textContent = status || '';
        header.hidden = !status;
      }
    }
    for (const [type, selector, available] of [['program','[data-program-update-note]',updateResult?.available], ['packs','[data-package-update-note]',packUpdates.available]]) {
      const row = content.querySelector(selector)?.closest('.lj-backup-row');
      if (row) row.dataset.updateTrack = available ? type : 'none';
    }
    const put = (selector, text) => { const node = content.querySelector(selector); if (node) node.textContent = text; };
    const programNote = updateResult?.reloadRequired ? '程序已更新，正在刷新酒馆页面…' : updateResult?.updating ? '正在更新…' : updateResult?.checking ? '正在检查程序更新…' : updateResult?.error ? '程序更新检查未完成，请重试。' : updateResult?.supported === false ? '当前安装不支持内部更新，请用原安装方式更新程序。' : updateResult?.available ? '有可用程序更新' : updateResult?.supported ? '程序已是最新版本' : '通过酒馆检查程序更新';
    const programVersion = updateVersion(updateResult?.version);
    put('[data-program-update-note]', programNote + (programVersion ? ` · 当前版本 ${programVersion}` : ''));
    const programCheck = content.querySelector('[data-settings-action="check-update"]'), programInstall = content.querySelector('[data-settings-action="update"]');
    if (programCheck) programCheck.disabled = Boolean(updateResult?.checking || updateResult?.updating || updateResult?.reloadRequired);
    if (programInstall) {
      programInstall.disabled = !updateResult?.available || Boolean(updateResult?.updating);
      programInstall.textContent = updateResult?.updating ? '正在更新…' : '更新并刷新';
    }
    const parts = packUpdates.items || [];
    const packNote = packUpdates.checking ? '正在检查资料更新…' : packUpdates.error ? '资料更新检查未完成，请重试。' : packUpdates.available ? parts.map(item => `${item.name || '地区资料'} · ${updateVersion(item.version) ? `版本 ${updateVersion(item.version)} · ` : ''}本次下载 ${updateBytes(item.downloadBytes)}`).join('；') : packUpdates.checkedAt ? '已安装资料已是最新版本' : '检查已安装地区资料的更新';
    put('[data-package-update-note]', packNote);
    const packageCheck = content.querySelector('[data-settings-action="check-pack-updates"]'); if (packageCheck) packageCheck.disabled = Boolean(packUpdates.checking);
    put('[data-update-summary]', updateText(packUpdates.changelog?.[0]?.summary));
    put('[data-update-notice]', updateText(packUpdates.notice));
  }

  function closeUpdateLog() {
    if (!updateLog) return;
    updateLog.close?.(); updateLog.remove(); updateLog = null; logFocus?.focus?.();
  }

  function openUpdateLog() {
    closeUpdateLog(); logFocus = document.activeElement;
    const dialog = document.createElement('dialog'); updateLog = dialog;
    dialog.className = 'lj-dialog lj-update-log'; dialog.setAttribute('aria-labelledby', 'lj-update-log-heading');
    dialog.setAttribute('closedby', 'any');
    const records = packUpdates.changelog || [];
    const note = packUpdates.notice ? `<section><h4>作者通知</h4><p>${esc(updateText(packUpdates.notice))}</p></section>` : '';
    dialog.innerHTML = `<header><h3 id="lj-update-log-heading">更新记录</h3><button type="button" class="lj-button" data-update-log-close aria-label="关闭更新记录">关闭</button></header><div class="lj-update-log-body">${note}${records.length ? records.map(record => `<article><h4>${esc(updateVersion(record.version) ? `版本 ${updateVersion(record.version)}` : '资料更新')}</h4><p>${esc(updateText(record.summary))}</p>${record.details ? `<details><summary>完整说明</summary><p>${esc(updateText(record.details))}</p></details>` : ''}</article>`).join('') : '<p>暂无更新记录</p>'}</div>`;
    dialog.addEventListener('click', event => {
      if (event.target.closest('[data-update-log-close]')) { closeUpdateLog(); return; }
      if (event.target === dialog && (event.clientX || event.clientY)) {
        const r = dialog.getBoundingClientRect();
        if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) closeUpdateLog();
      }
    });
    dialog.addEventListener('cancel', event => { event.preventDefault(); closeUpdateLog(); });
    dialog.addEventListener('close', () => { if (updateLog === dialog) closeUpdateLog(); });
    document.body.append(dialog); dialog.showModal(); dialog.querySelector('[data-update-log-close]')?.focus();
  }

  function openTab(value, channel) {
    quotaActions?.flush?.();
    void flushExpansionCommit(true, false);
    rememberScroll();
    if (value==='slots' || value==='expansion') {
      for (const key of Object.keys(cardOpen)) cardOpen[key]=key===value;
      value='favorites';
    }
    const nextTab = value === 'places' ? 'favorites' : value;
    if (tab === 'api' && nextTab !== 'api' && subApiModelDropdownOpen) hideModelMenu();
    const leavingDirtyWrapper = tab === 'common' && nextTab !== 'common' && wrapperDirty;
    tab = nextTab;
    if (!TABS.some(([id]) => id === tab)) tab = 'common';
    render(true);
    if (leavingDirtyWrapper) ui.notify('外围提示词有未保存修改，已保留草稿，点底部「保存修改」生效');
    if (channel) document.getElementById(`lj-channel-${channel}`)?.scrollIntoView({ block: 'nearest' });
  }

  function openUpdateSection() {
    openTab('backup');
    const target = content.querySelector(updateResult?.available ? '[data-settings-action="update"]' : '[data-settings-action="region-packs"]');
    target?.closest('.lj-backup-row')?.scrollIntoView({block:'center'});
    target?.focus({preventScroll:true});
  }

  const heading = document.getElementById('set12Headnote');
  const headingClick = event => { if (event.target.closest('[data-settings-action="open-update-section"]')) openUpdateSection(); };
  heading?.addEventListener('click', headingClick);

  function render(force = false) {
    if (!force && content.contains(document.activeElement) && (hasUnsaved() || openSubApiDrawerId)) return;
    favoritePicker.close();
    rememberBrowserScrolls();
    initDrafts();
    tabs.innerHTML = TABS.map(([id, label]) => `<button type="button" data-lj-settings-tab="${id}" class="${tab === id ? 'on' : ''}" aria-pressed="${tab === id}">${label}</button>`).join('');
    content.dataset.settingsPage = tab;
    const page = {common: commonHtml, reading: readingHtml, favorites: placesHtml, api: apiHtml, backup: backupHtml}[tab]();
    if (desktop) {
      content.innerHTML = `<div class="set12-scroll"><p class="lj-status ${tone}" role="status" id="lj-settings-status"${status ? '' : ' hidden'}>${esc(status)}</p>${page}</div><footer class="lj-settings-float-savebar" id="ljSettingsSaveBar" hidden></footer>`;
    } else {
      content.innerHTML = `<div class="settings-status ${tone}" role="status" id="lj-settings-status"${status ? '' : ' hidden'}>${esc(status)}</div>${page}`;
    }
    if (tab==='common') showInjectionState(settings().masterEnabled!==false);
    if(tab==='favorites')refreshBoundSlots();
    if (wrapperDraft) bindHeightSession(content,wrapperDraft);
    syncSaveBar();
    scroller().scrollTop = scrolls[tab] || 0;
    restoreBrowserScrolls();
    if (subApiModelDropdownOpen) showModelMenu();
    if (busy) content.querySelectorAll('button,select,input').forEach(node => {
      if (!node.hasAttribute('data-quota-field')) node.disabled = true;
    });
    for (const input of content.querySelectorAll('[data-quota-field]')) {
      const field=input.dataset.quotaField;
      const intended=pendingQuotaFields.get(field) ?? writingQuotaFields?.get(field);
      if (intended !== undefined) input.value=intended;
    }
    patchUpdateStatus();
    if (tab === 'favorites' && cardOpen.expansion && expansionPreview.sourceMode !== 'sample' && !expansionPreview.liveChecked) {
      scheduleLiveExpansionPreview(settings(), 0);
    }
  }

  function message(text, type = '') {
    status = text; tone = type;
    const target = document.getElementById('lj-settings-status');
    if (target) { target.textContent = text; target.className = `${desktop ? 'lj-status' : 'settings-status'} ${type}`; target.hidden = !text; }
    if (text) ui.notify(text, type);
  }

  function clearBackupDownload() {
    if (!backupDownload) return;
    URL.revokeObjectURL(backupDownload.url);
    backupDownload = null;
  }

  async function saving(operation, success) {
    if (busy) return false;
    await flushPendingLiveInputs();
    if (busy) return false;
    rememberScroll();
    const beforeScroll = scroller().scrollTop;
    const oldFocus = document.activeElement;
    const attrs = content.contains(oldFocus) ? [...oldFocus.attributes].filter(a=>a.name.startsWith('data-')) : [];
    const focusSelector = attrs.length && oldFocus.tagName + attrs.map(a=>'['+a.name+'="'+CSS.escape(a.value)+'"]').join('');
    const retainedValue = oldFocus.hasAttribute('data-quota-group') ? oldFocus.value : null;
    busy = true;
    expansionPreview.liveChecked = false;
    syncSaveBar();
    let persisted = false;
    try { await operation(); persisted = true; await session.refresh(); message(success, 'success'); return true; }
    catch (error) {
      const detail = error.message || String(error);
      message(persisted ? `${success}；刷新显示失败：${detail}` : detail, 'error');
      return persisted;
    }
    finally {
      busy = false;
      const restoreFocus = oldFocus === document.activeElement || document.activeElement === document.body;
      render(true);
      scroller().scrollTop = beforeScroll;
      if (focusSelector && restoreFocus) {
        const field = content.querySelector(focusSelector);
        if (field && retainedValue!==null) field.value=retainedValue;
        field?.focus({preventScroll:true});
      }
      if (pendingQuotaFields.size) queueMicrotask(flushQuotaFields);
    }
  }

  // LJ-R28-QUOTA-LAST-CHOICE: keep at most the last input for each live quota field while the store is writing.
  function changeQuotaField(field,value) {
    pendingQuotaFields.set(field,value);
    void flushQuotaFields();
  }
  const configuredForId = (current, id) => isAdultPeerCategory(id,liveTypeIndex()) ? configuredAdultQuota(current,id,liveTypeIndex()) : configuredQuota(current,id,liveTypeIndex());
  const baselineForId = (current, id) => isAdultPeerCategory(id,liveTypeIndex()) ? defaultAdultModeQuota(current,id,liveTypeIndex()) : sceneQuota(current,id,liveTypeIndex());

  async function flushQuotaFields() {
    if (busy || !pendingQuotaFields.size) return;
    const fields=new Map(pendingQuotaFields);
    pendingQuotaFields.clear();
    writingQuotaFields=fields;
    const uniformOnly = fields.size === 1 && fields.has('peerUniformQuota');
    if (uniformOnly) {
      const task = (async () => {
        try {
          const current = settings();
          current.peerUniformQuota = fields.get('peerUniformQuota');
          await session.runtime.saveSettings(current);
          await session.refresh();
          refreshCategoryPanel('quotas', true);
          if (cardOpen.expansion) scheduleLiveExpansionPreview(readDraftExpansionSettings(), 0);
        } catch (error) {
          message(error.message || String(error), 'error');
        } finally {
          writingQuotaFields = null;
          if (writingQuotaPromise === task) writingQuotaPromise = null;
          if (pendingQuotaFields.size) queueMicrotask(flushQuotaFields);
        }
      })();
      writingQuotaPromise = task;
      await task;
      return;
    }
    await saving(async () => {
      let current=settings();
      const scene=fields.get('peerQuotaScene');
      const leavingScene=scene !== undefined && scene !== current.peerQuotaScene;
      const drafts=leavingScene ? new Map(quotaDrafts) : new Map();
      if (leavingScene) {
        current.peerPlaceQuotas=quotaDifferences(current, Object.fromEntries([...drafts].map(([id,raw])=>
          [id,clampPlaceCount(raw,20,configuredForId(current,id))])),liveTypeIndex());
        current=switchQuotaScene(current,scene);
      }
      for (const [field,value] of fields) if (field !== 'peerQuotaScene') current[field]=value;
      try {
        await session.runtime.saveSettings(current);
        for (const [id,raw] of drafts) if (quotaDrafts.get(id) === raw) quotaDrafts.delete(id);
      } finally { writingQuotaFields=null; }
    }, '设置已即时生效');
  }

  quotaActions = mountQuotaActions({content,settings,groups:()=>currentPointDirectory().scopes.flatMap(scope=>scope.groups),getTypeIndex:liveTypeIndex,esc,changeField:changeQuotaField,notify:message,
    async save(change,notice) {
      if (busy) return false;
      const edits = validateQuotas();
      if (!edits) return false;
      return saving(async ()=>{
        const current=settings();
        const withDrafts={...current,peerPlaceQuotas:quotaDifferences(current,edits,liveTypeIndex())};
        await session.runtime.saveSettings(change(withDrafts));
        quotaDrafts.clear();
      },notice);
    },
  });
  content.addEventListener('keydown',event=>{
    if(event.key==='Enter' && event.target.hasAttribute('data-peer-place-quota')) {
      event.preventDefault();void commitPeerQuota(event.target.dataset.peerPlaceQuota);
    }
    if(event.key==='Enter' && event.target.type==='number' && event.target.dataset?.placeExpansion) {
      event.preventDefault();void flushExpansionCommit(true, true);
    }
  });

  function validateReading() {
    // LJ-046: a cleared field stays invalid and cannot silently save as zero.
    const rawDepth = String(reading.historyDepth).trim(), depth = Number(rawDepth);
    if (!rawDepth || !Number.isInteger(depth) || depth < 0 || depth > maxHistoryDepth) {
      message(`回看层数请填写 0～${maxHistoryDepth} 的整数`, 'error'); return false;
    }
    if (Boolean(reading.currentUserBoundary.start.trim()) !== Boolean(reading.currentUserBoundary.end.trim())) {
      message('本轮输入的开始与结束标签请成对填写，或一起留空', 'error'); return false;
    }
    reading.historyDepth = depth;
    return true;
  }

  function validateFavorites() {
    const unmatched = favorites.find(item => item.name.trim() && !item.entityId);
    if (unmatched) {
      message(`“${unmatched.name}”尚未对应唯一地点，请先选择明确地点`, 'error'); return false;
    }
    return true;
  }

  function validateQuotas() {
    const current = settings();
    const patch = Object.fromEntries(Array.from(quotaDrafts, ([id, raw]) =>
      [id, clampPlaceCount(raw, 20, configuredForId(current, id))]));
    return patch;
  }

  async function saveReading() {
    if (!validateReading()) return false;
    return saving(async () => {
      await session.runtime.saveSettings({ ...store.read().livingJapanSettings, ...clone(reading) });
      readingDirty = false;
    }, '读取设置已保存');
  }

  async function saveFavorites() {
    if (!validateFavorites()) return false;
    return saving(async () => {
      await store.update(draft => { draft.extensionUi ||= {}; draft.extensionUi.favorites = clone(favorites); });
      favoritesDirty = false;
    }, '四个常用地点已保存');
  }

  async function saveWrapper() {
    if (!wrapperDraft) return true;
    const label = String(wrapperDraft.label || '').trim();
    if (!label) { message('请填写外围提示词档位名称', 'error'); return false; }
    return saving(async () => {
      const next = buildWrapperPatch(settings());
      await session.runtime.saveSettings(next);
      wrapperDirty = false;
      wrapperDraft = null;
    }, '外围提示词已保存');
  }

  async function saveWrapperAsNew() {
    syncWrapperDraft();
    const rawLabel = String(wrapperDraft?.label || '').trim();
    const current = settings();
    const choices = resolveWrapperChoices(current, builtinWrappers());
    const active = resolveActiveWrapper(current, builtinWrappers());
    let label = rawLabel || `${active.shortLabel}（自建）`;
    if (choices.some(item => item.shortLabel === label || item.label === label)) {
      const stem = rawLabel && rawLabel !== active.shortLabel && rawLabel !== active.label ? rawLabel : `${active.shortLabel}（自建）`;
      let seq = 2;
      label = stem;
      while (choices.some(item => item.shortLabel === label || item.label === label)) {
        label = `${stem} ${seq++}`;
      }
    }
    let nextNum = (current.wrapperProfiles?.length || 0) + 1;
    let newId = `custom_${nextNum}`;
    const existingIds = new Set(choices.map(item => item.id));
    while (existingIds.has(newId)) newId = `custom_${++nextNum}`;
    const derivedFrom = active.builtin ? active.id : (active.derivedFrom || 'background');
    return saving(async () => {
      const next = clone(current);
      next.wrapperProfiles = [
        ...(Array.isArray(next.wrapperProfiles) ? next.wrapperProfiles : []),
        { id: newId, label, top: String(wrapperDraft.top ?? ''), bottom: String(wrapperDraft.bottom ?? ''), derivedFrom },
      ];
      next.wrapperMode = newId;
      await session.runtime.saveSettings(next);
      wrapperDirty = false;
      wrapperDraft = null;
    }, `已另存并切换到「${label}」`);
  }

  async function restoreWrapperDefault() {
    const active = resolveActiveWrapper(settings(), builtinWrappers());
    if (!active.builtin) return false;
    if (!active.customized) {
      wrapperDirty = false;
      wrapperDraft = null;
      render(true);
      message('已恢复内置默认内容');
      return true;
    }
    return saving(async () => {
      const next = clone(settings());
      if (next.wrappers) {
        delete next.wrappers[active.id];
        if (!Object.keys(next.wrappers).length) delete next.wrappers;
      }
      await session.runtime.saveSettings(next);
      wrapperDirty = false;
      wrapperDraft = null;
    }, '已恢复该档位的内置默认提示词');
  }

  async function deleteCustomWrapper() {
    const current = settings();
    const active = resolveActiveWrapper(current, builtinWrappers());
    if (active.builtin) return false;
    return saving(async () => {
      const next = clone(current);
      const remaining = (next.wrapperProfiles || []).filter(item => item.id !== active.id);
      if (remaining.length) next.wrapperProfiles = remaining;
      else delete next.wrapperProfiles;
      next.wrapperMode = active.derivedFrom && BUILTIN_WRAPPER_SET.has(active.derivedFrom) ? active.derivedFrom : 'background';
      await session.runtime.saveSettings(next);
      wrapperDirty = false;
      wrapperDraft = null;
    }, `已删除档位「${active.label}」`);
  }

  async function changeFrame(mode, edit = false, patch = {}) {
    if (!subApiDraft) return;
    const id = subApiDraft.id;
    const previous = subApiDraft.presetFrame || {};
    let frame = { ...previous, mode, ...patch };
    if (mode === 'selected' && (edit || !frame.name)) {
      frame = await pickFrameBlocks(content.ownerDocument, hostContext(), frame);
      if (!frame) { render(true); return; }
    }
    if (subApiDraft?.id !== id) return;
    await saving(async () => {
      const next = settings();
      const presets = normalizeSubApiPresets(next.subApiPresets, next.subApi);
      if (!presets.some(p => p.id === id)) throw new Error('该副接口预设已被删除。');
      next.subApiPresets = presets.map(p => p.id === id ? {...p, presetFrame:frame} : p);
      await session.runtime.saveSettings(next);
      if (subApiDraft?.id === id) subApiDraft.presetFrame = frame;
    }, '副接口预设挑块设置已保存');
  }

  function prepareSubApiDraft(baseSettings, draft = subApiDraft) {
    const issue = validatePresetEditor(draft, content);
    if (issue) throw issue;
    const { apiKey, extraHeaders } = draft;
    const raw = { ...normalizeSubApiPreset(draft), apiKey };
    const { shared } = splitSubApiLocalFields(raw);
    const next = clone(baseSettings);
    const list = normalizeSubApiPresets(next.subApiPresets, next.subApi);
    const idx = list.findIndex(p => p.id === shared.id);
    if (idx >= 0) list[idx] = shared;
    else list.push(shared);
    next.subApiPresets = list;
    next.subApiBindings = normalizeSubApiBindings(next.subApiBindings, list, next.subApi, subApiProfileInventory(hostContext()));
    return { next, shared, saveLocal() {
      saveSubApiLocalFields(raw, keyStorage());
      writeSubApiPresetKey(raw.id, apiKey, keyStorage(), shared);
      writeSubApiPresetHeaders(raw.id, extraHeaders, keyStorage(), shared);
    } };
  }

  async function saveAll() {
    if (!hasUnsaved()) return true;
    const needWrapper = wrapperDirty, needReading = readingDirty, needFav = favoritesDirty, needQuota = quotaDrafts.size > 0;
    const needSubApi = Boolean(subApiDraftDirty && subApiDraft);
    if (needWrapper && !String(wrapperDraft?.label || '').trim()) {
      message('请填写外围提示词档位名称', 'error'); return false;
    }
    if (needReading && !validateReading()) return false;
    if (needFav && !validateFavorites()) return false;
    const quotaPatch = needQuota ? validateQuotas() : null;
    if (needQuota && !quotaPatch) return false;

    const savedLabels = dirtyScopeLabels();
    return saving(async () => {
      const written = [], failed = [];
      if (needWrapper || needReading || needQuota || needSubApi) {
        const labels = [needWrapper && '外围提示词', needReading && '读取设置', needQuota && '附近与下辖地点分类名额', needSubApi && '副接口预设'].filter(Boolean);
        let nextSettings = settings();
        if (needWrapper) nextSettings = buildWrapperPatch(nextSettings);
        if (needReading) nextSettings = { ...nextSettings, ...clone(reading) };
        if (needQuota) nextSettings.peerPlaceQuotas = quotaDifferences(settings(),quotaPatch,liveTypeIndex());
        const pendingPreset = needSubApi ? prepareSubApiDraft(nextSettings) : null;
        if (pendingPreset) nextSettings = pendingPreset.next;
        try {
          await session.runtime.saveSettings(nextSettings);
          if (needWrapper) { wrapperDirty = false; wrapperDraft = null; }
          if (pendingPreset) { pendingPreset.saveLocal(); subApiDraftDirty = false; }
          readingDirty = false;
          quotaDrafts.clear();
          written.push(...labels);
        } catch (error) { failed.push(`${labels.join('、')}（${error.message || String(error)}）`); }
      }
      if (needFav) {
        try {
          await store.update(draft => { draft.extensionUi ||= {}; draft.extensionUi.favorites = clone(favorites); });
          favoritesDirty = false;
          written.push('常用地点');
        } catch (error) { failed.push(`常用地点（${error.message || String(error)}）`); }
      }
      if (failed.length) {
        let detail = `${written.length ? '已保存：' + written.join('、') + '；' : ''}未保存：${failed.join('、')}`;
        if (written.length) {
          try { await session.refresh(); }
          catch (error) { detail += '；刷新显示失败：' + (error.message || String(error)); }
        }
        throw new Error(detail);
      }
    }, `已保存：${savedLabels.join('、')}`);
  }

  function discardAll() {
    wrapperDirty = false;
    wrapperDraft = null;
    readingDirty = false;
    favoritesDirty = false;
    favoritePicker.close();
    quotaDrafts.clear();
    if (subApiDraftDirty && openSubApiDrawerId) {
      const found = normalizeSubApiPresets(settings().subApiPresets, settings().subApi).find(p => p.id === openSubApiDrawerId);
      openSubApiDrawer(found || null);
    }
    subApiDraftDirty = false;
    status = '';
    initDrafts();
    render(true);
    ui.notify('已放弃未保存的设置更改');
  }

  // LJ-R28-QUOTA-ENTER: a native change after saving must not resurrect a committed quota.
  let writingPeerQuota=null;
  function trackPeerQuota(input){
    const id=input.dataset.peerPlaceQuota;
    const current=settings();
    const explicit = current.peerQuotaScene !== 'auto' || Object.hasOwn(current.peerPlaceQuotas,id);
    const sameAsSaved=explicit && input.value!=='' && input.valueAsNumber===configuredForId(current,id);
    const replacingValue=writingPeerQuota?.id===id && writingPeerQuota.value!==input.valueAsNumber;
    if(sameAsSaved && !replacingValue) quotaDrafts.delete(id);
    else quotaDrafts.set(id,input.value);
    const badge=content.querySelector('[data-quota-badge]');
    if (badge) badge.textContent=badge.title=quotaBadge(current);
  }

  async function commitPeerQuota(id) {
    if (!quotaDrafts.has(id)) return true;
    const raw = quotaDrafts.get(id);
    const value = clampPlaceCount(raw, 20, configuredForId(settings(), id));
    return saving(async () => {
      const current = settings();
      writingPeerQuota={id,value};
      try {
        await session.runtime.saveSettings({ ...current, peerPlaceQuotas: quotaDifferences(current,{[id]:value},liveTypeIndex()) });
        if (quotaDrafts.get(id) === raw) quotaDrafts.delete(id);
      } finally { writingPeerQuota=null; }
    }, '附近与下辖地点分类名额已保存');
  }

  async function requestLeave(ask = ui.ask) {
    await flushPendingLiveInputs();
    if (!hasUnsaved()) return true;
    rememberScroll();
    const choice = await ask({
      title: '设置还有未保存修改',
      message: `尚未保存：${dirtyScopeLabels().join('、')}。`,
      choices: [
        { id: 'save', label: '保存并离开', primary: true },
        { id: 'discard', label: '放弃更改并离开' },
        { id: 'cancel', label: '留在设置' },
      ],
    });
    if (choice === 'save') return saveAll();
    if (choice === 'discard') { discardAll(); return true; }
    return false;
  }

  function markDraft(kind) {
    if (kind === 'reading') readingDirty = true;
    else if (kind === 'favorites') favoritesDirty = true;
    syncSaveBar();
  }



  tabs.addEventListener('click', event => {
    const target = event.target.closest('[data-lj-settings-tab]'); if (!target) return;
    openTab(target.dataset.ljSettingsTab);
  });

  let composingCategory = false;
  content.addEventListener('compositionstart', event => {
    if (event.target.dataset?.catCard) composingCategory = true;
  });
  content.addEventListener('compositionend', event => {
    if (event.target.dataset?.favoriteField === 'name') {
      favoritePicker.search(Number(event.target.dataset.favoriteIndex),event.target);
      return;
    }
    const card = event.target.dataset?.catCard;
    if (!card) return;
    composingCategory = false;
    const state = ['quotas','quota'].includes(card) ? quotaCard : mapCard;
    state.query = event.target.value;
    refreshCategoryPanel(card);
  });

  content.addEventListener('toggle', event => {
    const details = event.target;
    if (!details.matches?.('details[data-settings-card]')) return;
    const kind = details.dataset.settingsCard;
    if (!details.open || cardOpen[kind]) return;
    for (const key of Object.keys(cardOpen)) cardOpen[key]=key===kind;
    if (kind === 'expansion') scheduleLiveExpansionPreview(readDraftExpansionSettings(), 0);
    else void flushExpansionCommit(true);
    if (kind !== 'slots') closeSlotPicker();
    void persistCategoryView().catch(() => {});
  }, true);

  content.addEventListener('focusin', event => {
    const field = event.target?.dataset?.placeExpansion;
    if (!field) return;
    const mapped = scopeForExpansionField(field);
    if (!mapped || mapped === expansionPreview.scope) return;
    expansionPreview.scope = mapped;
    expansionPreview.lastField = '';
    paintExpansionQuickview();
  });

  content.addEventListener('focusout', event => {
    const input = event.target;
    if (input?.type === 'number' && input.dataset?.placeExpansion &&
        (expansionCommitTimer || pendingExpansionDraft || expansionDirtyEmpty || input.value.trim() === '')) {
      void flushExpansionCommit(true, true);
    }
  });

  content.addEventListener('input', event => {
    const input = event.target;
    if (input.hasAttribute('data-bird-scale')) {
      const scale = normalizeBirdScale(input.value);
      birdPreferences?.previewBirdScale?.(scale);
      syncBirdScale(scale);
      return;
    }
    if (input.dataset.placeExpansion && input.type === 'number') {
      const mapped = scopeForExpansionField(input.dataset.placeExpansion);
      if (mapped) expansionPreview.scope = mapped;
      expansionPreview.lastField = input.dataset.placeExpansion;
      if (input.value.trim() === '') {
        clearTimeout(expansionCommitTimer);
        expansionCommitTimer = null;
        pendingExpansionDraft = null;
        expansionDirtyEmpty = true;
        return;
      }
      syncExpansionCount(input,content,settings().placeExpansion,false);
      scheduleExpansionCommit(420);
      if (expansionPreview.sourceMode==='sample' || !expansionPreview.liveLiving) paintExpansionQuickview();
      return;
    }
    if (input.hasAttribute('data-peer-place-quota')) {
      if (input.value !== '') input.value = clampPlaceCount(input.value,20);
      trackPeerQuota(input);
      const cur = settings();
      input.closest('label')?.classList.toggle('has-quota-edit',input.value !== '' && (cur.peerQuotaScene === 'auto' || input.valueAsNumber !== baselineForId(cur,input.dataset.peerPlaceQuota)));
      syncSaveBar();
      return;
    }
    if (input.dataset?.catCard && input.type === 'search') {
      const card = input.dataset.catCard;
      const state = ['quotas','quota'].includes(card) ? quotaCard : mapCard;
      if (!composingCategory && !event.isComposing && input.value !== state.query) {
        state.query = input.value;
        refreshCategoryPanel(card);
      }
      return;
    }
    if (input.dataset.wrapperField) {
      syncWrapperDraft();
      wrapperDraft[input.dataset.wrapperField] = input.value;
      wrapperDirty = isWrapperDraftModified();
      const restoreBtn = content.querySelector('[data-settings-action="wrapper-restore"]');
      if (restoreBtn) {
        const active = resolveActiveWrapper(settings(), builtinWrappers());
        restoreBtn.disabled = !active.customized && !wrapperDirty;
      }
      syncSaveBar();
      return;
    }
    if (input.dataset.subapiField && subApiDraft) {
      const f = input.dataset.subapiField;
      if (modelSourceFields.has(f) && subApiDraft[f] !== (input.type === 'checkbox' ? input.checked : input.value)) clearModelSource();
      subApiDraft[f] = input.type === 'checkbox' ? Boolean(input.checked) : input.value;
      if (['extraBody','excludeBody','extraHeaders'].includes(f)) validatePresetEditor(subApiDraft, content);
      subApiDraftDirty = true;
      const saveBtn = content.querySelector('[data-settings-action="subapi-save-preset"]');
      if (saveBtn) saveBtn.textContent = '● 保存此预设';
      syncSaveBar();
      return;
    }
    if (input.hasAttribute('data-subapi-model-filter')) {
      subApiModelFilter = input.value;
      const listEl = content.querySelector('.lj-api-model-list');
      if (listEl) listEl.innerHTML = renderSubApiModelListItemsHtml(subApiDraft?.model || '');
      return;
    }
    if (input.dataset.settingsReading) { reading[input.dataset.settingsReading] = input.value; markDraft('reading'); }
    if (input.dataset.settingsBoundary) { reading.currentUserBoundary[input.dataset.settingsBoundary] = input.value; markDraft('reading'); }
    if (input.dataset.settingsChannel) { reading.channelTags[input.dataset.settingsChannel][input.dataset.tagKind] = splitTags(input.value); markDraft('reading'); }
    if (input.dataset.favoriteField) {
      const index = Number(input.dataset.favoriteIndex); favorites[index][input.dataset.favoriteField] = input.value;
      if (input.dataset.favoriteField === 'name') {
        favorites[index].entityId = ''; favorites[index].regionCode = '';
        favoriteHint(index,input.value.trim() ? '待选地点' : '未选点');
        if(!event.isComposing)favoritePicker.search(index,input);
      }
      syncFavoriteClear(index);
      syncFavoritePreview(index);
      markDraft('favorites');
    }
  });

  async function commonChange(key, value) {
    if (key === 'preSendSemanticMode') {
      await saving(() => setWorkSemanticMode(store, value, content.ownerDocument.defaultView), '设置已即时生效');
      return;
    }
    if (key === 'interfaceMode') {
      try { if (await changeInterfaceMode(ui, value, requestLeave)) message('界面模式已保存'); }
      finally { render(true); }
      return;
    }
    if (key === 'layout') { if (await requestLeave()) await ui.bridge.setLayout(value); return; }
    if (key === 'keepBirdWithPanel') {
      const choice = pendingBirdChoice = {enabled:value};
      syncBirdSwitch();
      try {
        if (ui.bridge.interfacePreferences?.setKeepBirdWithPanel) await ui.bridge.interfacePreferences.setKeepBirdWithPanel(value);
        else await store.update(draft => { (draft.extensionUi ||= {}).keepBirdWithPanel = value; });
      } catch (error) {
        if (choice === pendingBirdChoice) message(error.message, 'error');
      } finally {
        if (choice === pendingBirdChoice) { pendingBirdChoice = null; syncBirdSwitch(); }
      }
      return;
    }
    if (key === 'wrapperMode') {
      if (wrapperDirty && wrapperDraft && value !== wrapperDraft.modeId) {
        const choice = await ui.ask({
          title: '当前外围提示词有未保存修改',
          message: '切换档位前，要如何处理刚才编辑的内容？',
          choices: [
            { id: 'save', label: '保存并切换', primary: true },
            { id: 'discard', label: '放弃更改并切换' },
            { id: 'cancel', label: '留在当前档位' },
          ],
        });
        if (choice === 'cancel' || !choice) { render(true); return; }
        if (choice === 'save' && !(await saveWrapper())) { render(true); return; }
        wrapperDirty = false;
        wrapperDraft = null;
      } else {
        wrapperDirty = false;
        wrapperDraft = null;
      }
    }
    const succeeded = await saving(async () => {
      if (key === 'theme' || key === 'pinned' || key === 'paperTexture') await store.update(draft => { draft.extensionUi ||= {}; draft.extensionUi[key] = value; });
      else {
        const next = ui.engine.normalizeSettings(store.read().livingJapanSettings);
        if (key.startsWith('layer:')) next.layers[key.slice(6)] = value;
        else if (key === 'compactBranchNames') next.placeExpansion.compactBranchNames = value;
        else if (key === 'castOffstageSettlement') next[key] = value ? 'next_send' : 'confirm';
        else if (['castHistoryKeepTurns','castRuleDepth','preSendFastSemanticTimeoutSec','preSendRecentFloors','castOffstageCadenceFloors'].includes(key)) next[key] = Number(value);
        else next[key] = value;
        await session.runtime.saveSettings(next);
      }
    }, '设置已即时生效');
    if (key === 'theme' && succeeded) document.body.dataset.theme = value === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day') : value;
    if (key === 'paperTexture' && succeeded) document.body.dataset.tex = value ? 'on' : 'off';
  }

  content.addEventListener('change', async event => {
    const input = event.target;
    if (input.hasAttribute('data-cast-cadence')) {
      if (!input.value.trim() || !input.checkValidity() || !Number.isSafeInteger(input.valueAsNumber)) {
        input.value = String(ui.engine.normalizeSettings(store.read().livingJapanSettings).castOffstageCadenceFloors);
        return;
      }
      await commonChange('castOffstageCadenceFloors', input.valueAsNumber);
      return;
    }
    if (input.hasAttribute('data-bird-scale')) { await saveBirdScale(input.value); return; }
    if (input.hasAttribute('data-place-expansion')) {
      const key = input.dataset.placeExpansion;
      const mapped = scopeForExpansionField(key);
      if (mapped) expansionPreview.scope = mapped;
      expansionPreview.lastField = key;
      if (input.type === 'number') {
        if (document.activeElement === input) {
          if (input.value.trim() === '') {
            clearTimeout(expansionCommitTimer);
            expansionCommitTimer = null;
            pendingExpansionDraft = null;
            expansionDirtyEmpty = true;
          } else {
            syncExpansionCount(input, content, settings().placeExpansion, false);
            scheduleExpansionCommit(420);
          }
        } else {
          syncExpansionCount(input, content, settings().placeExpansion, true);
          void flushExpansionCommit(true, true);
        }
        return;
      }
      if (expansionPreview.sourceMode==='sample' || !expansionPreview.liveLiving) paintExpansionQuickview();
      void flushExpansionCommit(true, true);
      return;
    }
    if (input.hasAttribute('data-peer-place-quota')) {
      const id=input.dataset.peerPlaceQuota;
      input.value=clampPlaceCount(input.value,20,configuredForId(settings(),id));
      trackPeerQuota(input);
      syncSaveBar();
      return;
    }
    if (input.hasAttribute('data-map-point-group-select')) {
      const card = input.dataset.catCard || 'map';
      const state = ['quotas','quota'].includes(card) ? quotaCard : mapCard;
      state.groups[state.scope] = input.value;
      refreshCategoryPanel(card);
      try { await persistCategoryView(); } catch (error) { message(error.message, 'error'); }
      return;
    }
    if (input.matches('[data-frame-depth]')) {
      if (!input.validity.valid) return;
      try { await changeFrame(subApiDraft.presetFrame.mode, false, {historyDepth:Math.max(0,Math.floor(Number(input.value) || 0))}); }
      catch (error) { message(error.message, 'error'); }
      return;
    }
    if (input.matches('[data-frame-enable], [data-frame-mode]')) {
      try { await changeFrame(input.hasAttribute('data-frame-enable') ? (input.checked ? 'selected' : 'off') : input.value); }
      catch (error) { message(error.message, 'error'); }
      return;
    }
    if (input.matches('select[data-subapi-task-effort]')) {
      const slot = input.dataset.subapiTaskEffort, effort = input.value;
      try {
        await saving(async () => {
          const next = ui.engine.normalizeSettings(store.read().livingJapanSettings);
          next.subApiTaskReasoning = {...next.subApiTaskReasoning,[slot]:effort};
          await session.runtime.saveSettings(next);
        }, '本任务的思考强度已保存');
      } catch (error) { message(error.message,'error'); }
      return;
    }
    if (input.matches('select[data-subapi-slot]')) {
      const slotKey = input.dataset.subapiSlot;
      const val = input.value;
      try {
        await saving(async () => {
          if (slotKey === 'worldbookClassifier') {
            await classifierControl(store,hostContext).save(val);
            return;
          }
          const next = ui.engine.normalizeSettings(store.read().livingJapanSettings);
          const presets = normalizeSubApiPresets(next.subApiPresets, next.subApi);
          next.subApiBindings = normalizeSubApiBindings({ ...(next.subApiBindings || {}), [slotKey]: val }, presets, next.subApi, subApiProfileInventory(hostContext()));
          await session.runtime.saveSettings(next);
        }, '副接口渠道分配已即时生效');
      } catch (error) { message(error.message, 'error'); }
      return;
    }
    if (input.matches('select[data-subapi-field],input[type="checkbox"][data-subapi-field]') && subApiDraft) {
      const field = input.dataset.subapiField;
      if (modelSourceFields.has(field) && subApiDraft[field] !== (input.type === 'checkbox' ? input.checked : input.value)) clearModelSource();
      subApiDraft[field] = input.type === 'checkbox' ? input.checked : input.value;
      if (field === 'mode' && subApiDraft.profileId === '__active__') subApiDraft.profileId = '';
      if (['viaTavern','sendTemperature','mode','format','profileId','reasoningEffort'].includes(field)) { rememberScroll(); render(true); }
      subApiDraftDirty = true;
      const saveBtn = content.querySelector('[data-settings-action="subapi-save-preset"]');
      if (saveBtn) saveBtn.textContent = '● 保存此预设';
      syncSaveBar();
      return;
    }
    if (input.matches('select[data-settings-common]')) { try { await commonChange(input.dataset.settingsCommon, input.value); } catch (error) { message(error.message, 'error'); } }
    if (!input.matches('[data-settings-file]')) return;
    const file = input.files?.[0]; input.value = ''; if (!file) return;
    try {
      const preview = store.importBackup(await file.text()), s = preview.summary;
      const review = await backupReview(preview, ui);
      const choice = await ui.ask({ title: '导入用户备份', ...review, choices: [{ id: 'cancel', label: '取消' }, { id: 'import', label: '确认导入', primary: true }] });
      if (choice === 'import') await saving(async () => {
        await store.applyImport(preview, birdPreferences);
        if (s.settingsIncluded) await ui.bridge.reconcileSubApiBindings?.();
      }, s.settingsIncluded ? '用户备份已导入并读回确认。布局和窗口位置等偏好刷新网页后生效。' : '用户备份已导入并读回确认');
    } catch (error) { message(error.message, 'error'); }
  });

  async function handleActionClick(event) {
    const menu = event.target.closest('[data-settings-card] > summary');
    if (menu) {
      if (menu.parentElement.open) event.preventDefault();
      return;
    }
    const jump=event.target.closest('[data-place-go]');
    if (jump) {
      const key=jump.dataset.placeGo;
      const card=content.querySelector(`[data-settings-card="${key}"]`);
      card.open=true;
      const field=key==='expansion'?card.querySelector('[data-place-expansion="adultPlacesMode"]') :
        [...card.querySelectorAll('[data-quota-scene][aria-pressed="true"],select[data-quota-field="peerQuotaScene"]')].find(el=>el.getClientRects().length);
      field?.focus();
      field?.scrollIntoView({block:'nearest'});
      return;
    }
    const step = event.target.closest('[data-quota-step]');
    if (step && !busy) {
      const input = step.parentElement.querySelector('input');
      input.value=clampPlaceCount((input.valueAsNumber || 0)+Number(step.dataset.quotaStep),20);
      input.dispatchEvent(new Event('input',{bubbles:true}));
      return;
    }
    const slot=event.target.closest('[data-slot-pick]');
    if (slot) {
      const wasOpen=slot.getAttribute('aria-expanded')==='true';
      closeSlotPicker();
      if (wasOpen) return;
      slot.setAttribute('aria-expanded','true');
      slot.textContent='收起';
      const field=document.getElementById(slot.getAttribute('aria-controls'));
      field.hidden=false;
      const search=field.querySelector('input');
      search.focus();
      search.select();
      if (search.value) favoritePicker.search(Number(slot.dataset.slotPick),search);
      return;
    }
    // LJ-PILOT-PREVIEW-RETURN · 地点速览去当前聊天诊断，原有返回条仍回原记录。
    if (event.target.closest('[data-expansion-preview]')) {
      await flushPendingLiveInputs();
      if (await ui.showPage('diagnostic',{chatPreview:true})) {
        ui.pushContextReturn({sourcePage:'settings',activeOnPage:'diagnostic',label:'返回地点设置'});
      }
      return;
    }
    const fold = event.target.closest('[data-expand-quick-fold]');
    if (fold) {
      expansionPreview.foldOpen = !expansionPreview.foldOpen;
      fold.setAttribute('aria-expanded', String(expansionPreview.foldOpen));
      return;
    }
    const quickSource = event.target.closest('[data-expand-quick-source]');
    if (quickSource) {
      expansionPreview.sourceMode = quickSource.dataset.expandQuickSource;
      if (expansionPreview.sourceMode === 'live') scheduleLiveExpansionPreview(readDraftExpansionSettings(), 0);
      else paintExpansionQuickview();
      return;
    }
    const quickScope = event.target.closest('[data-expand-quick-scope]');
    if (quickScope) {
      expansionPreview.scope = quickScope.dataset.expandQuickScope;
      paintExpansionQuickview();
      return;
    }
    const mapNavigation = event.target.closest('[data-map-point-select-scope],[data-map-point-select-group],[data-map-point-clear-search]');
    if (mapNavigation) {
      const card = mapNavigation.dataset.catCard || 'map';
      const isQuota = card === 'quotas' || card === 'quota';
      const state = isQuota ? quotaCard : mapCard;
      if (mapNavigation.dataset.mapPointSelectScope) { state.scope = mapNavigation.dataset.mapPointSelectScope; state.query = ''; }
      if (mapNavigation.dataset.mapPointSelectGroup) state.groups[state.scope] = mapNavigation.dataset.mapPointSelectGroup;
      if (mapNavigation.hasAttribute('data-map-point-clear-search')) state.query = '';
      refreshCategoryPanel(card);
      if (mapNavigation.hasAttribute('data-map-point-clear-search')) {
        content.querySelector(`[data-cat-panel="${isQuota ? 'quotas' : 'map'}"] input[type="search"]`)?.focus({ preventScroll: true });
      } else {
        try { await persistCategoryView(); } catch (error) { message(error.message, 'error'); }
      }
      return;
    }
    const mapControl = event.target.closest('[data-map-point-category],[data-map-point-toggle-group],[data-map-point-all]');
    if (mapControl) {
      event.preventDefault();
      const {scopes,all}=currentPointDirectory();
      const scope = scopes.find(s => s.id === mapCard.scope) || scopes[0];
      const activeGroup = scope.groups.find(g => g.id === mapCard.groups[scope.id]) || scope.groups[0];
      const ids = mapControl.dataset.mapPointCategory ? [mapControl.dataset.mapPointCategory] : mapControl.dataset.mapPointToggleGroup ? activeGroup?.categoryIds || [] : all.map(item => item.id);
      await saving(() => store.update(draft => {
        draft.extensionUi ||= {};
        const visibility = {...draft.extensionUi.mapPointVisibility};
        const effective = mapPointVisibility(visibility);
        const action = mapControl.dataset.mapPointAll || mapControl.dataset.mapPointValue;
        const show = action ? action === 'show' : !ids.every(id => effective[id] !== false);
        draft.extensionUi.mapPointVisibility = setMapPointVisibility(visibility,ids,show,liveTypeIndex());
      }), '地图图标显示已更新');
      return;
    }
    const common = event.target.closest('button[data-settings-common]');
    if (common) { await commonChange(common.dataset.settingsCommon, common.dataset.settingsValue ?? (common.getAttribute('aria-pressed') !== 'true')); return; }
    const target = event.target.closest('[data-settings-action]'); if (!target || busy) return;
    const action = target.dataset.settingsAction;
    try {
      if (action === 'choose-world-setting') {
        const scope = worldSettingScope();
        if (!scope) return;
        const picked = await pickSemanticWorldSetting(document, hostContext() || {}, semanticWorldChoice(store.read(), scope));
        if (picked === undefined || scope !== worldSettingScope()) return;
        await saving(() => store.update(draft => setSemanticWorldChoice(draft, scope, picked)), picked ? '已选用核心世界观' : '已取消附带核心世界观');
      }
      else if (action === 'clean-companion-worldbook') {
        const ready = await ui.bridge.inspectEnvironmentReadiness({includeTimeLocTargets:false});
        const bookName = ready?.boundPrimaryBook;
        if (!bookName) { message('请先打开已绑定主世界书的角色卡。'); return; }
        const answer = await ui.ask({
          title:'清理角色书注入条目', message:`从《${bookName}》移除本扩展注入的时间地点栏、背景宏、定位宏和角色据点？手写条目与改写的时间栏会保留。`,
          choices:[{id:'cancel',label:'取消'}, {id:'clean',label:'确认清理'}],
        });
        if (answer !== 'clean') return;
        const result = await ui.bridge.cleanInjectedCharacterWorldbook({bookName});
        message(`已从《${bookName}》移除 ${result.removedCount} 条注入条目。`, 'success');
      }
      else if (action === 'patch-companion-worldbook') {
        const result = await ui.bridge.openCharacterBookSetup();
        if (result?.bookName) message(`已设置角色世界书《${result.bookName}》。`, 'success');
      }
      else if (action === 'set-cast-mode') {
        const nextMode = target.dataset.castMode || 'inline';
        await saving(async () => {
          const next = ui.engine.normalizeSettings(store.read().livingJapanSettings);
          if (nextMode === 'off') {
            next.castTrackingEnabled = false;
          } else {
            next.castTrackingEnabled = true;
            next.castSourceMode = nextMode === 'sub_api' ? 'sub_api' : 'main_tag';
          }
          await session.runtime.saveSettings(next);
        }, nextMode === 'off' ? '已关闭角色定位（无关子项已收起）' : '角色定位记录方式已切换');
      }
      else if (action === 'set-far-floor') {
        const farMode = target.dataset.farMode === 'keep_recent' ? 'keep_recent' : 'follow_hide';
        await saving(async () => {
          const next = ui.engine.normalizeSettings(store.read().livingJapanSettings);
          next.castFarFloorMode = farMode;
          await session.runtime.saveSettings(next);
        }, '旧楼层角色位置发送范围已更新');
      }
      else if (action === 'subapi-pick-frame') await changeFrame('selected', true);
      else if (action === 'subapi-new-preset') {
        const current = settings();
        const existing = normalizeSubApiPresets(current.subApiPresets, current.subApi);
        const newId = `preset_${Date.now().toString(36)}`;
        const created = normalizeSubApiPreset({
          id: newId,
          name: `独立副接口预设 ${existing.length + 1}`,
          url: current.subApi?.url || '',
          model: current.subApi?.model || '',
        }, existing.length);
        await saving(async () => {
          let next = ui.engine.normalizeSettings(store.read().livingJapanSettings);
          const pendingPreset = subApiDraftDirty && subApiDraft ? prepareSubApiDraft(next) : null;
          if (pendingPreset) next = pendingPreset.next;
          const nextList = [...normalizeSubApiPresets(next.subApiPresets, next.subApi), created];
          next.subApiPresets = nextList;
          next.subApiBindings = normalizeSubApiBindings(next.subApiBindings, nextList, next.subApi, subApiProfileInventory(hostContext()));
          await session.runtime.saveSettings(next);
          pendingPreset?.saveLocal();
          openSubApiDrawer(created);
        }, `已新建「${created.name}」并展开编辑`);
      }
      else if (action === 'subapi-toggle-drawer') {
        if (event.target.closest('[data-settings-action="subapi-test-conn"]')) return;
        const pid = target.dataset.presetId || '';
        rememberScroll();
        if (subApiDraftDirty && subApiDraft) {
          const choice = await ui.ask({
            title: '当前副接口预设还有未保存修改',
            message: '收起或切换预设前，要先保存刚才填写的地址、密钥与模型吗？',
            choices: [
              { id: 'save', label: '保存并继续', primary: true },
              { id: 'discard', label: '放弃更改' },
              { id: 'cancel', label: '留在当前预设' },
            ],
          });
          if (!choice || choice === 'cancel') return;
          if (choice === 'save') {
            const saved = await saving(async () => {
              const pending = prepareSubApiDraft(ui.engine.normalizeSettings(store.read().livingJapanSettings));
              await session.runtime.saveSettings(pending.next);
              pending.saveLocal();
              subApiDraftDirty = false;
            }, '副接口预设已保存');
            if (!saved) return;
          } else {
            subApiDraftDirty = false;
          }
        }
        if (openSubApiDrawerId === pid) {
          openSubApiDrawer(null);
        } else {
          const cur = settings();
          const found = normalizeSubApiPresets(cur.subApiPresets, cur.subApi).find(p => p.id === pid);
          openSubApiDrawer(found || null);
        }
        syncSaveBar();
        render(true);
      }
      else if (action === 'subapi-toggle-tavern-drawer') {
        rememberScroll();
        subApiTavernDrawerOpen = !subApiTavernDrawerOpen;
        render(true);
      }
      else if (action === 'subapi-save-preset' || action === 'subapi-copy-preset') {
        if (!subApiDraft) return;
        const isCopy = action === 'subapi-copy-preset';
        const trimmedName = String(subApiDraft.name || '').trim() || '独立副接口预设';
        const targetId = isCopy ? `preset_${Date.now().toString(36)}` : subApiDraft.id;
        const targetName = isCopy ? `${trimmedName}（副本）` : trimmedName;
        const updated = { ...subApiDraft, id: targetId, name: targetName };
        await saving(async () => {
          const pending = prepareSubApiDraft(ui.engine.normalizeSettings(store.read().livingJapanSettings), updated);
          await session.runtime.saveSettings(pending.next);
          pending.saveLocal();
          openSubApiDrawer(pending.shared);
        }, isCopy ? `已另存副本「${targetName}」` : `预设「${targetName}」已保存（密钥仅存本机浏览器）`);
      }
      else if (action === 'subapi-delete-preset') {
        if (!subApiDraft) return;
        const delId = subApiDraft.id;
        const delName = subApiDraft.name || delId;
        await saving(async () => {
          const next = ui.engine.normalizeSettings(store.read().livingJapanSettings);
          const filtered = normalizeSubApiPresets(next.subApiPresets, next.subApi).filter(p => p.id !== delId);
          next.subApiPresets = normalizeSubApiPresets(filtered, null);
          next.subApiBindings = normalizeSubApiBindings(next.subApiBindings, next.subApiPresets, next.subApi, subApiProfileInventory(hostContext()));
          await session.runtime.saveSettings(next);
          deleteSubApiPresetKey(delId, keyStorage());
          subApiTestStatus.delete(`custom:${delId}`);
          openSubApiDrawer(null);
          await ui.bridge.reconcileSubApiBindings?.();
        }, `已删除预设「${delName}」`);
      }
      else if (action === 'subapi-pull-models') {
        if (!subApiDraft || subApiActionBusy) return;
        const url = String(subApiDraft.url || '').trim();
        const apiKey = String(subApiDraft.apiKey || '').trim();
        if (!url) throw new Error('请先填写接口完整地址后再拉取模型列表');
        const request = new AbortController();
        modelRequest = request;
        subApiActionBusy = true;
        syncModelRequestControls();
        try {
          const res = await fetchSubApiModels({
            context: hostContext(), config: subApiDraft,
            url,
            apiKey,
            signal: request.signal,
            fetcher: ui.bridge.fetcher || globalThis.fetch,
          });
          if (modelRequest !== request) return;
          subApiPulledModels = res.models || [];
          subApiModelDropdownOpen = true;
          subApiModelFilter = '';
          const pop = content.querySelector('[data-subapi-model-pop]');
          if (pop) {
            pop.querySelector('.lj-api-model-list').innerHTML = renderSubApiModelListItemsHtml(subApiDraft.model);
            const filter = pop.querySelector('[data-subapi-model-filter]');
            filter.value = '';
            filter.placeholder = `搜索拉取到的模型名（共 ${subApiPulledModels.length} 项）…`;
            showModelMenu(true);
          }
        } catch (error) {
          if (modelRequest === request) throw error;
        } finally {
          if (modelRequest === request) {
            modelRequest = null;
            subApiActionBusy = false;
            syncModelRequestControls();
          }
        }
      }
      else if (action === 'subapi-close-models') {
        hideModelMenu();
      }
      else if (action === 'subapi-pick-model') {
        const picked = target.dataset.model || '';
        if (subApiDraft && picked) {
          subApiDraft.model = picked;
          subApiDraftDirty = true;
          hideModelMenu();
          const modelInput = content.querySelector('input[data-subapi-field="model"]');
          if (modelInput) modelInput.value = picked;
          const saveBtn = content.querySelector('[data-settings-action="subapi-save-preset"]');
          if (saveBtn) saveBtn.textContent = '● 保存此预设';
          syncSaveBar();
        }
      }
      else if (action === 'subapi-test-conn') {
        event.stopPropagation();
        if (subApiActionBusy) return;
        const presetId = target.dataset.presetId || '';
        const profileId = target.dataset.profileId || '';
        const statusKey = profileId ? `st_profile:${profileId}` : `custom:${presetId}`;
        let testCfg;
        let testApiKey = '';
        if (profileId) {
          testCfg = { mode: 'st_profile', profileId };
        } else if (subApiDraft && subApiDraft.id === presetId) {
          testCfg = { ...subApiDraft, presetId };
          testApiKey = String(subApiDraft.apiKey || '').trim();
        } else {
          const cur = settings();
          const found = normalizeSubApiPresets(cur.subApiPresets, cur.subApi).find(p => p.id === presetId);
          if (!found) return;
          testCfg = { ...restoreSubApiLocalFields(found, keyStorage()), presetId: found.id,
            extraHeaders: readSubApiPresetHeaders(found.id, keyStorage(), found) };
          testApiKey = readSubApiPresetKey(found.id, keyStorage(), found);
        }
        subApiActionBusy = true;
        target.disabled = true;
        const origText = target.textContent;
        target.textContent = '测试中…';
        try {
          try {
            const res = await testSubApiConnection({
              context: hostContext(),
              config: testCfg,
              apiKey: testApiKey,
              fetcher: ui.bridge.fetcher || globalThis.fetch,
            });
            const badgeText = `✓ ${res.trackLabel} · ${res.latencyMs}ms`;
            subApiTestStatus.set(statusKey, { ok: true, text: badgeText });
            const badgeEl = content.querySelector(`[data-subapi-conn-badge="${CSS.escape(statusKey)}"]`);
            if (badgeEl) {
              badgeEl.hidden = false;
              badgeEl.textContent = badgeText;
              badgeEl.className = 'lj-api-pill is-ok';
            }
            message(`连接成功（${res.trackLabel}，耗时 ${res.latencyMs}ms）：${res.replyPreview || '连接正常'}`, 'success');
          } catch (connErr) {
            const errMsg = String(connErr?.message || connErr || '连接失败');
            const badgeText = `✕ ${errMsg.slice(0, 26)}`;
            subApiTestStatus.set(statusKey, { ok: false, text: badgeText });
            const badgeEl = content.querySelector(`[data-subapi-conn-badge="${CSS.escape(statusKey)}"]`);
            if (badgeEl) {
              badgeEl.hidden = false;
              badgeEl.textContent = badgeText;
              badgeEl.className = 'lj-api-pill is-err';
            }
            message(`连接测试未通过：${errMsg}`, 'error');
          }
        } finally {
          subApiActionBusy = false;
          if (target.isConnected) {
            target.disabled = false;
            target.textContent = origText;
          }
        }
      }
      else if (action === 'open-cast-panel') {
        if (!ui.bridge.openCastPanel && !ui.bridge.openCastAnchorPlanner) throw new Error('当前环境未启用角色常驻据点面板');
        await (ui.bridge.openCastPanel ? ui.bridge.openCastPanel({ origin: 'settings' }) : ui.bridge.openCastAnchorPlanner({ origin: 'settings' }));
      }
      else if (action === 'open-anchor-planner') {
        if (!ui.bridge.openCastAnchorPlanner) throw new Error('当前环境未启用角色常驻据点安排器');
        await ui.bridge.openCastAnchorPlanner();
      }
      else if (action === 'bird-scale-preset') await saveBirdScale(target.dataset.birdScalePreset);
      else if (action === 'toggle-wrapper-edit') {
        const collapsingDirty = wrapperEditorOpen && wrapperDirty;
        wrapperEditorOpen = !wrapperEditorOpen;
        syncWrapperDraft();
        render(true);
        if (collapsingDirty) ui.notify('外围提示词修改尚未保存，已在下方保留防丢提醒');
      }
      else if (action === 'wrapper-discard') {
        wrapperDirty = false;
        wrapperDraft = null;
        syncWrapperDraft();
        syncSaveBar();
        render(true);
        ui.notify('已放弃外围提示词未保存修改');
      }
      else if (action === 'wrapper-save') { await saveWrapper(); }
      else if (action === 'wrapper-save-as') { await saveWrapperAsNew(); }
      else if (action === 'wrapper-restore') { await restoreWrapperDefault(); }
      else if (action === 'wrapper-delete') { await deleteCustomWrapper(); }
      else if (action === 'load-local-work') { await loadLocalWork(ui); }
      else if (action === 'choose-local-work') { await chooseLocalWork(ui); }
      else if (action === 'save-all') { await saveAll(); }
      else if (action === 'discard-all') { discardAll(); }
      else if (action === 'save-reading') { await saveReading(); }
      else if (action === 'save-favorites') { await saveFavorites(); }
      else if (action === 'favorite-current') {
        const entity = ui.state.selected; if (!entity?.id) throw new Error('请先在地图或地区选择地点');
        const index = Number(target.dataset.index);
        favoritePicker.close();
        rememberScroll();
        Object.assign(favorites[index], { entityId: entity.id, name: entity.name, regionCode: entity.regionCode || ui.state.regionCode });
        if (!favorites[index].displayName) favorites[index].displayName = String(entity.name || '').slice(0, 5);
        markDraft('favorites'); render(true);
      } else if (action === 'favorite-clear') {
        const index = Number(target.dataset.index);
        favoritePicker.close();
        rememberScroll();
        Object.assign(favorites[index], { entityId: '', name: '', displayName: '', regionCode: '' });
        markDraft('favorites'); render(true);
      } else if (action === 'export') {
        const url = URL.createObjectURL(new Blob([store.exportBackup(birdPreferences)], { type: 'application/json;charset=utf-8' }));
        clearBackupDownload();
        backupDownload = { url, filename: `Living-Japan-个人配置与自建点位-${new Date().toISOString().slice(0, 10)}.json` };
        rememberScroll(); render(true);
        content.querySelector('[data-settings-backup-download]')?.click();
        message('个人配置与自建点位 JSON 已生成。若未自动下载，请点“保存备份文件”。');
      } else if (action === 'import') content.querySelector('[data-settings-file]').click();
      else if (action === 'region-packs') { if (packUpdates.available && ui.bridge.updateNotices) await ui.bridge.updateNotices.openPackUpdates(); else await ui.bridge.openPackages({manageRegions:true}); }
      else if (action === 'open-update-section') { openUpdateSection(); }
      else if (action === 'open-guide-archive') {
        openTab('backup');
        const guideAnchor = content.querySelector('[data-workflow-chapter]');
        const scrollBox = guideAnchor?.closest('.set12-group')
          || guideAnchor?.closest('.lj-backup-row');
        scrollBox?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
      }
      else if (action === 'check-pack-updates') { await packManager?.refreshCatalog(); packUpdates = packManager?.getUpdateSummary?.() || packUpdates; patchUpdateStatus(); }
      else if (action === 'update-log') { openUpdateLog(); }
      else if (action === 'check-update') { if (!updates) throw new Error('当前预览未连接酒馆更新接口'); updateResult = await updates.check(); patchUpdateStatus(); }
      else if (action === 'update') {
        await ui.bridge.updateNotices.updateProgram();
      } else if (action.startsWith('workflow-')) {
        await ui.bridge.workflowTour?.start(action === 'workflow-all' ? 'all' : content.querySelector('[data-workflow-chapter]').value);
      } else if (action.startsWith('guide-')) {
        await ui.guide.start(action === 'guide-page' ? content.querySelector('[data-page-guide-chapter]').value : action.slice(6));
      }
    } catch (error) { message(action.includes('update') ? '更新检查或下载未完成，请重试。' : error.message || String(error), 'error'); }
  }

  content.addEventListener('click', handleActionClick);
  narrowSaveBar?.addEventListener('click', handleActionClick);

  const expansionControls = current => [current.masterEnabled,current.namedPlaceBodiesEnabled,current.placeExpansion?.compactBranchNames,current.skipUserLocationInput,current.layers.IN,current.layers.EX].join('|');
  let observedExpansionControls = expansionControls(settings());
  let observedQuotaScene = settings().peerQuotaScene;
  // LJ-R31-QUOTA-SYNC: quick switches carry unsaved single-category edits to the scene being left.
  function quotaEditsForScene(scene) {
    if (!quotaDrafts.size || scene !== observedQuotaScene) return;
    const current = settings();
    return Object.fromEntries([...quotaDrafts].map(([id, raw]) =>
      [id, clampPlaceCount(raw, 20, configuredForId(current, id))]));
  }
  const computeCastSubApiSig = s => JSON.stringify([
    s.castTrackingEnabled,
    s.castSourceMode,
    s.castNarrativeIdentity,
    s.castFarFloorMode,
    s.castHistoryKeepTurns,
    s.preSendSemanticMode, s.preSendSemanticTrigger, s.preSendRecentFloors, s.castOffstageCadenceFloors, s.castTimeSliceMode, s.castOffstageSettlement,
    worldSettingScope(), semanticWorldChoice(store.read(), worldSettingScope()),
    s.preSendFastSemanticTimeoutSec,
    s.subApiPresets,
    s.subApiBindings, s.subApiTaskReasoning,
    s.taskSystemPrompts,
    interfaceMode(ui),
  ]);
  let observedCastSubApiSig = computeCastSubApiSig(settings());
  let observedWrapperSignature = JSON.stringify([settings().wrapperMode, settings().wrappers, settings().wrapperProfiles]);
  const syncLocationInput = () => {
    const current = settings();
    const saved = store.read();
    const themeControl = content.querySelector('select[data-settings-common="theme"]');
    if (themeControl) themeControl.value = readThemePreference(saved);
    for (const button of content.querySelectorAll('.lj-theme-choices button')) {
      const on=button.dataset.settingsValue===readThemePreference(saved);
      button.classList.toggle('on',on);
      button.setAttribute('aria-pressed',String(on));
    }
    const pinControl = content.querySelector('[data-settings-common="pinned"]');
    if (pinControl) {
      const pinned = (saved.extensionUi?.pinned ?? saved.livingJapanUIPreferences?.panelPinned) !== false;
      pinControl.setAttribute('aria-pressed',String(pinned));
      pinControl.classList.toggle('on',pinned);
    }
    const controls = expansionControls(current);
    const controlsChanged = controls !== observedExpansionControls;
    observedExpansionControls = controls;
    if (controlsChanged) {
      expansionPreview.liveChecked = false;
      expansionPreview.liveLiving = null;
    }
    if (tab === 'favorites' && !busy) {
      const typesChanged = liveTypeIndex() !== lastPointIndex;
      if (typesChanged) {
        refreshCategoryPanel('quotas',true);
        refreshCategoryPanel('map',true);
      }
      if (cardOpen.expansion && (typesChanged || controlsChanged)) scheduleLiveExpansionPreview(readDraftExpansionSettings());
    }
    taskPromptEditor.syncPersona(current);
    const nextCastSubApiSig = computeCastSubApiSig(current);
    if (nextCastSubApiSig !== observedCastSubApiSig) {
      observedCastSubApiSig = nextCastSubApiSig;
      const modeSelect = content.querySelector('select[data-settings-common="interfaceMode"]');
      if (modeSelect && !busy) modeSelect.value = interfaceMode(ui);
      if (tab === 'api' && !busy) {
        rememberScroll();
        render(true);
        return;
      }
    }
    content.querySelectorAll('[data-settings-common][aria-pressed]').forEach(node => {
      const key = node.dataset.settingsCommon;
      if (!['masterEnabled', 'namedPlaceBodiesEnabled', 'compactBranchNames', 'skipUserLocationInput', 'preSendFastSemanticEnabled', 'castTrackingEnabled', 'diagnostics'].includes(key) && !key.startsWith('layer:')) return;
      const setting = key === 'compactBranchNames' ? current.placeExpansion?.compactBranchNames : current[key];
      const on = key.startsWith('layer:')
        ? current.layers[key.slice(6)] !== false
        : (key === 'skipUserLocationInput' || key === 'preSendFastSemanticEnabled')
          ? setting === true
          : setting !== false;
      node.setAttribute('aria-pressed', String(on)); node.classList.toggle('on', on);
    });
    if (tab==='common') showInjectionState(current.masterEnabled!==false);
    if (current.peerQuotaScene !== observedQuotaScene) {
      observedQuotaScene = current.peerQuotaScene;
      quotaDrafts.clear();
      const card = content.querySelector('[data-settings-card="quotas"]');
      if (card && !busy) {
        rememberBrowserScrolls();
        card.outerHTML = peerQuotaCardHtml(store.read().extensionUi?.mapPointVisibility);
        restoreBrowserScrolls();
      }
      if (tab === 'favorites' && cardOpen.expansion && !busy) {
        scheduleLiveExpansionPreview(readDraftExpansionSettings(), 0);
      }
      syncSaveBar();
    }
    const nextWrapperSignature = JSON.stringify([current.wrapperMode, current.wrappers, current.wrapperProfiles]);
    if (nextWrapperSignature !== observedWrapperSignature) {
      observedWrapperSignature = nextWrapperSignature;
      if (!wrapperDirty) {
        wrapperDraft = null;
        if (tab === 'common' && !busy) render(true);
      } else {
        content.querySelectorAll('select[data-settings-common="wrapperMode"]').forEach(node => { node.value = current.wrapperMode; });
      }
      syncSaveBar();
    }
  };
  let subscriptions = null;
  function activateLayout() {
    if (subscriptions) return;
    syncLocationInput();
    syncBirdSwitch();
    syncBirdScale();
    packUpdates = packManager?.getUpdateSummary?.() || packUpdates;
    updateResult = updates?.getState?.() || updateResult;
    document.addEventListener('pointerdown', onModelOutside, true);
    document.addEventListener('keydown', onModelEscape, true);
    document.addEventListener('scroll', positionModelMenu, true);
    document.defaultView?.addEventListener('resize', positionModelMenu);
    subscriptions = [
      ui.bridge.subscribe?.(syncLocationInput),
      ui.bridge.interfacePreferences?.subscribe?.(key => { if (key === 'keepBirdWithPanel') syncBirdSwitch(); else if (key === 'birdScale') syncBirdScale(); }),
      packManager?.subscribeUpdates?.(value => { packUpdates = value; patchUpdateStatus(); }),
      updates?.subscribe?.(value => { updateResult = value; patchUpdateStatus(); }),
    ];
  }
  function suspendLayout() {
    hideModelMenu();
    document.removeEventListener('pointerdown', onModelOutside, true);
    document.removeEventListener('keydown', onModelEscape, true);
    document.removeEventListener('scroll', positionModelMenu, true);
    document.defaultView?.removeEventListener('resize', positionModelMenu);
    favoritePicker.close();
    for (const stop of subscriptions || []) stop?.();
    subscriptions = null;
  }
  activateLayout();
  function destroy() {
    clearModelSource();
    quotaActions?.flush?.();
    quotaActions?.destroy?.();
    void flushExpansionCommit(true, false);
    clearTimeout(expansionPreviewTimer);
    clearTimeout(expansionCommitTimer);
    clearBackupDownload();
    suspendLayout();
    smartTooltips.destroy();
    heading?.removeEventListener('click', headingClick);
    narrowSaveBar?.remove();
    closeUpdateLog();
  }
  document.defaultView?.addEventListener('pagehide', event => { if (!event.persisted) destroy(); });
  if (renderInitially) render();
  return { render, requestLeave, openTab, destroy, hasUnsaved, activateLayout, suspendLayout, quotaEditsForScene };
}
