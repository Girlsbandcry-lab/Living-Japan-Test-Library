import { vaultName } from './distribution.js';

// LJ-TWO-TABS: hold one same-origin writer per file through its read, write and verification.
export async function withFileWriteLock(name, write) {
  name = vaultName(name);
  if (globalThis.navigator?.locks?.request) return navigator.locks.request(name, write);
  if (!globalThis.indexedDB) {
    if (typeof window === 'undefined') return write();
    throw new Error('浏览器未提供跨标签保存功能，请使用 localhost 或 HTTPS 打开酒馆后重试');
  }

  // HTTP LAN pages can use IndexedDB. Only a version upgrade owns the lock;
  // other upgrades wait until this connection closes, also on tab shutdown.
  const database = 'huodian-map-write-' + name;
  function open(version) {
    return new Promise((resolve, reject) => {
      const request = version === undefined ? indexedDB.open(database) : indexedDB.open(database, version);
      let upgraded = false;
      request.onupgradeneeded = () => { upgraded = true; };
      request.onsuccess = () => resolve({ connection: request.result, upgraded });
      request.onerror = () => reject(request.error);
    });
  }
  for (;;) {
    const { connection } = await open();
    const nextVersion = connection.version + 1;
    connection.close();
    let attempt;
    try { attempt = await open(nextVersion); }
    catch (error) { if (error.name === 'VersionError') continue; throw error; }
    if (!attempt.upgraded) { attempt.connection.close(); continue; }
    try { return await write(); }
    finally { attempt.connection.close(); }
  }
}
