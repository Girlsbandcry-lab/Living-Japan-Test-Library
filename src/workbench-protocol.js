import { subApiWorldbookEntries } from './sub-api-worldbook-sources.js';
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

const WEATHER_KEYWORDS = [
  ['暴雨', 'rainstorm'],
  ['大雨', 'heavy_rain'],
  ['雷雨', 'heavy_rain'],
  ['小雨', 'light_rain'],
  ['微雨', 'light_rain'],
  ['连绵雨', 'steady_rain'],
  ['持续降雨', 'steady_rain'],
  ['雨停', 'not_raining'],
  ['雨后', 'not_raining'],
  ['雨', 'rain'],
  ['大雪', 'heavy_snow'],
  ['小雪', 'light_snow'],
  ['积雪', 'snow_cover'],
  ['雪', 'snow'],
  ['阴', 'cloudy'],
  ['多云', 'cloudy'],
  ['晴', 'clear'],
  ['强风', 'strong_wind'],
  ['大风', 'strong_wind'],
  ['台风前', 'typhoon_approach'],
  ['台风后', 'post_typhoon'],
  ['台风', 'typhoon'],
];

const WEEKDAY_MAP = {
  日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6,
};

/**
 * Parses a human-friendly condition string (e.g. "6月-8月 · 19:00-02:00 · 雨/阴 · 触发词：停电、备用电源")
 * into engine-valid condition fields + optional activationKeywords.
 */
export function parseHumanConditionText(raw) {
  const text = String(raw ?? '').trim();
  const conditions = {};
  const activationKeywords = [];
  if (!text || PLACEHOLDER_RE.test(text)) return { conditions, activationKeywords, raw: '' };

  const kwMatch = /(?:触发词|关键词|激活词)\s*[:：]\s*([^\n·|]+)/u.exec(text);
  if (kwMatch) {
    activationKeywords.push(...splitMultiValues(kwMatch[1]));
  }

  // Time range HH:MM-HH:MM
  const timeRange = /\b([01]?\d|2[0-3]):([0-5]\d)\s*(?:[-~～–—至到])\s*([01]?\d|2[0-3]):([0-5]\d)\b/u.exec(text);
  if (timeRange) {
    conditions.startTime = `${timeRange[1].padStart(2, '0')}:${timeRange[2]}`;
    conditions.endTime = `${timeRange[3].padStart(2, '0')}:${timeRange[4]}`;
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
  const mdRange = /\b(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])\s*(?:[-~～至到])\s*(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])\b/u.exec(text);
  const cnSingleDate = /(1[0-2]|[1-9])\s*月\s*([12]\d|3[01]|[1-9])\s*[日号]/u.exec(text);
  if (mdRange) {
    conditions.startDate = `${mdRange[1].padStart(2, '0')}-${mdRange[2].padStart(2, '0')}`;
    conditions.endDate = `${mdRange[3].padStart(2, '0')}-${mdRange[4].padStart(2, '0')}`;
  } else if (cnSingleDate) {
    const m = Number(cnSingleDate[1]);
    const d = Number(cnSingleDate[2]);
    conditions.months = [m];
    conditions.daysOfMonth = [d];
  } else {
    // Month range e.g. 6月–8月 or seasons
    const monthSpan = /(1[0-2]|[1-9])\s*月\s*[-~～–—至到]\s*(1[0-2]|[1-9])\s*月/u.exec(text);
    const singleMonth = /(1[0-2]|[1-9])\s*月/u.exec(text);
    if (monthSpan) {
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
  if (weekdays.size) conditions.weekdays = [...weekdays].sort((a, b) => a - b);

  // Weather
  const weathers = new Set();
  for (const [token, code] of WEATHER_KEYWORDS) {
    if (text.includes(token)) weathers.add(code);
  }
  if (weathers.size) conditions.weatherTypes = [...weathers];

  return { conditions, activationKeywords, raw: text };
}

export function formatConditionSummary(conditions = {}, fallbackRaw = '') {
  if (fallbackRaw && String(fallbackRaw).trim()) return String(fallbackRaw).trim();
  const parts = [];
  if (conditions.months?.length) parts.push(`${conditions.months.join('/')}月`);
  if (conditions.daysOfMonth?.length) parts.push(`${conditions.daysOfMonth.join('/')}日`);
  if (conditions.startDate && conditions.endDate) parts.push(`${conditions.startDate}～${conditions.endDate}`);
  if (conditions.startTime && conditions.endTime) parts.push(`${conditions.startTime}–${conditions.endTime}`);
  if (conditions.weatherTypes?.length) parts.push(conditions.weatherTypes.join('/'));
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
  const source = String(rawText ?? '').replace(/\r\n?/gu, '\n');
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
    const chRaw = cleanLabelField(get('CHANNEL', 'LAYER', 'CH', '通道')).toUpperCase();
    const channel = ['TN', 'IN', 'EX', 'EV'].includes(chRaw) ? chRaw : 'IN';
    const parentRef = cleanLabelField(get('PARENT', 'PARENT_ID', 'TARGET', 'PLACE', '上级', '所属地点'));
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
      kind,
      name,
      origName,
      alias,
      fullNames,
      category,
      typeLabel,
      branch,
      channel,
      parentRef,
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
    if (item.targetRef) lines.push(`TARGET_ID: ${item.targetRef}`);
    const category=item.chosenType?.id || item.typeId || item.category || item.type;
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

// LJ-R62: Send the field layout; the filled sample is only for the author's preview.
export const WORKBENCH_OUTPUT_FORMAT = [
  '按目标类别选一种开头：=== ITEM: PLACE ===、=== ITEM: SLICE === 或 === ITEM: MAT ===。',
  '每个字段独占一行，写成“字段名: 内容”。PLACE 填 NAME、PARENT，可加 ORIG、ALIAS、FULL_NAMES；有下属平面的地点可加 SUBMAP: true。',
  'SLICE 填 PARENT、TITLE；MAT 填 CHANNEL、BRANCH、TITLE，按需填 VENUE。三类均可按资料填 TYPE、SUMMARY、COND。',
  '字段之后另起一行写 === BODY ===，接正文。最后另起一行写 === END ===。',
].join('\n');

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
TITLE: 停电蓄电池冷光·后台备注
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

/**
 * Builds the copyable prompt for external or secondary AI (0 bytes of local pack prose leaked).
 */
export function assembleCopilotPrompt({
  project,
  worldNotes = '',
  blueEntries = [],
  workshopSummaryEntries = [],
  pickedTitles = [],
  checklistRows = [],
  targetNode = null,
  userRequest = '',
  taskKind = 'place-batch',
} = {}) {
  const title = project?.title || '《未命名作品》';
  const baseMapLabel = project?.mapId ? `，目标底图：${project.mapId}` : '';
  const packLabel = project?.packKind === 'standalone-board'
    ? '独立地区块 (standalone-board)'
    : `地区补充包 (board-addon)${baseMapLabel}`;

  const treeLines = (project?.nodes || []).slice(0, 80).map(n => {
    const parent = (project?.nodes || []).find(p => p.id === n.parentId);
    return `- ${n.name}${n.hasSubMap ? ' [子底图容器]' : ''}${parent ? `（上级：${parent.name}）` : '（顶层）'}`;
  });

  const activeLoreBlocks = [
    ...subApiWorldbookEntries(blueEntries).filter(e => e?.checked !== false && e?.content).map(e => `### [所选世界书] ${e.title}\n${String(e.content)}`),
    ...subApiWorldbookEntries(workshopSummaryEntries).filter(e => e?.checked !== false && e?.content).map(e => `### [工坊阶段共识] ${e.title}\n${String(e.content)}`),
  ];

  const pendingTargets = (checklistRows || []).filter(r => r && !r.done);

  const taskPrompts = {
    'tree-pack': '请根据上述舞台设定，规划 3～6 个空间层级节点（可含 `SUBMAP: true` 的楼层/园区容器与下属具体房间/店铺），全部采用 `=== ITEM: PLACE ===` 输出。',
    'place-batch': '请为目标区域生成 2～4 个具名地点的完整信息（含一句话简介 SUMMARY 与环境质感常驻正文），全部采用 `=== ITEM: PLACE ===` 输出。',
    'slice-batch': '请为目标地点补充 2～3 条特定时段/天气/事件触发的专属条件词条，全部采用 `=== ITEM: SLICE ===` 输出。',
    'general-mat': '请生成 2～3 篇可复用的本包通用背景词条（通道可选 TN / IN / EX / EV），全部采用 `=== ITEM: MAT ===` 输出。',
  };

  return [
    '# 本次地点与词条写作任务',
    '',
    `## 1. 当前作品工程壳`,
    `- 作品名称：${title}`,
    `- 包形态：${packLabel}`,
    worldNotes.trim() ? `- 世界观与文风底线：${worldNotes.trim()}` : '',
    activeLoreBlocks.length ? `\n## 2. 已挂载常驻世界观底座\n${activeLoreBlocks.join('\n\n')}` : '',
    '',
    `## 3. 当前空间目录树（仅标题结构，不含本地包正文）`,
    treeLines.length ? treeLines.join('\n') : '- （尚无节点，请从顶层主区域开始规划）',
    pickedTitles.length ? `\n## 4. 已勾选参考目录名（仅标题，0 字底表正文）\n${pickedTitles.map(t => `- ${t}`).join('\n')}` : '',
    targetNode ? `\n## 5. 当前聚焦扩写点位\n- 名称：${targetNode.name}\n- 分类：${targetNode.category || targetNode.type || '具名地点'}\n- 现有简介：${targetNode.summary || '（待补）'}` : '',
    pendingTargets.length ? `\n## 6. 当前待写目标清单\n${formatChecklistLines(pendingTargets)}` : '',
    '',
    `## 7. 本次创作要求`,
    userRequest.trim() || taskPrompts[taskKind] || taskPrompts['place-batch'],
    '',
    `## 8. 严格输出格式（禁止输出 JSON 或 SQL，唯一使用 === ITEM === 纯文本定界块）`,
    `- 严守命名红线：\`NAME\` 写自然中文表面名；未改译的异文原名填入 \`ORIG\`（仅供留档备查，绝不混入搜索或激活）；\`TITLE\` 支持 \`短标题·后台备注\`（圆点后备注不会发给聊天 AI）。`,
    '- PLACE 的 ALIAS 写著名别名，FULL_NAMES 写完整激活名。TYPE 可写 目录中的细类中文名、四段编号，或“地域容器:自定义称谓”。MAT 的 CHANNEL、BRANCH 和 VENUE 分别是通道、归档支系与活动场地。',
    `- 正文要求：自然中文白描空间格局、材质细节、光线声响与动线，不写人物台词剧情，无需任何引号转义。`,
    '',
    WORKBENCH_OUTPUT_FORMAT,
  ].filter(Boolean).join('\n');
}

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
  const lines = String(rawText || '').replace(/\r\n?/gu, '\n').split('\n');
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
  const source = String(rawText || '').replace(/\r\n?/gu, '\n');
  let packKind = null;
  const summaryLines = [];
  const packSuggestions = [];

  const checklistSplit = source.split(/^===\s*CHECKLIST\s*===\s*$/imu);
  const evalPart = checklistSplit[0] || source;
  const checklistPart = checklistSplit.length > 1
    ? checklistSplit.slice(1).join('\n').split(/^===\s*(?:END_EVAL|ITEM\b.*)\s*===\s*$/imu)[0]
    : source;

  for (const rawLine of evalPart.split('\n')) {
    const line = rawLine.trim();
    if (!line || /^===\s*(?:EVAL|END_EVAL)\s*===$/iu.test(line)) continue;
    const kv = /^([A-Z_]+)\s*[:：]\s*(.*)$/iu.exec(line);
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
  const source = String(rawText || '').replace(/\r\n?/gu, '\n').trim();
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
