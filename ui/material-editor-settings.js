import {esc} from './dom.js';
import {spatialPlaceTypeIndex} from '../src/spatial-place-types.js';
import {normalizeSearchText} from '../src/search-text.js';
import {fragmentConditionText} from './environment-condition-editor.js';
import {conditionBadge} from './material-labels.js';
import {calendarWeekChoices,validateConditions} from '../src/material-conditions.js';
import {calendarMonthDays} from '../src/material-calendar-axis.js';
import {calendarLabel} from '../src/calendar-scopes.js';
import {calendarSeasons,calendarSeasonLabel} from '../src/calendar-seasons.js';

export function worldName(ui) {
  const board=ui.bridge?.board || ui.engine.data.board;
  return board?.name || board?.title || ui.engine.data.boardName || (ui.engine.data.materialLibrary?.isolatedBoard ? '当前板块' : '日本');
}

export function calendarName(spec,calendarBase) {
  return spec?.name || (spec?.cycleMode==='seasonal' ? spec.seasonNames?.length?'季节历':'四季历' : calendarLabel(spec,calendarBase));
}

export function verifyCalendarMove(fragment,from,to) {
  if (!fragment) return;
  const c=fragment.conditions || {}, schedule=fragment.calendar, plan=fragment.eventPreview?.planning;
  const seasonal=to?.cycleMode==='seasonal';
  const nonGregorian=seasonal || to?.months?.length;
  if (nonGregorian && schedule?.japanSolarTerm) throw Error('自定历法不能按年推算节气日期');
  if (nonGregorian && plan?.yearCycle?.length) throw Error('自定历法不能使用原来的地支年份限制');
  if (seasonal && (c.months?.length || c.daysOfMonth?.length || c.monthParts?.length || c.startDate || schedule?.start || plan?.dates?.length || plan?.months?.length))
    throw Error(calendarName(to)+'不能使用月份或月日，请先调整原设置');
  for(const id of c.seasons || [])if(!calendarSeasons(to).some(row=>row.id===id))
    throw Error('新历法没有「'+calendarSeasonLabel(id,from)+'」，请先调整原设置');
  if ((c.weekdays?.length || plan?.weekdays?.length) && !calendarWeekChoices(to).length) throw Error('新历法不使用星期，请先调整原设置');
  const month=(spec,n)=>spec?.months?.[n-1]?.name || n+'月';
  for(const n of [...(c.months || []),...(plan?.months || [])]){
    if(month(from,n)!==month(to,n))throw Error('请先取消「'+month(from,n)+'」，换历后重新选择月份');
  }
  const weekday=(spec,n)=>calendarWeekChoices(spec).find(([i])=>i===n)?.[1];
  for(const n of [...(c.weekdays || []),...(plan?.weekdays || [])]){
    if(weekday(from,n)!==weekday(to,n))throw Error('请先取消「'+weekday(from,n)+'」，换历后重新选择日期');
  }
  if (c.periodIds?.some(id=>!to?.customPeriods?.some(row=>row.id===id))) throw Error('新历法没有原来的自定时段');
  for (const id of [...(c.weatherTypes || []),...(fragment.eventPreview?.weatherTypes || [])]) {
    const weather=from?.customWeathers?.find(row=>row.id===id);
    if (weather && !to?.customWeathers?.some(row=>row.id===id)) throw Error('新历法没有天象「'+weather.name+'」');
  }
  validateConditions(c,to);
  if (plan) validateConditions({months:plan.months,weekdays:plan.weekdays},to);
  for (const range of [schedule,...(schedule?.additionalDates || []),...(plan?.dates || [])]) {
    for (const date of [range?.start,range?.end]) {
      if (!date?.month) continue;
      const days=calendarMonthDays(2000,date.month,to);
      if (!days || date.day>days) throw Error('会期超出新历法的月日范围');
    }
  }
}

export function limitLabels(conditions,calendar,spec) {
  return fragmentConditionText(null,{regionId:'@any',conditions,calendar},{asParts:true,calendarSpec:spec})
    .filter(text=>!['不限地域','通用','不限时间和天气','不限地区、日期、时段和天气'].includes(text));
}

export function limitBadges(conditions,calendar,spec) {
  return limitLabels(conditions,calendar,spec).map(text=>conditionBadge(text,{conditions},spec)).join('');
}

export function inheritedTransition(categories,id) {
  for (let row=categories?.[id];row;row=categories[row.parentId]) {
    if (row.transitionMinutes!=null) return row.transitionMinutes;
  }
  return 0;
}

export function typeNames(lib,ids=[]) {
  return ids.map(id=>lib?.categories?.[id]?.name || '原场所类别未载入');
}

// LJ-R63-SCOPE · Match the real place hierarchy, independent of abbreviated names used for nearby lists.
export function venueTypeEditor(host,lib,initial=[],local=false) {
  const index=spatialPlaceTypeIndex(lib.categories), selected=new Set(initial);
  host.innerHTML='<label>适用场所类别（含下级）<input type="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="按场所名称或分类路径查找" data-type-query></label>'+
    '<input type="hidden" name="'+(local?'sliceVenueTypeIds':'venueTypeIds')+'"><div data-type-selected></div><div data-type-options hidden></div>';
  const input=host.querySelector('[data-type-query]'), value=host.querySelector('[type=hidden]');
  const list=host.querySelector('[data-type-options]'), chips=host.querySelector('[data-type-selected]');
  const path=row=>row.pathNames.join(' › ');
  function find() {
    const query=normalizeSearchText(input.value).trim().split(/\s+/u).filter(Boolean);
    const choices=index.rows.filter(row=>!selected.has(row.id) && query.every(word=>normalizeSearchText(path(row)).includes(word)));
    list.innerHTML=choices.slice(0,30).map(row=>'<button type="button" data-add-type="'+esc(row.id)+'">'+esc(path(row))+'</button>').join('') ||
      '<small>没有匹配的场所类别</small>';
    list.hidden=false;
  }
  function draw() {
    value.value=JSON.stringify([...selected]);
    chips.innerHTML=[...selected].map(id=>{
      const row=index.byId.get(id);
      return '<button type="button" data-remove-type="'+esc(id)+'" title="'+esc(row?path(row):id)+'">'+
        esc(row?.name || '原场所类别未载入')+' ×</button>';
    }).join('');
  }
  input.oninput=find;
  input.onfocus=find;
  input.onkeydown=event=>{
    if (event.key!=='Enter' || event.isComposing) return;
    event.preventDefault();
    if (list.children.length===1) list.querySelector('button')?.click();
  };
  host.onfocusout=event=>{if(!host.contains(event.relatedTarget))list.hidden=true;};
  host.onclick=event=>{
    const btn=event.target.closest('[data-add-type],[data-remove-type]');
    if(!btn)return;
    if(btn.dataset.addType) selected.add(btn.dataset.addType);
    else selected.delete(btn.dataset.removeType);
    input.value='';
    list.hidden=true;
    draw();
    value.dispatchEvent(new Event('input',{bubbles:true}));
  };
  draw();
  return ()=>[...selected];
}
