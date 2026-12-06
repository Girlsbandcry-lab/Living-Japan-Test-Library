import { flattenPromptProse } from './prompt-prose.js';
// LJ-TN-AUTO-REGIONAL-20261130: regional suggestions and explicit place/keyword matches have independent controls.
export const tnModes = {
  urban_daily: '城市日常（默认）', nature_full: '郊野与公园', all: '全部开启',
  bound_only: '仅按地点关联', custom: '自定义',
};
const headings = {
  'tn.light': '天光与夜色', 'tn.weather': '天气与空气', 'tn.temperature': '气温与体感', 'tn.clothing': '日常衣着',
  'tn.surface': '街面与地面', 'tn.seasonal': '时令起居', 'tn.plants': '草木景致', 'tn.wildlife': '鸟兽虫鱼',
};
const cityNature = new Set(['tn.plants.street-trees', 'tn.plants.ginkgo', 'tn.plants.maple', 'tn.plants.sakura', 'tn.plants.grass', 'tn.wildlife.birds']);

export function normalizeTnAutoRegional(value) {
  return {
    mode: Object.hasOwn(tnModes, value?.mode) ? value.mode : 'urban_daily',
    customEnabledIds: [...new Set(Array.isArray(value?.customEnabledIds) ? value.customEnabledIds.filter(id => typeof id === 'string' && id) : [])],
  };
}

export function tnLeafChoices(library) {
  const rows = Object.values(library?.categories || {}).filter(row => row.layer === 'TN');
  const parents = new Set(rows.map(row => row.parentId));
  return rows.filter(row => !parents.has(row.id)).map(row => {
    let root = row, automatic = Boolean(row.autoRegional);
    while (library.categories[root.parentId]) {
      root = library.categories[root.parentId];
      automatic ||= Boolean(root.autoRegional);
    }
    return { id: row.id, name: row.name, group: root.id, groupName: headings[root.id] || root.name, automatic };
  });
}

export function regionalTnIds(choices, value) {
  const { mode, customEnabledIds } = normalizeTnAutoRegional(value);
  if (mode === 'bound_only') return new Set();
  const custom = new Set(customEnabledIds);
  return new Set(choices.filter(row => {
    if (mode === 'custom') return custom.has(row.id);
    if (mode === 'all') return true;
    if (!Object.hasOwn(headings, row.group)) return row.automatic;
    if (mode === 'nature_full') return true;
    if (row.group === 'tn.plants' || row.group === 'tn.wildlife') return cityNature.has(row.id);
    return row.id !== 'tn.surface.mud';
  }).map(row => row.id));
}

// LJ-R23-P2: each built-in TN leaf has one position; personal leaves follow the built-in sequence.
const tier = (prefix, names) => names.split(' ').map(name => 'tn.' + prefix + '.' + name);
export const TN_NINE_TIER_ORDER = [
  tier('weather', 'climate-baseline'),
  [...tier('weather', 'clear cloudy overcast rain showers heavy-rain snow blizzard wind strong-wind typhoon thunder fog humidity dry-air'),
    ...tier('surface', 'dry wet puddles mud fresh-snow packed-snow ice snowmelt frost fallen-leaves heat sand-dust')],
  tier('light', 'daylength'),
  tier('light', 'slot-00-03 slot-03-06 slot-06-09 slot-09-12 slot-12-15 slot-15-18 slot-18-21 slot-21-24 moonlight'),
  tier('temperature', 'day-night-difference indoor-outdoor-difference severe-cold cold cool mild warm hot extreme-heat humid-heat wind-chill'),
  tier('clothing', 'light layers coat heavy-winter summer-fabrics winter-accessories sun-protection rainwear snowwear indoor-adjustment'),
  tier('seasonal', 'spring-transition rainy-season summer-cooling summer-evening typhoon-season autumn-transition winter-heating snow-season snow-removal seasonal-household seasonal-street-use'),
  tier('wildlife', 'birds insects mammals amphibians-reptiles freshwater marine'),
  tier('plants', 'street-trees garden-flowers grass sakura ume peach magnolia camellia azalea wisteria hydrangea iris lotus sunflower cosmos red-spider-lily osmanthus ginkgo maple pine cedar-cypress bamboo evergreen-broadleaf subtropical reeds moss-ferns'),
];
const rank = new Map(TN_NINE_TIER_ORDER.flat().map((id, index) => [id, index]));

export function renderRegionalTn(items, library) {
  const personalTitle = item => library?.categories?.[item.categoryId]?.name || item.displayName || '';
  return [...items].sort((a,b) => {
    const first = rank.get(a.categoryId) ?? Infinity, second = rank.get(b.categoryId) ?? Infinity;
    if (first !== second) return first - second;
    return Number.isFinite(first) ? 0 : personalTitle(a).localeCompare(personalTitle(b), 'zh');
  }).map(item => '- ' + flattenPromptProse(item.body).replace(/\n/g, ' ')).join('\n');
}
