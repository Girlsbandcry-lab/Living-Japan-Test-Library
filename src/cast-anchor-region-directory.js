// Region scopes and compact area directories used during stepped anchor selection.
import { stageScopeGroup, stageScopeAreas } from './cast-anchor-stage-priority.js';
import { estimateEntryTokens } from './cast-character-reader.js';
import { selectAnchorDirectoryRows } from './cast-anchor-directory-selection.js';
import {
  cleanName,
  appendUniqueSegment,
  adminPrefixSegments,
  buildStandardAnchorPath,
  isValidHomeGeographicAnchor,
  isAdminDirectoryNode,
  shortSummaryHint,
  isStreetCornerReserveEntity,
  placeCategoryShortLabel,
  placeDirectoryType,
  buildSpatialAnchorCatalog,
  readAnchorDirectoryChildren,
  collectAnchorVenueRows,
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

function spatialChildGroups(children) {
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

function renderDirectoryVenues(group, rank, registerVenue) {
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
  const lines = [];
  function append(branches, depth) {
    const indent = '  '.repeat(depth);
    let compactType = '', compact = [];
    function flush() {
      if (compact.length) lines.push(`${indent}【${compactType}】${compact.join('｜')}`);
      compact = [];
    }
    for (const branch of branches.values()) {
      const row = branch.row;
      if (!row) {
        flush();
        lines.push(`${indent}${cleanName(branch.entity)}`);
      } else {
        const code = registerVenue(group,row);
        if (!row.summary && !branch.children.size) {
          if (compactType !== row.category || compact.length >= 8) flush();
          compactType = row.category;
          compact.push(`[${code}] ${row.name}`);
          continue;
        }
        flush();
        lines.push(`${indent}[${code}] ${row.name} | ${row.category}${row.summary ? ' | '+row.summary : ''}`);
      }
      if (branch.children.size) append(branch.children,depth+1);
    }
    flush();
  }
  append(tree,group.direct ? 1 : 2);
  return lines;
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
  const nodeByCode = new Map(), legacyAreaCodes = new Map();
  const usedCodes = new Set(areas.map(area=>area.code).filter(Boolean));
  const sections = [], groups = [], entities = new Set(seenRoots);
  let aSeq = 1, sSeq = 1, pSeq = 1, bSeq = 1;
  let summaryVenueCount = 0, compactVenueCount = 0;
  for (const area of areas) {
    let code = area.code;
    if (!/^A\d+$/u.test(code || '') || nodeByCode.has(code)) {
      do { code = 'A'+String(aSeq++).padStart(2,'0'); } while (usedCodes.has(code));
      usedCodes.add(code);
    }
    const path = await buildStandardAnchorPath(area.entity,{catalog,data}) || area.label || '';
    const root = {code,kind:area.singleStageVenue ? 'venue' : 'area',entity:area.entity,parentSubzone:area.entity,standardPath:path};
    nodeByCode.set(code,root);
    const summary = shortSummaryHint(area.entity,88,data) || area.summary || '';
    const category = area.singleStageVenue ? ' | '+placeCategoryShortLabel(area.entity) : '';
    const name = path.endsWith(area.label) ? path : area.label || path;
    const section = {head:`[${code}] ${name}${category}${summary ? ' | '+summary : ''}`,groups:[]};
    sections.push(section);
    let children;
    if (area.kind === 'flat_bucket') children = area.directLeaves || [];
    else if (area.kind === 'municipality_bucket' || area.kind === 'municipality_supplement') {
      children = area.lazyJurisdictionId && !area.directLeaves ? await readAnchorDirectoryChildren(catalog,area.lazyJurisdictionId) :
        [...(area.directSubzones || []),...(area.directLeaves || [])];
    } else children = await readAnchorDirectoryChildren(catalog,area.entity.id);
    const {subzones,loose} = spatialChildGroups(children);
    const addGroup = (node, direct, directLeaves, legacy = true)=>{
      const group = {areaKey:area.areaKey || code, stage:!!area.stageTitle, node, direct, directLeaves, rows:[]};
      if (legacy) legacyAreaCodes.set('B'+String(bSeq++).padStart(2,'0'),node.code);
      section.groups.push(group);
      groups.push(group);
    };
    for (const sub of subzones) {
      if (catalog.isPlaceHidden?.(sub.id) || isStreetCornerReserveEntity(sub) || entities.has(sub.id)) continue;
      entities.add(sub.id);
      const subCode = 'S'+String(sSeq++).padStart(2,'0');
      const subPath = await buildStandardAnchorPath(sub,{catalog,data}) || [area.adminPrefix,cleanName(sub)].filter(Boolean).join('·');
      const node = {code:subCode,kind:'subzone',entity:sub,parentSubzone:sub,standardPath:subPath};
      nodeByCode.set(subCode,node);
      addGroup(node,false,null);
    }
    const hadDirectGroup = loose.length > 0 || !section.groups.length;
    const hasOtherMembers = area.entity.related?.some(edge=>edge.kind==='contains') ||
      area.entity.canonicalPlace && ['facility','station'].includes(area.entity.kind);
    if (hadDirectGroup || hasOtherMembers) addGroup(root,true,loose,hadDirectGroup);
    if (area.singleStageVenue) {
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
    const code = 'P'+String(pSeq++).padStart(3,'0');
    const segments = String(group.node.standardPath || '').split('·').filter(Boolean);
    for (const parent of row.parents) appendUniqueSegment(segments,cleanName(parent));
    appendUniqueSegment(segments,row.name);
    nodeByCode.set(code,{code,kind:'venue',entity:row.entity,parentSubzone:group.node.entity,standardPath:segments.join('·')});
    if (row.summary) summaryVenueCount++;
    else compactVenueCount++;
    return code;
  }
  const text = sections.map(section=>{
    const lines = [section.head];
    for (const group of section.groups) {
      if (!group.direct) {
        const summary = shortSummaryHint(group.node.entity,summaryLength,data);
        lines.push(`  [${group.node.code}] ${cleanName(group.node.entity)}${summary ? ' | '+summary : ''}`);
      }
      for (const line of renderDirectoryVenues(group,rank,registerVenue)) lines.push(line);
    }
    return lines.join('\n');
  }).join('\n\n');
  return {text,nodeByCode,legacyAreaCodes,stats:{areaCount:areas.length, subzoneCount:sSeq-1,
    summaryVenueCount,compactVenueCount,estTokens:estimateEntryTokens(text)}};
}
