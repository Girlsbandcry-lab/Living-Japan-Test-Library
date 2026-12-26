import {CLIMATE_EXCLUSIONS, JAPAN_WEATHER_CATEGORIES} from '../data/materials/japan-weather-seasons.js';
import {MATERIAL_REGIONS} from './material-climate-region.js';

// HD-TN-INHERIT · 同题分区独立管理，继承只影响本次地点的自动选稿。
const mainlands = new Map([['amami','kyushu-s-main'],['kinki-north','kinki-central']]);
export function weatherRegionIds(library, regionIds) {
  if (library.isolatedBoard) return regionIds;
  const omit=new Set();
  for (const id of regionIds) {
    const peer=mainlands.get(id);
    if (peer && !library.regions[id]?.scopeKind && !library.regions[peer]?.scopeKind) omit.add(peer);
  }
  return omit.size ? regionIds.filter(id=>!omit.has(id)) : regionIds;
}

export function weatherFamily(category, fragment) {
  return !fragment.subjectId && category?.weatherFamily;
}

// 作者能让两份稿指向同一区。先比生效地区，再比原稿层级，同层优先移入稿，仍相同时按目录先后。同一稿的各片得分相同。
const directory=new Map(JAPAN_WEATHER_CATEGORIES.map(c=>[c.id,c]));
const levels=new Map(MATERIAL_REGIONS.map(r=>[r.id,!r.parentId?0:r.parentId==='jp'?1:2]));
const sources=new Map();
for (const [order,c] of JAPAN_WEATHER_CATEGORIES.entries()) {
  if (!c.weatherFamily) continue;
  const home=directory.get(c.parentId).authorRegionId;
  sources.set(c.id,{home,depth:levels.get(home),order});
}
export function weatherRank(c,regionId,rank) {
  const source=sources.get(c.id);
  if (!source) return rank;
  const scope=rank*3+source.depth;
  const moved=Number(source.home!==regionId);
  return (scope*2+moved)*directory.size-source.order;
}

export function replacementIndex(library) {
  const byRegion = new Map();
  for (const f of Object.values(library.fragments)) {
    const c=library.categories[f.categoryId];
    if (!(c?.weatherReplace || c?.weatherReplaceIds) || !weatherFamily(c,f)) continue;
    if (!byRegion.has(f.regionId)) byRegion.set(f.regionId,new Map());
    const local=byRegion.get(f.regionId);
    if (!local.has(c)) local.set(c,[]);
    local.get(c).push(f);
  }
  return byRegion;
}

export function weatherPolicy(library, ids, replacements, available) {
  const regions=weatherRegionIds(library,ids);
  const hidden=new Set(), nearest=new Map(), phases=new Set();
  for (const id of regions) {
    for (const family of CLIMATE_EXCLUSIONS[id] || []) hidden.add(family);
    for (const [category,pieces] of replacements.get(id) || []) {
      if (!pieces.some(f=>available(f,category))) continue;
      if (category.weatherReplace) {
        const rank=weatherRank(category,id,regions.indexOf(id));
        nearest.set(category.weatherFamily,Math.max(rank,nearest.get(category.weatherFamily) ?? -Infinity));
      }
      for (const key of category.weatherReplaceIds || []) phases.add(key);
    }
  }
  return (f,c)=>{
    const family=weatherFamily(c,f);
    if (!family) return true;
    const rank=regions.indexOf(f.regionId);
    if (rank<0) return !ids.includes(f.regionId) && (!f.builtin || f.regionId==='@any' || c.id===family);
    return !hidden.has(family) && !phases.has(f.id) && weatherRank(c,f.regionId,rank) >= (nearest.get(family) ?? -Infinity);
  };
}
