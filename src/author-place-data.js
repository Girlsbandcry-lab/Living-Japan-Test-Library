import { placeChannelLayer } from './living-area-expansion.js';
import { addUserSlotsToData } from './baseline.js';
import { isPlaceEntityId } from './place-numbers.js';
import { normalizeSurfacePlaceEntity, surfaceNameOf } from './place-surface-names.js';
import { normalizePlaceExclusiveEntry } from './place-exclusive-entries.js';
import { usesCalendar } from './world-calendar.js';
import { pointTypeIndex } from './metro-point-categories.js';
import { mergePlaceTopology } from './place-topology.js';

// One composed author record per place. Batch composition leaves deferred author bodies as references.
export function applyAuthorPlaces(source, { places = [], defaultSettings, withdrawnIds = [], fictionalStages, placeEditionSources, copyData = true } = {}) {
  let data = copyData ? structuredClone(source) : source;
  if (fictionalStages?.length) data.fictionalStages = fictionalStages;
  const withdrawn = new Set([...withdrawnIds].filter(isPlaceEntityId));
  places = places.filter((row) => !withdrawn.has(row.id));
  const merge = (a, b) => {
    for (const [key, value] of Object.entries(b || {}))
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        a[key] ||= {};
        merge(a[key], value);
      } else a[key] = structuredClone(value);
  };
  if (defaultSettings) merge(data.defaultSettings, defaultSettings);
  const primary = new Map();
  for (const item of data.packages)
    if (
      item.placeId &&
      !item.userSlotId &&
      !item.materialAnchor &&
      !item.materialFragmentId &&
      !primary.has(item.placeId)
    )
      primary.set(item.placeId, item);
  const removed = new Set(
      data.packages
        .filter((item) => withdrawn.has(item.placeId) && !item.materialAnchor && !item.materialFragmentId)
        .map((item) => item.id),
    ),
    seen = new Set(),
    slots = {},
    bodyIds = new Map();
  const ids = new Set(data.packages.map((item) => item.id));
  for (const id of removed) ids.delete(id);
  data.places = (data.places || []).filter((row) => !withdrawn.has(row.placeId));
  for (const id of withdrawn) {
    delete data.canonicalPlaceContexts?.rows?.[id];
    delete data.authorPlaceExclusiveEntries?.[id];
    delete data.placeExclusiveEntries?.[id];
    delete data.placeEditionSources?.[id];
  }
  for (const [key, id] of Object.entries(data.canonicalPlaceContexts?.aliases || {}))
    if (withdrawn.has(id) || withdrawn.has(key)) delete data.canonicalPlaceContexts.aliases[key];
  const normalizedPlaces = places.map((rawRow) => {
    const norm = normalizeSurfacePlaceEntity(rawRow);
    const existingName = data.canonicalPlaceContexts?.rows?.[norm?.id]?.name || data.places?.find((p) => p.placeId === norm?.id)?.label || '';
    const resolvedName = surfaceNameOf(norm) || existingName;
    if (!isPlaceEntityId(norm?.id) || seen.has(norm.id) || !resolvedName)
      throw new Error('作者地点缺少唯一编号或名称');
    if (!surfaceNameOf(norm)) norm.name = resolvedName;
    if (norm.body !== undefined && norm.body !== null && typeof norm.body !== 'string')
      throw new Error('作者地点正文应为文字');
    seen.add(norm.id);
    const previous = primary.get(norm.id);
    if (previous && !norm.geometryOnly && (typeof norm.body === 'string' || norm.authorBodyRef)) {
      if (norm.proseSources && !norm.proseSources.some(source=>source.key==='official') &&
          (previous.body?.trim() || previous.hasBody || data.runtimeTextManifest?.bodies?.[previous.id])) {
        norm.proseSources = [...norm.proseSources,{key:'official',title:'默认收录',builtinId:previous.id,body:previous.body || undefined}];
      }
      removed.add(previous.id);
      ids.delete(previous.id);
    }
    return norm;
  });
  data.packages = data.packages.filter((item) => !removed.has(item.id));
  for (const [key, slot] of Object.entries(data.editableTextSlots.slots))
    if (removed.has(slot.packageId)) {
      delete data.editableTextSlots.slots[key];
      data.editableTextSlots.slotCount = Math.max(0, (data.editableTextSlots.slotCount || 0) - 1);
      if (!slot.calendarSegmentId)
        data.editableTextSlots.staticCount = Math.max(0, (data.editableTextSlots.staticCount || 0) - 1);
    }
  for (const group of data.controlGroups || [])
    if (group.memberPackageIds) {
      group.memberPackageIds = group.memberPackageIds.filter((id) => !removed.has(id));
      group.globalMemberCount = group.memberPackageIds.length;
    }
  data.bodyRecords = (data.bodyRecords || []).filter((record) => !removed.has(record.packageId));
  for (const id of removed) delete data.defaultSettings.packages[id];
  for (const row of normalizedPlaces)
    if (typeof row.body === 'string' || row.authorBodyRef) {
      const bodyId = row.bodyId || 'AUTHOR_PLACE_' + row.id;
      if (ids.has(bodyId)) throw new Error('作者正文内部编号重复：' + bodyId);
      ids.add(bodyId);
      bodyIds.set(row.id, bodyId);
      const slotId = 'author-place:' + row.id;
      const surface = surfaceNameOf(row);
      slots[slotId] = {
        ...row,
        nameSurfaceVersion: 1,
        id: slotId,
        entityId: row.id,
        name: surface,
        title: surface,
        layer: placeChannelLayer({...data.canonicalPlaceContexts?.rows?.[row.id], ...row}, row.layer),
        bodyId,
      };
    }
  data = addUserSlotsToData(data, slots, { author: true, packageIdFor: (slot) => slot.bodyId, copyData: false });
  const contexts = (data.canonicalPlaceContexts ||= { rows: {}, aliases: {}, adminNodes: {} });
  contexts.rows ||= {};
  contexts.aliases ||= {};
  contexts.adminNodes ||= {};
  data.authorPlaceExclusiveEntries ||= {};
  data.placeExclusiveEntries ||= {};
  for (const row of normalizedPlaces) {
    if (placeEditionSources?.[row.id]) (data.placeEditionSources ||= {})[row.id] = placeEditionSources[row.id];
    if (Object.hasOwn(row, 'exclusiveEntries')) {
      const cleanExclusive = (Array.isArray(row.exclusiveEntries) ? row.exclusiveEntries : [])
        .map((entry) => normalizePlaceExclusiveEntry(entry, row.id, { defaultSource: 'author' }))
        .filter(Boolean);
      if(!data.isolatedBoardRuntime)for(const entry of cleanExclusive){
        const edition=placeEditionSources?.[row.id]?.exclusive?.[entry.id];
        if((!edition || edition.key==='official') && usesCalendar(entry))entry.realmId='gregorian';
      }
      if (cleanExclusive.length) {
        data.authorPlaceExclusiveEntries[row.id] = cleanExclusive;
        data.placeExclusiveEntries[row.id] = structuredClone(cleanExclusive);
      } else {
        delete data.authorPlaceExclusiveEntries[row.id];
        delete data.placeExclusiveEntries[row.id];
      }
    }
    const bodyId = bodyIds.get(row.id);
    const { body, authorBodyRef, proseSources, bodyId: articleId, bodySha256, defaultEnabled, exclusiveEntries, exclusiveEntryOrder, ...entity } = row;
    if (contexts.adminNodes[row.id] && Array.isArray(row.searchAliases)) {
      contexts.adminNodes[row.id]={...contexts.adminNodes[row.id],searchAliases:row.searchAliases,aliases:row.searchAliases};
    }
    const base = contexts.rows[row.id];
    contexts.rows[row.id] = mergePlaceTopology(base && {...base,packageIds:(base.packageIds || []).filter(id=>!removed.has(id))}, {
      ...entity,
      nameSurfaceVersion: 1,
      name: surfaceNameOf(row),
      type: pointTypeIndex(data).byId.get(row.typeId)?.name || row.type || '地点',
      kind: row.kind || 'content_object',
      canonicalPlace: true,
      ...(!base || base.canonicalIndexOnly || base.kind==='content_object' ? {needsCatalogTopology:true} : {}),
      packageIds: [...(row.packageIds || []), ...(bodyId ? [bodyId] : [])],
    });
    contexts.aliases[row.id] = row.id;
  }
  return data;
}
