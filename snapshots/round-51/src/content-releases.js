import { packSha256 } from './region-pack-resources.js';

const encoder = new TextEncoder();
const measure = (value) => encoder.encode(JSON.stringify(value));
const hash = (value) => packSha256(measure(value));
const blockLimit = 1024 * 1024;
export function canonicalContent(file) {
  const { places, ...header } = file;
  if (header.sheets) header.sheets = header.sheets.map(({ id, name, image }) => ({ id, name, image }));
  return { ...header, places: [...places].sort((a, b) => a.id.localeCompare(b.id, 'en')) };
}

export function createContentReleases(transportFor) {
  // LJ-CONTENT-BLOCKS-20261119: a release pointer is written after the last verified block.
  const releaseFile = (id) => transportFor('living-japan-author-release-' + id + '.json');
  const blockFile = (id) => transportFor('living-japan-content-block-' + id + '.json');
  async function storageRefs(entry) {
    if (!entry) return [];
    const stored = await releaseFile(entry.hash).read();
    if (stored?.format === 'living-japan-author-body-index') return stored.places.flatMap(row => row.body?.hash || []);
    if (stored?.format === 'living-japan-content-blocks') return [
      ...stored.blocks.map(r => r.hash), ...(stored.header.sheets || []).map(r => r.assetHash).filter(Boolean),
    ];
    return [];
  }
  async function clearRetired({type, hash:id}) {
    if (!/^[a-f0-9]{64}$/.test(id) || !['release','block'].includes(type)) throw new Error('待清理的作者旧件编号无效');
    const storage = type === 'release' ? releaseFile(id) : blockFile(id);
    const marker = { format: 'living-japan-retired-author-data' };
    if ((await storage.read())?.format !== marker.format) await putChecked(storage, marker, await hash(marker));
  }
  async function putChecked(storage, value, expected) {
    await storage.write(value);
    const saved = await storage.read();
    if (saved == null || (await hash(saved)) !== expected) throw new Error('地图或作者文件的写后校验失败');
  }
  // LJ-AUTHOR-PLACE-BODIES: index the selected work by place, sharing identical main text across releases.
  async function planAuthor(file) {
    if (file.format !== 'living-japan-author-places') return null;
    const { places, ...header } = file;
    const bodies = new Map(), byText = new Map(), rows = [];
    for (const row of places) {
      if (typeof row.body !== 'string' || !row.body.length) { rows.push(row); continue; }
      let ref = byText.get(row.body);
      if (!ref) {
        ref = { hash: await hash(row.body), length: row.body.length, hasText: Boolean(row.body.trim()) };
        byText.set(row.body, ref); bodies.set(ref.hash, row.body);
      }
      rows.push({ ...row, body: ref });
    }
    const manifest = { format: 'living-japan-author-body-index', schemaVersion: 1, header, places: rows };
    return { manifest, bodies, indexHash: await hash(manifest) };
  }
  function runtimeWork(manifest) {
    return { ...manifest.header, places: manifest.places.map(row => {
      if (!row.body || typeof row.body !== 'object') return row;
      const { body, ...info } = row;
      if (!/^[a-f0-9]{64}$/.test(body.hash) || !Number.isSafeInteger(body.length) || body.length < 1 || typeof body.hasText !== 'boolean')
        throw new Error('作者地点正文索引无效：' + row.id);
      return { ...info, authorBodyRef: body };
    }) };
  }
  async function readBody(ref) {
    if (!/^[a-f0-9]{64}$/.test(ref?.hash)) throw new Error('作者地点正文索引无效');
    const value = await blockFile(ref.hash).read();
    if (typeof value !== 'string' || value.length !== ref.length || await hash(value) !== ref.hash)
      throw new Error('已安装的作者地点正文校验失败，请重新安装该作品');
    return value;
  }
  async function read(entry, { runtime = false } = {}) {
    if (!entry) return null;
    const raw = await releaseFile(entry.hash).read();
    let value = raw;
    if (raw?.format === 'living-japan-author-body-index') {
      if (raw.schemaVersion !== 1 || !Array.isArray(raw.places) || raw.header?.format !== 'living-japan-author-places' ||
          (entry.indexHash && await hash(raw) !== entry.indexHash)) throw new Error('已安装的作者地点正文目录校验失败');
      if (runtime && entry.indexHash) return runtimeWork(raw);
      const places = [], loaded = new Map();
      for (let i = 0; i < raw.places.length; i += 6) {
        const rows = await Promise.all(raw.places.slice(i, i + 6).map(async row => {
          if (!row.body || typeof row.body !== 'object') return row;
          if (!loaded.has(row.body.hash)) loaded.set(row.body.hash, readBody(row.body));
          return { ...row, body: await loaded.get(row.body.hash) };
        }));
        places.push(...rows);
      }
      value = { ...raw.header, places };
    } else if (raw?.format === 'living-japan-content-blocks') {
      const places = [];
      for (let i = 0; i < raw.blocks.length; i += 6) {
        const batch = await Promise.all(
          raw.blocks.slice(i, i + 6).map(async (ref) => {
            const rows = await blockFile(ref.hash).read();
            if (!Array.isArray(rows) || rows.length !== ref.count || (await hash(rows)) !== ref.hash)
              throw new Error('地图或作者文件的分块校验失败');
            return rows;
          }),
        );
        for (const rows of batch) for (const row of rows) places.push(row);
      }
      const header = { ...raw.header };
      if (header.sheets) {
        header.sheets = await Promise.all(
          header.sheets.map(async ({ assetHash, ...sheet }) => {
            const image = await blockFile(assetHash).read();
            if (typeof image !== 'string' || (await hash(image)) !== assetHash)
              throw new Error('底图图片校验失败');
            return { ...sheet, image };
          }),
        );
      }
      value = { ...header, places };
    }
    if (!value || (await hash(value)) !== entry.hash)
      throw new Error('已安装文件内容校验失败，请重新安装这份文件');
    return value;
  }
  async function save(file, releaseHash, authorPlan) {
    const storage = releaseFile(releaseHash);
    const plan = authorPlan || await planAuthor(file);
    if (plan) {
      for (const [id, value] of plan.bodies) {
        const part = blockFile(id), existing = await part.read();
        if (existing !== value) await putChecked(part, value, id);
      }
      await putChecked(storage, plan.manifest, plan.indexHash);
      return;
    }
    if (!file.sheets?.length && measure(file).length <= blockLimit) {
      await putChecked(storage, file, releaseHash);
      return;
    }
    const { places, ...header } = file,
      blocks = [];
    if (header.sheets) {
      header.sheets = await Promise.all(
        header.sheets.map(async ({ image, ...sheet }) => {
          const id = await hash(image),
            asset = blockFile(id),
            old = await asset.read();
          if (!old || (await hash(old)) !== id) await putChecked(asset, image, id);
          return { ...sheet, assetHash: id };
        }),
      );
    }
    let group = [],
      size = 2,
      prefix;
    async function flush() {
      if (!group.length) return;
      const id = await hash(group),
        part = blockFile(id),
        old = await part.read();
      if (!old || (await hash(old)) !== id) await putChecked(part, group, id);
      blocks.push({ hash: id, count: group.length });
      group = [];
      size = 2;
    }
    for (const row of places) {
      const next = row.id.slice(0, 3),
        bytes = measure(row).length + 1;
      if (prefix !== next || size + bytes > blockLimit) await flush();
      prefix = next;
      group.push(row);
      size += bytes;
    }
    await flush();
    const manifest = { format: 'living-japan-content-blocks', schemaVersion: 1, header, blocks };
    await putChecked(storage, manifest, await hash(manifest));
  }
  return { save, read, hash, planAuthor, runtimeWork, readBody, storageRefs, clearRetired };
}
