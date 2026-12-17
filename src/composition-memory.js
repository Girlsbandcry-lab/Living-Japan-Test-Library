// LJ-COMPOSITION-MEMORY-20261129: one composed place list per map survives a reload. The caller's identity names
// everything the list is derived from; a record under any other identity is replaced by the next composition.
import { COMPOSITION_DATABASE } from './metro-cache-migration.js';
const table = 'maps';

function request(mode, action) {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(COMPOSITION_DATABASE, 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(table);
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const connection = opening.result;
      try {
        const transaction = connection.transaction(table, mode), pending = action(transaction.objectStore(table));
        transaction.oncomplete = () => { connection.close(); resolve(pending.result); };
        transaction.onerror = transaction.onabort = () => { connection.close(); reject(transaction.error); };
      } catch (error) { connection.close(); reject(error); }
    };
  });
}

// A browser that withholds storage, even by throwing as soon as indexedDB is named, composes on every start as before.
export function createCompositionMemory() {
  return {
    async read(mapId, identity) {
      try {
        const record = await request('readonly', store => store.get(mapId));
        return record?.identity === identity ? record.content : undefined;
      } catch { return undefined; }
    },
    async write(mapId, identity, content) {
      try { await request('readwrite', store => store.put({ identity, content }, mapId)); } catch {}
    },
  };
}
