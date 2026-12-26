// HD-STUDIO-NATIVE · 制作台只保存生成参数。连接和就绪事件只在宿主临时请求内处理。
import {macroText,macroScope,stripPresetComments} from './preset-variables.mjs';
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
// 酒馆存档和本地文件按同一顺序读取，保留尚未启用的文字块。
export function presetBlock(p,enabled){
  const triggers=p.injection_trigger;
  return {id:p.identifier,name:p.name||p.identifier,role:['system','assistant','user'].includes(p.role)?p.role:'system',
    marker:!!p.marker,content:presetText(p.content),enabled:!!enabled,absolute:p.injection_position===1,
    ...(Array.isArray(triggers)&&triggers.length&&!triggers.includes('normal')?{triggered:false}:{}),
    depth:Number(p.injection_depth??4),order:Number(p.injection_order??100)};
}
export function presetBlocks(settings){
  if(!Array.isArray(settings?.prompts))throw Error('请选择酒馆的聊天补全预设 JSON。');
  const orders=Array.isArray(settings.prompt_order)?settings.prompt_order.filter(r=>Array.isArray(r?.order)&&r.order.length):[];
  const chosen=[100001,100000].map(id=>orders.find(r=>Number(r.character_id)===id)).find(Boolean)
    ||orders.sort((a,b)=>b.order.length-a.order.length)[0];
  const prompts=settings.prompts.filter(p=>p&&typeof p==='object');
  const byId=new Map(prompts.filter(p=>p.identifier).map(r=>[r.identifier,r]));
  const used=new Set(),rows=[];
  for(const entry of chosen?.order||[]){
    const row=byId.get(entry?.identifier);
    if(!row||used.has(row))continue;
    rows.push(presetBlock(row,entry.enabled!==false));
    used.add(row);
  }
  for(const row of prompts)if(!used.has(row))rows.push(presetBlock(row,!chosen&&row.enabled!==false));
  if(!rows.length)throw Error('这份预设里没有可用的提示词。');
  return rows;
}
// HD-STUDIO-HISTORY-FRAME · 只取楼层模板和分隔方式，不存脚本、用户资料或主聊天变量。
function historyFormat(source){
  const scripts=source?.extensions?.tavern_helper?.scripts;
  const script=Array.isArray(scripts)&&scripts.find(s=>s?.enabled&&['squash_into_one','squash_nearby'].includes(s.data?.chat_history?.type));
  if(!script)return;
  const h=script.data.chat_history;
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
    const joinable=m.role==='system'&&!m.name&&!m.studioOpener&&!m.studioReading&&m.label!=='新聊天提示';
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
    if(prev?.role===role&&!prev.studioReading&&!m.studioReading&&prev.studioOriginal==null&&m.studioOriginal==null){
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
  const restore=value=>value
    .replace(/\{\{\s*(lastUserMessage|lastCharMessage|lastMessage|user|char)\s*\}\}/gi,(raw,k)=>names[k.toLowerCase()]??raw)
    .replace(recover,(_,key)=>literals[key]);
  if(typeof data.assistant_prefill==='string')data.assistant_prefill=restore(data.assistant_prefill);
  const listed=messages.map((m,i)=>{
    const row=rows.find(r=>r?.[nonce]===i)??rows.find(r=>r?.role===m.role&&r.content===original[i]);
    if(typeof row?.content!=='string'||row.role!==m.role)
      throw new PreparationError('酒馆插件改动了制作台的消息结构，无法确认本次发件。');
    return {...m,content:restore(row.content)};
  });
  data.messages=listed.map(({role,content})=>({role,content}));
  return listed;
}

async function connectionFields(ctx,item,payload){
  const api=ctx.CONNECT_API_MAP?.[item.api];
  if(api?.selected&&api.selected!=='openai')
    throw new PreparationError('所选预设需要酒馆的聊天补全连接，请在「模型连接」中更换。');
  const value=key=>item.exclude?.includes(key)?'':item[key]||'';
  const source=api?.source||item.api,model=value('model');
  const secret=value('secret-id').trim();
  if(!source||!model||!secret&&!(source==='vertexai'&&payload.vertexai_auth_mode==='full'))
    throw new PreparationError('所选连接缺少已保存的模型或密钥，请先核对「模型连接」。');
  if(source==='custom'&&!value('api-url'))throw new PreparationError('所选自定义连接没有保存接口地址，请先核对「模型连接」。');
  const proxy=value('proxy');
  let target;
  if(proxy&&!/^(?:none|<none>)$/i.test(proxy)){
    const module=await import('/scripts/openai.js');
    target=module.proxies.find(p=>p.name===proxy);
    if(!target)throw new PreparationError('所选连接保存的代理不存在，请先核对「模型连接」。');
  }
  const address={custom:'custom_url',zai:'zai_endpoint',siliconflow:'siliconflow_endpoint',
    minimax:'minimax_endpoint',pollinations:'pollinations_endpoint'}[source];
  const fields={chat_completion_source:source,reverse_proxy:target?.url||'',proxy_password:target?.password||''};
  if(address)fields[address]=value('api-url');
  if(source==='vertexai'){
    fields.vertexai_auth_mode=payload.vertexai_auth_mode;
    fields.vertexai_region=payload.vertexai_region;
    if(payload.vertexai_express_project_id)fields.vertexai_express_project_id=payload.vertexai_express_project_id;
  }
  if(source==='custom')fields.custom_api_format=value('custom-api-format')||'openai_compat';
  return {model,fields,source,secret};
}

async function convert(ctx,item,options,preset,payload,mode){
  const service=ctx.ChatCompletionService;
  if(!service?.presetToGeneratePayload||!service?.sendRequest)
    throw new PreparationError('当前酒馆缺少原生聊天补全预设转换或发送接口，无法使用所选预设。');
  const {model,fields,source,secret}=await connectionFields(ctx,item,payload);
  const {settings}=nativePreset(preset.name,preset.settings);
  const chat=preset.chat||{},post=settings.custom_prompt_post_processing||'';
  const limit=Number(options.maxTokens),stream=!!options.stream;
  const presetData={...defaults,reasoning_effort:'auto',verbosity:'auto',use_sysprompt:false,show_thoughts:true,...settings};
  if(mode==='off')Object.assign(presetData,{show_thoughts:false,reasoning_effort:'auto'});
  const override={...fields,[(source==='makersuite'?'google':source)+'_model']:model,assistant_prefill:'',assistant_impersonation:'',
    openai_max_tokens:limit,stream_openai:stream,custom_include_body:payload.custom_include_body||'',custom_exclude_body:'',custom_include_headers:'',
    custom_prompt_post_processing:post,enable_web_search:false,function_calling:false,request_images:false,n:1};
  const locked={...fields,model,...(secret?{secret_id:secret}:{}),stream,max_tokens:limit,custom_prompt_post_processing:post,
    user_name:chat.user||'作者',char_name:chat.char||'制作台',group_names:[],type:'normal',...payload};
  const arranged=settings.squash_system_messages?squashSystem(options.messages):options.messages;
  const messages=publicMessages(preset.history?frameHistory(arranged,preset.history,chat):arranged);
  // 明确开启的助手尾槽优先。其余旧式起手只走酒馆有对应续写处理的渠道。
  if(messages.at(-1)?.role!=='assistant'&&['claude','deepseek','moonshot'].includes(source)){
    const prefill=preset.prefill??macroText(settings.assistant_prefill||'',chat);
    if(prefill.trim()&&!(mode==='off'&&/^\s*<think>\s*$/i.test(prefill))){
      if(source==='claude')locked.assistant_prefill=prefill;
      else messages.push({role:'assistant',content:prefill,label:'预填',studioPrefill:true});
    }
  }
  const data=await service.presetToGeneratePayload(presetData,override,
    {...locked,messages:messages.map(({role,content})=>({role,content}))});
  // 酒馆会先合入当前聊天设置，只取转换后的生成参数。主聊天停止词、工具和自定义请求体不随单带出。
  const params=Object.fromEntries(sampling.filter(k=>data[k]!=null).map(k=>[k,data[k]]));
  if(data.max_completion_tokens!=null){locked.max_completion_tokens=limit;delete locked.max_tokens;}
  const request={...params,...locked};
  const listed=await ready(ctx,request,chat,messages);
  if(locked.assistant_prefill)locked.assistant_prefill=request.assistant_prefill;
  return {data:{...params,...locked,messages:request.messages},post:postName(post),messages:listed};
}

// HD-QUIET-CHECK · 关思考的预览和实发共用一份自检槽副本，保留原五项与作者资料。
const heading='(?:'+thoughtTitles.join('|')+')';
const firstLine=new RegExp('^[ \\t　]*- 思考第一行直接以 .{0,3}'+heading+'.{0,3} 起手，','gm');
const nativeIntro=new RegExp('(?:If native reasoning is enabled, (?:make one pass|work through the five steps of planning and checking once) in concise Chinese starting with|When enabled, use the native reasoning channel in Chinese, beginning with) '+heading+'\\. ','g');
const beginning=new RegExp('(?:, beginning with| starting with) '+heading,'g');
function quietCheck(row){
  if(!studioLock(row.studioCheck))return row;
  const writer=writerLock(row.studioCheck);
  const text=/^\s*\{\{\s*\/\//.test(row.content)?stripPresetComments(row.content):row.content;
  const content=text.trimStart().replace(firstLine,'- ').replace(nativeIntro,'').replace(beginning,'')
    .replace(/^开启思考时，请用中文依次核对以下五项，只检查一遍。/m,'以下五项只需默检。')
    .replace(/^若当前模型开启了原生思考区，请在原生思考区内严格执行以下五步单向(?:造景与自检闭环|构思与(?:自检闭环|核对))（[^）]+）：/m,'以下五项只需默检。')
    .replace(/^关闭思考时直接按本轮交付格式作答。若当前模型开启了原生思考区，请在原生思考区内严格执行以下单向推演（[^）]+）：/m,'以下五项只需默检。');
  const direct='本次连接已关闭思考。请在回复前自行检查，正文里不写检查标题、过程或说明。'+
    (writer?'从交稿模板的首个实际编号开始，按本单指定的篇幅和栏位交稿。':'直接按本次交付格式作答。');
  return {...row,content:content.trimEnd()+'\n'+direct};
}

// 只替换由制作台组装的核对片段。作者来信、资料和借来的尾部按原样交付。
export function forThinking(messages,mode){
  if(mode!=='off')return messages;
  const rows=messages.flatMap(row=>{
    if(row.studioQuiet==null)return [quietCheck(row)];
    return row.studioQuiet.trim()?[{...row,content:row.studioQuiet}]:[];
  });
  if(messages[0]?.studioPreset&&rows.length&&!rows[0].studioPreset)
    rows[0]={...rows[0],studioPreset:messages[0].studioPreset,arrangement:messages[0].arrangement};
  return rows;
}

// 一次预览对应一次派发。不同工程、岗位、资料及连接各自保留，页面关闭即释放。
export function nativeRequests(){
  const pending=new Map();
  return async function prepare(ctx,item,options,payload,consume,mode){
    if(mode==='off')options={...options,messages:forThinking(options.messages,mode)};
    const {scope,profile,role,messages,maxTokens,stream}=options;
    const preset=role!=='sort'&&messages[0]?.studioPreset;
    if(!preset)return null;
    if(!item)throw new PreparationError('没有找到所选连接，请先核对「模型连接」。');
    if(!Number.isSafeInteger(Number(maxTokens))||Number(maxTokens)<1)throw new PreparationError('请填写有效的输出上限。');
    const key=JSON.stringify([scope,profile,role,mode,Number(maxTokens),!!stream,item.id,item.api,item.model,item['secret-id'],
      item['api-url'],item.proxy,item['custom-api-format'],item.exclude,payload,preset,publicMessages(messages)]);
    const prior=pending.get(key);
    let job=prior?.job;
    if(consume&&prior){clearTimeout(prior.timer);pending.delete(key);}
    if(!job){
      job=convert(ctx,item,options,preset,payload,mode);
      if(!consume){
        const timer=setTimeout(()=>pending.delete(key),5*60*1000);
        timer.unref?.();
        pending.set(key,{job,timer});
      }
    }
    try{return await job;}
    catch(error){
      if(pending.get(key)?.job===job){clearTimeout(pending.get(key).timer);pending.delete(key);}
      if(error instanceof PreparationError)throw error;
      throw new PreparationError('酒馆未能完成本次预设转换或消息处理，请核对所选预设和连接。');
    }
  };
}
