import {stripEjsTemplates} from './sub-api-text.js';
import {structuredDateCandidates} from './story-calendar-tokens.js';
import {gregorianPreset,builtinWeather} from './gregorian-preset.js';
import {structuredClock} from './story-time-nodes.js';
import {WEEKDAY_SHORT_LABELS,validateConditions} from './material-conditions.js';
export { assembleCopilotPrompt } from './workbench-copilot.js';
export { WORKBENCH_OUTPUT_FORMAT } from './workbench-task-prompts.js';
// Phase 2 Author Workbench · Zero-Escape Delimited Block Compiler & Prompt Assembler
// Locked strictly to === ITEM: PLACE | SLICE | MAT === + === BODY === + === END === (SQL dropped per approved spec).

const PLACEHOLDER_RE = /^(?:无|無|暂无|暫無|none|null|n\/a|-|—)$/iu;
let stagingSequence = 0;

export function cleanLabelField(raw) {
  const s = String(raw ?? '').trim();
  return PLACEHOLDER_RE.test(s) ? '' : s;
}

export function cleanProseBody(raw) {
  return String(raw ?? '')
    .replace(/<br\s*\/?>/giu, '\n')
    .replace(/\r\n?/gu, '\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
}

// Optional author annotations are independent of the host place, material branch and activation conditions.
export function workbenchItemAnnotations(item) {
  const {typeId, type, summary} = item;
  return {...(typeId && {typeId}), ...(type && {type}), ...(summary && {summary})};
}

export function workbenchFragmentMetadata(item) {
  const fields = ['realmId','headingMode','displayTitle','sourcePath','defaultEnabled','manualOnly','scopeNote','standingBody','familyId',
    'pendingCondition','dateTrigger','calendar','adultOnly','eventPreview','eventLeadDays','typeId','type','summary',
    'subjectId','subjectName','environmentRole','inheritRegion','activationKeywords','keywordGate','keywordSliceIds','wakeMode','sliceLabel',
    'subjectConditions','subjectCalendar','transitionMinutes','venueTypeIds'];
  const metadata=Object.fromEntries(fields.filter(key => item[key] != null).map(key => [key, structuredClone(item[key])]));
  if (metadata.calendar && item.eventLeadDays===null) delete metadata.calendar.leadDays;
  return metadata;
}

export function workbenchEnvironmentDirectory(row) {
  const keys=['id','name','layer','parentId','environmentKind','authorRegionId','activationKeywords','keywordGate','keywordSliceIds','headingMode','displayTitle','realmId','canonicalId','wakeMode','regionWakeModes','adultOnly','semanticEmission','subjectConditions','subjectCalendar','transitionMinutes','eventLeadDays'];
  return Object.fromEntries(keys.filter(key=>row[key]!=null).map(key=>[key,structuredClone(row[key])]));
}

export function splitMultiValues(raw) {
  const cleaned = cleanLabelField(raw);
  if (!cleaned) return [];
  return [...new Set(
    cleaned
      .split(/[\n,，、/／|｜;；]+/u)
      .map(part => cleanLabelField(part))
      .filter(Boolean),
  )];
}

const shortWeather={rain:['雨'],snow:['雪'],steady_rain:['连绵雨'],light_rain:['微雨'],
  typhoon_approach:['台风前'],post_typhoon:['台风后']};
const civilWeather=gregorianPreset.weather.map(row=>({...row,aliases:[...row.aliases,...(shortWeather[row.id] || [])]}));
const civilNames=new Map(civilWeather.flatMap(row=>[row.name,row.id,...row.aliases].map(word=>[word,row.id])));

const WEEKDAY_MAP = {
  日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6,
};

function takeNamedConditions(text,rows,ids) {
  const words=(rows || []).flatMap(row=>[row.name,...(row.aliases || []),row.id].map(name=>({name,id:row.id}))).filter(row=>row.name).sort((a,b)=>b.name.length-a.name.length);
  for (const {name,id} of words) if (text.includes(name)) {
    ids.add(id);
    text=text.replaceAll(name,' ');
  }
  return text;
}

const monthDayString=({month,day})=>String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0');
function parseCalendarDates(text,spec,conditions) {
  const marks=structuredDateCandidates(text,spec);
  const monthCount=spec.months?.length || 0;
  const dated=marks.filter(mark=>mark.day!=null),months=new Set();
  if (dated.length===2 && /^[\s~～–—至到-]*$/u.test(text.slice(dated[0].end,dated[1].index))) {
    conditions.startDate=monthDayString(dated[0]);
    conditions.endDate=monthDayString(dated[1]);
    return;
  }
  for (const [index,mark] of marks.entries()) {
    for (const month of mark.months || []) months.add(month);
    if (!mark.month) continue;
    const last=marks[index-1];
    if (last?.month && /^\s*[-~～–—至到]\s*$/u.test(text.slice(last.end,mark.index))) {
      for (let step=1;step<monthCount;step++) {
        const n=(last.month+step-1)%monthCount+1;
        months.add(n);
        if (n===mark.month) break;
      }
    }
    months.add(mark.month);
  }
  if (months.size) conditions.months=[...months];
  if (dated.length) conditions.daysOfMonth=[...new Set(dated.map(mark=>mark.day))];
  if (spec.cycleMode==='seasonal') {
    const seasons=[...new Set(marks.map(m=>m.season).filter(Boolean))];
    if (seasons.length) conditions.seasons=seasons;
  }
}
/**
 * Parses a human-friendly condition string (e.g. "6月-8月 · 19:00-02:00 · 雨/阴 · 触发词：停电、备用电源")
 * into engine-valid condition fields + optional activationKeywords.
 */
export function parseHumanConditionText(raw,spec) {
  const originalText=String(raw ?? '').trim();
  let text=originalText;
  const conditions = {};
  const activationKeywords = [];
  if (!text || PLACEHOLDER_RE.test(text)) return { conditions, activationKeywords, raw: '' };

  const kwMatch = /(?:触发词|关键词|激活词)\s*[:：]\s*([^\n·|]+)/u.exec(text);
  if (kwMatch) {
    activationKeywords.push(...splitMultiValues(kwMatch[1]));
    text=text.replace(kwMatch[0],' ');
  }

  const weathers=new Set(),periods=new Set();
  text=takeNamedConditions(text,spec?.customWeathers,weathers);
  text=takeNamedConditions(text,spec?.customPeriods,periods);
  if (periods.size) conditions.periodIds=[...periods];
  const realmClock=['twelve_shichen','eight_natural'].includes(spec?.clockMode) && structuredClock(text,spec);
  const hhmm=min=>String(Math.floor(min/60)).padStart(2,'0')+':'+String(min%60).padStart(2,'0');
  // Time range HH:MM-HH:MM
  const timeRange = /\b([01]?\d|2[0-3]):([0-5]\d)\s*(?:[-~～–—至到])\s*([01]?\d|2[0-3]):([0-5]\d)\b/u.exec(text);
  if (timeRange) {
    conditions.startTime = `${timeRange[1].padStart(2, '0')}:${timeRange[2]}`;
    conditions.endTime = `${timeRange[3].padStart(2, '0')}:${timeRange[4]}`;
  } else if (Number.isInteger(realmClock?.endPoint?.periodEnd)) {
    conditions.startTime=hhmm((realmClock.start || realmClock.endPoint).periodStart);
    conditions.endTime=hhmm(realmClock.endPoint.periodEnd);
  } else if (/深夜|午夜/u.test(text)) {
    conditions.startTime = '22:00';
    conditions.endTime = '04:00';
  } else if (/夜间|夜晚|入夜/u.test(text)) {
    conditions.startTime = '18:00';
    conditions.endTime = '05:00';
  } else if (/傍晚|黄昏|暮色/u.test(text)) {
    conditions.startTime = '16:30';
    conditions.endTime = '19:30';
  } else if (/清晨|早晨|拂晓/u.test(text)) {
    conditions.startTime = '05:00';
    conditions.endTime = '09:00';
  }

  // Explicit MM-DD range or single date (e.g. 08-15 or 8月15日)
  const mdRange=/(?<!\d)(\d+)-(\d+)\s*[-~～–—至到]\s*(\d+)-(\d+)(?!\d)/u.exec(text);
  const cnSingleDate=/(?<!\d)(\d+)\s*月\s*(\d+)\s*[日号]/u.exec(text);
  if (mdRange) {
    conditions.startDate=monthDayString({month:mdRange[1],day:mdRange[2]});
    conditions.endDate=monthDayString({month:mdRange[3],day:mdRange[4]});
  } else if (spec?.months?.length || spec?.cycleMode==='seasonal') {
    parseCalendarDates(text,spec,conditions);
    // A numeric date outside the authored cycle must never silently become an unconditional slice.
    if (cnSingleDate && !conditions.months && !conditions.startDate) throw Error('该历法没有这个月日：'+cnSingleDate[0]);
  } else if (cnSingleDate) {
    conditions.months=[Number(cnSingleDate[1])];
    conditions.daysOfMonth=[Number(cnSingleDate[2])];
  } else {
    const monthSpan=/(?<!\d)(\d+)\s*月\s*[-~～–—至到]\s*(\d+)\s*月/u.exec(text);
    const singleMonth=/(?<!\d)(\d+)\s*月/u.exec(text);
    if (monthSpan) {
      if (Number(monthSpan[1])>12 || Number(monthSpan[2])>12) throw Error('公历月份应为1至12');
      const startM = Number(monthSpan[1]);
      const endM = Number(monthSpan[2]);
      const months = [];
      let cur = startM;
      for (let guard = 0; guard < 12; guard++) {
        months.push(cur);
        if (cur === endM) break;
        cur = (cur % 12) + 1;
      }
      conditions.months = months;
    } else if (singleMonth) {
      conditions.months = [Number(singleMonth[1])];
    } else {
      const seasonal = [];
      if (/春/u.test(text)) seasonal.push(3, 4, 5);
      if (/夏|梅雨/u.test(text)) seasonal.push(6, 7, 8);
      if (/秋/u.test(text)) seasonal.push(9, 10, 11);
      if (/冬/u.test(text)) seasonal.push(12, 1, 2);
      if (seasonal.length && seasonal.length < 12) conditions.months = [...new Set(seasonal)];
    }
  }

  // Month parts (上旬/中旬/下旬)
  const parts = [];
  if (/上旬/u.test(text)) parts.push(0);
  if (/中旬/u.test(text)) parts.push(1);
  if (/下旬/u.test(text)) parts.push(2);
  if (parts.length) conditions.monthParts = parts;

  // Weekdays
  const weekdays = new Set();
  for (const m of text.matchAll(/(?:周|星期|礼拜)([一二三四五六日天])/gu)) {
    if (WEEKDAY_MAP[m[1]] !== undefined) weekdays.add(WEEKDAY_MAP[m[1]]);
  }
  if (/周末|双休/u.test(text)) { weekdays.add(0); weekdays.add(6); }
  if (spec?.weekMode==='custom_cycle') {
    weekdays.clear();
    (spec.weekNames || []).forEach((name,i)=>{if (text.includes(name)) weekdays.add(i);});
  } else if (['none','ten_day_xun'].includes(spec?.weekMode)) weekdays.clear();
  if (weekdays.size) conditions.weekdays = [...weekdays].sort((a, b) => a - b);

  const active=civilWeather.filter(row=>builtinWeather(row.id,spec));
  if(active.length)takeNamedConditions(text,active,weathers);
  if(weathers.size)conditions.weatherTypes=[...weathers];
  for(const part of text.split(/\s*·\s*/u)){
    const list=/^(\d+(?:\/\d+)*)(月|日)$/u.exec(part);
    if(list)conditions[list[2]==='月'?'months':'daysOfMonth']=list[1].split('/').map(Number);
    for(const word of part.split(/[/、，,]/u)){
      const id=civilNames.get(word.trim());
      if(id && !builtinWeather(id,spec) && !spec?.seasonNames?.includes(word) && !spec?.months?.some(m=>m.name===word))
        throw Error('本历法未登记天象「'+word.trim()+'」。');
    }
  }

  validateConditions(conditions,spec);
  return {conditions,activationKeywords,raw:originalText};
}

export function formatConditionSummary(conditions = {}, fallbackRaw = '',spec) {
  if (fallbackRaw && String(fallbackRaw).trim()) return String(fallbackRaw).trim();
  const parts = [];
  if (conditions.seasons?.length) parts.push(conditions.seasons.map(id=>({spring:'春季',summer:'夏季',autumn:'秋季',winter:'冬季'}[id])).join('/'));
  if (conditions.periodIds?.length) parts.push(conditions.periodIds.map(id=>spec?.customPeriods?.find(p=>p.id===id)?.name || id).join('/'));
  if (conditions.months?.length && spec?.months?.length) parts.push(conditions.months.map(m=>spec.months[m-1]?.name || m+'月').join('/'));
  else if (conditions.months?.length) parts.push(`${conditions.months.join('/')}月`);
  if (conditions.daysOfMonth?.length) parts.push(`${conditions.daysOfMonth.join('/')}日`);
  if (conditions.monthParts?.length) parts.push(conditions.monthParts.map(part=>['上旬','中旬','下旬'][part]).join('/'));
  if (conditions.weekdays?.length) parts.push(conditions.weekdays.map(day=>spec?.weekMode==='custom_cycle'?spec.weekNames[day]:WEEKDAY_SHORT_LABELS[day]).join('/'));
  if (conditions.startDate && conditions.endDate) parts.push(`${conditions.startDate}～${conditions.endDate}`);
  if (conditions.startTime && conditions.endTime) parts.push(`${conditions.startTime}–${conditions.endTime}`);
  if (conditions.weatherTypes?.length) parts.push(conditions.weatherTypes.map(id=>spec?.customWeathers?.find(w=>w.id===id)?.name || id).join('/'));
  return parts.join(' · ') || '满足条件时触发';
}

function parseCoordinateField(raw) {
  const s = cleanLabelField(raw);
  if (!s) return null;
  const nums = s.match(/-?\d+(?:\.\d+)?/gu)?.map(Number) || [];
  if (nums.length >= 2) {
    const [a, b] = nums;
    if (a >= 0 && a <= 1 && b >= 0 && b <= 1) {
      return { kind: 'uv', u: Number(a.toFixed(4)), v: Number(b.toFixed(4)) };
    }
    // Check lat/lng or lng/lat
    if (Math.abs(a) <= 90 && Math.abs(b) <= 180 && Math.abs(b) > 1) {
      return { kind: 'geo', latitude: a, longitude: b };
    }
    if (Math.abs(a) <= 180 && Math.abs(b) <= 90) {
      return { kind: 'geo', longitude: a, latitude: b };
    }
  }
  return null;
}

/**
 * Tolerant parser for `=== ITEM: PLACE | SLICE | MAT ===` ... `=== BODY ===` ... `=== END ===`.
 */
export function parseDelimitedBlocks(rawText, { requireClosedEnd = false } = {}) {
  const source = stripEjsTemplates(rawText).replace(/\r\n?/gu, '\n');
  const items = [];
  const warnings = [];
  const blockRegex = /===\s*ITEM\s*:\s*([A-Za-z_]+)\s*===\s*\n([\s\S]*?)(===\s*END\s*===|(?=\n===\s*ITEM\s*:)|$)/gu;

  let index = 0;
  for (const match of source.matchAll(blockRegex)) {
    index++;
    const rawKind = String(match[1] || '').trim().toUpperCase();
    const content = String(match[2] || '');
    const closingTag = String(match[3] || '');
    if (!content.trim()) continue;
    if (requireClosedEnd && !/^===\s*END\s*===$/iu.test(closingTag.trim())) {
      warnings.push(`第 ${index} 块因请求中止尚未输出 === END === 闭合标记，已自动略过半截残块。`);
      continue;
    }

    let kind = 'PLACE';
    let forceSubMap = false;
    if (rawKind === 'SLICE' || rawKind === 'EXCLUSIVE') kind = 'SLICE';
    else if (rawKind === 'MAT' || rawKind === 'MATERIAL') kind = 'MAT';
    else if (rawKind === 'SUBMAP' || rawKind === 'FLOOR') { kind = 'PLACE'; forceSubMap = true; }
    else if (rawKind !== 'PLACE' && rawKind !== 'NODE') {
      warnings.push(`第 ${index} 块类型 "${rawKind}" 未识别，已按 PLACE（地点）解析。`);
    }

    const bodySep = /\n\s*(?:===|---)\s*BODY\s*(?:===|---)\s*\n?/iu.exec(content);
    const headerPart = bodySep ? content.slice(0, bodySep.index) : content;
    const rawBody = bodySep ? content.slice(bodySep.index + bodySep[0].length) : '';
    const headers = new Map();

    for (const line of headerPart.split('\n')) {
      const kv = /^\s*([A-Za-z_\u4e00-\u9fa5]+)\s*[:：]\s*(.*)$/u.exec(line);
      if (!kv) continue;
      const key = kv[1].trim().toUpperCase();
      headers.set(key, kv[2].trim());
    }

    const get = (...keys) => {
      for (const k of keys) {
        if (headers.has(k)) return headers.get(k);
      }
      return '';
    };

    const name = cleanLabelField(get('NAME', 'TITLE', '名称', '标题'));
    const origName = cleanLabelField(get('ORIG', 'ORIGINAL_NAME', 'ORIGINALNAME', '原名'));
    const alias = cleanLabelField(get('ALIAS', 'ALIASES', 'SEARCH_ALIASES', 'SEARCHALIASES', '著名别名', '别名'));
    const fullNames = cleanLabelField(get('FULL_NAMES', 'FULLNAMES', '完整激活名'));
    const legacyCategory = cleanLabelField(get('CATEGORY', '分类'));
    const category = cleanLabelField(get('TYPE', 'TYPE_ID', 'TYPEID')) || (kind === 'MAT' ? '' : legacyCategory);
    const typeLabel = cleanLabelField(get('DISPLAY_TYPE','表层称谓'));
    const newTypeName = cleanLabelField(get('NEW_TYPE','新建分类'));
    const chRaw = cleanLabelField(get('CHANNEL', 'LAYER', 'CH', '通道')).toUpperCase();
    const channel = ['TN', 'IN', 'EX', 'EV'].includes(chRaw) ? chRaw : 'IN';
    const parentRef = cleanLabelField(get('PARENT', 'PARENT_ID', 'TARGET', 'PLACE', '上级', '所属地点'));
    const subjectRef = cleanLabelField(get('SUBJECT','SUBJECT_ID','所属词条'));
    const regionId = cleanLabelField(get('REGION','REGION_ID','适用地区'));
    const branch = cleanLabelField(get('BRANCH','支系')) || (kind === 'MAT' ? legacyCategory || parentRef : '');
    const targetRef = cleanLabelField(get('TARGET_ID', '目标编号'));
    const subMapFlag = forceSubMap || /^(?:true|yes|1|是|开启|容器)$/iu.test(cleanLabelField(get('SUBMAP', 'HAS_SUBMAP', '子底图')));
    const subMapTitle = cleanLabelField(get('SUBMAP_TITLE', '图幅名', '底图名'));
    const cond = cleanLabelField(get('COND', 'CONDITION', '条件'));
    const venues = splitMultiValues(get('VENUE', 'VENUES', '场地', '触发场地'));
    const summary = cleanLabelField(get('SUMMARY', 'BRIEF', '简介'));
    const body = cleanProseBody(rawBody || get('BODY', '正文'));
    const coord = parseCoordinateField(get('COORD', 'UV', '坐标'));
    const suppliedFields=Object.entries({
      origName:['ORIG','ORIGINAL_NAME','ORIGINALNAME','原名'],alias:['ALIAS','ALIASES','SEARCH_ALIASES','SEARCHALIASES','著名别名','别名'],
      fullNames:['FULL_NAMES','FULLNAMES','完整激活名'],summary:['SUMMARY','BRIEF','简介'],
    }).filter(([,keys])=>keys.some(key=>headers.has(key))).map(([field])=>field);

    items.push({
      id: `stg_${Date.now().toString(36)}_${++stagingSequence}`,
      checked: true,
      suppliedFields,
      ...(get('TASK_ID','清单编号') && {taskId:cleanLabelField(get('TASK_ID','清单编号'))}),
      kind,
      name,
      origName,
      alias,
      fullNames,
      category,
      typeLabel,
      ...(newTypeName && {newTypeName,typeLayer:get('TYPE_LAYER').toUpperCase(),typeParent:get('TYPE_PARENT'),badgeText:get('BADGE'),expansionTag:get('EXPANSION_TAG')}),
      branch,
      channel,
      parentRef,
      ...(subjectRef && {subjectRef}),
      ...(regionId && {regionId}),
      targetRef,
      hasSubMap: subMapFlag,
      subMapTitle,
      cond,
      venues,
      summary,
      body,
      u: coord?.kind === 'uv' ? coord.u : Number((0.28 + ((index * 17) % 45) / 100).toFixed(2)),
      v: coord?.kind === 'uv' ? coord.v : Number((0.28 + ((index * 23) % 45) / 100).toFixed(2)),
      geo: coord?.kind === 'geo' ? { latitude: coord.latitude, longitude: coord.longitude } : null,
    });
  }

  if (!items.length && source.trim()) {
    warnings.push('未检测到 === ITEM: PLACE | SLICE | MAT === 定界头，请确认粘贴格式包含 === ITEM: ... === 与 === BODY ===。');
  }
  return { items, warnings };
}

/**
 * Serializes staging items or project records back into zero-escape `=== ITEM ===` text.
 */
export function serializeDelimitedBlocks(items = []) {
  return items.map(item => {
    const kind = ['PLACE', 'SLICE', 'MAT'].includes(item.kind) ? item.kind : (item.isMaterial ? 'MAT' : 'PLACE');
    const lines = [`=== ITEM: ${kind} ===`];
    if (item.regionId) lines.push(`REGION: ${item.regionId}`);
    if (kind==='SLICE' && item.subjectRef) lines.push(`CHANNEL: ${item.channel || item.ch || 'TN'}`,`SUBJECT: ${item.subjectRef}`);
    if (item.targetRef) lines.push(`TARGET_ID: ${item.targetRef}`);
    const category=item.chosenType?.id || item.typeId || item.category || item.type;
    if (item.newTypeName) {
      for (const [key,value] of [['NEW_TYPE',item.newTypeName],['TYPE_LAYER',item.typeLayer],['TYPE_PARENT',item.typeParent],['BADGE',item.badgeText],['EXPANSION_TAG',item.expansionTag]]) {
        if (value) lines.push(key+': '+value);
      }
    }
    if(category)lines.push(`TYPE: ${category}`);
    const typeLabel=item.chosenType?.name || item.typeLabel || item.type;
    if(category?.startsWith('board-admin:') && typeLabel)lines.push(`DISPLAY_TYPE: ${typeLabel}`);
    if(item.summary)lines.push(`SUMMARY: ${item.summary}`);
    if (kind === 'MAT') {
      lines.push(`CHANNEL: ${item.channel || item.ch || 'TN'}`);
      lines.push(`BRANCH: ${item.branch || '通用支系'}`);
      lines.push(`TITLE: ${item.name || item.title || ''}`);
      if (item.cond) lines.push(`COND: ${item.cond}`);
      if (item.venues?.length || item.eventVenueNames?.length) {
        lines.push(`VENUE: ${(item.venues || item.eventVenueNames).join('、')}`);
      }
    } else if (kind === 'SLICE') {
      lines.push(`PARENT: ${item.parentRef || item.parentName || ''}`);
      lines.push(`TITLE: ${item.name || item.title || ''}`);
      if (item.cond) lines.push(`COND: ${item.cond}`);
    } else {
      lines.push(`NAME: ${item.name || ''}`);
      if (item.origName || item.originalName) lines.push(`ORIG: ${item.origName || item.originalName}`);
      const aliases = item.alias || item.searchAliases?.join('、');
      if (aliases) lines.push(`ALIAS: ${aliases}`);
      if (item.fullNames?.length) lines.push(`FULL_NAMES: ${Array.isArray(item.fullNames) ? item.fullNames.join('、') : item.fullNames}`);
      if (item.parentRef || item.parentName) lines.push(`PARENT: ${item.parentRef || item.parentName}`);
      if (item.hasSubMap) lines.push('SUBMAP: true');
      if (item.subMapTitle) lines.push(`SUBMAP_TITLE: ${item.subMapTitle}`);
      if (item.cond) lines.push(`COND: ${item.cond}`);
    }
    lines.push('=== BODY ===');
    lines.push(cleanProseBody(item.body || item.text || ''));
    lines.push('=== END ===');
    return lines.join('\n');
  }).join('\n\n');
}

export const SAMPLE_DELIMITED_TEMPLATE = `=== ITEM: PLACE ===
NAME: 西侧应急医疗室
ORIG: 第一救護室
ALIAS: 地下医务室
TYPE: 救命救急急诊抢救处置室与夜间急诊家属等候廊
PARENT: 地下二层 · 环形核心设施层
SUMMARY: 地下二层西扇区无窗应急处置间，配双锁不锈钢药械柜与折叠观察床。
=== BODY ===
墙角立着移动式冷光无影灯，恒温冷藏箱存放急救血清与外伤缝合包，任何 "双引号"、'单引号' 与多段自然换行均原样直出，零转义报错。
=== END ===

=== ITEM: SLICE ===
PARENT: 西侧应急医疗室
TITLE: 停电蓄电池冷光
COND: 22:00-05:00 · 暴雨 · 触发词：停电、备用电源
=== BODY ===
外部供电中断时，药械柜上方的冷白蓄电池应急灯条自动亮起，除湿风扇转为低功耗间歇运转。
=== END ===

=== ITEM: MAT ===
CHANNEL: EV
BRANCH: 节庆与活动 / 海港夏祭
TITLE: 栈桥夏夜纳凉花火·本包活动
COND: 8月15日 · 19:00-21:30
VENUE: 西侧应急医疗室
=== BODY ===
八月中旬夜晚，海港栈桥方向会准时腾起连串水上花火，远近海岸都能听见低沉回响。
=== END ===`;

const VALID_CHECKLIST_KINDS = new Set(['PLACE', 'SLICE', 'MAT']);

function normalizeChecklistKind(raw = '') {
  const up = String(raw || '').trim().toUpperCase();
  if (VALID_CHECKLIST_KINDS.has(up)) return up;
  if (up === 'SUBMAP' || up.includes('地点') || up.includes('房间') || up.includes('楼层')) return 'PLACE';
  if (up.includes('SLICE') || up.includes('切片') || up.includes('专属')) return 'SLICE';
  if (up.includes('MAT') || up.includes('词条') || up.includes('通用')) return 'MAT';
  return 'PLACE';
}

/**
 * Parses lightweight target checklist lines:
 * `- [ ] PLACE | 名称 | 上级归属 | 一句话切入点`
 * or `PLACE | 名称 | 上级归属 | 一句话切入点`
 */
export function parseChecklistLines(rawText = '') {
  const lines = stripEjsTemplates(rawText).replace(/\r\n?/gu, '\n').split('\n');
  const out = [];
  let seq = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('===')) continue;
    if (!line.includes('|') && !line.includes('｜')) continue;

    let body = line
      .replace(/^(?:[-*•+]|\d+[.)、])\s*/u, '')
      .trim();
    let done = false;
    const boxMatch = /^\[([xX✓✔\s])\]\s*(.*)$/u.exec(body);
    if (boxMatch) {
      done = /[xX✓✔]/u.test(boxMatch[1]);
      body = boxMatch[2].trim();
    }

    const parts = body.split(/[|｜]/u).map(s => s.trim());
    if (parts.length < 2) continue;

    let kind = 'PLACE';
    let name = '';
    let parent = '';
    let brief = '';

    const maybeKind = parts[0].toUpperCase();
    if (VALID_CHECKLIST_KINDS.has(maybeKind) || ['SUBMAP', '地点', '专属切片', '切片', '通用词条', '词条'].includes(maybeKind)) {
      kind = normalizeChecklistKind(parts[0]);
      name = cleanLabelField(parts[1] || '');
      parent = cleanLabelField(parts[2] || '');
      brief = cleanLabelField(parts.slice(3).join(' · '));
    } else {
      name = cleanLabelField(parts[0] || '');
      parent = cleanLabelField(parts[1] || '');
      brief = cleanLabelField(parts.slice(2).join(' · '));
    }

    if (!name) continue;
    seq += 1;
    out.push({
      id: `chk_${Date.now().toString(36)}_${seq}`,
      done,
      kind,
      name,
      parent,
      brief,
    });
  }
  return out;
}

export function formatChecklistLines(rows = []) {
  return (rows || []).map(r => {
    const mark = r.done ? '[x]' : '[ ]';
    const kind = VALID_CHECKLIST_KINDS.has(r.kind) ? r.kind : 'PLACE';
    return `- ${mark} ${kind} | ${r.name || ''} | ${r.parent || ''} | ${r.brief || ''}`;
  }).join('\n');
}

const VALID_PICKER_CATEGORIES = new Set(['official-mat', 'region-poi', 'author-work', 'personal-save']);

function normalizePickerCategory(raw = '') {
  const s = String(raw || '').trim().toLowerCase();
  if (VALID_PICKER_CATEGORIES.has(s)) return s;
  if (s.includes('region') || s.includes('地区') || s.includes('板块')) return 'region-poi';
  if (s.includes('author') || s.includes('work') || s.includes('作品')) return 'author-work';
  if (s.includes('personal') || s.includes('个人') || s.includes('存档')) return 'personal-save';
  return 'official-mat';
}

/**
 * Parses zero-escape survey evaluation output (`=== EVAL ===` + `PICK_PACK:` + `=== CHECKLIST ===`).
 */
export function parseSurveyEvalResponse(rawText = '', knownPacks = []) {
  const source = stripEjsTemplates(rawText).replace(/\r\n?/gu, '\n');
  let packKind = null;
  const summaryLines = [];
  const packSuggestions = [];

  // LJ-4.4-SURVEY-LABELS: accept emphasis on protocol labels without editing the author's prose.
  const sections = source.replace(/^[ \t]*(\*\*|__)(===\s*(?:EVAL|END_EVAL|CHECKLIST)\s*===)\1[ \t]*$/gimu,'$2');
  const checklistSplit = sections.split(/^===\s*CHECKLIST\s*===\s*$/imu);
  const evalPart = checklistSplit[0] || sections;
  const checklistPart = checklistSplit.length > 1
    ? checklistSplit.slice(1).join('\n').split(/^===\s*(?:END_EVAL|ITEM\b.*)\s*===\s*$/imu)[0]
    : source;

  for (const rawLine of evalPart.split('\n')) {
    const line = rawLine.trim();
    if (!line || /^===\s*(?:EVAL|END_EVAL)\s*===$/iu.test(line)) continue;
    const labeled = line.replace(/^(\*\*|__)(PACK_KIND|SUMMARY|PICK_PACK)(?:\s*[:：]\1|\1\s*[:：])/iu,'$2:');
    const kv = /^(PACK_KIND|SUMMARY|PICK_PACK)\s*[:：]\s*(.*)$/iu.exec(labeled);
    if (kv) {
      const key = kv[1].toUpperCase();
      const val = kv[2].trim();
      if (key === 'PACK_KIND') {
        if (val.includes('standalone-board') || val.includes('独立')) packKind = 'standalone-board';
        else if (val.includes('board-addon') || val.includes('补充')) packKind = 'board-addon';
        continue;
      }
      if (key === 'SUMMARY') {
        if (val) summaryLines.push(val);
        continue;
      }
      if (key === 'PICK_PACK') {
        const segs = val.split(/[|｜]/u).map(x => x.trim()).filter(Boolean);
        if (segs.length) {
          const category = normalizePickerCategory(segs[0]);
          const rawTarget = segs[1] || '';
          const reason = segs.slice(2).join(' · ') || segs[1] || '推荐点开审阅并勾选合用条目';
          const matched = (knownPacks || []).find(p =>
            p.id === rawTarget ||
            (rawTarget && p.title && (p.title.includes(rawTarget) || rawTarget.includes(p.title))),
          ) || (knownPacks || []).find(p => p.category === category);
          packSuggestions.push({
            category: matched?.category || category,
            packId: matched?.id || '',
            label: matched?.title || rawTarget || '现成资料目录',
            reason,
          });
        }
        continue;
      }
    }
    if (!line.includes('|') && !line.startsWith('```')) {
      summaryLines.push(line);
    }
  }

  const checklist = parseChecklistLines(checklistPart);
  const { items } = parseDelimitedBlocks(source);

  return {
    packKind,
    summary: summaryLines.join('\n').trim(),
    packSuggestions: packSuggestions.slice(0, 6),
    checklist,
    items,
  };
}

/**
 * Parses stage summary draft (`TITLE:` + `=== BODY === ... === END ===`) for human review before Worldbook write.
 */
export function parseSummaryDraftResponse(rawText = '', fallbackTitle = '阶段共识记录') {
  const source = stripEjsTemplates(rawText).replace(/\r\n?/gu, '\n').trim();
  let title = '';
  const titleMatch = /^TITLE\s*[:：]\s*(.+)$/imu.exec(source);
  if (titleMatch) {
    title = cleanLabelField(titleMatch[1]);
  }
  let body = '';
  const bodyMatch = /===\s*BODY\s*===\s*\n([\s\S]*?)(?:\n===\s*END\s*===|$)/iu.exec(source);
  if (bodyMatch) {
    body = cleanProseBody(bodyMatch[1]);
  } else {
    body = cleanProseBody(
      source
        .replace(/^===\s*SUMMARY\s*===\s*$/imu, '')
        .replace(/^TITLE\s*[:：].*$/imu, '')
        .replace(/===\s*END\s*===\s*$/imu, ''),
    );
  }
  return {
    title: title || fallbackTitle,
    body,
  };
}
