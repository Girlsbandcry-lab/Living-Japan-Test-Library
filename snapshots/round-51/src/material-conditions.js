export const clock = value => { const m = String(value || '').match(/^(\d{2}):(\d{2})$/); return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : null; };
export const monthDay = value => { const m = String(value || '').match(/^(\d{2})-(\d{2})$/); if (!m) return null; const date = new Date(Date.UTC(2000, Number(m[1]) - 1, Number(m[2]))); return date.getUTCMonth() + 1 === Number(m[1]) && date.getUTCDate() === Number(m[2]) ? Number(m[1]) * 100 + Number(m[2]) : null; };
export const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
export const WEEKDAY_SHORT_LABELS = { 1: '周一', 2: '周二', 3: '周三', 4: '周四', 5: '周五', 6: '周六', 0: '周日' };

export function normalizeWeekdays(raw) {
  if (!raw) return [];
  const tokens = Array.isArray(raw) ? raw : String(raw).split(/[,，、\s]+/).filter(Boolean);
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

export function weekdayMatches(allowedWeekdays, state = {}) {
  const allowed = normalizeWeekdays(allowedWeekdays);
  if (!allowed.length || allowed.length === 7) return true;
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
    const dt = new Date(Date.UTC(state.date.year, state.date.month - 1, state.date.day));
    if (dt.getUTCMonth() + 1 === state.date.month && dt.getUTCDate() === state.date.day) {
      candidates = [dt.getUTCDay()];
    }
  }
  if (!candidates || !candidates.length) return false;
  return candidates.every(w => allowed.includes(w));
}

export function validateConditions(c = {}) {
  if (!c || typeof c!=='object' || Array.isArray(c)) throw new Error('时间条件格式无效');
  if (c.months && (!Array.isArray(c.months) || c.months.some(m => !Number.isInteger(m) || m < 1 || m > 12))) throw new Error('月份应为1至12');
  if (c.monthParts !== undefined && (!Array.isArray(c.monthParts) || c.monthParts.some(part => !Number.isInteger(part) || part < 0 || part > 2))) throw new Error('旬应选择上旬、中旬或下旬');
  if (c.weekdays !== undefined && (!Array.isArray(c.weekdays) || c.weekdays.some(w => !Number.isInteger(w) || w < 0 || w > 6))) throw new Error('星期应为周日至周六（0至6）');
  if (c.daysOfMonth !== undefined && (!Array.isArray(c.daysOfMonth) || c.daysOfMonth.some(d => !Number.isInteger(d) || d < 1 || d > 31))) throw new Error('每月日期应为1至31');
  if ((c.startDate || c.endDate) && (monthDay(c.startDate) === null || monthDay(c.endDate) === null)) throw new Error('请完整填写起止月日，例如12-20和01-10');
  if ((c.startTime || c.endTime) && (clock(c.startTime) === null || clock(c.endTime) === null)) throw new Error('请完整填写起止时刻，例如22:00和02:00');
  if (c.weatherTypes && (!Array.isArray(c.weatherTypes) || c.weatherTypes.some(x => typeof x !== 'string'))) throw new Error('天气条件格式无效');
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
  const exact = new Date(0);
  exact.setUTCFullYear(year, month - 1, day);
  if (exact.getUTCFullYear() !== year || exact.getUTCMonth() + 1 !== month || exact.getUTCDate() !== day) return null;
  const weekday = exact.getUTCDay();
  return candidates.includes(weekday) ? weekday : null;
}

function shiftedCalendarDates({ year, month, day, monthPart }, storyState, offset) {
  if (!Number.isInteger(month) || month < 1 || month > 12) return [];
  const knownYear = Number.isInteger(year) && year > 0;
  const knownDay = Number.isInteger(day);
  const days = [];
  const weekdays = statedWeekdays(storyState);
  for (const candidateYear of knownYear ? [year] : [2000, 2001]) {
    const cursor = new Date(0);
    cursor.setUTCFullYear(candidateYear, month, 0);
    const monthEnd = cursor.getUTCDate();
    const first = knownDay ? day : [1, 11, 21][monthPart] ?? 1;
    const last = knownDay ? day : [10, 20, monthEnd][monthPart] ?? monthEnd;
    for (let current = Math.max(first, 1); current <= Math.min(last, monthEnd); current++) {
      cursor.setUTCFullYear(candidateYear, month - 1, current);
      if (knownYear && !knownDay && weekdays.length && !weekdays.includes(cursor.getUTCDay())) continue;
      cursor.setUTCDate(current + offset);
      const previousDay = cursor.getUTCDate();
      days.push({ year: knownYear ? cursor.getUTCFullYear() : null, month: cursor.getUTCMonth() + 1, day: previousDay, monthPart: previousDay <= 10 ? 0 : previousDay <= 20 ? 1 : 2 });
    }
  }
  return days;
}

export function matchesWeatherType(types, weather) {
  return types.includes(weather) || (weather === 'rainstorm' && types.includes('heavy_rain'));
}

export function evaluateConditionWindow(c = {}, storyState = {}, { allowPartialDate = false, allowUnknownWeather = false } = {}) {
  const sMin = clock(c.startTime), eMin = clock(c.endTime);
  const curMin = Number.isFinite(storyState?.clockEndpoint?.minutes) ? storyState.clockEndpoint.minutes
    : Number.isInteger(storyState?.clockEndpoint?.hour) ? storyState.clockEndpoint.hour * 60 + (storyState.clockEndpoint.minute ?? 0)
    : Number.isFinite(storyState?.time?.minutes) ? storyState.time.minutes
    : Number.isFinite(storyState?.minutes) ? storyState.minutes
    : (Number.isInteger(storyState?.hour) ? storyState.hour * 60 + Number(storyState.minute || 0) : null);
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
    monthPart: Number.isInteger(day) ? (day <= 10 ? 0 : day <= 20 ? 1 : 2) : calendarNumber(storyState?.date?.monthPart ?? storyState?.monthPart),
  };
  const dates = offset && (Number.isInteger(currentDate.day) || c.months?.length || c.daysOfMonth?.length || c.monthParts?.length || c.startDate)
    ? shiftedCalendarDates(currentDate, storyState || {}, offset) : [currentDate];
  if (c.months?.length && (!dates.length || !dates.every(date => c.months.includes(date.month)))) {
    return { matched: false, reason: 'month_mismatch' };
  }
  if (c.monthParts?.length && (!dates.length || !dates.every(date => c.monthParts.includes(date.monthPart)))) {
    return { matched: false, reason: 'month_part_mismatch' };
  }
  if (c.daysOfMonth?.length && (!dates.length || !dates.every(date => c.daysOfMonth.includes(date.day)))) {
    return { matched:false, reason:'day_mismatch' };
  }
  const weekdays = offset ? c.weekdays?.map(day => (day - offset + 7) % 7) : c.weekdays;
  if (weekdays?.length) {
    const preciseWeekday = crossesMidnight ? preciseWeekdayInRange(currentDate, storyState || {}) : null;
    const weekdayEvidence = preciseWeekday === null ? storyState : { weekday: preciseWeekday };
    if (!weekdayMatches(weekdays, weekdayEvidence)) return { matched: false, reason: 'weekday_mismatch' };
  }
  if (c.startDate && c.endDate) {
    const sOrd = monthDay(c.startDate), eOrd = monthDay(c.endDate);
    const matches = dates.length && dates.every(date => {
      if (!Number.isInteger(date.month)) return false;
      const within = day => { const ord = date.month * 100 + day; return sOrd <= eOrd ? ord >= sOrd && ord <= eOrd : ord >= sOrd || ord <= eOrd; };
      if (Number.isInteger(date.day)) return within(date.day);
      if (!allowPartialDate) return false;
      const end = new Date(Date.UTC(currentDate.year || 2000, date.month, 0)).getUTCDate();
      const partial = Number.isInteger(date.monthPart), start = [1,11,21][date.monthPart] || 1, stop = [10,20,end][date.monthPart] || end;
      for (let day = start; day <= stop; day++) if (within(day) === partial) return partial;
      return !partial;
    });
    if (!matches) return { matched: false, reason: 'date_window_mismatch' };
  }
  if (sMin !== null && eMin !== null) {
    if (!exact) return { matched: false, reason: 'time_window_mismatch' };
  }
  if (Array.isArray(c.weatherTypes) && c.weatherTypes.length) {
    const curW = String(storyState?.weather?.type ?? storyState?.weather?.id ?? storyState?.weatherType ?? storyState?.weather ?? '').trim();
    if (curW ? !matchesWeatherType(c.weatherTypes, curW) : !allowUnknownWeather) return { matched: false, reason: 'weather_mismatch' };
  }
  let baseWeekday = storyState?.effectiveWeekday ?? storyState?.weekday?.exact ?? (Number.isInteger(storyState?.weekday) ? storyState.weekday : storyState?.date?.weekday);
  if (Number.isInteger(currentDate.year) && Number.isInteger(currentDate.month) && Number.isInteger(currentDate.day)) {
    const date = new Date(0);
    date.setUTCFullYear(currentDate.year,currentDate.month-1,currentDate.day);
    if (date.getUTCFullYear() === currentDate.year && date.getUTCMonth()+1 === currentDate.month && date.getUTCDate() === currentDate.day) baseWeekday = date.getUTCDay();
  }
  const date = dates[0];
  const attributedDate = date && Number.isInteger(currentDate.day) && Number.isInteger(date.month) && Number.isInteger(date.day)
    ? { year:Number.isInteger(date.year) ? date.year : null, month:date.month, day:date.day } : null;
  const attributedWeekday = Number.isInteger(baseWeekday) ? (baseWeekday+offset+7)%7 : null;
  return { matched:true, matchMode: earlyHours ? 'overnight_prev_day' : 'exact', overnightFromPreviousDay:earlyHours, attributedDate, attributedWeekday };
}
