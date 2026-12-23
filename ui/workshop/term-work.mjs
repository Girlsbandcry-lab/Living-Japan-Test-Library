// HD-TERM-ROUTES · 各项使用作者核过的去向。写手只交自己的正文，归类和会期留给工程。
import {checkTerm,projectMaterials,supportsTerms} from './materials.mjs';
import {draftOf,projectClocks} from './calendars.mjs';

import {termNames,termRole} from './roles.mjs';
export {termNames,termRole,isWriter} from './roles.mjs';
export const termWriters={category:'分类写手',nature:'环境写手',event:'活动写手'};
export const termColumns={category:'分类正文',nature:'环境正文',event:'活动正文'};
export const isTerm=j=>termRole(j?.op);
export const writerRole=j=>isTerm(j)?j.op:'write';
export const delivered=j=>isTerm(j)?!!j.materialId:!!j?.placeId;
export const termTitle=t=>String(t?.sliceLabel||t?.title||t?.typeName||'').trim();
const parentTerm=(t,rows)=>t.kind!=='category'&&t.baseId?rows.find(r=>r.id===t.baseId):null;
export const jobScope=t=>t.kind==='category'?t.typeId||t.typeName:t.baseId||t.venueId||t.regionId||'@any';

// HD-TERM-ORDER · 只在本次核对和派发中预演已选主稿的预热天数，原稿收到后才写入。
export function termPlan(p,jobs){
  const days=new Map();
  for(const {op,term} of jobs)if(op==='event'&&term?.id&&!term.baseId)
    days.set(term.id,term.leadDays);
  const source=p.materials;
  const terms=days.size&&source?source.terms.map(t=>days.has(t.id)?{...t,leadDays:days.get(t.id)}:t):source?.terms;
  const view=terms===source?.terms?p:{...p,materials:{...source,terms}};
  function inherit(t){
    if(t.kind!=='event'||!t.baseId)return t;
    const parent=terms?.find(r=>r.id===t.baseId);
    return parent?{...t,leadDays:parent.leadDays}:t;
  }
  return {view,inherit,days};
}

function findPath(rows,id){
  const path=[],seen=new Set();
  while(id&&!seen.has(id)){
    seen.add(id);
    const r=rows.find(x=>x.id===id);
    if(!r)break;
    path.unshift(r.name);id=r.parentId;
  }
  return path.join(' / ');
}
export function termLocation(p,t){
  const src=projectMaterials(p);
  const base=parentTerm(t,src.terms);
  const area=base||t;
  const region=area.regionId&&area.regionId!=='@any'?(src.regions.find(x=>x.id===area.regionId)?.path.join(' / ')||'重选地区'):'不限地区';
  const name=area.kind==='category'?
    (src.typeById.get(area.typeId)?.pathNames.join(' / ')||area.typeName||'未选分类'):region;
  return [p.boardName,termNames[t.kind],area.kind==='category'&&region!=='不限地区'&&region,name,base?.title!==name&&base?.title].filter(Boolean);
}
export function termCalendar(clock,detail=false){
  if(clock.active.calendarBase==='free'&&!clock.active.calendarSpec&&!clock.active.missingCalendar&&!clock.active.calendarConflicts)
    return '自由历法 · 未设历表，词条可先写，暂不生效';
  return detail?clock.clock:clock.label;
}
export function eventReading(t){
  if(t.schedule&&(t.eventAccess||(t.venueId?'linked':'automatic'))==='automatic')return '适用范围内到期自动带出';
  if(t.venueId)return t.keywords?.length?'到场或提及激活词时带出':'到场时带出';
  return t.keywords?.length?'提及激活词时带出':'待选场馆或填写激活词';
}
export function termSummary(p,t,clocks=projectClocks(p)){
  const src=projectMaterials(p),places=draftOf(p).places;
  const old=t.id&&src.terms.find(r=>r.id===t.id),base=parentTerm(t,src.terms);
  const parent=base||t;
  const region=parent.regionId||'@any',where=parent.venueId||region;
  const clock=clocks(where==='@any'?null:where);
  const weather=src.weatherFor(region);
  const type=src.typeById.get(parent.typeId);
  const layer=type?.layer||parent.layer;
  const placeNames=t.placeIds?.map(id=>findPath(places,id)||'待核对')||[];
  const labels=[
    t.kind==='category'&&(layer==='EX'?'街区与户外':'场馆与店铺'),
    t.kind==='category'&&(!region||region==='@any')&&'不限地区',
    t.kind==='category'&&type?.spatialKind==='folder'&&'上级分类通用正文',
    t.kind==='event'&&parent.venueId&&'举办地点 '+(findPath(places,parent.venueId)||'待核对'),
    t.kind==='event'&&parent.schedule&&'会期 '+parent.schedule.replaceAll('\n','、'),
    t.kind==='event'&&parent.schedule&&(+parent.leadDays>0?'提前 '+parent.leadDays+' 天预热':'不预热'),
    t.kind==='event'&&eventReading(parent),
    t.kind==='event'&&t.leadOnly&&'仅节前预热',
    t.kind!=='category'&&t.weatherTypes?.length&&'天气 '+t.weatherTypes.map(id=>weather.find(v=>v.id===id)?.name||'需重选').join('、'),
    t.kind!=='category'&&(t.startTime||t.endTime)&&'时段 '+(t.startTime||'不限')+' 至 '+(t.endTime||'不限')
  ].filter(Boolean);
  return {path:termLocation(p,t),realm:termCalendar(clock,true),realmId:clock.id,conditionLabel:labels.join(' · '),
    kind:termNames[t.kind]+(base?' · 条件片':t.kind==='category'?' · 通用':''),
    keywords:t.kind==='category'?[]:parent.keywords||[],baseTitle:base?.title||'',placeNames,folder:type?.spatialKind==='folder',
    existing:[base?.body&&'本条原有正文\n'+base.body,old?.body&&'原稿\n'+old.body,
      t.body&&t.body!==old?.body&&'作者草稿\n'+t.body].filter(Boolean).join('\n')};
}
export function termItem(p,j,clocks){
  return {job:j.id,op:j.op,name:j.name,...termSummary(p,j.term,clocks),
    wanted:[termColumns[j.op]],brief:j.brief||'',basis:j.basis||'',lengthBrief:j.lengthBrief||'',
    action:j.term.id?'改写原稿':j.op==='category'?(j.term.typeId?'新增正文':'新建分类并写正文'):j.term.baseId?'追加条件片':'新增正文'};
}
export function validTerm(p,j){
  if(!supportsTerms(p)||j.op!==j.term?.kind)throw Error('请核对本单词条的板块和分工。');
  checkTerm(p,j.term);
}
export function termStamp(p,j){
  const t=j.term,rows=p.materials?.terms||[],base=parentTerm(t,rows);
  const targets=new Set([...(t.placeIds||[]),t.venueId||base?.venueId].filter(Boolean));
  const typeId=t.typeId||base?.typeId;
  const category=p.materials?.types?.find(v=>v.id===typeId);
  const saved=value=>{if(value){const {number,sliceNumber,...record}=value;return record;}};
  return [t,saved(rows.find(r=>r.id===t.id)),saved(base),saved(category),draftOf(p).places.filter(v=>targets.has(v.id)).map(v=>[v.id,v.name,v.parentId,t.kind==='category'?v.typeId||'':''])];
}
export function beingEdited(j,editing){
  if(!editing)return false;
  if(!isTerm(j))return !!j.targetId&&editing(j.targetId);
  return [j.term.id,j.term.baseId,j.term.typeId,...(j.term.placeIds||[])].some(id=>id&&editing(id));
}
