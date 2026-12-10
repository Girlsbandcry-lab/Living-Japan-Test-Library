import {buildCastMainContext} from './cast-main-context.js';
import {stripStandaloneCastTags} from './cast-prompt-rule.js';
import {landedCastScene} from './cast-offstage-schedule.js';
import {stripEjsTemplates,redactCredentialText} from './sub-api-text.js';
import {castDigest,castScopeKey,castSwipeSlot,createCastTimeline,readSwipeExtra,storeSwipeExtra} from './cast-timeline.js';
import {currentChatKey,rememberCastFooterWrite} from './sub-api-floor-ticket.js';
import { assistantStoryText, editAssistantStoryText, floorContent, readStoryFloor, semanticFloorText } from './chat-story-floor.js';
import { anchorDraftId, readAnchorDraft } from './cast-anchor-draft.js';
// Phase 2 Step 1A: <ljworld_cast> 5th-channel parser, path resolver, per-floor snapshot tracker & native collapsible bubble formatter.
import { foldSmartKey } from './smart-name-folding.js';
import { maskTimeLocChapters, structuredSceneFields } from './structured-scene-fields.js';
import { nextCalendarDay, readStoryClock, storyDatesIn } from './story-time-nodes.js';
import { ANCHOR_ENTRY_COMMENT, parseAnchorWorldbookText, createCastBookCache, isContainerCardName, readActiveCastCharacters } from './cast-character-reader.js';
import {
  createCastPathCache, extractAreaShortLabel, isPresentPathKeyword, isUnknownPathKeyword,
  resolveCastPlacePath, splitHierarchySegments, stripTrailingPlaceRemark,
} from './cast-place-path.js';

export { extractAreaShortLabel, isPresentPathKeyword, isUnknownPathKeyword, resolveCastPlacePath, stripTrailingPlaceRemark };

const RULE_BLOCK_RE = /<ljworld_cast_rule\b[^>]*>[\s\S]*?<\/ljworld_cast_rule>/giu;
const RAW_CAST_BLOCK_RE = /<ljworld_cast\b[^>]*>([\s\S]*?)<\/ljworld_cast>/giu;


const COL1_PREFIX_RE = /^(?:[-*•●]\s*|\d+[.)、]\s*)?(?:角色(?:全名|名)?|人物|姓名|name|char|character)\s*[:：]\s*/iu;
const COL2_PREFIX_RE = /^(?:地点(?:路径)?|位置|所在(?:地)?|坐标|location|place|path)\s*[:：]\s*/iu;
const COL3_PREFIX_RE = /^(?:当前(?:状态(?:与动向)?|动向)?|状态(?:与动向)?|动向|行动|status|action)\s*[:：]\s*/iu;

function stripRuleBlocks(text) {
  if (typeof text !== 'string' || !/ljworld_cast_rule/i.test(text)) return String(text ?? '');
  return text.replace(RULE_BLOCK_RE, '');
}

export function extractCastBlocks(rawText) {
  const cleaned = stripRuleBlocks(assistantStoryText(rawText));
  if (!/ljworld_cast/i.test(cleaned)) return [];
  const blocks = [];
  for (const match of cleaned.matchAll(RAW_CAST_BLOCK_RE)) {
    const body = String(match[1] || '').trim();
    if (body) blocks.push(body);
  }
  return blocks;
}


export const CAST_TAG_INTERNAL_NOTE = '[后台自动附记（正文勿输出）：仅记录近期角色客观位置与动向，故事内人物不可跨空间知晓非同地点角色动态]';

const safeCastText = text => redactCredentialText(stripEjsTemplates(text));
const lifeFields = ['relation','nextPlan','personalTask','taskCompleted','taskProgress','reunionPending','lastSceneEventFloor','lastAssessedFloor','lastUpdatedFloor','lastSeenPlace','leaveSnapshot'];
function lifeDetails(row) {
  const fields = {};
  for (const key of lifeFields) {
    const value = row[key];
    if (['relation','nextPlan','personalTask','taskProgress','lastSeenPlace'].includes(key) && typeof value === 'string') fields[key] = safeCastText(value);
    else if ((['lastUpdatedFloor','lastSceneEventFloor','lastAssessedFloor'].includes(key) && Number.isInteger(value)) || (['taskCompleted','reunionPending'].includes(key) && typeof value === 'boolean')) fields[key] = value;
    else if (key === 'leaveSnapshot' && Number.isInteger(value?.floorIndex)) {
      fields[key] = {floorIndex:value.floorIndex};
      for (const field of ['time','place','status','relation','personalTask','partingNote']) fields[key][field] = safeCastText(value[field] || '');
    }
  }
  return fields;
}

// Retain life details beside the selected swipe. The visible floor tag remains compact.
function disclosureBodyKey(text) {
  const story = stripStandaloneCastTags(text).trimEnd();
  let hash = 2166136261;
  for (let i=0;i<story.length;i++) hash = Math.imul(hash ^ story.charCodeAt(i),16777619);
  return story.length + '/' + (hash >>> 0).toString(36);
}
export function recordCastDisclosure(msg, markers, timelineKey = '') {
  const floor=readStoryFloor(msg);
  if (floor?.role!=='assistant' || !markers || !Object.keys(markers).length) return;
  const clean=Object.create(null);
  for (const [name,m] of Object.entries(markers)) {
    if (!m || typeof m!=='object') continue;
    clean[safeCastText(name)]={throughFloor:Number.isInteger(m.throughFloor) ? m.throughFloor : -1,trailEnd:safeCastText(m.trailEnd),
      completedTask:safeCastText(m.completedTask),nextPlan:safeCastText(m.nextPlan)};
  }
  storeSwipeExtra(msg,'livingJapanCastDisclosure',{body:disclosureBodyKey(floor.text),markers:clean,timelineKey});
}

export function readFloorSettlementReceipt(msg) {
  const saved=readSwipeExtra(msg,'livingJapanCastLife');
  return saved?.receipt && saved.hash===computeAssistantFloorSignature(msg)?.split(':').at(-1) ? saved.receipt : null;
}

export function attachFloorLife(msg, rows, signature, receipt = null, timelineKey = '') {
  const records=rows.map(row=>({name:safeCastText(row.name),...lifeDetails(row)})).filter(row=>Object.keys(row).length>1);
  if (!records.length && !receipt && !timelineKey) return ()=>{};
  const cleanReceipt=receipt && {status:safeCastText(receipt.status),trigger:safeCastText(receipt.trigger),
    names:(receipt.names || []).map(safeCastText),merged:Boolean(receipt.merged)};
  return storeSwipeExtra(msg,'livingJapanCastLife',{hash:signature.split(':').at(-1),records,timelineKey,...(cleanReceipt ? {receipt:cleanReceipt} : {})});
}

function savedFloorLife(msg, sig, rows) {
  const saved = readSwipeExtra(msg,'livingJapanCastLife');
  if (!saved || saved.hash !== sig.split(':').at(-1) || !Array.isArray(saved.records)) return null;
  const byName = new Map(saved.records.map(r => [r.name,r]));
  return rows.map(row => ({...row,...lifeDetails(byName.get(row.name) || {})}));
}

function cleanCastRows(rows) {
  return (Array.isArray(rows) ? rows : []).filter(Boolean).map(row => {
    const clean = lifeDetails(row);
    for (const flag of ['isPresent','isUnknown','isManual']) if (typeof row[flag]==='boolean') clean[flag]=row[flag];
    for (const field of ['name','rawPlace','placePath','rawPath','subSpace','remark','status']) {
      if (typeof row[field] === 'string') clean[field] = safeCastText(row[field]);
    }
    return clean;
  }).filter(row => String(row.name || '').trim());
}

export function formatFloorCastTagBlock(rows = [], { includeInternalNote = true } = {}) {
  const validRows = cleanCastRows(rows);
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

const REPLACE_CAST_TAG_RE = /\n?<ljworld_cast\b[^>]*>[\s\S]*?<\/ljworld_cast>/giu;

export function upsertFloorMessageCastTag(msg, tagBlock, settings) {
  const cleanBlock = stripEjsTemplates(tagBlock).trim();
  if (!msg || typeof msg !== 'object' || !cleanBlock) return false;
  const applyToText = raw => {
    const base = editAssistantStoryText(raw, text => text.replace(REPLACE_CAST_TAG_RE, ''),settings);
    if (Array.isArray(base)) {
      const last = base.at(-1);
      if (typeof last === 'string') base[base.length-1] = last+'\n'+cleanBlock;
      else if (last?.type === 'text' && last.thought !== true) base[base.length-1] = {...last,text:last.text+'\n'+cleanBlock};
      else base.push({type:'text',text:'\n'+cleanBlock});
      return base;
    }
    return base ? `${base}\n${cleanBlock}` : cleanBlock;
  };
  const original = floorContent(msg);
  const nextMes = applyToText(original);
  if ('mes' in msg || !('content' in msg)) msg.mes = nextMes;
  else msg.content = nextMes;

  if (Array.isArray(msg.swipes)) {
    const swIdx = Number.isInteger(msg.swipe_id) && msg.swipe_id >= 0 ? msg.swipe_id : 0;
    if (swIdx < msg.swipes.length || swIdx === 0) {
      msg.swipes[swIdx] = nextMes;
    }
  }
  if (msg.extra && typeof msg.extra === 'object' && typeof msg.extra.display_text === 'string') {
    msg.extra.display_text = applyToText(msg.extra.display_text);
  }
  rememberCastFooterWrite(msg,original);
  return true;
}

export function parseCastLines(blockBody) {
  const text = stripEjsTemplates(blockBody).trim();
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

  if (timeState?.calendarSpec && d) {
    const name = timeState.calendarSpec.months?.[d.month-1]?.name;
    dateLabel = name ? [d.year != null && d.year+'年',name,d.day != null ? d.day+'日' : ['上旬','中旬','下旬'][d.monthPart]].filter(Boolean).join('') : d.season || '';
  }
  if (timeState?.stageTimeLabel) dateLabel = timeState.stageTimeLabel;
  const dateWeekPart = [dateLabel, weekdayLabel].filter(Boolean).join(' ');
  const timeWeatherSummary = (timeState?.stageTimeLabel ? [dateLabel, weatherLabel] : [dateWeekPart, clockLabel, weatherLabel]).filter(Boolean).join(' · ');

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
function postReplyCivilTime({state, sources = {}, dayEntries = []}) {
  const dateSource = dayEntries.findIndex(row => (row.sourceEntry || row) === sources.date);
  const rangeRows = dateSource < 0 ? dayEntries : dayEntries.slice(0,dateSource+1);
  let days = 0;
  for (const row of rangeRows) {
    const clock = readStoryClock(row.text || '');
    const source = row.sourceEntry || row;
    if (clock?.endPoint?.dayOffset === 1) {
      // The engine already converted the latest explicit 24–29h timestamp to a civil date.
      if (sources.timeRange !== source || sources.date !== source) days++;
    } else if (clock?.start && clock.endPoint.minutes < clock.start.minutes &&
        !storyDatesIn(row.text).some(mark => mark.index > clock.index)) {
      days++;
    }
  }
  if (!days) return null;
  let date = state.date;
  for (let i=0; i<days && date?.day; i++) {
    const next = nextCalendarDay(date.year,date.month,date.day);
    if (!next) break;
    date = {...date, year:date.year == null ? null : next.getUTCFullYear(), month:next.getUTCMonth()+1, day:next.getUTCDate()};
  }
  const weekday = Number.isInteger(state.weekday?.exact)
    ? {...state.weekday,label:'周' + '日一二三四五六'[(state.weekday.exact+days)%7]}
    : state.weekday;
  return formatTimeWeatherMetaFromState({...state,date,weekday},dayEntries);
}

export async function resolveCurrentMainScene({ chat = [], engine, settings, catalog, prepareRequest, resolveRecentPath } = {}) {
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
  let castCivilTime = null;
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
      if (resolved?.state && (resolved.state.calendarBase ?? engine.data?.workCalendarBase) !== 'free') castCivilTime = postReplyCivilTime(resolved);
    }
  } catch {}

  let place = null;
  let fallbackTextLabel = '';
  let fallbackSegments = [];
  const rawRecentPaths = [];
  for (let i = chat.length - 1; i >= 0; i--) {
    const msg = engine.normalizeMessage?.(chat[i]);
    if (!msg || msg.hidden || msg.role !== 'assistant') continue;
    const fields = structuredSceneFields(maskTimeLocChapters(semanticFloorText(msg.text,normSettings)));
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
  const readRecent = resolveRecentPath || (path => resolveCastPlacePath(path, { mainScenePlace: null, catalog, engine, settings: normSettings }));
  const recentResults = await Promise.all(rawRecentPaths.map(async path => {
    try { return await readRecent(path); } catch { return null; }
  }));
  for (const res of recentResults) {
    if (recentPlaces.length === 4) break;
    if (!res?.placeEntity?.id || seenRecentIds.has(res.placeEntity.id)) continue;
    seenRecentIds.add(res.placeEntity.id);
    recentPlaces.push({
      id: res.placeEntity.id,
      name: res.placeEntity.name || res.placeEntity.label || res.shortLabel,
      areaLabel: res.areaLabel || extractAreaShortLabel(res.placeEntity, catalog),
      entity: res.placeEntity,
    });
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
    castCivilTime,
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

export function computeAssistantFloorSignature(rawMsg, legacy = false) {
  if (!rawMsg || typeof rawMsg !== 'object') return '';
  const value = floorContent(rawMsg);
  const text = (typeof value === 'string' ? value : JSON.stringify(value)).trim();
  if (!text) return '';
  const swipePart = Number.isInteger(rawMsg.swipe_id) ? `sw${rawMsg.swipe_id}:` : '';
  const previous = `${swipePart}${text.length}:${text.slice(0, 96)}:${text.slice(-96)}`;
  if (legacy) return previous;
  const full = typeof value === 'string' ? value : JSON.stringify(value);
  let hash = 2166136261;
  for (let i = 0; i < full.length; i++) hash = Math.imul(hash ^ full.charCodeAt(i), 16777619);
  return `${previous}:${(hash >>> 0).toString(36)}`;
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
      const floorEntries = [...floorMap.entries()].sort((a, b) => a[0] - b[0]).slice(-10);
      for (const [floorIdx, sigMap] of floorEntries) {
        const sigsObj = {};
        for (const [sig, rec] of sigMap.entries()) {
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
  const timeline = createCastTimeline();
  // Sub-API per-floor snapshots keyed by chatId -> Map<floorIndex, Map<floorSig, { rows, updatedAt }>>
  const subApiSnapshots = new Map(), unopenedSnapshotScopes = new Set();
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
              const rows = cleanCastRows(rec.rows);
              if (rows.length) sigMap.set(/^(?:v2|legacy):/.test(sig) ? sig : 'legacy:'+castDigest(sig), { rows, updatedAt: Number(rec.updatedAt) || 0 });
            }
          }
          if (sigMap.size) floorMap.set(fIdx, sigMap);
        }
        if (floorMap.size) {
          const scope=chatId.startsWith('scope:') ? chatId : castScopeKey(chatId);
          subApiSnapshots.set(scope,floorMap);
          unopenedSnapshotScopes.add(scope);
        }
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
  const emptyState = {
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
  let latestState={...emptyState}, syncedScope='', syncedTip='';
  let refreshSerial = 0;
  let activeBooks = createCastBookCache(), bookIdentity;
  const pathCache = createCastPathCache();
  let cardCache, sceneCache;

  function invalidateWorldbooks(name) {
    if (name && !activeBooks.invalidate(name)) return false;
    if (!name) activeBooks = createCastBookCache();
    ++refreshSerial;
    cardCache = sceneCache = undefined;
    return true;
  }


  function currentBookIdentity(ctx) {
    return JSON.stringify([currentChatKey(ctx), ctx.characterId, ctx.groupId, ctx.chatMetadata?.persona || ctx.userAvatar]);
  }
  function readActiveCharacters(ctx, options) {
    return readActiveCastCharacters(ctx, { ...options, books: currentBookIdentity(ctx) === bookIdentity ? activeBooks : undefined });
  }

  async function getPostReplyCardInfo(ctx, {includePersona = false, activatedLore} = {}) {
    const id = currentBookIdentity(ctx);
    const cached = cardCache?.identity === id && cardCache.includePersona === includePersona ? await cardCache.promise : null;
    const result = cached || await readActiveCastCharacters(ctx,{residentOnly:true,includeWorldbooks:false,includePersona});
    const draft = readAnchorDraft(anchorDraftId(ctx));
    const captured = (activatedLore || []).filter(entry=>entry.title === ANCHOR_ENTRY_COMMENT)
      .flatMap(entry=>parseAnchorWorldbookText(entry.content));
    const anchors = Number.isInteger(draft?.managedThroughFloor) ? draft.draftCharacters :
      [...new Map([...(result.anchoredCharacters || []),...captured].map(row=>[row.name,row])).values()];
    return {...result,anchoredCharacters:(anchors || []).filter(row=>includePersona || !row.isPlayerPersona)};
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

  function snapshotScope(ctx, chatKey = currentChatKey(ctx)) {
    if (ctx.groupId != null && ctx.groupId !== '') return castScopeKey(JSON.stringify(['group',String(ctx.groupId),chatKey]));
    const card = ctx.characters?.[ctx.characterId]?.avatar || ctx.characterId;
    return castScopeKey(card != null && card !== '' ? JSON.stringify(['character',String(card),chatKey]) : chatKey);
  }

  function subSnapshotsFor(chatKey) {
    if (!subApiSnapshots.has(chatKey)) {
      subApiSnapshots.set(chatKey, new Map());
    }
    return subApiSnapshots.get(chatKey);
  }

  function pruneRolledBackOverrides(ov,chat) {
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
        if (rec.floorSig && currentSig !== rec.floorSig && computeAssistantFloorSignature(chat[rec.floorIndex],true) !== rec.floorSig) {
          ov.placeOverrides.delete(charKey);
        }
      }
    }
  }

  function reconcileStoredFloors(chat,view) {
    const floors=subApiSnapshots.get(view.scope);
    if (!floors || !unopenedSnapshotScopes.delete(view.scope)) return;
    let changed=false;
    for (const [i,records] of floors) {
      const legacy=[...records.keys()].filter(key=>key.startsWith('legacy:'));
      if (!legacy.length) continue;
      const selected=timeline.selectedMessage(chat[i]), step=view.steps[i];
      if (step?.role==='assistant' && step.valid) {
        const candidates=[selected];
        for (const [swipe,text] of (selected.swipes || []).entries()) {
          if (swipe!==(selected.swipe_id ?? 0) && typeof text==='string') candidates.push({...selected,mes:text,swipe_id:swipe});
        }
        for (const message of candidates) {
          const signature=computeAssistantFloorSignature(message);
          const record=records.get('legacy:'+castDigest(signature)) || records.get('legacy:'+castDigest(computeAssistantFloorSignature(message,true)));
          if (record) records.set(snapshotKey(message,signature,step),record);
        }
      }
      for (const key of legacy) records.delete(key);
      if (!records.size) floors.delete(i);
      changed=true;
    }
    if (changed && persistSubSnapshots) writePersistedSubCastSnapshots(subApiSnapshots);
  }

  function selectedTimeline(ctx=getContext?.() || {}, confirmedEmpty=false) {
    const chat=ctx.chat || [], view=timeline.select(chat,snapshotScope(ctx));
    if (confirmedEmpty || view.steps.some(step=>step.role)) {
      trimSnapshots(view.scope,view);
      reconcileStoredFloors(chat,view);
    }
    return view;
  }

  function timelineSelection() {
    const view=selectedTimeline();
    return {timelineKey:i=>i<0 ? view.scope : view.steps[i]?.key || '',isTimelineFloor:i=>Boolean(view.steps[i]?.valid)};
  }

  function timelineKey(index) {
    const view=selectedTimeline();
    return index<0 ? view.scope : view.steps[index]?.key || '';
  }

  function isTimelineFloor(index) {
    return Boolean(selectedTimeline().steps[index]?.valid);
  }

  function snapshotKey(msg,sig,step) {
    return 'v2:'+step.parent+':'+castSwipeSlot(msg)+':'+castDigest(sig.replace(/^sw\d+:/u,''));
  }

  function snapshotAt(sigMap,msg,sig,step) {
    if (!msg || !sig || !step) return null;
    const key=snapshotKey(msg,sig,step);
    if (sigMap?.has(key)) return sigMap.get(key);
    return null;
  }

  function syncTimeline({mutation,index}={}) {
    const ctx=getContext?.() || {}, chat=ctx.chat || [], key=currentChatKey(ctx);
    if (mutation==='swipe-delete' && Number.isInteger(index?.messageId)) {
      const slots=timeline.deleteSwipe(chat[index.messageId],index.swipeId);
      const stored=subApiSnapshots.get(snapshotScope(ctx))?.get(index.messageId);
      if (slots && stored) {
        for (const key of stored.keys()) if (!slots.has(key.split(':').at(-2))) stored.delete(key);
        if (persistSubSnapshots) writePersistedSubCastSnapshots(subApiSnapshots);
      }
    }
    const view=selectedTimeline(ctx,mutation==='delete'), scope=view.scope;
    if (mutation==='delete') pruneRolledBackOverrides(overridesFor(key),chat);
    if (scope===syncedScope && view.tip===syncedTip && mutation!=='delete') return latestState;
    ++refreshSerial;
    const sameOwner=scope===syncedScope || (!syncedScope && currentBookIdentity(ctx)===bookIdentity);
    const anchors=sameOwner ? latestState.anchoredCharacters || [] : [];
    const floorIndex=view.ai.findLast(i=>view.steps[i].valid && lookupAssistantFloorRows(scope,i,chat[i],view)) ?? -1;
    const rows=listPreviousFloorRows(chat.length,{chatId:key}), last=view.ai.findLast(i=>view.steps[i].valid);
    const scene=last==null ? {} : landedCastScene(readStoryFloor(timeline.selectedMessage(chat[last]))?.text,false,getSettings?.() ?? getStore?.()?.read?.()?.livingJapanSettings);
    const fallback=overridesFor(key).suppressFallback ? [] : anchors.map(a=>({name:a.name,rawPlace:a.home?.path || a.hangouts?.[0]?.path || '位置待确认'}));
    const characters=(rows.length ? rows : fallback).map(row=>{
      const rawPath=row.rawPlace || row.placePath || '位置待确认';
      return {...lifeDetails(row),id:foldSmartKey(row.name,{compactSpaces:true}),name:row.name,status:row.status || '',
        rawPath,shortLabel:row.isPresent ? scene.mainLocationLabel || '在场' : rawPath.split('·').at(-1),
        isPresent:Boolean(row.isPresent),isUnknown:row.isUnknown ?? isUnknownPathKeyword(rawPath),subSpace:row.subSpace || '',remark:row.remark || ''};
    });
    latestState={...emptyState,...scene,chatId:key,floorIndex,anchoredCharacters:anchors,characters,
      hasActiveCard:sameOwner && latestState.hasActiveCard,hasAnchorWorldbookEntry:sameOwner && latestState.hasAnchorWorldbookEntry,
      sourceKind:rows.length ? 'sub_api' : characters.length ? 'local_fallback' : 'empty'};
    syncedScope=scope;syncedTip=view.tip;
    sceneCache=undefined;
    onChange(latestState);
    return latestState;
  }

  function trimSnapshots(scope,view) {
    const floors=subApiSnapshots.get(scope);
    if (!floors) return;
    const keep=new Set(view.ai.slice(-10));
    let changed=false;
    for (const index of floors.keys()) {
      if (!keep.has(index)) {floors.delete(index);changed=true;}
    }
    if (changed && persistSubSnapshots) writePersistedSubCastSnapshots(subApiSnapshots);
  }

  function lookupAssistantFloorRows(scope,floorIndex,rawMsg,view) {
    const step=view.steps[floorIndex];
    if (step?.role!=='assistant') return null;
    rawMsg=timeline.selectedMessage(rawMsg);
    const sig=computeAssistantFloorSignature(rawMsg), floorMap=subApiSnapshots.get(scope);
    const cached=snapshotAt(floorMap?.get(floorIndex),rawMsg,sig,step);
    if (cached) return {...cached,sourceKind:'sub_api'};
    if (!step.valid) return null;
    const settings = getSettings?.() ?? getStore?.()?.read?.()?.livingJapanSettings;
    const mesText=semanticFloorText(readStoryFloor(rawMsg)?.text,settings,{keepCast:true});
    if (!/ljworld_cast/i.test(mesText)) return null;
    const cacheKey=castDigest(mesText);
    let rows=floorCache.get(cacheKey);
    if (!rows) {
      rows=parseLatestCastFromText(mesText);
      if (floorCache.size>80) floorCache.clear();
      floorCache.set(cacheKey,rows);
    }
    if (!rows.length) return null;
    return mesText.includes('后台自动附记') ? {rows:savedFloorLife(rawMsg,sig,rows) || rows,sourceKind:'sub_api'} : {rows,sourceKind:'cast_tag'};
  }

  function currentPathContext() {
    const engine = getEngine?.();
    const catalog = getCatalog?.();
    const prepareRequest = getPrepareRequest?.();
    const saved = getSettings ? null : getStore?.()?.read?.();
    const settings = getSettings?.() ?? (engine ? engine.normalizeSettings(saved?.livingJapanSettings) : {});
    const settingsKey = getSettings ? settings : saved?.revision ?? JSON.stringify(saved?.livingJapanSettings || {});
    const readPath = pathCache.forRefresh(catalog, engine, settings, settingsKey, prepareRequest);
    return { engine, catalog, prepareRequest, settings, readPath };
  }

  async function refresh({ force = false, isCurrent, reuseGeneration = false } = {}) {
    const ctx = getContext?.() || {};
    const chat = Array.isArray(ctx.chat) ? ctx.chat : [];
    const chatKey = currentChatKey(ctx);
    const identity = currentBookIdentity(ctx);
    if (force || identity !== bookIdentity) {
      invalidateWorldbooks();
      bookIdentity = identity;
      if (force) pathCache.clear();
    }
    const serial = ++refreshSerial;
    const current = () => serial === refreshSerial && currentBookIdentity(getContext?.() || {}) === identity && (!isCurrent || isCurrent());
    const { engine, catalog, prepareRequest, settings, readPath } = currentPathContext();
    const ov = overridesFor(chatKey);
    const scope = snapshotScope(ctx,chatKey);
    const view=selectedTimeline(ctx);
    if (view.steps.some(step=>step.role)) pruneRolledBackOverrides(ov,chat);

    const visibleChat=chat.filter((_,i)=>view.steps[i]?.valid);
    const userInStory = settings.castNarrativeIdentity === 'user_in_story';
    let scenePromise, cardPromise;
    if (reuseGeneration) {
      const last = visibleChat.findLast(row=>readStoryFloor(row)?.role === 'assistant');
      const scene = landedCastScene(readStoryFloor(last)?.text,engine?.data?.workCalendarBase === 'free',settings);
      const previous = sceneCache?.identity === identity ? sceneCache.value : {};
      const label = scene.mainLocationLabel;
      const newPlace = label && label !== previous.fullStageLabel && label !== previous.locationLabel;
      const place = newPlace ? (await readPath(label,null,false))?.placeEntity : previous.place;
      scenePromise = {...previous,...scene,place:place || null,locationLabel:label || previous.locationLabel,
        fullStageLabel:label || previous.fullStageLabel,hasMainStage:Boolean(label || previous.hasMainStage),
        castCivilTime:scene.clockLabel || scene.dateLabel ? scene : previous.castCivilTime,
        areaLabel:newPlace ? extractAreaShortLabel(place,catalog) : previous.areaLabel};
      cardPromise = getPostReplyCardInfo(ctx,{includePersona:userInStory});
    } else {
      scenePromise = resolveCurrentMainScene({ chat:visibleChat, engine, settings, catalog, prepareRequest, resolveRecentPath: path => readPath(path, null, false) });
      cardPromise = readActiveCharacters(ctx, {includeWorldbooks:true,includePersona:userInStory})
        .catch(()=>({playableCards:[],anchoredCharacters:[],hasAnchorWorldbookEntry:false}));
      cardCache = {identity,includePersona:userInStory,promise:cardPromise};
    }
    const [mainScene, cardInfo] = await Promise.all([scenePromise,cardPromise]);
    if (!current()) return latestState;
    sceneCache = {identity,value:mainScene};
    const draft = readAnchorDraft(anchorDraftId(ctx));
    const managed = Number.isInteger(draft?.managedThroughFloor);
    if (managed) cardInfo.anchoredCharacters = draft.draftCharacters;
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
      const found = lookupAssistantFloorRows(scope,i,chat[i],view);
      if (found?.rows?.length) {
        castFloorIndex = i;
        parsedRows = found.rows;
        sourceKind = found.sourceKind;
        break;
      }
    }

    let workingRows = parsedRows.slice();
    if (managed && castFloorIndex <= draft.managedThroughFloor) {
      const names = new Set(cardInfo.anchoredCharacters.flatMap(c => [c.name, ...(c.aliases || [])])
        .map(name => foldSmartKey(name, { compactSpaces: true })));
      workingRows = workingRows.filter(row => names.has(foldSmartKey(row.name, { compactSpaces: true })));
    }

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
      } else if (!managed && cardInfo.playableCards?.length) {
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
    const resolveFloorPlace = path => readPath(path, mainScene.place, !reuseGeneration);
    async function resolveCharacter(row) {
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
        resolved = await resolveFloorPlace(row.isPresent ? '在场' : row.rawPlace || row.placePath);
      }
      return {
        ...lifeDetails(row),
        id: charKey,
        name: row.name,
        status: row.status || '',
        subSpace: resolved.subSpace || row.subSpace || '',
        remark: resolved.remark || row.remark || '',
        isManual: Boolean(row.isManual || ov.added.some(a => (foldSmartKey(a.name, { compactSpaces: true }) || a.name) === charKey)),
        isManuallyBound: Boolean(useManualBind),
        isPresent: Boolean(resolved.isPresent),
        isUnknown: Boolean(resolved.isUnknown),
        placeEntity: resolved.placeEntity || null,
        shortLabel: resolved.shortLabel || '位置待确认',
        areaLabel: resolved.areaLabel || '',
        rawPath: resolved.rawPath || row.rawPlace || '',
        matchedLevel: resolved.matchedLevel,
      };
    }
    const resolvedCharacters = [];
    for (let index = 0; index < workingRows.length; index += 4) {
      resolvedCharacters.push(...await Promise.all(workingRows.slice(index, index + 4).map(resolveCharacter)));
      if (!current()) return latestState;
    }

    if (!current()) return latestState;
    syncedScope=scope;syncedTip=view.tip;
    latestState = {
      chatId: chatKey,
      floorIndex: castFloorIndex >= 0 ? castFloorIndex : chat.length - 1,
      clockLabel: mainScene.clockLabel,
      castCivilTime: mainScene.castCivilTime,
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

  async function recordSubApiFloorCast(floorIndex, rawCastOrRows, { chatId = '', floorSig = '', isCurrent } = {}) {
    if (!Number.isInteger(floorIndex) || floorIndex < 0) return latestState;
    const ctx = getContext?.() || {};
    const chatKey = String(chatId || currentChatKey(ctx));
    const chat = Array.isArray(ctx.chat) ? ctx.chat : [];
    const targetMsg = chat[floorIndex];
    const sig = computeAssistantFloorSignature(targetMsg);
    if (!sig || chatKey !== currentChatKey(ctx) || (floorSig && sig !== floorSig) ||
        readStoryFloor(targetMsg)?.role !== 'assistant' || (isCurrent && !isCurrent())) return latestState;
    let input=rawCastOrRows;
    if (!Array.isArray(input)) {
      const text=String(input || '');
      const tagRows=parseLatestCastFromText(text);
      input=tagRows.length ? tagRows : parseCastLines(text);
    }
    const rows=cleanCastRows(input);
    if (!rows.length) return latestState;

    const view=selectedTimeline(ctx), scope=view.scope, step=view.steps[floorIndex];
    if (step?.role!=='assistant') return latestState;
    timeline.claim(targetMsg,scope,step);
    const floorMap=subSnapshotsFor(scope);
    let sigMap = floorMap.get(floorIndex);
    if (!sigMap) {
      sigMap = new Map();
      floorMap.set(floorIndex, sigMap);
    }
    sigMap.set(snapshotKey(targetMsg,sig,step),{rows,updatedAt:Date.now()});
    trimSnapshots(scope,view);
    if (persistSubSnapshots) writePersistedSubCastSnapshots(subApiSnapshots);
    return refresh({isCurrent,reuseGeneration:true});
  }

  function getSubApiFloorSnapshot(floorIndex, { chatId = '', floorSig = '' } = {}) {
    if (!Number.isInteger(floorIndex) || floorIndex < 0) return null;
    const ctx = getContext?.() || {};
    const chatKey = String(chatId || currentChatKey(ctx));
    if (chatKey !== currentChatKey(ctx)) return null;
    const view=selectedTimeline(ctx), step=view.steps[floorIndex], msg=timeline.selectedMessage(ctx.chat?.[floorIndex]);
    if (step?.role!=='assistant') return null;
    const sig=String(floorSig || computeAssistantFloorSignature(msg) || '');
    const cached=snapshotAt(subApiSnapshots.get(view.scope)?.get(floorIndex),msg,sig,step);
    if (cached) return cached;
    if (step.valid && sig===computeAssistantFloorSignature(msg)) {
      const source=lookupAssistantFloorRows(view.scope,floorIndex,msg,view);
      if (source?.sourceKind==='sub_api' && readSwipeExtra(msg,'livingJapanCastLife')) return {rows:source.rows};
    }
    return null;
  }

  function listPreviousFloorRows(beforeFloorIndex, { chatId = '' } = {}) {
    const ctx = getContext?.() || {};
    const chatKey = String(chatId || currentChatKey(ctx));
    if (chatKey !== currentChatKey(ctx)) return [];
    const scope = snapshotScope(ctx,chatKey);
    const ov = overridesFor(chatKey);
    const chat = Array.isArray(ctx.chat) ? ctx.chat : [];
    const view=selectedTimeline(ctx);
    const startIdx = Math.min(chat.length - 1, Number(beforeFloorIndex) - 1);
    for (let i = startIdx; i >= 0; i--) {
      if (Number.isInteger(ov.clearedThroughFloor) && ov.clearedThroughFloor >= 0 && i <= ov.clearedThroughFloor) {
        break;
      }
      const found = lookupAssistantFloorRows(scope,i,chat[i],view);
      if (found?.rows?.length) {
        const draft = readAnchorDraft(anchorDraftId(ctx));
        const allowed = Number.isInteger(draft?.managedThroughFloor) && i <= draft.managedThroughFloor ?
          new Set(draft.draftCharacters.flatMap(c => [c.name, ...(c.aliases || [])]).map(n => foldSmartKey(n, {compactSpaces:true}))) : null;
        return found.rows.filter(r => {
          const k = foldSmartKey(r?.name, { compactSpaces: true }) || r?.name || '';
          return k && !ov.hiddenKeys.has(k) && (!allowed || allowed.has(k));
        });
      }
    }
    return [];
  }

  // LJ53-CAST-BACKGROUND: take facts from the selected branches, including snapshot-only settlements.
  function mainContext({end,narrative,playerInput,interactions,chatId}) {
    const ctx = getContext?.() || {};
    if (String(chatId ?? currentChatKey(ctx)) !== currentChatKey(ctx)) return null;
    const rows = listPreviousFloorRows(end,{chatId});
    if (!rows.length) return null;
    const key = currentChatKey(ctx), scope = snapshotScope(ctx,key);
    const clearThrough = overridesFor(key).clearedThroughFloor ?? -1;
    const draft = readAnchorDraft(anchorDraftId(ctx));
    const anchors = draft?.draftCharacters?.length ? draft.draftCharacters :
      bookIdentity === currentBookIdentity(ctx) && latestState.chatId === key ? latestState.anchoredCharacters : [];
    const settings = getSettings?.() ?? getStore?.()?.read?.()?.livingJapanSettings;
    const userInStory = settings?.castNarrativeIdentity === 'user_in_story';
    const roster = userInStory ? anchors : anchors.filter(p=>!p.isPlayerPersona);
    const card = ctx.characters?.[ctx.characterId];
    const cardName = card?.name || card?.data?.name || '';
    let perspectiveNames = [];
    if (userInStory) {
      perspectiveNames = [ctx.name1,...roster.filter(p=>p.isPlayerPersona).flatMap(p=>[p.name,...(p.aliases || [])])];
    } else if ((ctx.groupId == null || ctx.groupId === '') && !isContainerCardName(cardName,card)) {
      const named = roster.filter(p=>p.name === cardName || p.aliases?.includes(cardName));
      perspectiveNames = named.length === 1 ? [named[0].name,...(named[0].aliases || [])] : [cardName];
    }
    const history = [], disclosed = Object.create(null), view=selectedTimeline(ctx);
    const outstanding = new Set(rows.map(r=>r.name));
    let floors = 0;
    for (let i = Math.min(end,ctx.chat.length)-1; i > clearThrough; i--) {
      const msg = ctx.chat[i];
      if (!view.steps[i]?.valid) continue;
      const receipt = readSwipeExtra(msg,'livingJapanCastDisclosure');
      if (floors >= 6 && !outstanding.size) break;
      if (floors >= 6 && !receipt) continue;
      const floor = readStoryFloor(msg);
      if (floor?.role !== 'assistant') continue;
      if (receipt && (!receipt.timelineKey || receipt.timelineKey===view.steps[i].key) && receipt.body === disclosureBodyKey(floor.text)) {
        for (const [name,marker] of Object.entries(receipt.markers)) if (outstanding.delete(name)) disclosed[name] = marker;
      }
      if (floors++ >= 6) continue;
      const snapshot = lookupAssistantFloorRows(scope,i,msg,view);
      if (snapshot?.rows?.length) history.unshift({floorIndex:i,rows:snapshot.rows,scene:{location:landedCastScene(floor.text,false,settings).mainLocationLabel || ''}});
    }
    return buildCastMainContext({rows,history,roster,perspectiveNames:perspectiveNames.filter(Boolean),
      narrative,playerInput:semanticFloorText(playerInput,settings),interactions,disclosed});
  }

  function clearSubApiSnapshots(chatId = '') {
    if (chatId) subApiSnapshots.delete(snapshotScope(getContext?.() || {},String(chatId)));
    else subApiSnapshots.clear();
    if (persistSubSnapshots) writePersistedSubCastSnapshots(subApiSnapshots);
  }

  async function resolveSceneForChat(chatSlice = []) {
    const { engine, catalog, prepareRequest, settings, readPath } = currentPathContext();
    return resolveCurrentMainScene({
      chat: Array.isArray(chatSlice) ? chatSlice : [],
      engine,
      settings,
      catalog,
      prepareRequest,
      resolveRecentPath: path => readPath(path, null, false),
    });
  }

  return {
    getState: () => latestState,
    timelineKey,isTimelineFloor,syncTimeline,timelineSelection,
    invalidateWorldbooks,
    readActiveCharacters,
    getPostReplyCardInfo,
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
    mainContext,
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
