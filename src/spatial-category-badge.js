// LJ-Q4.1-SPATIAL-BADGE: custom map categories share a printable stamp across all views.
const inks = ['#87483e','#29635a','#475b84','#72507e','#765829','#6b623b','#385f72','#81465e'];
const split = new Intl.Segmenter(undefined,{granularity:'grapheme'});
const characters = value => Array.from(split.segment(value),part=>part.segment);
const badgePrefix = 'stamp-';

export function badgeLetters(name, fallback = '类') {
  let text = String(name || '').normalize('NFKC').trim();
  let bracketText = '';
  while (text) {
    const number = text.match(/^(?:第\s*)?(?:\d+|[一二三四五六七八九十]+)[.、:：)\-\s]+\s*/u);
    if (number) { text = text.slice(number[0].length); continue; }
    const bracket = text.match(/^(?:【([^】]*)】|\[([^\]]*)\]|\(([^)]*)\)|「([^」]*)」)\s*/u);
    if (!bracket) break;
    bracketText = bracket.slice(1).find(value=>value != null)?.trim() || bracketText;
    text = text.slice(bracket[0].length);
  }
  const core = (text || bracketText).replace(/^[^\p{L}\p{N}]+/u,'');
  const latin = core.match(/^[\p{Script=Latin}\d]{1,3}/u);
  if (latin) return latin[0];
  const cjk = core.match(/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]{1,2}/u);
  if (cjk) return cjk[0];
  return characters(core).slice(0,2).join('') || fallback;
}

export function checkedBadgeText(value) {
  const text = String(value || '').trim();
  if (characters(text).length > 3 || /[\r\n\t]/u.test(text)) throw Error('图标缩略字请填 1～3 个字，也可以留空自动生成。');
  return text;
}

export function spatialBadgeId(id,name,manual,layer) {
  let hash = 0;
  for (const char of id || name) hash = (Math.imul(hash,31) + char.codePointAt(0)) >>> 0;
  const glyph = manual || badgeLetters(name,layer === 'EX' ? '外' : '内');
  return badgePrefix + (hash % inks.length) + '-' + Array.from(glyph,char=>char.codePointAt(0).toString(16)).join('-');
}

export function spatialBadgeGraphic(id) {
  if (typeof id !== 'string' || !id.startsWith(badgePrefix)) return null;
  const parts = id.slice(badgePrefix.length).split('-');
  const ink = inks[parts.shift()];
  if (!ink || !parts.length || !parts.every(part=>/^[\da-f]{1,6}$/u.test(part) && parseInt(part,16)<=0x10ffff)) return null;
  return {glyph:parts.map(part=>String.fromCodePoint(parseInt(part,16))).join(''),ink};
}
