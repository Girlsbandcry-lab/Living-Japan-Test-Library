import {BOARD_DEFINITIONS} from './boards.js';

const periods = new Map(BOARD_DEFINITIONS.map(board => [board.id,board.period]));

// LJ-2.3-PACK-ATTRIBUTES: keep calendar and stage priority independent, including on old files.
export function readPackAttributes(file = {}, board = {}) {
  if (file.bundled) return {calendarBase:'gregorian', fictionalStageBoost:false};
  const base = file.baseBoardId || board.baseBoardId;
  const mapId = file.mapId || board.mapId || board.id;
  const period = periods.get(base) || periods.get(mapId) || board.period;
  const independent = base === 'standalone' || file.isolatedBoard === true || board.isolatedBoard === true
    || (file.packKind === 'standalone-board' && !file.baseBoardId)
    || (period ? period !== '现代' : Boolean(mapId || base));
  return {
    ...(file.worldCalendar && {worldCalendar:structuredClone(file.worldCalendar)}),
    calendarBase:file.calendarBase ?? (independent ? 'free' : 'gregorian'),
    fictionalStageBoost:file.fictionalStageBoost ?? independent,
  };
}
