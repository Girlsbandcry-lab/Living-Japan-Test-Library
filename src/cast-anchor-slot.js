import { canonicalPlaceTypePath } from './place-taxonomy-v3.js';
import { cleanName, SCHOOL_KEYWORD_RE } from './cast-anchor-spatial-catalog.js';
import { sanitizePlainNote } from './cast-anchor-worldbook.js';

export function parseAnchorSlotLine(rawValue, maxNoteLength) {
  const val = String(rawValue || '').trim();
  if (!val || /^无(?:[（(].*[）)])?$/u.test(val) || /^none$/i.test(val)) return null;
  const parts = val.split(/\s*[|｜丨]\s*/u);
  const codeMatch = /\b([ABPS]\d+)\b/i.exec(parts[0] || '');
  const code = codeMatch ? codeMatch[1].toUpperCase() : '';
  if (!code) return null;
  let storyName = '';
  const noteParts = [];
  for (const seg of parts.slice(1)) {
    const cleanSeg = String(seg || '').trim();
    if (!cleanSeg) continue;
    const sm = /^(?:故事(?:内)?称呼|故事名)\s*[=:：]\s*(.+)$/u.exec(cleanSeg);
    if (sm && !storyName) {
      storyName = sanitizePlainNote(sm[1], 24);
    } else {
      noteParts.push(cleanSeg);
    }
  }
  const note = sanitizePlainNote(noteParts.join('，'), maxNoteLength);
  return { code, ...(storyName ? { storyName } : {}), note };
}

export function inferWorkOrSchoolKind(entity, note = '', profile = '') {
  const combined = [
    cleanName(entity),
    entity?.displayType || entity?.type || entity?.peer?.type || '',
    note,
    profile,
  ].join(' ');
  const typeId = String(entity?.materialTypeId || entity?.typeId || entity?.peer?.materialTypeId || '');
  if (canonicalPlaceTypePath(typeId).includes('IN_C000505')) return '学校';
  if (SCHOOL_KEYWORD_RE.test(combined) && !/(?:教师|老师|教授|讲师|职员|校医|保安)/u.test(note)) {
    return '学校';
  }
  return '工作';
}
