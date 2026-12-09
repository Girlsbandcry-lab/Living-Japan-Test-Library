import { applyAdvancedBody, parseAdvancedFields } from './sub-api-options.js';
import { subApiProfileInventory } from './sub-api-bindings.js';

export function namedProfileOverrides(ctx, profileId, config) {
  const profile = hostProfile(ctx, profileId);
  if (profile?.api !== 'custom') return {};
  const {extraBody, excludeBody, extraHeaders} = parseAdvancedFields(config);
  const base = ['low', 'medium', 'high'].includes(config.reasoningEffort) ? {reasoning_effort:config.reasoningEffort} : {};
  const additions = applyAdvancedBody(base, {extraBody, excludeBody, sendTemperature:config.sendTemperature !== false});
  const removed = excludeBody.filter(key => !key.includes('.'));
  if (config.sendTemperature === false && !removed.includes('temperature')) removed.push('temperature');
  for (const path of excludeBody.filter(key => key.includes('.'))) {
    const root = path.split('.')[0];
    if (!removed.includes(root) && !Object.hasOwn(additions,root)) {
      throw new Error('酒馆具名方案只能排除顶层参数，或排除本次附加对象里的子字段。此嵌套参数请在自填副接口预设中设置。');
    }
  }
  const headers = {};
  for (const [key,value] of Object.entries(extraHeaders)) {
    const name = key.toLowerCase();
    headers[name === 'authorization' ? 'Authorization' : name === 'content-type' ? 'Content-Type' : key] = value;
  }
  return {
    ...(Object.keys(additions).length ? {custom_include_body:JSON.stringify(additions)} : {}),
    ...(removed.length ? {custom_exclude_body:JSON.stringify(removed)} : {}),
    ...(Object.keys(headers).length ? {custom_include_headers:JSON.stringify(headers)} : {}),
  };
}

const temperatureConflict = '已关闭发送温度，但酒馆无法保证这份预设省略温度。请在制作台取消「附带当前通道采样预设参数」，或选用自填副接口后重试。';

function keepNativeCustomExclusions(data) {
  if (data.chat_completion_source !== 'custom' || !data.custom_include_body) return;
  const text = data.custom_exclude_body;
  let removed = [];
  if (text) {
    try {
      const parse = globalThis.SillyTavern?.libs?.yaml?.parse || JSON.parse;
      const previous = parse(text);
      removed = Array.isArray(previous) ? previous : typeof previous === 'string' ? [previous] : Object.keys(previous || {});
    } catch {
      throw new Error('无法核对酒馆自定义连接的排除参数，请取消「附带当前通道采样预设参数」后重试。');
    }
  }
  data.custom_exclude_body = JSON.stringify([...new Set([...removed, 'temperature'])]);
}

export async function processMainProfileRequest(ctx, type, payload, options, config, signal) {
  const service = type === 'openai' ? ctx.ChatCompletionService : ctx.TextCompletionService;
  if (config.sendTemperature !== false || !options.presetName) return service.processRequest(payload, options, true, signal);
  const manager = ctx.getPresetManager?.(type);
  if (!manager?.getCompletionPresetByName) throw new Error(temperatureConflict);
  const preset = manager.getCompletionPresetByName(options.presetName);
  const nativeOptions = {...options, presetName: undefined};
  if (!preset) return service.processRequest(payload, nativeOptions, true, signal);
  if (!service.createRequestData || !service.presetToGeneratePayload) throw new Error(temperatureConflict);
  // processRequest strips undefined before merging presets. Use the public final merge instead.
  const result = await service.presetToGeneratePayload(preset, {}, {...service.createRequestData(payload), temperature: undefined});
  delete result.temperature;
  keepNativeCustomExclusions(result);
  signal?.throwIfAborted();
  return service.processRequest(result, nativeOptions, true, signal);
}

export function hostProfile(ctx, id) {
  return subApiProfileInventory(ctx).profiles.find(p => p.id === id) || ctx.ConnectionManagerRequestService?.getProfile?.(id);
}

export async function checkNamedPresetTemperature(ctx, id, messages, signal) {
  const profile = hostProfile(ctx, id);
  if (profile?.api === 'custom') return true;
  if (!profile?.preset) return false;
  const {preset: name, model, api} = profile;
  const type = ctx.CONNECT_API_MAP?.[api]?.selected;
  const manager = type && ctx.getPresetManager?.(type);
  if (!manager?.getCompletionPresetByName) throw new Error(temperatureConflict);
  const preset = manager.getCompletionPresetByName(name);
  if (!preset) return false;
  const service = type === 'openai' ? ctx.ChatCompletionService : ctx.TextCompletionService;
  if (!service?.presetToGeneratePayload) throw new Error(temperatureConflict);
  const prompt = messages.map(message => ({...message}));
  const overrides = type === 'openai' ? {messages: prompt, model} : {prompt, model};
  const preview = await service.presetToGeneratePayload(preset, {}, overrides);
  if (preview.temperature !== undefined) throw new Error(temperatureConflict);
  signal?.throwIfAborted();
  const current = hostProfile(ctx, id);
  if (current?.preset !== name || current?.model !== model || current?.api !== api || manager.getCompletionPresetByName(name) !== preset) {
    throw new Error('酒馆的连接或生成预设刚刚变更，请重新发送。');
  }
  return true;
}
