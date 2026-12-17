import { retiredRuntimeGroups } from './retired-runtime-groups.js';
import { LEGACY_TN_CATEGORY_REDIRECTS } from './material-catalog.js';
import { ownCategory } from './retired-material-migration.js';

const slotPrefix = 'P/LJ_FRAGMENT_';
const text = value => typeof value === 'string' && Boolean(value.trim());
function decode(value) {
  try { return decodeURIComponent(value); } catch { return value; }
}

// Operate on the stored profile: unrelated settings, placement and prose stay byte-for-byte in their value.
export function retireProfileScaffolds(profile) {
  let changed = false;
  function remove(table, key) {
    if (!table || !Object.hasOwn(table,key)) return;
    delete table[key]; changed = true;
  }
  for (const owner of [profile,profile.settings,profile.livingJapanSettings]) remove(owner,'tnAutoRegional');
  for (const settings of [profile.settings,profile.livingJapanSettings]) {
    const groups = settings?.groups;
    for (const id of Object.keys(groups || {})) {
      if (retiredRuntimeGroups.has(id)) { remove(groups,id); continue; }
      const pair = /^LJ_MATERIAL_([^/]*)\/(.+)$/.exec(id);
      const target = pair && LEGACY_TN_CATEGORY_REDIRECTS[decode(pair[2])];
      if (target && !profile.materialLibrary?.categories?.[decode(pair[2])]) {
        const replacement = 'LJ_MATERIAL_' + pair[1] + '/' + encodeURIComponent(target);
        if (groups[id] === false) groups[replacement] ??= false;
        remove(groups,id);
      }
    }
  }
  const library = profile.materialLibrary;
  const overrides = profile.livingJapanTextOverrides;
  const slots = [overrides?.records,overrides?.orphans];
  const isSpatial = id => {
    const categoryId = ownCategory(id), layer = library?.categories?.[categoryId]?.layer;
    return layer === 'IN' || layer === 'EX' || /^(?:(?:IN|EX)_C\d{6}$|(?:in|ex)\.)/.test(categoryId);
  };
  for (const [id, row] of Object.entries(library?.fragments || {})) {
    if (!id.startsWith('@own/') || isSpatial(id)) continue;
    const key = slotPrefix + encodeURIComponent(id);
    if (text(row.body) || row.sharedBodyRef?.hasText || row.bodyRef?.hasText || slots.some(table => text(table?.[key]?.body))) continue;
    remove(library.fragments,id);
    for (const settings of [profile.settings,profile.livingJapanSettings]) remove(settings?.packages,key.slice(2));
  }
  for (const table of slots) {
    for (const [key,record] of Object.entries(table || {})) {
      if (!key.startsWith(slotPrefix) || typeof record?.body !== 'string' || text(record.body)) continue;
      const id = decode(key.slice(slotPrefix.length));
      if (id.startsWith('@own/') && !isSpatial(id) && !library?.fragments?.[id]) remove(table,key);
    }
  }
  return changed;
}
