import {samePublicationContent} from '../../src/portable-components.js';
import {exclusiveEntryConditionText,sameExclusiveEntryContent} from '../../src/place-exclusive-entries.js';
import {validateConditions} from '../../src/material-conditions.js';
import {freshId,authorForCreation,newNumbers,workKey} from './identity.mjs';
// HD-STUDIO-LEDGER · 每次提交只落一个工程，地点与本次收稿状态共同保存。
import {projectClocks} from './calendars.mjs';
import {termPlan,isTerm,isWriter,termNames,writerRole,termItem,termLocation,termColumns,validTerm,termStamp,delivered,beingEdited} from './term-work.mjs';
import {saveMaterial} from './materials.mjs';
export const ns='huodian-studio:drafts:1';
const uid=freshId;
const now=()=>Date.now();
export const todo=p=>p.jobs.filter(t=>!delivered(t));
// HD-ORDER-REVISION · 只记录作者改动字段的先后，原话不拆分、不推断数量。
const retiredRequests=new Set(['只写每项列出的待填栏。需要核实的关键信息单独说明。',
  '按已确认的归属和资料，逐处写一句话介绍和常驻正文。只写稳定的地点设定，资料不足的地方单独列出。']);
export const authorRequest=value=>retiredRequests.has(value)?'':value??'';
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
export function updateOrder(p,orderId,value){
  for(const j of todo(p)){
    if(j.orderId!==orderId||value===authorRequest(j.request??p.instruction))continue;
    j.request=value;
    reviseFields(j,['request']);
  }
}
export function previewOrderRequest(inputs,value){
  if(inputs.instruction!==value)for(const item of inputs.items)reviseFields(item,['request']);
  inputs.instruction=value;
}
// HD-STUDIO-QUEUE · 续做只取上一单的未收项。暂不派和新添的地点仍留在树里。
export function nextBatch(p){
  const remaining=todo(p).filter(j=>!j.held);
  const previous=new Set(p.run?.entries.map(e=>e.job));
  const missing=remaining.filter(j=>previous.has(j.id));
  const pool=missing.length?missing:remaining;
  const jobs=pool.filter(j=>j.orderId===pool[0].orderId&&j.request===pool[0].request);
  return {jobs,resume:missing.length>0,instruction:authorRequest(jobs[0]?.request??p.instruction)};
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
export function reference(title,text,scope='lead'){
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
  return p.notes.filter(n=>n.status==='decision' && accompanies(n.scope,j.id)).map(n=>n.text);
}
export function referenceCard(origin){
  if(origin?.kind!=='card')return {};
  const cardName=origin.cardName||(origin.source&&globalThis.parent?.huodianStudio?.cardNameForSource?.(origin.source));
  return cardName?{cardName}:{};
}
const sourceText=r=>({title:r.title,text:r.text,...(r.origin?{book:r.origin.book,uid:r.origin.uid,
  ...referenceCard(r.origin),
  modified:r.origin.sourceText!==undefined&&(r.text!==r.origin.sourceText||r.title!==r.origin.sourceTitle)}:{})});
export function visibleScope(env,p,scope){
  if(scope==='all')return '统筹与全部工作';
  if(!scope||scope==='lead')return '仅统筹';
  const jobs=p.jobs.filter(j=>accompanies(scope,j.id));
  const names=jobs.map(j=>isTerm(j)?[...termLocation(p,j.term),j.name].join(' / '):isSlice(j)?[...pathOf(env,p,j.targetId),'专属切片',j.name].join(' / '):j.placeId?pathOf(env,p,j.placeId).join(' / '):[...pathOf(env,p,j.parentId),j.name].join(' / '));
  return names.length?'统筹，另随 '+names.join('、'):'仅统筹';
}
export const accompanies=(scope,id)=>scope==='all'||String(scope||'').split(' ').includes(id);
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
  const type=env.typeById.get(row.typeId);
  if(type)return type.name;
  if(row.typeId?.startsWith('board-admin:'))return row.displayType||row.type||'地域与行政容器';
  const hint=row.hint||p.jobs.find(j=>j.placeId===row.id&&!isSlice(j))?.hint;
  return hint?'未分类 · 建议「'+hint+'」':'未分类';
}
export const isSlice=job=>job?.op==='slice'||job?.op==='editSlice';
export const opLabels={place:'新建地点',edit:'补写地点',slice:'添加专属切片',editSlice:'修改专属切片'};
export const workLabel=job=>isTerm(job)?termNames[job.op]:opLabels[job.op||'place']||'请核对操作';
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
  const existing=piece?[target?.summary,target?.body,old?.body&&'原切片\n'+old.body].filter(Boolean).join('\n'):'';
  const wanted=piece?['切片正文']:[!summary.trim()&&'一句话介绍',j.level!=='pass'&&!body.trim()&&'常驻正文'].filter(Boolean);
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
  return {...itemDetails(env,p,j,clocks),...(j.revisions?{revisions:[...j.revisions]}:{}),facts:workFacts(p,j),sources:workSources(p,j)};
}
export function validateJob(env,p,j){
  if(isTerm(j))return validTerm(p,j);
  if(p.amends&&(!j.op||j.op==='place'))throw Error('增补只能改原地点和增改专属切片。要新建地点，请用「整套改编」。');
  if(!opLabels[j.op||'place'])throw Error('这项工作还没有对应的写入位置。');
  const details=itemDetails(env,p,j);
  if(!j.name?.trim())throw Error('请补上名称。');
  if(!details.wanted.length)throw Error('「'+j.name+'」已经写齐。如需手改，请打开原地点。');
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
function parentBackground(env,p,j,places=env.current(p)){
  if(isTerm(j)||isSlice(j))return;
  const id=j.op==='edit'?places.find(t=>t.id===j.targetId)?.parentId:j.parentId;
  if(!id)return;
  const parent=places.find(t=>t.id===id)||env.basePlace(id);
  if(!parent||parent.isAdministrative||!parent.summary&&!parent.body)return;
  return {id,name:parent.name,summary:parent.summary||'',body:parent.body||''};
}
export function packet(env,p,jobs=nextBatch(p).jobs){
  const clocks=projectClocks(p),{view}=termPlan(p,jobs);
  const items=jobs.map((j,i)=>({...onePacket(env,view,j,clocks),code:idTag(i)}));
  // 派发时留存作者构想和直属上级的背景。专属片和词条已有各自的所属原稿。
  const places=env.current(p),parents=new Map();
  for(const [i,job] of jobs.entries()){
    const parent=parentBackground(env,p,job,places);
    if(!parent)continue;
    if(!parents.has(parent.id))parents.set(parent.id,{...parent,codes:[]});
    parents.get(parent.id).codes.push(items[i].code);
  }
  const groups=new Map();
  for(const item of items){
    const key=JSON.stringify([writerRole(item),isSlice(item),item.level,item.realmId,item.realm,item.facts,item.sources]);
    if(!groups.has(key))groups.set(key,[]);
    const codes=groups.get(key);
    codes.push(item.code);item.group=[...groups.values()].indexOf(codes)+1;
  }
  // HD-STUDIO-CONFIRMED-CONDITIONS · 按这次确认的单子逐项回填。旧回件仍按派发时的格式补收。
  const confirmations={};
  for(const item of items){
    if(item.op==='category'||!isSlice(item)&&!isTerm(item))continue;
    const label=isSlice(item)?'场内词':'激活词';
    confirmations[item.code]={[label]:[...(item.keywords||[])],适用条件:item.conditionLabel||'不限'};
  }
  return {goal:p.goal||'',parents:[...parents.values()],instruction:authorRequest(jobs[0]?.request??p.instruction),items,confirmations,groups:[...groups.values()]};
}
export const sharedDiscussion=p=>p.notes.filter(n=>n.status==='memo'||n.status==='lead'||n.status==='question'&&!n.failed&&!n.pending);
export function coordinator(env,p,display=n=>n.displayText??n.text){
  return {title:p.title,goal:p.goal,location:pathOf(env,p,p.parent),
    built:env.current(p).map(r=>pathOf(env,p,r.id)),
    proposed:todo(p).map(j=>[...(isTerm(j)?termLocation(p,j.term):pathOf(env,p,j.parentId)),j.name]),
    decisions:p.notes.filter(n=>n.status==='decision').map(n=>visibleScope(env,p,n.scope)+'　'+n.text),
    notes:sharedDiscussion(p).map(n=>{
      if(n.status!=='lead')return n.text;
      const decision=n.confirmed&&p.notes.find(t=>t.id===n.confirmed);
      const open=decision?(decision.status==='decision'?decision.open??n.open:''):n.open;
      return (decision?(decision.status==='decision'?'本次总结已核对':'这次拍板已撤回'):'统筹 · '+display(n))+(open?'\n留待讨论 · '+open:'');
    }),
    refs:p.refs.filter(r=>r.selected).map(r=>({...sourceText(r),scope:visibleScope(env,p,r.scope)}))};
}
export function log(p,text){
  p.events.push({at:now(),text});
}
export function archive(p){
  if(!p.run)return;
  p.history.push(p.run); p.run=null;
}
export async function projectSeed({title,goal='',parent='',anchor='',otherSites=[],sample=false,fiction=false,boardName='',existingBoard},list=[]){
  const creator=await authorForCreation(list);
  const {id,workId}=newNumbers(list,creator.id);
  const p={id,authorId:creator.id,authorName:creator.name,workId,mapId:fiction?'board-'+workId:'japan',title:title.trim()||'未命名工程',goal:goal.trim(),anchor,parent,otherSites,
    sample,at:now(),version:0,files:{},notes:[],jobs:[],refs:[],events:[],history:[],run:null,conflicts:[],
    instruction:''};
  if(existingBoard && existingBoard.id!=='japan'){
    Object.assign(p,{existingBoard:true,mapId:existingBoard.id,boardName:existingBoard.name,parent:null,anchor:'',otherSites:[]});
  }else if(fiction){
    Object.assign(p,{boardName:boardName.trim()||title.trim()||'未命名板块',parent:null,anchor:'',otherSites:[]});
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
  const api=await env.session(p);
  const saved=await api.save({...cleanFields(fields),id});
  await api.verify();
  if(j){j.placeId=saved;j.version++;j.method='hand';}
  log(p,(id?'手改 · ':'手动建立 · ')+fields.name);
  return saved;
}

function dependencies(env,p,j){
  if(isTerm(j))return JSON.stringify([p.mapId,j.request??p.instruction,j.held||false,j.id,j.version,termStamp(p,j)]);
  const chain=[];
  let at=j.parentId;
  const rows=env.current(p);
  while(at && !chain.includes(at)){
    chain.push(at);at=rows.find(r=>r.id===at)?.parentId;
  }
  const target=j.targetId&&rows.find(r=>r.id===j.targetId);
  const subject=target&&[target.name,target.parentId,target.body,target.summary,
    j.sliceId?target.exclusiveEntries?.find(e=>e.id===j.sliceId):null];
  return JSON.stringify([p.mapId,j.request??p.instruction,j.held||false,newStamp(p,j),chain,subject]);
}
export function checkAssignment(env,p,jobs,plan=termPlan(p,jobs)){
  const attached=new Map(),types=new Set(),edits=new Set();
  for(const job of jobs){
    validateJob(env,plan.view,job);
    if(!isTerm(job))continue;
    const t=job.term;
    if(t.id&&edits.has(t.id))throw Error('「'+job.name+'」原稿在本单出现两次，请只选一份。');
    if(t.id)edits.add(t.id);
    if(t.kind!=='category')continue;
    const ref=t.typeId||t.layer+'/'+t.typeName.normalize('NFKC');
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
  checkAssignment(env,p,jobs);
  archive(p);
  const inputs=packet(env,p,jobs);
  p.run={id:uid(),owner:p.id,started:now(),mode,profile,state:'running',inputs,
    entries:jobs.map((j,i)=>({job:j.id,code:idTag(i),name:j.name,stamp:dependencies(env,p,j),path:inputs.items[i].path})),
    committed:[],requested:[],issues:{},partial:'',ended:0};
  log(p,'确认派发 · '+jobs.length+' 项，按资料分 '+inputs.groups.length+' 次交给 '+profile);
}
export function stop(p,reason='已暂停',partial=''){
  if(!active(p))return;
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
function sameOrder(env,p,run,code){
  if(run.owner!==p.id||p.run?.id!==run.id)return false;
  const entry=run.entries.find(e=>e.code===code);
  const j=p.jobs.find(t=>t.id===entry?.job);
  if(!j||delivered(j)||!sameDependencies(env,p,j,entry.afterBase?.stamp??entry.stamp))return false;
  const original=run.inputs?.items?.find(item=>item.code===code);
  if(!original)return false;
  if(Object.hasOwn(run.inputs,'goal')&&run.inputs.goal!==(p.goal||''))return false;
  const background=run.inputs.parents?.find(row=>row.codes.includes(code));
  if(background){
    const now=parentBackground(env,p,j);
    // 只核对派发时已给的内容。同批补齐的空栏不影响其他回件。
    if(!now||['id','name','summary','body'].some(key=>background[key]&&background[key]!==now[key]))return false;
  }
  const {group,code:order,...sent}=original;
  const base=orderedBase(p,run,j);
  const current=onePacket(env,base?termPlan(p,[base]).view:p,j);
  if(entry.afterBase)sent.existing=entry.afterBase.existing;
  // 旧发件没有记录卡名。只忽略在核对时新找回的名字，仍逐条比对出处、编号和原文。
  current.sources.forEach((src,i)=>{if(!Object.hasOwn(sent.sources?.[i]||{},'cardName'))delete src.cardName;});
  return JSON.stringify(current)===JSON.stringify(sent);
}
export function receiptStatus(record,run,interrupted=''){
  const total=record.codes.length,saved=record.codes.filter(c=>run.committed.includes(c)).length;
  const count='已保存 '+saved+' / '+total+' 项';
  return interrupted?interrupted+' · '+count:count+(saved<total?'，余项待核':'');
}
export function markIssue(p,code,reason){
  const run=p.run,entry=run.entries.find(e=>e.code===code);
  if(!entry||run.issues[code]||run.committed.includes(code))return;
  run.issues[code]=reason;
  log(p,entry.name+' · '+reason);
}
function changedOrder(p,entry,part){
  const reason='派发后，内容、归属或随单资料有变化';
  p.conflicts.push({runId:p.run.id,job:entry.job,name:entry.name,oldPath:entry.path,reason,time:now(),part});
  markIssue(p,entry.code,reason+'，来稿已留作比对');
}
// HD-STUDIO-RECEIPT · 到齐一项就用本体的规则保存。已手改的稿件仅作对照。
export async function receiveOne(env,p,runId,part,editing){
  const run=p.run;
  if(!active(p)||run.owner!==p.id||run.id!==runId)return;
  const entry=run.entries.find(e=>e.code===part.code);
  if(!entry||run.committed.includes(part.code)||run.issues[part.code])return;
  const check=checkPart(run,entry,part);
  if(check.issue)return markIssue(p,part.code,check.issue);
  const j=p.jobs.find(t=>t.id===entry.job);
  if(!unchanged(env,p,run,part.code))return changedOrder(p,entry,part);
  if(beingEdited(j,editing))return markIssue(p,part.code,'来稿时这一项正在编辑。原稿已保留在回件里。');
  if(waitsForBase(p,run,j)){
    entry.waiting={baseId:j.term.baseId,part};
    return markIssue(p,part.code,'已收到，待同单活动主稿确认预热天数');
  }
  await storePart(env,p,j,part.code,check.fields,editing);
}
function checkConfirmation(expected,raw){
  if(!expected)return raw==null?'':'工作单没有要求回填条件，请核对回件';
  if(!raw)return '漏填确认条件，请按工作单续做';
  let value;
  try{value=JSON.parse(raw);}catch{return '确认条件格式有误，请按工作单续做';}
  // 先去掉包括时刻在内的字符串，再数栏位，避免重复同名键被最后一个值盖过。
  const count=raw.replace(/"(?:\\.|[^"\\])*"/gu,'').match(/:/g)?.length;
  if(!value||typeof value!=='object'||count!==Object.keys(expected).length||
      Object.keys(expected).some(key=>JSON.stringify(value[key])!==JSON.stringify(expected[key])))
    return '回填条件与确认的工作单不一致，原条件已保留';
  return '';
}
function checkPart(run,entry,part){
  if(part.name&&part.name!==entry.name)return {issue:'回件名称不符，请核对后续做'};
  if(part.issue)return {issue:part.issue};
  const item=run.inputs.items.find(x=>x.code===part.code);
  const mismatch=checkConfirmation(item.op==='category'?null:run.inputs.confirmations?.[part.code],part.confirmation);
  if(mismatch)return {issue:mismatch};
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
    }else if(!text)return {issue:'未收到'+label};
    else fields[key]=text;
  }
  return {fields};
}
async function storePart(env,p,j,code,fields,editing){
  if(isTerm(j)){
    validTerm(p,j);
    // HD-TERM-RECEIPT · 仅更新本次母稿成功写入前仍与发件相符的附片核对依据。原发件不动。
    const run=p.run,followers=[];
    if(j.term.id&&!j.term.baseId&&j.op!=='category'){
      for(const entry of run.entries){
        const child=p.jobs.find(t=>t.id===entry.job);
        if(child?.op===j.op&&child.term.baseId===j.term.id&&sameOrder(env,p,run,entry.code))
          followers.push({entry,child});
        else if(entry.waiting?.baseId===j.term.id)followers.push({entry});
      }
    }
    const saved=await saveMaterial(p,{...j.term,body:fields.termBody});
    if(!saved?.id||!p.materials.terms.some(t=>t.id===saved.id&&t.body===fields.termBody))throw Error('请核对「'+j.name+'」的词条回件。');
    j.materialId=saved.id;j.method='model';j.version++;
    p.run.committed.push(code);
    log(p,'已收存 · '+workLabel(j)+' · '+j.name);
    for(const {entry,child} of followers){
      if(child)entry.afterBase={stamp:dependencies(env,p,child),existing:termItem(p,child).existing};
      if(!entry.waiting)continue;
      const {part}=entry.waiting;
      delete entry.waiting;
      delete run.issues[entry.code];
      if(!child){changedOrder(p,entry,part);continue;}
      if(beingEdited(child,editing)){
        markIssue(p,entry.code,'来稿时这一项正在编辑。原稿已保留在回件里。');
        continue;
      }
      // 仅联动先已结算的正常回执。中断、报错和原始回复保留原状。
      const receipts=(p.outgoing||[]).filter(r=>r.runId===run.id&&r.codes?.includes(entry.code)&&r.status===receiptStatus(r,run));
      await storePart(env,p,child,entry.code,{termBody:part.termBody.trim()},editing);
      for(const r of receipts)r.status=receiptStatus(r,run);
    }
    return;
  }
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
  j.placeId=id;j.method='model';j.version++;
  p.run.committed.push(code);
  log(p,'已收存 · '+workLabel(j)+' · '+j.name);
}
// HD-STUDIO-RECHECK · 根据本次原序号重新收存，只接收未落稿且未改动的项目。
export function recheckParts(env,p,record,parsed,onlyCode){
  const run=p.run;
  if(!run||active(p)||!isWriter(record?.role)||!record.codes?.length||record.runId!==run.id||run.owner!==p.id)return [];
  const available=[];
  for(const entry of run.entries){
    const {code}=entry;
    if(onlyCode&&onlyCode!==code)continue;
    if(!record.codes.includes(code)||!run.issues[code]||run.committed.includes(code)||!run.requested.includes(code))continue;
    if(p.conflicts.some(c=>c.job===entry.job&&c.runId===run.id))continue;
    const matches=parsed.complete.filter(part=>part.code===code);
    if(matches.length!==1||parsed.partial===code||!sameOrder(env,p,run,code))continue;
    if(waitsForBase(p,run,p.jobs.find(t=>t.id===entry.job)))continue;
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
  (record.rechecks??=[]).push({at:now(),code,name:j.name,previous:record.status,reason:run.issues[code]});
  delete run.issues[code];
  if(run.partial===code)run.partial='';
  log(p,'从原回件补收 · '+j.name+'，未重新请求写手。');
  if(!run.entries.some(e=>todo(p).some(t=>t.id===e.job))){
    run.state='done';run.partial='';
    log(p,'本单全部完成。');
  }
}
export function finish(p){
  if(!active(p))return;
  const run=p.run;
  const n=run.entries.filter(e=>todo(p).some(j=>j.id===e.job)).length;
  run.state=n?'partial':'done';run.ended=now();run.partial='';
  log(p,n?'本单还有 '+n+' 项未收齐，请查看工程进度。':'本单全部完成。');
}
