// Phase 2 Step 1A: Shared read-only character card (unshallow + container filter) & active {{user}} persona reader.
export const ANCHOR_ENTRY_COMMENT = '【Living Japan】角色常驻据点';
export const CAST_LOCATOR_ENTRY_COMMENT = '【不用关闭】由拓展本体开关控制的正文角色定位器';

const EXACT_CONTAINER_NAMES = new Set([
  '旁白', '系统', '系统旁白', '叙事者', '讲述者', '主持人', '说书人', '场记', '导演', '舞台',
  '群像', '群像舞台', '世界', '世界系统', '游戏系统', '世界旁白',
  'narrator', 'system', 'gamemaster', 'game master', 'dm', 'gm', 'kp', 'keeper', 'storyteller', 'world',
]);

const CONTAINER_SUFFIX_RE = /(?:模拟器|扮演器|生成器|沙盒|游戏系统|角色系统|世界舞台|群像舞台|跑团系统|剧场系统|世界书容器|文字冒险|多角色舞台|rp舞台|rpg系统)$/iu;
const CONTAINER_EXACT_PATTERNS = /^(?:[\p{Script=Han}A-Za-z0-9_·\s]{0,18}(?:模拟器|群像舞台|综合舞台|世界沙盒|旁白系统|系统提示))$/u;

export function isContainerCardName(rawName, card = null) {
  const name = String(rawName ?? '').trim();
  if (!name) return true;
  const lower = name.normalize('NFKC').toLowerCase();
  if (EXACT_CONTAINER_NAMES.has(lower)) return true;
  if (CONTAINER_SUFFIX_RE.test(lower) || CONTAINER_EXACT_PATTERNS.test(lower)) return true;
  const tagList = Array.isArray(card?.tags) ? card.tags : [];
  if (tagList.some(tag => /^(?:narrator|simulator-container|system-only)$/i.test(String(tag || '').trim()))) {
    return true;
  }
  return false;
}

// Parses existing [角色常驻活动据点] worldbook entry text into structured per-character anchor records.
export function parseAnchorWorldbookText(rawContent) {
  const text = String(rawContent || '').trim();
  if (!text) return [];
  const lines = text.split(/\r?\n/);
  const characters = [];
  let current = null;

  function parsePlaceNote(rawVal) {
    const val = String(rawVal || '').trim();
    if (!val || val === '无') return null;
    const m = /^(.+?)(?:[（(]([^（）()]*)[）)])?$/u.exec(val);
    const path = (m ? m[1] : val).trim();
    const rawInside = (m?.[2] || '').trim();
    let storyName = '';
    let note = rawInside;
    const storyMatch = /^(?:故事(?:内)?称呼|称呼|映射)\s*[:：]\s*([^｜|]+)(?:\s*[｜|]\s*(.*))?$/u.exec(rawInside);
    if (storyMatch) {
      storyName = String(storyMatch[1] || '').trim();
      note = String(storyMatch[2] || '').trim();
    }
    return path
      ? { path, note, ...(storyName ? { storyName } : {}) }
      : null;
  }

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('[') || trimmed.startsWith('下面是各角色')) continue;
    const bullet = /^[-*•]\s+(.+)$/u.exec(trimmed);
    if (bullet && !/^(?:住处|学校|工作|学校或工作|常去)\s*[:：]/u.test(bullet[1])) {
      let rawHeader = bullet[1].trim();
      let aliases = [];
      let isPlayerPersona = false;
      const parenMatch = /^(.+?)[（(]([^（）()]+)[）)]\s*$/u.exec(rawHeader);
      if (parenMatch) {
        const metaParts = parenMatch[2].split(/\s*[｜|]\s*/u).map(s => s.trim()).filter(Boolean);
        let recognizedMeta = false;
        for (const mp of metaParts) {
          const am = /^(?:简称|常用简称|别名)\s*[:：]\s*(.+)$/u.exec(mp);
          if (am) {
            recognizedMeta = true;
            aliases = am[1].split(/\s*[,，、/／]\s*/u).map(s => s.trim()).filter(Boolean);
          } else if (/^(?:玩家角色|玩家主控|\{\{user\}\})$/iu.test(mp)) {
            recognizedMeta = true;
            isPlayerPersona = true;
          }
        }
        if (recognizedMeta) {
          rawHeader = parenMatch[1].trim();
        }
      }
      const charName = rawHeader;
      if (charName && !isContainerCardName(charName)) {
        current = {
          name: charName,
          ...(aliases.length ? { aliases } : {}),
          ...(isPlayerPersona ? { isPlayerPersona: true } : {}),
          home: null,
          workOrSchool: null,
          workKind: '',
          hangouts: [],
        };
        characters.push(current);
      } else {
        current = null;
      }
      continue;
    }
    if (!current) continue;
    const field = /^(?:[·•]\s*)?(简称|常用简称|别名|住处|学校或工作|学校|工作|常去)\s*[:：]\s*(.+)$/u.exec(trimmed);
    if (!field) continue;
    const [, kind, rest] = field;
    if (kind === '简称' || kind === '常用简称' || kind === '别名') {
      const extraAliases = rest.split(/\s*[,，、/／]\s*/u).map(s => s.trim()).filter(Boolean);
      if (extraAliases.length) {
        current.aliases = [...new Set([...(current.aliases || []), ...extraAliases])];
      }
    } else if (kind === '住处') {
      current.home = parsePlaceNote(rest);
    } else if (kind === '学校' || kind === '工作' || kind === '学校或工作') {
      current.workKind = kind;
      current.workOrSchool = parsePlaceNote(rest);
    } else if (kind === '常去') {
      const parts = rest.split(/[；;]/u).map(s => parsePlaceNote(s)).filter(Boolean);
      current.hangouts.push(...parts);
    }
  }
  return characters;
}

function activeWorldbookEntries(bookData) {
  if (!bookData || typeof bookData.entries !== 'object' || !bookData.entries) return [];
  return Object.values(bookData.entries)
    .filter(entry => entry && typeof entry === 'object' && entry.disable !== true)
    .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
}

export function estimateEntryTokens(text = '') {
  const s = String(text || '');
  if (!s) return 0;
  let cjk = 0;
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) > 0x02ff) cjk += 1;
  }
  const ascii = s.length - cjk;
  return Math.max(1, Math.round(cjk * 1.15 + ascii * 0.3));
}

const SYSTEM_MECHANIC_ENTRY_RE = /(?:^\[mvu|mvu_update|mvu_plot|变量输出|输出格式|更新规则|逻辑审查|好感度系统|告白意愿|攻略范围|称呼体系|状态栏|statusplaceholder|prompt_template|正则|regex|<style\b|```css)/iu;
const WORLD_SETTING_ENTRY_RE = /(?:全局背景|世界观|时代背景|校园空间|学院背景|学园背景|学校背景|历法|行事历|地理背景|城市背景|街区背景|舞台背景|舞台设定|阵营与人员分布)/u;
const CHARACTER_PROFILE_ENTRY_RE = /(?:角色简介|角色详情|角色设定|角色档案|人物简介|人物详情|人物设定|人物档案|女主|男主|主角|配角|人设|登场人物|主要人物)/u;
const LOCATION_SCENE_TITLE_RE = /(?:(?:^|[_｜|·\-:：\s【\[(（])(?:地点|场景|场所|地图|区域|街区|建筑|设施|校区|校舍|据点|房间|店铺)(?:[_｜|·\-:：\s】\])）]|$)|(?:活动室|部室|社办|教室|实验室|音乐室|美术室|保健室|学生会室|图书室|图书馆|体育馆|游泳池|食堂|宿舍|公寓|宅邸|逃生梯|走廊|露天平台|天台|屋顶|中庭|校门|车站|站前|商店街|公园|神社|咖啡厅|茶馆|书店)\s*$)/u;
const LOCATION_SCENE_HEAD_RE = /(?:^|\n)\s*(?:【?(?:地点名称|场所类型|所在区域|空间结构|环境描写|场景说明|地理位置)】?\s*[:：])/u;
const STORY_EVENT_TITLE_RE = /(?:(?:^|[_｜|·\-:：\s【\[(（])(?:事件详情|事件|剧情|日常|章节|支线|主线|叙事补充|叙事|番外|结局|幕间|序章|终章|回忆|剧场|事件簿|剧情线|分支|委托|任务|活动记录|时空错乱|时间循环)(?:[_｜|·\-:：\s】\])）]|$)|(?:的|_)(?:委托|曲奇委托|特训|网球特训|评鉴|打工|深夜打工|见习|职场见习|连锁邮件|合宿|孤立者|旅行|约会|祭典|文化祭|体育祭|学园祭|考试|测验|比赛|对决|冲突|危机|风波|骚动|时间循环|循环|重逢|迷失|抉择|平行世界)\s*$)/u;
const STORY_EVENT_HEAD_RE = /(?:^|\n)\s*(?:【?(?:触发条件|前置条件|事件经过|剧情梗概|事件详情|发生时间|参与人物|事件节点|剧情走向)】?\s*[:：])/u;

const PHONETIC_COLLATOR = (() => {
  try {
    return new Intl.Collator(['zh-Hans-u-co-pinyin', 'ja'], { numeric: true, sensitivity: 'base' });
  } catch {
    return new Intl.Collator(['zh-CN', 'ja'], { numeric: true, sensitivity: 'base' });
  }
})();

function isCjkOrKanaHead(ch = '') {
  if (!ch) return false;
  const code = ch.codePointAt(0) || 0;
  return (
    (code >= 0x3040 && code <= 0x30ff) || // Hiragana & Katakana
    (code >= 0x3400 && code <= 0x9fff) || // CJK Unified Ideographs
    (code >= 0xf900 && code <= 0xfaff)
  );
}

function normalizeSortableTitle(rawTitle = '', { stripRoutePrefix = false } = {}) {
  let s = String(rawTitle || '').trim();
  if (stripRoutePrefix) {
    // Strip leading route/category tags such as "春物线_角色详情_雪之下雪乃" -> "雪之下雪乃"
    const parts = s.split(/[_｜|:：]+/u).map(p => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      s = parts.at(-1);
    }
  }
  s = s.replace(/^[\s【\[「『(（《〈·\-—_#*✦●○]+/u, '').trim();
  return s || String(rawTitle || '').trim();
}

/**
 * Compares two titles or geographic names by Kanji/Japanese phonetic reading,
 * prioritizing CJK/Kana head characters ahead of numbers/symbols/Latin.
 */
export function comparePhoneticHeadNames(aRaw = '', bRaw = '', direction = 'asc', { stripRoutePrefix = false } = {}) {
  const aNorm = normalizeSortableTitle(aRaw, { stripRoutePrefix });
  const bNorm = normalizeSortableTitle(bRaw, { stripRoutePrefix });
  const aCjk = isCjkOrKanaHead(aNorm[0]);
  const bCjk = isCjkOrKanaHead(bNorm[0]);
  if (aCjk !== bCjk) {
    return aCjk ? -1 : 1;
  }
  const cmp = PHONETIC_COLLATOR.compare(aNorm, bNorm);
  return direction === 'desc' ? -cmp : cmp;
}

export function isOwnedAnchorWorldbookEntry(entry) {
  return entry?.comment === ANCHOR_ENTRY_COMMENT &&
    (entry.livingJapanOwned === 'anchor' || /^\[角色常驻活动据点\]\r?\n下面是各角色/u.test(String(entry.content || '')));
}

export function isInternalLivingJapanEntry(entry) {
  if (!entry || typeof entry !== 'object') return false;
  const comment = String(entry.comment || '').trim();
  const content = String(entry.content || '');
  if (comment === ANCHOR_ENTRY_COMMENT || comment === CAST_LOCATOR_ENTRY_COMMENT) return true;
  if (content.includes('[角色常驻活动据点]')) return true;
  if (/\{\{(?:livingjapan|ljworldcast)\}\}/i.test(content)) return true;
  if (/^time_loc\b/i.test(comment) || (/<time_loc>/i.test(content) && content.length < 1600 && /Time\s*[：:]/i.test(content))) {
    return true;
  }
  return false;
}

export function classifyWorldbookEntryRole(entry) {
  const comment = String(entry?.comment || '').trim();
  const head = `${comment}\n${String(entry?.content || '').slice(0, 260)}`;
  if (SYSTEM_MECHANIC_ENTRY_RE.test(comment) || SYSTEM_MECHANIC_ENTRY_RE.test(head)) {
    return 'system';
  }
  const hasExplicitCharTag = CHARACTER_PROFILE_ENTRY_RE.test(comment);
  const isExplicitEvent = STORY_EVENT_TITLE_RE.test(comment) || (!hasExplicitCharTag && STORY_EVENT_HEAD_RE.test(head));
  if (isExplicitEvent && !/(?:角色简介|角色详情|角色设定|角色档案|人物简介|人物详情|人物设定|人物档案|人设)/u.test(comment)) {
    return 'event';
  }
  const isExplicitLocation = LOCATION_SCENE_TITLE_RE.test(comment) || (!hasExplicitCharTag && LOCATION_SCENE_HEAD_RE.test(head));
  if (WORLD_SETTING_ENTRY_RE.test(comment) || (isExplicitLocation && !hasExplicitCharTag)) {
    return 'world';
  }
  if (hasExplicitCharTag) {
    return 'character';
  }
  const keys = Array.isArray(entry?.key) ? entry.key.map(k => String(k || '').trim()).filter(Boolean) : [];
  if (!entry?.constant && keys.length > 0 && keys.length <= 5 && keys.every(k => k.length >= 2 && k.length <= 16)) {
    // Exclude trigger keys containing explicit location/event slugs (e.g. ['雪乃', '侍奉部活动室'])
    const hasNonCharSlugKey = keys.some(k => STORY_EVENT_TITLE_RE.test(k) || LOCATION_SCENE_TITLE_RE.test(k));
    if (!hasNonCharSlugKey) {
      return 'character';
    }
  }
  return 'other';
}

function extractEntryRouteGroup(title = '') {
  const clean = String(title || '').trim();
  if (!clean) return '';
  const m = /^([^\s_｜|·\-:：]{2,12})[_｜|·\-:：]/u.exec(clean);
  if (!m) return '';
  const prefix = m[1].trim();
  if (/^(?:条目|设定|补充|说明|备注|附录|\d+)$/u.test(prefix)) return '';
  return prefix;
}

export function listInventoryWorldbookNames(context = {}, doc = globalThis.document) {
  const ctx = (typeof context === 'function' ? context() : context) || {};
  const out = [];
  const seen = new Set();
  const push = raw => {
    const s = String(raw || '').trim();
    if (!s || seen.has(s)) return;
    seen.add(s);
    out.push(s);
  };
  const fromCtx = typeof ctx.getWorldInfoNames === 'function' ? ctx.getWorldInfoNames() : (ctx.worldNames || []);
  if (Array.isArray(fromCtx)) fromCtx.forEach(push);
  const sel = doc?.getElementById?.('world_editor_select') || doc?.getElementById?.('character_world');
  if (sel?.options) {
    for (const opt of sel.options) {
      const label = String(opt.textContent || opt.value || '').trim();
      if (label && !/^[-—<\s]*(?:none|无|选择)/iu.test(label)) push(label);
    }
  }
  return out;
}

/**
 * Reads a non-mutating catalog of all candidate entries (blue constant, green keyword, and optional grey disabled)
 * across the active character card's bound primary worldbook, `extra_worlds`, plus any user-added inventory worldbooks.
 */
export async function readCharacterWorldbookCatalog(context = {}, {
  includePersona = true,
  additionalBooks = [],
  doc = globalThis.document,
} = {}) {
  const ctx = (typeof context === 'function' ? context() : context) || {};
  const loadedBooks = new Map();

  async function loadBookOnce(bookName) {
    const clean = String(bookName || '').trim();
    if (!clean || typeof ctx.loadWorldInfo !== 'function') return null;
    if (loadedBooks.has(clean)) return loadedBooks.get(clean);
    let data = null;
    try {
      data = await ctx.loadWorldInfo(clean);
    } catch {
      data = null;
    }
    loadedBooks.set(clean, data);
    return data;
  }

  const snap = await readActiveCastCharacters(ctx, {
    includeWorldbooks: true,
    includePersona: Boolean(includePersona),
    books: createCastBookCache(loadBookOnce),
  });
  const bookNames = [];
  const seenBooks = new Set();
  for (const card of snap.cards) {
    for (const bName of [card.primaryWorldbook, ...(card.extraWorlds || [])]) {
      const clean = String(bName || '').trim();
      if (clean && !seenBooks.has(clean)) {
        seenBooks.add(clean);
        bookNames.push(clean);
      }
    }
  }
  for (const extraName of Array.isArray(additionalBooks) ? additionalBooks : []) {
    const clean = String(extraName || '').trim();
    if (clean && !seenBooks.has(clean)) {
      seenBooks.add(clean);
      bookNames.push(clean);
    }
  }
  const availableWorldbooks = listInventoryWorldbookNames(ctx, doc);
  for (const b of bookNames) {
    if (!availableWorldbooks.includes(b)) availableWorldbooks.unshift(b);
  }

  const entries = [];
  const prefixCounts = new Map();

  for (const bookName of bookNames) {
    const bookData = await loadBookOnce(bookName);
    if (!bookData || typeof bookData.entries !== 'object' || !bookData.entries) continue;
    const rawList = Object.values(bookData.entries)
      .filter(e => e && typeof e === 'object')
      .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || (Number(a.uid) || 0) - (Number(b.uid) || 0));

    for (const e of rawList) {
      if (isInternalLivingJapanEntry(e)) continue;
      const content = String(e.content || '').trim();
      if (!content) continue;
      const uid = e.uid ?? entries.length;
      const comment = String(e.comment || '').trim();
      const keys = Array.isArray(e.key)
        ? e.key.map(k => String(k || '').trim()).filter(Boolean)
        : [];
      const title = comment || (keys.length ? keys.slice(0, 3).join(' / ') : `条目 #${uid}`);
      const disable = e.disable === true;
      const constant = Boolean(e.constant);
      const light = disable ? 'grey' : (constant ? 'blue' : 'green');
      const role = classifyWorldbookEntryRole(e);
      const rawPrefix = extractEntryRouteGroup(comment);
      if (!disable && rawPrefix) {
        prefixCounts.set(rawPrefix, (prefixCounts.get(rawPrefix) || 0) + 1);
      }
      entries.push({
        entryKey: `${bookName}::${uid}`,
        bookName,
        uid,
        order: Number(e.order) || 0,
        title,
        comment,
        keys,
        light,
        disable,
        constant,
        role,
        rawPrefix,
        routeGroup: '',
        charCount: content.length,
        estTokens: estimateEntryTokens(`${title}\n${content}`),
        content,
      });
    }
  }

  const routeGroups = [...prefixCounts.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 28)
    .map(([name, count]) => ({ name, count }));
  const validGroupSet = new Set(routeGroups.map(g => g.name));
  for (const item of entries) {
    if (item.rawPrefix && validGroupSet.has(item.rawPrefix)) {
      item.routeGroup = item.rawPrefix;
    }
  }

  // Safe anti-explosion default selection:
  // 1) World framework: at most 4 compact enabled blue 'world' entries totaling <= 2,400 tokens (never 'system' entries).
  const enabledNonSystem = entries.filter(e => !e.disable && e.role !== 'system');
  const defaultWorldKeys = [];
  let worldTokenSum = 0;
  const worldCandidates = enabledNonSystem.filter(e => e.constant && e.role === 'world');
  for (const e of worldCandidates) {
    if (defaultWorldKeys.length >= 4) break;
    if (worldTokenSum + e.estTokens > 2400) continue;
    defaultWorldKeys.push(e.entryKey);
    worldTokenSum += e.estTokens;
  }
  if (!defaultWorldKeys.length && enabledNonSystem.length > 0 && enabledNonSystem.length <= 4) {
    const tinyWorld = enabledNonSystem.filter(e => e.constant && e.role !== 'character');
    for (const e of tinyWorld) {
      if (worldTokenSum + e.estTokens <= 2400) {
        defaultWorldKeys.push(e.entryKey);
        worldTokenSum += e.estTokens;
      }
    }
  }

  // 2) Character entries: only pre-check when the entire enabled book is small (<= 4 character entries & <= 2,800 tokens).
  //    On multi-route / multi-character books (like 680-character crossover books), start at 0 checked so the player picks 1~5 characters cleanly!
  const defaultCharKeys = [];
  const enabledCharEntries = enabledNonSystem.filter(e => e.role === 'character');
  if (enabledCharEntries.length > 0 && enabledCharEntries.length <= 4) {
    let charTokenSum = 0;
    for (const e of enabledCharEntries) {
      if (charTokenSum + e.estTokens <= 2800) {
        defaultCharKeys.push(e.entryKey);
        charTokenSum += e.estTokens;
      }
    }
  } else if (enabledCharEntries.length === 0 && enabledNonSystem.length > 0 && enabledNonSystem.length <= 3) {
    let charTokenSum = 0;
    for (const e of enabledNonSystem) {
      if (!defaultWorldKeys.includes(e.entryKey) && charTokenSum + e.estTokens <= 2800) {
        defaultCharKeys.push(e.entryKey);
        charTokenSum += e.estTokens;
      }
    }
  }

  const hasSinglePlayableCardBio = snap.cards.some(c =>
    !c.isContainer && Boolean(c.description || c.personality || c.scenario)
  );

  return {
    ...snap,
    bookNames,
    availableWorldbooks,
    entries,
    routeGroups,
    defaultWorldKeys,
    defaultCharKeys,
    defaultIncludeCardBio: hasSinglePlayableCardBio,
  };
}

export function resolveCharacterPrimaryWorldbookName(card) {
  return String(
    card?.data?.extensions?.world ??
    card?.world ??
    ''
  ).trim();
}

const bookWriteVersions = new WeakMap();
export async function saveCastWorldInfo(ctx, name, data) {
  await ctx.saveWorldInfo(name, data, true);
  let versions = bookWriteVersions.get(ctx.saveWorldInfo);
  if (!versions) bookWriteVersions.set(ctx.saveWorldInfo, versions = new Map());
  versions.set(name, (versions.get(name) || 0) + 1);
}

// LJ-R59A-CAST-BOOK: share parsed entries across refreshes until this host book changes.
export function createCastBookCache(load = (name, ctx) => ctx.loadWorldInfo(name)) {
  const books = new Map();
  function read(name, ctx) {
    if (!name || typeof ctx.loadWorldInfo !== 'function') return null;
    const owner = ctx.saveWorldInfo || ctx.loadWorldInfo;
    const version = bookWriteVersions.get(owner)?.get(name) || 0;
    const previous = books.get(name);
    if (previous?.owner === owner && previous.version === version) return previous.pending;
    const pending = Promise.resolve().then(() => load(name, ctx)).then(bookData => {
      if (!bookData?.entries) return null;
      const allEntries = Object.values(bookData.entries);
      const anchor = allEntries.find(e => e && e.disable !== true && (
        String(e.comment || '').trim() === ANCHOR_ENTRY_COMMENT || String(e.content || '').includes('[角色常驻活动据点]')
      ));
      const loreEntries = activeWorldbookEntries(bookData).map(e => ({
        uid: e.uid, comment: String(e.comment || '').trim(), content: String(e.content || '').trim(),
        constant: Boolean(e.constant), keys: Array.isArray(e.key) ? e.key.filter(Boolean) : [],
      })).filter(e => e.content);
      return {
        hasAnchor: Boolean(anchor), anchors: anchor ? parseAnchorWorldbookText(anchor.content) : [],
        constantEntries: loreEntries.filter(e => e.constant && e.comment !== ANCHOR_ENTRY_COMMENT)
          .map(({ uid, comment, content }) => ({ uid, comment, content })), loreEntries,
      };
    }).catch(() => null).then(value => {
      if (!value && books.get(name)?.pending === pending) books.delete(name);
      return value;
    });
    books.set(name, {owner, version, pending});
    return pending;
  }
  return { read, invalidate(name) {
    if (name) return books.delete(name);
    const hadBooks = Boolean(books.size);
    books.clear();
    return hadBooks;
  }};
}

export async function readActiveUserPersona(context = {}, books = createCastBookCache()) {
  const ctx = (typeof context === 'function' ? context() : context) || {};
  const power = ctx.powerUserSettings || {};
  const personas = power.personas && typeof power.personas === 'object' ? power.personas : {};
  const descriptions = power.persona_descriptions && typeof power.persona_descriptions === 'object' ? power.persona_descriptions : {};

  let avatarId = String(ctx.chatMetadata?.persona || ctx.userAvatar || '').trim();
  if (!avatarId && ctx.name1) {
    const matched = Object.entries(personas).find(([, pName]) => String(pName || '').trim() === String(ctx.name1).trim());
    if (matched) avatarId = matched[0];
  }
  if (!avatarId && power.default_persona) {
    avatarId = String(power.default_persona).trim();
  }

  const descriptor = (avatarId && descriptions[avatarId]) || {};
  const name = String((avatarId && personas[avatarId]) || ctx.name1 || '').trim();
  const description = String(descriptor.description ?? power.persona_description ?? '').trim();
  const title = String(descriptor.title ?? '').trim();
  const lorebook = String(descriptor.lorebook ?? power.persona_description_lorebook ?? '').trim();

  const loreEntries = (await books.read(lorebook, ctx))?.loreEntries || [];

  return {
    avatarId,
    name,
    title,
    description,
    lorebook,
    loreEntries,
    hasContent: Boolean(name && !isContainerCardName(name) && (description || loreEntries.length)),
  };
}

export async function readActiveCastCharacters(context = {}, { includeWorldbooks = true, includePersona = false, books = createCastBookCache() } = {}) {
  const ctx = (typeof context === 'function' ? context() : context) || {};
  const chars = Array.isArray(ctx.characters) ? ctx.characters : [];
  const groups = Array.isArray(ctx.groups) ? ctx.groups : [];
  const groupId = ctx.groupId;
  const chid = ctx.characterId;

  const rawCards = [];
  if (groupId != null && groupId !== '') {
    try { await ctx.unshallowGroupMembers?.(groupId); } catch {}
    const grp = groups.find(g => String(g?.id) === String(groupId));
    const memberAvatars = Array.isArray(grp?.members) ? grp.members : [];
    const disabledSet = new Set(Array.isArray(grp?.disabled_members) ? grp.disabled_members : []);
    for (const avatar of memberAvatars) {
      if (disabledSet.has(avatar)) continue;
      const found = chars.find(c => c?.avatar === avatar);
      if (found) rawCards.push(found);
    }
  } else if (chid !== undefined && chid !== null && chid !== '' && chars[Number(chid)]) {
    try { await ctx.unshallowCharacter?.(Number(chid)); } catch {}
    const card = chars[Number(chid)];
    if (card) rawCards.push(card);
  }

  const cards = [];
  let hasAnchorWorldbookEntry = false;
  const anchoredCharacters = [];
  const seenAnchoredNames = new Set();

  for (const card of rawCards) {
    const name = String(card?.name || card?.data?.name || '').trim();
    const primaryWorldbook = resolveCharacterPrimaryWorldbookName(card);
    const isContainer = isContainerCardName(name, card);
    const extraWorlds = Array.isArray(card?.data?.extensions?.extra_worlds)
      ? card.data.extensions.extra_worlds.map(w => String(w || '').trim()).filter(Boolean)
      : [];

    const book = includeWorldbooks ? await books.read(primaryWorldbook, ctx) : null;
    const constantEntries = book?.constantEntries || [];
    const cardHasAnchorEntry = Boolean(book?.hasAnchor);
    if (cardHasAnchorEntry) hasAnchorWorldbookEntry = true;
    for (const parsed of book?.anchors || []) {
      if (seenAnchoredNames.has(parsed.name)) continue;
      seenAnchoredNames.add(parsed.name);
      anchoredCharacters.push(parsed);
    }

    cards.push({
      name,
      avatar: String(card?.avatar || ''),
      isContainer,
      description: String(card?.description ?? card?.data?.description ?? '').trim(),
      personality: String(card?.personality ?? card?.data?.personality ?? '').trim(),
      scenario: String(card?.scenario ?? card?.data?.scenario ?? '').trim(),
      firstMessage: String(card?.first_mes ?? card?.data?.first_mes ?? '').trim(),
      mesExample: String(card?.mes_example ?? card?.data?.mes_example ?? '').trim(),
      primaryWorldbook,
      extraWorlds,
      hasAnchorEntry: cardHasAnchorEntry,
      constantEntries,
    });
  }

  const playableCards = cards.filter(c => !c.isContainer && c.name);
  const persona = includePersona ? await readActiveUserPersona(ctx, books) : null;

  return {
    cards,
    playableCards,
    hasActiveCard: rawCards.length > 0,
    hasAnchorWorldbookEntry,
    anchoredCharacters,
    persona,
  };
}
