// Region scopes and compact area directories used during stepped anchor selection.
import { stageScopeGroup, stageScopeAreas } from './cast-anchor-stage-priority.js';
import { estimateEntryTokens } from './cast-character-reader.js';
export { buildHybridAreaDrilldownDirectory } from './cast-anchor-spatial-catalog.js';
import {
  cleanName,
  appendUniqueSegment,
  adminPrefixSegments,
  isAdminDirectoryNode,
  shortSummaryHint,
  isStreetCornerReserveEntity,
  buildSpatialAnchorCatalog,
  readAnchorDirectoryChildren,
} from './cast-anchor-spatial-catalog.js';

/**
 * Inspect the administrative index before loading venues in the selected regions.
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

  const browse = (id, options) => readAnchorDirectoryChildren(catalog,id,options);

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

  const topNodes = (await browse(rootId)).filter(n => n && n.id !== rootId && isRegionAvailable(n));
  const rawAdminTop = topNodes.filter(n => isAdminDirectoryNode(n) && n.id !== catalog.unassignedId);
  const nonAdminTop = topNodes.filter(n => !isAdminDirectoryNode(n) || n.id === catalog.unassignedId);

  // Peel macro `navigation-region` nodes (e.g. 关东地方 / 近畿地方) so `prefectureTop` always starts at 都道府县 level!
  const prefectureTop = [];
  const regionByPrefecture = new Map();
  for (const node of rawAdminTop) {
    if (node.kind === 'navigation-region' || node.isNavigation || node.browseOnly) {
      const subPrefs = (await browse(node.id, {administrativeOnly:true}))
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
    const level1Admin = (await browse(top.id, {administrativeOnly:true}))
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
      wards: (await browse(city.id, {administrativeOnly:true}))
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
    let unassignedPage;
    try { unassignedPage = await catalog.browsePage(catalog.unassignedId,{limit:1}); } catch { /* Optional directory. */ }
    if (unassignedPage?.items?.length) {
      customContainers.push({
        id: catalog.unassignedId,
        name: '独立与自建舞台',
        hasChildren: true,
        childCount: unassignedPage.total || unassignedPage.items.length,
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

  async function loadSingleScopeRawAreas(scope) {
    if (perScopeCache instanceof Map && perScopeCache.has(scope.id)) {
      return perScopeCache.get(scope.id);
    }
    const rawAreas = [];
    if (scope.stage) return stageScopeAreas(scope, catalog);
    if (scope.isCustomContainer) {
      const kids = await readAnchorDirectoryChildren(catalog,scope.id);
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
        const loose = kids.filter(k => !k.hasChildren && !(Number(k.childCount) > 0));
        if (loose.length) rawAreas.push({areaKey:`custom:${scope.id}`,scopeId:scope.id,scopeLabel:scope.fullLabel,
          kind:'flat_bucket',entity:scope.node,label:scope.fullLabel,directLeaves:loose});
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
      const children = (await readAnchorDirectoryChildren(catalog,jurisdiction.id))
        .filter(c => c && !isAdminDirectoryNode(c) && !isStreetCornerReserveEntity(c));
      const adminSegs = adminPrefixSegments(jurisdiction, data);
      if (!adminSegs.length) appendUniqueSegment(adminSegs, scope.fullLabel || cleanName(jurisdiction));
      const adminPrefix = adminSegs.join('·');

      const largeAreas = children.filter(n => n.livingAreaRole === 'large');
      const directSubzones = children.filter(n => n.livingAreaRole === 'small');
      const directLeaves = children.filter(n => n.livingAreaRole !== 'large' && n.livingAreaRole !== 'small');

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
      } else if (largeAreas.length && (directSubzones.length || directLeaves.length)) {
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
          directLeaves,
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
