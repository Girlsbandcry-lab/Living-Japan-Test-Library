// LJ-METRO-CACHE-MIGRATION-20261204: v4.2 names, summaries and classifications use a fresh derived cache.
// Change this only when identical packs, names and works would produce different cached rows.
export const PLACE_CACHE_FORMAT = '20261206.2';
export const LEGACY_CACHE_MARK = '\u0000legacy-metro-cache-migration';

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

export async function clearLegacyMetroCaches() {
  // These two stores hold rebuildable Japanese place results only. The completion marks
  // are committed with their respective clear, including when multiple tabs start together.
  await Promise.allSettled([
    clearStoreOnce('living-japan-compositions', 'maps'),
    clearStoreOnce('living-japan-worker-reads', 'answers', ['identity', 'key']),
  ]);
}
