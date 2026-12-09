import { readStoryClock } from './story-time-nodes.js';

export function storyEndpointMinutes(text) {
  return readStoryClock(String(text ?? '').normalize('NFKC'))?.endPoint?.minutes ?? null;
}

export function storyPeriodAt(minutes) {
  if (!Number.isFinite(minutes)) return null;
  const time = ((minutes % 1440) + 1440) % 1440;
  if (time < 300 || time >= 1320) return '深夜';
  if (time < 540) return '早晨';
  if (time < 720) return '上午';
  if (time < 990) return '午后';
  return '傍晚与晚间';
}
