import { taskSystemPrompt } from './task-system-prompts.js';
import { subApiWorldbookEntries } from './sub-api-worldbook-sources.js';
import { buildPreSendMessages, semanticCue, semanticFloorContext, semanticScope, verifiedTarget } from './pre-send-semantic.js';
import { maskTimeLocChapters } from './structured-scene-fields.js';
export { SUB_API_CAST_EXTRACT_PROMPT, FAST_SEMANTIC_SYSTEM_PROMPT } from './task-system-prompts.js';
// Phase 2 Step 2B:
// 1) Optional Background Sub-API Cast Positioning (castSourceMode === 'sub_api'):
//    - Reuses src/sub-api-client.js dual-track connector (st_profile & custom_direct).
//    - Runs asynchronously after main AI reply completes (zero main chat blocking, zero .jsonl mutation).
//    - Binds extracted cast rows to per-floor rollback snapshots in castTracker; seamlessly falls back to
//      previous valid state on network/API errors, aborts, or floor deletion/regeneration.
// 2) Optional pre-send scene calibration (light/global, default off):
//    - Generous configurable timeout (default 6s, 2~20s clamped).
//    - Gently displays "正在快读语义… [跳过直接发]" above the send bar during pre-send resolution.
//    - Performs local candidate narrowing first (strictly surfaceName + searchAliases only; originalName forbidden),
//      then resolves fuzzy place references & relative/special story time expressions into the ephemeral in-memory
//      request.chat copy (0 mutation to context.chat or .jsonl).
//    - Instant zero-lag pass-through on timeout, error, or user clicking [跳过直接发].

import { buildStandardAnchorPath } from './cast-anchor-planner.js';
import { educationAndWorkAnchors, isContainerCardName, readActiveCastCharacters } from './cast-character-reader.js';
import { assistantStoryText, floorContent, readStoryFloor } from './chat-story-floor.js';
import { castNarrative, lastCastAssessment, LOCAL_CAST_NOTE, offstageTrigger, visibleAssistant } from './cast-offstage-schedule.js';
import { postReplyMaterials, verifyPostReplyPositions } from './cast-post-reply-material.js';
import { buildTaskMessages } from './sub-api-preset-frame.js';
import { stripStandaloneCastTags } from './cast-prompt-rule.js';
import {
  computeAssistantFloorSignature,
  extractCastBlocks,
  formatFloorCastTagBlock,
  parseCastLines,
  parseLatestCastFromText,
  resolveCastPlacePath,
  upsertFloorMessageCastTag,
} from './cast-tag-parser.js';
import { surfaceNameOf } from './place-surface-names.js';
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
const GEO_COMMENT_TEST_RE = /<!--\s*(?:traffic|location)\s+info\s*[：:]([\s\S]*?)-->/iu;
const GEO_COMMENT_GLOBAL_RE = /<!--\s*(?:traffic|location)\s+info\s*[：:]([\s\S]*?)-->/giu;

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

function currentChatKeyFromContext(ctx) {
  return String(ctx?.chatId || ctx?.getCurrentChatId?.() || ctx?.groupId || ctx?.characterId || 'default');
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
    return { ok: false, reason: 'empty', candidateCode: '', resolvedTime: '', resolvedWeather: '' };
  }
  if (!/===\s*END\s*===/iu.test(cleaned)) {
    return { ok: false, reason: 'missing_end', candidateCode: '', resolvedTime: '', resolvedWeather: '' };
  }
  const blockMatch = /===\s*FAST_SEMANTIC\s*===([\s\S]*?)===\s*END\s*===/iu.exec(cleaned);
  const body = blockMatch ? blockMatch[1] : cleaned.split(/===\s*END\s*===/iu)[0];

  let candidateCode = '';
  let resolvedTime = '';
  let resolvedWeather = '';
  let targetedStatus = null;

  for (const rawLine of String(body || '').split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^[-*•]\s*/u, '');
    if (!line) continue;
    const m = /^(命中候选|候选编号|candidate|折算时间|标准时间|时间折算|折算天气|天气折算|目标人物状态)\s*[:：]\s*(.+)$/iu.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === '目标人物状态') {
      const [name,loc,status,evidence] = val.split(/\s*[|｜]\s*/u);
      if (!isNoneValue(name) && (loc || status)) targetedStatus = {name,
        location:isNoneValue(loc) ? '' : loc,status:isNoneValue(status) ? '' : status,evidence:evidence || ''};
    } else if (key.includes('候选') || key === 'candidate') {
      if (!isNoneValue(val)) {
        const codeMatch = /\b(P\d{2,3})\b/iu.exec(val);
        if (codeMatch) candidateCode = codeMatch[1].toUpperCase();
      }
    } else if (key.includes('时间')) {
      if (!isNoneValue(val)) {
        resolvedTime = val.slice(0, 48).trim();
      }
    } else if (key.includes('天气')) {
      if (!isNoneValue(val)) {
        resolvedWeather = val.slice(0, 16).trim();
      }
    }
  }

  return {
    ok: true,
    reason: 'ok',
    candidateCode,
    resolvedTime,
    resolvedWeather,
    targetedStatus,
  };
}

function buildCastExtractionMessages({
  settings,
  replyText,
  extraMaterials,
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
    settings, instructions: taskSystemPrompt(settings, 'castExtract'),
    materials: [
      '【当前已确认主场景与时间天气】\n' + stageParts.join('\n'),
      '【核心登场角色与常驻据点参考】\n' + charLines.join('\n'),
      '【上一轮已知角色位置基线】\n' + prevLines.join('\n'),
      ...extraMaterials,
    ],
    command: '根据以下最新完整正文结算各角色当下的位置与行动，输出角色定位尾签。\n【本轮落地正文原文】\n' + replyText,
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

  function swipeKey(chatId, floorIndex, swipeId = 0) {
    const sw = Number.isInteger(Number(swipeId)) && Number(swipeId) >= 0 ? Number(swipeId) : 0;
    return `${chatId}#${floorIndex}#${sw}`;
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
    const chatId = currentChatKeyFromContext(ctx);
    const msg = ctx?.chat?.[floorIndex];
    if (!visibleAssistant(msg)) return 'none';
    const mesText = assistantStoryText(floorContent(msg));
    if (extractCastBlocks(mesText).length > 0 && parseLatestCastFromText(mesText).length > 0) {
      return 'none';
    }
    const sw = swipeId !== undefined ? swipeId : currentSwipeIdOf(msg);
    const pending = pendingSwipeMap.get(swipeKey(chatId, floorIndex, sw));
    return pending?.status || 'none';
  }

  function markPendingSwipesSkippedOnNextSend() {
    const chatId = currentChatKeyFromContext(getContext?.() || {});
    let changed = false;
    for (const entry of pendingSwipeMap.values()) {
      if (entry.chatId === chatId && entry.status === 'pending') {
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
    const msg = ctx.chat?.[activeJob.floorIndex];
    if (!msg || activeJob.chatId !== currentChatKeyFromContext(ctx) ||
        activeJob.swipeId !== currentSwipeIdOf(msg) || activeJob.text !== floorContent(msg)) cancelActive();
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

    const chatId = currentChatKeyFromContext(ctx);
    const floorSig = computeAssistantFloorSignature(targetMsg);
    if (!floorSig) return { status: 'empty_floor' };

    if (!force && previousText === undefined && tracker?.getSubApiFloorSnapshot?.(targetFloorIndex, { chatId, floorSig })) {
      return { status: 'cached', floorIndex: targetFloorIndex };
    }

    if (!force && activeJob && activeJob.chatId === chatId && activeJob.floorIndex === targetFloorIndex && activeJob.swipeId === targetSwipeId && activeJob.text === mesText) {
      return activeJob.promise;
    }

    cancelActive();
    const serial = ++jobSerial;
    const abortController = new AbortController();
    const swMapKey = swipeKey(chatId, targetFloorIndex, targetSwipeId);
    const targetStillActive = () => {
      const live = getContext?.() || {};
      const msg = live.chat?.[targetFloorIndex];
      return currentChatKeyFromContext(live) === chatId && msg === targetMsg && visibleAssistant(msg) &&
        currentSwipeIdOf(msg) === targetSwipeId && floorContent(msg) === mesText;
    };

    const runPromise = (async () => {
      try {
        await refreshBeforeExtract();
        if (abortController.signal.aborted) return { status: 'aborted' };

        let castState = tracker?.getState?.() || {};
        if (targetFloorIndex < chat.length - 1 && typeof tracker?.resolveSceneForChat === 'function') {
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
        const cardInfo = await (tracker?.readActiveCharacters || readActiveCastCharacters)(ctx, {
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
        if (abortController.signal.aborted) return { status: 'aborted' };

        // Exclude current targetFloorIndex so Re-roll/Swipe never reads a discarded draft as previous baseline
        const continuationRows = parseLatestCastFromText(assistantStoryText(previousText));
        const previousRows = continuationRows.length ? continuationRows : tracker?.listPreviousFloorRows?.(targetFloorIndex, { chatId }) || [];
        const assessment = force ? null : lastCastAssessment(chat, targetFloorIndex, previousText);
        let before = assessment?.scene;
        if (assessment && !before && tracker?.resolveSceneForChat) {
          const prior = chat.slice(0, assessment.floorIndex + 1);
          if (assessment.floorIndex === targetFloorIndex) prior[assessment.floorIndex] = {...targetMsg,mes:previousText,content:previousText};
          const priorScene = await tracker.resolveSceneForChat(prior);
          before = priorScene?.castCivilTime || priorScene;
        }
        if (abortController.signal.aborted || !targetStillActive()) return { status:'stale_floor' };
        const narrative = castNarrative(replyText);
        const trigger = force ? 'manual' : offstageTrigger({
          assessment, interval:settings.castOffstageInterval, tracked:castState.characters,
          previousRows, anchors:cardInfo.anchoredCharacters,
          narrative:previousText === undefined ? narrative : narrative.slice(castNarrative(assistantStoryText(previousText)).length),
          before, after:castState,
          inferProgression:getEngine?.()?.data?.workCalendarBase !== 'free' || settings.preSendSemanticMode !== 'off',
        });
        let rows = previousRows;
        if (trigger) {
          const worldContext = capture?.chatId === chatId && capture.text === mesText ? capture.worldContext : {};
          const catalog=getCatalog?.(), data=getEngine?.()?.data;
          const {materials:extraMaterials,known} = await postReplyMaterials({
            chat, floorIndex:targetFloorIndex, worldContext, castState, anchors:cardInfo.anchoredCharacters,
            catalog,data,signal:abortController.signal,
          });
          if (abortController.signal.aborted || !targetStillActive()) return { status:'stale_floor' };
          const messages = buildCastExtractionMessages({ settings, replyText, castState, cardInfo, previousRows, extraMaterials });
          const slot = resolveSubApiSlotConfig(settings, 'postReplyCast', ctx);
          const res = await sendSubApiRequest({
            context:getContext, config:slot.config, apiKey:slot.apiKey, messages, requireEndMarker:false,
            fetcher, customSender:senderOverride || customSender, signal:abortController.signal,
          });
          if (abortController.signal.aborted || serial !== jobSerial) return { status:'aborted' };
          rows = await verifyPostReplyPositions(parseSubApiCastReply(res.text),{
            catalog,data,known,previousRows,anchors:cardInfo.anchoredCharacters,signal:abortController.signal,
          });
          if (abortController.signal.aborted || serial !== jobSerial) return {status:'aborted'};
        }

        // Verify target floor & swipe still match and were not deleted/regenerated/swiped while awaiting Sub-API
        const liveCtx = getContext?.() || {};
        const liveMsg = liveCtx?.chat?.[targetFloorIndex];
        if (!targetStillActive()) {
          return { status: 'stale_floor' };
        }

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
          if (activeJob?.serial === serial) activeJob.text = written;
          updatedSig = computeAssistantFloorSignature(liveMsg) || floorSig;
          const save = liveCtx.saveChatConditional || liveCtx.saveChat || liveCtx.saveChatDebounced;
          try {
            await save?.call(liveCtx);
          } catch (error) {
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
          const current = getContext?.() || {};
          if (abortController.signal.aborted || serial !== jobSerial ||
              currentChatKeyFromContext(current) !== chatId || current.chat?.[targetFloorIndex] !== liveMsg ||
              currentSwipeIdOf(liveMsg) !== targetSwipeId || liveMsg[field] !== written) return { status: 'stale_floor' };
          if (capture?.chatId === chatId && capture.text === mesText) capture.text = written;
          try { liveCtx.updateMessageBlock?.(targetFloorIndex, liveMsg, { rerenderMessage: true }); } catch {}
        }

        pendingSwipeMap.delete(swMapKey);
        await tracker?.recordSubApiFloorCast?.(targetFloorIndex, rows, { chatId, floorSig: updatedSig });
        onSwipeStateChange?.();

        const outcome = { status: 'updated', trigger: trigger || 'local', chatId, floorIndex: targetFloorIndex, swipeId: targetSwipeId, floorSig: updatedSig, rows, tagBlock };
        lastResult = outcome;
        return outcome;
      } catch (err) {
        if (err?.name === 'AbortError' || abortController.signal.aborted) {
          return { status: 'aborted' };
        }
        const fallbackOutcome = {
          status: 'fallback',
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
    })();

    activeJob = { serial, chatId, floorIndex: targetFloorIndex, swipeId: targetSwipeId, floorSig, text: mesText, abortController, promise: runPromise };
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
    const chatId = currentChatKeyFromContext(ctx);
    const sw = currentSwipeIdOf(msg);
    const key = swipeKey(chatId, floorIndex, sw);
    if (pendingSwipeMap.get(key)?.status === 'generating' &&
        activeJob?.chatId === chatId && activeJob.floorIndex === floorIndex &&
        activeJob.swipeId === sw && activeJob.text === floorContent(msg)) return activeJob.promise;
    const attempt = { status: 'generating', chatId, floorIndex, swipeId: sw };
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
    const chatId = currentChatKeyFromContext(ctx);
    const target = meta.replyTarget;
    const floorIndex = target?.floorIndex;
    const msg = ctx.chat?.[floorIndex];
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
      branches.set(target.swipeId, {chatId,text:target.text,worldContext:meta.worldContext});
    }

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
      pendingSwipeMap.set(swipeKey(chatId, floorIndex, sw), { status: 'pending', chatId, floorIndex, swipeId: sw });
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

function safeSurfacePlaceName(entity) {
  // PERMANENT RED LINE: strictly surfaceName / name / label only — NEVER read entity.originalName!
  return String(surfaceNameOf(entity) || entity?.name || entity?.label || '').trim();
}

function safeCategoryTag(entity) {
  return String(entity?.displayType || entity?.type || entity?.subtype || '').trim();
}

export async function buildLocalSemanticCandidates({
  userText = '',
  referenceTexts = [],
  castState = {},
  storeData = {},
  catalog = null,
  engine = null,
  maxCandidates = 24,
} = {}) {
  const candidates = [];
  const seenKeys = new Set();

  async function pushCandidate({ entity = null, explicitPath = '', tag = '', aliasHint = '' }) {
    if (candidates.length >= maxCandidates) return;
    const label = entity ? safeSurfacePlaceName(entity) : (String(explicitPath || '').split(/\s*[·・]\s*/u).at(-1) || '').trim();
    if (!label) return;
    let stdPath = String(explicitPath || '').trim();
    if (!stdPath && entity) {
      try {
        stdPath = await buildStandardAnchorPath(entity, { catalog, data: engine?.data || {} });
      } catch {
        stdPath = label;
      }
    }
    if (!stdPath) stdPath = label;
    const dedupKey = entity?.id ? `id:${entity.id}` : `path:${foldSmartKey(stdPath, { compactSpaces: true })}`;
    if (seenKeys.has(dedupKey)) return;
    seenKeys.add(dedupKey);

    const code = `P${String(candidates.length + 1).padStart(2, '0')}`;
    const cat = entity ? safeCategoryTag(entity) : '';
    const metaTag = [tag, cat, aliasHint].filter(Boolean).join('·');
    candidates.push({
      code,
      label,
      standardPath: stdPath,
      placeId: entity?.id || '',
      entity: entity || null,
      metaTag,
    });
  }

  // 1) Current main stage & recent places
  if (castState?.mainPlace) {
    await pushCandidate({ entity: castState.mainPlace, tag: '当前主场景' });
  }
  // A quoted venue in the request or selected material must not disappear behind a long roster.
  const cleanQuery = String(userText || '').replace(GEO_COMMENT_GLOBAL_RE, ' ').trim();
  async function recall(texts, tag) {
    if (!texts.length || candidates.length >= maxCandidates) return;
    try {
      const found = catalog?.activationCandidates
        ? await catalog.activationCandidates(texts)
        : texts.length === 1 && texts[0].length <= 24 ? await catalog?.search?.(texts[0],{limit:6,exactFirst:true}) : [];
      for (const entity of (found || []).filter(item=>item && !item.isAdministrative && !item.isNavigation).slice(0,6)) {
        await pushCandidate({entity,tag});
      }
    } catch {}
  }
  if (cleanQuery) await recall([cleanQuery],'本轮提及');
  const mentionedInInput = person => [person.name,...(person.aliases || [])].some(name=>name && cleanQuery.includes(name));
  if (referenceTexts.length) await recall(referenceTexts.slice().reverse(),'资料中的地点');
  for (const rp of castState?.recentPlaces || []) {
    if (rp?.entity) await pushCandidate({ entity: rp.entity, tag: '近期去过' });
  }

  // 2) Active cast current locations
  async function addLastPlace(ch) {
    if (ch.isUnknown) return;
    if (ch.placeEntity) {
      await pushCandidate({ entity: ch.placeEntity, tag: `${ch.name}当前所在` });
    } else if (ch.rawPath && !ch.isPresent) {
      await pushCandidate({ explicitPath: ch.rawPath, tag: `${ch.name}当前所在` });
    }
  }

  // 3) Character permanent anchors (住处 / 学校 / 工作 / 常去处, including storyName location aliases)
  async function addAnchors(ac) {
    const {school,work} = educationAndWorkAnchors(ac);
    const slots = [['住处',ac.home],['学校',school],['工作',work],...(ac.hangouts || []).map(h => ['常去',h])]
      .filter(([,slot]) => slot?.path)
      .map(([kind,slot]) => ({...slot,tag:ac.name + kind}));
    for (const sl of slots) {
      if (candidates.length >= maxCandidates) break;
      let resolvedEntity = null;
      if (catalog) {
        try {
          const hit = await resolveCastPlacePath(sl.path, { catalog, engine });
          if (hit?.matchedLevel === 'exact' && hit.placeEntity) resolvedEntity = hit.placeEntity;
        } catch {}
      }
      const aliasParts = [sl.storyName ? `故事称呼:${sl.storyName}` : '', sl.note || ''].filter(Boolean).join('·');
      await pushCandidate({
        entity: resolvedEntity,
        explicitPath: sl.path,
        tag: sl.tag,
        aliasHint: aliasParts,
      });
    }
  }

  // Reserve the earlier candidate numbers for people the current input actually names.
  for (const mentioned of [true,false]) {
    for (const person of castState?.characters || []) {
      if (candidates.length >= maxCandidates) break;
      if (person && mentionedInInput(person) === mentioned) await addLastPlace(person);
    }
    for (const person of castState?.anchoredCharacters || []) {
      if (candidates.length >= maxCandidates) break;
      if (person && mentionedInInput(person) === mentioned) await addAnchors(person);
    }
  }

  // 4) User's 4 favorite quick-slots
  const favSlots = storeData?.extensionUi?.favorites || storeData?.livingJapanUIPreferences?.transitFavoritePlaces?.slots || [];
  for (const fav of favSlots) {
    if (!fav?.entityId && !fav?.name) continue;
    let ent = fav.entityId ? (catalog?.get?.(fav.entityId) || await catalog?.resolve?.(fav.entityId).catch(() => null)) : null;
    if (ent || fav.name) {
      await pushCandidate({
        entity: ent,
        explicitPath: ent ? '' : fav.name,
        tag: fav.displayName ? `常用槽(${fav.displayName})` : '常用收藏槽',
      });
    }
  }

  // 5) Nearby children / siblings around current main stage
  if (catalog?.browsePage && castState?.mainPlace && candidates.length < maxCandidates) {
    const browseIds = [castState.mainPlace.id, castState.mainPlace.parentId].filter(Boolean);
    for (const bid of browseIds) {
      if (candidates.length >= maxCandidates) break;
      try {
        const page = await catalog.browsePage(bid, { limit: 8 });
        for (const item of page?.items || []) {
          if (!item || item.isAdministrative || item.isNavigation) continue;
          await pushCandidate({ entity: item, tag: '当前周边/下辖' });
          if (candidates.length >= maxCandidates) break;
        }
      } catch {}
    }
  }

  return candidates;
}

function injectSemanticLinesIntoUserText(originalText, semanticLines, boundary = null) {
  const block = semanticLines.filter(Boolean).join('\n');
  if (!block) return originalText;
  const src = String(originalText ?? '');
  const endTag = String(boundary?.end || '').trim();
  if (endTag) {
    const lastEnd = src.lastIndexOf(endTag);
    if (lastEnd >= 0) {
      return `${src.slice(0, lastEnd).trimEnd()}\n${block}\n${src.slice(lastEnd)}`;
    }
  }
  return `${src.trimEnd()}\n${block}`;
}

export function createPreSendFastSemanticController({
  document: doc = globalThis.document,
  getContext,
  getStore,
  getEngine,
  getCatalog,
  tracker,
  fetcher = globalThis.fetch,
  customSender = null,
} = {}) {
  let barEl = null;
  let activeRun = null;
  let lastRunDiagnostics = null;
  // LJ59-SEMANTIC-SEND: only confirmed user input can open the network path.
  const sameSentenceCache = new Map();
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

  function skipCurrent(reason = 'skipped') {
    if (!activeRun) return false;
    const run = activeRun;
    activeRun = null;
    hideStatusBar();
    if (run.timer) clearTimeout(run.timer);
    try { run.abortController.abort(new DOMException('Fast semantic skipped', 'AbortError')); } catch {}
    run.settle({ status: reason });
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
    activatedLore: suppliedLore = [],
    databaseSummary = '',
    timeoutMsOverride = null,
    senderOverride = null,
  } = {}) {
    const activatedLore = subApiWorldbookEntries(suppliedLore);
    const engine = suppliedEngine || getEngine?.();
    const storeData = getStore?.()?.read?.() || {};
    const settings = suppliedSettings || (engine?.normalizeSettings ? engine.normalizeSettings(storeData.livingJapanSettings) : (storeData.livingJapanSettings || {}));

    const mode = settings.preSendSemanticMode ?? (settings.preSendFastSemanticEnabled ? 'light' : 'off');
    if (settings.masterEnabled === false || mode === 'off' || settings.skipUserLocationInput === true) {
      return { status: 'disabled' };
    }
    const retry = ['swipe', 'regenerate', 'continue'].includes(requestType);
    if (!retry && (requestType !== 'normal' || !userMessageConfirmed)) {
      return { status: 'skipped_type' };
    }

    const userIdx = findTargetUserIndex(chat, requestType);
    if (userIdx < 0) return { status: 'no_user_turn' };

    const rawMsg = chat[userIdx];
    const originalUserText = readStoryFloor(rawMsg).text;
    const semanticUserText = maskTimeLocChapters(String(originalInput ?? originalUserText));
    const progressionInput = maskTimeLocChapters(String(rawProgressionInput ?? ''));
    if ((!semanticUserText.trim() && !progressionInput) || semanticUserText.trimStart().startsWith('/')) {
      return { status: 'passthrough_empty' };
    }

    const hasExplicitGeoComment = GEO_COMMENT_TEST_RE.test(semanticUserText) || GEO_COMMENT_TEST_RE.test(maskTimeLocChapters(originalUserText));
    const visibleWithoutGeo = semanticUserText.replace(GEO_COMMENT_GLOBAL_RE, ' ').trim();
    if (!retry && activeRun) skipCurrent('superseded');
    const freeCalendar = engine?.data?.workCalendarBase === 'free';
    if (!retry && !freeCalendar && settings.preSendSemanticTrigger !== 'always' &&
        !semanticCue(visibleWithoutGeo, {explicitPlace:hasExplicitGeoComment,checkPeople:mode === 'global'}) &&
        !semanticCue(progressionInput, {explicitPlace:hasExplicitGeoComment,checkPeople:mode === 'global'})) {
      const status = hasExplicitGeoComment ? 'passthrough_explicit_comment' : 'no_trigger';
      lastRunDiagnostics = {applied:false,status,latencyMs:0};
      return {status,diagnostics:lastRunDiagnostics};
    }

    // Reuse cached fast-semantic resolution on Swipe / Regenerate of the exact same user input sentence!
    const ctx = getContext?.() || {};
    let slotResolved;
    try { slotResolved = resolveSubApiSlotConfig(settings, 'fuzzyTimePlace', ctx); }
    catch (err) {
      const error = String(err?.message || err);
      lastRunDiagnostics = { applied: false, status: 'error', latencyMs: 0, error };
      return { status: 'error', error, diagnostics: lastRunDiagnostics };
    }
    const cacheKey = JSON.stringify([currentChatKeyFromContext(ctx), userIdx, slotResolved.binding, originalUserText]);
    if (retry) {
      const c = sameSentenceCache.get(cacheKey);
      if (!c) {
        lastRunDiagnostics = { applied: false, status: 'cache_miss', latencyMs: 0 };
        return { status: 'cache_miss', diagnostics: lastRunDiagnostics };
      }
      rememberSentence(cacheKey, c);
      if (!c.semanticLines?.length && !c.targetedStatus) {
        const cachedNoChange = {
          status: 'no_change',
          cached: true,
          latencyMs: 0,
          diagnostics: { applied: false, status: 'cached_no_change', latencyMs: 0, candidateCount: c.candidateCount || 0 },
        };
        lastRunDiagnostics = cachedNoChange.diagnostics;
        return cachedNoChange;
      }
      const augmentedChat = chat.map((m, idx) => {
        if (idx !== userIdx || !m || typeof m !== 'object') return m;
        const nextText = injectSemanticLinesIntoUserText(
          m.mes ?? m.content ?? '',
          c.semanticLines,
          settings.currentUserBoundary,
        );
        return m.mes !== undefined ? { ...m, mes: nextText } : { ...m, content: nextText };
      });
      const cachedHit = {
        status: 'applied',
        cached: true,
        augmentedChat,
        resolvedPlaceId: c.resolvedPlaceId,
        resolvedPlacePath: c.resolvedPlacePath,
        resolvedTime: c.resolvedTime,
        resolvedWeather: c.resolvedWeather,
        targetedStatus: c.targetedStatus,
        candidateCode: c.candidateCode,
        latencyMs: 0,
        diagnostics: {
          applied: true,
          status: 'cached_applied',
          latencyMs: 0,
          candidateCount: c.candidateCount || 0,
          candidateCode: c.candidateCode,
          resolvedPlacePath: c.resolvedPlacePath,
          resolvedPlaceId: c.resolvedPlaceId,
          resolvedTime: c.resolvedTime,
          resolvedWeather: c.resolvedWeather,
        },
      };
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
      abortController,
      timer,
      settle: settleRace,
    };
    showStatusBar();

    const taskPromise = (async () => {
      try {
        const catalog = getCatalog?.() || null;
        const state = tracker?.getState?.() || {};
        const chatId = currentChatKeyFromContext(ctx);
        const castState = state.chatId && state.chatId !== chatId ? {} : state;
        const floors = semanticFloorContext({settings,mode,chat,userIdx,tracker,chatId,freeCalendar});
        const scope = semanticScope(mode,semanticUserText,progressionInput,castState);
        const referenceTexts = [...floors.texts,...floors.tags];
        if (scope.deep) {
          if (databaseSummary) referenceTexts.push(databaseSummary);
          for (const entry of activatedLore) if (entry?.world && entry.uid != null && entry.content?.trim()) referenceTexts.push(entry.content);
        }
        const candidates = await buildLocalSemanticCandidates({
          userText: [visibleWithoutGeo,progressionInput].filter(Boolean).join('\n'),
          referenceTexts,
          castState: mode === 'global' ? castState : {...castState,characters:[],anchoredCharacters:[]},
          storeData, catalog, engine,
        });
        if (abortController.signal.aborted) return { status: 'aborted' };

        const apiRes = await sendSubApiRequest({
          context: getContext,
          config: slotResolved.config,
          apiKey: slotResolved.apiKey,
          messages: buildPreSendMessages({settings,mode,freeCalendar,originalInput:semanticUserText,progressionInput,
            activatedLore,databaseSummary,castState,candidates,floors,scope}),
          requireEndMarker: true,
          fetcher,
          customSender: senderOverride || customSender,
          signal: abortController.signal,
        });

        if (abortController.signal.aborted) return { status: 'aborted' };

        const parsed = parseFastSemanticReply(apiRes.text);
        if (!parsed.ok) {
          return { status: 'invalid_format', reason: parsed.reason };
        }

        let resolvedPlaceId = '';
        let resolvedPlacePath = '';
        let hitCandidate = null;

        if (!hasExplicitGeoComment) {
          if (parsed.candidateCode) {
            hitCandidate = candidates.find(c => c.code === parsed.candidateCode) || null;
            if (hitCandidate) {
              resolvedPlaceId = hitCandidate.placeId || '';
              resolvedPlacePath = hitCandidate.standardPath || hitCandidate.label;
            }
          }
        }

        if (abortController.signal.aborted) return { status: 'aborted' };
        const semanticLines = [];
        const targetedStatus = verifiedTarget(parsed.targetedStatus,scope,castState,{progressionInput,activatedLore,databaseSummary});
        if (parsed.resolvedTime) semanticLines.push(`Time：${parsed.resolvedTime}`);
        if (parsed.resolvedWeather) semanticLines.push(`Weather：${parsed.resolvedWeather}`);
        if (resolvedPlacePath) semanticLines.push(`Location：${resolvedPlacePath}`);

        const latencyMs = Math.max(1, Date.now() - startedAt);
        if (!semanticLines.length && !targetedStatus) {
          rememberSentence(cacheKey, { semanticLines: [], candidateCount: candidates.length });
          return {
            status: 'no_change',
            latencyMs,
            diagnostics: { applied: false, status: 'no_change', latencyMs, candidateCount: candidates.length },
          };
        }

        rememberSentence(cacheKey, {
          semanticLines: semanticLines.slice(),
          resolvedPlaceId,
          resolvedPlacePath,
          resolvedTime: parsed.resolvedTime,
          resolvedWeather: parsed.resolvedWeather,
          targetedStatus,
          candidateCode: hitCandidate?.code || '',
          candidateCount: candidates.length,
        });

        const augmentedChat = chat.map((m, idx) => {
          if (idx !== userIdx || !m || typeof m !== 'object') return m;
          const nextText = injectSemanticLinesIntoUserText(
            m.mes ?? m.content ?? '',
            semanticLines,
            settings.currentUserBoundary,
          );
          return m.mes !== undefined
            ? { ...m, mes: nextText }
            : { ...m, content: nextText };
        });

        return {
          status: 'applied',
          augmentedChat,
          resolvedPlaceId,
          resolvedPlacePath,
          resolvedTime: parsed.resolvedTime,
          resolvedWeather: parsed.resolvedWeather,
          targetedStatus,
          candidateCode: hitCandidate?.code || '',
          latencyMs,
          diagnostics: {
            applied: true,
            status: 'applied',
            latencyMs,
            candidateCount: candidates.length,
            candidateCode: hitCandidate?.code || '',
            resolvedPlacePath,
            resolvedPlaceId,
            resolvedTime: parsed.resolvedTime,
            resolvedWeather: parsed.resolvedWeather,
          },
        };
      } catch (err) {
        if (err?.name === 'TimeoutError') return { status: 'timeout' };
        if (err?.name === 'AbortError') return { status: 'aborted' };
        return { status: 'error', error: String(err?.message || err) };
      }
    })();

    try {
      const outcome = await Promise.race([racePromise, taskPromise]);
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
              ...(outcome?.error ? { error: outcome.error } : {}),
            },
          };
      lastRunDiagnostics = finalOutcome.diagnostics;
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
    barEl?.remove();
    barEl = null;
  }

  return {
    runPreSend,
    skipCurrent: () => skipCurrent('skipped'),
    isRunning: () => Boolean(activeRun),
    getStatusBar: () => barEl,
    getLastDiagnostics: () => lastRunDiagnostics,
    destroy,
  };
}
