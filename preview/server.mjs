import http from 'node:http';
import {placeRevisions,revisedTableRows} from '../src/regional-place-codec.js';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// LJ-R81-SAMPLE: local catalog, no external region packs.
const preview = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(preview, '..');
const extension = root;
const source = path.join(root, "data", "light-region-packs");
const check = process.argv.includes('--check');
const withReserve = false;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const sourceConfig=JSON.parse(await readFile(path.join(extension,'data/region-pack-source.json'),'utf8'));
if (sourceConfig.catalogUrl !== 'data/light-region-packs/catalog.json') throw Error('本地样本目录设置不一致');
const catalogName='catalog.json';
const catalog = JSON.parse(await readFile(path.join(source,catalogName), 'utf8'));
const registry = { schemaVersion: 2, setupComplete: true, packages: {}, chunks: {} };
const assets = new Map(), allBlocks = new Map(), deltas = [];
const packageIds = new Set(catalog.packages.map(entry => entry.id));
if (catalog.schemaVersion !== 2 || packageIds.size !== catalog.packages.length || !packageIds.has('metro') || !packageIds.has('common'))
  throw Error('需要完整的新版地区目录，含首都圈与公共包。');
let rows = 0, reserveRows = 0;
for (const entry of catalog.packages) {
  const raw = await readFile(path.join(source, entry.manifestUrl));
  const manifest = JSON.parse(raw);
  if (manifest.schemaVersion !== 2 || digest(raw) !== entry.manifestSha256 || manifest.version !== entry.version ||
      manifest.id !== entry.id || manifest.contentSha256 !== entry.contentSha256 || manifest.optionalFor !== entry.optionalFor)
    throw Error('地区目录和清单不一致：' + entry.id);
  if (manifest.dependencies.some(id => !packageIds.has(id)) || (manifest.optionalFor && !manifest.dependencies.includes(manifest.optionalFor)))
    throw Error('预览目录缺少地区包的依赖：' + entry.id);
  const mount = !entry.optionalFor || withReserve;
  if (mount) registry.packages[entry.id] = {
    enabled: entry.id !== 'common',
    installed: { version: entry.version, manifestUrl: '/region-packs/' + entry.manifestUrl, manifestSha256: entry.manifestSha256, manifest },
  };
  const byId = new Map();
  for (const chunk of manifest.chunks) {
    const url = '/user/files/living-japan-pack-' + chunk.sha256 + '.json.gz';
    const file = path.resolve(source, path.dirname(entry.manifestUrl), chunk.url);
    if (!/^[a-f0-9]{64}$/.test(chunk.sha256) || !Number.isSafeInteger(chunk.bytes) || chunk.bytes <= 0 ||
        (allBlocks.has(chunk.sha256) && allBlocks.get(chunk.sha256).bytes !== chunk.bytes))
      throw Error('地区清单中的内容块校验值或字节数不符：' + entry.id);
    if (!allBlocks.has(chunk.sha256)) allBlocks.set(chunk.sha256, { ...chunk, file, refs: [] });
    byId.set(chunk.id, allBlocks.get(chunk.sha256));
    if (mount) {
      registry.chunks[chunk.sha256] = { sha256: chunk.sha256, bytes: chunk.bytes, url, verified: true };
      assets.set(url, file);
    }
  }
  const canonical = manifest.nationalManifestFragment?.canonicalPlaces;
  const counts = new Map();
  const tables = new Map();
  if(check && canonical?.placeDeltaPath) {
    const ref=manifest.files['data/national/'+canonical.placeDeltaPath];
    const value=JSON.parse(gunzipSync(await readFile(byId.get(ref.chunkId).file)));
    deltas.push(ref.member===undefined?value:value[ref.member]);
  }
  for (const table of canonical?.placeTables || []) {
    const logical = 'data/national/' + table.path;
    if (!Number.isSafeInteger(table.count) || table.count < 0 || !manifest.files[logical]) throw Error('地区地点表登记不符：' + logical);
    counts.set(logical, table.count);
    tables.set(logical,table);
  }
  const count = [...counts.values()].reduce((sum, n) => sum + n, 0);
  if (count !== (canonical?.counts?.canonicalPlaces || 0)) throw Error('地区地点表总数不符：' + entry.id);
  if (mount && entry.optionalFor) reserveRows += count;
  else if (mount) rows += count;
  for (const [logical, ref] of Object.entries(manifest.files)) {
    const block = byId.get(ref.chunkId);
    if (!block || (Object.hasOwn(ref, 'member') && typeof ref.member !== 'string')) throw Error('地区文件的块引用不符：' + logical);
    if (check) block.refs.push({ logical, member: ref.member, table: tables.get(logical) });
  }
}

const metro = registry.packages.metro.installed.manifest;
if (!metro.nationalManifestFragment?.canonicalPlaces?.placeTables?.some(table => table.count > 0)) throw Error('首都圈缺少正式地点表。');
const inventory = Buffer.from(JSON.stringify({
  packages: catalog.packages.filter(entry => registry.packages[entry.id]).map(({id, version}) => ({id, version})),
  chunks: Object.fromEntries(Object.values(registry.chunks).map(({sha256, bytes}) => [sha256, bytes])),
  places: rows, reservePlaces: reserveRows,
}));

if (check) {
  const revisions=placeRevisions(deltas);
  for (const block of allBlocks.values()) {
    const bytes = await readFile(block.file);
    if (bytes.length !== block.bytes || digest(bytes) !== block.sha256) throw Error('内容块损坏：' + block.sha256);
    const raw = gunzipSync(bytes);
    if (raw[0] === 0x1f && raw[1] === 0x8b) throw Error('内容块带重复压缩层：' + block.sha256);
    let parsed;
    for (const ref of block.refs) {
      if (ref.member === undefined && !/\.json(?:\.gz)?$/i.test(ref.logical)) continue;
      if (parsed === undefined) parsed = JSON.parse(raw);
      if (ref.member !== undefined && (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Object.hasOwn(parsed, ref.member)))
        throw Error('内容块缺少分组成员：' + ref.logical);
      const value = ref.member === undefined ? parsed : parsed[ref.member];
      if (ref.table && revisedTableRows(value,ref.table,revisions).length !== ref.table.count) throw Error('地点行数与清单不符：' + ref.logical);
    }
  }
  const boardScript = await readFile(path.join(extension, 'src', 'boards.js'));
  const { BOARD_DEFINITIONS } = await import('data:text/javascript;base64,' + boardScript.toString('base64'));
  const boards = BOARD_DEFINITIONS.filter(board => board.id !== 'japan');
  const maps = boards.flatMap(board => board.maps);
  if (boards.length !== 19 || maps.length !== 27) throw Error('独立板块的数量不符');
  const boardPaths = boards.flatMap(board => [board.directoryPath, board.materialsPath, ...board.maps.map(map => map.path)]);
  for (const required of ['index.js', ...['desktop', 'portrait', 'mobile'].map(id => 'ui/' + id + '.html'), ...boardPaths]) {
    const file = await stat(path.join(extension, required));
    if (!file.isFile() || !file.size) throw Error('缺少扩展文件：' + required);
  }
  console.log(JSON.stringify({ version: metro.version, installedPackages: Object.keys(registry.packages).length, installedBlocks: assets.size, verifiedBlocks: allBlocks.size, places: rows, reservePlaces: reserveRows, boards: boards.length, maps: maps.length, layouts: ['desktop','portrait','mobile'] }));
  process.exit(0);
}

const registryBytes = Buffer.from(JSON.stringify(registry));
const registryTag = '"' + createHash('sha256').update(registryBytes).digest('hex') + '"';
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.gz': 'application/gzip', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8' };
const entries = new Set(['/', '/index.html', '/desktop.html', '/portrait.html', '/mobile.html']);
const checks=process.argv.includes('--headless') ? await import('./headless.mjs') : null;
const server = http.createServer(async (request, response) => {
  if (!['GET','HEAD'].includes(request.method)) { response.writeHead(405).end(); return; }
  try {
    const url = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if(checks?.checkRoute(url,response)) return;
    const directLayout = /^\/Living-Japan\/ui\/(desktop|portrait|mobile)\.html$/.exec(url);
    if (directLayout && request.headers['sec-fetch-dest'] === 'document') {
      response.writeHead(302, { Location: '/' + directLayout[1] + '.html', 'Cache-Control':'no-store', Vary:'Sec-Fetch-Dest' }).end();
      return;
    }
    if (url === '/preview/pack-inventory.json') {
      response.writeHead(200, { 'Content-Type':'application/json', 'Content-Length':inventory.length, 'Cache-Control':'no-cache' });
      response.end(request.method === 'HEAD' ? undefined : inventory);
      return;
    }
    if (url === '/user/files/living-japan-region-packs.json' || url === '/Living-Japan/data/region-pack-source.json') {
      const isRegistry = url.startsWith('/user/');
      const body = isRegistry ? registryBytes : Buffer.from(JSON.stringify({ ...sourceConfig, catalogUrl: '/region-packs/'+catalogName }));
      response.writeHead(200, { 'Content-Type':'application/json', 'Content-Length':body.length, 'Cache-Control':'no-cache', ...(isRegistry ? { ETag: registryTag } : {}) });
      response.end(request.method === 'HEAD' ? undefined : body);
      return;
    }
    let file = assets.get(url);
    if (entries.has(url)) file = path.join(preview, 'index.html');
    if (url === '/preview/host.js') file = path.join(preview, 'host.js');
    for (const [prefix, directory] of [['/Living-Japan/', extension], ['/region-packs/', source]]) {
      if (!url.startsWith(prefix)) continue;
      const candidate = path.resolve(directory, url.slice(prefix.length));
      const relative = path.relative(directory, candidate).split(path.sep);
      const runtimeFile = ['index.js','style.css','manifest.json'].includes(relative.join('/')) || ['src','ui','assets','data'].includes(relative[0]);
      if (candidate.startsWith(directory + path.sep) && (directory !== extension || runtimeFile)) file = candidate;
    }
    if (!file) { response.writeHead(404).end(); return; }
    const info = await stat(file);
    if (!info.isFile()) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'Content-Type':types[path.extname(file)] || 'application/octet-stream', 'Content-Length':info.size,
      ...(/(?:^|[/-])[a-f0-9]{64}\.(?:json(?:\.gz)?|gz)$/.test(url) ? { 'Cache-Control':'private, max-age=31536000, immutable' } : {}) });
    if (request.method === 'HEAD') response.end();
    else createReadStream(file).on('error', () => response.destroy()).pipe(response);
  } catch {
    response.writeHead(404).end();
  }
});
const host = '127.0.0.1';
const open=process.argv.includes('--open');
const port = checks||open ? 0 : Number(process.env.PORT || 4173);
server.listen(port,host,async ()=>{
  const url='http://'+host+':'+server.address().port+'/';
  if(!checks){
    console.log('Living Japan · '+url);
    console.log('预览期间请保留这个窗口。关闭窗口即可停止。');
    if(open && process.platform==='win32'){
      const {spawn}=await import('node:child_process');
      const child=spawn('explorer.exe',[url],{windowsHide:true,stdio:'ignore'});
      child.on('error',()=>console.log('请复制上方地址，在浏览器打开。'));
      child.unref();
    }
    return;
  }
  try{await checks.checkBrowser(url);}
  catch(error){console.error('未通过 · '+error.message);process.exitCode=1;}
  finally{server.close();server.closeAllConnections();}
});
