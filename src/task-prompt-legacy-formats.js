// LJ-4.1-LEGACY-FORMATS: recognize published template rows only; leave neighboring user instructions intact.
// Compare the complete published rule before adopting a new default. One changed word keeps the author's rule.
export const previousAnchorRules = {
  castAreas:`你是角色生活空间规划助手。请从候选目录为本次勾选的人物推荐日常活动大区，跳过旁白、模拟器等非人物容器。
以玩家指定的安排为先。其次优先安排在已启用的架空舞台，人物原设里的现实故乡排在这些舞台之后。其余情况按本次投射模式处理。
先用 80～150 字写一段全体人物共用的舞台基调，写清共同舞台的环境、时代生活气息；若人物来自不同作品，点明他们为何在这里共同生活。资料未说明的来历保持开放。
每人独立成段，写全名与日常简称。分列身份主轴、收入与消费习惯及相应的居住层次、对学业或工作的态度。用白话写出这些特点如何影响日常选址。
每人给 2～4 种能落到具体场所的日常习惯。先用人设写明的爱好；没写常去哪时，从性格、作息、预算推得合适的去处，例如在旧书店淘谱、去河堤夜跑。推测只作选址建议。
把侧写用在住处、学校、工作或兼职、常去休闲四项上。每项从本次目录选 1～2 个 A 编号，分别说明人物为何会在该处生活、学习、工作或停留。缺乏依据填“无”。在校兼打工的人同时填写学校和工作。
{{玩家最高指令与偏好}}
{{架空包舞台树}}
{{世界观与阶段共识}}
{{角色侧写档案}}
{{候选空间目录}}
{{可选近期剧情摘录}}`,
  castPlaces:`你是角色生活空间选址助手。请在本批人物各自勾选的片区里，分别寻找住处、学校、工作或兼职、常去处。
采用玩家的本轮偏好。目录含优先舞台时，先从该舞台为人物选址，角色原设里的现实故乡排在这些舞台之后。
住处给 1～3 个候选，从小生活带或居住区选择，用 14 字以内说明住房形态。住处不要绑到一家店或一所学校。
学校与工作各给 0～3 个候选，在校兼打工的人两项都填。用已确认的工作态度和消费能力挑具体学校、岗位或楼内店铺。虚构学校或单位可投射到合适地点或生活带，备注中保留故事称呼。
常去处根据人物的空间爱好、地点分类和简介选择，各附 14 字内的日常习惯。沿目录缩进核对楼内门店所属的场馆。只用目录列出的编号：A 为大区或核心舞台，S 为小片区，P 为场所。片区为空或设定缺少依据时，对应项填“无”。
每人独立成段，覆盖本批所有人物。备注用简明自然的现代白话。
{{玩家最高指令与偏好}}
{{架空包舞台树}}
{{世界观与阶段共识}}
{{角色侧写档案}}
{{候选空间目录}}`,
};

const itemFields = 'PLACE、SLICE、MAT 均可附 TYPE、SUMMARY、COND、BODY。TYPE 可填目录中的末级分类名、四段编号或“地域容器:自定义称谓”。SLICE 的 PARENT 指向宿主，其 TYPE 仅说明当前切片；MAT 的 TYPE 与 BRANCH、CHANNEL、VENUE 分别填写。';
const itemFormat = [
  '按目标类别选一种开头：=== ITEM: PLACE ===、=== ITEM: SLICE === 或 === ITEM: MAT ===。',
  '每个字段独占一行，写成“字段名: 内容”。PLACE 填 NAME、PARENT，可加 ORIG、ALIAS、FULL_NAMES；有下属平面的地点可加 SUBMAP: true。',
  'SLICE 填 PARENT、TITLE；MAT 填 CHANNEL、BRANCH、TITLE，按需填 VENUE。三类均可按资料填 TYPE、SUMMARY、COND。',
  '字段之后另起一行写 === BODY ===，接正文。最后另起一行写 === END ===。',
];
const publishedRules = {
  workbenchChecklist:new Map([
    [itemFields,''],
    ['1. 唯一采用零转义纯文本定界块协议：`=== ITEM: PLACE | SLICE | MAT ===` 起头，键值行写元信息，`=== BODY ===` 下方直出自然中文多段纯文本正文，`=== END ===` 收尾；严禁输出 JSON、SQL 或 Markdown 代码块围栏。',''],
  ]),
  workbenchDiscussion:new Map([
    [itemFields,''],
    ['- 当作者与你商量架构或排期时：用简明自然中文回答；若需新增待写排期，可在回复末尾附上 `=== CHECKLIST ===` 与 `- [ ] PLACE|SLICE|MAT | 名称 | 上级归属 | 一句话切入点` 行。',
      '- 当作者与你商量架构或排期时，用简明自然中文回答。需要新增排期时，可在回复末尾附上待写清单。'],
    ['- 当作者要求直接生成或扩写地点、专属切片、通用词条时：统一使用零转义 `=== ITEM: PLACE | SLICE | MAT ===` + `=== BODY ===` + `=== END ===` 纯文本定界块（禁用 JSON / SQL），工作台会自动提取进右侧待导入草稿台供作者改字。',
      '- 当作者要求直接生成或扩写地点、专属切片、通用词条时，提供可供作者改字的草稿。'],
  ]),
};
const surveyHeader = '## 请严格按以下零转义纯文本标签格式返回（不要输出 JSON 或代码块外壳）：';
const checklistRow = /^-\s*\[[ xX]\]\s*(?:PLACE|SLICE|MAT)\b.*[|｜].*[|｜].*[|｜].+/iu;
const field = /^([A-Z_]+)\s*[:：]/u;
const itemFieldsByKind = {
  PLACE:['NAME','PARENT'],SLICE:['PARENT','TITLE'],MAT:['CHANNEL','BRANCH','TITLE'],
};
const itemKeys = new Set('NAME PARENT TITLE TYPE ORIG ALIAS FULL_NAMES SUBMAP SUMMARY COND CHANNEL BRANCH VENUE'.split(' '));
const catalogueRow = /^(?:(?:例(?:如)?|示例)\s*[:：]?\s*)?B\d+\s*[|｜][^|｜]+[|｜]\s*\d+(?:\s*(?:[,，、]|[-–—])\s*\d+)*[。.]?$/iu;
const catalogueRule = /^严格每行输出 书号\|分类名\|UID列表。例如 (.+?)\s*。连续同类的 UID 可合并为闭区间，只覆盖该区间内实际存在的 UID；避免与其他分类的区间重叠。可多行写同一个分类。不复述标题，不加说明、表头或 Markdown。$/u;

function blockEnd(lines,start,endTag) {
  for (let pos=start;pos<lines.length;pos++) {
    if (lines[pos]===endTag) return pos+1;
    if (/^===/u.test(lines[pos])) break;
  }
  return 0;
}

function surveyEnd(lines,start) {
  let i=lines[start]===surveyHeader ? start+1 : start;
  if (lines[i++]!=='=== EVAL ===') return 0;
  const keys=new Set();
  for (;i<lines.length && lines[i]!=='=== CHECKLIST ===';i++) {
    if (!lines[i]) continue;
    const key=field.exec(lines[i])?.[1];
    if (!['PACK_KIND','SUMMARY','PICK_PACK'].includes(key)) return 0;
    keys.add(key);
  }
  if (lines[i++]!=='=== CHECKLIST ===' || !keys.has('PACK_KIND') || !keys.has('SUMMARY')) return 0;
  let rows=0;
  for (;i<lines.length && lines[i]!=='=== END_EVAL ===';i++) {
    if (!lines[i]) continue;
    if (!checklistRow.test(lines[i])) return 0;
    rows++;
  }
  return rows && lines[i]==='=== END_EVAL ===' ? i+1 : 0;
}

function itemEnd(lines,start) {
  const kind=/^===\s*ITEM\s*[:：]\s*(PLACE|SLICE|MAT)\s*===$/iu.exec(lines[start])?.[1]?.toUpperCase();
  if (!kind) return 0;
  let i=start+1;
  const keys=new Set();
  for (;i<lines.length && lines[i]!=='=== BODY ===';i++) {
    if (!lines[i]) continue;
    const key=field.exec(lines[i])?.[1];
    if (!itemKeys.has(key)) return 0;
    keys.add(key);
  }
  return lines[i]==='=== BODY ===' && itemFieldsByKind[kind].every(key=>keys.has(key)) ? blockEnd(lines,i+1,'=== END ===') : 0;
}

function summaryEnd(lines,start) {
  let i=lines[start]==='=== SUMMARY ===' ? start+1 : start;
  if (!/^(?:输出格式\s*[:：]\s*)?TITLE\s*[:：]/u.test(lines[i++] || '')) return 0;
  while (lines[i]==='') i++;
  return lines[i]==='=== BODY ===' ? blockEnd(lines,i+1,'=== END ===') : 0;
}

function formatEnd(key,lines,start) {
  if (key==='workbenchSurvey') return surveyEnd(lines,start);
  if (key==='workbenchSummary') return summaryEnd(lines,start);
  if (key==='worldbookCatalog') {
    if (lines[start]==='书号|分类名|UID列表') {
      let i=start+1;
      while (i<lines.length && catalogueRow.test(lines[i])) i++;
      return i;
    }
    const example=catalogueRule.exec(lines[start])?.[1];
    return example && catalogueRow.test(example.trim()) ? start+1 : 0;
  }
  if (itemFormat.every((line,index)=>lines[start+index]===line)) return start+itemFormat.length;
  if (key==='workbenchDiscussion' && lines[start]==='=== CHECKLIST ===') {
    let i=start+1;
    while (i<lines.length && checklistRow.test(lines[i])) i++;
    if (i>start+1) return i;
  }
  return itemEnd(lines,start);
}

export function stripLegacyTaskFormat(key,text) {
  if (!text || !['worldbookCatalog','workbenchSurvey','workbenchChecklist','workbenchDiscussion','workbenchSummary'].includes(key)) return text;
  const original=text.split(/\r?\n/u), lines=original.map(line=>line.trim()), result=[];
  let changed=false;
  for (let i=0;i<lines.length;) {
    const end=formatEnd(key,lines,i);
    if (end) { i=end; changed=true; continue; }
    const replacement=publishedRules[key]?.get(lines[i]);
    if (replacement===undefined) result.push(original[i]);
    else {
      changed=true;
      if (replacement) result.push(replacement);
    }
    i++;
  }
  return changed ? result.join(text.includes('\r\n') ? '\r\n' : '\n') : text;
}
