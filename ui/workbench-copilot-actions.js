import { SUB_API_PROFILE_UNAVAILABLE, UNBOUND_SUB_API_ERROR } from '../src/sub-api-bindings.js';
import {
  sendIndependentCopilotRequest, defaultWorkshopWorldbookName, buildSurveyEvalMessages,
  parseSurveyEvalResponse, parseChecklistLines, runStatelessChecklistQueue,
  buildDiscussionTurnMessages, buildSummaryDraftMessages, parseSummaryDraftResponse,
  commitStageSummaryToWorldbook,
} from '../src/workbench-copilot.js';
import { sanitizeAsciiSlug } from '../src/workbench-zip.js';
import { migrateDraftNamespace } from './workbench-projects.js';
import { flashFeedback, esc } from './workbench-shell.js';
import {
  assembleCopilotPrompt, cleanLabelField, parseDelimitedBlocks, SAMPLE_DELIMITED_TEMPLATE,
  parseHumanConditionText, cleanProseBody, splitMultiValues,
} from '../src/workbench-protocol.js';
import { reserveWorkPlaceId, reserveWorkExclusiveId } from '../src/place-numbers.js';
import { createWorkbenchCopilotView } from './workbench-copilot-view.js';

export function createWorkbenchCopilot({
  sourcePicker, state, notify, renderActiveSector, shell, resolveHostContext, bridge,
  currentDraft, persistCopilotFieldsOntoDraft, markDirty, refreshCharacterWorldbook,
  refreshConnectionProfiles, refreshWorkshopSummaryWorldbook, saveCurrentProject, renderChrome,
  hostWin, hostDoc, syncSelectionForDraft, panel,
}) {
  const renderAiPanel = createWorkbenchCopilotView({
    panel, currentDraft, refreshConnectionProfiles, state, bindAiSurveyEvents,
    bindAiWorkspaceEvents,
  });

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
      markDirty();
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
          if (signal.aborted || currentDraft() !== draft) return;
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
              if (currentDraft() === draft) updateLiveStreamDom(text);
            },
          });
          if (res?.aborted || signal.aborted || currentDraft() !== draft) return;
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
          if (currentDraft() !== draft) return;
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
      const initialProfileId = state.selectedProfileId;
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
                if (currentDraft() === draft) updateLiveStreamDom(text);
              },
              onBatchDone: ({ items }) => {
                if (currentDraft() !== draft) return;
                if (items.length) {
                  state.stagingItems = [...items, ...state.stagingItems];
                }
                markDirty();
                renderAiPanel();
              },
              sendBatch: ({ messages, signal: batchSignal, onStream }) => {
                if (state.selectedProfileId !== initialProfileId) throw new Error(UNBOUND_SUB_API_ERROR);
                return invokeCopilotChannel({ messages, maxTokens: 3200, signal: batchSignal, onStream });
              },
            });
            if (currentDraft() !== draft) return;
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
              if (currentDraft() === draft) updateLiveStreamDom(text);
            },
          });
          if (currentDraft() !== draft || res?.aborted && !String(res?.content || '').trim()) return;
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
            onStream: text => { if (currentDraft() === draft) state.aiStreamingPreview = text; },
          });
          if (currentDraft() !== draft || res?.aborted || signal.aborted) return;
          const parsed = parseSummaryDraftResponse(
            res?.content || '',
            `阶段共识：${draft.title.replace(/[《》]/gu, '')} 设定纪要`,
          );
          state.summaryDraftBook = defaultBook;
          state.summaryDraftTitle = parsed.title;
          state.summaryDraftBody = parsed.body;
          state.summaryApprovalOpen = true;
          notify('已生成阶段总结草稿，请在审阅卡中核对修改后拍板写入世界书');
        } catch (error) {
          if (currentDraft() !== draft || signal.aborted) return;
          // Even if offline / no LLM key, open the manual review card prefilled from transcript so author is never blocked!
          state.summaryDraftBook = defaultBook;
          state.summaryDraftTitle = `阶段共识：${draft.title.replace(/[《》]/gu, '')} 设定纪要`;
          state.summaryDraftBody = state.aiChatHistory.slice(-4).map(m => m.text).join('\n');
          state.summaryApprovalOpen = true;
          if ([UNBOUND_SUB_API_ERROR, SUB_API_PROFILE_UNAVAILABLE].includes(error?.message)) notify(error.message, true);
          else notify('已打开阶段总结人工审阅卡，可直接审改文字后写入独立世界书');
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

  return { renderAiPanel, stopActiveCopilotJob };
}
