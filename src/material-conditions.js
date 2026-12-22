import {calendarDayNumber, calendarMonthDays, calendarMonthPart, calendarPartRange, calendarShift, calendarWeekday, calendarWeekLength, storyCalendarMonths} from './material-calendar-axis.js';
import {calendarSeasonKey,daylightFor} from './realm-daylight.js';
import {calendarSeasons,seasonConditionMonths} from './calendar-seasons.js';
import {matchesWeatherType,weatherId,weatherTypeIds} from './weather-state.js';
import {weatherCalendar} from './gregorian-preset.js';
export {matchesWeatherType,weatherId,weatherTypeIds,weatherStateForIds,weatherForGates} from './weather-state.js';

export const clock = value => { const m = String(value || '').match(/^(\d{2}):(\d{2})$/); return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : null; };
export function monthDay(value, spec) {
  const point = (spec ? /^(\d+)-(\d+)$/ : /^(\d{2})-(\d{2})$/).exec(String(value || ''));
  if (!point) return null;
  const month=Number(point[1]), day=Number(point[2]);
  if (day < 1 || day > calendarMonthDays(2000,month,spec)) return null;
  return spec ? calendarDayNumber({year:2000,month,day},spec) : month*100+day;
}
export const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
export const WEEKDAY_SHORT_LABELS = { 1: '周一', 2: '周二', 3: '周三', 4: '周四', 5: '周五', 6: '周六', 0: '周日' };
export const materialDaylightLabels={normal:'正常四季',reversed_season:'反季日照',sunless:'永夜',endless_day:'永昼',fixed:'固定日出日落'};

export function daylightMismatchText({required,actual}) {
  const local=actual==='unknown'?'各月日照不同，需确定月份':'当地为'+materialDaylightLabels[actual];
  return local+'，词条仅适用'+materialDaylightLabels[required];
}

export function calendarWeekChoices(spec) {
  if (!calendarWeekLength(spec)) return [];
  return spec?.weekMode==='custom_cycle' ? (spec.weekNames||[]).map((label,i)=>[i,label]) : WEEKDAY_ORDER.map(day=>[day,WEEKDAY_SHORT_LABELS[day]]);
}

export function normalizeWeekdays(raw,spec) {
  if (!raw) return [];
  const tokens = Array.isArray(raw) ? raw : String(raw).split(/[,，、\s]+/).filter(Boolean);
  if (spec?.weekMode==='custom_cycle') {
    return [...new Set(tokens.map(token=>/^\d+$/.test(String(token)) ? Number(token) : spec.weekNames?.indexOf(token)))].filter(n=>Number.isInteger(n) && n>=0 && n<calendarWeekLength(spec));
  }
  const set = new Set();
  for (const t of tokens) {
    const s = String(t).trim();
    if (!s) continue;
    if (/^[0-7]$/.test(s)) {
      const n = Number(s) === 7 ? 0 : Number(s);
      set.add(n);
    } else if (s === '平日' || s === '工作日' || s === '周一至周五') {
      [1, 2, 3, 4, 5].forEach(n => set.add(n));
    } else if (s === '周末' || s === '双休日' || s === '周六日') {
      [6, 0].forEach(n => set.add(n));
    } else {
      const m = /^(?:周|星期|礼拜)?([一二三四五六日天])$/.exec(s);
      if (m) set.add({ '日': 0, '天': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6 }[m[1]]);
    }
  }
  return WEEKDAY_ORDER.filter(w => set.has(w));
}

export function formatWeekdaysLabel(weekdays) {
  const norm = normalizeWeekdays(weekdays);
  if (!norm.length) return '';
  if (norm.length === 7) return '每日';
  if (norm.length === 5 && [1, 2, 3, 4, 5].every(w => norm.includes(w))) return '周一至周五（平日）';
  if (norm.length === 2 && norm.includes(6) && norm.includes(0)) return '周末（周六、周日）';
  return norm.map(w => WEEKDAY_SHORT_LABELS[w]).join('、');
}

export function weekdayMatches(allowedWeekdays, state = {}, spec = state?.calendarSpec) {
  const length = calendarWeekLength(spec);
  if (!length || !allowedWeekdays?.length) return true;
  const allowed = spec?.weekMode === 'custom_cycle' ? allowedWeekdays : normalizeWeekdays(allowedWeekdays);
  if (allowed.length === length) return true;
  let candidates = null;
  if (Number.isInteger(state?.effectiveWeekday)) {
    candidates = [state.effectiveWeekday];
  } else if (Array.isArray(state?.weekday?.weekdays) && state.weekday.weekdays.length) {
    candidates = state.weekday.weekdays;
  } else if (Number.isInteger(state?.weekday?.exact)) {
    candidates = [state.weekday.exact];
  } else if (Number.isInteger(state?.weekday)) {
    candidates = [state.weekday];
  } else if (Array.isArray(state?.date?.weekdays) && state.date.weekdays.length) {
    candidates = state.date.weekdays;
  } else if (Number.isInteger(state?.date?.weekday)) {
    candidates = [state.date.weekday];
  } else if (Number.isInteger(state?.date?.year) && Number.isInteger(state?.date?.month) && Number.isInteger(state?.date?.day)) {
    const weekday = calendarWeekday(state.date,spec);
    if (weekday !== null) candidates = [weekday];
  }
  if (!candidates || !candidates.length) return false;
  return candidates.every(w => allowed.includes(w));
}

// LJ-POSITIVE-WEATHER · 旧稿只在读入时略过已撤的天气条件，原件保留。
export function activeConditions(c) {
  if (!c || !Object.hasOwn(c,'excludedWeatherTypes')) return c;
  const {excludedWeatherTypes,...current}=c;
  return current;
}

export function activeConditionRow(row) {
  const conditions=activeConditions(row?.conditions);
  const subjectConditions=activeConditions(row?.subjectConditions);
  const scene=activeConditions(row?.placeScene?.conditions);
  if (conditions===row?.conditions && subjectConditions===row?.subjectConditions && scene===row?.placeScene?.conditions) return row;
  return {...row, ...(conditions && {conditions}), ...(subjectConditions && {subjectConditions}),
    ...(scene && {placeScene:{...row.placeScene,conditions:scene}})};
}

export function validateConditions(c = {}, spec) {
  const maxMonth = spec?.months?.length || 12;
  const maxDay = spec?.months?.length ? Math.max(...spec.months.map(row=>row.days)) : 31;
  const maxWeek = calendarWeekLength(spec) || Infinity;
  if (!c || typeof c!=='object' || Array.isArray(c)) throw new Error('时间条件格式无效');
  if (c.months && (!Array.isArray(c.months) || c.months.some(m => !Number.isInteger(m) || m < 1 || m > maxMonth))) throw new Error('月份应为1至'+maxMonth);
  if (c.monthParts !== undefined && (!Array.isArray(c.monthParts) || c.monthParts.some(part => !Number.isInteger(part) || part < 0 || part > 2))) throw new Error('旬应选择上旬、中旬或下旬');
  if (c.weekdays !== undefined && (!Array.isArray(c.weekdays) || c.weekdays.some(w => !Number.isInteger(w) || w < 0 || w >= maxWeek))) throw new Error('星期序号应为0至'+(maxWeek-1));
  if (c.daysOfMonth !== undefined && (!Array.isArray(c.daysOfMonth) || c.daysOfMonth.some(d => !Number.isInteger(d) || d < 1 || d > maxDay))) throw new Error('每月日期应为1至'+maxDay);
  if(c.months?.length && c.daysOfMonth?.length){
    const maximum=Math.max(...c.months.map(month=>calendarMonthDays(2000,month,spec)));
    if(c.daysOfMonth.every(d=>d>maximum)){
      const first=c.months[0];
      const name=c.months.length===1 ? spec?.months?.[first-1]?.name || first+'月' : '所选月份';
      throw Error(name+'最多有 '+maximum+' 天，请调整每月适用日');
    }
  }
  if ((c.startDate || c.endDate) && (monthDay(c.startDate,spec) === null || monthDay(c.endDate,spec) === null)) throw new Error('请完整填写起止月日，例如12-20和01-10');
  if ((c.startTime || c.endTime) && (clock(c.startTime) === null || clock(c.endTime) === null)) throw new Error('请完整填写起止时刻，例如22:00和02:00');
  if (c.periodIds && (!Array.isArray(c.periodIds) || c.periodIds.some(id=>typeof id!=='string' || spec && !spec.customPeriods?.some(period=>period.id===id)))) throw new Error('请选择本历法的时段');
  if (c.seasons) {
    const choices=calendarSeasons(spec?.cycleMode==='seasonal' || spec?.months?.length ? spec : {cycleMode:'seasonal'});
    if (!Array.isArray(c.seasons) || c.seasons.some(id=>!choices.some(row=>row.id===id))) throw Error('请选择本历法的季节');
    if (seasonConditionMonths(c,spec)?.length===0) throw Error('所选季节与月份不重叠，请调整其中一项');
  }
  if(c.weatherTypes && (!Array.isArray(c.weatherTypes) || c.weatherTypes.some(x=>typeof x!=='string'))) throw new Error('天气条件格式无效');
  if (c.daylightProfile!==undefined && c.daylightProfile!=='' &&
      (typeof c.daylightProfile!=='string' || !Object.hasOwn(materialDaylightLabels,c.daylightProfile))) throw Error('适用日照无效');
}

// Shared by the place timeline and the author's named time windows.
export function localDayPeriods(anchors) {
  if (!anchors) return null;
  const read = value => clock(String(value || '').padStart(5,'0'));
  const dawn = read(anchors.dawn), sunrise = read(anchors.sunrise);
  const sunset = read(anchors.sunset), nightfall = read(anchors.nightfall);
  if ([dawn,sunrise,sunset,nightfall].some(n=>n===null)) return null;
  const dawnEnd = Math.min(11*60,sunrise+60), preSunset = Math.max(14*60,sunset-90);
  return {
    predawn:[0,dawn], dawn:[dawn,dawnEnd], morning:[dawnEnd,11*60],
    midday:[11*60,14*60], afternoon:[14*60,preSunset], pre_sunset:[preSunset,sunset],
    twilight:[sunset,nightfall], early_night:[nightfall,22*60+30], late_night:[22*60+30,1440],
    daylight:[sunrise,sunset], evening:[preSunset,nightfall], night:[sunset,1440]
  };
}
export const authorTimePeriods = ['predawn','dawn','morning','midday','afternoon','evening','night','late_night','daylight'];

function statedWeekdays({ weekday, date } = {}) {
  const exactWeekday = weekday?.exact ?? (Number.isInteger(weekday) ? weekday : null);
  return weekday?.weekdays?.length ? weekday.weekdays
    : Number.isInteger(exactWeekday) ? [exactWeekday]
    : date?.weekdays?.length ? date.weekdays
    : [date?.weekday].filter(Number.isInteger);
}

function preciseWeekdayInRange({ year, month, day }, storyState) {
  const candidates = statedWeekdays(storyState);
  const precision = storyState.date?.precision;
  if (candidates.length < 2 || (precision && precision !== 'day') ||
      !Number.isInteger(year) || year < 1 || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  const weekday = calendarWeekday({year,month,day},storyState.calendarSpec);
  return candidates.includes(weekday) ? weekday : null;
}

function shiftedMonthPart(original, moved, spec) {
  const folded = original?.monthPart === 2 && calendarMonthPart(original,spec) !== 2;
  return folded && moved.month === original.month ? 2 : calendarMonthPart(moved,spec);
}

export function shiftedCalendarDates({year,month,day,monthPart}, storyState, offset, spec = storyState?.calendarSpec) {
  const knownYear = Number.isInteger(year);
  const knownDay = Number.isInteger(day);
  const days = [];
  for (const candidateYear of knownYear ? [year] : spec?.months?.length ? [1] : [2000,2001]) {
    const range = calendarPartRange(monthPart,candidateYear,month,spec);
    if (!range) continue;
    const [start,end] = knownDay ? [day,day] : range;
    const weekdays = statedWeekdays(storyState);
    for (let d=start; d<=end; d++) {
      const date = {year:candidateYear,month,day:d};
      if (knownYear && !knownDay && weekdays.length && !weekdays.includes(calendarWeekday(date,spec))) continue;
      const prev = calendarShift(date,offset,spec);
      if (prev) days.push({...prev, year:knownYear ? prev.year : null, monthPart:shiftedMonthPart({...date,monthPart},prev,spec)});
    }
  }
  return days;
}

function overlapMinutes(start,end,clock) {
  const ranges=(a,b)=>a<=b ? [[a,b]] : [[a,1439],[0,b]];
  const samples=[];
  for (const [offset,[first,last]] of ranges(clock.periodStart,clock.periodEnd).entries()) {
    for (const [low,high] of ranges(start,end)) {
      const minute=Math.max(first,low);
      if (minute<=Math.min(last,high)) samples.push({minute,offset});
    }
  }
  return samples;
}

function periodSample(state, minute, offset, spec) {
  const sample={...state,clockEndpoint:{periodId:state.clockEndpoint?.periodId,hour:Math.floor(minute/60),minute:minute%60,minutes:minute}};
  if (!offset) return sample;
  const moved=calendarShift(state.date,offset,spec);
  if (moved) sample.date={...state.date,...moved,monthPart:shiftedMonthPart(state.date,moved,spec)};
  const cycle=calendarWeekLength(spec);
  if (cycle) {
    const next=n=>(n+offset+cycle)%cycle;
    const weekdays=statedWeekdays(state).map(next);
    if (weekdays.length) {
      sample.weekday={weekdays,...(weekdays.length===1 && {exact:weekdays[0]})};
      if(sample.date) sample.date={...sample.date,weekdays,weekday:sample.weekday.exact};
    }
    if(Number.isInteger(state.effectiveWeekday)) sample.effectiveWeekday=next(state.effectiveWeekday);
  }
  return sample;
}

export function evaluateConditionWindow(c = {}, storyState = {}, { allowPartialDate = false, allowUnknownWeather = false, calendarSpec = storyState?.calendarSpec } = {}) {
  if (calendarSpec && storyState?.calendarSpec !== calendarSpec) storyState = {...storyState,calendarSpec};
  // LJ-R80-TN-LIGHT: check the story day before expanding seasons or shifting overnight windows.
  if (c.daylightProfile) {
    const actual=daylightFor(storyState).profile;
    if (actual!==c.daylightProfile) return {matched:false,reason:'daylight_mismatch',daylightMismatch:{required:c.daylightProfile,actual}};
  }
  const partialDate = storyState?.date;
  if (calendarSpec && allowPartialDate && partialDate && !Number.isInteger(partialDate.month)) {
    const months = storyCalendarMonths(partialDate,calendarSpec);
    if (months.length) {
      const matches = months.map(month=>evaluateConditionWindow(c,{...storyState,date:{...partialDate,month}},{allowPartialDate,allowUnknownWeather,calendarSpec}));
      return matches.find(result=>result.matched) || matches[0];
    }
  }
  const sMin = clock(c.startTime), eMin = clock(c.endTime);
  const period=storyState?.clockEndpoint;
  if (sMin!==null && eMin!==null && Number.isInteger(period?.periodStart) && Number.isInteger(period?.periodEnd)) {
    let mismatch={matched:false,reason:'time_window_mismatch'};
    for (const {minute,offset} of overlapMinutes(sMin,eMin,period)) {
      const hit=evaluateConditionWindow(c,periodSample(storyState,minute,offset,calendarSpec),{allowPartialDate,allowUnknownWeather,calendarSpec});
      if (hit.matched) return hit;
      mismatch=hit;
    }
    return mismatch;
  }
  const curMin = Number.isFinite(storyState?.clockEndpoint?.minutes) ? storyState.clockEndpoint.minutes
    : Number.isInteger(storyState?.clockEndpoint?.hour) ? storyState.clockEndpoint.hour * 60 + (storyState.clockEndpoint.minute ?? 0)
    : Number.isFinite(storyState?.time?.minutes) ? storyState.time.minutes
    : Number.isFinite(storyState?.minutes) ? storyState.minutes
    : (Number.isInteger(storyState?.hour) ? storyState.hour * 60 + Number(storyState.minute || 0) : null);
  if (c.periodIds?.length && !c.periodIds.includes(storyState.clockEndpoint?.periodId)) {
    const matches=(calendarSpec?.customPeriods || []).some(p=>{
      const start=clock(p.startTime),end=clock(p.endTime);
      return c.periodIds.includes(p.id) && curMin!==null && start!==null && end!==null &&
        (start<=end ? curMin>=start && curMin<=end : curMin>=start || curMin<=end);
    });
    if (!matches) return {matched:false,reason:'period_mismatch'};
  }
  // LJ-PLACE-OVERNIGHT-20261129: this window's early hours belong to its previous evening.
  const crossesMidnight = sMin !== null && eMin !== null && sMin > eMin;
  const earlyHours = crossesMidnight && Number.isFinite(curMin) && curMin <= eMin;
  const timed = sMin !== null && eMin !== null;
  const exact = timed && Number.isFinite(curMin) && (crossesMidnight ? curMin >= sMin || earlyHours : curMin >= sMin && curMin <= eMin);
  const offset = earlyHours ? -1 : 0;
  const calendarNumber = value => value == null || value === '' ? NaN : Number(value);
  const day = calendarNumber(storyState?.date?.day ?? storyState?.day);
  const currentDate = {
    year: calendarNumber(storyState?.date?.year ?? storyState?.year),
    month: calendarNumber(storyState?.date?.month ?? storyState?.month),
    day,
    monthPart: Number.isInteger(storyState?.date?.monthPart) ? storyState.date.monthPart : Number.isInteger(day) ? calendarMonthPart({day,month:Number(storyState?.date?.month ?? storyState?.month)},calendarSpec) : calendarNumber(storyState?.monthPart),
  };
  // LJ-R63-KNOWN-DATE: a month or a named part of it never implies a particular day.
  const dates = offset && (Number.isInteger(currentDate.day) || c.months?.length || c.daysOfMonth?.length || c.monthParts?.length || c.startDate)
    ? shiftedCalendarDates(currentDate, storyState || {}, offset) : [currentDate];
  if (c.seasons?.length) {
    const season = date => calendarSpec?.months?.length && Number.isInteger(date.month)
      ? calendarSpec.months[date.month-1]?.season : storyState.date?.season || storyState.season;
    if (!dates.length || !dates.every(date=>c.seasons.includes(calendarSeasonKey(season(date))))) {
      return {matched:false,reason:'season_mismatch'};
    }
  }
  if (c.months?.length && (!dates.length || !dates.every(date => c.months.includes(date.month)))) {
    return { matched: false, reason: 'month_mismatch' };
  }
  if (c.monthParts?.length && (!dates.length || !dates.every(date => c.monthParts.includes(date.monthPart)))) {
    return { matched: false, reason: 'month_part_mismatch' };
  }
  if (c.daysOfMonth?.length && (!dates.length || !dates.every(date => c.daysOfMonth.includes(date.day)))) {
    return { matched:false, reason:'day_mismatch' };
  }
  const cycle = calendarWeekLength(calendarSpec);
  const weekdays = offset && cycle ? c.weekdays?.map(day => (day - offset + cycle) % cycle) : c.weekdays;
  if (weekdays?.length) {
    const preciseWeekday = crossesMidnight ? preciseWeekdayInRange(currentDate, storyState || {}) : null;
    const weekdayEvidence = preciseWeekday === null ? storyState : { weekday: preciseWeekday };
    if (!weekdayMatches(weekdays, weekdayEvidence, calendarSpec)) return { matched: false, reason: 'weekday_mismatch' };
  }
  if (c.startDate && c.endDate) {
    const sOrd = monthDay(c.startDate,calendarSpec), eOrd = monthDay(c.endDate,calendarSpec);
    const matches = dates.length && dates.every(date => {
      if (!Number.isInteger(date.month) || sOrd===null || eOrd===null) return false;
      const precise=Number.isInteger(date.day);
      if (!precise && (!allowPartialDate || sOrd===eOrd)) return false;
      const range=precise ? [date.day,date.day] : calendarPartRange(date.monthPart,date.year,date.month,calendarSpec);
      if (!range || range[0]>range[1]) return false;
      const ordinal = day => calendarSpec ? calendarDayNumber({year:2000,month:date.month,day},calendarSpec) : date.month*100+day;
      const first=ordinal(range[0]), last=ordinal(range[1]);
      if (first===null || last===null) return false;
      const overlap=precise || Number.isInteger(date.monthPart) || Boolean(calendarSpec);
      if (sOrd<=eOrd) return overlap ? first<=eOrd && last>=sOrd : first>=sOrd && last<=eOrd;
      return overlap ? first<=eOrd || last>=sOrd : last<=eOrd || first>=sOrd || sOrd===eOrd+1;
    });
    if (!matches) return { matched: false, reason: 'date_window_mismatch' };
  }
  if (sMin !== null && eMin !== null) {
    if (!exact) return { matched: false, reason: 'time_window_mismatch' };
  }
  if (c.weatherTypes?.length) {
    const weather = storyState?.weather;
    const current = weather?.type || weather?.id ? weather : String(storyState?.weatherType ?? weather ?? '').trim();
    const sky=weatherCalendar(storyState,calendarSpec);
    const known=weatherTypeIds(current,sky).length;
    if(known ? !matchesWeatherType(c.weatherTypes,current,sky) :
      !allowUnknownWeather || !c.weatherTypes.some(id=>weatherId(id,sky)))
      return {matched:false,reason:'weather_mismatch'};
  }
  let baseWeekday = storyState?.effectiveWeekday ?? storyState?.weekday?.exact ?? (Number.isInteger(storyState?.weekday) ? storyState.weekday : storyState?.date?.weekday);
  const computedWeekday = calendarWeekday(currentDate,calendarSpec);
  if (computedWeekday !== null && (!calendarSpec || !Number.isInteger(baseWeekday))) baseWeekday = computedWeekday;
  const date = dates[0];
  const attributedDate = date && Number.isInteger(currentDate.day) && Number.isInteger(date.month) && Number.isInteger(date.day)
    ? { year:Number.isInteger(date.year) ? date.year : null, month:date.month, day:date.day } : null;
  const attributedWeekday = cycle && Number.isInteger(baseWeekday) ? (baseWeekday+offset+cycle)%cycle : null;
  return { matched:true, matchMode: earlyHours ? 'overnight_prev_day' : 'exact', overnightFromPreviousDay:earlyHours, attributedDate, attributedWeekday };
}
