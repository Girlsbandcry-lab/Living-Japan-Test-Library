import { normalizePresetFrame } from './sub-api-preset-frame.js';
import { normalizeAdvancedOptions } from './sub-api-options.js';

// LJ-R61A-PRESETS: the stored preset and the sending client share the same field contract.
const choice = (value, options, fallback) => options.includes(value) ? value : fallback;
const text = value => typeof value === 'string' ? value.trim() : '';
function bounded(value, fallback, min, max) {
  if (value == null || value === '' || !Number.isFinite(Number(value))) return fallback;
  return Math.min(max, Math.max(min, Number(value)));
}

export const SUB_API_FORMATS = Object.freeze({
  openai_chat: '兼容 OpenAI',
  openai_responses: '兼容 OpenAI Responses',
  claude_messages: '兼容 Claude Messages',
  gemini_interactions: '兼容 Gemini（generateContent）',
});

// LJ-5.1-REASONING: historical "none" omitted the parameter entirely.
export function normalizeSubApiReasoningEffort(value) {
  if (value === 'off') return 'off';
  return ['low', 'medium', 'high'].includes(value) ? 'low' : 'default';
}

export function applySubApiTaskReasoning(config, settings, slot) {
  const override = settings?.subApiTaskReasoning?.[slot];
  return ['default', 'off', 'low'].includes(override) ? { ...config, reasoningEffort: override } : config;
}

export function normalizeSubApiConfig(raw = {}) {
  const src = raw || {};
  const { extraHeaders, ...advanced } = normalizeAdvancedOptions(src);
  const mode = choice(src.mode, ['custom_direct', 'st_profile', 'st_main'], 'st_profile');
  return {
    mode,
    profileId: mode === 'st_main' ? '__active__' : text(src.profileId) || (src.presetId ? '' : '__active__'),
    ...(text(src.presetId) ? { presetId: text(src.presetId) } : {}),
    format: ['gemini','gemini_generate_content'].includes(src.format) ? 'gemini_interactions'
      : choice(src.format, Object.keys(SUB_API_FORMATS), 'openai_chat'),
    url: text(src.url),
    model: text(src.model),
    viaTavern: src.viaTavern !== false,
    timeoutSec: Math.round(bounded(src.timeoutSec, 300, 1, 86400)),
    stream: src.stream !== false,
    maxTokens: Math.round(bounded(src.maxTokens, 60000, 64, Number.MAX_SAFE_INTEGER)),
    temperature: Math.round(bounded(src.temperature, 1, 0, 2) * 100) / 100,
    ...advanced,
    reasoningEffort: normalizeSubApiReasoningEffort(src.reasoningEffort),
    presetFrame: normalizePresetFrame(src.presetFrame),
  };
}

export function normalizeSubApiPreset(raw = {}, index = 0) {
  const src = raw || {};
  const id = text(src.id).replace(/[^a-zA-Z0-9_-]/gu, '_') || (index ? 'custom_' + (index + 1) : 'custom_default');
  const name = (text(src.name) || '独立副接口预设 ' + (index + 1)).slice(0, 48);
  // LJ-R62A-DEFAULTS: migrate only the original seed, and remember when it has adopted these defaults.
  const seed = id === 'custom_default' && name === '默认独立副接口预设';
  const oldSeed = seed && !src.defaultsRevision && src.maxTokens === 8192 && src.temperature === 0.35 &&
    src.sendTemperature === true && src.promptPostprocess === 'default';
  const values = oldSeed ? { ...src, maxTokens: undefined, temperature: undefined, sendTemperature: undefined, promptPostprocess: undefined } : src;
  const { presetId, ...fields } = normalizeSubApiConfig({ ...values, mode: src.mode || 'custom_direct', presetId: id });
  return { id, name, ...(seed ? { defaultsRevision: 2 } : {}), ...fields };
}

export function normalizeSubApiPresets(rawList, legacy = null) {
  if (!Array.isArray(rawList)) {
    return [normalizeSubApiPreset({ ...legacy, id: 'custom_default', mode: 'custom_direct',
      name: legacy?.model ? '独立接口 · ' + legacy.model : '默认独立副接口预设' })];
  }
  const seen = new Set();
  const list = [];
  for (const row of rawList) {
    if (!row || typeof row !== 'object') continue;
    const item = normalizeSubApiPreset(row, list.length);
    if (!seen.has(item.id)) list.push(item);
    seen.add(item.id);
  }
  return list;
}

export function describeSubApiPreset(preset) {
  if (preset.mode === 'st_main') return '酒馆主 API';
  if (preset.mode === 'st_profile') return '酒馆连接方案';
  return SUB_API_FORMATS[preset.format] + ' · ' + (preset.viaTavern ? '酒馆转发' : '浏览器直连');
}
