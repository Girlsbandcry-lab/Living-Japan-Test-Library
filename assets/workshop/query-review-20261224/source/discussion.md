# 重发、旧版与保留记录

[查阅机制](../mechanism.md)　[复审入口](../README.md)

取自本机 v20261224.4 的 `ui/workshop/discussion.mjs`。以下是供审阅的文字副本，行号按当日安装文件。只包含程序定义，不含运行时的个人设置。

## 第 1 至 100 行

~~~~text
// HD-STUDIO-OPENING-EXAMPLE · 只填入可改的示例，不替作者决定讨论方式。
export function openingExample(p,draft){
  if(draft.trim())return draft;
  if(p.goal?.trim())return '你看我这个想法，先从哪儿开始比较好？';
  return p.refs.some(r=>r.selected)?'这些资料里，有哪些地方值得放到地图上？':'我想做一张地图，你能陪我理一理思路吗？';
}

// HD-STUDIO-MEMO · 原位维护作者手记，过去的问答和转交原件独立保留。
export function changeMemo(p,id,action,text){
  const n=p.notes.find(row=>row.id===id&&row.status==='memo');
  if(!n)throw Error('这条手记已变化，请重新选择。');
  switch(action){
    case 'saveMemo':
      if(!text?.trim())throw Error('手记不能留空。');
      n.text=text;
      break;
    case 'toggleMemo':n.enabled=n.enabled===false;break;
    case 'deleteMemo':p.notes.splice(p.notes.indexOf(n),1);break;
    case 'decide':n.status='decision';delete n.enabled;break;
    default:throw Error('无法识别这项手记操作。');
  }
  return n;
}

// HD-STUDIO-HISTORY · 提交重发时从这道问题重来，留下已保存的决定和独立查阅记录。
export function exchange(p,id){
  const q=p.notes.find(n=>n.id===id&&n.status==='question');
  if(!q)return {lock:'这条提问已变化'};
  const hits=p.notes.filter(n=>n.status==='lead'&&(n.questionId?n.questionId===id:q.receipt&&n.receipt===q.receipt));
  const a=hits[0];
  let lock='',linked=false;
  if(q.pending||q.change?.pending)lock='正在接收';
  else if(hits.length>1||(!a&&!q.failed)||(!a?.questionId&&q.receipt&&p.notes.some(n=>n!==q&&n.status==='question'&&n.receipt===q.receipt)))lock='未能对应原回件';
  else if(a?.confirmed||a&&p.notes.some(n=>n.from===a.id)){lock='已关联拍板';linked=true;}
  else if(a&&(a.queued||a.added?.length||p.jobs?.some(j=>j.adviceId===a.id))){lock='已关联工作单';linked=true;}
  return {q,a,lock,linked};
}
export function editable(p,id,reasking=false){
  const turn=exchange(p,id);
  if(turn.lock&&!(reasking&&turn.linked))throw Error(turn.lock+'，保留原讨论。');
  return turn;
}
const saved=n=>n.status==='decision'||n.status==='retired';
function branch(p,id){
  const {q}=editable(p,id,true);
  const at=p.notes.indexOf(q);
  const earlier=p.notes.slice(0,at);
  const tail=p.notes.slice(at);
  // 旧版有的拍板只在原答上记待定。空串是作者主动清空，不能补回。
  const kept=tail.filter(saved).map(n=>{
    if(n.status!=='decision'||n.open!=null)return n;
    const old=p.notes.find(a=>a.confirmed===n.id);
    return old?.open?{...n,open:old.open}:n;
  });
  return {q,notes:[...earlier,...kept],removed:tail.filter(n=>!saved(n))};
}
export function beforeQuestion(p,id){
  const {notes}=branch(p,id);
  return {...p,notes};
}
function unmatched(p,notes){
  const rows=notes.flatMap(n=>n.readings||[]);
  if(!rows.length)return [];
  const recorded=new Set((p.outgoing||[]).flatMap(t=>t.findings||[]).map(r=>JSON.stringify(r)));
  return rows.filter(r=>!recorded.has(JSON.stringify(r)));
}
export function lookupHistory(p){
  // 每批回执存好即计入，包括正式答复失败的批次。旧档缺回执才从答复补。
  return [...p.earlierReadings||[],...unmatched(p,p.notes),...(p.outgoing||[]).flatMap(t=>t.findings||[])];
}
function keepReadings(p,removed){
  const old=unmatched(p,removed);
  if(old.length)(p.earlierReadings??=[]).push(...old);
}
export function removeExchange(p,id){
  const {q,a}=editable(p,id);
  if(a)keepReadings(p,[a]);
  p.notes=p.notes.filter(n=>n!==q&&n!==a);
}
export function restartQuestion(p,id,text){
  const {q,notes,removed}=branch(p,id);
  keepReadings(p,removed);
  const versions=removed.flatMap(n=>n.versions||[]);
  const lines=removed.map(n=>({status:n.status,time:n.time,text:n.displayText??n.text,receipt:n.receipt}));
  if(lines.length>1||q.text!==text)versions.push({time:q.time,lines});
  const next={id:q.id,status:'question',time:Date.now(),text,pending:true};
  if(versions.length)next.versions=versions;
  p.notes=[...notes,next];
  return next;
}
export function stopQuestion(q,reason){
  // 老工程可能还有上个版本未交完的改稿。打开它不会自动重发或截断。
  if(q.change){
    delete q.change.pending;
    q.change.failed=reason;
  }else{
    delete q.pending;
    q.failed=reason;
  }
}
~~~~
