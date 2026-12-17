import { vaultName } from '../src/distribution.js';
// LJ-R60A-WORKBENCH: 独立作者制作台入口负责宿主接线、实例生命周期和分区调度。
// 按需懒加载并挂载于宿主页 body ([data-lj-workbench])，日常冷启动 0 字节开销。

import { BOARD_DEFINITIONS } from '../src/boards.js';
import { createWorkbenchSourcePicker } from '../src/workbench-picker.js';
import { readThemePreference } from '../src/ui-preferences.js';
import { esc, createWorkbenchShell, bindWorkbenchWindowDrag } from './workbench-shell.js';
import { createWorkbenchProjects } from './workbench-projects.js';
import { newProjectView, stagingWarning } from './workbench-project-session.js';
import { projectWritingSettings } from '../src/workbench-prose-style.js';
import { createWorkbenchCopilot } from './workbench-copilot-actions.js';
import { createWorkbenchLibraryPanels } from './workbench-library-panels.js';
import { createWorkbenchMap } from './workbench-map-actions.js';

const activeInstances = new WeakMap();

export async function openAuthorWorkbench({ bridge, ui } = {}) {
  if (!bridge) throw new Error('活点地图 桥接尚未就绪');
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

  const sourcePicker = createWorkbenchSourcePicker({
    baseUrl: new URL('../',import.meta.url),
    districtName: id => bridge.catalog?.get?.(id)?.name,
    fetcher: bridge.fetcher,
    baseline: bridge.baseline,
    readPersonalLibrary: () => bridge.session?.engine?.data.materialLibrary,
    sharedMaterialTransportFor: bridge.sharedMaterialTransportFor || (name => ({
      read: async () => {
        const r = await (bridge.fetcher || fetch)(`/user/files/${vaultName(name)}`, { cache: 'no-store' });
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
    ...newProjectView(),
    fullscreen: false,
    winOffset: { x: 0, y: 0 },
    activeSector: 'ai', // 'ai' | 'picker' | 'map' | 'materials'
    jumpedFromAiGuide: false,
    livePreview: false,

    projects: new Map(), // key -> { key, persistedInWorkshop, draft }
    activeKey: null,

    // Survey & Worldbook state
    surveyCustomText: '',
    surveyScaleLabel: '中型舞台（10～35 处点位与条件切片）',
    mountCharWorldbook: true,
    availableWorldbooks: [],
    mountWorkshopWorldbook: true,
    workshopWorldbookName: '',

    // Online Copilot, Checklist & Summary Approval state
    connectionProfiles: [],
    selectedProfileId: undefined,
    aiBusy: false,
    aiBusyLabel: '',
    aiAbortController: null,
    aiStreamingPreview: '',
    ...projectWritingSettings(),
    evalSummary: '',
    evalPackSuggestions: [],
    checklist: [],
    batchSize: 3,

    // Picker state
    pickerCategory: 'official-mat',
    pickerPacks: [],
    pickerSelectedPackId: '',
    pickerEntries: [],
    pickerSearch: '',
    pickerPreviewEntry: null,

    // Map & Canvas state
    treeQuery: '',
    canvasTool: 'select', // 'select' | 'quickpin'
    splitFormOpen: true,

    // Materials state
    matChannel: 'ALL',
    matSearch: '',
  };

  function resolveTheme() {
    const pref = readThemePreference(bridge.store?.read?.());
    if (pref === 'night') return 'night';
    if (pref === 'day') return 'day';
    return hostWin.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'night' : 'day';
  }
  state.theme = resolveTheme();

  const { shell, exportDialog, el, panel, askWorkbenchModal, cancelPrompts, notify } = createWorkbenchShell({ hostDoc, state });

  const {
    loadInitialProjects, createUnsavedWizardProject, currentRecord, currentDraft, pendingCount,
    flushJournal, scheduleJournal, removeJournal, closeJournal, attachSummaryBook,
    syncSelectionForDraft, resolveHostContext, refreshConnectionProfiles,
    refreshCharacterWorldbook, refreshWorkshopSummaryWorldbook, reconcileSubApiBindings, persistCopilotFieldsOntoDraft,
    syncCopilotStateFromDraft, syncLivePreview, saveCurrentProject,
    openExportDialog, importWorkIntoWorkbench, bindExportDialog,
  } = createWorkbenchProjects({
    state, bridge, boardMapId, hostWin, notify, syncSaveBeacon, renderChrome, exportDialog,
    knownBoards, hostDoc, askWorkbenchModal, markDirty, renderActiveSector, onCharacterBookRead:()=>stopWorldbookClassification(),
  });

  const { renderAiPanel, stopActiveCopilotJob, stopWorldbookClassification, mountProfileControls, runCanvasTargets } = createWorkbenchCopilot({
    sourcePicker, state, notify, renderActiveSector, shell, resolveHostContext, bridge,
    currentDraft, persistCopilotFieldsOntoDraft, markDirty, refreshCharacterWorldbook,
    refreshConnectionProfiles, refreshWorkshopSummaryWorldbook, saveCurrentProject, attachSummaryBook,
    renderChrome, hostWin, hostDoc, syncSelectionForDraft, panel,
  });

  const { renderPickerPanel, renderMaterialsPanel } = createWorkbenchLibraryPanels({
    panel, currentDraft, sourcePicker, state, renderChrome, markDirty, notify, bridge,
    renderActiveSector,
  });

  const { renderMapPanel, cancelMainMapPick } = createWorkbenchMap({
    currentDraft, state, markDirty, renderActiveSector, ui, askWorkbenchModal, notify, bridge,
    hostWin, shell, panel, syncSelectionForDraft, runCanvasTargets,
  });

  function markDirty() {
    const record = currentRecord();
    if (record) record.editRevision = (record.editRevision || 0) + 1;
    state.dirty = true;
    persistCopilotFieldsOntoDraft(currentDraft());
    syncSaveBeacon();
    scheduleJournal();
    if (state.livePreview) void syncLivePreview();
  }

  function syncSaveBeacon() {
    const btn = el('saveBtn');
    if (!btn || btn.dataset.wbOrigHtml !== undefined) return;
    btn.classList.toggle('is-dirty-beacon', state.dirty);
    btn.textContent = state.dirty ? '● 保存' : '保存';
  }

  function renderChrome() {
    const profiles = el('profileControls');
    if (profiles) mountProfileControls?.(profiles);
    scheduleJournal();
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

  bindExportDialog();
  for (const event of ['input','change','click']) shell.addEventListener(event, scheduleJournal);
  const onPageHide = () => flushJournal();
  hostWin.addEventListener('pagehide', onPageHide);

  // ===========================================================================
  // Global Topbar Actions, Dragging & Esc Back Stack
  // ===========================================================================
  let deletingProject = false;
  async function removeCurrentProject() {
    const rec = currentRecord();
    if (!rec || deletingProject) return;
    deletingProject = true;
    try {
      const answer = await askWorkbenchModal({
        title:'删除工程',
        message:[stagingWarning(pendingCount(rec.draft)), `仅从制作台草稿库移除「${rec.draft.title}」。已导出的 .zip 作品包与日常个人存档均会保留。`].filter(Boolean).join('\n'),
        choices:[{id:'cancel',label:'取消'},{id:'delete',label:'删除工程',danger:true}],
      });
      if (answer.id !== 'delete' || currentRecord() !== rec) return;
      shell.inert = true;
      rec.deleting = true;
      if (state.aiBusy) stopActiveCopilotJob(true);
      cancelMainMapPick();
      await rec.saving;
      if (rec.persistedInWorkshop) await bridge.workshop.removeProject(rec.key);
      await removeJournal(rec.key);
      const wasPreviewing = state.livePreview;
      state.projects.delete(rec.key);
      state.activeKey = null;
      state.livePreview = false;
      state.dirty = false;
      const nextKey = state.projects.keys().next().value;
      if (nextKey !== undefined) await activateWorkbenchProject(nextKey);
      else {
        await createUnsavedWizardProject();
        renderActiveSector();
      }
      if (bridge.workshop?.restorePreviews) await bridge.workshop.restorePreviews();
      else if (wasPreviewing) await bridge.clearDraftPreviews?.();
      const error = bridge.workshop?.getPreviewError?.();
      notify(error ? `工程已删除，主图预览刷新失败：${error.message}` : '已从制作台草稿库删除工程',Boolean(error));
    } catch (error) {
      notify(`工程移除未完成：${error.message || error}`,true);
    } finally {
      delete rec.deleting;
      shell.inert = false;
      deletingProject = false;
    }
  }

  shell.addEventListener('click', async e => {
    if (e.target.closest('[data-wb-open-calendar], [data-ai-act="workbench-calendar"]')) {
      const draft = currentDraft();
      const {openWorkbenchCalendar} = await import('./workbench-calendar.js');
      if (currentDraft() !== draft) return;
      await openWorkbenchCalendar({...ui, doc:hostDoc}, draft, {
        referenceData:bridge.session?.engine?.data,
        onSave: next => {
          if (currentDraft() !== draft) return;
          if (!Object.hasOwn(next, 'worldCalendar')) delete draft.worldCalendar;
          Object.assign(draft, next);
          markDirty();
          renderActiveSector();
        },
      });
      return;
    }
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
      if (state.aiBusy) stopActiveCopilotJob(true);
      persistCopilotFieldsOntoDraft(currentDraft());
      cancelMainMapPick();
      const loading = createUnsavedWizardProject();
      const draft = currentDraft();
      renderActiveSector();
      await Promise.all([loading, syncLivePreview()]);
      if (currentDraft() !== draft) return;
      notify('已开启新作品零消耗参谋问卷');
      renderActiveSector();
    } else if (act === 'delete-project') {
      await removeCurrentProject();
    } else if (act === 'import-work-file') {
      if (state.aiBusy) stopActiveCopilotJob(true);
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

  async function activateWorkbenchProject(nextKey) {
    const next = state.projects.get(nextKey);
    if (!next || next.deleting) return;
    if (state.aiBusy) stopActiveCopilotJob(true);
    cancelMainMapPick();
    flushJournal();
    persistCopilotFieldsOntoDraft(state.projects.get(state.activeKey)?.draft);
    state.activeKey = nextKey;
    state.livePreview = Boolean(next.preview);
    const loading = syncCopilotStateFromDraft(next.draft);
    renderActiveSector();
    await Promise.all([loading, syncLivePreview()]);
    if (currentDraft() === next.draft) renderActiveSector();
  }
  el('projectSelect')?.addEventListener('change', e => activateWorkbenchProject(e.target.value));

  el('chkLivePreview')?.addEventListener('change', async e => {
    const rec = currentRecord();
    state.livePreview = e.target.checked;
    if (rec) rec.preview = state.livePreview;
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

  const windowDrag = bindWorkbenchWindowDrag({ shell, state, hostWin });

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
    if (e.key !== 'Escape' || shell.querySelector('.lj-wbp-pop:popover-open')) return;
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
    windowDrag.stop();
    const warning = stagingWarning(pendingCount());
    if (!force && (state.dirty || warning)) {
      const ans = await askWorkbenchModal({
        title: state.dirty ? '有未保存的修改' : '关闭制作台',
        message: [warning, state.dirty ? '可以先暂存，下次打开继续编辑。' : '再次打开可以继续处理待审内容。'].filter(Boolean).join('\n'),
        choices: state.dirty ? [
          { id: 'cancel', label: '留在工作台' },
          { id: 'discard', label: '暂存并关闭' },
          { id: 'save', label: '保存并关闭', primary: true },
        ] : [{ id: 'cancel', label: '留在工作台' }, { id: 'close', label: '关闭制作台', primary: true }],
      });
      if (ans.id === 'cancel') return false;
      if (ans.id === 'save') {
        const ok = await saveCurrentProject();
        if (!ok) return false;
      }
    }
    cancelPrompts();
    if (state.aiBusy) stopActiveCopilotJob(true);
    cancelMainMapPick();
    if (exportDialog.open) exportDialog.close();
    stopWorldbookClassification();
    await flushJournal();
    shell.querySelector('dialog[open]')?.close();
    shell.hidden = true;
    return true;
  }

  function destroyWorkbench() {
    cancelPrompts();
    windowDrag.destroy();
    stopWorldbookClassification();
    hostWin.removeEventListener('pagehide', onPageHide);
    closeJournal();
    if (state.aiBusy) stopActiveCopilotJob(true);
    cancelMainMapPick();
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
    reconcileSubApiBindings,
    show() {
      cancelMainMapPick();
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

  await loadInitialProjects();
  renderActiveSector();
  return api;
}
