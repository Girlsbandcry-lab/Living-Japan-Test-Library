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
  const order = (orders.find(row => Number(row.character_id) === 100001) ||
    orders.find(row => Number(row.character_id) === 100000) || orders[0])?.order || [];
  const arranged = new Map(order.map(row => [row.identifier, row.enabled !== false]));
  const orderedIds = strings([...arranged.keys(), ...prompts.keys()]);
  return orderedIds.filter(id => prompts.has(id)).map(id => {
    const prompt = prompts.get(id);
    return {
      id, label: prompt.name || id, content: String(prompt.content || ''),
      role: ['assistant', 'user', 'system'].includes(prompt.role) ? prompt.role : 'system',
      slot: Boolean(prompt.marker),
      enabled: order.length ? arranged.get(id) === true : prompt.enabled !== false,
    };
  });
}

export function orderFrameBlocks(blocks, order = []) {
  const byId = new Map(blocks.map(block => [block.id, block]));
  return strings([...order, ...byId.keys()]).map(id => byId.get(id)).filter(Boolean);
}

// Keep the ordinary message and its selected source parts together until the final provider is chosen.
export function worldbookFramePart(entry, title) {
  return {slot:Number(entry.position) === 1 ? 'worldInfoAfter' : 'worldInfoBefore',
    content:title + '\n' + String(entry.content || '').trim()};
}

const sourceParts = Symbol('Living Japan selected message sources');
export function makeSlottedMessage(role, parts, separator = '\n') {
  const used = parts.filter(part => typeof part === 'string' ? part.trim() : part?.content?.trim());
  const message = {role, content:used.map(part => typeof part === 'string' ? part : part.content).join(separator)};
  if (used.some(part => typeof part !== 'string')) Object.defineProperty(message,sourceParts,{value:{used,separator}});
  return message;
}

const cardSlots = {personaDescription:'persona',charDescription:'description',charPersonality:'personality',scenario:'scenario',dialogueExamples:'mesExamples'};
export function frameSlotLabel(id) {
  const name = ({worldInfoBefore:'前置世界书',worldInfoAfter:'后置世界书',chatHistory:'聊天与当前任务',personaDescription:'玩家人设',
    charDescription:'角色描述',charPersonality:'角色性格',scenario:'情景',dialogueExamples:'对话示例'})[id];
  return name ? '插槽 · ' + name : '插槽';
}

function expandFrameText(text, ctx, latestInput) {
  const pieces = String(text).split(/(\{\{lastUserMessage\}\})/giu);
  return pieces.map(piece => /^\{\{lastUserMessage\}\}$/iu.test(piece) ? latestInput :
    (piece && typeof ctx.substituteParams === 'function' ? ctx.substituteParams(piece) : piece)).join('');
}

function storyTurns(ctx, depth) {
  const rows = (Array.isArray(ctx.chat) ? ctx.chat : []).filter(row => !row?.is_system && !row?.extra?.isHidden && String(row?.mes || '').trim());
  return (depth ? rows.slice(-depth) : rows).map(row => ({role:row.is_user ? 'user' : 'assistant', content:String(row.mes)}));
}

// LJ-R62A-PRESET-BLOCKS: only the current task fills slots; neither prompts nor host prompt_order are mutated.
export function assemblePresetFrame(messages, context, frame, sources = {}) {
  if (sources.directoryOnly) return messages;
  const config = normalizePresetFrame(frame);
  if (config.mode === 'off') return messages;
  const live = config.mode === 'live';
  const blocks = framePresetBlocks(context, config.name, live);
  if (!blocks.length) throw new Error(live ? '当前酒馆聊天预设没有可用提示块。' : '所选聊天预设已移除或没有提示块，请重新挑选。');
  const selected = new Set(config.selected);
  const picked = orderFrameBlocks(blocks, live ? [] : config.order).filter(b => live ? b.enabled : selected.has(b.id));
  const ctx = hostContext(context);
  const slots = new Set(picked.filter(block=>block.slot).map(block=>block.id));
  const material = new Map();
  const task = [];
  for (const message of messages) {
    const parts = message[sourceParts];
    if (!parts) {task.push({role:message.role,content:message.content});continue;}
    const remaining = [];
    for (const part of parts.used) {
      if (typeof part === 'string') {remaining.push(part);continue;}
      let id = part.slot;
      if (!slots.has(id) && ['worldInfoBefore','worldInfoAfter'].includes(id)) id = ['worldInfoBefore','worldInfoAfter'].find(key=>slots.has(key));
      if (!id || !slots.has(id)) {remaining.push(part.content);continue;}
      if (!material.has(id)) material.set(id,[]);
      material.get(id).push({role:'system',content:part.content});
    }
    if (remaining.length) task.push({role:message.role,content:remaining.join(parts.separator)});
  }
  const turns = sources.workbench && slots.has('chatHistory') ? storyTurns(ctx,config.historyDepth) : [];
  const latestInput = String(sources.latestInput || task.findLast(m=>m.role === 'user')?.content || '');
  const card = sources.workbench && picked.some(b=>b.slot && Object.hasOwn(cardSlots,b.id)) ? ctx.getCharacterCardFields?.() || {} : {};
  const result = [];
  const savedVars = [];
  try {
    for (const holder of [ctx.chatMetadata,ctx.extensionSettings?.variables]) {
      if (!holder) continue;
      const key = holder === ctx.chatMetadata ? 'variables' : 'global';
      const original = holder[key];
      if (original && typeof original === 'object') {holder[key] = structuredClone(original);savedVars.push([holder,key,original]);}
    }
    for (const block of picked) {
      if (!block.slot) {
        const content = expandFrameText(block.content,ctx,latestInput);
        if (content.trim()) result.push({role:block.role,content});
      } else if (block.id === 'chatHistory') {
        const leading = task[0]?.role === 'system' ? 1 : 0;
        result.push(...task.slice(0,leading),...turns,...task.slice(leading));
      } else if (material.has(block.id)) {
        result.push(...material.get(block.id));
      } else if (Object.hasOwn(cardSlots,block.id) && card[cardSlots[block.id]]) {
        result.push({role:'system',content:expandFrameText(card[cardSlots[block.id]],ctx,latestInput)});
      }
    }
  } finally {
    for (const [holder,key,original] of savedVars.reverse()) holder[key]=original;
  }
  if (!slots.has('chatHistory')) result.push(...task);
  return result;
}
