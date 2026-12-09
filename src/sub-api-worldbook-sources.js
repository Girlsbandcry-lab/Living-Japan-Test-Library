// LJ-R62-TIME-RULE-SOURCE: exclude main-story output templates while entries still have their identity.
const companionTitle = '【Living Japan】世界书_自带时间地点栏和展开宏位置';
const oldTimeRuleTitles = new Set([
  '【Living Japan】time_loc时间栏', '【Living Japan】time_loc时间栏A', '【Living Japan】time_loc时间栏B',
  '【Living Japan】time_loc时间栏·当前舞台',
  '【必开二选一】time_loc时间栏A', '【必开二选一】time_loc时间栏B_带社会名人题记版',
  'A. 【开一条】time_loc时间地点状态栏',
]);

const knownMacroTitles = new Map([
  ['【Living Japan】展开宏&提示词注入位置','macro'], ['展开宏&提示词注入位置','macro'],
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
  if (entry.livingJapanOwned === 'time' || entry.livingJapanOwned === 'time-loc-rule') return true;
  const title = String(entry.comment || entry.title || '').trim();
  if (oldTimeRuleTitles.has(title)) return true;
  return String(bookName || '').replace(/\.json$/iu, '') === companionTitle
    && title.startsWith('【别开！random池，可以复制进B对应位置】time_loc时间栏B_题词人替换用_');
}

export function subApiWorldbookEntries(entries, bookName) {
  return (entries || []).filter(entry => !isMainStoryTimeRule(entry, bookName));
}
