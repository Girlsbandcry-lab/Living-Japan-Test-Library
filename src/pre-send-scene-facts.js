import { assistantStoryText, readStoryFloor } from './chat-story-floor.js';
import { sceneCards } from './pre-send-semantic.js';
import { dateCandidates, parseCalendarNumberToken } from './story-calendar-tokens.js';
import { maskTimeLocChapters, structuredSceneFields } from './structured-scene-fields.js';
import {realmDateCandidates} from './story-realm-scene.js';

const writtenYear = /(?:[0-9]{4}|[〇零一二三四五六七八九]{4}|[一二三四五六七八九]千[〇零一二三四五六七八九百十]{0,8})\s*年/gu;
const shiftedYears = /([0-9零〇一二两兩三四五六七八九十百千]+|若干|许多|数|好几|几|多)年[之以]?([前后])/u;
const namedOffsets = {前年:-2,去年:-1,明年:1,后年:2};

// Write the resolved local date back to the temporary scene even if its source only said “次日”.
export function confirmedRealmDate(date,realm) {
  if (!date) return '';
  const raw=date.raw || '';
  const original=realmDateCandidates(raw,realm,false,true).at(-1);
  const year=date.year==null ? '' : date.year+'年';
  if (original && date.month===original.month && date.day===original.day) {
    return year && original.year==null ? year+raw : raw;
  }
  if (date.month==null || date.day==null) return raw;
  const month=realm.calendarSpec?.months?.find(row=>row.index===date.month);
  return year+(month?.name || date.month+'月')+date.day+'日';
}

const stoppedRain = /雨(?:势)?(?:(?:已经|已然|终于|总算|刚刚|渐渐|已|刚)停(?:了|下了|歇了)?|停(?:了|下来[了啦]?|歇了)|止住了)|(?:已经|终于|总算)停雨了?/u;
const hypothetical = /如果|假[如设]|若是|要是|万一|要等|等(?:到)?[^，,。]{0,6}雨|希望|盼着|预报|预测|听说|据说|说过|说(?:道|是)?[：:]?雨|告诉.{0,4}雨|写着|写道|引用|提到|回忆|回想|想起|记得|以为|仿佛|好像|就像|明天|昨天|昨日|上周|上个月|去年|从前|当年|曾经|并非|不是|不代表|不确定|没(?:觉得|认为)|才怪|是否|会不会|[吗么麼]|[?？]/u;
const newWeather = /(?:转[为成]?|变[为成得]?)(?:了)?(?:多云|阴|晴|[大小暴雷阵]?雨|[大小暴]?雪)|放晴|天晴了|天色阴沉下来|(?:又|重新)下起|刮起(?:了)?[大强]风/u;

export function calibrateSemanticWeather(value, input, parseWeather) {
  if (!value || !parseWeather || !/雨/u.test(input)) return value;
  const head = value.split(/[，,、。；;｜|\s（(]/u,1)[0];
  const reported = parseWeather(head,true);
  if (!reported || !['clear','cloudy','overcast'].includes(reported.type)) return value;
  const scene = maskTimeLocChapters(assistantStoryText(input)).replace(/<!--[\s\S]*?(?:-->|$)|“[^”]*(?:”|$)|‘[^’]*(?:’|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|《[^》]*(?:》|$)|"[^"\n]*"|'[^'\n]*'/gu,'。');
  const field = structuredSceneFields(scene).findLast(item => item.kind === 'weather' && item.value);
  let stopped = false, detail = '';
  let prose = scene;
  if (field) {
    const keyword = field.value.split(/[，,、。；;｜|\s]/u,1)[0];
    if (/^(?:雨停|停雨|雨止|雨歇)$/u.test(keyword) || stoppedRain.test(keyword) && !hypothetical.test(keyword)) {
      stopped = true;
      detail = field.value.slice(keyword.length).replace(/^[，,、。；;｜|\s]+/u,'');
      if (newWeather.test(detail)) return value;
    }
    prose = scene.slice(field.end);
  }
  for (const sentence of prose.match(/[^。！？!?；;\n]+[。！？!?；;]?/gu) || []) {
    if (hypothetical.test(sentence)) continue;
    const stop = stoppedRain.exec(sentence);
    if (stop) stopped = true;
    if (newWeather.test(stop ? sentence.slice(stop.index + stop[0].length) : sentence)) stopped = false;
  }
  if (!stopped) return value;
  const tail = value.slice(reported.end).replace(/^[，,、。；;｜|\s]+/u,'');
  return ['雨停',...new Set([detail,tail].filter(Boolean))].join('，');
}

function priorCalendar(chat, userIdx, settings) {
  let month, newerMonth, rollovers = 0;
  for (let i = userIdx - 1; i >= 0; --i) {
    const cards = sceneCards(readStoryFloor(chat[i]),settings);
    for (const card of cards.reverse()) {
      for (const field of structuredSceneFields(card).reverse()) {
        if (field.kind !== 'time') continue;
        const marks = dateCandidates(field.value,false,true);
        for (const mark of marks.reverse()) {
          month ??= mark.month;
          if (mark.month > newerMonth) ++rollovers;
          newerMonth = mark.month;
          if (mark.year != null) return {year:mark.year + rollovers,month};
        }
        const fieldText = field.value.normalize('NFKC');
        const declared = fieldText.match(writtenYear)?.[0];
        if (declared && fieldText.startsWith(declared)) {
          return {year:parseCalendarNumberToken(declared.replace(/\s*年/u,'')) + rollovers,month};
        }
      }
    }
  }
  return {year:null,month};
}

function sceneYear(input, target, previous, paceSignal) {
  const fields = structuredSceneFields(input).filter(field => field.kind === 'time');
  const datedInput = fields.length ? fields.map(field => field.value).join('\n') : input;
  const explicit = dateCandidates(datedInput,false,true).findLast(mark => mark.year != null &&
    mark.month === target.month && mark.day === target.day &&
    (fields.length || /^\s*(?:时间来到|时间跳到|时间推进到|转眼到了?|转眼间|现在是|到了?)?\s*$/u.test(input.slice(0,mark.index))));
  if (explicit) return explicit.year;
  if (previous.year == null) return null;
  // A quoted mention of “ten years later” cannot advance a turn the semantic pass identified as continuous.
  if (!paceSignal || paceSignal === 'long_jump') {
    const jump = shiftedYears.exec(input);
    if (jump) {
      if (/若干|许|数|几|多/u.test(jump[1])) return null;
      const distance = parseCalendarNumberToken(jump[1].replace(/[两兩]/gu,'二'));
      return previous.year + (jump[2] === '后' ? distance : -distance);
    }
    const offset = /前年|去年|明年|后年/u.exec(input);
    if (offset) return previous.year + namedOffsets[offset[0]];
  }
  const backwards = /昨天|昨日|前天|上个?月|(?:天|日|周|星期|个月)(?:之|以)?前/u.test(input);
  if (backwards && target.month > previous.month) return previous.year - 1;
  if (!backwards && target.month < previous.month) return previous.year + 1;
  return previous.year;
}

// LJ-3.3-SEMANTIC-CLOCK: only the story can establish the year of a model-supplied month and day.
export function calibrateSemanticClock(value, {chat,userIdx,input = '',freeCalendar,paceSignal,settings,realmAnchor} = {}) {
  let time = String(value || '').trim();
  if (!time || freeCalendar) return {time};
  time = time.normalize('NFKC');
  for (const mark of dateCandidates(time,false,true).reverse()) {
    if (mark.year != null) time = time.slice(0,mark.index) + (mark.foldedLeap ? '闰' : '') + mark.month + '月' +
      (mark.day == null ? (mark.partText || '') : mark.day + '日') + time.slice(mark.end);
  }
  time = time.replace(writtenYear,'').replace(/(?<!\d)\d{4}[-/.](?=\d{1,2}[-/.]\d{1,2}(?!\d))/gu,'')
    .replace(/(?<!\d)\d{4}(?!\d)/gu,'').trim();
  const target = dateCandidates(time,false,true).at(-1);
  if (!target) return {time};
  const dateYear = sceneYear(input.normalize('NFKC'),target,realmAnchor ?? priorCalendar(chat,userIdx,settings),paceSignal);
  if (dateYear != null) time = time.slice(0,target.index) + dateYear + '年' + (target.foldedLeap ? '闰' : '') + target.month + '月' +
    (target.day == null ? (target.partText || '') : target.day + '日') + time.slice(target.end);
  return {time,dateYear};
}
