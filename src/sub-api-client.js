import {cleanSubApiError,redactCredentialText,requestCredentialValues,stripEjsTemplates} from './sub-api-text.js';
import {publicSubApiUrl} from './sub-api-options-backup.js';
import { assemblePresetFrame } from './sub-api-preset-frame.js';
import { checkNamedPresetTemperature, hostProfile, hostReasoningOverrides, namedProfileOverrides, processMainProfileRequest } from './sub-api-host-profile.js';
import { reasoningEndpointKey, reasoningOptionRejected, removeReasoningOptions, sendWithAdapterReasoning, withReasoningCompatibility } from './sub-api-reasoning-compat.js';
import { subApiTokenUsage } from './sub-api-protocol-response.js';
import { restoreSubApiLocalFields } from './sub-api-options-local.js';
import { applySubApiTaskReasoning, normalizeSubApiConfig, normalizeSubApiPreset, normalizeSubApiPresets } from './sub-api-config.js';
export function isSubApiContextLimitError(error) {
  const detail = typeof error === 'string' ? error : [error?.code,error?.message].filter(Boolean).join(' ');
  return /context_length_exceeded|maximum context length|context (?:window|length).{0,30}(?:exceed|limit|too (?:long|large))|(?:exceed|larger than).{0,35}context (?:window|length)|(?:prompt|input)(?: length)? (?:is )?too (?:long|large)|payload too large|request entity too large|HTTP\s*413|超过.{0,12}上下文|上下文.{0,12}(?:超限|过长|超过)/iu.test(detail);
}

export { normalizeSubApiConfig, normalizeSubApiPreset, normalizeSubApiPresets };
import { applyAdvancedBody, applyAdvancedHeaders, parseAdvancedFields, postProcessSubApiMessages } from './sub-api-options.js';
import { buildSubApiModelsRequest, buildSubApiProtocolRequest, parseSubApiModelIds, readSubApiProtocolResponse, resolveSubApiProtocolUrl } from './sub-api-protocol.js';
import { sendSubApiHttpRequest, withSubApiDeadline } from './sub-api-transport.js';

import { SUB_API_FUNCTION_SLOTS, UNBOUND_SUB_API_ERROR, normalizeSubApiBindings, requireNamedSubApiProfile, subApiProfileInventory } from './sub-api-bindings.js';
export { SUB_API_FUNCTION_SLOTS, normalizeSubApiBindings };

import { readSubApiPresetKey, readSubApiPresetHeaders } from './sub-api-credentials.js';
export * from './sub-api-credentials.js';

export function resolveDirectChatCompletionsUrl(url) {
  return url ? resolveSubApiProtocolUrl({ format: 'openai_chat', url, operation: 'generate' }) : '';
}
export function resolveDirectModelsUrl(url) {
  return url ? resolveSubApiProtocolUrl({ format: 'openai_chat', url, operation: 'models' }) : '';
}

export async function fetchSubApiModels({ url, apiKey = '', config = {}, context = null,
  fetcher = globalThis.fetch, signal = null } = {}) {
  const preset = normalizeSubApiConfig({ ...config, url: url ?? config.url });
  const advanced = parseAdvancedFields({ ...preset, extraHeaders: config.extraHeaders });
  const request = buildSubApiModelsRequest({ ...preset, apiKey });
  request.headers = applyAdvancedHeaders(request.headers, advanced);
  return withSubApiDeadline({ signal, timeoutMs: preset.timeoutSec * 1000 }, async requestSignal => {
    const response = await sendSubApiHttpRequest({ request, context, fetcher, signal: requestSignal,
      format: preset.format, transport: preset.viaTavern ? 'tavern' : 'browser', operation: 'models' });
    if (!response.ok) throw new Error('模型列表读取失败（HTTP ' + response.status + '），可直接手填模型名。');
    const payload = typeof response.json === 'function' ? await response.json() : JSON.parse(await response.text());
    const secrets = requestCredentialValues(request,apiKey);
    return {url:publicSubApiUrl(request.url,apiKey),models:parseSubApiModelIds(preset.format,payload).map(id=>redactCredentialText(id,secrets))};
  }).catch(error=>{throw cleanSubApiError(error,requestCredentialValues(request,apiKey));});
}

export function mergeConsecutiveRoleMessages(messages = []) {
  const result = postProcessSubApiMessages(messages, 'merge');
  if (result.length === 1 && result[0].role === 'system') return [{ ...result[0], role: 'user' }];
  return result;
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
  const text = stripEjsTemplates(rawText);
  let visible = '', start = 0, depth = 0;
  for (const match of text.matchAll(/<(\/?)(?:thinking|think)\b[^>]*>/giu)) {
    if (!depth) visible += text.slice(start,match.index);
    if (match[1]) depth = Math.max(0,depth-1);
    else if (!match[0].endsWith('/>')) depth++;
    start = match.index + match[0].length;
  }
  return (visible + (depth ? '' : text.slice(start))).trim();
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
  if (typeof choice?.reasoning === 'string') return choice.reasoning;
  if (typeof payload.thinking === 'string') return payload.thinking;
  const thoughts = payload.responseContent?.parts?.filter(part=>part.thought).map(part=>part.text)
    || (Array.isArray(payload.content) ? payload.content.filter(part=>part.type==='thinking').map(part=>part.thinking) : null)
    || msg?.content?.[0]?.thinking?.map?.(part=>part.text);
  if (thoughts?.length) return thoughts.filter(Boolean).join('\n\n');
  if (Array.isArray(payload.candidates) && payload.candidates[0]?.content?.parts) {
    const thoughts = payload.candidates[0].content.parts
      .filter(p => p && p.thought === true)
      .map(p => p?.text || '')
      .join('');
    if (thoughts) return thoughts;
  }
  return '';
}

export function validateStructuredClosure(text, { requireEndMarker = true, allowWarnOnly = false, hasReasoningOnly = false, finishReason = '',
  reasoningTokens = 0, completionTokens = 0, maxTokens = Infinity } = {}) {
  const cleaned = stripReasoningBlocks(text);
  if (/^(?:content_filter|SAFETY|PROHIBITED_CONTENT|BLOCKLIST)$/iu.test(finishReason)) {
    return {ok:false, cleaned, reason:'content_filter', message:'服务商的内容过滤中止了本次回复（'+finishReason+'）。'};
  }
  if (!cleaned) {
    if (hasReasoningOnly || reasoningTokens > 0 || completionTokens > 0) {
      const exhausted = /^(?:length|max_tokens|max_output_tokens)$/iu.test(finishReason) || Math.max(reasoningTokens,completionTokens) >= maxTokens;
      if (!exhausted) {
        return {ok:false, cleaned:'', reason:'reasoning_only', message:'副接口已消耗输出额度，但没有返回正文，可能用于模型思考。可将副接口思考档位调为关或低，或调大输出上限。'};
      }
      return {
        ok: false,
        cleaned: '',
        reason: 'reasoning_exhausted',
        message: (hasReasoningOnly || reasoningTokens > 0 ? '模型思考占满输出上限，没有返回正文。' : '输出额度已经用完，正文为空，可能被模型思考占满。') +
          '建议把副接口思考档位调为关或低，或调大输出上限。',
      };
    }
    return { ok: false, cleaned: '', reason: 'empty', message: '副接口未返回可用的正文。' };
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
  const hasExplicitPool = Array.isArray(src.subApiPresets);
  const presets = normalizeSubApiPresets(src.subApiPresets, legacySub);
  const inventory = subApiProfileInventory(context);
  const bindings = normalizeSubApiBindings(src.subApiBindings, presets, legacySub, inventory);

  // Backward compatibility for callers/tests that only set `settings.subApi` without `subApiPresets` / `subApiBindings`
  if (!hasExplicitPool && !src.subApiBindings && legacySub) {
    const cfg = normalizeSubApiConfig(restoreSubApiLocalFields(legacySub, storage));
    if (cfg.mode === 'st_profile' && cfg.profileId !== '__active__' && inventory.authoritative && !inventory.profiles.some(p => p.id === cfg.profileId)) throw new Error(UNBOUND_SUB_API_ERROR);
    const key = cfg.mode === 'custom_direct' ? readSubApiPresetKey('custom_default', storage, cfg) : '';
    return {
      slotKey,
      binding: cfg.mode === 'custom_direct' ? `custom:${presets[0].id}` : `st_profile:${cfg.profileId}`,
      config: applySubApiTaskReasoning(cfg, src, slotKey),
      apiKey: key,
      label: cfg.mode === 'custom_direct' ? (cfg.model || '自填独立副接口') : cfg.profileId,
    };
  }

  const rawBind = bindings[slotKey];
  if (!rawBind) throw new Error(UNBOUND_SUB_API_ERROR);
  if (rawBind.startsWith('st_profile:')) {
    const profileId = rawBind.slice(11);
    const matched = inventory.profiles.find(p => p.id === profileId);
    return {
      slotKey, binding: rawBind,
      config: applySubApiTaskReasoning(normalizeSubApiConfig({ mode: 'st_profile', profileId, maxTokens: legacySub?.maxTokens, temperature: legacySub?.temperature }), src, slotKey),
      apiKey: '', label: `🔗 ${matched?.name || profileId}`,
    };
  }
  const preset = presets.find(p => 'custom:' + p.id === rawBind);
  if (!preset) throw new Error(UNBOUND_SUB_API_ERROR);

  return {
    slotKey,
    binding: `custom:${preset.id}`,
    config: applySubApiTaskReasoning({ ...normalizeSubApiConfig({ ...restoreSubApiLocalFields(preset, storage), presetId: preset.id }), extraHeaders: readSubApiPresetHeaders(preset.id, storage, preset) }, src, slotKey),
    apiKey: preset.mode === 'custom_direct' ? readSubApiPresetKey(preset.id, storage, preset) : '',
    label: `★ ${preset.name}${preset.model ? `（${preset.model}）` : ''}`,
  };
}

async function consumeStStreamGenerator(genFactory, signal, emitProgress) {
  let latestText = '';
  let latestReasoning = '', finishReason = '';
  const usage = {};
  for await (const chunk of genFactory()) {
    if (signal?.aborted) {
      const abortErr = new Error('Cancelled');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    if (typeof chunk === 'string') {
      latestText = chunk;
    } else if (chunk && typeof chunk === 'object') {
      Object.assign(usage,subApiTokenUsage(chunk),subApiTokenUsage(chunk.state));
      finishReason = chunk.finishReason || chunk.choices?.[0]?.finish_reason || finishReason;
      if (typeof chunk.text === 'string') latestText = chunk.text;
      else if (typeof chunk.content === 'string') latestText += chunk.content;
      if (typeof chunk.state?.reasoning === 'string') latestReasoning = chunk.state.reasoning;
      else if (typeof chunk.reasoning === 'string') latestReasoning = chunk.reasoning;
    }
    emitProgress(latestText, latestReasoning);
  }
  return { content: latestText, reasoning: latestReasoning, finishReason, ...usage };
}

async function sendViaSillyTavernProfile({
  ctx,
  profileId = '__active__',
  config = {},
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

  const sampling = config.sendTemperature === false ? {} : { temperature };
  const webSearch = typeof config.enableWebSearch === 'boolean' ? {enable_web_search:config.enableWebSearch} : {};

  let rawOut;
  if (profileId && profileId !== '__active__') {
    requireNamedSubApiProfile(ctx, profileId);
    const includePreset = config.includePreset && config.sendTemperature === false
      ? await checkNamedPresetTemperature(ctx, profileId, taggedMessages, signal) : Boolean(config.includePreset);
    rawOut = await ctx.ConnectionManagerRequestService.sendRequest(
      profileId,
      taggedMessages,
      maxTokens,
      {
        stream: Boolean(stream),
        signal,
        extractData: Boolean(stream),
        includePreset,
        includeInstruct: true,
        ...skipMeta,
      },
      { ...sampling, ...webSearch, ...namedProfileOverrides(ctx, profileId, config), ...skipMeta },
    );
    // The host's pre-extracted response omits finish_reason. Use its native text extraction on raw named replies.
    if (!stream && rawOut && typeof rawOut === 'object' && typeof ctx.extractMessageFromData === 'function') {
      const api = hostProfile(ctx,profileId)?.api;
      const type = ctx.CONNECT_API_MAP?.[api]?.selected;
      if (type && typeof rawOut.content !== 'string') {
        const content = ctx.extractMessageFromData(rawOut,type);
        rawOut = {...rawOut, content:content || extractReplyContent(rawOut), reasoning:extractReasoningContent(rawOut)};
      }
    }
  } else if (ctx?.mainApi === 'textgenerationwebui') {
    if (!ctx.TextCompletionService?.processRequest) throw new Error('酒馆当前文本补全通道暂不可用，请检查主连接。');
    const instructName = ctx?.powerUserSettings?.instruct?.enabled ? ctx?.powerUserSettings?.instruct?.preset : undefined;
    rawOut = await processMainProfileRequest(ctx, 'textgenerationwebui',
      {
        stream: Boolean(stream),
        prompt: taggedMessages,
        max_tokens: maxTokens,
        ...sampling,
        model: ctx?.textCompletionSettings?.model,
        api_type: ctx?.textCompletionSettings?.type,
        ...skipMeta,
      },
      { presetName: config.includePreset ? ctx.getPresetManager?.('textgenerationwebui')?.getSelectedPresetName?.() : undefined, instructName, ...skipMeta },
      config,
      signal,
    );
  } else if ((!ctx?.mainApi || ctx.mainApi === 'openai') && ctx?.ChatCompletionService?.processRequest) {
    const oai = ctx.chatCompletionSettings || {};
    const source = oai.chat_completion_source;
    if (!source) {
      throw new Error('酒馆当前尚未配置聊天模型连接，请先在常用设置中配置独立副接口预设或选用酒馆已保存的连接方案。');
    }
    const model = typeof ctx.getChatCompletionModel === 'function'
      ? ctx.getChatCompletionModel()
      : oai[source === 'makersuite' ? 'google_model' : source + '_model'];
    rawOut = await processMainProfileRequest(ctx, 'openai',
      {
        stream: Boolean(stream),
        messages: taggedMessages,
        max_tokens: maxTokens,
        ...sampling,
        model,
        chat_completion_source: source,
        custom_url: oai.custom_url,
        ...hostReasoningOverrides({api:source, model, url:oai.custom_url}, config, ctx),
        vertexai_region: oai.vertexai_region,
        reverse_proxy: oai.reverse_proxy,
        proxy_password: oai.proxy_password,
        custom_prompt_post_processing: oai.custom_prompt_post_processing,
        ...webSearch,
        ...skipMeta,
      },
      { presetName: config.includePreset ? ctx.getPresetManager?.('openai')?.getSelectedPresetName?.() : undefined, ...skipMeta },
      config,
      signal,
    );
  }

  if (!stream && profileId === '__active__' && rawOut && typeof rawOut === 'object' && typeof rawOut.content !== 'string' && ctx.extractMessageFromData) {
    rawOut = {...rawOut, content:ctx.extractMessageFromData(rawOut,ctx.mainApi || 'openai') || extractReplyContent(rawOut), reasoning:extractReasoningContent(rawOut)};
  }
  if (rawOut === undefined) {
    throw new Error('未检测到可用的酒馆连接方案，请先在「设置 → 常用设置 → 多渠道副接口预设库」填写独立副接口或保存酒馆连接方案。');
  }

  if (typeof rawOut === 'function') {
    return consumeStStreamGenerator(rawOut, signal, emitProgress || (() => {}));
  }
  return rawOut;
}

function buildCombinedReasoning(rawContent, extReasoning) {
  const inlineThink = extractInlineThinkBlocks(rawContent);
  const ext = String(extReasoning || '').trim();
  if (ext && inlineThink && !ext.includes(inlineThink)) return ext + '\n\n' + inlineThink;
  return ext || inlineThink || '';
}

export function prepareSubApiMessages(messages, context, config, frameSources = {}) {
  const framed = assemblePresetFrame(messages, context, config.presetFrame, frameSources);
  return postProcessSubApiMessages(framed, config.promptPostprocess);
}

export async function sendSubApiRequest({
  frameSources = {},
  preparedMessages,
  context = null,
  config = {},
  apiKey = undefined,
  messages = [],
  maxTokens = undefined,
  temperature = undefined,
  stream = undefined,
  onProgress = null,
  requireEndMarker = true,
  allowWarnOnly = false,
  fetcher = globalThis.fetch,
  customSender = null,
  signal = null,
} = {}) {
  const normalized = { ...normalizeSubApiConfig(config), extraHeaders: String(config.extraHeaders ?? readSubApiPresetHeaders(config.presetId, undefined, config)),
    includePreset: config.includePreset === true, enableWebSearch: config.enableWebSearch };
  if (normalized.mode === 'st_profile' && (!normalized.profileId || (normalized.presetId && normalized.profileId === '__active__'))) throw new Error(UNBOUND_SUB_API_ERROR);
  stream = stream !== false && normalized.stream;
  const mergedMessages = preparedMessages ? postProcessSubApiMessages(preparedMessages)
    : prepareSubApiMessages(messages, context, normalized, frameSources);
  if (frameSources.directoryOnly || normalized.presetFrame.mode !== 'off') normalized.includePreset = false;
  if (!mergedMessages.length) {
    throw new Error('发送给副接口的消息内容为空。');
  }

  const effectiveMaxTokens = Number.isFinite(Number(maxTokens))
    ? Math.max(64, Math.round(Number(maxTokens)))
    : normalized.maxTokens;
  const effectiveTemp = Number.isFinite(Number(temperature))
    ? Number(temperature)
    : normalized.temperature;
  const effectiveKey = apiKey !== undefined
    ? String(apiKey || '')
    : readSubApiPresetKey(normalized.presetId || 'custom_default', undefined, normalized);

  let secrets = requestCredentialValues({url:normalized.url},effectiveKey);
  const advanced = normalized.mode === 'custom_direct' ? parseAdvancedFields(normalized) : null;
  if (advanced) {
    const {extraHeaders,extraBody} = advanced;
    secrets = requestCredentialValues({url:normalized.url,headers:extraHeaders,privateBody:extraBody},effectiveKey);
  }
  const startedAt = Date.now();
  let liveContent = '';
  let liveReasoning = '';
  const emitProgress = (textChunk = liveContent, reasoningChunk = liveReasoning) => {
    liveContent = redactCredentialText(stripEjsTemplates(textChunk, {partial:true}),secrets);
    liveReasoning = redactCredentialText(stripEjsTemplates(reasoningChunk, {partial:true}),secrets);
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
  let route = normalized.profileId === '__active__' ? 'tavern-main' : 'tavern-profile';
  try {
    rawPayload = await withSubApiDeadline({ signal, timeoutMs: normalized.timeoutSec * 1000 }, async signal => {
      if (typeof customSender === 'function') {
        route = 'custom-sender';
        if (normalized.mode === 'st_profile' && normalized.profileId !== '__active__') requireNamedSubApiProfile(context, normalized.profileId, true);
        return withSubApiPluginSkipGuard(context, async ctx => {
          const value = await sendWithAdapterReasoning(customSender, {
            context: ctx,
            mode: normalized.mode,
            profileId: normalized.profileId,
            presetId: normalized.presetId || '',
            url: normalized.mode === 'custom_direct' ? resolveSubApiProtocolUrl({ ...normalized, stream }) : '',
            rawUrl: normalized.url,
            model: normalized.model,
            apiKey: effectiveKey,
            messages: mergedMessages,
            maxTokens: effectiveMaxTokens,
            ...(normalized.sendTemperature ? { temperature: effectiveTemp } : {}),
            stream: Boolean(stream),
            onProgress: emitProgress,
            skipFlags: skipMeta,
            signal,
          }, normalized);
          return typeof value === 'function' ? consumeStStreamGenerator(value,signal,emitProgress) : value;
        },signal);
      } else if (normalized.mode === 'custom_direct') {
        const build = (streaming, effort) => {
          const request = buildSubApiProtocolRequest({ ...normalized, reasoningEffort:effort, apiKey: effectiveKey, messages: mergedMessages,
            maxTokens: effectiveMaxTokens, temperature: effectiveTemp, stream: streaming });
          request.body = applyAdvancedBody(request.body, { ...advanced, sendTemperature: normalized.sendTemperature });
          if (effort === 'default' && normalized.reasoningEffort !== 'default') removeReasoningOptions(request.body);
          request.headers = applyAdvancedHeaders(request.headers, advanced);
          return request;
        };
        const send = request => sendSubApiHttpRequest({ request, context, fetcher, signal, format: normalized.format,
          transport: normalized.viaTavern ? 'tavern' : 'browser', operation: 'generate',
          onRoute: value => { route = value; console.info('[Living Japan] 副接口发送', normalized.format, value); } });
        let streaming = stream;
        async function attempt(effort) {
          const response = await send(build(streaming,effort));
          if (response.status === 413) throw new Error('副接口输入超过长度限制（HTTP 413）');
          if ([400, 422].includes(response.status)) {
            const detail = await response.text();
            if (isSubApiContextLimitError(detail)) {
              throw Object.assign(new Error('本次输入超过模型上下文长度。'), {code:'context_length_exceeded'});
            }
            if (streaming && /stream(?:ing)?[^\n]{0,64}(?:not supported|unsupported|not allowed)|(?:unsupported|does not support)[^\n]{0,48}stream/iu.test(detail)) {
              signal.throwIfAborted();
              streaming = false;
              return attempt(effort);
            }
            const error = new Error('副接口请求未通过（HTTP ' + response.status + '）');
            let problem;
            try { problem = JSON.parse(detail)?.error; } catch {}
            if (reasoningOptionRejected(typeof problem === 'object' && problem ? problem : {message:detail})) {
              error.code = 'unsupported_reasoning_parameter';
            }
            throw error;
          }
          return readSubApiProtocolResponse(normalized.format, response, {signal,onUpdate:emitProgress});
        }
        return withReasoningCompatibility(reasoningEndpointKey(normalized),normalized.reasoningEffort,signal,attempt);
      } else {
        console.info('[Living Japan] 副接口发送', route);
        return withSubApiPluginSkipGuard(context, ctx => {
          const active = ctx?.chatCompletionSettings || {};
          const target = normalized.profileId === '__active__' ? {api:active.chat_completion_source,
            model:ctx?.getChatCompletionModel?.() || active[active.chat_completion_source + '_model'],url:active.custom_url} :
            hostProfile(ctx,normalized.profileId);
          const key = reasoningEndpointKey(normalized,target);
          return withReasoningCompatibility(key,normalized.reasoningEffort,signal, effort => sendViaSillyTavernProfile({
            config: {...normalized,reasoningEffort:effort,omitRejectedReasoning:effort !== normalized.reasoningEffort},
            ctx,profileId:normalized.profileId,messages:mergedMessages,maxTokens:effectiveMaxTokens,
            temperature:effectiveTemp,stream:Boolean(stream),emitProgress,signal,
          }));
        }, signal);
      }
    });
  } catch (error) {
    const reqErr = cleanSubApiError(error,secrets);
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

  const result = finalizeSubApiReply(rawPayload, {requireEndMarker,allowWarnOnly,maxTokens:effectiveMaxTokens,liveReasoning,secrets,
    elapsedSec:Math.max(0, Math.floor((Date.now() - startedAt) / 1000)),emitProgress});
  return {...result,messagesSent:mergedMessages,transport:route};
}

export function finalizeSubApiReply(rawPayload, {requireEndMarker=false, allowWarnOnly=false, maxTokens, liveReasoning='', elapsedSec=0, emitProgress,secrets=[]} = {}) {
  const rawText = redactCredentialText(stripEjsTemplates(extractReplyContent(rawPayload)),secrets);
  const rawReasoning = redactCredentialText(stripEjsTemplates(extractReasoningContent(rawPayload)),secrets);
  const finishReason = redactCredentialText(
    rawPayload?.finishReason
    || rawPayload?.incomplete_details?.reason
    || rawPayload?.finish_reason
    || rawPayload?.choices?.[0]?.finish_reason
    || rawPayload?.stop_reason
    || rawPayload?.promptFeedback?.blockReason
    || rawPayload?.candidates?.[0]?.finishReason
    || '', secrets
  );
  emitProgress?.(rawText, rawReasoning || liveReasoning);

  const finalReasoning = buildCombinedReasoning(rawText, rawReasoning || liveReasoning);
  const strippedRaw = stripReasoningBlocks(rawText);
  const hadInlineThink = /<think(?:ing)?\b/iu.test(String(rawText || ''));
  const check = validateStructuredClosure(rawText, {
    requireEndMarker,
    allowWarnOnly,
    finishReason,
    hasReasoningOnly: !strippedRaw && (Boolean(finalReasoning) || hadInlineThink),
    ...subApiTokenUsage(rawPayload),
    maxTokens,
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
    config: { ...normalized, extraHeaders: config.extraHeaders },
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
    ? (res.transport === 'browser' ? '浏览器直连' : '酒馆转发') + ' · ' + (normalized.model || '副模型')
    : (normalized.mode === 'st_main' ? '酒馆主 API' : '酒馆连接方案');
  return {
    ok: true,
    latencyMs,
    replyPreview: preview,
    trackLabel,
  };
}
