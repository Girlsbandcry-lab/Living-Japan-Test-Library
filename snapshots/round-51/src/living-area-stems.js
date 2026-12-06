// LJ-R37-AREA-FALLBACK: derive clean neighborhood stems from suffixed or dual-core living belts and stations
// so bare neighborhood mentions (e.g. '元住吉', '武藏小杉', '下北泽', '三轩茶屋', '秋叶原', '吉祥寺', '银座')
// fall back to their enclosing upper-level belt/station when no finer child venue matches.

const BELT_TRAILING_RE = /(?:[站駅驛]?(?:商圈|一[带帶帯]|周[边邊辺])|[站駅驛]前)$/u;
const SEGMENT_TRAILING_RE = /(?:[站駅驛]?(?:商圈|一[带帶帯]|周[边邊辺])|[站駅驛]前|[站駅驛])$/u;
const STATION_TRAILING_RE = /^(.{2,}?)[站駅驛]$/u;
const DIRECTIONAL_STOP_RE = /^(?:[东東西南北中]+(?:部|[侧側]|口|段|[区區]|町|[边邊辺])?|[站駅驛]前|公[园園]前|神社前|市役所前|[区區]役所前|本町|中央|.*(?:[东東西南北](?:口|[侧側])|[一二三四五六七八九十\d]+丁目))$/u;
const ASCII_ONLY_RE = /^[a-z0-9\s.&'\-]+$/iu;

function validStem(stem, original) {
  if (!stem || stem === original) return false;
  if (/[·・/／()（）]/u.test(stem)) return false;
  if (ASCII_ONLY_RE.test(stem)) return stem.length >= 3;
  if ([...stem].length < 2) return false;
  if (DIRECTIONAL_STOP_RE.test(stem)) return false;
  return true;
}

export function extractLivingAreaStems(row) {
  if (!row) return [];
  const raw = String(row.displayName || row.name || '').trim();
  if (!raw) return [];
  const out = [];
  const seen = new Set();
  const push = (term, kind) => {
    const clean = String(term || '').trim();
    if (!validStem(clean, raw) || seen.has(clean)) return;
    seen.add(clean);
    out.push({ term: clean, kind });
  };

  if (row.livingAreaRole || row.kind === 'life_area') {
    const stripped = raw.replace(BELT_TRAILING_RE, '').trim();
    if (!/[·・]/u.test(stripped)) {
      push(stripped, 'belt_single');
    } else {
      for (const part of stripped.split(/[·・]/u)) {
        const seg = part.trim().replace(SEGMENT_TRAILING_RE, '').trim();
        push(seg, 'belt_segment');
      }
    }
  } else if (row.kind === 'station' && !/[·・\s]/u.test(raw)) {
    const match = STATION_TRAILING_RE.exec(raw);
    if (match) push(match[1].trim(), 'station_stem');
  }
  return out;
}

const STEM_KIND_RANK = {
  belt_single: 0,
  belt_segment: 1,
  station_stem: 2,
};

export function compareAreaStemCandidates(left, right) {
  const kindDiff = (STEM_KIND_RANK[left.stemKind] ?? 9) - (STEM_KIND_RANK[right.stemKind] ?? 9);
  if (kindDiff !== 0) return kindDiff;
  const roleRank = item => item?.livingAreaRole === 'large' ? 0 : (item?.livingAreaRole === 'small' || item?.kind === 'life_area') ? 1 : 2;
  const leftRole = roleRank(left.item);
  const rightRole = roleRank(right.item);
  if (leftRole !== rightRole) return leftRole - rightRole;
  const proseDiff = Number(Boolean(right.hasProse)) - Number(Boolean(left.hasProse));
  if (proseDiff !== 0) return proseDiff;
  const starDiff = Number(Boolean(right.isStarred)) - Number(Boolean(left.isStarred));
  if (starDiff !== 0) return starDiff;
  return String(left.item?.id || '').localeCompare(String(right.item?.id || ''));
}
