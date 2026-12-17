import {isManualSlice, materialCalendarFor, materialHasDateTrigger, isUniversalMaterial, MATERIAL_ANY_REGION_ID} from '../src/material-library.js';
import {calendarMonthDays,displayCalendarMonthDay} from '../src/material-calendar-axis.js';
import {calendarSeasons,calendarSeasonLabel} from '../src/calendar-seasons.js';
export {displayCalendarMonthDay};
import {ordinalDatePoint,ordinalOffsetText} from '../src/material-leaf-import.js';
import {isEventAreaRule} from '../src/event-venues.js';
import {calendarWeekChoices, normalizeWeekdays, validateConditions, formatWeekdaysLabel, materialDaylightLabels} from '../src/material-conditions.js';
import {parseCalendarNumberToken} from '../src/story-calendar-tokens.js';
import {structuredClock} from '../src/story-time-nodes.js';

import {calendarWeatherLabels} from '../src/gregorian-preset.js';
export {weatherOptions} from './material-labels.js';
export function weatherFor(spec,current) {
  const labels=calendarWeatherLabels(spec);
  for (const id of current || []) if (!labels.has(id)) labels.set(id,'当地未设此天象');
  return Array.from(labels,([value,label])=>({value,label}));
}

export const periodNames={predawn:'凌晨',dawn:'清晨',morning:'上午',midday:'正午',afternoon:'午后',evening:'傍晚',night:'夜间',late_night:'深夜',daylight:'白天'};
const lines=value=>[...new Set(String(value || '').split(/\r?\n/u).map(line=>line.trim()).filter(Boolean))];
const hhmm=minutes=>[Math.floor(minutes/60),minutes%60].map(value=>String(value).padStart(2,'0')).join(':');
export const MATERIAL_TIME_PRESETS=Array.from({length:8},(_,i)=>{
  const startTime=hhmm(i*180),endTime=hhmm(i*180+179);
  return {id:startTime.slice(0,2)+'_'+String((i+1)*3).padStart(2,'0'),label:startTime+'—'+endTime,startTime,endTime};
});
export function timePresets(spec) {
  const labels = spec?.clockMode==='twelve_shichen' ? [...'子丑寅卯辰巳午未申酉戌亥'].map(name=>name+'时') :
    spec?.clockMode==='eight_natural' ? ['凌晨','晨','朝','昼','晡','昏','夜','深夜'] : null;
  if (!labels) return MATERIAL_TIME_PRESETS;
  return labels.map(name=>{
    const clock=structuredClock(name,{clockMode:spec.clockMode}).endPoint;
    const startTime=hhmm(clock.periodStart),endTime=hhmm(clock.periodEnd);
    return {id:name,label:name+'（'+startTime+'—'+endTime+'）',startTime,endTime};
  });
}
export function materialTimePreset(startTime='',endTime='',presets=MATERIAL_TIME_PRESETS) {
  if (!startTime && !endTime) return 'none';
  return presets.find(row=>row.startTime===startTime && row.endTime===endTime)?.id || 'custom';
}
export function materialTimePresetChange(fieldId,values,presets=MATERIAL_TIME_PRESETS) {
  if (fieldId==='timePreset') {
    if (values.timePreset==='none') return {startTime:'',endTime:''};
    const preset=presets.find(row=>row.id===values.timePreset);
    return preset ? {startTime:preset.startTime,endTime:preset.endTime} : {};
  }
  return ['startTime','endTime'].includes(fieldId) ? {timePreset:materialTimePreset(values.startTime,values.endTime,presets)} : {};
}

export function describeDate(point,spec) {
  if (!point) return '';
  const month=spec?.months?.[point.month-1]?.name || point.month+'月';
  if (point.weekday!==undefined) {
    const weekday=spec?.weekMode==='custom_cycle' ? spec.weekNames[point.weekday] : '星期'+'日一二三四五六'[point.weekday];
    return month+(point.ordinal===-1 ? '最后一个' : '第'+point.ordinal+'个')+weekday+ordinalOffsetText(point.offsetDays);
  }
  return month+(point.day===-1 ? (month.endsWith('月')?'底':'月底') : point.day+'日');
}

function sampleRange(month,start,end) {
  const first=month.days<start?1:start,last=Math.min(month.days,end);
  return month.name+first+'日'+(first===last?'':' 至 '+month.name+last+'日');
}

function editableDate(source,spec) {
  let text=source.trim().normalize('NFKC'),month;
  const names=(spec?.months || []).flatMap((row,i)=>[row.name,...(row.aliases || []),row.id].filter(Boolean).map(name=>[name.normalize('NFKC'),i+1]));
  const name=names.sort((a,b)=>b[0].length-a[0].length).find(([prefix])=>text.startsWith(prefix));
  if (name) {
    month=name[1];
    text=text.slice(name[0].length).trim();
  } else {
    const match=/^(\d+)(?:-|月)/u.exec(text);
    if (!match) return null;
    month=Number(match[1]);
    text=text.slice(match[0].length).trim();
  }
  const days=calendarMonthDays(2000,month,spec);
  if (!days) return null;
  if (/^(?:月?底|月末)$/u.test(text)) return {month,day:-1};
  const fixed=/^(初?[零〇一二两三四五六七八九十百千\d]+)[日号]?$/u.exec(text);
  if (fixed) {
    const day=parseCalendarNumberToken(fixed[1]);
    return day>0 && day<=days ? {month,day} : null;
  }
  return ordinalDatePoint(month,text,spec);
}

function scheduleRange(line,spec,label='会期') {
  const point=editableDate(line,spec);
  if (point) return {start:point,end:point};
  for (const split of line.matchAll(/至|～|~/gu)) {
    const start=editableDate(line.slice(0,split.index),spec);
    const end=editableDate(line.slice(split.index+1),spec);
    if (start && end) return {start,end};
  }
  const weekday=spec?.weekMode==='custom_cycle'?'循环日':'星期';
  throw new Error(label+'请按本地历法填写月日'+(calendarWeekChoices(spec).length?'，也可写当月第几个'+weekday:'')+'。每行填写一段。');
}
// LJ-R64-SPATIAL-DATES: spatial ranges share the date syntax, without enabling event activation.
function dateRanges(text,original,spec,label) {
  const calendar={...original};
  const ranges=lines(text).map(line=>scheduleRange(line,spec,label));
  if (ranges.length) {
    Object.assign(calendar,ranges[0]);
    if (ranges.length>1) calendar.additionalDates=ranges.slice(1); else delete calendar.additionalDates;
  } else {
    for (const key of ['start','end','additionalDates','event','leadDays','tailDays','phaseParagraphs','japanSolarTerm']) delete calendar[key];
  }
  return calendar;
}
export function materialSchedule(values,original,spec) {
  const datesChanged=values.schedule!==scheduleValue(original,spec);
  const calendar=datesChanged ? dateRanges(values.schedule,original,spec) : {...original};
  if (calendar.start && datesChanged) calendar.event=true;
  const lead=readEventLead(values.leadDays);
  if (calendar.start && lead!=null) calendar.leadDays=lead;
  else delete calendar.leadDays;
  return calendar;
}

function scheduleValue(calendar,spec) {
  if (!calendar?.start) return '';
  return [calendar,...(calendar.additionalDates || [])].map(range=>{
    const start=describeDate(range.start,spec),end=describeDate(range.end,spec);
    return end && start!==end ? start+' 至 '+end : start;
  }).join('\n');
}

function weekdayField(days,spec) {
  const choices=calendarWeekChoices(spec);
  if (!choices.length) return null;
  return spec?.weekMode==='custom_cycle' ? {multiple:true,options:choices.map(([value,label])=>({value:String(value),label})),value:(days||[]).map(String)} :
    {pillToggle:'weekdays',value:(days||[]).join(',')};
}

const legacyEventDate=({conditions:c,environmentRole,eventPreview})=>!environmentRole && !eventPreview?.scheduledAccess &&
  Boolean(c?.startDate && c.endDate || c?.months?.length && c.daysOfMonth?.length);

// LJ-R75-EVENT-ACCESS: remember the author's choice while a missing schedule keeps date activation off.
function scheduledAccess(fragment) {
  if (materialHasDateTrigger(fragment,'EV')) return 'automatic';
  if (fragment.calendar?.start) return 'linked';
  return fragment.eventPreview?.scheduledAccess || (legacyEventDate(fragment) ? 'linked' : 'automatic');
}

export function readEventLead(raw) {
  if (raw==null || String(raw).trim()==='') return null;
  const days=Number(raw);
  if (!Number.isInteger(days) || days<0 || days>15) throw new Error('节前预热天数请填 0 至 15 的整数，或留空沿用上级');
  return days;
}

const eventLeadDays=fragment=>fragment.eventLeadDays!==undefined ? fragment.eventLeadDays :
  fragment.calendar?.leadDays ?? fragment.eventPreview?.scheduledLeadDays ??
  (!fragment.calendar?.start ? fragment.eventPreview?.planning?.leadDays : null) ?? null;

function eventFields(fragment,spec) {
  const preview=fragment.eventPreview || {}, cal=fragment.calendar;
  const sample=sampleRange(spec?.months?.[0] || {name:'5月',days:31},5,8);
  const plan=preview.planning || {};
  const planningWeek=plan.weekdays && weekdayField(plan.weekdays,spec);
  const weather=weatherFor(spec,preview.weatherTypes);
  const references=[
    {id:'eventStart',label:'⏱ 开始时刻（可不设）',type:'time',value:preview.startTime || '',half:true},
    {id:'eventEnd',label:'结束时刻（与开始同填）',type:'time',value:preview.endTime || '',half:true},
    {id:'eventWeather',label:'活动天气参考（不限制带出）',multiple:true,options:weather,value:preview.weatherTypes || []},
  ];
  const places=[
    {id:'placeNames',label:'关联举办场馆名（每行一个）',value:(preview.placeNames || []).join('\n'),multiline:true,rows:2,placeholder:'有具体会场再填。整区活动可留空。'},
  ];
  const week=planningWeek ? [{id:'planningWeekdays',label:'到场额外限制 · '+(spec?.weekMode==='custom_cycle'?'适用循环日':'适用星期'),...planningWeek}] : [];
  if(spec?.cycleMode==='seasonal')return [...places,...references,...week];
  return [
    ...places,
    {id:'schedule',label:'会期（每行一段）',value:scheduleValue(cal,spec),multiline:true,rows:2,placeholder:'例 '+sample+'。留空不按日期自动带出'},
    ...(cal?.japanSolarTerm!==undefined ? [{id:'solarDate',label:'节气日期',value:cal.japanSolarTerm?'year':'fixed',options:[
      {value:'year',label:'按故事年份推算当年日期'},{value:'fixed',label:'按上方会期'}]}]:[]),
    {id:'eventAccess',label:'有会期时的取用方式',value:scheduledAccess(fragment),options:[
      {value:'automatic',label:'适用范围内到期自动带出'},{value:'linked',label:'仅到场、提及或关联时带出'}]},
    ...references,
    {id:'leadDays',label:'节前预热天数（0～15）',type:'number',value:String(eventLeadDays(fragment) ?? '')},
    ...(cal?.tailDays ? [{id:'tailDays',label:'原稿节后延续天数',type:'number',value:String(cal.tailDays)}] : []),
    ...week,
    ...(plan.months ? [{id:'planningMonths',label:'到场额外限制 · 月份',multiple:true,options:(spec?.months || Array.from({length:12},(_,i)=>({name:(i+1)+'月'}))).map((m,i)=>({value:String(i+1),label:m.name})),value:plan.months.map(String)}]:[]),
    ...(plan.dates ? [{id:'planningDates',label:'到场额外限制 · 日期（每行一段）',multiline:true,value:plan.dates.map(row=>scheduleValue(row,spec)).join('\n')}]:[]),
    ...(plan.yearCycle ? [{id:'planningYears',label:'到场额外限制 · 适用年份',multiple:true,options:[...'子丑寅卯辰巳午未申酉戌亥'].map((y,i)=>({value:String(i),label:y+'年'})),value:plan.yearCycle.map(String)}]:[]),
    ...(plan.floatingSession!==undefined ? [{id:'floatingSession',label:'场次浮动',value:plan.floatingSession?'yes':'no',options:[{value:'no',label:'无额外要求'},{value:'yes',label:'会期超过 14 天时须提及活动名'}]}]:[]),
    ...(preview.requiresYear!==undefined ? [{id:'requiresYear',label:'年份要求',value:preview.requiresYear?'yes':'no',options:[{value:'no',label:'不要求年份'},{value:'yes',label:'须指定年份'}]}]:[]),
  ];
}

function rangeDate(value,spec) {
  const text=String(value || '').trim();
  if (!text || !spec?.months?.length || /^\d+-\d+$/u.test(text)) return text;
  const point=editableDate(text,spec);
  if (!point?.day || point.day<1) throw Error('起止月日请填写本历法的月份和日期');
  return [point.month,point.day].map(n=>String(n).padStart(2,'0')).join('-');
}
function sliceFields(fragment,spec,presets,spatialDates,showDaylight) {
  const c=fragment.conditions || {};
  const first=spec?.months?.[0];
  const seasons=calendarSeasons(spec);
  const week=weekdayField(c.weekdays,spec);
  const months=spec?.months?.length ? {multiple:true,options:spec.months.map((m,i)=>({value:String(i+1),label:m.name})),value:(c.months||[]).map(String)} : {pillToggle:'months',value:(c.months||[]).join('、')};
  const parts=spec?.weekMode==='ten_day_xun' ? ['上旬','中旬','下旬'] : ['上旬（1—10日）','中旬（11—20日）','下旬（21日至月底）'];
  const solarPeriods=[{value:'',label:'不限日照时段'},...Object.entries(periodNames).map(([value,label])=>({value,label}))];
  const solar=fragment.calendar?.timeWindows?.[0];
  return [
    ...(seasons.length ? [{id:'seasons',label:'适用季节',multiple:true,options:seasons.map(({id,name})=>({value:id,label:name})),value:c.seasons || []}] : []),
    ...(spec?.cycleMode==='seasonal' ? [] : [
    {id:'months',label:'适用月份',...months},
    {id:'daysOfMonth',label:'每月适用日',value:(c.daysOfMonth||[]).join('、'),placeholder:'留空不限，如 '+(first?.days<15?first.days===1?'1':'1、'+first.days:'5、15')},
    {id:'monthParts',label:'上中下旬',multiple:true,options:parts.map((label,i)=>({value:String(i),label})),value:(c.monthParts||[]).map(String)},
    {id:'startDate',label:'起始月日',value:displayCalendarMonthDay(c.startDate,spec),placeholder:'不限日期就留空，如'+(first?first.name+'1日':' 01-01'),half:true},
    {id:'endDate',label:'结束月日（已填起始则必填）',value:displayCalendarMonthDay(c.endDate,spec),placeholder:'与起始同填或同留空，如'+(first?first.name+Math.min(first.days,10)+'日':' 01-10'),half:true},
    ...(spatialDates ? [{id:'sliceDates',label:'限定日期（每行一段，满足其一）',multiline:true,value:scheduleValue(fragment.calendar,spec),
      placeholder:first ? sampleRange(first,1,5) : '4月1日 至 4月10日\n9月第1个星期一'}] : [])]),
    ...(spec?.customPeriods?.length ? [{id:'periodIds',label:'作品时段',multiple:true,options:spec.customPeriods.map(({id,name})=>({value:id,label:name})),value:c.periodIds || []}] : []),
    ...(week?[{id:'weekdays',label:spec?.weekMode==='custom_cycle'?'适用循环日':'适用星期',...week}]:[]),
    ...(showDaylight ? [{id:'daylightProfile',label:'适用日照',half:true,value:c.daylightProfile || '',
      options:[{value:'',label:'不限'},...Object.entries(materialDaylightLabels).map(([value,label])=>({value,label}))]}] : []),
    {id:'dayPart',label:'适用昼夜',half:true,value:fragment.calendar?.dayPart || '',
      options:[{value:'',label:'不限昼夜'},{value:'day',label:'白天'},{value:'night',label:'夜间'}]},
    {id:'timePreset',label:'时刻快捷填写',half:!showDaylight,value:materialTimePreset(c.startTime,c.endTime,presets),options:[
      {value:'none',label:'不限时刻（清空起止）',clearsFields:['startTime','endTime']},...presets.map(row=>({value:row.id,label:row.label})),{value:'custom',label:'自定时刻'}],transient:true},
    {id:'startTime',label:'开始时刻（可不设）',type:'time',value:c.startTime||'',half:true},{id:'endTime',label:'结束时刻（与开始同填）',type:'time',value:c.endTime||'',half:true},
    {id:'solarFrom',label:'当地日照时段起',value:solar?.from||'',options:solarPeriods,half:true,advanced:true},
    {id:'solarTo',label:'当地日照时段止',value:solar?.to||'',options:solarPeriods,half:true,advanced:true},
    {id:'weatherTypes',label:'适用天气（可多选，留空不限）',multiple:true,options:weatherFor(spec,c.weatherTypes),value:c.weatherTypes||[]},
    {id:'excludedWeatherTypes',label:'排除天气（可多选，遇到任一种就跳过）',multiple:true,options:weatherFor(spec,c.excludedWeatherTypes),value:c.excludedWeatherTypes||[]},
  ];
}

function updatePreview(fragment,v,spec) {
  const old=fragment.eventPreview, preview={...old};
  if (v.eventStart!==undefined && (v.eventStart!==(old?.startTime || '') || v.eventEnd!==(old?.endTime || ''))) {
    if (Boolean(v.eventStart)!==Boolean(v.eventEnd)) throw Error('请完整填写举办时段起止，或同时留空');
    if (v.eventStart) {preview.startTime=v.eventStart;preview.endTime=v.eventEnd;}
    else {delete preview.startTime;delete preview.endTime;}
  }
  if (v.eventWeather && v.eventWeather.join()!==(old?.weatherTypes || []).join()) preview.weatherTypes=v.eventWeather;
  if (v.requiresYear!==undefined && (v.requiresYear==='yes')!==Boolean(old?.requiresYear)) preview.requiresYear=v.requiresYear==='yes';
  if (v.placeNames!==undefined && v.placeNames!==(old?.placeNames || []).join('\n')) {
    preview.placeNames=lines(v.placeNames);
    // Scoped nicknames and aliases can differ from the public venue list. Remove only names the author removed.
    const removed=new Set((old?.placeNames || []).filter(name=>!preview.placeNames.includes(name)));
    if (preview.venueScopes && removed.size) preview.venueScopes=preview.venueScopes.flatMap(rule=>{
      if (isEventAreaRule(rule)) return [rule];
      const anchors=(rule.anchors || []).filter(name=>!removed.has(name));
      const names=(rule.names || []).filter(name=>!removed.has(name));
      return anchors.length || names.length ? [{...rule,anchors,names}] : [];
    });
  }
  const week=v.planningWeekdays===undefined ? old?.planning?.weekdays : normalizeWeekdays(v.planningWeekdays,spec);
  if (preview.planning || week?.length) {
    preview.planning={...preview.planning};
    const plan=preview.planning;
    if (v.floatingSession!==undefined && (v.floatingSession==='yes')!==Boolean(plan.floatingSession)) plan.floatingSession=v.floatingSession==='yes';
    for (const [id,key] of [['planningMonths','months'],['planningYears','yearCycle']]) {
      if (v[id]===undefined || v[id].join()===(plan[key] || []).join()) continue;
      if (v[id].length) plan[key]=v[id].map(Number);
      else delete plan[key];
    }
    if (v.planningDates!==undefined && v.planningDates!==(plan.dates || []).map(row=>scheduleValue(row,spec)).join('\n')) {
      const dates=lines(v.planningDates).map(line=>scheduleRange(line,spec));
      if (dates.length) plan.dates=dates;
      else delete plan.dates;
    }
    const prior=old?.planning?.weekdays || [];
    if (week && (week.length!==prior.length || week.some(day=>!prior.includes(day)))) plan.weekdays=week;
    if (!fragment.calendar?.start && !v.schedule?.trim() && v.leadDays!==undefined &&
        readEventLead(v.leadDays)!==eventLeadDays(fragment)) {
      const days=readEventLead(v.leadDays);
      if (days==null) delete plan.leadDays;
      else plan.leadDays=days;
    }
  }
  return Object.keys(preview).length ? preview : null;
}

// LJ-QUEUE34-CALENDAR-FORM: the same realm supplies the options, the saved IDs and the condition validator.
export function environmentConditionForm(fragment,layer,spec,{part='all'}={}) {
  const event=layer==='EV' && (part==='event' || part==='all'), slice=part!=='event';
  const spatialDates=(layer==='IN' || layer==='EX') && (part==='slice' || part==='all');
  const presets=timePresets(spec);
  const showDaylight=layer==='TN' && part==='subject';
  const fields=[...(event?eventFields(fragment,spec):[]),...(slice?sliceFields(fragment,spec,presets,spatialDates,showDaylight):[])]
    .filter(field=>!['weatherTypes','excludedWeatherTypes','eventWeather'].includes(field.id) || field.options.length);
  function apply(values) {
    const next={...fragment}, c=fragment.conditions || {};
    let calendar=fragment.calendar;
    if (event) {
      const oldSchedule=scheduleValue(calendar,spec);
      const lead=values.leadDays===undefined ? eventLeadDays(fragment) : readEventLead(values.leadDays);
      const preview=updatePreview(fragment,values,spec) || {};
      if (lead!==eventLeadDays(fragment) || values.schedule!==undefined && values.schedule!==oldSchedule) {
        calendar=materialSchedule({schedule:values.schedule ?? oldSchedule,leadDays:lead},calendar,spec);
        next.eventLeadDays=lead;
        if (!calendar.start && !preview.planning && lead!=null) preview.scheduledLeadDays=lead;
        else delete preview.scheduledLeadDays;
      }
      if (values.eventAccess && (fragment.calendar?.start && !calendar?.start ||
          !legacyEventDate(fragment) && values.eventAccess!==scheduledAccess(fragment))) {
        preview.scheduledAccess=values.eventAccess;
      }
      if (Object.keys(preview).length) next.eventPreview=preview;
      else if (fragment.eventPreview?.scheduledLeadDays!=null) delete next.eventPreview;
      if (calendar?.start && values.solarDate!==undefined) {
        const yearly=values.solarDate==='year';
        if (yearly && ![3,9,12].includes(calendar.start.month)) throw Error('按年份推算只适用于春分、秋分和冬至，请切换为按上方会期');
        if (yearly!==calendar.japanSolarTerm) calendar={...calendar,japanSolarTerm:yearly};
      }
      if (calendar?.start && values.tailDays!==undefined && Number(values.tailDays)!==calendar.tailDays) {
        const days=Number(values.tailDays);
        if (!Number.isInteger(days) || days<0) throw Error('节后延续天数应为非负整数');
        calendar={...calendar,tailDays:days};
      }
    }
    if (slice) {
      const months=(Array.isArray(values.months)?values.months:String(values.months || '').split(/[,，、\s]+/u)).filter(Boolean).map(Number);
      const days=calendarWeekChoices(spec).length ? normalizeWeekdays(values.weekdays,spec)
        : values.weekdays!==undefined && !values.weekdays.length ? [] : c.weekdays;
      const edited={startTime:values.startTime,endTime:values.endTime};
      if (values.weatherTypes!==undefined) edited.weatherTypes=values.weatherTypes;
      if (values.excludedWeatherTypes!==undefined) edited.excludedWeatherTypes=values.excludedWeatherTypes;
      if (values.months!==undefined) edited.months=months;
      if (values.monthParts!==undefined) edited.monthParts=values.monthParts.map(Number);
      if (values.startDate!==undefined) edited.startDate=rangeDate(values.startDate,spec);
      if (values.endDate!==undefined) edited.endDate=rangeDate(values.endDate,spec);
      if (values.daysOfMonth!==undefined) edited.daysOfMonth=[...new Set(String(values.daysOfMonth).split(/[,，、\s]+/u).filter(Boolean).map(Number))];
      if (values.periodIds!==undefined) edited.periodIds=values.periodIds;
      if (values.seasons!==undefined) edited.seasons=values.seasons;
      if (showDaylight && values.daylightProfile!==undefined) edited.daylightProfile=values.daylightProfile;
      if (days) edited.weekdays=days;
      const conditions={...c};
      for(const [key,value] of Object.entries(edited)) {
        if (Array.isArray(value) && c[key]?.length===value.length && value.every(item=>c[key].includes(item))) continue;
        if ((Array.isArray(value) ? value.length : value) || Object.hasOwn(c,key)) conditions[key]=value;
      }
      if (JSON.stringify(conditions)!==JSON.stringify(c)) {
        validateConditions(conditions,spec);
        if (next.pendingCondition) {delete next.pendingCondition;next.clearPending=true;}
      }
      next.conditions=conditions;
      if (spatialDates && values.sliceDates!==undefined && values.sliceDates!==scheduleValue(calendar,spec)) {
        calendar=dateRanges(values.sliceDates,calendar,spec,'限定日期');
      }
      if (values.dayPart!==undefined && values.dayPart!==(calendar?.dayPart || '')) {
        calendar={...calendar};
        if (values.dayPart) calendar.dayPart=values.dayPart;
        else delete calendar.dayPart;
      }
      const solar=calendar?.timeWindows?.[0];
      if (values.solarFrom!==(solar?.from || '') || values.solarTo!==(solar?.to || '')) {
        if (Boolean(values.solarFrom)!==Boolean(values.solarTo)) throw Error('请完整选择日照时段起止');
        calendar={...calendar};
        if (values.solarFrom) calendar.timeWindows=[{from:values.solarFrom,to:values.solarTo},...(calendar.timeWindows||[]).slice(1)];
        else if (calendar.timeWindows?.length>1) calendar.timeWindows=calendar.timeWindows.slice(1);
        else delete calendar.timeWindows;
      }
    }
    if (calendar && Object.keys(calendar).length) {next.calendar=calendar;delete next.clearCalendar;}
    else if (fragment.calendar) {delete next.calendar;next.clearCalendar=true;}
    if (event && fragment.calendar?.start && !next.calendar?.start) next.dateTrigger=false;
    else if (event && values.eventAccess && (next.calendar?.start || legacyEventDate(next))) {
      const automatic=values.eventAccess==='automatic';
      if (next.calendar?.start && !fragment.calendar?.start || automatic!==materialHasDateTrigger(next,'EV')) next.dateTrigger=automatic;
    }
    if (layer==='EV' && slice && next.dateTrigger && !next.calendar?.start) {
      const dateLimited=conditions=>Boolean(conditions.startDate || conditions.months?.length || conditions.monthParts?.length || conditions.daysOfMonth?.length);
      if (dateLimited(c) && !dateLimited(next.conditions)) next.dateTrigger=false;
    }
    return next;
  }
  return {fields,apply,onFieldChange:(id,values)=>materialTimePresetChange(id,values,presets)};
}

export function fragmentConditionText(library, fragment, { compact = false, listSummary = false, data, asParts = false, calendarSpec } = {}) {
  if (!fragment) return asParts ? [] : '';
  const calendar = fragment.calendar;
  const category = library?.categories?.[fragment.categoryId];
  const spec = calendarSpec!==undefined ? calendarSpec :
    data ? materialCalendarFor(data,fragment,category) : library?.calendarByRealm?.[fragment.realmId || category?.realmId];
  const monthName = month => spec?.months?.[month-1]?.name || month+'月';
  const weekdayLabel = days => spec?.weekMode && spec.weekMode!=='seven_day'
    ? calendarWeekChoices(spec).filter(([id])=>days?.includes(id)).map(([,label])=>label).join('、')
    : formatWeekdaysLabel(days);
  const describeRanges = ranges => ranges.map(({ start, end }) => {
    const first = describeDate(start,spec), last = describeDate(end,spec);
    return last && last !== first ? first + ' 至 ' + last : first;
  }).join('、');
  // LJ-JAPAN-EVENT-CONDITIONS: show the site's conditions separately from when its writing reference can appear.
  const preview = fragment.officialJapanEvent && fragment.eventPreview;
  const plan = preview?.planning;
  const hasWritingReference = !asParts && !fragment.pendingCondition && preview && (plan || calendar?.leadDays);
  if (listSummary) {
    const dates = calendar?.start ? describeRanges([calendar,...(calendar.additionalDates || [])]) : '';
    const mode = fragment.dateTrigger ? '按日期' : fragment.eventPreview?.placeNames?.length || fragment.eventPreview?.venueScopes?.length ? '地点与会期' : '提词／关联';
    const conditions = fragmentConditionText(library,fragment,{compact:true,data,calendarSpec:spec});
    return [dates && !conditions.includes(dates) && dates,conditions,mode].filter(Boolean).join(' · ');
  }
  if (isUniversalMaterial(fragment) && !hasWritingReference) {
    if (asParts) return fragment.eventPreview ? ['不限地域','不限时间和天气'] : ['通用','不限地区、日期、时段和天气'];
    return compact ? '通用' : '通用 · 不限地区、日期、时段和天气';
  }
  const c = fragment.conditions || {}, parts = [fragment.regionId === MATERIAL_ANY_REGION_ID ? '不限地域' : library.regions[fragment.regionId]?.name || '地域待指定'];
  if (fragment.scopeNote && fragment.manualOnly!==false && !(asParts && isManualSlice(fragment))) parts.push('特定挂载：' + fragment.scopeNote);
  if (fragment.pendingCondition) parts.push('条件待核，暂不取用');
  const ranges = calendar?.start ? [calendar, ...(calendar.additionalDates || [])] : [];
  if (calendar?.start) {
    if (asParts) parts.push(...ranges.map(range=>describeRanges([range])));
    else parts.push(describeRanges(ranges));
  }
  if (c.daylightProfile) parts.push('日照 · '+materialDaylightLabels[c.daylightProfile]);
  if (calendar?.dayPart) parts.push(calendar.dayPart === 'day' ? '白天' : '夜间');
  if (calendar?.timeWindows?.length) parts.push(calendar.timeWindows.map(w => (w.from === 'night' && w.to === 'predawn') ? '夜间' : w.from === w.to ? periodNames[w.from] : periodNames[w.from] + '至' + periodNames[w.to]).join('、'));
  if (calendar?.leadDays && !hasWritingReference) parts.push('提前' + calendar.leadDays + '天');
  if (calendar?.tailDays && !hasWritingReference) parts.push('结束后' + calendar.tailDays + '天');
  if (c.months?.length) parts.push(asParts || spec?.months?.length ? c.months.map(monthName).join('、') : c.months.join('、') + '月');
  if (c.seasons?.length) parts.push(c.seasons.map(id=>calendarSeasonLabel(id,spec)).join('、'));
  if (c.daysOfMonth?.length) parts.push('每月'+c.daysOfMonth.join(asParts?'日、':'、')+'日');
  if (c.periodIds?.length) parts.push(c.periodIds.map(id=>spec?.customPeriods?.find(period=>period.id===id)?.name || id).join('、'));
  if (c.monthParts?.length) parts.push(c.monthParts.map(part => ['上旬', '中旬', '下旬'][part]).join('、'));
  if (c.startDate) parts.push(displayCalendarMonthDay(c.startDate,spec) + ' 至 ' + displayCalendarMonthDay(c.endDate,spec));
  const onsiteWeekdays = weekdayLabel(c.weekdays);
  const onsiteHours = c.startTime ? c.startTime + ' 至 ' + c.endTime : '';
  if (onsiteWeekdays) parts.push(onsiteWeekdays);
  if (onsiteHours) parts.push(onsiteHours);
  const weather=[];
  if (c.weatherTypes?.length || c.excludedWeatherTypes?.length) {
    const labels = calendarWeatherLabels(spec);
    for(const [ids,prefix] of [[c.weatherTypes,''],[c.excludedWeatherTypes,'排除']]) {
      if (!ids?.length) continue;
      const names=ids.map(id=>labels.get(id) || '当地未设此天象');
      if (asParts) weather.push(...names.map(name=>prefix+name));
      else weather.push(prefix+names.join('／'));
    }
    parts.push(...weather);
  }
  if (!compact && !calendar && !fragment.pendingCondition && !c.seasons?.length && !c.daysOfMonth?.length && !c.periodIds?.length && !c.months?.length && !c.monthParts?.length && !c.weekdays?.length && !c.startDate && !c.startTime && !weather.length) parts.push('不限时间和天气');
  if (asParts) return parts;
  if (!hasWritingReference) return parts.join(' · ');

  const planningWeekdays = weekdayLabel(plan?.weekdays);
  const summary = '现场 ' + (onsiteWeekdays || onsiteHours || '按会期')
    + ' · 写作参考 ' + (planningWeekdays || (plan ? '按参考时段' : calendar?.leadDays ? '可提前' + calendar.leadDays + '天' : '看会期说明'));
  if (compact) return [summary,...weather].join(' · ');
  const placeNames = preview.placeNames || [];
  const areas = [...new Set((preview.venueScopes || []).map(rule => rule.area.join('')))];
  const referenceTimes = [];
  if (plan) {
    const months = plan.months || (!plan.dates?.length && !ranges.length ? c.months : null);
    const planDates = months?.length ? months.map(monthName).join('、')
      : describeRanges(plan.dates?.length ? plan.dates : ranges) || (c.startDate && c.startDate + ' 至 ' + c.endDate);
    if (planDates) referenceTimes.push(planDates);
    if (planningWeekdays) referenceTimes.push(planningWeekdays);
    if (plan.yearCycle?.length) referenceTimes.push('限' + plan.yearCycle.map(index => '子丑寅卯辰巳午未申酉戌亥'[index] + '年').join('、'));
    if (plan.leadDays) referenceTimes.push('可在参考时段前' + plan.leadDays + '天准备');
  }
  return [
    summary,
    '现场条件 ' + parts.slice(placeNames.length && fragment.regionId === MATERIAL_ANY_REGION_ID ? 1 : 0).join(' · '),
    areas.length && '相关地区 ' + areas.join('、'),
    placeNames.length && '活动地点 ' + placeNames.join('、'),
    referenceTimes.length && '写作参考时段 ' + referenceTimes.join(' · '),
    calendar?.tailDays && !plan && '活动结束后' + calendar.tailDays + '天内还可回顾',
  ].filter(Boolean).map(line => /[。！？]$/.test(line) ? line : line + '。').join('');
}
