// HD-STUDIO-PLACE-RESEARCH · 地图按本次选址读取，工程内的地点始终取当前稿。
import {placeDistanceMeters} from '../../src/canonical-places.js';
import {placeIntroduction} from '../../src/place-metadata.js';
import {categoryName} from './ledger.mjs';
import {areasOf,directoryRows,loadArea,requireProjectPlaces,sitesOf,selectedAdminChildren} from './sites.mjs';

export async function preparePlaceIndex(env,p){
  if(p.boardName||p.amends)return;
  await requireProjectPlaces(env,p);
  await Promise.all(areasOf(env,p).map(id=>loadArea(env,id,{includeReserve:true})));
}

export function placeDirectory(env,p){
  const project=new Map(env.current(p).map(r=>[r.id,r]));
  const all=new Map(),ancestors=new Map(),children=new Map(),unloaded=new Set(),contextOnly=new Set();
  const board=p.boardName&&!p.amends?{id:null,name:p.boardName}:null;
  const japan=p.mapId==='japan'&&!p.amends;
  const source=env.editorSource?.(),runtime=japan&&source?.emptyRuntime;
  if(!p.amends)for(const row of directoryRows(env,p))all.set(row.id,row);
  for(const row of project.values())all.set(row.id,row);
  if(japan)for(const id of sitesOf(p).flatMap(s=>[s.parent,s.anchor])){
    const row=id&&!all.has(id)&&env.basePlace?.(id);
    if(row)all.set(id,row);
  }
  for(const row of selectedAdminChildren(env,p)){
    if(all.has(row.id))continue;
    all.set(row.id,row);
    unloaded.add(row.id);
    if(!env.districtById.has(row.id))contextOnly.add(row.id);
  }
  const get=id=>id===null?board:all.get(id)||ancestors.get(id);
  function parent(row){
    if(row.id===null)return;
    const id=row.parentId||env.parentOf?.(row);
    if(p.amends)return project.has(id)?id:undefined;
    return id||(board?null:undefined);
  }
  function collect(row){
    const id=parent(row);
    if(id===undefined)return;
    if(!children.has(id))children.set(id,[]);
    children.get(id).push(row);
    if(japan&&!get(id)){
      const upper=env.basePlace?.(id);
      if(upper&&upper.kind!=='country'&&id!=='00001'){
        ancestors.set(id,upper);
        collect(upper);
      }
    }
  }
  for(const row of all.values())collect(row);
  const below=id=>children.get(id)||[];
  function chain(row){
    const path=[],seen=new Set();
    while(row&&!seen.has(row.id)){
      seen.add(row.id);
      path.unshift(row);
      row=get(parent(row));
    }
    return path;
  }
  function intro(id){
    const row=get(id);
    if(!row||id===null)return '';
    const base=japan&&env.basePlace?.(id);
    return String(row.summary||row.areaIntro||base?.summary||base?.areaIntro||
      (runtime?placeIntroduction(base||row,runtime):'')).trim();
  }
  function nature(row){
    if(p.amends)return '';
    if(!row.id)return '板块顶层';
    if(project.has(row.id)&&env.typeById&&p.jobs)return categoryName(env,p,row);
    return row.displayType||row.type||env.typeById?.get(row.typeId||row.materialTypeId)?.name||'未分类';
  }
  function reading(row){
    if(project.has(row.id))return {body:row.body||''};
    if(!row.id)return {};
    if(typeof row.body==='string'&&row.body.trim())return {body:row.body};
    const loaded=runtime?.packages?.find(item=>(item.canonicalPlaceId||item.placeId)===row.id&&
      !item.userSlotId&&!item.sharedBodyRef&&item.matchMode!=='link_only'&&['IN','EX'].includes(item.layer));
    if(loaded?.body?.trim())return {body:loaded.body};
    const unloaded=row.authorBodyRef?.hasText||loaded?.authorBodyRef?.hasText||
      japan&&typeof row.body!=='string'&&typeof loaded?.body!=='string';
    if(unloaded)return {notice:'底图仅摘要（本轮未载入底图正文，本工程未另写）'};
    const type=nature(row);
    if(p.amends||!type||type==='未分类'||row.isAdministrative)return {notice:'该地点暂无单独的常驻正文。'};
    return {notice:'该自带地点没有单独的常驻正文，所属分类「'+type+'」如有通用正文则沿用。'};
  }
  function prose(row){
    const {body,notice}=reading(row);
    return body||notice||'';
  }
  // HD-DESK-AREA-PEERS · 先由实际归属找同级片区，定位点仅供内部排序，不能改变路径。
  function peers(center){
    const groups=[];
    const point=r=>({coordinates:r.coordinates||r.areaAnchor});
    for(const row of chain(center).reverse()){
      if(row.kind!=='life_area')continue;
      const owner=parent(row);
      if(!get(owner))continue;
      const items=below(owner).filter(x=>x.id!==row.id&&x.kind==='life_area'&&x.livingAreaRole===row.livingAreaRole);
      if(!items.length)continue;
      const origin=point(center).coordinates?point(center):point(row);
      const distance=x=>placeDistanceMeters(origin,point(x));
      groups.push({owner,items:items.sort((a,b)=>distance(a)-distance(b))});
    }
    return groups;
  }
  return {all,project,ancestors,unloaded,contextOnly,board,get,parent,below,chain,intro,nature,reading,prose,peers};
}
