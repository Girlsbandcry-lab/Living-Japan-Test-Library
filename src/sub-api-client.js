// Phase 2 Step 2A/2B + Section 12 Redesign:
// Shared Multi-Channel Sub-API Preset Pool & Dual-Track Connector (src/sub-api-client.js)
// - Custom Independent Presets ('custom:<presetId>'): multiple saved URL / Key / Model / Temp / MaxTokens / BorrowFrame presets
// - SillyTavern Saved Connection Profiles ('st_profile:<profileId>'): read-only Connection Manager profiles ("跟随当前主聊天" removed from pool UI)
// - Four independent function slots ('anchorPlanner', 'postReplyCast', 'fuzzyTimePlace', 'authorWorkbench') prevent concurrent channel collisions
// - Supports both non-streaming (default for fast/unit calls) and SSE / AsyncGenerator live streaming (`stream: true`, live elapsed seconds + thinking/output char counts, automatic non-stream fallback, zero rigid hard timeout)
// - Supports `GET .../models` model list fetching (`fetchSubApiModels`) and optional SillyTavern preset head/tail anti-refusal framing (`borrowPresetFrame`)
// - API Keys are isolated strictly in localStorage ('living_japan_sub_api_keys_v2' + legacy 'living_japan_sub_api_key') and NEVER enter livingJapanSettings or personal JSON backups.

export const SUB_API_KEY_STORAGE_ID = 'living_japan_sub_api_key';
export const SUB_API_PRESET_KEYS_STORAGE_ID = 'living_japan_sub_api_keys_v2';
export const SUB_API_FUNCTION_SLOTS = Object.freeze([
  'anchorPlanner',
  'postReplyCast',
  'fuzzyTimePlace',
  'authorWorkbench',
]);

let memorySubApiKey = '';
const memoryPresetKeys = new Map();

export function normalizeSubApiConfig(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const mode = src.mode === 'custom_direct' ? 'custom_direct' : 'st_profile';
  const profileId = typeof src.profileId === 'string' && src.profileId.trim()
    ? src.profileId.trim()
    : '__active__';
  const url = typeof src.url === 'string' ? src.url.trim() : '';
  const model = typeof src.model === 'string' ? src.model.trim() : '';
  const rawMax = Number(src.maxTokens);
  const maxTokens = Number.isFinite(rawMax)
    ? Math.min(32768, Math.max(256, Math.round(rawMax)))
    : 8192;
  const rawTemp = Number(src.temperature);
  const temperature = Number.isFinite(rawTemp)
    ? Math.min(2, Math.max(0, Math.round(rawTemp * 100) / 100))
    : 0.35;
  const borrowPresetFrame = src.borrowPresetFrame === true;
  const presetId = typeof src.presetId === 'string' && src.presetId.trim() ? src.presetId.trim() : '';
  // Deliberately omit apiKey so secrets never enter settings/backups
  return {
    mode,
    profileId,
    url,
    model,
    maxTokens,
    temperature,
    ...(borrowPresetFrame ? { borrowPresetFrame: true } : {}),
    ...(presetId ? { presetId } : {}),
  };
}

export function normalizeSubApiPreset(raw = {}, index = 0) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawId = typeof src.id === 'string' ? src.id.trim().replace(/[^a-zA-Z0-9_-]/gu, '_') : '';
  const id = rawId || (index === 0 ? 'custom_default' : `custom_${index + 1}`);
  const name = (typeof src.name === 'string' && src.name.trim() ? src.name.trim() : `独立副接口预设 ${index + 1}`).slice(0, 48);
  const url = typeof src.url === 'string' ? src.url.trim() : '';
  const model = typeof src.model === 'string' ? src.model.trim() : '';
  const rawMax = Number(src.maxTokens);
  const maxTokens = Number.isFinite(rawMax)
    ? Math.min(32768, Math.max(256, Math.round(rawMax)))
    : 8192;
  const rawTemp = Number(src.temperature);
  const temperature = Number.isFinite(rawTemp)
    ? Math.min(2, Math.max(0, Math.round(rawTemp * 100) / 100))
    : 0.35;
  const borrowPresetFrame = src.borrowPresetFrame === true;
  // Never persist apiKey on preset object
  return { id, name, url, model, maxTokens, temperature, borrowPresetFrame };
}

export function normalizeSubApiPresets(rawList, legacySubApi = null) {
  const out = [];
  const seen = new Set();
  if (Array.isArray(rawList)) {
    for (let i = 0; i < rawList.length; i++) {
      const p = normalizeSubApiPreset(rawList[i], out.length);
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      out.push(p);
    }
  }
  if (!out.length) {
    const leg = legacySubApi && typeof legacySubApi === 'object' ? legacySubApi : {};
    out.push(normalizeSubApiPreset({
      id: 'custom_default',
      name: leg.model ? `独立接口 · ${leg.model}` : '默认独立副接口预设',
      url: typeof leg.url === 'string' ? leg.url : '',
      model: typeof leg.model === 'string' ? leg.model : '',
      maxTokens: leg.maxTokens ?? 8192,
      temperature: leg.temperature ?? 0.35,
      borrowPresetFrame: leg.borrowPresetFrame === true,
    }, 0));
  }
  return out;
}

export function normalizeSubApiBindings(rawBindings = {}, presets = [], legacySubApi = null) {
  const src = rawBindings && typeof rawBindings === 'object' ? rawBindings : {};
  const normalizedPresets = Array.isArray(presets) && presets.length ? presets : normalizeSubApiPresets([], legacySubApi);
  const presetIds = new Set(normalizedPresets.map(p => p.id));
  const firstCustom = `custom:${normalizedPresets[0].id}`;

  let fallbackBinding = firstCustom;
  if (legacySubApi && typeof legacySubApi === 'object') {
    if (legacySubApi.mode === 'st_profile' && typeof legacySubApi.profileId === 'string' && legacySubApi.profileId.trim() && legacySubApi.profileId.trim() !== '__active__') {
      fallbackBinding = `st_profile:${legacySubApi.profileId.trim()}`;
    }
  }

  const normalizeOne = val => {
    const clean = typeof val === 'string' ? val.trim() : '';
    if (clean.startsWith('custom:')) {
      const pid = clean.slice('custom:'.length).trim();
      if (presetIds.has(pid)) return `custom:${pid}`;
      return firstCustom;
    }
    if (clean.startsWith('st_profile:')) {
      const profId = clean.slice('st_profile:'.length).trim();
      // Completely disallow '__active__' ("跟随当前主聊天") in multi-channel bindings
      if (profId && profId !== '__active__') return `st_profile:${profId}`;
      return fallbackBinding;
    }
    return fallbackBinding;
  };

  const out = {};
  for (const slot of SUB_API_FUNCTION_SLOTS) {
    out[slot] = normalizeOne(src[slot]);
  }
  return out;
}

function defaultBrowserStorage() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  try { return window.localStorage || null; } catch { return null; }
}

export function readSubApiKey(storage = undefined) {
  const store = storage !== undefined ? storage : defaultBrowserStorage();
  try {
    if (store && typeof store.getItem === 'function') {
      const val = store.getItem(SUB_API_KEY_STORAGE_ID);
      if (typeof val === 'string') return val;
    }
  } catch {
    // localStorage blocked or unavailable
  }
  return memorySubApiKey;
}

export function writeSubApiKey(nextKey, storage = undefined) {
  const clean = String(nextKey ?? '').trim();
  memorySubApiKey = clean;
  const store = storage !== undefined ? storage : defaultBrowserStorage();
  try {
    if (store && typeof store.setItem === 'function') {
      if (clean) store.setItem(SUB_API_KEY_STORAGE_ID, clean);
      else if (typeof store.removeItem === 'function') store.removeItem(SUB_API_KEY_STORAGE_ID);
    }
  } catch {
    // Keep in-memory copy
  }
  return clean;
}

function readPresetKeyMap(storage = undefined) {
  const store = storage !== undefined ? storage : defaultBrowserStorage();
  try {
    if (store && typeof store.getItem === 'function') {
      const raw = store.getItem(SUB_API_PRESET_KEYS_STORAGE_ID);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    }
  } catch {}
  return Object.fromEntries(memoryPresetKeys.entries());
}

function writePresetKeyMap(mapObj, storage = undefined) {
  const store = storage !== undefined ? storage : defaultBrowserStorage();
  try {
    if (store && typeof store.setItem === 'function') {
      const keys = Object.keys(mapObj || {});
      if (keys.length) store.setItem(SUB_API_PRESET_KEYS_STORAGE_ID, JSON.stringify(mapObj));
      else store.removeItem?.(SUB_API_PRESET_KEYS_STORAGE_ID);
    }
  } catch {}
}

export function readSubApiPresetKey(presetId, storage = undefined) {
  const pid = String(presetId || '').trim();
  if (!pid) return readSubApiKey(storage);
  const mapObj = readPresetKeyMap(storage);
  if (typeof mapObj[pid] === 'string' && mapObj[pid]) return mapObj[pid];
  if (memoryPresetKeys.has(pid)) return memoryPresetKeys.get(pid) || '';
  if (pid === 'custom_default') return readSubApiKey(storage);
  return '';
}

export function writeSubApiPresetKey(presetId, nextKey, storage = undefined) {
  const pid = String(presetId || '').trim();
  const clean = String(nextKey ?? '').trim();
  if (!pid) return writeSubApiKey(clean, storage);
  if (clean) memoryPresetKeys.set(pid, clean);
  else memoryPresetKeys.delete(pid);
  const mapObj = readPresetKeyMap(storage);
  if (clean) mapObj[pid] = clean;
  else delete mapObj[pid];
  writePresetKeyMap(mapObj, storage);
  if (pid === 'custom_default') writeSubApiKey(clean, storage);
  return clean;
}

export function deleteSubApiPresetKey(presetId, storage = undefined) {
  return writeSubApiPresetKey(presetId, '', storage);
}

/**
 * Resolves a user-entered endpoint URL without hard-appending `/v1/chat/completions` onto full addresses.
 */
export function resolveDirectChatCompletionsUrl(rawUrl) {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return '';
  if (trimmed.endsWith('#')) {
    return trimmed.slice(0, -1).trim();
  }
  if (/\?/.test(trimmed)) {
    return trimmed;
  }
  const withoutTrailingSlash = trimmed.replace(/\/+$/u, '');
  if (/(?:\/chat\/completions|\/completions|\/messages|\/responses|:generateContent|:streamGenerateContent)$/iu.test(withoutTrailingSlash)) {
    return trimmed;
  }
  if (/\/(?:v\d+(?:beta\d*)?(?:\/openai)?|compatible-mode\/v\d+)$/iu.test(withoutTrailingSlash)) {
    return `${withoutTrailingSlash}/chat/completions`;
  }
  try {
    const parsed = new URL(withoutTrailingSlash);
    const path = parsed.pathname.replace(/\/+$/u, '');
    if (!path || path === '/api' || path === '/openai') {
      return `${withoutTrailingSlash}/v1/chat/completions`;
    }
  } catch {
    // Non-standard relative or proxy URL: keep verbatim unless clearly bare
  }
  return trimmed;
}

/**
 * Derives the `/models` list endpoint corresponding to a user-entered endpoint URL.
 */
export function resolveDirectModelsUrl(rawUrl) {
  const chatUrl = resolveDirectChatCompletionsUrl(rawUrl);
  if (!chatUrl) return '';
  const [basePart, queryPart] = chatUrl.split('?');
  const stripped = basePart
    .replace(/\/+$|#$/gu, '')
    .replace(/\/(?:chat\/completions|completions|messages|responses)$/iu, '/models');
  const finalBase = /\/models$/iu.test(stripped) ? stripped : `${stripped}/models`;
  return queryPart ? `${finalBase}?${queryPart}` : finalBase;
}

export async function fetchSubApiModels({
  url,
  apiKey = '',
  fetcher = globalThis.fetch,
  signal = null,
} = {}) {
  const modelsUrl = resolveDirectModelsUrl(url);
  if (!modelsUrl) throw new Error('请先填写独立副接口地址，再拉取模型列表。');
  if (typeof fetcher !== 'function') throw new Error('当前运行环境不支持网络请求。');

  const headers = { Accept: 'application/json' };
  const cleanKey = String(apiKey ?? '').trim();
  if (cleanKey) {
    headers.Authorization = /^Bearer\s+/i.test(cleanKey) ? cleanKey : `Bearer ${cleanKey}`;
  }

  let response;
  try {
    response = await fetcher(modelsUrl, {
      method: 'GET',
      headers,
      ...(signal ? { signal } : {}),
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new Error(`拉取模型列表失败（可直接在输入框手填模型名）：${err?.message || String(err)}`);
  }

  const rawText = typeof response.text === 'function'
    ? await response.text()
    : (typeof response.json === 'function' ? JSON.stringify(await response.json()) : '');
  let parsed = null;
  try { parsed = rawText ? JSON.parse(rawText) : null; } catch { parsed = null; }

  if (!response.ok) {
    const detail = parsed?.error?.message || parsed?.message || rawText.slice(0, 140) || `HTTP ${response.status}`;
    throw new Error(`拉取模型列表未通过（${response.status}，可直接手填模型名）：${detail}`);
  }

  const rawList = Array.isArray(parsed?.data)
    ? parsed.data
    : Array.isArray(parsed?.models)
      ? parsed.models
      : Array.isArray(parsed)
        ? parsed
        : [];
  const ids = [];
  const seen = new Set();
  for (const item of rawList) {
    const rawId = typeof item === 'string'
      ? item
      : (item?.id || item?.name || '');
    const cleanId = String(rawId || '').trim().replace(/^models\//u, '');
    if (!cleanId || seen.has(cleanId)) continue;
    seen.add(cleanId);
    ids.push(cleanId);
  }
  ids.sort((a, b) => a.localeCompare(b));
  return { url: modelsUrl, models: ids };
}

/**
 * Merges consecutive messages with the same role so strict providers never reject adjacent system/user turns.
 */
export function mergeConsecutiveRoleMessages(messages = []) {
  const input = Array.isArray(messages)
    ? messages
    : [{ role: 'user', content: String(messages ?? '') }];
  const merged = [];
  for (const item of input) {
    if (!item) continue;
    const content = String(item.content ?? '').trim();
    if (!content) continue;
    const rawRole = String(item.role || 'user').toLowerCase();
    const role = rawRole === 'system' || rawRole === 'assistant' ? rawRole : 'user';
    const prev = merged.at(-1);
    if (prev && prev.role === role) {
      prev.content = `${prev.content}\n\n${content}`;
    } else {
      merged.push({ role, content });
    }
  }
  if (merged.length === 1 && merged[0].role === 'system') {
    merged[0] = { role: 'user', content: merged[0].content };
  }
  return merged;
}

/**
 * Optionally borrows the head & tail anti-refusal framing prompts from SillyTavern's active preset,
 * stripping middle CoT / status / worldinfo / chat history blocks so structured Sub-API tasks stay clean.
 */
export function applyBorrowedTavernPresetFrame(messages = [], context = null) {
  const ctx = (typeof context === 'function' ? context() : context) || null;
  const oai = ctx?.chatCompletionSettings;
  const prompts = Array.isArray(oai?.prompts) ? oai.prompts : [];
  if (!prompts.length) return messages;

  const SKIP_IDENTIFIERS = new Set([
    'worldInfoBefore', 'worldInfoAfter', 'personaDescription', 'charDescription',
    'charPersonality', 'scenario', 'dialogueExamples', 'chatHistory', 'enhanceDefinitions',
  ]);
  const SKIP_CONTENT_RE = /(?:<think|<cot|思维链|状态栏|好感度|变量更新|mvu_update|\{\{livingjapan\}\}|\{\{ljworldcast\}\}|<time_loc>)/iu;

  const activeSystemBlocks = prompts.filter(p => {
    if (!p || typeof p !== 'object') return false;
    if (p.marker === true || p.enabled === false) return false;
    if (SKIP_IDENTIFIERS.has(String(p.identifier || ''))) return false;
    const txt = String(p.content || '').trim();
    if (!txt || txt.length > 900 || SKIP_CONTENT_RE.test(txt)) return false;
    return true;
  });

  if (!activeSystemBlocks.length) return messages;
  const headText = String(activeSystemBlocks[0]?.content || '').trim();
  const tailText = activeSystemBlocks.length > 1
    ? String(activeSystemBlocks.at(-1)?.content || '').trim()
    : '';

  const out = [];
  if (headText) out.push({ role: 'system', content: headText });
  out.push(...(Array.isArray(messages) ? messages : []));
  if (tailText && tailText !== headText) out.push({ role: 'user', content: tailText });
  return out;
}

export function extractInlineThinkBlocks(rawText) {
  const src = String(rawText ?? '');
  if (!src) return '';
  const parts = [];
  for (const m of src.matchAll(/<think(?:ing)?\b[^>]*>([\s\S]*?)(?:<\/think(?:ing)?>|$)/giu)) {
    const seg = String(m[1] || '').trim();
    if (seg) parts.push(seg);
  }
  return parts.join('\n\n');
}

export function stripReasoningBlocks(rawText) {
  return String(rawText ?? '')
    .replace(/<think\b[^>]*>[\s\S]*?<\/think>/giu, '')
    .replace(/<thinking\b[^>]*>[\s\S]*?<\/thinking>/giu, '')
    .replace(/<think(?:ing)?\b[^>]*>[\s\S]*$/giu, '')
    .trim();
}

function extractReplyContent(payload) {
  if (typeof payload === 'string') return payload;
  if (!payload || typeof payload !== 'object') return '';
  if (typeof payload.content === 'string') return payload.content;
  if (Array.isArray(payload.content)) {
    return payload.content
      .map(part => (typeof part === 'string' ? part : (part?.thought === true ? '' : part?.text || '')))
      .join('');
  }
  const choice = Array.isArray(payload.choices) ? payload.choices[0] : null;
  if (choice) {
    const msg = choice.message || choice.delta || choice;
    if (typeof msg?.content === 'string') return msg.content;
    if (Array.isArray(msg?.content)) {
      return msg.content
        .map(part => (typeof part === 'string' ? part : (part?.thought === true ? '' : part?.text || '')))
        .join('');
    }
    if (typeof choice.text === 'string') return choice.text;
  }
  if (typeof payload.text === 'string') return payload.text;
  if (typeof payload.response === 'string') return payload.response;
  if (Array.isArray(payload.candidates) && payload.candidates[0]?.content?.parts) {
    return payload.candidates[0].content.parts
      .filter(p => p && p.thought !== true)
      .map(p => p?.text || '')
      .join('');
  }
  return '';
}

function extractReasoningContent(payload) {
  if (!payload || typeof payload !== 'object') return '';
  if (typeof payload.reasoning === 'string') return payload.reasoning;
  if (typeof payload.reasoning_content === 'string') return payload.reasoning_content;
  const choice = Array.isArray(payload.choices) ? payload.choices[0] : null;
  const msg = choice?.message || choice?.delta || choice;
  if (typeof msg?.reasoning_content === 'string') return msg.reasoning_content;
  if (typeof msg?.reasoning === 'string') return msg.reasoning;
  if (Array.isArray(payload.candidates) && payload.candidates[0]?.content?.parts) {
    const thoughts = payload.candidates[0].content.parts
      .filter(p => p && p.thought === true)
      .map(p => p?.text || '')
      .join('');
    if (thoughts) return thoughts;
  }
  return '';
}

export function validateStructuredClosure(text, { requireEndMarker = true, allowWarnOnly = false, hasReasoningOnly = false } = {}) {
  const cleaned = stripReasoningBlocks(text);
  if (!cleaned) {
    if (hasReasoningOnly) {
      return {
        ok: false,
        cleaned: '',
        reason: 'reasoning_exhausted',
        message: '副接口在内部思考阶段耗尽了单次回复字数额度，尚未开始输出正文结果；可点开下方「查看思考过程与原始回复」核对，建议减少单次同排角色数、调大预设最大字数或点「原地重试」。',
      };
    }
    return { ok: false, cleaned: '', reason: 'empty', message: '副接口返回了空内容，请检查模型名称与额度设置。' };
  }
  if (!requireEndMarker) {
    return { ok: true, cleaned, reason: 'ok', message: '' };
  }
  if (/===\s*END\s*===/u.test(cleaned)) {
    return { ok: true, cleaned, reason: 'ok', message: '' };
  }
  if (allowWarnOnly && /^\s*WARN\s*[:：]\s*(?!无\s*$)\S+/imu.test(cleaned) && !/===\s*(?:CHAR|CHAR_AREA|SUBZONE|ANCHOR|CANDIDATES)\s*===/u.test(cleaned)) {
    return { ok: true, cleaned, reason: 'warn_only', message: '' };
  }
  return {
    ok: false,
    cleaned,
    reason: 'missing_end',
    message: '副接口回复未完整收尾（缺少 === END === 结束标记，可能被最大字数截断或模型未按格式输出），请重试或调大最大字数。',
  };
}

export function buildSubApiSkipMetadata() {
  return {
    __lj_internal_sub_api: true,
    skip_database: true,
    skip_st_memory: true,
    skip_ejs: true,
    skip_prompt_template: true,
  };
}

let activeSkipGuardCount = 0;
const guardedContexts = new WeakMap();

async function withSubApiPluginSkipGuard(context, task, signal = null) {
  const ctx = (typeof context === 'function' ? context() : context) || null;
  let released = false;
  activeSkipGuardCount += 1;
  globalThis.__LJ_SUB_API_SKIP_HOOKS__ = true;
  if (ctx && typeof ctx === 'object') {
    // LJ58-SUB-CONTEXT: overlapping calls can receive different host context objects.
    const owner = guardedContexts.get(ctx);
    if (owner) owner.count++;
    else {
      guardedContexts.set(ctx, { count: 1, previous: Object.getOwnPropertyDescriptor(ctx, '__ljSubApiSkipExternalHooks') });
      ctx.__ljSubApiSkipExternalHooks = buildSubApiSkipMetadata();
    }
  }
  const release = () => {
    if (released) return;
    released = true;
    activeSkipGuardCount = Math.max(0, activeSkipGuardCount - 1);
    if (activeSkipGuardCount === 0) {
      delete globalThis.__LJ_SUB_API_SKIP_HOOKS__;
    }
    const owner = ctx && guardedContexts.get(ctx);
    if (owner && --owner.count === 0) {
      guardedContexts.delete(ctx);
      if (owner.previous) Object.defineProperty(ctx, '__ljSubApiSkipExternalHooks', owner.previous);
      else delete ctx.__ljSubApiSkipExternalHooks;
    }
  };
  if (signal?.aborted) {
    release();
  } else if (signal && typeof signal.addEventListener === 'function') {
    signal.addEventListener('abort', release, { once: true });
  }
  try {
    return await task(ctx);
  } finally {
    if (signal && typeof signal.removeEventListener === 'function') {
      signal.removeEventListener('abort', release);
    }
    release();
  }
}

/**
 * Lists SillyTavern's saved Connection Manager profiles.
 * Per Section 12 redesign, "跟随酒馆当前连接 (__active__)" is omitted by default (`includeActiveMain = false`).
 */
export function listSubApiProfiles(context, { includeActiveMain = false } = {}) {
  const ctx = (typeof context === 'function' ? context() : context) || {};
  const out = [];
  let defaultProfileId = '';

  if (includeActiveMain) {
    const activeApi = ctx?.mainApi || 'openai';
    const oaiSettings = ctx?.chatCompletionSettings || {};
    const activeModel = ctx?.getChatCompletionModel?.()
      || oaiSettings.openai_model
      || oaiSettings.claude_model
      || oaiSettings.google_model
      || oaiSettings.openrouter_model
      || oaiSettings.custom_model
      || '';
    out.push({
      id: '__active__',
      name: `跟随酒馆当前连接${activeModel ? `（${activeModel}）` : ''}`,
      api: activeApi,
      model: activeModel,
    });
    defaultProfileId = '__active__';
  }

  try {
    const cm = ctx?.ConnectionManagerRequestService;
    const disabled = ctx?.extensionSettings?.disabledExtensions?.includes?.('connection-manager');
    if (cm && !disabled && typeof cm.getSupportedProfiles === 'function') {
      const profiles = cm.getSupportedProfiles() || [];
      const currentSelected = ctx?.extensionSettings?.connectionManager?.selectedProfile || '';
      for (const p of profiles) {
        if (!p?.id) continue;
        out.push({
          id: p.id,
          name: `${p.name || p.id}${p.model ? ` · ${p.model}` : ''}`,
          rawName: p.name || p.id,
          api: p.api || 'openai',
          model: p.model || '',
        });
        if (!defaultProfileId) defaultProfileId = p.id;
        if (currentSelected && p.id === currentSelected) {
          defaultProfileId = p.id;
        }
      }
    }
  } catch {
    // Connection Manager unavailable
  }

  return { profiles: out, defaultProfileId };
}

/**
 * Resolves any of the 4 function slots ('anchorPlanner' | 'postReplyCast' | 'fuzzyTimePlace' | 'authorWorkbench')
 * to a complete `{ config, apiKey, binding, label }` from `livingJapanSettings`.
 */
export function resolveSubApiSlotConfig(settings = {}, slotKey = 'anchorPlanner', context = null, storage = undefined) {
  const src = settings && typeof settings === 'object' ? settings : {};
  const legacySub = src.subApi && typeof src.subApi === 'object' ? src.subApi : null;
  const hasExplicitPool = Array.isArray(src.subApiPresets) && src.subApiPresets.length > 0;
  const presets = normalizeSubApiPresets(src.subApiPresets, legacySub);
  const bindings = normalizeSubApiBindings(src.subApiBindings, presets, legacySub);
  const { profiles: stProfiles, defaultProfileId: stDefaultId } = listSubApiProfiles(context, { includeActiveMain: false });

  // Backward compatibility for callers/tests that only set `settings.subApi` without `subApiPresets` / `subApiBindings`
  if (!hasExplicitPool && !src.subApiBindings && legacySub) {
    const cfg = normalizeSubApiConfig(legacySub);
    const key = cfg.mode === 'custom_direct' ? readSubApiKey(storage) : '';
    return {
      slotKey,
      binding: cfg.mode === 'custom_direct' ? `custom:${presets[0].id}` : `st_profile:${cfg.profileId}`,
      config: cfg,
      apiKey: key,
      label: cfg.mode === 'custom_direct' ? (cfg.model || '自填独立副接口') : cfg.profileId,
    };
  }

  const rawBind = bindings[slotKey] || bindings.anchorPlanner || `custom:${presets[0].id}`;
  if (rawBind.startsWith('st_profile:')) {
    const profId = rawBind.slice('st_profile:'.length).trim();
    const matched = stProfiles.find(p => p.id === profId);
    const effectiveProfId = matched ? matched.id : (stDefaultId || profId);
    if (effectiveProfId) {
      return {
        slotKey,
        binding: `st_profile:${effectiveProfId}`,
        config: normalizeSubApiConfig({
          mode: 'st_profile',
          profileId: effectiveProfId,
          maxTokens: legacySub?.maxTokens ?? 8192,
          temperature: legacySub?.temperature ?? 0.35,
        }),
        apiKey: '',
        label: matched ? `🔗 ${matched.name}` : `🔗 ${effectiveProfId}`,
      };
    }
  }

  const presetId = rawBind.startsWith('custom:') ? rawBind.slice('custom:'.length).trim() : presets[0].id;
  const preset = presets.find(p => p.id === presetId) || presets[0];

  // If the bound custom preset hasn't been configured with a URL yet, and SillyTavern has a saved Connection Profile,
  // gracefully fall back to the saved Connection Profile so out-of-the-box ST users work immediately!
  if (!preset.url && stDefaultId) {
    const matched = stProfiles.find(p => p.id === stDefaultId);
    return {
      slotKey,
      binding: `st_profile:${stDefaultId}`,
      config: normalizeSubApiConfig({
        mode: 'st_profile',
        profileId: stDefaultId,
        maxTokens: preset.maxTokens || 8192,
        temperature: preset.temperature ?? 0.35,
      }),
      apiKey: '',
      label: matched ? `🔗 ${matched.name}` : `🔗 ${stDefaultId}`,
    };
  }

  return {
    slotKey,
    binding: `custom:${preset.id}`,
    config: normalizeSubApiConfig({
      mode: 'custom_direct',
      presetId: preset.id,
      url: preset.url,
      model: preset.model,
      maxTokens: preset.maxTokens,
      temperature: preset.temperature,
      borrowPresetFrame: preset.borrowPresetFrame,
    }),
    apiKey: readSubApiPresetKey(preset.id, storage),
    label: `★ ${preset.name}${preset.model ? `（${preset.model}）` : ''}`,
  };
}

async function consumeStStreamGenerator(genFactory, signal, emitProgress) {
  let latestText = '';
  let latestReasoning = '';
  for await (const chunk of genFactory()) {
    if (signal?.aborted) {
      const abortErr = new Error('Cancelled');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    if (typeof chunk === 'string') {
      latestText = chunk;
    } else if (chunk && typeof chunk === 'object') {
      if (typeof chunk.text === 'string') latestText = chunk.text;
      else if (typeof chunk.content === 'string') latestText += chunk.content;
      if (typeof chunk.state?.reasoning === 'string') latestReasoning = chunk.state.reasoning;
      else if (typeof chunk.reasoning === 'string') latestReasoning = chunk.reasoning;
    }
    emitProgress(latestText, latestReasoning);
  }
  return { content: latestText, reasoning: latestReasoning };
}

async function sendViaSillyTavernProfile({
  ctx,
  profileId = '__active__',
  messages,
  maxTokens,
  temperature,
  stream = false,
  emitProgress = null,
  signal,
}) {
  const skipMeta = buildSubApiSkipMetadata();
  const taggedMessages = messages.map(m => ({ role: m.role, content: m.content }));
  Object.defineProperties(taggedMessages, {
    __lj_internal_sub_api: { value: true, enumerable: false },
    skip_database: { value: true, enumerable: false },
    skip_ejs: { value: true, enumerable: false },
  });

  const overridePayload = {
    temperature,
    ...skipMeta,
  };

  let rawOut;
  if (profileId && profileId !== '__active__' && ctx?.ConnectionManagerRequestService?.sendRequest) {
    rawOut = await ctx.ConnectionManagerRequestService.sendRequest(
      profileId,
      taggedMessages,
      maxTokens,
      {
        stream: Boolean(stream),
        signal,
        extractData: true,
        includePreset: false,
        includeInstruct: true,
        ...skipMeta,
      },
      overridePayload,
    );
  } else if (ctx?.mainApi === 'textgenerationwebui' && ctx?.TextCompletionService?.processRequest) {
    const instructName = ctx?.powerUserSettings?.instruct?.enabled ? ctx?.powerUserSettings?.instruct?.preset : undefined;
    rawOut = await ctx.TextCompletionService.processRequest(
      {
        stream: Boolean(stream),
        prompt: taggedMessages,
        max_tokens: maxTokens,
        temperature,
        model: ctx?.textCompletionSettings?.model,
        api_type: ctx?.textCompletionSettings?.type,
        ...skipMeta,
      },
      { presetName: undefined, instructName, ...skipMeta },
      true,
      signal,
    );
  } else if (ctx?.ChatCompletionService?.processRequest) {
    const oai = ctx.chatCompletionSettings || {};
    const source = oai.chat_completion_source;
    if (!source) {
      throw new Error('酒馆当前尚未配置聊天模型连接，请先在常用设置中配置独立副接口预设或选用酒馆已保存的连接方案。');
    }
    const model = ctx.getChatCompletionModel?.()
      || oai.openai_model
      || oai.claude_model
      || oai.google_model
      || oai.openrouter_model
      || oai.custom_model;
    rawOut = await ctx.ChatCompletionService.processRequest(
      {
        stream: Boolean(stream),
        messages: taggedMessages,
        max_tokens: maxTokens,
        temperature,
        model,
        chat_completion_source: source,
        custom_url: oai.custom_url,
        vertexai_region: oai.vertexai_region,
        reverse_proxy: oai.reverse_proxy,
        proxy_password: oai.proxy_password,
        custom_prompt_post_processing: oai.custom_prompt_post_processing,
        ...skipMeta,
      },
      { presetName: undefined, ...skipMeta },
      true,
      signal,
    );
  } else if (ctx?.ConnectionManagerRequestService?.sendRequest) {
    const selected = ctx?.extensionSettings?.connectionManager?.selectedProfile;
    if (selected) {
      rawOut = await ctx.ConnectionManagerRequestService.sendRequest(
        selected,
        taggedMessages,
        maxTokens,
        {
          stream: Boolean(stream),
          signal,
          extractData: true,
          includePreset: false,
          includeInstruct: true,
          ...skipMeta,
        },
        overridePayload,
      );
    }
  }

  if (rawOut === undefined) {
    throw new Error('未检测到可用的酒馆连接方案，请先在「设置 → 常用设置 → 多渠道副接口预设库」填写独立副接口或保存酒馆连接方案。');
  }

  if (typeof rawOut === 'function') {
    return consumeStStreamGenerator(rawOut, signal, emitProgress || (() => {}));
  }
  return rawOut;
}

function parseSseDataLine(dataStr, acc) {
  const trimmed = String(dataStr || '').trim();
  if (!trimmed || trimmed === '[DONE]') return;
  let obj = null;
  try { obj = JSON.parse(trimmed); } catch { return; }
  if (!obj || typeof obj !== 'object') return;
  const choice = Array.isArray(obj.choices) ? obj.choices[0] : null;
  if (choice) {
    if (choice.finish_reason) acc.finishReason = String(choice.finish_reason);
    const delta = choice.delta || choice.message || choice;
    if (typeof delta?.reasoning_content === 'string') acc.reasoning += delta.reasoning_content;
    else if (typeof delta?.reasoning === 'string') acc.reasoning += delta.reasoning;
    if (typeof delta?.content === 'string') acc.content += delta.content;
    else if (Array.isArray(delta?.content)) {
      for (const p of delta.content) {
        if (typeof p === 'string') acc.content += p;
        else if (p?.thought === true && p?.text) acc.reasoning += p.text;
        else if (p?.text) acc.content += p.text;
      }
    } else if (typeof choice.text === 'string') {
      acc.content += choice.text;
    }
    return;
  }
  if (Array.isArray(obj.candidates) && obj.candidates[0]?.content?.parts) {
    for (const p of obj.candidates[0].content.parts) {
      if (p?.thought === true && p?.text) acc.reasoning += p.text;
      else if (p?.text) acc.content += p.text;
    }
    return;
  }
  if (typeof obj.content === 'string') acc.content += obj.content;
}

async function sendViaCustomDirect({
  url,
  apiKey,
  model,
  messages,
  maxTokens,
  temperature,
  stream = false,
  emitProgress = null,
  fetcher = globalThis.fetch,
  signal,
}) {
  const endpoint = resolveDirectChatCompletionsUrl(url);
  if (!endpoint) {
    throw new Error('请先在多渠道副接口预设库中填写独立副接口地址。');
  }
  if (!String(model || '').trim()) {
    throw new Error('请先在多渠道副接口预设库中填写模型名称。');
  }
  if (typeof fetcher !== 'function') {
    throw new Error('当前运行环境不支持直接网络请求。');
  }

  const headers = {
    'Content-Type': 'application/json',
    Accept: stream ? 'text/event-stream, application/json' : 'application/json',
  };
  const cleanKey = String(apiKey ?? '').trim();
  if (cleanKey) {
    headers.Authorization = /^Bearer\s+/i.test(cleanKey) ? cleanKey : `Bearer ${cleanKey}`;
  }

  const doPost = async useStream => {
    const body = {
      model: String(model).trim(),
      messages,
      max_tokens: maxTokens,
      temperature,
      stream: Boolean(useStream),
    };
    try {
      return await fetcher(endpoint, {
        method: 'POST',
        headers: { ...headers, Accept: useStream ? 'text/event-stream, application/json' : 'application/json' },
        body: JSON.stringify(body),
        ...(signal ? { signal } : {}),
      });
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      throw new Error(`连接独立副接口失败（可能是网络不通或跨域限制）：${err?.message || String(err)}`);
    }
  };

  let response = await doPost(stream);

  // Automatic fallback to non-streaming if a custom gateway rejects `stream: true`
  if (stream && !response.ok && (response.status === 400 || response.status === 404 || response.status === 422 || response.status === 501)) {
    response = await doPost(false);
    stream = false;
  }

  const contentType = String(response.headers?.get?.('content-type') || '').toLowerCase();
  if (stream && response.ok && response.body && typeof response.body.getReader === 'function' && (!contentType || contentType.includes('event-stream') || !contentType.includes('application/json'))) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let rawAll = '';
    const acc = { content: '', reasoning: '' };
    let sawSseFrame = false;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunkStr = decoder.decode(value, { stream: true });
      rawAll += chunkStr;
      buffer += chunkStr;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('data:')) {
          sawSseFrame = true;
          parseSseDataLine(trimmed.slice(5), acc);
        }
      }
      if (sawSseFrame) emitProgress?.(acc.content, acc.reasoning);
    }
    if (buffer.trim().startsWith('data:')) {
      sawSseFrame = true;
      parseSseDataLine(buffer.trim().slice(5), acc);
      emitProgress?.(acc.content, acc.reasoning);
    }
    if (sawSseFrame) {
      return { content: acc.content, reasoning: acc.reasoning, finishReason: acc.finishReason || '' };
    }
    try {
      return rawAll ? JSON.parse(rawAll) : '';
    } catch {
      return rawAll;
    }
  }

  const rawText = await response.text();
  let parsed = null;
  try {
    parsed = rawText ? JSON.parse(rawText) : null;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const detail = parsed?.error?.message
      || parsed?.error_msg
      || parsed?.message
      || rawText.slice(0, 180)
      || `HTTP ${response.status}`;
    throw new Error(`独立副接口请求未通过（${response.status}）：${detail}`);
  }

  return parsed ?? rawText;
}

/**
 * Unified Sub-API sender supporting both non-streaming (`stream: false`, default)
 * and live SSE / AsyncGenerator streaming (`stream: true` + `onProgress`),
 * optional SillyTavern preset head/tail anti-refusal framing (`config.borrowPresetFrame`),
 * consecutive same-role message merging, single-request plugin skip markers, and `=== END ===` closure validation.
 */
export async function sendSubApiRequest({
  context = null,
  config = {},
  apiKey = undefined,
  messages = [],
  maxTokens = undefined,
  temperature = undefined,
  stream = false,
  onProgress = null,
  requireEndMarker = true,
  allowWarnOnly = false,
  fetcher = globalThis.fetch,
  customSender = null,
  signal = null,
} = {}) {
  const normalized = normalizeSubApiConfig(config);
  const framedInput = normalized.borrowPresetFrame
    ? applyBorrowedTavernPresetFrame(messages, context)
    : messages;
  const mergedMessages = mergeConsecutiveRoleMessages(framedInput);
  if (!mergedMessages.length) {
    throw new Error('发送给副接口的消息内容为空。');
  }

  const effectiveMaxTokens = Number.isFinite(Number(maxTokens))
    ? Math.min(32768, Math.max(64, Math.round(Number(maxTokens))))
    : normalized.maxTokens;
  const effectiveTemp = Number.isFinite(Number(temperature))
    ? Number(temperature)
    : normalized.temperature;
  const effectiveKey = apiKey !== undefined
    ? String(apiKey || '')
    : (normalized.presetId ? readSubApiPresetKey(normalized.presetId) : readSubApiKey());

  const startedAt = Date.now();
  let liveContent = '';
  let liveReasoning = '';
  const buildCombinedReasoning = (rawContent, extReasoning) => {
    const inlineThink = extractInlineThinkBlocks(rawContent);
    const ext = String(extReasoning || '').trim();
    if (ext && inlineThink && !ext.includes(inlineThink)) return `${ext}\n\n${inlineThink}`;
    return ext || inlineThink || '';
  };
  const emitProgress = (textChunk = liveContent, reasoningChunk = liveReasoning) => {
    liveContent = String(textChunk || '');
    liveReasoning = String(reasoningChunk || '');
    if (typeof onProgress !== 'function') return;
    const combinedReasoning = buildCombinedReasoning(liveContent, liveReasoning);
    const cleanedPartial = stripReasoningBlocks(liveContent);
    onProgress({
      elapsedSec: Math.max(0, Math.floor((Date.now() - startedAt) / 1000)),
      reasoningChars: combinedReasoning.length,
      contentChars: cleanedPartial.length,
      reasoningText: combinedReasoning,
      partialText: cleanedPartial,
      rawPartialText: liveContent,
    });
  };

  let heartbeatTimer = null;
  if (typeof onProgress === 'function') {
    emitProgress('', '');
    heartbeatTimer = setInterval(() => emitProgress(liveContent, liveReasoning), 1000);
    heartbeatTimer.unref?.();
  }

  const skipMeta = buildSubApiSkipMetadata();
  let rawPayload;

  try {
    if (typeof customSender === 'function') {
      rawPayload = await withSubApiPluginSkipGuard(context, ctx => customSender({
        context: ctx,
        mode: normalized.mode,
        profileId: normalized.profileId,
        presetId: normalized.presetId || '',
        url: normalized.mode === 'custom_direct' ? resolveDirectChatCompletionsUrl(normalized.url) : '',
        rawUrl: normalized.url,
        model: normalized.model,
        apiKey: effectiveKey,
        messages: mergedMessages,
        maxTokens: effectiveMaxTokens,
        temperature: effectiveTemp,
        stream: Boolean(stream),
        onProgress: emitProgress,
        skipFlags: skipMeta,
        signal,
      }), signal);
    } else if (normalized.mode === 'custom_direct') {
      rawPayload = await sendViaCustomDirect({
        url: normalized.url,
        apiKey: effectiveKey,
        model: normalized.model,
        messages: mergedMessages,
        maxTokens: effectiveMaxTokens,
        temperature: effectiveTemp,
        stream: Boolean(stream),
        emitProgress,
        fetcher,
        signal,
      });
    } else {
      rawPayload = await withSubApiPluginSkipGuard(context, ctx => sendViaSillyTavernProfile({
        ctx,
        profileId: normalized.profileId,
        messages: mergedMessages,
        maxTokens: effectiveMaxTokens,
        temperature: effectiveTemp,
        stream: Boolean(stream),
        emitProgress,
        signal,
      }), signal);
    }
  } catch (reqErr) {
    if (reqErr && typeof reqErr === 'object' && reqErr.name !== 'AbortError') {
      const salvagedReasoning = buildCombinedReasoning(liveContent, liveReasoning);
      if (salvagedReasoning && !reqErr.reasoningText) reqErr.reasoningText = salvagedReasoning;
      if (liveContent && !reqErr.rawText) reqErr.rawText = liveContent;
      if (liveContent && !reqErr.partialText) reqErr.partialText = stripReasoningBlocks(liveContent);
      reqErr.elapsedSec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
    }
    throw reqErr;
  } finally {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
  }

  const rawText = extractReplyContent(rawPayload);
  const rawReasoning = extractReasoningContent(rawPayload);
  const finishReason = String(
    rawPayload?.finishReason
    || rawPayload?.choices?.[0]?.finish_reason
    || rawPayload?.candidates?.[0]?.finishReason
    || ''
  );
  emitProgress(rawText, rawReasoning || liveReasoning);

  const finalReasoning = buildCombinedReasoning(rawText, rawReasoning || liveReasoning);
  const strippedRaw = stripReasoningBlocks(rawText);
  const hadInlineThink = /<think(?:ing)?\b/iu.test(String(rawText || ''));
  const elapsedSec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const check = validateStructuredClosure(rawText, {
    requireEndMarker,
    allowWarnOnly,
    hasReasoningOnly: !strippedRaw && (Boolean(finalReasoning) || hadInlineThink),
  });
  if (!check.ok) {
    const err = new Error(check.message);
    err.code = check.reason;
    err.partialText = check.cleaned;
    err.rawText = String(rawText || '');
    err.reasoningText = finalReasoning;
    err.finishReason = finishReason;
    err.elapsedSec = elapsedSec;
    throw err;
  }

  return {
    text: check.cleaned,
    rawText: String(rawText || ''),
    reasoningText: finalReasoning,
    finishReason,
    elapsedSec,
    closureReason: check.reason,
    messagesSent: mergedMessages,
  };
}

export async function testSubApiConnection({
  context = null,
  config = {},
  apiKey = undefined,
  fetcher = globalThis.fetch,
  customSender = null,
  signal = null,
} = {}) {
  const normalized = normalizeSubApiConfig(config);
  const started = Date.now();
  const res = await sendSubApiRequest({
    context,
    config: normalized,
    apiKey,
    messages: [
      { role: 'user', content: '请只回复“连接正常”四个字，不要输出其他任何内容。' },
    ],
    maxTokens: 1024,
    temperature: 0.1,
    stream: false,
    requireEndMarker: false,
    fetcher,
    customSender,
    signal,
  });
  const latencyMs = Math.max(1, Date.now() - started);
  const preview = res.text.replace(/\s+/gu, ' ').slice(0, 32);
  const trackLabel = normalized.mode === 'custom_direct'
    ? `直连 ${normalized.model || '副模型'}`
    : '酒馆连接通道';
  return {
    ok: true,
    latencyMs,
    replyPreview: preview,
    trackLabel,
  };
}
