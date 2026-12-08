import { foldSmartKey } from './smart-name-folding.js';

const PRESENT_KEYWORDS = new Set(['在场', '同行', '在身边', '同处', '此处', '当前现场', '主场景', '同场']);
const UNKNOWN_KEYWORDS = new Set(['位置未明', '未知', '未明', '不明', '待确认', '位置待确认', '去向不明', '失联']);

export function stripTrailingPlaceRemark(rawPath) {
  let text = String(rawPath ?? '').trim();
  if (!text) return { path: '', subSpace: '', remark: '' };
  let subSpace = '';
  const subSplit = text.split(/\s*[｜|]\s*/u);
  if (subSplit.length > 1) {
    text = subSplit[0].trim();
    subSpace = subSplit.slice(1).join(' · ').trim();
  }
  let remark = '';
  const remarkMatch = /^(.+?)\s*[（(]([^（）()]{1,40})[）)]\s*$/u.exec(text);
  if (remarkMatch) {
    const base = remarkMatch[1].trim();
    const inner = remarkMatch[2].trim();
    if (base && inner && inner !== '目的地') {
      text = base;
      remark = inner;
    }
  }
  return { path: text, subSpace, remark };
}

export function isPresentPathKeyword(rawPath) {
  const cleaned = String(rawPath ?? '').trim().replace(/^[`"'「『【\[]|[`"'」』】\]]$/gu, '').trim();
  return PRESENT_KEYWORDS.has(cleaned);
}

export function isUnknownPathKeyword(rawPath) {
  const cleaned = String(rawPath ?? '').trim().replace(/^[`"'「『【\[]|[`"'」』】\]]$/gu, '').trim();
  return !cleaned || UNKNOWN_KEYWORDS.has(cleaned);
}

export function splitHierarchySegments(placePath) {
  return String(placePath || '')
    .split(/\s*[·・/／>＞→]\s*/u)
    .map(s => s.trim())
    .filter(Boolean);
}

function entityContextLabels(entity, catalog) {
  const labels = [];
  if (Array.isArray(entity?.adminNodes)) {
    for (const n of entity.adminNodes) {
      if (n?.name) labels.push(n.name);
      if (n?.label) labels.push(n.label);
    }
  }
  if (entity?.areaLabel) labels.push(entity.areaLabel);
  if (entity?.districtName) labels.push(entity.districtName);
  if (catalog?.get && entity?.parentId) {
    let cur = catalog.get(entity.parentId);
    const seen = new Set([entity.id]);
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      if (cur.name) labels.push(cur.name);
      cur = cur.parentId ? catalog.get(cur.parentId) : null;
    }
  }
  return labels.map(s => foldSmartKey(s, { compactSpaces: true })).filter(Boolean);
}

function scoreSearchCandidate(entity, leafKey, contextKeys, catalog) {
  const ownName = foldSmartKey(entity?.name || entity?.label || '', { compactSpaces: true });
  const aliases = Array.isArray(entity?.searchAliases)
    ? entity.searchAliases.map(a => foldSmartKey(a, { compactSpaces: true }))
    : Array.isArray(entity?.aliases)
      ? entity.aliases.map(a => foldSmartKey(a, { compactSpaces: true }))
      : [];
  let score = 0;
  if (ownName === leafKey) score += 100;
  else if (aliases.includes(leafKey)) score += 90;
  else if (ownName.endsWith(leafKey) || leafKey.endsWith(ownName)) score += 65;
  else if (ownName.includes(leafKey)) score += 45;
  else return -1;

  if (contextKeys.length) {
    const entityCtx = entityContextLabels(entity, catalog);
    const combinedOwnAndCtx = [ownName, ...aliases, ...entityCtx];
    for (const ck of contextKeys) {
      const stripped = ck.replace(/(?:都|道|府|县|市|区|町|村|一带)$/u, '');
      if (combinedOwnAndCtx.some(ec => ec.includes(ck) || (stripped.length >= 2 && ec.includes(stripped)))) {
        score += 25;
      }
    }
  }
  if (!entity?.isAdministrative && entity?.type !== '行政区') score += 8;
  return score;
}

// Resolves a single <ljworld_cast> placePath to a concrete place entity, supporting:
// 1) 在场 / 同行 / 在身边 -> binds to mainScenePlace
// 2) 位置未明 -> unknown state
// 3) Smart folding & right-to-left · fallback to parent small living area or station
export async function resolveCastPlacePath(rawPlacePath, {
  mainScenePlace = null,
  catalog = null,
  prepareRequest = null,
  engine = null,
  settings = null,
} = {}) {
  const { path, subSpace, remark } = stripTrailingPlaceRemark(rawPlacePath);
  if (isPresentPathKeyword(path)) {
    return {
      isPresent: true,
      isUnknown: !mainScenePlace,
      placeEntity: mainScenePlace || null,
      shortLabel: mainScenePlace?.name || mainScenePlace?.label || '当前现场',
      areaLabel: extractAreaShortLabel(mainScenePlace, catalog),
      rawPath: rawPlacePath,
      subSpace,
      remark,
      matchedLevel: mainScenePlace ? 'present' : 'unknown',
    };
  }
  if (isUnknownPathKeyword(path)) {
    return {
      isPresent: false,
      isUnknown: true,
      placeEntity: null,
      shortLabel: '位置未明',
      areaLabel: '',
      rawPath: rawPlacePath,
      subSpace,
      remark,
      matchedLevel: 'unknown',
    };
  }

  const segments = splitHierarchySegments(path);
  const leafDisplay = segments.at(-1) || path;

  // Step 1: Try right-to-left prefix paths via prepareRequest (exact engine + Overture + reserve + board folder resolution)
  if (typeof prepareRequest === 'function' && engine) {
    for (let len = segments.length; len >= 1; len--) {
      const prefixSegments = segments.slice(0, len);
      // Do not stop at bare prefecture/municipality top box if we only have 1-2 admin-looking tokens unless it has a non-admin place
      const candidateText = `<time_loc>\nLocation：${prefixSegments.join('·')}\n</time_loc>`;
      try {
        const res = await prepareRequest([{ is_user: false, mes: candidateText }], settings || engine.normalizeSettings({}), {
          engine,
          requestType: 'preview',
          matchOnly: true,
        });
        const hitId = res?.directPlaceIds?.[0];
        let entity = hitId ? (res.focusPlace?.id === hitId ? res.focusPlace : (await catalog?.resolve?.(hitId) || catalog?.get?.(hitId))) : null;
        if (entity && (!entity.isAdministrative && entity.type !== '行政区')) {
          const isFallback = len < segments.length;
          const sameAsMain = Boolean(mainScenePlace?.id && entity.id === mainScenePlace.id);
          return {
            isPresent: sameAsMain,
            isUnknown: false,
            placeEntity: entity,
            shortLabel: isFallback ? leafDisplay : (entity.name || entity.label || leafDisplay),
            anchorLabel: entity.name || entity.label || '',
            areaLabel: isFallback ? (entity.name || '') : extractAreaShortLabel(entity, catalog, segments),
            rawPath: rawPlacePath,
            subSpace,
            remark,
            matchedLevel: isFallback ? 'fallback_parent' : 'exact',
          };
        }
      } catch {}
    }
  }

  // Step 2: Right-to-left smart-folded catalog.search fallback (covers unloaded sub-areas, station suffixes,一带 stripped stems)
  if (catalog?.search) {
    for (let idx = segments.length - 1; idx >= 0; idx--) {
      const rawSeg = segments[idx];
      const queries = [rawSeg];
      const strippedBelt = rawSeg.replace(/(?:一带|周边|附近)$/u, '').trim();
      if (strippedBelt && strippedBelt !== rawSeg && strippedBelt.length >= 2) queries.push(strippedBelt);
      if (idx > 0) queries.unshift(`${segments[idx - 1]} ${rawSeg}`);

      const contextKeys = segments.slice(0, idx).map(s => foldSmartKey(s, { compactSpaces: true })).filter(Boolean);
      let bestEntity = null;
      let bestScore = -1;

      for (const q of queries) {
        let found = [];
        try { found = await catalog.search(q, { limit: 12, exactFirst: true }); } catch { found = []; }
        const leafKey = foldSmartKey(rawSeg, { compactSpaces: true });
        const strippedKey = foldSmartKey(strippedBelt || rawSeg, { compactSpaces: true });
        for (const item of found || []) {
          if (!item || item.isAdministrative || item.type === '行政区') continue;
          const sc = Math.max(
            scoreSearchCandidate(item, leafKey, contextKeys, catalog),
            strippedKey !== leafKey ? scoreSearchCandidate(item, strippedKey, contextKeys, catalog) - 5 : -1
          );
          if (sc > bestScore) {
            bestScore = sc;
            bestEntity = item;
          }
        }
        if (bestScore >= 100) break;
      }

      if (bestEntity && bestScore >= 45) {
        const resolved = (await catalog.resolve?.(bestEntity.id)) || bestEntity;
        const isFallback = idx < segments.length - 1;
        const sameAsMain = Boolean(mainScenePlace?.id && resolved.id === mainScenePlace.id);
        return {
          isPresent: sameAsMain,
          isUnknown: false,
          placeEntity: resolved,
          shortLabel: isFallback ? leafDisplay : (resolved.name || resolved.label || leafDisplay),
          anchorLabel: resolved.name || resolved.label || '',
          areaLabel: isFallback ? (resolved.name || '') : extractAreaShortLabel(resolved, catalog, segments),
          rawPath: rawPlacePath,
          subSpace,
          remark,
          matchedLevel: isFallback ? 'fallback_parent' : 'exact',
        };
      }
    }
  }

  return {
    isPresent: false,
    isUnknown: true,
    placeEntity: null,
    shortLabel: leafDisplay || '位置待确认',
    areaLabel: segments.length > 1 ? segments[segments.length - 2] : '',
    rawPath: rawPlacePath,
    subSpace,
    remark,
    matchedLevel: 'unmatched',
  };
}

export function extractAreaShortLabel(entity, catalog, fallbackSegments = []) {
  if (!entity) return fallbackSegments.length > 1 ? fallbackSegments[fallbackSegments.length - 2] : '';
  const ownName = String(entity.name || entity.label || '').trim();
  const candidates = [];
  if (catalog?.get && entity.parentId) {
    const parent = catalog.get(entity.parentId);
    if (parent?.name && !parent.isNavigation) candidates.push(parent.name.trim());
  }
  if (Array.isArray(entity.adminNodes) && entity.adminNodes.length) {
    for (let i = entity.adminNodes.length - 1; i >= 0; i--) {
      const n = String(entity.adminNodes[i]?.name || entity.adminNodes[i]?.label || '').trim();
      if (n && n !== '日本') candidates.push(n);
    }
  }
  if (fallbackSegments.length > 1) {
    const prev = String(fallbackSegments[fallbackSegments.length - 2] || '').trim();
    if (prev) candidates.push(prev);
  }
  const nonRedundant = candidates.find(c => c && c !== ownName && !ownName.startsWith(c));
  if (nonRedundant) return nonRedundant;
  return candidates.find(c => c && c !== ownName) || '';
}

export function createCastPathCache() {
  let pathCache = new Map(), lastCatalog, lastEngine, lastSettingsKey, lastPathRevision;
  function makePathReader(catalog, engine, settings, settingsKey, prepareRequest) {
    const revision = catalog?.castPathRevision?.();
    if (lastCatalog !== catalog || lastEngine !== engine || lastSettingsKey !== settingsKey || lastPathRevision !== revision) {
      pathCache = new Map();
      lastCatalog = catalog;
      lastEngine = engine;
      lastSettingsKey = settingsKey;
      lastPathRevision = revision;
    }
    const cache = pathCache;
    return (path, mainScenePlace, forCharacter) => {
      const key = JSON.stringify([forCharacter && Boolean(prepareRequest), mainScenePlace?.id || '', path]);
      if (cache.has(key)) {
        const prior = cache.get(key);
        cache.delete(key);
        cache.set(key, prior);
        return prior;
      }
      const pending = resolveCastPlacePath(path, { mainScenePlace, catalog, engine, settings,
        prepareRequest: forCharacter ? prepareRequest : null });
      cache.set(key, pending);
      if (cache.size > 256) cache.delete(cache.keys().next().value);
      const forget = () => { if (cache.get(key) === pending) cache.delete(key); };
      pending.then(result => { if (!result.placeEntity) forget(); }, forget);
      return pending;
    };
  }

  return { forRefresh: makePathReader, clear() { pathCache = new Map(); } };
}
