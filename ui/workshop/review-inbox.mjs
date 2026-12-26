// HD-REVISION-INBOX · 待审回件随原工作单存放，已确认的稿件才进工程。
import {isTerm,delivered} from './term-work.mjs';
import {orderPlan} from './order-plan.mjs';

export function pendingRows(p){
  const rows=[];
  for(const run of [...(p.history||[]),p.run]){
    for(const entry of run?.entries||[])if(entry.pending){
      const job=p.jobs.find(j=>j.id===entry.job);
      rows.push({run,entry,job});
    }
  }
  return rows;
}
export const awaitingReview=p=>new Set(pendingRows(p).map(({entry})=>entry.job));

function target(j){
  if(isTerm(j))return j.term?.id&&'term:'+j.term.id;
  if(j.op==='edit')return 'place:'+j.targetId;
  if(j.op==='editSlice')return 'slice:'+j.targetId+'/'+j.sliceId;
}
export function reviewBlockers(p){
  const blocked=awaitingReview(p);
  if(!blocked.size)return blocked;
  const open=p.jobs.filter(j=>!delivered(j));
  const taken=new Set(open.filter(j=>blocked.has(j.id)).map(target).filter(Boolean));
  const {parents,wave}=orderPlan(p,open);
  for(const j of open.sort((a,b)=>wave.get(a.id)-wave.get(b.id))){
    if(taken.has(target(j))||parents.get(j.id)?.some(t=>blocked.has(t.id)))blocked.add(j.id);
  }
  return blocked;
}
export function savedColumns(env,p,j){
  if(isTerm(j)){
    const row=p.materials?.terms?.find(t=>t.id===(j.materialId||j.term.id));
    return row?{termBody:row.body||''}:null;
  }
  if(j.op==='slice'||j.op==='editSlice'){
    const place=env.current(p).find(r=>r.id===(j.placeId||j.targetId));
    const row=place?.exclusiveEntries?.find(t=>t.id===(j.savedSliceId||j.sliceId));
    return row?{sliceBody:row.body||''}:null;
  }
  const row=env.current(p).find(r=>r.id===(j.placeId||j.targetId));
  return row?{summary:row.summary||'',body:row.body||''}:null;
}
export function changesFor(env,p,j,fields){
  const old=target(j)&&savedColumns(env,p,j);
  const changed=Object.entries(fields).filter(([key,value])=>!old||old[key]!==value);
  return {fields:Object.fromEntries(changed),review:!!old&&changed.some(([key])=>old[key]?.trim())};
}
export function freshJobs(p,env){
  const fresh=new Set();
  for(const row of p.freshReceipts||[]){
    const j=p.jobs.find(item=>item.id===row.job);
    if(!j||!delivered(j))continue;
    const saved=env&&savedColumns(env,p,j);
    if(!env||Object.entries(row.fields).every(([key,value])=>saved?.[key]===value))fresh.add(j.id);
  }
  return fresh;
}
export function acknowledgeReceipts(p,snapshot){
  if(!p.freshReceipts?.length)return;
  const shown=new Set((snapshot.freshReceipts||[]).map(r=>r.job));
  p.freshReceipts=p.freshReceipts.filter(r=>!shown.has(r.job));
}
export function disposition(run,code){
  const entry=run?.entries?.find(e=>e.code===code);
  if(entry?.pending)return '待审回稿';
  if(entry?.decision==='keep')return '已保留现稿';
  if(entry?.decision==='accept')return '已采用改稿';
  return run?.committed?.includes(code)?'已收存':'';
}
export function receiptCounts(run,codes){
  const entries=run?.entries||[];
  const saved=codes.filter(c=>run.committed.includes(c)).length;
  const kept=entries.filter(e=>e.decision==='keep'&&codes.includes(e.code)).length;
  const pending=entries.filter(e=>e.pending&&codes.includes(e.code)).length;
  return {saved:saved-kept,kept,pending,rest:codes.length-saved-pending};
}
