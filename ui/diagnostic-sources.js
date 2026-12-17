import { jumpLabel } from './jump-label.js';
import {guardDateState} from '../src/guard-diagnostics.js';
import {redactCredentialText} from '../src/sub-api-text.js';
import {storyClockPeriod} from '../src/story-time-nodes.js';
import {calendarSeasonLabel} from '../src/calendar-seasons.js';
import {daylightLabel} from '../src/realm-daylight.js';
import {MATERIAL_LAYER_LABELS} from '../src/material-catalog.js';
import {esc as escapeHtml} from './dom.js';
import {weatherBadge} from './material-labels.js';
import {calendarWeatherLabels,weatherCalendar} from '../src/gregorian-preset.js';
import {weatherTypeIds} from '../src/material-conditions.js';

const locationMethods={traffic:'出发 · 目的地',location:'地点注释 · 目的地',append:'地图追加',address:'完整地址'};
const join=items=>items.filter(Boolean).join(' · ');
const clockText=point=>Number.isInteger(point?.hour) && Number.isInteger(point.minute)
  ? [point.hour,point.minute].map(n=>String(n).padStart(2,'0')).join(':') : '';

function boundaryName(pair) {
  if (!pair) return '';
  const [start,end]=pair.split(' … ');
  return start?.startsWith('<') && end==='</'+start.slice(1) ? start : pair;
}

function trace(source,kind,diagnostic) {
  if (kind==='calendar' || source?.source==='calendar_focus') return {who:'日历试算',scope:'沙盘条件'};
  if (!source) return {who:'未记录',scope:''};
  if (source.semanticScene || source.source==='focus') return {who:'副 AI',scope:'场景识别'};
  const input=source.source==='current_user', history=source.source==='assistant_history';
  const who=input ? (kind==='actual' ? '上轮用户输入' : diagnostic.previewInput==='draft' ? '输入框草稿' : '本轮用户输入')
    : history ? (source.historyIndex ? '向上第 '+source.historyIndex+' 层 AI' : 'AI 历史回复') : '未记录';
  const boundary=boundaryName(source.inputBoundary || (source.path==='current_user_tag' && source.tagNames?.[0]));
  const priority=source.path==='priority' || source.hasPriorityTags;
  const tag=source.usedTag || (priority && source.tagNames?.length===1 ? source.tagNames[0] : '');
  const via=locationMethods[source.locationSource];
  const scope=join([boundary,tag ? '<'+tag+'>' : priority ? '优先标签（未区分）' : '',via]);
  if (scope) return {who,scope};
  if (history && source.path==='visible') return {who,scope:'无优先标签 · 正文（排除后）'};
  if (input && source.path==='current_user_full') return {who,scope:'全文（排除后）'};
  return {who,scope:'未记录范围'};
}

function field(key,label,value,source,kind,diagnostic,{note='',empty='未读到'+label,excerpt=''}={}) {
  const off=diagnostic.reason==='master_off';
  const missing=off || !value;
  const route=missing && !source ? {who:'',scope:''} : trace(source,kind,diagnostic);
  const sample=kind==='calendar' ? value : source?.excerpt || excerpt;
  return {key,label,value:off?'自动扫描关闭':value || empty,missing,source,...route,
    excerpt:!off && sample ? redactCredentialText(String(sample)).slice(0,80) : '',note:off?'':note};
}

function readPlaces(record,kind,place) {
  const d=record?.diagnostics || {}, match=d.placeMatch, admin=match?.activeAdministrativeContext;
  const evidence=match?.matches || [];
  const ids=match?.directPlaceIds ?? d.livingAreaExpansion?.directPlaceIds ?? [];
  const inputs=place?.entries?.length ? place.entries : ids.map(id=>({id}));
  // LJ-DIAG-NAMED-ALIAS · 地区和地点可各自按登记别名命中。
  const districtAlias=pair=>pair?.registeredAlias && pair.trigger ? '地区别名「'+pair.trigger+'」' : '';
  const entries=inputs.map(item=>{
    const hit=evidence.find(x=>x.id===item.id);
    const source=item.source || hit?.source || (item.id===admin?.id ? admin.evidence : null);
    const name=item.name || hit?.displayName || (item.id===admin?.id && admin.name);
    const trigger=item.trigger || hit?.trigger;
    const aliasNote=join([districtAlias(hit?.administrativePair || (item.id===admin?.id && admin?.evidence)),
      hit?.triggerTier==='alias' && hit.trigger && '地点别名「'+hit.trigger+'」']);
    return {...item,name,trigger,aliasNote,...field('place','所在地点',name,source,kind,d,{excerpt:trigger,note:join([aliasNote,item.detail])})};
  });
  if (!entries.length && admin?.name && !match?.ambiguousAdministrativeContext) {
    const aliasNote=districtAlias(admin.evidence);
    entries.push({id:admin.id,name:admin.name,administrative:true,trigger:admin.evidence?.trigger,aliasNote,
      ...field('place','所在地区',admin.name,admin.evidence,kind,d,{excerpt:admin.evidence?.trigger,note:aliasNote || '定位到地区'})});
  }
  const first=entries[0] || field('place','所在地点','',null,kind,d,{empty:place?.message || '未读到具体地点'});
  return {...first,entries,value:entries.length>1 ? entries.map(r=>r.value).join('、') : first.value,stopCode:place?.stopCode};
}

function independentWords(d,kind) {
  const rows=[],seen=new Set();
  for (const hit of d.materialPipeline?.evaluated || []) {
    if (!hit.directKeyword || !hit.trigger || !hit.source) continue;
    const key=JSON.stringify([hit.layer,hit.trigger,hit.source.messageIndex,hit.source.usedTag]);
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(field('keyword',MATERIAL_LAYER_LABELS[hit.layer] || '独立激活词',hit.trigger,hit.source,kind,d,{excerpt:hit.trigger}));
  }
  return rows;
}

export function diagnosticDateLabel(state) {
  const date=state?.date, spec=state?.calendarSpec;
  const month=date?.month && (spec?.months?.[date.month-1]?.name || date.month+'月');
  const day=date?.day ? date.day+'日' : ['上旬','中旬','下旬'][date?.monthPart] || '';
  const season=calendarSeasonLabel(date?.season,spec);
  return state?.stageTimeLabel || (month ? (date.year!=null ? date.year+'年':'')+month+day : season || date?.raw || '');
}

export function diagnosticScene(record,{recordKind=record?.kind,place}={}) {
  const d=record?.diagnostics || {}, channel=d.channels?.TN, sources=channel?.stateSources || {};
  const state=d.restoredStoryState || channel?.state || {}, spec=state.calendarSpec;
  const date=state.date, weekday=state.weekday?.label, precision=guardDateState(d);
  const stamp=diagnosticDateLabel(state);
  const dateValue=stamp && weekday ? stamp+'（'+weekday+'）' : stamp || weekday;
  const dateEmpty=spec?.cycleMode==='seasonal'?'未读到季节':precision==='stage'?'沿用当前舞台历法':precision==='clock-without-day'?(spec?.months?.length?'还缺故事月日':'还缺公历月日'):'未读到故事日期';
  const point=state.clockEndpoint ?? state.timeRange?.endPoint;
  const named=spec?.customPeriods?.find(p=>p.id===point?.periodId)?.name;
  const period=storyClockPeriod(state), start=clockText(state.timeRange?.start);
  const end=clockText(point);
  const clock=named ? named+(end?'（'+end+'）':'（时段）') : period ? period+'（时段）' : start && end ? start+'–'+end+'（取 '+end+'）' : end;
  const w=state.weather,sky=weatherCalendar(state),labels=calendarWeatherLabels(sky);
  const readings=weatherTypeIds(w,sky).map(id=>({id,name:labels.get(id)}));
  const weatherName=state.missingCalendar?'历法未匹配':join(readings.map(r=>r.name)) || (!labels.size?'未设天象':sources.weather?'已读到天气栏':'');
  const weather=field('weather','天气状态',weatherName,sources.weather,recordKind,d,{
    empty:'未读到天气字段',excerpt:readings.length?w?.trigger:undefined,
    note:labels.size && weatherName && (recordKind!=='actual' || record.status==='expanded') && typeof d.specialWeatherTriggered==='boolean'
      ? d.specialWeatherTriggered?'已触发特殊天气词条':'未触发特殊天气词条' : ''});
  weather.type=readings[0]?.id;
  weather.badge=weather.missing ? '' : readings.map(r=>weatherBadge(r.id,r.name,sky)).join(' ');
  return {
    date:field('date','故事日期',dateValue,sources.stageTimeLabel || sources.date || sources.weekday,recordKind,d,{
      note:date?.month && precision==='clock-without-day' ? '还缺具体几日' : '',empty:dateEmpty,excerpt:date?.raw}),
    clock:field('clock',recordKind==='actual'?'故事时刻':'当前时刻',clock,sources.clockEndpoint || sources.timeRange,recordKind,d,{excerpt:state.timeRange?.raw,note:daylightLabel(state)}),
    weather,place:readPlaces(record,recordKind,place),keywords:independentWords(d,recordKind),
  };
}

export function diagnosticSourcesHtml(record,{recordKind=record?.kind,place,esc=escapeHtml}={}) {
  const scene=diagnosticScene(record,{recordKind,place}), d=record?.diagnostics || {};
  const title=recordKind==='actual'?'上轮采用的来源':recordKind==='calendar'?'试算采用的来源':'本轮采用的来源';
  const row=entry=>{
    const {label,value,who,scope,excerpt,badge}=entry;
    const alias=entry.aliasNote && !entry.missing ? '<small class="lj-trace-alias">'+esc(entry.aliasNote)+'</small>' : '';
    const cells='<span class="field">'+esc(label)+'</span><span class="result">'+(badge || esc(value))+alias+'</span>'+
      '<span class="from">'+esc(who)+'</span><span class="scope">'+esc(scope)+'</span>';
    if (!excerpt) return '<div class="lj-diag-trace">'+cells+'</div>';
    return '<details><summary class="lj-diag-trace">'+cells+'</summary><div class="lj-diag-excerpt">采用片段　'+esc(excerpt)+'</div></details>';
  };
  const headings='<div class="lj-diag-trace is-head"><span>识别项</span><span>采用结果</span><span>消息来源</span><span>读取范围</span></div>';
  const places=scene.place.entries.length ? scene.place.entries : [scene.place];
  const empty=d.materialPipeline ? '未命中' : '未记录';
  const keywords=scene.keywords.length ? '<section class="lj-diag-evidence">'+scene.keywords.map(row).join('')+'</section>' : '';
  const head='<div class="lj-diag-source-head"><h3>'+title+'</h3><button type="button" class="lj-diag-fix-btn" data-lj-diag-settings="reading">'+jumpLabel('diagnostic','settings','读取范围设置')+'</button></div>';
  const lines=[scene.date,scene.clock,scene.weather,...places].map(row).join('');
  return '<div class="lj-diag-sources">'+head+'<section class="lj-diag-evidence">'+headings+lines+'</section>'+
    '<div class="lj-diag-keywords"><h3>独立激活词</h3>'+(keywords || '<span>'+empty+'</span>')+'</div></div>';
}
