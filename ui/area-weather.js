import { jumpLabel } from './jump-label.js';
import {weatherRegionIds,replacementIndex,weatherPolicy} from '../src/weather-inheritance.js';
import {regionIdsForPlace,regionMemberPlace,regionMemberIncludesChildren,rememberRegionMember,regionGroups,regionMember} from '../src/region-groups.js';
import {areaHint,areaState,groupTarget} from '../src/area-environment.js';
import {renderDrillButton} from './drill-button.js';
import {MATERIAL_ANY_REGION_ID,materialPackageId,pausedWeatherScope} from '../src/material-library.js';
import {realmMaterialVisible,resolveWorldCalendar} from '../src/world-calendar.js';
import {esc} from './dom.js';

// LJ-R67-AREA: describe where the available settings live, independently of today's weather.
const weatherByLibrary=new WeakMap();
function regionalWeather(library){
  let indexed=weatherByLibrary.get(library);
  if(indexed && indexed.fragments===library.fragments)return indexed.regions;
  const regions=new Map();
  for(const f of Object.values(library.fragments || {})){
    if(library.categories?.[f.categoryId]?.layer!=='TN')continue;
    if(!regions.has(f.regionId))regions.set(f.regionId,[]);
    regions.get(f.regionId).push(f);
  }
  weatherByLibrary.set(library,{fragments:library.fragments,regions});
  return regions;
}

// LJ-AREA-WEATHER-ROUTE · 用实际地点和地区路径进入词条页，不拿组合编号代替当前位置。
export function weatherPath(ui,entity,ancestors) {
  const {catalog}=ui.bridge;
  const rows=ancestors.filter(p=>!p.isNavigation && !p.browseOnly && p.id!==entity.id);
  rows.push(entity);
  const country=rows[0].parentId && catalog.get(rows[0].parentId);
  if(country?.kind==='country') rows.unshift(country);
  const path=[];
  for(const row of rows) {
    const parent=path.at(-1);
    const place={...row,name:row.name || row.label,parentId:parent?.id || null,pathIds:[...(parent?.pathIds || []),row.id]};
    rememberRegionMember(ui.engine.data,place);
    path.push(place);
  }
  return path;
}

export async function weatherAreaForPlace(ui,entity) {
  const {catalog}=ui.bridge;
  const pathIds=entity.pathIds || (ui.state.regionGroupView?.only ? [] : ui.state.browser?.pathIds) || [];
  const route=await catalog.navigationPath(entity.id,{pathIds});
  const path=weatherPath(ui,route.at(-1) || entity,route);
  return areaWeather(ui.engine.data,path.at(-1),path);
}

export function areaWeather(data,entity,places){
  const library=data?.materialLibrary;
  if(!library?.regions || !entity || entity.browseOnly || entity.isNavigation)return null;
  if(!places && !(entity.isAdministrative || entity.type==='行政区'))return null;
  const regionIds=weatherRegionIds(library,regionIdsForPlace(data,entity));
  const path=regionIds.slice().reverse().map(id=>library.regions[id]).filter(Boolean);
  const id=path[0]?.id || entity.id;
  const realm=resolveWorldCalendar(data,entity);
  const regional=regionalWeather(library);
  const sources=[...path,{id:MATERIAL_ANY_REGION_ID,name:'不限地域'}].filter(r=>
    regional.get(r.id)?.some(f=>realmMaterialVisible(realm,f,library.categories[f.categoryId])));
  const route=places || areaState(data,entity).path.map(key=>key===entity.id?entity:regionMemberPlace(data,key)).filter(Boolean);
  return {id,name:entity.name || entity.label,local:sources.some(s=>s.id===entity.id),entity,path:route,
    area:path[0]?.name || entity.name,sources,realm,regionIds};
}

function weatherOrigin(scope,data,state,inGroup) {
  const {entity}=scope, groups=regionGroups(data);
  const groupLink=g=>inGroup?esc(g.name):'<button class="lj-detail-ancestor" type="button" data-rg="open" data-rg-id="'+esc(g.id)+'">'+esc(g.name)+'</button>';
  const changes=state.changes.slice();
  if(state.ownerId)changes.unshift({owner:state.ownerId,memberId:state.memberId,source:state.owner});
  const sources=new Map();
  for(const id of state.path.slice().reverse()){
    for(const rule of changes){
      if(rule.memberId===id && rule.owner!==entity.id && !sources.has(rule.owner))sources.set(rule.owner,rule);
    }
  }
  const rule=sources.values().next().value;
  let text='';
  if(rule){
    const group=groups.find(g=>groupTarget(g).id===rule.owner);
    const member=regionMember(data,rule.memberId);
    const place=!inGroup && member.available && regionMemberPlace(data,member.id)?.kind!=='country'
      ? '<button class="lj-detail-ancestor" type="button" data-browse-related-id="'+esc(member.id)+'">'+esc(member.name)+'</button>'
      : esc(member.name);
    if(member.id!==entity.id)text='沿用'+place+(group?' · '+groupLink(group):'');
    else if(group)text=groupLink(group)+' · '+(rule.owner===state.ownerId?'只用本组环境':esc(areaHint(data,rule.owner)));
    if(sources.size>1)text+=' 等'+sources.size+'处';
  }else if(!state.localOnly){
    const other=scope.sources.filter(s=>s.id!==entity.id);
    if(other.length){
      const group=groups.find(g=>g.id===other[0].id);
      text='适用 '+(group?groupLink(group):esc(other[0].name))+(other.length>1?' 等'+other.length+'处':'');
    }
  }
  return text?'<span class="lj-detail-path lj-weather-origin">'+text+'</span>':'';
}

function authorSummary(scope,data,calendar,inGroup) {
  const {entity}=scope;
  const state=areaState(data,entity);
  const direct=state.ownerId===entity.id || state.changes.some(r=>r.owner===entity.id);
  const hint=direct?areaHint(data,entity.id):scope.local && !state.localOnly?'本地设置':'';
  const available=scope.sources.length || state.changes.length || state.localOnly;
  const range=regionMemberIncludesChildren(data,entity);
  const children=!inGroup && range && entity.childCount>0?renderDrillButton(entity.childCount,'data-enter="'+esc(entity.id)+'"','下辖'):'';
  return '<div class="lj-area-weather" data-weather-place="'+esc(entity.id)+'"><strong>天气与环境</strong>'+
    '<span class="lj-weather-range">'+(range?'含下辖':'仅本处')+children+'</span>'+
    (hint?'<span class="lj-weather-change">'+esc(hint)+'</span>':'')+weatherOrigin(scope,data,state,inGroup)+
    (!available?'<span class="lj-meta">暂无适用资料</span>':'')+
    '<span class="lj-meta">'+esc(calendar)+'</span>'+
    '<button type="button" class="lj-button lj-cross-jump-btn lj-mini-act" data-action="browse-jump-material" data-node-id="layer:TN" data-weather-area data-place-name="'+esc(scope.name)+'">'+jumpLabel('region','package',inGroup?'查看本处词条':'查看词条')+'</button></div>';
}

export function weatherSummary(scope,authorData,inGroup=false){
  if(!scope)return '';
  const calendar=scope.realm.calendarSpec?.name || (scope.realm.calendarBase==='gregorian'?'公历':'自定历法');
  if(authorData)return authorSummary(scope,authorData,calendar,inGroup);
  const other=scope.sources.filter(row=>!scope.local || row.id!==scope.id).map(row=>row.name);
  const parts=[scope.local && '本地设置',other.length && '沿用 '+other.join('、')].filter(Boolean);
  if(!parts.length)parts.push(scope.area+' · 暂无适用资料');
  const view=scope.sources.length ? '<button type="button" class="lj-button lj-cross-jump-btn lj-mini-act" data-action="browse-jump-material" data-node-id="layer:TN" data-weather-area data-place-name="'+esc(scope.name)+'">'+jumpLabel('region','package','查看词条')+'</button>' : '';
  return '<div class="lj-area-weather"><strong>天气与环境</strong><span>'+esc(parts.join(' · '))+'</span><span class="lj-meta">'+esc(calendar)+'</span>'+view+'</div>';
}

export function areaWeatherRows(model,scope,query='',settings={}){
  const {library}=model;
  const regions=scope.regionIds || scope.sources.map(s=>s.id).reverse();
  const applies=weatherPolicy(library,regions,replacementIndex(library),(f,c)=>{
    const id=materialPackageId(f.id), item=model.packageNodes?.get(id)?.package;
    return settings.packages?.[id]!==false && !item?.controlGroupIds?.some(k=>settings.groups?.[k]===false) &&
      realmMaterialVisible(scope.realm,f,c);
  });
  const rank=new Map(scope.sources.map((row,i)=>[row.id,i]));
  const candidates=query?model.search(query):model.nodes.values();
  const rows=[];
  for(const node of candidates) {
    if(node.layer!=='TN'||!node.environmentSubject||!model.termNodes.has(node.id)||!rank.has(node.regionId))continue;
    const subject=node.environmentSubject;
    const f=subject.base || subject.slices[0]?.fragment;
    const category=library.categories[node.categoryId];
    if (f && !pausedWeatherScope(category,f,regions,settings) && realmMaterialVisible(scope.realm,f,category) &&
        (applies(f,category) || subject.slices.some(s=>applies(s.fragment,category)))) rows.push(node);
  }
  return rows.sort((a,b)=>rank.get(a.regionId)-rank.get(b.regionId));
}
