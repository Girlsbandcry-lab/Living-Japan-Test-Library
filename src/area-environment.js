import {environmentSubjectKey} from './material-subject-targets.js';
import {environmentPath,regionMember,regionSelection} from './region-groups.js';

// HD-GROUP-ENVIRONMENT · 组合只存一份决定，按当前直接成员沿真实地区向下合并。
export function groupTarget(group){
  return {id:'group:'+group.id,name:group.name,groupId:group.id};
}

function members(data,target){
  if(!target.groupId)return [target.id];
  const selection=regionSelection(data,target.groupId);
  return selection.mode==='group'?selection.memberIds:[];
}

const intercepts=area=>!!area && (area.localOnly || Object.values(area.rules).some(r=>r.kind==='replace' || r.kind==='hide'));

export function environmentUsage(data,target){
  const area=data.environmentBook?.areas[target.id],memberIds=members(data,target);
  return {active:!!memberIds.length && intercepts(area),localOnly:!!area?.localOnly,
    count:Object.keys(area?.rules || {}).length,memberIds};
}

function groupAreas(data){
  const groups=[];
  for(const [id,area] of Object.entries(data.environmentBook?.areas || {})){
    if(!id.startsWith('group:'))continue;
    const group=data.materialLibrary.regions[id.slice(6)];
    if(!group)continue;
    const target=groupTarget(group);
    groups.push({target,area,memberIds:members(data,target)});
  }
  return groups;
}

function ownerAt(data,id,groups,except){
  const local=data.environmentBook?.areas[id];
  if(id!==except && intercepts(local))return {id,name:regionMember(data,id).name};
  return groups.find(g=>g.target.id!==except && intercepts(g.area) && g.memberIds.includes(id))?.target || null;
}

export function environmentOwner(data,memberId){
  return ownerAt(data,memberId,groupAreas(data));
}

function changedArea(data,target,changes){
  const current=data.environmentBook?.areas[target.id];
  const area={name:target.name || target.label,localOnly:!!current?.localOnly,rules:{...current?.rules}};
  for(const {slot,value} of changes){
    if(slot==='only')area.localOnly=!!value;
    else if(value)area.rules[slot]={...value,keep:[...new Set(value.keep || [])]};
    else delete area.rules[slot];
  }
  return area;
}

export function environmentConflict(data,target,options={}){
  const {memberIds,slot}=options;
  const changes=options.changes || (slot?[options]:null);
  const current=data.environmentBook?.areas[target.id];
  if(changes?.some(c=>c.value?.kind==='add' && current?.rules[c.slot]?.kind==='replace'))
    return '这条原稿已改用其他词条，请从原行恢复沿用。';
  if(changes && !intercepts(changedArea(data,target,changes)))return '';
  if(memberIds && !intercepts(current))return '';
  const groups=groupAreas(data);
  for(const id of memberIds || members(data,target)){
    const owner=ownerAt(data,id,groups,target.id);
    if(!owner)continue;
    const name=regionMember(data,id).name;
    return owner.groupId?'「'+name+'」已由地区组合「'+owner.name+'」管理环境，无法重复设置环境拦截。':
      '「'+name+'」已单独管理环境，无法重复设置环境拦截。';
  }
  return '';
}

export function applyAreaChoices(data,target,changes){
  const conflict=environmentConflict(data,target,{changes});
  if(conflict)throw Error(conflict);
  const areas={...data.environmentBook?.areas},created={...data.environmentBook?.created};
  for(const {categoryId} of changes)if(categoryId)created[categoryId]=true;
  const area=changedArea(data,target,changes);
  if(area.localOnly || Object.keys(area.rules).length)areas[target.id]=area;
  else delete areas[target.id];
  return {areas,created};
}

export function areaHint(data,id){
  const a=data.environmentBook?.areas[id];
  if(!a)return groupAreas(data).find(g=>g.memberIds.includes(id))?.target.name || '';
  if(a.localOnly)return '只用本地环境';
  const rows=Object.values(a.rules),r=rows[0];
  if(rows.length!==1)return '环境改动 '+rows.length;
  return ({hide:'屏蔽',replace:'改用',add:r.loan?'借用':'追加'})[r.kind]+'「'+(r.label||r.base)+'」';
}

export function areaState(data,entity){
  const book=data.environmentBook || {areas:{},created:{}};
  const path=environmentPath(data,entity);
  const choices=new Map(),groups=groupAreas(data);
  let owner='',ownerId='',memberId='';
  function apply(area,target,member){
    const source=target.name;
    if(area.localOnly){choices.clear();owner=source;ownerId=target.id;memberId=member;}
    for(const [slot,rule] of Object.entries(area.rules)){
      if(area.localOnly && rule.kind==='hide')continue;
      choices.set(slot,{...rule,slot,keep:area.localOnly?[]:rule.keep||[],source,owner:target.id,memberId:member});
    }
  }
  for(const id of path){
    const local=book.areas[id];
    const rows=groups.filter(g=>g.memberIds.includes(id));
    if(local)rows.push({target:{id,name:regionMember(data,id).name},area:local});
    for(const {area,target} of rows)if(!intercepts(area))apply(area,target,id);
    for(const {area,target} of rows)if(intercepts(area))apply(area,target,id);
  }
  return {path,owner,ownerId,memberId,localOnly:!!ownerId,own:book.areas[entity.id],changes:[...choices.values()],created:book.created};
}

export function termKey(f,category){
  return category.environmentKind==='subject'?category.id:f.subjectId || environmentSubjectKey(category,f);
}

export function environmentDecision(data,entity){
  if(!data.environmentBook || !entity?.id)return null;
  const {changes,created,localOnly}=areaState(data,entity);
  const adjusted=!!changes.length || localOnly;
  if(!adjusted && !Object.keys(created).length)return null;
  const reserved=new Set(),use=new Set(),pieces=new Set(),families=new Set();
  for(const rule of changes){
    reserved.add(rule.slot);
    const slotFamily=data.materialLibrary?.categories?.[rule.slot]?.weatherFamily;
    if (slotFamily) families.add(slotFamily);
    if(rule.kind==='hide')continue;
    use.add(rule.term);
    const family=data.materialLibrary?.categories?.[rule.term]?.weatherFamily;
    if(family)families.add(family);
    for(const id of rule.keep)pieces.add(id);
  }
  return {adjusted,decide(f,c){
    const id=termKey(f,c);
    if(use.has(id) || pieces.has(f.id))return 1;
    const sameTopic=!f.subjectId && c.weatherFamily && (families.has(c.weatherFamily) || reserved.has(c.weatherFamily));
    return localOnly || reserved.has(id) || sameTopic || created[c.id] ? -1 : 0;
  }};
}
