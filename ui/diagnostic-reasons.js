import { daylightMismatchText, evaluateConditionWindow, matchesWeatherType, weatherTypeIds } from '../src/material-conditions.js';
import { calendarWeatherLabels,weatherCalendar,calendarWeather } from '../src/gregorian-preset.js';
import { exclusiveEntryConditionText } from '../src/place-exclusive-entries.js';
import {describeDate,displayCalendarMonthDay,fragmentConditionText} from './environment-condition-editor.js';

// LJ-R11-DIAGNOSTIC-WORDING: describe what this record actually matched or missed.
const conditionFields = {
  month_mismatch: ['months'], month_part_mismatch: ['monthParts'], day_mismatch: ['daysOfMonth'], weekday_mismatch: ['weekdays'],
  date_window_mismatch: ['startDate','endDate'], time_window_mismatch: ['startTime','endTime'], weather_mismatch: ['weatherTypes'],
  season_mismatch:['seasons'], period_mismatch:['periodIds'],
};
const conditionLabels = {
  month_mismatch:'月份', month_part_mismatch:'上中下旬', day_mismatch:'每月日期', weekday_mismatch:'星期',
  date_window_mismatch:'日期', time_window_mismatch:'时段', weather_mismatch:'天气',
  season_mismatch:'季节', period_mismatch:'时段',
};

export const administrativePlaceReasons = {
  administrative_context_missing: '未读到地点对应的行政区。同一句里，区名写在地点前后都可以。程序也会从允许回看的 AI 回复里找。',
  administrative_context_ambiguous: '行政区有重名。请补上所属城市或都道府县。',
  administrative_context_mismatch: '读到的行政区与地点归属不符。请核对地点和区名。',
  newer_administrative_context: '已读取到较新的行政区，前文地点不再适用',
  place_administration_missing: '地点未登记可配对的行政区',
  ambiguous_named_place: '有多个同名地点。请补上能区分的上级或地区名。',
  independent_parent_mismatch: '前面写的上级与地点归属不符。请核对所属路径。',
  independent_address_mismatch: '当前读到了其他行政区，这个地点属于独立空间。',
};

export function ambiguousAreaMessage(match) {
  const info = match?.ambiguousAdministrativeContext;
  if (!info?.trigger || !info.candidates?.length) return '';
  const examples = info.candidates.slice(0, 3).join('、');
  return '文中提到的「'+info.trigger+'」在多处同名行政区出现（如'+examples+'）。请补充都道府县或城市名，例如「'+info.candidates[0]+'」。';
}

function unmetCondition(reason, conditions, calendarSpec) {
  const fields = conditionFields[reason];
  if (!fields) return '';
  if (!fields.every(key => conditions[key] != null && conditions[key].length > 0)) {
    return '本轮' + conditionLabels[reason] + '未满足这篇的要求';
  }
  const selected = Object.fromEntries(fields.map(key => [key, conditions[key]]));
  if (reason === 'date_window_mismatch') {
    const monthDay = value => {
      const [month,day]=value.split('-').map(Number);
      return describeDate({month,day},calendarSpec);
    };
    return '需要在' + monthDay(selected.startDate) + '至' + monthDay(selected.endDate) + '之间才会触发';
  }
  if(reason==='weather_mismatch' && !selected.weatherTypes.some(id=>calendarWeather(id,calendarSpec)))return '当前历法没有所需天象';
  const value = calendarSpec ? ruleLabels(selected,null,{calendarSpec}).slice(1).join('、') : exclusiveEntryConditionText({conditions:selected});
  if(!value)return '当前历法没有对应的'+conditionLabels[reason];
  if (reason === 'weather_mismatch') return '需要' + value + '才会触发';
  return '需要在' + value + '才会触发';
}

function sourceLabel({kind, detail, evidence, fragment, selected, originName, recordKind, previewInput}, trigger) {
  const source = evidence.source || detail.source;
  const position = typeof source === 'string' ? source : source?.source;
  const mention = trigger ? '提到「' + trigger + '」' : '提到';
  const linked = detail.kind === 'linked' || detail.linkedFromId || String(detail.reason || '').startsWith('linked_from:');
  const attached = linked || evidence.attached || kind === 'exclusive';
  if (!linked && (evidence.keyword || trigger || (!attached && kind === 'place'))) {
    if (position === 'assistant_history') {
      return Number(source?.historyIndex)>0 ? '往前第 '+source.historyIndex+' 条 AI 回复'+mention : '前面的 AI 回复'+mention;
    }
    if (position === 'current_user') return (recordKind === 'preview' && previewInput === 'draft' ? '草稿' : '本轮输入') + mention;
    if (evidence.keyword || trigger) return '聊天'+mention;
  }
  if (attached) return originName ? '跟着「'+originName+'」带出' : '按本轮命中的地点查找';
  if (evidence.calendar || selected.calendar || selected.phase || fragment.calendar) return '按当前故事日期匹配';
  if (evidence.regional || selected.regional) return '按当前月份与时间自动匹配';
  if (kind === 'place') return originName ? '跟着「'+originName+'」带出' : '按本轮地点匹配';
  return '按本轮读取范围匹配';
}

function unmetReason(code, input, conditions) {
  const {evidence, fragment, storyState, originName, conditionReason, layer, kind} = input;
  if (code === 'region_mismatch' || code === 'outside_legacy_metro_scope') {
    return evidence.keyword ? '聊天提到了这个词，但所在地域不符' : '当前地点不在这篇资料适用的地域内';
  }
  if (code === 'venue_type_mismatch') return '当前地点不属于指定的场所类别';
  if (code === 'venue_mismatch') return '当前地点不在指定的生效范围内';
  if (code === 'generic_venue_limit') return '本轮同类场所参考的名额已满';
  if (code === 'alternate_version' && evidence.sceneCoveredBy) return '场内词只在「'+evidence.sceneCoveredBy+'」等完整词中出现，没有单独提及';
  if (code === 'alternate_version') return '同组已有更贴合当前地区的版本，这篇不再重复附上';
  if (code === 'duplicate' || code === 'duplicate_body' || code === 'deduplicated') return '相同正文已经带出，这篇不再重复附上';
  if (code === 'pending_condition' || code === 'invalid_condition') return '这篇的触发条件还有待核实，本轮暂不采用';
  if (code === 'no_phase_text') return '活动已匹配，但这篇没有适合当前阶段的段落';
  if (code === 'keyword_mismatch') return kind === 'material' ? '已定位到地点，本次停留没有提到这张切片的场内触发词' : '已定位到地点，本次停留没有提到这篇专属正文的有效词';
  let cause = conditionReason || evidence.conditionReason || code;
  if (cause === 'daylight_mismatch') return evidence.daylightMismatch ? daylightMismatchText(evidence.daylightMismatch) : '当地日照不符合这篇资料的要求';
  if (cause === 'realm_mismatch') return '本轮地点使用的历法与这篇资料不同';
  if (cause === 'calendar_mismatch') return '本轮日期或时段不符合这项活动的会期或预告安排';
  // Older material records combined calendar and weather into a single reason.
  // A fragment calendar can itself reject the date independently of its ordinary conditions.
  if (cause === 'time_or_weather_mismatch' && storyState && !fragment.calendar) {
    const result = evaluateConditionWindow(conditions,storyState,{
      allowPartialDate:kind === 'material',
    });
    if (!result.matched) cause = result.reason;
  }
  let mismatch;
  if (cause === 'weather_excluded') {
    const spec=weatherCalendar(storyState), labels=calendarWeatherLabels(spec);
    const current=weatherTypeIds(storyState?.weather ?? storyState?.weatherType,spec);
    const rules=[evidence.conditions,evidence.spatial?.conditions,fragment.subjectConditions,conditions];
    const excluded=rules.find(rule=>rule?.excludedWeatherTypes?.length &&
      current.some(id=>matchesWeatherType(rule.excludedWeatherTypes,id,spec)))?.excludedWeatherTypes;
    const names=excluded && current.filter(id=>matchesWeatherType(excluded,id,spec)).map(id=>labels.get(id) || id);
    mismatch=names?.length ? '当前天气含「'+names.join('、')+'」，已按设置排除' : '当前天气在排除范围内';
  } else mismatch = unmetCondition(cause, conditions, cause==='weather_mismatch'?weatherCalendar(storyState):storyState?.calendarSpec);
  if (mismatch) return (originName && (evidence.attached || kind==='exclusive') ? '挂在「'+originName+'」下，' : '') + mismatch;
  if (code === 'time_or_weather_mismatch') return fragment.calendar ? '当前故事日期、时段或天气未满足这项活动的安排' : '当前故事时间或天气未满足这篇的条件';
  return '本轮已识别到这篇资料，但没有满足带出条件';
}

function ruleLabels(conditions={},calendar,state,regionId='@any',regionName) {
  const spec=weatherCalendar(state);
  const rule={regionId,calendar,conditions};
  if (conditions.weatherTypes?.length) {
    const matched=weatherTypeIds(state?.weather ?? state?.weatherType,spec)
      .filter(id=>matchesWeatherType(conditions.weatherTypes,id,spec));
    if(matched.length)rule.conditions={...conditions,weatherTypes:matched};
  }
  const library={regions:{[regionId]:{name:regionName}}};
  const parts=fragmentConditionText(library,rule,{calendarSpec:spec,asParts:true});
  const date=value=>{
    const [month,day]=value.split('-').map(Number);
    return describeDate({month,day},spec);
  };
  return parts.map(part=>{
    if (conditions.startDate && part===displayCalendarMonthDay(conditions.startDate,spec)+' 至 '+displayCalendarMonthDay(conditions.endDate,spec))
      return date(conditions.startDate)+'至'+date(conditions.endDate);
    return part.replace(/^(\d\d:\d\d) 至 (\d\d:\d\d)$/u,'$1–$2');
  });
}

function matchedLimits(rule,selected,state) {
  const {regionName,currentRegion,subjectConditions,subjectCalendar,conditions,calendar}=rule;
  const automatic=Boolean(selected.tnRule);
  const [region,...own]=ruleLabels(conditions,calendar,state,automatic?selected.regionId:'@any',regionName);
  const common=subjectConditions || subjectCalendar ? ruleLabels(subjectConditions,subjectCalendar,state).slice(1) : [];
  const parts=[];
  if (automatic) parts.push(currentRegion && regionName && currentRegion!==regionName ? currentRegion+'（适用'+regionName+'）' : region);
  if (common.length) parts.push('整条 '+common.join(' · '));
  if (own.length && (!common.length || Object.keys(conditions || {}).length || calendar)) {
    parts.push((common.length?'本片 ':'')+own.join(' · '));
  }
  if (selected.overnightFromPreviousDay) parts.push('按前一晚计算');
  if (selected.matchMode==='transition') parts.push('相邻时段衔接');
  return parts.join(' · ');
}

export function diagnosticWording({status, kind, detail={}, evidence={}, fragment={}, rule, storyState, originName='',
  recordKind, previewInput, selected={}, conditionReason, layer} = {}) {
  // Callers may pass null when an old record has no material or selected-phase metadata.
  detail ||= {}; evidence ||= {}; fragment ||= {}; selected ||= {};
  const trigger = [evidence.trigger,detail.trigger].find(value => typeof value === 'string' && value.length) || '';
  if (layer==='TN' && status==='injected' && (selected.regional || selected.calendar) && !selected.tnRule && !evidence.attached)
    fragment={};
  const input = {kind, detail, evidence, fragment, selected, storyState, originName, recordKind, previewInput, conditionReason, layer};
  const source = sourceLabel(input, trigger);
  if (kind==='material' && status==='injected') {
    if (evidence.directKeyword || selected.directKeyword)
      return {source,reason:trigger?'独立激活词「'+trigger+'」命中':'独立激活词命中',trigger};
    if (layer==='TN' && selected.tnRule && !evidence.attached && !evidence.keyword)
      return {source:selected.tnRule.regionName?'按地区自动匹配':'自动匹配',reason:matchedLimits(selected.tnRule,selected,storyState),trigger};
  }
  const code = evidence.reason || detail.reason || '';
  const conditions = evidence.conditions || detail.conditions || fragment.conditions || {};
  const will = recordKind === 'actual' ? '已附上' : '会附上';
  let reason;
  if (status === 'empty') {
    const name = detail.displayName || detail.name || detail.title || evidence.title || fragment.title;
    reason = (name ? '已识别到「'+name+'」' : '已识别到这篇资料')+'，但这篇目前还没有填写正文';
  } else if (status === 'closed') {
    const blocker = evidence.blocker || detail.blocker || code;
    if (blocker === 'binding_off') reason = '此地点的词条挂接已被暂停';
    else if (kind === 'place') reason = '这个地点的正文开关已单独关闭';
    else if (kind === 'exclusive' && blocker === 'disabled') reason = '这个地点的这条专属词条已被暂停';
    else reason = '这篇内容已被单独关掉' + (evidence.conditionsMatched === true ? '，原本符合本轮条件' : '');
  } else if (status === 'unmet') {
    reason = unmetReason(code, input, conditions);
  } else if (kind === 'place') {
    reason = (source.startsWith('跟着') ? '由本轮地点关联到这里' : trigger ? '聊天提到了这里' : '本轮已识别到这里')+'，'+will+'地点描写与周边参考';
  } else if (layer === 'EV' && (evidence.calendar || selected.phase || selected.phaseStage || selected.eventStage || selected.daysUntil > 0)) {
    const stage = selected.phaseStage || selected.eventStage || selected.phase;
    if (selected.daysUntil > 0) reason = '距活动开始还有 '+selected.daysUntil+' 天，'+will+'活动预告';
    else if (stage === 'before' || stage === '节前准备') reason = '当前处于活动开始前，'+will+'准备阶段的参考';
    else if (stage === 'after' || stage === '节后回顾') reason = '活动已经结束，'+will+'活动结束后的参考';
    else if (stage === 'planning' || stage === '会期参考') reason = '当前日期符合会期参考的条件，'+will+'活动安排';
    else if (stage === 'during' || stage === '活动期间') reason = '正值活动期间，'+will+'活动参考';
    else reason = '当前故事日期符合活动安排，'+will+'活动参考';
  } else if (evidence.genericFallback && trigger) {
    reason = '按「'+trigger+'」的场所类型，'+will+'这篇通用参考';
  } else if ((evidence.keyword || kind==='exclusive') && trigger) {
    reason = '聊天提到「'+trigger+'」，并且符合这篇的触发条件';
  } else if (evidence.attached || kind === 'exclusive') {
    if (evidence.overnightFromPreviousDay || selected.overnightFromPreviousDay) reason = '现在仍在前一晚开始的跨夜时段内';
    else {
      const parts = [];
      if (conditions.months?.length || conditions.monthParts?.length || conditions.daysOfMonth?.length || conditions.weekdays?.length || conditions.startDate) parts.push('日期');
      if (conditions.startTime) parts.push('时段');
      if (conditions.weatherTypes?.length || conditions.excludedWeatherTypes?.length) parts.push('天气');
      const description = parts.length ? parts.join('与')+'条件' : '触发条件';
      reason = originName ? '符合「'+originName+'」当前的'+description : '本轮地点和这篇的'+description+'相符';
    }
  } else if (evidence.regional || selected.regional) {
    reason = '符合当前地域与时令，'+will+'这段描写';
  } else reason = '符合本轮读取条件，'+will+'这段资料';
  if (status==='injected' && kind==='material' && !selected.directKeyword && (rule || evidence.sceneTrigger)) {
    const event=layer==='EV' && (selected.phase || selected.phaseStage || selected.daysUntil>0);
    const limits=rule && matchedLimits(rule,selected,storyState);
    const scene=evidence.sceneTrigger && '命中场内触发词「'+evidence.sceneTrigger+'」';
    const prefix=evidence.attached ? originName : trigger && '命中「'+trigger+'」';
    reason=[prefix,event && reason,limits,scene].filter(Boolean).join(' · ') || reason;
  }
  return {source,reason,trigger};
}
