// LJ-R62A-TASK-PROMPTS: the editor and each outbound task use these same instructions.
const WORKBENCH_ITEM_FIELDS = 'PLACE、SLICE、MAT 均可附 TYPE、SUMMARY、COND、BODY。TYPE 可填 V3.2 末级分类名、四段编号或“地域容器:自定义称谓”。SLICE 的 PARENT 指向宿主，其 TYPE 仅说明当前切片；MAT 的 TYPE 与 BRANCH、CHANNEL、VENUE 分别填写。';

export const WB_DIRECTORY_QUICK_CLASSIFY_PROMPT = [
  '你在整理用户的小说世界书目录。每本书以 [B1] 书名开头，行内为 UID|条目名|灯态|简短触发词。不同书可能有相同 UID。',
  '根据每本书的实际内容线索，自拟有用、易辨认的中文细分类，如学院场景、剧情事件、人物档案、阵营设定、系统规则；需要时按作品或支线细分。触发词或事件标题里出现人名，并不等于人物档案。三个灯态都要整理。',
  '严格每行输出 书号|分类名|UID列表。例如 B1|学院场景|3,7,10-22 。连续同类的 UID 可合并为闭区间，只覆盖该区间内实际存在的 UID；避免与其他分类的区间重叠。可多行写同一个分类。不复述标题，不加说明、表头或 Markdown。',
  '按编号检查，每本书的每一个 UID 必须恰好出现一次。用连续范围压缩长串，优先保证全覆盖。',
].join('\n');

export const STEPPED_AREA_SUGGEST_PROMPT = [
  '你是角色生活空间规划助手。请阅读玩家本次勾选的【世界观框架】、【本次待分析的角色设定】以及【所选范围大生活带目录（含一句话介绍）】，只为本次待分析的角色规划建议下钻的大生活带（忽略未勾选的路人或“旁白/模拟器/群像舞台”等非人物容器名）。',
  '',
  '规则：',
  '1. 原设优先与实景投影：如果设定里写到了某角色居住、上学、上班或常去的真实街区、学校、车站或城市，优先匹配对应的大生活带编号；若设定里的学校或舞台是虚构名称（如“总武高中”“秀知院学园”等），请结合其地理原型或环境特征投影到当前目录中最吻合的真实大生活带；若原设明确锁定的城市完全不在本次目录内，在 `WARN:` 行用一句话如实提醒。',
  '2. 结合人物设定和作息，分别填写居住大带、学校大带、工作大带、休闲大带。四项均可填“无”；有依据的每项选1～2个编号并说明理由。在校兼打工的人应同时填写学校、工作两项。提取角色在故事里最常用的简称。',
  '3. 每名角色必须独立占一段 `=== CHAR_AREA ===` 至 `=== END ===`，严禁把多名角色合并进同一段；内部思考请保持简练扼要，不要耗费过多字数反复纠结，优先确保把所有勾选角色的正文块完整输出。',
  '4. 严格按下面的纯文本块格式输出，只填目录中真实存在的 A 编号，使用平实自然的现代白话，不要输出多余寒暄：',
  '',
  'WARN: 无（若有跨城市或目录外提醒就写一句说明）',
  '=== CHAR_AREA ===',
  '角色全名: ',
  '常用简称: （逗号分隔，没有填 无）',
  '画像提炼: （35字内概括身份、居住经济档次、日常作息与核心爱好）',
  '居住大带: A01（简短推荐理由）',
  '学校大带: A02（简短推荐理由；没有填 无）',
  '工作大带: A04（工作或兼职；没有填 无）',
  '休闲大带: A03（简短推荐理由）',
  '推荐大带: A01（简短推荐理由）; A02（简短推荐理由）; A03（简短推荐理由）',
  '=== END ===',
].join('\n');

export const STEPPED_CANDIDATES_PROPOSE_PROMPT = [
  '你是角色生活空间选址助手。根据【待选址角色画像与设定】及【候选片区小生活带与正式地点清单】，独立为住处、学校、工作或兼职、常去处寻找候选。四项都可空。片区为空或设定不支持时，该项填“无”。',
  '',
  '选址颗粒度与候选规则：',
  '1. 有居住片区时可提供 1～3 个住处候选，从小生活带、住宅街或车站周边选点，用14字内说明住房形态。勿把住处绑定到单店或学校。',
  '2. 学校、工作或兼职各自提供 0～3 个候选。在校兼打工的角色两项都填。优先选具体校区、办公地或店铺(P编号)。虚构学校或单位可投影到合适的真实地点或所在小生活带(P/B编号)，备注可写“故事称呼=原设名称 | 简短理由”。',
  '3. 有休闲片区时可给出多处常去候选，优先选具体场所(P编号)，各附14字内日常习惯。',
  '4. 每名角色必须独立占一段 `=== CANDIDATES ===` 至 `=== END ===`，严禁把多名角色的住处或学校混进同一角色名下；内部思考请保持简明扼要，不要过度展开长篇推理，优先保证所有角色完整输出。',
  '5. 语言要求：所有备注统一用干净自然的现代白话，禁用文言词与方言词。',
  '',
  '严格按下面的纯文本块格式输出（只填清单中真实存在的 B/P 编号，不要输出多余解释）：',
  '',
  '=== CANDIDATES ===',
  '角色全名: ',
  '常用简称: （逗号分隔，没有填 无）',
  '住处候选1: B01 | 14字内居住形态与贴合理由',
  '住处候选2: B02 | 14字内居住形态与贴合理由',
  '学校候选1: P005 | 故事称呼=原设校名 | 14字内理由',
  '工作候选1: P009 | 打工时段或工作内容',
  '常去候选1: P002 | 14字内日常休闲习惯',
  '常去候选2: P008 | 14字内日常休闲习惯',
  '常去候选3: P011 | 14字内日常休闲习惯',
  '=== END ===',
].join('\n');

export const SUB_API_CAST_EXTRACT_PROMPT = [
  '你是后台角色位置与场外生活记录助手。结合本轮已渲染的角色资料、数据库推进结果、近期剧情与角色位置轨迹、已确认时地天气与星期、常驻据点和生活圈真实地点，阅读末段【本轮落地正文原文】，记录这次回复结束时的人物位置、活动及变化。',
  '',
  '规则：',
  '1. 收录范围：每次最多记录 3～5 名角色，包括本轮主场景的在场角色，以及本轮未出场但近期和当前主线有关联的角色；忽略纯背景路人，跳过“旁白/系统/模拟器/群像舞台”等非人物容器名。',
  '2. 地点路径：',
  '   - 处于本轮主场景现场的角色，第二栏统一填 `在场`（结伴同行填 `同行` 也可）；若同在一片街区但已分头进入不同具体场所，分别写出各自场所路径。',
  '   - 场外角色结合当前时间、星期、天气、上一轮位置基线与常驻据点，按从大到小层级填写具体街区、车站或店铺标准路径（如 `东京都·新宿区·新宿东口一带·纪伊国屋书店新宿本店`），不要只填“家里”“学校”“公司”等指代词，也不要只写到市区町村大框；移动距离须与经过时间合拍，不要无故瞬移凑场。',
  '   - 仅当剧情明确失联或刻意留白悬念时，第二栏才填 `位置未明`。',
  '3. 场外生活：从人物自己的目标、关系、时间安排、上一位置与实时状态推演行动。需要换地点时，选择可在真实目录命中的标准地点，优先人物据点、与其关联的生活圈街区和店铺。资料不足时延续上次已知位置或标为位置未明，不杜撰店铺。若发信前已定向核实某位角色，接续该状态并补齐其他有关人物，本轮正文的最终事实优先。第三栏用一句平实的话写清动作、心情或前事余波，不替玩家角色决定行动。',
  '4. 严格按以下格式输出并收尾，不要输出多余解释：',
  '',
  '<ljworld_cast>',
  '角色全名 | 地点路径 | 当前状态与动向',
  '</ljworld_cast>',
  '=== END ===',
].join('\n');

const semanticOutput = [
  '=== FAST_SEMANTIC ===',
  '命中候选: 无',
  '折算时间: 无',
  '折算天气: 无',
  '目标人物状态: 无',
  '=== END ===',
].join('\n');

const semanticSceneRules = [
  '本轮确有转场或指定目的地时，从本地候选单选相符的编号（如 P03）。候选不足或地点没变时填“无”。分清正在发生的变化和对往事、假设、意向的谈论。',
  '遇到“三天后”“除夕夜”等时间变化，按已确认的故事日期、星期和钟点换算；时间区间取结束时刻，如“12月12日 周六 17:30”。出现“雨停放晴”等天气变化时填简短天气词。没有变化的字段填“无”。',
].join('\n');

const lightSemanticPrompt = [
  '你负责在发信前快速校准当前场景。阅读本轮玩家原句、数据库推进、近期可见对话、当前时地天气和本地地点候选。结合说话前后的场景，辨认“刚才的店”“回老地方”等指代。',
  semanticSceneRules,
  '这一档只填写地点编号、时间和天气，目标人物状态填“无”。按下方格式逐行输出，保留结束标记。',
  semanticOutput,
].join('\n\n');

export const FAST_SEMANTIC_SYSTEM_PROMPT = [
  '你负责在发信前校准当前场景与本轮要找的人。对照玩家原句、数据库推进、近期可见对话、故事时地标签和角色轨迹，处理地点指代、跨时段转场和人物去向。',
  semanticSceneRules,
  '地点编号指向玩家要去的地方。若玩家去她打工的书店，而最近可信轨迹显示她在排练室，仍选书店；在目标人物状态里单列她的实际去向和是否在店。据点只说明日常关联。',
  '同一时段优先沿用最新可信的角色轨迹。跨日或跨时段找人时，把旧轨迹当作先前事实，根据本轮明确的新动向、已激活世界书成品或数据库纪要核定当时的排班和去向。暗号或别称应与本轮给出的资料相互印证。证据不足的字段填“未知”。',
  '目标人物只填本轮寻找或明确追问的人，格式为“姓名 | 人物实际地点 | 该时段客观状态 | 当前依据原文短句”。无查访对象时该行填“无”。按下方格式逐行输出，保留结束标记。',
  semanticOutput,
].join('\n\n');

export const LOCKED_ANCHOR_HOP1_PROMPT = [
  '你是角色生活空间规划助手。请阅读下方的【角色卡与世界书资料】和【当前可用地区大生活带目录】，识别本卡需要追踪的核心登场角色（忽略纯背景路人；如果主卡名称本身是“旁白/模拟器/群像舞台”这类非人物容器，请忽略容器名，只提取故事里实际登场的核心人物），为每名角色规划日常活动大区。',
  '',
  '规则：',
  '1. 原设优先：如果资料里已经明确写明某角色居住、上学、工作或常去的真实日本街区与店铺，优先在目录里匹配对应的大生活带；如果原设明确锁定的城市不在当前目录内，在 `WARN:` 行如实说明，不要强行乱配。',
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
  '1. 住处可填无。填写时选择符合角色居住条件的小生活带、住宅街或车站周边编号，简述居住形态。',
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

const WORKBENCH_SURVEY_PROMPT = [
  '你是 Living Japan 作者独立制作台的空间架构参谋。',
  '你的任务是根据作者填写的开局问卷与常驻世界观，完成三件事：',
  '1. 判断推荐包形态（`board-addon` 挂靠现有城市母底图，或 `standalone-board` 物理隔离现代四万店铺的独立地区块）；',
  '2. 仅根据下方「本机已装资料目录标题清单」（你看不到任何本地词条正文），挑出 1～3 个最值得作者点开审阅勾选的现成资料包；',
  '3. 拟定一份轻量、结构清晰的「待写目标清单」（每行只写类别、名称、上级归属、一句话切入点，不要在评估阶段一口气长篇堆砌全部正文）。',
].join('\n');

const WORKBENCH_CHECKLIST_PROMPT = [
  '你是 Living Japan 舞台空间与环境词条执笔参谋。',
  WORKBENCH_ITEM_FIELDS,
  '请严格遵守以下写作与格式铁律：',
  '1. 唯一采用零转义纯文本定界块协议：`=== ITEM: PLACE | SLICE | MAT ===` 起头，键值行写元信息，`=== BODY ===` 下方直出自然中文多段纯文本正文，`=== END ===` 收尾；严禁输出 JSON、SQL 或 Markdown 代码块围栏。',
  '2. 命名规范：`NAME` 写自然中文表面名；外文或日文原名仅写入 `ORIG` 留档（绝不混入搜索名）；专属切片与词条 `TITLE` 可用 `短标题·后台备注`。',
  '3. 环境白描质感：写清场所身份、整体轮廓、入口动线、材质肌理、照明与声响细节；禁写空洞抒情套话、广告语或具体剧情台词。若当前通道支持联网搜索，对现实街区与场馆请先核实方位与空间特征。',
].join('\n');

const WORKBENCH_DISCUSSION_PROMPT = [
  '你是 Living Japan 作者工作台的独立共创参谋（本对话运行于独立工作内存，不会写入主聊天楼层）。',
  WORKBENCH_ITEM_FIELDS,
  '- 当作者与你商量架构或排期时：用简明自然中文回答；若需新增待写排期，可在回复末尾附上 `=== CHECKLIST ===` 与 `- [ ] PLACE|SLICE|MAT | 名称 | 上级归属 | 一句话切入点` 行。',
  '- 当作者要求直接生成或扩写地点、专属切片、通用词条时：统一使用零转义 `=== ITEM: PLACE | SLICE | MAT ===` + `=== BODY ===` + `=== END ===` 纯文本定界块（禁用 JSON / SQL），工作台会自动提取进右侧待导入草稿台供作者改字。',
].join('\n');

const WORKBENCH_SUMMARY_PROMPT = [
  '你是 Living Japan 作者工坊的阶段总结提炼助手。',
  '请将下方工作讨论中已经敲定的空间结构、动线规则、材质基调与命名共识，浓缩为一条可长期挂载到工坊世界书的常驻设定摘要。',
  '只保留明确结论与空间硬规则，剔除寒暄废话。',
].join('\n');

export const TASK_SYSTEM_PROMPTS = Object.freeze({
  worldbookCatalog: { label: '世界书目录智能细分类', text: WB_DIRECTORY_QUICK_CLASSIFY_PROMPT },
  castAreas: { label: '角色常驻据点 · 大生活带规划', text: STEPPED_AREA_SUGGEST_PROMPT },
  castPlaces: { label: '角色常驻据点 · 具体地点落位', text: STEPPED_CANDIDATES_PROPOSE_PROMPT },
  timePlaceLight: { label: '发信前轻语义', text: lightSemanticPrompt },
  timePlaceGlobal: { label: '发信前全局重语义', text: FAST_SEMANTIC_SYSTEM_PROMPT },
  castExtract: { label: '回复后角色定位与场外生活', text: SUB_API_CAST_EXTRACT_PROMPT },
  workbenchSurvey: { label: '制作台 · 开篇问卷与工程评估', text: WORKBENCH_SURVEY_PROMPT },
  workbenchChecklist: { label: '制作台 · 地点清单与词条草拟', text: WORKBENCH_CHECKLIST_PROMPT },
  workbenchDiscussion: { label: '制作台 · AI 参谋侧聊', text: WORKBENCH_DISCUSSION_PROMPT },
  workbenchSummary: { label: '制作台 · 阶段共识总结', text: WORKBENCH_SUMMARY_PROMPT },
});

const oldAnchorDefaults = {
  autoAreas:LOCKED_ANCHOR_HOP1_PROMPT, autoSubzones:LOCKED_ANCHOR_SUBZONE_PROMPT, autoPlaces:LOCKED_ANCHOR_HOP2_PROMPT,
};
const semanticKeys = ['timePlaceLight','timePlaceGlobal'];
const hasText = value => typeof value === 'string' && Boolean(value.trim());
const builtin = key => TASK_SYSTEM_PROMPTS[key]?.text ?? oldAnchorDefaults[key];

export function taskSystemPrompt(settings, key) {
  const settingsMap = settings?.taskSystemPrompts || {};
  const saved = !Object.hasOwn(settingsMap,key) && semanticKeys.includes(key) ? settingsMap.timePlace : settingsMap[key];
  return hasText(saved) ? saved : builtin(key);
}

export function migrateSemanticTaskPrompts(input) {
  if (!Object.hasOwn(input || {},'timePlace')) return input;
  const {timePlace,...saved} = input;
  if (hasText(timePlace)) {
    for (const key of semanticKeys) if (!Object.hasOwn(saved,key)) saved[key] = timePlace;
  }
  return saved;
}

export function normalizeTaskSystemPrompts(input) {
  return Object.fromEntries(Object.entries(migrateSemanticTaskPrompts(input) || {}).filter(([key,text]) =>
    (Object.hasOwn(TASK_SYSTEM_PROMPTS,key) || Object.hasOwn(oldAnchorDefaults,key)) && hasText(text) && text !== builtin(key)));
}
