import { createSillyTavernTransport } from './storage.js';
import { createFloatingEntry } from './floating-entry.js';
import { createFloatingMapPreferences } from './ui-preferences.js';
import { registerHostEntries } from './host-entries.js';
import { createRegionPackManager, createPackResourceFetcher } from './region-pack-manager.js';
import { packJsonBytes, packSha256 } from './region-pack-resources.js';
import { PLACE_CACHE_FORMAT } from './metro-cache-migration.js';
import { testChannel } from './distribution.js';
import { createCompositionMemory } from './composition-memory.js';
import { readPackAttributes } from './work-pack-attributes.js';
import { currentMetroNames } from './metro-names.js';
import { composeRegionIndex, createRuntimeFetcher, createBoardRegionIndex, createBoardResourceFetcher } from './region-pack-runtime.js';
import { createRegionPackPanel } from './region-pack-panel.js';
import { createUpdateManager } from './updates.js';
import { createUpdateNotices } from './update-notices.js';
import { runExtensionUpdateAndReload } from './extension-update-flow.js';
import { BOARD_DEFINITIONS as storedDefinitions, JAPAN_BOARD_ID, loadBoardDefinition } from './boards.js';
import { boardDetails } from './board-presentation.js';
import { createBoardProfiles, createLauncherStore } from './board-profiles.js';
import { createBoardRuntime } from './board-runtime.js';
import { createMapContentLibrary } from './map-content-library.js';
import { copyPublicationsFromRuntime } from './publication-copy.js';

const BOARD_DEFINITIONS = storedDefinitions.map(row => row.id === JAPAN_BOARD_ID ? {...row, name: boardDetails(row).name} : row);

// HD-STUDIO-PUBLIC-SOURCES · 公开原件随本体保留，工程、选择状态和临时文件不进入这里。
export function createPublicSources({root,library,readRegionFramework,fetcher=globalThis.fetch}) {
  const definitions = new Map();
  let japan;
  async function base(mapId,baseBoardId) {
    if (mapId===baseBoardId) {
      if (!definitions.has(mapId)) definitions.set(mapId,loadBoardDefinition(mapId,root,fetcher)
        .catch(error=>{definitions.delete(mapId);throw error;}));
      const board = {...structuredClone(await definitions.get(mapId)),mapId,baseBoardId};
      if (mapId === JAPAN_BOARD_ID) board.name = boardDetails(board).name;
      return board;
    }
    const visual = BOARD_DEFINITIONS.find(item=>item.id===baseBoardId);
    if (!visual && baseBoardId!=='standalone') throw new Error('无法识别这个资料板块的底图');
    let maps = visual?.maps || [];
    if (baseBoardId === JAPAN_BOARD_ID) {
      const [framework, {japanReferenceSheet}] = await Promise.all([readRegionFramework(),import('./japan-land-seams.js')]);
      maps = [japanReferenceSheet(framework.nationalManifest.projection)];
    }
    return {id:mapId,mapId,baseBoardId,name:visual?.name || '独立地图',period:visual?.period || '作者地图',
      activationRule:'folder',maps:structuredClone(maps),groups:[],places:[],materials:[]};
  }
  async function board(choice,index) {
    if(!choice)throw new Error('本体尚未安装这张底图。请先载入原板块。');
    const {id,name}=choice,builtin=BOARD_DEFINITIONS.some(item=>item.id===id);
    // 自建底图由作品库按当前选中的版本取副本；同一编号可以更换底图作者。
    const mapFile=builtin?null:await library.mapFile(id,index);
    if(!builtin&&!mapFile)throw new Error('原板块的底图尚未装好。请先在本体核对。');
    const original=await base(id,mapFile?.baseBoardId||id);
    return {...original,name:boardDetails(choice).name,...(mapFile&&{mapFile,maps:mapFile.sheets||original.maps})};
  }
  function regions(core,snapshot,onChunkError) {
    const version=JSON.stringify([snapshot.schemaVersion,snapshot.manifests.map(m=>[m.id,m.version,m.contentSha256]),
      Object.entries(snapshot.chunks).map(([id,chunk])=>[id,chunk.url])]);
    if(japan?.version===version)return japan;
    const index=composeRegionIndex(core,snapshot);
    const sharedPaths=['data/runtime/runtime.json',...(index.canonicalPlaces?.placeLocatorPaths||[]).map(path=>'data/national/'+path)];
    const resources=createPackResourceFetcher({snapshot,baseUrl:root,fetcher,onChunkError,sharedPaths});
    // 只缓存地理底表的原行。跨窗口先复制，避免把已关工程的对象保留在日常本体。
    const rows=new Map();
    const publicRows={
      has:id=>rows.has(id),
      get:id=>structuredClone(rows.get(id)),
      set(id,row){rows.set(id,structuredClone(row));}
    };
    let places;
    async function borrow(previous,peek) {
      if(previous?.version===version)return previous;
      const {publicPlaceReader}=await import('../ui/workshop/geo.mjs');
      if(!places){
        const locators=await peek?.();
        if(locators?.length)resources.shareLocators(index.canonicalPlaces.placeLocatorPaths,locators);
        places=publicPlaceReader({index,readJson:resources.readJson,peek});
      }
      return {version,...structuredClone({index,snapshot}),places,publicRows,
        forEditor:resources.forEditor,
        peekTable:async path=>structuredClone(places.peekTable(path) || await peek?.(path)),
        readJson:async(path,options)=>structuredClone(await resources.readJson(path,options)),
        readOfficialEntries:library.officialEntries};
    }
    return japan={version,index,snapshot,resources,publicRows,borrow};
  }
  return {base,board,regions};
}

// LJ-BOARD-SELECTION-20261118: use a single scoped workspace, retaining the installed Japanese packs and original save.
export async function startLivingJapan({baseUrl,context:givenContext,sourceUrl,onDestroy,editor}={}) {
  const readLiveContext = () => (typeof givenContext === 'function' ? givenContext() : givenContext) || globalThis.SillyTavern?.getContext?.();
  const context = readLiveContext();
  if(!context) throw new Error('请在 SillyTavern 中启用扩展，或打开独立预览入口');
  const root = new URL('./',baseUrl);
  const originals = new Map();
  const materialRoot = new URL('data/materials/',root).href;
  const bundledMaterialFetcher=editor?.regions?.materials|| (async url=>{
    const key=url.href;
    if (!key.startsWith(materialRoot)) throw new Error('请使用本体内置资料。');
    if (!originals.has(key)) originals.set(key,fetch(url).then(async response=>{
      if (!response.ok) throw new Error('内置资料读取失败（'+response.status+'）');
      return response.json();
    }).catch(error=>{originals.delete(key);throw error;}));
    const data=await originals.get(key);
    return {ok:true,json:async()=>structuredClone(data)};
  });
  const transportFor = filename => createSillyTavernTransport({context,fetcher:fetch,filename});
  const compositions = createCompositionMemory();
  let startupThread = { parked: null, active: null, editorOnly:editor?.editorOnly, publicRows:editor?.publicRows };
  let programVersion;
  const readProgramVersion = () => programVersion ||= fetch(new URL('manifest.json',root),{cache:'no-store'})
    .then(response=>response.ok ? response.json() : null).then(manifest=>manifest?.version).catch(()=>{ programVersion=null; });
  let frameworkRequest;
  const readRegionFramework = () => frameworkRequest ||= fetch(new URL('data/region-framework.json',root))
    .then(response => {
      if (!response.ok) throw new Error('程序框架资料不完整，请重新安装程序');
      return response.json();
    }).catch(error => { frameworkRequest = null; throw error; });
  const definitions=editor?.boardId==='standalone' ? [...BOARD_DEFINITIONS,{id:'standalone',name:'临时空白板块'}] : BOARD_DEFINITIONS;
  const profiles = createBoardProfiles({definitions,transportFor});
  const library = createMapContentLibrary({transportFor,loadBundledPlaces:editor && !editor.regions?.snapshot.activePackIds.includes('metro') ? undefined : loadBundledPlaces,knownBoards:BOARD_DEFINITIONS.map(b=>b.id),
    onActiveChange:applyAuthorChange,validatePlacement,placementKey:placementRuntimeKey,copyWithPublicBase:copyFromPublicBoard,resolveWorkAliases,resolveWorkParent});
  async function loadBundledPlaces() {
    const [work, stars] = await Promise.all(['japan-metro-places-SDQ20261130-v4.json', 'japan-metro-place-favorites-v3.json'].map(async filename => {
      const response = await bundledMaterialFetcher(new URL('data/materials/' + filename,root));
      if (!response.ok) throw new Error('日本板块内置地点资料读取失败：' + response.status);
      return response.json();
    }));
    return { work, favoriteIds:stars.targetIds, previousReleaseHashes:[
      '3803cce4ee979d3f5e521d76fc5ed8fd367da4eed1ededf1daa543d1710d8a62', // 原官方地点 v4，条件调整前。
      '81d6d08d27a3ed605ad77afdf256f67471e42b36a8dcfa06f898e9faa952650d', // HM-BRIDGE-BASE · 05YG1 人行桥归类前的官方 v4。
      '4b69c0ca72b40ce03f51eaa47990d45a0caaa1c9f9bcefc10a8a93cf991d1e73', // LJ-WEATHER-PACK-CHOICES · same v4 before the visible weather selections.
      '36fd7b8e22ac7dfae952a99a9ae737338ea92f393f7041a941904e6661295f86', // LJ-WEATHER-PACK · v4 before storing the five rainstorm conditions.
      '2b87d613b9b847eb9cee7de8dfbd3aba2d7801266e5d93003782d2266b29c957', // Official v4 before the 04ME1 surface and campus alias edits.
      'd9001a190f79e93ce1f7356a8c19710a722528c1cce9374727d3aa0259e7d491', // Last built-in 605-stage release before V3.2.
      '02e2baff716525dcf1928726c721a1aed52dfbb8562e24d0333cd36755d176de', // .2 official copy, before editable public-event replacements.
      '405c4803c4174a1b3db624a3839e291b96d3d027bd22823b8081f5ffc09353af',
      'c145c70f94d0fd5fd9061694ca267e01c0ed4eb8cf06f82a7373f0a09372949d', // Previous bundled JSON file.
      'a9bd16d27d6c1520cd4c000242599d87bb9b41b0d059673dd12766c8c90a10cb', // Same release as stored in a user's catalog.
      'cf095dfeafefb01a08f8a825131d54997931cd9019ee3782156aa8b18fcccb00', // SDQ20261128-v3 official release.
      '909efb57e8172d858e3a92f96a44ad6b5f57c652be9dede9f4a9ef1e36f272bd', // Published .1 v4, before calendar condition corrections.
      'cb608cbe29319c7224f34d329d15a9312c168d3b39b5e8a60ae268a7d6ba29a4', // Published .10 catalog, before the merged-area title correction.
      '9394f36a328e4a41616f697af719fa4ceed6ec041b2eead6fc7e54cfcb662301', // Official v20261205.3 before the v4.2 place update.
      'c41e8a66c634c282692864a232481b47419084877bef645860153685a35aa7ee', // Last official release with duplicated place type labels.
      '62d65539856048488695468dd0b1d6905ac8438af4347f2cda51a9c06674e3ae', // Last 605-place release with semantic category IDs.
    ] };
  }
  let authorIndex = await library.list();
  profiles.registerMaps(authorIndex.maps);
  const choices = () => [...BOARD_DEFINITIONS,...authorIndex.maps.filter(m=>m.geometries?.length && !BOARD_DEFINITIONS.some(b=>b.id===m.mapId)).map(m=>({id:m.mapId,name:m.name,period:'已安装地图'}))];
  const publicSources=createPublicSources({root,library,readRegionFramework});
  async function loadBoardForMap(mapId,baseBoardId) {
    if (editor?.base?.id === mapId) return structuredClone(editor.base);
    return publicSources.base(mapId,baseBoardId);
  }
  async function prepareBoard(mapId,index=authorIndex,existingStore,validated) {
    const map = index.maps.find(item=>item.mapId===mapId);
    const selection = validated || await library.resolveSelection(mapId,index,{ runtime:true });
    const [base,profile] = await Promise.all([loadBoardForMap(mapId,selection.baseBoardId || map?.baseBoardId || mapId),
      existingStore ? {store:existingStore} : profiles.open(mapId)]);
    const {work,works,mapFile}=selection;
    const board={...base,mapId,name:mapId===JAPAN_BOARD_ID?boardDetails(base).name:mapFile?.mapName || (map?.name !== mapId ? map?.name : null) || base.name,maps:mapFile?.sheets || base.maps,
      work,works,mapFile,bundledFavoriteIds:(works || []).flatMap(item=>library.bundledFavoriteIds(item)),
      knownWorkPlaceIds:selection.knownWorkPlaceIds,mapWithdrawals:selection.withdrawnIds || []};
    return {board,base,store:profile.store};
  }
  const mapPreferences = createFloatingMapPreferences(transportFor('living-japan-map-ui.json'));
  let unavailableBoardId;
  const [initialProfile, positionError] = await Promise.all([
    editor ? prepareBoard(editor.boardId) : profiles.selectedId({onUnavailable: id => { unavailableBoardId = id; }}).then(prepareBoard),
    mapPreferences.load().catch(error=>error),
  ]);
  let active = initialProfile;
  const launcherStore = createLauncherStore(active.store);
  let workspace, ready, manager, panel, core, emptyRuntime, updates, updateNotices;
  let pending = Promise.resolve(), disposed = false;
  const isJapan = () => active.board.id === JAPAN_BOARD_ID;
  function serialize(task) {
    const operation = pending.then(() => disposed ? false : task());
    pending = operation.catch(() => {});
    return operation;
  }
  const open = async () => {
    await ready; await pending;
    if (!workspace) await serialize(buildWorkspace);
    if (packages.required && manager.getState().legacyMetroDownloadRequired) return openPackages({focusId:'metro',required:true});
    return workspace?.open();
  };
  const prepareMapFromMenu = () => {
    void ready.then(() => pending).then(() => { if (!disposed) workspace?.prepareFirstMap(); }).catch(() => {});
  };
  const onProgramUpdate = () => updateNotices?.updateProgram();
  const onPackUpdate = () => updateNotices?.openPackUpdates();
  const entry = createFloatingEntry({store:launcherStore,open,closeIfEditingExclusive:() => workspace?.closeIfEditingExclusive(),onProgramUpdate,onPackUpdate,onGuardAction:action => workspace?.runGuardAction(action),onMenuOpen:prepareMapFromMenu,mapPreferences,getMapId:()=>active.board.mapId || active.board.id});
  if (positionError) entry.setError(positionError);
  const openPackages = async(options={}) => {
    await ready;
    if(panel) {
      if (options.manageRegions && manager && !manager.getState().loaded) await loadRegionPacks();
      const opened=panel.open(options);
      if(!options.onReturn)workspace?.prepareFirstMap();
      return opened;
    }
    throw new Error('当前为完整资料开发目录，请使用轻框架分包候选预览');
  };
  const unregister = registerHostEntries({context,open,openPackages,onProgramUpdate,onPackUpdate,store:launcherStore});
  const packages = {get manager(){return manager;},open:openPackages,
    get required(){return Boolean(isJapan() && manager && !manager.getState().ready);}};
  async function loadRegionPacks() {
    if (!manager.getState().loaded) await manager.load();
  }
  function buildFetcher(board=active.board) {
    if (!manager && !editor) {
      if (board.id!==JAPAN_BOARD_ID) throw new Error('本体缺少板块运行框架，请重新安装此版本');
      return {fetcher:fetch};
    }
    if (board.id===JAPAN_BOARD_ID) {
      const snapshot = editor ? editor.regions?.snapshot : manager.getRuntimeSnapshot();
      if (!snapshot) throw new Error('请在问卷的「管理地区资料包」中启用所需地区。');
      const source = editor ? editor.regions : publicSources.regions(core,snapshot,manager.reportChunkError);
      if(startupThread && !editor)startupThread.publicRows=source.publicRows;
      const resourceFetcher = editor ? source.forEditor(fetch) : source.resources;
      const index = editor ? structuredClone(source.index) : source.index;
      const fetcher = createRuntimeFetcher({baseUrl:root,index,emptyRuntime,resourceFetcher,hasRuntime:Boolean(snapshot.files['data/runtime/runtime.json'])});
      if(editor?.editorOnly)fetcher.peekTable=source.peekTable;
      return {fetcher,snapshot};
    }
    const snapshot = { schemaVersion:1, boardId: board.id, manifests:[], chunks:{}, files:{}, activePackIds:[] };
    const fetcher = createRuntimeFetcher({baseUrl:root,index:createBoardRegionIndex(board),emptyRuntime:createBoardRuntime(emptyRuntime,board),
      resourceFetcher:createBoardResourceFetcher(root,board.id,fetch,
        board.baseBoardId!==board.id ? (board.maps || []).flatMap(sheet=>[sheet.id,sheet.path].filter(Boolean)) : [])});
    return {fetcher,snapshot};
  }
  function worksForMountedRegion(board,works) {
    if (board.id!==JAPAN_BOARD_ID || !manager || manager.getRuntimeSnapshot().activePackIds.includes('metro')) return works;
    return works?.filter(work=>!library.isBundledPlaceLineage(work));
  }

  async function withJapanTerrain(read) {
    if (isJapan() && workspace?.catalog) return read(workspace.catalog);
    if (manager) await loadRegionPacks();
    const {fetcher,snapshot}=buildFetcher({id:JAPAN_BOARD_ID});
    const { createCatalog }=await import('./catalog.js');
    const catalog=createCatalog({baseData:{},baseUrl:root,fetcher,packSnapshot:snapshot});
    try { return await read(catalog); }
    finally { catalog.destroy(); }
  }
  function resolveWorkAliases(mapId,ids,carried) {
    if (mapId!==JAPAN_BOARD_ID || !ids.length) return {};
    return withJapanTerrain(catalog=>catalog.resolvePlaceAliases(ids,carried));
  }
  async function resolveWorkParent(mapId,id) {
    let row;
    if (mapId===JAPAN_BOARD_ID) row=await withJapanTerrain(catalog=>catalog.resolveTerrain(id));
    else if (BOARD_DEFINITIONS.some(board=>board.id===mapId)) {
      const board=await loadBoardForMap(mapId,mapId);
      row=[...board.groups,...board.places].find(item=>item.id===id);
    }
    if (!row) return null;
    const {spatialParentIds}=await import('./map-document-composition.js');
    return spatialParentIds(row)[0] || null;
  }
  async function validatePlacement(file,index,selection){
    const pair=selection || await library.resolveSelection(file.mapId,index,{ runtime:true });
    const board=await loadBoardForMap(file.mapId,pair.baseBoardId || file.mapId);
    if(board.id===JAPAN_BOARD_ID && manager)await loadRegionPacks();
    const works=worksForMountedRegion(board,pair.works);
    const placed={...board,maps:pair.mapFile?.sheets || board.maps,work:works?.at(-1) || null,works,mapFile:pair.mapFile,
      knownWorkPlaceIds:pair.knownWorkPlaceIds,mapWithdrawals:pair.withdrawnIds || []};
    const identity=!pair.ephemeral && board.id===JAPAN_BOARD_ID && manager ? await packSha256(packJsonBytes([
      PLACE_CACHE_FORMAT,'work-owner-v4',core.version,file.mapId,pair.layerHashes,pair.geometry?.release?.hash,placed.mapWithdrawals,
      [pair.mapFile,...works].filter(Boolean).map(part => [part.workId, readPackAttributes(part)]),
      pair.knownWorkPlaceIds,placementRuntimeKey({mapId:board.id,baseBoardId:board.baseBoardId}),currentMetroNames()])) : null;
    const remembered=identity && await compositions.read(file.mapId,identity);
    if(remembered)return {board:placed,content:remembered,...pair};
    const {fetcher,snapshot}=buildFetcher(placed);
    const baseData=board.id===JAPAN_BOARD_ID ? await (await fetcher(new URL('data/runtime/runtime.json',root))).json() : {};
    const {resolveMapContent}=await import('./map-place-composition.js');
    // 导出与工程预览用同一份公开地理资料。这里只查原表，不读工程叠加后的地点。
    const terrainCatalog=editor?.editorOnly && board.id===JAPAN_BOARD_ID ? workspace?.catalog : undefined;
    const resolved=await resolveMapContent(placed,{baseData,baseUrl:root,fetcher,packSnapshot:snapshot,startupThread,terrainCatalog});
    // Stored before the caller receives the rows it may go on to edit.
    if(identity)await compositions.write(file.mapId,identity,resolved.content);
    return {...resolved,...pair};
  }
  async function copyFromPublicBoard(args){
    const baseId=args.sourceBaseBoardId || args.sourceMap?.baseBoardId || args.sourceWork?.mapId;
    const mapId=args.sourceMap?.mapId || args.sourceWork?.mapId || baseId;
    const board=await loadBoardForMap(mapId,baseId);
    if(board.id===JAPAN_BOARD_ID && manager)await loadRegionPacks();
    const {fetcher,snapshot}=buildFetcher(board);
    const baseData=board.id===JAPAN_BOARD_ID ? await (await fetcher(new URL('data/runtime/runtime.json',root))).json() : {};
    return copyPublicationsFromRuntime(args,{board,baseData,baseUrl:root,fetcher,packSnapshot:snapshot,knownBoards:BOARD_DEFINITIONS.map(item=>item.id)});
  }
  function placementRuntimeKey(selection){
    if((selection.mapId || selection.baseBoardId)!==JAPAN_BOARD_ID || !manager)return selection.baseBoardId;
    const state=manager.getRuntimeSnapshot();
    return JSON.stringify([state.schemaVersion,state.manifests?.map(item=>[item.id,item.contentSha256 || item.version])]);
  }
  async function buildWorkspace(resolvedContent) {
    const waitingForRegion = packages.required;
    const works=worksForMountedRegion(active.board,active.board.works);
    const board = waitingForRegion ? {...active.board,work:null,works:[],mapFile:null,mapWithdrawals:[],bundledFavoriteIds:[]}
      : {...active.board,works,work:works?.at(-1) || null,bundledFavoriteIds:(works || []).flatMap(library.bundledFavoriteIds)};
    if(!resolvedContent && !waitingForRegion && (board.work || board.mapFile))
      resolvedContent=(await library.prepareSelection(board.mapId,authorIndex,{runtime:true})).resolved;
    const {startLivingJapan:mount} = await import('./app.js');
    const {fetcher,snapshot} = buildFetcher();
    const names = manager || editor ? {} : undefined;
    const officialJapan = isJapan() && board.mapId===JAPAN_BOARD_ID;
    workspace = await mount({baseUrl:root,context:readLiveContext,store:active.store,board,entry,fetcher,readAuthorBody:library.readAuthorBody,sharedMaterialTransportFor:transportFor,interfacePreferences:mapPreferences,localWorks:contentFiles,
      usesOfficialJapanEvents:officialJapan,usesOfficialJapanVenues:officialJapan,bundledMaterialFetcher,
      packSnapshot:snapshot,startupThread,placeCacheFormat:waitingForRegion ? undefined : PLACE_CACHE_FORMAT,packages:manager?packages:undefined,metroNames:names,updates,updateNotices,resolvedContent:waitingForRegion?undefined:resolvedContent});
    entry.setError?.(null);
  }
  function bind(profile) {
    active = profile;
    launcherStore.use(profile.store);
  }
  async function replaceWorkspace(next, beforeMount,resolvedContent,regionToken) {
    if (workspace && !(await workspace.canLeave())) return false;
    await workspace?.session?.runtime.capturePersonalPlaces?.();
    const previous = active, wasOpen = workspace?.isOpen(), viewport = document.getElementById('living-japan-viewport');
    if (viewport) viewport.inert = true;
    // LJ-WORKSPACE-ROLLBACK-20261119
    let destroyedOld = false, remembering = false;
    const mount = async token => {
      await beforeMount?.(token);
      workspace?.destroy(); workspace = null; destroyedOld = true;
      if (next) bind(next);
      await buildWorkspace(resolvedContent);
      if (wasOpen && !packages.required) await workspace.open({offerTour:false});
      if (next) { remembering = true; await profiles.remember(next.board.mapId); }
    };
    try {
      if (!next && manager?.applyWithWorkspace) await manager.applyWithWorkspace(mount,regionToken);
      else await mount();
      return true;
    } catch (error) {
      if (destroyedOld) {
        workspace?.destroy(); workspace = null; bind(previous);
        try {
          if (remembering) await profiles.remember(previous.board.mapId);
          await buildWorkspace();
          if (wasOpen && !packages.required) await workspace.open({offerTour:false});
        } catch (restoreError) {
          const failure = new Error(error.message + '；恢复工作区时：' + restoreError.message, {cause:new AggregateError([error,restoreError])});
          entry.setError?.(failure); throw failure;
        }
      }
      entry.setError?.(error);
      throw error;
    } finally { if (viewport) viewport.inert = false; }
  }
  async function applyAuthorChange(mapId,index,commit,resolvedContent) {
    return serialize(async()=>{
      if(active.board.mapId!==mapId){await commit();return true;}
      const next=await prepareBoard(mapId,index,active.store,resolvedContent);
      return replaceWorkspace(next,commit,resolvedContent);
    });
  }
  async function refreshMaps(){
    authorIndex=await library.list();
    profiles.registerMaps(authorIndex.maps);
    panel?.setBoards?.(choices());
  }
  // LJ-R28-WORK-LIST: the chooser waits for confirmed edits, including the map registration that follows the write.
  const pendingWorkChanges = new Set();
  function trackWorkChange(operation, refreshSelection = false) {
    const change = operation.then(async result => {
      if (refreshSelection || result === true || result?.changed) await refreshMaps();
      return result;
    });
    pendingWorkChanges.add(change);
    return change.finally(() => pendingWorkChanges.delete(change));
  }
  const contentFiles={...library, selectBoard,
    async list() {
      await Promise.allSettled([...pendingWorkChanges]);
      return library.list();
    },
    install: (...args) => trackWorkChange(library.install(...args)),
    installDownloaded: (...args) => trackWorkChange(library.installDownloaded(...args)),
    select: (...args) => trackWorkChange(library.select(...args), true),
    setMapGeometry: (...args) => trackWorkChange(library.setMapGeometry(...args)),
    useBundledWork: (...args) => trackWorkChange(library.useBundledWork(...args)),
    setWorkEnabled: (...args) => trackWorkChange(library.setWorkEnabled(...args)),
    setStageBoost: (...args) => trackWorkChange(library.setStageBoost(...args)),
    moveEnabledWork: (...args) => trackWorkChange(library.moveEnabledWork(...args))
  };
  function selectBoard(id) {
    return serialize(async () => {
      if (id === active.board.mapId) { if (!workspace) await buildWorkspace(); return true; }
      const currentIndex = await library.list();
      authorIndex=currentIndex; profiles.registerMaps(currentIndex.maps);
      const next = await prepareBoard(id,currentIndex);
      if (next.board.id === JAPAN_BOARD_ID && manager) await loadRegionPacks();
      return replaceWorkspace(next);
    });
  }
  function changePackages(action, token) {
    return serialize(async () => isJapan() ? replaceWorkspace(null,action,undefined,token) : action(token));
  }
  ready = (async()=>{
    if (editor) {
      emptyRuntime=editor.emptyRuntime;
      return buildWorkspace();
    }
    const response=await fetch(new URL('data/region-pack-source.json',root),{cache:'no-store'});
    if(response.ok) {
      const config=await response.json();
      const [framework,runtime]=await Promise.all([readRegionFramework(),fetch(new URL('data/empty-runtime.json',root))]);
      if(!runtime.ok) throw new Error('程序框架资料不完整，请重新安装程序');
      core=framework;emptyRuntime=await runtime.json();
      const configured=sourceUrl ?? config.catalogUrl;
      manager=createRegionPackManager({sourceUrl:configured?new URL(configured,root).href:null,requestHeaders:()=>context.getRequestHeaders?.()||{}});
      if (isJapan()) await loadRegionPacks();
      panel=createRegionPackPanel({manager,store:launcherStore,onChangePackages:changePackages,isWorkspaceOpen:()=>workspace?.isOpen(),onContinue:()=>workspace?.open(),
        boards:choices(),getBoard:()=>active.board.mapId,isJapanBoard:isJapan,onSelectBoard:selectBoard});
    } else if(response.status!==404) throw new Error('程序框架配置读取失败：'+response.status);
    updates=createUpdateManager({context,channel:testChannel,extensionName:root.pathname.split('/').filter(Boolean).at(-1),version:await readProgramVersion()});
    updateNotices=createUpdateNotices({updates,manager,
      updateProgram:()=>runExtensionUpdateAndReload({updates,checkUnsaved:()=>workspace?.canLeave() ?? true,document,window,baseUrl:root}),
      openPackUpdates:async focusId=>{
        if (manager && !manager.getState().loaded) await manager.load();
        return openPackages({focusId,updatesOnly:true});
      },
    });
    const showUpdateSummary = summary => {
      entry.setUpdateSummary?.(summary);
      unregister.setUpdateSummary?.(summary);
    };
    updateNotices.subscribe(showUpdateSummary);
    showUpdateSummary(updateNotices.getState());
    return buildWorkspace();
  })();
  try {await ready;} catch(error) {
    startupThread.active?.terminate();
    updateNotices?.destroy(); panel?.destroy(); unregister(); workspace?.destroy(); entry.destroy(); launcherStore.destroy(); throw error;
  } finally {
    startupThread.parked?.terminate();
    startupThread = null;
  }
  if (unavailableBoardId) {
    const notice = '上次选中的自定义地图（' + unavailableBoardId + '）当前未安装，已为您切回默认主地图。';
    if (typeof globalThis.toastr?.info === 'function') globalThis.toastr.info(notice);
    else {
      entry.setError(notice);
      entry.openMenu({prepareMap:false});
    }
  }
  // HD-BOARD-SOURCE · 借出已启用的公开地区资料和单独选中的底图，日常作品和个人改稿不随行。
  const activeVersions=state=>Object.entries(state.packages).filter(([,p])=>p.active).map(([id,p])=>[id,p.installed?.version]);
  const editorSources={
    list:()=>({current:active.board.mapId,boards:choices().map(({id,name,period})=>({id,name,period}))}),
    template:()=>structuredClone(emptyRuntime),
    board:id=>publicSources.board(choices().find(item=>item.id===id),authorIndex),
    observeRegions(fn){
      let seen;
      const refresh=state=>{
        const {phase,packId}=state.operation||{};
        const busy=phase&&!['paused','ready','error','awaitingApply'].includes(phase);
        const pending=state.pendingActivation||[];
        const key=JSON.stringify([activeVersions(state),busy&&packId,pending]);
        if(key===seen)return;
        seen=key;
        fn({pending,downloading:busy?packId:null});
      };
      refresh(manager.getState());
      return manager.subscribe(refresh);
    },
    async regions(previous){
      await pending;
      await loadRegionPacks();
      if(!manager.getState().ready)return null;
      const source=publicSources.regions(core,manager.getRuntimeSnapshot(),manager.reportChunkError);
      const peek=path=>workspace?.fetcher?.regionIndex===source.index ? workspace.catalog.peekPublic(path) : undefined;
      return {...await source.borrow(previous,peek),materials:bundledMaterialFetcher};
    }
  };
  return new Proxy({}, {get(_target,key){
    if(key==='editorSources' && !editor)return editorSources;
    if(key==='open')return open;if(key==='openPackages')return openPackages;
    if(key==='contentFiles')return contentFiles;
    if(key==='packManager')return manager;
    if(key==='currentBoard')return active.board;
    if(key==='selectBoard')return selectBoard;
    if(key==='destroy')return ()=>{disposed=true;onDestroy?.();updateNotices?.destroy();panel?.destroy();unregister();workspace?.destroy();entry.destroy();launcherStore.destroy();};
    return workspace?.[key];
  }});
}

