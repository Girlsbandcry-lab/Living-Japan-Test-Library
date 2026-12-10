import { packJsonBytes, packSha256, packBase64, checkPackBytes, createPackResourceFetcher } from './region-pack-resources.js';
import { withFileWriteLock } from './file-write-lock.js';
export { createPackResourceFetcher } from './region-pack-resources.js';

import { hasInstalledRegion, releaseUninstalledRegionCaches } from './metro-cache-migration.js';

// LJ-REGION-PACKS-20261101: verified shared blocks, independent installation records and unchanged personal saves.
const REGISTRY_NAME = 'living-japan-region-packs.json';
const REGISTRY_URL = '/user/files/' + REGISTRY_NAME;
const clone = value => structuredClone(value);
const emptyRegistry = () => ({ schemaVersion: 2, setupComplete: false, packages: {}, chunks: {} });
const abort = signal => { if (signal?.aborted) throw new DOMException('Aborted', 'AbortError'); };
const chunkName = hash => `living-japan-pack-${hash}.json.gz`;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const contentChanged = (before, after) => !before || before.schemaVersion !== 2 || (before.contentSha256 && after.contentSha256 ? before.contentSha256 !== after.contentSha256 : before.version !== after.version);
const publicPack = entry => entry.id !== 'common' && !entry.internal && !entry.hidden;
// LJ-R36-METRO-DATA: these are data releases, independent of the extension version.
const firstOfficialPack = { metro: ['SDQ', 20261130, 1], common: ['GG', 20261118, 1] };
function isLegacyPack(id, version) {
  const floor = firstOfficialPack[id];
  const parts = /^([A-Z]+)(\d{8})\.(\d+)$/.exec(version);
  return Boolean(floor && parts && parts[1] === floor[0] &&
    (Number(parts[2]) < floor[1] || (Number(parts[2]) === floor[1] && Number(parts[3]) < floor[2])));
}
const hasLegacyInstallation = source => Object.keys(firstOfficialPack).some(id => isLegacyPack(id, source.packages[id]?.installed?.version));
const packRecords = item => [item?.installed, item?.pending].filter(Boolean);
const releaseKey = record => record && JSON.stringify([record.version, record.manifestUrl, record.manifestSha256]);
const hasLegacyRecord = source => Object.keys(firstOfficialPack).some(id => packRecords(source.packages[id]).some(row => isLegacyPack(id, row.version)));
function validateManifest(value, id, version, stored = false) {
  const legacy = stored && value?.schemaVersion === 1;
  if ((!legacy && value?.schemaVersion !== 2) || value.id !== id || value.version !== version || !Array.isArray(value.chunks) || !Array.isArray(value.dependencies) || !object(value.files)) throw new Error('地区包清单无效：' + id);
  const chunks = new Map(value.chunks.map(chunk => [chunk.id, chunk]));
  if (chunks.size !== value.chunks.length || value.chunks.some(c => typeof c.id !== 'string' || !c.id || !Number.isSafeInteger(c.bytes) || c.bytes < 0 || !/^[a-f0-9]{64}$/.test(c.sha256) || typeof c.url !== 'string')) throw new Error('地区内容块清单无效：' + id);
  // Older manifests are reference lists for retirement; their file encodings are never mounted.
  if (!legacy) for (const file of Object.values(value.files)) {
    if (!object(file) || !chunks.has(file.chunkId) || (Object.hasOwn(file, 'member') && typeof file.member !== 'string')) throw new Error('地区文件清单无效：' + id);
  }
  if (value.optionalFor !== undefined && (typeof value.optionalFor !== 'string' || !value.dependencies.includes(value.optionalFor))) throw new Error('选装地区包依赖无效：' + id);
  return value;
}

export function createRegionPackManager({ sourceUrl, fetcher = globalThis.fetch, requestHeaders = () => ({}), onRegionsUninstalled = releaseUninstalledRegionCaches } = {}) {
  let registry = emptyRegistry(), loaded = false, catalog = null, operation = null, controller = null, busy = false, resourceReader = null;
  let registryHash = null, registryTag = null, registryToken, writeQueue = Promise.resolve();
  const unreadable = new Map();
  let legacyMetroCleanupError = '', loading, readingRegistry;
  // LJ-BODY-INTERNAL-UPDATE-20261102: lightweight update checks never download content or write personal saves.
  const listeners = new Set(), updateListeners = new Set(), verifiedLocalChunks = new Set();
  let checking = false, checkedAt = null, checkError = null, catalogCheck = null, lastUpdateSignature = '';
  let explicitCatalogCheck = false;
  function getUpdateSummary() {
    const entries = new Map((catalog?.packages || []).map(entry => [entry.id, entry]));
    const downloads = {}, items = [], pendingBlocks = new Map();
    let totalDownloadBytes = 0;
    const missingBytes = chunk => {
      const saved = registry.chunks[chunk.sha256];
      return saved?.bytes === chunk.bytes && !saved.problem && !unreadable.has(chunk.sha256) && (saved.verified !== false || verifiedLocalChunks.has(chunk.sha256)) ? 0 : chunk.bytes;
    };
    for (const entry of entries.values()) {
      if (!publicPack(entry)) continue;
      const seen = new Set(), blocks = new Map(), changes = new Set(), revisions = []; let knownSize = true;
      function visit(id) {
        if (seen.has(id)) return; seen.add(id);
        const current = entries.get(id), before = registry.packages[id]?.installed?.manifest;
        if (!current) { knownSize = false; return; }
        if (contentChanged(before, current)) {
          revisions.push([id, current.contentSha256 || current.version]);
          let named = false;
          for (const key of ['places', 'indexes']) {
            const oldPart = before?.components?.[key], nextPart = current.components?.[key];
            if (nextPart && (!oldPart || (oldPart.sha256 && nextPart.sha256 ? oldPart.sha256 !== nextPart.sha256 : oldPart.version !== nextPart.version))) { changes.add(key); named = true; }
          }
          if (!named) changes.add('package');
        }
        if (!Array.isArray(current.chunks)) knownSize = false;
        else for (const chunk of current.chunks) blocks.set(chunk.sha256, chunk);
        current.dependencies.forEach(visit);
      }
      visit(entry.id);
      downloads[entry.id] = knownSize ? [...blocks.values()].reduce((sum, chunk) => sum + missingBytes(chunk), 0) : null;
      const missingBase = entry.optionalFor && !registry.packages[entry.optionalFor]?.installed;
      if (registry.packages[entry.id]?.installed && !missingBase && changes.size) {
        items.push({ id: entry.id, name: entry.name || entry.id, version: entry.version, changes: [...changes], downloadBytes: downloads[entry.id], revisions });
        if (!knownSize) totalDownloadBytes = null;
        for (const [hash, chunk] of blocks) pendingBlocks.set(hash, chunk);
      }
    }
    if (totalDownloadBytes !== null) for (const chunk of pendingBlocks.values()) totalDownloadBytes += missingBytes(chunk);
    return clone({ checking, checkedAt, error: checkError, available: items.length > 0, items, downloads, totalDownloadBytes, notice: catalog?.notice || '', changelog: catalog?.changelog || [] });
  }
  const headers = () => ({ 'Content-Type': 'application/json', ...(typeof requestHeaders === 'function' ? requestHeaders() : requestHeaders) });
  // Readiness describes installed blocks that actually participate in the current Japanese workspace.
  function packageAvailability(source = registry) {
    const valid = new Map(), visiting = new Set();
    return function usable(id) {
      if (valid.has(id)) return valid.get(id);
      if (visiting.has(id)) return false;
      const manifest = source.packages[id]?.installed?.manifest;
      if (manifest?.schemaVersion !== 2) return false;
      if (id === 'metro' && hasLegacyInstallation(source)) return false;
      visiting.add(id);
      const okay = manifest.chunks.every(c => !unreadable.has(c.sha256) && source.chunks[c.sha256]?.bytes === c.bytes && source.chunks[c.sha256].verified !== false) && manifest.dependencies.every(usable);
      visiting.delete(id); valid.set(id, okay); return okay;
    };
  }
  function packageProblem(id, checked = new Set()) {
    if (checked.has(id)) return null;
    checked.add(id);
    const manifest = registry.packages[id]?.installed?.manifest;
    if (!manifest) return null;
    for (const { sha256 } of manifest.chunks) {
      const problem = unreadable.get(sha256) || registry.chunks[sha256]?.problem;
      if (problem) return problem;
      if (!registry.chunks[sha256]) return 'missing_blocks';
    }
    for (const parent of manifest.dependencies) {
      const problem = packageProblem(parent, checked);
      if (problem) return problem;
    }
    return null;
  }
  function activePackageIds(source = registry, usable = packageAvailability(source)) {
    const active = new Set();
    function include(id) { if (active.has(id)) return; source.packages[id].installed.manifest.dependencies.forEach(include); active.add(id); }
    for (const [id, item] of Object.entries(source.packages)) {
      const manifest = item.installed?.manifest;
      if (item.enabled && manifest && publicPack(manifest) && !manifest.optionalFor && usable(id)) include(id);
    }
    for (const [id, item] of Object.entries(source.packages)) {
      if (item.enabled && active.has(item.installed?.manifest.optionalFor) && usable(id)) include(id);
    }
    return active;
  }
  function readyForJapan(source = registry, active = activePackageIds(source)) {
    return active.has('common') && [...active].some(id => {
      const manifest = source.packages[id].installed.manifest;
      return publicPack(manifest) && !manifest.optionalFor && source.packages[id].enabled;
    });
  }
  const getState = () => {
    const usable = packageAvailability(), active = activePackageIds(registry, usable), ready = loaded && readyForJapan(registry, active);
    return clone({
    loaded, sourceUrl: sourceUrl || null, catalog, ready, setupComplete: ready,
    legacyMetroMigration: Boolean(registry.legacyMetroMigration || hasLegacyRecord(registry)), legacyMetroCleanupError,
    legacyMetroCacheMigration: Boolean(registry.legacyMetroCacheMigration || hasLegacyInstallation(registry)),
    legacyMetroDownloadRequired: Boolean(registry.legacyMetroDownloadRequired ||
      (!registry.legacyMetroMigration && hasLegacyRecord(registry) && !usable('metro'))),
    packages: Object.fromEntries(Object.entries(registry.packages).map(([id, item]) => [id, {
      enabled: item.enabled, active: active.has(id), optionalFor: item.installed?.manifest.optionalFor || item.pending?.manifest.optionalFor, usable: usable(id), problem: packageProblem(id),
      ...Object.fromEntries(['installed', 'pending'].filter(key => item[key]).map(key => [key, { version: item[key].version, schemaVersion: item[key].manifest.schemaVersion, manifestUrl: item[key].manifestUrl, bytes: item[key].manifest.chunks.reduce((sum, chunk) => sum + chunk.bytes, 0) }])),
    }])), operation, pendingActivation: registry.pendingActivation?.targets || [], updates: getUpdateSummary(),
    });
  };
  const emit = () => {
    const state = getState();
    for (const fn of listeners) { try { fn(state); } catch (error) { console.error('[Living Japan] 地区包状态订阅失败', error); } }
    const signature = JSON.stringify(state.updates);
    if (signature !== lastUpdateSignature) {
      lastUpdateSignature = signature;
      for (const fn of updateListeners) { try { fn(clone(state.updates)); } catch (error) { console.error('[Living Japan] 更新状态订阅失败', error); } }
    }
  };
  let lastTransferUpdate = -Infinity;
  const progress = (values, transferring = false) => {
    operation = { ...operation, ...values };
    const now = performance.now();
    if (transferring && now - lastTransferUpdate < 100) return;
    lastTransferUpdate = now;
    emit();
  };
  function requireLoaded() { if (!loaded) throw new Error('请先成功读取地区安装记录'); }
  const registryRequest = { cache: 'no-store', credentials: 'same-origin' };
  async function checkRegistryCurrent() {
    if (registryTag) {
      const head = await fetcher(REGISTRY_URL, { ...registryRequest, method: 'HEAD' });
      if (head.ok && head.headers.get('etag') === registryTag) return;
    }
    const response = await fetcher(REGISTRY_URL, registryRequest);
    if (response.status === 404 && registryHash === null) return;
    if (response.ok) {
      if (await packSha256(new Uint8Array(await response.arrayBuffer())) === registryHash) return;
    } else if (response.status !== 404) throw new Error(`地区安装记录读取失败（${response.status}）`);
    throw new Error('另一页面已更新地区包。此次操作未执行，请刷新页面后重试。');
  }
  async function changeRegistry(action, token) {
    // LJ-019: only the active workspace transaction can reenter its own write.
    if (token !== undefined) {
      if (token !== registryToken) throw new Error('地区包操作已结束，请重试');
      return action(token);
    }
    const next = writeQueue.then(() => withFileWriteLock(REGISTRY_NAME, async () => {
      requireLoaded();
      await checkRegistryCurrent();
      registryToken = Symbol();
      const hadRegion = hasInstalledRegion(registry);
      try {
        const result = await action(registryToken);
        if (hadRegion && !hasInstalledRegion(registry)) await onRegionsUninstalled();
        return result;
      }
      finally { registryToken = undefined; }
    }));
    writeQueue = next.catch(() => {});
    return next;
  }
  function reportChunkError(hash, problem) {
    if (!registry.chunks[hash] || unreadable.has(hash) || registry.chunks[hash].problem === problem) return;
    unreadable.set(hash, problem);
    verifiedLocalChunks.delete(hash);
    resourceReader?.clear(); resourceReader = null;
    emit();
    void changeRegistry(async () => {
      if (!unreadable.has(hash) || !registry.chunks[hash]) return;
      const next = copyRegistry();
      next.chunks[hash] = { ...next.chunks[hash], verified: false, problem };
      await persist(next);
    }).catch(error => console.warn('[Living Japan] 地区分块状态未能保存', error));
  }
  async function upload(name, bytes) {
    const response = await fetcher('/api/files/upload', { method: 'POST', credentials: 'same-origin', headers: headers(), body: JSON.stringify({ name, data: packBase64(bytes) }) });
    if (!response.ok) throw new Error(`地区文件保存失败（${response.status}）`);
    const result = await response.json(), expected = '/user/files/' + name;
    if (typeof result.path !== 'string' || '/' + result.path.replace(/^\//, '') !== expected) throw new Error('服务器未确认地区文件保存地址');
    return expected;
  }
  async function readBytes(url, cache = 'no-store') {
    const response = await fetcher(url, { cache, credentials: 'same-origin' });
    if (!response.ok) throw new Error(`地区文件读回失败（${response.status}）`);
    return new Uint8Array(await response.arrayBuffer());
  }
  async function persist(next) {
    next.schemaVersion = 2;
    const bytes = packJsonBytes(next);
    if (controller) progress({ phase: 'saving' });
    if (mountingChange) registryWriteAttempted = true;
    await upload(REGISTRY_NAME, bytes);
    if (controller) progress({ phase: 'verifying' });
    const response = await fetcher(REGISTRY_URL, registryRequest);
    if (!response.ok) throw new Error(`地区文件读回失败（${response.status}）`);
    const sha256 = await packSha256(bytes);
    await checkPackBytes(new Uint8Array(await response.arrayBuffer()), { bytes: bytes.byteLength, sha256 });
    registryHash = sha256; registryTag = response.headers.get('etag');
    registry = next; resourceReader?.clear(); resourceReader = null; emit();
  }
  function readRegistry() {
    return readingRegistry ||= readRegistryFile().finally(() => { readingRegistry = null; });
  }
  async function readRegistryFile() {
    const response = await fetcher(REGISTRY_URL, registryRequest);
    if (response.status === 404) { registry = emptyRegistry(); registryHash = null; registryTag = null; }
    else {
      if (!response.ok) throw new Error(`地区安装记录读取失败（${response.status}）`);
      try {
        const bytes = new Uint8Array(await response.arrayBuffer());
        const value = JSON.parse(new TextDecoder().decode(bytes));
        if (![1, 2].includes(value.schemaVersion) || !object(value.packages) || !object(value.chunks)) throw new Error('格式无效');
        for (const [hash, chunk] of Object.entries(value.chunks)) if (!/^[a-f0-9]{64}$/.test(hash) || chunk.sha256 !== hash || chunk.url !== '/user/files/' + chunkName(hash) || !Number.isSafeInteger(chunk.bytes) || chunk.bytes < 0) throw new Error('内容块保存记录无效');
        for (const [id, item] of Object.entries(value.packages)) for (const record of [item.installed, item.pending].filter(Boolean)) validateManifest(record.manifest, id, record.version, true);
        value.setupComplete = Boolean(value.setupComplete || value.packages.metro?.installed);
        registry = value;
        registryHash = await packSha256(bytes); registryTag = response.headers.get('etag');
      } catch (error) { loaded = false; throw new Error('地区安装记录损坏或格式不支持：' + error.message); }
    }
  }
  async function migrateLegacyMetro() {
    if (!registry.legacyMetroMigration && hasLegacyRecord(registry)) {
      const next = copyRegistry(), retained = new Set(), retired = new Set();
      function keepDependencies(id) {
        if (retained.has(id)) return;
        retained.add(id);
        for (const row of packRecords(next.packages[id])) row.manifest.dependencies.forEach(keepDependencies);
      }
      for (const id of Object.keys(next.packages)) if (!Object.hasOwn(firstOfficialPack, id)) keepDependencies(id);
      for (const id of Object.keys(firstOfficialPack)) {
        const item = next.packages[id];
        if (!item) continue;
        for (const slot of ['installed', 'pending']) if (isLegacyPack(id, item[slot]?.version) && (slot === 'pending' || !retained.has(id))) {
          for (const chunk of item[slot].manifest.chunks) retired.add(chunk.sha256);
          delete item[slot];
        }
        if (!item.installed && !item.pending) delete next.packages[id];
      }
      next.legacyMetroMigration = true;
      if (hasLegacyInstallation(registry)) next.legacyMetroCacheMigration = true;
      if (!packageAvailability(next)('metro')) next.legacyMetroDownloadRequired = true;
      next.setupComplete = Boolean(next.packages.metro?.installed);
      if (retired.size) next.legacyMetroCleanup = [...retired];
      await persist(next);
    }
    if (registry.legacyMetroCleanup?.length) await collectUnused(new Set(registry.legacyMetroCleanup));
  }
  async function load() {
    if (busy) throw new Error('地区包操作进行中');
    if (!loading) loading = (async () => {
      loaded = false;
      await readRegistry();
      legacyMetroCleanupError = '';
      if ((!registry.legacyMetroMigration && hasLegacyRecord(registry)) || registry.legacyMetroCleanup?.length || registry.cleanup?.length) {
        try {
          await withFileWriteLock(REGISTRY_NAME, async () => {
            await readRegistry();
            await migrateLegacyMetro();
            if (registry.cleanup?.length) await collectUnused();
          });
        } catch (error) { legacyMetroCleanupError = error.message; }
      }
      loaded = true; resourceReader?.clear(); resourceReader = null; emit(); return getState();
    })().finally(() => { loading = null; });
    return loading;
  }
  function refreshCatalog({ silent = false } = {}) {
    if (!silent) explicitCatalogCheck = true;
    if (catalogCheck) return catalogCheck;
    checking = true; if (!silent) checkError = null; emit();
    catalogCheck = Promise.resolve().then(async () => {
      try {
        if (!sourceUrl) throw new Error('地区下载源尚未配置');
        // A non-Japan workspace may not have opened the pack manager yet. Reading its registry is enough to compare versions.
        if (!loaded) await (loading || readRegistry());
        const response = await fetcher(sourceUrl, { cache: 'no-store' });
        if (!response.ok) throw new Error(`地区下载目录读取失败（${response.status}）`);
        const value = await response.json();
        if (value.schemaVersion !== 2 || !Array.isArray(value.packages) || value.packages.some(p => !p.id || !p.version || !p.manifestUrl || !Array.isArray(p.dependencies) || (p.chunks !== undefined && (!Array.isArray(p.chunks) || p.chunks.some(c => !/^[a-f0-9]{64}$/.test(c.sha256) || !Number.isSafeInteger(c.bytes) || c.bytes < 0))))) throw new Error('地区下载目录格式无效');
        catalog = value;
        if (explicitCatalogCheck) for (const [hash, chunk] of Object.entries(registry.chunks)) if (chunk.verified === false && !chunk.problem && !verifiedLocalChunks.has(hash)) {
          try { await checkPackBytes(await readBytes(chunk.url), chunk); verifiedLocalChunks.add(hash); } catch { /* An unfinished block still needs downloading. */ }
        }
        checkError = null; checkedAt = new Date().toISOString(); return clone(catalog);
      } catch (error) { if (explicitCatalogCheck) checkError = error.message; throw error; }
      finally { checking = false; explicitCatalogCheck = false; catalogCheck = null; emit(); }
    });
    return catalogCheck;
  }
  // LJ-LARGE-REGION-INSTALL-20261118
  function getActiveSnapshot(source = registry, runtimeOnly = false) {
    const active = activePackageIds(source);
    const manifests = [], files = {}, chunks = {};
    for (const id of active) {
      const manifest = source.packages[id].installed.manifest;
      if (runtimeOnly) {
        manifests.push({ id, version: manifest.version, contentSha256: manifest.contentSha256, optionalFor: manifest.optionalFor,
          regionCodes: manifest.regionCodes, nationalManifestFragment: manifest.nationalManifestFragment });
      } else manifests.push(clone(manifest));
      const byId = new Map(manifest.chunks.map(c => [c.id, c]));
      for (const chunk of manifest.chunks) chunks[chunk.sha256] = clone(source.chunks[chunk.sha256]);
      for (const [path, file] of Object.entries(manifest.files)) {
        const chunk = byId.get(file.chunkId), stored = source.chunks[chunk.sha256];
        if (files[path] && (files[path].chunkId !== chunk.sha256 || files[path].member !== file.member)) throw new Error('已启用地区包包含不同的同路径资源：' + path);
        files[path] = { ...file, chunkId: chunk.sha256, url: stored.url };
      }
    }
    return { schemaVersion: 2, manifests, files, chunks, activePackIds: [...active] };
  }
  function restoresEnabledComponent(packId) {
    return !registry.packages[packId]?.installed && Object.values(registry.packages).some(item => item.enabled && item.installed?.manifest.optionalFor === packId);
  }
  function installChangesActive(packId) {
    if (!readyForJapan() || registry.packages[packId]?.enabled || restoresEnabledComponent(packId)) return true;
    const entries = new Map((catalog?.packages || []).map(entry => [entry.id, entry])), active = activePackageIds(), seen = new Set();
    function changes(id) {
      if (seen.has(id)) return false; seen.add(id);
      const entry = entries.get(id), before = registry.packages[id]?.installed?.manifest;
      if (!entry?.contentSha256 || !Array.isArray(entry.dependencies)) return true;
      if (active.has(id) && (!before?.contentSha256 || contentChanged(before, entry))) return true;
      return entry.dependencies.some(changes);
    }
    return changes(packId);
  }
  function copyRegistry() {
    return { ...registry, packages: Object.fromEntries(Object.entries(registry.packages).map(([id, item]) => [id, { ...item }])), chunks: { ...registry.chunks } };
  }
  let mountingChange = false, registryWriteAttempted = false, cleanupRequested = false;
  async function applyWithWorkspace(change) {
    const previous = copyRegistry();
    mountingChange = true; registryWriteAttempted = false; cleanupRequested = false;
    try {
      await change();
    } catch (error) {
      if (registryWriteAttempted) {
        try { await persist(previous); }
        catch (rollbackError) {
          throw new Error(error.message + '；恢复地区安装记录时：' + rollbackError.message,
            {cause:new AggregateError([error, rollbackError])});
        }
      }
      throw error;
    } finally { mountingChange = false; }
    if (cleanupRequested) {
      try { await collectUnused(); }
      catch (error) { if (operation) progress({cleanupError:error.message}); }
    }
  }
  function references(item) {
    return [...(item?.retainedPending || []), ...packRecords(item).flatMap(row => row.manifest.chunks.map(chunk => chunk.sha256))];
  }
  function queueCleanup(next, retiring) {
    const retained = new Set(Object.values(next.packages).flatMap(references));
    const retired = [...new Set([...(next.cleanup || []), ...retiring])].filter(hash => !retained.has(hash) && next.chunks[hash]);
    if (retired.length) next.cleanup = retired;
    else delete next.cleanup;
  }
  async function collectUnused(only) {
    if (mountingChange) { cleanupRequested = true; return; }
    const used = new Set(Object.values(registry.packages).flatMap(references));
    const selected = only || new Set(registry.cleanup || []);
    const next = copyRegistry(); let changed = false;
    try {
      for (const hash of selected) {
        const chunk = next.chunks[hash];
        if (!chunk || used.has(hash)) continue;
        const response = await fetcher('/api/files/delete', { method: 'POST', credentials: 'same-origin', headers: headers(), body: JSON.stringify({ path: chunk.url.slice(1) }) });
        if (!response.ok && response.status !== 404) throw new Error(`地区文件移除失败（${response.status}）`);
        delete next.chunks[hash]; changed = true;
      }
    } catch (error) {
      if (changed) {
        next[only ? 'legacyMetroCleanup' : 'cleanup'] = [...selected].filter(hash => next.chunks[hash] && !used.has(hash));
        await persist(next);
      }
      throw error;
    }
    if (only) delete next.legacyMetroCleanup;
    else delete next.cleanup;
    if (changed || only || registry.cleanup?.length) await persist(next);
  }
  async function download(chunk, manifestUrl, signal, repair) {
    abort(signal);
    const url = new URL(chunk.url, manifestUrl);
    const response = await fetcher(url.href, { signal, cache: repair ? 'reload' : url.pathname.includes(chunk.sha256) ? 'force-cache' : 'no-store' });
    if (!response.ok) throw new Error(`地区内容块下载失败（${response.status}）`);
    const reader = response.body?.getReader(), pieces = []; let size = 0;
    const received = count => progress({phase:'downloading',
      receivedBytes:operation.receivedBytes + count, downloadedBytes:operation.downloadedBytes + count}, true);
    if (reader) {
      try {
        for (;;) {
          abort(signal);
          const part = await reader.read();
          if (part.done) break;
          pieces.push(part.value); size += part.value.byteLength; received(part.value.byteLength);
        }
      } finally { reader.releaseLock(); }
    } else {
      const part = new Uint8Array(await response.arrayBuffer());
      pieces.push(part); size = part.byteLength; received(size);
    }
    const bytes = new Uint8Array(size); let at = 0; for (const piece of pieces) { bytes.set(piece, at); at += piece.byteLength; }
    abort(signal);
    if (bytes.byteLength !== chunk.bytes) throw new Error('地区资源字节校验失败');
    return bytes;
  }
  async function stageInstall(packId, getCatalog) {
    controller = new AbortController();
    const signal = controller.signal;
    let owner = null, blockHash = null;
    operation = { packId, phase: 'preparing', receivedBytes: 0, downloadedBytes: 0, reusedBytes: 0, downloadTotalBytes: 0, totalBytes: 0, completedBlocks: 0, totalBlocks: 0, error: null }; emit();
    try {
      const listing = await getCatalog();
      const prepared = new Map(), visiting = new Set();
      async function prepare(id) {
        abort(signal); if (prepared.has(id)) return;
        owner = id;
        if (visiting.has(id)) throw new Error('地区包依赖形成循环：' + id);
        const entry = listing.packages.find(p => p.id === id); if (!entry) throw new Error('地区下载目录中没有：' + id);
        visiting.add(id);
        const manifestUrl = new URL(entry.manifestUrl, sourceUrl).href;
        let record = entry.manifestSha256 && packRecords(registry.packages[id]).find(row => row.manifest.schemaVersion === 2 &&
          row.manifestUrl === manifestUrl && row.version === entry.version && row.manifestSha256 === entry.manifestSha256);
        if (!record) {
          const immutable = entry.manifestSha256 && new URL(manifestUrl).pathname.includes(entry.manifestSha256);
          const response = await fetcher(manifestUrl, { cache: immutable ? 'force-cache' : 'no-store', signal });
          if (!response.ok) throw new Error(`地区包清单读取失败（${response.status}）`);
          const raw = new Uint8Array(await response.arrayBuffer());
          if (entry.manifestSha256 && await packSha256(raw) !== entry.manifestSha256) throw new Error('地区包清单摘要校验失败：' + id);
          const manifest = validateManifest(JSON.parse(new TextDecoder().decode(raw)), id, entry.version);
          if (isLegacyPack(id, manifest.version)) throw new Error('下载源仍为旧测试资料，请更新地区目录后重试');
          record = { version: manifest.version, manifestUrl, manifestSha256: entry.manifestSha256, manifest };
        }
        for (const dependency of record.manifest.dependencies) await prepare(dependency);
        visiting.delete(id); prepared.set(id, record);
      }
      await prepare(packId);
      owner = null;
      const blocks = new Map();
      for (const record of prepared.values()) {
        for (const chunk of record.manifest.chunks) if (!blocks.has(chunk.sha256)) blocks.set(chunk.sha256, { chunk, record });
      }
      const reusable = chunk => {
        const stored = registry.chunks[chunk.sha256];
        return stored?.bytes === chunk.bytes && !unreadable.has(chunk.sha256) && !stored.problem &&
          (stored.verified !== false || verifiedLocalChunks.has(chunk.sha256));
      };
      const needsDownload = new Set([...blocks.values()].filter(({chunk}) => !reusable(chunk)).map(({chunk}) => chunk.sha256));
      progress({ totalBytes: [...blocks.values()].reduce((n, b) => n + b.chunk.bytes, 0), downloadTotalBytes: [...blocks.values()].reduce((n, b) => n + (needsDownload.has(b.chunk.sha256) ? b.chunk.bytes : 0), 0), totalBlocks: blocks.size });
      const previousChunks = new Set(Object.keys(registry.chunks));
      const next = copyRegistry(), staged = new Map();
      for (const [id, record] of prepared) {
        const previous = next.packages[id];
        if (previous?.installed === record && (id !== packId || !previous.pending)) continue;
        staged.set(id, record);
        const covered = new Set(record.manifest.chunks.map(chunk => chunk.sha256));
        const retainedPending = new Set(previous?.retainedPending || []);
        for (const chunk of previous?.pending?.manifest.chunks || []) retainedPending.add(chunk.sha256);
        for (const hash of covered) retainedPending.delete(hash);
        next.packages[id] = { ...previous, enabled: previous?.enabled ?? false, pending: record };
        if (retainedPending.size) next.packages[id].retainedPending = [...retainedPending];
        else delete next.packages[id].retainedPending;
      }
      for (const { chunk } of blocks.values()) next.chunks[chunk.sha256] ||= { url: '/user/files/' + chunkName(chunk.sha256), bytes: chunk.bytes, sha256: chunk.sha256, verified: false };
      if (staged.size || [...blocks.keys()].some(hash => !previousChunks.has(hash))) await persist(next);
      // LJ-3.5.3: six verified transfers share three host write slots.
      const writers = new Set();
      let failure;
      async function transfer({chunk, record}) {
        const hash = chunk.sha256, stored = registry.chunks[hash];
        let reuse = reusable(chunk);
        if (!reuse && previousChunks.has(hash)) {
          try {
            await checkPackBytes(await readBytes(stored.url, 'reload'), chunk);
            reuse = (unreadable.get(hash) || stored.problem) !== 'corrupted';
          } catch { /* A missing or damaged partial download is fetched again. */ }
        }
        abort(signal);
        if (reuse) {
          progress({receivedBytes:operation.receivedBytes + chunk.bytes, reusedBytes:operation.reusedBytes + chunk.bytes,
            downloadTotalBytes:operation.downloadTotalBytes - (needsDownload.has(hash) ? chunk.bytes : 0)}, true);
        } else {
          if (!needsDownload.has(hash)) progress({downloadTotalBytes:operation.downloadTotalBytes + chunk.bytes}, true);
          const bytes = await download(chunk, record.manifestUrl, signal, previousChunks.has(hash));
          await checkPackBytes(bytes, chunk);
          while (writers.size >= 3) await Promise.race([...writers].map(write => write.catch(() => {})));
          abort(signal);
          const writing = upload(chunkName(hash), bytes);
          writers.add(writing);
          try { await writing; } finally { writers.delete(writing); }
        }
        registry.chunks[hash] = {url:stored.url, bytes:chunk.bytes, sha256:hash, verified:true};
        unreadable.delete(hash);
        verifiedLocalChunks.add(hash);
        progress({completedBlocks:operation.completedBlocks + 1}, operation.completedBlocks + 1 < blocks.size);
      }
      async function worker(queue) {
        for (const item of queue) {
          try { abort(signal); await transfer(item); }
          catch (error) {
            if (!failure) {
              failure = error; owner = item.record.manifest.id; blockHash = item.chunk.sha256;
              controller.abort();
            }
            break;
          }
        }
      }
      for (const record of prepared.values()) {
        const items = [...blocks.values()].filter(item => item.record === record);
        const queue = items.values();
        await Promise.all(Array.from({length:Math.min(6, items.length)}, () => worker(queue)));
        if (failure) throw failure;
      }
      owner = null; blockHash = null;
      abort(signal);
      return { prepared, staged, operation };
    } catch (error) {
      const paused = error.name === 'AbortError';
      progress({ phase: paused ? 'paused' : 'error', error: error.message, failedPackId: paused ? null : owner, failedChunkId: paused ? null : blockHash });
      throw error;
    } finally { controller = null; }
  }

  function activeContentKey(source = registry) {
    return JSON.stringify([...activePackageIds(source)].sort().map(id => {
      const {manifest} = source.packages[id].installed;
      return [id, manifest.contentSha256 || manifest.version];
    }));
  }

  // LJ-R51-PACK-BATCH: verify each queued download before applying their shared workspace once.
  async function applyActivation(apply, token) {
    const batch = registry.pendingActivation;
    if (!batch?.targets.length) return true;
    const next = copyRegistry(), retired = new Set();
    for (const [id, key] of batch.records) {
      const current = next.packages[id];
      if (!current?.pending || releaseKey(current.pending) !== key) continue;
      for (const hash of references(current)) retired.add(hash);
      current.installed = current.pending;
      delete current.pending;
      delete current.retainedPending;
    }
    for (const id of batch.enable) {
      if (next.packages[id]?.installed) next.packages[id].enabled = true;
    }
    next.setupComplete = readyForJapan(next);
    queueCleanup(next, retired);
    if (next.legacyMetroDownloadRequired && packageAvailability(next)('metro')) delete next.legacyMetroDownloadRequired;
    delete next.pendingActivation;
    getActiveSnapshot(next, true);
    let committed = false;
    const commit = async () => {
      await persist(next);
      committed = true;
      try { await collectUnused(); }
      catch (error) { if (operation) progress({cleanupError:error.message}); }
    };
    if (batch.repairedActive || activeContentKey() !== activeContentKey(next)) await apply(commit, token);
    else await commit();
    return committed;
  }

  async function installBatch(ids, apply, token) {
    if (busy) throw new Error('已有地区包操作进行中');
    busy = true;
    try {
      let listing = catalog;
      const getCatalog = async () => listing ||= await refreshCatalog();
      const prior = registry.pendingActivation, before = activeContentKey();
      const targets = new Set(prior?.targets), records = new Map(prior?.records), enable = new Set(prior?.enable);
      const successful = new Map(), failed = [];
      const requestedParents = new Set(), explicitlyClosedUpdates = new Set();
      for (const id of ids) {
        const existing = registry.packages[id];
        if (existing?.installed && !existing.enabled) explicitlyClosedUpdates.add(id);
        try {
          const result = await stageInstall(id, getCatalog);
          successful.set(id, result.operation);
          targets.add(id);
          for (const [key, record] of result.staged) records.set(key, releaseKey(record));
          for (const [key, record] of result.prepared)
            if (!registry.packages[key]?.installed && publicPack(record.manifest)) enable.add(key);
          const parent = result.prepared.get(id).manifest.optionalFor;
          if (!existing?.installed && parent) requestedParents.add(parent);
          progress({phase:'awaitingApply'});
        } catch (error) { failed.push({id, error}); }
      }
      if (!successful.size) return {completed:[], failed, applied:false};
      for (const parent of requestedParents) {
        const current = registry.packages[parent];
        if (current?.installed && !current.enabled) enable.add(parent);
      }
      for (const id of explicitlyClosedUpdates) enable.delete(id);
      const staged = copyRegistry();
      staged.pendingActivation = {
        targets:[...targets], records:[...records], enable:[...enable],
        repairedActive:Boolean(prior?.repairedActive || before !== activeContentKey())
      };
      await persist(staged);
      const applied = await applyActivation(apply, token);
      const cleanupError = operation?.cleanupError;
      for (const result of successful.values()) {
        operation = result;
        progress({phase:applied ? 'ready' : 'awaitingApply', cleanupError:cleanupError || null});
      }
      return {completed:[...successful.keys()], failed, applied};
    } finally { busy = false; }
  }

  function cancel(packId) { if (operation?.packId === packId && controller && !operation.applying) controller.abort(); }

  async function setEnabledBatch(changes, apply, token) {
    if (busy) throw new Error('地区包操作进行中');
    busy = true;
    try {
      const next = copyRegistry(), usable = packageAvailability(next);
      let changed = false;
      for (const [id, enabled] of Object.entries(changes)) {
        const item = next.packages[id];
        if (!item?.installed || (enabled && !usable(id))) throw new Error('该地区包尚未完整安装，请重新下载');
        if (item.enabled === enabled) continue;
        item.enabled = enabled;
        changed = true;
      }
      if (!changed) return true;
      next.setupComplete = readyForJapan(next);
      getActiveSnapshot(next, true);
      let committed = false;
      const commit = async () => {
        await persist(next);
        committed = true;
      };
      if (activeContentKey() !== activeContentKey(next)) await apply(commit, token);
      else await commit();
      return committed;
    } finally { busy = false; }
  }

  async function remove(packId) {
    requireLoaded(); if (busy) throw new Error('地区包操作进行中');
    busy = true;
    try {
      const next = copyRegistry(), retiring = references(next.packages[packId]);
      delete next.packages[packId];
      if (next.pendingActivation) {
        const {targets, records, enable, repairedActive} = next.pendingActivation;
        next.pendingActivation = {
          targets:targets.filter(id => id !== packId),
          records:records.filter(([id]) => id !== packId),
          enable:enable.filter(id => id !== packId),
          repairedActive
        };
        if (!next.pendingActivation.targets.length) delete next.pendingActivation;
      }
      next.setupComplete = readyForJapan(next); queueCleanup(next, retiring); await persist(next);
      let cleanupError = null;
      try { await collectUnused(); } catch (error) { cleanupError = error.message; }
      operation = { packId, phase: 'ready', receivedBytes: 0, downloadedBytes: 0, reusedBytes: 0, totalBytes: 0, completedBlocks: 0, totalBlocks: 0, error: null, cleanupError };
      emit(); return getState();
    }
    finally { busy = false; }
  }
  async function readResource(path) {
    requireLoaded(); const baseUrl = new URL('../', import.meta.url).href;
    resourceReader ||= createPackResourceFetcher({ snapshot: getActiveSnapshot(registry, true), baseUrl, fetcher, onChunkError:reportChunkError });
    return resourceReader(new URL(path, baseUrl));
  }
  return { applyWithWorkspace: (change, token) => changeRegistry(current => applyWithWorkspace(() => change(current)), token), load, refreshCatalog, getState, getUpdateSummary, installChangesActive, subscribeUpdates(fn) { updateListeners.add(fn); return () => updateListeners.delete(fn); }, subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    install: (id, apply = commit => commit()) => changeRegistry(async token => {
      const result = await installBatch([id], apply, token);
      if (result.failed.length) throw result.failed[0].error;
      return result.applied ? getActiveSnapshot() : undefined;
    }),
    installBatch: (ids, apply = commit => commit()) => changeRegistry(token => installBatch(ids, apply, token)),
    applyPendingBatch: (apply = commit => commit()) => changeRegistry(async token => {
      const applied = await applyActivation(apply, token);
      if (applied && operation?.phase === 'awaitingApply') progress({phase:'ready'});
      return applied;
    }),
    cancel, reportChunkError,
    setEnabledBatch: (changes, apply = commit => commit()) => changeRegistry(token => setEnabledBatch(changes, apply, token)),
    setEnabled: (id, enabled, token) => changeRegistry(async current => {
      await setEnabledBatch({[id]:Boolean(enabled)}, commit => commit(), current);
      return getActiveSnapshot();
    }, token),
    removalChangesActive: id => activePackageIds().has(id),
    remove: (id, token) => changeRegistry(() => remove(id), token), getActiveSnapshot, getRuntimeSnapshot: () => getActiveSnapshot(registry, true), readResource };
}
