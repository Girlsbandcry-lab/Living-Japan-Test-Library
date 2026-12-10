// LJ-METRO-CACHE-MIGRATION-20261204: change the format only when the same packs produce different rows.
export const PLACE_CACHE_FORMAT = '20261211.35';
export const LEGACY_CACHE_MARK = '\u0000metro-cache-' + PLACE_CACHE_FORMAT;
const browserUpgradeVersion = PLACE_CACHE_FORMAT + '.1';

function writeStore(database, table, keyPath, change) {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(database, 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(table, keyPath ? {keyPath} : undefined);
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const tx = db.transaction(table, 'readwrite');
      change(tx.objectStore(table));
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

const writes = [
  ['living-japan-compositions','maps',null],
  ['living-japan-worker-reads','answers',['identity','key']],
];
export async function clearLegacyMetroCaches() {
  const results = await Promise.allSettled(writes.map(([database,table,keyPath]) => writeStore(database,table,keyPath,store => {
    const marker = keyPath ? [LEGACY_CACHE_MARK,''] : LEGACY_CACHE_MARK;
    const found = store.get(marker);
    found.onsuccess = () => {
      if (found.result) return;
      store.clear();
      if (keyPath) store.put({identity:LEGACY_CACHE_MARK,key:''});
      else store.put(true,marker);
    };
  })));
  return results.every(result=>result.status === 'fulfilled');
}

export function hasInstalledRegion(registry) {
  return Object.values(registry?.packages || {}).some(item => {
    const pack = item.installed?.manifest;
    return pack && pack.id !== 'common' && !pack.internal && !pack.hidden && !pack.optionalFor;
  });
}

export async function releaseUninstalledRegionCaches() {
  const results = await Promise.allSettled([
    writeStore(...writes[0], store=>store.delete('japan')),
    // Only Japan's regional worker persists replies in this table. Fence pending writes from older tabs.
    writeStore(...writes[1], store=>{
      const found = store.get([LEGACY_CACHE_MARK,'']);
      found.onsuccess = () => {
        store.clear();
        store.put({identity:LEGACY_CACHE_MARK,key:'',generation:(found.result?.generation || 0)+1});
      };
    }),
  ]);
  const done = results.every(result=>result.status === 'fulfilled');
  if (!done) {
    try { globalThis.localStorage?.setItem('living_japan_browser_cleanup_version',PLACE_CACHE_FORMAT); } catch {}
  }
  return done;
}

export async function upgradeBrowserCaches(storage, readRegionRegistry) {
  const key = 'living_japan_browser_cleanup_version';
  let previous;
  try { previous = storage?.getItem(key); } catch { storage = null; }
  if (previous === browserUpgradeVersion) return;
  let complete = await clearLegacyMetroCaches();
  if (complete && previous === PLACE_CACHE_FORMAT && readRegionRegistry) {
    const registry = await readRegionRegistry();
    if (!hasInstalledRegion(registry)) complete = await releaseUninstalledRegionCaches();
  }
  try {
    for (const id of ['living_japan_wb_quick_tags_v2','living_japan_worldbook_categories_v3']) storage?.removeItem(id);
    if (complete) storage?.setItem(key,browserUpgradeVersion);
  } catch { /* The next permitted browser session retries. */ }
}
