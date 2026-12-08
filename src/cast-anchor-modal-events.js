import { esc } from '../ui/dom.js';
import { bindOrCreatePrimaryWorldbookForActiveCard, materializeCandidateSelection, mergeCharacterAnchors } from './cast-anchor-planner.js';
import { foldSmartKey } from './smart-name-folding.js';
import { cloneAnchor, splitAliases } from './cast-anchor-modal-workflow.js';
import { formatTokens } from './cast-anchor-modal-views.js';

export function createAnchorEvents({
  modalState, dom, requests, views, workflow, document, getContext, injectBoundCharacterWorldbook,
  cleanInjectedCharacterWorldbook, mountGlobalCompanionWorldbook, beginMapPick, beginScopePick, onSaved,
  currentSettings, updatePlannerSlotBinding, setStatus, rememberScrolls, restoreScrolls, render, close,
}) {
  const {
    filteredStep1Entries, renderExtraBooksChecklistRowsHtml, renderStep1EntryRowsHtml,
    renderInlineScopesChecklistHtml, collectPeerReuseTargets,
  } = views;
  const {
    refreshScopedLargeAreas, refreshReadinessOnly, refreshChatCardContext, resolvePickedEntityToSlot,
    suspendDialogForFocusPick, persistAnchorsToPrimaryBook, runAiQuickClassify, runStep2AreaSuggest,
    runStep3CandidatesPropose, runManualPlaceSearch, openManualForm,
  } = workflow;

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
      requests.activeAbort?.abort();
      requests.activeAbort = null;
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
      const box = dom.bodyScroll?.querySelector('.lj-cmodal-extra-list');
      if (box) box.innerHTML = renderExtraBooksChecklistRowsHtml();
      return;
    }
    if (t.hasAttribute('data-wb-entry-search')) {
      modalState.wbQuery = t.value;
      const scrollEl = dom.bodyScroll?.querySelector('.lj-cmodal-entry-scroll');
      if (scrollEl) scrollEl.innerHTML = renderStep1EntryRowsHtml(filteredStep1Entries());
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
      const scrollEl = dom.bodyScroll?.querySelector('.lj-cmodal-entry-scroll');
      if (scrollEl) scrollEl.innerHTML = renderStep1EntryRowsHtml(filteredStep1Entries());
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
      if (c && ak) {
        c[field] = [...new Set([...(c[field] || []), ak])];
        render();
      }
    }
  }

  return { handleClick, handleInput, handleChange };
}
