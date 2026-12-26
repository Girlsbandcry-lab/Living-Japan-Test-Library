import {MATERIAL_REGIONS,climateMunicipality,prefectureCode,prefectureName} from './material-climate-region.js';
import {environmentSubjectKey,isEnvironmentDirectory} from './material-subject-targets.js';
import {folderScope} from './environment-directory.js';
import {boardContainerLevel} from './board-region-containers.js';
import {nextScopeNumber,personalScopeNumber,recordScopeNumber,scopeNumbers,rememberScopeNumbers,scopeNumberQuery} from './scope-numbers.js';
import {isLivingArea} from './living-area-map.js';

// LJ-R70-REGIONS: geography owns the tree. A group is a flat selection of its nodes.
const official=new Map(MATERIAL_REGIONS.map(r=>[r.id,r]));
// LJ-PILOT-SCOPE-ORDER · 成员决定是否命中，同一成员上的层级由预设身份决定，改勾选不提升优先级。
export function regionScopeOrder(library,row) {
  if(row.scopeKind==='direct')return 4;
  const preset=!library.isolatedBoard && official.get(row.id);
  if(preset)return preset.id==='jp'?0:preset.parentId==='jp'?1:2;
  return row.scopeKind==='group'?3:0;
}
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
  if(group.municipalities)return Object.keys(group.municipalities);
  const {codes}=geography(data);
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

// 按需载入的楼街和生活带只属于此轮，不能留在下次生成或地区编辑中。
export function requestRegionData(data,rows){
  if(!rows.length)return data;
  const request=Object.create(data);
  indexes.set(request,geography(data));
  for(const row of rows)rememberRegionMember(request,row);
  return request;
}

function memberSource(data,id,geo=geography(data)) {
  return geo.ctx?.rows?.[id] || remembered.get(data)?.get(id) || geo.nodes.get(id) || data.placeEdits?.created?.[id];
}
export function regionMemberPlace(data,id){
  return memberSource(data,canonicalMember(data,id));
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
  return geo.nodes.has(id) || !!climateMunicipality({id},data.materialLibrary);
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

// LJ-PILOT-PRESET-MEMBERS · 改名和调整勾选顺序不改变内置组合的层级。
export function projectRegionPreset(data,def,saved) {
  if(saved?.scopeKind!=='group')return {...saved,...def};
  const members=new Set(saved.memberIds.map(id=>canonicalMember(data,id)));
  const initial=officialMembers(data,def);
  if(members.size===initial.length && initial.every(id=>members.has(id))){
    const {scopeKind,memberIds,memberLabels,...settings}=saved;
    return {...settings,...def,name:saved.name};
  }
  return {...def,...saved,parentId:null};
}

function asGroup(data,row) {
  const def=!data.materialLibrary?.isolatedBoard && official.get(row.id);
  const custom=row.scopeKind==='group';
  return {...row,scopeKind:'group',builtin:!!def,modified:!!def && (custom || row.name!==def.name),
    memberIds:unique((custom ? row.memberIds : officialMembers(data,def)).map(id=>canonicalMember(data,id)))};
}
function numberedGroups(data) {
  const library=data.materialLibrary || {};
  const rows=Object.values(library.regions || {}).filter(r=>!scopeNumberQuery(r.id).startsWith('CL_P') &&
    (r.scopeKind==='group' || !library.isolatedBoard && official.has(r.id)));
  const numbers=scopeNumbers('RG_G',rows.map(r=>r.id),!library.isolatedBoard,library.numberBook);
  return {rows,numbers};
}
export function regionGroups(data) {
  const {rows,numbers}=numberedGroups(data);
  return rows.map(r=>({...asGroup(data,r),shortNumber:numbers.get(r.id)}));
}

export function regionReference(data,id) {
  if(!id || id.length<10)return id;
  const number=scopeNumberQuery(id);
  if(!number)return id;
  if(!number.startsWith('RG_G'))return null;
  const local=data.materialLibrary?.regions?.[number];
  if(personalScopeNumber(number) && (local?.scopeKind==='group' || local?.scopeKind==='direct'))return number;
  for(const [key,code] of numberedGroups(data).numbers)if(code===number)return key;
  return null;
}
export function regionSelection(data,regionId) {
  const key=regionReference(data,regionId);
  if(key===null && regionId)return {mode:'missing',regionId,memberIds:[]};
  regionId=key;
  if(!regionId || regionId==='@any')return {mode:'any',regionId:'@any',memberIds:[]};
  const row=data.materialLibrary?.regions?.[regionId];
  if(row?.scopeKind==='group' || !data.materialLibrary?.isolatedBoard && official.has(regionId)){
    return {mode:'group',regionId,memberIds:asGroup(data,row || official.get(regionId)).memberIds};
  }
  return {mode:'direct',regionId,memberIds:row?.memberIds || [regionId]};
}

// LJ-PILOT-ONE-CLOCK · 共用同一预设可以重合。一个成员在同一层不能同时听从两套时历。
export function scopeClockKey(rule) {
  if(!rule)return '';
  const {realmId,worldCalendar,daylightProfile,daylightRules,timeStasis}=rule;
  if(!realmId && !worldCalendar && !daylightProfile && !daylightRules?.length && timeStasis==null)return '';
  return JSON.stringify([realmId || worldCalendar?.realmId || worldCalendar,daylightProfile,
    daylightRules?.length?daylightRules:null,timeStasis]);
}

function clockOwners(data) {
  const byMember=new Map(),library=data.materialLibrary;
  for(const row of Object.values(library?.regions || {})){
    const clock=scopeClockKey(row.realmOverride);
    if(!clock)continue;
    const scope=regionSelection(data,row.id);
    if(scope.mode!=='group' && row.scopeKind!=='direct')continue;
    const level=regionScopeOrder(library,row);
    for(const id of scope.memberIds){
      const member=canonicalMember(data,id),key=level+'|'+member;
      if(!byMember.has(key))byMember.set(key,new Map());
      byMember.get(key).set(row.id,{clock,row,member});
    }
  }
  return byMember;
}

export function calendarScopeConflict(before,after,changedIds) {
  const changed=new Set(changedIds);
  if(!changed.size)return '';
  let previous;
  for(const [key,members] of clockOwners(after)){
    if(members.size<2)continue;
    for(const [id,choice] of members){
      if(!changed.has(id))continue;
      for(const [other,owner] of members){
        if(id===other || choice.clock===owner.clock)continue;
        previous ||= clockOwners(before);
        const old=previous.get(key);
        if(old?.get(id)?.clock===choice.clock && old.get(other)?.clock===owner.clock)continue;
        const member=regionMember(after,choice.member);
        const where=(member.path || member.name).split(' › ').slice(-2).join(' › ');
        const code=member.parentId?' #'+member.id:'';
        return '「'+where+'」'+code+' 已由「'+owner.row.name+'」管理时历。请统一历法、昼夜和走时，或改选其他地点。';
      }
    }
  }
  return '';
}

export function memberClockConflict(data,group,memberIds,scopeKind='group') {
  if(!group?.realmOverride)return '';
  const library=data.materialLibrary;
  const regions={...library.regions,[group.id]:{...group,scopeKind,memberIds}};
  return calendarScopeConflict(data,{...data,materialLibrary:{...library,regions}},[group.id]);
}

function membersRecord(data,ids,allowEmpty=false) {
  const members=unique(ids.map(id=>canonicalMember(data,id))).map(id=>regionMember(data,id));
  if(!members.length && !allowEmpty)throw Error('请至少选择一个地区');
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

function retireArea(raw,id){
  delete raw.regions[id];
  if(raw.numberBook)delete raw.numberBook['origin/'+id];
}
export function removeUnusedDirectAreas(raw) {
  const active=new Set([...Object.values(raw.fragments || {}).filter(row=>!row.inheritRegion).map(row=>row.regionId),
    ...Object.values(raw.categories || {}).map(row=>row.authorRegionId)]);
  for(const [id,row] of Object.entries(raw.regions || {})){
    if(row.scopeKind==='direct' && !row.realmOverride && !active.has(id))retireArea(raw,id);
  }
}

export function changeRegionGroup(data,raw,{action='save',id,name,memberIds}) {
  const groups=regionGroups(data), current=groups.find(g=>g.id===id);
  if(id && !current)throw Error('找不到这个地区组合');
  if(action==='restore' && current?.builtin){
    const conflict=memberClockConflict(data,current,officialMembers(data,official.get(id)));
    if(conflict)throw Error(conflict);
    const realmOverride=raw.regions[id]?.realmOverride;
    if(realmOverride)raw.regions[id]={id,realmOverride};
    else delete raw.regions[id];
  }else if(action==='delete' && current && !current.builtin){
    const usage=regionGroupUsage(data,id);
    if(usage.total || usage.folders || usage.calendarBindings){
      // LJ-AREA-GROUP-TO-DIRECT · 转为指定地区后，按新的生效层检查共用成员。
      const conflict=memberClockConflict(data,current,current.memberIds,'direct');
      if(conflict)throw Error(conflict);
      const name=current.memberIds.length ? directRegion(data,current.memberIds).name : '缺少成员';
      raw.regions[id]={...raw.regions[id],id,name,scopeKind:'direct',parentId:null};
    }else retireArea(raw,id);
  }else if(action==='save'){
    name=String(name || '').trim();
    if(!name || groups.some(g=>g.id!==id && g.name===name))throw Error('请填写不重复的组合名称');
    id ||= nextScopeNumber(raw,'RG_G',[...Object.keys(raw.regions),...groups.map(g=>g.id)]);
    if(!Array.isArray(memberIds) || memberIds.some(key=>typeof key!=='string' || !key ||
      (!current?.memberIds.includes(key) && (!regionMember(data,key).available || groups.some(g=>g.id===key)))))throw Error('请选择地区或地点作为成员');
    const selection=membersRecord(data,memberIds,!!current);
    const conflict=memberClockConflict(data,current,selection.memberIds);
    if(conflict)throw Error(conflict);
    raw.regions[id]={...raw.regions[id],id,name,scopeKind:'group',...selection};
  }else throw Error('无法执行这项地区组合操作');
  rememberScopeNumbers(raw,new Map(groups.map(g=>[g.id,g.shortNumber])));
  if(raw.regions[id])recordScopeNumber(raw,id);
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
    // LJ-PILOT-JAPAN · 编辑逐县勾选。覆盖全境时，按日本这一层挂历法，给更小的范围留出优先级。
    let keys=row.memberIds || officialMembers(data,def);
    if(def?.id==='jp'){
      const root=[...geo.nodes.values()].find(n=>n.kind==='country');
      const all=officialMembers(data,def);
      const selected=new Set(keys.map(key=>canonicalMember(data,key)));
      if(root && all.every(key=>selected.has(key))){
        for(let i=1;i<=47;i++)add('jp:pref:'+String(i).padStart(2,'0'),row.id);
        const prefectures=new Set(all);
        keys=[root.id,...keys.filter(key=>!prefectures.has(canonicalMember(data,key)))];
      }
    }
    order.set(row.id,regionScopeOrder(library,row));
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
  return matchingRegions(data,entity,library,matchedMembers,false);
}

export function calendarRegionIdsForPlace(data,entity,matchedMembers) {
  return matchingRegions(data,entity,data.materialLibrary,matchedMembers,true);
}

function placeRegionChain(data,entity,library,geo) {
  const chain=new Set();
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
    const city=climateMunicipality(entity,library);
    if(city)visit(city.id);
  }
  const code=prefectureCode(moved ? administrative || data.placeEdits?.overrides?.[focus] : entity,library,data);
  if(code){
    visit(geo.codes.get(code));
    chain.add('jp:pref:'+code);
  }
  return {chain,focus,code};
}

export function environmentPath(data,entity) {
  const {chain,focus}=placeRegionChain(data,entity,data.materialLibrary,geography(data));
  const path=new Set();
  for(const key of chain){
    const id=canonicalMember(data,key);
    if(id===focus || regionMemberIncludesChildren(data,id))path.add(id);
  }
  return [...path].reverse();
}

// LJ-PILOT-SUBCALENDAR · 只查另挂历法的地点。草稿与已存范围共用正文判断的地区路径。
export function coveredDescendants(data,members) {
  const geo=geography(data),roots=new Set(members.map(id=>canonicalMember(data,id)).filter(id=>regionMemberIncludesChildren(data,id)));
  if(!roots.size)return null;
  return place=>{
    const {chain}=placeRegionChain(data,place,data.materialLibrary,geo);
    for(const id of chain)if(roots.has(id))return true;
    return false;
  };
}

function matchingRegions(data,entity,library,matchedMembers,calendar) {
  if(!entity || !library)return [];
  const {geo,byMember,order}=scopeIndex(data,library);
  const regions=library.regions || {}, scopes=new Set();
  const {chain,focus,code}=placeRegionChain(data,entity,library,geo);
  for(const key of chain){
    const matches=byMember.get(key);
    if(!matches || !calendar && key!==focus && !regionMemberIncludesChildren(data,key))continue;
    for(const id of matches){
      scopes.add(id);
      if(matchedMembers && !Object.hasOwn(matchedMembers,id))matchedMembers[id]=key;
    }
  }
  const cityRank=id=>Number(!!regions[id]?.municipalities && !regions[id].scopeKind);
  const result=[...scopes].sort((a,b)=>order.get(a)-order.get(b) || cityRank(a)-cityRank(b));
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
  const independent=id=>custom(id) || !library.isolatedBoard && !!(library.regions?.[id]?.prefectureCodes || library.regions?.[id]?.municipalities);
  if(independent(regionId))return [regionId];
  return ids.some(independent)?ids.filter(id=>!independent(id)):ids;
}

export function groupsForPlace(data,entity) {
  const ids=new Set(regionIdsForPlace(data,entity));
  return regionGroups(data).filter(g=>ids.has(g.id));
}
