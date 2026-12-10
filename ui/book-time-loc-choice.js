import {normalizeTimeLocMode, timeLocTemplates} from '../src/companion-time-loc.js';

const templates = [
  ...Object.entries(timeLocTemplates).map(([value, template]) => ({value, label:template.label})),
  {value:'off', label:'不启用'},
];

export function bookTimeLocField(target) {
  const existing = target?.exists !== false;
  return {
    id:'timeLocMode', label:'本书正文时间栏', value:existing ? '' : 'modern_minimal',
    options:existing ? [{value:'', label:'沿用本书'}, ...templates] : templates,
  };
}

export function bookTimeLocOptions(value) {
  const mode = normalizeTimeLocMode(value);
  return mode ? {timeLocMode:mode} : {};
}

export function bookTimeLocDescription(target) {
  if (!target) return '';
  const state = timeLocTemplates[normalizeTimeLocMode(target.mode)]?.label ||
    {off:'已停用',custom:'自定义',absent:'尚无内置时间栏'}[target.mode];
  const current = target.exists && state ? '当前：' + state + '。' : '';
  return current + (target.customActive ? '已改写的内置条目保留原文。' : '') +
    (target.externalActive ? '另有自建时间栏，沿用原设置。' : '');
}

export function bookTimeLocReceipt(result) {
  if (result?.timeLocConflict) return '已应用本次内置时间栏选择。本书另有自建时间栏，仍按原设置启用。';
  return bookTimeLocDescription(result?.timeLoc);
}
