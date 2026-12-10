import {castTags, mvuWorkTags, semanticExcludedTags, storyWorkTags, stripExcludedTags} from './current-user-input.js';
import {stripEjsTemplates} from './sub-api-text.js';

// LJ-BASE11-STORY-FLOOR: keep the host's real floor indices while reading only the selected story.
const toolTags = ['tool_call','tool_calls','tool_response','tool_result','function_call','function_response','function_result'];
const assistantWorkTags = [...storyWorkTags,...toolTags];
const toolDetails = /<details\b[^>]*>\s*<summary\b[^>]*>\s*Tool calls?\s*:[\s\S]*?<\/details\s*>/giu;
const toolMarker = /^(?:tool(?:s|calls?(?:results?|responses?)?|results?|responses?|invocations?|use)?|function(?:calls?|results?|responses?)?)$/i;
const isToolType = value => typeof value === 'string' && toolMarker.test(value.replace(/[\s_-]/g,''));
const hasData = value => Array.isArray(value) ? value.length > 0 :
  value && typeof value === 'object' ? Object.keys(value).length > 0 : Boolean(value);
const isWorkPart = part => part && typeof part === 'object' &&
  (part.thought === true || storyWorkTags.includes(part.type) ||
    isToolType(part.type) || part.functionCall || part.functionResponse);

export function floorContent(row) {
  return row?.mes ?? row?.message ?? row?.content ?? '';
}

export function floorText(value) {
  return Array.isArray(value) ? value.map(part => typeof part === 'string' ? part :
    isWorkPart(part) ? '' : part?.text ?? '').join('') : String(value ?? '');
}

function maskTemplateTags(text,spans = []) {
  stripEjsTemplates(text,{hiddenSpans:spans});
  if (!spans.length) return text;
  let masked = '', offset = 0;
  for (const [start,end] of spans) {
    masked += text.slice(offset,start)+' '.repeat(end-start);
    offset = end;
  }
  return masked + text.slice(offset);
}

export function stripMvuWorkBlocks(value) {
  const text = String(value ?? '');
  return stripExcludedTags(text,mvuWorkTags,undefined,maskTemplateTags(text));
}

export function assistantStoryText(value) {
  return stripExcludedTags(stripEjsTemplates(floorText(value)),assistantWorkTags).replace(toolDetails,'');
}

// A ledger has a dedicated parser. Only that reader retains the ledger's own wrapper.
export function semanticFloorText(value, settings, {keepCast = false} = {}) {
  const excluded = semanticExcludedTags(settings);
  const tags = keepCast ? excluded.filter(tag => !castTags.includes(tag.toLowerCase())) : [...excluded,...castTags];
  return stripExcludedTags(assistantStoryText(value),tags);
}

// When replacing an existing cast note, preserve tool arguments and the host's structured content.
export function editAssistantStoryText(value, edit, settings) {
  function editText(text) {
    const spans = [];
    const excluded = semanticExcludedTags(settings).filter(tag => !castTags.includes(tag.toLowerCase()));
    const masked = maskTemplateTags(text,spans);
    stripExcludedTags(masked,[...assistantWorkTags,...excluded],spans);
    for (const match of masked.matchAll(toolDetails)) spans.push([match.index,match.index + match[0].length]);
    spans.sort((a,b)=>a[0]-b[0]);
    let result = '', offset = 0;
    for (const [start,end] of spans) {
      if (start > offset) result += edit(text.slice(offset,start));
      if (end > offset) result += text.slice(Math.max(offset,start),end);
      offset = Math.max(offset,end);
    }
    return result + edit(text.slice(offset));
  }
  if (!Array.isArray(value)) return editText(String(value ?? ''));
  return value.map(part => typeof part === 'string' ? editText(part) :
    !isWorkPart(part) && typeof part?.text === 'string' ? {...part,text:editText(part.text)} : part);
}

export function readStoryFloor(row) {
  if (!row || row.is_system || row.is_hidden || row.hidden || row.extra?.isHidden ||
      row.tool_call_id || row.extra?.tool_call_id || isToolType(row.extra?.type) || isToolType(row.extra?.api)) return null;
  const role = row.role === 'ai' ? 'assistant' : row.role ||
    (row.is_user === true ? 'user' : row.is_user === false ? 'assistant' : '');
  if (role !== 'user' && role !== 'assistant') return null;
  const value = floorContent(row);
  const raw = floorText(value);
  const text = role === 'assistant' ? assistantStoryText(raw) : stripExcludedTags(stripEjsTemplates(raw),storyWorkTags);
  if (role === 'assistant') {
    const hasWork = hasData(row.tool_calls) || hasData(row.extra?.tool_calls) || hasData(row.extra?.tool_invocations) ||
      /<(?:tool_(?:calls?|result|response)|function_(?:call|response|result)|details)\b/i.test(raw) ||
      Array.isArray(value) && value.some(isWorkPart);
    if (hasWork || row.extra?.reasoning || raw !== text) {
      const narrative = text.replace(/<!--[\s\S]*?(?:-->|$)|<ljworld_cast(?:_rule)?\b[^>]*>[\s\S]*?<\/ljworld_cast(?:_rule)?>/giu,'');
      if (!narrative.replace(/[\s.…]/gu,'')) return null;
      if (hasWork && /^\s*(?:```(?:json)?\s*)?[[{]/i.test(narrative)) {
        try {
          const data = JSON.parse(narrative.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''));
          const calls = Array.isArray(data) ? data : [data];
          if (calls.length && calls.every(call => call && typeof call === 'object' &&
              ('tool_calls' in call || 'tool_call_id' in call || 'function' in call ||
                call.name && ('arguments' in call || 'parameters' in call || 'result' in call)))) return null;
        } catch { /* Keep prose that begins with brackets. */ }
      }
    }
  }
  return {role,text,hidden:false};
}

export const visibleAssistant = row => readStoryFloor(row)?.role === 'assistant';
