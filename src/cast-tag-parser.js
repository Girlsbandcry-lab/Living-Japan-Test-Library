// Phase 2 Step 1A: <ljworld_cast> 5th-channel parser, path resolver, per-floor snapshot tracker & native collapsible bubble formatter.
import { foldSmartKey } from './smart-name-folding.js';
import { structuredSceneFields } from './structured-scene-fields.js';
import { isContainerCardName, readActiveCastCharacters } from './cast-character-reader.js';

const RULE_BLOCK_RE = /<ljworld_cast_rule\b[^>]*>[\s\S]*?<\/ljworld_cast_rule>/giu;
const RAW_CAST_BLOCK_RE = /<ljworld_cast\b[^>]*>([\s\S]*?)<\/ljworld_cast>/giu;

const PRESENT_KEYWORDS = new Set(['在场', '同行', '在身边', '同处', '此处', '当前现场', '主场景', '同场']);
const UNKNOWN_KEYWORDS = new Set(['位置未明', '未知', '未明', '不明', '待确认', '位置待确认', '去向不明', '失联']);

const COL1_PREFIX_RE = /^(?:[-*•●]\s*|\d+[.)、]\s*)?(?:角色(?:全名|名)?|人物|姓名|name|char|character)\s*[:：]\s*/iu;
const COL2_PREFIX_RE = /^(?:地点(?:路径)?|位置|所在(?:地)?|坐标|location|place|path)\s*[:：]\s*/iu;
const COL3_PREFIX_RE = /^(?:当前(?:状态(?:与动向)?|动向)?|状态(?:与动向)?|动向|行动|status|action)\s*[:：]\s*/iu;

function stripRuleBlocks(text) {
  if (typeof text !== 'string' || !/ljworld_cast_rule/i.test(text)) return String(text ?? '');
  return text.replace(RULE_BLOCK_RE, '');
}

export function extractCastBlocks(rawText) {
  const cleaned = stripRuleBlocks(String(rawText ?? ''));
  if (!/ljworld_cast/i.test(cleaned)) return [];
  const blocks = [];
  for (const match of cleaned.matchAll(RAW_CAST_BLOCK_RE)) {
    const body = String(match[1] || '').trim();
    if (body) blocks.push(body);
  }
  return blocks;
}

export function stripTrailingPlaceRemark(rawPath) {
  let text = String(rawPath ?? '').trim();
  if (!text) return { path: '', subSpace: '', remark: '' };
  let subSpace = '';
  const subSplit = text.split(/\s*[｜|]\s*/u);
  if (subSplit.length > 1) {
    text = subSplit[0].trim();
    subSpace = subSplit.slice(1).join(' · ').trim();
  }
  let remark = '';
  const remarkMatch = /^(.+?)\s*[（(]([^（）()]{1,40})[）)]\s*$/u.exec(text);
  if (remarkMatch) {
    const base = remarkMatch[1].trim();
    const inner = remarkMatch[2].trim();
    if (base && inner && inner !== '目的地') {
      text = base;
      remark = inner;
    }
  }
  return { path: text, subSpace, remark };
}

export function isPresentPathKeyword(rawPath) {
  const cleaned = String(rawPath ?? '').trim().replace(/^[`"'「『【\[]|[`"'」』】\]]$/gu, '').trim();
  return PRESENT_KEYWORDS.has(cleaned);
}

export function isUnknownPathKeyword(rawPath) {
  const cleaned = String(rawPath ?? '').trim().replace(/^[`"'「『【\[]|[`"'」』】\]]$/gu, '').trim();
  return !cleaned || UNKNOWN_KEYWORDS.has(cleaned);
}

export const CAST_TAG_INTERNAL_NOTE = '[后台自动附记（正文勿输出）：仅记录近期角色客观位置与动向，故事内人物不可跨空间知晓非同地点角色动态]';

export function formatFloorCastTagBlock(rows = [], { includeInternalNote = true } = {}) {
  const validRows = (Array.isArray(rows) ? rows : []).filter(r => r && String(r.name || '').trim());
  if (!validRows.length) return '';
  const bodyLines = [];
  if (includeInternalNote) {
    bodyLines.push(CAST_TAG_INTERNAL_NOTE);
  }
  for (const r of validRows) {
    const name = String(r.name).trim();
    const loc = r.isPresent
      ? '在场'
      : r.isUnknown
        ? '位置未明'
        : String(r.rawPlace || r.placePath || r.rawPath || '位置未明').trim();
    const status = String(r.status || '').replace(/\r?\n+/gu, ' ').trim();
    bodyLines.push(status ? `${name} | ${loc} | ${status}` : `${name} | ${loc}`);
  }
  return `<ljworld_cast>\n${bodyLines.join('\n')}\n</ljworld_cast>`;
}

const REPLACE_CAST_TAG_RE = /\n*<ljworld_cast\b[^>]*>[\s\S]*?<\/ljworld_cast>\s*/giu;

export function upsertFloorMessageCastTag(msg, tagBlock) {
  if (!msg || typeof msg !== 'object' || !String(tagBlock || '').trim()) return false;
  const cleanBlock = String(tagBlock).trim();
  const applyToText = raw => {
    const base = String(raw ?? '').replace(REPLACE_CAST_TAG_RE, '').trimEnd();
    return base ? `${base}\n${cleanBlock}` : cleanBlock;
  };
  const nextMes = applyToText(msg.mes ?? msg.content ?? '');
  if ('mes' in msg || !('content' in msg)) msg.mes = nextMes;
  else msg.content = nextMes;

  if (Array.isArray(msg.swipes)) {
    const swIdx = Number.isInteger(msg.swipe_id) && msg.swipe_id >= 0 ? msg.swipe_id : 0;
    if (swIdx < msg.swipes.length || swIdx === 0) {
      msg.swipes[swIdx] = applyToText(msg.swipes[swIdx] ?? nextMes);
    }
  }
  if (msg.extra && typeof msg.extra === 'object' && typeof msg.extra.display_text === 'string') {
    msg.extra.display_text = applyToText(msg.extra.display_text);
  }
  return true;
}

export function parseCastLines(blockBody) {
  const text = String(blockBody ?? '').trim();
  if (!text) return [];
  const rows = [];
  const seenNames = new Set();
  for (const rawLine of text.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || /^<\/?ljworld_cast/i.test(line) || line.startsWith('```')) continue;
    // Skip internal bracketed objective note lines such as [后台自动附记（正文勿输出）：...]
    if (/^\[.*\]$/u.test(line) || /^【后台自动附记/u.test(line)) continue;
    line = line.replace(/^(?:[-*•●]\s+|\d+[.)、]\s+)/u, '').trim();
    const parts = line.split(/\s*[|｜丨]\s*/u);
    if (parts.length < 2) continue;
    const name = parts[0].replace(COL1_PREFIX_RE, '').replace(/^[`"'「『]|[`"'」』]$/gu, '').trim();
    if (!name || isContainerCardName(name)) continue;
    const rawPlace = parts[1].replace(COL2_PREFIX_RE, '').replace(/^[`"'「『]|[`"'」』]$/gu, '').trim();
    const status = parts.slice(2).join('｜').replace(COL3_PREFIX_RE, '').trim();
    const { path, subSpace, remark } = stripTrailingPlaceRemark(rawPlace);
    const dedupKey = foldSmartKey(name, { compactSpaces: true }) || name;
    if (seenNames.has(dedupKey)) {
      const idx = rows.findIndex(r => (foldSmartKey(r.name, { compactSpaces: true }) || r.name) === dedupKey);
      if (idx >= 0) rows.splice(idx, 1);
    }
    seenNames.add(dedupKey);
    rows.push({
      name,
      rawPlace,
      placePath: path,
      subSpace,
      remark,
      status,
      isPresent: isPresentPathKeyword(path),
      isUnknown: !isPresentPathKeyword(path) && isUnknownPathKeyword(path),
    });
  }
  return rows;
}

export function parseLatestCastFromText(rawText) {
  const blocks = extractCastBlocks(rawText);
  if (!blocks.length) return [];
  for (let i = blocks.length - 1; i >= 0; i--) {
    const parsed = parseCastLines(blocks[i]);
    if (parsed.length) return parsed;
  }
  return [];
}

function splitHierarchySegments(placePath) {
  return String(placePath || '')
    .split(/\s*[·・/／>＞→]\s*/u)
    .map(s => s.trim())
    .filter(Boolean);
}

function entityContextLabels(entity, catalog) {
  const labels = [];
  if (Array.isArray(entity?.adminNodes)) {
    for (const n of entity.adminNodes) {
      if (n?.name) labels.push(n.name);
      if (n?.label) labels.push(n.label);
    }
  }
  if (entity?.areaLabel) labels.push(entity.areaLabel);
  if (entity?.districtName) labels.push(entity.districtName);
  if (catalog?.get && entity?.parentId) {
    let cur = catalog.get(entity.parentId);
    const seen = new Set([entity.id]);
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      if (cur.name) labels.push(cur.name);
      cur = cur.parentId ? catalog.get(cur.parentId) : null;
    }
  }
  return labels.map(s => foldSmartKey(s, { compactSpaces: true })).filter(Boolean);
}

function scoreSearchCandidate(entity, leafKey, contextKeys, catalog) {
  const ownName = foldSmartKey(entity?.name || entity?.label || '', { compactSpaces: true });
  const aliases = Array.isArray(entity?.searchAliases)
    ? entity.searchAliases.map(a => foldSmartKey(a, { compactSpaces: true }))
    : Array.isArray(entity?.aliases)
      ? entity.aliases.map(a => foldSmartKey(a, { compactSpaces: true }))
      : [];
  let score = 0;
  if (ownName === leafKey) score += 100;
  else if (aliases.includes(leafKey)) score += 90;
  else if (ownName.endsWith(leafKey) || leafKey.endsWith(ownName)) score += 65;
  else if (ownName.includes(leafKey)) score += 45;
  else return -1;

  if (contextKeys.length) {
    const entityCtx = entityContextLabels(entity, catalog);
    const combinedOwnAndCtx = [ownName, ...aliases, ...entityCtx];
    for (const ck of contextKeys) {
      const stripped = ck.replace(/(?:都|道|府|县|市|区|町|村|一带)$/u, '');
      if (combinedOwnAndCtx.some(ec => ec.includes(ck) || (stripped.length >= 2 && ec.includes(stripped)))) {
        score += 25;
      }
    }
  }
  if (!entity?.isAdministrative && entity?.type !== '行政区') score += 8;
  return score;
}

// Resolves a single <ljworld_cast> placePath to a concrete place entity, supporting:
// 1) 在场 / 同行 / 在身边 -> binds to mainScenePlace
// 2) 位置未明 -> unknown state
// 3) Smart folding & right-to-left · fallback to parent small living area or station
export async function resolveCastPlacePath(rawPlacePath, {
  mainScenePlace = null,
  catalog = null,
  prepareRequest = null,
  engine = null,
  settings = null,
} = {}) {
  const { path, subSpace, remark } = stripTrailingPlaceRemark(rawPlacePath);
  if (isPresentPathKeyword(path)) {
    return {
      isPresent: true,
      isUnknown: !mainScenePlace,
      placeEntity: mainScenePlace || null,
      shortLabel: mainScenePlace?.name || mainScenePlace?.label || '当前现场',
      areaLabel: extractAreaShortLabel(mainScenePlace, catalog),
      rawPath: rawPlacePath,
      subSpace,
      remark,
      matchedLevel: mainScenePlace ? 'present' : 'unknown',
    };
  }
  if (isUnknownPathKeyword(path)) {
    return {
      isPresent: false,
      isUnknown: true,
      placeEntity: null,
      shortLabel: '位置未明',
      areaLabel: '',
      rawPath: rawPlacePath,
      subSpace,
      remark,
      matchedLevel: 'unknown',
    };
  }

  const segments = splitHierarchySegments(path);
  const leafDisplay = segments.at(-1) || path;

  // Step 1: Try right-to-left prefix paths via prepareRequest (exact engine + Overture + reserve + board folder resolution)
  if (typeof prepareRequest === 'function' && engine) {
    for (let len = segments.length; len >= 1; len--) {
      const prefixSegments = segments.slice(0, len);
      // Do not stop at bare prefecture/municipality top box if we only have 1-2 admin-looking tokens unless it has a non-admin place
      const candidateText = `<time_loc>\nLocation：${prefixSegments.join('·')}\n</time_loc>`;
      try {
        const res = await prepareRequest([{ is_user: false, mes: candidateText }], settings || engine.normalizeSettings({}), {
          engine,
          requestType: 'preview',
          matchOnly: true,
        });
        const hitId = res?.directPlaceIds?.[0];
        let entity = hitId ? (res.focusPlace?.id === hitId ? res.focusPlace : (await catalog?.resolve?.(hitId) || catalog?.get?.(hitId))) : null;
        if (entity && (!entity.isAdministrative && entity.type !== '行政区')) {
          const isFallback = len < segments.length;
          const sameAsMain = Boolean(mainScenePlace?.id && entity.id === mainScenePlace.id);
          return {
            isPresent: sameAsMain,
            isUnknown: false,
            placeEntity: entity,
            shortLabel: isFallback ? leafDisplay : (entity.name || entity.label || leafDisplay),
            anchorLabel: entity.name || entity.label || '',
            areaLabel: isFallback ? (entity.name || '') : extractAreaShortLabel(entity, catalog, segments),
            rawPath: rawPlacePath,
            subSpace,
            remark,
            matchedLevel: isFallback ? 'fallback_parent' : 'exact',
          };
        }
      } catch {}
    }
  }

  // Step 2: Right-to-left smart-folded catalog.search fallback (covers unloaded sub-areas, station suffixes,一带 stripped stems)
  if (catalog?.search) {
    for (let idx = segments.length - 1; idx >= 0; idx--) {
      const rawSeg = segments[idx];
      const queries = [rawSeg];
      const strippedBelt = rawSeg.replace(/(?:一带|周边|附近)$/u, '').trim();
      if (strippedBelt && strippedBelt !== rawSeg && strippedBelt.length >= 2) queries.push(strippedBelt);
      if (idx > 0) queries.unshift(`${segments[idx - 1]} ${rawSeg}`);

      const contextKeys = segments.slice(0, idx).map(s => foldSmartKey(s, { compactSpaces: true })).filter(Boolean);
      let bestEntity = null;
      let bestScore = -1;

      for (const q of queries) {
        let found = [];
        try { found = await catalog.search(q, { limit: 12, exactFirst: true }); } catch { found = []; }
        const leafKey = foldSmartKey(rawSeg, { compactSpaces: true });
        const strippedKey = foldSmartKey(strippedBelt || rawSeg, { compactSpaces: true });
        for (const item of found || []) {
          if (!item || item.isAdministrative || item.type === '行政区') continue;
          const sc = Math.max(
            scoreSearchCandidate(item, leafKey, contextKeys, catalog),
            strippedKey !== leafKey ? scoreSearchCandidate(item, strippedKey, contextKeys, catalog) - 5 : -1
          );
          if (sc > bestScore) {
            bestScore = sc;
            bestEntity = item;
          }
        }
        if (bestScore >= 100) break;
      }

      if (bestEntity && bestScore >= 45) {
        const resolved = (await catalog.resolve?.(bestEntity.id)) || bestEntity;
        const isFallback = idx < segments.length - 1;
        const sameAsMain = Boolean(mainScenePlace?.id && resolved.id === mainScenePlace.id);
        return {
          isPresent: sameAsMain,
          isUnknown: false,
          placeEntity: resolved,
          shortLabel: isFallback ? leafDisplay : (resolved.name || resolved.label || leafDisplay),
          anchorLabel: resolved.name || resolved.label || '',
          areaLabel: isFallback ? (resolved.name || '') : extractAreaShortLabel(resolved, catalog, segments),
          rawPath: rawPlacePath,
          subSpace,
          remark,
          matchedLevel: isFallback ? 'fallback_parent' : 'exact',
        };
      }
    }
  }

  return {
    isPresent: false,
    isUnknown: true,
    placeEntity: null,
    shortLabel: leafDisplay || '位置待确认',
    areaLabel: segments.length > 1 ? segments[segments.length - 2] : '',
    rawPath: rawPlacePath,
    subSpace,
    remark,
    matchedLevel: 'unmatched',
  };
}

export function extractAreaShortLabel(entity, catalog, fallbackSegments = []) {
  if (!entity) return fallbackSegments.length > 1 ? fallbackSegments[fallbackSegments.length - 2] : '';
  const ownName = String(entity.name || entity.label || '').trim();
  const candidates = [];
  if (catalog?.get && entity.parentId) {
    const parent = catalog.get(entity.parentId);
    if (parent?.name && !parent.isNavigation) candidates.push(parent.name.trim());
  }
  if (Array.isArray(entity.adminNodes) && entity.adminNodes.length) {
    for (let i = entity.adminNodes.length - 1; i >= 0; i--) {
      const n = String(entity.adminNodes[i]?.name || entity.adminNodes[i]?.label || '').trim();
      if (n && n !== '日本') candidates.push(n);
    }
  }
  if (fallbackSegments.length > 1) {
    const prev = String(fallbackSegments[fallbackSegments.length - 2] || '').trim();
    if (prev) candidates.push(prev);
  }
  const nonRedundant = candidates.find(c => c && c !== ownName && !ownName.startsWith(c));
  if (nonRedundant) return nonRedundant;
  return candidates.find(c => c && c !== ownName) || '';
}

export function formatClockLabelFromState(timeState) {
  const ep = timeState?.clockEndpoint;
  if (ep && Number.isFinite(ep.hour) && Number.isFinite(ep.minute)) {
    return `${String(ep.hour).padStart(2, '0')}:${String(ep.minute).padStart(2, '0')}`;
  }
  const raw = String(timeState?.timeRange?.endpointRaw || timeState?.timeRange?.raw || '').trim();
  return raw || '';
}

const DAYPART_WORD_RE = /(清晨|早晨|早上|上午|正午|中午|午后|下午|傍晚|黄昏|入夜|夜晚|晚上|深夜|午夜|凌晨)/u;
const WEATHER_TYPE_FALLBACK = {
  clear: '晴',
  post_typhoon: '台风过境后放晴',
  cloudy: '多云',
  light_rain: '小雨',
  steady_rain: '雨',
  heavy_rain: '大雨',
  rainstorm: '暴雨',
  rain: '雨',
  light_snow: '小雪',
  heavy_snow: '大雪',
  snow_cover: '积雪',
  snow: '雪',
  strong_wind: '强风',
  typhoon_approach: '台风临近',
  typhoon: '台风',
};

export function formatTimeWeatherMetaFromState(timeState, dayEntries = []) {
  let dateLabel = '';
  const d = timeState?.date;
  if (d && Number.isInteger(d.month) && Number.isInteger(d.day)) {
    dateLabel = `${String(d.month).padStart(2, '0')}/${String(d.day).padStart(2, '0')}`;
  } else if (d && Number.isInteger(d.month)) {
    const part = d.monthPart === 0 ? '上旬' : d.monthPart === 1 ? '中旬' : d.monthPart === 2 ? '下旬' : '';
    dateLabel = `${d.month}月${part}`;
  }

  let weekdayLabel = String(timeState?.weekday?.label || '').trim();
  if (weekdayLabel) {
    weekdayLabel = weekdayLabel.replace(/^星期/u, '周').replace(/^礼拜/u, '周');
    if (weekdayLabel === '周天') weekdayLabel = '周日';
  }

  let clockLabel = formatClockLabelFromState(timeState);
  if (!clockLabel && Array.isArray(dayEntries)) {
    for (const entry of dayEntries) {
      const m = DAYPART_WORD_RE.exec(String(entry?.text || ''));
      if (m) {
        clockLabel = m[1];
        break;
      }
    }
  }

  let weatherLabel = String(timeState?.weather?.trigger || '').trim();
  if (!weatherLabel && timeState?.weather?.type) {
    weatherLabel = WEATHER_TYPE_FALLBACK[timeState.weather.type] || '';
  }
  if (weatherLabel.length > 8) weatherLabel = weatherLabel.slice(0, 8);

  const dateWeekPart = [dateLabel, weekdayLabel].filter(Boolean).join(' ');
  const timeWeatherSummary = [dateWeekPart, clockLabel, weatherLabel].filter(Boolean).join(' · ');

  return {
    dateLabel,
    weekdayLabel,
    clockLabel,
    weatherLabel,
    timeWeatherSummary,
  };
}

function clampStageDisplay(text, maxChars = 16) {
  const chars = Array.from(String(text || '').trim());
  if (chars.length <= maxChars) return chars.join('');
  return chars.slice(0, maxChars - 1).join('') + '…';
}

// Resolves the confirmed main scene location, full date/weekday/clock/weather meta & recent places up to the current chat floor.
export async function resolveCurrentMainScene({ chat = [], engine, settings, catalog, prepareRequest } = {}) {
  if (!engine) {
    return {
      place: null,
      clockLabel: '',
      dateLabel: '',
      weekdayLabel: '',
      weatherLabel: '',
      timeWeatherSummary: '',
      areaLabel: '',
      locationLabel: '未定起点',
      fullStageLabel: '',
      hasMainStage: false,
      recentPlaces: [],
    };
  }
  const normSettings = settings || engine.normalizeSettings({});
  let timeMeta = {
    dateLabel: '',
    weekdayLabel: '',
    clockLabel: '',
    weatherLabel: '',
    timeWeatherSummary: '',
  };
  try {
    const tnEntries = engine.collectChannelEntries(chat, 'TN', normSettings.historyDepth, 'preview', normSettings)
      .map(entry => ({ ...entry, text: engine.maskTrafficDurationForTimeChannel ? engine.maskTrafficDurationForTimeChannel(entry.text) : entry.text }));
    if (tnEntries.length) {
      const resolved = engine.resolveTimeStateDetailed(tnEntries);
      timeMeta = formatTimeWeatherMetaFromState(resolved?.state, resolved?.dayEntries || tnEntries);
    }
  } catch {}

  let place = null;
  let fallbackTextLabel = '';
  let fallbackSegments = [];
  const rawRecentPaths = [];
  for (let i = chat.length - 1; i >= 0; i--) {
    const msg = engine.normalizeMessage?.(chat[i]);
    if (!msg || msg.hidden || msg.role !== 'assistant') continue;
    const fields = structuredSceneFields(stripRuleBlocks(msg.text).replace(RAW_CAST_BLOCK_RE, ''));
    const locField = fields.findLast(f => f.kind === 'destination' || f.kind === 'location');
    if (locField?.value) {
      const left = locField.value.split(/\s*[｜|]\s*/u)[0].trim();
      const segs = splitHierarchySegments(left);
      if (!fallbackTextLabel) {
        fallbackTextLabel = segs.at(-1) || left;
        fallbackSegments = segs;
      }
      if (left && rawRecentPaths.length < 5 && !rawRecentPaths.includes(left)) {
        rawRecentPaths.push(left);
      }
    }
  }

  if (typeof prepareRequest === 'function' && chat.length) {
    try {
      const strippedChat = chat.map(m => {
        if (!m || typeof m !== 'object') return m;
        const rawMes = m.mes ?? m.content;
        if (typeof rawMes !== 'string' || !/ljworld_cast/i.test(rawMes)) return m;
        const cleanedMes = stripRuleBlocks(rawMes).replace(RAW_CAST_BLOCK_RE, '');
        return m.mes !== undefined ? { ...m, mes: cleanedMes } : { ...m, content: cleanedMes };
      });
      const matched = await prepareRequest(strippedChat, normSettings, { engine, requestType: 'preview', matchOnly: true });
      const pid = matched?.directPlaceIds?.[0];
      if (pid) {
        place = (matched.focusPlace?.id === pid ? matched.focusPlace : null)
          || (await catalog?.resolve?.(pid))
          || catalog?.get?.(pid)
          || null;
      }
    } catch {}
  }

  const recentPlaces = [];
  const seenRecentIds = new Set();
  for (const rawLoc of rawRecentPaths) {
    if (recentPlaces.length >= 4) break;
    try {
      const res = await resolveCastPlacePath(rawLoc, { mainScenePlace: null, catalog, engine, settings: normSettings });
      if (res?.placeEntity?.id && !seenRecentIds.has(res.placeEntity.id)) {
        seenRecentIds.add(res.placeEntity.id);
        recentPlaces.push({
          id: res.placeEntity.id,
          name: res.placeEntity.name || res.placeEntity.label || res.shortLabel,
          areaLabel: res.areaLabel || extractAreaShortLabel(res.placeEntity, catalog),
          entity: res.placeEntity,
        });
      }
    } catch {}
  }

  const hasMainStage = Boolean(place || fallbackTextLabel);
  const locationLabel = place?.name || place?.label || fallbackTextLabel || '未定起点';
  const areaLabel = hasMainStage ? extractAreaShortLabel(place, catalog, fallbackSegments) : '';
  const rawFullStage = !hasMainStage
    ? ''
    : (areaLabel && !locationLabel.startsWith(areaLabel) ? `${areaLabel} · ${locationLabel}` : locationLabel);
  const fullStageLabel = clampStageDisplay(rawFullStage, 16);

  return {
    place,
    clockLabel: timeMeta.clockLabel,
    dateLabel: timeMeta.dateLabel,
    weekdayLabel: timeMeta.weekdayLabel,
    weatherLabel: timeMeta.weatherLabel,
    timeWeatherSummary: timeMeta.timeWeatherSummary,
    areaLabel,
    locationLabel,
    fullStageLabel,
    hasMainStage,
    recentPlaces,
  };
}

const SUB_CAST_SNAPSHOT_STORAGE_ID = 'living_japan_sub_cast_snapshots_v1';

export function computeAssistantFloorSignature(rawMsg) {
  if (!rawMsg || typeof rawMsg !== 'object') return '';
  const text = String(rawMsg.mes ?? rawMsg.content ?? '').trim();
  if (!text) return '';
  const swipePart = Number.isInteger(rawMsg.swipe_id) ? `sw${rawMsg.swipe_id}:` : '';
  return `${swipePart}${text.length}:${text.slice(0, 96)}:${text.slice(-96)}`;
}

function readPersistedSubCastSnapshots() {
  try {
    const raw = globalThis.window?.localStorage?.getItem?.(SUB_CAST_SNAPSHOT_STORAGE_ID);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writePersistedSubCastSnapshots(subApiSnapshots) {
  try {
    const store = globalThis.window?.localStorage;
    if (!store?.setItem) return;
    const payload = {};
    const chatEntries = [...subApiSnapshots.entries()].slice(-12);
    for (const [chatId, floorMap] of chatEntries) {
      const floorsObj = {};
      const floorEntries = [...floorMap.entries()].sort((a, b) => a[0] - b[0]).slice(-24);
      for (const [floorIdx, sigMap] of floorEntries) {
        const sigsObj = {};
        for (const [sig, rec] of [...sigMap.entries()].slice(-3)) {
          sigsObj[sig] = { rows: rec.rows, updatedAt: rec.updatedAt || 0 };
        }
        if (Object.keys(sigsObj).length) floorsObj[String(floorIdx)] = sigsObj;
      }
      if (Object.keys(floorsObj).length) payload[chatId] = floorsObj;
    }
    store.setItem(SUB_CAST_SNAPSHOT_STORAGE_ID, JSON.stringify(payload));
  } catch {
    // Headless or storage quota — keep in-memory snapshots
  }
}

const CAST_OVERRIDES_STORAGE_ID = 'living_japan_cast_overrides_v1';

function readPersistedCastOverrides() {
  try {
    const store = globalThis.window?.localStorage || globalThis.localStorage;
    const raw = store?.getItem?.(CAST_OVERRIDES_STORAGE_ID);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writePersistedCastOverrides(chatOverrides) {
  try {
    const store = globalThis.window?.localStorage || globalThis.localStorage;
    if (!store?.setItem) return;
    const payload = {};
    for (const [chatId, ov] of [...chatOverrides.entries()].slice(-16)) {
      const hidden = [...(ov.hiddenKeys || [])].filter(Boolean);
      const clearedFloor = Number.isInteger(ov.clearedThroughFloor) ? ov.clearedThroughFloor : -1;
      const suppressFb = Boolean(ov.suppressFallback);
      if (hidden.length || clearedFloor >= 0 || suppressFb) {
        payload[chatId] = { hiddenKeys: hidden, clearedThroughFloor: clearedFloor, suppressFallback: suppressFb };
      }
    }
    store.setItem(CAST_OVERRIDES_STORAGE_ID, JSON.stringify(payload));
  } catch {
    // Headless or storage quota — keep in-memory state
  }
}

// Per-floor snapshot & rollback manager for <ljworld_cast> + Sub-API background cast snapshots + local character fallback + manual add/remove/rebind.
export function createCastFloorTracker({ getContext, getCatalog, getEngine, getStore, getSettings, getPrepareRequest, persistSubSnapshots = true, onChange = () => {} }) {
  const floorCache = new Map();
  // Sub-API per-floor snapshots keyed by chatId -> Map<floorIndex, Map<floorSig, { rows, updatedAt }>>
  const subApiSnapshots = new Map();
  if (persistSubSnapshots) {
    const saved = readPersistedSubCastSnapshots();
    if (saved) {
      for (const [chatId, floorsObj] of Object.entries(saved)) {
        if (!floorsObj || typeof floorsObj !== 'object') continue;
        const floorMap = new Map();
        for (const [fKey, sigsObj] of Object.entries(floorsObj)) {
          const fIdx = Number(fKey);
          if (!Number.isInteger(fIdx) || fIdx < 0 || !sigsObj || typeof sigsObj !== 'object') continue;
          const sigMap = new Map();
          for (const [sig, rec] of Object.entries(sigsObj)) {
            if (Array.isArray(rec?.rows) && rec.rows.length) {
              sigMap.set(sig, { rows: rec.rows, updatedAt: Number(rec.updatedAt) || 0 });
            }
          }
          if (sigMap.size) floorMap.set(fIdx, sigMap);
        }
        if (floorMap.size) subApiSnapshots.set(chatId, floorMap);
      }
    }
  }
  // Manual overrides keyed by chatId -> { added: [{ id, name }], hiddenKeys: Set, clearedThroughFloor: number, placeOverrides: Map<charKey, { floorIndex, floorSig, placeId, customLabel, isPresent }> }
  const chatOverrides = new Map();
  if (persistSubSnapshots) {
    const savedOv = readPersistedCastOverrides();
    if (savedOv) {
      for (const [chatId, rec] of Object.entries(savedOv)) {
        if (!rec || typeof rec !== 'object') continue;
        chatOverrides.set(chatId, {
          added: [],
          hiddenKeys: new Set(Array.isArray(rec.hiddenKeys) ? rec.hiddenKeys.filter(Boolean) : []),
          clearedThroughFloor: Number.isInteger(rec.clearedThroughFloor) ? rec.clearedThroughFloor : -1,
          suppressFallback: Boolean(rec.suppressFallback),
          placeOverrides: new Map(),
        });
      }
    }
  }
  let latestState = {
    chatId: '',
    floorIndex: -1,
    clockLabel: '',
    dateLabel: '',
    weekdayLabel: '',
    weatherLabel: '',
    timeWeatherSummary: '',
    mainPlace: null,
    mainAreaLabel: '',
    mainLocationLabel: '未定起点',
    fullStageLabel: '',
    hasMainStage: false,
    recentPlaces: [],
    characters: [],
    anchoredCharacters: [],
    hasActiveCard: false,
    hasAnchorWorldbookEntry: false,
    sourceKind: 'empty',
  };
  let refreshSerial = 0;

  function currentChatKey(ctx) {
    return String(ctx?.chatId || ctx?.getCurrentChatId?.() || ctx?.groupId || ctx?.characterId || 'default');
  }

  function overridesFor(chatKey) {
    if (!chatOverrides.has(chatKey)) {
      chatOverrides.set(chatKey, {
        added: [],
        hiddenKeys: new Set(),
        clearedThroughFloor: -1,
        suppressFallback: false,
        placeOverrides: new Map(),
      });
    }
    return chatOverrides.get(chatKey);
  }

  function subSnapshotsFor(chatKey) {
    if (!subApiSnapshots.has(chatKey)) {
      subApiSnapshots.set(chatKey, new Map());
    }
    return subApiSnapshots.get(chatKey);
  }

  function pruneRolledBackOverrides(chatKey, ov, chat) {
    if (Number.isInteger(ov.clearedThroughFloor) && ov.clearedThroughFloor >= chat.length) {
      ov.clearedThroughFloor = chat.length - 1;
      if (persistSubSnapshots) writePersistedCastOverrides(chatOverrides);
    }
    for (const [charKey, rec] of ov.placeOverrides.entries()) {
      if (rec.floorIndex >= chat.length) {
        ov.placeOverrides.delete(charKey);
        continue;
      }
      if (rec.floorIndex >= 0) {
        const currentSig = computeAssistantFloorSignature(chat[rec.floorIndex]) ||
          String(chat[rec.floorIndex]?.mes ?? chat[rec.floorIndex]?.content ?? '').slice(0, 120);
        if (rec.floorSig && currentSig !== rec.floorSig) {
          ov.placeOverrides.delete(charKey);
        }
      }
    }
    const floorMap = subApiSnapshots.get(chatKey);
    if (floorMap?.size) {
      let pruned = false;
      for (const floorIdx of [...floorMap.keys()]) {
        if (floorIdx >= chat.length) {
          floorMap.delete(floorIdx);
          pruned = true;
        }
      }
      if (pruned && persistSubSnapshots) writePersistedSubCastSnapshots(subApiSnapshots);
    }
  }

  function lookupAssistantFloorRows(chatKey, floorIndex, rawMsg) {
    if (!rawMsg || rawMsg.is_user === true || rawMsg.role === 'user' || rawMsg.is_system) return null;
    const mesText = String(rawMsg.mes ?? rawMsg.content ?? '');
    if (/ljworld_cast/i.test(mesText)) {
      // LJ-R58-CAST-FLOOR: an equal-length swipe can change the cast while keeping the entire tail.
      let rows = floorCache.get(mesText);
      if (!rows) {
        rows = parseLatestCastFromText(mesText);
        if (floorCache.size > 80) floorCache.clear();
        floorCache.set(mesText, rows);
      }
      if (rows.length) {
        return { rows, sourceKind: mesText.includes('后台自动附记') ? 'sub_api' : 'cast_tag' };
      }
    }
    const floorMap = subApiSnapshots.get(chatKey);
    const sigMap = floorMap?.get(floorIndex);
    if (sigMap?.size) {
      const sig = computeAssistantFloorSignature(rawMsg);
      const snap = sig ? sigMap.get(sig) : null;
      if (snap?.rows?.length) {
        return { rows: snap.rows, sourceKind: 'sub_api' };
      }
    }
    return null;
  }

  async function refresh() {
    const serial = ++refreshSerial;
    const ctx = getContext?.() || {};
    const engine = getEngine?.();
    const catalog = getCatalog?.();
    const store = getStore?.();
    const prepareRequest = getPrepareRequest?.();
    const chat = Array.isArray(ctx.chat) ? ctx.chat : [];
    const settings = getSettings?.() ?? (engine ? engine.normalizeSettings(store?.read?.()?.livingJapanSettings) : {});
    const chatKey = currentChatKey(ctx);
    const ov = overridesFor(chatKey);
    pruneRolledBackOverrides(chatKey, ov, chat);

    const userInStory = settings.castNarrativeIdentity === 'user_in_story';
    const [mainScene, cardInfo] = await Promise.all([
      resolveCurrentMainScene({ chat, engine, settings, catalog, prepareRequest }),
      readActiveCastCharacters(ctx, { includeWorldbooks: true, includePersona: userInStory }).catch(() => ({
        playableCards: [],
        anchoredCharacters: [],
        hasAnchorWorldbookEntry: false,
      })),
    ]);
    if (serial !== refreshSerial) return latestState;
    if (!userInStory && Array.isArray(cardInfo.anchoredCharacters)) {
      cardInfo.anchoredCharacters = cardInfo.anchoredCharacters.filter(ac => !ac?.isPlayerPersona);
    }

    // Scan backwards for the newest assistant floor carrying either inline <ljworld_cast> or a floor-bound Sub-API snapshot
    let castFloorIndex = -1;
    let parsedRows = [];
    let sourceKind = 'cast_tag';
    for (let i = chat.length - 1; i >= 0; i--) {
      if (Number.isInteger(ov.clearedThroughFloor) && ov.clearedThroughFloor >= 0 && i <= ov.clearedThroughFloor) {
        break;
      }
      const found = lookupAssistantFloorRows(chatKey, i, chat[i]);
      if (found?.rows?.length) {
        castFloorIndex = i;
        parsedRows = found.rows;
        sourceKind = found.sourceKind;
        break;
      }
    }

    let workingRows = parsedRows.slice();

    // Canonicalize character nicknames/aliases back to standard full name using anchoredCharacters
    if (workingRows.length && Array.isArray(cardInfo.anchoredCharacters) && cardInfo.anchoredCharacters.length) {
      const aliasToCanonical = new Map();
      for (const ac of cardInfo.anchoredCharacters) {
        const canon = String(ac?.name || '').trim();
        if (!canon) continue;
        const cKey = foldSmartKey(canon, { compactSpaces: true }) || canon;
        aliasToCanonical.set(cKey, canon);
        for (const al of Array.isArray(ac.aliases) ? ac.aliases : []) {
          const aKey = foldSmartKey(String(al || '').trim(), { compactSpaces: true });
          if (aKey && !aliasToCanonical.has(aKey)) aliasToCanonical.set(aKey, canon);
        }
      }
      const mergedByCanon = [];
      const seenCanon = new Map();
      for (const row of workingRows) {
        const rKey = foldSmartKey(row.name, { compactSpaces: true }) || row.name;
        const canonName = aliasToCanonical.get(rKey) || row.name;
        const canonKey = foldSmartKey(canonName, { compactSpaces: true }) || canonName;
        const normalizedRow = canonName !== row.name ? { ...row, name: canonName } : row;
        if (seenCanon.has(canonKey)) {
          mergedByCanon[seenCanon.get(canonKey)] = normalizedRow;
        } else {
          seenCanon.set(canonKey, mergedByCanon.length);
          mergedByCanon.push(normalizedRow);
        }
      }
      workingRows = mergedByCanon;
    }

    // Local fallback when no <ljworld_cast> tag has appeared yet in this chat (skipped when user explicitly cleared current roster!)
    const hasActiveClear = Boolean(ov.suppressFallback) || (Number.isInteger(ov.clearedThroughFloor) && ov.clearedThroughFloor >= 0);
    if (!workingRows.length && !hasActiveClear) {
      sourceKind = 'local_fallback';
      if (cardInfo.anchoredCharacters?.length) {
        workingRows = cardInfo.anchoredCharacters.map((ac, idx) => ({
          name: ac.name,
          rawPlace: idx === 0 && mainScene.place ? '在场' : (ac.home?.path || ac.hangouts?.[0]?.path || '位置待确认'),
          placePath: idx === 0 && mainScene.place ? '在场' : (ac.home?.path || ac.hangouts?.[0]?.path || '位置待确认'),
          subSpace: '',
          remark: ac.home?.note || '',
          status: '',
          isPresent: Boolean(idx === 0 && mainScene.place),
          isUnknown: !(idx === 0 && mainScene.place) && !ac.home?.path && !ac.hangouts?.[0]?.path,
        }));
      } else if (cardInfo.playableCards?.length) {
        workingRows = cardInfo.playableCards.map(c => ({
          name: c.name,
          rawPlace: mainScene.place ? '在场' : '位置待确认',
          placePath: mainScene.place ? '在场' : '位置待确认',
          subSpace: '',
          remark: '',
          status: '',
          isPresent: Boolean(mainScene.place),
          isUnknown: !mainScene.place,
        }));
      }
    }

    // Merge user-manually-added characters
    for (const added of ov.added) {
      const key = foldSmartKey(added.name, { compactSpaces: true }) || added.name;
      if (!workingRows.some(r => (foldSmartKey(r.name, { compactSpaces: true }) || r.name) === key)) {
        workingRows.push({
          name: added.name,
          rawPlace: '位置待确认',
          placePath: '位置待确认',
          subSpace: '',
          remark: '',
          status: '',
          isPresent: false,
          isUnknown: true,
          isManual: true,
        });
      }
    }

    // Filter out hidden characters
    workingRows = workingRows.filter(row => {
      const key = foldSmartKey(row.name, { compactSpaces: true }) || row.name;
      return !ov.hiddenKeys.has(key);
    });

    // Resolve each character's place (applying manual floor rebind override only while no newer <ljworld_cast> floor has superseded it)
    const resolvedCharacters = [];
    const floorPlaces = new Map();
    function resolveFloorPlace(path) {
      if (!floorPlaces.has(path)) {
        floorPlaces.set(path, resolveCastPlacePath(path, { mainScenePlace: mainScene.place, catalog, prepareRequest, engine, settings }));
      }
      return floorPlaces.get(path);
    }
    for (const row of workingRows) {
      const charKey = foldSmartKey(row.name, { compactSpaces: true }) || row.name;
      const manualBind = ov.placeOverrides.get(charKey);
      const useManualBind = Boolean(manualBind && !((sourceKind === 'cast_tag' || sourceKind === 'sub_api') && castFloorIndex > manualBind.floorIndex));
      let resolved;
      if (useManualBind) {
        if (manualBind.isPresent && mainScene.place) {
          resolved = {
            isPresent: true,
            isUnknown: false,
            placeEntity: mainScene.place,
            shortLabel: mainScene.place.name || mainScene.place.label || '当前现场',
            areaLabel: extractAreaShortLabel(mainScene.place, catalog),
            rawPath: '在场',
            subSpace: '',
            remark: '',
            matchedLevel: 'manual_present',
          };
        } else if (manualBind.placeId) {
          const entity = (await catalog?.resolve?.(manualBind.placeId)) || catalog?.get?.(manualBind.placeId) || manualBind.entitySnapshot || null;
          const sameAsMain = Boolean(mainScene.place?.id && entity?.id === mainScene.place.id);
          resolved = {
            isPresent: sameAsMain,
            isUnknown: !entity,
            placeEntity: entity,
            shortLabel: entity?.name || entity?.label || manualBind.customLabel || '位置待确认',
            areaLabel: extractAreaShortLabel(entity, catalog),
            rawPath: entity?.name || manualBind.customLabel || '',
            subSpace: '',
            remark: '',
            matchedLevel: 'manual_place',
          };
        } else if (manualBind.placePath) {
          resolved = await resolveFloorPlace(manualBind.placePath);
        }
      }
      if (!resolved) {
        resolved = await resolveFloorPlace(row.rawPlace || row.placePath);
      }
      if (serial !== refreshSerial) return latestState;
      resolvedCharacters.push({
        id: charKey,
        name: row.name,
        status: row.status || '',
        subSpace: resolved.subSpace || row.subSpace || '',
        remark: resolved.remark || row.remark || '',
        isManual: Boolean(row.isManual || ov.added.some(a => (foldSmartKey(a.name, { compactSpaces: true }) || a.name) === charKey)),
        isPresent: Boolean(resolved.isPresent),
        isUnknown: Boolean(resolved.isUnknown),
        placeEntity: resolved.placeEntity || null,
        shortLabel: resolved.shortLabel || '位置待确认',
        areaLabel: resolved.areaLabel || '',
        rawPath: resolved.rawPath || row.rawPlace || '',
        matchedLevel: resolved.matchedLevel,
      });
    }

    latestState = {
      chatId: chatKey,
      floorIndex: castFloorIndex >= 0 ? castFloorIndex : chat.length - 1,
      clockLabel: mainScene.clockLabel,
      dateLabel: mainScene.dateLabel || '',
      weekdayLabel: mainScene.weekdayLabel || '',
      weatherLabel: mainScene.weatherLabel || '',
      timeWeatherSummary: mainScene.timeWeatherSummary || '',
      mainPlace: mainScene.place,
      mainAreaLabel: mainScene.areaLabel || '',
      mainLocationLabel: mainScene.locationLabel,
      fullStageLabel: mainScene.fullStageLabel || '',
      hasMainStage: Boolean(mainScene.hasMainStage),
      recentPlaces: mainScene.recentPlaces || [],
      characters: resolvedCharacters,
      hiddenCount: ov.hiddenKeys.size,
      hasClearedHistory: Boolean(ov.suppressFallback) || (Number.isInteger(ov.clearedThroughFloor) && ov.clearedThroughFloor >= 0),
      anchoredCharacters: cardInfo.anchoredCharacters || [],
      hasActiveCard: Boolean(cardInfo.hasActiveCard),
      hasAnchorWorldbookEntry: Boolean(cardInfo.hasAnchorWorldbookEntry),
      sourceKind: resolvedCharacters.length ? sourceKind : 'empty',
    };
    onChange(latestState);
    return latestState;
  }

  function currentFloorAnchor() {
    const ctx = getContext?.() || {};
    const chat = Array.isArray(ctx.chat) ? ctx.chat : [];
    const idx = chat.length - 1;
    const floorSig = idx >= 0
      ? (computeAssistantFloorSignature(chat[idx]) || String(chat[idx]?.mes ?? chat[idx]?.content ?? '').slice(0, 120))
      : '';
    return { floorIndex: idx, floorSig };
  }

  async function addManualCharacter(rawName) {
    const name = String(rawName || '').trim();
    if (!name || isContainerCardName(name)) return latestState;
    const ctx = getContext?.() || {};
    const ov = overridesFor(currentChatKey(ctx));
    const key = foldSmartKey(name, { compactSpaces: true }) || name;
    ov.hiddenKeys.delete(key);
    if (!ov.added.some(a => (foldSmartKey(a.name, { compactSpaces: true }) || a.name) === key)) {
      ov.added.push({ id: key, name });
    }
    if (persistSubSnapshots) writePersistedCastOverrides(chatOverrides);
    return refresh();
  }

  async function removeCharacter(charNameOrId) {
    const key = foldSmartKey(charNameOrId, { compactSpaces: true }) || String(charNameOrId || '').trim();
    if (!key) return latestState;
    const ctx = getContext?.() || {};
    const ov = overridesFor(currentChatKey(ctx));
    ov.added = ov.added.filter(a => (foldSmartKey(a.name, { compactSpaces: true }) || a.name) !== key);
    ov.placeOverrides.delete(key);
    ov.hiddenKeys.add(key);
    if (persistSubSnapshots) writePersistedCastOverrides(chatOverrides);
    return refresh();
  }

  async function clearTrackedCharacters() {
    const ctx = getContext?.() || {};
    const chatKey = currentChatKey(ctx);
    const chat = Array.isArray(ctx.chat) ? ctx.chat : [];
    const ov = overridesFor(chatKey);
    ov.added = [];
    ov.placeOverrides.clear();
    // Preserve existing ov.hiddenKeys and mark all floors through current tip as cleared
    // (use 0 even on an empty chat so local_fallback stays suppressed until a new floor arrives or user restores)
    ov.clearedThroughFloor = chat.length - 1;
    ov.suppressFallback = true;
    clearSubApiSnapshots(chatKey);
    if (persistSubSnapshots) writePersistedCastOverrides(chatOverrides);
    return refresh();
  }

  async function restoreHiddenCharacters() {
    const ctx = getContext?.() || {};
    const ov = overridesFor(currentChatKey(ctx));
    ov.hiddenKeys.clear();
    ov.clearedThroughFloor = -1;
    ov.suppressFallback = false;
    if (persistSubSnapshots) writePersistedCastOverrides(chatOverrides);
    return refresh();
  }

  async function bindCharacterPlace(charNameOrId, { isPresent = false, placeEntity = null, placePath = '' } = {}) {
    const key = foldSmartKey(charNameOrId, { compactSpaces: true }) || String(charNameOrId || '').trim();
    if (!key) return latestState;
    const ctx = getContext?.() || {};
    const ov = overridesFor(currentChatKey(ctx));
    const anchor = currentFloorAnchor();
    if (isPresent) {
      ov.placeOverrides.set(key, { ...anchor, isPresent: true, placeId: latestState.mainPlace?.id || '' });
    } else if (placeEntity?.id) {
      ov.placeOverrides.set(key, {
        ...anchor,
        isPresent: false,
        placeId: placeEntity.id,
        customLabel: placeEntity.name || placeEntity.label || '',
        entitySnapshot: placeEntity,
      });
    } else if (String(placePath || '').trim()) {
      ov.placeOverrides.set(key, {
        ...anchor,
        isPresent: false,
        placeId: '',
        placePath: String(placePath).trim(),
        customLabel: String(placePath).trim(),
      });
    } else {
      ov.placeOverrides.delete(key);
    }
    return refresh();
  }

  async function recordSubApiFloorCast(floorIndex, rawCastOrRows, { chatId = '', floorSig = '' } = {}) {
    if (!Number.isInteger(floorIndex) || floorIndex < 0) return latestState;
    const ctx = getContext?.() || {};
    const chatKey = String(chatId || currentChatKey(ctx));
    const chat = Array.isArray(ctx.chat) ? ctx.chat : [];
    const targetMsg = chat[floorIndex];
    const sig = String(floorSig || computeAssistantFloorSignature(targetMsg) || '').trim();
    if (!sig) return latestState;
    const rows = Array.isArray(rawCastOrRows)
      ? rawCastOrRows
      : (parseLatestCastFromText(String(rawCastOrRows || '')).length
          ? parseLatestCastFromText(String(rawCastOrRows || ''))
          : parseCastLines(String(rawCastOrRows || '')));
    if (!rows.length) return latestState;

    const floorMap = subSnapshotsFor(chatKey);
    let sigMap = floorMap.get(floorIndex);
    if (!sigMap) {
      sigMap = new Map();
      floorMap.set(floorIndex, sigMap);
    }
    if (sigMap.size >= 4 && !sigMap.has(sig)) {
      const oldestKey = sigMap.keys().next().value;
      if (oldestKey !== undefined) sigMap.delete(oldestKey);
    }
    sigMap.set(sig, { rows: rows.slice(), updatedAt: Date.now() });
    if (persistSubSnapshots) writePersistedSubCastSnapshots(subApiSnapshots);
    return refresh();
  }

  function getSubApiFloorSnapshot(floorIndex, { chatId = '', floorSig = '' } = {}) {
    if (!Number.isInteger(floorIndex) || floorIndex < 0) return null;
    const ctx = getContext?.() || {};
    const chatKey = String(chatId || currentChatKey(ctx));
    const sigMap = subApiSnapshots.get(chatKey)?.get(floorIndex);
    if (!sigMap?.size) return null;
    const sig = String(floorSig || computeAssistantFloorSignature(ctx.chat?.[floorIndex]) || '').trim();
    if (sig) return sigMap.get(sig) || null;
    return [...sigMap.values()].at(-1) || null;
  }

  function listPreviousFloorRows(beforeFloorIndex, { chatId = '' } = {}) {
    const ctx = getContext?.() || {};
    const chatKey = String(chatId || currentChatKey(ctx));
    const ov = overridesFor(chatKey);
    const chat = Array.isArray(ctx.chat) ? ctx.chat : [];
    const startIdx = Math.min(chat.length - 1, Number(beforeFloorIndex) - 1);
    for (let i = startIdx; i >= 0; i--) {
      if (Number.isInteger(ov.clearedThroughFloor) && ov.clearedThroughFloor >= 0 && i <= ov.clearedThroughFloor) {
        break;
      }
      const found = lookupAssistantFloorRows(chatKey, i, chat[i]);
      if (found?.rows?.length) {
        return found.rows.filter(r => {
          const k = foldSmartKey(r?.name, { compactSpaces: true }) || r?.name || '';
          return k && !ov.hiddenKeys.has(k);
        });
      }
    }
    return [];
  }

  function clearSubApiSnapshots(chatId = '') {
    if (chatId) subApiSnapshots.delete(String(chatId));
    else subApiSnapshots.clear();
    if (persistSubSnapshots) writePersistedSubCastSnapshots(subApiSnapshots);
  }

  async function resolveSceneForChat(chatSlice = []) {
    const engine = getEngine?.();
    const catalog = getCatalog?.();
    const store = getStore?.();
    const prepareRequest = getPrepareRequest?.();
    const settings = getSettings?.() ?? (engine ? engine.normalizeSettings(store?.read?.()?.livingJapanSettings) : {});
    return resolveCurrentMainScene({
      chat: Array.isArray(chatSlice) ? chatSlice : [],
      engine,
      settings,
      catalog,
      prepareRequest,
    });
  }

  return {
    getState: () => latestState,
    refresh,
    resolveSceneForChat,
    addManualCharacter,
    removeCharacter,
    clearTrackedCharacters,
    restoreHiddenCharacters,
    bindCharacterPlace,
    recordSubApiFloorCast,
    getSubApiFloorSnapshot,
    listPreviousFloorRows,
    clearSubApiSnapshots,
  };
}

// ============================================================================
// Native SillyTavern 1.19.0 MessageFormatter hook for <ljworld_cast> folding
// ============================================================================
const formattedInstances = new WeakSet();
let activeFormatterEnabled = () => true;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function decodeHtmlFragmentToLines(htmlInner) {
  return String(htmlInner ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n')
    .replace(/<\/?(?:p|q|span|div|em|strong|code|pre)[^>]*>/gi, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function renderCollapsibleCastCardHtml(rows) {
  if (!rows.length) return '';
  const itemsHtml = rows.map(row => {
    const badgeText = row.isPresent ? '在场' : row.isUnknown ? '位置未明' : (row.placePath.split(/\s*[·・]\s*/u).at(-1) || row.placePath);
    const badgeKind = row.isPresent ? 'present' : row.isUnknown ? 'unknown' : 'away';
    const fullPath = !row.isPresent && !row.isUnknown && row.placePath ? row.placePath : '';
    return (
      '<div class="lj-cast-fold-row">' +
        '<div class="lj-cast-fold-head">' +
          '<b class="lj-cast-fold-name">' + escapeHtml(row.name) + '</b>' +
          '<span class="lj-cast-fold-badge" data-kind="' + badgeKind + '">' + escapeHtml(badgeText) + '</span>' +
        '</div>' +
        (fullPath && fullPath !== badgeText ? '<div class="lj-cast-fold-path">' + escapeHtml(fullPath) + '</div>' : '') +
        (row.status ? '<div class="lj-cast-fold-status">' + escapeHtml(row.status) + '</div>' : '') +
      '</div>'
    );
  }).join('');

  return (
    '<details class="lj-cast-fold">' +
      '<summary class="lj-cast-fold-summary">' +
        '<span class="lj-cast-fold-title">角色位置与场外实况</span>' +
        '<span class="lj-cast-fold-count">' + rows.length + ' 人</span>' +
      '</summary>' +
      '<div class="lj-cast-fold-list">' + itemsHtml + '</div>' +
    '</details>'
  );
}

const HTML_CAST_BLOCK_RE = /(?:<p[^>]*>\s*)?(?:<ljworld_cast\b[^>]*>|&lt;ljworld_cast\b[^&]*&gt;)([\s\S]*?)(?:<\/ljworld_cast>|&lt;\/ljworld_cast&gt;)(?:\s*<\/p>)?/giu;
const HTML_RULE_BLOCK_RE = /(?:<ljworld_cast_rule\b[^>]*>|&lt;ljworld_cast_rule\b[^&]*&gt;)[\s\S]*?(?:<\/ljworld_cast_rule>|&lt;\/ljworld_cast_rule&gt;)/giu;

export function formatAssistantCastHtml(htmlText) {
  if (typeof htmlText !== 'string' || !/ljworld_cast/i.test(htmlText)) return htmlText;
  const savedRules = [];
  const masked = htmlText.replace(HTML_RULE_BLOCK_RE, m => {
    const token = `\u0000LJRULEHTML_${savedRules.length}\u0000`;
    savedRules.push(m);
    return token;
  });
  const replaced = masked.replace(HTML_CAST_BLOCK_RE, (full, inner) => {
    const decoded = decodeHtmlFragmentToLines(inner);
    const rows = parseCastLines(decoded);
    if (!rows.length) return full;
    return renderCollapsibleCastCardHtml(rows);
  });
  if (!savedRules.length) return replaced;
  return replaced.replace(/\u0000LJRULEHTML_(\d+)\u0000/g, (_, i) => savedRules[Number(i)] ?? '');
}

export function installCastMessageFormatter(context, { isEnabled = () => true } = {}) {
  activeFormatterEnabled = isEnabled;
  const formatter = context?.messageFormatter;
  if (!formatter || typeof formatter.addHook !== 'function') return false;
  if (formattedInstances.has(formatter)) return true;
  formattedInstances.add(formatter);
  const stage = formatter.stage?.AFTER_MARKDOWN || 'afterMarkdown';
  const order = formatter.order?.NORMAL ?? 50;
  formatter.addHook((mes, ctx) => {
    if (ctx?.isUser || ctx?.isReasoning || !activeFormatterEnabled()) return mes;
    return formatAssistantCastHtml(mes);
  }, { stage, order });
  return true;
}
