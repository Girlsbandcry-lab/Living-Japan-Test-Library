import { structuredSceneFields } from './structured-scene-fields.js';
import { calendarSeasonKey, seasonWords } from './realm-daylight.js';
import { calendarSeasons } from './calendar-seasons.js';

const digits = '零一二三四五六七八九';
export const yearToken = '[0-9０-９]{1,6}|[〇零一二三四五六七八九]{4}|[一二三四五六七八九]千[〇零一二三四五六七八九百十]{0,8}';
const dateToken = '初?(?:[0-9０-９]{1,2}|[一二三四五六七八九十]{1,3}|元|正)';
const gap = '[ \\t　]*';
const oldLeapYear = '(?:元|[〇零一二三四五六七八九十百千]+)(?='+gap+'年'+gap+'[闰閏])';
export const writtenMonth = '(?<![0-9０-９〇零一二三四五六七八九十])(?:('+yearToken+'|'+oldLeapYear+')'+gap+'年'+gap+')?(?:[闰閏]'+gap+')?('+dateToken+')'+gap+'月';
export const writtenDate = writtenMonth + gap+'('+dateToken+')'+gap+'[日号號]';

export function parseCalendarNumberToken(raw) {
  const word = String(raw || '').normalize('NFKC').replace(/^初/u,'');
  if (!word) return null;
  if (/^\d+$/.test(word)) return Number(word);
  if (word === '元' || word === '正') return 1;
  const value = c => c==='〇'?0:digits.indexOf(c);
  if (/[千百十]/u.test(word)) {
    let sum=0, digit=0;
    for(const c of word){
      const unit={千:1000,百:100,十:10}[c];
      if(unit){sum+=(digit || 1)*unit;digit=0;}else digit=value(c);
    }
    return sum+digit;
  }
  return Number([...word].map(value).join(''));
}

const escapeWord = word => String(word).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const integerWord = '[0-9〇零一二三四五六七八九十百千廿卅]+';
const realmNumber = word => parseCalendarNumberToken(word?.replace('廿','二十').replace('卅','三十'));
const realmDay = new RegExp('^\\s*(?:第\\s*)?(初?'+integerWord+')(?:\\s*[日号號]|(?=[\\s，、。|｜;；）)]|[子丑寅卯辰巳午未申酉戌亥][时時]|$))(?![点點时時:：])','u');
const realmYear = new RegExp('('+integerWord+'|元)\\s*年\\s*$','u');
const realmVocabularies = new WeakMap();
const realmText = value => value.replace(/[！-～]/gu,c=>c.normalize('NFKC')).replace(/閏/gu,'闰');

function literalPattern(lookup) {
  const words = [...lookup.keys()].sort((a,b)=>b.length-a.length).map(word=>{
    const left = /^[〇零一二三四五六七八九十百千\d]+月$/u.test(word) ? '(?<![a-z0-9〇零一二三四五六七八九十百千])'
      : /^[a-z0-9]/i.test(word) ? '(?<![a-z0-9])' : '';
    const right = /[a-z0-9]$/i.test(word) ? '(?![a-z0-9])' : '';
    return left+escapeWord(word)+right;
  });
  return words.length ? new RegExp(words.join('|'),'giu') : null;
}

function realmVocabulary(spec) {
  if (realmVocabularies.has(spec)) return realmVocabularies.get(spec);
  const dates = new Map(), weather = new Map();
  const key = word => realmText(word).toLowerCase();
  function monthWords(word) {
    const numeric = /^(闰?)([〇零一二三四五六七八九十正元\d]+)月$/u.exec(word);
    if (!numeric) return [word];
    const n=realmNumber(numeric[2]);
    const chinese=n<10 ? digits[n] : n<100 ? (n<20?'':digits[Math.floor(n/10)])+'十'+(n%10 ? digits[n%10] : '') : '';
    return [word,numeric[1]+n+'月',...(chinese ? [numeric[1]+chinese+'月'] : [])];
  }
  function setMonth(name,month,folded=false) {
    for (const word of monthWords(key(name))) if (word && !dates.has(word)) dates.set(word,{month,folded});
  }
  for (const month of spec.months || []) {
    for (const name of [month.name,...(month.aliases || [])]) if (name) setMonth(name,month);
  }
  for (const month of spec.months || []) setMonth(month.index+'月',month);
  // Register folded spellings last so a real intercalary month always wins over its ordinary namesake.
  for (const [word,{month}] of [...dates]) if (!word.startsWith('闰')) setMonth('闰'+word,month,true);
  const seasons=new Map(calendarSeasons(spec).map(({id,name})=>[id,{
    season:spec.cycleMode==='seasonal'?id:name,months:[],
    names:new Set([name,...(Object.hasOwn(seasonWords,id)?seasonWords[id]:[])])
  }]));
  for (const month of spec.months || []) {
    const row=seasons.get(calendarSeasonKey(month.season));
    if(!row)continue;
    row.names.add(month.season);
    row.months.push(month.index);
  }
  for(const {season,months,names} of seasons.values())for(const name of names){
    const word=key(name);
    if(!dates.has(word))dates.set(word,{season,months});
  }
  for (const row of spec.customWeathers || []) {
    for (const name of [row.name,...(row.aliases || []),row.id]) if (name) weather.set(key(name),row.id);
  }
  const weeks = new Map((spec.weekNames || []).map((name,i)=>[key(name),i]));
  const periods = new Set((spec.customPeriods || []).flatMap(p=>[p.name,...(p.aliases || [])]).filter(Boolean).map(key));
  const vocab = {dates,weather,weeks,datePattern:literalPattern(dates),weatherPattern:literalPattern(weather),
    weekPattern:literalPattern(weeks),periodPattern:literalPattern(periods)};
  realmVocabularies.set(spec,vocab);
  return vocab;
}

// LJ-QUEUE-3.1: story calendars keep their own month lengths, seasons and named weather.
export function structuredDateCandidates(value,spec,includeRelative=false) {
  if (!spec) return [];
  const text=String(value || ''), source=realmText(text);
  const {dates,datePattern}=realmVocabulary(spec), marks=[];
  if (datePattern) for (const match of source.matchAll(datePattern)) {
    const entry=dates.get(match[0].toLowerCase());
    let index=match.index, end=index+match[0].length;
    if (!entry.month) {
      if (match[0].length===1 && /[\p{L}]/u.test(source[end] || '')) continue;
      marks.push({year:null,month:null,day:null,monthPart:null,precision:'season',season:entry.season,months:entry.months,
        raw:text.slice(index,end),index,end});
      continue;
    }
    const {month,folded}=entry, yearMatch=realmYear.exec(source.slice(0,index));
    if (yearMatch) index=yearMatch.index;
    const tail=source.slice(end), dayMatch=realmDay.exec(tail);
    const day=dayMatch ? realmNumber(dayMatch[1]) : null;
    if (day!=null && (day<1 || day>month.days)) continue;
    const part=!dayMatch && /^\s*(上旬|中旬|下旬|月初|月中|月末|初(?![一二三四五六七八九十\d])|末)/u.exec(tail);
    end += (dayMatch || part)?.[0].length || 0;
    const monthPart=folded ? 2 : day!=null ? Math.min(2,Math.floor((day-1)/10))
      : part ? (/上|初/u.test(part[1]) ? 0 : /中/u.test(part[1]) ? 1 : 2) : null;
    marks.push({year:yearMatch ? realmNumber(yearMatch[1]) : null,month:month.index,day,monthPart,...(folded && {foldedLeap:true}),season:month.season,
      precision:day!=null?'day':monthPart!=null?'month_part':'month',raw:text.slice(index,end),index,end});
  }
  if (includeRelative) for (const m of text.matchAll(/次日|翌日|隔天/gu)) {
    marks.push({relative:true,raw:m[0],index:m.index,end:m.index+m[0].length});
  }
  return marks.sort((a,b)=>a.index-b.index);
}

export function withoutNamedPeriods(value,spec) {
  if (!spec?.customPeriods?.length) return value;
  const {periodPattern}=realmVocabulary(spec);
  return periodPattern ? value.replace(periodPattern,word=>' '.repeat(word.length)) : value;
}

export function structuredWeather(value,spec) {
  if (!spec) return null;
  const text=String(value || ''), {weather,weatherPattern}=realmVocabulary(spec);
  if (!weatherPattern) return null;
  const match=[...realmText(text).matchAll(weatherPattern)].at(-1);
  return match ? {type:weather.get(match[0].toLowerCase()),trigger:text.slice(match.index,match.index+match[0].length),index:match.index,end:match.index+match[0].length} : null;
}

export function structuredWeekday(value,spec) {
  const {weeks,weekPattern}=realmVocabulary(spec);
  if (!weekPattern) return null;
  const text=withoutNamedPeriods(realmText(value),spec);
  const match=[...text.matchAll(weekPattern)].findLast(m=>m[0].length!==1 ||
    !/\p{L}/u.test((text[m.index-1] || '')+(text[m.index+1] || '')));
  if (!match) return null;
  const exact=weeks.get(match[0].toLowerCase());
  return {exact,weekdays:[exact],label:spec.weekNames[exact],index:match.index,end:match.index+match[0].length};
}

const jaParen = '[（(\\[【〔]\\s*([月火水木金土日])(?:\\s*[・/／]\\s*祝)?\\s*[）)\\]】〕]';
const suffixYear = new RegExp('^[ \\t　，,]*(?:'+jaParen+'[ \\t　，,]*)?([0-9]{4}|[〇零一二三四五六七八九]{4})'+gap+'年(?!'+gap+dateToken+gap+'月)','u');
const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const monthToken = months.map(name => name.slice(0,3)+'(?:'+name.slice(3)+')?').join('|');
const englishDate = new RegExp('(?<![A-Za-z0-9])(?:('+monthToken+')\\.?\\s+(\\d{1,2})|(\\d{1,2})\\s+('+monthToken+')\\.?)(?:[ \\t]*,?[ \\t]+(\\d{4})|,(\\d{4}))?(?![A-Za-z0-9])','gi');
const fullNumericDate = /(?<![A-Za-z0-9./\-])(?<!\d:)(\d{1,6})([-/.])(\d{1,2})\2(\d{1,4})(?!\d|[-/.]\d)(?:[日号號](?!曜))?/gu;
const monthDay = /(?<![A-Za-z0-9./\-])(?<!\d:)(\d{1,2})([-/.])(\d{1,2})(?!\d|[-/.]\d)(?:[日号號](?!曜))?/gu;
const shortYear = year => year + (year < 50 ? 2000 : 1900);
// A nearby clock can qualify a bare month/day, but an explicitly labelled quantity, score or address is never a date.
const quantityPrefix=/$(?<=(?:版本(?:号|號)?|\bver(?:sion)?\.?|\bv|比分|比数|比數|\bscore|比例|分数|分數|小数|小數|气温|氣溫|気温|温度|溫度)[ \t　]*(?:[:：=]|为|為|是)?[ \t　]*)/iu;
const quantitySuffix=/^[ \t　]*(?:丁目|番地|番街|%|％|℃|℉|°[CF])/iu;
function isQuantity(text,match) {
  return quantityPrefix.test(text.slice(0,match.index)) || quantitySuffix.test(text.slice(match.index+match[0].length));
}
const nearbySignal = '(?:土日祝?|周末|週末|平日|工作日|Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|(?:周|週|星期|礼拜|禮拜)[一二三四五六日天]|[月火水木金土日]曜(?:日)?|'+jaParen+'|(?:[AP]\\.?M\\.?\\s*|午前|午後)?\\d{1,2}(?:[:：]\\d{2}|[点點时時]))';
const nextSignal = new RegExp('^[ \\t　|｜・,，]*'+nearbySignal,'iu');
const previousSignal = new RegExp('$(?<='+nearbySignal+'[ \\t　|｜・,，]*)','iu');

function numericParts(match) {
  const [,a,sep,b,c] = match;
  const x=Number(a), y=Number(b), z=Number(c);
  if (a.length>=4 && c.length<=2) return {year:x,month:y,day:z};
  if (a.length>2) return null;
  if (c.length===4) return x<=12 ? {year:z,month:x,day:y} : {year:z,month:y,day:x};
  if (sep!=='.' && a.length===2 && x>31 && c.length<=2) return {year:shortYear(x),month:y,day:z};
  if (sep!=='.' && x<=12 && c.length===2) return {year:shortYear(z),month:x,day:y};
  return null;
}

function valid(date) {
  const {month,day,year} = date;
  if (month<1 || month>12 || year===0) return false;
  const days=[31, year==null || year%4===0 && (year%100!==0 || year%400===0) ? 29 : 28,31,30,31,30,31,31,30,31,30,31];
  return day==null || day>=1 && day<=(date.foldedLeap ? 31 : days[month-1]);
}

// LJ-R33-CALENDAR: the engine and planned story nodes consume the same ordered, non-overlapping spans.
export function dateCandidates(value, includeRelative=false, structuredTime=false) {
  const text=String(value||'');
  // Keep original character offsets when the source uses full-width digits and punctuation.
  const source=text.replace(/[０-９／．－：]/gu,c=>c.normalize('NFKC'));
  const records=[];
  function add(match,fields,end=match.index+match[0].length) {
    if (fields) records.push({...fields,index:match.index,end,raw:text.slice(match.index,end)});
  }
  if (source.includes('月')) {
    const leap = raw => /[闰閏]/u.test(raw) ? {monthPart:2,foldedLeap:true} : {};
    for (const match of source.matchAll(new RegExp(writtenDate,'gu'))) {
      let year=parseCalendarNumberToken(match[1]), end=match.index+match[0].length;
      const trailing=year==null && suffixYear.exec(source.slice(end));
      if(trailing) { year=parseCalendarNumberToken(trailing[2]); end+=trailing[0].length; }
      add(match,{year,month:parseCalendarNumberToken(match[2]),day:parseCalendarNumberToken(match[3]),...leap(match[0])},end);
    }
    for (const match of source.matchAll(new RegExp(writtenMonth+'(?:'+gap+'(上旬|中旬|下旬|初|中|末))?','gu'))) {
      add(match,{year:parseCalendarNumberToken(match[1]),month:parseCalendarNumberToken(match[2]),day:null,partText:match[3]||'',...leap(match[0])});
    }
    for (const match of source.matchAll(new RegExp(writtenMonth+gap+'(初[〇零一二三四五六七八九十\\d]+|[廿卅][一二三四五六七八九]?)(?:[日号號])?','gu'))) {
      add(match,{year:realmNumber(match[1]),month:realmNumber(match[2]),day:realmNumber(match[3]),...leap(match[0])});
    }
    // A year and month written with units also allow a numeric day without a suffix.
    for(const match of source.matchAll(/(?<!\d)(\d{1,6})年\s*(\d{1,2})月\s*(\d{1,2})(?!\d)/gu)) {
      add(match,{year:Number(match[1]),month:Number(match[2]),day:Number(match[3])});
    }
  }
  if (/[./-]/u.test(source)) {
    for (const match of source.matchAll(fullNumericDate)) {
      if (!isQuantity(source,match)) add(match,numericParts(match));
    }
    let timeFields;
    for (const match of source.matchAll(monthDay)) {
      if (isQuantity(source,match)) continue;
      const start=match.index,end=start+match[0].length;
      if (!structuredTime && !nextSignal.test(source.slice(end)) && !followingBare.test(source.slice(end)) && !previousSignal.test(source.slice(0,start))) {
        timeFields ??= structuredSceneFields(source).filter(field=>field.kind==='time');
        if (!timeFields.some(field=>start>=field.valueStart && end<=field.end)) continue;
      }
      add(match,{year:null,month:Number(match[1]),day:Number(match[3])});
    }
  }
  for (const match of source.matchAll(englishDate)) {
    const name=(match[1]||match[4]).slice(0,3).toLowerCase();
    const month=months.findIndex(candidate=>candidate.slice(0,3).toLowerCase()===name)+1;
    add(match,{year:match[5]||match[6]?Number(match[5]||match[6]):null,month,day:Number(match[2]||match[3])});
  }
  if (includeRelative) for (const match of source.matchAll(/次日|隔天/gu)) add(match,{relative:true});
  records.sort((a,b)=>a.index-b.index || b.end-a.end);
  const result=[];
  let lastEnd=-1;
  for(const date of records) {
    if(date.index<lastEnd) continue;
    lastEnd=date.end;
    if(date.relative || valid(date)) result.push(date);
  }
  return result;
}

export function latestExplicitYear(text) {
  const dates=dateCandidates(text).filter(date=>date.year!=null);
  let latest=dates.at(-1);
  const pattern=new RegExp('(?<![0-9０-９〇零一二三四五六七八九])('+yearToken+')'+gap+'年','gu');
  for(const match of text.matchAll(pattern)) {
    const year=parseCalendarNumberToken(match[1]);
    if(year>0 && (!latest || match.index>=latest.index)) latest={year,index:match.index};
  }
  return latest?.year ?? null;
}

export const weekdayNames=['周日','周一','周二','周三','周四','周五','周六'];
const zhDays={'日':0,'天':0,'一':1,'二':2,'三':3,'四':4,'五':5,'六':6};
const jaDays='日月火水木金土';
const enDays=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
const followingBare=/^[ \t　|｜・]*([月火水木金土日])(?=$|[ \t　|｜・,，。;；:：()（）０-９0-9])/u;
export function weekdayCandidates(value, dates) {
  const text=String(value||''), records=[];
  function add(index,raw,info) {
    if (/(?:不是|并非|不算|不在|非|\bnot)\s*$/iu.test(text.slice(0,index))) return;
    records.push({...info,index,end:index+raw.length,raw});
  }
  function exact(index,raw,day) {
    add(index,raw,{exact:day,weekdays:[day],label:weekdayNames[day],specificity:3});
  }
  for(const m of text.matchAll(/(?:下一?)?(?:周|週|星期|礼拜|禮拜)([一二三四五六日天])/gu)) exact(m.index,m[0],zhDays[m[1]]);
  for(const m of text.matchAll(/([月火水木金土日])曜(?:日)?/gu)) exact(m.index,m[0],jaDays.indexOf(m[1]));
  for(const m of text.matchAll(new RegExp(jaParen,'gu'))) exact(m.index,m[0],jaDays.indexOf(m[1]));
  for(const m of text.matchAll(/\b(?:Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)\b/giu)) exact(m.index,m[0],enDays.indexOf(m[0].toLowerCase()));
  for(const m of text.matchAll(/平日|工作日|ウィークデー|周末|週末|双休日|土日祝?/gu)) {
    const weekend=/^(?:周末|週末|双休日|土日祝?)$/u.test(m[0]);
    add(m.index,m[0],{exact:null,weekdays:weekend?[6,0]:[1,2,3,4,5],category:weekend?'weekend':'weekday',label:weekend?'周末':'平日',specificity:2});
  }
  if (/[月火水木金土日]/u.test(text)) {
    for(const date of dates || dateCandidates(text)) {
      if (!date.day) continue;
      const match=followingBare.exec(text.slice(date.end));
      if(match) exact(date.end+match[0].length-1,match[1],jaDays.indexOf(match[1]));
    }
  }
  return records.sort((a,b)=>a.index-b.index || a.end-b.end);
}
