import { estimateEntryTokens } from './cast-character-reader.js';
import { stageScopeGroup, stageScopeAreas } from './cast-anchor-stage-priority.js';
import { collectAnchorVenueRows, readAnchorDirectoryChildren, isAdminDirectoryNode, isStreetCornerReserveEntity } from './cast-anchor-venue-rows.js';
export { collectAnchorVenueRows, readAnchorDirectoryChildren, isAdminDirectoryNode, isStreetCornerReserveEntity };
import { canonicalPlaceTypeNode, resolveCanonicalTypeId } from './place-taxonomy-v3.js';
import { placeIntroduction } from './place-metadata.js';
import { anchorAreaDirectoryPath, formatAnchorAreaTree, formatAnchorDirectoryTree } from './cast-anchor-directory-tree.js';
import { selectAnchorDirectoryRows } from './cast-anchor-directory-selection.js';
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

export function shortSummaryHint(entity, maxChars = 84, data) {
  const raw = String((data ? placeIntroduction(entity,data) : entity?.summary) || entity?.shortSummary || entity?.introduction || '').replace(/\s+/gu, ' ').trim();
  if (!raw) return '';
  return raw.length > maxChars ? `${raw.slice(0, maxChars - 1)}…` : raw;
}

export function placeDirectoryType(entity) {
  const ids = [entity?.typeId,entity?.materialTypeId,entity?.classificationId,...(entity?.typePathIds || []).slice().reverse(),entity?.peer?.materialTypeId];
  for (const id of ids) {
    const type = id && canonicalPlaceTypeNode(resolveCanonicalTypeId(id));
    if (type?.isLeaf) return {category:type.name,sector:type.id.split('.').slice(0,2).join('.')};
  }
  const raw = String(entity?.displayType || entity?.type || entity?.peer?.type || entity?.subtype || '').trim();
  let category = raw;
  if (!raw || raw==='地点') {
    if (entity?.livingAreaRole === 'small') category = '小生活带/街区';
    else if (entity?.livingAreaRole === 'large') category = '大生活带';
    else if (entity?.kind === 'station' || entity?.mapRole === 'station') category = '车站';
    else if (entity?.kind === 'facility') category = '复合设施/场馆';
    else category = '场所';
  }
  return {category,sector:category};
}
export function placeCategoryShortLabel(entity) {
  return placeDirectoryType(entity).category;
}

export function spatialChildGroups(children) {
  const subzones = [], loose = [];
  for (const child of children) {
    if (!child || isAdminDirectoryNode(child) || child.livingAreaRole === 'large') continue;
    const container = child.hasChildren || Number(child.childCount) > 0;
    const venue = child.canonicalPlace || ['poi','station','facility','building','floor','facility_section','named_place'].includes(child.kind);
    const district = child.livingAreaRole === 'small' || (container && !venue && isValidHomeGeographicAnchor(child));
    (district ? subzones : loose).push(child);
  }
  return {subzones,loose};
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
    const topItems = (await readAnchorDirectoryChildren(catalog,rootId)).filter(n => n.id !== rootId);
    const topContainers = topItems.filter(n => n.hasChildren || Number(n.childCount) > 0);
    if (topContainers.length > 0 && topContainers.length <= 6) {
      const expandedSecondLevel = [];
      for (const top of topContainers) {
        const l1 = await readAnchorDirectoryChildren(catalog,top.id);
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
    // The automatic planner needs every administrative branch and large area; individual venue details wait for a selection.
    const leafJurisdictions = [];
    const nonAdminTopContainers = [];
    let frontier = await readAnchorDirectoryChildren(catalog,rootId,{anchorStructureOnly:true});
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
          children: await readAnchorDirectoryChildren(catalog,node.id,{anchorStructureOnly:true}),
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
            const containers=spatialKids.filter(c=>c.livingAreaRole || c.hasChildren || c.childCount>0);
            const leaf=spatialKids.find(c=>!c.livingAreaRole && !c.hasChildren && !(c.childCount>0));
            leafJurisdictions.push({jurisdiction:node, spatialKids:leaf ? [...containers,leaf] : containers});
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
      const {subzones:directSubzones, loose:directLeaves} = spatialChildGroups(spatialKids);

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
          lazyJurisdictionId: jurisdiction.id,
          approxCount: directSubzones.reduce((sum, s) => sum + Math.max(1, Number(s.childCount) || 1), 0) + Math.max(directLeaves.length, Number(jurisdiction.childCount) || 0),
          hint: directSubzones.slice(0, 4).map(cleanName).filter(Boolean).join('、'),
        });
      } else if (largeAreas.length && (directSubzones.length || directLeaves.length)) {
        registerLargeArea({
          kind: 'municipality_supplement',
          entity: jurisdiction,
          jurisdiction,
          adminPrefix,
          label: `${adminPrefix}·直属与补充街区`,
          directSubzones,
          directLeaves,
          lazyJurisdictionId: jurisdiction.id,
          approxCount: directSubzones.reduce((sum, s) => sum + Math.max(1, Number(s.childCount) || 1), directLeaves.length),
          hint: directSubzones.slice(0, 4).map(cleanName).filter(Boolean).join('、'),
        });
      }
    }

    // Include standalone-board unassigned / custom root folders if populated
    if (catalog.unassignedId && !visitedAdmin.has(catalog.unassignedId)) {
      const unassignedKids = await readAnchorDirectoryChildren(catalog,catalog.unassignedId);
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
      const kids = await readAnchorDirectoryChildren(catalog,container.id);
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
      const local = spatialChildGroups(await readAnchorDirectoryChildren(catalog,area.entity.id));
      subzoneEntities = local.subzones;
      looseLeaves = local.loose;
    } else if (area.kind === 'flat_bucket') {
      looseLeaves = [...(area.directLeaves || [])];
    } else {
      const children = await readAnchorDirectoryChildren(catalog,area.entity.id);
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
    return formatAnchorAreaTree(areaEntries);
  }

  async function prepareHop2Directory(selectedSubzones = [], { hintText = rawHintText, maxTokenBudget } = {}) {
    const picks = new Map();
    for (const sub of selectedSubzones) {
      const area = areaByCode.get(sub.areaCode);
      if (!area) continue;
      if (!picks.has(area)) picks.set(area,{...area,directoryChildren:[]});
      picks.get(area).directoryChildren.push(...(sub.directLeaves ?? [sub.entity]));
    }
    if (!picks.size) return {nodeByCode:new Map(),text:''};
    return buildHybridAreaDrilldownDirectory(catalog,[...picks.values()],{data,hintText,maxTokenBudget});
  }

  return {areaEntries,areaByCode,formatHop1CatalogText,inspectAreaSubzones,prepareHop2Directory};
}

function preferredLocation(group,row,prior) {
  if (!prior) return true;
  const refScore = (candidate,owner) => {
    const direct = candidate.parents.at(-1)?.id || owner.node.entity.id;
    const v = candidate.entity;
    if (v.related?.some(edge=>edge.kind==='within' && edge.membershipKind==='facility_member' && edge.id===direct)) return 3;
    if (v.parentId===direct) return 2;
    return Number(Boolean(v.related?.some(edge=>edge.kind==='within' && edge.id===direct) ||
      v.parents?.some(ref=>(ref?.id ?? ref)===direct)));
  };
  const delta = refScore(row,group)-refScore(prior.row,prior.group) || row.parents.length-prior.row.parents.length ||
    Number(prior.group.direct)-Number(group.direct) || Number(group.stage)-Number(prior.group.stage);
  if (delta) return delta>0;
  return group.node.entity.id < prior.group.node.entity.id;
}

function appendDirectoryVenues(lines, depth, group, rank, registerVenue) {
  const tree = new Map();
  for (const row of group.rows.filter(row=>rank.has(row)).sort((a,b)=>rank.get(a)-rank.get(b))) {
    let children = tree;
    for (const entity of [...row.parents,row.entity]) {
      const key = entity.id || cleanName(entity);
      if (!children.has(key)) children.set(key,{entity,children:new Map()});
      const branch = children.get(key);
      if (entity === row.entity) branch.row = row;
      children = branch.children;
    }
  }
  function write(branches, level) {
    const indent = '  '.repeat(level);
    for (const branch of branches.values()) {
      const row = branch.row;
      const code = row ? '['+registerVenue(group,row)+'] ' : '';
      const details = row ? [row.category,row.summary].filter(Boolean).join('｜') : '';
      lines.push(indent + '· ' + code + cleanName(branch.entity) + (details ? '（'+details+'）' : ''));
      write(branch.children,level+1);
    }
  }
  write(tree,depth);
}

export async function buildHybridAreaDrilldownDirectory(catalog, selectedAreas = [], {
  data = {}, hintText = '', maxTokenBudget,
} = {}) {
  if (!catalog || typeof catalog.browsePage !== 'function') throw new Error('当前地图目录尚未就绪。');
  if (!selectedAreas.length) throw new Error('请先勾选至少 1 个要下钻的大生活带。');
  const seenRoots = new Set();
  const areas = [...selectedAreas].sort((a,b)=>Number(!!b.stageTitle)-Number(!!a.stageTitle)).filter(area=>{
    const id = area.entity?.id || area.areaKey;
    if (!id || seenRoots.has(id) || catalog.isPlaceHidden?.(id) || isStreetCornerReserveEntity(area.entity)) return false;
    seenRoots.add(id);
    return true;
  });
  const nodeByCode = new Map(), legacyNodes = [];
  const sections = [], groups = [], entities = new Set(seenRoots);
  let sSeq = 1, pSeq = 1;
  function registerNode(node) {
    node.code = node.kind === 'venue' ? 'P'+String(pSeq++).padStart(3,'0') : 'S'+String(sSeq++).padStart(2,'0');
    nodeByCode.set(node.code,node);
    return node.code;
  }
  let summaryVenueCount = 0, compactVenueCount = 0;
  for (const area of areas) {
    const path = await buildStandardAnchorPath(area.entity,{catalog,data}) || area.label || '';
    const isVenue = area.singleStageVenue || !area.entity.livingAreaRole &&
      ['poi','station','facility','building','floor','facility_section','named_place'].includes(area.entity.kind);
    const root = {kind:isVenue ? 'venue' : 'subzone',entity:area.entity,parentSubzone:area.entity,standardPath:path};
    const summary = shortSummaryHint(area.entity,88,data) || area.summary || '';
    const name = path.endsWith(area.label) ? path : area.label || path;
    if (path === cleanName(area.entity) && name.endsWith('·'+path)) root.standardPath = name;
    const section = {path:anchorAreaDirectoryPath(area,name),summary,groups:[]};
    sections.push(section);
    let children;
    if (area.directoryChildren) children = area.directoryChildren;
    else if (area.kind === 'flat_bucket') children = area.directLeaves || [];
    else if (area.kind === 'municipality_bucket' || area.kind === 'municipality_supplement') {
      children = area.lazyJurisdictionId ? await readAnchorDirectoryChildren(catalog,area.lazyJurisdictionId) :
        [...(area.directSubzones || []),...(area.directLeaves || [])];
    } else children = await readAnchorDirectoryChildren(catalog,area.entity.id);
    const {subzones,loose} = spatialChildGroups(children);
    const addGroup = (node, direct, directLeaves, legacy = true)=>{
      const group = {areaKey:area.areaKey || area.entity.id, stage:!!area.stageTitle, node, direct, directLeaves, rows:[]};
      if (legacy) legacyNodes.push(node);
      section.groups.push(group);
      groups.push(group);
    };
    for (const sub of subzones) {
      if (catalog.isPlaceHidden?.(sub.id) || isStreetCornerReserveEntity(sub) || entities.has(sub.id)) continue;
      entities.add(sub.id);
      const subPath = await buildStandardAnchorPath(sub,{catalog,data});
      const standardPath = !subPath || subPath === cleanName(sub) ? [area.adminPrefix,cleanName(sub)].filter(Boolean).join('·') : subPath;
      const node = {kind:'subzone',entity:sub,parentSubzone:sub,standardPath};
      addGroup(node,false,null);
    }
    const hadDirectGroup = loose.length > 0 || !section.groups.length;
    const hasOtherMembers = area.entity.related?.some(edge=>edge.kind==='contains') ||
      area.entity.canonicalPlace && ['facility','station'].includes(area.entity.kind);
    if (hadDirectGroup || isVenue) {
      section.getCode = () => registerNode(root);
    }
    if (hadDirectGroup || hasOtherMembers) addGroup(root,true,loose,hadDirectGroup);
    if (isVenue) {
      section.category = placeCategoryShortLabel(area.entity);
      if (summary) summaryVenueCount++;
      else compactVenueCount++;
    }
  }
  const summaryLength = areas.length >= 4 ? 32 : 88;
  const owners = new Map();
  for (let offset=0; offset<groups.length; offset+=8) {
    const batch = groups.slice(offset,offset+8);
    const batches = await Promise.all(batch.map(g=>collectAnchorVenueRows(catalog,g.node.entity,{directLeaves:g.directLeaves,subzoneIds:entities})));
    for (const [index,records] of batches.entries()) {
      for (const record of records) {
        const entity = record.entity, name = cleanName(entity);
        if (!name || entities.has(entity.id)) continue;
        const row = {...record,name,...placeDirectoryType(entity),summary:shortSummaryHint(entity,summaryLength,data)};
        batch[index].rows.push(row);
        const group = batch[index];
        if (preferredLocation(group,row,owners.get(entity.id))) owners.set(entity.id,{group,row});
      }
    }
  }
  for (const group of groups) group.rows = group.rows.filter(row=>owners.get(row.entity.id).row===row);
  const selected = selectAnchorDirectoryRows(groups,{hintText,maxTokenBudget,areaCount:areas.length});
  const rank = new Map(Array.from(selected,(row,i)=>[row,i]));
  function registerVenue(group,row) {
    const segments = String(group.node.standardPath || '').split('·').filter(Boolean);
    for (const parent of row.parents) appendUniqueSegment(segments,cleanName(parent));
    appendUniqueSegment(segments,row.name);
    const code = registerNode({kind:'venue',entity:row.entity,parentSubzone:group.node.entity,standardPath:segments.join('·')});
    if (row.summary) summaryVenueCount++;
    else compactVenueCount++;
    return code;
  }
  for (const section of sections) {
    section.appendChildren = (lines,depth) => {
      for (const group of section.groups) {
        if (!group.direct) {
          const summary = shortSummaryHint(group.node.entity,summaryLength,data);
          lines.push('  '.repeat(depth)+'· ['+registerNode(group.node)+'] '+cleanName(group.node.entity)+(summary ? '（'+summary+'）' : ''));
        }
        appendDirectoryVenues(lines,depth+(group.direct ? 0 : 1),group,rank,registerVenue);
      }
    };
  }
  const text = formatAnchorDirectoryTree(sections);
  const legacyAreaCodes = new Map(legacyNodes.map((node,i)=>['B'+String(i+1).padStart(2,'0'),node.code]));
  return {text,nodeByCode,legacyAreaCodes,stats:{areaCount:areas.length, subzoneCount:sSeq-1,
    summaryVenueCount,compactVenueCount,estTokens:estimateEntryTokens(text)}};
}
