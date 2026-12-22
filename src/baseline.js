import { createBoardRuntime } from './board-runtime.js';
import { installMetroNames } from './metro-names.js';
import { createEngine } from './legacy/engine.js';
import textScript from './legacy/text-script.js';
import { applyPlaceMetadata } from './place-metadata.js';
import { addMaterialLibraryToData, boardMaterialRegistrations } from './material-library.js';
import { canonicalPlaceContext } from './place-identities.js';
import { placeActivationName } from './station-presentation.js';
import { createTextResources, addBuiltinContextAnchors } from './text-resources.js';
import { readingData } from './reading-data.js';
import { retireLivingAreaRuntime } from './living-area-retirement.js';
import { chainPlaceIdentity, chainPlaceTriggers, withoutChainBrands } from './chain-place-names.js';
import { applyPlaceEditsToData, placeEditUserSlots, placeEditMaterialLibrary } from './place-edits.js';
import { completePlaceNames, storedPlaceNames, surfaceActivationNames, usesSurfaceNames } from './place-surface-names.js';
import { applyPersonalPlaceContexts, personalPrimarySlots, projectPersonalBodies } from './personal-place-data.js';
import { applyAuthorPlaces } from './author-place-data.js';
import { mergePlaceExclusiveMaps, normalizePlaceExclusiveMap } from './place-exclusive-entries.js';
import { isPlaceEntityId } from './place-numbers.js';
import {selectPlaceProse} from './place-prose-sources.js';
import {projectPublishedVenues} from './venue-link-storage.js';

// LJ-EXT-BASELINE
const clone = value => JSON.parse(JSON.stringify(value));
const emptyHash = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
export const userPackageId = id => 'LJ_USER_' + encodeURIComponent(String(id));

export function createBaselineEngine(data, userData = {}) {
  const compiled = addUserDataToData(data, userData);
  const engine = createEngine(data.runtimeTextManifest ? retireLivingAreaRuntime(addBuiltinContextAnchors(compiled)) : compiled, {}, {}, textScript);
  engine.withUserData = container => createBaselineEngine(data, container);
  engine.withUserSlots = slots => createBaselineEngine(data, { ...userData, customSlots: slots });
  engine.visitLoadedBodies = (ids, apply) => {
    const original=readingData(data).packages, projected=readingData(engine.data).packages, shared={};
    for (const id of ids) {
      const item=original.get(id), hash=projected.get(id)?.sharedBodyRef?.hash;
      if (item?.authorBodyRef && typeof item.body==='string') apply(data,{packageId:id,author:{hash:item.authorBodyRef.hash,body:item.body}});
      if (hash && Object.hasOwn(data.sharedMaterialBodies || {},hash)) shared[hash]=data.sharedMaterialBodies[hash];
    }
    if (Object.keys(shared).length) apply(data,{shared});
  };
  return engine;
}

export function addUserDataToData(data, container = {}) {
  const materialLibrary = boardMaterialRegistrations(data, container.materialLibrary, container);
  const registration = placeEditMaterialLibrary(data, { ...container, materialLibrary });
  projectPublishedVenues(registration, container);
  const placeData = applyPersonalPlaceContexts(clone(data), container);
  selectPlaceProse(placeData,container);
  const withPlaceSlots = addUserSlotsToData(placeData, personalPrimarySlots(data, container, placeEditUserSlots(container, placeData)), {copyData:false});
  const compiled = applyPlaceEditsToData(addMaterialLibraryToData(withPlaceSlots, registration, container), container);
  if (compiled.canonicalPlaceContexts) for (const item of compiled.packages) {
    if (!item.placeId || !['EX', 'IN'].includes(item.layer) || item.matchMode === 'link_only') continue;
    const row = canonicalPlaceContext(item.placeId, compiled);
    if (!row?.name) continue;
    item.canonicalPlaceId = row.id;
    if (usesSurfaceNames(row) && !item.materialFragmentId && !item.materialAnchor) {
      item.fullTriggers = completePlaceNames(row);
      item.inputDirectForms = item.directTriggers = surfaceActivationNames(row);
      item.nameSurfaceVersion = 1;
      item.aliasTriggers = [];
      item.conditionalTriggers = [];
      item.locationComposite = null;
      continue;
    }
    if (Array.isArray(item.personalFullTriggers)) continue;
    const activationName = placeActivationName(row, compiled);
    item.directTriggers = chainPlaceTriggers(row, [...(item.directTriggers || []), activationName]);
    item.fullTriggers = chainPlaceTriggers(row, [...(item.fullTriggers || []), activationName]);
    if (row.chainBrand) item.aliasTriggers = withoutChainBrands(row, item.aliasTriggers);
  }
  const baseAuthorExclusive = normalizePlaceExclusiveMap(
    data.authorPlaceExclusiveEntries || data.placeExclusiveEntries || {},
    { defaultSource: 'author' }
  );
  if (container.environmentBook) compiled.environmentBook = clone(container.environmentBook);
  compiled.authorPlaceExclusiveEntries = baseAuthorExclusive;
  compiled.placeExclusiveEntries = mergePlaceExclusiveMaps(baseAuthorExclusive, container?.placeExclusiveEntries || {}, container.placeExclusiveOrder);
  return projectPersonalBodies(compiled, container);
}

export async function loadBaseline(baseUrl, { fetcher = globalThis.fetch.bind(globalThis), lazyTexts = false, metroNames, updateGlobalMetroNames = true, board, resolveWorkFile, readAuthorBody } = {}) {
  const root = new URL('./', baseUrl);
  const response = await fetcher(new URL(lazyTexts ? 'data/runtime/runtime.json' : 'data/base.json', root));
  if (!response.ok) throw new Error('活点地图 内置资料读取失败：' + response.status);
  let data = await response.json();
  if (board && board.id !== 'japan') data = createBoardRuntime(data, board);
  const workFile = await resolveWorkFile?.(data);
  if (workFile || board?.mapWithdrawals?.length || board?.mapWithdrawals?.size) data = applyAuthorPlaces(data, {...workFile,withdrawnIds:workFile?.withdrawnIds || board?.mapWithdrawals || [],copyData:false});
  if (updateGlobalMetroNames) installMetroNames(data.isolatedBoardRuntime ? {} : metroNames || {});
  if (!lazyTexts && !data.isolatedBoardRuntime) {
    const metadata = await fetcher(new URL('data/place-metadata.json', root));
    if (!metadata.ok) throw new Error('活点地图 地点简介读取失败：' + metadata.status);
    data = applyPlaceMetadata(data, await metadata.json());
  }
  const textResources = lazyTexts ? createTextResources({ data, baseUrl: root, fetcher }) : null;
  const pendingAuthorBodies = new Map();
  function authorBody(ref) {
    if (!pendingAuthorBodies.has(ref.hash)) {
      pendingAuthorBodies.set(ref.hash, readAuthorBody(ref).catch(error => { pendingAuthorBodies.delete(ref.hash); throw error; }));
    }
    return pendingAuthorBodies.get(ref.hash);
  }
  if (textResources) textResources.readPlaceSource = async source => {
    if (source.body != null) return source.body;
    if (source.ref) return authorBody(source.ref);
    const path = data.runtimeTextManifest?.bodies?.[source.builtinId];
    if (!path) return '';
    const response = await fetcher(new URL(path,root));
    if (!response.ok) throw new Error('默认收录正文读取失败：' + response.status);
    const payload = await response.json();
    return payload.patches?.find(patch=>patch.path[0]==='packages' && patch.path.at(-1)==='body')?.value || '';
  };
  if (readAuthorBody) {
    const authors = new Map(data.packages.filter(item => item.authorBodyRef).map(item => [item.id, item]));
    const ensureAuthors = async (ids,sync) => {
      let changed = false;
      for (const id of new Set(ids)) {
        const item = authors.get(id);
        if (!item || item.body !== undefined) continue;
        const ref = item.authorBodyRef;
        const body = await authorBody(ref);
        if (item.body !== undefined) continue;
        item.body = body;
        sync?.(data,{packageId:id,author:{hash:ref.hash,body}});
        changed = true;
      }
      return changed;
    };
    if (textResources) {
      const ensureBuiltin = textResources.ensureBodies;
      textResources.ensureBodies = async (ids,sync) => {
        const builtinChanged = await ensureBuiltin(ids,sync);
        return await ensureAuthors(ids,sync) || builtinChanged;
      };
    } else {
      await ensureAuthors(authors.keys());
      for (const item of data.packages) for (const source of item.proseSources || []) {
        if (source.ref && source.body == null) source.body = await authorBody(source.ref);
      }
    }
  }
  let transitPromise;
  const loadData = () => transitPromise ||= (async () => {
    if (data.isolatedBoardRuntime) throw new Error('当前板块没有交通资料');
    const result = await fetcher(new URL('src/legacy/transit-data.json', root));
    if (!result.ok) throw new Error('活点地图 交通资料读取失败：' + result.status);
    const fields = await result.json();
    Object.assign(data, fields);
    return fields;
  })().catch(error => { transitPromise = null; throw error; });
  return {
    data, textResources,
    transitTime: { async load() { const [module, fields] = await Promise.all([import('./legacy/transit-time.js'), loadData()]); return { ...module.default, data: fields }; } }
  };
}

export function addUserSlotsToData(baseData, customSlots = {}, { author = false, packageIdFor = slot => userPackageId(slot.id),copyData = true } = {}) {
  const slots = Array.isArray(customSlots) ? customSlots : Object.values(customSlots || {});
  if (!slots.length) return copyData ? clone(baseData) : baseData;
  const data = copyData ? clone(baseData) : baseData;
  const nodeById = new Map(data.adminNodes.map(node => [node.id, node]));
  const placeById = new Map(data.places.map(place => [place.placeId, place]));
  const groupById = new Map(data.controlGroups.map(group => [group.controlGroupId, group]));
  const administrativeGroups = new Map(data.controlGroups.filter(group=>group.kind==='administrative').map(group=>[group.layer+':'+group.adminNodeId,group]));
  const packageIds = new Set(data.packages.map(item => item.id));
  let order = data.packages.reduce((max,item)=>Math.max(max,item.order || 0),0) + 1;
  for (const slot of slots) {
    if(slot?.entityId&&!isPlaceEntityId(slot.entityId))continue;
    if (!slot?.id || !slot.entityId || !String(slot.name || '').trim() || !['EX', 'IN'].includes(slot.layer)) throw new Error('用户正文空位缺少稳定身份、完整名称或 EX/IN 层级');
    const chain = chainPlaceIdentity({ ...slot, id: slot.entityId }, data), name = chain?.name || slot.name;
    const id = packageIdFor(slot);
    if (packageIds.has(id)) continue;
    packageIds.add(id);
    const adminPath = (slot.adminPath || []).map(node => typeof node === 'string' ? node : node.id).filter(Boolean);
    const suppliedNodes = new Map((slot.adminNodes || []).map(node => [node.id, node]));
    const adminControls = [];
    adminPath.forEach((nodeId, index) => {
      if (!nodeById.has(nodeId)) {
        const supplied = suppliedNodes.get(nodeId) || {};
        const node = { ...supplied, id: nodeId, label: supplied.label || supplied.name || nodeId, nameJa: supplied.nameJa || supplied.name || supplied.label || nodeId, kind: supplied.kind || 'administrative', parentId: supplied.parentId ?? adminPath[index - 1] ?? null };
        data.adminNodes.push(node); nodeById.set(nodeId, node);
      }
      if (nodeById.get(nodeId)?.kind === 'country' || nodeId === 'admin:jp') return;
      const administrationKey=slot.layer+':'+nodeId;
      let group = administrativeGroups.get(administrationKey);
      if (!group) {
        const groupId = 'LJ_USER_ADMIN_' + slot.layer + '_' + encodeURIComponent(nodeId);
        group = { controlGroupId: groupId, kind: 'administrative', mode: 'administrative', label: nodeById.get(nodeId).label, layer: slot.layer, adminNodeId: nodeId, parentControlGroupId: adminControls.at(-1) || null, memberPackageIds: [], globalMemberCount: 0, canonicalPackageId: null, legacyGroupId: null };
        data.controlGroups.push(group); groupById.set(groupId, group);
        administrativeGroups.set(administrationKey,group);
        data.defaultSettings.groups[groupId] = true; data.groupLabels[groupId] = group.label;
      }
      group.memberPackageIds.push(id); group.globalMemberCount = group.memberPackageIds.length;
      adminControls.push(group.controlGroupId);
    });
    const sourceObjectId = (author ? 'author:' : 'user:') + slot.entityId;
    const placeId = slot.entityId;
    const groupId = 'LJ_USER_OBJECT_' + encodeURIComponent(slot.entityId);
    let group = groupById.get(groupId);
    if (!group) {
      group = { controlGroupId: groupId, mode: 'multiple', label: name, parentControlGroupId: null, memberPackageIds: [], globalMemberCount: 0, canonicalPackageId: null, legacyGroupId: null };
      data.controlGroups.push(group); groupById.set(groupId, group);
      data.defaultSettings.groups[groupId] = true; data.groupLabels[groupId] = name;
    }
    group.memberPackageIds.push(id); group.globalMemberCount = group.memberPackageIds.length;
    const fullTriggers = usesSurfaceNames(slot) ? completePlaceNames(slot) : chainPlaceTriggers(chain, [slot.name, ...(slot.fullNames || [])].map(value => String(value).trim()));
    const directTriggers = usesSurfaceNames(slot) ? surfaceActivationNames(slot) : fullTriggers;
    const item = {
      id, order: order++, sourceOrder: order, layer: slot.layer, uiGroupId: groupId, parentGroup: author ? '作者正文' : '用户正文', displayName: slot.title || name,
      switchId: 'SW_' + id, defaultEnabled: true, matchMode: 'direct', activation: null,
      fullTriggers, directTriggers, ...(usesSurfaceNames(slot) ? {nameSurfaceVersion:1, inputDirectForms:directTriggers, declaredFullNames:storedPlaceNames(slot)} : {}),
      aliasTriggers: [], conditionalTriggers: [], blockedTerms: [], links: [], triggerLinks: [], dateConditionalTriggers: [],
      regionId: null, conflictGroup: slot.layer + '_NAMED_VENUE', locationComposite: null,
      body: author ? slot.body : '', ...(author && slot.authorBodyRef ? {authorBodyRef:slot.authorBodyRef} : {}), bodySha256: author ? slot.bodySha256 || '' : emptyHash, allowEmptyBody: true, sourceObjectId, sourceLeafId: id, relationGroupId: groupId,
      placeId, placeKind: 'content_object', bodyRecordId: 'body:' + id, controlGroupIds: [...adminControls, groupId],
      administrativeNodeId: adminPath.at(-1) || null, administrativeAssignmentStatus: adminPath.length ? 'verified' : 'unresolved', administrativeControlGroupIds: adminControls,
      ...(author ? {} : {userSlotId: slot.id}),
      ...(slot.proseSources ? {proseSources:slot.proseSources,proseSourceKey:slot.proseSources[0].key} : {})
    };
    if(slot.isAdministrative || slot.type==='行政区' || slot.administrativeReferenceOnly)item.administrativeReferenceOnly=true;
    if(author)item.defaultEnabled=slot.defaultEnabled!==false;
    data.packages.push(item); data.defaultSettings.packages[id] = item.defaultEnabled;
    const slotKey = 'P/' + id;
    data.editableTextSlots.slots[slotKey] = { slotKey, packageId: id, calendarSegmentId: null, bodySha256: item.bodySha256 };
    data.editableTextSlots.staticCount += 1; data.editableTextSlots.slotCount += 1;
    data.bodyRecords.push({ bodyRecordId: item.bodyRecordId, packageId: id, ownerPlaceId: placeId, builtinStatus: author && (item.body || item.authorBodyRef?.length) ? 'builtin' : 'empty', fallbackRecordIds: [], editableSlotKey: slotKey, bodySha256: item.bodySha256 });
    let place = placeById.get(placeId);
    if (!place) {
      place = { placeId, kind: 'content_object', label: name, nameJa: name, aliases: slot.aliases || [], sourceObjectId, adminNodeId: adminPath.at(-1) || null, adminNodeIds: adminPath.length ? [adminPath.at(-1)] : [], adminPath, coordinates: slot.coordinates || null, bodyRecordIds: [], controlGroupIds: [groupId], editorialAreaIds: [] };
      data.places.push(place); placeById.set(placeId, place);
    }
    place.bodyRecordIds.push(item.bodyRecordId);
  }
  return data;
}
