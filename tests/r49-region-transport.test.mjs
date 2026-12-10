import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { createPackResourceFetcher, createRegionPackManager } from '../src/region-pack-manager.js';

const base = 'https://example.invalid/extension/';
const catalogUrl = base + 'region/catalog.json';
const registryUrl = '/user/files/living-japan-region-packs.json';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const local = hash => '/user/files/living-japan-pack-' + hash + '.json.gz';
function block(content) {
  const data = gzipSync(content), hash = sha(data);
  return { data, chunk: { id: hash, url: hash + '.gz', bytes: data.length, sha256: hash } };
}

test('v2 JSON members share one fetch/decode; single resources retain their identity', async () => {
  const group = block(JSON.stringify({ a: [1, 2], b: false, c: null }));
  const script = block('export default "日本";');
  const singleton = block('{"地区":"北海道"}');
  const paths = { 'data/a.json.gz': [group, 'a'], 'data/b.json': [group, 'b'], 'data/c.json': [group, 'c'],
    'src/metro-name-catalog.js': [script], 'data/region.json.gz': [singleton] };
  const files = Object.fromEntries(Object.entries(paths).map(([path, [item, member]]) =>
    [path, { chunkId: item.chunk.id, ...(member === undefined ? {} : { member }), url: local(item.chunk.id) }]));
  const requests = [], errors = [];
  const fetcher = createPackResourceFetcher({ baseUrl: base, snapshot: { files, chunks: {} }, onChunkError: (...args) => errors.push(args),
    fetcher: async (url, options) => {
      requests.push([url, options.cache]);
      const item = [group, singleton, script].find(b => local(b.chunk.id) === url);
      return new Response(item.data);
    } });
  assert.deepEqual(await Promise.all(['data/a.json.gz','data/b.json','data/c.json'].map(path=>fetcher.readJson(path))), [[1, 2], false, null]);
  assert.deepEqual(await (await fetcher(base + 'data/a.json.gz')).json(), [1, 2]);
  assert.deepEqual(await fetcher.readJson('data/region.json.gz'), { 地区: '北海道' });
  assert.equal(await (await fetcher(base + 'src/metro-name-catalog.js')).text(), 'export default "日本";');
  assert.equal(requests.length, 3);
  assert.ok(requests.every(([, cache]) => cache === 'force-cache'));
  assert.deepEqual(errors, []);
  fetcher.clear();
  assert.equal(fetcher.stats().blocks, 0);
});

test('v2 marks 404, bad gzip, invalid JSON and absent members, then allows retry', async () => {
  let response;
  const errors = [];
  const fetcher = createPackResourceFetcher({ baseUrl: base, snapshot: { files: { 'data/a.json': { url: '/chunk', chunkId: 'hash', member: 'value' } } },
    fetcher: async () => response.clone(), onChunkError: (...args) => errors.push(args) });
  for (const [body, status] of [[null, 404], ['not gzip', 200], [gzipSync('{'), 200], [gzipSync('{}'), 200]]) {
    response = new Response(body, { status });
    await assert.rejects(fetcher.readJson('data/a.json'));
  }
  response = new Response(gzipSync('{"value":0}'));
  assert.equal(await fetcher.readJson('data/a.json'), 0);
  assert.deepEqual(errors, ['missing_blocks','corrupted','corrupted','corrupted'].map(problem=>['hash',problem]));
});

function host() {
  const files = new Map(), remote = new Map(), requests = [], packages = [];
  const fixture = { files, remote, requests, fail: null, packages,
    saved() { return JSON.parse(files.get(registryUrl)); },
    publish(id, hashBlock, dependencies = [], extra = {}) {
      const chunk = hashBlock.chunk;
      const manifest = { schemaVersion: 2, id, version: 'v2', chunks: [chunk], dependencies, ...extra,
        files: { ['data/' + id + '.json']: { chunkId: chunk.id } } };
      packages.push({ ...manifest, manifestUrl: id + '.json', manifestSha256: sha(Buffer.from(JSON.stringify(manifest))) });
      remote.set(new URL(id + '.json', catalogUrl).href, JSON.stringify(manifest));
      remote.set(new URL(chunk.url, catalogUrl).href, hashBlock.data);
      return manifest;
    },
    manager(options = {}) { return createRegionPackManager({ ...options, sourceUrl: catalogUrl, fetcher: async (input, options = {}) => {
      const url = String(input), body = options.body && JSON.parse(options.body);
      requests.push({ url, cache: options.cache, name: body?.name, path: body?.path });
      if (fixture.fail?.(url, body)) return new Response(null, { status: 503 });
      if (url === '/api/files/upload') {
        const path = '/user/files/' + body.name;
        files.set(path, Buffer.from(body.data, 'base64'));
        return Response.json({ path });
      }
      if (url === '/api/files/delete') return new Response(null,{ status: files.delete('/'+body.path) ? 200 : 404 });
      if (url === catalogUrl) return Response.json({ schemaVersion: 2, packages });
      const data = files.get(url) ?? remote.get(url);
      return new Response(data, { status: data === undefined ? 404 : 200 });
    } }); },
  };
  return fixture;
}

test('v1 official and pending blocks survive failed v2 activation; resumed cleanup protects other refs and personal data', async () => {
  const fixture = host(), old = block('old'), shared = block('shared'), partial = block('partial');
  const next = block('{"city":"new"}'), common = block('{"common":1}');
  const legacy = (id, chunks) => ({ version: 'v1', manifest: { schemaVersion: 1, id, version: 'v1', dependencies: [], files: {}, chunks: chunks.map(b => b.chunk) } });
  const chunks = Object.fromEntries([old, shared, partial].map(({ chunk }) => [chunk.id, { ...chunk, url: local(chunk.id), verified: true }]));
  fixture.files.set(registryUrl, JSON.stringify({ schemaVersion: 1, chunks, packages: {
    metro: { enabled: true, installed: legacy('metro', [old, shared]), pending: legacy('metro', [partial]) },
    west: { pending: legacy('west', [shared]) },
  } }));
  for (const b of [old, shared, partial]) fixture.files.set(local(b.chunk.id), b.data);
  fixture.files.set('/user/files/personal.json', '个人稿');
  fixture.publish('common', common);
  fixture.publish('metro', next, ['common']);
  const manager = fixture.manager();
  const previous = await manager.load();
  assert.equal(previous.ready, false);
  assert.equal(previous.packages.metro.installed.schemaVersion, 1);
  assert.deepEqual(manager.getRuntimeSnapshot().activePackIds, []);
  fixture.fail = url => url.endsWith(next.chunk.url);
  await assert.rejects(manager.install('metro'), /503/);
  for (const b of [old, shared, partial]) assert.ok(fixture.files.has(local(b.chunk.id)));
  const resumed = fixture.manager();
  await resumed.load();
  let deletes = 0;
  fixture.fail = url => url === '/api/files/delete' && ++deletes === 2;
  await resumed.install('metro');
  assert.equal(resumed.getState().ready, true);
  assert.match(resumed.getState().operation.cleanupError, /503/);
  fixture.fail = null;
  const reopened = fixture.manager();
  assert.equal((await reopened.load()).ready, true);
  assert.ok(!fixture.files.has(local(old.chunk.id)));
  assert.ok(!fixture.files.has(local(partial.chunk.id)));
  assert.ok(fixture.files.has(local(shared.chunk.id)));
  assert.equal(fixture.files.get('/user/files/personal.json'), '个人稿');
  const completedFirst = fixture.requests.find(row => row.url.endsWith('/delete')).path;
  assert.equal(fixture.requests.filter(row => row.path === completedFirst).length, 1);
  assert.deepEqual(reopened.getRuntimeSnapshot().activePackIds, ['common', 'metro']);
  assert.equal(fixture.requests.filter(row => row.url === new URL(common.chunk.url, catalogUrl).href).length, 1);
});

test('first base region unlocks Japan; optional components follow their enabled base and verified chunks are reused', async () => {
  const fixture = host();
  const common = block('{}');
  fixture.publish('common', common);
  fixture.publish('north', block('[1]'), ['common']);
  fixture.publish('metro', block('[2]'), ['common']);
  fixture.publish('metro-reserve', block('[3]'), ['metro'], { optionalFor: 'metro' });
  const manager = fixture.manager();
  await manager.load();
  await manager.install('north');
  assert.equal(manager.getState().ready, true);
  assert.deepEqual(manager.getRuntimeSnapshot().activePackIds, ['common', 'north']);
  await manager.install('metro');
  await manager.install('metro-reserve');
  await manager.setEnabled('metro-reserve', true);
  await manager.setEnabled('metro', true);
  assert.equal(manager.getState().packages['metro-reserve'].active, true);
  await manager.setEnabled('metro', false);
  assert.deepEqual(manager.getRuntimeSnapshot().activePackIds, ['common', 'north']);
  assert.equal(manager.getState().packages['metro-reserve'].enabled, true);
  assert.equal(manager.getState().packages['metro-reserve'].active, false);
  await manager.setEnabled('north', false);
  assert.equal(manager.getState().ready, false);
  assert.equal(fixture.requests.filter(row => row.url === local(common.chunk.id)).length, 0);
  assert.equal(fixture.requests.filter(row => row.url === new URL('common.json', catalogUrl).href).length, 1);
});

test('damaged download prevents upload and repair refreshes only the damaged hash', async () => {
  const fixture = host(), common = block('{}'), metro = block('{"ready":true}');
  fixture.publish('common', common);
  fixture.publish('metro', metro, ['common']);
  const manager = fixture.manager();
  await manager.load();
  const sourceUrl = new URL(metro.chunk.url, catalogUrl).href;
  const damaged = Buffer.from(metro.data);
  damaged[6] ^= 1;
  fixture.remote.set(sourceUrl, damaged);
  await assert.rejects(manager.install('metro'), /校验失败/);
  assert.equal(manager.getState().ready, false);
  assert.equal(fixture.files.has(local(metro.chunk.id)), false);
  assert.equal(fixture.saved().packages.metro.installed, undefined);
  fixture.remote.set(sourceUrl, metro.data);
  await manager.install('metro');
  assert.equal(manager.getState().ready, true);
  const readsBeforeRepair = fixture.requests.filter(row=>row.url === local(common.chunk.id)).length;
  fixture.files.set(local(metro.chunk.id), Buffer.from('bad'));
  await assert.rejects(manager.readResource('data/metro.json'));
  assert.equal(manager.getState().packages.metro.problem, 'corrupted');
  await manager.install('metro');
  assert.equal(manager.getState().packages.metro.problem, null);
  assert.deepEqual(await (await manager.readResource('data/metro.json')).json(), {ready:true});
  assert.equal(fixture.requests.filter(row=>row.url === local(common.chunk.id)).length, readsBeforeRepair);
  assert.equal(fixture.requests.filter(row=>row.url.endsWith(metro.chunk.url)).at(-1).cache, 'reload');
});

test('catalog manifest digest prevents switching references before reading any payloads', async () => {
  const fixture = host(), common = block('{}');
  fixture.publish('common', common);
  fixture.packages[0].manifestSha256 = sha(Buffer.from('different bytes'));
  const manager = fixture.manager();
  await manager.load();
  await assert.rejects(manager.install('common'), /清单摘要/);
  assert.equal(fixture.files.size, 0);
  assert.equal(fixture.requests.some(req => req.url.endsWith(common.chunk.url)), false);
});

test('an optional download reports the dependency and specific block that failed', async () => {
  const fixture=host(), common=block('{}'), metro=block('[1]'), reserve=block('[2]');
  fixture.publish('common',common);
  fixture.publish('metro',metro,['common']);
  fixture.publish('metro-reserve',reserve,['metro'],{optionalFor:'metro'});
  const manager=fixture.manager();
  await manager.load();
  fixture.fail=url=>url.endsWith(common.chunk.url);
  await assert.rejects(manager.install('metro-reserve'),/503/);
  let state=manager.getState().operation;
  assert.equal(state.packId,'metro-reserve');
  assert.equal(state.failedPackId,'common');
  assert.equal(state.failedChunkId,common.chunk.id);
  fixture.fail=url=>url.endsWith('/metro.json');
  fixture.packages.find(p=>p.id==='metro').manifestSha256 = sha(Buffer.from('changed manifest'));
  await manager.refreshCatalog();
  await assert.rejects(manager.install('metro-reserve'),/503/);
  state=manager.getState().operation;
  assert.equal(state.failedPackId,'metro');
  assert.equal(state.failedChunkId,null);
});

test('removing a base keeps its component dormant until the user explicitly reinstalls the base', async () => {
  const fixture=host(), reserve=block('[2]');
  fixture.publish('common',block('{}'));
  fixture.publish('kinki',block('[3]'),['common']);
  fixture.publish('metro',block('[1]'),['common']);
  fixture.publish('metro-reserve',reserve,['metro'],{optionalFor:'metro'});
  const manager=fixture.manager();
  await manager.load();
  for(const id of ['kinki','metro','metro-reserve']) await manager.install(id);
  await manager.setEnabled('metro',true);
  await manager.setEnabled('metro-reserve',true);
  await manager.remove('metro');
  assert.deepEqual(manager.getRuntimeSnapshot().activePackIds,['common','kinki']);
  await manager.refreshCatalog();
  assert.deepEqual(manager.getUpdateSummary().items,[]);
  assert.equal(manager.getState().packages['metro-reserve'].enabled,true);
  assert.ok(fixture.files.has(local(reserve.chunk.id)));
  assert.equal(manager.installChangesActive('metro'),true);
  const before = fixture.requests.filter(req=>req.url.endsWith(reserve.chunk.url)).length;
  await manager.install('metro');
  assert.deepEqual(manager.getRuntimeSnapshot().activePackIds,['common','kinki','metro','metro-reserve']);
  assert.equal(fixture.requests.filter(req=>req.url.endsWith(reserve.chunk.url)).length,before);
});

test('installing a child reuses an unchanged base without replacing its other pending version', async () => {
  const fixture = host();
  fixture.publish('common', block('{}'));
  fixture.publish('metro', block('[1]'), ['common']);
  fixture.publish('metro-reserve', block('[2]'), ['metro'], { optionalFor: 'metro' });
  const first = fixture.manager();
  await first.load();
  await first.install('metro');
  const saved = fixture.saved(), next = block('pending');
  const pending = { version: 'next', manifestUrl: 'https://example.invalid/next.json',
    manifest: { schemaVersion: 2, id: 'metro', version: 'next', dependencies: ['common'], chunks: [next.chunk], files: {} } };
  saved.packages.metro.pending = pending;
  saved.chunks[next.chunk.id] = { ...next.chunk, url: local(next.chunk.id), verified: true };
  fixture.files.set(local(next.chunk.id), next.data);
  fixture.files.set(registryUrl, JSON.stringify(saved));
  const reopened = fixture.manager();
  await reopened.load();
  await reopened.install('metro-reserve');
  assert.deepEqual(fixture.saved().packages.metro.pending, pending);
  assert.ok(fixture.files.has(local(next.chunk.id)));
});

test('a stale v1 worker snapshot never loads its bundle', async () => {
  let fetched = false;
  const run = async () => {
    const fetcher = createPackResourceFetcher({ baseUrl: base, snapshot: { schemaVersion: 1,
      files: { 'data/metro.json': { chunkId: 'old', url: '/old' } } }, fetcher: () => { fetched = true; } });
    await fetcher.readJson('data/metro.json');
  };
  await assert.rejects(run, /旧版|版本/);
  assert.equal(fetched, false);
});

test('decoded cache evicts older blocks and avoids retaining an oversized item', async () => {
  const blocks = [0, 1, 2, 3].map(value => block(JSON.stringify(value)));
  blocks.push(block(JSON.stringify('a'.repeat(9 * 1024 * 1024))));
  const files = Object.fromEntries(blocks.map((b, i) => ['data/' + i + '.json', { chunkId: b.chunk.id, url: local(b.chunk.id) }]));
  const counts = new Map();
  const fetcher = createPackResourceFetcher({ baseUrl: base, snapshot: { files }, fetcher: async url => {
    counts.set(url, (counts.get(url) || 0) + 1);
    return new Response(blocks.find(b => url === local(b.chunk.id)).data);
  } });
  for (let i = 0; i < 4; i++) assert.equal(await fetcher.readJson('data/' + i + '.json'), i);
  assert.equal(fetcher.stats().blocks, 3);
  await fetcher.readJson('data/0.json');
  assert.equal(counts.get(local(blocks[0].chunk.id)), 2);
  assert.equal((await fetcher.readJson('data/4.json')).length, 9 * 1024 * 1024);
  assert.ok(fetcher.stats().decodedBytes <= 16 * 1024 * 1024);
  await fetcher.readJson('data/4.json');
  assert.equal(counts.get(local(blocks[4].chunk.id)), 2);
});

test('one successful batch activates the selected regions and the street reserve in a single mount', async () => {
  const fixture = host();
  const common = block('{}'), kinki = block('kinki'), metro = block('metro'), reserve = block('reserve');
  fixture.publish('common', common);
  fixture.publish('metro', metro, ['common']);
  fixture.publish('kinki', kinki, ['common']);
  fixture.publish('metro-reserve', reserve, ['metro'], {optionalFor:'metro'});
  const manager = fixture.manager();
  await manager.load();
  let mounts = 0;
  const result = await manager.installBatch(['kinki','metro','metro-reserve'], async (commit, token) => {
    assert.deepEqual(manager.getRuntimeSnapshot().activePackIds, []);
    await manager.applyWithWorkspace(async () => { await commit(); mounts++; }, token);
  });
  assert.equal(mounts, 1);
  assert.deepEqual(result.completed, ['kinki','metro','metro-reserve']);
  assert.deepEqual(manager.getRuntimeSnapshot().activePackIds, ['common','kinki','metro','metro-reserve']);
  assert.equal(fixture.requests.filter(row=>row.url.endsWith(common.chunk.url)).length, 1);
  assert.equal(fixture.saved().packages['metro-reserve'].enabled, true);
});

test('batch failure leaves failed files reusable, and successful downloads wait for the existing edit guard', async () => {
  const fixture = host(), broken = block('temporarily unavailable');
  fixture.publish('common', block('{}'));
  fixture.publish('metro', broken, ['common']);
  fixture.publish('kinki', block('kinki'), ['common']);
  const manager = fixture.manager();
  await manager.load();
  fixture.fail = url => url.endsWith(broken.chunk.url);
  const first = await manager.installBatch(['kinki','metro'], () => false);
  assert.deepEqual(first.completed, ['kinki']);
  assert.deepEqual(first.failed.map(row=>row.id), ['metro']);
  assert.deepEqual(manager.getState().pendingActivation, ['kinki']);
  assert.deepEqual(manager.getRuntimeSnapshot().activePackIds, []);
  assert.equal(fixture.saved().packages.metro.installed, undefined);
  const reopened = fixture.manager();
  await reopened.load();
  let mounts = 0;
  const downloadsBefore = fixture.requests.filter(row=>row.url.startsWith('https:')).length;
  await reopened.applyPendingBatch(async (commit, token) => {
    await reopened.applyWithWorkspace(async () => { await commit(); mounts++; }, token);
  });
  assert.equal(mounts, 1);
  assert.equal(fixture.requests.filter(row=>row.url.startsWith('https:')).length, downloadsBefore);
  assert.deepEqual(reopened.getState().pendingActivation, []);
  assert.deepEqual(reopened.getRuntimeSnapshot().activePackIds, ['common','kinki']);
  fixture.fail = null;
  await reopened.installBatch(['metro']);
  assert.deepEqual(reopened.getRuntimeSnapshot().activePackIds, ['common','kinki','metro']);
});

test('mixed installed toggles mount once, preserve the reserve while its parent is off, and ignore no-op edits', async () => {
  const fixture = host();
  fixture.publish('common', block('{}'));
  fixture.publish('metro', block('metro'), ['common']);
  fixture.publish('metro-reserve', block('reserve'), ['metro'], {optionalFor:'metro'});
  fixture.publish('kinki', block('kinki'), ['common']);
  const manager = fixture.manager();
  await manager.load();
  await manager.installBatch(['metro','metro-reserve','kinki']);
  await manager.setEnabled('kinki', false);
  let mounts = 0;
  const apply = async (commit, token) => {
    await manager.applyWithWorkspace(async () => { await commit(); mounts++; }, token);
  };
  assert.equal(await manager.setEnabledBatch({metro:false,kinki:true}, apply), true);
  assert.equal(mounts, 1);
  assert.deepEqual(manager.getRuntimeSnapshot().activePackIds, ['common','kinki']);
  assert.equal(manager.getState().packages['metro-reserve'].enabled, true);
  assert.equal(manager.getState().packages['metro-reserve'].active, false);
  await manager.setEnabledBatch({metro:false,kinki:true}, apply);
  assert.equal(mounts, 1);
  await manager.setEnabledBatch({'metro-reserve':false}, apply);
  assert.equal(mounts, 1);
  assert.equal(manager.getState().packages['metro-reserve'].enabled, false);
});


test('cancelling one transfer keeps successful neighbours and never mounts the cancelled package', async () => {
  const fixture = host();
  fixture.publish('common', block('{}'));
  fixture.publish('metro', block('metro'), ['common']);
  fixture.publish('north', block('north'), ['common']);
  fixture.publish('metro-reserve', block('reserve'), ['metro'], {optionalFor:'metro'});
  const manager = fixture.manager();
  await manager.load();
  const stop = manager.subscribe(({operation}) => {
    if (operation?.packId === 'north' && operation.phase === 'preparing') manager.cancel('north');
  });
  let mounts = 0;
  const result = await manager.installBatch(['metro','north','metro-reserve'], async commit => {
    await commit();
    mounts++;
  });
  stop();
  assert.deepEqual(result.completed, ['metro','metro-reserve']);
  assert.deepEqual(result.failed.map(({id,error})=>[id,error.name]), [['north','AbortError']]);
  assert.deepEqual(manager.getRuntimeSnapshot().activePackIds, ['common','metro','metro-reserve']);
  assert.equal(mounts, 1);
});

test('a failed workspace replacement rolls back the installed set and keeps the verified batch recoverable', async () => {
  const fixture = host();
  fixture.publish('common', block('{}'));
  fixture.publish('metro', block('metro'), ['common']);
  fixture.publish('kinki', block('kinki'), ['common']);
  const manager = fixture.manager();
  await manager.load();
  await manager.installBatch(['metro']);
  await assert.rejects(manager.installBatch(['kinki'], (commit, token) =>
    manager.applyWithWorkspace(async () => {
      await commit();
      throw Error('故意模拟工作区重建失败');
    }, token)), /工作区重建失败/);
  assert.deepEqual(manager.getRuntimeSnapshot().activePackIds, ['common','metro']);
  assert.deepEqual(manager.getState().pendingActivation, ['kinki']);
  assert.equal(fixture.saved().packages.kinki.installed, undefined);
  const downloadsBefore = fixture.requests.filter(row=>row.url.startsWith('https:')).length;
  let mounts = 0;
  assert.equal(await manager.applyPendingBatch(async (commit, token) => {
    await manager.applyWithWorkspace(async () => { await commit(); mounts++; }, token);
  }), true);
  assert.equal(mounts, 1);
  assert.deepEqual(manager.getRuntimeSnapshot().activePackIds, ['common','metro','kinki']);
  assert.equal(fixture.requests.filter(row=>row.url.startsWith('https:')).length, downloadsBefore);
});

for (const explicitUpdate of [false,true]) {
  test(explicitUpdate
    ? 'explicitly updating a closed old parent preserves its choice and leaves the new reserve enabled but waiting'
    : 'new requested reserve activates its already installed closed parent in the same single mount', async () => {
    const fixture = host();
    fixture.publish('common', block('{}'));
    fixture.publish('metro', block('metro'), ['common']);
    fixture.publish('kinki', block('kinki'), ['common']);
    fixture.publish('north', block('north'), ['common']);
    const manager = fixture.manager();
    await manager.load();
    await manager.installBatch(['metro','kinki','north']);
    await manager.setEnabledBatch({metro:false,north:false});
    fixture.publish('metro-reserve', block('reserve'), ['metro'], {optionalFor:'metro'});
    if (explicitUpdate) {
      fixture.packages.splice(fixture.packages.findIndex(row=>row.id==='metro'),1);
      fixture.publish('metro', block('updated metro'), ['common'], {version:'v3'});
    }
    await manager.refreshCatalog();
    let mounts = 0;
    await manager.installBatch(explicitUpdate ? ['metro-reserve','metro'] : ['metro-reserve'], async (commit, token) => {
      await manager.applyWithWorkspace(async () => { await commit(); mounts++; }, token);
    });
    const { packages } = manager.getState();
    assert.equal(packages.north.enabled,false,'无关地区须保持原关闭状态');
    assert.equal(packages['metro-reserve'].enabled,true);
    assert.equal(packages.metro.enabled,!explicitUpdate);
    assert.equal(packages['metro-reserve'].active,!explicitUpdate);
    assert.equal(mounts,explicitUpdate ? 0 : 1);
  });
}

test('最后一个基础地区卸载提交后释放浏览器日区缓存，暂停和失败回滚保留', async()=>{
  const fixture=host(),released=[];
  fixture.publish('common',block('common'));fixture.publish('metro',block('metro'),['common']);
  fixture.publish('east',block('east'),['common']);
  const manager=fixture.manager({onRegionsUninstalled:async()=>released.push('done')});
  await manager.load();await manager.install('metro');await manager.install('east');
  await manager.setEnabled('east',false);await manager.remove('metro');
  assert.deepEqual(released,[]);
  await assert.rejects(manager.applyWithWorkspace(async token=>{
    await manager.remove('east',token);throw Error('工作区未能换入');
  }),/工作区未能换入/);
  assert.ok(manager.getState().packages.east.installed);assert.deepEqual(released,[]);
  await manager.applyWithWorkspace(token=>manager.remove('east',token));
  assert.ok(manager.getState().packages.common.installed);
  assert.deepEqual(released,['done']);
  await manager.remove('common');assert.deepEqual(released,['done']);
});
