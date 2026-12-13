import {resolveWorldCalendar,registeredWorldCalendars,usesCalendar,lightCalendarTargets} from './world-calendar.js';
import {calendarScopePath} from './calendar-scopes.js';
import {calendarSeasons,seasonConditionMonths} from './calendar-seasons.js';
import {calendarSeasonKey} from './realm-daylight.js';
import {retainPersonalMaterialCalendars} from './material-library.js';

const rows=table=>Object.values(table || {});
const ruleAt=(lib,id)=>id?lib?.regions?.[id]?.realmOverride:lib?.boardRealmOverride;
const ruleKey=r=>r?.realmId || r?.worldCalendar?.realmId;
const namedSpec=r=>r && typeof r.worldCalendar==='object'?r.worldCalendar:null;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const pad=value=>String(value).padStart(2,'0');

function bindings(raw){
  return new Set([raw.boardRealmOverride,...rows(raw.regions).map(row=>row.realmOverride)]
    .filter(r=>r && !r.worldCalendar).map(ruleKey).filter(Boolean));
}

export function releaseUnusedCalendars(raw){
  if(!raw?.calendarByRealm)return;
  const referenced=bindings(raw);
  for(const item of [...rows(raw.fragments),...rows(raw.categories)])if(item.realmId)referenced.add(item.realmId);
  for(const id of Object.keys(raw.calendarByRealm))if(!referenced.has(id))delete raw.calendarByRealm[id];
  if(!Object.keys(raw.calendarByRealm).length)delete raw.calendarByRealm;
}

function visitConditions(row,oldSpec,spec,report,changedSeason){
  const before=oldSpec?.months,after=spec?.months;
  const shifted=before && after && before.some((m,i)=>m.id!==after[i]?.id);
  const monthIndex=new Map(after?.map(m=>[m.id,m]) || []);
  const changed=JSON.stringify(row);
  function month(index,day){
    if(!before || !after)return index;
    const old=before[index-1];
    if(!old)return index;
    const target=monthIndex.get(old.id);
    if(!target){report(old.name+'仍在使用，先改月份');return index;}
    if(day>target.days && day<=old.days)report(old.name+'第 '+day+' 日超出新的 '+target.days+' 天');
    return target.index;
  }
  function point(p){
    if(p?.month)p.month=month(p.month,p.day);
  }
  function range(calendar){
    point(calendar?.start);point(calendar?.end);
    for(const r of calendar?.additionalDates || [])range(r);
  }
  function condition(c){
    if(!c)return;
    for(const key of c.seasons || []){
      const id=calendarSeasonKey(key);
      const old=calendarSeasons(oldSpec).find(s=>s.id===id);
      if(!old)continue;
      if(!calendarSeasons(spec).some(s=>s.id===id))report('仍在用「'+old.name+'」，请先改季节条件');
      else if(before && after){
        const members=months=>months.filter(m=>calendarSeasonKey(m.season)===id).map(m=>m.id).sort();
        if(!same(members(before),members(after)))changedSeason();
      }
    }
    if(c.months?.length){
      for(const m of c.months)for(const day of c.daysOfMonth || [])month(m,day);
      c.months=c.months.map(m=>month(m));
      if(seasonConditionMonths(c,spec)?.length===0)report('所选月份与季节不再重叠，请先改条件');
    }else if(before && after && c.daysOfMonth?.length){
      const max=Math.max(...after.map(m=>m.days));
      for(const d of c.daysOfMonth)if(d>max)report('新的月表没有第 '+d+' 日');
    }
    for(const key of ['startDate','endDate']){
      if(!c[key])continue;
      const [m,d]=c[key].split('-').map(Number);
      const next=month(m,d);
      if(next!==m)c[key]=pad(next)+'-'+pad(d);
    }
    for(const [field,collection] of [['weatherTypes','customWeathers'],['periodIds','customPeriods']]){
      for(const key of c[field] || []){
        const old=oldSpec[collection]?.find(m=>m.id===key);
        if(old && !spec[collection]?.some(m=>m.id===key))report('仍在用「'+old.name+'」，请先改条件');
      }
    }
    if(c.weekdays?.length && spec.weekMode==='custom_cycle'){
      c.weekdays=c.weekdays.map(i=>{
        const old=oldSpec.weekMode==='custom_cycle' && oldSpec.weekNames?.[i];
        if(old && spec.weekNames.includes(old))return spec.weekNames.indexOf(old);
        if(i>=spec.weekNames.length || old && spec.weekNames.length!==oldSpec.weekNames.length)
          report('仍在用'+(old?'「'+old+'」':'第 '+(i+1)+' 个循环日')+'，请先改条件');
        return i;
      });
    }
  }
  condition(row.conditions);
  condition(row.subjectConditions);
  condition(row.eventPreview);
  range(row.calendar);range(row.subjectCalendar);
  const plan=row.eventPreview?.planning;
  condition(plan);
  for(const r of plan?.dates || [])range(r);
  if(shifted && row.calendar?.solarTerm)report('请先确认节气日期');
  return changed!==JSON.stringify(row);
}

// LJ-R77-CALENDAR-CHANGE: resolve references before writing. Month identity follows its row, not a slot number.
export function prepareCalendarChange(data,raw={},next,personal={}){
  const problems=new Set(),affected=new Set(),notes=new Set();
  let placeExclusiveEntries;
  function inspect(oldSpec,spec,key,scope){
    const linked=bindings(next).has(key);
    const old=oldSpec || {};
    if(linked || next.calendarByRealm?.[key]){
      (next.calendarByRealm ||= {})[key]=structuredClone(spec || old);
    }
    if(!spec && linked)notes.add('其他地区继续共用原历法');
    const scan=(row,name,local)=>{
      if(!usesCalendar(row,old))return;
      const owner=row.realmId || data.materialLibrary?.fragments?.[row.id]?.realmId ||
        data.materialLibrary?.categories?.[row.categoryId]?.realmId || local.realmId;
      if(owner!==key)return;
      if(!spec){
        if(row.realmId || row.categoryId && data.materialLibrary?.fragments?.[row.id]?.realmId) {
          affected.add(name);
          notes.add('原历法的资料保留，切换后只在相同历法的地点带出');
        }else if(old.months?.length || old.cycleMode==='seasonal' || old.customPeriods?.length || old.customWeathers?.length){
          problems.add(name+' · 请先调整当地条件，再撤去历法');
        }
        return;
      }
      if(!same(old,spec) && (old.months?.length && !spec.months?.length || old.cycleMode==='seasonal' && spec.cycleMode!=='seasonal')){
        problems.add(name+' · 仍在用原历法，请先调整条件');
        return;
      }
      if(visitConditions(row,old,spec,message=>problems.add(name+' · '+message),()=>{
        affected.add(name);
        notes.add('按季节设置的资料会跟随新的月份分配');
      })){
        affected.add(name);
        notes.add('已有条件随原来的月份或循环日一起移动');
      }
      if([row.conditions,row.subjectConditions].some(c=>c?.weekdays?.length) && spec.weekMode!==old.weekMode){
        affected.add(name);
        notes.add(['none','ten_day_xun'].includes(spec.weekMode)?'当地不再按星期筛选':'当地星期限制按新的周制判断');
      }
    };
    const board=resolveWorldCalendar(data);
    for(const row of rows(next.categories))scan(row,row.name || data.materialLibrary?.categories?.[row.id]?.name || '分类',board);
    for(const row of rows(next.fragments)){
      const source=data.materialLibrary?.fragments?.[row.id];
      const local=row.realmId || source?.realmId ? board : resolveWorldCalendar(data,source?.regionId || row.regionId);
      const name=row.sliceLabel || row.title || source?.title || row.subjectName || '词条';
      scan(row,name,local);
    }
    if(personal.placeExclusiveEntries){
      placeExclusiveEntries ||= structuredClone(personal.placeExclusiveEntries);
      for(const [id,entries] of Object.entries(placeExclusiveEntries)){
        const local=resolveWorldCalendar(data,id);
        if(local.realmId!==key)continue;
        for(const row of entries)if(!row.withdrawn)scan(row,calendarScopePath(data,id)+' · '+(row.title || '地点专属片'),local);
      }
    }
  }
  const ids=new Set(['',...Object.keys(raw.regions || {}),...Object.keys(next.regions || {})]);
  const changed=[...ids].filter(id=>!same(ruleAt(raw,id),ruleAt(next,id)));
  const regions={...data.materialLibrary?.regions};
  for(const id of changed)if(id)
    regions[id]={...regions[id],...next.regions?.[id],id,realmOverride:ruleAt(next,id)};
  const updated={...data,materialLibrary:{...data.materialLibrary,regions,boardRealmOverride:next.boardRealmOverride,
    calendarByRealm:next.calendarByRealm}};
  if(changed.some(id=>{
    const a=ruleAt(raw,id),b=ruleAt(next,id);
    return ruleKey(a)!==ruleKey(b) || !same(a?.worldCalendar,b?.worldCalendar);
  }))retainPersonalMaterialCalendars(next,data,updated);
  for(const id of changed){
    const before=ruleAt(raw,id),after=ruleAt(next,id);
    const oldSpec=namedSpec(before),spec=namedSpec(after);
    const key=ruleKey(before) || resolveWorldCalendar(data,id || null).realmId;
    const target=ruleKey(after) || 'gregorian';
    if(oldSpec && key!=='gregorian' && !same(oldSpec,spec))inspect(oldSpec,key===target?spec:null,key,id);
    if(spec && target!=='gregorian'){
      const existing=rows(next.regions).find(row=>row.id!==id && namedSpec(row.realmOverride) && ruleKey(row.realmOverride)===target);
      if(existing || id && namedSpec(next.boardRealmOverride) && ruleKey(next.boardRealmOverride)===target)
        problems.add('已有其他地区使用相同标识。请选共用历法，或留空自动生成。');
      const kept=registeredWorldCalendars(data).get(target);
      if(kept && !oldSpec && !same(kept,spec))inspect(kept,spec,target,id);
      if(next.calendarByRealm?.[target])next.calendarByRealm[target]=structuredClone(spec);
    }
  }
  releaseUnusedCalendars(next);
  const lightScopes=[...ids].filter(id=>ruleAt(next,id)?.daylightRules?.length);
  const seasonalPlaces=Object.entries(personal.placeExclusiveEntries || {}).filter(([,entries])=>
    entries.some(row=>!row.withdrawn && !row.realmId && row.conditions?.seasons?.length));
  if(lightScopes.length || seasonalPlaces.length){
    updated.materialLibrary.calendarByRealm=next.calendarByRealm;
    for(const [id,entries] of seasonalPlaces){
      const old=resolveWorldCalendar(data,id),local=resolveWorldCalendar(updated,id);
      if(old.realmId===local.realmId)continue;
      const before=calendarSeasons(old.calendarSpec),after=calendarSeasons(local.calendarSpec);
      for(const row of entries){
        const c=row.conditions;
        if(row.withdrawn || row.realmId || !c?.seasons?.length)continue;
        const missing=before.find(s=>c.seasons.includes(s.id) && !after.some(t=>s.id===t.id));
        const reason=missing?'新历法没有「'+missing.name+'」':
          seasonConditionMonths(c,local.calendarSpec)?.length===0?'所选月份与季节不再重叠':'';
        if(reason)problems.add(calendarScopePath(data,id)+' · '+(row.title || '地点专属片')+' · '+reason+'，请先改条件');
      }
    }
    for(const id of lightScopes){
      const scope=id || null;
      const before=lightCalendarTargets(resolveWorldCalendar(data,scope).calendarSpec);
      const after=lightCalendarTargets(resolveWorldCalendar(updated,scope).calendarSpec);
      for(const rule of ruleAt(next,id).daylightRules)for(const kind of ['monthIds','seasons']){
        for(const key of rule[kind] || []){
          const old=before[kind].find(item=>item.id===key);
          if(old && !after[kind].some(item=>item.id===key))
            problems.add(calendarScopePath(data,scope)+' · 日照仍在用「'+old.name+'」，请先修改日照例外');
        }
      }
    }
  }
  return {problems:[...problems],notice:[...notes].join('。'),affected:[...affected],
    ...(!same(placeExclusiveEntries,personal.placeExclusiveEntries) && placeExclusiveEntries && {placeExclusiveEntries})};
}

export function calendarChangeImpact(data,raw={},changes,personal={}){
  const next=structuredClone(raw);
  for(const [id,rule] of changes){
    if(id){
      next.regions ||= {};
      next.regions[id]={...next.regions[id],id,realmOverride:rule || undefined};
    }else next.boardRealmOverride=rule || undefined;
  }
  return prepareCalendarChange(data,raw,next,personal);
}
