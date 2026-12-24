# 在分类、活动、环境中按名和编号查找

[查阅机制](../mechanism.md)　[复审入口](../README.md)

取自本机 v20261224.4 的 `ui/workshop/research-materials.mjs`。以下是供审阅的文字副本，行号按当日安装文件。只包含程序定义，不含运行时的个人设置。

## 第 1 至 213 行

~~~~text
// HD-STUDIO-MATERIAL-LOOKUP · 按本体目录查公开资料，工程稿件按当轮原顺序取号。
import {createSharedMaterials} from '../../src/shared-materials.js';
import {createBaselineEngine} from '../../src/baseline.js';
import {materialPackageId} from '../../src/material-library.js';
import {buildMaterialsModel} from '../materials.js';
import {archivedCategory,projectMaterials,supportsTerms} from './materials.mjs';

const japanese=new WeakMap();
const layers={TN:'环境',EV:'活动',IN:'场馆与店铺',EX:'街区与户外'};
const spatial=row=>row.layer==='IN'||row.layer==='EX';
function sameSource(env,p){
  const source=env.editorSource?.();
  if(source?.base)return source.base.id===p.mapId;
  if(source?.regions||env.geo?.source)return p.mapId==='japan';
  return true;
}
const typed=row=>spatial(row)?'分类':layers[row.layer];
const pathText=parts=>parts.join(' / ');
const key=text=>String(text??'').trim().replace(/\s*(?:\/|／|>|→|›)\s*/g,' / ').toLowerCase();

function index(rows){
  const byId=new Map(rows.map(row=>[row.id,row]));
  const roots=[];
  for(const row of rows){
    row.children=[];
    row.parent=byId.get(row.parentId);
  }
  for(const row of rows)(row.parent?.children||roots).push(row);
  function visit(row,path){
    const names=[...path,row.name];
    row.full=pathText(names);
    row.keys=new Set(names.map((_,i)=>key(pathText(names.slice(i)))));
    if(row.code)row.keys.add(key(row.code));
    row.count=Number(row.category?!row.tag:row.entry&&!row.slice);
    row.pieces=row.pieces||0;
    for(const child of row.children){
      visit(child,names);
      if(!row.category||child.category)row.count+=child.count;
      row.pieces+=child.pieces;
    }
  }
  for(const root of roots)visit(root,[]);
  return {rows,roots};
}

async function japanIndex(emptyRuntime,regions){
  const read=async name=>{
    const response=await regions.materials(new URL('../../data/materials/'+name+'.json',import.meta.url));
    if(!response.ok)throw Error('日本内置资料读取失败 '+name+'（'+response.status+'）');
    return response.json();
  };
  const [bundledRelease,...otherBundledReleases]=await Promise.all([
    'japan-ev-SDQ20261126.4','japan-venues-gemini-v2','japan-outdoor-gemini-v2'
  ].map(read));
  const library=createSharedMaterials({mapId:'japan',bundledRelease,otherBundledReleases,
    transportFor:()=>({read:async()=>null,write:async()=>{throw Error('内置资料只读。');}})});
  await library.load();
  const data={...emptyRuntime,usesOfficialJapanEvents:true,usesOfficialJapanVenues:true,sharedMaterials:library.registration()};
  await library.ensureBodies(Object.keys(data.sharedMaterials.fragments).map(id=>materialPackageId(id)),data);
  const model=buildMaterialsModel(createBaselineEngine(data)),rows=[];
  for(const n of model.nodes.values()){
    if(!model.termNodes.has(n.id)||!['material-category','material-subject'].includes(n.kind))continue;
    const category=spatial(n);
    const item={id:n.id,name:n.name,layer:n.layer,parentId:n.parentId,code:n.shortNumber,
      typeId:category?n.categoryId:null,category,tag:n.spatialKind==='material_tag',
      entry:n.kind==='material-subject',body:model.library.fragments[n.fragmentId]?.body};
    rows.push(item);
    for(const id of n.sliceIds||[]){
      const slice=model.nodes.get(id),fragment=model.library.fragments[slice.fragmentId];
      if(!slice.shortNumber)item.body=fragment.body;
      else rows.push({id,parentId:n.id,code:slice.shortNumber,name:fragment.title||slice.name,layer:n.layer,
        entry:true,slice:true,pieces:1,body:fragment.body});
    }
  }
  return index(rows);
}

export async function prepareMaterialIndex(env,p){
  if(p.mapId!=='japan')return;
  if(japanese.has(env))return japanese.get(env).pending;
  const source=env.editorSource?.(),regions=source?.regions||env.geo?.source;
  if(!source?.emptyRuntime||!regions?.materials)return;
  const record={};
  record.pending=japanIndex(source.emptyRuntime,regions).then(catalogue=>{record.catalogue=catalogue;})
    .catch(error=>{japanese.delete(env);throw error;});
  japanese.set(env,record);
  await record.pending;
}

// 分类条目排序与规划别名的原顺序不同。旧分类附片不展开，但原来占用的 T 号保留。
function current(env,p){
  if(p.mapId==='japan'&&japanese.get(env)?.catalogue)return japanese.get(env).catalogue;
  const editable=supportsTerms(p),source=projectMaterials(p);
  const numbers=new Map((p.materials?.types||[]).map((row,i)=>[row.id,'C'+(i+1)]));
  const types=source.types.length||editable||!sameSource(env,p)?source.types:env.types||[];
  const rows=types.filter(spatial).map(t=>({id:'c:'+t.id,typeId:t.id,name:t.name,layer:t.layer,
    parentId:t.parentId&&'c:'+t.parentId,category:true,code:editable?numbers.get(t.id):t.number}));
  const areas=new Map(source.regions.map(r=>[r.id,pathText(r.path)]));
  for(const [i,t] of source.terms.entries()){
    if(archivedCategory(t))continue;
    const owner=t.typeId&&source.typeById.get(t.typeId);
    const parentId=t.baseId?'t:'+t.baseId:owner&&'c:'+owner.id;
    const layer=owner?.layer||t.layer||(t.kind==='event'?'EV':'TN');
    const detail=[areas.get(t.regionId),t.schedule,t.leadOnly?'仅预热':t.leadDays?'预热 '+t.leadDays+' 天':'',
      [t.startTime,t.endTime].filter(Boolean).join(' 至 ')].filter(Boolean).join('  ');
    rows.push({id:'t:'+t.id,parentId,name:t.sliceLabel||t.title,layer,detail,code:editable?'T'+(i+1):'',
      entry:true,slice:!!t.baseId,pieces:Number(!!t.baseId),body:t.body});
  }
  return index(rows);
}

const nature=row=>row.tag?'资料标签':row.category?'点位分类':!row.entry?'目录':
  row.slice?'条件片':spatial(row)?'分类常驻':layers[row.layer]+'词条';
function quantities(rows){
  const direct=rows.filter(c=>c.category&&!c.tag).length;
  const groups=rows.filter(c=>!c.category&&!c.entry).length;
  const tags=rows.filter(c=>c.tag).length;
  const terms=rows.filter(c=>c.entry&&!c.slice).length;
  const pieces=rows.filter(c=>c.slice).length;
  return [direct&&direct+' 类',tags&&tags+' 个标签',groups&&groups+' 个目录',terms&&terms+' 条',pieces&&pieces+' 片'].filter(Boolean).join('、');
}
function stat(row,byLevel=false){
  if(!row.children.length)return '';
  const parts=['直属 '+quantities(row.children)];
  if(byLevel){
    let tier=row.children;
    for(let i=2;tier.length;i++){
      tier=tier.flatMap(c=>c.children);
      if(tier.length)parts.push('第 '+i+' 层 '+quantities(tier));
    }
  }else if(row.category&&!row.tag&&row.children.some(c=>c.category&&!c.tag))parts.push('含本级共 '+row.count+' 类');
  else if(!row.entry&&!row.category&&(row.pieces||row.children.some(c=>!c.category&&!c.entry)))
    parts.push('下方共 '+row.count+' 条'+(row.pieces?'、'+row.pieces+' 片':''));
  return parts.join('，');
}
const inTree=(row,root,full)=>({
  id:row.id,parent:row.parentId||'',name:row.name,kind:nature(row),code:row.code||'',
  count:row.children.length,stat:stat(row,true),scope:layers[row.layer],...(root?{path:row.full}:{}),
  ...(row.detail?{detail:row.detail}:{}),...(full&&row.body?{body:row.body}:{})
});
export function materialOverview(env,p,known){
  const {roots,rows}=current(env,p);
  if(!rows.length&&!p.materials)return '';
  const output=[p.mapId==='japan'?'日本内置资料（只读）':supportsTerms(p)?'本工程资料':'本板块资料（只读）'];
  for(const [layer,name] of Object.entries(layers)){
    if(p.mapId==='japan'&&!japanese.get(env)?.catalogue&&!spatial({layer}))continue;
    const top=roots.filter(r=>r.layer===layer);
    const count=top.reduce((sum,r)=>sum+r.count,0);
    const pieces=top.reduce((sum,r)=>sum+r.pieces,0);
    const groups=top.filter(r=>!r.entry);
    const tagRoots=groups.filter(r=>r.tag).length;
    const tags=rows.filter(r=>r.layer===layer&&r.tag).length;
    const total=spatial({layer})?count+' 类'+(tags?'，另有 '+tags+' 个资料标签':''):count+' 条、'+pieces+' 片';
    const rootsText=groups.length?groups.length+' 个根目录'+(tagRoots?'（'+(groups.length-tagRoots)+' 个分类根、'+tagRoots+' 个标签根）':'')+'，':'';
    output.push(name+'  '+rootsText+total+'　类型“'+typed({layer})+'”');
    const rest=groups.filter(r=>!known?.has(r.id));
    if(rest.length<groups.length)output.push('  其中 '+(groups.length-rest.length)+' 个根目录见补查目录');
    for(const r of rest)output.push('  '+[p.mapId==='japan'&&r.code,r.name+'〔'+nature(r)+'〕',stat(r)].filter(Boolean).join('  '));
    if(top.length>groups.length)output.push('  本层另有 '+(top.length-groups.length)+' 条，可按名称或层名查。');
  }
  return output.join('\n');
}

function label(row,full){
  const details=[row.code,layers[row.layer],row.full,nature(row),stat(row),row.detail].filter(Boolean);
  return details.join(' ')+(full&&row.body?'\n'+row.body:'');
}

export function materialSearch(env,p,query){
  const raw=typeof query==='string'?query.trim():String(query?.名称??'').trim();
  const match=raw.match(/^(分类|环境|活动)\s*[:：]\s*(.*)$/);
  const kind=query?.类型||match?.[1],q=match?match[2]:raw;
  if(!q&&!kind)return {};
  const {rows,roots}=current(env,p);
  const pool=rows.filter(r=>!kind||typed(r)===kind);
  const text=key(q);
  const layer=Object.keys(layers).find(id=>layers[id]===q||id==='EV'&&q==='节庆');
  const matches=pool.filter(r=>r.keys.has(text));
  const exact=matches.filter(r=>!r.entry||!matches.includes(r.parent));
  let hits=exact;
  if(!hits.length){
    hits=!text||layer?roots.filter(r=>(!layer||r.layer===layer)&&(!kind||typed(r)===kind)):
      pool.filter(r=>key(r.name).includes(text));
  }
  const output={};
  const add=(row,full=false)=>{
    const list=output[row.category&&!row.tag?'点位分类候选':'词条']||=[];
    list.push(label(row,full));
  };
  const single=exact.length===1,root=single?exact[0]:null;
  const depth=query?.层数||1;
  function visit(row,level){
    const full=query?.正文===true&&single&&(row===root||
      row.parent===root&&row.entry&&(root.category||p.mapId==='japan'&&row.slice));
    add(row,full);
    (output.目录??=[]).push(inTree(row,row===root||!level,full));
    if(level<depth)for(const child of row.children)visit(child,level+1);
  }
  if(single)visit(root,0);
  else if(layer&&!exact.length&&hits.length){
    output.总目录={name:layers[layer],stat:stat({children:hits},true),ids:hits.map(r=>r.id)};
    for(const item of hits)visit(item,1);
  }
  else for(const row of hits)add(row);
  if(text&&!layer&&!exact.length&&(!kind||kind==='分类')&&!hits.some(r=>r.category)&&sameSource(env,p)){
    for(const t of env.searchTypes?.(q)||[]){
      const row=pool.find(r=>r.typeId===t.id);
      if(row&&(!t.name||t.name===row.name))add(row);
      else if(!rows.length&&!supportsTerms(p))(output.点位分类候选||=[]).push(t.name);
    }
  }
  return output;
}
~~~~
