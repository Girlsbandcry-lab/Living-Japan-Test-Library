// LJ-R55-TIME-SOFT-WEIGHTS: per-subcategory buffered operating-window soft pool ranking (including commercial streets).
// Every category has an approximate lively window [openMin, closeMin] with front/back buffer redundancy (preBuffer/postBuffer) or 24h profile.
// Never overrides configured category max quotas (0 always means never appear) and never fabricates per-store hours.
// Keeps protected src/peer-place-selection.js 100% untouched by composing selectContextualPeerPlaces on top of its public helpers.
import { DEFAULT_PEER_PLACE_QUOTA, introducedPlaceIds, normalizePeerPlaceQuotas, peerPlaceCategoryId } from './peer-place-selection.js';
import { canonicalPlaceTypeNode, resolveCanonicalTypeId } from './place-taxonomy-v3.js';
import {pointSpatialType,pointTypeIndex} from './metro-point-categories.js';
import { effectivePeerQuota, isAdultPeerCategory, isPeerQuotaLocked, peerQuotaOwner, peerSceneSampling } from './peer-quota-profiles.js';
import { placeIntroduction } from './place-metadata.js';
import { chainPlaceIdentity } from './chain-place-names.js';
import { isFavoritePlace, normalizeFavoritePlaceIds } from './place-favorites.js';
import { isHiddenPlace, normalizeHiddenPlaceIds } from './place-hidden.js';
import { boardContainerLevel, isPausedBoardRegion } from './board-region-containers.js';

const hm = (h, m = 0) => h * 60 + m;

// 12 realistic Japanese urban operating / lively schedules, each with front & back buffer redundancy (minutes).
export const TIME_SCHEDULES = {
  always_24h: { key: 'always_24h', mode: '24h' },
  gentle_neighborhood: { key: 'gentle_neighborhood', mode: 'gentle', openMin: hm(7, 0), closeMin: hm(22, 30), preBuffer: 120, postBuffer: 120 },
  morning_market: { key: 'morning_market', mode: 'window', openMin: hm(5, 30), closeMin: hm(14, 30), preBuffer: 60, postBuffer: 90 },
  early_cafe_bakery: { key: 'early_cafe_bakery', mode: 'window', openMin: hm(6, 30), closeMin: hm(19, 30), preBuffer: 60, postBuffer: 90 },
  civic_early_close: { key: 'civic_early_close', mode: 'window', openMin: hm(8, 30), closeMin: hm(17, 30), preBuffer: 60, postBuffer: 75 },
  shrine_park_daylight: { key: 'shrine_park_daylight', mode: 'window', openMin: hm(6, 30), closeMin: hm(18, 30), preBuffer: 90, postBuffer: 105 },
  office_clinic_workday: { key: 'office_clinic_workday', mode: 'window', openMin: hm(8, 30), closeMin: hm(19, 0), preBuffer: 75, postBuffer: 105 },
  local_shotengai_fresh: { key: 'local_shotengai_fresh', mode: 'window', openMin: hm(9, 0), closeMin: hm(19, 30), preBuffer: 75, postBuffer: 90 },
  boutique_specialty_day: { key: 'boutique_specialty_day', mode: 'window', openMin: hm(10, 30), closeMin: hm(20, 0), preBuffer: 60, postBuffer: 90 },
  arcade_mall_commercial: { key: 'arcade_mall_commercial', mode: 'window', openMin: hm(10, 0), closeMin: hm(21, 0), preBuffer: 75, postBuffer: 90 },
  dining_super_evening: { key: 'dining_super_evening', mode: 'window', openMin: hm(10, 30), closeMin: hm(22, 30), preBuffer: 60, postBuffer: 90 },
  hankagai_late_dining: { key: 'hankagai_late_dining', mode: 'window', openMin: hm(11, 0), closeMin: hm(1, 30), preBuffer: 60, postBuffer: 90 },
  izakaya_evening_night: { key: 'izakaya_evening_night', mode: 'window', openMin: hm(17, 0), closeMin: hm(1, 0), preBuffer: 90, postBuffer: 90, peakNightBoost: true },
  deep_nightlife: { key: 'deep_nightlife', mode: 'window', openMin: hm(18, 0), closeMin: hm(4, 30), preBuffer: 90, postBuffer: 90, peakNightBoost: true },
};

const LEAF_SCHEDULE = {
  // 24h convenience / dining / lodging / public infra / open spaces
  'konbini': 'always_24h', 'unmanned-shop': 'always_24h', 'discount-donki': 'always_24h',
  'gyudon': 'always_24h', 'famiresu': 'always_24h', 'manga-netcafe': 'always_24h',
  '24h-gym': 'always_24h', 'coin-laundry': 'always_24h', 'kobetsu-video': 'always_24h',
  'urban-love-hotel': 'always_24h', 'roadside-love-hotel': 'always_24h',
  'koban': 'always_24h', 'police-station': 'always_24h', 'fire-station': 'always_24h',
  'general-hospital': 'always_24h', 'inpatient-ward': 'always_24h',
  'atm-corner': 'always_24h', 'parcel-locker': 'always_24h', 'vending-corner': 'always_24h',
  'coin-locker': 'always_24h', 'public-toilet': 'always_24h', 'accessible-restroom': 'always_24h',
  'smoking-area': 'always_24h', 'id-photo-booth': 'always_24h', 'disaster-shelter': 'always_24h',
  'taxi-stand': 'always_24h', 'bus-rotary-stop': 'always_24h', 'highway-bus-terminal': 'always_24h',
  'airport-terminal': 'always_24h', 'coin-parking': 'always_24h', 'multistory-parking': 'always_24h',
  'tower-parking': 'always_24h', 'gas-station': 'always_24h', 'highway-sa-pa': 'always_24h',
  'car-wash': 'always_24h', 'car-sharing': 'always_24h', 'mech-cycle-park': 'always_24h',
  'rack-cycle-park': 'always_24h', 'moto-parking': 'always_24h', 'share-cycle-dock': 'always_24h',
  'station-rotary-plaza': 'always_24h', 'pocket-rest-park': 'always_24h', 'bousai-event-lawn': 'always_24h',
  'summit-cape-deck': 'always_24h', 'container-logistics-pier': 'always_24h',
  'logistics-warehouse': 'always_24h', 'tv-broadcast-center': 'always_24h', 'utility-plant': 'always_24h',
  'street-inari': 'always_24h', 'jizo-koshinto': 'always_24h',

  // Morning markets & wholesale / fishing ports
  'asaichi-market-street': 'morning_market', 'wholesale-market': 'morning_market', 'fishing-port-town': 'morning_market',

  // Early morning bakeries, kissaten, stand-up soba, bento
  'bakery': 'early_cafe_bakery', 'chain-cafe': 'early_cafe_bakery', 'kissaten': 'early_cafe_bakery',
  'milk-stand': 'early_cafe_bakery', 'tachigui-soba': 'early_cafe_bakery', 'onigiri-bento': 'early_cafe_bakery',

  // Commercial streets (ex.commercial-street细类全覆盖)
  'local-shotengai': 'local_shotengai_fresh',
  'wholesale-book-street': 'local_shotengai_fresh',
  'ura-street': 'boutique_specialty_day',
  'electric-otaku-town': 'boutique_specialty_day',
  'covered-arcade': 'arcade_mall_commercial',
  'station-shotengai': 'arcade_mall_commercial',
  'pedestrian-avenue': 'arcade_mall_commercial',
  'chinatown-koreatown': 'dining_super_evening',
  'downtown-hankagai': 'hankagai_late_dining',

  // Civic offices, banks, post, schools, museums, zoos, early-closing heritage & daytime stalls
  'city-ward-hall': 'civic_early_close', 'station-branch-office': 'civic_early_close',
  'hello-work': 'civic_early_close', 'tax-legal-bureau': 'civic_early_close',
  'courthouse': 'civic_early_close', 'license-center': 'civic_early_close',
  'immigration-bureau': 'civic_early_close', 'embassy-consulate': 'civic_early_close',
  'post-office': 'civic_early_close', 'bank-branch': 'civic_early_close',
  'shinkin-ja': 'civic_early_close', 'securities-insurance': 'civic_early_close',
  'public-library': 'civic_early_close', 'braille-library': 'civic_early_close',
  'zoo': 'civic_early_close', 'botanical-garden': 'civic_early_close',
  'shamusho': 'civic_early_close', 'temple-office': 'civic_early_close',
  'funeral-saijo': 'civic_early_close', 'cemetery-reien': 'civic_early_close',
  'nokotsudo': 'civic_early_close', 'wedding-chapel': 'civic_early_close',
  'offtrack-betting': 'civic_early_close', 'racecourse': 'civic_early_close', 'boat-keirin': 'civic_early_close',
  'monzen-nakamise': 'civic_early_close', 'kurazukuri-merchant': 'civic_early_close',
  'tenshu-castle-park': 'civic_early_close', 'palace-villa-heritage': 'civic_early_close',
  'pick-orchard-ranch': 'civic_early_close',
  'lunch-bento-stall': 'civic_early_close', 'farmers-craft-tent': 'civic_early_close',
  'flea-antique-stall': 'civic_early_close', 'mobile-super-truck': 'civic_early_close',

  // Daylight parks, hikes, transport services
  'metro-forest-park': 'shrine_park_daylight', 'kaiyu-garden': 'shrine_park_daylight',
  'car-rental': 'office_clinic_workday', 'auto-repair-shaken': 'office_clinic_workday',
  'ferry-waterbus': 'shrine_park_daylight', 'ropeway-cablecar': 'shrine_park_daylight',
  'michinoeki': 'shrine_park_daylight', 'ski-snow-slope': 'shrine_park_daylight',

  // Specialty retail, bookstores with slightly longer hours, malls & arcades
  'large-bookstore': 'arcade_mall_commercial', 'local-bookstore': 'arcade_mall_commercial',
  'used-media': 'arcade_mall_commercial',
  '100yen-shop': 'arcade_mall_commercial', 'electronics-mass': 'arcade_mall_commercial',
  'home-center': 'arcade_mall_commercial', 'furniture-interior': 'arcade_mall_commercial',
  'warehouse-club': 'arcade_mall_commercial', 'imported-food': 'arcade_mall_commercial',
  'dagashiya': 'boutique_specialty_day', 'kinken-shop': 'boutique_specialty_day',
  'lottery-booth': 'boutique_specialty_day', 'omiyage-shop': 'arcade_mall_commercial',
  'general-specialty-shop': 'boutique_specialty_day',
  'takuhai-center': 'arcade_mall_commercial', 'consumer-finance': 'dining_super_evening',

  // Evening dining, supermarkets, drugstores, complex dining zones, massage, cinemas
  'supermarket': 'dining_super_evening', 'mini-super': 'dining_super_evening',
  'gyomu-super': 'dining_super_evening', 'premium-super': 'dining_super_evening',
  'drugstore': 'dining_super_evening', 'tobacco-stand': 'dining_super_evening',
  'dining-floor': 'dining_super_evening', 'under-viaduct-mall': 'dining_super_evening',
  'zakkyo-biru': 'dining_super_evening', 'observation-deck': 'dining_super_evening',
  'multiplex-cinema': 'dining_super_evening', 'mini-theater': 'dining_super_evening',
  'game-center': 'dining_super_evening', 'bowling': 'dining_super_evening',
  'music-studio': 'dining_super_evening', 'pachinko': 'dining_super_evening',
  'body-relax': 'dining_super_evening', 'thai-foot-spa': 'dining_super_evening',
  'skyscraper-subcenter': 'dining_super_evening', 'gakuseigai': 'dining_super_evening',

  // Late dining, ramen, yakiniku, karaoke, sento/sauna
  'ramen': 'hankagai_late_dining', 'tsukemen': 'hankagai_late_dining',
  'yakiniku': 'hankagai_late_dining', 'machi-chuka': 'hankagai_late_dining',
  'gachi-chuka': 'hankagai_late_dining', 'okonomiyaki': 'hankagai_late_dining',
  'spanish-tapas': 'hankagai_late_dining', 'mexican-diner': 'hankagai_late_dining',
  'karaoke-box': 'hankagai_late_dining', 'billiards-darts': 'hankagai_late_dining',
  'mahjong': 'hankagai_late_dining', 'sento': 'hankagai_late_dining',
  'super-sento': 'hankagai_late_dining', 'sauna': 'hankagai_late_dining',

  // Evening-to-night izakaya, livehouse, yokocho hall, hanamachi, nightview
  'indoor-yokocho': 'izakaya_evening_night', 'hanamachi-chaya': 'izakaya_evening_night',
  'chika-idol-stage': 'izakaya_evening_night', 'concept-bar': 'izakaya_evening_night',
  'livehouse': 'izakaya_evening_night', 'sunset-nightview-hill': 'izakaya_evening_night',

  // Deep nightlife bars, yatai, night clinics, industrial nightview
  'urgent-night-clinic': 'deep_nightlife', 'street-yatai': 'deep_nightlife',
  'yatai-mura': 'deep_nightlife', 'yakiimo-ramen-truck': 'deep_nightlife',
  'fortune-portrait': 'deep_nightlife', 'kebab-stand': 'deep_nightlife',
  'keihin-industrial': 'deep_nightlife',
};

const PREFIX_SCHEDULE = [
  ['in.living-work.hotel-lodging', 'always_24h'],
  ['in.transport.rail-station', 'always_24h'],
  ['in.transport.bicycle-parking', 'always_24h'],
  ['in.transport.road-auto', 'always_24h'],
  ['in.transport.station', 'always_24h'],
  ['ex.streets-bridges', 'always_24h'],
  ['ex.waterfront-coast', 'always_24h'],
  ['ex.parks-gardens.japanese-flower-garden', 'shrine_park_daylight'],
  ['ex.parks-gardens', 'always_24h'],

  ['ex.residential-district', 'gentle_neighborhood'],
  ['in.living-work.housing-interior', 'gentle_neighborhood'],
  ['ex.living-belt', 'gentle_neighborhood'],

  ['in.adult', 'deep_nightlife'],
  ['ex.nightlife-alley', 'deep_nightlife'],
  ['in.drinking.bar-nightclub', 'deep_nightlife'],
  ['in.drinking.snack-hostess', 'deep_nightlife'],
  ['in.drinking', 'izakaya_evening_night'],

  ['in.education.nursery-elementary', 'civic_early_close'],
  ['in.education.middle-high', 'civic_early_close'],
  ['in.culture-leisure.museum-gallery', 'civic_early_close'],
  ['in.public-welfare.gov-police-fire', 'civic_early_close'],
  ['in.public-welfare.post-bank', 'civic_early_close'],

  ['in.religion', 'shrine_park_daylight'],
  ['ex.historic-sando', 'shrine_park_daylight'],
  ['ex.mountains-rural', 'shrine_park_daylight'],

  ['in.medical-life.hospital-clinic', 'office_clinic_workday'],
  ['in.living-work.office-mice', 'office_clinic_workday'],
  ['in.living-work.plant-logistics', 'office_clinic_workday'],
  ['ex.center-work', 'office_clinic_workday'],

  ['in.retail.fresh-specialty', 'local_shotengai_fresh'],

  ['in.specialty', 'boutique_specialty_day'],
  ['in.dining.cafe-sweets', 'boutique_specialty_day'],
  ['in.subculture', 'boutique_specialty_day'],
  ['in.medical-life', 'boutique_specialty_day'],

  ['ex.commercial-street', 'arcade_mall_commercial'],
  ['in.complex-amenities', 'arcade_mall_commercial'],
  ['in.education', 'arcade_mall_commercial'],
  ['in.public-welfare', 'arcade_mall_commercial'],
  ['in.culture-leisure', 'arcade_mall_commercial'],
  ['in.entertainment', 'arcade_mall_commercial'],
  ['in.stalls-vendors', 'arcade_mall_commercial'],
  ['in.retail', 'arcade_mall_commercial'],
  ['in.transport', 'office_clinic_workday'],

  ['in.dining', 'dining_super_evening'],
];

const LEGACY_SCHEDULE = {
  便: 'always_24h', 宿: 'always_24h', 警: 'always_24h', 站: 'always_24h', 桥: 'always_24h', 水: 'always_24h', 园: 'always_24h',
  住: 'gentle_neighborhood', 带: 'gentle_neighborhood',
  风: 'deep_nightlife', 酒: 'izakaya_evening_night',
  歌: 'hankagai_late_dining', 汤: 'hankagai_late_dining', 面: 'hankagai_late_dining',
  食: 'dining_super_evening', 超: 'dining_super_evening', 游: 'dining_super_evening',
  街: 'arcade_mall_commercial', 商: 'arcade_mall_commercial', 剧: 'arcade_mall_commercial', 体: 'arcade_mall_commercial', 大: 'arcade_mall_commercial', 摊: 'arcade_mall_commercial',
  服: 'boutique_specialty_day', 书: 'arcade_mall_commercial', 店: 'boutique_specialty_day', 趣: 'boutique_specialty_day',
  旧: 'boutique_specialty_day', 漫: 'boutique_specialty_day', 咖: 'early_cafe_bakery', 甜: 'boutique_specialty_day',
  药: 'boutique_specialty_day', 美: 'boutique_specialty_day', 修: 'boutique_specialty_day',
  建: 'office_clinic_workday', 医: 'office_clinic_workday', 交: 'office_clinic_workday',
  馆: 'civic_early_close', 图: 'civic_early_close', 政: 'civic_early_close', 邮: 'civic_early_close', 校: 'civic_early_close',
  社: 'shrine_park_daylight', 寺: 'shrine_park_daylight', 宗: 'shrine_park_daylight', 山: 'shrine_park_daylight',
};

export function extractStoryMinutes(storyState) {
  if (!storyState || typeof storyState !== 'object') return null;
  if (Number.isFinite(storyState.clockEndpoint?.minutes)) return ((Math.floor(storyState.clockEndpoint.minutes) % 1440) + 1440) % 1440;
  if (Number.isInteger(storyState.clockEndpoint?.hour)) return ((storyState.clockEndpoint.hour * 60 + (storyState.clockEndpoint.minute ?? 0)) % 1440 + 1440) % 1440;
  if (Number.isFinite(storyState.time?.minutes)) return ((Math.floor(storyState.time.minutes) % 1440) + 1440) % 1440;
  if (Number.isFinite(storyState.minutes)) return ((Math.floor(storyState.minutes) % 1440) + 1440) % 1440;
  if (Number.isInteger(storyState.hour)) return ((storyState.hour * 60 + Number(storyState.minute || 0)) % 1440 + 1440) % 1440;
  return null;
}

// Quantize clock to 30-minute slots (0..47) so fixed peer lists stay stable within each half-hour while smoothly traversing buffers.
export function storyTimeSlot(storyState) {
  const min = extractStoryMinutes(storyState);
  return min === null ? null : Math.floor(min / 30);
}

export function storyTimeBand(storyState) {
  const min = extractStoryMinutes(storyState);
  if (min === null) return null;
  if (min >= hm(21, 30) || min < hm(5, 0)) return 'late_night';
  if (min < hm(7, 0)) return 'dawn';
  if (min < hm(17, 30)) return 'day';
  if (min < hm(20, 0)) return 'early_evening';
  return 'late_evening';
}

export const TIME_BAND_LABELS = {
  dawn: '清晨权重',
  day: '日间权重',
  early_evening: '傍晚权重',
  late_evening: '夜间权重',
  late_night: '深夜权重',
};

export function categoryScheduleKey(categoryId) {
  const raw = String(categoryId || '');
  if (!raw) return 'arcade_mall_commercial';
  if (LEGACY_SCHEDULE[raw]) return LEGACY_SCHEDULE[raw];
  const id = resolveCanonicalTypeId(raw) || raw;
  const assigned = canonicalPlaceTypeNode(id)?.schedule;
  if (assigned) return assigned;
  const leaf = id.split('.').at(-1);
  if (LEAF_SCHEDULE[leaf]) return LEAF_SCHEDULE[leaf];
  for (const [prefix, key] of PREFIX_SCHEDULE) {
    if (id === prefix || id.startsWith(prefix + '.')) return key;
  }
  return 'arcade_mall_commercial';
}

export function categoryTimeWindow(categoryId) {
  return TIME_SCHEDULES[categoryScheduleKey(categoryId)] || TIME_SCHEDULES.arcade_mall_commercial;
}

export function categoryOperatingProfile(categoryId) {
  const key = categoryScheduleKey(categoryId);
  if (key === 'always_24h') return 'always_24h';
  if (key === 'deep_nightlife' || key === 'izakaya_evening_night' || key === 'hankagai_late_dining') return 'night';
  if (key === 'morning_market' || key === 'early_cafe_bakery') return 'early_morning';
  if (key === 'civic_early_close') return 'early_close_daytime';
  if (key === 'boutique_specialty_day' || key === 'local_shotengai_fresh' || key === 'arcade_mall_commercial' ||
      key === 'office_clinic_workday' || key === 'shrine_park_daylight') return 'daytime';
  return 'regular';
}

function inCircularWindow(min, openMin, closeMin) {
  return openMin <= closeMin
    ? (min >= openMin && min <= closeMin)
    : (min >= openMin || min <= closeMin);
}

const BAND_REPRESENTATIVE_MINUTES = {
  dawn: hm(6, 0),
  day: hm(14, 0),
  early_evening: hm(18, 30),
  late_evening: hm(20, 45),
  late_night: hm(1, 30),
};

// Lower delta = higher priority (smaller poolRank) when competing for totalLimit.
// Accepts storyState, numeric minute (0..1439), 'slot:N', or legacy band name.
export function categoryTimeOfDayDelta(categoryId, timeInput) {
  let min = null;
  if (typeof timeInput === 'number' && Number.isFinite(timeInput)) {
    min = ((Math.floor(timeInput) % 1440) + 1440) % 1440;
  } else if (typeof timeInput === 'string') {
    if (timeInput.startsWith('slot:')) min = Number(timeInput.slice(5)) * 30;
    else if (Object.hasOwn(BAND_REPRESENTATIVE_MINUTES, timeInput)) min = BAND_REPRESENTATIVE_MINUTES[timeInput];
  } else if (timeInput && typeof timeInput === 'object') {
    const slot = storyTimeSlot(timeInput);
    if (slot !== null) min = slot * 30;
  }
  if (min === null || !Number.isFinite(min)) return 0;

  const sched = categoryTimeWindow(categoryId);
  if (sched.mode === '24h') {
    return (min >= hm(21, 30) || min < hm(7, 0)) ? -2 : 0;
  }
  if (sched.mode === 'gentle') {
    if (inCircularWindow(min, sched.openMin, sched.closeMin)) return -1;
    const before = (sched.openMin - min + 1440) % 1440;
    const after = (min - sched.closeMin + 1440) % 1440;
    return (before <= sched.preBuffer || after <= sched.postBuffer) ? 0 : 1;
  }

  const { openMin, closeMin, preBuffer = 60, postBuffer = 90, peakNightBoost = false } = sched;
  if (inCircularWindow(min, openMin, closeMin)) {
    return peakNightBoost && (min >= hm(19, 0) || min < hm(4, 30)) ? -3 : -2;
  }

  const beforeOpen = (openMin - min + 1440) % 1440;
  const afterClose = (min - closeMin + 1440) % 1440;
  const preRatio = beforeOpen <= preBuffer ? beforeOpen / Math.max(1, preBuffer) : Infinity;
  const postRatio = afterClose <= postBuffer ? afterClose / Math.max(1, postBuffer) : Infinity;
  const bufferRatio = Math.min(preRatio, postRatio);
  if (bufferRatio <= 0.5) return 0;   // Inner front/back redundancy shoulder: zero penalty
  if (bufferRatio <= 1.0) return 1;   // Outer front/back redundancy shoulder: gentle taper

  const outsideGap = Math.min(
    Math.max(0, beforeOpen - preBuffer),
    Math.max(0, afterClose - postBuffer),
  );
  return outsideGap <= 90 ? 4 : 6;
}

function drawSubset(rows, limit, random, weights) {
  if (rows.length <= limit) return rows;
  // Exponential races sample a fixed-size set without replacement. Existing rank tiers always win first.
  if (weights && rows.some(row=>weights.get(row.id) > 1)) {
    const tickets = rows.map(row=>({row,score:-Math.log1p(-random()) / weights.get(row.id)}));
    tickets.sort((a,b)=>a.score-b.score);
    const keep = new Set(tickets.slice(0,limit).map(ticket=>ticket.row.id));
    return rows.filter(row=>keep.has(row.id));
  }
  const shuffled = [...rows];
  for (let i = 0; i < limit; i++) {
    const at = i + Math.floor(random() * (shuffled.length - i));
    [shuffled[i], shuffled[at]] = [shuffled[at], shuffled[i]];
  }
  const selected = new Set(shuffled.slice(0, limit).map(row => row.id));
  return rows.filter(row => selected.has(row.id));
}

function matchCategoryTree(set, id) {
  if (!set?.size) return false;
  while (id) {
    if (set.has(id)) return true;
    const end = id.lastIndexOf('.');
    if (end < 0) break;
    id = id.slice(0, end);
  }
  return false;
}

export function selectContextualPeerPlaces(rows, {
  quotas,
  favoritePlaceIds,
  hiddenPlaceIds,
  settings,
  internalLimit,
  totalLimit = Infinity,
  introducedOnly = false,
  data = {},
  contentIds,
  usedByCategory,
  boostedCategories,
  secondaryBoostedCategories,
  ignoreCategoryQuotas = false,
  storyState,
  capacityOnly = false,
  cache = {},
  random = Math.random,
} = {}) {
  const amounts = normalizePeerPlaceQuotas(quotas);
  const favorites = new Set(normalizeFavoritePlaceIds(favoritePlaceIds));
  const hidden = new Set(normalizeHiddenPlaceIds(hiddenPlaceIds));
  const categories = new Map();
  const copies = new Map();
  const records = [], candidateIds = [], adultIds = [], unintroducedIds = [];
  const typeIndex = pointTypeIndex(data);
  const quotaOpts = storyState !== undefined ? {storyState,typeIndex} : {typeIndex};
  const quotaSettings = settings || {peerPlaceQuotas:quotas};
  if (introducedOnly) contentIds ??= introducedPlaceIds(data, settings);
  for (const row of rows) {
    if (boardContainerLevel(row.typeId) || isPausedBoardRegion(row,settings) || isHiddenPlace(row, hidden, data)) continue;
    const type = pointSpatialType(row,typeIndex);
    const category = type?.id || (data.isolatedBoardRuntime ? 'other' : peerPlaceCategoryId(row));
    if (isPeerQuotaLocked(category,typeIndex)) continue;
    if (settings && isAdultPeerCategory(category,typeIndex) && !effectivePeerQuota(settings, category, undefined, quotaOpts)) {
      adultIds.push(row.id);
      continue;
    }
    candidateIds.push(row.id);
    const summary = placeIntroduction(row, data).trim();
    const marked = isFavoritePlace(row, favorites, data);
    if (introducedOnly && !marked && !summary && !contentIds.has(row.id)) {
      unintroducedIds.push(row.id);
      continue;
    }
    const brand = chainPlaceIdentity(row, data)?.chainBrand;
    const copy = brand && summary ? JSON.stringify([brand, summary]) : null;
    if (copy) copies.set(copy, (copies.get(copy) || 0) + 1);
    records.push({ row, marked, summary, copy, category, type });
  }
  const boosted = boostedCategories instanceof Set
    ? boostedCategories
    : Array.isArray(boostedCategories)
      ? new Set(boostedCategories)
      : null;
  const secondaryBoosted = secondaryBoostedCategories instanceof Set
    ? secondaryBoostedCategories
    : Array.isArray(secondaryBoostedCategories)
      ? new Set(secondaryBoostedCategories)
      : null;
  const slot = !ignoreCategoryQuotas && settings?.placeExpansion?.timeOfDayWeighting !== false
    ? storyTimeSlot(storyState)
    : null;
  const slotToken = slot !== null ? `slot:${slot}` : null;
  const sampling = peerSceneSampling(settings,typeIndex,{internalLimit,ignoreCategoryQuotas,usedByCategory});
  const ranks = new Map(), poolRanks = new Map(), weights = new Map();
  for (const { row, marked, summary, copy, category, type } of records) {
    const baseRank = marked ? (summary ? 0 : 1) : !summary ? 4 : copy && copies.get(copy) > 1 ? 3 : 2;
    const id = peerQuotaOwner(quotaSettings,category,typeIndex);
    const matches = set => type ? type.pathIds.some(key=>set?.has(key)) : matchCategoryTree(set,category);
    const primaryBoost = matches(boosted);
    const secBoost = !primaryBoost && matches(secondaryBoosted);
    const scheduleId = type?.standardId || type?.pathIds.findLast(id=>canonicalPlaceTypeNode(id)) || category;
    let poolRank;
    if (slotToken || secondaryBoosted?.size) {
      // Strict non-overlapping hierarchy:
      // 0..1: ★ Favorites | 2..6: Explicit chat venue intents | 7..11: Night adult boost | 15..26: Buffered time-of-day curve
      poolRank = baseRank <= 1
        ? baseRank
        : primaryBoost
          ? 2 + baseRank
          : secBoost
            ? 5 + baseRank
            : 16 + baseRank + (slotToken ? categoryTimeOfDayDelta(scheduleId, slotToken) : 0);
    } else {
      poolRank = boosted?.size
        ? (primaryBoost ? (baseRank <= 2 ? baseRank : baseRank + 2) : (baseRank <= 1 ? baseRank + 3 : baseRank + 5))
        : baseRank;
    }
    weights.set(row.id, sampling?.weight(category) || 1);
    ranks.set(row.id, baseRank);
    poolRanks.set(row.id, poolRank);
    if (!categories.has(id)) categories.set(id, []);
    categories.get(id).push(row);
  }
  const groups = [...categories].map(([categoryId, candidates]) => ({
    categoryId,
    quota: ignoreCategoryQuotas
      ? (Number.isFinite(totalLimit) ? totalLimit : candidates.length)
      : Math.max(0, (settings
        ? effectivePeerQuota(settings, categoryId, internalLimit, quotaOpts)
        : amounts[categoryId] ?? DEFAULT_PEER_PLACE_QUOTA) - (usedByCategory?.get(categoryId) || 0)),
    candidateIds: candidates.map(row => row.id),
    favoriteIds: candidates.filter(row => ranks.get(row.id) < 2).map(row => row.id),
  }));
  const pools = new Map();
  for (const group of groups) for (const id of sampling?.poolPath(group.categoryId) || []) {
    if (!pools.has(id)) pools.set(id,{id,level:typeIndex.byId.get(id).level,groups:[]});
    pools.get(id).groups.push(group.categoryId);
  }
  // First share the middle folder, then the root, including places attached to a folder directly.
  const orderedPools = [...pools.values()].sort((a,b)=>b.level-a.level);
  for (const pool of orderedPools) pool.remaining = sampling.remaining(pool.id);
  function applyPools(selected,draw) {
    for (const pool of orderedPools) {
      const available = pool.groups.flatMap(id=>selected.get(id));
      if (available.length <= pool.remaining) continue;
      const admitted = new Set(draw(available,pool.remaining));
      for (const id of pool.groups) selected.set(id,selected.get(id).filter(row=>admitted.has(row)));
    }
    return [...selected.values()].flat();
  }
  const capacityRows = new Map(groups.map(g=>[g.categoryId,g.candidateIds.slice(0,g.quota)]));
  const capacity = applyPools(capacityRows,(ids,limit)=>ids.slice(0,limit)).length;
  if (capacityOnly) return capacity;
  const groupTuple = groups.map(group => [group.categoryId, group.quota,
    group.candidateIds.map(id => [id, ranks.get(id),poolRanks.get(id),weights.get(id)]).sort(([a], [b]) => a.localeCompare(b)),
    sampling?.poolPath(group.categoryId).map(id=>[id,sampling.remaining(id)]),
  ]).sort(([a], [b]) => a.localeCompare(b));
  const key = JSON.stringify([totalLimit,sampling?.scene,slotToken,groupTuple]);
  function rankedDraw(candidates, limit, rankMap = ranks) {
    const selected = [];
    const tiers = [...new Set(candidates.map(row => rankMap.get(row.id)))].sort((a, b) => a - b);
    for (const rank of tiers) {
      if (selected.length >= limit) break;
      selected.push(...drawSubset(candidates.filter(row => rankMap.get(row.id) === rank), limit - selected.length, random, sampling ? weights : null));
    }
    return selected;
  }
  let chosen = cache.key === key ? cache.chosen : cache.prediction?.key === key ? cache.prediction.chosen : null;
  if (!chosen) {
    const chosenByType = new Map(groups.map(group => [group.categoryId,rankedDraw(categories.get(group.categoryId), group.quota)]));
    const available = applyPools(chosenByType,(entries,limit)=>rankedDraw(entries,limit,poolRanks));
    const retained = new Set(rankedDraw(available, totalLimit, poolRanks).map(row => row.id));
    chosen = Object.fromEntries([...chosenByType].map(([id,rows])=>[id,rows.map(row => row.id).filter(key => retained.has(key))]));
  }
  cache.key = key;
  cache.chosen = chosen;
  const byId = new Map(rows.map(row => [row.id, row]));
  return {
    candidateIds,
    adultIds,
    unintroducedIds,
    capacity,
    rows: Object.values(chosen).flat().sort((a, b) => poolRanks.get(a) - poolRanks.get(b) || ranks.get(a) - ranks.get(b)).map(id => byId.get(id)),
    groups: groups.map(group => ({ ...group, selectedIds: [...chosen[group.categoryId]] })),
  };
}
