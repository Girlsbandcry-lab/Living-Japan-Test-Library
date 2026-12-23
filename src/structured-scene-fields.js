// LJ-R33-SCENE-FIELDS: field values retain their positions so matching and diagnostics share scene boundaries.
const keys = {
  location: ['Location', 'Scene', 'Place', '地点', '地點', '所在地', '当前地点', '當前地點', '场景', '場景'],
  destination: ['Next Location', 'Next Scene', 'Next Place', 'Destination', '下一地点', '下一地點', '下一场景', '下一場景', '转场地点', '轉場地點', '目的地'],
  time: ['Time', 'Date', '时间', '時間', '日期', '当前时间', '當前時間'],
  weather: ['Weather', '天气', '天氣', '气象', '氣象'],
  activity: ['Activity', '活动', '活動', '当前活动', '當前活動'],
  chapter: ['No', 'Title', 'Epigraph', '回次', '标题', '標題', '题记', '題記', '题词', '題詞', '序言'],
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

function sceneHeadings(text, includeChapter) {
  const matches = [];
  let quotedThrough = -1;
  for (const match of text.matchAll(heading)) {
    if (match.index <= quotedThrough) continue;
    const kind = kindByKey.get(match.groups.key.toLowerCase().replace(/[ \t]+/gu, ' '));
    if (kind === 'chapter' && !includeChapter) continue;
    const valueStart = match.index + match[0].length;
    quotedThrough = quotedEnd(text, valueStart);
    matches.push({match, kind, valueStart, quotedThrough});
  }
  return matches;
}

export function structuredSceneFields(value) {
  if (!value || !/[:：]/u.test(value)) return [];
  const text = String(value), matches = sceneHeadings(text, false);
  const outerBrackets = [];
  return matches.map(({match, kind, valueStart, quotedThrough}, index) => {
    const {boundary, label} = match.groups;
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
    return {kind, value, start, valueStart, end:valueStart + value.length};
  });
}

// LJ-BASE11-CHAPTER: hide literary headings only inside a time_loc block, keeping every fact at its written offset.
export function maskTimeLocChapters(text, includeLegacyFormat = false) {
  const maskCard = (block, open, body, close) => {
    const headings = sceneHeadings(body, true);
    const startsRow = ({match}) => /^[\r\n]?$/u.test(match.groups.boundary);
    const hasFactRow = headings.some(item => item.kind !== 'chapter' && startsRow(item));
    let masked = '', cursor = 0;
    for (const [i, item] of headings.entries()) {
      const {match, kind, valueStart} = item;
      if (kind !== 'chapter' || match.index < cursor) continue;
      const boundary = match.groups.boundary;
      const start = match.index + (/^[|｜;；,，]$/u.test(boundary) ? 0 : boundary.length);
      const newline = body.slice(valueStart).search(/[\r\n]/u);
      let end = newline < 0 ? body.length : valueStart + newline;
      if (!(startsRow(item) && hasFactRow)) {
        // Compact cards separate fields with bars/semicolons, or quoted JSON keys. A comma in prose does not end a motto.
        for (let j = i + 1; j < headings.length && headings[j].match.index < end; ++j) {
          const next = headings[j].match;
          if (/^[|｜;；]$/u.test(next.groups.boundary) ||
              (next.groups.boundary === ',' && next.groups.label.startsWith('"') && body.trimStart().startsWith('{'))) {
            end = next.index;
            break;
          }
        }
      }
      masked += body.slice(cursor, start) + ' '.repeat(end - start);
      cursor = end;
    }
    return cursor ? open + masked + body.slice(cursor) + close : block;
  };
  const masked = text.replace(/(<\s*time_loc(?:\s[^>]*)?>)([\s\S]*?)(<\/\s*time_loc\s*>)/giu, maskCard);
  return includeLegacyFormat ? masked.replace(/(<\s*time_format(?:\s[^>]*)?>)([\s\S]*?)(<\/\s*time_format\s*>)/giu, maskCard) : masked;
}

export function semanticDestinationText(text) {
  const fields = structuredSceneFields(text);
  const named = fields.findLast(field => ['destination','location'].includes(field.kind) && field.value);
  if (named) return named.value;
  const clauses = text.match(/[^，,。！？!?；;\n]+[？?]?/gu) || [];
  for (const clause of clauses.reverse()) {
    if (/如果|假[如设]|要是|计划|打算|想去|明天要|下次|回忆|想起|记得|曾经|去年|上次|还没|没有|尚未|并未|不去|会不会|要不要|[？?]/u.test(clause)) continue;
    const arrival = /前往|赶往|动身去|出发去|抵达|折返到|回到|返回|穿回|穿过|穿越到|传送到|搬到|来到了?|走进|走到|进入|移步到?|转到|赶到|搬去|镜头(?:转向|切到)|(?:^|我们|一起|现在|立刻)去/u.exec(clause);
    const at = arrival || /^(?:我(?:们)?|她(?:们)?|他(?:们)?|角色)?(?:现在|已经|仍然|此刻)?(?:身在|身处|站在|坐在|位于|在)/u.exec(clause);
    if (at) {
      const place = clause.slice(at.index+at[0].length).split(/谈起|聊起|讨论|提到|说起/u)[0].trim();
      if (place) return place;
    }
  }
  return '';
}

// HD-OUTSIDE-ARRIVAL · 明说没到时，目标地址暂不作本轮位置证据，保留前后实际地点和原字位。
const entrance = '(?:(?:大|馆)?门口?|入口)';
const arrivalEnd = String.raw`呢?(?=[，,。！？!?；;\s]|$)`;
const pendingDestination = new RegExp([
  String.raw`[还尚仍并](?:没有?|未)(?:(?:推门|走|跨|迈)?进(?:大?门|去|馆)|入(?:场|内|馆)|抵达|到达|到${entrance}?${arrivalEnd})`,
  `(?:距离|离)(?:${entrance}|目的地)还[有剩]`,
  `连${entrance}[都也](?:还|尚)?(?:没有?|未)(?:到达?|进去?)${arrivalEnd}`,
  String.raw`(?:前面|前方|中间)?(?:还|仍)(?:隔着?|剩下?|差|有)[ \t　]*[零一二两三四五六七八九十几百千万多\d]+[ \t　]*(?:[小大]?段路|条街|个路口|步路?|公里|米)(?:[才就][能会]?到达?${entrance}?了?)?${arrivalEnd}`
].join('|'),'gu');

function maskPendingDestination(text) {
  if (!/[还尚仍并连]/u.test(text)) return text;
  const blank = part => ' '.repeat(part.length);
  let masked = text;
  for (const match of text.matchAll(pendingDestination)) {
    const after = text.slice(match.index + match[0].length).split(/[。！？!?；;\r\n]/u,1)[0];
    if (/推门而入|进了门|[走跨迈踏]了?进(?:去|了?(?:馆里|门内|屋内))|(?:终于|已经|随后|后来)(?:抵达|进门|到了|入场)/u.test(after)) continue;
    const lead = text.slice(0,match.index).replace(/(?:但是?|却)?(?:我们|我|他|她)?\s*$/u,'').replace(/[，,。 \t]+$/u,'');
    const clause = lead.split(/[，,。！？!?；;\r\n]/u).at(-1);
    const route = [...clause.matchAll(/朝着?|(?<!方)向着?|往/gu)].at(-1);
    if (!route) continue;
    const start = lead.length - clause.length + route.index;
    masked = masked.slice(0,start) + blank(text.slice(start,lead.length)) + masked.slice(lead.length);
  }
  const distance = /(?:距离|离(?!开))[^，,。！？!?；;\r\n]{1,48}?(?=还(?:有|剩)(?:[零一二两三四五六七八九十几百\d]+|一小|一大))/gu;
  const notThere = /[还尚仍并](?:没(?:有)?|未)(?:抵达|到达?|走进|进入|进(?!门|去))[^，,。！？!?；;\r\n]{1,48}?(?=又|就|却|便|转身|后来|随后|[，,。！？!?；;\s]|$)/gu;
  return masked.replace(distance,blank).replace(notThere,blank);
}

// LJ-R42-PLACE-KEYS: only place values and prose participate in place matching; keep original offsets.
export function placeScanText(text, fields = structuredSceneFields(text)) {
  if (!fields.length) return maskPendingDestination(text);
  let masked = '', cursor = 0;
  for (const field of fields) {
    const stop = field.kind === 'location' || field.kind === 'destination' ? field.valueStart : field.end;
    masked += text.slice(cursor, field.start) + ' '.repeat(stop - field.start);
    cursor = stop;
  }
  const prose=masked + text.slice(cursor);
  return fields.some(f=>f.kind==='location'||f.kind==='destination') ? prose : maskPendingDestination(prose);
}

// LJ-QUEUE-1.2-ACTIVITY: the event channel keeps the activity; other local readers keep the original offsets.
export function maskSceneActivity(text, fields) {
  let masked = '', cursor = 0;
  for (const field of fields) {
    if (field.kind !== 'activity') continue;
    masked += text.slice(cursor,field.start) + ' '.repeat(field.end-field.start);
    cursor = field.end;
  }
  return cursor ? masked + text.slice(cursor) : text;
}
