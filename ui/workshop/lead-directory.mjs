// HD-LEAD-DIRECTORY · 目录只列已有对象，按同一编号和栏目把原稿附在所属目录之后。
import {materialHasDateTrigger} from '../../src/material-library.js';
import {isEventScoped} from '../../src/event-venues.js';
import {activeConditions,formatWeekdaysLabel} from '../../src/material-conditions.js';
import {calendarWeatherLabels} from '../../src/gregorian-preset.js';
import {exclusiveEntryConditionText} from '../../src/place-exclusive-entries.js';
import {describeDate} from '../environment-condition-editor.js';
import {boardDetails} from '../../src/board-presentation.js';

export const lines=items=>items.filter(Boolean).join('\n');
export const brief=items=>items.filter(Boolean).join(' · ');
export const mark=code=>'['+code+']';
export const belongs=parent=>parent?'(属'+parent+') ':'';
export const note=text=>'<!-- '+text.replaceAll('--','—')+' -->';
const attribute=value=>String(value).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
export function section(name,body,attrs={}){
  const tags=Object.entries(attrs).filter(([,v])=>v).map(([k,v])=>' '+k+'="'+attribute(v)+'"').join('');
  return body?'<'+name+tags+'>\n'+body+'\n</'+name+'>':'';
}
export const sourceTitle=p=>'「'+boardDetails(p).name+'」板块包';
export const workTitle=p=>'工程「'+(p.title||'本工程')+'」';

export function conditions(entry,spec){
  const c=activeConditions(entry.conditions);
  return brief([c&&Object.keys(c).length&&exclusiveEntryConditionText({conditions:c},{calendarSpec:spec}),
    entry.activationKeywords?.length&&'场内词：'+entry.activationKeywords.join('、'),entry.enabled===false&&'已停用']);
}

// 只有同一任务的实际收件才能改变标记。专属片在不同地点可以同号。
export function mailDrafts(p,{fresh=new Set(),pending=new Map()}={}){
  const places=new Map(),pieces=new Map(),terms=new Map();
  const sliceKey=(id,slice)=>JSON.stringify([id,slice]);
  for(const j of p.jobs||[]){
    const receipt=pending.get(j.id);
    if(!receipt&&!fresh.has(j.id))continue;
    const place=j.placeId||j.targetId,term=j.materialId||j.term?.id;
    const slice=j.savedSliceId||j.sliceId;
    const table=j.term?terms:slice?pieces:places;
    const id=j.term?term:slice?sliceKey(place,slice):place;
    if(!id)continue;
    const row=table.get(id)||{};
    if(receipt)row.pending=receipt.fields;
    else{
      row.fresh=true;
      const fields=p.freshReceipts?.find(r=>r.job===j.id)?.fields;
      row.summaryOnly=j.op==='edit'&&(fields?!fields.body:j.wanted?.length===1&&j.wanted[0]==='一句话介绍');
    }
    table.set(id,row);
  }
  return {place:id=>places.get(id),piece:(id,slice)=>pieces.get(sliceKey(id,slice)),term:r=>terms.get(r.article?.id)};
}

export function draftMark(state,opened,empty='待写'){
  const status=opened?'已展开':empty;
  return [status,state?.fresh&&'新入'].filter(Boolean).join('·');
}
export function copies(list,label,attrs,body,state,key,condition){
  const add=(text,status)=>{if(text)list.push(section(label,text,{...attrs,状态:status,...(condition&&{条件:condition})}));};
  add(body,attrs.来源==='自带'?'':state?.fresh&&!(state.summaryOnly&&key==='body')?'新入现稿':'现稿');
  if(state?.pending)add(state.pending[key],'待审回稿');
}

const unique=items=>[...new Set(items.filter(Boolean))];
const combined=items=>unique(items).join('、');
const slot=c=>c?.startTime&&c.endTime?c.startTime+'–'+c.endTime:'';
const datePart=(pt,spec)=>!spec?.months?.length&&pt?.day===-1?pt.month+'月末':describeDate(pt,spec);
function dateRanges(ranges,spec){
  return combined(ranges.map(({start,end})=>{
    const a=datePart(start,spec),b=datePart(end,spec);
    const next=end?.month<start?.month?'次年':'';
    return b&&a!==b?a+'至'+next+b:a;
  }));
}
const monthsLabel=months=>{
  const list=[...months].sort((a,b)=>a-b),ranges=[];
  if(list.length===12)return '全年';
  for(let i=0;i<list.length;i++){
    const first=list[i];
    while(list[i+1]===list[i]+1)i++;
    ranges.push(first===list[i]?first:first+'–'+list[i]);
  }
  return ranges.join('、')+'月';
};
const weatherList=(ids,labels)=>combined(ids.map(id=>labels.get(id)||'当地未设此天象'));

// 只合并时段和天气对应关系相同的月份，避免把某月的天气误套给全年。
function naturalWindows(pieces,labels){
  const times=new Map(),weather=new Map(),plain=new Set();
  for(const f of pieces){
    const c=f.conditions||{},time=slot(c);
    for(const month of c.months){
      if(!times.has(month))times.set(month,new Set());
      if(time)times.get(month).add(time);
      if(!c.weatherTypes?.length)plain.add(month);
      for(const id of c.weatherTypes||[]){
        if(!weather.has(id))weather.set(id,new Set());
        weather.get(id).add(month);
      }
    }
  }
  const hourGroups=new Map();
  for(const [month,set] of times)if(set.size){
    const time=[...set].join('、');
    if(!hourGroups.has(time))hourGroups.set(time,new Set());
    hourGroups.get(time).add(month);
  }
  const singleTime=hourGroups.size===1;
  const hours=[...hourGroups].map(([time,months])=>(singleTime?'':monthsLabel(months)+' ')+time).join('，');
  const groups=new Map();
  for(const [id,months] of weather){
    const period=monthsLabel(months);
    if(!groups.has(period))groups.set(period,[]);
    groups.get(period).push(id);
  }
  const cross=pieces.some(f=>f.conditions.startTime>f.conditions.endTime);
  const monthly=plain.size===12&&pieces.length===12&&!weather.size&&!hours;
  return brief([cross&&'跨夜至次日',hours,plain.size&&(monthly?'1–12月，每月一片':monthsLabel(plain)),
    ...[...groups].map(([months,ids])=>months+' '+weatherList(ids,labels))]);
}
function natureDetail(all,lib,spec){
  const groups=new Map();
  for(const f of all){
    if(!groups.has(f.regionId))groups.set(f.regionId,[]);
    groups.get(f.regionId).push(f);
  }
  return [...groups].map(([region,parts])=>{
    const label=lib.regions?.[region]?.name;
    const simple=!spec?.months?.length&&parts.every(({conditions:c})=>c?.months?.length&&
      Object.keys(c).every(k=>['months','weatherTypes','startTime','endTime'].includes(k)));
    const hourSets=new Map();
    if(simple)for(const {conditions:c} of parts)for(const month of c.months){
      if(!hourSets.has(month))hourSets.set(month,new Set());
      hourSets.get(month).add(slot(c));
    }
    const detail=simple&&[...hourSets.values()].every(set=>set.size===1)?
      naturalWindows(parts,calendarWeatherLabels(spec)):combined(parts.map(f=>conditions({conditions:f.conditions},spec)));
    const shared=conditions({conditions:parts[0].subjectConditions},spec);
    return brief([label,shared,detail]);
  }).join('；');
}
function activityDetail(f,lib,title,spec){
  const {eventPreview:preview={},conditions:c={},calendar,activationKeywords:words=[]}=f;
  const plan=preview.planning||{},region=lib.regions?.[f.regionId]?.name;
  const aliases=combined(words.filter(w=>w!==title));
  const ranges=calendar?.start?[calendar,...(calendar.additionalDates||[])]:[];
  const period=calendar?.japanSolarTerm?({3:'春分',9:'秋分',12:'冬至'}[calendar.start?.month]||'节气')+'（按年推算）':dateRanges(ranges,spec);
  const planned=plan.dates?.length?dateRanges(plan.dates,spec):plan.months?.length?plan.months.join('、')+'月':'';
  const {weekdays:onsite,...other}=c;
  const weekdays=formatWeekdaysLabel(onsite?.length?onsite:plan.weekdays);
  const years=plan.yearCycle?.map(index=>'子丑寅卯辰巳午未申酉戌亥'[index]+'年').join('、');
  const scopes=preview.venueScopes||[];
  const venues=combined(preview.placeNames?.length?preview.placeNames:scopes.flatMap(r=>r.anchors?.length?r.anchors:r.names||[]));
  const areas=combined(scopes.filter(r=>!r.names?.length&&!r.anchors?.length).map(r=>r.area?.join('')));
  const types=combined((f.venueTypeIds||[]).map(id=>lib.categories?.[id]?.name));
  const clock=slot(preview),weather=preview.weatherTypes;
  const lead=calendar?.leadDays??plan.leadDays;
  return brief([aliases&&(words.includes(title)?'别称 ':'激活词 ')+aliases,
    f.regionId!=='jp'&&region,period&&'登记会期 '+period+(plan.floatingSession?'（场次浮动）':'')+(weekdays?'（限'+weekdays+'）':''),
    !period&&weekdays&&'限'+weekdays,planned&&planned!==period&&'场次 '+planned,years&&'限'+years,preview.requiresYear&&'需指定年份',
    lead>0&&'提前 '+lead+' 天预热',!isEventScoped(preview)&&materialHasDateTrigger(f,'EV')&&'按日期带出',
    venues&&'相关地点 '+venues,areas&&'相关地区 '+areas,types&&'场所类别 '+types,
    conditions({conditions:f.subjectConditions},spec),conditions({conditions:other},spec),clock&&'时段参考 '+clock,
    weather?.length&&'天气参考 '+weatherList(weather,calendarWeatherLabels(spec)),f.defaultEnabled===false&&'默认停用'])||
    (words.includes(title)?'激活词为标题':'');
}
export function builtInDetail(row,lib,spec){
  const fragments=[row.fragment,...(row.attached||row.children||[]).filter(c=>c.slice).map(r=>r.fragment)].filter(Boolean);
  if(!fragments.length)return '';
  return row.layer==='TN'?natureDetail(fragments,lib,spec):combined(fragments.map(f=>activityDetail(f,lib,row.name,spec)));
}
