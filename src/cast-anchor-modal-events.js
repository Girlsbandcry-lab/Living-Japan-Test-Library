import { applyScopeSelection, categoryScopeIds } from '../ui/scope-selection.js';
import { esc } from '../ui/dom.js';
import { bindOrCreatePrimaryWorldbookForActiveCard, materializeCandidateSelection, mergeCharacterAnchors } from './cast-anchor-planner.js';
import { foldSmartKey } from './smart-name-folding.js';
import { cloneAnchor, splitAliases } from './cast-anchor-modal-workflow.js';
import { formatTokens, hasManualSlotContent } from './cast-anchor-modal-views.js';

export function createAnchorEvents({
  modalState, dom, requests, views, workflow, document, getContext, openCharacterBookSetup,
  cleanInjectedCharacterWorldbook, beginMapPick, beginScopePick, onSaved,
  currentSettings, updatePlannerSlotBinding, setStatus, rememberScrolls, restoreScrolls, render, close,
}) {
  const {
    renderExtraBooksChecklistRowsHtml,
    renderInlineScopesChecklistHtml, collectPeerReuseTargets,
  } = views;
  const {
    refreshScopedLargeAreas, refreshReadinessOnly, refreshChatCardContext, resolvePickedEntityToSlot,
    suspendDialogForFocusPick, savePanelCharacters, persistAnchorsToPrimaryBook, runStep2AreaSuggest,
    runStep3CandidatesPropose, runManualPlaceSearch, openManualForm,
  } = workflow;

  async function applyScopeBatch(mode, category) {
    const visible = new Set([...dom.bodyScroll.querySelectorAll('[data-anchor-scope-check]')].map(el => el.dataset.anchorScopeCheck));
    const ids = category ? categoryScopeIds(modalState.scopeIndex?.groups || [], visible, category) : [...visible];
    applyScopeSelection(modalState.selectedScopeIds, ids, mode);
    await refreshScopedLargeAreas();
    render();
  }

  const slotLabels = {home:'住处', school:'学校', work:'工作／兼职', hangout:'常去处'};
  function updateAreaReason(character, slotField, areaKey, reason) {
    const reasonField = slotField === 'sharedAreaKeys' ? 'recommendations' : slotField.replace('AreaKeys','Recommendations');
    const previous = character[reasonField] ?? (character.recommendations || [])
      .filter(item=>(character[slotField] || []).includes(item.areaKey));
    const rows = previous.filter(item=>item.areaKey !== areaKey);
    if (reason !== null) rows.push({...previous.find(item=>item.areaKey === areaKey),areaKey,reason});
    character[reasonField] = rows;
  }
  const selectionField = {home:'selectedHomeIdx', school:'selectedSchoolIdx', work:'selectedWorkIdx'};
  function draftSlot(draft, slot) {
    if (!slot.startsWith('hangout-')) return draft[slot] ||= {};
    return (draft.hangouts ||= [])[Number(slot.slice(8))] ||= {};
  }
  function addCandidate(cand, slot, place) {
    const choices = cand[slot+'Candidates'] ||= [];
    let index = choices.findIndex(item=>item.path===place.path);
    if (index===-1) index = choices.length;
    choices[index] = {...place};
    if (slot === 'hangout') cand.selectedHangoutIndices = [...new Set([...(cand.selectedHangoutIndices || []),index])];
    else cand[selectionField[slot]] = index;
  }

  async function handleClick(event) {
    const batch = event.target?.closest?.('[data-scope-batch]');
    if (batch) { await applyScopeBatch(batch.dataset.scopeBatch); return; }
    const btn = event.target?.closest?.('[data-anchor-action]');
    if (!btn) return;
    const act = btn.dataset.anchorAction;

    if (act === 'hide-modal') {
      close({ preserveProgress: true });
      return;
    }
    if (act === 'go-overview' || act === 'show-saved-characters') {
      rememberScrolls();
      if (modalState.subView !== 'receipt') modalState.resumeView = modalState.subView;
      else if (modalState.receiptOrigin === 'wizard') modalState.resumeView = 'wizard';
      modalState.subView = 'overview';
      setStatus('', 'info');
      render({ preserveScroll: false });
      restoreScrolls();
      return;
    }
    if (act === 'enter-wizard') {
      rememberScrolls();
      modalState.subView = modalState.resumeView || 'wizard';
      setStatus('', 'info');
      render({ preserveScroll: false });
      restoreScrolls();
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
    if (act === 'reset-picks') {
      modalState.selectedWorldKeys.clear();
      modalState.selectedCharKeys.clear();
      modalState.includePersona = false;
      modalState.includeMainStory = false;
      modalState.includeCardBio = false;
      modalState.selectedScopeIds.clear();
      modalState.suggestedCharacters = [];
      modalState.stageTone = '';
      modalState.reviewCharacterName = '';
      modalState.batchCandidates = [];
      modalState.resumeView = '';
      modalState.readingEntryKey = '';
      modalState.step2Phase = 'scope';
      modalState.activeStep = 1;
      await refreshChatCardContext({ extraBooksOverride: [] });
      await refreshScopedLargeAreas();
      render();
      return;
    }
    if (act === 'inject-panel') {
      await persistAnchorsToPrimaryBook(modalState.draftCharacters, { showReceipt: true });
      return;
    }
    if (act === 'delete-selected' || act === 'clear-people') {
      savePanelCharacters(act === 'clear-people' ? [] : modalState.draftCharacters.filter(c => !modalState.deleteSelection.has(c.name)));
      return;
    }
    if (act === 'request-book-cleanup' || act === 'cancel-book-cleanup') {
      modalState.confirmBookCleanup = act === 'request-book-cleanup';
      render();
      return;
    }
    if (act === 'delete-overview-char') {
      const idx = Number(btn.dataset.charIdx);
      const next = modalState.draftCharacters.filter((_, i) => i !== idx);
      savePanelCharacters(next);
      return;
    }
    if (act === 'overview-map-pick') {
      if (typeof beginMapPick !== 'function') return;
      const idx = Number(btn.dataset.charIdx);
      const slotSpec = btn.dataset.slot || 'home';
      const targetChar = modalState.draftCharacters[idx];
      if (!targetChar) return;
      const isHome = slotSpec === 'home';
      const slotLabel = slotLabels[slotSpec.split(':')[0]];
      await suspendDialogForFocusPick(reopen => beginMapPick({
        mode: 'anchor',
        charName: targetChar.name,
        slotLabel,
        returnLabel: `角色据点总览 · ${targetChar.name}（${slotLabel}）`,
        onPicked: async entity => {
          const prevSlot = slotSpec.startsWith('hangout:') ? targetChar.hangouts?.[Number(slotSpec.split(':')[1])] : targetChar[slotSpec];
          const updatedSlot = await resolvePickedEntityToSlot(entity, {
            isHome,
            keepStoryName: prevSlot?.storyName || '',
            keepNote: prevSlot?.note || '',
          });
          const nextList = modalState.draftCharacters.map(cloneAnchor);
          if (!slotSpec.startsWith('hangout:')) nextList[idx][slotSpec] = updatedSlot;
          else {
            const hIdx = Number(slotSpec.split(':')[1] || 0);
            nextList[idx].hangouts ||= [];
            nextList[idx].hangouts[hIdx] = updatedSlot;
          }
          reopen();
          savePanelCharacters(nextList);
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
    if (act === 'fix-inject-bound' && !modalState.fixingEnv && openCharacterBookSetup) {
      modalState.fixingEnv = true;
      render();
      try {
        const result = await openCharacterBookSetup();
        await refreshChatCardContext({ preserveExistingDraft: true });
        if (result) setStatus(`已配置角色书《${result.bookName}》。`, 'ok');
      } catch (err) {
        setStatus(err.message || String(err), 'error');
      } finally {
        modalState.fixingEnv = false;
        render();
      }
      return;
    }
    if (act === 'clean-injected-wb' && modalState.confirmBookCleanup && !modalState.fixingEnv && typeof cleanInjectedCharacterWorldbook === 'function') {
      modalState.fixingEnv = true;
      render();
      try {
        modalState.confirmBookCleanup = false;
        const res = await cleanInjectedCharacterWorldbook({ onlyAnchors: true, bookName: modalState.readiness?.boundPrimaryBook ?? modalState.primaryWorldbookLabel });
        modalState.bookContainsAnchors = false;
        await refreshReadinessOnly();
        await onSaved?.(res.bookName);
        setStatus(`已从《${res.bookName}》清理据点条目（共移除 ${res.removedCount} 条）`, 'ok');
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
    if (act === 'add-manual-hangout' && modalState.manualDraft) {
      (modalState.manualDraft.hangouts ||= []).push({});
      render();
      return;
    }
    if (act === 'clear-manual-slot' && modalState.manualDraft) {
      const slot = btn.dataset.slot;
      if (slot.startsWith('hangout-')) modalState.manualDraft.hangouts.splice(Number(slot.slice(8)),1);
      else modalState.manualDraft[slot] = {};
      modalState.manualSearchSlot = '';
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
      const prev = draftSlot(modalState.manualDraft,slot);
      Object.assign(prev,await resolvePickedEntityToSlot(hit, {
        isHome: slot === 'home',
        keepStoryName: prev.storyName || '',
        keepNote: prev.note || '',
      }));
      modalState.manualSearchSlot = '';
      render();
      return;
    }
    if (act === 'manual-map-pick' && modalState.manualDraft && typeof beginMapPick === 'function') {
      const slot = btn.dataset.slot || 'home';
      const d = modalState.manualDraft;
      const slotLabel = slotLabels[slot.split('-')[0]];
      await suspendDialogForFocusPick(reopen => beginMapPick({
        mode: 'anchor',
        charName: d.name || '新角色',
        slotLabel,
        returnLabel: `手动编辑角色 · ${slotLabel}`,
        onPicked: async entity => {
          const prev = draftSlot(d,slot);
          Object.assign(prev,await resolvePickedEntityToSlot(entity, {
            isHome: slot === 'home',
            keepStoryName: prev.storyName || '',
            keepNote: prev.note || '',
          }));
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
      const record = {
        name: cleanName,
        aliases: splitAliases(d.aliasesText),
        ...(d.isPlayerPersona ? { isPlayerPersona: true } : {}),
        profile: d.profile || '',
        home: d.home?.path ? {...d.home} : null,
        school: d.school?.path ? {...d.school} : null,
        work: d.work?.path ? {...d.work} : null,
        hangouts: (d.hangouts || []).filter(place=>place?.path).map(place=>({...place})),
      };
      const baseList = modalState.draftCharacters.map(cloneAnchor);
      const nameKey = name => foldSmartKey(name, { compactSpaces: true }) || name;
      const idx = baseList.findIndex(c => nameKey(c.name) === d.editingKey);
      let merged;
      if (idx >= 0) {
        const previous = baseList[idx];
        if (previous.aliases && previous.aliases.join(', ') === d.aliasesText) record.aliases = previous.aliases;
        if (baseList.some((c, i) => i !== idx && nameKey(c.name) === nameKey(cleanName))) {
          baseList.splice(idx, 1);
        } else {
          baseList[idx] = record;
          merged = baseList;
        }
      }
      merged ??= mergeCharacterAnchors(baseList, [record]);
      modalState.manualDraft = null;
      if (modalState.resumeView === 'manualEdit') {
        modalState.resumeView = modalState.activeStep > 1 || modalState.selectedCharKeys.size || modalState.selectedWorldKeys.size || modalState.customSummaryText.trim() ? 'wizard' : '';
      }
      modalState.subView = 'overview';
      savePanelCharacters(merged);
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
      const box = dom.bodyScroll?.querySelector('.lj-cmodal-extra-list');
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
    if (act === 'toggle-custom-summary') {
      modalState.customSummaryOpen = !modalState.customSummaryOpen;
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
      const box = dom.bodyScroll?.querySelector('[data-inline-scope-list]');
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
      requests.activeAbort?.abort();
      requests.activeAbort = null;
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
    if (act === 'remove-char-area') {
      const c = modalState.suggestedCharacters[Number(btn.dataset.charIdx)];
      const field = btn.dataset.slotField;
      const ak = btn.dataset.areaKey;
      if (c && Array.isArray(c[field])) {
        updateAreaReason(c,field,ak,null);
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
      requests.activeAbort?.abort();
      requests.activeAbort = null;
      modalState.step3Streaming = false;
      modalState.activeStep = 2;
      modalState.step2Phase = 'slots';
      render({ preserveScroll: false });
      return;
    }
    if (act === 'pick-step3-cand') {
      const cand = modalState.batchCandidates[Number(btn.dataset.charIdx)];
      const slot = btn.dataset.slot;
      const idx = Number(btn.dataset.candIdx);
      if (!cand) return;
      if (slot === 'hangout') {
        const selected = cand.selectedHangoutIndices || [];
        cand.selectedHangoutIndices = selected.includes(idx) ? selected.filter(i=>i!==idx) : [...selected,idx];
      } else {
        const field = selectionField[slot];
        cand[field] = cand[field] === idx ? -1 : idx;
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
      addCandidate(cand,target.slotKind,target.slotObj);
      render();
      return;
    }
    if (act === 'step3-map-pick' && typeof beginMapPick === 'function') {
      const cIdx = Number(btn.dataset.charIdx);
      const slot = btn.dataset.slot || 'home';
      const cand = modalState.batchCandidates[cIdx];
      if (!cand) return;
      const slotLabel = slotLabels[slot];
      await suspendDialogForFocusPick(reopen => beginMapPick({
        mode: 'anchor',
        charName: cand.name,
        slotLabel,
        returnLabel: `第 ③ 步 · ${cand.name}（${slotLabel}）`,
        onPicked: async entity => {
          const curSlot = cand[slot+'Candidates']?.[cand[selectionField[slot]]];
          const pickedCand = await resolvePickedEntityToSlot(entity, {
            isHome: slot === 'home',
            keepStoryName: curSlot?.storyName || '',
            keepNote: curSlot?.note || '地图手选据点',
          });
          addCandidate(cand,slot,pickedCand);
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
      await persistAnchorsToPrimaryBook(incoming, { showReceipt: true });
      return;
    }
    if (act === 'receipt-back') {
      modalState.subView = modalState.receiptOrigin;
      render({ preserveScroll: false });
    }
  }

  function handleInput(event) {
    const t = event.target;
    if (!t) return;

    if (t.hasAttribute('data-extra-books-search')) {
      modalState.extraBooksQuery = t.value;
      const box = dom.bodyScroll?.querySelector('.lj-cmodal-extra-list');
      if (box) box.innerHTML = renderExtraBooksChecklistRowsHtml();
      return;
    }
    if (t.dataset.anchorTextarea === 'customSummaryText') {
      modalState.customSummaryText = t.value;
      return;
    }
    if (t.hasAttribute('data-inline-scope-search')) {
      modalState.scopeQuery = t.value;
      const box = dom.bodyScroll?.querySelector('.lj-cmodal-extra-list');
      if (box) box.innerHTML = renderInlineScopesChecklistHtml();
      return;
    }
    if (t.hasAttribute('data-step2-pref')) {
      modalState.step2PreferenceText = t.value;
      return;
    }
    if (t.hasAttribute('data-step2-stage-tone')) {
      modalState.stageTone = t.value;
      return;
    }
    if (t.hasAttribute('data-step2-area-reason')) {
      const c = modalState.suggestedCharacters[Number(t.dataset.charIdx)];
      if (c) updateAreaReason(c,t.dataset.slotField,t.dataset.areaKey,t.value);
      return;
    }
    if (t.dataset.step2Profile) {
      const c = modalState.suggestedCharacters[Number(t.dataset.charIdx)];
      if (c) c[t.dataset.step2Profile] = t.value;
      return;
    }
    if (t.dataset.step2Alias !== undefined) {
      const c = modalState.suggestedCharacters[Number(t.dataset.step2Alias)];
      if (c) {
        c.aliasesText = t.value;
        const existing = modalState.batchCandidates.find(candidate => candidate.name === c.name);
        if (existing) existing.aliases = splitAliases(t.value);
      }
      return;
    }
    if (t.dataset.step2CharPref !== undefined) {
      const c = modalState.suggestedCharacters[Number(t.dataset.step2CharPref)];
      if (c) c.prefText = t.value;
      return;
    }
    if (t.dataset.step3Alias !== undefined) {
      const cand = modalState.batchCandidates[Number(t.dataset.step3Alias)];
      if (cand) {
        cand.aliases = splitAliases(t.value);
        const existing = modalState.suggestedCharacters.find(character => character.name === cand.name);
        if (existing) existing.aliasesText = t.value;
      }
      return;
    }
    if (t.dataset.step3SlotEdit) {
      const [cIdxStr, slot, index, prop] = t.dataset.step3SlotEdit.split(':');
      const cand = modalState.batchCandidates[Number(cIdxStr)];
      if (!cand) return;
      const slotObj = cand[slot+'Candidates']?.[Number(index)];
      if (slotObj) slotObj[prop] = t.value;
      return;
    }
    if (t.dataset.manualField && modalState.manualDraft) {
      modalState.manualDraft[t.dataset.manualField] = t.value;
      return;
    }
    if (t.dataset.manualSlotField && modalState.manualDraft) {
      const [slotKey, prop] = t.dataset.manualSlotField.split(':');
      const slot = draftSlot(modalState.manualDraft,slotKey);
      slot[prop] = t.value;
      const clear = t.closest('section').querySelector('[data-anchor-action="clear-manual-slot"]');
      clear.dataset.clearReady = String(hasManualSlotContent(slot));
      clear.disabled = !slotKey.startsWith('hangout-') && clear.dataset.clearReady === 'false';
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

    if (t.hasAttribute('data-step2-review-character')) {
      modalState.reviewCharacterName = t.value;
      render();
      dom.bodyScroll?.querySelector('[data-step2-review-character]')?.focus({preventScroll:true});
      return;
    }
    if (t.hasAttribute('data-scope-category')) { await applyScopeBatch('add', t.value); return; }
    if (t.hasAttribute('data-delete-person')) {
      if (t.checked) modalState.deleteSelection.add(t.dataset.deletePerson);
      else modalState.deleteSelection.delete(t.dataset.deletePerson);
      render();
      return;
    }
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
    if (t.hasAttribute('data-inline-scope-sort')) {
      modalState.scopeSortMode = t.value || 'default';
      const box = dom.bodyScroll?.querySelector('[data-inline-scope-list]');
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
      const pillsEl = dom.bodyScroll?.querySelector('.lj-cmodal-scope-pills');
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
      const ctaBtn = dom.footHost?.querySelector('[data-anchor-action="run-step2-suggest"]');
      if (ctaBtn) ctaBtn.disabled = modalState.loadingAreas || !modalState.scopedAreas.length;
      return;
    }
    if (t.dataset.addCharArea) {
      const [cIdxStr, field] = t.dataset.addCharArea.split(':');
      const ak = t.value;
      t.value = '';
      const c = modalState.suggestedCharacters[Number(cIdxStr)];
      if (c && ak && (field !== 'sharedAreaKeys' || c[field].length < 2)) {
        updateAreaReason(c,field,ak,null);
        c[field] = [...new Set([...(c[field] || []), ak])];
        render();
      }
    }
  }

  return { handleClick, handleInput, handleChange };
}
