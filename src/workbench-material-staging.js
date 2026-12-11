import {parseHumanConditionText,cleanLabelField,cleanProseBody,splitMultiValues,workbenchEnvironmentDirectory} from './workbench-protocol.js';
import {workbenchCalendarContext,workbenchCalendarData} from './workbench-calendar.js';
import {recordWorkbenchType,spatialLayer,workbenchSpatialTree} from './workbench-spatial-categories.js';

export function shortWorkbenchSlice(title,subject) {
  const value=cleanLabelField(title);
  if (!subject || !value.startsWith(subject)) return value;
  const suffix=value.slice(subject.length).trimStart();
  return /^[·・]/u.test(suffix) ? suffix.slice(1).trim() : value;
}

export const isWorkbenchMaterialSlice = item => item.kind==='SLICE' && Boolean(item.subjectRef || ['TN','EV','IN','EX'].includes(item.scope));

export function workbenchSliceBody(item,subject) {
  const body=cleanProseBody(item.body || item.summary);
  const end=body.indexOf('\n');
  if (end<0) return body;
  const first=body.slice(0,end).trim();
  const short=shortWorkbenchSlice(item.name,subject);
  return first===short || first===item.name || first===subject+'·'+short ? body.slice(end+1).trimStart() : body;
}

export function workbenchMaterialSubjects(draft) {
  const subjects=new Map();
  for (const row of draft.workbenchMaterials || []) {
    const id=row.subjectId || row.id;
    if (!subjects.has(id) || row.environmentRole==='base' || row.ownBody) subjects.set(id,{id,name:row.subjectName || row.title,ch:row.ch,
      categoryId:row.categoryId,regionId:row.regionId || '@any',branch:row.branch});
  }
  return [...subjects.values()];
}

function ensureRegion(work,ref,data) {
  if (!ref || ref==='@any') return '@any';
  const regions=workbenchCalendarData(work,data).materialLibrary.regions;
  const matches=regions[ref] ? [regions[ref]] : Object.values(regions).filter(row=>row.name===ref);
  if (matches.length!==1) throw Error('无法确定适用地区「'+ref+'」，请选择当前板块的地区。');
  const region=matches[0];
  const included=new Set(work.workbenchRegions.map(row=>row.id));
  for (let row=region;row && !included.has(row.id);row=regions[row.parentId]) {
    included.add(row.id);work.workbenchRegions.push(structuredClone(row));
  }
  return region.id;
}

function materialCategory(work,item,ch,bridge,spatialRows) {
  const branch=cleanLabelField(item.branch);
  const name=cleanLabelField(item.name);
  if (spatialLayer(ch)) {
    const ref=item.chosenType?.id || item.category || branch || name;
    const rows=[...spatialRows.values()].filter(row=>row.layer===ch);
    const exact=rows.find(row=>row.id===ref), named=rows.filter(row=>row.name===ref);
    if (!exact && named.length>1) throw Error('空间分类「'+ref+'」有重名，请选择分类编号。');
    const category=exact || named[0];
    if (!category) throw Error('请为「'+name+'」从当前通道选择或新建空间分类。');
    recordWorkbenchType(work,category.id,spatialRows);
    return category;
  }
  const fallback=branch || '本包通用词条';
  const data=(bridge?.session?.engine || bridge?.engine)?.data;
  const live=work.packKind!=='standalone-board' && (work.targetBoardId || work.mapId || 'japan')===(bridge?.board?.mapId || bridge?.board?.id || 'japan')
    ? Object.values(data?.materialLibrary?.categories || {}) : [];
  const all=new Map([...live,...work.workbenchCategories].filter(row=>row.layer===ch).map(row=>[row.id,row]));
  const named=[...all.values()].filter(row=>row.name===fallback);
  if (!all.has(fallback) && named.length>1) throw Error('整理目录有重名，请用目录编号。');
  const category=all.get(fallback) || named[0] || {id:'wbcat_'+crypto.randomUUID(),name:fallback,layer:ch};
  const seen=new Set(work.workbenchCategories.map(row=>row.id));
  for(let row=category;row && !seen.has(row.id);row=all.get(row.parentId)){
    seen.add(row.id);work.workbenchCategories.push(workbenchEnvironmentDirectory(row));
  }
  return category;
}

export function importWorkbenchMaterialCards(work,items,bridge,typedFields) {
  const data=(bridge?.session?.engine || bridge?.engine)?.data;
  const {rows}=workbenchSpatialTree(work,bridge);
  function add(item,subject,slice) {
    const spatial=spatialLayer(subject.ch);
    const body=slice ? workbenchSliceBody(item,subject.name) : cleanProseBody(item.body);
    if (slice && !body) throw Error('请补上条件切片「'+item.name+'」的正文。');
    const regionId=subject.regionId;
    const {conditions,activationKeywords}=parseHumanConditionText(item.cond,workbenchCalendarContext(work,regionId,data).calendarSpec);
    const conditional=slice || Boolean(item.cond?.trim());
    const baseIndex=conditional ? -1 : work.workbenchMaterials.findIndex(row=>(row.subjectId || row.id)===subject.id &&
      (row.environmentRole==='base' || row.ownBody || !row.cond && row.environmentRole!=='slice'));
    const base=work.workbenchMaterials[baseIndex];
    const title=slice ? shortWorkbenchSlice(item.name,subject.name) : subject.name;
    if (!title) throw Error('请填写具体情况短名。');
    const venues=splitMultiValues(Array.isArray(item.venues)?item.venues.join('、'):item.venues);
    const civilDate=conditions.startDate || conditions.months?.length && conditions.daysOfMonth?.length;
    const record={...base,id:base?.id || (work.workbenchMaterials.some(row=>row.id===subject.id) ? 'wbfrag_'+crypto.randomUUID() : subject.id),
      ch:subject.ch,branch:subject.branch,categoryId:subject.categoryId,regionId,subjectId:subject.id,subjectName:subject.name,title,
      body:body || base?.body || '',cond:item.cond || '',conditions,...typedFields(item),
      ...(spatial ? {ownBody:!conditional} : {standingBody:!conditional,environmentRole:conditional ? 'slice' : 'base'}),
      ...(!slice && subject.ch==='EV' && civilDate && !venues.length && {dateTrigger:true}),
      ...(activationKeywords.length && {activationKeywords}),
      ...(venues.length && {eventVenueNames:venues,eventPreview:{placeNames:venues}})};
    if (baseIndex>=0) work.workbenchMaterials[baseIndex]=record;
    else work.workbenchMaterials.push(record);
  }
  for(const item of items.filter(row=>row.kind==='MAT')){
    const ch=item.channel || 'IN', name=cleanLabelField(item.name);
    if (!name) throw Error('请填写词条主体名称。');
    const regionId=ensureRegion(work,item.regionId,data);
    const cat=materialCategory(work,item,ch,bridge,rows);
    const existing=workbenchMaterialSubjects(work).find(row=>row.ch===ch && row.categoryId===cat.id && row.regionId===regionId &&
      (spatialLayer(ch) || row.name===name));
    const subject=existing || {id:'wbmat_'+crypto.randomUUID(),name,ch,categoryId:cat.id,branch:cat.name,regionId};
    add(item,subject,false);
  }
  for(const item of items.filter(isWorkbenchMaterialSlice)){
    const regionId=item.regionId && ensureRegion(work,item.regionId,data);
    const candidates=workbenchMaterialSubjects(work).filter(row=>row.ch===item.channel && (!regionId || row.regionId===regionId));
    const exact=candidates.find(row=>row.id===item.subjectRef);
    const named=exact ? [exact] : candidates.filter(row=>row.name===item.subjectRef);
    if (named.length!==1) throw Error('无法确定「'+item.name+'」的所属词条，请选择本通道内唯一的主体。');
    const subject=named[0];
    if (!subject.categoryId) {
      const source=work.workbenchMaterials.find(row=>(row.subjectId || row.id)===subject.id);
      const tree=workbenchSpatialTree(work,bridge);
      const inherited=tree.materialIds.get(source);
      const category=inherited ? tree.categories.get(inherited) : materialCategory(work,subject,subject.ch,bridge,rows);
      subject.categoryId=category.id;
      if (inherited) recordWorkbenchType(work,inherited,tree.rows);
      work.workbenchMaterials=work.workbenchMaterials.map(row=>(row.subjectId || row.id)===subject.id ? {...row,
        categoryId:category.id,regionId:subject.regionId,subjectId:subject.id,subjectName:subject.name} : row);
    }
    add(item,subject,true);
  }
}
