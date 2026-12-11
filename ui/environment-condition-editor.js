import {calendarMonthDays} from '../src/material-calendar-axis.js';
import {calendarWeekChoices, normalizeWeekdays, validateConditions} from '../src/material-conditions.js';
import {parseCalendarNumberToken} from '../src/story-calendar-tokens.js';
import {structuredClock} from '../src/story-time-nodes.js';

export const weatherOptions = [
  ['clear','晴朗'],['cloudy','阴天／多云'],['rain','下雨'],['light_rain','小雨'],['steady_rain','持续降雨'],['heavy_rain','大雨／雷雨'],
  ['snow','降雪'],['light_snow','小雪'],['heavy_snow','大雪'],['snow_cover','积雪'],['typhoon_approach','台风前夕'],
  ['typhoon','台风天气'],['post_typhoon','台风过后'],['strong_wind','强风'],['not_raining','已经停雨'],
].map(([value,label])=>({value,label}));
export function weatherFor(spec) {
  const options=new Map(weatherOptions.map(option=>[option.value,option]));
  for (const weather of spec?.customWeathers || []) options.set(weather.id,{value:weather.id,label:weather.name});
  return [...options.values()];
}

export const periodNames={predawn:'凌晨',dawn:'清晨',morning:'上午',midday:'正午',afternoon:'午后',evening:'傍晚',night:'夜间',late_night:'深夜',daylight:'白天'};
const lines=value=>[...new Set(String(value || '').split(/\r?\n/u).map(line=>line.trim()).filter(Boolean))];
const hhmm=minutes=>[Math.floor(minutes/60),minutes%60].map(value=>String(value).padStart(2,'0')).join(':');
export const MATERIAL_TIME_PRESETS=Array.from({length:8},(_,i)=>{
  const startTime=hhmm(i*180),endTime=hhmm(i*180+179);
  return {id:startTime.slice(0,2)+'_'+String((i+1)*3).padStart(2,'0'),label:startTime+'—'+endTime,startTime,endTime};
});
function timePresets(spec) {
  const labels = spec?.clockMode==='twelve_shichen' ? [...'子丑寅卯辰巳午未申酉戌亥'].map(name=>name+'时') :
    spec?.clockMode==='eight_natural' ? ['凌晨','晨','朝','昼','晡','昏','夜','深夜'] : null;
  if (!labels) return MATERIAL_TIME_PRESETS;
  return labels.map(name=>{
    const clock=structuredClock(name,spec).endPoint;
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
    return month+(point.ordinal===-1 ? '最后一个' : '第'+point.ordinal+'个')+weekday;
  }
  return month+(point.day===-1 ? (month.endsWith('月')?'底':'月底') : point.day+'日');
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
  const floating=/^(?:第([一二三四五六七八九十百千\d]+)个?|最后一个)(.+)$/u.exec(text);
  if (!floating) return null;
  const choices=calendarWeekChoices(spec);
  const dayName=spec?.weekMode==='custom_cycle' ? floating[2] : floating[2].replace(/^星期|^礼拜/u,'周').replace('天','日');
  const weekday=choices.find(([,label])=>label===dayName)?.[0];
  const ordinal=floating[1] ? parseCalendarNumberToken(floating[1]) : -1;
  return weekday!==undefined && (ordinal===-1 || ordinal>=1 && ordinal<=Math.ceil(days/choices.length)) ? {month,weekday,ordinal} : null;
}

function scheduleRange(line,spec) {
  const point=editableDate(line,spec);
  if (point) return {start:point,end:point};
  for (const split of line.matchAll(/至|～|~/gu)) {
    const start=editableDate(line.slice(0,split.index),spec);
    const end=editableDate(line.slice(split.index+1),spec);
    if (start && end) return {start,end};
  }
  throw new Error('会期请填写本历法有效的月日，或该月第几个星期／曜名；每行填写一段。');
}
export function materialSchedule(values,original,spec) {
  const calendar={...original};
  const ranges=lines(values.schedule).map(line=>scheduleRange(line,spec));
  if (ranges.length) {
    Object.assign(calendar,ranges[0],{event:true});
    if (ranges.length>1) calendar.additionalDates=ranges.slice(1); else delete calendar.additionalDates;
  } else {
    for (const key of ['start','end','additionalDates','event','leadDays','tailDays','phaseParagraphs','japanSolarTerm']) delete calendar[key];
  }
  const lead=Number(values.leadDays || 0);
  if (!Number.isInteger(lead) || lead<0 || lead>14) throw new Error('节前预热天数请填 0 至 14 的整数');
  if (calendar.start && (lead || original?.leadDays!==undefined)) calendar.leadDays=lead;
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

function eventFields(fragment,spec) {
  const preview=fragment.eventPreview || {}, cal=fragment.calendar;
  const month=spec?.months?.[0]?.name || '5月';
  const choices=calendarWeekChoices(spec);
  const sample=choices.length ? month+'第2个'+(spec?.weekMode==='custom_cycle' ? choices[0][1] : '星期五') : month+'5日 至 '+month+'8日';
  const planningWeek=weekdayField(preview.planning?.weekdays,spec);
  return [
    {id:'placeNames',label:'关联举办场馆名（每行一个）',value:(preview.placeNames || []).join('\n'),multiline:true,rows:2},
    {id:'schedule',label:'会期（每行一段）',value:scheduleValue(cal,spec),multiline:true,rows:2,placeholder:'例：'+sample},
    {id:'leadDays',label:'节前预热天数（0～14）',type:'number',value:String(cal?.leadDays ?? preview.planning?.leadDays ?? 0)},
    ...(preview.planning || preview.timingNote || fragment.officialJapanEvent ? [
      {id:'planningNote',label:'会期参考说明',value:preview.planning?.note || '',advanced:true},
      ...(planningWeek ? [{id:'planningWeekdays',label:'会期参考适用星期',...planningWeek,advanced:true}] : []),
      {id:'timingNote',label:'举办时间说明',value:preview.timingNote || '',advanced:true},
    ] : []),
  ];
}

function rangeDate(value,spec) {
  const text=String(value || '').trim();
  if (!text || !spec?.months?.length || /^\d+-\d+$/u.test(text)) return text;
  const point=editableDate(text,spec);
  if (!point?.day || point.day<1) throw Error('起止月日请填写本历法的月份和日期');
  return [point.month,point.day].map(n=>String(n).padStart(2,'0')).join('-');
}
function sliceFields(fragment,spec,presets) {
  const c=fragment.conditions || {};
  const week=weekdayField(c.weekdays,spec);
  const months=spec?.months?.length ? {multiple:true,options:spec.months.map((m,i)=>({value:String(i+1),label:m.name})),value:(c.months||[]).map(String)} : {pillToggle:'months',value:(c.months||[]).join('、')};
  const parts=spec?.weekMode==='ten_day_xun' ? ['上旬','中旬','下旬'] : ['上旬（1—10日）','中旬（11—20日）','下旬（21日至月底）'];
  const solarPeriods=[{value:'',label:'不限日照时段'},...Object.entries(periodNames).map(([value,label])=>({value,label}))];
  const solar=fragment.calendar?.timeWindows?.[0];
  const weather=weatherFor(spec);
  for (const [value,label] of [['breeze','微风'],['rainstorm','暴雨'],...(c.weatherTypes||[]).map(type=>[type,type])]) {
    if (!weather.some(option=>option.value===value)) weather.push({value,label});
  }
  return [
    ...(spec?.cycleMode==='seasonal' ? [{id:'seasons',label:'适用季节',multiple:true,options:['spring','summer','autumn','winter'].map((value,i)=>({value,label:'春夏秋冬'[i]})),value:c.seasons || []}] : [
    {id:'months',label:'适用月份',...months},
    {id:'monthParts',label:'上中下旬',multiple:true,options:parts.map((label,i)=>({value:String(i),label})),value:(c.monthParts||[]).map(String)},
    {id:'startDate',label:'起始月日',value:c.startDate||'',placeholder:spec?.months?.length?spec.months[0].name+'1日':'01-01',half:true},{id:'endDate',label:'结束月日',value:c.endDate||'',placeholder:spec?.months?.length?spec.months[0].name+'10日':'01-10',half:true}]),
    ...(spec?.customPeriods?.length ? [{id:'periodIds',label:'作品时段',multiple:true,options:spec.customPeriods.map(({id,name})=>({value:id,label:name})),value:c.periodIds || []}] : []),
    ...(week?[{id:'weekdays',label:spec?.weekMode==='custom_cycle'?'适用曜名':'适用星期',...week}]:[]),
    {id:'timePreset',label:'时刻快捷填写',value:materialTimePreset(c.startTime,c.endTime,presets),options:[
      {value:'none',label:'不限时刻（清空起止）',clearsFields:['startTime','endTime']},...presets.map(row=>({value:row.id,label:row.label})),{value:'custom',label:'自定时刻'}],transient:true},
    {id:'startTime',label:'开始时刻',type:'time',value:c.startTime||'',half:true},{id:'endTime',label:'结束时刻',type:'time',value:c.endTime||'',half:true},
    {id:'solarFrom',label:'当地日照时段起',value:solar?.from||'',options:solarPeriods,half:true,advanced:true},
    {id:'solarTo',label:'当地日照时段止',value:solar?.to||'',options:solarPeriods,half:true,advanced:true},
    {id:'weatherTypes',label:'适用天气',multiple:true,options:weather,value:c.weatherTypes||[]},
  ];
}

function updatePreview(fragment,v,spec) {
  const old=fragment.eventPreview, preview={...old};
  if (v.placeNames!==(old?.placeNames || []).join('\n')) {
    preview.placeNames=lines(v.placeNames);
    // Scoped nicknames and aliases can differ from the public venue list. Remove only names the author removed.
    const removed=new Set((old?.placeNames || []).filter(name=>!preview.placeNames.includes(name)));
    if (preview.venueScopes && removed.size) preview.venueScopes=preview.venueScopes.map(rule=>({...rule,
      anchors:(rule.anchors||[]).filter(name=>!removed.has(name)),names:(rule.names||[]).filter(name=>!removed.has(name))})).filter(rule=>rule.anchors.length || rule.names.length);
  }
  const week=v.planningWeekdays===undefined ? old?.planning?.weekdays : normalizeWeekdays(v.planningWeekdays,spec);
  const note=v.planningNote?.trim();
  if (preview.planning || note || week?.length) {
    preview.planning={...preview.planning};
    if (note!==undefined && note!==(old?.planning?.note || '')) preview.planning.note=note;
    if (week && week.join(',')!==(old?.planning?.weekdays || []).join(',')) preview.planning.weekdays=week;
    if (Number(v.leadDays || 0)!==(fragment.calendar?.leadDays ?? old?.planning?.leadDays ?? 0)) preview.planning.leadDays=Number(v.leadDays || 0);
  }
  if (v.timingNote!==undefined && v.timingNote.trim()!==(old?.timingNote || '')) {
    if (v.timingNote.trim()) preview.timingNote=v.timingNote.trim(); else delete preview.timingNote;
  }
  return Object.keys(preview).length ? preview : null;
}

// LJ-QUEUE34-CALENDAR-FORM: the same realm supplies the options, the saved IDs and the condition validator.
export function environmentConditionForm(fragment,layer,spec,{part='all'}={}) {
  const event=layer==='EV' && part!=='slice', slice=part!=='event';
  const presets=timePresets(spec);
  const fields=[...(event?eventFields(fragment,spec):[]),...(slice?sliceFields(fragment,spec,presets):[])];
  function apply(values) {
    const next={...fragment}, c=fragment.conditions || {};
    let calendar=fragment.calendar;
    if (event) {
      const oldSchedule=scheduleValue(calendar,spec),oldLead=calendar?.leadDays ?? fragment.eventPreview?.planning?.leadDays ?? 0;
      if (values.schedule!==oldSchedule || Number(values.leadDays || 0)!==oldLead) {
        calendar=materialSchedule(values,calendar,spec);
        if (!calendar.start && Number(values.leadDays)>0 && !fragment.eventPreview?.planning) throw Error('请先填写会期，再设置节前预热天数');
      }
      const preview=updatePreview(fragment,values,spec);
      if (preview) next.eventPreview=preview;
    }
    if (slice) {
      const months=(Array.isArray(values.months)?values.months:String(values.months || '').split(/[,，、\s]+/u)).filter(Boolean).map(Number);
      const days=calendarWeekChoices(spec).length ? normalizeWeekdays(values.weekdays,spec) : c.weekdays;
      const edited={months,monthParts:(values.monthParts||[]).map(Number),startDate:rangeDate(values.startDate,spec),endDate:rangeDate(values.endDate,spec),
        startTime:values.startTime,endTime:values.endTime,weatherTypes:values.weatherTypes};
      if (values.periodIds!==undefined) edited.periodIds=values.periodIds;
      if (values.seasons!==undefined) edited.seasons=values.seasons;
      if (days) edited.weekdays=days;
      const conditions={...c};
      for(const [key,value] of Object.entries(edited)) {
        if ((Array.isArray(value) ? value.length : value) || Object.hasOwn(c,key)) conditions[key]=value;
      }
      if (JSON.stringify(conditions)!==JSON.stringify(c)) {
        validateConditions(conditions,spec);
        if (next.pendingCondition) {delete next.pendingCondition;next.clearPending=true;}
      }
      next.conditions=conditions;
      const solar=calendar?.timeWindows?.[0];
      if (values.solarFrom!==(solar?.from || '') || values.solarTo!==(solar?.to || '')) {
        if (Boolean(values.solarFrom)!==Boolean(values.solarTo)) throw Error('请完整选择日照时段起止');
        calendar={...calendar};
        if (values.solarFrom) calendar.timeWindows=[{from:values.solarFrom,to:values.solarTo},...(calendar.timeWindows||[]).slice(1)];
        else delete calendar.timeWindows;
      }
    }
    if (calendar && Object.keys(calendar).length) {next.calendar=calendar;delete next.clearCalendar;}
    else if (fragment.calendar) {delete next.calendar;next.clearCalendar=true;}
    if (event && Boolean(next.calendar?.start)!==Boolean(fragment.calendar?.start)) next.dateTrigger=Boolean(next.calendar?.start);
    if (layer==='EV' && slice && next.dateTrigger && !next.calendar?.start) {
      const dateLimited=conditions=>Boolean(conditions.startDate || conditions.months?.length || conditions.monthParts?.length || conditions.daysOfMonth?.length);
      if (dateLimited(c) && !dateLimited(next.conditions)) next.dateTrigger=false;
    }
    return next;
  }
  return {fields,apply,onFieldChange:(id,values)=>materialTimePresetChange(id,values,presets)};
}
