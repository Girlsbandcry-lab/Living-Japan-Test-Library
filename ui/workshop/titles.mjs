// HD-LAB-TITLES · 分拣只拿临时序号和条目名，正文等作者展开或勾选后才取。
import {reference} from './ledger.mjs';
import {buildMessages} from './prompts.mjs';
const clean=value=>typeof value==='string'?value.trim():'';
const numberKey=value=>{
  const text=String(value??'').trim();
  return /^\d+$/.test(text)&&Number.isSafeInteger(Number(text))?String(Number(text)):'';
};
export function catalogue(raw,source){
  const book=clean(source).replace(/\.json$/i,'')||'未命名世界书';
  const data=raw?.entries;
  if(!data||typeof data!=='object')throw Error('没有找到条目。请选择从酒馆导出的世界书文件。');
  const records=new Map(),ids=new Map(),rows=[];
  for(const [key,e] of Object.entries(data)){
    if(!e||typeof e!=='object'||Array.isArray(e))continue;
    const title=clean(e.comment)||clean(e.title);
    const original=Array.isArray(data)?'':numberKey(key);
    const uid=numberKey(e.uid??original),no=rows.length+1;
    const reason=!uid?'没有编号':original&&uid!==original?'编号不一致':'';
    rows.push({no,uid,title,reason});records.set(no,e);
    ids.set(uid,(ids.get(uid)||0)+1);
  }
  if(!rows.length)throw Error('这份世界书没有可查看的条目。');
  for(const row of rows){
    if(row.uid&&ids.get(row.uid)>1)row.reason='编号重复';
    if(!row.title)row.reason=row.reason||'无标题';
  }
  return {book,rows,read:no=>String(records.get(no)?.content??'')};
}
export const hasTitle=r=>Boolean(r.title&&!r.reason);
export function titleRequest(rows){
  return rows.filter(hasTitle).map(({no,title})=>({no,title}));
}
// HD-STUDIO-BOOK · 分开保存工程已采用的副本和未应用的勾选。只用原书、条目号定位。
const stable=row=>row.uid&&row.reason!=='编号不一致'&&row.reason!=='编号重复';
const bookKey=row=>stable(row)?'u'+row.uid:'n'+row.no;
const original=(r,row,text)=>(r.origin.sourceTitle??r.title)===row.title&&(r.origin.sourceText??r.text)===text;
function bookIndex(p,book){
  const refs=p.refs.filter(r=>r.origin&&(r.origin.source||r.origin.book)===(book.source||book.book));
  const byUid=new Map(),linked=new Map(),active=new Set();
  for(const ref of refs){
    const uid=numberKey(ref.origin.uid);
    if(!byUid.has(uid))byUid.set(uid,[]);
    byUid.get(uid).push(ref);
  }
  for(const row of book.rows){
    const matches=byUid.get(row.uid);
    if(!stable(row)||!matches)continue;
    const candidates=matches.length===1?matches:matches.filter(r=>original(r,row,book.read(row.no)));
    if(candidates.length!==1)continue;
    linked.set(row.no,candidates[0]);
    if(candidates[0].selected)active.add(row.no);
  }
  return {refs,byUid,linked,active};
}
export function openBook(p,book,sig,storage=globalThis.localStorage){
  const index=bookIndex(p,book),chosen=new Set(index.active);
  const key='hd-book-view:'+JSON.stringify([p.id,book.kind||'file',book.source||book.book]);
  let saved={},warn='';
  try{saved=JSON.parse(storage?.getItem(key)||'{}')||{};}catch{warn='上次勾选未能读取';}
  const same=saved.sig===sig;
  const pending=new Map(saved.pending||[]);
  for(const row of book.rows){
    if(!same&&!stable(row))continue;
    const change=pending.get(bookKey(row));
    if(change===true)chosen.add(row.no);
    else if(change===false)chosen.delete(row.no);
  }
  const keep=(same&&saved.partial)||p.directories?.[sig]||null;
  const state={book,sig,index,chosen,groups:keep,bulk:saved.bulk??true,
    query:saved.query||'',filter:same?saved.filter||'all':'all',page:same?saved.page||0:0,
    sortRange:saved.sortRange,
    open:new Set(same?saved.open:[]),top:same?saved.top||0:0,
    feedback:warn||(saved.sig&&!same?'目录有更新，已按条目编号核对选择':''),
    restored:pending.size>0};
  state.remember=(top,applied=false)=>{
    const pending=[];
    if(!applied)for(const row of book.rows){
      const use=chosen.has(row.no);
      if(use!==index.active.has(row.no))pending.push([bookKey(row),use]);
    }
    const {filter,query,page,open,bulk,groups,sortRange}=state;
    const partial=groups&&groups.scope.length<book.rows.length?groups:undefined;
    try{
      storage?.setItem(key,JSON.stringify({sig,filter,query,page,open:[...open],bulk,top,partial,pending,sortRange}));
      return true;
    }catch{return false;}
  };
  return state;
}
export function selection(p,book,chosen,index=bookIndex(p,book),preview=false){
  const add=[],changes=[],empty=[],duplicates=[],resume=[],pause=[],restoreNames=[];
  for(const row of book.rows){
    const old=index.linked.get(row.no);
    if(!chosen.has(row.no)){
      if(old?.selected)pause.push(old.id);
      continue;
    }
    if(old&&!old.selected)resume.push(old.id);
    if(book.kind==='card'&&book.cardName&&book.source&&old?.origin.kind==='card'&&old.origin.source===book.source&&!old.origin.cardName)
      restoreNames.push(old.id);
    const text=book.read(row.no);
    if(!text.trim()){empty.push(row.no);continue;}
    const title=row.title||'无标题 #'+(row.uid||row.no);
    const same=index.byUid.get(row.uid)||[];
    if(same.some(r=>original(r,row,text)||r.title===title&&r.text===text)){duplicates.push(row.no);continue;}
    const ref=preview?null:reference(title,text);
    if(ref)ref.origin={book:book.book,uid:row.uid,sourceTitle:row.title,source:book.source||book.book,kind:book.kind||'book',
      ...(book.kind==='card'&&book.cardName?{cardName:book.cardName}:{})};
    if(same.length||!stable(row))changes.push({row,ref,old:old||same[0]});
    else add.push(preview?row.no:ref);
  }
  return {add,changes,empty,duplicates,resume,pause,restoreNames};
}
// HD-STUDIO-FLASH · 只发临时流水号和标题。归类建议没有写入权限。
export async function catalogueStamp(book){
  const bytes=new TextEncoder().encode(JSON.stringify([book.source||book.book,book.rows.map(r=>[r.uid,r.title,r.reason])]));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
// HD-STUDIO-FLASH-RANGE · 书页和预览同一范围，只统计能分拣的标题。
export function titleRanges(b,{current,list}=filteredGroups(b)){
  const all=b.book.rows;
  const ranges=[
    {key:'all',name:'全书标题',rows:all},
    {key:'filtered',name:'当前筛选',rows:list},
    {key:'chosen',name:'已勾',rows:all.filter(r=>b.chosen.has(r.no))}
  ];
  for(const range of ranges)range.count=range.rows.filter(hasTitle).length;
  const active=ranges.find(r=>r.key===b.sortRange)||
    (b.chosen.size?ranges[2]:b.query.trim()||current.key!=='all'?ranges[1]:ranges[0]);
  return {ranges,active};
}
export function flashTask(rows,config){
  const input=titleRequest(rows);
  const tokens=input.map(r=>r.title.split(/[_｜|／/·:：\[\]【】]+/).map(t=>t.trim()).filter(Boolean));
  const freq=new Map();
  for(const parts of tokens)for(const term of new Set(parts))freq.set(term,(freq.get(term)||0)+1);
  const clusters=new Map();
  input.forEach((r,i)=>{
    const [prefix,...rest]=tokens[i];
    const key=rest.find(part=>freq.get(part)>1)??(freq.get(prefix)>1?prefix:r.no);
    if(!clusters.has(key))clusters.set(key,[]);
    clusters.get(key).push(r);
  });
  const blocks=[...clusters.values()].sort((a,b)=>b.length-a.length);
  const entries=blocks.flat();
  if(!entries.length)throw Error('没有可分的标题。无标题或编号待核的条目请手选。');
  let at=0;
  const list=blocks.map(block=>{
    const end=at+block.length;
    const marker=block.length>1?'['+(at+1)+'-'+end+']\n':'';
    return marker+block.map(({title})=>(++at)+'\t'+title.replace(/[\r\n\t]+/g,' ')).join('\n');
  }).join('\n');
  const messages=buildMessages('sort',{
    标题目录:'本次共 '+entries.length+' 个标题\n'+list
  },config,{finish:'只核对一次 1 到 '+entries.length+' 是否无漏号和重号，按〈交回格式〉给出分组，写完最后一类就停。'});
  const parse=raw=>{
    const groups=new Map(),owners=new Map(),problems=new Map(),scope=rows.map(r=>r.no);
    for(const r of rows)if(r.reason)problems.set(r.no,r.reason);
    let valid=0,bad=0;
    const answer=raw.normalize('NFKC').replace(/【/g,'[').replace(/】/g,']')
      .replace(/\]\s*[,、]?\s*\[(?=\s*\d)/g,',')
      .replace(/(\d)\s*[-~—–−至]\s*(?=\d)/g,'$1-');
    const matches=answer.matchAll(/(?:^|\n)\s*(?:[-*]\s*)?([^\[\]\r\n]+?)\s*\[([^\[\]]*)\]/g);
    for(const [,head,body] of matches){
      const label=head.replace(/^(?:\d+[.、)）]\s*|[*#\s"“]+)/,'').replace(/[\s:*：”"]+$/,'').trim();
      if(!label)continue;
      for(const value of body.split(/[，,、\s]+/).filter(Boolean)){
        const m=value.match(/^(\d+)(?:-(\d+))?$/);
        if(!m){bad++;continue;}
        const start=Number(m[1]),end=Number(m[2]||m[1]);
        if(start<1||end>entries.length||end<start){bad++;continue;}
        for(let i=start;i<=end;i++){
          const id=entries[i-1].no;
          valid++;
          if(label==='待核'||label==='待确认'||label==='未确定')problems.set(id,'标题待核');
          else if(owners.has(id)&&owners.get(id)!==label)problems.set(id,'分组有冲突');
          else owners.set(id,label);
        }
      }
    }
    if(!valid)throw Error('没有收到可用的分组，原勾选保留。可手选或更换连接。');
    for(const r of entries){
      const label=owners.get(r.no);
      if(problems.has(r.no))continue;
      if(!label){problems.set(r.no,'本次未归类');continue;}
      if(!groups.has(label))groups.set(label,[]);
      groups.get(label).push(r.no);
    }
    return {groups:[...groups].map(([name,ids])=>({name,ids})),issues:Object.fromEntries(problems),scope,bad};
  };
  return {messages,count:entries.length,parse};
}
// HD-STUDIO-BOOK-ID · 标题查文字。带 # 的书内编号逐个核对。
export function titleFilter(query){
  const terms=query.normalize('NFKC').toLowerCase().trim().split(/[\s,，、|/]+/).filter(Boolean);
  const ids=new Set(terms.filter(t=>/^#\d+$/.test(t)).map(t=>numberKey(t.slice(1))).filter(Boolean));
  const words=terms.filter(t=>!/^#\d+$/.test(t));
  return (title,uid)=>{
    if(!query.trim()||ids.has(numberKey(uid)))return true;
    const normalized=String(title??'').normalize('NFKC').toLowerCase();
    return words.some(t=>normalized.includes(t));
  };
}
export function matchTitle(title,query,uid){return titleFilter(query)(title,uid);}
export function filteredGroups(b){
  const all=b.book.rows, report=b.groups, picks=b.chosen, check=report?.issues||{};
  const groups=[{name:b.book.kind==='chat'?'全部发言':'全部',key:'all',rows:all}];
  if(report){
    if(report.scope.length<all.length){
      const scope=new Set(report.scope);
      groups.push({name:'本次分组',key:'scope',rows:all.filter(r=>scope.has(r.no))});
    }
    for(const [index,item] of report.groups.entries()){
      const ids=new Set(item.ids);
      groups.push({name:item.name,key:'g'+index,rows:all.filter(r=>ids.has(r.no))});
    }
  }
  const issues=all.filter(r=>report?check[r.no]:r.reason);
  if(issues.length&&b.book.kind!=='chat')groups.push({name:'待核',key:'check',rows:issues});
  if(b.index?.linked.size){
    const joined=all.filter(r=>b.index.linked.has(r.no));
    groups.push({name:'已加入',key:'joined',rows:joined,usage:true},
      {name:'使用中',key:'using',rows:joined.filter(r=>b.index.active.has(r.no)),usage:true},
      {name:'暂停',key:'paused',rows:joined.filter(r=>!b.index.active.has(r.no)),usage:true});
  }
  groups.push({name:'已勾',key:'chosen',rows:all.filter(r=>picks.has(r.no))});
  if(b.query.trim()){
    const filter=titleFilter(b.query);
    const matches=new Set(all.filter(r=>filter(r.title,r.uid)));
    for(const g of groups)g.rows=g.rows.filter(r=>matches.has(r));
  }
  const current=groups.find(g=>g.key===b.filter)||groups[0];
  return {groups,current,list:current.rows,check};
}
export const toggleChoice=(mode,had)=>mode==='all'||(mode==='invert'&&!had);
