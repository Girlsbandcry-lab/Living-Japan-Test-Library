import { placeEditValues, applyPlaceEdit, placeEditSlotId, placeEditPackageId } from './place-edits.js';
import { isPlaceEntityId } from './place-numbers.js';
import { surfaceNameOf } from './place-surface-names.js';

// LJ-AUTHOR-PERSONAL-20261119: map store + place number own personal identity; author article ids only own resources.
const clone = (value) => (value === undefined ? undefined : structuredClone(value));
const own = (value, key) => Object.hasOwn(value || {}, key);
const snapshotFields = [
  'kind',
  'isAdministrative',
  'livingAreaRole',
  'climateRegionId',
  'originalName',
  'originalNeedsContext',
  'surfaceNeedsContext',
  'typePathIds',
  'materialTypeId',
  'categoryCode',
  'aliases',
  'chainBrand',
  'chainBrandAliases',
  'chainNameSource',
  'chainSearchOnlyNames',
  'activationParentIds',
];
const snapshotOf = (row, id) => ({
  id,
  ...placeEditValues(row),
  ...Object.fromEntries(
    snapshotFields.filter((key) => row[key] !== undefined).map((key) => [key, clone(row[key])]),
  ),
  adminNodes: (row.adminNodes || []).map((node) =>
    Object.fromEntries(
      ['id', 'name', 'nameJa', 'label', 'kind', 'parentId', 'regionCode', 'aliases','realmOverride']
        .filter((key) => node[key] !== undefined)
        .map((key) => [key, clone(node[key])]),
    ),
  ),
  canonicalPlace: true,
});
export const placeBodyBranch = (calendarSegmentId) =>
  calendarSegmentId ? 'segment:' + calendarSegmentId : 'main';

export function normalizePlaceBodyOverrides(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('个人地点正文格式无效');
  const output = {};
  for (const [id, branches] of Object.entries(input)) {
    if (!isPlaceEntityId(id)) continue;
    if (!branches || typeof branches !== 'object' || Array.isArray(branches))
      throw new Error('个人地点正文分支无效');
    output[id] = {};
    for (const [branch, value] of Object.entries(branches)) {
      if (!value || typeof value.body !== 'string') throw new Error('个人地点正文应为文字');
      output[id][branch] = clone(value);
    }
  }
  return output;
}

export function personalPlaceSnapshots(container = {}) {
  const rows = new Map(
    Object.entries(container.personalPlaces || {})
      .filter(([id]) => hasPersonalPlaceWork(container, id))
      .map(([id, row]) => [id, snapshotOf(row, id)]),
  );
  for (const slot of Object.values(container.customSlots || {}))
    if (
      isPlaceEntityId(slot?.entityId) &&
      (slot.name || slot.originalName) &&
      (!slot.placeEditPrimary || hasPersonalPlaceWork(container, slot.entityId)) &&
      !rows.has(slot.entityId)
    )
      rows.set(slot.entityId, snapshotOf(slot, slot.entityId));
  for (const [id, row] of Object.entries(container.materialLibrary?.places || {}))
    if (isPlaceEntityId(id) && (row?.name || row?.originalName))
      rows.set(id, snapshotOf({ ...rows.get(id), ...row }, id));
  for (const [id, row] of Object.entries(container.placeEdits?.created || {}))
    if (isPlaceEntityId(id)) rows.set(id, { ...rows.get(id), ...clone(row), id, userCreated: true });
  return rows;
}

export function normalizePersonalPlaceSnapshots(input = {}) {
  const result = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('个人地点快照格式无效');
  for (const [id, row] of Object.entries(input))
    if (isPlaceEntityId(id) && row && (row.name || row.originalName)) result[id] = snapshotOf(row, id);
  return result;
}

export function hasPersonalPlaceWork(container, id) {
  if (!isPlaceEntityId(id)) return false;
  if (
    Object.keys(container.placeExclusiveEntries?.[id] || {}).length ||
    Object.keys(container.placeBodyOverrides?.[id] || {}).length ||
    Object.keys(container.placeEdits?.created?.[id] || {}).length ||
    Object.keys(container.placeEdits?.overrides?.[id] || {}).length ||
    own(container.materialLibrary?.places?.[id], 'summary')
  )
    return true;
  const records = {
    ...container.livingJapanTextOverrides?.orphans,
    ...container.livingJapanTextOverrides?.records,
  };
  return (
    Object.values(container.customSlots || {}).some(
      (slot) =>
        slot.entityId === id &&
        (!slot.placeEditPrimary ||
          Object.values(records).some((record) => record.packageId === placeEditPackageId(id))),
    ) || Object.values(records).some((record) => record.placeId === id)
  );
}

export function clearPersonalPlaceShortcuts(container, shouldClear) {
  const shortcuts = [container.extensionUi?.favorites, container.livingJapanUIPreferences?.transitFavoritePlaces?.slots];
  for (const slots of shortcuts) {
    if (!Array.isArray(slots)) continue;
    slots.forEach((slot, index) => {
      if (shouldClear(slot)) slots[index] = { slotId: slot.slotId, displayName: slot.displayName || '' };
    });
  }
}

// LJ-R37-PERSONAL-PLACE-DELETE: apply the deletion and all directly related changes to one store draft.
export function removeCreatedPlaceData(data, container, targetId, packageIdForSlot) {
  const createdRecord = container.placeEdits.created[targetId];
  const fallbackParent = {
    parentId: createdRecord.parentId ?? createdRecord.adminNodeId ?? null,
    parentIsNavigation: Boolean(createdRecord.parentIsNavigation),
    parentMembershipKind: createdRecord.parentMembershipKind ?? null,
    adminNodeId: createdRecord.adminNodeId ?? null,
    adminPath: clone(createdRecord.adminPath || []),
    adminNodes: clone(createdRecord.adminNodes || []),
    regionCode: createdRecord.regionCode || data.boardId || '00',
  };
  const reparented = new Set();
  for (const table of [container.placeEdits.created, container.placeEdits.overrides, container.personalPlaces, container.materialLibrary?.places, container.customSlots]) {
    for (const [key, record] of Object.entries(table || {})) {
      const placeId = record.entityId || key;
      if (placeId === targetId) continue;
      if (record.parentId === targetId) {
        if (record.livingAreaSourceAdminId) {
          record.parentId = record.livingAreaSourceAdminId;
          record.parentIsNavigation = false;
          record.parentMembershipKind = null;
          record.livingAreaSourceAdminId = null;
        } else Object.assign(record, clone(fallbackParent));
        reparented.add(placeId);
      }
      if (record.mapStationId === targetId) delete record.mapStationId;
      if (record.activationParentIds?.includes(targetId)) record.activationParentIds = record.activationParentIds.filter(value => value !== targetId);
    }
  }
  delete container.placeEdits.created[targetId];
  delete container.placeEdits.overrides?.[targetId];
  delete container.personalPlaces?.[targetId];
  delete container.placeBodyOverrides?.[targetId];
  delete container.placeProseChoices?.[targetId];
  delete container.placeExclusiveEntries?.[targetId];
  delete container.placeExclusiveOrder?.[targetId];
  delete container.materialLibrary?.places?.[targetId];
  for (const [key, binding] of Object.entries(container.materialLibrary?.bindings || {})) {
    if (binding.entityId === targetId) delete container.materialLibrary.bindings[key];
  }
  const removedPackages = new Set([placeEditPackageId(targetId)]);
  for (const [key, slot] of Object.entries(container.customSlots || {})) {
    if (slot.entityId !== targetId && key !== placeEditSlotId(targetId)) continue;
    removedPackages.add(packageIdForSlot(key));
    delete container.customSlots[key];
  }
  const texts = container[data.textOverrideKey];
  if (texts) {
    for (const table of ['records', 'orphans']) {
      for (const [key, record] of Object.entries(texts[table] || {})) {
        if (record?.placeId === targetId || removedPackages.has(record?.packageId)) delete texts[table][key];
      }
    }
  }
  const settings = container[data.settingsKey];
  if (settings) {
    for (const key of ['favoritePlaceIds', 'unfavoritedPlaceIds', 'hiddenPlaceIds']) {
      if (Array.isArray(settings[key])) settings[key] = settings[key].filter(value => value !== targetId);
    }
    if (settings.placeSwitches) delete settings.placeSwitches[targetId];
    for (const packageId of removedPackages) delete settings.packages?.[packageId];
  }
  clearPersonalPlaceShortcuts(container, slot => slot?.entityId === targetId || slot?.endpoint?.id === targetId);
  for (const line of [...Object.values(container.railLineEdits || {}), ...Object.values(container.railLineDrafts || {})]) {
    delete line.stations?.[targetId];
    for (const station of Object.values(line.stations || {})) {
      if (station.placeId === targetId) delete station.placeId;
      if (station.aliases?.includes(targetId)) station.aliases = station.aliases.filter(alias => alias !== targetId);
    }
    for (const section of line.sections) {
      for (const table of [section.minutes,section.bends]) {
        for (const pair of Object.keys(table || {})) if (pair.includes(JSON.stringify(targetId))) delete table[pair];
      }
      if (section.bends && !Object.keys(section.bends).length) delete section.bends;
      if (section.stops.includes(targetId)) {
        section.stops = section.stops.filter(stop => stop !== targetId);
        if (section.stops.length < 3) section.closed = false;
      }
    }
  }
  return { id: targetId, removed: true, reparentedCount: reparented.size, parentId: fallbackParent.parentId };
}

export function prunePersonalPlaces(container,affected) {
  for (const id of Object.keys(container.personalPlaces || {}))
    if ((!affected || affected.has(id)) && !hasPersonalPlaceWork(container, id)) delete container.personalPlaces[id];
  for (const [key, slot] of Object.entries(container.customSlots || {}))
    if (slot.placeEditPrimary && (!affected || affected.has(slot.entityId)) && !hasPersonalPlaceWork(container, slot.entityId))
      delete container.customSlots[key];
  return container;
}

export function primaryPlacePackage(data, id, lookup) {
  if (!isPlaceEntityId(id)) return null;
  const packages = (lookup ? lookup.packagesByPlaceId.get(id) || [] : data.packages || []).filter(
    (item) =>
      item.placeId === id && !item.materialFragmentId && !item.materialAnchor && ['EX', 'IN'].includes(item.layer),
  );
  return (
    packages.find((item) => !item.userSlotId) || packages.find((item) => item.userSlotId === placeEditSlotId(id))
  );
}

export function placeBodyTarget(data, packageId, calendarSegmentId, lookup) {
  const item = lookup ? lookup.packages.get(packageId) : (data.packages || []).find((row) => row.id === packageId);
  if (!item?.placeId || primaryPlacePackage(data, item.placeId,lookup)?.id !== packageId) return null;
  return { id: item.placeId, branch: placeBodyBranch(calendarSegmentId) };
}

export function placeBodyRecord(data, variant, body, metadata = {}) {
  const segment = (data.calendarSegments || []).find((row) => row.id === variant.calendarSegmentId);
  const item = (data.packages || []).find((row) => row.id === variant.packageId);
  const { calendarBodies, daylightRanges, ...condition } = segment || {};
  return {
    ...clone(metadata),
    body,
    calendarSegmentId: variant.calendarSegmentId || null,
    ...(segment ? { branchCondition: clone(condition), branchActivation: clone(item?.activation || {}) } : {}),
  };
}

export function personalPlaceReferenceIds(data, container = {}) {
  const ids = new Set([
    ...personalPlaceSnapshots(container).keys(),
    ...Object.keys(container.placeBodyOverrides || {}),
    ...Object.keys(container.placeEdits?.overrides || {}),
  ]);
  const records = container.livingJapanTextOverrides || {};
  for (const record of Object.values({ ...records.orphans, ...records.records })) {
    const item = (data.packages || []).find((row) => row.id === record.packageId);
    if (record.placeId) ids.add(record.placeId);
    else if (item?.placeId && !item.materialFragmentId && !item.materialAnchor) ids.add(item.placeId);
  }
  return [...ids].filter(isPlaceEntityId);
}

export function capturePersonalPlace(data, container, entity) {
  if (!entity?.id || !(entity.name || entity.originalName || entity.label)) return;
  container.personalPlaces ||= {};
  const id = entity.id;
  if (!isPlaceEntityId(id)) return;
  const values = placeEditValues(applyPlaceEdit(entity, container));
  container.personalPlaces[id] = snapshotOf({ ...entity, ...values }, id);
}

export function migratePlaceBodyRecords(data, container) {
  container.placeBodyOverrides ||= {};
  const texts = (container.livingJapanTextOverrides ||= { records: {}, orphans: {} });
  for (const table of ['records', 'orphans'])
    for (const [key, record] of Object.entries(texts[table] || {})) {
      const primarySlot = Object.values(container.customSlots || {}).find(
        (slot) => slot.placeEditPrimary && record.packageId === placeEditPackageId(slot.entityId),
      );
      if (primarySlot) {
        const id = primarySlot.entityId,
          branch = placeBodyBranch(record.calendarSegmentId);
        (container.placeBodyOverrides[id] ||= {})[branch] ||= { ...clone(record), placeId: id };
        delete texts[table][key];
        continue;
      }
      const item = (data.packages || []).find((row) => row.id === record.packageId);
      if (
        !item?.placeId ||
        item.materialAnchor ||
        item.materialFragmentId ||
        (record.placeId && record.placeId !== item.placeId)
      )
        continue;
      if (primaryPlacePackage(data, item.placeId)?.id !== item.id) {
        record.placeId ||= item.placeId;
        continue;
      }
      const branch = placeBodyBranch(record.calendarSegmentId);
      (container.placeBodyOverrides[item.placeId] ||= {})[branch] ||= {
        ...placeBodyRecord(data, record, record.body, record),
        placeId: item.placeId,
      };
      delete texts[table][key];
    }
  const settings = (container[data.settingsKey] ||= {});
  for (const [packageId, value] of Object.entries(settings.packages || {})) {
    const target = placeBodyTarget(data, packageId, null);
    if (target && isPlaceEntityId(target.id)) {
      (settings.placeSwitches ||= {})[target.id] ??= value;
      delete settings.packages[packageId];
    }
  }
}

export function applyPersonalPlaceContexts(data, container = {}) {
  const contexts = (data.canonicalPlaceContexts ||= { rows: {}, aliases: {}, adminNodes: {} });
  contexts.rows ||= {};
  contexts.aliases ||= {};
  contexts.adminNodes ||= {};
  for (const [id, snapshot] of personalPlaceSnapshots(container))
    if (!contexts.rows[id]) {
      const entity = applyPlaceEdit({ ...snapshot, id, canonicalPlace: true, personalPlace: true }, container);
      contexts.rows[id] = {
        ...entity,
        packageIds: [placeEditPackageId(id)],
        related: entity.related || (entity.parentId ? [{ id: entity.parentId, kind: 'within' }] : []),
      };
    }
  return data;
}

export function personalPrimarySlots(data, container = {}, slots = {}) {
  const result = clone(slots);
  for (const [id, snapshot] of personalPlaceSnapshots(container)) {
    const author = primaryPlacePackage(data, id),
      slotId = placeEditSlotId(id);
    if (author && !author.userSlotId) {
      delete result[slotId];
      continue;
    }
    const current=data.canonicalPlaceContexts?.rows?.[id] || (data.places || []).find(row=>row.placeId===id);
    const entity=current?applyPlaceEdit({...current,id,name:current.name||current.label},container):snapshot;
    const name = surfaceNameOf(entity);
    if (!name) {
      // Keep an archival-only snapshot in storage without registering it as a chat trigger.
      delete result[slotId];
      continue;
    }
    result[slotId] = {
      ...result[slotId],
      ...snapshotOf(entity,id),
      id: slotId,
      entityId: id,
      name,
      title:name,
      layer: result[slotId]?.layer || 'EX',
      placeEditPrimary: true,
    };
    result[slotId].id = slotId;
    result[slotId].entityId = id;
  }
  return result;
}

export function projectPersonalBodies(data, container = {}) {
  data.personalTextOverrides = {};
  for (const [id, branches] of Object.entries(container.placeBodyOverrides || {})) {
    const item = primaryPlacePackage(data, id);
    if (!item || item.usePublishedProse) continue;
    const seasonal = Object.values(branches).filter((record) => record.calendarSegmentId);
    if (seasonal.length && item.userSlotId === placeEditSlotId(id) && !own(branches, 'main'))
      item.activation = {
        ...seasonal[0].branchActivation,
        kind: seasonal[0].branchActivation?.kind || 'calendar_variant',
        calendarBodyKey: 'PERSONAL_' + id,
      };
    if (['calendar_variant', 'calendar_and_clock_variant'].includes(item.activation?.kind))
      for (const record of seasonal) {
        const segmentId = record.calendarSegmentId;
        if (!(data.calendarSegments || []).some((row) => row.id === segmentId) && record.branchCondition)
          data.calendarSegments.push({ ...clone(record.branchCondition), id: segmentId });
        const key = 'V/' + segmentId + '/' + item.id;
        data.editableTextSlots.slots[key] ||= {
          slotKey: key,
          packageId: item.id,
          calendarSegmentId: segmentId,
          bodySha256: '',
        };
      }
    for (const [slotKey, slot] of Object.entries(data.editableTextSlots?.slots || {}))
      if (slot.packageId === item.id) {
        if (
          seasonal.length &&
          item.userSlotId === placeEditSlotId(id) &&
          !own(branches, 'main') &&
          !slot.calendarSegmentId
        )
          continue;
        const record =
          branches[placeBodyBranch(slot.calendarSegmentId)] || (slot.calendarSegmentId ? branches.main : null);
        if (record)
          data.personalTextOverrides[slotKey] = {
            ...clone(record),
            slotKey,
            packageId: item.id,
            placeId: id,
            calendarSegmentId: slot.calendarSegmentId || null,
          };
      }
  }
  return data;
}

export function stripProjectedPlaceRecords(data, container, texts) {
  for (const [key, record] of Object.entries(texts.records || {})) {
    const target = placeBodyTarget(data, record.packageId, record.calendarSegmentId);
    if (target && own(container.placeBodyOverrides?.[target.id], target.branch)) delete texts.records[key];
  }
  return texts;
}

export function updateSparseSettings(previous = {}, before = {}, after = {}) {
  const result = clone(previous);
  const replaceRootKeys = new Set(['peerPlaceQuotas', 'peerSceneOverrides', 'wrappers', 'wrapperProfiles']);
  const merge = (target, a, b) => {
    for (const oldKey of Object.keys(a || {})) {
      if (!Object.hasOwn(b || {}, oldKey)) delete target[oldKey];
    }
    for (const [key, value] of Object.entries(b || {})) {
      if (JSON.stringify(value) === JSON.stringify(a?.[key])) continue;
      if (target === result && replaceRootKeys.has(key)) {
        if (value == null || (Array.isArray(value) ? !value.length : typeof value === 'object' && !Object.keys(value).length && (key === 'wrappers' || key === 'wrapperProfiles'))) {
          delete target[key];
        } else {
          target[key] = clone(value);
        }
      } else if (value && typeof value === 'object' && !Array.isArray(value)) {
        target[key] ||= {};
        merge(target[key], a?.[key], value);
      } else target[key] = clone(value);
    }
  };
  merge(result, before, after);
  return result;
}
