import {watchCreativeRequest} from './sub-api-task-diagnostics.js';
import { anchorDraftId, readAnchorDraft, restoreAnchorDraft, saveAnchorDraft } from './cast-anchor-draft.js';
import {cachedWorldbookCategories, UNCATEGORIZED} from './worldbook-categories.js';
import { createAnchorBudgetSource } from './cast-anchor-request-budget.js';
import { buildAreaSuggestionMessages } from './cast-anchor-area-suggestion.js';
import { prepareCandidateBatch } from './cast-anchor-candidates.js';
import { anchorPlaceHint, fillAnchorPlaceHints } from './cast-anchor-place-hints.js';
import { esc } from '../ui/dom.js';
import { educationAndWorkAnchors, readCharacterWorldbookCatalog } from './cast-character-reader.js';
import {
  aiQuickClassifyWorldbookEntries, buildStandardAnchorPath,
  collectForbiddenSharedWorldbookNames, inspectSpatialRegionScopes, loadLargeAreasForScopes,
  promoteHomeAnchorEntity, proposeCharacterAnchorCandidates, saveAnchorsToCharacterPrimaryWorldbook,
  suggestCharacterLargeAreas,
} from './cast-anchor-planner.js';
import { foldSmartKey } from './smart-name-folding.js';
import { requireNamedSubApiProfile, UNBOUND_SUB_API_ERROR } from './sub-api-bindings.js';

export function anchorBatchConnection(binding, resolvePlannerApi, getContext, externalSender) {
  return () => {
    const api = resolvePlannerApi();
    if (!api) throw new Error(UNBOUND_SUB_API_ERROR);
    if (api.binding !== binding) throw new Error('本次据点操作的副接口预设已更换，后续批次已停止。请确认新预设后重试。');
    if (api.config.mode === 'st_profile' && api.config.profileId !== '__active__') {
      requireNamedSubApiProfile(getContext?.(), api.config.profileId, externalSender);
    }
    return {config:api.config, apiKey:api.apiKey};
  };
}

export function splitAliases(raw) {
  if (Array.isArray(raw)) return raw.map(s => String(s || '').trim()).filter(Boolean);
  return String(raw || '')
    .split(/[,，、/／;；]+/u)
    .map(s => s.trim())
    .filter(Boolean);
}

export function cloneAnchor(c) {
  const aliases = splitAliases(c?.aliases);
  const {school,work} = educationAndWorkAnchors(c || {});
  return {
    name: String(c?.name || '').trim(),
    ...(aliases.length ? { aliases } : {}),
    ...(c?.isPlayerPersona ? { isPlayerPersona: true } : {}),
    profile: String(c?.profile || '').trim(),
    home: c?.home ? { ...c.home } : null,
    school: school ? { ...school } : null,
    work: work ? { ...work } : null,
    hangouts: Array.isArray(c?.hangouts) ? c.hangouts.filter(Boolean).map(h => ({ ...h })) : [],
  };
}

export function createAnchorWorkflow({
  modalState, dom, requests, document, getContext, getCatalog, getEngine, getActiveStagePlace,
  inspectEnvironmentReadiness, fetcher, onSaved, onDiagnostic, keyStorage, currentSettings, resolvePlannerApi, setStatus,
  currentViewScrollKey, rememberScrolls, restoreScrolls, render, updateStreamingDomInPlace,
}) {
  const draftDefaults = structuredClone(modalState);
  let contextSeq = 0;
  let areaLoadSeq = 0, classificationSeq = 0, placementSeq = 0;
  function ownsPanel() {
    return !modalState.chatSignature || modalState.chatSignature === anchorDraftId(getContext?.());
  }
  function watchPlacement(ctrl) {
    const sequence = ++placementSeq;
    return watchCreativeRequest(getContext,{includeFloor:modalState.includeMainStory === true, sequence,
      isCurrent:()=>requests.activeAbort === ctrl && placementSeq === sequence && ownsPanel(),report:onDiagnostic});
  }
  let indexedCatalog, indexedData, indexedStages;
  let manualSearchSeq = 0;

  async function refreshScopedLargeAreas() {
    const cat = getCatalog?.();
    const engine = getEngine?.();
    if (!cat || !modalState.scopeIndex) return;
    const seq = ++areaLoadSeq;
    const scopeIds = [...modalState.selectedScopeIds];
    if (!scopeIds.length) {
      modalState.loadingAreas = false;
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
        if (dom.dialog?.open && modalState.subView === 'wizard' && modalState.activeStep === 2) render();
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

  async function refreshChatCardContext({ preserveExistingDraft = true, extraBooksOverride = null, initialView } = {}) {
    const ctx = getContext?.() || {};
    const sig = anchorDraftId(ctx);
    const seq = ++contextSeq;
    const sameChat = preserveExistingDraft && sig === modalState.chatSignature && modalState.catalogReady;
    const saved = sameChat ? null : readAnchorDraft(sig, keyStorage());
    if (!sameChat) {
      requests.activeAbort?.abort();
      ++areaLoadSeq;
      restoreAnchorDraft(modalState, saved, draftDefaults);
      if (!saved && ['overview', 'wizard', 'manualEdit'].includes(initialView)) modalState.subView = initialView;
      modalState.chatSignature = sig;
      modalState.catalogReady = false;
      modalState.step3Streaming = false;
      modalState.scopedAreas = [];
      modalState.scopedAreaByKey = new Map();
      modalState.lastAiTrace = null;
      modalState.lastReceipt = null;
      modalState.deleteSelection = new Set();
      modalState.confirmBookCleanup = false;
      modalState.warnBanner = '';
    }
    modalState.loadingContext = !sameChat;
    if (!sameChat) render({ preserveScroll: false });

    try {
      await refreshReadinessOnly();
      if (seq !== contextSeq) return;
      modalState.forbiddenBookNames = collectForbiddenSharedWorldbookNames(ctx, document);
      const nextExtras = extraBooksOverride ?? modalState.extraLoadedBooks;
      const wbCat = await readCharacterWorldbookCatalog(ctx, {
        includePersona: true,
        additionalBooks: nextExtras,
        doc: document,
      });

      if (seq !== contextSeq || sig !== anchorDraftId(getContext?.())) return;
      modalState.bookContainsAnchors = Boolean(wbCat.cards?.[0]?.hasAnchorEntry);
      modalState.cards = wbCat.cards || [];
      modalState.primaryWorldbookLabel = wbCat.cards?.[0]?.primaryWorldbook || '';
      modalState.availableWorldbooks = wbCat.availableWorldbooks || [];
      modalState.extraLoadedBooks = nextExtras;
      modalState.wbEntries = wbCat.entries || [];
      modalState.aiQuickTags = cachedWorldbookCategories(modalState.wbEntries,currentSettings(),keyStorage()) || new Map();
      modalState.wbByKey = new Map(modalState.wbEntries.map(e => [e.entryKey, e]));
      if ((modalState.subView === 'reader' || modalState.resumeView === 'reader') && !modalState.wbByKey.has(modalState.readingEntryKey)) {
        if (modalState.subView === 'reader') modalState.subView = 'wizard';
        modalState.resumeView = 'wizard';
      }
      modalState.routeGroups = wbCat.routeGroups || [];
      modalState.personaInfo = wbCat.persona || null;

      const validKeys = new Set(modalState.wbEntries.map(e => e.entryKey));
      modalState.selectedWorldKeys = new Set([...modalState.selectedWorldKeys].filter(k => validKeys.has(k)));
      modalState.selectedCharKeys = new Set([...modalState.selectedCharKeys].filter(k => validKeys.has(k)));
      if (!sameChat && !saved) {
        modalState.includeCardBio = Boolean(wbCat.defaultIncludeCardBio);
        modalState.includeMainStory = false;
        modalState.draftCharacters = (wbCat.anchoredCharacters || []).map(cloneAnchor);
      }
      const cat = getCatalog?.();
      const data = getEngine?.()?.data;
      const scopeChanged = cat && (!modalState.scopeIndex || indexedCatalog !== cat ||
        indexedData !== data || indexedStages !== data?.fictionalStages);
      if (scopeChanged) {
        const index = await inspectSpatialRegionScopes(cat,{data:data || {}});
        if (seq !== contextSeq) return;
        modalState.scopeIndex = index;
        modalState.perScopeAreaCache.clear();
        indexedCatalog = cat;
        indexedData = data;
        indexedStages = data?.fictionalStages;
      }
      const scopeIndex = modalState.scopeIndex;
      if (scopeIndex && (scopeChanged || !sameChat)) {
        const stageIds = scopeIndex.groups.flatMap(group => group.scopes.filter(scope => scope.stage).map(scope => scope.id));
        const selected = modalState.selectedScopeIds;
        for (const id of selected) if (!scopeIndex.scopeById.has(id)) selected.delete(id);
        // Newly enabled stages participate by default. A stage the player deselected stays deselected.
        if (Array.isArray(modalState.knownStageScopeIds)) {
          for (const id of stageIds) if (!modalState.knownStageScopeIds.includes(id)) selected.add(id);
        }
        modalState.knownStageScopeIds = stageIds;
      }
      if (!sameChat && !saved && modalState.scopeIndex && modalState.selectedScopeIds.size === 0) {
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
        const stages = allScopes.filter(scope => scope.stage);
        if (stages.length) stages.forEach(scope => modalState.selectedScopeIds.add(scope.id));
        else if (matched) modalState.selectedScopeIds.add(matched);
        else if (allScopes[0]) modalState.selectedScopeIds.add(allScopes[0].id);
      }
      if (!sameChat || scopeChanged) await refreshScopedLargeAreas();
      if (seq !== contextSeq) return;
      modalState.catalogReady = true;
    } catch (err) {
      if (seq !== contextSeq) return;
      setStatus(err.message || String(err), 'error');
    } finally {
      if (seq === contextSeq) { modalState.loadingContext = false; render(); }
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
      placeHint: anchorPlaceHint(finalEntity, engine?.data),
      ...(keepStoryName ? { storyName: keepStoryName } : {}),
      note: keepNote || '',
    };
  }

  async function suspendDialogForFocusPick(launcher) {
    rememberScrolls();
    const returnKey = currentViewScrollKey();
    if (dom.dialog?.open) dom.dialog.close();
    const reopen = () => {
      if (dom.dialog && !dom.dialog.open) dom.dialog.showModal();
      render({ preserveScroll: false });
      restoreScrolls(returnKey);
    };
    await launcher(reopen);
  }

  function savePanelCharacters(next) {
    modalState.draftCharacters = next.map(cloneAnchor);
    modalState.deleteSelection = new Set();
    modalState.managedThroughFloor = (getContext?.()?.chat?.length || 0) - 1;
    saveAnchorDraft(modalState, keyStorage());
    render();
    void onSaved?.();
  }

  async function persistAnchorsToPrimaryBook(nextAnchors, { showReceipt = false } = {}) {
    if (modalState.busy || !nextAnchors.length || !ownsPanel()) return;
    const ctx = getContext?.() || {};
    const owner = anchorDraftId(ctx);
    modalState.busy = true;
    render();
    try {
      nextAnchors = await fillAnchorPlaceHints(nextAnchors, getCatalog?.(), getEngine?.()?.data);
      if (owner !== anchorDraftId(getContext?.())) return;
      const result = await saveAnchorsToCharacterPrimaryWorldbook({ context: ctx, characterAnchors: nextAnchors, doc: document,
        isCurrent:()=>owner === anchorDraftId(getContext?.()) && ownsPanel() });
      if (!result || owner !== anchorDraftId(getContext?.())) return;
      savePanelCharacters(nextAnchors);
      modalState.bookContainsAnchors = true;
      modalState.primaryWorldbookLabel = result.bookName;
      if (showReceipt) {
        modalState.receiptOrigin = modalState.subView;
        modalState.lastReceipt = { bookName: result.bookName, characters: nextAnchors.map(cloneAnchor), contentText: result.contentText };
        modalState.subView = 'receipt';
      }
      setStatus('已将面板人物完整写入《' + result.bookName + '》', 'ok');
      await refreshReadinessOnly();
    } catch (err) {
      setStatus(err.message || String(err), 'error');
    } finally {
      modalState.busy = false;
      render({ preserveScroll: !showReceipt });
    }
  }

  async function runAiQuickClassify({ forceRefresh = false } = {}) {
    if (modalState.classifyingDir || !modalState.wbEntries.length || !ownsPanel()) return;
    const api = resolvePlannerApi();
    if (!api) return;
    const activeEntries = modalState.wbEntries;
    const sequence = ++classificationSeq;
    const guard = watchCreativeRequest(getContext,{sequence,report:onDiagnostic,
      isCurrent:()=>sequence === classificationSeq && ownsPanel() && activeEntries === modalState.wbEntries});
    modalState.classifyingDir = true;
    setStatus('正在整理 '+activeEntries.length+' 条世界书目录…','info');
    render();
    try {
      const tags = await aiQuickClassifyWorldbookEntries({
        settings:currentSettings(), entries:activeEntries, context:getContext?.(),
        readBatchApi:anchorBatchConnection(api.binding,resolvePlannerApi,getContext,Boolean(requests.customSender)),
        forceRefresh, isCurrent:guard.current, storage:keyStorage(), fetcher, customSender:requests.customSender,
      });
      if (!guard.current()) return;
      modalState.aiQuickTags=tags;
      modalState.pickerState ||= {};
      if (!modalState.pickerState.sortChosen) modalState.pickerState.sort='groups';
      const unknown=[...tags.values()].filter(tag=>tag===UNCATEGORIZED).length;
      const kinds=new Set(tags.values()); kinds.delete(UNCATEGORIZED);
      setStatus('已整理 '+tags.size+' 条目录，'+kinds.size+' 个细类'+(unknown?'，另有 '+unknown+' 条未分类':'')+'。',unknown?'warn':'ok');
    } catch (err) {
      if (!guard.current()) return;
      guard.reportError(err);
      setStatus('目录分类未完成：'+(err.message||err),'error');
    } finally {
      if (sequence === classificationSeq) { modalState.classifyingDir = false; render(); }
    }
  }

  function areaRequestInput() {
    const worldEntries = [...modalState.selectedWorldKeys].map(k => modalState.wbByKey.get(k)).filter(Boolean);
    const characterEntries = [...modalState.selectedCharKeys].map(k => modalState.wbByKey.get(k)).filter(Boolean);
    const s = currentSettings();
    const usePersona = s.castNarrativeIdentity === 'user_in_story' && modalState.includePersona;
    return {
      settings: s,
      cards: modalState.cards,
      worldEntries,
      characterEntries,
      customSummaryText: modalState.customSummaryText,
      includeCardBio: modalState.includeCardBio,
      includeStory: modalState.includeMainStory,
      includePersona: usePersona,
      persona: modalState.personaInfo,
      selectedAreas: modalState.scopedAreas,
      userHint: modalState.step2PreferenceText,
      projectionMode: modalState.stageProjectionMode,
    };
  }

  const {candidateBatch, previewRequest} = createAnchorBudgetSource({
    areaRequestInput, candidateRequestInput, buildAreaSuggestionMessages, prepareCandidateBatch,
    context: getContext, config: () => resolvePlannerApi(true)?.config,
  });

  async function runStep2AreaSuggest() {
    if (!ownsPanel()) return;
    if (!modalState.scopedAreas.length) {
      setStatus('请先圈选至少 1 个活动行政区', 'warn');
      return;
    }
    const input = areaRequestInput();
    const usePersona = input.includePersona;
    const api = resolvePlannerApi();
    if (!api) return;

    requests.activeAbort?.abort();
    const ctrl = new AbortController();
    requests.activeAbort = ctrl;
    const guard = watchPlacement(ctrl);
    modalState.step2Phase = 'streaming';
    modalState.streamStats = { elapsedSec: 0, reasoningChars: 0, contentChars: 0, batchLabel: '', reasoningText: '', partialText: '', rawPartialText: '' };
    setStatus('', 'info');
    render({ preserveScroll: false });

    try {
      const res = await suggestCharacterLargeAreas({
        ...input,
        context: getContext?.(),
        subApiConfig: api.config,
        apiKey: api.apiKey,
        fetcher,
        customSender: requests.customSender,
        signal: ctrl.signal,
        onProgress: progress => { if (guard.current()) updateStreamingDomInPlace?.(progress); },
      });
      if (!guard.current() || ctrl.signal.aborted) return;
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
      modalState.stageTone = res.stageTone || '';
      modalState.reviewCharacterName = '';
      modalState.suggestedCharacters = (res.characters || []).map(c => {
        const cFold = foldSmartKey(c.name, { compactSpaces: true });
        return {
          ...c,
          aliasesText: Array.isArray(c.aliases) ? c.aliases.join(', ') : '',
          isPlayerPersona: Boolean(personaFold && cFold === personaFold),
          prefText: '',
        };
      });
      if (res.truncated && modalState.suggestedCharacters.length > 0) {
        setStatus(`模型输出在末尾提前截断，已为你保留解析成功的 ${modalState.suggestedCharacters.length} 名角色片区（可展开查看原始回复或点重试）。`, 'warn');
      }
      modalState.step2Phase = 'slots';
      render({ preserveScroll: false });
    } catch (err) {
      if (!guard.current() || ctrl.signal.aborted) return;
      guard.reportError(err);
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
      if (requests.activeAbort === ctrl) {
        if (!guard.current() && ownsPanel()) {
          if (modalState.step2Phase === 'streaming') modalState.step2Phase = modalState.suggestedCharacters.length ? 'slots' : 'scope';
          modalState.step3Streaming = false;
          render({preserveScroll:true});
        }
        requests.activeAbort = null;
      }
    }
  }

  function candidateRequestInput(onlyMissing) {
    const missingFoldSet = onlyMissing && modalState.step3MissingNames?.length
      ? new Set(modalState.step3MissingNames.map(n => foldSmartKey(n, { compactSpaces: true }) || n))
      : null;

    const sourceChars = missingFoldSet
      ? modalState.suggestedCharacters.filter(c => missingFoldSet.has(foldSmartKey(c.name, { compactSpaces: true }) || c.name))
      : modalState.suggestedCharacters;

    const targetCharacters = sourceChars.map(c => {
      const {aliasesText,prefText,...confirmed} = c;
      const charBoundKeys = c.sharedAreaKeys ?? [
        ...(c.homeAreaKeys || []),
        ...(c.schoolAreaKeys || []), ...(c.workAreaKeys || []),
        ...(c.leisureAreaKeys || []),
      ].filter(Boolean);

      return {
        ...confirmed,
        aliases: splitAliases(aliasesText ?? c.aliases),
        preference: prefText ?? c.preference,
        boundAreaKeys: [...new Set(charBoundKeys)],
      };
    });
    const drillAreaKeys = new Set(targetCharacters.flatMap(c => c.boundAreaKeys));
    const areasToDrill = [...drillAreaKeys].map(key => modalState.scopedAreaByKey.get(key)).filter(Boolean);

    return {
      catalog:getCatalog?.(), data:getEngine?.()?.data, settings:currentSettings(),
      targetCharacters,
      stageTone:modalState.stageTone || '',
      selectedAreas: areasToDrill,
      userFeedback:modalState.step2PreferenceText,
    };
  }

  async function runStep3CandidatesPropose({ onlyMissing = false } = {}) {
    if (!ownsPanel()) return;
    const input = candidateRequestInput(onlyMissing);
    if (!input.targetCharacters.length) return;
    if (!input.selectedAreas.length) {
      const names = new Set(input.targetCharacters.map(c => c.name));
      const existing = onlyMissing ? modalState.batchCandidates.filter(c => !names.has(c.name)) : [];
      modalState.batchCandidates = [...existing,...input.targetCharacters.map(c => ({
        name:c.name,aliases:c.aliases,isPlayerPersona:c.isPlayerPersona,profile:c.profile,
        homeCandidates:[],schoolCandidates:[],workCandidates:[],hangoutCandidates:[],
        selectedHomeIdx:-1,selectedSchoolIdx:-1,selectedWorkIdx:-1,selectedHangoutIndices:[],
      }))];
      modalState.step3MissingNames = [];
      modalState.lastAiTrace = null;
      modalState.batchDirectoryStats = null;
      modalState.activeStep = 3;
      modalState.step3Streaming = false;
      setStatus('', 'info');
      render({preserveScroll:false});
      return;
    }
    if (!input.catalog) return;
    const api = resolvePlannerApi();
    if (!api) return;
    requests.activeAbort?.abort();
    const ctrl = new AbortController();
    requests.activeAbort = ctrl;
    const guard = watchPlacement(ctrl);
    modalState.activeStep = 3;
    modalState.step3Streaming = true;
    modalState.streamStats = { elapsedSec: 0, reasoningChars: 0, contentChars: 0, batchLabel: '', reasoningText: '', partialText: '', rawPartialText: '' };
    setStatus('', 'info');
    render({ preserveScroll: false });

    try {
      const res = await proposeCharacterAnchorCandidates({
        ...input, prepareBatch:candidateBatch,
        context: getContext?.(),
        readBatchApi: anchorBatchConnection(api.binding, resolvePlannerApi, getContext, Boolean(requests.customSender)),
        fetcher,
        customSender: requests.customSender,
        signal: ctrl.signal,
        onProgress: progress => { if (guard.current()) updateStreamingDomInPlace?.(progress); },
      });
      if (!guard.current() || ctrl.signal.aborted) return;
      modalState.lastAiTrace = {
        step: 3,
        reasoningText: res.reasoningText || modalState.streamStats.reasoningText || '',
        rawText: res.rawText || modalState.streamStats.rawPartialText || modalState.streamStats.partialText || '',
        finishReason: res.finishReason || '',
        elapsedSec: modalState.streamStats.elapsedSec || 0,
        truncated: Boolean(res.truncated),
        errorMsg: res.lastErrorMessage || '',
      };
      if (res.lastErrorCode) guard.reportError({code:res.lastErrorCode,message:res.lastErrorMessage});
      const byStep2Key = new Map(modalState.suggestedCharacters.map(c => [foldSmartKey(c.name, { compactSpaces: true }) || c.name, c]));
      const incomingCands = (res.candidateSets || []).map(cand => {
        const s2 = byStep2Key.get(foldSmartKey(cand.name, { compactSpaces: true }) || cand.name);
        if (s2) {
          for (const [areas, candidates, selection] of [
            ['homeAreaKeys','homeCandidates','selectedHomeIdx'],
            ['schoolAreaKeys','schoolCandidates','selectedSchoolIdx'],
            ['workAreaKeys','workCandidates','selectedWorkIdx'],
            ['leisureAreaKeys','hangoutCandidates','selectedHangoutIndices'],
          ]) {
            if (s2.sharedAreaKeys?.length === 0 || (!s2.sharedAreaKeys && s2[areas]?.length === 0)) {
              cand[candidates] = [];
              cand[selection] = selection === 'selectedHangoutIndices' ? [] : -1;
            }
          }
        }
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
      if (!guard.current() || ctrl.signal.aborted) return;
      guard.reportError(err);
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
      if (requests.activeAbort === ctrl) {
        if (!guard.current() && ownsPanel()) {
          if (modalState.step2Phase === 'streaming') modalState.step2Phase = modalState.suggestedCharacters.length ? 'slots' : 'scope';
          modalState.step3Streaming = false;
          render({preserveScroll:true});
        }
        requests.activeAbort = null;
      }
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
      const box = dom.bodyScroll?.querySelector(`[data-manual-search-results="${slotKey}"]`);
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
      const box = dom.bodyScroll?.querySelector(`[data-manual-search-results="${slotKey}"]`);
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
    const saved = cloneAnchor(existingChar);
    const emptySlot = () => ({path:'',placeName:'',storyName:'',note:''});
    modalState.manualDraft = {
      editingKey: saved.name ? foldSmartKey(saved.name, {compactSpaces:true}) || saved.name : '',
      name:saved.name, aliasesText:splitAliases(saved.aliases).join(', '),
      isPlayerPersona:Boolean(saved.isPlayerPersona), profile:saved.profile,
      home:saved.home || emptySlot(), school:saved.school || emptySlot(), work:saved.work || emptySlot(),
      hangouts:saved.hangouts.length ? saved.hangouts : [emptySlot()],
    };
    modalState.manualSearchSlot = '';
    modalState.manualSearchQuery = '';
    modalState.manualSearchResults = [];
    modalState.subView = 'manualEdit';
    setStatus('', 'info');
    render({ preserveScroll: false });
  }

  return {
    refreshScopedLargeAreas, refreshReadinessOnly, refreshChatCardContext, resolvePickedEntityToSlot,
    previewRequest, suspendDialogForFocusPick, savePanelCharacters, persistAnchorsToPrimaryBook, runAiQuickClassify, runStep2AreaSuggest,
    runStep3CandidatesPropose, runManualPlaceSearch, openManualForm,
  };
}
