import { testChannel } from './distribution.js';
import {MATERIAL_REGIONS} from './material-catalog.js';
import {pointTypeIndex} from './metro-point-categories.js';
import {migrateFlattenedEventState} from './flattened-event-migration.js';
import {effectivePeerQuota} from './peer-quota-profiles.js';
import {createSubApiDiagnostics} from './sub-api-task-diagnostics.js';
import { applyScopeSelection } from '../ui/scope-selection.js';
import {
  cleanInjectedEntriesFromBoundCharacterBook,
  companionSetupKey,
  inspectCompanionSetup,
  unselectLegacyCompanionBooks,
  injectCompanionEntriesIntoBoundCharacterBook,
  inspectCastEnvironmentReadiness,
} from './companion-worldbook.js';
import { createCharacterBookOnboarding } from './character-book-onboarding.js';
import { activateWorkCalendar, workCalendarState } from './work-calendar.js';
import {boardCalendarContext} from './world-calendar.js';
import { semanticWorkDirectory } from './pre-send-world-trees.js';
import { showCharacterBookWizard } from '../ui/character-book-wizard.js';
import { createFloatingEntry } from './floating-entry.js';
import { createFloatingAmbient } from './floating-ambient.js';
import { createCastFloorTracker, installCastMessageFormatter } from './cast-tag-parser.js';
import { CAST_REFRESH_DELAY_MS, INLINE_CAST_IDLE_MS, createCastRefreshScheduler } from './cast-refresh-scheduler.js';
import { createCastInteractionUI, ensureCastStyles, upgradeRenderedChatCastBlocks } from './cast-interaction-ui.js';
import { createCastAnchorPlannerModal } from './cast-anchor-modal.js';
import { createPreSendFastSemanticController, createSubApiCastExtractor } from './cast-sub-api-runtime.js';
import { loadBaseline, addUserDataToData, createBaselineEngine } from './baseline.js';
import { rememberReserveAppend, readMapAppend } from './reserve-chat.js';
import { createSession } from './session.js';
import { createUserStore, createSillyTavernTransport } from './storage.js';
import { createUpdateManager } from './updates.js';
import { resolveMapContent } from './map-place-composition.js';
import { createBoardCatalog } from './board-catalog.js';
import { createCatalog } from './catalog.js';
import { createCanonicalContextPreparer } from './place-identities.js';
import { createWorkflowTourHost } from './workflow-tour.js';
import { usesSurfaceNames } from './place-surface-names.js';
import { createSharedMaterials } from './shared-materials.js';
import { readThemePreference } from './ui-preferences.js';
import { createPlaceReadingLookup } from './place-reading.js';
import {effectiveFavoritePlaceIds} from './place-favorites.js';
import { createAuthorWorkshop } from './author-workshop.js';
import { watchSubApiBindings } from './sub-api-binding-sync.js';
import { primaryPlacePackage } from './personal-place-data.js';
import { placeIntroduction } from './place-metadata.js';

// LJ-R14-NARROW-FRAME: keep the desktop resize handles while the inner workspace uses phone spacing.
export function narrowFrameGeometry(mode, shellWidth, innerWidth, innerHeight) {
  const compact = mode === 'mobile' || shellWidth <= 390;
  const scale = compact ? (shellWidth < 340 ? innerWidth / 340 : 1) : Math.min(1, innerWidth / 430, innerHeight / 860);
  const width = compact ? innerWidth / scale : Math.min(innerWidth, innerHeight / 2) / scale;
  return { width, height: compact ? innerHeight / scale : width * 2, scale, windowLayout: compact ? 'mobile' : 'portrait' };
}

// LJ-LAYOUT-KEEPALIVE-20261130: the two documents stay attached; only the visible one follows the workspace.
export function createLayoutFrames(shell, baseUrl) {
  const frames = new Map();
  let current;
  function discard(node) {
    node.contentWindow?.LivingJapanView?.dispose?.();
    frames.delete(node.dataset.layout);
    node.remove();
  }
  function preload(mode) {
    if (frames.has(mode)) return frames.get(mode);
    if (frames.size >= 2) discard([...frames.values()].find(node => node !== current));
    const node = shell.ownerDocument.createElement('iframe');
    node.title = '活点地图 工作区'; node.dataset.layout = mode; node.hidden = true;
    // LJ-R12-NARROW-SHELL: keep window geometry independent from the shared narrow workspace.
    node.src = new URL(mode === 'desktop' ? 'ui/desktop.html' : 'ui/portrait.html', baseUrl).href;
    frames.set(mode, node); shell.append(node);
    return node;
  }
  return {
    has: mode => frames.has(mode), preload,
    select(mode) {
      if (current && current.dataset.layout !== mode) { current.contentWindow?.LivingJapanView?.suspendLayout(); current.hidden = true; }
      current = preload(mode); current.hidden = false;
      return current;
    },
    destroy() { for (const node of frames.values()) discard(node); current = null; },
  };
}

// LJ-R45-MODAL-OUTSIDE: an open child-frame editor stays visible while the author copies from chat.
export function hasOpenFrameModal(frame) {
  return Boolean(frame?.contentDocument?.querySelector?.('dialog[open], [data-lj-exclusive-modal], .lj-type-sheet-backdrop'));
}

const bundledMaterials = new WeakMap();
function readBundledMaterial(fetcher, url, name) {
  if (!bundledMaterials.has(fetcher)) bundledMaterials.set(fetcher,new Map());
  const files = bundledMaterials.get(fetcher), key = url.href;
  if (!files.has(key)) files.set(key,(async()=>{
    const response = await fetcher(url);
    if (!response.ok) throw new Error('日本板块内置' + name + '资料读取失败：' + response.status);
    return response.json();
  })().catch(error=>{ files.delete(key); throw error; }));
  return files.get(key);
}

// LJ-EXT-COMPOSITION: assemble independent data, storage, session and approved UI modules.
export async function startLivingJapan({ baseUrl, context: suppliedContext, store: suppliedStore, fetcher = fetch, packSnapshot, startupThread, placeCacheFormat, packages, board, readAuthorBody, sharedMaterialTransportFor, interfacePreferences, localWorks, entry: suppliedEntry, metroNames, updates: suppliedUpdates, updateNotices, workflowDemo = false, usesOfficialJapanEvents = false, usesOfficialJapanVenues = false, bundledMaterialFetcher = fetch, resolvedContent } = {}) {
  const readContext = () => (typeof suppliedContext === 'function' ? suppliedContext() : suppliedContext) || globalThis.SillyTavern?.getContext?.();
  const context = readContext();
  if (!context) throw new Error('请在 SillyTavern 中启用扩展，或打开独立预览入口');
  let sessionRef = null, storeRef = suppliedStore || null;
  const isCastUiEnabled = () => sessionRef?.engine
    ? sessionRef.engine.normalizeSettings(storeRef?.read?.()?.livingJapanSettings).castTrackingEnabled !== false
    : (storeRef?.read?.()?.livingJapanSettings?.castTrackingEnabled !== false);
  installCastMessageFormatter(context, { isEnabled: isCastUiEnabled });
  const started = performance.now();
  const externalBoard = board?.id && board.id !== 'japan';
  const publicBoard = board;
  const runtimeUrl = new URL('data/runtime/runtime.json',baseUrl).href;
  let runtimeResponse;
  const baselineFetcher = (url,options) => {
    if (String(url) !== runtimeUrl) return fetcher(url,options);
    runtimeResponse ||= Promise.resolve(fetcher(url,options)).catch(error => {runtimeResponse = null;throw error;});
    return runtimeResponse.then(response => response.clone());
  };
  let composed;
  async function resolveWorkFile(baseData) {
    if(!board?.work && !board?.mapFile)return;
    const resolved=resolvedContent || await resolveMapContent(board,{baseData,baseUrl,fetcher,packSnapshot});
    if(externalBoard)board={...board,groups:resolved.board.groups,places:resolved.board.places};
    composed=resolved.content;
    return composed;
  }
  const publicBaseline = await loadBaseline(baseUrl, { fetcher:baselineFetcher, lazyTexts: true, metroNames, board, resolveWorkFile, readAuthorBody });
  const baseline = {...publicBaseline};
  baseline.data.worldCalendarContext = boardCalendarContext(board || {},composed?.places);
  if (board?.bundledFavoriteIds?.length) {
    const settings = baseline.data.defaultSettings;
    settings.builtinFavoritePlaceIds = [...new Set([...(settings.builtinFavoritePlaceIds || []), ...board.bundledFavoriteIds])];
  }
  const officialJapan = !workflowDemo && board?.id === 'japan' && board.mapId === 'japan' && sharedMaterialTransportFor;
  const readOfficial = (file,name) => readBundledMaterial(bundledMaterialFetcher,new URL('data/materials/' + file,baseUrl),name);
  const [bundledRelease,venues,outdoors] = await Promise.all([
    officialJapan && usesOfficialJapanEvents ? readOfficial('japan-ev-SDQ20261126.4.json','节庆') : null,
    officialJapan && usesOfficialJapanVenues ? readOfficial('japan-venues-gemini-v2.json','场馆') : null,
    officialJapan && usesOfficialJapanVenues ? readOfficial('japan-outdoor-gemini-v2.json','街区与户外') : null,
  ]);
  const otherBundledReleases = [venues,outdoors].filter(Boolean);
  const directory = semanticWorkDirectory(board, composed);
  if (directory) baseline.data.semanticWorkDirectory = directory;
  if (bundledRelease) baseline.data.usesOfficialJapanEvents = true;
  if (otherBundledReleases.length) baseline.data.usesOfficialJapanVenues = true;
  const terms = sharedMaterialTransportFor && createSharedMaterials({
    mapId: board?.mapId || board?.id || 'japan', transportFor: sharedMaterialTransportFor,
    includeMetro:!externalBoard && !baseline.data.disableBuiltinMaterials,
    readScopeBook:()=>store.read().materialLibrary?.numberBook,
    bundledRelease, otherBundledReleases, freeMaterialWorkKeys:directory?.works.flatMap(work => work.keys),
  });
  if (terms) await terms.load();
  const regionRows = () => [
    ...(externalBoard ? [] : MATERIAL_REGIONS),
    ...Object.values(baseline.data.boardMaterials?.regions || {}),
    ...Object.values(baseline.data.boardFolderRegions || {}),
    ...Object.values(store.read().materialLibrary?.regions || {}).filter(row=>row.name),
  ];
  if (packSnapshot) baseline.data.regionPackageMode = true;
  const store = suppliedStore || createUserStore({
    transport: createSillyTavernTransport({ context, fetcher: fetch }),
    boardId:board?.mapId || board?.id || 'japan',mapId:board?.mapId || board?.id || 'japan',
    knownSlots: container => addUserDataToData(baseline.data, container).editableTextSlots.slots,
  });
  if (bundledRelease?.precompiled) store.setEventImportMigration?.(source=>migrateFlattenedEventState(source,terms.eventImportTargets()));
  if (!suppliedStore) await store.load();
  if (terms) baseline.data.sharedMaterials = terms.registration(undefined, regionRows());
  if (!workflowDemo) {
    const calendar = workCalendarState(board);
    baseline.data.workCalendarBase = calendar.calendarBase;
    await activateWorkCalendar(store, calendar.freeSources);
  }
  storeRef = store;
  const entry = suppliedEntry || createFloatingEntry({store, mapPreferences:interfacePreferences, onGuardAction:runGuardAction, open: () => open(), closeIfEditingExclusive});
  entry.setWrapperChoices?.(baseline.data.wrappers, baseline.data.defaultSettings?.wrapperMode);
  const button = entry.button;
  const catalog = externalBoard ? createBoardCatalog(board, {data:{}}) : createCatalog({ baseData: baseline.data, baseUrl, fetcher, packSnapshot, startupThread, placeCacheFormat, warmChatNames:true, onChunkError:packages?.manager?.reportChunkError });
  const sessionBoardCatalog = externalBoard ? createBoardCatalog(board, {data:baseline.data}) : null;
  const sessionPlaceCatalog = sessionBoardCatalog || catalog.forSession || catalog;
  if (composed && !externalBoard) catalog.setAuthorPlaces(composed.places,composed.withdrawnIds,composed.placeAliases,{previewOnly:false});
  const publicPlaces = new Map((externalBoard ? [...board.groups, ...board.places] : composed?.places || []).map(row => [row.id,row]));
  const mapId = board?.mapId || board?.id || 'japan';
  const workshop = localWorks?.prepareDraftPreview && sharedMaterialTransportFor && !packages?.required
    ? createAuthorWorkshop({transportFor:sharedMaterialTransportFor,library:localWorks,mapId,store,
      anchorSource:externalBoard ? null : {reserveStatus:catalog.reserveStatus,basePlace:catalog.resolveTerrain,resolvePlaceAliases:catalog.resolvePlaceAliases},
      onPreview:activateDraftPreviews,onChange:() => emit(),resolvePlace:id => catalog.resolve(id)}) : null;
  if (workshop) await workshop.load();
  async function prepareForData(data) {
    let prepare;
    if (externalBoard) {
      const syncBoth = async state => {
        const [sessionChanged] = await Promise.all([sessionBoardCatalog.prepare(state), catalog.prepare(state)]);
        return sessionChanged;
      };
      Object.assign(syncBoth, sessionBoardCatalog.prepare);
      syncBoth.setSpatialCategories = (categories, state) => {
        sessionBoardCatalog.setPersonalPlaces(state, categories);
        catalog.setPersonalPlaces(state, categories);
      };
      prepare = syncBoth;
    } else {
      prepare = await createCanonicalContextPreparer({ data, catalog: sessionPlaceCatalog, index:await catalog.loadIndex(), baseUrl, fetcher, packSnapshot });
    }
    if (!prepare || !workshop) return prepare;
    prepare.resolveWorkshopPlace = async id => {
      const row = publicPlaces.get(id) || await catalog.resolveTerrain?.(id) ||
        (id === catalog.navigationRoot ? await catalog.browseNode(id) : null);
      if (!row) return null;
      if (row.summary !== undefined) return row;
      await publicBaseline.textResources?.ensureSummaries([row]);
      return {...row,summary:placeIntroduction(row,publicBaseline.data)};
    };
    prepare.readWorkshopBody = async id => {
      const body = primaryPlacePackage(publicBaseline.data,id);
      if (!body) return '';
      await publicBaseline.textResources?.ensureBodies([body.id]);
      return body.body || '';
    };
    prepare.readWorkshopExclusive = id => publicBaseline.data.authorPlaceExclusiveEntries?.[id] || [];
    return prepare;
  }
  const prepareUserData = await prepareForData(baseline.data);
  if (prepareUserData) await prepareUserData(store.read());
  const listeners = new Set();
  let viewRevision = 0, layoutWrite, splitHeightWrite;
  const emit = change => {
    if (change !== 'cast') ++viewRevision;
    listeners.forEach(fn => fn(change));
  };
  const unsubscribeInterface = interfacePreferences?.subscribe?.(key => { if (key !== 'keepBirdWithPanel' && key !== 'birdScale') emit(); });
  // Compiled once, after the pack mode, shared materials and the save's place contexts are all in the data.
  baseline.engine = createBaselineEngine(baseline.data);
  let ambient, castTracker, castUi, anchorModal, subApiCastExtractor, fastSemanticController;
  let characterBookSetup, disposed = false;
  function checkCharacterBook() {
    return characterBookSetup?.check().catch(error => console.error('[活点地图] 读取角色主世界书失败', error));
  }
  let castReadsInline = () => false;
  const castRefreshScheduler = createCastRefreshScheduler(options => castTracker?.refresh(options));
  const castViewScheduler = createCastRefreshScheduler(() => {
    upgradeRenderedChatCastBlocks(document, { isEnabled: isCastUiEnabled, context: readContext, subApiExtractor: subApiCastExtractor });
    emit();
  });
  const bookEventListeners = [];
  const onBookChange = name => {
    if (castTracker?.invalidateWorldbooks(name)) void castRefreshScheduler.queue(CAST_REFRESH_DELAY_MS);
  };
  const bookWriteCompleted = result => {
    if (result?.bookName) onBookChange(result.bookName);
    return result;
  };
  const onComposerInput = event => {
    if (event.target?.id === 'send_textarea') castRefreshScheduler.onComposerInput();
  };
  function inspectWorldbook(opts = {}) {
    const s = session.engine.normalizeSettings(store.read().livingJapanSettings);
    return inspectCastEnvironmentReadiness(readContext, {
      doc: document, castSourceMode: s.castSourceMode, masterEnabled: s.masterEnabled,
      castTrackingEnabled: s.castTrackingEnabled, includeTimeLocTargets: false, ...opts,
    });
  }
  async function repairWorldbook(repair, opts) {
    const ctx = readContext();
    const res = await repair(readContext, {depth: session.engine.normalizeSettings(store.read().livingJapanSettings).castRuleDepth, doc: document, ...opts});
    bookWriteCompleted(res);
    const sameChat = () => {
      const live = readContext();
      return live.chatId === ctx.chatId && live.groupId === ctx.groupId && live.characterId === ctx.characterId;
    };
    if (sameChat()) {
      const readiness = await inspectWorldbook();
      if (sameChat()) await session.runtime.refreshWorldbookGuard({readiness, repaired: true});
      res.macroState = readiness.macroState;
    }
    return res;
  }
  const subApiDiagnostics = createSubApiDiagnostics(readContext,{
    notify: text => globalThis.toastr?.info?.(text), refresh: () => emit('sub-api-diagnostic'),
  });
  const onDiagnostic = subApiDiagnostics.record;
  const session = createSession({
    onDiagnostic,
    engine: baseline.engine,
    store,
    context: readContext,
    inspectWorldbook,
    timelineKey: index=>castTracker?.timelineKey?.(index),
    getCastMainContext: turn => castTracker?.mainContext(turn),
    canCapturePersonalPlaces: !packages?.required,
    workshop,
    preSendHook: opts => fastSemanticController?.runPreSend?.(opts),
    onAbortPreSend: reason => {
      fastSemanticController?.skipCurrent?.();
      if (reason === 'stopped') subApiCastExtractor?.cancelForGeneration?.();
      else subApiCastExtractor?.cancelActive?.();
    },
    onChange: ({type, guardKind, guardFloor, hasDate, generationMeta, requestType, mutation, index}) => {
      if (type === 'generation-guard') {
        entry.setGuardSummary?.({kind:guardKind, floor:guardFloor, hasDate});
        return;
      }
      if (type === 'chat-changed') {
        void checkCharacterBook();
        entry.setGuardSummary?.({kind:'none', chatChanged:true});
        subApiCastExtractor?.cancelActive?.();
        castRefreshScheduler.cancel();
        castTracker?.invalidateWorldbooks?.();
      } else if (type === 'generation' && !['quiet', 'impersonate'].includes(requestType)) {
        castRefreshScheduler.cancel();
        subApiCastExtractor?.cancelForGeneration?.();
      } else if (type === 'user-message-sent') {
        void subApiCastExtractor?.onNextUserSend?.();
      } else if (type === 'chat-mutated') {
        castTracker?.syncTimeline?.({mutation,index});
        fastSemanticController?.cancelIfTargetChanged?.();
        subApiCastExtractor?.cancelIfTargetChanged?.();
      }
      ambient?.sessionChanged(type);
      if (castTracker && ['ready', 'chat-changed', 'chat-mutated', 'reply-received', 'generation-ended'].includes(type) &&
          !generationMeta?.dryRun && !['quiet', 'impersonate'].includes(generationMeta?.requestType ?? requestType)) {
        const replyChanged = ['chat-mutated', 'reply-received', 'generation-ended'].includes(type);
        const waitForInline = castReadsInline() && replyChanged;
        const reuseGeneration = !waitForInline && (type === 'reply-received' || type === 'generation-ended');
        const changedBranch = type === 'chat-mutated' && ['swipe','swipe-delete','delete'].includes(mutation);
        void castRefreshScheduler.queue(changedBranch ? 0 : waitForInline ? INLINE_CAST_IDLE_MS : CAST_REFRESH_DELAY_MS,
          changedBranch || reuseGeneration);
        if (type === 'generation-ended' && subApiCastExtractor) {
          void subApiCastExtractor.onGenerationEnded(generationMeta,{interactive:true});
        }
        // The host's message formatter folds the bubble synchronously. Reconcile visible history once per event burst.
        void castViewScheduler.queue();
        return;
      }
      emit();
    },
    prepareUserData,
    textResources: baseline.textResources,
    ensureSharedBodies: terms ? (ids,sync) => terms.ensureBodies(ids, baseline.data,sync) : undefined,
  });
  sessionRef = session;
  const readPlaceIndex=createPlaceReadingLookup(session,store,()=>viewRevision);
  catalog.setPlaceRankSource?.({version:()=>viewRevision,read:()=>{
    const settings=session.engine.normalizeSettings(store.read().livingJapanSettings);
    const fields=['peerQuotaScene','peerUniformQuota','peerQuotaProfiles','peerPlaceQuotas','adultPlacesMode'];
    const typeIndex=pointTypeIndex(session.engine.data);
    const customTypeQuotas=Object.fromEntries(typeIndex.rows.filter(row=>row.standardId!==row.id)
      .map(row=>[row.id,effectivePeerQuota(settings,row.id,undefined,{typeIndex})]));
    return {settings:Object.fromEntries(fields.map(key=>[key,settings[key]])),customTypeQuotas,favorites:effectiveFavoritePlaceIds(settings,baseline.data),
      bodies:[...readPlaceIndex().bodyIds],bindings:[...new Set(Object.values(session.engine.data.materialLibrary?.bindings || {}).filter(b=>b.enabled!==false).map(b=>b.entityId))]};
  }});
  await session.start();
  installCastMessageFormatter(readContext(), { isEnabled: isCastUiEnabled });
  if (!workflowDemo) {
    let castSettings, castSettingsEngine, castSettingsRevision;
    const readCastSettings = () => {
      const saved = store.read();
      if (castSettingsEngine !== session.engine || castSettingsRevision !== saved.revision) {
        castSettings = session.engine.normalizeSettings(saved.livingJapanSettings);
        castSettingsEngine = session.engine;
        castSettingsRevision = saved.revision;
      }
      return castSettings;
    };
    castReadsInline = () => {
      const settings = readCastSettings();
      return settings.masterEnabled !== false && settings.castTrackingEnabled !== false && settings.castSourceMode !== 'sub_api';
    };
    document.addEventListener('input', onComposerInput);
    castTracker = createCastFloorTracker({
      getContext: readContext,
      getCatalog: () => catalog,
      getEngine: () => session.engine,
      getStore: () => store,
      getSettings: readCastSettings,
      getPrepareRequest: () => prepareUserData?.prepareRequest || null,
      onChange: () => { castUi?.render(); if (shell && !shell.hidden) emit('cast'); },
    });
    castUi = createCastInteractionUI({
      document,
      window,
      store,
      readPlaceData: () => session.runtime.readPlaceData(),
      entry,
      tracker: castTracker,
      getSettings: readCastSettings,
      getContext: readContext,
      getEngine: () => session.engine,
      getCatalog: () => catalog,
      getBaseline: () => publicBaseline,
      getBoard: () => board,
      baseUrl,
      fetcher,
      openMainPanel: () => open(),
      refreshSession: () => session.refresh(),
      getSelectedMapPlace: () => state.selected || (state.selectedId && catalog.get?.(state.selectedId)) || null,
      beginMapPlacePickForChar: ({ charId, charName, surface }) => bridge.beginCastMapPick({ mode: 'character', charId, charName, surface }),
      onOpenAnchorPlanner: () => bridge.openCastAnchorPlanner?.(),
      onOpenCastPanel: () => bridge.openCastPanel?.(),
      onTriggerSubApiCastRefresh: () => subApiCastExtractor?.extractForLatestFloor?.({ force: true, allowBeforeUser: true }),
    });
    ensureCastStyles(document);
    for (const key of ['WORLDINFO_UPDATED', 'WORLDINFO_SETTINGS_UPDATED', 'CHARACTER_EDITED', 'GROUP_UPDATED', 'PERSONA_CHANGED', 'PERSONA_UPDATED']) {
      const event = context?.eventTypes?.[key];
      if (!event || !context.eventSource?.on) continue;
      const listener = key === 'WORLDINFO_UPDATED' ? onBookChange : () => onBookChange();
      context.eventSource.on(event, listener);
      bookEventListeners.push([event, listener]);
    }
    subApiCastExtractor = createSubApiCastExtractor({
      onDiagnostic,
      waitForPostReply: session.runtime.waitForPostReply,
      pendingPostReplyWorld: session.runtime.pendingPostReplyWorld,
      getCatalog: () => catalog,
      getContext: readContext,
      getStore: () => store,
      getEngine: () => session.engine,
      tracker: castTracker,
      fetcher,
      onSwipeStateChange: () => {
        upgradeRenderedChatCastBlocks(document, {
          isEnabled: isCastUiEnabled,
          context: readContext,
          subApiExtractor: subApiCastExtractor,
        });
      },
    });
    fastSemanticController = createPreSendFastSemanticController({
      timelineKey: index=>castTracker?.timelineKey?.(index),
      onDiagnostic,
      document,
      getBoard: () => board,
      getContext: readContext,
      getStore: () => store,
      getEngine: () => session.engine,
      getCatalog: () => sessionPlaceCatalog,
      readMapAppend: (chat,userIdx,visibleFloor) => readMapAppend(sessionPlaceCatalog,chat,userIdx,visibleFloor),
      getPrepareRequest: () => prepareUserData?.prepareRequest,
      tracker: castTracker,
      fetcher,
    });
    anchorModal = createCastAnchorPlannerModal({
      onDiagnostic,
      document,
      window,
      store,
      getContext: readContext,
      getCatalog: () => catalog,
      getEngine: () => session.engine,
      getSelectedMapPlace: () => state.selected || (state.selectedId && catalog.get?.(state.selectedId)) || null,
      getActiveStagePlace: () => castTracker?.getState?.()?.mainPlace || state.selected || (state.selectedId && catalog.get?.(state.selectedId)) || null,
      hasAnchorEntry: () => Boolean(castTracker?.getState?.()?.hasAnchorWorldbookEntry),
      saveSettingsPatch: async patch => {
        const next = session.engine.normalizeSettings({ ...store.read().livingJapanSettings, ...patch });
        await session.runtime.saveSettings(next);
      },
      openCharacterBookSetup: () => bridge.openCharacterBookSetup(),
      cleanInjectedCharacterWorldbook: opts => bridge.cleanInjectedCharacterWorldbook(opts),
      inspectEnvironmentReadiness: opts => bridge.inspectEnvironmentReadiness(opts),
      beginMapPick: req => bridge.beginCastMapPick(req),
      beginScopePick: req => bridge.beginCastScopePick(req),
      fetcher,
      onSaved: async bookName => {
        castTracker?.invalidateWorldbooks(bookName);
        await castRefreshScheduler.queue(CAST_REFRESH_DELAY_MS);
        await session.refresh();
        emit();
      },
    });
    void castTracker.refresh();
  }
  let shownComposition = composed;
  let previewRequest = 0;
  // Workbench live map preview updates ONLY the UI map/browse catalog overlay — never session.replaceContent() or metroNames.
  async function activateDraftPreviews(drafts = []) {
    const request = ++previewRequest;
    const layers = (drafts || []).filter(file => file?.places?.length || file?.withdrawnPlaceIds?.length || file?.defaultSettings);
    if (!layers.length) {
      if (shownComposition !== composed) {
        catalog.setAuthorPlaces(composed?.places || [], composed?.withdrawnIds || [], composed?.placeAliases, { previewOnly: false });
        shownComposition = composed;
        emit();
      }
      return;
    }
    const works = [...(publicBoard?.works || (publicBoard?.work ? [publicBoard.work] : [])), ...layers];
    const selection = await resolveMapContent(
      { ...publicBoard, works, work: works.at(-1) },
      { baseData: publicBaseline.data, baseUrl, fetcher, packSnapshot, terrainCatalog: externalBoard ? undefined : catalog },
    );
    if (request !== previewRequest) return;
    const nextComposition = selection?.content || composed;
    const previous = shownComposition;
    try {
      catalog.setAuthorPlaces(nextComposition?.places || [], nextComposition?.withdrawnIds || [], nextComposition?.placeAliases, { previewOnly: true });
      shownComposition = nextComposition;
      emit();
    } catch (error) {
      catalog.setAuthorPlaces(previous?.places || [], previous?.withdrawnIds || [], previous?.placeAliases, { previewOnly: previous !== composed });
      throw error;
    }
  }
  const updates = suppliedUpdates || createUpdateManager({ context, channel:testChannel, extensionName: String(baseUrl).split('/').filter(Boolean).at(-1) });
  let shell = null, shellViewport = null, shellScroll = null, frame = null, activeLayout = null, sizeDrag = null;
  entry.setQuotaDraftReader?.(scene => frame?.contentWindow?.LivingJapanView?.modules.settings?.quotaEditsForScene(scene),
    () => pointTypeIndex(session.engine.data));
  entry.setAnchorPlannerOpener?.(() => bridge.openCastAnchorPlanner?.());
  entry.setCastPanelOpener?.(() => bridge.openCastPanel?.());
  let guardDestination, readyGuardFrame;
  let layoutFrames, warmTimer, layoutSaveTimer, layoutChange;
  const initialPreferences = store.read();
  if (entry.setAmbientState) {
    ambient = createFloatingAmbient({doc:document, entry, getEngine:() => session.engine, getChat:() => readContext().chat || []});
    ambient.settingsChanged(initialPreferences[session.engine.data.settingsKey]);
  }
  let themePreference = readThemePreference(initialPreferences);
  const resizeHandles = [];
  let inputObserver = null;
  // LJ-WINDOW-GEOMETRY-20261102: each layout restores one saved geometry inside the visible outer-frame bounds.
  const geometryKey = mode => mode === 'desktop' ? 'horizontal' : mode === 'portrait' ? 'vertical' : null;
  function geometrySlots(preferences = {}) {
    const saved = preferences.panelGeometry;
    if (saved && ('horizontal' in saved || 'vertical' in saved)) return { horizontal: saved.horizontal || null, vertical: saved.vertical || null };
    return { horizontal: null, vertical: null, ...(saved ? { [preferences.panelLayoutMode === 'vertical' ? 'vertical' : 'horizontal']: saved } : {}) };
  }
  const geometries = geometrySlots(initialPreferences.livingJapanUIPreferences);
  let geometrySave = Promise.resolve();
  function currentGeometry() {
    return { x: parseFloat(shellViewport.style.left), y: parseFloat(shellViewport.style.top), width: parseFloat(shell.style.width), height: parseFloat(shell.style.height) };
  }
  function persistGeometry(value = currentGeometry()) {
    const key = geometryKey(shell.dataset.layout);
    if (!key) return geometrySave;
    const geometry = value && { ...value };
    geometries[key] = geometry;
    geometrySave = store.update(data => {
      const preferences = data.livingJapanUIPreferences || {};
      data.livingJapanUIPreferences = { ...preferences, panelGeometry: { ...geometrySlots(preferences), [key]: geometry } };
      return data;
    }).catch(error => { frame?.contentWindow?.LivingJapanView?.ui?.notify(error.message, 'error'); });
    return geometrySave;
  }
  function changeGeometry(value) {
    const key = geometryKey(shell.dataset.layout);
    if (!key) return;
    geometries[key] = value;
    sizeFrame();
    geometries[key] = currentGeometry();
  }
  let requestedLayout = initialPreferences.extensionUi?.layout || 'auto';
  let previewLayoutOverride = false, mobileRest = null, mobileFocusRest = null, mobileKeyboard = false;
  const isPhone = () => {
    const shortSide = Math.min(window.screen?.width || Infinity, window.screen?.height || Infinity);
    return shortSide <= 600 && (window.navigator?.maxTouchPoints > 0 || window.matchMedia?.('(pointer: coarse)').matches);
  };
  const isPinned=data=>(data.extensionUi?.pinned??data.livingJapanUIPreferences?.panelPinned)!==false;
  let pinned=isPinned(initialPreferences);
  const state = { regionCode: externalBoard ? board.id : catalog.initialRegionCode(), selectedId: null, routeOrigin: null, routeDestination: null, travelMode: 'public_transit', page: 'map', history: [] };
  // LJ-PREVIEW-WINDOW-01: explicit layouts and one in-frame close control share a bounded shell.
  function layout() {
    if (isPhone() && !previewLayoutOverride) return 'mobile';
    return requestedLayout === 'auto' ? (window.innerWidth <= 600 ? 'mobile' : 'desktop') : requestedLayout;
  }
  function hasTextFocus() {
    let focused = document.activeElement;
    try { if (focused === frame) focused = frame.contentDocument?.activeElement || frame.contentWindow?.document?.activeElement; } catch {}
    return focused?.isContentEditable || focused?.tagName === 'TEXTAREA'
      || (focused?.tagName === 'INPUT' && !['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'file', 'hidden'].includes(focused.type));
  }
  // LJ-WINDOW-BOUNDS-20261102: PC uses browser walls; mobile keeps a resting canvas and lifts it above the keyboard.
  function mobileBounds({ left, top, width, height }) {
    const input = document.getElementById('send_textarea');
    const box = input?.getBoundingClientRect(), bottom = top + height;
    const inputVisible = box?.width > 0 && box.height > 0 && box.bottom > top;
    const style = inputVisible ? window.getComputedStyle?.(input) : null;
    const peek = inputVisible ? Math.min(box.height, Math.max(32, Math.min(64, (parseFloat(style?.lineHeight) || 20) * 2 + (parseFloat(style?.paddingTop) || 0) + (parseFloat(style?.paddingBottom) || 0)))) : 0;
    const gap = inputVisible ? Math.max(0, bottom - box.bottom) : 0;
    const rotated = mobileRest && Math.abs(width - mobileRest.width) > 2;
    if (rotated) { mobileRest = mobileFocusRest = null; mobileKeyboard = false; }
    const focused = hasTextFocus();
    if (focused && !mobileFocusRest && mobileRest) mobileFocusRest = { ...mobileRest };
    if (!focused && !mobileKeyboard) mobileFocusRest = null;
    const resting = mobileFocusRest || mobileRest, drop = resting ? resting.visualHeight - height : 0;
    if (resting && drop > Math.max(100, resting.visualHeight * .18) && focused) mobileKeyboard = true;
    if (resting && drop > 2 && (focused || mobileKeyboard)) {
      mobileRest = resting;
      const raisedBottom = Math.min(bottom - resting.gap, inputVisible ? box.bottom : bottom) - resting.peek;
      return { left, top: raisedBottom - resting.height, width, height: resting.height };
    }
    if (mobileKeyboard && drop <= 2) { mobileKeyboard = false; mobileFocusRest = null; }
    // Input growth alone does not rewrite the canvas; browser size/orientation changes do.
    if (!mobileRest || height !== mobileRest.visualHeight || top !== mobileRest.top || left !== mobileRest.left) {
      mobileRest = { left, top, width, visualHeight: height, height: Math.max(1, height - gap - peek), gap, peek };
    }
    return { left, top, width, height: mobileRest.height };
  }
  function sizeFrame() {
    if (!shell) return;
    const visual = window.visualViewport;
    const left = visual?.offsetLeft || 0, top = visual?.offsetTop || 0;
    const availableWidth = visual?.width || window.innerWidth;
    const availableHeight = Math.max(1, visual?.height || window.innerHeight), mode = shell.dataset.layout, geometry = geometries[geometryKey(mode)];
    let width, height, viewportWidth, viewportHeight, mobile;
    if (mode === 'mobile') {
      mobile = mobileBounds({ left, top, width: availableWidth, height: availableHeight });
      width = viewportWidth = mobile.width; height = viewportHeight = mobile.height;
    } else {
      const ratio = mode === 'portrait' ? 0.5 : 8 / 5, minimum = mode === 'portrait' ? 640 : 600;
      const fitted = Math.max(minimum, Math.min(availableHeight - 8, (availableWidth - 8) / ratio));
      const savedHeight = Number(geometry?.height);
      height = Math.max(minimum, Math.min(geometry && Number.isFinite(savedHeight) ? savedHeight : fitted, fitted)); width = height * ratio;
      viewportWidth = Math.min(availableWidth, width + 8 + (height > availableHeight - 8 ? 16 : 0));
      viewportHeight = Math.min(availableHeight, height + 8 + (width > availableWidth - 8 ? 16 : 0));
    }
    const x = Math.min(left + availableWidth - viewportWidth, Number.isFinite(geometry?.x) ? geometry.x : left + (availableWidth - viewportWidth) / 2);
    const y = Math.min(top + availableHeight - viewportHeight, Number.isFinite(geometry?.y) ? geometry.y : top + (availableHeight - viewportHeight) / 2);
    Object.assign(shell.style, { width: `${width}px`, height: `${height}px` });
    Object.assign(shellViewport.style, { left: `${mobile ? mobile.left : Math.max(left, x)}px`, top: `${mobile ? mobile.top : Math.max(top, y)}px`, width: `${viewportWidth}px`, height: `${viewportHeight}px` });
    Object.assign(shellScroll.style, { width: `${Math.max(1, viewportWidth - (mode === 'mobile' ? 0 : 8))}px`, height: `${Math.max(1, viewportHeight - (mode === 'mobile' ? 0 : 8))}px` });
    if (mode === 'portrait' || mode === 'mobile') {
      const innerWidth = shell.clientWidth || Math.round(width - 2), innerHeight = shell.clientHeight || Math.round(height - 2);
      const box = narrowFrameGeometry(mode, width, innerWidth, innerHeight);
      frame.dataset.windowLayout = box.windowLayout;
      if (frame.contentDocument?.body) frame.contentDocument.body.dataset.windowLayout = box.windowLayout;
      Object.assign(frame.style, { position: 'absolute', width: `${box.width}px`, height: `${box.height}px`, transformOrigin: 'top left', transform: `scale(${box.scale})`, left: `${(innerWidth - box.width * box.scale) / 2}px`, top: `${(innerHeight - box.height * box.scale) / 2}px` });
    } else Object.assign(frame.style, { position: '', width: frame.hidden ? Math.round(width - 2) + 'px' : '',
      height: frame.hidden ? Math.round(height - 2) + 'px' : '', transformOrigin: '', transform: '', left: '', top: '' });
    for (const handle of resizeHandles) handle.hidden = mode === 'mobile';
  }
  function mountWindowDrag(handle) {
    if (!handle || !geometryKey(shell?.dataset.layout)) return () => {};
    // LJ-R20-WINDOW-DRAG: preserve a normal click until the pointer has moved six host pixels.
    let drag = null;
    const childWindow = handle.ownerDocument.defaultView, childFrame = childWindow.frameElement;
    handle.dataset.windowDrag = 'true';
    const hostPoint = event => {
      if (event.currentTarget === window) return {x:event.clientX, y:event.clientY};
      const rect = childFrame.getBoundingClientRect();
      return { x: rect.left + event.clientX * rect.width / childFrame.clientWidth, y: rect.top + event.clientY * rect.height / childFrame.clientHeight };
    };
    const blockClick = event => {
      if (!event.detail) return;
      handle.removeEventListener('click',blockClick,true);
      event.preventDefault(); event.stopImmediatePropagation();
    };
    const down = event => {
      if (drag || event.button !== 0 || event.isPrimary === false || !geometryKey(shell.dataset.layout)) return;
      handle.removeEventListener('click',blockClick,true);
      if (event.target.closest?.('input,select,textarea,[contenteditable]')) return;
      const listeners = new AbortController(), signal = listeners.signal;
      drag = {id:event.pointerId, point:hostPoint(event), geometry:currentGeometry(), moving:false, listeners};
      for (const scope of [window, childWindow]) {
        scope.addEventListener('pointermove',move,{capture:true,signal});
        scope.addEventListener('pointerup',end,{capture:true,signal});
        scope.addEventListener('pointercancel',end,{capture:true,signal});
        scope.addEventListener('lostpointercapture',end,{capture:true,signal});
        scope.addEventListener('blur',end,{signal});
      }
    };
    const move = event => {
      if (!drag || drag.id !== event.pointerId) return;
      if (event.pointerType === 'mouse' && !(event.buttons & 1)) { end(event); return; }
      const point = hostPoint(event);
      const dx = point.x - drag.point.x, dy = point.y - drag.point.y;
      if (!drag.moving) {
        // A scaled iframe can report a six-pixel mouse move a few millionths short.
        if (Math.round(Math.hypot(dx,dy) * 10000) < 60000) return;
        drag.moving = true; handle.dataset.windowDragging = 'true';
        try { handle.setPointerCapture(event.pointerId); } catch {}
        handle.addEventListener('click',blockClick,true);
      }
      changeGeometry({ ...drag.geometry, x: drag.geometry.x + dx, y: drag.geometry.y + dy });
    };
    const end = event => {
      if (!drag || (event?.pointerId != null && event.pointerId !== drag.id)) return;
      // On the first press, focusing the iframe blurs the host window inside the same active tab.
      if (event?.type === 'blur' && event.currentTarget === window && event.isTrusted
        && document.hasFocus() && document.activeElement === childFrame) return;
      // Touch can transfer implicit capture from the pressed tab to the header.
      if (event?.type === 'lostpointercapture' && event.target !== handle
        && event.target?.closest?.('[data-window-drag]') === handle && handle.hasPointerCapture(drag.id)) return;
      const {id,moving,listeners} = drag;
      drag = null; delete handle.dataset.windowDragging;
      listeners.abort();
      if (handle.hasPointerCapture?.(id)) handle.releasePointerCapture(id);
      if (moving) void persistGeometry();
    };
    handle.addEventListener('pointerdown',down);
    return () => {
      end(); handle.removeEventListener('pointerdown',down); handle.removeEventListener('click',blockClick,true);
      delete handle.dataset.windowDrag;
    };
  }
  function mountSizeControl() {
    const fitSize = () => { if (!geometryKey(shell.dataset.layout)) return; geometries[geometryKey(shell.dataset.layout)] = null; sizeFrame(); void persistGeometry(null); };
    for (const edge of ['right', 'bottom', 'corner']) {
      const handle = document.createElement('button'); handle.id = `living-japan-resize${edge === 'corner' ? '' : `-${edge}`}`; handle.type = 'button';
      handle.dataset.resizeEdge = edge;
      handle.title = '拖动边缘调整大小；双击恢复适配'; handle.setAttribute('aria-label', '调整界面大小；方向键调整，回车恢复适配');
      shellViewport.append(handle); resizeHandles.push(handle);
      handle.addEventListener('pointerdown', event => {
        if ((event.button != null && event.button !== 0) || !geometryKey(shell.dataset.layout)) return;
        event.preventDefault(); event.stopPropagation();
        const box = shellViewport.getBoundingClientRect();
        sizeDrag = { id: event.pointerId, edge, x: event.clientX, y: event.clientY, height: parseFloat(shell.style.height), left: box.left, top: box.top };
        handle.setPointerCapture(event.pointerId);
      });
      handle.addEventListener('pointermove', event => {
        if (!sizeDrag || sizeDrag.id !== event.pointerId || sizeDrag.edge !== edge) return;
        const ratio = shell.dataset.layout === 'portrait' ? 0.5 : 8 / 5;
        const dx = event.clientX - sizeDrag.x, dy = event.clientY - sizeDrag.y;
        const delta = edge === 'right' ? dx / ratio : edge === 'bottom' ? dy : (dx * ratio + dy) / (ratio * ratio + 1);
        changeGeometry({ x: sizeDrag.left, y: sizeDrag.top, height: sizeDrag.height + delta });
      });
      const endSize = event => { if (sizeDrag?.id !== event.pointerId || sizeDrag.edge !== edge) return; sizeDrag = null; if (handle.hasPointerCapture?.(event.pointerId)) handle.releasePointerCapture(event.pointerId); void persistGeometry(); };
      handle.addEventListener('pointerup', endSize); handle.addEventListener('pointercancel', endSize); handle.addEventListener('lostpointercapture', endSize);
      handle.addEventListener('dblclick', fitSize);
      handle.addEventListener('keydown', event => {
        if (!geometryKey(shell.dataset.layout)) return;
        if (event.key === 'Enter' || event.key === 'Home') { event.preventDefault(); fitSize(); }
        if (['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(event.key)) {
          event.preventDefault(); changeGeometry({ ...currentGeometry(), height: parseFloat(shell.style.height) + (['ArrowLeft', 'ArrowUp'].includes(event.key) ? -20 : 20) }); void persistGeometry();
        }
      });
    }
    window.addEventListener('resize', sizeFrame);
    window.visualViewport?.addEventListener('resize', sizeFrame); window.visualViewport?.addEventListener('scroll', sizeFrame);
    if (window.ResizeObserver) {
      inputObserver = new window.ResizeObserver(sizeFrame);
      for (const id of ['send_textarea', 'preview-input']) { const input = document.getElementById(id); if (input) inputObserver.observe(input); }
    }
  }
  function syncShellTheme(data) {
    if (data) themePreference = readThemePreference(data);
    if (!shellViewport || !shell) return;
    const pref = themePreference;
    const night = pref === 'night' || (pref === 'auto' && window.matchMedia?.('(prefers-color-scheme: dark)')?.matches);
    shellViewport.dataset.theme = shell.dataset.theme = night ? 'night' : 'day';
  }
  function startMapRead(node) {
    node.dataset.warming = node.dataset.warmPrepared = 'true';
    node.contentWindow?.dispatchEvent(new Event('living-japan-layout-active'));
  }
  function warmOtherLayout(prepareMap = false) {
    clearTimeout(warmTimer);
    if (isPhone() || shell?.hidden || !['desktop','portrait'].includes(activeLayout)) return;
    const next = activeLayout === 'desktop' ? 'portrait' : 'desktop';
    if (prepareMap && state.page === 'map' && !state.placeEditor && !workflowDemo) {
      const node = layoutFrames.preload(next);
      if (node.contentWindow?.LivingJapanView || node.dataset.warmPrepared) return;
      const width = window.visualViewport?.width || window.innerWidth, height = window.visualViewport?.height || window.innerHeight;
      const ratio = next === 'portrait' ? .5 : 8 / 5, minimum = next === 'portrait' ? 640 : 600;
      const fitted = Math.max(minimum, Math.min(height - 8, (width - 8) / ratio));
      const h = Math.max(minimum, Math.min(geometries[geometryKey(next)]?.height || fitted, fitted));
      const w = h * ratio - 2, innerH = h - 2;
      const box = next === 'portrait' ? narrowFrameGeometry(next, h * ratio, w, innerH) : { width: w, height: innerH, windowLayout: next };
      node.dataset.windowLayout = box.windowLayout;
      Object.assign(node.style,{width:`${box.width}px`,height:`${box.height}px`});
      startMapRead(node);
    } else if (!layoutFrames.has(next)) warmTimer = setTimeout(() => layoutFrames.preload(next), 50);
  }
  function renderFrame(resume) {
    const next = layout();
    const switching = activeLayout !== next;
    if (switching) readyGuardFrame = null;
    frame = layoutFrames.select(next);
    delete frame.dataset.warming;
    activeLayout = next;
    shell.dataset.layout = shellViewport.dataset.layout = next;
    syncShellTheme();
    sizeFrame();
    if (switching) shellScroll.scrollTop = shellScroll.scrollLeft = 0;
    const view = frame.contentWindow?.LivingJapanView;
    if (resume?.focus) frame.focus({preventScroll:true});
    if (view) void view.activateLayout(resume);
    else {
      frame.layoutResume = resume;
      frame.contentWindow?.dispatchEvent(new Event('living-japan-layout-active'));
    }
    warmOtherLayout();
  }
  async function close() {
    const view = frame?.contentWindow?.LivingJapanView;
    if (view?.leave && !(await view.leave())) return;
    await geometrySave;
    view?.ui?.guide?.close();
    clearTimeout(warmTimer);
    view?.suspendLayout();
    readyGuardFrame = guardDestination = null;
    if (state.castPlacePick) {
      const canceled = state.castPlacePick;
      state.castPlacePick = null;
      if (canceled.mode === 'anchor') canceled.onCancel?.();
    }
    if (state.castScopePick) {
      const canceledScope = state.castScopePick;
      state.castScopePick = null;
      canceledScope.onCancel?.();
    }
    if (shell) shell.hidden = shellViewport.hidden = true;
    entry.setOpen?.(false);
  }
  function closeIfEditingExclusive() {
    if (shell && !shell.hidden && frame?.contentDocument?.querySelector('[data-lj-exclusive-modal]')) return close();
  }
  function ensureShell() {
    if (shell) return;
    shell = document.createElement('section'); shell.id = 'living-japan-shell'; shell.setAttribute('aria-label', '活点地图');
    layoutFrames = createLayoutFrames(shell, baseUrl);
    shellViewport = document.createElement('div'); shellViewport.id = 'living-japan-viewport';
    shellScroll = document.createElement('div'); shellScroll.id = 'living-japan-scroll';
    shell.hidden = shellViewport.hidden = true;
    shellScroll.append(shell); shellViewport.append(shellScroll); document.body.append(shellViewport); mountSizeControl();
  }
  // LJ-TOUR-MAP-READ: prepare the real first frame, then reveal that same document when requested.
  function prepareFirstMap() {
    if (workflowDemo || packages?.required || (shell && !shell.hidden)) return;
    ensureShell();
    const mode = layout(), node = layoutFrames.preload(mode);
    if (node.contentWindow?.LivingJapanView || node.dataset.warmPrepared) return;
    frame = node;
    shell.dataset.layout = shellViewport.dataset.layout = mode;
    syncShellTheme(); sizeFrame();
    startMapRead(node);
  }
  function showWorkspace() {
    ensureShell();
    shell.hidden = shellViewport.hidden = false; renderFrame(); entry.setOpen?.(true);
  }
  function enterWorkspace() {
    if (packages?.required) return packages.open({focusId:'metro', required:true});
    showWorkspace();
  }
  async function open({offerTour = true} = {}) {
    if (offerTour && workflowTour && !externalBoard && (!shell || shell.hidden)) {
      await beforeTour();
      if (disposed) return;
      void workflowTour.offer(enterWorkspace).catch(error => entry.setError?.(error));
      if (workflowTour.isOpen()) return;
    }
    return enterWorkspace();
  }
  // LJ-R41-GUARD-ACTIONS: route to the live layout after it has finished its first render.
  async function runGuardAction(action) {
    if (action === 'setup-worldbook') return bridge.openCharacterBookSetup();
    if (action === 'copy') {
      const text = '{{livingjapan}}';
      if (window.navigator.clipboard?.writeText) return window.navigator.clipboard.writeText(text);
      const field = document.createElement('textarea');
      field.value = text;
      document.body.append(field);
      try {
        field.select();
        if (!document.execCommand('copy')) throw new Error('浏览器未允许复制，请手动复制 {{livingjapan}}');
      } finally { field.remove(); }
      return;
    }
    if (packages?.required) return enterWorkspace();
    if (readyGuardFrame && shell && !shell.hidden) return readyGuardFrame.LivingJapanView.openGuardDestination(action);
    guardDestination = action;
    if (!shell || shell.hidden) showWorkspace();
  }
  const workflowTour = workflowDemo ? null : createWorkflowTourHost({
    baseUrl, store, layout, onOpen:prepareFirstMap, onClose:checkCharacterBook,
  });
  const currentBookKey = () => companionSetupKey(readContext());
  async function beforeTour() {
    let key;
    do {
      key = currentBookKey();
      await checkCharacterBook();
    } while (!disposed && currentBookKey() !== key);
  }
  if (!workflowDemo) {
    let seenThisSession = false;
    characterBookSetup = createCharacterBookOnboarding({
      getKey:currentBookKey,
      inspect:() => inspectCompanionSetup(readContext, {doc:document}),
      tourIsOpen:() => workflowTour.isOpen(),
      isFirstVisit:() => !seenThisSession && !readContext()?.extensionSettings?.huodianMapCharacterBookPromptSeen,
      markVisited() {
        seenThisSession = true;
        const ctx = readContext();
        if (ctx?.extensionSettings) {
          ctx.extensionSettings.huodianMapCharacterBookPromptSeen = true;
          ctx.saveSettingsDebounced?.();
        }
      },
      show:(setup, signal) => showCharacterBookWizard({
        document, setup, signal, theme:readThemePreference(store.read()),
        onConfirm:opts => repairWorldbook(injectCompanionEntriesIntoBoundCharacterBook, {
          ...opts, targetKey:setup.key, groupId:setup.groupId,
        }),
        onUnselectLegacy:names => unselectLegacyCompanionBooks(readContext, {doc:document, names}),
      }),
    });
    const readyEvent = context?.eventTypes?.APP_READY;
    if (readyEvent && context.eventSource?.on) {
      const onReady = () => { void checkCharacterBook(); };
      context.eventSource.on(readyEvent, onReady);
      bookEventListeners.push([readyEvent, onReady]);
    }
  }
  const updateMaterials = async (change,...args)=>{
    await change(...args, fixed => createBaselineEngine({...baseline.data,sharedMaterials:fixed},store.read()),regionRows());
    baseline.data.sharedMaterials=terms.registration(undefined,regionRows());
    await session.refresh(true);
    emit();
  };
  const bridge = {
    reportSubApiDiagnostic:onDiagnostic, readSubApiDiagnostic:subApiDiagnostics.read,
    reconcileSubApiBindings: () => bindingSync.refresh(),
    baseline, session, store, catalog, board, updates, updateNotices, get context() { return readContext(); }, baseUrl, state, fetcher, packages, interfacePreferences, localWorks, workshop, sharedMaterialTransportFor,
    activateDraftPreviews,
    clearDraftPreviews: () => activateDraftPreviews([]),
    isDraftPreviewActive: () => shownComposition !== composed,
    get missingWorkReserve() { return Boolean(shownComposition?.missingReserveIds?.length); },
    get missingWorkRegionPacks() { return shownComposition?.missingRegionPackIds || []; },
    get viewRevision() { return viewRevision; },
    async saveMapSideWidth(width) {
      try {
        await store.update(data => {
          const preferences = data.livingJapanUIPreferences ||= {};
          if (Number.isFinite(width)) preferences.mapSideWidth = width;
          else delete preferences.mapSideWidth;
          splitHeightWrite = data.revision + 1;
        });
      } finally { splitHeightWrite = null; }
    },
    async saveMapSplitHeight(layout, height) {
      try {
        await store.update(data => {
          const preferences = data.livingJapanUIPreferences || {};
          const heights = { ...preferences.mapSplitHeights };
          if (Number.isFinite(height)) heights[layout] = height;
          else delete heights[layout];
          data.livingJapanUIPreferences = { ...preferences, mapSplitHeights: heights };
          splitHeightWrite = data.revision + 1;
        });
      } finally {
        splitHeightWrite = null;
      }
    },
    get placeReadingIndex() { return readPlaceIndex(); },
    layoutReady(win) {
      if (frame?.contentWindow !== win || shell.hidden) return;
      readyGuardFrame = win;
      if (guardDestination) {
        const action = guardDestination;
        guardDestination = null;
        win.LivingJapanView.openGuardDestination(action).catch(error => entry.setError?.(error));
      }
      warmOtherLayout(true);
    },
    sharedMaterials: terms ? { list:terms.list, readEdition:terms.readEdition, receive:terms.receive, previousFragments:terms.previousFragments,
      registration:terms.registration,ensureBodies:terms.ensureBodies,sources:terms.sources,
      adopt:(key,version)=>updateMaterials(terms.adopt,key,version),
      chooseSource:(targetId,key)=>updateMaterials(terms.chooseSource,targetId,key),
    } : null,
    workflowDemo, workflowTour:workflowTour && { ...workflowTour, async start(...args) {
      await beforeTour();
      return !disposed && workflowTour.start(...args);
    } }, castTracker, castUi, subApiCastExtractor, fastSemanticController,
    openCastPanel: (opts = {}) => anchorModal?.open({ initialView: 'overview', ...opts }),
    openCastAnchorPlanner: (opts = {}) => anchorModal?.open({ initialView: 'overview', ...opts }),
    async beginCastScopePick(request = {}) {
      if (packages?.required) return enterWorkspace();
      const wasPanelOpen = Boolean(shell && !shell.hidden);
      state.castScopePick = {
        ...request,
        selectedIds: new Set(Array.isArray(request.selectedIds) ? request.selectedIds : []),
        wasPanelOpen,
      };
      if (readyGuardFrame && shell && !shell.hidden) {
        await readyGuardFrame.LivingJapanView.openGuardDestination('region');
        emit();
        return true;
      }
      guardDestination = 'region';
      showWorkspace();
      emit();
      return true;
    },
    toggleCastScopePickIds(ids = [], mode = 'toggle') {
      const pick = state.castScopePick;
      if (!pick) return false;
      const list = (Array.isArray(ids) ? ids : [ids]).filter(Boolean);
      if (!list.length) return false;
      applyScopeSelection(pick.selectedIds, list, mode);
      emit();
      return true;
    },
    async completeCastScopePick() {
      const pick = state.castScopePick;
      if (!pick) return false;
      const finalIds = [...pick.selectedIds];
      state.castScopePick = null;
      if (!pick.wasPanelOpen) await close();
      else emit();
      await pick.onPicked?.(finalIds);
      return true;
    },
    async cancelCastScopePick() {
      const pick = state.castScopePick;
      if (!pick) return false;
      state.castScopePick = null;
      if (!pick.wasPanelOpen) await close();
      else emit();
      pick.onCancel?.();
      return true;
    },
    async beginCastMapPick(request = {}) {
      if (packages?.required) return enterWorkspace();
      const wasPanelOpen = Boolean(shell && !shell.hidden);
      state.castPlacePick = { ...request, wasPanelOpen };
      if (readyGuardFrame && shell && !shell.hidden) {
        await readyGuardFrame.LivingJapanView.openGuardDestination('map');
        emit();
        return true;
      }
      guardDestination = 'map';
      showWorkspace();
      emit();
      return true;
    },
    async completeCastMapPick(entity) {
      const pick = state.castPlacePick;
      if (!pick || !entity) return false;
      state.castPlacePick = null;
      if (pick.mode === 'anchor' && typeof pick.onPicked === 'function') {
        if (!pick.wasPanelOpen) await close();
        else emit();
        await pick.onPicked(entity);
        return true;
      }
      await castTracker?.bindCharacterPlace?.(pick.charId, { placeEntity: entity });
      if (!pick.wasPanelOpen) await close();
      else emit();
      castUi?.focusCharacterAfterMapPick?.(pick.charId, pick.surface);
      return true;
    },
    async cancelCastMapPick() {
      const pick = state.castPlacePick;
      if (!pick) return false;
      state.castPlacePick = null;
      if (!pick.wasPanelOpen) await close();
      else emit();
      if (pick.mode === 'anchor') pick.onCancel?.();
      else castUi?.focusCharacterAfterMapPick?.(pick.charId, pick.surface);
      return true;
    },
    injectBoundCharacterWorldbook: (opts = {}) => repairWorldbook(injectCompanionEntriesIntoBoundCharacterBook, opts),
    cleanInjectedCharacterWorldbook: (opts = {}) => cleanInjectedEntriesFromBoundCharacterBook(readContext, {
      doc: document,
      ...opts,
    }).then(bookWriteCompleted),
    openCharacterBookSetup: () => characterBookSetup?.check(true),
    inspectEnvironmentReadiness: (opts = {}) => inspectWorldbook({includeTimeLocTargets: true, ...opts}),
    openPackages: (...args) => packages?.open(...args),
    canLeave: async ask => !frame?.contentWindow?.LivingJapanView?.leave || await frame.contentWindow.LivingJapanView.leave(ask),
    isOpen: () => Boolean(shell && !shell.hidden),
    get engine() { return session.engine; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async refresh() { await session.refresh(); emit(); },
    get phoneLayoutOnly() { return isPhone() && !document.getElementById('previewStatus'); },
    async setLayout(value) {
      if (!['auto', 'desktop', 'portrait', 'mobile'].includes(value)) return false;
      const preview = Boolean(document.getElementById('previewStatus'));
      if (isPhone() && !preview) return value === 'auto' || value === 'mobile';
      const change = async () => {
        if (value === requestedLayout) return true;
        const view = frame?.contentWindow?.LivingJapanView;
        const resume = await (view?.prepareLayoutChange() ?? true);
        if (!resume) return false;
        requestedLayout = value; previewLayoutOverride = preview && value !== 'auto';
        if (shell && !shell.hidden) renderFrame(resume);
        else if (shell) prepareFirstMap();
        clearTimeout(layoutSaveTimer);
        layoutSaveTimer = setTimeout(() => {
          void store.update(data => { layoutWrite = {revision:data.revision + 1, value}; data.extensionUi = { ...data.extensionUi, layout: value }; }).catch(error => {
            layoutWrite = null;
            const active = frame?.contentWindow?.LivingJapanView;
            if (active) active.ui.notify('窗口布局未保存：' + error.message, 'error'); else entry.setError?.(error);
          });
        }, 180);
        return true;
      };
      const operation = layoutChange ? layoutChange.then(change, change) : change();
      layoutChange = operation;
      try { return await operation; } finally { if (layoutChange === operation) layoutChange = null; }
    },
    append(name,entity) {
      const settings=session.engine.normalizeSettings(store.read().livingJapanSettings);
      const label = usesSurfaceNames(entity) ? name : session.engine.outputTextForScript(name,settings);
      const result = session.engine.appendPlaceNameToChatInput(document,label);
      if (result.ok && entity?.id) rememberReserveAppend(sessionPlaceCatalog,entity,label,readContext);
      return result;
    },
    rememberRoute(destination,text) {
      rememberReserveAppend(sessionPlaceCatalog,destination,text,readContext,'traffic');
    },
    appendTraffic(comment,destination) {
      const settings=session.engine.normalizeSettings(store.read().livingJapanSettings);
      const convert=text=>session.engine.outputTextForScript(text,settings);
      const text=Array.isArray(comment) ? comment.map(part=>typeof part==='string' ? convert(part) : part.placeName).join('') : convert(comment);
      const result=session.engine.appendTrafficToChatInput(document,text);
      if (result.ok) rememberReserveAppend(sessionPlaceCatalog,destination,text,readContext,'traffic');
      return result;
    },
    open, close, closeIfEditingExclusive, runGuardAction, prepareFirstMap, mountWindowDrag,
    guideHost: { document, openQuickMenu: () => entry.openMenu?.() },
    metrics: { startupMs: Math.round(performance.now() - started), baselineRelease: baseline.data.releaseId },
    destroy() {
      disposed = true;
      characterBookSetup?.destroy();
      bindingSync.destroy();
      castViewScheduler.destroy();
      castRefreshScheduler.destroy();
      for (const [event, listener] of bookEventListeners) (context.eventSource.off || context.eventSource.removeListener)?.call(context.eventSource, event, listener);
      document.removeEventListener('input', onComposerInput);
      bridge.closeWorkbench?.({force:true}); entry.setGuardSummary?.({kind:'none', chatChanged:true}); clearTimeout(warmTimer); workflowTour?.destroy(); fastSemanticController?.destroy(); subApiCastExtractor?.destroy(); anchorModal?.destroy(); castUi?.destroy(); layoutFrames?.destroy(); ambient?.destroy(); session.stop(); sessionBoardCatalog?.destroy?.(); catalog.destroy?.(); document.removeEventListener('click',outsideClick); unsubscribeStore(); unsubscribeInterface?.(); inputObserver?.disconnect(); window.removeEventListener('resize',sizeFrame); window.visualViewport?.removeEventListener('resize',sizeFrame); window.visualViewport?.removeEventListener('scroll',sizeFrame); shellViewport?.remove(); if(!suppliedEntry)entry.destroy(); listeners.clear(); },
  };
  globalThis.LivingJapanBridge = bridge;
  const outsideClick = event => {
    if (!shell || shell.hidden || pinned || workflowTour?.isOpen() || hasOpenFrameModal(frame)) return;
    if (document.querySelector?.('dialog[data-lj-exclusive-modal][open],dialog[data-lj-cast-anchor-modal][open],dialog.lj-character-book-wizard[open]')) return;
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    const hitProtected = path.some(node => node?.matches?.('[data-lj-region-panel],[data-lj-guide],[data-lj-exclusive-modal],[data-lj-cast-anchor-modal],[data-lj-workbench],[data-lj-workbench-dialog],#living-japan-workflow-tour,.lj-program-update-dialog,#living-japan-cast-pc,#living-japan-mobile-cast-bar,#living-japan-fast-semantic-bar'));
    if (hitProtected) return;
    if (shellViewport.contains(event.target) || entry.control?.contains(event.target) || button.contains(event.target)) return;
    if (!event.target.closest?.('[data-lj-region-panel],[data-lj-guide],[data-lj-exclusive-modal],[data-lj-cast-anchor-modal],[data-lj-workbench],[data-lj-workbench-dialog],#living-japan-workflow-tour,.lj-program-update-dialog,#living-japan-cast-pc,#living-japan-mobile-cast-bar,#living-japan-fast-semantic-bar')) void close();
  };
  document.addEventListener('click',outsideClick);
  const unsubscribeStore=store.subscribe((data, change) => {
    if (change === 'birdScale' || change === 'textareaHeights') return;
    ambient?.settingsChanged(data[session.engine.data.settingsKey]);
    pinned=isPinned(data); syncShellTheme(data);
    if (layoutWrite && layoutWrite.revision === data.revision && layoutWrite.value === data.extensionUi?.layout) { layoutWrite = null; return; }
    if (splitHeightWrite === data.revision) return;
    emit();
  });
  const bindingSync = watchSubApiBindings({ store, workshop, getContext:readContext,
    refreshSelectors() {
      const instance = bridge.workbenchInstance;
      if (instance?.shell?.isConnected) instance.reconcileSubApiBindings?.();
      anchorModal?.refreshSubApiBindings?.();
    },
  });
  await bindingSync.refresh().catch(error => console.error('[活点地图] 副接口引用清理未完成', error));
  void checkCharacterBook();
  return bridge;
}
