# 生成设置、包裹与最终消息

[查阅机制](../mechanism.md)　[复审入口](../README.md)

取自本机 v20261224.4 的 `ui/workshop/native-request.mjs`。以下是供审阅的文字副本，行号按当日安装文件。只包含程序定义，不含运行时的个人设置。

## 第 1 至 176 行

~~~~text
// HD-STUDIO-NATIVE · 制作台只保存生成参数。连接和就绪事件只在宿主临时请求内处理。
import {macroText,macroScope} from './preset-variables.mjs';
import {thoughtTitles,studioLock,writerLock} from './roles.mjs';
const formats=['wi_format','personality_format','scenario_format','new_chat_prompt','new_example_chat_prompt','assistant_prefill'];
// 缺项使用宿主默认值，不沿用另一份主聊天正在使用的采样或前置文字。
const defaults={temperature:1,frequency_penalty:0,presence_penalty:0,top_p:1,top_k:0,top_a:0,min_p:0,repetition_penalty:1,seed:-1};
const sampling=[...Object.keys(defaults),'verbosity','use_sysprompt'];
const postNames={merge:'合并相邻消息',merge_tools:'合并相邻消息和工具',claude:'合并相邻消息',semi:'部分整理',
  semi_tools:'部分整理和工具',strict:'严格整理',strict_tools:'严格整理和工具',single:'合为一条'};
export const postName=mode=>Object.hasOwn(postNames,mode)?postNames[mode]:!mode||mode==='none'?'不额外整理':mode;
export function presetText(value){
  return typeof value==='string'?value.replace(/<%[\s\S]*?(?:%>|$)|<script\b[^>]*>[\s\S]*?(?:<\/script\s*>|$)/gi,''):'';
}
// HD-STUDIO-HISTORY-FRAME · 只取梦鲸的楼层模板和分隔方式，不存脚本、用户资料或主聊天变量。
function historyFormat(source){
  const script=source?.extensions?.tavern_helper?.scripts?.find(s=>
    s?.enabled&&s.name?.startsWith('梦鲸思客消息处理')&&s.data?.chat_history);
  const h=script?.data.chat_history;
  if(!h||!['squash_into_one','squash_nearby'].includes(h.type))return;
  const roles=['system','user','assistant'];
  const frame={type:h.type,role:roles.includes(h.squash_role)?h.squash_role:'system',
    separator:presetText(script.data.delimiter?.value??'\n\n')};
  for(const role of roles)frame[role]=[presetText(h[role+'_prefix']),presetText(h[role+'_suffix'])];
  return frame;
}
export function nativePreset(name,source={},live){
  const settings={};
  const read=k=>live?.oai_settings?.[live.settingsToUpdate?.[k]?.[1]]??source[k];
  for(const key of Object.keys(defaults)){
    const v=read(key);
    if((typeof v==='number'||typeof v==='string'&&v.trim())&&Number.isFinite(+v))settings[key]=+v;
  }
  for(const key of ['use_sysprompt','show_thoughts','squash_system_messages']){
    const v=read(key);
    if(typeof v==='boolean')settings[key]=v;
  }
  for(const key of ['reasoning_effort','verbosity','custom_prompt_post_processing']){
    const v=read(key);
    if(typeof v==='string'&&/^[a-z_]+$/i.test(v))settings[key]=v;
  }
  for(const key of formats){
    const v=read(key);
    const clean=presetText(v);
    if(clean&&!/javascript:|:\/\//i.test(clean))settings[key]=clean;
  }
  const history=historyFormat(live?.oai_settings??source);
  return {name,settings,...(history?{history}:{})};
}

// 只收集获准的预设包裹。动态规则等到拼装时再处理，检查预设是否变化时不抽签。
export function inputWrapper(engine,name,preset,depth){
  const rules=[],skipped=[],empty={before:'',after:'',applied:[],skipped};
  if(!name||!engine?.isPresetScriptsAllowed?.('openai',name))return empty;
  for(const rule of preset?.extensions?.regex_scripts||[]){
    if(rule.disabled||!rule.promptOnly||!rule.placement?.includes(engine.regex_placement.USER_INPUT))continue;
    if((rule.minDepth!=null&&depth<rule.minDepth)||(rule.maxDepth!=null&&rule.maxDepth>=0&&depth>rule.maxDepth))continue;
    const label=rule.scriptName||'输入处理';
    const {findRegex,substituteRegex,replaceString='',trimStrings=[]}=rule;
    if(!findRegex||[findRegex,replaceString,...trimStrings].some(s=>/<%|<script\b/i.test(s))){skipped.push(label);continue;}
    rules.push({label,findRegex,substituteRegex,replaceString,trimStrings});
  }
  if(!rules.length)return empty;
  const wrapper={...empty,applied:rules.map(r=>r.label),rules};
  if(rules.some(r=>[r.findRegex,r.replaceString,...r.trimStrings].some(s=>/\{\{|<(?:user|bot|char|group|charifnotgroup)>/i.test(s.replace(/\{\{match\}\}/gi,'')))))return wrapper;
  return resolveInput(wrapper,{},macroScope());
}

// 酒馆正则的查找、裁剪和替换都会经过主聊天。这里只处理一个占位符，最后才贴回作者输入。
export function resolveInput(wrapper,chat,scope=macroScope()){
  if(!wrapper.rules)return {...wrapper,before:macroText(wrapper.before,chat,scope),after:macroText(wrapper.after,chat,scope)};
  const token='HD_WORKSHOP_INPUT_'+crypto.randomUUID(),applied=[],skipped=[...wrapper.skipped];
  let value=token;
  for(const {label,findRegex,substituteRegex,replaceString,trimStrings} of wrapper.rules){
    try{
      const trial={...scope,local:new Map(scope.local),global:new Map(scope.global)};
      const expression=Number(substituteRegex)?macroText(findRegex,chat,trial,Number(substituteRegex)===2):findRegex;
      const re=/^\/([\s\S]*)\/([a-z]*)$/.exec(expression);
      const regex=re?new RegExp(re[1],re[2]):new RegExp(expression);
      const next=value.replace(regex,(...args)=>{
        const trim=trimStrings.map(s=>macroText(s,chat,trial));
        const template=replaceString.replace(/\{\{match\}\}/gi,'$0');
        const groups=[];
        const frame=template.replace(/\$(\d+)|\$<([^>]+)>/g,(_,num,key)=>{
          let text=num?args[Number(num)]:args.at(-1)?.[key];
          if(typeof text!=='string')return '';
          for(const str of trim)text=text.replaceAll(str,'');
          return '\uFDD6'+(groups.push(text)-1)+'\uFDD7';
        });
        return macroText(frame,chat,trial).replace(/\uFDD6(\d+)\uFDD7/g,(_,i)=>groups[i]);
      });
      if(next.split(token).length!==2){skipped.push(label);continue;}
      if(next!==value){applied.push(label);value=next;Object.assign(scope,trial);}
    }catch{skipped.push(label);}
  }
  const [before,after]=value.split(token);
  return {before,after,applied,skipped};
}

export function publicMessages(messages){
  return messages.map(({role,content,label,arrangement,studioPrefill})=>({role,content,...(studioPrefill?{studioPrefill:true}:{}),
    ...(typeof label==='string'&&label?{label}:{}),...(typeof arrangement==='string'&&arrangement?{arrangement}:{})}));
}
export class PreparationError extends Error {}

// 与酒馆的前端整理一致，开场和具名消息分开保留。后端的严格整理另算。
function squashSystem(messages){
  const out=[];
  let previous;
  for(const m of messages){
    if(m.role==='system'&&!m.content)continue;
    const joinable=m.role==='system'&&!m.name&&!m.studioOpener&&m.label!=='新聊天提示';
    if(joinable&&previous&&!previous.studioHistory&&!m.studioHistory){
      previous.content+='\n'+m.content;
      previous.label=[previous.label,m.label].filter(Boolean).join(' · ');
    }else{
      const row={...m};
      out.push(row);
      previous=joinable?row:null;
    }
  }
  return out;
}

function frameHistory(messages,frame,chat){
  const rows=[];
  const scope=macroScope(chat.lastUserMessage||''),separator=macroText(frame.separator,chat,scope);
  let floor=0;
  for(const m of messages){
    let {role,content}=m;
    content=content.replace(/^(?:[ \t]*\r?\n)+|(?:\r?\n[ \t]*)+$/g,'');
    if(!content.trim())continue;
    if(m.studioHistory&&frame.type==='squash_into_one'){
      floor++;
      const [before,after]=frame[role].map(t=>macroText(t.replaceAll('${floor}',String(floor)),chat,scope));
      if(!content.includes(before))content=before+content;
      if(!content.includes(after))content+=after;
      role=frame.role;
    }
    const prev=rows.at(-1);
    if(prev?.role===role){
      prev.content+=separator+content;
      if(m.studioPrefill)prev.studioPrefill=true;
      if(m.label&&!prev.label?.endsWith(m.label))prev.label=[prev.label,m.label].filter(Boolean).join(' · ');
    }else rows.push({...m,role,content});
  }
  return rows;
}

// 只展开监听器本次补入的称呼及任务宏。资料里的同形字样和模板字符均按原文恢复。
async function ready(ctx,data,chat,messages){
  const signal=ctx.event_types?.CHAT_COMPLETION_SETTINGS_READY;
  if(!signal||!ctx.eventSource?.emit)throw new PreparationError('当前酒馆缺少请求就绪事件，无法核对所选预设。');
  const nonce=crypto.randomUUID(),literals=[];
  const protect=s=>s.replace(/\{\{|\}\}|<%|%>|<(?:user|bot|char|group|charifnotgroup)>/gi,t=>'\uE000'+nonce+':'+(literals.push(t)-1)+'\uE001');
  const recover=new RegExp('\uE000'+nonce+':(\\d+)\uE001','g');
  if(data.assistant_prefill)data.assistant_prefill=protect(data.assistant_prefill);
  const original=messages.map(m=>protect(m.content));
  data.messages=messages.map(({role},i)=>({role,content:original[i],[nonce]:i}));
  const bypass=globalThis.EjsTemplate?.requestScopedBypassSymbol;
  if(typeof bypass==='symbol')Object.defineProperty(data,bypass,{value:true,configurable:true});
  try{await ctx.eventSource.emit(signal,data);}
  finally{if(typeof bypass==='symbol')delete data[bypass];}
  const rows=Array.isArray(data.messages)?data.messages:[];
  const names=Object.fromEntries(Object.entries(chat).map(([k,v])=>[k.toLowerCase(),v]));
  const listed=messages.map((m,i)=>{
    const row=rows.find(r=>r?.[nonce]===i)??rows.find(r=>r?.role===m.role&&r.content===original[i]);
    if(typeof row?.content!=='string'||row.role!==m.role)
      throw new PreparationError('酒馆插件改动了制作台的消息结构，无法确认本次发件。');
    const content=row.content
      .replace(/\{\{\s*(lastUserMessage|lastCharMessage|lastMessage|user|char)\s*\}\}/gi,(raw,k)=>names[k.toLowerCase()]??raw)
      .replace(recover,(_,key)=>literals[key]);
    return {...m,content};
  });
  data.messages=listed.map(({role,content})=>({role,content}));
  return listed;
}
~~~~
