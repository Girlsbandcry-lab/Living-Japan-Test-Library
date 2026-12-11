import { readStoryFloor, semanticFloorText } from './chat-story-floor.js';
import { castNarrative } from './cast-offstage-schedule.js';
import { maskTimeLocChapters, structuredSceneFields } from './structured-scene-fields.js';
import { peerSceneChoices, peerSceneMenu } from './peer-scene-choice.js';
import { buildTaskMessages } from './sub-api-preset-frame.js';
import { readCurrentUserInput, semanticExcludedTags } from './current-user-input.js';
export { semanticAnchorPeople } from './pre-send-cast-facts.js';

export function storyProgressBeyondInput(sent, original) {
  if (sent === original) return '';
  if (original && sent.startsWith(original)) {
    const extra = sent.slice(original.length);
    if (/^\r?\n/u.test(extra)) return extra.replace(/^(?:\r?\n)+/u, '');
  } else if (original && sent.endsWith(original)) {
    const extra = sent.slice(0, -original.length);
    if (/\r?\n$/u.test(extra)) return extra.replace(/(?:\r?\n)+$/u, '');
  }
  return sent;
}

export function semanticPlayerInput(floorText, snapshot, rawProgress, settings) {
  const excluded = semanticExcludedTags(settings);
  const select = text => readCurrentUserInput(text, settings.currentUserBoundary, excluded);
  const original = select(snapshot);
  const floor = snapshot === floorText ? original : select(floorText);
  let playerText = original.text;
  let progress = '';
  // The host may wrap the draft and add memory before or after it. Select the full floor before splitting its additions.
  if (floor.path === 'current_user_tag' && original.path !== 'current_user_tag' && !floor.text.includes(playerText)) {
    playerText = floor.text;
  } else if (rawProgress) {
    const fromFloor = rawProgress === storyProgressBeyondInput(floorText, snapshot);
    progress = fromFloor ? storyProgressBeyondInput(floor.text, playerText) : select(rawProgress).text;
  }
  return {playerText:maskTimeLocChapters(playerText), progress:maskTimeLocChapters(progress),
    visibleFloor:floor.visible, visibleSnapshot:original.visible, excluded};
}

const movement = /转场|换个地方|镜头(?:转向|转到|切到|切换)|(?:前往|赶往|动身去|出发去|抵达|折返|搬到|来到了?|走进|走出|走到|驶向|进入|离开|移步|转到|赶到|来到|搬去)|(?:[回去到进]那[里儿家边个间]|回(?:家|学校|公司|店里|老地方)|去(?:找|见|往|趟)|(?:^|[，。！：、\s]|我们|一起|想|打算|决定|准备|先|再|带.{1,6})去(?!(?:年|掉|除|世|向|留|意)))/u;
const reference = /老地方|原来的地方|[这那](?:里|儿|边|家|间|所|座|条街)|(?:[她他]们?|对方)(?:的)?(?:家|住处|住所|公司|店|学校|办公室|打工|常去)|(?:上次|刚才|之前|平时|常去|附近|最近的|找一?家|随便一?家).{0,15}(?:店|铺|馆|厅|街|车站|公园|学校|住处|地方)|(?:那|这)个(?:地方|位置|地址)|哪里(?:能|有)|哪(?:家|个店)/u;
const timeWeather = /(?:[零〇一二两三四五六七八九十百半几\d]+\s*(?:天|日|周|星期|礼拜|个?月|年|小时|钟头|分钟|刻钟)(?:之?[前后]|过去|过去了)|\d{1,2}\s*[:：]\s*\d{2}|(?:到|在|到了|转眼|已经)[零一二两三四五六七八九十\d]+[点时]|明[天日早晚]|后天|昨[天日晚]|前天|[下上这]个?(?:周|星期|礼拜|月)|周末|月[初中底末]|年[初底末]|岁末|除夕|大晦日|元旦|正月|新年|春节|元宵|情人节|白色情人节|女儿节|清明|黄金周|端午|儿童节|七夕|盂兰盆|中秋|万圣节|平安夜|圣诞|跨年|夏至|冬至|春分|秋分|立春|立夏|立秋|立冬|梅雨|清晨|早晨|早上|上午|正午|中午|午后|下午|傍晚|黄昏|入夜|夜晚|晚上|深夜|午夜|凌晨|过了一会|次日|隔天|翌日|转天|昭和|平成|令和|大正|明治|放晴|雨停|雪停|停[雨雪]|转晴|转阴|变天|转凉|降温|升温|气温骤|起风|刮风|下(?:起了?|着)?[大小暴雷阵]?[雨雪]|飘[雨雪]|暴[雨雪]|雷雨|初雪|台风)/u;
const loreClue = /暗(?:号|语|指|示)|隐语|代号|谜(?:语|面|底)|密码|密语|条件触发|换班规则|按.{0,10}(?:约定|轮值|排班表)|约定的(?:地点|地方|称呼)|世界书|\bEJS\b/iu;
const laterDay = /第(?:[二三四五六七八九十百][零〇一二两三四五六七八九十百]*|一[百十][零〇一二两三四五六七八九十百]*|[2-9]|[1-9]\d+)(?:天|日)/u;

export function semanticDestinationText(text) {
  const fields = structuredSceneFields(text);
  const named = fields.findLast(field => ['destination','location'].includes(field.kind) && field.value);
  if (named) return named.value;
  const clauses = text.match(/[^，,。！？!?；;\n]+[？?]?/gu) || [];
  for (const clause of clauses.reverse()) {
    if (/如果|假[如设]|要是|计划|打算|想去|明天要|下次|回忆|想起|记得|曾经|去年|上次|还没|没有|尚未|并未|不去|会不会|要不要|[？?]/u.test(clause)) continue;
    const arrival = /前往|赶往|动身去|出发去|抵达|折返到|回到|返回|穿回|穿过|穿越到|传送到|搬到|来到了?|走进|走到|进入|移步到?|转到|赶到|搬去|镜头(?:转向|切到)|(?:^|我们|一起|现在|立刻)去/u.exec(clause);
    const at = arrival || /^(?:我(?:们)?|她(?:们)?|他(?:们)?|角色)?(?:现在|已经|仍然|此刻)?(?:身在|身处|站在|坐在|位于|在)/u.exec(clause);
    if (at) {
      const place = clause.slice(at.index+at[0].length).split(/谈起|聊起|讨论|提到|说起/u)[0].trim();
      if (place) return place;
    }
  }
  return '';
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

export function sceneCards(floor,settings) {
  if (floor?.role !== 'assistant' || !/<time_loc\b/iu.test(floor.text)) return [];
  const text = semanticFloorText(floor.text,settings)
    .replace(/<!--[\s\S]*?(?:-->|$)/gu, '')
    .replace(/<br\b[^>]*>/giu,'\n').replace(/&(?:nbsp|#0*160|#x0*a0);/giu,' ');
  return [...maskTimeLocChapters(text).matchAll(/<time_loc(?:\s+[^>]*)?>([\s\S]*?)<\/time_loc\s*>/giu)]
    .map(match => match[1].trim()).filter(body => body.split(/[\r\n]+/u).some(line => {
      const fields = structuredSceneFields(line);
      return fields.length ? fields.some(field => field.value) : Boolean(line.trim());
    }));
}

// LJ-3.4-MANAGED-SCENE: retain host floor indices, but only confirmed AI cards reach the background reader.
export function managedSceneChat(chat,userIdx,settings,requestType) {
  const rows = new Array(chat.length).fill(null);
  let remaining = Math.max(1, Math.min(20, settings.historyDepth ?? 20));
  const end = requestType === 'continue' ? chat.length-1 : userIdx-1;
  for (let i=end; i>=0 && remaining>0; i--) {
    if (i === userIdx) continue;
    const cards = sceneCards(readStoryFloor(chat[i]),settings);
    if (cards.length) {
      const retained = settings.historyDepth === 0 ? cards.slice(-1) : cards;
      rows[i] = {role:'assistant',ljManagedSceneCard:true,mes:retained.map(value=>'<time_loc>\n'+value+'\n</time_loc>').join('\n')};
      remaining--;
    }
  }
  return rows;
}

export function continuedSceneHasPlace(chat,settings) {
  for (let i=chat.length-1; i>=0; --i) {
    const floor = readStoryFloor(chat[i]);
    if (floor?.role === 'user') break;
    if (sceneCards(floor,settings).some(card => structuredSceneFields(card).some(field =>
      (field.kind === 'location' || field.kind === 'destination') &&
      field.value && !/^(?:无|無|不变|未变|同上|未知|待定|none|null|n\/a|[-—])$/iu.test(field.value)))) return true;
  }
  return false;
}

// LJ-3.1-FIRST-SCENE: a greeting alone cannot establish the first played turn.
export function hasEstablishedTimeLoc(chat, userIdx, settings) {
  let receivedPlayerReply = false;
  for (let i = 0; i < userIdx; i++) {
    const floor = readStoryFloor(chat[i]);
    if (floor?.role === 'user' && semanticFloorText(floor.text,settings).trim()) receivedPlayerReply = true;
    else if (receivedPlayerReply && sceneCards(floor,settings).length) return true;
  }
  return false;
}

export function semanticFloorContext({settings,chat,userIdx,freeCalendar,realmEntries}) {
  const recent = limited(settings.preSendRecentFloors,0,5,2);
  const texts = [], cards = [];
  let stageTime = '', lastLocation = '';
  const localFloors=realmEntries && new Set(realmEntries.filter(row=>!row.realmDateAnchor && !row.realmClockAnchor).map(row=>row.messageIndex));
  const oldestCard=localFloors ? Math.min(userIdx,...localFloors) : 0;
  for (let i=userIdx-1; i>=0 && (texts.length<recent || i>=oldestCard && (cards.length<3 || freeCalendar && !stageTime)); i--) {
    const row = chat[i];
    const floor = readStoryFloor(row);
    if (!floor) continue;
    const {role,text} = floor;
    const scene = (!localFloors || localFloors.has(i)) && sceneCards(floor,settings).at(-1);
    if (i === 0 && !scene) continue;
    if (scene) {
      const fields = structuredSceneFields(scene);
      if (!lastLocation) lastLocation = fields.findLast(field => field.kind === 'location' && field.value)?.value || '';
      if (freeCalendar && !stageTime) stageTime = fields.findLast(field => field.kind === 'time' && field.value)?.value || '';
      if (cards.length < 3) cards.unshift(scene.split(/\r?\n/u).map(line=>line.trim()).filter(Boolean).join('\n'));
    }
    const label = '第'+(i+1)+'楼 · '+(role === 'user' ? '玩家' : '正文');
    if (texts.length < recent) {
      const display = row.extra?.display_text ?? text;
      const narrative = castNarrative(semanticFloorText(display,settings));
      if (narrative) texts.unshift('['+label+'] '+narrative);
    }
  }
  return {texts,cards,stageTime,lastLocation};
}

export function semanticCalendarRule(realm,freeCalendar) {
  const spec=realm?.calendarSpec;
  const legacyRule='沿用故事自己的纪年、日期和时段，保留专名。根据已给出的换算规则推进时间；没有依据时保留原有精度。';
  const daylight={normal:'',reversed_season:'季节反转',sunless:'无日照',endless_day:'极昼'};
  const localRules=[daylight[realm?.daylightProfile],realm?.timeStasis && '当地时间静止'];
  if (!spec) return [freeCalendar && legacyRule,...localRules].filter(Boolean).join('；');
  const clock={twelve_shichen:'十二时辰（子时23时起，每时辰2小时）',eight_natural:'自然八时段（凌晨、晨、朝、昼、晡、昏、夜、深夜）','24h':'24小时'};
  const week={seven_day:'七日一周',ten_day_xun:'每月均分上中下旬',custom_cycle:(spec.weekNames || []).join('、'),none:'无星期'};
  const months=(spec.months || []).map(m=>m.name+'('+m.days+'天)').join('→');
  return [months ? '月序 '+months : spec.cycleMode==='seasonal' ? '只记季节，不设年与月日' : spec.cycleMode==='gregorian' ? '公历' : legacyRule,clock[spec.clockMode || '24h'],week[spec.weekMode],...localRules,
    spec.customPeriods?.length && '时段 '+spec.customPeriods.map(p=>p.name+(p.startTime?'('+p.startTime+'–'+p.endTime+')':'')).join('、'),
    spec.timekeepingNote, spec.customWeathers?.length && '天象 '+spec.customWeathers.map(w=>w.name).join('、'),
    '保留原有时间精度'].filter(Boolean).join('；').replace(/[\r\n]+/gu,' ');
}

export function buildPreSendMessages({settings,freeCalendar,realm,originalInput,progressionInput,castState,floors,world = {},castNotes,sceneChoices = peerSceneChoices(settings)}) {
  const recent = (floors.cards || []).map(card=>'<time_loc>\n'+card+'\n</time_loc>').join('\n');
  const currentTime = realm ? [floors.realmDate && !floors.stageTime?.includes(floors.realmDate) ? floors.realmDate : '',floors.stageTime].filter(Boolean).join(' ')
    : (freeCalendar && floors.stageTime) || castState.timeWeatherSummary || castState.clockLabel;
  const current = [currentTime,realm ? floors.lastLocation :
    castState.fullStageLabel || castState.mainLocationLabel || castState.mainPlace?.name].filter(Boolean).join('\n');
  const slots = {
    world_setting:world.setting, season_weather:world.seasonWeather, event_list:world.eventList, world_loc_info:world.space,
    cast_anchors:castNotes, story_excerpt:floors.texts.join('\n\n'), story_progress:progressionInput,
    scene_context:[recent && '【近期时间地点栏】\n'+recent,current && '【当前已确认故事时空】\n'+current].filter(Boolean).join('\n'),
    calendar_rule:semanticCalendarRule(realm,freeCalendar),
  };
  return buildTaskMessages({settings,taskKey:'timePlaceLight',slots,requiredSlots:realm && slots.calendar_rule ? ['calendar_rule'] : [],
    command:'结合本轮玩家输入和剧情推进，在正式结果区逐行填写地点、时间、天气、活动、环境与时间跨度。活动和环境只照抄本轮目录里的主体名，多项用｜分隔。'+
      (sceneChoices.length ? '\n选景：'+peerSceneMenu(sceneChoices) : '')+
      '\n\n【本轮玩家原始输入】\n'+originalInput+
      '\n\n玩家原话结束。现在只提交校准结果。正式结果区首行原样写 === FAST_SEMANTIC ===，末行原样写 === END ===，中间逐行照写格式所列的字段全名和判定值。首尾两行都要保留。'});
}
