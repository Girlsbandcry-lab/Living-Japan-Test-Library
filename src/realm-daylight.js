import {calendarMonthDays} from './material-calendar-axis.js';

const seasonMonths = new Map([
  ['spring',4],['春',4],['春季',4],['春天',4],
  ['summer',7],['夏',7],['夏季',7],['夏天',7],
  ['autumn',10],['fall',10],['秋',10],['秋季',10],['秋天',10],
  ['winter',1],['冬',1],['冬季',1],['冬天',1],
]);

export function fixedDaylightPhase(profile) {
  if (profile === 'sunless') return 'late_night';
  if (profile === 'endless_day') return 'midday';
  return null;
}

// Only sunrise/sunset lookups use this projection. Story dates and festivals keep their own month.
export function daylightCalendarDate(date,spec,profile) {
  if (!date || !spec?.months?.length && profile !== 'reversed_season') return date;
  let month = date.month, day = date.day;
  if (spec?.months?.length) {
    const row = spec.months[month - 1];
    const season = String(row?.season || date.season || '').toLowerCase();
    month = seasonMonths.get(season) || (row ? 1 + Math.floor((month-1)*12/spec.months.length) : null);
    if (row && day != null) day = Math.min(28,Math.ceil(day*28/row.days));
  }
  if (!month) return null;
  if (profile === 'reversed_season') month = (month + 5) % 12 + 1;
  if (day != null) day = Math.min(day,calendarMonthDays(date.year,month));
  return {...date,month,day};
}
