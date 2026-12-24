# 地图父链、点名、片区和自动目录

[查阅机制](../mechanism.md)　[复审入口](../README.md)

取自本机 v20261224.4 的 `ui/workshop/research-places.mjs`。以下是供审阅的文字副本，行号按当日安装文件。只包含程序定义，不含运行时的个人设置。

## 第 1 至 226 行

~~~~text
// HD-STUDIO-PLACE-RESEARCH · 地图按本次选址读取，工程内的地点始终取当前稿。
import {placeDistanceMeters} from '../../src/canonical-places.js';
import {pathOf,categoryName} from './ledger.mjs';
import {areasOf,directoryRows,loadArea,requireProjectPlaces,sitesOf} from './sites.mjs';

export async function preparePlaceIndex(env,p){
  if(p.boardName)return;
  await requireProjectPlaces(env,p);
  await Promise.all(areasOf(env,p).map(id=>loadArea(env,id,{includeReserve:true})));
}

const key=value=>String(value??'').normalize('NFKC').replace(/\s+/g,'').toLowerCase();
function directory(env,p){
  const all=new Map();
  const project=new Map(env.current(p).map(r=>[r.id,r]));
  for(const row of [...directoryRows(env,p),...project.values()])all.set(row.id,row);
  const children=new Map();
  const parent=row=>row.parentId||env.parentOf(row)||'';
  for(const row of all.values()){
    const id=parent(row);
    if(!children.has(id))children.set(id,[]);
    children.get(id).push(row);
  }
  const below=id=>children.get(id)||[];
  const path=id=>pathOf(env,p,id).join(' / ');
  function nature(row){
    if(!row.id)return '板块顶层';
    if(project.has(row.id)&&env.typeById&&p.jobs)return categoryName(env,p,row);
    if(row.type&&row.displayType&&row.type!==row.displayType)return row.type+'｜目录分类 '+row.displayType;
    return row.displayType||row.type||env.typeById?.get(row.typeId)?.name||'未分类';
  }
  // HD-DESK-AREA-PEERS · 先由实际归属找同级片区，定位点仅供内部排序，不能改变路径。
  function peers(center){
    const result=[],seen=new Set();
    const point=r=>({coordinates:r.coordinates||r.areaAnchor});
    let row=center;
    while(row?.id&&!seen.has(row.id)){
      seen.add(row.id);
      const owner=parent(row);
      if(owner&&row.kind==='life_area'&&row.livingAreaRole){
        const items=below(owner).filter(x=>x.id!==row.id&&x.kind==='life_area'&&x.livingAreaRole===row.livingAreaRole);
        const origin=point(center).coordinates?point(center):point(row);
        const distance=x=>placeDistanceMeters(origin,point(x));
        if(items.length)result.push({owner:path(owner),ownerId:owner,focus:row.name,
          items:items.sort((a,b)=>distance(a)-distance(b)).map(x=>({
            id:x.id,name:x.name,count:below(x.id).length,...(x.areaIntro?{intro:x.areaIntro}:{})
          }))});
      }
      row=all.get(owner);
    }
    return result;
  }
  function entry(row){
    const kids=below(row.id??'');
    return {id:row.id,路径:path(row.id),性质:nature(row),下辖:kids.map(x=>x.name),下辖统计:kids.map(x=>below(x.id).length)};
  }
  // HD-DESK-TIERS · 统计来自完整目录，和预览可见几行、查阅展开几层相互独立。
  const levels=new Map();
  function counts(id){
    if(levels.has(id))return levels.get(id);
    const kids=below(id),sizes=kids.length?[kids.length]:[];
    levels.set(id,sizes);
    for(const child of kids)counts(child.id).forEach((n,i)=>{sizes[i+1]=(sizes[i+1]||0)+n;});
    return sizes;
  }
  function node(row){
    const id=row.id??'',sizes=counts(id),count=sizes[0]||0;
    const stats=sizes.map((n,i)=>(i?'第 '+(i+1)+' 层 ':'直属 ')+n+' 处');
    if(sizes.length>1)stats.push('各层合计 '+sizes.reduce((n,m)=>n+m)+' 处');
    return {id:'p:'+id,parent:row.id?'p:'+parent(row):'',place:row.id,name:row.name,kind:nature(row),
      count,stat:stats.join('，'),built:project.has(row.id),...(row.areaIntro?{detail:row.areaIntro}:{})};
  }
  function tree(row,depth){
    const nodes=[],seen=new Set();
    function visit(item,level){
      if(seen.has(item.id))return;
      seen.add(item.id);
      const n=node(item);
      if(!level)n.path=path(item.id);
      nodes.push(n);
      if(level<depth)for(const next of below(item.id??''))visit(next,level+1);
    }
    visit(row,0);
    return nodes;
  }
  return {all,parent,below,path,entry,node,tree,peers};
}

function named(rows,text){
  const matches=new Map();
  for(const row of rows){
    const name=key(row.name);
    if(!name||!text.includes(name))continue;
    if(!matches.has(name))matches.set(name,[]);
    matches.get(name).push(row.id);
  }
  const names=[...matches.keys()].sort((a,b)=>b.length-a.length),ids=[];
  for(let at=0;at<text.length;at++){
    const word=names.find(name=>text.startsWith(name,at));
    if(!word)continue;
    ids.push(...matches.get(word));
    at+=word.length-1;
  }
  return ids;
}

export function placeOverview(env,p,current,question='',coverage,known,hints=new Set()){
  const {all,parent,below,path,node,peers}=directory(env,p),focus=new Set(),preferred=new Map();
  function expand(id){
    for(const group of peers(all.get(id))){
      if(below(group.ownerId).length>16)preferred.set(group.ownerId,group.items.map(x=>x.id));
    }
    const chain=[];
    while(id&&all.has(id)&&!focus.has(id)&&!chain.includes(id)){
      chain.unshift(id);
      id=parent(all.get(id));
    }
    for(const part of chain)focus.add(part);
  }
  for(const {parent,anchor} of sitesOf(p)){expand(parent);expand(anchor);}
  expand(current);
  for(const id of named(all.values(),key(question)+'\n'+key(p.goal)))expand(id);
  const lines=[];
  function list(row,depth){
    const id=row.id??'',n=node(row),title=path(row.id),kids=below(id);
    const order=preferred.get(id);
    const shortlist=order?new Set([...order,...kids.map(c=>c.id)].slice(0,16)):null;
    const head=kids.filter((child,i)=>focus.has(child.id)||
      !hints.has(child.id)&&(shortlist?shortlist.has(child.id):i<16));
    if(known?.get(n.id)?.children.length===kids.length){
      // 已列齐的仅是本级。首批看过的更深一层仍须送到正式稿。
      if(depth)lines.push('  '.repeat(depth)+n.name+'〔'+n.kind+'〕  见补查目录');
      for(const x of kids)if(focus.has(x.id))list(x,depth?depth+1:0);
      return;
    }
    const prefix='  '.repeat(depth);
    coverage?.push({id:n.id,place:n.place,path:title,total:kids.length,shown:head.length,stat:n.stat});
    const elsewhere=kids.filter(x=>!focus.has(x.id)&&hints.has(x.id)).length;
    const more=kids.length>head.length+elsewhere?'　（仅预览部分直属名称，可按路径查全）':elsewhere?'　（同级片区另列）':'';
    lines.push(prefix+(depth?n.name:title)+'〔'+n.kind+'〕  '+(n.stat||'无下辖')+more+(n.detail?'  '+n.detail:''));
    for(const x of head){
      if(focus.has(x.id))list(x,depth+1);
      else{
        const part=node(x);
        lines.push(prefix+'  '+part.name+'〔'+part.kind+'〕'+(part.count||x.kind==='life_area'?'  直属 '+part.count+' 处':'  无下辖')+(part.detail?'  '+part.detail:''));
      }
    }
  }
  if(p.boardName)list({id:null,name:p.boardName},0);
  else for(const id of focus)if(!focus.has(parent(all.get(id))))list(all.get(id),0);
  if(lines.length)lines.unshift('地图归属（自动预览，按直接上级缩进。直属为第 1 层，统计从各自行向下数）');
  return lines.join('\n');
}

function result(rows,info='',around=false,tree,groups=[]){
  return Object.defineProperties(rows,{说明:{value:info},圈层:{value:around?groups:undefined},目录:{value:tree}});
}

// 先认完整现名，保留「水元公园周边」这类地点。
function resolve(rows,partsOf,text,around){
  const exact=rows.filter(row=>key(row.name)===text);
  if(exact.length)return {matches:exact,around};
  const parts=text.split(/[\/>›→]/).filter(Boolean);
  const leaf=parts.pop()||'';
  // 连写、分隔或混写的每一段都沿同一条父链核对，不能把先后次序倒过来。
  function fits(path,labels=parts){
    let end=path.length;
    for(let j=labels.length-1;j>=0;j--){
      let rest=labels[j];
      while(rest&&end){
        const name=path[--end];
        if(!name||!rest.endsWith(name))continue;
        rest=rest.slice(0,-name.length);
        if(rest.length>1)rest=rest.replace(/的$/,'');
      }
      if(rest)return false;
    }
    return true;
  }
  // “葛饰区水元公园周边”也是完整的地点名。先核对现名与实际父链，再读动作后缀。
  function whole(name){
    if(!name)return [];
    const titles=rows.filter(row=>key(row.name)===name&&(!parts.length||fits(partsOf(row).slice(0,-1))));
    if(titles.length)return titles;
    const labels=[...parts,name];
    return rows.filter(row=>{
      const last=key(row.name);
      return last&&last!==name&&name.endsWith(last)&&fits(partsOf(row),labels);
    });
  }
  const title=whole(leaf);
  if(title.length)return {matches:title,around};
  const suffix=leaf.match(/的?(周边|附近|下辖)$/);
  if(suffix&&suffix[1]!=='下辖')around=true;
  const name=suffix?leaf.slice(0,suffix.index):leaf;
  if(suffix){
    const plain=whole(name);
    if(plain.length)return {matches:plain,around};
  }
  const matches=name?rows.filter(row=>key(row.name).includes(name)&&(!parts.length||fits(partsOf(row).slice(0,-1)))):[];
  return {matches,around,partial:true};
}

export function placeSearch(env,p,query){
  const text=key(typeof query==='string'?query:query?.名称);
  const peersOnly=['同级片区','周边','附近'].includes(query?.类型);
  if(!text)return result([],'请指定地点名称或路径。',peersOnly);
  const {all,path,entry,tree,peers}=directory(env,p),rows=[...all.values()];
  if(p.boardName&&text.replace(/的?(下辖|周边|附近)$/,'')===key(p.boardName)&&!rows.some(r=>key(r.name)===text)){
    rows.push({id:null,name:p.boardName});
  }
  const partsOf=row=>[...(p.boardName?[]:['日本']),...pathOf(env,p,row.id).map(key)];
  const {matches,around,partial}=resolve(rows,partsOf,text,peersOnly);
  if(!matches.length)return result([],'在当前工程和选址范围内未找到匹配地点。',around);
  if(!around){
    const one=matches.length===1&&!partial;
    return result(matches.map(entry),one?'':'仅列匹配路径，请按完整路径选定一处再展开。',false,
      one?tree(matches[0],query?.层数||1):undefined);
  }
  if(matches.length!==1||partial){
    const sample=matches.slice(0,4).map(row=>path(row.id)).join('、');
    return result([],'请按完整路径选定一处。匹配 '+matches.length+' 处。'+sample,true);
  }
  const groups=peers(matches[0]);
  return result([],groups.length?'':path(matches[0].id)+' 的归属路径中没有可列的同级片区。',true,undefined,groups);
}
~~~~
