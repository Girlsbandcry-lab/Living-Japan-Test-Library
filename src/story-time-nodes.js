import { dateCandidates, weekdayCandidates, weekdayNames, parseCalendarNumberToken } from './story-calendar-tokens.js';
import {gregorianPreset,gregorianPeriodAt} from './gregorian-preset.js';
export { parseCalendarNumberToken, yearToken, writtenDate, writtenMonth } from './story-calendar-tokens.js';

export function storyDatesIn(value, limit = Infinity) {
  const text=String(value||'');
  const dates=dateCandidates(text).filter(date=>date.day);
  const weekdays=weekdayCandidates(text,dates).filter(day=>day.exact!=null);
  const marks=dates.map(date=>Object.assign([date.raw,date.year==null?undefined:String(date.year),String(date.month),String(date.day)],{index:date.index}));
  const adjacent=/^[\s|｜・，,（(）)]*$/u;
  let cursor=0;
  for(const weekday of weekdays) {
    while(cursor<dates.length && dates[cursor].index<=weekday.index) cursor++;
    const previous=dates[cursor-1], next=dates[cursor];
    if(previous && (weekday.index<previous.end || adjacent.test(text.slice(previous.end,weekday.index)))) {
      marks[cursor-1].weekday=weekday.exact;
    } else if(next && adjacent.test(text.slice(weekday.end,next.index))) {
      marks[cursor].weekday=weekday.exact;
    } else {
      marks.push(Object.assign([weekday.raw,undefined,undefined,undefined,'日一二三四五六'[weekday.exact]],{index:weekday.index,weekday:weekday.exact}));
    }
  }
  return marks.sort((a,b)=>a.index-b.index).slice(0,limit);
}
function calendar(year, month, day) {
  const date = new Date(0);
  date.setUTCFullYear(year, month-1, day);
  return date.getUTCMonth()===month-1 && date.getUTCDate()===day ? date : null;
}
// LJ-R34-NIGHT-CLOCK: use civil days for 24–29h timestamps, leaving business-night attribution to the condition window.
export function nextCalendarDay(year, month, day) {
  const next = calendar(year ?? 2000, month, day);
  if (next) next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

// LJ-R7-MONTAGE: keep the whole natural clause with its date, including a date written at the end.
function storyClauses(text, records, reading) {
  const pieces = [], preamble = [];
  let start = 0, next = 0;
  const boundaries = /[。！？!?；;\n]|(?<!\d)[:：]|[:：](?!\d)|$/gu;
  for (const separator of text.matchAll(boundaries)) {
    const end = separator.index, first = next;
    while (next < records.length && records[next].index < end) next++;
    if (first === next) {
      const part = text.slice(start,end).trim();
      if (part && !pieces.length) preamble.push(part);
      else if (part) pieces[pieces.length-1].end = end;
    } else {
      let clauseStart = start;
      if (!pieces.length) {
        const lead = text.slice(start,records[first].index);
        const intro = /^(.*)[，,]\s*$/u.exec(lead);
        if (intro) {
          preamble.push(intro[1]);
          clauseStart = records[first].index;
        }
      }
      for (let i=first+1;i<next;i++) {
        const left = records[i-1].index + records[i-1][0].length, right = records[i].index;
        const commas = [...text.slice(left,right).matchAll(/[，,]/gu)];
        const split = commas.length ? left + commas.at(-1).index : right;
        pieces.push({start:clauseStart,end:split});
        clauseStart = split + (commas.length ? 1 : 0);
      }
      pieces.push({start:clauseStart,end});
    }
    start = end + separator[0].length;
  }
  const clauses=pieces.map(({start,end})=>({text:text.slice(start,end).trim(),reading:reading.slice(start,end).trim()}));
  return {sharedPlaceText:preamble.join('。'),clauses};
}
// LJ-R30-DAYPART: the reader and calendar use the same representative clock.
const clockWords=[...gregorianPreset.periods,...gregorianPreset.shortcuts].sort((a,b)=>a.at.localeCompare(b.at));
export const storyPeriods=clockWords.map(({name,at})=>[name,at]);
const periodMinutes=new Map(clockWords.flatMap(({name,aliases,at})=>{
  const [h,m]=at.split(':').map(Number);
  return [name,...aliases].map(word=>[word,h*60+m]);
}));
export const periodWords=[...periodMinutes.keys()].sort((a,b)=>b.length-a.length).join('|');
export function storyPeriodClock(word) { return periodMinutes.get(word); }
export function storyClockPeriod(state) {
  const point = state?.clockEndpoint ?? state?.timeRange?.endPoint;
  if (point?.period) return point.period;
  // Old diagnostics saved the representative hour and the source word without a precision marker.
  const word = state?.timeRange?.raw?.trim();
  return Number.isInteger(storyPeriodClock(word)) ? word : '';
}
export function broadStoryClocks(text) {
  const result=[];
  for(const match of text.matchAll(new RegExp(periodWords,'gu'))){
    if (match[0] === '下午' && text[match.index + match[0].length] === '茶') continue;
    const index=match.index,end=index+match[0].length;
    const left=text.slice(0,index),right=text.slice(end);
    if(/[《〈][^》〉]*$/u.test(left) && /^[^《〈]*[》〉]/u.test(right))continue;
    if(/^(?:书店|酒店|旅馆|酒吧|咖啡馆|商店|株式会社|拉面店)/u.test(right))continue;
    const minutes=storyPeriodClock(match[0]);
    result.push({kind:'point',start:null,endPoint:{hour:Math.floor(minutes/60),minute:minutes%60,minutes,period:match[0]},raw:match[0],index,end});
  }
  return result;
}

// Both forms share the same point validator; a bare numeral needs an explicit meridiem.
const meridiem = '(?:[ap]\\.?m\\.?(?![a-z])|午前|午後)';
const hourNumber = '(?:\\d{1,2}|[〇零一二两兩三四五六七八九十]{1,3})';
const unitMinutes = '(?:半|一刻|三刻|'+hourNumber+'分)';
const preciseClock = new RegExp(
  '(?<![\\da-z:])(?:('+meridiem+'|'+periodWords+')[ \\t]*)?' +
  '(?:(\\d{1,2}):([0-5]\\d)(?::[0-5]\\d)?(?![\\d:])|('+hourNumber+')[ \\t]*(?:[时時]|[点點](?!'+hourNumber+'次元))('+unitMinutes+')?)' +
  '(?:[ \\t]*('+meridiem+'))?(?:[ \\t]*(?:ごろ|頃|過ぎ|前後|左右))?', 'giu');
const markedHour = new RegExp(
  '(?<![\\da-z:])(?:('+meridiem+')[ \\t]*(\\d{1,2})(?![\\d:点點时時])|(\\d{1,2})[ \\t]*('+meridiem+'))', 'giu');
const rangeSeparator = /^[ \t]*(?:->|—>|→|—|–|-|至|到|～|~)[ \t]*/u;

function clockPoint(hour, minute, period) {
  if (!Number.isInteger(hour) || hour < 0 || hour > 29 || !Number.isInteger(minute) || minute < 0 || minute > 59) return null;
  if (period && hour <= 12) {
    if (/^(?:am|a\.m\.?|午前)$/iu.test(period)) hour %= 12;
    else if (/^(?:pm|p\.m\.?|午後)$/iu.test(period)) hour = hour % 12 + 12;
    else {
      const base = storyPeriodClock(period);
      if ((base >= 1200 || base < 360) && hour === 12) hour = 0;
      else if (!(base === 1380 && hour <= 5) && ((base >= 900 && hour < 12) || (base === 720 && hour < 11))) hour += 12;
    }
  }
  const nextDay = hour >= 24;
  hour %= 24;
  return {hour, minute, minutes: hour * 60 + minute, ...(nextDay ? {dayOffset:1} : {})};
}

function clockConnection(gap) {
  const separator = rangeSeparator.exec(gap);
  if (!separator) return false;
  const middle = gap.slice(separator[0].length).trim();
  if (!middle) return 'clock';
  const dates = dateCandidates(middle, false, true);
  const date = dates.find(mark => mark.index === 0 && mark.day != null);
  if (!date) return false;
  let tail = middle.slice(date.end);
  const weekday = weekdayCandidates(middle, dates).find(mark => mark.index >= date.end);
  if (weekday) tail = middle.slice(date.end, weekday.index) + middle.slice(weekday.end);
  return /^[\s|｜,，・()（）【】]*$/u.test(tail) ? 'dated' : null;
}

export function readStoryClock(text) {
  const points = [];
  const number = word => parseCalendarNumberToken(word?.replace(/[两兩]/gu,'二'));
  function add(match, hour, minute, period) {
    const endPoint = clockPoint(hour, minute, period);
    if (endPoint) points.push({hour, minute, period, point:{
      kind:'point', start:null, endPoint, raw:match[0], index:match.index, end:match.index + match[0].length,
    }});
  }
  for (const match of text.matchAll(preciseClock)) {
    const [,prefix, hour, minute, wordHour, wordMinute, suffix] = match;
    const m = !wordMinute ? Number(minute || 0) : wordMinute === '半' ? 30 : wordMinute === '一刻' ? 15 :
      wordMinute === '三刻' ? 45 : number(wordMinute.slice(0,-1));
    add(match, number(hour || wordHour), m, suffix || prefix);
  }
  for (const match of text.matchAll(markedHour)) {
    const [,prefix, before, after, suffix] = match;
    add(match, Number(before || after), 0, prefix || suffix);
  }
  points.sort((a,b) => a.point.index-b.point.index);
  const candidates = points.map(item => item.point);
  for (let i = 1; i < points.length; ++i) {
    const left = points[i-1], right = points[i];
    if (left.point.end > right.point.index) continue;
    const connection = clockConnection(text.slice(left.point.end,right.point.index));
    if (!connection) continue;
    const sharePeriod = connection === 'clock' && left.hour > 0 && left.hour <= 12 && right.hour > 0 && right.hour <= 12;
    candidates.push({
      kind:'range', start:clockPoint(left.hour,left.minute,left.period || (sharePeriod && right.period)),
      endPoint:clockPoint(right.hour,right.minute,right.period || (sharePeriod && left.period)),
      raw:text.slice(left.point.index,right.point.end), index:left.point.index, end:right.point.end,
      endpointRaw:right.point.raw, endPointIndex:right.point.index,
    });
  }
  for (const broad of broadStoryClocks(text)) {
    const sameClause = points.some(({point}) => !/[。！？!?；;\n]/u.test(
      text.slice(Math.min(broad.end,point.end),Math.max(broad.index,point.index))));
    if (!sameClause) candidates.push(broad);
  }
  candidates.sort((a,b) => b.end-a.end || (a.kind===b.kind ? b.index-a.index : a.kind==='range' ? -1 : 1));
  return candidates[0] || null;
}

const branches='子丑寅卯辰巳午未申酉戌亥';
const naturalHours=new Map([
  [2,0,5,['凌晨','拂晓前']], [6,5,9,['黎明','破晓','清晨','晨曦','晨']], [9,9,12,['早晨','早上','上午','朝']],
  [12,12,14,['正午','中午','白昼','昼']], [15,14,17,['午后','下午','晡']], [18,17,19,['傍晚','黄昏','暮色','暮','昏']],
  [20,19,22,['入夜','夜晚','晚上','夜']], [23,22,24,['深夜','午夜','夜半']],
].flatMap(([hour,start,end,words])=>words.map(word=>[word,{hour,start,end}])));
const naturalPeriods=new RegExp([...naturalHours.keys()].sort((a,b)=>b.length-a.length).join('|'),'gu');

export function periodEndpoint(p) {
  const point={period:p.name,periodId:p.id,precision:'period'};
  if (p.startTime && p.endTime) {
    const [hour,minute]=p.startTime.split(':').map(Number),[h,m]=p.endTime.split(':').map(Number);
    Object.assign(point,{hour,minute,minutes:hour*60+minute,periodStart:hour*60+minute,periodEnd:h*60+m});
  }
  return point;
}

export function structuredClock(value,spec) {
  const text=String(value || '').normalize('NFKC'), clock=readStoryClock(text);
  if (spec?.customPeriods?.length) {
    let found;
    for (const p of spec.customPeriods) for (const name of [p.name,...(p.aliases || [])]) {
      const token=name.normalize('NFKC'),index=text.lastIndexOf(token);
      if (index<0 || found && (index+token.length<found.end || index+token.length===found.end && token.length<=found.raw.length)) continue;
      found={kind:'point',start:null,endPoint:periodEndpoint(p),raw:token,index,end:index+token.length};
    }
    if (found) return clock && !clock.endPoint.period ? {...clock,endPoint:{...clock.endPoint,periodId:found.endPoint.periodId}} : found;
  }
  if (!spec || !['twelve_shichen','eight_natural'].includes(spec.clockMode) || clock && !clock.endPoint.period) return clock;
  const twelve=spec.clockMode==='twelve_shichen';
  const matches=text.matchAll(twelve ? /([子丑寅卯辰巳午未申酉戌亥])[时時]/gu : naturalPeriods);
  const named=[];
  for (const m of matches) {
    if (!twelve && m[0].length===1 && /[\p{L}]/u.test(text[m.index+1] || '')) continue;
    const natural=naturalHours.get(m[0]);
    const hour=twelve ? (branches.indexOf(m[1])*2+23)%24 : natural.hour;
    const minutes=hour*60, end=m.index+m[0].length;
    const [startHour,endHour]=twelve ? [hour,hour+2] : [natural.start,natural.end];
    const endPoint={hour,minute:0,minutes,period:m[0],precision:'period',
      periodStart:startHour*60,periodEnd:(endHour*60-1)%1440};
    named.push({kind:'point',start:null,endPoint,raw:m[0],index:m.index,end});
  }
  const last=named.at(-1), preceding=named.at(-2);
  if (preceding && /^[\s]*(?:至|到|～|~|—|→|-)[\s]*$/u.test(text.slice(preceding.end,last.index))) {
    return {...last,kind:'range',raw:text.slice(preceding.index,last.end),index:preceding.index,start:preceding.endPoint,
      endPointIndex:last.index,endpointRaw:last.raw};
  }
  return last || clock;
}

function daypart(text, minutes) {
  if (Number.isInteger(minutes)) {
    const hour=Math.floor(minutes/60);
    const period=gregorianPeriodAt(minutes);
    return [period.id==='midday'?'中午':period.id==='night'?'晚间':period.name,hour];
  }
  const marked = text.match(/今晚|今夜|夜赛|夜场|夜战/u)?.[0];
  if (!marked) return ['白天',12];
  return ['晚间',20];
}
export function storyTimeNodes(text, records, anchor, parseTimeRangeState, parseWeatherState, reading=text) {
  if(records.length<2) return [];
  const input = records.slice(0,4), nodes=[];
  const {clauses,sharedPlaceText}=storyClauses(text,records,reading);
  let year=anchor?.date?.year || null;
  let cursor=anchor?.date?.month && anchor.date.day ? calendar(year || 2001,anchor.date.month,anchor.date.day) : null;
  let lastWeekday=anchor?.effectiveWeekday ?? anchor?.weekday?.exact ?? (year&&cursor?cursor.getUTCDay():null);
  let relativeDay=0;
  const middle=text.slice(input[0].index+input[0][0].length,input[1].index).trim();
  const range=input.length===2 && input.every(r=>r[3]) && /^(?:至|到|[-~～—–])$/u.test(middle);
  function add(date, weekday, clause, hasYear, monthDay) {
    const timeRange=parseTimeRangeState(clause.reading), parsed=timeRange?.endPoint;
    const [period,hour]=daypart(clause.reading,parsed?.minutes);
    const clockEndpoint=parsed||{minutes:hour*60,hour,minute:0,period};
    if (parsed?.dayOffset === 1) {
      if (date) date = nextCalendarDay(hasYear ? date.getUTCFullYear() : null, date.getUTCMonth()+1, date.getUTCDate());
      if (Number.isInteger(weekday)) weekday = (weekday+1)%7;
    }
    const day=date?.getUTCDate(),month=date?date.getUTCMonth()+1:null;
    const dayState=date?{year:hasYear?date.getUTCFullYear():null,month,day,monthPart:day<=10?0:day<=20?1:2,precision:'day',
      ...(Number.isInteger(weekday)?{weekday,weekdays:[weekday]}:{})}:null;
    const weekdayState=Number.isInteger(weekday)?{exact:weekday,weekdays:[weekday],label:weekdayNames[weekday]}:null;
    const nodeDay = relativeDay + (parsed?.dayOffset ?? 0);
    const key=date?(dayState.year||'')+'-'+month+'-'+day+'-'+clockEndpoint.minutes:nodeDay+'-'+weekday+'-'+clockEndpoint.minutes;
    if(nodes.some(n=>n.key===key))return;
    const label=(weekdayState?.label || (parsed?.dayOffset === 1 && date ? month+'月'+day+'日' : monthDay) || month+'月'+day+'日')+period;
    const sameAnchorDay = dayState
      ? day === anchor?.date?.day && month === anchor.date.month && (anchor.date.year == null || dayState.year === anchor.date.year)
      : nodeDay === 0 && Number.isInteger(weekday) && weekday === (anchor?.effectiveWeekday ?? anchor?.weekday?.exact);
    const weather = parseWeatherState(clause.reading) || (sameAnchorDay ? anchor?.weather : null) || null;
    nodes.push({key,label,text:clause.text,sharedPlaceText,state:{...anchor,date:dayState,weekday:weekdayState,scannedWeekday:monthDay?null:weekdayState,
      effectiveWeekday:weekday,weekdayCorrected:false,clockEndpoint,timeRange:timeRange||null,weather}});
  }
  for(const [i,mark] of input.entries()){
    const clause=clauses[i];
    if(mark[3]){
      year=Number(mark[1])||year;
      let date=calendar(year || (Number(mark[2])===2 && Number(mark[3])===29 ? 2000 : 2001),Number(mark[2]),Number(mark[3]));
      if(!date)continue;
      if(!mark[1] && cursor && date<cursor && Number(mark[2])<cursor.getUTCMonth()+1)date.setUTCFullYear(date.getUTCFullYear()+1);
      if(range && i===1 && cursor && date>cursor){
        const start=cursor.getTime(),finish=date.getTime();
        for(let time=start+86400000;time<finish && nodes.length<3;time+=86400000) {
          const d=new Date(time);add(d,year?d.getUTCDay():null,{text,reading},year,mark[0]);
        }
      }
      cursor=date;lastWeekday=year?date.getUTCDay():mark.weekday??null;
      add(date,lastWeekday,range?{text,reading}:clause,year,mark[0]);
    } else {
      const weekday=mark.weekday;
      if(Number.isInteger(lastWeekday)) {
        const days=(weekday-lastWeekday+7)%7;
        const advance=days || (mark[0].startsWith('下')?7:0);
        relativeDay+=advance;
        if(cursor)cursor.setUTCDate(cursor.getUTCDate()+advance);
      }
      else cursor=null;
      lastWeekday=weekday;add(cursor,weekday,clause,year,null);
    }
  }
  return nodes.length>1?nodes:[];
}
