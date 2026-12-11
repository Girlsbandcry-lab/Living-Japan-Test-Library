import { hasSharedSubApiPool, normalizeCopilotProjectBinding, subApiProfileInventory, UNBOUND_SUB_API_LABEL } from '../src/sub-api-bindings.js';
import { normalizeSubApiPresets } from '../src/sub-api-client.js';
import {
  sanitizeAsciiSlug, runWorkbenchPreflight, buildWorkZipBundle, readWorkZipBundle,
} from '../src/workbench-zip.js';
import { isOfficialPlaceNumber } from '../src/place-numbers.js';
import { readPackAttributes } from '../src/work-pack-attributes.js';
import { cleanLabelField, formatConditionSummary, workbenchEnvironmentDirectory, workbenchItemAnnotations, workbenchFragmentMetadata } from '../src/workbench-protocol.js';
import {isEnvironmentLayer,isStandingBody} from '../src/environment-standing-body.js';
import { spatialLayer, workbenchSpatialDescriptor } from '../src/workbench-spatial-categories.js';
import {
  defaultWorkshopWorldbookName, listCopilotConnectionProfiles, loadAvailableWorldbooks,
  boundWorkbenchWorldbooks, readWorkbenchWorldbook,
} from '../src/workbench-copilot.js';
import { cachedWorldbookCategories } from '../src/worldbook-categories.js';
import { flashFeedback, esc } from './workbench-shell.js';
import { createProjectViews, draftViewSnapshot, stagingWarning } from './workbench-project-session.js';
import { openWorkbenchDraftJournal } from './workbench-draft-journal.js';
import {workbenchBatchSize} from '../src/workbench-batches.js';
import {restoreWorkbenchStaging} from '../src/workbench-staging.js';
import { projectWritingSettings } from '../src/workbench-prose-style.js';

export function migrateDraftNamespace(draft, nextAuthorId, nextWorkId, state) {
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
  const renamed = new Map();
  for (const p of draft.places) {
    const previousId = p.id;
    p.id = remapPlaceId(p.id);
    if (p.id !== previousId) renamed.set(previousId,p.id);
    if (p.parentId) p.parentId = remapPlaceId(p.parentId);
    if (p.mapStationId) p.mapStationId = remapPlaceId(p.mapStationId);
    for (const ex of p.exclusiveEntries || []) {
      ex.id = remapExId(ex.id);
    }
    if (Array.isArray(p.withdrawnExclusiveEntryIds)) {
      p.withdrawnExclusiveEntryIds = p.withdrawnExclusiveEntryIds.map(remapExId);
    }
    if (Array.isArray(p.exclusiveEntryOrder)) p.exclusiveEntryOrder = p.exclusiveEntryOrder.map(remapExId);
  }
  if (state && renamed.size) {
    for (const field of ['targetNodeForAi','selectedNodeId','selectedContainerId']) {
      if (renamed.has(state[field])) state[field] = renamed.get(state[field]);
    }
    for (const card of state.stagingItems || []) {
      for (const field of ['focusId','fallbackParent','sliceHostId','parentRef','targetRef','destination']) {
        if (renamed.has(card[field])) card[field] = renamed.get(card[field]);
      }
    }
    for (const item of state.checklist || []) {
      if (renamed.has(item.parent)) item.parent = renamed.get(item.parent);
      if (renamed.has(item.targetRef)) item.targetRef = renamed.get(item.targetRef);
    }
  }
}

function createBlankDraft({
  mapId = 'japan',
  authorId = 'author',
  workId = 'new-stage',
  title = '《新建舞台作品》',
  packKind = 'board-addon',
  board,
  version = 1,
} = {}) {
  return {
    format: 'living-japan-author-places',
    schemaVersion: 2,
    mapId,
    targetBoardId: mapId,
    packKind,
    ...readPackAttributes({mapId,packKind},board),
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

export function createWorkbenchProjects({
  state, bridge, boardMapId, hostWin, notify, syncSaveBeacon, renderChrome, exportDialog,
  knownBoards, hostDoc, askWorkbenchModal, markDirty, renderActiveSector, onCharacterBookRead,
}) {
  const {enterProjectView, pendingCount, restore, forDraft} = createProjectViews(state);
  let journal, journalTimer, journalReady = false, journalError = false;
  function reportJournalError(error) {
    if (!journalError) notify(`浏览器未能暂存工程：${error.message || error}。请用「保存」保留工程。`, true);
    journalError = true;
  }
  function flushJournal(oldKey,required=false) {
    clearTimeout(journalTimer);
    journalTimer = null;
    const rec = currentRecord();
    if (!journalReady || !journal || !rec || rec.deleting) {
      if (required) return Promise.reject(Error('当前浏览器无法保存跨板块草稿，请导出作品包。'));
      return;
    }
    persistCopilotFieldsOntoDraft(rec.draft);
    return journal.save({key:rec.key, persisted:rec.persistedInWorkshop, draft:rec.draft,
      view:draftViewSnapshot(state), sector:state.activeSector}, oldKey).then(()=>{journalError=false;},error=>{if(required)throw error;reportJournalError(error);});
  }
  function scheduleJournal() {
    if (!journalReady || !journal) return;
    clearTimeout(journalTimer);
    journalTimer = setTimeout(flushJournal, 180);
  }
  function removeJournal(key) {
    clearTimeout(journalTimer);
    return journal?.remove(key);
  }
  function closeJournal() {
    flushJournal();
    journal?.close();
    journalReady = false;
  }
  function attachSummaryBook(draft, bookName) {
    const record = [...state.projects.values()].find(row=>row.draft===draft);
    if (!record || record.deleting) return;
    const view = forDraft(draft);
    Object.assign(draft.workbenchCopilot ||= {}, {workshopWorldbookName:bookName,mountWorkshopWorldbook:true,discussionStarted:true});
    Object.assign(view,{summaryApprovalOpen:false,discussionStarted:true,dirty:true});
    if (record === currentRecord()) {
      state.workshopWorldbookName=bookName;
      state.mountWorkshopWorldbook=true;
      markDirty();
    } else {
      record.editRevision=(record.editRevision || 0)+1;
      journal?.save({key:record.key,persisted:record.persistedInWorkshop,draft,view:draftViewSnapshot(view),sector:record.sector},null,false).catch(reportJournalError);
    }
  }
  let characterRead = 0, summaryRead = 0, previousDefaultProfile;
  function draftKeyOf(authorId, workId) {
    return JSON.stringify([authorId, workId]);
  }

  async function loadInitialProjects() {
    state.projects.clear();
    let recovery, catalogKeys;
    try {
      journal = await openWorkbenchDraftJournal(hostWin, resolveHostContext(), boardMapId);
      recovery = await journal?.read();
    } catch (error) { reportJournalError(error); }
    if (bridge.workshop?.load) {
      const list = await bridge.workshop.load().catch(() => null);
      if (list) catalogKeys = new Set(list.map(row=>row.key));
      for (const row of list || []) {
        try {
          const file = await bridge.workshop.read(row.key);
          file.packKind ||= 'board-addon';
          Object.assign(file, readPackAttributes(file,bridge.board));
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
    for (const row of recovery?.rows || []) {
      const rec = state.projects.get(row.key);
      if (row.persisted && catalogKeys && !catalogKeys.has(row.key)) continue;
      const draft = rec && !row.view.dirty ? rec.draft : row.draft;
      state.projects.set(row.key, {...rec, key:row.key, persistedInWorkshop:Boolean(rec || row.persisted), draft, sector:row.sector});
      restore(draft, {...row.view,stagingItems:restoreWorkbenchStaging(draft,row.view.stagingItems || [])});
    }
    if (state.projects.size > 0) {
      const first = state.projects.get(recovery?.activeKey) || state.projects.values().next().value;
      state.activeKey = first.key;
      state.activeSector = first.sector || (first.draft.places.length ? 'map' : 'ai');
      state.livePreview = Boolean(first.preview);
      await syncCopilotStateFromDraft(first.draft);
    } else {
      await createUnsavedWizardProject();
    }
    journalReady = true;
  }

  function createUnsavedWizardProject() {
    flushJournal();
    let seq = state.projects.size + 1;
    while (state.projects.has(draftKeyOf('author', 'stage-' + String(seq).padStart(2, '0')))) seq++;
    const suffix = String(seq).padStart(2, '0');
    const draft = createBlankDraft({
      mapId: boardMapId,
      board: bridge.board,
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
    state.livePreview = false;
    return syncCopilotStateFromDraft(draft);
  }

  function currentRecord() {
    return state.projects.get(state.activeKey) || null;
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
    if (!(draft.workbenchMaterials || []).some(m => m.id === state.selectedMaterialId) &&
        !(draft.workbenchCategories || []).some(c => c.id === state.selectedMaterialId)) {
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
    const sharedPool = hasSharedSubApiPool(liveSettings);
    if (sharedPool || state.selectedProfileId === undefined || (state.followSharedProfile && state.selectedProfileId === previousDefaultProfile)) {
      state.selectedProfileId = defaultProfileId;
    }
    previousDefaultProfile = defaultProfileId;
    const presets = normalizeSubApiPresets(liveSettings?.subApiPresets, liveSettings?.subApi);
    state.selectedProfileId = normalizeCopilotProjectBinding(state.selectedProfileId, presets, subApiProfileInventory(ctx), sharedPool);
    state.connectionProfiles = profiles.some(p => p.id === state.selectedProfileId) ? profiles : [
      { id: state.selectedProfileId, name: state.selectedProfileId ? '（所选酒馆连接暂不可用）' : UNBOUND_SUB_API_LABEL }, ...profiles,
    ];
    const active = profiles.find(p => p.id === '__active__');
    if (active?.webSearchEnabled) {
      state.enableWebSearch = true;
    }
  }

  function reconcileSubApiBindings() {
    const settings = bridge.store?.read?.()?.livingJapanSettings;
    const sharedPool = hasSharedSubApiPool(settings);
    const presets = normalizeSubApiPresets(settings?.subApiPresets, settings?.subApi);
    const inventory = subApiProfileInventory(resolveHostContext());
    for (const {draft} of state.projects.values()) {
      const cfg = draft.workbenchCopilot;
      if (cfg && Object.hasOwn(cfg, 'selectedProfileId')) cfg.selectedProfileId = normalizeCopilotProjectBinding(cfg.selectedProfileId, presets, inventory, sharedPool);
    }
    refreshConnectionProfiles();
    if (state.activeSector === 'ai' && bridge.workbenchInstance?.shell?.hidden === false) renderActiveSector();
  }

  async function refreshCharacterWorldbook(selection) {
    onCharacterBookRead?.();
    const read = ++characterRead, draft = currentDraft();
    const context = resolveHostContext();
    const fetcher = bridge.fetcher || hostWin.fetch?.bind(hostWin) || globalThis.fetch;
    if (selection !== undefined) state.bookNames = selection === null ? null : [...new Set([].concat(selection).filter(Boolean))];
    const names = state.bookNames || await boundWorkbenchWorldbooks(context);
    const [books, loaded] = await Promise.all([
      loadAvailableWorldbooks({context,fetcher}), Promise.all(names.map(bookName => readWorkbenchWorldbook({bookName,context,fetcher}))),
    ]);
    if (read !== characterRead || currentDraft() !== draft) return;
    const previous = new Map((state.charBlueEntries || []).map(e => [e.entryKey, e.checked]));
    state.availableWorldbooks = books;
    state.loadedBookNames = names;
    state.charBlueEntries = loaded.flat().map(entry => ({
      ...entry, checked: previous.get(entry.entryKey) ?? (state.checkedBookKeys ? state.checkedBookKeys.has(entry.entryKey) : entry.checked),
    }));
    state.bookCategories = cachedWorldbookCategories(state.charBlueEntries, bridge.store?.read?.()?.livingJapanSettings, hostWin.localStorage) || new Map();
  }

  async function refreshWorkshopSummaryWorldbook(explicitBookName = undefined) {
    const read = ++summaryRead;
    const ctx = resolveHostContext();
    const wf = bridge.fetcher || hostWin.fetch?.bind(hostWin) || globalThis.fetch;
    const draft = currentDraft();
    const targetBook = String(
      explicitBookName !== undefined
        ? explicitBookName
        : (state.workshopWorldbookName || defaultWorkshopWorldbookName(draft?.title)),
    ).trim();
    if (state.workshopWorldbookName !== targetBook || !targetBook) state.workshopSummaryEntries = [];
    state.workshopWorldbookName = targetBook;
    if (!targetBook) return;
    const prevChecked = new Map(state.workshopSummaryEntries.map(e => [String(e.uid), Boolean(e.checked)]));
    const loaded = await readWorkbenchWorldbook({bookName:targetBook,context:ctx,fetcher:wf});
    if (read === summaryRead && currentDraft() === draft) {
      state.workshopSummaryEntries = loaded.filter(e => e.light === 'blue').map(e => ({...e,checked:prevChecked.get(String(e.uid)) ?? true}));
    }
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
        ...(r.targetRef && {targetRef:r.targetRef}),
      }));
    if (validChecklist.length) draft.workbenchChecklist = validChecklist;
    else delete draft.workbenchChecklist;

    draft.workbenchCopilot = {
      selectedProfileId: state.selectedProfileId ?? '',
      ...(state.followSharedProfile && state.selectedProfileId === previousDefaultProfile ? { followSharedProfile: true } : {}),
      worldNotes: String(state.worldNotes || ''),
      stageProseEnabled: state.stageProseEnabled !== false,
      stageProseText: state.stageProseText,
      surveyCustomText: String(state.surveyCustomText || ''),
      scaleLabel: String(state.surveyScaleLabel || ''),
      ...(state.discussionStarted ? {discussionStarted:true} : {}),
      includeMainStory: Boolean(state.includeMainStory),
      mountCharWorldbook: Boolean(state.mountCharWorldbook),
      ...(state.bookNames ? { bookNames: [...state.bookNames] } : {}),
      ...(state.checkedBookKeys || state.charBlueEntries?.length ? {checkedBookKeys: state.charBlueEntries?.length
        ? state.charBlueEntries.filter(e => e.checked).map(e => e.entryKey) : [...state.checkedBookKeys]} : {}),
      mountWorkshopWorldbook: Boolean(state.mountWorkshopWorldbook),
      workshopWorldbookName: String(state.workshopWorldbookName || ''),
      batchSize: workbenchBatchSize(state.batchSize),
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
    enterProjectView(draft);
    syncSelectionForDraft(draft);
    const cfg = draft.workbenchCopilot || {};
    state.followSharedProfile = cfg.followSharedProfile === true || cfg.selectedProfileId === undefined;
    state.selectedProfileId = state.followSharedProfile ? undefined : cfg.selectedProfileId;
    refreshConnectionProfiles();
    state.checklist ??= Array.isArray(draft.workbenchChecklist)
      ? structuredClone(draft.workbenchChecklist)
      : [];
    Object.assign(state, projectWritingSettings(cfg));
    state.surveyCustomText = String(cfg.surveyCustomText || '');
    state.surveyScaleLabel = String(cfg.scaleLabel || '中型舞台（10～35 处点位与条件切片）');
    state.includeMainStory = cfg.includeMainStory === true;
    state.mountCharWorldbook = cfg.mountCharWorldbook !== false;
    if (!state.booksRestored) {
      state.bookNames = Array.isArray(cfg.bookNames) ? [...cfg.bookNames] : null;
      state.checkedBookKeys = Array.isArray(cfg.checkedBookKeys) ? new Set(cfg.checkedBookKeys) : null;
      state.discussionStarted = cfg.discussionStarted === true;
      state.booksRestored = true;
    }
    state.mountWorkshopWorldbook = cfg.mountWorkshopWorldbook !== false;
    state.workshopWorldbookName = String(cfg.workshopWorldbookName || defaultWorkshopWorldbookName(draft.title));
    state.batchSize = workbenchBatchSize(cfg.batchSize);
    state.evalSummary = String(cfg.evalSummary || '');
    state.evalPackSuggestions = Array.isArray(cfg.evalPackSuggestions) ? structuredClone(cfg.evalPackSuggestions) : [];
    await Promise.all([
      refreshCharacterWorldbook(),
      refreshWorkshopSummaryWorldbook(),
    ]);
  }

  // --- Build Root Shell DOM ---

  async function syncLivePreview() {
    const draft = currentDraft();
    if (!draft || !bridge.activateDraftPreviews) return;
    try {
      if (state.livePreview && (draft.targetBoardId || draft.mapId)===boardMapId && draft.packKind !== 'standalone-board') {
        await bridge.activateDraftPreviews([buildPreviewSafeDraft(draft)]);
      } else {
        await bridge.clearDraftPreviews?.();
      }
    } catch (err) {
      notify(`实时预览同步提醒：${err.message || err}`, true);
    }
  }

  function saveCurrentProject(triggerBtn = null) {
    const rec = currentRecord();
    if (!rec || rec.deleting) return Promise.resolve(false);
    if (rec.saving) {
      if (rec.savingRevision === rec.editRevision) return rec.saving;
      return rec.saving.then(ok => ok && currentRecord() === rec && !rec.deleting && saveCurrentProject(triggerBtn));
    }
    rec.savingRevision = rec.editRevision;
    rec.saving = saveProject(rec, triggerBtn).finally(() => { delete rec.saving; });
    return rec.saving;
  }

  async function saveProject(rec, triggerBtn) {
    const draft = rec.draft;
    const revision = rec.editRevision;
    const nextAuthor = sanitizeAsciiSlug(state.surveyForm?.authorId ?? draft.authorId, 'author');
    const nextWork = sanitizeAsciiSlug(state.surveyForm?.workId ?? draft.workId, 'stage');
    const newKey = draftKeyOf(nextAuthor, nextWork);
    if (state.projects.has(newKey) && state.projects.get(newKey) !== rec) {
      notify('该作者标识和作品标识已用于另一份工程，请换一个作品标识再保存。', true);
      return false;
    }
    migrateDraftNamespace(draft, nextAuthor, nextWork, state);
    draft.authorId = nextAuthor;
    draft.workId = nextWork;
    draft.title = String(draft.title || '').trim() || '《未命名作品》';
    draft.version = Math.max(1, Math.floor(Number(draft.version) || 1));
    draft.mapId ||= draft.targetBoardId || boardMapId;
    draft.targetBoardId ||= draft.mapId;
    persistCopilotFieldsOntoDraft(draft);

    const sameBoard=(draft.targetBoardId || draft.mapId)===boardMapId;
    const preview = sameBoard && state.livePreview && draft.packKind !== 'standalone-board';
    if (bridge.workshop && sameBoard) {
      try {
        const cleanSnapshot = sanitizeDraftForSchema(draft);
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
        await bridge.workshop.update(newKey, file => {
          for (const k of Object.keys(file)) {
            if (!(k in cleanSnapshot)) delete file[k];
          }
          Object.assign(file, cleanSnapshot);
        }, { refresh: false });
        rec.persistedInWorkshop = true;
        if (preview && currentRecord() === rec && state.livePreview && !rec.deleting) {
          await bridge.workshop.setPreview(newKey, true).catch(() => {});
        }
      } catch (err) {
        notify(`保存未完成：${err.message || err}`, true);
        return false;
      }
    }

    const oldKey = rec.key;
    if (newKey !== rec.key) {
      const wasActive = state.activeKey === rec.key;
      state.projects.delete(rec.key);
      rec.key = newKey;
      state.projects.set(newKey, rec);
      if (wasActive) state.activeKey = newKey;
    }
    if (currentRecord() !== rec || rec.deleting) {
      if (oldKey !== newKey && !rec.deleting) await journal?.rekey(oldKey, newKey).catch(reportJournalError);
      return true;
    }
    if (rec.editRevision === revision) state.dirty = false;
    try {await flushJournal(oldKey,!sameBoard);}
    catch(error) {state.dirty=true;notify('工程未保存：'+error.message,true);return false;}
    syncSaveBeacon();
    if (state.livePreview) await syncLivePreview();
    if (triggerBtn) flashFeedback(triggerBtn, '✓ 已保存', 900, syncSaveBeacon);
    renderChrome();
    return true;
  }

  // ===========================================================================
  // Render Top Chrome & Return Bar
  // ===========================================================================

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

  function bindExportDialog() {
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
  }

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
      let fallbackCategories = [];
      let fallbackRegions = [];
      let isStandalone = false;
      if (/\.zip$/iu.test(file.name)) {
        const unpacked = await readWorkZipBundle(new Uint8Array(await file.arrayBuffer()));
        placesFile = unpacked.placesFile;
        isStandalone = Boolean(unpacked.mapFile || unpacked.creditsManifest?.packKind === 'standalone-board');
        if (placesFile && unpacked.mapFile) placesFile = {
          ...readPackAttributes(unpacked.mapFile), ...placesFile,
        };
        if (unpacked.materialsFile) {
          const catMap = new Map((unpacked.materialsFile.categories || []).map(c => [c.id, c]));
          fallbackCategories = [...catMap.values()].map(c=>spatialLayer(c.layer) ? workbenchSpatialDescriptor(c) : workbenchEnvironmentDirectory(c));
          fallbackRegions = unpacked.materialsFile.regions || [];
          fallbackMaterials = unpacked.materialsFile.fragments.map((f, idx) => {
            const cat = catMap.get(f.categoryId);
            return {
              id: f.id || `wbmat_imp_${idx + 1}`,
              ch: cat?.layer || 'TN',
              branch: cat?.name || '导入支系',
              ...(spatialLayer(cat?.layer) && {categoryId:f.categoryId,ownBody:f.ownBody===true,
                conditions:f.conditions || {},regionId:f.regionId,...workbenchFragmentMetadata(f)}),
              ...(isEnvironmentLayer(cat?.layer) && {categoryId:f.categoryId,regionId:f.regionId,conditions:f.conditions || {},
                ...workbenchFragmentMetadata(f),...(isStandingBody(f) && {standingBody:true})}),
              title: f.title || `词条_${idx + 1}`,
              ...workbenchItemAnnotations(f),
              cond: f.ownBody ? '' : formatConditionSummary(f.conditions),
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
        ...readPackAttributes(placesFile, placesFile.mapId === boardMapId ? bridge.board : {}),
        mapId: placesFile.mapId || boardMapId,
        targetBoardId: placesFile.mapId || boardMapId,
        packKind: isStandalone || placesFile.packKind === 'standalone-board' ? 'standalone-board' : 'board-addon',
        places: placesFile.places || [],
        withdrawnPlaceIds: placesFile.withdrawnPlaceIds || [],
        credits: placesFile.credits || [],
        workbenchMaterials: placesFile.workbenchMaterials?.length ? placesFile.workbenchMaterials : fallbackMaterials,
        workbenchCategories: placesFile.workbenchCategories || (placesFile.workbenchMaterials?.length ? [] : fallbackCategories),
        workbenchRegions: placesFile.workbenchRegions || fallbackRegions,
      };
      const key = draftKeyOf(importedDraft.authorId, importedDraft.workId);
      if (state.projects.has(key)) {
        const overwriteAns = await askWorkbenchModal({
          title: '覆盖已有同名草稿',
          message: [stagingWarning(pendingCount(state.projects.get(key).draft)), `工作台中已存在标识为 @${importedDraft.authorId}/${importedDraft.workId} 的工程《${state.projects.get(key)?.draft?.title || ''}》，是否用本次导入的文件覆盖它？`].filter(Boolean).join('\n'),
          choices: [
            { id: 'cancel', label: '取消' },
            { id: 'overwrite', label: '覆盖现有草稿', primary: true },
          ],
        });
        if (overwriteAns.id !== 'overwrite') return;
      }
      const alreadyPersisted = Boolean(bridge.workshop?.list?.().some(r => r.key === key));
      flushJournal();
      state.projects.set(key, { key, persistedInWorkshop: alreadyPersisted, preview: false, draft: importedDraft });
      state.activeKey = key;
      state.activeSector = 'map';
      state.livePreview = false;
      await syncCopilotStateFromDraft(importedDraft);
      if (currentDraft() !== importedDraft) return;
      markDirty();
      if (!await saveCurrentProject()) {renderActiveSector();return;}
      notify(`已载入《${importedDraft.title}》到工作台，可直接修改或继续打包`);
      renderActiveSector();
    } catch (err) {
      notify(`导入草稿失败：${err.message || err}`, true);
    }
  }

  return {
    flushJournal, scheduleJournal, removeJournal, closeJournal, attachSummaryBook,
    loadInitialProjects, createUnsavedWizardProject, currentRecord, currentDraft, pendingCount,
    syncSelectionForDraft, resolveHostContext, refreshConnectionProfiles,
    refreshCharacterWorldbook, refreshWorkshopSummaryWorldbook, reconcileSubApiBindings, persistCopilotFieldsOntoDraft,
    syncCopilotStateFromDraft, syncLivePreview, saveCurrentProject,
    openExportDialog, importWorkIntoWorkbench, bindExportDialog,
  };
}
