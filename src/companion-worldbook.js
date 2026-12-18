import { bookTimeLocState, isInjectedTimeRule, isManagedTimeRule, isTimeLocRuleEntry, normalizeTimeLocMode, originalTimeMode, timeLocTemplates } from './companion-time-loc.js';

// HM-OFFLINE-BOOK · 角色主书仅使用背景宏与时间地点栏，旧作品和手写条目另存原样。
export const companionWorldbookName = '【Living Japan】世界书_自带时间地点栏和展开宏位置.json';
export const companionWorldbookTitle = '【活点地图】世界书_自带时间地点栏和展开宏位置';

const CANONICAL_MACRO_ENTRY_COMMENT = '【活点地图】展开宏&提示词注入位置';
const CANONICAL_MACRO_ENTRY_CONTENT = '---\n\n{{livingjapan}}\n\n---';
export async function downloadCompanionWorldbook(doc = document, { timeLocMode = 'modern_minimal', fetcher = globalThis.fetch } = {}) {
  const link = doc.createElement('a');
  const response = await fetcher(new URL('../data/' + companionWorldbookName, import.meta.url).href);
  if (!response.ok) throw new Error('读取内置世界书模板失败，请重试下载。');
  const copy = await response.json();
  const legacy = copy.entries[5];
  if (legacy?.uid === 5 && legacy.content === '{{ljworldcast}}' &&
      legacy.comment === '【不用关闭】由拓展本体开关控制的正文角色定位器') delete copy.entries[5];
  setBookTimeLoc(copy, companionWorldbookTitle, timeLocMode || 'modern_minimal', 4, {freshCopy:true});
  const url = URL.createObjectURL(new Blob([JSON.stringify(copy)], {type:'application/json'}));
  link.href = url;
  link.download = companionWorldbookTitle + '.json';
  doc.body.append(link);
  try { link.click(); } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 0); }
}

const macroTitles = new Set([CANONICAL_MACRO_ENTRY_COMMENT, '【Living Japan】展开宏&提示词注入位置',
  '展开宏&提示词注入位置', '【固定】Living Japan 宏展开位置']);
function isLivingJapanMacroEntry(entry) {
  const text = String(entry?.content ?? '').trim();
  if (/^(?:---\s*)?\{\{livingjapan\}\}(?:\s*---)?$/iu.test(text)) return true;
  const known = entry?.livingJapanOwned === 'macro' || macroTitles.has(String(entry?.comment || entry?.title || '').trim());
  return known && /\{\{livingjapan\}\}/iu.test(text);
}

const randomPoolEntry = entry => String(entry?.comment || entry?.title || '').trim()
  .startsWith('【别开！random池，可以复制进B对应位置】time_loc时间栏B_题词人替换用_');

function resolveCharacterPrimaryWorldbookName(card) {
  return String(card?.data?.extensions?.world ?? card?.world ?? '').trim();
}

async function resolveActiveSessionCards(ctx = {}) {
  const chars = Array.isArray(ctx.characters) ? ctx.characters : [];
  const groups = Array.isArray(ctx.groups) ? ctx.groups : [];
  const groupId = ctx.groupId;
  const chid = ctx.characterId;
  const out = [];

  if (groupId !== undefined && groupId !== null && String(groupId).trim() !== '') {
    try { await ctx.unshallowGroupMembers?.(groupId); } catch {}
    const grp = groups.find(g => String(g?.id) === String(groupId));
    const memberAvatars = Array.isArray(grp?.members) ? grp.members : [];
    const disabledSet = new Set(Array.isArray(grp?.disabled_members) ? grp.disabled_members : []);
    for (const avatar of memberAvatars) {
      if (disabledSet.has(avatar)) continue;
      const found = chars.find(c => c?.avatar === avatar);
      if (found) out.push(found);
    }
  } else if (chid !== undefined && chid !== null && String(chid).trim() !== '') {
    const numIdx = Number(chid);
    if (Number.isInteger(numIdx) && numIdx >= 0 && chars[numIdx]) {
      try { await ctx.unshallowCharacter?.(numIdx); } catch {}
      const card = chars[numIdx];
      if (card) out.push(card);
    }
  }
  return out;
}

// LJ-R57-BOUND-BOOK: use the same active speaker, book selection and prompt order as the host.
async function hostBookSelection(ctx, doc, includeOrder = true) {
  if (typeof ctx.loadWorldInfo === 'function' && ctx.loadWorldInfo === globalThis.SillyTavern?.getContext?.()?.loadWorldInfo) {
    const wi = await import('/scripts/world-info.js');
    const manager = includeOrder && ctx.mainApi === 'openai' ? (await import('/scripts/openai.js')).promptManager : null;
    const order = manager?.activeCharacter ? manager.getPromptOrderForCharacter(manager.activeCharacter) : null;
    return { global: [...wi.selected_world_info], charLore: wi.world_info.charLore, order };
  }
  return {
    global: activeGlobalWorldbookNames(ctx, doc),
    charLore: ctx.extensionSettings?.world_info?.charLore,
    order: ctx.mainApi === 'openai' ? ctx.chatCompletionSettings?.prompt_order?.find(row => String(row.character_id) === '100001')?.order : null,
  };
}

function currentSpeaker(ctx) {
  return ctx.characterId == null || ctx.characterId === '' ? null : ctx.characters?.[ctx.characterId];
}

const readContext = context => (typeof context === 'function' ? context() : context) || {};
const hasGroup = ctx => ctx.groupId != null && ctx.groupId !== '';
const cardSetupBooks = (ctx, members) => new Set([
  ...members.map(resolveCharacterPrimaryWorldbookName), hasGroup(ctx) && ctx.chatMetadata?.world_info,
].filter(Boolean));
const activeBackgroundMacro = book => Object.values(book?.entries || {}).some(row => row && !row.disable && isLivingJapanMacroEntry(row));

// LJ-2.2-CARD-BOOK: group reminders follow the group, while a confirmed write follows one card.
export function companionSetupKey(ctx = {}) {
  if (hasGroup(ctx)) return 'group:' + ctx.groupId;
  const card = currentSpeaker(ctx);
  return card ? 'card:' + (card.avatar || ctx.characterId) : '';
}

export async function inspectCompanionSetup(context = {}, {doc = globalThis.document} = {}) {
  const ctx = readContext(context);
  const key = companionSetupKey(ctx);
  const cards = key ? await resolveActiveSessionCards(ctx) : [];
  const members = cards.map(card => ({
    cardId: ctx.characters.indexOf(card), cardName: card.name || card.data?.name || card.avatar || '当前角色',
    bookName: resolveCharacterPrimaryWorldbookName(card),
  }));
  const target = members.find(m => String(m.cardId) === String(ctx.characterId)) || (!hasGroup(ctx) && members[0]);
  const books = ctx.getWorldInfoNames?.() || [];
  const result = {
    key, cardId: target?.cardId ?? null, cardName: target?.cardName || '', bookName: target?.bookName || '',
    groupId: ctx.groupId ?? '', members, books, ready:false, legacyGlobalBooks:[],
    canWrite: typeof ctx.loadWorldInfo === 'function' && typeof ctx.saveWorldInfo === 'function',
  };
  if (!key || !result.canWrite) return result;
  const {global:globalBooks} = await hostBookSelection(ctx, doc, false);
  const bound = cardSetupBooks(ctx, cards);
  for (const name of new Set([...globalBooks, ...bound])) {
    const book = await ctx.loadWorldInfo(name).catch(() => null);
    const entries = Object.values(book?.entries || {});
    if (globalBooks.includes(name) && (name === companionWorldbookTitle || hasBundledCompanionEntries(entries))) {
      result.legacyGlobalBooks.push(name);
    }
    if (bound.has(name) && activeBackgroundMacro(book)) result.ready = true;
  }
  return result;
}

export async function unselectLegacyCompanionBooks(context = {}, {doc = globalThis.document, names = []} = {}) {
  const ctx = readContext(context);
  const setup = await inspectCompanionSetup(ctx, {doc});
  const removed = setup.legacyGlobalBooks.filter(name => names.includes(name));
  if (!removed.length) return {removed};
  const select = doc?.getElementById?.('world_info');
  if (select?.options) {
    for (const option of select.options) {
      const name = setup.books[Number(option.value)] || option.textContent?.trim();
      if (removed.includes(name)) option.selected = false;
    }
    const win = doc.defaultView || globalThis;
    if (typeof win.$ === 'function') win.$(select).trigger('change');
    else select.dispatchEvent(new win.Event('change', {bubbles:true}));
  }
  if (ctx.loadWorldInfo === globalThis.SillyTavern?.getContext?.()?.loadWorldInfo) {
    const {selected_world_info} = await import('/scripts/world-info.js');
    if (removed.some(name => selected_world_info.includes(name))) throw new Error('旧配套书仍被全局勾选，请在酒馆世界书中取消勾选。');
  } else if (Array.isArray(ctx.extensionSettings?.world_info?.globalSelect)) {
    const wi = ctx.extensionSettings.world_info;
    wi.globalSelect = wi.globalSelect.filter(name => !removed.includes(name));
    ctx.saveSettingsDebounced?.();
  }
  return {removed};
}

export function hasBundledCompanionEntries(entries) {
  if (!entries.some(entry => entry?.comment === '展开宏&提示词注入位置' && entry.content === CANONICAL_MACRO_ENTRY_CONTENT)) return false;
  const hasOriginalPair = entries.some(entry => entry?.comment === '【必开二选一】time_loc时间栏A')
    && entries.some(entry => entry?.comment === '【必开二选一】time_loc时间栏B_带社会名人题记版');
  return hasOriginalPair || (entries.some(isManagedTimeRule) && entries.some(randomPoolEntry));
}

export async function inspectCompanionReadiness(context = {}, {
  doc = globalThis.document,
  masterEnabled = true,
  includeTimeLocTargets = true,
} = {}) {
  const ctx = (typeof context === 'function' ? context() : context) || {};
  const canReadWrite = typeof ctx.loadWorldInfo === 'function' && typeof ctx.saveWorldInfo === 'function';
  const selection = await hostBookSelection(ctx, doc);
  const globalBooks = selection.global;
  const boundBooks = [];
  const pushBound = name => {
    const clean = String(name || '').trim();
    if (clean && !boundBooks.includes(clean)) boundBooks.push(clean);
  };
  if (ctx.chatMetadata?.world_info) pushBound(ctx.chatMetadata.world_info);
  if (ctx.powerUserSettings?.persona_description_lorebook) pushBound(ctx.powerUserSettings.persona_description_lorebook);
  const sessionCards = await resolveActiveSessionCards(ctx);
  const speaker = currentSpeaker(ctx);
  const primary = resolveCharacterPrimaryWorldbookName(speaker);
  pushBound(primary);
  const avatar = speaker?.avatar?.replace(/\.[^/.]+$/, '');
  const extras = avatar && selection.charLore?.find(row => row.name === avatar)?.extraBooks;
  if (Array.isArray(extras)) extras.forEach(pushBound);

  const activeOrdered = [];
  for (const b of globalBooks) {
    if (!activeOrdered.some(x => x.name === b)) activeOrdered.push({ name: b, scope: 'global' });
  }
  for (const b of boundBooks) {
    if (!activeOrdered.some(x => x.name === b)) activeOrdered.push({ name: b, scope: 'bound' });
  }
  for (const card of sessionCards) {
    const name = resolveCharacterPrimaryWorldbookName(card);
    if (name && !activeOrdered.some(x => x.name === name)) activeOrdered.push({ name, scope: 'inactive' });
  }

  let macroBook = '';
  let macroScope = '';
  let timeLocBook = '';
  let inactiveMacroBook = '', unread = false;
  const booksRead = new Map();
  let activeTimeLocDisabled = false;
  const activeMacroPositions = [];

  if (typeof ctx.loadWorldInfo === 'function') {
    for (const item of activeOrdered) {
      let loaded = null;
      try { loaded = await ctx.loadWorldInfo(item.name); } catch { loaded = null; }
      booksRead.set(item.name, loaded);
      if (item.scope !== 'inactive' && bookTimeLocState(loaded).mode === 'off') activeTimeLocDisabled = true;
      if (!loaded && item.scope !== 'inactive') unread = true;
      const entries = loaded?.entries && typeof loaded.entries === 'object' ? Object.values(loaded.entries) : [];
      for (const e of entries) {
        if (!e || typeof e !== 'object' || e.disable === true) continue;
        if (isLivingJapanMacroEntry(e)) {
          if (item.scope === 'inactive') {
            inactiveMacroBook ||= item.name;
          } else {
            activeMacroPositions.push(Number(e.position ?? 0));
            if (!macroBook) { macroBook = item.name; macroScope = item.scope; }
          }
        }
        if (item.scope === 'inactive') continue;
        if (!timeLocBook && isTimeLocRuleEntry(e)) timeLocBook = item.name;
      }
    }
  }

  const boundPrimaryBook = resolveCharacterPrimaryWorldbookName(speaker);
  const timeLocTargets = includeTimeLocTargets
    ? {bound: bookTimeLocState(booksRead.get(boundPrimaryBook), boundPrimaryBook)}
    : undefined;
  const beforeSlotClosed = Array.isArray(selection.order) && !selection.order.some(p => p.identifier === 'worldInfoBefore' && p.enabled);
  const macroState = macroBook
    ? (beforeSlotClosed && activeMacroPositions.every(p => p === 0) ? 'slot-closed' : 'present')
    : inactiveMacroBook ? 'bound-inactive' : unread || !canReadWrite ? 'unknown' : 'absent';

  const hasMacro = Boolean(macroBook);
  const hasTimeLoc = Boolean(timeLocBook);
  const timeLocTemplateOff = !hasTimeLoc && activeTimeLocDisabled;
  const companionReady = hasMacro && (hasTimeLoc || timeLocTemplateOff);
  const allReady = masterEnabled !== false && (!canReadWrite || (macroState === 'present' && companionReady));

  return {
    canReadWrite,
    masterEnabled: masterEnabled !== false,
    globalBooks,
    boundBooks,
    boundPrimaryBook,
    characterBookMacroReady: [...cardSetupBooks(ctx, sessionCards)].some(name => activeBackgroundMacro(booksRead.get(name))),
    hasMacro,
    macroBook,
    macroScope,
    macroState,
    inactiveMacroBook,
    hasTimeLoc,
    timeLocBook,
    timeLocTemplateOff,
    timeLocTargets,
    companionReady,
    allReady,
  };
}

export async function cleanInjectedEntriesFromBoundCharacterBook(context = {}, {
  bookName: explicitBookName = '',
} = {}) {
  const ctx = (typeof context === 'function' ? context() : context) || {};
  if (typeof ctx.loadWorldInfo !== 'function' || typeof ctx.saveWorldInfo !== 'function') {
    throw new Error('当前环境未连接酒馆世界书接口。');
  }
  const currentBoundName = () => resolveCharacterPrimaryWorldbookName(currentSpeaker(typeof context === 'function' ? context() : ctx));
  const targetName = currentBoundName();
  if (explicitBookName && explicitBookName !== targetName) throw new Error('当前角色书已更换，请重新确认清理。');
  if (!targetName) {
    throw new Error('当前角色卡尚未绑定世界书，无需清理。');
  }
  const loaded = structuredClone(await ctx.loadWorldInfo(targetName).catch(() => null));
  if (currentBoundName() !== targetName) throw new Error('当前角色书已更换，请重新确认清理。');
  const entries = checkedEntries(loaded, targetName);
  const removedComments = [];
  for (const [k, e] of Object.entries(entries)) {
    if (!e || typeof e !== 'object') continue;
    const comment = String(e.comment || '').trim();
    const content = String(e.content || '').trim();
    const isInjected = ((comment === CANONICAL_MACRO_ENTRY_COMMENT || e.livingJapanOwned === 'macro')
      && content === CANONICAL_MACRO_ENTRY_CONTENT) || isInjectedTimeRule(e);
    if (isInjected) {
      removedComments.push(comment || `UID:${k}`);
      delete entries[k];
    }
  }
  if (removedComments.length > 0) {
    await ctx.saveWorldInfo(targetName, loaded, true);
    try { await ctx.reloadWorldInfoEditor?.(targetName); } catch {}
    try { await ctx.updateWorldInfoList?.(); } catch {}
  }
  return {
    bookName: targetName,
    removedCount: removedComments.length,
    removedComments,
  };
}

function buildBaseConstantEntry({ uid, displayIndex, comment, content, position = 0, depth = 4, order = 1, role = null }) {
  return {
    uid,
    key: [],
    keysecondary: [],
    comment,
    content,
    constant: true,
    vectorized: false,
    selective: true,
    selectiveLogic: 0,
    addMemo: true,
    order,
    position,
    disable: false,
    ignoreBudget: true,
    excludeRecursion: true,
    preventRecursion: true,
    matchPersonaDescription: false,
    matchCharacterDescription: false,
    matchCharacterPersonality: false,
    matchCharacterDepthPrompt: false,
    matchScenario: false,
    matchCreatorNotes: false,
    delayUntilRecursion: false,
    probability: 100,
    useProbability: true,
    depth,
    outletName: '',
    group: '',
    groupOverride: false,
    groupWeight: 100,
    scanDepth: null,
    caseSensitive: null,
    matchWholeWords: null,
    useGroupScoring: null,
    automationId: '',
    role,
    sticky: 0,
    cooldown: 0,
    delay: 0,
    triggers: [],
    displayIndex,
  };
}

export function checkedEntries(book, name) {
  if (!book?.entries || typeof book.entries !== 'object' || Array.isArray(book.entries)) {
    throw new Error(`世界书「${name}」的条目未能完整读取，已停止写入。`);
  }
  return book.entries;
}

export function nextEntryUid(entries) {
  return Object.entries(entries).reduce((max, [key, row]) => {
    for (const value of [key, row?.uid]) {
      const n = Number(value);
      if (Number.isSafeInteger(n) && n >= max) max = n + 1;
    }
    return max;
  }, 0);
}

function setBookTimeLoc(book, bookName, requested, depth, {freshCopy = false} = {}) {
  const before = bookTimeLocState(book, bookName);
  if (!requested && before.mode !== 'absent') {
    return { timeLoc: before, addedTimeLoc: false, timeLocConflict: false };
  }
  const disabled = requested === 'off';
  const mode = disabled ? '' : normalizeTimeLocMode(requested || 'modern_minimal');
  if (!disabled && !mode) throw new Error('不支持的正文时间栏选项。');

  const known = Object.entries(book.entries).filter(([, row]) => isManagedTimeRule(row));
  const replaceable = known.filter(([, row]) => freshCopy ? originalTimeMode(row) : isInjectedTimeRule(row));
  let selected = replaceable.find(([, row]) => !row.disable)?.[1] || replaceable[0]?.[1];
  const addedTimeLoc = !selected && (!disabled || !known.length);
  if (addedTimeLoc) {
    const uid = nextEntryUid(book.entries);
    const displayIndex = Math.max(-1, ...Object.values(book.entries).map(row => Number(row?.displayIndex)).filter(Number.isFinite)) + 1;
    selected = buildBaseConstantEntry({uid, displayIndex, depth, position: 4, order: 140, role: 0});
    book.entries[String(uid)] = selected;
  }
  for (const [, row] of known) row.disable = true;
  for (const [key, row] of replaceable) {
    if (row !== selected) delete book.entries[key];
  }
  if (selected) {
    const chosenMode = mode || originalTimeMode(selected) || 'modern_minimal';
    const {title, content} = timeLocTemplates[chosenMode];
    Object.assign(selected, {livingJapanOwned: chosenMode, comment: title, content, disable: disabled, constant: true});
  }
  return {timeLoc: bookTimeLocState(book, bookName), addedTimeLoc, timeLocConflict: before.externalActive};
}

export async function injectCompanionEntriesIntoBoundCharacterBook(context = {}, {
  depth = 4,
  doc = globalThis.document,
  timeLocMode,
  bookName: expectedBookName,
  bindBookName = '', targetKey, cardId, groupId,
} = {}) {
  const ctx = readContext(context);
  if (typeof ctx.loadWorldInfo !== 'function' || typeof ctx.saveWorldInfo !== 'function') {
    throw new Error('当前环境未连接酒馆世界书接口。');
  }
  const targetDepth = Number(depth) === 2 ? 2 : 4;
  const key = targetKey ?? companionSetupKey(ctx);
  const id = cardId ?? ctx.characterId;
  const initialCard = id == null || id === '' ? null : ctx.characters?.[id];
  if (!initialCard) throw new Error('请先选择要补入的角色卡。');
  const avatar = initialCard.avatar;
  function targetCard() {
    const live = readContext(context);
    const card = live.characters?.[id];
    const group = hasGroup(live) && live.groups?.find(g => String(g.id) === String(live.groupId));
    if (!card || (avatar ? card.avatar !== avatar : card !== initialCard) || key !== companionSetupKey(live)
      || (groupId != null && String(groupId) !== String(live.groupId ?? ''))
      || (hasGroup(live) ? (!group?.members?.includes(avatar) || group.disabled_members?.includes(avatar)) : String(live.characterId) !== String(id))) {
      throw new Error('当前角色或群聊已更换，请重新选择。');
    }
    return card;
  }
  targetCard();
  await ctx.unshallowCharacter?.(id);
  const previousName = resolveCharacterPrimaryWorldbookName(targetCard());
  const boundName = previousName || bindBookName;
  if (!boundName) throw new Error('请先打开要补入的角色卡，并给这张卡绑定主世界书。');
  if ((bindBookName && bindBookName !== boundName) || (expectedBookName && expectedBookName !== boundName)) throw new Error('当前角色书已更换，请重新选择。');
  if (bindBookName && !ctx.getWorldInfoNames?.().includes(bindBookName)) throw new Error('请选择酒馆中已有的世界书。');

  const originalBook = await ctx.loadWorldInfo(boundName).catch(() => null);
  if (!originalBook || typeof originalBook !== 'object') {
    throw new Error(`未能读取当前绑定的角色世界书「${boundName}」，请确认该世界书存在。`);
  }
  const loaded = structuredClone(originalBook);
  const entriesObj = checkedEntries(loaded, boundName);
  if (resolveCharacterPrimaryWorldbookName(targetCard()) !== previousName) throw new Error('当前角色书已更换，请重新选择。');
  const list = () => Object.values(entriesObj).filter(e => e && typeof e === 'object');
  const allocIds = () => {
    const cur = list();
    const displays = cur.map(e => Number(e.displayIndex)).filter(Number.isFinite);
    const uid = nextEntryUid(entriesObj);
    const displayIndex = displays.length ? Math.max(...displays) + 1 : uid;
    return { uid, displayIndex };
  };

  let addedMacro = false;
  const macros = list().filter(isLivingJapanMacroEntry);
  // Without a title or owner, the recognizer accepts only a standalone macro.
  const isPureMacro = entry => isLivingJapanMacroEntry({content:entry.content});
  const pureMacros = macros.filter(isPureMacro);
  let macroEntry = macros.find(entry => !entry.disable && !isPureMacro(entry))
    || pureMacros.find(entry => !entry.disable) || pureMacros[0];
  if (!macroEntry) {
    const { uid, displayIndex } = allocIds();
    macroEntry = buildBaseConstantEntry({
      uid,
      displayIndex,
      comment: CANONICAL_MACRO_ENTRY_COMMENT,
      content: CANONICAL_MACRO_ENTRY_CONTENT,
      position: 0,
      depth: targetDepth,
      order: 1,
      role: null,
    });
    entriesObj[String(uid)] = macroEntry;
    macroEntry.livingJapanOwned = 'macro';
    addedMacro = true;
  }
  Object.assign(macroEntry, {position:0, order:1, ignoreBudget:true, disable:false, constant:true});
  for (const entry of pureMacros) {
    if (entry !== macroEntry) entry.disable = true;
  }
  const macroUid = macroEntry.uid ?? Object.keys(entriesObj).find(key => entriesObj[key] === macroEntry);

  const timeResult = setBookTimeLoc(loaded, boundName, timeLocMode, targetDepth);

  if (!targetCard().data?.extensions?.world) {
    if (avatar && typeof ctx.writeExtensionFieldBulk === 'function') {
      const result = await ctx.writeExtensionFieldBulk([avatar], 'world', boundName);
      if (!result?.updated?.includes(avatar)) throw new Error('酒馆未能保存角色书绑定，请重试。');
    } else {
      if (typeof ctx.writeExtensionField !== 'function') throw new Error('请先在酒馆角色卡上绑定这本主世界书。');
      await ctx.writeExtensionField(id, 'world', boundName);
    }
    if (targetCard().data?.extensions?.world !== boundName) throw new Error('酒馆尚未启用这个角色的主世界书，请重新绑定后再补入。');
    if (String(readContext(context).characterId) === String(id)) {
      const input = doc?.getElementById?.('character_world');
      if (input) input.value = boundName;
      doc?.getElementById?.('world_button')?.classList?.add('world_set');
    }
  }
  for (const row of list()) {
    if (originalTimeMode(row)) Object.assign(row, {
      position: 4, depth: targetDepth, order: 140, role: 0, excludeRecursion: true, preventRecursion: true,
    });
  }
  await ctx.saveWorldInfo(boundName, loaded, true);
  if (ctx.loadWorldInfo === globalThis.SillyTavern?.getContext?.()?.loadWorldInfo) {
    const {worldInfoCache} = await import('/scripts/world-info.js');
    worldInfoCache.delete(boundName);
  }
  const savedBook = await ctx.loadWorldInfo(boundName);
  const savedEntries = checkedEntries(savedBook, boundName);
  const savedMacro = savedEntries[macroUid];
  if (!isLivingJapanMacroEntry(savedMacro) || savedMacro.disable || savedMacro.constant !== true
    || savedMacro.position !== 0 || savedMacro.order !== 1 || savedMacro.ignoreBudget !== true
    || bookTimeLocState(savedBook, boundName).mode !== timeResult.timeLoc.mode) {
    throw new Error('酒馆回读时未找到完整条目，请检查世界书保存结果，再试一次。');
  }
  try { await ctx.reloadWorldInfoEditor?.(boundName); } catch {}

  return {
    bookName: boundName,
    depth: targetDepth,
    addedMacro,
    ...timeResult,
  };
}

function activeGlobalWorldbookNames(ctx, doc) {
  const selected = [];
  const selectEl = doc?.getElementById?.('world_info');
  if (selectEl?.selectedOptions?.length) {
    const names = ctx.getWorldInfoNames?.() || [];
    for (const opt of selectEl.selectedOptions) {
      const rawVal = String(opt.value ?? '').trim();
      const idx = rawVal !== '' ? Number(rawVal) : NaN;
      const fromIdx = Number.isInteger(idx) && idx >= 0 && names[idx] ? names[idx] : '';
      const label = (fromIdx || String(opt.textContent || '').trim());
      if (label && !selected.includes(label)) selected.push(label);
    }
  }
  const settingsGlobal = ctx.extensionSettings?.world_info?.globalSelect;
  if (Array.isArray(settingsGlobal)) {
    for (const name of settingsGlobal) {
      const clean = String(name || '').trim();
      if (clean && !selected.includes(clean)) selected.push(clean);
    }
  }
  return selected;
}
