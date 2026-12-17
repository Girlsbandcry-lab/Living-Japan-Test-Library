import { isManagedTimeRule } from './companion-time-loc.js';
export { isTimeRuleOwner } from './companion-time-loc.js';

// LJ-R62-TIME-RULE-SOURCE: exclude main-story output templates while entries still have their identity.
const companionTitles = new Set(['【活点地图】世界书_自带时间地点栏和展开宏位置','【Living Japan】世界书_自带时间地点栏和展开宏位置']);

const knownMacroTitles = new Map([
  ['【活点地图】展开宏&提示词注入位置','macro'], ['【Living Japan】展开宏&提示词注入位置','macro'], ['展开宏&提示词注入位置','macro'],
  ['【固定】Living Japan 宏展开位置','macro'], ['【不用关闭】由拓展本体开关控制的正文角色定位器','locator'],
]);
export function livingJapanMacroKind(entry) {
  if (!entry) return '';
  const text = String(entry.content ?? '').trim();
  const shell = /^(?:---\s*)?\{\{(livingjapan|ljworldcast)\}\}(?:\s*---)?$/iu.exec(text);
  if (shell) return shell[1].toLowerCase() === 'livingjapan' ? 'macro' : 'locator';
  const kind = ['macro','locator'].includes(entry.livingJapanOwned) ? entry.livingJapanOwned
    : knownMacroTitles.get(String(entry.comment || entry.title || '').trim());
  if (kind === 'macro' && /\{\{livingjapan\}\}/iu.test(text)) return kind;
  if (kind === 'locator' && /\{\{ljworldcast\}\}/iu.test(text)) return kind;
  return '';
}

export function isMainStoryTimeRule(entry, bookName = entry?.bookName || entry?.world) {
  if (!entry || typeof entry !== 'object') return false;
  if (isManagedTimeRule(entry)) return true;
  const title = String(entry.comment || entry.title || '').trim();
  return companionTitles.has(String(bookName || '').replace(/\.json$/iu, ''))
    && title.startsWith('【别开！random池，可以复制进B对应位置】time_loc时间栏B_题词人替换用_');
}

export function subApiWorldbookEntries(entries, bookName) {
  return (entries || []).filter(entry => !isMainStoryTimeRule(entry, bookName));
}
