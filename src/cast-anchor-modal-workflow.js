import { esc } from '../ui/dom.js';
import { readCharacterWorldbookCatalog } from './cast-character-reader.js';
import {
  aiQuickClassifyWorldbookEntries, buildStandardAnchorPath, clearAllAnchorsFromPrimaryWorldbook,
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

export function createAnchorWorkflow({
  modalState, dom, requests, document, getContext, getCatalog, getEngine, getActiveStagePlace,
  inspectEnvironmentReadiness, fetcher, onSaved, keyStorage, currentSettings, resolvePlannerApi, setStatus,
  currentViewScrollKey, rememberScrolls, restoreScrolls, render, updateStreamingDomInPlace,
}) {
  let areaLoadSeq = 0;
  let manualSearchSeq = 0;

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
    if (dom.dialog?.open) dom.dialog.close();
    const reopen = () => {
      if (dom.dialog && !dom.dialog.open) dom.dialog.showModal();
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
    if (!api) return;
    const activeEntries = modalState.wbEntries.filter(e => !e.disable);
    modalState.classifyingDir = true;
    modalState.classifyProgressText = `✦ 正在速览目录 (0/${activeEntries.length})…`;
    setStatus('', 'info');
    render();
    try {
      const tags = await aiQuickClassifyWorldbookEntries({
        settings: currentSettings(),
        entries: activeEntries,
        context: getContext?.(),
        readBatchApi: anchorBatchConnection(api.binding, resolvePlannerApi, getContext, Boolean(requests.customSender)),
        forceRefresh,
        onProgress: prog => {
          modalState.classifyProgressText = prog.batchTotal > 1
            ? `✦ 正在速览目录 (${prog.doneCount}/${prog.totalCount} · 第${prog.batchIndex}/${prog.batchTotal}批)…`
            : `✦ 正在速览目录 (${prog.totalCount} 条)…`;
          const btn = dom.bodyScroll?.querySelector('[data-anchor-action="ai-quick-classify"]');
          if (btn) btn.textContent = modalState.classifyProgressText;
        },
        storage: keyStorage(),
        fetcher,
        customSender: requests.customSender,
      });
      modalState.aiQuickTags = tags;
      if (modalState.wbFilter.startsWith('ai:')) {
        const want = modalState.wbFilter.slice(3);
        const stillExists = [...tags.values()].includes(want);
        if (!stillExists) modalState.wbFilter = 'all';
      }
      setStatus(`已完成世界书全量目录分类（仅发标题与触发词，共归类 ${tags.size} / ${activeEntries.length} 条）`, 'ok');
    } catch (err) {
      if (err.partialTags?.size) modalState.aiQuickTags = err.partialTags;
      const retained = err.partialTags?.size ? `（已保留本次归类的 ${err.partialTags.size} 条）` : '';
      setStatus(`目录分类未完成：${err.message || String(err)}${retained}`, 'error');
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
    if (!api) return;

    requests.activeAbort?.abort();
    const ctrl = new AbortController();
    requests.activeAbort = ctrl;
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
        settings: currentSettings(),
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
        customSender: requests.customSender,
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
      if (requests.activeAbort === ctrl) requests.activeAbort = null;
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
    if (!api) return;
    requests.activeAbort?.abort();
    const ctrl = new AbortController();
    requests.activeAbort = ctrl;
    modalState.activeStep = 3;
    modalState.step3Streaming = true;
    modalState.streamStats = { elapsedSec: 0, reasoningChars: 0, contentChars: 0, batchLabel: '', reasoningText: '', partialText: '', rawPartialText: '' };
    setStatus('', 'info');
    render({ preserveScroll: false });

    try {
      const res = await proposeCharacterAnchorCandidates({
        settings: currentSettings(),
        context: getContext?.(),
        catalog: cat,
        data: engine?.data || {},
        readBatchApi: anchorBatchConnection(api.binding, resolvePlannerApi, getContext, Boolean(requests.customSender)),
        targetCharacters,
        characterDossierText: charDossier,
        selectedAreas: areasToDrill,
        userFeedback: modalState.step2PreferenceText,
        fetcher,
        customSender: requests.customSender,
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
      if (requests.activeAbort === ctrl) requests.activeAbort = null;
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

  return {
    refreshScopedLargeAreas, refreshReadinessOnly, refreshChatCardContext, resolvePickedEntityToSlot,
    suspendDialogForFocusPick, persistAnchorsToPrimaryBook, runAiQuickClassify, runStep2AreaSuggest,
    runStep3CandidatesPropose, runManualPlaceSearch, openManualForm,
  };
}
