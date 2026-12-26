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
export const rowKey=row=>row.id?'id:'+row.id:row.kind;
const editable=['enabled','role','absolute','depth','order','content'];
function currentKey(key,fresh){
  if(fresh.has(key))return key;
  return key==='id:hd-lead-directory-literacy'?'id:hd-lead-reading-guide':
    key.replace(/^(id:hd-(?:writer|category|nature|event))-modes-density$/,'$1-modes-prose');
}
// 旧整份副本也存了原稿的默认顺序。只认完整旧顺序，作者调过的仍按保存次序排列。
const oldBefore='slot-map-doc wi-before-open worldInfoBefore wi-before-close char-open personaDescription charDescription charPersonality';
const oldAfter='wi-after-open worldInfoAfter wi-after-close dialogueExamples handshake-u handshake-a hist-open input hist-close';
function originalOrder(role,rows){
  const prefix='hd-'+(role==='write'?'writer':role)+'-';
  const keys=rows.map(r=>r.id?.startsWith(prefix)?r.id.slice(prefix.length):r.id||r.kind);
  return keys.join(' ')===(role==='lead'?
    'rules main duty mechanism directory-literacy global-planning cocreate-dispatch fields '+oldBefore+
    ' char-close scenario-open scenario scenario-close '+oldAfter+' delivery-status check-sink cot-1 cot-2 cot-3 cot-4 cot-5 cot-lock':
    'rules main parsing modes-density staging-prose archived-host '+oldBefore+' scenario char-close '+oldAfter+' cot-lock');
}
export function builtinEdits(role,copy){
  if(!copy||!builtinNames[role])return;
  const original=builtinPreset(role);
  const fresh=new Map(original.rows.map(r=>[rowKey(r),r]));
  const rows={},borrowed=[];
  for(const row of copy.rows){
    if(row.kind==='text'&&row.id?.startsWith('borrow:')){
      borrowed.push({...row,absolute:row.depth!=null});
      continue;
    }
    const key=currentKey(rowKey(row),fresh),base=fresh.get(key);
    if(!base){
      // 旧版也可能保存的是整份内置副本，只接回确实改过的文字。
      if(row.kind==='text'&&row.originalContent!=null&&row.content?.trim()&&row.content!==row.originalContent)
        rows[key]=Object.fromEntries(editable.filter(k=>row[k]!=null).map(k=>[k,row[k]]));
      continue;
    }
    const change={};
    for(const field of editable){
      const initial=field==='content'?row.originalContent??base.content:
        field==='enabled'?row.initial??base.enabled:base[field];
      if(row[field]!==initial&&row[field]!==base[field])change[field]=row[field]??null;
    }
    if(Object.keys(change).length)rows[key]=change;
  }
  const saved=copy.rows.map(row=>currentKey(rowKey(row),fresh)),defaults=original.rows.map(rowKey);
  const edits={};
  if(Object.keys(rows).length)edits.rows=rows;
  if(borrowed.length)edits.borrowed=borrowed;
  if(saved.some((key,i)=>key!==defaults[i])&&!originalOrder(role,copy.rows))edits.order=saved;
  if(copy.keepRoles)edits.keepRoles=true;
  return Object.keys(edits).length?edits:undefined;
}
export function editedBuiltin(role,edits){
  const copy=builtinPreset(role);
  if(!copy||!edits)return copy;
  const fresh=new Map(copy.rows.map(row=>[rowKey(row),row]));
  const keys=new Map();
  for(const [key,patch] of Object.entries(edits.rows||{})){
    const row=fresh.get(currentKey(key,fresh));
    if(!row){
      if(!key.startsWith('id:hd-')||!patch.content?.trim())continue;
      // 已合并的旧栏只留下作者的手改，重复读取同一工作单时编号保持不变。
      const id=key.slice(3),recovered={kind:'text',id:'borrow:old-'+id,borrowedFrom:'旧版内置',
        name:'旧版手改 '+(keys.size+1),role:patch.role||(/-hist-(?:open|close)$/.test(id)?'user':'system'),
        initial:true,enabled:patch.enabled!==false,content:patch.content,originalContent:patch.content,
        absolute:patch.depth!=null,...(patch.depth!=null?{depth:patch.depth,order:patch.order??100}:{})};
      const tail=/-hist-close$|-delivery-status$/.test(id);
      const at=copy.rows.findIndex(r=>tail?role==='lead'?r.id==='hd-lead-check-sink':r.id?.endsWith('-cot-lock'):r.kind==='input');
      copy.rows.splice(at<0?copy.rows.length:at,0,recovered);
      keys.set(key,rowKey(recovered));
      continue;
    }
    for(const field of editable)if(Object.hasOwn(patch,field)){
      if(patch[field]==null)delete row[field];
      else row[field]=patch[field];
    }
  }
  for(const row of edits.borrowed||[])copy.rows.push({...row});
  if(edits.order){
    const position=new Map(edits.order.map((k,i)=>[keys.get(k)??currentKey(k,fresh),i]));
    if(role==='lead'&&!position.has('id:hd-lead-cot-communication')&&position.has('id:hd-lead-cot-4'))
      position.set('id:hd-lead-cot-communication',position.get('id:hd-lead-cot-4')-.5);
    const ordered=copy.rows.filter(r=>position.has(rowKey(r)))
      .sort((a,b)=>position.get(rowKey(a))-position.get(rowKey(b)));
    let i=0;
    copy.rows=copy.rows.map(r=>position.has(rowKey(r))?ordered[i++]:r);
  }
  if(edits.keepRoles)copy.keepRoles=true;
  return copy;
}
