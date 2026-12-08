// Phase 2 Step 2A: Character Permanent Anchor Planner (src/cast-anchor-planner.js)
// - Verbatim character-for-character locked prompts (Hop 1, Adaptive Subzone Hop for >150-point mega areas, Hop 2) & [角色常驻活动据点] template.
// - Zero-long-prose spatial directory builder compatible with national/metro packs, standalone-board, board-addon, and 19 independent boards.
// - <time_loc>-caliber concise standard path resolution + automatic promotion when Home mistakenly picks a single shop or park.
// - Optional active {{user}} persona inclusion + plain-Chinese natural language feedback re-run.
// - In-place top write (Before Char Defs, order: 5, constant: true, excludeRecursion: true, preventRecursion: true) to character's bound primary worldbook,
//   auto-creating and binding a dedicated character-named worldbook when unbound (never writing to global or companion worldbook).

import {
  ANCHOR_ENTRY_COMMENT,
  estimateEntryTokens,
  isContainerCardName,
  isInternalLivingJapanEntry,
  readActiveCastCharacters,
  resolveCharacterPrimaryWorldbookName,
} from './cast-character-reader.js';
import { companionWorldbookTitle } from './companion-worldbook.js';
import { isLivingArea } from './living-area-map.js';
import { isSpatialPlace, placeAdministrativeIdentity } from './place-admin-context.js';
import { resolveSpatialParentChain, surfaceNameOf } from './place-surface-names.js';
import { foldSmartKey } from './smart-name-folding.js';
import { sendSubApiRequest } from './sub-api-client.js';

export const SUBZONE_INTERMEDIATE_THRESHOLD = 150;

export const LOCKED_ANCHOR_HOP1_PROMPT = [
  '你是角色生活空间规划助手。请阅读下方的【角色卡与世界书资料】和【当前可用地区大生活带目录】，识别本卡需要追踪的核心登场角色（忽略纯背景路人；如果主卡名称本身是“旁白/模拟器/群像舞台”这类非人物容器，请忽略容器名，只提取故事里实际登场的核心人物），为每名角色规划日常活动大区。',
  '',
  '规则：',
  '1. 原设优先：如果资料里已经明确写明某角色居住、上学、工作或常去的真实日本街区与店铺，优先在目录里匹配对应的大生活带；如果原设明确锁定的城市不在当前目录内，在 `WARN:` 行如实说明，不要强行乱配。',
  '2. 人设契合：原设没有指定具体地名时，结合角色的年龄身份、经济条件（租房居住档次）、上学上班合理距离和兴趣爱好，从目录里挑选 1～3 个最合适的大生活带编号（涵盖居住、上学或工作、休闲方向；生活圈集中的角色选 1～2 个就可以）。',
  '3. 严格按下面的纯文本块格式输出，只填目录里真实存在的编号，使用干净平实的现代白话，不要写多余解释：',
  '',
  'WARN: 无（如果有跨地区冲突就写具体说明）',
  '=== CHAR ===',
  '角色全名: ',
  '画像提炼: （30字内概括身份、居住经济档次、日常作息和核心爱好，并注明原设有没有指定具体地名）',
  '候选大带: A01, A05',
  '=== END ===',
].join('\n');

export const LOCKED_ANCHOR_SUBZONE_PROMPT = [
  '候选大生活带下辖点位比较多，请先根据【角色画像提炼】和下方【超大带下属小生活带目录】，为对应角色缩小范围，挑选 1～3 个最合适的小生活带编号（只填真实存在的 B 编号，不要写多余解释）：',
  '',
  '=== SUBZONE ===',
  '角色全名: ',
  '候选小带: B02, B07',
  '=== END ===',
].join('\n');

export const LOCKED_ANCHOR_HOP2_PROMPT = [
  '请根据【角色画像提炼】和下方展开的【候选区域小生活带及下辖地点目录】，为每名角色绑定日常常驻据点。',
  '',
  '选址颗粒度规则：',
  '1. 住处（必填 1 处）：普通民宅公寓不在单店库内，必须选择最符合角色居住档次的【小生活带、住宅街或车站周边】编号作为地理锚点，并在备注里用 12 字内写明建筑居住形态（如“离车站步行八分钟的木造公寓”），严禁把住处绑进商铺、餐馆或公园单店节点。',
  '2. 学校或工作（选填 0～1 处，没有固定单位可填“无”）：如果目录里有完全吻合的实名高校、场馆或角色打工的具体店铺，直接选该【具体点位】编号；如果是普通架空公司或虚构学校，选择所在【小生活带、办公街区或最近车站】编号并备注单位形态。',
  '3. 常去处（必填 1～2 处）：角色下班放学或休息日常去的场所（如咖啡馆、食堂酒场、书店、商业设施、公园、商店街等），优先选择【具体单店或场馆】编号，并在备注里用 12 字内写明平时去做什么。',
  '4. 原设已经点名的具体街区或店铺如果在目录里存在，必须优先命中。',
  '5. 语言要求：备注统一使用干净平实的现代标准白话，禁用文言字词（如“栖身”“寻觅”“距站”“任职”）与方言土语（如“歇脚”“揣着”“琢磨”）。',
  '',
  '严格按下面的纯文本块格式输出（只填编号与简短备注，由系统自动还原标准路径）：',
  '',
  '=== ANCHOR ===',
  '角色全名: ',
  '住处: 节点编号 | 12字内居住形态备注',
  '学校或工作: 节点编号 | 12字内身份或单位备注（没有就填 无）',
  '常去1: 节点编号 | 12字内日常习惯备注',
  '常去2: 节点编号 | 12字内日常习惯备注（没有就填 无）',
  '=== END ===',
].join('\n');

export const LOCKED_ANCHOR_WORLDBOOK_HEADER = [
  '[角色常驻活动据点]',
  '下面是各角色日常居住、上学上班与平时常去的标准地理锚点（括号里是场所形态和习惯补充；输出 `<ljworld_cast>` 地点路径时，只填括号前面的标准路径）：',
].join('\n');

const ADMIN_KINDS = new Set(['prefecture', 'city', 'ward', 'special_ward', 'town', 'village']);
const PARK_OR_VENUE_RE = /(?:公园|庭园|动物园|植物园|游乐园|水族馆|美术馆|博物馆|神社|寺院|寺庙|教堂|医院|诊所|酒店|旅馆|餐厅|食堂|酒场|居酒屋|拉面|咖啡|茶屋|甜品|书店|百货|商场|超市|便利店|药妆|电影院|剧场|游戏中心|卡拉OK|钱汤|温泉)/u;
const PARK_OR_SHOP_TYPE_ID_RE = /^(?:in\.(?!transport\.station)|ex\.(?:park-garden|nature-water|historic-sando|stalls-vendors))/i;
const RESIDENTIAL_AREA_HINT_RE = /(?:生活带|生活圈|住宅|街区|车站|站前|东口|西口|南口|北口|中央口|一带|周边|沿线|团地|下町|学园都市)/u;
const SCHOOL_KEYWORD_RE = /(?:大学|大学院|短期大学|高校|高中|中学|初中|小学|学园|学院|校区|专门学校|预备校|学生|在读|上学|上课|放学|部活|社团|图书馆看书|年级)/u;

function cleanName(entity) {
  return String(surfaceNameOf(entity) || entity?.name || entity?.label || '').trim();
}

function foldKey(value) {
  return foldSmartKey(String(value || '').trim(), { compactSpaces: true });
}

function appendUniqueSegment(segments, rawLabel) {
  const label = String(rawLabel || '').trim();
  if (!label) return;
  const k = foldKey(label);
  if (!k) return;
  const prev = segments.at(-1);
  if (prev && foldKey(prev) === k) return;
  if (segments.some(existing => foldKey(existing) === k)) return;
  segments.push(label);
}

function adminPrefixSegments(entity, data = {}) {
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

function isAdminDirectoryNode(node) {
  if (!node) return false;
  return Boolean(
    node.isNavigation
    || node.browseOnly
    || node.isAdministrative
    || node.type === '行政区'
    || ['navigation-region', 'country', 'prefecture', 'county', 'city', 'ward', 'special_ward', 'town', 'village', 'administrative'].includes(node.kind)
  );
}

function shortSummaryHint(entity, maxChars = 84) {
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

function placeCategoryShortLabel(entity) {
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
    if (seenAreaEntityIds.has(keyId)) return;
    seenAreaEntityIds.add(keyId);
    const code = `A${String(areaEntries.length + 1).padStart(2, '0')}`;
    areaEntries.push({ code, ...record });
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
      const extra = area.hint ? `（${area.hint}）` : '';
      return `${area.code} | ${area.label}${extra}`;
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
      venues = venues.filter(v => v && v.id !== sub.entity.id && !isStreetCornerReserveEntity(v));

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

function truncateMaterialField(label, value, maxChars = 6500) {
  const clean = String(value || '').trim();
  if (!clean) return '';
  const body = clean.length > maxChars ? `${clean.slice(0, maxChars)}…` : clean;
  return `${label}：\n${body}`;
}

export function assembleCharacterDossierText(castSnapshot, {
  includePersona = false,
  userFeedback = '',
  previousAnchors = null,
} = {}) {
  const parts = [];
  const cards = Array.isArray(castSnapshot?.cards) ? castSnapshot.cards : [];

  for (const card of cards) {
    const header = card.isContainer
      ? `### 容器主卡：${card.name || '未命名舞台'}（注意：此名称为非人物容器，请只提取下方设定中实际登场的核心人物）`
      : `### 角色卡：${card.name}`;
    const fields = [
      header,
      truncateMaterialField('角色描述', card.description, 6000),
      truncateMaterialField('性格特征', card.personality, 2500),
      truncateMaterialField('场景背景', card.scenario, 3000),
      truncateMaterialField('开场白参考', card.firstMessage, 2500),
    ].filter(Boolean);

    if (Array.isArray(card.constantEntries) && card.constantEntries.length) {
      const wbLines = card.constantEntries.slice(0, 18).map(e => {
        const title = e.comment ? `[${e.comment}] ` : '';
        const text = e.content.length > 1800 ? `${e.content.slice(0, 1800)}…` : e.content;
        return `${title}${text}`;
      });
      fields.push(`角色常驻世界书设定：\n${wbLines.join('\n---\n')}`);
    }
    parts.push(fields.join('\n\n'));
  }

  const persona = castSnapshot?.persona;
  if (includePersona && persona?.name && !isContainerCardName(persona.name)) {
    const pFields = [
      `### 当前登场玩家角色（{{user}}，需一并作为核心登场角色安排住处与常去处）：${persona.name}`,
      truncateMaterialField('玩家人设描述', persona.description, 4000),
    ].filter(Boolean);
    if (Array.isArray(persona.loreEntries) && persona.loreEntries.length) {
      const pWb = persona.loreEntries.slice(0, 12).map(e => {
        const title = e.comment ? `[${e.comment}] ` : '';
        const text = e.content.length > 1400 ? `${e.content.slice(0, 1400)}…` : e.content;
        return `${title}${text}`;
      });
      pFields.push(`玩家人设绑定世界书：\n${pWb.join('\n---\n')}`);
    }
    parts.push(pFields.join('\n\n'));
  }

  if (Array.isArray(previousAnchors) && previousAnchors.length) {
    parts.push(`### 上一版选址草稿（供按玩家意见调整参考）\n${buildAnchorWorldbookEntryText(previousAnchors)}`);
  }

  const cleanFeedback = String(userFeedback || '').trim();
  if (cleanFeedback) {
    parts.push(`### 玩家补充调整意见（本轮必须优先按此意见调整选址与备注）\n${cleanFeedback}`);
  }

  return parts.join('\n\n====================\n\n');
}

export function parseHop1Response(rawText, validAreaMap = new Map()) {
  const text = String(rawText || '').trim();
  let warn = '';
  const warnMatch = /^\s*WARN\s*[:：]\s*(.+)$/imu.exec(text);
  if (warnMatch) {
    const rawWarn = warnMatch[1].trim();
    if (rawWarn && !/^无(?:[（(].*[）)])?$/u.test(rawWarn)) {
      warn = rawWarn;
    }
  }

  const characters = [];
  const blockRe = /===\s*CHAR\s*===([\s\S]*?)===\s*END\s*===/giu;
  const fallbackCodes = [...validAreaMap.keys()].slice(0, 2);

  for (const match of text.matchAll(blockRe)) {
    const body = match[1] || '';
    let name = '';
    let profile = '';
    let rawCodes = '';
    for (const rawLine of body.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const mName = /^角色全名\s*[:：]\s*(.+)$/u.exec(line);
      if (mName) { name = mName[1].trim(); continue; }
      const mProf = /^画像提炼\s*[:：]\s*(.+)$/u.exec(line);
      if (mProf) { profile = mProf[1].trim(); continue; }
      const mCodes = /^候选大带\s*[:：]\s*(.+)$/u.exec(line);
      if (mCodes) { rawCodes = mCodes[1].trim(); continue; }
    }
    if (!name || isContainerCardName(name)) continue;
    const codes = [...new Set(
      (rawCodes.toUpperCase().match(/A\d+/g) || []).filter(code => !validAreaMap.size || validAreaMap.has(code))
    )].slice(0, 4);
    characters.push({
      name,
      profile,
      areaCodes: codes.length ? codes : fallbackCodes,
    });
  }

  return { warn, characters };
}

export function parseSubzoneHopResponse(rawText, validSubzoneMap = new Map()) {
  const text = String(rawText || '').trim();
  const selections = new Map();
  const blockRe = /===\s*SUBZONE\s*===([\s\S]*?)===\s*END\s*===/giu;

  for (const match of text.matchAll(blockRe)) {
    const body = match[1] || '';
    let name = '';
    let rawCodes = '';
    for (const rawLine of body.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const mName = /^角色全名\s*[:：]\s*(.+)$/u.exec(line);
      if (mName) { name = mName[1].trim(); continue; }
      const mCodes = /^候选小带\s*[:：]\s*(.+)$/u.exec(line);
      if (mCodes) { rawCodes = mCodes[1].trim(); continue; }
    }
    if (!name) continue;
    const codes = [...new Set(
      (rawCodes.toUpperCase().match(/B\d+/g) || []).filter(code => !validSubzoneMap.size || validSubzoneMap.has(code))
    )].slice(0, 4);
    if (codes.length) {
      selections.set(foldKey(name) || name, codes);
    }
  }

  return selections;
}

export function sanitizePlainNote(rawNote, maxLen = 18) {
  let note = String(rawNote ?? '')
    .trim()
    .replace(/^[（(]|[）)]$/gu, '')
    .replace(/[。.！!；;]+$/gu, '')
    .trim();
  if (!note || note === '无') return '';
  if (Array.from(note).length > maxLen) {
    note = Array.from(note).slice(0, maxLen).join('');
  }
  return note;
}

function parseAnchorSlotLine(rawValue) {
  const val = String(rawValue || '').trim();
  if (!val || /^无(?:[（(].*[）)])?$/u.test(val) || /^none$/i.test(val)) return null;
  const parts = val.split(/\s*[|｜丨]\s*/u);
  const codeMatch = /\b([ABP]\d+)\b/i.exec(parts[0] || '');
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
  const note = sanitizePlainNote(noteParts.join('，'));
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
  if (/^in\.education\b/i.test(typeId)) return '学校';
  if (SCHOOL_KEYWORD_RE.test(combined) && !/(?:教师|老师|教授|讲师|职员|校医|保安)/u.test(note)) {
    return '学校';
  }
  return '工作';
}

export async function parseHop2Response(rawText, validNodeMap = new Map(), {
  catalog = null,
  data = {},
  hop1Profiles = [],
} = {}) {
  const text = String(rawText || '').trim();
  const blockRe = /===\s*ANCHOR\s*===([\s\S]*?)===\s*END\s*===/giu;
  const profileByKey = new Map(hop1Profiles.map(c => [foldKey(c.name) || c.name, c]));
  const subzoneFallback = [...validNodeMap.values()].find(n => n.kind === 'subzone') || [...validNodeMap.values()][0] || null;
  const venueFallback = [...validNodeMap.values()].find(n => n.kind === 'venue') || subzoneFallback;

  const results = [];

  async function resolveSlot(slot, { isHome = false } = {}) {
    if (!slot) return null;
    const node = validNodeMap.get(slot.code) || (isHome ? subzoneFallback : null);
    if (!node?.entity) return null;

    let finalEntity = node.entity;
    let promotedFrom = '';
    if (isHome) {
      const promoted = await promoteHomeAnchorEntity(node.entity, {
        catalog,
        parentSubzone: node.parentSubzone,
        data,
      });
      finalEntity = promoted.entity || node.entity;
      if (promoted.promoted) promotedFrom = promoted.promotedFrom;
    }

    const path = (finalEntity === node.entity && node.standardPath)
      ? node.standardPath
      : await buildStandardAnchorPath(finalEntity, { catalog, data, parentSubzone: node.parentSubzone });

    if (!path) return null;
    return {
      entityId: finalEntity.id || '',
      placeName: cleanName(finalEntity),
      path,
      note: slot.note,
      ...(promotedFrom ? { promotedFrom } : {}),
    };
  }

  for (const match of text.matchAll(blockRe)) {
    const body = match[1] || '';
    let name = '';
    let rawHome = '';
    let rawWork = '';
    let rawHang1 = '';
    let rawHang2 = '';

    for (const rawLine of body.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const mName = /^角色全名\s*[:：]\s*(.+)$/u.exec(line);
      if (mName) { name = mName[1].trim(); continue; }
      const mHome = /^住处\s*[:：]\s*(.+)$/u.exec(line);
      if (mHome) { rawHome = mHome[1].trim(); continue; }
      const mWork = /^(?:学校或工作|学校|工作)\s*[:：]\s*(.+)$/u.exec(line);
      if (mWork) { rawWork = mWork[1].trim(); continue; }
      const mH1 = /^常去\s*1?\s*[:：]\s*(.+)$/u.exec(line);
      if (mH1 && !rawHang1) { rawHang1 = mH1[1].trim(); continue; }
      const mH2 = /^常去\s*2\s*[:：]\s*(.+)$/u.exec(line);
      if (mH2) { rawHang2 = mH2[1].trim(); continue; }
    }

    if (!name || isContainerCardName(name)) continue;
    const profRecord = profileByKey.get(foldKey(name) || name);

    let home = await resolveSlot(parseAnchorSlotLine(rawHome), { isHome: true });
    if (!home && subzoneFallback) {
      home = await resolveSlot({ code: subzoneFallback.code, note: '日常居住的公寓周边' }, { isHome: true });
    }

    const workParsed = parseAnchorSlotLine(rawWork);
    const workNode = workParsed ? validNodeMap.get(workParsed.code) : null;
    const workOrSchool = await resolveSlot(workParsed, { isHome: false });
    const workKind = workOrSchool
      ? inferWorkOrSchoolKind(workNode?.entity, workOrSchool.note, profRecord?.profile || '')
      : '无';

    const hangouts = [];
    const h1 = await resolveSlot(parseAnchorSlotLine(rawHang1), { isHome: false });
    if (h1) hangouts.push(h1);
    const h2 = await resolveSlot(parseAnchorSlotLine(rawHang2), { isHome: false });
    if (h2 && (!h1 || h2.path !== h1.path)) hangouts.push(h2);
    if (!hangouts.length && venueFallback) {
      const fb = await resolveSlot({ code: venueFallback.code, note: '休息日顺路常去的地方' }, { isHome: false });
      if (fb) hangouts.push(fb);
    }

    results.push({
      name: profRecord?.name || name,
      profile: profRecord?.profile || '',
      home,
      workKind,
      workOrSchool,
      hangouts,
    });
  }

  return results;
}

function formatSlotWithNote(slot) {
  if (!slot || !String(slot.path || '').trim()) return '';
  const path = String(slot.path).trim();
  const note = sanitizePlainNote(slot.note, 24);
  const rawStory = sanitizePlainNote(slot.storyName || '', 24);
  const leafSegment = path.split(/\s*[·・]\s*/u).at(-1) || '';
  const storyPart = (rawStory && rawStory !== leafSegment && rawStory !== path)
    ? `故事称呼：${rawStory}`
    : '';
  const combinedNote = storyPart && note
    ? `${storyPart}｜${note}`
    : (storyPart || note);
  return combinedNote ? `${path}（${combinedNote}）` : path;
}

/**
 * Synthesizes the locked `[角色常驻活动据点]` blue-light worldbook entry text.
 * Preserves 100% verbatim output when optional `aliases` / `storyName` / `isPlayerPersona` are absent.
 */
export function buildAnchorWorldbookEntryText(characterAnchors = []) {
  const validChars = (Array.isArray(characterAnchors) ? characterAnchors : [])
    .filter(c => c && String(c.name || '').trim() && !isContainerCardName(c.name));
  if (!validChars.length) return '';

  const blocks = validChars.map(char => {
    const cleanCharName = String(char.name).trim();
    const aliasList = Array.isArray(char.aliases)
      ? char.aliases.map(s => String(s || '').trim()).filter(s => s && s !== cleanCharName)
      : (typeof char.aliases === 'string'
          ? char.aliases.split(/\s*[,，、/／]\s*/u).map(s => s.trim()).filter(s => s && s !== cleanCharName)
          : []);
    const headerMeta = [];
    if (aliasList.length) headerMeta.push(`简称：${aliasList.join('、')}`);
    if (char.isPlayerPersona === true) headerMeta.push('玩家角色');
    const headLine = headerMeta.length
      ? `- ${cleanCharName}（${headerMeta.join('｜')}）`
      : `- ${cleanCharName}`;
    const lines = [headLine];
    const homeStr = formatSlotWithNote(char.home);
    if (homeStr) {
      lines.push(`  住处：${homeStr}`);
    }
    if (char.workKind !== '无' && char.workOrSchool) {
      const workStr = formatSlotWithNote(char.workOrSchool);
      if (workStr) {
        const label = char.workKind === '学校' ? '学校' : '工作';
        lines.push(`  ${label}：${workStr}`);
      }
    }
    const hangoutStrs = (Array.isArray(char.hangouts) ? char.hangouts : [])
      .map(formatSlotWithNote)
      .filter(Boolean);
    if (hangoutStrs.length) {
      lines.push(`  常去：${hangoutStrs.join('；')}`);
    }
    return lines.join('\n');
  });

  return `${LOCKED_ANCHOR_WORLDBOOK_HEADER}\n\n${blocks.join('\n')}`;
}

/**
 * Runs the zero-long-prose adaptive 2-hop (3-hop when >150-point mega area is picked)
 * character permanent anchor planning pipeline.
 */
export async function planCharacterPermanentAnchors({
  context,
  catalog,
  data = {},
  subApiConfig = {},
  apiKey = undefined,
  includePersona = false,
  userFeedback = '',
  previousAnchors = null,
  customDossierText = '',
  fetcher = globalThis.fetch,
  customSender = null,
  signal = null,
  onProgress = null,
} = {}) {
  onProgress?.({ stage: 'reading_cards', label: '正在读取角色资料与可用生活带目录…' });
  const castSnapshot = await readActiveCastCharacters(context, {
    includeWorldbooks: !customDossierText,
    includePersona: Boolean(includePersona),
  });

  if (!castSnapshot.hasActiveCard && !(includePersona && castSnapshot.persona?.name) && !customDossierText) {
    throw new Error('当前还没有打开任何角色卡聊天，请先进入一个角色聊天再安排住处与常去处。');
  }

  const dossierText = String(customDossierText || '').trim()
    ? [
        String(customDossierText).trim(),
        Array.isArray(previousAnchors) && previousAnchors.length
          ? `### 上一版选址草稿（供按玩家意见调整参考）\n${buildAnchorWorldbookEntryText(previousAnchors)}`
          : '',
        String(userFeedback || '').trim()
          ? `### 玩家补充调整意见（本轮必须优先按此意见调整选址与备注）\n${String(userFeedback).trim()}`
          : '',
      ].filter(Boolean).join('\n\n====================\n\n')
    : assembleCharacterDossierText(castSnapshot, {
        includePersona,
        userFeedback,
        previousAnchors,
      });
  const spatialCatalog = await buildSpatialAnchorCatalog(catalog, {
    data,
    rawHintText: dossierText,
  });

  if (!spatialCatalog.areaEntries.length) {
    throw new Error('当前地图包尚未加载可用的地区生活带目录，请先确认已安装地区资料包。');
  }

  const hop1CatalogText = spatialCatalog.formatHop1CatalogText();
  onProgress?.({ stage: 'hop1', label: '正在分析角色生活圈与日常活动大区…' });

  const hop1Reply = await sendSubApiRequest({
    context,
    config: subApiConfig,
    apiKey,
    messages: [
      { role: 'system', content: LOCKED_ANCHOR_HOP1_PROMPT },
      {
        role: 'user',
        content: `【角色卡与世界书资料】\n${dossierText}\n\n【当前可用地区大生活带目录】\n${hop1CatalogText}`,
      },
    ],
    maxTokens: 8192,
    requireEndMarker: true,
    allowWarnOnly: true,
    fetcher,
    customSender,
    signal,
  });

  const hop1Parsed = parseHop1Response(hop1Reply.text, spatialCatalog.areaByCode);
  if (!hop1Parsed.characters.length) {
    if (hop1Parsed.warn) {
      return {
        warn: hop1Parsed.warn,
        characters: [],
        usedIntermediateHop: false,
        castSnapshot,
      };
    }
    throw new Error('副接口未能识别出可安排的登场角色，请检查角色卡设定或换一个连接模型重试。');
  }

  // Inspect selected large areas to determine whether > 150-point Adaptive Intermediate Subzone Hop is needed
  const uniqueSelectedAreas = [...new Set(hop1Parsed.characters.flatMap(c => c.areaCodes))];
  const megaAreaCodes = [];
  for (const code of uniqueSelectedAreas) {
    const info = await spatialCatalog.inspectAreaSubzones(code);
    if (info?.exceedsThreshold) {
      megaAreaCodes.push(code);
    }
  }

  let usedIntermediateHop = false;
  let subzoneSelections = new Map();
  let intermediateByCode = new Map();

  if (megaAreaCodes.length > 0) {
    usedIntermediateHop = true;
    onProgress?.({ stage: 'subzone_hop', label: '候选大区点位较多，正在进一步细选小生活带…' });
    const megaPrep = await spatialCatalog.prepareIntermediateSubzoneCatalog(megaAreaCodes);
    intermediateByCode = megaPrep.bByCode;

    const megaCodeSet = new Set(megaAreaCodes);
    const affectedProfilesText = hop1Parsed.characters
      .filter(c => c.areaCodes.some(code => megaCodeSet.has(code)))
      .map(c => `- ${c.name}：${c.profile || '按角色设定匹配'}（候选大带：${c.areaCodes.join(', ')}）`)
      .join('\n');
    const feedbackSuffix = String(userFeedback || '').trim()
      ? `\n\n【玩家补充调整意见】\n${String(userFeedback).trim()}`
      : '';

    const subzoneReply = await sendSubApiRequest({
      context,
      config: subApiConfig,
      apiKey,
      messages: [
        { role: 'system', content: LOCKED_ANCHOR_SUBZONE_PROMPT },
        {
          role: 'user',
          content: `【角色画像提炼】\n${affectedProfilesText}${feedbackSuffix}\n\n【超大带下属小生活带目录】\n${megaPrep.text}`,
        },
      ],
      maxTokens: 8192,
      requireEndMarker: true,
      fetcher,
      customSender,
      signal,
    });

    subzoneSelections = parseSubzoneHopResponse(subzoneReply.text, intermediateByCode);
  }

  // Collect active subzones for Hop 2
  const chosenSubzones = [];
  const seenSubzoneEntities = new Set();
  const pushSubzone = sub => {
    if (!sub?.entity) return;
    const key = `${sub.areaCode}:${sub.entity.id || sub.label}`;
    if (seenSubzoneEntities.has(key)) return;
    seenSubzoneEntities.add(key);
    chosenSubzones.push(sub);
  };

  const megaSet = new Set(megaAreaCodes);
  for (const char of hop1Parsed.characters) {
    const charKey = foldKey(char.name) || char.name;
    const pickedBCodes = subzoneSelections.get(charKey) || [];
    for (const bCode of pickedBCodes) {
      const found = intermediateByCode.get(bCode);
      if (found) pushSubzone(found);
    }

    for (const aCode of char.areaCodes) {
      const info = await spatialCatalog.inspectAreaSubzones(aCode);
      if (!info) continue;
      if (megaSet.has(aCode)) {
        // If intermediate hop didn't return any B-code from this mega area for this character, include top 3 subzones as safety fallback
        const hasPickedInThisArea = pickedBCodes.some(bCode => intermediateByCode.get(bCode)?.areaCode === aCode);
        if (!hasPickedInThisArea) {
          for (const sub of info.subzones.slice(0, 3)) pushSubzone(sub);
        }
      } else {
        for (const sub of info.subzones) pushSubzone(sub);
      }
    }
  }

  onProgress?.({ stage: 'hop2', label: '正在为每名角色匹配住处、学校或工作与常去场所…' });
  const hop2Directory = await spatialCatalog.prepareHop2Directory(chosenSubzones);
  const allProfilesText = hop1Parsed.characters
    .map(c => `- ${c.name}：${c.profile || '按原设匹配'}`)
    .join('\n');
  const hop2FeedbackBlock = String(userFeedback || '').trim()
    ? `\n\n【玩家补充调整意见（必须优先满足）】\n${String(userFeedback).trim()}`
    : '';

  const hop2Reply = await sendSubApiRequest({
    context,
    config: subApiConfig,
    apiKey,
    messages: [
      { role: 'system', content: LOCKED_ANCHOR_HOP2_PROMPT },
      {
        role: 'user',
        content: `【角色画像提炼】\n${allProfilesText}${hop2FeedbackBlock}\n\n【候选区域小生活带及下辖地点目录】\n${hop2Directory.text}`,
      },
    ],
    maxTokens: 8192,
    requireEndMarker: true,
    fetcher,
    customSender,
    signal,
  });

  const characters = await parseHop2Response(hop2Reply.text, hop2Directory.nodeByCode, {
    catalog,
    data,
    hop1Profiles: hop1Parsed.characters,
  });

  if (!characters.length) {
    throw new Error('副接口未返回有效的住处与常去处结果，请重试或换一个连接模型。');
  }

  return {
    warn: hop1Parsed.warn,
    characters,
    usedIntermediateHop,
    castSnapshot,
    synthesizedText: buildAnchorWorldbookEntryText(characters),
  };
}

// ============================================================================
// Stepped Worldbook Selection -> Area Drill-down -> Multi-Candidate Engine
// ============================================================================

export const STEPPED_AREA_SUGGEST_PROMPT = [
  '你是角色生活空间规划助手。请阅读玩家本次勾选的【世界观框架】、【本次待分析的角色设定】以及【所选范围大生活带目录（含一句话介绍）】，只为本次待分析的角色规划建议下钻的大生活带（忽略未勾选的路人或“旁白/模拟器/群像舞台”等非人物容器名）。',
  '',
  '规则：',
  '1. 原设优先与实景投影：如果设定里写到了某角色居住、上学、上班或常去的真实街区、学校、车站或城市，优先匹配对应的大生活带编号；若设定里的学校或舞台是虚构名称（如“总武高中”“秀知院学园”等），请结合其地理原型或环境特征投影到当前目录中最吻合的真实大生活带；若原设明确锁定的城市完全不在本次目录内，在 `WARN:` 行用一句话如实提醒。',
  '2. 三槽分开推荐：结合角色的年龄身份、居住经济条件、通勤上学距离与日常爱好，为每名角色判断 `单位类型: 学校` 或 `工作` 或 `无`，并分别为「居住大带」「学校或工作大带（无校/职填 无）」「休闲大带」挑选 1～2 个最合适的大生活带编号及简短理由；同时提取该角色在故事里最常用的简称或名字（如“雪之下雪乃”提炼“雪乃, 雪之下”）。',
  '3. 每名角色必须独立占一段 `=== CHAR_AREA ===` 至 `=== END ===`，严禁把多名角色合并进同一段；内部思考请保持简练扼要，不要耗费过多字数反复纠结，优先确保把所有勾选角色的正文块完整输出。',
  '4. 严格按下面的纯文本块格式输出，只填目录中真实存在的 A 编号，使用平实自然的现代白话，不要输出多余寒暄：',
  '',
  'WARN: 无（若有跨城市或目录外提醒就写一句说明）',
  '=== CHAR_AREA ===',
  '角色全名: ',
  '常用简称: （逗号分隔，没有填 无）',
  '单位类型: 学校',
  '画像提炼: （35字内概括身份、居住经济档次、日常作息与核心爱好）',
  '居住大带: A01（简短推荐理由）',
  '学校或工作大带: A02（简短推荐理由；无校/职填 无）',
  '休闲大带: A03（简短推荐理由）',
  '推荐大带: A01（简短推荐理由）; A02（简短推荐理由）; A03（简短推荐理由）',
  '=== END ===',
].join('\n');

export const STEPPED_CANDIDATES_PROPOSE_PROMPT = [
  '你是角色生活空间选址助手。请根据下方【待选址角色画像与设定】和已下钻展开的【候选片区小生活带与正式地点清单】，为每名角色的「住处」「上学或工作地点」「休闲常去处」分别提供 2～3 个贴合人设的候选点供玩家挑选。',
  '',
  '选址颗粒度与候选规则：',
  '1. 住处候选（提供 2～3 个不同侧重的候选）：普通民宅公寓不在单店库内，必须从【小生活带/街区（B编号）或车站节点】中挑选最符合角色居住档次的锚点，附上 14 字内居住形态与贴合理由（如“离站步行七分钟的安静木造公寓”），严禁把住处绑进商铺、餐馆、学校或公园单店。',
  '2. 单位类型与学校/工作候选（先填 `单位类型: 学校` 或 `工作` 或 `无`；若非“无”，提供 1～3 个候选）：若清单里有吻合的实名学校、大学、场馆或打工店铺，优先选该具体点位（P编号）；若是虚构学校或架空公司（如“总武高中”），可投影选定清单中最贴合的真实学校或所在小生活带（P/B编号），并在备注前加上 `故事称呼=虚构校名/单位名 | `（例如：`P005 | 故事称呼=总武高中 | 临海填海区公立高中原型`）。',
  '3. 常去候选（提供 2～4 个不同风味的休闲兴趣点候选）：角色放学下班或周末常去的书店、咖啡馆、商场、公园、商店街、食堂酒场等，优先选具体场所（P编号），附上 14 字内平时去做什么。',
  '4. 每名角色必须独立占一段 `=== CANDIDATES ===` 至 `=== END ===`，严禁把多名角色的住处或学校混进同一角色名下；内部思考请保持简明扼要，不要过度展开长篇推理，优先保证所有角色完整输出。',
  '5. 语言要求：所有备注统一用干净自然的现代白话，禁用文言词与方言词。',
  '',
  '严格按下面的纯文本块格式输出（只填清单中真实存在的 B/P 编号，不要输出多余解释）：',
  '',
  '=== CANDIDATES ===',
  '角色全名: ',
  '常用简称: （逗号分隔，没有填 无）',
  '单位类型: 学校',
  '住处候选1: B01 | 14字内居住形态与贴合理由',
  '住处候选2: B02 | 14字内居住形态与贴合理由',
  '学校或工作候选1: P005 | 故事称呼=原设校名（实名相同时可省略） | 14字内贴合理由',
  '学校或工作候选2: B01 | 14字内备选校区或办公街区理由',
  '常去候选1: P002 | 14字内日常休闲习惯',
  '常去候选2: P008 | 14字内日常休闲习惯',
  '常去候选3: P011 | 14字内日常休闲习惯',
  '=== END ===',
].join('\n');

const WB_QUICK_CLASSIFY_STORAGE_ID = 'living_japan_wb_quick_tags_v2';

export const WB_DIRECTORY_QUICK_CLASSIFY_PROMPT = [
  '你是世界书目录速览助手。下方是一份世界书的【纯标题与触发词简表】（不含正文）。',
  '请根据条目标题与触发词，把每一行准确归入以下 6 个短分类之一：',
  '- 世界观舞台（全局世界观、时代背景、学校/组织整体设定、历法、阵营总览）',
  '- 地点与场景（具体空间、地点、部室、活动室、教室、实验室、走廊、逃生梯、住宅、店铺、街区等场景条目）',
  '- 核心角色（单个主要登场人物的个人档案、人设、性格、外貌与背景；注意：仅限人物本体设定！）',
  '- 配角与关系（次要配角、家人、群像名录、人物关系网）',
  '- 剧情与事件（事件详情、委托、特训、合宿、打工、评鉴、日常事件、章节剧情、时空/叙事补充等；注意：即使标题里带角色名字，只要写的是具体事件/委托/剧情，一律归入“剧情与事件”，严禁归入角色！）',
  '- 系统与格式（状态栏、输出规则、思维链、变量指令、好感度机制、正则样式）',
  '',
  '思考保持极简（每条直接定类，禁止逐条展开长篇分析），严格按每行 `序号: 分类名` 输出，不要漏行，不要写任何多余解释：',
  '1: 世界观舞台',
  '2: 地点与场景',
  '3: 核心角色',
].join('\n');

export async function aiQuickClassifyWorldbookEntries({
  entries = [],
  context = null,
  subApiConfig = {},
  apiKey = undefined,
  forceRefresh = false,
  chunkSize = 60,
  onProgress = null,
  storage = globalThis.localStorage,
  fetcher = globalThis.fetch,
  customSender = null,
  signal = null,
} = {}) {
  const validEntries = (Array.isArray(entries) ? entries : []).filter(e => e && e.entryKey);
  if (!validEntries.length) return new Map();

  const fingerprint = validEntries
    .map(e => `${e.entryKey}:${e.title}:${(e.keys || []).slice(0, 3).join(',')}`)
    .join('|');
  let hash = 2166136261;
  for (let i = 0; i < fingerprint.length; i += 1) {
    hash ^= fingerprint.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const cacheKey = `fp2_${(hash >>> 0).toString(36)}_${validEntries.length}`;

  if (!forceRefresh) {
    try {
      const rawCache = storage?.getItem?.(WB_QUICK_CLASSIFY_STORAGE_ID);
      if (rawCache) {
        const parsed = JSON.parse(rawCache);
        if (parsed && typeof parsed[cacheKey] === 'object' && parsed[cacheKey]) {
          const cachedMap = new Map(Object.entries(parsed[cacheKey]));
          if (cachedMap.size > 0) return cachedMap;
        }
      }
    } catch {}
  }

  const CHUNK_SIZE = Math.max(20, Math.min(140, Number(chunkSize) || 60));
  const effectiveMaxTokens = Math.max(8192, Number(subApiConfig?.maxTokens) || 8192);
  const tagByKey = new Map();
  const totalCount = validEntries.length;
  const batchTotal = Math.ceil(totalCount / CHUNK_SIZE);
  let lastClassifyErr = null;

  const parseChunkLinesIntoTags = (textOut, chunk) => {
    for (const rawLine of String(textOut || '').split(/\r?\n/)) {
      const m = /^\s*\[?(\d+)\]?\s*[:：\-→]\s*(.+?)\s*$/u.exec(rawLine);
      if (!m) continue;
      const idx = Number(m[1]) - 1;
      if (idx < 0 || idx >= chunk.length) continue;
      const targetEntry = chunk[idx];
      let tag = m[2].trim();
      if (/地点|场景|场所|教室|部室|设施|空间|建筑/u.test(tag)) tag = '地点与场景';
      else if (/剧情|事件|委托|日常|章节|叙事|活动/u.test(tag)) tag = '剧情与事件';
      else if (/世界观|舞台|地理|背景/u.test(tag)) tag = '世界观舞台';
      else if (/配角|家人|关系|阵营/u.test(tag)) tag = '配角与关系';
      else if (/系统|格式|规则|变量|状态/u.test(tag)) tag = '系统与格式';
      else if (/核心角色|主角|女主|男主|人物|角色/u.test(tag)) tag = '核心角色';
      else tag = '剧情与事件';

      // Guardrail: never allow explicit _地点_ / world or _事件详情_ entries to be mislabeled as 核心角色
      if ((tag === '核心角色' || tag === '配角与关系') && targetEntry.role === 'event') {
        tag = '剧情与事件';
      } else if ((tag === '核心角色' || tag === '配角与关系') && (targetEntry.role === 'world' || /(?:^|[_｜|·\-:：\s])(?:地点|场景|场所)(?:[_｜|·\-:：\s]|$)/u.test(targetEntry.title))) {
        tag = '地点与场景';
      }
      tagByKey.set(targetEntry.entryKey, tag);
    }
  };

  for (let batchIdx = 0; batchIdx < batchTotal; batchIdx += 1) {
    if (signal?.aborted) break;
    const chunk = validEntries.slice(batchIdx * CHUNK_SIZE, (batchIdx + 1) * CHUNK_SIZE);
    onProgress?.({
      doneCount: tagByKey.size,
      totalCount,
      batchIndex: batchIdx + 1,
      batchTotal,
    });

    const lines = chunk.map((e, idx) => {
      const kw = Array.isArray(e.keys) && e.keys.length ? e.keys.slice(0, 4).join('、') : '常驻/无词';
      return `[${idx + 1}] ${e.bookName ? `《${e.bookName}》` : ''}${e.title} | 触发词: ${kw} | 约${e.estTokens || 0}t`;
    }).join('\n');

    try {
      const reply = await sendSubApiRequest({
        context,
        config: subApiConfig,
        apiKey,
        messages: [
          { role: 'system', content: WB_DIRECTORY_QUICK_CLASSIFY_PROMPT },
          { role: 'user', content: lines },
        ],
        maxTokens: effectiveMaxTokens,
        requireEndMarker: false,
        fetcher,
        customSender,
        signal,
      });
      parseChunkLinesIntoTags(reply?.text, chunk);
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) throw err;
      lastClassifyErr = err;
      if (err?.partialText || err?.rawText) {
        parseChunkLinesIntoTags(err.partialText || err.rawText, chunk);
      }
    }
  }

  if (tagByKey.size === 0 && lastClassifyErr) {
    throw lastClassifyErr;
  }

  onProgress?.({
    doneCount: tagByKey.size,
    totalCount,
    batchIndex: batchTotal,
    batchTotal,
  });

  if (tagByKey.size > 0) {
    try {
      let existing = {};
      const rawCache = storage?.getItem?.(WB_QUICK_CLASSIFY_STORAGE_ID);
      if (rawCache) existing = JSON.parse(rawCache) || {};
      const keys = Object.keys(existing);
      if (keys.length >= 12) delete existing[keys[0]];
      existing[cacheKey] = Object.fromEntries(tagByKey);
      storage?.setItem?.(WB_QUICK_CLASSIFY_STORAGE_ID, JSON.stringify(existing));
    } catch {}
  }

  return tagByKey;
}

/**
 * Fast, zero-shard-flood inspection of available region / prefecture / municipality scopes.
 * Uses `administrativeOnly: true` on Overture catalogs so opening the dialog on a 500k-point pack takes <10ms.
 */
export async function inspectSpatialRegionScopes(catalog, { data = {} } = {}) {
  if (!catalog || typeof catalog.browsePage !== 'function') {
    throw new Error('当前地图目录尚未就绪，请稍后再试。');
  }
  if (typeof catalog.loadIndex === 'function') {
    await catalog.loadIndex();
  }

  const rootId = catalog.navigationRoot || 'navigation:root';
  const isBoardRoot = rootId === 'board:root';

  const isRegionAvailable = node => {
    if (!node || typeof catalog.availability !== 'function') return true;
    if (Array.isArray(node.regionCodes) && node.regionCodes.length) {
      return node.regionCodes.some(code => catalog.availability(code)?.available !== false);
    }
    if (!node.regionCode) return true;
    const avail = catalog.availability(node.regionCode);
    return avail?.available !== false;
  };

  async function safeBrowse(nodeId, { limit = 260, administrativeOnly = false } = {}) {
    try {
      const res = await catalog.browsePage(nodeId, {
        limit,
        ...(administrativeOnly ? { administrativeOnly: true } : {}),
      });
      return Array.isArray(res?.items) ? [...res.items] : [];
    } catch {
      return [];
    }
  }

  if (isBoardRoot) {
    const boardName = catalog.regions?.()?.[0]?.name || '当前独立舞台';
    const scopeId = 'board:all';
    return {
      isFlatBoard: true,
      groups: [{
        id: 'board:group',
        name: boardName,
        scopes: [{ id: scopeId, name: boardName, fullLabel: boardName, node: { id: rootId, name: boardName } }],
      }],
      scopeById: new Map([[scopeId, { id: scopeId, name: boardName, fullLabel: boardName, isBoardRoot: true, node: { id: rootId, name: boardName } }]]),
      defaultScopeIds: [scopeId],
    };
  }

  const topNodes = (await safeBrowse(rootId, { limit: 260 })).filter(n => n && n.id !== rootId && isRegionAvailable(n));
  const rawAdminTop = topNodes.filter(n => isAdminDirectoryNode(n) && n.id !== catalog.unassignedId);
  const nonAdminTop = topNodes.filter(n => !isAdminDirectoryNode(n) || n.id === catalog.unassignedId);

  // Peel macro `navigation-region` nodes (e.g. 关东地方 / 近畿地方) so `prefectureTop` always starts at 都道府县 level!
  const prefectureTop = [];
  for (const node of rawAdminTop) {
    if (node.kind === 'navigation-region' || node.isNavigation || node.browseOnly) {
      const subPrefs = (await safeBrowse(node.id, { limit: 64, administrativeOnly: true }))
        .filter(p => p && isAdminDirectoryNode(p) && p.id !== catalog.unassignedId && isRegionAvailable(p));
      prefectureTop.push(...subPrefs);
    } else {
      prefectureTop.push(node);
    }
  }

  const groups = [];
  const scopeById = new Map();

  for (const top of prefectureTop) {
    const topName = cleanName(top);
    const level1Admin = (await safeBrowse(top.id, { limit: 260, administrativeOnly: true }))
      .filter(n => n && isAdminDirectoryNode(n) && n.id !== catalog.unassignedId && isRegionAvailable(n));

    if (!level1Admin.length) {
      if (top.isNavigation || top.browseOnly || top.kind === 'navigation-region') continue;
      const scope = { id: top.id, name: topName, fullLabel: topName, groupName: topName, summary: String(top.summary || '').trim(), node: top };
      scopeById.set(scope.id, scope);
      groups.push({ id: top.id, name: topName, summary: String(top.summary || '').trim(), scopes: [scope] });
      continue;
    }

    // Check which level-1 cities have ward-level administrative children (e.g. 政令指定都市: 横浜市 / 川崎市 / 千叶市 / 埼玉市)
    const expandedScopes = [];
    const subFetched = await Promise.all(level1Admin.map(async city => ({
      city,
      wards: (await safeBrowse(city.id, { limit: 64, administrativeOnly: true }))
        .filter(w => w && isAdminDirectoryNode(w) && w.id !== catalog.unassignedId && isRegionAvailable(w)),
    })));

    for (const { city, wards } of subFetched) {
      const cityName = cleanName(city);
      if (wards.length > 0) {
        for (const ward of wards) {
          const wardName = cleanName(ward);
          const shortName = wardName.startsWith(cityName) ? wardName : `${cityName}·${wardName}`;
          const fullLabel = [topName, cityName, wardName.startsWith(cityName) ? wardName.slice(cityName.length) : wardName]
            .filter(Boolean)
            .join('·');
          const scope = { id: ward.id, name: shortName, fullLabel, groupName: topName, cityName, summary: String(ward.summary || '').trim(), node: ward };
          scopeById.set(scope.id, scope);
          expandedScopes.push(scope);
        }
      } else {
        const fullLabel = [topName, cityName].filter(Boolean).join('·');
        const scope = { id: city.id, name: cityName, fullLabel, groupName: topName, cityName: '', summary: String(city.summary || '').trim(), node: city };
        scopeById.set(scope.id, scope);
        expandedScopes.push(scope);
      }
    }

    if (expandedScopes.length) {
      groups.push({ id: top.id, name: topName, summary: String(top.summary || '').trim(), scopes: expandedScopes });
    }
  }

  // Include unassigned / standalone custom stage folders if present
  const customContainers = [...nonAdminTop];
  if (catalog.unassignedId && !customContainers.some(n => n.id === catalog.unassignedId)) {
    const unassignedKids = await safeBrowse(catalog.unassignedId, { limit: 40 });
    if (unassignedKids.length) {
      customContainers.push({
        id: catalog.unassignedId,
        name: '独立与自建舞台',
        hasChildren: true,
        childCount: unassignedKids.length,
      });
    }
  }
  if (customContainers.length) {
    const customScopes = [];
    for (const c of customContainers) {
      const cname = cleanName(c) || '独立舞台';
      const scope = { id: c.id, name: cname, fullLabel: cname, groupName: '独立舞台', isCustomContainer: true, node: c };
      scopeById.set(scope.id, scope);
      customScopes.push(scope);
    }
    groups.push({ id: 'custom:group', name: '独立舞台', scopes: customScopes });
  }

  const allScopeIds = [...scopeById.keys()];
  // Auto-select all scopes ONLY when total scope count is small (<= 10, e.g. unit test catalogs or single-city packs).
  // On large multi-prefecture packs (like Capital Region 250+ wards/cities), let user pick target cities/wards so 0 shards flood!
  const defaultScopeIds = allScopeIds.length <= 10 ? allScopeIds : [];
  void data;

  return {
    isFlatBoard: false,
    groups,
    scopeById,
    defaultScopeIds,
  };
}

/**
 * Loads large living areas (`大生活带 + 一句话介绍`) ONLY for the user-checked `scopeIds`.
 */
export async function loadLargeAreasForScopes(catalog, scopeIds = [], {
  scopeIndex = null,
  data = {},
  perScopeCache = null,
} = {}) {
  const index = scopeIndex || await inspectSpatialRegionScopes(catalog, { data });
  const wantedIds = (Array.isArray(scopeIds) ? scopeIds : []).filter(id => index.scopeById.has(id));
  if (!wantedIds.length) {
    return { areas: [], areaByCode: new Map(), areaByKey: new Map(), totalTokens: 0 };
  }

  if (index.isFlatBoard) {
    const built = await buildSpatialAnchorCatalog(catalog, { data });
    const areas = built.areaEntries.map(a => {
      const summary = shortSummaryHint(a.entity, 88) || a.hint || '';
      const lineText = `${a.code} | ${a.label}${summary ? ` | ${summary}` : ''}`;
      return {
        ...a,
        areaKey: `board::${a.entity?.id || a.label}`,
        scopeId: wantedIds[0],
        summary,
        estTokens: estimateEntryTokens(lineText),
      };
    });
    return {
      areas,
      areaByCode: new Map(areas.map(a => [a.code, a])),
      areaByKey: new Map(areas.map(a => [a.areaKey, a])),
      totalTokens: areas.reduce((s, a) => s + a.estTokens, 0),
    };
  }

  async function safeBrowseItems(nodeId, limit = 260) {
    try {
      const res = await catalog.browsePage(nodeId, { limit });
      return Array.isArray(res?.items) ? [...res.items] : [];
    } catch {
      return [];
    }
  }

  async function loadSingleScopeRawAreas(scope) {
    if (perScopeCache instanceof Map && perScopeCache.has(scope.id)) {
      return perScopeCache.get(scope.id);
    }
    const rawAreas = [];
    if (scope.isCustomContainer) {
      const kids = (await safeBrowseItems(scope.id, 200)).filter(k => k && !isStreetCornerReserveEntity(k));
      const subFolders = kids.filter(k => k.hasChildren || Number(k.childCount) > 0);
      if (scope.id === catalog.unassignedId && subFolders.length) {
        for (const sf of subFolders) {
          rawAreas.push({
            areaKey: `custom:${sf.id}`,
            scopeId: scope.id,
            scopeLabel: scope.fullLabel,
            kind: 'standalone_folder',
            entity: sf,
            label: cleanName(sf),
            summary: shortSummaryHint(sf, 88),
          });
        }
      } else if (kids.length) {
        rawAreas.push({
          areaKey: `custom:${scope.id}`,
          scopeId: scope.id,
          scopeLabel: scope.fullLabel,
          kind: 'standalone_folder',
          entity: scope.node,
          directLeaves: kids.filter(k => !k.hasChildren && !(Number(k.childCount) > 0)),
          label: scope.fullLabel,
          summary: shortSummaryHint(scope.node, 88),
        });
      }
    } else {
      const jurisdiction = scope.node;
      const children = (await safeBrowseItems(jurisdiction.id, 200))
        .filter(c => c && !isAdminDirectoryNode(c) && !isStreetCornerReserveEntity(c));
      const adminSegs = adminPrefixSegments(jurisdiction, data);
      if (!adminSegs.length) appendUniqueSegment(adminSegs, scope.fullLabel || cleanName(jurisdiction));
      const adminPrefix = adminSegs.join('·');

      const largeAreas = children.filter(n => n.livingAreaRole === 'large');
      const directSubzones = children.filter(n => n.livingAreaRole !== 'large' && (n.livingAreaRole === 'small' || n.hasChildren || Number(n.childCount) > 0));
      const directLeaves = children.filter(n => n.livingAreaRole !== 'large' && n.livingAreaRole !== 'small' && !n.hasChildren && !(Number(n.childCount) > 0));

      for (const large of largeAreas) {
        const label = [adminPrefix, cleanName(large)].filter(Boolean).join('·');
        rawAreas.push({
          areaKey: `large:${large.id}`,
          scopeId: scope.id,
          scopeLabel: scope.fullLabel,
          kind: 'large_area',
          entity: large,
          jurisdiction,
          adminPrefix,
          label,
          summary: shortSummaryHint(large, 88),
        });
      }

      if (!largeAreas.length && (directSubzones.length || directLeaves.length)) {
        const subHint = directSubzones.slice(0, 5).map(cleanName).filter(Boolean).join('、');
        rawAreas.push({
          areaKey: `muni:${jurisdiction.id}`,
          scopeId: scope.id,
          scopeLabel: scope.fullLabel,
          kind: 'municipality_bucket',
          entity: jurisdiction,
          jurisdiction,
          adminPrefix,
          label: adminPrefix || scope.fullLabel,
          directSubzones,
          directLeaves,
          lazyJurisdictionId: !directSubzones.length ? jurisdiction.id : null,
          summary: shortSummaryHint(jurisdiction, 88) || (subHint ? `含 ${subHint} 等片区` : ''),
        });
      } else if (largeAreas.length && directSubzones.length) {
        const subHint = directSubzones.slice(0, 5).map(cleanName).filter(Boolean).join('、');
        rawAreas.push({
          areaKey: `supp:${jurisdiction.id}`,
          scopeId: scope.id,
          scopeLabel: scope.fullLabel,
          kind: 'municipality_supplement',
          entity: jurisdiction,
          jurisdiction,
          adminPrefix,
          label: `${adminPrefix}·直属街区`,
          directSubzones,
          directLeaves: [],
          summary: subHint ? `含 ${subHint}` : '',
        });
      }
    }

    if (perScopeCache instanceof Map) {
      perScopeCache.set(scope.id, rawAreas);
    }
    return rawAreas;
  }

  const allRaw = [];
  const seenKeys = new Set();
  for (let offset = 0; offset < wantedIds.length; offset += 8) {
    const batch = wantedIds.slice(offset, offset + 8).map(id => index.scopeById.get(id)).filter(Boolean);
    const loaded = await Promise.all(batch.map(loadSingleScopeRawAreas));
    for (const list of loaded) {
      for (const item of list) {
        if (seenKeys.has(item.areaKey)) continue;
        seenKeys.add(item.areaKey);
        allRaw.push(item);
      }
    }
  }

  const areas = allRaw.map((item, idx) => {
    const code = `A${String(idx + 1).padStart(2, '0')}`;
    const lineText = `${code} | ${item.label}${item.summary ? ` | ${item.summary}` : ''}`;
    return {
      ...item,
      code,
      estTokens: estimateEntryTokens(lineText),
    };
  });

  return {
    areas,
    areaByCode: new Map(areas.map(a => [a.code, a])),
    areaByKey: new Map(areas.map(a => [a.areaKey, a])),
    totalTokens: areas.reduce((s, a) => s + a.estTokens, 0),
  };
}

export function formatSelectedLargeAreasCatalog(areas = []) {
  return (Array.isArray(areas) ? areas : []).map(a => {
    const sum = String(a.summary || a.hint || '').trim();
    return sum ? `${a.code} | ${a.label} | ${sum}` : `${a.code} | ${a.label}`;
  }).join('\n');
}

export function assembleSteppedWorldbookDossier({
  cards = [],
  worldEntries = [],
  characterEntries = [],
  customSummaryText = '',
  includeCardBio = false,
  includePersona = false,
  persona = null,
  userHint = '',
} = {}) {
  const worldParts = [];
  for (const e of worldEntries || []) {
    const text = String(e?.content || '').trim();
    if (!text) continue;
    const body = text.length > 4500 ? `${text.slice(0, 4500)}…` : text;
    worldParts.push(`[${e.title || e.comment || `条目 #${e.uid}`}]\n${body}`);
  }
  const cleanCustomSummary = String(customSummaryText || '').trim();
  if (cleanCustomSummary) {
    worldParts.push(`[玩家自填设定与人物大总结]\n${cleanCustomSummary.slice(0, 6000)}`);
  }

  const charParts = [];
  if (includeCardBio) {
    for (const card of cards || []) {
      const fields = [
        card.isContainer
          ? `### 主卡容器（非单人角色名，请只提取设定中的具体人物）：${card.name || '舞台'}`
          : `### 角色卡本体：${card.name}`,
        truncateMaterialField('角色描述', card.description, 4500),
        truncateMaterialField('性格特征', card.personality, 2000),
        truncateMaterialField('场景背景', card.scenario, 2200),
      ].filter(Boolean);
      if (fields.length > 1) charParts.push(fields.join('\n'));
    }
  }

  for (const e of characterEntries || []) {
    const text = String(e?.content || '').trim();
    if (!text) continue;
    const body = text.length > 4500 ? `${text.slice(0, 4500)}…` : text;
    const keyHint = Array.isArray(e.keys) && e.keys.length ? `（关键词：${e.keys.slice(0, 4).join('、')}）` : '';
    charParts.push(`### 角色条目：${e.title || e.comment || `条目 #${e.uid}`}${keyHint}\n${body}`);
  }

  if (includePersona && persona?.name && !isContainerCardName(persona.name)) {
    const pLines = [`### 当前玩家角色（{{user}}，需一并作为分析角色）：${persona.name}`];
    if (persona.description) pLines.push(truncateMaterialField('人设描述', persona.description, 3200));
    if (Array.isArray(persona.loreEntries) && persona.loreEntries.length) {
      const pWb = persona.loreEntries.slice(0, 8).map(le => {
        const t = le.comment ? `[${le.comment}] ` : '';
        const b = le.content.length > 1200 ? `${le.content.slice(0, 1200)}…` : le.content;
        return `${t}${b}`;
      });
      pLines.push(`人设世界书：\n${pWb.join('\n---\n')}`);
    }
    charParts.push(pLines.join('\n'));
  }

  const sections = [];
  sections.push(
    `【所选世界观与背景框架】\n${worldParts.length ? worldParts.join('\n\n---\n\n') : '（未单独勾选世界观条目，请结合角色设定直接判断）'}`
  );
  sections.push(
    `【本次待分析的角色设定（请只为以下角色规划）】\n${charParts.length ? charParts.join('\n\n---\n\n') : '（未勾选角色条目）'}`
  );
  if (String(userHint || '').trim()) {
    sections.push(`【玩家补充偏好与说明（优先满足）】\n${String(userHint).trim()}`);
  }
  return sections.join('\n\n====================\n\n');
}

/**
 * Splits structured multi-character LLM output into one clean line-array per character.
 * Resilient to:
 * 1) Multiple `角色全名:` blocks placed inside a single `=== CHAR_AREA / CANDIDATES === ... === END ===` wrapper
 * 2) Consecutive `=== CHAR_AREA / CANDIDATES ===` headers without intermediate `=== END ===`
 * 3) Mid-generation max_tokens truncation missing the trailing `=== END ===`
 */
export function splitStructuredCharacterBlocks(rawText) {
  const blocks = [];
  let currentLines = [];
  let hasCharacterNameInCurrent = false;

  const flush = () => {
    if (hasCharacterNameInCurrent && currentLines.length) {
      blocks.push(currentLines);
    }
    currentLines = [];
    hasCharacterNameInCurrent = false;
  };

  for (const rawLine of String(rawText || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^===\s*(?:CHAR(?:_AREA)?|CANDIDATES|END)\s*===$/iu.test(line)) {
      flush();
      continue;
    }
    const cleanLine = line.replace(/^[-*•]+\s*/u, '');
    if (/^角色全名\s*[:：]/u.test(cleanLine)) {
      if (hasCharacterNameInCurrent) {
        flush();
      }
      hasCharacterNameInCurrent = true;
      currentLines.push(cleanLine);
      continue;
    }
    if (hasCharacterNameInCurrent) {
      currentLines.push(cleanLine);
    }
  }
  flush();
  return blocks;
}

export function parseSuggestedLargeAreasResponse(rawText, areaByCode = new Map()) {
  const text = String(rawText || '').trim();
  let warn = '';
  const warnMatch = /^\s*WARN\s*[:：]\s*(.+)$/imu.exec(text);
  if (warnMatch) {
    const rawWarn = warnMatch[1].trim();
    if (rawWarn && !/^无(?:[（(].*[）)])?$/u.test(rawWarn)) {
      warn = rawWarn;
    }
  }

  const characters = [];
  const charLineBlocks = splitStructuredCharacterBlocks(text);
  const fallbackCodes = [...areaByCode.keys()].slice(0, 2);

  function extractAreaRecsFromLine(rawLine, seenCodes = null) {
    const list = [];
    const localSeen = seenCodes || new Set();
    const itemRe = /\b(A\d+)\b(?:\s*[（(]([^）)]*)[）)])?/giu;
    for (const m of String(rawLine || '').matchAll(itemRe)) {
      const code = m[1].toUpperCase();
      if (localSeen.has(code)) continue;
      if (areaByCode.size && !areaByCode.has(code)) continue;
      localSeen.add(code);
      const area = areaByCode.get(code);
      list.push({
        code,
        areaKey: area?.areaKey || code,
        label: area?.label || code,
        reason: sanitizePlainNote(m[2] || '', 36),
      });
    }
    return list;
  }

  for (const lines of charLineBlocks) {
    let name = '';
    let aliases = [];
    let workKind = '';
    let profile = '';
    let rawHomeLine = '';
    let rawWorkLine = '';
    let rawLeisureLine = '';
    let rawAreaLine = '';
    for (const line of lines) {
      const mName = /^角色全名\s*[:：]\s*(.+)$/u.exec(line);
      if (mName) { name = mName[1].trim(); continue; }
      const mAlias = /^(?:常用简称|故事简称|简称)\s*[:：]\s*(.+)$/u.exec(line);
      if (mAlias) {
        const rawA = mAlias[1].trim();
        if (rawA && !/^无$/u.test(rawA)) {
          aliases = rawA.split(/[,，、/／;；]+/u).map(s => s.trim()).filter(s => s && s !== name);
        }
        continue;
      }
      const mKind = /^(?:单位类型|日常身份|学校或工作类型)\s*[:：]\s*(.+)$/u.exec(line);
      if (mKind) {
        const kv = mKind[1].trim();
        workKind = /学校/u.test(kv) ? '学校' : /工作/u.test(kv) ? '工作' : /无/u.test(kv) ? '无' : '';
        continue;
      }
      const mProf = /^画像提炼\s*[:：]\s*(.+)$/u.exec(line);
      if (mProf) { profile = mProf[1].trim(); continue; }
      const mHome = /^(?:居住大带|住处大带)\s*[:：]\s*(.+)$/u.exec(line);
      if (mHome) { rawHomeLine = mHome[1].trim(); continue; }
      const mWork = /^(?:学校或工作大带|学校大带|工作大带)\s*[:：]\s*(.+)$/u.exec(line);
      if (mWork) { rawWorkLine = mWork[1].trim(); continue; }
      const mLeisure = /^(?:休闲大带|常去大带)\s*[:：]\s*(.+)$/u.exec(line);
      if (mLeisure) { rawLeisureLine = mLeisure[1].trim(); continue; }
      const mAreas = /^(?:推荐大带|建议大带|候选大带)\s*[:：]\s*(.+)$/u.exec(line);
      if (mAreas) { rawAreaLine = mAreas[1].trim(); continue; }
    }
    if (!name || isContainerCardName(name)) continue;

    const homeRecs = extractAreaRecsFromLine(rawHomeLine);
    const workRecs = /^无$/u.test(rawWorkLine) ? [] : extractAreaRecsFromLine(rawWorkLine);
    const leisureRecs = extractAreaRecsFromLine(rawLeisureLine);

    const seenCodes = new Set();
    const recommendations = [];
    for (const r of [...homeRecs, ...workRecs, ...leisureRecs, ...extractAreaRecsFromLine(rawAreaLine)]) {
      if (seenCodes.has(r.code)) continue;
      seenCodes.add(r.code);
      recommendations.push(r);
    }

    if (!recommendations.length && fallbackCodes.length) {
      for (const code of fallbackCodes) {
        const area = areaByCode.get(code);
        recommendations.push({
          code,
          areaKey: area?.areaKey || code,
          label: area?.label || code,
          reason: '默认候选片区',
        });
      }
    }

    if (!workKind) {
      if (/^无$/u.test(rawWorkLine)) workKind = '无';
      else if (SCHOOL_KEYWORD_RE.test(profile)) workKind = '学校';
      else workKind = '工作';
    }

    const fallbackKey = recommendations[0]?.areaKey || '';
    const homeAreaKeys = homeRecs.length ? homeRecs.map(r => r.areaKey) : (fallbackKey ? [fallbackKey] : []);
    const workAreaKeys = workKind === '无'
      ? []
      : (workRecs.length ? workRecs.map(r => r.areaKey) : (recommendations[1]?.areaKey ? [recommendations[1].areaKey] : homeAreaKeys));
    const leisureAreaKeys = leisureRecs.length
      ? leisureRecs.map(r => r.areaKey)
      : (recommendations.slice(0, 2).map(r => r.areaKey));

    characters.push({
      name,
      ...(aliases.length ? { aliases } : {}),
      workKind,
      profile,
      homeRecommendations: homeRecs,
      workRecommendations: workRecs,
      leisureRecommendations: leisureRecs,
      homeAreaKeys,
      workAreaKeys,
      leisureAreaKeys,
      recommendations: recommendations.slice(0, 5),
    });
  }

  const recommendedAreaKeys = [...new Set(characters.flatMap(c => c.recommendations.map(r => r.areaKey)))];
  return { warn, characters, recommendedAreaKeys };
}

export async function suggestCharacterLargeAreas({
  context = null,
  subApiConfig = {},
  apiKey = undefined,
  cards = [],
  worldEntries = [],
  characterEntries = [],
  customSummaryText = '',
  includeCardBio = false,
  includePersona = false,
  persona = null,
  selectedAreas = [],
  userHint = '',
  fetcher = globalThis.fetch,
  customSender = null,
  signal = null,
  onProgress = null,
} = {}) {
  if (!selectedAreas.length) {
    throw new Error('请先在地区范围里勾选至少一个市区或大生活带。');
  }
  const hasAnyCharInput = characterEntries.length > 0
    || Boolean(String(customSummaryText || '').trim())
    || (includeCardBio && cards.some(c => c.description || c.personality || c.scenario || !c.isContainer))
    || (includePersona && persona?.name);
  if (!hasAnyCharInput) {
    throw new Error('请先勾选想分析的角色条目、填写自拟大总结，或勾选角色卡本体／玩家人设。');
  }

  const dossier = assembleSteppedWorldbookDossier({
    cards,
    worldEntries,
    characterEntries,
    customSummaryText,
    includeCardBio,
    includePersona,
    persona,
    userHint,
  });
  const areaCatalogText = formatSelectedLargeAreasCatalog(selectedAreas);
  const areaByCode = new Map(selectedAreas.map(a => [a.code, a]));

  const reply = await sendSubApiRequest({
    context,
    config: subApiConfig,
    apiKey,
    messages: [
      { role: 'system', content: STEPPED_AREA_SUGGEST_PROMPT },
      {
        role: 'user',
        content: `${dossier}\n\n====================\n\n【所选范围大生活带目录（含一句话介绍）】\n${areaCatalogText}`,
      },
    ],
    maxTokens: 8192,
    requireEndMarker: false,
    allowWarnOnly: true,
    stream: typeof onProgress === 'function',
    onProgress,
    fetcher,
    customSender,
    signal,
  });

  const parsed = parseSuggestedLargeAreasResponse(reply.text, areaByCode);
  const hasEndMarker = /===\s*END\s*===/iu.test(reply.text);
  if (!parsed.characters.length && !parsed.warn) {
    const err = new Error('副接口未从本次回复中解析出有效角色块（可能思考耗时过长被截断或格式未对齐），可展开查看模型思考与原始回复后点「原地重试」。');
    err.rawText = reply.rawText || reply.text || '';
    err.reasoningText = reply.reasoningText || '';
    err.partialText = reply.text || '';
    err.finishReason = reply.finishReason || '';
    throw err;
  }
  return {
    ...parsed,
    truncated: !hasEndMarker && parsed.characters.length > 0,
    rawText: reply.rawText || reply.text || '',
    reasoningText: reply.reasoningText || '',
    finishReason: reply.finishReason || '',
    elapsedSec: reply.elapsedSec || 0,
  };
}

/**
 * Builds the User-Approved A1 Hybrid Compact Drill-down List for selected large areas:
 * - Small living areas (`[Bxx] 标准路径 | 小生活带` + one-line summary)
 * - Formal places WITH one-line summaries (`* Pxxx | 名字 | 分类 | 一句话介绍`)
 * - Remaining formal places WITHOUT summaries grouped compactly (`· 【分类】Pxxx 名字A、Pxxx 名字B`)
 * - 100% excludes the 495k street-corner reserve shops (`/reserve/`) and enforces `< 22,000` token single-digit-10k budget!
 */
export async function buildHybridAreaDrilldownDirectory(catalog, selectedAreas = [], {
  data = {},
  hintText = '',
  maxTokenBudget = 22000,
} = {}) {
  if (!catalog || typeof catalog.browsePage !== 'function') {
    throw new Error('当前地图目录尚未就绪。');
  }
  const areas = Array.isArray(selectedAreas) ? selectedAreas : [];
  if (!areas.length) {
    throw new Error('请先勾选至少 1 个要下钻的大生活带。');
  }

  const rootId = catalog.navigationRoot || 'navigation:root';
  const isBoardRoot = rootId === 'board:root';
  const foldedHint = foldKey(hintText);

  async function safeBrowseItems(nodeId, limit = 320) {
    try {
      const res = await catalog.browsePage(nodeId, { limit });
      return Array.isArray(res?.items) ? [...res.items] : [];
    } catch {
      return [];
    }
  }

  // Adaptive per-subzone cap so even selecting several mega hubs stays strictly under maxTokenBudget (<2.2w tokens)
  const rawSubzoneBlocks = [];
  for (const area of areas) {
    let subzoneEntities = [];
    let looseLeaves = [];

    if (area.kind === 'municipality_bucket' || area.kind === 'municipality_supplement') {
      subzoneEntities = [...(area.directSubzones || [])];
      if (area.lazyJurisdictionId) {
        const fresh = await safeBrowseItems(area.lazyJurisdictionId, 200);
        looseLeaves = fresh.filter(n => n && !isAdminDirectoryNode(n) && !isStreetCornerReserveEntity(n) && n.livingAreaRole !== 'large' && n.livingAreaRole !== 'small' && !n.hasChildren);
      } else {
        looseLeaves = (area.directLeaves || []).filter(n => n && !isStreetCornerReserveEntity(n));
      }
    } else if (area.kind === 'flat_bucket') {
      looseLeaves = (area.directLeaves || []).filter(n => n && !isStreetCornerReserveEntity(n));
    } else {
      const children = (await safeBrowseItems(area.entity.id, 300))
        .filter(c => c && !isStreetCornerReserveEntity(c));
      for (const child of children) {
        if (child.livingAreaRole === 'small' || child.hasChildren || Number(child.childCount) > 0) {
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

    for (const sub of subzoneEntities) {
      const subPath = await buildStandardAnchorPath(sub, { catalog, data }) || [area.adminPrefix, cleanName(sub)].filter(Boolean).join('·');
      rawSubzoneBlocks.push({
        area,
        entity: sub,
        standardPath: subPath,
        summary: shortSummaryHint(sub, 88),
        directLeaves: null,
      });
    }
    if (looseLeaves.length || !subzoneEntities.length) {
      const selfPath = await buildStandardAnchorPath(area.entity, { catalog, data }) || area.label;
      rawSubzoneBlocks.push({
        area,
        entity: area.entity,
        standardPath: selfPath,
        summary: shortSummaryHint(area.entity, 88) || area.summary || '',
        directLeaves: looseLeaves,
      });
    }
  }

  // Deduplicate subzones
  const uniqueSubzones = [];
  const seenSubIds = new Set();
  for (const sb of rawSubzoneBlocks) {
    const key = sb.entity?.id || sb.standardPath;
    if (seenSubIds.has(key)) continue;
    seenSubIds.add(key);
    uniqueSubzones.push(sb);
  }

  const subzoneCount = Math.max(1, uniqueSubzones.length);
  const perSubzoneCap = subzoneCount <= 6 ? 110 : subzoneCount <= 14 ? 65 : subzoneCount <= 28 ? 36 : 22;

  function scoreVenuePriority(v) {
    const name = cleanName(v);
    const vk = foldKey(name);
    if (foldedHint && vk && vk.length >= 2 && foldedHint.includes(vk)) return 100;
    const typeId = String(v.materialTypeId || v.typeId || v.peer?.materialTypeId || '');
    const cat = placeCategoryShortLabel(v);
    if (/^in\.education\b/i.test(typeId) || SCHOOL_KEYWORD_RE.test(`${name} ${cat}`)) return 85;
    if (v.kind === 'station' || v.mapRole === 'station' || /^in\.transport\.station\b/i.test(typeId)) return 80;
    if (shortSummaryHint(v, 80)) return 65;
    return 30;
  }

  const nodeByCode = new Map();
  const sections = [];
  let bSeq = 1;
  let pSeq = 1;
  let summaryVenueCount = 0;
  let compactVenueCount = 0;
  let runningTokens = 0;

  for (const sub of uniqueSubzones) {
    const bCode = `B${String(bSeq++).padStart(2, '0')}`;
    nodeByCode.set(bCode, {
      code: bCode,
      kind: 'subzone',
      entity: sub.entity,
      parentSubzone: sub.entity,
      standardPath: sub.standardPath,
    });

    let venues = Array.isArray(sub.directLeaves)
      ? sub.directLeaves
      : await safeBrowseItems(sub.entity.id, Math.max(perSubzoneCap * 2, 140));
    venues = venues.filter(v => v && v.id !== sub.entity.id && !isAdminDirectoryNode(v) && !isStreetCornerReserveEntity(v));

    if (venues.length > perSubzoneCap) {
      venues = [...venues]
        .map((v, idx) => ({ v, idx, prio: scoreVenuePriority(v) }))
        .sort((a, b) => b.prio - a.prio || a.idx - b.idx)
        .slice(0, perSubzoneCap)
        .map(x => x.v);
    }

    const headLine = `[${bCode}] ${sub.standardPath} | 小生活带/街区（可作住处与街区锚点）${sub.summary ? ` | ${sub.summary}` : ''}`;
    const lines = [headLine];
    runningTokens += estimateEntryTokens(headLine);

    const withSummary = [];
    const byCatCompact = new Map();

    for (const venue of venues) {
      if (runningTokens >= maxTokenBudget) break;
      const vSum = shortSummaryHint(venue, 84);
      const catLabel = placeCategoryShortLabel(venue);
      const vName = cleanName(venue);
      if (!vName) continue;

      const pCode = `P${String(pSeq++).padStart(3, '0')}`;
      nodeByCode.set(pCode, {
        code: pCode,
        kind: 'venue',
        entity: venue,
        parentSubzone: sub.entity,
        standardPath: '',
      });

      if (vSum) {
        const line = `  * ${pCode} | ${vName} | ${catLabel} | ${vSum}`;
        withSummary.push(line);
        summaryVenueCount += 1;
        runningTokens += estimateEntryTokens(line);
      } else {
        let bucket = byCatCompact.get(catLabel);
        if (!bucket) byCatCompact.set(catLabel, (bucket = []));
        const itemStr = `${pCode} ${vName}`;
        bucket.push(itemStr);
        compactVenueCount += 1;
        runningTokens += estimateEntryTokens(itemStr) + 1;
      }
    }

    lines.push(...withSummary);
    for (const [catLabel, items] of byCatCompact.entries()) {
      lines.push(`  · 【${catLabel}】${items.join('、')}`);
    }
    sections.push(lines.join('\n'));
  }

  const text = sections.join('\n\n');
  const estTokens = estimateEntryTokens(text);

  return {
    text,
    nodeByCode,
    stats: {
      areaCount: areas.length,
      subzoneCount: uniqueSubzones.length,
      summaryVenueCount,
      compactVenueCount,
      estTokens,
    },
  };
}

export async function parseProposedCandidatesResponse(rawText, validNodeMap = new Map(), {
  catalog = null,
  data = {},
  targetProfiles = [],
} = {}) {
  const text = String(rawText || '').trim();
  const charLineBlocks = splitStructuredCharacterBlocks(text);
  const profileByKey = new Map((targetProfiles || []).map(c => [foldKey(c.name) || c.name, c]));
  const subzoneFallback = [...validNodeMap.values()].find(n => n.kind === 'subzone') || [...validNodeMap.values()][0] || null;
  const venueFallback = [...validNodeMap.values()].find(n => n.kind === 'venue') || subzoneFallback;

  async function resolveCandidateLine(rawValue, { isHome = false } = {}) {
    const slot = parseAnchorSlotLine(rawValue);
    if (!slot) return null;
    const node = validNodeMap.get(slot.code);
    if (!node?.entity) return null;

    let finalEntity = node.entity;
    let promotedFrom = '';
    if (isHome) {
      const promoted = await promoteHomeAnchorEntity(node.entity, {
        catalog,
        parentSubzone: node.parentSubzone,
        data,
      });
      finalEntity = promoted.entity || node.entity;
      if (promoted.promoted) promotedFrom = promoted.promotedFrom;
    }

    const path = (finalEntity === node.entity && node.standardPath)
      ? node.standardPath
      : await buildStandardAnchorPath(finalEntity, { catalog, data, parentSubzone: node.parentSubzone });
    if (!path) return null;

    let rawNote = String(slot.note || '').trim();
    let storyName = String(slot.storyName || '').trim();
    if (!storyName) {
      const storyMatch = /^(?:故事(?:内)?称呼|故事名)\s*[=:：]\s*([^|｜，,]+?)(?:\s*[|｜，,]\s*(.*))?$/u.exec(rawNote);
      if (storyMatch) {
        storyName = sanitizePlainNote(storyMatch[1] || '', 24);
        rawNote = String(storyMatch[2] || '').trim();
      }
    }

    return {
      code: slot.code,
      entityId: finalEntity.id || '',
      placeName: cleanName(finalEntity),
      path,
      ...(storyName ? { storyName } : {}),
      note: sanitizePlainNote(rawNote, 22),
      ...(promotedFrom ? { promotedFrom } : {}),
    };
  }

  function dedupCandidates(list) {
    const out = [];
    const seen = new Set();
    for (const item of list) {
      if (!item?.path) continue;
      const k = foldKey(item.path) || item.path;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(item);
    }
    return out;
  }

  const results = [];
  const seenResultKeys = new Set();
  for (const lines of charLineBlocks) {
    let name = '';
    let aliases = [];
    let rawWorkKind = '';
    const rawHomes = [];
    const rawWorks = [];
    const rawHangouts = [];

    for (const line of lines) {
      const mName = /^角色全名\s*[:：]\s*(.+)$/u.exec(line);
      if (mName) { name = mName[1].trim(); continue; }
      const mAlias = /^(?:常用简称|故事简称|简称)\s*[:：]\s*(.+)$/u.exec(line);
      if (mAlias) {
        const rawA = mAlias[1].trim();
        if (rawA && !/^无$/u.test(rawA)) {
          aliases = rawA.split(/[,，、/／;；]+/u).map(s => s.trim()).filter(Boolean);
        }
        continue;
      }
      const mKind = /^(?:单位类型|学校或工作类型)\s*[:：]\s*(.+)$/u.exec(line);
      if (mKind) { rawWorkKind = mKind[1].trim(); continue; }
      const mHome = /^住处(?:候选\s*\d*)?\s*[:：]\s*(.+)$/u.exec(line);
      if (mHome) { rawHomes.push(mHome[1].trim()); continue; }
      const mWork = /^(?:学校或工作|学校|工作)(?:候选\s*\d*)?\s*[:：]\s*(.+)$/u.exec(line);
      if (mWork) { rawWorks.push(mWork[1].trim()); continue; }
      const mHang = /^常去(?:处)?(?:候选\s*\d*|\s*\d+)?\s*[:：]\s*(.+)$/u.exec(line);
      if (mHang) { rawHangouts.push(mHang[1].trim()); continue; }
    }

    if (!name || isContainerCardName(name)) continue;
    const prof = profileByKey.get(foldKey(name) || name);

    const homeCandidates = dedupCandidates(
      (await Promise.all(rawHomes.map(r => resolveCandidateLine(r, { isHome: true })))).filter(Boolean)
    );
    if (!homeCandidates.length && subzoneFallback) {
      const fb = await resolveCandidateLine(`${subzoneFallback.code} | 日常居住的街区公寓`, { isHome: true });
      if (fb) homeCandidates.push(fb);
    }

    const workCandidates = dedupCandidates(
      (await Promise.all(rawWorks.map(r => resolveCandidateLine(r, { isHome: false })))).filter(Boolean)
    );

    let workKind = '无';
    if (/学校/u.test(rawWorkKind)) workKind = '学校';
    else if (/工作/u.test(rawWorkKind)) workKind = '工作';
    else if (workCandidates.length) {
      const firstNode = validNodeMap.get(workCandidates[0].code);
      workKind = inferWorkOrSchoolKind(firstNode?.entity, workCandidates[0].note, prof?.profile || '');
    }
    if (!workCandidates.length) workKind = '无';

    const hangoutCandidates = dedupCandidates(
      (await Promise.all(rawHangouts.map(r => resolveCandidateLine(r, { isHome: false })))).filter(Boolean)
    );
    if (!hangoutCandidates.length && venueFallback) {
      const fb = await resolveCandidateLine(`${venueFallback.code} | 休息日顺路常去的地方`, { isHome: false });
      if (fb) hangoutCandidates.push(fb);
    }

    const resolvedName = prof?.name || name;
    const dedupCharKey = foldKey(resolvedName) || resolvedName;
    // Skip truncated tail stubs that have a character header line but zero actual B/P candidate lines
    if (!rawHomes.length && !rawWorks.length && !rawHangouts.length) continue;
    if (seenResultKeys.has(dedupCharKey)) continue;
    seenResultKeys.add(dedupCharKey);

    const finalAliases = aliases.length
      ? aliases.filter(a => a !== resolvedName)
      : (Array.isArray(prof?.aliases) ? [...prof.aliases] : []);

    results.push({
      name: resolvedName,
      ...(finalAliases.length ? { aliases: finalAliases } : {}),
      ...(prof?.isPlayerPersona ? { isPlayerPersona: true } : {}),
      profile: prof?.profile || '',
      workKind,
      homeCandidates,
      selectedHomeIdx: 0,
      workCandidates,
      selectedWorkIdx: 0,
      hangoutCandidates,
      selectedHangoutIndices: hangoutCandidates.length >= 2 ? [0, 1] : (hangoutCandidates.length === 1 ? [0] : []),
    });
  }

  return results;
}

export async function proposeCharacterAnchorCandidates({
  context = null,
  catalog,
  data = {},
  subApiConfig = {},
  apiKey = undefined,
  targetCharacters = [],
  characterDossierText = '',
  selectedAreas = [],
  userFeedback = '',
  maxTokenBudget = 22000,
  fetcher = globalThis.fetch,
  customSender = null,
  signal = null,
  onProgress = null,
} = {}) {
  if (!selectedAreas.length) {
    throw new Error('请先勾选至少 1 个要下钻的大生活带。');
  }

  const allTargets = Array.isArray(targetCharacters) ? targetCharacters : [];
  // When 4+ characters are queued at once, split into mini-batches of 2 characters per request
  // and scope each mini-batch's drilldown directory strictly to those characters' bound areas!
  // This prevents cross-character place leakage AND stops thinking models from exhausting 8192 tokens.
  const batchSize = allTargets.length > 3 ? 2 : Math.max(1, allTargets.length || 1);
  const batches = [];
  if (allTargets.length > 0) {
    for (let i = 0; i < allTargets.length; i += batchSize) {
      batches.push(allTargets.slice(i, i + batchSize));
    }
  } else {
    batches.push([]);
  }

  const areaByKey = new Map(selectedAreas.map(a => [a.areaKey, a]));
  const combinedCandidates = [];
  const seenCharFold = new Set();
  const rawReplies = [];
  const reasoningReplies = [];
  let totalAreaSet = new Set();
  let totalSubzones = 0;
  let maxEstTokens = 0;
  let anyTruncated = false;
  let lastBatchError = null;

  for (let bIdx = 0; bIdx < batches.length; bIdx += 1) {
    if (signal?.aborted) break;
    const batchChars = batches[bIdx];

    // Scope drilldown areas to this mini-batch's own bound areas if available
    const batchAreaKeySet = new Set();
    for (const c of batchChars) {
      if (Array.isArray(c.boundAreaKeys)) {
        for (const ak of c.boundAreaKeys) {
          if (areaByKey.has(ak)) batchAreaKeySet.add(ak);
        }
      }
    }
    const batchAreas = batchAreaKeySet.size > 0
      ? [...batchAreaKeySet].map(k => areaByKey.get(k)).filter(Boolean)
      : selectedAreas;
    for (const a of batchAreas) totalAreaSet.add(a.areaKey || a.label);

    const drilldown = await buildHybridAreaDrilldownDirectory(catalog, batchAreas, {
      data,
      hintText: `${batchChars.map(c => `${c.name} ${c.profile || ''}`).join('\n')}\n${characterDossierText}\n${userFeedback}`,
      maxTokenBudget,
    });
    totalSubzones += drilldown.stats?.subzoneCount || 0;
    maxEstTokens = Math.max(maxEstTokens, drilldown.stats?.estTokens || 0);

    const profileLines = batchChars
      .map(c => {
        const bound = Array.isArray(c.boundAreaLabels) && c.boundAreaLabels.length
          ? `（指定下钻大生活带：${c.boundAreaLabels.join('、')}）`
          : '';
        return `- ${c.name}${c.profile ? `：${c.profile}` : ''}${bound}`;
      })
      .join('\n');
    const feedbackSection = String(userFeedback || '').trim()
      ? `\n\n【玩家具体选址要求（必须优先满足）】\n${String(userFeedback).trim()}`
      : '';

    const userContent = [
      '【本次待选址角色画像与设定（请只为以下角色生成独立候选块，每人一段 === CANDIDATES === ... === END ===）】',
      profileLines || '（请根据下方角色设定提取）',
      characterDossierText ? `\n${characterDossierText}` : '',
      feedbackSection,
      '',
      '====================',
      '',
      '【候选片区小生活带与正式地点清单】',
      drilldown.text,
    ].filter(Boolean).join('\n');

    const batchPrefixLabel = batches.length > 1
      ? `（第 ${bIdx + 1}/${batches.length} 组：${batchChars.map(c => c.name).join('、')}）`
      : '';

    try {
      const reply = await sendSubApiRequest({
        context,
        config: subApiConfig,
        apiKey,
        messages: [
          { role: 'system', content: STEPPED_CANDIDATES_PROPOSE_PROMPT },
          { role: 'user', content: userContent },
        ],
        maxTokens: 8192,
        requireEndMarker: false,
        stream: typeof onProgress === 'function',
        onProgress: typeof onProgress === 'function'
          ? prog => onProgress({
              ...prog,
              batchLabel: batchPrefixLabel,
              reasoningText: [...reasoningReplies, prog.reasoningText ? `${batchPrefixLabel}\n${prog.reasoningText}` : ''].filter(Boolean).join('\n\n---\n\n'),
              partialText: [...rawReplies, prog.partialText ? `${batchPrefixLabel}\n${prog.partialText}` : ''].filter(Boolean).join('\n\n'),
            })
          : null,
        fetcher,
        customSender,
        signal,
      });

      if (reply.reasoningText) {
        reasoningReplies.push(batchPrefixLabel ? `${batchPrefixLabel}\n${reply.reasoningText}` : reply.reasoningText);
      }
      if (reply.rawText || reply.text) {
        rawReplies.push(batchPrefixLabel ? `${batchPrefixLabel}\n${reply.rawText || reply.text}` : (reply.rawText || reply.text));
      }
      if (!/===\s*END\s*===/iu.test(reply.text || '')) {
        anyTruncated = true;
      }

      const parsedBatch = await parseProposedCandidatesResponse(reply.text, drilldown.nodeByCode, {
        catalog,
        data,
        targetProfiles: batchChars.length ? batchChars : allTargets,
      });
      const batchAllow = batches.length > 1 && batchChars.length
        ? new Set(batchChars.map(c => foldKey(c.name) || c.name))
        : null;
      for (const item of parsedBatch) {
        const fk = foldKey(item.name) || item.name;
        if (batchAllow && !batchAllow.has(fk)) continue;
        if (seenCharFold.has(fk)) continue;
        seenCharFold.add(fk);
        combinedCandidates.push(item);
      }
    } catch (batchErr) {
      if (batchErr?.name === 'AbortError' || signal?.aborted) throw batchErr;
      lastBatchError = batchErr;
      anyTruncated = true;
      if (batchErr?.reasoningText) {
        reasoningReplies.push(batchPrefixLabel ? `${batchPrefixLabel}\n${batchErr.reasoningText}` : batchErr.reasoningText);
      }
      if (batchErr?.rawText || batchErr?.partialText) {
        const partial = batchErr.rawText || batchErr.partialText;
        rawReplies.push(batchPrefixLabel ? `${batchPrefixLabel}\n${partial}` : partial);
        // Salvage any valid characters emitted before the error/truncation!
        const salvaged = await parseProposedCandidatesResponse(batchErr.partialText || partial, drilldown.nodeByCode, {
          catalog,
          data,
          targetProfiles: batchChars.length ? batchChars : allTargets,
        });
        const batchAllow = batches.length > 1 && batchChars.length
          ? new Set(batchChars.map(c => foldKey(c.name) || c.name))
          : null;
        for (const item of salvaged) {
          const fk = foldKey(item.name) || item.name;
          if (batchAllow && !batchAllow.has(fk)) continue;
          if (seenCharFold.has(fk)) continue;
          seenCharFold.add(fk);
          combinedCandidates.push(item);
        }
      }
    }
  }

  const missingCharacterNames = allTargets
    .map(c => c.name)
    .filter(n => n && !seenCharFold.has(foldKey(n) || n));

  if (!combinedCandidates.length) {
    const baseMsg = lastBatchError?.message || '副接口未返回有效的候选据点，可展开查看模型思考与原始回复后点「原地重试」。';
    const err = new Error(baseMsg);
    err.reasoningText = reasoningReplies.join('\n\n---\n\n');
    err.rawText = rawReplies.join('\n\n---\n\n');
    err.partialText = err.rawText;
    throw err;
  }

  return {
    candidateSets: combinedCandidates,
    missingCharacterNames,
    truncated: anyTruncated || missingCharacterNames.length > 0,
    lastErrorMessage: lastBatchError?.message || '',
    reasoningText: reasoningReplies.join('\n\n---\n\n'),
    rawText: rawReplies.join('\n\n---\n\n'),
    directoryStats: {
      areaCount: totalAreaSet.size || selectedAreas.length,
      subzoneCount: totalSubzones,
      estTokens: maxEstTokens,
    },
  };
}

export function materializeCandidateSelection(candRecord) {
  if (!candRecord || !String(candRecord.name || '').trim()) return null;
  const homePick = candRecord.homeCandidates?.[candRecord.selectedHomeIdx ?? 0] || candRecord.homeCandidates?.[0] || null;
  const workPick = candRecord.workKind === '无'
    ? null
    : (candRecord.workCandidates?.[candRecord.selectedWorkIdx ?? 0] || candRecord.workCandidates?.[0] || null);
  const hangIndices = Array.isArray(candRecord.selectedHangoutIndices)
    ? candRecord.selectedHangoutIndices
    : [0];
  const hangouts = hangIndices
    .map(i => candRecord.hangoutCandidates?.[i])
    .filter(Boolean)
    .slice(0, 2)
    .map(h => ({ ...h }));

  const aliases = Array.isArray(candRecord.aliases)
    ? candRecord.aliases.map(s => String(s || '').trim()).filter(Boolean)
    : (typeof candRecord.aliases === 'string'
      ? candRecord.aliases.split(/[,，、/／;；]+/u).map(s => s.trim()).filter(Boolean)
      : []);

  return {
    name: String(candRecord.name).trim(),
    ...(aliases.length ? { aliases } : {}),
    ...(candRecord.isPlayerPersona ? { isPlayerPersona: true } : {}),
    profile: String(candRecord.profile || '').trim(),
    home: homePick ? { ...homePick } : null,
    workKind: workPick ? (candRecord.workKind === '学校' ? '学校' : '工作') : '无',
    workOrSchool: workPick ? { ...workPick } : null,
    hangouts,
  };
}

/**
 * Merges a newly selected batch of character anchors into the existing accumulated anchor list
 * without wiping previously configured characters from earlier batches or existing worldbook entries.
 */
export function mergeCharacterAnchors(existingAnchors = [], incomingAnchors = []) {
  const normAliases = raw => Array.isArray(raw)
    ? raw.map(s => String(s || '').trim()).filter(Boolean)
    : (typeof raw === 'string' ? raw.split(/[,，、/／;；]+/u).map(s => s.trim()).filter(Boolean) : []);

  const merged = (Array.isArray(existingAnchors) ? existingAnchors : []).map(c => {
    const aliases = normAliases(c?.aliases);
    return {
      name: String(c?.name || '').trim(),
      ...(aliases.length ? { aliases } : {}),
      ...(c?.isPlayerPersona ? { isPlayerPersona: true } : {}),
      profile: String(c?.profile || '').trim(),
      home: c?.home ? { ...c.home } : null,
      workKind: c?.workOrSchool ? (c.workKind === '学校' ? '学校' : '工作') : '无',
      workOrSchool: c?.workOrSchool ? { ...c.workOrSchool } : null,
      hangouts: Array.isArray(c?.hangouts) ? c.hangouts.filter(Boolean).slice(0, 2).map(h => ({ ...h })) : [],
    };
  }).filter(c => c.name);

  const indexByKey = new Map(merged.map((c, idx) => [foldKey(c.name) || c.name, idx]));

  for (const rawIn of incomingAnchors || []) {
    if (!rawIn || !String(rawIn.name || '').trim()) continue;
    const aliases = normAliases(rawIn.aliases);
    const cleanIn = {
      name: String(rawIn.name).trim(),
      ...(aliases.length ? { aliases } : {}),
      ...(rawIn.isPlayerPersona ? { isPlayerPersona: true } : {}),
      profile: String(rawIn.profile || '').trim(),
      home: rawIn.home ? { ...rawIn.home } : null,
      workKind: rawIn.workOrSchool ? (rawIn.workKind === '学校' ? '学校' : '工作') : '无',
      workOrSchool: rawIn.workOrSchool ? { ...rawIn.workOrSchool } : null,
      hangouts: Array.isArray(rawIn.hangouts) ? rawIn.hangouts.filter(Boolean).slice(0, 2).map(h => ({ ...h })) : [],
    };
    const key = foldKey(cleanIn.name) || cleanIn.name;
    if (indexByKey.has(key)) {
      const idx = indexByKey.get(key);
      if (!cleanIn.profile && merged[idx].profile) cleanIn.profile = merged[idx].profile;
      if (!cleanIn.aliases?.length && merged[idx].aliases?.length) cleanIn.aliases = [...merged[idx].aliases];
      merged[idx] = cleanIn;
    } else {
      indexByKey.set(key, merged.length);
      merged.push(cleanIn);
    }
  }

  return merged;
}

export function collectForbiddenSharedWorldbookNames(ctx = {}, doc = null) {
  const names = typeof ctx.getWorldInfoNames === 'function' ? ctx.getWorldInfoNames() : [];
  const globalSelected = new Set(
    (Array.isArray(ctx.extensionSettings?.world_info?.globalSelect) ? ctx.extensionSettings.world_info.globalSelect : [])
      .map(s => String(s || '').trim())
      .filter(Boolean)
  );
  const selectEl = doc?.getElementById?.('world_info');
  if (selectEl?.selectedOptions) {
    for (const opt of selectEl.selectedOptions) {
      const rawVal = String(opt.value ?? '').trim();
      const idx = rawVal !== '' ? Number(rawVal) : NaN;
      const fromIdx = Number.isInteger(idx) && idx >= 0 && names[idx] ? names[idx] : '';
      const label = String(fromIdx || opt.textContent || '').trim();
      if (label) globalSelected.add(label);
    }
  }
  return new Set([
    companionWorldbookTitle,
    companionWorldbookTitle.toLowerCase(),
    ...globalSelected,
    ...[...globalSelected].map(s => s.toLowerCase()),
  ]);
}

function isCompanionMacroWorldbookData(bookData) {
  const entries = bookData?.entries && typeof bookData.entries === 'object'
    ? Object.values(bookData.entries).filter(e => e && typeof e === 'object')
    : [];
  if (!entries.length) return false;
  const hasLjMacro = entries.some(e => /\{\{livingjapan\}\}/i.test(String(e.content || '')));
  if (!hasLjMacro) return false;
  // Section 12(五)(1): If the character's own bound worldbook was explicitly patched via
  // "跳过挂全局，直接补入当前绑定角色书" ('【Living Japan】展开宏&提示词注入位置'), or already contains
  // character anchors or any non-internal character/world lore entries, it is NOT a standalone companion macro book!
  const explicitlyPatchedCharBook = entries.some(e =>
    String(e.comment || '').trim() === '【Living Japan】展开宏&提示词注入位置'
    || String(e.comment || '').trim() === ANCHOR_ENTRY_COMMENT
    || String(e.content || '').includes('[角色常驻活动据点]')
  );
  if (explicitlyPatchedCharBook) return false;
  const hasCharacterOrWorldLore = entries.some(e => {
    const cmt = String(e.comment || '').trim();
    if (cmt.includes('random池') || cmt.includes('别开')) return false;
    return !isInternalLivingJapanEntry(e);
  });
  return !hasCharacterOrWorldLore;
}

function sanitizeBookNameForCharacter(rawCardName, forbiddenNames = new Set()) {
  const base = String(rawCardName || '角色')
    .replace(/[<>:"/\\|?*\x00-\x1f]/gu, '_')
    .trim() || '角色';
  let candidate = `${base}_角色世界书`;
  if (!forbiddenNames.has(base) && !forbiddenNames.has(base.toLowerCase())) {
    candidate = base;
  }
  let seq = 2;
  while (forbiddenNames.has(candidate) || forbiddenNames.has(candidate.toLowerCase())) {
    candidate = `${base}_角色世界书_${seq++}`;
  }
  return candidate;
}

function syncBoundWorldDomIfActive(doc, isCurrentActiveCard, bookName) {
  if (!doc || !isCurrentActiveCard || !bookName) return;
  try {
    const selectEl = doc.getElementById('character_world');
    if (selectEl && selectEl.tagName === 'SELECT') {
      let hasOpt = [...selectEl.options].some(o => o.value === bookName || String(o.textContent || '').trim() === bookName);
      if (!hasOpt) {
        const opt = doc.createElement('option');
        opt.value = bookName;
        opt.textContent = bookName;
        selectEl.append(opt);
      }
      selectEl.value = bookName;
    }
    for (const btnId of ['set_character_world', 'world_button']) {
      doc.getElementById(btnId)?.classList?.add('world_set');
    }
  } catch {
    // Non-fatal UI sync
  }
}

function upsertTopAnchorEntryInBookData(bookData, contentText) {
  const data = bookData && typeof bookData === 'object' ? bookData : {};
  const entriesObj = data.entries && typeof data.entries === 'object' ? data.entries : {};
  data.entries = entriesObj;

  const matchingKeys = Object.keys(entriesObj).filter(k => {
    const e = entriesObj[k];
    if (!e || typeof e !== 'object') return false;
    return String(e.comment || '').trim() === ANCHOR_ENTRY_COMMENT
      || String(e.content || '').includes('[角色常驻活动据点]');
  });

  // Deduplicate any accidental extra anchor entries so they never stack
  for (let i = 1; i < matchingKeys.length; i++) {
    delete entriesObj[matchingKeys[i]];
  }

  const remainingEntries = Object.values(entriesObj).filter(e => e && typeof e === 'object');

  if (matchingKeys.length > 0) {
    const targetKey = matchingKeys[0];
    const existing = entriesObj[targetKey];
    existing.comment = ANCHOR_ENTRY_COMMENT;
    existing.content = contentText;
    existing.constant = true;
    existing.disable = false;
    existing.position = 0; // Before Char Defs (角色定义前)
    existing.order = 5;
    existing.excludeRecursion = true;
    existing.preventRecursion = true;
    existing.delayUntilRecursion = 0;
    existing.probability = 100;
    existing.useProbability = true;
    existing.addMemo = true;
    existing.key = Array.isArray(existing.key) ? existing.key : [];
    existing.keysecondary = Array.isArray(existing.keysecondary) ? existing.keysecondary : [];
    return { data, createdNewEntry: false, uid: existing.uid };
  }

  const existingUids = remainingEntries.map(e => Number(e.uid)).filter(Number.isFinite);
  const nextUid = existingUids.length ? Math.max(...existingUids) + 1 : 0;

  // Place visually at displayIndex 0 at top of World Info editor list
  const hasZeroDisplay = remainingEntries.some(e => Number(e.displayIndex) === 0);
  if (hasZeroDisplay) {
    for (const e of remainingEntries) {
      if (Number.isFinite(Number(e.displayIndex))) {
        e.displayIndex = Number(e.displayIndex) + 1;
      }
    }
  }

  entriesObj[String(nextUid)] = {
    uid: nextUid,
    key: [],
    keysecondary: [],
    comment: ANCHOR_ENTRY_COMMENT,
    content: contentText,
    constant: true,
    vectorized: false,
    selective: true,
    selectiveLogic: 0,
    addMemo: true,
    order: 5,
    position: 0, // Before Char Defs (角色定义前)
    disable: false,
    ignoreBudget: false,
    excludeRecursion: true,
    preventRecursion: true,
    matchPersonaDescription: false,
    matchCharacterDescription: false,
    matchCharacterPersonality: false,
    matchCharacterDepthPrompt: false,
    matchScenario: false,
    matchCreatorNotes: false,
    delayUntilRecursion: 0,
    probability: 100,
    useProbability: true,
    depth: 4,
    outletName: '',
    group: '',
    groupOverride: false,
    groupWeight: 100,
    scanDepth: null,
    caseSensitive: null,
    matchWholeWords: null,
    useGroupScoring: null,
    automationId: '',
    role: 0,
    sticky: null,
    cooldown: null,
    delay: null,
    triggers: [],
    displayIndex: 0,
  };

  return { data, createdNewEntry: true, uid: nextUid };
}

/**
 * Writes `[角色常驻活动据点]` in-place to the active character card's default primary worldbook top
 * (`position: 0` Before Char Defs, `order: 5`, `constant: true`, `excludeRecursion: true`, `preventRecursion: true`).
 * If the character has no bound primary worldbook (or is mistakenly bound to a global/companion worldbook),
 * automatically creates a dedicated character-named worldbook and binds it to the character card.
 * Never writes to global worldbooks or the Living Japan companion worldbook.
 */
export async function saveAnchorsToCharacterPrimaryWorldbook({
  context,
  characterAnchors = [],
  doc = globalThis.document,
} = {}) {
  const ctx = (typeof context === 'function' ? context() : context) || {};
  if (typeof ctx.loadWorldInfo !== 'function' || typeof ctx.saveWorldInfo !== 'function') {
    throw new Error('当前环境未连接酒馆世界书保存接口。');
  }

  const contentText = buildAnchorWorldbookEntryText(characterAnchors);
  if (!contentText) {
    throw new Error('还没有可保存的角色常驻据点内容。');
  }

  const chars = Array.isArray(ctx.characters) ? ctx.characters : [];
  const groups = Array.isArray(ctx.groups) ? ctx.groups : [];
  const targetCardRefs = [];

  if (ctx.groupId != null && ctx.groupId !== '') {
    try { await ctx.unshallowGroupMembers?.(ctx.groupId); } catch {}
    const grp = groups.find(g => String(g?.id) === String(ctx.groupId));
    const disabled = new Set(Array.isArray(grp?.disabled_members) ? grp.disabled_members : []);
    for (const avatar of grp?.members || []) {
      if (disabled.has(avatar)) continue;
      const idx = chars.findIndex(c => c?.avatar === avatar);
      if (idx >= 0 && chars[idx]) targetCardRefs.push({ chid: idx, card: chars[idx] });
    }
  } else if (ctx.characterId !== undefined && ctx.characterId !== null && ctx.characterId !== '') {
    const chid = Number(ctx.characterId);
    try { await ctx.unshallowCharacter?.(chid); } catch {}
    if (chars[chid]) targetCardRefs.push({ chid, card: chars[chid] });
  }

  if (!targetCardRefs.length) {
    throw new Error('未找到当前聊天的角色卡，无法绑定并写入角色主世界书。');
  }

  const forbiddenSharedNames = collectForbiddenSharedWorldbookNames(ctx, doc);

  const existingBookNames = new Set(
    (typeof ctx.getWorldInfoNames === 'function' ? ctx.getWorldInfoNames() : [])
      .map(s => String(s || '').trim())
      .filter(Boolean)
  );

  // Lead character card receives the primary worldbook write (in 1-on-1 chat it's the active card;
  // in group chat, if members share a worldbook or we write to lead/matched member books without duplicating).
  const leadRef = targetCardRefs[0];
  let targetBookName = resolveCharacterPrimaryWorldbookName(leadRef.card);
  let createdNewBook = false;
  let loadedData = null;

  let isForbiddenBook = Boolean(
    targetBookName && (
      forbiddenSharedNames.has(targetBookName)
      || forbiddenSharedNames.has(targetBookName.toLowerCase())
    )
  );

  if (targetBookName && !isForbiddenBook) {
    try {
      loadedData = await ctx.loadWorldInfo(targetBookName);
    } catch {
      loadedData = null;
    }
    // Section 12(五)(1): Only block pure standalone/renamed companion macro worldbooks that have zero character lore
    // and were NOT explicitly patched into the character's bound book via "直接补入当前角色书".
    if (loadedData && isCompanionMacroWorldbookData(loadedData)) {
      isForbiddenBook = true;
    }
  }

  if (!targetBookName || isForbiddenBook) {
    const taken = new Set([...forbiddenSharedNames, ...existingBookNames, ...[...existingBookNames].map(s => s.toLowerCase())]);
    targetBookName = sanitizeBookNameForCharacter(leadRef.card?.name || leadRef.card?.data?.name || '角色', taken);
    loadedData = { entries: {} };
    await ctx.saveWorldInfo(targetBookName, loadedData, true);
    createdNewBook = true;

    leadRef.card.world = targetBookName;
    ((leadRef.card.data ||= {}).extensions ||= {}).world = targetBookName;
    if (typeof ctx.writeExtensionField === 'function') {
      await ctx.writeExtensionField(leadRef.chid, 'world', targetBookName);
    }
    syncBoundWorldDomIfActive(doc, Number(ctx.characterId) === Number(leadRef.chid), targetBookName);
  }

  if (!loadedData || typeof loadedData !== 'object') {
    loadedData = { entries: {} };
  }

  const { data: updatedData, createdNewEntry, uid } = upsertTopAnchorEntryInBookData(loadedData, contentText);
  await ctx.saveWorldInfo(targetBookName, updatedData, true);
  try { await ctx.updateWorldInfoList?.(); } catch {}
  try { await ctx.reloadWorldInfoEditor?.(targetBookName); } catch {}

  return {
    bookName: targetBookName,
    createdNewBook,
    createdNewEntry,
    uid,
    contentText,
  };
}

export async function bindOrCreatePrimaryWorldbookForActiveCard({
  context,
  mode = 'create',
  targetBookName = '',
  doc = globalThis.document,
} = {}) {
  const ctx = (typeof context === 'function' ? context() : context) || {};
  if (typeof ctx.loadWorldInfo !== 'function' || typeof ctx.saveWorldInfo !== 'function') {
    throw new Error('当前环境未连接酒馆世界书接口。');
  }
  const chars = Array.isArray(ctx.characters) ? ctx.characters : [];
  const chid = (ctx.characterId !== undefined && ctx.characterId !== null && ctx.characterId !== '')
    ? Number(ctx.characterId)
    : -1;
  if (chid < 0 || !chars[chid]) {
    throw new Error('当前未打开单角色聊天卡，请先进入角色聊天后再绑定主世界书。');
  }
  try { await ctx.unshallowCharacter?.(chid); } catch {}
  const card = chars[chid];
  const forbidden = collectForbiddenSharedWorldbookNames(ctx, doc);
  const existingNames = (typeof ctx.getWorldInfoNames === 'function' ? ctx.getWorldInfoNames() : [])
    .map(s => String(s || '').trim())
    .filter(Boolean);

  let finalBookName = '';
  let createdNewBook = false;

  if (mode === 'bind') {
    const requested = String(targetBookName || '').trim();
    if (!requested) throw new Error('请选择要绑定的世界书名称。');
    if (forbidden.has(requested) || forbidden.has(requested.toLowerCase())) {
      throw new Error('不能把全局世界书或配套宏世界书设成角色私有主世界书。');
    }
    finalBookName = requested;
  } else {
    const taken = new Set([...forbidden, ...existingNames, ...existingNames.map(s => s.toLowerCase())]);
    finalBookName = sanitizeBookNameForCharacter(card?.name || card?.data?.name || '角色', taken);
    await ctx.saveWorldInfo(finalBookName, { entries: {} }, true);
    createdNewBook = true;
  }

  card.world = finalBookName;
  ((card.data ||= {}).extensions ||= {}).world = finalBookName;
  if (typeof ctx.writeExtensionField === 'function') {
    await ctx.writeExtensionField(chid, 'world', finalBookName);
  }
  syncBoundWorldDomIfActive(doc, true, finalBookName);
  try { await ctx.updateWorldInfoList?.(); } catch {}

  return { bookName: finalBookName, createdNewBook };
}

export async function clearAllAnchorsFromPrimaryWorldbook({
  context,
  doc = globalThis.document,
} = {}) {
  const ctx = (typeof context === 'function' ? context() : context) || {};
  if (typeof ctx.loadWorldInfo !== 'function' || typeof ctx.saveWorldInfo !== 'function') {
    throw new Error('当前环境未连接酒馆世界书接口。');
  }
  const chars = Array.isArray(ctx.characters) ? ctx.characters : [];
  const chid = (ctx.characterId !== undefined && ctx.characterId !== null && ctx.characterId !== '')
    ? Number(ctx.characterId)
    : -1;
  const card = chid >= 0 ? chars[chid] : null;
  const bookName = card ? resolveCharacterPrimaryWorldbookName(card) : '';
  if (!bookName) return { ok: true, removed: 0, bookName: '' };
  const data = await ctx.loadWorldInfo(bookName);
  if (!data || typeof data.entries !== 'object' || !data.entries) return { ok: true, removed: 0, bookName };
  let removed = 0;
  for (const [k, entry] of Object.entries(data.entries)) {
    const cmt = String(entry?.comment || '').trim();
    const body = String(entry?.content || '');
    if (cmt === ANCHOR_ENTRY_COMMENT || body.includes('[角色常驻活动据点]')) {
      delete data.entries[k];
      removed += 1;
    }
  }
  if (removed > 0) {
    await ctx.saveWorldInfo(bookName, data, true);
    try { await ctx.reloadWorldInfoEditor?.(bookName); } catch {}
  }
  return { ok: true, removed, bookName };
}
