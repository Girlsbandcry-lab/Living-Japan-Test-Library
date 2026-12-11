import { authorFileSchema } from './content-file.js';
import { captureWorkAnchors } from './work-reserve-anchors.js';
import { withFileWriteLock } from './file-write-lock.js';
import { reserveWorkPlaceId, reserveWorkExclusiveId, reservePlaceNumber, isWorkPlaceId, legacyOfficialExclusiveId, parseLegacyOfficialExclusiveId } from './place-numbers.js';
import { personalPlaceSnapshots, prunePersonalPlaces } from './personal-place-data.js';
import { placeEditPackageId } from './place-edits.js';
import { normalizePlaceExclusiveEntry, orderPlaceExclusiveEntries } from './place-exclusive-entries.js';

const PERSONAL = Object.freeze({ type: 'personal' });
const availableId = /^[a-z0-9][a-z0-9-]{0,31}$/;
const personalPlaceId = /^[U-Z][0-9A-Z]{4}$/;
const copy = value => value === undefined ? undefined : structuredClone(value);
const serial = (authorId, workId) => JSON.stringify([authorId, workId]);
const own = (value, key) => Object.hasOwn(value || {}, key);
const placeProperties = () => authorFileSchema.properties.places.items.properties;
const nonEditFields = ['id','body','exclusiveEntries','exclusiveEntryOrder','withdrawnExclusiveEntryIds','withdrawnLegacyOfficialEntries'];
function placeFieldValue(key,value) {
  if (key !== 'coordinates' || value == null) return copy(value);
  if (Array.isArray(value)) return {longitude:value[0],latitude:value[1]};
  return Object.fromEntries(Object.keys(placeProperties().coordinates.properties)
    .filter(name => own(value,name)).map(name => [name,value[name]]));
}
export const draftPlaceFields = row => Object.fromEntries(Object.keys(placeProperties())
  .filter(key => !nonEditFields.includes(key) && own(row,key) && (key !== 'typeId' || Boolean(row[key])))
  .map(key => [key,placeFieldValue(key,row[key])]));
const exclusiveProperties = () => placeProperties().exclusiveEntries.items.properties;
export const draftExclusiveFields = row => Object.fromEntries(Object.keys(exclusiveProperties())
  .filter(key => own(row, key)).map(key => [key, copy(row[key])]));

function publicFile(file) {
  const { workshopOrigins, ...release } = copy(file);
  return release;
}

function draftHeader(mapId, input) {
  const authorId = String(input.authorId || '').trim(), workId = String(input.workId || '').trim();
  const title = String(input.title || '').trim(), version = Number(input.version);
  if (!availableId.test(authorId) || !availableId.test(workId))
    throw new Error('作者标识和作品标识须以小写字母或数字开头，最多 32 字，只用小写字母、数字和连字符。');
  if (!title) throw new Error('请填写作品标题。');
  if (!Number.isSafeInteger(version) || version < 1) throw new Error('作品版本号须为正整数。');
  return { format:'living-japan-author-places', schemaVersion:2, mapId, authorId, workId, title, version };
}

export function draftPlace(file, id) {
  return file.places.find(row => row.id === id);
}

export function writeDraftPlace(file, id, patch) {
  const old = file.places.findIndex(row => row.id === id);
  const next = { id, ...patch };
  if (Object.keys(next).length === 1) {
    if (old !== -1) file.places.splice(old, 1);
  } else if (old === -1) file.places.push(next);
  else file.places[old] = next;
}

function personalItems(saved) {
  const snapshots = personalPlaceSnapshots(saved);
  const slots = Object.values(saved.customSlots || {});
  const texts = { ...saved.livingJapanTextOverrides?.orphans, ...saved.livingJapanTextOverrides?.records };
  const ids = new Set([
    ...Object.keys(saved.placeEdits?.created || {}), ...Object.keys(saved.placeEdits?.overrides || {}),
    ...Object.keys(saved.placeBodyOverrides || {}), ...Object.keys(saved.placeExclusiveEntries || {}),
    ...Object.keys(saved.materialLibrary?.places || {}), ...[...snapshots.keys()].filter(id => personalPlaceId.test(id)),
  ]);
  for (const record of Object.values(texts)) if (record.placeId && !record.calendarSegmentId) ids.add(record.placeId);
  const items = [];
  for (const id of ids) {
    const custom = personalPlaceId.test(id) && snapshots.has(id);
    if (!custom && personalPlaceId.test(id)) continue;
    const placeFields = draftPlaceFields(custom ? snapshots.get(id) : saved.placeEdits?.overrides?.[id]);
    const tableSummary = saved.materialLibrary?.places?.[id]?.summary;
    if (!own(placeFields, 'summary') && typeof tableSummary === 'string') placeFields.summary = tableSummary;
    const legacyRecords = Object.entries(texts).filter(([, record]) => !record.calendarSegmentId &&
      (record.packageId === placeEditPackageId(id) || record.placeId === id && !record.packageId?.startsWith('LJ_USER_')));
    const legacyBody = legacyRecords.find(([,record]) => record.packageId === placeEditPackageId(id)) ||
      (legacyRecords.length === 1 ? legacyRecords[0] : undefined);
    const primarySlot = slots.find(slot => slot.entityId === id && (slot.placeEditPrimary || custom && slots.filter(x => x.entityId === id).length === 1));
    const body = saved.placeBodyOverrides?.[id]?.main?.body ?? legacyBody?.[1]?.body ?? (custom ? primarySlot?.body : undefined);
    const entries = (saved.placeExclusiveEntries?.[id] || [])
      .filter(row => row.id?.startsWith('pex_') && !row.withdrawn && !row.stateOnly &&
        (row.source !== 'author' || row.customized && parseLegacyOfficialExclusiveId(row.id,id)));
    if (custom || Object.keys(placeFields).length || typeof body === 'string' || entries.length) {
      items.push({ id, custom, fields: placeFields, body,
        entries:orderPlaceExclusiveEntries(entries,saved.placeExclusiveOrder?.[id]), legacyBodyKey: legacyBody?.[0],
        legacyCreatedSlot: custom && primarySlot?.id, name: placeFields.name || snapshots.get(id)?.name || id });
    }
  }
  return items;
}

function selectedPersonalRows(saved, selection) {
  const choices = new Map();
  for (const choice of selection) {
    if (typeof choice === 'string') { choices.set(choice,{all:true}); continue; }
    if (!choice?.id || choices.get(choice.id)?.all) continue;
    const selected = choices.get(choice.id) || {entries:new Set()};
    if (choice.piece === 'fields') selected.fields = true;
    if (choice.piece === 'body') selected.body = true;
    if (choice.entryId) selected.entries.add(choice.entryId);
    choices.set(choice.id,selected);
  }
  return personalItems(saved).flatMap(item => {
    const selected = choices.get(item.id);
    if (!selected) return [];
    if (selected.all || item.custom) return [item];
    const fields = selected.fields ? item.fields : {};
    const body = selected.body ? item.body : undefined;
    const entries = item.entries.filter(entry => selected.entries.has(entry.id));
    return Object.keys(fields).length || typeof body === 'string' || entries.length
      ? [{...item,fields,body,entries,legacyBodyKey:selected.body ? item.legacyBodyKey : undefined}] : [];
  });
}

function migrateRows(file, selected, saved) {
  const origins = (file.workshopOrigins ||= {});
  const places = (origins.places ||= {}), entries = (origins.entries ||= {});
  const mapped = new Map(selected.map(item => [item.id, item.custom ? (places[item.id] ||= reserveWorkPlaceId(file)) : item.id]));
  const customTable = saved.placeEdits?.created || {};
  function mapReference(id, seen = new Set()) {
    if (!personalPlaceId.test(id || '')) return id;
    const mappedId = mapped.get(id) || places[id];
    if (mappedId && (mapped.has(id) || draftPlace(file, mappedId))) return mappedId;
    if (seen.has(id)) return null;
    seen.add(id);
    return mapReference(customTable[id]?.parentId ?? customTable[id]?.adminNodeId ?? null, seen);
  }
  for (const item of selected) {
    const id = mapped.get(item.id), previous = draftPlace(file, id);
    const patch = {...previous, ...item.fields};
    if (own(patch, 'parentId')) patch.parentId = mapReference(patch.parentId);
    if (personalPlaceId.test(patch.mapStationId || '')) {
      const target = mapReference(patch.mapStationId);
      if (target && isWorkPlaceId(target)) patch.mapStationId = target;
      else delete patch.mapStationId;
    }
    if (typeof item.body === 'string') patch.body = item.body;
    if (item.entries.length) {
      const exclusive = new Map((patch.exclusiveEntries || []).map(row => [row.id, row]));
      for (const entry of item.entries) {
        if (entry.source === 'author') {
          const prior = [...exclusive.values()].find(row => legacyOfficialExclusiveId(row.legacyOfficialEntry) === entry.id);
          const entryId = prior?.id || entry.id;
          exclusive.set(entryId,{...prior,...draftExclusiveFields(entry),id:entryId});
          continue;
        }
        const tag = JSON.stringify([item.id, entry.id]);
        const entryId = (entries[tag] ||= reserveWorkExclusiveId(file));
        exclusive.set(entryId, { ...draftExclusiveFields(entry), id:entryId });
      }
      patch.exclusiveEntries = [...exclusive.values()];
    }
    writeDraftPlace(file, id, patch);
  }
  return mapped;
}

function removeMovedPersonal(saved, selected, targets) {
  const moved = new Map(selected.filter(item => item.custom).map(item => [item.id, item]));
  function fallback(id, seen = new Set()) {
    if (!moved.has(id)) return id;
    if (seen.has(id)) return null;
    seen.add(id);
    const row = saved.placeEdits.created[id] || moved.get(id).fields;
    return fallback(row.parentId ?? row.adminNodeId ?? null, seen);
  }
  const returnTo = new Map([...moved.keys()].map(id => [id, fallback(id)]));
  const edits = saved.placeEdits;
  for (const item of selected) {
    const { id, custom, fields, body, entries, legacyBodyKey, legacyCreatedSlot } = item;
    const registered = saved.materialLibrary?.places?.[id];
    if (registered && own(fields, 'summary')) delete registered.summary;
    const overrides = edits.overrides[id];
    if (overrides) {
      for (const key of Object.keys(fields)) delete overrides[key];
      if (!Object.keys(overrides).length) delete edits.overrides[id];
    }
    if (typeof body === 'string') {
      delete saved.placeBodyOverrides?.[id]?.main;
      if (saved.placeBodyOverrides?.[id] && !Object.keys(saved.placeBodyOverrides[id]).length) delete saved.placeBodyOverrides[id];
      if (legacyBodyKey) {
        delete saved.livingJapanTextOverrides.records[legacyBodyKey];
        delete saved.livingJapanTextOverrides.orphans[legacyBodyKey];
      }
    }
    if (entries.length) {
      const transferred = new Set(entries.map(row => row.id));
      const retained = saved.placeExclusiveEntries[id].filter(row => !transferred.has(row.id));
      if (retained.length) saved.placeExclusiveEntries[id] = retained;
      else delete saved.placeExclusiveEntries[id];
      if (saved.placeExclusiveOrder?.[id]) {
        const order = saved.placeExclusiveOrder[id].filter(ref=>!transferred.has(ref));
        if (order.length) saved.placeExclusiveOrder[id] = order;
        else delete saved.placeExclusiveOrder[id];
      }
    }
    if (!custom) continue;
    const target = targets.get(id);
    const created = edits.created[id];
    const locals = Object.fromEntries(['bindings', 'mapStationId'].filter(key => own(created, key) && !own(fields, key)).map(key => [key, created[key]]));
    if (Object.keys(locals).length) Object.assign(edits.overrides[id] ||= {}, locals);
    delete edits.created[id];
    if (legacyCreatedSlot) delete saved.customSlots?.[legacyCreatedSlot];
    if (registered) delete saved.materialLibrary.places[id];
    const retained = [edits.overrides, saved.placeBodyOverrides, saved.placeExclusiveEntries, saved.placeExclusiveOrder];
    for (const table of retained) if (table?.[id]) {
      const value = table[id];
      if (table === saved.placeBodyOverrides) for (const branch of Object.values(value)) branch.placeId = target;
      if (table === saved.placeExclusiveEntries) for (const entry of value) if (entry.placeId) entry.placeId = target;
      table[target] = value;
      delete table[id];
    }
    for (const slot of Object.values(saved.customSlots || {})) if (slot.entityId === id) slot.entityId = target;
    for (const binding of Object.values(saved.materialLibrary?.bindings || {})) if (binding.entityId === id) binding.entityId = target;
    for (const table of [saved.livingJapanTextOverrides.records, saved.livingJapanTextOverrides.orphans]) {
      for (const record of Object.values(table)) if (record.placeId === id) record.placeId = target;
    }
    const settings = saved.livingJapanSettings;
    for (const key of ['favoritePlaceIds', 'unfavoritedPlaceIds', 'hiddenPlaceIds'])
      if (settings?.[key]?.includes(id)) settings[key] = [...new Set(settings[key].map(value => value === id ? target : value))];
    if (own(settings?.placeSwitches, id)) {
      settings.placeSwitches[target] = settings.placeSwitches[id];
      delete settings.placeSwitches[id];
    }
    for (const slots of [saved.extensionUi?.favorites, saved.livingJapanUIPreferences?.transitFavoritePlaces?.slots]) {
      for (const slot of slots || []) {
        if (slot.entityId === id) slot.entityId = target;
        if (slot.endpoint?.id === id) slot.endpoint.id = target;
      }
    }
    if (saved.personalPlaces?.[id]) {
      saved.personalPlaces[target] = { ...saved.personalPlaces[id], id:target };
      delete saved.personalPlaces[id];
    }
  }
  for (const table of [edits.created, edits.overrides, saved.personalPlaces, saved.materialLibrary?.places, saved.customSlots]) {
    for (const record of Object.values(table || {})) if (returnTo.has(record.parentId)) {
      record.parentId = returnTo.get(record.parentId);
      record.parentMembershipKind = null;
      record.parentIsNavigation = false;
    }
  }
  prunePersonalPlaces(saved);
}

export function inspectDraftContent(file) {
  const issues = [];
  const parents=new Set(file.places.map(row=>row.parentId).filter(Boolean));
  for (const row of file.places) {
    const label = row.name || row.id;
    if (own(row, 'name') ? !String(row.name || '').trim() : isWorkPlaceId(row.id) &&
      row.id.startsWith(`@work:${file.authorId}/${file.workId}/`)) issues.push(`${label}：地点名称为空`);
    const optionalBase=isWorkPlaceId(row.id) && (row.parentId || row.typeId || parents.has(row.id));
    if (!optionalBase && own(row, 'body') && typeof row.body === 'string' && !row.body.trim()) issues.push(`${label}：常驻正文为空`);
    if ([row.id, row.parentId, row.mapStationId].some(id => personalPlaceId.test(id || '')))
      issues.push(`${label}：残留个人地点编号`);
    for (const entry of row.exclusiveEntries || []) {
      if (!String(entry.body || '').trim()) issues.push(`${label}「${entry.title || entry.id}」：专属词条正文为空`);
      if (entry.id?.startsWith('pex_') && !new RegExp('^pex_' + row.id.toLowerCase().replace(/[^0-9a-z]/g, '') + '_[0-9]+$').test(entry.id))
        issues.push(`${label}「${entry.title || entry.id}」：残留个人专属词条编号`);
    }
    if (row.boundaryGeometry) {
      const ring = row.boundaryGeometry.coordinates?.[0];
      const vertices = Array.isArray(ring) ? new Set(ring.map(pos => JSON.stringify(pos))) : new Set();
      const valid = ([long, lat] = []) => Number.isFinite(long) && Number.isFinite(lat) && Math.abs(long) <= 180 && Math.abs(lat) <= 90;
      if (row.boundaryGeometry.type !== 'Polygon' || vertices.size < 3 || !ring.every(pos => Array.isArray(pos) && valid(pos)) ||
        !valid([row.coordinates?.longitude, row.coordinates?.latitude])) issues.push(`${label}：生活带范围或主坐标无效`);
    }
  }
  for (const id of file.withdrawnPlaceIds || []) if (personalPlaceId.test(id)) issues.push(`${id}：残留个人撤下编号`);
  return issues;
}

// LJ-R48-AUTHOR-WORKSHOP: independent draft files and a confirmed per-map preview list.
export function createAuthorWorkshop({ transportFor, library, mapId, store, onPreview = async () => {},
  onChange = () => {}, onPreviewError = () => {}, resolvePlace, anchorSource } = {}) {
  const catalogName = `living-japan-author-drafts-${mapId}.json`;
  const catalogStorage = transportFor(catalogName);
  const blank = () => ({ format:'living-japan-author-drafts', schemaVersion:1, drafts:[], previewKeys:[] });
  let catalog = blank(), targetKey = null, queue = Promise.resolve();
  let previewError = null;
  const rowByKey = (key, list = catalog) => list.drafts.find(row => row.key === key);
  const readFile = row => library.readDraft(mapId, row.authorId, row.workId);
  const rawCatalog = async () => await catalogStorage.read() || blank();
  async function persistCatalog(next) {
    await catalogStorage.write(next);
    if (JSON.stringify(await rawCatalog()) !== JSON.stringify(next)) throw new Error('草稿箱清单未确认保存，请重试。');
    catalog = next;
  }
  async function writeCheckedDraft(draft) {
    await library.saveDraft(draft);
    if (JSON.stringify(await readFile(draft)) !== JSON.stringify(draft)) throw new Error('作品草稿未确认保存，请重试。');
  }
  async function persistDraft(file) {
    await writeCheckedDraft(await captureWorkAnchors(file,anchorSource));
  }
  function serialized(action) {
    const result = queue.then(() => withFileWriteLock(catalogName, async () => {
      catalog = await rawCatalog();
      if (catalog.removingDraftKey) await finishRemoval();
      return action();
    }));
    queue = result.catch(() => {});
    return result;
  }
  async function readRaw(key) {
    const row = rowByKey(key), file = row && await readFile(row);
    if (!file) throw new Error('找不到这个作品草稿箱。');
    return file;
  }
  async function getPreviews() {
    const keys = catalog.previewKeys || catalog.drafts.filter(row => row.preview).map(row => row.key);
    const files = await Promise.all(keys.map(key => rowByKey(key)).filter(Boolean).map(readFile));
    return files.filter(Boolean).map(publicFile);
  }
  async function refreshPreview() {
    try { await onPreview(await getPreviews()); previewError = null; }
    catch (error) { previewError = error; onPreviewError(error); throw error; }
  }
  async function changed(key) {
    if (rowByKey(key)?.preview) await refreshPreview().catch(() => {});
    onChange();
  }
  // LJ-R60C-PROJECT-REMOVE: finish the same draft removal after an interrupted file or catalog write.
  async function finishRemoval() {
    const previous = catalog, key = previous.removingDraftKey, row = rowByKey(key);
    const {removingDraftKey,...clean} = previous;
    const next = {...clean,drafts:clean.drafts.filter(item => item.key !== key),
      previewKeys:(clean.previewKeys || clean.drafts.filter(item=>item.preview).map(item=>item.key)).filter(id=>id!==key)};
    if (row) {
      try {
        await library.removeDraft(mapId,row.authorId,row.workId);
      } catch (err) {
        if (await readFile(row)) await persistCatalog(clean);
        throw err;
      }
    }
    await persistCatalog(next);
    if (targetKey === key) targetKey = null;
    if (row?.preview || previous.previewKeys?.includes(key)) await refreshPreview().catch(() => {});
    onChange();
  }
  async function createFile(file) {
    return serialized(async () => {
      const key = serial(file.authorId, file.workId);
      if (rowByKey(key)) throw new Error('这个作者和作品标识已有一个草稿箱，请打开现有草稿。');
      const previous = await readFile(file);
      if (previous && file.places.length) throw new Error('已有同标识的旧草稿，请先打开旧草稿。');
      const saved = previous || file;
      const row = { key, authorId:saved.authorId, workId:saved.workId, title:saved.title, version:saved.version, preview:false };
      if (!previous) await persistDraft(saved);
      await persistCatalog({ ...catalog, drafts:[...catalog.drafts, row] });
      onChange();
      return copy(row);
    });
  }
  async function update(key, mutator, {refresh = true} = {}) {
    return serialized(async () => {
      const file = await readRaw(key);
      const result = await mutator(file);
      await persistDraft(file);
      if (refresh) await changed(key);
      return result;
    });
  }
  function removeDraftPlace(file,id,row) {
    for (const place of file.places) if (place.parentId === id) {
      place.parentId = place.livingAreaSourceAdminId ?? row?.parentId ?? null;
      delete place.livingAreaSourceAdminId;
    }
    writeDraftPlace(file,id,{});
  }
  async function listPersonal() {
    const items = personalItems(store.read());
    await Promise.all(items.filter(item => item.name === item.id).map(async item => {
      item.name = (await resolvePlace?.(item.id))?.name || item.id;
    }));
    return items;
  }
  return {
    async load() {
      catalog = await rawCatalog();
      if (catalog.removingDraftKey) return serialized(()=>copy(catalog.drafts));
      return copy(catalog.drafts);
    },
    list: () => copy(catalog.drafts),
    removeProject(key) {
      return serialized(async () => {
        if (!rowByKey(key)) return;
        await persistCatalog({...catalog,removingDraftKey:key});
        await finishRemoval();
      });
    },
    reconcileCopilotProfiles(validate) {
      return serialized(async () => {
        for (const row of catalog.drafts) {
          const file = await readRaw(row.key);
          const copilot = file.workbenchCopilot;
          if (!own(copilot, 'selectedProfileId')) continue;
          const next = validate(copilot.selectedProfileId);
          if (next === copilot.selectedProfileId) continue;
          copilot.selectedProfileId = next;
          await writeCheckedDraft(file);
        }
      });
    },
    getPreviews, getPreviewError: () => previewError,
    async restorePreviews() { try { await refreshPreview(); return true; } catch { return false; } },
    getTarget() {
      const row = rowByKey(targetKey);
      return row ? {type:'work',key:row.key,title:row.title,mapId} : PERSONAL;
    },
    async setTarget(key) {
      if (key != null && !rowByKey(key)) throw new Error('找不到这个作品草稿箱。');
      targetKey = key;
      onChange();
      return this.getTarget();
    },
    setPreview(key, enabled) {
      return serialized(async () => {
        const previous = catalog;
        if (!rowByKey(key)) throw new Error('找不到这个作品草稿箱。');
        const keys = (catalog.previewKeys || catalog.drafts.filter(row => row.preview).map(row => row.key)).filter(value => value !== key);
        if (enabled) keys.push(key);
        await persistCatalog({ ...catalog, previewKeys:keys,drafts:catalog.drafts.map(row => row.key === key ? {...row,preview:Boolean(enabled)} : row) });
        try { await refreshPreview(); }
        catch (error) { await persistCatalog(previous); throw error; }
        onChange();
      });
    },
    create: input => createFile({ ...draftHeader(mapId, input), places:[] }),
    upgradeOfficial: file => library.upgradeDraftOfficialEntries?.(file) || file,
    async importWork(input, {mode, authorId, workId, title} = {}) {
      const file = typeof input === 'string' ? JSON.parse(input.replace(/^\uFEFF/, '')) : copy(input);
      if (file?.format !== 'living-japan-author-places' || file.mapId !== mapId) throw new Error('请选择属于当前地图的地点作品。');
      const checked = library.validate(file);
      if (!checked.valid) throw new Error(checked.errors.map(error => `${error.path} ${error.message}`).join('\n'));
      const lineageId = file.lineageId || `${file.authorId}/${file.workId}`;
      if (mode === 'iterate') {
        const version = Number(file.version) + 1;
        if (!Number.isSafeInteger(version)) throw new Error('作品版本号已经达到上限。');
        const draft = {...file,lineageId,version};
        return createFile(library.upgradeDraftOfficialEntries?.(draft) || draft);
      }
      if (mode !== 'derive') throw new Error('请选择重编方式。');
      const header = draftHeader(mapId,{authorId,workId,title,version:1});
      if (header.authorId === file.authorId && header.workId === file.workId) throw new Error('衍生作品请使用新的作者或作品标识。');
      const draft = {...file, ...header, lineageId,
        basedOn:{authorId:file.authorId,workId:file.workId,title:file.title,version:file.version}};
      delete draft.nextPlaceSeq;
      delete draft.nextExclusiveSeq;
      return createFile(library.upgradeDraftOfficialEntries?.(draft) || draft);
    },
    read: async key => publicFile(await readRaw(key)), update, listPersonal,
    async readWithdrawn(key,id) { return copy((await readRaw(key)).workshopOrigins?.withdrawn?.[id]); },
    withdrawAsset(key,id) {
      return update(key,file => {
        const row = draftPlace(file,id);
        if (!row || !isWorkPlaceId(id) || id.startsWith(`@work:${file.authorId}/${file.workId}/`))
          throw new Error('只能在这里撤下上游作品地点。');
        ((file.workshopOrigins ||= {}).withdrawn ||= {})[id] = row;
        file.withdrawnPlaceIds = [...new Set([...(file.withdrawnPlaceIds || []),id])];
        removeDraftPlace(file,id,row);
      });
    },
    async migratePersonal(key, ids, {mode} = {}) {
      if (!['copy', 'move'].includes(mode)) throw new Error('请选择复制或正式移交。');
      return serialized(async () => {
        const before = store.read(), selected = selectedPersonalRows(before,ids);
        if (!selected.length) throw new Error('请选择要迁入的个人资料。');
        const file = await readRaw(key), targets = migrateRows(file, selected, before);
        Object.assign(file,library.upgradeDraftOfficialEntries?.(file) || file);
        await persistDraft(file);
        if (mode === 'move') {
          try { await store.update(saved => removeMovedPersonal(saved, selected, targets), { expectedRevision:before.revision }); }
          catch (error) { await changed(key); throw new Error(`作品草稿已保留，个人档清除未确认：${error.message}`); }
        }
        await changed(key);
        return ids.length;
      });
    },
    async export(key) {
      const file = publicFile(await readRaw(key));
      const issues = inspectDraftContent(file);
      if (issues.length) throw new Error(issues.join('\n'));
      const checked = library.preflightDraftExport ? await library.preflightDraftExport(file,anchorSource) : JSON.parse(library.exportFile(file));
      return { filename:`${checked.authorId}__${checked.workId}_v${checked.version}.json`, json:JSON.stringify(checked, null, 2) };
    },
    async removeAsset(key, id, {mode} = {}) {
      if (!['delete', 'personal'].includes(mode)) throw new Error('请选择转为个人档或删除。');
      return serialized(async () => {
        const file = await readRaw(key), row = draftPlace(file, id), withdrawn = file.withdrawnPlaceIds?.includes(id);
        if (!row && !withdrawn) throw new Error('草稿中已找不到这项改动。');
        const draftOwned = isWorkPlaceId(id) && id.startsWith(`@work:${file.authorId}/${file.workId}/`);
        if (mode === 'personal') {
          const transferred = (file.workshopOrigins ||= {}).personal ||= {};
          let personalId = id;
          if (draftOwned) {
            personalId = transferred[id];
            if (!personalId) {
              personalId = transferred[id] = await reservePlaceNumber(store);
              await persistDraft(file);
            }
          }
          await store.update(saved => {
            if (withdrawn) {
              const settings = saved.livingJapanSettings;
              settings.hiddenPlaceIds = [...new Set([...(settings.hiddenPlaceIds || []), id])];
            }
            if (!row) return;
            const { regionCode, parentId, ...fields } = draftPlaceFields(row);
            const table = draftOwned ? saved.placeEdits.created : saved.placeEdits.overrides;
            Object.assign(table[personalId] ||= {}, fields, regionCode ? {regionCode} : {});
            if (own(row, 'parentId')) table[personalId].parentId = transferred[parentId] || parentId;
            if (typeof row.body === 'string') (saved.placeBodyOverrides[personalId] ||= {}).main = {body:row.body,placeId:personalId};
            const movedEntryIds = new Map();
            if (row.exclusiveEntries?.length || row.withdrawnExclusiveEntryIds?.length || row.withdrawnLegacyOfficialEntries?.length) {
              const entries = saved.placeExclusiveEntries ||= {};
              const merged = new Map((entries[personalId] || []).map(entry => [entry.id, entry]));
              for (const entry of row.exclusiveEntries || []) {
                const historicalId = legacyOfficialExclusiveId(entry.legacyOfficialEntry);
                const newId = historicalId || (draftOwned || entry.id.startsWith(`@work:${file.authorId}/${file.workId}/`) ? `pex_${entry.id.slice(6).replace(/[^a-z0-9_]+/g,'_')}` : entry.id);
                movedEntryIds.set(entry.id,newId);
                merged.set(newId, normalizePlaceExclusiveEntry({...entry,id:newId,placeId:personalId}));
              }
              for (const entryId of row.withdrawnExclusiveEntryIds || []) merged.set(entryId, {id:entryId,placeId:personalId,withdrawn:true});
              for (const reference of row.withdrawnLegacyOfficialEntries || []) {
                const entryId = legacyOfficialExclusiveId(reference);
                if (entryId) merged.set(entryId,{id:entryId,placeId:personalId,withdrawn:true});
              }
              entries[personalId] = [...merged.values()];
            }
            if (row.exclusiveEntryOrder?.length) {
              const order = row.exclusiveEntryOrder.map(ref => typeof ref === 'string' ? movedEntryIds.get(ref) || ref : legacyOfficialExclusiveId(ref)).filter(Boolean);
              const orders = saved.placeExclusiveOrder ||= {};
              orders[personalId] = [...new Set([...order,...(orders[personalId] || [])])];
            }
          });
        }
        if (draftOwned && row) removeDraftPlace(file,id,row);
        else writeDraftPlace(file,id,{});
        if (withdrawn) {
          file.withdrawnPlaceIds = file.withdrawnPlaceIds.filter(value => value !== id);
          const original = file.workshopOrigins?.withdrawn?.[id];
          if (original) { writeDraftPlace(file,id,original); delete file.workshopOrigins.withdrawn[id]; }
        }
        await persistDraft(file);
        await changed(key);
      });
    },
  };
}
