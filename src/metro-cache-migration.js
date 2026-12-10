// LJ-METRO-CACHE-MIGRATION-20261204: v4.2 names, summaries and classifications use a fresh derived cache.
// Change this only when identical packs, names and works would produce different cached rows.
export const PLACE_CACHE_FORMAT = '20261211.35';
export const LEGACY_CACHE_MARK = '\u0000metro-cache-' + PLACE_CACHE_FORMAT;

function clearStoreOnce(database, table, keyPath) {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(database, 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(table, keyPath ? {keyPath} : undefined);
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const tx = db.transaction(table, 'readwrite'), store = tx.objectStore(table);
      const marker = keyPath ? [LEGACY_CACHE_MARK, ''] : LEGACY_CACHE_MARK;
      const found = store.get(marker);
      found.onsuccess = () => {
        if (found.result) return;
        store.clear();
        if (keyPath) store.put({identity:LEGACY_CACHE_MARK, key:''});
        else store.put(true, marker);
      };
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

export async function upgradeBrowserCaches(storage) {
  const key = 'living_japan_browser_cleanup_version';
  try { if (storage?.getItem(key) === PLACE_CACHE_FORMAT) return; } catch { storage = null; }
  const cleared = await clearLegacyMetroCaches();
  try {
    for (const id of ['living_japan_wb_quick_tags_v2','living_japan_worldbook_categories_v3']) storage?.removeItem(id);
    if (cleared) storage?.setItem(key,PLACE_CACHE_FORMAT);
  } catch { /* The next permitted browser session retries. */ }
}

export async function clearLegacyMetroCaches() {
  // These two stores hold rebuildable Japanese place results only. The completion marks
  // are committed with their respective clear, including when multiple tabs start together.
  const results = await Promise.allSettled([
    clearStoreOnce('living-japan-compositions', 'maps'),
    clearStoreOnce('living-japan-worker-reads', 'answers', ['identity', 'key']),
  ]);
  return results.every(result=>result.status === 'fulfilled');
}
