// Permanent-anchor entry presentation, ownership, binding and persistence.
import {
  ANCHOR_ENTRY_COMMENT,
  isContainerCardName,
  isInternalLivingJapanEntry,
  isOwnedAnchorWorldbookEntry,
  saveCastWorldInfo,
  resolveCharacterPrimaryWorldbookName,
} from './cast-character-reader.js';
import { checkedEntries, companionWorldbookTitle, nextEntryUid } from './companion-worldbook.js';

export const LOCKED_ANCHOR_WORLDBOOK_HEADER = [
  '[角色常驻活动据点]',
  '下面是各角色日常居住、上学上班与平时常去的标准地理锚点（括号里是场所形态和习惯补充；输出 `<ljworld_cast>` 地点路径时，只填括号前面的标准路径）：',
].join('\n');

export function sanitizePlainNote(rawNote, maxLen = 18) {
  let note = String(rawNote ?? '')
    .trim()
    .replace(/^[（(]|[）)]$/gu, '')
    .replace(/[。.！!；;]+$/gu, '')
    .trim();
  if (!note || note === '无') return '';
  if (Array.from(note).length > maxLen) {
    note = Array.from(note).slice(0, maxLen).join('');
  }
  return note;
}

function formatSlotWithNote(slot) {
  if (!slot || !String(slot.path || '').trim()) return '';
  const path = String(slot.path).trim();
  const note = sanitizePlainNote(slot.note, 24);
  const rawStory = sanitizePlainNote(slot.storyName || '', 24);
  const leafSegment = path.split(/\s*[·・]\s*/u).at(-1) || '';
  const storyPart = (rawStory && rawStory !== leafSegment && rawStory !== path)
    ? `故事称呼：${rawStory}`
    : '';
  const combinedNote = storyPart && note
    ? `${storyPart}｜${note}`
    : (storyPart || note);
  return combinedNote ? `${path}（${combinedNote}）` : path;
}

/**
 * Synthesizes the locked `[角色常驻活动据点]` blue-light worldbook entry text.
 * Preserves 100% verbatim output when optional `aliases` / `storyName` / `isPlayerPersona` are absent.
 */
export function buildAnchorWorldbookEntryText(characterAnchors = []) {
  const validChars = (Array.isArray(characterAnchors) ? characterAnchors : [])
    .filter(c => c && String(c.name || '').trim() && !isContainerCardName(c.name));
  if (!validChars.length) return '';

  const blocks = validChars.map(char => {
    const cleanCharName = String(char.name).trim();
    const aliasList = Array.isArray(char.aliases)
      ? char.aliases.map(s => String(s || '').trim()).filter(s => s && s !== cleanCharName)
      : (typeof char.aliases === 'string'
          ? char.aliases.split(/\s*[,，、/／]\s*/u).map(s => s.trim()).filter(s => s && s !== cleanCharName)
          : []);
    const headerMeta = [];
    if (aliasList.length) headerMeta.push(`简称：${aliasList.join('、')}`);
    if (char.isPlayerPersona === true) headerMeta.push('玩家角色');
    const headLine = headerMeta.length
      ? `- ${cleanCharName}（${headerMeta.join('｜')}）`
      : `- ${cleanCharName}`;
    const lines = [headLine];
    const homeStr = formatSlotWithNote(char.home);
    if (homeStr) {
      lines.push(`  住处：${homeStr}`);
    }
    if (char.workKind !== '无' && char.workOrSchool) {
      const workStr = formatSlotWithNote(char.workOrSchool);
      if (workStr) {
        const label = char.workKind === '学校' ? '学校' : '工作';
        lines.push(`  ${label}：${workStr}`);
      }
    }
    const hangoutStrs = (Array.isArray(char.hangouts) ? char.hangouts : [])
      .map(formatSlotWithNote)
      .filter(Boolean);
    if (hangoutStrs.length) {
      lines.push(`  常去：${hangoutStrs.join('；')}`);
    }
    return lines.join('\n');
  });

  return `${LOCKED_ANCHOR_WORLDBOOK_HEADER}\n\n${blocks.join('\n')}`;
}

export function collectForbiddenSharedWorldbookNames(ctx = {}, doc = null) {
  const names = typeof ctx.getWorldInfoNames === 'function' ? ctx.getWorldInfoNames() : [];
  const globalSelected = new Set(
    (Array.isArray(ctx.extensionSettings?.world_info?.globalSelect) ? ctx.extensionSettings.world_info.globalSelect : [])
      .map(s => String(s || '').trim())
      .filter(Boolean)
  );
  const selectEl = doc?.getElementById?.('world_info');
  if (selectEl?.selectedOptions) {
    for (const opt of selectEl.selectedOptions) {
      const rawVal = String(opt.value ?? '').trim();
      const idx = rawVal !== '' ? Number(rawVal) : NaN;
      const fromIdx = Number.isInteger(idx) && idx >= 0 && names[idx] ? names[idx] : '';
      const label = String(fromIdx || opt.textContent || '').trim();
      if (label) globalSelected.add(label);
    }
  }
  return new Set([
    companionWorldbookTitle,
    companionWorldbookTitle.toLowerCase(),
    ...globalSelected,
    ...[...globalSelected].map(s => s.toLowerCase()),
  ]);
}

function isCompanionMacroWorldbookData(bookData) {
  const entries = bookData?.entries && typeof bookData.entries === 'object'
    ? Object.values(bookData.entries).filter(e => e && typeof e === 'object')
    : [];
  if (!entries.length) return false;
  const macroOnly = /^\s*(?:---\s*)?\{\{livingjapan\}\}\s*(?:---)?\s*$/i;
  const hasLjMacro = entries.some(e => macroOnly.test(String(e.content || '')));
  if (!hasLjMacro) return false;
  // Section 12(五)(1): If the character's own bound worldbook was explicitly patched via
  // "跳过挂全局，直接补入当前绑定角色书" ('【Living Japan】展开宏&提示词注入位置'), or already contains
  // character anchors or any non-internal character/world lore entries, it is NOT a standalone companion macro book!
  const explicitlyPatchedCharBook = entries.some(e =>
    ['macro','time','locator','anchor'].includes(e.livingJapanOwned)
    || String(e.comment || '').trim() === '【Living Japan】展开宏&提示词注入位置'
    || String(e.comment || '').trim() === ANCHOR_ENTRY_COMMENT
    || String(e.content || '').includes('[角色常驻活动据点]')
  );
  if (explicitlyPatchedCharBook) return false;
  const hasCharacterOrWorldLore = entries.some(e => {
    const cmt = String(e.comment || '').trim();
    if (cmt.includes('random池') || cmt.includes('别开')) return false;
    if (/\{\{livingjapan\}\}/i.test(String(e.content || '')) && !macroOnly.test(e.content)) return true;
    return !isInternalLivingJapanEntry(e);
  });
  return !hasCharacterOrWorldLore;
}

function sanitizeBookNameForCharacter(rawCardName, forbiddenNames = new Set()) {
  const base = String(rawCardName || '角色')
    .replace(/[<>:"/\\|?*\x00-\x1f]/gu, '_')
    .trim() || '角色';
  let candidate = `${base}_角色世界书`;
  if (!forbiddenNames.has(base) && !forbiddenNames.has(base.toLowerCase())) {
    candidate = base;
  }
  let seq = 2;
  while (forbiddenNames.has(candidate) || forbiddenNames.has(candidate.toLowerCase())) {
    candidate = `${base}_角色世界书_${seq++}`;
  }
  return candidate;
}

function syncBoundWorldDomIfActive(doc, isCurrentActiveCard, bookName) {
  if (!doc || !isCurrentActiveCard || !bookName) return;
  try {
    const selectEl = doc.getElementById('character_world');
    if (selectEl && selectEl.tagName === 'SELECT') {
      let hasOpt = [...selectEl.options].some(o => o.value === bookName || String(o.textContent || '').trim() === bookName);
      if (!hasOpt) {
        const opt = doc.createElement('option');
        opt.value = bookName;
        opt.textContent = bookName;
        selectEl.append(opt);
      }
      selectEl.value = bookName;
    }
    for (const btnId of ['set_character_world', 'world_button']) {
      doc.getElementById(btnId)?.classList?.add('world_set');
    }
  } catch {
    // Non-fatal UI sync
  }
}

function upsertTopAnchorEntryInBookData(bookData, contentText) {
  const data = bookData && typeof bookData === 'object' ? bookData : {};
  const entriesObj = data.entries && typeof data.entries === 'object' ? data.entries : {};
  data.entries = entriesObj;

  const matchingKeys = Object.keys(entriesObj).filter(k => isOwnedAnchorWorldbookEntry(entriesObj[k]));

  // Deduplicate any accidental extra anchor entries so they never stack
  for (let i = 1; i < matchingKeys.length; i++) {
    delete entriesObj[matchingKeys[i]];
  }

  const remainingEntries = Object.values(entriesObj).filter(e => e && typeof e === 'object');

  if (matchingKeys.length > 0) {
    const targetKey = matchingKeys[0];
    const existing = entriesObj[targetKey];
    existing.livingJapanOwned = 'anchor';
    existing.comment = ANCHOR_ENTRY_COMMENT;
    existing.content = contentText;
    existing.constant = true;
    existing.disable = false;
    existing.position = 0; // Before Char Defs (角色定义前)
    existing.order = 5;
    existing.excludeRecursion = true;
    existing.preventRecursion = true;
    existing.delayUntilRecursion = 0;
    existing.probability = 100;
    existing.useProbability = true;
    existing.addMemo = true;
    existing.key = Array.isArray(existing.key) ? existing.key : [];
    existing.keysecondary = Array.isArray(existing.keysecondary) ? existing.keysecondary : [];
    return { data, createdNewEntry: false, uid: existing.uid };
  }

  const nextUid = nextEntryUid(entriesObj);

  // Place visually at displayIndex 0 at top of World Info editor list
  const hasZeroDisplay = remainingEntries.some(e => Number(e.displayIndex) === 0);
  if (hasZeroDisplay) {
    for (const e of remainingEntries) {
      if (Number.isFinite(Number(e.displayIndex))) {
        e.displayIndex = Number(e.displayIndex) + 1;
      }
    }
  }

  entriesObj[String(nextUid)] = {
    livingJapanOwned: 'anchor',
    uid: nextUid,
    key: [],
    keysecondary: [],
    comment: ANCHOR_ENTRY_COMMENT,
    content: contentText,
    constant: true,
    vectorized: false,
    selective: true,
    selectiveLogic: 0,
    addMemo: true,
    order: 5,
    position: 0, // Before Char Defs (角色定义前)
    disable: false,
    ignoreBudget: false,
    excludeRecursion: true,
    preventRecursion: true,
    matchPersonaDescription: false,
    matchCharacterDescription: false,
    matchCharacterPersonality: false,
    matchCharacterDepthPrompt: false,
    matchScenario: false,
    matchCreatorNotes: false,
    delayUntilRecursion: 0,
    probability: 100,
    useProbability: true,
    depth: 4,
    outletName: '',
    group: '',
    groupOverride: false,
    groupWeight: 100,
    scanDepth: null,
    caseSensitive: null,
    matchWholeWords: null,
    useGroupScoring: null,
    automationId: '',
    role: 0,
    sticky: null,
    cooldown: null,
    delay: null,
    triggers: [],
    displayIndex: 0,
  };

  return { data, createdNewEntry: true, uid: nextUid };
}

/**
 * Writes `[角色常驻活动据点]` in-place to the active character card's default primary worldbook top
 * (`position: 0` Before Char Defs, `order: 5`, `constant: true`, `excludeRecursion: true`, `preventRecursion: true`).
 * If the character has no bound primary worldbook (or is mistakenly bound to a global/companion worldbook),
 * automatically creates a dedicated character-named worldbook and binds it to the character card.
 * Never writes to global worldbooks or the Living Japan companion worldbook.
 */
export async function saveAnchorsToCharacterPrimaryWorldbook({
  context,
  characterAnchors = [],
  doc = globalThis.document,
} = {}) {
  const ctx = (typeof context === 'function' ? context() : context) || {};
  if (typeof ctx.loadWorldInfo !== 'function' || typeof ctx.saveWorldInfo !== 'function') {
    throw new Error('当前环境未连接酒馆世界书保存接口。');
  }

  const contentText = buildAnchorWorldbookEntryText(characterAnchors);
  if (!contentText) {
    throw new Error('还没有可保存的角色常驻据点内容。');
  }

  const chars = Array.isArray(ctx.characters) ? ctx.characters : [];
  const groups = Array.isArray(ctx.groups) ? ctx.groups : [];
  const targetCardRefs = [];

  if (ctx.groupId != null && ctx.groupId !== '') {
    try { await ctx.unshallowGroupMembers?.(ctx.groupId); } catch {}
    const grp = groups.find(g => String(g?.id) === String(ctx.groupId));
    const disabled = new Set(Array.isArray(grp?.disabled_members) ? grp.disabled_members : []);
    for (const avatar of grp?.members || []) {
      if (disabled.has(avatar)) continue;
      const idx = chars.findIndex(c => c?.avatar === avatar);
      if (idx >= 0 && chars[idx]) targetCardRefs.push({ chid: idx, card: chars[idx] });
    }
  } else if (ctx.characterId !== undefined && ctx.characterId !== null && ctx.characterId !== '') {
    const chid = Number(ctx.characterId);
    try { await ctx.unshallowCharacter?.(chid); } catch {}
    if (chars[chid]) targetCardRefs.push({ chid, card: chars[chid] });
  }

  if (!targetCardRefs.length) {
    throw new Error('未找到当前聊天的角色卡，无法绑定并写入角色主世界书。');
  }

  const forbiddenSharedNames = collectForbiddenSharedWorldbookNames(ctx, doc);

  const existingBookNames = new Set(
    (typeof ctx.getWorldInfoNames === 'function' ? ctx.getWorldInfoNames() : [])
      .map(s => String(s || '').trim())
      .filter(Boolean)
  );

  // Lead character card receives the primary worldbook write (in 1-on-1 chat it's the active card;
  // in group chat, if members share a worldbook or we write to lead/matched member books without duplicating).
  const leadRef = targetCardRefs[0];
  let targetBookName = resolveCharacterPrimaryWorldbookName(leadRef.card);
  let createdNewBook = false;
  let loadedData = null;

  let isForbiddenBook = Boolean(
    targetBookName && (
      forbiddenSharedNames.has(targetBookName)
      || forbiddenSharedNames.has(targetBookName.toLowerCase())
    )
  );

  if (targetBookName && !isForbiddenBook) {
    loadedData = await ctx.loadWorldInfo(targetBookName);
    checkedEntries(loadedData, targetBookName);
    // Section 12(五)(1): Only block pure standalone/renamed companion macro worldbooks that have zero character lore
    // and were NOT explicitly patched into the character's bound book via "直接补入当前角色书".
    if (loadedData && isCompanionMacroWorldbookData(loadedData)) {
      isForbiddenBook = true;
    }
  }

  if (!targetBookName || isForbiddenBook) {
    const taken = new Set([...forbiddenSharedNames, ...existingBookNames, ...[...existingBookNames].map(s => s.toLowerCase())]);
    targetBookName = sanitizeBookNameForCharacter(leadRef.card?.name || leadRef.card?.data?.name || '角色', taken);
    loadedData = { entries: {} };
    await saveCastWorldInfo(ctx, targetBookName, loadedData);
    createdNewBook = true;

    leadRef.card.world = targetBookName;
    ((leadRef.card.data ||= {}).extensions ||= {}).world = targetBookName;
    if (typeof ctx.writeExtensionField === 'function') {
      await ctx.writeExtensionField(leadRef.chid, 'world', targetBookName);
    }
    syncBoundWorldDomIfActive(doc, Number(ctx.characterId) === Number(leadRef.chid), targetBookName);
  }

  const { data: updatedData, createdNewEntry, uid } = upsertTopAnchorEntryInBookData(loadedData, contentText);
  await saveCastWorldInfo(ctx, targetBookName, updatedData);
  try { await ctx.updateWorldInfoList?.(); } catch {}
  try { await ctx.reloadWorldInfoEditor?.(targetBookName); } catch {}

  return {
    bookName: targetBookName,
    createdNewBook,
    createdNewEntry,
    uid,
    contentText,
  };
}

export async function bindOrCreatePrimaryWorldbookForActiveCard({
  context,
  mode = 'create',
  targetBookName = '',
  doc = globalThis.document,
} = {}) {
  const ctx = (typeof context === 'function' ? context() : context) || {};
  if (typeof ctx.loadWorldInfo !== 'function' || typeof ctx.saveWorldInfo !== 'function') {
    throw new Error('当前环境未连接酒馆世界书接口。');
  }
  const chars = Array.isArray(ctx.characters) ? ctx.characters : [];
  const chid = (ctx.characterId !== undefined && ctx.characterId !== null && ctx.characterId !== '')
    ? Number(ctx.characterId)
    : -1;
  if (chid < 0 || !chars[chid]) {
    throw new Error('当前未打开单角色聊天卡，请先进入角色聊天后再绑定主世界书。');
  }
  try { await ctx.unshallowCharacter?.(chid); } catch {}
  const card = chars[chid];
  const forbidden = collectForbiddenSharedWorldbookNames(ctx, doc);
  const existingNames = (typeof ctx.getWorldInfoNames === 'function' ? ctx.getWorldInfoNames() : [])
    .map(s => String(s || '').trim())
    .filter(Boolean);

  let finalBookName = '';
  let createdNewBook = false;

  if (mode === 'bind') {
    const requested = String(targetBookName || '').trim();
    if (!requested) throw new Error('请选择要绑定的世界书名称。');
    if (forbidden.has(requested) || forbidden.has(requested.toLowerCase())) {
      throw new Error('不能把全局世界书或配套宏世界书设成角色私有主世界书。');
    }
    finalBookName = requested;
  } else {
    const taken = new Set([...forbidden, ...existingNames, ...existingNames.map(s => s.toLowerCase())]);
    finalBookName = sanitizeBookNameForCharacter(card?.name || card?.data?.name || '角色', taken);
    await saveCastWorldInfo(ctx, finalBookName, { entries: {} });
    createdNewBook = true;
  }

  card.world = finalBookName;
  ((card.data ||= {}).extensions ||= {}).world = finalBookName;
  if (typeof ctx.writeExtensionField === 'function') {
    await ctx.writeExtensionField(chid, 'world', finalBookName);
  }
  syncBoundWorldDomIfActive(doc, true, finalBookName);
  try { await ctx.updateWorldInfoList?.(); } catch {}

  return { bookName: finalBookName, createdNewBook };
}

export async function clearAllAnchorsFromPrimaryWorldbook({
  context,
  doc = globalThis.document,
} = {}) {
  const ctx = (typeof context === 'function' ? context() : context) || {};
  if (typeof ctx.loadWorldInfo !== 'function' || typeof ctx.saveWorldInfo !== 'function') {
    throw new Error('当前环境未连接酒馆世界书接口。');
  }
  const chars = Array.isArray(ctx.characters) ? ctx.characters : [];
  const chid = (ctx.characterId !== undefined && ctx.characterId !== null && ctx.characterId !== '')
    ? Number(ctx.characterId)
    : -1;
  const card = chid >= 0 ? chars[chid] : null;
  const bookName = card ? resolveCharacterPrimaryWorldbookName(card) : '';
  if (!bookName) return { ok: true, removed: 0, bookName: '' };
  const data = await ctx.loadWorldInfo(bookName);
  if (!data || typeof data.entries !== 'object' || !data.entries) return { ok: true, removed: 0, bookName };
  let removed = 0;
  for (const [k, entry] of Object.entries(data.entries)) {
    if (isOwnedAnchorWorldbookEntry(entry)) {
      delete data.entries[k];
      removed += 1;
    }
  }
  if (removed > 0) {
    await saveCastWorldInfo(ctx, bookName, data);
    try { await ctx.reloadWorldInfoEditor?.(bookName); } catch {}
  }
  return { ok: true, removed, bookName };
}
