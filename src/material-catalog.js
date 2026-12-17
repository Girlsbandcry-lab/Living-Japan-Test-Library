import {isEnvironmentDirectory} from './material-subject-targets.js';
import { JAPAN_SPATIAL_DIRECTORY } from '../data/materials/japan-spatial-directory.js';
import { natureKeywords, natureKeywordSlices } from './tn-nature-keywords.js';
import { withBuiltinPriorityKeywords } from './generic-venue-intents.js';
import { METRO_TN_DIRECTORY, METRO_TN_SUBJECTS } from './builtin-metro-tn-rules.js';
// LJ-MATERIAL-CATALOG-01: empty classification paths and explicit climate regions share stable identities.
export const MATERIAL_LAYER_LABELS = {
  TN: '天气与环境',
  EX: '街区与户外',
  IN: '场馆与店铺',
  EV: '节庆与活动',
};

const family = (id, name, layer, children) => [
  { id, name, parentId: null, layer, environmentKind:'folder' },
  { id: id+'.metro', parentId:id, layer, environmentKind:'folder', ...METRO_TN_DIRECTORY },
  ...children.map(([suffix, label]) => ({ id: `${id}.${suffix}`, name: label, parentId:id+'.metro', layer, environmentKind:'subject',
    ...(METRO_TN_SUBJECTS[`${id}.${suffix}`]?.subjectPreset &&
      {subjectPreset:METRO_TN_SUBJECTS[`${id}.${suffix}`].subjectPreset}) })),
];

function withNatureKeywords(category) {
  const activationKeywords = natureKeywords(category.id);
  return activationKeywords.length ? {...category, activationKeywords, keywordGate:true, keywordSliceIds:natureKeywordSlices(category.id)} : category;
}

export const LEGACY_TN_CATEGORY_REDIRECTS = {
  'tn.light.dawn': 'tn.light.slot-03-06',
  'tn.light.sunrise': 'tn.light.slot-06-09',
  'tn.light.morning': 'tn.light.slot-09-12',
  'tn.light.noon': 'tn.light.slot-12-15',
  'tn.light.afternoon': 'tn.light.slot-15-18',
  'tn.light.sunset': 'tn.light.slot-15-18',
  'tn.light.twilight': 'tn.light.slot-18-21',
  'tn.light.night': 'tn.light.slot-21-24',
  'tn.wildlife.birds.common': 'tn.wildlife.birds',
  'tn.wildlife.birds.common.sparrow': 'tn.wildlife.birds',
  'tn.wildlife.birds.common.crow': 'tn.wildlife.birds',
  'tn.wildlife.birds.common.pigeon': 'tn.wildlife.birds',
  'tn.wildlife.birds.common.swallow': 'tn.wildlife.birds',
  'tn.wildlife.birds.common.kite': 'tn.wildlife.birds',
  'tn.wildlife.birds.common.heron': 'tn.wildlife.birds',
  'tn.wildlife.birds.common.duck': 'tn.wildlife.birds',
  'tn.wildlife.birds.common.gull': 'tn.wildlife.birds',
  'tn.wildlife.birds.common.migratory': 'tn.wildlife.birds',
  'tn.wildlife.insects.common': 'tn.wildlife.insects',
  'tn.wildlife.insects.common.cicada': 'tn.wildlife.insect-sounds',
  'tn.wildlife.insects.common.cricket': 'tn.wildlife.insect-sounds',
  'tn.wildlife.insects.common.firefly': 'tn.wildlife.insects',
  'tn.wildlife.insects.common.butterfly': 'tn.wildlife.insects',
  'tn.wildlife.insects.common.dragonfly': 'tn.wildlife.insects',
  'tn.wildlife.insects.common.bee': 'tn.wildlife.insects',
  'tn.wildlife.insects.common.mosquito': 'tn.wildlife.insect-sounds',
};

export const RETIRED_LEGACY_SCAFFOLD_PREFIXES = [
  'ex.architecture', 'ex.greenery', 'ex.street-objects', 'ex.daily-use', 'ex.users', 'ex.communities',
  'ex.living-conditions', 'ex.sounds-smells', 'ex.operating-state', 'in.content-parts', 'in.community',
];
// LJ-R44-RETIRED-SCAFFOLDS: only these former Japanese category families and their dotted descendants are retired.
const retiredMaterialFamilies = new Set([
  ...RETIRED_LEGACY_SCAFFOLD_PREFIXES,
  'ev.calendar', 'ev.traditional', 'ev.seasonal', 'ev.performance', 'ev.art',
  'ev.food', 'ev.markets', 'ev.sports', 'ev.community', 'ev.civic',
]);
export function isRetiredLegacyMaterialId(id) {
  if (typeof id !== 'string' || !/^(?:ex|in|ev)\./u.test(id)) return false;
  const branch = id.indexOf('.', 3);
  return retiredMaterialFamilies.has(branch < 0 ? id : id.slice(0, branch));
}
export const BUILTIN_MATERIAL_CATEGORIES = [
  ...family('tn.light', '天光与昼夜', 'TN', [
    ['daylength', '昼夜长短'],
    ['slot-00-03', '午夜至三点'], ['slot-03-06', '三点至六点'], ['slot-06-09', '六点至九点'], ['slot-09-12', '九点至正午'],
    ['slot-12-15', '正午至十五点'], ['slot-15-18', '十五点至十八点'], ['slot-18-21', '十八点至二十一点'], ['slot-21-24', '二十一点至午夜'],
    ['moonlight', '月光与星辰'],
  ]),
  ...family('tn.weather', '天气与空气', 'TN', [
    ['climate-baseline', '旬期气候与空气基准'],
    ['clear', '晴朗'], ['cloudy', '多云'], ['overcast', '阴天'], ['rain', '降雨'], ['showers', '阵雨'],
    ['heavy-rain', '强降雨'], ['snow', '降雪'], ['blizzard', '风雪'], ['wind', '风'], ['strong-wind', '强风'],
    ['typhoon', '台风天气'], ['thunder', '雷雨'], ['fog', '雾'], ['humidity', '潮湿空气'], ['dry-air', '干燥空气'],
  ]),
  ...family('tn.surface', '地表与路面', 'TN', [
    ['dry', '干燥地面'], ['wet', '湿润路面'], ['puddles', '积水'], ['mud', '泥泞'],
    ['fresh-snow', '新雪覆盖'], ['packed-snow', '压实积雪'], ['ice', '路面结冰'], ['snowmelt', '融雪与雪水'],
    ['frost', '霜'], ['fallen-leaves', '落叶覆盖'], ['heat', '受热路面'], ['sand-dust', '浮沙与尘土'],
  ]).map(withNatureKeywords),
  ...family('tn.temperature', '温度与体感', 'TN', [
    ['day-night-difference', '昼夜温差'], ['indoor-outdoor-difference', '室内外温差'],
    ['severe-cold', '严寒'], ['cold', '寒冷'], ['cool', '凉意'], ['mild', '温和'], ['warm', '暖意'],
    ['hot', '炎热'], ['extreme-heat', '酷热'], ['humid-heat', '湿热'], ['wind-chill', '风中寒意'],
  ]),
  ...family('tn.clothing', '季节衣着', 'TN', [
    ['light', '轻薄衣着'], ['layers', '换季叠穿'], ['coat', '秋冬外套'], ['heavy-winter', '严寒防寒衣着'],
    ['summer-fabrics', '夏季衣料'], ['winter-accessories', '围巾手套等冬季配件'], ['sun-protection', '防晒衣着与用品'],
    ['rainwear', '雨具与防雨衣着'], ['snowwear', '雪天衣着与鞋履'], ['indoor-adjustment', '进出室内时的衣着调整'],
  ]),
  ...family('tn.seasonal', '季节生活', 'TN', [
    ['spring-transition', '春季换季生活'], ['rainy-season', '梅雨期生活'], ['summer-cooling', '盛夏避暑与降温'],
    ['summer-evening', '夏季晚间生活'], ['typhoon-season', '台风季生活'], ['autumn-transition', '秋季换季生活'],
    ['winter-heating', '冬季取暖'], ['snow-season', '积雪期生活'], ['snow-removal', '冬季除雪'],
    ['seasonal-household', '季节家务与居家用品'], ['seasonal-street-use', '季节性街边停留'],
  ]),
  ...family('tn.wildlife', '生物与动物活动', 'TN', [
    ['birds', '鸟类'], ['seasonal-birds', '季节鸟类'], ['pond-winter', '池塘冬候鸟'], ['harbor-winter', '河港冬候鸟'], ['moat-winter', '城濠冬候鸟'],
    ['insects', '昆虫'], ['insect-sounds', '蚊虫与虫鸣'], ['mammals', '哺乳动物'], ['amphibians-reptiles', '两栖与爬行动物'],
    ['freshwater', '淡水生物'], ['marine', '海岸与海洋生物'], ['marine-raptors', '海岸猛禽'], ['jellyfish', '岸壁水母'],
    ['coastal-fish', '水鸟与近岸鱼群'], ['storm-shore', '风暴海岸'],
  ]).map(withNatureKeywords),
  ...family('tn.plants', '植物与植被', 'TN', [
    ['street-trees', '行道树'], ['garden-flowers', '花坛与庭院花草'], ['grass', '草地与野草'],
    ['sakura', '樱花'], ['ume','梅花'], ['ume-bloom', '早梅'], ['peach', '桃花'], ['magnolia', '木兰与玉兰'],
    ['camellia', '山茶'], ['sasanqua', '茶梅花期'], ['azalea', '杜鹃'], ['azalea-bloom', '杜鹃花期'], ['wisteria', '紫藤'],
    ['hydrangea', '绣球'], ['hydrangea-bloom', '绣球花期'], ['iris', '鸢尾与花菖蒲'], ['lotus', '荷花与睡莲'],
    ['sunflower', '向日葵'], ['cosmos', '波斯菊'], ['red-spider-lily', '彼岸花'], ['osmanthus', '桂花'], ['osmanthus-bloom', '桂花香'],
    ['ginkgo', '银杏'], ['ginkgo-fruit', '银杏果'], ['maple', '枫与槭'], ['pine', '松树'], ['cedar-cypress', '杉与桧'],
    ['pollen', '杉桧花粉'], ['bamboo', '竹'], ['evergreen-broadleaf', '常绿阔叶树'], ['subtropical', '亚热带植物'],
    ['reeds', '芦苇与水边草本'], ['wetland', '湿地草本'], ['moss-ferns', '苔藓与蕨类'],
  ]).map(withNatureKeywords),

  ...JAPAN_SPATIAL_DIRECTORY.map(withBuiltinPriorityKeywords),
];

// LJ-PILOT-TN-DIRECTORY · 目录和提示词共用目录路径，切片沿用原顺序。
export const tnWakeModes = ['auto_regional','keyword_or_bound'];
const officialTn = new Map(BUILTIN_MATERIAL_CATEGORIES.filter(c=>c.layer==='TN').map(c=>[c.id,c]));
export function tnDirectoryCompare(library,describe) {
  const categories=library?.categories || {};
  const rank=new Map();
  const add=id=>{if (!rank.has(id)) rank.set(id,rank.size);};
  for (const id of officialTn.keys()) add(id);
  for (const c of Object.values(categories)) if (c.layer==='TN') add(c.id);
  for (const f of Object.values(library?.fragments || {})) if (f.subjectId && categories[f.categoryId]?.layer==='TN') add(f.subjectId);
  const keys=new Map();
  const category=id=>categories[id] || officialTn.get(id);
  function key(row) {
    if (keys.has(row)) return keys.get(row);
    const {categoryId:id,fragment:f,directory}=describe(row);
    const path=[];
    let parent=directory ? id : f && Object.hasOwn(f,'subjectParentId') ? f.subjectParentId :
      isEnvironmentDirectory(library,id) ? id : category(id)?.parentId;
    const seen=new Set();
    while (parent && !seen.has(parent)) {
      seen.add(parent);
      path.unshift(rank.get(parent) ?? Infinity);
      parent=category(parent)?.parentId;
    }
    if (!directory) {
      const builtIn=officialTn.get(id)?.environmentKind==='subject' && !f?.subjectId;
      path.push(builtIn ? rank.get(id) : Infinity, f?.subjectConditions?.startTime || '99:99', rank.get(f?.subjectId || id) ?? Infinity);
    }
    keys.set(row,path);
    return path;
  }
  return (a,b)=>{
    const x=key(a),y=key(b);
    for (let i=0;i<Math.min(x.length,y.length);i++) if (x[i]!==y[i]) return x[i]<y[i] ? -1 : 1;
    return x.length-y.length;
  };
}

export {MATERIAL_REGIONS} from './material-climate-region.js';
