import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setImmediate as tick} from 'node:timers/promises';
import test from 'node:test';
import {gzipSync} from 'node:zlib';
import {createRegionPackManager} from '../src/region-pack-manager.js';

function latch() {
  let release;
  const promise = new Promise(resolve => { release = resolve; });
  return {promise, release};
}

function transferHost(count = 15) {
  const catalog = 'https://fixture.invalid/regions/catalog.json';
  const files = new Map(), remote = new Map(), pulls = new Map();
  const chunks = Array.from({length: count}, (_, index) => {
    const bytes = gzipSync(JSON.stringify({index, coast: '日本沿岸'}));
    const hash = createHash('sha256').update(bytes).digest('hex');
    remote.set(hash, bytes);
    return {id: hash, sha256: hash, bytes: bytes.length, url: hash + '.gz'};
  });
  const paths = Object.fromEntries(chunks.map((chunk, i) => ['data/area' + i + '.json', {chunkId: chunk.id}]));
  const manifest = {schemaVersion: 2, id: 'kinki', version: 'v2', dependencies: [], chunks, files: paths};
  function aliasFirstBlock() {
    const alias = {...chunks[0], id:'logical-copy'};
    chunks.splice(1, 0, alias);
    paths['data/copy.json'] = {chunkId:alias.id};
  }
  const measure = {downloads: 0, writes: 0, peakDownloads: 0, peakWrites: 0};
  const allReaders = latch(), allWriters = latch();
  const config = {barriers: false, failure: null};
  const manager = () => createRegionPackManager({sourceUrl: catalog, fetcher: async (input, options = {}) => {
    const url = String(input);
    if (url === catalog) return Response.json({schemaVersion: 2, packages: [{...manifest, manifestUrl: 'kinki.json'}]});
    if (url === new URL('kinki.json', catalog).href) return Response.json(manifest);
    if (url === '/api/files/upload') {
      const {name, data} = JSON.parse(options.body);
      if (name.endsWith('.gz')) {
        measure.peakWrites = Math.max(measure.peakWrites, ++measure.writes);
        if (measure.writes === 3) allWriters.release();
        if (config.barriers) await allWriters.promise;
        await tick();
        measure.writes--;
      }
      files.set('/user/files/' + name, Buffer.from(data, 'base64'));
      return Response.json({path: '/user/files/' + name});
    }
    const hash = new URL(url, catalog).pathname.split('/').pop().replace(/\.gz$/, '');
    if (remote.has(hash)) {
      pulls.set(hash, (pulls.get(hash) || 0) + 1);
      measure.peakDownloads = Math.max(measure.peakDownloads, ++measure.downloads);
      if (measure.downloads === 6) allReaders.release();
      if (config.barriers) await allReaders.promise;
      await tick();
      measure.downloads--;
      if (config.failure === hash) return new Response(null, {status: 503});
      const bytes = remote.get(hash);
      return new Response(new ReadableStream({
        start(controller) {
          for (let offset = 0; offset < bytes.length; offset += 3) controller.enqueue(bytes.subarray(offset, offset + 3));
          controller.close();
        }
      }));
    }
    const bytes = files.get(url);
    return new Response(bytes, {status: bytes ? 200 : 404});
  }});
  return {manager, files, remote, pulls, config, measure, chunks, aliasFirstBlock};
}

test('正常安装最多六路下载三路写盘，分段进度单调且终态字节数与文件数准确', {timeout: 8000}, async () => {
  const host = transferHost();
  host.config.barriers = true;
  const manager = host.manager(), events = [];
  manager.subscribe(({operation}) => { if (operation) events.push(operation); });
  await manager.load();
  const start = performance.now();
  await manager.install('kinki');
  const elapsed = performance.now() - start;
  const progress = manager.getState().operation, total = host.chunks.reduce((sum, c) => sum + c.bytes, 0);
  assert.deepEqual(host.measure, {downloads: 0, writes: 0, peakDownloads: 6, peakWrites: 3});
  assert.equal(progress.phase, 'ready');
  assert.deepEqual([progress.receivedBytes, progress.downloadedBytes, progress.totalBytes, progress.downloadTotalBytes, progress.reusedBytes], [total, total, total, total, 0]);
  assert.equal(progress.completedBlocks, host.chunks.length);
  assert.equal(progress.totalBlocks, host.chunks.length);
  assert.ok(events.every((e, i) => i === 0 || e.receivedBytes >= events[i-1].receivedBytes && e.completedBlocks >= events[i-1].completedBlocks));
  const intermediate = events.filter(e => e.phase === 'downloading' && e.receivedBytes > 0 && e.receivedBytes < total);
  assert.ok(intermediate.length <= 1 + Math.floor(elapsed / 100), '长分块的每个小段不能触发完整界面重绘');
  assert.ok([...host.pulls.values()].every(n => n === 1));
  for (const [hash, bytes] of host.remote) assert.deepEqual(host.files.get('/user/files/living-japan-pack-' + hash + '.json.gz'), bytes);
});

test('并发中途失败不激活半包，重新启动后保留已经写入的块并只补齐缺块', async () => {
  const host = transferHost();
  host.config.failure = host.chunks[8].id;
  const initial = host.manager();
  await initial.load();
  await assert.rejects(initial.install('kinki'), /503/);
  assert.equal(initial.getState().operation.failedChunkId, host.config.failure);
  assert.equal(initial.getState().packages.kinki.active, false);
  const saved = [...host.remote.keys()].filter(hash => host.files.has('/user/files/living-japan-pack-' + hash + '.json.gz'));
  assert.ok(saved.length > 0 && saved.length < host.chunks.length);
  const savedBytes = saved.reduce((sum, hash) => sum + host.remote.get(hash).length, 0);
  host.config.failure = null;
  host.pulls.clear();
  const retry = host.manager();
  await retry.load();
  await retry.install('kinki');
  assert.ok(saved.every(hash => !host.pulls.has(hash)));
  assert.equal(host.pulls.size, host.chunks.length - saved.length);
  const op = retry.getState().operation;
  assert.equal(op.phase, 'ready');
  assert.equal(op.reusedBytes, savedBytes);
  assert.equal(op.receivedBytes, op.totalBytes);
  assert.equal(op.downloadedBytes, op.totalBytes - savedBytes);
  assert.equal(op.downloadTotalBytes, op.downloadedBytes);
  assert.equal(op.completedBlocks, op.totalBlocks);
});

test('同一次清单的两个逻辑块共用相同散列，下载、写入和进度只算一次', async () => {
  const host = transferHost();
  const original = host.chunks[0];
  host.aliasFirstBlock();
  const manager = host.manager();
  await manager.load();
  await manager.install('kinki');
  const op = manager.getState().operation;
  assert.equal(host.pulls.get(original.sha256), 1);
  assert.equal(op.completedBlocks, op.totalBlocks);
  assert.equal(op.receivedBytes, op.totalBytes);
});

