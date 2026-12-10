import { assistantStoryText, floorContent, visibleAssistant } from './chat-story-floor.js';
import { CAST_TAG_INTERNAL_NOTE, extractCastBlocks } from './cast-tag-parser.js';
import { storyEndpointMinutes, storyPeriodAt } from './cast-story-period.js';

export const LOCAL_CAST_NOTE = '[本轮本地顺延]';
const unrealized = /回忆|忆起|想起|记得|记忆中|曾经|昨(?:天|晚)|当年|假如|如果|要是|想象|幻想|梦见|希望|打算|准备|计划|想要|将要|想(?:给|发|问|打)|明天|下次|可能|或许|也许|据说|听说|没有|并未|并没|还没|尚未|不曾|不是|并非|不想|不肯|不会|不用|别(?:给|发|打|离开)|没(?:有|给|发|打|收|来|走|离开)/u;
const arrival = /走进|进屋|进门|进来了|走了进来|走进来|踏进|跨进|推门而入|赶到|赶来|抵达|来到(?:了|她|他|我|这|门|房|站|店)|出现在(?:了)?(?:门口|眼前|身边)/u;
const departure = /离开|离场|离去|离席|告别|道别|先走了|走开|独自回家|分头行动|各自回家/u;
const contact = /(?:发(?:来|去|出|送|了|给)|回(?:了|复|来)|收(?:到|下)|接(?:到|通|听|起)|打(?:了|来|通|给)|拨(?:通|打|出)).{0,16}(?:电话|来电|语音|视频通话|短信|消息|微信|邮件|来信|信件|讯息|简讯)|(?:电话|来电|短信|消息|语音|邮件).{0,8}(?:打来|响起|发来|传来|收悉)|(?:接通|接听|回拨).{0,8}(?:来电|电话)/u;

export { visibleAssistant };

export function castNarrative(text) {
  return String(text ?? '').replace(/<(ljworld_cast(?:_rule)?|time_loc|think|thinking|reasoning)\b[^>]*>[\s\S]*?<\/\1>/giu,'')
    .replace(/<!--[\s\S]*?-->/gu,'').trim();
}

export function hasCastEventWords(narrative) {
  return contact.test(narrative) || arrival.test(narrative) || departure.test(narrative);
}

function timeChanged(before, after, sliceMode) {
  if (!before || !after) return false;
  if (before.dateLabel && after.dateLabel && before.dateLabel !== after.dateLabel) return true;
  const a = storyEndpointMinutes(before.clockLabel), b = storyEndpointMinutes(after.clockLabel);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  const midnight = (a < 1440 && b >= 1440) || (a % 1440 >= 1320 && b % 1440 < 300);
  return midnight || storyPeriodAt(a, sliceMode) !== storyPeriodAt(b, sliceMode);
}

// LJ-POST-CAST-CADENCE: derive cadence from the selected branches, including after reload or rollback.
export function lastCastAssessment(chat, floorIndex, previousText) {
  let turns = 0;
  for (let i = floorIndex; i >= 0; i--) {
    const row = chat[i];
    if (!visibleAssistant(row)) continue;
    const text = assistantStoryText(i === floorIndex ? previousText : floorContent(row));
    for (const block of extractCastBlocks(text)) {
      if (!block.includes(CAST_TAG_INTERNAL_NOTE)) continue;
      const saved = /\[本楼最近实算：([^｜\]\n]*)｜([^\]\n]*)\]/u.exec(block);
      if (saved) return {floorIndex:i,turns,scene:{dateLabel:saved[1],clockLabel:saved[2]}};
      if (!block.includes(LOCAL_CAST_NOTE)) return {floorIndex:i,turns};
    }
    if (i < floorIndex && castNarrative(text)) turns++;
  }
  return null;
}

export function offstageTrigger({assessment, interval, previousRows, anchors, tracked, narrative, before, after, inferProgression = true, preSendPace, sliceMode}) {
  const pace = preSendPace?.paceSignal;
  const mode = preSendPace?.sliceMode || sliceMode;
  if (pace !== 'slow') {
    if (!assessment || !previousRows.length) return 'initial';
    if (inferProgression) {
      if (pace === 'day_jump' || pace === 'long_jump' || (mode !== 'days' && pace === 'slice_shift')) return 'period';
      if (timeChanged(before, after, mode)) return 'period';
      if (Number(interval) === 6 && assessment.turns + 1 >= 6) return 'six_turns';
    }
  }
  if (!hasCastEventWords(narrative)) return '';
  const sentences = narrative.split(/[。！？!?；;\n]|然而|但是|可是|这时/u);
  const registered = new Map();
  for (const row of [...(anchors || []), ...(tracked || []), ...previousRows]) {
    const anchor = anchors?.find(a => a.name === row.name || a.aliases?.includes(row.name));
    registered.set(anchor?.name || row.name, { row, names:[row.name, anchor?.name, ...(anchor?.aliases || [])].filter(Boolean) });
  }
  for (const {row,names} of registered.values()) {
    for (const sentence of sentences) {
      let subject = false;
      for (const clause of sentence.split(/[，,]/u)) {
        if (unrealized.test(clause)) break;
        const named = names.some(name => clause.includes(name));
        const inherited = subject && /^(?:\s|随后|便|就|又|独自|转身|终于|径直)*(?:走进|赶到|来到|推门|离开|离场|发来|收到了|接起|告别)/u.test(clause);
        subject = named || inherited;
        if (!subject) continue;
        if (contact.test(clause)) return 'contact';
        if (arrival.test(clause)) return 'arrival';
        if ((row.isPresent || (pace === 'slow' && !previousRows.length)) && departure.test(clause)) return 'departure';
      }
    }
  }
  return '';
}
