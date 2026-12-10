import { retiredRuntimeGroups } from './retired-runtime-groups.js';
import { EX_PLACE_TAXONOMY_V3, IN_PLACE_TAXONOMY_V3 } from './place-taxonomy-v3.js';

// LJ-REGION-RUNTIME-20261102: active packages own the complete Overture indexes; framework data never fills missing places.
const clone = value => structuredClone(value);
const unique = (rows, key = 'path') => [...new Map(rows.map(row => [row[key], row])).values()];
const sections = { catalogIndex: ['parts'], spatialIndex: ['parts', 'stationParts'], geographicIndex: ['parts'], activationIndex: ['parts'], livingAreaIndex: ['parts'], livingAreaGeometryIndex: ['parts'], searchIndex: ['parts'], categorySearchIndex: ['parts'] };
function mergeCounts(sources) {
  const result = {};
  for (const source of sources) for (const [key, value] of Object.entries(source.counts || {})) {
    result[key] = typeof value === 'number' ? (result[key] || 0) + value : Array.isArray(value) ? [...new Set([...(result[key] || []), ...value])] : clone(value);
  }
  return result;
}
function mergeIndex(sources, arrays, defaults = {}, nested = {}) {
  const result = clone(defaults);
  for (const source of sources) for (const [key, value] of Object.entries(source)) if (!arrays.includes(key) && !Object.hasOwn(nested, key) && !['counts', 'adminParts'].includes(key)) result[key] = clone(value);
  for (const key of arrays) result[key] = clone(unique(sources.flatMap(source => source[key] || [])));
  if (!sources.length || sources.some(source => source.counts)) result.counts = mergeCounts(sources);
  return result;
}
export function composeRegionIndex(core, snapshot = {}) {
  const index = clone(core.nationalManifest), fragments = (snapshot.manifests || []).map(item => item.nationalManifestFragment || {});
  const frameworkCanonical = index.canonicalPlaces || {}, frameworkSource = index.runtimeSource || frameworkCanonical.runtimeSource;
  // These paths belong to installed packages, including when a caller supplies an older framework.
  for (const key of ['landOverviewPath', 'metroRoadsPath', 'mapPresentationPath', 'schematicMetroPath', 'poiParts', 'pbfParts', 'facilityParts', 'storesPath', 'legacyPointAssets', 'storesSha256', 'counts', 'runtimeSource']) delete index[key];
  index.packageMode = true;
  index.activeRegionCodes = [...new Set((snapshot.manifests || []).flatMap(item => item.regionCodes || []))];
  index.regionPackageIds = core.regionPackageIds;
  const regions = new Map(fragments.flatMap(item => item.regions || []).map(row => [row.code, row]));
  index.regions = (core.availableRegions || []).map(row => ({ ...row, ...regions.get(row.code), packageId: core.regionPackageIds[row.code], available: regions.has(row.code) }));
  for (const row of regions.values()) if (!index.regions.some(item => item.code === row.code)) index.regions.push({...row, available:true});
  index.views = unique(fragments.flatMap(item => item.views || []), 'code').map(row=>({...row,available:true}));
  if (!index.views.some(row=>row.code==='metro')) index.views.unshift({code:'metro',name:'首都圈',regionCodes:['11','12','13','14'],packageId:'metro',available:false});
  for (const fragment of fragments) for (const [key,value] of Object.entries(fragment)) {
    if (['regions','views','canonicalPlaces'].includes(key)) continue;
    if (key === 'geo2Offline') index[key] = {...index[key], ...clone(value)};
    else if (key === 'adminNodes' || key === 'navigationRegions') index[key] = unique([...(index[key] || []), ...clone(value)], 'id');
    else index[key] = clone(value);
  }
  const sources = fragments.map(item => item.canonicalPlaces).filter(source => source &&
    (source.placeTables?.length || source.parts?.length || source.aliasParts?.length || Object.entries(sections).some(([key, arrays]) => arrays.some(array => source[key]?.[array]?.length))));
  const canonical = index.canonicalPlaces = mergeIndex(sources, ['parts', 'aliasParts'], {}, sections);
  const surfaceSources=sources.filter(source => source.nameSurfaceVersion === 1);
  if (surfaceSources.length) {
    canonical.nameSurfaceVersion=1;
    canonical.contextBrandNames=[...new Set(surfaceSources.flatMap(source => source.contextBrandNames || []))];
  } else delete canonical.contextBrandNames;
  if (canonical.schemaVersion === undefined && frameworkCanonical.schemaVersion !== undefined) canonical.schemaVersion = frameworkCanonical.schemaVersion;
  const categories = sources.flatMap(source => source.categories || []);
  canonical.categories = clone(categories.length ? unique(categories, 'id') : frameworkCanonical.categories || []);
  for (const [key, arrays] of Object.entries(sections)) {
    const enabled = sources.map(source => source[key]).filter(Boolean);
    if (key === 'categorySearchIndex') {
      const populated = sources.filter(source => source.catalogIndex?.parts?.length);
      if (!enabled.length || populated.some(source => !source.categorySearchIndex) ||
          enabled.some(source => source.version !== 1 || source.vocabularyKey !== enabled[0].vocabularyKey)) continue;
    }
    if (key === 'livingAreaGeometryIndex' && !enabled.length) continue;
    if (key === 'searchIndex' && (!enabled.length || enabled.some(source =>
      source.version !== 1 || source.presentationKey !== enabled[0].presentationKey ||
      source.vocabularyKey !== enabled[0].vocabularyKey))) continue;
    canonical[key] = mergeIndex(enabled, arrays, key === 'geographicIndex' ? { version: 1 } : {});
  }
  const placeTables = unique(sources.flatMap(source=>source.placeTables || []));
  if (placeTables.length) {
    canonical.schemaVersion = 2;
    const types = new Map(canonical.categories.map(row=>[row.id,row]));
    for (const row of [...IN_PLACE_TAXONOMY_V3,...EX_PLACE_TAXONOMY_V3]) {
      types.set(row.id,{...types.get(row.id),id:row.id,name:row.name,parentId:row.parentId,layer:row.layer});
    }
    canonical.categories = [...types.values()];
    canonical.placeTables = placeTables.map(table=>({...table,detailPath:table.path}));
    canonical.placeLocatorPaths = [...new Set(sources.map(source=>source.placeLocatorPath).filter(Boolean))];
    canonical.placeActivationPaths = [...new Set(sources.map(source=>source.placeActivationPath).filter(Boolean))];
    canonical.placeDeltaPaths = [...new Set(sources.map(source=>source.placeDeltaPath).filter(Boolean))];
    const searchable = sources.filter(source=>source.placeTables?.length);
    canonical.placeSearchPaths = searchable.every(source=>source.placeSearchPath) ? searchable.map(source=>source.placeSearchPath) : [];
    canonical.parts = canonical.placeTables;
    canonical.aliasParts = [];
    canonical.catalogIndex = {parts:canonical.placeTables};
    const base = canonical.placeTables.filter(table=>!table.reserve);
    canonical.spatialIndex = {parts:canonical.placeTables,stationParts:base.filter(table=>table.hasStations!==false)};
    canonical.geographicIndex = {version:2,parts:canonical.placeTables};
    canonical.livingAreaIndex = {parts:base.filter(table=>table.hasLivingAreas!==false)};
  }
  if (!index.views.some(view=>view.code===index.defaultView && view.available) &&
      !index.regions.some(region=>region.code===index.defaultView && region.available)) {
    const initial = index.views.find(view=>view.available) || index.regions.find(region=>region.available && region.code!=='00');
    if (initial) index.defaultView = initial.code;
  }
  const runtimeSources = fragments.map(item => item.runtimeSource || item.canonicalPlaces?.runtimeSource).filter(Boolean);
  if (runtimeSources.length || frameworkSource) {
    const metadata = runtimeSources.length ? Object.assign({}, ...runtimeSources) : frameworkSource;
    index.runtimeSource = { ...clone(metadata), districtCodes: [...new Set(runtimeSources.flatMap(source => source.districtCodes || []))] };
    canonical.runtimeSource = clone(index.runtimeSource);
  }
  return index;
}
export function createRuntimeFetcher({baseUrl,index,emptyRuntime,resourceFetcher,hasRuntime=false}) {
  const root=new URL('./',baseUrl);
  const fetchRuntime = async (input,options) => {
    const url=new URL(typeof input==='object' && 'url' in input ? input.url : String(input),root);
    const path=url.href.startsWith(root.href)?url.pathname.slice(root.pathname.length):'';
    if(path==='data/national/manifest.json') return Response.json(index);
    if (path !== 'data/runtime/runtime.json') return resourceFetcher(input, options);
    if (!hasRuntime) return Response.json(emptyRuntime);

    const response = await resourceFetcher(input, options);
    // LJ-006: the fixed offline region runtime predates the framework's curated favorites.
    const favoriteIds = emptyRuntime?.defaultSettings?.builtinFavoritePlaceIds;
    if (!response.ok) return response;
    const runtime = await response.json();
    runtime.defaultSettings ??= {};
    // Old metro packages also carry the empty template. Keep groups with real members.
    if (runtime.controlGroups) {
      runtime.controlGroups = runtime.controlGroups.filter(group => !retiredRuntimeGroups.has(group.controlGroupId) ||
        group.globalMemberCount > 0 || group.memberPackageIds?.length || group.canonicalPackageId);
      const live = new Set(runtime.controlGroups.map(group => group.controlGroupId));
      for (const id of retiredRuntimeGroups) if (!live.has(id)) {
        delete runtime.defaultSettings.groups?.[id];
        delete runtime.groupLabels?.[id];
      }
    }
    if (emptyRuntime?.textConversion) {
      const {s2t,s2tStages,...local} = runtime.textConversion || {};
      runtime.textConversion = {...emptyRuntime.textConversion,...local};
    }
    if (Array.isArray(favoriteIds)) runtime.defaultSettings.builtinFavoritePlaceIds ??= favoriteIds;
    for (const [layer, tags] of Object.entries(emptyRuntime?.defaultSettings?.channelTags || {})) {
      const defaults = (runtime.defaultSettings.channelTags ||= {});
      const target = (defaults[layer] ||= {});
      target.priority = [...tags.priority];
      if (Array.isArray(target.excluded)) {
        if (!target.excluded.includes('ljworld_cast')) target.excluded = [...target.excluded, 'ljworld_cast'];
      } else if (Array.isArray(tags.excluded)) {
        target.excluded = [...tags.excluded];
      }
    }
    if (emptyRuntime?.wrappers) runtime.wrappers = { ...runtime.wrappers, ...clone(emptyRuntime.wrappers) };
    return Response.json(runtime);
  };
  fetchRuntime.chunkFor = resourceFetcher.chunkFor;
  fetchRuntime.readJson = resourceFetcher.readJson;
  fetchRuntime.regionIndex = index;
  return fetchRuntime;
}
export function preserveUnavailableSettings(previous={},normalized={},activePackageIds) {
  const packages={...previous.packages,...normalized.packages};
  if(activePackageIds) { const active=new Set(activePackageIds); for(const [id,value] of Object.entries(previous.packages || {})) if(!active.has(id)) packages[id]=value; }
  return {...previous,...normalized,groups:{...previous.groups,...normalized.groups},packages};
}

export function createBoardRegionIndex(board) {
  const region = { code: board.id, name: board.name, packageId: board.id, available: true };
  return {
    schemaVersion: 1, packageMode: true, rootId: '00002', defaultView: board.id,
    activeRegionCodes: [board.id], regionPackageIds: { [board.id]: board.id },
    regions: [region], views: [{ ...region, regionCodes: [board.id] }],
    adminNodes: [], navigationRegions: [],
    canonicalPlaces: {
      schemaVersion: 1, categories: [], parts: [], aliasParts: [],
      catalogIndex: { parts: [] }, geographicIndex: { version: 1, parts: [] },
      spatialIndex: { parts: [], stationParts: [] }, activationIndex: { parts: [] }, livingAreaIndex: { parts: [] }
    }
  };
}

export function createBoardResourceFetcher(baseUrl, boardId, fetcher = globalThis.fetch, borrowedSheets = []) {
  const root = new URL('./', baseUrl), prefix = 'data/boards/' + boardId + '/';
  const visualPaths = new Set(borrowedSheets.filter(path=>path.startsWith('data/boards/'))
    .map(path=>decodeURIComponent(new URL(path,root).pathname.slice(root.pathname.length))));
  return (input, options) => {
    const url = new URL(typeof input==='object' && 'url' in input ? input.url : String(input), root);
    if (url.href.startsWith(root.href)) {
      const path = decodeURIComponent(url.pathname.slice(root.pathname.length));
      if (path.startsWith('data/') && !path.startsWith(prefix) && !visualPaths.has(path) || path === 'src/legacy/transit-data.json' || path === 'src/metro-name-catalog.js')
        return Promise.resolve(new Response('本板块未提供这份资料', { status: 404 }));
    }
    return fetcher(input, options);
  };
}

