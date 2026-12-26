// HD-STUDIO-BORROW · 只复制选中的文字。工作身份、资料位置与生成参数沿用本岗。
import {presetBlocks,presetText} from './native-request.mjs';
import {stripPresetComments,inspectVariables} from './preset-variables.mjs';
import {studioLock} from './roles.mjs';
import {builtinSources} from './builtin-source.mjs';
import {borrowedBody,borrowedRow} from './native-slots.mjs';

// 四份写手示范由静态正文组成。按完整示例比对，改过其中一项时保留该项全部段落。
function writerSamples(){
  return Object.entries(builtinSources).flatMap(([role,{source}])=>{
    const row=source.prompts.find(r=>r.identifier.endsWith('-format-examples'));
    if(!row)return [];
    const body=stripPresetComments(row.content).trim();
    const [guide,...items]=body.split(/(?=^【\d+】\s*$)/mu);
    const parts=[...guide.trim().split(/\r?\n\s*\n/),...items.map(s=>s.trim())];
    return [{role,parts,signature:[parts[0],...parts.slice(-3,-1)]}];
  });
}
export function borrowedDraft(rows,role){
  if(!rows.some(borrowedRow))return rows;
  // 老副本可能同时留下内置尾条和借来的助手起手，只关默认项，不碰作者改写的文字。
  if(role==='lead'&&rows.some(r=>borrowedRow(r)&&r.enabled&&r.triggered!==false&&r.borrowedFrom!=='旧版内置'&&r.role==='assistant'&&rows.indexOf(r)>rows.findIndex(t=>t.kind==='input'))){
    rows=rows.map(r=>r.id==='hd-lead-think-prefill'&&r.content===r.originalContent?{...r,enabled:false}:r);
  }
  const own=rows.filter(r=>r.kind==='text'&&r.enabled&&r.triggered!==false&&!borrowedRow(r))
    .map(r=>stripPresetComments(r.content));
  const samples=writerSamples();
  return rows.map(row=>{
    if(!borrowedRow(row))return row;
    let body=stripPresetComments(row.content);
    const original=stripPresetComments(row.originalContent??row.content);
    const sample=/\{\{\s*交回格式\s*\}\}/u.test(original)&&samples.find(s=>s.signature.some(part=>original.includes(part)));
    if(sample)for(const part of sample.parts){
      if(sample.role!==role||own.some(text=>text.includes(part)))body=body.replace(part,'');
    }
    return {...row,content:borrowedBody(body)};
  });
}

export function borrowSource(input,name='本地预设'){
  const snapshot=Array.isArray(input?.rows)&&!Array.isArray(input?.prompts);
  const blocks=snapshot?input.rows:presetBlocks(input);
  const rows=blocks.flatMap((row,i)=>{
    const content=presetText(row?.content);
    if(row?.marker||!content.trim())return [];
    const role=['user','assistant','system'].includes(row.role)?row.role:'system';
    return [{key:String(i),name:row.name||row.id||'文字块 '+(i+1),role,
      enabled:row.enabled!==false&&row.triggered!==false,content}];
  });
  if(!rows.length)throw Error('这份预设里没有可借用的文字块。');
  return {name:snapshot&&input.name||name,rows};
}

function borrowOrder(rows,added,role){
  const joined=[...rows,...added];
  const trial=borrowedDraft(joined,role).map((r,i)=>{
    const inspect=r.kind==='text'&&r.enabled&&r.triggered!==false?inspectVariables(r.content):{};
    return {row:joined[i],...inspect};
  });
  const prior=trial.slice(0,rows.length),incoming=trial.slice(rows.length);
  const input=rows.findIndex(r=>r.kind==='input');
  let at=rows.length;
  for(let i=rows.length-1;i>input;i--){
    const {row,visible}=prior[i];
    if(!visible||row.depth!=null)continue;
    if(row.role==='assistant')at=i;
    else break;
  }
  const lock=rows.findIndex((r,i)=>i>input&&studioLock(r.id));
  if(lock>=0)at=Math.min(at,lock);
  const before=[],after=[];
  for(const item of incoming)(item.row.role==='assistant'&&item.visible?after:before).push(item);
  return {head:[...incoming,...prior],tail:[...prior.slice(0,at),...before,...prior.slice(at),...after]};
}
function missingVariables(order){
  const missing=new Map(),assigned=new Set();
  for(const {row,operations} of order)for(const {op,key,id} of operations||[]){
    if(op==='get'){
      if(!assigned.has(id)&&!missing.has(row))missing.set(row,key);
    }else if(op==='delete'||op==='flush')assigned.delete(id);
    else assigned.add(id);
  }
  return missing;
}
const pickedRows=(source,selected)=>source.rows.filter(r=>selected.has(r.key)).map(r=>({
  ...r,id:'borrow:'+r.key,kind:'text',borrowedFrom:source.name,enabled:true
}));
export function borrowNotices(source,selected,view,role=view?.builtin){
  const added=pickedRows(source,selected),order=borrowOrder(view?.rows||[],added,role);
  const head=missingVariables(order.head),tail=missingVariables(order.tail),notices=new Map();
  for(const row of added){
    const body=stripPresetComments(row.content),notes=[];
    const h=head.get(row),t=tail.get(row);
    const warn=name=>'变量「'+name+'」在前面没有赋值';
    if(h&&h===t)notes.push(warn(h));
    else{
      if(h)notes.push('借头时'+warn(h));
      if(t)notes.push('借尾时'+warn(t));
    }
    if(/角色扮演|(?:你|请|继续|负责|需要)扮演|扮演(?:角色|人物|你|他|她|\{\{)|继续剧情|与(?:用户|玩家|\{\{user\}\})互动|\brole[- ]?play(?:ing)?\b|\bnext reply\b|\byou are\s+\{\{char\}\}/i.test(body))
      notes.push('含角色互动要求，请核对是否适用');
    if(notes.length)notices.set(row.key,notes.join('。'));
  }
  return notices;
}

export function borrowInto(view,source,selected,side,role=view.builtin){
  const added=pickedRows(source,selected).map(({key,...row})=>({
    ...row,id:'borrow:'+crypto.randomUUID().replaceAll('-','').slice(0,20),
    originalContent:row.content,initial:true,absolute:false
  }));
  if(added.length){
    const order=borrowOrder(view.rows,added,role)[side];
    if(role==='lead'&&side==='tail'){
      const built=view.rows.find(r=>r.id==='hd-lead-think-prefill');
      if(built)built.enabled=false;
    }
    view.rows.splice(0,view.rows.length,...order.map(item=>item.row));
  }
  return added;
}

// 对话前的助手示范不属于预填。深度 0 排在最后一次发言与相对尾部之间。
export function prefillWarnings(rows,hasSlot=()=>false,role){
  const warnings=new Set(),input=rows.findIndex(r=>r.kind==='input');
  rows=borrowedDraft(rows,role);
  const active=rows.filter(r=>r.enabled&&r.triggered!==false&&
    (r.kind==='text'&&inspectVariables(r.content).visible||r.kind==='slot'&&hasSlot(r)||r.kind==='rules'));
  const tail=active.filter(r=>r.depth===0).sort((a,b)=>(a.order??100)-(b.order??100)||
    Number(b.role==='assistant')-Number(a.role==='assistant'));
  tail.push(...active.filter(r=>r.depth==null&&rows.indexOf(r)>input));
  let later=false;
  for(let i=tail.length-1;i>=0;i--){
    const row=tail[i];
    if(row.role!=='assistant')later=true;
    else if(later)warnings.add(row.id);
  }
  return warnings;
}
