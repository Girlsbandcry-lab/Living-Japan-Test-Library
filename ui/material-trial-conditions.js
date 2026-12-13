import {calendarDateAt,calendarDayNumber,calendarMonthDays,calendarMonthPart,calendarPartRange,calendarWeekday} from '../src/material-calendar-axis.js';
import {clock,daylightMismatchText,evaluateConditionWindow,localDayPeriods,matchesWeatherType} from '../src/material-conditions.js';
import {evaluateMaterialWindow,eventOccurrence,supersededCalendarEvents} from '../src/material-leaf-import.js';
import {calendarSeasonKey,daylightCalendarDate,daylightFor,fixedDaylightAnchors,fixedDaylightPeriods} from '../src/realm-daylight.js';
import {calendarSeasons} from '../src/calendar-seasons.js';
import {ordinaryWeather} from '../src/calendar-sandbox.js';
import {subjectScopeParent} from '../src/environment-directory.js';
import {inheritedTransition} from './material-editor-settings.js';

const pad=value=>String(value).padStart(2,'0');
const hhmm=minutes=>pad(Math.floor(minutes/60))+':'+pad(minutes%60);

export function trialTransitionMinutes(layer,f,library){
  if(layer!=='TN' || f.environmentRole==='base')return 0;
  return f.transitionMinutes ?? inheritedTransition(library?.categories,subjectScopeParent(f));
}

// LJ-R62-TRIAL-CONDITIONS: propose a real occurrence without changing any activation rule.
function* dates(fragment,live,spec,preferCurrent,searchLight) {
  if(preferCurrent && (live.date?.month || live.date?.season || live.weekday))yield live.date || null;
  const c={...fragment.subjectConditions,...fragment.conditions}, cal=fragment.calendar || {}, plan=fragment.eventPreview?.planning;
  const start=cal.start || plan?.dates?.[0]?.start || {};
  if(spec?.cycleMode==='seasonal') {
    if(!searchLight && !c.seasons?.length && !cal.dayPart && !cal.timeWindows?.length && !fragment.subjectCalendar?.dayPart && !fragment.subjectCalendar?.timeWindows?.length)yield null;
    else for(const {id} of calendarSeasons(spec))if(!c.seasons?.length || c.seasons.includes(id))yield {season:id};
    return;
  }
  const solar=Boolean(cal.dayPart || cal.timeWindows?.length || fragment.subjectCalendar?.dayPart || fragment.subjectCalendar?.timeWindows?.length);
  const [fromMonth,fromDay]=String(c.startDate || '').split('-').map(Number);
  const fixedMonth=start.month || c.months?.[0] || fromMonth || plan?.months?.[0];
  const dated=fixedMonth || c.monthParts?.length || c.daysOfMonth?.length || c.weekdays?.length ||
    c.seasons?.length || plan?.weekdays?.length || plan?.yearCycle || fragment.eventPreview?.requiresYear;
  if(!dated && (!solar || live.date?.month)) {
    if(!searchLight || live.date)yield null;
    if(!searchLight)return;
  }
  const month=fixedMonth || live.date?.month || 1;
  const year=live.date?.year || (spec?.months?.length?1:new Date().getFullYear());
  const last=calendarMonthDays(year,month,spec);
  if(!last)return;
  const day=start.day || c.daysOfMonth?.[0] || fromDay || calendarPartRange(c.monthParts?.[0],year,month,spec)?.[0] || 1;
  const point=y=>calendarDayNumber({year:y,month,day:day===-1?calendarMonthDays(y,month,spec):day},spec);
  const first=point(year) ?? calendarDayNumber({year,month,day:1},spec);
  const lead=fragment.eventPreview?.leadOnly?cal.leadDays || 0:0;
  const length=calendarDayNumber({year:year+1,month:1,day:1},spec)-calendarDayNumber({year,month:1,day:1},spec);
  for(let i=0;i<length;i++)yield calendarDateAt(first-lead+i,spec);
  // A year cycle, leap date or era-specific holiday can exclude the entire story year.
  if(!spec && start.month && !start.ordinal) {
    for(let step=1;step<=12;step++)for(const y of [year+step,year-step]) {
      const value=point(y);
      if(value!==null)yield calendarDateAt(value-lead,spec);
    }
  }
}

function trialTimes(fragment,date,light,spec,segments,at) {
  const gates=[fragment.conditions,fragment.subjectConditions].filter(Boolean);
  const calendars=[fragment.calendar,fragment.subjectCalendar].filter(Boolean);
  const times=new Set();
  if(Number.isInteger(at?.minutes))times.add(hhmm(at.minutes));
  if(fragment.eventPreview?.startTime)times.add(fragment.eventPreview.startTime);
  for(const c of gates)if(c.startTime)times.add(c.startTime);
  if(fragment.trialTransition>0 && fragment.conditions?.startTime){
    const first=clock(fragment.conditions.startTime);
    times.add(hhmm((first+1440-Math.min(1439,fragment.trialTransition))%1440));
  }
  for(const p of spec?.customPeriods || [])if(gates.some(c=>c.periodIds?.includes(p.id)) && p.startTime)times.add(p.startTime);
  for(const cal of calendars)if(cal.dayPart)times.add(cal.dayPart==='night'?'21:00':'12:00');
  if(calendars.some(cal=>cal.dayPart || cal.timeWindows?.length)) {
    const d=daylightCalendarDate(date,spec,light.profile);
    const day=d?.day || 15;
    const anchors=fixedDaylightAnchors(light) || segments.find(s=>Number(s.month)===d?.month && (s.dayStart==null || day>=s.dayStart) && (s.dayEnd==null || day<=s.dayEnd))?.anchors;
    const periods=fixedDaylightPeriods(light) || localDayPeriods(anchors);
    for(const window of calendars.flatMap(cal=>cal.timeWindows || [])) {
      const first=periods?.[window.from]?.[0];
      if(first!=null)times.add(hhmm(first));
    }
    for(const anchor of Object.values(anchors || {}))times.add(anchor);
    if(!anchors)for(let minutes=0;minutes<1440;minutes+=30)times.add(hhmm(minutes));
  }
  if(!times.size)times.add(null);
  return times;
}

export function suggestedConditions(...args) {
  const {state,...conditions}=suggestedScene(...args);
  return conditions;
}

export function suggestedScene(fragment,live={},spec,calendarSegments=[],hasKeyword=false,officialIds,venueOrAttached,{preferCurrent=false,realmId,daylightProfile,daylightRules}={}) {
  // LJ-R75-LIVE-TRIAL: try the story values first, through the same checks as generated examples.
  const source=live.realmId || live.calendarSpec?.realmId || (live.calendarSpec?.months || live.calendarSpec?.cycleMode==='seasonal' ? live.calendarSpec : 'gregorian');
  const target=realmId || spec?.realmId || (spec?.months || spec?.cycleMode==='seasonal' ? spec : 'gregorian');
  if(source!==target){live={};preferCurrent=false;}
  const c=fragment.conditions || {},preview=fragment.eventPreview;
  const subject=fragment.subjectConditions || {};
  const gates=[c.weatherTypes,subject.weatherTypes].filter(types=>types?.length);
  const fits=type=>gates.every(types=>matchesWeatherType(types,type,spec));
  const known=token=>spec?.customWeathers?.find(w=>w.id===token || w.name===token || w.aliases?.includes(token))?.id || (ordinaryWeather.has(token)?token:null);
  const weather=preferCurrent && live.weather?.type && fits(live.weather.type) ? live.weather.type : gates.flat().map(known).find(id=>id && fits(id));
  if(!weather && gates.some(types=>!types.some(known)))return {reason:'当地历法已没有所需天象，请检查天象条件'};
  if(gates.length && !weather)return {reason:'词条与切片的天象条件不相交'};
  const at=preferCurrent && (live.clockEndpoint ?? live.timeRange?.endPoint);
  const periods=spec?.customPeriods?.filter(p=>(!c.periodIds?.length || c.periodIds.includes(p.id)) &&
    (!subject.periodIds?.length || subject.periodIds.includes(p.id)));
  const namedPeriod=periods?.find(p=>p.id===at?.periodId && !p.startTime) ||
    (c.periodIds?.length || subject.periodIds?.length) && periods?.find(p=>!p.startTime);
  const profile=daylightProfile || live.daylightProfile || spec?.daylightProfile;
  const rules=daylightRules ?? (daylightProfile?undefined:live.daylightRules);
  const venue=venueOrAttached ?? Boolean(preview?.venueScopes?.length || preview?.placeNames?.length);
  let fallback,alternate,lightMiss;
  for(const date of dates(fragment,live,spec,preferCurrent,subject.daylightProfile && rules?.length)) {
    const current=date || live.date;
    const sameDate=preferCurrent && current===live.date;
    const season=calendarSeasonKey(current?.season || spec?.months?.[current?.month-1]?.season) || undefined;
    const state={calendarSpec:spec,daylightProfile:profile,daylightRules:rules,weather:weather?{type:weather}:live.weather,
      date:current && {...current,season,monthPart:current.monthPart ?? calendarMonthPart(current,spec)},
      ...(sameDate && {weekday:live.weekday}),
      effectiveWeekday:calendarWeekday(current,spec) ?? (sameDate?live.effectiveWeekday:null)};
    for(const time of trialTimes(fragment,current,daylightFor(state),spec,calendarSegments,at)) {
      const suggestion={date,time,weather,...(namedPeriod && {periodName:namedPeriod.name})};
      fallback ||= suggestion;
      const minutes=clock(time);
      state.clockEndpoint=minutes===null?live.clockEndpoint ?? live.timeRange?.endPoint:{minutes,hour:Math.floor(minutes/60),minute:minutes%60};
      if(namedPeriod)state.clockEndpoint={...state.clockEndpoint,periodId:namedPeriod.id};
      if(fragment.subjectConditions || fragment.subjectCalendar) {
        const gate=evaluateMaterialWindow({subjectConditions:subject,subjectCalendar:fragment.subjectCalendar},state,{calendarSegments});
        if(!gate.matched) {
          if(!lightMiss && gate.daylightMismatch && evaluateMaterialWindow({...fragment,subjectConditions:{...subject,daylightProfile:''}},
            state,{calendarSegments,transitionMinutes:fragment.trialTransition,allowPartialDate:false}).matched) lightMiss=gate.daylightMismatch;
          continue;
        }
      }
      if(fragment.calendar || preview) {
        const {phase,reason}=eventOccurrence(fragment,state,calendarSegments,{venue,keyword:hasKeyword});
        if(phase?.stage==='after' || phase?.stage==='before' && !preview?.leadOnly)continue;
        if(reason==='floating_session' && evaluateConditionWindow(c,state).matched)
          return {...suggestion,reason:'浮动会期还需要活动关键词'};
        if(reason && !(reason==='time_window_mismatch' && fragment.trialTransition>0 &&
          evaluateMaterialWindow(fragment,state,{calendarSegments,transitionMinutes:fragment.trialTransition}).matched))continue;
      } else if(!evaluateMaterialWindow({conditions:c},state,{transitionMinutes:fragment.trialTransition,allowPartialDate:false}).matched)continue;
      // A broader holiday may lose its opening date to a specific celebration.
      if(officialIds?.size && date?.day && supersededCalendarEvents(officialIds,date).has(fragment.officialEventSourceId || fragment.id)) {
        alternate ||= suggestion;
        break;
      }
      return {...suggestion,state};
    }
  }
  if(alternate)return {...alternate,reason:'同日有优先带出的其他活动'};
  if(lightMiss)return {...fallback,reason:daylightMismatchText(lightMiss)};
  const reason=preview?.leadOnly && !fragment.calendar?.leadDays?'还未设置预热天数':'未找到同时满足日期和时段的试算条件';
  return {...(fallback || {date:null,time:null,weather}),reason};
}
