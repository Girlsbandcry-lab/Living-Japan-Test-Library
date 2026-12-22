import { orderPlaceExclusiveEntries } from './place-exclusive-entries.js';
import { validatePlaceReferences } from './content-file.js';
import {calendarWorkKey} from './world-calendar.js';
import {workRealmRule,workRealm} from './scope-numbers.js';
import { boardContainerTypeError } from './board-region-containers.js';
import { normalizeSurfacePlaceEntity, registeredAliasesOf, searchableFullPlaceNames } from './place-surface-names.js';
import { isOfficialPlaceNumber, isWorkPlaceId, legacyOfficialExclusiveId } from './place-numbers.js';
import { workReferenceIds, placeFromWorkAnchor, effectiveWorkLayers } from './work-reserve-anchors.js';
import { readPackAttributes } from './work-pack-attributes.js';
import {placeFieldLabels,workEdition,workProseSource} from './place-prose-sources.js';

function exclusiveId(entry) {
  return legacyOfficialExclusiveId(entry.legacyOfficialEntry) || entry.id;
}

// 在合并地点之前认清每片和地点历法的作者。只补介绍或顺序时，不接管其他作品的号。
function workPlaceCalendars(work,row) {
  const rule=Object.hasOwn(row,'realmOverride');
  const entries=row.exclusiveEntries?.some(entry=>entry.realmId);
  if(!rule && !entries)return row;
  return {...row,...(rule && {realmOverride:workRealmRule(work,row.realmOverride),sourceCalendarWorkKey:calendarWorkKey(work)}),
    ...(entries && {exclusiveEntries:row.exclusiveEntries.map(entry=>
      entry.realmId?{...entry,realmId:workRealm(work,entry.realmId)}:entry)})};
}

function mergeSameWork(previous, patch) {
  const row = { ...previous, ...patch };
  if (Object.hasOwn(patch,'body')) delete row.authorBodyRef;
  if (patch.authorBodyRef) delete row.body;
  if (Object.hasOwn(patch,'parentId') && !Object.hasOwn(patch,'livingAreaSourceAdminId')) delete row.livingAreaSourceAdminId;
  if (patch.exclusiveEntries || patch.withdrawnExclusiveEntryIds || patch.withdrawnLegacyOfficialEntries) {
    const entries = new Map((previous?.exclusiveEntries || []).map(entry => [exclusiveId(entry),entry]));
    const removed = new Set([...(patch.withdrawnExclusiveEntryIds || []),...(patch.withdrawnLegacyOfficialEntries || []).map(legacyOfficialExclusiveId)]);
    for (const [key,entry] of entries) if (removed.has(key) || removed.has(entry.id)) entries.delete(key);
    for (const entry of patch.exclusiveEntries || []) entries.set(exclusiveId(entry),entry);
    row.exclusiveEntries = [...entries.values()];
  }
  return row;
}

// LJ-PLACE-EDITIONS: a complete adaptation owns its set of entries. Sparse edits only replace what they supply.
function composePlaceEditions(builtin, overlays) {
  let row = builtin?.row, parentSource = builtin?.work;
  const sources = new Map(), fields = {}, entrySources = new Map();
  const official = builtin && workProseSource(builtin.work,row);
  const originalLineage=builtin ? builtin.work.authorId+'/'+builtin.work.workId : null;
  let body = official ? builtin.source : undefined;
  if (official) sources.set(official.key,official);
  for (const {row:patch,work,source,dependency,origin,rank:sourceRank} of overlays) {
    const edition = workProseSource(work,patch);
    if (edition) {
      body = source;
      sources.set(edition.key,edition);
    }
    if (Object.hasOwn(patch,'parentId')) parentSource = work;
    for (const key of Object.keys(placeFieldLabels))
      if (Object.hasOwn(patch,key)) fields[key] = source;
    const own = patch.exclusiveEntries || [];
    // 对应同一官方作品的局部改稿可沿用更新后的原片，顺序不决定片的去留。
    const lineage=origin && origin.authorId+'/'+origin.workId;
    const localEdit=lineage && !work.basedOn && (lineage===originalLineage ||
      (!builtin && overlays.some(layer=>layer.rank<sourceRank && layer.work.lineageId===lineage)));
    if (edition && own.length && !dependency && !localEdit) {
      const inherited = new Set((patch.exclusiveEntryOrder || []).map(ref => typeof ref === 'object' ? legacyOfficialExclusiveId(ref) : ref));
      const entries = (row?.exclusiveEntries || []).filter(entry => inherited.has(exclusiveId(entry)) || inherited.has(entry.id));
      row = {...row,exclusiveEntries:entries};
      delete row.exclusiveEntryOrder;
    }
    row = mergeSameWork(row,patch);
    for (const entry of own) entrySources.set(exclusiveId(entry),source);
    if (row.exclusiveEntryOrder) row.exclusiveEntries = orderPlaceExclusiveEntries(row.exclusiveEntries || [],row.exclusiveEntryOrder);
  }
  const [preferred,...other] = [...sources.values()].reverse();
  if (preferred) {
    if (preferred !== official) row.proseSources = [preferred,...other];
    if (preferred.ref) { row.authorBodyRef=preferred.ref; delete row.body; }
    else { row.body=preferred.body; delete row.authorBodyRef; }
  }
  const exclusive = Object.fromEntries((row.exclusiveEntries || []).map(entry=>[entry.id,entrySources.get(exclusiveId(entry)) || builtin?.source]));
  return {row,parentSource,metadata:{body,fields,exclusive}};
}

// HD-PLACE-DEPENDENCY · 只合入能找到指定原版和目标片的增补，先用原稿再叠改稿。
function activePlaceEditions(editions,official,removedAt,pending) {
  const list=[...editions.values()];
  if (!list.some(layer=>layer.dependency)) return list;
  const sources=new Map([...list,official].filter(Boolean).map(layer=>[layer.work.authorId+'/'+layer.work.workId,layer]));
  const ordered=[],ready=new Map();
  function add(layer) {
    if (layer===official) return true;
    if (ready.has(layer)) return ready.get(layer);
    ready.set(layer,false);
    const ref=layer.dependency;
    if (ref) {
      const base=sources.get(ref.authorId+'/'+ref.workId);
      const matches=base && base.work.version===ref.version && base.rank>removedAt && add(base);
      const complete=matches && (ref.exclusiveEntryIds || []).every(id=>
        base.row.exclusiveEntries?.some(entry=>entry.id===id || exclusiveId(entry)===id));
      if (!complete) {
        pending.push({work:layer.work.title,...ref,title:ref.title || base?.work.title || ref.workId,
          reason:!base?'source':base.work.version!==ref.version?'version':matches?'entry':'place'});
        return false;
      }
    }
    ready.set(layer,true);
    ordered.push(layer);
    return true;
  }
  for (const layer of list) add(layer);
  return ordered;
}

async function mergeWorkRows(layers, mapWithdrawals, geography, base, carried, adminIds,aliases) {
  const foundation = new Map(), winners = new Map(), removals = new Map(), overlays = new Map();
  const placeEditionSources = {}, pendingPlaceDependencies=[];
  const withdrawn = new Map([...mapWithdrawals].map(id => [id,Infinity]));
  for (const [rank,work] of layers.entries()) {
    const workRows = new Map();
    for (const patch of work.places) workRows.set(patch.id,mergeSameWork(workRows.get(patch.id),workPlaceCalendars(work,patch)));
    for (const id of work.withdrawnPlaceIds || []) {
      if (workRows.has(id)) continue;
      const source = await base(id);
      if (adminIds.has(id) || source?.isAdministrative || source?.type === '行政区')
        throw new Error('内置行政编号 ' + id + ' 由行政目录管理');
      removals.set(id,rank);
    }
    const source = workEdition(work);
    const dependencies=new Map((work.placeDependencies || []).map(ref=>[aliases[ref.placeId] || ref.placeId,ref]));
    const origins=new Map((work.placeOrigins || []).map(ref=>[aliases[ref.placeId] || ref.placeId,ref]));
    for (const [id,row] of workRows) {
      const layer = {row,rank,work,source,dependency:dependencies.get(id),origin:origins.get(id)};
      if (work.bundled) foundation.set(id,layer);
      if (!work.bundled) {
        // Versions of the same work replace one another at this canonical place, including old-number aliases.
        if (!overlays.has(id)) overlays.set(id,new Map());
        const editions = overlays.get(id);
        editions.delete(source.key);
        editions.set(source.key,layer);
      }
    }
  }
  for (const [id,editions] of overlays) {
    const removedAt=mapWithdrawals.has(id) ? Infinity : removals.get(id) ?? -1;
    const ordered=activePlaceEditions(editions,foundation.get(id),removedAt,pendingPlaceDependencies);
    overlays.set(id,ordered);
    if (ordered.length) winners.set(id,ordered.at(-1));
  }
  for (const [id,rank] of removals) {
    const positive = (winners.get(id) || foundation.get(id))?.rank ?? -1;
    if (rank >= positive && !mapWithdrawals.has(id)) withdrawn.set(id,rank);
  }
  const rows = new Map(), parentOwners = new Map(), owners = new Map();
  for (const id of new Set([...foundation.keys(),...winners.keys()])) {
    const winner = winners.get(id);
    const chosen = winner || foundation.get(id);
    let row = chosen.row, parentSource = chosen.work;
    if (winner) {
      const composed = composePlaceEditions(foundation.get(id),overlays.get(id));
      row = composed.row;
      parentSource = composed.parentSource;
      placeEditionSources[id] = composed.metadata;
    } else if (row.exclusiveEntryOrder) {
      row = {...row,exclusiveEntries:orderPlaceExclusiveEntries(row.exclusiveEntries || [],row.exclusiveEntryOrder)};
    }
    owners.set(id,chosen.dependency ? overlays.get(id).findLast(layer=>!layer.dependency) || foundation.get(id) : chosen);
    rows.set(id,row);
    if (Object.hasOwn(row,'parentId')) {
      parentOwners.set(id,'@work:' + parentSource.authorId + '/' + parentSource.workId + '/');
    }
  }

  if (withdrawn.size) {
    const actual = id => (rows.get(id)?.name ? rows.get(id) : null) || geography.get(id) || carried.get(id) || base(id);
    const next = async id => {
      for (const row of [rows.get(id), geography.get(id), carried.get(id)]) {
        if (!row) continue;
        const [parent] = spatialParentIds(row);
        if (parent || Object.hasOwn(row,'parentId')) return parent;
      }
      return spatialParentIds(await base(id))[0];
    };

    // Higher-priority children can reinstate an existing parent, unless the same chain is blocked higher up.
    const lowestWithdrawal = [...withdrawn.values()].reduce((lowest,rank)=>Math.min(lowest,rank),Infinity);
    const children = [...winners].filter(([,entry])=>entry.rank>lowestWithdrawal).sort((a,b)=>b[1].rank-a[1].rank);
    for (const [id,{rank}] of children) {
      if ((withdrawn.get(id) ?? -1) >= rank) continue;
      const seen = new Set([id]), restore = [];
      let current = id, blocked = false;
      while ((current = await next(current)) && !seen.has(current)) {
        seen.add(current);
        const hidden = withdrawn.get(current);
        if (hidden === undefined) continue;
        if (hidden >= rank || !await actual(current)) { blocked = true; break; }
        restore.push(current);
      }
      if (!blocked) for (const parent of restore) withdrawn.delete(parent);
    }

    const highestWithdrawal = [...withdrawn.values()].reduce((highest,rank)=>Math.max(highest,rank),-1);
    for (const id of new Set([...geography.keys(),...owners.keys()])) {
      const rank = owners.get(id)?.rank ?? -1;
      if (withdrawn.has(id) || rank >= highestWithdrawal) continue;
      const seen = new Set([id]);
      let current = id;
      while ((current = await next(current)) && !seen.has(current)) {
        seen.add(current);
        const hidden = withdrawn.get(current);
        if (hidden > rank) { withdrawn.set(id,hidden); break; }
      }
    }
  }
  for (const id of withdrawn.keys()) { rows.delete(id); parentOwners.delete(id); delete placeEditionSources[id]; }
  return { rows, owners, parentOwners, withdrawn:new Set(withdrawn.keys()), placeEditionSources,pendingPlaceDependencies };
}

function missingAreaPackage(id,row,work,scope) {
  const { japan, activePackIds } = scope || {};
  if (!japan || !isOfficialPlaceNumber(id)) return null;
  const declared = (work?.requiredRegionPackIds || []).filter(value => !value.endsWith('-reserve'));
  const regions = japan.regions || [];
  const mapping = japan.regionPackageIds || {};
  const byCode = row?.regionCode && (mapping[row.regionCode] || regions.find(entry=>entry.code===row.regionCode)?.packageId);
  const reservedRange = id >= '0F0G8' && id <= '0MZZZ' ? 'kinki' : id <= '0F0G7' ? 'metro' : null;
  const known = new Set([...Object.values(mapping),...regions.map(region=>region.packageId)]);
  const candidate = byCode && byCode !== 'common' ? byCode
    : reservedRange && (declared.includes(reservedRange) || known.has(reservedRange)) ? reservedRange
      : declared.length === 1 && known.has(declared[0]) ? declared[0] : null;
  if (!candidate) return null;
  const unavailable = Array.isArray(activePackIds) ? !activePackIds.includes(candidate)
    : regions.some(region=>region.packageId===candidate && region.available===false) &&
      !regions.some(region=>region.packageId===candidate && region.available===true);
  return unavailable ? candidate : null;
}
function searchIdentity(row) {
  return JSON.stringify([row.name,registeredAliasesOf(row),searchableFullPlaceNames(row),row.type,row.typeId,row.subtype,
    row.regionCode,row.coordinates,spatialParentIds(row)]);
}
function workSettings(layers) {
  return layers.reduce((settings, work) => {
    if (!work.defaultSettings) return settings;
    return { ...settings, ...work.defaultSettings,
      ...(work.defaultSettings.layers ? { layers:{...settings?.layers,...work.defaultSettings.layers} } : {}) };
  },undefined);
}

// LJ-2.3-STAGE-OWNERS: publish only the rows that survived overlays, withdrawals and missing regions.
function collectFictionalStages(places, works, mapFile, owners, geography) {
  const stages = new Map(), stageFor = new Map();
  const freeCalendarFiles = new Set();
  const keyOf = file => JSON.stringify([file.mapId, file.authorId, file.workId || null]);
  const files = mapFile && !works.some(work => keyOf(work) === keyOf(mapFile)) ? [mapFile, ...works] : works;
  for (const file of files) {
    const attributes = readPackAttributes(file);
    if (attributes.calendarBase === 'free') freeCalendarFiles.add(file);
    if (!attributes.fictionalStageBoost) continue;
    const key = keyOf(file);
    const stage = {key, title:file.title || file.mapName || file.mapId, rows:new Map()};
    stages.set(key,stage);
    stageFor.set(file,stage);
  }
  const calendarScope = files.some(f=>f.worldCalendar) || places.some(row=>row.realmOverride);
  if (!stages.size && !freeCalendarFiles.size && !calendarScope) return [];
  if (mapFile) {
    const activeMap = files.find(file => keyOf(file) === keyOf(mapFile));
    if (freeCalendarFiles.has(activeMap)) freeCalendarFiles.add(mapFile);
    stageFor.set(mapFile,stages.get(keyOf(mapFile)));
  }
  for (const row of places) {
    const source = owners.get(row.id)?.work || (geography.has(row.id) && mapFile);
    if(calendarScope && source && !row.sourceCalendarWorkKey)row.sourceCalendarWorkKey=calendarWorkKey(source);
    if (freeCalendarFiles.has(source)) row.sourceCalendarBase = 'free';
    const stage = stageFor.get(source);
    if (stage) {
      row.fictionalStageBoost = true;
      stage.rows.set(row.id,row);
    }
  }
  const result = [];
  for (const {key,title,rows} of stages.values()) {
    if (!rows.size) continue;
    const roots = [], children = new Map();
    for (const row of rows.values()) {
      const node = {id:row.id,name:row.name};
      const parent = spatialParentIds(row).find(id => rows.has(id));
      if (!parent) roots.push(node);
      else {
        if (!children.has(parent)) children.set(parent,[]);
        children.get(parent).push(node);
      }
    }
    for (const root of roots) root.children = children.get(root.id) || [];
    // Show districts and venues with their own subdivisions before isolated points.
    const containersFirst = (a,b) => Number(children.has(b.id)) - Number(children.has(a.id));
    roots.sort(containersFirst);
    for (const root of roots) root.children.sort(containersFirst);
    result.push({key,title,placeIds:[...rows.keys()],roots});
  }
  return result;
}
export async function composeMapPlaces({
  mapFile,
  work,
  works = work ? [work] : [],
  basePlace,
  reserveStatus,
  resolvePlaceAliases,
  withdrawnIds = [],
  knownWorkPlaceIds = [],
  protectAdministrative = false,
  regionScope,
}) {
  const effectiveLayers=await effectiveWorkLayers(works,mapFile,withdrawnIds,resolvePlaceAliases);
  ({works,mapFile,withdrawnIds}=effectiveLayers);
  const geography = new Map();
  for (const patch of mapFile?.places || []) {
    const row=workPlaceCalendars(mapFile,patch);
    geography.set(row.id,geography.has(row.id) ? {...geography.get(row.id),...row} : row);
  }
  const inactive = new Set(knownWorkPlaceIds);
  const authoredParent = new Set(), authoredCoordinates = new Set();
  const skipped = new Set(), missingRegionPacks = new Set();
  let places = [];
  const anchors = new Map(works.flatMap(layer=>(layer.reserveAnchors || []).map(anchor=>[anchor.id,anchor])));
  const references = new Map();
  const rawBase = id => {
    if (isWorkPlaceId(id)) return null;
    if (!references.has(id)) references.set(id, Promise.resolve(basePlace(id)));
    return references.get(id);
  };
  const adminIds = new Set((regionScope?.japan?.adminNodes || []).map(row=>row.id));
  const carried = new Map([...anchors].map(([id,anchor])=>[id,placeFromWorkAnchor(anchor)]));
  const { rows:author, owners, parentOwners, withdrawn, placeEditionSources,pendingPlaceDependencies } =
    await mergeWorkRows(works,new Set(withdrawnIds),geography,rawBase,carried,adminIds,effectiveLayers.aliases);
  const selected = new Set([...geography.keys(), ...author.keys()].filter(id=>!withdrawn.has(id)));
  const official = id => withdrawn.has(id) ? null : rawBase(id);
  function missingArea(id,row,owner) {
    const name = missingAreaPackage(id,row,owner?.work,regionScope);
    if (name) missingRegionPacks.add(name);
    return name;
  }
  const fallback = new Map();
  if (anchors.size) {
    const referenced = workReferenceIds([...author.values()]);
    for (const id of referenced) {
      const anchor = anchors.get(id);
      if (!anchor || withdrawn.has(id) || await official(id)) continue;
      fallback.set(id,placeFromWorkAnchor(anchor));
      selected.add(id);
      for (const parent of anchor.parentIds) referenced.add(parent);
    }
  }
  const resolve = async id => await official(id) || fallback.get(id);
  const ids = [...selected];
  for (let start = 0; start < ids.length; start += 48) {
    const page = await Promise.all(
      ids.slice(start, start + 48).map(async (id) => {
        const ground = geography.get(id),
          writing = author.get(id),
          base = await resolve(id);
        if (!base && !ground && writing && isOfficialPlaceNumber(id)) {
          const reserveMissing = await reserveStatus?.(id) === 'uninstalled';
          if (reserveMissing) skipped.add(id);
          if (reserveMissing || !writing.name && missingArea(id,writing,owners.get(id))) return null;
        }
        if (!base && !ground?.name && !writing?.name)
          throw new Error('地点 ' + id + ' 在地图中不存在，新增地点须填写名称');
        const administrative = protectAdministrative && (base?.isAdministrative || base?.type === '行政区');
        if (administrative && ground)
          throw new Error('地图中的 ' + id + ' 已属于行政目录；请在地点作者稿填写行政节点正文');
        const merged = { ...base, ...ground, ...writing, id };
        if (protectAdministrative && (!regionScope?.boardId || regionScope.boardId === 'japan')) {
          const containerError = boardContainerTypeError(merged.typeId,{mapId:'japan'});
          if (containerError) throw new Error(containerError);
        }
        // The authored alias field replaces the lower legacy mirror as well.
        if (Object.hasOwn(writing || {},'searchAliases')) merged.aliases = writing.searchAliases;
        else if (Object.hasOwn(ground || {},'searchAliases')) merged.aliases = ground.searchAliases;
        if (Object.hasOwn(writing || {}, 'body')) delete merged.authorBodyRef;
        if (writing?.authorBodyRef) delete merged.body;
        const row = normalizeSurfacePlaceEntity(merged);
        if (administrative) {
          row.type = '行政区';
          row.isAdministrative = true;
        }
        if (Object.hasOwn(ground || {},'coordinates') || Object.hasOwn(writing || {},'coordinates')) authoredCoordinates.add(id);
        if (writing && owners.get(id)?.work && !owners.get(id).work.bundled) row.boardAddon = true;
        if (!writing) row.geometryOnly = true;
        if (Object.hasOwn(ground || {}, 'parentId') || Object.hasOwn(writing || {}, 'parentId')) {
          authoredParent.add(id);
          const parent = row.parentId;
          if (isWorkPlaceId(parent) && !author.has(parent) && row.livingAreaSourceAdminId)
            row.parentId = row.livingAreaSourceAdminId;
          row.authoredParentOverride = true;
          row.related = [
            ...(row.related || []).filter((ref) => ref.kind !== 'within'),
            ...(row.parentId ? [{ id: row.parentId, kind: 'within' }] : []),
          ];
          row.parents = row.parentId ? [{ id: row.parentId }] : [];
        }
        if (base && !fallback.has(id)) row.authorSearchMatchesBase = searchIdentity(row) === searchIdentity(normalizeSurfacePlaceEntity(base));
        return row;
      }),
    );
    places.push(...page.filter(Boolean));
  }
  // LJ-R50-WORK-PARENT: a named authored place can stand alone while its explicit external parent is offline.
  const authoredChild = row => parentOwners.has(row.id) && Boolean(row.name);
  const acceptsAbsentParent = async (row,parent) => {
    if (!authoredChild(row)) return false;
    if (withdrawn.has(parent) || inactive.has(parent)) return true;
    if (isWorkPlaceId(parent)) return !parent.startsWith(parentOwners.get(row.id));
    return ['excluded','uninstalled'].includes(await reserveStatus?.(parent)) ||
      Boolean(missingArea(parent,null,owners.get(row.id)));
  };
  if (reserveStatus) {
    const waiting = new Map(), unattached = new Set(skipped);
    for (const row of places) {
      for (const ref of [authoredChild(row) ? null : row.parentId,row.mapStationId].filter(Boolean)) {
        if (!waiting.has(ref)) waiting.set(ref,[]);
        waiting.get(ref).push(row.id);
        if (isOfficialPlaceNumber(ref) && !selected.has(ref) && !await resolve(ref) && await reserveStatus(ref) === 'uninstalled') {
          skipped.add(ref);
          unattached.add(ref);
        }
      }
    }
    for (const id of unattached) for (const child of waiting.get(id) || []) unattached.add(child);
    if (unattached.size) places = places.filter(row=>!unattached.has(row.id));
  }
  const referencesResult = await validatePlaceReferences({ places }, resolve, acceptsAbsentParent);
  if (!referencesResult.valid)
    throw new Error(referencesResult.errors.map((e) => e.path + ' ' + e.message).join('\n'));
  const effective = new Map(places.map(row => [row.id, row]));
  const finished = new Set();
  for (const row of places) {
    if (!authoredParent.has(row.id)) continue;
    const stack = [{ id: row.id, leaving: false }];
    const active = new Set();
    while (stack.length) {
      const { id, leaving } = stack.pop();
      if (leaving) { active.delete(id); finished.add(id); continue; }
      if (finished.has(id)) continue;
      if (active.has(id)) throw new Error('地点 ' + id + ' 在地图和已选作者合并后形成循环上级');
      active.add(id);
      stack.push({ id, leaving: true });
      const place = effective.get(id) || await resolve(id);
      for (const parent of spatialParentIds(place)) stack.push({ id: parent, leaving: false });
    }
  }
  if (regionScope?.japan) await assignJapaneseRegions(places, geography, author, resolve, regionScope.japan, fallback);
  else if (regionScope?.boardId) for (const row of places) row.regionCode = regionScope.boardId;
  const fictionalStages = collectFictionalStages(places,works,mapFile,owners,geography);
  return { places, withdrawnIds:[...withdrawn], defaultSettings: workSettings(works),
    ...(pendingPlaceDependencies.length ? {pendingPlaceDependencies} : {}),
    ...(Object.keys(placeEditionSources).length ? {placeEditionSources} : {}),
    ...(fictionalStages.length ? {fictionalStages} : {}),
    authoredCoordinateIds:[...authoredCoordinates],
    ...(skipped.size ? {missingReserveIds:[...skipped].sort()} : {}),
    ...(missingRegionPacks.size ? {missingRegionPackIds:[...missingRegionPacks].sort()} : {}),
    ...(Object.keys(effectiveLayers.aliases).length ? {placeAliases:effectiveLayers.aliases} : {}) };
}


async function assignJapaneseRegions(places, geography, author, resolve, index, fallback) {
  const byId = new Map(places.map(row => [row.id, row]));
  const regions = new Set((index.regions || []).map(region => region.code));
  const admin = new Map((index.adminNodes || []).map(node => [node.id, node]));
  const prefectures = new Map([...admin.values()].filter(node => node.kind === 'prefecture').map(node => [node.regionCode, node]));
  const assigned = new Set();
  const idOf = value => typeof value === 'string' ? value : value?.id;
  const validRegion = value => value !== '00' && regions.has(value);

  function scopeOf(row) {
    if (!row) return {};
    const ownNode = admin.get(row.id);
    const path = (row.adminPath || []).map(idOf).filter(id => admin.has(id));
    const adminNodeId = ownNode?.id || row.adminNodeId || path.at(-1);
    const node = admin.get(adminNodeId);
    return { regionCode: validRegion(node?.regionCode) ? node.regionCode : row.regionCode, node };
  }

  // LJ-AUTHOR-REGION-20261119: resolve one administrative scope for browse, search and chat.
  async function assign(row) {
    if (assigned.has(row.id)) return row;
    const ground = geography.get(row.id), writing = author.get(row.id);
    const replacedParent = writing?.parentId && writing.parentId !== ground?.parentId;
    const declared = writing?.regionCode ?? (replacedParent ? undefined : ground?.regionCode);
    if (declared && declared !== '00' && !regions.has(declared))
      throw new Error('地点 ' + row.id + ' 使用了未知的日本地区代码 ' + declared);
    const original = await resolve(row.id);
    const parentId = Object.hasOwn(ground || {}, 'parentId') || Object.hasOwn(writing || {}, 'parentId') ? row.parentId : null;
    const parentRow = byId.get(parentId);
    const inherited = parentId && !row.isAdministrative
      ? scopeOf(parentRow ? await assign(parentRow) : await resolve(parentId)) : {};
    const originalScope = scopeOf(original);
    const established = validRegion(inherited.regionCode) ? inherited : originalScope;
    if (validRegion(declared) && validRegion(established.regionCode) && declared !== established.regionCode)
      throw new Error('地点 ' + row.id + ' 的地区代码 ' + declared + ' 与上级或正式地区 ' + established.regionCode + ' 不一致');
    const regionCode = validRegion(established.regionCode) ? established.regionCode : declared || '00';
    const carriedDistrict = !parentId && fallback.get(row.id)?.adminNodeId;
    const node = established.node || (!carriedDistrict && (row.isAdministrative ? admin.get(row.id) : prefectures.get(regionCode)));
    const adminPath = node ? [...(node.adminPath || []).map(idOf), ...(row.isAdministrative ? [] : [node.id])] : carriedDistrict ? [carriedDistrict] : [];
    Object.assign(row, {
      regionCode,
      adminNodeId: row.isAdministrative ? original?.adminNodeId : node?.id || carriedDistrict || undefined,
      adminPath,
      adminNodes: adminPath.map(id => admin.get(id)).filter(Boolean),
    });
    assigned.add(row.id);
    return row;
  }

  for (const row of places) await assign(row);
}
export function spatialParentIds(place) {
  if (!place) return [];
  if (Object.hasOwn(place, 'parentId')) return place.parentId ? [place.parentId] : [];
  const references = [...(place.related || []).filter(ref => ref.kind === 'within'), ...(place.parents || [])];
  return [...new Set(references.map(ref => typeof ref === 'string' ? ref : ref.id).filter(Boolean))];
}
