import {workbenchConditionSpec} from './workbench-calendar.js';
// Phase 2 Author Workbench · Standard ZIP Packager/Unpacker, Flat ASCII WebP Helper & 4-Gate Preflight
import { packSha256, packBase64 } from './region-pack-resources.js';
import { publicDiagnosticValue } from './sub-api-text.js';
import { validateContentFile } from './content-file.js';
import { readPackAttributes } from './work-pack-attributes.js';
import {realmOfWork} from './world-calendar.js';
import { validateComponentFile } from './portable-components.js';
import { isOfficialPlaceNumber, isWorkPlaceId, isWorkExclusiveId } from './place-numbers.js';
import { parseHumanConditionText, cleanLabelField, cleanProseBody, splitMultiValues, workbenchItemAnnotations, workbenchFragmentMetadata } from './workbench-protocol.js';
import { boardContainerLevel, boardContainerLabel, boardContainerTypeError } from './board-region-containers.js';
import { workbenchMapId, workbenchSpatialTree, workbenchSpatialDescriptor } from './workbench-spatial-categories.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const PERSONAL_PLACE_RE = /^[U-Z][0-9A-Z]{4}$/u;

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

async function deflateRawBytes(bytes) {
  const stream = rawZipStream(globalThis.CompressionStream);
  if (stream) {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  }
  const { deflateRawSync } = await import('node:zlib');
  return new Uint8Array(deflateRawSync(bytes));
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
 * Creates a standard PKZIP Uint8Array from `[{ name: string, data: string | Uint8Array, compress?: boolean }]`.
 */
export async function createZipBytes(entries) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(String(entry.name).replace(/^\/+/u, ''));
    const raw = typeof entry.data === 'string' ? encoder.encode(entry.data) : new Uint8Array(entry.data);
    const uncompressedSize = raw.byteLength;
    const sum = crc32(raw);

    const shouldCompress = entry.compress !== false && raw.byteLength > 96 && !/\.webp$/iu.test(entry.name);
    let payload = raw;
    let method = 0;
    if (shouldCompress) {
      const compressed = await deflateRawBytes(raw);
      if (compressed.byteLength < raw.byteLength) {
        payload = compressed;
        method = 8;
      }
    }

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, method, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x21, true);
    lv.setUint32(14, sum, true);
    lv.setUint32(18, payload.byteLength, true);
    lv.setUint32(22, uncompressedSize, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x21, true);
    cv.setUint32(16, sum, true);
    cv.setUint32(20, payload.byteLength, true);
    cv.setUint32(24, uncompressedSize, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    localChunks.push(localHeader, payload);
    centralChunks.push(centralHeader);
    offset += localHeader.byteLength + payload.byteLength;
  }

  const centralSize = centralChunks.reduce((acc, b) => acc + b.byteLength, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const total = offset + centralSize + 22;
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const part of [...localChunks, ...centralChunks, eocd]) {
    out.set(part, cursor);
    cursor += part.byteLength;
  }
  return out;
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

export function sanitizeAsciiSlug(raw, fallback = 'sheet') {
  const slug = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/gu, '-')
    .replace(/^[^a-z0-9]+|-+$/gu, '')
    .slice(0, 24)
    .replace(/-+$/gu, '');
  return slug || fallback;
}

export async function buildFlatWebpFilename({ authorId, workId, bytes }) {
  const digest = (await packSha256(bytes)).slice(0, 10);
  const a = sanitizeAsciiSlug(authorId, 'author');
  const w = sanitizeAsciiSlug(workId, 'work');
  const filename = `lj-submap-${a}-${w}-${digest}.webp`;
  if (!/^[a-zA-Z0-9_\-.]+$/u.test(filename)) {
    throw new Error('生成的底图文件名不符合纯英文数字规范');
  }
  return filename;
}

/**
 * Converts an uploaded File/Blob in browser into WebP bytes + dataURL and uploads to SillyTavern `/api/files/upload`
 * with a pure ASCII flat filename (`^[a-zA-Z0-9_\-.]+$`), preventing Chinese path 400 errors.
 */
export async function convertAndUploadSubmapWebp(file, { authorId, workId, context, fetcher = globalThis.fetch } = {}) {
  let webpBytes;
  if (file.type === 'image/webp' && typeof file.arrayBuffer === 'function') {
    webpBytes = new Uint8Array(await file.arrayBuffer());
  } else if (typeof document !== 'undefined') {
    const source = URL.createObjectURL(file);
    const bitmap = new Image();
    bitmap.src = source;
    try {
      await bitmap.decode();
    } finally {
      URL.revokeObjectURL(source);
    }
    const maxDim = 2048;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width || 1, bitmap.height || 1));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(b => (b ? resolve(b) : reject(new Error('WebP 转换失败'))), 'image/webp', 0.90);
    });
    webpBytes = new Uint8Array(await blob.arrayBuffer());
  } else {
    throw new Error('无法读取上传的图片文件');
  }

  const filename = await buildFlatWebpFilename({ authorId, workId, bytes: webpBytes });
  const base64 = packBase64(webpBytes);
  const dataUrl = `data:image/webp;base64,${base64}`;
  let uploadedUrl = dataUrl;

  if (fetcher && context?.getRequestHeaders) {
    try {
      const response = await fetcher('/api/files/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...context.getRequestHeaders() },
        body: JSON.stringify({ name: filename, data: base64 }),
      });
      if (response.ok) {
        const result = await response.json().catch(() => null);
        uploadedUrl = result?.path || `/user/files/${filename}`;
      }
    } catch {
      // Offline preview fallback uses dataUrl seamlessly while preserving ASCII filename for ZIP export
    }
  }
  return { filename, url: uploadedUrl, dataUrl, bytes: webpBytes };
}

function makeDefaultFallbackSheetSvg(title) {
  const safe = String(title || '主舞台平面图').replace(/[<>&"]/gu, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800" viewBox="0 0 1280 800"><rect width="1280" height="800" fill="#f5f2ea"/><rect x="64" y="56" width="1152" height="688" rx="24" fill="#fbf9f4" stroke="#a3b2c1" stroke-width="3"/><text x="640" y="405" text-anchor="middle" font-size="28" font-family="sans-serif" fill="#263a4d">${safe}</text></svg>`;
  return `data:image/svg+xml;base64,${packBase64(encoder.encode(svg))}`;
}

export function sheetSlugForPlace(place, index = 0) {
  if (isWorkPlaceId(place.id)) {
    const tail = place.id.split('/').pop();
    return `sheet-${sanitizeAsciiSlug(tail, `s${index + 1}`)}`;
  }
  return `sheet-${sanitizeAsciiSlug(place.id, `s${index + 1}`)}`;
}

async function resolveImageToDataUrl(src, fetcher = globalThis.fetch) {
  if (!src) return null;
  if (src.startsWith('data:image/')) return src;
  if (fetcher && (src.startsWith('/user/files/') || src.startsWith('http://') || src.startsWith('https://'))) {
    const res = await fetcher(src);
    if (!res.ok) throw new Error(`无法读取子底图文件：${src} (${res.status})`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const mime = res.headers.get('content-type') || (src.endsWith('.svg') ? 'image/svg+xml' : 'image/webp');
    return `data:${mime.split(';')[0]};base64,${packBase64(bytes)}`;
  }
  return null;
}

function dataUrlToBytes(dataUrl) {
  const idx = String(dataUrl || '').indexOf(',');
  if (idx < 0) return null;
  const header = dataUrl.slice(0, idx);
  const b64 = dataUrl.slice(idx + 1);
  if (typeof Buffer !== 'undefined') return { header, bytes: new Uint8Array(Buffer.from(b64, 'base64')) };
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { header, bytes };
}

/**
 * Converts draft `workbenchMaterials` into a schema-valid `living-japan-materials` v1 object.
 */
export function buildPortableMaterialsFile(draft, effectiveMapId) {
  const items = Array.isArray(draft.workbenchMaterials) ? draft.workbenchMaterials : [];
  if (!items.length && !draft.workbenchCategories?.length && !draft.workbenchRegions?.length) return null;

  const categories = new Map();
  const fragments = [];
  const {categories:sourceCategories,materialIds} = workbenchSpatialTree(draft);
  function includeSpatial(id) {
    if (!id || categories.has(id)) return;
    const row=sourceCategories.get(id);
    if (!row) throw Error('找不到草稿分类：'+id);
    categories.set(id,{...workbenchSpatialDescriptor(row),canonicalId:id});
    includeSpatial(row.parentId);
  }
  for (const row of draft.workbenchCategories || []) {
    if (row.layer==='TN' || row.layer==='EV') categories.set(row.id,structuredClone(row));
    else includeSpatial(row.id);
  }
  const baseCategories = new Set();
  const declaredBases = new Set(items.filter(item=>item.ownBody===true).map(item=>materialIds.get(item)));

  items.forEach((item, index) => {
    const layer = ['TN', 'IN', 'EX', 'EV'].includes(item.ch) ? item.ch : 'TN';
    const branchName = cleanLabelField(item.branch) || `${layer} · 本包通用支系`;
    const catSlug = sanitizeAsciiSlug(branchName, `cat-${index + 1}`);
    const spatialId = materialIds.get(item);
    const environment = layer==='TN' || layer==='EV';
    const standing = environment && (item.standingBody || item.ownBody);
    const sourceId=spatialId || (environment && categories.get(item.categoryId)?.layer===layer && item.categoryId);
    const sourced=Boolean(sourceId || standing);
    const catId = sourceId || `wb.${draft.authorId}.${draft.workId}.${layer.toLowerCase()}.${catSlug}-${index + 1}`;
    // LJ-WB-SPATIAL-ROUNDTRIP: a copied condition object is authoritative over its display text.
    const typed = sourced && item.conditions != null;
    const parsedCond = typed ? {conditions:item.conditions,activationKeywords:[]} : parseHumanConditionText(item.cond || '',workbenchConditionSpec(draft,item.regionId));
    const catRecord = {
      id: catId,
      name: branchName,
      layer,
      ...(parsedCond.activationKeywords.length ? { activationKeywords: parsedCond.activationKeywords } : {}),
    };
    if (spatialId) {
      includeSpatial(spatialId);
      if (parsedCond.activationKeywords.length) {
        const spatial=categories.get(catId);
        spatial.activationKeywords=[...new Set([...(spatial.activationKeywords || []),...parsedCond.activationKeywords])];
      }
    } else if (!sourceId) categories.set(catId, catRecord);

    const fragId = sourced && item.id ? item.id : `wbfrag_${draft.authorId}_${draft.workId}_${String(index + 1).padStart(4, '0')}`;
    const venueNames = splitMultiValues(Array.isArray(item.eventVenueNames) ? item.eventVenueNames.join('、') : item.eventVenueNames);
    const hasDateCond = Boolean(
      parsedCond.conditions.months?.length ||
      parsedCond.conditions.daysOfMonth?.length ||
      parsedCond.conditions.startDate ||
      parsedCond.conditions.monthParts?.length,
    );
    const frag = {
      id: fragId,
      title: cleanLabelField(item.title) || `词条_${index + 1}`,
      ...(sourced ? workbenchFragmentMetadata(item) : workbenchItemAnnotations(item)),
      ...(standing && {standingBody:true}),
      categoryId: catId,
      regionId: sourced && item.regionId || '@any',
      body: sourced ? String(item.body ?? '') : cleanProseBody(item.body),
      ...(Object.keys(parsedCond.conditions).length ? { conditions: parsedCond.conditions } : {}),
      ...(!sourced && layer === 'EV' && hasDateCond && !venueNames.length ? { dateTrigger: true } : {}),
      ...(!sourced && layer === 'EV' && venueNames.length ? { eventPreview: { placeNames: venueNames } } : {}),
    };
    const isBase = item.ownBody ?? (!declaredBases.has(catId) && (!item.cond?.trim() || item.cond.trim()==='全时段'));
    if (spatialId && isBase && !baseCategories.has(catId)) {
      frag.ownBody=true;
      baseCategories.add(catId);
    } else if (spatialId && item.ownBody != null) frag.ownBody=false;
    fragments.push(frag);
  });

  return {
    format: 'living-japan-materials',
    schemaVersion: 1,
    mapId: effectiveMapId,
    authorId: draft.authorId,
    workId: `${draft.workId}-materials`,
    ...((draft.worldCalendar || draft.workbenchRegions?.some(r=>r.realmOverride) || draft.places?.some(p=>p.realmOverride)) &&
      {calendarWorkId:draft.workId}),
    title: `${draft.title} · 通用背景词条`,
    ...(draft.worldCalendar && {worldCalendar:structuredClone(draft.worldCalendar),realmId:realmOfWork(draft)}),
    version: Number(draft.version) || 1,
    categories: [...categories.values()],
    regions: structuredClone(draft.workbenchRegions || []),
    fragments,
    bindings: [],
  };
}

/**
 * Runs the 4 mandatory release preflight checks on a Workbench draft:
 * 1. Empty shell check (distinguishes new @work: places vs sparse official patches!)
 * 2. Zero personal private ID leakage (U0000..ZZZZZ / pex_)
 * 3. Parent chain & sub-map / mother-map coordinate closure
 * 4. Automatic per-source credits summary
 */
export function runWorkbenchPreflight(draft) {
  const gate1Issues = [];
  const gate2Issues = [];
  const gate3Issues = [];

  const places = Array.isArray(draft?.places) ? draft.places : [];
  const materials = Array.isArray(draft?.workbenchMaterials) ? draft.workbenchMaterials : [];
  const withdrawnSet = new Set(draft?.withdrawnPlaceIds || []);
  const placeById = new Map(places.map(p => [p.id, p]));
  const workPrefix = `@work:${draft?.authorId}/${draft?.workId}/`;

  if (!places.length && !withdrawnSet.size && !materials.length && !draft.workbenchCategories?.length && !draft.workbenchRegions?.length) {
    gate1Issues.push('当前作品尚未包含任何地点、撤下记录或通用词条。');
  }

  for (const row of places) {
    const label = row.name || row.id;
    const containerError=boardContainerTypeError(row.typeId,draft);
    if(containerError)gate1Issues.push(label+'：'+containerError);
    const isNewOwned = isWorkPlaceId(row.id) && row.id.startsWith(workPrefix);
    const isOfficialPatch = isOfficialPlaceNumber(row.id);

    // Gate 1: Empty Shell Check (new @work: places vs sparse official patches)
    if (isNewOwned) {
      if (!String(row.name || '').trim()) {
        gate1Issues.push(`新建地点 ${row.id}：缺少表面名`);
      }
      const hasSummary = Boolean(String(row.summary || '').trim());
      const hasBody = Boolean(String(row.body || '').trim());
      const hasExclusives = Boolean(row.exclusiveEntries?.some(e => String(e.body || '').trim()));
      const hasChildren = places.some(ch => ch.parentId === row.id);
      if (!hasSummary && !hasBody && !hasExclusives && !row.parentId && !row.typeId && !hasChildren) {
        gate1Issues.push(`新建地点「${label}」：一句话简介与常驻正文不可同时为空`);
      }
    } else if (isOfficialPatch) {
      const meaningfulKeys = Object.keys(row).filter(k => k !== 'id' && row[k] !== undefined);
      if (!meaningfulKeys.length) {
        gate1Issues.push(`官方点位补丁 ${row.id}：未包含任何实质修改字段`);
      }
      if (typeof row.body === 'string' && !row.body.trim()) {
        gate1Issues.push(`官方点位补丁「${label}」：覆写正文为空白字符串（仅改简介时请留空正文覆写）`);
      }
    }

    for (const ex of row.exclusiveEntries || []) {
      if (!String(ex.title || '').trim() || !String(ex.body || '').trim()) {
        gate1Issues.push(`「${label}」专属词条「${ex.title || ex.id}」：标题或正文为空`);
      }
    }

    // Gate 2: Zero Personal Private ID Leakage
    for (const [fieldName, refId] of [['地点编号', row.id], ['直接上级', row.parentId], ['关联车站', row.mapStationId]]) {
      if (refId && PERSONAL_PLACE_RE.test(refId)) {
        gate2Issues.push(`「${label}」${fieldName}残留个人私域编号 ${refId}`);
      }
    }
    for (const ex of row.exclusiveEntries || []) {
      if (String(ex.id || '').startsWith('pex_') || (ex.id && !isWorkExclusiveId(ex.id))) {
        gate2Issues.push(`「${label}」专属词条「${ex.title || ex.id}」残留个人编号 ${ex.id}`);
      }
    }

    // Gate 3: Parent Chain & Coordinate Closure
    if (row.parentId) {
      if (row.parentId === row.id) {
        gate3Issues.push(`「${label}」：上级不能指向自身`);
      } else if (withdrawnSet.has(row.parentId)) {
        gate3Issues.push(`「${label}」：直接上级 ${row.parentId} 已被撤下隐藏`);
      } else if (isWorkPlaceId(row.parentId) && row.parentId.startsWith(workPrefix) && !placeById.has(row.parentId)) {
        gate3Issues.push(`「${label}」：找不到本包上级节点 ${row.parentId}`);
      }
    }

    if (row.subMapPos) {
      const { u, v } = row.subMapPos;
      if (!Number.isFinite(u) || u < 0 || u > 1 || !Number.isFinite(v) || v < 0 || v > 1) {
        gate3Issues.push(`「${label}」：子底图 0~1 比例坐标超出有效范围`);
      }
    }
    if (draft?.packKind !== 'standalone-board' && (draft?.mapId || 'japan') === 'japan' && row.coordinates) {
      if (!Number.isFinite(row.coordinates.latitude) || !Number.isFinite(row.coordinates.longitude)) {
        gate3Issues.push(`「${label}」：日本主地图落点须为有效经纬度（室内点请挂入子底图容器并清空室外经纬度）`);
      }
    }
  }

  // Cycle check on parent chain
  for (const row of places) {
    const seen = new Set();
    let cur = row.id;
    while (cur && placeById.has(cur)) {
      if (seen.has(cur)) {
        gate3Issues.push(`「${row.name || row.id}」：上下级父链存在循环引用`);
        break;
      }
      seen.add(cur);
      cur = placeById.get(cur).parentId;
    }
  }

  for (const id of withdrawnSet) {
    if (PERSONAL_PLACE_RE.test(id)) gate2Issues.push(`撤下列表残留个人私域编号 ${id}`);
  }

  for (const mat of materials) {
    const optionalBase=mat.ownBody===true || mat.standingBody===true || mat.environmentRole==='base';
    if (!String(mat.title || '').trim() || !optionalBase && !String(mat.body || '').trim()) {
      gate1Issues.push(`本包通用词条「${mat.title || mat.id}」：标题或正文为空`);
    }
  }

  const credits = [...new Set([
    ...(draft?.basedOn ? [`衍生上游作品：《${draft.basedOn.title}》(@${draft.basedOn.authorId}/${draft.basedOn.workId} v${draft.basedOn.version})`] : []),
    ...(Array.isArray(draft?.credits) ? draft.credits.filter(Boolean) : []),
  ])];

  const gates = [
    {
      id: 'empty-shell',
      title: '① 空壳核验（区分新建点位与官方稀疏补丁）',
      ok: gate1Issues.length === 0,
      badge: gate1Issues.length ? `${gate1Issues.length} 处待补` : '✓ 通过',
      issues: gate1Issues,
    },
    {
      id: 'private-id',
      title: '② 私域编号隔离（零 U0000 / pex_ 个人私号残留）',
      ok: gate2Issues.length === 0,
      badge: gate2Issues.length ? `${gate2Issues.length} 处私号` : '✓ 全部规范 @work 号',
      issues: gate2Issues,
    },
    {
      id: 'spatial-closure',
      title: '③ 上下级父链与子底图比例坐标闭合',
      ok: gate3Issues.length === 0,
      badge: gate3Issues.length ? `${gate3Issues.length} 处未闭合` : '✓ 完整闭合',
      issues: gate3Issues,
    },
    {
      id: 'credits',
      title: '④ 逐来源自动致谢登记',
      ok: true,
      badge: credits.length ? `✓ 已登记 ${credits.length} 路来源` : '✓ 纯原创自建',
      issues: [],
      credits,
    },
  ];

  const allIssues = [...gate1Issues, ...gate2Issues, ...gate3Issues];
  return {
    ok: allIssues.length === 0,
    issues: allIssues,
    gates,
    credits,
    stats: {
      placeCount: places.length,
      subMapCount: places.filter(p => p.hasSubMap).length,
      exclusiveCount: places.reduce((acc, p) => acc + (p.exclusiveEntries?.length || 0), 0),
      materialCount: materials.length,
    },
  };
}

/**
 * Packages a validated Workbench draft into a standard `.zip` release bundle ready for download
 * AND 1-click re-import via daily `设置 → 载入文件`.
 */
export async function buildWorkZipBundle(rawDraft, { fetcher = globalThis.fetch, knownBoards } = {}) {
  const draft = publicDiagnosticValue(rawDraft);
  const preflight = runWorkbenchPreflight(draft);
  if (!preflight.ok) {
    throw new Error(preflight.issues.join('\n'));
  }

  const isStandalone = draft.packKind === 'standalone-board';
  const attributes = readPackAttributes(draft);
  const effectiveMapId = workbenchMapId(draft);

  const zipFiles = [];
  const writtenZipSubmaps = new Set();
  const containerZipSubmapPath = new Map();
  const submapManifest = [];
  const sheets = [];
  const containerSheetIds = new Map();

  // Collect sub-map sheets (and main overview sheet for standalone-board when multiple/non-container roots exist)
  const subMapPlaces = draft.places.filter(p => p.hasSubMap);
  const topLevelPlaces = draft.places.filter(p => !p.parentId);
  const needsMainOverviewSheet = isStandalone && (
    !subMapPlaces.length || topLevelPlaces.length > 1 || topLevelPlaces.some(p => !p.hasSubMap)
  );
  if (needsMainOverviewSheet) {
    sheets.push({
      id: 'main',
      name: `${cleanLabelField(draft.title) || '主舞台'} · 总览底图`,
      image: makeDefaultFallbackSheetSvg(draft.title || '主舞台底图'),
    });
  }

  for (let i = 0; i < subMapPlaces.length; i++) {
    const place = subMapPlaces[i];
    const slug = sheetSlugForPlace(place, i);
    containerSheetIds.set(place.id, slug);
    const displayTitle = cleanLabelField(place.subMapTitle) || `${place.name || slug} · 平面图`;
    let dataUrl = await resolveImageToDataUrl(place.subMapImage, fetcher);
    if (!dataUrl) dataUrl = makeDefaultFallbackSheetSvg(displayTitle);

    const decoded = dataUrlToBytes(dataUrl);
    if (decoded && decoded.header.includes('image/webp')) {
      const asciiFile = await buildFlatWebpFilename({
        authorId: draft.authorId,
        workId: draft.workId,
        bytes: decoded.bytes,
      });
      const relZipPath = `submaps/${asciiFile}`;
      if (!writtenZipSubmaps.has(relZipPath)) {
        writtenZipSubmaps.add(relZipPath);
        zipFiles.push({ name: relZipPath, data: decoded.bytes, compress: false });
      }
      containerZipSubmapPath.set(place.id, relZipPath);
      submapManifest.push({ sheetId: slug, placeId: place.id, title: displayTitle, file: relZipPath });
    } else {
      submapManifest.push({ sheetId: slug, placeId: place.id, title: displayTitle, inline: true });
    }
    sheets.push({ id: slug, name: displayTitle, image: dataUrl });
  }

  const defaultSheetId = sheets[0]?.id || 'main';

  // Normalize places for portable authorFileSchema
  const normalizedPlaces = draft.places.map(row => {
    const clean = { ...row };
    if(boardContainerLevel(clean.typeId))clean.type=clean.displayType=boardContainerLabel(clean);
    if (typeof clean.body === 'string' && !clean.body.trim()) delete clean.body;
    if (clean.originalName === '') delete clean.originalName;
    if (typeof clean.type === 'string' && !clean.type.trim()) {
      if (isOfficialPlaceNumber(clean.id)) delete clean.type;
      else clean.type = '具名地点';
    }
    if (typeof clean.name === 'string' && !clean.name.trim()) {
      if (isOfficialPlaceNumber(clean.id)) delete clean.name;
      else clean.name = '未命名地点';
    }
    if (Array.isArray(clean.searchAliases) && !clean.searchAliases.length) delete clean.searchAliases;
    if (Array.isArray(clean.fullNames) && !clean.fullNames.length) delete clean.fullNames;
    if (Array.isArray(clean.exclusiveEntries)) {
      if (!clean.exclusiveEntries.length) {
        delete clean.exclusiveEntries;
      } else {
        clean.exclusiveEntries = clean.exclusiveEntries.map(ex => {
          const entry = {
            id: ex.id,
            title: ex.title,
            body: ex.body,
            ...workbenchItemAnnotations(ex),
          };
          if (typeof ex.enabled === 'boolean') entry.enabled = ex.enabled;
          if (ex.conditions && Object.keys(ex.conditions).length) entry.conditions = ex.conditions;
          if (Array.isArray(ex.activationKeywords) && ex.activationKeywords.length) entry.activationKeywords = ex.activationKeywords;
          if (ex.legacyOfficialEntry) entry.legacyOfficialEntry = ex.legacyOfficialEntry;
          return entry;
        });
      }
    }
    if (containerZipSubmapPath.has(clean.id)) {
      clean.subMapImage = containerZipSubmapPath.get(clean.id);
    }

    if (isStandalone) {
      const parentSheet = clean.parentId && containerSheetIds.get(clean.parentId);
      const explicitSheet = clean.subMapPos?.mapId && sheets.some(s => s.id === clean.subMapPos.mapId) ? clean.subMapPos.mapId : null;
      const targetSheet = parentSheet || explicitSheet || (!clean.parentId && needsMainOverviewSheet ? 'main' : defaultSheetId);
      const u = Number.isFinite(clean.subMapPos?.u) ? clean.subMapPos.u : (Number.isFinite(clean.coordinates?.mapX) ? clean.coordinates.mapX : 0.5);
      const v = Number.isFinite(clean.subMapPos?.v) ? clean.subMapPos.v : (Number.isFinite(clean.coordinates?.mapY) ? clean.coordinates.mapY : 0.5);
      clean.coordinates = { mapId: targetSheet, mapX: u, mapY: v };
    } else if (effectiveMapId === 'japan') {
      // On Japan mother map, indoor child nodes without geographic lat/lng keep coordinates: null + subMapPos
      if (clean.coordinates && (!Number.isFinite(clean.coordinates.latitude) || !Number.isFinite(clean.coordinates.longitude))) {
        clean.coordinates = null;
      }
    }
    return clean;
  });

  let mapFile = null;
  if (isStandalone) {
    mapFile = {
      format: 'living-japan-map',
      schemaVersion: 1,
      packKind: 'standalone-board',
      ...attributes,
      workId: draft.workId,
      mapId: effectiveMapId,
      baseBoardId: 'standalone',
      mapName: draft.title,
      authorId: draft.authorId,
      version: Number(draft.version) || 1,
      places: [],
      sheets,
    };
    const mapCheck = validateContentFile(mapFile, { knownBoards });
    if (!mapCheck.valid) {
      throw new Error('独立板块底图校验未通过：\n' + mapCheck.errors.map(e => `${e.path} ${e.message}`).join('\n'));
    }
  }

  const placesFile = {
    format: 'living-japan-author-places',
    schemaVersion: 2,
    packKind: 'board-addon',
    ...attributes,
    targetBoardId: effectiveMapId,
    mapId: effectiveMapId,
    authorId: draft.authorId,
    workId: draft.workId,
    title: draft.title,
    version: Number(draft.version) || 1,
    ...(draft.lineageId ? { lineageId: draft.lineageId } : {}),
    ...(draft.basedOn ? { basedOn: draft.basedOn } : {}),
    ...(draft.nextPlaceSeq ? { nextPlaceSeq: draft.nextPlaceSeq } : {}),
    ...(draft.nextExclusiveSeq ? { nextExclusiveSeq: draft.nextExclusiveSeq } : {}),
    ...(draft.withdrawnPlaceIds?.length ? { withdrawnPlaceIds: draft.withdrawnPlaceIds } : {}),
    ...(preflight.credits.length ? { credits: preflight.credits } : {}),
    ...(draft.workbenchCategories?.length ? {workbenchCategories:draft.workbenchCategories} : {}),
    ...(draft.workbenchRegions?.length ? {workbenchRegions:draft.workbenchRegions} : {}),
    ...(draft.workbenchMaterials?.length ? {
      workbenchMaterials: draft.workbenchMaterials.map((m, idx) => ({
        ...m,
        title: cleanLabelField(m.title) || `词条_${idx + 1}`,
      })),
    } : {}),
    places: normalizedPlaces,
  };

  const placesCheck = validateContentFile(placesFile, { strictWorkRelease: true });
  if (!placesCheck.valid) {
    throw new Error('地点作品结构校验未通过：\n' + placesCheck.errors.map(e => `${e.path} ${e.message}`).join('\n'));
  }

  const materialsFile = buildPortableMaterialsFile(draft, effectiveMapId);
  if (materialsFile) {
    const matCheck = validateComponentFile(materialsFile);
    if (!matCheck.valid) {
      throw new Error('本包通用词条校验未通过：\n' + matCheck.errors.map(e => `${e.path} ${e.message}`).join('\n'));
    }
  }

  const components = [];
  if (mapFile) {
    components.push({
      type: 'map',
      mapId: effectiveMapId,
      authorId: draft.authorId,
      version: mapFile.version,
      use: 'required',
    });
  }
  components.push({
    type: 'places',
    mapId: effectiveMapId,
    authorId: draft.authorId,
    workId: draft.workId,
    version: placesFile.version,
    use: 'required',
  });
  if (materialsFile) {
    components.push({
      type: 'materials',
      mapId: effectiveMapId,
      authorId: draft.authorId,
      workId: materialsFile.workId,
      version: materialsFile.version,
      use: 'recommended',
    });
  }

  const collectionFile = {
    format: 'living-japan-collection',
    schemaVersion: 1,
    mapId: effectiveMapId,
    authorId: draft.authorId,
    workId: draft.workId,
    title: draft.title,
    version: Number(draft.version) || 1,
    components,
  };
  const colCheck = validateComponentFile(collectionFile);
  if (!colCheck.valid) {
    throw new Error('整合清单校验未通过：\n' + colCheck.errors.map(e => `${e.path} ${e.message}`).join('\n'));
  }

  const creditsManifest = {
    format: 'living-japan-workbench-credits',
    schemaVersion: 1,
    title: draft.title,
    authorId: draft.authorId,
    workId: draft.workId,
    version: Number(draft.version) || 1,
    packKind: isStandalone ? 'standalone-board' : 'board-addon',
    mapId: effectiveMapId,
    exportedAt: new Date().toISOString(),
    credits: preflight.credits,
    submaps: submapManifest,
  };

  zipFiles.unshift(
    { name: 'collection.json', data: JSON.stringify(collectionFile, null, 2) },
    ...(mapFile ? [{ name: 'map.json', data: JSON.stringify(mapFile, null, 2) }] : []),
    { name: 'places.json', data: JSON.stringify(placesFile, null, 2) },
    ...(materialsFile ? [{ name: 'materials.json', data: JSON.stringify(materialsFile, null, 2) }] : []),
    { name: 'credits.json', data: JSON.stringify(creditsManifest, null, 2) },
  );

  const zipBytes = await createZipBytes(zipFiles);
  const safeName = `${draft.authorId}__${draft.workId}_v${placesFile.version}.zip`;
  return {
    filename: safeName,
    zipBytes,
    collectionFile,
    mapFile,
    placesFile,
    materialsFile,
    creditsManifest,
    preflight,
  };
}

/**
 * Unpacks and validates a `.zip` work bundle for `设置 → 载入文件` or Workbench import.
 */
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
