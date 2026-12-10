import {captureFloorTicket, capturePreSendFloorTicket, currentChatKey, floorTicketReason} from './sub-api-floor-ticket.js';
import { buildPreSendMessages, hasEstablishedTimeLoc, managedSceneChat, semanticCue, semanticFloorContext } from './pre-send-semantic.js';
import { normalizedPreSendMode } from './work-calendar.js';
import { explicitSceneDirections, maskGeoComments } from './traffic-comment.js';
import { maskTimeLocChapters } from './structured-scene-fields.js';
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

import { buildLocalSemanticCandidates, selectSemanticPlace } from './pre-send-local-places.js';
import { buildSemanticWorldTrees, usesStageSemanticCalendar } from './pre-send-world-trees.js';
import { sliceModeOf } from './cast-story-period.js';
import { calibrateSemanticClock, calibrateSemanticWeather } from './pre-send-scene-facts.js';
import { foldSemanticTree } from './semantic-place-tree.js';
import { semanticCastFacts } from './pre-send-cast-facts.js';
import { readSemanticWorldSetting } from './semantic-world-setting.js';
import { splitHierarchySegments } from './cast-place-path.js';
import { educationAndWorkAnchors, isContainerCardName, readActiveCastCharacters } from './cast-character-reader.js';
import { assistantStoryText, floorContent, readStoryFloor } from './chat-story-floor.js';
import { castNarrative, hasCastEventWords, lastCastAssessment, LOCAL_CAST_NOTE, offstageTrigger, visibleAssistant } from './cast-offstage-schedule.js';
import { postReplyMaterials, verifyPostReplyPositions } from './cast-post-reply-material.js';
import { buildTaskMessages } from './sub-api-preset-frame.js';
import { stripStandaloneCastTags } from './cast-prompt-rule.js';
import {
  computeAssistantFloorSignature,
  extractCastBlocks,
  formatFloorCastTagBlock,
  parseCastLines,
  parseLatestCastFromText,
  upsertFloorMessageCastTag,
} from './cast-tag-parser.js';
import { foldSmartKey } from './smart-name-folding.js';
import { resolveSubApiSlotConfig, sendSubApiRequest, stripReasoningBlocks } from './sub-api-client.js';
import { readThemePreference } from './ui-preferences.js';

export const DEFAULT_FAST_SEMANTIC_TIMEOUT_SEC = 6;

export function normalizeFastSemanticTimeoutSec(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_FAST_SEMANTIC_TIMEOUT_SEC;
  return Math.min(20, Math.max(2, Math.round(num)));
}

const RULE_BLOCK_RE = /<ljworld_cast_rule\b[^>]*>[\s\S]*?<\/ljworld_cast_rule>/giu;

function cleanMessageExcerpt(rawText, maxChars = 900) {
  let text = stripReasoningBlocks(String(rawText ?? ''));
  text = text.replace(RULE_BLOCK_RE, '');
  text = stripStandaloneCastTags(text);
  text = text.replace(/\s*\n\s*/gu, '\n').trim();
  if (text.length <= maxChars) return text;
  const head = Math.floor(maxChars * 0.45);
  const tail = maxChars - head - 5;
  return `${text.slice(0, head)} … ${text.slice(-tail)}`;
}

function isNoneValue(raw) {
  const s = String(raw ?? '').trim().replace(/^[`"'「『【\[]|[`"'」』】\]]$/gu, '').trim();
  return !s || /^(?:无|無|none|null|n\/a|未变|不变|不适用|无需折算|-|—)$/iu.test(s);
}

function reasoningErrorCode(error) {
  return ['reasoning_exhausted','reasoning_only'].includes(error?.code) ? error.code : '';
}

export function parseSubApiCastReply(rawText) {
  const cleaned = stripReasoningBlocks(String(rawText ?? ''));
  if (!cleaned) {
    throw new Error('副接口返回了空内容');
  }
  const hasClosingTag = /<\/ljworld_cast\s*>/iu.test(cleaned);
  const hasEndMarker = /===\s*END\s*===/iu.test(cleaned);
  if (!hasClosingTag && !hasEndMarker) {
    throw new Error('副接口角色定位回复未完整收尾');
  }
  let rows = parseLatestCastFromText(cleaned);
  if (!rows.length && hasEndMarker) {
    const strippedBody = cleaned
      .replace(/===\s*(?:CAST|LJWORLD_CAST)\s*===/giu, '')
      .replace(/===\s*END\s*===[\s\S]*$/iu, '')
      .trim();
    rows = parseCastLines(strippedBody);
  }
  if (!rows.length) {
    throw new Error('副接口未提取出有效的角色位置记录');
  }
  return rows.slice(0, 8);
}

export function parseFastSemanticReply(rawText) {
  const cleaned = stripReasoningBlocks(String(rawText ?? ''));
  if (!cleaned) {
    return { ok: false, reason: 'empty', placePath: '', resolvedTime: '', resolvedWeather: '' };
  }
  if (!/===\s*END\s*===/iu.test(cleaned)) {
    return { ok: false, reason: 'missing_end', placePath: '', resolvedTime: '', resolvedWeather: '' };
  }
  const blockMatch = /===\s*FAST_SEMANTIC\s*===([\s\S]*?)===\s*END\s*===/iu.exec(cleaned);
  const body = blockMatch ? blockMatch[1] : cleaned.split(/===\s*END\s*===/iu)[0];

  const result = {ok:true,reason:'ok',placePath:'',resolvedTime:'',resolvedWeather:'',eventName:'',paceSignal:'',hasWeatherDecision:false};
  let hasRecognizedField = false;
  const legacySpan = {'无大跳':'slow','跨时段':'slice_shift','跨日':'day_jump'};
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
    } else if (/^(活动|特殊活动名|特殊活动|活动名)$/u.test(key)) result.eventName = value;
    else if (/^(跨度|跨度信号|时间跨度信号|时间跨度|(?:pace|span)_?signal)$/iu.test(key)) {
      result.paceSignal = /^(slow|slice_shift|day_jump|long_jump)$/u.test(value) ? value : (Object.hasOwn(legacySpan,value) ? legacySpan[value] : '');
      if (!result.paceSignal) continue;
    } else continue;
    hasRecognizedField = true;
  }
  return hasRecognizedField ? result : {...result,ok:false,reason:'no_valid_fields'};
}

function buildCastExtractionMessages({
  settings,
  replyText,
  extraSlots,
  castState = {},
  cardInfo = {},
  previousRows = [],
}) {
  const stageParts = [];
  if (castState.timeWeatherSummary) stageParts.push(`时间与天气：${castState.timeWeatherSummary}`);
  else if (castState.clockLabel) stageParts.push(`时间：${castState.clockLabel}`);
  for (const value of [castState.dateLabel,castState.weekdayLabel,castState.weatherLabel]) {
    if (value && !stageParts.some(part => part.includes(value))) stageParts.push(value);
  }
  if (castState.hasMainStage) {
    const mainPath = castState.mainAreaLabel && !String(castState.mainLocationLabel || '').startsWith(castState.mainAreaLabel)
      ? `${castState.mainAreaLabel}·${castState.mainLocationLabel}`
      : castState.mainLocationLabel;
    stageParts.push(`当前主场景（<time_loc>）：${mainPath}`);
  } else {
    stageParts.push('当前主场景：尚未锁定具体地点');
  }

  const charLines = [];
  const seenCharKeys = new Set();
  const registerCharHint = (name, detail) => {
    const clean = String(name || '').trim();
    if (!clean || isContainerCardName(clean)) return;
    const k = foldSmartKey(clean, { compactSpaces: true }) || clean;
    if (seenCharKeys.has(k)) return;
    seenCharKeys.add(k);
    charLines.push(detail ? `- ${clean}：${detail}` : `- ${clean}`);
  };

  for (const ac of cardInfo.anchoredCharacters || []) {
    const anchorBits = [];
    if (ac.isPlayerPersona) anchorBits.push('【玩家主控角色：仅按正文已写实况记录，严禁替其编造场外行动】');
    const fmtSlotHint = (lbl, sl) => {
      if (!sl?.path) return '';
      const meta = [sl.storyName ? `故事称呼:${sl.storyName}` : '', sl.note || ''].filter(Boolean).join('·');
      return `${lbl}=${sl.path}${meta ? `（${meta}）` : ''}`;
    };
    const {school,work} = educationAndWorkAnchors(ac);
    anchorBits.push(...[fmtSlotHint('住处',ac.home),fmtSlotHint('学校',school),fmtSlotHint('工作',work)].filter(Boolean));
    if (ac.hangouts?.length) {
      anchorBits.push(`常去=${ac.hangouts.map(h => {
        const meta = [h.storyName ? `故事称呼:${h.storyName}` : '', h.note || ''].filter(Boolean).join('·');
        return `${h.path}${meta ? `（${meta}）` : ''}`;
      }).join('；')}`);
    }
    registerCharHint(ac.name, anchorBits.join(' ｜ '));
  }

  for (const card of cardInfo.playableCards || []) {
    const brief = cleanMessageExcerpt(card.description || card.personality || card.scenario || '', 160).replace(/\n+/gu, ' ');
    registerCharHint(card.name, brief);
  }

  if (cardInfo.persona?.hasContent) {
    const pBrief = cleanMessageExcerpt(cardInfo.persona.description || '', 120).replace(/\n+/gu, ' ');
    registerCharHint(cardInfo.persona.name, `玩家登场人设${pBrief ? `（${pBrief}）` : ''}`);
  }

  for (const ch of castState.characters || []) {
    if (ch?.isManual && ch.name) {
      registerCharHint(ch.name, '手动关注登场角色');
    }
  }

  const prevLines = (previousRows || []).map(r => {
    const loc = r.isPresent ? '在场' : r.isUnknown ? '位置未明' : (r.rawPlace || r.rawPath || r.placePath || r.shortLabel || '位置未明');
    return `- ${r.name} | ${loc}${r.status ? ` | ${r.status}` : ''}`;
  });

  return buildTaskMessages({
    settings, taskKey:'castExtract',
    slots:{
      ...extraSlots,
      scene_context:stageParts.join('\n'),
      character_profiles:[charLines.join('\n'),prevLines.length && '【上一轮已知角色位置基线】\n'+prevLines.join('\n'),
        extraSlots.character_profiles].filter(Boolean).join('\n\n'),
      reply_text:replyText,
    },
    command:'根据本轮落地正文和已知资料，结算各角色当下的位置与行动，输出角色定位尾签。',
    latestQuestion: '',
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
  refreshBeforeExtract = () => tracker?.refresh?.(),
} = {}) {
  let activeJob = null;
  let jobSerial = 0;
  let lastResult = null;
  // LJ58-SWIPE-OWNER: a confirmation belongs to one chat, floor, branch and attempt.
  const pendingSwipeMap = new Map();
  const worldByMessage = new WeakMap();

  function readSettings() {
    const engine = getEngine?.();
    const raw = getStore?.()?.read?.()?.livingJapanSettings || {};
    return engine?.normalizeSettings ? engine.normalizeSettings(raw) : raw;
  }

  function swipeKey(ctx, floorIndex, swipeId = 0) {
    const sw = Number.isInteger(Number(swipeId)) && Number(swipeId) >= 0 ? Number(swipeId) : 0;
    const {chatId,owner} = captureFloorTicket(ctx,-1);
    return JSON.stringify([chatId,owner,floorIndex,sw]);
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
    const mesText = assistantStoryText(floorContent(msg));
    if (extractCastBlocks(mesText).length > 0 && parseLatestCastFromText(mesText).length > 0) {
      return 'none';
    }
    const sw = swipeId !== undefined ? swipeId : currentSwipeIdOf(msg);
    const pending = pendingSwipeMap.get(swipeKey(ctx, floorIndex, sw));
    return pending?.row.deref() === msg ? pending.status : 'none';
  }

  function markPendingSwipesSkippedOnNextSend() {
    const {chatId,owner} = captureFloorTicket(getContext?.() || {},-1);
    let changed = false;
    for (const entry of pendingSwipeMap.values()) {
      if (entry.chatId === chatId && entry.owner === owner && entry.status === 'pending') {
        entry.status = 'skipped';
        changed = true;
      }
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

  function cancelIfTargetChanged() {
    if (!activeJob) return;
    const ctx = getContext?.() || {};
    if (floorTicketReason(activeJob.ticket, ctx)) cancelActive();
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
      return i;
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

    const targetMsg = chat[targetFloorIndex];
    const targetSwipeId = currentSwipeIdOf(targetMsg);
    const mesText = floorContent(targetMsg);
    const replyText = assistantStoryText(mesText);
    const capture = worldByMessage.get(targetMsg)?.get(targetSwipeId);
    if (!castNarrative(replyText)) return { status: 'empty_floor' };

    if (!force && previousText === undefined && parseLatestCastFromText(replyText).length > 0) {
      return { status: 'already_has_inline_tag', floorIndex: targetFloorIndex };
    }

    const chatId = currentChatKey(ctx);
    const floorSig = computeAssistantFloorSignature(targetMsg);
    if (!floorSig) return { status: 'empty_floor' };
    const owner = captureFloorTicket(ctx,-1).owner;
    const worldContext = capture?.chatId === chatId && capture.owner === owner && capture.text === mesText ? capture.worldContext : {};
    const narrative = castNarrative(replyText);
    const addedNarrative = previousText === undefined ? narrative : narrative.slice(castNarrative(assistantStoryText(previousText)).length);
    const slow = !force && worldContext.preSendPace?.paceSignal === 'slow';
    const quiet = slow && !hasCastEventWords(addedNarrative);

    if (!force && previousText === undefined && tracker?.getSubApiFloorSnapshot?.(targetFloorIndex, { chatId, floorSig })) {
      return { status: 'cached', floorIndex: targetFloorIndex };
    }

    if (!force && activeJob?.floorIndex === targetFloorIndex && !floorTicketReason(activeJob.ticket, ctx)) {
      return activeJob.promise;
    }

    cancelActive();
    const serial = ++jobSerial;
    const abortController = new AbortController();
    const swMapKey = swipeKey(ctx, targetFloorIndex, targetSwipeId);
    let ticket = captureFloorTicket(ctx, targetFloorIndex, {sequence:serial});
    const targetProblem = () => floorTicketReason(ticket, getContext?.() || {}, {sequence:jobSerial}) ||
      (abortController.signal.aborted ? '请求已取消' : !visibleAssistant(targetMsg) ? '目标楼层已隐藏' : '');
    function checkTarget() {
      const reason = targetProblem();
      if (reason) throw new Error(reason);
    }

    const runPromise = Promise.resolve().then(async () => {
      try {
        if (!quiet) await refreshBeforeExtract();
        checkTarget();

        let castState = tracker?.getState?.() || {};
        if (!quiet && targetFloorIndex < chat.length - 1 && typeof tracker?.resolveSceneForChat === 'function') {
          try {
            const sliceScene = await tracker.resolveSceneForChat(chat.slice(0, targetFloorIndex + 1));
            if (sliceScene) {
              castState = {
                ...castState,
                castCivilTime: sliceScene.castCivilTime,
                mainPlace: sliceScene.place || null,
                dateLabel: sliceScene.dateLabel || '',
                weekdayLabel: sliceScene.weekdayLabel || '',
                weatherLabel: sliceScene.weatherLabel || '',
                clockLabel: sliceScene.clockLabel || '',
                timeWeatherSummary: sliceScene.timeWeatherSummary || '',
                mainAreaLabel: sliceScene.areaLabel || '',
                mainLocationLabel: sliceScene.locationLabel || '',
                fullStageLabel: sliceScene.fullStageLabel || '',
                hasMainStage: Boolean(sliceScene.hasMainStage),
                recentPlaces: sliceScene.recentPlaces || [],
              };
            }
          } catch {}
        }
        if (castState.castCivilTime) castState = {...castState,...castState.castCivilTime};
        const userInStory = settings.castNarrativeIdentity === 'user_in_story';
        const cardInfo = quiet ? {anchoredCharacters:[]} : await (tracker?.readActiveCharacters || readActiveCastCharacters)(ctx, {
          includeWorldbooks: true,
          includePersona: userInStory,
        }).catch(() => ({
          playableCards: [],
          anchoredCharacters: [],
          persona: null,
        }));
        if (!userInStory && Array.isArray(cardInfo.anchoredCharacters)) {
          cardInfo.anchoredCharacters = cardInfo.anchoredCharacters.filter(ac => !ac?.isPlayerPersona);
        }
        checkTarget();

        // Exclude current targetFloorIndex so Re-roll/Swipe never reads a discarded draft as previous baseline
        const continuationRows = parseLatestCastFromText(assistantStoryText(previousText));
        const previousRows = continuationRows.length ? continuationRows : tracker?.listPreviousFloorRows?.(targetFloorIndex, { chatId }) || [];
        const assessment = force ? null : lastCastAssessment(chat, targetFloorIndex, previousText);
        let before = assessment?.scene;
        if (assessment && !before && (!slow || assessment.floorIndex === targetFloorIndex) && tracker?.resolveSceneForChat) {
          const prior = chat.slice(0, assessment.floorIndex + 1);
          if (assessment.floorIndex === targetFloorIndex) prior[assessment.floorIndex] = {...targetMsg,mes:previousText,content:previousText};
          const priorScene = await tracker.resolveSceneForChat(prior);
          before = priorScene?.castCivilTime || priorScene;
        }
        checkTarget();
        const trigger = force ? 'manual' : offstageTrigger({
          assessment, interval:settings.castOffstageInterval, tracked:castState.characters,
          previousRows, anchors:cardInfo.anchoredCharacters,
          narrative:addedNarrative, preSendPace:worldContext.preSendPace, sliceMode:settings.castTimeSliceMode,
          before, after:castState,
          inferProgression:getEngine?.()?.data?.workCalendarBase !== 'free' || settings.preSendSemanticMode !== 'off',
        });
        if (slow && !trigger && !previousRows.length) return {status:'slow',floorIndex:targetFloorIndex};
        let rows = previousRows;
        if (trigger) {
          const catalog=getCatalog?.(), data=getEngine?.()?.data;
          const {slots:extraSlots,known} = await postReplyMaterials({
            chat, floorIndex:targetFloorIndex, worldContext, castState, anchors:cardInfo.anchoredCharacters,
            catalog,data,signal:abortController.signal,
          });
          checkTarget();
          const messages = buildCastExtractionMessages({ settings, replyText, castState, cardInfo, previousRows, extraSlots });
          const slot = resolveSubApiSlotConfig(settings, 'postReplyCast', ctx);
          const res = await sendSubApiRequest({
            context:getContext, config:slot.config, apiKey:slot.apiKey, messages, requireEndMarker:false,
            fetcher, customSender:senderOverride || customSender, signal:abortController.signal,
          });
          checkTarget();
          rows = await verifyPostReplyPositions(parseSubApiCastReply(res.text),{
            catalog,data,known,previousRows,anchors:cardInfo.anchoredCharacters,signal:abortController.signal,
          });
          checkTarget();
        }

        // Verify target floor & swipe still match and were not deleted/regenerated/swiped while awaiting Sub-API
        const liveCtx = getContext?.() || {};
        const liveMsg = liveCtx?.chat?.[targetFloorIndex];
        checkTarget();

        // Section 12 MVU-style floor writeback: write <ljworld_cast> with internal objective note directly to floor & swipe tail
        const formatted = formatFloorCastTagBlock(rows, { includeInternalNote: true });
        let tagBlock = formatted;
        if (!trigger) {
          const notes = [LOCAL_CAST_NOTE];
          if (assessment?.floorIndex === targetFloorIndex) notes.push(`[本楼最近实算：${before?.dateLabel || ''}｜${before?.clockLabel || ''}]`);
          tagBlock = formatted.replace('</ljworld_cast>', notes.join('\n') + '\n</ljworld_cast>');
        }
        let updatedSig = floorSig;
        if (writeToFloor && tagBlock) {
          const field = 'mes' in liveMsg || !('content' in liveMsg) ? 'mes' : 'content';
          const original = liveMsg[field], swipes = liveMsg.swipes, previousSwipe = swipes?.[targetSwipeId];
          const previousLength = swipes?.length, extra = liveMsg.extra, previousDisplay = extra?.display_text;
          upsertFloorMessageCastTag(liveMsg, tagBlock);
          const written = liveMsg[field], writtenSwipe = swipes?.[targetSwipeId], writtenDisplay = extra?.display_text;
          const unwrittenTicket = ticket;
          ticket = captureFloorTicket(liveCtx, targetFloorIndex, {sequence:serial});
          activeJob.ticket = ticket;
          updatedSig = computeAssistantFloorSignature(liveMsg) || floorSig;
          const save = liveCtx.saveChatConditional || liveCtx.saveChat || liveCtx.saveChatDebounced;
          try {
            await save?.call(liveCtx);
          } catch (error) {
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
          if (capture?.chatId === chatId && capture.owner === owner && capture.text === mesText) capture.text = written;
          try { liveCtx.updateMessageBlock?.(targetFloorIndex, liveMsg, { rerenderMessage: true }); } catch {}
        }

        pendingSwipeMap.delete(swMapKey);
        await tracker?.recordSubApiFloorCast?.(targetFloorIndex, rows, { chatId, floorSig: updatedSig, isCurrent:() => !targetProblem() });
        checkTarget();
        onSwipeStateChange?.();

        const outcome = { status: 'updated', trigger: trigger || 'local', chatId, floorIndex: targetFloorIndex, swipeId: targetSwipeId, floorSig: updatedSig, rows, tagBlock };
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
        lastResult = fallbackOutcome;
        try { await tracker?.refresh?.(); } catch {}
        return fallbackOutcome;
      } finally {
        if (activeJob?.serial === serial) {
          activeJob = null;
        }
      }
    });

    activeJob = {serial,ticket,floorIndex:targetFloorIndex,abortController,promise:runPromise};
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
    const key = swipeKey(ctx, floorIndex, sw);
    if (pendingSwipeMap.get(key)?.status === 'generating' &&
        activeJob?.floorIndex === floorIndex && !floorTicketReason(activeJob.ticket, ctx)) return activeJob.promise;
    const attempt = {status:'generating',chatId,floorIndex,swipeId:sw,row:new WeakRef(msg),owner:captureFloorTicket(ctx,-1).owner};
    pendingSwipeMap.set(key, attempt);
    onSwipeStateChange?.();
    try {
      return await extractForLatestFloor({
        force: true,
        allowBeforeUser: true,
        explicitFloorIndex: floorIndex,
        writeToFloor: true,
        senderOverride,
      });
    } finally {
      if (pendingSwipeMap.get(key) === attempt) {
        attempt.status = 'pending';
        onSwipeStateChange?.();
      }
    }
  }

  function onGenerationEnded(meta = {}) {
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
        currentSwipeIdOf(msg) !== target.swipeId || floorContent(msg) !== target.text ||
        !castNarrative(assistantStoryText(target.text))) return Promise.resolve({ status:'no_landed_reply' });
    const previousText = meta.requestType === 'continue' ? target.previousText : undefined;
    if (meta.requestType === 'continue') {
      if (previousText == null) return Promise.resolve({status:'no_landed_reply'});
      const previous = castNarrative(assistantStoryText(previousText)), current = castNarrative(assistantStoryText(target.text));
      if (!current.startsWith(previous) || !current.slice(previous.length).trim()) return Promise.resolve({status:'no_landed_reply'});
    }
    if (meta.worldContext) {
      let branches = worldByMessage.get(msg);
      if (!branches) { branches = new Map(); worldByMessage.set(msg, branches); }
      branches.set(target.swipeId, {chatId,owner:captureFloorTicket(ctx,-1).owner,text:target.text,worldContext:meta.worldContext});
    } else worldByMessage.get(msg)?.delete(target.swipeId);

    // A newly swiped or regenerated branch remains pending until the user selects it for positioning.
    if (meta?.requestType === 'swipe' || meta?.requestType === 'regenerate') {
      const settings = readSettings();
      if (settings.masterEnabled === false || settings.castTrackingEnabled === false || settings.castSourceMode !== 'sub_api') {
        return Promise.resolve({ status: 'disabled' });
      }
      const mesText = assistantStoryText(floorContent(msg));
      if (extractCastBlocks(mesText).length > 0 && parseLatestCastFromText(mesText).length > 0) {
        return Promise.resolve({ status: 'already_has_inline_tag', floorIndex });
      }
      cancelActive();
      const sw = currentSwipeIdOf(msg);
      pendingSwipeMap.set(swipeKey(ctx, floorIndex, sw), {status:'pending',chatId,floorIndex,swipeId:sw,row:new WeakRef(msg),owner:captureFloorTicket(ctx,-1).owner});
      onSwipeStateChange?.();
      return Promise.resolve({ status: 'pending_swipe_confirm', chatId, floorIndex, swipeId: sw });
    }

    return extractForLatestFloor({ explicitFloorIndex:floorIndex, previousText });
  }

  return {
    extractForLatestFloor,
    confirmSwipeFloor,
    getSwipeConfirmState,
    markPendingSwipesSkippedOnNextSend,
    onGenerationEnded,
    cancelActive,
    cancelIfTargetChanged,
    isBusy: () => Boolean(activeJob),
    getLastResult: () => lastResult,
    destroy: () => {
      cancelActive();
      pendingSwipeMap.clear();
    },
  };
}

// ============================================================================
// Part 2: Experimental Pre-Send Fast Semantic Mode
// ============================================================================

function applySceneCalibration(view,record,latencyMs,cached = false) {
  const {semanticLines,sceneHint,preSendPace,...facts} = record;
  const applied = Boolean(semanticLines.length || sceneHint.eventIds?.length);
  const status = applied ? 'applied' : 'no_change';
  return {...facts,status,latencyMs,...(cached ? {cached:true} : {}),...(preSendPace ? {preSendPace} : {}),
    ...view(semanticLines,sceneHint),diagnostics:{...facts,applied,status:cached ? 'cached_'+status : status,latencyMs}};
}

export function createPreSendFastSemanticController({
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

    if (settings.masterEnabled === false || normalizedPreSendMode(settings) === 'off' || settings.skipUserLocationInput === true) {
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
    if (!hasEstablishedTimeLoc(chat, userIdx)) {
      const status = 'awaiting_first_time_loc';
      lastRunDiagnostics = {applied:false,status,latencyMs:0};
      return {status,latencyMs:0,diagnostics:lastRunDiagnostics};
    }

    const rawMsg = chat[userIdx];
    const originalUserText = readStoryFloor(rawMsg).text;
    const semanticUserText = maskTimeLocChapters(String(originalInput ?? originalUserText));
    const progressionInput = maskTimeLocChapters(String(rawProgressionInput ?? ''));
    const picks = readMapAppend?.(chat,userIdx) || [];
    const {comments,mapPlaceId} = explicitSceneDirections(originalUserText,semanticUserText,picks);
    const hasExplicitGeoComment = comments.length > 0;
    const visibleWithoutGeo = maskGeoComments(semanticUserText).trim();
    let sceneRows;
    function backgroundRows() {
      return sceneRows ||= managedSceneChat(chat,userIdx,settings,requestType);
    }
    function view(lines = [],scene = {}) {
      const mes = [...lines,...comments].join('\n');
      const current = {role:'user',mes,...(Object.keys(scene).length ? {ljPreSendScene:scene} : {})};
      const augmentedChat = backgroundRows().slice();
      augmentedChat[userIdx] = current;
      return {augmentedChat,...(mapPlaceId ? {mapPlaceId} : {})};
    }
    if ((!semanticUserText.trim() && !progressionInput) || semanticUserText.trimStart().startsWith('/')) {
      return {status:'passthrough_empty',...view()};
    }
    const freeCalendar = usesStageSemanticCalendar(engine?.data);
    if (!retry && !freeCalendar && settings.preSendSemanticTrigger !== 'always' &&
        !semanticCue(visibleWithoutGeo, {explicitPlace:hasExplicitGeoComment}) &&
        !semanticCue(progressionInput, {explicitPlace:hasExplicitGeoComment})) {
      const status = hasExplicitGeoComment ? 'passthrough_explicit_comment' : 'no_trigger';
      lastRunDiagnostics = {applied:false,status,latencyMs:0};
      return {status,...view(),diagnostics:lastRunDiagnostics};
    }

    // Reuse cached fast-semantic resolution on Swipe / Regenerate of the exact same user input sentence!
    const ctx = getContext?.() || {};
    const detachedChat = ctx.chat?.[userIdx] ? undefined : chat;
    const ticket = capturePreSendFloorTicket(ctx,userIdx,{chat:detachedChat,sequence});
    const targetProblem = () => floorTicketReason(ticket,getContext?.() || {},{chat:detachedChat,sequence:runSerial});
    let slotResolved;
    try { slotResolved = resolveSubApiSlotConfig(settings, 'fuzzyTimePlace', ctx); }
    catch (err) {
      const error = String(err?.message || err);
      lastRunDiagnostics = { applied: false, status: 'error', latencyMs: 0, error };
      return {status:'error',error,...view(),diagnostics:lastRunDiagnostics};
    }
    if (cacheWorld !== engine?.data?.materialLibrary) {
      sameSentenceCache.clear();
      cacheWorld = engine?.data?.materialLibrary;
    }
    const floors = semanticFloorContext({settings,chat,userIdx,freeCalendar});
    const sliceMode = sliceModeOf(settings);
    const cacheKey = JSON.stringify([ticket.chatId,ticket.owner, userIdx, slotResolved.binding, originalUserText, mapPlaceId, sliceMode, freeCalendar, engine?.data?.boardId, floors]);
    if (retry) {
      const c = sameSentenceCache.get(cacheKey);
      const changedYear = c && Object.hasOwn(c.record.sceneHint,'dateYear') && calibrateSemanticClock(c.record.resolvedTime,
        {chat,userIdx,input:c.input,freeCalendar,paceSignal:c.record.preSendPace?.paceSignal}).dateYear !== c.record.sceneHint.dateYear;
      if (!c || changedYear || (progressionInput && progressionInput !== c.progressionInput)) {
        lastRunDiagnostics = { applied: false, status: 'cache_miss', latencyMs: 0 };
        return {status:'cache_miss',...view(),diagnostics:lastRunDiagnostics};
      }
      rememberSentence(cacheKey, c);
      const cachedHit = applySceneCalibration(view,c.record,0,true);
      lastRunDiagnostics = cachedHit.diagnostics;
      return cachedHit;
    }

    sameSentenceCache.delete(cacheKey);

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
    showStatusBar();

    let attemptedRequest = false;
    const taskPromise = (async () => {
      try {
        const catalog = getCatalog?.() || null;
        const state = tracker?.getState?.() || {};
        const chatId = currentChatKey(ctx);
        const castState = state.chatId && state.chatId !== chatId ? {} : state;
        const userText = [visibleWithoutGeo,progressionInput].filter(Boolean).join('\n');
        const cast = semanticCastFacts({settings,state:castState,input:userText,recent:floors.texts});
        const world = buildSemanticWorldTrees(engine?.data || {},settings);
        const [setting,local] = await Promise.all([
          readSemanticWorldSetting(storeData,getBoard?.(),ctx),
          freeCalendar ? [] : buildLocalSemanticCandidates({userText,lastLocation:floors.lastLocation,castState,catalog,engine,settings}),
        ]);
        const spaceRows = [...world.spaceRows,...local].filter(row => !catalog?.isPlaceHidden?.(row.placeId));
        const space = [foldSemanticTree(spaceRows),world.environmentTitles && '通用环境\n'+world.environmentTitles].filter(Boolean).join('\n');
        const candidates = spaceRows.concat(cast.places.map(place => ({
          segments:splitHierarchySegments(place.path),placeId:place.entity?.id,storyName:place.storyName,
        })));
        if (abortController.signal.aborted || targetProblem()) return {status:'aborted'};

        const messages = buildPreSendMessages({settings,freeCalendar,originalInput:semanticUserText,progressionInput,
            castState,floors,castNotes:cast.text,world:{...world,setting,space}});
        attemptedRequest = true;
        const apiRes = await sendSubApiRequest({context:getContext,config:slotResolved.config,apiKey:slotResolved.apiKey,messages,
          requireEndMarker: true,
          fetcher,
          customSender: senderOverride || customSender,
          signal: abortController.signal,
        });

        if (abortController.signal.aborted || targetProblem()) return {status:'aborted'};

        const parsed = parseFastSemanticReply(apiRes.text);
        if (!parsed.ok) {
          return { status: 'invalid_format', reason: parsed.reason };
        }

        const {time:resolvedTime,...dateHint} = calibrateSemanticClock(parsed.resolvedTime,{chat,userIdx,input:userText,freeCalendar,paceSignal:parsed.paceSignal});
        const resolvedWeather = calibrateSemanticWeather(parsed.resolvedWeather,userText,engine?.parseWeatherState);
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

        const eventIds = world.eventIdsByTitle.get(parsed.eventName);
        const keepWeather = parsed.hasWeatherDecision && (!resolvedWeather ||
          (engine?.parseWeatherState && !engine.parseWeatherState(resolvedWeather,true)));
        const sceneHint = {...dateHint,...(keepWeather ? {keepWeather:true} :
          resolvedWeather ? {weather:resolvedWeather} : {}),
          ...(eventIds?.length ? {eventIds} : {})};
        const record = {semanticLines,sceneHint,resolvedPlaceId,resolvedPlacePath,resolvedTime,
          resolvedWeather,candidateCount:candidates.length,
          ...(hit?.parentFallback ? {parentFallback:true,verifiedParentPath:hit.verifiedParentPath} : {}),
          ...(eventIds?.length ? {resolvedEvent:parsed.eventName} : {}),
          ...(parsed.paceSignal ? {preSendPace:{paceSignal:parsed.paceSignal,sliceMode}} : {})};
        rememberSentence(cacheKey,{record,input:userText,progressionInput});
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
