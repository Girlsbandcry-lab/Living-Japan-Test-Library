import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createRegionPackManager } from '../src/region-pack-manager.js';
import { runLayoutCheck, systemBrowser } from './helpers/browser-layouts.mjs';

const old = { metro: 'SDQ20261102.1', common: 'GG20261102.1' };
const current = { metro: 'SDQ20261130.1', common: 'GG20261118.1' };
const legacyVersions = new Set([...Object.values(old), 'GG20261118.0']);
const registryPath = '/user/files/living-japan-region-packs.json';
const catalogUrl = 'https://example.invalid/catalog.json';
const sha = value => createHash('sha256').update(value).digest('hex');
const chunkPath = hash => '/user/files/living-japan-pack-' + hash + '.json.gz';

function record(id, version, labels = [], dependencies = id === 'metro' ? ['common'] : []) {
  const chunks = labels.map(label => ({ id: label, url: label, sha256: sha(label), bytes: label.length }));
  return { version, manifestUrl: new URL(id, catalogUrl).href, manifest: { schemaVersion: legacyVersions.has(version) ? 1 : 2, id, version, dependencies, chunks, files: {} } };
}
function state(packages, extraBlocks = []) {
  const chunks = {};
  for (const item of [...Object.values(packages), { installed: record('orphan', '1', extraBlocks) }]) {
    for (const row of [item.installed, item.pending].filter(Boolean)) for (const chunk of row.manifest.chunks) {
      chunks[chunk.sha256] = { url: chunkPath(chunk.sha256), bytes: chunk.bytes, sha256: chunk.sha256, verified: true };
    }
  }
  return { schemaVersion: 1, setupComplete: Boolean(packages.metro?.installed), packages, chunks };
}
function official(versions) {
  return {
    common: { enabled: false, installed: record('common', versions.common, ['old-common', 'shared']) },
    metro: { enabled: true, installed: record('metro', versions.metro, ['old-metro', 'shared']) },
  };
}
function server(registry) {
  const files = new Map([[registryPath, Buffer.from(JSON.stringify(registry))]]);
  for (const row of Object.values(registry.chunks)) files.set(row.url, Buffer.alloc(row.bytes));
  const userFile = '/user/files/living-japan-save.json';
  files.set(userFile, Buffer.from('个人地点与收藏'));
  const posts = [], remote = new Map();
  const host = {
    files, posts, remote,
    saved: () => JSON.parse(files.get(registryPath)),
    manager: () => createRegionPackManager({ sourceUrl: catalogUrl, fetcher: async (url, options = {}) => {
      url = String(url);
      if (options.method !== 'POST') {
        if (remote.has(url)) return Response.json(remote.get(url));
        return files.has(url) ? new Response(files.get(url)) : new Response(null, { status: 404 });
      }
      const { name, data, path } = JSON.parse(options.body);
      posts.push({ url, name, path });
      if (host.fail?.(url, path)) return new Response(null, { status: 503 });
      if (url === '/api/files/delete') return new Response(null, { status: files.delete('/' + path) ? 200 : 404 });
      assert.equal(url, '/api/files/upload');
      assert.equal(name, 'living-japan-region-packs.json');
      files.set(registryPath, Buffer.from(data, 'base64'));
      return Response.json({ path: registryPath });
    } }),
  };
  return host;
}

test('正式版、同日更高小版、空安装和正在下载的正式版都不触发迁移', async () => {
  for (const packages of [official(current), official({ metro: 'SDQ20261130.10', common: 'GG20261201.0' }),
    {}, { metro: { enabled: false, pending: record('metro', current.metro) } }]) {
    const host = server(state(packages)), manager = host.manager();
    const result = await manager.load();
    assert.equal(result.legacyMetroMigration, false);
    assert.equal(result.legacyMetroCacheMigration, false);
    assert.equal(result.ready, Boolean(packages.metro?.installed));
    assert.deepEqual(host.posts, []);
  }
});

test('只淘汰中断下载的旧测试包；不影响同包合格的已安装版本与保存文件', async () => {
  for (const packages of [{}, official(current)]) {
    const installed = packages.metro?.installed;
    packages.metro = { ...packages.metro, pending: record('metro', old.metro, ['partial']) };
    const host = server(state(packages)), manager = host.manager();
    const result = await manager.load();
    assert.equal(result.ready, Boolean(installed));
    assert.equal(result.legacyMetroMigration, true);
    assert.equal(result.legacyMetroCacheMigration, false);
    assert.deepEqual(host.saved().packages.metro?.installed, installed);
    assert.equal(host.saved().packages.metro?.pending, undefined);
    assert.equal(host.files.has(chunkPath(sha('partial'))), false);
    const writes = host.posts.length;
    await manager.load();
    assert.equal(host.posts.length, writes);
  }
});

test('旧包迁移仅清已淘汰的登记与块，保留其他地区、暂停的下载和共享文件', async () => {
  const packages = official(old);
  packages.metro.pending = record('metro', current.metro, ['resume']);
  packages.west = { enabled: false, installed: record('west', 'W1', ['shared'], ['common']) };
  const host = server(state(packages, ['unrelated'])), manager = host.manager();
  const [result] = await Promise.all([manager.load(), manager.load()]);
  assert.equal(result.ready, false);
  assert.equal(result.legacyMetroMigration, true);
  assert.equal(result.legacyMetroCacheMigration, true);
  assert.equal(result.legacyMetroCleanupError, '');
  assert.equal(result.packages.metro.installed, undefined);
  assert.equal(result.packages.metro.pending.version, current.metro);
  assert.deepEqual(host.saved().packages.west, packages.west);
  assert.deepEqual(host.saved().packages.common, packages.common);
  assert.equal(host.files.has(chunkPath(sha('old-metro'))), false);
  for (const label of ['old-common', 'shared', 'resume', 'unrelated']) assert.ok(host.files.has(chunkPath(sha(label))));
  assert.equal(host.files.get('/user/files/living-japan-save.json').toString(), '个人地点与收藏');
  const writes = host.posts.length;
  await host.manager().load();
  assert.equal(host.posts.length, writes);
});

test('曾装过而暂未启用的旧首都圈，仍需清理它曾生成的浏览器索引', async () => {
  const packages = official(old);
  packages.metro.enabled = false;
  const host = server(state(packages));
  const result = await host.manager().load();
  assert.equal(result.legacyMetroCacheMigration, true);
  assert.equal((await host.manager().load()).legacyMetroCacheMigration, true);
});

test('兼容首都圈配旧公共依赖时保留首都圈；给其他包保留的旧依赖不能使首都圈提前就绪', async () => {
  for (const keepCommon of [false, true]) {
    const packages = official({ metro: current.metro, common: 'GG20261118.0' });
    if (keepCommon) packages.west = { enabled: false, pending: record('west', 'W1', [], ['common']) };
    const host = server(state(packages)), manager = host.manager();
    const migrated = await manager.load();
    assert.equal(migrated.ready, false);
    assert.equal(migrated.legacyMetroDownloadRequired, true);
    assert.deepEqual(host.saved().packages.metro, packages.metro);
    assert.equal(Boolean(host.saved().packages.common?.installed), keepCommon);
    assert.ok(!manager.getRuntimeSnapshot().activePackIds.includes('metro'));
    const remote = [record('common', current.common), record('metro', current.metro)];
    host.remote.set(catalogUrl, { schemaVersion: 2, packages: remote.map(r => ({ ...r.manifest, manifestUrl: r.manifestUrl })) });
    remote.forEach(r => host.remote.set(r.manifestUrl, r.manifest));
    await manager.install('metro');
    assert.equal(manager.getState().ready, true);
    assert.equal(manager.getState().legacyMetroDownloadRequired, false);
    const writes = host.posts.length;
    assert.equal((await host.manager().load()).ready, true);
    assert.equal(host.posts.length, writes);
    const uninstalled = host.saved();
    delete uninstalled.packages.metro;
    host.files.set(registryPath, Buffer.from(JSON.stringify(uninstalled)));
    const ordinaryInstall = await host.manager().load();
    assert.equal(ordinaryInstall.ready, false);
    assert.equal(ordinaryInstall.legacyMetroCacheMigration, true);
    assert.equal(ordinaryInstall.legacyMetroDownloadRequired, false);
    assert.equal(host.posts.length, writes);
  }
});

test('迁移先保存再清文件；写入失败和清到一半断线都能在下次启动继续', async () => {
  const host = server(state(official(old))), manager = host.manager();
  host.fail = url => url.endsWith('/upload');
  const failedSave = await manager.load();
  assert.equal(failedSave.ready, false);
  assert.match(failedSave.legacyMetroCleanupError, /503/);
  assert.ok(host.saved().packages.metro.installed);
  assert.ok(host.posts.every(request => !request.url.endsWith('/delete')));
  let deletes = 0;
  host.fail = url => url.endsWith('/delete') && ++deletes === 2;
  const failedDelete = await manager.load();
  assert.match(failedDelete.legacyMetroCleanupError, /503/);
  assert.ok(host.saved().legacyMetroCleanup.length);
  host.fail = null;
  const completed = await host.manager().load();
  assert.equal(completed.legacyMetroCleanupError, '');
  assert.equal(host.saved().legacyMetroCleanup, undefined);
  assert.deepEqual(host.saved().chunks, {});
  const writes = host.posts.length;
  await host.manager().load();
  assert.equal(host.posts.length, writes);
});

test('两个窗口同时打开旧安装，后取得写锁的窗口重读登记，共只清一次', async t => {
  const previous = Object.getOwnPropertyDescriptor(navigator, 'locks');
  let queue = Promise.resolve();
  Object.defineProperty(navigator, 'locks', { configurable: true, value: {
    request(name, run) { assert.equal(name, 'living-japan-region-packs.json'); return queue = queue.then(run); },
  } });
  t.after(() => { if (previous) Object.defineProperty(navigator, 'locks', previous); else delete navigator.locks; });
  const host = server(state(official(old)));
  const results = await Promise.all([host.manager().load(), host.manager().load()]);
  for (const result of results) {
    assert.equal(result.ready, false);
    assert.equal(result.legacyMetroCleanupError, '');
  }
  const removals = host.posts.filter(op => op.url.endsWith('/delete'));
  assert.equal(removals.length, 3);
  assert.equal(new Set(removals.map(op => op.path)).size, 3);
  assert.equal(host.posts.filter(op => op.url.endsWith('/upload')).length, 2);
});

test('地区包窗口在旧资料迁移、清理失败、已就绪和全新安装时分别给出对应提示', systemBrowser, async t => {
  const imports = "import { createRegionPackPanel } from '/src/region-pack-panel.js';";
  const results = await runLayoutCheck(t, ['desktop', 'portrait', 'mobile'], imports, async function () {
    const state = { loaded: true, sourceUrl: 'https://example.invalid/catalog.json', packages: {}, ready: false,
      catalog: { packages: [{ id: 'metro', name: '首都圈', manifestUrl: 'metro.json' }] } };
    const manager = { getState: () => state, subscribe: () => () => {} };
    const panel = createRegionPackPanel({ manager, document });
    const check = async (expectedTitle, introFragment, showRetry) => {
      await panel.open({ required: true });
      const dialog = document.querySelector('#living-japan-region-pack-panel');
      const intro = dialog.querySelector('.lj-pack-intro');
      const error = dialog.querySelector('[role="alert"]');
      if (intro.querySelector('strong').textContent !== expectedTitle || !intro.textContent.includes(introFragment)) throw Error(intro.textContent);
      if (showRetry !== (!error.hidden && error.textContent.includes('刷新酒馆页面重试'))) throw Error(error.textContent);
      if (!state.ready && dialog.querySelector('[data-pack-action="install:metro"]').disabled) throw Error('下载按钮应可用');
    };
    await check('选择起始地区', '下载并启用任一地区', false);
    state.legacyMetroMigration = state.legacyMetroDownloadRequired = true;
    await check('请重新下载首都圈资料', '旧测试版地图资料已清理', false);
    state.legacyMetroCleanupError = '模拟断线';
    await check('请重新下载首都圈资料', '需要更新为正式版资料', true);
    state.ready = true;
    state.legacyMetroDownloadRequired = false;
    state.legacyMetroCleanupError = '';
    await check('地区资料已准备好', '现在可以进入 Living Japan', false);
    state.ready = false;
    await check('选择起始地区', '下载并启用任一地区', false);
    panel.destroy();
  });
  assert.deepEqual(results, ['ok', 'ok', 'ok']);
});
