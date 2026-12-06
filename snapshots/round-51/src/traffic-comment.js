// LJ-TRAFFIC-COMMENT-20261119
// LJ-R22-TRAFFIC-DESTINATION: the time channel ignores travel metadata and place channels read the arrival.
export function trafficChannelText(text,layer) {
  return text.replace(/<!--\s*traffic\s+info\s*[：:]([\s\S]*?)-->/giu, (_, route) => {
    if (layer === 'TN') return ' ';
    const destination = /[，,]\s*至\s*([\s\S]*?)\s*[（(]目的地[）)]/u.exec(route)?.[1]?.trim();
    return destination ? destination+'。' : ' ';
  });
}
function compactRailLineLabel(value) {
  // LJ-V3-TRAFFIC-LINE-20261024：交通注释只使用最终路线中的具体线路名。
  var label = String(value || '').trim();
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
    var names = railPath.lineSegments.map(function (item) { return compactRailLineLabel(item.lineLabel); }).filter(Boolean);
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
  var tail = '（目的地），所需时间约' + Math.round(Number(estimate.minutes)) + '分钟';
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

