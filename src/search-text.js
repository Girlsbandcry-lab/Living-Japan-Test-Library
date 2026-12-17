import { foldSmartKey, compactRegisteredKey } from './smart-name-folding.js';

// LJ-SEARCH-GLYPHS: search keys fold CJK homographs, 々, ヶ/ケ, 駅->站 and Latin diacritics without mutating displayed names.
export function normalizeSearchText(value) {
  return foldSmartKey(value, { stripHanKanaConnector: true, compactSpaces: false });
}

export function tokenizeSearchQuery(query) {
  return [...new Set(String(query || '').normalize('NFKC').split(/[\s、,，·・/／]+/u).map(normalizeSearchText).filter(Boolean))];
}

export const prepareSearchFields = fields => [...new Set((Array.isArray(fields) ? fields : [fields])
  .filter(value => typeof value === 'string').map(normalizeSearchText).filter(Boolean))];

export function matchesWholeField(field,token) {
  return field===token || Boolean(token && field.length>token.length && field[0]===token[0] && compactRegisteredKey(field)===token);
}

export function registeredNameTier(entity,search,fold=normalizeSearchText) {
  if (!search) return 2;
  const surface=fold(entity.name || entity.label);
  if (surface===search) return 0;
  if (matchesWholeField(surface,search)) return 0.5;
  if (entity.searchAliases?.some(value=>fold(value)===search)) return 1;
  if (entity.searchAliases?.some(value=>matchesWholeField(fold(value),search))) return 1.5;
  return 2;
}

// LJ-PLACE-FRAGMENTS: every typed fragment must occur intact on this place.
// Contextual recognition and material trees still use their own parent-aware matcher.
export function matchesPlaceFragments(fields, tokens, allTokens=tokens) {
  if (!tokens.length) return false;
  if (tokens.every(token => fields.some(text => text.includes(token) || matchesWholeField(text,token)))) return true;
  // 分类预筛可能已认出店名中的一段；核对原样分隔的整名仍需完整查询。
  return allTokens.length>1 && fields.some(field=>{
    if (field[0]!==allTokens[0][0] || !field.includes(' ') || !/[、,·/]/u.test(field)) return false;
    return compactRegisteredKey(field).replace(/[、,·/]+/gu,'·')===allTokens.join('·');
  });
}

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
