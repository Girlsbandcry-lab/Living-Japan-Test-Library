import {foldSmartKey} from './smart-name-folding.js';
import {registeredActivationNames,surfaceNameOf} from './place-surface-names.js';
import {regionIdsForPlace} from './region-groups.js';
import {MATERIAL_REGIONS} from './material-climate-region.js';

// LJ-R66-VENUE-LINK: bind a full public name once. The stored name is the author's text, not the key after a move.
export const venueKey=name=>foldSmartKey(name,{compactSpaces:true});
const indexes=new WeakMap();
const labels=row=>[surfaceNameOf(row),...registeredActivationNames(row)].filter(Boolean);
const values=source=>Object.values(source || {});
const nationalLibrary={regions:Object.fromEntries(MATERIAL_REGIONS.map(row=>[row.id,row]))};

function directory(data) {
  const canonical=data.canonicalPlaceContexts;
  const old=indexes.get(data);
  if (old && old.canonical===canonical && old.extra===data.venueLinkRows && old.folders===data.boardFolderRegions) return old;
  const regions=new Map(), places=new Map();
  for (const list of [data.adminNodes,canonical?.adminNodes,data.boardFolderRegions]) {
    for (const node of values(list)) if (node?.id) regions.set(node.id,{...regions.get(node.id),...node,isAdministrative:true});
  }
  for (const list of [data.materialLibrary?.places,data.personalPlaces,data.placeEdits?.created,canonical?.rows,data.venueLinkRows]) {
    for (const row of values(list)) {
      if (!row?.id || row.isNavigation) continue;
      if (row.isAdministrative || regions.has(row.id) || row.typeId?.startsWith('board-admin:')) {
        regions.set(row.id,{...regions.get(row.id),...row,isAdministrative:true});
      } else places.set(row.id,row);
    }
  }
  const lookup=new Map();
  function add(row) {
    for (const label of labels(row)) {
      const key=venueKey(label);
      if (!lookup.has(key)) lookup.set(key,new Set());
      lookup.get(key).add(row);
    }
  }
  for(const row of regions.values()) add(row);
  const lazy=data.regionPackageMode && !data.isolatedBoardRuntime && !data.boardFolderRegions;
  if(!lazy) for(const row of places.values()) add(row);
  else for(const row of values(data.venueLinkRows)) if(places.get(row.id)===row) add(row);
  const index={regions,places,lookup,canonical,extra:data.venueLinkRows,folders:data.boardFolderRegions};
  indexes.set(data,index);
  return index;
}

export function venueRow(data,id) {
  const {regions,places}=directory(data);
  return regions.get(id) || data.canonicalPlaceContexts?.rows?.[id] || places.get(id);
}

// A branch may have just one level. Life areas and buildings have ordinary place IDs.
export function venueLine(data,row) {
  const ids=new Set(), path=[];
  const {regions,places}=directory(data);
  function push(value) {
    if (!value) return;
    const id=typeof value==='string'?value:value.id;
    if(!id || ids.has(id))return;
    ids.add(id);
    path.push(regions.get(id) || places.get(id) || (typeof value==='string'?{id,name:value}:value));
  }
  const line=[],seen=new Set();
  let at=row;
  while (at && !seen.has(at.id)) {
    line.unshift(at);
    seen.add(at.id);
    const refs=[at.parentId,at.related?.find(e=>e.kind==='within')?.id,at.adminNodeId,at.administrativeNodeId,at.climateRegionId];
    const parent=refs.find(id=>id && !seen.has(id) && (regions.has(id) || places.has(id) || data.canonicalPlaceContexts?.rows?.[id]));
    at=parent && venueRow(data,parent);
  }
  for (const node of line) {
    for(const ref of node.adminPath?.length?node.adminPath:node.adminNodes || []) push(ref);
    push(node.adminNodeId || node.administrativeNodeId);
    push(node);
  }
  return path;
}

export function withinOwner(data,row,owner) {
  if (!owner || owner==='@any' || owner==='jp' && !data.materialLibrary?.regions?.jp?.scopeKind) return true;
  if (data.boardFolderRegions?.[owner]) return venueLine(data,row).some(node=>node.id===owner);
  const library=data.materialLibrary || nationalLibrary;
  const ids=regionIdsForPlace(data,row,library);
  if(library.regions?.[owner]?.scopeKind)return ids.includes(owner);
  return !ids.length || !(nationalLibrary.regions[owner] || library.regions?.[owner]) || ids.includes(owner);
}

function matchesPath(path,parts) {
  let i=0;
  for(const node of path) {
    if(i<parts.length && labels(node).some(label=>venueKey(label)===parts[i])) i++;
  }
  return i===parts.length;
}

export function localVenueAnchors(rule,name) {
  if(!name || !rule.names?.includes(name) || rule.anchors?.includes(name))return [];
  return (rule.anchors || []).filter(n=>n && !rule.areaNames?.includes(n));
}

export function lookupVenue(data,rule={},name='',owner) {
  const place=Boolean(name);
  const id=place?linkedVenueId(rule,name):rule.areaId;
  if(id==='') return {status:'text',candidates:[]};
  if(id) {
    const row=venueRow(data,id);
    return {id,status:row?'linked':'missing',row,candidates:row?[row]:[]};
  }
  const anchors=localVenueAnchors(rule,name);
  if(anchors.length===1) {
    const main=lookupVenue(data,rule,anchors[0],owner);
    if(main.id)return main;
  }
  const parts=(rule.area || []).map(venueKey);
  const key=place?venueKey(name):parts.at(-1);
  if (!key) return {status:'pending',candidates:[]};
  const {lookup,regions}=directory(data);
  const primary=[],aliases=[];
  for(const row of lookup.get(key) || []) {
    if (place===regions.has(row.id) || !withinOwner(data,row,owner)) continue;
    const path=venueLine(data,row);
    if (place && rule.areaId ? !path.some(node=>node.id===rule.areaId) : !matchesPath(path,parts)) continue;
    (venueKey(surfaceNameOf(row))===key?primary:aliases).push(row);
  }
  const candidates=primary.concat(aliases);
  if(candidates.length!==1)return {status:candidates.length?'ambiguous':'pending',candidates};
  const [row]=candidates;
  // 同组有多个主名且已有落点时，未指明归属的简称不能再自动增挂另一家。
  if(anchors.length>1) {
    const targets=anchors.map(n=>lookupVenue(data,rule,n,owner).id).filter(Boolean);
    if(targets.length && !targets.includes(row.id))return {status:'pending',candidates};
  }
  return {status:'linked',row,id:row.id,candidates};
}

function addLinks(data,rule,names,owner) {
  const links=rule.links || [];
  const fresh=[];
  for(const name of new Set(names)) {
    if (!name || rule.areaNames?.includes(name) || linkedVenueId({...rule,links:[...links,...fresh]},name)!==undefined) continue;
    const match=lookupVenue(data,rule,name,owner);
    if (match.id) fresh.push({name,id:match.id});
  }
  return fresh.length?[...links,...fresh]:rule.links;
}

export function linkPreview(preview,data,owner) {
  if (!preview) return preview;
  const result={...preview};
  for (const [groups,names,free] of [['venueScopes','placeNames','placeLinks'],['defaultVenueScopes','defaultPlaceNames','defaultPlaceLinks']]) {
    const claimed=new Set();
    const scopes=preview[groups]?.map(rule=>{
      const words=[...(rule.anchors || []),...(rule.names || [])];
      for (const word of words) claimed.add(word);
      const areaId=rule.areaId ?? lookupVenue(data,rule,'',owner).id;
      const links=addLinks(data,{...rule,areaId},words,owner);
      if (areaId===rule.areaId && links===rule.links) return rule;
      return {...rule,...(areaId && {areaId}),...(links && {links})};
    });
    if(scopes?.some((r,i)=>r!==preview[groups][i])) result[groups]=scopes;
    const links=addLinks(data,{links:preview[free]},(preview[names] || []).filter(name=>!claimed.has(name)),owner);
    if(links!==preview[free]) result[free]=links;
  }
  return Object.keys(result).some(k=>result[k]!==preview[k])?result:preview;
}

// A single associated site owns its spelling variants. An explicit text-only word remains independent.
export function linkedVenueId(group,name) {
  const stored=group.links?.find(link=>link.name===name);
  if (stored || !group.names?.includes(name)) return stored?.id;
  const anchors=(group.anchors || []).filter(value=>!group.areaNames?.includes(value));
  if (anchors.length===1) return group.links?.find(link=>link.name===anchors[0])?.id;
}

export function venueBranch(data,row) {
  const line=venueLine(data,row).filter(n=>n.isAdministrative && (n.kind!=='country' || data.boardFolderRegions?.[n.id]));
  return {area:line.map(surfaceNameOf).filter(Boolean),areaId:line.at(-1)?.id};
}

// Resolve labels at read time. A lost venue must never become an area-wide event.
export function currentVenueScopes(fragment,data,acceptSite) {
  const preview=fragment?.eventPreview || {};
  const scopes=preview.venueScopes || [];
  if(!data || !acceptSite && !preview.placeLinks?.length && !scopes.some(s=>s.areaId || s.links?.length))return scopes;
  const result=[],used=new Set();
  function append(rule) {
    const district=rule.areaId && venueRow(data,rule.areaId);
    const words=[...(rule.anchors || []),...(rule.names || [])];
    for (const word of words) used.add(word);
    if(rule.areaId && !district)return;
    const target=district?{...rule,...venueBranch(data,district)}:rule;
    if(!words.length){if(!acceptSite)result.push(target);return;}
    const names=[],anchors=[];
    for(const word of words){
      const id=linkedVenueId(rule,word) ?? (acceptSite?lookupVenue(data,rule,word,fragment.regionId).id:null);
      if (!id) {
        if(acceptSite)continue;
        if (!rule.areaNames?.includes(word)) (rule.anchors?.includes(word)?anchors:names).push(word);
        continue;
      }
      const row=venueRow(data,id);
      if(!row || !withinOwner(data,row,fragment.regionId) || acceptSite && !acceptSite(row))continue;
      const path=venueLine(data,row);
      if (district?!path.some(n=>n.id===district.id):!matchesPath(path,(rule.area || []).map(venueKey)))continue;
      const label=surfaceNameOf(row);
      if(!label)continue;
      if(!target.area?.length) {
        if(!result.some(scope=>scope.siteId===id))result.push({...venueBranch(data,row),siteId:id,anchors:[label]});
      } else if(!anchors.includes(label)) anchors.push(label);
    }
    if(anchors.length || names.length)result.push({...target,anchors,names});
  }
  for (const rule of scopes) append(rule);
  for (const word of preview.placeNames || []) if(!used.has(word))append({anchors:[word],links:preview.placeLinks});
  return result;
}
