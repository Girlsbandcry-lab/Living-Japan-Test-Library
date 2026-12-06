import { placeDistrictContexts, placeIdentityIds } from './place-identities.js';
import { placeEditRecord } from './place-edits.js';
import { readingData } from './reading-data.js';

function writePath(owner, path, value) {
  for (const key of path.slice(0,-1)) owner = owner[key] ||= {};
  owner[path.at(-1)] = value;
}

// LJ-R14-LAZY-READ: use source row identities; a projection may include extra or withdrawn places.
export function projectLoadedText(source,data,{patches,contexts,packageId,author,shared}) {
  if (!data || source===data) return;
  const lookup=readingData(data);
  function writeSummary(row,id,value) {
    if (row && !Object.hasOwn(placeEditRecord({...row,id},data)?.fields || {},'summary')) row.summary=value;
  }
  for (const {path,value} of patches || []) {
    const [table,position,...tail]=path, original=source[table]?.[position];
    if (table==='packages' || table==='calendarSegments' || table==='places') {
      const row=table==='packages' ? lookup.packages.get(original?.id) : table==='places' ? lookup.placesById.get(original?.placeId) : lookup.segments.get(original?.id);
      if (!row) continue;
      if (table==='places' && tail.length===1 && tail[0]==='summary') writeSummary(row,row.placeId,value);
      else writePath(row,tail,value);
    } else if (table==='canonicalPlaceContexts' && position==='rows' && tail.length===2 && tail[1]==='summary') {
      const key=data.canonicalPlaceContexts?.aliases?.[tail[0]] || tail[0];
      writeSummary(data.canonicalPlaceContexts?.rows?.[key],key,value);
    } else writePath(data,path,value);
  }
  for (const {id,summary} of contexts || []) {
    const key=data.canonicalPlaceContexts?.aliases?.[id] || id;
    writeSummary(data.canonicalPlaceContexts?.rows?.[key],key,summary);
  }
  if (author) {
    const item=lookup.packages.get(packageId);
    if (item?.authorBodyRef?.hash===author.hash) item.body=author.body;
  }
  for (const [hash,body] of Object.entries(shared || {})) {
    (data.sharedMaterialBodies ||= {})[hash]=body;
    for (const p of lookup.sharedByHash.get(hash) || []) {
      p.body=body;
      const fragment=data.materialLibrary?.fragments?.[p.materialFragmentId];
      if (fragment?.sharedBodyRef?.hash===hash) fragment.body=body;
    }
  }
}

export function addBuiltinContextAnchors(data) {
  let order = Math.max(0, ...data.packages.map(item => item.order || 0)) + 1;
  for (const anchor of data.runtimeContextAnchors || []) {
    const ids = new Set(placeIdentityIds({ id: anchor.placeId }, data));
    if (data.packages.some(item => !item.materialFragmentId && ids.has(item.placeId))) continue;
    data.packages.push({ ...anchor, order: order++, body: '', allowEmptyBody: true, materialAnchor: true, contextAnchor: true,
      layer: 'EX', uiGroupId: null, matchMode: 'direct', activation: null, aliasTriggers: [], conditionalTriggers: [], blockedTerms: [], links: [], triggerLinks: [],
      placeKind: 'content_object', sourceObjectId: 'context:' + anchor.placeId, defaultEnabled: true });
    data.defaultSettings.packages[anchor.id] = true;
  }
  return data;
}

// LJ-LAZY-TEXTS-20261031: browse structure, selected introductions, selected details, then complete generation text.
export function createTextResources({ data, baseUrl, fetcher = globalThis.fetch }) {
  const manifest = data.runtimeTextManifest, loadedBodies = new Set(), loadedSummaries = new Set(), pending = new Map();
  let allReady = !manifest?.allBodiesPath;
  async function read(path) {
    if (!pending.has(path)) pending.set(path, (async () => {
      const response = await fetcher(new URL(path, baseUrl));
      if (!response.ok) throw new Error('Living Japan 文字资源读取失败：' + response.status);
      return response.json();
    })().catch(error => { pending.delete(path); throw error; }));
    return pending.get(path);
  }
  function apply(patches) {
    for (const {path,value} of patches || []) writePath(data,path,value);
  }
  function applyBody(payload,sync) {
    if (loadedBodies.has(payload.packageId)) return false;
    apply(payload.patches); sync?.(data,payload); loadedBodies.add(payload.packageId); return true;
  }
  function applySummary(payload,sync) {
    if (loadedSummaries.has(payload.id)) return false;
    apply(payload.patches);
    for (const row of payload.contexts || []) {
      const contexts = data.canonicalPlaceContexts, target = contexts?.rows?.[contexts.aliases?.[row.id] || row.id];
      if (target) target.summary = row.summary;
    }
    sync?.(data,payload); loadedSummaries.add(payload.id); return true;
  }
  async function ensureBodies(ids = [],sync) {
    let changed = false;
    for (const id of new Set(ids)) if (manifest.bodies[id] && !loadedBodies.has(id)) changed = applyBody(await read(manifest.bodies[id]),sync) || changed;
    return changed;
  }
  async function ensureSummaries(ids = [],sync) {
    let changed = false;
    const expanded = new Set(ids.flatMap(id => {
      const entity = typeof id === 'object' ? id : { id };
      return [entity, ...placeDistrictContexts(entity, data)].flatMap(row => placeIdentityIds(row, data));
    }));
    for (const id of expanded) if (manifest.summaries[id] && !loadedSummaries.has(id)) changed = applySummary(await read(manifest.summaries[id]),sync) || changed;
    return changed;
  }
  async function ensureAllBodies(_ids,sync) {
    if (allReady) return false;
    const [bodies, summaries] = await Promise.all([read(manifest.allBodiesPath), read(manifest.allSummariesPath)]);
    let changed = false;
    for (const payload of bodies.packages) changed = applyBody(payload,sync) || changed;
    for (const payload of summaries.entities) changed = applySummary(payload,sync) || changed;
    allReady = true; return changed;
  }
  return { ensureBodies, ensureSummaries, ensureAllBodies, isGenerationReady: () => allReady };
}
