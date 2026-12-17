import {calendarMonthDays,calendarMonthPart,calendarWeekday,calendarWeekLength} from './material-calendar-axis.js';
import {calendarSeasonKey} from './realm-daylight.js';
import {calendarSeasons,calendarSeasonLabel} from './calendar-seasons.js';
import {structuredDateCandidates} from './story-calendar-tokens.js';
import {periodEndpoint} from './story-time-nodes.js';
import {builtinWeather,gregorianPreset,weatherLabels,weatherCalendar,calendarWeatherLabels} from './gregorian-preset.js';
import {weatherStateForIds,weatherTypeIds} from './material-conditions.js';
import {createRealmSceneReader} from './story-realm-scene.js';
import {movedWeekday} from './world-calendar.js';

export const ordinaryWeather=new Set(gregorianPreset.weather.map(row=>row.id));

// LJ-PILOT-REALM-TRIAL · 试句、附近名单和最终选片共用草稿历法，手工选择的时刻优先。
export function calendarSceneReader(data,reader,projection,focus){
  if(!projection)return reader;
  if(!focus)return entries=>({entries,realm:projection.realm});
  return createRealmSceneReader({...data,materialLibrary:projection.library});
}

// LJ-WEATHER-TRIAL · 换时刻沿用整组天气，手选天气只保留新选项。
export function selectedCalendarWeather(weather,spec,labels=weatherLabels){
  const ids=weatherTypeIds(weather,spec);
  if(!ids.length)return null;
  const names=calendarWeatherLabels(spec,labels);
  const selected=weatherStateForIds(ids,spec);
  return selected?{...selected,trigger:weatherTypeIds(selected,spec).map(id=>names.get(id)).join(' · ')}:null;
}

// LJ-TRIAL-SELECTION · 先按号重读日历选择，再组装试句。直接输入的原句不在这里重写。
export function refreshTrialSelection(request,realm,labels=weatherLabels){
  if(request?.placeText==null || !request.state || !realm)return;
  const {state}=calendarSandboxTime(request.state,realm);
  const {date,weekday,clockEndpoint:at,calendarSpec:spec}=state;
  const periodName=at?.periodId && spec?.customPeriods?.find(row=>row.id===at.periodId)?.name;
  if(periodName)state.periodName=periodName;
  const pad=n=>String(n).padStart(2,'0');
  const stamp=date && [date.year?date.year+'年':'',date.month?(spec?.months?.[date.month-1]?.name || date.month+'月'):calendarSeasonLabel(date.season,spec),
    date.day?date.day+'日':['上旬','中旬','下旬'][date.monthPart]].join('');
  const time=Number.isInteger(at?.hour)?pad(at.hour)+':'+pad(at.minute):'';
  request.timeText=[stamp,!date?.year && weekday?.label,time,periodName].filter(Boolean).join(' ');
  const sky=weatherCalendar(realm);
  const weather=realm.missingCalendar ? null : selectedCalendarWeather(state.weather,sky,labels);
  const word=weather?.type==='not_raining' && builtinWeather(weather.type,sky) && weatherTypeIds(weather,sky).length===1?'雨停了':weather?.trigger;
  request.state={...state,weather};
  request.weather=weather;
  request.text=[request.timeText,word,request.placeText].filter(Boolean).join(' ');
}

// LJ-R79-SEASON-TRIAL: a season has candidate months in the current calendar, never a selected date.
export function trialSeasonDate(input,spec){
  if(!input?.season)return null;
  if(spec?.cycleMode==='seasonal'){
    const key=calendarSeasonKey(input.season);
    return calendarSeasons(spec).some(row=>row.id===key)?{year:null,season:key,precision:'season'}:null;
  }
  if(!spec?.months?.length || input.month!=null)return null;
  const mark=structuredDateCandidates(input.season,spec).find(row=>row.precision==='season' && row.raw===input.season);
  if(!mark)return null;
  return {year:input.year ?? null,month:null,day:null,monthPart:null,precision:'season',season:mark.season,months:[...mark.months]};
}

function localDate(input,spec,prior){
  if(!input)return null;
  if(spec?.cycleMode==='seasonal' || input.month==null)return trialSeasonDate(input,spec);
  const {year=null,day=null}=input;
  const id=prior?.months?.[input.month-1]?.id;
  const month=id?spec?.months?.find(m=>m.id===id)?.index:input.month;
  if(!calendarMonthDays(year,month,spec) || day!=null && (day<1 || day>calendarMonthDays(year,month,spec)))return null;
  const season=spec?.months?.[month-1]?.season;
  const monthPart=day==null ? input.monthPart ?? null : calendarMonthPart({year,month,day},spec);
  return {year,month,day,monthPart,precision:day!=null?'day':monthPart!=null?'month_part':'month',...(season && {season})};
}

// LJ-R77-SANDBOX: only the selected fields supply time. The text still supplies place and trigger words.
export function calendarSandboxTime(selection,realm,source){
  const spec=realm?.calendarSpec,realmId=realm?.realmId || 'gregorian';
  const input=selection.realmId && selection.realmId!==realmId ? {} : selection;
  const date=localDate(input.date,spec,input.calendarSpec);
  let clockEndpoint=input.clockEndpoint || null;
  if(clockEndpoint?.periodId){
    const period=spec?.customPeriods?.find(p=>p.id===clockEndpoint.periodId);
    if(!period)clockEndpoint=null;
    else if(!Number.isInteger(clockEndpoint.minutes) || clockEndpoint.precision==='period')
      clockEndpoint=periodEndpoint(period);
  }
  let weekday=calendarWeekLength(spec) && !input.weekday?.derivedFromDate ? input.weekday || null : null;
  if(weekday && input.calendarSpec && (spec?.weekMode==='custom_cycle' || input.calendarSpec.weekMode==='custom_cycle')){
    const exact=movedWeekday(weekday.exact,input.calendarSpec,spec);
    weekday=exact<0?null:{exact,weekdays:[exact],label:spec.weekNames[exact]};
  }
  const calculated=calendarWeekday(date,spec);
  if(calculated!=null){
    const label=spec?.weekNames?.[calculated] || '周'+'日一二三四五六'[calculated];
    weekday={exact:calculated,weekdays:[calculated],label,derivedFromDate:true};
  }
  if(date && weekday)Object.assign(date,{weekday:weekday.exact,weekdays:weekday.weekdays,weekdayDerived:!!weekday.derivedFromDate});
  const timeRange=clockEndpoint?{kind:'point',start:null,endPoint:clockEndpoint}:null;
  const weather=selectedCalendarWeather(input.weather,weatherCalendar(realm));
  const state={date,weekday,effectiveWeekday:weekday?.exact ?? null,timeRange,clockEndpoint,weather,
    ...(realm?.missingCalendar && {missingCalendar:true}),
    ...(realm?.daylightRules && {daylightRules:realm.daylightRules}),
    ...(realm && {realmId,calendarBase:realm.calendarBase,calendarSpec:spec,daylightProfile:realm.daylightProfile,timeStasis:realm.timeStasis})};
  const sources={};
  for(const key of ['date','weekday','timeRange','weather'])if(state[key] && source)sources[key]=source;
  return {state,sources,spans:{}};
}
