import {castTags, stripExcludedTags} from './current-user-input.js';
import { assistantStoryText, floorContent, semanticFloorText, visibleAssistant } from './chat-story-floor.js';
import { CAST_TAG_INTERNAL_NOTE, extractCastBlocks } from './cast-tag-parser.js';
import { timeChanged } from './cast-story-period.js';
import { maskTimeLocChapters, structuredSceneFields } from './structured-scene-fields.js';
import { dateCandidates, weekdayCandidates, weekdayNames } from './story-calendar-tokens.js';
import { nextCalendarDay, readStoryClock } from './story-time-nodes.js';

export const LOCAL_CAST_NOTE = '[本轮本地顺延]';
const unrealized = /心想|心说|暗想|脑海|猜想|假设|设想|默念|回忆|忆起|想起|记得|记忆中|曾经|昨(?:天|晚)|当年|假如|如果|要是|想象|幻想|梦见|希望|打算|准备|计划|想要|将要|想(?:给|发|问|打)|明天|下次|可能|或许|也许|据说|听说|没有|并未|并没|还没|尚未|不曾|不是|并非|不想|不肯|不会|不用|别(?:给|发|打|离开)|没(?:有|给|发|打|收|来|走|离开)/u;
const arrival = /进场|回到(?:了)?(?:屋里|房间|店里|身边)|进了(?:屋|门|房间)|走进|进屋|进门|进来了|走了进来|走进来|踏进|跨进|推门而入|赶到|赶来|抵达|来到(?:了|她|他|我|这|门|房|站|店)|出现在(?:了)?(?:门口|眼前|身边)/u;
const departure = /离开|离场|离去|离席|告别|道别|先走了|走开|独自回家|分头行动|各自回家/u;
const contact = /(?:给|与|跟|和).{1,12}(?:打(?:了(?:个|通)?)?电话|通了电话|发(?:了条?)?(?:短信|消息|微信|邮件)|视频通话)|(?:发(?:来|去|出|送|了|给)|回(?:了|复|来)|收(?:到|下)|接(?:到|通|听|起)|打(?:了|来|通|给)|拨(?:通|打|出)).{0,16}(?:电话|来电|语音|视频通话|短信|消息|微信|邮件|来信|信件|讯息|简讯)|(?:电话|来电|短信|消息|语音|邮件).{0,8}(?:打来|响起|发来|传来|收悉)|(?:接通|接听|回拨).{0,8}(?:来电|电话)/u;

export { visibleAssistant };

export function castNarrative(text) {
  return stripExcludedTags(assistantStoryText(text),[...castTags,'time_loc'])
    .replace(/<!--[\s\S]*?-->/gu,'').trim();
}

export function hasCastEventWords(narrative) {
  return contact.test(narrative) || arrival.test(narrative) || departure.test(narrative);
}

export function landedCastScene(text, freeCalendar = false, settings) {
  const card = [...semanticFloorText(text,settings).matchAll(/<time_loc\b[^>]*>[\s\S]*?<\/time_loc\s*>/giu)].at(-1);
  if (!card) return {};
  const body = maskTimeLocChapters(card[0]).replace(/^<time_loc\b[^>]*>|<\/time_loc\s*>$/giu,'');
  const fields = structuredSceneFields(body);
  const value = fields.findLast(field=>field.kind === 'time')?.value || '';
  const dates = dateCandidates(value,false,true), date = dates.findLast(item=>item.day != null);
  const clock = readStoryClock(value.normalize('NFKC'));
  const midnight = Boolean(clock?.endPoint?.dayOffset ||
    (clock?.start && clock.endPoint.minutes < clock.start.minutes && !(date?.index > clock.index)));
  const next = date && midnight && nextCalendarDay(date.year,date.month,date.day);
  const scene = {};
  const pad = v => String(v).padStart(2,'0');
  if (freeCalendar && value) scene.dateLabel = value;
  else if (date) {
    scene.dateLabel = next ? pad(next.getUTCMonth()+1)+'/'+pad(next.getUTCDate()) : pad(date.month)+'/'+pad(date.day);
    if (date.year) scene.calendarYear = next ? next.getUTCFullYear() : date.year;
  } else if (!clock && value) scene.dateLabel = value;
  const weekday = weekdayCandidates(value,dates).findLast(day=>day.exact != null);
  if (weekday) scene.weekdayLabel = weekdayNames[(weekday.exact+Number(midnight))%7];
  if (clock) scene.clockLabel = pad(clock.endPoint.hour)+':'+pad(clock.endPoint.minute);
  const location = fields.findLast(field=>field.kind === 'location')?.value;
  if (location) Object.assign(scene,{mainLocationLabel:location,hasMainStage:true,fullStageLabel:location});
  const weather = fields.findLast(field=>field.kind === 'weather')?.value;
  if (weather) scene.weatherLabel = weather;
  return scene;
}

export function collectCastEvents(narrative, people) {
  const events = new Map();
  if (!hasCastEventWords(narrative)) return events;
  const observed = narrative.replace(/“[^”]*(?:”|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|"[^"\n]*(?:"|$)/gu,' ');
  const sentences = observed.split(/[。！？!?；;\n]|然而|但是|可是|这时/u);
  for (const person of people) {
    const names = [person.name,...(person.aliases || [])].filter(Boolean);
    for (const sentence of sentences) {
      let subject = false;
      for (const clause of sentence.split(/[，,]/u)) {
        if (unrealized.test(clause)) {
          subject = false;
          if (/回忆|忆起|想起|心想|心说|暗想|打算|假如|如果|假设|想象|梦见/u.test(clause)) break;
          continue;
        }
        const action = clause.split(/(?:看着|看见|望见|见到|目送|留意到)/u).at(-1);
        const named = names.some(name => action.includes(name));
        const inherited = subject && /^(?:\s|随后|便|就|又|独自|转身|终于|径直)*(?:走进|赶到|来到|推门|离开|离场|发来|收到了|接起|告别)/u.test(clause);
        subject = named || inherited;
        if (!subject) continue;
        for (const [kind, pattern] of [['contact',contact],['arrival',arrival],['departure',departure]]) {
          if (!pattern.test(clause)) continue;
          if (!events.has(person.name)) events.set(person.name,new Set());
          events.get(person.name).add(kind);
        }
      }
    }
  }
  return events;
}

// Count completed assistant floors since the last paid assessment on the selected timeline.
export function lastCastAssessment(chat, floorIndex, previousText, freeCalendar = false, contextAt = () => ({}), isTimelineFloor = () => true, settings) {
  let turns = 0, priorScene;
  const eventTexts = [], steps = [];
  for (let i = floorIndex; i >= 0; i--) {
    if (!visibleAssistant(chat[i]) || !isTimelineFloor(i)) continue;
    const text = semanticFloorText(i === floorIndex ? previousText : floorContent(chat[i]),settings,{keepCast:true});
    for (const block of extractCastBlocks(text)) {
      if (!block.includes(CAST_TAG_INTERNAL_NOTE)) continue;
      const saved = /\[本楼最近实算：([^\]\n]*)｜([^｜\]\n]*)\]/u.exec(block);
      if (saved || !block.includes(LOCAL_CAST_NOTE)) {
        const scene = saved ? {dateLabel:saved[1],clockLabel:saved[2]} : landedCastScene(text,freeCalendar);
        return {floorIndex:i,turns,scene,eventTexts,steps:steps.reverse()};
      }
    }
    if (i === floorIndex) continue;
    const narrative = castNarrative(text);
    if (!narrative) continue;
    turns++;
    if (hasCastEventWords(narrative)) eventTexts.push(narrative);
    const candidate = landedCastScene(text,freeCalendar);
    if (candidate.dateLabel || candidate.clockLabel) priorScene = candidate;
    const capture = contextAt(i) || {};
    steps.push({floorIndex:i,scene:candidate,pace:castPaceSignal(capture.preSendPace) || castPaceSignal(capture),
      landedJump:freeCalendar ? narratedJump(narrative) : '',userJump:freeCalendar ? narratedJump(semanticFloorText(capture.sentUserInput,settings)) : '',
      interactions:capture.castInteractions});
  }
  return {floorIndex:-1,turns,scene:priorScene,eventTexts,steps:steps.reverse()};
}

const paceAliases = {
  slow:'slow', slice_shift:'slice_shift', day_jump:'day_jump', long_jump:'long_jump',
  cross_period:'slice_shift', cross_day:'day_jump', long_skip:'long_jump',
  '无大跳':'slow', '跨时段':'slice_shift', '跨日':'day_jump',
};

export function castPaceSignal(input) {
  if (typeof input === 'object' && input) return castPaceSignal(input.paceSignal || input.pace_signal || input.spanSignal || input.span_signal);
  return Object.hasOwn(paceAliases,input) ? paceAliases[input] : '';
}

function narratedJump(input) {
  const outsideDialogue = castNarrative(input).replace(/“[^”]*(?:”|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|"[^"\n]*(?:"|$)/gu,' ');
  const clauses = outsideDialogue.match(/[^。！？!?；;\n]+[？?]?/gu) || [];
  for (const clause of clauses) {
    if (unrealized.test(clause) || /[？?]|(?:吧|吗)\s*$|约好|相约|约定|届时|到时候|仿佛|好像|譬如|比如/u.test(clause)) continue;
    const transition = clause.trim().replace(/^(?:转眼(?:间)?|时间(?:跳到|来到|转至)|一晃)[，,\s]*/u,'');
    if (/^(?:翌[日晨]|次日|隔天|第二天|[一二两三四五六七八九十数几\d]+(?:天|日|周|星期|个月|年)(?:之|过)?后)(?:[，,、\s。]|的?(?:清晨|早上|上午|午后|傍晚|黄昏|晚上|深夜)|$)/u.test(transition)) return 'day_jump';
    if (/^(?:待到|到了?|直至)?(?:天色)?(?:入夜|天黑|破晓|天亮|拂晓|天明)(?:时(?:分)?|后|了)?(?:[，,、\s。]|$)/u.test(transition)) return 'slice_shift';
  }
  return '';
}

function signalsAdvance(pace,mode) {
  return pace === 'day_jump' || pace === 'long_jump' || (pace === 'slice_shift' && mode !== 'days');
}

function sceneAdvanced(before, {scene,pace,landedJump,userJump}, mode, freeCalendar) {
  const changed = timeChanged(before,scene,mode,pace);
  if (changed === true || (freeCalendar && signalsAdvance(landedJump,mode))) return true;
  if (freeCalendar && pace) return signalsAdvance(pace,mode);
  if (changed == null && signalsAdvance(pace || userJump,mode)) return true;
  if (freeCalendar && !pace && signalsAdvance(userJump,mode)) return true;
  const literal = value => String(value || '').normalize('NFKC').replace(/\s+/gu,'').trim();
  return (changed == null || (freeCalendar && !pace)) && pace !== 'slow' && Boolean(before?.dateLabel && scene?.dateLabel &&
    literal(before.dateLabel) !== literal(scene.dateLabel));
}

// LJ-5.3-OFFSTAGE-SETTLEMENT: evaluate the accepted timeline since the last real update.
export function offstageTrigger({assessment, interval, previousRows = [], anchors = [], tracked = [], narrative, before, after, inferProgression = true, freeCalendar = false, preSendPace, sentUserInput, castInteractions, sliceMode, floorIndex, allowInitial = true, carriedTrigger = ''}) {
  const turns = assessment?.turns ?? 0;
  const elapsed = turns + Number(floorIndex == null || assessment?.floorIndex !== floorIndex);
  if (interval > elapsed) return '';
  const pace = castPaceSignal(preSendPace);
  const mode = sliceMode || preSendPace?.sliceMode;
  if (carriedTrigger && carriedTrigger !== 'initial') return carriedTrigger;
  if (inferProgression || freeCalendar) {
    let prior = before;
    const landedJump = freeCalendar ? narratedJump(narrative) : '';
    const userJump = narratedJump(sentUserInput);
    for (const step of [...(assessment?.steps || []),{scene:after,pace,landedJump,userJump}]) {
      if (sceneAdvanced(prior,step,mode,freeCalendar)) return 'period';
      if (step.scene?.dateLabel || step.scene?.clockLabel) prior = {...prior,...step.scene};
    }
  }
  const texts = [narrative,...(assessment?.eventTexts || [])].filter(Boolean);
  const interactions = [...(assessment?.steps || []).flatMap(step=>step.interactions || []),...(castInteractions || [])];
  if (texts.some(hasCastEventWords) || interactions.length) {
    const people = new Map(anchors.map(row=>[row.name,{...row}]));
    for (const row of [...tracked,...previousRows]) {
      const id = anchors.find(anchor=>anchor.name === row.name || anchor.aliases?.includes(row.name))?.name || row.name;
      people.set(id,{...people.get(id),...row,name:id,aliases:people.get(id)?.aliases || row.aliases});
    }
    for (const text of texts) {
      for (const kinds of collectCastEvents(text,people.values()).values()) return kinds.values().next().value;
    }
    for (const event of interactions) {
      if (!event?.name || ![...people.values()].some(person=>person.name === event.name || person.aliases?.includes(event.name))) continue;
      if (event.kind === 'contact') return 'contact';
      if (event.kind === 'meet' || event.kind === 'reunion') return 'arrival';
    }
  }
  if (pace !== 'slow' && (allowInitial || carriedTrigger === 'initial') && (!assessment || assessment.floorIndex === -1)) return 'initial';
  if (freeCalendar && !pace && elapsed >= 3) return 'free_cadence';
  return '';
}
