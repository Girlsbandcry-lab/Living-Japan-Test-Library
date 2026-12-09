import { saveAnchorDraft } from './cast-anchor-draft.js';
import { createAnchorBudgetDisplay } from './cast-anchor-request-budget.js';
import {mountWorldbookPicker} from '../ui/worldbook-picker.js';
import { subApiProfileInventory, UNBOUND_SUB_API_LABEL } from './sub-api-bindings.js';
// Phase 2 Redesigned Unified Character Permanent Anchor Modal (src/cast-anchor-modal.js)
// - Persistent top-layer <dialog data-lj-cast-anchor-modal> shell: zero innerHTML wipe on dialog, zero scroll jump,
//   backdrop click never closes or aborts streaming, '✕' hides temporarily while preserving draft & streaming progress.
// - Explicit specific top-left & bottom-left back buttons on every subview/step ("← 返回：［具体上一步名称］").
// - Fixed-height compact single-line pure-name checklist for 30+ extra reference worldbooks.
// - AI directory quick-classify (title+keys only, localStorage cached), full-text reader subpage with scrollTop restore,
//   per-character 3-slot large-area cards (auto-collapsing school/work when '无'), live SSE streaming heartbeat,
//   1-click peer reuse strip, storyName + aliases editing, zero-AI manualEdit subview, and in-place write receipt.

import { esc } from '../ui/dom.js';
import { bookTimeLocDescription, bookTimeLocField } from '../ui/book-time-loc-choice.js';
import { mountSmartTooltips, renderTipLabelHtml } from './lj-smart-tooltip.js';
import {
  listSubApiProfiles,
  normalizeSubApiBindings,
  normalizeSubApiPresets,
  resolveSubApiSlotConfig,
} from './sub-api-client.js';
import { readThemePreference } from './ui-preferences.js';
import { createAnchorViews } from './cast-anchor-modal-views.js';
import { createAnchorWorkflow } from './cast-anchor-modal-workflow.js';
import { createAnchorEvents } from './cast-anchor-modal-events.js';

export function createCastAnchorPlannerModal({
  document = globalThis.document,
  window = globalThis.window,
  store,
  getContext,
  getCatalog,
  getEngine,
  getActiveStagePlace = () => null,
  saveSettingsPatch = null,
  injectBoundCharacterWorldbook = null,
  cleanInjectedCharacterWorldbook = null,
  mountGlobalCompanionWorldbook = null,
  inspectEnvironmentReadiness = null,
  beginMapPick = null,
  beginScopePick = null,
  fetcher = globalThis.fetch,
  onSaved = null,
} = {}) {
  if (!document?.body) {
    return { open() {}, close() {}, destroy() {}, isOpen: () => false, getState: () => ({}) };
  }

  // LJ-R60A-ANCHOR-MODAL: each window keeps its own DOM and active request while temporarily hidden.
  const dom = { dialog: null, bodyScroll: null, footHost: null };
  const requests = { customSender: null, activeAbort: null };
  let envHost = null;
  let headHost = null;
  let statusHost = null;
  let tooltipCtrl = null;
  let unsubscribeStore = null;

  const scrollMemory = new Map();

  const modalState = {
    origin: 'chat', // 'chat' | 'settings'
    subView: 'overview', // 'overview' | 'manualEdit' | 'wizard' | 'reader' | 'receipt'
    resumeView: '', // LJ-R62-WIZARD-RETURN: keep the editing location when visiting saved people.
    receiptOrigin: 'overview',
    activeStep: 1, // 1 | 2 | 3
    step2Phase: 'scope', // 'scope' | 'streaming' | 'slots'
    step3Streaming: false,
    streamStats: { elapsedSec: 0, reasoningChars: 0, contentChars: 0, batchLabel: '', reasoningText: '', partialText: '', rawPartialText: '' },
    lastAiTrace: null, // { step: 2|3, reasoningText, rawText, finishReason, elapsedSec, truncated, errorMsg }
    step3MissingNames: [],

    readiness: null,
    fixingEnv: false,
    bindBookPickerOpen: false,
    bindBookDraftName: '',
    chatSignature: '',
    managedThroughFloor: null,
    deleteSelection: new Set(),
    bookContainsAnchors: false,
    confirmBookCleanup: false,
    loadingContext: false,
    loadingAreas: false,
    classifyingDir: false,
    busy: false,
    statusMessage: '',
    statusTone: 'info', // 'info' | 'ok' | 'warn' | 'error'
    warnBanner: '',

    // Active card & Worldbook catalog
    cards: [],
    primaryWorldbookLabel: '',
    forbiddenBookNames: new Set(),
    availableWorldbooks: [],
    extraLoadedBooks: [],
    extraBooksDrawerOpen: false,
    extraBooksQuery: '',
    extraBooksFilter: 'all', // 'all' | 'checked'
    pinnedExtraBookSet: null,
    wbEntries: [],
    wbByKey: new Map(),
    aiQuickTags: new Map(),
    routeGroups: [],
    pickerState: {},
    customSummaryOpen: false,
    customSummaryText: '',
    includeMainStory: false,
    includeCardBio: false,
    personaInfo: null,
    includePersona: false,
    selectedWorldKeys: new Set(),
    selectedCharKeys: new Set(),
    readingEntryKey: '',
    lastReadEntryKey: '',

    // Step 2: Scopes & Per-Character 3-Slot Large Areas
    scopeIndex: null,
    stageProjectionMode: 'project', // 'project' | 'strict'
    inlineScopeDrawerOpen: false,
    scopeQuery: '',
    scopeSortMode: 'default', // 'default' | 'phonetic_asc' | 'phonetic_desc'
    pinnedInlineScopeSet: null,
    selectedScopeIds: new Set(),
    perScopeAreaCache: new Map(),
    scopedAreas: [],
    scopedAreaByKey: new Map(),
    scopedAreaTokens: 0,
    step2PreferenceText: '',
    suggestedCharacters: [], // { name, aliasesText, profile, homeAreaKeys, schoolAreaKeys, workAreaKeys, leisureAreaKeys, prefText, recommendations }

    // Step 3: Specific Candidates & StoryName / Aliases
    batchCandidates: [],
    batchDirectoryStats: null,
    draftCharacters: [], // Active saved/accumulated anchors

    // Manual zero-AI character form
    manualDraft: null,
    manualSearchSlot: '',
    manualSearchQuery: '',
    manualSearchResults: [],

    // Receipt subview
    lastReceipt: null, // { bookName, characters, contentText }
  };

  const tip = (label, text) => renderTipLabelHtml(esc, label, text);
  const keyStorage = () => window?.localStorage || globalThis.localStorage;

  function resolveTheme() {
    const pref = readThemePreference(store?.read?.() || {});
    if (pref === 'day' || pref === 'night') return pref;
    return window?.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'night' : 'day';
  }

  function currentSettings() {
    const raw = store?.read?.()?.livingJapanSettings || {};
    return getEngine?.()?.normalizeSettings ? getEngine().normalizeSettings(raw) : raw;
  }

  function resolvePlannerApi(silent = false) {
    const ctx = getContext?.() || null;
    try { return resolveSubApiSlotConfig(currentSettings(), 'anchorPlanner', ctx, keyStorage()); }
    catch (err) { if (!silent) setStatus(err.message || String(err), 'error'); return null; }
  }

  async function updatePlannerSlotBinding(targetValue) {
    const cur = currentSettings();
    const presets = normalizeSubApiPresets(cur.subApiPresets, cur.subApi);
    const nextBindings = normalizeSubApiBindings({ ...(cur.subApiBindings || {}), anchorPlanner: targetValue }, presets, cur.subApi, subApiProfileInventory(getContext?.()));
    if (typeof saveSettingsPatch === 'function') {
      await saveSettingsPatch({ subApiBindings: nextBindings });
    } else if (store?.update) {
      await store.update(draft => {
        const s = (draft.livingJapanSettings ||= {});
        s.subApiBindings = nextBindings;
        return draft;
      });
    }
  }

  function setStatus(msg = '', tone = 'info') {
    modalState.statusMessage = String(msg || '').trim();
    modalState.statusTone = tone;
    if (statusHost) statusHost.innerHTML = renderStatusHtml();
  }

  function currentViewScrollKey() {
    if (modalState.subView === 'wizard') {
      return modalState.activeStep === 2 ? `wizard_2_${modalState.step2Phase}` : `wizard_${modalState.activeStep}`;
    }
    return modalState.subView;
  }

  function rememberScrolls() {
    if (!dom.bodyScroll) return;
    const key = currentViewScrollKey();
    const innerEntry = dom.bodyScroll.querySelector('.lj-cmodal-entry-scroll');
    const innerExtra = dom.bodyScroll.querySelector('.lj-cmodal-extra-list');
    scrollMemory.set(key, {
      body: dom.bodyScroll.scrollTop || 0,
      entry: innerEntry ? innerEntry.scrollTop : null,
      extra: innerExtra ? innerExtra.scrollTop : null,
    });
  }

  function restoreScrolls(key = currentViewScrollKey()) {
    if (!dom.bodyScroll) return;
    const saved = scrollMemory.get(key);
    if (!saved) {
      dom.bodyScroll.scrollTop = 0;
      return;
    }
    const apply = () => {
      if (!dom.bodyScroll) return;
      dom.bodyScroll.scrollTop = saved.body || 0;
      if (saved.entry !== null) {
        const innerEntry = dom.bodyScroll.querySelector('.lj-cmodal-entry-scroll');
        if (innerEntry) innerEntry.scrollTop = saved.entry;
      }
      if (saved.extra !== null) {
        const innerExtra = dom.bodyScroll.querySelector('.lj-cmodal-extra-list');
        if (innerExtra) innerExtra.scrollTop = saved.extra;
      }
    };
    apply();
    if (typeof window?.requestAnimationFrame === 'function') window.requestAnimationFrame(apply);
  }

  function getActiveMapPackLabel() {
    const cat = getCatalog?.();
    const regions = cat?.regions?.() || [];
    const avail = regions.filter(r => r && r.available !== false && r.code && r.code !== '00');
    if (!avail.length) return '首都圈／当前板块';
    const names = [...new Set(avail.map(r => r.groupName || r.name).filter(Boolean))];
    return names.slice(0, 4).join('·') + (names.length > 4 ? ` 等${names.length}地` : '');
  }

  function isAnchorCrossPack(char) {
    const path = String(char?.home?.path || char?.school?.path || char?.work?.path || char?.hangouts?.[0]?.path || '').trim();
    if (!path) return false;
    const groups = modalState.scopeIndex?.groups || [];
    if (!groups.length) return false;
    const firstSeg = path.split(/\s*[·・›/]\s*/u)[0] || '';
    if (!firstSeg) return false;
    const matchesGroup = groups.some(g => g.name && (firstSeg.includes(g.name) || g.name.includes(firstSeg)));
    if (matchesGroup) return false;
    const matchesScope = [...(modalState.scopeIndex?.scopeById?.values?.() || [])]
      .some(s => s.name && (path.includes(s.name) || firstSeg.includes(s.name)));
    return !matchesScope;
  }

  function getBackNavigation() {
    const originName = modalState.origin === 'settings' ? '常用设置' : '酒馆聊天';
    if (modalState.subView === 'overview') {
      return { label: `← 关闭弹窗，返回${originName}`, action: 'hide-modal' };
    }
    if (modalState.subView === 'manualEdit') {
      return { label: '← 返回上一步：已生效角色据点总览', action: 'go-overview' };
    }
    if (modalState.subView === 'reader') {
      return { label: '← 上一步', action: 'reader-back' };
    }
    if (modalState.subView === 'receipt') {
      return { label: '← 上一步', action: 'receipt-back' };
    }
    if (modalState.activeStep === 1) {
      return { label: '← 返回上一步：已生效角色据点总览', action: 'go-overview' };
    }
    if (modalState.activeStep === 2) {
      if (modalState.step2Phase === 'streaming') {
        return { label: '← 取消生成，返回圈选活动大地区', action: 'cancel-stream-scope' };
      }
      if (modalState.step2Phase === 'slots') {
        return { label: '← 上一步', action: 'go-step2-scope' };
      }
      return { label: '← 上一步', action: 'go-step1' };
    }
    if (modalState.step3Streaming) {
      return { label: '← 取消生成，返回修改四槽生活片区', action: 'cancel-stream-slots' };
    }
    return { label: '← 上一步', action: 'go-step2-slots' };
  }

  function getHeaderTitle() {
    if (modalState.subView === 'overview') return '角色常驻据点总览';
    if (modalState.subView === 'manualEdit') return modalState.manualDraft?.editingKey ? '手动编辑角色常驻据点' : '纯手动新建角色据点';
    if (modalState.subView === 'reader') return '世界书条目全文预览';
    if (modalState.subView === 'receipt') return '主世界书写入完成回执';
    if (modalState.activeStep === 1) return '第 ① 步：绑参考世界书 ＆ 勾角色条目';
    if (modalState.activeStep === 2) {
      return modalState.step2Phase === 'slots' ? '第 ② 步：确认各角色四槽生活片区' : '第 ② 步：圈选故事活动大地区';
    }
    return '第 ③ 步：敲定具体据点 ＆ 写入主世界书';
  }

  function buildPlannerSlotOptionsHtml() {
    const s = currentSettings();
    const presets = normalizeSubApiPresets(s.subApiPresets, s.subApi);
    const bindings = normalizeSubApiBindings(s.subApiBindings, presets, s.subApi, subApiProfileInventory(getContext?.()));
    const selected = bindings.anchorPlanner;
    const { profiles } = listSubApiProfiles(getContext?.());
    const customHtml = presets.map(p => {
      const ref = `custom:${p.id}`;
      return `<option value="${esc(ref)}"${ref === selected ? ' selected' : ''}>★ ${esc(p.name)}${p.model ? ` (${esc(p.model)})` : ''}</option>`;
    }).join('');
    const profHtml = profiles.map(p => {
      const ref = `st_profile:${p.id}`;
      return `<option value="${esc(ref)}"${ref === selected ? ' selected' : ''}>🔗 ${esc(p.rawName || p.name)}${p.model ? ` (${esc(p.model)})` : ''}</option>`;
    }).join('');
    const listed = presets.some(p => 'custom:' + p.id === selected) || profiles.some(p => 'st_profile:' + p.id === selected);
    const unavailable = listed ? '' : `<option value="${esc(selected || '')}" selected>${selected ? '（所选酒馆连接暂不可用）' : UNBOUND_SUB_API_LABEL}</option>`;
    return unavailable + (
      (customHtml ? `<optgroup label="独立副接口预设">${customHtml}</optgroup>` : '') +
      (profHtml ? `<optgroup label="酒馆已保存连接">${profHtml}</optgroup>` : '')
    );
  }

  function refreshSubApiBindings() {
    if (!dom.dialog?.open) return;
    budgets.refresh();
    const fields = dom.dialog.querySelectorAll('select[data-anchor-slot-select="anchorPlanner"]');
    if (!fields.length) return;
    const options = buildPlannerSlotOptionsHtml();
    for (const field of fields) field.innerHTML = options;
  }

  function extraInventoryBooks() {
    const primarySet = new Set(
      modalState.cards.flatMap(c => [c.primaryWorldbook, ...(c.extraWorlds || [])]).filter(Boolean)
    );
    return modalState.availableWorldbooks.filter(b => b && !primarySet.has(b));
  }

  function renderEnvBarHtml() {
    const r = modalState.readiness;
    const primary = r?.boundPrimaryBook ?? modalState.primaryWorldbookLabel;
    const hasCard = modalState.cards.length > 0;
    const isForbiddenPrimary = Boolean(
      primary && (modalState.forbiddenBookNames.has(primary) || modalState.forbiddenBookNames.has(primary.toLowerCase()))
    );

    if (hasCard && (!primary || isForbiddenPrimary)) {
      const bindable = modalState.availableWorldbooks.filter(b =>
        b && !modalState.forbiddenBookNames.has(b) && !modalState.forbiddenBookNames.has(b.toLowerCase())
      );
      return (
        `<div class="lj-cmodal-envbar is-warn">` +
          `<div class="lj-cmodal-env-copy">` +
            `<strong>⚠ 当前角色卡尚未绑定私有主世界书：</strong>` +
            `<span>可绑定酒馆已有世界书，或一键新建空白专属主世界书</span>` +
          `</div>` +
          `<div class="lj-cmodal-env-actions">` +
            (modalState.bindBookPickerOpen && bindable.length
              ? `<select class="lj-cmodal-select" data-anchor-bind-select aria-label="选择要绑定的世界书">` +
                  bindable.map(b => `<option value="${esc(b)}"${b === modalState.bindBookDraftName ? ' selected' : ''}>${esc(b)}</option>`).join('') +
                `</select>` +
                `<button type="button" class="lj-cmodal-btn is-soft" data-anchor-action="confirm-bind-existing-book" ${modalState.fixingEnv ? 'disabled' : ''}>确认绑定</button>`
              : (bindable.length
                ? `<button type="button" class="lj-cmodal-btn is-soft" data-anchor-action="toggle-bind-book-picker" ${modalState.fixingEnv ? 'disabled' : ''}>从已有世界书选一本绑定</button>`
                : '')) +
            `<button type="button" class="lj-cmodal-btn is-primary" data-anchor-action="create-and-bind-primary-book" ${modalState.fixingEnv ? 'disabled' : ''}>一键新建空白主世界书并绑定</button>` +
          `</div>` +
        `</div>`
      );
    }

    if (r?.macroState === 'slot-closed' || r?.macroState === 'unknown') {
      const issue = r.macroState === 'slot-closed'
        ? '宏条目已在书中。请在聊天补全预设里打开「World Info (↑Char)／角色定义之前」。'
        : '当前世界书未能完整读取，请重试检测。';
      return `<div class="lj-cmodal-envbar is-warn"><div class="lj-cmodal-env-copy"><strong>${esc(issue)}</strong></div>` +
        '<button type="button" class="lj-cmodal-btn" data-anchor-action="refresh-readiness">↻ 重新检测</button></div>';
    }
    if (r?.canReadWrite && (!r.hasMacro || (!r.hasTimeLoc && !r.timeLocTemplateOff))) {
      const issue = r.macroState === 'bound-inactive' ? `《${r.inactiveMacroBook}》有背景宏，但当前发言角色没有启用这本书。`
        : r.hasMacro ? '背景宏已就位，缺少启用的时间地点栏。'
        : '当前角色书和已启用的世界书里未找到开启的 {{livingjapan}} 条目。';
      const field = bookTimeLocField();
      const targets = r.timeLocTargets || {};
      const describe = (label, target) => target?.bookName ? `${label}《${target.bookName}》${bookTimeLocDescription(target)}` : '';
      const targetNote = [describe('角色书', targets.bound), describe('全局书', targets.global)].filter(Boolean).join('　');
      return (
        `<div class="lj-cmodal-envbar is-warn">` +
          `<div class="lj-cmodal-env-copy">` +
            `<strong>${esc(issue)}</strong>` +
            (targetNote ? `<span>${esc(targetNote)}</span>` : '') +
          `</div>` +
          `<div class="lj-cmodal-env-actions">` +
            `<label>${field.label} <select class="lj-cmodal-select is-mini" data-anchor-book-time-loc>${field.options.map(o => `<option value="${o.value}">${esc(o.label)}</option>`).join('')}</select></label>` +
            `<button type="button" class="lj-cmodal-btn is-primary" data-anchor-action="fix-mount-global" ${modalState.fixingEnv ? 'disabled' : ''}>一键挂载全局配套世界书</button>` +
            `<button type="button" class="lj-cmodal-btn" data-anchor-action="fix-inject-bound" ${modalState.fixingEnv || !r.boundPrimaryBook ? 'disabled' : ''}>直接补入当前角色书</button>` +
          `</div>` +
        `</div>`
      );
    }

    const regexWarnText = r?.regexWarning && typeof r.regexWarning === 'object'
      ? (r.regexWarning.hasRisk ? `检测到酒馆正则脚本「${r.regexWarning.scriptName}」可能会在发信或入库时替空 <ljworld_cast> 标签，请检查或勾选“仅改变显示”` : '')
      : (typeof r?.regexWarning === 'string' ? r.regexWarning : '');
    if (regexWarnText) {
      return (
        `<div class="lj-cmodal-envbar is-warn">` +
          `<div class="lj-cmodal-env-copy">` +
            `<strong>⚠ 全局正则提醒：</strong>` +
            `<span>${esc(regexWarnText)}</span>` +
          `</div>` +
          `<div class="lj-cmodal-env-actions">` +
            `<button type="button" class="lj-cmodal-btn" data-anchor-action="refresh-readiness">↻ 重新检测</button>` +
          `</div>` +
        `</div>`
      );
    }

    const extras = extraInventoryBooks();
    return (
      `<div class="lj-cmodal-envbar is-ok">` +
        `<div class="lj-cmodal-env-copy">` +
          `<strong class="is-ok">● 环境就绪</strong>` +
          `<span>当前卡主世界书：<b>${esc(primary || '随保存自动创建')}</b></span>` +
          `<span>· 额外参考书：<b>已绑 ${modalState.extraLoadedBooks.length} / ${extras.length} 本</b></span>` +
          `<span>· 当前地图：<b>${esc(getActiveMapPackLabel())}</b></span>` +
        `</div>` +
      `</div>`
    );
  }

  function renderHeaderHtml() {
    const overviewButton = modalState.subView === 'overview' ? '' :
      '<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="show-saved-characters">← 回到已存角色</button>';
    const wizardNav = modalState.subView === 'wizard'
      ? `<div class="lj-cmodal-steps" role="tablist" aria-label="选址三步引导">` +
          `<button type="button" class="${modalState.activeStep === 1 ? 'is-on' : ''}" data-anchor-action="goto-step" data-step="1">① 绑参考书＆勾条目</button>` +
          `<button type="button" class="${modalState.activeStep === 2 ? 'is-on' : ''}" data-anchor-action="goto-step" data-step="2">② 圈地区＆分四槽片区</button>` +
          `<button type="button" class="${modalState.activeStep === 3 ? 'is-on' : ''}" data-anchor-action="goto-step" data-step="3" ${!modalState.batchCandidates.length && !modalState.draftCharacters.length ? 'disabled' : ''}>③ 敲定据点写入</button>` +
        `</div>`
      : '';

    return (
      `<div class="lj-cmodal-head-top">` +
        overviewButton +
        `<h1 id="lj-cmodal-heading" class="lj-cmodal-title">${esc(getHeaderTitle())}</h1>` +
        `<div class="lj-cmodal-head-right">` +
          `<label class="lj-cmodal-slot-picker">` +
            `<span>选址渠道</span>` +
            `<select class="lj-cmodal-select" data-anchor-slot-select="anchorPlanner" aria-label="选址副接口预设">${buildPlannerSlotOptionsHtml()}</select>` +
          `</label>` +
          `<button type="button" class="lj-cmodal-close" data-anchor-action="hide-modal" title="暂收窗口（草稿与进度完整保留）" aria-label="关闭窗口">✕</button>` +
        `</div>` +
      `</div>` +
      wizardNav
    );
  }

  function renderStatusHtml() {
    let html = '';
    if (modalState.warnBanner) {
      html += `<div class="lj-cmodal-alert" data-tone="warn"><strong>地区提示：</strong>${esc(modalState.warnBanner)}</div>`;
    }
    if (modalState.statusMessage) {
      html += `<div class="lj-cmodal-alert" data-tone="${esc(modalState.statusTone)}" role="status">${esc(modalState.statusMessage)}</div>`;
    }
    return html;
  }

  const views = createAnchorViews({
    modalState, beginScopePick, tip, currentSettings, isAnchorCrossPack, getBackNavigation,
    extraInventoryBooks,
  });
  const workflow = createAnchorWorkflow({
    modalState, dom, requests, document, getContext, getCatalog, getEngine, getActiveStagePlace,
    inspectEnvironmentReadiness, fetcher, onSaved, keyStorage, currentSettings, resolvePlannerApi,
    setStatus, currentViewScrollKey, rememberScrolls, restoreScrolls, render, updateStreamingDomInPlace,
  });
  const budgets = createAnchorBudgetDisplay(dom, workflow.previewRequest);
  const events = createAnchorEvents({
    modalState, dom, requests, views, workflow, document, getContext, injectBoundCharacterWorldbook,
    cleanInjectedCharacterWorldbook, mountGlobalCompanionWorldbook, beginMapPick, beginScopePick, onSaved,
    currentSettings, updatePlannerSlotBinding, setStatus, rememberScrolls, restoreScrolls, render, close,
  });

  function persistDraft() {
    if (modalState.catalogReady) saveAnchorDraft(modalState, keyStorage());
  }

  function render({ preserveScroll = true } = {}) {
    if (!dom.dialog) return;
    persistDraft();
    if (preserveScroll) rememberScrolls();
    dom.dialog.dataset.theme = resolveTheme();
    envHost.innerHTML = renderEnvBarHtml();
    headHost.innerHTML = renderHeaderHtml();
    statusHost.innerHTML = renderStatusHtml();

    let viewOut;
    if (modalState.loadingContext) {
      const back = getBackNavigation();
      viewOut = {
        body: `<div class="lj-cmodal-empty-box"><strong>正在读取当前角色卡与世界书目录…</strong></div>`,
        foot: `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>`,
      };
    } else if (modalState.subView === 'manualEdit') {
      viewOut = views.renderManualEditBodyAndFoot();
    } else if (modalState.subView === 'reader') {
      viewOut = views.renderReaderBodyAndFoot();
    } else if (modalState.subView === 'receipt') {
      viewOut = views.renderReceiptBodyAndFoot();
    } else if (modalState.subView === 'wizard') {
      if (modalState.activeStep === 1) viewOut = views.renderWizardStep1BodyAndFoot();
      else if (modalState.activeStep === 2) viewOut = views.renderWizardStep2BodyAndFoot();
      else viewOut = views.renderWizardStep3BodyAndFoot();
    } else {
      viewOut = views.renderOverviewBodyAndFoot();
    }

    dom.bodyScroll.innerHTML = viewOut.body;
    dom.footHost.innerHTML = viewOut.foot;
    budgets.refresh();
    const picker = dom.bodyScroll.querySelector('[data-anchor-worldbook-picker]');
    if (picker) mountWorldbookPicker(picker, {
      entries:modalState.wbEntries,tags:modalState.aiQuickTags,state:modalState.pickerState,busy:modalState.classifyingDir,
      purposes:[['char','排角色'],['world','世界观']],
      getPurpose:e=>modalState.selectedCharKeys.has(e.entryKey)?'char':modalState.selectedWorldKeys.has(e.entryKey)?'world':'',
      setPurpose:(e,value)=>{
        modalState.selectedCharKeys.delete(e.entryKey); modalState.selectedWorldKeys.delete(e.entryKey);
        if(value==='world') modalState.selectedWorldKeys.add(e.entryKey);
        if(value==='char') modalState.selectedCharKeys.add(e.entryKey);
      },
      onSelectionChange:()=>{persistDraft();dom.footHost.innerHTML=views.renderWizardStep1BodyAndFoot().foot;},
      onClassify:forceRefresh=>workflow.runAiQuickClassify({forceRefresh}),
      onRead:e=>{
        rememberScrolls();modalState.readingEntryKey=e.entryKey;modalState.lastReadEntryKey=e.entryKey;
        modalState.subView='reader';render({preserveScroll:false});
      },
    });
    if (preserveScroll) restoreScrolls();
    else dom.bodyScroll.scrollTop = 0;
  }

  function updateStreamingDomInPlace(progress) {
    modalState.streamStats = {
      elapsedSec: progress.elapsedSec || 0,
      reasoningChars: progress.reasoningChars || 0,
      contentChars: progress.contentChars || 0,
      batchLabel: progress.batchLabel || '',
      reasoningText: String(progress.reasoningText || ''),
      partialText: String(progress.partialText || '').slice(-1600),
      rawPartialText: String(progress.rawPartialText || ''),
    };
    if (!dom.bodyScroll) return;
    const statsEl = dom.bodyScroll.querySelector('[data-stream-stats]');
    if (statsEl) {
      statsEl.textContent = `已耗时 ${modalState.streamStats.elapsedSec}s · 思考 ${modalState.streamStats.reasoningChars} 字 · 已接收输出 ${modalState.streamStats.contentChars} 字`;
    }
    const thinkSummaryEl = dom.bodyScroll.querySelector('[data-stream-think-summary]');
    if (thinkSummaryEl) {
      thinkSummaryEl.textContent = `💭 点击查看实时思考过程 / 思维链（已接收 ${modalState.streamStats.reasoningChars} 字）`;
    }
    const thinkPreEl = dom.bodyScroll.querySelector('[data-stream-think-pre]');
    if (thinkPreEl) {
      thinkPreEl.textContent = modalState.streamStats.reasoningText || '正在等待模型思考流（若当前模型未返回思维链字段则此处为空）…';
      if (thinkPreEl.closest('details')?.open) {
        thinkPreEl.scrollTop = thinkPreEl.scrollHeight;
      }
    }
    const preEl = dom.bodyScroll.querySelector('[data-stream-preview]');
    if (preEl) {
      preEl.textContent = modalState.streamStats.partialText
        || (modalState.streamStats.reasoningChars > 0 ? '模型正在内部思考中，可展开上方折叠栏查看实时思维链…' : '正在等待副接口首字响应…');
      preEl.scrollTop = preEl.scrollHeight;
    }
  }

  function ensureDialog() {
    if (dom.dialog && document.body.contains(dom.dialog)) return dom.dialog;
    dom.dialog = document.createElement('dialog');
    dom.dialog.id = 'living-japan-anchor-dialog';
    dom.dialog.className = 'lj-anchor-dialog';
    dom.dialog.setAttribute('data-lj-cast-anchor-modal', 'true');
    dom.dialog.setAttribute('aria-labelledby', 'lj-cmodal-heading');

    const shell = document.createElement('div');
    shell.className = 'lj-cmodal-shell';
    envHost = document.createElement('div');
    envHost.className = 'lj-cmodal-env-slot';
    headHost = document.createElement('header');
    headHost.className = 'lj-cmodal-head';
    statusHost = document.createElement('div');
    statusHost.className = 'lj-cmodal-status-slot';
    dom.bodyScroll = document.createElement('div');
    dom.bodyScroll.className = 'lj-cmodal-body lj-cast-scroll';
    dom.footHost = document.createElement('footer');
    dom.footHost.className = 'lj-cmodal-foot';

    shell.append(envHost, headHost, statusHost, dom.bodyScroll, dom.footHost);
    dom.dialog.appendChild(shell);
    document.body.appendChild(dom.dialog);

    tooltipCtrl = mountSmartTooltips(dom.dialog, { container: dom.dialog });

    // Prevent Esc or backdrop click from aborting streaming or wiping drafts!
    dom.dialog.addEventListener('cancel', ev => {
      ev.preventDefault();
      close({ preserveProgress: true });
    });
    dom.dialog.addEventListener('click', ev => {
      if (ev.target === dom.dialog) {
        // Explicit Rule: clicking outside backdrop NEVER closes or loses streaming progress
        return;
      }
      void events.handleClick(ev);
    });
    dom.dialog.addEventListener('input', ev => { events.handleInput(ev); persistDraft(); });
    dom.dialog.addEventListener('input', event => {
      if (event.target.matches('[data-step2-pref], [data-step2-char-pref], [data-step2-alias]')) budgets.refresh();
    });
    dom.dialog.addEventListener('click', budgets.click);
    dom.dialog.addEventListener('change', ev => { void events.handleChange(ev).finally(persistDraft); });
    dom.dialog.addEventListener('compositionend', ev => {
      if (ev.target?.dataset?.manualPlaceSearch) {
        void workflow.runManualPlaceSearch(ev.target.value);
      }
    });

    return dom.dialog;
  }

  async function open({ initialView, origin, customSender = null } = {}) {
    if (customSender) requests.customSender = customSender;
    if (origin === 'settings' || origin === 'chat') modalState.origin = origin;
    ensureDialog();

    if (!unsubscribeStore && store?.subscribe) {
      unsubscribeStore = store.subscribe(() => {
        if (!dom.dialog?.open) return;
        dom.dialog.dataset.theme = resolveTheme();
      });
    }

    if (!dom.dialog.open) dom.dialog.showModal();
    setStatus('', 'info');
    await workflow.refreshChatCardContext({ preserveExistingDraft: true, initialView });
  }

  function close({ preserveProgress = false } = {}) {
    persistDraft();
    rememberScrolls();
    if (!preserveProgress && requests.activeAbort) {
      requests.activeAbort.abort();
      requests.activeAbort = null;
      modalState.busy = false;
      modalState.step3Streaming = false;
      if (modalState.step2Phase === 'streaming') modalState.step2Phase = 'scope';
    }
    if (dom.dialog?.open) dom.dialog.close();
  }

  function destroy() {
    close({ preserveProgress: false });
    budgets.stop();
    tooltipCtrl?.destroy();
    tooltipCtrl = null;
    unsubscribeStore?.();
    unsubscribeStore = null;
    dom.dialog?.remove();
    dom.dialog = null;
  }

  return {
    open,
    close,
    destroy,
    isOpen: () => Boolean(dom.dialog?.open),
    getState: () => modalState,
    refreshSubApiBindings,
  };
}
