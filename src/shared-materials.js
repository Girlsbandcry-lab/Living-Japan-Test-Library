import {sceneTargets,placeSliceId} from './official-place-scenes.js';
import { packSha256 } from './region-pack-resources.js';
import {bundledEventTargets} from './flattened-event-migration.js';
import {flattenEventPublication,officialFragmentFields} from './official-material-publication.js';
import { validateComponentFile, samePublicationContent } from './portable-components.js';
import { MATERIAL_REGIONS } from './material-catalog.js';
import { withFileWriteLock } from './file-write-lock.js';
import { cleanMaterialFragment } from './material-leaf-import.js';
import { compactSourceId, compactWorkSourceIds, verifySharedIds } from './material-identifiers.js';
import {workAddress,lineageOf,canonicalSpatialCategory,selectLineages,editionIdentity,publicationPlan,resolvePublicationTargets} from './material-sources.js';
import {recordEditionNumbers,materialNumber,materialReference} from './material-numbers.js';
import {isEnvironmentLayer,isStandingBody} from './environment-standing-body.js';
import {spatialMaterialFormat, spatialMaterialRelease} from './spatial-material-source.js';
import {realmOfWork,resolveWorldCalendar} from './world-calendar.js';

const digest = text => packSha256(new TextEncoder().encode(text));
const same = samePublicationContent;
const clone = structuredClone;
const proseLength = body => [...body.trim()].length;
// Word counts are local display metadata. Older receipts attest to the same prose by its hash.
function publicationFragment(row) {
  const {charCount,...bodyRef}=row.bodyRef;
  return {...row,bodyRef};
}
const publicationHeader = release => ({...release,fragments:release.fragments.map(publicationFragment)});
const empty = () => ({ version: 2, works: [] });
const sourceKey = row => JSON.stringify([row.authorId, row.workId]);
const workVersion = (work, version) => work.versions.find(item => item.version === version);
const preparedBundledReleases = new WeakMap();
const previousVersion = (work, version) => workVersion(work, version) || work.versions.filter(v => !version || v.version < version).sort((a,b) => b.version-a.version)[0];
function registeredCategories(version,edition,included) {
  // A suppressed variant or a supplement must not create a duplicate, empty branch.
  const assigned=new Set(),used=new Set();
  const parents=new Map(version.categories.map(c=>[c.id,c.parentId]));
  function mark(set,id) {
    while (id && !set.has(id)) { set.add(id);id=parents.get(id); }
  }
  for (const f of version.fragments) {
    mark(assigned,f.categoryId);
    const piece=edition.pieces.get(f.id);
    if (!piece.supplement && included.has(piece.id)) mark(used,f.categoryId);
  }
  for (const c of version.categories) if (!assigned.has(c.id)) mark(used,c.id);
  return version.categories.filter(c=>used.has(c.id));
}
function mergeLeafBatch(previous, next) {
  if (!previous) return next;
  const selected = new Set(next.fragments.map(f => f.categoryId));
  const incoming = new Map(next.fragments.map(f => [f.id,f]));
  for (const old of previous.fragments) {
    if (incoming.has(old.id) && incoming.get(old.id).categoryId !== old.categoryId) throw new Error('正文段号已属于另一个词条：' + old.id);
  }
  const merge = (oldRows, newRows, key = r => r.id) => [...new Map([...(oldRows || []), ...(newRows || [])].map(r => [key(r),r])).values()];
  const fragments = merge(previous.fragments, next.fragments).filter(f => !selected.has(f.categoryId) || incoming.has(f.id));
  return { ...previous, ...next, categories:merge(previous.categories,next.categories), fragments,
    ...(previous.regions || next.regions ? {regions:merge(previous.regions,next.regions)} : {}),
    bindings:merge(previous.bindings,next.bindings,b => JSON.stringify([b.entityId,b.categoryId])) };
}

// LJ-SHARED-MATERIALS: local receipts hold body references and selections for this board.
export function createSharedMaterials({ mapId, transportFor, bundledRelease, otherBundledReleases = [], freeMaterialWorkKeys = [], includeMetro=mapId==='japan' }) {
  const catalogName = 'living-japan-material-receipts-' + mapId + '.json';
  const catalog = transportFor(catalogName);
  const bodyFile = hash => transportFor('living-japan-material-body-' + hash + '.json');
  let queue = Promise.resolve(), index = empty();
  const loaded = new Map(), inFlight = new Map();
  let bundledPreparation;
  const bundledWorks = new Map(), bundledBodies = new Map(), sceneSources = new Map();
  const workKey = file => digest(JSON.stringify([mapId, file.authorId, file.workId]));
  async function applyLineage(work,header,installed) {
    const upstream=header.basedOn && installed.find(row=>sourceKey(row)===sourceKey(header.basedOn));
    const parent=upstream ? lineageOf(upstream) : header.basedOn && workAddress(header.basedOn);
    const family=header.lineageId || parent || lineageOf(work);
    if (header.lineageId && upstream && family!==parent) throw Error('词条作品的同源编号与已收取的上游作品不一致');
    if (family===lineageOf(work)) return;
    if (work.versions.length || bundledWorks.has(sourceKey(work))) throw Error('同一词条作品升级时不能更改所属来源');
    work.lineageId=family;
    const [authorId,workId]=family.split('/');
    work.lineageKey=await workKey({authorId,workId});
  }
  const identity=(work,edition)=>editionIdentity(work,edition,bundledWorks.get(sourceKey(work))?.active===edition.version);
  let lastSource,lastPlan;
  function planFor(source) {
    if (source===lastSource) return lastPlan;
    const plan=publicationPlan(worksFor(source),identity,source.sourceChoices,includeMetro);
    if (source===index) { lastSource=source;lastPlan=plan; }
    return plan;
  }
  const semanticWorks = new Set(freeMaterialWorkKeys);

  // LJ-R44-BUNDLED-ADOPTION: an installed edition is the minimum active version until the user turns that work off.
  function currentVersion(active, bundled) {
    return bundled ? Math.max(active ?? 0, bundled.active) : active;
  }
  function worksFor(source) {
    const works = new Map(source.works.map(work => [sourceKey(work), work]));
    for (const [key, bundled] of bundledWorks) {
      const existing = works.get(key), version = bundled.versions[0];
      if (!existing) {
        works.set(key, bundled);
        continue;
      }
      const active = existing.disabledByUser === true ? null : currentVersion(existing.active, bundled);
      const versions = workVersion(existing, version.version)
        ? existing.versions.map(v => v.version === version.version ? version : v)
        : [version, ...existing.versions];
      works.set(key, { ...existing, active, versions });
    }
    return selectLineages([...works.values()],source.lineageChoices);
  }

  function saveWork(source, info) {
    const previous = source.works.find(work => sourceKey(work) === sourceKey(info));
    if (previous) return previous;
    const { key, authorId, workId, active } = info;
    const work = { key, authorId, workId, active, versions: [],
      ...(info.lineageId && {lineageId:info.lineageId,lineageKey:info.lineageKey}) };
    source.works.push(work);
    return work;
  }

  async function prepareRelease(file, bundled = false) {
    // LJ-351-OFFICIAL-PROSE: only the packaged resource loader can use offline attestations.
    const compiled = bundled && file?.precompiled === 1;
    const spatialLayer = file?.format === spatialMaterialFormat && file.layer;
    file = spatialMaterialRelease(file);
    if (file?.format !== 'living-japan-materials' || file.mapId !== mapId) throw new Error('请选择属于当前地图的词条作品');
    const previousOfficial = !bundled && [bundledRelease,...otherBundledReleases].find(release=>release?.precompiled &&
      release.version===file.version && sourceKey(release)===sourceKey(file));
    if (previousOfficial?.fragments && Array.isArray(file.categories) && Array.isArray(file.fragments)) {
      file = flattenEventPublication(file,new Set(previousOfficial.fragments.map(f=>f.subjectId)));
    }
    if (!compiled && !spatialLayer && Array.isArray(file.categories) && Array.isArray(file.fragments)) {
      const categories = new Map(file.categories.map(c=>[c?.id,c]));
      file = {...file,fragments:file.fragments.map(f=>{
        const category = categories.get(f?.categoryId);
        if (!f || typeof f !== 'object') return f;
        if (canonicalSpatialCategory(category) && (typeof f.ownBody==='boolean' || f.conditions)) return f;
        if (isEnvironmentLayer(category?.layer) && isStandingBody(f)) {
          const {body,...fields}=f;
          return {...cleanMaterialFragment(fields,category.layer),body};
        }
        return cleanMaterialFragment(f,category?.layer);
      })};
    }
    if (!compiled) {
      const result = validateComponentFile(file);
      if (!result.valid) throw new Error(result.errors.map(e => e.path + ' ' + e.message).join('\n'));
    }
    const { fragments, precompiled, ...meta } = file;
    const bodies = new Map(), rows = [];
    for (const {body, bodyRef: supplied, ...fragment} of fragments) {
      const bodyRef = compiled ? supplied : { hash:await digest(body), hasText:Boolean(body.trim()), charCount:proseLength(body) };
      rows.push({ ...(previousOfficial ? officialFragmentFields(fragment) : fragment), bodyRef });
      bodies.set(bodyRef.hash, body);
    }
    return { header: compactWorkSourceIds({ ...meta, ...(spatialLayer ? {spatialLayer} : {}), fragments:rows }), bodies };
  }

  function prepareBundle() {
    bundledPreparation ??= (async () => {
      for (const file of [bundledRelease, ...otherBundledReleases].filter(Boolean)) {
        if (file.mapId !== mapId) throw new Error('请选择属于当前地图的词条作品');
        if (!preparedBundledReleases.has(file)) preparedBundledReleases.set(file,
          Promise.all([prepareRelease(file,true),workKey(file)]).catch(error=>{
            preparedBundledReleases.delete(file);
            throw error;
          }));
        const [{header,bodies},key] = await preparedBundledReleases.get(file);
        const work={ key, authorId:header.authorId, workId:header.workId, active:header.version, versions:[] };
        await applyLineage(work,header,[...bundledWorks.values()]);
        work.versions.push(header);
        bundledWorks.set(sourceKey(header),work);
        for (const [hash, body] of bodies) bundledBodies.set(hash, body);
      }
    })();
    return bundledPreparation;
  }
  async function saveIndex(candidate) {
    await catalog.write(candidate);
    const saved = await catalog.read();
    if (!same(saved, candidate)) throw new Error('词条收稿目录写入后核对失败');
    index = saved;
  }
  async function writeBody(hash, text) {
    const file = bodyFile(hash);
    if (await file.read() === text) return;
    await file.write(text);
    if (await file.read() !== text) throw new Error('词条正文写入后核对失败');
  }
  function validateIndex(saved) {
    if (saved != null && (![1,2].includes(saved.version) || !Array.isArray(saved.works))) throw new Error('词条收稿目录无法读取');
    const current=saved ?? empty();
    if (!current.numberBook && current.version===2) recordEditionNumbers(current,worksFor(current),identity);
    return current;
  }
  async function readCurrent() {
    const saved = validateIndex(await catalog.read());
    if (saved.version === 2) { index = saved; return; }
    // A redirect holds only a checksum, so another board that shares the former body can finish its own migration.
    const replacements = new Map();
    for (const work of saved.works) {
      for (const [position, version] of work.versions.entries()) {
        const layers = new Map(version.categories.map(c=>[c.id,c.layer]));
        const fragments = [];
        for (const old of version.fragments) {
          const hash = old.bodyRef.hash;
          const blob = await bodyFile(hash).read();
          const redirected = typeof blob !== 'string' && /^[a-f0-9]{64}$/.test(blob?.cleanHash || '');
          const previousText = redirected ? await bodyFile(blob.cleanHash).read() : blob;
          if (typeof previousText !== 'string' || await digest(previousText) !== (redirected ? blob.cleanHash : hash)) throw new Error('词条正文缺失或与收稿目录不符');
          const layer=layers.get(old.categoryId), recovered=redirected ? blob.compiled?.[layer] : null;
          const fields=recovered ? {...recovered,...old,conditions:{...recovered.conditions,...old.conditions},
            ...(recovered.calendar || old.calendar ? {calendar:{...recovered.calendar,...old.calendar}} : {}),
            pendingCondition:Boolean(recovered.pendingCondition || old.pendingCondition)} : old;
          const {body:text,...fragment} = cleanMaterialFragment({...fields,body:previousText},layer);
          const newHash = await digest(text);
          if (newHash !== hash) {
            await writeBody(newHash,text);
            if(!redirected && !replacements.has(hash)){
              const compiled={};
              for(const kind of ['TN','EV','EX','IN']){
                const {body,...rules}=cleanMaterialFragment({body:previousText},kind);
                if(Object.keys(rules).length)compiled[kind]=rules;
              }
              replacements.set(hash,{cleanHash:newHash,...(Object.keys(compiled).length?{compiled}:{})});
            }
          }
          fragments.push({...fragment,bodyRef:{hash:newHash,hasText:Boolean(text.trim()),charCount:proseLength(text)}});
        }
        work.versions[position] = await compactWorkSourceIds({...version,fragments});
      }
    }
    verifySharedIds(saved.works);
    // Redirect before publishing the new index: a retry can follow either the old or the new body reference.
    for (const [hash,redirect] of replacements) {
      const storage=bodyFile(hash);
      await storage.write(redirect);
      if (!same(await storage.read(),redirect)) throw new Error('旧词条正文清理核对失败');
    }
    await saveIndex({...saved,version:2});
  }
  async function load() {
    await prepareBundle();
    const saved = validateIndex(await catalog.read());
    if(saved.version===2){index=saved;return;}
    await withFileWriteLock(catalogName,readCurrent);
  }
  function edit(fn) {
    const job = queue.then(async () => {
      await prepareBundle();
      return withFileWriteLock(catalogName, async () => {
        await readCurrent();
        const next = clone(index), result = await fn(next);
        if (!same(next, index)) await saveIndex(next);
        return result;
      });
    });
    queue = job.catch(() => {});
    return job;
  }
  async function receive(file, { incremental = false } = {}) {
    const prepared = await prepareRelease(file);
    return withFileWriteLock('living-japan-shared-material-bodies', () => edit(async next => {
      const effective = worksFor(next).find(row => sourceKey(row) === sourceKey(file));
      const old = effective && workVersion(effective, file.version);
      const header = incremental && effective ? mergeLeafBatch(previousVersion(effective, file.version), prepared.header) : prepared.header;
      if (old && !same(publicationHeader(old),publicationHeader(header))) throw new Error('同一版本已有不同内容，请更换作品版本号后收取');
      if (old) return { key: effective.key, version: file.version, duplicate: true };
      const work = saveWork(next, effective || { key: await workKey(file), authorId: file.authorId, workId: file.workId, active: null });
      await applyLineage(work,header,worksFor(next));
      resolvePublicationTargets(work,header,next.numberBook);
      identity(work,header);
      const knownHashes = new Set(next.works.flatMap(w => w.versions.flatMap(v => v.fragments.map(f => f.bodyRef.hash))));
      work.versions.push(header);
      verifySharedIds(worksFor(next));
      recordEditionNumbers(next,worksFor(next),identity);
      for (const [hash, body] of prepared.bodies) {
        if (knownHashes.has(hash)) continue;
        await writeBody(hash,body);
      }
      return { key: work.key, version: file.version, duplicate: false };
    }));
  }
  function difference(work, release) {
    const old = workVersion(work, work.active);
    const current = new Map((old?.fragments || []).map(f => [f.id, f]));
    const latest = new Map(release.fragments.map(f => [f.id, f]));
    const removed=[...current.keys()].filter(k=>!latest.has(k));
    return { added: [...latest.keys()].filter(k => !current.has(k)),removed,
      withdrawn:removed.map(id=>receiptFragment(identity(work,old),current.get(id))),
      updated: [...latest].filter(([k,v]) => current.has(k) && !same(publicationFragment(v),publicationFragment(current.get(k)))).map(([k]) => k) };
  }
  function receiptFragment(edition,f) {
    const piece=edition.pieces.get(f.id),{layer}=piece;
    const termNumber=materialNumber(index,{layer,id:piece.targetId},isEnvironmentLayer(layer)?'T':'C');
    const sliceNumber=!f.ownBody && !f.standingBody && f.environmentRole!=='base' && materialNumber(index,{layer,id:piece.id},'S');
    // Some published events now supply one or more venue slices. List their actual destinations.
    const destinations=[];
    if (layer==='EV' && edition.bundled && edition.authorId==='living-japan' && edition.workId==='jp-events-1005') {
      const article={id:piece.id,officialEventArticle:true,officialEventSourceId:f.id};
      for (const id of sceneTargets(article)) {
        const layer=id.slice(0,2).toUpperCase();
        destinations.push({termNumber:materialNumber(index,{layer,id},'C'),
          shortNumber:materialNumber(index,{layer,id:placeSliceId(article,id)},'S')});
      }
    }
    return {id:f.id,categoryId:f.categoryId,runtimeId:piece.id,termId:piece.targetId,materialSource:piece.materialSource,
      termReference:materialReference(index.numberBook,destinations[0]?.termNumber || termNumber),
      sliceReference:materialReference(index.numberBook,destinations[0]?.shortNumber || sliceNumber),
      layer,termNumber:destinations[0]?.termNumber || termNumber,shortNumber:destinations[0]?.shortNumber || sliceNumber || termNumber,
      ...(destinations.length && {destinations}),supplement:piece.supplement,
      title:f.title,path:f.sourcePath,regionId:f.regionId,conditions:f.conditions,calendar:f.calendar,pending:Boolean(f.pendingCondition)};
  }
  function list() {
    const plan=planFor(index);
    return worksFor(index).flatMap(work => work.versions.map(v => {
      const edition=identity(work,v);
      const overlaps=[...edition.targets.keys()].filter(id=>plan.options.get(id)?.some(row=>row.lineageId!==edition.lineageId));
      const selected=plan.editions.get(work.key);
      const active=work.active===v.version;
      const family=[...plan.editions.values()].find(row=>row.key!==work.key && row.lineageId===edition.lineageId);
      return {
        key: work.key, workId: work.workId, authorId: work.authorId, title: v.title, version: v.version, active,
        lineageId:edition.lineageId,basedOn:v.basedOn,bundled:edition.bundled,upstream:v.upstream || [],
        installedVersion:bundledWorks.get(sourceKey(work))?.active,
        replacing:family && {key:family.key,title:family.title,authorId:family.authorId,version:family.version},
        overlaps:overlaps.length, targetCount:edition.targets.size,
        selectedCount:active ? [...edition.targets.keys()].filter(id=>plan.allows(selected,id)).length : 0,
        fragments: v.fragments.map(f => {
          const piece=edition.pieces.get(f.id),target=plan.targetFor(piece.targetId);
          return {...receiptFragment(edition,f),selected:active && Boolean(target && (piece.supplement || target.key===work.key))};
        }),
        ...difference(work, v),
      };
    }));
  }
  async function previousFragments(authorId, workId, version) {
    await queue;
    await load();
    const work = worksFor(index).find(row => row.authorId === authorId && row.workId === workId);
    if (!work) return [];
    const previous = previousVersion(work, version);
    return (previous?.fragments || []).map(f => ({id:f.id,categoryId:f.categoryId,title:f.title,sourcePath:f.sourcePath,bodyHash:f.bodyRef.hash}));
  }
  async function readEdition(key, version) {
    await queue;
    const work = worksFor(index).find(row => row.key === key);
    const edition = work && workVersion(work, version);
    if (!edition) return null;
    const {categories,regions,bindings,lineageId,basedOn,upstream} = edition;
    const fragments = [];
    for (const {bodyRef,...row} of edition.fragments) fragments.push({...row,body:await body(bodyRef)});
    return structuredClone({categories,regions,fragments,...(bindings && {bindings}),...(lineageId && {lineageId}),
      ...(basedOn && {basedOn}),...(upstream && {upstream})});
  }
  async function adopt(key, version, validate, regions) {
    return edit(async next => {
      const work = worksFor(next).find(w => w.key === key);
      if (!work || (version !== null && !workVersion(work, version))) throw new Error('找不到要采用的词条作品版本');
      const saved = saveWork(next, work);
      const family=lineageOf(work);
      const before=planFor(next);
      if (version === null) {
        saved.active = null;
        saved.disabledByUser = true;
        if (next.lineageChoices?.[family]===key) delete next.lineageChoices[family];
      } else {
        saved.active = currentVersion(version, bundledWorks.get(sourceKey(work)));
        delete saved.disabledByUser;
        (next.lineageChoices ||= {})[family]=key;
        for (const target of identity(work,workVersion(work,saved.active)).targets.keys()) {
          const old=before.selected.get(target);
          if (old && old.lineageId!==family && !next.sourceChoices?.[target]) (next.sourceChoices ||= {})[target]=old.lineageId;
        }
      }
      planFor(next);
      if (validate) await validate(registration(next, regions));
    });
  }
  function sources(targetId) {
    return clone(planFor(index).sources(targetId));
  }
  async function chooseSource(targetId,key,validate,regions) {
    return edit(async next=>{
      const options=planFor(next).sources(targetId);
      const selected=options.find(row=>row.key===key);
      if (!options.length || key!==null && !selected) throw Error('该词条来源已变更，请重新选择');
      if (key===null) {
        if (next.sourceChoices) delete next.sourceChoices[targetId];
      } else (next.sourceChoices ||= {})[targetId]=selected.lineageId;
      if (validate) await validate(registration(next,regions));
    });
  }
  function registration(source = index, availableRegions = MATERIAL_REGIONS) {
    const plan=planFor(source);
    const library = { categories:{}, regions:{}, fragments:{}, places:{}, bindings:{}, ...(source.numberBook && {numberBook:source.numberBook}) };
    const regionIds = new Set(availableRegions.map(r => r.id));
    for (const work of worksFor(source)) {
      const v = workVersion(work, work.active);
      if (!v) continue;
      const edition=plan.editions.get(work.key), included=plan.included(edition);
      const bundledSource = edition.bundled;
      const officialEvent = bundledRelease && sourceKey(work) === sourceKey(bundledRelease) && v.version === bundledRelease.version;
      const origin = semanticWorks.has(sourceKey(work)) ? {semanticWorkKey:sourceKey(work)} : {};
      const realmId = v.realmId || (v.worldCalendar && realmOfWork(v));
      if (v.worldCalendar) (library.calendarByRealm ||= Object.create(null))[realmId] = v.worldCalendar;
      const idFor = edition.category;
      const regionFor = id => id === '@any' || regionIds.has(id) ? id : edition.region(id);
      for (const r of v.regions || []) if (!regionIds.has(r.id) || r.realmOverride) {
        const id = regionFor(r.id);
        library.regions[id] = { ...r, id, parentId: r.parentId ? regionFor(r.parentId) : null };
      }
      const regionRealms = new Map();
      if (v.regions?.some(r => r.realmOverride)) {
        const scope = {worldCalendar:v.worldCalendar,worldCalendarContext:{board:{realmId:realmId || 'gregorian'}},materialLibrary:{regions:library.regions}};
        for (const r of v.regions) {
          const id = regionFor(r.id), local = resolveWorldCalendar(scope,id);
          regionRealms.set(id,local.realmId);
          if (local.calendarSpec) (library.calendarByRealm ||= Object.create(null))[local.realmId] = local.calendarSpec;
        }
      }
      const localVenueTypes = new Set(v.categories.filter(c=>c.layer==='IN' || c.layer==='EX').map(c=>c.id));
      function venueTypeFor(id) {
        const sourceId = compactSourceId(id,'category');
        return localVenueTypes.has(sourceId) ? idFor(sourceId) : id;
      }
      const categories=registeredCategories(v,edition,included);
      for (const c of categories) {
        const id = idFor(c.id);
        if (!plan.allows(edition,id) || library.categories[id] && !edition.targets.has(id)) continue;
        const wakeModes = c.regionWakeModes && Object.fromEntries(Object.entries(c.regionWakeModes).map(([region, mode])=>[regionFor(region),mode]));
        library.categories[id] = { ...(realmId && {realmId}), ...c, ...(c.authorRegionId && {authorRegionId:regionFor(c.authorRegionId)}), ...(wakeModes && {regionWakeModes:wakeModes}), ...origin, id,
          materialSource:edition.source(c),materialTargetId:id,canOwnBody:edition.spatial(c.id), parentId:c.parentId ? idFor(c.parentId) : null };
      }
      // LJ-R63-ARTICLE: only the original, named leaf manuscripts from this edition.
      const articles=new Map();
      if (officialEvent && work.authorId==='living-japan' && work.workId==='jp-events-1005' && v.version===1) {
        for (const f of v.fragments) if (f.subjectId) articles.set(f.subjectId,articles.has(f.subjectId) ? null : f.id);
      }
      for (const f of v.fragments) {
        const {id,targetId,materialSource,supplement}=edition.pieces.get(f.id);
        if (!included.has(id)) continue;
        const target=plan.targetFor(targetId);
        const { bodyRef, ...fragment } = f;
        if (articles.get(f.subjectId)===f.id && f.subjectName===f.title && f.activationKeywords?.length &&
            !f.environmentRole && !f.sliceLabel && !f.pendingCondition && !f.eventPreview?.leadOnly) fragment.officialEventArticle=true;
        if (fragment.typeId) fragment.typeId = venueTypeFor(fragment.typeId);
        if (fragment.subjectId) fragment.subjectId = targetId;
        if (fragment.venueTypeIds) fragment.venueTypeIds=fragment.venueTypeIds.map(venueTypeFor);
        for (const key of ['venueTypeIds','defaultVenueTypeIds']) {
          if (fragment.eventPreview?.[key]) fragment.eventPreview={...fragment.eventPreview,[key]:fragment.eventPreview[key].map(venueTypeFor)};
        }
        const bundledBody = bundledBodies.get(bodyRef.hash);
        const sharedBodyRef = bundledBody === undefined || bodyRef.charCount!==undefined ? bodyRef : { ...bodyRef, charCount:proseLength(bundledBody) };
        let regionId=regionFor(fragment.regionId);
        if (supplement && isEnvironmentLayer(target.layer)) {
          const primary=plan.editions.get(target.key), main=primary.samples.get(targetId);
          regionId=main.regionId==='@any' || regionIds.has(main.regionId)?main.regionId:primary.region(main.regionId);
          fragment.environmentRole='slice';
          if (main.subjectId) fragment.subjectId=targetId;
          else delete fragment.subjectId;
          fragment.subjectName=main.subjectName;
          for (const field of ['activationKeywords','subjectConditions','subjectCalendar','dateTrigger','eventPreview','venueTypeIds','transitionMinutes']) {
            if (fragment.eventPreview?.localScope && ['eventPreview','venueTypeIds'].includes(field)) continue;
            if (Object.hasOwn(main,field)) fragment[field]=main[field];
            else delete fragment[field];
          }
          if (target.layer==='EV' && main.calendar?.start) fragment.calendar={...fragment.calendar,...main.calendar};
        }
        const categoryRealm = regionRealms.get(regionId) || library.categories[target.categoryId]?.realmId;
        const standing=isEnvironmentLayer(target.layer) && isStandingBody(f);
        library.fragments[id] = { ...(categoryRealm && {realmId:categoryRealm}), ...fragment, ...(standing && {standingBody:true}), ...origin, bundledSource, ...(officialEvent ? { officialJapanEvent: true, officialEventSourceId:f.id } : {}),
          id,categoryId:target.categoryId,regionId,sharedBodyRef,materialSource,materialTargetId:targetId };
        const article=library.fragments[id];
        for (const type of sceneTargets(article)) sceneSources.set(placeSliceId(article,type),id);
      }
      for (const b of v.bindings || []) {
        const categoryId=edition.binding(b.categoryId);
        const piece=edition.pieces.get(b.categoryId);
        if (work.resolvedTargets?.[b.categoryId]===categoryId) {
          const external=plan.targetFor(categoryId) || [...plan.editions.values()].some(e=>plan.included(e)?.has(categoryId));
          if (!external) continue;
        } else if (!plan.allows(edition,categoryId) || piece && !included.has(piece.id)) continue;
        const id = JSON.stringify([b.entityId,categoryId]);
        library.bindings[id] = { ...b, id, shared:true, categoryId };
      }
    }
    return library;
  }
  async function body(ref) {
    if (bundledBodies.has(ref.hash)) return bundledBodies.get(ref.hash);
    if (loaded.has(ref.hash)) return loaded.get(ref.hash);
    if (!inFlight.has(ref.hash)) inFlight.set(ref.hash, (async () => {
      const text = await bodyFile(ref.hash).read();
      if (typeof text !== 'string' || await digest(text) !== ref.hash) throw new Error('词条正文缺失或与收稿目录不符');
      loaded.set(ref.hash, text);
      return text;
    })().finally(() => inFlight.delete(ref.hash)));
    return inFlight.get(ref.hash);
  }
  async function ensureBodies(ids, data, sync) {
    const fresh = {}, prefix = 'LJ_FRAGMENT_';
    for (const id of new Set(ids)) {
      if (!id.startsWith(prefix)) continue;
      const key=decodeURIComponent(id.slice(prefix.length));
      const f=data.sharedMaterials?.fragments?.[sceneSources.get(key) || key];
      if (!f || Object.hasOwn(data.sharedMaterialBodies || {}, f.sharedBodyRef.hash)) continue;
      const hash=f.sharedBodyRef.hash, text=await body(f.sharedBodyRef);
      if (!Object.hasOwn(data.sharedMaterialBodies || {},hash)) fresh[hash]=text;
    }
    if (!Object.keys(fresh).length) return false;
    Object.assign(data.sharedMaterialBodies ||= {}, fresh);
    sync?.(data,{shared:fresh});
    return true;
  }
  let historicalTargets;
  function eventImportTargets() {
    if (!historicalTargets) {
      const official = bundledRelease && bundledWorks.get(sourceKey(bundledRelease));
      historicalTargets = official ? bundledEventTargets(bundledRelease,official.key) : new Map();
    }
    return historicalTargets;
  }
  return { load, list, readEdition, previousFragments, receive, adopt, sources, chooseSource, registration, ensureBodies, eventImportTargets };
}
