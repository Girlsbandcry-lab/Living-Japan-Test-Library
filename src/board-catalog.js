import { createGeographicDirectory } from './geographic-directory.js';
import { placeScanText } from './structured-scene-fields.js';
import {createPlaceRank,displayPlaceName} from './place-ranking.js';
import { spatialParentIds } from './map-document-composition.js';
import { matchesSearchFields, matchesPlaceFragments, normalizeSearchText, prepareSearchFields, tokenizeSearchQuery } from './search-text.js';
import { placeCategoryChoices, placeCategoryPath, suggestPlaceCategories } from './place-category-search.js';
import { createTextSearchSession } from './text-search-session.js';
import { createMapSearchSession } from './map-search-session.js';
import { hiddenPlaceId, normalizeHiddenPlaceIds } from './place-hidden.js';
import { createSearchResultItem } from './search-result.js';
import { applyPlaceEdit, placeEditCategorySignature, placeEditPackageId } from './place-edits.js';
import { boardNavigationRoot, isWorkPlaceId, parseShortPlaceIdQuery } from './place-numbers.js';
import { personalPlaceSnapshots } from './personal-place-data.js';
import { cleanNameList, createSmartTextScanner } from './smart-name-folding.js';
import { declaredPlaceNames, normalizeSurfacePlaceEntity, registeredAliasesOf, surfaceNameOf, searchableFullPlaceNames, joinedAddressTerms } from './place-surface-names.js';

import { boardContainerLevel, boardContainerLabel, isPausedBoardRegion } from './board-region-containers.js';
import { addressLink, wholeAddressWords, writtenBranches, narrowByEarlierBranch } from './place-admin-context.js';
import { bindMapSelection, markAppendedPlace, readingDetails, selectedMapId } from './diagnostic-reading.js';
import { priorCalendarFloor } from './story-realm-scene.js';
import { createLivingAreaExpansion } from './living-area-expansion.js';
export { BOARD_ADMIN_LEVELS } from './board-region-containers.js';

const SHORT_NAME_PREFIX_RE = /(?:去(?:了)?|到(?:了)?|在|从|從|往|向|回到?|返回|前往|来到|來到|抵达|抵達|路过|路過|经过|經過|住在|搬到|位于|位於|进入|進入|离开|離開|走进|走進|身处|身處|地点(?:是)?|地點(?:是)?|场景(?:在|是)?|場景(?:在|是)?|目的地(?:是)?|店名(?:是|叫)?|名叫|约在|約在)\s*[:：]?\s*$/u;
const SHORT_NAME_TAIL_RE = /^\s*(?:(?:店|馆|館|楼|樓|城|国|國|州|郡|县|縣|市|区|區)(?=$|[\s\p{P}\p{S}]|的|里|裡|内|內|门口|門口|附近|周边|周邊)|附近|周边|周邊|门口|門口|里面|裡面|内部|內部|外面|吃|喝|用餐|看展|散步)/u;

function shortBoardPlaceAllows(normInput, start, end, rawSpan) {
  if (Array.from(rawSpan.trim()).length !== 1) return true;
  const before = normInput.slice(0, start);
  const after = normInput.slice(end);
  const leftBoundary = !before || /[\s\p{P}\p{S}]$/u.test(before);
  const rightBoundary = !after || /^[\s\p{P}\p{S}]/u.test(after);
  if (leftBoundary && rightBoundary) return true;
  const namedPos = SHORT_NAME_PREFIX_RE.test(before);
  const validTail = SHORT_NAME_TAIL_RE.test(after);
  return (leftBoundary || namedPos) && (rightBoundary || validTail);
}

export function createBoardCatalog(board, {data} = {}) {
  const rootId = boardNavigationRoot;
  const root = {id:rootId, name:board.name, kind:'navigation-region', isNavigation:true, browseOnly:true};
  const builtins = new Map(), callbacks = new Map(), searchEpoch = new Map();
  for (const g of board.groups || []) {
    builtins.set(g.id, normalizeSurfacePlaceEntity({...g, type:boardContainerLabel(g) || '行政区', isAdministrative:true, kind:g.kind || 'administrative'}));
  }
  const withdrawnIds = new Set(board.mapWithdrawals || []);
  for (const p of board.places || []) {
    if (!withdrawnIds.has(p.id)) {
      const {body,bodyId,bodySha256,defaultEnabled,...row} = p;
      builtins.set(p.id, normalizeSurfacePlaceEntity({...row, type:boardContainerLabel(p) || p.type || '地点', kind:p.kind || 'content_object'}));
    }
  }
  const publicBuiltins = new Map(builtins);
  let rows = new Map(), signature, revision = 0, graph, spatialCategories;
  let categoryChoices = [], categoryNames = new Map();
  const personal = new Set();

  let searchHiddenIds = new Set(), hiddenSignature = '[]';
  function synchronize(state = {}) {
    const hidden = normalizeHiddenPlaceIds(state.livingJapanSettings?.hiddenPlaceIds).sort();
    const visibility = JSON.stringify(hidden);
    if (hiddenSignature !== visibility) {
      hiddenSignature = visibility;
      searchHiddenIds = new Set(hidden.flatMap(id => [id, hiddenPlaceId(id, data)]));
    }
    const categories = spatialCategories || state.materialLibrary?.categories;
    const next = JSON.stringify([state.placeEdits, state.customSlots, state.materialLibrary?.places, state.personalPlaces, state.placeBodyOverrides]) + placeEditCategorySignature(categories);
    if (next === signature) return false;
    signature = next; revision++; personal.clear();
    categoryChoices = placeCategoryChoices(null,categories);
    categoryNames = new Map(categoryChoices.map(c=>[c.id,c.name]));
    const sources = new Map(builtins);
    for (const [id,row] of personalPlaceSnapshots(state)) {
      if (!sources.has(id)) {
        sources.set(id, normalizeSurfacePlaceEntity({...row, personalPlace:true, canonicalPlace:true}));
        personal.add(id);
      }
    }
    for (const row of Object.values(state.customSlots || {})) {
      if (row?.entityId && surfaceNameOf(row) && !sources.has(row.entityId)) {
        sources.set(row.entityId, normalizeSurfacePlaceEntity({...row, id:row.entityId}));
      }
    }
    for (const [id,row] of Object.entries(state.materialLibrary?.places || {})) {
      if (surfaceNameOf(row) && !sources.has(id)) {
        sources.set(id, normalizeSurfacePlaceEntity({...row, id}));
      }
    }
    for (const id of Object.keys(state.placeEdits?.created || {})) {
      if (!sources.has(id)) {
        sources.set(id, {id, nameSurfaceVersion:1, kind:'content_object', userCreated:true, personalPlace:true, packageIds:[placeEditPackageId(id)]});
      }
      personal.add(id);
    }
    for (const id of Object.keys(state.placeEdits?.overrides || {})) if (sources.has(id)) personal.add(id);

    root.childCount = 0;
    root.hasChildren = false;
    rows = new Map([[rootId,root]]);
    const editState = {...state, spatialCategories:categories, isolatedBoardRuntime:true};
    for (const [id,source] of sources) {
      const e = displayPlaceName(normalizeSurfacePlaceEntity(applyPlaceEdit(source, editState)));
      const declared = spatialParentIds(e);
      const candidates = declared.length || Object.hasOwn(e,'parentId') ? declared : e.containedBy || [];
      const parents = [...new Set(candidates.filter(pid => sources.has(pid) && pid !== e.id))];
      if (!parents.length) parents.push(sources.has(e.adminNodeId) && e.adminNodeId !== e.id ? e.adminNodeId : rootId);
      const parent = parents[0];
      const level = boardContainerLevel(e.typeId), label=boardContainerLabel(e);
      rows.set(id, {...e, ...(level ? {type:label, displayType:label, kind:level.kind, isAdministrative:true} : {}),
        regionCode:board.id, parentId:parent, parents:parents.map(pid => ({id:pid})), childCount:0, hasChildren:false});
    }
    for (const row of rows.values()) {
      if (row === root) continue;
      const lineage = [], visited = new Set();
      let ancestor = row;
      while (ancestor && ancestor !== root && !visited.has(ancestor.id)) {
        visited.add(ancestor.id);
        if (ancestor.isAdministrative) {
          const {id, name, label, kind, parentId} = ancestor;
          const aliases = registeredAliasesOf(ancestor);
          const type=boardContainerLabel(ancestor);
          lineage.unshift({id, name, label:label || name, kind, parentId, ...(ancestor.realmOverride && {realmOverride:ancestor.realmOverride}), ...(type && {type,displayType:type,typeId:ancestor.typeId}), searchAliases:aliases, aliases});
        }
        ancestor = rows.get(ancestor.parentId);
      }
      row.adminNodes = lineage;
      row.adminPath = lineage.map(node => node.id);
      row.adminNodeId = row.adminPath.at(-1) || null;
    }
    // LJ-BOARD-FOLDER-ACTIVATION-20261119: board regions & materials remain strictly independent per board.
    if ((board.activationRule || 'folder') === 'folder') {
      const contexts = {}, regions = {}, adminNodes = {};
      for (const row of rows.values()) {
        if (row === root) continue;
        let top = row;
        const visited = new Set([row.id]);
        while (rows.has(top.parentId) && top.parentId !== rootId && !visited.has(top.parentId)) {
          top = rows.get(top.parentId); visited.add(top.id);
        }
        const lineage=row.adminNodes.filter(node=>boardContainerLevel(node.typeId));
        row.climateRegionId = lineage.at(-1)?.id || top.id;
        regions[top.id] = { id: top.id, name: top.name, parentId: null, ...(top.realmOverride && {realmOverride:top.realmOverride}) };
        for(const [index,node] of lineage.entries()){
          regions[node.id]={id:node.id,name:node.name,parentId:lineage[index-1]?.id || (node.id===top.id?null:top.id),
            ...(node.realmOverride && {realmOverride:node.realmOverride})};
          adminNodes[node.id]=node;
        }
        const within = row.parentId === rootId ? [] : [{id:row.parentId, kind:'within'}];
        const oldGroup = !boardContainerLevel(row.typeId) && (row.isAdministrative || row.type === '行政区');
        contexts[row.id] = { ...row, nameSurfaceVersion:1, canonicalPlace:true, adminPath:lineage.map(node=>node.id), adminNodes:lineage, adminNodeId:lineage.at(-1)?.id || null,
          ...(oldGroup ? {kind:'content_object', isAdministrative:false, type:row.displayType || '地点'} : {}),
          related:within };
        if (row !== top && oldGroup) Object.assign(row, {kind:'content_object', isAdministrative:false, type:row.displayType || '地点'});
      }
      for (const row of Object.values(contexts)) {
        const parent = contexts[row.parentId];
        if (parent) parent.related.push({id:row.id, kind:'contains'});
      }
      if (data) {
        data.canonicalPlaceContexts = { aliases:{}, rows:contexts, adminNodes };
        data.boardFolderRegions = regions;
      }
    }
    for (const row of rows.values()) {
      for (const {id} of row.parents || []) {
        const parent = rows.get(id);
        parent.childCount++;
        parent.hasChildren = true;
      }
    }
    graph = createGeographicDirectory({index:{}, rootId, read:async()=>[], lookup:async id=>rows.get(id), supplements:async()=>[...rows.values()]});
    return true;
  }
  synchronize();

  function find(query, {entityIds, exactFirst, categoryId, manual=false} = {}) {
    const allowed = entityIds && new Set(entityIds);
    if (!categoryId && isWorkPlaceId(query)) return rows.has(query) && !searchHiddenIds.has(query) && (!allowed || allowed.has(query)) ? [rows.get(query)] : [];
    const shortQueryId = parseShortPlaceIdQuery(query);
    if (manual && !categoryId && shortQueryId && rows.has(shortQueryId) && !searchHiddenIds.has(shortQueryId) && (!allowed || allowed.has(shortQueryId))) return [rows.get(shortQueryId)];
    const tokens=manual && tokenizeSearchQuery(query);
    const matched = Array.from(rows.values()).filter(e => {
      if (e.id === rootId || searchHiddenIds.has(e.id) || (allowed && !allowed.has(e.id))) return false;
      if (categoryId) return placeCategoryPath(e).includes(categoryId);
      if (shortQueryId && e.id === shortQueryId) return true;
      // Archival originalName is strictly excluded from search!
      const ownFields = [surfaceNameOf(e), ...registeredAliasesOf(e), ...searchableFullPlaceNames(e), e.displayType, e.type, e.subtype,
        ...placeCategoryPath(e).map(id=>categoryNames.get(id)).filter(Boolean)];
      if (manual) return matchesPlaceFragments(prepareSearchFields(ownFields),tokens);
      const contextFields=[],seen=new Set([e.id]);
      const pending=[...(e.parents || [])];
      while(pending.length){
        const parent=rows.get(pending.pop().id);
        if(!parent || parent===root || seen.has(parent.id))continue;
        seen.add(parent.id);contextFields.push(surfaceNameOf(parent),...registeredAliasesOf(parent));pending.push(...(parent.parents||[]));
      }
      return matchesSearchFields(ownFields, query, contextFields);
    });
    if ((exactFirst || shortQueryId) && query) {
      const qNorm = normalizeSearchText(query);
      if (qNorm || shortQueryId) {
        const rankOf = e => {
          if (shortQueryId && e.id === shortQueryId) return -1;
          const sNorm = normalizeSearchText(surfaceNameOf(e));
          if (sNorm === qNorm) return 0;
          const aliases = registeredAliasesOf(e).map(normalizeSearchText);
          if (aliases.includes(qNorm)) return 1;
          if (sNorm.startsWith(qNorm) || aliases.some(a => a.startsWith(qNorm))) return 2;
          return 3;
        };
        matched.sort((a, b) => rankOf(a) - rankOf(b) || String(a.id).localeCompare(String(b.id)));
      }
    }
    return matched.sort((a,b) => Number(!!b.fictionalStageBoost) - Number(!!a.fictionalStageBoost));
  }

  let rankSource,rankStamp,rankSignature,rankVersion=0,rankCache={};
  function rankingContext(){
    const stamp=revision+'/'+(rankSource?.version() || 0)+'/'+hiddenSignature;
    if(rankStamp!==stamp){
      rankStamp=stamp;
      const data=rankSource?.read() || {},signature=JSON.stringify([revision,hiddenSignature,data]);
      if(signature===rankSignature)return rankCache;
      rankSignature=signature;
      rankCache={...data,version:++rankVersion};
      for(const [ids,field] of [['favorites','favoriteContainers'],['bodies','bodyContainers']]){
        const parents=new Set(), pending=[...(rankCache[ids] || [])];
        while(pending.length){
          const row=rows.get(pending.pop());
          for(const ref of row?.parents || []){
            if(ref.id===rootId || parents.has(ref.id))continue;
            parents.add(ref.id);pending.push(ref.id);
          }
        }
        rankCache[field]=[...parents];
      }
    }
    return rankCache;
  }
  const notify = e => callbacks.get(e.requestScope)?.(e);
  async function scan(query, options) {
    const matches = find(query, {...options,manual:true}).filter(row => !searchHiddenIds.has(row.id));
    const priority = matches.filter(row => row.fictionalStageBoost);
    if (priority.length) options.onBatch(priority, {phase:'exact-preview',scanned:0});
    options.onBatch(matches, {phase:'remainder',scanned:rows.size});
    return {scanned:rows.size};
  }
  const text = createTextSearchSession({scan, formatItem:createSearchResultItem, onUpdate:notify});
  const map = createMapSearchSession({scan, formatItem:createSearchResultItem, onUpdate:notify,
    positionOf:e=>{const p=e.coordinates;return {kind:p?'point':'unlocated',point:p ? {x:p.mapX??p.longitude??0,y:p.mapY??p.latitude??0} : null};}});

  async function start(session, query, opts) {
    const epoch = (searchEpoch.get(opts.requestScope) || 0) + 1;
    searchEpoch.set(opts.requestScope, epoch);
    if (opts.directoryId && opts.directoryId !== rootId) {
      const descendants = new Set((await graph.descendantScope(opts.directoryId)).ids);
      opts = {...opts, entityIds:opts.entityIds ? opts.entityIds.filter(id=>descendants.has(id)) : [...descendants]};
    }
    if (searchEpoch.get(opts.requestScope) !== epoch) return {cancelled:true};
    callbacks.set(opts.requestScope, opts.onUpdate);
    return session.start(query, {...opts, regionCode:board.id, rankContext:{...rankingContext(),placePicker:Boolean(opts.placePicker)}});
  }

  let latestState = {};
  const prepare = async state => { latestState = state; return synchronize(state); };
  prepare.nameSurfaceVersion = 1;
  const syncPersonal = (state, categories) => {
    latestState = state;
    if (categories) spatialCategories = categories;
    synchronize(state);
  };
  prepare.setSpatialCategories = (categories, state) => syncPersonal(state, categories);

  function rowActivationSpecs(row) {
    const surface = surfaceNameOf(row);
    const primaryList = cleanNameList([surface, ...searchableFullPlaceNames(row)]);
    const primarySet = new Set(primaryList);
    const declared = new Set(declaredPlaceNames(row));
    const aliasList = registeredAliasesOf(row).filter(a => !primarySet.has(a));
    // Archival originalName is strictly excluded from activation!
    return [
      ...primaryList.map(term => ({ term, isPrimary: true, declared: declared.has(term) })),
      ...aliasList.map(term => ({ term, isPrimary: false })),
    ];
  }

  function ancestorFoldersOf(row) {
    const out = [], seen = new Set([row.id]);
    let cur = rows.get(row.parentId);
    while (cur && cur !== root && !seen.has(cur.id)) {
      seen.add(cur.id);
      out.push(cur);
      cur = rows.get(cur.parentId);
    }
    const top = rows.get(row.climateRegionId);
    if (top && top !== root && !seen.has(top.id)) out.push(top);
    return out;
  }

  // LJ-R64-BOARD-AREA: use the board's own parent links, including skipped levels and user-defined region names.
  function qualifyAddress(text, spans) {
    const words=wholeAddressWords([...spans.values()]);
    const path=[words[0]];
    for (const prior of words.slice(1)) {
      const next=path[0];
      const gap=text.slice(prior.end,next.end-next.length);
      if (!addressLink(gap) && !(/^\s*\(\s*$/u.test(gap) && /^\s*\)/u.test(text.slice(words[0].end)))) break;
      path.unshift(prior);
    }
    // An explicit path with incompatible regions ends at the last confirmed level.
    if (path.length>1 && path.some(word=>word.hits.some(hit=>boardContainerLevel(hit.row.typeId)))) {
      const related=(a,b)=>ancestorFoldersOf(a.row).some(row=>row.id===b.row.id) ||
        ancestorFoldersOf(b.row).some(row=>row.id===a.row.id);
      let previous=path[0];
      for (const next of path.slice(1)) {
        const declared=next.hits.filter(hit=>hit.declared);
        const scope=declared.length ? declared : next.hits;
        const hits=scope.filter(hit=>previous.hits.some(owner=>related(hit,owner)));
        if (!hits.length && !declared.length) return previous;
        next.hits=hits.length ? hits : declared;
        previous=next;
      }
      for (let i=path.length-2;i>=0;i--){
        const word=path[i];
        if (word.hits.length<2 || word.hits.some(hit=>hit.declared)) continue;
        const matches=word.hits.filter(hit=>path[i+1].hits.some(next=>related(hit,next)));
        if (matches.length) word.hits=matches;
      }
    }
    const evidence=words.flatMap(({hits,end,length})=>hits.map(hit=>({
      ...hit, id:hit.row.id, start:end-length, end, primary:hit.isPrimary,
      stage:hit.row.fictionalStageBoost,
      parents:ancestorFoldersOf(hit.row).map(owner=>owner.id)
    })));
    const sameAddress=(a,b)=>{
      const [earlier,later]=a.start<=b.start ? [a,b] : [b,a];
      if (earlier.end>later.start) return true;
      const between=text.slice(earlier.end,later.start);
      return !/[\n。！？!?；;]/u.test(between);
    };
    const branch=writtenBranches(evidence,sameAddress);
    const last=branch[0];
    const target=branch.find(hit=>hit.declared && sameAddress(last,hit)) || last;
    return {hits:branch.filter(hit=>hit.start===target.start && hit.end===target.end),
      end:target.end,length:target.end-target.start};
  }
  if ((board.activationRule || 'folder') === 'folder') prepare.prepareRequest = async (messages, settings, {engine, requestType, focusPlaceId, calendarTrial, exclusiveFocus}) => {
    const entries = engine.collectChannelEntries(messages, 'EX', settings.historyDepth, requestType, settings)
      .map(entry=>{
        const start=entry.locationBoundary ? entry.text.lastIndexOf(entry.locationBoundary) : -1;
        return {...entry,text:start<0 ? placeScanText(entry.text) : ' '.repeat(start)+entry.locationBoundary};
      });
    let result = { directPlaceIds:[], matches:[], stopReason: settings.masterEnabled ? 'no_place_match' : 'master_disabled' };
    const focus=settings.masterEnabled && rows.get(focusPlaceId);
    const fixed=focus && (calendarTrial || exclusiveFocus || boardContainerLevel(focus.typeId));
    const byFloor=new Map(), prior=entries.at(-1)?.previousTaggedLocation;
    bindMapSelection(boardCatalog,messages,entries[0]);
    const readable=prior ? [...entries,prior] : entries;
    function resolveFloor(index) {
      if (!byFloor.has(index)) byFloor.set(index,readFloor(index));
      return byFloor.get(index);
    }
    function readFloor(index) {
      const entry=readable[index];
      const scanner = createSmartTextScanner([entry.text]);
      const normInput = scanner.normalizedInputs[0] || '';
      const joined=joinedAddressTerms(entry===prior ? entry.text : entry.locationBoundary,rows.values(),
        row=>ancestorFoldersOf(row).map(owner=>owner.id));
      const spans = new Map();
      for (const row of rows.values()) {
        if (row === root || searchHiddenIds.has(row.id) || isPausedBoardRegion(row,settings)) continue;
        for (const { term, isPrimary, declared } of rowActivationSpecs(row)) {
          const forms=scanner.matchedRawSpans(term);
          const literal=term.normalize('NFKC').toLocaleLowerCase();
          for (const rawSpan of joined.get(row.id)?.has(literal) && !forms.includes(literal) ? [literal,...forms] : forms) {
            let from = normInput.length;
            while (from >= 0) {
              const position = normInput.lastIndexOf(rawSpan, from);
              if (position < 0) break;
              const finish = position + rawSpan.length;
              if (shortBoardPlaceAllows(normInput, position, finish, rawSpan)) {
                let span = spans.get(finish);
                if (!span || rawSpan.length > span.length) {
                  span={position,end:finish,length:rawSpan.length,hits:[]};
                  spans.set(finish,span);
                }
                if (rawSpan.length === span.length) {
                  const existing = span.hits.find(hit => hit.row.id === row.id);
                  if (!existing) span.hits.push({ row, name: rawSpan, isPrimary, declared });
                  else { existing.isPrimary ||= isPrimary; existing.declared ||= declared; }
                }
              }
              if (position === 0) break;
              from = position - 1;
            }
          }
        }
      }
      if (!spans.size) return null;
      let {hits,end,length}=qualifyAddress(normInput,spans);
      if (hits.length>1) {
        const id=selectedMapId(entry,end-length,end);
        const picked=id && hits.find(hit=>hit.row.id===id);
        if (picked) hits=[picked];
      }
      if (hits.length>1) {
        // Only the already resolved earlier branch can supply an omitted prefix.
        for (let i=index+1;i<readable.length;i++) {
          const previous=resolveFloor(i);
          if (!previous && readable[i].locationBoundary==null) continue;
          const owner=rows.get(previous?.directPlaceIds[0]);
          if (!owner) break;
          const written=[owner.id,...ancestorFoldersOf(owner).map(row=>row.id)];
          hits=narrowByEarlierBranch(hits,written,hit=>ancestorFoldersOf(hit.row).map(row=>row.id));
          break;
        }
      }
      if (hits.length === 1) {
        const {row, name} = hits[0];
        const source={source:entry.source,messageIndex:entry.messageIndex,historyIndex:entry.historyIndex,path:entry.path,tagNames:entry.tagNames,
          ...readingDetails(entry,end-length,end)};
        return {
          directPlaceIds:[row.id],
          matches:[{id:row.id, displayName:row.name, trigger:name, position:end-length,triggerEnd:end,source}],
          stopReason:'matched',
        };
      } else {
        return {
          directPlaceIds:[],
          matches:[],
          stopReason:'ambiguous_named_place',
          boardFolders:true,
          ambiguousPlaceIds:hits.map(hit => hit.row.id),
        };
      }
    }
    if (settings.masterEnabled && !fixed) {
      const stay=[];
      for (const [index,entry] of entries.entries()) {
        const floor=resolveFloor(index);
        if (!floor && entry.locationBoundary==null) continue;
        if (!stay.length) {
          if (!floor) break;
          result=floor;
          if (!floor.directPlaceIds.length) break;
          markAppendedPlace(entry,floor.matches);
        }
        const ids=floor?.directPlaceIds || [];
        stay.push({messageIndex:entry.messageIndex,placeIds:ids});
      }
      if (stay.length && entries.length>1) result.stayDirectLocations=stay;
      if (prior) {
        const older=resolveFloor(entries.length);
        if (older) result[priorCalendarFloor]={messageIndex:prior.messageIndex,placeIds:older.directPlaceIds};
      }
    }
    if (focus && !isPausedBoardRegion(focus,settings)) {
      if (fixed) {
        const source={source:calendarTrial?'calendar_focus':'focus',messageIndex:0,historyIndex:0};
        result={directPlaceIds:[focus.id],matches:[{id:focus.id,displayName:focus.name,source}],selectedEntry:source,stopReason:'matched'};
      } else result.directPlaceIds = [...new Set([focusPlaceId,...result.directPlaceIds])];
    }
    const focusPlace=rows.get(result.directPlaceIds[0]);
    if (boardContainerLevel(focusPlace?.typeId)) {
      const hit=result.matches[0], evidence={...hit.source,trigger:hit.trigger};
      const livingExpansion=createLivingAreaExpansion(engine.data,[],settings);
      livingExpansion.materialContexts.push({entity:focusPlace,climateOnly:true});
      result={...result,directPlaceIds:[],matches:[],stopReason:'no_paired_place_in_context',activeAdministrativeContext:{...focusPlace,evidence}};
      return {changed:false,directPlaceIds:[],placeMatchDiagnostics:result,focusPlace,livingExpansion};
    }
    return { changed:false, directPlaceIds:result.directPlaceIds, placeMatchDiagnostics:result, focusPlace };
  };

  prepare.resolve = async id => rows.get(id);
  prepare.resolveBuiltin = async id => {
    const row = builtins.get(id);
    return row && !boardContainerLevel(row.typeId) && (board.activationRule || 'folder') === 'folder' && (row.isAdministrative || row.type === '行政区')
      ? {...row, kind:'content_object', isAdministrative:false, type:row.displayType || '地点'}
      : row;
  };
  prepare.hasBuiltinPlaceNumber = id => builtins.has(id);
  prepare.browseNode = async id => graph.node(id);

  function relatedDisplay(entity) {
    if (!entity) return [];
    const linked = new Set((entity.related || []).map(ref => ref.id));
    return createPlaceRank(rankingContext()).sort([...rows.values()].filter(row => row.id !== entity.id && row.id !== rootId &&
      (linked.has(row.id) || row.parentId === entity.id || row.id === entity.parentId ||
       (entity.parentId !== rootId && row.parentId === entity.parentId)))).slice(0, 8);
  }

  const boardCatalog = {
    castPathRevision: () => revision + '/' + hiddenSignature,
    prepare, setPersonalPlaces:syncPersonal, setPlaceRankSource(source){rankSource=source;rankStamp=null;},rankingRevision:()=>rankingContext().version,
    setAuthorPlaces(places, withdrawn = []) {
      builtins.clear();
      for (const [id,row] of publicBuiltins) builtins.set(id,row);
      for (const id of withdrawn) if (!builtins.get(id)?.isAdministrative) builtins.delete(id);
      for (const record of places) {
        const {body, bodyId, bodySha256, defaultEnabled, ...row} = record;
        builtins.set(row.id, normalizeSurfacePlaceEntity({...row, authorSupplement:true, canonicalPlace:true, type:boardContainerLabel(row) || row.type || '地点', kind:row.kind || 'content_object'}));
      }
      signature = null;
      synchronize(latestState);
    },
    navigationRoot:rootId, isPlaceHidden:id=>searchHiddenIds.has(id), get:id=>rows.get(id), resolve:prepare.resolve, resolveBuiltin:prepare.resolveBuiltin,
    regions:()=>[{code:board.id, name:board.name, available:true}], availability:()=>({available:true}), projection:()=>null,
    personalIds:()=>[...personal], mapPlaces:()=>[...rows.values()].filter(e=>e.coordinates), district:()=>null,
    browsePage:(id,opts)=>graph.page(id,{...opts,rankContext:rankingContext()}), browseNode:id=>graph.node(id), browseEntryId:e=>typeof e==='string'?e:e?.id,
    browseLocation:(e,o)=>graph.locate(typeof e==='string'?e:e.id,{...o,rankContext:rankingContext()}), navigationPath:(id,o)=>graph.path(id,o), ancestorPaths:(id,o)=>graph.ancestorPaths(id,o),
    normalizeBrowseState:async state=>({...state, current:rows.has(state.current)?state.current:rootId}),
    searchCategories:q=>suggestPlaceCategories(null,q,3,categoryChoices),
    searchCategoryName:id=>categoryNames.get(id),
    search:async(q,o={})=>find(q,o).slice(0,o.limit??100), startTextSearch:(q,o)=>start(text,q,o), startMapSearch:(q,o)=>start(map,q,o),
    textSearchPage:async(id,o)=>text.page(id,o), mapSearchPage:async(id,o)=>map.page(id,o),
    cancelSearch:scope=>{searchEpoch.set(scope,(searchEpoch.get(scope)||0)+1); text.cancel(scope); map.cancel(scope); callbacks.delete(scope);},
    relatedPage:(entity,opts)=>graph.page(null,{...opts,rankContext:rankingContext(), siblingsOf:entity.id,
      administrativeOnly:(board.activationRule || 'folder') !== 'folder' && (entity.isAdministrative || entity.type === '行政区')}),
    relatedDisplay, relatedDisplayRevision:()=>rankingContext().version,
    destroy(){text.clear(); map.clear(); callbacks.clear();}
  };
  return boardCatalog;
}
