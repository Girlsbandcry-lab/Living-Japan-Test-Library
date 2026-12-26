// HD-STUDIO-MATERIAL-LOOKUP · 按本体目录查公开资料，工程稿件按当轮原顺序取号。
import {createSharedMaterials} from '../../src/shared-materials.js';
import {createBaselineEngine} from '../../src/baseline.js';
import {materialPackageId} from '../../src/material-library.js';
import {BUILTIN_MATERIAL_CATEGORIES,isRetiredLegacyMaterialId} from '../../src/material-catalog.js';
import {isEnvironmentDirectory} from '../../src/material-subject-targets.js';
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
    row.full=names.join(' / ');
    for(const child of row.children){
      visit(child,names);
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
    const item={id:n.id,entityId:n.targetId||n.categoryId,builtin:true,name:n.name,layer:n.layer,parentId:n.parentId,
      typeId:category?n.categoryId:null,category,tag:n.spatialKind==='material_tag',
      entry:n.kind==='material-subject',body:model.library.fragments[n.fragmentId]?.body,fragment:model.library.fragments[n.fragmentId]};
    rows.push(item);
    for(const id of n.sliceIds||[]){
      const slice=model.nodes.get(id),fragment=model.library.fragments[slice.fragmentId];
      if(!slice.shortNumber){item.body=fragment.body;item.fragment=fragment;}
      else rows.push({id,entityId:fragment.id,builtin:true,parentId:n.id,name:fragment.sliceLabel||fragment.title||slice.name,layer:n.layer,
        entry:true,slice:true,body:fragment.body,fragment});
    }
  }
  return {...index(rows),library:model.library};
}

export async function prepareMaterialIndex(env,p){
  if(p.mapId!=='japan'||!supportsTerms(p))return;
  if(japanese.has(env))return japanese.get(env).pending;
  const source=env.editorSource?.(),regions=source?.regions||env.geo?.source;
  if(!source?.emptyRuntime||!regions?.materials)return;
  const record={};
  record.pending=japanIndex(source.emptyRuntime,regions).then(catalogue=>{record.catalogue=catalogue;})
    .catch(error=>{japanese.delete(env);throw error;});
  japanese.set(env,record);
  await record.pending;
}

function registeredIndex(categories,fragments=[],regions=[]){
  const nodes=new Map();
  const library={categories:Object.fromEntries(categories.map(t=>[t.id,t])),regions:Object.fromEntries(regions.map(r=>[r.id,r])),fragments};
  for(const t of categories){
    if(!layers[t.layer]||!t.id||!t.name||t.nodeRole==='material_tag'||t.spatialKind==='material_tag'||isRetiredLegacyMaterialId(t.id))continue;
    const category=spatial(t);
    nodes.set(t.id,{id:'base:'+t.id,entityId:t.id,name:t.name,layer:t.layer,builtin:true,
      parentId:t.parentId&&'base:'+t.parentId,category,typeId:category?t.id:null,
      entry:!category&&!isEnvironmentDirectory(library,t.id),body:t.body,selectable:t.selectable});
  }
  for(const f of fragments){
    const owner=nodes.get(f.categoryId);
    if(!owner||!f.id)continue;
    if(owner.category){
      if(f.ownBody)owner.body=f.body;
      else (owner.attached??=[]).push({name:f.sliceLabel||f.title,body:f.body});
      continue;
    }
    const id=f.subjectId||(owner.entry?owner.entityId:f.id);
    const parentId=Object.hasOwn(f,'subjectParentId')?f.subjectParentId&&'base:'+f.subjectParentId:owner.entry?owner.parentId:owner.id;
    if(!nodes.has(id))nodes.set(id,{id:'base:'+id,entityId:id,name:f.subjectName||f.title||owner.name,layer:owner.layer,
      builtin:true,parentId,entry:true});
    const main=nodes.get(id);
    if(f.environmentRole==='slice'||f.sliceLabel){
      if(id===f.id){main.body=f.body;main.fragment=f;}
      else nodes.set(f.id,{id:'base:'+f.id,entityId:f.id,parentId:main.id,name:f.sliceLabel||f.title||main.name,
        layer:main.layer,builtin:true,entry:true,slice:true,body:f.body,fragment:f});
    }else{main.body=f.body;main.fragment=f;}
  }
  return {...index([...nodes.values()]),library};
}

let immediateJapan;
function builtInIndex(env,p,source){
  if(p.mapId==='japan'){
    const ready=japanese.get(env)?.catalogue;
    if(ready)return ready;
    const extras=(env.types||[]).filter(t=>!source.typeById.has(t.id)&&!japanIds.has(t.id));
    if(extras.length&&sameSource(env,p))return registeredIndex([...BUILTIN_MATERIAL_CATEGORIES,...extras]);
    return immediateJapan??=registeredIndex(BUILTIN_MATERIAL_CATEGORIES);
  }
  const base=p.existingBoard&&env.editorSource?.()?.base;
  const data=base?.id===p.mapId&&base?.materials;
  if(!data)return {rows:[],roots:[]};
  const list=value=>Array.isArray(value)?value:Object.entries(value||{}).map(([id,row])=>({id,...row}));
  return registeredIndex(list(Array.isArray(data)?data:data.categories),list(data.fragments),list(data.regions));
}
const japanIds=new Set(BUILTIN_MATERIAL_CATEGORIES.map(t=>t.id));
const visible=row=>!row.tag&&!isRetiredLegacyMaterialId(row.entityId)&&!(row.slice&&row.builtin);
export const materialLetter=row=>row.category?'C':row.entry?'T':'D';
export const materialChildren=row=>row.children.filter(visible);
export function materialDirectory(env,p){
  if(!supportsTerms(p))return null;
  const source=projectMaterials(p),official=builtInIndex(env,p,source);
  const terms=source.terms.filter(t=>!archivedCategory(t));
  const articles=new Map(terms.filter(t=>t.kind==='category').map(t=>[t.typeId,t]));
  const local=index([
    ...source.types.filter(spatial).map(t=>({id:'c:'+t.id,entityId:t.id,typeId:t.id,name:t.name,layer:t.layer,
      parentId:t.parentId&&'c:'+t.parentId,category:true,type:t,article:articles.get(t.id),body:articles.get(t.id)?.body})),
    ...terms.filter(t=>t.kind!=='category').map(t=>({id:'t:'+t.id,entityId:t.id,parentId:t.baseId&&'t:'+t.baseId,
      name:t.sliceLabel||t.title,layer:t.kind==='event'?'EV':'TN',entry:true,slice:!!t.baseId,article:t,body:t.body}))
  ]);
  const rows=[...local.rows,...official.rows.filter(visible)],roots=[...local.roots,...official.roots.filter(visible)];
  let byEntity;
  function find(kind,id){
    byEntity??=new Map(rows.map(r=>[materialLetter(r)+':'+r.entityId,r]));
    return byEntity.get(kind+':'+id);
  }
  function byPronunciation(query){
    if(!/^[a-z][a-z\s]+$/i.test(query)||!sameSource(env,p))return [];
    return (env.searchTypes?.(query)||[]).flatMap(t=>{
      const row=find('C',t.id);
      return row?.name===t.name?[row]:[];
    });
  }
  // 工程分类可以接在自带分类下。只记录本题的挂靠，不能往缓存目录塞入本工程私有子项。
  const attached=new Map();
  for(const row of local.roots){
    if(!row.type?.parentId)continue;
    const upper=find('C',row.type.parentId);
    if(!upper?.builtin||upper.layer!==row.layer)continue;
    row.parent=upper;
    if(!attached.has(upper))attached.set(upper,[]);
    attached.get(upper).push(row);
    const prefix=upper.full+' / ';
    const extend=r=>{r.full=prefix+r.full;r.children.forEach(extend);};
    extend(row);
  }
  return {source,terms,rows,roots,find,byPronunciation,attached,library:official.library};
}

export function materialBody(row){
  const parts=[row.body];
  if(row.builtin&&row.entry){
    const slices=[...(row.attached||[]),...row.children.filter(c=>c.slice&&!c.tag&&!isRetiredLegacyMaterialId(c.entityId))];
    for(const item of slices)if(item.body)parts.push('- '+item.name+'\n'+item.body);
  }
  return parts.filter(Boolean).join('\n');
}
