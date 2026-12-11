import { BOARD_ADMIN_LEVELS, BOARD_CONTAINER_WORD_GROUPS, allowsBoardRegionContainers, boardContainerLevel } from './board-region-containers.js';
import { createWorkbenchCategory,spatialLayer,workbenchSpatialTree,workbenchTypeChoices } from './workbench-spatial-categories.js';
const key=value=>String(value || '').trim().normalize('NFKC').toLowerCase();
function indexName(map,name,row) {
  const token=key(name);
  const rows=map.get(token) || [];
  if (!rows.some(item=>item.id===row.id)) rows.push(row);
  map.set(token,rows);
}
const territorial=new Map();
for(const level of BOARD_ADMIN_LEVELS)indexName(territorial,level.label,{id:level.id,name:level.label});
for(const [, ...tiers] of BOARD_CONTAINER_WORD_GROUPS)tiers.forEach((terms,index)=>{
  for(const name of terms)indexName(territorial,name,{id:BOARD_ADMIN_LEVELS[index].id,name});
});

export function adoptProposedTypes(work,items,bridge) {
  return items.map(item=>{
    if (!item.newTypeName || item.chosenType) return item;
    const {rows}=workbenchSpatialTree(work,bridge);
    const layer=item.typeLayer || item.channel;
    if (!spatialLayer(layer)) throw Error('请为新分类选择场馆与店铺或街区与户外。');
    const name=item.newTypeName.trim();
    const found=item.category && rows.get(item.category);
    const parentId=item.typeParent || null;
    const matches=[...rows.values()].filter(row=>row.layer===layer && key(row.name)===key(name) && (!parentId || row.parentId===parentId));
    if (!found && matches.length>1) throw Error('有多个同名分类，请指定上级分类编号。');
    const chosen=found || matches[0] || createWorkbenchCategory(work,{name,layer,parentId,badgeText:item.badgeText,expansionTag:item.expansionTag},bridge);
    return {...item,chosenType:{id:chosen.id,name:chosen.name}};
  });
}

// LJ-R60C-STAGING: the same selectable taxonomy and territorial words serve suggestions and the editor.
export function resolveStagingType(item,draft,choices=workbenchTypeChoices(draft)) {
  const raw=String(item.category || '').trim();
  const picked=item.chosenType;
  const allowed=allowsBoardRegionContainers(draft);
  const spatial=choices.filter(row=>row.selectable && row.section!=='board');
  if(picked) {
    const category=spatial.find(row=>row.id===picked.id);
    if(category)return {type:category};
    if(allowed && boardContainerLevel(picked.id) && picked.name?.trim())return {type:picked};
    return {error:'当前板块不可使用该地域分类，请重选。'};
  }
  if(!raw)return {};
  const prefix=/^地域容器\s*[:：]\s*/u;
  const containerOnly=prefix.test(raw);
  const token=key(raw.replace(prefix,''));
  const level=boardContainerLevel(token);
  const regions=level ? [{id:level.id,name:item.typeLabel || level.label}] : territorial.get(token) || [];
  const exact=spatial.find(row=>key(row.id)===token);
  const ordinary=containerOnly ? [] : exact ? [exact] : spatial.filter(row=>key(row.name)===token);
  const hits=[...ordinary,...(allowed ? regions : [])];
  if(hits.length===1)return {type:hits[0]};
  if(hits.length>1)return {error:'这个分类有多个含义，请选择具体分类。'};
  if(!allowed && (containerOnly || regions.length))return {error:'日本地图使用官方行政目录，请选择生活带或其他地点细类。'};
  return {error:'没有找到这个分类，请从目录中选择。'};
}
