import {cleanBody, cleanExtraHeaders, isRecord, safeKey} from './sub-api-advanced-fields.js';
export {parseAdvancedFields} from './sub-api-advanced-fields.js';

export function normalizeAdvancedOptions(raw={}) {
  const asText = value => typeof value === 'string' ? value : value == null ? '' : JSON.stringify(value, null, 2);
  return {
    extraBody:asText(raw.extraBody), excludeBody:asText(raw.excludeBody), extraHeaders:asText(raw.extraHeaders),
    promptPostprocess:['merge','strict'].includes(raw.promptPostprocess) ? raw.promptPostprocess : 'default',
    sendTemperature:raw.sendTemperature !== false,
  };
}

function mergeBody(base, extra) {
  for (const [key,value] of Object.entries(extra)) {
    if (!safeKey(key)) continue;
    if (isRecord(value) && isRecord(base[key])) mergeBody(base[key],value);
    else base[key] = structuredClone(value);
  }
  return base;
}
export function applyAdvancedBody(body, {extraBody={}, excludeBody=[], sendTemperature=true}={}) {
  const result = mergeBody(structuredClone(body),cleanBody(extraBody,true));
  for (const path of excludeBody) {
    const parts = path.split('.');
    const key = parts.pop();
    let target = result;
    for (const part of parts) {
      if (!target || !safeKey(part) || !Object.hasOwn(target,part)) { target=null; break; }
      target=target[part];
    }
    if (target && typeof target === 'object' && safeKey(key)) delete target[key];
  }
  if (!sendTemperature) {
    delete result.temperature;
    for (const name of ['generation_config','generationConfig']) {
      if (isRecord(result[name])) delete result[name].temperature;
    }
  }
  return result;
}

export function applyAdvancedHeaders(base, {extraHeaders={}}={}) {
  const result = {...base};
  const keys = new Map(Object.keys(base).map(key => [key.toLowerCase(),key]));
  for (const [key,value] of Object.entries(cleanExtraHeaders(extraHeaders))) {
    const normal = key.toLowerCase();
    result[keys.get(normal) || key] = value;
    if (!keys.has(normal)) keys.set(normal,key);
  }
  return result;
}

function combineContent(left, right) {
  if (typeof left === 'string' && typeof right === 'string') return [left,right].filter(Boolean).join('\n\n');
  const parts = value => Array.isArray(value) ? value : value ? [{type:'text',text:value}] : [];
  return [...parts(left), ...parts(right)];
}
export function postProcessSubApiMessages(messages, mode='default') {
  const input = Array.isArray(messages) ? messages : [{role:'user', content:String(messages ?? '')}];
  const source = input.filter(message => message && (typeof message.content === 'string' ?
    message.content.trim().length : Array.isArray(message.content) && message.content.length)).map(message => {
    const copy = structuredClone(message);
    copy.role = String(copy.role || 'user').toLowerCase();
    return copy;
  });
  if (!source.length) return source;
  if (mode !== 'merge' && mode !== 'strict') return source;
  const merged = [];
  let inDialogue = false;
  for (const message of source) {
    if (mode === 'strict') {
      if (message.role !== 'system') inDialogue = true;
      if (inDialogue && message.role !== 'assistant') message.role = 'user';
    }
    const previous = merged.at(-1);
    if (previous?.role === message.role) previous.content = combineContent(previous.content,message.content);
    else merged.push(message);
  }
  if (mode === 'strict') {
    const firstTurn = merged[0]?.role === 'system' ? 1 : 0;
    if (merged[firstTurn]?.role !== 'user') merged.splice(firstTurn,0,{role:'user',content:'…'});
  }
  return merged;
}
