import { deferred } from './helpers/deferred.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkerReadMemory } from '../src/worker-read-memory.js';

// The browser stores cloned values under compound keys and commits each write transaction together.
function installMemoryDatabase(t) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  let records = new Map(), keyPath, nextWrite = deferred();
  const connection = {
    close() {},
    createObjectStore(_name, options) { keyPath = options.keyPath; },
    transaction(_table, mode) {
      const contents = new Map(records);
      const store = {
        get(key) {
          const read = {result: structuredClone(contents.get(JSON.stringify(key)))};
          queueMicrotask(() => read.onsuccess?.());
          return read;
        },
        getAll(_query, count) { return { result: structuredClone([...contents.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, value]) => value).slice(0, count)) }; },
        clear() { contents.clear(); },
        put(value) {
          const key = keyPath.map(field => value[field]);
          contents.set(JSON.stringify(key), structuredClone(value));
        },
        delete(key) { contents.delete(JSON.stringify(key)); },
      };
      const transaction = { objectStore: () => store };
      // IndexedDB commits after pending requests and their success callbacks have run.
      setImmediate(() => {
        if (mode === 'readwrite') {
          records = contents;
          nextWrite.resolve();
          nextWrite = deferred();
        }
        transaction.oncomplete();
      });
      return transaction;
    },
  };
  const database = {
    open() {
      const opening = { result: connection };
      queueMicrotask(() => {
        if (!keyPath) opening.onupgradeneeded();
        opening.onsuccess();
      });
      return opening;
    },
  };
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: database });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'indexedDB', previous);
    else delete globalThis.indexedDB;
  });
  return { nextWrite: () => nextWrite.promise, records: () => [...records.values()] };
}

const place = (memory, id, read) => memory.through('canonicalResolve', [id], read);
const unexpectedRead = async () => { throw new Error('Expected a saved answer'); };

test('concurrent callers share the worker read and receive independent copies', async t => {
  const database = installMemoryDatabase(t);
  const memory = createWorkerReadMemory(async () => 'first');
  let calls = 0;
  const read = async () => { calls++; return { detail: { name: 'Test place' } }; };
  const [first, second] = await Promise.all([place(memory, 'A', read), place(memory, 'A', read)]);
  first.detail.name = 'Edited';
  assert.equal(second.detail.name, 'Test place');
  assert.equal((await place(memory, 'A', unexpectedRead)).detail.name, 'Test place');
  assert.equal(calls, 1);
  await database.nextWrite();
});

test('a failed read can be retried and a successful null answer is remembered', async t => {
  const database = installMemoryDatabase(t);
  const memory = createWorkerReadMemory(async () => 'first');
  await assert.rejects(place(memory, 'missing', async () => { throw new Error('Read failed'); }), /Read failed/);
  assert.equal(await place(memory, 'missing', async () => null), null);
  assert.equal(await place(memory, 'missing', unexpectedRead), null);
  await database.nextWrite();
  const reloaded = createWorkerReadMemory(async () => 'first');
  assert.equal(await place(reloaded, 'missing', unexpectedRead), null);
});

test('reload uses the raw answer and a new identity replaces obsolete records', async t => {
  const database = installMemoryDatabase(t);
  const first = createWorkerReadMemory(async () => 'first');
  const row = await place(first, 'A', async () => ({ name: 'Original' }));
  row.name = 'Personal edit';
  await place(first, 'B', async () => ({ name: 'Second place' }));
  await database.nextWrite();

  const reloaded = createWorkerReadMemory(async () => 'first');
  assert.deepEqual(await place(reloaded, 'A', unexpectedRead), { name: 'Original' });
  const updated = createWorkerReadMemory(async () => 'second');
  assert.deepEqual(await place(updated, 'A', async () => ({ name: 'Updated' })), { name: 'Updated' });
  await database.nextWrite();
  assert.deepEqual(database.records().map(row => [row.identity, row.value.name]), [['second', 'Updated']]);
});

test('concurrent new answers crossing the entry limit all reach their callers', async t => {
  const database = installMemoryDatabase(t);
  const memory = createWorkerReadMemory(async () => 'first');
  const ids = Array.from({ length: 6001 }, (_, index) => String(index));
  const results = await Promise.all(ids.map(id => place(memory, id, async () => id)));
  assert.deepEqual(results, ids);
  await database.nextWrite();
  assert.equal(database.records().length, 6000);
  assert.deepEqual(database.records().map(row => row.value), ids.slice(1));
  const restored = createWorkerReadMemory(async () => 'first');
  assert.equal(await place(restored, '1', unexpectedRead), '1');
  assert.equal(await place(restored, '6000', unexpectedRead), '6000');
  await place(restored, '0', async () => 'new');
  await database.nextWrite();
  assert.equal(database.records().length, 6000);
  assert.ok(!database.records().some(row => row.value === '1'));
});

test('hiding the document or leaving the page flushes answers before the debounce', async t => {
  const db = installMemoryDatabase(t);
  const doc = new EventTarget(), page = new EventTarget();
  doc.hidden = true;
  t.mock.method(globalThis, 'setTimeout', () => 1234);
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: page });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  t.after(() => {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow); else delete globalThis.window;
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument); else delete globalThis.document;
  });
  const memory = createWorkerReadMemory(async () => 'first');
  for (const [target, event] of [[doc, 'visibilitychange'], [page, 'pagehide']]) {
    await place(memory, event, async () => event);
    const committed = db.nextWrite();
    target.dispatchEvent(new Event(event));
    await committed;
    assert.ok(db.records().some(row => row.value === event));
  }
});
