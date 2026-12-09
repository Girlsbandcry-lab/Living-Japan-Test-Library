// LJ-BASE11-STORY-FLOOR: keep the host's real floor indices while reading only the selected story.
const workBlocks = /<(?:tool_calls?|tool_(?:response|result)|function_(?:call|response|result))\b[^>]*?\/\s*>|<(tool_call(?:s)?|tool_(?:response|result)|function_(?:call|response|result)|think(?:ing)?|reasoning)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)|<details\b[^>]*>\s*<summary\b[^>]*>\s*Tool calls?\s*:[\s\S]*?<\/details\s*>/giu;
const toolMarker = /^(?:tool(?:s|calls?(?:results?|responses?)?|results?|responses?|invocations?|use)?|function(?:calls?|results?|responses?)?)$/i;
const isToolType = value => typeof value === 'string' && toolMarker.test(value.replace(/[\s_-]/g,''));
const hasData = value => Array.isArray(value) ? value.length > 0 :
  value && typeof value === 'object' ? Object.keys(value).length > 0 : Boolean(value);
const isWorkPart = part => part && typeof part === 'object' &&
  (part.thought === true || ['thinking','reasoning','redacted_thinking'].includes(part.type) ||
    isToolType(part.type) || part.functionCall || part.functionResponse);

export function floorContent(row) {
  return row?.mes ?? row?.message ?? row?.content ?? '';
}

function textOf(value) {
  return Array.isArray(value) ? value.map(part => typeof part === 'string' ? part :
    isWorkPart(part) ? '' : part?.text ?? '').join('') : String(value ?? '');
}

export function assistantStoryText(value) {
  return textOf(value).replace(workBlocks,'');
}

// When replacing an existing cast note, preserve tool arguments and the host's structured content.
export function editAssistantStoryText(value, edit) {
  function editText(text) {
    let result = '', offset = 0;
    for (const block of text.matchAll(workBlocks)) {
      result += edit(text.slice(offset,block.index)) + block[0];
      offset = block.index + block[0].length;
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
  let text = textOf(value);
  if (role === 'assistant') {
    const hasWork = hasData(row.tool_calls) || hasData(row.extra?.tool_calls) || hasData(row.extra?.tool_invocations) ||
      /<(?:tool_(?:calls?|result|response)|function_(?:call|response|result)|details)\b/i.test(text) ||
      Array.isArray(value) && value.some(isWorkPart);
    if (hasWork || row.extra?.reasoning || /<think(?:ing)?\b|<reasoning\b/i.test(text)) {
      const clean = assistantStoryText(text);
      const narrative = clean.replace(/<!--[\s\S]*?(?:-->|$)|<ljworld_cast(?:_rule)?\b[^>]*>[\s\S]*?<\/ljworld_cast(?:_rule)?>/giu,'');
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
      if (hasWork) text = clean;
    }
  }
  return {role,text,hidden:false};
}

export const visibleAssistant = row => readStoryFloor(row)?.role === 'assistant';
