import {isEnvironmentDirectory} from './material-subject-targets.js';
import { JAPAN_SPATIAL_DIRECTORY } from '../data/materials/japan-spatial-directory.js';
import { withBuiltinPriorityKeywords } from './generic-venue-intents.js';
import { JAPAN_WEATHER_CATEGORIES } from '../data/materials/japan-weather-seasons.js';
// LJ-MATERIAL-CATALOG-01: empty classification paths and explicit climate regions share stable identities.
export const MATERIAL_LAYER_LABELS = {
  TN: '天气与环境',
  EX: '街区与户外',
  IN: '场馆与店铺',
  EV: '节庆与活动',
};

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
  ...JAPAN_WEATHER_CATEGORIES.map(({wakeMode,...category})=>category),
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
