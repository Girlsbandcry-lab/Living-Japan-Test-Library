import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';

export const NATIONAL = 'data/national/';
const districtTargetBytes = 2 * 1024 * 1024, districtMaximumBytes = 4 * 1024 * 1024;
export const frozenCatalogName='catalog.json';
const sourceConfig=JSON.parse(fs.readFileSync(new URL('../../data/region-pack-source.json',import.meta.url)));
export const currentCatalogName=path.posix.basename(new URL(sourceConfig.catalogUrl).pathname);
export const OLD_REVISION = '4998e41213b3d57f7b376a10ed764dc31ed35147';
export const pack = value => Buffer.from(JSON.stringify(value));
export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export const isGzip = bytes => bytes[0] === 31 && bytes[1] === 139;
export const unzip = bytes => isGzip(bytes) ? gunzipSync(bytes) : bytes;
export const readJson = file => JSON.parse(fs.readFileSync(file));
export function save(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}

// A logical JSON resource can be a whole gzip or one named member of a grouped gzip.
export function regionResourceReader(root) {
  let previousId, previousValue;
  return ref => {
    if (previousId !== ref.chunkId) {
      const bytes = fs.readFileSync(path.join(root,'chunks',ref.chunkId+'.gz'));
      assert.equal(sha(bytes),ref.chunkId);
      previousValue = JSON.parse(unzip(bytes));
      previousId = ref.chunkId;
    }
    if (ref.member === undefined) return previousValue;
    assert.ok(Object.hasOwn(previousValue,ref.member),'Missing region resource '+ref.member);
    return previousValue[ref.member];
  };
}

// LJ-R49-REGION-COMPILER: read one legacy wrapper at a time and emit gzip of the actual resources.
export class LegacyPack {
  constructor(base, manifest) {
    this.base = base;
    this.manifest = manifest;
    this.cache = new Map();
  }
  bytes(name) {
    const resource = this.manifest.files[name];
    assert.ok(resource, 'Missing old file ' + name);
    let group = this.cache.get(resource.chunkId);
    if (!group) {
      const bytes = fs.readFileSync(path.join(this.base, 'chunks', resource.chunkId + '.json.gz'));
      assert.equal(sha(bytes), resource.chunkId);
      group = JSON.parse(gunzipSync(bytes)).files;
      if (this.cache.size >= 6) this.cache.delete(this.cache.keys().next().value);
      this.cache.set(resource.chunkId, group);
    }
    const bytes = Buffer.from(group[name], 'base64');
    assert.equal(sha(bytes), resource.sha256, name);
    return bytes;
  }
  json(part) { return JSON.parse(unzip(this.bytes(NATIONAL + part.path))); }
  ordered(parts) {
    const files = this.manifest.files;
    return [...parts].sort((a,b) => files[NATIONAL+a.path].chunkId.localeCompare(files[NATIONAL+b.path].chunkId));
  }
}

export class RegionOutput {
  constructor(root, id) {
    this.root = root;
    this.id = id;
    this.files = {};
    this.blocks = new Map();
    this.pendingDistricts = [];
    this.pendingDistrictBytes = 0;
  }
  block(bytes) {
    const compressed = isGzip(bytes) ? bytes : gzipSync(bytes, { level: 7 });
    const id = sha(compressed);
    if (!this.blocks.has(id)) {
      const name = 'chunks/' + id + '.gz';
      const target = path.join(this.root, name);
      if (!fs.existsSync(target)) save(target, compressed);
      else assert.equal(sha(fs.readFileSync(target)), id);
      this.blocks.set(id, { id, url: '../' + name, bytes: compressed.length, sha256: id });
    }
    return id;
  }
  raw(name, bytes) {
    assert.ok(!this.files[name], 'Duplicate output ' + name);
    this.files[name] = { chunkId: this.block(bytes) };
  }
  json(name, value) { this.raw(NATIONAL + name, pack(value)); }
  group(entries, maximumBytes = Infinity) {
    if (!entries.length) return;
    if (entries.length === 1) return this.raw(entries[0][0], entries[0][1]);
    const values = Object.fromEntries(entries.map(([name,bytes]) => [name, JSON.parse(unzip(bytes))]));
    const compressed = gzipSync(pack(values),{level:7});
    if (compressed.length > maximumBytes) {
      const half = Math.ceil(entries.length / 2);
      this.group(entries.slice(0,half),maximumBytes);
      this.group(entries.slice(half),maximumBytes);
      return;
    }
    const chunkId = this.block(compressed);
    for (const [member] of entries) {
      assert.ok(!this.files[member], 'Duplicate member ' + member);
      this.files[member] = { chunkId, member };
    }
  }
  flushDistricts() {
    this.group(this.pendingDistricts,districtMaximumBytes);
    this.pendingDistricts = [];
    this.pendingDistrictBytes = 0;
  }
  district(_code, name, bytes) {
    const compressed = isGzip(bytes) ? bytes : gzipSync(bytes,{level:7});
    if (this.pendingDistrictBytes + compressed.length > districtMaximumBytes) this.flushDistricts();
    if (compressed.length >= districtTargetBytes) return this.raw(name, compressed);
    this.pendingDistricts.push([name, bytes]);
    this.pendingDistrictBytes += compressed.length;
    if (this.pendingDistrictBytes >= districtTargetBytes) this.flushDistricts();
  }
  finish(old, listing, fragment, updated) {
    this.flushDistricts();
    const chunks = [...this.blocks.values()].sort((a,b) => a.id.localeCompare(b.id));
    const files = Object.fromEntries(Object.entries(this.files).sort(([a],[b]) => a.localeCompare(b)));
    const manifest = { schemaVersion: 2, id: this.id, version: updated.version, regionCodes: listing.regionCodes,
      dependencies: listing.dependencies, ...(listing.optionalFor && {optionalFor:listing.optionalFor}),
      chunks, files, nationalManifestFragment: fragment, coverage: updated.coverage || old.coverage,
      source: old.source, updatedAt: updated.updatedAt, notice: updated.notice, changelog: updated.changelog };
    manifest.contentSha256 = sha(pack(manifest));
    const raw = pack(manifest), digest = sha(raw), manifestUrl = 'manifests/' + digest + '.json';
    save(path.join(this.root, manifestUrl), raw);
    const ownDownloadBytes = chunks.reduce((sum,c) => sum+c.bytes, 0);
    return { id: this.id, name: listing.name, regionCodes: manifest.regionCodes, dependencies: manifest.dependencies,
      ...(listing.optionalFor && {optionalFor:listing.optionalFor}), version: manifest.version, manifestUrl,
      manifestSha256: digest, contentSha256: manifest.contentSha256, coverage: manifest.coverage,
      updatedAt: manifest.updatedAt, notice: manifest.notice, changelog: manifest.changelog,
      chunks: chunks.map(({sha256,bytes})=>({sha256,bytes})), ownDownloadBytes };
  }
}
