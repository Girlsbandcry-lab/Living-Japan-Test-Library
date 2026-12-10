// LJ-WORKER-READ-MEMORY-20261130: only raw worker replies survive reloads. Their schema is PLACE_CACHE_FORMAT.
import { LEGACY_CACHE_MARK } from './metro-cache-migration.js';
const database = 'living-japan-worker-reads', table = 'answers', entryLimit = 6000;

function openDatabase() {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(database, 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(table, { keyPath: ['identity', 'key'] });
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => resolve(opening.result);
  });
}

function request(connection, mode, action) {
  return new Promise((resolve, reject) => {
    const transaction = connection.transaction(table, mode);
    const result = action(transaction.objectStore(table));
    transaction.oncomplete = () => resolve(result?.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}

export function createWorkerReadMemory(readIdentity) {
  const answers = new Map(), reading = new Map(), unwritten = new Map();
  let generation = 0;
  let identity, loading, connection, disposed = false, obsolete = [], nextOrder = 0, timer = null, saving = false, flushAgain = false;
  const page = globalThis.window, doc = globalThis.document;
  const onVisibility = () => { if (doc.hidden) flush(); };

  function schedule() {
    if (timer !== null) return;
    page?.addEventListener('pagehide', flush);
    doc?.addEventListener('visibilitychange', onVisibility);
    timer = setTimeout(flush, 1000);
  }

  function keep(key, value) {
    answers.set(key, value);
    if (answers.size <= entryLimit) return;
    const oldest = answers.keys().next().value;
    answers.delete(oldest);
    unwritten.delete(oldest);
    obsolete.push([identity, oldest]);
  }

  async function load() {
    try {
      const wanted = await readIdentity();
      if (!wanted) return;
      connection = await openDatabase();
      if (disposed) { connection.close(); return; }
      connection.onversionchange = close;
      const records = await request(connection, 'readonly', store => store.getAll());
      if (disposed) return;
      identity = wanted;
      // IndexedDB returns primary-key order. Persist insertion order so a reload keeps FIFO.
      for (const record of records.sort((a, b) => (a.order || 0) - (b.order || 0))) {
        if (record.identity === LEGACY_CACHE_MARK) { generation = record.generation || 0; continue; }
        if (record.identity === wanted) {
          nextOrder = Math.max(nextOrder, record.order || 0);
          keep(record.key, record.value);
        }
        else obsolete.push([record.identity, record.key]);
      }
      if (obsolete.length) schedule();
    } catch { /* Storage is optional. Keep using the worker. */ }
  }

  async function flush() {
    clearTimeout(timer);
    timer = null;
    if (saving) { flushAgain = true; return; }
    if (!unwritten.size && !obsolete.length) { if (disposed) connection?.close(); return; }
    saving = true;
    const batch = [...unwritten.values()], removed = obsolete;
    unwritten.clear();
    obsolete = [];
    try {
      // Start the transaction synchronously, while a departing document is still active.
      await request(connection, 'readwrite', store => {
        const marker = store.get([LEGACY_CACHE_MARK,'']);
        marker.onsuccess = () => {
          if ((marker.result?.generation || 0) !== generation) return;
          for (const key of removed) store.delete(key);
          for (const record of batch) store.put(record);
        };
      });
    } catch {
      obsolete = removed.concat(obsolete);
      for (const record of batch) {
        if (answers.has(record.key) && !unwritten.has(record.key)) unwritten.set(record.key, record);
      }
    } finally {
      saving = false;
      if (disposed || (!unwritten.size && !obsolete.length)) {
        page?.removeEventListener('pagehide', flush);
        doc?.removeEventListener('visibilitychange', onVisibility);
      }
      if (flushAgain) { flushAgain = false; void flush(); }
      else if (disposed) connection?.close();
    }
  }

  function remember(key, value) {
    if (disposed) return value;
    keep(key, value);
    unwritten.set(key, { identity, key, value, order: ++nextOrder });
    schedule();
    return value;
  }

  function close() {
    disposed = true;
    void flush();
  }

  return {
    close,
    async through(method, args, read) {
      await (loading ||= load());
      if (!identity || disposed) return read();
      const key = method + '\n' + JSON.stringify(args);
      if (answers.has(key)) return structuredClone(answers.get(key));
      if (!reading.has(key)) {
        reading.set(key, read().then(value => remember(key, value)).finally(() => reading.delete(key)));
      }
      return structuredClone(await reading.get(key));
    },
  };
}
