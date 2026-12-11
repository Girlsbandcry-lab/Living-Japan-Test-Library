import { readPackAttributes } from './work-pack-attributes.js';
import {effectiveWorkCalendar} from './world-calendar.js';

// LJ-2.3-WORK-CALENDAR: remember the enabled free-calendar works in this map's own profile.
export function workCalendarState(board = {}) {
  const works = board.works || (board.work ? [board.work] : []);
  const files = [board.mapFile, ...works].filter(Boolean);
  const baseCalendar = board.mapFile?.worldCalendar || board.worldCalendar;
  const free = files.filter(file => file.worldCalendar ? file.worldCalendar.cycleMode!=='gregorian' : readPackAttributes(file,board).calendarBase==='free');
  const freeSources = free.filter(file => !effectiveWorkCalendar(file,board))
    .map(file => JSON.stringify([file.mapId || board.mapId || board.id, file.authorId, file.workId || '']));
  return {calendarBase:baseCalendar && baseCalendar.cycleMode!=='gregorian' || free.length ? 'free' : files.length ? 'gregorian' : null, freeSources:[...new Set(freeSources)].sort()};
}

// LJ-3.1-SEMANTIC-MODE: legacy global and the earlier boolean switch both resolve to the current two modes.
export function normalizedPreSendMode(settings = {}) {
  const mode = settings.preSendSemanticMode;
  if (mode === 'off') return 'off';
  if (mode === 'light' || mode === 'global') return 'light';
  return settings.preSendFastSemanticEnabled === true ? 'light' : 'off';
}

export async function activateWorkCalendar(store, freeSources) {
  const previous = store.read().extensionUi?.workCalendar;
  if ((!freeSources.length && !previous) || JSON.stringify(previous?.sources) === JSON.stringify(freeSources)) return;
  await store.update(draft => {
    const ui = draft.extensionUi ||= {};
    const prior = ui.workCalendar;
    const settings = draft.livingJapanSettings ||= {};
    let restoreOff = prior?.restoreOff === true;
    if (freeSources.length) {
      if (normalizedPreSendMode(settings) === 'off' && freeSources.some(id => !prior?.sources?.includes(id))) {
        settings.preSendSemanticMode = 'light';
        settings.preSendFastSemanticEnabled = true;
        restoreOff = true;
      }
      ui.workCalendar = {sources:freeSources, restoreOff};
    } else {
      if (restoreOff && normalizedPreSendMode(settings) === 'light') {
        settings.preSendSemanticMode = 'off';
        settings.preSendFastSemanticEnabled = false;
      }
      delete ui.workCalendar;
    }
  });
}

export async function setWorkSemanticMode(store, requestedMode, view = globalThis.window) {
  const mode = normalizedPreSendMode({preSendSemanticMode:requestedMode});
  let warn = false;
  await store.update(draft => {
    const settings = draft.livingJapanSettings ||= {};
    const calendar = draft.extensionUi?.workCalendar;
    warn = mode === 'off' && normalizedPreSendMode(settings) !== 'off' && !!calendar?.sources?.length;
    if (calendar) calendar.restoreOff = false;
    settings.preSendSemanticMode = mode;
    settings.preSendFastSemanticEnabled = mode !== 'off';
  });
  if (warn) {
    const message = '已关闭发信前时空校准。当前作品使用自由历法，扩展将只按字面提供地点常驻资料，无法推断自由历法时间条件和随时间变化的角色行踪。你可以随时重新开启。';
    if (view?.toastr?.info) view.toastr.info(message);
    else view?.alert?.(message);
  }
}
