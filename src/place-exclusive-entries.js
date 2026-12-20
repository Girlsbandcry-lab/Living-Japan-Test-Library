import {markConditionPair,mountConditionShelf,sceneWordHint} from '../ui/material-condition-fields.js';
import {pointNext,showChange,acknowledge,writerActions} from '../ui/guide-feedback.js';
import { placeStorageId } from './place-identities.js';
import { getPlaceEditionSources, localProse, placeEditionLabel } from './place-prose-sources.js';
import { isPlaceEntityId, legacyOfficialExclusiveId } from './place-numbers.js';
import { clock, monthDay, evaluateConditionWindow, validateConditions, calendarWeekChoices, formatWeekdaysLabel, normalizeWeekdays, WEEKDAY_ORDER, WEEKDAY_SHORT_LABELS } from './material-conditions.js';
import { createSmartTextScanner } from './smart-name-folding.js';
import {displayCalendarMonthDay,fixedCalendarMonthDay} from './material-calendar-axis.js';
import {calendarSeasons,calendarSeasonLabel} from './calendar-seasons.js';
import {fitsLocalCalendar,resolveWorldCalendar,registeredWorldCalendars,calendarNumbers,calendarReference,usesCalendar} from './world-calendar.js';
import {numberedScopeId} from './scope-numbers.js';
import {builtinWeather,calendarWeatherLabels,weatherCalendar} from './gregorian-preset.js';

// LJ-PLACE-EXCLUSIVE-ENTRIES-HOOK-V1
// Reserved adapter & data contract for Place-Exclusive Conditional Entries
// (点位专属条件词条：非常驻、仅命中本地点且满足前置时段/季节/天气/触发词时生效，与通用词条库隔离).
// Stays read-safe and non-destructive until backend engine & session persistence hooks are wired.

export const PLACE_EXCLUSIVE_CONTRACT_VERSION = 1;
export const PLACE_EXCLUSIVE_STORAGE_KEY = 'placeExclusiveEntries';
export const PLACE_EXCLUSIVE_ORDER_KEY = 'placeExclusiveOrder';
export const stablePlaceExclusiveEntryId = entry => legacyOfficialExclusiveId(entry.legacyOfficialEntry) || entry.id;

// LJ-R51-EXCLUSIVE-ORDER: one optional sequence overlays the winning entries; unlisted entries retain their relative order.
export function orderPlaceExclusiveEntries(entries, order) {
  if (!Array.isArray(order) || !order.length || entries.length < 2) return entries;
  const byId = new Map(entries.flatMap(entry => [[entry.id,entry],[stablePlaceExclusiveEntryId(entry),entry]]));
  const picked = new Set(order.map(ref => byId.get(typeof ref === 'string' ? ref : legacyOfficialExclusiveId(ref))).filter(Boolean));
  return [...picked, ...entries.filter(entry => !picked.has(entry))];
}

export function moveExclusiveEntries(entries, entryId, direction) {
  const from = entries.findIndex(entry => entry.id === entryId || stablePlaceExclusiveEntryId(entry) === entryId);
  if (from < 0) throw new Error('当前写入目标没有这条专属切片，请打开对应地点的编辑页。');
  const to = from + direction;
  if (to < 0 || to >= entries.length) return null;
  const ordered = [...entries];
  const [entry] = ordered.splice(from,1);
  ordered.splice(to,0,entry);
  return ordered;
}

export function normalizePlaceExclusiveOrderMap(value) {
  return Object.fromEntries(Object.entries(value || {}).flatMap(([id,order]) => {
    if (!isPlaceEntityId(id) || !Array.isArray(order)) return [];
    const ids = [...new Set(order.filter(ref => typeof ref === 'string' && ref.trim()).map(ref => ref.trim()))];
    return ids.length ? [[id,ids]] : [];
  }));
}

const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[ch]);

export function normalizePlaceExclusiveEntry(raw = {}, fallbackPlaceId = '', { allowWithdrawn = false, defaultSource = '' } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const id = String(raw.id || '').trim();
  const placeId = String(raw.placeId || fallbackPlaceId || '').trim();
  if (!id) return null;
  if (raw.withdrawn === true) {
    if (!allowWithdrawn) return null;
    return {
      id,
      placeId,
      title: String(raw.title || raw.name || id).trim(),
      withdrawn: true,
      ...(raw.updatedAt ? { updatedAt: String(raw.updatedAt) } : {}),
    };
  }
  if (allowWithdrawn && (raw.stateOnly === true || (raw.source === 'author' && raw.enabled === false && raw.customized !== true))) {
    return { id, stateOnly: true, enabled: raw.enabled !== false };
  }
  const title = String(raw.title || raw.name || '').trim();
  if (!title) return null;
  const cond = raw.conditions && typeof raw.conditions === 'object' && !Array.isArray(raw.conditions) ? raw.conditions : {};
  const months = Array.isArray(cond.months)
    ? [...new Set(cond.months.map(Number).filter(m => Number.isInteger(m) && m >= 1))]
    : [];
  const monthParts = Array.isArray(cond.monthParts)
    ? [...new Set(cond.monthParts.map(Number).filter(p => [0, 1, 2].includes(p)))]
    : [];
  const weekdays = Array.isArray(cond.weekdays) && cond.weekdays.some(v=>Number.isInteger(v) && v>=7) ? [...new Set(cond.weekdays.filter(v=>Number.isInteger(v)&&v>=0))] : normalizeWeekdays(cond.weekdays);
  const weatherIds=values=>Array.isArray(values) ? [...new Set(values.map(v=>String(v || '').trim()).filter(Boolean))] : [];
  const weatherTypes=weatherIds(cond.weatherTypes), excludedWeatherTypes=weatherIds(cond.excludedWeatherTypes);
  const activationKeywords = Array.isArray(raw.activationKeywords)
    ? [...new Set(raw.activationKeywords.map(v => String(v || '').trim()).filter(Boolean))]
    : [];
  const source = raw.source === 'author' || defaultSource === 'author' ? 'author' : '';
  return {
    id,
    placeId,
    ...(legacyOfficialExclusiveId(raw.legacyOfficialEntry) ? { legacyOfficialEntry:raw.legacyOfficialEntry } : {}),
    ...(raw.realmId && {realmId:raw.realmId}),
    title,
    enabled: raw.enabled !== false,
    conditions: {
      ...(months.length ? { months } : {}),
      ...(monthParts.length ? { monthParts } : {}),
      ...(cond.daysOfMonth?.length ? { daysOfMonth:[...new Set(cond.daysOfMonth)].sort((a,b)=>a-b) } : {}),
      ...(weekdays.length ? { weekdays } : {}),
      ...(cond.startDate ? { startDate: String(cond.startDate).trim() } : {}),
      ...(cond.endDate ? { endDate: String(cond.endDate).trim() } : {}),
      ...(cond.startTime ? { startTime: String(cond.startTime).trim() } : {}),
      ...(cond.endTime ? { endTime: String(cond.endTime).trim() } : {}),
      ...(weatherTypes.length ? { weatherTypes } : {}),
      ...(excludedWeatherTypes.length ? { excludedWeatherTypes } : {}),
      ...(cond.periodIds?.length && {periodIds:[...new Set(cond.periodIds)]}),
      ...(cond.seasons?.length && {seasons:[...new Set(cond.seasons)]}),
    },
    activationKeywords,
    ...(Array.isArray(raw.supersededEventIds) ? {supersededEventIds:[...new Set(raw.supersededEventIds.filter(id=>typeof id==='string' && id.trim()))]} : {}),
    body: typeof raw.body === 'string' ? raw.body : '',
    ...(source ? { source } : {}),
    ...(raw.customized === true ? { customized: true } : {}),
    ...(raw.updatedAt ? { updatedAt: String(raw.updatedAt) } : {}),
  };
}

export function normalizePlaceExclusiveMap(rawMap = {}, options = {}) {
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return {};
  const output = {};
  for (const [placeId, list] of Object.entries(rawMap)) {
    if (!isPlaceEntityId(placeId)) continue;
    const items = Array.isArray(list) ? list : Object.values(list || {});
    const normalized = items.map(item => normalizePlaceExclusiveEntry(item, placeId, options)).filter(Boolean);
    if (normalized.length) output[placeId] = normalized;
  }
  return output;
}

export function normalizePlaceExclusiveOverlayMap(rawMap = {}) {
  return normalizePlaceExclusiveMap(rawMap, { allowWithdrawn: true });
}

export function sameExclusiveEntryContent(left, right, { ignoreEnabled = false } = {}) {
  if (!left || !right) return false;
  const a = normalizePlaceExclusiveEntry(left, left.placeId || '');
  const b = normalizePlaceExclusiveEntry(right, right.placeId || '');
  if (!a || !b) return false;
  return a.title === b.title &&
    a.realmId === b.realmId &&
    (ignoreEnabled || a.enabled === b.enabled) &&
    a.body === b.body &&
    JSON.stringify(a.conditions) === JSON.stringify(b.conditions) &&
    JSON.stringify(a.supersededEventIds || []) === JSON.stringify(b.supersededEventIds || []) &&
    JSON.stringify(a.activationKeywords) === JSON.stringify(b.activationKeywords);
}

export function mergePlaceExclusiveEntriesForPlace(placeId, authorList = [], userOverlayList = [], order) {
  const pid = String(placeId || '').trim();
  const authItems = (Array.isArray(authorList) ? authorList : Object.values(authorList || {}))
    .map(item => normalizePlaceExclusiveEntry(item, pid, { defaultSource: 'author' }))
    .filter(Boolean);
  const userItems = (Array.isArray(userOverlayList) ? userOverlayList : Object.values(userOverlayList || {}))
    .map(item => normalizePlaceExclusiveEntry(item, pid, { allowWithdrawn: true }))
    .filter(Boolean);
  if (!authItems.length) return orderPlaceExclusiveEntries(userItems.filter(item => !item.withdrawn && !item.stateOnly),order);
  if (!userItems.length) return orderPlaceExclusiveEntries(authItems,order);
  const authIds = new Set(authItems.flatMap(item => [item.id,legacyOfficialExclusiveId(item.legacyOfficialEntry)]).filter(Boolean));
  const userById = new Map(userItems.map(item => [item.id, item]));
  const merged = [];
  for (const auth of authItems) {
    const over = userById.get(auth.id) || userById.get(legacyOfficialExclusiveId(auth.legacyOfficialEntry));
    if (!over) {
      merged.push(auth);
      continue;
    }
    if (over.withdrawn) continue;
    if (over.stateOnly) {
      merged.push({ ...auth, enabled: over.enabled });
      continue;
    }
    const customized = !sameExclusiveEntryContent(auth, over, { ignoreEnabled: true });
    const nextItem = { ...over, id:auth.id, ...(auth.legacyOfficialEntry ? {legacyOfficialEntry:auth.legacyOfficialEntry} : {}), source: 'author' };
    if (customized) nextItem.customized = true;
    else delete nextItem.customized;
    merged.push(nextItem);
  }
  for (const userItem of userItems) {
    if (userItem.withdrawn || userItem.stateOnly || authIds.has(userItem.id)) continue;
    const clean = { ...userItem };
    delete clean.source;
    delete clean.customized;
    merged.push(clean);
  }
  return orderPlaceExclusiveEntries(merged,order);
}

export function mergePlaceExclusiveMaps(authorMap = {}, userOverlayMap = {}, orderByPlace = {}) {
  const aValid = authorMap && typeof authorMap === 'object' && !Array.isArray(authorMap) ? authorMap : {};
  const uValid = userOverlayMap && typeof userOverlayMap === 'object' && !Array.isArray(userOverlayMap) ? userOverlayMap : {};
  const pids = new Set([...Object.keys(aValid), ...Object.keys(uValid)].filter(isPlaceEntityId));
  const output = {};
  for (const pid of pids) {
    const merged = mergePlaceExclusiveEntriesForPlace(pid, aValid[pid], uValid[pid], orderByPlace?.[pid]);
    if (merged.length) output[pid] = merged;
  }
  return output;
}

export function computeUserExclusiveOverlayForPlace(placeId, authorList = [], desiredActiveList = []) {
  const pid = String(placeId || '').trim();
  const authItems = (Array.isArray(authorList) ? authorList : Object.values(authorList || {}))
    .map(item => normalizePlaceExclusiveEntry(item, pid, { defaultSource: 'author' }))
    .filter(Boolean);
  const desiredItems = (Array.isArray(desiredActiveList) ? desiredActiveList : Object.values(desiredActiveList || {}))
    .map(item => normalizePlaceExclusiveEntry(item, pid))
    .filter(Boolean);
  if (!authItems.length) {
    return desiredItems.filter(item => !item.withdrawn).map(item => {
      const clean = { ...item };
      delete clean.source;
      delete clean.customized;
      return clean;
    });
  }
  const authIds = new Set(authItems.map(item => item.id));
  const desiredById = new Map(desiredItems.map(item => [item.id, item]));
  const delta = [];
  for (const auth of authItems) {
    const target = desiredById.get(auth.id);
    const stableId = legacyOfficialExclusiveId(auth.legacyOfficialEntry) || auth.id;
    if (!target || target.withdrawn) {
      delta.push({ id: stableId, placeId: pid, title: auth.title, withdrawn: true });
      continue;
    }
    if (!sameExclusiveEntryContent(auth, target)) {
      const customized = !sameExclusiveEntryContent(auth, target, { ignoreEnabled: true });
      delta.push(customized ? { ...target, id:stableId, source: 'author', customized: true } : { id: stableId, enabled: target.enabled, stateOnly: true });
    }
  }
  for (const item of desiredItems) {
    if (item.withdrawn || authIds.has(item.id)) continue;
    const clean = { ...item };
    delete clean.source;
    delete clean.customized;
    delta.push(clean);
  }
  return delta;
}

export function placeExclusiveCapability(ui) {
  const engine = ui?.engine || ui?.bridge?.session?.engine;
  const runtime = ui?.bridge?.session?.runtime;
  const engineReady = Boolean(
    engine?.supportsPlaceExclusiveEntries ||
    typeof engine?.placeExclusiveEntriesFor === 'function' ||
    typeof engine?.evaluatePlaceExclusiveEntries === 'function'
  );
  const writeReady = Boolean(
    typeof runtime?.savePlaceExclusiveEntries === 'function' ||
    typeof runtime?.openPlaceExclusiveEditor === 'function'
  );
  return {
    contractVersion: PLACE_EXCLUSIVE_CONTRACT_VERSION,
    storageKey: PLACE_EXCLUSIVE_STORAGE_KEY,
    engineReady,
    writeReady,
    ready: engineReady && writeReady,
  };
}

export function resolveExclusivePlaceId(ui, entity) {
  if (!entity) return '';
  const data = (ui?.engine || ui?.bridge?.session?.engine)?.data;
  return (data ? placeStorageId(entity, data) : '') || entity.id || '';
}

export function listPlaceExclusiveEntries(ui, entity) {
  if (!entity || entity.browseOnly) return [];
  const engine = ui?.engine || ui?.bridge?.session?.engine;
  const storeData = ui?.bridge?.session?.runtime?.readPlaceData?.() || ui?.bridge?.store?.read?.() || {};
  const placeId = resolveExclusivePlaceId(ui, entity);
  if (typeof engine?.placeExclusiveEntriesFor === 'function') {
    const rows = engine.placeExclusiveEntriesFor(placeId, storeData) || [];
    return rows.map(item => normalizePlaceExclusiveEntry(item, placeId)).filter(Boolean);
  }
  return mergePlaceExclusiveEntriesForPlace(
    placeId,
    entity.exclusiveEntries || [],
    storeData?.[PLACE_EXCLUSIVE_STORAGE_KEY]?.[placeId] || [],
    storeData?.[PLACE_EXCLUSIVE_ORDER_KEY]?.[placeId]
  );
}

export function exclusiveEntryConditionText(entry, { includeTime = true,includeKeywords = true,calendarSpec,asParts=false } = {}) {
  if (!entry) return asParts?[]:'';
  const c = entry.conditions || {};
  const parts = [];
  if (c.seasons?.length) parts.push(c.seasons.map(id=>calendarSeasonLabel(id,calendarSpec)).join('／'));
  if (c.periodIds?.length) parts.push(c.periodIds.map(id=>calendarSpec?.customPeriods?.find(p=>p.id===id)?.name || '作品时段').join('／'));
  if (c.months?.length) parts.push(calendarSpec?.months?.length ? c.months.map(i=>calendarSpec.months[i-1]?.name || '原月份已移除').join('、') : `${c.months.join('、')}月`);
  if (c.monthParts?.length) parts.push(c.monthParts.map(p => ['上旬', '中旬', '下旬'][p]).filter(Boolean).join('、'));
  if (c.startDate && c.endDate) parts.push([c.startDate,c.endDate].map(d=>displayCalendarMonthDay(d,calendarSpec)).join('至'));
  if (c.weekdays?.length) parts.push(calendarSpec?.weekMode==='custom_cycle' ?
    c.weekdays.map(n=>calendarSpec.weekNames[n] || '原循环日已移除').join('、') :
    calendarWeekChoices(calendarSpec).length ? formatWeekdaysLabel(c.weekdays) : '当地不区分星期');
  if (c.daysOfMonth?.length) parts.push('每月'+c.daysOfMonth.join('、')+'日');
  if (includeTime && c.startTime && c.endTime) parts.push(`${c.startTime}–${c.endTime}`);
  if (c.weatherTypes?.length || c.excludedWeatherTypes?.length) {
    const labels=calendarWeatherLabels(calendarSpec);
    const names=ids=>ids.map(id=>labels.get(id) || '当地未设此天象').join('／');
    if(c.weatherTypes?.length)parts.push(names(c.weatherTypes));
    if(c.excludedWeatherTypes?.length)parts.push('排除'+names(c.excludedWeatherTypes));
  }
  if (includeKeywords && entry.activationKeywords?.length) parts.push(`触发词×${entry.activationKeywords.length}`);
  if (!parts.length && !(!includeTime && c.startTime && c.endTime || !includeKeywords && entry.activationKeywords?.length))
    parts.push('命中本地点时按设定条件触发');
  return asParts?parts:parts.join(' · ');
}

export const exclusiveBodyChars = entry => String(entry.body || '').trim().length;
export function exclusiveCharTag(item, draftLabel) {
  const label = item.source === 'author' ? (item.customized ? '自带已改' : '自带') : '个人';
  return '<span class="lj-exclusive-char-tag">'+esc(draftLabel || label)+'·'+exclusiveBodyChars(item)+'字</span>';
}
export function exclusiveConditionPills(item,source,calendarSpec,draftLabel) {
  const label = source?.base ? '原稿 · '+placeEditionLabel(source.base) : source?.key!==localProse && placeEditionLabel(source);
  const edition = label ? '<span class="lj-exclusive-cond">'+esc(label)+'</span>' : '';
  const words=item.activationKeywords?.length ? '<span class="lj-exclusive-cond lj-exclusive-words">场内触发词：'+esc(item.activationKeywords.join('、'))+'</span>' : '';
  return '<div class="lj-exclusive-conditions">'+exclusiveCharTag(item,draftLabel)+edition+exclusiveEntryConditionText(item,{includeTime:false,includeKeywords:false,calendarSpec,asParts:true})
    .map(text => '<span class="lj-exclusive-cond">'+esc(text)+'</span>').join('')+words+'</div>';
}
export function exclusivePausedBadge(item) {
  return item.enabled === false ? '<span class="lj-paused-badge">⏸ 已暂停</span>' : '';
}
export function exclusiveStoryTimeStatus(conditions, storyState) {
  const startTime = conditions?.startTime, endTime = conditions?.endTime;
  if (!startTime || !endTime) return null;
  const at = storyState?.clockEndpoint || storyState?.timeRange?.endPoint || null;
  if (!at || !Number.isFinite(at.minutes)) return null;
  const stateWithClock = storyState?.clockEndpoint === at ? storyState : { ...storyState, clockEndpoint: at };
  const full = evaluateConditionWindow(conditions, stateWithClock, { leadMinutes: 0 });
  if (!full.matched) {
    if (full.reason === 'time_window_mismatch') {
      const { startTime: _s, endTime: _e, ...nonTime } = conditions;
      const condOk = evaluateConditionWindow(nonTime, stateWithClock, { leadMinutes: 0 }).matched;
      return { tone: 'closed', label: condOk ? '非生效时段' : '条件未命中' };
    }
    return { tone: 'closed', label: '条件未命中' };
  }
  const [eh, em] = String(endTime).split(':').map(Number);
  if (Number.isFinite(eh) && Number.isFinite(em)) {
    const remain = (((eh * 60 + em) - at.minutes) % 1440 + 1440) % 1440;
    if (remain >= 0 && remain <= 60) return { tone: 'closing', label: '临近结束' };
  }
  return { tone: 'open', label: '时段生效中' };
}
export function exclusiveTimeStatusBadge(item, storyState) {
  if (!item || item.enabled === false) return '';
  const st = exclusiveStoryTimeStatus(item.conditions, storyState);
  return st ? `<span class="lj-exclusive-time-status" data-time-tone="${st.tone}">${esc(st.label)}</span>` : '';
}
export function exclusiveCountMarkup(entries) {
  const paused = entries.filter(entry => entry.enabled === false).length;
  const chars = entries.reduce((sum,item) => sum + exclusiveBodyChars(item), 0);
  return entries.length+' 条 · '+(paused ? '<span class="lj-paused-count">'+paused+' 暂停</span> · ' : '')+'共 '+chars+'字';
}

// LJ-R46-EXCLUSIVE-FOLD: keep display choices for the current location in each view.
const proseViews = new WeakMap();
function exclusiveCalendarEntry(data,entry) {
  const id=entry?.realmId;
  const realmId=id && calendarReference(data || {},id);
  return realmId && realmId!==id?{...entry,realmId}:entry;
}
export function exclusiveCalendarSpec(data,entry,local) {
  entry=exclusiveCalendarEntry(data,entry);
  const current=local || resolveWorldCalendar(data,entry?.placeId);
  if(!entry?.realmId || fitsLocalCalendar(current,entry))return weatherCalendar(current);
  // 已移到别处的专属片保留原条件。这里不能拿新历法同号的天象给原片改名。
  const calendars=registeredWorldCalendars(data),original=calendars.get(entry.realmId);
  const inactiveNumber=numberedScopeId(entry.realmId) || calendarNumbers(data,calendars).get(entry.realmId);
  return {...(entry.realmId==='gregorian'?{}:original),realmId:'@inactive',customWeathers:[],inactive:true,inactiveNumber};
}

export function exclusiveProseView(ui, entity, context, entries) {
  let views = ui && proseViews.get(ui);
  if (!views) { views = new Map(); if (ui) proseViews.set(ui, views); }
  const mapReader = context === 'reader' && ui?.state?.page === 'map';
  const viewKey = mapReader ? 'map-reader:' + entity.id : context;
  let state = views.get(viewKey);
  const defaultFold = context === 'detail' && entries.length >= 2;
  if (!state || state.place !== entity.id || state.defaultFold !== defaultFold || state.mapReader !== mapReader) {
    state = {place:entity.id, defaultFold, mapReader, override:null, rows:new Map()};
    views.set(viewKey,state);
    if(mapReader)entries.forEach((item,index)=>state.rows.set(item.id,index!==0));
  }
  const collapsed = item => state.rows.get(item.id) ?? state.override ?? defaultFold;
  const expand = mapReader ? entries.some(collapsed) : entries.every(collapsed);
  const data = (ui?.engine || ui?.bridge?.session?.engine)?.data;
  const placeId = data?.placeEditionSources && resolveExclusivePlaceId(ui,entity);
  const sources = data?.placeEditionSources?.[placeId] && getPlaceEditionSources(data,placeId).exclusive;
  const local = data && entries.length ? resolveWorldCalendar(data,entity) : null;
  return {
    viewKey,
    conditions: item => exclusiveConditionPills(item,sources?.[item.id],exclusiveCalendarSpec(data,item,local),ui?.studio?.sliceLabel(entity.id,item.id,context)),
    rowClass: item => collapsed(item) ? ' is-prose-collapsed' : '',
    title: item => {
      const c = item.conditions;
      const time = c?.startTime && c.endTime ? '<span class="lj-paper-time-pill">⏱ '+esc(c.startTime)+'–'+esc(c.endTime)+'</span>' : '';
      return '<button type="button" class="lj-exclusive-prose-title" data-exclusive-prose="one" aria-expanded="'+!collapsed(item)+'">'+esc(item.title)+'</button>'+time;
    },
    toggleAll: entries.length < 2 ? '' : '<button type="button" class="lj-button lj-mini-act" data-exclusive-prose="all" aria-pressed="'+expand+'">'+(expand?'全部展开':'全部收起')+'</button>',
  };
}
export function toggleExclusiveProse(ui, event) {
  const button = event.target.closest('[data-exclusive-prose]');
  if (!button) return false;
  const section = button.closest('[data-exclusive-prose-scope]');
  const state = proseViews.get(ui)?.get(section?.dataset.exclusiveProseScope);
  if (!state) return false;
  const rows = [...section.querySelectorAll('[data-exclusive-entry]')];
  const single = button.dataset.exclusiveProse === 'one';
  const changed = single ? [button.closest('[data-exclusive-entry]')] : rows;
  const expanded = row => !row.classList.contains('is-prose-collapsed');
  const fold = state.mapReader ? changed.every(expanded) : changed.some(expanded);
  if (!single) { state.override = fold; state.rows.clear(); }
  for (const row of changed) {
    if (single) state.rows.set(row.dataset.exclusiveEntry,fold);
    row.classList.toggle('is-prose-collapsed',fold);
    row.querySelector('[data-exclusive-prose="one"]').setAttribute('aria-expanded',String(!fold));
  }
  const all = section.querySelector('[data-exclusive-prose="all"]');
  if (all) {
    const allCollapsed = state.mapReader ? !rows.every(expanded) : rows.every(row => !expanded(row));
    all.setAttribute('aria-pressed',String(allCollapsed));
    all.textContent = allCollapsed ? '全部展开' : '全部收起';
  }
  event.stopPropagation();
  return true;
}
export function renderPlaceExclusiveSection(ui, entity, { context = 'detail', simple = false, entries = listPlaceExclusiveEntries(ui, entity), heading = '<strong>专属切片</strong>', cardFolded = false } = {}) {
  if (!entity || entity.browseOnly) return '';
  if (simple && !entries.length) return '';
  const cap = placeExclusiveCapability(ui);
  const placeId = resolveExclusivePlaceId(ui, entity);
  const view = exclusiveProseView(ui,entity,context,entries);

  const badgeHTML = entries.length
    ? `<span class="lj-exclusive-badge is-count">${exclusiveCountMarkup(entries)}</span>`
    : cap.ready
      ? '<span class="lj-exclusive-badge">暂无</span>'
      : '<span class="lj-exclusive-badge is-reserved" title="当前版本暂不支持专属切片">暂不可用</span>';

  const actionHTML = simple
    ? ''
    : cap.ready
      ? `<button type="button" class="lj-button is-accent lj-mini-act" data-exclusive-action="create" data-place-id="${esc(placeId)}">＋新增专属切片</button>`
      : `<button type="button" class="lj-button lj-mini-act is-reserved-hook" data-exclusive-action="reserved-info" data-place-id="${esc(placeId)}" title="查看专属切片说明">专属切片说明</button>`;

  const liveStoryState = ui?.bridge?.session?.runtime?.getLastPreview?.()?.diagnostics?.storyState
    || ui?.bridge?.session?.runtime?.getLastActualInjection?.()?.diagnostics?.storyState || null;
  const listHTML = entries.length
    ? `<ul class="lj-exclusive-list">${entries.map((item,index) => {
      const action = (cmd, label, title = '', disabled = false) => `<button type="button" class="lj-button lj-mini-act" data-exclusive-action="${cmd}" data-place-id="${esc(placeId)}" data-entry-id="${esc(item.id)}"${title ? ' aria-label="'+title+'" title="'+title+'"' : ''}${disabled ? ' disabled' : ''}>${label}</button>`;
      const runtime = ui.bridge.session?.runtime;
      const order = entries.length > 1 && runtime?.movePlaceExclusiveEntry
        ? action('move-up','↑','上移切片',index === 0) + action('move-down','↓','下移切片',index === entries.length-1) : '';
      const controls = !simple && cap.ready ? order + action('edit','编辑') + action('duplicate','复制') + action('toggle',item.enabled===false?'启用':'暂停') : '';
      const body = '<p class="lj-exclusive-prose">'+esc(item.body || '尚无正文')+'</p>';
      const preview=item.body?'<span class="lj-region-preview" aria-hidden="true">'+esc(String(item.body).trim().slice(0,180))+'</span>':'';
      return `<li class="lj-exclusive-item lj-region-slice${view.rowClass(item)}${item.enabled===false?' is-paused':''}" data-exclusive-entry="${esc(item.id)}" tabindex="-1">
        <div class="lj-exclusive-item-main">
          <div class="lj-region-hit"><small>#${index+1}</small>${view.title(item)}${exclusivePausedBadge(item)}${exclusiveTimeStatusBadge(item, liveStoryState)}${view.conditions(item)}${preview}</div>
          ${controls?'<span class="lj-exclusive-tools">'+controls+'</span>':''}
        </div>${body}</li>`;
    }).join('')}</ul>`
    : context === 'detail' && cap.ready ? ''
    : context === 'editor' && cap.ready ? '<p class="lj-exclusive-note">只在此地点生效，还要满足本条设置的条件。</p>'
    : `<p class="lj-exclusive-note">非常驻 · 仅命中本地点且满足前置时段／天气／触发词时生效，留在本地点名下，不混入通用词条库${cap.ready ? '。' : '（前端接口已预留，待引擎接入判定后启用）。'}</p>`;

  const withdrawn = simple ? []
    : (ui.bridge.store?.read?.()?.[PLACE_EXCLUSIVE_STORAGE_KEY]?.[placeId] || []).filter(item => item.withdrawn);
  const restoreRows = withdrawn.length ? '<details class="lj-withdrawn"><summary>已撤下 ' + withdrawn.length + ' 条自带切片 · 展开恢复</summary>' +
    withdrawn.map(item => '<div class="lj-withdrawn-row"><span>' + esc(item.title || item.id) + '</span><button type="button" data-exclusive-action="restore" data-entry-id="' + esc(item.id) + '" data-place-id="' + esc(placeId) + '">恢复</button></div>').join('') + '</details>' : '';
  return `<section class="lj-exclusive-card${cardFolded ? ' is-browse-folded' : ''}" data-exclusive-section="${esc(context)}" data-exclusive-prose-scope="${esc(context)}" data-exclusive-ready="${cap.ready}">` +
    `<header class="lj-exclusive-head"><div class="lj-exclusive-title">${heading}${badgeHTML}</div><div class="lj-exclusive-head-actions">${view.toggleAll}${actionHTML}</div></header>` +
    `${listHTML}${restoreRows}</section>`;
}

export async function handlePlaceExclusiveAction(ui, buttonNode, entity, {onAfterSave, draft, writeTarget} = {}) {
  if (!buttonNode) return false;
  const cmd = buttonNode.dataset.exclusiveAction;
  if (!cmd) return false;
  const cap = placeExclusiveCapability(ui);
  const runtime = ui?.bridge?.session?.runtime;
  if (cmd === 'reserved-info' || !cap.ready) {
    ui?.notify?.('专属切片只在此地点生效，当前版本暂不支持编辑。');
    return true;
  }
  if (['create','edit','duplicate'].includes(cmd) && typeof runtime?.openPlaceExclusiveEditor === 'function') {
    const id = buttonNode.dataset.entryId;
    const args = [entity, cmd === 'edit' ? id : null, buttonNode.ownerDocument];
    if (ui.ask || onAfterSave || draft || cmd === 'duplicate') args.push({ask:ui.ask, onAfterSave, draft,
      writeTarget:writeTarget || {type:'personal'},
      duplicateFromId:cmd === 'duplicate' ? id : null});
    return runtime.openPlaceExclusiveEditor(...args);
  }
  if (draft) {
    const id = buttonNode.dataset.entryId;
    const rows = cmd === 'toggle'
      ? draft.entries.map(row => row.id === id ? {...row,enabled:row.enabled === false} : row)
      : cmd === 'move-up' || cmd === 'move-down' ? moveExclusiveEntries(draft.entries,id,cmd === 'move-up' ? -1 : 1) : null;
    if (rows) draft.apply(rows);
    return Boolean(rows);
  }
  if (cmd === 'move-up' || cmd === 'move-down') {
    if (typeof runtime?.movePlaceExclusiveEntry !== 'function') return false;
    await runtime.movePlaceExclusiveEntry(resolveExclusivePlaceId(ui, entity), buttonNode.dataset.entryId, cmd === 'move-up' ? -1 : 1, {writeTarget});
    return true;
  }
  if (cmd === 'toggle') {
    const placeId = resolveExclusivePlaceId(ui, entity);
    if (runtime.togglePlaceExclusive) await runtime.togglePlaceExclusive(placeId,buttonNode.dataset.entryId,{writeTarget});
    else {
      const rows = listPlaceExclusiveEntries(ui, entity).map(item => item.id === buttonNode.dataset.entryId ? {...item,enabled:item.enabled===false} : item);
      await runtime.savePlaceExclusiveEntries(placeId,rows);
    }
    return true;
  }
  if (cmd === 'restore') {
    return runtime.restoreWithdrawnExclusive(buttonNode.dataset.placeId, buttonNode.dataset.entryId, {writeTarget});
  }
  return false;
}


export function matchPlaceExclusiveEntry(entry, storyState = {}, messageTexts = [], {data,...options} = {}) {
  if (!entry || entry.enabled === false) return { matched: false, reason: 'disabled' };
  const body = String(entry.body || '').trim();
  if (!body) return { matched: false, reason: 'empty_body' };
  const c = entry.conditions || {};
  if(!fitsLocalCalendar(options.calendarSpec?options:storyState,exclusiveCalendarEntry(data,entry)))return {matched:false,reason:'realm_mismatch'};
  try { validateConditions(c,options.calendarSpec || storyState?.calendarSpec); } catch { return { matched: false, reason: 'invalid_condition' }; }

  const dated=['months','monthParts','weekdays','daysOfMonth','startDate','endDate'].some(key=>c[key]?.length);
  const sky=weatherCalendar(storyState,options.calendarSpec || storyState?.calendarSpec);
  const allowUnknownWeather=dated && c.weatherTypes?.every(id=>builtinWeather(id,sky));
  const window = evaluateConditionWindow(c, storyState, {...options,allowUnknownWeather});
  if (!window.matched) return window;
  if (Array.isArray(entry.activationKeywords) && entry.activationKeywords.length) {
    const records = (messageTexts || []).map(item =>
      typeof item === 'string' ? { text: item, entry: null } : { text: String(item?.text ?? ''), entry: item }
    ).filter(r => r.text.trim().length > 0);
    for (const rec of records) {
      const scanner = createSmartTextScanner([rec.text]);
      const hit = entry.activationKeywords.find(kw => kw && scanner.hasMatch(kw));
      if (hit) return { ...window, trigger: hit, entry: rec.entry };
    }
    return { matched: false, reason: 'keyword_mismatch' };
  }
  return { ...window, trigger: null, entry: null };
}

// LJ-R12-EXCLUSIVE: keep the form in the window that owns the place and its theme.
const exclusiveTimePresets = {
  '白天':['09:00','17:00'],'傍晚':['17:00','20:00'],'夜间':['18:00','23:00'],'跨夜':['22:00','05:00'],'清空':['','']
};
const exclusiveOptions = {
  months: Array.from({length:12}, (_,i) => [i+1, (i+1)+'月']),
  monthParts: ['上旬','中旬','下旬'].map((label,i) => [i,label]),
  weekdays: WEEKDAY_ORDER.map(day => [day,WEEKDAY_SHORT_LABELS[day]]),
};
const exclusivePresets = {
  months: {'春':[3,4,5],'夏':[6,7,8],'秋':[9,10,11],'冬':[12,1,2],'清空':[]},
  monthParts:{'清空':[]}, weekdays:{'平日':[1,2,3,4,5],'周末':[6,0],'清空':[]}, weatherTypes:{'清空':[]}, excludedWeatherTypes:{'清空':[]},
};

function exclusivePicker(key,label,conditions,options,presetGroups) {
  if(!options[key].length)return '';
  const presets=Object.keys(presetGroups[key]).map(name => {
    const clearState = name === '清空' ? ' data-clear-ready="'+Boolean(conditions[key]?.length)+'"' : '';
    return '<button type="button" class="lj-button" data-ex-preset="'+name+'"'+clearState+'>'+name+'</button>';
  }).join('');
  const pills=options[key].map(([value,name]) => '<button type="button" class="lj-button" data-ex-choice="'+esc(value)+'" aria-pressed="'+Boolean(conditions[key]?.includes(value))+'">'+esc(name)+'</button>').join('');
  return '<fieldset class="lj-ex-choices" data-ex-group="'+key+'"><legend>'+label+'</legend><div class="lj-ex-presets">'+presets+'</div><div class="lj-ex-pills">'+pills+'</div></fieldset>';
}

// LJ-R45-EXCLUSIVE-EDITOR: the owning iframe also uses this guard when its shell closes.
export async function requestLeavePlaceExclusiveModal(doc, ask) {
  const editor = doc?.querySelector?.('[data-lj-exclusive-modal]');
  return editor?.requestExclusiveLeave ? editor.requestExclusiveLeave(ask) : true;
}

function confirmExclusiveDraft(doc, ask, switching, inDraft) {
  const title = '还有未保存的修改';
  const message = inDraft ? '将本片修改应用到地点草稿？保存地点后一起生效。' : '离开前可保存或放弃本次专属切片修改。';
  const choices = [
    {id:'cancel', label:'继续编辑'}, {id:'discard', label:inDraft ? '放弃本片修改' : '放弃草稿'},
    {id:'save', label:inDraft ? '应用到草稿' : switching ? '保存并切换' : '保存并关闭', primary:true},
  ];
  if (ask) return ask({title, message, choices});
  const dialog = doc.createElement('dialog');
  if (typeof dialog.showModal !== 'function') return 'discard';
  dialog.className = 'lj-dialog';
  dialog.setAttribute('aria-label',title);
  dialog.innerHTML = '<h3>'+title+'</h3><p>'+message+'</p><div class="lj-dialog-actions">'+choices.map(c =>
    '<button type="button" class="lj-button'+(c.primary?' primary':'')+'" data-choice="'+c.id+'">'+c.label+'</button>').join('')+'</div>';
  return new Promise(resolve => {
    const finish = choice => { dialog.close(); dialog.remove(); resolve(choice); };
    dialog.addEventListener('click', event => {
      const target = event.target.closest('[data-choice]');
      if (target) finish(target.dataset.choice);
    });
    dialog.addEventListener('cancel', event => { event.preventDefault(); finish('cancel'); });
    doc.body.append(dialog);
    dialog.showModal();
  });
}

function confirmExclusiveDelete(doc, ask, isBuiltin, entryTitle) {
  const actionWord = isBuiltin ? '撤下' : '删除';
  const title = `确认${actionWord}专属切片？`;
  const message = isBuiltin
    ? `撤下「${entryTitle || '此切片'}」后将不在本地点生效，之后仍可在详情页「已撤下」列表中恢复。`
    : `永久删除自建专属切片「${entryTitle || '此切片'}」，删除后不可恢复。`;
  const choices = [
    { id: 'cancel', label: '取消' },
    { id: 'confirm', label: `确认${actionWord}`, primary: true },
  ];
  if (ask) return ask({ title, message, choices });
  const dialog = doc.createElement('dialog');
  if (typeof dialog.showModal !== 'function') return 'confirm';
  dialog.className = 'lj-dialog';
  dialog.setAttribute('aria-label', title);
  dialog.innerHTML = '<h3>'+esc(title)+'</h3><p>'+esc(message)+'</p><div class="lj-dialog-actions">'+choices.map(c =>
    '<button type="button" class="lj-button'+(c.primary?' primary':'')+'" data-choice="'+c.id+'">'+c.label+'</button>').join('')+'</div>';
  return new Promise(resolve => {
    const finish = choice => { dialog.close(); dialog.remove(); resolve(choice); };
    dialog.addEventListener('click', event => {
      const target = event.target.closest('[data-choice]');
      if (target) finish(target.dataset.choice);
    });
    dialog.addEventListener('cancel', event => { event.preventDefault(); finish('cancel'); });
    doc.body.append(dialog);
    dialog.showModal();
  });
}

export async function openPlaceExclusiveModal({doc, entity, draftHost, entryId = null, duplicateFromId, existingEntries = [], authorEntries = [], publicEvents = [], calendarSpec, calendarFor, realmId, ask, onSave, onAfterSave}) {
  let periods,seasonOnly,options,weatherLabels,presetGroups;
  const weatherGroups=['weatherTypes','excludedWeatherTypes'];
  const picker=(key,label,c)=>exclusivePicker(key,label,c,options,presetGroups);
  if (!doc?.body || !entity) return false;
  if (doc.querySelector?.('[data-lj-exclusive-modal]') && !await requestLeavePlaceExclusiveModal(doc, ask)) return false;
  let liveEntries = [...existingEntries];
  let activeEntryId = entryId;
  let current = liveEntries.find(item => item.id === activeEntryId);
  if (duplicateFromId) {
    const source = liveEntries.find(item => item.id === duplicateFromId);
    if (!source) return false;
    activeEntryId = null;
    current = {...source, title: source.title.endsWith('（副本）') ? source.title : source.title+'（副本）', enabled:true};
  }
  const opener = doc.activeElement;
  const wrap = doc.createElement('div');
  wrap.id = 'lj-place-exclusive-editor';
  wrap.setAttribute('data-lj-exclusive-modal','');
  if (draftHost) wrap.setAttribute('data-lj-exclusive-draft','');
  const get = key => wrap.querySelector('[data-ex-'+key+']');
  const field = (label,key,type,value='',extra='') => '<label><span>'+label+'</span><input data-ex-'+key+' type="'+type+'" value="'+esc(value)+'" '+extra+'></label>';
  const eventLabels = new Map(publicEvents.map(row => [row.officialEventSourceId || row.id, row]));
  let replacements;
  let initialSnapshot,initialCalendar, savedAny = false, saving = false, confirming = false;
  const baseEntry = () => authorEntries.find(item => item.id === activeEntryId);
  const selectedEvents = () => [...replacements].map(id =>
    '<button type="button" class="lj-button" data-clear-ready="true" data-ex-remove-event="'+esc(id)+'" aria-label="移除 '+esc(eventLabels.get(id)?.title || '原活动未载入')+'">'+esc(eventLabels.get(id)?.title || '原活动未载入')+' ×</button>').join('');
  const heading = () => (activeEntryId ? '编辑' : '新增')+'专属切片' + (draftHost ? ' · 随地点保存' : '');
  function navigation() {
    if (!activeEntryId && liveEntries.length < 2) return '';
    const index = liveEntries.findIndex(item => item.id === activeEntryId);
    const disabled = index >= 0 && liveEntries.length === 1 ? ' disabled' : '';
    const nav = (key,label,disabled='') => '<button type="button" class="lj-button" data-ex-nav="'+key+'"'+disabled+'>'+label+'</button>';
    return nav('prev','‹ 上一条',disabled)+'<span>'+(index < 0 ? '新建' : index+1)+'/'+liveEntries.length+'</span>'+
      nav('next','下一条 ›',disabled)+(activeEntryId ? nav('create','＋新建') : '');
  }
  function leftActions() {
    if (!activeEntryId) return '';
    return '<button class="lj-button" type="button" data-ex-delete'+(baseEntry()?' data-clear-ready="true">撤下':'>删除')+'</button>'+
      (current?.customized && baseEntry() ? '<button class="lj-button" type="button" data-ex-restore>恢复原稿</button>' : '');
  }
  // LJ-PILOT-EXCLUSIVE · 逐项添加附加限制。替代节庆是本片生效后的动作。
  function describeEvents(){
    const block=get('selected-events').closest('details'),summary=block.querySelector('summary span');
    summary.textContent=[...replacements].map(id=>eventLabels.get(id)?.title || '原活动未载入').join('、');
    summary.classList.toggle('has-value',!!replacements.size);
  }
  function startConditions(weekLabel){
    const host=get('shelf');
    const set=(id,label,nodes)=>({id,label,nodes});
    const choices=(id,label)=>set(id,label,[host.querySelector('[data-ex-group="'+id+'"]')]);
    mountConditionShelf(host,[
      choices('months','月份'),choices('seasons','季节'),choices('monthParts','上中下旬'),
      choices('periodIds','作品时段'),
      set('dates','起止月日',[get('start-date')?.closest('.lj-ex-pair')]),
      set('monthdays','每月几日',[get('month-days')?.closest('label')]),
      choices('weekdays',weekLabel.slice(2)),set('time','时刻',[get('time-group')]),
      choices('weatherTypes','天气'),choices('excludedWeatherTypes','排除天气'),set('keywords','场内词',[get('kw').closest('label')])
    ]);
  }
  function checkedDates(values){
    const c=values.conditions;
    c.startDate=fixedCalendarMonthDay(c.startDate.trim(),calendarSpec);
    c.endDate=fixedCalendarMonthDay(c.endDate.trim(),calendarSpec);
    if(values.monthDays.trim())c.daysOfMonth=values.monthDays.trim().split(/[，,、\s]+/u).map(Number);
    return c;
  }
  const requiresCalendar=conditions=>usesCalendar({conditions});
  function syncForm(initial=false){
    const row=formValues(),dirty=isDirty(),ready=!!row.title.trim();
    const flag=get('flag'),wasReady=flag.classList.contains('is-set');
    flag.textContent=ready?'✓':'必';
    flag.classList.toggle('is-set',ready);
    flag.setAttribute('aria-label',ready?'已填标题':'标题必填');
    if(ready && !wasReady && !initial)showChange(flag);
    const chars=exclusiveBodyChars(row);
    get('body-chars').textContent=chars?chars+' 字':'可先留空，补上正文后才能带出';
    get('toggle').textContent=row.enabled?'暂停':'启用';
    const brief=get('now'),warning=get('conflict');
    const c=checkedDates(row);
    if(initial)initialCalendar=requiresCalendar(c);
    const parts=[];
    if(!row.enabled)parts.push('本片已暂停');
    if(calendarSpec?.inactive)parts.push('原历法在此处未生效'+(calendarSpec.inactiveNumber?'（'+calendarSpec.inactiveNumber+'）':''));
    const hasLimits=Object.values(c).some(value=>value?.length);
    const set=hasLimits || row.activationKeywords.length;
    if(set){
      const summary=exclusiveEntryConditionText(row,{calendarSpec});
      if(summary!=='命中本地点时按设定条件触发')parts.push(summary);
    }
    const text=parts.join(' · ') || (set?'条件待补':'没有额外限制');
    if(brief.textContent!==text){
      brief.textContent=text;
      if(!initial)showChange(brief);
    }
    const dateMissing=markConditionPair(get('start-date'),get('end-date'),!initial);
    const timeMissing=markConditionPair(get('start'),get('end'),!initial);
    const missing=[dateMissing,timeMissing].filter(Boolean);
    let problem=missing.length?'待填'+missing.map(input=>input.closest('label').querySelector('span').textContent).join('、'):'';
    if(!problem)try{validateConditions(c,calendarSpec);}catch(e){problem=e.message;}
    brief.hidden=Boolean(problem) && text==='条件待补';
    get('scene-match').hidden=Boolean(problem) || !hasLimits || !row.activationKeywords.length;
    if(warning.textContent!==problem){
      warning.textContent=problem;
      if(problem && !initial)showChange(warning);
    }
    const incomplete=!ready || !!problem;
    writerActions(get('save-stay'),wrap.querySelector('footer [data-ex-cancel]'),dirty,!incomplete,draftHost?'返回':'关闭');
    const statusText=!ready?'待填标题':dirty?(draftHost?'未应用':'未保存'):activeEntryId?(draftHost?'已在地点草稿':'已保存'):'';
    const el=get('status');
    el.classList.toggle('is-pending',dirty || incomplete);
    el.classList.remove('is-saved');
    if(el.textContent!==statusText || el.classList.contains('is-error'))status(statusText);
  }
  function updateConditionClear(group) {
    if (group.hasAttribute('data-ex-time-group')) {
      group.querySelector('[data-ex-time="清空"]').dataset.clearReady = String(Boolean(get('start').value || get('end').value));
    } else {
      const affected=weatherGroups.includes(group.dataset.exGroup)
        ? weatherGroups.map(key=>wrap.querySelector('[data-ex-group="'+key+'"]')) : [group];
      for (const field of affected.filter(Boolean)) {
        field.querySelector('[data-ex-preset="清空"]').dataset.clearReady=String(Boolean(field.querySelector('[data-ex-choice][aria-pressed="true"]')));
      }
    }
    syncForm();
  }
  function loadForm() {
    if(calendarFor)calendarSpec=calendarFor(current);
    periods = calendarSpec?.months;
    const seasons=calendarSeasons(calendarSpec);
    seasonOnly=calendarSpec?.cycleMode==='seasonal';
    options = {...exclusiveOptions, ...(periods?.length && {months:periods.map((m,i)=>[i+1,m.name])}),
      ...(seasons.length && {seasons:seasons.map(({id,name})=>[id,name])}),
      ...(calendarSpec?.customPeriods?.length && {periodIds:calendarSpec.customPeriods.map(period=>[period.id,period.name])}),
      weekdays:calendarWeekChoices(calendarSpec)};
    weatherLabels =calendarWeatherLabels(calendarSpec);
    presetGroups = {...exclusivePresets,seasons:{'清空':[]},periodIds:{'清空':[]},...(periods?.length && {months:{'清空':[]}}),...(calendarSpec?.weekMode && calendarSpec.weekMode!=='seven_day' && {weekdays:{'清空':[]}})};
    const c = current?.conditions || {};
    for(const key of weatherGroups) {
      const missing=(c[key] || []).filter(id=>!weatherLabels.has(id));
      options[key]=[...weatherLabels,...missing.map(id=>[id,'当地未设此天象'])];
    }
    const firstMonth=periods?.[0],shortDays=firstMonth?.days || 31;
    const dateExample=firstMonth?firstMonth.name+'1日':'06-01';
    const dateEnd=firstMonth?firstMonth.name+Math.min(shortDays,10)+'日':'06-30';
    const weekLabel=calendarSpec?.weekMode==='custom_cycle'?'限定循环日':'限定星期';
    const timeShortcuts = Object.keys(exclusiveTimePresets).map(name => {
      const clearState = name === '清空' ? ' data-clear-ready="'+Boolean(c.startTime || c.endTime)+'"' : '';
      return '<button type="button" class="lj-button" data-ex-time="'+name+'"'+clearState+'>'+name+'</button>';
    }).join('');
    replacements = new Set(current?.supersededEventIds || []);
    wrap.setAttribute('data-height-slice',activeEntryId || '@new');
    wrap.innerHTML = '<section class="lj-ex-dialog" '+(draftHost?'role="region"':'role="dialog" aria-modal="true"')+' aria-labelledby="lj-ex-heading">'+
      '<header><div class="lj-ex-head-title"><h2 id="lj-ex-heading">'+heading()+'</h2><span>'+esc(entity.name||entity.id)+'</span></div>'+
      '<button type="button" class="lj-button lj-ex-head-close" data-ex-cancel aria-label="关闭">×</button>'+
      '<nav data-ex-navigation aria-label="同地点专属切片">'+navigation()+'</nav><strong class="lj-scene-word-hint" data-ex-scene-match aria-live="polite" hidden>'+sceneWordHint+'</strong></header>'+
      '<div class="lj-ex-scroll"><div class="lj-ex-title-row">'+field('标题 <i data-ex-flag></i>','title','text',current?.title,'aria-required="true" placeholder="例：放学后自习"')+
      '<label class="lj-ex-enabled"><input type="checkbox" data-ex-enabled aria-label="启用本片" '+(current?.enabled===false?'':'checked')+'><span data-ex-toggle></span></label></div>'+
      '<div data-ex-brief><span>仅限本处</span><span data-ex-now aria-live="polite"></span><span data-ex-conflict></span></div>'+
      '<div data-ex-shelf>'+
      (options.seasons ? picker('seasons','限定季节',c) : '')+
      (seasonOnly ? '' : picker('months','限定月份',c)+picker('monthParts','限定旬',c))+
      (options.periodIds ? picker('periodIds','作品时段',c) : '')+
      (seasonOnly?'':'<div class="lj-ex-pair">'+field('开始月日','start-date','text',displayCalendarMonthDay(c.startDate,calendarSpec),'placeholder="与结束同填，如 '+esc(dateExample)+'"')+
        field('结束月日','end-date','text',displayCalendarMonthDay(c.endDate,calendarSpec),'placeholder="与开始同填，如 '+esc(dateEnd)+'"')+'</div>')+
      (options.weekdays.length?picker('weekdays',weekLabel,c):'')+
      (seasonOnly?'':field('每月固定日期','month-days','text',(c.daysOfMonth || []).join('、'),'placeholder="指定日期才填，如 '+[1,15,28].filter(d=>d<=shortDays).join('、')+'"'))+
      '<fieldset data-ex-time-group><legend>限定时段（起止同填）</legend><div class="lj-ex-pair">'+field('开始时刻','start','time',c.startTime)+field('结束时刻','end','time',c.endTime)+'</div>'+
      '<div class="lj-ex-presets">'+timeShortcuts+'</div></fieldset>'+picker('weatherTypes','限定天气（可多选，留空不限）',c)+
      picker('excludedWeatherTypes','排除天气（遇到任一种就跳过）',c)+
      '<label><span>场内词 · 每行一个，提到任一词并满足所设条件</span><textarea data-ex-kw rows="2" placeholder="留空不限，如考前自习">'+esc((current?.activationKeywords||[]).join('\n'))+'</textarea></label></div>'+
      '<label><span>专属正文<small data-ex-body-chars></small></span><textarea data-ex-body rows="4" placeholder="写条件符合时才带出的那一段">'+esc(current?.body||'')+'</textarea></label>'+
      '<details data-rule-block data-ex-section="events"'+(replacements.size?' open':'')+'><summary>生效时替代公共节庆<span></span></summary><div>'+
      '<fieldset class="lj-ex-replacements"><legend class="lj-sr-only">本片生效时替代所选节庆</legend><div data-ex-selected-events>'+selectedEvents()+'</div>'+
      '<input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" type="search" data-ex-event-query placeholder="搜索节庆名称" aria-label="搜索节庆名称"><div data-ex-event-results></div></fieldset>'+
      '</div></details></div>'+
      '<div class="lj-exclusive-status" data-ex-status role="status"></div><footer><div data-ex-left>'+leftActions()+'</div>'+
      '<div class="lj-ex-save-actions"><button class="lj-button" type="button" data-ex-cancel>取消</button>'+
      '<button class="lj-button" type="button" data-ex-save>'+(draftHost?'应用并返回':'保存并关闭')+'</button>'+
      '<button class="lj-button primary" type="button" data-ex-save-stay>'+(draftHost?'应用':'保存')+'</button></div></footer></section>';
    startConditions(weekLabel);
    describeEvents();
    initialSnapshot = readFormSnapshot();
    syncForm(true);
    get('title').focus();
  }
  function status(message, error=false) {
    const node = get('status');
    node.classList.toggle('is-error',error);
    node.textContent = message;
  }
  function formValues() {
    const conditions = {startDate:get('start-date')?.value || '', endDate:get('end-date')?.value || '', startTime:get('start').value, endTime:get('end').value};
    for (const [name,choices] of Object.entries(options)) {
      const pills = wrap.querySelectorAll('[data-ex-group="'+name+'"] [aria-pressed="true"]');
      const selected = new Set([...pills].map(pill => pill.dataset.exChoice));
      conditions[name] = choices.filter(([id]) => selected.has(String(id))).map(([id]) => id);
    }
    if (!options.weekdays.length) conditions.weekdays=current?.conditions?.weekdays || [];
    return {title:get('title').value, body:get('body').value, enabled:get('enabled').checked, conditions,
      monthDays:get('month-days')?.value || '', activationKeywords:get('kw').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean),
      supersededEventIds:[...replacements].sort()};
  }
  function readFormSnapshot() {
    return typeof wrap.querySelectorAll === 'function' ? JSON.stringify(formValues()) : '';
  }
  const isDirty = () => readFormSnapshot() !== initialSnapshot;
  function collectItem() {
    const row=formValues();
    const {monthDays, ...values} = row;
    const fail = (message, key) => {
      status(message,true);
      const target=key==='seasons'||key==='periodIds'?wrap.querySelector('[data-ex-group="'+key+'"] [data-ex-choice]'):get(key);
      const strip=target?.closest('.lj-condition-item');
      if(strip?.hidden)wrap.querySelector('[data-condition-add="'+strip.dataset.condition+'"]')?.click();
      target?.focus();
      pointNext(target);
      return null;
    };
    if (!values.title.trim()) return fail('请填写切片标题','title');
    const c=checkedDates(row);
    try { validateConditions(c,calendarSpec); } catch(error) {
      let target = 'month-days';
      if (error.message.includes('季节')) target='seasons';
      if (error.message.includes('时段')) target='periodIds';
      if (error.message.includes('月日')) target = monthDay(c.startDate,calendarSpec) === null ? 'start-date' : 'end-date';
      if (error.message.includes('时刻')) target = clock(c.startTime) === null ? 'start' : 'end';
      return fail(periods && error.message.includes('月日')?'请一起填写当地起止日期，如'+periods[0].name+'1日。':error.message,target);
    }
    const item=normalizePlaceExclusiveEntry({...(activeEntryId ? current : {}), ...values,
      id:activeEntryId || 'pex_'+(doc.defaultView?.crypto?.randomUUID?.() || Date.now().toString(36)+Math.random().toString(36).slice(2,8)),
      placeId:entity.id, updatedAt:new Date().toISOString()},entity.id);
    // LJ-LOCAL-CONDITION-OWNER：日期、时段、天气都记历法，纯钟点和场内词不另限历法。
    if(requiresCalendar(c)){
      if(current?.realmId || realmId)item.realmId=current?.realmId || realmId;
    }else if(initialCalendar)delete item.realmId;
    return item;
  }
  return new Promise(resolve => {
    const inertPeers = [];
    if (draftHost) wrap.isExclusiveDirty = isDirty;
    for (const peer of draftHost ? [draftHost] : doc.body?.children || []) {
      if (peer !== wrap && 'inert' in peer && !peer.inert) {
        peer.inert = true;
        inertPeers.push(peer);
      }
    }
    function close() {
      doc.removeEventListener('keydown',onKey,true);
      for (const peer of inertPeers) peer.inert = false;
      wrap.remove();
      if (opener?.isConnected) opener.focus({preventScroll:true});
      resolve(savedAny);
    }
    async function persist(list, item, stay) {
      if (saving) return false;
      const snapshot = readFormSnapshot();
      const focused = doc.activeElement;
      saving = true;
      try {
        const saved = await onSave(list,item);
        liveEntries = Array.isArray(saved) ? [...saved] : saved?.entries || list;
        savedAny = true;
        if (item) {
          activeEntryId = saved?.id || item.id;
          current = liveEntries.find(row => row.id === activeEntryId) || item;
          initialSnapshot = snapshot;
          wrap.querySelector('#lj-ex-heading').textContent = heading();
          get('navigation').innerHTML = navigation();
          get('left').innerHTML = leftActions();
        }
        if (stay){
          syncForm(true);
          acknowledge(get('save-stay'),draftHost?'已应用':'已保存');
          status(draftHost?'已应用到地点草稿':'已保存');
          get('status').classList.add('is-saved');
        }
        try { await onAfterSave?.(liveEntries, item); }
        catch (error) { status('已保存，页面刷新失败：'+error.message,true); }
        if (focused?.isConnected && wrap.contains(focused) && !wrap.contains(doc.activeElement)) focused.focus({preventScroll:true});
        return true;
      } catch(error) {
        status('保存失败：'+error.message,true);
        return false;
      } finally { saving = false; }
    }
    async function saveForm(stay) {
      if (saving) return false;
      if (stay && activeEntryId && !isDirty()) {
        status(draftHost ? '已应用到地点草稿' : '已是最新保存状态');
        return true;
      }
      const item = collectItem();
      if (!item) return false;
      const list = activeEntryId ? liveEntries.map(row => row.id === activeEntryId ? item : row) : [...liveEntries,item];
      return await persist(list,item,stay) && !isDirty();
    }
    async function allowLeave(switching, askOverride) {
      if (saving || confirming) return false;
      if (!isDirty()) return true;
      const focus = doc.activeElement;
      confirming = true;
      try {
        const choice = await confirmExclusiveDraft(doc,askOverride || ask,switching,Boolean(draftHost));
        if (choice === 'discard') return true;
        if (choice === 'save') return saveForm(false);
        if (focus?.isConnected) focus.focus({preventScroll:true});
        return false;
      } finally { confirming = false; }
    }
    wrap.requestExclusiveLeave = async override => {
      if (!await allowLeave(false,override)) return false;
      close();
      return true;
    };
    async function navigate(direction) {
      let targetId = null;
      if (direction !== 'create') {
        const index = liveEntries.findIndex(row => row.id === activeEntryId);
        const offset = direction === 'prev' ? -1 : 1;
        const targetIndex = index < 0 ? (offset < 0 ? liveEntries.length-1 : 0) : (index + offset + liveEntries.length) % liveEntries.length;
        targetId = liveEntries[targetIndex]?.id;
        if (!targetId || targetId === activeEntryId) return;
      }
      if (!await allowLeave(true)) return;
      activeEntryId = targetId;
      current = liveEntries.find(row => row.id === targetId);
      loadForm();
    }
    function onKey(ev) {
      if (confirming || doc.querySelector?.('dialog[open]') || draftHost && !wrap.contains(ev.target)) return;
      if (!draftHost && ev.key === 'Tab' && typeof wrap.querySelectorAll === 'function') {
        const focusables = [...wrap.querySelectorAll('summary,button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),[tabindex]:not([tabindex="-1"])')]
          .filter(el => !el.hidden && (typeof el.getClientRects !== 'function' || el.getClientRects().length > 0));
        if (focusables.length) {
          if (ev.shiftKey && (ev.target === focusables[0] || !wrap.contains(ev.target))) {
            ev.preventDefault(); focusables.at(-1).focus(); return;
          }
          if (!ev.shiftKey && (ev.target === focusables.at(-1) || !wrap.contains(ev.target))) {
            ev.preventDefault(); focusables[0].focus(); return;
          }
        }
      }
      if (ev.key === 'Escape') {
        const eq = get('event-query');
        if (eq && ev.target === eq && eq.value) {
          ev.preventDefault(); ev.stopPropagation();
          eq.value = ''; filterEvents(); return;
        }
        ev.preventDefault(); ev.stopPropagation();
        void wrap.requestExclusiveLeave();
      } else if ((ev.ctrlKey || ev.metaKey) && ev.key?.toLowerCase() === 's' && !ev.isComposing) {
        ev.preventDefault(); ev.stopPropagation();
        void saveForm(true);
      }
    }
    function filterEvents() {
      const query = get('event-query').value.trim().toLocaleLowerCase();
      get('event-results').innerHTML = query ? [...eventLabels].filter(([id,row]) =>
        !replacements.has(id) && [row.title,row.termNumber,row.shortNumber].join(' ').toLocaleLowerCase().includes(query)).slice(0,15)
        .map(([id,row]) => '<button type="button" class="lj-button" data-ex-add-event="'+esc(id)+'">'+esc(row.title)+(row.shortNumber?' · '+esc(row.shortNumber):'')+'</button>').join('') : '';
    }
    wrap.addEventListener('input',ev => {
      if(ev.target.hasAttribute('data-ex-event-query')){filterEvents();return;}
      const fieldset=ev.target.closest('[data-ex-time-group],[data-ex-group]');
      if(fieldset)updateConditionClear(fieldset);
      else syncForm();
    });
    wrap.addEventListener('click',async ev => {
      if (ev.target === wrap) {
        if (isDirty()) status(draftHost ? '有未应用修改，请点击「应用」或「取消」' : '有未保存修改，请点击「保存」或「取消」');
        return;
      }
      const btn = ev.target.closest('button');
      if (!btn || saving || confirming) return;
      if (btn.hasAttribute('data-ex-cancel')) { await wrap.requestExclusiveLeave(); return; }
      if (btn.dataset.exNav) { await navigate(btn.dataset.exNav); return; }
      if (btn.hasAttribute('data-ex-add-event') || btn.hasAttribute('data-ex-remove-event')) {
        if (btn.dataset.exAddEvent) replacements.add(btn.dataset.exAddEvent); else replacements.delete(btn.dataset.exRemoveEvent);
        get('selected-events').innerHTML = selectedEvents();
        describeEvents();syncForm();
        filterEvents(); return;
      }
      const group = btn.closest('[data-ex-group]');
      if (btn.hasAttribute('data-ex-choice')) {
        btn.setAttribute('aria-pressed',String(btn.getAttribute('aria-pressed') !== 'true'));
        if(weatherGroups.includes(group.dataset.exGroup)) btn.dispatchEvent(new Event('input',{bubbles:true}));
        else updateConditionClear(group);
        return;
      }
      if (btn.hasAttribute('data-ex-preset')) {
        const active = presetGroups[group.dataset.exGroup][btn.dataset.exPreset].map(String);
        for (const option of group.querySelectorAll('[data-ex-choice]')) option.setAttribute('aria-pressed',String(active.includes(option.dataset.exChoice)));
        updateConditionClear(group);
        return;
      }
      if (btn.hasAttribute('data-ex-time')) {
        [get('start').value,get('end').value] = exclusiveTimePresets[btn.dataset.exTime];
        updateConditionClear(btn.closest('fieldset'));
        return;
      }
      if (btn.hasAttribute('data-ex-delete')) {
        const focusBefore = doc.activeElement;
        confirming = true;
        let choice;
        try { choice = await confirmExclusiveDelete(doc, ask, Boolean(baseEntry()), current?.title || get('title')?.value); }
        finally { confirming = false; }
        if (choice !== 'confirm') {
          if (focusBefore?.isConnected) focusBefore.focus({ preventScroll: true });
          return;
        }
        if (await persist(liveEntries.filter(row => row.id !== activeEntryId),null,false)) close();
        return;
      }
      if (btn.hasAttribute('data-ex-restore')) {
        const base = baseEntry();
        const restored=base && {...base,enabled:current.enabled!==false};
        if (restored && await persist(liveEntries.map(row => row.id === activeEntryId ? restored : row),restored,false)) close();
        return;
      }
      if (btn.hasAttribute('data-ex-save-stay')) await saveForm(true);
      if (btn.hasAttribute('data-ex-save') && await saveForm(false)) close();
    });
    doc.addEventListener('keydown',onKey,true);
    (draftHost ? draftHost.parentElement : doc.body).append(wrap);
    loadForm();
  });
}
