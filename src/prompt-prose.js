import {currentVenueScopes} from './venue-links.js';
import { formatWeekdaysLabel } from './material-conditions.js';
import { cleanMaterialDisplayTitle } from './material-library.js';
import {ordinalOffsetText} from './material-leaf-import.js';

// LJ-R23-P1: keep source paragraphs intact until an individual text enters the prompt.
export function flattenPromptProse(value) {
  return String(value ?? '').replace(/\r\n?/g, '\n').trim().replace(/(?:\n[^\S\n]*){2,}/gu, '\n');
}

const monthName=(month,spec)=>spec?.months?.[month-1]?.name || month+'月';
const weekNames=(days,spec)=>spec?.weekMode==='custom_cycle' ? days.map(day=>spec.weekNames[day]).filter(Boolean).join('、') : formatWeekdaysLabel(days);
const formatDate = (value,spec) => {
  if (typeof value === 'string') {
    const match = value.match(/^(?:\d{4}-)?(\d{1,2})-(\d{1,2})$/);
    if (match) return monthName(Number(match[1]),spec) + Number(match[2]) + '日';
  }
  if (value?.month && value.day === -1) return monthName(value.month,spec) + '底';
  if (value?.month && value.ordinal && Number.isInteger(value.weekday)) {
    const week = value.ordinal === -1 ? '最后一个' : '第' + value.ordinal + '个';
    return monthName(value.month,spec) + week + weekNames([value.weekday],spec) + ordinalOffsetText(value.offsetDays);
  }
  if (value?.month && value.day > 0) return monthName(value.month,spec) + value.day + '日';
  return '';
};

function formatDateSpan({start, end},spec,noticeDate) {
  if (!noticeDate && start?.day === 1 && end?.day === -1 && start.month === end.month) return monthName(start.month,spec);
  const first = noticeDate || formatDate(start,spec), last = formatDate(end,spec);
  if(noticeDate && start?.ordinal && start.month===end?.month && start.ordinal===end.ordinal && start.weekday===end.weekday &&
    (start.offsetDays || 0)===(end.offsetDays || 0)) return first;
  return first && last && first !== last ? first + '—' + last : first || last;
}

export function promptTimeWindow(item, fragment) {
  const c = item.conditions || fragment?.conditions || {};
  const calendar = fragment?.calendar;
  // LJ-R24-PROMPT-DATES: use the occurrence that was matched, or list all configured windows.
  const spans = item.matchedCalendarSpan ? [item.matchedCalendarSpan] : calendar?.start
    ? [calendar,...(calendar.additionalDates || [])] : [{start:c.startDate,end:c.endDate}];
  const dates = [...new Set(spans.map(span=>formatDateSpan(span,item.calendarSpec,item.eventPreviewDate)).filter(Boolean))];
  const parts = [];
  if (dates.length) parts.push(dates.join('、'));
  else if (c.months?.length || c.monthParts?.length) {
    parts.push((c.months?.length ? item.calendarSpec?.months ? c.months.map(m=>monthName(m,item.calendarSpec)).join('、') : c.months.join('、') + '月' : '') +
      (c.monthParts || []).map(value => ['上旬','中旬','下旬'][value]).filter(Boolean).join('、'));
  }
  if (c.daysOfMonth?.length) parts.push('每月' + c.daysOfMonth.join('、') + '日');
  if (c.weekdays?.length) parts.push(weekNames(c.weekdays,item.calendarSpec));
  if (c.startTime && c.endTime) parts.push(c.startTime + '–' + c.endTime);
  return parts.filter(Boolean).join(' ');
}

export function promptItemTitle(item, library, { time = true } = {}) {
  const fragment = library?.fragments?.[item.materialFragmentId];
  if (item.promptHeading?.mode === 'none') return '';
  // LJ-EXCLUSIVE-SHORT-NAME · 地点专属片只有作者填写的片名，不另拆备注。
  if (item.placeExclusive) return String(item.displayName || '').trim();
  const category = library?.categories?.[fragment?.categoryId || item.categoryId];
  const title = item.promptHeading?.title || fragment?.displayTitle ||
    cleanMaterialDisplayTitle(item.displayName || fragment?.title, category?.name);
  if (time && item.eventPreviewDate && (item.layer || category?.layer) === 'EV') {
    return title + '（预告）';
  }
  return title;
}

// LJ-R63-EVENT-LINE: use the published schedule and venues, never editorial notes or guessed whereabouts.
export function eventVenueLabel(fragment,data) {
  const preview=fragment?.eventPreview;
  const scopes=currentVenueScopes(fragment,data);
  const names=scopes.map(scope=>{
    const area=new Set([...(scope.area || []),...(scope.areaNames || [])]);
    return [...(scope.anchors || []),...(scope.names || [])].find(name=>!area.has(name));
  }).filter(Boolean);
  const fallback=scopes.length || preview?.venueScopes?.length || preview?.placeLinks?.length?scopes.map(scope=>scope.area?.slice(-2).join('')).filter(Boolean):preview?.placeNames || [];
  const places=[...new Set(names.length?names:fallback)];
  return places.slice(0,2).join('、')+(places.length>2?'等':'');
}

export function promptEventBody(item,library,data,prose=text=>text) {
  const body=prose(flattenPromptProse(item.body));
  const fragment=library?.fragments?.[item.materialFragmentId];
  if(!fragment || item.placeExclusive || item.promptHeading?.mode==='none')return body;
  const preview=fragment.eventPreview || {}, plan=preview.planning;
  const conditions={months:plan?.months,weekdays:plan?.weekdays,startTime:preview.startTime,endTime:preview.endTime};
  const schedule=promptTimeWindow({...item,conditions},fragment);
  const date=schedule && plan?.floatingSession ? '约'+schedule : schedule;
  const line=[date && prose(date),eventVenueLabel(fragment,data)].filter(Boolean).join(' · ');
  return line ? line+'\n'+body : body;
}

export function promptItemLine(item, library) {
  const body = flattenPromptProse(item.body);
  const title = promptItemTitle(item, library);
  return (title ? '- [' + title + ']：' : '- ') + body;
}

export function promptObject(name, context, parts) {
  const body = parts.filter(Boolean).join('\n');
  const heading = name ? '### 【' + name + '】' + (context ? '（' + context + '）' : '') : '';
  return [heading, body].filter(Boolean).join('\n');
}

export function promptSection(title, blocks) {
  const content = blocks.filter(Boolean).join('\n\n');
  return content ? '## ' + title + '\n' + content : '';
}

export function fictionalStageSection(stages, visibleName, prose = text=>text) {
  const lines = [];
  for (const stage of stages || []) {
    const groups = [];
    for (const root of stage.roots) {
      const area = visibleName(root), venues = [];
      for (const child of root.children) {
        const name = visibleName(child);
        if (name) venues.push(name);
        if (venues.length === 3) break;
      }
      if (!area && !venues.length) continue;
      groups.push(area && venues.length ? area + '（' + venues.join('、') + '）' : area || venues.join('、'));
      if (groups.length === 6) break;
    }
    if (groups.length) lines.push('《' + prose(stage.title) + '》 ' + groups.join('、'));
  }
  return lines.length ? prose('## 架空舞台\n') + lines.join('\n') : '';
}
