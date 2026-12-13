import { jumpLabel } from './jump-label.js';
import {regionIdsForPlace} from '../src/region-groups.js';
import {MATERIAL_ANY_REGION_ID} from '../src/material-library.js';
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

export function areaWeather(data,entity){
  const library=data?.materialLibrary;
  if(!library?.regions || !entity || entity.browseOnly || !(entity.isAdministrative || entity.type==='行政区'))return null;
  const path=regionIdsForPlace(data,entity).reverse().map(id=>library.regions[id]).filter(Boolean);
  const id=path[0]?.id || entity.id;
  const realm=resolveWorldCalendar(data,entity);
  const regional=regionalWeather(library);
  const sources=[...path,{id:MATERIAL_ANY_REGION_ID,name:'不限地域'}].filter(r=>
    regional.get(r.id)?.some(f=>realmMaterialVisible(realm,f,library.categories[f.categoryId])));
  return {id,name:entity.name || entity.label,local:sources.some(s=>s.id===entity.id),
    area:path[0]?.name || entity.name,sources,realm};
}

export function weatherSummary(scope){
  if(!scope)return '';
  const other=scope.sources.filter(row=>!scope.local || row.id!==scope.id).map(row=>row.name);
  const parts=[scope.local && '本地设置',other.length && '沿用 '+other.join('、')].filter(Boolean);
  if(!parts.length)parts.push(scope.area+' · 暂无适用资料');
  const calendar=scope.realm.calendarSpec?.name || (scope.realm.calendarBase==='gregorian'?'公历':'自定历法');
  const view=scope.sources.length ? '<button type="button" class="lj-button lj-cross-jump-btn lj-mini-act" data-action="browse-jump-material" data-node-id="layer:TN" data-weather-area data-place-name="'+esc(scope.name)+'">'+jumpLabel('region','package','查看词条')+'</button>' : '';
  return '<div class="lj-area-weather"><strong>天气与环境</strong><span>'+esc(parts.join(' · '))+'</span><span class="lj-meta">'+esc(calendar)+'</span>'+view+'</div>';
}

export function areaWeatherRows(model,scope,query=''){
  const rank=new Map(scope.sources.map((row,i)=>[row.id,i]));
  const candidates=query?model.search(query):model.nodes.values();
  const rows=[];
  for(const node of candidates) {
    if(node.layer!=='TN'||!node.environmentSubject||!model.termNodes.has(node.id)||!rank.has(node.regionId))continue;
    const subject=node.environmentSubject;
    const f=subject.base || subject.slices[0]?.fragment;
    if(f && realmMaterialVisible(scope.realm,f,model.library.categories[node.categoryId])) rows.push(node);
  }
  return rows.sort((a,b)=>rank.get(a.regionId)-rank.get(b.regionId));
}
