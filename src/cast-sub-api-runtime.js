// Phase 2 Step 2B:
// 1) Optional Background Sub-API Cast Positioning (castSourceMode === 'sub_api'):
//    - Reuses src/sub-api-client.js dual-track connector (st_profile & custom_direct).
//    - Runs asynchronously after main AI reply completes (zero main chat blocking, zero .jsonl mutation).
//    - Binds extracted cast rows to per-floor rollback snapshots in castTracker; seamlessly falls back to
//      previous valid state on network/API errors, aborts, or floor deletion/regeneration.
// 2) Experimental Pre-Send Fast Semantic Mode (preSendFastSemanticEnabled === true, default false):
//    - Generous configurable timeout (default 6s, 2~20s clamped).
//    - Gently displays "正在快读语义… [跳过直接发]" above the send bar during pre-send resolution.
//    - Performs local candidate narrowing first (strictly surfaceName + searchAliases only; originalName forbidden),
//      then resolves fuzzy place references & relative/special story time expressions into the ephemeral in-memory
//      request.chat copy (0 mutation to context.chat or .jsonl).
//    - Instant zero-lag pass-through on timeout, error, or user clicking [跳过直接发].

import { buildStandardAnchorPath } from './cast-anchor-planner.js';
import { isContainerCardName, readActiveCastCharacters } from './cast-character-reader.js';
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
const TIME_OR_WEATHER_CUE_RE = /(?:\d+\s*(?:天|日|周|星期|礼拜|个月|月|年|小时|钟头|点|时|分|刻)|明[天日早晚]|后天|大后天|昨[天日晚]|前天|下个?(?:周|星期|礼拜|月)|上个?(?:周|星期|礼拜)|这(?:周|星期|礼拜)[一二三四五六日天末]|周末|月初|月中|月底|月末|年初|年底|岁末|除夕|大晦日|元旦|正月|新年|春节|元宵|情人节|白色情人节|女儿节|清明|黄金周|端午|儿童节|七夕|盂兰盆|中秋|万圣节|平安夜|圣诞|跨年|夏至|冬至|春分|秋分|立春|立夏|立秋|立冬|梅雨|清晨|早晨|早上|上午|正午|中午|午后|下午|傍晚|黄昏|入夜|夜晚|晚上|深夜|午夜|凌晨|半小时后|一小时后|两小时后|几小时后|过了一会|次日|隔天|翌日|转天|昭和|平成|令和|大正|明治|放晴|雨停|停雨|转晴|转阴|变天|起风|刮风|下雨|飘雨|暴雨|雷雨|下雪|初雪|飘雪|暴雪|台风)/u;

export const SUB_API_CAST_EXTRACT_PROMPT = [
  '你是后台角色位置与场外平行动态提取助手。请阅读下方的【当前已确认主场景与时间天气】、【核心登场角色与常驻据点参考】、【上一轮已知角色位置基线】以及【最近对话进展】，提取最新一轮回复结束时在场与场外活跃角色的客观位置与简短状态。',
  '',
  '规则：',
  '1. 收录范围：每次最多记录 3～5 名角色，包括本轮主场景的在场角色，以及本轮未出场但近期和当前主线有关联的角色；忽略纯背景路人，跳过“旁白/系统/模拟器/群像舞台”等非人物容器名。',
  '2. 地点路径：',
  '   - 处于本轮主场景现场的角色，第二栏统一填 `在场`（结伴同行填 `同行` 也可）；若同在一片街区但已分头进入不同具体场所，分别写出各自场所路径。',
  '   - 场外角色结合当前时间、星期、天气、上一轮位置基线与常驻据点，按从大到小层级填写具体街区、车站或店铺标准路径（如 `东京都·新宿区·新宿东口一带·纪伊国屋书店新宿本店`），不要只填“家里”“学校”“公司”等指代词，也不要只写到市区町村大框；移动距离须与经过时间合拍，不要无故瞬移凑场。',
  '   - 仅当剧情明确失联或刻意留白悬念时，第二栏才填 `位置未明`。',
  '3. 状态尺度：第三栏用 1 句干净平实的现代白话写清角色此刻的行动、情绪或前文余波；场外角色按自身日常作息独立生活，不要替故事里登场的玩家角色做决定。',
  '4. 严格按以下格式输出并收尾，不要输出多余解释：',
  '',
  '<ljworld_cast>',
  '角色全名 | 地点路径 | 当前状态与动向',
  '</ljworld_cast>',
  '=== END ===',
].join('\n');

export const FAST_SEMANTIC_SYSTEM_PROMPT = [
  '你是发送前轻量语义快读助手。请结合【当前已确认故事时空】、【近期简短上下文】与【本地缩圈候选地点单】，快速消解【本轮玩家输入】中的模糊地点指代（如“回老地方”“去她住处附近”“去刚才说的书店”）以及特殊时间或天气说法（如“三天后”“下周六傍晚”“除夕夜”“圣诞夜”“两小时后”“架空或年号纪年折算”“雨停放晴”）。',
  '',
  '规则：',
  '1. 地点指代：如果【本轮玩家输入】指向【本地缩圈候选地点单】中的某处地点，在 `命中候选:` 填写对应编号（如 `P03`）；如果没有地点转移/指代，或候选单均不匹配，填 `无`。仅当玩家明确指向某真实具体街区或场所且不在候选单内时，才在 `补充地点路径:` 填写从大到小的标准路径（如 `东京都·台东区·浅草寺`），否则填 `无`。',
  '2. 时间折算：仅当【本轮玩家输入】含有相对时间跨度、节假日俗称、模糊时段推进或特殊纪年说法时，结合当前已确认故事日期、星期与钟点折算为标准公历时间（如 `12月12日 周六 17:30` 或 `19:00` 或 `12月31日 傍晚`）；若本轮无时间推进或已是直白公历时间，填 `无`。',
  '3. 天气折算：仅当【本轮玩家输入】明确提到天气变化（如“雨停放晴”“下起初雪”“下起大雨”）时，填简短标准天气词（如 `晴`、`多云`、`小雨`、`大雨`、`小雪`、`大雪`、`强风`）；否则填 `无`。',
  '4. 严禁编造玩家未提及的剧情，严格按以下纯文本块输出并收尾：',
  '',
  '=== FAST_SEMANTIC ===',
  '命中候选: 无',
  '补充地点路径: 无',
  '折算时间: 无',
  '折算天气: 无',
  '=== END ===',
].join('\n');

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
    return { ok: false, reason: 'empty', candidateCode: '', extraPlacePath: '', resolvedTime: '', resolvedWeather: '' };
  }
  if (!/===\s*END\s*===/iu.test(cleaned)) {
    return { ok: false, reason: 'missing_end', candidateCode: '', extraPlacePath: '', resolvedTime: '', resolvedWeather: '' };
  }
  const blockMatch = /===\s*FAST_SEMANTIC\s*===([\s\S]*?)===\s*END\s*===/iu.exec(cleaned);
  const body = blockMatch ? blockMatch[1] : cleaned.split(/===\s*END\s*===/iu)[0];

  let candidateCode = '';
  let extraPlacePath = '';
  let resolvedTime = '';
  let resolvedWeather = '';

  for (const rawLine of String(body || '').split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^[-*•]\s*/u, '');
    if (!line) continue;
    const m = /^(命中候选|候选编号|candidate|补充地点路径|补充地点|地点路径|折算时间|标准时间|时间折算|折算天气|天气折算)\s*[:：]\s*(.+)$/iu.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key.includes('候选') || key === 'candidate') {
      if (!isNoneValue(val)) {
        const codeMatch = /\b(P\d{2,3})\b/iu.exec(val);
        if (codeMatch) candidateCode = codeMatch[1].toUpperCase();
      }
    } else if (key.includes('地点')) {
      if (!isNoneValue(val)) {
        extraPlacePath = val.replace(/[（(][^（）()]*[）)]\s*$/u, '').trim();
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
    extraPlacePath,
    resolvedTime,
    resolvedWeather,
  };
}

function buildCastExtractionMessages({
  chat = [],
  targetFloorIndex = -1,
  castState = {},
  cardInfo = {},
  previousRows = [],
}) {
  const stageParts = [];
  if (castState.timeWeatherSummary) stageParts.push(`时间与天气：${castState.timeWeatherSummary}`);
  else if (castState.clockLabel) stageParts.push(`时间：${castState.clockLabel}`);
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
    const hHint = fmtSlotHint('住处', ac.home);
    if (hHint) anchorBits.push(hHint);
    const wHint = fmtSlotHint(ac.workKind || '单位', ac.workOrSchool);
    if (wHint) anchorBits.push(wHint);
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
    const loc = r.isPresent ? '在场' : r.isUnknown ? '位置未明' : (r.rawPath || r.placePath || r.shortLabel || '位置未明');
    return `- ${r.name} | ${loc}${r.status ? ` | ${r.status}` : ''}`;
  });

  const endIdx = targetFloorIndex >= 0 ? Math.min(chat.length - 1, targetFloorIndex) : chat.length - 1;
  const recentSlice = [];
  for (let i = endIdx; i >= 0 && recentSlice.length < 4; i--) {
    const msg = chat[i];
    if (!msg || msg.is_system) continue;
    const roleLabel = (msg.is_user === true || msg.role === 'user') ? '【玩家/推进】' : `【正文回复${i === endIdx ? '（本轮最新）' : ''}】`;
    const excerpt = cleanMessageExcerpt(msg.mes ?? msg.content ?? '', i === endIdx ? 1500 : 650);
    if (excerpt) recentSlice.unshift(`${roleLabel}\n${excerpt}`);
  }

  const userPayload = [
    '【当前已确认主场景与时间天气】',
    stageParts.join('\n'),
    '',
    '【核心登场角色与常驻据点参考】',
    charLines.length ? charLines.join('\n') : '（请直接从对话正文中识别实际登场的角色标准全名）',
    '',
    '【上一轮已知角色位置基线】',
    prevLines.length ? prevLines.join('\n') : '（暂无上一轮记录）',
    '',
    '【最近对话进展】',
    recentSlice.join('\n\n'),
  ].join('\n');

  return [
    { role: 'system', content: SUB_API_CAST_EXTRACT_PROMPT },
    { role: 'user', content: userPayload },
  ];
}

export function createSubApiCastExtractor({
  getContext,
  getStore,
  getEngine,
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
    if (!msg || msg.is_user === true || msg.role === 'user' || msg.is_system) return 'none';
    const mesText = String(msg.mes ?? msg.content ?? '');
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
        activeJob.swipeId !== currentSwipeIdOf(msg) || activeJob.text !== String(msg.mes ?? msg.content ?? '').trim()) cancelActive();
  }

  function findTargetAssistantFloor(chat, allowBeforeUser = false) {
    if (!Array.isArray(chat) || !chat.length) return -1;
    for (let i = chat.length - 1; i >= 0; i--) {
      const msg = chat[i];
      if (!msg || msg.is_system) continue;
      const isUser = msg.is_user === true || msg.role === 'user';
      if (isUser) {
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
    if (targetFloorIndex < 0 || !chat[targetFloorIndex]) return { status: 'no_assistant_floor' };

    const targetMsg = chat[targetFloorIndex];
    const targetSwipeId = currentSwipeIdOf(targetMsg);
    const mesText = String(targetMsg?.mes ?? targetMsg?.content ?? '').trim();
    if (!mesText) return { status: 'empty_floor' };

    if (!force && extractCastBlocks(mesText).length > 0 && parseLatestCastFromText(mesText).length > 0) {
      return { status: 'already_has_inline_tag', floorIndex: targetFloorIndex };
    }

    const chatId = currentChatKeyFromContext(ctx);
    const floorSig = computeAssistantFloorSignature(targetMsg);
    if (!floorSig) return { status: 'empty_floor' };

    if (!force && tracker?.getSubApiFloorSnapshot?.(targetFloorIndex, { chatId, floorSig })) {
      return { status: 'cached', floorIndex: targetFloorIndex };
    }

    if (!force && activeJob && activeJob.chatId === chatId && activeJob.floorIndex === targetFloorIndex && activeJob.floorSig === floorSig) {
      return activeJob.promise;
    }

    cancelActive();
    const serial = ++jobSerial;
    const abortController = new AbortController();
    const swMapKey = swipeKey(chatId, targetFloorIndex, targetSwipeId);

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
                mainPlace: sliceScene.place || null,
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
        const previousRows = tracker?.listPreviousFloorRows?.(targetFloorIndex, { chatId }) || [];
        const messages = buildCastExtractionMessages({
          chat,
          targetFloorIndex,
          castState,
          cardInfo,
          previousRows,
        });

        const slotResolved = resolveSubApiSlotConfig(settings, 'postReplyCast', ctx);
        const subCfg = slotResolved.config;
        if (abortController.signal.aborted) return { status: 'aborted' };
        const res = await sendSubApiRequest({
          context: getContext,
          config: subCfg,
          apiKey: slotResolved.apiKey,
          messages,
          maxTokens: Math.min(8192, Math.max(4096, Number(subCfg.maxTokens) || 4096)),
          temperature: Number.isFinite(Number(subCfg.temperature)) ? Number(subCfg.temperature) : 0.3,
          requireEndMarker: false,
          fetcher,
          customSender: senderOverride || customSender,
          signal: abortController.signal,
        });

        if (abortController.signal.aborted || serial !== jobSerial) {
          return { status: 'aborted' };
        }

        const rows = parseSubApiCastReply(res.text);

        // Verify target floor & swipe still match and were not deleted/regenerated/swiped while awaiting Sub-API
        const liveCtx = getContext?.() || {};
        const liveChatId = currentChatKeyFromContext(liveCtx);
        const liveMsg = liveCtx?.chat?.[targetFloorIndex];
        if (liveChatId !== chatId || !liveMsg || currentSwipeIdOf(liveMsg) !== targetSwipeId ||
            String(liveMsg.mes ?? liveMsg.content ?? '').trim() !== mesText) {
          return { status: 'stale_floor' };
        }

        // Section 12 MVU-style floor writeback: write <ljworld_cast> with internal objective note directly to floor & swipe tail
        const tagBlock = formatFloorCastTagBlock(rows, { includeInternalNote: true });
        let updatedSig = floorSig;
        if (writeToFloor && tagBlock) {
          const field = 'mes' in liveMsg || !('content' in liveMsg) ? 'mes' : 'content';
          const original = liveMsg[field], swipes = liveMsg.swipes, previousSwipe = swipes?.[targetSwipeId];
          const previousLength = swipes?.length, extra = liveMsg.extra, previousDisplay = extra?.display_text;
          upsertFloorMessageCastTag(liveMsg, tagBlock);
          const written = liveMsg[field], writtenSwipe = swipes?.[targetSwipeId], writtenDisplay = extra?.display_text;
          if (activeJob?.serial === serial) activeJob.text = written.trim();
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
          try { liveCtx.updateMessageBlock?.(targetFloorIndex, liveMsg, { rerenderMessage: true }); } catch {}
        }

        pendingSwipeMap.delete(swMapKey);
        await tracker?.recordSubApiFloorCast?.(targetFloorIndex, rows, { chatId, floorSig: updatedSig });
        onSwipeStateChange?.();

        const outcome = { status: 'updated', chatId, floorIndex: targetFloorIndex, swipeId: targetSwipeId, floorSig: updatedSig, rows, tagBlock };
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
    if (!msg) return { status: 'no_assistant_floor' };
    const chatId = currentChatKeyFromContext(ctx);
    const sw = currentSwipeIdOf(msg);
    const key = swipeKey(chatId, floorIndex, sw);
    if (pendingSwipeMap.get(key)?.status === 'generating' &&
        activeJob?.chatId === chatId && activeJob.floorIndex === floorIndex &&
        activeJob.floorSig === computeAssistantFloorSignature(msg)) return activeJob.promise;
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

    // A newly swiped or regenerated branch remains pending until the user selects it for positioning.
    if (meta?.requestType === 'swipe' || meta?.requestType === 'regenerate') {
      const ctx = getContext?.() || {};
      const settings = readSettings();
      if (settings.masterEnabled === false || settings.castTrackingEnabled === false || settings.castSourceMode !== 'sub_api') {
        return Promise.resolve({ status: 'disabled' });
      }
      const chat = Array.isArray(ctx.chat) ? ctx.chat : [];
      const targetFloorIndex = findTargetAssistantFloor(chat, false);
      if (targetFloorIndex < 0) return Promise.resolve({ status: 'no_assistant_floor' });
      const msg = chat[targetFloorIndex];
      const mesText = String(msg?.mes ?? msg?.content ?? '');
      if (extractCastBlocks(mesText).length > 0 && parseLatestCastFromText(mesText).length > 0) {
        return Promise.resolve({ status: 'already_has_inline_tag', floorIndex: targetFloorIndex });
      }
      cancelActive();
      const chatId = currentChatKeyFromContext(ctx);
      const sw = currentSwipeIdOf(msg);
      pendingSwipeMap.set(swipeKey(chatId, targetFloorIndex, sw), { status: 'pending', chatId, floorIndex: targetFloorIndex, swipeId: sw });
      onSwipeStateChange?.();
      return Promise.resolve({ status: 'pending_swipe_confirm', chatId, floorIndex: targetFloorIndex, swipeId: sw });
    }

    return extractForLatestFloor({ force: false, allowBeforeUser: false });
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
  for (const rp of castState?.recentPlaces || []) {
    if (rp?.entity) await pushCandidate({ entity: rp.entity, tag: '近期去过' });
  }

  // 2) Active cast current locations
  for (const ch of castState?.characters || []) {
    if (!ch || ch.isUnknown) continue;
    if (ch.placeEntity) {
      await pushCandidate({ entity: ch.placeEntity, tag: `${ch.name}当前所在` });
    } else if (ch.rawPath && !ch.isPresent) {
      await pushCandidate({ explicitPath: ch.rawPath, tag: `${ch.name}当前所在` });
    }
  }

  // 3) Character permanent anchors (住处 / 学校或工作 / 常去处, including storyName location aliases)
  for (const ac of castState?.anchoredCharacters || []) {
    const slots = [
      ac.home?.path ? { path: ac.home.path, tag: `${ac.name}住处`, storyName: ac.home.storyName, note: ac.home.note } : null,
      ac.workOrSchool?.path ? { path: ac.workOrSchool.path, tag: `${ac.name}${ac.workKind || '单位'}`, storyName: ac.workOrSchool.storyName, note: ac.workOrSchool.note } : null,
      ...(ac.hangouts || []).map(h => (h?.path ? { path: h.path, tag: `${ac.name}常去`, storyName: h.storyName, note: h.note } : null)),
    ].filter(Boolean);
    for (const sl of slots) {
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

  // 6) Local keyword recall on userText (surface/searchAliases only via catalog.activationCandidates or catalog.search)
  const cleanQuery = String(userText || '').replace(GEO_COMMENT_GLOBAL_RE, ' ').trim();
  if (cleanQuery && candidates.length < maxCandidates) {
    if (typeof catalog?.activationCandidates === 'function') {
      try {
        const recalled = await catalog.activationCandidates([cleanQuery]);
        for (const row of (recalled || []).slice(0, 6)) {
          if (!row || row.isAdministrative || row.isNavigation) continue;
          await pushCandidate({ entity: row, tag: '字面关联候选' });
          if (candidates.length >= maxCandidates) break;
        }
      } catch {}
    } else if (typeof catalog?.search === 'function' && cleanQuery.length <= 24) {
      try {
        const found = await catalog.search(cleanQuery, { limit: 6, exactFirst: true });
        for (const row of found || []) {
          if (!row || row.isAdministrative || row.isNavigation) continue;
          await pushCandidate({ entity: row, tag: '字面关联候选' });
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
    let idx = chat.length - 1;
    if (retry) {
      while (idx >= 0 && !(chat[idx]?.is_user === true || chat[idx]?.role === 'user')) idx--;
    }
    if (idx >= 0 && (chat[idx]?.is_user === true || chat[idx]?.role === 'user')) return idx;
    return -1;
  }

  async function runPreSend({
    chat = [],
    requestType = 'normal',
    userMessageConfirmed = false,
    settings: suppliedSettings = null,
    engine: suppliedEngine = null,
    timeoutMsOverride = null,
    senderOverride = null,
  } = {}) {
    const engine = suppliedEngine || getEngine?.();
    const storeData = getStore?.()?.read?.() || {};
    const settings = suppliedSettings || (engine?.normalizeSettings ? engine.normalizeSettings(storeData.livingJapanSettings) : (storeData.livingJapanSettings || {}));

    if (settings.masterEnabled === false || settings.preSendFastSemanticEnabled !== true || settings.skipUserLocationInput === true) {
      return { status: 'disabled' };
    }
    const retry = ['swipe', 'regenerate', 'continue'].includes(requestType);
    if (!retry && (requestType !== 'normal' || !userMessageConfirmed)) {
      return { status: 'skipped_type' };
    }

    const userIdx = findTargetUserIndex(chat, requestType);
    if (userIdx < 0) return { status: 'no_user_turn' };

    const rawMsg = chat[userIdx];
    const originalUserText = String(rawMsg?.mes ?? rawMsg?.content ?? '');
    const rawUserText = originalUserText.trim();
    if (!rawUserText || rawUserText.startsWith('/')) {
      return { status: 'passthrough_empty' };
    }

    const hasExplicitGeoComment = GEO_COMMENT_TEST_RE.test(rawUserText);
    const visibleWithoutGeo = rawUserText.replace(GEO_COMMENT_GLOBAL_RE, ' ').trim();
    if (hasExplicitGeoComment && !TIME_OR_WEATHER_CUE_RE.test(visibleWithoutGeo)) {
      return { status: 'passthrough_explicit_comment' };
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
      if (!c.semanticLines?.length) {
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

    // Cancel any previous lingering pre-send check
    if (activeRun) skipCurrent('superseded');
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
        let castState = tracker?.getState?.() || {};
        if (requestType === 'swipe' || requestType === 'regenerate') {
          if (Number.isInteger(castState.floorIndex) && castState.floorIndex >= userIdx) {
            castState = { ...castState, characters: [] };
          }
          if (typeof tracker?.resolveSceneForChat === 'function') {
            try {
              const priorSlice = chat.slice(0, userIdx);
              const sliceScene = await tracker.resolveSceneForChat(priorSlice);
              if (sliceScene) {
                castState = {
                  ...castState,
                  mainPlace: sliceScene.place || null,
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
        }
        const candidates = await buildLocalSemanticCandidates({
          userText: visibleWithoutGeo || rawUserText,
          castState,
          storeData,
          catalog,
          engine,
          maxCandidates: 24,
        });
        if (abortController.signal.aborted) return { status: 'aborted' };

        const confirmedParts = [];
        if (castState.timeWeatherSummary) confirmedParts.push(`当前故事时间与天气：${castState.timeWeatherSummary}`);
        else if (castState.clockLabel) confirmedParts.push(`当前故事时间：${castState.clockLabel}`);
        if (castState.hasMainStage) {
          confirmedParts.push(`当前故事地点：${castState.fullStageLabel || castState.mainLocationLabel}`);
        }

        const recentContext = [];
        for (let i = userIdx - 1; i >= 0 && recentContext.length < 2; i--) {
          const m = chat[i];
          if (!m || m.is_system) continue;
          const tag = (m.is_user === true || m.role === 'user') ? '上一轮玩家' : '上一轮正文';
          const ex = cleanMessageExcerpt(m.mes ?? m.content ?? '', 420);
          if (ex) recentContext.unshift(`[${tag}] ${ex}`);
        }

        const candidateTable = candidates.length
          ? candidates.map(c => `${c.code} | ${c.label} | ${c.metaTag || '地点'} | ${c.standardPath}`).join('\n')
          : '（当前暂无本地缩圈候选）';

        const promptBody = [
          '【当前已确认故事时空】',
          confirmedParts.length ? confirmedParts.join('\n') : '（尚未确认初始时间与地点）',
          '',
          '【近期简短上下文】',
          recentContext.length ? recentContext.join('\n') : '（首轮输入）',
          '',
          '【本地缩圈候选地点单】',
          candidateTable,
          '',
          '【本轮玩家输入】',
          visibleWithoutGeo || rawUserText,
        ].join('\n');

        const subCfg = slotResolved.config;
        const apiRes = await sendSubApiRequest({
          context: getContext,
          config: subCfg,
          apiKey: slotResolved.apiKey,
          messages: [
            { role: 'system', content: FAST_SEMANTIC_SYSTEM_PROMPT },
            { role: 'user', content: promptBody },
          ],
          maxTokens: Math.min(4096, Math.max(2048, Number(subCfg.maxTokens) || 2048)),
          temperature: 0.15,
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
          if (!resolvedPlacePath && parsed.extraPlacePath) {
            resolvedPlacePath = parsed.extraPlacePath;
            if (catalog) {
              try {
                const resolved = await resolveCastPlacePath(parsed.extraPlacePath, { catalog, engine, settings });
                if (resolved?.placeEntity?.id && !resolved.isUnknown) {
                  resolvedPlaceId = resolved.placeEntity.id;
                  resolvedPlacePath = await buildStandardAnchorPath(resolved.placeEntity, { catalog, data: engine?.data || {} }) || parsed.extraPlacePath;
                }
              } catch {}
            }
          }
        }

        if (abortController.signal.aborted) return { status: 'aborted' };
        const semanticLines = [];
        if (parsed.resolvedTime) semanticLines.push(`Time：${parsed.resolvedTime}`);
        if (parsed.resolvedWeather) semanticLines.push(`Weather：${parsed.resolvedWeather}`);
        if (resolvedPlacePath) semanticLines.push(`Location：${resolvedPlacePath}`);

        const latencyMs = Math.max(1, Date.now() - startedAt);
        if (!semanticLines.length) {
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
