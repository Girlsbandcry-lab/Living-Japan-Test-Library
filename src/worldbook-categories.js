import { sendSubApiRequest } from './sub-api-client.js';
import { taskSystemPrompt } from './task-system-prompts.js';

// LJ-R62B-WORLDBOOK-UID: one compact catalogue per request, validated against each book's actual UIDs.
const cacheId = 'living_japan_worldbook_categories_v3';
const singleLine = text => String(text ?? '').replace(/[\r\n\t|]+/gu,' ').trim();

function directory(entries) {
  const byName = new Map();
  for (const e of entries) {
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
    for (const key of book.byUid.values()) tags.set(key,entry.tags[index++]);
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
  const problems = [];
  function assign(book,uid,category) {
    const key = book.byUid.get(uid);
    if (!key || tags.has(key)) {
      problems.push((key ? '重复' : '未知')+' UID '+uid);
      return;
    }
    tags.set(key,category);
  }
  for (const line of String(raw || '').replace(/^```[^\n]*\n|\n```\s*$/gu,'').trim().split(/\r?\n/u)) {
    if (!line.trim()) continue;
    const match = /^\s*B(\d+)\s*[|｜]\s*([^|｜]+?)\s*[|｜]\s*(.+?)\s*$/iu.exec(line);
    const book = match && books[Number(match[1])-1];
    if (!book) { problems.push('无法识别的分类行'); continue; }
    const category = match[2].trim();
    for (const token of match[3].split(/[,，、\s]+/u).filter(Boolean)) {
      const range = /^(\d+)\s*[-–~～]\s*(\d+)$/u.exec(token);
      if (!range) { assign(book,token,category); continue; }
      const start=Number(range[1]), end=Number(range[2]);
      if (end < start || !book.byUid.has(range[1]) || !book.byUid.has(range[2])) { problems.push('未知 UID 区间 '+token); continue; }
      for (const uid of book.byUid.keys()) if (Number(uid)>=start && Number(uid)<=end) assign(book,uid,category);
    }
  }
  const total = books.reduce((sum,book)=>sum+book.byUid.size,0);
  if (problems.length || tags.size !== total) {
    const missing = books.flatMap((book,index)=>[...book.byUid].filter(([,key])=>!tags.has(key)).map(([uid])=>'B'+(index+1)+'/'+uid));
    throw new Error('AI 回单未能逐条对齐（'+tags.size+'/'+total+'）'+(missing.length?'，漏 '+missing.length+' 条，如 '+missing.slice(0,4).join('、'):'')+(problems.length?'，'+problems[0]:'')+'。可以重新分类。');
  }
  return tags;
}

export async function aiQuickClassifyWorldbookEntries({
  entries=[], settings=null, context=null, subApiConfig={}, apiKey, readBatchApi=()=>({config:subApiConfig, apiKey}),
  forceRefresh=false, storage=globalThis.localStorage, fetcher=globalThis.fetch, customSender=null, send=null, signal=null,
}={}) {
  if (!entries.length) return new Map();
  const books = directory(entries);
  const prompt = taskSystemPrompt(settings,'worldbookCatalog');
  const cached = !forceRefresh && findCached(books,prompt,storage);
  if (cached) return cached;
  const lines = books.map((book,i)=>'[B'+(i+1)+'] '+singleLine(book.name)+'\n'+book.rows.join('\n')).join('\n\n');
  const messages = [{role:'system',content:prompt},{role:'user',content:lines}];
  const frameSources = {directoryOnly:true};
  const request = {messages, signal, frameSources, maxTokens:60000, stream:false};
  let response;
  if (send) response = await send(request);
  else {
    const connection = readBatchApi();
    const presetLimit = connection.config?.presetId || connection.config?.mode !== 'st_profile';
    response = await sendSubApiRequest({context,...connection,...request,maxTokens:presetLimit ? connection.config?.maxTokens : request.maxTokens,
      requireEndMarker:false,fetcher,customSender});
  }
  const tags = parseWorldbookCategories(typeof response==='string'?response:response.text ?? response.content,books);
  remember(books,tags,prompt,storage);
  return tags;
}
