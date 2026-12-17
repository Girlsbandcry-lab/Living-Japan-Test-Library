// LJ-2.1-TIME-LOC: the four main-story formats share the scene fields and keep their own calendar.
const modernVoices = '{{random::村上春树::森见登美彦::伊坂幸太郎::太宰治::夏目漱石::川端康成::乙一::西尾维新::入间人间::坂元裕二::米泽穗信::奈须蘑菇::藤本树::久保带人::荒木飞吕彦::羽海野千花::浅野一二〇::水上悟志::市川春子::新海诚::庵野秀明::椎名林檎::n-buna（ヨルシカ）::秋田弘（amazarashi）::米津玄师::中岛美雪::林夕::张爱玲::王小波::卡尔维诺::博尔赫斯::加缪::尼采::维特根斯坦::罗兰·巴特::齐泽克}}';
const stageVoices = '{{random::守夜抄书人::巡城更夫::旧历星象官::行商账房::遗迹学者::酒馆说书人::多年后的回忆者::冷眼旁观的旅人::远航的领航员::记录交接的值班员}}';

const calendars = {
  modern: {
    name: '现代公历',
    time: 'YYYY-MM-DD ｜ 周X HH:MM -> 本轮结束时间',
    location: '都道府县·市区町村·街区或车站·具体场所 ｜ 场内位置',
    timeGuide: 'Time 用公历、星期和 24 小时制，起点承接上一轮。同日只在箭头右侧写结束时刻。跨过午夜，右侧补全新日期、星期和时刻。',
    placeGuide: 'Location 与 Next Location 都按实际行政层级从大到小写，保留都、道、府、县、市、区、町、村等完整字尾。用「·」连接已知地名，竖线右侧写房间或方位。格式如「甲县·乙市·丙区·车站 ｜ 南口」。',
    voices: modernVoices,
  },
  stage: {
    name: '架空自由历法',
    time: '故事纪年与时段 -> 本轮结束时间',
    location: '所属地域·城镇或聚落·具体场所 ｜ 场内位置',
    timeGuide: 'Time 沿用故事自己的纪年和计时，承接上一轮，跨日写出新日期。只知道时段就写时段，未交代的日期写未明。',
    placeGuide: 'Location 与 Next Location 沿用舞台自己的地名和层级。用「·」从大到小连接已知地名，只知道一处就只写一处。竖线右侧写场内位置。',
    voices: stageVoices,
  },
};

function buildTimeLoc(calendar, epigraph = false) {
  const format = calendars[calendar];
  const label = format.name + (epigraph ? ' · 章节题记' : ' · 极简');
  const count = epigraph ? '六' : '三';
  const content = [
    `每轮正文开头输出一个 <time_loc> 块，字段名保持原样。常规${count}行，转场或有具体活动时按需加行。`,
    '<time_loc>',
    ...(epigraph ? ['No：两位回次号', 'Title：本轮短标题', 'Epigraph：本轮一句题词'] : []),
    'Time：' + format.time,
    'Location：' + format.location,
    'Weather：气象主词，眼前的草木或季节生物',
    'Activity：本轮正在进行的具体活动（可选）',
    '</time_loc>',
    ...(epigraph ? [
      'No 从 00 或 01 起随回次递增。Title 写 4～14 字，Epigraph 写 15～40 字，两行都省去外引号。',
      `只为标题和题词借用【${format.voices}】的观察角度，写本轮人物或场景中的细节。题记省去观察者的名字、身份与作品名。其余栏位与正文沿用原有文风。`,
    ] : []),
    format.timeGuide,
    format.placeGuide,
    '本轮转场才在 Location 下增写 Next Location。前者写开场处，后者写最后到达处。',
    'Activity 只在当前片场有具体活动时用三至五个字简写，如逛祭典、朋友聚餐、泡温泉。日常闲聊时整行省略。',
    'Weather 写本轮结束时所在片场的实况。先写标准气象主词，如晴、多云、阴、小雨、雷雨、小雪、强风、台风、雨停。',
    '随后写一句当场能看到的草木或能听见、看见的季节生物，例如「小雨，石阶的苔藓湿亮」「晴，树上传来蝉鸣」。封闭室内看不到外景时只写已知气象主词，天气未知就写未明。',
    '背景已给出的当季气温与日照天色照实写。未给时不猜摄氏度数，也不凭钟点断定黄昏。',
  ].join('\n');
  return {title: '【活点地图】time_loc时间栏·' + label, content, label, calendar};
}

export const timeLocTemplates = {
  modern_minimal: buildTimeLoc('modern'),
  modern_epigraph: buildTimeLoc('modern', true),
  stage_minimal: buildTimeLoc('stage'),
  stage_epigraph: buildTimeLoc('stage', true),
};
export const {title: modernTimeTitle, content: modernTimeRule} = timeLocTemplates.modern_minimal;
export const {title: stageTimeTitle, content: stageTimeRule} = timeLocTemplates.stage_minimal;

export function normalizeTimeLocMode(value) {
  if (value === 'modern' || value === 'stage') return value + '_minimal';
  return typeof value === 'string' && (value === 'off' || Object.hasOwn(timeLocTemplates, value)) ? value : '';
}

export function isTimeRuleOwner(value) {
  return value === 'time' || value === 'time-loc-rule' || (typeof value === 'string' && Object.hasOwn(timeLocTemplates, value));
}

// Exact length and FNV-1a fingerprints of previously installed text, including punctuation and newlines.
const previousRules = [
  {title:'【Living Japan】time_loc时间栏·现代公历 · 极简', mode:'modern_minimal', injected:true, length:560, hash:'e449bf4451eb3314'},
  {title:'【Living Japan】time_loc时间栏·现代公历 · 章节题记', mode:'modern_epigraph', injected:true, length:962, hash:'13ace468697531e2'},
  {title:'【Living Japan】time_loc时间栏·架空自由历法 · 极简', mode:'stage_minimal', injected:true, length:500, hash:'d5c4fa027fb3b0e9'},
  {title:'【Living Japan】time_loc时间栏·架空自由历法 · 章节题记', mode:'stage_epigraph', injected:true, length:749, hash:'f25a2c1cf1db4412'},
  {title: '【Living Japan】time_loc时间栏A', mode: 'modern_minimal', injected: true, length: 485, hash: '2b6425d650eaa276'},
  {title: '【Living Japan】time_loc时间栏·当前舞台', mode: 'stage_minimal', injected: true, length: 268, hash: 'd1bc3f754b7d1f73'},
  {title: '【必开二选一】time_loc时间栏A', mode: 'modern_minimal', length: 1086, hash: 'eec45aeb908aab80'},
  {title: '【必开二选一】time_loc时间栏B_带社会名人题记版', mode: 'modern_epigraph', length: 1781, hash: '211e43c4f094d479'},
];
const templates = Object.entries(timeLocTemplates);
const managedTitles = new Set([
  ...templates.map(([, template]) => template.title), ...previousRules.map(rule => rule.title),
  '【Living Japan】time_loc时间栏', '【Living Japan】time_loc时间栏B', 'A. 【开一条】time_loc时间地点状态栏',
]);
const shippedTitles = new Set(previousRules.filter(rule => !rule.injected).map(rule => rule.title));
const entryTitle = entry => String(entry?.comment || entry?.title || '').trim();

export function isManagedTimeRule(entry) {
  if (!entry || typeof entry !== 'object') return false;
  const title = entryTitle(entry);
  return !/random池|别开/u.test(title) && (isTimeRuleOwner(entry.livingJapanOwned) || managedTitles.has(title));
}

export function isTimeLocRuleEntry(entry) {
  if (!entry || typeof entry !== 'object') return false;
  const comment = entryTitle(entry);
  if (/random池|别开/u.test(comment)) return false;
  if (isManagedTimeRule(entry)) return true;
  return /^time_loc$/i.test(comment)
    || (/(?:时间栏|时间地点栏|时间地点状态栏)(?:规则|规范|模板)?$/u.test(comment) && /<time_loc>/i.test(entry.content || ''));
}

export function originalTimeMode(entry) {
  if (typeof entry?.content !== 'string' || !isManagedTimeRule(entry)) return '';
  const title = entryTitle(entry);
  const owned = isTimeRuleOwner(entry.livingJapanOwned);
  for (const [mode, template] of templates) {
    if ((owned || title === template.title || title === '【Living Japan】time_loc时间栏·' + template.label) && entry.content === template.content) return mode;
  }
  const previous = previousRules.find(rule => rule.length === entry.content.length && (title === rule.title || (owned && rule.injected)));
  if (!previous) return '';
  let hash = 14695981039346656037n;
  for (let i = 0; i < entry.content.length; i++) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(entry.content.charCodeAt(i))) * 1099511628211n);
  }
  return hash.toString(16) === previous.hash ? previous.mode : '';
}

export function isInjectedTimeRule(entry) {
  return !shippedTitles.has(entryTitle(entry)) && Boolean(originalTimeMode(entry));
}

export function bookTimeLocState(book, bookName = '') {
  const rows = Object.values(book?.entries || {}).filter(isTimeLocRuleEntry);
  const managed = rows.filter(isManagedTimeRule);
  const active = managed.filter(row => row.disable !== true);
  const externalActive = rows.some(row => row.disable !== true && !isManagedTimeRule(row));
  const edited = active.some(row => !originalTimeMode(row));
  const mode = active.length ? (edited ? 'custom' : originalTimeMode(active[0]))
    : managed.length ? 'off' : externalActive ? 'custom' : rows.length ? 'off' : 'absent';
  return { bookName, exists: Boolean(book), mode, customActive: edited, externalActive };
}
