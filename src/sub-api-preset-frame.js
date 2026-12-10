import {stripEjsTemplates} from './sub-api-text.js';
import { TASK_SYSTEM_PROMPTS, taskSystemPrompt } from './task-system-prompts.js';
import { compileTaskPrompt, orderedTaskSlots } from './task-prompt-materials.js';
import { expandPaceRule } from './cast-story-period.js';
import { assistantStoryText, readStoryFloor } from './chat-story-floor.js';

const strings = values => Array.isArray(values) ? [...new Set(values.filter(value => typeof value === 'string' && value))] : [];

export function normalizePresetFrame(frame = {}) {
  return {
    mode: ['selected', 'live'].includes(frame?.mode) ? frame.mode : 'off',
    name: typeof frame?.name === 'string' ? frame.name : '',
    order: strings(frame?.order),
    selected: strings(frame?.selected),
    ...(Number.isInteger(frame?.historyDepth) && frame.historyDepth >= 0 ? {historyDepth:frame.historyDepth} : {}),
  };
}

const hostContext = context => (typeof context === 'function' ? context() : context) || {};
const managerFor = context => hostContext(context).getPresetManager?.('openai');

export function availableFramePresets(context) {
  const manager = managerFor(context);
  const list = manager?.getPresetList?.() || {};
  const names = list.preset_names ?? list.presetNames;
  const saved = Array.isArray(names) ? strings(names) : names ? Object.keys(names) : strings(list.presets?.map(p => p?.name));
  return { names: saved, active: manager?.getSelectedPresetName?.() || '' };
}

function readSavedPreset(context, name) {
  const manager = managerFor(context);
  const preset = manager?.getCompletionPresetByName?.(name);
  if (preset) return preset;
  const list = manager?.getPresetList?.() || {};
  const names = list.preset_names ?? list.presetNames;
  const index = Array.isArray(names) ? names.indexOf(name) : names && Object.hasOwn(names, name) ? names[name] : -1;
  return list.presets?.[index] || list.presets?.find(p => p?.name === name);
}

export function framePresetBlocks(context, name, live = false) {
  const ctx = hostContext(context);
  const preset = live ? ctx.chatCompletionSettings : readSavedPreset(ctx, name);
  if (!Array.isArray(preset?.prompts)) return [];
  const prompts = new Map(preset.prompts.filter(p => p?.identifier).map(p => [p.identifier, p]));
  const orders = (preset.prompt_order || []).filter(row => Array.isArray(row?.order));
  const owner = orders.find(row => Number(row.character_id) === 100001) ||
    orders.find(row => Number(row.character_id) === 100000) || orders[0];
  const arranged = new Map(owner?.order.map(row => [row.identifier, row.enabled === true]));
  const orderedIds = owner ? [...arranged.keys()] : [...prompts.keys()];
  return orderedIds.filter(id => prompts.has(id)).map(id => {
    const prompt = prompts.get(id);
    return {
      id, label: prompt.name || id, content: String(prompt.content ?? ''),
      role: ['assistant', 'user', 'system'].includes(prompt.role) ? prompt.role : 'system',
      slot: Boolean(prompt.marker), absolute: prompt.injection_position === 1,
      depth: prompt.injection_depth, priority: prompt.injection_order,
      enabled: owner ? arranged.get(id) : prompt.enabled !== false,
    };
  });
}

export function orderFrameBlocks(blocks, order = []) {
  const byId = new Map(blocks.map(block => [block.id, block]));
  return strings([...order, ...byId.keys()]).map(id => byId.get(id)).filter(Boolean);
}


export function worldbookFramePart(entry, title) {
  const source = [entry.bookName, entry.uid != null ? 'UID ' + entry.uid : ''].filter(Boolean).join(' · ');
  return title + (source ? '（' + source + '）' : '') + '\n' + String(entry.content ?? '');
}

const present = value => typeof value === 'string' && value.trim().length > 0;
const taskSources = Symbol('Living Japan task material');

// LJ-SUBAPI-PERSONA: expression is user-authored text, separate from task rules and from host macros.
export function subApiPersonaText(settings) {
  const persona = stripEjsTemplates(settings?.subApiPersona);
  return settings?.subApiPersonaEnabled === true && present(persona) ? '【副 AI 说话人格与语气】\n' + persona : '';
}

// LJ-R62-SUBAPI-SECTIONS: only the task producer may designate a side-chat question or request main-chat excerpts.
function taskSections(info, excerpt) {
  const {spec, rule, slots, materials, persona} = info;
  const compiled = spec ? compileTaskPrompt(spec,rule,excerpt ? {...slots,story_excerpt:excerpt} : slots) :
    {instructions:rule,materials:materials.filter(present).join('\n\n')};
  const sections = [{role:'system',content:compiled.instructions}];
  if (persona) sections.push({role:'system',content:persona});
  if (compiled.materials) sections.push({role:'user',content:'【本次任务资料】\n' + compiled.materials});
  return sections;
}

// LJ-4.1-TASK-FRAME: visible rules, selected data, side chat and command share one request layout.
export function buildTaskMessages({settings, taskKey, instructions, slots = {}, requiredSlots = [], materials = [], history = [], command = '', latestQuestion = '', includeStory = false}) {
  const template = TASK_SYSTEM_PROMPTS[taskKey];
  const spec = template && {...template,format:template.formatFor?.(settings) ?? template.format,
    required:[...(template.required || []),...requiredSlots]};
  let rule = stripEjsTemplates(instructions ?? taskSystemPrompt(settings,taskKey));
  if (spec?.inlineRequired?.includes('时间切片与场外步频口径')) {
    const pace = '{{时间切片与场外步频口径}}';
    rule = expandPaceRule(rule.includes(pace) ? rule : rule+'\n'+pace,settings);
  }
  const info = {spec, rule, slots, materials, persona:subApiPersonaText(settings), latestQuestion, includeStory};
  const messages = taskSections(info);
  info.historyAt = messages.length;
  Object.defineProperty(messages[0],taskSources,{value:info});
  for (const turn of history) {
    if (['user','assistant'].includes(turn.role) && present(turn.content)) messages.push({role:turn.role, content:turn.content});
  }
  if (present(command)) messages.push({role:'user', content:command});
  return messages;
}

export function frameSlotLabel(id) {
  if (id === 'chatHistory') return '任务头尾分界';
  return '动态插槽 · 跳过';
}

export function frameBoundary(blocks) {
  const historyIndex = blocks.findIndex(block => block.id === 'chatHistory');
  if (historyIndex >= 0) return historyIndex;
  const postHistoryIndex = blocks.findIndex(block => block.id === 'jailbreak');
  return postHistoryIndex >= 0 ? postHistoryIndex : blocks.length;
}

function expandFrameText(text, ctx, latestQuestion) {
  const input = stripEjsTemplates(text).replace(/\{\{\s*(?:lastMessage|lastCharMessage)\s*\}\}/giu, '');
  // Restore the side-chat question after evaluating the frame, so macros inside the question stay verbatim.
  let marker = '\uE000LJ_QUESTION\uE001';
  while (input.includes(marker)) marker += '\uE001';
  const template = input.replace(/\{\{\s*lastUserMessage\s*\}\}/giu, latestQuestion ? marker : '');
  const result = ctx.substituteParams ? ctx.substituteParams(template, {replaceCharacterCard:false}) : template;
  return stripEjsTemplates(result.replaceAll(marker, () => stripEjsTemplates(latestQuestion)));
}

function storyExcerpt(ctx, depth = 5) {
  const chat = ctx.chat || [];
  const lines = [];
  for (let i=chat.length-1; i>=0 && (!depth || lines.length<depth); i--) {
    const row = readStoryFloor(chat[i]);
    if (!row) continue;
    const text = stripEjsTemplates(row.role === 'assistant' ? assistantStoryText(row.text) : row.text);
    if (present(text)) lines.push('['+(row.role === 'user' ? '用户' : '助手')+'] '+text);
  }
  return lines.reverse().join('\n\n');
}

// LJ-4.4-STORY-OPT-IN: preview and transport use the same task-level consent and material selection.
export function taskStoryExcerpt(messages, ctx, depth) {
  const info = messages[0]?.[taskSources];
  if (info?.includeStory !== true || (info.spec && !orderedTaskSlots(info.spec,info.rule).includes('story_excerpt'))) return '';
  return storyExcerpt(ctx,depth);
}

export function assemblePresetFrame(messages, context, frame, sources = {}) {
  if (sources.directoryOnly) return messages;
  const config = normalizePresetFrame(frame);
  const task = [...messages];
  const info = task[0]?.[taskSources];
  const ctx = hostContext(context);
  const excerpt = taskStoryExcerpt(task,ctx,config.historyDepth);
  if (excerpt) {
    if (info.spec) task.splice(0,info.historyAt,...taskSections(info,excerpt));
    else task.splice(info.historyAt,0,{role:'user',content:'【只读主聊天摘录】\n'+excerpt});
  }
  if (config.mode === 'off') return task;
  const live = config.mode === 'live';
  const available = framePresetBlocks(ctx,config.name,live);
  if (!available.length) throw new Error(live ? '当前酒馆聊天预设没有可用提示块。' : '所选聊天预设已移除或没有提示块，请重新挑选。');
  const blocks = orderFrameBlocks(available,live ? [] : config.order);
  const boundary = frameBoundary(blocks);
  const selected = new Set(config.selected);
  const head = [], tail = [], savedVars = [];
  try {
    for (const [holder,key] of [[ctx.chatMetadata,'variables'],[ctx.extensionSettings?.variables,'global']]) {
      if (!holder) continue;
      const existed = Object.hasOwn(holder,key), original = holder[key];
      holder[key] = structuredClone(original ?? {});
      savedVars.push({holder,key,original,existed});
    }
    for (const [index,block] of blocks.entries()) {
      if (block.slot || !(live ? block.enabled : selected.has(block.id))) continue;
      const content = expandFrameText(block.content,ctx,info?.latestQuestion || '');
      if (!present(content)) continue;
      if (index < boundary) head.push({role:info ? 'system' : block.role,content});
      else tail.push({role:block.role,content});
    }
  } finally {
    for (const {holder,key,original,existed} of savedVars.reverse()) {
      if (existed) holder[key] = original;
      else delete holder[key];
    }
  }
  return [...head,...task,...tail];
}
