import { educationAndWorkAnchors } from './cast-character-reader.js';
// Phase 2 Step 1B: PC Shima three-tier scroll + Mobile/narrow multi-layer washi bottom bar
// + V3.1 39-group drama actions & transit distance dynamic travel modes.
import { geo2TransitVersion, loadTransitService } from './transit-service.js';
import { readThemePreference } from './ui-preferences.js';
import { MATERIAL_LAYER_LABELS } from './material-catalog.js';
import {
  resolveCastSceneForPlace,
  computeCastTravelOptions,
  buildCastActionPayload,
  injectActionIntoTextarea,
} from './cast-drama-actions.js';
import { formatAssistantCastHtml } from './cast-tag-parser.js';
import { visibleCastView, crowdedCastSide, positionCastPaper, watchCastPanel } from './cast-scroll-layout.js';
import { foldSmartKey } from './smart-name-folding.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function ensureCastStyles(doc) {
  if (!doc || doc.getElementById('living-japan-cast-styles')) return;
  const link = doc.createElement('link');
  link.id = 'living-japan-cast-styles';
  link.rel = 'stylesheet';
  link.href = new URL('./cast-interaction-ui.css', import.meta.url).href;
  (doc.head || doc.documentElement).appendChild(link);
}

// Upgrades any already-rendered assistant chat bubbles containing <ljworld_cast> blocks
// (supports SillyTavern updateMessageBlock re-render when raw <ljworld_cast> tags were already stripped by DOMPurify).
const swipeDelegationBoundDocs = new WeakSet();
const activeSwipeExtractorByDoc = new WeakMap();

export function upgradeRenderedChatCastBlocks(doc, {
  isEnabled = () => true,
  context = null,
  subApiExtractor = null,
} = {}) {
  if (!doc?.querySelectorAll) return 0;
  if (subApiExtractor) {
    activeSwipeExtractorByDoc.set(doc, subApiExtractor);
  }
  const extractor = subApiExtractor || activeSwipeExtractorByDoc.get(doc) || null;
  if (doc.addEventListener && !swipeDelegationBoundDocs.has(doc)) {
    swipeDelegationBoundDocs.add(doc);
    doc.addEventListener('click', ev => {
      const btn = ev.target?.closest?.('[data-lj-swipe-confirm]');
      if (!btn) return;
      ev.preventDefault();
      ev.stopPropagation();
      const floorIdx = Number(btn.getAttribute('data-lj-swipe-confirm'));
      const ext = activeSwipeExtractorByDoc.get(doc);
      if (Number.isInteger(floorIdx) && floorIdx >= 0 && ext?.confirmSwipeFloor) {
        void ext.confirmSwipeFloor(floorIdx);
      }
    });
  }

  const ctx = (typeof context === 'function' ? context() : context) || null;
  const enabled = Boolean(isEnabled());
  let count = 0;
  const mesBlocks = doc.querySelectorAll('#chat .mes:not([is_user="true"])');
  for (const mesBlock of mesBlocks) {
    const textNode = mesBlock.querySelector('.mes_text');
    if (!textNode) continue;
    const hasFoldedCard = Boolean(textNode.querySelector('.lj-cast-fold, .custom-lj-cast-fold'));
    const rawId = mesBlock.getAttribute('mesid');
    const mesId = rawId !== null && rawId.trim() !== '' ? Number(rawId) : NaN;
    const chatMsg = Number.isInteger(mesId) && mesId >= 0 ? ctx?.chat?.[mesId] : null;
    const rawMes = String(chatMsg?.extra?.display_text ?? chatMsg?.mes ?? '');

    // Manage Swipe candidate confirmation bar
    const existingSwipeBar = mesBlock.querySelector('.lj-cast-swipe-confirm-bar');
    const swipeState = (enabled && extractor && Number.isInteger(mesId) && mesId >= 0)
      ? extractor.getSwipeConfirmState(mesId, undefined, ctx)
      : 'none';

    if (!enabled || swipeState === 'none' || hasFoldedCard || /ljworld_cast/i.test(rawMes)) {
      existingSwipeBar?.remove();
    } else {
      const bar = existingSwipeBar || doc.createElement('div');
      bar.className = 'lj-cast-swipe-confirm-bar';
      bar.dataset.state = swipeState;
      if (swipeState === 'generating') {
        bar.innerHTML = '<span class="lj-swipe-confirm-copy">✦ 正在用副接口生成角色位置并写入本分支末尾…</span>';
      } else if (swipeState === 'skipped') {
        bar.innerHTML =
          '<span class="lj-swipe-confirm-copy is-muted">本候选分支未排角色位置（已发下一轮，零扣费跳过）</span>' +
          `<button type="button" class="lj-swipe-confirm-btn is-secondary" data-lj-swipe-confirm="${mesId}">手动补排</button>`;
      } else {
        bar.innerHTML =
          '<span class="lj-swipe-confirm-copy">📍 本分支尚未排定角色位置</span>' +
          `<button type="button" class="lj-swipe-confirm-btn" data-lj-swipe-confirm="${mesId}">✦ 确认采用此分支并生成位置</button>`;
      }
      if (!existingSwipeBar) {
        textNode.insertAdjacentElement('afterend', bar);
      }
    }

    if (enabled) {
      if (hasFoldedCard) continue;
      if (chatMsg && /ljworld_cast/i.test(rawMes) && typeof ctx?.updateMessageBlock === 'function') {
        try {
          ctx.updateMessageBlock(mesId, chatMsg, { rerenderMessage: true });
          count += 1;
          continue;
        } catch {}
      }
      const html = textNode.innerHTML;
      if (!html || !/ljworld_cast/i.test(html)) continue;
      const next = formatAssistantCastHtml(html);
      if (next !== html) {
        textNode.innerHTML = next;
        count += 1;
      }
    } else if (hasFoldedCard && chatMsg && typeof ctx?.updateMessageBlock === 'function') {
      try {
        ctx.updateMessageBlock(mesId, chatMsg, { rerenderMessage: true });
        count += 1;
      } catch {}
    }
  }
  return count;
}

export function createCastInteractionUI({
  document: doc = globalThis.document,
  window: win = globalThis.window,
  store,
  entry = null,
  tracker,
  getContext = () => null,
  getEngine,
  getSettings,
  getCatalog,
  getBaseline = () => null,
  getBoard = () => null,
  baseUrl = new URL('../', import.meta.url),
  fetcher = globalThis.fetch,
  openMainPanel = () => {},
  refreshSession = () => Promise.resolve(),
  getSelectedMapPlace = () => null,
  beginMapPlacePickForChar = null,
  onOpenAnchorPlanner = null,
  onOpenCastPanel = null,
  onTriggerSubApiCastRefresh = null,
  suppliedTransitService = null,
  forceViewportMode = '', // '' | 'pc' | 'mobile' (for deterministic unit tests)
} = {}) {
  if (!doc?.body || !store?.read || !tracker) {
    throw new TypeError('createCastInteractionUI requires document, store, and tracker');
  }
  win ||= doc.defaultView || globalThis;
  ensureCastStyles(doc);

  let destroyed = false;
  let pointerInsidePc = false;
  let focusInsidePc = false;
  let isImeComposing = false;
  let pendingRenderAfterIme = false;
  let isRenderingDom = false;
  let suppressFocusOutIdle = false;
  let requireLeaveAfterManualClose = false;
  let crowded = false, crowdExpanded = false;
  const panelWatch = watchCastPanel(win, () => !destroyed && render());
  const frameOutside = new Set();
  let dragLockDockSide = '';
  let pendingCompanionDragSide = '';
  let closingTimer = null;
  let closingMode = '';
  let closingLockedLeft = '';
  let closingLockedTop = '';
  let lastCastScanSignature = '';
  let preserveScrollOnce = false;
  let savedPcRosterScrollTop = 0;
  let savedPcDrawerScrollTop = 0;
  let savedMobRosterScrollTop = 0;
  let entrySnapshot = entry?.getCompanionSnapshot?.() || {
    isOpen: false,
    edgeHidden: null,
    dockEdge: 'right',
    hovered: false,
    focused: false,
    menuOpen: false,
    helpOpen: false,
    dragging: false,
    uiTheme: 'day',
    enabled: true,
    outer: 58,
  };

  const uiState = {
    selectedCharId: '',
    pcDrawerOpen: false,
    mobileStep: 'bar', // 'bar' | 'controls' | 'roster' | 'action'
    selectedModeByChar: new Map(),
    pcCustomDraft: '',
    mobCustomDraft: '',
    justInjectedKey: '',
    hoverExample: '',
    addCharOpen: false,
    addCharDraft: '',
    rebindOpen: false,
    placeQuery: '',
    placeResults: [],
    rebindCandidates: [],
  };

  let flashTimer = null;
  let unfurlTimer = null;
  let drawerEnterTimer = null;
  let settleTimer = null;
  let mobSheetEnterTimer = null;
  let searchSerial = 0;
  let transitPromise = null;
  let transitRailKey = '';
  let savedRailEdits = store.read()?.railLineEdits || {};
  let railEditKey = JSON.stringify(savedRailEdits);
  const routeCache = new Map();
  const dismissedAnchorHintChats = new Set();

  let wasPcEdgeClosed = null;
  let lastClosedPlaqueSig = '';
  let lastPcRosterDataSig = '';
  let lastPcAnchorHtml = '';
  let lastPcAddBarHtml = '';
  let lastPcDrawerCharId = '';
  let lastMobileStep = 'bar';

  const media = win.matchMedia?.('(prefers-color-scheme: dark)');
  const pcRoot = doc.createElement('div');
  pcRoot.id = 'living-japan-cast-pc';
  pcRoot.hidden = true;
  const closedSlot = doc.createElement('div');
  closedSlot.className = 'lj-pc-slot-closed';
  closedSlot.hidden = true;
  const level1Slot = doc.createElement('div');
  level1Slot.className = 'lj-pc-slot-level1';
  level1Slot.hidden = true;
  const level2Slot = doc.createElement('div');
  level2Slot.className = 'lj-pc-slot-level2';
  level2Slot.hidden = true;
  pcRoot.append(closedSlot, level1Slot, level2Slot);
  doc.body.appendChild(pcRoot);

  function clearPcSlots({ resetClosedState = true } = {}) {
    closedSlot.hidden = true;
    closedSlot.replaceChildren();
    level1Slot.hidden = true;
    level1Slot.replaceChildren();
    level2Slot.hidden = true;
    level2Slot.replaceChildren();
    lastClosedPlaqueSig = '';
    lastPcRosterDataSig = '';
    lastPcAnchorHtml = '';
    lastPcAddBarHtml = '';
    lastPcDrawerCharId = '';
    if (resetClosedState) wasPcEdgeClosed = null;
  }

  const mobileRoot = doc.createElement('section');
  mobileRoot.id = 'living-japan-mobile-cast-bar';
  mobileRoot.setAttribute('aria-label', 'Living Japan 角色与快捷控制栏');
  mobileRoot.hidden = true;

  function resolveTheme() {
    const saved = store.read();
    const pref = readThemePreference(saved);
    return pref === 'night' || (pref === 'auto' && media?.matches) ? 'night' : 'day';
  }

  function currentSettings() {
    if (getSettings) return getSettings();
    const engine = getEngine?.();
    const raw = store.read()?.livingJapanSettings || {};
    return engine?.normalizeSettings ? engine.normalizeSettings(raw) : raw;
  }

  function hasHostSendArea() {
    return Boolean(doc.getElementById('send_form') || doc.getElementById('send_textarea'));
  }

  function isMobileSurface() {
    if (forceViewportMode === 'mobile') return true;
    if (forceViewportMode === 'pc') return false;
    if (!hasHostSendArea()) return false;
    const w = win.visualViewport?.width || win.innerWidth || 1024;
    return w <= 600;
  }

  function ensureMobileMounted() {
    const sendForm = doc.getElementById('send_form');
    if (sendForm?.parentElement) {
      if (mobileRoot.parentElement !== sendForm.parentElement || mobileRoot.nextElementSibling !== sendForm) {
        sendForm.parentElement.insertBefore(mobileRoot, sendForm);
      }
      return true;
    }
    const sendTa = doc.getElementById('send_textarea');
    if (sendTa?.parentElement) {
      if (mobileRoot.parentElement !== sendTa.parentElement || mobileRoot.nextElementSibling !== sendTa) {
        sendTa.parentElement.insertBefore(mobileRoot, sendTa);
      }
      return true;
    }
    return false;
  }

  function currentTransitKey() {
    return geo2TransitVersion(fetcher)+'|'+railEditKey;
  }

  async function ensureTransitService(key) {
    if (suppliedTransitService) return suppliedTransitService;
    const board = getBoard?.();
    if (board?.id && board.id !== 'japan') return null;
    const baseline = getBaseline?.();
    const engine = getEngine?.();
    if (!baseline?.transitTime?.load || !engine?.data) return null;
    if (transitPromise && transitRailKey === key) return transitPromise;
    transitRailKey = key;
    transitPromise = loadTransitService({
      baseline,
      baseData: engine.data,
      baseUrl,
      fetcher,
      railLineEdits: savedRailEdits,
      effectivePlaces: [],
    }).catch(() => {
      if (transitRailKey === key) transitPromise = null;
      return null;
    });
    return transitPromise;
  }

  function getCachedTransitResult(originPlace, destinationPlace) {
    if (!originPlace?.id || !destinationPlace?.id || originPlace.id === destinationPlace.id) return null;
    const networkKey = currentTransitKey();
    const cacheKey = `${originPlace.id}::${destinationPlace.id}::${networkKey}`;
    if (routeCache.has(cacheKey)) return routeCache.get(cacheKey);
    if (suppliedTransitService?.estimateAll) {
      try {
        const res = suppliedTransitService.estimateAll({ origin: originPlace, destination: destinationPlace });
        routeCache.set(cacheKey, res);
        return res;
      } catch {
        return null;
      }
    }
    // Kick off async transit calculation & re-render once ready
    routeCache.set(cacheKey, null);
    void ensureTransitService(networkKey).then(service => {
      if (destroyed || networkKey !== currentTransitKey() || !service?.estimateAll) return;
      try {
        const res = service.estimateAll({ origin: originPlace, destination: destinationPlace });
        if (routeCache.size > 160) routeCache.clear();
        routeCache.set(cacheKey, res);
        render();
      } catch {}
    });
    return null;
  }

  function computeCharacterViewModel(ch, castState) {
    const sceneInfo = resolveCastSceneForPlace(ch.placeEntity, { isUnknown: ch.isUnknown });
    const transitResult = (!ch.isUnknown && !ch.isPresent && castState.mainPlace && ch.placeEntity)
      ? getCachedTransitResult(castState.mainPlace, ch.placeEntity)
      : null;
    const travel = computeCastTravelOptions({
      originPlace: castState.mainPlace,
      destinationPlace: ch.placeEntity,
      isPresent: ch.isPresent,
      isUnknown: ch.isUnknown,
      transitResult,
    });
    const savedMode = uiState.selectedModeByChar.get(ch.id);
    const activeMode = (savedMode && travel.modes.some(m => m.id === savedMode))
      ? savedMode
      : travel.defaultMode;
    return {
      ...ch,
      scene: sceneInfo.scene,
      seal: sceneInfo.seal,
      tone: sceneInfo.tone,
      travel,
      activeMode,
    };
  }

  function resolveDockSide() {
    if (entrySnapshot.dragging && (dragLockDockSide === 'left' || dragLockDockSide === 'right' || dragLockDockSide === 'top' || dragLockDockSide === 'bottom')) {
      return dragLockDockSide;
    }
    if (entrySnapshot.dockEdge === 'left') return 'left';
    if (entrySnapshot.dockEdge === 'right') return 'right';
    if (entrySnapshot.dockEdge === 'top') return 'top';
    if (entrySnapshot.dockEdge === 'bottom') return 'bottom';
    const ctrl = entry?.control;
    if (ctrl?.getBoundingClientRect) {
      const r = ctrl.getBoundingClientRect();
      const vw = win.visualViewport?.width || win.innerWidth || 1024;
      const vl = win.visualViewport?.offsetLeft || 0;
      const baseCenterX = r.left + (r.width || 58) / 2;
      if (r.width > 0 && baseCenterX < (vl + vw / 2)) return 'left';
    }
    return 'right';
  }

  function resolveDrawerOpenSide(dockSide) {
    if (dockSide === 'right') return 'left';
    if (dockSide === 'left') return 'right';
    const ctrl = entry?.control;
    if (ctrl?.getBoundingClientRect) {
      const r = ctrl.getBoundingClientRect();
      const vw = win.visualViewport?.width || win.innerWidth || 1024;
      const vl = win.visualViewport?.offsetLeft || 0;
      const baseCenterX = r.left + (r.width || 58) / 2;
      return baseCenterX > (vl + vw / 2) ? 'left' : 'right';
    }
    return 'left';
  }

  function computeCastScanSignature(castState) {
    if (!castState) return '';
    const scanned = (castState.characters || [])
      .filter(c => !c.isManual)
      .map(c => `${c.id}|${c.placeEntity?.id || c.shortLabel || ''}|${c.isPresent ? 1 : 0}|${c.isUnknown ? 1 : 0}`)
      .join(';');
    return `${castState.chatId || ''}::${castState.floorIndex ?? -1}::${castState.sourceKind || ''}::${scanned}`;
  }

  function cancelSlowCollapse() {
    if (!closingTimer && !closingMode) return;
    if (closingTimer) {
      win.clearTimeout(closingTimer);
      closingTimer = null;
    }
    closingMode = '';
    closingLockedLeft = '';
    closingLockedTop = '';
    const level1El = pcRoot.querySelector('.lj-level1-scroll');
    if (level1El) {
      level1El.removeAttribute('data-closing');
      level1El.style.removeProperty('--ljc-close-ms');
    }
    const level2El = pcRoot.querySelector('.lj-level2-pure-paper');
    if (level2El && uiState.pcDrawerOpen) {
      level2El.hidden = false;
    }
    positionPcElements();
  }

  function startSlowCollapse(mode, onCommit) {
    if (destroyed || !entrySnapshot.dockEdge) return false;
    const level1El = pcRoot.querySelector('.lj-level1-scroll');
    if (!level1El) return false;
    if (closingTimer) {
      if (closingMode === 'manual' || mode === 'auto') return true;
      win.clearTimeout(closingTimer);
      closingTimer = null;
    }
    const liveRoster = level1El.querySelector('.lj-roster-list');
    if (liveRoster) savedPcRosterScrollTop = liveRoster.scrollTop;

    // Blur any focused button inside pcRoot BEFORE closing so subsequent innerHTML swap never triggers synchronous focusout re-entrancy
    if (doc.activeElement && pcRoot.contains(doc.activeElement)) {
      suppressFocusOutIdle = true;
      try { doc.activeElement.blur?.(); } catch {}
      suppressFocusOutIdle = false;
      focusInsidePc = false;
    }

    closingMode = mode;
    closingLockedLeft = level1El.style.left || '';
    closingLockedTop = level1El.style.top || '';
    const durationMs = mode === 'manual' ? 220 : 500;
    const level2El = level2Slot.querySelector('.lj-level2-pure-paper');
    if (level2El) level2El.hidden = true;
    level1El.removeAttribute('data-unfurling');
    level1El.style.setProperty('--ljc-close-ms', `${durationMs}ms`);
    level1El.setAttribute('data-closing', mode);

    closingTimer = win.setTimeout(() => {
      closingTimer = null;
      closingMode = '';
      closingLockedLeft = '';
      closingLockedTop = '';
      onCommit?.();
    }, durationMs);
    return true;
  }

  function buildPayloadForCharacter(vm, kind, { actionDef = null, customDraft = '' } = {}) {
    const castState = tracker.getState();
    const settings = currentSettings();
    const userInStory = settings.castNarrativeIdentity === 'user_in_story';
    const engine = getEngine?.();
    const convertScript = engine?.outputTextForScript
      ? text => engine.outputTextForScript(text, settings)
      : null;
    return buildCastActionPayload({
      kind,
      actionDef,
      customDraft,
      characterName: vm.name,
      placeShortLabel: vm.shortLabel,
      isSame: vm.travel.isSame,
      isUnknown: vm.isUnknown,
      prependUserMacro: userInStory && settings.castPrependUserMacro === true,
      selectedMode: vm.activeMode,
      travelOptions: vm.travel,
      originPlace: castState.mainPlace,
      originFallbackLabel: castState.mainLocationLabel !== '未定起点' ? castState.mainLocationLabel : '',
      destinationPlace: vm.placeEntity,
      destinationFallbackLabel: vm.shortLabel,
      engineData: engine?.data || {},
      convertScript,
    });
  }

  function renderAnchorHintBarHtml(castState) {
    if (typeof onOpenAnchorPlanner !== 'function') return '';
    if (!castState?.hasActiveCard || castState?.hasAnchorWorldbookEntry) return '';
    if (castState.chatId && dismissedAnchorHintChats.has(castState.chatId)) return '';
    return (
      '<div class="lj-anchor-hint-bar" data-cast-anchor-hint>' +
        '<span class="lj-anchor-hint-copy">还未安排角色住处与常去处</span>' +
        '<span class="lj-anchor-hint-actions">' +
          '<button type="button" class="lj-anchor-hint-btn" data-cast-action="open-anchor-planner">一键安排</button>' +
          '<button type="button" class="lj-anchor-hint-dismiss" data-cast-action="dismiss-anchor-hint" aria-label="暂收据点提示" title="本次暂收">×</button>' +
        '</span>' +
      '</div>'
    );
  }

  function renderAddCharInlineHtml(castState = tracker.getState(), vms = []) {
    if (!uiState.addCharOpen) return '';
    const hasRoster = Array.isArray(vms) && vms.length > 0;
    const hiddenCount = Number(castState?.hiddenCount) || 0;
    const hasCleared = Boolean(castState?.hasClearedHistory);
    const manageRowHtml = (hasRoster || hiddenCount > 0 || hasCleared)
      ? '<div class="lj-inline-manage-row">' +
          (hasRoster
            ? '<button type="button" class="lj-mini-btn" data-tone="danger" data-clear-ready="true" data-cast-action="clear-tracked-cast" title="忽略旧楼层残留的角色记录，一键清空当前名录">清空当前名录</button>'
            : '') +
          ((hiddenCount > 0 || hasCleared)
            ? '<button type="button" class="lj-mini-btn" data-cast-action="restore-hidden-cast" title="恢复此前设为不再追踪或已清空的历史角色">恢复已隐藏' + (hiddenCount > 0 ? ' (' + hiddenCount + ')' : '') + '</button>'
            : '') +
        '</div>'
      : '';
    return (
      '<div class="lj-inline-bar" data-cast-add-bar>' +
        '<div class="lj-inline-input-row">' +
          '<input type="text" class="lj-inline-input" data-cast-input="add-char" maxlength="32" ' +
            'value="' + escapeHtml(uiState.addCharDraft) + '" placeholder="输入登场角色名，回车添加…" aria-label="添加登场角色名" />' +
          '<button type="button" class="lj-mini-btn" data-tone="pine" data-cast-action="submit-add-char">添加</button>' +
          '<button type="button" class="lj-mini-btn" data-cast-action="close-add-char">取消</button>' +
        '</div>' +
        manageRowHtml +
      '</div>'
    );
  }

  function renderPlaceResultsInnerHtml() {
    if (!uiState.placeResults.length) return '';
    return (
      '<div class="lj-place-results lj-cast-scroll">' +
        uiState.placeResults.map((item, idx) =>
          '<button type="button" class="lj-place-result-btn" data-cast-action="pick-rebind-place" data-idx="' + idx + '">' +
            '<span>' + escapeHtml(item.name || item.label) + '</span>' +
            '<small>' + escapeHtml(item.displayType || item.type || '') + '</small>' +
          '</button>'
        ).join('') +
      '</div>'
    );
  }

  function shortTailFromPath(rawPath) {
    const clean = String(rawPath || '').trim();
    if (!clean) return '';
    const segs = clean.split(/\s*(?:·|・|›|\/|→)\s*/u).map(s => s.trim()).filter(Boolean);
    return segs.at(-1) || clean;
  }

  function buildRebindCandidateChips(vm, castState) {
    const chips = [];
    const seenIds = new Set();
    const seenNames = new Set();

    const pushChip = chip => {
      const label = String(chip.label || '').trim();
      if (!label) return;
      const normName = foldSmartKey(label, { compactSpaces: true }) || label;
      const id = String(chip.placeId || chip.placeEntity?.id || '').trim();
      if ((id && seenIds.has(id)) || seenNames.has(normName)) return;
      if (id) seenIds.add(id);
      seenNames.add(normName);
      chips.push({ ...chip, label });
    };

    // Priority 1: Recently selected place on the main map
    const mapSelected = getSelectedMapPlace?.();
    if (mapSelected && !mapSelected.isAdministrative && mapSelected.type !== '行政区' && mapSelected.id !== 'admin:jp') {
      const name = mapSelected.name || mapSelected.label || '';
      if (name) {
        pushChip({
          kind: 'map',
          tag: '地图刚选',
          label: name,
          placeId: mapSelected.id,
          placeEntity: mapSelected,
          fullTitle: `绑定刚在主地图选中的地点：${name}`,
        });
      }
    }

    // Priority 2: Step 2A character permanent anchors (住处 / 学校 / 工作 / 常去处)
    const vmKey = foldSmartKey(vm?.name, { compactSpaces: true }) || vm?.name || '';
    const anchoredList = Array.isArray(castState?.anchoredCharacters) ? castState.anchoredCharacters : [];
    const matchedAnchor = anchoredList.find(ac => {
      const k = foldSmartKey(ac?.name, { compactSpaces: true }) || ac?.name || '';
      return k && vmKey && (k === vmKey || k.includes(vmKey) || vmKey.includes(k));
    });
    if (matchedAnchor) {
      const {school,work} = educationAndWorkAnchors(matchedAnchor);
      for (const [tag,slot] of [['住处',matchedAnchor.home],['学校',school],['工作',work]]) {
        if (!slot?.path) continue;
        pushChip({
          kind: 'anchor', tag,
          label:shortTailFromPath(slot.path), placePath:slot.path,
          fullTitle:`${tag}：${slot.path}${slot.note ? `（${slot.note}）` : ''}`,
        });
      }
      for (const h of matchedAnchor.hangouts || []) {
        if (h?.path) {
          pushChip({
            kind: 'anchor',
            tag: '常去',
            label: shortTailFromPath(h.path),
            placePath: h.path,
            fullTitle: `常去：${h.path}${h.note ? `（${h.note}）` : ''}`,
          });
        }
      }
    }

    // Priority 3: Player favorite slots (1~5)
    const saved = store.read() || {};
    const favSource = saved.extensionUi?.favorites || saved.livingJapanUIPreferences?.transitFavoritePlaces?.slots || [];
    const catalog = getCatalog?.();
    for (let idx = 0; idx < Math.min(5, favSource.length); idx++) {
      const slot = favSource[idx];
      if (!slot) continue;
      const oldId = slot.endpoint?.id;
      const resolvedOld = oldId && catalog?.get
        ? (catalog.get(oldId) || catalog.get(`place:station:${oldId}`) || catalog.get(`place:content_object:${oldId}`))
        : null;
      const entityId = slot.entityId || resolvedOld?.id || '';
      const entity = (entityId && catalog?.get?.(entityId)) || resolvedOld || null;
      const name = slot.name || entity?.name || '';
      if (entityId && name) {
        pushChip({
          kind: 'fav',
          tag: '常用',
          label: name,
          placeId: entityId,
          placeEntity: entity,
          fullTitle: `${slot.displayName || `常用${idx + 1}`}：${name}`,
        });
      }
    }

    // Priority 4: Recent active places in this chat
    for (const rp of castState?.recentPlaces || []) {
      if (rp?.id && rp?.name) {
        pushChip({
          kind: 'recent',
          tag: '近期',
          label: rp.name,
          placeId: rp.id,
          placeEntity: rp.entity || null,
          fullTitle: `本轮近期地点：${rp.areaLabel ? `${rp.areaLabel} · ` : ''}${rp.name}`,
        });
      }
    }

    return chips.slice(0, 8);
  }

  function renderPlaceRebindHtml(vm) {
    if (!uiState.rebindOpen && !vm.isUnknown) return '';
    const castState = tracker.getState();
    const mainPlace = castState?.mainPlace || null;
    const mainName = mainPlace?.name || mainPlace?.label || (castState?.hasMainStage ? castState.mainLocationLabel : '');
    const chips = buildRebindCandidateChips(vm, castState);
    uiState.rebindCandidates = chips;

    const presentRowHtml = mainPlace
      ? '<button type="button" class="lj-rebind-present-btn" data-active="' + Boolean(vm.isPresent) + '" data-cast-action="bind-char-present">' +
          '<span>📍 ' + (vm.isPresent ? '当前已同行' : '设为同行') + '（跟随当前主舞台：' + escapeHtml(mainName) + '）</span>' +
        '</button>'
      : '<div class="lj-rebind-present-empty">当前尚未识别主舞台，可点下方快捷地点、搜索或打开地图选点</div>';

    const chipsRowHtml = chips.length
      ? '<div class="lj-rebind-chips" role="group" aria-label="快捷候选地点">' +
          chips.map((chip, idx) =>
            '<button type="button" class="lj-rebind-chip" data-chip-kind="' + escapeHtml(chip.kind) + '" ' +
              'data-cast-action="pick-rebind-chip" data-chip-idx="' + idx + '" title="' + escapeHtml(chip.fullTitle || chip.label) + '">' +
              '<em>' + escapeHtml(chip.tag) + '</em><span>' + escapeHtml(chip.label) + '</span>' +
            '</button>'
          ).join('') +
        '</div>'
      : '';

    return (
      '<div class="lj-rebind-panel" data-cast-rebind-bar>' +
        presentRowHtml +
        chipsRowHtml +
        '<div class="lj-rebind-search-row">' +
          '<input type="search" class="lj-inline-input" data-cast-input="place-search" ' +
            'value="' + escapeHtml(uiState.placeQuery) + '" placeholder="搜索地点名或5位短号…" aria-label="搜索绑定地点" />' +
          '<button type="button" class="lj-rebind-map-btn" data-cast-action="open-map-pick-for-char" data-char-id="' + escapeHtml(vm.id) + '">' +
            '🗺️ 打开地图选点' +
          '</button>' +
        '</div>' +
        '<div data-cast-rebind-results>' + renderPlaceResultsInnerHtml() + '</div>' +
      '</div>'
    );
  }

  function renderActionBodyHtml(vm, surface) {
    const isMob = surface === 'mobile';
    const settings = currentSettings();
    const prepend = settings.castPrependUserMacro === true;

    let routeHtml = '';
    if (vm.isUnknown) {
      routeHtml =
        '<div class="lj-route-banner" data-kind="unknown">' +
          '<span>尚未确认具体位置，可发消息询问或手动绑定地点</span>' +
        '</div>';
    } else if (vm.travel.isSame) {
      routeHtml =
        '<div class="lj-route-banner" data-kind="same">' +
          '<span>✓ 同在「' + escapeHtml(vm.shortLabel) + '」</span>' +
          '<span>用「在」· 不挂路线</span>' +
        '</div>';
    } else if (vm.travel.modes.length) {
      const modeBtns = vm.travel.modes.map(m => {
        const checked = vm.activeMode === m.id;
        return (
          '<button type="button" class="lj-mode-btn" data-cast-action="set-travel-mode" data-char-id="' + escapeHtml(vm.id) + '" ' +
            'data-mode="' + escapeHtml(m.id) + '" aria-checked="' + checked + '">' +
            (checked ? '<span>✓</span>' : '') + '<span>' + escapeHtml(m.label) + '</span>' +
          '</button>'
        );
      }).join('');
      routeHtml =
        '<div class="lj-mode-strip">' +
          '<span class="lj-mode-caption">出发：</span>' + modeBtns +
        '</div>';
    }

    if (vm.isUnknown) {
      const askPayload = buildPayloadForCharacter(vm, 'ask_where');
      const askKey = `${surface}:${vm.id}:ask`;
      const flashed = uiState.justInjectedKey === askKey;
      return (
        '<div class="lj-drawer-body">' +
          routeHtml +
          '<button type="button" class="lj-drama-btn" data-rank="1" data-flash-key="' + escapeHtml(askKey) + '" data-just-injected="' + flashed + '" ' +
            'data-cast-action="inject-ask" data-surface="' + surface + '" data-preview="' + escapeHtml(askPayload.spokenText) + '">' +
            '<span class="lj-drama-btn-label">发消息问在哪</span>' +
            '<span class="lj-drama-btn-mark">' + (flashed ? '✓ 已注入' : '↳') + '</span>' +
          '</button>' +
          renderPlaceRebindHtml(vm) +
        '</div>'
      );
    }

    const dramaButtons = vm.scene.actions.map((act, idx) => {
      const payload = buildPayloadForCharacter(vm, 'drama', { actionDef: act });
      const key = `${surface}:${vm.id}:d:${idx}`;
      const flashed = uiState.justInjectedKey === key;
      const label = act.tag.replace(/TA/gu, vm.name);
      return (
        '<button type="button" class="lj-drama-btn" data-rank="' + (idx + 1) + '" data-flash-key="' + escapeHtml(key) + '" data-just-injected="' + flashed + '" ' +
          'data-cast-action="inject-drama" data-surface="' + surface + '" data-idx="' + idx + '" data-preview="' + escapeHtml(payload.spokenText) + '">' +
          '<span class="lj-drama-btn-label">' + escapeHtml(label) + '</span>' +
          '<span class="lj-drama-btn-mark">' + (flashed ? '✓ 已注入' : '↳') + '</span>' +
        '</button>'
      );
    }).join('');

    const baseDefs = [
      { kind: 'find', label: '找' },
      { kind: 'wait', label: '等' },
      { kind: 'look', label: '看' },
      { kind: 'msg', label: '发消息' },
    ];
    const baseBtns = baseDefs.map(item => {
      const payload = buildPayloadForCharacter(vm, item.kind);
      const key = `${surface}:${vm.id}:b:${item.kind}`;
      const flashed = uiState.justInjectedKey === key;
      return (
        '<button type="button" class="lj-base-btn" data-flash-key="' + escapeHtml(key) + '" data-default-label="' + escapeHtml(item.label) + '" data-just-injected="' + flashed + '" ' +
          'data-cast-action="inject-base" data-surface="' + surface + '" data-kind="' + item.kind + '" data-preview="' + escapeHtml(payload.spokenText) + '">' +
          (flashed ? '✓' : item.label) +
        '</button>'
      );
    }).join('');

    const customPrefix = `${(settings.castNarrativeIdentity === 'user_in_story' && prepend) ? '{{user}}' : ''}${vm.travel.isSame ? '在' : '去'}${vm.shortLabel}`;
    const draftVal = isMob ? uiState.mobCustomDraft : uiState.pcCustomDraft;
    const firstPayload = vm.scene.actions[0]
      ? buildPayloadForCharacter(vm, 'drama', { actionDef: vm.scene.actions[0] }).spokenText
      : `${customPrefix}找${vm.name}`;
    const exampleText = uiState.hoverExample || firstPayload;

    return (
      '<div class="lj-drawer-body">' +
        (uiState.rebindOpen ? renderPlaceRebindHtml(vm) : '') +
        routeHtml +
        '<div class="lj-drama-stack">' + dramaButtons + '</div>' +
        '<div class="lj-base-grid">' + baseBtns + '</div>' +
        '<div class="lj-custom-box">' +
          '<div class="lj-custom-meta">' +
            '<span>自填前缀：<b>' + escapeHtml(customPrefix) + '</b></span>' +
            '<small>留空仅注地点</small>' +
          '</div>' +
          '<div class="lj-custom-row">' +
            '<input type="text" class="lj-custom-input" data-cast-input="' + (isMob ? 'mob-custom' : 'pc-custom') + '" ' +
              'value="' + escapeHtml(draftVal) + '" placeholder="输入自填行动，回车直接追加…" aria-label="自填角色行动" />' +
            '<button type="button" class="lj-custom-submit" data-cast-action="inject-custom" data-surface="' + surface + '">注入 ↳</button>' +
          '</div>' +
        '</div>' +
        (!isMob
          ? '<div class="lj-drawer-example">示例：<span data-cast-live-example>' + escapeHtml(exampleText) + '</span></div>'
          : '') +
      '</div>'
    );
  }

  function positionPcElements() {
    if (pcRoot.hidden || !entry?.control) return;
    positionCastPaper({
      win, side: resolveDockSide(), bird: entry.control.getBoundingClientRect(),
      closed: !closedSlot.hidden && closedSlot.firstElementChild,
      roster: !level1Slot.hidden && level1Slot.firstElementChild,
      drawer: !level2Slot.hidden && level2Slot.firstElementChild,
      closing: Boolean(closingTimer),
    });
  }

  function setCrowded(next) {
    if (crowded === next) return;
    crowded = next;
    entry?.setCrowdedMode?.(next);
  }

  // LJ-R62D-QUIET-SCROLL: outside activity starts the same grace period as leaving the paper.
  let crowdedIdleTimer;
  function scheduleCrowdedCollapse() {
    win.clearTimeout(crowdedIdleTimer);
    if (crowdExpanded) crowdedIdleTimer = win.setTimeout(() => {
      if (!pointerInsidePc && !focusInsidePc) closeCrowdedOverlay();
    }, 5500);
  }
  function leaveForFrame() {
    pointerInsidePc = false;
    focusInsidePc = false;
    scheduleCrowdedCollapse();
  }
  function syncFrameOutside() {
    const frames = crowdExpanded
      ? Array.from(doc.querySelectorAll('#living-japan-viewport iframe'), frame => frame.contentDocument).filter(Boolean)
      : [];
    for (const child of frameOutside) {
      if (frames.includes(child)) continue;
      child.removeEventListener('pointerdown', leaveForFrame, true);
      frameOutside.delete(child);
    }
    for (const child of frames) {
      if (frameOutside.has(child)) continue;
      child.addEventListener('pointerdown', leaveForFrame, true);
      frameOutside.add(child);
    }
  }

  function closeCrowdedOverlay() {
    if (!crowded || !crowdExpanded) return;
    crowdExpanded = false;
    uiState.pcDrawerOpen = false;
    uiState.addCharOpen = false;
    uiState.rebindOpen = false;
    render();
  }

  function renderClosedPlaqueHtml(dockSide, castState, vms) {
    const isHoriz = dockSide === 'top' || dockSide === 'bottom';
    const total = vms.length;
    const presentCount = vms.filter(v => v.isPresent).length;
    const offstageCount = total - presentCount;

    let countHtml;
    if (total === 0) {
      countHtml = '<span class="lj-closed-count" data-empty="true">待登场</span>';
    } else if (presentCount > 0 && offstageCount > 0) {
      countHtml = isHoriz
        ? '<span class="lj-closed-count">在场' + presentCount + '·外' + offstageCount + '</span>'
        : '<span class="lj-closed-count" data-split="true"><span>在场' + presentCount + '</span><span>场外' + offstageCount + '</span></span>';
    } else if (presentCount > 0) {
      countHtml = '<span class="lj-closed-count">在场' + presentCount + '人</span>';
    } else {
      countHtml = '<span class="lj-closed-count">场外' + offstageCount + '人</span>';
    }

    const hasMainStage = Boolean(castState.hasMainStage);
    const stageText = hasMainStage
      ? (castState.fullStageLabel || castState.mainLocationLabel)
      : '未定舞台';
    const metaText = String(castState.timeWeatherSummary || castState.clockLabel || '').trim();

    const fullTipParts = [];
    if (metaText) fullTipParts.push(metaText);
    if (hasMainStage) fullTipParts.push(stageText);
    fullTipParts.push(total ? `在场 ${presentCount} 人 · 场外 ${offstageCount} 人` : '暂未识别登场角色');

    return (
      '<div class="lj-closed-scroll" data-dock="' + dockSide + '" data-cast-action="expand-edge" title="' + escapeHtml(fullTipParts.join(' ｜ ') + '（移入展开卷轴）') + '">' +
        '<div class="lj-closed-plaque">' +
          countHtml +
          '<span class="lj-closed-rule"></span>' +
          '<div class="lj-closed-cols">' +
            '<span class="lj-closed-col-stage" data-muted="' + (!hasMainStage) + '">' + escapeHtml(stageText) + '</span>' +
            (metaText ? '<span class="lj-closed-col-meta">' + escapeHtml(metaText) + '</span>' : '') +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function buildSceneHeadline(castState) {
    const stage = castState.hasMainStage
      ? (castState.fullStageLabel || castState.mainLocationLabel)
      : castState.mainLocationLabel;
    const timePart = castState.timeWeatherSummary || castState.clockLabel || '';
    return timePart ? `${timePart} · ${stage}` : stage;
  }

  function renderPcSurface(theme, settings, castState, vms) {
    pcRoot.dataset.theme = theme;
    const keepWithPanel = Boolean(entry?.control?.hasAttribute?.('data-keep-with-panel'));
    const hiddenByPanel = Boolean(entrySnapshot.isOpen && !keepWithPanel);
    const panel = entrySnapshot.isOpen && keepWithPanel ? doc.getElementById('living-japan-viewport') : null;
    panelWatch.track(panel);
    setCrowded(Boolean(settings.castTrackingEnabled !== false && panel && entrySnapshot.dockEdge && crowdedCastSide(visibleCastView(win),
      panel.getBoundingClientRect(), resolveDockSide(), entry.control.getBoundingClientRect())));
    if (!crowded || settings.castTrackingEnabled === false) crowdExpanded = false;
    pcRoot.toggleAttribute('data-crowded', crowded);
    syncFrameOutside();
    if (settings.castTrackingEnabled === false || hiddenByPanel) {
      if (closingTimer) {
        win.clearTimeout(closingTimer);
        closingTimer = null;
        closingMode = '';
      }
      pcRoot.hidden = true;
      clearPcSlots();
      entry?.setPerchedMode?.(false);
      return;
    }

    pcRoot.hidden = false;
    const dockSide = resolveDockSide();
    const isDocked = Boolean(entrySnapshot.dockEdge);
    const isEdgeClosed = !entrySnapshot.dragging && (crowded ? !crowdExpanded : Boolean(isDocked && entrySnapshot.edgeHidden));
    const sceneHeadline = buildSceneHeadline(castState);

    if (isEdgeClosed) {
      if (closingTimer) {
        win.clearTimeout(closingTimer);
        closingTimer = null;
        closingMode = '';
        closingLockedLeft = '';
        closingLockedTop = '';
      }
      if (doc.activeElement && pcRoot.contains(doc.activeElement)) {
        suppressFocusOutIdle = true;
        try { doc.activeElement.blur?.(); } catch {}
        suppressFocusOutIdle = false;
      }
      focusInsidePc = false;
      uiState.pcDrawerOpen = false;
      entry?.setPerchedMode?.(false);

      const shouldSettle = wasPcEdgeClosed === false;
      wasPcEdgeClosed = true;
      level1Slot.hidden = true;
      level1Slot.replaceChildren();
      level2Slot.hidden = true;
      level2Slot.replaceChildren();
      lastPcRosterDataSig = '';
      lastPcAnchorHtml = '';
      lastPcAddBarHtml = '';
      lastPcDrawerCharId = '';

      closedSlot.hidden = false;
      const plaqueHtml = crowded
        ? '<button type="button" class="lj-cast-micro" data-cast-action="expand-edge" aria-label="展开人物名录" aria-expanded="false">名录 · ' + vms.length + '</button>'
        : renderClosedPlaqueHtml(dockSide, castState, vms);
      if (plaqueHtml !== lastClosedPlaqueSig) {
        closedSlot.innerHTML = plaqueHtml;
        lastClosedPlaqueSig = plaqueHtml;
      }
      const closedEl = crowded ? null : closedSlot.querySelector('.lj-closed-scroll');
      if (closedEl && shouldSettle) {
        closedEl.setAttribute('data-settling', 'true');
        if (settleTimer) win.clearTimeout(settleTimer);
        settleTimer = win.setTimeout(() => {
          settleTimer = null;
          closedEl.removeAttribute('data-settling');
        }, 230);
      }
      positionPcElements();
      return;
    }

    // While slow roll-close animation is playing, keep the rolling DOM intact so unrelated async renders never jump it
    if (closingTimer && !entrySnapshot.dragging && level1Slot.querySelector('.lj-level1-scroll')) {
      return;
    }

    const shouldUnfurl = wasPcEdgeClosed === true;
    wasPcEdgeClosed = false;
    closedSlot.hidden = true;
    if (closedSlot.firstChild) closedSlot.replaceChildren();
    lastClosedPlaqueSig = '';

    const perchKind = entrySnapshot.dragging
      ? false
      : (dockSide === 'top' ? 'top' : dockSide === 'bottom' ? 'bottom' : 'side');
    entry?.setPerchedMode?.(perchKind);
    const activeVm = uiState.pcDrawerOpen
      ? (vms.find(c => c.id === uiState.selectedCharId) || null)
      : null;
    if (uiState.pcDrawerOpen && !activeVm) uiState.pcDrawerOpen = false;
    const activeCharId = activeVm?.id || '';

    const drawerSide = resolveDrawerOpenSide(dockSide);
    const arrow = drawerSide === 'left' ? '‹' : '›';
    const prepend = settings.castPrependUserMacro === true;
    const rollerSide = dockSide === 'right' ? 'left'
      : dockSide === 'left' ? 'right'
      : dockSide === 'top' ? 'bottom'
      : 'top';
    const rollerFirst = rollerSide === 'left' || rollerSide === 'top';
    const collapseLabel = dockSide === 'left' ? '◂ 收卷'
      : dockSide === 'top' ? '收卷 ▴'
      : dockSide === 'bottom' ? '收卷 ▾'
      : '收卷 ▸';

    level1Slot.hidden = false;
    let level1El = level1Slot.querySelector('.lj-level1-scroll');
    if (!level1El) {
      level1Slot.innerHTML =
        '<div class="lj-level1-scroll" data-dock="' + dockSide + '">' +
          '<div class="lj-single-roller" data-roller-side="' + rollerSide + '" title="拖动可将卷轴移出贴边并常驻"></div>' +
          '<div class="lj-level1-paper">' +
            '<div class="lj-level1-head" title="拖动可将卷轴移出贴边并常驻">' +
              '<div class="lj-level1-scene">' +
                '<span class="lj-vermilion-dot"></span>' +
                '<span class="lj-level1-scene-text"></span>' +
              '</div>' +
              '<div class="lj-level1-head-right">' +
                '<span class="lj-level1-count"></span>' +
                '<button type="button" class="lj-mini-btn" data-cast-action="toggle-add-char" title="手动添加登场角色">＋</button>' +
              '</div>' +
            '</div>' +
            '<div data-cast-anchor-slot></div>' +
            '<div data-cast-add-slot></div>' +
            '<div class="lj-roster-list lj-cast-scroll"></div>' +
            '<div class="lj-level1-foot">' +
              '<button type="button" class="lj-macro-check" data-cast-action="toggle-user-macro">' +
                '<span class="lj-macro-box"></span>' +
                '<span>句首带 {{user}}</span>' +
              '</button>' +
              '<div class="lj-level1-foot-right" style="margin-left:auto;">' +
                '<button type="button" class="lj-mini-btn" data-cast-action="open-cast-panel" title="打开角色常驻据点面板">常驻据点</button>' +
                '<span data-cast-dock-action-slot></span>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>';
      level1El = level1Slot.querySelector('.lj-level1-scroll');
      lastPcRosterDataSig = '';
      lastPcAnchorHtml = '';
      lastPcAddBarHtml = '';
    }

    if (level1El.getAttribute('data-dock') !== dockSide) {
      level1El.setAttribute('data-dock', dockSide);
    }
    const rollerEl = level1El.querySelector('.lj-single-roller');
    const paperEl = level1El.querySelector('.lj-level1-paper');
    if (rollerEl) rollerEl.setAttribute('data-roller-side', rollerSide);
    if (rollerEl && paperEl) {
      if (rollerFirst && level1El.firstElementChild !== rollerEl) {
        level1El.insertBefore(rollerEl, paperEl);
      } else if (!rollerFirst && level1El.lastElementChild !== rollerEl) {
        level1El.appendChild(rollerEl);
      }
    }

    if (shouldUnfurl) {
      level1El.setAttribute('data-unfurling', 'true');
      const clearUnfurl = () => {
        if (unfurlTimer) {
          win.clearTimeout(unfurlTimer);
          unfurlTimer = null;
        }
        level1El?.removeAttribute('data-unfurling');
      };
      level1El.addEventListener('animationend', clearUnfurl, { once: true });
      if (unfurlTimer) win.clearTimeout(unfurlTimer);
      unfurlTimer = win.setTimeout(clearUnfurl, 260);
    }

    // Update Level-1 header, anchor hint, add bar, roster, and footer strictly in-place (zero container replacement!)
    const dotEl = level1El.querySelector('.lj-vermilion-dot');
    if (dotEl) dotEl.setAttribute('data-sleeping', String(settings.masterEnabled === false));
    const sceneTextEl = level1El.querySelector('.lj-level1-scene-text');
    if (sceneTextEl) {
      if (sceneTextEl.textContent !== sceneHeadline) sceneTextEl.textContent = sceneHeadline;
      sceneTextEl.title = sceneHeadline;
    }
    const countEl = level1El.querySelector('.lj-level1-count');
    const countStr = `${vms.length}人`;
    if (countEl && countEl.textContent !== countStr) countEl.textContent = countStr;

    const anchorHtml = renderAnchorHintBarHtml(castState);
    if (anchorHtml !== lastPcAnchorHtml) {
      const anchorSlot = level1El.querySelector('[data-cast-anchor-slot]');
      if (anchorSlot) anchorSlot.innerHTML = anchorHtml;
      lastPcAnchorHtml = anchorHtml;
    }

    const addBarHtml = renderAddCharInlineHtml(castState, vms);
    if (addBarHtml !== lastPcAddBarHtml) {
      const addSlot = level1El.querySelector('[data-cast-add-slot]');
      if (addSlot) addSlot.innerHTML = addBarHtml;
      lastPcAddBarHtml = addBarHtml;
    } else if (uiState.addCharOpen) {
      const addInput = level1El.querySelector('[data-cast-input="add-char"]');
      if (addInput && addInput !== doc.activeElement && addInput.value !== uiState.addCharDraft) {
        addInput.value = uiState.addCharDraft;
      }
    }

    const rosterDataSig = vms.length
      ? `${dockSide}|${drawerSide}|` + vms.map(vm =>
          `${vm.id}::${vm.name}::${vm.travel.rosterBadge.tone}::${vm.travel.rosterBadge.text}::${vm.tone}::${vm.seal}::${vm.shortLabel}::${vm.areaLabel || ''}`
        ).join('||')
      : 'EMPTY';

    const rosterListEl = level1El.querySelector('.lj-roster-list');
    if (rosterListEl) {
      if (rosterDataSig !== lastPcRosterDataSig) {
        rosterListEl.innerHTML = vms.length
          ? vms.map(vm => {
              const isSel = activeCharId === vm.id;
              return (
                '<button type="button" class="lj-roster-row" data-cast-action="select-pc-char" ' +
                  'data-char-id="' + escapeHtml(vm.id) + '" data-active="' + isSel + '" data-dock="' + dockSide + '" data-drawer-side="' + drawerSide + '">' +
                  '<div class="lj-roster-top">' +
                    '<span class="lj-roster-name">' + escapeHtml(vm.name) + '</span>' +
                    '<span class="lj-roster-badge" data-tone="' + escapeHtml(vm.travel.rosterBadge.tone) + '">' +
                      '<span>' + escapeHtml(vm.travel.rosterBadge.text) + '</span><span>' + arrow + '</span>' +
                    '</span>' +
                  '</div>' +
                  '<div class="lj-roster-sub">' +
                    '<span class="lj-seal" data-tone="' + escapeHtml(vm.tone) + '">' + escapeHtml(vm.seal) + '</span>' +
                    '<span class="lj-roster-place">' + escapeHtml(vm.shortLabel) + '</span>' +
                    (vm.areaLabel ? '<span class="lj-roster-area">· ' + escapeHtml(vm.areaLabel) + '</span>' : '') +
                  '</div>' +
                '</button>'
              );
            }).join('')
          : '<div class="lj-roster-empty">暂未识别登场角色，点右上「＋」添加</div>';
        lastPcRosterDataSig = rosterDataSig;
      } else {
        for (const row of rosterListEl.querySelectorAll('.lj-roster-row')) {
          const isSel = row.getAttribute('data-char-id') === activeCharId;
          if (row.getAttribute('data-active') !== String(isSel)) {
            row.setAttribute('data-active', String(isSel));
          }
        }
      }
    }

    const macroBtn = level1El.querySelector('.lj-macro-check');
    if (macroBtn) {
      const userInStory = settings.castNarrativeIdentity === 'user_in_story';
      macroBtn.hidden = !userInStory;
      macroBtn.setAttribute('aria-checked', String(userInStory && prepend));
      const box = macroBtn.querySelector('.lj-macro-box');
      if (box) box.textContent = (userInStory && prepend) ? '✓' : '';
    }
    const dockActionSlot = level1El.querySelector('[data-cast-dock-action-slot]');
    if (dockActionSlot) {
      const wantFootHtml = isDocked
        ? '<button type="button" class="lj-collapse-btn" data-cast-action="collapse-edge">' + collapseLabel + '</button>'
        : '<span class="lj-undocked-tag">未贴边常驻</span>';
      if (dockActionSlot.innerHTML !== wantFootHtml) {
        dockActionSlot.innerHTML = wantFootHtml;
      }
    }

    // Reconcile Level-2 drawer independently in level2Slot — never touches level1Slot!
    if (!activeVm) {
      level2Slot.hidden = true;
      if (level2Slot.firstChild) level2Slot.replaceChildren();
      lastPcDrawerCharId = '';
    } else {
      const enteringChar = lastPcDrawerCharId !== activeVm.id;
      lastPcDrawerCharId = activeVm.id;
      level2Slot.hidden = false;
      const rebindLabel = uiState.rebindOpen ? '收起' : '改位置';
      level2Slot.innerHTML =
        '<div class="lj-level2-pure-paper lj-cast-scroll" data-char-id="' + escapeHtml(activeVm.id) + '"' +
          (enteringChar ? ' data-drawer-entering="true"' : '') + '>' +
          '<button type="button" class="lj-roster-back" data-cast-action="close-pc-drawer">‹ 返回名录</button>' +
          '<div class="lj-level2-head">' +
            '<div class="lj-level2-title">' +
              '<span class="lj-seal" data-tone="' + escapeHtml(activeVm.tone) + '">' + escapeHtml(activeVm.seal) + '</span>' +
              '<span class="lj-level2-char">' + escapeHtml(activeVm.name) + '</span>' +
              '<span class="lj-level2-loc">· ' + escapeHtml(activeVm.shortLabel) + '</span>' +
            '</div>' +
            '<div class="lj-level2-actions">' +
              (!activeVm.isUnknown
                ? '<button type="button" class="lj-mini-btn" data-tone="' + (uiState.rebindOpen ? 'pine' : '') + '" data-cast-action="toggle-rebind-place">' + rebindLabel + '</button>'
                : '') +
              '<button type="button" class="lj-mini-btn" data-tone="danger" data-cast-action="remove-char" data-clear-ready="true" data-char-id="' + escapeHtml(activeVm.id) + '" title="' + (activeVm.isManual ? '删除此手动添加的角色' : '暂时不再追踪此角色（移出名录）') + '">' + (activeVm.isManual ? '删除' : '不再追踪') + '</button>' +
              '<button type="button" class="lj-icon-close" data-cast-action="close-pc-drawer" aria-label="关闭角色行动页">×</button>' +
            '</div>' +
          '</div>' +
          renderActionBodyHtml(activeVm, 'pc') +
        '</div>';
      if (enteringChar) {
        const l2 = level2Slot.querySelector('.lj-level2-pure-paper');
        if (drawerEnterTimer) win.clearTimeout(drawerEnterTimer);
        drawerEnterTimer = win.setTimeout(() => {
          drawerEnterTimer = null;
          l2?.removeAttribute('data-drawer-entering');
        }, 180);
      }
    }

    positionPcElements();
  }

  function renderMobileQuickControlsSheet(theme, settings, castState, entering = false) {
    const saved = store.read();
    const themePref = readThemePreference(saved);
    const themeLabel = themePref === 'day' ? '日间和纸' : themePref === 'night' ? '深夜墨色' : '跟随系统';
    const masterOn = settings.masterEnabled !== false;
    const castOn = settings.castTrackingEnabled !== false;
    const castMode = !castOn ? 'off' : (settings.castSourceMode === 'sub_api' ? 'sub_api' : 'inline');
    const userInStory = settings.castNarrativeIdentity === 'user_in_story';
    const macroOn = userInStory && settings.castPrependUserMacro === true;
    const fastSemOn = settings.preSendFastSemanticEnabled === true;
    const layerBtns = Object.entries(MATERIAL_LAYER_LABELS).map(([id, label]) => {
      const on = settings.layers?.[id] !== false;
      return (
        '<button type="button" class="lj-mob-ctrl-btn" data-cast-action="toggle-layer" data-layer="' + escapeHtml(id) + '" aria-checked="' + on + '">' +
          '<span>' + escapeHtml(label) + '</span><b>' + (on ? '开' : '关') + '</b>' +
        '</button>'
      );
    }).join('');
    const castModeStripHtml =
      '<div class="lj-mob-ctrl-btn" data-wide="true" style="cursor:default;flex-direction:column;align-items:stretch;gap:4px;">' +
        '<span>角色定位方式</span>' +
        '<div style="display:grid;grid-template-columns:44px 1fr 1fr;gap:4px;">' +
          [['off', '关'], ['inline', '正文顺带'], ['sub_api', '副接口']].map(([mId, mLbl]) =>
            '<button type="button" class="lj-mini-btn" data-tone="' + (castMode === mId ? 'pine' : '') + '" data-cast-action="set-cast-mode" data-mode="' + mId + '" aria-checked="' + (castMode === mId) + '">' + escapeHtml(mLbl) + '</button>'
          ).join('') +
        '</div>' +
      '</div>';
    const castPanelRowHtml = (castOn && (typeof onOpenCastPanel === 'function' || typeof onOpenAnchorPlanner === 'function'))
      ? '<button type="button" class="lj-mob-ctrl-btn" data-wide="true" data-cast-action="open-cast-panel">' +
          '<span>角色常驻据点面板（住处 · 学校 · 常去处）</span><b>↗</b>' +
        '</button>'
      : '';
    const macroRowHtml = (castOn && userInStory)
      ? '<button type="button" class="lj-mob-ctrl-btn" data-cast-action="toggle-user-macro" aria-checked="' + macroOn + '">' +
          '<span>句首带 {{user}}</span><b>' + (macroOn ? '开' : '关') + '</b>' +
        '</button>'
      : '';

    return (
      '<div class="lj-mob-upward-sheet" data-sheet="controls"' + (entering ? ' data-sheet-entering="true"' : '') + '>' +
        '<div class="lj-mob-sheet-head">' +
          '<div class="lj-mob-sheet-title"><span>Living Japan · 快捷控制</span></div>' +
          '<button type="button" class="lj-mini-btn" data-cast-action="set-mobile-step" data-step="bar">收起 ▾</button>' +
        '</div>' +
        '<div class="lj-mob-ctrl-body lj-cast-scroll">' +
          '<button type="button" class="lj-mob-open-main" data-cast-action="open-main-panel">打开地图与资料主面板 ↗</button>' +
          '<div class="lj-mob-ctrl-grid">' +
            '<button type="button" class="lj-mob-ctrl-btn" data-wide="true" data-cast-action="toggle-master" aria-checked="' + masterOn + '">' +
              '<span>提示注入总开关</span><b>' + (masterOn ? '运行中' : '静眠暂停') + '</b>' +
            '</button>' +
            castModeStripHtml +
            castPanelRowHtml +
            '<button type="button" class="lj-mob-ctrl-btn" data-wide="true" data-cast-action="toggle-fast-semantic" aria-checked="' + fastSemOn + '">' +
              '<span>发信前时空校准</span><b>' + (fastSemOn ? '开' : '关') + '</b>' +
            '</button>' +
            macroRowHtml +
            layerBtns +
            '<button type="button" class="lj-mob-ctrl-btn" data-cast-action="cycle-theme">' +
              '<span>界面主题</span><b>' + escapeHtml(themeLabel) + '</b>' +
            '</button>' +
            '<button type="button" class="lj-mob-ctrl-btn" data-cast-action="refresh-cast">' +
              '<span>刷新当前场记</span><b>↻</b>' +
            '</button>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function renderMobileSurface(theme, settings, castState, vms) {
    if (!ensureMobileMounted()) {
      mobileRoot.hidden = true;
      delete doc.body.dataset.ljMobileBar;
      return;
    }
    doc.body.dataset.ljMobileBar = 'active';
    mobileRoot.dataset.theme = theme;
    mobileRoot.hidden = false;

    const castOn = settings.castTrackingEnabled !== false;
    if (!castOn && (uiState.mobileStep === 'roster' || uiState.mobileStep === 'action')) {
      uiState.mobileStep = 'bar';
    }

    const sceneHeadline = buildSceneHeadline(castState);
    const sheetEntering = lastMobileStep === 'bar' && uiState.mobileStep !== 'bar';
    lastMobileStep = uiState.mobileStep;

    let upwardSheetHtml = '';
    if (uiState.mobileStep === 'controls') {
      upwardSheetHtml = renderMobileQuickControlsSheet(theme, settings, castState, sheetEntering);
    } else if (castOn && uiState.mobileStep === 'roster') {
      const prepend = settings.castPrependUserMacro === true;
      const rowsHtml = vms.length
        ? vms.map(vm =>
            '<button type="button" class="lj-mob-roster-row" data-cast-action="select-mobile-char" data-char-id="' + escapeHtml(vm.id) + '">' +
              '<div class="lj-mob-roster-left">' +
                '<span class="lj-seal" data-tone="' + escapeHtml(vm.tone) + '">' + escapeHtml(vm.seal) + '</span>' +
                '<div class="lj-mob-roster-copy">' +
                  '<div class="lj-mob-roster-name">' + escapeHtml(vm.name) + '</div>' +
                  '<div class="lj-mob-roster-loc">' + escapeHtml(vm.shortLabel) + (vm.areaLabel ? ' · ' + escapeHtml(vm.areaLabel) : '') + '</div>' +
                '</div>' +
              '</div>' +
              '<span class="lj-mob-roster-chip" data-tone="' + escapeHtml(vm.travel.rosterBadge.tone) + '">' +
                escapeHtml(vm.travel.rosterBadge.text) + ' ›' +
              '</span>' +
            '</button>'
          ).join('')
        : '<div class="lj-roster-empty">暂未识别登场角色，点上方「＋角色」添加</div>';

      upwardSheetHtml =
        '<div class="lj-mob-upward-sheet" data-sheet="roster"' + (sheetEntering ? ' data-sheet-entering="true"' : '') + '>' +
          '<div class="lj-mob-sheet-head">' +
            '<div class="lj-mob-sheet-title"><span>选择角色（' + vms.length + ' 人）</span></div>' +
            '<div class="lj-mob-bar-btns">' +
              '<button type="button" class="lj-mini-btn" data-cast-action="toggle-add-char">＋角色</button>' +
              (settings.castNarrativeIdentity === 'user_in_story'
                ? '<button type="button" class="lj-mini-btn" data-tone="' + (prepend ? 'pine' : '') + '" data-cast-action="toggle-user-macro">' +
                    (prepend ? '✓ 句首带{{user}}' : '句首带{{user}}') +
                  '</button>'
                : '') +
              '<button type="button" class="lj-mini-btn" data-cast-action="set-mobile-step" data-step="bar">收起 ▾</button>' +
            '</div>' +
          '</div>' +
          renderAnchorHintBarHtml(castState) +
          renderAddCharInlineHtml(castState, vms) +
          '<div class="lj-mob-roster-list lj-cast-scroll">' + rowsHtml + '</div>' +
        '</div>';
    } else if (castOn && uiState.mobileStep === 'action') {
      const activeVm = vms.find(c => c.id === uiState.selectedCharId) || vms[0] || null;
      if (!activeVm) {
        uiState.mobileStep = 'roster';
      } else {
        const rebindLabel = uiState.rebindOpen ? '收起' : '改位置';
        upwardSheetHtml =
          '<div class="lj-mob-upward-sheet" data-sheet="action"' + (sheetEntering ? ' data-sheet-entering="true"' : '') + '>' +
            '<div class="lj-mob-sheet-head">' +
              '<button type="button" class="lj-mini-btn" data-cast-action="set-mobile-step" data-step="roster">‹ 换人</button>' +
              '<div class="lj-mob-sheet-title">' +
                '<span class="lj-seal" data-tone="' + escapeHtml(activeVm.tone) + '">' + escapeHtml(activeVm.seal) + '</span>' +
                '<span>' + escapeHtml(activeVm.name) + ' · ' + escapeHtml(activeVm.shortLabel) + '</span>' +
              '</div>' +
              '<div class="lj-mob-bar-btns">' +
                (!activeVm.isUnknown
                  ? '<button type="button" class="lj-mini-btn" data-tone="' + (uiState.rebindOpen ? 'pine' : '') + '" data-cast-action="toggle-rebind-place">' + rebindLabel + '</button>'
                  : '') +
                '<button type="button" class="lj-mini-btn" data-tone="danger" data-cast-action="remove-char" data-clear-ready="true" data-char-id="' + escapeHtml(activeVm.id) + '">' + (activeVm.isManual ? '删除' : '不再追踪') + '</button>' +
                '<button type="button" class="lj-mini-btn" data-cast-action="set-mobile-step" data-step="bar">收起 ▾</button>' +
              '</div>' +
            '</div>' +
            '<div class="lj-mob-action-scroll lj-cast-scroll">' +
              renderActionBodyHtml(activeVm, 'mobile') +
            '</div>' +
          '</div>';
      }
    }

    const ctrlOpen = uiState.mobileStep === 'controls';
    const castOpen = castOn && (uiState.mobileStep === 'roster' || uiState.mobileStep === 'action');

    mobileRoot.innerHTML =
      upwardSheetHtml +
      '<div class="lj-mob-layer0">' +
        '<button type="button" class="lj-mob-pill" data-primary="true" data-cast-action="open-main-panel">' +
          '<span class="lj-vermilion-dot" data-sleeping="' + (settings.masterEnabled === false) + '"></span>' +
          '<span>面板</span>' +
        '</button>' +
        '<div class="lj-mob-scene">' +
          '<span class="lj-mob-scene-text" title="' + escapeHtml(sceneHeadline) + '">' + escapeHtml(sceneHeadline) + '</span>' +
        '</div>' +
        '<div class="lj-mob-bar-btns">' +
          '<button type="button" class="lj-mob-pill" data-cast-action="toggle-mobile-controls" aria-expanded="' + ctrlOpen + '">' +
            '<span>控制</span><span>' + (ctrlOpen ? '▴' : '▾') + '</span>' +
          '</button>' +
          (castOn
            ? '<button type="button" class="lj-mob-pill" data-primary="true" data-cast-action="toggle-mobile-cast" aria-expanded="' + castOpen + '">' +
                '<span>' + vms.length + '人</span><span>' + (castOpen ? '▾' : '▴') + '</span>' +
              '</button>'
            : '') +
        '</div>' +
      '</div>';

    if (sheetEntering) {
      const sheetEl = mobileRoot.querySelector('.lj-mob-upward-sheet');
      if (mobSheetEnterTimer) win.clearTimeout(mobSheetEnterTimer);
      mobSheetEnterTimer = win.setTimeout(() => {
        mobSheetEnterTimer = null;
        sheetEl?.removeAttribute('data-sheet-entering');
      }, 170);
    }
  }

  function render() {
    if (destroyed) return;
    if (isImeComposing) {
      pendingRenderAfterIme = true;
      return;
    }
    if (entry?.getCompanionSnapshot) {
      entrySnapshot = entry.getCompanionSnapshot();
    }
    const theme = resolveTheme();
    if (doc.documentElement) doc.documentElement.dataset.ljHostTheme = theme;
    const settings = currentSettings();
    const castState = tracker.getState();
    const nextScanSig = computeCastScanSignature(castState);

    const livePcRoster = pcRoot.querySelector('.lj-roster-list');
    if (livePcRoster) savedPcRosterScrollTop = livePcRoster.scrollTop;
    const livePcDrawer = pcRoot.querySelector('.lj-level2-pure-paper');
    if (livePcDrawer) savedPcDrawerScrollTop = livePcDrawer.scrollTop;
    const liveMobRoster = mobileRoot.querySelector('.lj-mob-roster-list');
    if (liveMobRoster) savedMobRosterScrollTop = liveMobRoster.scrollTop;

    if (lastCastScanSignature && nextScanSig !== lastCastScanSignature && !preserveScrollOnce) {
      savedPcRosterScrollTop = 0;
      savedPcDrawerScrollTop = 0;
      savedMobRosterScrollTop = 0;
    }
    preserveScrollOnce = false;
    lastCastScanSignature = nextScanSig;

    const vms = (castState.characters || []).map(ch => computeCharacterViewModel(ch, castState));

    // Preserve active focused input tag across DOM updates
    const activeEl = doc.activeElement;
    const activeInputTag = (activeEl && (pcRoot.contains(activeEl) || mobileRoot.contains(activeEl)))
      ? activeEl.getAttribute('data-cast-input')
      : null;
    const selStart = activeInputTag ? activeEl.selectionStart : null;
    const selEnd = activeInputTag ? activeEl.selectionEnd : null;

    isRenderingDom = true;
    try {
      if (isMobileSurface()) {
        setCrowded(false);
        crowdExpanded = false;
        panelWatch.track(null);
        syncFrameOutside();
        if (closingTimer) {
          win.clearTimeout(closingTimer);
          closingTimer = null;
          closingMode = '';
        }
        pcRoot.hidden = true;
        clearPcSlots();
        entry?.setPerchedMode?.(false);
        renderMobileSurface(theme, settings, castState, vms);
        const nextMobRoster = mobileRoot.querySelector('.lj-mob-roster-list');
        if (nextMobRoster && nextMobRoster.scrollTop !== savedMobRosterScrollTop) {
          nextMobRoster.scrollTop = savedMobRosterScrollTop;
        }
      } else {
        mobileRoot.hidden = true;
        mobileRoot.replaceChildren();
        lastMobileStep = 'bar';
        delete doc.body.dataset.ljMobileBar;
        renderPcSurface(theme, settings, castState, vms);
        const nextPcRoster = pcRoot.querySelector('.lj-roster-list');
        if (nextPcRoster && nextPcRoster.scrollTop !== savedPcRosterScrollTop) {
          nextPcRoster.scrollTop = savedPcRosterScrollTop;
        }
        const nextPcDrawer = pcRoot.querySelector('.lj-level2-pure-paper');
        if (nextPcDrawer && nextPcDrawer.scrollTop !== savedPcDrawerScrollTop) {
          nextPcDrawer.scrollTop = savedPcDrawerScrollTop;
        }
      }
    } finally {
      isRenderingDom = false;
    }

    if (activeInputTag) {
      const targetRoot = isMobileSurface() ? mobileRoot : pcRoot;
      const restored = targetRoot.querySelector(`[data-cast-input="${activeInputTag}"]`);
      if (restored) {
        try { restored.focus({ preventScroll: true }); } catch {}
        if (selStart !== null && selEnd !== null) {
          try { restored.setSelectionRange(selStart, selEnd); } catch {}
        }
      }
    }
  }

  function patchFlashedButtonsInPlace() {
    const activeKey = uiState.justInjectedKey;
    for (const root of [pcRoot, mobileRoot]) {
      for (const btn of root.querySelectorAll('[data-flash-key]')) {
        const isFlashed = Boolean(activeKey && btn.getAttribute('data-flash-key') === activeKey);
        btn.setAttribute('data-just-injected', String(isFlashed));
        const mark = btn.querySelector('.lj-drama-btn-mark');
        if (mark) {
          mark.textContent = isFlashed ? '✓ 已注入' : '↳';
        } else if (btn.classList.contains('lj-base-btn')) {
          const defLabel = btn.getAttribute('data-default-label') || '';
          btn.textContent = isFlashed ? '✓' : defLabel;
        }
      }
    }
    if (uiState.hoverExample) {
      const liveSpan = pcRoot.querySelector('[data-cast-live-example]');
      if (liveSpan) liveSpan.textContent = uiState.hoverExample;
    }
  }

  function flashInjected(key, previewText) {
    uiState.justInjectedKey = key;
    if (previewText) uiState.hoverExample = previewText;
    if (flashTimer) win.clearTimeout(flashTimer);
    patchFlashedButtonsInPlace();
    flashTimer = win.setTimeout(() => {
      flashTimer = null;
      uiState.justInjectedKey = '';
      patchFlashedButtonsInPlace();
    }, 900);
  }

  function activeCharacterVm() {
    const castState = tracker.getState();
    const vms = (castState.characters || []).map(ch => computeCharacterViewModel(ch, castState));
    return vms.find(c => c.id === uiState.selectedCharId) || vms[0] || null;
  }

  function performInjection(vm, kind, surface, flashKey, opts = {}) {
    if (!vm) return;
    const textarea = doc.getElementById('send_textarea');
    if (!textarea) return;
    const payload = buildPayloadForCharacter(vm, kind, opts);
    const res = injectActionIntoTextarea(textarea, payload.spokenText, payload.geoComment);
    if (res.ok) {
      if (kind === 'custom') {
        if (surface === 'mobile') {
          uiState.mobCustomDraft = '';
          const inp = mobileRoot.querySelector('[data-cast-input="mob-custom"]');
          if (inp) inp.value = '';
        } else {
          uiState.pcCustomDraft = '';
          const inp = pcRoot.querySelector('[data-cast-input="pc-custom"]');
          if (inp) inp.value = '';
        }
      }
      flashInjected(flashKey, payload.spokenText);
    }
  }

  function patchPlaceSearchResultsInPlace() {
    const html = renderPlaceResultsInnerHtml();
    for (const root of [pcRoot, mobileRoot]) {
      const slot = root.querySelector('[data-cast-rebind-results]');
      if (slot) slot.innerHTML = html;
    }
    positionPcElements();
  }

  async function runPlaceSearch(query) {
    const clean = String(query || '').trim();
    const serial = ++searchSerial;
    if (!clean) {
      uiState.placeResults = [];
      patchPlaceSearchResultsInPlace();
      return;
    }
    const catalog = getCatalog?.();
    if (!catalog?.search) return;
    try {
      const rows = await catalog.search(clean, { limit: 8, exactFirst: true });
      if (destroyed || serial !== searchSerial) return;
      uiState.placeResults = (rows || []).filter(item => item && !item.isAdministrative && item.type !== '行政区').slice(0, 6);
      patchPlaceSearchResultsInPlace();
    } catch {
      if (!destroyed && serial === searchSerial) {
        uiState.placeResults = [];
        patchPlaceSearchResultsInPlace();
      }
    }
  }

  async function handleActionClick(event) {
    const btn = event.target.closest?.('[data-cast-action]');
    if (!btn) return;
    event.stopPropagation();
    const action = btn.getAttribute('data-cast-action');

    if (pcRoot.contains(btn) && action !== 'collapse-edge') {
      cancelSlowCollapse();
    }

    if (action === 'expand-edge') {
      if (crowded) { crowdExpanded = true; render(); return; }
      requireLeaveAfterManualClose = false;
      entry?.revealFromCompanion?.();
      return;
    }
    if (action === 'collapse-edge') {
      if (crowded) { closeCrowdedOverlay(); return; }
      requireLeaveAfterManualClose = true;
      uiState.pcDrawerOpen = false;
      uiState.addCharOpen = false;
      uiState.rebindOpen = false;
      pointerInsidePc = false;
      focusInsidePc = false;
      if (!startSlowCollapse('manual', () => entry?.collapseToEdge?.())) {
        entry?.collapseToEdge?.();
      }
      return;
    }
    if (action === 'open-main-panel') {
      uiState.mobileStep = 'bar';
      render();
      await openMainPanel();
      return;
    }
    if (action === 'toggle-mobile-controls') {
      uiState.mobileStep = uiState.mobileStep === 'controls' ? 'bar' : 'controls';
      render();
      return;
    }
    if (action === 'toggle-mobile-cast') {
      if (uiState.mobileStep === 'roster' || uiState.mobileStep === 'action') {
        uiState.mobileStep = 'bar';
      } else {
        uiState.mobileStep = 'roster';
      }
      render();
      return;
    }
    if (action === 'set-mobile-step') {
      uiState.mobileStep = btn.getAttribute('data-step') || 'bar';
      uiState.rebindOpen = false;
      render();
      return;
    }
    if (action === 'select-pc-char') {
      const cid = btn.getAttribute('data-char-id') || '';
      if (uiState.pcDrawerOpen && uiState.selectedCharId === cid) {
        uiState.pcDrawerOpen = false;
      } else {
        if (uiState.selectedCharId !== cid) savedPcDrawerScrollTop = 0;
        uiState.selectedCharId = cid;
        uiState.pcDrawerOpen = true;
        uiState.rebindOpen = false;
        uiState.placeQuery = '';
        uiState.placeResults = [];
      }
      render();
      return;
    }
    if (action === 'close-pc-drawer') {
      uiState.pcDrawerOpen = false;
      uiState.rebindOpen = false;
      render();
      return;
    }
    if (action === 'select-mobile-char') {
      uiState.selectedCharId = btn.getAttribute('data-char-id') || '';
      uiState.mobileStep = 'action';
      uiState.rebindOpen = false;
      uiState.placeQuery = '';
      uiState.placeResults = [];
      render();
      return;
    }
    if (action === 'set-travel-mode') {
      const cid = btn.getAttribute('data-char-id') || uiState.selectedCharId;
      const mode = btn.getAttribute('data-mode') || '';
      if (cid && mode) uiState.selectedModeByChar.set(cid, mode);
      render();
      return;
    }
    if (action === 'toggle-user-macro') {
      const nextVal = currentSettings().castPrependUserMacro !== true;
      await store.update(draft => {
        (draft.livingJapanSettings ||= {}).castPrependUserMacro = nextVal;
        return draft;
      });
      return;
    }
    if (action === 'toggle-master') {
      const nextVal = currentSettings().masterEnabled === false;
      await store.update(draft => {
        (draft.livingJapanSettings ||= {}).masterEnabled = nextVal;
        return draft;
      });
      return;
    }
    if (action === 'set-cast-mode') {
      const m = btn.getAttribute('data-mode') || 'inline';
      await store.update(draft => {
        const s = (draft.livingJapanSettings ||= {});
        if (m === 'off') {
          s.castTrackingEnabled = false;
        } else {
          s.castTrackingEnabled = true;
          s.castSourceMode = m === 'sub_api' ? 'sub_api' : 'main_tag';
        }
        return draft;
      });
      return;
    }
    if (action === 'toggle-cast-tracking') {
      const nextVal = currentSettings().castTrackingEnabled === false;
      await store.update(draft => {
        (draft.livingJapanSettings ||= {}).castTrackingEnabled = nextVal;
        return draft;
      });
      return;
    }
    if (action === 'toggle-cast-source-mode') {
      const nextMode = currentSettings().castSourceMode === 'sub_api' ? 'main_tag' : 'sub_api';
      await store.update(draft => {
        (draft.livingJapanSettings ||= {}).castSourceMode = nextMode;
        return draft;
      });
      return;
    }
    if (action === 'toggle-fast-semantic') {
      const nextVal = currentSettings().preSendFastSemanticEnabled !== true;
      await store.update(draft => {
        (draft.livingJapanSettings ||= {}).preSendFastSemanticEnabled = nextVal;
        draft.livingJapanSettings.preSendSemanticMode = nextVal ? 'light' : 'off';
        return draft;
      });
      return;
    }
    if (action === 'toggle-layer') {
      const layer = btn.getAttribute('data-layer');
      if (!layer) return;
      const nextVal = currentSettings().layers?.[layer] === false;
      await store.update(draft => {
        const s = draft.livingJapanSettings ||= {};
        (s.layers ||= {})[layer] = nextVal;
        return draft;
      });
      return;
    }
    if (action === 'cycle-theme') {
      const order = ['auto', 'day', 'night'];
      const cur = readThemePreference(store.read());
      const next = order[(order.indexOf(cur) + 1) % order.length];
      await store.update(draft => {
        draft.extensionUi ||= {};
        draft.extensionUi.theme = next;
        return draft;
      });
      return;
    }
    if (action === 'refresh-cast') {
      await tracker.refresh({ force: true });
      if (currentSettings().castSourceMode === 'sub_api' && typeof onTriggerSubApiCastRefresh === 'function') {
        void onTriggerSubApiCastRefresh();
      }
      await refreshSession();
      return;
    }
    if (action === 'toggle-add-char') {
      uiState.addCharOpen = !uiState.addCharOpen;
      uiState.addCharDraft = '';
      render();
      const targetRoot = isMobileSurface() ? mobileRoot : pcRoot;
      targetRoot.querySelector('[data-cast-input="add-char"]')?.focus?.();
      return;
    }
    if (action === 'close-add-char') {
      uiState.addCharOpen = false;
      uiState.addCharDraft = '';
      render();
      return;
    }
    if (action === 'submit-add-char') {
      const name = uiState.addCharDraft.trim();
      if (!name) return;
      uiState.addCharOpen = false;
      uiState.addCharDraft = '';
      preserveScrollOnce = true;
      await tracker.addManualCharacter(name);
      return;
    }
    if (action === 'remove-char') {
      const cid = btn.getAttribute('data-char-id') || uiState.selectedCharId;
      if (!cid) return;
      uiState.pcDrawerOpen = false;
      if (uiState.mobileStep === 'action') uiState.mobileStep = 'roster';
      preserveScrollOnce = true;
      await tracker.removeCharacter(cid);
      return;
    }
    if (action === 'clear-tracked-cast') {
      uiState.pcDrawerOpen = false;
      uiState.addCharOpen = false;
      if (uiState.mobileStep === 'action') uiState.mobileStep = 'roster';
      await tracker.clearTrackedCharacters?.();
      return;
    }
    if (action === 'restore-hidden-cast') {
      uiState.addCharOpen = false;
      await tracker.restoreHiddenCharacters?.();
      return;
    }
    if (action === 'open-cast-panel') {
      if (uiState.mobileStep !== 'bar') {
        uiState.mobileStep = 'bar';
        render();
      }
      if (typeof onOpenCastPanel === 'function') await onOpenCastPanel();
      else await onOpenAnchorPlanner?.();
      return;
    }
    if (action === 'open-anchor-planner') {
      if (pcRoot.contains(btn)) entry?.collapseToEdge?.();
      if (uiState.mobileStep !== 'bar') {
        uiState.mobileStep = 'bar';
        render();
      }
      await onOpenAnchorPlanner?.();
      return;
    }
    if (action === 'dismiss-anchor-hint') {
      const chatId = tracker.getState()?.chatId;
      if (chatId) dismissedAnchorHintChats.add(chatId);
      render();
      return;
    }
    if (action === 'toggle-rebind-place') {
      uiState.rebindOpen = !uiState.rebindOpen;
      uiState.placeQuery = '';
      uiState.placeResults = [];
      render();
      if (uiState.rebindOpen) {
        const targetRoot = isMobileSurface() ? mobileRoot : pcRoot;
        targetRoot.querySelector('[data-cast-input="place-search"]')?.focus?.();
      }
      return;
    }
    if (action === 'bind-char-present') {
      const vm = activeCharacterVm();
      if (!vm || !tracker.getState()?.mainPlace) return;
      uiState.rebindOpen = false;
      uiState.placeQuery = '';
      uiState.placeResults = [];
      preserveScrollOnce = true;
      await tracker.bindCharacterPlace(vm.id, { isPresent: true });
      return;
    }
    if (action === 'pick-rebind-chip') {
      const vm = activeCharacterVm();
      const idx = Number(btn.getAttribute('data-chip-idx'));
      const chip = uiState.rebindCandidates?.[idx];
      if (!vm || !chip) return;
      const catalog = getCatalog?.();
      uiState.rebindOpen = false;
      uiState.placeQuery = '';
      uiState.placeResults = [];
      preserveScrollOnce = true;
      if (chip.placeEntity || chip.placeId) {
        const resolved = (chip.placeId && (await catalog?.resolve?.(chip.placeId))) || chip.placeEntity || (chip.placeId && catalog?.get?.(chip.placeId));
        if (resolved) {
          await tracker.bindCharacterPlace(vm.id, { placeEntity: resolved });
          return;
        }
      }
      if (chip.placePath) {
        await tracker.bindCharacterPlace(vm.id, { placePath: chip.placePath });
      }
      return;
    }
    if (action === 'open-map-pick-for-char') {
      const vm = activeCharacterVm();
      if (!vm) return;
      const surface = isMobileSurface() ? 'mobile' : 'pc';
      if (surface === 'mobile') {
        uiState.mobileStep = 'bar';
        render();
      }
      if (typeof beginMapPlacePickForChar === 'function') {
        await beginMapPlacePickForChar({ charId: vm.id, charName: vm.name, surface });
      } else {
        await openMainPanel();
      }
      return;
    }
    if (action === 'pick-rebind-place') {
      const vm = activeCharacterVm();
      const idx = Number(btn.getAttribute('data-idx'));
      const picked = uiState.placeResults[idx];
      if (!vm || !picked) return;
      const catalog = getCatalog?.();
      const resolved = (await catalog?.resolve?.(picked.id)) || picked;
      uiState.rebindOpen = false;
      uiState.placeQuery = '';
      uiState.placeResults = [];
      preserveScrollOnce = true;
      await tracker.bindCharacterPlace(vm.id, { placeEntity: resolved });
      return;
    }
    if (action === 'inject-ask') {
      const vm = activeCharacterVm();
      const surface = btn.getAttribute('data-surface') || 'pc';
      if (vm) performInjection(vm, 'ask_where', surface, `${surface}:${vm.id}:ask`);
      return;
    }
    if (action === 'inject-drama') {
      const vm = activeCharacterVm();
      const surface = btn.getAttribute('data-surface') || 'pc';
      const idx = Number(btn.getAttribute('data-idx'));
      const act = vm?.scene?.actions?.[idx];
      if (vm && act) performInjection(vm, 'drama', surface, `${surface}:${vm.id}:d:${idx}`, { actionDef: act });
      return;
    }
    if (action === 'inject-base') {
      const vm = activeCharacterVm();
      const surface = btn.getAttribute('data-surface') || 'pc';
      const kind = btn.getAttribute('data-kind') || 'find';
      if (vm) performInjection(vm, kind, surface, `${surface}:${vm.id}:b:${kind}`);
      return;
    }
    if (action === 'inject-custom') {
      const vm = activeCharacterVm();
      const surface = btn.getAttribute('data-surface') || 'pc';
      const draft = surface === 'mobile' ? uiState.mobCustomDraft : uiState.pcCustomDraft;
      if (vm) performInjection(vm, 'custom', surface, `${surface}:${vm.id}:custom`, { customDraft: draft });
    }
  }

  function handleInput(event) {
    const tag = event.target?.getAttribute?.('data-cast-input');
    if (!tag) return;
    if (tag === 'pc-custom') uiState.pcCustomDraft = event.target.value;
    else if (tag === 'mob-custom') uiState.mobCustomDraft = event.target.value;
    else if (tag === 'add-char') uiState.addCharDraft = event.target.value;
    else if (tag === 'place-search') {
      uiState.placeQuery = event.target.value;
      if (!event.isComposing && !isImeComposing) void runPlaceSearch(uiState.placeQuery);
    }
  }

  function handleCompositionStart() {
    isImeComposing = true;
  }

  function handleCompositionEnd(event) {
    isImeComposing = false;
    const tag = event.target?.getAttribute?.('data-cast-input');
    if (tag === 'place-search') {
      uiState.placeQuery = event.target.value;
      void runPlaceSearch(uiState.placeQuery);
    }
    if (pendingRenderAfterIme) {
      pendingRenderAfterIme = false;
      render();
    }
  }

  function handleKeydown(event) {
    if (event.isComposing || event.keyCode === 229) return;
    const tag = event.target?.getAttribute?.('data-cast-input');
    if (event.key === 'Enter' && tag) {
      if (tag === 'pc-custom' || tag === 'mob-custom') {
        event.preventDefault();
        event.stopPropagation();
        const surface = tag === 'mob-custom' ? 'mobile' : 'pc';
        const vm = activeCharacterVm();
        const draft = surface === 'mobile' ? uiState.mobCustomDraft : uiState.pcCustomDraft;
        if (vm) performInjection(vm, 'custom', surface, `${surface}:${vm.id}:custom`, { customDraft: draft });
      } else if (tag === 'add-char') {
        event.preventDefault();
        event.stopPropagation();
        const name = uiState.addCharDraft.trim();
        if (name) {
          uiState.addCharOpen = false;
          uiState.addCharDraft = '';
          preserveScrollOnce = true;
          void tracker.addManualCharacter(name);
        }
      }
    } else if (event.key === 'Escape') {
      if (uiState.rebindOpen) {
        event.preventDefault();
        uiState.rebindOpen = false;
        render();
      } else if (uiState.addCharOpen) {
        event.preventDefault();
        uiState.addCharOpen = false;
        render();
      } else if (uiState.pcDrawerOpen) {
        event.preventDefault();
        uiState.pcDrawerOpen = false;
        render();
      } else if (uiState.mobileStep !== 'bar') {
        event.preventDefault();
        uiState.mobileStep = 'bar';
        render();
      }
    }
  }

  function handlePointerOver(event) {
    const previewNode = event.target?.closest?.('[data-preview]');
    if (!previewNode) return;
    const pv = previewNode.getAttribute('data-preview') || '';
    const liveSpan = pcRoot.querySelector('[data-cast-live-example]');
    if (pv && liveSpan) liveSpan.textContent = pv;
  }

  function handleScrollCapture(event) {
    const t = event.target;
    if (!t?.classList) return;
    if (t.classList.contains('lj-roster-list')) {
      savedPcRosterScrollTop = t.scrollTop;
    } else if (t.classList.contains('lj-level2-pure-paper')) {
      savedPcDrawerScrollTop = t.scrollTop;
    } else if (t.classList.contains('lj-mob-roster-list')) {
      savedMobRosterScrollTop = t.scrollTop;
    }
  }

  for (const root of [pcRoot, mobileRoot]) {
    root.addEventListener('click', handleActionClick);
    root.addEventListener('input', handleInput);
    root.addEventListener('keydown', handleKeydown);
    root.addEventListener('compositionstart', handleCompositionStart);
    root.addEventListener('compositionend', handleCompositionEnd);
    root.addEventListener('scroll', handleScrollCapture, { capture: true, passive: true });
  }
  pcRoot.addEventListener('pointerover', handlePointerOver);

  const onPcEnter = () => {
    if (closingMode === 'manual') return;
    pointerInsidePc = true;
    win.clearTimeout(crowdedIdleTimer);
    if (crowded) return;
    if (requireLeaveAfterManualClose && entrySnapshot.edgeHidden) return;
    cancelSlowCollapse();
    if (entrySnapshot.edgeHidden) entry?.revealFromCompanion?.();
  };
  const onPcLeave = () => {
    pointerInsidePc = false;
    requireLeaveAfterManualClose = false;
    if (crowdExpanded) scheduleCrowdedCollapse();
    if (!closingTimer && !entrySnapshot.edgeHidden) entry?.scheduleCompanionIdle?.();
  };
  const onPcFocusIn = () => {
    if (isRenderingDom || closingMode === 'manual') return;
    focusInsidePc = true;
    win.clearTimeout(crowdedIdleTimer);
    cancelSlowCollapse();
  };
  const onPcFocusOut = event => {
    focusInsidePc = Boolean(event.relatedTarget && pcRoot.contains(event.relatedTarget));
    if (isRenderingDom || suppressFocusOutIdle || closingTimer || entrySnapshot.edgeHidden) return;
    if (!focusInsidePc && !pointerInsidePc) {
      if (crowdExpanded) scheduleCrowdedCollapse();
      else entry?.scheduleCompanionIdle?.();
    }
  };
  const onPcPointerDown = event => {
    if (event.button !== undefined && event.button !== 0) return;
    cancelSlowCollapse();
    const handle = event.target?.closest?.('.lj-level1-head, .lj-single-roller');
    if (!handle) return;
    if (event.target?.closest?.('button, input, textarea, select, a, [data-cast-action]')) return;
    pendingCompanionDragSide = resolveDockSide();
    entry?.beginCompanionDrag?.(event);
  };

  pcRoot.addEventListener('pointerenter', onPcEnter);
  pcRoot.addEventListener('pointerleave', onPcLeave);
  pcRoot.addEventListener('focusin', onPcFocusIn);
  pcRoot.addEventListener('focusout', onPcFocusOut);
  pcRoot.addEventListener('pointerdown', onPcPointerDown);

  const onDocPointerDown = event => {
    const target = event.target;
    if (!pcRoot.contains(target) && !entry.control.contains(target)) {
      pointerInsidePc = false;
      focusInsidePc = false;
      if (crowdExpanded) scheduleCrowdedCollapse();
      else if (!entrySnapshot.edgeHidden && !closingTimer) entry?.scheduleCompanionIdle?.();
    }
    if (uiState.mobileStep !== 'bar' && !mobileRoot.hidden && !mobileRoot.contains(target)) {
      uiState.mobileStep = 'bar';
      render();
    }
  };
  const onDocPointerEnd = () => {
    if (!entrySnapshot.dragging) {
      pendingCompanionDragSide = '';
      dragLockDockSide = '';
    }
  };
  const onEscapeScroll = event => {
    if (event.key !== 'Escape' || event.defaultPrevented || isMobileSurface() || pcRoot.hidden || level1Slot.hidden ||
        doc.querySelector('dialog[open]')) return;
    event.preventDefault();
    requireLeaveAfterManualClose = true;
    if (crowdExpanded) closeCrowdedOverlay();
    else entry?.collapseToEdge?.();
  };
  doc.addEventListener('keydown', onEscapeScroll);
  doc.addEventListener('pointerdown', onDocPointerDown);
  doc.addEventListener('pointerup', onDocPointerEnd);
  doc.addEventListener('pointercancel', onDocPointerEnd);

  const onViewportResize = () => {
    render();
  };
  win.addEventListener('resize', onViewportResize);
  win.visualViewport?.addEventListener('resize', onViewportResize);
  win.visualViewport?.addEventListener('scroll', positionPcElements);
  media?.addEventListener?.('change', render);

  const isPcScrollActive = () => !isMobileSurface() && currentSettings().castTrackingEnabled !== false;

  entry?.attachCastCompanion?.({
    getEdgeSnapGap: () => (isPcScrollActive() ? 16 : 24),
    getIdleHideMs: () => (isPcScrollActive() ? 5200 : 1100),
    blocksIdle: () => isPcScrollActive() && Boolean(
      pointerInsidePc || focusInsidePc
    ),
    beginSlowAutoCollapse(edge, commit) {
      if (!isPcScrollActive() || !edge) return false;
      return startSlowCollapse('auto', commit);
    },
    cancelSlowCollapse() {
      if (closingMode === 'manual') return;
      cancelSlowCollapse();
    },
    onUpdate(nextSnap) {
      const prevEdgeHidden = entrySnapshot.edgeHidden;
      const prevDock = entrySnapshot.dockEdge;
      const prevOpen = entrySnapshot.isOpen;
      const prevTheme = entrySnapshot.uiTheme;
      const prevEnabled = entrySnapshot.enabled;
      const prevDragging = entrySnapshot.dragging;
      if (!prevDragging && nextSnap.dragging) {
        cancelSlowCollapse();
        dragLockDockSide = pendingCompanionDragSide || resolveDockSide();
        pendingCompanionDragSide = '';
      }
      if (!nextSnap.dragging) {
        pendingCompanionDragSide = '';
        if (prevDragging) {
          dragLockDockSide = '';
        }
      }
      entrySnapshot = nextSnap;
      if (
        prevEdgeHidden !== nextSnap.edgeHidden ||
        prevDock !== nextSnap.dockEdge ||
        prevOpen !== nextSnap.isOpen ||
        prevTheme !== nextSnap.uiTheme ||
        prevEnabled !== nextSnap.enabled ||
        prevDragging !== nextSnap.dragging
      ) {
        render();
      } else {
        positionPcElements();
      }
    },
  });

  const unsubStore = store.subscribe?.(saved => {
    savedRailEdits = (saved || store.read()).railLineEdits || {};
    railEditKey = JSON.stringify(savedRailEdits);
    render();
    upgradeRenderedChatCastBlocks(doc, {
      isEnabled: () => currentSettings().castTrackingEnabled !== false,
      context: getContext,
    });
  });

  render();
  upgradeRenderedChatCastBlocks(doc, {
    isEnabled: () => currentSettings().castTrackingEnabled !== false,
    context: getContext,
  });

  function focusCharacterAfterMapPick(charId, surface = '') {
    if (!charId) return;
    uiState.selectedCharId = charId;
    uiState.rebindOpen = false;
    uiState.placeQuery = '';
    uiState.placeResults = [];
    if (surface === 'mobile' || isMobileSurface()) {
      uiState.mobileStep = 'action';
    } else {
      entry?.revealFromCompanion?.();
      uiState.pcDrawerOpen = true;
    }
    render();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (flashTimer) win.clearTimeout(flashTimer);
    if (unfurlTimer) win.clearTimeout(unfurlTimer);
    if (drawerEnterTimer) win.clearTimeout(drawerEnterTimer);
    if (settleTimer) win.clearTimeout(settleTimer);
    if (mobSheetEnterTimer) win.clearTimeout(mobSheetEnterTimer);
    if (closingTimer) win.clearTimeout(closingTimer);
    panelWatch.destroy();
    setCrowded(false);
    crowdExpanded = false;
    syncFrameOutside();
    unsubStore?.();
    entry?.attachCastCompanion?.(null);
    win.clearTimeout(crowdedIdleTimer);
    doc.removeEventListener('keydown', onEscapeScroll);
    doc.removeEventListener('pointerdown', onDocPointerDown);
    doc.removeEventListener('pointerup', onDocPointerEnd);
    doc.removeEventListener('pointercancel', onDocPointerEnd);
    win.removeEventListener('resize', onViewportResize);
    win.visualViewport?.removeEventListener('resize', onViewportResize);
    win.visualViewport?.removeEventListener('scroll', positionPcElements);
    media?.removeEventListener?.('change', render);
    delete doc.body.dataset.ljMobileBar;
    pcRoot.remove();
    mobileRoot.remove();
  }

  return {
    pcRoot,
    mobileRoot,
    render,
    destroy,
    focusCharacterAfterMapPick,
    getState: () => ({ ...uiState, isMobile: isMobileSurface() }),
  };
}
