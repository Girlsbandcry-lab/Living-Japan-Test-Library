import {readSwipeExtra} from './cast-timeline.js';
import {captureFloorTicket, capturePostReplyFloorTicket, capturePreSendFloorTicket, currentChatKey, floorTicketReason, samePostReplyText} from './sub-api-floor-ticket.js';
import {resolvePostReplyWorldContext} from './post-reply-world-context.js';
import { buildPreSendMessages, hasEstablishedTimeLoc, managedSceneChat, semanticCue, semanticFloorContext, semanticPlayerInput } from './pre-send-semantic.js';
import { peerSceneChoices, peerSceneFromCode } from './peer-scene-choice.js';
import { normalizedPreSendMode } from './work-calendar.js';
import { explicitSceneDirections, maskGeoComments, trafficChannelText } from './traffic-comment.js';
export { SUB_API_CAST_EXTRACT_PROMPT, FAST_SEMANTIC_SYSTEM_PROMPT } from './task-system-prompts.js';
// Phase 2 Step 2B:
// 1) Optional Background Sub-API Cast Positioning (castSourceMode === 'sub_api'):
//    - Reuses src/sub-api-client.js dual-track connector (st_profile & custom_direct).
//    - Runs asynchronously after main AI reply completes (zero main chat blocking, zero .jsonl mutation).
//    - Binds extracted cast rows to per-floor rollback snapshots in castTracker; seamlessly falls back to
//      previous valid state on network/API errors, aborts, or floor deletion/regeneration.
// 2) Optional lightweight pre-send scene calibration (default off):
//    - Generous configurable timeout (default 6s, 2~20s clamped).
//    - Gently displays "正在快读语义… [跳过直接发]" above the send bar during pre-send resolution.
//    - Performs local candidate narrowing first (strictly surfaceName + searchAliases only; originalName forbidden),
//      then resolves fuzzy place references & relative/special story time expressions into the ephemeral in-memory
//      request.chat copy (0 mutation to context.chat or .jsonl).
//    - Instant zero-lag pass-through on timeout, error, or user clicking [跳过直接发].

import { buildLocalSemanticCandidates, findSemanticPlaceSeeds, selectSemanticPlace } from './pre-send-local-places.js';
import { semanticMaterialFocus } from './pre-send-material-focus.js';
import { buildSemanticWorldTrees, usesStageSemanticCalendar } from './pre-send-world-trees.js';
import {hasWorldCalendar} from './world-calendar.js';
import {realmDateCandidates} from './story-realm-scene.js';
import {structuredWeather} from './story-calendar-tokens.js';
import { cadenceFloorsOf, sliceModeOf, timeChanged } from './cast-story-period.js';
import { calibrateSemanticClock, calibrateSemanticWeather, confirmedRealmDate } from './pre-send-scene-facts.js';
import { foldSemanticTree } from './semantic-place-tree.js';
import { semanticCastFacts } from './pre-send-cast-facts.js';
import { readSemanticWorldSetting } from './semantic-world-setting.js';
import { splitHierarchySegments } from './cast-place-path.js';
import { readActiveCastCharacters } from './cast-character-reader.js';
import { floorContent, floorText, readStoryFloor, semanticFloorText } from './chat-story-floor.js';
import { castNarrative, castPaceSignal, hasCastEventWords, landedCastScene, lastCastAssessment, LOCAL_CAST_NOTE, offstageTrigger, visibleAssistant } from './cast-offstage-schedule.js';
import { postReplyMaterials, verifyPostReplyPositions } from './cast-post-reply-material.js';
import { buildTaskMessages } from './sub-api-preset-frame.js';
import {mergeCastLifeUpdates,mergeLocalCastEvents} from './cast-life-continuity.js';
import {parseCastStateUpdate} from './cast-state-update.js';
export {parseSubApiCastReply} from './cast-state-update.js';
import {
  computeAssistantFloorSignature,
  extractCastBlocks,
  formatFloorCastTagBlock,
  attachFloorLife, readFloorSettlementReceipt, CAST_TAG_INTERNAL_NOTE,
  parseLatestCastFromText,
  upsertFloorMessageCastTag,
} from './cast-tag-parser.js';
import { resolveSubApiSlotConfig, sendSubApiRequest, stripReasoningBlocks } from './sub-api-client.js';
import { readThemePreference } from './ui-preferences.js';

export const DEFAULT_FAST_SEMANTIC_TIMEOUT_SEC = 6;

export function normalizeFastSemanticTimeoutSec(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_FAST_SEMANTIC_TIMEOUT_SEC;
  return Math.min(20, Math.max(2, Math.round(num)));
}

function isNoneValue(raw) {
  const s = String(raw ?? '').trim().replace(/^[`"'「『【\[]|[`"'」』】\]]$/gu, '').trim();
  return !s || /^(?:无|無|none|null|n\/a|未变|不变|不适用|无需折算|-|—)$/iu.test(s);
}

function reasoningErrorCode(error) {
  return ['reasoning_exhausted','reasoning_only'].includes(error?.code) ? error.code : '';
}

export function parseFastSemanticReply(rawText,sceneChoices = []) {
  const cleaned = stripReasoningBlocks(String(rawText ?? ''));
  if (!cleaned) {
    return { ok: false, reason: 'empty', placePath: '', resolvedTime: '', resolvedWeather: '' };
  }
  if (!/===\s*END\s*===/iu.test(cleaned)) {
    return { ok: false, reason: 'missing_end', placePath: '', resolvedTime: '', resolvedWeather: '' };
  }
  const blockMatch = /===\s*FAST_SEMANTIC\s*===([\s\S]*?)===\s*END\s*===/iu.exec(cleaned);
  const body = blockMatch ? blockMatch[1] : cleaned.split(/===\s*END\s*===/iu)[0];

  const result = {ok:true,reason:'ok',placePath:'',resolvedTime:'',resolvedWeather:'',eventName:'',environmentName:'',paceSignal:'',hasWeatherDecision:false};
  let hasRecognizedField = false;
  const chosenScenes = new Set();

  for (const rawLine of body.split(/\r?\n/u)) {
    const line = /^\s*[-*•]?\s*([^:：]+?)\s*[:：]\s*(.*?)\s*$/u.exec(rawLine);
    if (!line || !line[2].trim()) continue;
    const [,key,raw] = line;
    const value = isNoneValue(raw) ? '' : raw;
    if (/^(地点|地点路径|标准地点链|标准地点路径|命中地点|补充地点路径)$/u.test(key)) result.placePath = value;
    else if (/^(时间|折算时间|标准时间|时间折算)$/u.test(key)) result.resolvedTime = value;
    else if (/^(天气|折算天气|天气折算)$/u.test(key)) {
      result.hasWeatherDecision = Boolean(raw);
      result.resolvedWeather = value;
    } else if (/^(活动|特殊活动名|特殊活动|活动名|活动主体名)$/u.test(key)) result.eventName = value;
    else if (/^(环境主体名|环境主体)$/u.test(key)) result.environmentName = value;
    else if (/^(跨度|跨度信号|时间跨度信号|时间跨度|(?:pace|span)_?signal)$/iu.test(key)) {
      result.paceSignal = castPaceSignal(value);
      if (!result.paceSignal) continue;
    } else if (key === '景' || key === '场景倾向') {
      const scene = peerSceneFromCode(sceneChoices,value);
      if (!scene) continue;
      chosenScenes.add(scene);
    } else if (key === '本轮与主角互动') {
      const kinds = {碰面:'meet',通联:'contact',重逢:'reunion'};
      const interactions = value.split(/[、，,；;]/u).flatMap(item => {
        const parts = /^\s*(碰面|通联|重逢)\s*[|｜]\s*([^|｜<>\n]+?)\s*$/u.exec(item);
        return parts ? [{name:parts[2],kind:kinds[parts[1]]}] : [];
      });
      if (interactions.length) result.castInteractions = interactions;
    } else continue;
    hasRecognizedField = true;
  }
  if (chosenScenes.size === 1) [result.peerQuotaScene] = chosenScenes;
  return hasRecognizedField ? result : {...result,ok:false,reason:'no_valid_fields'};
}

// LJ-QUEUE33-SUBJECT-REPLY: a reply can select only subjects offered by this request.
function selectedSemanticSubjects(value, byTitle) {
  if (!value || !byTitle?.size) return {names:[],ids:[]};
  const entries = byTitle.has(value) ? [value] : value.split(/[|｜]/u).flatMap(raw=>{
    const title = raw.trim();
    return byTitle.has(title) ? [title] : title.split(/[、,，;；]/u).map(part=>part.trim());
  });
  const names = [...new Set(entries.filter(name=>byTitle.has(name)))];
  return {names,ids:[...new Set(names.flatMap(name=>byTitle.get(name)))]};
}

function buildCastExtractionMessages({settings,castState,worldContext,slots}) {
  const scene = [castState.timeWeatherSummary || [castState.dateLabel,castState.weekdayLabel,castState.clockLabel,castState.weatherLabel].filter(Boolean).join(' '),
    castState.mainLocationLabel].filter(Boolean);
  return buildTaskMessages({
    settings,taskKey:'castExtract',
    slots:{...slots,scene_context:scene.join(' · '),fictional_stage:worldContext.fictionalStage,user_override:settings.castLifePreference},
    command:'按本楼已落地的见闻与角色资料填写更新清单。',
  });
}

export function createSubApiCastExtractor({
  getContext,
  getStore,
  getEngine,
  getCatalog,
  tracker,
  fetcher = globalThis.fetch,
  customSender = null,
  onSwipeStateChange = null,
  onDiagnostic = null,
  waitForPostReply,
  pendingPostReplyWorld,
  readPostReplyWorld = resolvePostReplyWorldContext,
  refreshBeforeExtract = () => tracker?.refresh?.(),
} = {}) {
  let activeJob = null;
  let jobSerial = 0;
  let lastResult = null, resultTicket;
  const timelineKey = index => tracker?.timelineKey?.(index);
  const isTimelineFloor = index => tracker?.isTimelineFloor?.(index) !== false;
  // LJ58-SWIPE-OWNER: a confirmation belongs to one chat, floor, branch and attempt.
  let pendingByRow = new WeakMap();
  const acceptedUserRows = new WeakSet();
  const worldByMessage = new WeakMap();

  function readSettings() {
    const engine = getEngine?.();
    const raw = getStore?.()?.read?.()?.livingJapanSettings || {};
    return engine?.normalizeSettings ? engine.normalizeSettings(raw) : raw;
  }

  function branchSlot(ctx, floorIndex, swipeId = 0) {
    const row = ctx.chat[floorIndex], {chatId,owner} = captureFloorTicket(ctx,-1);
    const key = JSON.stringify([chatId,owner,floorIndex,swipeId]);
    return {
      get:()=>pendingByRow.get(row)?.get(key),
      set(entry) {
        if (!pendingByRow.has(row)) pendingByRow.set(row,new Map());
        pendingByRow.get(row).set(key,entry);
      },
      clear:()=>pendingByRow.get(row)?.delete(key),
    };
  }

  function currentSwipeIdOf(msg) {
    return Number.isInteger(msg?.swipe_id) && msg.swipe_id >= 0 ? msg.swipe_id : 0;
  }

  function getSwipeConfirmState(floorIndex, swipeId = undefined, suppliedCtx = null) {
    const settings = readSettings();
    if (settings.masterEnabled === false || settings.castTrackingEnabled === false || settings.castSourceMode !== 'sub_api') {
      return 'none';
    }
    const ctx = suppliedCtx || getContext?.() || {};
    const msg = ctx?.chat?.[floorIndex];
    if (!visibleAssistant(msg)) return 'none';
    const mesText = semanticFloorText(floorContent(msg),settings,{keepCast:true});
    const sw = swipeId !== undefined ? swipeId : currentSwipeIdOf(msg);
    const pending = branchSlot(ctx,floorIndex,sw).get();
    if (!pending || pending.row.deref() !== msg || ['deferred','merged','updated'].includes(pending.status)) return 'none';
    if (pending.ticket && floorTicketReason(pending.ticket,ctx)) return 'none';
    if (pending.previousText === undefined && parseLatestCastFromText(mesText).length) return 'none';
    return pending.status;
  }

  function getSwipeConfirmView(floorIndex, swipeId, suppliedCtx = null) {
    const ctx = suppliedCtx || getContext?.() || {};
    const row = ctx.chat?.[floorIndex], sw = currentSwipeIdOf(row);
    if (!row || (swipeId != null && swipeId !== sw) ||
        (!pendingByRow.has(row) && !readSwipeExtra(row,'livingJapanCastLife')?.receipt) || findTargetAssistantFloor(ctx.chat) !== floorIndex) return null;
    const settings = readSettings();
    if (settings.masterEnabled === false || settings.castTrackingEnabled === false ||
        settings.castSourceMode !== 'sub_api' || settings.castOffstageSettlement === 'next_send') return null;
    let entry = branchSlot(ctx,floorIndex,sw).get();
    if (!entry) {
      if (!isTimelineFloor(floorIndex) || !readSwipeExtra(row,'livingJapanCastLife')?.receipt) return null;
      entry = readFloorSettlementReceipt(row);
    }
    if (!entry || !['pending','deferred','generating','updated'].includes(entry.status)) return null;
    const ticket = entry.status === 'generating' && activeJob?.floorIndex === floorIndex ? activeJob.ticket : entry.ticket;
    if (ticket && floorTicketReason(ticket,ctx)) return null;
    const reasons = {initial:'首次建立角色位置',period:'故事时间跨段或跨日',arrival:'角色到场',departure:'角色离场',
      contact:'发生远程联络',free_cadence:'自由历法已满三个正文楼',manual:'手动更新'};
    const reason = (entry.merged ? '顺延合并 · ' : '')+(reasons[entry.trigger] || '角色位置更新');
    return {state:entry.status === 'deferred' ? 'pending' : entry.status,reason,names:entry.names || []};
  }

  function markPendingSwipesSkippedOnNextSend() {
    const ctx = getContext?.() || {};
    let changed = false;
    for (let i=0;i<(ctx.chat?.length || 0);i++) {
      const entry = branchSlot(ctx,i,currentSwipeIdOf(ctx.chat[i])).get();
      if (entry?.status === 'pending') { entry.status = 'skipped'; changed = true; }
    }
    if (changed) onSwipeStateChange?.();
    return changed;
  }

  function cancelActive() {
    if (activeJob?.abortController) {
      try { activeJob.abortController.abort(new DOMException('Cancelled', 'AbortError')); } catch {}
    }
    activeJob = null;
  }

  function cancelForGeneration() {
    if (!activeJob?.accepted && !activeJob?.awaitingDecision) cancelActive();
  }

  function onNextUserSend() {
    const ctx = getContext?.() || {}, chat = ctx.chat || [];
    const userIndex = chat.findLastIndex(row=>readStoryFloor(row));
    if (readStoryFloor(chat[userIndex])?.role !== 'user' || acceptedUserRows.has(chat[userIndex])) return Promise.resolve({status:'none'});
    acceptedUserRows.add(chat[userIndex]);
    let floorIndex = userIndex - 1;
    while (floorIndex >= 0 && !actualAssistant(chat[floorIndex])) floorIndex--;
    if (floorIndex < 0) return Promise.resolve({status:'none'});
    const target = capturePostReplyFloorTicket(ctx,floorIndex,{timelineKey}), sent = captureFloorTicket(ctx,userIndex,{timelineKey});
    const slot = branchSlot(ctx,floorIndex,target.swipeId);
    function accept() {
      const live = getContext?.() || {};
      const entry = slot.get();
      if (entry && entry.row.deref() !== target.row) return {status:'none'};
      const reason = floorTicketReason(target,live) || floorTicketReason(sent,live) || (entry?.ticket && floorTicketReason(entry.ticket,live));
      if (reason) {
        onDiagnostic?.({chatId:target.chatId,owner:target.owner,code:'stale_ticket',message:reason});
        if (slot.get() === entry) slot.clear();
        return {status:'none'};
      }
      const nextSend = readSettings().castOffstageSettlement === 'next_send';
      if (!entry) {
        if (!nextSend || (isTimelineFloor(floorIndex) && extractCastBlocks(semanticFloorText(floorContent(target.row),readSettings(),{keepCast:true})).length)) return {status:'none'};
        return extractForLatestFloor({explicitFloorIndex:floorIndex,acceptedBy:sent,deferred:true,requireAnchorsForInitial:true});
      }
      if (!['pending','deferred'].includes(entry.status)) return {status:'none'};
      if (!nextSend) {
        entry.status = 'merged';
        onSwipeStateChange?.();
        return {status:'merged',floorIndex};
      }
      slot.clear();
      return extractForLatestFloor({force:true,deferred:true,explicitFloorIndex:floorIndex,previousText:entry.previousText,
        requestedTrigger:entry.trigger,acceptedBy:sent});
    }
    if (activeJob?.floorIndex === floorIndex && activeJob?.awaitingDecision) return activeJob.promise.then(accept);
    return Promise.resolve(accept());
  }

  function cancelIfTargetChanged() {
    if (!activeJob) return;
    const ctx = getContext?.() || {};
    if (floorTicketReason(activeJob.ticket, ctx)) cancelActive();
  }

  function actualAssistant(row) {
    return visibleAssistant(row) && Boolean(castNarrative(semanticFloorText(floorContent(row),readSettings())));
  }

  function findTargetAssistantFloor(chat, allowBeforeUser = false) {
    if (!Array.isArray(chat) || !chat.length) return -1;
    for (let i = chat.length - 1; i >= 0; i--) {
      const msg = chat[i];
      const floor = readStoryFloor(msg);
      if (!floor) continue;
      if (floor.role === 'user') {
        if (!allowBeforeUser) return -1;
        continue;
      }
      if (actualAssistant(msg)) return i;
    }
    return -1;
  }

  async function extractForLatestFloor({
    force = false,
    allowBeforeUser = false,
    explicitFloorIndex = null,
    writeToFloor = true,
    senderOverride = null,
    previousText,
    settlement = 'direct',
    allowInitial = true,
    requireAnchorsForInitial = false,
    deferred = false,
    requestedTrigger = '',
    acceptedBy = null,
  } = {}) {
    const ctx = getContext?.() || {};
    const settings = readSettings();
    if (settings.masterEnabled === false || settings.castTrackingEnabled === false || settings.castSourceMode !== 'sub_api') {
      return { status: 'disabled' };
    }
    const chat = Array.isArray(ctx.chat) ? ctx.chat : [];
    const targetFloorIndex = Number.isInteger(explicitFloorIndex) && explicitFloorIndex >= 0
      ? explicitFloorIndex
      : findTargetAssistantFloor(chat, allowBeforeUser);
    if (targetFloorIndex < 0 || !visibleAssistant(chat[targetFloorIndex])) return { status: 'no_assistant_floor' };

    if (!isTimelineFloor(targetFloorIndex)) return {status:'stale_floor',reason:'上游回复分支已切换'};
    const targetMsg = chat[targetFloorIndex];
    const targetSwipeId = currentSwipeIdOf(targetMsg);
    const mesText = floorContent(targetMsg);
    const replyText = semanticFloorText(mesText,settings,{keepCast:true});
    const stored = worldByMessage.get(targetMsg)?.get(targetSwipeId);
    const capture = stored && !floorTicketReason(stored.ticket,ctx) ? stored : null;
    if (!castNarrative(replyText)) return { status: 'empty_floor' };

    if (!force && previousText === undefined && (parseLatestCastFromText(replyText).length || extractCastBlocks(replyText).some(block=>block.includes(CAST_TAG_INTERNAL_NOTE) && block.includes('[本楼最近实算：')))) {
      return { status: 'already_has_inline_tag', floorIndex: targetFloorIndex };
    }

    const chatId = currentChatKey(ctx);
    let floorSig = computeAssistantFloorSignature(targetMsg);
    if (!floorSig) return { status: 'empty_floor' };
    const owner = captureFloorTicket(ctx,-1).owner;
    let worldContext = pendingPostReplyWorld?.(targetMsg) || capture?.worldContext || {};
    const narrative = castNarrative(replyText);
    const addedNarrative = previousText === undefined ? narrative : narrative.slice(castNarrative(semanticFloorText(previousText,settings)).length);
    const pace = castPaceSignal(worldContext.preSendPace) || castPaceSignal(worldContext);
    const slow = !force && pace === 'slow';


    if (!force && previousText === undefined && tracker?.getSubApiFloorSnapshot?.(targetFloorIndex, { chatId, floorSig })) {
      return { status: 'cached', floorIndex: targetFloorIndex };
    }

    if (!force && activeJob?.floorIndex === targetFloorIndex && !floorTicketReason(activeJob.ticket, ctx)) {
      return activeJob.promise;
    }

    cancelActive();
    const serial = ++jobSerial;
    const abortController = new AbortController();
    const targetSlot = branchSlot(ctx,targetFloorIndex,targetSwipeId);
    const acceptedMerge = targetSlot.get()?.merged === true;
    let ticket = capturePostReplyFloorTicket(ctx, targetFloorIndex, {sequence:serial,timelineKey});
    const targetProblem = () => floorTicketReason(ticket, getContext?.() || {}, {sequence:jobSerial}) ||
      (acceptedBy && floorTicketReason(acceptedBy,getContext?.() || {})) ||
      (abortController.signal.aborted ? '请求已取消' : !visibleAssistant(targetMsg) ? '目标楼层已隐藏' : '');
    function checkTarget() {
      const reason = targetProblem();
      if (reason) throw new Error(reason);
    }

    const runPromise = Promise.resolve().then(async () => {
      try {
        const pendingRender = waitForPostReply?.(targetMsg,abortController.signal);
        if (pendingRender) {
          await pendingRender;
          checkTarget();
          floorSig = computeAssistantFloorSignature(targetMsg);
        }
        const freeCalendar = worldContext.calendarMode ? worldContext.calendarMode === 'stage' : getEngine?.()?.data?.workCalendarBase === 'free';
        const activeTimeline = tracker?.timelineSelection?.() || {timelineKey,isTimelineFloor};
        const contextAt = i => {
          const row = chat[i], item = worldByMessage.get(row)?.get(currentSwipeIdOf(row));
          if (!item || floorTicketReason(item.ticket,ctx)) return '';
          return item.worldContext;
        };
        const assessment = lastCastAssessment(chat,targetFloorIndex,previousText,freeCalendar,contextAt,activeTimeline.isTimelineFloor,settings);
        const interval = cadenceFloorsOf(settings);
        const waiting = !force && interval > assessment.turns + Number(assessment.floorIndex !== targetFloorIndex);
        const mayHaveEvent = hasCastEventWords(addedNarrative) || Boolean(assessment.eventTexts.length) ||
          Boolean(worldContext.castInteractions?.length) || assessment.steps.some(step=>step.interactions?.length);
        const coldTracker = typeof tracker?.getPostReplyCardInfo !== 'function';
        if (coldTracker && !waiting && (!slow || mayHaveEvent)) await refreshBeforeExtract();
        checkTarget();
        const tracked = tracker?.getState?.() || {};
        const sameTimeline = (!tracked.chatId || tracked.chatId === chatId) && !(tracked.floorIndex > targetFloorIndex);
        const state = sameTimeline ? tracked : {};
        const scene = worldContext.landedScene || landedCastScene(replyText,freeCalendar);
        const castState = {...state,...state.castCivilTime,...scene};
        if (scene.dateLabel || scene.clockLabel || scene.weatherLabel) {
          castState.timeWeatherSummary = [[castState.dateLabel,castState.weekdayLabel].filter(Boolean).join(' '),
            castState.clockLabel,castState.weatherLabel].filter(Boolean).join(' · ');
        }
        const userInStory = settings.castNarrativeIdentity === 'user_in_story';
        let cardInfo = {anchoredCharacters:state.anchoredCharacters || []};
        async function currentCards() {
          worldContext = await readPostReplyWorld({ctx,floorIndex:targetFloorIndex,worldContext,settings,signal:abortController.signal});
          checkTarget();
          const info = tracker?.getPostReplyCardInfo
            ? await tracker.getPostReplyCardInfo(ctx,{includePersona:userInStory,activatedLore:worldContext.activatedLore})
            : await (tracker?.readActiveCharacters || readActiveCastCharacters)(ctx,{includeWorldbooks:true,includePersona:userInStory});
          return {...info,anchoredCharacters:(info?.anchoredCharacters || []).filter(ac=>userInStory || !ac?.isPlayerPersona)};
        }
        const historical = assessment.steps.map(step=>branchSlot(ctx,step.floorIndex,currentSwipeIdOf(chat[step.floorIndex])).get())
          .filter(entry=>entry?.ticket && !floorTicketReason(entry.ticket,ctx));
        const merged = historical.find(entry=>entry.status === 'merged' && entry.trigger !== 'initial') ||
          historical.find(entry=>entry.status === 'merged');
        const seenInitial = historical.some(entry=>entry.trigger === 'initial');
        const checkInitial = requireAnchorsForInitial && assessment.floorIndex < 0 && !slow && !waiting && !seenInitial;
        const readCards = checkInitial || (mayHaveEvent && (!waiting || !coldTracker));
        if (readCards) cardInfo = await currentCards();
        checkTarget();

        const priorSig = previousText == null ? '' : computeAssistantFloorSignature({...targetMsg,mes:previousText,content:previousText});
        const continuationRows = (priorSig && tracker?.getSubApiFloorSnapshot?.(targetFloorIndex,{chatId,floorSig:priorSig})?.rows)
          || parseLatestCastFromText(semanticFloorText(previousText,settings,{keepCast:true}));
        const previousRows = continuationRows.length ? continuationRows : tracker?.listPreviousFloorRows?.(targetFloorIndex,{chatId}) || [];
        const before = assessment?.scene;
        const trigger = force ? (requestedTrigger || 'manual') : offstageTrigger({
          assessment,interval,floorIndex:targetFloorIndex,freeCalendar,
          allowInitial:allowInitial && !seenInitial && (!requireAnchorsForInitial || (checkInitial && cardInfo.anchoredCharacters.length > 0)),
          carriedTrigger:merged?.trigger,
          tracked:[...(cardInfo.playableCards || []),...(userInStory && cardInfo.persona?.hasContent ? [cardInfo.persona] : []),...(castState.characters || [])],
          previousRows, anchors:cardInfo.anchoredCharacters,
          narrative:addedNarrative, preSendPace:pace, sentUserInput:semanticFloorText(worldContext.sentUserInput,settings), sliceMode:sliceModeOf(settings),
          before, after:coldTracker ? castState : scene,castInteractions:worldContext.castInteractions,
          inferProgression:!freeCalendar || settings.preSendSemanticMode !== 'off',
        });
        const idleReason = waiting ? 'cadence_wait' : 'slow_pace';
        if (!trigger) {
          if (!waiting) onDiagnostic?.({chatId,owner,code:'slow_pace',message:'慢速剧情推进中 · 场外暂缓更新'});

        } else if (settlement !== 'direct') {
          const deferred = settlement === 'next_send';
          targetSlot.set({status:deferred ? 'deferred' : 'pending',trigger,merged:Boolean(merged),ticket,previousText,chatId,
            owner,floorIndex:targetFloorIndex,swipeId:targetSwipeId,row:new WeakRef(targetMsg)});
          onSwipeStateChange?.();
          return {status:deferred ? 'deferred' : 'pending_swipe_confirm',trigger,chatId,floorIndex:targetFloorIndex,swipeId:targetSwipeId};
        } else if (!readCards) {
          cardInfo = await currentCards();
          checkTarget();
        }
        let rows = previousRows, updatedNames = [];
        if (trigger) {
          const loreMessage = {
            captured:'本楼世界书刷新失败，已采用主请求确认的条目。',
            unavailable:'本楼世界书暂时不可读，本次角色更新使用其余材料。',
            partial:'本楼世界书有 '+(worldContext.skippedLoreEntries?.length || 0)+' 条未能读取，其余条目已带入。',
          }[worldContext.postReplyLoreStatus];
          if (loreMessage) onDiagnostic?.({chatId,owner,code:'post_reply_lore',message:loreMessage});
          const catalog=getCatalog?.(), data=getEngine?.()?.data;
          const {slots,known,selection,scene} = await postReplyMaterials({
            chat, floorIndex:targetFloorIndex, worldContext, settings, castState, anchors:cardInfo.anchoredCharacters,
            catalog,data,signal:abortController.signal,cardInfo,previousRows,replyText,
            isTimelineFloor:activeTimeline.isTimelineFloor,readRowsAt:i=>tracker?.getSubApiFloorSnapshot?.(i,{chatId})?.rows,
          });
          checkTarget();
          const messages = buildCastExtractionMessages({settings,castState,worldContext,slots});
          const slot = resolveSubApiSlotConfig(settings, 'postReplyCast', ctx);
          const res = await sendSubApiRequest({
            context:getContext, config:slot.config, apiKey:slot.apiKey, messages, requireEndMarker:false,
            fetcher, customSender:senderOverride || customSender, signal:abortController.signal,
          });
          checkTarget();
          const legacyDiscovery = !selection.people.length && !stripReasoningBlocks(res.text).includes('[CAST_STATE_UPDATE]');
          const activeNames = legacyDiscovery ? undefined : selection.people.slice(0,8);
          const {rows:updates,restingNames} = parseCastStateUpdate(res.text,{activeNames});
          const verified = await verifyPostReplyPositions(updates,{
            catalog,data,known,previousRows,anchors:cardInfo.anchoredCharacters,signal:abortController.signal,
          });
          updatedNames = verified.map(row=>row.name);
          const changed = timeChanged(before,castState,sliceModeOf(settings),pace);
          const allowOffstageCompletion = trigger === 'period' || changed === true || (changed == null && ['slice_shift','day_jump','long_jump'].includes(pace));
          rows = mergeCastLifeUpdates(verified,{selection,restingNames,previousRows,castState,floorIndex:targetFloorIndex,scene,
            allowDiscovery:legacyDiscovery,allowOffstageCompletion});
          checkTarget();
        } else {
          rows = mergeLocalCastEvents(previousRows,{anchors:cardInfo.anchoredCharacters,castState,floorIndex:targetFloorIndex,
            narrative:addedNarrative,scene:{time:[scene.dateLabel,scene.clockLabel].filter(Boolean).join(' '),location:scene.mainLocationLabel}});
          if (!rows.length) return {status:idleReason,floorIndex:targetFloorIndex};
        }

        // Verify target floor & swipe still match and were not deleted/regenerated/swiped while awaiting Sub-API
        const liveCtx = getContext?.() || {};
        const liveMsg = liveCtx?.chat?.[targetFloorIndex];
        checkTarget();

        // Section 12 MVU-style floor writeback: write <ljworld_cast> with internal objective note directly to floor & swipe tail
        const formatted = formatFloorCastTagBlock(rows, { includeInternalNote: true }) ||
          '<ljworld_cast>\n'+CAST_TAG_INTERNAL_NOTE+'\n</ljworld_cast>';
        const notes = trigger ? [] : [LOCAL_CAST_NOTE];
        const baseline = trigger ? castState : assessment?.floorIndex === targetFloorIndex ? before : null;
        if (baseline) {
          const date = baseline.calendarYear && /^\d{1,2}\/\d{1,2}$/u.test(baseline.dateLabel) ? baseline.calendarYear+'/'+baseline.dateLabel : baseline.dateLabel || '';
          notes.push('[本楼最近实算：'+date+'｜'+(baseline.clockLabel || '')+']');
        }
        const tagBlock = notes.length ? formatted.replace('</ljworld_cast>',notes.join('\n')+'\n</ljworld_cast>') : formatted;
        let updatedSig = floorSig;
        if (writeToFloor && tagBlock) {
          const field = 'mes' in liveMsg || !('content' in liveMsg) ? 'mes' : 'content';
          const original = liveMsg[field], swipes = liveMsg.swipes, previousSwipe = swipes?.[targetSwipeId];
          const previousLength = swipes?.length, extra = liveMsg.extra, previousDisplay = extra?.display_text;
          upsertFloorMessageCastTag(liveMsg, tagBlock, settings);
          const written = liveMsg[field], writtenSwipe = swipes?.[targetSwipeId], writtenDisplay = extra?.display_text;
          const unwrittenTicket = ticket;
          ticket = capturePostReplyFloorTicket(liveCtx, targetFloorIndex, {sequence:serial,timelineKey});
          activeJob.ticket = ticket;
          updatedSig = computeAssistantFloorSignature(liveMsg) || floorSig;
          const receipt = trigger && !deferred ? {status:'updated',trigger,names:updatedNames,merged:acceptedMerge} : null;
          const undoLife = attachFloorLife(liveMsg,rows,updatedSig,receipt,tracker?.timelineKey?.(targetFloorIndex));
          const save = liveCtx.saveChatConditional || liveCtx.saveChat || liveCtx.saveChatDebounced;
          try {
            await save?.call(liveCtx);
          } catch (error) {
            undoLife();
            checkTarget();
            ticket = activeJob.ticket = unwrittenTicket;
            if (currentSwipeIdOf(liveMsg) === targetSwipeId) {
              if (liveMsg[field] === written) liveMsg[field] = original;
              if (extra && extra.display_text === writtenDisplay && typeof previousDisplay === 'string') extra.display_text = previousDisplay;
            }
            if (Array.isArray(swipes) && swipes[targetSwipeId] === writtenSwipe) {
              if (targetSwipeId < previousLength) swipes[targetSwipeId] = previousSwipe;
              else if (swipes.length === targetSwipeId + 1) swipes.length = previousLength;
            }
            throw error;
          }
          checkTarget();
          if (capture) capture.ticket = ticket;
          try { liveCtx.updateMessageBlock?.(targetFloorIndex, liveMsg, { rerenderMessage: true }); } catch {}
        }

        targetSlot.clear();
        await tracker?.recordSubApiFloorCast?.(targetFloorIndex, rows, { chatId, floorSig: updatedSig, isCurrent:() => !targetProblem() });
        checkTarget();
        if (trigger) for (const entry of historical) {
          if (entry.status === 'merged' || entry.status === 'skipped') branchSlot(ctx,entry.floorIndex,entry.swipeId).clear();
        }
        onSwipeStateChange?.();

        const outcome = { status: 'updated', trigger: trigger || 'local', updatedNames,chatId, floorIndex: targetFloorIndex, swipeId: targetSwipeId, floorSig: updatedSig, rows, tagBlock };
        resultTicket = ticket;
        lastResult = outcome;
        return outcome;
      } catch (err) {
        const reason = targetProblem();
        if (reason) {
          onDiagnostic?.({chatId,owner:ticket.owner,code:'stale_ticket',message:reason});
          return {status:abortController.signal.aborted || serial !== jobSerial ? 'aborted' : 'stale_floor',reason};
        }
        if (err?.name === 'AbortError') return {status:'aborted'};
        const errorCode = reasoningErrorCode(err);
        if (errorCode) onDiagnostic?.({chatId,owner:ticket.owner,code:errorCode,message:err.message});
        const fallbackOutcome = {
          status: 'fallback',
          ...(errorCode ? {errorCode} : {}),
          chatId,
          floorIndex: targetFloorIndex,
          error: String(err?.message || err),
        };
        resultTicket = ticket;
        lastResult = fallbackOutcome;
        try { await tracker?.refresh?.({reuseGeneration:true}); } catch {}
        return fallbackOutcome;
      } finally {
        if (activeJob?.serial === serial) {
          activeJob = null;
        }
      }
    });

    activeJob = {serial,ticket,floorIndex:targetFloorIndex,abortController,promise:runPromise,accepted:force || deferred,
      awaitingDecision:!force && settlement !== 'direct'};
    return runPromise;
  }

  async function confirmSwipeFloor(floorIndex, senderOverride = null) {
    const settings = readSettings();
    if (settings.masterEnabled === false || settings.castTrackingEnabled === false || settings.castSourceMode !== 'sub_api') {
      onSwipeStateChange?.();
      return { status: 'disabled' };
    }
    const ctx = getContext?.() || {};
    const msg = ctx?.chat?.[floorIndex];
    if (!visibleAssistant(msg)) return { status: 'no_assistant_floor' };
    const chatId = currentChatKey(ctx);
    const sw = currentSwipeIdOf(msg);
    const slot = branchSlot(ctx,floorIndex,sw);
    if (slot.get()?.status === 'generating' &&
        activeJob?.floorIndex === floorIndex && !floorTicketReason(activeJob.ticket, ctx)) return activeJob.promise;
    const pending = slot.get();
    if (pending?.ticket && floorTicketReason(pending.ticket,ctx)) {
      slot.clear();
      onSwipeStateChange?.();
      return {status:'stale_floor'};
    }
    const attempt = {...pending,status:'generating',chatId,floorIndex,swipeId:sw,row:new WeakRef(msg),owner:captureFloorTicket(ctx,-1).owner};
    slot.set(attempt);
    onSwipeStateChange?.();
    try {
      return await extractForLatestFloor({
        force: true,
        allowBeforeUser: true,
        explicitFloorIndex: floorIndex,
        writeToFloor: true,
        previousText:attempt.previousText,
        requestedTrigger:attempt.trigger,
        senderOverride,
      });
    } finally {
      if (slot.get() === attempt) {
        attempt.status = 'pending';
        onSwipeStateChange?.();
      }
    }
  }

  function onGenerationEnded(meta = {}, {interactive = false} = {}) {
    if (activeJob?.accepted) return activeJob.promise.then(()=>onGenerationEnded(meta,{interactive}));
    if (meta?.stopped || meta?.streamFailed || meta?.dryRun) return Promise.resolve({ status: 'skipped_meta' });
    if (meta?.requestType === 'quiet' || meta?.requestType === 'impersonate') return Promise.resolve({ status: 'skipped_type' });

    const ctx = getContext?.() || {};
    const chatId = currentChatKey(ctx);
    const target = meta.replyTarget;
    const floorIndex = target?.floorIndex;
    const msg = ctx.chat?.[floorIndex];
    if (target?.ticket) {
      const reason = floorTicketReason(target.ticket,ctx);
      if (reason) {
        onDiagnostic?.({chatId:target.ticket.chatId,owner:target.ticket.owner,code:'stale_ticket',message:reason});
        return Promise.resolve({status:'no_landed_reply',reason});
      }
    }
    if (!Number.isInteger(floorIndex) || !visibleAssistant(msg) || chatId !== target.chatId ||
        currentSwipeIdOf(msg) !== target.swipeId || !samePostReplyText(target.text,floorContent(msg)) ||
        !castNarrative(semanticFloorText(target.text,readSettings()))) return Promise.resolve({ status:'no_landed_reply' });
    const previousText = meta.requestType === 'continue' ? target.previousText : undefined;
    if (meta.requestType === 'continue') {
      if (previousText == null) return Promise.resolve({status:'no_landed_reply'});
      const settings = readSettings();
      const previous = castNarrative(semanticFloorText(previousText,settings)), current = castNarrative(semanticFloorText(target.text,settings));
      if (!current.startsWith(previous) || !current.slice(previous.length).trim()) return Promise.resolve({status:'no_landed_reply'});
    }
    let branches = worldByMessage.get(msg);
    if (!branches) { branches = new Map(); worldByMessage.set(msg,branches); }
    const stored = branches.get(target.swipeId);
    const prior = stored && !floorTicketReason(stored.ticket,ctx) ? stored.worldContext : null;
    const materials = meta.worldContext || prior;
    const worldInfoTrigger = meta.worldContext?.worldInfoTrigger ?? meta.requestType ?? 'normal';
    branches.set(target.swipeId,{ticket:capturePostReplyFloorTicket(ctx,floorIndex,{timelineKey}),
      worldContext:{...materials,worldInfoTrigger}});

    const isSwipe = meta.requestType === 'swipe' || meta.requestType === 'regenerate';
    const settlement = interactive ? (readSettings().castOffstageSettlement || 'confirm') : isSwipe ? 'confirm' : 'direct';
    return extractForLatestFloor({explicitFloorIndex:floorIndex,previousText,settlement,requireAnchorsForInitial:interactive});
  }

  return {
    extractForLatestFloor,
    confirmSwipeFloor,
    getSwipeConfirmState,
    getSwipeConfirmView,
    markPendingSwipesSkippedOnNextSend,
    onNextUserSend,
    cancelForGeneration,
    onGenerationEnded,
    cancelActive,
    cancelIfTargetChanged,
    isBusy: () => Boolean(activeJob),
    getLastResult: () => resultTicket && floorTicketReason(resultTicket,getContext?.() || {}) ? null : lastResult,
    destroy: () => {
      cancelActive();
      pendingByRow = new WeakMap();
    },
  };
}

// ============================================================================
// Part 2: Experimental Pre-Send Fast Semantic Mode
// ============================================================================

function applySceneCalibration(view,record,latencyMs,cached = false) {
  const {semanticLines,sceneHint,preSendPace,castInteractions,...facts} = record;
  const applied = Boolean(semanticLines.length || sceneHint.eventIds?.length || sceneHint.environmentIds?.length || facts.peerQuotaScene);
  const status = applied ? 'applied' : 'no_change';
  return {...facts,status,latencyMs,...(cached ? {cached:true} : {}),...(preSendPace ? {preSendPace} : {}),
    ...(castInteractions ? {castInteractions} : {}),...view(semanticLines,sceneHint),diagnostics:{...facts,applied,status:cached ? 'cached_'+status : status,latencyMs}};
}

export function createPreSendFastSemanticController({
  timelineKey,
  document: doc = globalThis.document,
  getContext,
  getStore,
  getEngine,
  getCatalog,
  getBoard,
  getPrepareRequest,
  readMapAppend,
  tracker,
  fetcher = globalThis.fetch,
  customSender = null,
  onDiagnostic = null,
} = {}) {
  let barEl = null;
  let activeRun = null;
  let lastRunDiagnostics = null;
  // LJ59-SEMANTIC-SEND: only confirmed user input can open the network path.
  let runSerial = 0;
  const sameSentenceCache = new Map();
  let cacheWorld;
  function rememberSentence(key, result) {
    sameSentenceCache.delete(key);
    sameSentenceCache.set(key, result);
    if (sameSentenceCache.size > 32) sameSentenceCache.delete(sameSentenceCache.keys().next().value);
  }

  function resolveTheme() {
    const saved = getStore?.()?.read?.() || {};
    const pref = readThemePreference(saved);
    const dark = globalThis.window?.matchMedia?.('(prefers-color-scheme: dark)')?.matches;
    return pref === 'night' || (pref === 'auto' && dark) ? 'night' : 'day';
  }

  function ensureStatusBar() {
    if (!doc?.body) return null;
    if (!barEl) {
      barEl = doc.createElement('div');
      barEl.id = 'living-japan-fast-semantic-bar';
      barEl.className = 'lj-fast-semantic-bar';
      barEl.setAttribute('role', 'status');
      barEl.setAttribute('aria-live', 'polite');
      barEl.hidden = true;
      barEl.innerHTML =
        '<span class="lj-fast-semantic-lead">' +
          '<span class="lj-fast-semantic-dot" aria-hidden="true"></span>' +
          '<span class="lj-fast-semantic-text">正在辅助识别模糊时间与地点…</span>' +
        '</span>' +
        '<button type="button" class="lj-fast-semantic-skip" data-fast-semantic-skip>[跳过直接发]</button>';
      barEl.addEventListener('click', event => {
        if (event.target?.closest?.('[data-fast-semantic-skip]')) {
          event.preventDefault();
          event.stopPropagation();
          skipCurrent();
        }
      });
    }
    barEl.dataset.theme = resolveTheme();
    const mobileBar = doc.getElementById('living-japan-mobile-cast-bar');
    const sendForm = doc.getElementById('send_form');
    const sendTa = doc.getElementById('send_textarea');
    const anchorTarget = (mobileBar && !mobileBar.hidden && mobileBar.parentElement)
      ? mobileBar
      : (sendForm?.parentElement ? sendForm : (sendTa?.parentElement ? sendTa : null));

    if (anchorTarget?.parentElement) {
      if (barEl.parentElement !== anchorTarget.parentElement || barEl.nextElementSibling !== anchorTarget) {
        anchorTarget.parentElement.insertBefore(barEl, anchorTarget);
      }
    } else if (!barEl.parentElement) {
      doc.body.appendChild(barEl);
    }
    return barEl;
  }

  function showStatusBar() {
    const el = ensureStatusBar();
    if (el) el.hidden = false;
  }

  function hideStatusBar() {
    if (barEl) barEl.hidden = true;
  }

  function skipCurrent(status = 'skipped', reason = '') {
    if (!activeRun) return false;
    const run = activeRun;
    activeRun = null;
    hideStatusBar();
    if (run.timer) clearTimeout(run.timer);
    try { run.abortController.abort(new DOMException('Fast semantic skipped', 'AbortError')); } catch {}
    run.settle(reason ? {status,reason} : {status});
    return true;
  }

  function findTargetUserIndex(chat, requestType = 'normal') {
    if (!Array.isArray(chat) || !chat.length) return -1;
    const retry = ['regenerate', 'swipe', 'continue'].includes(requestType);
    for (let idx = chat.length - 1; idx >= 0; idx--) {
      const floor = readStoryFloor(chat[idx]);
      if (!floor) continue;
      if (floor.role === 'user') return idx;
      if (!retry) return -1;
    }
    return -1;
  }

  async function runPreSend({
    chat = [],
    requestType = 'normal',
    userMessageConfirmed = false,
    settings: suppliedSettings = null,
    engine: suppliedEngine = null,
    originalInput = null,
    progressionInput: rawProgressionInput = '',
    timeoutMsOverride = null,
    senderOverride = null,
  } = {}) {
    const engine = suppliedEngine || getEngine?.();
    const storeData = getStore?.()?.read?.() || {};
    const settings = suppliedSettings || (engine?.normalizeSettings ? engine.normalizeSettings(storeData.livingJapanSettings) : (storeData.livingJapanSettings || {}));

    if (settings.masterEnabled === false || normalizedPreSendMode(settings) === 'off') {
      return { status: 'disabled' };
    }
    const retry = ['swipe', 'regenerate', 'continue'].includes(requestType);
    if (!retry && (requestType !== 'normal' || !userMessageConfirmed)) {
      return { status: 'skipped_type' };
    }

    if (activeRun) skipCurrent('superseded');
    const sequence = ++runSerial;
    const userIdx = findTargetUserIndex(chat, requestType);
    if (userIdx < 0) return { status: 'no_user_turn' };
    if (!hasEstablishedTimeLoc(chat, userIdx, settings)) {
      const status = 'awaiting_first_time_loc';
      lastRunDiagnostics = {applied:false,status,latencyMs:0};
      return {status,latencyMs:0,diagnostics:lastRunDiagnostics};
    }

    const rawMsg = chat[userIdx];
    const originalUserText = floorText(floorContent(rawMsg));
    const snapshot = String(originalInput ?? originalUserText);
    const {playerText:semanticUserText,progress:progressionInput,visibleFloor,visibleSnapshot,excluded} =
      semanticPlayerInput(originalUserText,snapshot,rawProgressionInput,settings);
    const picks = readMapAppend?.(chat,userIdx,visibleFloor) || [];
    const {comments,mapPlaceId} = explicitSceneDirections(visibleFloor,visibleSnapshot,picks);
    const hasExplicitGeoComment = comments.length > 0;
    const visibleWithoutGeo = maskGeoComments(semanticUserText).trim();
    const userText = [visibleWithoutGeo,progressionInput].filter(Boolean).join('\n');
    const mapDestination = comments.length ? trafficChannelText(comments.at(-1),'EV').replace(/。$/u,'').trim() : '';
    const explicitMaterialText = [userText,mapDestination].filter(Boolean).join('\n');
    let sceneRows, scope;
    let realm,realmState,realmEntries,confirmedDate;
    function backgroundRows() {
      return sceneRows ||= managedSceneChat(chat,userIdx,settings,requestType);
    }
    function view(lines = [],scene = {}) {
      if (confirmedDate && !lines.some(line=>line.startsWith('Time：') && realmDateCandidates(line,realm,false,true).length)) {
        const time=lines.findIndex(line=>line.startsWith('Time：'));
        lines=[...lines];
        if (time>=0) lines[time]='Time：'+confirmedDate+' '+lines[time].slice(5);
        else lines.unshift('Time：'+confirmedDate);
      }
      const mes = [...lines,...comments].join('\n');
      const current = {role:'user',mes,ljPreSendScene:realm ? {...scene,realm} : scene,
        ljExplicitMaterialInput:{text:explicitMaterialText,placeIds:scope?.explicitPlaceIds || (mapPlaceId ? [mapPlaceId] : [])}};
      const augmentedChat = backgroundRows().slice();
      augmentedChat[userIdx] = current;
      return {augmentedChat,...(mapPlaceId ? {mapPlaceId} : {})};
    }
    if ((!semanticUserText.trim() && !progressionInput.trim()) || semanticUserText.trimStart().startsWith('/')) {
      return {status:'passthrough_empty',...view()};
    }
    const data = engine?.data || {};
    const ctx = getContext?.() || {};
    const state = tracker?.getState?.() || {};
    const castState = state.chatId && state.chatId !== currentChatKey(ctx) ? {} : state;
    let catalog, floors;
    function readScope(seeds,mapPlace) {
      return semanticMaterialFocus(data,{mapPlaceId,mapDestination,playerText:userText,lastLocation:floors?.lastLocation,castState,catalog,seeds,mapPlace});
    }
    function timeEntries() {
      const localChat = chat.slice(0,userIdx).concat({role:'user',mes:userText});
      return engine?.collectChannelEntries?.(localChat,'TN',settings.historyDepth ?? 4,'normal',
        {...settings,currentUserBoundary:{},skipUserLocationInput:false}) || [];
    }
    const hasRealms = hasWorldCalendar(data);
    const detachedChat = ctx.chat?.[userIdx] ? undefined : chat;
    const ticket = capturePreSendFloorTicket(ctx,userIdx,{chat:detachedChat,sequence,timelineKey});
    const targetProblem = () => floorTicketReason(ticket,getContext?.() || {},{chat:detachedChat,sequence:runSerial});

    function prepareRequest() {
      const freeCalendar = usesStageSemanticCalendar(engine?.data,realm);
      if (!retry && !freeCalendar && settings.preSendSemanticTrigger !== 'always' &&
          !semanticCue(visibleWithoutGeo, {explicitPlace:hasExplicitGeoComment}) &&
          !semanticCue(progressionInput, {explicitPlace:hasExplicitGeoComment})) {
        const status = hasExplicitGeoComment ? 'passthrough_explicit_comment' : 'no_trigger';
        lastRunDiagnostics = {applied:false,status,latencyMs:0};
        return {response:{status,...view(),diagnostics:lastRunDiagnostics}};
      }

      let slotResolved;
      try { slotResolved = resolveSubApiSlotConfig(settings, 'fuzzyTimePlace', ctx); }
      catch (err) {
        const error = String(err?.message || err);
        lastRunDiagnostics = { applied: false, status: 'error', latencyMs: 0, error };
        return {response:{status:'error',error,...view(),diagnostics:lastRunDiagnostics}};
      }
      if (cacheWorld !== engine?.data?.materialLibrary) {
        sameSentenceCache.clear();
        cacheWorld = engine?.data?.materialLibrary;
      }
      floors = semanticFloorContext({settings,chat,userIdx,freeCalendar,realmEntries});
      scope ||= readScope();
      if (confirmedDate) floors.realmDate=confirmedDate;
      const sliceMode = sliceModeOf(settings);
      const sceneChoices = peerSceneChoices(settings);
      const sceneMenuKey = JSON.stringify(sceneChoices);
      const cacheKey = JSON.stringify([ticket.chatId,ticket.owner, userIdx, slotResolved.binding, semanticUserText, comments, mapPlaceId,
        settings.currentUserBoundary, excluded, sliceMode, freeCalendar, data.boardId,realm,scope.regionIds || scope.region,floors,castState.mainPlace?.id,castState.fullStageLabel,castState.mainLocationLabel,
        settings.adultPlacesMode,settings.layers,settings.groups,settings.packages]);
      if (retry) {
        const c = sameSentenceCache.get(cacheKey);
        const changedYear = c && Object.hasOwn(c.record.sceneHint,'dateYear') && calibrateSemanticClock(c.record.resolvedTime,
          {chat,userIdx,input:c.input,settings,freeCalendar,realmAnchor:realm ? realmState?.date || {} : undefined,paceSignal:c.record.preSendPace?.paceSignal}).dateYear !== c.record.sceneHint.dateYear;
        if (!c || changedYear || (progressionInput && progressionInput !== c.progressionInput)) {
          lastRunDiagnostics = { applied: false, status: 'cache_miss', latencyMs: 0 };
          return {response:{status:'cache_miss',...view(),diagnostics:lastRunDiagnostics}};
        }
        rememberSentence(cacheKey, c);
        let record = c.record;
        if (record.peerQuotaScene && c.sceneMenuKey !== sceneMenuKey) {
          record = {...record};
          delete record.peerQuotaScene;
        }
        const cachedHit = applySceneCalibration(view,record,0,true);
        lastRunDiagnostics = cachedHit.diagnostics;
        return {response:cachedHit};
      }

      sameSentenceCache.delete(cacheKey);
      return {freeCalendar,slotResolved,cacheKey,sliceMode,sceneChoices,sceneMenuKey};
    }

    // 普通公历的无触发与重试直接返回，不启动状态栏或计时器。
    let prepared = hasRealms ? null : prepareRequest();
    if (prepared?.response) return prepared.response;

    const startedAt = Date.now();
    const timeoutSec = normalizeFastSemanticTimeoutSec(settings.preSendFastSemanticTimeoutSec);
    const timeoutMs = Number.isFinite(Number(timeoutMsOverride)) && Number(timeoutMsOverride) > 0
      ? Number(timeoutMsOverride)
      : timeoutSec * 1000;

    const abortController = new AbortController();
    let settleRace;
    const racePromise = new Promise(resolve => { settleRace = resolve; });

    const timer = setTimeout(() => {
      if (activeRun?.abortController === abortController) {
        activeRun = null;
        hideStatusBar();
      }
      try { abortController.abort(new DOMException('Fast semantic timeout', 'TimeoutError')); } catch {}
      settleRace({ status: 'timeout' });
    }, timeoutMs);

    activeRun = {
      targetProblem,
      abortController,
      timer,
      settle: settleRace,
    };
    let attemptedRequest = false;
    const taskPromise = (async () => {
      try {
        let placeSeeds;
        if (hasRealms) {
          floors = semanticFloorContext({settings,chat,userIdx});
          catalog = getCatalog?.() || null;
          scope = readScope();
          const currentPlaceKnown = mapPlaceId ? scope.focus?.id===mapPlaceId : scope.explicitPlaceIds.includes(scope.focus?.id);
          if (catalog && !currentPlaceKnown) {
            const selected = mapPlaceId && catalog.resolve ? await Promise.resolve(catalog.resolve(mapPlaceId)).catch(()=>null) : null;
            if (selected) scope = readScope(undefined,selected);
            else {
              placeSeeds = await findSemanticPlaceSeeds({userText:explicitMaterialText,lastLocation:floors.lastLocation,catalog,engine,settings});
              scope = readScope(placeSeeds);
            }
            if (abortController.signal.aborted || targetProblem()) return {status:'aborted'};
          }
          const resolved=engine.resolveRealmScene(timeEntries(),scope.focus || mapPlaceId);
          realm=resolved.realm;
          realmEntries=resolved.entries;
          if (realm?.calendarSpec || realm?.calendarBase==='gregorian') {
            const confirmed=realmEntries.filter(entry=>entry.source!=='current_user');
            realmState=engine.resolveTimeStateDetailed(confirmed,realm).state;
            confirmedDate=confirmedRealmDate(realmState.date,realm);
          }
        }
        if (!prepared) {
          prepared = prepareRequest();
          if (prepared.response) return prepared.response;
        }
        const {freeCalendar,slotResolved,cacheKey,sliceMode,sceneChoices,sceneMenuKey} = prepared;
        showStatusBar();
        if (catalog === undefined) catalog = getCatalog?.() || null;
        const cast = semanticCastFacts({settings,state:castState,input:userText,recent:floors.texts});
        const [setting,local] = await Promise.all([
          readSemanticWorldSetting(storeData,getBoard?.(),ctx),
          freeCalendar ? [] : buildLocalSemanticCandidates({userText:explicitMaterialText,lastLocation:floors.lastLocation,castState,catalog,engine,settings,
            seeds:placeSeeds,onSeeds:seeds=>{ if (!hasRealms) scope=readScope(seeds); }}),
        ]);
        const focusRegion = scope.region;
        let storyState;
        if (settings.adultPlacesMode === 'night_open') {
          const entries = realmEntries || timeEntries();
          storyState = engine?.plannedStoryTime?.(entries,realm)?.anchor?.state ||
            engine?.resolveTimeStateDetailed?.(entries,realm)?.state;
        }
        const world = buildSemanticWorldTrees(data,settings,realm,focusRegion,{
          storyState,explicitText:explicitMaterialText,explicitPlaceIds:scope.explicitPlaceIds,regionIds:scope.regionIds});
        const spaceRows = [...world.spaceRows,...local].filter(row => !catalog?.isPlaceHidden?.(row.placeId));
        const space = foldSemanticTree(spaceRows);
        const candidates = spaceRows.concat(cast.places.map(place => ({
          segments:splitHierarchySegments(place.path),placeId:place.entity?.id,storyName:place.storyName,
        })));
        if (abortController.signal.aborted || targetProblem()) return {status:'aborted'};

        const messages = buildPreSendMessages({settings,freeCalendar,realm,originalInput:semanticUserText,progressionInput,
            castState,floors,castNotes:cast.text,sceneChoices,world:{...world,setting,space}});
        attemptedRequest = true;
        const apiRes = await sendSubApiRequest({context:getContext,config:slotResolved.config,apiKey:slotResolved.apiKey,messages,
          requireEndMarker: true,
          fetcher,
          customSender: senderOverride || customSender,
          signal: abortController.signal,
        });

        if (abortController.signal.aborted || targetProblem()) return {status:'aborted'};

        const parsed = parseFastSemanticReply(apiRes.text,sceneChoices);
        if (!parsed.ok) {
          return { status: 'invalid_format', reason: parsed.reason };
        }

        const {time:resolvedTime,...dateHint} = calibrateSemanticClock(parsed.resolvedTime,{chat,userIdx,input:userText,settings,freeCalendar,
          realmAnchor:realm ? realmState?.date || {} : undefined,paceSignal:parsed.paceSignal});
        const customWeather=structuredWeather(parsed.resolvedWeather,realm?.calendarSpec);
        const resolvedWeather = customWeather ? parsed.resolvedWeather : calibrateSemanticWeather(parsed.resolvedWeather,userText,engine?.parseWeatherState);
        const hit = hasExplicitGeoComment ? null : await selectSemanticPlace(parsed.placePath,candidates,{
          catalog,engine,settings,userText:visibleWithoutGeo,prepareRequest:getPrepareRequest?.() || catalog?.prepare?.prepareRequest,
          history:backgroundRows().slice(0,userIdx),sceneTime:resolvedTime,sceneWeather:resolvedWeather,
        });
        const resolvedPlaceId = hit?.id || '';
        const resolvedPlacePath = hit?.path || '';

        if (abortController.signal.aborted || targetProblem()) return {status:'aborted'};
        const semanticLines = [];
        if (resolvedTime) semanticLines.push(`Time：${resolvedTime}`);
        if (resolvedWeather) semanticLines.push(`Weather：${resolvedWeather}`);
        if (resolvedPlacePath) semanticLines.push(`Location：${resolvedPlacePath}`);

        const events = selectedSemanticSubjects(parsed.eventName,world.eventIdsByTitle);
        const environments = selectedSemanticSubjects(parsed.environmentName,world.environmentIdsByTitle);
        const keepWeather = parsed.hasWeatherDecision && !customWeather && (!resolvedWeather ||
          (engine?.parseWeatherState && !engine.parseWeatherState(resolvedWeather,true)));
        const sceneHint = {...dateHint,...(keepWeather ? {keepWeather:true} :
          resolvedWeather ? {weather:resolvedWeather} : {}),
          ...(events.ids.length ? {eventIds:events.ids} : {}),
          ...(environments.ids.length ? {environmentIds:environments.ids} : {}),
          ...(focusRegion && (events.ids.length || environments.ids.length) ? {materialRegionId:focusRegion,
            ...(scope.regionIds && {materialRegionIds:scope.regionIds})} : {})};
        const record = {semanticLines,sceneHint,resolvedPlaceId,resolvedPlacePath,resolvedTime,
          resolvedWeather,candidateCount:candidates.length,
          ...(parsed.peerQuotaScene ? {peerQuotaScene:parsed.peerQuotaScene} : {}),
          ...(hit?.parentFallback ? {parentFallback:true,verifiedParentPath:hit.verifiedParentPath} : {}),
          ...(events.ids.length ? {resolvedEvent:events.names.join('、')} : {}),
          ...(environments.ids.length ? {resolvedEnvironment:environments.names.join('、')} : {}),
          ...(settings.castSourceMode === 'sub_api' && settings.castTrackingEnabled !== false && parsed.castInteractions ? {castInteractions:parsed.castInteractions} : {}),
          ...(parsed.paceSignal ? {preSendPace:{paceSignal:parsed.paceSignal,sliceMode}} : {})};
        rememberSentence(cacheKey,{record,input:userText,progressionInput,sceneMenuKey});
        return applySceneCalibration(view,record,Math.max(1,Date.now()-startedAt));
      } catch (err) {
        if (err?.name === 'TimeoutError') return { status: 'timeout' };
        if (err?.name === 'AbortError') return { status: 'aborted' };
        const errorCode = reasoningErrorCode(err);
        return {status:'error',error:String(err?.message || err),...(errorCode ? {errorCode} : {})};
      }
    })();

    try {
      let outcome = await Promise.race([racePromise, taskPromise]);
      const reason = outcome.reason && outcome.status === 'stale_floor' ? outcome.reason : targetProblem();
      if (reason) {
        onDiagnostic?.({chatId:ticket.chatId,owner:ticket.owner,code:'stale_ticket',message:reason});
        outcome = {status:outcome.status === 'superseded' ? 'superseded' : 'stale_floor',reason};
      } else if (outcome.errorCode) {
        onDiagnostic?.({chatId:ticket.chatId,owner:ticket.owner,code:outcome.errorCode,message:outcome.error});
      }
      const latencyMs = Math.max(1, Date.now() - startedAt);
      const finalOutcome = outcome?.diagnostics
        ? outcome
        : {
            ...outcome,
            latencyMs,
            diagnostics: {
              applied: false,
              status: outcome?.status || 'passthrough',
              latencyMs,
              ...(outcome?.error ? {error:outcome.error,errorCode:outcome.errorCode} : {}),
              ...(reason ? {reason} : {}),
            },
          };
      if (!attemptedRequest && ['error','timeout'].includes(outcome.status)) Object.assign(finalOutcome,view());
      if (!reason && mapPlaceId) finalOutcome.mapPlaceId = mapPlaceId;
      if (!reason && outcome?.status !== 'superseded') lastRunDiagnostics = finalOutcome.diagnostics;
      return finalOutcome;
    } finally {
      clearTimeout(timer);
      if (activeRun?.abortController === abortController) {
        activeRun = null;
        hideStatusBar();
      } else if (!activeRun) {
        hideStatusBar();
      }
    }
  }

  function destroy() {
    skipCurrent('destroyed');
    sameSentenceCache.clear();
    cacheWorld = undefined;
    barEl?.remove();
    barEl = null;
  }

  return {
    runPreSend,
    skipCurrent: () => skipCurrent('skipped'),
    cancelIfTargetChanged() {
      const reason = activeRun?.targetProblem();
      if (reason) skipCurrent('stale_floor',reason);
    },
    isRunning: () => Boolean(activeRun),
    getStatusBar: () => barEl,
    getLastDiagnostics: () => lastRunDiagnostics,
    destroy,
  };
}
