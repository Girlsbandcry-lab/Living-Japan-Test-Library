import { foldSmartKey } from './smart-name-folding.js';

// LJ-SEARCH-GLYPHS: search keys fold CJK homographs, 々, ヶ/ケ, 駅->站 and Latin diacritics without mutating displayed names.
export function normalizeSearchText(value) {
  return foldSmartKey(value, { stripHanKanaConnector: true, compactSpaces: false });
}

export function tokenizeSearchQuery(query) {
  return [...new Set(String(query || '').split(/[\s、,，·・/／]+/u).map(normalizeSearchText).filter(Boolean))];
}

export const prepareSearchFields = fields => [...new Set((Array.isArray(fields) ? fields : [fields])
  .filter(value => typeof value === 'string').map(normalizeSearchText).filter(Boolean))];

export function matchesSearchFields(fields, query, contextFields = []) {
  const tokens = tokenizeSearchQuery(query);
  return tokens.length > 0 && matchesPreparedSearchFields(prepareSearchFields(fields), tokens, prepareSearchFields(contextFields));
}

export function canMatchOwn(tokens) {
  const suffixes = new Map();
  for (const token of tokens) for (let offset = 1; offset < token.length; offset++) {
    const suffix = token.slice(offset), first = suffix[0];
    if (!suffixes.has(first)) suffixes.set(first, new Set());
    suffixes.get(first).add(suffix);
  }
  return fields => fields.some(field => {
    if (tokens.some(token => field.includes(token))) return true;
    for (const suffix of suffixes.get(field[0]) || []) if (field.startsWith(suffix)) return true;
    return false;
  });
}

export const isLivingAreaSearchParent = row => Boolean(row?.livingAreaRole || row?.peer?.livingAreaRole || row?.kind==='life_area' || row?.peer?.kind==='life_area');

export function matchesPreparedSearchFields(own, tokens, context = [], requiredOwn = []) {
  if (requiredOwn.some(token=>!own.some(field=>field.includes(token)))) return false;
  if (!tokens.length) return false;
  const touchesOwn = token => own.some(name => name.includes(token)) || context.some(parent => own.some(name => {
    // A joined match must cross this actual parent/name boundary.
    const position = (parent + name).indexOf(token, Math.max(0, parent.length - token.length + 1));
    return position >= 0 && position < parent.length;
  }));
  let hasOwnMatch = false;
  for (const token of tokens) {
    if (touchesOwn(token)) hasOwnMatch = true;
    else if (!context.some(parent => parent.includes(token))) return false;
  }
  return hasOwnMatch;
}
