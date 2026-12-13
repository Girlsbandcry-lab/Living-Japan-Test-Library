import {MATERIAL_REGIONS,prefectureCode,prefectureName} from './material-climate-region.js';
import {environmentSubjectKey,isEnvironmentDirectory} from './material-subject-targets.js';
import {folderScope} from './environment-directory.js';
import {boardContainerLevel} from './board-region-containers.js';
import {isLivingArea} from './living-area-map.js';

// LJ-R70-REGIONS: geography owns the tree. A group is a flat selection of its nodes.
const official=new Map(MATERIAL_REGIONS.map(r=>[r.id,r]));
const remembered=new WeakMap(), indexes=new WeakMap();
const keyOf=row=>typeof row==='string'?row:row?.id;
const unique=ids=>[...new Set(ids.filter(Boolean))];

function geography(data) {
  const ctx=data.canonicalPlaceContexts, source=ctx?.adminNodes || data.adminNodes, folders=data.boardFolderRegions;
  const old=indexes.get(data);
  if(old && old.source===source && old.folders===folders && old.ctx===ctx)return old;
  const nodes=new Map(), codes=new Map();
  for(const table of [data.adminNodes,source,folders]){
    for(const row of Object.values(table || {})){
      if(!row?.id)continue;
      nodes.set(row.id,row);
      if(row.kind==='prefecture')codes.set(String(row.regionCode || row.officialCode).padStart(2,'0'),row.id);
    }
  }
  const result={nodes,codes,source,folders,ctx};
  indexes.set(data,result);
  return result;
}

function officialMembers(data,group) {
  const {nodes,codes}=geography(data);
  if(group.id==='jp') {
    const root=[...nodes.values()].find(n=>n.kind==='country');
    if(root)return [root.id];
  }
  const all=Array.from({length:47},(_,i)=>String(i+1).padStart(2,'0'));
  return (group.id==='jp'?all:group.prefectureCodes || []).map(code=>codes.get(code) || 'jp:pref:'+code);
}

function canonicalMember(data,id) {
  return id?.startsWith('jp:pref:') ? geography(data).codes.get(id.slice(8)) || id : id;
}

export function rememberRegionMember(data,row) {
  if(!row?.id)return;
  if(!remembered.has(data))remembered.set(data,new Map());
  remembered.get(data).set(row.id,row);
}

function memberSource(data,id,geo=geography(data)) {
  return geo.ctx?.rows?.[id] || remembered.get(data)?.get(id) || geo.nodes.get(id) || data.placeEdits?.created?.[id];
}
function memberParent(data,id,row) {
  const edit=data.placeEdits?.overrides?.[id];
  if(edit && Object.hasOwn(edit,'parentId'))return edit.parentId || edit.adminNodeId;
  return row?.parentId || row?.related?.find(e=>e.kind==='within')?.id || row?.parents?.[0]?.id || row?.adminNodeId;
}

// LJ-R71-MEMBER-SCOPE: only territories and living areas extend to descendants, even when a shop has tenants.
export function regionMemberIncludesChildren(data,member) {
  const id=keyOf(member), geo=geography(data);
  if(id?.startsWith('jp:pref:'))return true;
  const row=memberSource(data,id,geo) || member;
  if(row?.isAdministrative || row?.type==='行政区' || boardContainerLevel(row?.typeId) ||
     isLivingArea(row) || row?.kind==='life_area')return true;
  if(data.boardFolderRegions?.[id] && geo.ctx?.rows?.[id])return false;
  return geo.nodes.has(id);
}

export function regionMember(data,id) {
  id=canonicalMember(data,id);
  const geo=geography(data);
  const lookup=key=>memberSource(data,key,geo);
  const row=lookup(id);
  const nameOf=(key,n)=>data.placeEdits?.overrides?.[key]?.name || n?.name || n?.label;
  if(row){
    const names=[],seen=new Set([id]);
    const parentId=memberParent(data,id,row);
    let parent=parentId;
    while(parent && !seen.has(parent)){
      seen.add(parent);
      const p=lookup(parent);
      if(!p)break;
      if(nameOf(parent,p))names.unshift(nameOf(parent,p));
      parent=memberParent(data,parent,p);
    }
    const name=nameOf(id,row) || id;
    const path=names.length ? [...names,name].join(' › ') : typeof row.path==='string' && row.path || name;
    return {id,name,path,available:true,parentId:parentId || null};
  }
  const code=id?.startsWith('jp:pref:') && id.slice(8);
  const saved=Object.values(data.materialLibrary?.regions || {}).find(r=>r.memberLabels?.[id])?.memberLabels[id];
  const path=saved || (code && prefectureName(code)) || id;
  return {id,name:path.split(' › ').at(-1),path,available:false};
}
export function regionMembers(data) {
  return [...geography(data).nodes.keys()].map(id=>regionMember(data,id));
}

function asGroup(data,row) {
  const def=official.get(row.id);
  const custom=row.scopeKind==='group';
  return {...row,scopeKind:'group',builtin:!!def,modified:!!def && custom,
    memberIds:unique((custom ? row.memberIds : officialMembers(data,def)).map(id=>canonicalMember(data,id)))};
}
export function regionGroups(data) {
  return Object.values(data.materialLibrary?.regions || {}).filter(r=>r.scopeKind==='group' ||
    (!data.materialLibrary.isolatedBoard && official.has(r.id))).map(r=>asGroup(data,r));
}

export function regionSelection(data,regionId) {
  if(!regionId || regionId==='@any')return {mode:'any',regionId:'@any',memberIds:[]};
  const row=data.materialLibrary?.regions?.[regionId];
  if(row?.scopeKind==='group' || !data.materialLibrary?.isolatedBoard && official.has(regionId)){
    return {mode:'group',regionId,memberIds:asGroup(data,row || official.get(regionId)).memberIds};
  }
  return {mode:'direct',regionId,memberIds:row?.memberIds || [regionId]};
}

function membersRecord(data,ids) {
  const members=unique(ids.map(id=>canonicalMember(data,id))).map(id=>regionMember(data,id));
  if(!members.length)throw Error('请至少选择一个地区');
  return {memberIds:members.map(m=>m.id),memberLabels:Object.fromEntries(members.map(m=>[m.id,m.path]))};
}
function selectedName(members) {
  return members.map(m=>members.some(n=>n!==m && n.name===m.name)?m.path:m.name).join('、') || '缺少成员';
}

// LJ-R72-PLACE-MEMBER: a missing final member leaves an explicit empty scope, never an unrestricted one.
export function removeRegionMember(data,raw,targetId) {
  for (const row of Object.values(raw?.regions || {})) {
    if (!row.memberIds?.includes(targetId)) continue;
    row.memberIds=row.memberIds.filter(id=>id!==targetId);
    delete row.memberLabels?.[targetId];
    if (row.scopeKind==='direct') row.name=selectedName(row.memberIds.map(key=>regionMember(data,key)));
    memberships.delete(raw);
  }
}

export function directRegion(data,ids) {
  const selection=membersRecord(data,ids);
  const keys=selection.memberIds;
  if(keys.length===1 && data.boardFolderRegions?.[keys[0]] && regionMemberIncludesChildren(data,keys[0]))return data.boardFolderRegions[keys[0]];
  const members=keys.map(id=>regionMember(data,id));
  const name=selectedName(members);
  const match=Object.values(data.materialLibrary?.regions || {}).find(row=>row.scopeKind==='direct' &&
    row.id.startsWith('local-area:') && row.memberIds.length===keys.length && keys.every(key=>row.memberIds.includes(key)));
  const id=match?.id || 'local-area:'+crypto.randomUUID();
  return {id,name,parentId:null,scopeKind:'direct',...selection};
}

export function directPlaceAreas(data,id) {
  const rows=Object.values(data.materialLibrary?.regions || {}).filter(r=>r.scopeKind==='direct' && r.memberIds.includes(id));
  if (data.boardFolderRegions?.[id] && !data.materialLibrary.regions[id]?.scopeKind) rows.push(data.boardFolderRegions[id]);
  return rows;
}

export function regionGroupUsage(data,id) {
  const lib=data.materialLibrary, ids=id instanceof Set?id:new Set([id]);
  const sets={TN:new Set(),EV:new Set(),IN:new Set(),EX:new Set()};
  for(const f of Object.values(lib?.fragments || {})){
    if(!ids.has(f.regionId))continue;
    const cat=lib.categories[f.categoryId];
    if(sets[cat?.layer])sets[cat.layer].add(['TN','EV'].includes(cat.layer)?environmentSubjectKey(cat,f):cat.id);
  }
  const counts=Object.fromEntries(Object.entries(sets).map(([layer,set])=>[layer,set.size]));
  // LJ-R74-SCOPE-USAGE: list effective scopes, but keep only explicit references in storage.
  const foldersByLayer={TN:0,EV:0};
  for(const row of Object.values(lib.categories || {})){
    if(isEnvironmentDirectory(lib,row.id) && ids.has(folderScope(lib,row.id).regionId))foldersByLayer[row.layer]++;
  }
  const assigned=[...ids].map(key=>lib.regions?.[key]?.realmOverride).filter(Boolean);
  const keys=new Set(assigned.filter(r=>typeof r.worldCalendar==='object').map(r=>r.realmId || r.worldCalendar.realmId).filter(Boolean));
  const bound=keys.size && [lib.boardRealmOverride,...Object.values(lib.regions).map(r=>r.realmOverride)]
    .filter(r=>r && !r.worldCalendar && keys.has(r.realmId)).length;
  return {...counts,total:Object.values(counts).reduce((a,b)=>a+b,0),
    ...(assigned.length && {calendarRules:assigned.length,calendarBindings:bound}),
    folders:foldersByLayer.TN+foldersByLayer.EV,foldersByLayer};
}

export function removeUnusedDirectAreas(raw) {
  const active=new Set([...Object.values(raw.fragments || {}).filter(row=>!row.inheritRegion).map(row=>row.regionId),
    ...Object.values(raw.categories || {}).map(row=>row.authorRegionId)]);
  for(const [id,row] of Object.entries(raw.regions || {})){
    if(row.scopeKind==='direct' && !row.realmOverride && !active.has(id))delete raw.regions[id];
  }
}

export function changeRegionGroup(data,raw,{action='save',id,name,memberIds}) {
  const groups=regionGroups(data), current=groups.find(g=>g.id===id);
  if(id && !current)throw Error('找不到这个地区组合');
  if(action==='restore' && current?.builtin){
    const realmOverride=raw.regions[id]?.realmOverride;
    if(realmOverride)raw.regions[id]={id,realmOverride};
    else delete raw.regions[id];
  }else if(action==='delete' && current && !current.builtin){
    const usage=regionGroupUsage(data,id);
    if(usage.total || usage.folders || usage.calendarBindings){
      const name=current.memberIds.length ? directRegion(data,current.memberIds).name : '缺少成员';
      raw.regions[id]={...raw.regions[id],id,name,scopeKind:'direct',parentId:null};
    }else delete raw.regions[id];
  }else if(action==='save'){
    name=String(name || '').trim();
    if(!name || groups.some(g=>g.id!==id && g.name===name))throw Error('请填写不重复的组合名称');
    id ||= 'area-group:'+crypto.randomUUID();
    if(!Array.isArray(memberIds) || memberIds.some(key=>typeof key!=='string' || !key ||
      (!current?.memberIds.includes(key) && (!regionMember(data,key).available || groups.some(g=>g.id===key)))))throw Error('请选择地区或地点作为成员');
    raw.regions[id]={...raw.regions[id],id,name,scopeKind:'group',...membersRecord(data,memberIds)};
  }else throw Error('无法执行这项地区组合操作');
  memberships.delete(raw);
  return {id};
}

// Build the reverse lookup once per loaded library, including unloaded prefectures by code.
const memberships=new WeakMap();
function scopeIndex(data,library) {
  const geo=geography(data), old=memberships.get(library);
  if(old?.geo===geo && old.regions===library.regions)return old;
  const byMember=new Map(), order=new Map();
  const add=(key,id)=>{
    if(!byMember.has(key))byMember.set(key,new Set());
    byMember.get(key).add(id);
  };
  const rows=Object.values(library.regions || {});
  const ids=new Set(rows.map(r=>r.id));
  const all=library.isolatedBoard ? rows : [...MATERIAL_REGIONS.filter(g=>!ids.has(g.id)),...rows];
  for(const row of all){
    const def=!library.isolatedBoard && official.get(row.id);
    if(!row.scopeKind && !def)continue;
    if(row.scopeKind==='calendar')continue;
    const keys=row.memberIds || officialMembers(data,def);
    order.set(row.id,row.scopeKind==='direct'?4:def?.id==='jp'?0:def?.parentId==='jp'?1:2);
    for(const key of keys){
      const id=canonicalMember(data,key);
      add(id,row.id);
      const member=geo.nodes.get(id);
      if(member?.kind==='prefecture')add('jp:pref:'+String(member.regionCode || member.officialCode).padStart(2,'0'),row.id);
    }
    if(def && !row.scopeKind)for(const code of def.prefectureCodes || [])add('jp:pref:'+code,row.id);
  }
  const entry={geo,regions:library.regions,byMember,order};
  memberships.set(library,entry);
  return entry;
}

export function regionIdsForPlace(data,entity,library=data.materialLibrary,matchedMembers) {
  if(!entity || !library)return [];
  const {geo,byMember,order}=scopeIndex(data,library);
  const regions=library.regions || {}, chain=new Set(), scopes=new Set();
  const focus=entity.id || entity.placeId;
  let moved=false, administrative;
  const visit=key=>{
    while(key && !chain.has(key)){
      chain.add(key);
      const node=memberSource(data,key,geo) || (key===focus ? entity : null);
      if(geo.nodes.has(key))administrative ||= geo.nodes.get(key);
      const edit=data.placeEdits?.overrides?.[key];
      if(edit && Object.hasOwn(edit,'parentId'))moved=true;
      key=memberParent(data,key,node);
    }
  };
  visit(focus);
  if(!moved)visit(memberParent(data,focus,entity));
  if(!moved){
    visit(entity.adminNodeId);
    for(const entry of entity.adminPath || entity.adminNodes || [])visit(keyOf(entry));
  }
  const code=prefectureCode(moved ? administrative || data.placeEdits?.overrides?.[focus] : entity,library,data);
  if(code){
    visit(geo.codes.get(code));
    chain.add('jp:pref:'+code);
    if(regions.jp?.scopeKind!=='group')scopes.add('jp');
  }
  for(const key of chain){
    const matches=byMember.get(key);
    if(!matches || key!==focus && !regionMemberIncludesChildren(data,key))continue;
    for(const id of matches){
      scopes.add(id);
      if(matchedMembers && !Object.hasOwn(matchedMembers,id))matchedMembers[id]=key;
    }
  }
  const result=[...scopes].sort((a,b)=>order.get(a)-order.get(b));
  const appendBranch=id=>{
    const branch=[],seen=new Set();
    while(id && !seen.has(id)){
      seen.add(id);
      if(!result.includes(id))branch.unshift(id);
      id=regions[id]?.parentId;
    }
    result.push(...branch);
  };
  const folder=[...chain].find(id=>data.boardFolderRegions?.[id] || library.isolatedBoard && !regions[id]?.scopeKind && regions[id]);
  if(folder)appendBranch(folder);
  else if(!code && !scopes.size && entity.climateRegionId && !regions[entity.climateRegionId]?.scopeKind &&
    (library.isolatedBoard || !data.regionPackageMode))appendBranch(entity.climateRegionId);
  return result;
}
// Only a real parent can supply a more local wake preference. Peer groups are independent.
export function regionalWakePath(library,regionId,ids) {
  const custom=id=>['group','direct'].includes(library.regions?.[id]?.scopeKind);
  const independent=id=>custom(id) || !library.isolatedBoard && !!library.regions?.[id]?.prefectureCodes;
  if(independent(regionId))return [regionId];
  return ids.some(independent)?ids.filter(id=>!independent(id)):ids;
}

export function groupsForPlace(data,entity) {
  const ids=new Set(regionIdsForPlace(data,entity));
  return regionGroups(data).filter(g=>ids.has(g.id));
}
