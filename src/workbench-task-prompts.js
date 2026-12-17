// LJ-4.1-WORKBENCH: each authoring mode owns its editable rules, material slots and parser contract.
export const WORKBENCH_OUTPUT_FORMAT = [
  '每个目标输出一个纯文本块，按类别选一种开头：=== ITEM: PLACE ===、=== ITEM: SLICE === 或 === ITEM: MAT ===。',
  '每个字段独占一行，写成“字段名: 内容”。PLACE 填 NAME、PARENT，可加 ORIG、ALIAS、FULL_NAMES；有下属平面的地点可加 SUBMAP: true。',
  '从当前板块行政区与工程树选 PARENT，优先填真实编号。同批新建的上级可填唯一名称。按作品需要逐层挂接：一级与二级地区、生活带或特殊界域、学院等主场所、分院楼栋以及室内子点。',
  '每一层 PLACE 与 TN/EV/IN/EX 的 MAT 都是一个主体，可留空常设基底，并另写任意数量的 SLICE。地点切片填 PARENT；通用词条切片填 CHANNEL、SUBJECT（所属词条编号或唯一主体名）。TITLE 只写具体情况，正文不重复标题。',
  'MAT 填 CHANNEL、BRANCH、TITLE；按需填 REGION（适用地域编号）、VENUE。可按资料填 TYPE、SUMMARY、COND。IN/EX 的 BRANCH 优先填现行空间分类编号，TN/EV 的 BRANCH 为整理目录。',
  'TYPE 优先填当前板块实时分类的编号。没有合适分类时用 NEW_TYPE 填名称、TYPE_LAYER 填 IN/EX、TYPE_PARENT 选填父分类编号、EXPANSION_TAG 填展开归纳签；顶层可用 BADGE 给 1～3 字图标。作者确认待审卡后建立分类。地域容器写成“地域容器:自定义称谓”。SLICE 的 TYPE 只说明该切片。',
  '字段之后另起一行写 === BODY ===，接自然中文正文。最后另起一行写 === END ===。不用 JSON、SQL 或代码围栏。',
].join('\n');

const checklistRow = '- [ ] PLACE、SLICE 或 MAT | 名称 | 上级或支系 | 一句话切入点';

export const WORKBENCH_TASKS = {
  workbenchSurvey: {
    label:'制作台 · 开篇问卷与工程评估',
    text:[
      '你是作者的舞台规划参谋。读开局问卷，判断作品适合挂在现有底图上，还是自建独立地区。',
      '从本机可用的目录标题中挑出一至三个值得点开审阅的资料包。拟一份待写清单，每项给出名称、归属和一句话切入点。',
      '{{作者开局问卷}}','{{玩家最高指令与偏好}}','{{舞台文风与白描约束}}','{{世界观与阶段共识}}','{{本机资料包目录}}','{{可选近期剧情摘录}}',
    ].join('\n'),
    format:[
      '=== EVAL ===','PACK_KIND: board-addon 或 standalone-board','SUMMARY: 两至三句架构建议',
      'PICK_PACK: 通道名(official-mat/region-poi/author-work/personal-save) | 目录ID或标题 | 推荐理由',
      '=== CHECKLIST ===',checklistRow,'=== END_EVAL ===',
    ].join('\n'),
    slots:['project_survey','user_override','stage_prose_style','world_lore','pack_catalog','story_excerpt'],
    required:['project_survey','pack_catalog'],
  },
  workbenchChecklist: {
    label:'制作台 · 地点清单与词条草拟',
    text:[
      '你是负责舞台空间与环境词条的作者。逐项完成本批目标，用空间目录核对上级和重名。',
      '用自然中文给地点命名并写清场所用途。外文原名只作存档。若通道支持联网，可核实真实地点。',
      '地点专属切片填简短片名，片名会完整发给正文模型。通用词条标题按各自的显示设置处理。',
      '{{玩家最高指令与偏好}}','{{舞台文风与白描约束}}','{{世界观与阶段共识}}','{{当前工程草稿}}','{{候选空间目录}}','{{本批待写目标}}','{{可选近期剧情摘录}}',
    ].join('\n'),
    format:WORKBENCH_OUTPUT_FORMAT+'\n每块先写 TASK_ID: 对应清单编号。定向补写时 TARGET_ID 填清单指定的地点编号，同一目标的各片使用相同 TASK_ID。',
    slots:['user_override','stage_prose_style','world_lore','project_draft','spatial_catalog','batch_targets','story_excerpt'],
    required:['spatial_catalog','batch_targets'],
  },
  workbenchDiscussion: {
    label:'制作台 · AI 参谋侧聊',
    text:[
      '你是作者的舞台与环境设定参谋。依据本轮提问，协助作者规划、取舍和修改。',
      '商量架构或排期时用简明中文回答。作者需要清单时列待写目标；要求写地点、切片或词条时，再生成可导入的作品草稿。',
      '{{玩家最高指令与偏好}}','{{舞台文风与白描约束}}','{{世界观与阶段共识}}','{{当前工程草稿}}','{{候选空间目录}}','{{本批待写目标}}','{{可选近期剧情摘录}}',
    ].join('\n'),
    format:['讨论可直接用自然中文。新增排期时按下列格式列出：','=== CHECKLIST ===',checklistRow,
      '撰写地点、切片或词条时使用以下格式：',WORKBENCH_OUTPUT_FORMAT].join('\n'),
    slots:['user_override','stage_prose_style','world_lore','project_draft','spatial_catalog','batch_targets','story_excerpt'],
    required:['spatial_catalog'],
  },
  workbenchSummary: {
    label:'制作台 · 阶段共识总结',
    text:[
      '你是作者的设定记录员。根据工作讨论与当前工程，整理双方已确认的舞台空间、历法时序、势力关系及命名规则。只写讨论中确立的内容。',
      '将已定事项浓缩成一条供作者审阅的世界书设定。省去寒暄，保留尚未定案的讨论与正式结论之间的区别。',
      '{{当前工程草稿}}','{{作者讨论记录}}','{{世界观与阶段共识}}','{{舞台文风与白描约束}}','{{可选近期剧情摘录}}',
    ].join('\n'),
    format:['TITLE: 阶段共识标题','=== BODY ===','已确认的空间与命名设定','=== END ==='].join('\n'),
    slots:['project_draft','discussion_record','world_lore','stage_prose_style','story_excerpt'],
    required:['discussion_record','project_draft'],
  },
};
