import { registryFile } from './distribution.js';
import {materialPickerIdentity,workbenchPickerSubjects} from './workbench-picker-subjects.js';
// Phase 2 Author Workbench · 4-Channel Read-Only Source Picker & Independent Copy Engine
// Channels:
// 1. official-mat: baseline.data + BUILTIN_METRO_TN_FRAGMENTS + data/materials/*.json (TN / IN / EX / EV)
// 2. region-poi: huodian-map-region-packs.json (including UNENABLED installed packs via temporary createPackResourceFetcher, 0 global state mutation!) + bundled metro places + 19 built-in boards
// 3. author-work: localWorks.list() + sharedMaterials.list() (external installed works)
// 4. personal-save: memory read-only workshop.listPersonal() + userStore customSlots / personal materials
import { BUILTIN_MATERIAL_CATEGORIES, MATERIAL_REGIONS } from './material-catalog.js';
import { isOfficialPlaceNumber } from './place-numbers.js';
import { BUILTIN_METRO_TN_FRAGMENTS } from './builtin-metro-tn-materials.js';
import { spatialMaterialRelease } from './spatial-material-source.js';
import { BOARD_DEFINITIONS, JAPAN_BOARD_ID, loadBoardDefinition } from './boards.js';
import { createPackResourceFetcher } from './region-pack-resources.js';
import { decodePlaceRows, placeRevisions, revisedTableRows } from './regional-place-codec.js';
import { indexedWorkbenchPlaces, pickerPage } from './workbench-region-pages.js';
import { prepareSearchFields, matchesPreparedSearchFields, tokenizeSearchQuery } from './search-text.js';
import { createTextResources } from './text-resources.js';
import { reserveWorkPlaceId, reserveWorkExclusiveId } from './place-numbers.js';
import { pointTypeIndex } from './metro-point-categories.js';
import { shortPlaceTypeReferences } from './legacy-spatial-ids.js';
import { formatConditionSummary, cleanLabelField, cleanProseBody, workbenchEnvironmentDirectory,workbenchFragmentMetadata } from './workbench-protocol.js';
import { spatialLayer, workbenchSpatialDescriptor } from './workbench-spatial-categories.js';
import { materialPackageId } from './material-library.js';
import {isEnvironmentLayer,isStandingBody} from './environment-standing-body.js';
import {sourceSubjectRules,subjectRuleKey} from './environment-subject-rules.js';
import {folderScope} from './environment-directory.js';
import {tnWakeMode} from './tn-auto-regional.js';
import {japanEventDefaults,eventArticleBase} from './official-event-conditions.js';
import {remapKeywordSliceIds} from './portable-components.js';

const PERSONAL_PLACE_RE = /^[U-Z][0-9A-Z]{4}$/u;

const OFFICIAL_MATERIAL_FILES = [
  { id: 'off-in-venues', file: 'japan-venues-gemini-v2.json', fallbackTitle: '官方场馆与店铺通用库（IN）', layer: 'IN' },
  { id: 'off-ex-outdoor', file: 'japan-outdoor-gemini-v2.json', fallbackTitle: '官方街区与户外通用库（EX）', layer: 'EX' },
  { id: 'off-ev-events', file: 'japan-ev-SDQ20261126.4.json', fallbackTitle: '日本岁时节庆与活动库（EV）', layer: 'EV' },
];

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
  let categoryPath = categories.rowsOf(fragment.categoryId);
  const channel=categoryPath.at(-1)?.layer || layer;
  const standing=isEnvironmentLayer(channel) && isStandingBody(fragment);
  const environmental=isEnvironmentLayer(channel);
  if (!spatialLayer(channel) && !environmental) return null;
  // 挑入新作按实际所属目录建树，回到顶层的独立条目不再带回旧目录。
  if (environmental && fragment.subjectId && Object.hasOwn(fragment,'subjectParentId')) {
    categoryPath=fragment.subjectParentId ? categories.rowsOf(fragment.subjectParentId) :
      [{id:fragment.subjectId,layer:channel,name:fragment.subjectName || fragment.title,environmentKind:'subject'}];
  }
  const regionIds=[fragment.regionId,...categoryPath.flatMap(row=>[row.authorRegionId,...Object.keys(row.regionWakeModes || {})])];
  const regionPath=[...new Map(regionIds.flatMap(id=>regions.rowsOf(id)).map(row=>[row.id,row])).values()];
  const fields = {categoryPath:categoryPath.map(environmental ? workbenchEnvironmentDirectory : workbenchSpatialDescriptor),metadata:workbenchFragmentMetadata(fragment)};
  if(channel==='TN' && (fragment.keywordSliceIds || categoryPath.some(c=>c.keywordSliceIds))) fields.sourceFragmentId=fragment.id;
  if(channel==='TN' && fragment.builtin && categoryPath.length)fields.categoryPath.at(-1).wakeMode ??= tnWakeMode(categoryPath.at(-1));
  if (categoryPath.length) fields.categoryId = categoryPath.at(-1).id;
  if (fragment.regionId) fields.regionId = fragment.regionId;
  if (regionPath.length) fields.regionPath = regionPath.map(({id,name,parentId,prefectureCodes,realmOverride}) =>
    ({id,name,...(parentId && {parentId}),...(prefectureCodes && {prefectureCodes:[...prefectureCodes]}),
      ...(realmOverride && {realmOverride:structuredClone(realmOverride)})}));
  if (!draft || fragment.conditions !== undefined) fields.conditions = structuredClone(fragment.conditions || {});
  if (standing) fields.metadata.standingBody=true;
  else if (spatialLayer(channel) && (!draft || fragment.ownBody !== undefined)) fields.ownBody = fragment.ownBody === true;
  return fields;
}

function emptyDirectoryEntries(directory,entries,packId,credit,allowed) {
  const occupied=new Set(entries.flatMap(entry=>(entry.environment || entry.spatial)?.categoryPath?.map(row=>row.id) || []));
  const parents=new Set([...directory.byId.values()].map(row=>row.parentId));
  return [...directory.byId.values()].filter(row=>!occupied.has(row.id) && !parents.has(row.id) && (!allowed || allowed.has(row.id))).map(row=>({
    id:packId+':empty:'+row.id,itemType:'material-directory',kind:'空分类',ch:row.layer,title:row.name,sourcePackId:packId,sourceCredit:credit,
    categoryPath:directory.rowsOf(row.id).map(spatialLayer(row.layer)?workbenchSpatialDescriptor:workbenchEnvironmentDirectory),
    summary:directory.pathOf(row.id),searchFields:prepareSearchFields([row.name,directory.pathOf(row.id)]),
  }));
}
const authoredFragment=fragment=>fragment && (fragment.body?.trim() || fragment.environmentRole==='base' || fragment.subjectId || fragment.ownBody && !fragment.id?.startsWith('@own/'));

/**
 * Builds an isolated, strictly read-only pack snapshot from `huodian-map-region-packs.json`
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
    ...Object.fromEntries(['enabled','defaultEnabled','typeId','type','summary','eventPreview','realmId'].filter(key=>ex[key]!=null).map(key=>[key,structuredClone(ex[key])])),
    body: String(ex.body ?? ex.text ?? ''),
  };
}

function normalizePlaceEntry({
  entryId,
  sourcePlaceId,
  sourceRow = {},
  categoryPath,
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
    ...(categoryPath?.length && {categoryPath}),
    parentId:sourceRow.parentId || sourceRow.parents?.[0]?.id || sourceRow.adminNodeId || null,
    fields:{...(sourceRow.typeId || sourceRow.materialTypeId || sourceRow.classificationId ? {typeId:sourceRow.typeId || sourceRow.materialTypeId || sourceRow.classificationId} : {}),...Object.fromEntries(['realmOverride','subMapPos','hasSubMap','subMapTitle','subMapImage','climateRegionId','livingAreaRole','defaultEnabled'].filter(key=>sourceRow[key]!=null).map(key=>[key,structuredClone(sourceRow[key])]))},
    adminNodeId:sourceRow.adminNodeId || '',
    searchFields:prepareSearchFields([name,...searchAliases,summary]),
    sourcePlaceId: sourcePlaceId || '',
    title: cleanLabelField(name) || sourcePlaceId || '未命名地点',
    origName: cleanLabelField(originalName),
    searchAliases: Array.isArray(searchAliases) ? [...searchAliases] : [],
    fullNames: Array.isArray(fullNames) ? [...fullNames] : [],
    kind: type || '具名地点',
    cond: summary || metaParts.join(' · '),
    summary: String(summary || '').trim(),
    body: String(body ?? ''),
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

function regionMaterialEntries(lib,packId,credit,bodies=new Map(),prefix=packId+':material:') {
  if (!lib?.categories) return [];
  const categories=buildCategoryPathMap(lib.categories),regions=buildCategoryPathMap(lib.regions);
  const entries=Object.values(lib.fragments || {}).flatMap(f=>{
    const body=bodies.get(f.id) ?? f.body;
    if (!authoredFragment({...f,body})) return [];
    const ch=categories.byId.get(f.categoryId)?.layer || f.layer;
    return normalizeMaterialEntry({entryId:prefix+f.id,ch,branch:categories.pathOf(f.categoryId),
      title:f.title,conditions:f.conditions,source:sourceFields(f,categories,regions,{layer:ch}),
      body,eventVenueNames:f.eventPreview?.placeNames,sourcePackId:packId,sourceCredit:credit});
  });
  return entries.concat(emptyDirectoryEntries(categories,entries,packId,credit));
}

export function createWorkbenchSourcePicker({
  baseUrl = new URL('../', import.meta.url),
  districtName = () => '',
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
  const subjectCache=new WeakMap();
  const pageLoaders = new Map();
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
        const reg = await sharedMaterialTransportFor(registryFile).read();
        if (reg && typeof reg === 'object') return reg;
      } catch {}
    }
    try {
      const res = await fetcher('/user/files/' + registryFile, { cache: 'no-store' });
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
    pageLoaders.clear();

    // =========================================================================
    // Channel 1: ① 官方通用词条库 (official-mat)
    // =========================================================================
    const tnCategories = buildCategoryPathMap(BUILTIN_MATERIAL_CATEGORIES);
    const tnRegions = buildCategoryPathMap(MATERIAL_REGIONS);
    const tnByGroup = new Map();
    for (const frag of BUILTIN_METRO_TN_FRAGMENTS || []) {
      const key = tnCategories.rowsOf(frag.categoryId)[0]?.id || frag.categoryId.split('.').slice(0,2).join('.');
      if (!tnByGroup.has(key)) tnByGroup.set(key, []);
      // LJ-PILOT-PICK-DEFAULTS · 旧作品格式的整条条件单独携带，不混入切片自己的条件。
      tnByGroup.get(key).push({...frag,...sourceSubjectRules(tnCategories.byId.get(frag.categoryId),frag)});
    }
    for (const [key, list] of tnByGroup) {
      const packId = `off-tn-${key.replace(/^tn\./u,'')}`;
      const title = tnCategories.byId.get(key)?.name || key;
      const credit = `官方通用词条库 · ${title}`;
      registerPack({
        id: packId,
        category: 'official-mat',
        title,
        badge: `天气与环境 · ${list.length} 篇`,
        sourceCredit: credit,
        countHint: list.length,
      }, async () => list.map(frag => normalizeMaterialEntry({
        entryId: `${packId}:${frag.id}`,
        ch: 'TN',
        branch: tnCategories.pathOf(frag.categoryId) || title,
        source: sourceFields(frag,tnCategories,tnRegions,{layer:'TN'}),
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
        if(spec.layer==='EV' && data.authorId==='living-japan' && data.workId==='jp-events-1005' && data.version===1){
          data=japanEventDefaults(data);
          data.regions=MATERIAL_REGIONS;
          const tree={categories:Object.fromEntries(data.categories.map(c=>[c.id,c]))};
          for(const f of data.fragments){
            if(f.officialEventArticle)eventArticleBase(f);
            if(f.inheritRegion)f.regionId=folderScope(tree,f.categoryId).regionId;
          }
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
        const entries=(data.fragments || []).map(frag => {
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
        return entries.concat(emptyDirectoryEntries(categories,entries,packId,credit));
      });
    }

    // Current board baseline materialLibrary (if non-Japan or custom baseline)
    const baseMatLib = baseline?.data?.materialLibrary;
    if (baseMatLib && (Object.keys(baseMatLib.fragments || {}).length || Object.keys(baseMatLib.categories || {}).length)) {
      const packId='off-baseline-mat',boardTitle=baseline?.data?.boardName || '当前底板内置词条';
      const credit='内置底板词条 · '+boardTitle;
      registerPack({id:packId,category:'official-mat',title:boardTitle+' · 内置词条库',badge:'当前板块词条',sourceCredit:credit,countHint:null},
        async()=>regionMaterialEntries(baseMatLib,packId,credit,new Map(),packId+':'));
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
      const file = await readJsonUrl('data/materials/japan-metro-places-SDQ20261130-v4.json');
      const credit = `官方地区资料 · ${file.title || '首都圈精修地点库'}`;
      const meta = packMetaById.get('reg-bundled-metro-places');
      if (meta) meta.badge = `日本首都圈 · ${(file.places || []).length} 处有稿地点`;
      return (file.places || []).map(p => normalizePlaceEntry({
        entryId: `reg-metro:${p.id}`,
        sourcePlaceId: p.id,
        sourceRow:p,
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
    });

    const registry = await readRegionRegistry();
    if (registry?.packages && typeof registry.packages === 'object') {
      for (const [regPackId, item] of Object.entries(registry.packages)) {
        const manifest = item?.installed?.manifest;
        if (!manifest || manifest.schemaVersion !== 2 || regPackId === 'common' || manifest.internal) continue;
        const isEnabled = Boolean(item.enabled);
        const packName = manifest.name || manifest.nationalManifestFragment?.regions?.map(r => r.name).filter(Boolean).join('·') || regPackId;
        const statusNote = '已下载';
        const uiPackId = `reg-pack-${regPackId}`;
        const credit = `已装地区资料包 · ${packName} (${manifest.version || 'v2'})`;

        const catalogPart = manifest.nationalManifestFragment || {};
        const spec = catalogPart.canonicalPlaces || {};
        const districts = new Map();
        const names = new Map((catalogPart.adminNodes || []).map(row => [row.id,row.name]));
        for (const table of spec.placeTables || []) for (const id of table.adminNodeIds || []) {
          if (!districts.has(id)) districts.set(id,{id,name:names.get(id) || districtName(id) || table.districtCode || id});
        }
        let resources, runtimeEntries, indexed;
        const getResources = () => resources ||= createPackResourceFetcher({
          snapshot:buildReadOnlyRegionPackSnapshot(registry,regPackId),baseUrl:rootUrl,fetcher,
        });
        const toPlace = raw => {
          const row = shortPlaceTypeReferences(raw);
          return normalizePlaceEntry({
            ...row,sourceRow:row,entryId:uiPackId+':'+row.id,sourcePlaceId:row.id,
            name:row.name || row.label || row.id,type:row.displayType || row.type || '地区点位',
            sourcePackId:uiPackId,sourceCredit:credit,
          });
        };
        const readRuntime = async () => {
          if (!manifest.files?.['data/runtime/runtime.json']) return [];
          const resource = getResources();
          const runtime = await resource.readJson('data/runtime/runtime.json');
          if (runtime.runtimeTextManifest) await createTextResources({data:runtime,baseUrl:rootUrl,fetcher:resource}).ensureAllBodies();
          const bodies = new Map((runtime.packages || []).filter(pkg => pkg.placeId && pkg.body).map(pkg => [pkg.placeId,pkg.body]));
          const places=(runtime.places || []).map(row => {
            const id = row.placeId || row.id;
            return toPlace({...row,id,summary:row.summary || runtime.canonicalPlaceContexts?.rows?.[id]?.summary,
              body:bodies.get(id) || row.body});
          });
          const prose=new Map((runtime.packages || []).filter(p=>p.materialFragmentId && p.body).map(p=>[p.materialFragmentId,p.body]));
          return places.concat(regionMaterialEntries(runtime.materialLibrary,uiPackId,credit,prose));
        };
        const overlays = () => runtimeEntries ||= readRuntime().catch(error => {runtimeEntries = undefined; throw error;});
        const readTable = path => getResources().readJson('data/national/'+path);
        const hasIndex = spec.placeTables?.length && spec.placeSearchPaths?.length && spec.placeLocatorPaths?.length;
        if (hasIndex) pageLoaders.set(uiPackId, options => {
          indexed ||= indexedWorkbenchPlaces(spec,readTable,toPlace,async()=>workbenchPickerSubjects(await overlays()));
          return indexed(options);
        });
        registerPack({id:uiPackId,category:'region-poi',title:packName+'（'+(manifest.version || regPackId)+'）',
          badge:statusNote,enabledState:isEnabled,regionPackId:regPackId,sourceCredit:credit,countHint:null,
          districts:[...districts.values()]},
        async () => {
          const runtime=await overlays();
          const materialRows=runtime.filter(row=>row.itemType!=='place');
          const places = new Map(runtime.filter(row=>row.itemType==='place').map(row => [row.sourcePlaceId,row]));
          if (spec.placeTables?.length) {
            const revisions = placeRevisions(await Promise.all((spec.placeDeltaPaths || []).map(readTable)));
            for (const table of spec.placeTables) for (const row of revisedTableRows(await readTable(table.path),table,revisions)) {
              if (!places.has(row.id)) places.set(row.id,toPlace(row));
            }
          } else if (!places.size) {
            for (const path of Object.keys(manifest.files || {})) {
              if (!/\.json(?:\.gz)?$/u.test(path) || /locator|search|activation/u.test(path)) continue;
              const payload = await getResources().readJson(path);
              if (payload?.format==='living-japan-materials') materialRows.push(...regionMaterialEntries(payload,uiPackId,credit));
              const rows = payload?.places || (Array.isArray(payload?.rows) ? decodePlaceRows(payload) : []);
              for (const row of rows) if (row?.id && !places.has(row.id)) places.set(row.id,toPlace(row));
            }
          }
          return [...places.values(),...materialRows];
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
              sourcePlaceId: g.id, sourceRow:g,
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
              if (!authoredFragment(f)) continue;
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
            items.push(...emptyDirectoryEntries(categories,items,uiPackId,credit));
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
              const typeDirectory = buildCategoryPathMap(release.workbenchCategories);
              for (const p of release.places || []) {
                let body = p.body || '';
                if (!body && p.authorBodyRef && localWorks.readAuthorBody) {
                  body = await localWorks.readAuthorBody(p.authorBodyRef).catch(() => '');
                }
                entries.push(normalizePlaceEntry({
                  entryId: `${uiPackId}:${p.id}`,
                  sourcePlaceId: p.id, sourceRow:p, categoryPath:typeDirectory.rowsOf(p.typeId).map(workbenchSpatialDescriptor),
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
              return entries.concat(emptyDirectoryEntries(categories,entries,uiPackId,credit));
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
            const entries=edition.fragments.map(f => {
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
            return entries.concat(emptyDirectoryEntries(categories,entries,uiPackId,credit));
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
            sourcePlaceId: row.id, sourceRow:f,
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
            sourcePlaceId: id, sourceRow:base,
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
      const identity=frag=>materialPickerIdentity(categories.byId.get(frag.categoryId),frag);
      const touched=new Set();
      for (const [id,frag] of fragments) touched.add(identity(live.fragments?.[id] || frag));
      for (const frag of Object.values(live.fragments || {})) {
        const edited=personal.categories?.[frag.categoryId];
        const rules=edited?.subjectRules;
        const source=categories.byId.get(frag.categoryId);
        const changedWords=edited && (Object.hasOwn(edited,'priorityKeywords') || source?.layer==='TN' &&
          (Object.hasOwn(edited,'keywordGate') || Object.hasOwn(edited,'keywordSliceIds') || source.keywordGate && Object.hasOwn(edited,'activationKeywords')));
        if (Object.hasOwn(overrides,'P/'+materialPackageId(frag.id)) ||
          changedWords || rules?.[subjectRuleKey(source,frag)]) touched.add(identity(frag));
      }
      touched.delete(null);
      for (const frag of Object.values(live.fragments || {})) {
        if (fragments.has(frag.id) || touched.has(identity(frag)) || Object.hasOwn(overrides,'P/' + materialPackageId(frag.id))) fragments.set(frag.id,frag);
      }
      const loaded={sharedMaterials:live,sharedMaterialBodies:{}};
      const lazy=[...fragments.values()].filter(f=>f.sharedBodyRef?.hasText && f.body==null &&
        !Object.hasOwn(overrides,'P/'+materialPackageId(f.id)));
      if(lazy.length)await sharedMaterials?.ensureBodies?.(lazy.map(f=>materialPackageId(f.id)),loaded);
      for (const frag of fragments.values()) {
        if (!frag) continue;
        const body = overrides['P/' + materialPackageId(frag.id)]?.body ?? frag.body ?? loaded.sharedMaterialBodies[frag.sharedBodyRef?.hash];
        if (!authoredFragment({...frag,body})) continue;
        const cat = categories.byId.get(frag.categoryId);
        const source=sourceFields(frag,categories,regions,{layer:frag.layer});
        items.push(normalizeMaterialEntry({
          entryId: `personal-frag:${frag.id}`,
          ch: cat?.layer || frag.layer || 'IN',
          branch: source?.categoryPath.map(c=>c.name).join(' / ') || '个人自建支系',
          title: frag.title || frag.id,
          conditions: frag.conditions,
          source,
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
      items.push(...emptyDirectoryEntries(categories,items,'personal-materials-pack','',new Set(Object.keys(personal.categories || {}))));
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
    const entries = (await loader(searchQuery)).filter(entry=>!entry.environment?.metadata?.standingBody || entry.body.trim() || entry.environment.metadata.environmentRole==='base' || entry.environment.metadata.subjectId);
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
    async readPage(packId,options={}) {
      await ensureInit();
      if (pageLoaders.has(packId)) return pageLoaders.get(packId)(options);
      const raw=await loadPackEntries(packId);
      if (!subjectCache.has(raw)) subjectCache.set(raw,workbenchPickerSubjects(raw));
      const rows=subjectCache.get(raw);
      const tokens = tokenizeSearchQuery(options.query);
      const hits = rows.filter(row => (!options.adminId || row.adminNodeId === options.adminId) && (!tokens.length ||
        matchesPreparedSearchFields(row.searchFields || prepareSearchFields([row.title,row.summary,row.body]),tokens)));
      return pickerPage(hits,options.page,options.size);
    },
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
export function copyPickedEntriesToDraft(draft, pickedEntries = [], { targetParentId = null, sourceCategories } = {}) {
  if (!draft || typeof draft !== 'object') throw new Error('请先创建或打开一个作品工程。');
  pickedEntries=[...new Map(pickedEntries.filter(Boolean).flatMap(entry=>entry.itemType==='material-subject'?entry.members:[entry]).map(entry=>[entry.id || entry,entry])).values()];
  draft.places ||= [];
  draft.workbenchMaterials ||= [];
  draft.credits ||= [];

  const parentNode = targetParentId ? draft.places.find(p => p.id === targetParentId) : null;
  const sourceTypes = buildCategoryPathMap(sourceCategories);
  const newPlaces = new Map();
  const byOrigin = new Map();
  const originKey = (entry,id) => JSON.stringify([entry.sourcePackId,id]);
  for (const entry of pickedEntries) if (entry?.itemType === 'place') {
    const id = reserveWorkPlaceId(draft);
    newPlaces.set(entry,id);
    byOrigin.set(originKey(entry,entry.sourcePlaceId),id);
  }
  const copiedPlaceIds = [];
  const copiedMaterialIds = [],copiedCategoryIds=[];
  // 先分配本次挑入的新号，再按原作品、原分类替换指向。来源号不进草稿。
  const materialIds=new Map(), sliceIds=new Map();
  const sliceKey=(entry,category,id)=>JSON.stringify([entry.sourcePackId,category,id]);
  for(const entry of pickedEntries) if(entry.itemType==='material'){
    const id=`wbmat_${Date.now().toString(36)}_${draft.workbenchMaterials.length+materialIds.size+1}`;
    materialIds.set(entry,id);
    const source=entry.environment;
    if(source?.sourceFragmentId) sliceIds.set(sliceKey(entry,source.categoryId,source.sourceFragmentId),id);
  }
  const copySlices=(entry,category,map)=>remapKeywordSliceIds(map,id=>sliceIds.get(sliceKey(entry,category,id)));
  function linkSubjectSlices(item) {
    const category=draft.workbenchCategories?.find(row=>row.id===item.categoryId);
    if(!category) return;
    const subject=materialPickerIdentity(category,item);
    // 分次挑入同一词条时，补齐每个片所存的词表；只补双方都保留的词。
    for (const sibling of draft.workbenchMaterials) {
      if (!sibling.keywordSliceIds || sibling.categoryId!==item.categoryId ||
          materialPickerIdentity(category,sibling)!==subject) continue;
      for (const [word,ids] of Object.entries(item.keywordSliceIds)) {
        if (!Object.hasOwn(sibling.keywordSliceIds,word)) continue;
        const prior=sibling.keywordSliceIds[word];
        if (ids.includes(item.id) && !prior.includes(item.id)) prior.push(item.id);
        if (prior.includes(sibling.id) && !ids.includes(sibling.id)) ids.push(sibling.id);
      }
    }
  }
  const appendPath = (field,path,entry) => {
    if (!path?.length) return;
    const directory = draft[field] ||= [];
    for (const row of path) {
      const existing=directory.find(saved=>saved.id===row.id);
      const assignments=row.keywordSliceIds && copySlices(entry,row.id,row.keywordSliceIds);
      if (!existing) {
        const copy=structuredClone(row);
        if(assignments)copy.keywordSliceIds=assignments;
        directory.push(copy);
      } else if(assignments && existing.keywordSliceIds) {
        for(const [word,ids] of Object.entries(assignments)) {
          if (!ids.length || !Object.hasOwn(existing.keywordSliceIds,word)) continue;
          existing.keywordSliceIds[word]=[...new Set([...existing.keywordSliceIds[word],...ids])];
        }
      }
    }
  };

  pickedEntries.forEach((entry, index) => {
    if (!entry) return;
    if (entry.itemType==='material-directory') {
      appendPath('workbenchCategories',entry.categoryPath,entry);
      copiedCategoryIds.push(entry.categoryPath.at(-1).id);
    } else if (entry.itemType === 'material') {
      const matId=materialIds.get(entry);
      const {categoryPath,regionPath,metadata,sourceFragmentId,...fields} = entry.spatial || entry.environment || {};
      appendPath('workbenchCategories',categoryPath,entry);
      appendPath('workbenchRegions',regionPath,entry);
      const item={
        id: matId,
        ch: ['TN', 'IN', 'EX', 'EV'].includes(entry.ch) ? entry.ch : 'TN',
        branch: cleanLabelField(entry.branch) || `${entry.ch || 'TN'} · 挑拣副本`,
        title: cleanLabelField(entry.title) || '挑拣词条副本',
        cond: String(entry.cond || '').trim(),
        ...structuredClone(metadata || {}),
        ...(metadata?.keywordSliceIds && {keywordSliceIds:copySlices(entry,fields.categoryId,metadata.keywordSliceIds)}),
        ...structuredClone(fields),
        body: spatialLayer(entry.ch) || entry.environment ? String(entry.body ?? '') : cleanProseBody(entry.body || ''),
        ...(entry.eventVenueNames?.length ? { eventVenueNames: [...entry.eventVenueNames] } : {}),
      };
      if (item.ch==='TN' && item.keywordSliceIds) linkSubjectSlices(item);
      draft.workbenchMaterials.push(item);
      copiedMaterialIds.push(matId);
    } else {
      const newPlaceId = newPlaces.get(entry);
      const exclusives = (entry.exclusiveEntries || []).filter(ex => String(ex.body || ex.text || '').trim())
        .map(ex => {
          const copy = normalizeExclusiveForPicker(ex);
          delete copy.cond;
          return {...copy,id:reserveWorkExclusiveId(draft),enabled:ex.enabled !== false};
        });
      appendPath('workbenchCategories',entry.categoryPath || sourceTypes.rowsOf(entry.fields?.typeId).map(workbenchSpatialDescriptor),entry);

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
        ...structuredClone(entry.fields || {}),
        parentId: byOrigin.get(originKey(entry,entry.parentId)) || parentNode?.id ||
          (draft.packKind !== 'standalone-board' && isOfficialPlaceNumber(entry.parentId) ? entry.parentId : null),
        coordinates: keepOutdoorGeo ? { latitude: entry.coordinates.latitude, longitude: entry.coordinates.longitude } : null,
        subMapPos: entry.fields?.subMapPos ? {...entry.fields.subMapPos} : {u,v},
        summary: String(entry.summary || ''),
        ...(entry.body ? {body:entry.body} : {}),
        defaultEnabled:entry.fields?.defaultEnabled !== false,
        ...(exclusives.length ? { exclusiveEntries: exclusives } : {}),
      };
      draft.places.push(placeRecord);
      copiedPlaceIds.push(newPlaceId);
    }

    if (entry.sourceCredit && !draft.credits.includes(entry.sourceCredit)) {
      draft.credits.push(entry.sourceCredit);
    }
  });

  return { copiedPlaceIds, copiedMaterialIds,...(copiedCategoryIds.length && {copiedCategoryIds}), credits: [...draft.credits] };
}
