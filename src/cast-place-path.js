import { compactRegisteredKey } from './smart-name-folding.js';
import { normalizeSearchText as pathKey } from './search-text.js';
import { completePlaceNames, matchesRegisteredAlias, directSpaceParentIds } from './place-surface-names.js';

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
    .split(/\s*[·・/／>＞›〉→，,]\s*/u)
    .map(s => s.trim())
    .filter(Boolean);
}

const isAnchor = entity => entity?.id && !entity.isAdministrative && entity.type !== '行政区' &&
  !entity.isNavigation && !entity.browseOnly && !entity.technicalShell;
const pathNames = row => completePlaceNames(row).flatMap(name => {
  const key = pathKey(name), compact = compactRegisteredKey(key);
  return compact ? [key, compact] : [key];
});

async function writtenParentsFit(entity, words, catalog) {
  const known = new Set(), seen = new Set([entity.id]);
  function add(node) {
    if (!node || node.id === entity.id || node.isNavigation || node.browseOnly) return;
    for (const name of pathNames(catalog.get?.(node.id) || node)) known.add(name);
  }
  for (const parent of entity.adminNodes || []) add(parent);
  for (const id of [...(entity.adminPath || []),entity.adminNodeId].filter(Boolean)) add(catalog.get?.(id));
  for (const id of directSpaceParentIds(entity)) add(catalog.get?.(id));
  if (words.every(word=>known.has(word))) return true;
  if (catalog.navigationPath) {
    for (const node of await catalog.navigationPath(entity.id)) add(node);
  } else {
    for (let parent=entity.parentId; parent && !seen.has(parent);) {
      seen.add(parent);
      const node=catalog.get?.(parent);
      add(node);
      parent=node?.parentId;
    }
  }
  return words.every(word=>known.has(word));
}

// LJ-CAST-WHOLE-PATH · 未接入主定位的角色表也只核实整词和真实上级。
export async function writtenCastPlace(segments, catalog) {
  if (!catalog?.search || !segments.length) return null;
  const leaf = segments.at(-1), term = pathKey(leaf);
  const parents = segments.slice(0,-1).map(pathKey);
  const strong = new Map(), weak = new Map();
  for (const hit of await catalog.search(leaf,{limit:24, exactFirst:true, manual:true}) || []) {
    if (!isAnchor(hit) || !pathNames(hit).includes(term)) continue;
    const entity = await catalog.resolve?.(hit.id) || hit;
    if (!isAnchor(entity) || !pathNames(entity).includes(term)) continue;
    const alias = matchesRegisteredAlias(entity,leaf);
    if (alias && !parents.length && (entity.adminNodeId || entity.adminNodes?.length || entity.adminPath?.length)) continue;
    if (parents.length && !await writtenParentsFit(entity,parents,catalog)) continue;
    (alias ? weak : strong).set(entity.id,entity);
  }
  const choices = strong.size ? strong : weak;
  return choices.size === 1 ? choices.values().next().value : null;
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

  // 已确认的上级可以少写，未知末端允许退到原文中实际写出的父项。
  for (let len = segments.length; len >= 1; len--) {
    const prefix = segments.slice(0,len);
    const input = len===segments.length ? path : prefix.join('·');
    let entity;
    if (typeof prepareRequest === 'function' && engine) {
      const mes = `<time_loc>\nLocation：${input}\n</time_loc>`;
      try {
        const result = await prepareRequest([{is_user:false,mes}],settings || engine.normalizeSettings({}),
          {engine,requestType:'preview',matchOnly:true});
        const id = result?.directPlaceIds?.length===1 && result.directPlaceIds[0];
        if (id) entity = result.focusPlace?.id===id ? result.focusPlace : (await catalog?.resolve?.(id) || catalog?.get?.(id));
        if (result?.placeMatchDiagnostics) {
          const evidence = result.placeMatchDiagnostics.matches?.find(hit=>hit.id===id);
          const names = [...pathNames(entity), pathKey(evidence?.trigger)].filter(Boolean);
          if (!isAnchor(entity) || !names.some(name=>pathKey(input).endsWith(name))) continue;
        }
      } catch { continue; }
    }
    if (!entity) {
      try { entity = await writtenCastPlace(prefix,catalog); } catch { continue; }
    }
    if (!isAnchor(entity)) continue;
    const fallback = len < segments.length;
    return {
      isPresent: entity.id===mainScenePlace?.id,
      isUnknown:false,
      placeEntity:entity,
      shortLabel:fallback ? leafDisplay : (entity.name || entity.label || leafDisplay),
      anchorLabel:entity.name || entity.label || '',
      areaLabel:fallback ? (entity.name || '') : extractAreaShortLabel(entity,catalog,segments),
      rawPath:rawPlacePath, subSpace, remark,
      matchedLevel:fallback ? 'fallback_parent' : 'exact',
    };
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
