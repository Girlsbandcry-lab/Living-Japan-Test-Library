import {pendingRows,reviewBlockers,savedColumns,changesFor,freshJobs,receiptCounts} from './review-inbox.mjs';
import {boardDetails} from '../../src/board-presentation.js';
import {samePublicationContent} from '../../src/portable-components.js';
import {exclusiveEntryConditionText,sameExclusiveEntryContent} from '../../src/place-exclusive-entries.js';
import {validateConditions} from '../../src/material-conditions.js';
import {freshId,authorForCreation,newNumbers,workKey} from './identity.mjs';
// HD-STUDIO-LEDGER · 每次提交只落一个工程，地点与本次收稿状态共同保存。
import {draftOf,projectClocks} from './calendars.mjs';
import {isWorkPlaceId} from '../../src/place-numbers.js';
import {termPlan,isTerm,isWriter,termNames,writerRole,termItem,termLocation,termColumns,validTerm,termStamp,delivered,beingEdited} from './term-work.mjs';
import {saveMaterial} from './materials.mjs';
import {pendingRefs,resolveJob} from './order-plan.mjs';
export const ns='huodian-studio:drafts:1';
const uid=freshId;
const now=()=>Date.now();
export const todo=p=>p.jobs.filter(t=>!delivered(t));
// HD-ORDER-REVISION · 只记录作者改动字段的先后，原话不拆分、不推断数量。
const retiredRequests=new Set(['只写每项列出的待填栏。需要核实的关键信息单独说明。',
  '按已确认的归属和资料，逐处写一句话介绍和常驻正文。只写稳定的地点设定，资料不足的地方单独列出。']);
export const authorRequest=value=>retiredRequests.has(value)?'':value??'';
// 作者改过的栏位原样保留。仅核对山雀按资料号填入的标题，旧建议和已发原件不动。
function writerText(p,job,key,text,recipient=job.id){
  const mark=job?.refMentions?.[key];
  if(!mark||mark.text!==text||job.revisions?.includes(key))return text;
  let out='',from=0;
  for(const {id,jobId,at,end} of mark.parts){
    if(jobId||!id)continue;
    const ref=p.refs.find(r=>r.id===id);
    const title=ref?.selected&&accompanies(ref.scope,recipient)?ref.title||'无标题':'内部参考';
    out+=text.slice(from,at)+title;
    from=end;
  }
  return out+text.slice(from);
}
const requested=(p,j)=>authorRequest(j?.request??p.instruction);
const writerRequest=(p,j)=>j?writerText(p,j,'request',requested(p,j)):requested(p);
const requestLabels={request:'工作要求',brief:'本项要点',lengthBrief:'篇幅',basis:'依据'};
export function reviseFields(job,fields){
  const order=new Set(job.revisions||[]);
  for(const field of fields){order.delete(field);order.add(field);}
  if(order.size)job.revisions=[...order];
}
export function priorityText(job,request=job.request){
  const order=(job.revisions||[]).filter(k=>k==='request'?request:job[k]);
  if(!order.length)return '';
  const names=order.reverse().map(k=>requestLabels[k]);
  return '作者改动从新到旧为「'+names.join('」「')+'」。冲突处以最新改动为准，其他要求保留。';
}
// HD-WORKSHOP-ORDER-PARTS · 同一建议共用上级关系，各次另定的要求按确认时的小单保存。
export function orderParts(p){
  const keys=new Map(),prior=new Map();
  for(const j of todo(p)){
    if(j.partId){keys.set(j.id,j.partId);continue;}
    const family=j.orderId||'initial',request=requested(p,j);
    if(!prior.has(family))prior.set(family,new Map());
    const groups=prior.get(family);
    if(!groups.has(request))groups.set(request,groups.size?'part:'+j.id:family);
    keys.set(j.id,groups.get(request));
  }
  return keys;
}
// 老单首次编辑时同时记住各组身份，此后不再按改过的文字重新分单。
export function rememberParts(p,families,keys=orderParts(p)){
  const selected=new Set(families);
  for(const j of todo(p))if(selected.has(j.orderId))j.partId??=keys.get(j.id);
  return keys;
}
export function updateOrder(p,partId,value){
  const parts=orderParts(p),key=partId||'initial';
  const jobs=todo(p).filter(j=>parts.get(j.id)===key);
  if(!jobs.some(j=>value!==requested(p,j)))return;
  rememberParts(p,[jobs[0].orderId],parts);
  for(const j of jobs){
    if(value===requested(p,j))continue;
    j.request=value;
    reviseFields(j,['request']);
  }
}
export function previewOrderRequest(inputs,value,original=inputs.instruction){
  if(original===value)return;
  for(const item of inputs.items){
    item.instruction=value;
    reviseFields(item,['request']);
  }
  inputs.instruction=value;
  inputs.groups=sendGroups(inputs.items);
}
// HD-STUDIO-QUEUE · 续做只取上一单的未收项。暂不派和新添的地点仍留在树里。
export function nextBatch(p){
  const parts=orderParts(p),families=new Map(),orders=new Map();
  for(const j of todo(p)){
    if(!families.has(j.orderId))families.set(j.orderId,[]);
    families.get(j.orderId).push(j);
    const key=parts.get(j.id);
    if(!orders.has(key))orders.set(key,[]);
    orders.get(key).push(j);
  }
  const waiting=reviewBlockers(p),needs=new Map();
  for(const rows of families.values()){
    const {parents,blocked,wave}=termPlan(p,rows);
    for(const j of [...rows].sort((a,b)=>wave.get(a.id)-wave.get(b.id))){
      const list=parents.get(j.id)||[];
      needs.set(j.id,list);
      if(j.held||blocked.has(j.id)||list.some(r=>waiting.has(r.id)||parts.get(r.id)!==parts.get(j.id)))waiting.add(j.id);
    }
  }
  const previous=new Set(p.run?.entries.map(e=>e.job));
  let first;
  for(const [partId,rows] of orders){
    const resume=new Set();
    const ready=rows.filter(j=>!waiting.has(j.id)&&!j.typeOnly);
    if(!ready.length)continue;
    first??={jobs:ready,partId,resume:false,instruction:requested(p,ready[0])};
    function include(j){
      if(resume.has(j.id))return;
      resume.add(j.id);
      for(const parent of needs.get(j.id)||[])include(parent);
    }
    for(const j of ready)if(previous.has(j.id))include(j);
    if(resume.size){
      const jobs=ready.filter(j=>resume.has(j.id));
      return {jobs,partId,resume:true,instruction:requested(p,jobs[0])};
    }
  }
  return first||{jobs:[],partId:'initial',resume:false,instruction:requested(p)};
}
export const active=p=>p?.run?.state==='running';
const names=['学生会室','琴房','天文部室','弓道场'];
const idTag=i=>String(i+1).padStart(2,'0');
// HD-STUDIO-PLACE-NAMES · 只在工程内比直属上级和表面名，不据此认定两个地点相同。
export function placeNameNotice(env,p,parentId,lines,{omit,repeated=false,address}={}){
  if(parentId===''||parentId==='_search'||(!parentId&&!p.boardName))return '';
  const groups=new Map();
  for(const [i,line] of lines.entries()){
    const name=line.trim();
    if(!name)continue;
    if(!groups.has(name))groups.set(name,{lines:[],built:[],planned:0});
    groups.get(name).lines.push(i+1);
  }
  if(!groups.size)return '';
  const match=row=>row.id!==omit&&(row.parentId??null)===(parentId??null)&&groups.get(row.name?.trim());
  for(const row of env.current(p)){
    const hit=match(row);
    if(hit)hit.built.push(row.id);
  }
  for(const job of todo(p)){
    if(job.op&&job.op!=='place')continue;
    const hit=match(job);
    if(hit)hit.planned++;
  }
  // 原生编辑器对完整激活名、下辖和工程外地点的检查仍按原规则。
  if(address?.ok===false){
    const built=groups.values().next().value.built;
    if(address.field!=='name'||!address.conflicts?.length||address.conflicts.some(r=>!built.includes(r.id)))return '';
  }
  const hits=[];
  for(const [name,g] of groups){
    const facts=[];
    if(g.built.length)facts.push('已建 '+g.built.length+' 处');
    if(g.planned)facts.push('拟建 '+g.planned+' 处');
    if(g.lines.length>1)facts.push('本批 '+g.lines.length+' 处');
    else if(repeated)facts.push('本单中也有同名地点');
    if(!facts.length)continue;
    const where=lines.length>1?'第 '+g.lines.slice(0,3).join('、')+(g.lines.length>3?' 等':'')+' 行':'';
    hits.push(where+'「'+name+'」'+facts.join('，'));
  }
  if(!hits.length)return '';
  return hits.slice(0,2).join('。')+(hits.length>2?'。另有 '+(hits.length-2)+' 个名称重复':'')+'。同名地点会分别保留。';
}
export function newJob(fields){
  return {id:uid(),version:0,summary:'',body:'',typeId:'',placeId:'',...fields};
}
// HD-STUDIO-MEMO-TAB · 本窗的空稿也算一次选择。原有暂存只供没有本窗记录时恢复。
export function memoDrafts(tab,shared){
  const key=id=>'hd-studio-note:'+id;
  return {
    read(id){
      const name=key(id);
      return tab.getItem(name)??shared.getItem(name)??'';
    },
    write(id,text,previous){
      const name=key(id);
      tab.setItem(name,text);
      if(text)shared.setItem(name,text);
      else if(shared.getItem(name)===previous)shared.removeItem(name);
    }
  };
}
export function note(text,status='memo',scope='lead'){
  return {id:uid(),time:now(),text:text.trim(),status,scope};
}
export function reference(title,text,scope='auto'){
  return {id:uid(),title,text,scope,selected:true};
}
export function pathOf(env,p,id){
  const rows=env.current(p), chain=[], seen=new Set();
  while(id && !seen.has(id)){
    seen.add(id);
    const row=rows.find(r=>r.id===id);
    if(!row){chain.unshift(...env.geoPath(id));break;}
    chain.unshift(row.name);id=row.parentId;
  }
  return p.boardName?[p.boardName,...chain]:chain;
}
export function cleanFields(row){
  return {name:row.name,parentId:row.parentId,typeId:row.typeId||'',summary:row.summary||'',body:row.body||''};
}
export function newStamp(p,job){
  return {id:job.id,version:job.version,placeId:job.placeId,fields:cleanFields(job)};
}
function workFacts(p,j){
  return p.notes.filter(n=>n.status==='decision' && accompanies(n.scope,j.id)).map(n=>writerText(p,n,'text',n.text,j.id));
}
export function referenceCard(origin){
  if(origin?.kind!=='card')return {};
  const cardName=origin.cardName||(origin.source&&globalThis.parent?.huodianStudio?.cardNameForSource?.(origin.source));
  return cardName?{cardName}:{};
}
const sourceText=r=>({title:r.title,text:r.text,...(r.origin?{book:r.origin.book,uid:r.origin.uid,
  ...referenceCard(r.origin),
  modified:r.origin.sourceText!==undefined&&(r.text!==r.origin.sourceText||r.title!==r.origin.sourceTitle)}:{})});
// HD-WORKSHOP-REF-SCOPE · 按单随附只作预勾标记，写手只收到作者确认的任务号所对应的资料。
export function scopeTargets(scope){
  const tokens=String(scope||'').split(' ').filter(Boolean);
  return {auto:tokens[0]==='auto',ids:tokens.filter(id=>id!=='auto'&&id!=='lead'&&id!=='all')};
}
export function targetScope(ids,auto){
  const value=[...ids].join(' ');
  return auto?(value?'auto '+value:'auto'):(value||'lead');
}
export const accompanies=(scope,id)=>Boolean(id)&&(scope==='all'||scope!=='lead'&&scopeTargets(scope).ids.includes(id));
export function visibleScope(env,p,scope,view){
  if(scope==='all')return '统筹与全部工作';
  if(!scope||scope==='lead')return '仅统筹';
  const {auto,ids}=scopeTargets(scope);
  const jobs=p.jobs.filter(j=>ids.includes(j.id));
  view??=jobs.some(j=>pendingRefs(j).length)?termPlan(p,todo(p)).view:p;
  const names=jobs.map(j=>isTerm(j)?[...termLocation(view,j.term),j.name].join(' / '):isSlice(j)?[...pathOf(env,view,j.targetId),'专属切片',j.name].join(' / '):j.placeId?pathOf(env,p,j.placeId).join(' / '):[...pathOf(env,view,j.parentId),j.name].join(' / '));
  if(auto)return names.length?'按单随附（当前随 '+names.join('、')+'）':'按单随附';
  return names.length?'统筹，另随 '+names.join('、'):'仅统筹';
}
function workSources(p,j){
  return p.refs.filter(r=>r.selected && accompanies(r.scope,j.id)).map(sourceText);
}
// HD-STUDIO-AUTO-TYPE · 只重算按名称匹配的分类。作者手选或明确留空的决定跟随拟建条目。
export function proposalType(env,p,previous,fields){
  const name=fields.name.trim(),parentId=fields.parentId;
  if(previous?.typeMode==='manual')return {typeMode:'manual',typeId:previous.typeId||''};
  if(previous&&name===previous.name.trim()&&parentId===previous.parentId)
    return {typeMode:previous.typeMode,typeId:previous.typeId||''};
  if(previous&&!previous.typeMode&&previous.typeId&&
    env.suggest(previous.name,previous.hint,pathOf(env,p,previous.parentId))!==previous.typeId)
    return {typeMode:'manual',typeId:previous.typeId};
  const hint=previous&&name!==previous.name.trim()?'':fields.hint;
  return {typeMode:'auto',typeId:env.suggest(name,hint,pathOf(env,p,parentId))};
}
export function categoryName(env,p,row){
  if(!row.typeId&&p.assignedTypes?.has(row.id))return p.assignedTypes.get(row.id);
  const type=p.materials?.types.find(t=>t.id===row.typeId)||env.typeById.get(row.typeId);
  if(type)return type.name;
  if(row.typeId?.startsWith('board-admin:'))return row.displayType||row.type||'地域与行政容器';
  const hint=row.hint||p.jobs.find(j=>j.placeId===row.id&&!isSlice(j))?.hint;
  return hint?'未分类 · 建议「'+hint+'」':'未分类';
}
export const isSlice=job=>job?.op==='slice'||job?.op==='editSlice';
export const opLabels={place:'新建地点',edit:'补写或改写地点',slice:'添加专属切片',editSlice:'修改专属切片'};
export const workLabel=job=>job.typeOnly?'仅建分类':isTerm(job)?termNames[job.op]:opLabels[job.op||'place']||'请核对操作';
export function editFields(target,level){
  const intro=!!target?.summary?.trim(),body=!!target?.body?.trim();
  if(intro!==body)return [intro?'常驻正文':'一句话介绍'];
  if(level==='pass')return ['一句话介绍'];
  return body?['常驻正文']:['一句话介绍','常驻正文'];
}
export function itemDetails(env,p,j,clocks=projectClocks(p)){
  if(isTerm(j))return termItem(p,j,clocks);
  const op=j.op||'place',piece=isSlice(j);
  const rows=env.current(p);
  const target=op==='place'?null:rows.find(x=>x.id===j.targetId);
  const path=pathOf(env,p,piece?j.targetId:op==='edit'&&target?target.parentId:j.parentId);
  const realm=clocks(op==='place'?j.parentId:j.targetId);
  const old=piece?target?.exclusiveEntries?.find(x=>x.id===j.sliceId):null;
  const summary=piece?'':op==='edit'?target?.summary||'':j.summary||'';
  const body=piece?'':op==='edit'?target?.body||'':j.body||'';
  const wanted=piece?['切片正文']:op==='edit'?(j.wanted?.length?[...j.wanted]:editFields(target,j.level)):
    [!summary.trim()&&'一句话介绍',j.level!=='pass'&&!body.trim()&&'常驻正文'].filter(Boolean);
  const original=op==='edit'?[wanted.includes('一句话介绍')&&summary&&'一句话介绍：'+summary,
    wanted.includes('常驻正文')&&body&&'常驻正文：'+body].filter(Boolean):[];
  const existing=piece?[target?.summary,target?.body,old?.body&&'原切片\n'+old.body].filter(Boolean).join('\n'):
    original.length?'原稿\n'+original.join('\n'):'';
  const conditions=piece?j.conditions||{}:{};
  let conditionLabel='';
  if(Object.keys(conditions).length){
    try{conditionLabel=exclusiveEntryConditionText({conditions},{calendarSpec:realm.active.calendarSpec});}
    catch{conditionLabel='条件待核对';}
  }
  return {job:j.id,op,name:j.name,path,realm:realm.clock,realmId:realm.id,kind:piece?'专属切片':categoryName(env,p,target||j),
    targetId:j.targetId||'',sliceId:j.sliceId||'',level:j.level||'regular',
    keywords:piece?j.keywords||[]:[],conditions,conditionLabel,brief:j.brief||'',basis:j.basis||'',lengthBrief:j.lengthBrief||'',
    existing,wanted,summary,body};
}
function onePacket(env,p,j,clocks=projectClocks(p)){
  const details=itemDetails(env,p,j,clocks);
  for(const key of ['basis','brief','lengthBrief'])details[key]=writerText(p,j,key,details[key]);
  return {...details,...(j.revisions?{revisions:[...j.revisions]}:{}),instruction:writerRequest(p,j),
    facts:workFacts(p,j),sources:workSources(p,j)};
}
export function validateJob(env,p,j){
  if(isTerm(j))return validTerm(p,j,env);
  if(p.amends&&(!j.op||j.op==='place'))throw Error('增补只能改原地点和增改专属切片。要新建地点，请用「整套改编」。');
  if(!opLabels[j.op||'place'])throw Error('这项工作还没有对应的写入位置。');
  const details=itemDetails(env,p,j);
  if(!j.name?.trim())throw Error('请补上名称。');
  if(!details.wanted.length)throw Error('「'+j.name+'」已经写齐。如需手改，请打开原地点。');
  if(j.op==='edit'&&details.wanted.some(k=>!['一句话介绍','常驻正文'].includes(k)))throw Error('请核对「'+j.name+'」要改的栏目。');
  if(!j.op||j.op==='place'){
    if(j.parentId!==null&&!env.current(p).some(t=>t.id===j.parentId)&&!env.basePlace(j.parentId)||j.parentId===null&&!p.boardName)throw Error('请给「'+j.name+'」选择所属地区或地点。');
    return;
  }
  const target=env.current(p).find(x=>x.id===j.targetId);
  if(!target)throw Error('「'+j.name+'」还缺工程里的所属地点。');
  if(j.op==='edit'&&j.name!==target.name)throw Error('要补写的地点已更名，请核对。');
  if(isSlice(j)){
    if(j.op==='editSlice'&&!target.exclusiveEntries?.some(s=>s.id===j.sliceId))throw Error('请为「'+j.name+'」选择原切片。');
    if(j.op==='slice'&&j.sliceId)throw Error('新切片不能占用已有切片的编号。');
    const clock=projectClocks(p)(j.targetId);
    try{validateConditions(j.conditions||{},clock.active.calendarSpec);}
    catch(e){throw Error('「'+j.name+'」的条件需要核对。'+e.message);}
  }
}
// HD-EVENT-VENUE · 活动与片仅衔接本项指定的工程场馆，不取地点专属片。
function parentBackground(env,p,j,item,places=env.current(p)){
  const event=j.op==='event';
  if(isTerm(j)&&!event||isSlice(j))return;
  const id=event?item.venueId:j.op==='edit'?places.find(t=>t.id===j.targetId)?.parentId:j.parentId;
  if(!id||event&&id.startsWith('@job:'))return;
  const parent=places.find(t=>t.id===id)||(!event&&env.basePlace(id));
  if(!parent||parent.isAdministrative||!parent.summary&&!parent.body)return;
  return {id,name:parent.name,summary:parent.summary||'',body:parent.body||''};
}
export function packet(env,p,jobs=nextBatch(p).jobs,plan=termPlan(p,jobs)){
  const {view,wave}=plan,clocks=projectClocks(view);
  jobs=jobs.filter(j=>!j.typeOnly);
  const items=jobs.map((j,i)=>({...onePacket(env,view,j,clocks),code:idTag(i),wave:wave.get(j.id)||0}));
  // 同一地点作上级和举办地时共用一份背景，各封按原序号取用。
  const places=env.current(view),parents=new Map();
  for(const [i,job] of jobs.entries()){
    const parent=parentBackground(env,view,job,items[i],places);
    if(!parent)continue;
    if(!parents.has(parent.id))parents.set(parent.id,{...parent,codes:[]});
    parents.get(parent.id).codes.push(items[i].code);
  }
  return {goal:p.goal||'',parents:[...parents.values()],instruction:items[0]?.instruction??'',items,groups:sendGroups(items)};
}
function sendGroups(items){
  const groups=[];
  let previous;
  for(const item of [...items].sort((a,b)=>a.wave-b.wave)){
    const key=JSON.stringify([item.wave,writerRole(item),item.venueId,isSlice(item),!!item.baseTitle,item.level,item.realmId,item.realm,item.facts,item.sources,item.instruction]);
    if(previous!==key)groups.push([]);
    previous=key;
    groups.at(-1).push(item.code);item.group=groups.length;
  }
  return groups;
}
export function previewBatch(env,p,value,batch=nextBatch(p)){
  const {jobs,partId,instruction}=batch,inputs=packet(env,p,jobs);
  value??=instruction;
  previewOrderRequest(inputs,value,instruction);
  return {owner:p.id,partId,instruction,value,ids:jobs.map(j=>j.id),inputs};
}
export function confirmBatch(env,p,shown){
  if(!shown?.ids.length||JSON.stringify(previewBatch(env,p,shown.value))!==JSON.stringify(shown))
    throw Error('工作单或随单资料已变化，请重新核对。');
  if(shown.value!==shown.instruction)updateOrder(p,shown.partId,shown.value);
  return shown.ids;
}
export const sharedDiscussion=p=>p.notes.filter(n=>
  n.status==='memo'&&n.enabled!==false||n.status==='lead'||n.status==='question'&&!n.failed&&!n.pending);
export function savedTopics(p){
  const linked=new Set(p.notes.filter(n=>n.status==='lead').map(n=>n.confirmed));
  return p.notes.filter(n=>n.status==='decision'&&n.open&&!linked.has(n.id));
}
export function coordinator(env,p,display=n=>n.displayText??n.text){
  const jobs=todo(p),view=jobs.some(j=>pendingRefs(j).length)?termPlan(p,jobs).view:p;
  return {title:p.title,goal:p.goal,location:pathOf(env,p,p.parent),
    built:env.current(p).map(r=>pathOf(env,p,r.id)),
    proposed:jobs.map(j=>[...(isTerm(j)?termLocation(view,j.term):pathOf(env,view,isSlice(j)?j.targetId:j.parentId)),j.name]),
    decisions:p.notes.filter(n=>n.status==='decision').map(n=>visibleScope(env,p,n.scope,view)+'　'+n.text),
    notes:sharedDiscussion(p).map(n=>{
      if(n.status!=='lead')return n.text;
      const decision=n.confirmed&&p.notes.find(t=>t.id===n.confirmed);
      const open=decision?(decision.status==='decision'?decision.open??n.open:''):n.open;
      return (decision?(decision.status==='decision'?'本次总结已核对':'这次拍板已撤回'):'统筹 · '+display(n))+(open?'\n留待讨论 · '+open:'');
    }).concat(savedTopics(p).map(n=>'留待讨论 · '+n.open)),
    refs:p.refs.filter(r=>r.selected).map(r=>({...sourceText(r),scope:visibleScope(env,p,r.scope,view)}))};
}
export function log(p,text){
  p.events.push({at:now(),text});
}
export function archive(p){
  if(!p.run)return;
  p.history.push(p.run); p.run=null;
}
export async function projectSeed({title,goal='',parent='',anchor='',otherSites=[],sample=false,fiction=false,boardName='',boardIntroduction='',existingBoard},list=[]){
  const creator=await authorForCreation(list);
  const {id,workId}=newNumbers(list,creator.id);
  const p={id,authorId:creator.id,authorName:creator.name,workId,mapId:fiction?'board-'+workId:'japan',title:title.trim()||'未命名工程',goal:goal.trim(),anchor,parent,otherSites,
    sample,at:now(),version:0,files:{},notes:[],jobs:[],refs:[],events:[],history:[],run:null,conflicts:[],
    instruction:''};
  if(existingBoard && existingBoard.id!=='japan'){
    Object.assign(p,{existingBoard:true,mapId:existingBoard.id,boardName:existingBoard.name,boardIntroduction:boardDetails(existingBoard).introduction,parent:null,anchor:'',otherSites:[]});
  }else if(fiction){
    Object.assign(p,{boardName:boardName.trim()||title.trim()||'未命名板块',boardIntroduction:boardIntroduction.trim(),parent:null,anchor:'',otherSites:[]});
  }
  return p;
}
export async function makeProject(env,options,newBoard,list=[]){
  const p=await projectSeed(options,list);
  const {sample,parent}=p;
  if(p.boardName){
    env=await newBoard(p);
  }
  const api=await env.session(p);
  if(sample){
    if(!parent)throw Error('示例需要一个所属地区或地点，或选择已有板块。');
    const main=await api.save({name:'金町联合学院',parentId:parent,typeId:env.suggest('联合学院')});
    const hall=await api.save({name:'主校舍',parentId:main});
    const old=await api.save({name:'旧校舍',parentId:main});
    await api.save({name:'观测楼',parentId:main});
    p.jobs=names.map((name,i)=>newJob({name,parentId:[hall,hall,old,main][i],typeId:env.suggest(name)}));
    p.refs=[
      reference('甲校 · 社团登记','本届天文部的器材借存号为北箱。',p.jobs[2].id),
      reference('乙校 · 仓位表','北箱的存放位置为旧校舍二楼。',p.jobs[2].id),
      reference('两校 · 合校约定','本届两校共用乙校仓位表。只共用器材仓位。',p.jobs[2].id),
      reference('乙校 · 部室调整','乙校自己的天文部室停用。'),
      reference('备选 · 校园活动','学园祭的日期尚未决定。')
    ];
    p.refs.at(-1).selected=false;
    p.notes.push(note('旧校舍仍在使用。两校部室分别登记。','decision','all'),note('考虑把天文部室搬到观测楼，暂未决定。'));
    log(p,'载入示例骨架，已建 4 处，另有 4 处拟建。');
    await api.verify();
  } else log(p,'已建空白工程，可直接手动新增地点。');
  return p;
}

export async function journal(){
  const db=await new Promise((resolve,reject)=>{
    const req=indexedDB.open(ns,1);
    req.onupgradeneeded=()=>req.result.createObjectStore('projects',{keyPath:'id'});
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(Error('无法打开本机工程，请允许这个酒馆使用浏览器存储。'));
  });
  const drafts=new Map();
  async function refresh(id){
    const all=await new Promise((resolve,reject)=>{
      const store=db.transaction('projects').objectStore('projects');
      const req=id?store.get(id):store.getAll();
      req.onsuccess=()=>resolve(id?[req.result].filter(Boolean):req.result);
      req.onerror=()=>reject(Error('未能读取工程簿。'));
    });
    for(const item of all)if(!drafts.has(item.id)||item.version>drafts.get(item.id).version)drafts.set(item.id,item);
  }
  await refresh();
  const read=id=>drafts.has(id)?structuredClone(drafts.get(id)):null;
  const list=()=>[...drafts.values()].sort((a,b)=>b.at-a.at);
  const write=p=>new Promise((resolve,reject)=>{
    const tx=db.transaction('projects','readwrite');
    const files=tx.objectStore('projects'),req=files.get(p.id);
    const value={...p,at:now(),version:p.version+1};
    let reason='';
    req.onsuccess=()=>{
      if((req.result?.version||0)!==p.version){
        reason='另一页已更新工程，请从工程簿重开。';
        if(req.result)drafts.set(p.id,req.result);
        tx.abort();return;
      }
      if(value.version!==1||value.comparison)return void files.put(value);
      const all=files.getAll();
      all.onsuccess=()=>{
        const other=all.result.find(row=>!row.comparison&&workKey(row)===workKey(value));
        if(other){
          reason='这份作品已有工程「'+other.title+'」。请打开原工程续写，或另存为改编。';
          drafts.set(other.id,other);tx.abort();return;
        }
        files.put(value);
      };
    };
    tx.onabort=()=>reject(Error(reason||'本次没有存下，请检查浏览器可用空间。'));
    tx.oncomplete=()=>{drafts.set(p.id,structuredClone(value));resolve(value);};
  });
  return {read,list,write,refresh};
}

// HD-STUDIO-EMPTY-BODY · 整套改编保留上游地点号。自建地点撤下独立常驻后沿用分类稿。
export function omitBlankPlaceBodies(env,p){
  const file=draftOf(p);
  if(!file||p.amends||file.placeDependencies?.length)return;
  for(const row of file.places){
    if(typeof row.body!=='string'||row.body.trim()||!row.name?.trim()||!isWorkPlaceId(row.id))continue;
    if(env.basePlace(row.id)||file.placeOrigins?.some(ref=>ref.placeId===row.id))continue;
    delete row.body;
  }
}

export async function savePlace(env,p,fields,jobId='',mode='save'){
  const j=p.jobs.find(t=>t.id===jobId);
  if(j&&j.op&&j.op!=='place')throw Error('请在原地点核对这项工作。');
  if(jobId&&!j)throw Error('拟建项目已变化，请重新打开。');
  const id=j?j.placeId:(fields.id||'');
  if(!fields.name.trim()||(!fields.parentId&&!(p.boardName&&fields.parentId===null)))throw Error('请填写表面名并选择所属地区或地点。');
  if(mode==='propose' && !id){
    if(j){Object.assign(j,cleanFields(fields));if(fields.typeMode)j.typeMode=fields.typeMode;j.version++;}
    else p.jobs.push(newJob(cleanFields(fields)));
    log(p,'调整拟建清单 · '+fields.name);
    return;
  }
  if(pendingRefs(fields).length)throw Error('请先建成上级地点和分类，再保存这处地点。');
  const api=await env.session(p);
  const saved=await api.save({...cleanFields(fields),id});
  await api.verify();
  if(j){j.placeId=saved;j.version++;j.method='hand';resolveJob(p,j,saved);}
  log(p,(id?'手改 · ':'手动建立 · ')+fields.name);
  return saved;
}

function dependencies(env,p,j){
  if(isTerm(j))return JSON.stringify([p.mapId,writerRequest(p,j),j.held||false,j.id,j.version,termStamp(p,j)]);
  const chain=[];
  let at=j.parentId;
  const rows=env.current(p);
  while(at && !chain.includes(at)){
    chain.push(at);at=rows.find(r=>r.id===at)?.parentId;
  }
  const target=j.targetId&&rows.find(r=>r.id===j.targetId);
  const subject=target&&[target.name,target.parentId,target.body,target.summary,
    j.sliceId?target.exclusiveEntries?.find(e=>e.id===j.sliceId):null];
  return JSON.stringify([p.mapId,writerRequest(p,j),j.held||false,newStamp(p,j),chain,subject]);
}
export function checkAssignment(env,p,jobs,plan=termPlan(p,jobs)){
  if(plan.error)throw Error(plan.error);
  const attached=new Map(),types=new Set(),edits=new Set();
  for(const job of jobs){
    validateJob(env,plan.view,job.term?.baseId?{...job,term:plan.inherit(job.term)}:job);
    if(!isTerm(job))continue;
    const t=job.term;
    if(t.id&&edits.has(t.id))throw Error('「'+job.name+'」原稿在本单出现两次，请只选一份。');
    if(t.id)edits.add(t.id);
    if(t.kind!=='category')continue;
    const ref=t.typeId||JSON.stringify([t.layer,t.parentId||null,t.typeName.normalize('NFKC')]);
    if(types.has(ref))throw Error('「'+job.name+'」在本单有两份分类常驻，请只选一份。');
    types.add(ref);
    for(const id of t.placeIds||[]){
      if(attached.has(id))throw Error('「'+pathOf(env,p,id).slice(-2).join(' / ')+'」同时选在「'+attached.get(id)+'」和「'+job.name+'」，请只保留一个分类。');
      attached.set(id,job.name);
    }
  }
}
export function dispatch(env,p,mode,profile,selected){
  if(active(p))throw Error('已有一份工作正在进行。');
  const jobs=selected?selected.map(id=>todo(p).find(j=>j.id===id&&!j.held)):nextBatch(p).jobs;
  if(!jobs.length||jobs.some(j=>!j))throw Error('当前工作单已经变化，请重新核对。');
  if(jobs.some(j=>j.typeOnly))throw Error('请先确认保存分类标签。');
  const waiting=reviewBlockers(p);
  if(jobs.some(j=>waiting.has(j.id)))throw Error('这项有待审回稿，或需要等上级审完。请在工程进度里确认。');
  const plan=termPlan(p,jobs);
  checkAssignment(env,p,jobs,plan);
  // 暂缓期间母稿可能已经定稿。只在新一单发出前同步共享条件，已发件按原单核对。
  for(const j of jobs)if(j.term?.baseId)j.term=plan.inherit(j.term);
  rememberParts(p,jobs.map(j=>j.orderId));
  archive(p);
  const inputs=packet(env,p,jobs);
  p.run={id:uid(),owner:p.id,started:now(),mode,profile,state:'running',inputs,
    entries:jobs.map((j,i)=>({job:j.id,code:idTag(i),name:j.name,stamp:dependencies(env,p,j),path:inputs.items[i].path,
      requires:plan.parents.get(j.id).map(parent=>parent.id)})),
    committed:[],requested:[],issues:{},partial:'',ended:0};
  log(p,'确认派发 · '+jobs.length+' 项，按资料分 '+inputs.groups.length+' 次交给 '+profile);
}
export function stop(p,reason='已暂停',partial=''){
  if(!active(p))return;
  waitingBranches(p);
  p.run.state='paused';p.run.ended=now();p.run.partial=partial;p.run.pauseReason=reason;
  log(p,reason+'。保留已保存的内容，只续未完。');
}
export function unchanged(env,p,run,code){
  return active(p)&&sameOrder(env,p,run,code);
}
// HD-STUDIO-SLICE-COMPARE · 本体保存整组时会补上启用和空条件。其余原片信息逐项核对。
const sliceInfo=({enabled,conditions,activationKeywords,supersededEventIds,...fields})=>fields;
export function sameDraftSlice(a,b){
  return !!a&&!!b&&sameExclusiveEntryContent(a,b)&&samePublicationContent(sliceInfo(a),sliceInfo(b));
}
function sameDependencies(env,p,j,stamp){
  const current=dependencies(env,p,j);
  if(current===stamp)return true;
  if(j.op!=='editSlice'||!j.sliceId||!stamp)return false;
  const before=JSON.parse(stamp),after=JSON.parse(current);
  const original=before[5]?.[4],today=after[5]?.[4];
  if(today?.id!==j.sliceId||!sameDraftSlice(original,today))return false;
  before[5][4]=today;
  return JSON.stringify(before)===current;
}
function orderedBase(p,run,j){
  if(!isTerm(j)||!j.term.baseId)return;
  const base=p.jobs.find(job=>job.op===j.op&&job.term.id===j.term.baseId&&run.entries.some(e=>e.job===job.id));
  return base&&!delivered(base)?base:undefined;
}
function waitsForBase(p,run,j){
  const parent=orderedBase(p,run,j);
  return parent?.op==='event'&&parent.term.leadDays!==p.materials.terms.find(t=>t.id===parent.term.id)?.leadDays;
}
function remainingPlan(p,run){
  const selected=new Set(run.entries.map(e=>e.job));
  return termPlan(p,todo(p).filter(j=>selected.has(j.id)));
}
// 除写手收到的内容外，另存同单上级交稿时的核对依据。
function savedParent(env,p,j){
  if(!isTerm(j)){
    const row=env.current(p).find(t=>t.id===j.placeId);
    return row&&[row.id,cleanFields(row)];
  }
  const row=p.materials?.terms.find(t=>t.id===j.materialId);
  if(!row)return;
  const {number,sliceNumber,...fields}=row;
  return fields;
}
function sameOrder(env,p,run,code,plan){
  if(run.owner!==p.id||p.run?.id!==run.id)return false;
  const entry=run.entries.find(e=>e.code===code);
  const j=p.jobs.find(t=>t.id===entry?.job);
  if(!j||delivered(j)||!sameDependencies(env,p,j,entry.afterBase?.stamp??entry.stamp))return false;
  for(const id of entry.requires||[]){
    const parent=p.jobs.find(t=>t.id===id);
    const stored=run.entries.find(e=>e.job===id)?.savedParent;
    if(!parent||stored&&!samePublicationContent(stored,savedParent(env,p,parent)))return false;
  }
  const original=run.inputs?.items?.find(item=>item.code===code);
  if(!original)return false;
  if(Object.hasOwn(run.inputs,'goal')&&run.inputs.goal!==(p.goal||''))return false;
  const background=run.inputs.parents?.find(row=>row.codes.includes(code));
  const base=entry.requires?null:orderedBase(p,run,j);
  const view=entry.requires?(plan||remainingPlan(p,run)).view:base?termPlan(p,[base]).view:p;
  const now=parentBackground(env,view,j,original);
  if(entry.requires&&Object.hasOwn(run.inputs,'parents')){
    if(!!background!==!!now||background&&['id','name','summary','body'].some(k=>background[k]!==now[k]))return false;
  }else if(background&&(!now||['id','name','summary','body'].some(k=>background[k]&&background[k]!==now[k])))return false;
  const {group,code:order,wave,...sent}=original;
  const current=onePacket(env,view,j);
  if(entry.afterBase)sent.existing=entry.afterBase.existing;
  // 旧发件未记录这些说明和资料卡名，原件中的栏目、内容与出处仍须逐项相符。
  for(const key of ['writerScope','categoryParent','instruction','venueId'])if(!Object.hasOwn(sent,key))delete current[key];
  current.sources.forEach((src,i)=>{if(!Object.hasOwn(sent.sources?.[i]||{},'cardName'))delete src.cardName;});
  return JSON.stringify(current)===JSON.stringify(sent);
}
function refreshEntry(env,p,entry,j,view){
  const inputs=p.run.inputs,{code}=entry;
  const i=inputs.items.findIndex(x=>x.code===code);
  const prior=inputs.items[i],{wave,group}=prior;
  const item=inputs.items[i]={...onePacket(env,view,j),code,wave,group};
  entry.path=item.path;entry.stamp=dependencies(env,p,j);
  // 旧单没有分馆，仍用当时核过的范围续发。
  if(!Object.hasOwn(prior,'venueId'))delete item.venueId;
  const parent=parentBackground(env,view,j,item);
  inputs.parents=inputs.parents.filter(row=>{
    row.codes=row.codes.filter(c=>c!==code);
    return row.codes.length;
  });
  if(!parent)return;
  const shared=inputs.parents.find(row=>['id','name','summary','body'].every(k=>row[k]===parent[k]));
  if(shared)shared.codes.push(code);
  else inputs.parents.push({...parent,codes:[code]});
}
function awaitingParent(p,entry){
  return entry.requires?.map(id=>p.jobs.find(j=>j.id===id)).find(j=>j&&!delivered(j));
}
function waitingReason(parent){
  return '待上级「'+parent.name+'」完成后继续';
}
export function prepareGroup(env,p,group){
  if(!active(p))return [];
  const run=p.run,plan=remainingPlan(p,run),codes=[];
  for(const code of group){
    const entry=run.entries.find(e=>e.code===code);
    if(!entry||entry.pending||run.committed.includes(code)||run.issues[code]||run.requested.includes(code))continue;
    const parent=awaitingParent(p,entry);
    if(parent){markIssue(p,code,waitingReason(parent));continue;}
    const j=p.jobs.find(t=>t.id===entry.job);
    if(!j||pendingRefs(j).length||!sameOrder(env,p,run,code,plan)){
      changedOrder(p,entry);continue;
    }
    refreshEntry(env,p,entry,j,plan.view);
    codes.push(code);
  }
  return codes;
}
function waitingBranches(p){
  for(const entry of p.run.entries){
    const parent=awaitingParent(p,entry);
    if(parent&&!p.run.requested.includes(entry.code))markIssue(p,entry.code,waitingReason(parent));
  }
}
export function receiptStatus(record,run,interrupted=''){
  const total=record.codes.length,{saved,kept,pending,rest}=receiptCounts(run,record.codes);
  const count=['已保存 '+saved+' / '+total+' 项',kept&&'已保留现稿 '+kept+' 项',pending&&'待审 '+pending+' 项'].filter(Boolean).join(' · ');
  return interrupted?interrupted+' · '+count:count+(rest?'，余项待核':'');
}
export function markIssue(p,code,reason){
  const run=p.run,entry=run.entries.find(e=>e.code===code);
  if(!entry||entry.pending||run.issues[code]||run.committed.includes(code))return;
  run.issues[code]=reason;
  log(p,entry.name+' · '+reason);
}
function changedOrder(p,entry,part){
  const reason=part?'派发后，内容、归属或随单资料有变化':'派发前已有改动，未发送';
  p.conflicts.push({runId:p.run.id,job:entry.job,name:entry.name,oldPath:entry.path,reason,time:now(),part});
  markIssue(p,entry.code,part?reason+'，来稿已留作比对':reason+'，待比对');
}
// HD-STUDIO-RECEIPT · 新稿直接收存，改写现稿留给作者过目。
export async function receiveOne(env,p,runId,part,editing){
  const run=p.run;
  if(!active(p)||run.owner!==p.id||run.id!==runId)return;
  const entry=run.entries.find(e=>e.code===part.code);
  if(!entry||entry.pending||run.committed.includes(part.code)||run.issues[part.code])return;
  const check=checkPart(run,entry,part);
  if(check.issue)return markIssue(p,part.code,check.issue);
  const j=p.jobs.find(t=>t.id===entry.job);
  if(!unchanged(env,p,run,part.code))return changedOrder(p,entry,part);
  if(beingEdited(j,editing))return markIssue(p,part.code,'来稿时这一项正在编辑。原稿已保留在回件里。');
  if(waitsForBase(p,run,j)){
    entry.waiting={baseId:j.term.baseId,part};
    return markIssue(p,part.code,'已收到，待同单活动主稿确认预热天数');
  }
  const parent=awaitingParent(p,entry);
  if(parent)return markIssue(p,part.code,waitingReason(parent));
  await storePart(env,p,j,part.code,check.fields,editing);
}
function checkPart(run,entry,part){
  if(part.name&&part.name!==entry.name)return {issue:'回件名称不符，请核对后续做'};
  const item=run.inputs.items.find(x=>x.code===part.code);
  if(part.missingLabel){
    const labels=item.wanted||['一句话介绍','常驻正文'];
    return {issue:'缺少「'+labels.join('：」「')+'：」栏名，请核对后续做'};
  }
  if(part.issue)return {issue:part.issue};
  if(isTerm(item)){
    if(part.termField!==termColumns[item.op]||!part.termBody?.trim()||part.body||part.sliceBody||part.summary)
      return {issue:'这项只收'+termColumns[item.op]+'，请核对回件。'};
    return {fields:{termBody:part.termBody.trim()}};
  }
  if(part.termField)return {issue:'地点工作单不能收取词条稿件。'};
  const expected=item.wanted||['一句话介绍','常驻正文'];
  const pairs=[['一句话介绍','summary'],['常驻正文','body'],['切片正文','sliceBody']];
  const fields={};
  for(const [label,key] of pairs){
    const text=part[key]?.trim();
    if(!expected.includes(label)){
      if(text&&text!==item[key])return {issue:'这项不填写'+label+'，来稿未写入'};
    }else if(!text)return {issue:'缺少「'+label+'：」栏名，请核对后续做'};
    else fields[key]=text;
  }
  return {fields};
}
function affectedJobs(env,p,j){
  const run=p.run,linked=new Set([j.id]),followers=[];
  const sequence=new Map(run.inputs.items.map(item=>[item.code,item.wave||0]));
  const sorted=[...run.entries].sort((a,b)=>sequence.get(a.code)-sequence.get(b.code));
  let before;
  for(const entry of sorted){
    if(entry.job===j.id||run.committed.includes(entry.code))continue;
    const child=p.jobs.find(t=>t.id===entry.job);
    if(!child)continue;
    const applies=entry.requires?entry.requires.some(id=>linked.has(id)):orderedBase(p,run,child)===j;
    if(!applies)continue;
    linked.add(entry.job);
    before??=remainingPlan(p,run);
    if(sameOrder(env,p,run,entry.code,before))followers.push({entry,child});
    else if(entry.waiting)followers.push({entry});
  }
  return followers;
}
export {awaitingReview,acknowledgeReceipts} from './review-inbox.mjs';

export function reviewQueue(p,env){
  return pendingRows(p).map(({run,entry,job})=>{
    const {code,name,path,pending}=entry;
    const current=job&&env?savedColumns(env,p,job):null;
    const changed=!!env&&(!current||!sameOrder(env,{...p,run},run,code));
    return {runId:run.id,code,job:entry.job,name,path,fields:pending.fields,current,changed};
  });
}
export function leadReceipts(p,env){
  const pending=new Map();
  for(const {job,runId,code,fields,changed} of reviewQueue(p,env)){
    if(!changed)pending.set(job,{runId,code,fields});
  }
  return {fresh:freshJobs(p,env),pending};
}
export async function reviewDecision(env,p,runId,code,decision,editing){
  const row=pendingRows(p).find(x=>x.run.id===runId&&x.entry.code===code);
  if(!row||!['accept','keep'].includes(decision))throw Error('这份回稿已经处理过，或不属于本单。');
  const {run,entry,job}=row;
  if(!job||delivered(job)||run.owner!==p.id)throw Error('原工作项已变化，请核对工程进度。');
  if(beingEdited(job,editing))throw Error('请先保存或退出正在编辑的内容。');
  const original=p.run;
  // 在本次保存的独立副本内处理原单，结束时仍显示作者正在做的那张单。
  p.run=run;
  try{
    if(decision==='accept'){
      if(!sameOrder(env,p,run,code))throw Error('等待审稿时，现稿、归属或本项要求已有变化。请保留现稿，再按需要重新交办。');
      validateJob(env,p,job);
    }
    const records=(p.outgoing||[]).filter(r=>r.runId===run.id&&r.codes?.includes(code));
    const previous=records.map(r=>receiptStatus(r,run));
    await storePart(env,p,job,code,entry.pending.fields,editing,decision);
    records.forEach((r,i)=>{
      const end=receiptStatus(r,run);
      r.status=r.status?.endsWith(previous[i])?r.status.slice(0,-previous[i].length)+end:end;
    });
    if(!active(p)&&run.entries.every(e=>!todo(p).some(t=>t.id===e.job))){
      run.state='done';run.partial='';
    }
  }finally{p.run=original;}
}

async function storePart(env,p,j,code,fields,editing,decision=''){
  const run=p.run,entry=run.entries.find(e=>e.code===code);
  const diff=changesFor(env,p,j,fields);
  if(diff.review&&!decision){
    entry.pending={fields:diff.fields};
    log(p,'已收到改稿，等作者过目 · '+j.name);
    return;
  }
  const followers=affectedJobs(env,p,j);
  if(pendingRefs(j).length)throw Error('请先完成「'+j.name+'」关联的上级。');
  if(decision==='keep'){
    if(isTerm(j))j.materialId=j.term.id;
    else{
      j.placeId=j.targetId;
      if(isSlice(j))j.savedSliceId=j.sliceId;
    }
  }else if(isTerm(j)){
    validTerm(p,j,env);
    const saved=await saveMaterial(p,{...j.term,body:fields.termBody},env);
    if(!saved?.id||!p.materials.terms.some(t=>t.id===saved.id&&t.body===fields.termBody))throw Error('请核对「'+j.name+'」的词条回件。');
    j.materialId=saved.id;
    if(j.op==='category')j.term.typeId=saved.typeId;
    resolveJob(p,j,saved.typeId||saved.id);
  }else{
    const api=await env.session(p);
    let id;
    if(isSlice(j)){
      const saved=await api.saveSlice({...j,body:fields.sliceBody});
      id=j.targetId;j.savedSliceId=saved;
    }else if(j.op==='edit')id=await api.fillPlace(j.targetId,fields);
    else id=await api.save({...cleanFields(j),...fields});
    const checked=await api.verify();
    const location=checked.places.find(r=>r.id===id);
    if(!location||fields.body&&location.body!==fields.body||fields.summary&&location.summary!==fields.summary
      ||isSlice(j)&&!location.exclusiveEntries?.some(s=>s.id===j.savedSliceId&&s.body===fields.sliceBody))throw Error('本体未能读回「'+j.name+'」的完整内容。');
    j.placeId=id;
    if(!j.op||j.op==='place')resolveJob(p,j,id);
  }
  j.method=decision==='keep'?'keep':'model';j.version++;
  if(decision){entry.decision=decision;delete entry.pending;}
  if(j.method!=='keep'&&Object.keys(diff.fields).length){
    (p.freshReceipts??=[]).push({job:j.id,fields:diff.fields});
  }
  run.committed.push(code);
  log(p,(decision==='keep'?'已保留现稿':decision==='accept'?'已采用改稿':'已收存')+' · '+workLabel(j)+' · '+j.name);
  if(!followers.length)return;
  run.entries.find(e=>e.code===code).savedParent=structuredClone(savedParent(env,p,j));
  const {view}=remainingPlan(p,run);
  for(const {entry,child} of followers){
    if(!child)continue;
    // 已发出的旧稿只更新核对依据。尚未发送的后续组才改用新稿。
    if(entry.requires&&!run.requested.includes(entry.code)&&!entry.waiting)refreshEntry(env,p,entry,child,view);
    else if(isTerm(child))entry.afterBase={stamp:dependencies(env,p,child),existing:termItem(p,child).existing};
  }
  for(const {entry,child} of followers){
    if(!entry.waiting||awaitingParent(p,entry))continue;
    const {part}=entry.waiting;
    delete entry.waiting;
    delete run.issues[entry.code];
    // 旧单提前交来的预热片是按候选会期写的。保留母稿时不把它套到原会期上。
    if(!child||decision==='keep'&&child.term?.baseId===j.term?.id){changedOrder(p,entry,part);continue;}
    if(beingEdited(child,editing)){
      markIssue(p,entry.code,'来稿时这一项正在编辑。原稿已保留在回件里。');
      continue;
    }
    const receipts=(p.outgoing||[]).filter(r=>r.runId===run.id&&r.codes?.includes(entry.code)&&r.status===receiptStatus(r,run));
    await storePart(env,p,child,entry.code,{termBody:part.termBody.trim()},editing);
    for(const r of receipts)r.status=receiptStatus(r,run);
  }
}
// HD-STUDIO-RECHECK · 根据本次原序号重新收存，只接收未落稿且未改动的项目。
export function recheckParts(env,p,record,parsed,onlyCode){
  const run=p.run;
  if(!run||active(p)||!isWriter(record?.role)||!record.codes?.length||record.runId!==run.id||run.owner!==p.id)return [];
  const available=[];
  for(const entry of run.entries){
    const {code}=entry;
    if(onlyCode&&onlyCode!==code)continue;
    if(entry.pending||!record.codes.includes(code)||run.committed.includes(code)||!run.requested.includes(code))continue;
    if(!run.issues[code]&&run.state!=='paused')continue;
    if(p.conflicts.some(c=>c.job===entry.job&&c.runId===run.id))continue;
    const matches=parsed.complete.filter(part=>part.code===code);
    if(matches.length!==1||parsed.partial===code||!sameOrder(env,p,run,code))continue;
    if(awaitingParent(p,entry)||waitsForBase(p,run,p.jobs.find(t=>t.id===entry.job)))continue;
    const check=checkPart(run,entry,matches[0]);
    if(!check.issue)available.push({entry,fields:check.fields});
  }
  return available;
}
export async function acceptRechecked(env,p,record,parsed,code,editing){
  const item=recheckParts(env,p,record,parsed,code)[0];
  if(!item)throw Error('这项内容已保存或已变化，请重新核对工作单。');
  const run=p.run,j=p.jobs.find(t=>t.id===item.entry.job);
  validateJob(env,p,j);
  if(beingEdited(j,editing))throw Error('请先保存或退出这一项的编辑，再核对原稿。');
  await storePart(env,p,j,code,item.fields,editing);
  (record.rechecks??=[]).push({at:now(),code,name:j.name,previous:record.status,reason:run.issues[code]||run.pauseReason});
  delete run.issues[code];
  if(run.partial===code)run.partial='';
  if(!item.entry.pending)log(p,'从原回件补收 · '+j.name+'，未重新请求写手。');
  if(!run.entries.some(e=>todo(p).some(t=>t.id===e.job))){
    run.state='done';run.partial='';
    log(p,'本单全部完成。');
  }
}
export function finish(p){
  if(!active(p))return;
  const run=p.run;
  const n=run.entries.filter(e=>todo(p).some(j=>j.id===e.job)).length;
  waitingBranches(p);
  run.state=n?'partial':'done';run.ended=now();run.partial='';
  const pending=run.entries.filter(e=>e.pending).length;
  log(p,pending?'本单有 '+pending+' 项回稿待审'+(n>pending?'，另有 '+(n-pending)+' 项未完成':'')+'。':n?'本单还有 '+n+' 项未收齐，请查看工程进度。':'本单全部完成。');
}
