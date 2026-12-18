import { readPackAttributes } from './work-pack-attributes.js';
import {effectiveWorkCalendar} from './world-calendar.js';

// HM-OFFLINE-CALENDAR · 只报告作品历法和缺月表的来源，不改变用户设置。
export function workCalendarState(board = {}) {
  const works = board.works || (board.work ? [board.work] : []);
  const files = [board.mapFile, ...works].filter(Boolean);
  const baseCalendar = board.mapFile?.worldCalendar || board.worldCalendar;
  const free = files.filter(file => file.worldCalendar ? file.worldCalendar.cycleMode!=='gregorian' : readPackAttributes(file,board).calendarBase==='free');
  const freeSources = free.filter(file => !effectiveWorkCalendar(file,board))
    .map(file => JSON.stringify([file.mapId || board.mapId || board.id, file.authorId, file.workId || '']));
  return {calendarBase:baseCalendar && baseCalendar.cycleMode!=='gregorian' || free.length ? 'free' : files.length ? 'gregorian' : null, freeSources:[...new Set(freeSources)].sort()};
}
