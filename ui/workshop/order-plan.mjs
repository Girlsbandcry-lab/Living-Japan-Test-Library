// HD-STUDIO-ORDER-PLAN · 临时引用只在确认的清单内使用，作品永远收真实编号。
import {placeSource} from './calendars.mjs';
import {checkTerm,saveMaterial} from './materials.mjs';

const key=j=>j?.id||j?.key;
export const pendingId=j=>key(j)?'@job:'+key(j):'';
const pending=id=>typeof id==='string'&&id.startsWith('@job:');
const placeJob=j=>!j.op||j.op==='place';
const main=j=>['nature','event'].includes(j.op)&&j.term&&!j.term.baseId;
export function pendingRefs(j){
  const t=j.term;
  return (t?[t.parentId,t.venueId,t.baseId,t.typeId]:[j.parentId,j.targetId,j.typeId]).filter(pending);
}

export function orderPlan(p,jobs){
  const source=placeSource(p),types=[...p.materials?.types||[]],terms=[...p.materials?.terms||[]];
  const places=[...source.places],placeMap=new Map(places.map(t=>[t.id,t])),typeMap=new Map(types.map(t=>[t.id,t]));
  const locations=new Map(),categories=new Map(),subjects=new Map(),days=new Map(),assigned=new Map();
  const parents=new Map(),wave=new Map(),visiting=new Set(),blocked=new Set(),ordered=[];
  let error='';
  for(const j of jobs){
    const id=pendingId(j),t=j.term;
    if(placeJob(j)&&id)locations.set(id,j);
    if(j.op==='edit'&&j.targetId)locations.set(j.targetId,j);
    if(j.op==='category'&&t){
      if(t.typeId||id)categories.set(t.typeId||id,j);
      for(const pid of t.placeIds||[])if(!placeMap.get(pid)?.typeId)assigned.set(pid,j);
    }
    if(main(j)){
      if(t.id||id)subjects.set(t.id||id,j);
      if(j.op==='event'&&t.id)days.set(t.id,t.leadDays);
    }
  }
  for(const j of jobs){
    const t=j.term,list=new Set();
    const use=(table,id)=>{
      if(!id)return;
      const parent=table.get(id);
      if(parent)list.add(parent);
      else if(pending(id)){
        blocked.add(key(j));
        error||='「'+j.name+'」关联的上级还未建成，请一同勾选或先完成上级。';
      }
    };
    if(placeJob(j)){
      use(locations,j.parentId);
      if(pending(j.typeId)||categories.get(j.typeId)?.preparedType)use(categories,j.typeId);
    }else if(j.op==='edit'){
      use(locations,placeMap.get(j.targetId)?.parentId||j.parentId);
      if(assigned.has(j.targetId))list.add(assigned.get(j.targetId));
    }else if(j.op==='slice'||j.op==='editSlice')use(locations,j.targetId);
    else if(j.op==='category')use(categories,t?.typeId?typeMap.get(t.typeId)?.parentId:t?.parentId);
    else if(t?.baseId){
      use(subjects,t.baseId);
      // 同单主稿可能已换馆或撤馆。单独发片才从现有主稿查举办地。
      if(j.op==='event'&&!subjects.has(t.baseId))use(locations,terms.find(r=>r.id===t.baseId)?.venueId);
    }else if(j.op==='event')use(locations,t?.venueId);
    parents.set(key(j),[...list]);
  }
  function resolve(j){
    const id=key(j);
    if(wave.has(id))return wave.get(id);
    if(visiting.has(id)){
      blocked.add(id);error='「'+j.name+'」的上级形成循环，请重新选择。';
      return 0;
    }
    visiting.add(id);
    let depth=0;
    for(const parent of parents.get(id)||[]){
      const before=resolve(parent);
      if(!parent.typeOnly)depth=Math.max(depth,before+1);
      if(blocked.has(key(parent)))blocked.add(id);
    }
    visiting.delete(id);
    wave.set(id,depth);ordered.push(j);
    return depth;
  }
  for(const j of jobs)resolve(j);
  for(const j of ordered){
    if(blocked.has(key(j)))continue;
    const id=pendingId(j),t=j.term;
    if(placeJob(j)&&id)places.push({id,name:j.name,parentId:j.parentId??null,typeId:j.typeId||'',summary:j.summary||'',body:j.body||''});
    if(j.op==='category'&&t&&!t.typeId&&id){
      const parentId=t.parentId||null;
      const type={id,name:t.typeName||j.name,parentId,layer:typeMap.get(parentId)?.layer||t.layer};
      types.push(type);typeMap.set(id,type);
    }
    if(main(j)){
      if(t.id){
        const index=terms.findIndex(row=>row.id===t.id);
        if(index!==-1){
          const saved=terms[index];
          terms[index]={...saved,...t,body:saved.body};
        }
      }else if(id)terms.push({...t,id});
    }
  }
  const filename=Object.keys(p.files||{}).find(k=>p.files[k]===source)||'draft';
  const assignedTypes=new Map(p.assignedTypes);
  for(const [id,job] of assigned){
    if(!blocked.has(key(job)))assignedTypes.set(id,typeMap.get(job.term.typeId)?.name||job.term.typeName||job.name);
  }
  const view={...p,assignedTypes,materials:{...p.materials,types,terms},files:{...p.files,[filename]:{...source,places}}};
  function inherit(t){
    if(!t.baseId||!['event','nature'].includes(t.kind))return t;
    const parent=terms.find(r=>r.id===t.baseId);
    if(!parent||parent.kind!==t.kind||parent.baseId)return t;
    const fields={regionId:parent.regionId||'@any',keywords:[...parent.keywords||[]]};
    if(t.kind==='event')for(const k of ['venueId','schedule','leadDays','eventAccess'])fields[k]=parent[k];
    return {...t,...fields};
  }
  return {view,inherit,days,parents,wave,error,blocked};
}

export function resolveJob(p,job,id){
  const token=pendingId(job);
  if(!token||!id)return;
  const update=j=>{
    if(j.op==='category'&&j.term?.parentId===token)j.term.parentId=id;
    if(j.term?.baseId===token)j.term.baseId=id;
    if(j.term?.venueId===token)j.term.venueId=id;
    if(j.term?.typeId===token)j.term.typeId=id;
    for(const k of ['typeId','parentId','targetId'])if(j[k]===token)j[k]=id;
  };
  for(const j of p.jobs)update(j);
  for(const n of p.notes||[])for(const j of n.jobs||[])update(j);
}

export async function saveTypeJobs(env,n,jobs){
  const direct=jobs.filter(j=>j.op==='category'&&j.typeOnly);
  if(!direct.length)return jobs;
  const candidates=new Map(n.jobs.filter(j=>j.op==='category'&&!j.materialId).map(j=>[pendingId(j),j]));
  const visiting=new Set();
  async function ensure(j){
    const t=j.term;
    if(t.typeId){
      if(!n.materials?.types.some(r=>r.id===t.typeId))throw Error('这个点位分类已变化，请重新选择。');
      return;
    }
    if(visiting.has(j))throw Error('分类上级形成循环，请重新选择。');
    visiting.add(j);
    if(pending(t.parentId)){
      const parent=candidates.get(t.parentId);
      if(!parent||parent.held)throw Error('请先确认「'+j.name+'」的上级分类。');
      await ensure(parent);
      t.parentId=parent.term.typeId;
    }
    const row=checkTerm(n,t,env);
    const type=await saveMaterial(n,{kind:'type',name:row.typeName,layer:row.layer,parentId:row.parentId,
      ...(j.typeOnly&&row.placeIds?.length?{placeIds:row.placeIds}:{})},env);
    t.typeId=type.id;t.layer=type.layer;
    if(!j.typeOnly)j.preparedType=true;
    resolveJob(n,j,type.id);
    visiting.delete(j);
  }
  for(const j of direct)await ensure(j);
  const saved=new Set(direct.map(key));
  n.jobs=n.jobs.filter(j=>!saved.has(key(j)));
  return jobs.filter(j=>!saved.has(key(j)));
}
