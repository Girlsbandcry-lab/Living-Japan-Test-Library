import { BOARD_ADMIN_LEVELS, BOARD_CONTAINER_WORD_GROUPS, allowsBoardRegionContainers, boardContainerLevel } from './board-region-containers.js';
import { PLACE_EDIT_TYPES } from './place-edits.js';
import { placeTypeChoices } from './place-type-choices.js';

export const stagingPlaceChoices=placeTypeChoices(PLACE_EDIT_TYPES);
const leaves=stagingPlaceChoices.filter(row=>row.selectable);
const byId=new Map(leaves.map(row=>[row.id,row]));
const names=new Map();
const key=value=>String(value || '').trim().normalize('NFKC').toLowerCase();
function indexName(map,name,row) {
  const token=key(name);
  const rows=map.get(token) || [];
  if (!rows.some(item=>item.id===row.id)) rows.push(row);
  map.set(token,rows);
}
for(const row of leaves)indexName(names,row.name,row);
const territorial=new Map();
for(const level of BOARD_ADMIN_LEVELS)indexName(territorial,level.label,{id:level.id,name:level.label});
for(const [, ...tiers] of BOARD_CONTAINER_WORD_GROUPS)tiers.forEach((terms,index)=>{
  for(const name of terms)indexName(territorial,name,{id:BOARD_ADMIN_LEVELS[index].id,name});
});
export const stagingContainerChoices=[...stagingPlaceChoices,...placeTypeChoices(BOARD_ADMIN_LEVELS)];

// LJ-R60C-STAGING: the same selectable taxonomy and territorial words serve suggestions and the editor.
export function resolveStagingType(item,draft) {
  const raw=String(item.category || '').trim();
  const picked=item.chosenType;
  const allowed=allowsBoardRegionContainers(draft);
  if(picked) {
    const leaf=byId.get(picked.id);
    if(leaf)return {type:leaf};
    if(allowed && boardContainerLevel(picked.id) && picked.name?.trim())return {type:picked};
    return {error:'当前板块不可使用该地域分类，请重选。'};
  }
  if(!raw)return {};
  const prefix=/^地域容器\s*[:：]\s*/u;
  const containerOnly=prefix.test(raw);
  const token=key(raw.replace(prefix,''));
  const level=boardContainerLevel(token);
  const regions=level ? [{id:level.id,name:item.typeLabel || level.label}] : territorial.get(token) || [];
  const ordinary=containerOnly ? [] : (byId.has(token) ? [byId.get(token)] : names.get(token) || []);
  const hits=[...ordinary,...(allowed ? regions : [])];
  if(hits.length===1)return {type:hits[0]};
  if(hits.length>1)return {error:'这个分类有多个含义，请选择具体分类。'};
  if(!allowed && (containerOnly || regions.length))return {error:'日本地图使用官方行政目录，请选择生活带或其他地点细类。'};
  return {error:'没有找到这个细类，请选择具体分类。'};
}
