import {capitalMapBaseName} from './capital-map-quota.js';
export {capitalMapBaseName};
// LJ-R29-MAP-NAME-TAIL: keep the part that distinguishes neighbouring buildings within the same label budget.
const buildingNameTail = /(?:[0-9０-９]{1,4}(?:[号號][馆館楼樓栋棟]|[馆館栋棟])?|[A-ZＡ-Ｚ][馆館栋棟]|[东東西南北]{1,2}(?:街[区區]|[馆館栋棟翼])|[本主新别別][馆館棟栋]|(?<![a-z])(?:(?:east|west|north|south)[ -]+)?(?:annexe?|tower|wing))$/iu;
export function cutMapName(value, max = 10) {
  const name = String(value || '');
  const unit = char => char.charCodeAt(0) > 0x2e7f ? 1 : 0.56;
  let units = 0, output = '';
  for (const char of name) {
    units += unit(char);
    if (units > max) {
      const suffix = name.match(buildingNameTail)?.[0];
      if (!suffix) return output.trimEnd() + '…';
      const suffixWidth = Array.from(suffix).reduce((sum,c)=>sum+unit(c),0);
      const tail = suffixWidth + 1 <= max ? suffix : '';
      const prefixBudget = max - 1 - (tail ? suffixWidth : 0);
      let prefix = '', used = 0;
      for (const c of output) {
        used += unit(c);
        if (used > prefixBudget) break;
        prefix += c;
      }
      return prefix.trimEnd() + '…' + tail;
    }
    output += char;
  }
  return output;
}
import {canonicalPlaceTypePath, IN_PLACE_TAXONOMY_V3, EX_PLACE_TAXONOMY_V3, resolveCanonicalTypeId} from './place-taxonomy-v3.js';
import {legacyFoodHall, legacyGolfCourse, spatialCategoryId} from './legacy-spatial-ids.js';
// LJ-MAP-LEVELS-20261031: object roles and zoom bands are shared by all three layouts.
export function mapLevelPolicy(mode, scale) {
  const near = scale > 1 / 0.62, street = scale > 1 / 0.3;
  return { mode, near, street, regionAnchor: scale > (1 / 0.3) * Math.exp(1), close: scale > 1 / 0.03,
    regions: true, featured: mode === 'schem' || mode !== 'map' && near,
    stations: mode === 'schem' || mode !== 'map' && near,
    ordinary: mode === 'ultra' && street,
    regionCircles: mode !== 'ultra', capitalBand: capitalZoomBand(scale) };
}

// LJ-R23-M3: gesture stops and marker-density bands serve separate purposes.
// LJ-R24-FULL-VIEW: complete mainland bounds in the capital railway projection.
export const CAPITAL_FULL_BOUNDS = [-1960, -1650, 3740, 3120];
export const CAPITAL_ZOOM_STEPS = [0.08, 0.14, 0.25, 0.45, 0.85, 1.6, 2.9, 5.2, 9.5, 18, 35, 72, 155, 320, 620];
export const CAPITAL_MAX_SCALE = CAPITAL_ZOOM_STEPS.at(-1);
// Native wheel deltas arrive as floats. Preserve continuous motion, but make arrival at a stop exact.
export function normalizeCapitalZoom(scale) {
  return CAPITAL_ZOOM_STEPS.find(stop => Math.abs(scale - stop) <= stop * 1e-6) ?? scale;
}
export function capitalFitScale(width, height) {
  return Math.min(Math.max(120, width) / 5700, Math.max(120, height) / 4770) * 0.88;
}
export function minCapitalScale(width, height) {
  return capitalFitScale(width, height);
}
export function capitalStepScale(scale, delta, minimum = CAPITAL_ZOOM_STEPS[0]) {
  const steps = [minimum, ...CAPITAL_ZOOM_STEPS.filter(stop => stop > minimum + 1e-6)];
  const stops = delta > 0 ? steps : [...steps].reverse();
  const next = stops.filter(stop => delta > 0 ? stop > scale + 1e-6 : stop < scale - 1e-6);
  return next[Math.min(next.length, Math.abs(delta)) - 1] ?? scale;
}
export const CAPITAL_ZOOM_BANDS = [
  { band: 1, min: 0, max: 0.28, name: '首都圈全境' },
  { band: 2, min: 0.28, max: 2, name: '都县' },
  { band: 3, min: 2, max: 5, name: '区' },
  { band: 4, min: 5, max: 13, name: '街区群' },
  { band: 5, min: 13, max: 33, name: '街区' },
  { band: 6, min: 33, max: 100, name: '街' },
  { band: 7, min: 100, max: 250, name: '楼' },
  { band: 8, min: 250, max: CAPITAL_MAX_SCALE, name: '店' },
];
export function capitalZoomBand(scale) {
  const value = Number.isFinite(scale) ? Math.max(0, scale) : 0;
  return CAPITAL_ZOOM_BANDS.find(row => value < row.max)?.band || 8;
}

export const mapPointRole = entity => entity?.mapRole || (entity?.kind === 'map-region' ? 'region' :
  entity?.kind === 'station' || entity?.type === '车站' || ['train_station', 'light_rail_and_subway_station'].includes(entity?.subtype) ? 'station' : 'ordinary');

export const mapRolePriority = entity => ({ region: 0, featured: 1, station: 2, ordinary: 3 })[mapPointRole(entity)] ?? 3;

// The two railway sources use different names for the same physical service.
// Keep their geometry separate, but publish one visual identity for labels and stations.
const RAIL_STYLES = {
  'rail-jr-east-yamanote': ['山手线', '#9acd32', 'core'],
  'rail-jr-east-keihin-tohoku': ['京滨东北线', '#00b2e5', 'core'],
  'rail-jr-east-chuo': ['中央线', '#f15a22', 'major'],
  'rail-jr-east-chuo-sobu': ['总武线', '#ffd400', 'major'],
  'rail-jr-east-sobu': ['总武线', '#ffd400', 'major'],
  'rail-jr-east-saikyo': ['埼京线', '#00ac9a', 'major'],
  'rail-jr-east-shonan-shinjuku': ['湘南新宿线', '#e21f26', 'major'],
  'rail-jr-east-tokaido': ['东海道线', '#f68b1e', 'major'],
  'rail-jr-east-yokosuka': ['横须贺线', '#0067c0', 'major'],
  'rail-jr-east-keiyo': ['京叶线', '#c9242f', 'major'],
  'rail-jr-east-takasaki': ['高崎线', '#f68b1e', 'major'],
  'rail-jr-east-utsunomiya': ['东北线', '#f68b1e', 'major'],
  'rail-jr-east-joban': ['常磐线', '#1daf7e', 'major'],
  'rail-jr-east-yokohama': ['横滨线', '#2a9b50', 'local'],
  'rail-jr-east-nambu': ['南武线', '#e8b800', 'local'],
  'rail-jr-east-musashino': ['武藏野线', '#f15a22', 'local'],
  'rail-jr-east-sagami': ['相模线', '#009793', 'branch'],
  'rail-jr-east-hachiko': ['八高线', '#a8a39d', 'branch'],
  'rail-jr-east-kawagoe': ['川越线', '#a8a39d', 'branch'],
  'rail-jr-east-tsurumi': ['鹤见线', '#ffd400', 'branch'],
  'rail-jr-east-negishi': ['根岸线', '#00b2e5', 'major'],
  'rail-tokyo-metro-ginza': ['银座线', '#ff9500', 'core'],
  'rail-tokyo-metro-marunouchi': ['丸之内线', '#f62e36', 'core'],
  'rail-tokyo-metro-hibiya': ['日比谷线', '#b5b5ac', 'core'],
  'rail-tokyo-metro-tozai': ['东西线', '#00a7db', 'major'],
  'rail-tokyo-metro-chiyoda': ['千代田线', '#00bb85', 'major'],
  'rail-tokyo-metro-yurakucho': ['有乐町线', '#d7c447', 'major'],
  'rail-tokyo-metro-hanzomon': ['半藏门线', '#8f76d6', 'major'],
  'rail-tokyo-metro-namboku': ['南北线', '#00ac9b', 'major'],
  'rail-tokyo-metro-fukutoshin': ['副都心线', '#9c5e31', 'major'],
  'rail-toei-asakusa': ['浅草线', '#ef454a', 'major'],
  'rail-toei-mita': ['三田线', '#0079c2', 'major'],
  'rail-toei-shinjuku': ['新宿线', '#6cbb5a', 'major'],
  'rail-toei-oedo': ['大江户线', '#b6007a', 'major'],
  'rail-keio-line': ['京王线', '#dd0077', 'major'],
  'rail-keio-inokashira': ['京王井之头线', '#000088', 'local'],
  'rail-keio-new-line': ['京王新线', '#dd0077', 'local'],
  'rail-keio-sagamihara': ['京王相模原线', '#dd0077', 'local'],
  'rail-keio-takao': ['京王高尾线', '#dd0077', 'branch'],
  'rail-keio-dobutsuen': ['京王动物园线', '#dd0077', 'branch'],
  'rail-keio-keibajo': ['京王竞马场线', '#dd0077', 'branch'],
  'rail-odakyu-odawara': ['小田急线', '#2288cc', 'major'],
  'rail-odakyu-enoshima': ['小田急江ノ岛线', '#2288cc', 'local'],
  'rail-odakyu-tama': ['小田急多摩线', '#2288cc', 'local'],
  'rail-tokyu-toyoko': ['东急东横线', '#da0442', 'major'],
  'rail-tokyu-den-en-toshi': ['东急田园都市线', '#20a288', 'major'],
  'rail-tokyu-meguro': ['东急目黑线', '#009cd8', 'local'],
  'rail-tokyu-ikegami': ['东急池上线', '#009f40', 'local'],
  'rail-tokyu-tamagawa': ['东急多摩川线', '#ae0378', 'local'],
  'rail-tokyu-oimachi': ['东急大井町线', '#f18c43', 'local'],
  'rail-tokyu-setagaya': ['东急世田谷线', '#fcc800', 'branch'],
  'rail-tokyu-kodomonokuni': ['东急こどもの国线', '#0068b7', 'branch'],
  '东急新横滨线': ['东急新横滨线', '#a1764a', 'local'],
  'rail-tobu-sky-tree': ['东武晴空塔线', '#0f6cc3', 'major'],
  'rail-tobu-tojo': ['东武东上线', '#004098', 'major'],
  'rail-tobu-nikko': ['东武日光线', '#0f6cc3', 'local'],
  'rail-tobu-noda': ['东武野田线', '#2aa7b0', 'local'],
  'rail-seibu-ikebukuro': ['西武池袋线', '#f3a400', 'major'],
  'rail-seibu-shinjuku': ['西武新宿线', '#36a2dd', 'major'],
  'rail-seibu-haijima': ['西武拜岛线', '#0099d8', 'local'],
  'rail-seibu-kokubunji': ['西武国分寺线', '#0099d8', 'local'],
  'rail-seibu-tamagawa': ['西武多摩川线', '#f6b817', 'local'],
  'rail-seibu-tamako': ['西武多摩湖线', '#f6b817', 'local'],
  'rail-seibu-sayama': ['西武狭山线', '#e7a014', 'branch'],
  'rail-seibu-yamaguchi': ['西武山口线', '#e7a014', 'branch'],
  'rail-seibu-chichibu': ['西武秩父线', '#f3a400', 'branch'],
  'rail-keikyu-main': ['京急线', '#e5171f', 'major'],
  'rail-keikyu-kurihama': ['京急久里滨线', '#e5171f', 'local'],
  'rail-keikyu-zushi': ['京急逗子线', '#e5171f', 'local'],
  'rail-keikyu-daishi': ['京急大师线', '#e5171f', 'branch'],
  'rail-keisei-main': ['京成线', '#005aaa', 'major'],
  'rail-keisei-oshiage': ['京成押上线', '#005aaa', 'major'],
  'rail-keisei-narita-sky-access': ['京成成田空港线', '#005aaa', 'major'],
  'rail-keisei-chiba': ['京成千叶线', '#005aaa', 'local'],
  'rail-keisei-chihara': ['京成千原线', '#005aaa', 'local'],
  'rail-keisei-higashi-narita': ['京成东成田线', '#005aaa', 'branch'],
  'rail-keisei-kanamachi': ['京成金町线', '#005aaa', 'branch'],
  'rail-keisei-matsudo': ['京成松户线', '#005aaa', 'branch'],
  'rail-hokuso-hokuso': ['北总线', '#1a5cad', 'major'],
  'rail-sotetsu-main': ['相铁本线', '#0066b3', 'major'],
  'rail-sotetsu-izumino': ['相铁いずみ野线', '#0066b3', 'local'],
  'rail-shin-keisei': ['新京成线', '#ef5a29', 'local'],
  'rail-tsukuba-express': ['筑波快线', '#2e3192', 'major'],
  'rail-rinkai': ['临海线', '#00418e', 'major'],
  'rail-yurikamome': ['百合鸥号', '#0068b7', 'major'],
  'rail-tama-monorail': ['多摩单轨铁路', '#ff6600', 'local'],
  'rail-nippori-toneri': ['日暮里・舍人线', '#d53a77', 'local'],
  'rail-tokyo-sakura-tram': ['都电荒川线', '#009f40', 'local'],
  'rail-saitama-rapid': ['埼玉高速铁道线', '#00866b', 'local'],
  'rail-minatomirai': ['みなとみらい线', '#1c3f94', 'major'],
  'rail-enoden': ['江ノ岛电铁线', '#1e7f4f', 'local'],
  'rail-shonan-monorail': ['湘南单轨铁路', '#00479d', 'local'],
  'rail-yokohama-blue': ['横滨市营地铁蓝线', '#0070c0', 'major'],
  'rail-yokohama-green': ['横滨市营地铁绿线', '#00a33e', 'local'],
  'rail-hakone-tozan': ['箱根登山铁道', '#f15a22', 'local'],
  'rail-hakone-cable': ['箱根登山缆车', '#f15a22', 'branch'],
  'rail-hakone-ropeway': ['箱根空中缆车', '#f15a22', 'branch'],
  'rail-izu-hakone-sunzu': ['伊豆箱根铁道骏豆线', '#2f6eb5', 'local'],
  'rail-izu-hakone-daiyuzan': ['大雄山线', '#2f6eb5', 'local'],
  'rail-gakunan': ['岳南电车线', '#005baa', 'branch'],
  'rail-izu-kyuko': ['伊豆急行线', '#0094c8', 'local'],
  'rail-izu-hakone': ['伊豆箱根铁道线', '#2f6eb5', 'local'],
  'rail-chichibu': ['秩父本线', '#0070c0', 'local'],
  'rail-jr-east-gotemba': ['御殿场线', '#f08300', 'local'],
  'rail-jr-east-ito': ['伊东线', '#f68b1e', 'local'],
  'rail-jr-east-sobu-rapid': ['总武线', '#0067c0', 'major'],
  'rail-jr-east-narita': ['成田线', '#00b261', 'local'],
  'rail-jr-east-uchibo': ['内房线', '#00b2e5', 'local'],
  'rail-jr-east-sotobo': ['外房线', '#f15a22', 'local'],
  'rail-jr-east-togane': ['东金线', '#f15a22', 'branch'],
  'rail-jr-east-kururi': ['久留里线', '#00b2e5', 'branch'],
  'rail-jr-east-kashima': ['鹿岛线', '#c56b31', 'branch'],
  'rail-kominato': ['小凑铁道线', '#8d4d29', 'local'],
  'rail-isumi': ['いすみ线', '#f2b700', 'local'],
  'rail-choshi': ['铫子电気铁道线', '#a0473d', 'branch'],
  'rail-ryutetsu': ['流山线', '#b39b00', 'branch'],
  'rail-chiba-monorail-1': ['千叶都市モノレール1号线', '#28429a', 'local'],
  'rail-chiba-monorail-2': ['千叶都市モノレール2号线', '#28429a', 'local'],
  'rail-yamaman-yukarigaoka': ['ユーカリが丘线', '#74c7be', 'branch'],
  'rail-disney-resort': ['迪士尼度假区线', '#4bb5e5', 'branch'],
  'rail-toyo-rapid': ['东叶高速线', '#3f9a3f', 'local'],
  'rail-saitama-new-shuttle': ['伊奈线', '#f2b700', 'local',
  ],
  'rail-shibayama': ['芝山铁道线', '#2f8f5b', 'branch'],
};
const MLIT_NAMES = [
  [/^东日本旅客铁道 /, ''], [/^东海旅客铁道 /, ''], [/^东京地下铁 \d+号线/, ''],
  [/^东京都 \d+号线/, ''], [/^横滨市 1号线$/, '横滨市营地铁蓝线'], [/^横滨市 3号线$/, '横滨市营地铁蓝线'],
  [/^横滨市 4号线$/, '横滨市营地铁绿线'], [/^东武铁道 伊势崎线$/, '东武晴空塔线'],
  [/^东武铁道 东上本线$/, '东武东上线'], [/^东武铁道 /, '东武'],
  [/^西武铁道 西武秩父线$/, '西武秩父线'], [/^西武铁道 /, '西武'],
  [/^京王电铁 /, '京王'], [/^京滨急行电铁 本线$/, '京急线'], [/^京滨急行电铁 /, '京急'],
  [/^小田急电铁 小田原线$/, '小田急线'], [/^小田急电铁 /, '小田急'],
  [/^东急电铁 东急新横滨线$/, '东急新横滨线'], [/^东急电铁 /, '东急'],
  [/^相模铁道 /, ''], [/^京成电铁 本线$/, '京成线'], [/^京成电铁 /, '京成'],
  [/^首都圏新都市铁道 常磐新线$/, '筑波快线'], [/^横滨高速铁道 みなとみらい21线$/, 'みなとみらい线'],
  [/^小田急箱根 铁道线$/, '箱根登山铁道'], [/^小田急箱根 钢索线$/, '箱根登山缆车'],
  [/^舞滨リゾートライン ディズニーリゾートライン$/, '迪士尼度假区线'],
  [/^横滨シーサイドライン 金泽シーサイドライン$/, '金泽シーサイドライン'],
  [/^千叶都市モノレール 1号线$/, '千叶都市モノレール1号线'], [/^千叶都市モノレール 2号线$/, '千叶都市モノレール2号线'],
];
const COLOR_OVERRIDES = {
  相铁本线:'#0066b3', 相铁いずみ野线:'#0066b3', 相铁新横滨线:'#0066b3',
  江の岛线:'#00479d', 金泽シーサイドライン:'#f68b1e', 伊奈线:'#f2b700', 秩父本线:'#0070c0', いすみ线:'#f2b700',
  大山钢索线:'#0090d4', 箱根登山缆车:'#f15a22', 东急目黑线:'#009cd8', 东急池上线:'#009f40',
  东急多摩川线:'#ae0378', 东急世田谷线:'#fcc800', 东急新横滨线:'#a1764a',
  东海道新干线:'#578d98', 御殿场线:'#f08300',
  京急线:'#e5171f', 京急久里滨线:'#e5171f', 京急逗子线:'#e5171f', 京急大师线:'#e5171f',
  西武池袋线:'#f3a400', 西武新宿线:'#36a2dd', 西武山口线:'#e7a014', 西武狭山线:'#e7a014', 西武秩父线:'#f3a400',
  东武日光线:'#0f6cc3', 东武越生线:'#004098', 京成成田空港线:'#005aaa',
  有乐町线:'#d7c447', 东西线:'#00a7db', 新宿线:'#6cbb5a',
  筑波快线:'#2e3192', 埼玉高速铁道线:'#00866b', 北总线:'#1a5cad', 迪士尼度假区线:'#4bb5e5',
  横滨市营地铁蓝线:'#0070c0', 横滨市营地铁绿线:'#00a33e', みなとみらい线:'#1c3f94',
  流山线:'#b39b00', 江ノ岛电铁线:'#1e7f4f',
};
const railRank = { core: 0, major: 1, local: 2, branch: 3 };
const CANONICAL_RAIL_STYLES = {};
for (const style of Object.values(RAIL_STYLES)) {
  const previous = CANONICAL_RAIL_STYLES[style[0]];
  CANONICAL_RAIL_STYLES[style[0]] = [style[0], previous?.[1] || style[1], previous && railRank[previous[2]] < railRank[style[2]] ? previous[2] : style[2]];
}
export function capitalRailName(record) {
  const raw = String(record?.n || record?.name || record?.id || '').trim();
  const direct = RAIL_STYLES[record?.id]?.[0] || RAIL_STYLES[raw]?.[0];
  if (direct) return direct;
  for (const [pattern, replacement] of MLIT_NAMES) if (pattern.test(raw)) return raw.replace(pattern, replacement).trim();
  if (record?.id?.startsWith('mlit-') && raw.includes(' ')) return raw.slice(raw.indexOf(' ') + 1).trim();
  return raw.replace(/^JR(.+?)(?:（线路设施）|\(线路设施\))?$/, '$1').replace(/（线路设施）|\(线路设施\)/g, '').trim();
}
export function capitalRailColor(record) {
  const name = capitalRailName(record), raw = String(record?.n || record?.name || '');
  const calibrated = COLOR_OVERRIDES[name] || CANONICAL_RAIL_STYLES[name]?.[1] || RAIL_STYLES[record?.id]?.[1] || RAIL_STYLES[name]?.[1];
  if (calibrated) return calibrated;
  if (record?.id?.startsWith('mlit-') && raw.startsWith('东日本旅客铁道 ')) return '#2a9b50';
  return record?.c || '#94a8af';
}
export function capitalRailIdentity(record) {
  const direct = RAIL_STYLES[record?.id];
  const name = capitalRailName(record);
  return { name, color: capitalRailColor(record), railTier: CANONICAL_RAIL_STYLES[name]?.[2] || direct?.[2] || record?.railTier || 'local' };
}
export function capitalRailStationLines(station, railways = []) {
  const byId = new Map(railways.map(row => [row.id, row]));
  return [...new Set((station?.lineIds || []).map(id => capitalRailName(byId.get(id) || { id })).filter(Boolean))];
}
export function capitalStationLineCount(station, railways) {
  if (railways) return capitalRailStationLines(station, railways).length;
  if (Number.isFinite(station?.railLineCount)) return station.railLineCount;
  return new Set(station?.railLines || station?.lineIds || []).size;
}
export function capitalRailLevel(mode, scale) { return capitalZoomBand(scale); }
// LJ-R23-M1: geographical coverage and local station identity complement interchange counts.
export function capitalPeripheral(row) {
  const c = row?.coordinates || row?.displayAnchorCoordinates || row;
  const lon = Number(c?.longitude), lat = Number(c?.latitude);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return Boolean(row?.peripheral);
  const near = (x,y,km) => Math.hypot((lon-x)*90.7,(lat-y)*111) < km;
  return !near(139.745,35.68,9) && !near(139.636,35.454,4.5);
}
export function pathSegments(d) {
  const segments = []; let command = '', current = null, numbers = [], segment = null;
  for (const token of String(d || '').match(/[MLZmlz]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) || []) {
    if (/^[MLZmlz]$/.test(token)) { command = token; numbers = []; if (/^Z$/i.test(token)) { current = null; segment = null; } continue; }
    if (!/^[ML]$/i.test(command)) continue;
    numbers.push(Number(token)); if (numbers.length < 2) continue;
    const point = [numbers[0], numbers[1]]; numbers = [];
    if (command === 'M' || command === 'm' || !current) { current = point; segment = [point]; segments.push(segment); command = 'L'; }
    else { segment.push(point); current = point; }
  }
  return segments;
}
export function pointInSegments(x, y, rings) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
  }
  return inside;
}

const overviewGatewayNames = new Set('秩父 西武秩父 熊谷 铫子 成田 馆山 木更津 箱根汤本 小田原 镰仓 高尾山口 川越'.split(' '));
export const capitalOverviewGateway = station => overviewGatewayNames.has(String(station.name || station.n || '').replace(/[站駅]$/u, ''));
const excursionGatewayNames = new Set('镰仓 江之岛 片濑江之岛 箱根汤本 强罗 小田原 川越 本川越 秩父 西武秩父 成田 木更津 馆山 高尾山口 奥多摩 逗子 热海'.split(' '));
const excursionGateway = station => excursionGatewayNames.has(String(station.name || station.n || '').replace(/[站駅]$/u,''));
export function markMunicipalStations(stations, areas) {
  const nearby = stations.filter(station => capitalPeripheral(station));
  for (const station of nearby) if (excursionGateway(station)) station.municipalGateway = true;
  for (const area of areas || []) {
    if (!/[市町村]$/u.test(area.n) || !area.b || !area.d) continue;
    const [left,top,right,bottom] = area.b;
    const center = [(left+right)/2,(top+bottom)/2], name = area.n.slice(0,-1);
    const choices = nearby.filter(s => s.x>=left && s.x<=right && s.y>=top && s.y<=bottom);
    if (!choices.length) continue;
    const rings = pathSegments(area.d);
    const ranked = choices.filter(station => pointInSegments(station.x, station.y, rings)).map(s => ({s, same:s.name.replace(/[站駅]$/u,'')===name, distance:Math.hypot(s.x-center[0],s.y-center[1])}));
    ranked.sort((a,b)=>Number(b.same)-Number(a.same) || capitalStationLineCount(b.s)-capitalStationLineCount(a.s) || a.distance-b.distance);
    if (ranked.length) ranked[0].s.municipalGateway = true;
  }
}
export function capitalRailVisible(record, level, scale, mode) {
  if (scale < 0.28) return ['core','major'].includes(record.railTier);
  return true; // Keep the transit network in all four views once the bay is in view.
}
export function capitalRailWidth(mode, tier) {
  const widths = mode === 'schem' ? [2.8, 2.2, 1.5, 1] : [1.35, 1.05, 0.75, 0.55];
  return widths[railRank[tier]] ?? 0.55;
}
const broadInterchanges = new Set('东京 新宿 涩谷 池袋 品川 上野 北千住 横滨 大宫'.split(' '));
const broadSecondaryStations = new Set('大手町 神田 新桥 饭田桥 日暮里 西日暮里'.split(' '));
export function capitalBroadHub(station) {
  const name = String(station.name || station.n || '').replace(/[站駅]$/u,'');
  return !broadSecondaryStations.has(name) && (broadInterchanges.has(name) || capitalStationLineCount(station) >= 8 || capitalOverviewGateway(station) || excursionGateway(station));
}
export function capitalStationLabelVisible(station, mode, scale) {
  if (mode !== 'schem' && scale < 2.9) return capitalBroadHub(station);
  if (scale < 0.28) return capitalOverviewGateway(station) || capitalStationLineCount(station) >= 8;
  if (capitalOverviewGateway(station) || excursionGateway(station) || station.municipalGateway && scale >= 1.6) return true;
  const band = capitalZoomBand(scale), count = capitalStationLineCount(station);
  return count >= ({ 1: 8, 2: 5, 3: 3, 4: 2, 5: 1 }[band] || 1);
}
export function capitalStationAnchorVisible(station, mode, scale, railways) {
  if (scale < 0.28) return capitalOverviewGateway(station) || capitalStationLineCount(station) >= 8;
  if (capitalOverviewGateway(station) || excursionGateway(station) || station.municipalGateway && scale >= 1.6) return true;
  const band = capitalZoomBand(scale), count = capitalStationLineCount(station, railways);
  const minimum = ({ 1: 5, 2: 3, 3: 2, 4: 1 }[band] || 1);
  return count >= minimum;
}
export function capitalStationAnchors(stations, bounds, mode, scale, railways) {
  const [left, top, right, bottom] = bounds, points = [];
  for (const station of stations) {
    if (station.x < left || station.x > right || station.y < top || station.y > bottom) continue;
    if (capitalStationAnchorVisible(station, mode, scale, railways)) points.push(station);
  }
  return points;
}

// LJ-R23-M2: a building is admitted by its own significance or its strongest tenant.
export function isCapitalCompassLandmark(row) {
  if (row?.kind !== 'facility' || (row.anchorRole || row.mapPriority) !== 'landmark') return false;
  return compassLandmarks.has(formalPlaceType(row));
}
export function formalPlaceType(row) {
  const fields = [row.typeId,row.typePathIds?.at(-1),row.materialTypeId,row.classificationId,row.categoryCode];
  for (const field of fields) {
    const id = resolveCanonicalTypeId(field);
    if (id) return id;
  }
  return '';
}
// Parent relationships define a whole family. "below" omits the folder itself.
function mapTypes({family = [], below = [], exact = []}) {
  const result = new Set([...family, ...exact]), roots = new Set([...family, ...below]);
  for (const row of [...IN_PLACE_TAXONOMY_V3, ...EX_PLACE_TAXONOMY_V3]) {
    if (canonicalPlaceTypePath(row.id).some(id => id !== row.id && roots.has(id))) result.add(row.id);
  }
  return result;
}
const compassLandmarks = new Set(['IN_C000360', 'EX_C000080', 'EX_C000119']);
const outdoorStage = mapTypes({family:['EX_C000063', 'EX_C000085', 'EX_C000121', 'EX_C000140', 'EX_C000010', 'EX_C000024']});
const culturalStage = mapTypes({family:['IN_C000321', 'IN_C000327', 'IN_C000333',
  'IN_C000275', 'IN_C000288', 'IN_C000293', 'IN_C000244']});
const publicVenue = new Set(['IN_C000305', 'IN_C000304', 'IN_C000307', 'IN_C000306', 'IN_C000604', 'IN_C000360', 'IN_C000361']);
const localAmenity = mapTypes({family:['EX_C000097'], exact:['IN_C000299', 'IN_C000330', 'IN_C000325']});
const smallCulturalVenue = new Set(['IN_C000292', 'IN_C000291', 'IN_C000280', 'IN_C000249', 'IN_C000246', 'IN_C000251']);
const nearSummaryType = mapTypes({below:['IN_C000607', 'IN_C000586', 'IN_C000632', 'EX_C000049']});
// LJ-R47-CURATED: broad selections and spatial shards apply the same published classification.
const routineTypes = mapTypes({below:['IN_C000459','IN_C000396'], exact:['IN_C000121','IN_C000128','IN_C000122','IN_C000194','IN_C000198']});
export function isNonCuratedSummaryType(type) {
  const id = spatialCategoryId(type);
  return nearSummaryType.has(id) || routineTypes.has(id);
}
const shopType = mapTypes({below:['IN_C000001','IN_C000079','IN_C000119','IN_C000164','IN_C000217','IN_C000683'],exact:['IN_C000299']});
const mallType = mapTypes({below:['IN_C000654']});
const officeType = mapTypes({below:['IN_C000598'],exact:['IN_C000660']});
officeType.delete('IN_C000604');
const civicHallType = 'IN_C000482';
const lodging = mapTypes({family:['IN_C000571','IN_C000633']});
const dailyTypes = mapTypes({family:['IN_C000433','IN_C000571']});
const regionalTypes = mapTypes({below:['IN_C000538'],exact:['IN_C000398']});
const routineClinics = mapTypes({below:['IN_C000397']});
routineClinics.delete('IN_C000398');
const detailTypes = new Set(['IN_C000461','IN_C000468','IN_C000373','IN_C000372','IN_C000357','IN_C000362',
  'IN_C000491','IN_C000493','IN_C000308','IN_C000611','IN_C000141']);
const booksAndMusic = mapTypes({below:['IN_C000179']});
const buildingRole = row => row.kind === 'facility' || (row.anchorRole || row.mapPriority) === 'facility';
function publicStage(row,type) {
  if (localAmenity.has(type) || smallCulturalVenue.has(type)) return false;
  if (row.kind === 'poi' && (outdoorStage.has(type) ||
      ['IN_C000307','IN_C000306'].includes(type) && (row.anchorRole || row.mapPriority) !== 'landmark')) return false;
  if (outdoorStage.has(type) || culturalStage.has(type) || publicVenue.has(type)) return true;
  return (row.anchorRole || row.mapPriority) === 'landmark' && type === 'EX_C000119';
}
export const capitalPrincipalStage = row => publicStage(row,formalPlaceType(row)) && (row.anchorRole || row.mapPriority) === 'landmark';
// Preserve the published street ranking while ignoring the spelling of category IDs.
const specialtyShops = mapTypes({family:['IN_C000164','IN_C000217']});
const diningShops = mapTypes({family:['IN_C000001','IN_C000079'],exact:['IN_C000256','IN_C000273','IN_C000299','IN_C000526','IN_C000568',
  'IN_C000648','IN_C000668','IN_C000729','IN_C000820','IN_C000861']});
const retailShops = mapTypes({family:['IN_C000119','IN_C000288','IN_C000818'],
  exact:['IN_C000384','IN_C000423','IN_C000489','IN_C000647','IN_C000655','IN_C000658','IN_C000718','IN_C000776','IN_C000827','IN_C000877']});
const culturalShops = mapTypes({family:['IN_C000274','IN_C000243']});
function streetShopScore(row) {
  const a = resolveCanonicalTypeId(row.materialTypeId), b = resolveCanonicalTypeId(row.classificationId);
  const type = [row.displayType,row.type,row.subtype,row.categoryCode].filter(Boolean).join(' ');
  if (specialtyShops.has(a) || specialtyShops.has(b) || /独立商店|专业商店|书店|書店|文具|乐器|珠宝/u.test(type)) return 35;
  if (diningShops.has(a) || diningShops.has(b) || /dining|drinking|restaurant|cafe|bar\b|餐|咖啡|酒吧|居酒屋|面包|甜点|小吃|喫茶/iu.test(type) ||
      !a && !b && /^(食|酒|咖)$/u.test(type)) return 32;
  if (retailShops.has(a) || retailShops.has(b) || /retail|shop|store|零售|商店|服饰|服装|精品|文具|乐器|珠宝|食品|花店|纪念品|玩具/iu.test(type)) return 30;
  if (culturalShops.has(a) || culturalShops.has(b) || /文娱|娱乐|画廊|剧场|劇場|影院/iu.test(type)) return 25;
  return 0;
}
// LJ-R25-FACILITY-TENANTS: keep destination buildings and ordinary office blocks distinct.
function largeShoppingFacility(row,type) {
  return row?.kind === 'facility' && mallType.has(type) && Number(row.childCount) >= 50;
}
export function capitalBuildingKind(row) {
  if (row?.kind!=='facility') return '';
  const type = formalPlaceType(row);
  if (outdoorStage.has(type)) return 'open';
  if (publicStage(row,type) || type === civicHallType || largeShoppingFacility(row,type)) return 'venue';
  if (officeType.has(type)) return 'ordinary';
  if (mallType.has(type) || lodging.has(type)) return 'venue';
  return '';
}
export function capitalTenantTier(row, written=false, favorite=false) {
  return written ? 0 : favorite ? 1 : capitalShopTier(row)>=2 ? 2 : 3;
}
export function capitalStreetSelection(row) {
  return ['IN_C000180', 'IN_C000246'].includes(formalPlaceType(row));
}
export function isGenericCommercialOrOfficeBuilding(row,type = formalPlaceType(row)) {
  return officeType.has(type) && !largeShoppingFacility(row,type);
}
function routineCare(row) {
  return routineClinics.has(formalPlaceType(row));
}
export function capitalShopTier(row, written = false, star = false) {
  const intro = Boolean(row.shortIntro || row.summary || row.hasSummary || row.placeMetadata?.shortIntro);
  return written ? 4 : star && intro ? 3 : star || intro ? 2 : 1;
}
export const capitalAuthoredAreaVisible = (_row,scale) => scale >= 0.45;
export const capitalBroadAreaMode = (_row,mode,scale) => mode !== 'schem' && scale >= 0.45;
// The catalogue and the canvas use identical world cells and ordering for ordinary street places.
export function capitalOrdinaryWorldPitch(scale) {
  const pixels = scale < 9.5 ? 225 : scale < 18 ? 190 : scale < 35 ? 160 : scale < 72 ? 120 : scale < 155 ? 26 : 7;
  return 2 ** Math.round(Math.log2(pixels / scale));
}
export function compareCapitalStreetPoints(a,b) {
  return b.tier-a.tier || b.rank-a.rank || String(a.id).localeCompare(String(b.id));
}
export function capitalOrdinaryVisible(row,scale) {
  const type = formalPlaceType(row);
  const daily = shopType.has(type) || dailyTypes.has(type);
  return scale >= (nearSummaryType.has(type) || isGenericCommercialOrOfficeBuilding(row) || daily && capitalShopTier(row) < 2 ? 35 : 5.2);
}

// LJ-R26-MAP-CANDIDATES: rank named, geolocated records by their actual content and registered place type.
export function capitalCandidateProfile(row,{scale,written=false,favorite=false,personalFavorite=false} = {}) {
  if (!row || !(scale >= 0.45) || row.kind === 'station' || row.mapRole === 'station' || !capitalMapBaseName(row)) return null;
  const type = formalPlaceType(row), role = row.anchorRole || row.mapPriority;
  const area = row.livingAreaRole || (role === 'largeArea' ? 'large' : role === 'smallArea' ? 'small' : '');
  const childCount = Math.max(0,Number(row.childCount) || 0);
  const hasBody = written || row.capitalWritten, hasStar = favorite || personalFavorite || row.capitalFavorite || row.capitalPersonalFavorite;
  const hasIntro = Boolean(row.shortIntro || row.summary || row.hasSummary || row.placeMetadata?.shortIntro);
  const venue = publicStage(row,type);
  const office = isGenericCommercialOrOfficeBuilding(row,type) && !venue, mall = mallType.has(type);
  const container = buildingRole(row);
  const shoppingCentre = mall && container && !office;
  const smallCommercial = container && (mall || office) && childCount < 50;
  if (scale < 9.5 && smallCommercial && !hasBody && !hasStar && !venue) return null;
  const shop = !area && shopType.has(type);
  const regional = regionalTypes.has(type);
  const importantParent = container && !office && (!mall || childCount >= 50) &&
    (row.capitalFavoriteContainer || row.capitalNotableMemberCount > 0);
  // LJ-R28-LOCAL-BUILDINGS: a landmark role or independent content distinguishes a destination from a small building.
  const localBuilding = container && childCount < 50 && (row.categoryCode === '建' || type === 'EX_C000080');
  if (scale < 2.9 && localBuilding && role !== 'landmark' && !hasBody && !hasStar && !importantParent) return null;
  // LJ-R47-LANDMARK-RANK: registered landmarks lead within their own manuscript or favorite tier.
  const landmarkBonus = role === 'landmark' ? 20 : 0;
  const rank = hasBody ? 600 + landmarkBonus : hasStar ? 500 + landmarkBonus : importantParent ? 400 : venue ? 300 : 0;
  if (rank) return {layer:shop ? 3 : 2,rank,childCount};
  if (area) return area === 'large' && scale >= 0.85 || scale >= 5.2 ? {layer:2,rank:15,childCount} : null;
  if (container && !office && !shop && !regional && childCount >= 50) return {layer:2,rank:250,childCount};
  if (regional) return {layer:scale >= 2.9 ? 2 : 4,rank:200,childCount};
  if (hasIntro && !office && !isNonCuratedSummaryType(type)) return {layer:3,rank:100,childCount};
  if (type === civicHallType) return {layer:4,rank:45,childCount,emptyDetail:true};
  const outdoorCourse = row.subtype==='golf_course' || row.typePathIds?.some(legacyGolfCourse);
  const portTown = type === 'EX_C000048';
  if (scale < 5.2 && (['IN_C000312','IN_C000313'].includes(type) || outdoorCourse || portTown && childCount>1))
    return {layer:3,rank:60,childCount,detailReserve:true};
  if (portTown || detailTypes.has(type))
    return {layer:4,rank:150,childCount};
  if (scale >= 9.5 && container && !office &&
      (shoppingCentre && childCount >= 5 || booksAndMusic.has(type) || row.materialTypeId === legacyFoodHall))
    return {layer:3,rank:75,childCount};
  if (scale >= 35 && !container && capitalStreetSelection(row)) return {layer:3,rank:70,childCount};
  if (capitalOrdinaryVisible(row,scale)) return {layer:4,rank:0,childCount};
  return null;
}
export function capitalModeAllows(row,mode,scale,written,favorite) {
  if (mode === 'schem') return scale >= 0.28 && isCapitalCompassLandmark(row);
  if (scale < 0.45) return scale >= 0.28 && isCapitalCompassLandmark(row);
  const candidate = capitalCandidateProfile(row,{scale,written,favorite});
  return Boolean(candidate && candidate.layer <= ({map:2,detail:3,ultra:4})[mode]);
}
export function capitalAnchorVisible(row, mode, scale) {
  return capitalModeAllows(row,mode,scale,false,false);
}
function capitalNormalAtBand(row, mode, band) {
  const definition = CAPITAL_ZOOM_BANDS[band - 1];
  const scale = definition.max === CAPITAL_MAX_SCALE ? CAPITAL_MAX_SCALE : definition.max - 1e-7;
  const kind = row?.anchorRole || row?.mapPriority;
  if (kind) {
    return capitalAnchorVisible(row, mode, scale);
  }
  const role = mapPointRole(row);
  if (role === 'station') return capitalStationAnchorVisible(row, mode, scale);
  if (role === 'ordinary') return mode === 'ultra' && band >= 5;
  if (role === 'featured') return mode !== 'schem' && mapLevelPolicy(mode, scale).featured;
  return true;
}

// Favorites and written places retain their own role and mode, but enter two bands early.
// Testing each band's normal rule avoids weakening station interchange thresholds.
export function capitalEmphasizedVisible(row, mode, scale, { label = false } = {}) {
  const current = capitalZoomBand(scale);
  for (let entry = 1; entry <= CAPITAL_ZOOM_BANDS.length; entry++) {
    const definition = CAPITAL_ZOOM_BANDS[entry - 1];
    const sample = definition.max === CAPITAL_MAX_SCALE ? CAPITAL_MAX_SCALE : definition.max - 1e-7;
    const normal = label && mapPointRole(row) === 'station' && !row?.mapPriority
      ? capitalStationLabelVisible(row, mode, sample) : capitalNormalAtBand(row, mode, entry);
    if (normal) return current >= Math.max(1, entry - 2);
  }
  return false;
}

export function capitalPointPriority(row, mode, scale) {
  const band = capitalZoomBand(scale);
  if (routineCare(row)) return 0;
  if (mapPointRole(row) === 'station') return 90 + capitalStationLineCount(row);
  if (row.mapPriority === 'largeArea') return mode === 'map' && band <= 3 ? 85 : 25;
  if (row.mapPriority === 'smallArea') return mode === 'map' || band === 4 ? 75 : 45;
  const type = formalPlaceType(row);
  if (publicStage(row,type)) return 80;
  if (isGenericCommercialOrOfficeBuilding(row)) return 12;
  if (capitalShopTier(row) >= 2) return 45;
  if (buildingRole(row) && mallType.has(type)) return row.childCount >= 50 ? 64 : row.childCount >= 5 ? 41 : 12;
  return streetShopScore(row) || (row.mapPriority === 'facility' ? 12 : 15);
}
export function capitalClusterThreshold(scale) {
  const band = capitalZoomBand(scale);
  return band === 6 ? 10 : band === 7 ? 4 : band >= 8 ? 2 : Infinity;
}

// Most living-area names end in a generic locality suffix. Map labels drop it unless the short form would be a
// single character, name a station or an anchored place, or repeat the name of an overlapping area.
export const CAPITAL_AREA_SUFFIX = /(?:周边|一带|附近|生活圈|地域|地区)$/;
export function capitalAreaLabels(anchors = [], stations = []) {
  const isArea = row => row.mapPriority === 'largeArea' || row.mapPriority === 'smallArea';
  const areas = anchors.filter(row => isArea(row) && row.livingAreaBounds && row.name);
  const reserved = new Set([...stations, ...anchors.filter(row => !isArea(row))].map(row => row.name));
  const claimed = new Map(), labels = {};
  const overlaps = (a, b) => !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]);
  const claim = (name, bounds) => { if (claimed.has(name)) claimed.get(name).push(bounds); else claimed.set(name, [bounds]); };
  for (const row of areas) claim(row.name, row.livingAreaBounds);
  for (const kind of ['largeArea', 'smallArea']) for (const row of areas) {
    if (row.mapPriority !== kind || !CAPITAL_AREA_SUFFIX.test(row.name)) continue;
    const short = row.name.replace(CAPITAL_AREA_SUFFIX, ''), bounds = row.livingAreaBounds;
    if (short.length < 2 || /[站駅]$/.test(short) || reserved.has(short) || claimed.get(short)?.some(other => overlaps(other, bounds))) continue;
    labels[row.id] = short; claim(short, bounds);
  }
  return labels;
}

export function presentationForRegion(data, code, included = []) {
  const codes = new Set(included.length ? included : [String(code)]);
  const inRegion = entity => code === '00' || codes.has(entity.regionCode);
  const regions = (data.regions || []).filter(inRegion), anchorIds = new Set(regions.map(row => row.displayAnchorPlaceId).filter(Boolean));
  return { ...data, regions, featured: (data.featured || []).filter(inRegion), anchorPlaces: (data.anchorPlaces || []).filter(row => anchorIds.has(row.id)) };
}
