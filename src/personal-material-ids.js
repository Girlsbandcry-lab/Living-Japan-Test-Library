import { spatialCategoryId, spatialQuotaId } from './legacy-spatial-ids.js';
import { compactLegacySharedId } from './material-identifiers.js';
import { samePublicationContent } from './portable-components.js';
import { purgeRetiredMaterialScaffolds } from './retired-material-migration.js';
import { isPlaceEntityId, workPlaceIdPattern } from './place-numbers.js';

// LJ-PERSONAL-SHARED-IDS: migrate identity fields before matching personal drafts and switches to the installed work.
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
// The six retired branch IDs belonged only to the official Japanese events edition.
const eventBranches = {
  '@TH6S7RMB3':'@TFG4ZXYUN', '@TPZ4R0JWJ':'@TEPQ2SSPI', '@TOZE6K6OF':'@TK7XH5REG',
  '@T9HN0NI1P':'@T5E8F24OY', '@TC6LVSEXE':'@TWMKG5NX9', '@TPR8APPVE':'@TVX5WLIM5',
};
function category(id) {
  const compact = compactLegacySharedId(id, 'category');
  return eventBranches[compact] || spatialCategoryId(compact);
}
const region = id => compactLegacySharedId(id, 'region');

function encodedPart(value, convert) {
  let decoded;
  try { decoded = decodeURIComponent(value); } catch { return value; }
  const next = convert(decoded);
  return next === decoded ? value : encodeURIComponent(next);
}

function fragment(id) {
  if (typeof id === 'string' && id.startsWith('@own/')) {
    const parts = id.split('/');
    if (parts.length === 3) return '@own/' + encodedPart(parts[1], category) + '/' + encodedPart(parts[2], region);
  }
  return compactLegacySharedId(id, 'fragment');
}

function pkg(id) {
  const prefix = 'LJ_FRAGMENT_';
  return typeof id === 'string' && id.startsWith(prefix)
    ? prefix + encodedPart(id.slice(prefix.length), fragment) : id;
}

function group(id) {
  if (!id.startsWith('LJ_MATERIAL_')) return id;
  const scope = 'LJ_MATERIAL_SCOPE_';
  if (id.startsWith(scope)) return scope + pkg(id.slice(scope.length));
  const regionPrefix = 'LJ_MATERIAL_REGION_';
  if (id.startsWith(regionPrefix) && !id.includes('/')) return regionPrefix + encodedPart(id.slice(regionPrefix.length), region);
  const parts = id.slice('LJ_MATERIAL_'.length).split('/');
  return parts.length === 2 ? 'LJ_MATERIAL_' + encodedPart(parts[0], region) + '/' + encodedPart(parts[1], category) : id;
}

function slot(id) {
  if (typeof id !== 'string') return id;
  const match = /^(P\/|V\/[^/]+\/)(LJ_FRAGMENT_.+)$/.exec(id);
  return match ? match[1] + pkg(match[2]) : id;
}

function field(row, key, convert) {
  if (Object.hasOwn(row, key)) row[key] = convert(row[key]);
}

function remap(owner, name, keyFor, adjust) {
  if (!object(owner?.[name])) return;
  const result = new Map();
  for (const [id, row] of Object.entries(owner[name])) {
    const key = keyFor(id);
    if (adjust && object(row)) adjust(row, id);
    if (!result.has(key) || (name==='bindings' ? row?.enabled===false :
        name==='groups' || name==='packages' || name==='mapPointVisibility' ? row===false : key===id)) result.set(key,row);
  }
  owner[name] = Object.fromEntries(result);
}

const placeEditBinding = new RegExp('^(place-edit:(?:auto:)?)([0-9A-Z]{5}|' + workPlaceIdPattern + '):(.+)$');
function bindingIdentity(id) {
  if (typeof id !== 'string') return null;
  if (id.startsWith('place-edit:')) {
    const match = placeEditBinding.exec(id);
    return match ? { key: match[1] + match[2] + ':' + category(match[3]) } : null;
  }
  if (!id.startsWith('[')) return null;
  let parts;
  try { parts = JSON.parse(id); } catch { return null; }
  if (!Array.isArray(parts)) return null;
  let entityId, categoryId;
  if (parts.length === 3 && /^[a-f0-9]{64}$/.test(parts[0]) && typeof parts[2] === 'string') {
    entityId = parts[1];
    categoryId = category('@shared/' + parts[0] + '/' + parts[2]);
  } else if (parts.length === 2 && typeof parts[1] === 'string') {
    entityId = parts[0];
    categoryId = category(parts[1]);
  }
  if (!isPlaceEntityId(entityId) || !/^(?:@T[0-9A-Z]{8}|(?:IN|EX)_C\d{6})$/.test(categoryId)) return null;
  return { key: JSON.stringify([entityId, categoryId]), entityId, categoryId };
}

const bindingKey = id => bindingIdentity(id)?.key ?? id;
function bindingRow(row, id) {
  field(row, 'categoryId', category);
  field(row, 'id', bindingKey);
  if (Array.isArray(row.bindingIds)) row.bindingIds = row.bindingIds.map(bindingKey);
  const identity = bindingIdentity(id);
  if (identity?.entityId) {
    // Older toggle actions could save just {enabled:false} under a published binding's composite key.
    row.entityId ??= identity.entityId;
    row.categoryId ??= identity.categoryId;
    row.shared ??= true;
  }
}

function personalPlace(row) {
  if (!object(row)) return;
  field(row, 'climateRegionId', region);
  for (const field of ['typeId','materialTypeId','classificationId']) {
    if (row[field]) row[field] = spatialCategoryId(row[field]);
  }
  if (Array.isArray(row.typePathIds)) row.typePathIds = row.typePathIds.map(spatialCategoryId);
  if (object(row.peer)) personalPlace(row.peer);
  for (const rows of [row.bindings,row.bindingRemovals]) if (Array.isArray(rows)) {
    for (const link of rows) if (object(link)) bindingRow(link, link.id);
  }
}

function textRecord(row) {
  field(row, 'packageId', pkg);
  field(row, 'slotKey', slot);
}

function migrateDrafts(texts, importing) {
  const moves = new Map();
  for (const name of ['records', 'orphans']) {
    if (!object(texts?.[name])) continue;
    for (const [id, row] of Object.entries(texts[name])) {
      if (!object(row)) continue;
      textRecord(row);
      const key = slot(id);
      if (key === id) continue;
      if (!moves.has(key)) moves.set(key, []);
      moves.get(key).push({ name, id, row });
    }
  }
  for (const [key, rows] of moves) {
    for (const name of ['records', 'orphans']) if (object(texts[name]?.[key])) rows.push({ name, id: key, row: texts[name][key] });
    const priority = entry => (entry.name === 'records' ? 0 : 2) + (entry.id === key ? 0 : 1);
    rows.sort((a, b) => priority(a) - priority(b));
    for (const {name, id, row} of rows) { delete texts[name][id]; row.slotKey = key; }
    const [winner, ...alternatives] = rows;
    texts[winner.name][key] = winner.row;
    for (const {row} of alternatives) {
      if (samePublicationContent(winner.row, row)) continue;
      if (importing) throw new Error('同一词条的新旧编号下有两份不同的个人稿，请在原文件中核对后再导入：' + key);
      // An existing installation keeps the usable draft. The second draft has an independent, exportable orphan slot.
      texts.orphans ||= {};
      const base = 'archived-personal/' + key;
      let archived = base, copy = 1;
      while (Object.hasOwn(texts.orphans, archived)) archived = base + '/' + ++copy;
      texts.orphans[archived] = { ...row, slotKey: archived };
    }
  }
}

export function migratePersonalMaterialIds(source, { importing = false, japan = true } = {}) {
  const library = source.materialLibrary;
  for (const [name, convert] of [['categories', category], ['regions', region]]) {
    remap(library, name, convert, row => {
      field(row, 'id', convert);
      field(row, 'parentId', convert);
      if (Array.isArray(row.hiddenSliceIds)) row.hiddenSliceIds = row.hiddenSliceIds.map(fragment);
    });
  }
  remap(library, 'fragments', fragment, row => {
    field(row, 'id', fragment);
    field(row, 'categoryId', category);
    field(row, 'regionId', region);
    field(row, 'subjectSourceId', fragment);
    for (const key of ['typeId','subjectId','subjectParentId']) field(row,key,spatialCategoryId);
    for (const target of [row,row.eventPreview]) for (const key of ['venueTypeIds','defaultVenueTypeIds']) {
      if (Array.isArray(target?.[key])) target[key] = target[key].map(spatialCategoryId);
    }
  });
  remap(library, 'bindings', bindingKey, bindingRow);
  for (const places of [library?.places, source.personalPlaces, source.customSlots, source.placeEdits?.overrides, source.placeEdits?.created]) {
    for (const row of Object.values(places || {})) personalPlace(row);
  }
  const settings = source.livingJapanSettings;
  remap(source.extensionUi, 'mapPointVisibility', spatialCategoryId);
  remap(settings, 'peerPlaceQuotas', spatialQuotaId);
  for (const scene of Object.keys(settings?.peerSceneOverrides || {})) remap(settings.peerSceneOverrides, scene, spatialQuotaId);
  for (const profile of settings?.peerQuotaProfiles || []) remap(profile, 'quotas', spatialQuotaId);
  remap(settings, 'packages', pkg);
  remap(source.livingJapanSettings, 'groups', group);
  migrateDrafts(source.livingJapanTextOverrides, importing);
  // Move current drafts first so retired material cannot occupy their new address.
  if (japan) purgeRetiredMaterialScaffolds(source);
}

export function migrateLegacyTextFile(value, { japan = true } = {}) {
  const file = typeof value === 'string' ? JSON.parse(value) : value;
  if (!object(file) || file.format !== 'living-japan-text-overrides') return file;
  const result = { ...file };
  for (const name of ['records', 'orphans']) if (Array.isArray(file[name])) {
    result[name] = file[name].map(record => {
      if (!object(record)) return record;
      const row = { ...record };
      textRecord(row);
      return row;
    });
  }
  if (japan && Array.isArray(result.records) && Array.isArray(result.orphans || [])) {
    const texts = {};
    for (const name of ['records','orphans']) {
      const rows = result[name] || [];
      if (rows.some(row => !object(row) || typeof row.slotKey !== 'string')) return result;
      texts[name] = Object.fromEntries(rows.map(row => [row.slotKey,row]));
      if (Object.keys(texts[name]).length !== rows.length) return result;
    }
    purgeRetiredMaterialScaffolds({livingJapanTextOverrides:texts});
    result.records = Object.values(texts.records);
    result.orphans = Object.values(texts.orphans);
  }
  return result;
}
