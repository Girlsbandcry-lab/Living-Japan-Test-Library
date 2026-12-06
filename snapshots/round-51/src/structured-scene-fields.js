// LJ-R33-SCENE-FIELDS: field values retain their positions so matching and diagnostics share scene boundaries.
const keys = {
  location: ['Location', 'Scene', 'Place', '地点', '地點', '所在地', '当前地点', '當前地點', '场景', '場景'],
  destination: ['Next Location', 'Next Scene', 'Next Place', 'Destination', '下一地点', '下一地點', '下一场景', '下一場景', '转场地点', '轉場地點', '目的地'],
  time: ['Time', 'Date', '时间', '時間', '日期', '当前时间', '當前時間'],
  weather: ['Weather', '天气', '天氣', '气象', '氣象'],
};
const kindByKey = new Map(Object.entries(keys).flatMap(([kind, names]) => names.map(name => [name.toLowerCase(), kind])));
const keyNames = [...kindByKey.keys()].map(name => name.replace(' ', '[ \\t]+')).join('|');
// LJ-R43-FIELD-BOUNDARIES: split only before a recognized key, outside a quoted field value.
const heading = new RegExp(
  String.raw`(?<boundary>^|[\r\n|｜{;；,，\[【(（]|<[\w:.-]+(?:[ \t][^<>]*)?>)[ \t]*(?:[-*•●]|\d+[.)、])?[ \t]*(?<label>(?:[*_]{1,2})?(?:[\[【(（][ \t]*)?(?:[*_]{1,2})?["'“‘]?(?<key>KEY)["'”’]?(?:[*_]{1,2})?(?:[ \t]*[\]】)）])?(?:[*_]{1,2})?[ \t]*[:：])[ \t]*`.replace('KEY', keyNames), 'giu'
);
const quotePairs = {'"':'"', "'":"'", '“':'”', '‘':'’'};
const brackets = {'[':']', '【':'】', '(' :')', '（':'）'};

function quotedEnd(text, start) {
  const endQuote = quotePairs[text[start]];
  if (!endQuote) return -1;
  for (let i = start + 1; i < text.length && !/[\r\n]/u.test(text[i]); i++) {
    if (text[i] === endQuote) return i;
    if (text[i] === '\\') i++;
  }
  return -1;
}

export function structuredSceneFields(value) {
  if (!value || !/[:：]/u.test(value)) return [];
  const text = String(value), matches = [];
  let quotedThrough = -1;
  for (const match of text.matchAll(heading)) {
    if (match.index <= quotedThrough) continue;
    const valueStart = match.index + match[0].length;
    quotedThrough = quotedEnd(text, valueStart);
    matches.push({match, valueStart, quotedThrough});
  }
  const outerBrackets = [];
  return matches.map(({match, valueStart, quotedThrough}, index) => {
    const {boundary, label, key} = match.groups;
    const start = match.index + match[0].lastIndexOf(label);
    if (boundary.startsWith('<')) outerBrackets.length = 0;
    if (brackets[boundary]) outerBrackets.push(boundary);
    for (const ch of label) {
      if (brackets[ch]) outerBrackets.push(ch);
      else if (ch === brackets[outerBrackets.at(-1)]) outerBrackets.pop();
    }
    const next = matches[index + 1]?.match.index ?? text.length;
    let raw = text.slice(valueStart, next).split(/[\r\n]|<\//u, 1)[0].trimEnd();
    if (quotedThrough >= valueStart) {
      raw = text.slice(valueStart + 1, quotedThrough);
      valueStart++;
    } else {
      raw = raw.replace(/[ \t]*\}[ \t]*$/u, '');
      while (outerBrackets.length) {
        const open = outerBrackets.at(-1), close = brackets[open];
        if (!raw.endsWith(close)) break;
        let balance = 0;
        for (const ch of raw) balance += Number(ch === open) - Number(ch === close);
        if (balance >= 0) break;
        outerBrackets.pop();
        raw = raw.slice(0, -1).trimEnd();
      }
    }
    const value = raw.trim();
    valueStart += raw.length - raw.trimStart().length;
    return {kind:kindByKey.get(key.toLowerCase().replace(/[ \t]+/gu, ' ')), value, start, valueStart, end:valueStart + value.length};
  });
}

// LJ-R42-PLACE-KEYS: only place values and prose participate in place matching; keep original offsets.
export function placeScanText(text, fields = structuredSceneFields(text)) {
  if (!fields.length) return text;
  let masked = '', cursor = 0;
  for (const field of fields) {
    const stop = field.kind === 'time' || field.kind === 'weather' ? field.end : field.valueStart;
    masked += text.slice(cursor, field.start) + ' '.repeat(stop - field.start);
    cursor = stop;
  }
  return masked + text.slice(cursor);
}
