// HD-STUDIO-HISTORY · 按原问题与回件配对，只有完整新答落库才换下原稿。
export function exchange(p,id){
  const q=p.notes.find(n=>n.id===id&&n.status==='question');
  if(!q)return {lock:'这条提问已变化'};
  const hits=p.notes.filter(n=>n.status==='lead'&&(n.questionId?n.questionId===id:q.receipt&&n.receipt===q.receipt));
  const a=hits[0];
  let lock='',linked=false;
  if(q.pending)lock='正在接收';
  else if(hits.length>1||(!a&&!q.failed)||(!a?.questionId&&q.receipt&&p.notes.some(n=>n!==q&&n.status==='question'&&n.receipt===q.receipt)))lock='未能对应原回件';
  else if(a?.confirmed||a&&p.notes.some(n=>n.from===a.id)){lock='已关联拍板';linked=true;}
  else if(a&&(a.queued||a.added?.length||p.jobs?.some(j=>j.adviceId===a.id))){lock='已关联工作单';linked=true;}
  return {q,a,lock,linked};
}
export function editable(p,id,keep=false){
  const turn=exchange(p,id);
  if(turn.lock&&!(keep&&turn.linked))throw Error(turn.lock+'，保留原讨论。');
  return turn;
}
function syncLookups(p){
  if(!p.lookups?.length)return;
  const read=new Set(p.notes.flatMap(n=>n.readings||[]).map(r=>r.查询));
  p.lookups=p.lookups.filter(t=>read.has(t.result.查询));
}
export function beforeQuestion(p,id,keep=false){
  const {q}=editable(p,id,keep);
  const at=p.notes.indexOf(q);
  const snapshot={...p,notes:p.notes.filter((n,i)=>i<at||n.status==='decision'||n.status==='retired')};
  syncLookups(snapshot);
  return snapshot;
}
export function removeExchange(p,id){
  const {q,a}=editable(p,id);
  p.notes=p.notes.filter(n=>n!==q&&n!==a);
  syncLookups(p);
}
export function addRevisit(p,id,follow,entry){
  const {q,a}=editable(p,id,true);
  delete q.change;
  let index=p.notes.indexOf(a)+1;
  if(p.notes[index]?.from===a.id)index++;
  p.notes.splice(index,0,{...follow,receipt:entry.receipt,follows:id},entry);
}
export function replaceAnswer(p,id,question,entry){
  const {q,a}=editable(p,id);
  if(a){
    (q.versions??=[]).push({time:q.time,question:q.text,answer:a.displayText??a.text,receipt:a.receipt});
    p.notes[p.notes.indexOf(a)]=entry;
  }else p.notes.splice(p.notes.indexOf(q)+1,0,entry);
  Object.assign(q,{text:question,time:entry.time,receipt:entry.receipt});
  delete q.failed;
  delete q.change;
  syncLookups(p);
}
export function stopQuestion(q,reason){
  if(q.change){
    delete q.change.pending;
    q.change.failed=reason;
  }else{
    delete q.pending;
    q.failed=reason;
  }
}
