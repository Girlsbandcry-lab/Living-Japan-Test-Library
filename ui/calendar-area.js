import {currentVenueScopes,venueRow} from '../src/venue-links.js';
import {regionMember,regionIdsForPlace} from '../src/region-groups.js';
import {calendarFocusPlace,placeAdministrativeIdentity} from '../src/place-admin-context.js';
import {eventRegionTree,ancestors} from '../src/event-regions.js';
import {foldSmartKey} from '../src/smart-name-folding.js';
import {hasWorldCalendar,resolveWorldCalendar} from '../src/world-calendar.js';

const nameOf=node=>typeof node==='string'?node:node?.name || node?.label || '';
const key=node=>foldSmartKey(nameOf(node));
const shortPrefecture=name=>name.replace(/[都府县]$/u,'');

function address(data,place,nodes) {
  place=calendarFocusPlace(place,data.canonicalPlaceContexts?.adminNodes);
  const identity=placeAdministrativeIdentity(place,data,nodes);
  if(identity)return identity.path;
  const source={...data.canonicalPlaceContexts?.rows?.[place.id],...place};
  const refs=source.adminPath?.length?source.adminPath:source.adminNodes || [];
  const explicit=refs.map(ref=>nodes.get(ref?.id || ref) || ref);
  const path=ancestors(nodes,source.adminNodeId || explicit.at(-1)?.id || source.climateRegionId || source.id);
  if(path.length && path.length>=explicit.length)return path;
  if(explicit.length && explicit.some(node=>typeof node!=='string' || /[都道府县県市区町村]$/u.test(node)))return explicit;
  return source.isAdministrative?String(source.name || '').split(/\s+/u):explicit;
}

function venues({area=[],anchors=[],areaNames=[],names=[]},custom,administrative) {
  const geographic=new Set([...area,...areaNames].map(key));
  const prefixes=[];
  area.forEach((node,index)=>{
    for(let end=area.length;end>index;end--) {
      const prefix=area.slice(index,end).map(key).join('');
      geographic.add(prefix);
      prefixes.push(prefix);
    }
    if(!custom){
      const short=key(node).replace(/[市区县都府町村]$/u,'');
      geographic.add(short);
      if(short.length>=2 && short!==key(node))prefixes.push(short);
    }
  });
  prefixes.sort((a,b)=>b.length-a.length);
  const labels=new Map();
  for(const candidates of [anchors,names]) {
    for(const name of candidates) {
      const label=key(name);
      if(!label || geographic.has(label) || administrative.has(label))continue;
      const prefix=prefixes.find(part=>label.startsWith(part));
      const id=prefix?label.slice(prefix.length):label;
      if(!labels.has(id))labels.set(id,name);
      if(candidates===names)break;
    }
    if(labels.size)break;
  }
  return [...labels.values()];
}

export function deeperCalendarArea(primary,other) {
  if(!primary)return other;
  return other?.path.length>primary.path.length && primary.path.every((part,i)=>part===other.path[i]) ? other : primary;
}

// LJ-R71-CALENDAR-MEMBERS: use the actual administrative branch for notices only.
function memberLocations(data,nodes) {
  const cache=new Map();
  return id=>{
    if(cache.has(id))return cache.get(id);
    const row=nodes.has(id)?null:data.canonicalPlaceContexts?.rows?.[id] || venueRow(data,id);
    const site=row?{...row,...data.placeEdits?.overrides?.[id]}:null;
    const seen=new Set();
    let current=id;
    while(current && !nodes.has(current) && !seen.has(current)) {
      seen.add(current);
      current=regionMember(data,current).parentId;
    }
    const line=ancestors(nodes,current || site?.adminNodeId);
    const target={line,site};
    cache.set(id,target);
    return target;
  };
}

function visibleMember({line,site},acceptSite,visible,scopes) {
  if(!line.length)return false;
  if(!site)return !acceptSite || scopes.length>0;
  // Explicit venues were already checked against their type, not their enclosing living area.
  return (!visible || visible(site)) && (scopes.length>0 || !acceptSite || acceptSite(site));
}

function memberScope(member,names) {
  return {areaId:member.line.at(-1)?.id,anchors:names,member};
}

function localCalendar(data,place){
  if(!hasWorldCalendar(data))return null;
  const current=resolveWorldCalendar(data,place);
  const results=new Map();
  return row=>{
    const id=typeof row==='string'?row:row?.id;
    if(!id)return true;
    if(!results.has(id)){
      const local=resolveWorldCalendar(data,row);
      results.set(id,local.realmId===current.realmId || !local.calendarSpec && !current.calendarSpec &&
        local.calendarBase==='gregorian' && current.calendarBase==='gregorian');
    }
    return results.get(id);
  };
}

function calendarScope(data,scope,area,same){
  if(!same)return scope;
  // An individual venue can keep a different calendar from its parent district.
  const at=scope.siteId || scope.member?.site || scope.areaId || area;
  if(!scope.links?.length)return same(at)?scope:null;
  const linked=new Map();
  for(const {id,name} of scope.links){
    linked.set(name,id);
    linked.set(nameOf(venueRow(data,id)),id);
  }
  const visible=name=>same(linked.get(name) || at);
  const anchors=scope.anchors?.filter(visible),names=scope.names?.filter(visible);
  return anchors?.length || names?.length?{...scope,anchors,names}:null;
}

// LJ-R63-CALENDAR-PEERS: compare each ancestor with its own siblings, never their descendants.
function folderArea(data,path,nodes,foreign,place) {
  const {folders,byName,resolve}=eventRegionTree(data,nodes);
  const end=path.at(-1)?.id;
  const current=folders.has(end)?ancestors(folders,end):resolve(path);
  if(!current.length)return null;
  const region=nameOf(current.at(-2) || current[0]);
  const local=current.length>1?nameOf(current.at(-1)):'';
  const here=new Set(current.map(row=>row.id));
  const matches=new Set(regionIdsForPlace(data,place));
  const same=localCalendar(data,place);
  const locate=memberLocations(data,folders);
  const targets=id=>data.materialLibrary?.regions?.[id]?.memberIds || (folders.has(id)?[id]:[]);
  function corresponds(fragment,rootOnly=false) {
    if(foreign(fragment))return false;
    const id=fragment.regionId;
    const members=targets(id);
    if(members.length && !matches.has(id) && !members.some(key=>rootOnly?locate(key).line[0]?.id===current[0].id:here.has(key)))return false;
    const scopes=currentVenueScopes(fragment,data);
    if(!scopes.length)return !fragment.eventPreview?.venueScopes?.length && !fragment.eventPreview?.placeLinks?.length;
    return scopes.some(scope=>{
      if(!scope.area?.length)return true;
      const line=scope.areaId?ancestors(folders,scope.areaId):resolve(scope.area,id);
      return rootOnly?line[0]?.id===current[0].id:here.has(line.at(-1)?.id);
    });
  }
  function classify(fragment,acceptSite,visible) {
    if(foreign(fragment))return [];
    const scopes=currentVenueScopes(fragment,data,acceptSite);
    if(!scopes.length && (fragment.eventPreview?.venueScopes?.length || fragment.eventPreview?.placeLinks?.length))return [];
    const members=targets(fragment.regionId);
    const active=members.map(locate).filter(target=>visibleMember(target,acceptSite,visible,scopes) &&
      (!same || !target.site || same(target.site)));
    const rows=[];
    const entries=scopes.length?scopes:active.map(row=>memberScope(row,fragment.eventPreview?.placeNames));
    for(const scope of entries) {
      const line=scope.areaId?ancestors(folders,scope.areaId):scope.area?.length?resolve(scope.area,fragment.regionId):ancestors(folders,fragment.regionId);
      const covered=scope.member?[scope.member]:active.filter(member=>line.some(node=>node.id===member.line.at(-1).id));
      if(members.length && !covered.length)continue;
      if(!line.length || line[0].id!==current[0].id || line.length>current.length ||
        !line.slice(0,-1).every((node,i)=>node.id===current[i].id))continue;
      const district=nameOf(line.at(-1));
      const nearby=Boolean(local) && line.at(-1).id===current.at(-1).id;
      const localScope=calendarScope(data,scope,line.at(-1),same);
      if(localScope)addScope(rows,district,nearby,localScope,true,byName,covered);
    }
    return rows;
  }
  return {region,local,classify,corresponds,path:[...here],nearbyLabel:current.length>2?'各级周边':null};
}

function addScope(rows,district,local,scope,custom,administrative,covered) {
  const labels=scope.member?.site?[nameOf(scope.member.site)]:venues(scope,custom,administrative);
  if(!labels.length && !scope.anchors?.length && !scope.names?.length) {
    if(covered?.length && covered.every(target=>target.site))labels.push(...covered.map(target=>nameOf(target.site)));
    else labels.push('');
  }
  for(const venue of labels)rows.push({district,local,venue});
}

export const isFolderCalendar=data=>Boolean(data.isolatedBoardRuntime || data.materialLibrary?.isolatedBoard ||
  (data.boardId || data.mapId || 'japan')!=='japan');

export function createCalendarArea(data,place) {
  if(!place)return null;
  const board=data.boardId || data.mapId || 'japan';
  const custom=isFolderCalendar(data);
  const foreign=row=>row.boardId && row.boardId!==board || row.mapId && row.mapId!==(data.mapId || board) ||
    data.materialLibrary?.regions?.[row.regionId]?.memberIds?.length===0;
  if(foreign(place))return null;
  const nodes=new Map();
  for(const list of [custom && data.boardFolderRegions,data.adminNodes,data.canonicalPlaceContexts?.adminNodes,place.adminNodes]) {
    for(const node of Object.values(list || {}))if(node.id)nodes.set(node.id,node);
  }
  const path=address(data,place,nodes).filter(nameOf);
  if(!path.length)return null;
  if(custom)return folderArea(data,path,nodes,foreign,place);
  const same=localCalendar(data,place);
  const locate=memberLocations(data,nodes);
  let at=path.findIndex(node=>node.kind==='prefecture');
  if(at<0) {
    const code=place.prefectureCode || place.regionCode || path.at(-1).regionCode;
    const prefecture=[...nodes.values()].find(node=>node.kind==='prefecture' && (
      code && node.regionCode===code || path.some(part=>key(part)===key(node) || key(part)===shortPrefecture(key(node)))
    ));
    at=path.findIndex(part=>prefecture?key(part)===key(prefecture) || key(part)===shortPrefecture(key(prefecture)):/[都府县]$|^北海道$/u.test(key(part)));
    if(prefecture) {
      if(at<0){path.unshift(prefecture);at=0;}
      else path[at]=prefecture;
    }
  }
  if(at<0)return null;
  const region=nameOf(path[at]), regionKey=key(region);
  const administrative=new Set(Array.from(nodes.values(),key));
  const below=path.slice(at+1).filter(node=>/[市区町村]$/u.test(key(node)));
  const local=nameOf(below.at(-1));
  const parentKeys=path.slice(0,at).map(key);
  const matchRegion=node=>key(node)===regionKey || key(node)===shortPrefecture(regionKey);
  function classify(fragment,acceptSite,visible) {
    if(foreign(fragment))return [];
    const scopes=currentVenueScopes(fragment,data,acceptSite);
    const members=data.materialLibrary?.regions?.[fragment.regionId]?.memberIds;
    const paths=members?.map(locate).filter(target=>target.line.some(matchRegion) && visibleMember(target,acceptSite,visible,scopes) &&
      (!same || same(target.site || target.line.at(-1))));
    const rows=[];
    if(members && !scopes.length && !fragment.eventPreview?.venueScopes?.length && !fragment.eventPreview?.placeLinks?.length){
      for(const target of paths){
        const parts=target.line.slice(target.line.findIndex(matchRegion)+1);
        if(!parts.length && !target.site)continue;
        addScope(rows,nameOf(parts.at(-1)) || region,!!local && below.every((node,i)=>key(node)===key(parts[i])),memberScope(target),false,administrative);
      }
      return rows;
    }
    for(const scope of scopes) {
      const area=scope.area || [];
      const index=area.findIndex(matchRegion);
      if(index<0 || index && parentKeys.length && !parentKeys.slice(-index).every((name,i)=>name===key(area[i])))continue;
      const parts=area.slice(index+1);
      const covered=paths?.filter(({line})=>line.slice(line.findIndex(matchRegion)+1).every((node,i)=>key(node)===key(parts[i])));
      if(members && !covered.length)continue;
      const district=nameOf(parts.at(-1)) || region;
      const nearby=Boolean(local) && below.every((node,i)=>key(node)===key(parts[i]));
      const localScope=calendarScope(data,scope,area.at(-1),same);
      if(localScope)addScope(rows,district,nearby,localScope,false,administrative,covered);
    }
    return rows;
  }
  return {region,local,classify,path:[regionKey,...below.map(key)]};
}
