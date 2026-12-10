import { readStoryClock } from './story-time-nodes.js';
import { dateCandidates } from './story-calendar-tokens.js';

// LJ-5.2-LIFE-DAY: the scheduler and both model prompts share the same 24-hour clock.
const slices = {
  three_slices: [[360,'晨间至上午'], [720,'午后至晚间'], [1320,'深夜至次日清晨']],
  five_slices: [[0,'午夜至清晨'], [360,'早晨'], [540,'上午'], [720,'午后'], [1020,'傍晚至夜间']],
};

export function sliceModeOf(settings) {
  const value = settings?.castTimeSliceMode;
  if (value === 'five' || value === 'five_slices') return 'five_slices';
  return value === 'days' ? 'days' : 'three_slices';
}

export function cadenceFloorsOf(settings) {
  const count = Number(settings?.castOffstageCadenceFloors ?? settings?.castOffstageInterval ?? 0);
  return Number.isSafeInteger(count) && count >= 0 ? count : 0;
}

export function paceRuleText(settings) {
  const mode = sliceModeOf(settings);
  const rule = {
    three_slices:'3 时间切片：06:00～12:00 晨间至上午，12:00～22:00 午后至晚间，22:00～次日 06:00 为连续深夜。午夜前后的同一夜班属于同一切片。',
    five_slices:'5 时间切片：00:00～06:00 午夜至清晨，06:00～09:00 早晨，09:00～12:00 上午，12:00～17:00 午后，17:00～24:00 傍晚至夜间。23 时后延续到次日 01:00 以内、总跨度不超过 90 分钟的慢聊可保持 slow。',
    days:'按天切片：06:00 换生活日。同一生活日从早到晚或延续至次日清晨，均保持 slow。',
  }[mode];
  const floors = cadenceFloorsOf(settings);
  return rule + ' 自由历法参照本局等效时段。同段连续用 slow，跨切片用 slice_shift，跨生活日用 day_jump，多日长跳用 long_jump。' +
    (floors ? '满 '+floors+' 个有效正文楼后才检查当前进展。' : '每个有效正文楼按所选切片判断。');
}

export function expandPaceRule(prompt, settings) {
  return String(prompt ?? '').replaceAll('{{时间切片与场外步频口径}}', paceRuleText(settings));
}

export function storyEndpointMinutes(text) {
  return readStoryClock(String(text ?? '').normalize('NFKC'))?.endPoint?.minutes ?? null;
}

export function storyPeriodAt(minutes, mode) {
  if (!Number.isFinite(minutes)) return null;
  if (mode === 'days') return '当日';
  const periods = slices[sliceModeOf({castTimeSliceMode:mode})];
  return (periods.findLast(([start]) => minutes % 1440 >= start) || periods.at(-1))[1];
}

function civilDayDifference(from, to) {
  if (!from || !to) return null;
  const rollover = from.month === 12 && to.month === 1 ? 1 : 0;
  const fromYear = from.year ?? ((to.year ?? 2000 + rollover) - rollover);
  const toYear = to.year ?? fromYear + rollover;
  return (Date.UTC(toYear,to.month-1,to.day) - Date.UTC(fromYear,from.month-1,from.day))/86400000;
}

// null denotes insufficient landed time (for instance a free-calendar narrative).
export function timeChanged(before, after, sliceMode, paceSignal) {
  if (!before || !after) return null;
  const dateOf = scene => {
    const date = dateCandidates(scene.dateLabel,false,true).findLast(item=>item.day != null);
    return date && {...date,year:date.year ?? scene.calendarYear};
  };
  const dayDelta = civilDayDifference(dateOf(before),dateOf(after));
  const clockOf = scene => readStoryClock(String(scene.clockLabel || '').normalize('NFKC'))?.endPoint;
  const start = clockOf(before), end = clockOf(after);
  if (!start || !end) return dayDelta ? true : null;
  const a = start.minutes, b = end.minutes;
  const delta = (dayDelta ?? (a >= 22*60 && b < 6*60 && !end.dayOffset ? 1 : 0)) +
    (end.dayOffset || 0) - (start.dayOffset || 0);
  const mode = sliceModeOf({castTimeSliceMode:sliceMode});
  if (mode === 'five_slices') {
    const elapsed = delta * 1440 + b - a;
    if (paceSignal === 'slow' && delta === 1 && a >= 23*60 && b <= 60 && elapsed <= 90) return false;
    return delta !== 0 || storyPeriodAt(a,mode) !== storyPeriodAt(b,mode);
  }
  if (delta + Number(a < 360) - Number(b < 360) !== 0) return true;
  return mode !== 'days' && storyPeriodAt(a,mode) !== storyPeriodAt(b,mode);
}
