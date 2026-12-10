import { readStoryClock } from './story-time-nodes.js';

// LJ-3.3-PACE: use the same slice boundaries in the semantic prompt and local scheduler.
const periods = {
  three: [[300,'上午'], [720,'午后'], [990,'晚间与深夜']],
  five: [[300,'早晨'], [540,'上午'], [720,'午后'], [990,'傍晚与晚间'], [1320,'深夜']],
};

export function sliceModeOf(settings) {
  const mode = settings?.castTimeSliceMode;
  return mode === 'three' || mode === 'days' ? mode : 'five';
}

export function expandPaceRule(prompt, settings) {
  const mode = sliceModeOf(settings);
  let rule = '按故事里的生活日划分。同日内均为 slow，明确进入下一生活日用 day_jump，跨多日用 long_jump。';
  if (mode !== 'days') {
    const cutoffs = periods[mode].map(([start,name]) => {
      const time = [Math.floor(start / 60), start % 60].map(n => String(n).padStart(2,'0')).join(':');
      return time + '起' + name;
    }).join('、');
    rule = '每个生活日按' + (mode === 'three' ? '三' : '五') + '段划分。' + cutoffs +
      '。自由历法按故事里对应的时段判断。同段连续用 slow，进入新时段用 slice_shift，跨生活日用 day_jump，跨多日或长跳用 long_jump。';
  }
  return String(prompt ?? '').replaceAll('{{时间切片与场外步频口径}}', rule);
}

export function storyEndpointMinutes(text) {
  return readStoryClock(String(text ?? '').normalize('NFKC'))?.endPoint?.minutes ?? null;
}

export function storyPeriodAt(minutes, mode = 'five') {
  if (!Number.isFinite(minutes)) return null;
  if (mode === 'days') return '当日';
  const time = ((minutes % 1440) + 1440) % 1440;
  const slices = periods[mode] || periods.five;
  return (slices.findLast(([start]) => time >= start) || slices.at(-1))[1];
}
