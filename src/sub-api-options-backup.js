import {cleanBody, isRecord, isSecretField, parseAdvancedFields} from './sub-api-advanced-fields.js';

import {normalizePresetFrame} from './sub-api-preset-frame.js';

const publicPresetFields = ['id','name','mode','profileId','presetId','url','model','maxTokens','temperature',
  'format','viaTavern','timeoutSec','reasoningEffort','stream','sendTemperature','promptPostprocess'];
const textFields = ['extraBody','excludeBody'];
const localKeyField = key => isSecretField(key) ||
  /^(?:livingjapan)?subapi(?:preset)?(?:keys?|headers?)(?:v\d+)?$/i.test(key.replace(/[-_]/g,''));
export function publicSubApiUrl(source,knownKey='') {
  if (typeof source !== 'string' || !source) return source;
  let url;
  try { url = new URL(source, 'https://sub-api.invalid'); }
  catch { return ''; }
  const secretParams = [...url.searchParams].filter(([key,value])=>isSecretField(key) || (knownKey && value===knownKey));
  const secretHash = /(?:[?&#]|^#)(?:key|api[-_]?key|token|access[-_]?token|signature|password|secret)=/i.test(url.hash);
  if (!url.username && !url.password && !secretParams.length && !secretHash) return source;
  url.username = ''; url.password = '';
  for (const [key,value] of secretParams) url.searchParams.delete(key,value);
  if (secretHash) url.hash = '';
  return url.origin === 'https://sub-api.invalid' ? url.pathname + url.search + url.hash : url.href;
}
function cleanUrls(value,knownKey) {
  if (knownKey && value===knownKey) return undefined;
  if (typeof value === 'string' && /^https?:\/\//i.test(value)) return publicSubApiUrl(value,knownKey);
  if (Array.isArray(value)) return value.map(item=>cleanUrls(item,knownKey)).filter(item=>item!==undefined);
  if (isRecord(value)) return Object.fromEntries(Object.entries(value)
    .map(([key,item]) => [key,cleanUrls(item,knownKey)]).filter(([,item])=>item!==undefined));
  return value;
}
export function portableExtraBody(value,knownKey='') {
  return cleanUrls(cleanBody(value),knownKey);
}
export function portablePreset(preset) {
  if (!isRecord(preset)) return {};
  const knownKey=String(preset.apiKey || preset.api_key || '').trim();
  const copy = {};
  if (isRecord(preset.presetFrame)) copy.presetFrame = normalizePresetFrame(preset.presetFrame);
  for (const field of publicPresetFields) {
    if (!Object.hasOwn(preset,field)) continue;
    const value = preset[field];
    if (value == null || ['number','string','boolean'].includes(typeof value)) copy[field] = field === 'url' ? publicSubApiUrl(value,knownKey) : value;
  }
  for (const field of textFields) {
    if (!Object.hasOwn(preset,field)) continue;
    try {
      const parsed = parseAdvancedFields({[field]:preset[field]})[field];
      const value = field==='extraBody'?portableExtraBody(parsed,knownKey):parsed;
      copy[field] = Object.keys(value).length ? JSON.stringify(value,null,2) : '';
    } catch {
      // A damaged legacy field may still contain a credential. Never copy its unparsed source.
      copy[field] = '';
    }
  }
  return copy;
}
function portableFields(object) {
  const copy = {...object};
  for (const key of Object.keys(copy)) {
    if (localKeyField(key)) delete copy[key];
  }
  if (isRecord(copy.subApi)) copy.subApi = portablePreset(copy.subApi);
  if (Array.isArray(copy.subApiPresets)) copy.subApiPresets = copy.subApiPresets.map(portablePreset);
  return copy;
}
export function portableSubApiSettings(data) {
  const result = portableFields(data);
  if (isRecord(result.livingJapanSettings)) result.livingJapanSettings = portableFields(result.livingJapanSettings);
  return result;
}
