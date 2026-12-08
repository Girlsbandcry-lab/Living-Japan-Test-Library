// Phase 2 Redesigned Unified Character Permanent Anchor Modal (src/cast-anchor-modal.js)
// - Persistent top-layer <dialog data-lj-cast-anchor-modal> shell: zero innerHTML wipe on dialog, zero scroll jump,
//   backdrop click never closes or aborts streaming, '✕' hides temporarily while preserving draft & streaming progress.
// - Explicit specific top-left & bottom-left back buttons on every subview/step ("← 返回：［具体上一步名称］").
// - Fixed-height compact single-line pure-name checklist for 30+ extra reference worldbooks.
// - AI directory quick-classify (title+keys only, localStorage cached), full-text reader subpage with scrollTop restore,
//   per-character 3-slot large-area cards (auto-collapsing school/work when '无'), live SSE streaming heartbeat,
//   1-click peer reuse strip, storyName + aliases editing, zero-AI manualEdit subview, and in-place write receipt.

import {
  comparePhoneticHeadNames,
  estimateEntryTokens,
  readCharacterWorldbookCatalog,
} from './cast-character-reader.js';
import {
  aiQuickClassifyWorldbookEntries,
  bindOrCreatePrimaryWorldbookForActiveCard,
  buildStandardAnchorPath,
  clearAllAnchorsFromPrimaryWorldbook,
  collectForbiddenSharedWorldbookNames,
  inspectSpatialRegionScopes,
  loadLargeAreasForScopes,
  materializeCandidateSelection,
  mergeCharacterAnchors,
  promoteHomeAnchorEntity,
  proposeCharacterAnchorCandidates,
  sanitizePlainNote,
  saveAnchorsToCharacterPrimaryWorldbook,
  suggestCharacterLargeAreas,
} from './cast-anchor-planner.js';
import { mountSmartTooltips, renderTipLabelHtml } from './lj-smart-tooltip.js';
import {
  listSubApiProfiles,
  normalizeSubApiBindings,
  normalizeSubApiPresets,
  resolveSubApiSlotConfig,
} from './sub-api-client.js';
import { readThemePreference } from './ui-preferences.js';
import { foldSmartKey } from './smart-name-folding.js';

function esc(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function splitAliases(raw) {
  if (Array.isArray(raw)) return raw.map(s => String(s || '').trim()).filter(Boolean);
  return String(raw || '')
    .split(/[,，、/／;；]+/u)
    .map(s => s.trim())
    .filter(Boolean);
}

function cloneAnchor(c) {
  const aliases = splitAliases(c?.aliases);
  return {
    name: String(c?.name || '').trim(),
    ...(aliases.length ? { aliases } : {}),
    ...(c?.isPlayerPersona ? { isPlayerPersona: true } : {}),
    profile: String(c?.profile || '').trim(),
    home: c?.home ? { ...c.home } : null,
    workKind: c?.workOrSchool
      ? (c.workKind === '学校' ? '学校' : '工作')
      : (c?.workKind === '学校' || c?.workKind === '工作' ? c.workKind : '无'),
    workOrSchool: c?.workOrSchool ? { ...c.workOrSchool } : null,
    hangouts: Array.isArray(c?.hangouts) ? c.hangouts.filter(Boolean).slice(0, 2).map(h => ({ ...h })) : [],
  };
}

function formatTokens(tokens) {
  const n = Math.max(0, Math.round(Number(tokens) || 0));
  if (n < 1000) return `${n}t`;
  if (n < 10000) return `${(n / 1000).toFixed(1)}k t`;
  return `${(n / 10000).toFixed(2)}万 t`;
}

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

  let dialog = null;
  let envHost = null;
  let headHost = null;
  let statusHost = null;
  let bodyScroll = null;
  let footHost = null;
  let tooltipCtrl = null;
  let customSenderOverride = null;
  let activeAbort = null;
  let unsubscribeStore = null;
  let areaLoadSeq = 0;
  let manualSearchSeq = 0;

  const scrollMemory = new Map();

  const modalState = {
    origin: 'chat', // 'chat' | 'settings'
    subView: 'overview', // 'overview' | 'manualEdit' | 'wizard' | 'reader' | 'receipt'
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
    classifyProgressText: '',
    routeGroups: [],
    wbFilter: 'all', // 'all' | 'selected' | 'world' | 'character' | 'ai:<tag>'
    wbSortMode: 'default', // 'default' | 'phonetic_asc' | 'phonetic_desc' | 'core_asc'
    wbQuery: '',
    batchMenuOpen: false,
    customSummaryOpen: false,
    customSummaryText: '',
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
    suggestedCharacters: [], // { name, aliasesText, workKind, profile, homeAreaKeys, workAreaKeys, leisureAreaKeys, prefText, recommendations }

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

  function resolvePlannerApi() {
    const ctx = getContext?.() || null;
    return resolveSubApiSlotConfig(currentSettings(), 'anchorPlanner', ctx, keyStorage());
  }

  async function updatePlannerSlotBinding(targetValue) {
    const cur = currentSettings();
    const presets = normalizeSubApiPresets(cur.subApiPresets, cur.subApi);
    const nextBindings = normalizeSubApiBindings({ ...(cur.subApiBindings || {}), anchorPlanner: targetValue }, presets, cur.subApi);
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
    if (!bodyScroll) return;
    const key = currentViewScrollKey();
    const innerEntry = bodyScroll.querySelector('.lj-cmodal-entry-scroll');
    const innerExtra = bodyScroll.querySelector('.lj-cmodal-extra-list');
    scrollMemory.set(key, {
      body: bodyScroll.scrollTop || 0,
      entry: innerEntry ? innerEntry.scrollTop : null,
      extra: innerExtra ? innerExtra.scrollTop : null,
    });
  }

  function restoreScrolls(key = currentViewScrollKey()) {
    if (!bodyScroll) return;
    const saved = scrollMemory.get(key);
    if (!saved) {
      bodyScroll.scrollTop = 0;
      return;
    }
    const apply = () => {
      if (!bodyScroll) return;
      bodyScroll.scrollTop = saved.body || 0;
      if (saved.entry !== null) {
        const innerEntry = bodyScroll.querySelector('.lj-cmodal-entry-scroll');
        if (innerEntry) innerEntry.scrollTop = saved.entry;
      }
      if (saved.extra !== null) {
        const innerExtra = bodyScroll.querySelector('.lj-cmodal-extra-list');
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
    const path = String(char?.home?.path || char?.workOrSchool?.path || char?.hangouts?.[0]?.path || '').trim();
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
      return { label: '← 返回第 ① 步：世界书条目列表（保持原滚动位置）', action: 'reader-back' };
    }
    if (modalState.subView === 'receipt') {
      return { label: '← 返回第 ③ 步：继续微调具体据点', action: 'receipt-back' };
    }
    if (modalState.activeStep === 1) {
      return { label: '← 返回上一步：已生效角色据点总览', action: 'go-overview' };
    }
    if (modalState.activeStep === 2) {
      if (modalState.step2Phase === 'streaming') {
        return { label: '← 取消生成，返回圈选活动大地区', action: 'cancel-stream-scope' };
      }
      if (modalState.step2Phase === 'slots') {
        return { label: '← 返回上一步：重新圈选活动大地区', action: 'go-step2-scope' };
      }
      return { label: '← 返回第 ① 步：修改参考世界书与条目', action: 'go-step1' };
    }
    if (modalState.step3Streaming) {
      return { label: '← 取消生成，返回修改三槽生活片区', action: 'cancel-stream-slots' };
    }
    return { label: '← 返回第 ② 步：修改各角色活动片区', action: 'go-step2-slots' };
  }

  function getHeaderTitle() {
    if (modalState.subView === 'overview') return '角色常驻据点总览';
    if (modalState.subView === 'manualEdit') return modalState.manualDraft?.editingKey ? '手动编辑角色常驻据点' : '纯手动新建角色据点';
    if (modalState.subView === 'reader') return '世界书条目全文预览';
    if (modalState.subView === 'receipt') return '主世界书写入完成回执';
    if (modalState.activeStep === 1) return '第 ① 步：绑参考世界书 ＆ 勾角色条目';
    if (modalState.activeStep === 2) {
      return modalState.step2Phase === 'slots' ? '第 ② 步：确认各角色三槽生活片区' : '第 ② 步：圈选故事活动大地区';
    }
    return '第 ③ 步：敲定具体据点 ＆ 写入主世界书';
  }

  function buildPlannerSlotOptionsHtml() {
    const s = currentSettings();
    const presets = normalizeSubApiPresets(s.subApiPresets, s.subApi);
    const bindings = normalizeSubApiBindings(s.subApiBindings, presets, s.subApi);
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
    if (!customHtml && !profHtml) {
      return `<option value="">未建副接口预设（可纯手动排点）</option>`;
    }
    return (
      (customHtml ? `<optgroup label="独立副接口预设">${customHtml}</optgroup>` : '') +
      (profHtml ? `<optgroup label="酒馆已保存连接">${profHtml}</optgroup>` : '')
    );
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
    if (r?.canReadWrite && (!r.hasMacro || !r.hasTimeLoc)) {
      const issue = r.macroState === 'bound-inactive' ? `《${r.inactiveMacroBook}》有背景宏，但当前发言角色没有启用这本书。`
        : r.hasMacro ? '背景宏已就位，缺少启用的时间地点栏。'
        : '当前角色书和已启用的世界书里未找到开启的 {{livingjapan}} 条目。';
      return (
        `<div class="lj-cmodal-envbar is-warn">` +
          `<div class="lj-cmodal-env-copy">` +
            `<strong>${esc(issue)}</strong>` +
          `</div>` +
          `<div class="lj-cmodal-env-actions">` +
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
        `<div class="lj-cmodal-env-actions">` +
          (primary && typeof cleanInjectedCharacterWorldbook === 'function'
            ? `<button type="button" class="lj-cmodal-btn is-danger-subtle" data-anchor-action="clean-injected-wb" title="仅清理本扩展写入的常驻据点或宏条目，绝不碰作者原有设定条目">一键清理本扩展注入条目</button>`
            : '') +
        `</div>` +
      `</div>`
    );
  }

  function renderHeaderHtml() {
    const back = getBackNavigation();
    const wizardNav = modalState.subView === 'wizard'
      ? `<div class="lj-cmodal-steps" role="tablist" aria-label="选址三步引导">` +
          `<button type="button" class="${modalState.activeStep === 1 ? 'is-on' : ''}" data-anchor-action="goto-step" data-step="1">① 绑参考书＆勾条目</button>` +
          `<button type="button" class="${modalState.activeStep === 2 ? 'is-on' : ''}" data-anchor-action="goto-step" data-step="2">② 圈地区＆分三槽片区</button>` +
          `<button type="button" class="${modalState.activeStep === 3 ? 'is-on' : ''}" data-anchor-action="goto-step" data-step="3" ${!modalState.batchCandidates.length && !modalState.draftCharacters.length ? 'disabled' : ''}>③ 敲定据点写入</button>` +
        `</div>`
      : '';

    return (
      `<div class="lj-cmodal-head-top">` +
        `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>` +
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

  function formatSlotDisplay(slotObj) {
    if (!slotObj?.path) return '未设置';
    const tail = String(slotObj.placeName || slotObj.path.split('·').at(-1) || slotObj.path).trim();
    if (slotObj.storyName && slotObj.storyName !== tail) {
      return `<b>${esc(slotObj.storyName)}</b> <span class="lj-cmodal-muted">（实景：${esc(slotObj.path)}${slotObj.note ? ` · ${esc(slotObj.note)}` : ''}）</span>`;
    }
    return `<b>${esc(slotObj.path)}</b>${slotObj.note ? ` <span class="lj-cmodal-muted">（${esc(slotObj.note)}）</span>` : ''}`;
  }

  function renderOverviewBodyAndFoot() {
    const extras = extraInventoryBooks();
    const list = modalState.draftCharacters;
    const cardsHtml = list.length
      ? `<div class="lj-cmodal-anchor-grid">` +
          list.map((c, idx) => {
            const crossPack = isAnchorCrossPack(c);
            const aliasList = splitAliases(c.aliases);
            return (
              `<article class="lj-cmodal-char-card${crossPack ? ' is-cross-pack' : ''}" data-char-index="${idx}">` +
                `<div class="lj-cmodal-char-head">` +
                  `<div class="lj-cmodal-char-title">` +
                    `<strong>${esc(c.name)}</strong>` +
                    (aliasList.length ? `<span class="lj-cmodal-pill">简称：${esc(aliasList.join('、'))}</span>` : '') +
                    (c.isPlayerPersona ? `<span class="lj-cmodal-pill is-ok">玩家角色</span>` : '') +
                    (crossPack ? `<span class="lj-cmodal-pill is-muted" title="该角色据点属于其他地区包，已完整保留不误删">非当前地图区域</span>` : '') +
                  `</div>` +
                  `<div class="lj-cmodal-char-btns">` +
                    `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="open-manual-edit" data-char-idx="${idx}">编辑</button>` +
                    `<button type="button" class="lj-cmodal-btn is-mini is-danger-subtle" data-anchor-action="delete-overview-char" data-char-idx="${idx}">删除</button>` +
                  `</div>` +
                `</div>` +
                `<div class="lj-cmodal-slot-line">` +
                  `<span class="lj-cmodal-slot-copy">🏠 住处：${formatSlotDisplay(c.home)}</span>` +
                  `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="overview-map-pick" data-char-idx="${idx}" data-slot="home">去地图换点 ↗</button>` +
                `</div>` +
                (c.workKind !== '无' && c.workOrSchool?.path
                  ? `<div class="lj-cmodal-slot-line">` +
                      `<span class="lj-cmodal-slot-copy">${c.workKind === '学校' ? '🏫 学校' : '🏢 工作'}：${formatSlotDisplay(c.workOrSchool)}</span>` +
                      `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="overview-map-pick" data-char-idx="${idx}" data-slot="work">去地图换点 ↗</button>` +
                    `</div>`
                  : '') +
                (c.hangouts?.length
                  ? c.hangouts.map((h, hIdx) =>
                      `<div class="lj-cmodal-slot-line">` +
                        `<span class="lj-cmodal-slot-copy">☕ 常去${c.hangouts.length > 1 ? hIdx + 1 : ''}：${formatSlotDisplay(h)}</span>` +
                        `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="overview-map-pick" data-char-idx="${idx}" data-slot="hangout:${hIdx}">去地图换点 ↗</button>` +
                      `</div>`
                    ).join('')
                  : '') +
              `</article>`
            );
          }).join('') +
        `</div>`
      : `<div class="lj-cmodal-empty-box">` +
          `<strong>当前角色卡尚未写入常驻据点（住处／学校或工作／常去处）</strong>` +
          `<p>点击右下主按钮进入「AI 三步引导选址」，或使用上方「＋ 纯手动建角色」零 AI 直接去地图挑点写入。</p>` +
        `</div>`;

    const body =
      `<div class="lj-cmodal-overview-tools">` +
        `<button type="button" class="lj-cmodal-btn" data-anchor-action="jump-extra-books">📘 绑定额外参考世界书（已绑 ${modalState.extraLoadedBooks.length} / 共 ${extras.length} 本）</button>` +
        `<button type="button" class="lj-cmodal-btn is-soft" data-anchor-action="open-manual-create">＋ 纯手动建角色（零 AI 直选地图）</button>` +
      `</div>` +
      cardsHtml;

    const back = getBackNavigation();
    const foot =
      `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>` +
      `<button type="button" class="lj-cmodal-btn is-primary lj-cmodal-cta" data-anchor-action="enter-wizard">✦ 进入 AI 三步引导选址 →</button>`;

    return { body, foot };
  }

  function renderManualEditBodyAndFoot() {
    const d = modalState.manualDraft || {
      editingKey: '',
      name: '',
      aliasesText: '',
      workKind: '学校',
      home: { path: '', placeName: '', storyName: '', note: '' },
      work: { path: '', placeName: '', storyName: '', note: '' },
      hangout: { path: '', placeName: '', storyName: '', note: '' },
    };
    const slotDefs = [
      ['home', '🏠 住处（小生活带／住宅街区／站前）', d.home, '例：雪乃的海滨高层公寓', '例：离站步行六分钟的高层公寓'],
      ...(d.workKind !== '无'
        ? [['work', d.workKind === '学校' ? '🏫 学校（实名高校或虚构校名投影点）' : '🏢 工作地点', d.work, d.workKind === '学校' ? '故事内校名（例：总武高中）' : '故事内单位名', '例：高二就读／社团活动室']]
        : []),
      ['hangout', '☕ 常去处（书店／咖啡馆／公园／商场等）', d.hangout, '故事内称呼（选填）', '例：放学后顺路看书买红茶'],
    ];

    const slotCardsHtml = slotDefs.map(([slotKey, title, slotObj, storyPh, notePh]) => {
      const searchingThis = modalState.manualSearchSlot === slotKey;
      return (
        `<section class="lj-cmodal-card">` +
          `<div class="lj-cmodal-slot-card-head">` +
            `<div>` +
              `<strong>${esc(title)}</strong>` +
              `<div class="lj-cmodal-slot-bound">${slotObj?.path ? `已选实景路径：<b>${esc(slotObj.path)}</b>` : '<span class="lj-cmodal-muted">尚未选定地图点位，请点右侧去地图挑点或直接搜索</span>'}</div>` +
            `</div>` +
            `<div class="lj-cmodal-char-btns">` +
              `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="toggle-manual-search" data-slot="${slotKey}">${searchingThis ? '收起快搜' : '快搜地点'}</button>` +
              `<button type="button" class="lj-cmodal-btn is-soft" data-anchor-action="manual-map-pick" data-slot="${slotKey}">🗺 去地图／地区页挑点 ↗</button>` +
            `</div>` +
          `</div>` +
          (searchingThis
            ? `<div class="lj-cmodal-inline-search">` +
                `<input type="search" class="lj-cmodal-input" data-manual-place-search="${slotKey}" value="${esc(modalState.manualSearchQuery)}" placeholder="输入地点或街区名称直接检索（不含日文原名）…" aria-label="检索地图地点" />` +
                `<div class="lj-cmodal-inline-results" data-manual-search-results="${slotKey}">` +
                  (modalState.manualSearchResults.length
                    ? modalState.manualSearchResults.map((item, rIdx) =>
                        `<button type="button" class="lj-cmodal-search-hit" data-anchor-action="pick-manual-search-hit" data-slot="${slotKey}" data-hit-idx="${rIdx}">` +
                          `<strong>${esc(item.name || item.label)}</strong>` +
                          `<small>${esc(item.displayType || item.type || '')}</small>` +
                        `</button>`
                      ).join('')
                    : `<div class="lj-cmodal-muted" style="padding:4px 2px;font-size:12px;">输入关键词即可从当前地图包检索点位</div>`) +
                `</div>` +
              `</div>`
            : '') +
          `<div class="lj-cmodal-two-col">` +
            `<label class="lj-cmodal-field"><span>${tip('故事内称呼（选填）', '若故事使用架空校名或专属称呼（如“总武高中”），填在这里；聊天提到该故事称呼时即可对上此真实地图点位。')}</span><input type="text" class="lj-cmodal-input" data-manual-slot-field="${slotKey}:storyName" value="${esc(slotObj?.storyName || '')}" placeholder="${esc(storyPh)}" /></label>` +
            `<label class="lj-cmodal-field"><span>形态或习惯备注（选填）</span><input type="text" class="lj-cmodal-input" data-manual-slot-field="${slotKey}:note" value="${esc(slotObj?.note || '')}" placeholder="${esc(notePh)}" /></label>` +
          `</div>` +
        `</section>`
      );
    }).join('');

    const body =
      `<section class="lj-cmodal-card">` +
        `<div class="lj-cmodal-three-col">` +
          `<label class="lj-cmodal-field"><span>角色标准全名（必填）</span><input type="text" class="lj-cmodal-input" data-manual-field="name" value="${esc(d.name)}" placeholder="例：雪之下雪乃" /></label>` +
          `<label class="lj-cmodal-field"><span>${tip('故事内常用简称（逗号分隔）', '填写后，聊天气泡或尾签无论写简称“雪乃”还是全名“雪之下雪乃”，都会自动合并为同一角色。')}</span><input type="text" class="lj-cmodal-input" data-manual-field="aliasesText" value="${esc(d.aliasesText)}" placeholder="例：雪乃, 雪之下" /></label>` +
          `<div class="lj-cmodal-field"><span>日常身份（切「无」自动收起学校/工作栏）</span>` +
            `<div class="lj-cmodal-seg">` +
              [['学校', '学校'], ['工作', '工作'], ['无', '无校/职']].map(([val, lbl]) =>
                `<button type="button" class="${d.workKind === val ? 'is-on' : ''}" data-anchor-action="set-manual-workkind" data-kind="${val}">${esc(lbl)}</button>`
              ).join('') +
            `</div>` +
          `</div>` +
        `</div>` +
      `</section>` +
      slotCardsHtml;

    const back = getBackNavigation();
    const foot =
      `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>` +
      `<button type="button" class="lj-cmodal-btn is-primary lj-cmodal-cta" data-anchor-action="save-manual-char" ${modalState.busy ? 'disabled' : ''}>✓ 保存此角色并写入主世界书</button>`;

    return { body, foot };
  }

  function filteredStep1Entries() {
    const q = modalState.wbQuery.trim().toLowerCase();
    const f = modalState.wbFilter;
    const filtered = modalState.wbEntries.filter(e => {
      if (e.disable && !modalState.selectedWorldKeys.has(e.entryKey) && !modalState.selectedCharKeys.has(e.entryKey)) {
        return false;
      }
      const aiTag = modalState.aiQuickTags.get(e.entryKey) || '';
      if (f === 'selected' && !modalState.selectedWorldKeys.has(e.entryKey) && !modalState.selectedCharKeys.has(e.entryKey)) return false;
      if (f === 'world' && !modalState.selectedWorldKeys.has(e.entryKey)) {
        const isWorldMatch = aiTag
          ? (aiTag === '世界观舞台' || aiTag === '地点与场景')
          : e.role === 'world';
        if (!isWorldMatch) return false;
      }
      if (f === 'character' && !modalState.selectedCharKeys.has(e.entryKey)) {
        const isCharMatch = aiTag
          ? (aiTag === '核心角色' || aiTag === '配角与关系')
          : e.role === 'character';
        if (!isCharMatch) return false;
      }
      if (f.startsWith('ai:')) {
        const wantTag = f.slice(3);
        if (aiTag !== wantTag) return false;
      }
      if (q) {
        const hay = `${e.title} ${e.bookName} ${(e.keys || []).join(' ')} ${aiTag}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sortMode = modalState.wbSortMode || 'default';
    if (sortMode === 'phonetic_asc') {
      return [...filtered].sort((a, b) => comparePhoneticHeadNames(a.title, b.title, 'asc'));
    }
    if (sortMode === 'phonetic_desc') {
      return [...filtered].sort((a, b) => comparePhoneticHeadNames(a.title, b.title, 'desc'));
    }
    if (sortMode === 'core_asc') {
      return [...filtered].sort((a, b) => comparePhoneticHeadNames(a.title, b.title, 'asc', { stripRoutePrefix: true }));
    }
    return filtered;
  }

  function renderExtraBooksChecklistRowsHtml() {
    const extras = extraInventoryBooks();
    const q = modalState.extraBooksQuery.trim().toLowerCase();
    const checkedSet = new Set(modalState.extraLoadedBooks);
    const pinnedSet = modalState.pinnedExtraBookSet instanceof Set ? modalState.pinnedExtraBookSet : checkedSet;
    const filtered = extras
      .filter(name => (modalState.extraBooksFilter !== 'checked' || checkedSet.has(name)) && (!q || name.toLowerCase().includes(q)))
      .sort((a, b) => Number(pinnedSet.has(b)) - Number(pinnedSet.has(a)) || comparePhoneticHeadNames(a, b, 'asc'));
    if (!filtered.length) {
      return `<div class="lj-cmodal-muted" style="grid-column:1/-1;padding:12px;text-align:center;font-size:12px;">${extras.length ? '无匹配的世界书名称' : '酒馆库存中暂无其他额外世界书'}</div>`;
    }
    return filtered.map(name => {
      const checked = checkedSet.has(name);
      return (
        `<label class="lj-cmodal-book-check-item${checked ? ' is-checked' : ''}">` +
          `<input type="checkbox" data-anchor-extra-book="${esc(name)}" ${checked ? 'checked' : ''} />` +
          `<span title="${esc(name)}">${esc(name)}</span>` +
        `</label>`
      );
    }).join('');
  }

  function renderStep1EntryRowsHtml(entries) {
    if (!entries.length) {
      return `<div class="lj-cmodal-empty-inline">当前筛选下暂无世界书条目；可点上方「＋ 绑定额外参考世界书」或展开「＋ 手填补充背景」。</div>`;
    }
    const multiBooks = new Set(modalState.wbEntries.map(e => e.bookName)).size > 1;
    return entries.map(e => {
      const isWorld = modalState.selectedWorldKeys.has(e.entryKey);
      const isChar = modalState.selectedCharKeys.has(e.entryKey);
      const isLastRead = modalState.lastReadEntryKey === e.entryKey;
      const aiTag = modalState.aiQuickTags.get(e.entryKey) || '';
      const kw = e.keys?.length ? e.keys.slice(0, 4).join('、') : (e.constant ? '常驻蓝灯' : '无触发词');
      return (
        `<div class="lj-cmodal-entry-row${isChar ? ' is-char' : isWorld ? ' is-world' : ''}${isLastRead ? ' is-last-read' : ''}" data-entry-key="${esc(e.entryKey)}">` +
          `<div class="lj-cmodal-seg is-compact">` +
            `<button type="button" class="${isWorld ? 'is-on-world' : ''}" data-anchor-action="set-entry-role" data-entry-key="${esc(e.entryKey)}" data-role="world">世界观</button>` +
            `<button type="button" class="${isChar ? 'is-on' : ''}" data-anchor-action="set-entry-role" data-entry-key="${esc(e.entryKey)}" data-role="char">排角色</button>` +
            `<button type="button" class="${!isWorld && !isChar ? 'is-on-none' : ''}" data-anchor-action="set-entry-role" data-entry-key="${esc(e.entryKey)}" data-role="none">不选</button>` +
          `</div>` +
          `<div class="lj-cmodal-entry-main">` +
            `<div class="lj-cmodal-entry-title">` +
              `<i class="lj-cmodal-light" data-light="${esc(e.light)}"></i>` +
              `<strong>${esc(e.title)}</strong>` +
              (multiBooks ? `<span class="lj-cmodal-pill is-muted">${esc(e.bookName)}</span>` : '') +
              (aiTag ? `<span class="lj-cmodal-pill">${esc(aiTag)}</span>` : '') +
            `</div>` +
            `<div class="lj-cmodal-entry-sub">触发词：${esc(kw)} · 约 ${e.estTokens}t</div>` +
          `</div>` +
          `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="open-reader" data-entry-key="${esc(e.entryKey)}">看全文 ↗</button>` +
        `</div>`
      );
    }).join('');
  }

  function renderWizardStep1BodyAndFoot() {
    const s = currentSettings();
    const userInStory = s.castNarrativeIdentity === 'user_in_story';
    const extras = extraInventoryBooks();
    const visibleEntries = filteredStep1Entries();
    const hasCardBio = modalState.cards.some(c => Boolean(c.description || c.personality || c.scenario));
    const aiTagCounts = new Map();
    for (const tag of modalState.aiQuickTags.values()) {
      aiTagCounts.set(tag, (aiTagCounts.get(tag) || 0) + 1);
    }

    let selectedTokens = 0;
    for (const k of modalState.selectedWorldKeys) selectedTokens += modalState.wbByKey.get(k)?.estTokens || 0;
    for (const k of modalState.selectedCharKeys) selectedTokens += modalState.wbByKey.get(k)?.estTokens || 0;
    if (modalState.customSummaryText.trim()) selectedTokens += estimateEntryTokens(modalState.customSummaryText);

    const extraDrawerHtml = modalState.extraBooksDrawerOpen
      ? `<div class="lj-cmodal-extra-drawer">` +
          `<div class="lj-cmodal-extra-head">` +
            `<input type="search" class="lj-cmodal-input" data-extra-books-search value="${esc(modalState.extraBooksQuery)}" placeholder="搜索酒馆世界书名称（共 ${extras.length} 本可选，紧凑单行列表不堆长墙）…" aria-label="搜索额外世界书" />` +
            `<div class="lj-cmodal-seg is-compact">` +
              `<button type="button" class="${modalState.extraBooksFilter === 'all' ? 'is-on' : ''}" data-anchor-action="set-extra-filter" data-filter="all">全部 (${extras.length})</button>` +
              `<button type="button" class="${modalState.extraBooksFilter === 'checked' ? 'is-on' : ''}" data-anchor-action="set-extra-filter" data-filter="checked">已勾 (${modalState.extraLoadedBooks.length})</button>` +
            `</div>` +
            (modalState.extraLoadedBooks.length
              ? `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="clear-extra-books">清空已绑</button>`
              : '') +
          `</div>` +
          `<div class="lj-cmodal-extra-list">${renderExtraBooksChecklistRowsHtml()}</div>` +
        `</div>`
      : '';

    const filterChips = [
      ['all', `全部 (${modalState.wbEntries.filter(e => !e.disable).length})`],
      ['selected', `已勾选 (${modalState.selectedWorldKeys.size + modalState.selectedCharKeys.size})`],
      ['world', '世界观'],
      ['character', '角色人设'],
      ...[...aiTagCounts.entries()].map(([t, cnt]) => [`ai:${t}`, `✦ ${t} (${cnt})`]),
    ];

    const body =
      `<section class="lj-cmodal-card">` +
        `<div class="lj-cmodal-refbooks-bar">` +
          `<div class="lj-cmodal-refbooks-tags">` +
            `<span class="lj-cmodal-muted">当前参考世界书：</span>` +
            `<span class="lj-cmodal-pill is-ok">主书：${esc(modalState.primaryWorldbookLabel || '未绑定')}</span>` +
            modalState.extraLoadedBooks.map(b =>
              `<span class="lj-cmodal-pill">＋ ${esc(b)} <button type="button" class="lj-cmodal-pill-x" data-anchor-action="remove-extra-book" data-book="${esc(b)}" aria-label="移除${esc(b)}">×</button></span>`
            ).join('') +
          `</div>` +
          `<button type="button" class="lj-cmodal-btn is-soft" data-anchor-action="toggle-extra-books">` +
            `＋ 绑定额外参考世界书（${modalState.extraLoadedBooks.length}/${extras.length}） ${modalState.extraBooksDrawerOpen ? '▴' : '▾'}` +
          `</button>` +
        `</div>` +
        extraDrawerHtml +
      `</section>` +

      `<section class="lj-cmodal-card lj-cmodal-entries-card">` +
        `<div class="lj-cmodal-entries-toolbar">` +
          `<input type="search" class="lj-cmodal-input lj-cmodal-entry-search" data-wb-entry-search value="${esc(modalState.wbQuery)}" placeholder="搜条目名或触发词…" aria-label="搜索世界书条目" />` +
          `<select class="lj-cmodal-select is-mini" data-wb-sort-select aria-label="世界书条目排序">` +
            `<option value="default"${modalState.wbSortMode === 'default' ? ' selected' : ''}>原书默认顺序</option>` +
            `<option value="phonetic_asc"${modalState.wbSortMode === 'phonetic_asc' ? ' selected' : ''}>头字表音正序 (A→Z)</option>` +
            `<option value="phonetic_desc"${modalState.wbSortMode === 'phonetic_desc' ? ' selected' : ''}>头字表音倒序 (Z→A)</option>` +
            `<option value="core_asc"${modalState.wbSortMode === 'core_asc' ? ' selected' : ''}>跳前缀表音正序</option>` +
          `</select>` +
          `<button type="button" class="lj-cmodal-btn is-soft" data-anchor-action="ai-quick-classify" ${modalState.classifyingDir ? 'disabled' : ''}>` +
            `${modalState.classifyingDir ? esc(modalState.classifyProgressText || '✦ 正在速览目录…') : (modalState.aiQuickTags.size ? `✦ 已分类 ${modalState.aiQuickTags.size} 条` : '✦ 让 AI 速览目录生成分类快筛')}` +
          `</button>` +
          (modalState.aiQuickTags.size && !modalState.classifyingDir
            ? `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="ai-quick-classify-force" title="忽略本地分类缓存，让当前副接口重新生成全书目录分类">↻ 重新分类</button>`
            : '') +
          `<button type="button" class="lj-cmodal-btn" data-anchor-action="toggle-batch-menu">批量标记 ${modalState.batchMenuOpen ? '▴' : '▾'}</button>` +
          `<button type="button" class="lj-cmodal-btn" data-anchor-action="toggle-custom-summary">${modalState.customSummaryOpen || modalState.customSummaryText.trim() ? '✎ 补充背景' : '＋ 手填补充背景'}</button>` +
        `</div>` +

        `<div class="lj-cmodal-filter-row">` +
          `<div class="lj-cmodal-chip-strip">` +
            filterChips.map(([fid, flbl]) =>
              `<button type="button" class="lj-cmodal-filter-chip${modalState.wbFilter === fid ? ' is-on' : ''}" data-anchor-action="set-wb-filter" data-filter="${esc(fid)}">${esc(flbl)}</button>`
            ).join('') +
          `</div>` +
          `<div class="lj-cmodal-extra-checks">` +
            (hasCardBio
              ? `<label class="lj-cmodal-inline-check"><input type="checkbox" data-anchor-check="includeCardBio" ${modalState.includeCardBio ? 'checked' : ''} /><span>含角色卡本体描述</span></label>`
              : '') +
            (userInStory && modalState.personaInfo?.name
              ? `<label class="lj-cmodal-inline-check"><input type="checkbox" data-anchor-check="includePersona" ${modalState.includePersona ? 'checked' : ''} /><span>一并安排玩家（${esc(modalState.personaInfo.name)}）据点</span></label>`
              : '') +
          `</div>` +
        `</div>` +

        (modalState.batchMenuOpen
          ? `<div class="lj-cmodal-batch-bar">` +
              `<span>对当前筛选出的 ${visibleEntries.length} 条：</span>` +
              `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="batch-mark" data-role="char">全标为「排角色」</button>` +
              `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="batch-mark" data-role="world">全标为「世界观」</button>` +
              `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="batch-mark" data-role="none">清空当前列表勾选</button>` +
            `</div>`
          : '') +

        (modalState.customSummaryOpen
          ? `<div class="lj-cmodal-custom-box">` +
              `<textarea class="lj-cmodal-textarea" rows="3" data-anchor-textarea="customSummaryText" placeholder="没写世界书、或想额外补充角色关系／学校住处背景时可直接写在这里…">${esc(modalState.customSummaryText)}</textarea>` +
            `</div>`
          : '') +

        `<div class="lj-cmodal-entry-scroll">${renderStep1EntryRowsHtml(visibleEntries)}</div>` +
      `</section>`;

    const back = getBackNavigation();
    const foot =
      `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>` +
      `<div class="lj-cmodal-foot-right">` +
        `<span class="lj-cmodal-muted">已选世界观 ${modalState.selectedWorldKeys.size} 条 · 角色 ${modalState.selectedCharKeys.size} 条（约 ${formatTokens(selectedTokens)}）</span>` +
        `<button type="button" class="lj-cmodal-btn is-primary lj-cmodal-cta" data-anchor-action="step1-next">下一步：圈选活动地区 →</button>` +
      `</div>`;

    return { body, foot };
  }

  function renderReaderBodyAndFoot() {
    const e = modalState.wbByKey.get(modalState.readingEntryKey) || modalState.wbEntries[0];
    const back = getBackNavigation();
    if (!e) {
      return {
        body: `<div class="lj-cmodal-empty-box">未找到该世界书条目</div>`,
        foot: `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>`,
      };
    }
    const isWorld = modalState.selectedWorldKeys.has(e.entryKey);
    const isChar = modalState.selectedCharKeys.has(e.entryKey);
    const body =
      `<section class="lj-cmodal-card">` +
        `<div class="lj-cmodal-reader-head">` +
          `<div>` +
            `<strong>${esc(e.title)}</strong>` +
            `<div class="lj-cmodal-entry-sub">所属世界书：《${esc(e.bookName)}》 · 触发词：${esc(e.keys?.join('、') || '常驻')} · 约 ${e.estTokens}t</div>` +
          `</div>` +
          `<div class="lj-cmodal-seg">` +
            `<button type="button" class="${isWorld ? 'is-on-world' : ''}" data-anchor-action="set-entry-role" data-entry-key="${esc(e.entryKey)}" data-role="world">作为世界观背景</button>` +
            `<button type="button" class="${isChar ? 'is-on' : ''}" data-anchor-action="set-entry-role" data-entry-key="${esc(e.entryKey)}" data-role="char">纳入本次排角色</button>` +
            `<button type="button" class="${!isWorld && !isChar ? 'is-on-none' : ''}" data-anchor-action="set-entry-role" data-entry-key="${esc(e.entryKey)}" data-role="none">不选</button>` +
          `</div>` +
        `</div>` +
      `</section>` +
      `<section class="lj-cmodal-card lj-cmodal-reader-content">${esc(e.content)}</section>`;

    const foot =
      `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>` +
      `<button type="button" class="lj-cmodal-btn is-primary" data-anchor-action="${back.action}">确认并返回原滚动位置</button>`;

    return { body, foot };
  }

  function renderStreamingPanelHtml(titleText) {
    const st = modalState.streamStats;
    const batchText = st.batchLabel ? ` ${st.batchLabel}` : '';
    return (
      `<section class="lj-cmodal-card lj-cmodal-stream-card">` +
        `<div class="lj-cmodal-stream-head">` +
          `<strong>✦ ${esc(titleText + batchText)}</strong>` +
          `<span class="lj-cmodal-pill is-ok" data-stream-stats>已耗时 ${st.elapsedSec}s · 思考 ${st.reasoningChars} 字 · 已接收输出 ${st.contentChars} 字</span>` +
        `</div>` +
        `<p class="lj-cmodal-muted">采用实时流式连接，可随时点开下方折叠栏查看模型实时思考过程与原始输出，或点左下角取消退回。</p>` +
        `<details class="lj-cmodal-think-fold" data-stream-think-fold>` +
          `<summary data-stream-think-summary>💭 点击查看实时思考过程 / 思维链（已接收 ${st.reasoningChars} 字）</summary>` +
          `<pre class="lj-cmodal-stream-preview is-think" data-stream-think-pre>${esc(st.reasoningText || '正在等待模型思考流（若当前模型未返回思维链字段则此处为空）…')}</pre>` +
        `</details>` +
        `<div class="lj-cmodal-stream-subhead">实时正文输出（${st.contentChars} 字）：</div>` +
        `<pre class="lj-cmodal-stream-preview" data-stream-preview>${esc(st.partialText || (st.reasoningChars > 0 ? '模型正在内部思考中，思考结束后将立即输出正文…' : '正在等待副接口首字响应…'))}</pre>` +
      `</section>`
    );
  }

  function renderAiTraceBarHtml(forStep, { retryAction = '', retryLabel = '↻ 原地重试', partialRetryAction = '', partialRetryLabel = '' } = {}) {
    const tr = modalState.lastAiTrace;
    const hasTrace = tr && tr.step === forStep && (tr.reasoningText || tr.rawText || tr.errorMsg);
    if (!hasTrace && !retryAction && !partialRetryAction) return '';
    const thinkLen = (tr?.reasoningText || '').length;
    const rawLen = (tr?.rawText || '').length;
    const foldHtml = hasTrace
      ? `<details class="lj-cmodal-think-fold is-inline">` +
          `<summary>💭 查看模型思考与原始回复（思考 ${thinkLen} 字 · 原始输出 ${rawLen} 字${tr.finishReason ? ` · 结束原因: ${esc(tr.finishReason)}` : ''}）</summary>` +
          `<div class="lj-cmodal-trace-panes">` +
            (tr.reasoningText
              ? `<div class="lj-cmodal-trace-section"><strong>内部思考 / 思维链（${thinkLen} 字）</strong><pre class="lj-cmodal-stream-preview is-think">${esc(tr.reasoningText)}</pre></div>`
              : `<div class="lj-cmodal-muted">本次接口未单独返回内部思维链字段。</div>`) +
            (tr.rawText
              ? `<div class="lj-cmodal-trace-section"><strong>模型原始回复全文（${rawLen} 字）</strong><pre class="lj-cmodal-stream-preview">${esc(tr.rawText)}</pre></div>`
              : `<div class="lj-cmodal-muted">本次接口尚未输出正文字符。</div>`) +
          `</div>` +
        `</details>`
      : `<span class="lj-cmodal-muted">对当前 AI 分配结果不满意可随时重排</span>`;

    return (
      `<div class="lj-cmodal-trace-bar">` +
        `<div class="lj-cmodal-trace-left">${foldHtml}</div>` +
        `<div class="lj-cmodal-char-btns">` +
          (partialRetryAction
            ? `<button type="button" class="lj-cmodal-btn is-soft is-mini" data-anchor-action="${esc(partialRetryAction)}">${esc(partialRetryLabel)}</button>`
            : '') +
          (retryAction
            ? `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="${esc(retryAction)}">${esc(retryLabel)}</button>`
            : '') +
        `</div>` +
      `</div>`
    );
  }

  function renderInlineScopesChecklistHtml() {
    const groups = modalState.scopeIndex?.groups || [];
    const allScopes = groups.flatMap(g => g.scopes.map(s => ({ ...s, groupName: g.name })));
    const q = modalState.scopeQuery.trim().toLowerCase();
    const pinnedSet = modalState.pinnedInlineScopeSet instanceof Set ? modalState.pinnedInlineScopeSet : modalState.selectedScopeIds;
    const sortMode = modalState.scopeSortMode || 'default';
    const filtered = allScopes
      .filter(s => !q || `${s.name} ${s.groupName}`.toLowerCase().includes(q))
      .sort((a, b) => {
        const pinDiff = Number(pinnedSet.has(b.id)) - Number(pinnedSet.has(a.id));
        if (pinDiff !== 0) return pinDiff;
        if (sortMode === 'phonetic_asc') return comparePhoneticHeadNames(a.name, b.name, 'asc');
        if (sortMode === 'phonetic_desc') return comparePhoneticHeadNames(a.name, b.name, 'desc');
        return 0;
      });
    if (!filtered.length) return `<div class="lj-cmodal-muted" style="grid-column:1/-1;padding:10px;text-align:center;">无匹配市区町村</div>`;
    return filtered.slice(0, 180).map(s => {
      const on = modalState.selectedScopeIds.has(s.id);
      const labelText = s.groupName ? `${s.groupName} · ${s.name}` : s.name;
      return (
        `<label class="lj-cmodal-book-check-item${on ? ' is-checked' : ''}" title="${esc(s.summary ? `${labelText} — ${s.summary}` : labelText)}">` +
          `<input type="checkbox" data-anchor-scope-check="${esc(s.id)}" ${on ? 'checked' : ''} />` +
          `<span>${esc(labelText)}</span>` +
        `</label>`
      );
    }).join('');
  }

  function renderWizardStep2BodyAndFoot() {
    const back = getBackNavigation();
    if (modalState.step2Phase === 'streaming') {
      return {
        body: renderStreamingPanelHtml('正在阅读所选设定，为每名角色分配「居住／学校或工作／休闲」三槽大生活带…'),
        foot: `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>`,
      };
    }

    const scopeById = modalState.scopeIndex?.scopeById || new Map();
    const selectedScopes = [...modalState.selectedScopeIds].map(id => scopeById.get(id)).filter(Boolean);

    if (modalState.step2Phase === 'scope') {
      const projMode = modalState.stageProjectionMode === 'strict' ? 'strict' : 'project';
      const body =
        `<section class="lj-cmodal-card">` +
          `<div class="lj-cmodal-slot-card-head">` +
            `<strong>${tip('舞台投射模式', '「迁入／投射至当前地图舞台」可将综漫同城、架空校园、异世界或自设角色自然投射到当前所选地图区域并保留故事内原称呼；「严格原设地区」则仅匹配原设写明的真实日本城市，不在目录内时如实提示。')}</strong>` +
            `<div class="lj-cmodal-seg">` +
              `<button type="button" class="${projMode === 'project' ? 'is-on' : ''}" data-anchor-action="set-stage-projection" data-proj="project">迁入／投射至当前地图舞台（推荐）</button>` +
              `<button type="button" class="${projMode === 'strict' ? 'is-on' : ''}" data-anchor-action="set-stage-projection" data-proj="strict">严格按原设城市匹配</button>` +
            `</div>` +
          `</div>` +
        `</section>` +
        `<section class="lj-cmodal-card">` +
          `<div class="lj-cmodal-slot-card-head">` +
            `<div>` +
              `<strong>${tip('圈选本次故事活动的行政大地区', '只把所选行政区下的大生活带名与一句话简介发给 AI（零长正文，省流极快）。实名城市故事选对应区市；架空校园故事（如“总武高中”）选你想投影落地的真实原型区市即可。')}</strong>` +
              `<div class="lj-cmodal-entry-sub">当前已圈选 ${selectedScopes.length} 个行政区 · 共含 ${modalState.scopedAreas.length} 个大生活带（目录约 ${formatTokens(modalState.scopedAreaTokens)}）</div>` +
            `</div>` +
            `<div class="lj-cmodal-char-btns">` +
              `<button type="button" class="lj-cmodal-btn" data-anchor-action="toggle-inline-scopes">${modalState.inlineScopeDrawerOpen ? '收起快选列表 ▴' : '列表快选行政区 ▾'}</button>` +
              (typeof beginScopePick === 'function'
                ? `<button type="button" class="lj-cmodal-btn is-soft" data-anchor-action="jump-main-scope-pick">🗺 跳去主面板地区页勾选行政区 ↗</button>`
                : '') +
            `</div>` +
          `</div>` +
          `<div class="lj-cmodal-scope-pills">` +
            (selectedScopes.length
              ? selectedScopes.map(sc =>
                  `<span class="lj-cmodal-pill is-ok">${esc(sc.fullLabel || sc.name)} <button type="button" class="lj-cmodal-pill-x" data-anchor-action="remove-scope" data-scope-id="${esc(sc.id)}">×</button></span>`
                ).join('')
              : `<span class="lj-cmodal-muted">暂未勾选行政区，请点右上方按钮从地区目录勾选</span>`) +
          `</div>` +
          (modalState.inlineScopeDrawerOpen
            ? `<div class="lj-cmodal-extra-drawer">` +
                `<div class="lj-cmodal-extra-head">` +
                  `<input type="search" class="lj-cmodal-input" data-inline-scope-search value="${esc(modalState.scopeQuery)}" placeholder="搜索都县或市区町村名称…" aria-label="搜索行政区" />` +
                  `<select class="lj-cmodal-select is-mini" data-inline-scope-sort aria-label="行政区排序">` +
                    `<option value="default"${modalState.scopeSortMode === 'default' ? ' selected' : ''}>默认排序</option>` +
                    `<option value="phonetic_asc"${modalState.scopeSortMode === 'phonetic_asc' ? ' selected' : ''}>头字表音正序</option>` +
                    `<option value="phonetic_desc"${modalState.scopeSortMode === 'phonetic_desc' ? ' selected' : ''}>头字表音倒序</option>` +
                  `</select>` +
                  `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="repin-inline-scopes">↑ 已勾置顶</button>` +
                `</div>` +
                `<div class="lj-cmodal-extra-list" data-inline-scope-list>${renderInlineScopesChecklistHtml()}</div>` +
              `</div>`
            : '') +
        `</section>` +
        renderAiTraceBarHtml(2, { retryAction: 'run-step2-suggest', retryLabel: '↻ 原地重试片区分配' }) +

        `<section class="lj-cmodal-card">` +
          `<label class="lj-cmodal-field">` +
            `<span>选址总偏好（选填，直接用日常白话告诉 AI）</span>` +
            `<input type="text" class="lj-cmodal-input" data-step2-pref value="${esc(modalState.step2PreferenceText)}" placeholder="例：全员都在千叶市美滨区上学，雪乃住海滨幕张高层公寓，周末偶尔去新宿书店…" />` +
          `</label>` +
        `</section>`;

      const foot =
        `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>` +
        `<button type="button" class="lj-cmodal-btn is-primary lj-cmodal-cta" data-anchor-action="run-step2-suggest" ${modalState.loadingAreas || !modalState.scopedAreas.length ? 'disabled' : ''}>` +
          `${modalState.loadingAreas ? '正在加载生活带…' : '✦ 让 AI 按角色分配三槽生活片区 →'}` +
        `</button>`;
      return { body, foot };
    }

    // step2Phase === 'slots'
    const allAreas = modalState.scopedAreas;
    const uniqueDrillKeys = new Set();
    for (const c of modalState.suggestedCharacters) {
      for (const k of c.homeAreaKeys || []) uniqueDrillKeys.add(k);
      if (c.workKind !== '无') for (const k of c.workAreaKeys || []) uniqueDrillKeys.add(k);
      for (const k of c.leisureAreaKeys || []) uniqueDrillKeys.add(k);
    }

    const renderSlotAreaRow = (c, cIdx, slotField, slotTitle) => {
      const pickedKeys = Array.isArray(c[slotField]) ? c[slotField] : [];
      const recReasonByKey = new Map((c.recommendations || []).map(r => [r.areaKey, r.reason]));
      return (
        `<div class="lj-cmodal-area-slot-row">` +
          `<span class="lj-cmodal-area-slot-label">${esc(slotTitle)}</span>` +
          `<div class="lj-cmodal-area-slot-chips">` +
            pickedKeys.map(ak => {
              const area = modalState.scopedAreaByKey.get(ak);
              const label = area?.label || ak;
              const reason = recReasonByKey.get(ak) || area?.summary || '';
              return (
                `<span class="lj-cmodal-pill is-ok" title="${esc(reason)}">` +
                  `${esc(label)}${reason ? ` <small>· ${esc(reason.slice(0, 14))}</small>` : ''}` +
                  `<button type="button" class="lj-cmodal-pill-x" data-anchor-action="remove-char-area" data-char-idx="${cIdx}" data-slot-field="${slotField}" data-area-key="${esc(ak)}">×</button>` +
                `</span>`
              );
            }).join('') +
            `<select class="lj-cmodal-select is-mini" data-add-char-area="${cIdx}:${slotField}" aria-label="添加${esc(slotTitle)}">` +
              `<option value="">＋ 换／添片区…</option>` +
              allAreas.filter(a => !pickedKeys.includes(a.areaKey)).map(a =>
                `<option value="${esc(a.areaKey)}">${esc(a.label)}${a.summary ? `（${esc(a.summary.slice(0, 18))}）` : ''}</option>`
              ).join('') +
            `</select>` +
          `</div>` +
        `</div>`
      );
    };

    const charCards = modalState.suggestedCharacters.map((c, cIdx) =>
      `<article class="lj-cmodal-card" data-step2-char="${cIdx}">` +
        `<div class="lj-cmodal-char-head">` +
          `<div class="lj-cmodal-char-title">` +
            `<strong>${esc(c.name)}</strong>` +
            `<input type="text" class="lj-cmodal-input is-inline-alias" data-step2-alias="${cIdx}" value="${esc(c.aliasesText || '')}" placeholder="简称（例：雪乃）" aria-label="${esc(c.name)}常用简称" />` +
          `</div>` +
          `<div class="lj-cmodal-seg is-compact">` +
            [['学校', '学校'], ['工作', '工作'], ['无', '无校/职']].map(([k, lbl]) =>
              `<button type="button" class="${c.workKind === k ? 'is-on' : ''}" data-anchor-action="set-step2-workkind" data-char-idx="${cIdx}" data-kind="${k}">${esc(lbl)}</button>`
            ).join('') +
          `</div>` +
        `</div>` +
        (c.profile ? `<div class="lj-cmodal-entry-sub">${esc(c.profile)}</div>` : '') +
        renderSlotAreaRow(c, cIdx, 'homeAreaKeys', '🏠 居住片区') +
        (c.workKind !== '无'
          ? renderSlotAreaRow(c, cIdx, 'workAreaKeys', c.workKind === '学校' ? '🏫 学校片区' : '🏢 工作片区')
          : '') +
        renderSlotAreaRow(c, cIdx, 'leisureAreaKeys', '☕ 休闲片区') +
        `<input type="text" class="lj-cmodal-input is-compact" data-step2-char-pref="${cIdx}" value="${esc(c.prefText || '')}" placeholder="该角色单人微调要求（选填，例：学校故事名叫总武高中，常去安静书店）…" />` +
      `</article>`
    ).join('');

    const body =
      renderAiTraceBarHtml(2, { retryAction: 'run-step2-suggest', retryLabel: '↻ 重新生成三槽片区' }) +
      `<div class="lj-cmodal-overview-tools">` +
        `<span class="lj-cmodal-muted">可随时增删每名角色各槽位的大生活带，切「无校/职」会自动收起中间槽位。</span>` +
        (typeof beginScopePick === 'function'
          ? `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="jump-main-scope-pick">＋ 去地区页增选其他行政区 ↗</button>`
          : '') +
      `</div>` +
      charCards;

    let drillDirTokens = 0;
    for (const ak of uniqueDrillKeys) {
      const area = modalState.scopedAreaByKey.get(ak);
      const pts = Math.max(8, Math.min(180, Number(area?.childCount) || 28));
      drillDirTokens += Math.round(pts * 18 + 90);
    }
    let dossierTokens = 650;
    for (const k of modalState.selectedWorldKeys) dossierTokens += Math.min(700, modalState.wbByKey.get(k)?.estTokens || 0);
    for (const k of modalState.selectedCharKeys) dossierTokens += Math.min(950, modalState.wbByKey.get(k)?.estTokens || 0);
    const estStep3SendTokens = Math.min(22000, drillDirTokens) + dossierTokens;

    const foot =
      `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>` +
      `<div class="lj-cmodal-foot-right">` +
        `<span class="lj-cmodal-muted">下钻 ${uniqueDrillKeys.size} 个片区 · 预计发送约 ${formatTokens(estStep3SendTokens)}（已排除街角零碎小店）</span>` +
        `<button type="button" class="lj-cmodal-btn is-primary lj-cmodal-cta" data-anchor-action="run-step3-propose" ${!uniqueDrillKeys.size ? 'disabled' : ''}>✦ 下钻这些片区，生成具体候选据点 →</button>` +
      `</div>`;

    return { body, foot };
  }

  function collectPeerReuseTargets(currentCharName) {
    const out = [];
    const seen = new Set();
    const pushSlot = (ownerName, slotKind, labelPrefix, slotObj) => {
      if (!slotObj?.path || ownerName === currentCharName) return;
      const sig = `${slotKind}::${slotObj.path}::${slotObj.storyName || ''}`;
      if (seen.has(sig)) return;
      seen.add(sig);
      const disp = slotObj.storyName || slotObj.placeName || slotObj.path.split('·').at(-1);
      out.push({
        slotKind,
        label: `同${ownerName}的${labelPrefix}（${disp}）`,
        slotObj: { ...slotObj },
      });
    };

    for (const c of modalState.batchCandidates) {
      const m = materializeCandidateSelection(c);
      if (!m) continue;
      pushSlot(m.name, 'work', m.workKind === '学校' ? '学校' : '单位', m.workOrSchool);
      pushSlot(m.name, 'home', '住处', m.home);
      if (m.hangouts?.[0]) pushSlot(m.name, 'hangout', '常去处', m.hangouts[0]);
    }
    for (const c of modalState.draftCharacters) {
      pushSlot(c.name, 'work', c.workKind === '学校' ? '学校' : '单位', c.workOrSchool);
      pushSlot(c.name, 'home', '住处', c.home);
      if (c.hangouts?.[0]) pushSlot(c.name, 'hangout', '常去处', c.hangouts[0]);
    }
    return out.slice(0, 8);
  }

  function renderWizardStep3BodyAndFoot() {
    const back = getBackNavigation();
    if (modalState.step3Streaming) {
      return {
        body: renderStreamingPanelHtml('正在下钻所选片区目录，为每名角色挑选「住处／学校或工作／常去处」具体候选点…'),
        foot: `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>`,
      };
    }

    const cardsHtml = modalState.batchCandidates.map((cand, cIdx) => {
      const homeSel = cand.homeCandidates?.[cand.selectedHomeIdx ?? 0] || null;
      const workSel = cand.workKind === '无' ? null : (cand.workCandidates?.[cand.selectedWorkIdx ?? 0] || null);
      const hangIdxs = Array.isArray(cand.selectedHangoutIndices) ? cand.selectedHangoutIndices : [0];
      const primaryHangIdx = hangIdxs[0] ?? 0;
      const hangSel = cand.hangoutCandidates?.[primaryHangIdx] || null;
      const reuseOptions = collectPeerReuseTargets(cand.name);
      const aliasStr = Array.isArray(cand.aliases) ? cand.aliases.join(', ') : String(cand.aliases || '');

      return (
        `<article class="lj-cmodal-card" data-step3-char="${cIdx}">` +
          `<div class="lj-cmodal-char-head">` +
            `<div class="lj-cmodal-char-title">` +
              `<strong>${esc(cand.name)}</strong>` +
              `<input type="text" class="lj-cmodal-input is-inline-alias" data-step3-alias="${cIdx}" value="${esc(aliasStr)}" placeholder="故事常用简称（例：雪乃）" aria-label="${esc(cand.name)}常用简称" />` +
            `</div>` +
            `<div class="lj-cmodal-seg is-compact">` +
              [['学校', '学校'], ['工作', '工作'], ['无', '无校/职']].map(([k, lbl]) =>
                `<button type="button" class="${cand.workKind === k ? 'is-on' : ''}" data-anchor-action="set-step3-workkind" data-char-idx="${cIdx}" data-kind="${k}">${esc(lbl)}</button>`
              ).join('') +
            `</div>` +
          `</div>` +

          (reuseOptions.length
            ? `<div class="lj-cmodal-reuse-strip">` +
                `<span>一键对齐同伴据点：</span>` +
                reuseOptions.map((ro, rIdx) =>
                  `<button type="button" class="lj-cmodal-btn is-mini is-soft" data-anchor-action="apply-peer-reuse" data-char-idx="${cIdx}" data-reuse-idx="${rIdx}">${esc(ro.label)}</button>`
                ).join('') +
              `</div>`
            : '') +

          // Slot 1: Home
          `<div class="lj-cmodal-cand-block">` +
            `<div class="lj-cmodal-cand-head">` +
              `<strong>🏠 住处候选</strong>` +
              `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="step3-map-pick" data-char-idx="${cIdx}" data-slot="home">🗺 去地图／地区页挑 ↗</button>` +
            `</div>` +
            `<div class="lj-cmodal-cand-chips">` +
              (cand.homeCandidates || []).map((hc, hIdx) =>
                `<button type="button" class="lj-cmodal-cand-chip${(cand.selectedHomeIdx ?? 0) === hIdx ? ' is-on' : ''}" data-anchor-action="pick-step3-cand" data-char-idx="${cIdx}" data-slot="home" data-cand-idx="${hIdx}">` +
                  `<strong>${(cand.selectedHomeIdx ?? 0) === hIdx ? '● ' : '○ '}${esc(hc.placeName || hc.path)}</strong>` +
                  `<small>${esc(hc.path)}${hc.note ? ` · ${esc(hc.note)}` : ''}</small>` +
                `</button>`
              ).join('') +
            `</div>` +
            (homeSel
              ? `<div class="lj-cmodal-two-col">` +
                  `<input type="text" class="lj-cmodal-input is-compact" data-step3-slot-edit="${cIdx}:home:storyName" value="${esc(homeSel.storyName || '')}" placeholder="住处故事内称呼（选填）" />` +
                  `<input type="text" class="lj-cmodal-input is-compact" data-step3-slot-edit="${cIdx}:home:note" value="${esc(homeSel.note || '')}" placeholder="居住形态备注" />` +
                `</div>`
              : '') +
          `</div>` +

          // Slot 2: School / Work (auto-collapsed when '无')
          (cand.workKind !== '无'
            ? `<div class="lj-cmodal-cand-block">` +
                `<div class="lj-cmodal-cand-head">` +
                  `<strong>${cand.workKind === '学校' ? '🏫 学校候选' : '🏢 工作候选'}</strong>` +
                  `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="step3-map-pick" data-char-idx="${cIdx}" data-slot="work">🗺 去地图／地区页挑 ↗</button>` +
                `</div>` +
                `<div class="lj-cmodal-cand-chips">` +
                  (cand.workCandidates || []).map((wc, wIdx) =>
                    `<button type="button" class="lj-cmodal-cand-chip${(cand.selectedWorkIdx ?? 0) === wIdx ? ' is-on' : ''}" data-anchor-action="pick-step3-cand" data-char-idx="${cIdx}" data-slot="work" data-cand-idx="${wIdx}">` +
                      `<strong>${(cand.selectedWorkIdx ?? 0) === wIdx ? '● ' : '○ '}${esc(wc.storyName ? `${wc.storyName} → ${wc.placeName || wc.path}` : (wc.placeName || wc.path))}</strong>` +
                      `<small>${esc(wc.path)}${wc.note ? ` · ${esc(wc.note)}` : ''}</small>` +
                    `</button>`
                  ).join('') +
                `</div>` +
                (workSel
                  ? `<div class="lj-cmodal-two-col">` +
                      `<input type="text" class="lj-cmodal-input is-compact" data-step3-slot-edit="${cIdx}:work:storyName" value="${esc(workSel.storyName || '')}" placeholder="故事内校名／单位名（例：总武高中）" />` +
                      `<input type="text" class="lj-cmodal-input is-compact" data-step3-slot-edit="${cIdx}:work:note" value="${esc(workSel.note || '')}" placeholder="身份或单位备注" />` +
                    `</div>`
                  : '') +
              `</div>`
            : '') +

          // Slot 3: Hangouts (1~2)
          `<div class="lj-cmodal-cand-block">` +
            `<div class="lj-cmodal-cand-head">` +
              `<strong>☕ 常去处候选（可勾 1～2 处）</strong>` +
              `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="step3-map-pick" data-char-idx="${cIdx}" data-slot="hangout">🗺 去地图／地区页挑 ↗</button>` +
            `</div>` +
            `<div class="lj-cmodal-cand-chips">` +
              (cand.hangoutCandidates || []).map((gc, gIdx) => {
                const on = hangIdxs.includes(gIdx);
                return (
                  `<button type="button" class="lj-cmodal-cand-chip${on ? ' is-on' : ''}" data-anchor-action="pick-step3-cand" data-char-idx="${cIdx}" data-slot="hangout" data-cand-idx="${gIdx}">` +
                    `<strong>${on ? '☑ ' : '☐ '}${esc(gc.placeName || gc.path)}</strong>` +
                    `<small>${esc(gc.path)}${gc.note ? ` · ${esc(gc.note)}` : ''}</small>` +
                  `</button>`
                );
              }).join('') +
            `</div>` +
            (hangSel
              ? `<div class="lj-cmodal-two-col">` +
                  `<input type="text" class="lj-cmodal-input is-compact" data-step3-slot-edit="${cIdx}:hangout:storyName" value="${esc(hangSel.storyName || '')}" placeholder="首要常去处故事称呼（选填）" />` +
                  `<input type="text" class="lj-cmodal-input is-compact" data-step3-slot-edit="${cIdx}:hangout:note" value="${esc(hangSel.note || '')}" placeholder="日常休闲习惯备注" />` +
                `</div>`
              : '') +
          `</div>` +
        `</article>`
      );
    }).join('');

    const missingList = Array.isArray(modalState.step3MissingNames) ? modalState.step3MissingNames : [];
    const partialNoticeHtml = missingList.length
      ? `<div class="lj-cmodal-alert" data-tone="warn">` +
          `<strong>已保留本次成功生成的 ${modalState.batchCandidates.length} 名角色有效据点：</strong>` +
          `尚有 <b>${esc(missingList.join('、'))}</b> 未生成完毕（你可以先保存下方已生成的角色，也可以点右侧仅补齐剩余角色）。` +
        `</div>`
      : '';
    const traceBarHtml = renderAiTraceBarHtml(3, {
      retryAction: 'run-step3-propose',
      retryLabel: modalState.batchCandidates.length ? '↻ 全部重新生成' : '↻ 原地重试',
      partialRetryAction: missingList.length ? 'retry-step3-missing' : '',
      partialRetryLabel: missingList.length ? `↻ 仅补齐剩余 ${missingList.length} 人` : '',
    });

    const statsNote = modalState.batchDirectoryStats
      ? `本次下钻 ${modalState.batchDirectoryStats.areaCount} 片区 · ${modalState.batchDirectoryStats.subzoneCount} 街区（单次目录约 ${formatTokens(modalState.batchDirectoryStats.estTokens)}）`
      : '';

    const foot =
      `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>` +
      `<div class="lj-cmodal-foot-right">` +
        (statsNote ? `<span class="lj-cmodal-muted">${esc(statsNote)}</span>` : '') +
        `<button type="button" class="lj-cmodal-btn is-primary lj-cmodal-cta" data-anchor-action="commit-step3-anchors" ${modalState.busy || !modalState.batchCandidates.length ? 'disabled' : ''}>✓ 确认写入当前卡主世界书（${modalState.batchCandidates.length} 人）</button>` +
      `</div>`;

    return { body: partialNoticeHtml + traceBarHtml + cardsHtml, foot };
  }

  function renderReceiptBodyAndFoot() {
    const rec = modalState.lastReceipt || {
      bookName: modalState.primaryWorldbookLabel || '当前主世界书',
      characters: modalState.draftCharacters,
      contentText: '',
    };
    const body =
      `<section class="lj-cmodal-receipt-banner">` +
        `<strong>✓ 已成功写入当前卡主世界书《${esc(rec.bookName)}》顶部常驻条目</strong>` +
        `<p>共写入 ${rec.characters.length} 名角色的常驻据点、简称与故事称呼映射。这里只写简明地理路径锚点，独立长正文仅在日常聊天真正走到该地点时才会激活。</p>` +
      `</section>` +
      `<div class="lj-cmodal-anchor-grid">` +
        rec.characters.map(c =>
          `<article class="lj-cmodal-char-card">` +
            `<div class="lj-cmodal-char-title"><strong>${esc(c.name)}</strong>${c.aliases?.length ? `<span class="lj-cmodal-pill">简称：${esc(c.aliases.join('、'))}</span>` : ''}</div>` +
            `<div class="lj-cmodal-slot-copy">🏠 ${formatSlotDisplay(c.home)}</div>` +
            (c.workKind !== '无' && c.workOrSchool ? `<div class="lj-cmodal-slot-copy">${c.workKind === '学校' ? '🏫' : '🏢'} ${formatSlotDisplay(c.workOrSchool)}</div>` : '') +
            (c.hangouts || []).map(h => `<div class="lj-cmodal-slot-copy">☕ ${formatSlotDisplay(h)}</div>`).join('') +
          `</article>`
        ).join('') +
      `</div>` +
      (rec.contentText
        ? `<details class="lj-cmodal-raw-preview"><summary>查看写入世界书的实际条目全文</summary><pre>${esc(rec.contentText)}</pre></details>`
        : '');

    const back = getBackNavigation();
    const foot =
      `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>` +
      `<button type="button" class="lj-cmodal-btn is-primary lj-cmodal-cta" data-anchor-action="go-overview">完成，查看已生效角色据点总览</button>`;

    return { body, foot };
  }

  function render({ preserveScroll = true } = {}) {
    if (!dialog) return;
    if (preserveScroll) rememberScrolls();
    dialog.dataset.theme = resolveTheme();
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
      viewOut = renderManualEditBodyAndFoot();
    } else if (modalState.subView === 'reader') {
      viewOut = renderReaderBodyAndFoot();
    } else if (modalState.subView === 'receipt') {
      viewOut = renderReceiptBodyAndFoot();
    } else if (modalState.subView === 'wizard') {
      if (modalState.activeStep === 1) viewOut = renderWizardStep1BodyAndFoot();
      else if (modalState.activeStep === 2) viewOut = renderWizardStep2BodyAndFoot();
      else viewOut = renderWizardStep3BodyAndFoot();
    } else {
      viewOut = renderOverviewBodyAndFoot();
    }

    bodyScroll.innerHTML = viewOut.body;
    footHost.innerHTML = viewOut.foot;
    if (preserveScroll) restoreScrolls();
    else bodyScroll.scrollTop = 0;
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
    if (!bodyScroll) return;
    const statsEl = bodyScroll.querySelector('[data-stream-stats]');
    if (statsEl) {
      statsEl.textContent = `已耗时 ${modalState.streamStats.elapsedSec}s · 思考 ${modalState.streamStats.reasoningChars} 字 · 已接收输出 ${modalState.streamStats.contentChars} 字`;
    }
    const thinkSummaryEl = bodyScroll.querySelector('[data-stream-think-summary]');
    if (thinkSummaryEl) {
      thinkSummaryEl.textContent = `💭 点击查看实时思考过程 / 思维链（已接收 ${modalState.streamStats.reasoningChars} 字）`;
    }
    const thinkPreEl = bodyScroll.querySelector('[data-stream-think-pre]');
    if (thinkPreEl) {
      thinkPreEl.textContent = modalState.streamStats.reasoningText || '正在等待模型思考流（若当前模型未返回思维链字段则此处为空）…';
      if (thinkPreEl.closest('details')?.open) {
        thinkPreEl.scrollTop = thinkPreEl.scrollHeight;
      }
    }
    const preEl = bodyScroll.querySelector('[data-stream-preview]');
    if (preEl) {
      preEl.textContent = modalState.streamStats.partialText
        || (modalState.streamStats.reasoningChars > 0 ? '模型正在内部思考中，可展开上方折叠栏查看实时思维链…' : '正在等待副接口首字响应…');
      preEl.scrollTop = preEl.scrollHeight;
    }
  }

  async function refreshScopedLargeAreas() {
    const cat = getCatalog?.();
    const engine = getEngine?.();
    if (!cat || !modalState.scopeIndex) return;
    const seq = ++areaLoadSeq;
    const scopeIds = [...modalState.selectedScopeIds];
    if (!scopeIds.length) {
      modalState.scopedAreas = [];
      modalState.scopedAreaByKey = new Map();
      modalState.scopedAreaTokens = 0;
      return;
    }
    modalState.loadingAreas = true;
    try {
      const res = await loadLargeAreasForScopes(cat, scopeIds, {
        scopeIndex: modalState.scopeIndex,
        data: engine?.data || {},
        perScopeCache: modalState.perScopeAreaCache,
      });
      if (seq !== areaLoadSeq) return;
      modalState.scopedAreas = res.areas || [];
      modalState.scopedAreaByKey = res.areaByKey || new Map();
      modalState.scopedAreaTokens = res.totalTokens || 0;
    } catch (err) {
      if (seq === areaLoadSeq) setStatus(err.message || String(err), 'warn');
    } finally {
      if (seq === areaLoadSeq) {
        modalState.loadingAreas = false;
        if (dialog?.open && modalState.subView === 'wizard' && modalState.activeStep === 2) render();
      }
    }
  }

  async function refreshReadinessOnly() {
    if (typeof inspectEnvironmentReadiness === 'function') {
      try {
        modalState.readiness = await inspectEnvironmentReadiness();
      } catch {
        modalState.readiness = null;
      }
    }
  }

  async function refreshChatCardContext({ preserveExistingDraft = true, extraBooksOverride = null } = {}) {
    const ctx = getContext?.() || {};
    const sig = `${ctx.groupId || ''}::${ctx.characterId ?? ''}::${ctx.chatId || ''}`;
    const sameChat = preserveExistingDraft && sig === modalState.chatSignature && modalState.wbEntries.length > 0;
    modalState.loadingContext = !sameChat;
    if (!sameChat) render({ preserveScroll: false });

    try {
      await refreshReadinessOnly();
      modalState.forbiddenBookNames = collectForbiddenSharedWorldbookNames(ctx, document);
      const nextExtras = Array.isArray(extraBooksOverride)
        ? extraBooksOverride
        : (sameChat ? modalState.extraLoadedBooks : []);

      const wbCat = await readCharacterWorldbookCatalog(ctx, {
        includePersona: true,
        additionalBooks: nextExtras,
        doc: document,
      });

      modalState.cards = wbCat.cards || [];
      modalState.primaryWorldbookLabel = wbCat.cards?.[0]?.primaryWorldbook || '';
      modalState.availableWorldbooks = wbCat.availableWorldbooks || [];
      modalState.extraLoadedBooks = nextExtras;
      modalState.wbEntries = wbCat.entries || [];
      modalState.wbByKey = new Map(modalState.wbEntries.map(e => [e.entryKey, e]));
      modalState.routeGroups = wbCat.routeGroups || [];
      modalState.personaInfo = wbCat.persona || null;

      const validKeys = new Set(modalState.wbEntries.map(e => e.entryKey));
      if (!sameChat && extraBooksOverride === null) {
        modalState.chatSignature = sig;
        modalState.selectedWorldKeys = new Set(wbCat.defaultWorldKeys || []);
        modalState.selectedCharKeys = new Set(wbCat.defaultCharKeys || []);
        modalState.includeCardBio = Boolean(wbCat.defaultIncludeCardBio);
        modalState.includePersona = false;
        modalState.draftCharacters = (wbCat.anchoredCharacters || []).map(cloneAnchor);
      } else {
        modalState.selectedWorldKeys = new Set([...modalState.selectedWorldKeys].filter(k => validKeys.has(k)));
        modalState.selectedCharKeys = new Set([...modalState.selectedCharKeys].filter(k => validKeys.has(k)));
        if (Array.isArray(wbCat.anchoredCharacters) && wbCat.anchoredCharacters.length && !modalState.draftCharacters.length) {
          modalState.draftCharacters = wbCat.anchoredCharacters.map(cloneAnchor);
        }
      }

      const cat = getCatalog?.();
      const engine = getEngine?.();
      if (cat && !modalState.scopeIndex) {
        modalState.scopeIndex = await inspectSpatialRegionScopes(cat, { data: engine?.data || {} });
      }
      if (modalState.scopeIndex && modalState.selectedScopeIds.size === 0) {
        const stagePlace = getActiveStagePlace?.();
        const allScopes = (modalState.scopeIndex.groups || []).flatMap(g => g.scopes);
        let matched = null;
        if (stagePlace) {
          const adminChain = [
            ...(Array.isArray(stagePlace.adminPath) ? stagePlace.adminPath : []),
            ...(Array.isArray(stagePlace.adminNodes) ? stagePlace.adminNodes.map(n => n?.id || n) : []),
            stagePlace.id,
          ];
          for (const aid of adminChain) {
            if (aid && modalState.scopeIndex.scopeById?.has(aid)) {
              matched = aid;
              break;
            }
          }
        }
        if (matched) modalState.selectedScopeIds.add(matched);
        else if (allScopes[0]) modalState.selectedScopeIds.add(allScopes[0].id);
        await refreshScopedLargeAreas();
      }
    } catch (err) {
      setStatus(err.message || String(err), 'error');
    } finally {
      modalState.loadingContext = false;
      render();
    }
  }

  async function resolvePickedEntityToSlot(entity, { isHome = false, keepStoryName = '', keepNote = '' } = {}) {
    const cat = getCatalog?.();
    const engine = getEngine?.();
    let finalEntity = entity;
    if (isHome && cat) {
      try {
        const prom = await promoteHomeAnchorEntity(entity, { catalog: cat, data: engine?.data || {} });
        if (prom?.entity) finalEntity = prom.entity;
      } catch {}
    }
    const stdPath = (cat ? await buildStandardAnchorPath(finalEntity, { catalog: cat, data: engine?.data || {} }) : '')
      || String(finalEntity?.name || finalEntity?.label || '').trim();
    return {
      entityId: finalEntity?.id || '',
      placeName: String(finalEntity?.name || finalEntity?.label || '').trim(),
      path: stdPath,
      ...(keepStoryName ? { storyName: keepStoryName } : {}),
      note: keepNote || '',
    };
  }

  async function suspendDialogForFocusPick(launcher) {
    rememberScrolls();
    const returnKey = currentViewScrollKey();
    if (dialog?.open) dialog.close();
    const reopen = () => {
      if (dialog && !dialog.open) dialog.showModal();
      render({ preserveScroll: false });
      restoreScrolls(returnKey);
    };
    await launcher(reopen);
  }

  async function persistAnchorsToPrimaryBook(nextAnchors, { showReceipt = false } = {}) {
    const ctx = getContext?.() || {};
    modalState.busy = true;
    render();
    try {
      let writeRes;
      if (!nextAnchors.length) {
        writeRes = await clearAllAnchorsFromPrimaryWorldbook({ context: ctx, doc: document });
        modalState.draftCharacters = [];
        setStatus(writeRes.bookName ? `已清空主世界书《${writeRes.bookName}》中的常驻据点条目` : '已清空角色常驻据点', 'ok');
      } else {
        writeRes = await saveAnchorsToCharacterPrimaryWorldbook({
          context: ctx,
          characterAnchors: nextAnchors,
          doc: document,
        });
        modalState.draftCharacters = nextAnchors.map(cloneAnchor);
        modalState.primaryWorldbookLabel = writeRes.bookName;
        if (showReceipt) {
          modalState.lastReceipt = {
            bookName: writeRes.bookName,
            characters: modalState.draftCharacters.map(cloneAnchor),
            contentText: writeRes.contentText,
          };
          modalState.subView = 'receipt';
          setStatus('', 'info');
        } else {
          setStatus(`已同步更新主世界书《${writeRes.bookName}》顶部常驻据点条目`, 'ok');
        }
      }
      await refreshReadinessOnly();
      await onSaved?.(writeRes.bookName);
    } catch (err) {
      setStatus(err.message || String(err), 'error');
    } finally {
      modalState.busy = false;
      render({ preserveScroll: !showReceipt });
    }
  }

  async function runAiQuickClassify({ forceRefresh = false } = {}) {
    if (modalState.classifyingDir || !modalState.wbEntries.length) return;
    const api = resolvePlannerApi();
    const activeEntries = modalState.wbEntries.filter(e => !e.disable);
    modalState.classifyingDir = true;
    modalState.classifyProgressText = `✦ 正在速览目录 (0/${activeEntries.length})…`;
    setStatus('', 'info');
    render();
    try {
      const tags = await aiQuickClassifyWorldbookEntries({
        entries: activeEntries,
        context: getContext?.(),
        subApiConfig: api.config,
        apiKey: api.apiKey,
        forceRefresh,
        onProgress: prog => {
          modalState.classifyProgressText = prog.batchTotal > 1
            ? `✦ 正在速览目录 (${prog.doneCount}/${prog.totalCount} · 第${prog.batchIndex}/${prog.batchTotal}批)…`
            : `✦ 正在速览目录 (${prog.totalCount} 条)…`;
          const btn = bodyScroll?.querySelector('[data-anchor-action="ai-quick-classify"]');
          if (btn) btn.textContent = modalState.classifyProgressText;
        },
        storage: keyStorage(),
        fetcher,
        customSender: customSenderOverride,
      });
      modalState.aiQuickTags = tags;
      if (modalState.wbFilter.startsWith('ai:')) {
        const want = modalState.wbFilter.slice(3);
        const stillExists = [...tags.values()].includes(want);
        if (!stillExists) modalState.wbFilter = 'all';
      }
      setStatus(`已完成世界书全量目录分类（仅发标题与触发词，共归类 ${tags.size} / ${activeEntries.length} 条）`, 'ok');
    } catch (err) {
      setStatus(`目录分类未完成：${err.message || String(err)}`, 'error');
    } finally {
      modalState.classifyingDir = false;
      modalState.classifyProgressText = '';
      render();
    }
  }

  async function runStep2AreaSuggest() {
    if (!modalState.scopedAreas.length) {
      setStatus('请先圈选至少 1 个活动行政区', 'warn');
      return;
    }
    const worldEntries = [...modalState.selectedWorldKeys].map(k => modalState.wbByKey.get(k)).filter(Boolean);
    const characterEntries = [...modalState.selectedCharKeys].map(k => modalState.wbByKey.get(k)).filter(Boolean);
    const s = currentSettings();
    const usePersona = s.castNarrativeIdentity === 'user_in_story' && modalState.includePersona;
    const api = resolvePlannerApi();

    activeAbort?.abort();
    const ctrl = new AbortController();
    activeAbort = ctrl;
    modalState.step2Phase = 'streaming';
    modalState.streamStats = { elapsedSec: 0, reasoningChars: 0, contentChars: 0, batchLabel: '', reasoningText: '', partialText: '', rawPartialText: '' };
    setStatus('', 'info');
    render({ preserveScroll: false });

    const projPrefix = modalState.stageProjectionMode === 'strict'
      ? ''
      : '【舞台投射指令：若角色原设属于架空校园、虚构地名或其他作品同城迁入，请直接将其投射分配到下方所选目录中最契合气质的大生活带，不要因城市不同而拒绝分配】';
    const combinedStep2Hint = [projPrefix, modalState.step2PreferenceText.trim()].filter(Boolean).join('；');

    try {
      const res = await suggestCharacterLargeAreas({
        context: getContext?.(),
        subApiConfig: api.config,
        apiKey: api.apiKey,
        cards: modalState.cards,
        worldEntries,
        characterEntries,
        customSummaryText: modalState.customSummaryText,
        includeCardBio: modalState.includeCardBio,
        includePersona: usePersona,
        persona: modalState.personaInfo,
        selectedAreas: modalState.scopedAreas,
        userHint: combinedStep2Hint,
        fetcher,
        customSender: customSenderOverride,
        signal: ctrl.signal,
        onProgress: updateStreamingDomInPlace,
      });
      if (ctrl.signal.aborted) return;
      modalState.lastAiTrace = {
        step: 2,
        reasoningText: res.reasoningText || modalState.streamStats.reasoningText || '',
        rawText: res.rawText || modalState.streamStats.rawPartialText || modalState.streamStats.partialText || '',
        finishReason: res.finishReason || '',
        elapsedSec: res.elapsedSec || modalState.streamStats.elapsedSec || 0,
        truncated: Boolean(res.truncated),
        errorMsg: '',
      };
      modalState.warnBanner = res.warn || '';
      const personaFold = usePersona && modalState.personaInfo?.name
        ? foldSmartKey(modalState.personaInfo.name, { compactSpaces: true })
        : '';
      modalState.suggestedCharacters = (res.characters || []).map(c => {
        const cFold = foldSmartKey(c.name, { compactSpaces: true });
        return {
          name: c.name,
          aliasesText: Array.isArray(c.aliases) ? c.aliases.join(', ') : '',
          isPlayerPersona: Boolean(personaFold && cFold === personaFold),
          workKind: c.workKind || '学校',
          profile: c.profile || '',
          homeAreaKeys: [...(c.homeAreaKeys || [])],
          workAreaKeys: [...(c.workAreaKeys || [])],
          leisureAreaKeys: [...(c.leisureAreaKeys || [])],
          recommendations: c.recommendations || [],
          prefText: '',
        };
      });
      if (res.truncated && modalState.suggestedCharacters.length > 0) {
        setStatus(`模型输出在末尾提前截断，已为你保留解析成功的 ${modalState.suggestedCharacters.length} 名角色片区（可展开查看原始回复或点重试）。`, 'warn');
      }
      modalState.step2Phase = 'slots';
      render({ preserveScroll: false });
    } catch (err) {
      if (ctrl.signal.aborted) return;
      modalState.lastAiTrace = {
        step: 2,
        reasoningText: err?.reasoningText || modalState.streamStats.reasoningText || '',
        rawText: err?.rawText || err?.partialText || modalState.streamStats.rawPartialText || modalState.streamStats.partialText || '',
        finishReason: err?.finishReason || '',
        elapsedSec: err?.elapsedSec || modalState.streamStats.elapsedSec || 0,
        truncated: true,
        errorMsg: err?.message || String(err),
      };
      modalState.step2Phase = modalState.suggestedCharacters.length ? 'slots' : 'scope';
      setStatus(err.message || String(err), 'error');
      render({ preserveScroll: false });
    } finally {
      if (activeAbort === ctrl) activeAbort = null;
    }
  }

  async function runStep3CandidatesPropose({ onlyMissing = false } = {}) {
    const cat = getCatalog?.();
    const engine = getEngine?.();
    if (!cat) return;

    const missingFoldSet = onlyMissing && modalState.step3MissingNames?.length
      ? new Set(modalState.step3MissingNames.map(n => foldSmartKey(n, { compactSpaces: true }) || n))
      : null;

    const sourceChars = missingFoldSet
      ? modalState.suggestedCharacters.filter(c => missingFoldSet.has(foldSmartKey(c.name, { compactSpaces: true }) || c.name))
      : modalState.suggestedCharacters;

    const drillAreaKeys = new Set();
    for (const c of sourceChars) {
      for (const k of c.homeAreaKeys || []) drillAreaKeys.add(k);
      if (c.workKind !== '无') for (const k of c.workAreaKeys || []) drillAreaKeys.add(k);
      for (const k of c.leisureAreaKeys || []) drillAreaKeys.add(k);
    }
    const areasToDrill = [...drillAreaKeys].map(k => modalState.scopedAreaByKey.get(k)).filter(Boolean);
    if (!areasToDrill.length) {
      setStatus('请至少保留 1 个要下钻的生活片区', 'warn');
      return;
    }

    const worldEntries = [...modalState.selectedWorldKeys].map(k => modalState.wbByKey.get(k)).filter(Boolean);
    const characterEntries = [...modalState.selectedCharKeys].map(k => modalState.wbByKey.get(k)).filter(Boolean);
    const charDossier = [
      ...worldEntries.map(e => `[世界观：${e.title}]\n${e.content.slice(0, 1400)}`),
      ...characterEntries.map(e => `[角色设定：${e.title}]\n${e.content.slice(0, 2000)}`),
      modalState.customSummaryText.trim() ? `[补充说明]\n${modalState.customSummaryText.trim()}` : '',
    ].filter(Boolean).join('\n\n---\n\n');

    const targetCharacters = sourceChars.map(c => {
      const charBoundKeys = [
        ...(c.homeAreaKeys || []),
        ...(c.workKind !== '无' ? (c.workAreaKeys || []) : []),
        ...(c.leisureAreaKeys || []),
      ].filter(Boolean);
      const slotDesc = [
        c.homeAreaKeys?.length ? `住处片区=${c.homeAreaKeys.map(k => modalState.scopedAreaByKey.get(k)?.label || k).join('、')}` : '',
        c.workKind === '无' ? '无固定学校或单位' : `${c.workKind}片区=${(c.workAreaKeys || []).map(k => modalState.scopedAreaByKey.get(k)?.label || k).join('、')}`,
        c.leisureAreaKeys?.length ? `休闲片区=${c.leisureAreaKeys.map(k => modalState.scopedAreaByKey.get(k)?.label || k).join('、')}` : '',
        c.prefText?.trim() ? `单人要求=${c.prefText.trim()}` : '',
      ].filter(Boolean);
      return {
        name: c.name,
        aliases: splitAliases(c.aliasesText),
        isPlayerPersona: Boolean(c.isPlayerPersona),
        profile: `${c.profile}${slotDesc.length ? `｜${slotDesc.join('；')}` : ''}`,
        boundAreaLabels: slotDesc,
        boundAreaKeys: [...new Set(charBoundKeys)],
      };
    });

    const api = resolvePlannerApi();
    activeAbort?.abort();
    const ctrl = new AbortController();
    activeAbort = ctrl;
    modalState.activeStep = 3;
    modalState.step3Streaming = true;
    modalState.streamStats = { elapsedSec: 0, reasoningChars: 0, contentChars: 0, batchLabel: '', reasoningText: '', partialText: '', rawPartialText: '' };
    setStatus('', 'info');
    render({ preserveScroll: false });

    try {
      const res = await proposeCharacterAnchorCandidates({
        context: getContext?.(),
        catalog: cat,
        data: engine?.data || {},
        subApiConfig: api.config,
        apiKey: api.apiKey,
        targetCharacters,
        characterDossierText: charDossier,
        selectedAreas: areasToDrill,
        userFeedback: modalState.step2PreferenceText,
        fetcher,
        customSender: customSenderOverride,
        signal: ctrl.signal,
        onProgress: updateStreamingDomInPlace,
      });
      if (ctrl.signal.aborted) return;
      modalState.lastAiTrace = {
        step: 3,
        reasoningText: res.reasoningText || modalState.streamStats.reasoningText || '',
        rawText: res.rawText || modalState.streamStats.rawPartialText || modalState.streamStats.partialText || '',
        finishReason: res.finishReason || '',
        elapsedSec: modalState.streamStats.elapsedSec || 0,
        truncated: Boolean(res.truncated),
        errorMsg: res.lastErrorMessage || '',
      };
      const byStep2Key = new Map(modalState.suggestedCharacters.map(c => [foldSmartKey(c.name, { compactSpaces: true }) || c.name, c]));
      const incomingCands = (res.candidateSets || []).map(cand => {
        const s2 = byStep2Key.get(foldSmartKey(cand.name, { compactSpaces: true }) || cand.name);
        if (s2?.workKind === '无') cand.workKind = '无';
        if (s2?.aliasesText && (!cand.aliases || !cand.aliases.length)) {
          cand.aliases = splitAliases(s2.aliasesText);
        }
        return cand;
      });

      if (onlyMissing && modalState.batchCandidates.length) {
        const mergedMap = new Map(
          modalState.batchCandidates.map(c => [foldSmartKey(c.name, { compactSpaces: true }) || c.name, c])
        );
        for (const inc of incomingCands) {
          mergedMap.set(foldSmartKey(inc.name, { compactSpaces: true }) || inc.name, inc);
        }
        modalState.batchCandidates = [...mergedMap.values()];
      } else {
        modalState.batchCandidates = incomingCands;
      }

      const presentFoldSet = new Set(
        modalState.batchCandidates.map(c => foldSmartKey(c.name, { compactSpaces: true }) || c.name)
      );
      modalState.step3MissingNames = modalState.suggestedCharacters
        .map(c => c.name)
        .filter(n => n && !presentFoldSet.has(foldSmartKey(n, { compactSpaces: true }) || n));

      modalState.batchDirectoryStats = res.directoryStats || modalState.batchDirectoryStats || null;
      modalState.step3Streaming = false;
      if (modalState.step3MissingNames.length > 0 && res.lastErrorMessage) {
        setStatus(`部分批次提示：${res.lastErrorMessage}（已为你保留成功生成的 ${modalState.batchCandidates.length} 名角色）`, 'warn');
      }
      render({ preserveScroll: false });
    } catch (err) {
      if (ctrl.signal.aborted) return;
      modalState.lastAiTrace = {
        step: 3,
        reasoningText: err?.reasoningText || modalState.streamStats.reasoningText || '',
        rawText: err?.rawText || err?.partialText || modalState.streamStats.rawPartialText || modalState.streamStats.partialText || '',
        finishReason: err?.finishReason || '',
        elapsedSec: err?.elapsedSec || modalState.streamStats.elapsedSec || 0,
        truncated: true,
        errorMsg: err?.message || String(err),
      };
      modalState.step3Streaming = false;
      if (!modalState.batchCandidates.length) {
        modalState.lastAiTrace.step = 2;
        modalState.activeStep = 2;
        modalState.step2Phase = 'slots';
      }
      setStatus(err.message || String(err), 'error');
      render({ preserveScroll: false });
    } finally {
      if (activeAbort === ctrl) activeAbort = null;
    }
  }

  async function runManualPlaceSearch(queryText) {
    const cat = getCatalog?.();
    const slotKey = modalState.manualSearchSlot;
    if (!cat || !slotKey) return;
    const seq = ++manualSearchSeq;
    const q = String(queryText || '').trim();
    if (!q) {
      modalState.manualSearchResults = [];
      const box = bodyScroll?.querySelector(`[data-manual-search-results="${slotKey}"]`);
      if (box) box.innerHTML = `<div class="lj-cmodal-muted" style="padding:4px 2px;font-size:12px;">输入关键词即可从当前地图包检索点位</div>`;
      return;
    }
    try {
      let items = [];
      if (typeof cat.search === 'function') {
        items = (await cat.search(q, { limit: 16 })) || [];
      } else if (typeof cat.startTextSearch === 'function') {
        await new Promise(resolve => {
          cat.startTextSearch(q, {
            pageSize: 16,
            requestScope: 'cast-manual-search',
            onUpdate(ev) {
              if (ev.type === 'first' || ev.type === 'complete') {
                items = (ev.result?.items || []).map(x => x.entity || x);
                if (ev.type === 'complete') resolve();
              } else if (ev.type === 'error') resolve();
            },
          }).then(resolve, resolve);
        });
      }
      if (seq !== manualSearchSeq) return;
      modalState.manualSearchResults = items.filter(it => it && !it.browseOnly).slice(0, 14);
      const box = bodyScroll?.querySelector(`[data-manual-search-results="${slotKey}"]`);
      if (box) {
        box.innerHTML = modalState.manualSearchResults.length
          ? modalState.manualSearchResults.map((item, rIdx) =>
              `<button type="button" class="lj-cmodal-search-hit" data-anchor-action="pick-manual-search-hit" data-slot="${slotKey}" data-hit-idx="${rIdx}">` +
                `<strong>${esc(item.name || item.label)}</strong>` +
                `<small>${esc(item.displayType || item.type || '')}</small>` +
              `</button>`
            ).join('')
          : `<div class="lj-cmodal-muted" style="padding:4px 2px;font-size:12px;">未找到匹配的地图点位</div>`;
      }
    } catch {}
  }

  function openManualForm(existingChar = null) {
    if (existingChar) {
      modalState.manualDraft = {
        editingKey: foldSmartKey(existingChar.name, { compactSpaces: true }) || existingChar.name,
        name: existingChar.name,
        aliasesText: splitAliases(existingChar.aliases).join(', '),
        isPlayerPersona: Boolean(existingChar.isPlayerPersona),
        profile: existingChar.profile || '',
        workKind: existingChar.workOrSchool ? (existingChar.workKind === '学校' ? '学校' : '工作') : '无',
        home: existingChar.home ? { ...existingChar.home } : { path: '', placeName: '', storyName: '', note: '' },
        work: existingChar.workOrSchool ? { ...existingChar.workOrSchool } : { path: '', placeName: '', storyName: '', note: '' },
        hangout: existingChar.hangouts?.[0] ? { ...existingChar.hangouts[0] } : { path: '', placeName: '', storyName: '', note: '' },
      };
    } else {
      modalState.manualDraft = {
        editingKey: '',
        name: '',
        aliasesText: '',
        isPlayerPersona: false,
        profile: '',
        workKind: '学校',
        home: { path: '', placeName: '', storyName: '', note: '' },
        work: { path: '', placeName: '', storyName: '', note: '' },
        hangout: { path: '', placeName: '', storyName: '', note: '' },
      };
    }
    modalState.manualSearchSlot = '';
    modalState.manualSearchQuery = '';
    modalState.manualSearchResults = [];
    modalState.subView = 'manualEdit';
    setStatus('', 'info');
    render({ preserveScroll: false });
  }

  async function handleClick(event) {
    const btn = event.target?.closest?.('[data-anchor-action]');
    if (!btn) return;
    const act = btn.dataset.anchorAction;

    if (act === 'hide-modal') {
      close({ preserveProgress: true });
      return;
    }
    if (act === 'go-overview') {
      modalState.subView = 'overview';
      setStatus('', 'info');
      render();
      return;
    }
    if (act === 'enter-wizard') {
      modalState.subView = 'wizard';
      modalState.activeStep = 1;
      setStatus('', 'info');
      render();
      return;
    }
    if (act === 'jump-extra-books') {
      modalState.subView = 'wizard';
      modalState.activeStep = 1;
      modalState.extraBooksDrawerOpen = true;
      modalState.pinnedExtraBookSet = new Set(modalState.extraLoadedBooks);
      setStatus('', 'info');
      render({ preserveScroll: false });
      return;
    }
    if (act === 'open-manual-create') {
      openManualForm(null);
      return;
    }
    if (act === 'open-manual-edit') {
      const idx = Number(btn.dataset.charIdx);
      const targetChar = modalState.draftCharacters[idx];
      if (targetChar) openManualForm(targetChar);
      return;
    }
    if (act === 'delete-overview-char') {
      const idx = Number(btn.dataset.charIdx);
      const next = modalState.draftCharacters.filter((_, i) => i !== idx);
      await persistAnchorsToPrimaryBook(next, { showReceipt: false });
      return;
    }
    if (act === 'overview-map-pick') {
      if (typeof beginMapPick !== 'function') return;
      const idx = Number(btn.dataset.charIdx);
      const slotSpec = btn.dataset.slot || 'home';
      const targetChar = modalState.draftCharacters[idx];
      if (!targetChar) return;
      const isHome = slotSpec === 'home';
      const slotLabel = isHome ? '住处' : slotSpec === 'work' ? targetChar.workKind : '常去处';
      await suspendDialogForFocusPick(reopen => beginMapPick({
        mode: 'anchor',
        charName: targetChar.name,
        slotLabel,
        returnLabel: `角色据点总览 · ${targetChar.name}（${slotLabel}）`,
        onPicked: async entity => {
          const prevSlot = isHome
            ? targetChar.home
            : slotSpec === 'work'
              ? targetChar.workOrSchool
              : targetChar.hangouts?.[Number(slotSpec.split(':')[1] || 0)];
          const updatedSlot = await resolvePickedEntityToSlot(entity, {
            isHome,
            keepStoryName: prevSlot?.storyName || '',
            keepNote: prevSlot?.note || '',
          });
          const nextList = modalState.draftCharacters.map(cloneAnchor);
          if (isHome) nextList[idx].home = updatedSlot;
          else if (slotSpec === 'work') nextList[idx].workOrSchool = updatedSlot;
          else {
            const hIdx = Number(slotSpec.split(':')[1] || 0);
            nextList[idx].hangouts ||= [];
            nextList[idx].hangouts[hIdx] = updatedSlot;
          }
          reopen();
          await persistAnchorsToPrimaryBook(nextList, { showReceipt: false });
        },
        onCancel: reopen,
      }));
      return;
    }

    // Environment health actions
    if (act === 'toggle-bind-book-picker') {
      const bindable = modalState.availableWorldbooks.filter(b =>
        b && !modalState.forbiddenBookNames.has(b) && !modalState.forbiddenBookNames.has(b.toLowerCase())
      );
      modalState.bindBookPickerOpen = !modalState.bindBookPickerOpen;
      modalState.bindBookDraftName = bindable[0] || '';
      render();
      return;
    }
    if (act === 'confirm-bind-existing-book' || act === 'create-and-bind-primary-book') {
      modalState.fixingEnv = true;
      render();
      try {
        const isBind = act === 'confirm-bind-existing-book';
        const res = await bindOrCreatePrimaryWorldbookForActiveCard({
          context: getContext?.(),
          mode: isBind ? 'bind' : 'create',
          targetBookName: isBind ? modalState.bindBookDraftName : '',
          doc: document,
        });
        modalState.bindBookPickerOpen = false;
        await refreshChatCardContext({ preserveExistingDraft: true });
        setStatus(`已将主世界书《${res.bookName}》绑定至当前角色卡`, 'ok');
      } catch (err) {
        setStatus(err.message || String(err), 'error');
      } finally {
        modalState.fixingEnv = false;
        render();
      }
      return;
    }
    if (act === 'fix-mount-global' && typeof mountGlobalCompanionWorldbook === 'function') {
      modalState.fixingEnv = true;
      render();
      try {
        const res = await mountGlobalCompanionWorldbook();
        await refreshReadinessOnly();
        setStatus(`已自动挂载全局配套世界书《${res.bookName}》`, 'ok');
      } catch (err) {
        setStatus(err.message || String(err), 'error');
      } finally {
        modalState.fixingEnv = false;
        render();
      }
      return;
    }
    if (act === 'fix-inject-bound' && typeof injectBoundCharacterWorldbook === 'function') {
      modalState.fixingEnv = true;
      render();
      try {
        const res = await injectBoundCharacterWorldbook();
        await refreshReadinessOnly();
        setStatus(`已补入当前绑定角色世界书《${res.bookName}》`, 'ok');
      } catch (err) {
        setStatus(err.message || String(err), 'error');
      } finally {
        modalState.fixingEnv = false;
        render();
      }
      return;
    }
    if (act === 'clean-injected-wb' && typeof cleanInjectedCharacterWorldbook === 'function') {
      modalState.fixingEnv = true;
      render();
      try {
        const res = await cleanInjectedCharacterWorldbook({ bookName: modalState.readiness?.boundPrimaryBook ?? modalState.primaryWorldbookLabel });
        modalState.draftCharacters = [];
        await refreshReadinessOnly();
        await onSaved?.(res.bookName);
        setStatus(`已从《${res.bookName}》清理本扩展注入条目（共移除 ${res.removedCount} 条，原设条目毫发无损）`, 'ok');
      } catch (err) {
        setStatus(err.message || String(err), 'error');
      } finally {
        modalState.fixingEnv = false;
        render();
      }
      return;
    }
    if (act === 'refresh-readiness') {
      await refreshReadinessOnly();
      render();
      return;
    }

    // Manual form actions
    if (act === 'set-manual-workkind' && modalState.manualDraft) {
      modalState.manualDraft.workKind = btn.dataset.kind || '学校';
      render();
      return;
    }
    if (act === 'toggle-manual-search') {
      const slot = btn.dataset.slot || '';
      modalState.manualSearchSlot = modalState.manualSearchSlot === slot ? '' : slot;
      modalState.manualSearchQuery = '';
      modalState.manualSearchResults = [];
      render();
      return;
    }
    if (act === 'pick-manual-search-hit' && modalState.manualDraft) {
      const slot = btn.dataset.slot || 'home';
      const hit = modalState.manualSearchResults[Number(btn.dataset.hitIdx)];
      if (!hit) return;
      const prev = modalState.manualDraft[slot] || {};
      modalState.manualDraft[slot] = await resolvePickedEntityToSlot(hit, {
        isHome: slot === 'home',
        keepStoryName: prev.storyName || '',
        keepNote: prev.note || '',
      });
      modalState.manualSearchSlot = '';
      render();
      return;
    }
    if (act === 'manual-map-pick' && modalState.manualDraft && typeof beginMapPick === 'function') {
      const slot = btn.dataset.slot || 'home';
      const d = modalState.manualDraft;
      const slotLabel = slot === 'home' ? '住处' : slot === 'work' ? d.workKind : '常去处';
      await suspendDialogForFocusPick(reopen => beginMapPick({
        mode: 'anchor',
        charName: d.name || '新角色',
        slotLabel,
        returnLabel: `手动编辑角色 · ${slotLabel}`,
        onPicked: async entity => {
          const prev = d[slot] || {};
          d[slot] = await resolvePickedEntityToSlot(entity, {
            isHome: slot === 'home',
            keepStoryName: prev.storyName || '',
            keepNote: prev.note || '',
          });
          reopen();
        },
        onCancel: reopen,
      }));
      return;
    }
    if (act === 'save-manual-char' && modalState.manualDraft) {
      const d = modalState.manualDraft;
      const cleanName = String(d.name || '').trim();
      if (!cleanName) {
        setStatus('请填写角色标准全名', 'warn');
        return;
      }
      if (!d.home?.path) {
        setStatus('请先为该角色选定「住处」对应的真实地图点位或街区', 'warn');
        return;
      }
      const record = {
        name: cleanName,
        aliases: splitAliases(d.aliasesText),
        ...(d.isPlayerPersona ? { isPlayerPersona: true } : {}),
        profile: d.profile || '',
        home: { ...d.home },
        workKind: d.workKind !== '无' && d.work?.path ? d.workKind : '无',
        workOrSchool: d.workKind !== '无' && d.work?.path ? { ...d.work } : null,
        hangouts: d.hangout?.path ? [{ ...d.hangout }] : [],
      };
      let baseList = modalState.draftCharacters.map(cloneAnchor);
      if (d.editingKey) {
        baseList = baseList.filter(c => (foldSmartKey(c.name, { compactSpaces: true }) || c.name) !== d.editingKey);
      }
      const merged = mergeCharacterAnchors(baseList, [record]);
      modalState.subView = 'overview';
      await persistAnchorsToPrimaryBook(merged, { showReceipt: false });
      return;
    }

    // Wizard navigation & Step 1 actions
    if (act === 'goto-step') {
      const nextStep = Number(btn.dataset.step) || 1;
      modalState.subView = 'wizard';
      modalState.activeStep = nextStep;
      render({ preserveScroll: false });
      return;
    }
    if (act === 'go-step1') {
      modalState.subView = 'wizard';
      modalState.activeStep = 1;
      render();
      return;
    }
    if (act === 'step1-next') {
      const hasCharInput = modalState.selectedCharKeys.size > 0
        || Boolean(modalState.customSummaryText.trim())
        || modalState.includeCardBio
        || (currentSettings().castNarrativeIdentity === 'user_in_story' && modalState.includePersona && modalState.personaInfo?.name);
      if (!hasCharInput) {
        setStatus('请至少勾选 1 条「排角色」条目，或展开「＋ 手填补充背景」输入人物设定', 'warn');
        return;
      }
      modalState.activeStep = 2;
      if (modalState.step2Phase !== 'slots') modalState.step2Phase = 'scope';
      setStatus('', 'info');
      render({ preserveScroll: false });
      return;
    }
    if (act === 'toggle-extra-books') {
      modalState.extraBooksDrawerOpen = !modalState.extraBooksDrawerOpen;
      if (modalState.extraBooksDrawerOpen) {
        modalState.pinnedExtraBookSet = new Set(modalState.extraLoadedBooks);
      }
      render();
      return;
    }
    if (act === 'set-extra-filter') {
      modalState.extraBooksFilter = btn.dataset.filter || 'all';
      const box = bodyScroll?.querySelector('.lj-cmodal-extra-list');
      if (box) box.innerHTML = renderExtraBooksChecklistRowsHtml();
      render();
      return;
    }
    if (act === 'clear-extra-books') {
      await refreshChatCardContext({ preserveExistingDraft: true, extraBooksOverride: [] });
      return;
    }
    if (act === 'remove-extra-book') {
      const targetBook = btn.dataset.book || '';
      const nextList = modalState.extraLoadedBooks.filter(b => b !== targetBook);
      await refreshChatCardContext({ preserveExistingDraft: true, extraBooksOverride: nextList });
      return;
    }
    if (act === 'ai-quick-classify') {
      await runAiQuickClassify({ forceRefresh: false });
      return;
    }
    if (act === 'ai-quick-classify-force') {
      await runAiQuickClassify({ forceRefresh: true });
      return;
    }
    if (act === 'toggle-batch-menu') {
      modalState.batchMenuOpen = !modalState.batchMenuOpen;
      render();
      return;
    }
    if (act === 'toggle-custom-summary') {
      modalState.customSummaryOpen = !modalState.customSummaryOpen;
      render();
      return;
    }
    if (act === 'set-wb-filter') {
      modalState.wbFilter = btn.dataset.filter || 'all';
      render();
      return;
    }
    if (act === 'set-entry-role') {
      const ek = btn.dataset.entryKey || '';
      const role = btn.dataset.role || 'none';
      modalState.selectedWorldKeys.delete(ek);
      modalState.selectedCharKeys.delete(ek);
      if (role === 'world') modalState.selectedWorldKeys.add(ek);
      else if (role === 'char') modalState.selectedCharKeys.add(ek);
      render();
      return;
    }
    if (act === 'batch-mark') {
      const role = btn.dataset.role || 'none';
      for (const e of filteredStep1Entries()) {
        modalState.selectedWorldKeys.delete(e.entryKey);
        modalState.selectedCharKeys.delete(e.entryKey);
        if (role === 'world') modalState.selectedWorldKeys.add(e.entryKey);
        else if (role === 'char') modalState.selectedCharKeys.add(e.entryKey);
      }
      render();
      return;
    }
    if (act === 'open-reader') {
      rememberScrolls();
      modalState.readingEntryKey = btn.dataset.entryKey || '';
      modalState.lastReadEntryKey = modalState.readingEntryKey;
      modalState.subView = 'reader';
      render({ preserveScroll: false });
      return;
    }
    if (act === 'reader-back') {
      modalState.subView = 'wizard';
      modalState.activeStep = 1;
      render({ preserveScroll: false });
      restoreScrolls('wizard_1');
      return;
    }

    // Step 2 actions
    if (act === 'set-stage-projection') {
      modalState.stageProjectionMode = btn.dataset.proj === 'strict' ? 'strict' : 'project';
      render();
      return;
    }
    if (act === 'toggle-inline-scopes') {
      modalState.inlineScopeDrawerOpen = !modalState.inlineScopeDrawerOpen;
      if (modalState.inlineScopeDrawerOpen) {
        modalState.pinnedInlineScopeSet = new Set(modalState.selectedScopeIds);
      }
      render();
      return;
    }
    if (act === 'repin-inline-scopes') {
      modalState.pinnedInlineScopeSet = new Set(modalState.selectedScopeIds);
      const box = bodyScroll?.querySelector('[data-inline-scope-list]');
      if (box) box.innerHTML = renderInlineScopesChecklistHtml();
      return;
    }
    if (act === 'remove-scope') {
      const sid = btn.dataset.scopeId || '';
      modalState.selectedScopeIds.delete(sid);
      await refreshScopedLargeAreas();
      render();
      return;
    }
    if (act === 'jump-main-scope-pick' && typeof beginScopePick === 'function') {
      await suspendDialogForFocusPick(reopen => beginScopePick({
        scopeIndex: modalState.scopeIndex,
        selectedIds: [...modalState.selectedScopeIds],
        returnLabel: '第 ② 步：圈选活动大地区',
        onPicked: async finalIds => {
          modalState.selectedScopeIds = new Set(finalIds);
          await refreshScopedLargeAreas();
          reopen();
        },
        onCancel: reopen,
      }));
      return;
    }
    if (act === 'run-step2-suggest') {
      await runStep2AreaSuggest();
      return;
    }
    if (act === 'cancel-stream-scope') {
      activeAbort?.abort();
      activeAbort = null;
      modalState.step2Phase = 'scope';
      render({ preserveScroll: false });
      return;
    }
    if (act === 'go-step2-scope') {
      modalState.activeStep = 2;
      modalState.step2Phase = 'scope';
      render({ preserveScroll: false });
      return;
    }
    if (act === 'go-step2-slots') {
      modalState.activeStep = 2;
      modalState.step2Phase = modalState.suggestedCharacters.length ? 'slots' : 'scope';
      render();
      return;
    }
    if (act === 'set-step2-workkind') {
      const c = modalState.suggestedCharacters[Number(btn.dataset.charIdx)];
      if (c) {
        c.workKind = btn.dataset.kind || '学校';
        if (c.workKind !== '无' && (!c.workAreaKeys || !c.workAreaKeys.length)) {
          c.workAreaKeys = c.homeAreaKeys?.length ? [c.homeAreaKeys[0]] : (modalState.scopedAreas[0] ? [modalState.scopedAreas[0].areaKey] : []);
        }
        render();
      }
      return;
    }
    if (act === 'remove-char-area') {
      const c = modalState.suggestedCharacters[Number(btn.dataset.charIdx)];
      const field = btn.dataset.slotField;
      const ak = btn.dataset.areaKey;
      if (c && Array.isArray(c[field])) {
        c[field] = c[field].filter(x => x !== ak);
        render();
      }
      return;
    }
    if (act === 'run-step3-propose') {
      await runStep3CandidatesPropose({ onlyMissing: false });
      return;
    }
    if (act === 'retry-step3-missing') {
      await runStep3CandidatesPropose({ onlyMissing: true });
      return;
    }

    // Step 3 actions
    if (act === 'cancel-stream-slots') {
      activeAbort?.abort();
      activeAbort = null;
      modalState.step3Streaming = false;
      modalState.activeStep = 2;
      modalState.step2Phase = 'slots';
      render({ preserveScroll: false });
      return;
    }
    if (act === 'set-step3-workkind') {
      const cand = modalState.batchCandidates[Number(btn.dataset.charIdx)];
      if (cand) {
        cand.workKind = btn.dataset.kind || '学校';
        render();
      }
      return;
    }
    if (act === 'pick-step3-cand') {
      const cand = modalState.batchCandidates[Number(btn.dataset.charIdx)];
      const slot = btn.dataset.slot;
      const idx = Number(btn.dataset.candIdx);
      if (!cand) return;
      if (slot === 'home') cand.selectedHomeIdx = idx;
      else if (slot === 'work') cand.selectedWorkIdx = idx;
      else if (slot === 'hangout') {
        const cur = Array.isArray(cand.selectedHangoutIndices) ? [...cand.selectedHangoutIndices] : [0];
        if (cur.includes(idx)) {
          if (cur.length > 1) cand.selectedHangoutIndices = cur.filter(i => i !== idx);
        } else {
          cand.selectedHangoutIndices = [...cur, idx].slice(-2);
        }
      }
      render();
      return;
    }
    if (act === 'apply-peer-reuse') {
      const cIdx = Number(btn.dataset.charIdx);
      const rIdx = Number(btn.dataset.reuseIdx);
      const cand = modalState.batchCandidates[cIdx];
      if (!cand) return;
      const target = collectPeerReuseTargets(cand.name)[rIdx];
      if (!target) return;
      const cloned = { ...target.slotObj };
      if (target.slotKind === 'work') {
        if (cand.workKind === '无') cand.workKind = '学校';
        cand.workCandidates = [cloned, ...(cand.workCandidates || []).filter(x => x.path !== cloned.path)];
        cand.selectedWorkIdx = 0;
      } else if (target.slotKind === 'home') {
        cand.homeCandidates = [cloned, ...(cand.homeCandidates || []).filter(x => x.path !== cloned.path)];
        cand.selectedHomeIdx = 0;
      } else {
        cand.hangoutCandidates = [cloned, ...(cand.hangoutCandidates || []).filter(x => x.path !== cloned.path)];
        cand.selectedHangoutIndices = [0];
      }
      render();
      return;
    }
    if (act === 'step3-map-pick' && typeof beginMapPick === 'function') {
      const cIdx = Number(btn.dataset.charIdx);
      const slot = btn.dataset.slot || 'home';
      const cand = modalState.batchCandidates[cIdx];
      if (!cand) return;
      const slotLabel = slot === 'home' ? '住处' : slot === 'work' ? cand.workKind : '常去处';
      await suspendDialogForFocusPick(reopen => beginMapPick({
        mode: 'anchor',
        charName: cand.name,
        slotLabel,
        returnLabel: `第 ③ 步 · ${cand.name}（${slotLabel}）`,
        onPicked: async entity => {
          const curSlot = slot === 'home'
            ? cand.homeCandidates?.[cand.selectedHomeIdx ?? 0]
            : slot === 'work'
              ? cand.workCandidates?.[cand.selectedWorkIdx ?? 0]
              : cand.hangoutCandidates?.[cand.selectedHangoutIndices?.[0] ?? 0];
          const pickedCand = await resolvePickedEntityToSlot(entity, {
            isHome: slot === 'home',
            keepStoryName: curSlot?.storyName || '',
            keepNote: curSlot?.note || '地图手选据点',
          });
          if (slot === 'home') {
            cand.homeCandidates = [pickedCand, ...(cand.homeCandidates || []).filter(x => x.path !== pickedCand.path)];
            cand.selectedHomeIdx = 0;
          } else if (slot === 'work') {
            cand.workCandidates = [pickedCand, ...(cand.workCandidates || []).filter(x => x.path !== pickedCand.path)];
            cand.selectedWorkIdx = 0;
          } else {
            cand.hangoutCandidates = [pickedCand, ...(cand.hangoutCandidates || []).filter(x => x.path !== pickedCand.path)];
            cand.selectedHangoutIndices = [0];
          }
          reopen();
        },
        onCancel: reopen,
      }));
      return;
    }
    if (act === 'commit-step3-anchors') {
      const incoming = modalState.batchCandidates
        .map(materializeCandidateSelection)
        .filter(Boolean);
      if (!incoming.length) return;
      const merged = mergeCharacterAnchors(modalState.draftCharacters, incoming);
      await persistAnchorsToPrimaryBook(merged, { showReceipt: true });
      return;
    }
    if (act === 'receipt-back') {
      modalState.subView = 'wizard';
      modalState.activeStep = 3;
      render({ preserveScroll: false });
    }
  }

  function handleInput(event) {
    const t = event.target;
    if (!t) return;

    if (t.hasAttribute('data-extra-books-search')) {
      modalState.extraBooksQuery = t.value;
      const box = bodyScroll?.querySelector('.lj-cmodal-extra-list');
      if (box) box.innerHTML = renderExtraBooksChecklistRowsHtml();
      return;
    }
    if (t.hasAttribute('data-wb-entry-search')) {
      modalState.wbQuery = t.value;
      const scrollEl = bodyScroll?.querySelector('.lj-cmodal-entry-scroll');
      if (scrollEl) scrollEl.innerHTML = renderStep1EntryRowsHtml(filteredStep1Entries());
      return;
    }
    if (t.dataset.anchorTextarea === 'customSummaryText') {
      modalState.customSummaryText = t.value;
      return;
    }
    if (t.hasAttribute('data-inline-scope-search')) {
      modalState.scopeQuery = t.value;
      const box = bodyScroll?.querySelector('.lj-cmodal-extra-list');
      if (box) box.innerHTML = renderInlineScopesChecklistHtml();
      return;
    }
    if (t.hasAttribute('data-step2-pref')) {
      modalState.step2PreferenceText = t.value;
      return;
    }
    if (t.dataset.step2Alias !== undefined) {
      const c = modalState.suggestedCharacters[Number(t.dataset.step2Alias)];
      if (c) c.aliasesText = t.value;
      return;
    }
    if (t.dataset.step2CharPref !== undefined) {
      const c = modalState.suggestedCharacters[Number(t.dataset.step2CharPref)];
      if (c) c.prefText = t.value;
      return;
    }
    if (t.dataset.step3Alias !== undefined) {
      const cand = modalState.batchCandidates[Number(t.dataset.step3Alias)];
      if (cand) cand.aliases = splitAliases(t.value);
      return;
    }
    if (t.dataset.step3SlotEdit) {
      const [cIdxStr, slotKind, prop] = t.dataset.step3SlotEdit.split(':');
      const cand = modalState.batchCandidates[Number(cIdxStr)];
      if (!cand) return;
      const slotObj = slotKind === 'home'
        ? cand.homeCandidates?.[cand.selectedHomeIdx ?? 0]
        : slotKind === 'work'
          ? cand.workCandidates?.[cand.selectedWorkIdx ?? 0]
          : cand.hangoutCandidates?.[cand.selectedHangoutIndices?.[0] ?? 0];
      if (slotObj) slotObj[prop] = t.value;
      return;
    }
    if (t.dataset.manualField && modalState.manualDraft) {
      modalState.manualDraft[t.dataset.manualField] = t.value;
      return;
    }
    if (t.dataset.manualSlotField && modalState.manualDraft) {
      const [slotKey, prop] = t.dataset.manualSlotField.split(':');
      (modalState.manualDraft[slotKey] ||= {})[prop] = t.value;
      return;
    }
    if (t.dataset.manualPlaceSearch) {
      modalState.manualSearchQuery = t.value;
      if (!event.isComposing) void runManualPlaceSearch(t.value);
    }
  }

  async function handleChange(event) {
    const t = event.target;
    if (!t) return;

    if (t.matches('select[data-anchor-slot-select="anchorPlanner"]')) {
      await updatePlannerSlotBinding(t.value);
      setStatus('选址副接口预设已切换', 'ok');
      return;
    }
    if (t.hasAttribute('data-anchor-bind-select')) {
      modalState.bindBookDraftName = t.value;
      return;
    }
    if (t.dataset.anchorExtraBook !== undefined) {
      const bookName = t.dataset.anchorExtraBook;
      const set = new Set(modalState.extraLoadedBooks);
      if (t.checked) set.add(bookName);
      else set.delete(bookName);
      await refreshChatCardContext({ preserveExistingDraft: true, extraBooksOverride: [...set] });
      return;
    }
    if (t.dataset.anchorCheck) {
      modalState[t.dataset.anchorCheck] = Boolean(t.checked);
      render();
      return;
    }
    if (t.hasAttribute('data-wb-sort-select')) {
      modalState.wbSortMode = t.value || 'default';
      const scrollEl = bodyScroll?.querySelector('.lj-cmodal-entry-scroll');
      if (scrollEl) scrollEl.innerHTML = renderStep1EntryRowsHtml(filteredStep1Entries());
      return;
    }
    if (t.hasAttribute('data-inline-scope-sort')) {
      modalState.scopeSortMode = t.value || 'default';
      const box = bodyScroll?.querySelector('[data-inline-scope-list]');
      if (box) box.innerHTML = renderInlineScopesChecklistHtml();
      return;
    }
    if (t.dataset.anchorScopeCheck !== undefined) {
      const sid = t.dataset.anchorScopeCheck;
      if (t.checked) modalState.selectedScopeIds.add(sid);
      else modalState.selectedScopeIds.delete(sid);
      const labelEl = t.closest('.lj-cmodal-book-check-item');
      if (labelEl) labelEl.classList.toggle('is-checked', Boolean(t.checked));
      await refreshScopedLargeAreas();
      const pillsEl = bodyScroll?.querySelector('.lj-cmodal-scope-pills');
      const scopeById = modalState.scopeIndex?.scopeById || new Map();
      const selectedScopes = [...modalState.selectedScopeIds].map(id => scopeById.get(id)).filter(Boolean);
      if (pillsEl) {
        pillsEl.innerHTML = selectedScopes.length
          ? selectedScopes.map(sc =>
              `<span class="lj-cmodal-pill is-ok">${esc(sc.fullLabel || sc.name)} <button type="button" class="lj-cmodal-pill-x" data-anchor-action="remove-scope" data-scope-id="${esc(sc.id)}">×</button></span>`
            ).join('')
          : `<span class="lj-cmodal-muted">暂未勾选行政区，请点右上方按钮从地区目录勾选</span>`;
      }
      const subEl = pillsEl?.previousElementSibling?.querySelector('.lj-cmodal-entry-sub');
      if (subEl) {
        subEl.textContent = `当前已圈选 ${selectedScopes.length} 个行政区 · 共含 ${modalState.scopedAreas.length} 个大生活带（目录约 ${formatTokens(modalState.scopedAreaTokens)}）`;
      }
      const ctaBtn = footHost?.querySelector('[data-anchor-action="run-step2-suggest"]');
      if (ctaBtn) ctaBtn.disabled = modalState.loadingAreas || !modalState.scopedAreas.length;
      return;
    }
    if (t.dataset.addCharArea) {
      const [cIdxStr, field] = t.dataset.addCharArea.split(':');
      const ak = t.value;
      t.value = '';
      const c = modalState.suggestedCharacters[Number(cIdxStr)];
      if (c && ak) {
        c[field] = [...new Set([...(c[field] || []), ak])];
        render();
      }
    }
  }

  function ensureDialog() {
    if (dialog && document.body.contains(dialog)) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = 'living-japan-anchor-dialog';
    dialog.className = 'lj-anchor-dialog';
    dialog.setAttribute('data-lj-cast-anchor-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'lj-cmodal-heading');

    const shell = document.createElement('div');
    shell.className = 'lj-cmodal-shell';
    envHost = document.createElement('div');
    envHost.className = 'lj-cmodal-env-slot';
    headHost = document.createElement('header');
    headHost.className = 'lj-cmodal-head';
    statusHost = document.createElement('div');
    statusHost.className = 'lj-cmodal-status-slot';
    bodyScroll = document.createElement('div');
    bodyScroll.className = 'lj-cmodal-body lj-cast-scroll';
    footHost = document.createElement('footer');
    footHost.className = 'lj-cmodal-foot';

    shell.append(envHost, headHost, statusHost, bodyScroll, footHost);
    dialog.appendChild(shell);
    document.body.appendChild(dialog);

    tooltipCtrl = mountSmartTooltips(dialog, { container: dialog });

    // Prevent Esc or backdrop click from aborting streaming or wiping drafts!
    dialog.addEventListener('cancel', ev => {
      ev.preventDefault();
      close({ preserveProgress: true });
    });
    dialog.addEventListener('click', ev => {
      if (ev.target === dialog) {
        // Explicit Rule: clicking outside backdrop NEVER closes or loses streaming progress
        return;
      }
      void handleClick(ev);
    });
    dialog.addEventListener('input', handleInput);
    dialog.addEventListener('change', ev => { void handleChange(ev); });
    dialog.addEventListener('compositionend', ev => {
      if (ev.target?.dataset?.manualPlaceSearch) {
        void runManualPlaceSearch(ev.target.value);
      }
    });

    return dialog;
  }

  async function open({ initialView, origin, customSender = null } = {}) {
    if (customSender) customSenderOverride = customSender;
    if (origin === 'settings' || origin === 'chat') modalState.origin = origin;
    ensureDialog();

    const ctx = getContext?.() || {};
    const sig = `${ctx.groupId || ''}::${ctx.characterId ?? ''}::${ctx.chatId || ''}`;
    const isSameSession = sig === modalState.chatSignature && modalState.wbEntries.length > 0;

    if (initialView && ['overview', 'wizard', 'manualEdit'].includes(initialView) && !isSameSession) {
      modalState.subView = initialView;
    } else if (!isSameSession) {
      modalState.subView = 'overview';
    }

    if (!unsubscribeStore && store?.subscribe) {
      unsubscribeStore = store.subscribe(() => {
        if (!dialog?.open) return;
        dialog.dataset.theme = resolveTheme();
      });
    }

    if (!dialog.open) dialog.showModal();
    setStatus('', 'info');
    await refreshChatCardContext({ preserveExistingDraft: true });
  }

  function close({ preserveProgress = false } = {}) {
    rememberScrolls();
    if (!preserveProgress && activeAbort) {
      activeAbort.abort();
      activeAbort = null;
      modalState.busy = false;
      modalState.step3Streaming = false;
      if (modalState.step2Phase === 'streaming') modalState.step2Phase = 'scope';
    }
    if (dialog?.open) dialog.close();
  }

  function destroy() {
    close({ preserveProgress: false });
    tooltipCtrl?.destroy();
    tooltipCtrl = null;
    unsubscribeStore?.();
    unsubscribeStore = null;
    dialog?.remove();
    dialog = null;
  }

  return {
    open,
    close,
    destroy,
    isOpen: () => Boolean(dialog?.open),
    getState: () => modalState,
  };
}
