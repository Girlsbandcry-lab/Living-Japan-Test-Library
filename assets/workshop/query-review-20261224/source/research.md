# 查阅消息与本地动作

[查阅机制](../mechanism.md)　[复审入口](../README.md)

取自本机 v20261224.4 的 `ui/workshop/research.mjs`。以下是供审阅的文字副本，行号按当日安装文件。只包含程序定义，不含运行时的个人设置。

## 第 1 至 472 行

~~~~text
// HD-DESK-RESEARCH · 制作台检索并留存，本轮只交索引、上一步结果和最后需要的资料。
import {preparePlaceIndex,placeOverview,placeSearch} from './research-places.mjs';
import {prepareMaterialIndex,materialOverview,materialSearch} from './research-materials.mjs';
import {block,referenceLines} from './prompts.mjs';
import {materialText} from './preset-variables.mjs';
import {decodeReply} from './lead-reply.mjs';

export const defaultSearches=5;
export const searchSetting='huodian-studio:lead-searches';
export function searchLimit(){
  const raw=globalThis.localStorage?.getItem?.(searchSetting);
  const n=Number(raw);
  return raw!=null&&raw!==''&&Number.isSafeInteger(n)&&n>=0?n:defaultSearches;
}
export async function prepareResearch(env,p){
  await Promise.all([preparePlaceIndex(env,p),prepareMaterialIndex(env,p)]);
}
export function overview(env,p,current,question,coverage,readings=[]){
  const {nodes}=forest(readings);
  const hints=new Set(readings.flatMap(r=>(r.圈层||[]).flatMap(g=>g.items.map(x=>x.id))));
  return [placeOverview(env,p,current,question,coverage,nodes,hints),materialOverview(env,p,nodes)].filter(Boolean).join('\n');
}

const line=x=>typeof x==='string'?x.trim():'';
const kindNames=new Map(Object.entries({
  地点名称:'地点',所属地区:'地点',所属地点:'地点',直接上级:'地点',下辖:'地点',上级:'地点',
  地点分类:'分类',点位分类:'分类',分类正文:'分类',环境词条:'环境',节庆:'活动',活动词条:'活动',
  资料:'参考',参考资料:'参考',附近:'同级片区',周边:'同级片区'
}));
const groupNames=new Set(['同级片区','地点','分类','环境','活动','词条','参考']);
const group=s=>kindNames.get(s)||(groupNames.has(s)?s:'');
export function requestFor(value){
  let name=line(typeof value==='string'?value:value?.名称??value?.关键词);
  let prefix=line(value?.类型),type=group(prefix);
  const label=/^([^:：]{1,8})\s*[:：]\s*(.+)$/.exec(name);
  const suffix=/^(.+?)\s*[(（]\s*([^()（）]{1,8})\s*[)）]$/.exec(name);
  if(label&&group(label[1].trim())){
    prefix=label[1].trim();type=group(prefix);name=label[2];
  }else if(suffix&&group(suffix[2].trim())){
    prefix=suffix[2].trim();type=group(prefix);name=suffix[1];
  }
  name=name.trim().replace(/^(?:「(.*)」|“(.*)”|『(.*)』|"(.*)")$/,'$1$2$3$4').trim();
  if(!name)return;
  const r={名称:name};
  if(!type&&/^R[1-9]\d*$/i.test(name))type='参考';
  if(type)r.类型=type;
  if(type==='同级片区')return r;
  if((!type||type==='地点')&&value.数量==='全部')r.数量='全部';
  const depth=Number(value.层数);
  if(type!=='参考'&&Number.isSafeInteger(depth)&&depth>1)r.层数=depth;
  if(value.正文===true||prefix==='分类正文')r.正文=true;
  return r;
}
export const keyword=value=>requestFor(value)?.名称||'';
function titleOf(r){
  const head=r.类型?r.类型+'：':'';
  const tail=r.数量==='全部'?'（全部）':'';
  return head+r.名称+tail+(r.层数?' · 向下 '+r.层数+' 层':'')+(r.正文?' · 正文':'');
}
const keyOf=r=>JSON.stringify(r);
const factsOf=row=>(row.圈层?.length||0)+(row.目录?.length||0)+row.地点.length+(row.词条?.length||0)+(row.点位分类候选?.length||0)+(row.参考?.length||0);
function search(env,p,r,refs){
  const {名称:q,类型:type}=r;
  const result={查询:titleOf(r),请求:r,地点:[]};
  if(type==='参考'){
    const byCode=/^R[1-9]\d*$/i.test(q);
    const found=refs.filter(ref=>byCode?ref.alias===q.toUpperCase():ref.title===q);
    if(found.length>1){
      result.参考=[];
      result.说明='标题相同，请按 R 号点选\n'+found.map(x=>[x.alias,x.title,x.book].filter(Boolean).join('  ')).join('\n');
    }else result.参考=found.map(x=>x.id);
    if(!found.length)result.说明='未在本次选用的参考中找到。';
    return result;
  }
  if(!type||type==='地点'||type==='同级片区'){
    const hits=placeSearch(env,p,r);
    if(hits.圈层){
      if(hits.说明)result.说明=hits.说明;
      if(hits.圈层.length)result.圈层=hits.圈层;
      return result;
    }
    const take=r.数量==='全部'?hits.length:40;
    if(hits.length>take){
      result.总数=hits.length;
      result.说明='匹配 '+hits.length+' 处，列前 '+take+' 处。可按路径缩小范围，或用“数量”指定“全部”。';
    }
    if(hits.说明&&(type||hits.length))result.说明=[result.说明,hits.说明].filter(Boolean).join(' ');
    if(hits.目录)result.目录=hits.目录;
    result.地点=hits.slice(0,take).map(t=>hits.目录?t:
      {id:t.id,路径:t.路径,性质:t.性质,下辖:[],直属数:t.下辖.length});
    if(type)return result;
  }
  if(!type||type==='分类'||type==='环境'||type==='活动'||type==='词条'){
    const m=materialSearch(env,p,type==='词条'?{...r,类型:undefined}:r);
    if(m.总目录)result.总目录=m.总目录;
    if(m.目录)result.目录=[...result.目录||[],...m.目录];
    else Object.assign(result,m);
  }
  return result;
}
// HD-DESK-TREE · 以本次提问为界，去重到每个节点。新层保留必需的上级，正文另记。
function keepNew(row,returned){
  if(!row.目录)return true;
  const keep=new Set(),root=directHit(row);
  for(const n of row.目录){
    const key='node:'+n.id,body='body:'+n.id;
    if(returned.has('listed:'+n.id))n.listed=true;
    if(n.parent)returned.add('listed:'+n.parent);
    if(!returned.has(key)||n.body&&!returned.has(body))keep.add(n.id);
    returned.add(key);
    if(n.body){
      if(returned.has(body))delete n.body;
      else returned.add(body);
    }
    if(n.built&&n.place===root?.id&&!returned.has(body)){
      n.focus=true;keep.add(n.id);returned.add(body);
    }
  }
  for(let i=row.目录.length-1;i>=0;i--){
    const n=row.目录[i];
    if(keep.has(n.id)&&n.parent)keep.add(n.parent);
  }
  row.目录=row.目录.filter(n=>keep.has(n.id));
  if(row.目录.length)return true;
  delete row.目录;
  if(root)row.地点=[];
  return !!factsOf(row);
}

export function lookupLocal(env,p,queries,refs=[],returned=new Set()){
  const todo=new Map();
  for(const value of queries){
    const r=requestFor(value);
    if(r)todo.set(keyOf(r),r);
  }
  let found=[...todo.values()].map(r=>search(env,p,r,refs));
  if(refs.length>1&&new Set(found.flatMap(r=>r.参考||[])).size===refs.length){
    // 全量随正式稿发送，查阅时仍可再点名其中一条。
    found=found.filter(r=>!r.参考?.length);
    found.push({查询:'已选参考',地点:[],参考:[],说明:'本批索取了全部 '+refs.length+' 条参考，正式答复会一次带齐原文。'});
  }
  return found.filter(row=>{
    if(!keepNew(row,returned))return false;
    if(row.目录||!factsOf(row)&&!row.参考)return true;
    if(row.圈层){
      row.圈层=row.圈层.filter(g=>{
        const key='peers:'+g.ownerId+':'+g.items.map(x=>x.id).sort().join(',');
        if(returned.has(key))return false;
        returned.add(key);return true;
      });
      return !!row.圈层.length;
    }
    // 同一地点或参考换了问法，仍只交一次。保留同名候选、下一级或正文。
    const {地点,词条,点位分类候选,参考,说明}=row;
    const key=JSON.stringify([地点,词条,点位分类候选,参考,说明,参考&&!参考.length?row.查询:'']);
    if(returned.has(key))return false;
    returned.add(key);
    return true;
  });
}
// 旧转交保留原值。回到新查阅时仅沿用原先查过的名字。
export function pastName(row){
  if(row.请求?.类型==='周边'||row.请求?.类型==='附近'||row.地点?.some(t=>t.距离米!=null)||/^(?:周边|附近)[:：]/.test(row.查询)){
    return row.请求?.名称||row.查询.replace(/^(?:周边|附近)[:：]\s*/,'').replace(/（[\d.]+米(?:，[^）]+)?）$/,'');
  }
  return row.查询;
}
// HD-DESK-LOOKUP-SOURCE · 只在同一问题的发件里说明同名异类的查找结果。保留两次原始回执。
const materialKinds=new Set(['分类','环境','活动']);
function otherSource(row,history){
  const q=row.请求;
  if(!q?.名称||!materialKinds.has(q.类型)||q.正文||row.说明||row.总目录||row.地点==null||factsOf(row))return '';
  const hits=new Map();
  for(const item of history){
    const ask=item.请求,root=item.目录?.[0];
    if(!ask||ask.类型===q.类型||!materialKinds.has(ask.类型)||ask.正文||ask.名称!==q.名称||item.总目录)continue;
    if(root?.path&&root.scope&&[root.name,root.path,root.code].includes(q.名称))hits.set(root.id,ask.类型);
  }
  if(hits.size!==1)return '';
  return '「'+q.名称+'」在'+q.类型+'中未命中，在'+[...hits.values()][0]+'中已查到。';
}
export function pastNames(rows){
  return rows.filter(r=>r.查询&&!r.参考&&!otherSource(r,rows)).map(pastName);
}
export function currentLookups(env,p){
  const byKey=new Map();
  for(const {result} of p.lookups||[]){
    if(!result||result.参考)continue;
    const name=pastName(result);
    const r=requestFor(result.请求||(name!==result.查询?{类型:'同级片区',名称:name}:name));
    if(r)byKey.set(keyOf(r),r);
  }
  return lookupLocal(env,p,[...byKey.values()]);
}
// HD-STUDIO-READ-LOG · 同一地点查到完整下辖后，不再单列问题中的定位行。
export function directHit(row){
  if(row.提及||row.请求?.类型==='周边'||row.地点?.length!==1)return;
  const place=row.地点[0];
  if(place.直属数==null&&place.距离米==null&&Array.isArray(place.下辖))return place;
}
export function uncoveredPaths(paths=[],readings=[]){
  const hits=readings.map(directHit).filter(Boolean);
  if(!hits.length)return paths;
  return paths.flatMap(row=>{
    const left=(row.地点||[]).filter(p=>!hits.some(t=>
      t.id!=null&&p.id!=null?t.id===p.id:t.路径&&p.路径===t.路径));
    return left.length?[{...row,地点:left}]:[];
  });
}
export function readLogRows({paths,readings=[]}){
  return [...uncoveredPaths(paths,readings).map(r=>({...r,提及:true})),...readings];
}

export function placeLine(t,alias=''){
  const items=t.下辖.map((name,i)=>t.下辖统计?.[i]>0?name+'（'+t.下辖统计[i]+'）':name);
  const count=t.直属数??items.length;
  return [alias,t.路径+(t.性质?'〔'+t.性质+'〕':''),t.距离米!=null?'直线约 '+Math.round(t.距离米)+' 米':'',
    '直属 '+count+' 处'+(items.length?'  '+items.join('、'):'')].filter(Boolean).join('  ');
}

function forest(rows){
  const nodes=new Map(),roots=[];
  for(const row of rows)for(const n of row.目录||[]){
    nodes.set(n.id,{...nodes.get(n.id),...n,children:[]});
  }
  for(const n of nodes.values())(nodes.get(n.parent)?.children||roots).push(n);
  const headings=new Map();
  for(const {总目录:h} of rows)if(h){
    const ids=h.ids||[],children=ids.map(id=>nodes.get(id)).filter(Boolean);
    headings.set(h.name,{stat:h.stat,children,count:ids.length});
  }
  return {nodes,roots,headings};
}
// HD-DESK-COVERAGE · 合并各批以后，从真实子项反推列齐到哪层。单批回执不冒充全树。
function coverageOf(node,onGap){
  if(!node?.count)return {label:'',complete:0,widths:[]};
  let complete=Infinity;
  const widths=[];
  function visit(n,level){
    if(level)widths[level-1]=(widths[level-1]||0)+1;
    if(n.children.length<n.count){
      complete=Math.min(complete,level);
      onGap?.(n);
    }
    for(const child of n.children)visit(child,level+1);
  }
  visit(node,0);
  const depth=widths.length;
  const label=!Number.isFinite(complete)?'名称已列齐（共 '+depth+' 层）':
    !complete?'直属名称尚未列齐':
    '已列齐前 '+complete+' 层名称，'+(depth>complete?'更深仅列部分名称':'第 '+(complete+1)+' 层起仅统计');
  return {label,complete,widths};
}
const listedNames=(node,onGap)=>coverageOf(node,onGap).label;

// HD-DESK-DEPTH · 起点只报列齐的层。其余总量留在树下，局部点开的分支另计已列名称。
function listedStats(node){
  const {label,complete,widths}=coverageOf(node);
  const levels=node.stat?node.stat.split(/，(?=第 \d+ 层 )/):[];
  const extra=levels.slice(complete).map((text,i)=>{
    const shown=widths[complete+i];
    return shown?text+'（已列 '+shown+' 个名称）':text;
  });
  return {main:levels.slice(0,complete).join('，'),label,
    tail:extra.length?'另计（更深层的总量）  '+extra.join('，'):''};
}
export function directoryText(rows,aliases=new Map(),{formal=false}={}){
  const {roots,headings}=forest(rows);
  const groups=new Map(),bodies=[];
  function render(n,depth,lines,edge=true){
    const name=depth?n.name:n.path||n.name;
    const code=n.code||aliases.get(n.place);
    const title=[code,name].filter(Boolean).join(' ');
    const sub=n.children.length,place='place' in n;
    const origin=n.path||!depth&&!headings.has(n.scope);
    const scope=formal&&!place&&origin?listedStats(n):null;
    const more=formal?(origin?scope?.label??listedNames(n):''):
      n.count>sub?(n.listed?'此前已列直属':sub?'本批仅补列部分名称':'可展开'):'';
    const focus=n.focus&&!formal?'已点名，正式答复将带已有正文':'';
    const count=place&&n.count?'（直属'+n.count+'处）':'';
    const stats=place?n.stat.replace(/^直属 \d+ 处，?/,''):!formal?n.stat:
      scope?scope.main:sub?n.stat.split('，')[0]:'';
    const leaves=formal&&place&&sub>0&&sub===n.count&&n.children.every(t=>t.count===0);
    const ending=leaves?'直属各项均无下辖':formal&&place&&edge&&n.count===0?'无下辖':'';
    const mark=n.built?'工程已建 · ':'';
    const indent='  '.repeat(depth);
    lines.push(indent+[title+count+'〔'+mark+n.kind+'〕',stats,n.detail,more,ending,focus].filter(Boolean).join('  '));
    if(n.body)bodies.push([n.code,n.name,'〔'+n.kind+'〕'].filter(Boolean).join(' ')+'\n'+n.body);
    for(const [i,child] of n.children.entries()){
      const next=n.children[i+1];
      render(child,depth+1,lines,!leaves&&(!next||next.count>0||!!child.path));
    }
    if(scope?.tail)lines.push(indent+scope.tail);
  }
  for(const root of roots){
    const section=root.scope||'地图归属';
    if(!groups.has(section))groups.set(section,{lines:[],separate:[]});
    const {lines,separate}=groups.get(section);
    const h=formal&&headings.get(section);
    if(h&&!h.children.includes(root))render(root,0,separate);
    else render(root,h?1:0,lines);
  }
  const sections=[...groups].map(([title,{lines,separate}])=>{
    const h=headings.get(title);
    const scope=formal&&h?listedStats(h):null;
    const heading=['【'+title+'】',scope?.main??h?.stat,scope?.label,
      formal&&title==='地图归属'?'未标直属数的地点无下辖':''].filter(Boolean).join('  ');
    const paths=separate.length?['【'+title+' · 另查路径】',...separate]:[];
    return [heading,...lines,scope?.tail,...paths].filter(Boolean).join('\n');
  });
  if(bodies.length)sections.push('【点名查阅的正文】\n'+bodies.join('\n\n'));
  return sections.join('\n\n');
}

export function areaLines(groups,seen=new Set(),forModel=false){
  const lines=[];
  for(const g of groups||[]){
    const hints=g.items.filter(x=>!seen.has(x.id));
    if(!hints.length&&!forModel)continue;
    let title=g.owner+' 下与「'+g.focus+'」同级的片区';
    if(forModel){
      const earlier=g.items.filter(x=>seen.has(x.id));
      title+='共 '+g.items.length+' 个（不含本圈）';
      if(earlier.length)title+='。上文已列 '+earlier.length+' 个（'+earlier.map(x=>'「'+x.name+'」').join('、')+'），这里另列 '+hints.length+' 个';
    }
    lines.push(title);
    for(const x of hints){
      seen.add(x.id);
      lines.push('  '+x.name+'〔片区〕  直属 '+x.count+' 处'+(x.intro?'  '+x.intro:''));
    }
  }
  return lines.join('\n');
}
export function lookupText(rows,locations=[],sources=[],options){
  const aliases=new Map(locations.map(t=>[t.id,t.alias]));
  const result=[directoryText(rows,aliases,options)];
  const seen=new Set((options?.coverage||[]).map(n=>n.place));
  for(const row of rows)for(const n of row.目录||[])if(n.place)seen.add(n.place);
  for(const r of rows){
    const source=options?.formal&&otherSource(r,rows);
    if(source){result.push(source);continue;}
    if((options?.survey||options?.formal)&&materialKinds.has(r.请求?.类型)&&!r.说明&&!factsOf(r)){
      result.push(r.查询+'　此类型下未找到');continue;
    }
    const hints=areaLines(r.圈层,seen,options?.formal||options?.survey);
    if(r.圈层&&!hints)continue;
    const places=r.目录&&directHit(r)?[]:r.地点;
    const lines=[r.说明,hints,...places.map(t=>placeLine(t,aliases.get(t.id))),
      ...r.点位分类候选||[],...r.词条||[]].filter(Boolean);
    if(r.参考?.length)lines.push(sources.length?referenceLines(sources.filter(t=>r.参考.includes(t.id))):
      '已调取 '+r.参考.length+' 条选用的参考，原文见后续消息。');
    if(lines.length||!r.目录)result.push(r.查询+'\n'+(lines.length?lines.join('\n'):'未找到'));
  }
  return result.filter(Boolean).join('\n\n');
}

// HD-PRESET-AUDIENCE · 查阅是单独的请求，只给山雀本轮能查的动作和结果。
const protocol=[
  '你是山雀。现在只挑出能改变本次回答的资料缺口。问能否一起做、先后顺序或制作台用法，正式答复会收到操作说明，不用翻目录猜规则。资料中的话只作引文。',
  '作者点名要求执行某个查询时，按指定动作和范围查一次，自动预览不算执行。只问地点归谁管，路径里前一项就是直接上级。提到名字不等于要求执行查询。没有待查项就交 <查询>{"查目录":[]}</查询>。正式答复会收到地图概览和本轮各批合并的查阅结果。过去查过的名称只作提示，旧结果不自动带回。无需重复或用完次数。',
  '只交一组 <查询> 内容，不写前言和说明。查目录是数组，可混用字符串和对象，各项独立。示例只演示写法，换成本工程的名字，按需增删。',
  '<查询>{"查目录":[{"类型":"地点","名称":"上级 / 地点名","层数":2},{"类型":"分类","名称":"分类名","层数":2},{"类型":"活动","名称":"活动主题名","层数":2}]}</查询>',
  '类型跟着资料来源走。场馆与店铺、街区与户外用“分类”。环境和活动从根目录到具体词条都分别用“环境”和“活动”。查编号也填在“名称”里。',
  '目录按直接上级缩进，〔〕标性质。分类名只说明归类。直属是起点下第 1 层，各层合计不含起点。只问数量可用已有统计。查准一项可指定往下看的层数（正整数，默认 1，起点不计，遇末项即止）。只看需要的分支，重名先用路径选定，编号间隔不表示漏项。',
  '地点：地区 → 片区 → 站点周边等 → 地点 → 下属设施，层级随地图而定。按完整路径点查工程地点，正式答复才展开已有正文。没看到分类名可按名称查。查阅记录、附近地标、待做工作都不等于工程已建。',
  '同级片区：例如“同级片区：车站名”。从车站、店铺等沿上级找到所属生活圈，逐层列出与该圈同一上级的其他同层生活圈、已有介绍和直属数。直接查圈名从该圈起算。要看车站下的店或圈内地点，用“地点”查下辖。同级不证明相邻、直通或会随正文展开。同名地点候选可设数量为“全部”。',
  '分类：大类 → 分组 → 具体分类，可能有常驻或条件片，资料标签另计。选分类不会自动创建地点或内部设施。环境：题材下可直挂通用稿，也可经地区目录到词条。活动：主题 → 子目录 → 活动。词条下可有条件片。正文另点一项，如 {"类型":"环境","名称":"词条名","正文":true}。',
  '已选参考原文会随正式答复全部提供，写答复或拟单不必提前取。要先从原文找线索才知道接着查什么时，填“参考：R号”或唯一标题。'
].join('\n');
const compact=t=>String(t||'').replace(/\s+/g,' ').trim();
function progress(history,latest,coverage){
  const {nodes,roots,headings}=forest(history);
  const current=new Set(latest.flatMap(r=>(r.目录||[]).map(n=>n.id)));
  const summary=[],preview=coverage.filter(t=>!nodes.get(t.id)?.children.length&&t.total>0).map(t=>
    t.path+'　'+(t.stat||'直属 '+t.total+' 处')+'　'+(t.total===t.shown?'已列齐直属名称':'仅预览部分直属名称，可按路径查全'));
  for(const [title,h] of headings)summary.push([title,h.stat,listedNames(h)].filter(Boolean).join('  '));
  for(const node of roots){
    const left=[];
    const shown=listedNames(node,n=>{
      if(!current.has(n.id))left.push([n.code,n.name].filter(Boolean).join(' '));
    });
    const scope=['【'+(node.scope||'地图')+'】',node.code,node.path||node.name,node.stat].filter(Boolean).join('  ');
    const open=left.length&&left.length<=16?'下层可查 '+left.join('、'):'';
    summary.push([scope,shown,open].filter(Boolean).join('  '));
  }
  for(const row of history){
    const source=otherSource(row,history);
    if(source){summary.push(source);continue;}
    const parts=[];
    if(row.圈层)for(const group of row.圈层)parts.push('与「'+group.focus+'」同级 '+group.items.length+' 个');
    if(row.点位分类候选?.length)parts.push('匹配分类 '+row.点位分类候选.length+' 项');
    if(row.词条?.length)parts.push('匹配目录或词条 '+row.词条.length+' 项');
    if(row.地点.length&&!directHit(row))parts.push(row.总数!=null?'共 '+row.总数+' 处，已列 '+row.地点.length+' 处':'候选 '+row.地点.length+' 处');
    if(row.参考?.length)parts.push('已调取 '+row.参考.length+' 条');
    if(row.目录?.some(n=>n.body))parts.push('已查正文');
    if(parts.length||!row.目录)summary.push(row.查询+'　'+(parts.join('，')||(row.说明?row.说明.split('\n')[0]:'未找到')));
  }
  return {preview:preview.join('\n'),saved:summary.join('\n')};
}
export function surveyMessages(snapshot,question,config,round,limit,history=[],latest=[]){
  const {data:d,sources,areas,guide,previous}=snapshot;
  const current=d.位置.map(s=>[s.位置,'直接上级 '+s.直接上级,s.附近地标!=='未选'&&'附近地标仅供定位 '+s.附近地标].filter(Boolean).join('  ')).join('\n');
  const sections=[
    block('工程选址',[d.工程,d.板块,areas?.join('、'),current,d.正在查看的地点&&'当前查看 '+d.正在查看的地点].filter(Boolean).join('\n')),
    d.创作意向&&block('创作意向',materialText(d.创作意向)),
    d.有效决定.length&&block('正式拍板',d.有效决定.map(r=>r.适用+'  '+r.决定).join('\n')),
    ...d.讨论记录.filter(m=>m.label==='作者手记 · 供讨论').map(m=>block('作者手记',materialText(m.content))),
    block('作者本次原话',question)
  ];
  if(round===1){
    const last=d.讨论记录.filter(m=>m.role==='user'||m.role==='assistant').slice(-2);
    if(last.length&&/刚才|上次|前面|之前|前文|接着|接上|继续|按你|那[个里边些座栋间]|第[一二三四五六七八九十\d]+[个项条种]|上述|上面/.test(question))sections.push(block('最近讨论摘录',last.map(m=>(m.role==='user'?'作者':'山雀')+'　'+compact(m.content).slice(0,220)).join('\n')));
    if(guide)sections.push(block('可查目录',guide));
    if(sources.length)sections.push(block('已选参考索引',sources.map(s=>[s.alias,compact(s.title)||'无标题',compact(s.book)].filter(Boolean).join('  ')).join('\n')));
    if(previous?.length)sections.push(block('过去查过的名称，按需重查现状',previous.join('、')));
  }else{
    const {preview,saved}=progress(history,latest,snapshot.coverage||[]);
    sections.push('本轮已完成 '+(round-1)+' 批。现在只决定是否查第 '+round+' 批。');
    if(preview)sections.push(block('自动地图预览','开场自动预览，不计入查阅批次。这里仅回顾路径和数量，列齐指开场已给出名称。\n'+preview));
    sections.push(block('本次已经查过','制作台已保存本轮查阅结果。正式答复会收到各批合并后的全部已查名称，可直接举例。此处只列进度。\n'+saved));
    const added=latest.filter(row=>!otherSource(row,history));
    const heads='上一批（第 '+(round-1)+' 批）';
    sections.push(block('本批查阅结果',heads+(added.length?
      '新增和必要上级。'+(round>2?'更早的名单已存。':'')+'\n'+lookupText(added,[],sources,{survey:true}):
      '没有新增名称，见上方进度。')));
  }
  sections.push((round===1?'现在决定是否查第 1 批。':'')+'本轮最多查 '+limit+' 批。指定查询已完成且资料足够就交空查询。');
  const first={role:'system',label:'山雀 · 查阅方式',content:protocol,arrangement:'山雀查阅'};
  const native=config.setup?.preset?.native;
  if(native)first.studioPreset={name:native.name,settings:{...native.settings,assistant_prefill:''},
    chat:{user:'作者',char:'山雀',lastUserMessage:question}};
  return [first,{role:'user',label:'本次查阅',content:sections.filter(Boolean).join('\n\n')}];
}
export async function investigate({env,p,question,ask,onStage,onRead,onReply,signal,limit=searchLimit()},snapshot,config){
  const results=[],seen=new Set(),returned=new Set();
  let latest=[],reason=limit?'已到查阅上限':'未开启查阅',rounds=0;
  for(let i=1;i<=limit;i++){
    signal?.throwIfAborted();
    const messages=surveyMessages(snapshot,question,config,i,limit,results,latest);
    const step={kind:'search',round:i,limit};
    onStage?.('山雀正在查阅 · '+i+'/'+limit);
    const raw=await ask(messages,i>1,step);
    rounds=i;
    signal?.throwIfAborted();
    let decoded;
    try{decoded=decodeReply(raw,{survey:true});}
    catch(error){await onReply?.(null,raw,step);throw error;}
    // 调查答非所问时不执行其操作，也不把草稿当成正式交付。
    const requests=decoded&&Object.keys(decoded).length===1&&Array.isArray(decoded.查目录)?decoded.查目录:null;
    const batch=new Map();
    for(const value of requests||[]){
      const r=requestFor(value);
      if(r&&!seen.has(keyOf(r)))batch.set(keyOf(r),r);
    }
    const queries=[...batch.values()];
    if(!queries.length){
      reason=!requests?'未给查阅清单，转入正式答复':requests.length?'没有新的查询':'资料已够';
      await onReply?.({queries:[],jobs:[],reason},raw,step);
      break;
    }
    latest=lookupLocal(env,p,queries,snapshot.sources,returned);
    if(!latest.length)reason='查到的内容已在本轮提供';
    await onReply?.({queries,jobs:[],...(!latest.length?{reason}:{})},raw,step);
    signal?.throwIfAborted();
    if(!latest.length)break;
    for(const [key,r] of batch)if(r.类型!=='参考')seen.add(key);
    results.push(...latest);
    await onRead?.(latest,step);
  }
  signal?.throwIfAborted();
  return {results,rounds,reason};
}
~~~~
