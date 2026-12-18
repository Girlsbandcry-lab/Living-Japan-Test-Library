// LJ-TRAFFIC-COMMENT-20261119 + Phase 2 physical comment/prose isolation
// LJ-R22-TRAFFIC-DESTINATION: the time channel ignores travel/location metadata and place channels read the pure arrival.
const GEO_COMMENT_RE = /<!--\s*(traffic|location)\s+info\s*[：:]([\s\S]*?)-->/giu;

export function maskGeoComments(text) {
  return text.replace(GEO_COMMENT_RE, match=>' '.repeat(match.length));
}

export function extractGeoCommentDestination(kind, body) {
  const k = String(kind || '').toLowerCase();
  const raw = String(body || '');
  if (k === 'traffic') {
    const dest = /[，,]\s*至\s*([\s\S]*?)\s*[（(]目的地[）)]/u.exec(raw)?.[1]?.trim()
      || /[，,]\s*至\s*([\s\S]*?)(?:[，,]|$)/u.exec(raw)?.[1]?.replace(/[（(]目的地[）)]/gu, '')?.trim();
    return dest || '';
  }
  if (k === 'location') {
    return raw.replace(/[（(]目的地[）)]/gu, '').trim();
  }
  return '';
}

export function trafficChannelText(text, layer, changes) {
  return String(text ?? '').replace(GEO_COMMENT_RE, (match, kind, body, start) => {
    const destination = layer === 'TN' ? '' : extractGeoCommentDestination(kind, body);
    const replacement = destination ? destination + '。' : ' ';
    changes?.push({kind:kind.toLowerCase(),start,length:match.length,size:replacement.length});
    return replacement;
  });
}

// Phase 2 physical isolation law:
// When current_user input carries <!--traffic info：...--> or <!--location info：...-->,
// EX and IN channels extract ONLY the pure destination(s) inside those comments and mask all
// natural language outside the comments to spaces (preventing {{user}} or Japanese surname false-hits).
// When no such comment is present, 100% falls back to full-text scanning.
export function inputChannelPlaceText(text, layer, isCurrentUser = false, changes) {
  const str = String(text ?? '');
  if (!isCurrentUser || (layer !== 'EX' && layer !== 'IN')) {
    return trafficChannelText(str, layer, changes);
  }
  GEO_COMMENT_RE.lastIndex = 0;
  if (!GEO_COMMENT_RE.test(str)) {
    return str;
  }
  GEO_COMMENT_RE.lastIndex = 0;
  let masked = '';
  let cursor = 0;
  for (const match of str.matchAll(GEO_COMMENT_RE)) {
    const beforeLen = match.index - cursor;
    if (beforeLen > 0) masked += ' '.repeat(beforeLen);
    const destination = extractGeoCommentDestination(match[1], match[2]);
    const replacement = destination ? destination + '。' : ' ';
    changes?.push({kind:match[1].toLowerCase(),start:match.index,length:match[0].length,size:replacement.length});
    masked += replacement;
    cursor = match.index + match[0].length;
  }
  if (cursor < str.length) masked += ' '.repeat(str.length - cursor);
  return masked;
}

export function buildLocationComment(destinationLabel) {
  const clean = String(destinationLabel || '').replace(/[\r\n]+/g, ' ').replace(/--/g, '—').trim();
  if (!clean) return '';
  return `<!--location info： ${clean}（目的地） -->`;
}

export function explicitSceneDirections(floorText, inputSnapshot, picks) {
  const notes = Array.from(floorText.matchAll(GEO_COMMENT_RE), match=>({
    text:match[0], start:match.index, end:match.index+match[0].length,
  }));
  for (const pick of picks) {
    const start = pick.start ?? floorText.lastIndexOf(pick.text);
    if (start<0 || notes.some(note=>start<note.end && start+pick.text.length>note.start)) continue;
    notes.push({text:buildLocationComment(pick.text),start,end:start+pick.text.length,id:pick.id});
  }
  notes.sort((a,b)=>a.start-b.start);
  // Host transformations can remove a comment between the input snapshot and the saved floor.
  if (inputSnapshot !== floorText) {
    for (const match of inputSnapshot.matchAll(GEO_COMMENT_RE)) {
      if (!notes.some(note=>note.text===match[0])) notes.push({text:match[0]});
    }
  }
  return {comments:notes.map(note=>note.text),mapPlaceId:notes.at(-1)?.id};
}
// LJ-R62D-TRAIN-LABEL: remove timetable clustering labels before presenting a service.
export function cleanTrainServiceName(value) {
  return String(value || '').trim()
    .replace(/(?:[ ·・－-]+(?:东海道区间|山阳区间|主要停靠型|站站停型|東海道区間|山陽区間))+$/u, '')
    .replace(/^(.*(?:はやぶさ|こまち|やまびこ|なすの|はやて|とき|たにがわ|かがやき|はくたか|あさま|つるぎ|のぞみ|ひかり|こだま|みずほ|さくら|つばめ|かもめ))\s+\d+$/u, '$1').trim();
}
function compactRailLineLabel(value) {
  // LJ-V3-TRAFFIC-LINE-20261024：交通注释只使用最终路线中的具体线路名。
  var label = cleanTrainServiceName(value);
  if (!label) return '';
  label = label.replace(/^[^・]+・/u, '');
  var withoutRouteNumber = label.replace(/^\d+号線(?=.+線$)/u, '');
  return withoutRouteNumber || label;
}

export function isSameStationWalk(mode, estimate, railPath = estimate?.railPath) {
  return mode === 'public_transit' && estimate?.ok === true && Array.isArray(railPath?.lineSegments) && railPath.lineSegments.length === 0;
}

export function canAppendRoute(origin, destination, mode, estimate, resolved) {
  return Boolean(origin && destination && origin.id !== destination.id && resolved && estimate?.ok &&
    (mode !== 'public_transit' || Array.isArray(estimate.railPath?.lineSegments)));
}

function travelModePhrase(mode, railPath, estimate) {
  if (mode === 'public_transit' && railPath && Array.isArray(railPath.lineSegments) && railPath.lineSegments.length) {
    var names = railPath.lineSegments.map(function (item) { return item.personalName ? item.lineLabel : compactRailLineLabel(item.lineLabel); }).filter(Boolean);
    return names.length ? '乘坐（' + names.join('→') + '）' : '';
  }
  if (mode === 'public_transit') return isSameStationWalk(mode,estimate,railPath) ? '步行' : '';
  if (mode === 'driving') return '驾车（或出租）';
  if (mode === 'walking') return '步行';
  if (mode === 'bicycle') return '骑自行车';
  return '';
}

export function buildTrafficComment(input) {
  var value = input && typeof input === 'object' ? input : {};
  var origin = value.origin;
  var destination = value.destination;
  var mode = value.mode;
  var estimate = value.estimate;
  if (!origin || !destination || !["public_transit","driving","walking","bicycle"].includes(mode) || !estimate || !Number.isFinite(Number(estimate.minutes))) return '';
  var phrase = travelModePhrase(mode, value.railPath || estimate.railPath, estimate);
  if (!phrase) return '';
  var directions = '处出发 ' + phrase;
  var modeKinds = mode === 'driving'
    ? ['famous_bridge', 'famous_expressway', 'famous_road', 'famous_tunnel', 'famous_bay', 'famous_port', 'famous_pier', 'ferry_crossing']
    : mode === 'walking' || mode === 'bicycle'
      ? ['famous_bridge', 'famous_road', 'famous_tunnel', 'famous_bay', 'famous_port', 'famous_pier', 'ferry_crossing']
      : [];
  var verified = (Array.isArray(estimate.verifiedWaypoints) ? estimate.verifiedWaypoints : []).filter(function (item) {
    return item && item.verified === true && modeKinds.indexOf(item.kind) >= 0 && item.name;
  });
  if (verified.length) directions += '，将途经' + verified.map(function (item) { return item.name; }).join('、');
  var minutes = Math.round(Number(estimate.minutes));
  var tail = '（目的地），' + (estimate.hasUntimedAccess
    ? '约' + minutes + '分钟，只算站到站的时间'
    : '所需时间约' + minutes + '分钟');
  if(estimate.roughRailTime)tail+='（含站间粗估）';
  var clean = function (text) { return String(text).replace(/[\r\n]+/g, ' ').replace(/--/g, '—'); };
  var parts = ['<!--traffic info： 从 ',clean(origin.label),clean(directions)+'，至 ',clean(destination.label),tail+' -->'];
  if (value.forChatInput && (origin.preservePlaceName || destination.preservePlaceName)) {
    if (origin.preservePlaceName) parts[1] = {placeName:parts[1]};
    if (destination.preservePlaceName) parts[3] = {placeName:parts[3]};
    return parts;
  }
  return parts.join('');
}

