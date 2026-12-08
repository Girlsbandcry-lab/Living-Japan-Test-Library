// Living Japan Phase 2 · 独立作者制作台主控制器 (ui/workbench.js)
// 按需懒加载并挂载于宿主页 body ([data-lj-workbench])，日常冷启动 0 字节开销。

import { PLACE_EDIT_TYPES } from '../src/place-edits.js';
import { BOARD_DEFINITIONS } from '../src/boards.js';
import {
  isOfficialPlaceNumber,
  isWorkPlaceId,
  reserveWorkPlaceId,
  reserveWorkExclusiveId,
} from '../src/place-numbers.js';
import { readThemePreference } from '../src/ui-preferences.js';
import {
  cleanLabelField,
  cleanProseBody,
  splitMultiValues,
  parseHumanConditionText,
  formatConditionSummary,
  parseDelimitedBlocks,
  serializeDelimitedBlocks,
  SAMPLE_DELIMITED_TEMPLATE,
  assembleCopilotPrompt,
} from '../src/workbench-protocol.js';
import {
  computeCopilotTokenBudget,
  defaultWorkshopWorldbookName,
  listCopilotConnectionProfiles,
  sendIndependentCopilotRequest,
  loadAvailableWorldbooks,
  readWorldbookConstantEntries,
  resolveActiveCharacterWorldbookName,
  commitStageSummaryToWorldbook,
  buildSurveyEvalMessages,
  buildDiscussionTurnMessages,
  buildSummaryDraftMessages,
  runStatelessChecklistQueue,
  parseChecklistLines,
  formatChecklistLines,
  parseSurveyEvalResponse,
  parseSummaryDraftResponse,
} from '../src/workbench-copilot.js';
import {
  sanitizeAsciiSlug,
  convertAndUploadSubmapWebp,
  runWorkbenchPreflight,
  buildWorkZipBundle,
  readWorkZipBundle,
} from '../src/workbench-zip.js';
import {
  createWorkbenchSourcePicker,
  copyPickedEntriesToDraft,
} from '../src/workbench-picker.js';

const SVG_ICONS = {
  layers: '<svg class="wb-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>',
  spark: '<svg class="wb-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M19 16l.9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16z"/></svg>',
  box: '<svg class="wb-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>',
  map: '<svg class="wb-ico" viewBox="0 0 24 24" aria-hidden="true"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/></svg>',
  doc: '<svg class="wb-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>',
  pin: '<svg class="wb-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>',
  sheet: '<svg class="wb-ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M9 21V9"/></svg>',
};

const esc = s => String(s ?? '').replace(/[&<>"']/gu, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

function flashFeedback(btn, labelHtml, duration = 900, onAfterRestore = null) {
  if (!btn || !btn.isConnected) return;
  const rect = btn.getBoundingClientRect?.();
  if (btn.dataset.wbOrigHtml === undefined) {
    btn.dataset.wbOrigHtml = btn.innerHTML;
    if (rect && rect.width > 0) btn.style.minWidth = `${Math.ceil(rect.width)}px`;
  }
  clearTimeout(btn._wbFlashTimer);
  btn.classList.remove('is-just-acted');
  void btn.offsetWidth;
  btn.classList.add('is-just-acted');
  if (labelHtml) btn.innerHTML = labelHtml;
  btn._wbFlashTimer = setTimeout(() => {
    btn.classList.remove('is-just-acted');
    if (btn.dataset.wbOrigHtml !== undefined) {
      if (btn.isConnected) btn.innerHTML = btn.dataset.wbOrigHtml;
      delete btn.dataset.wbOrigHtml;
      btn.style.minWidth = '';
    }
    onAfterRestore?.();
  }, duration);
}

function migrateDraftNamespace(draft, nextAuthorId, nextWorkId) {
  if (!draft || !Array.isArray(draft.places)) return;
  const targetPrefix = `@work:${nextAuthorId}/${nextWorkId}/`;
  const anyWorkPlaceRe = /^@work:[^/]+\/[^/]+\/(p\d{4,})$/u;
  const anyWorkExRe = /^@work:[^/]+\/[^/]+\/(ex_\d{4,})$/u;
  const oldPrefix = draft.authorId && draft.workId ? `@work:${draft.authorId}/${draft.workId}/` : null;
  const remapPlaceId = id => {
    if (typeof id !== 'string' || !id.startsWith('@work:')) return id;
    if (oldPrefix && id.startsWith(oldPrefix)) return targetPrefix + id.slice(oldPrefix.length);
    const m = anyWorkPlaceRe.exec(id);
    return m && (!oldPrefix || id.startsWith('@work:author/')) ? targetPrefix + m[1] : id;
  };
  const remapExId = id => {
    if (typeof id !== 'string' || !id.startsWith('@work:')) return id;
    if (oldPrefix && id.startsWith(oldPrefix)) return targetPrefix + id.slice(oldPrefix.length);
    const m = anyWorkExRe.exec(id);
    return m && (!oldPrefix || id.startsWith('@work:author/')) ? targetPrefix + m[1] : id;
  };
  for (const p of draft.places) {
    p.id = remapPlaceId(p.id);
    if (p.parentId) p.parentId = remapPlaceId(p.parentId);
    if (p.mapStationId) p.mapStationId = remapPlaceId(p.mapStationId);
    for (const ex of p.exclusiveEntries || []) {
      ex.id = remapExId(ex.id);
    }
    if (Array.isArray(p.withdrawnExclusiveEntryIds)) {
      p.withdrawnExclusiveEntryIds = p.withdrawnExclusiveEntryIds.map(remapExId);
    }
  }
}

function withPreservedScrollAndFocus(panelEl, updateDom) {
  const scrollSnapshot = [...panelEl.querySelectorAll('.wb-scroll')].map(node => [node.scrollTop, node.scrollLeft]);
  const active = panelEl.ownerDocument?.activeElement;
  let focusSpec = null;
  const isTextEditable = active && panelEl.contains(active) && (
    active.tagName === 'TEXTAREA' ||
    (active.tagName === 'INPUT' && ['text', 'search'].includes(active.type))
  );
  if (isTextEditable) {
    if (active.hasAttribute('data-stg-id') && active.hasAttribute('data-stg-field')) {
      focusSpec = {
        selector: `[data-stg-id="${CSS.escape(active.getAttribute('data-stg-id'))}"][data-stg-field="${CSS.escape(active.getAttribute('data-stg-field'))}"]`,
        start: active.selectionStart,
        end: active.selectionEnd,
      };
    } else if (active.hasAttribute('data-chk-id') && active.hasAttribute('data-chk-field')) {
      focusSpec = {
        selector: `[data-chk-id="${CSS.escape(active.getAttribute('data-chk-id'))}"][data-chk-field="${CSS.escape(active.getAttribute('data-chk-field'))}"]`,
        start: active.selectionStart,
        end: active.selectionEnd,
      };
    } else {
      const attr = ['data-pk-el', 'data-map-el', 'data-mat-el', 'data-ai-el', 'data-ai-inp', 'data-node-field'].find(a => active.hasAttribute(a));
      if (attr) {
        focusSpec = {
          selector: `[${attr}="${CSS.escape(active.getAttribute(attr))}"]`,
          start: active.selectionStart,
          end: active.selectionEnd,
        };
      }
    }
  }
  updateDom();
  const nextScrolls = [...panelEl.querySelectorAll('.wb-scroll')];
  scrollSnapshot.forEach(([top, left], i) => {
    if (nextScrolls[i]) {
      nextScrolls[i].scrollTop = top;
      nextScrolls[i].scrollLeft = left;
    }
  });
  if (focusSpec) {
    const nextInput = panelEl.querySelector(focusSpec.selector);
    if (nextInput) {
      nextInput.focus({ preventScroll: true });
      try {
        if (focusSpec.start != null) nextInput.setSelectionRange(focusSpec.start, focusSpec.end ?? focusSpec.start);
      } catch {}
    }
  }
}

function makeBlueprintFloorSvg(title = '平面示意底图', theme = 'day') {
  const stroke = theme === 'night' ? '#3b5878' : '#b7c4d1';
  const sub = theme === 'night' ? '#233850' : '#dcd8ce';
  const textCol = theme === 'night' ? '#9fb6ce' : '#526577';
  return `<svg viewBox="0 0 1000 625" width="100%" height="100%" preserveAspectRatio="none" aria-hidden="true">
    <rect x="36" y="32" width="928" height="561" rx="14" fill="none" stroke="${stroke}" stroke-width="2.5"/>
    <line x1="36" y1="312" x2="964" y2="312" stroke="${sub}" stroke-width="1.5" stroke-dasharray="6 6"/>
    <line x1="500" y1="32" x2="500" y2="593" stroke="${sub}" stroke-width="1.5" stroke-dasharray="6 6"/>
    <rect x="140" y="96" width="720" height="432" rx="8" fill="none" stroke="${sub}" stroke-width="1.5"/>
    <text x="500" y="66" text-anchor="middle" font-size="16" font-weight="600" fill="${textCol}">${esc(title)}（0~1 比例坐标画布 · 可随时换高清 WebP 底图）</text>
  </svg>`;
}

function createBlankDraft({
  mapId = 'japan',
  authorId = 'author',
  workId = 'new-stage',
  title = '《新建舞台作品》',
  packKind = 'board-addon',
  version = 1,
} = {}) {
  return {
    format: 'living-japan-author-places',
    schemaVersion: 2,
    mapId,
    targetBoardId: mapId,
    packKind,
    authorId: sanitizeAsciiSlug(authorId, 'author'),
    workId: sanitizeAsciiSlug(workId, 'new-stage'),
    title,
    version,
    nextPlaceSeq: 1,
    nextExclusiveSeq: 1,
    places: [],
    withdrawnPlaceIds: [],
    credits: [],
    workbenchMaterials: [],
  };
}

function sanitizeDraftForSchema(draft) {
  const clone = structuredClone(draft);
  clone.places = (clone.places || []).map(p => {
    const clean = { ...p };
    if (typeof clean.body === 'string' && !clean.body.trim()) delete clean.body;
    if (clean.originalName === '') delete clean.originalName;
    if (typeof clean.type === 'string' && !clean.type.trim()) {
      if (isOfficialPlaceNumber(clean.id)) delete clean.type;
      else clean.type = '具名地点';
    }
    if (typeof clean.name === 'string' && !clean.name.trim()) {
      if (isOfficialPlaceNumber(clean.id)) delete clean.name;
      else clean.name = '未命名地点';
    }
    if (Array.isArray(clean.exclusiveEntries)) {
      clean.exclusiveEntries = clean.exclusiveEntries.filter(e => String(e.title || '').trim() && String(e.body || '').trim());
      if (!clean.exclusiveEntries.length) delete clean.exclusiveEntries;
    }
    if ((clone.mapId || 'japan') === 'japan' && clean.coordinates) {
      if (!Number.isFinite(clean.coordinates.latitude) || !Number.isFinite(clean.coordinates.longitude)) {
        clean.coordinates = null;
      }
    }
    return clean;
  });
  if (Array.isArray(clone.workbenchMaterials)) {
    clone.workbenchMaterials = clone.workbenchMaterials.map((m, idx) => ({
      ...m,
      title: cleanLabelField(m.title) || `未命名词条_${idx + 1}`,
    }));
  }
  return clone;
}

function buildPreviewSafeDraft(draft) {
  const clone = sanitizeDraftForSchema(draft);
  delete clone.workbenchChecklist;
  delete clone.workbenchCopilot;
  clone.places = clone.places.filter(p => p?.id && (isOfficialPlaceNumber(p.id) || String(p.name || '').trim()));
  return clone;
}

const activeInstances = new WeakMap();

export async function openAuthorWorkbench({ bridge, ui } = {}) {
  if (!bridge) throw new Error('Living Japan 桥接尚未就绪');
  if (activeInstances.has(bridge)) {
    const existing = activeInstances.get(bridge);
    existing.show();
    return existing;
  }

  const hostWin = (typeof window !== 'undefined' && window.parent && window.parent !== window) ? window.parent : window;
  const hostDoc = hostWin.document;
  const cssHref = new URL('./workbench.css', import.meta.url).href;
  if (!hostDoc.querySelector('link[data-lj-workbench-css]')) {
    const link = hostDoc.createElement('link');
    link.rel = 'stylesheet';
    link.href = cssHref;
    link.dataset.ljWorkbenchCss = 'true';
    hostDoc.head.append(link);
  }

  const boardMapId = bridge.board?.mapId || bridge.board?.id || 'japan';
  const knownBoards = BOARD_DEFINITIONS.map(b => b.id);
  const typeLabels = [...new Set(PLACE_EDIT_TYPES.map(t => t.label || t.name).filter(Boolean))];

  const sourcePicker = createWorkbenchSourcePicker({
    baseUrl: bridge.baseUrl,
    fetcher: bridge.fetcher,
    baseline: bridge.baseline,
    sharedMaterialTransportFor: bridge.sharedMaterialTransportFor || (name => ({
      read: async () => {
        const r = await (bridge.fetcher || fetch)(`/user/files/${name}`, { cache: 'no-store' });
        return r.ok ? r.json() : null;
      },
    })),
    localWorks: bridge.localWorks,
    sharedMaterials: bridge.sharedMaterials,
    workshop: bridge.workshop,
    store: bridge.store,
  });

  // --- Workbench State ---
  const state = {
    theme: 'day',
    sliceRawConds: new Map(), // ex.id -> transient raw condition string (never serialized onto ex!)
    fullscreen: false,
    winOffset: { x: 0, y: 0 },
    activeSector: 'ai', // 'ai' | 'picker' | 'map' | 'materials'
    aiSubMode: 'survey', // 'survey' | 'workspace'
    jumpedFromAiGuide: false,
    livePreview: false,
    dirty: false,

    projects: new Map(), // key -> { key, persistedInWorkshop, draft }
    activeKey: null,

    // Survey & Worldbook state
    surveyCustomText: '',
    surveyScaleLabel: '中型舞台（10～35 处点位与条件切片）',
    mountCharWorldbook: true,
    charWorldbookName: '',
    charBlueEntries: [],
    charSkippedEntriesCount: 0,
    availableWorldbooks: [],
    mountWorkshopWorldbook: true,
    workshopWorldbookName: '',
    workshopSummaryEntries: [],
    blueListExpanded: false,

    // Online Copilot, Checklist & Summary Approval state
    connectionProfiles: [],
    selectedProfileId: '__active__',
    includeChannelPreset: false,
    enableWebSearch: true,
    aiBusy: false,
    aiBusyLabel: '',
    aiAbortController: null,
    aiStreamingPreview: '',
    worldNotes: '自然中文白描空间格局、材质细节、照明与动线，禁写空洞抒情套话与人物台词。',
    targetNodeForAi: null,
    evalSummary: '',
    evalPackSuggestions: [],
    checklist: [],
    batchSize: 2,
    checklistPasteOpen: false,
    checklistPasteRaw: '',
    aiChatHistory: [],
    aiChatInput: '',
    summaryApprovalOpen: false,
    summaryDraftBook: '',
    summaryDraftTitle: '',
    summaryDraftBody: '',
    manualPasteOpen: false,
    showRawStagingSource: false,
    rawPasteText: '',
    compileWarnings: [],
    stagingItems: [],
    assembledPromptPreview: '',

    // Picker state
    pickerCategory: 'official-mat',
    pickerPacks: [],
    pickerSelectedPackId: '',
    pickerEntries: [],
    pickerSearch: '',
    pickerPreviewEntry: null,
    pickedMap: new Map(), // entry.id -> entry

    // Map & Canvas state
    treeQuery: '',
    selectedContainerId: null,
    selectedNodeId: null,
    canvasTool: 'select', // 'select' | 'quickpin'
    splitFormOpen: true,
    formExpanded: false,
    editingSliceId: null,
    pendingPinPos: null,

    // Materials state
    matChannel: 'ALL',
    matSearch: '',
    selectedMaterialId: null,
  };

  function resolveTheme() {
    const pref = readThemePreference(bridge.store?.read?.());
    if (pref === 'night') return 'night';
    if (pref === 'day') return 'day';
    return hostWin.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'night' : 'day';
  }
  state.theme = resolveTheme();

  function draftKeyOf(authorId, workId) {
    return JSON.stringify([authorId, workId]);
  }

  async function loadInitialProjects() {
    state.projects.clear();
    if (bridge.workshop?.load) {
      const list = await bridge.workshop.load().catch(() => []);
      for (const row of list) {
        try {
          const file = await bridge.workshop.read(row.key);
          file.packKind ||= 'board-addon';
          file.places ||= [];
          file.withdrawnPlaceIds ||= [];
          file.credits ||= [];
          file.workbenchMaterials ||= [];
          file.workbenchChecklist ||= [];
          state.projects.set(row.key, {
            key: row.key,
            persistedInWorkshop: true,
            preview: Boolean(row.preview),
            draft: file,
          });
        } catch {}
      }
    }
    if (state.projects.size > 0) {
      const first = [...state.projects.values()][0];
      state.activeKey = first.key;
      state.aiSubMode = 'workspace';
      state.activeSector = first.draft.places.length ? 'map' : 'ai';
      state.livePreview = Boolean(first.preview);
      syncSelectionForDraft(first.draft);
      await syncCopilotStateFromDraft(first.draft);
    } else {
      createUnsavedWizardProject();
      await syncCopilotStateFromDraft(currentDraft());
    }
  }

  function createUnsavedWizardProject() {
    const suffix = String(state.projects.size + 1).padStart(2, '0');
    const draft = createBlankDraft({
      mapId: boardMapId,
      authorId: 'author',
      workId: `stage-${suffix}`,
      title: '《新建舞台作品》',
      packKind: 'board-addon',
      version: 1,
    });
    const key = draftKeyOf(draft.authorId, draft.workId);
    state.projects.set(key, { key, persistedInWorkshop: false, preview: false, draft });
    state.activeKey = key;
    state.activeSector = 'ai';
    state.aiSubMode = 'survey';
    state.selectedContainerId = null;
    state.selectedNodeId = null;
    state.selectedMaterialId = null;
    state.checklist = [];
    state.evalSummary = '';
    state.evalPackSuggestions = [];
    state.aiChatHistory = [];
    state.summaryApprovalOpen = false;
    state.workshopWorldbookName = defaultWorkshopWorldbookName(draft.title);
    state.workshopSummaryEntries = [];
  }

  function currentRecord() {
    return state.projects.get(state.activeKey) || [...state.projects.values()][0] || null;
  }
  function currentDraft() {
    return currentRecord()?.draft || null;
  }

  function syncSelectionForDraft(draft) {
    if (!draft) return;
    const firstContainer = draft.places.find(p => p.hasSubMap) || draft.places[0] || null;
    if (!draft.places.some(p => p.id === state.selectedContainerId)) {
      state.selectedContainerId = firstContainer?.id || null;
    }
    if (!draft.places.some(p => p.id === state.selectedNodeId)) {
      state.selectedNodeId = draft.places[0]?.id || null;
    }
    if (!(draft.workbenchMaterials || []).some(m => m.id === state.selectedMaterialId)) {
      state.selectedMaterialId = draft.workbenchMaterials?.[0]?.id || null;
    }
  }

  function resolveHostContext() {
    return bridge.context || hostWin.SillyTavern?.getContext?.() || null;
  }

  function refreshConnectionProfiles() {
    const ctx = resolveHostContext();
    const liveSettings = bridge.store?.read?.()?.livingJapanSettings || null;
    const { profiles, defaultProfileId } = listCopilotConnectionProfiles(ctx, liveSettings);
    state.connectionProfiles = profiles;
    if (!profiles.some(p => p.id === state.selectedProfileId)) {
      state.selectedProfileId = defaultProfileId || profiles[0]?.id || '__active__';
    }
    const active = profiles.find(p => p.id === '__active__');
    if (active?.webSearchEnabled) {
      state.enableWebSearch = true;
    }
  }

  async function refreshCharacterWorldbook(explicitBookName = undefined) {
    const ctx = resolveHostContext();
    const wf = bridge.fetcher || hostWin.fetch?.bind(hostWin) || globalThis.fetch;
    state.availableWorldbooks = await loadAvailableWorldbooks({ context: ctx, fetcher: wf });

    const targetBook = explicitBookName !== undefined
      ? String(explicitBookName || '').trim()
      : (state.charWorldbookName || resolveActiveCharacterWorldbookName(ctx));

    if (!targetBook) {
      state.charWorldbookName = '';
      state.charBlueEntries = [];
      state.charSkippedEntriesCount = 0;
      return;
    }
    const prevChecked = new Map(state.charBlueEntries.map(e => [String(e.uid), Boolean(e.checked)]));
    const loaded = await readWorldbookConstantEntries({
      bookName: targetBook,
      context: ctx,
      fetcher: wf,
      previousCheckedMap: prevChecked,
    });
    state.charWorldbookName = loaded.bookName;
    state.charBlueEntries = loaded.entries;
    state.charSkippedEntriesCount = loaded.skippedCount;
  }

  async function refreshWorkshopSummaryWorldbook(explicitBookName = undefined) {
    const ctx = resolveHostContext();
    const wf = bridge.fetcher || hostWin.fetch?.bind(hostWin) || globalThis.fetch;
    const draft = currentDraft();
    const targetBook = String(
      explicitBookName !== undefined
        ? explicitBookName
        : (state.workshopWorldbookName || defaultWorkshopWorldbookName(draft?.title)),
    ).trim();
    state.workshopWorldbookName = targetBook;
    if (!targetBook) {
      state.workshopSummaryEntries = [];
      return;
    }
    const prevChecked = new Map(state.workshopSummaryEntries.map(e => [String(e.uid), Boolean(e.checked)]));
    const loaded = await readWorldbookConstantEntries({
      bookName: targetBook,
      context: ctx,
      fetcher: wf,
      previousCheckedMap: prevChecked,
    });
    state.workshopSummaryEntries = loaded.entries;
  }

  function persistCopilotFieldsOntoDraft(draft) {
    if (!draft) return;
    const validChecklist = (state.checklist || [])
      .filter(r => r && cleanLabelField(r.name))
      .map((r, idx) => ({
        id: cleanLabelField(r.id) || `chk_${idx + 1}`,
        done: Boolean(r.done),
        kind: ['PLACE', 'SLICE', 'MAT'].includes(r.kind) ? r.kind : 'PLACE',
        name: cleanLabelField(r.name),
        parent: String(r.parent || '').trim(),
        brief: String(r.brief || '').trim(),
      }));
    if (validChecklist.length) draft.workbenchChecklist = validChecklist;
    else delete draft.workbenchChecklist;

    draft.workbenchCopilot = {
      worldNotes: String(state.worldNotes || ''),
      surveyCustomText: String(state.surveyCustomText || ''),
      scaleLabel: String(state.surveyScaleLabel || ''),
      mountCharWorldbook: Boolean(state.mountCharWorldbook),
      mountWorkshopWorldbook: Boolean(state.mountWorkshopWorldbook),
      workshopWorldbookName: String(state.workshopWorldbookName || ''),
      batchSize: Math.max(1, Math.min(3, Math.floor(Number(state.batchSize) || 2))),
      evalSummary: String(state.evalSummary || ''),
      evalPackSuggestions: (state.evalPackSuggestions || [])
        .filter(s => s && ['official-mat', 'region-poi', 'author-work', 'personal-save'].includes(s.category))
        .map(s => ({
          category: s.category,
          packId: String(s.packId || ''),
          label: String(s.label || ''),
          reason: String(s.reason || ''),
        })),
    };
  }

  async function syncCopilotStateFromDraft(draft) {
    if (!draft) return;
    const cfg = draft.workbenchCopilot || {};
    state.checklist = Array.isArray(draft.workbenchChecklist)
      ? structuredClone(draft.workbenchChecklist)
      : [];
    if (typeof cfg.worldNotes === 'string' && cfg.worldNotes) state.worldNotes = cfg.worldNotes;
    state.surveyCustomText = String(cfg.surveyCustomText || '');
    state.surveyScaleLabel = String(cfg.scaleLabel || '中型舞台（10～35 处点位与条件切片）');
    state.mountCharWorldbook = cfg.mountCharWorldbook !== false;
    state.mountWorkshopWorldbook = cfg.mountWorkshopWorldbook !== false;
    state.workshopWorldbookName = String(cfg.workshopWorldbookName || defaultWorkshopWorldbookName(draft.title));
    state.batchSize = Math.max(1, Math.min(3, Math.floor(Number(cfg.batchSize) || 2)));
    state.evalSummary = String(cfg.evalSummary || '');
    state.evalPackSuggestions = Array.isArray(cfg.evalPackSuggestions) ? structuredClone(cfg.evalPackSuggestions) : [];
    state.summaryApprovalOpen = false;
    await refreshWorkshopSummaryWorldbook(state.workshopWorldbookName);
  }

  async function loadCharacterBlueWorldbook() {
    refreshConnectionProfiles();
    await Promise.all([
      refreshCharacterWorldbook(),
      refreshWorkshopSummaryWorldbook(),
    ]);
  }

  // --- Build Root Shell DOM ---
  const shell = hostDoc.createElement('section');
  shell.className = 'wb-host-shell';
  shell.dataset.ljWorkbench = 'true';
  shell.dataset.theme = state.theme;
  shell.setAttribute('aria-label', 'Living Japan 独立作者制作台');

  shell.innerHTML = `
    <header class="wb-topbar" data-wb-drag-bar>
      <div class="wb-topbar-left">
        <div class="wb-brand" title="Living Japan 独立作者制作台">${SVG_ICONS.layers}<span>工作台</span></div>
        <select class="wb-project-select" data-wb-el="projectSelect" aria-label="切换当前作品工程"></select>
        <button type="button" class="wb-btn" data-wb-act="new-project" title="新建作品并打开零消耗开局参谋问卷">＋新建</button>
        <button type="button" class="wb-btn" data-wb-act="import-work-file" title="打开已有作品 JSON 或 ZIP 进工作台继续迭代">导入</button>
        <button type="button" class="wb-btn" data-wb-el="saveBtn" data-wb-act="save-project">保存</button>
      </div>

      <div class="wb-nav-tabs" role="tablist" aria-label="制作台四大板块">
        <button type="button" role="tab" id="wbTabAi" class="wb-nav-tab" data-wb-tab="ai" aria-selected="true">
          ${SVG_ICONS.spark}<span>AI 参谋</span><span class="wb-badge wb-badge-warn" data-wb-el="pillAi">问卷</span>
        </button>
        <button type="button" role="tab" id="wbTabPicker" class="wb-nav-tab" data-wb-tab="picker" aria-selected="false">
          ${SVG_ICONS.box}<span>挑拣目录</span><span class="wb-badge" data-wb-el="pillPicker">0</span>
        </button>
        <button type="button" role="tab" id="wbTabMap" class="wb-nav-tab" data-wb-tab="map" aria-selected="false">
          ${SVG_ICONS.map}<span>画布空间</span><span class="wb-badge" data-wb-el="pillPlaces">0</span>
        </button>
        <button type="button" role="tab" id="wbTabMaterials" class="wb-nav-tab" data-wb-tab="materials" aria-selected="false">
          ${SVG_ICONS.doc}<span>通用词条</span><span class="wb-badge" data-wb-el="pillMats">0</span>
        </button>
      </div>

      <div class="wb-topbar-right">
        <label class="wb-btn" style="cursor:pointer;" title="将当前工程草稿实时投射到旁边主地图查看，绝不污染正式聊天">
          <input type="checkbox" data-wb-el="chkLivePreview" style="width:15px;height:15px;margin:0;" />
          <span>主图预览</span>
        </label>
        <button type="button" class="wb-btn wb-btn-pack" data-wb-act="open-export">打包作品</button>
        <button type="button" class="wb-btn" data-wb-el="themeBtn" data-wb-act="toggle-theme" title="切换日间和纸与夜间深海配色">日/夜</button>
        <button type="button" class="wb-btn" data-wb-el="fullscreenBtn" data-wb-act="toggle-fullscreen" title="切换铺满全屏或还原同屏看主地图">全屏</button>
        <button type="button" class="wb-btn" data-wb-act="close-workbench" aria-label="关闭工作台" title="关闭独立作者制作台">✕</button>
      </div>
    </header>

    <div class="wb-return-bar" data-wb-el="returnBar" hidden>
      <button type="button" class="wb-return-btn" data-wb-el="btnReturnAi" data-wb-act="return-ai" hidden>◂ 勾选好了，带回 AI 参谋继续下一步</button>
      <button type="button" class="wb-return-btn" data-wb-el="btnReturnMap" data-wb-act="return-map">◂ 返回画布空间</button>
      <span class="wb-help" data-wb-el="returnNote" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"></span>
      <span class="wb-help" style="font-weight:700;flex:none;">按 Esc 可返回</span>
    </div>

    <div class="wb-viewport">
      <!-- 板块一：AI 参谋 -->
      <section role="tabpanel" aria-labelledby="wbTabAi" class="wb-sector" data-wb-panel="ai"></section>
      <!-- 板块二：挑拣目录 -->
      <section role="tabpanel" aria-labelledby="wbTabPicker" class="wb-sector" data-wb-panel="picker" hidden></section>
      <!-- 板块三：画布空间 -->
      <section role="tabpanel" aria-labelledby="wbTabMap" class="wb-sector" data-wb-panel="map" hidden></section>
      <!-- 板块四：通用词条 -->
      <section role="tabpanel" aria-labelledby="wbTabMaterials" class="wb-sector" data-wb-panel="materials" hidden></section>
    </div>

    <datalist id="wbV3TypeList">${typeLabels.map(t => `<option value="${esc(t)}"></option>`).join('')}</datalist>
    <div class="wb-toast" data-wb-el="toast" role="status" aria-live="polite" hidden></div>
  `;

  // Native <dialog> for 4-Gate Export Preflight & ZIP Download
  const exportDialog = hostDoc.createElement('dialog');
  exportDialog.dataset.ljWorkbenchDialog = 'export';
  exportDialog.dataset.theme = state.theme;
  exportDialog.setAttribute('aria-labelledby', 'wbExportDialogTitle');
  exportDialog.innerHTML = `
    <div style="padding:14px 18px;border-bottom:1px solid var(--wb-line);background:var(--wb-surface-alt);display:flex;align-items:center;justify-content:space-between;gap:10px;">
      <h1 id="wbExportDialogTitle" style="margin:0;font-size:17px;font-weight:700;">打包作品发行包（自动四关核验）</h1>
      <button type="button" class="wb-btn" data-wb-export="close">关闭 ✕</button>
    </div>
    <div class="wb-scroll" data-wb-export="body" style="padding:16px 18px;overflow-y:auto;display:flex;flex-direction:column;gap:12px;flex:1;min-height:0;"></div>
    <div style="padding:13px 18px;border-top:1px solid var(--wb-line);background:var(--wb-surface-alt);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">
      <span class="wb-help">生成标准 .zip 分件包（清单 JSON + 扁平英文名 WebP 子底图 + 来源致谢）</span>
      <button type="button" class="wb-btn wb-btn-pack" data-wb-export="download">立即打包下载作品文件 (.zip)</button>
    </div>
  `;

  hostDoc.body.append(shell, exportDialog);
  let cleanupMainMapPick = null;

  function askWorkbenchModal({ title, message = '', inputLabel = '', inputValue = '', inputPlaceholder = '', choices = [] }) {
    return new Promise(resolve => {
      const dlg = hostDoc.createElement('dialog');
      dlg.dataset.ljWorkbenchDialog = 'prompt';
      dlg.dataset.theme = state.theme;
      dlg.style.maxWidth = '460px';
      dlg.innerHTML = `
        <div style="padding:14px 18px;border-bottom:1px solid var(--wb-line);background:var(--wb-surface-alt);display:flex;align-items:center;justify-content:space-between;gap:10px;">
          <strong style="font-size:16px;">${esc(title)}</strong>
        </div>
        <div style="padding:16px 18px;display:flex;flex-direction:column;gap:12px;">
          ${message ? `<div style="font-size:14px;line-height:1.6;white-space:pre-wrap;">${esc(message)}</div>` : ''}
          ${inputLabel ? `
            <label style="display:flex;flex-direction:column;gap:5px;">
              <span class="wb-label" style="margin:0;">${esc(inputLabel)}</span>
              <input type="text" data-wb-modal-input value="${esc(inputValue)}" placeholder="${esc(inputPlaceholder)}" style="width:100%;" />
            </label>
          ` : ''}
        </div>
        <div style="padding:12px 18px;border-top:1px solid var(--wb-line);background:var(--wb-surface-alt);display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;">
          ${choices.map(c => `
            <button type="button" class="wb-btn ${c.primary ? 'wb-btn-primary' : c.danger ? 'wb-btn-danger' : ''}" data-wb-modal-choice="${esc(c.id)}">${esc(c.label)}</button>
          `).join('')}
        </div>
      `;
      let settled = false;
      const finish = id => {
        if (settled) return;
        settled = true;
        const val = dlg.querySelector('[data-wb-modal-input]')?.value ?? '';
        if (dlg.open) dlg.close();
        dlg.remove();
        resolve({ id, value: val });
      };
      dlg.addEventListener('cancel', e => { e.preventDefault(); finish('cancel'); });
      dlg.addEventListener('click', e => {
        const btn = e.target.closest('[data-wb-modal-choice]');
        if (btn) finish(btn.dataset.wbModalChoice);
      });
      dlg.querySelector('[data-wb-modal-input]')?.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const primary = choices.find(c => c.primary) || choices.at(-1);
          finish(primary ? primary.id : 'ok');
        }
      });
      hostDoc.body.append(dlg);
      dlg.showModal();
      dlg.querySelector('[data-wb-modal-input]')?.focus();
    });
  }

  const el = name => shell.querySelector(`[data-wb-el="${name}"]`);
  const panel = name => shell.querySelector(`[data-wb-panel="${name}"]`);

  function notify(msg, isError = false) {
    const node = el('toast');
    if (!node) return;
    node.textContent = msg;
    node.classList.toggle('is-error', Boolean(isError));
    node.hidden = false;
    clearTimeout(notify._t);
    notify._t = setTimeout(() => { node.hidden = true; }, isError ? 5200 : 3200);
  }

  function markDirty() {
    state.dirty = true;
    persistCopilotFieldsOntoDraft(currentDraft());
    syncSaveBeacon();
    if (state.livePreview) void syncLivePreview();
  }

  function syncSaveBeacon() {
    const btn = el('saveBtn');
    if (!btn || btn.dataset.wbOrigHtml !== undefined) return;
    btn.classList.toggle('is-dirty-beacon', state.dirty);
    btn.textContent = state.dirty ? '● 保存' : '保存';
  }

  async function syncLivePreview() {
    const draft = currentDraft();
    if (!draft || !bridge.activateDraftPreviews) return;
    try {
      if (state.livePreview && draft.packKind !== 'standalone-board') {
        await bridge.activateDraftPreviews([buildPreviewSafeDraft(draft)]);
      } else {
        await bridge.clearDraftPreviews?.();
      }
    } catch (err) {
      notify(`实时预览同步提醒：${err.message || err}`, true);
    }
  }

  async function saveCurrentProject(triggerBtn = null) {
    const rec = currentRecord();
    if (!rec) return false;
    const draft = rec.draft;
    const nextAuthor = sanitizeAsciiSlug(draft.authorId, 'author');
    const nextWork = sanitizeAsciiSlug(draft.workId, 'stage');
    migrateDraftNamespace(draft, nextAuthor, nextWork);
    draft.authorId = nextAuthor;
    draft.workId = nextWork;
    draft.title = String(draft.title || '').trim() || '《未命名作品》';
    draft.version = Math.max(1, Math.floor(Number(draft.version) || 1));
    draft.mapId = boardMapId;
    draft.targetBoardId = boardMapId;
    persistCopilotFieldsOntoDraft(draft);

    const newKey = draftKeyOf(draft.authorId, draft.workId);
    if (bridge.workshop) {
      try {
        const existingList = bridge.workshop.list();
        if (!existingList.some(r => r.key === newKey)) {
          await bridge.workshop.create({
            authorId: draft.authorId,
            workId: draft.workId,
            title: draft.title,
            version: draft.version,
          });
        }
        if (rec.persistedInWorkshop && rec.key !== newKey) {
          await bridge.workshop.setPreview?.(rec.key, false).catch(() => {});
        }
        rec.persistedInWorkshop = true;
        const cleanSnapshot = sanitizeDraftForSchema(draft);
        await bridge.workshop.update(newKey, file => {
          for (const k of Object.keys(file)) {
            if (!(k in cleanSnapshot)) delete file[k];
          }
          Object.assign(file, cleanSnapshot);
        }, { refresh: false });
        if (state.livePreview && draft.packKind !== 'standalone-board') {
          await bridge.workshop.setPreview(newKey, true).catch(() => {});
        }
      } catch (err) {
        notify(`保存未完成：${err.message || err}`, true);
        return false;
      }
    }

    if (newKey !== rec.key) {
      state.projects.delete(rec.key);
      rec.key = newKey;
      state.projects.set(newKey, rec);
      state.activeKey = newKey;
    }
    state.dirty = false;
    syncSaveBeacon();
    if (state.livePreview) await syncLivePreview();
    if (triggerBtn) flashFeedback(triggerBtn, '✓ 已保存', 900, syncSaveBeacon);
    renderChrome();
    return true;
  }

  // ===========================================================================
  // Render Top Chrome & Return Bar
  // ===========================================================================
  function renderChrome() {
    shell.dataset.theme = state.theme;
    exportDialog.dataset.theme = state.theme;
    shell.classList.toggle('is-fullscreen', state.fullscreen);
    shell.style.transform = (!state.fullscreen && (state.winOffset.x || state.winOffset.y))
      ? `translate(${state.winOffset.x}px, ${state.winOffset.y}px)`
      : '';

    const draft = currentDraft();
    const sel = el('projectSelect');
    sel.innerHTML = [...state.projects.values()].map(item => {
      const tag = item.draft.packKind === 'standalone-board' ? '独立板块' : '补充包';
      return `<option value="${esc(item.key)}" ${item.key === state.activeKey ? 'selected' : ''}>${esc(item.draft.title)} [${tag}]</option>`;
    }).join('');

    el('pillAi').textContent = state.aiSubMode === 'survey' ? '问卷' : `${state.stagingItems.length}`;
    el('pillPicker').textContent = `${state.pickedMap.size}`;
    el('pillPlaces').textContent = `${draft?.places?.length || 0}`;
    el('pillMats').textContent = `${draft?.workbenchMaterials?.length || 0}`;
    const isStandaloneDraft = draft?.packKind === 'standalone-board';
    const chkPrev = el('chkLivePreview');
    chkPrev.disabled = Boolean(isStandaloneDraft);
    chkPrev.checked = !isStandaloneDraft && Boolean(state.livePreview);
    if (chkPrev.parentElement) {
      chkPrev.parentElement.title = isStandaloneDraft
        ? '独立板块与当前主地图底板完全隔离，请打包后载入切换查看'
        : '将当前工程草稿实时投射到旁边主地图查看，绝不污染正式聊天';
    }
    el('fullscreenBtn').textContent = state.fullscreen ? '还原' : '全屏';
    el('themeBtn').textContent = state.theme === 'day' ? '日间' : '夜间';
    syncSaveBeacon();

    for (const tabBtn of shell.querySelectorAll('[data-wb-tab]')) {
      const isSelected = tabBtn.dataset.wbTab === state.activeSector;
      tabBtn.setAttribute('aria-selected', String(isSelected));
    }
    for (const secPanel of shell.querySelectorAll('[data-wb-panel]')) {
      secPanel.hidden = secPanel.dataset.wbPanel !== state.activeSector;
    }

    const retBar = el('returnBar');
    const btnAi = el('btnReturnAi');
    const note = el('returnNote');
    if (state.activeSector === 'picker') {
      retBar.hidden = false;
      btnAi.hidden = !state.jumpedFromAiGuide;
      note.textContent = state.jumpedFromAiGuide
        ? `已按参谋指路定位目录：点中列标题查阅本机原文，勾选后可带回 AI 参谋或直接拷入工程`
        : `当前位于挑拣目录（已勾选 ${state.pickedMap.size} 条）· 勾选后拷入即生成独立副本并登记来源致谢`;
    } else if (state.activeSector === 'materials') {
      retBar.hidden = false;
      btnAi.hidden = true;
      note.textContent = `当前位于本包通用词条（共 ${draft?.workbenchMaterials?.length || 0} 篇）· 修改仅在当前作品包内独立生效`;
    } else if (state.activeSector === 'map' && state.formExpanded) {
      retBar.hidden = false;
      btnAi.hidden = true;
      note.textContent = `当前处于单点宽屏写稿模式 · 点击左侧按钮恢复左画布右属性同屏`;
    } else {
      retBar.hidden = true;
    }
  }

  function renderActiveSector() {
    renderChrome();
    if (state.activeSector === 'ai') renderAiPanel();
    else if (state.activeSector === 'picker') void renderPickerPanel();
    else if (state.activeSector === 'map') renderMapPanel();
    else if (state.activeSector === 'materials') renderMaterialsPanel();
  }

  // ===========================================================================
  // Sector 1: ✦ AI 参谋 (0-Token Survey + Online Same-Channel Copilot + Stateless Checklist + Human-Approved Worldbook + === ITEM === Staging)
  // ===========================================================================
  async function listAllPackTitlesOnly() {
    const categories = ['official-mat', 'region-poi', 'author-work', 'personal-save'];
    const packs = [];
    for (const cat of categories) {
      try {
        const list = await sourcePicker.listPacks(cat);
        for (const p of list || []) {
          packs.push({
            category: cat,
            id: p.id,
            title: p.title || p.id,
            badge: p.badge || '',
          });
        }
      } catch {}
    }
    return packs;
  }

  async function runCopilotJob(labelText, runner) {
    if (state.aiBusy) {
      notify('当前已有参谋请求正在进行，请等待完成或点击「停止请求」', true);
      return null;
    }
    const controller = new AbortController();
    state.aiBusy = true;
    state.aiBusyLabel = labelText;
    state.aiAbortController = controller;
    state.aiStreamingPreview = '';
    renderActiveSector();
    try {
      return await runner(controller.signal);
    } finally {
      state.aiBusy = false;
      state.aiBusyLabel = '';
      state.aiAbortController = null;
      state.aiStreamingPreview = '';
      renderActiveSector();
    }
  }

  function updateLiveStreamDom(text) {
    state.aiStreamingPreview = text;
    shell.querySelectorAll('[data-ai-el="streamPreview"]').forEach(node => {
      node.textContent = text ? text.slice(-420) : '等待模型返回内容…';
    });
  }

  function stopActiveCopilotJob() {
    if (state.aiAbortController) {
      state.aiAbortController.abort();
      notify('已停止当前后台请求（已生成的完整纯文本块仍予以保留）');
    }
  }

  function invokeCopilotChannel({ messages, maxTokens = 2800, onStream = null, signal = null }) {
    return sendIndependentCopilotRequest({
      context: resolveHostContext(),
      settings: bridge.store?.read?.()?.livingJapanSettings || null,
      customSender: bridge.copilotSendRequest || null,
      profileId: state.selectedProfileId,
      messages,
      maxTokens,
      includePreset: state.includeChannelPreset,
      stream: true,
      enableWebSearch: state.enableWebSearch,
      signal,
      onStream,
    });
  }

  function renderAiPanel() {
    const host = panel('ai');
    const draft = currentDraft();
    if (!draft) return;

    refreshConnectionProfiles();
    const budget = computeCopilotTokenBudget({
      mountCharWorldbook: state.mountCharWorldbook,
      charBlueEntries: state.charBlueEntries,
      mountWorkshopWorldbook: state.mountWorkshopWorldbook,
      workshopSummaryEntries: state.workshopSummaryEntries,
      worldNotes: state.worldNotes,
      draftPlacesCount: draft.places.length,
      pickedTitlesCount: state.pickedMap.size,
    });

    if (state.aiSubMode === 'survey') {
      const customLocked = state.surveyCustomText.trim().length > 0;
      const checkedBlueCount = state.charBlueEntries.filter(e => e.checked !== false).length;
      const activeProfile = state.connectionProfiles.find(p => p.id === state.selectedProfileId) || state.connectionProfiles[0];

      withPreservedScrollAndFocus(host, () => {
        host.innerHTML = `
          <div class="wb-survey-scroll wb-scroll">
            <div class="wb-survey-inner">
              <div class="wb-card" style="border-left:4px solid var(--wb-accent);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;">
                <div>
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <span class="wb-badge wb-badge-ok">填表阶段不发请求 · 0 Token 消耗</span>
                    <strong style="font-size:17px;">新建作品开局参谋问卷（三步定方向）</strong>
                  </div>
                  <div class="wb-help" style="margin-top:4px;">未填自定义补充时可直接看本地静态建议秒建工程壳；也可点右下按钮走当前酒馆连接独立评估并排好「待写目标清单」（绝不往主聊天楼层发消息）。</div>
                </div>
                <button type="button" class="wb-btn" data-ai-act="skip-survey">跳过问卷，直接进共创台 ▸</button>
              </div>

              <div class="wb-card">
                <div class="wb-card-title">1. 作品名称与标识（保存与打包时使用）</div>
                <div class="wb-q-grid-3">
                  <label>
                    <span class="wb-label">作品中文标题</span>
                    <input type="text" data-ai-inp="title" value="${esc(draft.title)}" style="width:100%;font-weight:700;" />
                  </label>
                  <label>
                    <span class="wb-label">作者英文标识 (authorId)</span>
                    <input type="text" data-ai-inp="authorId" value="${esc(draft.authorId)}" placeholder="例：aki" style="width:100%;" />
                  </label>
                  <label>
                    <span class="wb-label">作品英文标识 (workId)</span>
                    <input type="text" data-ai-inp="workId" value="${esc(draft.workId)}" placeholder="例：hakone-villa" style="width:100%;" />
                  </label>
                </div>
              </div>

              <div class="wb-card">
                <div class="wb-card-title">2. 想做什么题材、规模与包形态？（可多选，也可在下方自填想法）</div>
                <div class="wb-q-grid-2">
                  <label class="wb-q-opt">
                    <input type="checkbox" class="wb-q-theme" value="现实街区扩充与原作巡礼" checked />
                    <div>
                      <div style="font-weight:700;font-size:14px;">现实街区扩充 / 原作舞台巡礼</div>
                      <div class="wb-help">在现有城市街区增补专属店铺、排练室、住宅与时段条件词条</div>
                    </div>
                  </label>
                  <label class="wb-q-opt">
                    <input type="checkbox" class="wb-q-theme" value="大型多层建筑庄园与室内基地" checked />
                    <div>
                      <div style="font-weight:700;font-size:14px;">大型多层建筑 / 庄园 / 室内基地</div>
                      <div class="wb-help">包含地上地下多层平面底图与细分房间（0~1 比例坐标零偏移）</div>
                    </div>
                  </label>
                  <label class="wb-q-opt">
                    <input type="checkbox" class="wb-q-theme" value="特定历史年代舞台" />
                    <div>
                      <div style="font-weight:700;font-size:14px;">特定历史年代舞台（如昭和 / 明治）</div>
                      <div class="wb-help">需要与现代四万家连锁便利店及现代设施物理隔离</div>
                    </div>
                  </label>
                  <label class="wb-q-opt">
                    <input type="checkbox" class="wb-q-theme" value="特殊法则或封闭异空间" />
                    <div>
                      <div style="font-weight:700;font-size:14px;">怪谈暗夜 / 封闭规则 / 独立世界</div>
                      <div class="wb-help">带有特殊天气、停电断网规则或独立运作的封闭舞台</div>
                    </div>
                  </label>
                </div>

                <div style="margin-top:12px;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
                    <span class="wb-label" style="margin:0;">自填具体设定补充（选填；一旦填入自定义文字，内置静态建议自动置灰锁死）：</span>
                    <span class="wb-badge wb-badge-warn" data-ai-el="customLockBadge" ${customLocked ? '' : 'hidden'}>已填自定内容 · 需走 AI 评估</span>
                  </div>
                  <input type="text" data-ai-inp="surveyCustom" value="${esc(state.surveyCustomText)}" placeholder="例：在箱根山林做一座地上度假别邸、地下二层是环形设施层的双层舞台…" style="width:100%;" />
                </div>

                <div class="wb-q-grid-3" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--wb-line);">
                  <label class="wb-q-opt">
                    <input type="radio" name="wbSurveyPackKind" value="auto" checked />
                    <div>
                      <div style="font-weight:700;font-size:14px;">按题材自动推荐</div>
                      <div class="wb-help">年代或封闭舞台推荐独立块，现代扩充推荐补充包</div>
                    </div>
                  </label>
                  <label class="wb-q-opt">
                    <input type="radio" name="wbSurveyPackKind" value="board-addon" ${draft.packKind === 'board-addon' ? 'checked' : ''} />
                    <div>
                      <div style="font-weight:700;font-size:14px;">地区补充包</div>
                      <div class="wb-help">挂靠母板块地图，支持同店冲突明面三选一</div>
                    </div>
                  </label>
                  <label class="wb-q-opt">
                    <input type="radio" name="wbSurveyPackKind" value="standalone-board" ${draft.packKind === 'standalone-board' ? 'checked' : ''} />
                    <div>
                      <div style="font-weight:700;font-size:14px;">独立地区块</div>
                      <div class="wb-help">自成一界硬隔离，绝不混入现代官方四万店铺</div>
                    </div>
                  </label>
                </div>

                <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--wb-line);display:flex;flex-wrap:wrap;align-items:center;gap:14px;">
                  <span class="wb-label" style="margin:0;">预估体量规模：</span>
                  ${[
                    '轻量小包（3～10 处点位）',
                    '中型舞台（10～35 处点位与条件切片）',
                    '大型企划（40 处以上分批洁净制作）',
                  ].map(lbl => `
                    <label style="display:inline-flex;align-items:center;gap:6px;font-size:13.5px;cursor:pointer;">
                      <input type="radio" name="wbSurveyScale" value="${esc(lbl)}" ${state.surveyScaleLabel === lbl ? 'checked' : ''} />
                      <span>${esc(lbl)}</span>
                    </label>
                  `).join('')}
                </div>
              </div>

              <div class="wb-card">
                <div class="wb-card-title">3. 世界观与角色卡蓝色常驻底座（同通道后台直连 · 不污染主聊天楼层）</div>
                <div style="padding:10px 12px;border-radius:6px;border:1px solid var(--wb-line);background:var(--wb-surface-alt);display:flex;flex-direction:column;gap:9px;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                    <label style="display:inline-flex;align-items:center;gap:8px;font-weight:700;font-size:14px;cursor:pointer;">
                      <input type="checkbox" data-ai-chk="mountCharWorldbook" ${state.mountCharWorldbook ? 'checked' : ''} />
                      <span>挂载角色卡蓝色常驻世界书</span>
                    </label>
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                      <select data-ai-sel="charWorldbookSelect" aria-label="选择要读取蓝灯常驻的世界书" style="min-width:190px;height:31px;min-height:31px;padding:0 8px;font-size:13px;">
                        <option value="">（不挂载 / 未绑定角色卡世界书）</option>
                        ${state.charWorldbookName && !state.availableWorldbooks.some(b => b.name === state.charWorldbookName)
                          ? `<option value="${esc(state.charWorldbookName)}" selected>《${esc(state.charWorldbookName)}》</option>`
                          : ''}
                        ${state.availableWorldbooks.map(b => `
                          <option value="${esc(b.name)}" ${b.name === state.charWorldbookName ? 'selected' : ''}>《${esc(b.displayName || b.name)}》</option>
                        `).join('')}
                      </select>
                      <button type="button" class="wb-btn" data-ai-act="refresh-worldbooks" title="重新读取角色卡与酒馆世界书列表">↻ 刷新</button>
                      <span class="wb-badge ${budget.overSweetSpot ? 'wb-badge-warn' : 'wb-badge-blue'}">
                        蓝灯已勾 ${checkedBlueCount}/${state.charBlueEntries.length} 条 · 跳过非常驻 ${state.charSkippedEntriesCount} 条 · 约 ${(budget.totalTokens / 10000).toFixed(1)} 万 Token${budget.overSweetSpot ? '（超5万提醒）' : ''}
                      </span>
                    </div>
                  </div>
                  <div class="wb-help">默认严格只勾选蓝色常驻有效项（自动跳过绿灯碎触发词与禁用旧稿）；也可取消勾选制作白板独立设定。</div>
                  ${state.charBlueEntries.length ? `
                    <div class="wb-blue-grid">
                      ${state.charBlueEntries.map(ent => `
                        <label class="wb-blue-item" title="${esc(ent.title)}">
                          <input type="checkbox" data-ai-blue-uid="${esc(ent.uid)}" ${ent.checked !== false ? 'checked' : ''} ${state.mountCharWorldbook ? '' : 'disabled'} />
                          <span>🔵 ${esc(ent.title)}</span>
                        </label>
                      `).join('')}
                    </div>
                  ` : `<div class="wb-help">${state.charWorldbookName ? '该世界书暂无开启的蓝色常驻条目，可在下方直接填写世界观备注。' : '当前未选角色卡世界书，可在右上拉框手动指定，或直接填写下方世界观备注。'}</div>`}
                </div>
                <div style="margin-top:10px;">
                  <span class="wb-label">世界观与文风底线备注（所有后台请求与提示词自动附带）：</span>
                  <input type="text" data-ai-inp="worldNotes" value="${esc(state.worldNotes)}" style="width:100%;" />
                </div>
              </div>

              <div class="wb-card" data-ai-el="builtinResultBox" hidden style="border:1.5px solid var(--wb-ok);background:var(--wb-ok-soft);">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                  <strong style="font-size:15.5px;color:var(--wb-ok);">内置静态建壳建议（本地 0 Token 即时生成）</strong>
                  <button type="button" class="wb-btn wb-btn-primary" data-ai-act="apply-builtin-to-picker">按此建议建好工程壳并去挑拣目录 ➔</button>
                </div>
                <div data-ai-el="builtinResultBody" style="margin-top:8px;font-size:14px;line-height:1.7;"></div>
              </div>

              ${state.aiBusy ? `
                <div class="wb-card" style="border:1.5px solid var(--wb-copper);background:var(--wb-warn-soft);display:flex;align-items:center;justify-content:space-between;gap:10px;">
                  <div style="min-width:0;flex:1;">
                    <strong style="font-size:14px;color:var(--wb-copper);">✦ ${esc(state.aiBusyLabel || '正在后台评估…')}</strong>
                    <div class="wb-help" data-ai-el="streamPreview" style="margin-top:4px;max-height:72px;overflow:hidden;white-space:pre-wrap;">${esc(state.aiStreamingPreview ? state.aiStreamingPreview.slice(-420) : '等待模型返回内容…')}</div>
                  </div>
                  <button type="button" class="wb-btn wb-btn-danger" data-ai-act="stop-ai" style="flex:none;">■ 停止请求</button>
                </div>
              ` : ''}

              <div class="wb-card" style="background:var(--wb-surface-alt);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;">
                <div style="display:flex;flex-direction:column;gap:4px;">
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <strong style="font-size:14px;">当前后台通道：</strong>
                    <select data-ai-sel="profileSelect" aria-label="选择酒馆连接配置" style="min-width:220px;height:31px;min-height:31px;padding:0 8px;font-size:13px;">
                      ${state.connectionProfiles.map(p => `
                        <option value="${esc(p.id)}" ${p.id === state.selectedProfileId ? 'selected' : ''}>${p.searchHint ? '🌐 ' : ''}${esc(p.name)}</option>
                      `).join('')}
                    </select>
                    <label style="display:inline-flex;align-items:center;gap:5px;font-size:13px;cursor:pointer;">
                      <input type="checkbox" data-ai-chk="enableWebSearch" ${state.enableWebSearch ? 'checked' : ''} />
                      <span>启用联网搜索 (Search·推荐)</span>
                    </label>
                  </div>
                  <div class="wb-help">AI 仅读取本机资料目录标题（0 字底表正文），评估后自动定制目录跳转按钮与「待写目标清单」${activeProfile?.searchHint ? ' · 已识别联网通道' : ' · 建议选用带联网搜索的模型核实街景细节'}。</div>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:8px;">
                  <button type="button" class="wb-btn" data-ai-el="btnBuiltinAdvice" data-ai-act="run-builtin-advice" ${customLocked || state.aiBusy ? 'disabled' : ''} title="${customLocked ? '已填写自定义设定补充，请使用右侧 AI 参谋评估或进入共创台' : ''}">仅看内置文字建议（0 Token）</button>
                  <button type="button" class="wb-btn wb-btn-primary" data-ai-act="run-ai-survey-eval" ${state.aiBusy ? 'disabled' : ''}>✦ 让 AI 参谋评估并排目标清单 ➔</button>
                </div>
              </div>
            </div>
          </div>
        `;
      });
      bindAiSurveyEvents(host);
      return;
    }

    // Sub-mode B: Three-Column AI Copilot Studio (Connection + Blue Lore | Guide + Stateless Checklist + Independent Chat & Summary Review | Editable Staging Bench)
    const pickedEntries = [...state.pickedMap.values()];
    const targetNode = draft.places.find(p => p.id === state.targetNodeForAi) || null;
    const checkedBlueCount = state.charBlueEntries.filter(e => e.checked !== false).length;
    const checkedSummaryCount = state.workshopSummaryEntries.filter(e => e.checked !== false).length;
    const doneChecklistCount = state.checklist.filter(r => r.done).length;
    const pendingChecklistCount = state.checklist.length - doneChecklistCount;
    const nextBatchCount = Math.min(state.batchSize, Math.max(0, pendingChecklistCount));

    const guidePackRows = state.evalPackSuggestions.length
      ? state.evalPackSuggestions
      : [
          { category: 'official-mat', packId: '', label: '官方通用词条库 ▸ 天气与四季 / 场馆 / 节庆', reason: '点开查阅原文并勾选合用项' },
          { category: 'region-poi', packId: '', label: '已装地区资料包 ▸ 首都圈精修点位 / 未启用包 / 19板块', reason: '只读挑拣现成点位并换发正式号' },
          { category: 'personal-save', packId: '', label: '我的个人存档 ▸ 自建改写地点与个人词条', reason: '将日常个人积累迁入当前作品' },
        ];

    withPreservedScrollAndFocus(host, () => {
      host.innerHTML = `
        <div class="wb-ai-studio-grid">
          <!-- 左栏：同通道独立连接 + 角色卡蓝灯与工坊世界书 + 工程引用与离线复制出口 -->
          <aside class="wb-ai-col wb-scroll" style="background:var(--wb-surface-alt);padding:11px;gap:10px;overflow-y:auto;">
            <button type="button" class="wb-btn" data-ai-act="reopen-survey" style="width:100%;">重新打开开局问卷</button>

            <div class="wb-card" style="padding:11px;display:flex;flex-direction:column;gap:8px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                <strong style="font-size:14px;">同通道独立后台请求</strong>
                <button type="button" class="wb-btn" data-ai-act="refresh-worldbooks" style="min-height:26px;padding:0 7px;font-size:13px;" title="刷新酒馆连接配置与世界书">↻ 刷新</button>
              </div>
              <label>
                <span class="wb-help" style="display:block;font-weight:600;margin-bottom:3px;">连接配置（不占主聊天楼层）</span>
                <select data-ai-sel="profileSelect" style="width:100%;font-size:13px;">
                  ${state.connectionProfiles.map(p => `
                    <option value="${esc(p.id)}" ${p.id === state.selectedProfileId ? 'selected' : ''}>${p.searchHint ? '🌐 ' : ''}${esc(p.name)}</option>
                  `).join('')}
                </select>
              </label>
              <label style="display:flex;align-items:center;gap:6px;font-size:13px;cursor:pointer;">
                <input type="checkbox" data-ai-chk="enableWebSearch" ${state.enableWebSearch ? 'checked' : ''} />
                <span>启用联网搜索（建议挂 Search 预设查实景）</span>
              </label>
              <label style="display:flex;align-items:center;gap:6px;font-size:13px;cursor:pointer;">
                <input type="checkbox" data-ai-chk="includeChannelPreset" ${state.includeChannelPreset ? 'checked' : ''} />
                <span>附带当前通道采样预设参数</span>
              </label>
              ${state.aiBusy ? `
                <div style="padding:7px 9px;border-radius:5px;border:1px solid var(--wb-copper);background:var(--wb-warn-soft);display:flex;align-items:center;justify-content:space-between;gap:6px;">
                  <span style="font-size:13px;font-weight:700;color:var(--wb-copper);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(state.aiBusyLabel || '请求中…')}</span>
                  <button type="button" class="wb-btn wb-btn-danger" data-ai-act="stop-ai" style="min-height:26px;padding:0 8px;font-size:13px;">■ 停止</button>
                </div>
              ` : ''}
            </div>

            <div class="wb-card" style="padding:11px;display:flex;flex-direction:column;gap:8px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                <strong style="font-size:14px;">常驻世界观底座</strong>
                <span class="wb-badge ${budget.overSweetSpot ? 'wb-badge-warn' : 'wb-badge-ok'}" title="超过 5 万 Token 仅提醒，绝不硬锁拦截">
                  约 ${(budget.totalTokens / 10000).toFixed(1)} 万${budget.overSweetSpot ? ' · 超甜区提醒' : ' · 甜区'}
                </span>
              </div>

              <div style="padding:7px 9px;border-radius:5px;border:1px solid var(--wb-line);background:var(--wb-editor-bg);display:flex;flex-direction:column;gap:6px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                  <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:700;cursor:pointer;min-width:0;">
                    <input type="checkbox" data-ai-chk="mountCharWorldbook" ${state.mountCharWorldbook ? 'checked' : ''} />
                    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">🔵 角色卡蓝灯常驻（${checkedBlueCount}/${state.charBlueEntries.length}）</span>
                  </label>
                  ${state.charBlueEntries.length ? `
                    <button type="button" class="wb-btn" data-ai-act="toggle-blue-list" style="min-height:24px;padding:0 6px;font-size:13px;">${state.blueListExpanded ? '收起' : '选条'}</button>
                  ` : ''}
                </div>
                <select data-ai-sel="charWorldbookSelect" aria-label="选择角色卡世界书" style="width:100%;min-height:29px;height:29px;padding:0 6px;font-size:13px;">
                  <option value="">（未选角色卡世界书）</option>
                  ${state.charWorldbookName && !state.availableWorldbooks.some(b => b.name === state.charWorldbookName)
                    ? `<option value="${esc(state.charWorldbookName)}" selected>《${esc(state.charWorldbookName)}》</option>`
                    : ''}
                  ${state.availableWorldbooks.map(b => `
                    <option value="${esc(b.name)}" ${b.name === state.charWorldbookName ? 'selected' : ''}>《${esc(b.displayName || b.name)}》</option>
                  `).join('')}
                </select>
                ${state.blueListExpanded && state.charBlueEntries.length ? `
                  <div style="display:flex;flex-direction:column;gap:4px;max-height:130px;overflow-y:auto;" class="wb-scroll">
                    ${state.charBlueEntries.map(ent => `
                      <label style="display:flex;align-items:center;gap:6px;font-size:13px;cursor:pointer;">
                        <input type="checkbox" data-ai-blue-uid="${esc(ent.uid)}" ${ent.checked !== false ? 'checked' : ''} ${state.mountCharWorldbook ? '' : 'disabled'} />
                        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(ent.title)}</span>
                      </label>
                    `).join('')}
                  </div>
                ` : ''}
              </div>

              <label style="padding:7px 9px;border-radius:5px;border:1px solid var(--wb-line);background:var(--wb-editor-bg);display:flex;align-items:center;justify-content:space-between;gap:6px;cursor:pointer;">
                <span style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:700;min-width:0;">
                  <input type="checkbox" data-ai-chk="mountWorkshopWorldbook" ${state.mountWorkshopWorldbook ? 'checked' : ''} />
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(state.workshopWorldbookName)}">📖 工坊总结书（${checkedSummaryCount} 条）</span>
                </span>
                <span class="wb-help" style="flex:none;">${(budget.summaryTokens / 10000).toFixed(1)}万</span>
              </label>

              <label>
                <span class="wb-help" style="display:block;font-weight:600;margin-bottom:3px;">文风与世界观底线</span>
                <textarea rows="2" data-ai-inp="worldNotesStudio" style="width:100%;font-size:13.5px;">${esc(state.worldNotes)}</textarea>
              </label>
            </div>

            <div class="wb-card" style="padding:11px;display:flex;flex-direction:column;gap:7px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                <strong style="font-size:14px;">工程目录与焦点</strong>
                <span class="wb-stat-green">${draft.places.length} 地点 · ${draft.workbenchMaterials.length} 词条</span>
              </div>
              <div class="wb-help">AI 仅读取目录标题（0 字底表正文）；点地点可设为单点扩写焦点：</div>
              <div class="wb-scroll" style="max-height:135px;overflow-y:auto;display:flex;flex-direction:column;gap:4px;">
                ${pickedEntries.map(p => `
                  <div style="padding:4px 7px;border-radius:5px;border:1px solid var(--wb-line);background:var(--wb-soft);font-size:13px;font-weight:600;">
                    ✓ [已挑拣] ${esc(p.title)}
                  </div>
                `).join('')}
                ${draft.places.map(n => `
                  <button type="button" data-ai-focus-node="${esc(n.id)}" class="wb-btn ${state.targetNodeForAi === n.id ? 'wb-btn-soft' : ''}" style="justify-content:space-between;width:100%;min-height:28px;padding:3px 7px;text-align:left;font-size:13px;">
                    <span style="overflow:hidden;text-overflow:ellipsis;">${esc(n.name || n.id)}</span>
                    <span class="wb-help" style="flex:none;">${state.targetNodeForAi === n.id ? '当前焦点' : '聚焦'}</span>
                  </button>
                `).join('') || '<div class="wb-help">尚无地点，可按清单批跑或手贴编译</div>'}
              </div>
              <button type="button" class="wb-btn" data-ai-copy-prompt="place-batch" style="width:100%;" title="无需在线 API 时，一键复制含蓝灯设定与目录树的零转义提示词到外部模型">一键复制洁净组装提示词</button>
            </div>
          </aside>

          <!-- 中栏：评估指路 + 待写目标清单洁净无历史批跑 + 独立工作对话 & 阶段总结先审后写 + 手贴编译 -->
          <div class="wb-ai-col wb-scroll" style="background:var(--wb-panel);padding:12px;gap:11px;overflow-y:auto;">
            <!-- 1. 资料包指路卡 -->
            <div class="wb-card" style="padding:11px;display:flex;flex-direction:column;gap:7px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <strong style="font-size:14.5px;color:var(--wb-accent);">第一步 · 目录名指路与架构建议（0 字底表正文消耗）</strong>
                ${state.evalSummary ? '<span class="wb-badge wb-badge-ok">AI 已按问卷定制</span>' : ''}
              </div>
              ${state.evalSummary ? `<div style="font-size:13.8px;line-height:1.6;">${esc(state.evalSummary)}</div>` : ''}
              <div style="display:flex;flex-direction:column;gap:5px;">
                ${guidePackRows.map(row => `
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 9px;border:1px solid var(--wb-line);border-radius:5px;background:var(--wb-surface-alt);">
                    <div style="min-width:0;flex:1;">
                      <div style="font-size:13.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(row.label)}</div>
                      ${row.reason ? `<div class="wb-help" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(row.reason)}</div>` : ''}
                    </div>
                    <button type="button" class="wb-btn wb-btn-soft" data-ai-jump-cat="${esc(row.category)}" data-ai-jump-pack="${esc(row.packId || '')}" style="flex:none;">去点开看并勾选 ▸</button>
                  </div>
                `).join('')}
              </div>
            </div>

            <!-- 2. 待写目标清单（洁净无历史分批单发 · 防 40+ 条降智） -->
            <div class="wb-card" style="padding:11px;display:flex;flex-direction:column;gap:8px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                  <strong style="font-size:14.5px;">第二步 · 待写目标清单（洁净无历史分批生产）</strong>
                  <span class="wb-badge ${pendingChecklistCount === 0 && state.checklist.length ? 'wb-badge-ok' : ''}">已完成 ${doneChecklistCount} / ${state.checklist.length} 项</span>
                </div>
                <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                  <select data-ai-sel="batchSizeSelect" aria-label="每批洁净生成项数" style="height:28px;min-height:28px;padding:0 6px;font-size:13px;">
                    <option value="1" ${state.batchSize === 1 ? 'selected' : ''}>每批 1 项</option>
                    <option value="2" ${state.batchSize === 2 ? 'selected' : ''}>每批 2 项（推荐）</option>
                    <option value="3" ${state.batchSize === 3 ? 'selected' : ''}>每批 3 项</option>
                  </select>
                  <button type="button" class="wb-btn" data-ai-act="add-checklist-row" style="min-height:28px;padding:0 8px;font-size:13px;">＋加目标</button>
                  <button type="button" class="wb-btn" data-ai-act="toggle-checklist-paste" style="min-height:28px;padding:0 8px;font-size:13px;">${state.checklistPasteOpen ? '收起批量贴入' : '批量贴入行'}</button>
                </div>
              </div>
              <div class="wb-help">每批发起全新无历史独立请求，仅挂载「固定规则＋已勾蓝灯常驻＋简短目录标题树＋本批 ${state.batchSize} 项任务」，绝不携带前序批次已生成的过往正文：</div>

              ${state.checklistPasteOpen ? `
                <div style="padding:8px;border-radius:5px;border:1px solid var(--wb-line);background:var(--wb-surface-alt);display:flex;flex-direction:column;gap:6px;">
                  <textarea rows="3" data-ai-el="checklistPasteBox" placeholder="每行一条：PLACE | 西侧应急医疗室 | 地下二层 | 无窗应急处置间与双锁药械柜" style="width:100%;font-family:var(--wb-font-mono);font-size:13px;">${esc(state.checklistPasteRaw)}</textarea>
                  <div style="display:flex;justify-content:flex-end;gap:6px;">
                    <button type="button" class="wb-btn wb-btn-primary" data-ai-act="import-checklist-lines" style="min-height:28px;padding:0 10px;font-size:13px;">解析加入目标清单</button>
                  </div>
                </div>
              ` : ''}

              <div class="wb-scroll" style="max-height:210px;overflow-y:auto;display:flex;flex-direction:column;gap:5px;">
                ${state.checklist.length ? state.checklist.map((row, idx) => `
                  <div class="wb-chk-row ${row.done ? 'is-done' : ''}">
                    <input type="checkbox" data-chk-done="${esc(row.id)}" ${row.done ? 'checked' : ''} title="勾选表示已完成；取消勾选可重新加入待单发批次" />
                    <select data-chk-id="${esc(row.id)}" data-chk-field="kind" aria-label="目标类型" style="width:74px;flex:none;">
                      <option value="PLACE" ${row.kind === 'PLACE' ? 'selected' : ''}>地点</option>
                      <option value="SLICE" ${row.kind === 'SLICE' ? 'selected' : ''}>切片</option>
                      <option value="MAT" ${row.kind === 'MAT' ? 'selected' : ''}>词条</option>
                    </select>
                    <input type="text" data-chk-id="${esc(row.id)}" data-chk-field="name" value="${esc(row.name)}" placeholder="名称" style="flex:1.1;min-width:86px;font-weight:700;" />
                    <input type="text" data-chk-id="${esc(row.id)}" data-chk-field="parent" value="${esc(row.parent || '')}" placeholder="上级归属/支系" style="flex:0.95;min-width:76px;" />
                    <input type="text" data-chk-id="${esc(row.id)}" data-chk-field="brief" value="${esc(row.brief || '')}" placeholder="一句话切入点" style="flex:1.35;min-width:96px;" />
                    <button type="button" class="wb-btn" data-chk-move="${esc(row.id)}" data-chk-dir="-1" ${idx === 0 ? 'disabled' : ''} title="上移" style="min-height:27px;padding:0 5px;font-size:13px;">↑</button>
                    <button type="button" class="wb-btn" data-chk-move="${esc(row.id)}" data-chk-dir="1" ${idx === state.checklist.length - 1 ? 'disabled' : ''} title="下移" style="min-height:27px;padding:0 5px;font-size:13px;">↓</button>
                    <button type="button" class="wb-btn wb-btn-danger" data-chk-del="${esc(row.id)}" title="移除此目标" style="min-height:27px;padding:0 6px;font-size:13px;">✕</button>
                  </div>
                `).join('') : `
                  <div class="wb-help" style="padding:10px;text-align:center;border:1px dashed var(--wb-line);border-radius:5px;">
                    暂无待写目标项。可点「＋加目标」、在下方让参谋「规划清单」，或重开问卷点 AI 评估自动排好清单。
                  </div>
                `}
              </div>

              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-top:4px;border-top:1px solid var(--wb-line);">
                <span class="wb-help" style="font-weight:600;color:var(--wb-accent);">0 历史正文残留 · 生成结果自动进右栏审改</span>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  ${pendingChecklistCount > state.batchSize ? `
                    <button type="button" class="wb-btn" data-ai-act="run-all-checklist-batches" ${state.aiBusy || !pendingChecklistCount ? 'disabled' : ''}>连续跑完剩余 ${pendingChecklistCount} 项</button>
                  ` : ''}
                  <button type="button" class="wb-btn wb-btn-primary ${nextBatchCount ? 'is-next-cue' : ''}" data-ai-act="run-next-checklist-batch" ${state.aiBusy || !nextBatchCount ? 'disabled' : ''}>
                    ✦ 洁净生产下一批（${nextBatchCount || state.batchSize} 项）➔
                  </button>
                </div>
              </div>
            </div>

            <!-- 3. 独立工作对话 & 阶段总结先审后写世界书 & 手动 === ITEM === 粘贴编译 -->
            <div class="wb-card" style="padding:11px;display:flex;flex-direction:column;gap:8px;flex:1;min-height:230px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-bottom:6px;border-bottom:1px solid var(--wb-line);">
                <strong style="font-size:14.5px;">第三步 · 独立工作对话与总结存书（${state.aiChatHistory.length} 轮）</strong>
                <div style="display:flex;gap:5px;flex-wrap:wrap;">
                  <button type="button" class="wb-btn" data-ai-act="draft-summary-card" ${state.aiBusy ? 'disabled' : ''} title="提炼当前讨论共识，经你人工审改确认后写入独立工坊世界书">📖 提炼总结存世界书</button>
                  <button type="button" class="wb-btn ${state.manualPasteOpen ? 'wb-btn-soft' : ''}" data-ai-act="toggle-manual-paste">${state.manualPasteOpen ? '收起手贴编译' : '手贴 === ITEM ==='}</button>
                </div>
              </div>

              <!-- ✋ 人类先审后写世界书确认卡（前置第三关硬规则：必须经人类审改拍板才写世界书！） -->
              ${state.summaryApprovalOpen ? `
                <div class="wb-summary-approval-card" data-ai-el="summaryApprovalCard">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                    <strong style="font-size:14px;color:var(--wb-accent);">✋ 阶段总结人工审阅卡 · 你拍板后才写入独立世界书</strong>
                    <button type="button" class="wb-btn" data-ai-act="cancel-summary-card" style="min-height:26px;padding:0 8px;font-size:13px;">取消</button>
                  </div>
                  <div class="wb-grid-2">
                    <label>
                      <span class="wb-help" style="display:block;font-weight:600;">写入目标独立世界书名</span>
                      <input type="text" data-ai-inp="summaryBook" value="${esc(state.summaryDraftBook)}" style="width:100%;font-weight:700;" />
                    </label>
                    <label>
                      <span class="wb-help" style="display:block;font-weight:600;">常驻总结条目标题（可直接改字）</span>
                      <input type="text" data-ai-inp="summaryTitle" value="${esc(state.summaryDraftTitle)}" style="width:100%;font-weight:700;" />
                    </label>
                  </div>
                  <label>
                    <span class="wb-help" style="display:block;font-weight:600;">常驻总结正文（审改无误后再点下方按钮落盘）</span>
                    <textarea rows="3" data-ai-inp="summaryBody" style="width:100%;font-size:13.8px;">${esc(state.summaryDraftBody)}</textarea>
                  </label>
                  <div style="display:flex;justify-content:flex-end;gap:8px;">
                    <button type="button" class="wb-btn wb-btn-primary" data-ai-act="commit-approved-summary" ${state.aiBusy ? 'disabled' : ''}>✓ 拍板写入独立世界书并清空旧流水</button>
                  </div>
                </div>
              ` : ''}

              <!-- 可展开：手动粘贴外部 === ITEM === 纯文本编译 -->
              ${state.manualPasteOpen ? `
                <div style="padding:9px;border-radius:6px;border:1px solid var(--wb-control-line);background:var(--wb-surface-alt);display:flex;flex-direction:column;gap:7px;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                    <strong style="font-size:13.5px;">粘贴外部 === ITEM: PLACE | SLICE | MAT === 纯文本手动编译</strong>
                    <div style="display:flex;gap:5px;">
                      <button type="button" class="wb-btn" data-ai-act="fill-sample" style="min-height:26px;padding:0 7px;font-size:13px;">填入示例模板</button>
                      <button type="button" class="wb-btn" data-ai-act="clear-paste" style="min-height:26px;padding:0 7px;font-size:13px;">清空</button>
                    </div>
                  </div>
                  <textarea data-ai-el="pasteBox" rows="6" placeholder="将外部模型生成的 === ITEM: PLACE | SLICE | MAT === 纯文本粘贴到这里…" style="width:100%;font-family:var(--wb-font-mono);font-size:13px;">${esc(state.rawPasteText)}</textarea>
                  ${state.compileWarnings.length ? `<div style="padding:6px 8px;border-radius:5px;background:var(--wb-warn-soft);border:1px solid var(--wb-warn);color:var(--wb-warn);font-size:13px;">${state.compileWarnings.map(esc).join('<br/>')}</div>` : ''}
                  <button type="button" class="wb-btn wb-btn-primary" data-ai-act="compile-paste" style="width:100%;">解析纯文本块到右侧草稿台 ➔</button>
                </div>
              ` : ''}

              ${targetNode ? `<div class="wb-badge wb-badge-ok" style="align-self:flex-start;">当前聚焦点位：${esc(targetNode.name)}（未填 PARENT 的切片将自动挂入此点）</div>` : ''}

              <div class="wb-scroll" data-ai-el="chatStreamBox" style="flex:1;min-height:95px;max-height:260px;overflow-y:auto;display:flex;flex-direction:column;gap:7px;padding-right:2px;">
                ${state.aiChatHistory.length ? state.aiChatHistory.map(m => `
                  <div class="wb-chat-bubble ${m.role === 'user' ? 'is-user' : ''}">
                    <div class="wb-help" style="font-weight:700;margin-bottom:3px;">${m.role === 'user' ? '作者指令' : '✦ AI 参谋'}</div>
                    <div>${esc(m.text)}</div>
                  </div>
                `).join('') : `
                  <div class="wb-help" style="padding:10px;border-radius:5px;background:var(--wb-surface-alt);">
                    独立工作对话仅保存在当前制作台内存中，绝不写入酒馆聊天楼层。你可在此和参谋商量空间排期、点下方快捷任务直接生成条目，或打开「手贴 === ITEM ===」离线编译。
                  </div>
                `}
                ${state.aiBusy ? `
                  <div class="wb-chat-bubble is-streaming">
                    <div class="wb-help" style="font-weight:700;color:var(--wb-copper);margin-bottom:3px;">✦ ${esc(state.aiBusyLabel || '流式返回中…')}</div>
                    <div data-ai-el="streamPreview">${esc(state.aiStreamingPreview ? state.aiStreamingPreview.slice(-420) : '等待模型返回内容…')}</div>
                  </div>
                ` : ''}
              </div>

              <div style="display:flex;flex-wrap:wrap;gap:5px;padding-top:4px;border-top:1px solid var(--wb-line);">
                <button type="button" class="wb-btn" data-ai-quick-gen="plan-checklist" ${state.aiBusy ? 'disabled' : ''} style="min-height:28px;padding:0 8px;font-size:13px;">规划目标清单</button>
                <button type="button" class="wb-btn" data-ai-quick-gen="tree-pack" ${state.aiBusy ? 'disabled' : ''} style="min-height:28px;padding:0 8px;font-size:13px;">生成目录树</button>
                <button type="button" class="wb-btn" data-ai-quick-gen="place-batch" ${state.aiBusy ? 'disabled' : ''} style="min-height:28px;padding:0 8px;font-size:13px;">${targetNode ? '扩写当前焦点' : '产点位全文'}</button>
                <button type="button" class="wb-btn" data-ai-quick-gen="slice-batch" ${state.aiBusy ? 'disabled' : ''} style="min-height:28px;padding:0 8px;font-size:13px;">产专属切片</button>
                <button type="button" class="wb-btn" data-ai-quick-gen="general-mat" ${state.aiBusy ? 'disabled' : ''} style="min-height:28px;padding:0 8px;font-size:13px;">产通用词条</button>
              </div>
              <div style="display:flex;gap:6px;">
                <input type="text" data-ai-inp="chatPromptInput" value="${esc(state.aiChatInput)}" placeholder="用白话告诉参谋想增补什么房间、调整哪条设定，回车即可独立发送…" style="flex:1;" ${state.aiBusy ? 'disabled' : ''} />
                <button type="button" class="wb-btn wb-btn-primary" data-ai-act="send-chat-turn" ${state.aiBusy ? 'disabled' : ''}>发送</button>
              </div>
            </div>
          </div>

          <!-- 右栏：待导入草稿台（在线生成与手动编译汇聚于此，导入前 100% 可手动改字） -->
          <div class="wb-ai-col" style="background:var(--wb-paper);padding:12px;gap:9px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:8px;border-bottom:1px solid var(--wb-line);flex-wrap:wrap;">
              <div>
                <strong style="font-size:15px;">待导入草稿台（导入前全可改字）</strong>
                <div class="wb-help">核对修改名称、原名、条件与正文后，勾选导入工程</div>
              </div>
              <div style="display:flex;align-items:center;gap:5px;">
                ${state.stagingItems.length ? `<button type="button" class="wb-btn" data-ai-act="toggle-raw-staging" style="min-height:26px;padding:0 7px;font-size:13px;">${state.showRawStagingSource ? '隐藏定界源码' : '看定界源码'}</button>` : ''}
                <span class="wb-badge">${state.stagingItems.length} 项</span>
              </div>
            </div>

            ${state.showRawStagingSource && state.stagingItems.length ? `
              <pre class="wb-scroll" style="margin:0;padding:8px 10px;max-height:130px;overflow:auto;border-radius:5px;border:1px solid var(--wb-control-line);background:var(--wb-surface-alt);font-family:var(--wb-font-mono);font-size:13px;line-height:1.5;user-select:text;">${esc(serializeDelimitedBlocks(state.stagingItems))}</pre>
            ` : ''}

            <div class="wb-scroll" data-ai-el="stagingList" style="flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:10px;padding-right:2px;">
              ${state.stagingItems.length ? state.stagingItems.map(item => `
                <div class="wb-card" style="padding:11px;display:flex;flex-direction:column;gap:8px;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                    <label style="display:inline-flex;align-items:center;gap:7px;font-weight:700;font-size:14px;cursor:pointer;">
                      <input type="checkbox" data-stg-chk="${esc(item.id)}" ${item.checked ? 'checked' : ''} style="width:16px;height:16px;" />
                      <span>${item.kind === 'MAT' ? '通用词条 (MAT)' : item.kind === 'SLICE' ? '专属条件词条 (SLICE)' : '具名地点 (PLACE)'}</span>
                    </label>
                    <button type="button" class="wb-btn wb-btn-danger" data-stg-del="${esc(item.id)}" style="min-height:26px;padding:2px 8px;font-size:13px;">移除</button>
                  </div>
                  <div class="wb-grid-2">
                    <label>
                      <span class="wb-help" style="display:block;font-weight:600;">名称 / 标题</span>
                      <input type="text" data-stg-id="${esc(item.id)}" data-stg-field="name" value="${esc(item.name)}" style="width:100%;font-weight:700;" />
                    </label>
                    ${item.kind === 'MAT' ? `
                      <label>
                        <span class="wb-help" style="display:block;font-weight:600;">所属通道</span>
                        <select data-stg-id="${esc(item.id)}" data-stg-field="channel" style="width:100%;">
                          <option value="TN" ${item.channel === 'TN' ? 'selected' : ''}>TN · 天气与四季</option>
                          <option value="IN" ${(item.channel || 'IN') === 'IN' ? 'selected' : ''}>IN · 场馆与店铺</option>
                          <option value="EX" ${item.channel === 'EX' ? 'selected' : ''}>EX · 街区与户外</option>
                          <option value="EV" ${item.channel === 'EV' ? 'selected' : ''}>EV · 节庆与活动</option>
                        </select>
                      </label>
                    ` : `
                      <label>
                        <span class="wb-help" style="display:block;font-weight:600;">${item.kind === 'PLACE' ? '原名留档（不搜不激）' : '所属地点名称'}</span>
                        <input type="text" data-stg-id="${esc(item.id)}" data-stg-field="${item.kind === 'PLACE' ? 'origName' : 'parentRef'}" value="${esc(item.kind === 'PLACE' ? (item.origName || '') : (item.parentRef || ''))}" style="width:100%;" />
                      </label>
                    `}
                  </div>
                  <div class="wb-grid-2">
                    <label>
                      <span class="wb-help" style="display:block;font-weight:600;">${item.kind === 'MAT' ? '支系归档名' : '分类标签'}</span>
                      <input type="text" data-stg-id="${esc(item.id)}" data-stg-field="category" value="${esc(item.kind === 'MAT' ? (item.category || item.parentRef || '') : (item.category || ''))}" style="width:100%;" />
                    </label>
                    <label>
                      <span class="wb-help" style="display:block;font-weight:600;">${item.kind === 'PLACE' ? '上级容器（选填）' : '触发条件'}</span>
                      <input type="text" data-stg-id="${esc(item.id)}" data-stg-field="${item.kind === 'PLACE' ? 'parentRef' : 'cond'}" value="${esc(item.kind === 'PLACE' ? (item.parentRef || '') : (item.cond || ''))}" placeholder="${item.kind === 'PLACE' ? '选填上级名称' : '如 19:00-02:00 · 雨'}" style="width:100%;" />
                    </label>
                  </div>
                  ${item.kind === 'PLACE' ? `
                    <label>
                      <span class="wb-help" style="display:block;font-weight:600;">一句话简介</span>
                      <input type="text" data-stg-id="${esc(item.id)}" data-stg-field="summary" value="${esc(item.summary || '')}" style="width:100%;" />
                    </label>
                  ` : ''}
                  <label>
                    <span class="wb-help" style="display:block;font-weight:600;">纯文本正文（<span class="wb-stat-green">${(item.body || '').length} 字</span>）</span>
                    <textarea rows="3" data-stg-id="${esc(item.id)}" data-stg-field="body" style="width:100%;font-size:14px;">${esc(item.body || '')}</textarea>
                  </label>
                </div>
              `).join('') : `
                <div class="wb-card" style="text-align:center;padding:24px 16px;">
                  <div style="font-weight:700;font-size:14.5px;margin-bottom:4px;">暂无待导入草稿</div>
                  <div class="wb-help">点击中栏「✦ 洁净生产下一批」、在独立对话发送生成指令、或点「手贴 === ITEM ===」解析纯文本，即可在此逐字审改后导入工程。</div>
                </div>
              `}
            </div>

            <div style="padding-top:8px;border-top:1px solid var(--wb-line);display:flex;align-items:center;justify-content:space-between;gap:10px;">
              <span class="wb-help">导入后自动分配正式 @work 编号</span>
              <button type="button" class="wb-btn wb-btn-primary ${state.stagingItems.some(i => i.checked) ? 'is-next-cue' : ''}" data-ai-act="commit-staging" ${state.stagingItems.length ? '' : 'disabled'}>确认导入勾选草稿至工程 ➔</button>
            </div>
          </div>
        </div>
      `;
    });
    bindAiWorkspaceEvents(host);
  }

  function applySurveyFieldsToDraft(host) {
    const draft = currentDraft();
    if (!draft) return { themes: [] };
    const rawTitle = host.querySelector('[data-ai-inp="title"]')?.value.trim() || '《新建舞台作品》';
    const prevDefaultBook = defaultWorkshopWorldbookName(draft.title);
    const nextAuthor = sanitizeAsciiSlug(host.querySelector('[data-ai-inp="authorId"]')?.value, 'author');
    const nextWork = sanitizeAsciiSlug(host.querySelector('[data-ai-inp="workId"]')?.value, 'stage');
    migrateDraftNamespace(draft, nextAuthor, nextWork);
    draft.title = rawTitle;
    draft.authorId = nextAuthor;
    draft.workId = nextWork;
    if (!state.workshopWorldbookName || state.workshopWorldbookName === prevDefaultBook) {
      state.workshopWorldbookName = defaultWorkshopWorldbookName(rawTitle);
    }
    const kindChoice = host.querySelector('input[name="wbSurveyPackKind"]:checked')?.value || 'auto';
    const themes = [...host.querySelectorAll('.wb-q-theme:checked')].map(c => c.value);
    if (kindChoice === 'standalone-board' || (kindChoice === 'auto' && themes.some(t => t.includes('年代') || t.includes('特殊')))) {
      draft.packKind = 'standalone-board';
    } else {
      draft.packKind = 'board-addon';
    }
    const scaleChoice = host.querySelector('input[name="wbSurveyScale"]:checked')?.value;
    if (scaleChoice) state.surveyScaleLabel = scaleChoice;
    const wn = host.querySelector('[data-ai-inp="worldNotes"]')?.value;
    if (wn !== undefined) state.worldNotes = wn;
    persistCopilotFieldsOntoDraft(draft);
    markDirty();
    return { themes, kindChoice };
  }

  function bindSharedWorldbookAndConnectionControls(host) {
    host.querySelector('[data-ai-sel="profileSelect"]')?.addEventListener('change', e => {
      state.selectedProfileId = e.target.value;
      renderAiPanel();
    });

    host.querySelector('[data-ai-chk="enableWebSearch"]')?.addEventListener('change', e => {
      state.enableWebSearch = e.target.checked;
    });

    host.querySelector('[data-ai-chk="includeChannelPreset"]')?.addEventListener('change', e => {
      state.includeChannelPreset = e.target.checked;
    });

    host.querySelector('[data-ai-chk="mountCharWorldbook"]')?.addEventListener('change', e => {
      state.mountCharWorldbook = e.target.checked;
      markDirty();
      renderAiPanel();
    });

    host.querySelector('[data-ai-chk="mountWorkshopWorldbook"]')?.addEventListener('change', e => {
      state.mountWorkshopWorldbook = e.target.checked;
      markDirty();
      renderAiPanel();
    });

    host.querySelector('[data-ai-sel="charWorldbookSelect"]')?.addEventListener('change', async e => {
      await refreshCharacterWorldbook(e.target.value);
      renderAiPanel();
    });

    host.querySelectorAll('[data-ai-blue-uid]').forEach(chk => {
      chk.addEventListener('change', () => {
        const hit = state.charBlueEntries.find(x => String(x.uid) === chk.dataset.aiBlueUid);
        if (hit) hit.checked = chk.checked;
        renderAiPanel();
      });
    });

    host.querySelector('[data-ai-act="refresh-worldbooks"]')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      refreshConnectionProfiles();
      await Promise.all([
        refreshCharacterWorldbook(state.charWorldbookName || undefined),
        refreshWorkshopSummaryWorldbook(state.workshopWorldbookName),
      ]);
      flashFeedback(btn, '✓ 已刷新');
      renderAiPanel();
    });

    host.querySelector('[data-ai-act="stop-ai"]')?.addEventListener('click', () => {
      stopActiveCopilotJob();
    });
  }

  function bindAiSurveyEvents(host) {
    bindSharedWorldbookAndConnectionControls(host);

    const customInp = host.querySelector('[data-ai-inp="surveyCustom"]');
    customInp?.addEventListener('input', () => {
      state.surveyCustomText = customInp.value;
      const locked = state.surveyCustomText.trim().length > 0;
      const btn = host.querySelector('[data-ai-el="btnBuiltinAdvice"]');
      const badge = host.querySelector('[data-ai-el="customLockBadge"]');
      if (btn) {
        btn.disabled = locked || state.aiBusy;
        btn.title = locked ? '已填写自定义设定补充，静态建议已锁死，请点击右侧让 AI 参谋评估' : '';
      }
      if (badge) badge.hidden = !locked;
    });

    host.querySelectorAll('input[name="wbSurveyScale"]').forEach(r => {
      r.addEventListener('change', () => {
        if (r.checked) state.surveyScaleLabel = r.value;
      });
    });

    host.querySelector('[data-ai-act="skip-survey"]')?.addEventListener('click', async () => {
      applySurveyFieldsToDraft(host);
      await saveCurrentProject();
      state.aiSubMode = 'workspace';
      renderActiveSector();
    });

    host.querySelector('[data-ai-act="run-builtin-advice"]')?.addEventListener('click', () => {
      const { themes } = applySurveyFieldsToDraft(host) || { themes: [] };
      const draft = currentDraft();
      const box = host.querySelector('[data-ai-el="builtinResultBox"]');
      const body = host.querySelector('[data-ai-el="builtinResultBody"]');
      const kindDesc = draft.packKind === 'standalone-board'
        ? '【独立地区块 (standalone-board)】—— 完全物理隔离官方现代四万店铺，导出时自动封装独立底图与点位'
        : '【地区补充包 (board-addon)】—— 挂靠当前母板块，支持主地图实时预览与装回时同店冲突明面三选一';
      body.innerHTML = `
        <div>• <b>推荐包形态</b>：${kindDesc}</div>
        <div>• <b>已选方向</b>：${esc(themes.join(' ＋ ') || '通用舞台设定')}（${esc(state.surveyScaleLabel)}）</div>
        <div>• <b>最短动线建议</b>：① 点右上按钮去「挑拣目录」勾选现成词条或参考地点 ➔ ② 在「画布空间」上传平面底图并连点快建子房间 ➔ ③ 右上角一键「打包作品」导出 .zip。</div>
      `;
      box.hidden = false;
      renderChrome();
    });

    host.querySelector('[data-ai-act="apply-builtin-to-picker"]')?.addEventListener('click', async () => {
      applySurveyFieldsToDraft(host);
      await saveCurrentProject();
      state.aiSubMode = 'workspace';
      state.activeSector = 'picker';
      notify(`已建好 ${currentDraft().title} 工程壳，请挑拣所需现成资料`);
      renderActiveSector();
    });

    host.querySelector('[data-ai-act="run-ai-survey-eval"]')?.addEventListener('click', async () => {
      const { themes, kindChoice } = applySurveyFieldsToDraft(host);
      const draft = currentDraft();
      await runCopilotJob('正在通过当前通道评估开局问卷并定制目标清单…', async signal => {
        try {
          const availablePacks = await listAllPackTitlesOnly();
          const messages = buildSurveyEvalMessages({
            draft,
            themes,
            scaleLabel: state.surveyScaleLabel,
            customIdea: state.surveyCustomText,
            worldNotes: state.worldNotes,
            mountCharWorldbook: state.mountCharWorldbook,
            blueEntries: state.charBlueEntries,
            mountWorkshopWorldbook: state.mountWorkshopWorldbook,
            workshopSummaryEntries: state.workshopSummaryEntries,
            availablePacks,
          });
          const res = await invokeCopilotChannel({
            messages,
            maxTokens: 2400,
            signal,
            onStream: text => {
              updateLiveStreamDom(text);
            },
          });
          if (res?.aborted || signal.aborted) return;
          if (!String(res?.content || '').trim()) {
            throw new Error('模型未返回有效文本，请检查连接配置');
          }
          const parsed = parseSurveyEvalResponse(res.content, availablePacks);
          if (kindChoice === 'auto' && parsed.packKind) {
            draft.packKind = parsed.packKind;
          }
          if (parsed.summary) state.evalSummary = parsed.summary;
          if (parsed.packSuggestions.length) state.evalPackSuggestions = parsed.packSuggestions;
          if (parsed.checklist.length) state.checklist = parsed.checklist;
          if (parsed.items.length) {
            state.stagingItems = [...parsed.items, ...state.stagingItems];
          }
          state.aiChatHistory.push({
            role: 'assistant',
            text: parsed.summary
              ? `${parsed.summary}\n（已定制 ${state.checklist.length} 项待写目标清单，可点上方按钮洁净分批生成）`
              : res.content.trim(),
          });
          await saveCurrentProject();
          state.aiSubMode = 'workspace';
          notify(`✦ AI 参谋已完成立项评估，排好 ${state.checklist.length} 项待写目标清单`);
        } catch (err) {
          notify(`AI 评估请求未完成：${err.message || err}（可检查酒馆 API 连接，或点右上角「跳过问卷，直接进共创台」）`, true);
        }
      });
    });
  }

  function bindAiWorkspaceEvents(host) {
    const draft = currentDraft();
    bindSharedWorldbookAndConnectionControls(host);

    host.querySelector('[data-ai-act="reopen-survey"]')?.addEventListener('click', () => {
      state.aiSubMode = 'survey';
      renderActiveSector();
    });

    host.querySelector('[data-ai-act="toggle-blue-list"]')?.addEventListener('click', () => {
      state.blueListExpanded = !state.blueListExpanded;
      renderAiPanel();
    });

    host.querySelector('[data-ai-inp="worldNotesStudio"]')?.addEventListener('input', e => {
      state.worldNotes = e.target.value;
      markDirty();
    });

    host.querySelectorAll('[data-ai-focus-node]').forEach(btn => {
      btn.addEventListener('click', () => {
        const nid = btn.dataset.aiFocusNode;
        state.targetNodeForAi = state.targetNodeForAi === nid ? null : nid;
        renderAiPanel();
      });
    });

    host.querySelectorAll('[data-ai-jump-cat]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.pickerCategory = btn.dataset.aiJumpCat || 'official-mat';
        state.pickerSelectedPackId = btn.dataset.aiJumpPack || '';
        state.jumpedFromAiGuide = true;
        state.activeSector = 'picker';
        renderActiveSector();
      });
    });

    host.querySelectorAll('[data-ai-copy-prompt]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const taskKind = btn.dataset.aiCopyPrompt;
        const targetNode = draft.places.find(p => p.id === state.targetNodeForAi) || null;
        const promptText = assembleCopilotPrompt({
          project: {
            title: draft.title,
            packKind: draft.packKind,
            mapId: draft.mapId,
            nodes: draft.places,
          },
          worldNotes: [state.worldNotes, state.surveyCustomText].filter(Boolean).join('；'),
          blueEntries: state.mountCharWorldbook ? state.charBlueEntries : [],
          workshopSummaryEntries: state.mountWorkshopWorldbook ? state.workshopSummaryEntries : [],
          pickedTitles: [...state.pickedMap.values()].map(e => e.title),
          checklistRows: state.checklist,
          targetNode,
          taskKind,
        });
        state.assembledPromptPreview = promptText;
        try {
          if (hostWin.navigator?.clipboard?.writeText) {
            await hostWin.navigator.clipboard.writeText(promptText);
          } else {
            const tmp = hostDoc.createElement('textarea');
            tmp.value = promptText;
            hostDoc.body.append(tmp);
            tmp.select();
            hostDoc.execCommand('copy');
            tmp.remove();
          }
          flashFeedback(btn, '✓ 已复制提示词');
          notify('已复制洁净组装提示词（含已勾蓝灯常驻与目录树，0 字底表正文泄露）');
        } catch {
          state.manualPasteOpen = true;
          state.rawPasteText = promptText;
          renderAiPanel();
          notify('剪贴板受限，已展开手贴框并放入组装提示词供复制');
        }
      });
    });

    // --- Target Checklist Events & Stateless Batch Runner ---
    host.querySelector('[data-ai-sel="batchSizeSelect"]')?.addEventListener('change', e => {
      state.batchSize = Math.max(1, Math.min(3, Number(e.target.value) || 2));
      markDirty();
      renderAiPanel();
    });

    host.querySelector('[data-ai-act="add-checklist-row"]')?.addEventListener('click', () => {
      const targetNode = draft.places.find(p => p.id === (state.targetNodeForAi || state.selectedContainerId));
      state.checklist.push({
        id: `chk_${Date.now().toString(36)}_${state.checklist.length + 1}`,
        done: false,
        kind: 'PLACE',
        name: `待写地点 ${state.checklist.length + 1}`,
        parent: targetNode?.name || '',
        brief: '',
      });
      markDirty();
      renderAiPanel();
    });

    host.querySelector('[data-ai-act="toggle-checklist-paste"]')?.addEventListener('click', () => {
      state.checklistPasteOpen = !state.checklistPasteOpen;
      renderAiPanel();
    });

    host.querySelector('[data-ai-el="checklistPasteBox"]')?.addEventListener('input', e => {
      state.checklistPasteRaw = e.target.value;
    });

    host.querySelector('[data-ai-act="import-checklist-lines"]')?.addEventListener('click', () => {
      const parsedRows = parseChecklistLines(state.checklistPasteRaw);
      if (!parsedRows.length) {
        notify('未识别到有效清单行，请按「PLACE | 名称 | 上级归属 | 一句话切入点」每行一条输入', true);
        return;
      }
      state.checklist.push(...parsedRows);
      state.checklistPasteRaw = '';
      state.checklistPasteOpen = false;
      markDirty();
      notify(`已加入 ${parsedRows.length} 项待写目标`);
      renderAiPanel();
    });

    host.querySelectorAll('[data-chk-done]').forEach(chk => {
      chk.addEventListener('change', () => {
        const hit = state.checklist.find(r => r.id === chk.dataset.chkDone);
        if (hit) hit.done = chk.checked;
        markDirty();
        renderAiPanel();
      });
    });

    host.querySelectorAll('[data-chk-field]').forEach(inp => {
      const evName = inp.tagName === 'SELECT' ? 'change' : 'input';
      inp.addEventListener(evName, () => {
        const hit = state.checklist.find(r => r.id === inp.dataset.chkId);
        if (hit) {
          hit[inp.dataset.chkField] = inp.value;
          markDirty();
        }
      });
    });

    host.querySelectorAll('[data-chk-move]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = state.checklist.findIndex(r => r.id === btn.dataset.chkMove);
        const dir = Number(btn.dataset.chkDir);
        const nextIdx = idx + dir;
        if (idx < 0 || nextIdx < 0 || nextIdx >= state.checklist.length) return;
        const [moved] = state.checklist.splice(idx, 1);
        state.checklist.splice(nextIdx, 0, moved);
        markDirty();
        renderAiPanel();
      });
    });

    host.querySelectorAll('[data-chk-del]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.checklist = state.checklist.filter(r => r.id !== btn.dataset.chkDel);
        markDirty();
        renderAiPanel();
      });
    });

    const executeChecklistBatchRun = async (runAll = false) => {
      const pending = state.checklist.filter(r => !r.done && cleanLabelField(r.name));
      if (!pending.length) {
        notify('清单中没有未完成的目标项（可新增目标或取消勾选已有项重跑）', true);
        return;
      }
      await runCopilotJob(
        runAll ? `正在洁净无历史分批生成剩余 ${pending.length} 项…` : `正在洁净单发下一批（最多 ${state.batchSize} 项）…`,
        async signal => {
          try {
            const result = await runStatelessChecklistQueue({
              draft,
              checklist: state.checklist,
              batchSize: state.batchSize,
              runAll,
              worldNotes: [state.worldNotes, state.surveyCustomText].filter(Boolean).join('；'),
              mountCharWorldbook: state.mountCharWorldbook,
              blueEntries: state.charBlueEntries,
              mountWorkshopWorldbook: state.mountWorkshopWorldbook,
              workshopSummaryEntries: state.workshopSummaryEntries,
              pickedTitles: [...state.pickedMap.values()].map(e => e.title),
              signal,
              onBatchStart: ({ batchIndex, totalBatches, batchRows }) => {
                state.aiBusyLabel = `洁净单发第 ${batchIndex}/${totalBatches} 批：${batchRows.map(r => r.name).join('、')}`;
                state.aiStreamingPreview = '';
                renderAiPanel();
              },
              onBatchStream: ({ text }) => {
                updateLiveStreamDom(text);
              },
              onBatchDone: ({ items }) => {
                if (items.length) {
                  state.stagingItems = [...items, ...state.stagingItems];
                }
                markDirty();
                renderAiPanel();
              },
              sendBatch: ({ messages, signal: batchSignal, onStream }) => invokeCopilotChannel({
                messages,
                maxTokens: 3200,
                signal: batchSignal,
                onStream,
              }),
            });
            if (result.itemsGenerated.length) {
              notify(`✦ 洁净生成完成：共解析 ${result.itemsGenerated.length} 个条目进入右侧待导入草稿台（0 过往正文污染）`);
            } else if (result.warnings.length) {
              notify(`返回文本未匹配到完整 === ITEM === 块：${result.warnings[0]}`, true);
            }
          } catch (err) {
            notify(`洁净批跑中断：${err.message || err}`, true);
          }
        },
      );
    };

    host.querySelector('[data-ai-act="run-next-checklist-batch"]')?.addEventListener('click', () => {
      void executeChecklistBatchRun(false);
    });
    host.querySelector('[data-ai-act="run-all-checklist-batches"]')?.addEventListener('click', () => {
      void executeChecklistBatchRun(true);
    });

    // --- Independent Copilot Discussion & Stage Summary Human Review ---
    const sendDiscussionTurn = async (taskKind = '') => {
      const promptInp = host.querySelector('[data-ai-inp="chatPromptInput"]');
      const userMessage = String(promptInp?.value ?? state.aiChatInput).trim();
      if (!userMessage && !taskKind) {
        notify('请先输入想和参谋商量的内容，或点击上方快捷任务按钮', true);
        return;
      }
      const targetNode = draft.places.find(p => p.id === state.targetNodeForAi) || null;
      const messages = buildDiscussionTurnMessages({
        draft,
        worldNotes: [state.worldNotes, state.surveyCustomText].filter(Boolean).join('；'),
        mountCharWorldbook: state.mountCharWorldbook,
        blueEntries: state.charBlueEntries,
        mountWorkshopWorldbook: state.mountWorkshopWorldbook,
        workshopSummaryEntries: state.workshopSummaryEntries,
        pickedTitles: [...state.pickedMap.values()].map(e => e.title),
        checklist: state.checklist,
        targetNode,
        chatHistory: state.aiChatHistory,
        userMessage,
        taskKind,
      });
      const shownUserLabel = userMessage || messages[messages.length - 1]?.content || taskKind;
      state.aiChatHistory.push({ role: 'user', text: shownUserLabel });
      state.aiChatInput = '';

      await runCopilotJob('参谋正在独立后台回复（不写聊天楼层）…', async signal => {
        try {
          const res = await invokeCopilotChannel({
            messages,
            maxTokens: 2800,
            signal,
            onStream: text => {
              updateLiveStreamDom(text);
            },
          });
          if (res?.aborted && !String(res?.content || '').trim()) return;
          const replyText = String(res?.content || '').trim();
          if (!replyText) {
            throw new Error('未收到模型返回内容');
          }
          const { items } = parseDelimitedBlocks(replyText, { requireClosedEnd: Boolean(res?.aborted) });
          const extraChecklist = replyText.includes('CHECKLIST') || /^[-*]\s*\[[ xX]\]\s*(?:PLACE|SLICE|MAT)\s*[|｜]/mu.test(replyText)
            ? parseChecklistLines(replyText)
            : [];
          if (items.length) {
            state.stagingItems = [...items, ...state.stagingItems];
          }
          if (extraChecklist.length) {
            state.checklist.push(...extraChecklist);
            markDirty();
          }
          const cleanChatDisplay = replyText
            .replace(/===\s*ITEM\s*:\s*(?:PLACE|SLICE|MAT)\s*===[\s\S]*?(?:===\s*END\s*===|$)/giu, '')
            .trim()
            || `已生成 ${items.length} 个条目并放入右侧待导入草稿台，请审改后勾选导入。`;
          state.aiChatHistory.push({ role: 'assistant', text: cleanChatDisplay });
          if (items.length || extraChecklist.length) {
            notify(`参谋已回复${items.length ? ` · 提取 ${items.length} 项草稿至右栏` : ''}${extraChecklist.length ? ` · 新增 ${extraChecklist.length} 项清单目标` : ''}`);
          }
        } catch (err) {
          notify(`独立后台对话未完成：${err.message || err}`, true);
        }
      });
    };

    const chatInp = host.querySelector('[data-ai-inp="chatPromptInput"]');
    chatInp?.addEventListener('input', () => {
      state.aiChatInput = chatInp.value;
    });
    chatInp?.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        void sendDiscussionTurn('');
      }
    });

    host.querySelector('[data-ai-act="send-chat-turn"]')?.addEventListener('click', () => {
      void sendDiscussionTurn('');
    });

    host.querySelectorAll('[data-ai-quick-gen]').forEach(btn => {
      btn.addEventListener('click', () => {
        void sendDiscussionTurn(btn.dataset.aiQuickGen);
      });
    });

    // Stage Summary: Draft -> Human Review Card -> Explicit Commit to Independent Worldbook
    host.querySelector('[data-ai-act="draft-summary-card"]')?.addEventListener('click', async () => {
      const defaultBook = state.workshopWorldbookName || defaultWorkshopWorldbookName(draft.title);
      if (!state.aiChatHistory.length) {
        state.summaryDraftBook = defaultBook;
        state.summaryDraftTitle = `阶段共识：${draft.title.replace(/[《》]/gu, '')} 空间与动线规则`;
        state.summaryDraftBody = state.evalSummary || state.worldNotes || '';
        state.summaryApprovalOpen = true;
        renderAiPanel();
        return;
      }
      await runCopilotJob('正在提炼阶段共识草稿（不会自动写入世界书，提炼后交由你审改拍板）…', async signal => {
        try {
          const messages = buildSummaryDraftMessages({
            draft,
            chatHistory: state.aiChatHistory,
            worldNotes: state.worldNotes,
          });
          const res = await invokeCopilotChannel({
            messages,
            maxTokens: 1400,
            signal,
            onStream: text => { state.aiStreamingPreview = text; },
          });
          const parsed = parseSummaryDraftResponse(
            res?.content || '',
            `阶段共识：${draft.title.replace(/[《》]/gu, '')} 设定纪要`,
          );
          state.summaryDraftBook = defaultBook;
          state.summaryDraftTitle = parsed.title;
          state.summaryDraftBody = parsed.body;
          state.summaryApprovalOpen = true;
          notify('已生成阶段总结草稿，请在审阅卡中核对修改后拍板写入世界书');
        } catch {
          // Even if offline / no LLM key, open the manual review card prefilled from transcript so author is never blocked!
          state.summaryDraftBook = defaultBook;
          state.summaryDraftTitle = `阶段共识：${draft.title.replace(/[《》]/gu, '')} 设定纪要`;
          state.summaryDraftBody = state.aiChatHistory.slice(-4).map(m => m.text).join('\n');
          state.summaryApprovalOpen = true;
          notify('已打开阶段总结人工审阅卡，可直接审改文字后写入独立世界书');
        }
      });
    });

    host.querySelector('[data-ai-act="cancel-summary-card"]')?.addEventListener('click', () => {
      state.summaryApprovalOpen = false;
      renderAiPanel();
    });

    host.querySelector('[data-ai-inp="summaryBook"]')?.addEventListener('input', e => {
      state.summaryDraftBook = e.target.value;
    });
    host.querySelector('[data-ai-inp="summaryTitle"]')?.addEventListener('input', e => {
      state.summaryDraftTitle = e.target.value;
    });
    host.querySelector('[data-ai-inp="summaryBody"]')?.addEventListener('input', e => {
      state.summaryDraftBody = e.target.value;
    });

    host.querySelector('[data-ai-act="commit-approved-summary"]')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      if (state.summaryCommitPending) return;
      state.summaryCommitPending = true;
      btn.disabled = true;
      try {
        const result = await commitStageSummaryToWorldbook({
          bookName: state.summaryDraftBook,
          entryTitle: state.summaryDraftTitle,
          entryBody: state.summaryDraftBody,
          context: resolveHostContext(),
          fetcher: bridge.fetcher || hostWin.fetch?.bind(hostWin) || globalThis.fetch,
        });
        state.workshopWorldbookName = result.bookName;
        state.mountWorkshopWorldbook = true;
        state.summaryApprovalOpen = false;
        state.aiChatHistory = [
          {
            role: 'assistant',
            text: `✓ 已将人工拍板的常驻总结「${state.summaryDraftTitle}」写入独立世界书《${result.bookName}》（编号 #${result.uid}），并已清空旧讨论流水。`,
          },
        ];
        await Promise.all([
          refreshCharacterWorldbook(state.charWorldbookName || undefined),
          refreshWorkshopSummaryWorldbook(result.bookName),
        ]);
        markDirty();
        flashFeedback(btn, '✓ 已写入世界书');
        notify(`已写入独立世界书《${result.bookName}》并清空旧讨论流水`);
        renderAiPanel();
      } catch (err) {
        notify(`写入世界书未完成：${err.message || err}`, true);
      } finally {
        state.summaryCommitPending = false;
        btn.disabled = false;
      }
    });

    // --- Manual === ITEM === Paste & Staging Bench Events ---
    host.querySelector('[data-ai-act="toggle-manual-paste"]')?.addEventListener('click', () => {
      state.manualPasteOpen = !state.manualPasteOpen;
      renderAiPanel();
    });

    host.querySelector('[data-ai-act="toggle-raw-staging"]')?.addEventListener('click', () => {
      state.showRawStagingSource = !state.showRawStagingSource;
      renderAiPanel();
    });

    const pasteBox = host.querySelector('[data-ai-el="pasteBox"]');
    pasteBox?.addEventListener('input', () => { state.rawPasteText = pasteBox.value; });

    host.querySelector('[data-ai-act="fill-sample"]')?.addEventListener('click', () => {
      state.rawPasteText = SAMPLE_DELIMITED_TEMPLATE;
      state.compileWarnings = [];
      renderAiPanel();
    });

    host.querySelector('[data-ai-act="clear-paste"]')?.addEventListener('click', () => {
      state.rawPasteText = '';
      state.compileWarnings = [];
      renderAiPanel();
    });

    host.querySelector('[data-ai-act="compile-paste"]')?.addEventListener('click', () => {
      const { items, warnings } = parseDelimitedBlocks(state.rawPasteText);
      state.compileWarnings = warnings;
      if (items.length) {
        state.stagingItems = [...items, ...state.stagingItems];
        notify(`已成功解析 ${items.length} 个纯文本块至右侧待导入草稿台`);
      }
      renderActiveSector();
    });

    host.querySelectorAll('[data-stg-chk]').forEach(chk => {
      chk.addEventListener('change', () => {
        const hit = state.stagingItems.find(x => x.id === chk.dataset.stgChk);
        if (hit) hit.checked = chk.checked;
        renderChrome();
      });
    });

    host.querySelectorAll('[data-stg-del]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.stagingItems = state.stagingItems.filter(x => x.id !== btn.dataset.stgDel);
        renderActiveSector();
      });
    });

    host.querySelectorAll('[data-stg-field]').forEach(inp => {
      const evName = inp.tagName === 'SELECT' ? 'change' : 'input';
      inp.addEventListener(evName, () => {
        const hit = state.stagingItems.find(x => x.id === inp.dataset.stgId);
        if (hit) hit[inp.dataset.stgField] = inp.value;
      });
    });

    host.querySelector('[data-ai-act="commit-staging"]')?.addEventListener('click', () => {
      const chosen = state.stagingItems.filter(i => i.checked);
      if (!chosen.length) {
        notify('请先勾选至少 1 项要导入的草稿', true);
        return;
      }
      importStagingItemsIntoDraft(draft, chosen);
      state.stagingItems = state.stagingItems.filter(i => !i.checked);
      markDirty();
      state.activeSector = 'map';
      notify(`已将 ${chosen.length} 项审改后的草稿导入工程，现可在画布微调坐标`);
      renderActiveSector();
    });
  }

  function importStagingItemsIntoDraft(draft, items) {
    draft.places ||= [];
    draft.workbenchMaterials ||= [];
    const fallbackContainer = draft.places.find(p => p.id === (state.targetNodeForAi || state.selectedContainerId)) || draft.places.find(p => p.hasSubMap) || null;
    let lastCreatedPlaceId = null;

    // Pass 1: PLACE items first so SLICE items in the same batch can match newly created places by name!
    for (const item of items.filter(x => x.kind === 'PLACE')) {
      const id = reserveWorkPlaceId(draft);
      let parentId = null;
      if (item.parentRef) {
        const matchParent = draft.places.find(p => p.name === item.parentRef || p.id === item.parentRef);
        if (matchParent) parentId = matchParent.id;
      } else if (fallbackContainer) {
        parentId = fallbackContainer.id;
      }
      const parsedCond = parseHumanConditionText(item.cond || '');
      const exclusives = [];
      if (item.cond && (Object.keys(parsedCond.conditions).length || parsedCond.activationKeywords.length) && item.summary) {
        exclusives.push({
          id: reserveWorkExclusiveId(draft),
          title: `${item.name}·条件场景`,
          enabled: true,
          ...(Object.keys(parsedCond.conditions).length ? { conditions: parsedCond.conditions } : {}),
          ...(parsedCond.activationKeywords.length ? { activationKeywords: parsedCond.activationKeywords } : {}),
          body: cleanProseBody(item.body || item.summary),
        });
      }
      draft.places.push({
        id,
        name: cleanLabelField(item.name) || '新建地点',
        ...(item.origName ? { originalName: cleanLabelField(item.origName) } : {}),
        ...(item.alias ? { searchAliases: splitMultiValues(item.alias) } : {}),
        ...(item.fullNames ? { fullNames: splitMultiValues(item.fullNames) } : {}),
        type: cleanLabelField(item.category) || '具名地点',
        parentId,
        hasSubMap: Boolean(item.hasSubMap),
        ...(item.subMapTitle ? { subMapTitle: cleanLabelField(item.subMapTitle) } : {}),
        coordinates: item.geo ? { latitude: item.geo.latitude, longitude: item.geo.longitude } : null,
        subMapPos: {
          u: Number.isFinite(item.u) ? item.u : 0.5,
          v: Number.isFinite(item.v) ? item.v : 0.5,
        },
        summary: String(item.summary || '').trim() || (!cleanProseBody(item.body) ? '待补充简介' : ''),
        ...(cleanProseBody(item.body) ? { body: cleanProseBody(item.body) } : {}),
        defaultEnabled: true,
        ...(exclusives.length ? { exclusiveEntries: exclusives } : {}),
      });
      lastCreatedPlaceId = id;
    }

    // Pass 2: SLICE items attach to matching place (or targetNode / lastCreatedPlace / new host place)
    for (const item of items.filter(x => x.kind === 'SLICE')) {
      let hostPlace = null;
      if (item.parentRef) {
        hostPlace = draft.places.find(p => p.name === item.parentRef || p.id === item.parentRef);
      }
      if (!hostPlace && state.targetNodeForAi) {
        hostPlace = draft.places.find(p => p.id === state.targetNodeForAi);
      }
      if (!hostPlace && lastCreatedPlaceId) {
        hostPlace = draft.places.find(p => p.id === lastCreatedPlaceId);
      }
      if (!hostPlace && draft.places.length) {
        hostPlace = draft.places[draft.places.length - 1];
      }
      if (!hostPlace) {
        const newHostId = reserveWorkPlaceId(draft);
        hostPlace = {
          id: newHostId,
          name: cleanLabelField(item.parentRef) || '默认挂载地点',
          type: '具名地点',
          parentId: null,
          coordinates: null,
          subMapPos: { u: 0.5, v: 0.5 },
          summary: `${cleanLabelField(item.name)} 所属地点`,
          defaultEnabled: true,
          exclusiveEntries: [],
        };
        draft.places.push(hostPlace);
        lastCreatedPlaceId = newHostId;
      }
      hostPlace.exclusiveEntries ||= [];
      const parsed = parseHumanConditionText(item.cond || '');
      hostPlace.exclusiveEntries.push({
        id: reserveWorkExclusiveId(draft),
        title: cleanLabelField(item.name) || '专属场景',
        enabled: true,
        ...(Object.keys(parsed.conditions).length ? { conditions: parsed.conditions } : {}),
        ...(parsed.activationKeywords.length ? { activationKeywords: parsed.activationKeywords } : {}),
        body: cleanProseBody(item.body || item.summary || '待补充场景正文'),
      });
      lastCreatedPlaceId = hostPlace.id;
    }

    // Pass 3: MAT items -> workbenchMaterials
    for (const item of items.filter(x => x.kind === 'MAT')) {
      draft.workbenchMaterials.push({
        id: `wbmat_${Date.now().toString(36)}_${draft.workbenchMaterials.length + 1}`,
        ch: ['TN', 'IN', 'EX', 'EV'].includes(item.channel) ? item.channel : 'IN',
        branch: cleanLabelField(item.category || item.parentRef) || '本包通用支系',
        title: cleanLabelField(item.name) || '新建通用词条',
        cond: String(item.cond || '').trim(),
        body: cleanProseBody(item.body || item.summary || ''),
        ...(item.venues?.length ? { eventVenueNames: [...item.venues] } : {}),
      });
    }

    if (lastCreatedPlaceId) {
      state.selectedNodeId = lastCreatedPlaceId;
      const pl = draft.places.find(p => p.id === lastCreatedPlaceId);
      if (pl?.hasSubMap) state.selectedContainerId = pl.id;
      else if (pl?.parentId) state.selectedContainerId = pl.parentId;
    }
    syncSelectionForDraft(draft);
  }

  // ===========================================================================
  // Sector 2: 📦 挑拣目录 (4-Channel Read-Only Picker)
  // ===========================================================================
  let pickerRenderSeq = 0;
  async function renderPickerPanel() {
    const seq = ++pickerRenderSeq;
    const host = panel('picker');
    const draft = currentDraft();
    const packs = await sourcePicker.listPacks(state.pickerCategory);
    if (seq !== pickerRenderSeq || state.activeSector !== 'picker') return;

    state.pickerPacks = packs;
    if (!packs.some(p => p.id === state.pickerSelectedPackId)) {
      state.pickerSelectedPackId = packs[0]?.id || '';
    }
    const activePack = packs.find(p => p.id === state.pickerSelectedPackId) || null;
    const rawEntries = activePack
      ? await sourcePicker.loadPackEntries(activePack.id, { searchQuery: state.pickerSearch })
      : [];
    if (seq !== pickerRenderSeq || state.activeSector !== 'picker') return;

    const q = state.pickerSearch.trim().toLowerCase();
    const filtered = q
      ? rawEntries.filter(e => e.title.toLowerCase().includes(q) || e.body.toLowerCase().includes(q) || (e.summary || '').toLowerCase().includes(q))
      : rawEntries;
    const visibleEntries = filtered.slice(0, 250);
    state.pickerEntries = visibleEntries;

    if (!state.pickerPreviewEntry || !visibleEntries.some(e => e.id === state.pickerPreviewEntry.id)) {
      state.pickerPreviewEntry = visibleEntries[0] || null;
    }
    const prev = state.pickerPreviewEntry;
    const targetContainer = draft?.places?.find(p => p.id === state.selectedContainerId && p.hasSubMap) || null;

    const roots = [
      ['official-mat', '① 官方通用词条库'],
      ['region-poi', '② 已装地区资料包'],
      ['author-work', '③ 已装他人作品包'],
      ['personal-save', '④ 我的个人存档'],
    ];

    withPreservedScrollAndFocus(host, () => {
      host.innerHTML = `
      <div class="wb-pkg-roots" role="tablist" aria-label="挑拣目录四路来源">
        ${roots.map(([cat, label]) => `
          <button type="button" role="tab" class="wb-pkg-root-btn" data-pk-cat="${cat}" aria-selected="${state.pickerCategory === cat}">
            <span class="wb-pkg-dot"></span><span>${label}</span>
          </button>
        `).join('')}
      </div>

      <div class="wb-picker-grid">
        <!-- 左列：资料包清单 -->
        <div class="wb-picker-col" style="background:var(--wb-surface-alt);">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <span class="wb-label" style="margin:0;">选择来源资料包</span>
            <span class="wb-help">${packs.length} 个包可读</span>
          </div>
          <div class="wb-scroll" style="flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:7px;padding-right:2px;">
            ${packs.length ? packs.map(p => {
              const pickedInPack = [...state.pickedMap.values()].filter(x => x.sourcePackId === p.id).length;
              return `
                <button type="button" class="wb-pack-item ${p.id === state.pickerSelectedPackId ? 'is-active' : ''}" data-pk-select="${esc(p.id)}">
                  <div style="font-size:14px;font-weight:700;color:var(--wb-ink);overflow-wrap:anywhere;">${esc(p.title)}</div>
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;width:100%;">
                    <span class="wb-help">${esc(p.badge)}</span>
                    ${pickedInPack ? `<span class="wb-badge">已勾 ${pickedInPack}</span>` : ''}
                  </div>
                </button>
              `;
            }).join('') : `<div class="wb-card wb-help" style="text-align:center;">此通道当前暂无已安装的外部包。</div>`}
          </div>
        </div>

        <!-- 中列：包内单条列表与一键清空搜索 -->
        <div class="wb-picker-col" style="background:var(--wb-panel);">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <strong style="font-size:14.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(activePack?.title || '条目列表')}</strong>
            <div style="display:flex;gap:5px;flex:none;">
              <button type="button" class="wb-btn" data-pk-act="select-visible" style="min-height:28px;padding:2px 8px;">全选本列表</button>
              <button type="button" class="wb-btn" data-pk-act="clear-pack" style="min-height:28px;padding:2px 8px;">清空本包</button>
            </div>
          </div>

          <div class="wb-search-wrap" style="flex:none;">
            <input type="text" data-pk-el="search" value="${esc(state.pickerSearch)}" placeholder="搜索本包条目名称、简介或正文关键词…" />
            ${state.pickerSearch ? `<button type="button" class="wb-search-clear" data-pk-act="clear-search" aria-label="清空搜索" title="一键清空搜索">✕</button>` : ''}
          </div>

          <div class="wb-scroll" data-pk-el="entryList" style="flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:7px;padding-right:2px;">
            ${visibleEntries.length ? visibleEntries.map(e => {
              const checked = state.pickedMap.has(e.id);
              const isPrev = prev?.id === e.id;
              return `
                <div class="wb-entry-row ${isPrev ? 'is-previewing' : ''}" data-pk-row="${esc(e.id)}">
                  <input type="checkbox" data-pk-chk="${esc(e.id)}" ${checked ? 'checked' : ''} aria-label="勾选 ${esc(e.title)}" />
                  <div class="wb-entry-main">
                    <div class="wb-entry-title">${esc(e.title)}</div>
                    <div class="wb-entry-sub">${esc(e.kind)}${e.cond ? ` · ${esc(e.cond)}` : ''}</div>
                  </div>
                </div>
              `;
            }).join('') : `<div class="wb-help" style="padding:20px;text-align:center;">未找到匹配条目</div>`}
          </div>
          ${filtered.length > visibleEntries.length ? `<div class="wb-help">共匹配 ${filtered.length} 条，当前展示前 ${visibleEntries.length} 条（可输入关键词精准筛选）</div>` : ''}
        </div>

        <!-- 右列：全文预览与拷入工程 -->
        <div class="wb-picker-col" style="background:var(--wb-paper);justify-content:space-between;">
          <div class="wb-scroll" style="flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:10px;padding-right:2px;">
            <div class="wb-card">
              ${prev ? `
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <span class="wb-badge">${esc(prev.kind)}</span>
                  <span class="wb-stat-green">常驻正文 ${(prev.body || '').length} 字${prev.exclusiveEntries?.length ? ` · 专属词条 ${prev.exclusiveEntries.length} 条` : ''}</span>
                </div>
                <h3 style="margin:8px 0 4px;font-size:16px;font-weight:700;">${esc(prev.title)}${prev.origName ? ` <span class="wb-help">（原名：${esc(prev.origName)}）</span>` : ''}</h3>
                ${prev.summary ? `<div class="wb-help" style="margin-bottom:8px;">简介：${esc(prev.summary)}</div>` : ''}
                <div style="padding-top:8px;border-top:1px solid var(--wb-line);font-size:14.5px;line-height:1.74;white-space:pre-wrap;">${esc(prev.body || '（此条仅含空间信息与简介，拷入后可补充常驻正文）')}</div>
              ` : `<div class="wb-help">点击中列任意条目即可在此预览完整原文。</div>`}
            </div>

            <div class="wb-card" style="padding:11px;">
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
                <span class="wb-label" style="margin:0;">跨包已勾选清单</span>
                <span class="wb-badge">已选 ${state.pickedMap.size} 条</span>
              </div>
              <div class="wb-scroll" style="max-height:135px;overflow-y:auto;display:flex;flex-direction:column;gap:5px;">
                ${state.pickedMap.size ? [...state.pickedMap.values()].map(item => `
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 8px;border-radius:4px;border:1px solid var(--wb-line);background:var(--wb-editor-bg);font-size:13px;">
                    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">✓ [${esc(item.kind)}] ${esc(item.title)}</span>
                    <button type="button" class="wb-btn" data-pk-rm="${esc(item.id)}" style="min-height:24px;padding:0 6px;font-size:13px;">移除</button>
                  </div>
                `).join('') : `<div class="wb-help">尚未勾选条目</div>`}
              </div>
            </div>
          </div>

          <div class="wb-card" style="padding:12px;flex:none;display:flex;flex-direction:column;gap:8px;">
            <div class="wb-help">
              拷入后成为独立副本（自动换发 <code>@work</code> 正式号，不伤原库与个人存档），地点默认挂入 <b>${esc(targetContainer ? targetContainer.name : '工程顶层')}</b> 并自动写入来源致谢。
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <button type="button" class="wb-return-btn" data-wb-act="return-map">◂ 返回画布</button>
              <button type="button" class="wb-btn wb-btn-primary ${state.pickedMap.size ? 'is-next-cue' : ''}" data-pk-act="confirm-copy" ${state.pickedMap.size ? '' : 'disabled'}>拷入所选 ${state.pickedMap.size} 条至工程 ➔</button>
            </div>
          </div>
        </div>
      </div>
    `;

      bindPickerEvents(host);
    });
  }

  function bindPickerEvents(host) {
    host.querySelectorAll('[data-pk-cat]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.pickerCategory = btn.dataset.pkCat;
        state.pickerSelectedPackId = '';
        state.pickerSearch = '';
        void renderPickerPanel();
      });
    });

    host.querySelectorAll('[data-pk-select]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.pickerSelectedPackId = btn.dataset.pkSelect;
        state.pickerPreviewEntry = null;
        void renderPickerPanel();
      });
    });

    const searchInp = host.querySelector('[data-pk-el="search"]');
    let searchTimer = null;
    const commitPickerSearch = () => {
      state.pickerSearch = searchInp.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { void renderPickerPanel(); }, 180);
    };
    searchInp?.addEventListener('input', e => {
      if (e.isComposing) return;
      commitPickerSearch();
    });
    searchInp?.addEventListener('compositionend', commitPickerSearch);
    searchInp?.addEventListener('keydown', e => {
      if (e.key === 'Escape' && state.pickerSearch) {
        e.stopPropagation();
        state.pickerSearch = '';
        void renderPickerPanel();
      }
    });
    host.querySelector('[data-pk-act="clear-search"]')?.addEventListener('click', () => {
      state.pickerSearch = '';
      void renderPickerPanel();
    });

    host.querySelectorAll('[data-pk-row]').forEach(row => {
      row.addEventListener('click', e => {
        if (e.target.matches('input[type="checkbox"]')) return;
        const hit = state.pickerEntries.find(x => x.id === row.dataset.pkRow);
        if (hit) {
          state.pickerPreviewEntry = hit;
          void renderPickerPanel();
        }
      });
    });

    host.querySelectorAll('[data-pk-chk]').forEach(chk => {
      chk.addEventListener('change', () => {
        const hit = state.pickerEntries.find(x => x.id === chk.dataset.pkChk);
        if (!hit) return;
        if (chk.checked) state.pickedMap.set(hit.id, hit);
        else state.pickedMap.delete(hit.id);
        state.pickerPreviewEntry = hit;
        renderChrome();
        void renderPickerPanel();
      });
    });

    host.querySelector('[data-pk-act="select-visible"]')?.addEventListener('click', () => {
      for (const e of state.pickerEntries) state.pickedMap.set(e.id, e);
      renderChrome();
      void renderPickerPanel();
    });

    host.querySelector('[data-pk-act="clear-pack"]')?.addEventListener('click', () => {
      for (const [k, v] of state.pickedMap.entries()) {
        if (v.sourcePackId === state.pickerSelectedPackId) state.pickedMap.delete(k);
      }
      renderChrome();
      void renderPickerPanel();
    });

    host.querySelectorAll('[data-pk-rm]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.pickedMap.delete(btn.dataset.pkRm);
        renderChrome();
        void renderPickerPanel();
      });
    });

    host.querySelector('[data-pk-act="confirm-copy"]')?.addEventListener('click', () => {
      const draft = currentDraft();
      const entries = [...state.pickedMap.values()];
      if (!entries.length || !draft) return;
      const targetParentId = draft.places.some(p => p.id === state.selectedContainerId && p.hasSubMap)
        ? state.selectedContainerId
        : null;
      const { copiedPlaceIds, copiedMaterialIds } = copyPickedEntriesToDraft(draft, entries, { targetParentId });
      state.pickedMap.clear();
      markDirty();

      if (copiedPlaceIds.length) state.selectedNodeId = copiedPlaceIds[copiedPlaceIds.length - 1];
      if (copiedMaterialIds.length && !copiedPlaceIds.length) state.selectedMaterialId = copiedMaterialIds[0];

      if (state.jumpedFromAiGuide) {
        state.jumpedFromAiGuide = false;
        state.activeSector = 'ai';
        state.aiSubMode = 'workspace';
        notify(`已拷入 ${entries.length} 条独立副本并登记致谢，已带回 AI 参谋继续`);
      } else {
        state.activeSector = copiedPlaceIds.length ? 'map' : 'materials';
        notify(`已拷入 ${entries.length} 条独立副本（地点 ${copiedPlaceIds.length} · 词条 ${copiedMaterialIds.length}）`);
      }
      renderActiveSector();
    });
  }

  // ===========================================================================
  // Sector 3: 🗺 画布空间 (Spatial Tree + 0~1 Multi-Layer WebP Canvas + Editor)
  // ===========================================================================
  function renderMapPanel() {
    const host = panel('map');
    const draft = currentDraft();
    if (!draft) return;
    syncSelectionForDraft(draft);

    const places = draft.places || [];
    const withdrawnSet = new Set(draft.withdrawnPlaceIds || []);
    const activeContainer = places.find(p => p.id === state.selectedContainerId && p.hasSubMap) || null;
    const selectedNode = places.find(p => p.id === state.selectedNodeId) || places[0] || null;
    if (selectedNode) state.selectedNodeId = selectedNode.id;

    // Build tree hierarchy
    const byParent = new Map();
    const knownIds = new Set(places.map(p => p.id));
    for (const p of places) {
      const parentKey = (p.parentId && knownIds.has(p.parentId)) ? p.parentId : '__root__';
      if (!byParent.has(parentKey)) byParent.set(parentKey, []);
      byParent.get(parentKey).push(p);
    }

    const q = state.treeQuery.trim().toLowerCase();
    const treeRowsHtml = [];
    const visitedTree = new Set();
    function walkTree(parentKey, depth) {
      for (const node of byParent.get(parentKey) || []) {
        if (visitedTree.has(node.id)) continue;
        visitedTree.add(node.id);
        const matches = !q
          || String(node.name || '').toLowerCase().includes(q)
          || String(node.type || '').toLowerCase().includes(q)
          || String(node.id || '').toLowerCase().includes(q);
        if (matches) {
          const childrenCount = (byParent.get(node.id) || []).length;
          const isSel = selectedNode?.id === node.id;
          const isCurCanvas = activeContainer?.id === node.id;
          const isOfficialPatch = isOfficialPlaceNumber(node.id);
          const shortBadge = isOfficialPatch ? `补丁·${node.id}` : (node.id.split('/').pop() || '点位');
          const exLen = node.exclusiveEntries?.length || 0;
          const bodyLen = (node.body || '').length;
          treeRowsHtml.push(`
            <div class="wb-tree-row ${isSel ? 'is-selected' : ''}" data-map-select="${esc(node.id)}" style="padding-left:${10 + Math.min(depth, 5) * 14}px;">
              <div class="wb-tree-copy">
                <div class="wb-tree-name">
                  ${node.hasSubMap ? SVG_ICONS.sheet : SVG_ICONS.pin}
                  <span>${esc(node.name || `官方点位 ${node.id}`)}</span>
                </div>
                <div class="wb-tree-meta">
                  ${esc(node.type || (isOfficialPatch ? '官方点位覆写' : '具名地点'))}${bodyLen ? ` · ${bodyLen}字` : ''}${exLen ? ` · 词条${exLen}` : ''}
                </div>
              </div>
              ${node.hasSubMap
                ? `<button type="button" class="wb-drill-btn ${isCurCanvas ? 'is-current' : ''}" data-map-drill="${esc(node.id)}">${isCurCanvas ? '当前图' : `进图 ${childrenCount} ▸`}</button>`
                : `<span class="wb-badge wb-badge-muted" style="min-width:78px;justify-content:center;">${esc(shortBadge)}</span>`
              }
            </div>
          `);
        }
        walkTree(node.id, depth + 1);
      }
    }
    walkTree('__root__', 0);

    // Breadcrumb chain for active canvas container
    const crumbChain = [];
    let curCrumb = activeContainer;
    const seenCrumb = new Set();
    while (curCrumb && !seenCrumb.has(curCrumb.id)) {
      seenCrumb.add(curCrumb.id);
      crumbChain.unshift(curCrumb);
      curCrumb = curCrumb.parentId ? places.find(p => p.id === curCrumb.parentId) : null;
    }

    // Sibling / child floor switcher
    const buildingRoot = activeContainer?.parentId
      ? (places.find(p => p.id === activeContainer.parentId && p.hasSubMap) || activeContainer)
      : activeContainer;
    const siblingFloors = buildingRoot
      ? [buildingRoot, ...places.filter(p => p.parentId === buildingRoot.id && p.hasSubMap)]
      : places.filter(p => p.hasSubMap);

    // Pins shown on current canvas: children of activeContainer, OR top-level nodes when at root stage
    const canvasPins = activeContainer
      ? places.filter(p => p.parentId === activeContainer.id)
      : places.filter(p => !p.parentId || !knownIds.has(p.parentId));

    const canvasTitle = activeContainer
      ? (activeContainer.subMapTitle || `${activeContainer.name} · 子底图`)
      : `${draft.title} · 总览主舞台`;
    const customImgSrc = activeContainer?.subMapImage || '';

    // Container options for parent select (avoid self & descendants)
    const descendants = new Set();
    if (selectedNode) {
      const collectDesc = id => {
        for (const ch of byParent.get(id) || []) {
          if (!descendants.has(ch.id)) { descendants.add(ch.id); collectDesc(ch.id); }
        }
      };
      collectDesc(selectedNode.id);
    }
    const parentCandidates = selectedNode
      ? places.filter(p => p.id !== selectedNode.id && !descendants.has(p.id))
      : [];
    const externalOfficialParent = (selectedNode?.parentId && !knownIds.has(selectedNode.parentId)) ? selectedNode.parentId : '';

    withPreservedScrollAndFocus(host, () => {
      host.innerHTML = `
      <div class="wb-canvas-layout">
        <!-- 左栏：空间地点目录树 -->
        <aside class="wb-tree-pane">
          <div style="padding:10px 12px;border-bottom:1px solid var(--wb-line);background:var(--wb-panel);display:flex;flex-direction:column;gap:8px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
              <strong style="font-size:15px;">空间地点目录树</strong>
              <div style="display:flex;gap:4px;">
                ${draft.packKind !== 'standalone-board' ? `<button type="button" class="wb-btn" data-map-act="add-official-patch" style="min-height:27px;padding:2px 7px;font-size:13px;" title="按官方五位编号添加稀疏补丁或撤下隐藏">＋官方补丁</button>` : ''}
                <button type="button" class="wb-btn wb-btn-soft" data-map-act="create-root-node" style="min-height:27px;padding:2px 8px;font-size:13px;">＋新建点位</button>
              </div>
            </div>
            <div class="wb-search-wrap" style="flex:none;">
              <input type="text" data-map-el="treeSearch" value="${esc(state.treeQuery)}" placeholder="搜索地点名称、分类或编号…" />
              ${state.treeQuery ? `<button type="button" class="wb-search-clear" data-map-act="clear-tree-search" aria-label="清空搜索">✕</button>` : ''}
            </div>
          </div>

          <div class="wb-scroll" data-map-el="treeScroll" style="flex:1;min-height:0;overflow-y:auto;">
            ${treeRowsHtml.join('') || `<div class="wb-help" style="padding:22px 14px;text-align:center;">尚无空间节点，可点击上方「＋新建点位」或在画布开启「② 连点快建」落钉创建。</div>`}
            ${withdrawnSet.size ? `
              <div style="padding:8px 10px;border-top:1px solid var(--wb-line);background:var(--wb-danger-soft);">
                <div style="font-size:13px;font-weight:700;color:var(--wb-danger);margin-bottom:4px;">已声明撤下隐藏的外部/官方点位（${withdrawnSet.size}）</div>
                <div style="display:flex;flex-wrap:wrap;gap:5px;">
                  ${[...withdrawnSet].map(wid => `
                    <span class="wb-badge" style="background:var(--wb-panel);color:var(--wb-danger);border-color:var(--wb-danger);">
                      ${esc(wid)}
                      <button type="button" data-map-unwithdraw="${esc(wid)}" style="border:0;background:transparent;color:inherit;cursor:pointer;padding:0 2px;font-weight:700;" title="取消撤下并恢复显示">✕</button>
                    </span>
                  `).join('')}
                </div>
              </div>
            ` : ''}
          </div>

          <div style="padding:8px 12px;border-top:1px solid var(--wb-line);background:var(--wb-panel);">
            <div class="wb-help" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc((draft.credits || []).join(' · '))}">
              来源致谢：${esc((draft.credits || []).join(' · ') || '纯原创自建')}
            </div>
          </div>
        </aside>

        <!-- 中栏：0~1 比例坐标多层 WebP 画布（仅留①选点防误移、②连点快建） -->
        <div class="wb-stage-pane" ${state.formExpanded ? 'hidden' : ''}>
          <div class="wb-stage-bar">
            <div style="display:flex;align-items:center;gap:6px;min-width:0;flex:1;">
              ${activeContainer ? `<button type="button" class="wb-return-btn" data-map-act="step-up-canvas" style="min-height:27px;padding:2px 9px;">◂ 上级图层</button>` : ''}
              <div class="wb-crumb-scroll wb-scroll" data-map-el="crumbScroll">
                <div style="display:inline-flex;align-items:center;gap:4px;">
                  <button type="button" class="wb-crumb-btn ${!activeContainer ? 'is-current' : ''}" data-map-crumb="__root__">${esc(draft.title)}</button>
                  ${crumbChain.map((c, idx) => `
                    <span class="wb-help">▸</span>
                    <button type="button" class="wb-crumb-btn ${idx === crumbChain.length - 1 ? 'is-current' : ''}" data-map-crumb="${esc(c.id)}">${esc(c.name)}</button>
                  `).join('')}
                </div>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex:none;">
              <label class="wb-btn" style="min-height:29px;padding:3px 9px;cursor:pointer;" title="上传图片自动转为纯英文数字扁平名 .webp 存入 /user/files/，界面保留中文图幅名">
                <span>换 WebP 底图</span>
                <input type="file" accept="image/*" data-map-el="uploadSubmapInput" hidden />
              </label>
              ${customImgSrc ? `<button type="button" class="wb-btn" data-map-act="clear-submap-img" style="min-height:29px;padding:3px 9px;">恢复示意</button>` : ''}
              <button type="button" class="wb-btn" data-map-act="toggle-right-pane" style="min-height:29px;padding:3px 9px;">${state.splitFormOpen ? '收起右栏 ▸' : '◂ 展开右栏'}</button>
            </div>
          </div>

          <div class="wb-stage-subbar">
            <div style="display:flex;align-items:center;gap:6px;">
              <button type="button" class="wb-btn ${state.canvasTool === 'select' ? 'wb-btn-primary' : ''}" data-map-tool="select" style="min-height:29px;">① 选点防误移</button>
              <button type="button" class="wb-btn ${state.canvasTool === 'quickpin' ? 'wb-btn-primary' : ''}" data-map-tool="quickpin" style="min-height:29px;">② 连点快建</button>
            </div>
            <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
              ${siblingFloors.length > 0 ? `<span class="wb-help" style="font-weight:600;">子底图切换：</span>` : ''}
              ${siblingFloors.slice(0, 8).map(f => `
                <button type="button" class="wb-btn ${activeContainer?.id === f.id ? 'wb-btn-soft' : ''}" data-map-drill="${esc(f.id)}" style="min-height:26px;padding:2px 8px;font-size:13px;">${esc(f.subMapTitle || f.name)}</button>
              `).join('')}
            </div>
          </div>

          <div class="wb-canvas-well">
            <div class="wb-canvas-board ${state.canvasTool === 'quickpin' ? 'is-quickpin' : ''}" data-map-el="canvasBoard">
              ${customImgSrc
                ? `<img class="wb-canvas-img" src="${esc(customImgSrc)}" alt="${esc(canvasTitle)}" />`
                : `<div class="wb-canvas-svg">${makeBlueprintFloorSvg(canvasTitle, state.theme)}</div>`
              }
              <div class="wb-canvas-pins" data-map-el="pinsHost">
                ${canvasPins.map(pin => {
                  const u = Number.isFinite(pin.subMapPos?.u) ? pin.subMapPos.u : 0.5;
                  const v = Number.isFinite(pin.subMapPos?.v) ? pin.subMapPos.v : 0.5;
                  const isSel = selectedNode?.id === pin.id;
                  return `
                    <button type="button" class="wb-pin ${isSel ? 'is-selected' : ''} ${pin.hasSubMap ? 'is-submap' : ''}"
                      data-pin-id="${esc(pin.id)}"
                      style="left:${(u * 100).toFixed(2)}%;top:${(v * 100).toFixed(2)}%;"
                      title="${esc(pin.name)}${pin.hasSubMap ? '（双击进入子底图）' : ''}">
                      <span class="wb-pin-dot"></span>
                      <span class="wb-pin-label">${esc(pin.name || pin.id)}</span>
                    </button>
                  `;
                }).join('')}
              </div>

              <div class="wb-quickpin-popover" data-map-el="quickPinBox" ${state.pendingPinPos ? '' : 'hidden'}
                style="${state.pendingPinPos ? `left:${state.pendingPinPos.px}px;top:${state.pendingPinPos.py}px;` : ''}">
                <div class="wb-label" style="margin:0;">在落点新建节点（归属：${esc(activeContainer ? activeContainer.name : '工程顶层')}）</div>
                <input type="text" data-map-el="quickPinName" placeholder="输入房间、店铺或楼层名称（回车创建）…" />
                <label style="display:flex;align-items:center;gap:7px;font-size:13px;cursor:pointer;">
                  <input type="checkbox" data-map-el="quickPinSubmap" style="width:15px;height:15px;" />
                  <span>设为带独立子底图的容器（如 B2 层）</span>
                </label>
                <div style="display:flex;justify-content:flex-end;gap:6px;">
                  <button type="button" class="wb-btn" data-map-act="quickpin-cancel">取消</button>
                  <button type="button" class="wb-btn wb-btn-primary" data-map-act="quickpin-confirm">落钉创建</button>
                </div>
              </div>
            </div>
          </div>

          <div class="wb-stage-bar" style="border-top:1px solid var(--wb-line);border-bottom:0;">
            <span class="wb-help">${state.canvasTool === 'quickpin' ? '② 连点快建：单击画布任意位置即可落钉新建节点（支持回车连续创建）' : '① 选点防误移：仅当前选中的高亮图钉可拖动调整位置，双击带框容器图钉进入子底图'}</span>
            <span class="wb-help" data-map-el="coordReadout" style="font-family:var(--wb-font-mono);font-variant-numeric:tabular-nums;flex:none;">
              ${selectedNode?.subMapPos ? `u:${Number(selectedNode.subMapPos.u).toFixed(3)}, v:${Number(selectedNode.subMapPos.v).toFixed(3)}` : 'u:0.500, v:0.500'}
            </span>
          </div>
        </div>

        <!-- 右栏：点位全字段与专属条件词条调序编辑器 -->
        <div class="wb-form-pane ${state.formExpanded ? 'is-expanded' : ''}" ${!state.splitFormOpen && !state.formExpanded ? 'hidden' : ''}>
          ${selectedNode ? renderPlaceFormMarkup(draft, selectedNode, parentCandidates, externalOfficialParent, activeContainer) : `
            <div style="padding:36px 20px;text-align:center;" class="wb-help">
              请从左侧目录树选择一个节点，或点击「＋新建点位」开始编辑。
            </div>
          `}
        </div>
      </div>
    `;

    // Auto-stick horizontal breadcrumb scroll to rightmost latest hierarchy level (前置第三关)
    const crumbScroll = host.querySelector('[data-map-el="crumbScroll"]');
    if (crumbScroll) {
      hostWin.requestAnimationFrame(() => { crumbScroll.scrollLeft = crumbScroll.scrollWidth; });
    }
      if (state.pendingPinPos) {
        host.querySelector('[data-map-el="quickPinName"]')?.focus();
      }
      bindMapEvents(host);
    });
  }

  function renderPlaceFormMarkup(draft, node, parentCandidates, externalOfficialParent, activeContainer) {
    const isOfficial = isOfficialPlaceNumber(node.id);
    const exclusives = node.exclusiveEntries || [];
    const geoLat = Number.isFinite(node.coordinates?.latitude) ? node.coordinates.latitude : '';
    const geoLng = Number.isFinite(node.coordinates?.longitude) ? node.coordinates.longitude : '';

    return `
      <div style="padding:10px 14px;border-bottom:1px solid var(--wb-line);background:var(--wb-surface-alt);display:flex;flex-direction:column;gap:7px;flex:none;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <strong style="font-size:16px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(node.name || `官方补丁 ${node.id}`)}</strong>
          <span class="wb-badge wb-badge-muted" style="font-family:var(--wb-font-mono);">${esc(node.id)}</span>
        </div>
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;">
          <div style="display:flex;flex-wrap:wrap;gap:5px;">
            <button type="button" class="wb-btn wb-btn-soft" data-form-act="add-child-here" style="min-height:28px;padding:2px 8px;">＋建下属子点</button>
            <button type="button" class="wb-btn" data-form-act="ask-ai-expand" style="min-height:28px;padding:2px 8px;">让 AI 扩写此点</button>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:5px;">
            <button type="button" class="wb-btn ${state.formExpanded ? 'wb-return-btn' : ''}" data-form-act="toggle-expand" style="min-height:28px;padding:2px 8px;">${state.formExpanded ? '◂ 恢复同屏' : '展开写稿'}</button>
            <button type="button" class="wb-btn" data-form-act="clean-prose" style="min-height:28px;padding:2px 8px;">净稿</button>
            ${isOfficial
              ? `<button type="button" class="wb-btn wb-btn-danger" data-form-act="withdraw-official" style="min-height:28px;padding:2px 8px;">撤下隐藏</button>`
              : `<button type="button" class="wb-btn wb-btn-danger" data-form-act="delete-node" style="min-height:28px;padding:2px 8px;">删除节点</button>`
            }
          </div>
        </div>
      </div>

      <div class="wb-scroll" style="flex:1;min-height:0;overflow-y:auto;padding:12px 14px;display:flex;flex-direction:column;gap:12px;">
        <div class="wb-card" style="display:flex;flex-direction:column;gap:10px;">
          <div class="wb-card-title" style="margin:0;">名称规则、V3.1 分类与归属</div>
          <div class="wb-grid-2">
            <label>
              <span class="wb-label">表面名${isOfficial ? '（选填覆写）' : '（必填 · 显示与激活）'}</span>
              <input type="text" data-node-field="name" value="${esc(node.name || '')}" style="width:100%;font-weight:700;" />
            </label>
            <label>
              <span class="wb-label">原名留档（仅备查 · 绝不搜激）</span>
              <input type="text" data-node-field="originalName" value="${esc(node.originalName || '')}" placeholder="异文原名留档" style="width:100%;" />
            </label>
            <label>
              <span class="wb-label">著名别名（逗号分隔 · 搜激双通）</span>
              <input type="text" data-node-field="searchAliases" value="${esc((node.searchAliases || []).join('、'))}" placeholder="无则留空" style="width:100%;" />
            </label>
            <label>
              <span class="wb-label">V3.1 分类</span>
              <input type="text" list="wbV3TypeList" data-node-field="type" value="${esc(node.type || '')}" placeholder="选择或输入分类…" style="width:100%;" />
            </label>
            <label>
              <span class="wb-label">完整激活名（叠加生效）</span>
              <input type="text" data-node-field="fullNames" value="${esc((node.fullNames || []).join('、'))}" placeholder="留空默认表面名生效" style="width:100%;" />
            </label>
            <label>
              <span class="wb-label">上级容器归属（本工程内）</span>
              <select data-node-field="parentId" style="width:100%;">
                <option value="">（工程顶层 / 挂接下方官方父点位）</option>
                ${parentCandidates.map(c => `<option value="${esc(c.id)}" ${node.parentId === c.id ? 'selected' : ''}>${esc(c.name || c.id)}</option>`).join('')}
              </select>
            </label>
          </div>

          ${draft.packKind !== 'standalone-board' ? `
            <div style="padding-top:8px;border-top:1px solid var(--wb-line);display:flex;flex-direction:column;gap:8px;">
              <div class="wb-grid-2">
                <label>
                  <span class="wb-label">挂接官方上级五位编号（选填）</span>
                  <div style="display:flex;gap:5px;">
                    <input type="text" data-node-field="externalParentId" value="${esc(externalOfficialParent)}" placeholder="如 03K9A" style="width:100%;" />
                    <button type="button" class="wb-btn" data-form-act="use-mainmap-selected-parent" title="将主地图当前选中的官方地点设为上级">取主图选中</button>
                  </div>
                </label>
                <div>
                  <span class="wb-label">室外主地图经纬度（室内子点留空）</span>
                  <div style="display:flex;gap:5px;">
                    <input type="text" data-node-el="latInput" value="${esc(geoLat)}" placeholder="纬度 lat" style="width:50%;" />
                    <input type="text" data-node-el="lngInput" value="${esc(geoLng)}" placeholder="经度 lng" style="width:50%;" />
                    <button type="button" class="wb-btn wb-btn-soft" data-form-act="pick-on-main-map" title="暂时切到主地图点选真实坐标并自动带回">主图选点</button>
                  </div>
                </div>
              </div>
            </div>
          ` : ''}

          <div style="padding-top:8px;border-top:1px solid var(--wb-line);display:flex;flex-direction:column;gap:8px;">
            <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">
              <label style="display:inline-flex;align-items:center;gap:7px;font-size:13.5px;font-weight:700;cursor:pointer;">
                <input type="checkbox" data-node-field="hasSubMap" ${node.hasSubMap ? 'checked' : ''} style="width:16px;height:16px;" />
                <span>设为「子底图容器」（可上传独立平面图并下辖子房间）</span>
              </label>
              ${node.hasSubMap && activeContainer?.id !== node.id ? `<button type="button" class="wb-btn wb-btn-soft" data-map-drill="${esc(node.id)}" style="min-height:27px;padding:2px 9px;">进入此子底图 ▸</button>` : ''}
            </div>
            ${node.hasSubMap ? `
              <label>
                <span class="wb-label">中文图幅显示名（底层 WebP 自动转纯英文数字扁平文件名）</span>
                <input type="text" data-node-field="subMapTitle" value="${esc(node.subMapTitle || '')}" placeholder="例：地下二层 · 环形核心设施层平面图" style="width:100%;" />
              </label>
            ` : ''}
          </div>
        </div>

        <div class="wb-card" style="display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:7px;border-bottom:1px solid var(--wb-line);">
            <strong style="font-size:15px;color:var(--wb-accent);">一句话简介与常驻独立正文</strong>
            <span class="wb-stat-green" data-node-el="charCounter">常驻正文 ${(node.body || '').length} 字 · 简介 ${(node.summary || '').length} 字</span>
          </div>
          <label>
            <span class="wb-label">一句话简介（周边同级参照时附带）</span>
            <input type="text" data-node-field="summary" value="${esc(node.summary || '')}" style="width:100%;" />
          </label>
          <label>
            <span class="wb-label">常驻独立正文（角色身处该地点时完整展开）</span>
            <textarea rows="6" data-node-field="body" style="width:100%;">${esc(node.body || '')}</textarea>
          </label>
        </div>

        <div class="wb-card" style="display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:7px;border-bottom:1px solid var(--wb-line);">
            <div>
              <strong style="font-size:15px;color:var(--wb-accent);">点位专属条件词条（共 ${exclusives.length} 条 · ↑/↓ 调整顺序）</strong>
              <div class="wb-help">标题支持「短标题·后台备注」，圆点后备注不会发给聊天模型</div>
            </div>
            <button type="button" class="wb-btn wb-btn-soft" data-form-act="add-slice">＋新增词条</button>
          </div>

          <div style="display:flex;flex-direction:column;gap:8px;">
            ${exclusives.length ? exclusives.map((ex, idx) => {
              const displayTitle = String(ex.title || '专属词条').split('·')[0].trim();
              const condSummary = formatConditionSummary(ex.conditions, state.sliceRawConds.get(ex.id) || '');
              if (state.editingSliceId === ex.id) {
                return `
                  <div style="padding:10px;border-radius:6px;border:1.5px solid var(--wb-accent);background:var(--wb-editor-bg);display:flex;flex-direction:column;gap:7px;">
                    <div style="display:flex;align-items:center;justify-content:space-between;">
                      <span class="wb-badge">编辑第 #${idx + 1} 条（${esc(ex.id.split('/').pop())}）</span>
                      <div style="display:flex;gap:5px;">
                        <button type="button" class="wb-btn wb-btn-danger" data-slice-del="${esc(ex.id)}" style="min-height:26px;padding:2px 8px;">删除</button>
                        <button type="button" class="wb-btn wb-btn-primary" data-slice-done="${esc(ex.id)}" style="min-height:26px;padding:2px 9px;">完成</button>
                      </div>
                    </div>
                    <input type="text" data-slice-id="${esc(ex.id)}" data-slice-field="title" value="${esc(ex.title || '')}" placeholder="短标题·后台备注" />
                    <input type="text" data-slice-id="${esc(ex.id)}" data-slice-field="cond" value="${esc(condSummary === '满足条件时触发' ? '' : condSummary)}" placeholder="自然中文条件，如：6月-8月 · 19:00-02:00 · 雨 · 触发词：停电" />
                    <textarea rows="3" data-slice-id="${esc(ex.id)}" data-slice-field="body">${esc(ex.body || '')}</textarea>
                  </div>
                `;
              }
              return `
                <div style="padding:9px 11px;border-radius:6px;border:1px solid var(--wb-line);background:var(--wb-surface-alt);display:flex;flex-direction:column;gap:5px;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                    <div style="min-width:0;">
                      <strong style="font-size:13.5px;color:var(--wb-accent);">#${idx + 1} [${esc(displayTitle)}]</strong>
                      <span class="wb-help" style="margin-left:6px;">${esc(condSummary)}</span>
                    </div>
                    <div style="display:flex;gap:4px;flex:none;">
                      <button type="button" class="wb-btn" data-slice-edit="${esc(ex.id)}" style="min-height:25px;padding:1px 7px;">编辑</button>
                      <button type="button" class="wb-btn" data-slice-move="${idx}" data-slice-dir="-1" ${idx === 0 ? 'disabled' : ''} style="min-height:25px;padding:1px 7px;" aria-label="上移词条">↑</button>
                      <button type="button" class="wb-btn" data-slice-move="${idx}" data-slice-dir="1" ${idx === exclusives.length - 1 ? 'disabled' : ''} style="min-height:25px;padding:1px 7px;" aria-label="下移词条">↓</button>
                    </div>
                  </div>
                  <div style="font-size:14px;line-height:1.62;white-space:pre-wrap;">${esc(ex.body || '')}</div>
                </div>
              `;
            }).join('') : `<div class="wb-help" style="padding:14px;text-align:center;border:1px dashed var(--wb-control-line);border-radius:6px;">暂无专属条件词条，可点右上「＋新增词条」添加。</div>`}
          </div>
        </div>
      </div>
    `;
  }

  function bindMapEvents(host) {
    const draft = currentDraft();
    if (!draft) return;

    const treeSearch = host.querySelector('[data-map-el="treeSearch"]');
    const commitTreeSearch = () => {
      state.treeQuery = treeSearch.value;
      renderMapPanel();
    };
    treeSearch?.addEventListener('input', e => {
      if (e.isComposing) return;
      commitTreeSearch();
    });
    treeSearch?.addEventListener('compositionend', commitTreeSearch);
    treeSearch?.addEventListener('keydown', e => {
      if (e.key === 'Escape' && state.treeQuery) {
        e.stopPropagation();
        state.treeQuery = '';
        renderMapPanel();
      }
    });
    host.querySelector('[data-map-act="clear-tree-search"]')?.addEventListener('click', () => {
      state.treeQuery = '';
      renderMapPanel();
    });

    host.querySelectorAll('[data-map-select]').forEach(row => {
      row.addEventListener('click', e => {
        if (e.target.closest('[data-map-drill]')) return;
        const nid = row.dataset.mapSelect;
        const node = draft.places.find(p => p.id === nid);
        if (!node) return;
        state.selectedNodeId = node.id;
        state.editingSliceId = null;
        if (node.parentId && draft.places.some(p => p.id === node.parentId && p.hasSubMap)) {
          state.selectedContainerId = node.parentId;
        }
        if (!state.splitFormOpen) state.splitFormOpen = true;
        renderMapPanel();
      });
    });

    host.querySelectorAll('[data-map-drill]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const cid = btn.dataset.mapDrill;
        state.selectedContainerId = cid;
        state.selectedNodeId = cid;
        state.pendingPinPos = null;
        renderMapPanel();
      });
    });

    host.querySelectorAll('[data-map-crumb]').forEach(btn => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.mapCrumb;
        state.selectedContainerId = cid === '__root__' ? null : cid;
        if (cid !== '__root__') state.selectedNodeId = cid;
        state.pendingPinPos = null;
        renderMapPanel();
      });
    });

    host.querySelector('[data-map-act="step-up-canvas"]')?.addEventListener('click', () => {
      const cur = draft.places.find(p => p.id === state.selectedContainerId);
      const parentContainer = cur?.parentId ? draft.places.find(p => p.id === cur.parentId && p.hasSubMap) : null;
      state.selectedContainerId = parentContainer ? parentContainer.id : null;
      if (parentContainer) state.selectedNodeId = parentContainer.id;
      state.pendingPinPos = null;
      renderMapPanel();
    });

    host.querySelector('[data-map-act="create-root-node"]')?.addEventListener('click', () => {
      const newId = reserveWorkPlaceId(draft);
      const parentId = draft.places.some(p => p.id === state.selectedContainerId && p.hasSubMap) ? state.selectedContainerId : null;
      draft.places.push({
        id: newId,
        name: `新地点 ${draft.places.length + 1}`,
        type: '具名地点',
        parentId,
        hasSubMap: false,
        coordinates: null,
        subMapPos: { u: 0.5, v: 0.5 },
        summary: '请填写一句话简介',
        defaultEnabled: true,
      });
      state.selectedNodeId = newId;
      state.splitFormOpen = true;
      markDirty();
      renderActiveSector();
    });

    host.querySelector('[data-map-act="add-official-patch"]')?.addEventListener('click', async () => {
      const selectedOnMain = ui?.state?.selected;
      const defaultCode = (selectedOnMain?.id && isOfficialPlaceNumber(selectedOnMain.id)) ? selectedOnMain.id : '';
      const ans = await askWorkbenchModal({
        title: '添加官方地点补丁或撤下记录',
        message: '请输入要在本补充包中改写简介/正文或撤下隐藏的五位官方地点编号：',
        inputLabel: '官方五位地点编号',
        inputValue: defaultCode,
        inputPlaceholder: '例：03K9A 或 00120',
        choices: [
          { id: 'cancel', label: '取消' },
          { id: 'ok', label: '加入工程', primary: true },
        ],
      });
      if (ans.id !== 'ok') return;
      const code = String(ans.value || '').trim().toUpperCase();
      if (!code) return;
      if (!isOfficialPlaceNumber(code)) {
        notify('请输入有效的五位官方地点编号（00004 至 TZZZZ，不含个人 U0000 私号）', true);
        return;
      }
      let existing = draft.places.find(p => p.id === code);
      if (!existing) {
        draft.withdrawnPlaceIds = (draft.withdrawnPlaceIds || []).filter(id => id !== code);
        existing = {
          id: code,
          summary: selectedOnMain?.id === code ? (selectedOnMain.summary || '官方点位自定义简介覆写') : '官方点位自定义简介覆写',
        };
        draft.places.push(existing);
      }
      state.selectedNodeId = code;
      state.splitFormOpen = true;
      markDirty();
      renderActiveSector();
    });

    host.querySelectorAll('[data-map-unwithdraw]').forEach(btn => {
      btn.addEventListener('click', () => {
        const wid = btn.dataset.mapUnwithdraw;
        draft.withdrawnPlaceIds = (draft.withdrawnPlaceIds || []).filter(id => id !== wid);
        markDirty();
        renderActiveSector();
      });
    });

    host.querySelector('[data-map-act="toggle-right-pane"]')?.addEventListener('click', () => {
      state.splitFormOpen = !state.splitFormOpen;
      if (!state.splitFormOpen) state.formExpanded = false;
      renderMapPanel();
    });

    host.querySelectorAll('[data-map-tool]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.canvasTool = btn.dataset.mapTool;
        state.pendingPinPos = null;
        renderMapPanel();
      });
    });

    // Sub-map WebP upload (converts to flat ASCII .webp -> /api/files/upload)
    const uploadInp = host.querySelector('[data-map-el="uploadSubmapInput"]');
    uploadInp?.addEventListener('change', async () => {
      const file = uploadInp.files?.[0];
      if (!file) return;
      let targetContainer = draft.places.find(p => p.id === state.selectedContainerId && p.hasSubMap);
      if (!targetContainer) {
        const sel = draft.places.find(p => p.id === state.selectedNodeId);
        if (sel) {
          sel.hasSubMap = true;
          state.selectedContainerId = sel.id;
          targetContainer = sel;
        } else {
          const newId = reserveWorkPlaceId(draft);
          targetContainer = {
            id: newId,
            name: draft.title.replace(/[《》]/gu, '') || '主舞台总区',
            type: '区域容器',
            parentId: null,
            hasSubMap: true,
            subMapTitle: file.name.replace(/\.[^.]+$/u, ''),
            coordinates: null,
            subMapPos: { u: 0.5, v: 0.5 },
            summary: '主舞台子底图容器',
            defaultEnabled: true,
          };
          draft.places.push(targetContainer);
          state.selectedContainerId = newId;
          state.selectedNodeId = newId;
        }
      }
      try {
        const uploaded = await convertAndUploadSubmapWebp(file, {
          authorId: draft.authorId,
          workId: draft.workId,
          context: bridge.context,
          fetcher: bridge.fetcher,
        });
        targetContainer.subMapImage = uploaded.url || uploaded.dataUrl;
        if (!targetContainer.subMapTitle) {
          targetContainer.subMapTitle = file.name.replace(/\.[^.]+$/u, '');
        }
        markDirty();
        notify(`已转换为高画质扁平 WebP（${uploaded.filename}），中文图幅名已保留`);
        renderMapPanel();
      } catch (err) {
        notify(`底图上传转换失败：${err.message || err}`, true);
      }
    });

    host.querySelector('[data-map-act="clear-submap-img"]')?.addEventListener('click', () => {
      const targetContainer = draft.places.find(p => p.id === state.selectedContainerId && p.hasSubMap);
      if (targetContainer) {
        delete targetContainer.subMapImage;
        markDirty();
        renderMapPanel();
      }
    });

    // Canvas Board Interactions: Select / Safe Drag (6px threshold) / Double-click Drill / Quickpin
    const boardEl = host.querySelector('[data-map-el="canvasBoard"]');
    const coordReadout = host.querySelector('[data-map-el="coordReadout"]');

    host.querySelectorAll('[data-pin-id]').forEach(pinEl => {
      const pid = pinEl.dataset.pinId;
      pinEl.addEventListener('dblclick', e => {
        e.stopPropagation();
        const node = draft.places.find(p => p.id === pid);
        if (node?.hasSubMap) {
          state.selectedContainerId = node.id;
          state.selectedNodeId = node.id;
          renderMapPanel();
        }
      });

      pinEl.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        e.stopPropagation();
        const node = draft.places.find(p => p.id === pid);
        if (!node) return;

        // Only already-selected pin is draggable in 'select' mode (① 选点防误移!)
        if (state.selectedNodeId !== pid || state.canvasTool !== 'select') {
          state.selectedNodeId = pid;
          state.editingSliceId = null;
          renderMapPanel();
          return;
        }

        const startX = e.clientX;
        const startY = e.clientY;
        let dragging = false;
        const rect = boardEl.getBoundingClientRect();

        const onMove = ev => {
          const dx = ev.clientX - startX;
          const dy = ev.clientY - startY;
          if (!dragging && Math.hypot(dx, dy) < 6) return;
          dragging = true;
          const u = Number(Math.min(0.96, Math.max(0.04, (ev.clientX - rect.left) / rect.width)).toFixed(4));
          const v = Number(Math.min(0.94, Math.max(0.06, (ev.clientY - rect.top) / rect.height)).toFixed(4));
          node.subMapPos = { u, v };
          pinEl.style.left = `${(u * 100).toFixed(2)}%`;
          pinEl.style.top = `${(v * 100).toFixed(2)}%`;
          if (coordReadout) coordReadout.textContent = `u:${u.toFixed(3)}, v:${v.toFixed(3)}`;
        };
        const onUp = () => {
          hostWin.removeEventListener('pointermove', onMove);
          hostWin.removeEventListener('pointerup', onUp);
          if (dragging) markDirty();
        };
        hostWin.addEventListener('pointermove', onMove);
        hostWin.addEventListener('pointerup', onUp);
      });
    });

    boardEl?.addEventListener('click', e => {
      if (state.canvasTool !== 'quickpin') return;
      if (e.target.closest('[data-pin-id], [data-map-el="quickPinBox"]')) return;
      const rect = boardEl.getBoundingClientRect();
      const u = Number(Math.min(0.94, Math.max(0.06, (e.clientX - rect.left) / rect.width)).toFixed(4));
      const v = Number(Math.min(0.92, Math.max(0.08, (e.clientY - rect.top) / rect.height)).toFixed(4));
      const px = Math.min(Math.max(14, e.clientX - rect.left - 120), Math.max(14, rect.width - 302));
      const py = Math.min(Math.max(14, e.clientY - rect.top + 10), Math.max(14, rect.height - 165));
      state.pendingPinPos = { u, v, px, py };
      renderMapPanel();
    });

    const commitQuickPin = () => {
      const nameInp = host.querySelector('[data-map-el="quickPinName"]');
      const name = cleanLabelField(nameInp?.value);
      if (!name || !state.pendingPinPos) return;
      const hasSubMap = Boolean(host.querySelector('[data-map-el="quickPinSubmap"]')?.checked);
      const newId = reserveWorkPlaceId(draft);
      const parentId = draft.places.some(p => p.id === state.selectedContainerId && p.hasSubMap) ? state.selectedContainerId : null;
      draft.places.push({
        id: newId,
        name,
        type: hasSubMap ? '楼层平面' : '室内节点',
        parentId,
        hasSubMap,
        coordinates: null,
        subMapPos: { u: state.pendingPinPos.u, v: state.pendingPinPos.v },
        summary: `${name}（待补充简介）`,
        defaultEnabled: true,
      });
      state.selectedNodeId = newId;
      state.pendingPinPos = null;
      markDirty();
      renderActiveSector();
    };

    host.querySelector('[data-map-act="quickpin-confirm"]')?.addEventListener('click', commitQuickPin);
    host.querySelector('[data-map-act="quickpin-cancel"]')?.addEventListener('click', () => {
      state.pendingPinPos = null;
      renderMapPanel();
    });
    host.querySelector('[data-map-el="quickPinName"]')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); commitQuickPin(); }
      if (e.key === 'Escape') { e.stopPropagation(); state.pendingPinPos = null; renderMapPanel(); }
    });

    // Right Form Events
    const node = draft.places.find(p => p.id === state.selectedNodeId);
    if (!node) return;

    const updateCharCount = () => {
      const cnt = host.querySelector('[data-node-el="charCounter"]');
      if (cnt) cnt.textContent = `常驻正文 ${(node.body || '').length} 字 · 简介 ${(node.summary || '').length} 字`;
    };

    host.querySelectorAll('[data-node-field]').forEach(inp => {
      const field = inp.dataset.nodeField;
      const evName = (inp.type === 'checkbox' || inp.tagName === 'SELECT') ? 'change' : 'input';
      inp.addEventListener(evName, () => {
        if (field === 'hasSubMap') {
          node.hasSubMap = inp.checked;
          markDirty();
          renderMapPanel();
          return;
        }
        if (field === 'parentId') {
          node.parentId = inp.value || null;
          markDirty();
          renderMapPanel();
          return;
        }
        if (field === 'externalParentId') {
          const val = inp.value.trim().toUpperCase();
          if (!val) {
            if (node.parentId && !draft.places.some(p => p.id === node.parentId)) node.parentId = null;
          } else if (isOfficialPlaceNumber(val) || isWorkPlaceId(val)) {
            node.parentId = val;
          }
          markDirty();
          return;
        }
        if (field === 'searchAliases' || field === 'fullNames') {
          node[field] = splitMultiValues(inp.value);
          markDirty();
          return;
        }
        node[field] = inp.value;
        updateCharCount();
        markDirty();
        if (field === 'name' || field === 'type' || field === 'subMapTitle') {
          // Sync pin label & header without losing input focus!
          const pinLbl = host.querySelector(`[data-pin-id="${CSS.escape(node.id)}"] .wb-pin-label`);
          if (pinLbl && field === 'name') pinLbl.textContent = node.name || node.id;
        }
      });
      if (field === 'name' || field === 'type' || field === 'subMapTitle') {
        inp.addEventListener('blur', () => renderMapPanel());
      }
    });

    const syncGeoInputs = () => {
      const latRaw = host.querySelector('[data-node-el="latInput"]')?.value.trim();
      const lngRaw = host.querySelector('[data-node-el="lngInput"]')?.value.trim();
      if (!latRaw && !lngRaw) {
        node.coordinates = null;
      } else {
        const lat = Number(latRaw);
        const lng = Number(lngRaw);
        if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
          node.coordinates = { latitude: lat, longitude: lng };
        }
      }
      markDirty();
    };
    host.querySelector('[data-node-el="latInput"]')?.addEventListener('change', syncGeoInputs);
    host.querySelector('[data-node-el="lngInput"]')?.addEventListener('change', syncGeoInputs);

    host.querySelector('[data-form-act="use-mainmap-selected-parent"]')?.addEventListener('click', () => {
      const sel = ui?.state?.selected;
      if (!sel?.id || !isOfficialPlaceNumber(sel.id)) {
        notify('请先在主地图点选一个官方地点或生活带，再点击「取主图选中」', true);
        return;
      }
      node.parentId = sel.id;
      if (!node.coordinates && Number.isFinite(sel.coordinates?.latitude) && Number.isFinite(sel.coordinates?.longitude)) {
        node.coordinates = { latitude: sel.coordinates.latitude, longitude: sel.coordinates.longitude };
      }
      markDirty();
      notify(`已挂接主地图上级「${sel.name || sel.id}」`);
      renderMapPanel();
    });

    host.querySelector('[data-form-act="pick-on-main-map"]')?.addEventListener('click', async () => {
      if (!ui?.beginPositionPick) {
        notify('当前环境未挂载主地图选点器，可直接填写经纬度', true);
        return;
      }
      cleanupMainMapPick?.();
      shell.hidden = true;
      await bridge.open?.({ offerTour: false });
      const prevDraft = ui.state.placeEditor;
      const prevRender = ui.placeEditor?.render;
      let restored = false;
      const restorePickState = () => {
        if (restored) return;
        restored = true;
        ui.state.placeEditor = prevDraft;
        if (ui.placeEditor) ui.placeEditor.render = prevRender;
        cleanupMainMapPick = null;
      };
      cleanupMainMapPick = restorePickState;
      const tempDraft = {
        id: node.id,
        isNew: true,
        values: {
          name: node.name || '工作台地点',
          parentId: node.parentId || null,
          coordinates: node.coordinates ? { ...node.coordinates } : null,
        },
        snapshot: { values: { name: node.name || '工作台地点' } },
      };
      ui.state.placeEditor = tempDraft;
      if (ui.placeEditor) {
        ui.placeEditor.render = () => {
          if (!tempDraft.picker) {
            if (tempDraft.values.coordinates) {
              node.coordinates = {
                latitude: tempDraft.values.coordinates.latitude,
                longitude: tempDraft.values.coordinates.longitude,
              };
              markDirty();
              notify(`已从主地图带回真实坐标：${node.coordinates.latitude.toFixed(5)}, ${node.coordinates.longitude.toFixed(5)}`);
            }
            restorePickState();
            shell.hidden = false;
            renderMapPanel();
          }
        };
      }
      await ui.beginPositionPick(tempDraft.values.coordinates);
    });

    host.querySelector('[data-form-act="add-child-here"]')?.addEventListener('click', () => {
      node.hasSubMap = true;
      state.selectedContainerId = node.id;
      state.canvasTool = 'quickpin';
      state.formExpanded = false;
      markDirty();
      notify(`已进入「${node.name || node.id}」子底图并开启连点快建，单击图面即可落钉下属子点`);
      renderMapPanel();
    });

    host.querySelector('[data-form-act="ask-ai-expand"]')?.addEventListener('click', () => {
      state.targetNodeForAi = node.id;
      state.activeSector = 'ai';
      state.aiSubMode = 'workspace';
      notify(`已将「${node.name || node.id}」设为 AI 参谋扩写目标`);
      renderActiveSector();
    });

    host.querySelector('[data-form-act="toggle-expand"]')?.addEventListener('click', () => {
      state.formExpanded = !state.formExpanded;
      state.splitFormOpen = true;
      renderActiveSector();
    });

    host.querySelector('[data-form-act="clean-prose"]')?.addEventListener('click', e => {
      node.body = cleanProseBody(node.body || '');
      node.summary = cleanLabelField(node.summary || '');
      markDirty();
      renderMapPanel();
      const btn = panel('map').querySelector('[data-form-act="clean-prose"]');
      flashFeedback(btn || e.currentTarget, '✓ 已净稿');
    });

    host.querySelector('[data-form-act="withdraw-official"]')?.addEventListener('click', () => {
      draft.withdrawnPlaceIds = [...new Set([...(draft.withdrawnPlaceIds || []), node.id])];
      draft.places = draft.places.filter(p => p.id !== node.id);
      state.selectedNodeId = draft.places[0]?.id || null;
      markDirty();
      notify(`已将官方点位 ${node.id} 记入本包撤下隐藏列表`);
      renderActiveSector();
    });

    host.querySelector('[data-form-act="delete-node"]')?.addEventListener('click', () => {
      for (const ch of draft.places) {
        if (ch.parentId === node.id) ch.parentId = node.parentId || null;
      }
      draft.places = draft.places.filter(p => p.id !== node.id);
      if (state.selectedContainerId === node.id) state.selectedContainerId = node.parentId || null;
      state.selectedNodeId = draft.places[0]?.id || null;
      markDirty();
      notify(`已从工程移除节点「${node.name || node.id}」`);
      renderActiveSector();
    });

    host.querySelector('[data-form-act="add-slice"]')?.addEventListener('click', () => {
      node.exclusiveEntries ||= [];
      const exId = reserveWorkExclusiveId(draft);
      state.sliceRawConds.set(exId, '19:00-23:30');
      node.exclusiveEntries.push({
        id: exId,
        title: '新时段场景·后台备注',
        enabled: true,
        conditions: { startTime: '19:00', endTime: '23:30' },
        body: '在此填写满足条件时触发的环境细节正文。',
      });
      state.editingSliceId = exId;
      markDirty();
      renderMapPanel();
    });

    host.querySelectorAll('[data-slice-edit]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.editingSliceId = btn.dataset.sliceEdit;
        renderMapPanel();
      });
    });

    host.querySelectorAll('[data-slice-done]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.editingSliceId = null;
        renderMapPanel();
      });
    });

    host.querySelectorAll('[data-slice-del]').forEach(btn => {
      btn.addEventListener('click', () => {
        node.exclusiveEntries = (node.exclusiveEntries || []).filter(x => x.id !== btn.dataset.sliceDel);
        state.editingSliceId = null;
        markDirty();
        renderMapPanel();
      });
    });

    host.querySelectorAll('[data-slice-move]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.sliceMove);
        const targetIdx = idx + Number(btn.dataset.sliceDir);
        const list = node.exclusiveEntries || [];
        if (targetIdx < 0 || targetIdx >= list.length) return;
        [list[idx], list[targetIdx]] = [list[targetIdx], list[idx]];
        markDirty();
        renderMapPanel();
      });
    });

    host.querySelectorAll('[data-slice-field]').forEach(inp => {
      inp.addEventListener('input', () => {
        const ex = (node.exclusiveEntries || []).find(x => x.id === inp.dataset.sliceId);
        if (!ex) return;
        const f = inp.dataset.sliceField;
        if (f === 'cond') {
          state.sliceRawConds.set(ex.id, inp.value);
          const parsed = parseHumanConditionText(inp.value);
          ex.conditions = parsed.conditions;
          if (parsed.activationKeywords.length) ex.activationKeywords = parsed.activationKeywords;
          else delete ex.activationKeywords;
        } else {
          ex[f] = inp.value;
        }
        markDirty();
      });
    });
  }

  // ===========================================================================
  // Sector 4: 📄 通用词条 (4-Channel Filter + Search + Prose & Venue Editor)
  // ===========================================================================
  function renderMaterialsPanel() {
    const host = panel('materials');
    const draft = currentDraft();
    if (!draft) return;
    draft.workbenchMaterials ||= [];

    const q = state.matSearch.trim().toLowerCase();
    const filtered = draft.workbenchMaterials.filter(m => {
      const chOk = state.matChannel === 'ALL' || (m.ch || 'TN') === state.matChannel;
      const qOk = !q
        || String(m.title || '').toLowerCase().includes(q)
        || String(m.branch || '').toLowerCase().includes(q)
        || String(m.body || '').toLowerCase().includes(q);
      return chOk && qOk;
    });

    const curMat = draft.workbenchMaterials.find(m => m.id === state.selectedMaterialId) || filtered[0] || null;
    if (curMat) state.selectedMaterialId = curMat.id;

    const channels = [
      ['ALL', '全部'],
      ['TN', 'TN气候'],
      ['IN', 'IN场馆'],
      ['EX', 'EX街区'],
      ['EV', 'EV节庆'],
    ];

    withPreservedScrollAndFocus(host, () => {
      host.innerHTML = `
      <div class="wb-materials-layout">
        <aside class="wb-materials-side">
          <div style="padding:12px;border-bottom:1px solid var(--wb-line);background:var(--wb-panel);display:flex;flex-direction:column;gap:8px;">
            <div style="display:flex;align-items:center;justify-content:space-between;">
              <strong style="font-size:15px;">本包独立通用词条</strong>
              <button type="button" class="wb-btn wb-btn-primary" data-mat-act="create" style="min-height:29px;padding:3px 10px;">＋新建词条</button>
            </div>
            <div class="wb-ch-pills">
              ${channels.map(([ch, lbl]) => `
                <button type="button" class="wb-btn ${state.matChannel === ch ? 'wb-btn-soft' : ''}" data-mat-ch="${ch}" style="min-height:28px;padding:2px 4px;font-size:13px;">${lbl}</button>
              `).join('')}
            </div>
            <div class="wb-search-wrap" style="flex:none;">
              <input type="text" data-mat-el="search" value="${esc(state.matSearch)}" placeholder="搜索词条标题、支系或正文…" />
              ${state.matSearch ? `<button type="button" class="wb-search-clear" data-mat-act="clear-search" aria-label="清空搜索">✕</button>` : ''}
            </div>
          </div>

          <div class="wb-scroll" style="flex:1;min-height:0;overflow-y:auto;">
            ${filtered.length ? filtered.map(m => `
              <div class="wb-tree-row ${curMat?.id === m.id ? 'is-selected' : ''}" data-mat-select="${esc(m.id)}">
                <div class="wb-tree-copy">
                  <div class="wb-tree-name"><span>${esc(m.title || '未命名词条')}</span></div>
                  <div class="wb-tree-meta"><span class="wb-badge" style="padding:0 5px;margin-right:4px;">${esc(m.ch || 'TN')}</span>${esc(m.branch || '通用支系')}</div>
                </div>
              </div>
            `).join('') : `<div class="wb-help" style="padding:24px 14px;text-align:center;">暂无通用词条，可点「＋新建词条」或从「挑拣目录」拷入副本。</div>`}
          </div>
        </aside>

        <div class="wb-scroll" style="flex:1;min-height:0;overflow-y:auto;padding:20px 24px;background:var(--wb-paper);">
          ${curMat ? `
            <div class="wb-card" style="max-width:780px;margin:0 auto;display:flex;flex-direction:column;gap:14px;padding:18px 20px;">
              <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding-bottom:10px;border-bottom:1px solid var(--wb-line);">
                <div>
                  <h2 style="margin:0;font-size:17px;font-weight:700;" data-mat-el="headerPreview">
                    ${esc(curMat.title)} <span class="wb-help">（进提示词标题：[${esc(String(curMat.title || '').split('·')[0].trim())}]）</span>
                  </h2>
                  <div class="wb-help" style="margin-top:2px;">独立封入本包的通用词条副本，修改不会改动外部公共词条库。</div>
                </div>
                <div style="display:flex;gap:6px;">
                  <button type="button" class="wb-btn" data-mat-act="clean">一键净稿</button>
                  <button type="button" class="wb-btn wb-btn-danger" data-mat-act="delete">删除副本</button>
                </div>
              </div>

              <div class="wb-grid-2">
                <label>
                  <span class="wb-label">所属通道</span>
                  <select data-mat-field="ch" style="width:100%;">
                    <option value="TN" ${curMat.ch === 'TN' ? 'selected' : ''}>TN · 天气与四季</option>
                    <option value="IN" ${curMat.ch === 'IN' ? 'selected' : ''}>IN · 场馆与店铺</option>
                    <option value="EX" ${curMat.ch === 'EX' ? 'selected' : ''}>EX · 街区与户外</option>
                    <option value="EV" ${curMat.ch === 'EV' ? 'selected' : ''}>EV · 节庆与活动</option>
                  </select>
                </label>
                <label>
                  <span class="wb-label">支系归档名</span>
                  <input type="text" data-mat-field="branch" value="${esc(curMat.branch || '')}" placeholder="例：天气与四季 / 山间夜雾" style="width:100%;" />
                </label>
                <label>
                  <span class="wb-label">词条标题（支持「展示名·后台备注」）</span>
                  <input type="text" data-mat-field="title" value="${esc(curMat.title || '')}" style="width:100%;font-weight:700;" />
                </label>
                <label>
                  <span class="wb-label">触发条件（时段 / 月份日期 / 天气 / 触发词）</span>
                  <input type="text" data-mat-field="cond" value="${esc(curMat.cond || '')}" placeholder="例：8月15日 · 19:00-21:30 · 晴/多云" style="width:100%;" />
                </label>
              </div>

              <label>
                <span class="wb-label">关联举办场地名称（选填 · EV 节庆在命中场地与日期时自动触发，多个用顿号分隔）</span>
                <input type="text" data-mat-field="eventVenueNames" value="${esc((curMat.eventVenueNames || []).join('、'))}" placeholder="例：山林别邸总区、芦之湖栈桥" style="width:100%;" />
              </label>

              <label>
                <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
                  <span class="wb-label" style="margin:0;">纯文本正文</span>
                  <span class="wb-stat-green" data-mat-el="bodyCount">正文 ${(curMat.body || '').length} 字</span>
                </div>
                <textarea rows="9" data-mat-field="body" style="width:100%;">${esc(curMat.body || '')}</textarea>
              </label>
            </div>
          ` : `
            <div class="wb-card" style="max-width:560px;margin:40px auto;text-align:center;padding:30px;">
              <strong style="font-size:15.5px;">尚未选中或创建本包通用词条</strong>
              <div class="wb-help" style="margin-top:6px;">点击左上角「＋新建词条」，或前往「挑拣目录」勾选天气、场馆、节庆词条拷入本包。</div>
            </div>
          `}
        </div>
      </div>
    `;

      bindMaterialsEvents(host, curMat);
    });
  }

  function bindMaterialsEvents(host, curMat) {
    const draft = currentDraft();
    host.querySelectorAll('[data-mat-ch]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.matChannel = btn.dataset.matCh;
        renderMaterialsPanel();
      });
    });

    const searchInp = host.querySelector('[data-mat-el="search"]');
    const commitMatSearch = () => {
      state.matSearch = searchInp.value;
      renderMaterialsPanel();
    };
    searchInp?.addEventListener('input', e => {
      if (e.isComposing) return;
      commitMatSearch();
    });
    searchInp?.addEventListener('compositionend', commitMatSearch);
    searchInp?.addEventListener('keydown', e => {
      if (e.key === 'Escape' && state.matSearch) {
        e.stopPropagation();
        state.matSearch = '';
        renderMaterialsPanel();
      }
    });
    host.querySelector('[data-mat-act="clear-search"]')?.addEventListener('click', () => {
      state.matSearch = '';
      renderMaterialsPanel();
    });

    host.querySelectorAll('[data-mat-select]').forEach(row => {
      row.addEventListener('click', () => {
        state.selectedMaterialId = row.dataset.matSelect;
        renderMaterialsPanel();
      });
    });

    host.querySelector('[data-mat-act="create"]')?.addEventListener('click', () => {
      const ch = state.matChannel === 'ALL' ? 'TN' : state.matChannel;
      const newMat = {
        id: `wbmat_${Date.now().toString(36)}_${draft.workbenchMaterials.length + 1}`,
        ch,
        branch: `${ch} · 本包自定义支系`,
        title: '新建通用词条·后台备注',
        cond: '全时段',
        body: '在此撰写本包独立生效的环境描写正文。',
      };
      draft.workbenchMaterials.push(newMat);
      state.selectedMaterialId = newMat.id;
      markDirty();
      renderActiveSector();
    });

    if (!curMat) return;

    host.querySelectorAll('[data-mat-field]').forEach(inp => {
      const f = inp.dataset.matField;
      const evName = inp.tagName === 'SELECT' ? 'change' : 'input';
      inp.addEventListener(evName, () => {
        if (f === 'eventVenueNames') {
          curMat.eventVenueNames = splitMultiValues(inp.value);
        } else {
          curMat[f] = inp.value;
        }
        const bc = host.querySelector('[data-mat-el="bodyCount"]');
        if (bc) bc.textContent = `正文 ${(curMat.body || '').length} 字`;
        const hp = host.querySelector('[data-mat-el="headerPreview"]');
        if (hp && f === 'title') {
          hp.innerHTML = `${esc(curMat.title)} <span class="wb-help">（进提示词标题：[${esc(String(curMat.title || '').split('·')[0].trim())}]）</span>`;
        }
        markDirty();
        if (f === 'ch') renderMaterialsPanel();
      });
      if (f === 'title' || f === 'branch') {
        inp.addEventListener('blur', () => renderMaterialsPanel());
      }
    });

    host.querySelector('[data-mat-act="clean"]')?.addEventListener('click', e => {
      curMat.body = cleanProseBody(curMat.body || '');
      markDirty();
      renderMaterialsPanel();
      const btn = panel('materials').querySelector('[data-mat-act="clean"]');
      flashFeedback(btn || e.currentTarget, '✓ 已净稿');
    });

    host.querySelector('[data-mat-act="delete"]')?.addEventListener('click', () => {
      draft.workbenchMaterials = draft.workbenchMaterials.filter(m => m.id !== curMat.id);
      state.selectedMaterialId = draft.workbenchMaterials[0]?.id || null;
      markDirty();
      renderActiveSector();
    });
  }

  // ===========================================================================
  // Export Preflight & Standard .zip Download Dialog
  // ===========================================================================
  function openExportDialog() {
    const draft = currentDraft();
    if (!draft) return;
    const preflight = runWorkbenchPreflight(draft);
    const bodyEl = exportDialog.querySelector('[data-wb-export="body"]');
    const dlBtn = exportDialog.querySelector('[data-wb-export="download"]');
    dlBtn.disabled = !preflight.ok;

    bodyEl.innerHTML = `
      <div class="wb-card" style="background:var(--wb-surface-alt);padding:12px 14px;">
        <div style="font-size:15.5px;font-weight:700;">
          ${esc(draft.title)} · <span style="color:var(--wb-accent);">${draft.packKind === 'standalone-board' ? '独立地区块 (standalone-board)' : '地区补充包 (board-addon)'}</span>
        </div>
        <div class="wb-help" style="margin-top:3px;">
          标识：<code>@${esc(draft.authorId)}/${esc(draft.workId)}</code> v${esc(draft.version)} ｜ 地点 ${preflight.stats.placeCount} 处（含 ${preflight.stats.subMapCount} 张子底图）｜ 专属词条 ${preflight.stats.exclusiveCount} 条 ｜ 通用词条 ${preflight.stats.materialCount} 篇
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:8px;">
        ${preflight.gates.map(gate => `
          <div style="padding:10px 12px;border-radius:6px;border:1px solid ${gate.ok ? 'var(--wb-line)' : 'var(--wb-warn)'};background:${gate.ok ? 'var(--wb-editor-bg)' : 'var(--wb-warn-soft)'};">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <strong style="font-size:14px;">${esc(gate.title)}</strong>
              <span class="wb-badge ${gate.ok ? 'wb-badge-ok' : 'wb-badge-warn'}">${esc(gate.badge)}</span>
            </div>
            ${gate.issues?.length ? `
              <ul style="margin:6px 0 0;padding-left:18px;font-size:13px;color:var(--wb-warn);">
                ${gate.issues.map(iss => `<li>${esc(iss)}</li>`).join('')}
              </ul>
            ` : ''}
            ${gate.credits?.length ? `
              <div class="wb-help" style="margin-top:5px;">自动附带致谢：${esc(gate.credits.join(' ； '))}</div>
            ` : ''}
          </div>
        `).join('')}
      </div>
    `;

    if (!exportDialog.open) exportDialog.showModal();
  }

  exportDialog.addEventListener('click', async e => {
    const act = e.target.closest('[data-wb-export]')?.dataset.wbExport;
    if (act === 'close') {
      exportDialog.close();
      return;
    }
    if (act === 'download') {
      const draft = currentDraft();
      if (!draft) return;
      const dlBtn = exportDialog.querySelector('[data-wb-export="download"]');
      dlBtn.disabled = true;
      try {
        await saveCurrentProject();
        const bundle = await buildWorkZipBundle(draft, {
          fetcher: bridge.fetcher,
          knownBoards,
        });
        const blob = new Blob([bundle.zipBytes], { type: 'application/zip' });
        const url = URL.createObjectURL(blob);
        const a = hostDoc.createElement('a');
        a.href = url;
        a.download = bundle.filename;
        hostDoc.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        exportDialog.close();
        notify(`已成功打包并下载发行文件：${bundle.filename}`);
      } catch (err) {
        dlBtn.disabled = false;
        notify(`打包失败：${err.message || err}`, true);
      }
    }
  });

  // ===========================================================================
  // Import Existing .json / .zip into Workbench for Iteration
  // ===========================================================================
  async function importWorkIntoWorkbench() {
    const input = hostDoc.createElement('input');
    input.type = 'file';
    input.accept = '.zip,.json,application/zip,application/json';
    input.hidden = true;
    const file = await new Promise(resolve => {
      const done = f => { input.remove(); resolve(f); };
      input.onchange = () => done(input.files?.[0] || null);
      input.oncancel = () => done(null);
      hostDoc.body.append(input);
      input.click();
    });
    if (!file) return;

    try {
      let placesFile = null;
      let fallbackMaterials = [];
      let isStandalone = false;
      if (/\.zip$/iu.test(file.name)) {
        const unpacked = await readWorkZipBundle(new Uint8Array(await file.arrayBuffer()));
        placesFile = unpacked.placesFile;
        isStandalone = Boolean(unpacked.mapFile || unpacked.creditsManifest?.packKind === 'standalone-board');
        if (unpacked.materialsFile?.fragments?.length) {
          const catMap = new Map((unpacked.materialsFile.categories || []).map(c => [c.id, c]));
          fallbackMaterials = unpacked.materialsFile.fragments.map((f, idx) => {
            const cat = catMap.get(f.categoryId);
            return {
              id: f.id || `wbmat_imp_${idx + 1}`,
              ch: cat?.layer || 'TN',
              branch: cat?.name || '导入支系',
              title: f.title || `词条_${idx + 1}`,
              cond: formatConditionSummary(f.conditions),
              ...(f.eventPreview?.placeNames?.length ? { eventVenueNames: [...f.eventPreview.placeNames] } : {}),
              body: f.body || '',
            };
          });
        }
      } else {
        placesFile = JSON.parse((await file.text()).replace(/^\uFEFF/u, ''));
      }
      if (placesFile?.format !== 'living-japan-author-places') {
        throw new Error('请选择作品地点 JSON 或工作台导出的 .zip 压缩包');
      }
      const importedDraft = {
        ...placesFile,
        mapId: boardMapId,
        targetBoardId: boardMapId,
        packKind: isStandalone || placesFile.packKind === 'standalone-board' ? 'standalone-board' : 'board-addon',
        places: placesFile.places || [],
        withdrawnPlaceIds: placesFile.withdrawnPlaceIds || [],
        credits: placesFile.credits || [],
        workbenchMaterials: placesFile.workbenchMaterials?.length ? placesFile.workbenchMaterials : fallbackMaterials,
      };
      const key = draftKeyOf(importedDraft.authorId, importedDraft.workId);
      if (state.projects.has(key)) {
        const overwriteAns = await askWorkbenchModal({
          title: '覆盖已有同名草稿',
          message: `工作台中已存在标识为 @${importedDraft.authorId}/${importedDraft.workId} 的工程《${state.projects.get(key)?.draft?.title || ''}》，是否用本次导入的文件覆盖它？`,
          choices: [
            { id: 'cancel', label: '取消' },
            { id: 'overwrite', label: '覆盖现有草稿', primary: true },
          ],
        });
        if (overwriteAns.id !== 'overwrite') return;
      }
      const alreadyPersisted = Boolean(bridge.workshop?.list?.().some(r => r.key === key));
      state.projects.set(key, { key, persistedInWorkshop: alreadyPersisted, preview: false, draft: importedDraft });
      state.activeKey = key;
      state.aiSubMode = 'workspace';
      state.activeSector = 'map';
      syncSelectionForDraft(importedDraft);
      await syncCopilotStateFromDraft(importedDraft);
      markDirty();
      await saveCurrentProject();
      notify(`已载入《${importedDraft.title}》到工作台，可直接修改或继续打包`);
      renderActiveSector();
    } catch (err) {
      notify(`导入草稿失败：${err.message || err}`, true);
    }
  }

  // ===========================================================================
  // Global Topbar Actions, Dragging & Esc Back Stack
  // ===========================================================================
  shell.addEventListener('click', async e => {
    const tabBtn = e.target.closest('[data-wb-tab]');
    if (tabBtn) {
      state.activeSector = tabBtn.dataset.wbTab;
      tabBtn.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      renderActiveSector();
      return;
    }

    const actBtn = e.target.closest('[data-wb-act]');
    if (!actBtn) return;
    const act = actBtn.dataset.wbAct;

    if (act === 'new-project') {
      if (state.aiBusy) stopActiveCopilotJob();
      persistCopilotFieldsOntoDraft(currentDraft());
      createUnsavedWizardProject();
      notify('已开启新作品零消耗参谋问卷');
      renderActiveSector();
    } else if (act === 'import-work-file') {
      if (state.aiBusy) stopActiveCopilotJob();
      persistCopilotFieldsOntoDraft(currentDraft());
      await importWorkIntoWorkbench();
    } else if (act === 'save-project') {
      await saveCurrentProject(actBtn);
    } else if (act === 'open-export') {
      openExportDialog();
    } else if (act === 'toggle-theme') {
      const next = state.theme === 'day' ? 'night' : 'day';
      state.theme = next;
      if (bridge.store?.update) {
        void bridge.store.update(data => {
          data.extensionUi = { ...(data.extensionUi || {}), theme: next };
          return data;
        });
      }
      renderActiveSector();
    } else if (act === 'toggle-fullscreen') {
      state.fullscreen = !state.fullscreen;
      renderChrome();
    } else if (act === 'return-ai') {
      state.jumpedFromAiGuide = false;
      state.activeSector = 'ai';
      state.aiSubMode = 'workspace';
      renderActiveSector();
    } else if (act === 'return-map') {
      state.jumpedFromAiGuide = false;
      state.formExpanded = false;
      state.activeSector = 'map';
      renderActiveSector();
    } else if (act === 'close-workbench') {
      await closeWorkbench();
    }
  });

  el('projectSelect')?.addEventListener('change', async e => {
    const nextKey = e.target.value;
    if (!state.projects.has(nextKey)) return;
    if (state.aiBusy) stopActiveCopilotJob();
    persistCopilotFieldsOntoDraft(currentDraft());
    state.activeKey = nextKey;
    const draft = currentDraft();
    syncSelectionForDraft(draft);
    await syncCopilotStateFromDraft(draft);
    state.aiSubMode = draft.places.length || draft.workbenchMaterials.length || draft.workbenchChecklist?.length ? 'workspace' : 'survey';
    if (state.livePreview) await syncLivePreview();
    renderActiveSector();
  });

  el('chkLivePreview')?.addEventListener('change', async e => {
    const rec = currentRecord();
    state.livePreview = e.target.checked;
    if (!state.livePreview && rec?.persistedInWorkshop && bridge.workshop?.setPreview) {
      await bridge.workshop.setPreview(rec.key, false).catch(() => {});
    } else if (state.livePreview && rec?.persistedInWorkshop && rec.draft?.packKind !== 'standalone-board' && bridge.workshop?.setPreview) {
      await bridge.workshop.setPreview(rec.key, true).catch(() => {});
    }
    await syncLivePreview();
    notify(state.livePreview
      ? '已开启主地图实时预览（可点右上「还原同屏」与主地图并排对照，绝不污染正式聊天）'
      : '已关闭主地图实时预览，主地图已恢复原状');
  });

  // Top Header 6px Smart Window Drag (no redundant grip button!)
  const dragBar = shell.querySelector('[data-wb-drag-bar]');
  dragBar?.addEventListener('pointerdown', e => {
    if (state.fullscreen || e.button !== 0) return;
    if (e.target.closest('button, select, input, label, [role="tablist"]')) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = state.winOffset.x;
    const origY = state.winOffset.y;
    let moving = false;

    const onMove = ev => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moving && Math.hypot(dx, dy) < 6) return;
      moving = true;
      state.winOffset.x = Math.max(-420, Math.min(420, origX + dx));
      state.winOffset.y = Math.max(-60, Math.min(360, origY + dy));
      shell.style.transform = `translate(${state.winOffset.x}px, ${state.winOffset.y}px)`;
    };
    const onUp = () => {
      hostWin.removeEventListener('pointermove', onMove);
      hostWin.removeEventListener('pointerup', onUp);
    };
    hostWin.addEventListener('pointermove', onMove);
    hostWin.addEventListener('pointerup', onUp);
  });

  // Hierarchical Esc Back Key (scoped to Workbench when side-by-side so SillyTavern host chat is never hijacked)
  const onHostKeyDown = e => {
    if (shell.hidden || exportDialog.open || hostDoc.querySelector('dialog[data-lj-workbench-dialog][open]')) return;
    const active = hostDoc.activeElement;
    if (!state.fullscreen && active && active !== hostDoc.body && !shell.contains(active)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      void saveCurrentProject(el('saveBtn'));
      return;
    }
    if (e.key !== 'Escape') return;
    if (state.pendingPinPos) {
      state.pendingPinPos = null;
      renderMapPanel();
      return;
    }
    if (state.jumpedFromAiGuide && state.activeSector === 'picker') {
      state.jumpedFromAiGuide = false;
      state.activeSector = 'ai';
      renderActiveSector();
      return;
    }
    if (state.activeSector === 'map' && state.formExpanded) {
      state.formExpanded = false;
      renderActiveSector();
      return;
    }
    if (state.activeSector !== 'map') {
      state.activeSector = 'map';
      renderActiveSector();
    }
  };
  hostWin.addEventListener('keydown', onHostKeyDown);

  const unsubscribeStore = bridge.store?.subscribe?.(() => {
    const nextTheme = resolveTheme();
    if (nextTheme !== state.theme) {
      state.theme = nextTheme;
      renderActiveSector();
    }
  });

  async function closeWorkbench({ force = false } = {}) {
    if (!force && state.dirty) {
      const ans = await askWorkbenchModal({
        title: '有未保存的修改',
        message: '当前作品工程还有尚未保存的内容，请选择关闭方式：',
        choices: [
          { id: 'cancel', label: '留在工作台' },
          { id: 'discard', label: '不保存直接关闭', danger: true },
          { id: 'save', label: '保存并关闭', primary: true },
        ],
      });
      if (ans.id === 'cancel') return false;
      if (ans.id === 'save') {
        const ok = await saveCurrentProject();
        if (!ok) return false;
      } else {
        state.dirty = false;
      }
    }
    if (state.aiBusy) stopActiveCopilotJob();
    cleanupMainMapPick?.();
    if (exportDialog.open) exportDialog.close();
    shell.hidden = true;
    return true;
  }

  function destroyWorkbench() {
    if (state.aiBusy) stopActiveCopilotJob();
    cleanupMainMapPick?.();
    void bridge.clearDraftPreviews?.();
    if (exportDialog.open) exportDialog.close();
    hostWin.removeEventListener('keydown', onHostKeyDown);
    unsubscribeStore?.();
    shell.remove();
    exportDialog.remove();
    activeInstances.delete(bridge);
  }

  const api = {
    shell,
    exportDialog,
    state,
    sourcePicker,
    show() {
      cleanupMainMapPick?.();
      shell.hidden = false;
      state.theme = resolveTheme();
      renderActiveSector();
    },
    close: closeWorkbench,
    destroy: destroyWorkbench,
    save: () => saveCurrentProject(el('saveBtn')),
  };

  activeInstances.set(bridge, api);
  bridge.workbenchInstance = api;
  bridge.openWorkbench = () => api.show();
  bridge.closeWorkbench = opts => opts?.force ? (destroyWorkbench(), true) : closeWorkbench(opts);

  await Promise.all([loadInitialProjects(), loadCharacterBlueWorldbook()]);
  renderActiveSector();
  return api;
}
