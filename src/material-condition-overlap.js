import {clock, weatherForGates, weatherId, monthDay} from './material-conditions.js';
import {calendarMonthDays,calendarMonthPart,calendarShift,calendarWeekLength} from './material-calendar-axis.js';
import {seasonConditionMonths} from './calendar-seasons.js';

// LJ-R75-CONDITIONS: compare only definite limits. A reference schedule or a missing weather reading is not a restriction.
function hours(rule,transition=0) {
  const a=clock(rule.startTime), b=clock(rule.endTime);
  if (a===null || b===null) return [[0,1439,0]];
  const rows=a<=b ? [[a,b,0]] : [[0,b,1],[a,1439,0]];
  const extra=Math.min(transition,(a-b+1439)%1440);
  if (extra>0) {
    const extend=(lo,hi)=>{
      if (lo<=hi) rows.push([lo,hi,0]);
      else rows.push([0,hi,0],[lo,1439,0]);
    };
    extend((a-extra+1440)%1440,(a+1439)%1440);
    extend((b+1)%1440,(b+extra)%1440);
  }
  return rows;
}

function clockText(n) {
  return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
}

function timeText(rows) {
  const ranges=[];
  for (const {from,to} of rows.sort((a,b)=>a.from-b.from)) {
    const last=ranges.at(-1);
    if (last && last[1]+1>=from) last[1]=Math.max(last[1],to);
    else ranges.push([from,to]);
  }
  if (ranges.length>1 && ranges[0][0]===0 && ranges.at(-1)[1]===1439) {
    ranges[0][0]=ranges.pop()[0];
  }
  return ranges.map(([from,to])=>from===to?clockText(from):clockText(from)+'–'+clockText(to)).join('、');
}

const dateFields=['months','monthParts','daysOfMonth','startDate'];
const hasDate=c=>dateFields.some(k=>c[k]?.length);
const shared=(a,b)=>!a?.length || !b?.length || a.some(v=>b.includes(v));
function includesDate(c,date,spec) {
  if (c.months?.length && !c.months.includes(date.month)) return false;
  if (c.daysOfMonth?.length && !c.daysOfMonth.includes(date.day)) return false;
  if (c.monthParts?.length && !c.monthParts.includes(calendarMonthPart(date,spec))) return false;
  if (!c.startDate || !c.endDate) return true;
  const start=monthDay(c.startDate,spec), end=monthDay(c.endDate,spec);
  if (start===null || end===null) return true;
  const point=monthDay(String(date.month).padStart(2,'0')+'-'+String(date.day).padStart(2,'0'),spec);
  return start<=end ? start<=point && point<=end : point>=start || point<=end;
}

// An after-midnight condition can refer to yesterday while the other refers to today.
function datesMeet(a,b,delta,spec) {
  if (!hasDate(a) || !hasDate(b)) return true;
  if (!delta) {
    if (dateFields.slice(0,3).some(k=>!shared(a[k],b[k]))) return false;
    if (!a.startDate && !b.startDate && dateFields.filter(k=>a[k]?.length || b[k]?.length).length<2) return true;
  }
  for (const year of (delta && !spec?.months?.length ? [2000,2001] : [2000])) {
    for (let month=1;month<=(spec?.months?.length || 12);month++) {
      if (a.months?.length && !a.months.includes(month)) continue;
      const last=calendarMonthDays(year,month,spec);
      for (let day=1;day<=last;day++) {
        const d={year,month,day};
        if (includesDate(a,d,spec) && includesDate(b,delta?calendarShift(d,delta,spec):d,spec)) return true;
      }
    }
  }
  return false;
}

export function materialConditionReview(parent,slice,spec,transition) {
  const a=parent || {}, b=slice || {};
  const ranges=[];
  const cycle=calendarWeekLength(spec);
  for (const [lo,hi,first] of hours(a)) for (const [low,high,second] of hours(b,transition)) {
    const from=Math.max(lo,low), to=Math.min(hi,high);
    if (from<=to) ranges.push({from,to,first,second});
  }
  if (!ranges.length) return {reason:'整条 '+a.startTime+'–'+a.endTime+' 与本片 '+b.startTime+'–'+b.endTime+' 不重叠，本片不会带出',
    shortReason:'两段时间不重叠，本片不会带出',field:clock(b.startTime)>clock(a.endTime)?'endTime':'startTime'};
  const onWeek=ranges.filter(({first,second})=>!cycle || shared(a.weekdays?.map(d=>(d+first-second+cycle)%cycle),b.weekdays));
  if (!onWeek.length) return {reason:'整条与本片的星期不重叠，本片不会带出',field:'weekdays'};
  const am=seasonConditionMonths(a,spec),bm=seasonConditionMonths(b,spec);
  const datedA=am?{...a,months:am}:a,datedB=bm?{...b,months:bm}:b;
  const onDate=onWeek.filter(({first,second})=>datesMeet(datedA,datedB,first-second,spec));
  if(am?.length===0 || bm?.length===0 || !onDate.length && (am || bm)){
    return {reason:'整条与本片的季节和日期不重叠，本片不会带出',field:bm?'seasons':dateFields.find(k=>b[k]?.length) || 'seasons'};
  }
  if (!onDate.length) {
    const which=!shared(a.months,b.months)?'月份':'日期';
    return {reason:'整条与本片的'+which+'不重叠，本片不会带出',
      field:dateFields.find(k=>!shared(a[k],b[k]) && k!=='startDate') || dateFields.find(k=>a[k]?.length)};
  }
  if (!am && !bm && !shared(a.seasons,b.seasons)) return {reason:'整条与本片的季节不重叠，本片不会带出',field:'seasons'};
  const gates=[a.weatherTypes,b.weatherTypes].filter(types=>types?.length);
  const excluded=[...(a.excludedWeatherTypes || []),...(b.excludedWeatherTypes || [])];
  if(gates.some(types=>!types.some(id=>weatherId(id,spec))))return {reason:'当前历法没有所需天象，请重新选择',field:'weatherTypes'};
  if(gates.length && (excluded.length || gates.length>1) && !weatherForGates(gates,spec,gates.flat(),undefined,excluded)) {
    if(excluded.length && weatherForGates(gates,spec))return {reason:'所需天气都被排除，本片不会带出',field:b.excludedWeatherTypes?.length?'excludedWeatherTypes':'weatherTypes'};
    return {reason:'整条与本片的天气不重叠，本片不会带出',field:'weatherTypes'};
  }
  return {reason:'',time:a.startTime || b.startTime?timeText(onDate):''};
}

export function materialConditionConflict(parent,slice,spec,transition) {
  return materialConditionReview(parent,slice,spec,transition).reason;
}
