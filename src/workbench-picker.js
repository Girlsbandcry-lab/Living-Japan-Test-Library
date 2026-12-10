// Phase 2 Author Workbench · 4-Channel Read-Only Source Picker & Independent Copy Engine
// Channels:
// 1. official-mat: baseline.data + BUILTIN_METRO_TN_FRAGMENTS + data/materials/*.json (TN / IN / EX / EV)
// 2. region-poi: living-japan-region-packs.json (including UNENABLED installed packs via temporary createPackResourceFetcher, 0 global state mutation!) + bundled metro places + 19 built-in boards
// 3. author-work: localWorks.list() + sharedMaterials.list() (external installed works)
// 4. personal-save: memory read-only workshop.listPersonal() + userStore customSlots / personal materials
import { BUILTIN_METRO_TN_FRAGMENTS } from './builtin-metro-tn-materials.js';
import { spatialMaterialRelease } from './spatial-material-source.js';
import { BOARD_DEFINITIONS, JAPAN_BOARD_ID, loadBoardDefinition } from './boards.js';
import { createPackResourceFetcher } from './region-pack-resources.js';
import { decodePlaceRows, placeRevisions, revisedTableRows } from './regional-place-codec.js';
import { createRegionalPlaceStore } from './regional-place-store.js';
import { createTextResources } from './text-resources.js';
import { reserveWorkPlaceId, reserveWorkExclusiveId } from './place-numbers.js';
import { pointTypeIndex } from './metro-point-categories.js';
import { reconcileCanonicalPlaceTaxonomy } from './place-taxonomy-v3.js';
import { formatConditionSummary, cleanLabelField, cleanProseBody, workbenchEnvironmentDirectory,workbenchFragmentMetadata } from './workbench-protocol.js';
import { spatialLayer, workbenchSpatialDescriptor } from './workbench-spatial-categories.js';
import { materialPackageId } from './material-library.js';
import {isEnvironmentLayer,isStandingBody} from './environment-standing-body.js';

const PERSONAL_PLACE_RE = /^[U-Z][0-9A-Z]{4}$/u;

const OFFICIAL_MATERIAL_FILES = [
  { id: 'off-in-venues', file: 'japan-venues-gemini-v2.json', fallbackTitle: '官方场馆与店铺通用库（IN）', layer: 'IN' },
  { id: 'off-ex-outdoor', file: 'japan-outdoor-gemini-v2.json', fallbackTitle: '官方街区与户外通用库（EX）', layer: 'EX' },
  { id: 'off-ev-events', file: 'japan-ev-SDQ20261126.4.json', fallbackTitle: '日本岁时节庆与活动库（EV）', layer: 'EV' },
];

const TN_GROUP_LABELS = {
  surface: '地表与路面状态',
  seasonal: '四季换季与起居日常',
  sky: '天色、云层与光线',
  air: '体感温度、湿度与风感',
  precip: '降雨、降雪与天气过程',
  plants: '街树、草木与花期物候',
  sound: '虫鸣鸟叫与户外环境声',
  crowd: '街头衣着与行人雨具状态',
};

function tnBranchKey(categoryId = '') {
  const parts = String(categoryId).split('.');
  return parts[1] || 'general';
}

function tnBranchTitle(key, sampleTitle = '') {
  if (TN_GROUP_LABELS[key]) return `天气与四季 · ${TN_GROUP_LABELS[key]}`;
  const head = String(sampleTitle).split('·')[0].trim();
  return head ? `天气与四季 · ${head}` : `天气与四季 · ${key}`;
}

function buildCategoryPathMap(categories = []) {
  const byId = new Map(Object.values(categories || {}).map(c => [c.id, c]));
  const rowsOf = id => {
    const path = [];
    const seen = new Set();
    let cur = byId.get(id);
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      path.unshift(cur);
      cur = cur.parentId ? byId.get(cur.parentId) : null;
    }
    return path;
  };
  return { byId, rowsOf, pathOf:id => rowsOf(id).map(row => row.name).join(' / ') };
}

// LJ-QUEUE-2-PICKER: a picked spatial text carries just its own source fields and directory paths.
function sourceFields(fragment, categories, regions, {draft = false, layer} = {}) {
  const categoryPath = categories.rowsOf(fragment.categoryId);
  const channel=categoryPath.at(-1)?.layer || layer;
  const standing=isEnvironmentLayer(channel) && isStandingBody(fragment);
  const environmental=isEnvironmentLayer(channel) && (standing || fragment.adultOnly || fragment.typeId || fragment.eventPreview || categoryPath.some(row=>row.wakeMode || row.regionWakeModes || row.semanticEmission || row.adultOnly));
  if (!spatialLayer(channel) && !environmental) return null;
  const regionIds=[fragment.regionId,...categoryPath.flatMap(row=>Object.keys(row.regionWakeModes || {}))];
  const regionPath=[...new Map(regionIds.flatMap(id=>regions.rowsOf(id)).map(row=>[row.id,row])).values()];
  const fields = {categoryPath:categoryPath.map(environmental ? workbenchEnvironmentDirectory : workbenchSpatialDescriptor),metadata:workbenchFragmentMetadata(fragment)};
  if (categoryPath.length) fields.categoryId = fragment.categoryId;
  if (fragment.regionId) fields.regionId = fragment.regionId;
  if (regionPath.length) fields.regionPath = regionPath.map(({id,name,parentId,prefectureCodes,realmOverride}) =>
    ({id,name,...(parentId && {parentId}),...(prefectureCodes && {prefectureCodes:[...prefectureCodes]}),
      ...(realmOverride && {realmOverride:structuredClone(realmOverride)})}));
  if (!draft || fragment.conditions !== undefined) fields.conditions = structuredClone(fragment.conditions || {});
  if (standing) fields.metadata.standingBody=true;
  else if (spatialLayer(channel) && (!draft || fragment.ownBody !== undefined)) fields.ownBody = fragment.ownBody === true;
  return fields;
}

/**
 * Builds an isolated, strictly read-only pack snapshot from `living-japan-region-packs.json`
 * for ANY installed pack (even when `enabled === false`), never mutating user settings.
 */
export function buildReadOnlyRegionPackSnapshot(registry, targetPackId) {
  const manifests = [];
  const files = {};
  const chunks = {};
  const visited = new Set();

  function includePack(id) {
    if (visited.has(id)) return;
    const installed = registry?.packages?.[id]?.installed;
    const manifest = installed?.manifest;
    if (!manifest || manifest.schemaVersion !== 2) return;
    visited.add(id);
    for (const dep of manifest.dependencies || []) includePack(dep);
    manifests.push(structuredClone(manifest));
    const byChunkId = new Map((manifest.chunks || []).map(c => [c.id, c]));
    for (const chunk of manifest.chunks || []) {
      const stored = registry.chunks?.[chunk.sha256];
      chunks[chunk.sha256] = stored ? structuredClone(stored) : { url: chunk.url, bytes: chunk.bytes };
    }
    for (const [path, file] of Object.entries(manifest.files || {})) {
      const chunk = byChunkId.get(file.chunkId);
      if (!chunk) continue;
      const stored = registry.chunks?.[chunk.sha256];
      files[path] = {
        ...file,
        chunkId: chunk.sha256,
        url: stored?.url || chunk.url,
      };
    }
  }

  includePack(targetPackId);
  return {
    schemaVersion: 2,
    manifests,
    files,
    chunks,
    activePackIds: [...visited],
  };
}

function normalizeExclusiveForPicker(ex) {
  return {
    title: cleanLabelField(ex.title) || '专属场景',
    cond: formatConditionSummary(ex.conditions, ex.cond || ''),
    conditions: ex.conditions ? structuredClone(ex.conditions) : {},
    activationKeywords: Array.isArray(ex.activationKeywords) ? [...ex.activationKeywords] : [],
    body: cleanProseBody(ex.body || ex.text || ''),
  };
}

function normalizePlaceEntry({
  entryId,
  sourcePlaceId,
  name,
  originalName = '',
  searchAliases = [],
  fullNames = [],
  type = '具名地点',
  summary = '',
  body = '',
  coordinates = null,
  exclusiveEntries = [],
  sourcePackId,
  sourceCredit,
}) {
  const exList = (exclusiveEntries || [])
    .map(normalizeExclusiveForPicker)
    .filter(e => e.body);
  const metaParts = [type || '具名地点'];
  if (exList.length) metaParts.push(`含 ${exList.length} 条专属词条`);
  return {
    id: entryId,
    itemType: 'place',
    sourcePlaceId: sourcePlaceId || '',
    title: cleanLabelField(name) || sourcePlaceId || '未命名地点',
    origName: cleanLabelField(originalName),
    searchAliases: Array.isArray(searchAliases) ? [...searchAliases] : [],
    fullNames: Array.isArray(fullNames) ? [...fullNames] : [],
    kind: type || '具名地点',
    cond: summary || metaParts.join(' · '),
    summary: String(summary || '').trim(),
    body: cleanProseBody(body || ''),
    coordinates: coordinates && Number.isFinite(coordinates.latitude) && Number.isFinite(coordinates.longitude)
      ? { latitude: coordinates.latitude, longitude: coordinates.longitude }
      : null,
    exclusiveEntries: exList,
    sourcePackId,
    sourceCredit,
  };
}

function normalizeMaterialEntry({
  entryId,
  ch = 'TN',
  branch = '',
  title = '',
  cond = '',
  conditions = {},
  source,
  eventVenueNames = [],
  body = '',
  sourcePackId,
  sourceCredit,
}) {
  const layer = ['TN', 'IN', 'EX', 'EV'].includes(ch) ? ch : 'TN';
  const condLabel = cond || formatConditionSummary(conditions);
  return {
    id: entryId,
    itemType: 'material',
    ch: layer,
    branch: cleanLabelField(branch) || `${layer} · 通用词条`,
    title: cleanLabelField(title) || '未命名词条',
    kind: `${layer} 单篇词条`,
    cond: condLabel,
    conditions: conditions ? structuredClone(conditions) : {},
    eventVenueNames: Array.isArray(eventVenueNames) ? [...eventVenueNames] : [],
    summary: condLabel,
    body: spatialLayer(layer) || source ? String(body ?? '') : cleanProseBody(body || ''),
    ...(source && {[spatialLayer(layer) ? 'spatial' : 'environment']:source}),
    sourcePackId,
    sourceCredit,
  };
}

export function createWorkbenchSourcePicker({
  baseUrl = typeof location !== 'undefined' ? location.href : 'http://127.0.0.1/',
  fetcher = globalThis.fetch,
  baseline = null,
  sharedMaterialTransportFor = null,
  localWorks = null,
  sharedMaterials = null,
  workshop = null,
  store = null,
  readPersonalLibrary = () => baseline?.data?.materialLibrary,
} = {}) {
  const rootUrl = new URL('./', baseUrl);
  const packMetaById = new Map();
  const packEntriesCache = new Map();
  const packLoaders = new Map();
  let initialized = false;

  async function readJsonUrl(relPath) {
    const res = await fetcher(new URL(relPath, rootUrl));
    if (!res.ok) throw new Error(`读取 ${relPath} 失败 (${res.status})`);
    return res.json();
  }

  async function readRegionRegistry() {
    if (sharedMaterialTransportFor) {
      try {
        const reg = await sharedMaterialTransportFor('living-japan-region-packs.json').read();
        if (reg && typeof reg === 'object') return reg;
      } catch {}
    }
    try {
      const res = await fetcher('/user/files/living-japan-region-packs.json', { cache: 'no-store' });
      if (res.ok) return await res.json();
    } catch {}
    return null;
  }

  function registerPack(pack, loader) {
    packMetaById.set(pack.id, pack);
    packLoaders.set(pack.id, loader);
  }

  async function discoverPacks() {
    packMetaById.clear();
    packLoaders.clear();

    // =========================================================================
    // Channel 1: ① 官方通用词条库 (official-mat)
    // =========================================================================
    const tnByGroup = new Map();
    for (const frag of BUILTIN_METRO_TN_FRAGMENTS || []) {
      const key = tnBranchKey(frag.categoryId);
      if (!tnByGroup.has(key)) tnByGroup.set(key, []);
      tnByGroup.get(key).push(frag);
    }
    for (const [key, list] of tnByGroup) {
      const packId = `off-tn-${key}`;
      const title = tnBranchTitle(key, list[0]?.title);
      const credit = `官方通用词条库 · ${title}`;
      registerPack({
        id: packId,
        category: 'official-mat',
        title,
        badge: `TN 天气与四季 · ${list.length} 篇`,
        sourceCredit: credit,
        countHint: list.length,
      }, async () => list.map(frag => normalizeMaterialEntry({
        entryId: `${packId}:${frag.id}`,
        ch: 'TN',
        branch: title,
        title: frag.title,
        conditions: frag.conditions,
        body: frag.body,
        sourcePackId: packId,
        sourceCredit: credit,
      })));
    }

    for (const spec of OFFICIAL_MATERIAL_FILES) {
      const packId = spec.id;
      registerPack({
        id: packId,
        category: 'official-mat',
        title: spec.fallbackTitle,
        badge: `${spec.layer} 官方词条库 · 按需读取`,
        sourceCredit: `官方通用词条库 · ${spec.fallbackTitle}`,
        countHint: null,
      }, async () => {
        let data = null;
        try {
          data = spatialMaterialRelease(await readJsonUrl(`data/materials/${spec.file}`));
        } catch {
          return [];
        }
        const categories = buildCategoryPathMap(data.categories);
        const regions = buildCategoryPathMap(data.regions);
        const credit = `官方通用词条库 · ${data.title || spec.fallbackTitle}`;
        const meta = packMetaById.get(packId);
        if (meta && data.title) {
          meta.title = data.title;
          meta.sourceCredit = credit;
          meta.badge = `${spec.layer} 官方库 · ${(data.fragments || []).length} 篇`;
        }
        return (data.fragments || []).map(frag => {
          const cat = categories.byId.get(frag.categoryId);
          const layer = cat?.layer || spec.layer;
          const branch = categories.pathOf(frag.categoryId) || `${layer} · 官方通用`;
          return normalizeMaterialEntry({
            entryId: `${packId}:${frag.id}`,
            ch: layer,
            branch,
            title: frag.title,
            conditions: frag.conditions,
            source:sourceFields(frag,categories,regions),
            eventVenueNames: frag.eventPreview?.placeNames || [],
            body: frag.body,
            sourcePackId: packId,
            sourceCredit: credit,
          });
        });
      });
    }

    // Current board baseline materialLibrary (if non-Japan or custom baseline)
    const baseMatLib = baseline?.data?.materialLibrary;
    if (baseMatLib?.fragments && Object.keys(baseMatLib.fragments).length) {
      const frags = Object.values(baseMatLib.fragments).filter(f => f && String(f.body || '').trim());
      if (frags.length) {
        const categories = buildCategoryPathMap(baseMatLib.categories);
        const regions = buildCategoryPathMap(baseMatLib.regions);
        const packId = 'off-baseline-mat';
        const boardTitle = baseline?.data?.boardName || '当前底板内置词条';
        const credit = `内置底板词条 · ${boardTitle}`;
        registerPack({
          id: packId,
          category: 'official-mat',
          title: `${boardTitle} · 内置词条库`,
          badge: `底板词条 · ${frags.length} 篇`,
          sourceCredit: credit,
          countHint: frags.length,
        }, async () => frags.map(f => normalizeMaterialEntry({
          entryId: `${packId}:${f.id}`,
          ch: categories.byId.get(f.categoryId)?.layer || f.layer || 'EX',
          branch: categories.pathOf(f.categoryId) || f.categoryName || f.categoryId || '底板通用',
          title: f.title || f.name || f.id,
          conditions: f.conditions,
          source:sourceFields(f,categories,regions,{layer:f.layer}),
          body: f.body,
          sourcePackId: packId,
          sourceCredit: credit,
        })));
      }
    }

    // =========================================================================
    // Channel 2: ② 已装地区资料包（含未启用包！）+ 首都圈精修点位 + 19 内置板块
    // =========================================================================
    registerPack({
      id: 'reg-bundled-metro-places',
      category: 'region-poi',
      title: '首都圈精修地点与专属词条库（官方内置）',
      badge: '日本首都圈 · 精修全文库',
      sourceCredit: '官方地区资料 · 首都圈精修地点库',
      countHint: null,
    }, async () => {
      try {
        const file = await readJsonUrl('data/materials/japan-metro-places-SDQ20261130-v4.json');
        const credit = `官方地区资料 · ${file.title || '首都圈精修地点库'}`;
        const meta = packMetaById.get('reg-bundled-metro-places');
        if (meta) meta.badge = `日本首都圈 · ${(file.places || []).length} 处有稿地点`;
        return (file.places || []).map(p => normalizePlaceEntry({
          entryId: `reg-metro:${p.id}`,
          sourcePlaceId: p.id,
          name: p.name,
          originalName: p.originalName,
          searchAliases: p.searchAliases,
          fullNames: p.fullNames,
          type: pointTypeIndex(baseline?.data).byId.get(p.typeId)?.name || p.type || '精修地点',
          summary: p.summary || '',
          body: p.body || '',
          coordinates: p.coordinates,
          exclusiveEntries: p.exclusiveEntries,
          sourcePackId: 'reg-bundled-metro-places',
          sourceCredit: credit,
        }));
      } catch {
        return [];
      }
    });

    const registry = await readRegionRegistry();
    if (registry?.packages && typeof registry.packages === 'object') {
      for (const [regPackId, item] of Object.entries(registry.packages)) {
        const manifest = item?.installed?.manifest;
        if (!manifest || manifest.schemaVersion !== 2 || regPackId === 'common' || manifest.internal) continue;
        const isEnabled = Boolean(item.enabled);
        const packName = manifest.name || manifest.nationalManifestFragment?.regions?.map(r => r.name).filter(Boolean).join('·') || regPackId;
        const statusNote = isEnabled ? '已启用' : '已安装·未启用（只读）';
        const uiPackId = `reg-pack-${regPackId}`;
        const credit = `已装地区资料包 · ${packName} (${manifest.version || 'v2'})`;

        registerPack({
          id: uiPackId,
          category: 'region-poi',
          title: `${packName}（${manifest.version || regPackId}）`,
          badge: statusNote,
          enabledState: isEnabled,
          regionPackId: regPackId,
          sourceCredit: credit,
          countHint: null,
        }, async (searchQuery = '') => {
          const snapshot = buildReadOnlyRegionPackSnapshot(registry, regPackId);
          const tempFetcher = createPackResourceFetcher({ snapshot, baseUrl: rootUrl, fetcher });
          const results = [];
          const seenIds = new Set();

          // 1) Check runtime.json if bundled in this pack
          if (snapshot.files['data/runtime/runtime.json']) {
            try {
              const runtime = await tempFetcher.readJson('data/runtime/runtime.json');
              if (runtime?.runtimeTextManifest) {
                const tr = createTextResources({ data: runtime, baseUrl: rootUrl, fetcher: tempFetcher });
                await tr.ensureAllBodies().catch(() => {});
              }
              const byPlacePkg = new Map();
              for (const pkg of runtime?.packages || []) {
                if (pkg.placeId && String(pkg.body || '').trim() && !byPlacePkg.has(pkg.placeId)) {
                  byPlacePkg.set(pkg.placeId, pkg.body);
                }
              }
              for (const rawPl of runtime?.places || []) {
                const pl = reconcileCanonicalPlaceTaxonomy(rawPl);
                const pid = pl.placeId || pl.id;
                if (!pid || seenIds.has(pid)) continue;
                seenIds.add(pid);
                results.push(normalizePlaceEntry({
                  entryId: `${uiPackId}:${pid}`,
                  sourcePlaceId: pid,
                  name: pl.name || pl.label || pid,
                  originalName: pl.originalName || pl.nameJa || '',
                  type: pl.type || '地区点位',
                  summary: pl.summary || runtime?.canonicalPlaceContexts?.rows?.[pid]?.summary || '',
                  body: byPlacePkg.get(pid) || '',
                  coordinates: pl.coordinates,
                  sourcePackId: uiPackId,
                  sourceCredit: credit,
                }));
              }
            } catch {}
          }

          // 2) Check v2 canonicalPlaces.placeTables
          const canonical = manifest.nationalManifestFragment?.canonicalPlaces;
          const tables = canonical?.placeTables || [];
          if (tables.length) {
            try {
              const deltaPaths = canonical.placeDeltaPaths || [];
              const deltaValues = await Promise.all(deltaPaths.map(p => tempFetcher.readJson('data/national/' + p).catch(() => ({}))));
              const updates = placeRevisions(deltaValues);

              let targetTables = tables;
              const trimmedQuery = String(searchQuery || '').trim().toLowerCase();
              if (tables.length > 16 && trimmedQuery && canonical.placeSearchPaths?.length && canonical.placeLocatorPaths?.length) {
                const storeInstance = createRegionalPlaceStore({
                  spec: canonical,
                  read: p => tempFetcher.readJson('data/national/' + p),
                  project: () => null,
                });
                const matchedByTable = await storeInstance.searchIdsByTable(
                  tables.map(t => t.path),
                  row => JSON.stringify(row.fields).toLowerCase().includes(trimmedQuery),
                );
                targetTables = tables.filter(t => (matchedByTable.get(t.path)?.size || 0) > 0).slice(0, 12);
              } else if (tables.length > 16) {
                targetTables = tables.filter(t => !t.reserve).slice(0, 8);
              }

              for (const tbl of targetTables) {
                const rawTable = await tempFetcher.readJson('data/national/' + tbl.path);
                const rows = revisedTableRows(rawTable, tbl, updates);
                for (const rawRow of rows) {
                  if (!rawRow?.id || seenIds.has(rawRow.id)) continue;
                  const row = reconcileCanonicalPlaceTaxonomy(rawRow);
                  if (tables.length > 16 && !trimmedQuery && !row.summary && !row.livingAreaRole) continue;
                  seenIds.add(row.id);
                  results.push(normalizePlaceEntry({
                    entryId: `${uiPackId}:${row.id}`,
                    sourcePlaceId: row.id,
                    name: row.name,
                    originalName: row.originalName || '',
                    searchAliases: row.searchAliases || [],
                    fullNames: row.fullNames || [],
                    type: row.displayType || row.type || '地区点位',
                    summary: row.summary || '',
                    body: row.body || '',
                    coordinates: row.coordinates,
                    sourcePackId: uiPackId,
                    sourceCredit: credit,
                  }));
                  if (results.length >= 400) break;
                }
                if (results.length >= 400) break;
              }
            } catch {}
          }

          // 3) Fallback: custom JSON files inside manifest.files (e.g. light regional packs / unit test packs)
          if (!results.length) {
            for (const path of Object.keys(snapshot.files)) {
              if (!path.endsWith('.json') && !path.endsWith('.json.gz')) continue;
              if (path.includes('locator') || path.includes('search') || path.includes('activation')) continue;
              try {
                const payload = await tempFetcher.readJson(path);
                const list = Array.isArray(payload?.places) ? payload.places : (Array.isArray(payload?.rows) ? decodePlaceRows(payload) : []);
                for (const rawRow of list) {
                  if (!rawRow?.id || seenIds.has(rawRow.id)) continue;
                  const row = reconcileCanonicalPlaceTaxonomy(rawRow);
                  seenIds.add(row.id);
                  results.push(normalizePlaceEntry({
                    entryId: `${uiPackId}:${row.id}`,
                    sourcePlaceId: row.id,
                    name: row.name || row.title || row.id,
                    originalName: row.originalName || '',
                    type: row.type || '地区点位',
                    summary: row.summary || '',
                    body: row.body || '',
                    coordinates: row.coordinates,
                    exclusiveEntries: row.exclusiveEntries,
                    sourcePackId: uiPackId,
                    sourceCredit: credit,
                  }));
                }
              } catch {}
            }
          }

          tempFetcher.clear?.();
          return results;
        });
      }
    }

    // Built-in 19 boards (non-Japan boards have standalone 地区目录.json + 词条清单.json)
    for (const board of BOARD_DEFINITIONS) {
      if (board.id === JAPAN_BOARD_ID) continue;
      const uiPackId = `reg-board-${board.id}`;
      const periodLabel = board.year || board.period || '内置板块';
      const credit = `内置板块公开库 · ${board.name}（${periodLabel}）`;
      registerPack({
        id: uiPackId,
        category: 'region-poi',
        title: `内置板块 · ${board.name}`,
        badge: `${periodLabel} · 公开点位与词条`,
        sourceCredit: credit,
        countHint: null,
      }, async () => {
        try {
          const loaded = await loadBoardDefinition(board.id, rootUrl, fetcher);
          const items = [];
          for (const g of [...(loaded.groups || []), ...(loaded.places || [])]) {
            if (!g?.id || g.id === '00002') continue;
            items.push(normalizePlaceEntry({
              entryId: `${uiPackId}:place:${g.id}`,
              sourcePlaceId: g.id,
              name: g.name,
              originalName: g.originalName || '',
              searchAliases: g.searchAliases || [],
              fullNames: g.fullNames || [],
              type: g.type || (loaded.groups?.includes(g) ? '区域目录' : '板块点位'),
              summary: g.summary || '',
              body: g.body || '',
              coordinates: g.coordinates,
              exclusiveEntries: g.exclusiveEntries,
              sourcePackId: uiPackId,
              sourceCredit: credit,
            }));
          }
          const mats = loaded.materials;
          if (Array.isArray(mats)) {
            for (const m of mats) {
              if (!String(m?.body || '').trim()) continue;
              items.push(normalizeMaterialEntry({
                entryId: `${uiPackId}:mat:${m.id || items.length}`,
                ch: m.layer || m.channel || 'EX',
                branch: `${board.name} / ${m.category || '板块词条'}`,
                title: m.title || m.name || '板块词条',
                conditions: m.conditions,
                body: m.body,
                sourcePackId: uiPackId,
                sourceCredit: credit,
              }));
            }
          } else if (mats?.fragments && typeof mats.fragments === 'object') {
            const catList = Array.isArray(mats.categories) ? mats.categories : Object.values(mats.categories || {});
            const fragList = Array.isArray(mats.fragments) ? mats.fragments : Object.values(mats.fragments || {});
            const categories = buildCategoryPathMap(catList);
            const regions = buildCategoryPathMap(mats.regions);
            for (const f of fragList) {
              if (!String(f?.body || '').trim()) continue;
              const cat = categories.byId.get(f.categoryId);
              items.push(normalizeMaterialEntry({
                entryId: `${uiPackId}:frag:${f.id}`,
                ch: cat?.layer || 'EX',
                branch: categories.pathOf(f.categoryId) || `${board.name} · 通用`,
                title: f.title,
                conditions: f.conditions,
                source:sourceFields(f,categories,regions),
                body: f.body,
                sourcePackId: uiPackId,
                sourceCredit: credit,
              }));
            }
          }
          return items;
        } catch {
          return [];
        }
      });
    }

    // =========================================================================
    // Channel 3: ③ 已装他人作品包 (author-work)
    // =========================================================================
    if (localWorks?.list) {
      try {
        const index = await localWorks.list();
        for (const map of index?.maps || []) {
          for (const work of map.works || []) {
            if (work.bundled) continue;
            const uiPackId = `work-places:${map.mapId}:${work.authorId}:${work.workId}`;
            const title = work.title || work.workId;
            const credit = `外部作品包 · 《${title}》(@${work.authorId}/${work.workId} v${work.version})`;
            registerPack({
              id: uiPackId,
              category: 'author-work',
              title: `《${title}》`,
              badge: `@${work.authorId} · v${work.version} · 地图:${map.mapId}`,
              sourceCredit: credit,
              countHint: work.workPlaceIds?.length || null,
            }, async () => {
              const release = await localWorks.readVersion({
                type: 'places',
                mapId: map.mapId,
                authorId: work.authorId,
                workId: work.workId,
                version: work.version,
              });
              if (!release) return [];
              const entries = [];
              for (const p of release.places || []) {
                let body = p.body || '';
                if (!body && p.authorBodyRef && localWorks.readAuthorBody) {
                  body = await localWorks.readAuthorBody(p.authorBodyRef).catch(() => '');
                }
                entries.push(normalizePlaceEntry({
                  entryId: `${uiPackId}:${p.id}`,
                  sourcePlaceId: p.id,
                  name: p.name || p.id,
                  originalName: p.originalName || '',
                  searchAliases: p.searchAliases || [],
                  fullNames: p.fullNames || [],
                  type: p.type || '作品地点',
                  summary: p.summary || '',
                  body,
                  coordinates: p.coordinates,
                  exclusiveEntries: p.exclusiveEntries || [],
                  sourcePackId: uiPackId,
                  sourceCredit: credit,
                }));
              }
              const categories = buildCategoryPathMap(release.workbenchCategories);
              const regions = buildCategoryPathMap(release.workbenchRegions);
              for (const m of release.workbenchMaterials || []) {
                entries.push(normalizeMaterialEntry({
                  entryId: `${uiPackId}:wbmat:${m.id}`,
                  ch: m.ch,
                  branch: m.branch,
                  title: m.title,
                  cond: m.cond,
                  conditions:m.conditions,
                  source:sourceFields(m,categories,regions,{draft:true,layer:m.ch}),
                  eventVenueNames: m.eventVenueNames,
                  body: m.body,
                  sourcePackId: uiPackId,
                  sourceCredit: credit,
                }));
              }
              return entries;
            });
          }
        }
      } catch {}
    }

    if (sharedMaterials?.list) {
      try {
        const matWorks = sharedMaterials.list() || [];
        for (const mw of matWorks) {
          if (mw.authorId === 'living-japan') continue;
          const uiPackId = `work-mat:${mw.authorId}:${mw.workId}:v${mw.version}`;
          const credit = `外部词条作品 · 《${mw.title || mw.workId}》(@${mw.authorId}/${mw.workId} v${mw.version})`;
          registerPack({
            id: uiPackId,
            category: 'author-work',
            title: `《${mw.title || mw.workId}》（词条包）`,
            badge: `@${mw.authorId} · v${mw.version} · ${(mw.fragments || []).length} 篇`,
            sourceCredit: credit,
            countHint: (mw.fragments || []).length,
          }, async () => {
            const edition = await sharedMaterials.readEdition(mw.key,mw.version);
            if (!edition) return [];
            const categories = buildCategoryPathMap(edition.categories);
            const regions = buildCategoryPathMap(edition.regions);
            return edition.fragments.map(f => {
              const cat = categories.byId.get(f.categoryId);
              return normalizeMaterialEntry({
                entryId: `${uiPackId}:${f.id}`,
                ch: cat?.layer || f.layer || 'IN',
                branch: categories.pathOf(f.categoryId) || cat?.name || f.categoryId || '外部词条',
                title: f.title,
                conditions: f.conditions,
                source:sourceFields(f,categories,regions),
                eventVenueNames:f.eventPreview?.placeNames,
                body:f.body,
                sourcePackId: uiPackId,
                sourceCredit: credit,
              });
            });
          });
        }
      } catch {}
    }

    // =========================================================================
    // Channel 4: ④ 我的个人存档 (personal-save, strictly read-only)
    // =========================================================================
    registerPack({
      id: 'personal-places-pack',
      category: 'personal-save',
      title: '我的自建与改写地点（个人存档）',
      badge: '个人私域存档 · 拷入自动换正式号',
      sourceCredit: '', // Own personal save does not add external credit noise unless desired
      countHint: null,
    }, async () => {
      const items = [];
      if (workshop?.listPersonal) {
        const rows = await workshop.listPersonal();
        for (const row of rows) {
          const f = row.fields || {};
          items.push(normalizePlaceEntry({
            entryId: `personal-place:${row.id}`,
            sourcePlaceId: row.id,
            name: row.name || f.name || row.id,
            originalName: f.originalName || '',
            searchAliases: f.searchAliases || [],
            fullNames: f.fullNames || [],
            type: f.type || (row.custom ? '个人自建地点' : '个人改写地点'),
            summary: f.summary || '',
            body: row.body || '',
            coordinates: f.coordinates || null,
            exclusiveEntries: row.entries || [],
            sourcePackId: 'personal-places-pack',
            sourceCredit: '',
          }));
        }
      } else if (store?.read) {
        const saved = store.read() || {};
        const created = saved.placeEdits?.created || {};
        const overrides = saved.placeEdits?.overrides || {};
        const allIds = new Set([...Object.keys(created), ...Object.keys(overrides), ...Object.keys(saved.placeBodyOverrides || {})]);
        for (const id of allIds) {
          const base = created[id] || overrides[id] || {};
          const body = saved.placeBodyOverrides?.[id]?.main?.body || '';
          const exs = saved.placeExclusiveEntries?.[id] || [];
          items.push(normalizePlaceEntry({
            entryId: `personal-place:${id}`,
            sourcePlaceId: id,
            name: base.name || id,
            originalName: base.originalName || '',
            searchAliases: base.searchAliases || [],
            fullNames: base.fullNames || [],
            type: base.type || (PERSONAL_PLACE_RE.test(id) ? '个人自建地点' : '个人改写地点'),
            summary: base.summary || saved.materialLibrary?.places?.[id]?.summary || '',
            body,
            coordinates: base.coordinates || null,
            exclusiveEntries: exs,
            sourcePackId: 'personal-places-pack',
            sourceCredit: '',
          }));
        }
      }
      return items;
    });

    registerPack({
      id: 'personal-materials-pack',
      category: 'personal-save',
      title: '我的个人通用词条与正文空位',
      badge: '个人私域词条 · 只读拷入',
      sourceCredit: '',
      countHint: null,
    }, async () => {
      const saved = store?.read?.() || {};
      const items = [];
      const live = readPersonalLibrary() || {};
      const personal = saved.materialLibrary || {};
      const categories = buildCategoryPathMap({...personal.categories,...live.categories});
      const regions = buildCategoryPathMap({...personal.regions,...live.regions});
      const overrides = {...saved.livingJapanTextOverrides?.orphans,...saved.livingJapanTextOverrides?.records};
      const fragments = new Map(Object.entries(personal.fragments || {}));
      for (const frag of Object.values(live.fragments || {})) {
        if (fragments.has(frag.id) || Object.hasOwn(overrides,'P/' + materialPackageId(frag.id))) fragments.set(frag.id,frag);
      }
      for (const frag of fragments.values()) {
        if (!frag) continue;
        const body = overrides['P/' + materialPackageId(frag.id)]?.body ?? frag.body;
        if (!body?.trim()) continue;
        const cat = categories.byId.get(frag.categoryId);
        items.push(normalizeMaterialEntry({
          entryId: `personal-frag:${frag.id}`,
          ch: cat?.layer || frag.layer || 'IN',
          branch: categories.pathOf(frag.categoryId) || '个人自建支系',
          title: frag.title || frag.id,
          conditions: frag.conditions,
          source:sourceFields(frag,categories,regions,{layer:frag.layer}),
          body,
          sourcePackId: 'personal-materials-pack',
          sourceCredit: '',
        }));
      }
      for (const slot of Object.values(saved.customSlots || {})) {
        if (!slot || slot.placeEditPrimary || !String(slot.body || '').trim()) continue;
        items.push(normalizeMaterialEntry({
          entryId: `personal-slot:${slot.id}`,
          ch: slot.layer || 'IN',
          branch: '个人自定义正文槽',
          title: slot.title || slot.name || slot.id,
          body: slot.body,
          sourcePackId: 'personal-materials-pack',
          sourceCredit: '',
        }));
      }
      return items;
    });

    initialized = true;
  }

  async function ensureInit() {
    if (!initialized) await discoverPacks();
  }

  async function listPacks(category = null) {
    await ensureInit();
    const all = [...packMetaById.values()];
    return category ? all.filter(p => p.category === category) : all;
  }

  async function loadPackEntries(packId, { searchQuery = '', forceReload = false } = {}) {
    await ensureInit();
    const cacheKey = searchQuery.trim() ? `${packId}::q=${searchQuery.trim().toLowerCase()}` : packId;
    // Personal save packs always read fresh in-memory state so recent edits appear immediately
    const isDynamicPersonal = packId.startsWith('personal-');
    if (!forceReload && !isDynamicPersonal && packEntriesCache.has(cacheKey)) {
      return packEntriesCache.get(cacheKey);
    }
    const loader = packLoaders.get(packId);
    if (!loader) return [];
    const entries = (await loader(searchQuery)).filter(entry=>!entry.environment?.metadata?.standingBody || entry.body.trim());
    if (!isDynamicPersonal) packEntriesCache.set(cacheKey, entries);
    const meta = packMetaById.get(packId);
    if (meta && !searchQuery.trim()) meta.countHint = entries.length;
    return entries;
  }

  /**
   * Returns 0-prose directory titles across all 4 channels for AI Copilot guidance.
   */
  async function listDirectoryTitles() {
    await ensureInit();
    return [...packMetaById.values()].map(p => ({
      id: p.id,
      category: p.category,
      title: p.title,
      badge: p.badge,
    }));
  }

  return {
    refresh: () => { initialized = false; packEntriesCache.clear(); return discoverPacks(); },
    listPacks,
    loadPackEntries,
    listDirectoryTitles,
    getLoadedEntry(entryId) {
      for (const list of packEntriesCache.values()) {
        const hit = list.find(e => e.id === entryId);
        if (hit) return hit;
      }
      return null;
    },
  };
}

/**
 * Copies picked source entries into a Workbench draft as 100% independent copies:
 * - Places receive newly minted `@work:<authorId>/<workId>/p0001` IDs (never leaking `U0000` or colliding with source IDs)
 * - Exclusive slices receive newly minted `@work:<authorId>/<workId>/ex_0001` IDs (never leaking `pex_`)
 * - Materials become independent `workbenchMaterials` entries
 * - Appends deduplicated per-source credits into `draft.credits`
 */
export function copyPickedEntriesToDraft(draft, pickedEntries = [], { targetParentId = null } = {}) {
  if (!draft || typeof draft !== 'object') throw new Error('请先创建或打开一个作品工程。');
  draft.places ||= [];
  draft.workbenchMaterials ||= [];
  draft.credits ||= [];

  const parentNode = targetParentId ? draft.places.find(p => p.id === targetParentId) : null;
  const copiedPlaceIds = [];
  const copiedMaterialIds = [];
  const appendPath = (field,path) => {
    if (!path?.length) return;
    const directory = draft[field] ||= [];
    for (const row of path) if (!directory.some(existing=>existing.id===row.id)) directory.push(structuredClone(row));
  };

  pickedEntries.forEach((entry, index) => {
    if (!entry) return;
    if (entry.itemType === 'material') {
      const matId = `wbmat_${Date.now().toString(36)}_${draft.workbenchMaterials.length + 1}`;
      const {categoryPath,regionPath,metadata,...fields} = entry.spatial || entry.environment || {};
      appendPath('workbenchCategories',categoryPath);
      appendPath('workbenchRegions',regionPath);
      draft.workbenchMaterials.push({
        id: matId,
        ch: ['TN', 'IN', 'EX', 'EV'].includes(entry.ch) ? entry.ch : 'TN',
        branch: cleanLabelField(entry.branch) || `${entry.ch || 'TN'} · 挑拣副本`,
        title: cleanLabelField(entry.title) || '挑拣词条副本',
        cond: String(entry.cond || '').trim(),
        ...structuredClone(metadata || {}),
        ...structuredClone(fields),
        body: spatialLayer(entry.ch) || entry.environment ? String(entry.body ?? '') : cleanProseBody(entry.body || ''),
        ...(entry.eventVenueNames?.length ? { eventVenueNames: [...entry.eventVenueNames] } : {}),
      });
      copiedMaterialIds.push(matId);
    } else {
      const newPlaceId = reserveWorkPlaceId(draft);
      const exclusives = (entry.exclusiveEntries || [])
        .filter(ex => String(ex.body || ex.text || '').trim())
        .map(ex => ({
          id: reserveWorkExclusiveId(draft),
          title: cleanLabelField(ex.title) || '专属场景',
          enabled: true,
          ...(ex.conditions && Object.keys(ex.conditions).length ? { conditions: structuredClone(ex.conditions) } : {}),
          ...(ex.activationKeywords?.length ? { activationKeywords: [...ex.activationKeywords] } : {}),
          body: cleanProseBody(ex.body || ex.text || ''),
        }));

      const u = Number(Math.min(0.86, 0.22 + (index % 4) * 0.15).toFixed(3));
      const v = Number(Math.min(0.84, 0.24 + Math.floor(index / 4) * 0.14).toFixed(3));
      const isIndoorChild = Boolean(parentNode?.hasSubMap);
      const hasGeo = Boolean(entry.coordinates && Number.isFinite(entry.coordinates.latitude) && Number.isFinite(entry.coordinates.longitude));
      const keepOutdoorGeo = draft.packKind !== 'standalone-board' && (draft.mapId || 'japan') === 'japan' && !isIndoorChild && hasGeo;

      const placeRecord = {
        id: newPlaceId,
        name: cleanLabelField(entry.title || entry.name) || '挑拣地点副本',
        ...(entry.origName ? { originalName: cleanLabelField(entry.origName) } : {}),
        ...(entry.searchAliases?.length ? { searchAliases: [...entry.searchAliases] } : {}),
        ...(entry.fullNames?.length ? { fullNames: [...entry.fullNames] } : {}),
        type: cleanLabelField(entry.kind || entry.type) || '具名地点',
        parentId: parentNode ? parentNode.id : null,
        coordinates: keepOutdoorGeo ? { latitude: entry.coordinates.latitude, longitude: entry.coordinates.longitude } : null,
        subMapPos: { u, v },
        summary: String(entry.summary || '').trim() || (!cleanProseBody(entry.body || '') ? '挑拣副本（请补充一句话简介或正文）' : ''),
        ...(cleanProseBody(entry.body || '') ? { body: cleanProseBody(entry.body) } : {}),
        defaultEnabled: true,
        ...(exclusives.length ? { exclusiveEntries: exclusives } : {}),
      };
      draft.places.push(placeRecord);
      copiedPlaceIds.push(newPlaceId);
    }

    if (entry.sourceCredit && !draft.credits.includes(entry.sourceCredit)) {
      draft.credits.push(entry.sourceCredit);
    }
  });

  return { copiedPlaceIds, copiedMaterialIds, credits: [...draft.credits] };
}
