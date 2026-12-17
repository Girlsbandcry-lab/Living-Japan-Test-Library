import {adminPrefixSegments, buildStandardAnchorPath} from './cast-anchor-spatial-catalog.js';
import {resolveCastPlacePath, splitHierarchySegments} from './cast-place-path.js';
import {completePlaceNames, directSpaceParentIds, registeredAliasesOf, surfaceNameOf} from './place-surface-names.js';
import {createAdministrativePlaceMatcher, placeAdministrativeIdentity, wholeAddressWords} from './place-admin-context.js';
import {isFloorSection} from './place-expansion-options.js';
import {resolveScopedReserveMatch} from './reserve-chat.js';
import {createSmartTextScanner} from './smart-name-folding.js';
import {matchesWholeField, normalizeSearchText as key} from './search-text.js';

const publicName = row => surfaceNameOf(row) || row?.label || '';
const sameName = (name, entered) => matchesWholeField(key(name), entered);
const samePath = (names, entered) => names.length === entered.length &&
  names.every((name,i) => sameName(name, entered[i]));
const pathKey = segments => segments.map(key).join('·');

// LJ-SEMANTIC-WHOLE-PATH · 同一处的长词保护内含短词，分开提到的另一处仍可独立入选。
function unscopedSurfaces(text, rows) {
  const scanner = createSmartTextScanner([text]), source = scanner.normalizedInputs[0], spans = [];
  for (const row of rows) {
    const surface = publicName(row);
    for (const name of completePlaceNames(row)) for (const raw of scanner.matchedRawSpans(name)) {
      for (let position = source.indexOf(raw); position >= 0; position = source.indexOf(raw,position + 1)) {
        spans.push({position,end:position+raw.length,row,surface:name===surface});
      }
    }
  }
  const selected = new Set(wholeAddressWords(spans).filter(hit=>hit.surface).map(hit=>hit.row.id));
  return rows.filter(row=>selected.has(row.id));
}

// LJ-3.2-LOCAL-PLACES: expand only the last confirmed scene and the areas named in this turn.
const visibleCandidate = (row,catalog) => row?.id && !row.isNavigation && !row.browseOnly && publicName(row) && !catalog?.isPlaceHidden?.(row.id);

export async function findSemanticPlaceSeeds({userText = '', lastLocation = '', catalog, engine, settings = {}} = {}) {
  const data = engine?.data || {};
  const visible = row => visibleCandidate(row,catalog);
  async function seeds(text, confirmedScene = false) {
    if (!text) return [];
    let hits;
    if (catalog?.activationCandidates) {
      hits = await catalog.activationCandidates([text]);
      if (engine?.resolveCanonicalPlaceMatchDetailed) {
        // LJ-SEED-SCOPE · 和普通聊天共用已写上级的储备范围。候选之外的命中不参与票选。
        const entry={source:'current_user',historyIndex:0,text:confirmedScene ? 'Location：'+text : text};
        const nodes=data.canonicalPlaceContexts?.adminNodes || {};
        const match=(entries,extra=[])=>engine.resolveCanonicalPlaceMatchDetailed(entries,
          extra.length ? [...hits,...extra.filter(row=>!hits.some(hit=>hit.id===row.id))] : hits,undefined,{adminNodes:nodes});
        const {diagnostics,rows=[]}=await resolveScopedReserveMatch({entries:[entry],candidates:hits,catalog,nodes,match,engine});
        const selected=diagnostics.directPlaceIds?.length ? diagnostics.directPlaceIds : diagnostics.ambiguousPlaceIds;
        if (selected?.length) return [...new Map([...hits,...rows].filter(row=>selected.includes(row.id) && visible(row))
          .map(row=>[row.id,row])).values()].slice(0,4);
        const id = diagnostics.activeAdministrativeContext?.id;
        if (id) return [nodes[id] || catalog.get?.(id) || diagnostics.activeAdministrativeContext].filter(visible);
        // 只供候选树的未定范围整名，拒绝的别名不能从原句里再捞一次。
        return unscopedSurfaces(text,(hits || []).filter(visible)).slice(0,4);
      }
    }
    else if (catalog?.prepare?.prepareRequest && engine?.collectChannelEntries) {
      const match = await catalog.prepare.prepareRequest([{is_user:true,mes:text,ljPreSendScene:{}}],settings,{engine,requestType:'normal'});
      const ids = match.directPlaceIds?.length ? match.directPlaceIds : match.placeMatchDiagnostics?.ambiguousPlaceIds;
      hits = (ids || []).map(id => catalog.get(id));
    } else if (text.length <= 24) hits = await catalog?.search?.(text,{limit:6,exactFirst:true});
    // Administrative names alone can place a scene even when the activation index has no venues for them.
    const places = (hits || []).filter(visible);
    if (places.length) return places.slice(0,4);
    const index = await catalog?.loadIndex?.();
    const nodes = data.canonicalPlaceContexts?.adminNodes || index?.adminNodes || data.adminNodes || [];
    const area = createAdministrativePlaceMatcher([{text}],[],{adminNodes:nodes}).activeContext();
    return area ? [Object.values(nodes).find(node=>node.id===area.id) || catalog.get?.(area.id)].filter(visible) : [];
  }
  const [previous, current] = await Promise.all([seeds(lastLocation,true),seeds(userText)].map(read=>read.catch(()=>[])));
  return {previous,current};
}

export async function buildLocalSemanticCandidates(options = {}) {
  const {castState = {},catalog,engine,onSeeds} = options;
  const data=engine?.data || {}, visible=row=>visibleCandidate(row,catalog);
  const {previous,current}=options.seeds || await findSemanticPlaceSeeds(options);
  onSeeds?.({previous,current});
  const roots = new Map();
  for (const row of [...(previous.length ? previous : [castState.mainPlace]),...current]) if (visible(row)) roots.set(row.id,row);
  const rows = new Map(roots), scopes = new Set();
  if (catalog?.semanticChildren || catalog?.browsePage) {
    for (const row of roots.values()) {
      if (row.hasChildren !== false && row.childCount !== 0) scopes.add(row.id);
      if (row.isAdministrative || row.livingAreaRole === 'large') continue;
      const parent = directSpaceParentIds(row)[0] || row.parentId || row.adminNodeId || await catalog.browseParent?.(row).catch(() => '');
      if (parent && parent !== catalog.navigationRoot) scopes.add(parent);
    }
    const groups = await Promise.all([...scopes].map(async scope => {
      try {
        if (catalog.semanticChildren) return await catalog.semanticChildren(scope,6);
        return (await catalog.browsePage(scope,{limit:6})).items;
      } catch { return []; }
    }));
    for (const items of groups) for (const row of items.slice(0,6)) {
      if (visible(row) && !isFloorSection(row) && row.kind !== 'facility_section') rows.set(row.id,row);
    }
  }
  return Promise.all([...rows.values()].map(async row => {
    const path = await buildStandardAnchorPath(row,{catalog,data}).catch(() => '');
    return {segments:splitHierarchySegments(path || publicName(row)),placeId:row.id,fictionalStageBoost:!!row.fictionalStageBoost};
  }));
}

async function indexedAnchorIds(path, catalog, data) {
  if (!catalog?.activationCandidates) return null;
  const segments = splitHierarchySegments(path);
  const hits = await catalog.activationCandidates([path]);
  async function matchingRows(rows, target) {
    const canonical = pathKey(target), leaf = key(target.at(-1));
    const exact = rows.filter(row => {
      if (!row?.id || key(publicName(row)) !== leaf || catalog.isPlaceHidden?.(row.id)) return false;
      const prefix = pathKey(adminPrefixSegments(row,data));
      return !prefix || canonical === prefix || canonical.startsWith(prefix+'·');
    });
    const verified = await Promise.all(exact.map(async row => {
      const standard = await buildStandardAnchorPath(row,{catalog,data});
      return pathKey(splitHierarchySegments(standard)) === canonical ? row : null;
    }));
    return verified.filter(Boolean);
  }
  const places = await matchingRows(hits || [],segments);
  if (places.length) return new Set(places.map(row=>row.id));
  if (!catalog.resolveReserveInScope || segments.length<2) return null;
  // A reserve shop is intentionally absent from the chat index. Resolve it only inside its known parent.
  const upper = segments.slice(0,-1), parents = await matchingRows(hits || [],upper);
  let scope;
  if (parents.length>1) return new Set();
  if (parents.length) scope = {parentId:parents[0].id,adminNodeId:parents[0].adminNodeId};
  else {
    const canonical = pathKey(upper), last = key(upper.at(-1));
    const districts = Object.values(data.canonicalPlaceContexts?.adminNodes || data.adminNodes || {}).filter(node =>
      key(publicName(node))===last && !catalog.isPlaceHidden?.(node.id) &&
      pathKey(adminPrefixSegments({...node,adminNodeId:node.id},data))===canonical);
    if (districts.length!==1) return null;
    scope = {adminNodeId:districts[0].id};
  }
  const row = await catalog.resolveReserveInScope(segments.at(-1),scope);
  return new Set((await matchingRows([row],segments)).map(place=>place.id));
}

async function orderedParents(asked, actual, row, catalog, data) {
  const levels = actual.map(name=>new Set([name]));
  function fits() {
    let index = 0;
    for (const name of asked) {
      while (index < levels.length && ![...levels[index]].some(field=>matchesWholeField(field,name))) index++;
      if (index === levels.length) return false;
      index++;
    }
    return true;
  }
  if (fits()) return true;
  for (const node of placeAdministrativeIdentity(row,data)?.path || []) {
    const level = actual.indexOf(key(publicName(node)));
    if (level >= 0) for (const alias of registeredAliasesOf(node)) levels[level].add(key(alias));
  }
  if (fits()) return true;
  if (!catalog?.navigationPath || !row.id) return false;
  for (const parent of await catalog.navigationPath(row.id)) {
    if (parent.id === row.id || parent.isNavigation || parent.browseOnly || parent.isAdministrative) continue;
    const level = actual.indexOf(key(publicName(parent)));
    if (level < 0) continue;
    const current = await catalog.resolve?.(parent.id) || parent;
    if (key(publicName(current)) === actual[level])
      for (const alias of registeredAliasesOf(current)) levels[level].add(key(alias));
  }
  return fits();
}

async function writtenLeafAtParent(segments,userText,parentSegments,row,catalog,data,matchingNames) {
  const written = segments.at(-1);
  const qualifiers = segments.slice(0,-1).map(key);
  if (!userText?.includes(written) || !parentSegments.length || !matchingNames.some(name=>sameName(name,qualifiers.at(-1))) ||
      !await orderedParents(qualifiers.slice(0,-1),parentSegments.slice(0,-1).map(key),row,catalog,data)) return null;
  const verifiedParentPath = parentSegments.join('·');
  return {id:row.id,path:verifiedParentPath+'·'+written,parentFallback:true,verifiedParentPath};
}

// LJ-3.3-CROSS-CITY: a model-supplied address may leave the local tree, but the active catalog owns its identity.
async function matchOutsideTree(segments, {catalog,engine,prepareRequest,settings,history,sceneTime,sceneWeather,userText}) {
  if (segments.length < 2 || !prepareRequest) return null;
  const leaf = key(segments.at(-1)), parents = segments.slice(0,-1).map(key);
  const text = [sceneTime && 'Time：'+sceneTime, sceneWeather && 'Weather：'+sceneWeather, 'Location：'+segments.join('·')].filter(Boolean).join('\n');
  const messages = [...(history || []), {is_user:true,mes:text,ljPreSendScene:{}}];
  const result = await prepareRequest(messages,settings,{engine,requestType:'normal',matchOnly:true});
  const {directPlaceIds:ids = [], placeMatchDiagnostics:d} = result || {};
  if (ids.length > 1 || d?.ambiguousPlaceIds?.length || d?.ambiguousAdministrativeContext) return null;
  const data = engine?.data || {}, admin = d?.activeAdministrativeContext;
  if (!ids.length || ids[0]===admin?.id) {
    if (admin?.evidence?.source !== 'current_user' || catalog?.isPlaceHidden?.(admin.id)) return null;
    const nodes = data.canonicalPlaceContexts?.adminNodes || data.adminNodes || {};
    const byId = Array.isArray(nodes) ? new Map(nodes.map(n=>[n.id,n])) : null;
    const adminNodes = (admin.adminPath || []).map(id=>byId ? byId.get(id) : nodes[id]).filter(Boolean);
    const parent = byId?.get(admin.id) || nodes[admin.id] || admin;
    return writtenLeafAtParent(segments,userText,adminPrefixSegments({...admin,adminNodes},data),parent,catalog,data,completePlaceNames(parent));
  }
  const id = ids[0], evidence = d?.matches?.find(hit=>hit.id===id);
  if ((d?.selectedEntry?.source || evidence?.source?.source) !== 'current_user') return null;
  if (catalog?.isPlaceHidden?.(id)) return null;
  const row = result.focusPlace?.id === id ? result.focusPlace : await catalog?.resolve?.(id) || catalog?.get?.(id);
  if (!row || row.isAdministrative || row.isNavigation || row.browseOnly) return null;
  const names = completePlaceNames(row);
  const path = await buildStandardAnchorPath(row,{catalog,data}), actual = splitHierarchySegments(path);
  if (!names.some(name=>sameName(name,leaf)) && key(evidence?.trigger || '')!==leaf) {
    return writtenLeafAtParent(segments,userText,actual,row,catalog,data,names);
  }
  const actualParents = actual.slice(0,-1).map(key);
  return row.fictionalStageBoost || await orderedParents(parents,actualParents,row,catalog,data) ? {path,id} : null;
}

export async function selectSemanticPlace(answer, rows, options = {}) {
  const {catalog,engine} = options;
  if (!answer) return null;
  const segments = splitHierarchySegments(answer), wanted = pathKey(segments);
  if (!wanted) return null;
  rows = rows.filter(row=>!row.placeId || !catalog?.isPlaceHidden?.(row.placeId));
  const entered = segments.map(key), leaf = entered.at(-1);
  const preferred = rows.filter(row => {
    if (!row.placeId || !sameName(row.segments.at(-1),leaf)) return false;
    return row.fictionalStageBoost || engine?.data?.canonicalPlaceContexts?.rows?.[row.placeId]?.fictionalStageBoost ||
      catalog?.get?.(row.placeId)?.fictionalStageBoost;
  });
  if (preferred.length && new Set(preferred.map(row=>row.placeId)).size===1) {
    return {id:preferred[0].placeId,path:preferred[0].segments.join('·')};
  }
  const matches = new Map(), ids = new Set();
  for (const row of preferred.length ? preferred : rows) {
    const path = row.segments.join('·'), canonical = pathKey(row.segments);
    if (!samePath(row.segments.slice(-entered.length),entered) && (!row.storyName || !sameName(row.storyName,wanted))) continue;
    if (row.placeId) ids.add(row.placeId);
    if (!matches.has(canonical) || row.placeId) matches.set(canonical,{path,id:row.placeId || ''});
  }
  if (!matches.size) return await matchOutsideTree(segments,options).catch(()=>null);
  if (ids.size > 1) return null;
  if (matches.size > 1 && [...matches.values()].some(hit => !hit.id)) return null;
  const chosen = matches.values().next().value;
  if (chosen.id) return chosen;
  const canonical = pathKey(splitHierarchySegments(chosen.path));
  // An anchor's story name and the tree's known ID can refer to the same displayed path.
  const shown = new Set(rows.filter(row => row.placeId && pathKey(row.segments) === canonical).map(row => row.placeId));
  if (shown.size > 1) return null;
  if (shown.size) return {path:chosen.path, id:[...shown][0]};
  const indexed = await indexedAnchorIds(chosen.path,catalog,engine?.data || {}).catch(() => null);
  if (indexed) {
    if (indexed.size > 1) return null;
    if (indexed.size) chosen.id = [...indexed][0];
    return chosen;
  }
  if (catalog?.search) {
    const hit = await resolveCastPlacePath(chosen.path,{catalog,engine});
    if (hit.matchedLevel === 'exact' && hit.placeEntity) {
      const resolved = await buildStandardAnchorPath(hit.placeEntity,{catalog,data:engine?.data || {}});
      if (pathKey(splitHierarchySegments(resolved)) === canonical && !catalog.isPlaceHidden?.(hit.placeEntity.id)) chosen.id = hit.placeEntity.id;
    }
  }
  return chosen;
}
