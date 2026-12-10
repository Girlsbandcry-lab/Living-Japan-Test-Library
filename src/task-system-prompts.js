import { CAST_ANCHOR_TASKS } from './cast-anchor-task-prompts.js';
import { WORKBENCH_TASKS } from './workbench-task-prompts.js';
import { slotName } from './task-prompt-materials.js';
import { previousAnchorRules, stripLegacyTaskFormat } from './task-prompt-legacy-formats.js';

export const STEPPED_AREA_SUGGEST_PROMPT = CAST_ANCHOR_TASKS.castAreas.text;
export const STEPPED_CANDIDATES_PROPOSE_PROMPT = CAST_ANCHOR_TASKS.castPlaces.text;
export const WB_DIRECTORY_QUICK_CLASSIFY_PROMPT = [
  '你是小说世界书的目录整理助手。每本书独立归类，依据条目标题、灯态和已有触发词辨认用途。人名出现在标题或触发词里，不一定是人物档案。',
  '用四至八个汉字命名细类，如学院场景、人物档案或阵营设定。让作者一眼能看出这组条目的内容。',
  '三种灯态都收录，包括触发词为空的常驻条目。逐书核对每个 UID 恰好归类一次。同类连续编号可合并闭区间，不跨入其他分类。',
  '{{世界书条目目录}}',
].join('\n');

const catalogueFormat = '书号|分类名|UID列表\n例如 B1|学院场景|3,7,10-22。每行一组，不加表头或说明。';
const declarations = tags => tags.map(tag => '{{' + slotName(tag) + '}}').join('\n');
const semanticSlots = ['world_setting','season_weather','event_list','world_loc_info','cast_anchors','calendar_rule','scene_context','story_excerpt','story_progress'];
const castSlots = ['scene_context','character_profiles','cast_trail','story_excerpt','story_progress','world_lore','spatial_catalog','reply_text'];

export const SUB_API_CAST_EXTRACT_PROMPT = [
  '你是后台角色位置与场外生活记录助手。结合本轮已渲染的角色资料、数据库推进结果、近期剧情与角色位置轨迹、已确认时地天气与星期、常驻据点和生活圈真实地点，阅读本轮已经落地的正文，记录这次回复结束时的人物位置、活动及变化。',
  '',
  '规则：',
  '1. 收录范围：每次最多记录 3～5 名角色，包括本轮主场景的在场角色，以及本轮未出场但近期和当前主线有关联的角色；忽略纯背景路人，跳过“旁白/系统/模拟器/群像舞台”等非人物容器名。',
  '2. 地点路径：',
  '   - 处于本轮主场景现场的角色，第二栏统一填 `在场`（结伴同行填 `同行` 也可）；若同在一片街区但已分头进入不同具体场所，分别写出各自场所路径。',
  '   - 场外角色结合当前时间、星期、天气、上一轮位置基线与常驻据点，照作品目录从上级区域写到具体场所，避开含混指代，保留能确认的地点层级；移动距离须与经过时间合拍，不要无故瞬移凑场。',
  '   - 仅当剧情明确失联或刻意留白悬念时，第二栏才填 `位置未明`。',
  '3. 场外生活：从人物自己的目标、关系、时间安排、上一位置与实时状态推演行动。需要换地点时，选择可在真实目录命中的标准地点，优先人物据点、与其关联的生活圈街区和店铺。资料不足时延续上次已知位置或标为位置未明，不杜撰店铺。若发信前已定向核实某位角色，接续该状态并补齐其他有关人物，本轮正文的最终事实优先。第三栏用一句平实的话写清动作、心情或前事余波，不替玩家角色决定行动。',
  '{{时间切片与场外步频口径}}',
  declarations(castSlots),
].join('\n');

const castFormat = [
  '<ljworld_cast>',
  '角色全名 | 地点路径 | 当前状态与动向',
  '</ljworld_cast>',
  '=== END ===',
].join('\n');

export const FAST_SEMANTIC_SYSTEM_PROMPT = [
  '你是故事时空校准助手。根据本轮玩家原话、剧情推进和已确认的场景，校准本轮结束时的时空。可用 <thinking>判定摘要</thinking> 简记已确认的时间基准、地点指代和天气意图。简单情况几个字即可，复杂情况可补充必要的日期或指代依据。正式字段只写在摘要之外的结果区。',
  '角色姓名中的地名、台词里谈到的外地和未来行程都不构成本轮转场。地点未变或只在假设、回忆中出现，填“无”。确实前往某地时，优先采用启用作品中的同名舞台，再用空间树或角色据点辨认指代。跨城名所和常见同名地即使在局部树外，也可按可靠地理知识补全省、市、区与目的地，用·连接。无法确定归属时填“无”。',
  '相对时间从最近已知的故事日期推进，区间取结束时刻。公历只写 MM-DD 和已知的时刻或时段，不补年份。自由历法沿用故事纪年和时令。没有时间推进时填“无”。',
  '先判天气意图。寒暄、问预报、回忆或比喻都填“无”，沿用当前天气。当场变天、雨停或起风才写新的标准气象词。玩家明确写雨停，就写“雨停”，不要据此推断晴、阴或多云。现场确实发生看花、听蝉或喂猫等互动，可保留相应风物词。天气未变时只保留现场风物词。',
  '只从活动目录照抄本轮确实发生的特殊活动名。提及、假设或尚未开始都填“无”。根据本轮起止时间及切片口径，从四个跨度值中只选一个。',
  '{{时间切片与场外步频口径}}',
  declarations(semanticSlots),
].join('\n');

export const FAST_SEMANTIC_FORMAT = [
  '=== FAST_SEMANTIC ===',
  '地点路径: 无',
  '折算时间: 无',
  '折算天气: 无',
  '特殊活动名: 无',
  '时间跨度信号: slow | slice_shift | day_jump | long_jump',
  '=== END ===',
].join('\n');

export const LOCKED_ANCHOR_HOP1_PROMPT = [
  '你是角色生活空间规划助手。请阅读下方的【角色卡与世界书资料】和【当前可用地区大生活带目录】，识别本卡需要追踪的核心登场角色（忽略纯背景路人；如果主卡名称本身是“旁白/模拟器/群像舞台”这类非人物容器，请忽略容器名，只提取故事里实际登场的核心人物），为每名角色规划日常活动大区。',
  '',
  '规则：',
  '1. 原设优先：如果资料里已经明确写明某角色居住、上学、工作或常去的作品中已有的地区与场所，优先在目录里匹配对应的大生活带；如果原设明确锁定的城市不在当前目录内，在 `WARN:` 行如实说明，不要强行乱配。',
  '2. 人设契合：原设没有指定具体地名时，结合角色的年龄身份、经济条件（租房居住档次）、上学上班合理距离和兴趣爱好，从目录里挑选 1～3 个最合适的大生活带编号（涵盖有依据的居住、上学、工作和休闲方向；生活圈集中的角色选 1～2 个就可以）。',
  '3. 严格按下面的纯文本块格式输出，只填目录里真实存在的编号，使用干净平实的现代白话，不要写多余解释：',
  '',
  'WARN: 无（如果有跨地区冲突就写具体说明）',
  '=== CHAR ===',
  '角色全名: ',
  '画像提炼: （30字内概括身份、居住经济档次、日常作息和核心爱好，并注明原设有没有指定具体地名）',
  '候选大带: A01, A05',
  '=== END ===',
].join('\n');

export const LOCKED_ANCHOR_SUBZONE_PROMPT = [
  '候选大生活带下辖点位比较多，请先根据【角色画像提炼】和下方【超大带下属小生活带目录】，为对应角色缩小范围，挑选 1～3 个最合适的小生活带编号（只填真实存在的 B 编号，不要写多余解释）：',
  '',
  '=== SUBZONE ===',
  '角色全名: ',
  '候选小带: B02, B07',
  '=== END ===',
].join('\n');

export const LOCKED_ANCHOR_HOP2_PROMPT = [
  '请根据【角色画像提炼】和下方展开的【候选区域小生活带及下辖地点目录】，为每名角色绑定日常常驻据点。',
  '',
  '选址颗粒度规则：',
  '1. 住处可填无。填写时选择符合角色居住条件的小生活带或合适的居住区域编号，简述居住形态。',
  '2. 学校和工作各可填一处或无，兼读和打工时两个地点分别填写。优先用真实校区或店铺；虚构学校或公司可投影到合适的真实地点，并注明故事称呼。',
  '3. 常去处可空，也可列多处。优先选择具体地点，并在每行用12字内描述日常习惯。',
  '4. 原设已经点名的具体街区或店铺如果在目录里存在，必须优先命中。',
  '5. 语言要求：备注统一使用干净平实的现代标准白话，禁用文言字词（如“栖身”“寻觅”“距站”“任职”）与方言土语（如“歇脚”“揣着”“琢磨”）。',
  '',
  '严格按下面的纯文本块格式输出（只填编号与简短备注，由系统自动还原标准路径）：',
  '',
  '=== ANCHOR ===',
  '角色全名: ',
  '住处: 节点编号 | 12字内居住形态备注',
  '学校: 节点编号 | 就读情况（没有填 无）',
  '工作: 节点编号 | 工作或兼职情况（没有填 无）',
  '常去1: 节点编号 | 12字内日常习惯备注',
  '常去2: 节点编号 | 12字内日常习惯备注（没有就填 无）',
  '=== END ===',
].join('\n');

export const TASK_SYSTEM_PROMPTS = Object.freeze({
  worldbookCatalog:{label:'世界书目录智能细分类',text:WB_DIRECTORY_QUICK_CLASSIFY_PROMPT,
    format:catalogueFormat,slots:['worldbook_catalog'],required:['worldbook_catalog']},
  ...CAST_ANCHOR_TASKS,
  timePlaceLight:{label:'发信前 · 轻语义',text:FAST_SEMANTIC_SYSTEM_PROMPT,format:FAST_SEMANTIC_FORMAT,
    inlineRequired:['时间切片与场外步频口径'],slots:semanticSlots,required:['scene_context','event_list','world_loc_info']},
  castExtract:{label:'回复后角色定位与场外生活',text:SUB_API_CAST_EXTRACT_PROMPT,format:castFormat,
    inlineRequired:['时间切片与场外步频口径'],slots:castSlots,required:['scene_context','character_profiles','reply_text']},
  ...WORKBENCH_TASKS,
});

const oldAnchorDefaults = {
  autoAreas:LOCKED_ANCHOR_HOP1_PROMPT, autoSubzones:LOCKED_ANCHOR_SUBZONE_PROMPT, autoPlaces:LOCKED_ANCHOR_HOP2_PROMPT,
};
const hasText = value => typeof value === 'string' && Boolean(value.trim());
const builtin = key => TASK_SYSTEM_PROMPTS[key]?.text ?? oldAnchorDefaults[key];

const legacyBlocks = {
  castAreas: {start:'===CHAR_AREA===',field:/^(?:角色全名|常用简称|故事简称|简称|画像提炼|身份主轴|收入消费与居住层次|学业或工作态度|空间爱好|(?:居住|住处|学校|单位|学校或工作|工作(?:[／/]兼职)?|兼职|常去|休闲|推荐|候选|建议)大带)\s*[:：]/u},
  castPlaces: {start:'===CANDIDATES===',field:/^(?:角色全名|常用简称|故事简称|简称|单位类型|(?:住处|学校|学校或工作|工作(?:[／/]兼职)?|兼职|常去)候选\s*\d*)\s*[:：]/u},
  timePlaceLight: {start:'===FAST_SEMANTIC===',field:/^(?:地点(?:路径)?|标准地点(?:链|路径)|命中地点|补充地点路径|(?:折算|标准)?时间|时间折算|(?:折算)?天气|天气折算|(?:特殊)?活动名?|(?:时间)?跨度(?:信号)?|(?:pace|span)_?signal)\s*[:：]/iu},
  castExtract: {start:'<LJWORLD_CAST>',end:'</LJWORLD_CAST>',field:/^[^|｜]+[|｜][^|｜]+[|｜][^|｜]+$/u},
};
function removeLegacyBlock(key, text) {
  const spec = legacyBlocks[key];
  if (!spec) return text;
  const marker = line => line.trim().replace(/[ \t]/g,'').toUpperCase();
  const lines = text.split('\n'), kept = [];
  for (let i=0; i<lines.length; ++i) {
    if (marker(lines[i]) !== spec.start) {kept.push(lines[i]); continue;}
    let end = i+1;
    while (end < lines.length && !/^\s*(?:===|<\/?ljworld_cast>)/iu.test(lines[end])) end++;
    const body = lines.slice(i+1,end).filter(line => line.trim());
    if (end === lines.length || marker(lines[end]) !== (spec.end || '===END===') ||
        !body.some(line => spec.field.test(line.trim()))) {
      kept.push(lines[i]);
      continue;
    }
    if (key === 'castAreas') {
      let previous = kept.length-1;
      while (previous >= 0 && !kept[previous].trim()) previous--;
      for (const header of [/^\s*WARN\s*[:：]/iu,/^\s*舞台基调\s*[:：]/u]) {
        if (previous >= 0 && header.test(kept[previous])) {
          kept.length=previous--;
          while (previous >= 0 && !kept[previous].trim()) previous--;
        }
      }
    }
    kept.push(...body.filter(line => !spec.field.test(line.trim())));
    i = end;
    if (spec.end) {
      let next = i+1;
      while (next < lines.length && !lines[next].trim()) next++;
      if (marker(lines[next] || '') === '===END===') i=next;
    }
  }
  return kept.join('\n');
}

// Remove a recognized machine example only. Preserve prose on either side and custom settings on disk.
export function editableTaskRule(key, saved) {
  const spec = TASK_SYSTEM_PROMPTS[key];
  if (!spec?.format) return saved;
  const normalized = saved.replace(/\r\n/g,'\n');
  let text = normalized;
  if (text.includes(spec.format)) text = text.replaceAll(spec.format,'').trimEnd();
  text = removeLegacyBlock(key,stripLegacyTaskFormat(key,text));
  if (text.trim() === previousAnchorRules[key]) return spec.text;
  if (key === 'castPlaces') {
    text = text.replace(/^[ \t]*\{\{可选近期剧情摘录\}\}[ \t]*(?:\n|$)/gmu,'').replaceAll('{{可选近期剧情摘录}}','');
  }
  if (text === normalized) return saved;
  return saved.includes('\r\n') && !/(?<!\r)\n/u.test(saved) ? text.replaceAll('\n','\r\n') : text;
}

export function taskSystemPrompt(settings, key) {
  const fallback = builtin(key);
  if (fallback === undefined) return undefined;
  const settingsMap = settings?.taskSystemPrompts || {};
  const saved = key === 'timePlaceLight' && !Object.hasOwn(settingsMap,key) ? settingsMap.timePlace : settingsMap[key];
  if (!hasText(saved)) return fallback;
  const rule = editableTaskRule(key,saved);
  return hasText(rule) ? rule : fallback;
}

export function migrateSemanticTaskPrompts(input) {
  if (!Object.hasOwn(input || {},'timePlace')) return input;
  const {timePlace,...saved} = input;
  if (hasText(timePlace) && !Object.hasOwn(saved,'timePlaceLight')) saved.timePlaceLight = timePlace;
  return saved;
}

export function normalizeTaskSystemPrompts(input) {
  return Object.fromEntries(Object.entries(migrateSemanticTaskPrompts(input) || {}).filter(([key,text]) =>
    (Object.hasOwn(TASK_SYSTEM_PROMPTS,key) || Object.hasOwn(oldAnchorDefaults,key)) && hasText(text) &&
    (Object.hasOwn(previousAnchorRules,key) ? editableTaskRule(key,text) : text) !== builtin(key)));
}
