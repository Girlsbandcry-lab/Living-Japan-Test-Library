import { SEARCH_GLYPHS } from './search-glyphs.js';

// LJ-SMART-FOLDING-V13: zero-bloat runtime folding for CJK homographs, iteration marks (々),
// Han-intervocalic ヶ/ケ/ヵ, station 駅/驛/驿 <-> 站, and Latin diacritics without mutating stored POI names.

const NONE_LITERALS = new Set(['', '无', '無', '暂无', '暫無']);
const HAN_RE = /\p{Script=Han}/u;
const LATIN_RE = /\p{Script=Latin}/u;
const APOSTROPHE_RE = /[’‘‛ʼ]/u;
const MIDDOT_RE = /[・･]/u;
const WAVE_RE = /[〜～]/u;
const SPACE_RE = /\s/u;

// Supplemental JP/Variant CJK homographs whose OpenCC vs JP-Shinjitai keys diverged in SEARCH_GLYPHS
const EXTRA_CJK_FOLD = {
  '駅': '站', '驛': '站', '驿': '站',
  '並': '并', '竝': '并', '併': '并', '倂': '并',
  '冨': '富',
  '嶋': '岛', '嶌': '岛',
  '渕': '渊',
  '砲': '炮',
  '窓': '窗',
  '篠': '筱', '筿': '筱',
  '緒': '绪', '緖': '绪',
  '脇': '胁',
  '苺': '莓',
  '菓': '果',
  '衛': '卫', '衞': '卫',
  '讃': '赞',
  '邉': '边',
  '鉱': '矿', '鑛': '矿',
  '隷': '隶',
  '雰': '氛',
  '頚': '颈',
  '頬': '颊',
  '頴': '颖', '颕': '颖',
  '餅': '饼', '餠': '饼',
  '駄': '驮',
  '髙': '高',
  '﨑': '崎',
  '塚': '冢',
  '𠮷': '吉',
  '𣘺': '桥',
  '舘': '馆',
  '麺': '面', '麵': '面',
};

export function isPlaceholderNone(value) {
  if (value === null || value === undefined) return true;
  return NONE_LITERALS.has(String(value).trim());
}

export function cleanNameList(values) {
  if (!Array.isArray(values)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of values) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || isPlaceholderNone(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function foldSingleChar(ch) {
  if (LATIN_RE.test(ch)) {
    return ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }
  if (APOSTROPHE_RE.test(ch)) return "'";
  if (MIDDOT_RE.test(ch)) return '·';
  if (WAVE_RE.test(ch)) return '~';
  if (EXTRA_CJK_FOLD[ch]) return EXTRA_CJK_FOLD[ch];
  const mapped = SEARCH_GLYPHS[ch] || ch;
  return (EXTRA_CJK_FOLD[mapped] || mapped).toLowerCase();
}

export function foldSmartKey(value, { stripHanKanaConnector = false, compactSpaces = false } = {}) {
  if (!value) return '';
  const nfkc = String(value).normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '');
  const cps = Array.from(nfkc);
  const out = [];
  let prevFoldedHan = '';
  let prevWasSpace = true;

  for (let idx = 0; idx < cps.length; idx++) {
    const ch = cps[idx];
    if (SPACE_RE.test(ch)) {
      prevFoldedHan = '';
      if (!compactSpaces && !prevWasSpace) {
        out.push(' ');
        prevWasSpace = true;
      }
      continue;
    }
    if (ch === '々' && prevFoldedHan) {
      out.push(prevFoldedHan);
      prevWasSpace = false;
      continue;
    }
    if ((ch === 'ヶ' || ch === 'ケ' || ch === 'ヵ') && prevFoldedHan) {
      const nextCh = cps[idx + 1] || '';
      if (nextCh && (HAN_RE.test(nextCh) || nextCh === '々')) {
        if (!stripHanKanaConnector) {
          out.push('ヶ');
          prevFoldedHan = '';
        }
        prevWasSpace = false;
        continue;
      }
    }
    const fch = foldSingleChar(ch);
    if (!fch) continue;
    out.push(fch);
    prevFoldedHan = HAN_RE.test(ch) ? fch : '';
    prevWasSpace = false;
  }
  const joined = out.join('');
  return compactSpaces ? joined : joined.trim();
}

function buildAlignedProjection(rawText, { stripHanKanaConnector = false } = {}) {
  const chars = [];
  const uStarts = [];
  const uEnds = [];
  for (let u = 0; u < rawText.length; ) {
    const cp = rawText.codePointAt(u);
    const ch = String.fromCodePoint(cp);
    chars.push(ch);
    uStarts.push(u);
    uEnds.push(u + ch.length);
    u += ch.length;
  }

  let str = '';
  const starts = [];
  const ends = [];
  let prevFoldedHan = '';
  let prevWasSpace = false;

  const pushMapped = (fch, sOff, eOff) => {
    for (let k = 0; k < fch.length; k++) {
      str += fch[k];
      starts.push(sOff);
      ends.push(eOff);
    }
  };

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const sOff = uStarts[i];
    const eOff = uEnds[i];

    if (SPACE_RE.test(ch)) {
      prevFoldedHan = '';
      if (!prevWasSpace) {
        pushMapped(' ', sOff, eOff);
        prevWasSpace = true;
      }
      continue;
    }
    if (ch === '々' && prevFoldedHan) {
      pushMapped(prevFoldedHan, sOff, eOff);
      prevWasSpace = false;
      continue;
    }
    if ((ch === 'ヶ' || ch === 'ケ' || ch === 'ヵ') && prevFoldedHan) {
      const nextCh = chars[i + 1] || '';
      if (nextCh && (HAN_RE.test(nextCh) || nextCh === '々')) {
        if (!stripHanKanaConnector) {
          pushMapped('ヶ', sOff, eOff);
          prevFoldedHan = '';
        }
        prevWasSpace = false;
        continue;
      }
    }
    const fch = foldSingleChar(ch);
    if (!fch) continue;
    pushMapped(fch, sOff, eOff);
    prevFoldedHan = HAN_RE.test(ch) ? fch : '';
    prevWasSpace = false;
  }
  return { rawText, str, starts, ends };
}

const ASCII_WORD_RE = /[a-z0-9]/i;

function collectSpansFromProjection(proj, fk, visit) {
  if (!fk || !proj.str) return;
  let pos = proj.str.indexOf(fk);
  if (pos < 0) return;
  const checkLeftAscii = ASCII_WORD_RE.test(fk[0]);
  const checkRightAscii = ASCII_WORD_RE.test(fk[fk.length - 1]);
  while (pos >= 0) {
    const lastIdx = pos + fk.length - 1;
    const cleanStart = pos === 0 || proj.starts[pos] !== proj.starts[pos - 1];
    const cleanEnd = lastIdx === proj.str.length - 1 || proj.ends[lastIdx] !== proj.ends[lastIdx + 1];
    const leftOk = !checkLeftAscii || pos === 0 || !ASCII_WORD_RE.test(proj.str[pos - 1]);
    const rightOk = !checkRightAscii || lastIdx === proj.str.length - 1 || !ASCII_WORD_RE.test(proj.str[lastIdx + 1]);
    if (cleanStart && cleanEnd && leftOk && rightOk) {
      visit(proj.rawText, proj.starts[pos], proj.ends[lastIdx]);
    }
    pos = proj.str.indexOf(fk, pos + 1);
  }
}

// LJ-WHOLE-NAME-SPACE · 仅登记词自身有空格且合写后至少三个字，才接受整词紧写。
export function compactRegisteredKey(key) {
  if (!key.includes(' ')) return '';
  const compact=key.replaceAll(' ','');
  return Array.from(compact).length>=3 ? compact : '';
}

export function createSmartTextScanner(rawTexts = [], dictionaryKeys) {
  const normalizedInputs = (rawTexts || []).map(t =>
    String(t ?? '').normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').toLocaleLowerCase()
  );
  const keepProjections = normalizedInputs.map(t => buildAlignedProjection(t, { stripHanKanaConnector: false }));
  const dropKeProjections = normalizedInputs.filter(t => /[ヶケヵ]/u.test(t)).map(t => buildAlignedProjection(t, { stripHanKanaConnector: true }));
  const cache = new Map();

  function matchedRawSpans(term) {
    if (!term || typeof term !== 'string') return [];
    const key = term.trim();
    if (!key) return [];
    if (cache.has(key)) return cache.get(key);
    const found = new Set();
    visitMatches(key, (text,start,end)=>found.add(text.slice(start,end)));
    const res = [...found];
    cache.set(key, res);
    return res;
  }

  function visitMatches(key, visit) {
    let fk = dictionaryKeys?.get(key);
    if (fk === undefined) {
      fk = foldSmartKey(key, { stripHanKanaConnector: false, compactSpaces: false });
      dictionaryKeys?.set(key, fk);
    }
    if (!fk) return;
    for (const proj of keepProjections) {
      collectSpansFromProjection(proj, fk, visit);
    }
    // Allow connector-elided DB names (e.g. 保土谷区, 市谷站, 霞关站) to match chat 保土ケ谷区 / 市ヶ谷駅 / 霞ヶ関駅,
    // while DB names that explicitly retain ヶ (e.g. 三ヶ岛) require ヶ/ケ and never false-match 三岛.
    if (dropKeProjections.length && !key.includes('ヶ') && !key.includes('ケ') && !key.includes('ヵ') && Array.from(fk).length >= 3) {
      for (const proj of dropKeProjections) {
        collectSpansFromProjection(proj, fk, visit);
      }
    }
    const fkCompact = compactRegisteredKey(fk);
    if (fkCompact) {
      for (const proj of keepProjections) {
        collectSpansFromProjection(proj, fkCompact, visit);
      }
    }
  }

  function hasMatch(term) {
    return matchedRawSpans(term).length > 0;
  }

  function dictionaryInitials() {
    const initials = new Set();
    for (const projection of [...keepProjections,...dropKeProjections]) {
      for (const char of projection.str) initials.add(char);
    }
    return initials;
  }
  function dictionaryPrefixes(width = 2) {
    const prefixes = new Set();
    const add = value => {
      const chars = Array.from(value);
      for (let start = 0; start < chars.length; start++) {
        let term = '';
        for (let i = start; i < Math.min(start+width,chars.length); i++) {
          term += chars[i];
          prefixes.add(term);
        }
      }
    };
    const inputs = new Set(normalizedInputs);
    for (const projection of [...keepProjections,...dropKeProjections]) inputs.add(projection.str);
    for (const input of inputs) add(input);
    return prefixes;
  }
  return { matchedRawSpans, hasMatch, visitMatches, normalizedInputs, dictionaryInitials, dictionaryPrefixes };
}
