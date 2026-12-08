// Living Japan Phase 2 · 独立作者制作台在线参谋、角色卡蓝灯常驻世界书与洁净无历史批跑引擎 (src/workbench-copilot.js)
// 1. 复用酒馆 ConnectionManagerRequestService / ChatCompletionService / TextCompletionService 走同通道独立后台请求；
//    绝不写入主聊天楼层 (context.chat)，绝不触发正则脚本、总结器或 {{livingjapan}} 宏展开。
// 2. 经 POST /api/worldinfo/list|get|edit 读取角色卡蓝色常驻世界书 (constant === true && !disable) 与审后写入工坊独立世界书。
// 3. 严格限缩 AI 视野：0 字节本地资料包正文泄露（仅发送目录标题名与已勾标题名）。
// 4. 待写目标清单分批洁净无历史自动生产（每次 1~3 项全新无历史请求，绝不携带前序批次已生成的过往正文）。

import { withFileWriteLock } from './file-write-lock.js';
import {
  cleanLabelField,
  cleanProseBody,
  parseDelimitedBlocks,
  parseChecklistLines,
  formatChecklistLines,
  parseSurveyEvalResponse,
  parseSummaryDraftResponse,
  SAMPLE_DELIMITED_TEMPLATE,
} from './workbench-protocol.js';
import {
  normalizeSubApiPresets,
  readSubApiPresetKey,
  sendSubApiRequest,
} from './sub-api-client.js';

export const SWEET_SPOT_TOKEN_LIMIT = 50000;

/**
 * Estimates token usage for CJK + ASCII mixed text without async roundtrips.
 */
export function estimateTextTokens(text = '') {
  const s = String(text || '');
  if (!s) return 0;
  let cjkCount = 0;
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) > 0x02ff) cjkCount += 1;
  }
  const asciiCount = s.length - cjkCount;
  return Math.max(1, Math.round(cjkCount * 1.15 + asciiCount * 0.3));
}

export function computeCopilotTokenBudget({
  mountCharWorldbook = true,
  charBlueEntries = [],
  mountWorkshopWorldbook = true,
  workshopSummaryEntries = [],
  worldNotes = '',
  draftPlacesCount = 0,
  pickedTitlesCount = 0,
} = {}) {
  const charTokens = mountCharWorldbook
    ? (charBlueEntries || []).filter(e => e?.checked !== false).reduce((sum, e) => sum + (Number(e.tokens) || estimateTextTokens(e.content)), 0)
    : 0;
  const summaryTokens = mountWorkshopWorldbook
    ? (workshopSummaryEntries || []).filter(e => e?.checked !== false).reduce((sum, e) => sum + (Number(e.tokens) || estimateTextTokens(e.content)), 0)
    : 0;
  const fixedRuleAndTreeTokens = 650 + estimateTextTokens(worldNotes) + draftPlacesCount * 22 + pickedTitlesCount * 16;
  const totalTokens = charTokens + summaryTokens + fixedRuleAndTreeTokens;
  return {
    charTokens,
    summaryTokens,
    totalTokens,
    sweetSpotLimit: SWEET_SPOT_TOKEN_LIMIT,
    overSweetSpot: totalTokens > SWEET_SPOT_TOKEN_LIMIT,
  };
}

export function defaultWorkshopWorldbookName(draftTitle = '') {
  const clean = String(draftTitle || '')
    .replace(/[《》<>:"/\\|?*\x00-\x1f]/gu, '')
    .trim() || '新建舞台作品';
  return `【LJ工坊】${clean}_阶段总结`;
}

function looksLikeSearchModel(label = '') {
  return /search|perplexity|sonar|grounding|online|联网|gemini/iu.test(String(label || ''));
}

/**
 * Lists available SillyTavern connection profiles + active main API fallback.
 */
export function listCopilotConnectionProfiles(context, settings = null) {
  const out = [];
  const hasSharedPool = Boolean(settings && typeof settings === 'object' && Array.isArray(settings.subApiPresets));
  if (hasSharedPool) {
    const presets = normalizeSubApiPresets(settings.subApiPresets, settings.subApi);
    for (const p of presets) {
      if (!p.url && presets.length === 1 && !p.model) continue;
      out.push({
        id: `custom:${p.id}`,
        name: `★ ${p.name}${p.model ? ` · ${p.model}` : ''}`,
        api: 'custom_direct',
        model: p.model || '',
        preset: '',
        searchHint: looksLikeSearchModel(p.model),
        webSearchEnabled: false,
      });
    }
  }
  const activeApi = context?.mainApi || 'openai';
  const oaiSettings = context?.chatCompletionSettings || {};
  const activeModel = context?.getChatCompletionModel?.()
    || oaiSettings.openai_model
    || oaiSettings.claude_model
    || oaiSettings.google_model
    || oaiSettings.openrouter_model
    || oaiSettings.custom_model
    || '';
  const activeWebSearch = Boolean(oaiSettings.enable_web_search);

  if (!hasSharedPool) {
    out.push({
      id: '__active__',
      name: `跟随酒馆当前主通道${activeModel ? `（${activeModel}）` : ''}`,
      api: activeApi,
      model: activeModel,
      preset: context?.getPresetManager?.(activeApi)?.getSelectedPresetName?.() || '',
      searchHint: activeWebSearch || looksLikeSearchModel(activeModel),
      webSearchEnabled: activeWebSearch,
    });
  }

  let selectedProfileId = out[0]?.id || '__active__';
  try {
    const cm = context?.ConnectionManagerRequestService;
    const disabled = context?.extensionSettings?.disabledExtensions?.includes?.('connection-manager');
    if (cm && !disabled && typeof cm.getSupportedProfiles === 'function') {
      const profiles = cm.getSupportedProfiles() || [];
      const currentSelected = context?.extensionSettings?.connectionManager?.selectedProfile || '';
      for (const p of profiles) {
        if (!p?.id) continue;
        const searchHint = looksLikeSearchModel(`${p.name || ''} ${p.model || ''} ${p.preset || ''}`);
        const entryId = hasSharedPool ? `st_profile:${p.id}` : p.id;
        out.push({
          id: entryId,
          name: `${hasSharedPool ? '🔗 ' : ''}${p.name || p.id}${p.model ? ` · ${p.model}` : ''}`,
          api: p.api || 'openai',
          model: p.model || '',
          preset: p.preset || '',
          searchHint,
          webSearchEnabled: false,
        });
        if (!hasSharedPool && currentSelected && p.id === currentSelected) {
          selectedProfileId = entryId;
        } else if (hasSharedPool && !out[0]) {
          selectedProfileId = entryId;
        }
      }
    }
  } catch {
    // Connection Manager unavailable or unconfigured
  }

  if (hasSharedPool) {
    const bound = String(settings?.subApiBindings?.authorWorkbench || '').trim();
    if (bound && out.some(p => p.id === bound)) {
      selectedProfileId = bound;
    } else if (out.length) {
      selectedProfileId = out[0].id;
    } else {
      out.push({
        id: '__active__',
        name: `酒馆当前连接${activeModel ? `（${activeModel}）` : ''}`,
        api: activeApi,
        model: activeModel,
        preset: '',
        searchHint: activeWebSearch || looksLikeSearchModel(activeModel),
        webSearchEnabled: activeWebSearch,
      });
      selectedProfileId = '__active__';
    }
  }

  return { profiles: out, defaultProfileId: selectedProfileId };
}

/**
 * Sends a completely isolated background LLM request over the user's SillyTavern connection channel.
 * - Never appends to `context.chat` or touches DOM chat floors
 * - Never triggers chat regex scripts, summarizers, or `{{livingjapan}}` macro expansion
 */
export async function sendIndependentCopilotRequest({
  context,
  settings = null,
  customSender = null,
  profileId = '__active__',
  messages = [],
  maxTokens = 2800,
  includePreset = false,
  stream = true,
  enableWebSearch = undefined,
  signal = null,
  onStream = null,
} = {}) {
  const normalizedMessages = (Array.isArray(messages) ? messages : [{ role: 'user', content: String(messages || '') }])
    .filter(m => m && String(m.content || '').trim())
    .map(m => ({ role: m.role || 'user', content: String(m.content) }));

  if (!normalizedMessages.length) {
    throw new Error('发送内容为空，请先输入指令或勾选待写目标。');
  }

  const rawProfileStr = String(profileId || '__active__').trim();
  if (!customSender && rawProfileStr.startsWith('custom:')) {
    const pid = rawProfileStr.slice('custom:'.length).trim();
    const presets = normalizeSubApiPresets(settings?.subApiPresets, settings?.subApi);
    const preset = presets.find(p => p.id === pid) || presets[0];
    try {
      const res = await sendSubApiRequest({
        context,
        config: {
          mode: 'custom_direct',
          presetId: preset.id,
          url: preset.url,
          model: preset.model,
          maxTokens: Math.max(Number(maxTokens) || 2800, Number(preset.maxTokens) || 4096),
          temperature: preset.temperature ?? 0.35,
          borrowPresetFrame: Boolean(includePreset || preset.borrowPresetFrame),
        },
        apiKey: readSubApiPresetKey(preset.id),
        messages: normalizedMessages,
        stream: Boolean(stream),
        onProgress: info => onStream?.(info.rawPartialText || info.partialText || ''),
        requireEndMarker: false,
        signal,
      });
      return { content: res.text, reasoning: res.reasoningText || '', aborted: Boolean(signal?.aborted) };
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') {
        return { content: '', reasoning: '', aborted: true };
      }
      throw err;
    }
  }

  const resolvedProfileId = rawProfileStr.startsWith('st_profile:')
    ? rawProfileStr.slice('st_profile:'.length).trim()
    : rawProfileStr;

  const overridePayload = {};
  if (enableWebSearch !== undefined) {
    overridePayload.enable_web_search = Boolean(enableWebSearch);
  }

  let rawResult;
  try {
    if (typeof customSender === 'function') {
      rawResult = await customSender({
        profileId: resolvedProfileId,
        messages: normalizedMessages,
        maxTokens,
        includePreset,
        stream,
        enableWebSearch,
        signal,
      });
    } else if (resolvedProfileId && resolvedProfileId !== '__active__' && context?.ConnectionManagerRequestService?.sendRequest) {
      rawResult = await context.ConnectionManagerRequestService.sendRequest(
        resolvedProfileId,
        normalizedMessages,
        maxTokens,
        {
          stream,
          signal,
          extractData: true,
          includePreset: Boolean(includePreset),
          includeInstruct: true,
        },
        overridePayload,
      );
    } else if (context?.mainApi === 'textgenerationwebui' && context?.TextCompletionService?.processRequest) {
      const presetName = includePreset ? context?.getPresetManager?.('textgenerationwebui')?.getSelectedPresetName?.() : undefined;
      const instructName = context?.powerUserSettings?.instruct?.enabled ? context?.powerUserSettings?.instruct?.preset : undefined;
      rawResult = await context.TextCompletionService.processRequest(
        {
          stream,
          prompt: normalizedMessages,
          max_tokens: maxTokens,
          model: context?.textCompletionSettings?.model,
          api_type: context?.textCompletionSettings?.type,
          ...overridePayload,
        },
        { presetName, instructName },
        true,
        signal,
      );
    } else if (context?.ChatCompletionService?.processRequest) {
      const oai = context.chatCompletionSettings || {};
      const source = oai.chat_completion_source;
      if (!source) {
        throw new Error('酒馆当前尚未配置聊天模型通道（Chat Completion Source），请先在酒馆连接面板选好模型或使用「复制组装提示词」。');
      }
      const model = context.getChatCompletionModel?.()
        || oai.openai_model
        || oai.claude_model
        || oai.google_model
        || oai.openrouter_model
        || oai.custom_model;
      const presetName = includePreset ? context.getPresetManager?.('openai')?.getSelectedPresetName?.() : undefined;
      rawResult = await context.ChatCompletionService.processRequest(
        {
          stream,
          messages: normalizedMessages,
          max_tokens: maxTokens,
          model,
          chat_completion_source: source,
          custom_url: oai.custom_url,
          vertexai_region: oai.vertexai_region,
          reverse_proxy: oai.reverse_proxy,
          proxy_password: oai.proxy_password,
          custom_prompt_post_processing: oai.custom_prompt_post_processing,
          enable_web_search: enableWebSearch !== undefined ? Boolean(enableWebSearch) : Boolean(oai.enable_web_search),
          ...overridePayload,
        },
        { presetName },
        true,
        signal,
      );
    } else if (context?.ConnectionManagerRequestService?.sendRequest) {
      const selected = context?.extensionSettings?.connectionManager?.selectedProfile;
      if (!selected) {
        throw new Error('当前未检测到可用的酒馆 API 连接配置，请先在酒馆顶栏连接 API，或使用左侧「一键复制组装提示词」。');
      }
      rawResult = await context.ConnectionManagerRequestService.sendRequest(
        selected,
        normalizedMessages,
        maxTokens,
        { stream, signal, extractData: true, includePreset: Boolean(includePreset), includeInstruct: true },
        overridePayload,
      );
    } else {
      throw new Error('当前环境未挂载酒馆后台请求服务（可在真酒馆中连接模型，或使用「一键复制组装提示词」）。');
    }
  } catch (err) {
    if (signal?.aborted || err?.name === 'AbortError' || err?.cause?.name === 'AbortError') {
      return { content: '', reasoning: '', aborted: true };
    }
    throw err;
  }

  // Handle streaming AsyncGenerator factory `() => AsyncGenerator<{ text, state }>`
  if (typeof rawResult === 'function') {
    let latestText = '';
    let latestReasoning = '';
    try {
      for await (const chunk of rawResult()) {
        if (signal?.aborted) {
          return { content: latestText, reasoning: latestReasoning, aborted: true };
        }
        if (typeof chunk === 'string') {
          latestText = chunk;
        } else if (chunk && typeof chunk === 'object') {
          if (typeof chunk.text === 'string') latestText = chunk.text;
          else if (typeof chunk.content === 'string') latestText += chunk.content;
          if (chunk.state?.reasoning) latestReasoning = chunk.state.reasoning;
        }
        onStream?.(latestText);
      }
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') {
        return { content: latestText, reasoning: latestReasoning, aborted: true };
      }
      throw err;
    }
    return { content: latestText, reasoning: latestReasoning, aborted: Boolean(signal?.aborted) };
  }

  if (typeof rawResult === 'string') {
    onStream?.(rawResult);
    return { content: rawResult, reasoning: '', aborted: false };
  }

  const content = String(rawResult?.content ?? rawResult?.text ?? '');
  onStream?.(content);
  return {
    content,
    reasoning: String(rawResult?.reasoning ?? ''),
    aborted: false,
  };
}

// ============================================================================
// Worldbook Read (Blue-light constant === true && !disable) & Approved Writeback
// ============================================================================

function buildHeaders(context) {
  return {
    'Content-Type': 'application/json',
    ...(context?.getRequestHeaders?.() || {}),
  };
}

export function resolveActiveCharacterWorldbookName(context) {
  if (!context) return '';
  const chid = context.characterId;
  const charObj = chid !== undefined && chid !== null ? context.characters?.[chid] : null;
  return String(charObj?.data?.extensions?.world || '').trim();
}

export async function loadAvailableWorldbooks({ context, fetcher = globalThis.fetch } = {}) {
  try {
    const res = await fetcher('/api/worldinfo/list', {
      method: 'POST',
      headers: buildHeaders(context),
      body: JSON.stringify({}),
    });
    if (res.ok) {
      const list = await res.json();
      if (Array.isArray(list)) {
        const mapped = list
          .map(item => {
            if (typeof item === 'string') {
              const s = item.trim();
              return { name: s, displayName: s };
            }
            return {
              name: String(item?.file_id || item?.name || '').trim(),
              displayName: String(item?.name || item?.file_id || '').trim(),
            };
          })
          .filter(x => x.name);
        if (mapped.length) return mapped;
      }
    }
  } catch {}
  const fallbackNames = context?.getWorldInfoNames?.() || context?.worldNames || [];
  return (Array.isArray(fallbackNames) ? fallbackNames : []).map(n => ({ name: String(n).trim(), displayName: String(n).trim() })).filter(x => x.name);
}

/**
 * Reads a SillyTavern World Info book via `POST /api/worldinfo/get` and returns ONLY
 * `constant === true && !disable` blue-light entries by default.
 */
export async function readWorldbookConstantEntries({
  bookName,
  context,
  fetcher = globalThis.fetch,
  previousCheckedMap = null,
} = {}) {
  const cleanName = String(bookName || '').trim();
  if (!cleanName) {
    return { bookName: '', exists: false, entries: [], totalEntries: 0, skippedCount: 0 };
  }
  try {
    const res = await fetcher('/api/worldinfo/get', {
      method: 'POST',
      headers: buildHeaders(context),
      body: JSON.stringify({ name: cleanName }),
    });
    if (!res.ok) {
      return { bookName: cleanName, exists: false, entries: [], totalEntries: 0, skippedCount: 0 };
    }
    const data = await res.json();
    const rawEntries = Object.values(data?.entries || {}).filter(Boolean);
    const constantEntries = [];
    let skippedCount = 0;

    for (const e of rawEntries) {
      if (e.constant === true && !e.disable) {
        const uidKey = String(e.uid ?? constantEntries.length);
        const content = String(e.content || '').trim();
        const title = String(e.comment || (Array.isArray(e.key) ? e.key.filter(Boolean).join('、') : '') || `常驻条目 #${uidKey}`).trim();
        constantEntries.push({
          uid: e.uid ?? constantEntries.length,
          title,
          content,
          tokens: Math.max(20, estimateTextTokens(`${title}\n${content}`)),
          checked: previousCheckedMap instanceof Map && previousCheckedMap.has(uidKey)
            ? Boolean(previousCheckedMap.get(uidKey))
            : true,
        });
      } else {
        skippedCount += 1;
      }
    }

    return {
      bookName: cleanName,
      exists: rawEntries.length > 0 || Boolean(data && typeof data === 'object' && 'entries' in data),
      entries: constantEntries,
      totalEntries: rawEntries.length,
      skippedCount,
    };
  } catch {
    return { bookName: cleanName, exists: false, entries: [], totalEntries: 0, skippedCount: 0 };
  }
}

/**
 * Writes a human-reviewed & approved stage summary entry into an independent Workshop World Info book
 * via `POST /api/worldinfo/edit` (never called automatically without human click!).
 */
export async function commitStageSummaryToWorldbook({
  bookName,
  entryTitle,
  entryBody,
  context,
  fetcher = globalThis.fetch,
} = {}) {
  const cleanBook = cleanLabelField(bookName);
  const cleanTitle = cleanLabelField(entryTitle);
  const cleanBody = cleanProseBody(entryBody);
  if (!cleanBook) throw new Error('请填写要写入的独立世界书名称。');
  if (!cleanTitle) throw new Error('请填写阶段总结标题。');
  if (!cleanBody) throw new Error('阶段总结正文不能为空。');

  return withFileWriteLock('worldbook:' + cleanBook, () =>
    appendStageSummaryEntry(cleanBook, cleanTitle, cleanBody, context, fetcher));
}

async function appendStageSummaryEntry(cleanBook, cleanTitle, cleanBody, context, fetcher) {
  // LJ58-WORKSHOP-APPEND: edit replaces the entire book. Only append after a successful read or explicit absence.
  const getRes = await fetcher('/api/worldinfo/get', {
    method: 'POST',
    headers: buildHeaders(context),
    body: JSON.stringify({ name: cleanBook }),
  });
  if (!getRes.ok && getRes.status !== 404) {
    throw new Error(`未能读取目标世界书（HTTP ${getRes.status}），本次总结仍在制作台。`);
  }
  const bookData = getRes.status === 404 ? { entries: {} } : await getRes.json();
  if (!bookData?.entries || typeof bookData.entries !== 'object' || Array.isArray(bookData.entries)) {
    throw new Error('目标世界书的条目格式无法读取，本次总结仍在制作台。');
  }

  const existingUids = Object.entries(bookData.entries)
    .flatMap(([key, entry]) => [Number(key), Number(entry?.uid)])
    .filter(n => Number.isInteger(n) && n >= 0);
  const nextUid = existingUids.length ? Math.max(...existingUids) + 1 : 0;

  bookData.entries[String(nextUid)] = {
    uid: nextUid,
    key: [],
    keysecondary: [],
    comment: cleanTitle,
    content: cleanBody,
    constant: true,
    vectorized: false,
    selective: true,
    selectiveLogic: 0,
    addMemo: true,
    order: 100,
    position: 0,
    disable: false,
    excludeRecursion: false,
    preventRecursion: false,
    delayUntilRecursion: false,
    probability: 100,
    useProbability: true,
    depth: 4,
    group: '',
    groupOverride: false,
    groupWeight: 100,
    scanDepth: null,
    caseSensitive: null,
    matchWholeWords: null,
    useGroupScoring: null,
    automationId: '',
    role: null,
    sticky: 0,
    cooldown: 0,
    delay: 0,
    displayIndex: nextUid,
  };

  const editRes = await fetcher('/api/worldinfo/edit', {
    method: 'POST',
    headers: buildHeaders(context),
    body: JSON.stringify({ name: cleanBook, data: bookData }),
  });
  if (!editRes.ok) {
    const errText = await editRes.text().catch(() => '');
    throw new Error(`写入世界书失败（HTTP ${editRes.status}）${errText ? `：${errText}` : ''}`);
  }

  try {
    await context?.saveWorldInfo?.(cleanBook, bookData, true);
    await context?.updateWorldInfoList?.();
  } catch {}

  return {
    ok: true,
    bookName: cleanBook,
    uid: nextUid,
    entryCount: Object.keys(bookData.entries).length,
  };
}

// ============================================================================
// Zero-Prose-Leakage & Stateless Batch Prompt Builders
// ============================================================================

function formatCheckedLoreSystemSection({ mountCharWorldbook = true, blueEntries = [], mountWorkshopWorldbook = true, workshopSummaryEntries = [] }) {
  const sections = [];
  if (mountCharWorldbook) {
    for (const e of blueEntries || []) {
      if (e && e.checked !== false && String(e.content || '').trim()) {
        sections.push(`[角色卡常驻设定 · ${e.title}]\n${String(e.content).trim()}`);
      }
    }
  }
  if (mountWorkshopWorldbook) {
    for (const e of workshopSummaryEntries || []) {
      if (e && e.checked !== false && String(e.content || '').trim()) {
        sections.push(`[工坊已审阶段总结 · ${e.title}]\n${String(e.content).trim()}`);
      }
    }
  }
  return sections.join('\n\n');
}

/**
 * Extracts ONLY spatial directory titles (0 bytes of place `body`, `summary`, or `exclusiveEntries`!).
 */
export function buildTitlesOnlySpatialTree(places = []) {
  const list = Array.isArray(places) ? places : [];
  const byId = new Map(list.map(p => [p.id, p]));
  return list.slice(0, 100).map(p => {
    const parent = p.parentId ? byId.get(p.parentId) : null;
    const label = cleanLabelField(p.name) || p.id;
    const type = cleanLabelField(p.type || p.category || '');
    return `- ${label}${type ? `（${type}）` : ''}${p.hasSubMap ? ' [含子平面图]' : ''}${parent ? ` ← 上级：${cleanLabelField(parent.name) || parent.id}` : ' ← 顶层'}`;
  });
}

/**
 * Survey Evaluation Request: receives ONLY pack directory titles (0 bytes of local pack prose!).
 */
export function buildSurveyEvalMessages({
  draft,
  themes = [],
  scaleLabel = '中型舞台（10～35 处点位与切片）',
  customIdea = '',
  worldNotes = '',
  mountCharWorldbook = true,
  blueEntries = [],
  mountWorkshopWorldbook = true,
  workshopSummaryEntries = [],
  availablePacks = [],
} = {}) {
  const loreText = formatCheckedLoreSystemSection({ mountCharWorldbook, blueEntries, mountWorkshopWorldbook, workshopSummaryEntries });
  const packCatalogLines = (availablePacks || []).slice(0, 48).map(p =>
    `- ${p.category} | ${p.id} | ${cleanLabelField(p.title)}${p.badge ? `（${cleanLabelField(p.badge)}）` : ''}`,
  );

  const systemContent = [
    '你是 Living Japan 作者独立制作台的空间架构参谋。',
    '你的任务是根据作者填写的开局问卷与常驻世界观，完成三件事：',
    '1. 判断推荐包形态（`board-addon` 挂靠现有城市母底图，或 `standalone-board` 物理隔离现代四万店铺的独立地区块）；',
    '2. 仅根据下方「本机已装资料目录标题清单」（你看不到任何本地词条正文），挑出 1～3 个最值得作者点开审阅勾选的现成资料包；',
    '3. 拟定一份轻量、结构清晰的「待写目标清单」（每行只写类别、名称、上级归属、一句话切入点，不要在评估阶段一口气长篇堆砌全部正文）。',
    worldNotes.trim() ? `\n【文风与世界观底线】\n${worldNotes.trim()}` : '',
    loreText ? `\n【常驻世界观底座】\n${loreText}` : '',
  ].filter(Boolean).join('\n');

  const userContent = [
    `## 作者开局立项问卷`,
    `- 暂定作品名：${draft?.title || '《新建舞台作品》'}`,
    `- 勾选题材倾向：${themes.length ? themes.join(' ＋ ') : '未限定'}`,
    `- 作者当前包形态选择：${draft?.packKind || 'board-addon'}`,
    `- 预估体量规模：${scaleLabel}`,
    customIdea.trim() ? `- 作者自定义设定补充：${customIdea.trim()}` : '',
    '',
    `## 本机可挑拣现成资料包目录标题（仅目录名，不含正文）`,
    packCatalogLines.length ? packCatalogLines.join('\n') : '- official-mat | off-tn | 官方通用词条库（天气与四季 / 场馆 / 节庆）',
    '',
    `## 请严格按以下零转义纯文本标签格式返回（不要输出 JSON 或代码块外壳）：`,
    `=== EVAL ===`,
    `PACK_KIND: board-addon 或 standalone-board`,
    `SUMMARY: 用 2～3 句自然中文给出架构建议与分层思路`,
    `PICK_PACK: 通道名(official-mat/region-poi/author-work/personal-save) | 目录ID或标题 | 一句话推荐查阅理由`,
    `=== CHECKLIST ===`,
    `- [ ] PLACE | 顶层或子容器名称 | 顶层（或上级名） | 一句话空间定位与切入点`,
    `- [ ] PLACE | 具体场所或房间名 | 所属上级名称 | 一句话材质动线切入点`,
    `- [ ] SLICE | 专属条件场景名·后台备注 | 所属地点名称 | 时段或天气触发条件与切入点`,
    `- [ ] MAT | 本包通用词条名 | TN或IN或EX或EV·支系名 | 适用范围与环境质感切入点`,
    `=== END_EVAL ===`,
  ].filter(Boolean).join('\n');

  return [
    { role: 'system', content: systemContent },
    { role: 'user', content: userContent },
  ];
}

/**
 * Stateless Checklist Batch Request (`carryPriorProse === false` IRON LAW):
 * - Carries ONLY: fixed rules + checked blue-light worldbooks + titles-only spatial tree + current 1~3 checklist rows.
 * - NEVER carries `aiChatHistory`, NEVER carries prior batches' generated prose, NEVER carries existing `place.body`!
 */
export function buildStatelessChecklistBatchMessages({
  draft,
  worldNotes = '',
  mountCharWorldbook = true,
  blueEntries = [],
  mountWorkshopWorldbook = true,
  workshopSummaryEntries = [],
  pickedTitles = [],
  batchRows = [],
} = {}) {
  const rows = (batchRows || []).slice(0, 3);
  if (!rows.length) {
    throw new Error('当前批次没有待生成的目标项。');
  }

  const loreText = formatCheckedLoreSystemSection({ mountCharWorldbook, blueEntries, mountWorkshopWorldbook, workshopSummaryEntries });
  const treeLines = buildTitlesOnlySpatialTree(draft?.places || []);
  const cleanPickedTitles = (pickedTitles || []).map(t => cleanLabelField(t)).filter(Boolean).slice(0, 50);

  const systemContent = [
    '你是 Living Japan 舞台空间与环境词条执笔参谋。',
    '请严格遵守以下写作与格式铁律：',
    '1. 唯一采用零转义纯文本定界块协议：`=== ITEM: PLACE | SLICE | MAT ===` 起头，键值行写元信息，`=== BODY ===` 下方直出自然中文多段纯文本正文，`=== END ===` 收尾；严禁输出 JSON、SQL 或 Markdown 代码块围栏。',
    '2. 命名规范：`NAME` 写自然中文表面名；外文或日文原名仅写入 `ORIG` 留档（绝不混入搜索名）；专属切片与词条 `TITLE` 可用 `短标题·后台备注`。',
    '3. 环境白描质感：写清场所身份、整体轮廓、入口动线、材质肌理、照明与声响细节；禁写空洞抒情套话、广告语或具体剧情台词。若当前通道支持联网搜索，对现实街区与场馆请先核实方位与空间特征。',
    worldNotes.trim() ? `\n【本项目文风与世界观底线】\n${worldNotes.trim()}` : '',
    loreText ? `\n【常驻世界观底座】\n${loreText}` : '',
  ].filter(Boolean).join('\n');

  const userContent = [
    `## 当前作品工程骨架（洁净无历史单批模式 · 不含过往正文）`,
    `- 作品名称：${draft?.title || '《未命名作品》'}`,
    `- 包形态：${draft?.packKind === 'standalone-board' ? 'standalone-board（独立地区块）' : `board-addon（补充包 · 目标底图 ${draft?.mapId || 'japan'}）`}`,
    '',
    `## 已有空间目录标题树（仅用于对齐 PARENT 上级名称与防重名）`,
    treeLines.length ? treeLines.join('\n') : '- （当前尚无已导入地点，若目标含顶层容器请先建顶层）',
    cleanPickedTitles.length ? `\n## 已勾选参考素材标题（仅标题）\n${cleanPickedTitles.map(t => `- ${t}`).join('\n')}` : '',
    '',
    `## 本批唯一待生成目标（共 ${rows.length} 项，请逐项完整输出 === ITEM === 定界块）`,
    rows.map((r, idx) => `${idx + 1}. 类别：${r.kind} ｜ 名称：${r.name} ｜ 上级/支系：${r.parent || '顶层'} ｜ 切入点：${r.brief || '按舞台设定展开空间细节'}`).join('\n'),
    '',
    '标准定界块格式参考（注意 PLACE 若作为包含下属房间的楼层/园区平面容器，请加一行 `SUBMAP: true`）：',
    SAMPLE_DELIMITED_TEMPLATE,
  ].filter(Boolean).join('\n');

  return [
    { role: 'system', content: systemContent },
    { role: 'user', content: userContent },
  ];
}

/**
 * Independent Copilot Discussion Turn (used for planning checklist, discussing layout, or single-item drafting).
 */
export function buildDiscussionTurnMessages({
  draft,
  worldNotes = '',
  mountCharWorldbook = true,
  blueEntries = [],
  mountWorkshopWorldbook = true,
  workshopSummaryEntries = [],
  pickedTitles = [],
  checklist = [],
  targetNode = null,
  chatHistory = [],
  userMessage = '',
  taskKind = '',
} = {}) {
  const loreText = formatCheckedLoreSystemSection({ mountCharWorldbook, blueEntries, mountWorkshopWorldbook, workshopSummaryEntries });
  const treeLines = buildTitlesOnlySpatialTree(draft?.places || []);
  const cleanPickedTitles = (pickedTitles || []).map(t => cleanLabelField(t)).filter(Boolean).slice(0, 40);
  const pendingRows = (checklist || []).filter(r => !r.done).slice(0, 30);

  const taskQuickPrompts = {
    'tree-pack': '请结合当前设定，帮我规划 3～6 个空间层级节点（楼层容器加 `SUBMAP: true`），直接按 `=== ITEM: PLACE ===` 纯文本块输出。',
    'place-batch': targetNode
      ? `请围绕当前聚焦地点「${targetNode.name}」扩写完整常驻环境正文与一句话简介，按 \`=== ITEM: PLACE ===\` 输出。`
      : '请为当前舞台生成 2～3 个核心具名地点的简介与常驻正文，按 `=== ITEM: PLACE ===` 输出。',
    'slice-batch': targetNode
      ? `请为地点「${targetNode.name}」补充 2～3 条不同时段或天气的专属条件词条，按 \`=== ITEM: SLICE ===\`（PARENT: ${targetNode.name}）输出。`
      : '请补充 2～3 条特定时段/天气的专属条件切片，按 `=== ITEM: SLICE ===` 输出。',
    'general-mat': '请为本作品生成 2 篇通用背景词条（可选 TN/IN/EX/EV），按 `=== ITEM: MAT ===` 输出。',
    'plan-checklist': '请帮我增补或优化「待写目标清单」，每行按 `- [ ] PLACE|SLICE|MAT | 名称 | 上级归属 | 一句话切入点` 输出，暂不展开长正文。',
  };

  const finalUserText = String(userMessage || '').trim() || taskQuickPrompts[taskKind] || taskQuickPrompts['place-batch'];

  const systemContent = [
    '你是 Living Japan 作者工作台的独立共创参谋（本对话运行于独立工作内存，不会写入主聊天楼层）。',
    '- 当作者与你商量架构或排期时：用简明自然中文回答；若需新增待写排期，可在回复末尾附上 `=== CHECKLIST ===` 与 `- [ ] PLACE|SLICE|MAT | 名称 | 上级归属 | 一句话切入点` 行。',
    '- 当作者要求直接生成或扩写地点、专属切片、通用词条时：统一使用零转义 `=== ITEM: PLACE | SLICE | MAT ===` + `=== BODY ===` + `=== END ===` 纯文本定界块（禁用 JSON / SQL），工作台会自动提取进右侧待导入草稿台供作者改字。',
    worldNotes.trim() ? `\n【文风与世界观底线】\n${worldNotes.trim()}` : '',
    loreText ? `\n【常驻世界观底座】\n${loreText}` : '',
    `\n【当前工程骨架（仅目录标题，0 字本地包正文）】\n作品：${draft?.title || '《未命名作品》'}（${draft?.packKind || 'board-addon'}）`,
    treeLines.length ? `已有节点：\n${treeLines.join('\n')}` : '已有节点：（尚无）',
    cleanPickedTitles.length ? `已勾参考目录名：${cleanPickedTitles.join('、')}` : '',
    targetNode ? `当前聚焦节点：${targetNode.name}（${targetNode.type || '具名地点'}）` : '',
    pendingRows.length ? `当前待写清单：\n${formatChecklistLines(pendingRows)}` : '',
  ].filter(Boolean).join('\n');

  const recentTurns = (chatHistory || [])
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && String(m.text || m.content || '').trim())
    .slice(-10)
    .map(m => ({
      role: m.role,
      content: String(m.text || m.content).trim(),
    }));

  return [
    { role: 'system', content: systemContent },
    ...recentTurns,
    { role: 'user', content: finalUserText },
  ];
}

/**
 * Stage Summary Distillation Request (produces editable draft for human approval card; NEVER writes to World Info directly!).
 */
export function buildSummaryDraftMessages({ draft, chatHistory = [], worldNotes = '' } = {}) {
  const transcript = (chatHistory || [])
    .filter(m => m && String(m.text || m.content || '').trim())
    .map(m => `[${m.role === 'user' ? '作者' : 'AI参谋'}] ${String(m.text || m.content).trim()}`)
    .join('\n\n');

  return [
    {
      role: 'system',
      content: [
        '你是 Living Japan 作者工坊的阶段总结提炼助手。',
        '请将下方工作讨论中已经敲定的空间结构、动线规则、材质基调与命名共识，浓缩为一条可长期挂载到工坊世界书的常驻设定摘要。',
        '只保留明确结论与空间硬规则，剔除寒暄废话。',
        worldNotes.trim() ? `文风底线：${worldNotes.trim()}` : '',
      ].filter(Boolean).join('\n'),
    },
    {
      role: 'user',
      content: [
        `作品名称：${draft?.title || '《未命名作品》'}`,
        '',
        '待提炼讨论记录：',
        transcript || '（当前讨论流为空，请根据作品标题拟定初始空间共识框架）',
        '',
        '请严格按以下格式输出，供作者人工审改确认：',
        'TITLE: 阶段共识：一句话概括本轮敲定的核心空间规则',
        '=== BODY ===',
        '1. 分条列出已拍板的空间层级、材质照明或特殊运行规则…',
        '=== END ===',
      ].join('\n'),
    },
  ];
}

/**
 * Executes 1 batch (`runAll: false`) or all remaining batches (`runAll: true`) from the target checklist.
 * Enforces `batchSize` in `1..3` and constructs a fresh, zero-history message array per batch.
 */
export async function runStatelessChecklistQueue({
  draft,
  checklist = [],
  batchSize = 2,
  runAll = false,
  worldNotes = '',
  mountCharWorldbook = true,
  blueEntries = [],
  mountWorkshopWorldbook = true,
  workshopSummaryEntries = [],
  pickedTitles = [],
  sendBatch,
  onBatchStart = null,
  onBatchStream = null,
  onBatchDone = null,
  signal = null,
} = {}) {
  const clampedSize = Math.max(1, Math.min(3, Math.floor(Number(batchSize) || 2)));
  const pendingAll = (checklist || []).filter(item => item && !item.done);
  if (!pendingAll.length) {
    return { batchesRun: 0, itemsGenerated: [], warnings: [] };
  }

  const totalBatches = runAll ? Math.ceil(pendingAll.length / clampedSize) : 1;
  let batchesRun = 0;
  const allItems = [];
  const allWarnings = [];

  for (let b = 0; b < totalBatches; b++) {
    if (signal?.aborted) break;
    const batchRows = pendingAll.slice(b * clampedSize, (b + 1) * clampedSize);
    if (!batchRows.length) break;

    onBatchStart?.({ batchIndex: b + 1, totalBatches, batchRows });

    // Construct a 100% fresh stateless prompt — zero prior batch prose!
    const messages = buildStatelessChecklistBatchMessages({
      draft,
      worldNotes,
      mountCharWorldbook,
      blueEntries,
      mountWorkshopWorldbook,
      workshopSummaryEntries,
      pickedTitles,
      batchRows,
    });

    const response = await sendBatch({
      messages,
      batchIndex: b + 1,
      totalBatches,
      batchRows,
      signal,
      onStream: text => onBatchStream?.({ batchIndex: b + 1, totalBatches, text }),
    });

    const rawText = String(response?.content ?? '');
    const isAborted = Boolean(response?.aborted || signal?.aborted);
    const { items, warnings } = parseDelimitedBlocks(rawText, { requireClosedEnd: isAborted });
    if (items.length) {
      allItems.push(...items);
      if (!isAborted && items.length >= batchRows.length) {
        for (const row of batchRows) {
          row.done = true;
        }
      } else {
        const unmatchedItems = [...items];
        for (const row of batchRows) {
          const rName = cleanLabelField(row.name);
          const hitIdx = unmatchedItems.findIndex(it => {
            const iName = cleanLabelField(it.name);
            return iName && rName && (iName === rName || iName.includes(rName) || rName.includes(iName));
          });
          if (hitIdx !== -1) {
            row.done = true;
            unmatchedItems.splice(hitIdx, 1);
          }
        }
      }
    }
    if (warnings.length) {
      allWarnings.push(...warnings);
    }
    batchesRun += 1;
    onBatchDone?.({
      batchIndex: b + 1,
      totalBatches,
      batchRows,
      items,
      warnings,
      aborted: Boolean(response?.aborted),
    });

    if (response?.aborted || signal?.aborted) break;
  }

  return {
    batchesRun,
    itemsGenerated: allItems,
    warnings: allWarnings,
  };
}

export {
  parseChecklistLines,
  formatChecklistLines,
  parseSurveyEvalResponse,
  parseSummaryDraftResponse,
};
