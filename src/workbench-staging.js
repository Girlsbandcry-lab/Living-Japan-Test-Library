import {workbenchCalendarContext} from './workbench-calendar.js';
import { cleanLabelField, cleanProseBody, splitMultiValues, parseHumanConditionText } from './workbench-protocol.js';
import { reserveWorkPlaceId, reserveWorkExclusiveId } from './place-numbers.js';
import { resolveStagingType } from './workbench-staging-types.js';
import { recordWorkbenchType, workbenchSpatialTree, workbenchTypeChoices } from './workbench-spatial-categories.js';

const norm=value=>String(value || '').trim().normalize('NFKC').toLowerCase();
const draftKeys=new WeakMap();
let nextDraftKey=0;
function projectKey(draft) {
  if(!draftKeys.has(draft))draftKeys.set(draft,++nextDraftKey);
  return draftKeys.get(draft);
}
const supplied=(item,key)=>item.suppliedFields?.includes(key);

export function stageWorkbenchItems(draft,items,{targetNodeId,containerId,directed=false}={}) {
  const singlePlace=items.filter(item=>item.kind==='PLACE').length===1;
  return items.map(item=>{
    const parent=item.kind==='SLICE' && byReference(draft.places || [],item.parentRef);
    return {...item,projectKey:projectKey(draft),focusId:targetNodeId || '',sliceHostId:parent?.length===1 ? parent[0].id : '',
      fallbackParent:containerId || '',directed:Boolean(directed && singlePlace)};
  });
}

function byReference(rows,ref) {
  if(!ref)return [];
  const exact=rows.find(row=>row.id===ref);
  return exact ? [exact] : rows.filter(row=>norm(row.name)===norm(ref));
}

export function stagingDestination(draft,item) {
  const rows=draft.places || [];
  const explicit=item.destination || item.targetRef;
  if(explicit==='new')return {};
  if(explicit) {
    const found=byReference(rows,explicit);
    if(found.length!==1)return {error:'目标已变动或有同名地点，请重新选择。'};
    const existing=found[0];
    if(item.parentRef && !byReference(rows,item.parentRef).some(parent=>parent.id===existing.parentId)) {
      const actual=rows.find(row=>row.id===existing.parentId)?.name || existing.parentId || '顶层';
      return {existing,error:'「'+(existing.name || existing.id)+'」现属「'+actual+'」，与填写的上级不符。请改正归属或另建新节点。'};
    }
    return {existing};
  }
  const focus=rows.find(row=>row.id===item.focusId);
  const parents=byReference(rows,item.parentRef);
  const sameParent=row=>item.parentRef ? parents.some(parent=>parent.id===row.parentId) : (row.parentId || '')===(item.fallbackParent || '');
  const matches=byReference(rows,item.name).filter(sameParent);
  if(matches.length===1)return {existing:matches[0]};
  if(focus && (item.directed || norm(focus.name)===norm(item.name)) && (!item.parentRef || sameParent(focus)))return {existing:focus};
  if(matches.length>1 || (item.parentRef && parents.length>1))return {error:'这里有同名地点，请选择原位补写的地点或另建新节点。'};
  return {};
}

function changedNames(row,item) {
  const archive=cleanLabelField(item.origName);
  if(archive)row.originalName=archive;
  else if(supplied(item,'origName'))delete row.originalName;
  if(norm(row.originalName)===norm(row.name))delete row.originalName;
  const archived=norm(row.originalName);
  for(const [input,field] of [['alias','searchAliases'],['fullNames','fullNames']]) {
    const parsed=splitMultiValues(item[input]);
    if(supplied(item,input) && !parsed.length){row[field]=[];continue;}
    if(!parsed.length && !archived && !item.name)continue;
    const previous=row[field] || [];
    const seen=new Set([norm(row.name),archived]);
    const unique=[];
    const values=item.editedFields?.includes(input) ? parsed : [...previous,...parsed];
    for(const candidate of values) {
      const name=cleanLabelField(candidate);
      const token=norm(name);
      if(!token || seen.has(token))continue;
      seen.add(token);
      unique.push(name);
    }
    if(previous.length || unique.length)row[field]=unique;
  }
}

function reviewedFields(item,draft,choices) {
  const classification=resolveStagingType(item,draft,choices);
  if(classification.error)throw new Error('「'+(item.name || '待审条目')+'」'+classification.error);
  const fields={};
  if(classification.type)Object.assign(fields,{typeId:classification.type.id,type:classification.type.name});
  if(item.summary?.trim() || supplied(item,'summary'))fields.summary=(item.summary || '').trim();
  return fields;
}

function appendSlice(work,place,item,title,fields={}) {
  const body=cleanProseBody(item.body || item.summary);
  if(!body)throw new Error('请补上「'+title+'」的切片正文。');
  const {conditions,activationKeywords}=parseHumanConditionText(item.cond,workbenchCalendarContext(work,place.id).calendarSpec);
  const id=reserveWorkExclusiveId(work);
  const entry={id,title,enabled:true,body,...fields};
  if(Object.keys(conditions).length)entry.conditions=conditions;
  if(activationKeywords.length)entry.activationKeywords=activationKeywords;
  place.exclusiveEntries=[...(place.exclusiveEntries || []),entry];
  if(place.exclusiveEntryOrder)place.exclusiveEntryOrder=[...place.exclusiveEntryOrder,id];
}

function requiredPlace(rows,ref,description) {
  const found=byReference(rows,ref);
  if(found.length!==1)throw new Error(description+'，请填写唯一的地点名称或编号。');
  return found[0];
}

// Work on copies of the changed rows so one unresolved card cannot leave a half-imported batch.
export function importWorkbenchItems(draft,items,bridge) {
  if(items.some(item=>item.projectKey && item.projectKey!==projectKey(draft)))throw new Error('此候选来自另一部作品，请切回原工程。');
  const work={...draft,places:(draft.places || []).map(row=>({...row})),workbenchMaterials:[...(draft.workbenchMaterials || [])],
    workbenchCategories:[...(draft.workbenchCategories || [])]};
  const choices=workbenchTypeChoices(draft,bridge);
  const {rows}=workbenchSpatialTree(draft,bridge);
  const typedFields=item=>{
    const fields=reviewedFields(item,draft,choices);
    if(fields.typeId)recordWorkbenchType(work,fields.typeId,rows);
    return fields;
  };
  const pendingParents=[],pendingSlices=[];
  let selectedId=null;
  for(const item of items.filter(row=>row.kind==='PLACE')) {
    const {existing,error}=stagingDestination(draft,item);
    if(error)throw new Error(error);
    const fields=typedFields(item);
    let row=existing && work.places.find(place=>place.id===existing.id);
    const name=cleanLabelField(item.name);
    if(!row) {
      if(!name)throw new Error('请先填写新地点的名称。');
      row={id:reserveWorkPlaceId(work),name,parentId:null,defaultEnabled:true,hasSubMap:Boolean(item.hasSubMap),
        coordinates:item.geo || null,subMapPos:{u:item.u ?? .5,v:item.v ?? .5}};
      if(item.subMapTitle)row.subMapTitle=cleanLabelField(item.subMapTitle);
      if(!fields.typeId)row.type='具名地点';
      work.places.push(row);
      pendingParents.push([row,item.parentRef || item.fallbackParent]);
    }
    if(name)row.name=name;
    changedNames(row,item);
    Object.assign(row,fields);
    if(fields.typeId)row.displayType=fields.type;
    const body=cleanProseBody(item.body);
    if(body || supplied(item,'body'))row.body=body;
    if(item.cond?.trim())pendingSlices.push([row,item]);
    selectedId=row.id;
  }
  for(const [row,ref] of pendingParents)if(ref)row.parentId=requiredPlace(work.places,ref,'「'+row.name+'」的上级无法确定').id;
  for(const [row] of pendingParents){
    const visited=new Set([row.id]);
    let parent=row.parentId;
    while(parent) {
      if(visited.has(parent))throw new Error('「'+row.name+'」的上级形成了循环，请修改归属。');
      visited.add(parent);
      parent=work.places.find(place=>place.id===parent)?.parentId;
    }
  }
  for(const [place,item] of pendingSlices)appendSlice(work,place,item,(place.name || place.id)+'·条件场景');
  for(const item of items.filter(row=>row.kind==='SLICE')) {
    const ref=item.destination || item.targetRef || item.sliceHostId || item.parentRef || item.focusId;
    const place=requiredPlace(work.places,ref,'「'+(item.name || '专属切片')+'」的所属地点无法确定');
    appendSlice(work,place,item,cleanLabelField(item.name) || '专属场景',typedFields(item));
    selectedId=place.id;
  }
  for(const item of items.filter(row=>row.kind==='MAT')) {
    const body=cleanProseBody(item.body || item.summary);
    if(!body)throw new Error('请补上「'+(item.name || '通用词条')+'」的正文。');
    work.workbenchMaterials.push({id:'wbmat_'+Date.now().toString(36)+'_'+(work.workbenchMaterials.length+1),
      ch:item.channel || 'IN',branch:cleanLabelField(item.branch) || '本包通用支系',title:cleanLabelField(item.name) || '新建通用词条',
      cond:cleanLabelField(item.cond),body,...typedFields(item),...(item.venues?.length ? {eventVenueNames:splitMultiValues(item.venues)} : {})});
  }
  draft.places=work.places;
  draft.workbenchMaterials=work.workbenchMaterials;
  if(work.workbenchCategories.length)draft.workbenchCategories=work.workbenchCategories;
  for(const key of ['nextPlaceSeq','nextExclusiveSeq'])if(Object.hasOwn(work,key))draft[key]=work[key];
  return {selectedId};
}
