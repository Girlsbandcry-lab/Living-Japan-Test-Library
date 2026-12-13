import { normalizeBirdScale } from './ui-preferences.js';
import { normalizeMaterialLibrary } from './material-library.js';
import { mergeMaterialNumbers } from './material-number-backup.js';
import { bindingChoice, bindingKey, bindingMap, importBindingRecord, mergeBindingEdits } from './place-binding-edits.js';
import { normalizePlaceEdits } from './place-edits.js';
import { normalizeRailLineEdits } from './rail-line-edits.js';
import { clearPersonalPlaceShortcuts, normalizePlaceBodyOverrides, normalizePersonalPlaceSnapshots } from './personal-place-data.js';
import { normalizePlaceExclusiveOrderMap, normalizePlaceExclusiveOverlayMap } from './place-exclusive-entries.js';
import { mergePlaceNumberCursor, isPlaceEntityId, isShortPlaceNumber } from './place-numbers.js';
import { withFileWriteLock } from './file-write-lock.js';
import { migrateLegacyTextFile, migratePersonalMaterialIds } from './personal-material-ids.js';
import { migrateMetroExclusiveTitles } from './metro-exclusive-title-migration.js';
import { portableSubApiSettings } from './sub-api-options-backup.js';
import { bindKnownSubApiDestinations, migrateSubApiSettings, needsSubApiMigration, subApiDeviceStorage } from './sub-api-options-migration.js';

const PRODUCT_ID = 'living-japan';
const BACKUP_FORMAT = 'living-japan-user-backup';
const LEGACY_FORMAT = 'living-japan-text-overrides';
const clone = value => JSON.parse(JSON.stringify(value));
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const MATERIAL_MAPS = ['categories', 'regions', 'fragments', 'places', 'bindings'];
const validPlaceTextOwner = record => record?.placeId == null || record.placeId === '' || isPlaceEntityId(record.placeId);

function storageError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}
const equal = (left, right) => JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));

function mergeObject(current, incoming) {
  const merged = { ...current };
  for (const [key, value] of Object.entries(incoming)) {
    Object.defineProperty(merged, key, { value: isObject(value) && isObject(current[key]) ? mergeObject(current[key], value) : clone(value), enumerable: true, writable: true, configurable: true });
  }
  return merged;
}

function customSlotMap(value) {
  if (Array.isArray(value)) return Object.fromEntries(value.map(slot => [slot.id, clone(slot)]));
  return isObject(value) ? clone(value) : {};
}

function checkedRecord(value, slotKey) {
  if (!isObject(value) || typeof value.packageId !== 'string' || typeof value.body !== 'string') {
    throw storageError('INVALID_BACKUP', `正文记录无效：${slotKey}`);
  }
  return { ...clone(value), slotKey, calendarSegmentId: value.calendarSegmentId || null };
}

function slotMatches(slot, record) {
  return slot.packageId === record.packageId && (slot.calendarSegmentId || null) === (record.calendarSegmentId || null);
}

// LJ-SHORT-PLACE-RECORDS-20261119
function placeEditPackageOwner(packageId) {
  const match = /^LJ_USER_place-edit%3A(.+)$/i.exec(packageId || '');
  if (!match) return null;
  try { return decodeURIComponent(match[1]); } catch { return ''; }
}
function keepNumberedPlaces(source) {
  const filter = (map, accepts) => Object.fromEntries(Object.entries(map || {}).filter(([id,row]) => accepts(id,row)));
  const validPlace = id => isPlaceEntityId(id);
  for (const key of ['personalPlaces','placeBodyOverrides','placeProseChoices','placeExclusiveEntries']) if (source[key]) source[key] = filter(source[key],validPlace);
  const edits = source.placeEdits;
  if (edits) {
    edits.created = filter(edits.created, isShortPlaceNumber);
    edits.overrides = filter(edits.overrides, validPlace);
  }
  const slots = customSlotMap(source.customSlots);
  source.customSlots = filter(slots, (_,slot) => isPlaceEntityId(slot?.entityId));
  const library = source.materialLibrary;
  if (library) {
    library.places = filter(library.places,validPlace);
    library.bindings = filter(library.bindings, (_,binding) => isPlaceEntityId(binding?.entityId));
  }
  const settings = source.livingJapanSettings;
  if (settings) for (const key of ['favoritePlaceIds','unfavoritedPlaceIds','hiddenPlaceIds'])
    if (Array.isArray(settings[key])) settings[key] = settings[key].filter(validPlace);
  if(settings?.placeSwitches)settings.placeSwitches=filter(settings.placeSwitches,validPlace);
  clearPersonalPlaceShortcuts(source, slot => {
    const id = slot?.entityId || slot?.endpoint?.id;
    return id && !isPlaceEntityId(id);
  });
  const removed = new Set(Object.keys(slots).filter(id => !Object.hasOwn(source.customSlots,id)).map(id => 'LJ_USER_' + encodeURIComponent(id)));
  const obsolete = id => {
    if (typeof id !== 'string') return false;
    const owner = placeEditPackageOwner(id);
    return removed.has(id) || (owner !== null && !isPlaceEntityId(owner));
  };
  if (settings?.packages) settings.packages = filter(settings.packages,id => !obsolete(id));
  const overrides = source.livingJapanTextOverrides;
  if (overrides) for (const key of ['records','orphans']) overrides[key] = filter(overrides[key],(_,record) => !obsolete(record?.packageId) && validPlaceTextOwner(record));
}

// LJ-USER-STORAGE: 用户文件写后读回才提交；旧正文槽保持独立身份。
export function createUserStore({ transport, initialData = {}, knownSlots = null, normalize = null, boardId, mapId, boardName = id => id, credentialStorage=subApiDeviceStorage() } = {}) {
  if (!transport?.read || !transport?.write) throw new TypeError('缺少用户文件读写接口');
  let normalizer = normalize;
  let slotSource = knownSlots;
  let importSlotSource = null;
  let migrateImportedEvents;
  let loaded = false;
  let serverSnapshot = null;
  let queue = Promise.resolve();
  const listeners = new Set();
  const previews = new WeakMap();
  const importedConnections = new WeakMap();
  const fileLock = transport.filename || `living-japan-user-${mapId || boardId || 'data'}.json`;
  const isMetroProfile = file => (mapId || boardId || file?.mapId || file?.boardId || 'japan') === 'japan';

  function currentSlots(container) {
    return typeof slotSource === 'function' ? slotSource(container) : slotSource;
  }

  // LJ-BACKUP-REGION-SLOTS-20261103: match imports against active packs without reclassifying saved drafts on ordinary reads.
  function setImportSlots(resolveSlots) {
    importSlotSource = resolveSlots;
    return () => { if (importSlotSource === resolveSlots) importSlotSource = null; };
  }

  function normalizeContainer(input, { resolveTextSlots = true, importing = false } = {}) {
    if (input != null && !isObject(input)) throw storageError('INVALID_DATA', '用户保存文件不是有效对象');
    if (input?.productId && input.productId !== PRODUCT_ID) throw storageError('INVALID_DATA', '用户文件不属于 Living Japan');
    if (Number(input?.storageVersion || 1) > 1) throw storageError('UNSUPPORTED_VERSION', '用户文件来自更新的保存格式，请先更新扩展');
    if (boardId && input?.boardId && boardId !== input.boardId) throw storageError('BOARD_MISMATCH', '个人资料所属板块不一致');
    if (mapId && input?.mapId && mapId !== input.mapId) throw storageError('BOARD_MISMATCH', '个人资料所属地图不一致');
    const source = { ...clone(initialData), ...(input == null ? {} : clone(input)) };
    if (importing && isMetroProfile(source) && source.placeExclusiveEntries) {
      source.placeExclusiveEntries = migrateMetroExclusiveTitles(source.placeExclusiveEntries);
    }
    migratePersonalMaterialIds(source, { importing, japan:isMetroProfile(source) });
    if (importing) migrateImportedEvents?.(source);
    keepNumberedPlaces(source);
    // LJ-R23-SUMMARY-DEFAULT: migrate once on load/import and keep later manual choices.
    const settings=isObject(source.livingJapanSettings) ? source.livingJapanSettings : {};
    if(settings.migratedCurrentSummaryDefaultV3!==true) {
      if(settings.placeExpansion?.currentSummary==='always') settings.placeExpansion.currentSummary='withoutBody';
      settings.migratedCurrentSummaryDefaultV3=true;
    }
    let result = {
      ...source,
      ...(boardId ? { boardId } : {}),
      ...(mapId ? { mapId } : {}),
      productId: PRODUCT_ID,
      storageVersion: 1,
      schemaVersion: source.schemaVersion ?? 1,
      revision: source.revision ?? 0,
      livingJapanSettings: settings,
      livingJapanTextOverrides: { schemaVersion: 1, records: {}, orphans: {}, ...(source.livingJapanTextOverrides || {}) },
      livingJapanUIPreferences: isObject(source.livingJapanUIPreferences) ? source.livingJapanUIPreferences : {},
      customSlots: customSlotMap(source.customSlots),
      materialLibrary: normalizeMaterialLibrary(source.materialLibrary),
      placeEdits: normalizePlaceEdits(source.placeEdits),
      railLineEdits: normalizeRailLineEdits(source.railLineEdits),
      personalPlaces: normalizePersonalPlaceSnapshots(source.personalPlaces),
      placeBodyOverrides: normalizePlaceBodyOverrides(source.placeBodyOverrides),
      ...(source.placeExclusiveEntries ? { placeExclusiveEntries: normalizePlaceExclusiveOverlayMap(source.placeExclusiveEntries) } : {}),
      ...(Object.hasOwn(source,'placeExclusiveOrder') ? { placeExclusiveOrder: normalizePlaceExclusiveOrderMap(source.placeExclusiveOrder) } : {}),
    };
    if (!Number.isSafeInteger(result.revision) || result.revision < 0) throw storageError('INVALID_DATA', '用户文件的保存版本无效');
    if (normalizer) result = normalizer(clone(result)) || result;
    const overrides = result.livingJapanTextOverrides;
    const slots = resolveTextSlots ? currentSlots(result) : null;
    if (!isObject(overrides?.records) || !isObject(overrides?.orphans)) throw storageError('INVALID_DATA', '用户正文记录结构无效');
    if (slots) {
      const records = {}, orphans = {};
      for (const [slotKey, value] of Object.entries({ ...overrides.orphans, ...overrides.records })) {
        const record = checkedRecord(value, slotKey);
        const slot = slots[slotKey];
        if (slot && slotMatches(slot, record)) records[slotKey] = record;
        else orphans[slotKey] = record;
      }
      result.livingJapanTextOverrides = { ...overrides, records, orphans };
    }
    return clone(result);
  }

  let confirmed = normalizeContainer(null);
  function serial(action) {
    const operation = queue.then(action);
    queue = operation.catch(() => {});
    return operation;
  }
  function notify(changed) {
    for (const listener of listeners) {
      try { listener(clone(confirmed), changed); } catch (error) { console.error('[Living Japan] 保存状态订阅失败', error); }
    }
  }
  async function load() {
    return serial(async () => {
      let raw = await transport.read();
      if (credentialStorage && needsSubApiMigration(raw?.livingJapanSettings,credentialStorage)) {
        raw=await withFileWriteLock(fileLock,async()=>{
          const current=await transport.read();
          if (!needsSubApiMigration(current?.livingJapanSettings,credentialStorage)) return current;
          const settings=migrateSubApiSettings(current.livingJapanSettings,credentialStorage);
          const next={...current,livingJapanSettings:settings,revision:normalizeContainer(current).revision+1};
          await transport.write(next);
          if (!equal(await transport.read(),next)) throw storageError('READBACK_MISMATCH','副接口私有设置转存后读回不一致，请重新打开后重试。');
          return next;
        });
      }
      if (credentialStorage) bindKnownSubApiDestinations(raw?.livingJapanSettings,credentialStorage);
      if (isMetroProfile(raw) && migrateMetroExclusiveTitles(raw?.placeExclusiveEntries) !== raw?.placeExclusiveEntries) {
        raw = await withFileWriteLock(fileLock, async () => {
          const current = await transport.read();
          if (!isMetroProfile(current)) return current;
          const updated = migrateMetroExclusiveTitles(current?.placeExclusiveEntries);
          if (updated === current?.placeExclusiveEntries) return current;
          const next = {...current, placeExclusiveEntries:updated, revision:normalizeContainer(current).revision + 1};
          await transport.write(next);
          if (!equal(await transport.read(), next)) throw storageError('READBACK_MISMATCH', '专属词条标题升级后读回不一致，请重新打开后重试');
          return next;
        });
      }
      const next = normalizeContainer(raw);
      serverSnapshot = raw == null ? null : clone(raw);
      confirmed = next;
      loaded = true;
      notify();
      return clone(confirmed);
    });
  }
  function read() { return clone(confirmed); }
  function update(mutator, { expectedRevision, changed } = {}) {
    return serial(() => withFileWriteLock(fileLock, async () => {
      if (!loaded) throw storageError('NOT_LOADED', '请先读取用户资料，再保存');
      if (expectedRevision !== undefined && expectedRevision !== confirmed.revision) throw storageError('SAVE_CONFLICT', '资料已在其他操作中更新。此次更改未保存；请先保留未保存的内容，再刷新页面后重试。');
      const remote = await transport.read();
      if (!equal(remote, serverSnapshot)) throw storageError('SAVE_CONFLICT', '另一页面或设备已保存了新内容。此次更改未保存；请先保留未保存的内容，再刷新页面后重试。');
      const draft = clone(confirmed);
      const replacement = await mutator(draft);
      const pending = replacement === undefined ? draft : replacement;
      const previousSettings=confirmed.livingJapanSettings,currentSettings=pending.livingJapanSettings;
      const connectionsChanged=credentialStorage && (!equal(previousSettings?.subApi,currentSettings?.subApi) ||
        !equal(previousSettings?.subApiPresets,currentSettings?.subApiPresets));
      if (connectionsChanged && needsSubApiMigration(currentSettings,credentialStorage)) {
        pending.livingJapanSettings=migrateSubApiSettings(pending.livingJapanSettings,credentialStorage);
      }
      const next = normalizeContainer(pending);
      next.revision = confirmed.revision + 1;
      await transport.write(next);
      const readback = await transport.read();
      if (!equal(readback, next)) throw storageError('READBACK_MISMATCH', '保存后服务器读回不一致，尚未确认保存完成；请保留当前输入');
      serverSnapshot = clone(readback);
      confirmed = normalizeContainer(readback);
      notify(changed);
      return read();
    }));
  }
  function setKnownSlots(slots) {
    slotSource = slots;
    confirmed = normalizeContainer(confirmed);
    return read();
  }
  function setNormalizer(fn) {
    normalizer = fn;
    confirmed = normalizeContainer(confirmed);
    return read();
  }
  function exportBackup(preferences) {
    const data = portableSubApiSettings(read());
    if (preferences?.getBirdScale) (data.extensionUi ||= {}).birdScale = preferences.getBirdScale(data.extensionUi?.birdScale);
    return JSON.stringify({ format: BACKUP_FORMAT, formatVersion: 1, ...(boardId ? { boardId } : {}), ...(mapId ? { mapId } : {}), productId: PRODUCT_ID, exportedAt: new Date().toISOString(), data }, null, 2);
  }

  function importBackup(value) {
    const parsed = typeof value === 'string' ? JSON.parse(value) : clone(value);
    if (!isObject(parsed) || parsed.productId !== PRODUCT_ID || parsed.formatVersion !== 1 || ![BACKUP_FORMAT, LEGACY_FORMAT].includes(parsed.format)) {
      throw storageError('INVALID_BACKUP', '不是受支持的 Living Japan 用户备份');
    }
    const owner = parsed.mapId || parsed.data?.mapId || parsed.boardId || parsed.data?.boardId || 'japan';
    if ((mapId || boardId) && (mapId || boardId) !== owner) throw storageError('BOARD_MISMATCH', '这份备份属于“' + boardName(owner) + '”。请切换到该地图再导入。');
    const next = read();
    const summary = { added: 0, overwritten: 0, unresolved: 0, baseChanged: 0, imported: 0, customSlotsAdded: 0, customSlotsOverwritten: 0, materialRecordsAdded: 0, materialRecordsOverwritten: 0, placeEditsAdded: 0, placeEditsOverwritten: 0, placesCreatedAdded: 0, placesCreatedOverwritten: 0, materialLibraryIncluded: false, settingsIncluded: false };
    // LJ-BACKUP-PREVIEW: describe the same normalized records that confirmation will commit.
    const changes = { added: 0, unchanged: 0, overwritten: [] };
    function compare(previous, replacement, description, equivalent = equal) {
      if (previous === undefined) changes.added++;
      else if (equivalent(previous, replacement)) changes.unchanged++;
      else changes.overwritten.push(description);
    }
    const placeName = id => {
      for (const container of [confirmed, next]) {
        for (const row of [container.placeEdits.overrides[id], container.placeEdits.created[id], container.personalPlaces[id], container.materialLibrary.places[id]]) {
          if (row?.name || row?.originalName) return row.name || row.originalName;
        }
      }
      return '';
    };
    function compareBody(previous, replacement, description) {
      compare(previous, replacement, { ...description, previousBody: previous?.body, incomingBody: replacement.body },
        (left, right) => left.body === right.body && equal(left.branchCondition, right.branchCondition) && equal(left.branchActivation, right.branchActivation));
    }
    let records, orphans;
    if (parsed.format === BACKUP_FORMAT) {
      if (!isObject(parsed.data)) throw storageError('INVALID_BACKUP', '用户备份缺少内容');
      parsed.data = portableSubApiSettings(parsed.data);
      const incoming = normalizeContainer(parsed.data, { resolveTextSlots: false, importing: true });
      const renumbered=mergeMaterialNumbers(next.materialLibrary,incoming);
      if (renumbered.length) changes.materialNumbers=renumbered;
      if(Object.hasOwn(parsed.data,'railLineEdits')){
        for(const [id,line] of Object.entries(incoming.railLineEdits)){
          compare(next.railLineEdits[id],line,{kind:'个人电车线',id,title:line.name});
          next.railLineEdits[id]=line;
        }
      }
      if (Object.hasOwn(parsed.data,'personalPlaces')) {
        next.personalPlaces = { ...next.personalPlaces, ...incoming.personalPlaces };
        for (const [id, row] of Object.entries(incoming.personalPlaces))
          compare(confirmed.personalPlaces[id], row, { kind: '地点留存资料', placeId: id });
      }
      if (Object.hasOwn(parsed.data, 'placeExclusiveEntries')) {
        const currentEx = normalizePlaceExclusiveOverlayMap(next.placeExclusiveEntries || {});
        const incomingEx = normalizePlaceExclusiveOverlayMap(incoming.placeExclusiveEntries || {});
        for (const [id, rows] of Object.entries(incomingEx)) {
          compare(confirmed.placeExclusiveEntries?.[id], rows, { kind: '点位专属条件词条', placeId: id });
          const byEntryId = new Map((currentEx[id] || []).map(item => [item.id, item]));
          for (const item of rows) byEntryId.set(item.id, item);
          currentEx[id] = [...byEntryId.values()];
        }
        if (Object.keys(currentEx).length) next.placeExclusiveEntries = currentEx;
      }
      if (Object.hasOwn(parsed.data,'placeExclusiveOrder')) {
        for (const [id, order] of Object.entries(incoming.placeExclusiveOrder)) {
          compare(confirmed.placeExclusiveOrder?.[id], order, { kind: '专属词条顺序', placeId: id });
          (next.placeExclusiveOrder ||= {})[id] = order;
        }
      }
      if (incoming.placeProseChoices) next.placeProseChoices = {...next.placeProseChoices,...incoming.placeProseChoices};
      if (Object.hasOwn(parsed.data,'placeBodyOverrides')) {
        next.placeBodyOverrides = mergeObject(next.placeBodyOverrides,incoming.placeBodyOverrides);
        for (const [id, branches] of Object.entries(incoming.placeBodyOverrides)) {
          for (const branch of Object.keys(branches)) {
            const replacement = next.placeBodyOverrides[id][branch];
            compareBody(confirmed.placeBodyOverrides[id]?.[branch], replacement, { kind: '地点正文', placeId: id, branch, title: replacement.branchCondition?.label });
          }
        }
      }
      if (Object.hasOwn(incoming, 'placeNumberCursor')) next.placeNumberCursor = mergePlaceNumberCursor(next.placeNumberCursor, incoming.placeNumberCursor);
      const currentLinks=new Map();
      for (const row of Object.values(next.materialLibrary.bindings)) {
        if (!currentLinks.has(row.entityId)) currentLinks.set(row.entityId,[]);
        currentLinks.get(row.entityId).push(row);
      }
      if (Object.hasOwn(parsed.data, 'placeEdits')) for (const key of ['overrides', 'created']) {
        const added = key === 'created' ? 'placesCreatedAdded' : 'placeEditsAdded', overwritten = key === 'created' ? 'placesCreatedOverwritten' : 'placeEditsOverwritten';
        for (const [id, row] of Object.entries(incoming.placeEdits[key])) {
          summary[Object.hasOwn(next.placeEdits[key], id) ? overwritten : added]++;
          const existing=next.placeEdits[key][id], links=currentLinks.get(id);
          const merged=mergeBindingEdits(existing,row,links);
          if (!existing?.bindings && links?.length && row.bindings) {
            const edits=bindingMap(row.bindings), removed=bindingMap(row.bindingRemovals);
            for (const [target,old] of bindingMap(links)) {
              const replacement=edits.get(target);
              if (replacement || removed.has(target) || !row.bindingRemovals && !row.bindings.length)
                compare(bindingChoice(old),replacement && bindingChoice(replacement),
                  {kind:'地点挂接',placeId:id,id:old.id,materialId:old.categoryId,title:next.materialLibrary.categories[old.categoryId]?.name});
            }
          }
          compare(existing, merged, { kind: key === 'created' ? '自建地点' : '地点个人修改', placeId: id });
          next.placeEdits[key][id]=merged;
        }
      }
      next.customSlots = { ...next.customSlots, ...incoming.customSlots };
      for (const [id, slot] of Object.entries(incoming.customSlots)) {
        const previous = confirmed.customSlots[id];
        if (Object.hasOwn(confirmed.customSlots, id)) summary.customSlotsOverwritten++;
        else summary.customSlotsAdded++;
        compare(previous, slot, { kind: '自建正文空位资料', placeId: previous?.entityId || slot.entityId, title: previous?.title || slot.title, id });
      }
      // LJ-MATERIAL-PERSIST-20261030: merge whole metadata records before resolving their text slots.
      if (Object.hasOwn(parsed.data, 'materialLibrary')) {
        for (const key of MATERIAL_MAPS) {
          const current = next.materialLibrary[key], records = incoming.materialLibrary[key];
          const linkKey=row=>JSON.stringify([row.entityId,bindingKey(row)]);
          const oldLinks=key==='bindings' && new Map(Object.entries(current).map(([id,row])=>[linkKey(row),id]));
          for (const [id, row] of Object.entries(records)) {
            let previous = current[id];
            const kind = { categories: '词条分类', regions: '适用地域', fragments: '词条片段资料', places: '地点词条资料', bindings: '地点挂接' }[key];
            const description = { kind, id, title: previous?.title || previous?.name || row.title || row.name };
            if (key === 'places') description.placeId = id;
            if (key === 'bindings') {
              const oldId=oldLinks.get(linkKey(row));
              previous=importBindingRecord(next,incoming,row,current[oldId]);
              if (oldId && oldId!==id) delete current[oldId];
              description.placeId = row.entityId;
              const categoryId = previous?.categoryId || row.categoryId;
              description.materialId=categoryId;
              description.title = next.materialLibrary.categories[categoryId]?.name;
            }
            if (previous!==undefined) summary.materialRecordsOverwritten++;
            else summary.materialRecordsAdded++;
            if (key==='bindings') compare(previous,row,description,(a,b)=>!a.removed && equal(bindingChoice(a),bindingChoice(b)));
            else compare(previous, row, description);
          }
          next.materialLibrary[key] = { ...current, ...records };
        }
        summary.materialLibraryIncluded = true;
      }
      if (isObject(parsed.data.livingJapanSettings)) next.livingJapanSettings = mergeObject(next.livingJapanSettings, incoming.livingJapanSettings);
      for (const key of ['peerPlaceQuotas', 'peerSceneOverrides', 'wrappers', 'wrapperProfiles']) {
        if (isObject(parsed.data.livingJapanSettings) && Object.hasOwn(parsed.data.livingJapanSettings, key)) {
          if (incoming.livingJapanSettings[key] === undefined) delete next.livingJapanSettings[key];
          else next.livingJapanSettings[key] = clone(incoming.livingJapanSettings[key]);
        }
      }
      if (isObject(parsed.data.livingJapanUIPreferences)) next.livingJapanUIPreferences = mergeObject(next.livingJapanUIPreferences, incoming.livingJapanUIPreferences);
      // LJ-BACKUP-UI-01: restore exported UI choices; older backups leave them untouched.
      if (isObject(parsed.data.extensionUi)) next.extensionUi = mergeObject(isObject(next.extensionUi) ? next.extensionUi : {}, incoming.extensionUi);
      summary.settingsIncluded = ['livingJapanSettings', 'livingJapanUIPreferences', 'extensionUi'].some(key => isObject(parsed.data[key]));
      records = Object.entries(incoming.livingJapanTextOverrides.records).map(([slotKey, item]) => ({ ...item, slotKey }));
      orphans = Object.entries(incoming.livingJapanTextOverrides.orphans).map(([slotKey, item]) => ({ ...item, slotKey }));
    } else {
      const kept = list => !Array.isArray(list) ? list : list.filter(row => {
        if(!validPlaceTextOwner(row))return false;
        const owner = placeEditPackageOwner(row?.packageId);
        return owner === null || isPlaceEntityId(owner);
      });
      const file = migrateLegacyTextFile(parsed, {japan:isMetroProfile(next)});
      records = kept(file.records);
      orphans = kept(file.orphans ?? []);
    }
    if (!Array.isArray(records) || !Array.isArray(orphans)) throw storageError('INVALID_BACKUP', '用户备份正文列表无效');
    const slots = (importSlotSource ? importSlotSource(next) : currentSlots(next)) || {};
    const seen = new Set();
    for (const value of [...records, ...orphans]) {
      if (typeof value?.slotKey !== 'string' || !value.slotKey || seen.has(value.slotKey)) throw storageError('INVALID_BACKUP', '用户备份包含缺失或重复的正文槽');
      seen.add(value.slotKey);
      const record = checkedRecord(value, value.slotKey);
      const slot = slots[record.slotKey];
      const previous = next.livingJapanTextOverrides.records[record.slotKey] || next.livingJapanTextOverrides.orphans[record.slotKey];
      if (slot && !slotMatches(slot, record)) throw storageError('INVALID_BACKUP', `正文槽归属冲突：${record.slotKey}`);
      if (!slot) {
        if (previous && !slotMatches(previous, record)) throw storageError('INVALID_BACKUP', `正文槽归属冲突：${record.slotKey}`);
        delete next.livingJapanTextOverrides.records[record.slotKey];
        next.livingJapanTextOverrides.orphans[record.slotKey] = record;
        summary.unresolved += 1;
      } else {
        if (Object.hasOwn(next.livingJapanTextOverrides.records, record.slotKey)) summary.overwritten++;
        else summary.added++;
        next.livingJapanTextOverrides.records[record.slotKey] = record;
        delete next.livingJapanTextOverrides.orphans[record.slotKey];
        if (record.baseBuiltinSha256 !== slot.bodySha256) summary.baseChanged += 1;
        summary.imported += 1;
      }
      compareBody(previous, record, { kind: '正文', id: record.slotKey, packageId: record.packageId, placeId: previous?.placeId || record.placeId,
        segmentId: record.calendarSegmentId, unresolved: !slot });
    }
    for (const item of changes.overwritten) {
      const match = /^(LJ_USER_|LJ_FRAGMENT_)(.+)$/.exec(item.packageId || '');
      if (match) {
        let id;
        try { id = decodeURIComponent(match[2]); } catch { id = match[2]; }
        const source = match[1] === 'LJ_USER_' ? (confirmed.customSlots[id] || next.customSlots[id])
          : (confirmed.materialLibrary.fragments[id] || next.materialLibrary.fragments[id]);
        item.title = source?.title || source?.name;
        item.placeId ||= source?.entityId;
      }
      const owner = placeEditPackageOwner(item.packageId) ?? /^AUTHOR_PLACE_(.+)$/.exec(item.packageId || '')?.[1];
      if (!item.placeId && isPlaceEntityId(owner)) item.placeId = owner;
      if (item.placeId) item.placeName = placeName(item.placeId);
    }
    const preview = { format: parsed.format, summary, changes, baseRevision: confirmed.revision };
    if (parsed.format === BACKUP_FORMAT && Object.hasOwn(parsed.data.extensionUi || {}, 'birdScale')) {
      next.extensionUi.birdScale = normalizeBirdScale(next.extensionUi.birdScale);
      preview.birdScale = next.extensionUi.birdScale;
    }
    previews.set(preview, next);
    if (parsed.format===BACKUP_FORMAT && parsed.data.livingJapanSettings) importedConnections.set(preview,parsed.data.livingJapanSettings);
    return preview;
  }
  function applyImport(preview, preferences) {
    const next = previews.get(preview);
    if (!next) return Promise.reject(storageError('INVALID_BACKUP', '请先预览此备份，再确认导入'));
    return update(() => {
      bindKnownSubApiDestinations(importedConnections.get(preview),credentialStorage,true);
      return clone(next);
    }, { expectedRevision: preview.baseRevision }).then(async result => {
      importedConnections.delete(preview);
      previews.delete(preview);
      if (Object.hasOwn(preview, 'birdScale')) await preferences?.setBirdScale?.(next.extensionUi.birdScale);
      return result;
    });
  }
  return { load, read, update, setKnownSlots, setImportSlots, setNormalizer,
    readDirectoryPreferences:()=>({interfaceMode:confirmed.extensionUi?.interfaceMode,adultPlacesMode:confirmed.livingJapanSettings?.adultPlacesMode}),
    setEventImportMigration(apply) { migrateImportedEvents = apply; },
    exportBackup, importBackup, previewImport: importBackup, applyImport, subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); } };
}

function encodeUtf8Base64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
  return btoa(binary);
}

export function createSillyTavernTransport({ context, fetcher = globalThis.fetch, filename = 'living-japan-user-data.json' } = {}) {
  if (!/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.json$/.test(filename)) throw new Error('用户保存文件名无效');
  const fileUrl = `/user/files/${encodeURIComponent(filename)}`;
  const requestHeaders = () => ({ 'Content-Type': 'application/json', ...(context?.getRequestHeaders?.() || {}) });
  return {
    filename,
    async remove() {
      const response = await fetcher('/api/files/delete', { method:'POST', credentials:'same-origin',
        headers:requestHeaders(), body:JSON.stringify({path:fileUrl.slice(1)}) });
      if (!response.ok && response.status !== 404) throw storageError('DELETE_FAILED', `移除草稿文件失败（${response.status}）`);
    },
    async read() {
      const response = await fetcher(fileUrl, { method: 'GET', cache: 'no-store', credentials: 'same-origin' });
      if (response.status === 404) return null;
      if (!response.ok) throw storageError('READ_FAILED', `读取用户保存失败（${response.status}）`);
      return response.json();
    },
    async write(value) {
      const response = await fetcher('/api/files/upload', { method: 'POST', credentials: 'same-origin', headers: requestHeaders(), body: JSON.stringify({ name: filename, data: encodeUtf8Base64(JSON.stringify(value)) }) });
      if (!response.ok) throw storageError('WRITE_FAILED', `写入用户保存失败（${response.status}）`);
      const result = await response.json();
      if (typeof result?.path !== 'string' || result.path.replace(/^\//, '') !== fileUrl.slice(1)) throw storageError('WRITE_FAILED', '服务器没有确认正确的用户保存文件');
      return result;
    },
  };
}
