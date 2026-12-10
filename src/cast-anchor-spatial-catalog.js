import { stageScopeGroup, stageScopeAreas } from './cast-anchor-stage-priority.js';
// Shared spatial catalog, canonical paths and home-area promotion.
import { isLivingArea } from './living-area-map.js';
import { placeAdministrativeIdentity } from './place-admin-context.js';
import { resolveSpatialParentChain, surfaceNameOf } from './place-surface-names.js';
import { foldSmartKey } from './smart-name-folding.js';

export const SUBZONE_INTERMEDIATE_THRESHOLD = 150;

const ADMIN_KINDS = new Set(['prefecture', 'city', 'ward', 'special_ward', 'town', 'village']);
const PARK_OR_VENUE_RE = /(?:公园|庭园|动物园|植物园|游乐园|水族馆|美术馆|博物馆|神社|寺院|寺庙|教堂|医院|诊所|酒店|旅馆|餐厅|食堂|酒场|居酒屋|拉面|咖啡|茶屋|甜品|书店|百货|商场|超市|便利店|药妆|电影院|剧场|游戏中心|卡拉OK|钱汤|温泉)/u;
const PARK_OR_SHOP_TYPE_ID_RE = /^(?:in\.(?!transport\.station)|ex\.(?:park-garden|nature-water|historic-sando|stalls-vendors))/i;
const RESIDENTIAL_AREA_HINT_RE = /(?:生活带|生活圈|住宅|街区|车站|站前|东口|西口|南口|北口|中央口|一带|周边|沿线|团地|下町|学园都市)/u;
export const SCHOOL_KEYWORD_RE = /(?:大学|大学院|短期大学|高校|高中|中学|初中|小学|学园|学院|校区|专门学校|预备校|学生|在读|上学|上课|放学|部活|社团|图书馆看书|年级)/u;

export function cleanName(entity) {
  return String(surfaceNameOf(entity) || entity?.name || entity?.label || '').trim();
}

export function foldKey(value) {
  return foldSmartKey(String(value || '').trim(), { compactSpaces: true });
}

export function appendUniqueSegment(segments, rawLabel) {
  const label = String(rawLabel || '').trim();
  if (!label) return;
  const k = foldKey(label);
  if (!k) return;
  const prev = segments.at(-1);
  if (prev && foldKey(prev) === k) return;
  if (segments.some(existing => foldKey(existing) === k)) return;
  segments.push(label);
}

export function adminPrefixSegments(entity, data = {}) {
  const segs = [];
  const adminIdentity = placeAdministrativeIdentity(entity, data);
  if (adminIdentity?.path?.length) {
    for (const node of adminIdentity.path) {
      if (ADMIN_KINDS.has(node?.kind)) {
        appendUniqueSegment(segs, node.name || node.label);
      }
    }
    if (segs.length) return segs;
  }
  if (Array.isArray(entity?.adminNodes) && entity.adminNodes.length) {
    for (const node of entity.adminNodes) {
      if (!node || node.kind === 'country' || node.kind === 'navigation-region') continue;
      appendUniqueSegment(segs, node.name || node.label);
    }
  }
  return segs;
}

/**
 * Builds `<time_loc>`-caliber concise standard path joined by `·`:
 * `都府县·市区町村（政令市含区）·[必要直接街区或复合建筑]·目标表面名`
 * Compatible with 19 independent historical/overseas boards and `standalone-board` works.
 */
export async function buildStandardAnchorPath(entity, { catalog = null, data = {}, parentSubzone = null } = {}) {
  if (!entity) return '';
  if (typeof entity === 'string') return entity.trim();

  const resolved = (catalog?.resolve && entity.id ? await catalog.resolve(entity.id) : null) || entity;
  const targetName = cleanName(resolved);
  if (!targetName) return '';

  const segments = adminPrefixSegments(resolved, data);
  const isBoardOrCustomTree = !segments.length && Boolean(catalog?.navigationPath && resolved.id);

  if (isBoardOrCustomTree) {
    try {
      const navNodes = await catalog.navigationPath(resolved.id);
      for (const node of navNodes || []) {
        if (!node || node.isNavigation || node.browseOnly || node.id === catalog.navigationRoot) continue;
        if (node.id === resolved.id) continue;
        if (node.livingAreaRole === 'large' && navNodes.some(n => n?.livingAreaRole === 'small' && n.id !== resolved.id)) {
          continue;
        }
        appendUniqueSegment(segments, cleanName(node));
      }
    } catch {
      // Fallback below
    }
  } else if (resolved.livingAreaRole !== 'small' && resolved.livingAreaRole !== 'large' && !resolved.isAdministrative && resolved.type !== '行政区') {
    let spatialChain = [];
    if (catalog && resolved.id) {
      try {
        spatialChain = await resolveSpatialParentChain(resolved, catalog, isLivingArea);
      } catch {
        spatialChain = [];
      }
    }
    if (!spatialChain.length && catalog?.navigationPath && resolved.id) {
      try {
        const navNodes = await catalog.navigationPath(resolved.id);
        const nonAdmin = (navNodes || []).filter(n =>
          n && !n.isNavigation && !n.browseOnly && !n.isAdministrative && n.type !== '行政区' && n.id !== resolved.id
        );
        // Keep direct small living area & intermediate complex building, skip redundant large area wrapper
        spatialChain = nonAdmin.filter(n => n.livingAreaRole !== 'large').reverse();
      } catch {
        spatialChain = [];
      }
    }
    if (!spatialChain.length && parentSubzone && parentSubzone.id !== resolved.id) {
      spatialChain = [parentSubzone];
    }

    const orderedContainers = [...spatialChain]
      .filter(p => p && !p.technicalShell && !['technical_shell', 'wrapper'].includes(p.kind) && p.livingAreaRole !== 'large')
      .reverse();

    for (const parent of orderedContainers) {
      const pName = cleanName(parent);
      if (!pName) continue;
      // Avoid repeating building prefix if targetName already starts with building + space and parent is not a living area
      const tLow = targetName.normalize('NFKC').toLowerCase();
      const pLow = pName.normalize('NFKC').toLowerCase();
      if (!isLivingArea(parent) && tLow !== pLow && tLow.startsWith(pLow) && /^[\s·・]/u.test(targetName.slice(pName.length))) {
        continue;
      }
      appendUniqueSegment(segments, pName);
    }
  }

  appendUniqueSegment(segments, targetName);
  return segments.join('·');
}

/**
 * Determines whether a place entity is a valid residential area/street/station anchor
 * (rather than a single shop, restaurant, commercial venue, school, or park).
 */
export function isValidHomeGeographicAnchor(entity) {
  if (!entity || typeof entity !== 'object') return false;
  const typeLabel = String(entity.displayType || entity.type || entity.peer?.type || '').trim();
  const typeId = String(entity.materialTypeId || entity.typeId || entity.peer?.materialTypeId || '').trim();
  const name = cleanName(entity);

  if (isLivingArea(entity)) return true;
  if (['area', 'life_area', 'street', 'neighborhood'].includes(entity.kind)) return true;
  if (entity.kind === 'station' || entity.mapRole === 'station' || /^in\.transport\.station\b/i.test(typeId)) return true;
  if (/^ex\.(?:residential|street|neighborhood|area|commercial-street)/i.test(typeId)) return true;

  // Explicit single-venue, shop, restaurant, campus, or park rejection
  if (PARK_OR_SHOP_TYPE_ID_RE.test(typeId)) return false;
  if (PARK_OR_VENUE_RE.test(typeLabel) && !RESIDENTIAL_AREA_HINT_RE.test(typeLabel)) return false;

  // Independent 19 boards or standalone-board folder containers
  if (entity.isAdministrative || entity.type === '行政区') return true;
  if ((entity.hasChildren || Number(entity.childCount) > 0) && entity.kind !== 'facility' && !PARK_OR_VENUE_RE.test(typeLabel)) {
    return true;
  }
  if (RESIDENTIAL_AREA_HINT_RE.test(typeLabel) || (RESIDENTIAL_AREA_HINT_RE.test(name) && entity.kind !== 'poi')) {
    return true;
  }
  return false;
}

/**
 * Automatically promotes a mistakenly chosen leaf shop/park/venue up to its parent small living area
 * (or nearest residential street / station / board district container).
 */
export async function promoteHomeAnchorEntity(entity, { catalog = null, parentSubzone = null, data = {} } = {}) {
  if (!entity) return { entity: null, promoted: false, promotedFrom: '' };
  if (isValidHomeGeographicAnchor(entity)) {
    return { entity, promoted: false, promotedFrom: '' };
  }

  const originalName = cleanName(entity);

  if (parentSubzone && parentSubzone.id !== entity.id && isValidHomeGeographicAnchor(parentSubzone)) {
    return { entity: parentSubzone, promoted: true, promotedFrom: originalName };
  }

  if (catalog && entity.id) {
    try {
      const chain = await resolveSpatialParentChain(entity, catalog, isLivingArea);
      const smallArea = chain.find(p => p?.livingAreaRole === 'small') || chain.find(isValidHomeGeographicAnchor);
      if (smallArea) {
        return { entity: smallArea, promoted: true, promotedFrom: originalName };
      }
    } catch {
      // Try navigationPath next
    }

    if (typeof catalog.navigationPath === 'function') {
      try {
        const navPath = await catalog.navigationPath(entity.id);
        for (let i = (navPath?.length || 0) - 1; i >= 0; i--) {
          const ancestor = navPath[i];
          if (!ancestor || ancestor.id === entity.id || ancestor.isNavigation || ancestor.browseOnly) continue;
          if (ancestor.livingAreaRole === 'small' || isValidHomeGeographicAnchor(ancestor)) {
            return { entity: ancestor, promoted: true, promotedFrom: originalName };
          }
        }
      } catch {
        // Fallback below
      }
    }

    if (entity.parentId && typeof catalog.get === 'function') {
      let cur = catalog.get(entity.parentId);
      const seen = new Set([entity.id]);
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        if (isValidHomeGeographicAnchor(cur)) {
          return { entity: cur, promoted: true, promotedFrom: originalName };
        }
        cur = cur.parentId ? catalog.get(cur.parentId) : null;
      }
    }
  }

  // Last-resort fallback to administrative municipality node if present
  const adminId = placeAdministrativeIdentity(entity, data);
  if (adminId?.node) {
    return { entity: adminId.node, promoted: true, promotedFrom: originalName };
  }

  return { entity, promoted: false, promotedFrom: '' };
}

export function isAdminDirectoryNode(node) {
  if (!node) return false;
  return Boolean(
    node.isNavigation
    || node.browseOnly
    || node.isAdministrative
    || node.type === '行政区'
    || ['navigation-region', 'country', 'prefecture', 'county', 'city', 'ward', 'special_ward', 'town', 'village', 'administrative'].includes(node.kind)
  );
}

export function shortSummaryHint(entity, maxChars = 84) {
  const raw = String(entity?.summary || entity?.shortSummary || '').replace(/\s+/gu, ' ').trim();
  if (!raw) return '';
  return raw.length > maxChars ? `${raw.slice(0, maxChars - 1)}…` : raw;
}

export function isStreetCornerReserveEntity(entity) {
  if (!entity || typeof entity !== 'object') return false;
  if (entity.isReserve === true || entity.reserveLane === 1) return true;
  const refPath = String(entity?.ref?.path || '');
  if (refPath.includes('/reserve/')) return true;
  return false;
}

export function placeCategoryShortLabel(entity) {
  const raw = String(entity?.displayType || entity?.type || entity?.peer?.type || entity?.subtype || '').trim();
  if (raw && raw !== '地点') return raw;
  if (entity?.livingAreaRole === 'small') return '小生活带/街区';
  if (entity?.livingAreaRole === 'large') return '大生活带';
  if (entity?.kind === 'station' || entity?.mapRole === 'station') return '车站';
  if (entity?.kind === 'facility') return '复合设施/场馆';
  return '场所';
}

/**
 * Builds a zero-long-prose spatial directory adaptor over any Living Japan `catalog`
 * (National/Capital Metro Overture packs, `standalone-board`, `board-addon`, or 19 independent boards).
 */
export async function buildSpatialAnchorCatalog(catalog, { data = {}, rawHintText = '' } = {}) {
  if (!catalog || typeof catalog.browsePage !== 'function') {
    throw new Error('当前地图目录尚未就绪，请稍后再试。');
  }
  if (typeof catalog.loadIndex === 'function') {
    await catalog.loadIndex();
  }

  const rootId = catalog.navigationRoot || 'navigation:root';
  const isBoardRoot = rootId === 'board:root';
  const areaEntries = [];
  const seenAreaEntityIds = new Set();

  const isRegionAvailable = node => {
    if (!node || typeof catalog.availability !== 'function') return true;
    if (Array.isArray(node.regionCodes) && node.regionCodes.length) {
      return node.regionCodes.some(code => catalog.availability(code)?.available !== false);
    }
    if (!node.regionCode) return true;
    const avail = catalog.availability(node.regionCode);
    return avail?.available !== false;
  };

  async function safeBrowseItems(nodeId, limit = 260) {
    try {
      const res = await catalog.browsePage(nodeId, { limit });
      return Array.isArray(res?.items) ? [...res.items] : [];
    } catch {
      return [];
    }
  }

  function registerLargeArea(record) {
    const keyId = `${record.kind}:${record.entity?.id || record.label}`;
    if (seenAreaEntityIds.has(keyId) || priorityRoots.has(record.entity?.id)) return;
    seenAreaEntityIds.add(keyId);
    const code = `A${String(areaEntries.length + 1).padStart(2, '0')}`;
    areaEntries.push({ code, ...record });
  }

  const priorityRoots = new Set();
  for (const scope of stageScopeGroup(data.fictionalStages, catalog).scopes) {
    for (const area of await stageScopeAreas(scope, catalog)) {
      registerLargeArea(area);
      priorityRoots.add(area.entity.id);
    }
  }
  if (isBoardRoot) {
    const topItems = (await safeBrowseItems(rootId, 260)).filter(n => n && n.id !== rootId);
    const topContainers = topItems.filter(n => n.hasChildren || Number(n.childCount) > 0);
    if (topContainers.length > 0 && topContainers.length <= 6) {
      const expandedSecondLevel = [];
      for (const top of topContainers) {
        const l1 = await safeBrowseItems(top.id, 260);
        const subContainers = l1.filter(c => c.hasChildren || Number(c.childCount) > 0);
        if (subContainers.length >= 2) {
          for (const sub of subContainers) {
            expandedSecondLevel.push({ top, sub });
          }
        } else {
          expandedSecondLevel.push({ top: null, sub: top });
        }
      }
      for (const { top, sub } of expandedSecondLevel) {
        const label = [top ? cleanName(top) : '', cleanName(sub)].filter(Boolean).join('·');
        registerLargeArea({
          kind: 'board_folder',
          entity: sub,
          label,
          approxCount: Math.max(1, Number(sub.childCount) || 1),
          hint: shortSummaryHint(sub),
        });
      }
    } else if (topContainers.length > 0) {
      for (const top of topContainers) {
        registerLargeArea({
          kind: 'board_folder',
          entity: top,
          label: cleanName(top),
          approxCount: Math.max(1, Number(top.childCount) || 1),
          hint: shortSummaryHint(top),
        });
      }
    }
    const directRootLeaves = topItems.filter(n => !n.hasChildren && !(Number(n.childCount) > 0));
    if (directRootLeaves.length) {
      registerLargeArea({
        kind: 'flat_bucket',
        entity: { id: rootId, name: cleanName({ name: catalog.regions?.()?.[0]?.name || '当前舞台' }), isAdministrative: true },
        label: catalog.regions?.()?.[0]?.name || '当前舞台直属区域',
        directLeaves: directRootLeaves,
        approxCount: directRootLeaves.length,
        hint: '',
      });
    }
  } else {
    // National / Capital Metro / standalone-board / region-pack traversal (batched concurrent BFS, limit 64 avoids reserve-point hydration bloat)
    const leafJurisdictions = [];
    const nonAdminTopContainers = [];
    let frontier = await safeBrowseItems(rootId, 260);
    const visitedAdmin = new Set([rootId]);

    while (frontier.length) {
      const nextFrontier = [];
      const toExpand = [];

      for (const node of frontier) {
        if (!node?.id || visitedAdmin.has(node.id)) continue;
        visitedAdmin.add(node.id);
        if (!isRegionAvailable(node)) continue;

        if (!isAdminDirectoryNode(node) || node.id === catalog.unassignedId) {
          if (node.hasChildren || Number(node.childCount) > 0) {
            nonAdminTopContainers.push(node);
          }
          continue;
        }
        if (!node.hasChildren && !(Number(node.childCount) > 0)) continue;
        toExpand.push(node);
      }

      for (let offset = 0; offset < toExpand.length; offset += 16) {
        const chunk = toExpand.slice(offset, offset + 16);
        const fetched = await Promise.all(chunk.map(async node => ({
          node,
          children: await safeBrowseItems(node.id, 64),
        })));
        for (const { node, children } of fetched) {
          if (!children.length) continue;
          const adminKids = children.filter(c => isAdminDirectoryNode(c) && c.id !== catalog.unassignedId);
          const spatialKids = children.filter(c => !isAdminDirectoryNode(c));
          for (const ak of adminKids) {
            if (isRegionAvailable(ak) && (ak.hasChildren || Number(ak.childCount) > 0)) {
              nextFrontier.push(ak);
            }
          }
          if (spatialKids.length) {
            leafJurisdictions.push({ jurisdiction: node, spatialKids });
          }
        }
      }

      frontier = nextFrontier;
    }

    for (const { jurisdiction, spatialKids } of leafJurisdictions) {
      const adminSegs = adminPrefixSegments(jurisdiction, data);
      if (!adminSegs.length) appendUniqueSegment(adminSegs, cleanName(jurisdiction));
      const adminPrefix = adminSegs.join('·');

      const largeAreas = spatialKids.filter(n => n.livingAreaRole === 'large');
      const directSubzones = spatialKids.filter(n => n.livingAreaRole !== 'large' && (n.livingAreaRole === 'small' || n.hasChildren || Number(n.childCount) > 0));
      const directLeaves = spatialKids.filter(n => n.livingAreaRole !== 'large' && n.livingAreaRole !== 'small' && !n.hasChildren && !(Number(n.childCount) > 0));

      for (const large of largeAreas) {
        const label = [adminPrefix, cleanName(large)].filter(Boolean).join('·');
        registerLargeArea({
          kind: 'large_area',
          entity: large,
          jurisdiction,
          adminPrefix,
          label,
          approxCount: Math.max(1, Number(large.childCount) || 1),
          hint: shortSummaryHint(large),
        });
      }

      if (!largeAreas.length && (directSubzones.length || directLeaves.length)) {
        registerLargeArea({
          kind: 'municipality_bucket',
          entity: jurisdiction,
          jurisdiction,
          adminPrefix,
          label: adminPrefix || cleanName(jurisdiction),
          directSubzones,
          directLeaves,
          lazyJurisdictionId: !directSubzones.length ? jurisdiction.id : null,
          approxCount: directSubzones.reduce((sum, s) => sum + Math.max(1, Number(s.childCount) || 1), 0) + Math.max(directLeaves.length, Number(jurisdiction.childCount) || 0),
          hint: directSubzones.slice(0, 4).map(cleanName).filter(Boolean).join('、'),
        });
      } else if (largeAreas.length && directSubzones.length) {
        registerLargeArea({
          kind: 'municipality_supplement',
          entity: jurisdiction,
          jurisdiction,
          adminPrefix,
          label: `${adminPrefix}·直属与补充街区`,
          directSubzones,
          directLeaves: [],
          approxCount: directSubzones.reduce((sum, s) => sum + Math.max(1, Number(s.childCount) || 1), 0),
          hint: directSubzones.slice(0, 4).map(cleanName).filter(Boolean).join('、'),
        });
      }
    }

    // Include standalone-board unassigned / custom root folders if populated
    if (catalog.unassignedId && !visitedAdmin.has(catalog.unassignedId)) {
      const unassignedKids = await safeBrowseItems(catalog.unassignedId, 200);
      if (unassignedKids.length) {
        nonAdminTopContainers.push({
          id: catalog.unassignedId,
          name: '独立舞台区域',
          childCount: unassignedKids.length,
          hasChildren: true,
        });
      }
    }
    for (const container of nonAdminTopContainers) {
      const kids = await safeBrowseItems(container.id, 200);
      if (!kids.length) continue;
      const subFolders = kids.filter(k => k.hasChildren || Number(k.childCount) > 0);
      if (container.id === catalog.unassignedId && subFolders.length) {
        for (const sf of subFolders) {
          registerLargeArea({
            kind: 'standalone_folder',
            entity: sf,
            label: cleanName(sf),
            approxCount: Math.max(1, Number(sf.childCount) || 1),
            hint: shortSummaryHint(sf),
          });
        }
        const loose = kids.filter(k => !k.hasChildren && !(Number(k.childCount) > 0));
        if (loose.length) {
          registerLargeArea({
            kind: 'flat_bucket',
            entity: container,
            label: cleanName(container),
            directLeaves: loose,
            approxCount: loose.length,
            hint: '',
          });
        }
      } else {
        registerLargeArea({
          kind: 'standalone_folder',
          entity: container,
          label: cleanName(container),
          approxCount: Math.max(1, kids.length),
          hint: shortSummaryHint(container),
        });
      }
    }
  }

  const areaByCode = new Map(areaEntries.map(a => [a.code, a]));
  const subzoneCache = new Map();

  async function inspectAreaSubzones(areaCode) {
    const normalizedCode = String(areaCode || '').trim().toUpperCase();
    if (subzoneCache.has(normalizedCode)) return subzoneCache.get(normalizedCode);
    const area = areaByCode.get(normalizedCode);
    if (!area) return null;

    let subzoneEntities = [];
    let looseLeaves = [];

    if (area.kind === 'municipality_bucket' || area.kind === 'municipality_supplement') {
      subzoneEntities = [...(area.directSubzones || [])];
      if (area.lazyJurisdictionId) {
        const fresh = await safeBrowseItems(area.lazyJurisdictionId, 160);
        looseLeaves = fresh.filter(n => !isAdminDirectoryNode(n) && n.livingAreaRole !== 'large' && n.livingAreaRole !== 'small' && !n.hasChildren);
      } else {
        looseLeaves = [...(area.directLeaves || [])];
      }
    } else if (area.kind === 'flat_bucket') {
      looseLeaves = [...(area.directLeaves || [])];
    } else {
      const children = await safeBrowseItems(area.entity.id, 300);
      for (const child of children) {
        if (child.livingAreaRole === 'small' || child.hasChildren || Number(child.childCount) > 0) {
          // Wait: in Overture, a complex building (`kind === 'facility'`) directly under a large area without a small area is rare,
          // while under a small area `facility` has tenants. Treat `livingAreaRole === 'small'` or non-facility containers as subzones!
          const isSubzoneContainer = child.livingAreaRole === 'small'
            || isValidHomeGeographicAnchor(child)
            || (isBoardRoot && (child.hasChildren || Number(child.childCount) > 0))
            || (area.kind === 'standalone_folder' && (child.hasChildren || Number(child.childCount) > 0));
          if (isSubzoneContainer) subzoneEntities.push(child);
          else looseLeaves.push(child);
        } else {
          looseLeaves.push(child);
        }
      }
    }

    const subzones = [];
    for (const sub of subzoneEntities) {
      const pathLabel = await buildStandardAnchorPath(sub, { catalog, data });
      const count = Math.max(1, Number(sub.childCount) || 1);
      subzones.push({
        entity: sub,
        areaCode: area.code,
        areaLabel: area.label,
        label: pathLabel || [area.adminPrefix, cleanName(sub)].filter(Boolean).join('·'),
        pointCount: count,
        directLeaves: null,
      });
    }

    if (looseLeaves.length || !subzones.length) {
      const selfPath = await buildStandardAnchorPath(area.entity, { catalog, data });
      subzones.push({
        entity: area.entity,
        areaCode: area.code,
        areaLabel: area.label,
        label: selfPath || area.label,
        pointCount: Math.max(1, looseLeaves.length),
        directLeaves: looseLeaves,
      });
    }

    const totalPoints = subzoneEntities.reduce((sum, s) => sum + Math.max(1, Number(s.childCount) || 1), 0) + looseLeaves.length;
    const info = {
      area,
      subzones,
      totalPoints,
      exceedsThreshold: totalPoints > SUBZONE_INTERMEDIATE_THRESHOLD && subzones.length > 1,
    };
    subzoneCache.set(normalizedCode, info);
    return info;
  }

  function formatHop1CatalogText() {
    return areaEntries.map(area => {
      const stage = area.stageTitle ? '【优先舞台·' + area.stageTitle + '】' : '';
      const extra = area.hint ? `（${area.hint}）` : '';
      return `${area.code} | ${stage}${area.label}${extra}`;
    }).join('\n');
  }

  async function prepareIntermediateSubzoneCatalog(megaAreaCodes = []) {
    const bEntries = [];
    const bByCode = new Map();
    let seq = 1;
    for (const code of megaAreaCodes) {
      const info = await inspectAreaSubzones(code);
      if (!info) continue;
      for (const sub of info.subzones) {
        const bCode = `B${String(seq++).padStart(2, '0')}`;
        const entry = { bCode, ...sub };
        bEntries.push(entry);
        bByCode.set(bCode, entry);
      }
    }
    const text = bEntries.map(b =>
      `${b.bCode} | ${b.label}（所属 ${b.areaCode} · 约 ${b.pointCount} 处）`
    ).join('\n');
    return { bEntries, bByCode, text };
  }

  async function prepareHop2Directory(selectedSubzones = [], { perSubzoneVenueLimit = 32 } = {}) {
    const nodeByCode = new Map();
    const sections = [];
    const foldedHint = foldKey(rawHintText);
    let bSeq = 1;
    let pSeq = 1;

    for (const sub of selectedSubzones) {
      const bCode = `B${String(bSeq++).padStart(2, '0')}`;
      const subPath = sub.label || await buildStandardAnchorPath(sub.entity, { catalog, data });
      nodeByCode.set(bCode, {
        code: bCode,
        kind: 'subzone',
        entity: sub.entity,
        parentSubzone: sub.entity,
        standardPath: subPath,
      });

      let venues = Array.isArray(sub.directLeaves)
        ? sub.directLeaves
        : await safeBrowseItems(sub.entity.id, Math.max(perSubzoneVenueLimit * 3, 96));
      venues = venues.filter(v => v && (areaByCode.get(sub.areaCode)?.singleStageVenue || v.id !== sub.entity.id) && !isStreetCornerReserveEntity(v));

      // Prioritize places explicitly mentioned in the character card / worldbook / feedback, then keep catalog rank order
      if (foldedHint && venues.length > perSubzoneVenueLimit) {
        const matched = [];
        const rest = [];
        for (const v of venues) {
          const vk = foldKey(cleanName(v));
          if (vk && vk.length >= 2 && foldedHint.includes(vk)) matched.push(v);
          else rest.push(v);
        }
        venues = [...matched, ...rest];
      }

      venues.sort((a,b) => Number(!!b.fictionalStageBoost) - Number(!!a.fictionalStageBoost));
      const chosenVenues = venues.slice(0, perSubzoneVenueLimit);
      const lines = [`[${bCode}] ${subPath} | 小生活带/街区（可作住处与街区锚点）`];

      for (const venue of chosenVenues) {
        const pCode = `P${String(pSeq++).padStart(3, '0')}`;
        nodeByCode.set(pCode, {
          code: pCode,
          kind: 'venue',
          entity: venue,
          parentSubzone: sub.entity,
          standardPath: '',
        });
        const catLabel = placeCategoryShortLabel(venue);
        lines.push(`  - ${pCode} | ${cleanName(venue)} | ${catLabel}`);
      }
      sections.push(lines.join('\n'));
    }

    return {
      nodeByCode,
      text: sections.join('\n\n'),
    };
  }

  return {
    areaEntries,
    areaByCode,
    formatHop1CatalogText,
    inspectAreaSubzones,
    prepareIntermediateSubzoneCatalog,
    prepareHop2Directory,
  };
}
