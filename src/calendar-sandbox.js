import {calendarMonthDays,calendarMonthPart,calendarWeekday,calendarWeekLength} from './material-calendar-axis.js';
import {calendarSeasonKey} from './realm-daylight.js';
import {calendarSeasons} from './calendar-seasons.js';
import {structuredDateCandidates} from './story-calendar-tokens.js';
import {structuredClock} from './story-time-nodes.js';

export const ordinaryWeather=new Set(['clear','cloudy','breeze','rain','rainstorm','light_rain','steady_rain','heavy_rain',
  'snow','light_snow','heavy_snow','snow_cover','typhoon_approach','typhoon','post_typhoon','strong_wind','not_raining']);

export function selectedCalendarWeather(weather,spec){
  if(!weather || ordinaryWeather.has(weather.type))return weather || null;
  const local=spec?.customWeathers?.find(w=>w.id===weather.type);
  return local?{...weather,trigger:local.name}:null;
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
      clockEndpoint=structuredClock(period.name,spec)?.endPoint || null;
  }
  let weekday=calendarWeekLength(spec) && !input.weekday?.derivedFromDate ? input.weekday || null : null;
  const calculated=calendarWeekday(date,spec);
  if(calculated!=null){
    const label=spec?.weekNames?.[calculated] || '周'+'日一二三四五六'[calculated];
    weekday={exact:calculated,weekdays:[calculated],label,derivedFromDate:true};
  }
  if(date && weekday)Object.assign(date,{weekday:weekday.exact,weekdays:weekday.weekdays,weekdayDerived:!!weekday.derivedFromDate});
  const timeRange=clockEndpoint?{kind:'point',start:null,endPoint:clockEndpoint}:null;
  const weather=selectedCalendarWeather(input.weather,spec);
  const state={date,weekday,effectiveWeekday:weekday?.exact ?? null,timeRange,clockEndpoint,weather,
    ...(realm?.daylightRules && {daylightRules:realm.daylightRules}),
    ...(realm && {realmId,calendarBase:realm.calendarBase,calendarSpec:spec,daylightProfile:realm.daylightProfile,timeStasis:realm.timeStasis})};
  const sources={};
  for(const key of ['date','weekday','timeRange','weather'])if(state[key] && source)sources[key]=source;
  return {state,sources,spans:{}};
}
