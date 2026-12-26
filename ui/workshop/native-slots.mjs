// HD-STUDIO-NATIVE-SLOTS · 按原预设位置放本次工作的资料，不读主聊天的人物、世界书或变量。
import {isWriter,writerLock,writerArchive} from './roles.mjs';
import {expandPresetRows,macroText,stripPresetComments} from './preset-variables.mjs';

export const nativeSlots={
  worldInfoBefore:'世界书前',charDescription:'角色描述',charPersonality:'角色性格',
  personaDescription:'用户人格',scenario:'场景',worldInfoAfter:'世界书后',dialogueExamples:'对话示例'
};
export const reviewMacros={task:'核对任务',source:'核对依据',craft:'核对写法',communication:'核对沟通',review:'核对复查',format:'核对格式'};
const taskKeys=['职责','资料调用机制','任务规则','本单写法','交回格式','格式示范',...Object.values(reviewMacros),
  '本轮信息索引','制作核对','本次交付','交付提醒'];
export const taskMacros=role=>role==='sort'?[]:taskKeys.filter(k=>role==='lead'?k!=='本单写法':k!=='资料调用机制'&&k!=='格式示范'&&k!=='核对沟通');
const groups={
  worldInfoBefore:['worldInfoBefore','参考资料','世界与历法','随单资料'],
  charDescription:['charDescription',...taskKeys],charPersonality:['charPersonality'],
  personaDescription:['personaDescription'],scenario:['scenario','工程'],
  worldInfoAfter:['worldInfoAfter','拍板','地点','四大词条系统','已拍板','工作要求']
};
export const materialMacros=role=>role==='sort'?[]:role==='lead'
  ?['工程','参考资料','拍板','地点','四大词条系统']:['世界与历法','已拍板','随单资料','工作要求'];
const leadTags={工程:'工程',参考资料:'参考资料',拍板:'正式拍板',地点:'地点',四大词条系统:'四大词条系统'};
export const borrowedRow=r=>r.kind==='text'&&r.id?.startsWith('borrow:')&&r.borrowedFrom!=null;
const declaration=/^\s*\{\{\s*([^{}\s]+)\s*\}\}\s*(<\1>([\s\S]+)<\/\1>)\s*$/;
const reserved=new Set([...Object.values(groups).flat(),'目录','description','personality','persona'].map(k=>k.toLowerCase()));
const wrapper=new Set([...reserved,...Object.values(leadTags),'本轮状态提醒','交稿','本轮范围','作者选用的参考','工程现状']);
// HD-STUDIO-BORROW-SLOTS · 借入只取文字。初值、编辑值和本岗安排都不改。
export function borrowedBody(text){
  text=text.replace(/(?<!\\)\{\{\s*([^{}\s]+)\s*\}\}\s*<\1>([\s\S]*?)<\/\1>/gu,
    (raw,name,body)=>reserved.has(name.toLowerCase())?body.trim():raw);
  const omit=s=>s.replace(/(?<!\\)\{\{\s*([^{}\s]+)\s*\}\}/gu,(raw,name)=>reserved.has(name.toLowerCase())?'':raw);
  return omit(text.replace(/<([^<>\s/]+)>([^<>]*)<\/\1>/gu,(raw,tag,body)=>{
    const rest=omit(body);
    return rest!==body&&(!rest.trim()||wrapper.has(tag.toLowerCase()))?rest.trim():raw;
  }));
}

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
    if(row.kind!=='text'||borrowedRow(row))return row;
    if(locked&&writerArchive(row.id)){
      const content=stripPresetComments(row.content).replace(/^\s*<archived_host_defaults\b[^>]*?(?:\/>|>[\s\S]*?<\/archived_host_defaults>)/,'');
      if(content!==row.content)row={...row,content};
    }
    const plain=stripPresetComments(row.content).trim();
    const declared=/^\{\{\s*([^{}\s]+)\s*\}\}\s*(#{1,2} [\s\S]+)$/u.exec(plain);
    const match=declaration.exec(plain);
    const section=declared||match;
    if(section&&used.has(section[1]))throw Error('预设重复指定了「'+section[1]+'」，请只保留一处。');
    const lead=section&&remaining.get(section[1]);
    if(lead?.leadSection){
      const key=section[1];
      used.add(key);
      if(plain===lead.template)return {...row,content:'{{'+key+'}}'};
      const text=declared?declared[2]:lead.name+'\n\n'+match[3].trim();
      remaining.delete(key);aliases.set(key,'');
      return {...row,content:[text,lead.extra].filter(Boolean).join('\n\n')};
    }
    if(!match||!match[3].trim())return row;
    const [,key,content]=match;
    if(!keys.has(key))return row;
    used.add(key);
    if(remaining.get(key)?.custom)return {...row,content:'<'+key+'>'+match[3].trimEnd()+'\n{{'+key+'}}\n</'+key+'>'};
    remaining.delete(key);
    aliases.set(key,'');
    return {...row,content};
  });
}

// 旧预设只有原来的五个宏时，沟通接在写法后。手动关掉新槽的预设不补。
function addCommunication(rows){
  const keys=[];
  for(const row of rows){
    if(row.kind!=='text'||borrowedRow(row))continue;
    for(const m of stripPresetComments(row.content).matchAll(/(?<!\\)\{\{\s*(核对任务|核对依据|核对写法|核对沟通|核对复查|核对格式)\s*\}\}/gu))
      keys.push({key:m[1],row});
  }
  if(keys.map(r=>r.key).join()!=='核对任务,核对依据,核对写法,核对复查,核对格式')return;
  const row=keys[3].row,i=rows.indexOf(row);
  if(row===keys[2].row){
    rows[i]={...row,content:stripPresetComments(row.content).replace(/(?<!\\)\{\{\s*核对复查\s*\}\}/u,'{{核对沟通}}\n$&')};
  }else rows.splice(i,0,{...row,id:'lead:核对沟通',name:'沟通策略',content:'{{核对沟通}}'});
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
  aliases.set('目录',[aliases.get('地点'),aliases.get('四大词条系统')].filter(Boolean).join('\n'));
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
  if(role==='lead'&&parts.制作核对?.leadSection&&!preset.builtin&&!preset.rows.some(r=>r.id==='hd-lead-cot-communication'))addCommunication(active);
  const writer=isWriter(role),locked=writer&&active.some(r=>writerLock(r.id));
  const entries=role==='lead'||writer?roleSlots(active,remaining,aliases,locked):active;
  const rows=expandPresetRows(entries,chat.char,chat,aliases,scope);
  // 预设变量可供后续包裹使用，资料占位符只在本表内兑现一次。
  if(scope)for(const vars of [scope.local,scope.global])
    for(const [key,value] of vars)vars.set(key,value.replace(/\uFDD0[^\uFDD1]+\uFDD1/g,''));
  const explicit=[];
  for(const row of rows){
    if(row.kind!=='text'){explicit.push(row);continue;}
    // 显式宏和原生位置共用同一份卷宗。作者已写好成对标签时保留一层。
    const template=role==='lead'?row.content.replace(/<(工程|本轮范围|参考资料|作者选用的参考|正式拍板|地点|四大词条系统|工程现状)>\s*((?:\uFDD0[^\uFDD1]+\uFDD1\s*)*)<\/\1>/g,
      (all,label,markers)=>{
        const keys=Array.from(markers.matchAll(/\uFDD0([^\uFDD1]+)\uFDD1/g),m=>m[1]);
        if(!keys.length)return '';
        const names={本轮范围:'工程',作者选用的参考:'参考资料'};
        return keys.every(k=>label==='工程现状'?k==='地点'||k==='四大词条系统':leadTags[k]===(names[label]||label))?markers.trimEnd():all;
      }):row.content;
    const quiet=[],isBorrowed=borrowedRow(row);
    let checks=false;
    const marker=/\uFDD0([^\uFDD1]+)\uFDD1/g;
    const content=template.replace(marker,(_,key)=>{
      const section=remaining.get(key);
      const value=isBorrowed?'':take(key,true);
      if(!isBorrowed&&section?.leadSection)checks=true;
      quiet.push(section?.leadSection?section.quiet:value);
      return value;
    });
    if(content.trim())explicit.push({...row,content,...(checks?{studioQuiet:template.replace(marker,()=>quiet.shift())}:{})});
  }
  // 示范仅在作者指定的位置展开。没有示范宏的外部预设仍只补交回格式。
  remaining.delete('格式示范');
  const afterInput=[];
  if(role==='lead'&&parts.制作核对?.leadSection){
    // 本轮状态已写在交回格式里。旧宏仅在作者特意指定的位置使用。
    remaining.delete('本次交付');remaining.delete('交付提醒');
    for(const key of ['交回格式','制作核对',...Object.values(reviewMacros)]){
      const section=remaining.get(key);
      if(!section)continue;
      remaining.delete(key);
      if(preset.builtin==='lead'&&key!=='交回格式')continue;
      afterInput.push({kind:'text',id:'lead:'+key,name:section.name||key,role:'system',enabled:true,content:section.block,...(section.leadSection?{studioQuiet:section.quiet}:{})});
    }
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
    const value=groups[id].map(key=>{
      const text=take(key);
      return key===id&&!text.startsWith('<说话人格>')?formatted(id,text,settings,chat,scope):text;
    }).filter(Boolean).join('\n');
    if(value)filled.push({kind:'slot',id,name:nativeSlots[id],enabled:true,role:'system',
      ...row,content:value});
  }
  const present=new Set(explicit.filter(r=>r.kind==='slot').map(r=>r.id));
  for(const row of explicit){
    if(row.kind==='slot')place(row.id,row);
    else{
      filled.push(row);
      if(row.kind==='input')filled.push(...afterInput);
      if(row.kind==='rules')for(const id of Object.keys(groups))if(!present.has(id))place(id);
    }
  }
  return {rows:filled,tail};
}
