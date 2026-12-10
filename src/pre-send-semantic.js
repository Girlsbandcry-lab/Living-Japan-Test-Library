import { assistantStoryText, readStoryFloor } from './chat-story-floor.js';
import { castNarrative } from './cast-offstage-schedule.js';
import { computeAssistantFloorSignature, extractCastBlocks, formatFloorCastTagBlock } from './cast-tag-parser.js';
import { maskTimeLocChapters, structuredSceneFields } from './structured-scene-fields.js';
import { stripReasoningBlocks } from './sub-api-client.js';
import { buildTaskMessages, worldbookFramePart } from './sub-api-preset-frame.js';
import { taskSystemPrompt } from './task-system-prompts.js';
import { educationAndWorkAnchors } from './cast-character-reader.js';
import { storyEndpointMinutes, storyPeriodAt } from './cast-story-period.js';
import { parseCalendarNumberToken, storyDatesIn } from './story-time-nodes.js';

const movement = /转场|换个地方|镜头(?:转向|转到|切到|切换)|(?:前往|赶往|动身去|出发去|抵达|折返|搬到|来到了?|走进|走出|走到|驶向|进入|离开|移步|转到|赶到|来到|搬去)|(?:[回去到进]那[里儿家边个间]|回(?:家|学校|公司|店里|老地方)|去(?:找|见|往|趟)|(?:^|[，。！：、\s]|我们|一起|想|打算|决定|准备|先|再|带.{1,6})去(?!(?:年|掉|除|世|向|留|意)))/u;
const reference = /老地方|原来的地方|[这那](?:里|儿|边|家|间|所|座|条街)|(?:[她他]们?|对方)(?:的)?(?:家|住处|住所|公司|店|学校|办公室|打工|常去)|(?:上次|刚才|之前|平时|常去|附近|最近的|找一?家|随便一?家).{0,15}(?:店|铺|馆|厅|街|车站|公园|学校|住处|地方)|(?:那|这)个(?:地方|位置|地址)|哪里(?:能|有)|哪(?:家|个店)/u;
const timeWeather = /(?:[零〇一二两三四五六七八九十百半几\d]+\s*(?:天|日|周|星期|礼拜|个?月|年|小时|钟头|分钟|刻钟)(?:之?[前后]|过去|过去了)|\d{1,2}\s*[:：]\s*\d{2}|(?:到|在|到了|转眼|已经)[零一二两三四五六七八九十\d]+[点时]|明[天日早晚]|后天|昨[天日晚]|前天|[下上这]个?(?:周|星期|礼拜|月)|周末|月[初中底末]|年[初底末]|岁末|除夕|大晦日|元旦|正月|新年|春节|元宵|情人节|白色情人节|女儿节|清明|黄金周|端午|儿童节|七夕|盂兰盆|中秋|万圣节|平安夜|圣诞|跨年|夏至|冬至|春分|秋分|立春|立夏|立秋|立冬|梅雨|清晨|早晨|早上|上午|正午|中午|午后|下午|傍晚|黄昏|入夜|夜晚|晚上|深夜|午夜|凌晨|过了一会|次日|隔天|翌日|转天|昭和|平成|令和|大正|明治|放晴|雨停|雪停|停[雨雪]|转晴|转阴|变天|转凉|降温|升温|气温骤|起风|刮风|下(?:起了?|着)?[大小暴雷阵]?[雨雪]|飘[雨雪]|暴[雨雪]|雷雨|初雪|台风)/u;
const loreClue = /暗(?:号|语|指|示)|隐语|代号|谜(?:语|面|底)|密码|密语|条件触发|换班规则|按.{0,10}(?:约定|轮值|排班表)|约定的(?:地点|地方|称呼)|世界书|\bEJS\b/iu;
const personIntent = /(?:[找见]到?|探望|碰面|会合|会面|当班|上不上班|在哪|在不在|值班)|[他她](?:们)?(?:的|呢|打工|工作|常去|住处|店里)/u;
const laterDay = /第(?:[二三四五六七八九十百][零〇一二两三四五六七八九十百]*|一[百十][零〇一二两三四五六七八九十百]*|[2-9]|[1-9]\d+)(?:天|日)/u;

function changedPeriod(input,state) {
  if (laterDay.test(input) || /(?:明[天日早晚]|后天|昨[天日晚]|前天|次日|翌日|隔天|[下上]个?(?:周|星期|礼拜|月)|[零一二两三四五六七八九十百几\d]+(?:天|日|周|星期|个?月|年)(?:之?[后前]))/u.test(input)) return true;
  const date = storyDatesIn(input).at(-1), beforeDate = storyDatesIn(state.dateLabel || state.timeWeatherSummary).at(-1);
  if (date && (!beforeDate || date.slice(1).join('-') !== beforeDate.slice(1).join('-'))) return true;
  const before = storyEndpointMinutes(state.clockLabel || state.timeWeatherSummary);
  const delta = /([零一二两三四五六七八九十百半\d]+)\s*(小时|钟头|分钟)(?:之?后)/u.exec(input);
  if (delta && before == null) return true;
  const count = delta && (delta[1] === '半' ? 0.5 : parseCalendarNumberToken(delta[1].replace(/两/gu,'二')));
  const next = delta && Number.isFinite(count) ? before + count * (delta[2] === '分钟' ? 1 : 60) : storyEndpointMinutes(input);
  const overnight = /(?:^|\D)(?:2[4-9]):[0-5]\d/u.test(input);
  return next != null && (overnight || next >= 1440 || storyPeriodAt(next) !== storyPeriodAt(before));
}

export function semanticScope(mode, originalInput, progressionInput, state) {
  const input = maskTimeLocChapters([originalInput,progressionInput].filter(Boolean).join('\n').replace(/<!--[\s\S]*?(?:-->|$)/gu,''));
  if (mode !== 'global') return {deep:false,target:false,changed:false,input};
  const target = personIntent.test(input);
  const changed = target && changedPeriod(input,state);
  if (changed || loreClue.test(input)) return {target,changed,deep:true,input};
  const quotedPlace = /(?:去|前往|赶往|到|回|藏在|名叫|称为|所谓的|约好的|她说的|他说的)\s*[「『“《]([^」』”》\n]+)[」』”》]/gu;
  const clues = [...input.matchAll(quotedPlace)];
  if (!clues.length) return {target,changed,deep:false,input};
  const names = [state.mainPlace?.name,...(state.recentPlaces || []).map(p=>p.entity?.name)];
  for (const p of state.anchoredCharacters || []) {
    const {school,work} = educationAndWorkAnchors(p);
    for (const slot of [p.home,school,work,...(p.hangouts || [])]) if (slot) names.push(slot.path,slot.storyName);
  }
  const deep = clues.some(([,clue])=>!names.some(name=>name?.includes(clue)));
  return {target,changed,deep,input};
}

export function verifiedTarget(parsed,scope,state,{progressionInput,activatedLore,databaseSummary}) {
  if (!scope.target || !parsed?.name || (!parsed.location && !parsed.status)) return null;
  const known = [...(state.anchoredCharacters || []),...(state.characters || [])];
  const named = known.filter(p=>[p.name,...(p.aliases || [])].some(name=>name && scope.input.includes(name)));
  const match = (named.length ? named : known).find(p=>p.name === parsed.name || p.aliases?.includes(parsed.name));
  if (!match && (!scope.input.includes(parsed.name) || named.length)) return null;
  const name = match?.name || parsed.name;
  if (scope.changed) {
    const evidence = parsed.evidence.trim().replace(/^[「“"]|[」”"]$/gu,'');
    const sources = [progressionInput,databaseSummary,...activatedLore.map(entry=>entry?.content)];
    if (/正在|已经|当班|值班|轮休|不上班|排班/u.test(evidence) && !/是否|吗|么|会不会|是不是|在不在/u.test(evidence)) sources.push(scope.input);
    if (evidence.length < 3 || !sources.some(text=>text?.includes(evidence))) {
      return {name,location:'',status:'当前去向与是否在场待确认'};
    }
  }
  return {name,location:parsed.location,status:parsed.status};
}

export function semanticCue(input, {explicitPlace = false,checkPeople = false} = {}) {
  const text = maskTimeLocChapters(String(input ?? '').replace(/<!--[\s\S]*?(?:-->|$)/gu,''));
  const fields = structuredSceneFields(text);
  if (timeWeather.test(text) || laterDay.test(text) || loreClue.test(text) || fields.some(f=>f.kind === 'time' || f.kind === 'weather')) return true;
  if (checkPeople && /(?:(?:去|过去|再去|要|想|顺便|过来|来|前往|当面)[找见](?!一家|家|个|一处|些|一下店)|(?:寻找|探望|探班|会合|碰面|会面|当班|值班|在不在|上不上班)|[他她](?:们)?(?:呢|在哪|去了哪|的店|打工)|(?:[找见]到?|联系|等)[他她])/.test(text)) return true;
  return !explicitPlace && (fields.some(f=>f.kind === 'destination' || f.kind === 'location') ||
    movement.test(text) || reference.test(text) ||
    /(?:[找见]到?|联系|等)(?:他|她)(?:们)?(?:[去吧了。！？，\s]|$)|[他她](?:们)?(?:呢|在(?:哪|哪里)|去了哪)|(?:去|往|走向|到)(?:[\p{Script=Han}A-Za-z]{1,12}(?:站|街|店|园|馆|校|院|室|寺|区|市))|[换转]到.{1,10}(?:场景|镜头)/u.test(text));
}

function floorTags(text, index, row, tracker, chatId) {
  const clean = maskTimeLocChapters(stripReasoningBlocks(text).replace(/<!--[\s\S]*?(?:-->|$)|<ljworld_cast_rule\b[^>]*>[\s\S]*?<\/ljworld_cast_rule>/giu,''));
  const wrapped = [...clean.matchAll(/<time_loc\b[^>]*>([\s\S]*?)<\/time_loc>/giu)];
  const tags = wrapped.filter(m=>m[1].trim()).map(m=>m[0]);
  const outside = clean.replace(/<(time_loc|ljworld_cast)\b[^>]*>[\s\S]*?<\/\1>/giu,'');
  for (const f of structuredSceneFields(outside)) tags.push(outside.slice(f.start, f.end));
  const cast = extractCastBlocks(clean);
  if (cast.length) tags.push(...cast.map(body=>'<ljworld_cast>\n'+body+'\n</ljworld_cast>'));
  else if (row.is_user !== true && row.role !== 'user') {
    const snapshot = tracker?.getSubApiFloorSnapshot?.(index, {chatId, floorSig:computeAssistantFloorSignature(row)});
    const tag = formatFloorCastTagBlock(snapshot?.rows, {includeInternalNote:false});
    if (tag) tags.push(tag);
  }
  return tags.join('\n');
}

function publicCastFacts(state) {
  const facts = [];
  for (const person of state.anchoredCharacters || []) {
    const {school,work} = educationAndWorkAnchors(person);
    const places = [['住处',person.home],['学校',school],['工作',work],...(person.hangouts || []).map(p=>['常去',p])];
    const slots = places.filter(([,p])=>p?.path).map(([kind,p])=>kind+'：'+p.path+(p.storyName?'（'+p.storyName+'）':''));
    if (slots.length) facts.push([person.name,...(person.aliases || [])].join(' / ')+'｜'+slots.join('；'));
  }
  for (const person of state.characters || []) {
    const place = person.placeEntity?.name || person.placeEntity?.label || person.rawPath;
    if (place && !person.isUnknown) facts.push(person.name+'｜上次位置：'+place+(person.status?'｜上次状态：'+person.status:''));
  }
  return facts.join('\n');
}

function limited(value, min, max, fallback) {
  return Number.isInteger(value) ? Math.min(max, Math.max(min,value)) : fallback;
}

// LJ-PRESEND-SEMANTIC: the independent task receives only the selected floor windows and this turn's rendered lore.
export function semanticFloorContext({settings,mode,chat,userIdx,tracker,chatId,freeCalendar}) {
  const recent = limited(settings.preSendRecentFloors,0,5,2);
  const tagDepth = mode === 'global' ? limited(settings.preSendTagFloors,5,8,6) : 0;
  const texts = [], tags = [];
  let stageTime = '';
  for (let i=userIdx-1; i>=0 && (texts.length<recent || tags.length<tagDepth); i--) {
    const row = chat[i];
    const floor = readStoryFloor(row);
    if (!floor) continue;
    const {role,text} = floor;
    if (freeCalendar && !stageTime && role === 'assistant') {
      const clean = maskTimeLocChapters(stripReasoningBlocks(text));
      stageTime = structuredSceneFields(clean).findLast(field => field.kind === 'time')?.value || '';
    }
    const label = '第'+(i+1)+'楼 · '+(role === 'user' ? '玩家' : '正文');
    if (texts.length < recent) {
      const display = row.extra?.display_text;
      const narrative = castNarrative(stripReasoningBlocks(display == null ? text : role === 'assistant' ? assistantStoryText(display) : display));
      if (narrative) texts.unshift('['+label+'] '+narrative);
    }
    if (tags.length < tagDepth) {
      const facts = floorTags(text,i,row,tracker,chatId);
      if (facts) tags.unshift('['+label+']\n'+facts);
    }
  }
  return {texts,tags,stageTime};
}

export function buildPreSendMessages({settings,mode,freeCalendar,originalInput,progressionInput,activatedLore,databaseSummary,
  castState,candidates,floors,scope}) {
  const materials = [];
  function add(title,value) {if (value) materials.push('【'+title+'】\n'+value);}
  if (freeCalendar) add('作品历法','沿用故事自己的纪年、日期和时段，保留专名。根据已给出的换算规则推进时间；没有依据时保留原有精度。');
  add('当前已确认故事时空',[(freeCalendar && floors.stageTime) || castState.timeWeatherSummary || castState.clockLabel,
    castState.fullStageLabel || castState.mainLocationLabel || castState.mainPlace?.name].filter(Boolean).join('\n'));
  add('近期可见原文',floors.texts.join('\n\n'));
  if (mode === 'global') {
    add('历史时地与角色标签',floors.tags.join('\n\n'));
    add('确认的角色据点与上次位置',publicCastFacts(castState));
  }
  if (scope.deep) {
    add('本轮已激活数据库总结',databaseSummary);
    const seen = new Set();
    for (const entry of activatedLore || []) {
      if (!entry?.world || entry.uid == null || !entry.content?.trim()) continue;
      const key = JSON.stringify([entry.world,entry.uid]);
      if (seen.has(key)) continue;
      seen.add(key);
      materials.push(worldbookFramePart({...entry,bookName:entry.world},'本轮已激活世界书'));
    }
  }
  add('本地缩圈候选地点单',candidates.map(c=>[c.code,c.label,c.metaTag,c.standardPath].filter(Boolean).join(' | ')).join('\n'));
  add('本轮数据库剧情推进',progressionInput);
  return buildTaskMessages({settings, instructions:taskSystemPrompt(settings,mode === 'global' ? 'timePlaceGlobal' : 'timePlaceLight'),materials,
    command:'结合本轮玩家输入和剧情推进，按约定格式返回时地、天气与适用的候选编号。'+
      (scope.target ? (scope.changed ? '已跨时段；上次去向只作旧记录，请用当前有效的排班、总结或新动向核定目标人物，有缺仍填未知。' :
        '单独核对这次找的目标人物，优先采用最近的可信角色轨迹。') : '本轮没有需要核定的目标人物，目标人物状态填无。')+
      '\n\n【本轮玩家原始输入】\n'+originalInput});
}
