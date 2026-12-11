import {watchCreativeRequest} from '../src/sub-api-task-diagnostics.js';
import { createWorkbenchProfileControls } from './workbench-header-view.js';
import { mountWorldbookPicker, readWorldbookEntryInline, worldbookClassificationStatus } from './worldbook-picker.js';
import { aiQuickClassifyWorldbookEntries } from '../src/worldbook-categories.js';
import { captureWorkbenchRequest } from '../src/workbench-request.js';
import { requestSourceContents, requestSourcesHtml } from './workbench-request-sources.js';
import { SUB_API_PROFILE_UNAVAILABLE, UNBOUND_SUB_API_ERROR } from '../src/sub-api-bindings.js';
import {
  sendIndependentCopilotRequest, defaultWorkshopWorldbookName, createWorkbenchPacketSource,
  parseSurveyEvalResponse, parseChecklistLines, runStatelessChecklistQueue,
  parseSummaryDraftResponse,
  commitStageSummaryToWorldbook,
} from '../src/workbench-copilot.js';
import { sanitizeAsciiSlug } from '../src/workbench-zip.js';
import { migrateDraftNamespace } from './workbench-projects.js';
import { flashFeedback, esc } from './workbench-shell.js';
import {
  cleanLabelField, parseDelimitedBlocks, SAMPLE_DELIMITED_TEMPLATE,
  splitMultiValues,
} from '../src/workbench-protocol.js';
import { stageWorkbenchItems, importWorkbenchItems } from '../src/workbench-staging.js';
import { bindStagingTypePicker,bindWorkbenchParentReview } from './workbench-staging.js';
import {workbenchMaterialSubjects} from '../src/workbench-material-staging.js';
import { createWorkbenchCopilotView } from './workbench-copilot-view.js';
import {workbenchBatchSize} from '../src/workbench-batches.js';

export function createWorkbenchCopilot({
  sourcePicker, state, notify, renderActiveSector, shell, resolveHostContext, bridge,
  currentDraft, persistCopilotFieldsOntoDraft, markDirty, refreshCharacterWorldbook, attachSummaryBook,
  refreshConnectionProfiles, refreshWorkshopSummaryWorldbook, saveCurrentProject, renderChrome,
  hostWin, hostDoc, syncSelectionForDraft, panel,
}) {
  const renderAiPanel = createWorkbenchCopilotView({
    panel, currentDraft, refreshConnectionProfiles, state, bindAiSurveyEvents,
    bindAiWorkspaceEvents, requestSources, bridge,
  });
  let activeJob = null;
  const summaryWrites = new WeakSet();
  const classificationRuns = new WeakMap();
  let activeClassification;
  // LJ-Q6-CLASSIFY-LIFETIME: a directory request and its clock belong to one open project.
  function stopWorldbookClassification() {
    const run = activeClassification;
    if (!run) return;
    activeClassification = null;
    run.busy = false;
    hostWin.clearInterval(run.timer);
    run.controller.abort();
  }
  const profiles = createWorkbenchProfileControls({shell,store:bridge.store,context:resolveHostContext,
    onError:error=>notify(error.message || String(error),true),
    onChange:key=>{
      if (key !== 'authorWorkbench') return;
      state.selectedProfileId = undefined;
      state.followSharedProfile = true;
      refreshConnectionProfiles();
      const host = panel('ai');
      for (const mode of ['survey','discussion','summary','batch']) updateRequestSources(host,mode);
    },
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

  function captureRequest(mode,draft,options = {}) {
    return captureWorkbenchRequest(mode,state,draft,{...options,bridge,settings:bridge.store?.read?.()?.livingJapanSettings});
  }

  let surveyCatalog = [], catalogRead;
  function loadSurveyCatalog() {
    if (!catalogRead) catalogRead=listAllPackTitlesOnly().then(packs => (surveyCatalog=packs))
      .finally(()=>{ catalogRead=null; });
    return catalogRead;
  }
  function requestPreview(mode, taskKind = '', host) {
    const themes = mode === 'survey' && host ? [...host.querySelectorAll('.wb-q-theme:checked')].map(n=>n.value) : [];
    const snapshot = captureRequest(mode,currentDraft(),{
      themes,taskKind,userMessage:mode === 'discussion' ? String(state.aiChatInput || '') : '',
    });
    if (mode === 'survey' && host) {
      const field = key => host.querySelector('[data-ai-inp="'+key+'"]')?.value;
      snapshot.input.draft.title = field('title')?.trim() || snapshot.input.draft.title;
      snapshot.input.customIdea = field('surveyCustom') ?? snapshot.input.customIdea;
      snapshot.input.scaleLabel = host.querySelector('input[name="wbSurveyScale"]:checked')?.value || snapshot.input.scaleLabel;
      const kind = host.querySelector('input[name="wbSurveyPackKind"]:checked')?.value || 'auto';
      snapshot.input.draft.packKind = kind==='standalone-board' || (kind==='auto' && themes.some(t=>t.includes('年代') || t.includes('特殊'))) ? 'standalone-board' : 'board-addon';
    }
    return snapshot;
  }
  const preparePacket = createWorkbenchPacketSource();
  function packetFor(request, batchRows, messages) {
    return preparePacket(request,{settings:bridge.store?.read?.()?.livingJapanSettings,context:resolveHostContext(),
      availablePacks:request.availablePacks || surveyCatalog, batchRows, messages});
  }
  function estimateRequest(request, batchRows, sentPacket) {
    if (request.mode === 'survey') request.catalogTitles=(request.availablePacks || surveyCatalog).slice(0,48).map(p=>cleanLabelField(p.title));
    if (request.mode === 'summary' && !request.input.chatHistory.length || request.mode === 'batch' && !request.input.checklist.length) {
      request.estimatedTokens=0;
      return;
    }
    try { request.estimatedTokens=(sentPacket || packetFor(request,batchRows)).tokens; }
    catch { request.estimatedTokens=null; }
  }

  function requestSources(mode) {
    const draft = currentDraft();
    const running = activeJob?.draft === draft && activeJob.request.mode === mode && activeJob.request.draftKey === state.activeKey ? activeJob : null;
    const snapshot = running?.request || requestPreview(mode);
    estimateRequest(snapshot,running?.batchRows,running?.packet);
    return requestSourcesHtml(snapshot, state.requestSourcesOpen?.[mode], running?.batchRows);
  }

  let jobSequence = 0;
  function isJobOwner(request, draft) {
    return activeJob?.request === request && activeJob.guard.current() && activeJob.draft === draft;
  }

  function clearJob() {
    activeJob = null;
    state.aiBusy = false;
    state.aiBusyLabel = '';
    state.aiAbortController = null;
    state.aiStreamingPreview = '';
  }

  async function runCopilotJob(request, draft, labelText, runner) {
    if (state.aiBusy) {
      notify('当前已有参谋请求正在进行，请等待完成或点击「停止请求」', true);
      return null;
    }
    if (state.activeKey !== request.draftKey || currentDraft() !== draft) return null;
    const controller = new AbortController();
    const sequence = ++jobSequence;
    const guard = watchCreativeRequest(resolveHostContext,{includeFloor:request.includeStory,bindChat:request.includeStory,
      sequence,isCurrent:()=>jobSequence === sequence && currentDraft() === draft && state.activeKey === request.draftKey,
      report:bridge.reportSubApiDiagnostic});
    const job = {request,draft,controller,guard};
    activeJob = job;
    state.aiBusy = true;
    state.aiBusyLabel = labelText;
    state.aiAbortController = controller;
    state.aiStreamingPreview = '';
    renderActiveSector();
    try {
      return await runner(controller.signal);
    } finally {
      if (activeJob === job) {
        clearJob();
        renderActiveSector();
      }
    }
  }

  function updateLiveStreamDom(text) {
    state.aiStreamingPreview = text;
    shell.querySelectorAll('[data-ai-el="streamPreview"]').forEach(node => {
      node.textContent = text ? text.slice(-420) : '等待模型返回内容…';
    });
  }

  function stopActiveCopilotJob(leavingProject = false) {
    if (state.aiAbortController) {
      state.aiAbortController.abort();
      if (leavingProject) clearJob();
      notify('已停止当前后台请求（已生成的完整纯文本块仍予以保留）');
    }
  }

  function invokeCopilotChannel(request, { packet = packetFor(request), maxTokens = 2800, batchCount, onStream = null, signal = null }) {
    const job = activeJob?.request === request ? activeJob : null;
    if (job) job.packet = packet;
    return sendIndependentCopilotRequest({
      context: resolveHostContext(),
      settings: bridge.store?.read?.()?.livingJapanSettings || null,
      customSender: bridge.copilotSendRequest || null,
      profileId: request.profileId,
      messages:packet.messages, preparedMessages:packet.messages,
      maxTokens,batchCount,
      includePreset: request.includePreset,
      stream: true,
      enableWebSearch: request.enableWebSearch,
      signal,
      onStream,
    }).catch(error => { job?.guard.reportError(error); throw error; });
  }

  function applySurveyFieldsToDraft(host) {
    const draft = currentDraft();
    if (!draft) return { themes: [] };
    const rawTitle = host.querySelector('[data-ai-inp="title"]')?.value.trim() || '《新建舞台作品》';
    const prevDefaultBook = defaultWorkshopWorldbookName(draft.title);
    const nextAuthor = sanitizeAsciiSlug(host.querySelector('[data-ai-inp="authorId"]')?.value, 'author');
    const nextWork = sanitizeAsciiSlug(host.querySelector('[data-ai-inp="workId"]')?.value, 'stage');
    migrateDraftNamespace(draft, nextAuthor, nextWork, state);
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
    persistCopilotFieldsOntoDraft(draft);
    markDirty();
    return { themes, kindChoice };
  }

  function updateRequestSources(host, mode, taskKind = '') {
    if (activeJob?.request.mode === mode) return;
    const details = host.querySelector(`[data-wb-request-sources="${mode}"]`);
    if (!details) return;
    details.dataset.taskKind=taskKind;
    const snapshot = requestPreview(mode,taskKind,host);
    estimateRequest(snapshot);
    details.innerHTML = requestSourceContents(snapshot);
  }

  function bindSharedWorldbookAndConnectionControls(host) {
    const bindingDraft = currentDraft();
    for (const row of host.querySelectorAll('[data-wb-request-sources]')) {
      row.addEventListener('click',async event=>{
        const button=event.target.closest('[data-wb-packet-action]');
        if (!button) return;
        try {
          const mode=row.dataset.wbRequestSources;
          if (mode==='survey' && !activeJob) await loadSurveyCatalog();
          if (currentDraft()!==bindingDraft || !row.isConnected) return;
          const running=activeJob?.draft===bindingDraft && activeJob.request.mode===mode ? activeJob : null;
          const request=running?.request || requestPreview(mode,row.dataset.taskKind || '',host);
          const packet=running?.packet || packetFor(request,running?.batchRows);
          const output=row.querySelector('[data-wb-packet-preview]');
          if (button.dataset.wbPacketAction==='preview') {
            output.value=packet.text;
            output.hidden=!output.hidden;
            return;
          }
          if (hostWin.navigator?.clipboard?.writeText) {
            try {await hostWin.navigator.clipboard.writeText(packet.text);flashFeedback(button,'✓ 已复制');return;}
            catch { /* Leave the same text selected for manual copying below. */ }
          }
          output.hidden=false;
          output.value=packet.text;
          output.focus();output.select();
          if (hostDoc.execCommand?.('copy')) flashFeedback(button,'✓ 已复制');
          else notify('已选中待发原文，可手动复制。');
        } catch(error) {notify(error.message || String(error),true);}
      });
      row.addEventListener('toggle', () => {
        if (row.isConnected === false || currentDraft() !== bindingDraft) return;
        (state.requestSourcesOpen ||= {})[row.dataset.wbRequestSources] = row.open;
      });
    }
    const surveyProfiles = host.querySelector('[data-wb-survey-profiles]');
    if (surveyProfiles) profiles.fields(surveyProfiles);

    host.querySelector('[data-ai-chk="enableWebSearch"]')?.addEventListener('change', e => {
      state.enableWebSearch = e.target.checked;
      for (const mode of ['discussion','batch','survey']) updateRequestSources(host, mode);
    });

    host.querySelector('[data-ai-chk="includeChannelPreset"]')?.addEventListener('change', e => {
      state.includeChannelPreset = e.target.checked;
      for (const mode of ['discussion','batch','survey']) updateRequestSources(host, mode);
    });

    function writingSourceChanged() {
      markDirty();
      for (const mode of ['survey','discussion','summary','batch']) updateRequestSources(host, mode);
    }
    for (const field of ['stageProseEnabled','includeMainStory']) {
      host.querySelector(`[data-ai-chk="${field}"]`)?.addEventListener('change', event => {
        state[field] = event.target.checked;
        writingSourceChanged();
      });
    }
    const notes = host.querySelector('[data-ai-inp="worldNotes"]') || host.querySelector('[data-ai-inp="worldNotesStudio"]');
    notes?.addEventListener('input', event => {
      state.worldNotes = event.target.value;
      writingSourceChanged();
    });
    host.querySelector('[data-ai-inp="stageProseText"]')?.addEventListener('input', event => {
      state.stageProseText = event.target.value;
      writingSourceChanged();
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

    const bookPicker = host.querySelector('[data-wb-book-picker]');
    async function changeBooks(names) {
      try {
        await refreshCharacterWorldbook(names);
        if (currentDraft() !== bindingDraft) return;
        markDirty();
        renderAiPanel();
      } catch (error) { notify(error.message || String(error),true); }
    }
    host.querySelector('[data-ai-sel="charWorldbookSelect"]')?.addEventListener('change', e => {
      if (e.target.value) void changeBooks([...(state.loadedBookNames || []),e.target.value]);
    });
    host.querySelector('[data-ai-act="bound-books"]')?.addEventListener('click', () => void changeBooks(null));
    for (const button of host.querySelectorAll('[data-wb-remove-book]')) {
      button.addEventListener('click',()=>void changeBooks(state.loadedBookNames.filter(name=>name!==button.dataset.wbRemoveBook)));
    }
    if (bookPicker) {
      const entries = state.charBlueEntries, pickerState = state.bookPickerState;
      const run = classificationRuns.get(entries);
      pickerState.classifying = Boolean(run?.busy);
      mountWorldbookPicker(bookPicker,{
        entries,tags:state.bookCategories,state:pickerState,busy:Boolean(run?.busy),
        classificationStatus:run?.busy ? worldbookClassificationStatus(run.start) : run?.result,
        onRead:readWorldbookEntryInline,
        getPurpose:entry=>entry.checked ? 'selected' : '',
        setPurpose:(entry,purpose)=>{entry.checked=Boolean(purpose);},
        onSelectionChange:()=>{
          state.checkedBookKeys = new Set(entries.filter(e=>e.checked).map(e=>e.entryKey));
          markDirty();
          for (const mode of ['discussion','batch','survey']) updateRequestSources(host,mode);
        },
        classifier:profiles.classifier, onError:error=>notify(error.message,true),
        onClassify:async forceRefresh=>{
          if (classificationRuns.get(entries)?.busy || currentDraft() !== bindingDraft || state.charBlueEntries !== entries) return;
          stopWorldbookClassification();
          const context=resolveHostContext();
          const settings=bridge.store?.read?.()?.livingJapanSettings;
          const guard = watchCreativeRequest(resolveHostContext,{report:bridge.reportSubApiDiagnostic,
            isCurrent:()=>currentDraft() === bindingDraft && state.charBlueEntries === entries});
          const run = {start:Date.now(),busy:true,result:'',controller:new AbortController()};
          activeClassification = run;
          const current = () => activeClassification === run && guard.current();
          classificationRuns.set(entries,run);
          renderAiPanel();
          run.timer = hostWin.setInterval(()=>{
            if (currentDraft() !== bindingDraft || state.charBlueEntries !== entries) return;
            const output = host.querySelector('[data-wbp-status]');
            if (output) output.textContent = worldbookClassificationStatus(run.start);
          },1000);
          try {
            const tags=await aiQuickClassifyWorldbookEntries({entries,settings,context,forceRefresh,isCurrent:current,signal:run.controller.signal,storage:hostWin.localStorage,
              fetcher:bridge.fetcher,customSender:bridge.copilotSendRequest});
            if (current()) {
              state.bookCategories=tags;
              run.result = worldbookClassificationStatus(run.start,Date.now(),tags,entries.length);
            }
          } catch (error) {if (current()) { guard.reportError(error); notify(error.message || String(error),true); }}
          finally {
            if (activeClassification === run) {
              hostWin.clearInterval(run.timer);
              activeClassification=null;
              run.busy=false;
              if (currentDraft()===bindingDraft && state.charBlueEntries===entries) renderAiPanel();
            }
          }
        },
      });
    }

    host.querySelector('[data-ai-act="refresh-worldbooks"]')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      refreshConnectionProfiles();
      await Promise.all([
        refreshCharacterWorldbook(),
        refreshWorkshopSummaryWorldbook(state.workshopWorldbookName),
      ]);
      if (currentDraft() !== bindingDraft || !btn.isConnected) return;
      flashFeedback(btn, '✓ 已刷新');
      renderAiPanel();
    });

    host.querySelector('[data-ai-act="stop-ai"]')?.addEventListener('click', () => {
      stopActiveCopilotJob();
    });
  }

  function bindAiSurveyEvents(host) {
    bindSharedWorldbookAndConnectionControls(host);
    host.querySelector('[data-wb-calendar-base]')?.addEventListener('change', event => {
      currentDraft().calendarBase = event.target.value;
      markDirty();
    });
    host.querySelector('[data-wb-fictional-boost]')?.addEventListener('change', event => {
      currentDraft().fictionalStageBoost = event.target.checked;
      markDirty();
    });
    if (!surveyCatalog.length) loadSurveyCatalog().then(()=>{
      if (state.aiSubMode==='survey') updateRequestSources(host,'survey');
    });
    for (const control of host.querySelectorAll('input[data-ai-inp], input.wb-q-theme, input[name="wbSurveyPackKind"], input[name="wbSurveyScale"]')) {
      const capture = () => {
        const draft = currentDraft();
        state.surveyForm ||= {};
        const field = control.dataset.aiInp;
        if (['title','authorId','workId'].includes(field)) state.surveyForm[field] = control.value;
        if (field === 'title') {
          if (state.workshopWorldbookName === defaultWorkshopWorldbookName(draft.title)) {
            state.workshopWorldbookName = defaultWorkshopWorldbookName(control.value);
          }
          draft.title = control.value;
        }
        if (field === 'surveyCustom') state.surveyCustomText = control.value;
        if (control.matches('.wb-q-theme, [name="wbSurveyPackKind"]')) {
          state.surveyForm.themes = [...host.querySelectorAll('.wb-q-theme:checked')].map(item => item.value);
          state.surveyForm.kindChoice = host.querySelector('[name="wbSurveyPackKind"]:checked')?.value || 'auto';
          draft.packKind = state.surveyForm.kindChoice === 'auto'
            ? (state.surveyForm.themes.some(t => t.includes('年代') || t.includes('特殊')) ? 'standalone-board' : 'board-addon')
            : state.surveyForm.kindChoice;
        }
        if (control.name === 'wbSurveyScale' && control.checked) state.surveyScaleLabel = control.value;
        markDirty();
        updateRequestSources(host, 'survey');
      };
      control.addEventListener(control.type === 'radio' || control.type === 'checkbox' ? 'change' : 'input', capture);
    }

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
      const draft = currentDraft();
      applySurveyFieldsToDraft(host);
      if (!await saveCurrentProject() || currentDraft() !== draft) return;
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
      const draft = currentDraft();
      applySurveyFieldsToDraft(host);
      if (!await saveCurrentProject() || currentDraft() !== draft) return;
      state.aiSubMode = 'workspace';
      state.activeSector = 'picker';
      notify(`已建好 ${currentDraft().title} ，可以挑选素材了`);
      renderActiveSector();
    });

    host.querySelector('[data-ai-act="run-ai-survey-eval"]')?.addEventListener('click', async () => {
      const { themes, kindChoice } = applySurveyFieldsToDraft(host);
      const draft = currentDraft();
      const request = captureRequest('survey', draft, {themes});
      await runCopilotJob(request, draft, '正在通过当前通道评估开局问卷并定制目标清单…', async signal => {
        try {
          const availablePacks = await loadSurveyCatalog();
          if (signal.aborted || !isJobOwner(request,draft)) return;
          request.availablePacks = availablePacks;
          renderActiveSector();
          const res = await invokeCopilotChannel(request, {
            maxTokens: 2400,
            signal,
            onStream: text => {
              if (isJobOwner(request,draft)) updateLiveStreamDom(text);
            },
          });
          if (res?.aborted || signal.aborted || !isJobOwner(request,draft)) return;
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
            state.stagingItems = [...stageWorkbenchItems(draft,parsed.items,{targetNodeId:request.targetNodeId,containerId:request.containerId}), ...state.stagingItems];
          }
          state.aiChatHistory.push({
            role: 'assistant',
            text: parsed.summary
              ? `${parsed.summary}\n（已定制 ${state.checklist.length} 项待写目标清单，可以开始分批写稿）`
              : res.content.trim(),
          });
          await saveCurrentProject();
          // The survey may have renamed this same draft while saving its author/work ID.
          if (activeJob?.request !== request || currentDraft() !== draft) return;
          state.aiSubMode = 'workspace';
          notify(`✦ AI 参谋已完成立项评估，排好 ${state.checklist.length} 项待写目标清单`);
        } catch (err) {
          if (!isJobOwner(request,draft)) return;
          notify(`AI 评估请求未完成：${err.message || err}（可检查酒馆 API 连接，或点右上角「跳过问卷，直接进共创台」）`, true);
        }
      });
    });
  }

  async function executeChecklistBatchRun(runAll = false, ids) {
    const draft = currentDraft();
    const request = captureRequest('batch', draft);
    if (ids) {
      const selected = new Set(ids);
      request.input.checklist = request.input.checklist.filter(row => selected.has(row.id));
    }
    const pending = request.input.checklist;
    if (!pending.length) {
      notify('清单中没有未完成的目标项（可新增目标或取消勾选已有项重跑）', true);
      return;
    }
    await runCopilotJob(request, draft,
      runAll ? `正在分批写剩余 ${pending.length} 项…` : `正在写下一批（最多 ${state.batchSize} 项）…`,
      async signal => {
        try {
          const result = await runStatelessChecklistQueue({
            ...request.input, includeStory:request.includeStory, batchSize:request.batchSize, runAll,
            settings: bridge.store?.read?.()?.livingJapanSettings,
            signal,
            onBatchStart: ({ batchIndex, totalBatches, batchRows }) => {
              if (!isJobOwner(request,draft)) return;
              activeJob.batchRows = batchRows;
              activeJob.packet = null;
              state.aiBusyLabel = `正在写第 ${batchIndex}/${totalBatches} 批：${batchRows.map(r => r.name).join('、')}`;
              state.aiStreamingPreview = '';
              renderAiPanel();
            },
            onBatchStream: ({ text }) => {
              if (isJobOwner(request,draft)) updateLiveStreamDom(text);
            },
            onBatchDone: ({ items, batchRows }) => {
              if (!isJobOwner(request,draft)) return;
              const currentIds = new Set();
              for (const row of batchRows) {
                const live = state.checklist.find(item => item.id === row.id);
                if (!live || !['kind','name','parent','brief','targetRef'].every(key => live[key] === row[key])) continue;
                currentIds.add(row.id);
                if (row.done) live.done = true;
              }
              const approved = items.filter(item=>currentIds.has(item.taskId));
              state.stagingItems = [...stageWorkbenchItems(draft,approved,{targetNodeId:request.targetNodeId,containerId:request.containerId}), ...state.stagingItems];
              markDirty();
              renderAiPanel();
            },
            sendBatch: ({ messages, batchRows, signal: batchSignal, onStream }) => {
              if (!isJobOwner(request,draft) || batchSignal.aborted) return {aborted:true,content:''};
              if (state.selectedProfileId !== request.profileId) throw new Error(UNBOUND_SUB_API_ERROR);
              return invokeCopilotChannel(request, { packet:packetFor(request,batchRows,messages), batchCount:batchRows.length,
                maxTokens:Math.max(3200,1600*batchRows.length), signal: batchSignal, onStream });
            },
          });
          if (!isJobOwner(request,draft)) return;
          if (result.itemsGenerated.length) {
            notify(`${result.itemsGenerated.length} 条已放入待审草稿。${result.warnings.join(' ')}`);
          } else if (result.warnings.length) {
            notify(result.warnings.join(' '), true);
          }
        } catch (err) {
          if (!isJobOwner(request,draft)) return;
          notify(`本批写稿中断：${err.message || err}`, true);
        }
      },
    );
  }

  function bindAiWorkspaceEvents(host,parents) {
    const draft = currentDraft();
    const sliceHosts=[...parents,...workbenchMaterialSubjects(draft)];
    bindSharedWorldbookAndConnectionControls(host);
    const review = host.querySelector('[data-ai-el="summaryApprovalCard"]');
    if (review && !review.open && !shell.hidden && host.isConnected) {
      review.showModal();
      review.addEventListener('cancel', event => {
        event.preventDefault();
        if (summaryWrites.has(draft)) return;
        state.summaryApprovalOpen=false;
        renderAiPanel();
      });
    }

    host.querySelector('[data-ai-act="reopen-survey"]')?.addEventListener('click', () => {
      state.aiSubMode = 'survey';
      renderActiveSector();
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

    // --- Target Checklist Events & Stateless Batch Runner ---
    host.querySelector('[data-ai-sel="batchSizeSelect"]')?.addEventListener('change', e => {
      state.customBatchEntry = e.target.value === 'custom';
      if (!state.customBatchEntry) state.batchSize = workbenchBatchSize(e.target.value);
      markDirty();
      renderAiPanel();
      if (state.customBatchEntry) host.querySelector('[data-wb-batch-size]')?.select();
    });
    host.querySelector('[data-wb-batch-size]')?.addEventListener('change', e => {
      if (!e.target.reportValidity() || !e.target.value) {e.target.value=state.batchSize;return;}
      state.batchSize = workbenchBatchSize(e.target.value);
      markDirty();renderAiPanel();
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
      const row=state.checklist.find(r => r.id===inp.dataset.chkId);
      if (inp.dataset.chkField==='parent' && row && row.kind!=='MAT') {
        bindWorkbenchParentReview(inp,row,'parent',row.kind==='SLICE' ? sliceHosts : parents,
          [...state.stagingItems,...state.checklist].filter(p=>p.kind==='PLACE' || row.kind==='SLICE' && p.kind==='MAT'),markDirty);
      }
      const evName = inp.tagName === 'SELECT' ? 'change' : 'input';
      inp.addEventListener(evName, () => {
        const hit = state.checklist.find(r => r.id === inp.dataset.chkId);
        if (hit) {
          hit[inp.dataset.chkField] = inp.value;
          markDirty();
          updateRequestSources(host,'batch');
          updateRequestSources(host,'discussion');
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

    host.querySelector('[data-ai-act="run-next-checklist-batch"]')?.addEventListener('click', () => {
      void executeChecklistBatchRun(false);
    });
    host.querySelector('[data-ai-act="run-all-checklist-batches"]')?.addEventListener('click', () => {
      void executeChecklistBatchRun(true);
    });

    // --- Independent Copilot Discussion & Stage Summary Human Review ---
    const sendDiscussionTurn = async (taskKind = '') => {
      const promptInp = host.querySelector('[data-ai-inp="chatPromptInput"]');
      const userMessage = String(promptInp?.value ?? state.aiChatInput ?? '');
      if (!userMessage.trim() && !taskKind) {
        notify('请先输入想和参谋商量的内容，或点击上方快捷任务按钮', true);
        return;
      }
      if (state.aiBusy || currentDraft() !== draft) return;
      const request = captureRequest('discussion', draft, {userMessage, taskKind});
      let packet;
      try { packet=packetFor(request); }
      catch(error) {notify(error.message || String(error),true);return;}
      const shownUserLabel = packet.command;
      state.discussionStarted = true;
      state.aiChatHistory.push({ role: 'user', text: shownUserLabel });
      state.aiChatInput = '';

      await runCopilotJob(request, draft, '参谋正在独立后台回复（不写聊天楼层）…', async signal => {
        try {
          const res = await invokeCopilotChannel(request, {
            packet,
            maxTokens: 2800,
            signal,
            onStream: text => {
              if (isJobOwner(request,draft)) updateLiveStreamDom(text);
            },
          });
          if (!isJobOwner(request,draft) || res?.aborted && !String(res?.content || '').trim()) return;
          const replyText = String(res?.content || '').trim();
          if (!replyText) {
            throw new Error('未收到模型返回内容');
          }
          const { items } = parseDelimitedBlocks(replyText, { requireClosedEnd: Boolean(res?.aborted) });
          const extraChecklist = replyText.includes('CHECKLIST') || /^[-*]\s*\[[ xX]\]\s*(?:PLACE|SLICE|MAT)\s*[|｜]/mu.test(replyText)
            ? parseChecklistLines(replyText)
            : [];
          if (items.length) {
            state.stagingItems = [...stageWorkbenchItems(draft,items,{targetNodeId:request.targetNodeId,containerId:request.containerId,directed:taskKind==='place-batch' && !request.input.userMessage.trim()}), ...state.stagingItems];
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
          if (!isJobOwner(request,draft)) return;
          notify(`独立后台对话未完成：${err.message || err}`, true);
        }
      });
    };

    const chatInp = host.querySelector('[data-ai-inp="chatPromptInput"]');
    chatInp?.addEventListener('input', () => {
      state.aiChatInput = chatInp.value;
      updateRequestSources(host,'discussion');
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
      for (const event of ['focus','mouseenter']) btn.addEventListener(event, () => updateRequestSources(host,'discussion',btn.dataset.aiQuickGen));
      for (const event of ['blur','mouseleave']) btn.addEventListener(event, () => updateRequestSources(host,'discussion'));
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
      const request = captureRequest('summary', draft);
      await runCopilotJob(request, draft, '正在提炼阶段共识草稿（不会自动写入世界书，提炼后交由你审改拍板）…', async signal => {
        try {
          const res = await invokeCopilotChannel(request, {
            maxTokens: 1400,
            signal,
            onStream: text => { if (isJobOwner(request,draft)) state.aiStreamingPreview = text; },
          });
          if (!isJobOwner(request,draft) || res?.aborted || signal.aborted) return;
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
          if (!isJobOwner(request,draft) || signal.aborted) return;
          // Even if offline / no LLM key, open the manual review card prefilled from transcript so author is never blocked!
          state.summaryDraftBook = defaultBook;
          state.summaryDraftTitle = `阶段共识：${draft.title.replace(/[《》]/gu, '')} 设定纪要`;
          state.summaryDraftBody = request.input.chatHistory.slice(-4).map(m => m.text).join('\n');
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

    host.querySelector('[data-ai-act="use-summary-as-setting"]')?.addEventListener('click', () => {
      if (summaryWrites.has(draft)) return;
      const body = state.summaryDraftBody.trim();
      if (!body) { notify('请先填写阶段设定正文。',true); return; }
      const entry = [state.summaryDraftTitle.trim(), body].filter(Boolean).join('\n');
      state.worldNotes = [state.worldNotes, entry].filter(Boolean).join('\n\n');
      state.summaryApprovalOpen = false;
      markDirty();
      renderAiPanel();
      notify('已加入本工程舞台设定，下一批会带上这段内容。');
    });

    host.querySelector('[data-ai-act="commit-approved-summary"]')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      if (summaryWrites.has(draft)) return;
      summaryWrites.add(draft);
      btn.disabled = true;
      try {
        const result = await commitStageSummaryToWorldbook({
          bookName: state.summaryDraftBook,
          entryTitle: state.summaryDraftTitle,
          entryBody: state.summaryDraftBody,
          context: resolveHostContext(),
          fetcher: bridge.fetcher || hostWin.fetch?.bind(hostWin) || globalThis.fetch,
        });
        attachSummaryBook(draft,result.bookName);
        if (currentDraft() !== draft) return;
        await Promise.all([refreshCharacterWorldbook(),refreshWorkshopSummaryWorldbook(result.bookName)]);
        if (currentDraft() !== draft) return;
        flashFeedback(btn, '✓ 已写入世界书');
        notify(`已写入《${result.bookName}》，下一批会带上这条设定。`);
        renderAiPanel();
      } catch (err) {
        notify(`写入世界书未完成：${err.message || err}`, true);
      } finally {
        summaryWrites.delete(draft);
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
    pasteBox?.addEventListener('input', () => {
      state.rawPasteText = pasteBox.value;
      host.querySelector('[data-ai-act="clear-paste"]').dataset.clearReady = String(Boolean(state.rawPasteText));
    });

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
        state.stagingItems = [...stageWorkbenchItems(draft,items,{targetNodeId:state.targetNodeForAi,containerId:state.selectedContainerId,directed:true}), ...state.stagingItems];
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

    host.querySelectorAll('[data-stg-type]').forEach(trigger => {
      const item=state.stagingItems.find(row=>row.id===trigger.dataset.stgType);
      trigger.addEventListener('click',()=>bindStagingTypePicker(host,trigger,item,draft,renderAiPanel,bridge));
    });
    host.querySelectorAll('[data-stg-field]').forEach(input => {
      const {stgId,stgField}=input.dataset;
      const item=state.stagingItems.find(row=>row.id===stgId);
      if (stgField==='parentRef') bindWorkbenchParentReview(input,item,'parentRef',parents,
        state.stagingItems.filter(row=>row.kind==='PLACE'),markDirty);
      input.addEventListener(input.tagName==='SELECT'?'change':'input',()=>{
        item[stgField]=stgField==='venues' ? splitMultiValues(input.value) : input.value;
        item.suppliedFields=[...new Set([...(item.suppliedFields || []),stgField])];
        item.editedFields=[...new Set([...(item.editedFields || []),stgField])];
        if (stgField==='scope') {
          item.subjectRef='';item.targetRef='';item.parentRef='';item.sliceHostId='';item.focusId='';
          if (item.scope!=='PLACE') item.channel=item.scope;
        }
        if(stgField==='parentRef' && item.kind==='SLICE'){item.targetRef='';item.sliceHostId='';item.focusId='';}
        if(['destination','channel','scope'].includes(stgField))renderAiPanel();
      });
      if(item.kind==='PLACE' && ['name','parentRef'].includes(stgField))input.addEventListener('change',renderAiPanel);
    });

    host.querySelector('[data-ai-act="commit-staging"]')?.addEventListener('click', () => {
      const chosen = state.stagingItems.filter(i => i.checked);
      if (!chosen.length) {
        notify('请先勾选至少 1 项要导入的草稿', true);
        return;
      }
      try {
        const {selectedId}=importWorkbenchItems(draft,chosen,bridge);
        if(selectedId) {
          state.selectedNodeId=selectedId;
          const row=draft.places.find(place=>place.id===selectedId);
          if(row.hasSubMap || row.parentId)state.selectedContainerId=row.hasSubMap ? row.id : row.parentId;
        }
        syncSelectionForDraft(draft);
      } catch(error) {
        notify(error.message,true);
        return;
      }
      state.stagingItems = state.stagingItems.filter(i => !i.checked);
      markDirty();
      state.activeSector = 'map';
      notify(`已将 ${chosen.length} 项审改后的草稿导入工程，现可在画布微调坐标`);
      renderActiveSector();
    });
  }


  return { renderAiPanel, stopActiveCopilotJob, stopWorldbookClassification, mountProfileControls:profiles.mountHeader, runCanvasTargets:ids=>executeChecklistBatchRun(true,ids) };
}
