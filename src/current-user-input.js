import {stripEjsTemplates} from './sub-api-text.js';

export function escapeRegExp(value) {
  return String(value).replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
}

function normalizeTagName(value) {
  var text = value === null || value === undefined ? '' : String(value).trim();
  var match = text.match(/^<\s*\/?\s*([^\s/>]+)/);
  return (match ? match[1] : text).trim();
}

export function normalizeTagList(value, fallback) {
  var source;
  if (Array.isArray(value)) source = value;
  else if (typeof value === 'string') source = value.split(/[,，\n\r]+/);
  else source = Array.isArray(fallback) ? fallback : [];
  var result = [];
  source.forEach(function (item) {
    var tagName = normalizeTagName(item);
    if (tagName && !result.includes(tagName)) result.push(tagName);
  });
  return result;
}

// LJ-CURRENT-INPUT-20261129: only a complete visible pair narrows the current input.
export function extractCurrentUserSelection(value, boundary, hiddenSpans = []) {
  var text = value === null || value === undefined ? '' : String(value);
  var startTag = boundary && boundary.start !== undefined ? String(boundary.start) : '<本轮用户输入>';
  var endTag = boundary && boundary.end !== undefined ? String(boundary.end) : '</本轮用户输入>';
  if (!startTag || !endTag) return { text: text, path: 'current_user_full', tagNames: [] };
  // Match explicit delimiters first, then consume other HTML comments as a whole.
  var markers = new RegExp([escapeRegExp(startTag), escapeRegExp(endTag), /<!--[\s\S]*?(?:-->|$)/.source].join('|'), 'g');
  var start = -1;
  var lastClosed = null;
  var match;
  while ((match = markers.exec(text)) !== null) {
    if (hiddenSpans.some(([from, to]) => from <= match.index && match.index < to)) continue;
    if (match[0] === endTag && start >= 0) {
      lastClosed = text.slice(start, match.index);
      start = -1;
    } else if (match[0] === startTag) {
      start = markers.lastIndex;
    }
  }
  return lastClosed !== null
    ? { text: lastClosed, path: 'current_user_tag', tagNames: [startTag + ' … ' + endTag] }
    : { text: text, path: 'current_user_full', tagNames: [] };
}

// LJ-009: retain text outside the stack of hidden tags, including unclosed blocks.
export function stripExcludedTags(value, tagNames, hiddenSpans, scanText) {
  var text = value === null || value === undefined ? '' : String(value);
  if (!text.includes('<')) return text;
  var excluded = new Set(normalizeTagList(tagNames).map(tag => tag.toLowerCase()));
  if (!excluded.size) return text;
  var tokens = /<!--[\s\S]*?(?:-->|$)|<\s*(\/?)\s*([^\s/<>"']+)(?:\s+(?:[^<>"']|"[^"]*"|'[^']*')*)?\s*\/?>/g;
  var stack = [];
  var visible = [];
  var cursor = 0;
  var hiddenStart = 0;
  var match;
  while ((match = tokens.exec(scanText ?? text)) !== null) {
    var tag = match[2]?.toLowerCase();
    if (!excluded.has(tag)) continue;
    if (!stack.length) {
      visible.push(text.slice(cursor, match.index));
      hiddenStart = match.index;
    }
    if (match[1]) {
      // A closing outer block also ends a truncated inner analysis or patch.
      const open = stack.lastIndexOf(tag);
      if (open >= 0) stack.length = open;
    } else if (!/\/\s*>$/.test(match[0])) {
      stack.push(tag);
    }
    cursor = tokens.lastIndex;
    if (!stack.length && hiddenSpans) hiddenSpans.push([hiddenStart, cursor]);
  }
  if (!stack.length) visible.push(text.slice(cursor));
  else if (hiddenSpans) hiddenSpans.push([hiddenStart, text.length]);
  return visible.join('');
}

// LJ-QUEUE-1.3-STORY: variables and reasoning belong to the host, never to a scene reader.
export const mvuWorkTags = ['UpdateVariable','Analysis','JSONPatch','StatusPlaceHolderImpl','status_current_variable'];
export const storyWorkTags = [...mvuWorkTags,'think','thinking','reasoning','thought','thoughts','redacted_thinking','reasoning_content'];
export const castTags = ['ljworld_cast','ljworld_cast_rule'];

export function semanticExcludedTags(settings) {
  return [...new Set(Object.values(settings?.channelTags || {}).flatMap(channel => normalizeTagList(channel?.excluded)))];
}

// LJ-QUEUE-1.1: local channels and pre-send semantics share the last visible complete player boundary.
export function readCurrentUserInput(value, boundary, excluded) {
  const text = stripExcludedTags(stripEjsTemplates(value), [...storyWorkTags,...castTags]);
  const hiddenSpans = [];
  const visible = stripExcludedTags(text, excluded, hiddenSpans);
  const selection = extractCurrentUserSelection(text, boundary, hiddenSpans);
  return {...selection, text:selection.path === 'current_user_tag' ? stripExcludedTags(selection.text, excluded) : visible,
    visible};
}
