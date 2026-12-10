import { formatWeekdaysLabel } from './material-conditions.js';
import { cleanMaterialDisplayTitle } from './material-library.js';

// LJ-R23-P1: keep source paragraphs intact until an individual text enters the prompt.
export function flattenPromptProse(value) {
  return String(value ?? '').replace(/\r\n?/g, '\n').trim().replace(/(?:\n[^\S\n]*){2,}/gu, '\n');
}

const formatDate = value => {
  if (typeof value === 'string') {
    const match = value.match(/^(?:\d{4}-)?(\d{1,2})-(\d{1,2})$/);
    if (match) return Number(match[1]) + '月' + Number(match[2]) + '日';
  }
  if (value?.month && value.day === -1) return value.month + '月底';
  if (value?.month && value.ordinal && Number.isInteger(value.weekday)) {
    const week = value.ordinal === -1 ? '最后一个' : '第' + value.ordinal + '个';
    return value.month + '月' + week + formatWeekdaysLabel([value.weekday]);
  }
  if (value?.month && value.day > 0) return value.month + '月' + value.day + '日';
  return '';
};

function formatDateSpan({start, end}) {
  if (start?.day === 1 && end?.day === -1 && start.month === end.month) return start.month + '月';
  const first = formatDate(start), last = formatDate(end);
  return first && last && first !== last ? first + '—' + last : first || last;
}

export function promptTimeWindow(item, fragment) {
  const c = item.conditions || fragment?.conditions || {};
  const calendar = fragment?.calendar;
  // LJ-R24-PROMPT-DATES: use the occurrence that was matched, or list all configured windows.
  const spans = item.matchedCalendarSpan ? [item.matchedCalendarSpan] : calendar?.start
    ? [calendar,...(calendar.additionalDates || [])] : [{start:c.startDate,end:c.endDate}];
  const dates = [...new Set(spans.map(formatDateSpan).filter(Boolean))];
  const parts = [];
  if (dates.length) parts.push(dates.join('、'));
  else if (c.months?.length || c.monthParts?.length) {
    parts.push((c.months?.length ? c.months.join('、') + '月' : '') +
      (c.monthParts || []).map(value => ['上旬','中旬','下旬'][value]).filter(Boolean).join('、'));
  }
  if (c.daysOfMonth?.length) parts.push('每月' + c.daysOfMonth.join('、') + '日');
  if (c.weekdays?.length) parts.push(formatWeekdaysLabel(c.weekdays));
  if (c.startTime && c.endTime) parts.push(c.startTime + '–' + c.endTime);
  return parts.filter(Boolean).join(' ');
}

export function promptItemTitle(item, library, { time = true } = {}) {
  const fragment = library?.fragments?.[item.materialFragmentId];
  if (item.promptHeading?.mode === 'none') return '';
  const category = library?.categories?.[fragment?.categoryId || item.categoryId];
  const title = item.promptHeading?.title || fragment?.displayTitle ||
    cleanMaterialDisplayTitle(item.displayName || fragment?.title, category?.name);
  if (time && item.eventPreviewDate && !item.placeExclusive && (item.layer || category?.layer) === 'EV') {
    return title + ' · 节前街景参考（正日 ' + item.eventPreviewDate + '）';
  }
  return title;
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

export function fictionalStageSection(stages, visibleName) {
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
    if (groups.length) lines.push('《' + stage.title + '》 ' + groups.join('、'));
  }
  return lines.length ? '## 架空舞台\n' + lines.join('\n') : '';
}
