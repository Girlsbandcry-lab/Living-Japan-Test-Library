import { isRetiredLegacyMaterialId as retired } from './material-catalog.js';
import { bindingMap } from './place-binding-edits.js';
import { sharedMaterialId } from './material-identifiers.js';
import { samePublicationContent } from './portable-components.js';
import { LEGACY_CATEGORY_REDIRECTS } from './place-taxonomy-v3.js';
import { workPlaceIdPattern } from './place-numbers.js';

const packagePrefix = 'LJ_FRAGMENT_';
const groupPrefix = 'LJ_MATERIAL_';
const entries = value => Object.entries(value || {});
const hasBody = value => typeof value === 'string' && Boolean(value.trim());
const targetOf = id => LEGACY_CATEGORY_REDIRECTS[id];
function decode(value) {
  if (!value.includes('%')) return value;
  try { return decodeURIComponent(value); } catch { return value; }
}
function packageFragment(key) {
  return typeof key === 'string' && key.startsWith(packagePrefix) ? decode(key.slice(packagePrefix.length)) : '';
}
export function ownCategory(id) {
  return typeof id === 'string' && id.startsWith('@own/') ? decode(id.split('/')[1]) : '';
}
function retiredGroup(key) {
  if (!key.startsWith(groupPrefix) || key.startsWith('LJ_MATERIAL_REGION_') || key.startsWith('LJ_MATERIAL_LAYER_')) return false;
  const raw = key.slice(groupPrefix.length);
  const path = raw.includes('/') ? raw : decode(raw);
  const separator = path.lastIndexOf('/');
  return separator >= 0 && retired(decode(path.slice(separator + 1)));
}
const workBindingPrefix = new RegExp('^place-edit:(?:[0-9A-Z]{5}|' + workPlaceIdPattern + '):');
function bindingCategory(key, row) {
  if (row.categoryId) return row.categoryId;
  const prefix = workBindingPrefix.exec(key)?.[0];
  if (prefix) return key.slice(prefix.length);
  if (key.startsWith('place-edit:')) return key.split(':').slice(2).join(':');
  if (key.startsWith('[')) {
    try { const pair = JSON.parse(key); if (pair.length === 2) return pair[1]; } catch {}
  }
}
function migrateBindings(links) {
  if (!links) return;
  for (const [key, row] of entries(links)) {
    const old = bindingCategory(key,row);
    if (!retired(old)) continue;
    delete links[key];
    const target = targetOf(old);
    if (!target) continue;
    let id = key;
    const prefix = workBindingPrefix.exec(key)?.[0];
    if (prefix) id = prefix + target;
    else if (key.startsWith('place-edit:')) id = key.slice(0,key.lastIndexOf(':') + 1) + target;
    else if (row.entityId && key === JSON.stringify([row.entityId,old])) id = JSON.stringify([row.entityId,target]);
    if (!links[id] || row.enabled===false) links[id] = {...row, ...(row.id ? {id} : {}), categoryId:target};
  }
}

// LJ-R44-PERSONAL-DRAFTS: retired scaffolds go away; handwritten drafts without a successor remain in backup.
export function purgeRetiredMaterialScaffolds(source) {
  const library = source.materialLibrary || {};
  const categories = library.categories || {}, fragments = library.fragments || {};
  const settings = source.livingJapanSettings || {};
  const texts = source.livingJapanTextOverrides || {};
  const changed = new Map();
  function changeFor(id) {
    if (changed.has(id)) return changed.get(id);
    const old = ownCategory(id) || fragments[id]?.categoryId;
    if (!retired(old)) return;
    const target = targetOf(old);
    const next = !target ? null : ownCategory(id)
      ? '@own/' + encodeURIComponent(target) + '/' + id.split('/').slice(2).join('/') : id;
    const occupied = next && next !== id && Object.hasOwn(fragments,next);
    const change = {old, target, next, occupied, row:fragments[id], name:categories[old]?.name};
    changed.set(id, change);
    return change;
  }
  function archive(id, change, record, slot, body) {
    if (!hasBody(body)) return;
    source.livingJapanTextOverrides = texts;
    const orphans = texts.orphans ||= {};
    const archiveId = sharedMaterialId('retired-personal',slot,'fragment');
    const base = 'archived-personal/retired/' + archiveId;
    const row = change.row || {};
    const retiredMaterial = {...row, ...record, ...(categories[change.old] ? {category:{...categories[change.old]}} : {}),
      title:record?.title || row.title || change.name || change.old,
      originalCategoryId:change.old, originalFragmentId:id, originalSlotKey:slot};
    delete retiredMaterial.body;
    let key = base, copy = 1;
    while (Object.hasOwn(orphans,key)) {
      const saved = orphans[key];
      if (saved.body === body && samePublicationContent(saved.retiredMaterial,retiredMaterial)) return;
      key = base + '/' + ++copy;
    }
    orphans[key] = {...record, retiredMaterial,
      body,
      packageId:'LJ_ARCHIVE_' + archiveId, slotKey:key};
  }
  for (const [id,row] of entries(fragments)) {
    const change = changeFor(id);
    if (!change) continue;
    const {next,target} = change;
    if (next === id) { row.categoryId = target; continue; }
    delete fragments[id];
    if (!next || change.occupied) {
      archive(id,change,null,'P/' + packagePrefix + encodeURIComponent(id),row.body);
      continue;
    }
    fragments[next] = {...row,id:next,categoryId:target};
  }
  for (const name of ['records','orphans']) {
    for (const [slot,record] of entries(texts[name])) {
      if (record?.packageId?.startsWith('LJ_ARCHIVE_')) {
        if (retired(record.retiredMaterial?.originalCategoryId) && typeof record.body === 'string' && !record.body.trim()) delete texts[name][slot];
        continue;
      }
      const at = slot.indexOf(packagePrefix);
      const id = packageFragment(record?.packageId) || (at >= 0 ? packageFragment(slot.slice(at)) : '');
      const change = id && changeFor(id);
      if (!change) continue;
      const {next} = change;
      if (next === id) continue;
      delete texts[name][slot];
      if (!hasBody(record.body)) continue;
      const nextPackage = next && packagePrefix + encodeURIComponent(next);
      const nextSlot = next && (at >= 0 ? slot.slice(0,at) : 'P/') + nextPackage;
      if (!nextSlot || change.occupied || texts.records?.[nextSlot] || texts.orphans?.[nextSlot]) {
        archive(id,change,record,slot,record.body);
      } else {
        texts[name][nextSlot] = {...record,slotKey:nextSlot,packageId:nextPackage};
      }
    }
  }
  for (const [id,row] of entries(categories)) {
    if (retired(id)) { delete categories[id]; continue; }
    if (retired(row.parentId)) {
      const parent = targetOf(row.parentId);
      row.parentId = parent?.startsWith(String(row.layer).toLowerCase() + '.') ? parent : null;
    }
  }
  migrateBindings(library.bindings);
  for (const table of [library.places,source.personalPlaces,source.customSlots,source.placeEdits?.created,source.placeEdits?.overrides]) {
    for (const [,place] of entries(table)) for (const key of ['bindings','bindingRemovals']) {
      if (!Array.isArray(place?.[key])) continue;
      const migrated = place[key].filter(row => {
        if (!retired(row?.categoryId)) return true;
        const target = targetOf(row.categoryId);
        if (!target) return false;
        row.categoryId = target;
        return true;
      });
      place[key]=[...bindingMap(migrated).values()];
    }
  }
  for (const key of Object.keys(settings.groups || {})) if (retiredGroup(key)) delete settings.groups[key];
  for (const [key,enabled] of entries(settings.packages)) {
    const id = packageFragment(key);
    const change = id && changeFor(id);
    if (change && change.next !== id) {
      delete settings.packages[key];
      // A blanket old default must not override the destination's own switch.
      if (change.next && enabled === false) settings.packages[packagePrefix + encodeURIComponent(change.next)] ??= false;
    }
  }
}
