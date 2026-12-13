import { flattenPromptProse } from './prompt-prose.js';
// LJ-QUEUE-3.2-WAKE: a regional subject shares its wake mode across all of its condition slices.
export const tnWakeModes = ['auto_regional','keyword_or_bound'];
const cityNature = new Set(['tn.plants.street-trees','tn.plants.ginkgo','tn.plants.maple','tn.plants.sakura','tn.plants.grass','tn.wildlife.birds']);

export function tnWakeMode(category,sourceRegionId,focusRegionPath) {
  const overrides = category?.regionWakeModes;
  const closest = overrides && focusRegionPath?.findLast(id=>Object.hasOwn(overrides,id));
  const override = overrides?.[closest ?? sourceRegionId] ?? category?.wakeMode;
  if (tnWakeModes.includes(override)) return override;
  const id = category?.canonicalId || category?.id;
  const urban = rank.has(id) && id !== 'tn.surface.mud' && !id.startsWith('tn.plants.') && !id.startsWith('tn.wildlife.');
  return urban || cityNature.has(id) ? 'auto_regional' : 'keyword_or_bound';
}

export function tnLeafChoices(library) {
  const rows = Object.values(library?.categories || {}).filter(row=>row.layer==='TN');
  const parents = new Set(rows.map(row=>row.parentId));
  return rows.filter(row=>row.environmentKind!=='folder' && !parents.has(row.id));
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
