// HD-STUDIO-FIVE-LOOKUPS · 同一轮只扩展原树，查阅摘要不携带树和正文。
import {materialBody,materialChildren,materialLetter} from './research-materials.mjs';
import {cleanCode,referenceTitles} from './round-codes.mjs';
const maxTargets=10,softSize=20000;
const clean=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const pathKey=s=>clean(s).replace(/[>›→]/g,'/');
const ends=(key,s)=>key===s||key.endsWith('/'+s);
function unquote(text){
  const pairs={'"':'"',"'":"'",'“':'”','‘':'’','「':'」','『':'』'};
  const s=text.trim();
  return pairs[s[0]]===s.at(-1)?s.slice(1,-1).trim():s;
}
const display=text=>text.replaceAll('<','＜').replaceAll('>','＞').replaceAll('{{','｛｛').replaceAll('}}','｝｝').replace(/\s+/g,' ');
function titleFor(action,raw,index){
  const internal=/(?:IN|EX|EV|TN)_[A-Z0-9]+|(?:@work:|material::|@root)|\b(?:tn|ev)\.[a-z]+\./i;
  if(internal.test(raw)||action!=='搜'&&resolveTarget(raw).code)return '第 '+index+' 项';
  return display(raw);
}

function stripStats(text){
  const suffix=/\s*(?:[/／]|[（(](?:\+\s*\d+|(?:[^()（）]*? · )?(?:已列\s*\d+|直属\s*\d+|另\s*\d+|默认上级|本工程))[^()（）]*[)）])\s*$/u;
  while(suffix.test(text))text=text.replace(suffix,'').trim();
  return text;
}
function resolveTarget(raw){
  let text=unquote(raw);
  const pairs={'《':'》','（':'）','(':')','[':']','［':'］','【':'】'};
  if(pairs[text[0]]===text.at(-1)&&text.indexOf(text.at(-1))===text.length-1)text=text.slice(1,-1).trim();
  text=stripStats(text);
  const match=text.match(/^(?:[[［【(（]\s*([PERCDT][1-9]\d*)\s*[\]］】)）]|([PERCDT][1-9]\d*)(?=$|[\s/／]))\s*/i);
  if(!match)return {name:text};
  const rest=text.slice(match[0].length),within=/^[/／]/.test(rest);
  return {code:(match[1]||match[2]).toUpperCase(),within,name:unquote(within?rest.slice(1):rest)};
}

const place=row=>({letter:'P',row,name:row.name});
const material=row=>({letter:materialLetter(row),row,name:row.name});
const reference=row=>({letter:'R',row,name:row.title});
const titlePairs={'《':'》','〈':'〉','「':'」','『':'』','“':'”','（':'）','(':')'};
const mismatch=(code,item)=>({conflict:'['+code+'] 实际对应「'+display(item.name)+'」，与所写名称不一致。'});
const sourcePath=r=>[r.book,r.title].filter(Boolean).join('/');
const sourceBody=r=>r.body??r.text??'';
function sourceHit(item,query,parts){
  const row=item.row,title=pathKey(row.title),book=pathKey(row.book),path=pathKey(sourcePath(row));
  if(query===path||query===title||query===book)return {...item,rank:0};
  if(path.includes(query)||parts.every(t=>path.includes(t)))return {...item,rank:1};
  const required=parts.filter(t=>!path.includes(t));
  if(!required.length)return;
  const text=clean(sourceBody(row));
  if(required.every(t=>text.includes(t)))return {...item,rank:2};
}
function catalogue({codes,dir,materials,labels},sources){
  const known=new Map([...codes.values()].map(meta=>[meta.code,meta]));
  const sourceById=new Map(sources.map(r=>[r.id,r]));
  const titles=referenceTitles(new Map(sources.map(r=>[r.alias,r.title])));
  function byCode(code){
    const meta=known.get(code);
    if(!meta)return;
    if(meta.kind==='R'){
      const r=sourceById.get(meta.id);
      return r&&reference(r);
    }
    if(meta.kind==='P'||meta.kind==='E'){
      const id=meta.kind==='E'?meta.placeId:meta.id==='@root'?null:meta.id;
      const row=dir.get(id);
      return row&&(meta.kind==='E'?{letter:'E',row,name:meta.name,code}:place(row));
    }
    const row=materials?.find(meta.kind,meta.id);
    return row&&material(row);
  }
  function chain(item){
    if(item.letter==='P'||item.letter==='E')return dir.chain(item.row);
    if(item.letter==='R')return [item.row];
    const path=[];
    for(let r=item.row;r;r=r.parent)path.unshift(r);
    return path;
  }
  function path(item){
    return item.letter==='R'?sourcePath(item.row):chain(item).map(r=>r.name).join('/');
  }
  let pool;
  function matches(name,scope,keyword=false){
    const query=pathKey(name);
    if(!query)return [];
    pool??=[
      ...[...dir.all.values(),...dir.ancestors.values(),...(dir.board?[dir.board]:[])].map(place),
      ...(materials?.rows||[]).map(material),...sources.map(reference)
    ];
    const terms=name.trim().split(/\s+/).map(pathKey).filter(Boolean);
    const candidates=scope?pool.filter(c=>chain(c).slice(0,-1).includes(scope.row)):pool;
    if(keyword){
      const refs=[];
      const hits=candidates.filter(c=>{
        if(c.letter==='R'){
          const found=sourceHit(c,query,terms);
          if(found)refs.push(found);
          return false;
        }
        const label=pathKey(c.name);
        if(label.includes(query))return true;
        if(terms.length===1&&!query.includes('/'))return false;
        const full=pathKey(path(c));
        return terms.every(s=>full.includes(s));
      });
      if(materials&&!hits.some(t=>t.letter==='C'))hits.push(...materials.byPronunciation(name).map(material));
      return hits.concat(refs.sort((a,b)=>a.rank-b.rank));
    }
    const direct=candidates.filter(c=>pathKey(c.name)===query);
    if(direct.length)return direct;
    const label=query.replace(/的?下辖$/,'');
    return candidates.filter(c=>{
      if(!label.endsWith(pathKey(c.name)))return false;
      const key=pathKey(path(c));
      if(ends(key,label))return true;
      if(c.letter!=='P')return false;
      let rest=label.replaceAll('/','');
      for(const row of chain(c).reverse()){
        const name=clean(row.name);
        if(name&&rest.endsWith(name))rest=rest.slice(0,-name.length).replace(/的$/,'');
        if(!rest)return true;
      }
      return false;
    });
  }
  // HD-LOOKUP-CITED-TITLE · 先保留真题《R9》、R9《某书》等，再辨认前后带号的成对题名。
  function cited(target,action){
    if(!sources.length||!/\bR[1-9]\d*\b/i.test(target)||/^R[1-9]\d*$/.test(cleanCode(target)))return;
    const literal=sources.filter(r=>r.title===target);
    if(literal.length)return {items:action==='搜'?matches(target,null,true):literal.map(reference)};
    const text=unquote(target);
    for(const m of text.matchAll(/[[［【(（]\s*R[1-9]\d*\s*[\]］】)）]|R[1-9]\d*/gi)){
      const end=m.index+m[0].length;
      if(m.index&&end!==text.length)continue;
      const label=(m.index?text.slice(0,m.index):text.slice(end)).trim();
      if(!label||titlePairs[label[0]]!==label.at(-1))continue;
      const code=cleanCode(m[0]),title=label.slice(1,-1).trim(),item=byCode(code);
      if(item?.letter!=='R')return;
      if(titles.get(code)?.some(t=>t===label||t===title)||clean(item.row.head)===clean(text))return {items:[item]};
      if(action==='搜'&&![...titles.values()].some(list=>list.includes(title)))return;
      return mismatch(code,item);
    }
  }
  function pendingCode(target){
    const found=cited(target);
    if(!found)return resolveTarget(target).code;
    if(found.items?.length===1)return found.items[0].row.alias;
  }
  function resolve(action,target){
    const citation=cited(target,action);
    if(citation)return citation;
    const {code,name,within}=resolveTarget(target);
    if(action==='搜'){
      const ref=code?.startsWith('R')&&name?byCode(code):null;
      if(ref?.row.head&&clean(ref.row.head)===clean(unquote(target)))return {items:[ref]};
      return {items:matches(unquote(target),null,true)};
    }
    if(!code)return {items:matches(name)};
    const found=byCode(code);
    if(!found)return {items:[]};
    if(within)return {items:matches(name,found)};
    let detail=name;
    if(found.letter!=='R'){
      if(labels?.get(code)===unquote(target))return {items:[found]};
      const relation=detail.match(/^[（(]属([PCDT]\d+)[)）]\s*/);
      if(relation){
        const parent=byCode(relation[1]);
        const actual=found.letter==='P'?dir.get(dir.parent(found.row)):found.letter==='E'?found.row:found.row.parent;
        if(!parent||actual!==parent.row)return {conflict:'['+code+'] 的直属上级与所写编号不一致。'};
        detail=detail.slice(relation[0].length);
      }
    }
    if(found.letter==='R'&&found.row.head){
      const fromHead=resolveTarget(found.row.head);
      if(fromHead.code===code&&clean(detail)===clean(fromHead.name))return {items:[found]};
    }
    if(found.letter==='P'){
      const intro=dir.intro(found.row.id);
      if(intro&&detail.endsWith('｜'+intro))detail=stripStats(detail.slice(0,-intro.length-1));
      const kind=dir.nature(found.row);
      if(kind&&detail.endsWith('）')){
        const start=detail.lastIndexOf('（');
        if(start>=0&&detail.slice(start+1,-1).split(' · ').includes(kind))detail=stripStats(detail.slice(0,start));
      }
    }
    const key=pathKey(detail);
    if(key&&pathKey(found.name)!==key&&!ends(pathKey(path(found)),key))return mismatch(code,found);
    return {items:[found]};
  }
  return {resolve,known,pendingCode};
}

// 先列本目标实际会增加的行和正文，通过篇幅检查后再整项发号。
function proposal({dir,codes,drafts},previous,prior,remaining){
  const places=new Set(),terms=new Set(),fullPlaces=new Set(),fullTerms=new Set(),refs=new Set();
  const branches=new Map(),order=new Map(),hitRefs=new Set(),pages=new Set();
  let size=0,located=false;
  const placeCost=r=>24+r.name.length+dir.intro(r.id).length+dir.nature(r).length;
  function addPlace(row,full=false,trace=false){
    for(const r of dir.chain(row)){
      if(!trace&&r!==row&&dir.ancestors.has(r.id))continue;
      if(places.has(r)||previous.places.has(r.id))continue;
      places.add(r);
      size+=placeCost(r);
    }
    if(full&&!previous.placeFull.has(row.id)&&!fullPlaces.has(row.id)){
      const body=dir.prose(row);
      const pieces=(dir.project.get(row.id)?.exclusiveEntries||[]).filter(e=>e.id&&!e.withdrawn&&!e.stateOnly&&e.body);
      const changes=drafts?.place(row.id)?.pending;
      if(!body&&!pieces.length&&!changes)return;
      size+=body.length+Object.values(changes||{}).join('').length+
        pieces.reduce((s,item)=>s+item.body.length+(drafts?.piece(row.id,item.id)?.pending?.sliceBody?.length||0)+4,0)+6;
      fullPlaces.add(row.id);
    }
  }
  function page(action,parent,rows,first,caption){
    const key=action+'/'+parent;
    // 本拍先看上一拍已展示的范围。相同位置的其他写法不能在同一拍翻页。
    const more=prior.pages.has(key)||first.every(r=>prior.places.has(r.id));
    if(rows.length>first.length)pages.add(key);
    const visible=r=>places.has(r)||previous.places.has(r.id);
    for(const child of more?rows:first){
      if(visible(child))continue;
      if(more&&size+placeCost(child)>remaining&&size)break;
      addPlace(child);
    }
    const shown=rows.filter(visible).length,left=rows.length-shown;
    if(left)branches.set(parent,more?'已续列'+(action==='平查'?'同级地点':'直属地点'):caption);
    const extra=left?'，已列 '+shown+' 处，另 '+left+' 处未展开':'';
    const hint=left?'可对同一位置继续「'+action+'」，或用「搜」按关键词筛选。':'';
    return {extra,hint};
  }
  function addTerm(row,full=false){
    if(!previous.materials.has(row.id)&&!terms.has(row)){
      if(row.parent)addTerm(row.parent);
      terms.add(row);
      size+=row.name.length+18;
    }
    if(full&&!previous.materialFull.has(row.id)&&!fullTerms.has(row.id)){
      const body=materialBody(row);
      if(!body)return;
      fullTerms.add(row.id);
      size+=body.length+(drafts?.term(row)?.pending?.termBody?.length||0)+8;
    }
  }
  // R 号只定位已附原文。首次定位算查阅进展，不重复占用地点和词条的展开额度。
  function locate(row,read=false){
    if(!previous.readRefs.has(row.id)&&!previous.hitRefs.has(row.id))located=true;
    (read?refs:hitRefs).add(row.id);
  }
  function commit(){
    for(const row of places){
      codes.issue('P',row.id,row.name,{builtin:row.id!=null&&!dir.project.has(row.id)});
      previous.places.add(row.id);
    }
    for(const row of terms){
      codes.issue(materialLetter(row),row.entityId,row.name,{builtin:row.builtin});
      previous.materials.add(row.id);
    }
    for(const id of fullPlaces)previous.placeFull.add(id);
    for(const id of fullTerms)previous.materialFull.add(id);
    for(const id of refs)previous.readRefs.add(id);
    for(const id of hitRefs)previous.hitRefs.add(id);
    for(const key of pages)previous.pages.add(key);
    for(const [id,text] of branches)previous.branches.set(id,text);
    for(const [id,list] of order)previous.order.set(id,list);
  }
  return {addPlace,addTerm,locate,page,order,commit,get size(){return size;},get changed(){return size>0||located;}};
}

function onPlace({dir,drafts},row,action,plan){
  const {addPlace}=plan;
  addPlace(row,action==='读',action==='上查'||action==='平查');
  if(action==='读'){
    const built=dir.project.get(row.id);
    if(row.id===null)return {summary:'板块顶层没有单独正文。',status:'leaf'};
    if(!built)return {summary:'已核对当前可见的底图资料。'};
    const review=drafts?.place(row.id)?.pending;
    const parts=[review?.summary&&'一句话介绍', (built.body||review?.body)&&'常驻正文',
      built.exclusiveEntries?.some(e=>e.id&&e.body&&!e.withdrawn&&!e.stateOnly)&&'专属切片'].filter(Boolean);
    if(!parts.length)return {summary:'本工程尚未为该处写正文。',status:'leaf'};
    return {summary:'已列'+parts.join('和')+'。'};
  }
  const chain=dir.chain(row);
  if(action==='上查')return chain.length>1?{summary:'已列 '+(chain.length-1)+' 级上级。'}:{summary:'已是顶层。',status:'leaf'};
  if(action==='平查'){
    const parent=dir.get(dir.parent(row));
    if(!parent)return {summary:'已是顶层，没有共同上级。',status:'leaf'};
    const siblings=dir.below(parent.id).filter(n=>n.id!==row.id);
    const priority=r=>!!(dir.below(r.id).length||dir.intro(r.id));
    if(siblings.length>60)siblings.sort((a,b)=>Number(priority(b))-Number(priority(a)));
    let areas=0;
    for(const group of dir.peers(row)){
      for(const other of group.items)addPlace(other);
      plan.order.set(group.owner,group.items.map(r=>r.id));
      areas+=group.items.length;
    }
    const {extra,hint}=plan.page(action,parent.id,siblings,siblings.slice(0,60),'已列同级地点前 60 处，优先有介绍或有下辖的地点');
    const prefix=dir.ancestors.has(parent.id)?'当前选址范围内':'';
    return {summary:prefix+'同父地点 '+siblings.length+' 处'+extra+(areas?'，同级片区 '+areas+' 处，按远近排列':'')+'。',hint};
  }
  const kids=dir.below(row.id);
  if(!kids.length&&dir.unloaded.has(row.id))
    return {summary:dir.contextOnly.has(row.id)?'仅有行政目录，当前仅供定位。':'区内地点表未载入，仅有行政目录。',status:'unloaded'};
  if(!kids.length)return {summary:'本身无下辖子项。',status:'leaf'};
  const prefix=dir.ancestors.has(row.id)?'当前选址范围内':dir.unloaded.has(row.id)?'区内地点表未载入，当前可见':'';
  if(kids.length<=80){
    for(const child of kids)addPlace(child);
    return {summary:prefix+'直属 '+kids.length+' 处。'};
  }
  const main=[],rest=[];
  for(const child of kids){
    if(dir.project.has(child.id)||child.kind==='life_area'||dir.below(child.id).length)main.push(child);
    else rest.push(child);
  }
  const {extra,hint}=plan.page(action,row.id,kids,[...main,...rest.slice(0,40)],'已列主要片区与重点场所及前 40 处');
  return {summary:prefix+'直属 '+kids.length+' 处'+extra+'。',hint};
}

function onTerm(materials,row,action,plan){
  const {addTerm}=plan;
  addTerm(row);
  const childrenOf=r=>[...materialChildren(r),...(materials.attached?.get(r)||[])];
  const kids=childrenOf(row);
  if(action==='读'){
    if((row.category||row.entry)&&(materialBody(row)||row.entry&&kids.length)){
      addTerm(row,true);
      if(row.entry)for(const child of kids)if(child.slice)addTerm(child,true);
      return {summary:row.category&&kids.length?'已列该分类的通用正文，另有下属子分类。':'已列正文。'};
    }
    if(!kids.length)return {summary:row.category?'该分类没有单独的通用正文。':'这项没有单独正文。',status:'leaf'};
    for(const child of kids)addTerm(child);
    return {summary:(row.category?'该分类没有自己的通用正文。':'这一项是目录夹，本身没有正文。')+'已列出下面的条目。'};
  }
  if(action==='上查')return row.parent?{summary:'已列所属目录。'}:{summary:'已是顶层目录。',status:'leaf'};
  if(action==='平查'){
    const siblings=(row.parent?childrenOf(row.parent):materials.roots.filter(n=>!n.parent&&n.layer===row.layer&&!!n.builtin===!!row.builtin)).filter(n=>n!==row);
    for(const sibling of siblings)addTerm(sibling);
    return {summary:'同级条目 '+siblings.length+' 项。'};
  }
  if(!kids.length)return {summary:row.category?'已是具体分类，无下级子分类。':'本身无下级条目。',status:'leaf'};
  let folders=0,entries=0;
  function visit(r){
    addTerm(r);
    const children=childrenOf(r);
    if(children.length&&!r.entry)folders++;else entries++;
    for(const child of children)visit(child);
  }
  for(const child of kids)visit(child);
  return {summary:'已列'+(folders?'子夹 '+folders+' 个，':'')+'条目 '+entries+' 项。'};
}

function candidates(items,plan,action){
  const group=item=>item.letter==='P'?0:item.letter==='R'?2:1;
  const groups=[[],[],[]];
  for(const item of items)groups[group(item)].push(item);
  let remaining=30;
  const titles=[],matches=[];
  for(let i=0;i<groups.length;i++){
    const limit=remaining-groups.slice(i+1).reduce((n,rows)=>n+Math.min(10,rows.length),0);
    for(const item of groups[i].slice(0,limit)){
      if(item.letter==='P')plan.addPlace(item.row,false,action==='上查');
      else if(item.letter==='R'){
        const r=item.row,tag='['+r.alias+']';
        if(item.rank===2)matches.push(tag);
        else titles.push(tag+(action!=='搜'&&r.book?' '+display(r.book):''));
        plan.locate(r);
      }else plan.addTerm(item.row);
      remaining--;
    }
  }
  const labels=groups.map((rows,i)=>rows.length&&['地点','词条与分类','参考资料'][i]+' '+rows.length+' 项').filter(Boolean);
  const more=items.length>30?'，'+(labels.length>1?'共 '+items.length+' 项，':'')+'仅列 30 项':'';
  const refs=[titles.length&&'书名或标题 '+titles.join('、'),matches.length&&'原文命中 '+matches.join('、')].filter(Boolean).join('。');
  const ambiguous=action!=='搜'&&action!=='上查';
  const hint=more?'可结合上级路径缩小范围。':ambiguous?'可用完整路径或代号指明。':'';
  return {summary:labels.join('，')+more+(ambiguous?'，有同名项。':'。')+(refs?refs+'。原文已在〈参考资料〉。':''),hint};
}

function evaluate(ctx,action,items,plan){
  if(action==='搜'||items.length>1)return candidates(items,plan,action);
  const {letter,row}=items[0];
  if(letter==='E')return onPlace(ctx,row,'读',plan);
  if(letter==='P')return onPlace(ctx,row,action,plan);
  if(letter==='R'){
    if(action!=='下查'&&action!=='读')return {summary:'参考资料没有上下级目录。',status:'leaf'};
    plan.locate(row,true);
    return {summary:sourceBody(row)?'原文已在〈参考资料〉。':'该参考条目没有正文。'};
  }
  return onTerm(ctx.materials,row,action,plan);
}

function codeFor(codes,{letter,row,code}){
  return code||codes.find(letter,'PR'.includes(letter)?row.id:row.entityId);
}
function label(codes,item){
  const {name}=item,code=codeFor(codes,item);
  return code?'['+code+'] '+display(name):display(name);
}
export function runLookup(snapshot,queries){
  const ctx=snapshot.ctx(),{codes}=ctx;
  const {resolve,known,pendingCode}=catalogue(ctx,snapshot.sources||[]);
  const expansion={...snapshot.expansion};
  for(const [key,value] of Object.entries(expansion)){
    if(value instanceof Set)expansion[key]=new Set(value);
    if(value instanceof Map)expansion[key]=new Map(value);
  }
  const rows=[],seen=new Set(),resolved=new Set();
  const requests=Object.entries(queries).flatMap(([action,values])=>values.map(raw=>({action,text:raw.trim()})))
    .filter(({action,text})=>{
      const key=action+'/'+(action==='搜'?text.normalize('NFKC').toLowerCase().replace(/\s+/g,' '):clean(text));
      if(!text||seen.has(key))return false;
      seen.add(key);return true;
    });
  let size=0,changed=false;
  const identity=(action,code)=>((action==='下查'&&code.startsWith('R'))?'读':action)+'/'+code;
  function limited(at,reason,first){
    const pending=new Set();
    for(let i=at;i<requests.length;i++){
      const {action,text}=requests[i];
      if(action==='搜')continue;
      const code=i===at&&first?codeFor(codes,first):pendingCode(text);
      if(known.has(code)&&!resolved.has(identity(action,code)))pending.add('['+code+']');
    }
    const names=[...pending].slice(0,maxTargets);
    const target=names.join('、')+(pending.size>names.length?'等':'');
    rows.push({action:requests[at].action,target,status:'limited',summary:reason+'，这项及余项尚未展开。',
      hint:'可缩小范围或单独查阅。'});
    return {rows,changed:changed||!!pending.size,expansion};
  }
  for(const [i,{action,text}] of requests.entries()){
    let target=titleFor(action,text,rows.length+1);
    if(rows.length>=maxTargets&&action==='搜')return limited(i,'本次已查 '+maxTargets+' 项');
    const {items,conflict}=resolve(action,text);
    const single=action!=='搜'&&items?.length===1&&items[0];
    const code=single&&codeFor(codes,single);
    if(code&&resolved.has(identity(action,code)))continue;
    if(rows.length>=maxTargets)return limited(i,'本次已查 '+maxTargets+' 项',single);
    if(conflict||!items.length){
      if(ctx.p.amends&&action==='搜'&&/^[PERCDT][1-9]\d*$/i.test(unquote(text)))target='第 '+(rows.length+1)+' 项';
      rows.push({action,target,status:conflict?'conflict':'missing',summary:conflict||'未在当前工程与选址范围内找到。',
        hint:conflict?'请核对代号或改用关键词查找。':'可换更短的核心词查找。'});
      continue;
    }
    const plan=proposal(ctx,expansion,snapshot.expansion,softSize-size);
    let {summary,status,hint}=evaluate(ctx,action,items,plan);
    if(size&&plan.size&&size+plan.size>softSize)return limited(i,'本次新增资料较长',single);
    size+=plan.size;
    changed||=plan.changed;
    plan.commit();
    if(single)resolved.add(identity(action,codeFor(codes,single)));
    const title=single?label(codes,single):target;
    if(!status&&!plan.changed&&!items.some(item=>item.letter==='R')){
      if(summary==='已列正文。')summary='本轮卷宗已完整列出正文。';
      else if(summary.startsWith('已列'))summary='本轮卷宗已完整列出'+summary.slice(2);
      else summary='本轮卷宗已列出。'+summary;
    }
    rows.push({action,target:title,status:status||(plan.changed?'added':'complete'),summary,...(hint&&{hint})});
  }
  return {rows,changed,expansion};
}
