# 载入内置原稿与个人副本

[查阅机制](../mechanism.md)　[复审入口](../README.md)

取自本机 v20261224.4 的 `ui/workshop/builtin-presets.mjs`。以下是供审阅的文字副本，行号按当日安装文件。只包含程序定义，不含运行时的个人设置。

## 第 1 至 64 行

~~~~text
// HD-STUDIO-BUILTIN · 内置与可下载的酒馆预设共用一份原稿，编辑只改本岗副本。
import {builtinSources,presetRows} from './builtin-source.mjs';
import {nativePreset} from './native-request.mjs';

export const builtinNames=Object.fromEntries(Object.entries(builtinSources).map(([role,p])=>[role,p.name]));
export function builtinPreset(role){
  if(!builtinNames[role])return;
  const {name,source}=builtinSources[role];
  const byId=new Map(source.prompts.map(p=>[p.identifier,p]));
  const rows=source.prompt_order.find(p=>p.character_id===100001).order.map(({identifier:id,enabled})=>{
    const p=byId.get(id);
    return {id,enabled,name:p.name,role:p.role,content:p.content,marker:p.marker,
      absolute:p.injection_position===1,depth:p.injection_depth,order:p.injection_order};
  });
  return {...presetRows({name,rows,native:nativePreset(name,source)}),builtin:role};
}

// HD-STUDIO-BUILTIN-EDITS · 原稿随扩展更新，本机只记录作者动过的字、开关、角色和位置。
const rowKey=row=>row.id?'id:'+row.id:row.kind;
const editable=['enabled','role','depth','order','content'];
export function builtinEdits(role,copy){
  if(!copy||!builtinNames[role])return;
  const original=builtinPreset(role);
  const fresh=new Map(original.rows.map(r=>[rowKey(r),r]));
  const rows={};
  for(const row of copy.rows){
    const key=rowKey(row),base=fresh.get(key);
    if(!base)continue;
    const change={};
    for(const field of editable){
      const initial=field==='content'?row.originalContent??base.content:
        field==='enabled'?row.initial??base.enabled:base[field];
      if(row[field]!==initial&&row[field]!==base[field])change[field]=row[field]??null;
    }
    if(Object.keys(change).length)rows[key]=change;
  }
  const saved=copy.rows.map(rowKey),defaults=original.rows.map(rowKey);
  const edits={};
  if(Object.keys(rows).length)edits.rows=rows;
  if(saved.some((key,i)=>key!==defaults[i]))edits.order=saved;
  if(copy.keepRoles)edits.keepRoles=true;
  return Object.keys(edits).length?edits:undefined;
}
export function editedBuiltin(role,edits){
  const copy=builtinPreset(role);
  if(!copy||!edits)return copy;
  for(const row of copy.rows){
    const patch=edits.rows?.[rowKey(row)];
    if(!patch)continue;
    for(const field of editable)if(Object.hasOwn(patch,field)){
      if(patch[field]==null)delete row[field];
      else row[field]=patch[field];
    }
  }
  if(edits.order){
    const position=new Map(edits.order.map((k,i)=>[k,i]));
    const ordered=copy.rows.filter(r=>position.has(rowKey(r)))
      .sort((a,b)=>position.get(rowKey(a))-position.get(rowKey(b)));
    let i=0;
    copy.rows=copy.rows.map(r=>position.has(rowKey(r))?ordered[i++]:r);
  }
  if(edits.keepRoles)copy.keepRoles=true;
  return copy;
}
~~~~
