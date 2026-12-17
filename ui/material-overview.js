import {isManualSlice, materialCalendarFor, materialHasDateTrigger, materialPromptHeading, materialRegionPath, MATERIAL_ANY_REGION_ID} from '../src/material-library.js';
import {parseMaterialNumberQuery} from '../src/material-numbers.js';
import {calendarWeekChoices, formatWeekdaysLabel} from '../src/material-conditions.js';
import {tnWakeMode} from '../src/tn-auto-regional.js';
import {canonicalPlaceTypeNode} from '../src/place-taxonomy-v3.js';
import {spatialMaterialCategory} from '../src/spatial-place-types.js';
import {badgeLetters} from '../src/spatial-category-badge.js';
import {describeDate, fragmentConditionText} from './environment-condition-editor.js';
import {emissionOptions} from './material-editor-data.js';
import {normalizeSearchText} from '../src/search-text.js';
import {eventPhaseParagraphs} from '../src/material-leaf-import.js';
import {isEventAreaRule} from '../src/event-venues.js';

// LJ-R62-OVERVIEW — list and detail read the same subject, keeping slice limits separate from wake modes.
const unique=values=>[...new Set(values.map(value=>value?.trim()).filter(Boolean))];
const hasVenue=f=>Boolean(f.venueTypeIds?.length || f.eventPreview?.placeNames?.length || f.eventPreview?.venueScopes?.length);
const range=(first,last)=>last && first!==last ? first+' 至 '+last : first;
const headingLabels={none:'隐藏标题',formal:'展示全名',category:'按分类名显示'};

export const materialBodyName=(layer,folder=false)=>layer==='TN'?'环境正文':layer==='EV'?'活动正文':folder?'泛类正文':'通用正文';

// LJ-R62-BROWSE2-EVENT · 公布的场馆名并不等于实际用于判断地点的分组。
export function eventAreaNames(area,anchors,areaNames) {
  return areaNames ?? anchors.filter(n=>area.some(a=>a===n || a.replace(/[市区县都道府町村県]$/u,'')===n));
}

// LJ-PILOT-EV-REFERENCE · 参考和限制分开保存。只合并显示完全相同的时段或整组天气。
export function eventReferenceMatches(preview,conditions) {
  const weather=new Set(preview?.weatherTypes);
  const allowed=new Set(conditions?.weatherTypes);
  return {
    time:Boolean(preview?.startTime && preview.endTime && preview.startTime===conditions?.startTime && preview.endTime===conditions.endTime),
    weather:weather.size>0 && weather.size===allowed.size && [...weather].every(id=>allowed.has(id)),
  };
}

export function eventVenueGroups(fragments) {
  const rows=new Map();
  const add=(area,anchors,names,{areaNames,areaId,links})=>{
    const group={area,anchors,names,...(areaNames && {areaNames}),...(areaId!==undefined && {areaId}),...(links?.length && {links})};
    if (area.length || anchors.length || names.length) rows.set(JSON.stringify(group),group);
  };
  for (const {eventPreview:event} of fragments) {
    if (!event) continue;
    const covered=new Set();
    for (const group of event.venueScopes || []) {
      const anchors=unique(group.anchors || []), names=unique(group.names || []);
      add(group.area || [],anchors,names,group);
      for (const name of [...anchors,...names]) covered.add(name);
    }
    add([],unique(event.placeNames || []).filter(name=>!covered.has(name)),[],{links:event.placeLinks});
  }
  return [...rows.values()];
}

export function eventLeadText(part) {
  const calendar=part.fragment.calendar;
  if (!calendar?.start || !calendar.leadDays) return '';
  const label='预热'+calendar.leadDays+'天';
  if (!part.body?.trim() && !part.hasText) return label+' · 暂无可用正文';
  if (part.fragment.eventPreview?.leadOnly) return label+' · 预热切片';
  const paragraphs=part.record ? undefined : calendar.phaseParagraphs?.before;
  if (paragraphs==null && !part.body) return label;
  return label+(eventPhaseParagraphs({stage:'before',paragraphs},part.body)?.length?' · 预热正文':' · 沿用正文');
}

export function eventLeadSummary(parts) {
  const active=parts.filter(p=>p.on!==false && p.hasText);
  if (!active.length) return unique(parts.map(p=>eventLeadText({...p,body:'',hasText:false})));
  const leads=active.filter(p=>p.fragment.eventPreview?.leadOnly);
  const ordinary=active.filter(p=>!p.fragment.eventPreview?.leadOnly);
  const labels=unique((ordinary.length?ordinary:active).map(eventLeadText));
  if (!leads.length) return labels;
  const periods=unique([...leads.map(eventLeadText),...labels].map(label=>label.split(' · ')[0]));
  return periods.map(period=>period+' · 优先预热切片');
}

export function materialWakeText(mode) {
  return ({'条件内提词':'满足条件并提到激活词','提词／关联':'独立激活词或手动挂接','按日期':'范围内按日期自动','不限地域 · 自动':'全局自动'})[mode] || mode;
}

export function eventWakeText(s,{modes,words,keywordGate}) {
  const parts=[s.base,...s.slices].filter(p=>p?.hasText);
  const direct=words.length>0;
  const text=modes.map(mode=>{
    switch(mode) {
      case '按日期': return '范围内到期自动激活';
      case '场馆与会期': return '会期内到场';
      case '场馆关联': return '到场时激活';
      case '类别与会期': return '会期内到达适用类别的场所';
      case '类别关联': return '到达适用类别的场所';
      case '地区与会期': return '会期内身处指定地区';
      case '地区关联': return '身处指定地区';
      case '提词／关联':
        if(!direct)return '关联时激活';
        if(keywordGate)return '在适用范围内按条件提词';
        if(parts.length===1 && parts[0].fragment.environmentRole!=='slice' && !parts[0].fragment.eventPreview?.leadOnly)return '直接提及可随时激活';
        return s.base?.hasText?'直接提及可带出活动正文':'直接提及仍需符合切片条件';
      default:return mode;
    }
  });
  return text.join(' · ');
}

export function materialEmissionText(cat) {
  return ({auto:'自动判断',skip:'不发送给 AI',flatten:'跳过本层目录名',subject_only:'发送词条名称供 AI 识别'})[cat?.semanticEmission || 'auto'];
}

function eventOverview(f,cat,lib,data,result) {
  const {calendar,conditions:c={}}=f, preview=f.eventPreview || {};
  const spec=data ? materialCalendarFor(data,f,cat) : lib.calendarByRealm?.[f.realmId || cat.realmId];
  const monthName=m=>spec?.months?.[m-1]?.name || m+'月';
  const ranges=rows=>rows.map(row=>range(describeDate(row.start,spec),describeDate(row.end,spec))).join('、');
  const dates=calendar?.start ? ranges([calendar,...(calendar.additionalDates || [])]) : '';
  let schedule=dates;
  if (calendar?.japanSolarTerm) schedule=({3:'春分',9:'秋分',12:'冬至'}[calendar.start?.month] || dates)+' · 按年推算';
  if (!schedule && materialHasDateTrigger(f,'EV')) {
    if (c.startDate && c.endDate) schedule=range(c.startDate,c.endDate);
    else if (c.months?.length && c.daysOfMonth?.length) schedule=c.months.map(monthName).join('、')+c.daysOfMonth.join('、')+'日';
  }
  if (dates && !hasVenue(f) && !materialHasDateTrigger(f,'EV')) schedule='会期限定 · '+schedule;
  const leadDays=calendar?.leadDays ?? preview.planning?.leadDays;
  if (leadDays) schedule=[schedule,'预热'+leadDays+'天'].filter(Boolean).join(' · ');

  const scopes=preview.venueScopes || [];
  result.venues.push(...(preview.placeNames?.length ? preview.placeNames :
    scopes.flatMap(rule=>rule.anchors?.length ? rule.anchors : rule.names || [])));
  const areas=unique(scopes.map(rule=>rule.area?.join('')));
  if (areas.length) result.references.push('相关地区 · '+areas.join('、'));
  const plan=preview.planning;
  if (plan) {
    const months=plan.months || (!plan.dates?.length && !dates ? c.months : null);
    const period=months?.length ? months.map(monthName).join('、') : plan.dates?.length ? ranges(plan.dates) :
      dates || (c.startDate && range(c.startDate,c.endDate));
    const days=spec?.weekMode==='custom_cycle' ? calendarWeekChoices(spec).filter(([id])=>plan.weekdays?.includes(id)).map(([,name])=>name).join('、') : formatWeekdaysLabel(plan.weekdays);
    const years=plan.yearCycle?.map(index=>'子丑寅卯辰巳午未申酉戌亥'[index]+'年').join('、');
    const timing=[period,days,years,plan.leadDays && '可提前'+plan.leadDays+'天准备',plan.floatingSession && '场次浮动'].filter(Boolean);
    if (timing.length) result.references.push('会期条件 · '+timing.join(' · '));
    const moreDays=days && !c.weekdays?.every(w=>plan.weekdays?.includes(w));
    const extra=[period!==dates && period,moreDays && days,years,
      plan.floatingSession && '场次浮动，超过14天的会期需同时提及活动名'].filter(Boolean);
    if (extra.length) result.eventRules.push(extra.join(' · '));
    if (plan.note) result.references.push('会期说明 · '+plan.note);
  }
  if (preview.requiresYear) {
    result.references.push('需指定年份');
    result.eventRules.push('需指定年份');
  }
  if (preview.timingNote) result.references.push('日期说明 · '+preview.timingNote);
  return schedule;
}

export function overviewFor(node,s,lib,data) {
  const result={modes:[],schedule:'',venues:[],references:[],scoped:0,keywordSlices:0,words:[],headings:[],emission:'',badge:''};
  const cat=s.cat || lib?.categories?.[node.categoryId];
  if (!cat || node.kind==='layer') return result;
  const layer=node.layer || cat.layer, spatial=layer==='IN' || layer==='EX';
  if (!spatial && s.folder) {
    result.emission=emissionOptions.find(option=>option.value===(cat.semanticEmission || 'auto'))?.label || '';
    return result;
  }
  const slices=s.slices || [];
  const parts=[s.base,...slices].filter(Boolean), fragments=parts.map(p=>p.fragment);
  const ownWords=!spatial && fragments.some(f=>Object.hasOwn(f,'activationKeywords'));
  result.words=unique(ownWords ? fragments.flatMap(f=>f.activationKeywords || []) : cat.activationKeywords || []);
  result.scoped=slices.filter(({fragment:f})=>isManualSlice(f)).length;
  if (spatial) {
    const street=cat.nodeRole==='material_tag' || node.spatialKind==='material_tag';
    if (!street && !cat.parentId && !canonicalPlaceTypeNode(cat.id)) {
      result.badge=cat.badgeText || badgeLetters(cat.name,layer==='EX'?'外':'内');
    }
    if (s.folder && !s.base?.hasText && !slices.length && !result.words.length) return result;
    result.keywordSlices=slices.filter(({fragment:f})=>f.activationKeywords?.length).length;
    result.modes.push(street?'街景素材':'命中场所');
    if (street || result.words.length) result.modes.push('提词／关联');
  } else if (layer==='TN') {
    const id=node.regionId || fragments[0]?.regionId || MATERIAL_ANY_REGION_ID;
    const path=id===MATERIAL_ANY_REGION_ID || lib.regions?.[id] ? materialRegionPath(lib,id).map(row=>row.id) : [id];
    const automatic=tnWakeMode(cat,id,path)==='auto_regional';
    const area=fragments.some(f=>f.eventPreview?.venueScopes?.some(isEventAreaRule));
    const site=fragments.some(f=>f.eventPreview?.placeNames?.length || f.eventPreview?.venueScopes?.some(row=>!isEventAreaRule(row)));
    const type=fragments.some(f=>f.venueTypeIds?.length);
    if (automatic) result.modes.push(area || site || type?'指定范围自动':id===MATERIAL_ANY_REGION_ID?'不限地域 · 自动':'地区自动');
    if (area) result.modes.push('整区生效');
    if (site) result.modes.push('指定地点');
    if (type) result.modes.push('指定类别');
    result.keywordGate=fragments[0]?.keywordGate ?? cat.keywordGate;
    result.requiresKeyword=!!result.keywordGate && !automatic;
    if (result.requiresKeyword) result.modes.push('条件内提词');
    else if (!result.keywordGate && (!automatic || result.words.length)) result.modes.push('提词／关联');
  } else if (layer==='EV') {
    result.keywordGate=fragments[0]?.keywordGate ?? cat.keywordGate;
    result.eventRules=[];
    const area=f=>f.eventPreview?.venueScopes?.some(isEventAreaRule);
    const site=f=>f.eventPreview?.placeNames?.length || f.eventPreview?.venueScopes?.some(row=>!isEventAreaRule(row));
    const date=f=>!f.eventPreview?.localScope && !area(f) && materialHasDateTrigger(f,'EV');
    if (fragments.some(date)) result.modes.push('按日期');
    if (fragments.some(f=>area(f) && f.calendar?.start)) result.modes.push('地区与会期');
    if (fragments.some(f=>area(f) && !f.calendar?.start)) result.modes.push('地区关联');
    if (fragments.some(f=>site(f) && f.calendar?.start)) result.modes.push('场馆与会期');
    if (fragments.some(f=>site(f) && !f.calendar?.start)) result.modes.push('场馆关联');
    if (fragments.some(f=>f.venueTypeIds?.length && f.calendar?.start)) result.modes.push('类别与会期');
    if (fragments.some(f=>f.venueTypeIds?.length && !f.calendar?.start)) result.modes.push('类别关联');
    if (result.words.length || !result.modes.length || fragments.some(f=>!date(f) && !hasVenue(f))) result.modes.push('提词／关联');
    result.schedule=unique(fragments.map(f=>eventOverview(f,cat,lib,data,result))).join(' ／ ');
    result.venues=unique(result.venues);
    result.references=unique(result.references);
    result.eventRules=unique(result.eventRules);
  }
  result.headings=unique(parts.map(part=>{
    const heading=part.entry?.package?.promptHeading || materialPromptHeading(part.fragment,cat,lib.categories);
    let label=headingLabels[heading.mode];
    if (spatial && heading.mode==='category') {
      label=cat.displayTitle?.trim() ? '按指定标题合并'
        : spatialMaterialCategory(lib.categories,cat.id)?.expansionTagSourceId ? '按归纳签合并' : '按分类名合并';
    }
    return [label,heading.mode!=='none' && heading.title].filter(Boolean).join(' · ');
  }));
  return result;
}

// Only the two slice lists use positional search. A search for 1月 must not match 11月.
export function sliceMatcher(query) {
  const terms=normalizeSearchText(parseMaterialNumberQuery(query) || query).trim().split(/\s+/u).filter(Boolean);
  if (!terms.length) return null;
  return (label,number)=>{
    const text=normalizeSearchText(label);
    return terms.every(word=>{
      if (/^#\d+$/u.test(word)) return Number(word.slice(1))===number;
      for(let i=text.indexOf(word);i>=0;i=text.indexOf(word,i+1)){
        if (/^\d/u.test(word) && /\d/u.test(text[i-1])) continue;
        if (/\d$/u.test(word) && /\d/u.test(text[i+word.length])) continue;
        return true;
      }
      return false;
    });
  };
}

export function cardConditions(lib,f,data) {
  return fragmentConditionText(lib,f,{data,asParts:true});
}

// LJ-PILOT-TN-LIMITS · 环境条件按真实归属显示，其他通道的相同时刻只作切片列表摘要。
export function sliceClockSummary(layer,pieces) {
  if(layer==='TN' || pieces.length<2)return '';
  const {startTime,endTime}=pieces[0].conditions || {};
  return startTime && endTime && pieces.every(f=>f.conditions?.startTime===startTime && f.conditions.endTime===endTime)
    ? startTime+' 至 '+endTime : '';
}
