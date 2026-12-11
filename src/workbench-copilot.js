import {cleanSubApiError,stripEjsTemplates} from './sub-api-text.js';
import {workbenchBatchSize, workbenchBatchTimeout, matchWorkbenchBatch} from './workbench-batches.js';
import {withSubApiDeadline} from './sub-api-transport.js';
import {subApiTokenUsage} from './sub-api-protocol-response.js';
import { postProcessSubApiMessages } from './sub-api-options.js';
import { subApiWorldbookEntries } from './sub-api-worldbook-sources.js';
import { assemblePresetFrame, buildTaskMessages, framePresetBlocks, taskStoryExcerpt, worldbookFramePart } from './sub-api-preset-frame.js';
import { applySubApiTaskReasoning, describeSubApiPreset } from './sub-api-config.js';
import { hasSharedSubApiPool, validSubApiBinding, normalizeCopilotProjectBinding, normalizeSubApiBindings, requireNamedSubApiProfile, subApiProfileInventory, UNBOUND_SUB_API_ERROR } from './sub-api-bindings.js';
// Living Japan Phase 2 · 独立作者制作台在线参谋、角色卡世界书与洁净无历史批跑引擎 (src/workbench-copilot.js)
// 1. 复用酒馆 ConnectionManagerRequestService / ChatCompletionService / TextCompletionService 走同通道独立后台请求；
//    绝不写入主聊天楼层 (context.chat)，绝不触发正则脚本、总结器或 {{livingjapan}} 宏展开。
// 2. 经 POST /api/worldinfo/list|get|edit 读取角色卡和手选世界书 与审后写入工坊独立世界书。
// 3. 严格限缩 AI 视野：0 字节本地资料包正文泄露（仅发送目录标题名与已勾标题名）。
// 4. 待写目标按作者所选项数分批生成，各批使用独立请求。

import { worldbookPickerEntries } from './cast-character-reader.js';
import { withFileWriteLock } from './file-write-lock.js';
import { sendWithAdapterReasoning } from './sub-api-reasoning-compat.js';
import { needsWorkbenchTypeDirectory, workbenchSpatialTree, workbenchTypeDirectory } from './workbench-spatial-categories.js';
import {
  cleanLabelField,
  cleanProseBody,
  parseDelimitedBlocks,
  parseChecklistLines,
  formatChecklistLines,
  parseSurveyEvalResponse,
  parseSummaryDraftResponse,
} from './workbench-protocol.js';
import {
  normalizeSubApiPresets,
  resolveSubApiSlotConfig,
  finalizeSubApiReply,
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
    ? subApiWorldbookEntries(charBlueEntries).filter(e => e?.checked !== false).reduce((sum, e) => sum + (Number(e.tokens) || estimateTextTokens(e.content)), 0)
    : 0;
  const summaryTokens = mountWorkshopWorldbook
    ? subApiWorldbookEntries(workshopSummaryEntries).filter(e => e?.checked !== false).reduce((sum, e) => sum + (Number(e.tokens) || estimateTextTokens(e.content)), 0)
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
  const hasSharedPool = hasSharedSubApiPool(settings);
  if (hasSharedPool) {
    const presets = normalizeSubApiPresets(settings.subApiPresets, settings.subApi);
    const inventory = subApiProfileInventory(context);
    for (const p of presets) {
      if (!validSubApiBinding('custom:' + p.id, presets, inventory)) continue;
      out.push({
        id: `custom:${p.id}`,
        name: `★ ${p.name} · ${describeSubApiPreset(p)}${p.mode === 'custom_direct' && p.model ? ` · ${p.model}` : ''}`,
        api: p.mode,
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

  const inventory = subApiProfileInventory(context);
  for (const p of inventory.profiles) {
    out.push({
      id: hasSharedPool ? `st_profile:${p.id}` : p.id,
      name: `${hasSharedPool ? '🔗 ' : ''}${p.name || p.id}${p.model ? ` · ${p.model}` : ''}`,
      api: p.api || 'openai',
      model: p.model || '',
      preset: p.preset || '',
      searchHint: looksLikeSearchModel(`${p.name || ''} ${p.model || ''} ${p.preset || ''}`),
      webSearchEnabled: false,
    });
  }

  let selectedProfileId = inventory.profiles.find(p => p.id === context?.extensionSettings?.connectionManager?.selectedProfile)?.id || '__active__';
  if (hasSharedPool) {
    const presets = normalizeSubApiPresets(settings.subApiPresets, settings.subApi);
    selectedProfileId = normalizeSubApiBindings(settings.subApiBindings, presets, settings.subApi, inventory).authorWorkbench;
  }

  return { profiles: out, defaultProfileId: selectedProfileId };
}

/**
 * Sends a completely isolated background LLM request over the user's SillyTavern connection channel.
 * - Never appends to `context.chat` or touches DOM chat floors
 * - Never triggers chat regex scripts, summarizers, or `{{livingjapan}}` macro expansion
 */
function copilotPreset(settings, context, profileId) {
  const sharedPool = hasSharedSubApiPool(settings);
  const presets = normalizeSubApiPresets(settings?.subApiPresets, settings?.subApi);
  const rawProfileStr = normalizeCopilotProjectBinding(profileId, presets, subApiProfileInventory(context), sharedPool);
  const preset = rawProfileStr.startsWith('custom:') ? presets.find(p => 'custom:' + p.id === rawProfileStr) : null;
  return {rawProfileStr, preset, frame:preset?.presetFrame};
}

export function prepareCopilotMessages({messages,context,settings,profileId,frameSources={}}) {
  const {preset,frame} = copilotPreset(settings,context,profileId);
  const framed = assemblePresetFrame(messages,context,frame,frameSources);
  return postProcessSubApiMessages(framed,preset?.promptPostprocess || 'strict');
}

export function buildWorkbenchRequestMessages(request, {settings, availablePacks, batchRows} = {}) {
  const input = {...request.input, settings, includeStory:request.includeStory === true};
  switch (request.mode) {
    case 'survey': return buildSurveyEvalMessages({...input, availablePacks:availablePacks || []});
    case 'batch': return buildStatelessChecklistBatchMessages({...input,
      batchRows:batchRows ?? input.checklist?.slice(0,request.batchSize)});
    case 'discussion': return buildDiscussionTurnMessages(input);
    case 'summary': return buildSummaryDraftMessages(input);
    default: throw Error('无法识别工作台任务。');
  }
}

// LJ-4.4-WORKBENCH-PACKET: preview, clipboard and transport share one expansion per current input.
export function createWorkbenchPacketSource() {
  const lastByMode = new Map();
  return function packet(request, {settings, context, availablePacks, batchRows, messages} = {}) {
    const source = messages ?? buildWorkbenchRequestMessages(request,{settings,availablePacks,batchRows});
    const {rawProfileStr,preset,frame} = copilotPreset(settings,context,request.profileId);
    if (request.profileId && request.profileId !== '__active__' && !rawProfileStr) throw Error(UNBOUND_SUB_API_ERROR);
    const ctx = (typeof context === 'function' ? context() : context) || {};
    const attached = frame && frame.mode !== 'off';
    const blocks = attached ? framePresetBlocks(ctx,frame.name,frame.mode === 'live') : [];
    const key = JSON.stringify([request.draftKey, source, rawProfileStr, preset?.promptPostprocess, frame, blocks,
      ctx.chatId, ctx.characterId, ctx.name1, ctx.name2,
      taskStoryExcerpt(source,ctx,frame?.historyDepth)]);
    const previous = lastByMode.get(request.mode);
    if (previous?.key === key) return previous.packet;
    const final = prepareCopilotMessages({messages:source,context:ctx,settings,profileId:request.profileId});
    const packet = {messages:final,text:final.map(message=>message.content).join('\n\n'),
      tokens:final.reduce((n,message)=>n+estimateTextTokens(message.content)+4,0),command:source.at(-1)?.content};
    lastByMode.set(request.mode,{key,packet});
    return packet;
  };
}

export function assembleCopilotPrompt({settings,context,includeStory=false,profileId,project={},targetNode,
  userRequest='',customIdea='',worldNotes='',stageProseStyle='',blueEntries=[],workshopSummaryEntries=[],
  pickedTitles=[],checklistRows=[],taskKind='place-batch'} = {}) {
  const rows = checklistRows.filter(row=>row && !row.done);
  if (!rows.length) rows.push({kind:taskKind==='slice-batch' ? 'SLICE' : taskKind==='general-mat' ? 'MAT' : 'PLACE',
    name:targetNode?.name || project.title || '本轮目标',brief:userRequest});
  const typeRows = project.mapId || project.packKind || project.workbenchCategories ? workbenchSpatialTree(project).rows : null;
  const request = {mode:'batch',profileId,includeStory,batchSize:workbenchBatchSize(rows.length),input:{
    draft:project, targetNode, checklist:rows, customIdea:rows[0]?.brief===userRequest ? customIdea : [customIdea,userRequest].filter(Boolean).join('\n'),
    spatialTitles:buildTitlesOnlySpatialTree(project.nodes || project.places,typeRows), worldNotes,stageProseStyle,
    typeDirectory:typeRows && rows.some(needsWorkbenchTypeDirectory) ? workbenchTypeDirectory(typeRows) : '',
    blueEntries,workshopSummaryEntries,pickedTitles,
  }};
  return createWorkbenchPacketSource()(request,{settings,context}).text;
}

export function sendIndependentCopilotRequest(options = {}) {
  if (!options.batchCount) return sendCopilotRequest(options);
  const {preset} = copilotPreset(options.settings,options.context,options.profileId);
  const timeoutSec = workbenchBatchTimeout(options.batchCount,preset?.timeoutSec);
  return withSubApiDeadline({signal:options.signal,timeoutMs:timeoutSec*1000},
    signal => sendCopilotRequest({...options,timeoutSec,signal}));
}

async function sendCopilotRequest({
  frameSources = {}, preparedMessages,
  context,
  settings = null,
  customSender = null,
  profileId = '__active__',
  messages = [],
  maxTokens = 2800,
  timeoutSec,
  includePreset = false,
  stream = true,
  enableWebSearch = undefined,
  signal = null,
  onStream = null,
} = {}) {
  const normalizedMessages = (Array.isArray(messages) ? messages : [{ role: 'user', content: String(messages || '') }])
    .filter(m => m && String(m.content || '').trim())
    .map(m => m.role && typeof m.content === 'string' ? m : {role:m.role || 'user',content:String(m.content)});

  if (!normalizedMessages.length) {
    throw new Error('发送内容为空，请先输入指令或勾选待写目标。');
  }

  const {rawProfileStr,preset,frame} = copilotPreset(settings,context,profileId);
  if (!rawProfileStr) throw new Error(UNBOUND_SUB_API_ERROR);
  if (!customSender) {
    const named = rawProfileStr.replace(/^st_profile:/u, '');
    const selected = preset ? resolveSubApiSlotConfig({ ...settings,
      subApiBindings: { ...settings?.subApiBindings, authorWorkbench: rawProfileStr } }, 'authorWorkbench', context) : null;
    const config = selected ? { ...selected.config, presetFrame:frame }
      : applySubApiTaskReasoning({ mode: named === '__active__' ? 'st_main' : 'st_profile', profileId: named, maxTokens },settings,'authorWorkbench');
    let partial = '';
    let reasoning = '';
    try {
      const res = await sendSubApiRequest({ context, config: { ...config, includePreset, enableWebSearch, ...(timeoutSec && {timeoutSec}) },
        ...(timeoutSec && {maxTokens:Math.min(maxTokens,config.maxTokens || maxTokens)}),
        apiKey: selected?.apiKey || '',
        messages: normalizedMessages, preparedMessages, frameSources, stream, requireEndMarker: false, signal,
        onProgress: info => {
          reasoning = info.reasoningText;
          const next = info.rawPartialText || info.partialText || '';
          if (next !== partial) { partial = next; onStream?.(next); }
        } });
      return { content: res.text, reasoning: res.reasoningText || '', transport: res.transport, aborted: Boolean(signal?.aborted) };
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') return { content: partial, reasoning, aborted: true };
      throw err;
    }
  }

  const resolvedProfileId = rawProfileStr.startsWith('st_profile:')
    ? rawProfileStr.slice('st_profile:'.length).trim()
    : rawProfileStr;

  if (customSender && resolvedProfileId !== '__active__' && !rawProfileStr.startsWith('custom:')) {
    requireNamedSubApiProfile(context, resolvedProfileId, true);
  }

  const complete = payload => {
    const reply = finalizeSubApiReply(payload,{maxTokens});
    return {content:reply.text,reasoning:reply.reasoningText,aborted:false};
  };
  let rawResult;
  try {
    const outgoing = preparedMessages ? postProcessSubApiMessages(preparedMessages)
      : prepareCopilotMessages({messages:normalizedMessages,context,settings,profileId,frameSources});
    const config = applySubApiTaskReasoning({...preset,profileId:resolvedProfileId},settings,'authorWorkbench');
    rawResult = await sendWithAdapterReasoning(customSender,{profileId:resolvedProfileId,messages:outgoing,
      maxTokens,includePreset:Boolean(includePreset && !frameSources.directoryOnly && (!frame || frame.mode === 'off')),stream,enableWebSearch,signal},config);
  } catch (err) {
    if (signal?.aborted || err?.name === 'AbortError' || err?.cause?.name === 'AbortError') {
      return { content: '', reasoning: '', aborted: true };
    }
    throw cleanSubApiError(err);
  }

  // Handle streaming AsyncGenerator factory `() => AsyncGenerator<{ text, state }>`
  if (typeof rawResult === 'function') {
    let latestText = '';
    let latestReasoning = '';
    const usage = {};
    let finishReason = '';
    const partial = () => ({
      content: stripEjsTemplates(latestText, {partial:true}),
      reasoning: stripEjsTemplates(latestReasoning, {partial:true}),
      aborted:true,
    });
    try {
      for await (const chunk of rawResult()) {
        if (signal?.aborted) {
          return partial();
        }
        if (typeof chunk === 'string') {
          latestText = chunk;
        } else if (chunk && typeof chunk === 'object') {
          if (typeof chunk.text === 'string') latestText = chunk.text;
          else if (typeof chunk.content === 'string') latestText += chunk.content;
          latestReasoning = chunk.state?.reasoning ?? chunk.reasoning ?? chunk.reasoning_content ?? latestReasoning;
          finishReason = chunk.finishReason || chunk.finish_reason || chunk.state?.finishReason || finishReason;
          Object.assign(usage, subApiTokenUsage(chunk.state), subApiTokenUsage(chunk));
        }
        onStream?.(stripEjsTemplates(latestText, {partial:true}));
      }
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') {
        return partial();
      }
      throw cleanSubApiError(err);
    }
    return signal?.aborted ? partial() : complete({content:latestText,reasoning:latestReasoning,finishReason,...usage});
  }

  if (rawResult?.aborted || signal?.aborted) {
    return {content:stripEjsTemplates(typeof rawResult === 'string' ? rawResult : rawResult?.content ?? rawResult?.text, {partial:true}),
      reasoning:stripEjsTemplates(rawResult?.reasoning, {partial:true}),aborted:true};
  }
  const reply = complete(rawResult);
  onStream?.(reply.content);
  return reply;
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

// LJ-R62B-WORKSHOP-BOOKS: resolve each selection by its book and UID.
export async function boundWorkbenchWorldbooks(context) {
  const card = context?.characters?.[context?.characterId];
  if (!card) return [];
  let charLore = context.extensionSettings?.world_info?.charLore;
  if (context.loadWorldInfo && context.loadWorldInfo === globalThis.SillyTavern?.getContext?.()?.loadWorldInfo) {
    charLore = (await import('/scripts/world-info.js')).world_info?.charLore;
  }
  const avatar = card.avatar?.replace(/\.[^/.]+$/u, '');
  const extras = charLore?.find(row => row.name === avatar)?.extraBooks || [];
  return [...new Set([resolveActiveCharacterWorldbookName(context), ...(card.data?.extensions?.extra_worlds || []), ...extras]
    .map(name => String(name || '').trim()).filter(Boolean))];
}

export async function readWorkbenchWorldbook({bookName, context, fetcher = globalThis.fetch} = {}) {
  if (!bookName) return [];
  const response = await fetcher('/api/worldinfo/get', {
    method: 'POST', headers: buildHeaders(context), body: JSON.stringify({name:bookName}),
  });
  if (response.status === 404) return [];
  if (!response.ok) throw new Error('无法读取世界书《' + bookName + '》');
  return worldbookPickerEntries(bookName, await response.json()).map(entry => ({
    ...entry, checked: entry.light === 'blue',
    tokens: Math.max(1, estimateTextTokens(entry.title + '\n' + entry.content)),
  }));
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
  const cleanTitle = cleanLabelField(stripEjsTemplates(entryTitle));
  const cleanBody = cleanProseBody(stripEjsTemplates(entryBody));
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


function selectedLoreParts({mountCharWorldbook, blueEntries, mountWorkshopWorldbook, workshopSummaryEntries}) {
  const parts = [];
  for (const [enabled, entries, label] of [
    [mountCharWorldbook, blueEntries, '所选世界书设定'],
    [mountWorkshopWorldbook, workshopSummaryEntries, '工坊已审阶段总结'],
  ]) {
    if (!enabled) continue;
    for (const entry of subApiWorldbookEntries(entries)) {
      if (!entry || entry.checked === false || !String(entry.content || '').trim()) continue;
      parts.push(worldbookFramePart(entry,'[' + label + ' · ' + entry.title + ']'));
    }
  }
  return parts;
}

/**
 * Extracts ONLY spatial directory titles (0 bytes of place `body`, `summary`, or `exclusiveEntries`!).
 */
export function buildTitlesOnlySpatialTree(places = [],typeRows,{focusIds=[],hints=[]}={}) {
  const list = Array.isArray(places) ? places : [];
  const byId = new Map(list.map(p => [p.id, p]));
  let chosen = list;
  if (list.length > 100) {
    const selected = new Set();
    const includeFamily = place => {
      while (place && !selected.has(place) && selected.size < 100) {
        selected.add(place);
        place=byId.get(place.parentId);
      }
    };
    for (const id of focusIds) includeFamily(byId.get(id));
    const terms = hints.filter(Boolean), exact = new Set(terms), text = terms.join('\n');
    for (const place of list) if (exact.has(place.id) || exact.has(place.name)) includeFamily(place);
    const mentioned = list.filter(p=>p.name?.length>=2 && text.includes(p.name)).sort((a,b)=>b.name.length-a.name.length);
    for (const place of mentioned) includeFamily(place);
    for (const place of list) {
      if (selected.size>=100) break;
      selected.add(place);
    }
    chosen=list.filter(place=>selected.has(place));
  }
  return chosen.map(p => {
    const parent = p.parentId ? byId.get(p.parentId) : null;
    const label = cleanLabelField(p.name) || p.id;
    const type = cleanLabelField(typeRows?.get(p.typeId)?.name || p.type || p.category || '');
    const owner=parent ? cleanLabelField(parent.name) || parent.id : p.parentId;
    return `- ${label}${type ? `（${type}）` : ''}${p.hasSubMap ? ' [含子平面图]' : ''}${owner ? ` ← 上级：${owner}` : ' ← 顶层'} [${p.id}]`;
  });
}

/**
 * Survey Evaluation Request: receives ONLY pack directory titles (0 bytes of local pack prose!).
 */
export function buildSurveyEvalMessages({
  settings, includeStory = false, stageProseStyle = '',
  draft,
  themes = [],
  scaleLabel = '中型舞台（10～35 处点位与切片）',
  customIdea = '',
  worldNotes = '',
  bookTitles = [],
  availablePacks = [],
} = {}) {
  const packCatalogLines = (availablePacks || []).slice(0, 48).map(p =>
    `- ${p.category} | ${p.id} | ${cleanLabelField(p.title)}${p.badge ? `（${cleanLabelField(p.badge)}）` : ''}`,
  );

  const questionnaire = [
    draft?.title && '作品名称：'+draft.title,
    draft?.calendarRule && '作品历法：'+draft.calendarRule,
    themes.length && '题材倾向：'+themes.join(' ＋ '),
    '作者当前包形态：'+(draft?.packKind || 'board-addon'),
    '预估规模：'+scaleLabel,
  ].filter(Boolean).join('\n');
  return buildTaskMessages({settings,includeStory,taskKey:'workbenchSurvey',slots:{
    project_survey:questionnaire, user_override:customIdea, stage_prose_style:stageProseStyle,
    world_lore:[worldNotes,bookTitles.length ? '已勾选的世界书目录（仅标题）：'+bookTitles.join('、') : ''].filter(Boolean).join('\n\n'),
    pack_catalog:packCatalogLines.join('\n'),
  },command:'评估本次开局问卷，给出建议与待写清单。'});
}

function projectDraftText(draft, targetNode) {
  return [draft?.title && '作品：'+draft.title,draft?.packKind && '包形态：'+draft.packKind,
    draft?.mapId && '目标底图 '+draft.mapId,
    draft?.calendarRule && '当前地区历法：'+draft.calendarRule,
    targetNode?.name && '当前聚焦节点：'+targetNode.name+(targetNode.type ? '（'+targetNode.type+'）' : ''),
    targetNode?.summary && '聚焦点简介：'+targetNode.summary].filter(Boolean).join('\n');
}

function spatialCatalogText(treeLines,pickedTitles,typeDirectory) {
  return [treeLines.join('\n'),pickedTitles.length && '已勾参考目录名（仅标题）：'+pickedTitles.join('、'),
    typeDirectory && '可选地点分类（TYPE 优先填方括号中的编号）\n'+typeDirectory].filter(Boolean).join('\n');
}

/**
 * Stateless Checklist Batch Request (`carryPriorProse === false` IRON LAW):
 * - Carries only fixed rules, checked books, the spatial directory and this batch of targets.
 * - NEVER carries `aiChatHistory`, NEVER carries prior batches' generated prose, NEVER carries existing `place.body`!
 */
export function buildStatelessChecklistBatchMessages({
  settings, includeStory = false, stageProseStyle = '',
  draft, targetNode, typeDirectory,
  spatialTitles,
  worldNotes = '',
  customIdea = '',
  mountCharWorldbook = true,
  blueEntries = [],
  mountWorkshopWorldbook = true,
  workshopSummaryEntries = [],
  pickedTitles = [],
  batchRows = [],
} = {}) {
  const rows = batchRows || [];
  if (!rows.length) {
    throw new Error('当前批次没有待生成的目标项。');
  }

  const loreParts = selectedLoreParts({ mountCharWorldbook, blueEntries, mountWorkshopWorldbook, workshopSummaryEntries });
  const treeLines = spatialTitles ?? buildTitlesOnlySpatialTree(draft?.places || []);
  const cleanPickedTitles = (pickedTitles || []).map(t => cleanLabelField(t)).filter(Boolean).slice(0, 50);

  const targets = rows.map((r,idx) =>
    (idx+1)+'. TASK_ID: '+(r.id || String(idx+1))+' ｜ 类别：'+r.kind+' ｜ 名称：'+r.name+' ｜ 上级/支系：'+(r.parent || '顶层')
    +(r.targetRef ? ' ｜ TARGET_ID: '+r.targetRef : '')+' ｜ 切入点：'+(r.brief || '按舞台设定展开空间细节'));
  return buildTaskMessages({settings,includeStory,taskKey:'workbenchChecklist',slots:{
    user_override:customIdea, stage_prose_style:stageProseStyle, world_lore:[worldNotes,...loreParts].filter(Boolean).join('\n\n'),
    project_draft:projectDraftText(draft,targetNode), spatial_catalog:spatialCatalogText(treeLines,cleanPickedTitles,rows.some(needsWorkbenchTypeDirectory) && typeDirectory),
    batch_targets:targets.join('\n'),
  },command:'按本批待写目标逐项创作，交给作者审改。'});
}

/**
 * Independent Copilot Discussion Turn (used for planning checklist, discussing layout, or single-item drafting).
 */
export function buildDiscussionTurnMessages({
  settings, includeStory = false, stageProseStyle = '',
  draft,
  spatialTitles, typeDirectory,
  worldNotes = '',
  customIdea = '',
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
  const loreParts = selectedLoreParts({ mountCharWorldbook, blueEntries, mountWorkshopWorldbook, workshopSummaryEntries });
  const treeLines = spatialTitles ?? buildTitlesOnlySpatialTree(draft?.places || []);
  const cleanPickedTitles = (pickedTitles || []).map(t => cleanLabelField(t)).filter(Boolean).slice(0, 40);
  const pendingRows = (checklist || []).filter(r => !r.done).slice(0, 30);

  const taskQuickPrompts = {
    'tree-pack':'请规划 3～6 个空间层级节点，有楼层或园区的容器标明下属平面。',
    'place-batch': targetNode ? '请扩写「'+targetNode.name+'」的常驻环境正文与一句话简介。' : '请为舞台生成 2～3 个核心具名地点的简介与常驻正文。',
    'slice-batch': targetNode ? '请为「'+targetNode.name+'」补充 2～3 条不同时段或天气的专属条件切片。' : '请补充 2～3 条特定时段或天气的专属条件切片。',
    'general-mat':'请为本作品生成两篇通用背景词条。',
    'plan-checklist':'请增补或优化待写清单，暂不展开长正文。',
  };
  const finalUserText = String(userMessage || '').trim() ? userMessage : taskQuickPrompts[taskKind] || taskQuickPrompts['place-batch'];
  const recentTurns = (chatHistory || [])
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && String(m.text || m.content || '').trim())
    .slice(-10)
    .map(m => ({
      role: m.role,
      content: String(m.text || m.content),
    }));

  return buildTaskMessages({settings,includeStory,taskKey:'workbenchDiscussion',slots:{
    user_override:customIdea, stage_prose_style:stageProseStyle, world_lore:[worldNotes,...loreParts].filter(Boolean).join('\n\n'),
    project_draft:projectDraftText(draft,targetNode), spatial_catalog:spatialCatalogText(treeLines,cleanPickedTitles,typeDirectory),
    batch_targets:formatChecklistLines(pendingRows),
  },history:recentTurns,command:finalUserText,latestQuestion:finalUserText});
}

/**
 * Stage Summary Distillation Request (produces editable draft for human approval card; NEVER writes to World Info directly!).
 */
export function buildSummaryDraftMessages({
  settings, includeStory = false, stageProseStyle = '', draft, chatHistory = [], worldNotes = '',
} = {}) {
  const transcript = (chatHistory || [])
    .filter(m => ['user','assistant'].includes(m?.role) && String(m.text || m.content || '').trim())
    .map(m => `[${m.role === 'user' ? '作者' : 'AI参谋'}] ${String(m.text || m.content)}`)
    .join('\n\n');

  return buildTaskMessages({settings,includeStory,taskKey:'workbenchSummary',slots:{
    project_draft:projectDraftText(draft), discussion_record:transcript, stage_prose_style:stageProseStyle, world_lore:worldNotes,
  },command:'请从上述讨论中提炼已拍板的阶段共识，供作者审改确认。'});
}

/**
 * Executes 1 batch (`runAll: false`) or all remaining batches (`runAll: true`) from the target checklist.
 * Each batch starts with a fresh prompt and completes only targets matched to closed blocks.
 */
export async function runStatelessChecklistQueue({
  settings, checklist = [], batchSize = 3, runAll = false,
  sendBatch,
  onBatchStart = null,
  onBatchStream = null,
  onBatchDone = null,
  signal = null,
  ...input
} = {}) {
  const clampedSize = workbenchBatchSize(batchSize);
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
    const messages = buildWorkbenchRequestMessages({mode:'batch',input,includeStory:input.includeStory},{settings,batchRows});

    let response, interrupted, latest = '';
    try {
      response = await sendBatch({messages,batchIndex:b+1,totalBatches,batchRows,signal,
        onStream: text => {
          latest = text;
          onBatchStream?.({batchIndex:b+1,totalBatches,text});
        }});
    } catch (error) { interrupted = error; }
    const rawText = String(response?.content || latest);
    const parsed = parseDelimitedBlocks(rawText, {requireClosedEnd:true});
    const {items, warnings} = matchWorkbenchBatch(batchRows, parsed.items);
    warnings.push(...parsed.warnings);
    const remaining = batchRows.filter(row => !row.done);
    if (remaining.length) warnings.push('未完成：'+remaining.map(row=>row.name).join('、'));
    allItems.push(...items);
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
      aborted: Boolean(interrupted || response?.aborted || signal?.aborted),
    });

    if (interrupted && !signal?.aborted) throw interrupted;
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
