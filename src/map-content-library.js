import { cleanAuthorFile } from './author-prose.js';
import { readPackAttributes } from './work-pack-attributes.js';
import { captureWorkAnchors, effectiveWorkLayers } from './work-reserve-anchors.js';
import { withFileWriteLock } from './file-write-lock.js';
import { createContentReleases, canonicalContent } from './content-releases.js';
import { packSha256 } from './region-pack-resources.js';
import { activePlaceConditions, upgradeLegacyWorkExclusiveIds, validateContentFile } from './content-file.js';
import { isOfficialPlaceNumber, isWorkPlaceId, legacyOfficialExclusiveId, parseLegacyOfficialExclusiveId, reserveWorkPlaceId } from './place-numbers.js';
import { checkCollectionFiles, indexPublications, componentKey, samePublicationContent } from './portable-components.js';
import { copyPublications } from './publication-copy.js';
import { installDownloadedFile } from './downloaded-publication.js';

const copy = value => structuredClone(value);
const catalogName = 'living-japan-author-catalog.json';
const blank = () => ({ format: 'living-japan-author-catalog', schemaVersion: 2, maps: [] });
const workKey = (authorId, workId) => JSON.stringify([authorId, workId]);
const publishedAttributes = file => ({
  ...(file.worldCalendar && {worldCalendar:copy(file.worldCalendar)}),
  ...(file.calendarBase !== undefined ? {calendarBase:file.calendarBase} : {}),
  ...(file.fictionalStageBoost !== undefined ? {fictionalStageBoost:file.fictionalStageBoost} : {}),
});
const snapshot = geometry => geometry ? { authorId:geometry.authorId, name:geometry.name, baseBoardId:geometry.baseBoardId,
  ...publishedAttributes(geometry), ...(geometry.workId ? {workId:geometry.workId} : {}),
  release:geometry.release ? {version:geometry.release.version,hash:geometry.release.hash} : null, withdrawnIds:[...(geometry.withdrawnIds || [])] } : null;
const keyOf = work => workKey(work.authorId, work.workId);
function geometryWorkId(map, geometry) {
  if (!geometry || !map) return null;
  if (geometry.workId) return geometry.workId;
  if (geometry.baseBoardId !== 'standalone') return null;
  return map.works.find(work => work.authorId === geometry.authorId
    && map.mapId === work.authorId + '-' + work.workId)?.workId ?? null;
}
function effectiveAttributes(map, file, workId) {
  const attrs = readPackAttributes(file, map);
  const override = map.stageBoostOverrides?.[workKey(file.authorId, workId)];
  if (!file.bundled && typeof override === 'boolean') attrs.fictionalStageBoost = override;
  return attrs;
}
const lineageOf = work => work.lineageId || work.authorId + '/' + work.workId;
const enabledEntries = map => (map?.enabledWorks || []).flatMap(key => {
  const entry = map.works.find(work => keyOf(work) === key);
  return entry && !entry.bundled && entry.packKind!=='standalone-board' && (entry.targetBoardId || map.mapId)===map.mapId ? [entry] : [];
});
function effectiveEntries(map) {
  const entries = enabledEntries(map), bundle = map?.bundledWork;
  return bundle && !entries.some(work => lineageOf(work) === lineageOf(bundle)) ? [bundle, ...entries] : entries;
}
// The external artwork may choose a geometry version; the standing bundled text does not take that choice away.
const workOf = map => enabledEntries(map).at(-1);
function normalizeEnabled(map) {
  const lineages = new Set();
  map.enabledWorks = enabledEntries(map).reverse().filter(entry => {
    const lineage = lineageOf(entry);
    if (lineages.has(lineage)) return false;
    lineages.add(lineage);
    return true;
  }).reverse().map(keyOf);
}
const ownedGeometry = (map, authorId) => map.geometries.find(geometry => geometry.authorId === authorId);
function geometryOf(map, work = workOf(map)) {
  if (!map) return null;
  const choice = map.mapSelection;
  const preferred = choice?.snapshot || ownedGeometry(map,choice?.authorId);
  const authored = work && (ownedGeometry(map,work.authorId) || work.mapSnapshot);
  return (choice?.explicit ? preferred : authored) || preferred || map.geometries[0] || null;
}
function rememberGeometry(map, geometry) {
  const own = geometry && ownedGeometry(map, geometry.authorId);
  map.mapSelection = geometry && own?.release?.hash === geometry.release?.hash
    ? { authorId: geometry.authorId } : geometry ? { snapshot: snapshot(geometry) } : null;
}
function summarize(map) {
  const geometry = geometryOf(map);
  map.name = geometry?.name || map.name || map.mapId;
  map.baseBoardId = geometry?.baseBoardId || map.baseBoardId || map.mapId;
}
// LJ-INDEPENDENT-MAP-AUTHORS-20261119: geometry belongs to its author; sparse foreign works pin an immutable first-use snapshot.
function normalizeIndex(value) {
  const index = copy(value);
  for (const map of index.maps) {
    map.works ||= [];
    if (!Array.isArray(map.geometries)) {
      map.geometries = map.release ? [{ authorId: map.owner, name: map.name, baseBoardId: map.baseBoardId,
        release: copy(map.release), withdrawnIds: [...(map.withdrawnIds || [])] }] : [];
      map.mapSelection = map.geometries.length ? { authorId: map.owner } : null;
      const prior = map.geometries[0];
      for (const work of map.works) if (!ownedGeometry(map, work.authorId) && !work.mapSnapshot && prior)
        work.mapSnapshot = snapshot(prior);
      delete map.owner; delete map.release; delete map.withdrawnIds;
    }
    if (!Array.isArray(map.enabledWorks)) map.enabledWorks = map.selected ? [map.selected] : [];
    map.enabledWorks = [...new Set(map.enabledWorks)];
    delete map.selected;
    normalizeEnabled(map);
    summarize(map);
  }
  index.schemaVersion = 2;
  return index;
}
function parseContent(input) {
  if (typeof input !== 'string') return input;
  try { return JSON.parse(input.replace(/^\uFEFF/, '')); }
  catch { throw new Error('作者文件不是有效的 JSON'); }
}
function checked(input, knownBoards, options) {
  const file = parseContent(input);
  const result = validateContentFile(file, { knownBoards, ...options });
  if (!result.valid) throw Object.assign(new Error(result.errors.map(issue => issue.path + ' ' + issue.message).join('\n')), { issues: result.errors });
  return copy(activePlaceConditions(file));
}
export function createMapContentLibrary({ transportFor, knownBoards, onActiveChange,
  validatePlacement, placementKey, copyWithPublicBase, resolveWorkAliases, resolveWorkParent, loadBundledPlaces, draftOfficialEntries = null } = {}) {
  const indexFile = transportFor(catalogName);
  const bundledFiles = new Map();
  const releases = createContentReleases(filename => {
    const storage = transportFor(filename);
    return { ...storage, read: () => bundledFiles.has(filename) ? copy(bundledFiles.get(filename)) : storage.read() };
  });
  const releaseCache = new Map(), stagedReleases = new WeakMap();
  let bundledWork, bundledPreparation;
  let lastPlacement = null;
  function cacheRelease(hash, value) {
    releaseCache.delete(hash); releaseCache.set(hash, value);
    while (releaseCache.size > 8) releaseCache.delete(releaseCache.keys().next().value);
  }
  // LJ-OFFICIAL-PLACE-WORK: the published work shares the normal author identity; only account choices are saved.
  function prepareBundle() {
    if (!loadBundledPlaces) return;
    bundledPreparation ??= (async () => {
      const { work, favoriteIds, previousReleaseHashes = [] } = await loadBundledPlaces();
      const ids = new Set(work.places.flatMap(row=>(row.exclusiveEntries || [])
        .filter(entry=>parseLegacyOfficialExclusiveId(entry.id,row.id)).map(entry=>entry.id)));
      const officialLegacyEntries = {lineageId:lineageOf(work),ids};
      const file = installableFile(work,{officialLegacyEntries}), hash = await releases.hash(file), plan = await releases.planAuthor(file);
      const key = workKey(file.authorId, file.workId);
      const entry = { authorId: file.authorId, workId: file.workId, title: file.title, version: file.version,
        hash, indexHash: plan.indexHash, proseVersion: 1, lineageId:lineageOf(file) };
      bundledFiles.set('living-japan-author-release-' + hash + '.json', plan.manifest);
      for (const [id, body] of plan.bodies) bundledFiles.set('living-japan-content-block-' + id + '.json', body);
      bundledWork = { mapId:file.mapId, key, entry, favoriteIds, previousReleaseHashes, officialLegacyEntries, highWater:file.places.reduce((max,row)=>isOfficialPlaceNumber(row.id) && row.id > max ? row.id : max,'00003') };
      return bundledWork;
    })();
    return bundledPreparation;
  }
  async function withBundle(index) {
    const bundle = await prepareBundle();
    if (!bundle) return index;
    let map = index.maps.find(row => row.mapId === bundle.mapId);
    if (!map) {
      map = { mapId:bundle.mapId, baseBoardId:bundle.mapId, name:bundle.mapId,
        enabledWorks:[], mapSelection:null, geometries:[], works:[] };
      index.maps.push(map);
    }
    const slot = map.works.findIndex(work => keyOf(work) === bundle.key);
    map.bundledWork = { ...bundle.entry, bundled:true };
    if (slot === -1) {
      map.works.push(map.bundledWork);
    } else {
      // LJ-R8-BUNDLE: project an exact official predecessor and retain its stored history.
      const installed = map.works[slot];
      if (installed.hash === bundle.entry.hash || installed.version <= bundle.entry.version && bundle.previousReleaseHashes.includes(installed.hash)) {
        const { previous = [], ...prior } = installed;
        map.works[slot] = map.bundledWork = { ...map.bundledWork, installedBase:installed,
          mapSnapshot:installed.mapSnapshot, previous:installed.hash === bundle.entry.hash ? previous : [...previous,prior] };
      }
    }
    if (bundle.highWater && !(map.highWater >= bundle.highWater)) map.highWater = bundle.highWater;
    normalizeEnabled(map);
    summarize(map);
    return index;
  }
  const isBundledPlaceLineage = work => Boolean(work && bundledWork && work.mapId===bundledWork.mapId && lineageOf(work)===lineageOf(bundledWork.entry));
  function bundledFavoriteIds(work) {
    if (!isBundledPlaceLineage(work)) return [];
    const ids = new Set(work.places.map(row => row.id));
    return bundledWork.favoriteIds.filter(id => ids.has(id));
  }
  async function readIndex() {
    const value = await indexFile.read();
    if (value == null) return blank();
    if (value.format !== 'living-japan-author-catalog' || ![1, 2].includes(value.schemaVersion) || !Array.isArray(value.maps))
      throw new Error('无法读取作者文件目录');
    return normalizeIndex(value);
  }
  const authorEntries = index => index.maps.flatMap(map => map.works.flatMap(work => [work,...(work.previous || [])]));
  const needsCleaning = index => index.pendingAuthorCleanup?.length || authorEntries(index).some(entry => entry.proseVersion !== 1);
  let tail = Promise.resolve();
  function serialized(run) {
    const result = tail.then(() => withFileWriteLock(catalogName, run));
    tail = result.catch(() => {});
    return result;
  }
  async function persist(index) {
    const account = { ...index, maps:index.maps.map(({bundledWork,...map}) => ({ ...map, works:map.works.flatMap(work => work.bundled ? (work.installedBase ? [work.installedBase] : []) : [work]) })) };
    await indexFile.write(account);
    if (JSON.stringify(await indexFile.read()) !== JSON.stringify(account)) throw new Error('作者文件目录未保存，请重试');
  }
  async function cleanIndex(index) {
    if (!needsCleaning(index)) return index;
    const retired = new Map((index.pendingAuthorCleanup || []).map(ref => [ref.type+ref.hash,ref]));
    const retire = (type,hash) => retired.set(type+hash,{type,hash});
    const updated = new Map();
    for (const entry of authorEntries(index)) {
      if (entry.proseVersion === 1) continue;
      const oldHash = entry.hash;
      let next = updated.get(oldHash);
      if (!next) {
        const original = await releases.read(entry), clean = cleanAuthorFile(original);
        next = { hash:oldHash, indexHash:entry.indexHash };
        if (clean !== original || !entry.indexHash) {
          const previousBlocks = await releases.storageRefs(entry);
          const file = canonicalContent(clean), hash = await releases.hash(file), plan = await releases.planAuthor(file);
          if (!plan) throw new Error('旧地点作者记录没有指向地点作品');
          await releases.save(file,hash,plan);
          next = {hash,indexHash:plan.indexHash};
          if (hash !== oldHash) retire('release',oldHash);
          for (const id of previousBlocks) if (!plan.bodies.has(id)) retire('block',id);
        }
        updated.set(oldHash,next);
      }
      if (oldHash !== next.hash) entry.sourceHashes = [...new Set([...(entry.sourceHashes || []),oldHash])];
      Object.assign(entry,next,{proseVersion:1});
    }
    if (updated.size) {
      releaseCache.clear(); lastPlacement=null;
      if (retired.size) index.pendingAuthorCleanup = [...retired.values()];
      await persist(index);
    }
    if (retired.size) {
      const retained = new Set(), protectedBlocks = new Set();
      const protect = entry => {if(entry?.hash)retained.add(entry.hash);};
      for (const map of index.maps) {
        for (const geometry of map.geometries) {
          protect(geometry.release);
          for (const previous of geometry.release?.previous || []) protect(previous);
        }
        protect(map.mapSelection?.snapshot?.release);
        for (const work of map.works) for(const revision of [work,...(work.previous || [])]){
          protect(revision);protect(revision.mapSnapshot?.release);
        }
      }
      for(const hash of retained) for(const id of await releases.storageRefs({hash})) protectedBlocks.add(id);
      for(const ref of retired.values()){
        if (!(ref.type === 'release' ? retained : protectedBlocks).has(ref.hash)) await releases.clearRetired(ref);
      }
      delete index.pendingAuthorCleanup;
      await persist(index);
    }
    return index;
  }
  const boardAvailable = (id,map) => knownBoards.includes(id) || Boolean(map?.geometries?.length);
  async function list() {
    const index = await readIndex();
    const current = await withBundle(needsCleaning(index) ? await serialized(async()=>cleanIndex(await readIndex())) : index);
    for (const map of current.maps) {
      map.boardAvailable = boardAvailable(map.mapId,map);
      const geometry = geometryOf(map);
      if (geometry) {
        const workId = geometryWorkId(map, geometry);
        map.activeGeometry = {authorId:geometry.authorId, workId, ...effectiveAttributes(map,geometry,workId)};
      }
      for (const work of map.works) {
        work.lineageId ||= lineageOf(work);
        work.packKind ||= 'board-addon';
        work.targetBoardId ||= map.mapId;
        Object.assign(work, effectiveAttributes(map,work,work.workId));
      }
      map.enabledLineages = effectiveEntries(map).map(lineageOf);
      map.bundledEnabled = effectiveEntries(map).some(entry => entry.bundled);
    }
    return current;
  }
  async function readRelease(entry, { verify = false, runtime = false } = {}) {
    if (!entry) return null;
    const staged = stagedReleases.get(entry);
    if (staged && !verify) return copy(runtime ? staged.runtime : staged.file);
    const compact = runtime && Boolean(entry.indexHash), key = compact ? 'index:' + entry.indexHash : entry.hash;
    let pending = !verify && releaseCache.get(key);
    if (!pending) {
      pending = releases.read(entry, { runtime: compact }).then(file => {
        const options = {officialLegacyEntries:bundledWork?.officialLegacyEntries ?? null,readingStoredRelease:true};
        if (!compact) return checked(file, knownBoards,options);
        const places = file.places.map(({ authorBodyRef, ...row }) => authorBodyRef ? { ...row, body: '' } : row);
        checked({ ...file, places },knownBoards,options);
        return activePlaceConditions(file);
      });
      cacheRelease(key, pending);
    } else cacheRelease(key, pending);
    try { return copy(await pending); }
    catch (error) { if (releaseCache.get(key) === pending) releaseCache.delete(key); lastPlacement = null; throw error; }
  }
  async function validatePair(file, index, context) {
    if (!validatePlacement) return undefined;
    if (context.ephemeral) return validatePlacement(file,index,context);
    const key = JSON.stringify([context.mapId || file.mapId, context.baseBoardId, context.geometry?.release?.hash, context.layerHashes,
      [context.mapFile, ...(context.works || [])].filter(Boolean).map(part => readPackAttributes(part,context)),
      context.withdrawnIds, context.knownWorkPlaceIds, await placementKey?.(context)]);
    if (lastPlacement?.key === key) return copy(lastPlacement.value);
    const value = await validatePlacement(file, index, context);
    lastPlacement = { key, value:copy(value) };
    return value;
  }
  async function validatePublication(file,index,context) {
    await validatePair(file,index,context);
    if (!context.work) return;
    const local = new Set(file.places.map(row=>row.id));
    const external = new Set(file.places.map(row=>row.parentId).filter(id=>isWorkPlaceId(id) && !local.has(id)));
    if (!external.size) return;
    const map = index.maps.find(item=>item.mapId===file.mapId);
    const others = effectiveEntries(map).filter(entry=>lineageOf(entry)!==lineageOf(file));
    if (!others.some(entry=>entry.workPlaceIds?.some(id=>external.has(id)) || !entry.workPlaceIds && !entry.bundled)) return;
    const active = await Promise.all(others.map(entry=>readRelease(entry,{runtime:true})));
    if (active.some(work=>work.places.some(row=>external.has(row.id))))
      await validatePair(file,index,{...context,works:[...active,context.work],ephemeral:true});
  }
  async function active(mapId, index, options) {
    const map = (index || await list()).maps.find(item => item.mapId === mapId);
    return readRelease(effectiveEntries(map).at(-1),options);
  }
  async function resolveSelection(mapId, index, { replacement, ...options } = {}) {
    const current = index || await list(), map = current.maps.find(item => item.mapId === mapId);
    const geometry = geometryOf(map), entries = boardAvailable(mapId,map) ? effectiveEntries(map) : [];
    const read = (entry, opts) => entry && replacement?.hash === entry.hash ? replacement.file : readRelease(entry,opts);
    const [works, storedMap] = await Promise.all([
      Promise.all(entries.map(async entry=>{
        const file = await read(entry,options);
        const layer = entry.bundled ? {...file,bundled:true} : file;
        return {...layer,...effectiveAttributes(map,layer,layer.workId)};
      })),
      read(geometry?.release),
    ]);
    const mapWorkId = geometryWorkId(map,geometry);
    const mapFile = storedMap && {...storedMap, ...effectiveAttributes(map,storedMap,mapWorkId),
      ...(mapWorkId ? {workId:mapWorkId} : {})};
    return { mapId, work:works.at(-1) || null, works, mapFile,
      layerHashes:entries.map(entry => options.runtime && entry.indexHash || entry.hash),
      knownWorkPlaceIds:[...new Set((map?.works || []).flatMap(entry=>entry.workPlaceIds || []))],
      geometry: snapshot(geometry), baseBoardId: geometry?.baseBoardId || map?.baseBoardId || mapId,
      withdrawnIds: [...(geometry?.withdrawnIds || [])] };
  }
  const mapFile = async (mapId, index) => {
    const map = (index || await list()).maps.find(item => item.mapId === mapId);
    return readRelease(geometryOf(map)?.release);
  };
  async function versionEntry({ type, mapId, authorId, workId, version, hash }) {
    const map = (await list()).maps.find(item => item.mapId === mapId);
    if (!map) return null;
    const record = type === 'map' ? ownedGeometry(map, authorId)?.release
      : type === 'places' ? map.works.find(work => work.authorId === authorId && work.workId === workId) : null;
    if (!record) return null;
    const matches = entry => (version === undefined || entry.version === version) && (hash === undefined || entry.hash === hash || entry.sourceHashes?.includes(hash));
    return matches(record) ? record : record.previous?.findLast(matches);
  }
  const readVersion = async args => readRelease(await versionEntry(args));
  const verifyVersion = async args => readRelease(await versionEntry(args), { verify:true });
  async function prepareSelection(mapId, index, options) {
    const current = index || await list(), pair = await resolveSelection(mapId, current, options);
    return { ...pair, resolved:(pair.work || pair.mapFile) ? await validatePair(pair.work || pair.mapFile, current, pair) : undefined };
  }
  function transaction(mapId, edit) {
    const run = async () => {
      const previous = await withBundle(await cleanIndex(await readIndex())), next = copy(previous), changed = await edit(next);
      if (changed === false || changed?.sameVersionModified) return changed;
      if (changed?.stop) return changed.stop;
      next.maps.forEach(summarize);
      const selection = index => {
        const map = index.maps.find(item => item.mapId === mapId);
        const geometry = geometryOf(map), mapWorkId = geometryWorkId(map,geometry);
        return JSON.stringify([geometry && [geometry.release?.hash, mapWorkId, effectiveAttributes(map,geometry,mapWorkId)],
          effectiveEntries(map).map(work=>[work.hash,effectiveAttributes(map,work,work.workId)])]);
      };
      const apply = async (saveMaterials,refreshMaterials=false) => {
        let attempted=false;
        const commit = async () => {
          for (const save of changed?.saves || []) await save();
          attempted=true;
          await persist(next);
          await saveMaterials?.();
        };
        try {
          if (onActiveChange && (refreshMaterials || selection(previous) !== selection(next))) {
            if (await onActiveChange(mapId, next, commit, changed?.resolved) === false) return false;
          } else await commit();
        } catch (error) {
          if (attempted) await persist(previous);
          throw error;
        }
        const pending=(changed?.resolved?.content || changed?.resolved)?.pendingPlaceDependencies;
        if (pending?.length) return {changed:true,...changed?.receipt,pendingPlaceDependencies:pending};
        return changed?.receipt || true;
      };
      return changed?.withMaterials ? changed.withMaterials(apply) : apply();
    };
    return serialized(run);
  }
  function installableFile(input, options) {
    const validated = cleanAuthorFile(checked(input,knownBoards,{officialLegacyEntries:bundledWork?.officialLegacyEntries ?? null,...options}));
    if (!['living-japan-map', 'living-japan-author-places'].includes(validated.format))
      throw new Error('该文件可校验；对应的本地启用功能留待后续版本');
    return canonicalContent(validated);
  }
  function installedRelease(map, file) {
    if (!map) return null;
    if (file.format === 'living-japan-map') return ownedGeometry(map, file.authorId)?.release;
    return map.works.find(work => workKey(work.authorId, work.workId) === workKey(file.authorId, file.workId));
  }
  // LJ-008: both preflight and locked installation use the same version decision.
  function installDecision(file, existing, hash) {
    if (existing?.hash === hash) return { duplicate: true };
    if (existing?.version !== file.version) return { duplicate: false };
    return { sameVersionModified: true, version: file.version, currentHash: existing.hash };
  }
  async function inspectInstall(input) {
    await prepareBundle();
    const file = installableFile(input);
    const index = await list();
    const map = index.maps.find(item => item.mapId === file.mapId);
    return {...installDecision(file, installedRelease(map,file),await releases.hash(file)),
      ...(file.format !== 'living-japan-map' && !boardAvailable(file.mapId,map) ? {missingBoard:file.mapId} : {})};
  }
  async function preflightCollection(collection, inputs) {
    const status = checkCollectionFiles(collection, inputs);
    const offered = indexPublications(inputs);
    return Promise.all(status.map(async ref => {
      if (!ref.available || !['map', 'places'].includes(ref.type)) return ref;
      const file = offered.get(componentKey(ref) + '@' + ref.version).file;
      return { ...ref, ...await inspectInstall(file) };
    }));
  }
  async function install(input, {bundle, ...options} = {}) {
    await prepareBundle();
    const file = installableFile(input), hash = await releases.hash(file);
    if (!bundle) return transaction(file.mapId,index=>installPart(index,file,hash,options));
    const paired = bundle.placesFile && installableFile(bundle.placesFile);
    const places = paired || (file.format === 'living-japan-author-places' ? file : null);
    if (paired && (file.format!=='living-japan-map' || paired.format!=='living-japan-author-places' || paired.mapId!==file.mapId))
      throw Error('底图和地点属于不同板块，请核对作品包。');
    const parts = [[file,hash]];
    if (paired) parts.push([paired,await releases.hash(paired)]);
    // HD-BUNDLE-COMMIT · 底图、地点和词条共用一次确认，全部核对通过才发布目录。
    return transaction(file.mapId, async index => {
      const saves=[];
      for (const [part,digest] of parts) {
        const result=await installPart(index,part,digest,options,saves);
        if (result?.sameVersionModified) throw Error('已装版本的内容有变化，整套保留原样。请核对后重新载入。');
        if (result?.stop) return result;
      }
      const map=workMap(index,file.mapId);
      let enabled;
      if (bundle.enable && places) {
        enabled=await changeWorkEnabled(file.mapId,index,map,places.authorId,places.workId,true,options);
        if (enabled?.stop) return enabled;
      }
      const resolved=enabled?.resolved || (await prepareSelection(file.mapId,index,{runtime:true})).resolved;
      return {saves,resolved,withMaterials:bundle.withMaterials,receipt:enabled?.receipt || {changed:true}};
    });
  }
  async function installPart(index,file,hash,{allowOverwriteSameVersion=false,expectedSameVersionHash,pairedWorkId,...options},saves) {
    let map = index.maps.find(item => item.mapId === file.mapId);
    const isMap = file.format === 'living-japan-map';
    if (!map) {
      map = { mapId: file.mapId, baseBoardId: isMap ? file.baseBoardId : file.mapId,
        enabledWorks: [], mapSelection: null, geometries: [], works: [] };
      index.maps.push(map);
    }
    const geometry = ownedGeometry(map, file.authorId);
    const existing = installedRelease(map, file);
    const decision = installDecision(file, existing, hash);
    if (decision.duplicate) {
      if (!isMap || !pairedWorkId || geometry.workId) return false;
      geometry.workId = pairedWorkId;
      return {};
    }
    if (existing && file.version < existing.version) throw new Error('不能用旧版本替换当前已安装版本');
    if (decision.sameVersionModified && (!allowOverwriteSameVersion ||
      expectedSameVersionHash !== undefined && expectedSameVersionHash !== decision.currentHash)) return decision;
    const plan = isMap ? null : await releases.planAuthor(file);
    if (isMap) map.highWater = file.places.reduce((maximum,row)=>isOfficialPlaceNumber(row.id) && row.id > maximum ? row.id : maximum,map.highWater || '00003');
    const revision = { version: file.version, hash, ...(plan ? { indexHash: plan.indexHash,proseVersion:1 } : {}) };
    if (existing) revision.previous = [...(existing.previous || []), { version: existing.version, hash: existing.hash,
      ...(existing.indexHash ? { indexHash: existing.indexHash,proseVersion:existing.proseVersion } : {}),
      ...(existing.sourceHashes ? {sourceHashes:existing.sourceHashes} : {}),
      ...(!isMap ? {mapSnapshot:snapshot(geometry || existing.mapSnapshot || geometryOf(map,existing))} : {withdrawnIds:[...(geometry?.withdrawnIds || [])]}) }];
    let context, activation, enableUpdate;
    if (isMap) {
      const prior = await readRelease(existing), current = new Set(file.places.map(row => row.id));
      const withdrawn = new Set([...(geometry?.withdrawnIds || []), ...(file.withdrawnIds || [])]);
      for (const row of prior?.places || []) if (!current.has(row.id)) withdrawn.add(row.id);
      for (const id of current) withdrawn.delete(id);
      const nextGeometry = { authorId: file.authorId, name: file.mapName, baseBoardId: file.baseBoardId,
        ...publishedAttributes(file), ...(file.workId || pairedWorkId ? {workId:file.workId || pairedWorkId} : {}),
        release: revision, withdrawnIds: [...withdrawn].sort() };
      context = { mapFile:file, works:[], geometry:nextGeometry, baseBoardId:nextGeometry.baseBoardId,
        withdrawnIds:nextGeometry.withdrawnIds, layerHashes:[] };
      if (geometry) map.geometries.splice(map.geometries.indexOf(geometry),1,nextGeometry); else map.geometries.push(nextGeometry);
      if (!map.mapSelection) map.mapSelection = { authorId: file.authorId };
    } else {
      const selectedGeometry = geometry || existing?.mapSnapshot || geometryOf(map);
      const entry = { authorId:file.authorId, workId:file.workId, title:file.title, lineageId:lineageOf(file), ...revision,
        ...publishedAttributes(file),
        packKind:file.packKind || 'board-addon',targetBoardId:file.targetBoardId || file.mapId,
        ...(file.requiredRegionPackIds?.length ? {requiredRegionPackIds:file.requiredRegionPackIds} : {}),
        ...(file.basedOn ? {basedOn:file.basedOn} : {}),
        workPlaceIds:file.places.map(row=>row.id).filter(isWorkPlaceId),
        ...(!geometry && selectedGeometry ? { mapSnapshot: snapshot(selectedGeometry) } : {}) };
      const mapFile = await readRelease(selectedGeometry?.release);
      const work = releases.runtimeWork(plan.manifest);
      context = { mapId:file.mapId, mapFile, work, works:[work], layerHashes:[plan.indexHash],
        geometry:snapshot(selectedGeometry), baseBoardId:selectedGeometry?.baseBoardId || map.baseBoardId,
        withdrawnIds:[...(selectedGeometry?.withdrawnIds || [])] };
      enableUpdate = existing && !existing.bundled && map.enabledWorks.includes(keyOf(existing));
      if (enableUpdate) {
        activation=await planEnable(map,entry,work,hash);
        if (activation.standalonePending || activation.missingBoard) return {stop:activation};
        if (needsDecision(activation,options)) return {stop:{...activation,needsConflict:true}};
      }
      if (existing && !existing.bundled) {
        delete existing.sourceHashes; delete existing.basedOn; delete existing.requiredRegionPackIds;
        delete existing.calendarBase; delete existing.fictionalStageBoost; delete existing.worldCalendar;
        Object.assign(existing,entry);
      } else if (existing) map.works.splice(map.works.indexOf(existing),1,entry);
      else map.works.push(entry);
      if (enableUpdate && activation.conflicts?.length) applyEnableOrder(map,entry,activation,options.decision);
      normalizeEnabled(map);
    }
    if (isMap || boardAvailable(file.mapId,map) && file.packKind!=='standalone-board') await validatePublication(file,index,context);
    const applies = isMap ? geometryOf(map)?.release?.hash === hash : effectiveEntries(map).some(entry=>entry.hash === hash);
    const resolved = !saves && applies ? (await prepareSelection(file.mapId,index,{runtime:true,replacement:{hash,file:context.work || file}})).resolved : undefined;
    const save=async () => {
      await releases.save(file,hash,plan);
      cacheRelease(plan ? 'index:' + plan.indexHash : hash,Promise.resolve(copy(context.work || file)));
    };
    if (saves) {
      stagedReleases.set(installedRelease(map,file),{file,runtime:context.work || file});
      saves.push(save);
    } else await save();
    return { resolved };
  }
  function workMap(index,mapId) {
    const map = index.maps.find(item=>item.mapId===mapId);
    if (!map) throw new Error('该地图尚未安装作者文件');
    return map;
  }
  function installedWork(map,authorId,workId) {
    const entry = map.works.find(work=>work.authorId===authorId && work.workId===workId);
    if (!entry) throw new Error('请从本地图已安装的作者作品中选择');
    return entry;
  }
  function select(mapId, authorId, workId) {
    return transaction(mapId,async index => {
      const map = workMap(index,mapId);
      if (workId != null && !installedWork(map,authorId,workId).bundled) {
        return changeWorkEnabled(mapId,index,map,authorId,workId,true,{receipt:false});
      }
      const before = JSON.stringify([map.enabledWorks,geometryOf(map)?.release?.hash,map.mapSelection]);
      if (workId == null && authorId != null) {
        const geometry = ownedGeometry(map,authorId);
        if (!geometry) throw new Error('请从本地图已安装的制图作者中选择');
        map.mapSelection = {authorId};
      } else rememberGeometry(map,geometryOf(map));
      map.enabledWorks = workId == null ? [] : enabledEntries(map)
        .filter(entry => lineageOf(entry) !== lineageOf(map.bundledWork)).map(keyOf);
      if (JSON.stringify([map.enabledWorks,geometryOf(map)?.release?.hash,map.mapSelection]) === before) return false;
      return { resolved:(await prepareSelection(mapId,index,{runtime:true})).resolved };
    });
  }
  function setMapGeometry(mapId,authorId) {
    return transaction(mapId,async index => {
      const map = workMap(index,mapId);
      if (authorId != null && !ownedGeometry(map,authorId)) throw new Error('请从本地图已安装的制图作者中选择');
      const preference = authorId == null ? null : {authorId,explicit:true};
      if (JSON.stringify(map.mapSelection) === JSON.stringify(preference)) return false;
      map.mapSelection = preference;
      return { resolved:(await prepareSelection(mapId,index,{runtime:true})).resolved };
    });
  }
  function workReceipt(work) {
    return {authorId:work.authorId,workId:work.workId,title:work.title};
  }
  async function restoreBundle(mapId,index,map) {
    const official = map.bundledWork;
    if (!official) return false;
    const replaced = enabledEntries(map).filter(work=>lineageOf(work)===lineageOf(official));
    if (!replaced.length) return false;
    const keys = new Set(replaced.map(keyOf));
    map.enabledWorks = map.enabledWorks.filter(key=>!keys.has(key));
    return { resolved:(await prepareSelection(mapId,index,{runtime:true})).resolved,
      receipt:{ changed:true,replaced:replaced.map(workReceipt) } };
  }
  function useBundledWork(mapId) {
    return transaction(mapId,index=>restoreBundle(mapId,index,workMap(index,mapId)));
  }
  function authoredFootprint(work,aliases) {
    const edits = new Set(work.places.filter(row=>Object.keys(row).length>1).map(row=>row.id));
    const withdrawn = new Set(work.withdrawnPlaceIds || []);
    const parents = new Map(work.places.filter(row=>Object.hasOwn(row,'parentId')).map(row=>[row.id,row.parentId]));
    const dependencies=new Map((work.placeDependencies || []).map(ref=>[aliases[ref.placeId] || ref.placeId,ref]));
    const rows=new Map(work.places.map(row=>[row.id,row]));
    return {work,edits,withdrawn,parents,dependencies,rows};
  }
  function editedParts(row) {
    const fields=Object.keys(row).filter(key=>!['id','exclusiveEntries','withdrawnExclusiveEntryIds','withdrawnLegacyOfficialEntries'].includes(key));
    const entries=[...(row.exclusiveEntries || []).map(entry=>legacyOfficialExclusiveId(entry.legacyOfficialEntry) || entry.id),
      ...(row.withdrawnExclusiveEntryIds || []),...(row.withdrawnLegacyOfficialEntries || []).map(legacyOfficialExclusiveId)];
    return new Set([...fields,...entries]);
  }
  function overlappingEdit(left,right,id,stack) {
    const a=left.dependencies.get(id), b=right.dependencies.get(id);
    if (!a && !b) return true;
    const follows=(ref,source)=>{
      const seen=new Set();
      while (ref && !seen.has(ref)) {
        if (keyOf(ref)===keyOf(source.work)) return true;
        seen.add(ref);
        ref=stack.get(keyOf(ref))?.dependencies.get(id);
      }
      return false;
    };
    if (follows(a,right) || follows(b,left)) return false;
    const parts=editedParts(left.rows.get(id));
    return [...editedParts(right.rows.get(id))].some(key=>parts.has(key));
  }
  async function conflictIds(left,right,parentOf,stack) {
    const ids = new Set();
    for (const id of left.edits)
      if (right.withdrawn.has(id) || right.edits.has(id) && overlappingEdit(left,right,id,stack)) ids.add(id);
    for (const id of left.withdrawn) if (right.edits.has(id) || right.withdrawn.has(id)) ids.add(id);
    async function findWithdrawnParents(writer,removals) {
      if (!removals.size) return;
      for (const id of writer.edits) {
        let parent = writer.parents.has(id) ? writer.parents.get(id) : await parentOf(id);
        const seen = new Set([id]);
        while (parent && !seen.has(parent)) {
          if (removals.has(parent)) ids.add(parent);
          seen.add(parent);
          parent = await parentOf(parent);
        }
      }
    }
    await findWithdrawnParents(left,right.withdrawn);
    await findWithdrawnParents(right,left.withdrawn);
    return [...ids].sort();
  }
  async function planEnable(map, entry, incoming, hash=entry.hash) {
    const target = entry.targetBoardId || map.mapId;
    if (!boardAvailable(target,map)) return {missingBoard:target};
    if ((entry.packKind || incoming.packKind) === 'standalone-board') return {standalonePending:true};
    const selected = enabledEntries(map);
    const others = selected.filter(other=>lineageOf(other)!==lineageOf(entry));
    if (!others.length) return {conflicts:[]};
    const files = await Promise.all(others.map(other=>readRelease(other,{runtime:true})));
    const layers = [incoming,...files];
    const checksParentChain = layers.some(layer=>layer.withdrawnPlaceIds?.length);
    const geometry = checksParentChain ? await readRelease(geometryOf(map)?.release) : null;
    const effective = await effectiveWorkLayers(layers,geometry,[],
      (ids,carried)=>resolveWorkAliases?.(target,ids,carried));
    const [candidate,...active] = effective.works;
    const left = authoredFootprint(candidate,effective.aliases), otherFootprints = active.map(work=>authoredFootprint(work,effective.aliases));
    const stack=new Map([left,...otherFootprints].map(footprint=>[keyOf(footprint.work),footprint]));
    const ancestry = new Map((effective.mapFile?.places || []).filter(row=>Object.hasOwn(row,'parentId')).map(row=>[row.id,row.parentId]));
    for (const footprint of [...otherFootprints,left]) for (const [id,parent] of footprint.parents) ancestry.set(id,parent);
    const fetched = new Map();
    const parentOf = id => {
      if (ancestry.has(id)) return ancestry.get(id);
      if (!fetched.has(id)) fetched.set(id,Promise.resolve(resolveWorkParent?.(target,id)));
      return fetched.get(id);
    };
    const matches = await Promise.all(others.map(async (other,index) => {
      const placeIds = await conflictIds(left,otherFootprints[index],parentOf,stack);
      return placeIds.length ? {...workReceipt(other),placeIds} : null;
    }));
    const conflicts = matches.filter(Boolean).reverse();
    const conflictToken = conflicts.length ? JSON.stringify([hash,selected.map(item=>[keyOf(item),item.hash]),conflicts]) : null;
    return {conflicts,conflictToken};
  }
  async function inspectWorkEnable(mapId,authorId,workId) {
    const map = workMap(await list(),mapId), entry = installedWork(map,authorId,workId);
    return planEnable(map,entry,await readRelease(entry,{runtime:true}));
  }
  const choices = new Set(['replace','prefer-new','prefer-existing']);
  function needsDecision(plan, options) {
    return plan.conflicts?.length > 0 && (!choices.has(options.decision) || options.conflictToken !== plan.conflictToken);
  }
  function applyEnableOrder(map, entry, plan, decision) {
    const key = keyOf(entry), current = enabledEntries(map);
    const firstSame = current.findIndex(row=>lineageOf(row)===lineageOf(entry));
    const collided = new Set(plan.conflicts?.map(keyOf));
    const order = current.filter(row=>lineageOf(row)!==lineageOf(entry) && !(decision==='replace' && collided.has(keyOf(row)))).map(keyOf);
    let index = firstSame < 0 ? order.length : Math.min(firstSame,order.length);
    if (collided.size) {
      if (decision==='prefer-new') index=order.findLastIndex(item=>collided.has(item))+1;
      else if (decision==='prefer-existing') index=order.findIndex(item=>collided.has(item));
      else if (decision==='replace') index=order.length;
    }
    order.splice(index,0,key);
    map.enabledWorks=order;
  }
  async function changeWorkEnabled(mapId,index,map,authorId,workId,enabled,options={}) {
    const entry = installedWork(map,authorId,workId), key = keyOf(entry);
    if (entry.bundled) return enabled ? restoreBundle(mapId,index,map) : false;
    if (map.enabledWorks.includes(key) === enabled) return false;
    const previous = effectiveEntries(map);
    if (enabled) {
      const plan = await planEnable(map,entry,await readRelease(entry,{runtime:true}));
      if (plan.missingBoard || plan.standalonePending) return {stop:plan};
      if (needsDecision(plan,options)) return {stop:{...plan,needsConflict:true}};
      applyEnableOrder(map,entry,plan,options.decision);
    } else map.enabledWorks = map.enabledWorks.filter(item=>item!==key);
    const selection = await prepareSelection(mapId,index,{runtime:true});
    if (options.receipt===false) return {resolved:selection.resolved};
    const replaced = enabled ? previous.filter(work=>lineageOf(work)===lineageOf(entry) && (work.bundled || keyOf(work)!==key)).map(workReceipt) : [];
    const content = selection.resolved?.content || selection.resolved;
    return {resolved:selection.resolved, receipt:{changed:true,replaced,
      ...(content?.missingReserveIds?.length ? {missingReserve:true} : {}),
      ...(content?.missingRegionPackIds?.length ? {missingRegionPackIds:content.missingRegionPackIds} : {})}};
  }
  function setWorkEnabled(mapId,authorId,workId,enabled,options) {
    return transaction(mapId,index=>changeWorkEnabled(mapId,index,workMap(index,mapId),authorId,workId,Boolean(enabled),options));
  }
  function setStageBoost(mapId, authorId, workId, enabled) {
    return transaction(mapId, async index => {
      const map = workMap(index,mapId);
      const entry = workId == null ? ownedGeometry(map,authorId) : installedWork(map,authorId,workId);
      if (!entry || entry.bundled) throw new Error('请选择已安装的作者作品或底图。');
      const id = workId ?? geometryWorkId(map,entry);
      if (effectiveAttributes(map,entry,id).fictionalStageBoost === enabled) return false;
      (map.stageBoostOverrides ||= {})[workKey(authorId,id)] = enabled;
      const geometry = geometryOf(map);
      const inUse = effectiveEntries(map).some(work => work.authorId === authorId && work.workId === id)
        || (geometry?.authorId === authorId && geometryWorkId(map,geometry) === id);
      return inUse ? {resolved:(await prepareSelection(mapId,index,{runtime:true})).resolved} : {};
    });
  }
  function moveEnabledWork(mapId,authorId,workId,delta) {
    return transaction(mapId,async index => {
      const map = workMap(index,mapId), i = map.enabledWorks.indexOf(workKey(authorId,workId)), j = i + delta;
      if (i < 0 || !Number.isInteger(delta) || i === j || j < 0 || j >= map.enabledWorks.length) return false;
      const [key] = map.enabledWorks.splice(i,1);
      map.enabledWorks.splice(j,0,key);
      return { resolved:(await prepareSelection(mapId,index,{runtime:true})).resolved };
    });
  }
  async function prepareDraftPreview(drafts,mapId) {
    const index = await list();
    const pair = await resolveSelection(mapId,index,{runtime:true});
    const works = [...pair.works,...drafts.filter(file=>file.mapId===mapId)];
    const work = works.at(-1) || null;
    const placement = work || pair.mapFile;
    return placement ? validatePair(placement,index,{...pair,works,work,ephemeral:true}) : null;
  }
  function checkDraftText(file) {
    for (const row of file.places) {
      if (typeof row.body === 'string' && !row.body.trim()) throw new Error('地点 ' + row.id + ' 的常驻正文是空白，请填写或移出该项');
      if (row.exclusiveEntries?.some(entry=>!entry.body?.trim())) throw new Error('地点 ' + row.id + ' 有未填写正文的专属条件词条');
      if (row.boundaryGeometry && (!Number.isFinite(row.coordinates?.latitude) || !Number.isFinite(row.coordinates?.longitude)))
        throw new Error('生活带 ' + row.id + ' 有范围圈，请补充有效主坐标');
    }
  }
  // HD-STUDIO-OFFICIAL-REF · 制作台只核对原片号，不把已启用作品或个人档带进草稿。
  async function officialEntries() {
    const bundle = await prepareBundle();
    return bundle ? structuredClone(bundle.officialLegacyEntries) : null;
  }
  const draftReferences = file => bundledWork?.officialLegacyEntries ?? (file?.mapId==='japan' ? draftOfficialEntries : null);
  const upgradeDraftOfficialEntries = file => upgradeLegacyWorkExclusiveIds(file,draftReferences(file));
  async function preflightDraftExport(input, anchorSource) {
    await prepareBundle();
    const upgraded = upgradeDraftOfficialEntries(parseContent(input));
    const portable = await captureWorkAnchors(upgraded,anchorSource,{requireAvailable:true});
    const file = installableFile(portable,{strictWorkRelease:true,officialLegacyEntries:draftReferences(portable)});
    checkDraftText(file);
    const index = await list(), map = index.maps.find(item=>item.mapId===file.mapId);
    const existing = installedRelease(map,file);
    const geometry = map && (ownedGeometry(map,file.authorId) || existing?.mapSnapshot || geometryOf(map));
    const mapFile = await readRelease(geometry?.release);
    const work = releases.runtimeWork((await releases.planAuthor(file)).manifest);
    await validatePublication(file,index,{ mapFile,work,works:[work], geometry:snapshot(geometry),ephemeral:true,
      baseBoardId:geometry?.baseBoardId || map?.baseBoardId || file.mapId,withdrawnIds:[...(geometry?.withdrawnIds || [])] });
    return file;
  }
  async function draftFile(mapId, authorId, workId) {
    if (![mapId, authorId, workId].every(value => typeof value === 'string' && value.trim())) throw new Error('草稿缺少地图、作者或作品标识');
    const key = await packSha256(new TextEncoder().encode(JSON.stringify([mapId, authorId, workId])));
    return transportFor('living-japan-author-draft-' + key + '.json');
  }
  async function saveDraft(file) {
    const storage = await draftFile(file.mapId, file.authorId, file.workId);
    if (file.format !== 'living-japan-author-places') throw new Error('这里保存的是作者文件');
    await storage.write(copy(file));
  }
  async function reservePlaceIds(mapId, count = 1) {
    if (!Number.isSafeInteger(count) || count < 1) throw new Error('请填写有效的分配数量');
    // Historical callers address the currently selected work draft by map.
    return serialized(async()=>{
      const map = (await withBundle(await readIndex())).maps.find(item=>item.mapId===mapId);
      const work = effectiveEntries(map).at(-1);
      if (!work) throw new Error('请先打开要分配作品编号的草稿');
      const storage = await draftFile(mapId,work.authorId,work.workId), draft = await storage.read();
      if (!draft) throw new Error('请先打开要分配作品编号的草稿');
      const ids = Array.from({length:count},()=>reserveWorkPlaceId(draft));
      await storage.write(draft);
      return ids;
    });
  }
  async function matchingRevision(record, file) {
    if (!record) return null;
    const hash = await releases.hash(canonicalContent(cleanAuthorFile(file)));
    const candidates = [record,...(record.previous || []).slice().reverse()].filter(item=>item.version===file.version);
    const exact = candidates.find(item=>item.hash===hash);
    if (exact) return exact;
    for (const candidate of candidates) if (samePublicationContent(await readRelease(candidate),file)) return candidate;
    return null;
  }
  async function copyFromInstalled(args) {
    const input = { ...args, knownBoards };
    const withdrawn = new Set([...(args.withdrawnIds || []),...(args.sourceMap?.withdrawnIds || [])]);
    if (!input.sourceMap && input.sourceWork) {
      const source = input.sourceWork, map = (await list()).maps.find(item => item.mapId === source.mapId);
      const work = map?.works.find(item => item.authorId === source.authorId && item.workId === source.workId);
      const revision = await matchingRevision(work,source);
      const geometry = revision ? (revision === work ? geometryOf(map,work) : revision.mapSnapshot) : null;
      if (geometry?.release) {
        input.sourceMap = await readRelease(geometry.release);
        input.sourceBaseBoardId = geometry.baseBoardId;
        for (const id of geometry.withdrawnIds || []) withdrawn.add(id);
      } else if (knownBoards.includes(source.mapId)) input.sourceBaseBoardId ||= source.mapId;
      else throw new Error('请提供该作者稿对应的地图版本文件（地图 ID：' + source.mapId + '）');
    } else if (input.sourceMap) {
      const source = input.sourceMap, map = (await list()).maps.find(item=>item.mapId===source.mapId);
      const geometry = map && ownedGeometry(map,source.authorId), revision = await matchingRevision(geometry?.release,source);
      const knownWithdrawals = revision === geometry?.release ? geometry?.withdrawnIds : revision?.withdrawnIds;
      for (const id of knownWithdrawals || []) withdrawn.add(id);
    }
    input.withdrawnIds = [...withdrawn];
    return copyWithPublicBase ? copyWithPublicBase(input) : copyPublications(input);
  }
  return { list, active, mapFile, resolveSelection, prepareSelection, readVersion, verifyVersion, install, inspectInstall, preflightCollection,
    select, setMapGeometry, useBundledWork, inspectWorkEnable, setWorkEnabled, setStageBoost, moveEnabledWork, prepareDraftPreview, preflightDraftExport, upgradeDraftOfficialEntries, saveDraft, reservePlaceIds,
    readAuthorBody: releases.readBody, bundledFavoriteIds,isBundledPlaceLineage,officialEntries,
    readDraft: async (mapId, authorId, workId) => (await draftFile(mapId, authorId, workId)).read(),
    async removeDraft(mapId, authorId, workId) {
      const file = await draftFile(mapId, authorId, workId);
      await file.remove();
      if (await file.read() !== null) throw new Error('未确认草稿文件已移除，请重试。');
    },
    validate:file=>validateContentFile(file,{knownBoards,officialLegacyEntries:draftReferences(file)}),
    exportFile(input) {
      const file = parseContent(input);
      if (file?.format !== 'living-japan-author-places') return JSON.stringify(checked(file,knownBoards),null,2);
      const release = installableFile(upgradeDraftOfficialEntries(file),{strictWorkRelease:true,officialLegacyEntries:draftReferences(file)});
      checkDraftText(release);
      return JSON.stringify(release,null,2);
    },
    copyPublications: copyFromInstalled,
    installDownloaded: (bytes, expectedSha256, options) => installDownloadedFile(bytes, expectedSha256, input => install(input, options)),
  };
}
