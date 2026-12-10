// LJ-5.1-EJS: discard unrendered template text at side-request boundaries without evaluating it.
export function stripEjsTemplates(value, {partial = false} = {}) {
  const text = String(value ?? '');
  if (!text.includes('<%') && !text.includes('%>')) return text;
  const pieces = [];
  let open = -1, start = 0;
  function append(piece) {
    if (!piece) return;
    // Removing a tag must not join its two neighbours into another delimiter.
    const boundary = (pieces.at(-1)?.at(-1) || '') + piece[0];
    if (boundary === '<%' || boundary === '%>') pieces.push(' ');
    pieces.push(piece);
  }
  function appendAfterBrokenLine(end) {
    const rest = text.slice(open, end);
    const newline = rest.search(/[\r\n]/u);
    if (newline >= 0) append(rest.slice(newline));
  }
  for (const marker of text.matchAll(/<%|%>/gu)) {
    if (open < 0) append(text.slice(start, marker.index));
    if (marker[0] === '<%') {
      if (open >= 0) appendAfterBrokenLine(marker.index);
      open = marker.index;
    } else {
      open = -1;
    }
    start = marker.index + 2;
  }
  if (open < 0) append(text.slice(start));
  else if (!partial) appendAfterBrokenLine(text.length);
  return pieces.join('');
}

export function cleanSubApiError(error) {
  if (typeof error === 'string') return stripEjsTemplates(error) || '副接口请求失败。';
  if (!error || typeof error !== 'object') return error;
  const changes = {};
  for (const field of ['message','partialText','rawText','reasoningText']) {
    if (typeof error[field] !== 'string') continue;
    const clean = stripEjsTemplates(error[field], {partial:field !== 'message'});
    if (clean !== error[field]) changes[field] = field === 'message' && !clean ? '副接口请求失败。' : clean;
  }
  if (!Object.keys(changes).length) return error;
  // DOMException.message and .code are read-only. Preserve their values on a writable diagnostic copy.
  const copy = new Error(changes.message ?? error.message);
  for (const key of Object.keys(error)) if (key !== 'stack') copy[key] = error[key];
  copy.name = error.name || 'Error';
  if (error.code !== undefined) copy.code = error.code;
  if (error.cause !== undefined) copy.cause = error.cause;
  return Object.assign(copy,changes);
}
