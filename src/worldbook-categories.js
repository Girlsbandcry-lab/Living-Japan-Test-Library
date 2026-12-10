import { buildTaskMessages } from './sub-api-preset-frame.js';
import { subApiWorldbookEntries } from './sub-api-worldbook-sources.js';
import { resolveSubApiSlotConfig, sendSubApiRequest } from './sub-api-client.js';
import { taskSystemPrompt } from './task-system-prompts.js';

// LJ-R62B-WORLDBOOK-UID: one compact catalogue per request, validated against each book's actual UIDs.
const cacheId = 'living_japan_worldbook_categories_v4';
const singleLine = text => String(text ?? '').replace(/[\r\n\t|]+/gu,' ').trim();

export const UNCATEGORIZED = '未分类';
export function worldbookCategory(value) {
  const label=String(value ?? '').trim();
  return !label || ['未知','不明','未分类'].includes(label) ? UNCATEGORIZED : label;
}

function directory(entries) {
  const byName = new Map();
  for (const e of subApiWorldbookEntries(entries)) {
    const name = e.bookName;
    if (!byName.has(name)) byName.set(name,{name, byUid:new Map(), rows:[]});
    const book = byName.get(name);
    const uid = String(e.uid);
    if (!/^\d+$/u.test(uid) || book.byUid.has(uid) || !e.entryKey) throw new Error('目录中有缺失或重复的 UID，请重新读取世界书。');
    book.byUid.set(uid,e.entryKey);
    const keys = (e.keys || []).slice(0,4).map(k => singleLine(k).slice(0,40)).join('、');
    const lamp = e.light === 'grey' ? '灰' : e.light === 'blue' ? '蓝' : '绿';
    book.rows.push([uid,singleLine(e.title),lamp,keys].join('|'));
  }
  return [...byName.values()];
}

function cachedSets(storage) {
  try { return JSON.parse(storage?.getItem?.(cacheId) || '[]'); } catch { return []; }
}
function findCached(books, prompt, storage) {
  const cache = cachedSets(storage);
  if (!Array.isArray(cache)) return null;
  const tags = new Map();
  for (const book of books) {
    const entry = cache.find(row => row.name === book.name && row.prompt === prompt && row.signature === book.rows.join('\n'));
    if (!entry || !Array.isArray(entry.tags) || entry.tags.length !== book.rows.length || !entry.tags.every(tag => typeof tag === 'string' && tag)) return null;
    let index = 0;
    for (const key of book.byUid.values()) tags.set(key,worldbookCategory(entry.tags[index++]));
  }
  return tags;
}
export function cachedWorldbookCategories(entries, settings, storage=globalThis.localStorage) {
  return findCached(directory(entries),taskSystemPrompt(settings,'worldbookCatalog'),storage);
}
function remember(books, tags, prompt, storage) {
  try {
    const previous = cachedSets(storage);
    const current = books.map(book=>({ name:book.name, prompt, signature:book.rows.join('\n'), tags:[...book.byUid.values()].map(key=>tags.get(key)) }));
    const names = new Set(current.map(row => row.name));
    const extra = Array.isArray(previous) ? previous.filter(row => !names.has(row.name)).slice(0,12) : [];
    storage?.setItem?.(cacheId,JSON.stringify([...current,...extra]));
  } catch { /* Storage quota does not invalidate a complete live reply. */ }
}

export function parseWorldbookCategories(raw, books) {
  const tags = new Map();
  function assign(book,uid,category) {
    const key = book.byUid.get(uid);
    if (!key) return;
    const prior = tags.get(key);
    tags.set(key,prior && prior !== category ? UNCATEGORIZED : category);
  }
  for (const line of String(raw || '').trim().split(/\r?\n/u)) {
    const match = /^\s*B(\d+)\s*[|｜]\s*([^|｜]*)[|｜]\s*(.+?)\s*$/iu.exec(line);
    const book = match && books[Number(match[1])-1];
    if (!book) continue;
    const category = worldbookCategory(match[2]);
    const ids = match[3].replace(/(\d)\s*[-–~～]\s*(?=\d)/gu,'$1-');
    for (const token of ids.split(/[,，、\s]+/u).filter(Boolean)) {
      const range = /^(\d+)-(\d+)$/u.exec(token);
      if (!range) { assign(book,token,category); continue; }
      const start=Number(range[1]), end=Number(range[2]);
      if (end < start || !book.byUid.has(range[1]) || !book.byUid.has(range[2])) continue;
      for (const uid of book.byUid.keys()) if (Number(uid)>=start && Number(uid)<=end) assign(book,uid,category);
    }
  }
  if (!tags.size) throw new Error('AI 回单没有匹配到本次目录的 UID，未保存分类。');
  for (const book of books) for (const key of book.byUid.values()) {
    if (!tags.has(key)) tags.set(key,UNCATEGORIZED);
  }
  return tags;
}

export async function aiQuickClassifyWorldbookEntries({
  entries=[], settings=null, context=null, subApiConfig=null, apiKey, readBatchApi,
  isCurrent, forceRefresh=false, storage=globalThis.localStorage, fetcher=globalThis.fetch, customSender=null, send=null, signal=null,
}={}) {
  const books = directory(entries);
  if (!books.length) return new Map();
  const prompt = taskSystemPrompt(settings,'worldbookCatalog');
  const cached = !forceRefresh && findCached(books,prompt,storage);
  if (cached) return cached;
  const lines = books.map((book,i)=>'[B'+(i+1)+'] '+singleLine(book.name)+'\n'+book.rows.join('\n')).join('\n\n');
  const messages = buildTaskMessages({settings,taskKey:'worldbookCatalog',slots:{worldbook_catalog:lines},
    command:'请按书号和 UID 对本次完整目录进行细分类。'});
  const frameSources = {directoryOnly:true};
  const request = {messages, signal, frameSources, maxTokens:60000, stream:false};
  let response;
  if (send) response = await send(request);
  else {
    const connection = readBatchApi?.() || (subApiConfig && {config:subApiConfig, apiKey}) ||
      resolveSubApiSlotConfig(settings, 'worldbookClassifier', context, storage);
    const presetLimit = connection.config?.presetId || connection.config?.mode !== 'st_profile';
    response = await sendSubApiRequest({context,...connection,...request,maxTokens:presetLimit ? connection.config?.maxTokens : request.maxTokens,
      requireEndMarker:false,fetcher,customSender});
  }
  if (isCurrent && !isCurrent()) return new Map();
  const tags = parseWorldbookCategories(typeof response==='string'?response:response.text ?? response.content,books);
  remember(books,tags,prompt,storage);
  return tags;
}
