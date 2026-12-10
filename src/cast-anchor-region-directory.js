// Region scopes and compact area directories used during stepped anchor selection.
import { stageScopeGroup, stageScopeAreas } from './cast-anchor-stage-priority.js';
import { estimateEntryTokens } from './cast-character-reader.js';
import {
  SCHOOL_KEYWORD_RE,
  cleanName,
  foldKey,
  appendUniqueSegment,
  adminPrefixSegments,
  buildStandardAnchorPath,
  isValidHomeGeographicAnchor,
  isAdminDirectoryNode,
  shortSummaryHint,
  isStreetCornerReserveEntity,
  placeCategoryShortLabel,
  buildSpatialAnchorCatalog,
} from './cast-anchor-spatial-catalog.js';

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

  const priority = stageScopeGroup(data.fictionalStages, catalog);
  const stageGroups = priority.scopes.length ? [priority] : [];
  const stageScopes = priority.scopes.map(s => [s.id,s]);
  const stageIds = priority.scopes.map(s => s.id);
  if (isBoardRoot) {
    const boardName = catalog.regions?.()?.[0]?.name || '当前独立舞台';
    const scopeId = 'board:all';
    return {
      isFlatBoard: true,
      groups: [...stageGroups, {
        id: 'board:group',
        name: boardName,
        scopes: [{ id: scopeId, name: boardName, fullLabel: boardName, node: { id: rootId, name: boardName } }],
      }],
      scopeById: new Map([...stageScopes, [scopeId, { id: scopeId, name: boardName, fullLabel: boardName, isBoardRoot: true, node: { id: rootId, name: boardName } }]]),
      defaultScopeIds: [...stageIds, scopeId],
    };
  }

  const topNodes = (await safeBrowse(rootId, { limit: 260 })).filter(n => n && n.id !== rootId && isRegionAvailable(n));
  const rawAdminTop = topNodes.filter(n => isAdminDirectoryNode(n) && n.id !== catalog.unassignedId);
  const nonAdminTop = topNodes.filter(n => !isAdminDirectoryNode(n) || n.id === catalog.unassignedId);

  // Peel macro `navigation-region` nodes (e.g. 关东地方 / 近畿地方) so `prefectureTop` always starts at 都道府县 level!
  const prefectureTop = [];
  const regionByPrefecture = new Map();
  for (const node of rawAdminTop) {
    if (node.kind === 'navigation-region' || node.isNavigation || node.browseOnly) {
      const subPrefs = (await safeBrowse(node.id, { limit: 64, administrativeOnly: true }))
        .filter(p => p && isAdminDirectoryNode(p) && p.id !== catalog.unassignedId && isRegionAvailable(p));
      for (const pref of subPrefs) regionByPrefecture.set(pref.id, cleanName(node));
      prefectureTop.push(...subPrefs);
    } else {
      prefectureTop.push(node);
    }
  }

  const groups = [...stageGroups];
  const scopeById = new Map(stageScopes);

  for (const top of prefectureTop) {
    const topName = cleanName(top);
    const level1Admin = (await safeBrowse(top.id, { limit: 260, administrativeOnly: true }))
      .filter(n => n && isAdminDirectoryNode(n) && n.id !== catalog.unassignedId && isRegionAvailable(n));

    if (!level1Admin.length) {
      if (top.isNavigation || top.browseOnly || top.kind === 'navigation-region') continue;
      const scope = { id: top.id, name: topName, fullLabel: topName, groupName: topName, summary: String(top.summary || '').trim(), node: top };
      scopeById.set(scope.id, scope);
      groups.push({ id: top.id, name: topName, regionName: regionByPrefecture.get(top.id), summary: String(top.summary || '').trim(), scopes: [scope] });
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
      groups.push({ id: top.id, name: topName, regionName: regionByPrefecture.get(top.id), summary: String(top.summary || '').trim(), scopes: expandedScopes });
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
  const defaultScopeIds = allScopeIds.length <= 10 ? allScopeIds : stageIds;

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

  if (index.isFlatBoard && wantedIds.includes('board:all')) {
    const built = await buildSpatialAnchorCatalog(catalog, { data });
    const areas = built.areaEntries.map(a => {
      const summary = shortSummaryHint(a.entity, 88) || a.hint || '';
      const lineText = `${a.code} | ${a.label}${summary ? ` | ${summary}` : ''}`;
      return {
        ...a,
        areaKey: `board::${a.entity?.id || a.label}`,
        scopeId: a.scopeId || 'board:all',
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
    if (scope.stage) return stageScopeAreas(scope, catalog);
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

  allRaw.sort((a,b) => Number(!!b.stageTitle) - Number(!!a.stageTitle));
  const staged = new Set(allRaw.filter(item => item.stageTitle).map(item => item.entity.id));
  const areas = allRaw.filter(item => item.stageTitle || !staged.has(item.entity?.id)).map((item, idx) => {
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
  const areas = [...selectedAreas].sort((a,b) => Number(!!b.stageTitle) - Number(!!a.stageTitle));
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
    venues = venues.filter(v => v && (sub.area.singleStageVenue || v.id !== sub.entity.id) && !isAdminDirectoryNode(v) && !isStreetCornerReserveEntity(v))
      .sort((a,b) => Number(!!b.fictionalStageBoost) - Number(!!a.fictionalStageBoost));

    if (venues.length > perSubzoneCap) {
      venues = [...venues]
        .map((v, idx) => ({ v, idx, prio: scoreVenuePriority(v) }))
        .sort((a, b) => Number(!!b.v.fictionalStageBoost) - Number(!!a.v.fictionalStageBoost) || b.prio - a.prio || a.idx - b.idx)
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
