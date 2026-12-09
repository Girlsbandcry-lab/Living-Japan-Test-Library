const strings = values => Array.isArray(values) ? [...new Set(values.filter(value => typeof value === 'string' && value))] : [];

export function normalizePresetFrame(frame = {}) {
  return {
    mode: ['selected', 'live'].includes(frame?.mode) ? frame.mode : 'off',
    name: typeof frame?.name === 'string' ? frame.name : '',
    order: strings(frame?.order),
    selected: strings(frame?.selected),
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

export function frameTaskSlot(blocks) {
  return blocks.find(b => b.slot && b.id === 'chatHistory') || blocks.find(b => b.slot);
}

// LJ-R62A-PRESET-BLOCKS: only the current task fills slots; neither prompts nor host prompt_order are mutated.
export function assemblePresetFrame(messages, context, frame) {
  const config = normalizePresetFrame(frame);
  if (config.mode === 'off') return messages;
  const live = config.mode === 'live';
  const blocks = framePresetBlocks(context, config.name, live);
  if (!blocks.length) throw new Error(live ? '当前酒馆聊天预设没有可用提示块。' : '所选聊天预设已移除或没有提示块，请重新挑选。');
  const selected = new Set(config.selected);
  const picked = orderFrameBlocks(blocks, live ? [] : config.order).filter(b => live ? b.enabled : selected.has(b.id));
  const taskSlot = frameTaskSlot(picked);
  const result = [];
  for (const block of picked) {
    if (!block.slot) {
      if (block.content.trim()) result.push({ role: block.role, content: block.content });
    } else if (block === taskSlot) {
      result.push(...messages);
    }
  }
  if (!taskSlot) result.push(...messages);
  return result;
}
