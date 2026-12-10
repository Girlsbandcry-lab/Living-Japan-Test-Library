import {isSecretField} from './sub-api-advanced-fields.js';

// LJ-5.1-EJS: discard unrendered template text at side-request boundaries without evaluating it.
export function stripEjsTemplates(value, {partial = false, hiddenSpans} = {}) {
  const text = String(value ?? '');
  if (!text.includes('<%') && !text.includes('%>')) return text;
  const pieces = [];
  let open = -1, start = 0;
  function append(piece) {
    if (!piece) return;
    // Removing a tag must not join its two neighbours into another delimiter.
    const boundary = (pieces.at(-1)?.at(-1) || '') + piece[0];
    if (boundary === '<%' || boundary === '%>') pieces.push(' ');
    pieces.push(piece);
  }
  function appendAfterBrokenLine(end) {
    const rest = text.slice(open, end);
    const newline = rest.search(/[\r\n]/u);
    hiddenSpans?.push([open,newline < 0 ? end : open + newline]);
    if (newline >= 0) append(rest.slice(newline));
  }
  for (const marker of text.matchAll(/<%|%>/gu)) {
    if (open < 0) append(text.slice(start, marker.index));
    if (marker[0] === '<%') {
      if (open >= 0) appendAfterBrokenLine(marker.index);
      open = marker.index;
    } else {
      hiddenSpans?.push([open < 0 ? marker.index : open,marker.index + 2]);
      open = -1;
    }
    start = marker.index + 2;
  }
  if (open < 0) append(text.slice(start));
  else if (!partial) appendAfterBrokenLine(text.length);
  else hiddenSpans?.push([open,text.length]);
  return pieces.join('');
}

// LJ-5.4-KEY-BOUNDARY: credentials may reach the transport, never the diagnostic or portable copies.
const providerKey = /\b(?:sk-[A-Za-z0-9_-]{12,}|AIza[\w-]{24,}|gsk_[A-Za-z0-9_-]{16,}|hf_[A-Za-z0-9]{16,}|xai-[\w-]{16,})\b/gu;
const hiddenValue = '[已隐藏]';

export function redactCredentialText(value, secrets = []) {
  let text = String(value ?? '');
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret && (secret.length >= 8 || text === secret)) text = text.replaceAll(secret,hiddenValue);
  }
  return text
    .replace(/(https?:\/\/)[^\s/?#<>"'@]+@/giu,'$1')
    .replace(/([?&#])([^?&#=<>\s"'，。；]+)=([^&#<>\s"'，。；]+)/gu,(match,sep,key)=>{
      let decoded=key;
      try { decoded=decodeURIComponent(key); } catch {}
      return isSecretField(decoded) ? sep+key+'='+hiddenValue : match;
    })
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=%-]+/giu,'$1 '+hiddenValue)
    .replace(/((?:["']?(?:authorization|proxy-authorization|api[-_]?key|x-[\w-]*(?:key|token|secret)|access[-_]?token|refresh[-_]?token|client[-_]?secret|password)["']?)\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,}\]&]+)/giu,'$1'+hiddenValue)
    .replace(providerKey,hiddenValue);
}

export function requestCredentialValues(request,apiKey) {
  const secrets = new Set([apiKey]);
  try {
    const url = new URL(request.url);
    if (url.password) secrets.add(decodeURIComponent(url.password));
    for (const [key,value] of url.searchParams) if (isSecretField(key)) secrets.add(value);
  } catch {}
  for (const [key,value] of Object.entries(request.headers || {})) {
    if (typeof value === 'string' && (isSecretField(key) || /^x-/iu.test(key))) {
      secrets.add(value);
      secrets.add(value.replace(/^(?:bearer|basic)\s+/iu,''));
    }
  }
  function bodyCredentials(body) {
    if (!body || typeof body !== 'object') return;
    for (const [key,value] of Object.entries(body)) {
      if (isSecretField(key) && typeof value === 'string') secrets.add(value);
      else if (typeof value === 'object') bodyCredentials(value);
    }
  }
  bodyCredentials(request.privateBody);
  return [...secrets].filter(Boolean);
}

const privateProperty = (key, value) => (key.toLowerCase() === 'token' && typeof value === 'string') || /^(?:extra|request|response)?headers$/iu.test(key) ||
  /^(?:living[_-]?japan[_-]?)?sub[_-]?api[_-]?(?:preset[_-]?)?(?:keys?|headers?|private[_-]?fields)(?:[_-]?v\d+)?$/iu.test(key) ||
  (isSecretField(key) && !/^(?:key|token|signature|sig)$/iu.test(key));

export function publicDiagnosticValue(value, knownSecrets = []) {
  const secrets = new Set(knownSecrets);
  function gather(item, privateTree = false) {
    if (typeof item === 'string') {
      if (privateTree) secrets.add(item.replace(/^(?:Bearer|Basic)\s+/iu,''));
      return;
    }
    if (!item || typeof item !== 'object') return;
    for (const [key,child] of Object.entries(item)) gather(child,privateTree || privateProperty(key,child));
  }
  function copy(item) {
    if (typeof item === 'string') return redactCredentialText(item,secrets);
    if (Array.isArray(item)) return item.map(copy);
    if (!item || typeof item !== 'object') return item;
    return Object.fromEntries(Object.entries(item).filter(([key,child])=>!privateProperty(key,child))
      .map(([key,child])=>[key,copy(child)]));
  }
  gather(value);
  return copy(value);
}

export function cleanSubApiError(error, secrets = []) {
  const clean = (value,partial=false)=>redactCredentialText(stripEjsTemplates(value,{partial}),secrets);
  if (typeof error === 'string') return clean(error) || '副接口请求失败。';
  if (!error || typeof error !== 'object') return error;
  const copy = new Error(clean(error.message) || '副接口请求失败。');
  copy.name = clean(error.name) || 'Error';
  for (const key of ['code','status','field','line','column','partialText','rawText','reasoningText','finishReason','elapsedSec']) {
    const value = error[key];
    if (typeof value === 'string') copy[key] = clean(value,['partialText','rawText','reasoningText'].includes(key));
    else if (typeof value === 'number') copy[key] = value;
  }
  return copy;
}
