import {hasWorldCalendar,resolveWorldCalendar} from './world-calendar.js';
import {regionMember,regionSelection} from './region-groups.js';

export function calendarLabel(spec,calendarBase) {
  if(!spec && calendarBase==='free')return '随剧情';
  if(spec?.cycleMode==='seasonal')return spec.seasonNames?.length?spec.seasonNames.slice(0,2).join('、')+
    (spec.seasonNames.length>2?'等 '+spec.seasonNames.length+' 季':''):'四季';
  if(!spec?.months?.length)return '公历';
  const list=spec.months;
  return list.slice(0,2).map(m=>m.name).join('、')+(list.length>2?'等 '+list.length+' 个月':'');
}

export function calendarScopePath(data,id){
  if(!id)return '板块默认';
  const regions=data.materialLibrary?.regions || {};
  const row=regions[id];
  if(row?.scopeKind==='group')return row.name;
  const member=regionMember(data,id);
  if(member.available)return member.path;
  const path=[],seen=new Set();
  let node=row || data.worldCalendarContext?.places?.[id];
  while(node && !seen.has(node.id)){
    seen.add(node.id);
    if(node.name)path.unshift(node.name);
    node=regions[node.parentId] || data.worldCalendarContext?.places?.[node.parentId];
  }
  return path.join(' › ') || (member.path!==id ? member.path : '未命名地区');
}

// LJ-R77-NAMES: distinguish local names using the existing directory, without opening place packs.
const localNames=new WeakMap();
export function calendarPlaceLabel(data,row){
  const name=row?.name || row?.label || '';
  if(!row?.id || !name || row.trialVenue || row.scopeKind==='group')return name;
  if(row.scopeKind==='direct' && row.memberIds?.length===1){
    const member=point(data,row.memberIds[0]);
    if(member)return calendarPlaceLabel(data,member);
  }
  const folders=data.boardFolderRegions || data.canonicalPlaceContexts?.adminNodes || data.adminNodes;
  const authored=data.materialLibrary?.isolatedBoard ? data.canonicalPlaceContexts?.rows : data.placeEdits?.created;
  const table=folders?.[row.id] ? folders : authored;
  if(!table?.[row.id])return name;
  let byName=localNames.get(table);
  if(!byName){
    byName=new Map();
    for(const [id,entry] of Object.entries(table)){
      const label=data.placeEdits?.overrides?.[id]?.name || entry.name || entry.label;
      if(!byName.has(label))byName.set(label,[]);
      byName.get(label).push(id);
    }
    localNames.set(table,byName);
  }
  const ids=byName.get(name);
  if(!ids || ids.length<2)return name;
  const path=calendarScopePath(data,row.id).split(' › ');
  const others=ids.filter(id=>id!==row.id).map(id=>calendarScopePath(data,id).split(' › '));
  for(let n=2;n<=path.length;n++){
    const text=path.slice(-n).join(' › ');
    if(!others.some(parts=>parts.slice(-n).join(' › ')===text))return text;
  }
  return name+' · '+row.id;
}

function point(data,id){
  const ctx=data.canonicalPlaceContexts;
  const row=ctx?.rows?.[id] || ctx?.adminNodes?.[id] || data.boardFolderRegions?.[id] ||
    data.worldCalendarContext?.places?.[id] || data.placeEdits?.created?.[id] || data.materialLibrary?.places?.[id];
  return row ? {...row,id,...data.placeEdits?.overrides?.[id]} : null;
}

// LJ-R77-VIEWS: only live sources, never the archived month tables of inactive terms.
export function availableCalendarViews(data={}){
  const views=new Map();
  function add(scopeId,place,local,isDefault=false){
    if(views.has(local.realmId))return;
    const path=calendarScopePath(data,scopeId);
    views.set(local.realmId,{...local,scopeId,place,isDefault,path,label:path+' · '+calendarLabel(local.calendarSpec,local.calendarBase)});
  }
  add('',null,resolveWorldCalendar(data),true);
  if(!hasWorldCalendar(data))return [...views.values()];
  const regions=data.materialLibrary?.regions || {};
  const visit=(id,rule)=>{
    if(!rule || !rule.realmId && !rule.worldCalendar)return;
    const ids=regionSelection(data,id).memberIds;
    for(const member of ids){
      const where=point(data,member);
      if(!where)continue;
      const local=resolveWorldCalendar(data,where);
      if(rule.realmId && local.realmId!==rule.realmId)continue;
      if(rule.worldCalendar==='gregorian' && local.calendarBase!=='gregorian')continue;
      add(id,where,local);
      return;
    }
    if(!ids.length || ids.length===1 && point(data,id))return;
    const local=resolveWorldCalendar(data,id);
    if(!rule.realmId || rule.realmId===local.realmId)add(id,null,local);
  };
  for(const region of Object.values(regions))visit(region.id,region.realmOverride);
  const ctx=data.worldCalendarContext;
  const pending=new Set(Object.keys(ctx?.works || {}));
  if(ctx?.configured)for(const row of Object.values(ctx.places || {})){
    if(row.realmOverride)visit(row.id,row.realmOverride);
    if(pending.has(row.sourceCalendarWorkKey)){
      const place=point(data,row.id);
      if(!place)continue;
      const local=resolveWorldCalendar(data,place);
      if(local.realmId===ctx.works[row.sourceCalendarWorkKey].realmId){
        add(row.id,place,local);
        pending.delete(row.sourceCalendarWorkKey);
      }
    }
  }
  return [...views.values()];
}

export function calendarMemberFocus(data,id){
  return point(data,id) || (data.materialLibrary?.regions?.[id] ? id : null);
}

// Date fields use one named calendar. Pure time and weather keep following the local scene.
export function materialCalendarChoices(data,regionId,direct){
  const scope=direct || regionSelection(data,regionId);
  if(!direct && scope.mode==='any')return availableCalendarViews(data);
  const choices=new Map(),first=resolveWorldCalendar(data,regionId);
  const add=(local,scopeId)=>{
    if(choices.has(local.realmId))return;
    const name=calendarLabel(local.calendarSpec,local.calendarBase);
    choices.set(local.realmId,{...local,scopeId,label:local.realmId==='gregorian'?name:calendarScopePath(data,scopeId)+' · '+name});
  };
  const members=scope.memberIds || [];
  if(hasWorldCalendar(data))for(const id of [...members].sort()){
    const member=calendarMemberFocus(data,id);
    if(member)add(resolveWorldCalendar(data,member),id);
    else add(first,regionId);
  }
  if(!choices.size)add(first,regionId);
  const rank=r=>r.realmId===first.realmId ? 0 : r.realmId==='gregorian' ? 1 : 2;
  return [...choices.values()].sort((a,b)=>rank(a)-rank(b) || a.label.localeCompare(b.label,'zh-CN'));
}
