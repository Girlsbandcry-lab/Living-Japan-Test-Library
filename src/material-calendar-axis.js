// LJ-QUEUE-3.1-CALENDAR: date math for authored calendars and the Gregorian default.
const dayMs = 86400000;
const modulo = (value, divisor) => ((value % divisor) + divisor) % divisor;
const gregorianDate = (year, month, day) => {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date;
};

export function calendarMonthDays(year, month, spec) {
  if (!Number.isInteger(month) || month < 1 || month > (spec?.months?.length || 12)) return 0;
  return spec?.months?.length ? spec.months[month-1].days : gregorianDate(Number.isInteger(year) ? year : 2000, month + 1, 0).getUTCDate();
}

export function displayCalendarMonthDay(value,spec) {
  if (!value || !spec?.months?.length) return value || '';
  const pair=/^(\d+)-(\d+)$/u.exec(value);
  const row=pair && spec.months[Number(pair[1])-1];
  return row ? row.name+Number(pair[2])+'日' : value;
}

export function fixedCalendarMonthDay(value,spec){
  if(!value || !spec?.months?.length)return value;
  const text=value.trim().normalize('NFKC');
  const names=spec.months.flatMap(row=>[row.name,...(row.aliases || [])].map(name=>[name.normalize('NFKC'),row.index]));
  for(const [name,month] of names.sort(([a],[b])=>b.length-a.length)){
    if(!text.startsWith(name))continue;
    const day=/^(\d+)[日号]?$/u.exec(text.slice(name.length).trim());
    if(day)return String(month).padStart(2,'0')+'-'+day[1].padStart(2,'0');
  }
  return text;
}

function customYearDays(spec) {
  return spec.months.reduce((sum, month) => sum + month.days, 0);
}

export function calendarDayNumber(date, spec) {
  const {year, month, day} = date || {};
  if (!Number.isInteger(year) || !Number.isInteger(day) || day < 1 || day > calendarMonthDays(year, month, spec)) return null;
  if (!spec?.months?.length) return gregorianDate(year, month, day).getTime() / dayMs;
  const preceding = spec.months.slice(0, month - 1).reduce((sum, row) => sum + row.days, 0);
  return (year-1) * customYearDays(spec) + preceding + day-1;
}

export function calendarDateAt(number, spec) {
  if (!Number.isSafeInteger(number)) return null;
  if (!spec?.months?.length) {
    const d = new Date(number * dayMs);
    return {year:d.getUTCFullYear(), month:d.getUTCMonth()+1, day:d.getUTCDate()};
  }
  const length = customYearDays(spec);
  const year = 1 + Math.floor(number / length);
  let remainder = modulo(number, length);
  for (let i=0; i<spec.months.length; i++) {
    if (remainder < spec.months[i].days) return {year, month:i+1, day:remainder+1};
    remainder -= spec.months[i].days;
  }
  return null;
}

export function calendarShift(date, offset, spec) {
  const knownYear = Number.isInteger(date?.year);
  const number = calendarDayNumber({...date, year:knownYear ? date.year : 2000},spec);
  if (number === null) return null;
  const shifted = calendarDateAt(number + offset,spec);
  if (shifted && !knownYear) shifted.year = null;
  return shifted;
}

export function calendarWeekLength(spec) {
  if (spec?.weekMode === 'none' || spec?.weekMode === 'ten_day_xun') return 0;
  return spec?.weekMode === 'custom_cycle' ? spec.weekNames?.length || 0 : 7;
}

export function calendarWeekday(date, spec) {
  const length = calendarWeekLength(spec);
  const number = calendarDayNumber(date,spec);
  if (!length || number === null) return null;
  if (!spec?.months?.length) return spec?.weekMode==='custom_cycle'
    ? modulo(number-calendarDayNumber({year:1,month:1,day:1}),length) : new Date(number * dayMs).getUTCDay();
  return modulo(number + (spec.weekMode === 'custom_cycle' ? 0 : 1), length);
}

export function calendarPartRange(part, year, month, spec) {
  const last = calendarMonthDays(year,month,spec);
  if (!last) return null;
  if (![0,1,2].includes(part)) return [1,last];
  if (spec?.weekMode === 'ten_day_xun') {
    return [Math.floor(last * part / 3)+1, Math.floor(last * (part+1) / 3)];
  }
  return [[1,11,21][part], Math.min([10,20,last][part], last)];
}

export function calendarMonthPart(date, spec) {
  if (!Number.isInteger(date?.day)) return null;
  if (spec?.weekMode !== 'ten_day_xun') return date.day <= 10 ? 0 : date.day <= 20 ? 1 : 2;
  const last = calendarMonthDays(date.year,date.month,spec);
  return last ? Math.min(2,Math.ceil(date.day * 3 / last)-1) : null;
}

export function storyCalendarMonths(date, spec) {
  if (Number.isInteger(date?.month)) return [date.month];
  if (!spec?.months?.length) return [];
  if (date?.months?.length) return [...new Set(date.months)].filter(m => calendarMonthDays(date.year,m,spec));
  return date?.season ? spec.months.flatMap((m,i) => m.season === date.season ? [i+1] : []) : [];
}
