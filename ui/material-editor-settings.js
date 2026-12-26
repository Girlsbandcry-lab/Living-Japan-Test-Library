import { boardDetails } from '../src/board-presentation.js';
import {presentChoiceSheet} from './material-choice-sheet.js';
import {bringIntoEditor} from './material-condition-fields.js';
import {showChange} from './guide-feedback.js';
import {esc} from './dom.js';
import {spatialPlaceTypeIndex} from '../src/spatial-place-types.js';
import {materialNumber,parseMaterialNumberQuery} from '../src/material-numbers.js';
import {normalizeSearchText} from '../src/search-text.js';
import {fragmentConditionText} from './environment-condition-editor.js';
import {conditionBadge} from './material-labels.js';
import {calendarWeather} from '../src/gregorian-preset.js';
import {calendarWeekChoices,validateConditions} from '../src/material-conditions.js';
import {calendarMonthDays} from '../src/material-calendar-axis.js';
import {calendarLabel,calendarPresetTitle} from '../src/calendar-scopes.js';
import {calendarSeasons,calendarSeasonLabel} from '../src/calendar-seasons.js';

export function worldName(ui) {
  const board=ui.bridge?.board || ui.engine.data.board;
  return boardDetails(board||{}).name || board?.title || ui.engine.data.boardName || (ui.engine.data.materialLibrary?.isolatedBoard ? '当前板块' : boardDetails({id:'japan'}).name);
}

export function calendarChoiceName(choice) {
  if(choice?.missingRegion)return '地区组合未匹配';
  if(choice?.missingCalendar)return calendarPresetTitle(choice);
  return calendarName(choice?.calendarSpec,choice?.calendarBase,choice?.realmId);
}

export function calendarName(spec,calendarBase,realmId) {
  if(calendarBase==='free' && !spec?.name && !spec?.months?.length && !spec?.cycleMode)return '随剧情';
  const title=calendarPresetTitle({calendarSpec:spec,calendarBase,realmId});
  if(title===realmId)return title;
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
    const weather=calendarWeather(id,from),next=calendarWeather(id,to);
    if (!weather || !next || next.id!==weather.id || next.name!==weather.name)
      throw Error(weather?'新历法没有对应的天象「'+weather.name+'」，请先调整原设置':'原天象已停用，请先取消这项条件');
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

// LJ-VENUE-TYPE-NUMBER · 编辑、详情和诊断都用短号区分同名场所类别。
function typeName(lib,index,row) {
  if(!row)return '原场所类别未载入';
  return index.duplicateNames.has(row.name)?row.name+' · '+materialNumber(lib,row,'C'):row.name;
}

export function typeNames(lib,ids=[]) {
  if(!ids.length)return [];
  const index=spatialPlaceTypeIndex(lib?.categories);
  return ids.map(id=>typeName(lib,index,index.byId.get(id)));
}

// LJ-R63-SCOPE · Match the real place hierarchy, independent of abbreviated names used for nearby lists.
export function venueTypeEditor(host,lib,initial=[],local=false) {
  const index=spatialPlaceTypeIndex(lib.categories), selected=new Set(initial);
  host.innerHTML='<button type="button" data-pick-types aria-haspopup="dialog">＋场所类别（含下级）</button>'+
    '<input type="hidden" name="'+(local?'sliceVenueTypeIds':'venueTypeIds')+'"><div data-type-selected></div>'+
    '<dialog class="lj-me-choice-sheet" aria-label="适用场所类别"><header><strong>适用场所类别</strong><small>含下级</small><button type="button" data-close-types>收起 ×</button></header>'+
    '<input type="search" aria-label="搜索场所类别" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="搜索名称、分类路径或短号" data-type-query>'+
    '<div data-type-options></div></dialog>';
  const sheet=host.querySelector('dialog'), open=host.querySelector('[data-pick-types]');
  const input=host.querySelector('[data-type-query]'), value=host.querySelector('[type=hidden]');
  const list=host.querySelector('[data-type-options]'), chips=host.querySelector('[data-type-selected]');
  const path=row=>row.pathNames.join(' › ');
  function find() {
    const number=parseMaterialNumberQuery(input.value);
    const query=normalizeSearchText(input.value).trim().split(/\s+/u).filter(Boolean);
    const choices=index.rows.filter(row=>!selected.has(row.id) && (number ? materialNumber(lib,row,'C')===number :
      query.every(word=>normalizeSearchText(path(row)).includes(word))));
    list.innerHTML=choices.slice(0,30).map(row=>'<button type="button" data-add-type="'+esc(row.id)+'">'+esc(typeName(lib,index,row))+
      (row.pathNames.length>1?'<small>'+esc(row.pathNames.slice(0,-1).join(' › '))+'</small>':'')+'</button>').join('') ||
      '<small>没有匹配的场所类别</small>';
    list.scrollTop=0;
  }
  function draw() {
    value.value=JSON.stringify([...selected]);
    sheet.querySelector('header small').textContent=selected.size?'含下级 · 已选 '+selected.size+' 类':'含下级';
    chips.innerHTML=[...selected].map(id=>{
      const row=index.byId.get(id);
      return '<button type="button" data-remove-type="'+esc(id)+'" title="'+esc(row?path(row):id)+'">'+
        esc(typeName(lib,index,row))+' ×</button>';
    }).join('');
  }
  input.oninput=event=>{event.stopPropagation();find();};
  input.onchange=event=>event.stopPropagation();
  let original,scroll,offset;
  open.onclick=()=>{
    original=new Set(selected);
    scroll=host.closest('.lj-me-scroll');
    offset=scroll?.scrollTop;
    input.value='';find();
    list.before(chips);
    presentChoiceSheet(sheet);
    input.focus();
  };
  function close(){
    sheet.close();sheet.before(chips);
    if(scroll)scroll.scrollTop=offset;
    open.focus({preventScroll:true});
    const added=[...chips.children].filter(chip=>!original.has(chip.dataset.removeType));
    if(added.length || original.size!==selected.size){
      const target=added.at(-1) || open;
      bringIntoEditor(target);showChange(target);
    }
  }
  sheet.querySelector('[data-close-types]').onclick=close;
  sheet.oncancel=event=>{event.preventDefault();close();};
  input.onkeydown=event=>{
    if (event.key!=='Enter' || event.isComposing) return;
    event.preventDefault();
    if (list.children.length===1) list.querySelector('button')?.click();
  };
  host.onclick=event=>{
    const btn=event.target.closest('[data-add-type],[data-remove-type]');
    if(!btn)return;
    if(btn.dataset.addType) selected.add(btn.dataset.addType);
    else selected.delete(btn.dataset.removeType);
    input.value='';
    draw();
    if(sheet.open){find();input.focus({preventScroll:true});showChange(sheet.querySelector('header small'));}
    else open.focus({preventScroll:true});
    value.dispatchEvent(new Event('input',{bubbles:true}));
  };
  draw();
  return ()=>[...selected];
}
