import { canonicalPlaceTypePath } from './place-taxonomy-v3.js';

// LJ-MAP-DEDUP-V13: display representatives + close-range heterograph & cross-category food/drink deduplication.
const KATA_RE = /[\u30A1-\u30F6]/gu;
const toHira = s => s.replace(KATA_RE, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60));
const CHAR_FOLD = {
  '藪':'薮','蕎':'荞','麥':'麦','麺':'面','麵':'面','亀':'龟','焼':'烧','舗':'铺','桜':'樱','沢':'泽','辺':'边',
  '広':'广','渋':'涩','駅':'站','鉄':'铁','館':'馆','舘':'馆','処':'处','菓':'果','場':'场','嶋':'岛','島':'岛',
  '橋':'桥','龍':'龙','竜':'龙','鳥':'鸟','鶏':'鸡','魚':'鱼','鮮':'鲜','鰻':'鳗','関':'关','楽':'乐','栄':'荣',
  '華':'华','萬':'万','実':'实','豊':'丰','浜':'滨','渓':'溪','慶':'庆','𠮷':'吉','ヶ':'ケ','ッ':'つ','っ':'つ',
  'ゃ':'や','ゅ':'ゆ','ょ':'よ',
};
const ANNEX_RE = /(?:別館|别馆|別亭|别亭|新館|新馆|本館|本馆|東館|东馆|西館|西馆|南館|南馆|北館|北馆|アネックス|annex|[23二三]号[店館馆]|第[23二三])/iu;
const STRIP_PRE = /^(?:レストラン|カフェ|きつさ|ちゆうかそば|ちゆうかりようり|てうちうどん|てうちそば|らーめん|つけめん|うどん|そば|すし|ようしよく|とんかつ|やきとり|やきにく|いざかや|元祖|本家|喫茶店|喫茶|甘味処|大衆酒場|洋食|中華そば|中国料理|中華料理|中华料理|和菓子|和果子|御菓子司|餐厅|咖啡馆|食堂|居酒屋|酒场|拉面|荞麦面|乌冬面)/u;
const STRIP_SUF = /(?:本店|総本店|总本店|本舗|本铺|食堂|菓子店|果子店)$/u;

const normalize = value => String(value || '').normalize('NFKC').toLocaleLowerCase().replace(/\s+/gu, '');

export function heterographCoreKey(value) {
  let s = String(value || '').replace(/[（(][^）)()]*[）)]\s*$/u, '').normalize('NFKC').toLocaleLowerCase();
  s = s.replace(/珈琲|咖啡/gu, 'コーヒー').replace(/蕎麦|荞麦面|荞麦/gu, 'そば').replace(/饂飩|乌冬面|乌冬/gu, 'うどん');
  s = toHira(s);
  s = [...s].map(ch => CHAR_FOLD[ch] || ch).join('');
  s = s.replace(/[\s・･·\-ー〜~'’"`「」『』【】()（）\[\]／/&＆+＋,，.。!！?？:：;；]/gu, '');
  let prev = '';
  while (s !== prev && s.length > 2) {
    prev = s;
    const np = s.replace(STRIP_PRE, '');
    if (np.length >= 2) s = np;
    const ns = s.replace(STRIP_SUF, '');
    if (ns.length >= 2) s = ns;
  }
  return s;
}

const subtypeAliases = {
  convenience_store: 'convenience', bank_or_credit_union: 'bank', police_station: 'police',
  doctors_office: 'doctors', fast_food_restaurant: 'fast_food', japanese_restaurant: 'restaurant',
  buddhist_place_of_worship: 'place_of_worship', train_station: 'rail_station', light_rail_and_subway_station: 'rail_station',
};
const broadTypes = new Set(['地点', '未分类地点', '地理地点', '建筑']);
const subtype = entity => entity.type === '车站' || entity.kind === 'station' ? 'rail_station' : entity.subtype && entity.subtype !== 'unknown' ? subtypeAliases[entity.subtype] || entity.subtype : '';

function isFoodOrDrink(e) {
  const root = canonicalPlaceTypePath(e?.classificationId || e?.materialTypeId)[0];
  return root === 'IN_C000001' || root === 'IN_C000079' || ['食', '面', '咖', '甜', '酒'].includes(e?.categoryCode);
}

function compatible(a, b) {
  if (isFoodOrDrink(a) && isFoodOrDrink(b)) return true;
  const left = subtype(a), right = subtype(b);
  if (left && right) return left === right;
  const ca = canonicalPlaceTypePath(a.classificationId)[0] || a.classificationId;
  const cb = canonicalPlaceTypePath(b.classificationId)[0] || b.classificationId;
  if (ca && cb) return ca === cb;
  return Boolean(a.type && a.type === b.type && !broadTypes.has(a.type));
}

function distance(a, b) {
  const left = a.coordinates, right = b.coordinates;
  if (![left?.longitude, left?.latitude, right?.longitude, right?.latitude].every(Number.isFinite)) return Infinity;
  return 111320 * Math.hypot((left.longitude - right.longitude) * Math.cos((left.latitude + right.latitude) * Math.PI / 360), left.latitude - right.latitude);
}

// LJ-042: nearby records with evidence of separate premises keep their own marker.
function premises(row) {
  const address = [row.address, row.originalName, row.name].map(value => String(value || '').normalize('NFKC')).join(' ');
  const floor = /(?:^|[^\d-])((?:地下|B)?\d+)\s*(?:F(?![A-Za-z])|階|层|樓|楼)/iu.exec(address)?.[1];
  const room = /(?:^|[^\d-])([a-z]?\d+[a-z]?)\s*(?:号室|號室|号房|號房|室|号铺|號鋪)/iu.exec(address)?.[1];
  return [
    normalize(row.floor ?? row.level ?? row.floorNumber ?? floor).replace(/(?:f|階|层|樓|楼)$/iu, '').replace(/^地下/u, 'b'),
    normalize(row.unit ?? row.room ?? row.suite ?? room),
    normalize(row.branchId ?? row.storeId ?? row.source?.branchId),
  ];
}

export function sameMapPoint(a, b) {
  if (!a || !b) return false;
  if (a.id && a.id === b.id || (a.legacyPlaceId || b.legacyPlaceId) && (a.legacyPlaceId || a.id) === (b.legacyPlaceId || b.id)) return true;
  if (a.livingAreaRole || b.livingAreaRole || a.kind === 'station' || b.kind === 'station') return false;
  if (a.chainBrand && b.chainBrand && normalize(a.name) !== normalize(b.name)) return false;
  const leftPremises = premises(a), rightPremises = premises(b);
  if (leftPremises.some((value, index) => value && rightPremises[index] && value !== rightPremises[index])) return false;
  const rawA = a.originalName || a.name || '', rawB = b.originalName || b.name || '';
  if ((ANNEX_RE.exec(rawA)?.[0] || '') !== (ANNEX_RE.exec(rawB)?.[0] || '')) return false;
  if (!compatible(a, b)) return false;
  const meters = distance(a, b);
  if (meters > 65) return false;
  const exactA = normalize(rawA), exactB = normalize(rawB);
  if (exactA && exactA === exactB) {
    if (meters <= 15) return true;
    const addr = normalize(a.address);
    if (meters <= 45 && /\d/.test(addr) && addr === normalize(b.address)) return true;
  }
  const keysA = [...new Set([heterographCoreKey(a.name), heterographCoreKey(a.originalName)].filter(k => k && k.length >= 2))];
  const keysB = new Set([heterographCoreKey(b.name), heterographCoreKey(b.originalName)].filter(k => k && k.length >= 2));
  return Boolean(meters <= 60 && keysA.some(k => keysB.has(k)));
}

export function deduplicateMapPoints(points, nameCache) {
  const kept = [], identities = new Set(), cores = new Map();
  for (const point of points || []) {
    if (!point) continue;
    let cached = nameCache?.get(point);
    if (!cached || cached.name !== point.name || cached.originalName !== point.originalName) {
      const keys = [...new Set([heterographCoreKey(point.name), heterographCoreKey(point.originalName), normalize(point.name)].filter(Boolean))];
      cached = {name:point.name, originalName:point.originalName, keys};
      nameCache?.set(point,cached);
    }
    const pKeys = cached.keys;
    if (identities.has(point.id) || (point.legacyPlaceId && identities.has(point.legacyPlaceId)) || pKeys.some(k => (cores.get(k) || []).some(other => sameMapPoint(point, other)))) continue;
    kept.push(point);
    if (point.id) identities.add(point.id);
    if (point.legacyPlaceId) identities.add(point.legacyPlaceId);
    for (const k of pKeys) {
      if (!cores.has(k)) cores.set(k, []);
      cores.get(k).push(point);
    }
  }
  return kept;
}
