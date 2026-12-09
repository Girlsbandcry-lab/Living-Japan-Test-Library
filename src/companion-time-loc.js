import { isMainStoryTimeRule } from './sub-api-worldbook-sources.js';

// LJ-R62-BOOK-TIMELOC: the selected book owns its main-story time rule.
export const modernTimeTitle = '【Living Japan】time_loc时间栏A';
export const stageTimeTitle = '【Living Japan】time_loc时间栏·当前舞台';
export const modernTimeRule = [
  '---',
  '<time_loc>时间地点天气栏规范：',
  '每次回复必须在正文最开头输出一次 <time_loc> 块，严禁修改标签名或字段名。无转场时固定三行，仅在本轮发生跨场景转移时增写第四行 Next Location：',
  '',
  '<time_loc>',
  'Time：YYYY-MM-DD ｜ 周X HH:MM -> 本轮结束时间',
  'Location：都道县府·市区町村·街区或车站·具体场所 ｜ 具体子空间或方位',
  'Weather：本轮结束时间点的一句气象与物候实况',
  '</time_loc>',
  '',
  '填写要求：',
  '1. 时间（Time）：使用公历、星期与24小时制，随本轮剧情自然推进，无故不得跳时空，严禁古风计时。',
  '2. 地点（Location / Next Location）：全角竖线左侧按日本行政与地理层级从大到小用「·」连接，保留真实的街区名、车站名或店名；右侧写店内位置、房间名或具体方位。同片场只写 Location，同轮跨片场增写 Next Location。',
  '3. 天气（Weather）：用平实天气预报体写一句本轮结束时刻与当前片场的实况，尽量10字内、不超过20字。',
  '---',
].join('\n');

export const stageTimeRule = [
  '<time_loc>正文时间地点栏：在每轮正文开头输出一次以下栏位。',
  '<time_loc>',
  'Time：故事已经明确的日期或时段，写到本轮结束时刻',
  'Location：当前舞台中的地点 ｜ 具体位置',
  'Weather：人物所在地点此刻可感知的天气或环境',
  '</time_loc>',
  '沿用故事自己的纪年、计时方式和地名称呼。已知上下级地点时，从大到小以「·」连接；只知道一个地点便只写该地。室内或地下可以写当前环境。时间或天气尚不明时留作未明。',
  '若本轮确实转场，在 Location 下另写一行 Next Location：到达地点 ｜ 具体位置。',
].join('\n');

export function isManagedTimeRule(entry) {
  const title = entry?.comment || entry?.title || '';
  return !/random池|别开/.test(title) && isMainStoryTimeRule(entry);
}

export function isTimeLocRuleEntry(entry) {
  if (!entry || typeof entry !== 'object') return false;
  const comment = String(entry.comment || '').trim();
  if (comment.includes('random池') || comment.includes('别开')) return false;
  if (isManagedTimeRule(entry)) return true;
  return /^time_loc$/i.test(comment)
    || (/(?:时间栏|时间地点栏|时间地点状态栏)(?:规则|规范|模板)?$/u.test(comment) && /<time_loc>/i.test(entry.content || ''));
}

// Fingerprints of the two unmarked texts in the locked original, including punctuation and newlines.
const shippedRules = new Map([
  ['【必开二选一】time_loc时间栏A', [1086, 'eec45aeb908aab80']],
  ['【必开二选一】time_loc时间栏B_带社会名人题记版', [1781, '211e43c4f094d479']],
]);

export function originalTimeMode(entry) {
  if (!entry) return '';
  const owned = ['time', 'time-loc-rule'].includes(entry.livingJapanOwned);
  if ((owned || entry.comment === stageTimeTitle) && entry.content === stageTimeRule) return 'stage';
  if ((owned || entry.comment === modernTimeTitle) && entry.content === modernTimeRule) return 'modern';
  const signature = shippedRules.get(entry.comment);
  if (!signature || entry.content?.length !== signature[0]) return '';
  let hash = 14695981039346656037n;
  for (let i = 0; i < entry.content.length; i++) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(entry.content.charCodeAt(i))) * 1099511628211n);
  }
  return hash.toString(16) === signature[1] ? 'modern' : '';
}

export function bookTimeLocState(book, bookName = '') {
  const rows = Object.values(book?.entries || {}).filter(isTimeLocRuleEntry);
  const managed = rows.filter(isManagedTimeRule);
  const active = managed.filter(row => row.disable !== true);
  const externalActive = rows.some(row => row.disable !== true && !isManagedTimeRule(row));
  const edited = active.some(row => !originalTimeMode(row));
  const mode = active.length ? (edited ? 'custom' : originalTimeMode(active[0]))
    : managed.length ? 'off' : externalActive ? 'custom' : rows.length ? 'off' : 'absent';
  return { bookName, exists: Boolean(book), mode, customActive: edited, externalActive };
}
