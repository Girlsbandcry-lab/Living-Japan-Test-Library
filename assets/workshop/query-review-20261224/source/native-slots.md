# 原生插槽排序与空位

[查阅机制](../mechanism.md)　[复审入口](../README.md)

取自本机 v20261224.4 的 `ui/workshop/native-slots.mjs`。以下是供审阅的文字副本，行号按当日安装文件。只包含程序定义，不含运行时的个人设置。

## 第 1 至 115 行

~~~~text
// HD-STUDIO-NATIVE-SLOTS · 按原预设位置放本次工作的资料，不读主聊天的人物、世界书或变量。
import {isWriter,writerLock,writerArchive} from './roles.mjs';
import {expandPresetRows,macroText} from './preset-variables.mjs';

export const nativeSlots={
  worldInfoBefore:'世界书前',charDescription:'角色描述',charPersonality:'角色性格',
  personaDescription:'用户人格',scenario:'场景',worldInfoAfter:'世界书后',dialogueExamples:'对话示例'
};
export const reviewMacros={task:'核对任务',source:'核对依据',craft:'核对写法',review:'核对复查',format:'核对格式'};
const taskKeys=['职责','资料调用机制','任务规则','本单写法','交回格式',...Object.values(reviewMacros),
  '本轮信息索引','制作核对','本次交付','交付提醒'];
export const taskMacros=role=>role==='sort'?[]:taskKeys.filter(k=>k!==(role==='lead'?'本单写法':'资料调用机制'));
const groups={
  worldInfoBefore:['worldInfoBefore','参考资料','世界与历法','随单资料'],
  charDescription:['charDescription',...taskKeys],charPersonality:['charPersonality'],
  personaDescription:['personaDescription'],scenario:['scenario','工程'],
  worldInfoAfter:['worldInfoAfter','拍板','目录','已拍板','工作要求']
};
export const materialMacros=role=>role==='sort'?[]:role==='lead'
  ?['工程','参考资料','拍板','目录']:['世界与历法','已拍板','随单资料','工作要求'];

function formatted(id,value,settings,chat,scope){
  if(!value||id==='charDescription'||id==='personaDescription')return value;
  const key=id==='charPersonality'?'personality':id==='scenario'?'scenario':'wi';
  const format=settings[key+'_format'];
  if(!format)return value;
  const place=key==='wi'?/\{0\}/g:new RegExp('\\{\\{\\s*'+key+'\\s*\\}\\}','gi');
  if(!format.match(place))return value;
  const marker='\uFDD4frame\uFDD5';
  const frame=macroText(format.replace(place,marker),chat,scope);
  let used=false;
  return frame.includes(marker)?frame.replaceAll(marker,()=>{if(used)return '';used=true;return value;}):value;
}

// 同名宏与完整标签指定本段内容和位置。各写手自带的职责与核对不再重复补齐。
function roleSlots(rows,remaining,aliases,locked){
  const keys=new Set([...Object.values(reviewMacros),'资料调用机制','任务规则','制作核对']),used=new Set();
  return rows.map(row=>{
    if(row.kind!=='text')return row;
    if(locked&&writerArchive(row.id)){
      const content=row.content.replace(/^\s*<archived_host_defaults\b[^>]*?(?:\/>|>[\s\S]*?<\/archived_host_defaults>)/,'');
      if(content!==row.content)row={...row,content};
    }
    const match=/^\s*\{\{\s*([^{}\s]+)\s*\}\}\s*(<\1>([\s\S]+)<\/\1>)\s*$/.exec(row.content.replace(/\{\{\/\/\}\}[\s\S]*?\{\{\/\/\/\}\}/g,''));
    if(!match||!keys.has(match[1])||!match[3].trim())return row;
    const [,key,content]=match;
    if(used.has(key))throw Error('预设重复指定了「'+key+'」，请只保留一处。');
    used.add(key);
    if(remaining.get(key)?.custom)return {...row,content:'<'+key+'>'+match[3].trimEnd()+'\n{{'+key+'}}\n</'+key+'>'};
    remaining.delete(key);
    aliases.set(key,'');
    return {...row,content};
  });
}

export function nativeRows(preset,parts,chat,role,scope){
  const settings=preset.native.settings||{};
  // 在变量流转时只传位置。原文在实际输出时替入一次，未读出的赋值不会吞掉资料。
  const aliases=new Map();
  for(const [slot,keys] of Object.entries(groups)){
    const markers=[];
    for(const key of keys){
      const marker=parts[key]?'\uFDD0'+key+'\uFDD1':'';
      aliases.set(key.toLowerCase(),marker);
      if(marker&&(slot!=='charDescription'||key===slot||key==='职责'))markers.push(marker);
    }
    aliases.set(slot.toLowerCase(),markers.join('\n'));
  }
  aliases.set('description',aliases.get('chardescription'));
  aliases.set('personality',aliases.get('charpersonality'));
  aliases.set('persona',aliases.get('personadescription'));
  const remaining=new Map(Object.entries(parts));
  const take=(key,explicit=false)=>{
    const value=remaining.get(key)||'';
    remaining.delete(key);
    return typeof value==='string'?value:explicit?value.raw:value.block;
  };
  const active=preset.rows.filter(r=>r.enabled&&r.triggered!==false);
  const writer=isWriter(role),locked=writer&&active.some(r=>writerLock(r.id));
  const entries=role==='lead'||writer?roleSlots(active,remaining,aliases,locked):active;
  const rows=expandPresetRows(entries,chat.char,chat,aliases,scope);
  // 预设变量可供后续包裹使用，资料占位符只在本表内兑现一次。
  if(scope)for(const vars of [scope.local,scope.global])
    for(const [key,value] of vars)vars.set(key,value.replace(/\uFDD0[^\uFDD1]+\uFDD1/g,''));
  const explicit=[];
  for(const row of rows){
    if(row.kind!=='text'){explicit.push(row);continue;}
    const content=row.content.replace(/\uFDD0([^\uFDD1]+)\uFDD1/g,(_,key)=>take(key,true));
    if(content.trim())explicit.push({...row,content});
  }
  if(locked){
    for(const key of ['职责','任务规则','制作核对',...Object.values(reviewMacros),'交付提醒'])
      if(!remaining.get(key)?.custom)remaining.delete(key);
  }
  const tail=remaining.get('本次交付')?.tail?take('本次交付'):'';
  const filled=[];
  function place(id,row){
    if(id==='dialogueExamples'){
      for(const sample of parts.dialogueExamples||[])if(sample.content)filled.push({...row,...sample});
      return;
    }
    const value=groups[id].map(key=>take(key)).filter(Boolean).join('\n');
    if(value)filled.push({kind:'slot',id,name:nativeSlots[id],enabled:true,role:'system',
      ...row,content:formatted(id,value,settings,chat,scope)});
  }
  const present=new Set(explicit.filter(r=>r.kind==='slot').map(r=>r.id));
  for(const row of explicit){
    if(row.kind==='slot')place(row.id,row);
    else{
      filled.push(row);
      if(row.kind==='rules')for(const id of Object.keys(groups))if(!present.has(id))place(id);
    }
  }
  return {rows:filled,tail};
}
~~~~
