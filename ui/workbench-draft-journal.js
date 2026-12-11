// LJ-Q51-DRAFT-JOURNAL: private, per-account browser drafts stay outside published works.
export async function openWorkbenchDraftJournal(win, context, boardId) {
  if (!win.indexedDB) return null;
  const accounts = context?.accountStorage;
  let account = accounts?.getItem('livingJapan.workbench.deviceScope');
  if (!account && accounts?.setItem) {
    account = win.crypto.randomUUID();
    accounts.setItem('livingJapan.workbench.deviceScope', account);
  }
  const name = 'livingJapan.workbench.drafts.' + JSON.stringify([account || 'local', boardId]);
  const db = await new Promise((resolve, reject) => {
    const request = win.indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('projects', {keyPath:'key'});
      request.result.createObjectStore('navigation');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  function result(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  async function write(action) {
    const tx = db.transaction(['projects','navigation'], 'readwrite');
    const done = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || new Error('草稿暂存中断'));
    });
    try { action(tx.objectStore('projects'), tx.objectStore('navigation')); }
    catch (error) {
      tx.abort();
      await done.catch(() => {});
      throw error;
    }
    await done;
  }
  return {
    async read() {
      const tx = db.transaction(['projects','navigation']);
      const [rows, activeKey] = await Promise.all([
        result(tx.objectStore('projects').getAll()), result(tx.objectStore('navigation').get('active')),
      ]);
      return {rows, activeKey};
    },
    save(row, oldKey, active = true) {
      return write((projects, nav) => {
        if (oldKey && oldKey !== row.key) projects.delete(oldKey);
        projects.put(row);
        if (active) nav.put(row.key, 'active');
      });
    },
    remove(key) { return write(projects => projects.delete(key)); },
    rekey(oldKey, key) {
      return write((projects, nav) => {
        const request = projects.get(oldKey);
        request.onsuccess = () => {
          if (!request.result) return;
          projects.put({...request.result, key, persisted:true});
          projects.delete(oldKey);
          const active = nav.get('active');
          active.onsuccess = () => { if (active.result === oldKey) nav.put(key, 'active'); };
        };
      });
    },
    close() { db.close(); },
  };
}
