import { packBase64 } from './region-pack-resources.js';
import { publicDiagnosticValue } from './text-utils.js';

// HM-OFFLINE-WORKS · Load published works without the authoring tools.
const decoder = new TextDecoder();

// --- Pure JS CRC32 ---
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

// LJ-3.1-ZIP: early Node 20 provides web streams without raw DEFLATE.
function rawZipStream(Stream) {
  if (typeof Stream !== 'function') return null;
  try {
    return new Stream('deflate-raw');
  } catch (error) {
    if (!globalThis.process?.versions?.node) throw error;
    return null;
  }
}

async function inflateRawBytes(bytes) {
  const stream = rawZipStream(globalThis.DecompressionStream);
  if (stream) {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  }
  const { inflateRawSync } = await import('node:zlib');
  return new Uint8Array(inflateRawSync(bytes));
}

/**
 * Extracts a standard PKZIP archive into a `Map<string, Uint8Array>`.
 */
export async function extractZipEntries(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.byteLength < 22) throw new Error('压缩包体积过小，不是有效的 ZIP 文件。');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  let eocdOffset = -1;
  const minSearch = Math.max(0, bytes.byteLength - 65557);
  for (let p = bytes.byteLength - 22; p >= minSearch; p--) {
    if (view.getUint32(p, true) === 0x06054b50) {
      eocdOffset = p;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('未找到 ZIP 目录尾标，请确认文件未损坏。');

  const entryCount = view.getUint16(eocdOffset + 10, true);
  let cdPos = view.getUint32(eocdOffset + 16, true);
  const files = new Map();

  for (let i = 0; i < entryCount; i++) {
    if (cdPos + 46 > bytes.byteLength || view.getUint32(cdPos, true) !== 0x02014b50) {
      throw new Error('ZIP 中央目录损坏。');
    }
    const method = view.getUint16(cdPos + 10, true);
    const expectedCrc = view.getUint32(cdPos + 16, true);
    const compSize = view.getUint32(cdPos + 20, true);
    const uncompSize = view.getUint32(cdPos + 24, true);
    const nameLen = view.getUint16(cdPos + 28, true);
    const extraLen = view.getUint16(cdPos + 30, true);
    const commentLen = view.getUint16(cdPos + 32, true);
    const localOffset = view.getUint32(cdPos + 42, true);
    const name = decoder.decode(bytes.subarray(cdPos + 46, cdPos + 46 + nameLen));
    cdPos += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue;
    if (localOffset + 30 > bytes.byteLength || view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error(`ZIP 条目头损坏：${name}`);
    }
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compSize);

    let content;
    if (method === 0) content = new Uint8Array(rawSlice);
    else if (method === 8) content = await inflateRawBytes(rawSlice);
    else throw new Error(`不支持的 ZIP 压缩算法 (${method})：${name}`);

    if (content.byteLength !== uncompSize || crc32(content) !== expectedCrc) {
      throw new Error(`ZIP 文件校验失败：${name}`);
    }
    files.set(name, content);
  }
  return files;
}

export async function readWorkZipBundle(zipInput) {
  const entries = await extractZipEntries(zipInput);
  const readJson = name => {
    const raw = entries.get(name);
    if (!raw) return null;
    try {
      return publicDiagnosticValue(JSON.parse(decoder.decode(raw).replace(/^\uFEFF/u, '')));
    } catch {
      throw new Error(`压缩包内的 ${name} 不是有效的 JSON。`);
    }
  };

  const collection = readJson('collection.json');
  const mapFile = readJson('map.json');
  const placesFile = readJson('places.json');
  const materialsFile = readJson('materials.json');
  const creditsManifest = readJson('credits.json');

  if (!placesFile && !mapFile) {
    // Fallback: scan any top-level .json in the zip
    for (const [name, bytes] of entries) {
      if (!name.endsWith('.json')) continue;
      const parsed = publicDiagnosticValue(JSON.parse(decoder.decode(bytes).replace(/^\uFEFF/u, '')));
      if (parsed?.format === 'living-japan-author-places') {
        return { collection: null, mapFile: null, placesFile: parsed, materialsFile: null, creditsManifest: null, submapFiles: new Map() };
      }
      if (parsed?.format === 'living-japan-map') {
        return { collection: null, mapFile: parsed, placesFile: null, materialsFile: null, creditsManifest: null, submapFiles: new Map() };
      }
    }
    throw new Error('压缩包中未找到可识别的 活点地图 作品文件（places.json 或 map.json）。');
  }

  const submapFiles = new Map();
  for (const [name, bytes] of entries) {
    if (name.startsWith('submaps/') && name.endsWith('.webp')) {
      submapFiles.set(name, bytes);
    }
  }

  // Hydrate subMapImage data URLs from binary submaps/*.webp if needed
  if (placesFile?.places?.length && creditsManifest?.submaps?.length) {
    const byPlace = new Map(creditsManifest.submaps.filter(s => s.placeId && s.file).map(s => [s.placeId, s.file]));
    for (const p of placesFile.places) {
      const rel = byPlace.get(p.id);
      if (rel && submapFiles.has(rel) && (!p.subMapImage || !p.subMapImage.startsWith('data:'))) {
        p.subMapImage = `data:image/webp;base64,${packBase64(submapFiles.get(rel))}`;
      }
    }
  }

  return {
    collection,
    mapFile,
    placesFile,
    materialsFile,
    creditsManifest,
    submapFiles,
  };
}
