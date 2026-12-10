import { assistantStoryText, readStoryFloor } from './chat-story-floor.js';
import { castNarrative } from './cast-offstage-schedule.js';
import { maskTimeLocChapters, structuredSceneFields } from './structured-scene-fields.js';
import { stripReasoningBlocks } from './sub-api-client.js';
import { buildTaskMessages } from './sub-api-preset-frame.js';
import { taskSystemPrompt } from './task-system-prompts.js';
import { educationAndWorkAnchors } from './cast-character-reader.js';

const movement = /转场|换个地方|镜头(?:转向|转到|切到|切换)|(?:前往|赶往|动身去|出发去|抵达|折返|搬到|来到了?|走进|走出|走到|驶向|进入|离开|移步|转到|赶到|来到|搬去)|(?:[回去到进]那[里儿家边个间]|回(?:家|学校|公司|店里|老地方)|去(?:找|见|往|趟)|(?:^|[，。！：、\s]|我们|一起|想|打算|决定|准备|先|再|带.{1,6})去(?!(?:年|掉|除|世|向|留|意)))/u;
const reference = /老地方|原来的地方|[这那](?:里|儿|边|家|间|所|座|条街)|(?:[她他]们?|对方)(?:的)?(?:家|住处|住所|公司|店|学校|办公室|打工|常去)|(?:上次|刚才|之前|平时|常去|附近|最近的|找一?家|随便一?家).{0,15}(?:店|铺|馆|厅|街|车站|公园|学校|住处|地方)|(?:那|这)个(?:地方|位置|地址)|哪里(?:能|有)|哪(?:家|个店)/u;
const timeWeather = /(?:[零〇一二两三四五六七八九十百半几\d]+\s*(?:天|日|周|星期|礼拜|个?月|年|小时|钟头|分钟|刻钟)(?:之?[前后]|过去|过去了)|\d{1,2}\s*[:：]\s*\d{2}|(?:到|在|到了|转眼|已经)[零一二两三四五六七八九十\d]+[点时]|明[天日早晚]|后天|昨[天日晚]|前天|[下上这]个?(?:周|星期|礼拜|月)|周末|月[初中底末]|年[初底末]|岁末|除夕|大晦日|元旦|正月|新年|春节|元宵|情人节|白色情人节|女儿节|清明|黄金周|端午|儿童节|七夕|盂兰盆|中秋|万圣节|平安夜|圣诞|跨年|夏至|冬至|春分|秋分|立春|立夏|立秋|立冬|梅雨|清晨|早晨|早上|上午|正午|中午|午后|下午|傍晚|黄昏|入夜|夜晚|晚上|深夜|午夜|凌晨|过了一会|次日|隔天|翌日|转天|昭和|平成|令和|大正|明治|放晴|雨停|雪停|停[雨雪]|转晴|转阴|变天|转凉|降温|升温|气温骤|起风|刮风|下(?:起了?|着)?[大小暴雷阵]?[雨雪]|飘[雨雪]|暴[雨雪]|雷雨|初雪|台风)/u;
const loreClue = /暗(?:号|语|指|示)|隐语|代号|谜(?:语|面|底)|密码|密语|条件触发|换班规则|按.{0,10}(?:约定|轮值|排班表)|约定的(?:地点|地方|称呼)|世界书|\bEJS\b/iu;
const personIntent = /找|(?:去|想|要)见|探望|探班|会合|碰面|会面|当班|值班|打工|常去|平时.{0,15}(?:店|学校|公司|住处)|[他她](?:们)?(?:家|的(?:家|店|学校|公司|住处)|在哪)/u;
const laterDay = /第(?:[二三四五六七八九十百][零〇一二两三四五六七八九十百]*|一[百十][零〇一二两三四五六七八九十百]*|[2-9]|[1-9]\d+)(?:天|日)/u;

// LJ-3.1-ANCHORS: named or contextually referenced people contribute only their usual places.
export function semanticAnchorPeople(input, state, recent = []) {
  const text = maskTimeLocChapters(String(input || '').replace(/<!--[\s\S]*?(?:-->|$)/gu, ''));
  if (!personIntent.test(text)) return [];
  const roster = state?.anchoredCharacters || [];
  const mentioned = source => roster.filter(person =>
    [person.name, ...(person.aliases || [])].some(name => name && source.includes(name)));
  const explicit = mentioned(text);
  if (explicit.length || !/[她他]|对方/u.test(text)) return explicit;
  if (roster.length === 1) return roster;
  for (let i = recent.length - 1; i >= 0; i--) {
    const people = mentioned(recent[i]);
    if (people.length) return people;
  }
  return [];
}

export function semanticCue(input, {explicitPlace = false} = {}) {
  const text = maskTimeLocChapters(String(input ?? '').replace(/<!--[\s\S]*?(?:-->|$)/gu,''));
  const fields = structuredSceneFields(text);
  if (timeWeather.test(text) || laterDay.test(text) || loreClue.test(text) || fields.some(f=>f.kind === 'time' || f.kind === 'weather')) return true;
  return !explicitPlace && (fields.some(f=>f.kind === 'destination' || f.kind === 'location') ||
    movement.test(text) || reference.test(text) || /探望|探班|(?:去|学校|店里|门口|公司).{0,8}找|在哪(?:里|儿)?(?:工作|打工|上学)/u.test(text) ||
    /(?:[找见]到?|联系|等)(?:他|她)(?:们)?(?:[去吧了。！？，\s]|$)|[他她](?:们)?(?:呢|在(?:哪|哪里)|去了哪)|(?:去|往|走向|到)(?:[\p{Script=Han}A-Za-z]{1,12}(?:站|街|店|园|馆|校|院|室|寺|区|市))|[换转]到.{1,10}(?:场景|镜头)/u.test(text));
}

function limited(value, min, max, fallback) {
  return Number.isInteger(value) ? Math.min(max, Math.max(min,value)) : fallback;
}

function sceneCards(floor) {
  if (floor?.role !== 'assistant' || !/<time_loc\b/iu.test(floor.text)) return [];
  const text = assistantStoryText(floor.text)
    .replace(/<!--[\s\S]*?(?:-->|$)|<ljworld_cast(?:_rule)?\b[^>]*>[\s\S]*?(?:<\/ljworld_cast(?:_rule)?\s*>|$)/giu, '')
    .replace(/<br\b[^>]*>/giu,'\n').replace(/&(?:nbsp|#0*160|#x0*a0);/giu,' ');
  return [...maskTimeLocChapters(text).matchAll(/<time_loc(?:\s+[^>]*)?>([\s\S]*?)<\/time_loc\s*>/giu)]
    .map(match => match[1].trim()).filter(body => body.split(/[\r\n]+/u).some(line => {
      const fields = structuredSceneFields(line);
      return fields.length ? fields.some(field => field.value) : Boolean(line.trim());
    }));
}

// LJ-3.1-FIRST-SCENE: a greeting alone cannot establish the first played turn.
export function hasEstablishedTimeLoc(chat, userIdx) {
  let receivedPlayerReply = false;
  for (let i = 0; i < userIdx; i++) {
    const floor = readStoryFloor(chat[i]);
    if (floor?.role === 'user' && floor.text.trim()) receivedPlayerReply = true;
    else if (receivedPlayerReply && sceneCards(floor).length) return true;
  }
  return false;
}

export function semanticFloorContext({settings,chat,userIdx,freeCalendar}) {
  const recent = limited(settings.preSendRecentFloors,0,5,2);
  const texts = [];
  let stageTime = '';
  for (let i=userIdx-1; i>=0 && (texts.length<recent || (freeCalendar && !stageTime)); i--) {
    const row = chat[i];
    const floor = readStoryFloor(row);
    if (!floor) continue;
    const {role,text} = floor;
    if (i === 0 || (freeCalendar && !stageTime)) {
      const cards = sceneCards(floor);
      if (i === 0 && !cards.length) continue;
      if (freeCalendar && !stageTime) {
        stageTime = structuredSceneFields(cards.join('\n')).findLast(field => field.kind === 'time' && field.value)?.value || '';
      }
    }
    const label = '第'+(i+1)+'楼 · '+(role === 'user' ? '玩家' : '正文');
    if (texts.length < recent) {
      const display = row.extra?.display_text ?? text;
      const narrative = castNarrative(stripReasoningBlocks(role === 'assistant' ? assistantStoryText(display) : display));
      if (narrative) texts.unshift('['+label+'] '+narrative);
    }
  }
  return {texts,stageTime};
}

export function buildPreSendMessages({settings,freeCalendar,originalInput,progressionInput,castState,candidates,floors,anchorPeople = []}) {
  const materials = [];
  function add(title,value) {if (value) materials.push('【'+title+'】\n'+value);}
  if (freeCalendar) add('作品历法','沿用故事自己的纪年、日期和时段，保留专名。根据已给出的换算规则推进时间；没有依据时保留原有精度。');
  add('当前已确认故事时空',[(freeCalendar && floors.stageTime) || castState.timeWeatherSummary || castState.clockLabel,
    castState.fullStageLabel || castState.mainLocationLabel || castState.mainPlace?.name].filter(Boolean).join('\n'));
  add('近期可见原文',floors.texts.join('\n\n'));
  if (anchorPeople.length) {
    const codes = new Map(candidates.map(place => [place.standardPath, place.code]));
    const facts = anchorPeople.map(person => {
      const {school,work} = educationAndWorkAnchors(person);
      const slots = [['住处',person.home],['学校',school],['工作',work],...(person.hangouts || []).map(h => ['常去',h])];
      const places = slots.filter(([,slot]) => slot?.path).map(([kind,slot]) => kind+' '+(codes.get(slot.path) || slot.path));
      return places.length ? [person.name,...places].join('｜') : '';
    }).filter(Boolean);
    add('相关角色常驻据点',facts.join('\n'));
  }
  add('本地缩圈候选地点单',candidates.map(c=>[c.code,c.label,c.metaTag,c.standardPath].filter(Boolean).join(' | ')).join('\n'));
  add('本轮数据库剧情推进',progressionInput);
  return buildTaskMessages({settings, instructions:taskSystemPrompt(settings,'timePlaceLight'),materials,
    command:'结合本轮玩家输入和剧情推进，按约定格式返回时地、天气与适用的候选编号。'+
      '\n\n【本轮玩家原始输入】\n'+originalInput});
}
