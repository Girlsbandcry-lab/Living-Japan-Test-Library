// HD-WORKSHOP-HOST · 只读所选卡的资料，独立调用作者指定的连接。
import {isWriter,leadTitle,thoughtTitles} from './roles.mjs';
import {decodeReply,completeDelivery,exampleIntro,queryIntro,leadBoundary} from './lead-reply.mjs';
import {nativePreset,nativeRequests,forThinking,PreparationError,publicMessages,postName,inputWrapper,presetBlock,presetBlocks} from './native-request.mjs';
const context = () => globalThis.SillyTavern.getContext();
const text = value => typeof value === 'string' ? value : '';
const stem = name => text(name).replace(/\.jsonl$/i, '');

function available() {
  const names = new Map();
  try {
    const profiles = context().ConnectionManagerRequestService.getSupportedProfiles();
    for (const name of new Set(profiles.map(p=>p.name).filter(n=>text(n).trim()))) {
      const matches = profiles.filter(p => p.name === name);
      if (matches.length === 1 && matches[0].id && profiles.filter(p => p.id === matches[0].id).length === 1)
        names.set(name, matches[0]);
    }
  } catch { /* 连接管理器未就绪。 */ }
  return names;
}

// HD-STUDIO-VERTEX · 1.19 的凭据只看当前启用项，项目名才按连接编号读取。
const sourceOf=item=>context().CONNECT_API_MAP?.[item.api]?.source||item.api;
const profileKey=item=>item.exclude?.includes('secret-id')?'':text(item['secret-id']).trim();
function vertexBinding(item,state){
  const key=profileKey(item);
  const full=state?.vertexai_service_account_json,express=state?.api_key_vertexai;
  const records=bucket=>Array.isArray(bucket)?bucket:[];
  if(!key){
    const usable=records(full).some(r=>r?.id&&r.active!==false);
    return usable?{vertexAuthMode:'full'}:{issue:'未绑定密钥'};
  }
  for(const [mode,bucket] of [['full',full],['express',express]]){
    const rows=records(bucket);
    if(!rows.some(r=>r?.id===key))continue;
    const proxy=!item.exclude?.includes('proxy')&&item.proxy&&!/^(?:none|<none>)$/i.test(item.proxy);
    if(!proxy&&rows.some(r=>r?.active&&r.id!==key))return {issue:'请在酒馆启用本连接的密钥'};
    return {vertexAuthMode:mode};
  }
  if([full,express].every(bucket=>bucket===null||Array.isArray(bucket)))return {issue:'找不到原密钥'};
  return {vertexAuthMode:context().chatCompletionSettings?.vertexai_auth_mode||'express'};
}
function vertexFields(item,mode){
  const settings=context().chatCompletionSettings;
  const region=item.exclude?.includes('api-url')?'':item['api-url'];
  const project=mode==='express'&&settings?.vertexai_express_project_id;
  return {vertexai_auth_mode:mode,vertexai_region:region||settings?.vertexai_region||'us-central1',
    ...(project?{vertexai_express_project_id:project}:{})};
}

// HD-STUDIO-SAVED-KEY · 只认指定连接保存的密钥记录，不借当前聊天的选择。
async function checkConnections(focus,prepare) {
  const state = await post('/api/secrets/read', {}).catch(() => null);
  const records = state?.api_key_custom;
  const known = records === null || (Array.isArray(records) && records.every(r => text(r?.id).trim()));
  const ids = new Set(known ? records?.map(r => r.id) : []);
  const issues = Object.create(null), bindings = new Map();
  for (const [name, item] of available()) {
    const key=profileKey(item),source=sourceOf(item);
    const vertex=source==='vertexai'?vertexBinding(item,state):null;
    if(vertex?.issue)issues[name]=vertex.issue;
    else if (!key&&!vertex) issues[name] = '未绑定密钥';
    else if (source === 'custom' && !known) issues[name] = '暂时无法核对';
    else if (source === 'custom' && !ids.has(key)) issues[name] = '找不到原密钥';
    else bindings.set(name, { id: item.id, key, ...vertex });
  }
  const failed = focus ? [focus].filter(name => issues[name]) : Object.keys(issues);
  const missing = failed.filter(name => issues[name] !== '暂时无法核对');
  const notice = [
    ...missing.map(name => name+' · '+issues[name]),
    missing.length ? '可换用其他连接，或在酒馆选好密钥，点连接名旁的软盘更新。' : '',
    failed.length > missing.length ? '暂时无法核对酒馆的密钥记录，请稍后重试。' : '',
  ].filter(Boolean).join('\n');
  return { issues, notice, ask: options => ask(options, bindings.get(options.profile),prepare) };
}

// HD-DESK-REPLY-SPLIT · 只分离外部回传的思考栏。旧稿有时混用标签，或只剩结束标签。
const thoughtTags=['think','thinking','reasoning'].flatMap(name=>['<'+name+'>','</'+name+'>']);
// HD-MIXED-DRAFT · 只在普通回件收完后分出自检题头后的成稿，逐项的文稿栏仍由收稿处核对。
function finishedDraft(source,codes){
  const fence=/^[ \t　]*(\x60{3}|~~~)[^\r\n]*\r?\n([\s\S]*?)\r?\n[ \t　]*\1\s*$/mu.exec(source.trimEnd());
  if(fence&&source.slice(fence.index+fence[0].length).trim())return '';
  if(fence)source=source.slice(0,fence.index)+fence[2];
  const lines=[...source.matchAll(/^[ \t　]*【\s*(\d+)\s*(完)?\s*】[ \t　]*\r?$/gm)];
  if(!lines.length||lines.length%2||source.slice(lines.at(-1).index+lines.at(-1)[0].length).trim())return '';
  const start=lines[0].index,prefix=source.slice(0,start);
  if(exampleIntro(prefix)||/^\s*(?:\x60{3}|~~~)/m.test(prefix))return '';
  const seen=new Set();
  for(let i=0;i<lines.length;i+=2){
    const open=lines[i],close=lines[i+1],code=open[1].padStart(2,'0');
    const block=source.slice(open.index+open[0].length,close.index).trimStart()
      .replace(/^(?:确认条件\s*[:：][^\n]*\n\s*)+/u,'');
    if(open[2]||!close[2]||close[1]!==open[1]||seen.has(code)||codes&&codes[i/2]!==code)return '';
    if(!/^(?:一句话介绍|常驻正文|切片正文|分类正文|环境正文|活动正文|缺料)\s*[:：]/u.test(block))return '';
    if(i&&source.slice(lines[i-1].index+lines[i-1][0].length,open.index).trim())return '';
    seen.add(code);
  }
  return codes&&seen.size!==codes.length?'':source.slice(start);
}
// HD-LEAD-REPLY-PHASE · 以实发的助手起手为准，正文里的标签原样保留。
function openPrefill(source){
  let open='';
  for(const match of source.matchAll(/<(\/?)(think|thinking|thought|reasoning)>/gi)){
    if(!match[1])open=match[2].toLowerCase();
    else if(open===match[2].toLowerCase())open='';
  }
  return open;
}
// HD-LEAD-OUTSIDE · 先分开思考和交付。独立栏不进此函数，正式引文中的字样仍属于原句。
const deliveryTag=/<(\/?)(content|查询|操作|query|operation)>/i;
const exampleToken=new RegExp(String.raw`"(?:[^"\\]|\\.)*(?:"|$)|“[^”]*(?:”|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|`+deliveryTag.source,'gi');
function exampleEnd(raw,start,tag){
  for(const mark of raw.slice(start).matchAll(exampleToken)){
    if(!mark[2])continue; // 引文和 JSON 字符串里的标签不另起一块。
    return mark[1]&&mark[2].toLowerCase()===tag?start+mark.index+mark[0].length:0;
  }
}
function outsideLead(raw,open,partial){
  const marks=/<(\/?)(thinking|think|thought|reasoning|content|查询|操作|query|operation)>/gi;
  const next=/^\s*<(think|thinking|thought|reasoning)>/i.exec(raw);
  const inherited=!!open&&next?.[1].toLowerCase()!==open;
  const levels=inherited?[open]:[],pieces=[],notes=[];
  const pairs={'“':'”','「':'」','『':'』','‘':'’','"':'"',"'":"'","\x60":"\x60"};
  let pos=0,inner=0,packet='',literalEnd=0,alternate=false,closed=false;
  for(const hit of raw.matchAll(marks)){
    const tag=hit[2].toLowerCase(),close=!!hit[1];
    if(hit.index<literalEnd)continue;
    if(packet&&packet!=='content'){
      if(close&&tag===packet)packet='';
      continue;
    }
    const end=hit.index+hit[0].length,quote=pairs[raw[hit.index-1]];
    if(quote){
      if(raw[end]===quote)continue;
      if(!close){
        const at=raw.indexOf('</'+hit[2]+'>'+quote,end);
        if(at>=0){literalEnd=at+hit[2].length+4;continue;}
      }
    }
    if(deliveryTag.test(hit[0])){
      if(levels.length){
        if(close)continue;
        // 核对内只有完整示例能保护字面标记。孤立起始不能越过下一块抢走真正的结束处。
        const paired=exampleEnd(raw,end,tag);
        if(paired)literalEnd=paired;
        else if(partial&&paired==null)break;
      }else if(close&&tag===packet)packet='';
      else if(!close&&!packet)packet=tag;
      continue;
    }
    if(!levels.length){
      if(close)continue;
      if(/^\s*[\[{｛［]/.test(raw.slice(pos,hit.index)))break;
      const outside=raw.slice(pos,hit.index);
      if(!closed||outside.trim())pieces.push(outside);
      inner=hit.index+hit[0].length;
      levels.push(tag);
    }else if(!close)levels.push(tag);
    else{
      const expected=levels.at(-1);
      if(tag!==expected){
        if(levels.length!==1||!['think','thinking'].includes(tag)||!['think','thinking'].includes(expected))continue;
        if(partial||!inherited&&raw.toLowerCase().includes('</'+expected+'>',end))continue;
        if(inherited&&!closed){
          // 预填的短尾可能被回显。异名只在紧接独立交付时才是分界。
          if(quote||!/^\s*<(?:content|查询)>/i.test(raw.slice(end)))continue;
          alternate=true;
        }
      }
      levels.pop();
      if(!levels.length){
        notes.push(raw.slice(inner,hit.index));
        pos=hit.index+hit[0].length;
        closed=true;
      }
    }
  }
  if(levels.length)notes.push(raw.slice(inner));
  else pieces.push(raw.slice(pos));
  let reply=pieces.join('');
  if(closed&&/^\s*<content>\s*<\/content>\s*$/i.test(reply))reply='';
  if(partial){
    const at=reply.lastIndexOf('<');
    if(at>=0&&[...thoughtTags,'<thought>','</thought>'].some(tag=>tag.startsWith(reply.slice(at).toLowerCase())))reply=reply.slice(0,at);
  }
  return {reply,thought:notes.filter(Boolean).join('\n'),closed,unfinished:!!levels.length,alternate};
}
function phaseReturn(raw,open,partial,separate,finished){
  const unfinished={thought:raw,reply:'',boundary:'unfinished'};
  // 独立栏已承接预填时，普通栏可直接从交付标签开始。先排除其中另写的思考。
  const first=separate&&open&&/^\s*<(content|查询)>/i.exec(raw);
  if(first){
    if(partial||!finished)return unfinished;
    const direct=outsideLead(raw,'',false);
    if(!direct.unfinished&&completeDelivery(direct.reply))
      return {thought:direct.thought,reply:direct.reply.trim(),boundary:'separate'};
    // 普通栏直接起交却没有交完首块时，不从残稿里另切一份交付。
    if(!exampleEnd(raw,first[0].length,first[1].toLowerCase()))return unfinished;
  }
  const parts=outsideLead(raw,open,partial);
  if(parts.unfinished)return unfinished;
  const reply=parts.closed?parts.reply.trimStart():parts.reply;
  if(parts.alternate){
    if(partial||!finished||!completeDelivery(reply))return unfinished;
    return {reply,thought:parts.thought,boundary:'alternate'};
  }
  return {reply,thought:parts.thought,boundary:parts.closed?'closed':undefined};
}
function splitReturn(raw,partial,role,canFinish,codes,separate){
  const parts=[],body=raw.trimStart().replace(/^\x60+/,'');
  const headed=thoughtTitles.find(title=>body.startsWith(title));
  if(partial&&raw.trim()&&thoughtTitles.some(title=>title.startsWith(body)))return {reply:''};
  const first=/<(\/?)(?:think|thinking|reasoning)>/i.exec(raw);
  const lead=role==='lead';
  if(lead&&partial&&separate&&!first&&!headed&&!/^\s*[\[{｛［]|<(?:content|操作|operation|查询|query|制作核对)>/i.test(raw))return {reply:''};
  let source=raw;
  if(first?.[1]){
    const prefix=source.slice(0,first.index);
    const literal=lead&&(/^\s*[\[{｛［]/.test(prefix)||/[“「『‘"'\x60]\s*$/.test(prefix)&&/^\s*[”」』’"'\x60]/.test(source.slice(first.index+first[0].length)));
    if(headed||!literal&&!/<(?:content|操作|operation|查询|query)>|【\s*\d+\s*】/i.test(prefix)){
      parts.push(prefix);source=source.slice(first.index+first[0].length);
    }
  }else if(headed&&!first){
    let reply='';
    if(!partial&&canFinish){
      if(role==='lead')reply=closedDelivery(source);
      else if(isWriter(role)&&headed!==leadTitle)reply=finishedDraft(source,codes);
    }
    if(!reply)return {reply,thought:source};
    const prefix=source.slice(0,source.lastIndexOf(reply)).trimEnd();
    return {reply,thought:lead?prefix:prefix.replace(/(?:^|\r?\n)[ \t　]*(?:\x60{3}|~~~)[^\r\n]*$/u,'').trimEnd()};
  }
  if(lead){
    const body=outsideLead(source,'',partial);
    if(body.thought)parts.push(body.thought);
    return {reply:parts.length?leadBoundary(body.reply,partial):body.reply,thought:parts.filter(Boolean).join('\n')};
  }
  let reply=source.replace(/<(?:think|thinking|reasoning)>([\s\S]*?)(?:<\/(?:think|thinking|reasoning)>|$)/gi,(_,value)=>{
    parts.push(value);return '';
  });
  if(partial){
    const at=reply.lastIndexOf('<');
    if(at>=0&&thoughtTags.some(tag=>tag.startsWith(reply.slice(at).toLowerCase())))reply=reply.slice(0,at);
  }
  return {reply,thought:parts.filter(Boolean).join('\n')};
}
function closedDelivery(value){
  const end=value.trimEnd();
  // 只处理普通栏的旧式山雀标题。
  if(/<(?:查询|query)>/i.test(end)||/\x60{3}$/.test(end)){
    const line=/^[ \t　]*(?=<(?:content|操作|operation|查询|query)>|\x60{3})/im.exec(end);
    if(!line||queryIntro(end.slice(0,line.index)))return '';
    const result=end.slice(line.index).trimStart();
    try{const data=decodeReply(result);if(data)return result;}catch{}
    return '';
  }
  const last=/<\/(content|操作|operation|查询|query)>$/i.exec(end);
  if(!last||/^(?:查询|query)$/i.test(last[1]))return '';
  const action=/^(?:操作|operation)$/i.test(last[1]);
  let at=action?[...end.matchAll(/<(?:操作|operation)>/gi)].at(-1)?.index??-1:end.toLowerCase().lastIndexOf('<content>');
  if(at<0)return '';
  if(action){
    const before=end.slice(0,at).trimEnd();
    const opening=before.toLowerCase().lastIndexOf('<content>');
    if(opening>=0&&/<\/content>$/i.test(before))at=opening;
  }
  const prefix=end.slice(0,at);
  if(!/(?:^|\n)[ \t　]*$/.test(prefix)||/<\/(?:操作|查询|operation|query|content)>\s*$/i.test(prefix)||exampleIntro(prefix))return '';
  const result=end.slice(at);
  try{if(decodeReply(result))return result;}catch{ /* 只使用末尾已经能独立验收的交付。 */ }
  return '';
}

// HD-LEAD-WORK-RECORD · 只分出普通栏开头的完整山雀记录，正式答复仍由原解析器核对。
function leadRecord(value){
  const at=value.indexOf('<制作核对>');
  if(at<0)return;
  const record=value.slice(0,at),body=value.slice(at);
  if(/<\/?(?:content|操作|operation|查询|query|制作核对)>/i.test(record))return;
  const names=['任务确认','通用资料分析','资料展开与创作价值','创想发展与工作分配','交付自检'];
  const phases=[...record.matchAll(/^## Phase (\d+)[ \t　]+(.+)$/gm)];
  if(phases.length!==names.length||phases.some((m,i)=>Number(m[1])!==i+1||m[2].trim()!==names[i]))return;
  const checklist=/^<制作核对>[\s\S]+?<\/制作核对>\s*/.exec(body);
  if(!checklist||body.match(/<\/?制作核对>/g)?.length!==2)return;
  const delivery=body.slice(checklist[0].length);
  if(!/^<content>[\s\S]+?<\/content>/i.test(delivery)){
    if(!/^(?:<(?:操作|operation|查询|query)>|\x60{3})/i.test(delivery))return;
    try{if(!decodeReply(delivery))return;}catch{return;}
  }
  return {record,body};
}
// HD-WRITER-CHECKLIST · 有些写手沿用清单的括号。只分离回件开头成对独占一行的核对标记。
export function writerChecklist(value,partial=false){
  const body=value.trimStart(),open='【制作核对】';
  if(partial&&open.startsWith(body))return {reply:''};
  if(!body.startsWith(open))return;
  const tail=body.slice(open.length);
  if(partial&&!tail.trim())return {reply:''};
  if(!/^[ \t]*\r?\n/.test(tail))return;
  const end=/^[ \t]*【制作核对 完】[ \t]*(?:\r?\n|$)/m.exec(tail);
  const check=tail.slice(0,end?.index);
  if(/^[ \t]*【(?:\s*\d+\s*(?:完)?\s*|制作核对)】[ \t]*$/m.test(check))return;
  if(!end||partial&&!end[0].endsWith('\n'))return partial?{reply:''}:undefined;
  if(check.trim())return {checklist:check.trim(),reply:tail.slice(end.index+end[0].length).trimStart()};
}
// HD-STUDIO-CHECKLIST · 只读答复开头单独交回的核对单，流式半个标签也不进入正式回复。
function splitChecklist(value,partial,lead){
  const open='<制作核对>',close='</制作核对>',body=value.trimStart();
  if(open.startsWith(body)&&partial)return {reply:'',checklist:''};
  if(!body.startsWith(open))return {reply:value};
  const tail=body.slice(open.length),end=tail.indexOf(close);
  if(end>=0)return {checklist:tail.slice(0,end).trim(),reply:tail.slice(end+close.length).trimStart()};
  const next=lead&&/<(?:content|操作|operation|查询|query)>/i.test(tail)?-1:tail.search(/^[ \t]*(?:【\s*\d+\s*】|\{)/m);
  if(next>=0)return {checklist:tail.slice(0,next).trim(),reply:tail.slice(next).trimStart()};
  const at=tail.lastIndexOf('<');
  return {checklist:(at>=0&&close.startsWith(tail.slice(at))?tail.slice(0,at):tail).trim(),reply:''};
}
// HD-STUDIO-RESPONSE · 渠道返回的思考只供查看。交稿、追问和解析都只读答复。
// HD-DESK-THINK-MODE · 同一岗位的试拼、实发和记录共用这次连接的选择。
function routeOf(item,role,preferred) {
  if(!item)return {};
  let hostname='';
  try{hostname=new URL(item['api-url']).hostname;}catch{}
  const api=context().CONNECT_API_MAP?.[item.api];
  const source=api?.source||item.api;
  const custom=source==='custom',plain=api?.selected==='textgenerationwebui';
  const flash=custom&&hostname==='api.deepseek.com'&&/flash/i.test(item.model);
  const forced=custom&&hostname==='qianfan.baidubce.com'&&/^glm-5\.3(?:-flash)?$/i.test(item.model);
  const known=custom&&(/(?:^|\.)(?:deepseek\.com|bigmodel\.cn|z\.ai)$/.test(hostname)||/(?:^|\/)(?:deepseek|glm)-/i.test(item.model));
  const initial=role==='sort'&&!forced?(flash?'off':'auto'):'on';
  const mode=plain?'auto':(['on','off','auto'].includes(preferred)?preferred:initial);
  const payload={};
  let request='default';
  if(mode==='off'){
    if(!forced&&(custom||['deepseek','zai'].includes(source)))payload.custom_include_body=JSON.stringify({thinking:{type:'disabled'}});
    request=forced?'quiet':'disable';
  }else if(mode==='on'){
    payload.include_reasoning=true;
    const effort=['claude','makersuite','google','vertexai','openrouter','openai','oai'].includes(source);
    if(effort)payload.reasoning_effort='medium';
    if(known&&!forced)payload.custom_include_body=JSON.stringify({thinking:{type:'enabled'}});
    request=known||effort||['zai','moonshot','deepseek'].includes(source)?'enable':'return';
  }
  const post=postName(item['prompt-post-processing']);
  return {info:{model:text(item.model),post,flash,forced,plain,mode,request},payload};
}
async function ask(options,binding,prepare) {
  const {profile,messages,maxTokens,stream=false,signal,onText,onThinking,onStart,onReport,role}=options;
  const item = available().get(profile);
  if (!item || !binding || binding.id !== item.id || binding.key !== profileKey(item) ||
    !!binding.vertexAuthMode!==(sourceOf(item)==='vertexai'))
    throw Error('连接已变动，请重新核对「模型连接」。');
  const limit = Number(maxTokens);
  if (!Number.isSafeInteger(limit) || limit < 1) throw Error('请填写有效的输出上限。');
  const useNative=role!=='sort'&&messages[0]?.studioPreset;
  const locked=useNative?{...item}:null;
  let start='';
  const layered=role!=='sort'&&(!!useNative||messages.some(m=>m.lesson||m.studioPrefill));
  let checklist,workRecord,phaseBoundary,inlineThought='',continuation='',phaseMode=false;
  const response=(raw,partial=false)=>{
    const split=phaseMode?phaseReturn(raw,continuation,partial,hasSeparate,!stopped||stopped==='stop'):splitReturn(raw,partial,role,!stopped||stopped==='stop',options.codes,hasSeparate);
    inlineThought=split.thought||'';
    phaseBoundary=phaseMode&&raw.trim()?split.boundary:undefined;
    let result=split.reply;
    if(phaseMode)return result;
    if(!layered)return result;
    if(partial&&role!=='lead'&&!/【\s*\d+\s*】|<制作核对>|【制作核对】/.test(result))return '';
    const body=result.trimStart();
    const prefix=start&&!/^(?:<制作核对>|<查询>|<query>|<content>|<操作>|<operation>|【|[{｛]|\x60{3})/i.test(body)&&!(partial&&'<制作核对>'.startsWith(body))?start:'';
    let normal=prefix+result;
    if(role==='lead'&&!prefix&&body&&('## Phase 1'.startsWith(body)||body.startsWith('## Phase 1'))){
      if(partial)return '';
      const separated=leadRecord(result);
      if(separated){
        workRecord=separated.record;
        normal=separated.body;
      }else if(/^## Phase 1[ \t　]+任务确认/.test(body)&&!/<(?:content|操作|operation|查询|query)>/i.test(body)){
        workRecord=result;
        return '';
      }
    }
    const parts=(isWriter(role)&&writerChecklist(normal,partial))||splitChecklist(normal,partial,role==='lead');
    checklist=parts.checklist;
    return parts.reply;
  };
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal?.aborted) cancel();
  signal?.addEventListener('abort', cancel, { once: true });
  let value = '', callbackError, stopped;
  let received=false, thinking=false,hasSeparate=false, raw='',thought='',usage;
  const {info,payload}=routeOf(item,role,options.thinking);
  if(binding.vertexAuthMode){
    Object.assign(payload,vertexFields(item,binding.vertexAuthMode));
    // 连接管理器会自动合入档案中被排除的旧编号。undefined 在发送时随 JSON 序列化省略。
    if(!useNative)payload.secret_id=binding.key||undefined;
  }
  const metadata={...info,stream:!!stream,maxTokens:limit};
  if(useNative)metadata.post=postName(useNative.settings?.custom_prompt_post_processing);
  let next=0;
  const report=(done=false)=>{
    if(!onReport||(!done&&Date.now()<next))return;
    next=Date.now()+350;
    onReport({...metadata,...(phaseBoundary?{phaseBoundary}:{}),thought:[...new Set([thought,inlineThought].filter(Boolean))].join('\n'),reply:value,...(workRecord?{workRecord}:{}),...(checklist?{checklist}:{}),
      finish:stopped,usage,ended:done?Date.now():0});
  };
  try {
    controller.signal.throwIfAborted();
    const native=useNative?await prepare(context(),locked,options,payload,true,info.mode):null;
    controller.signal.throwIfAborted();
    if(native){
      const latest=available().get(profile);
      if(!latest||['id','secret-id','model','api','api-url','proxy','custom-api-format'].some(k=>latest[k]!==locked[k]))
        throw new PreparationError('连接已变动，请重新核对「模型连接」。');
      metadata.post=native.post;
    }
    const sent=native?.messages||forThinking(messages,info.mode);
    let tail=native?.data.assistant_prefill||'';
    for(let i=sent.length-1;i>=0&&sent[i].studioPrefill&&sent[i].role==='assistant';i--)tail=sent[i].content+tail;
    if(role==='lead'){
      continuation=openPrefill(tail);
      phaseMode=!!continuation||sent.some(r=>r.role==='system'&&/^## phase /m.test(r.content));
    }
    const open=tail.lastIndexOf('<制作核对>');
    if(open>tail.lastIndexOf('</制作核对>'))start=tail.slice(open);
    const pending = native?context().ChatCompletionService.sendRequest(native.data,false,controller.signal):
      context().ConnectionManagerRequestService.sendRequest(item.id, sent.map(({role,content})=>({role,content})), limit, {
      stream: Boolean(stream), signal: controller.signal, extractData: Boolean(stream), includePreset: false, includeInstruct: false,
    },payload);
    const [result]=await Promise.all([pending,onStart?.({...metadata,messages:publicMessages(sent)})]);
    controller.signal.throwIfAborted();
    if (typeof result === 'function') {
      for await (const chunk of result()) {
        controller.signal.throwIfAborted();
        received=true;
        if(typeof chunk?.state?.reasoning==='string'&&chunk.state.reasoning.trim()){
          thought=chunk.state.reasoning;
          hasSeparate=true;
        }
        if(!thinking&&thought){
          thinking=true;
          if(!value)onThinking?.();
        }
        if (typeof chunk?.text !== 'string'){report();continue;}
        raw = chunk.text;
        const visibleText = response(raw, true);
        if (visibleText === value){report();continue;}
        value = visibleText;
        report();
        try { await onText?.(value); } catch (error) { callbackError = error; throw error; }
      }
      value = response(raw);
      if(!value.trim()&&raw.trim())thinking=true;
    } else{
      const choice=result?.choices?.[0];
      stopped=text(choice?.finish_reason)||undefined;
      const data=choice?.message||result;
      const parts=Array.isArray(data?.content)?data.content:result?.responseContent?.parts;
      const blocks=Array.isArray(parts)?parts:[];
      raw=text(data?.content??choice?.text??result?.content??result?.text??result)||blocks.filter(b=>!b?.thought&&(!b?.type||b.type==='text')).map(b=>text(b?.text)).filter(Boolean).join('\n\n');
      thought=text(data?.reasoning_content)||text(data?.reasoning)||blocks.flatMap(b=>
        b?.thought?[text(b.text)]:b?.type==='thinking'?Array.isArray(b.thinking)?b.thinking.map(x=>text(x?.text)):[text(b.thinking)]:[]
      ).filter(Boolean).join('\n\n');
      const counts=result?.usage;
      if(counts){
        usage={};
        for(const [k,v] of Object.entries({input:counts.prompt_tokens,output:counts.completion_tokens,thinking:counts.completion_tokens_details?.reasoning_tokens})){
          if(Number.isSafeInteger(v)&&v>=0)usage[k]=v;
        }
      }
      hasSeparate=!!thought.trim();
      value=response(raw);
      thinking=!!(thought||inlineThought);
    }
    controller.signal.throwIfAborted();
  } catch (error) {
    if (controller.signal.aborted || error?.name === 'AbortError' || error?.cause?.name === 'AbortError')
      throw new DOMException('已停止这次制作请求。', 'AbortError');
    controller.abort();
    if(error instanceof PreparationError)throw error;
    if (callbackError) throw callbackError;
    const detail=[error?.message,error?.cause?.message,error?.cause?.cause?.message].filter(Boolean).join(' ');
    const status=detail.match(/(?:\bHTTP(?:\/[\d.]+)?|status(?: code)?|response)[ :]+([45]\d\d)\b/i)?.[1];
    const hint=[
      [/insufficient (?:quota|balance|funds|credit)|insufficient_quota|额度不足|余额不足|quota exceeded|payment required|欠费|余额耗尽|\b402\b/i,'可用额度不足'],
      [/model not found|model_not_found|no available|无可用|未找到可用|模型不存在|不可用模型|无此模型|无可用渠道|no channel|not support.*model/i,'当前模型或线路不可用'],
      [/forbidden|permission denied|insufficient permissions?|权限不足|无权限|禁止访问|access denied|\b403\b/i,'访问被拒，请核对模型或线路权限'],
      [/unauthorized|invalid (?:api |secret )?key|invalid token|鉴权失败|无效.*(?:密钥|令牌)|(?:密钥|令牌).*(?:无效|过期|错误)|未授权|\b401\b/i,'服务未接受连接凭证'],
      [/429|rate.?limit|too many requests|限流|繁忙|overload/i,'请求过多或服务忙'],
      [/bad request|unprocessable (?:entity|content)|\b(?:400|422)\b/i,'请求格式或参数被拒'],
      [/timeout|timed out|超时/i,'连接超时'],
      [/streaming|流式|eventstream|unexpected token|json/i,'返回格式不符，可改为整批等待'],
      [/context length|max_tokens|超出.*长度|参数|上限/i,'连接参数或长度不适用'],
      [/fetch failed|failed to fetch|network|socket|reset/i,'连接中断']
    ].find(([pattern])=>pattern.test(detail));
    throw Error(profile+' · '+(hint?.[1]||'酒馆没有返回具体原因')+(status?'（'+status+'）':'')+'。可在模型连接中调整，再手动重试。');
  } finally {
    signal?.removeEventListener('abort', cancel);
    report(true);
  }
  if(stopped==='length'){
    if(value.trim())await onText?.(value);
    throw Error(value.trim()?'达到输出上限，回复没写完。可调高输出上限或缩短篇幅。':'达到输出上限，还没收到正文。可在模型连接调高上限。');
  }
  if(stopped==='content_filter')throw Error('服务未返回可用正文，可换另一条连接。');
  if(!value.trim()){
    if(stream&&!received)throw Error('没有收到可识别的逐段回复，可改用整批等待。');
    if(workRecord&&!checklist)throw Error('只收到工作记录，没收到完整答复。可查看回件。');
    if(checklist)throw Error('只收到制作核对，没收到正式成果。可查看回件。');
    if(phaseBoundary==='unfinished')throw Error('山雀回件没有清楚标出制作核对的结束位置，无法识别正式交付。请查看回件后重新提问。');
    if(phaseBoundary==='closed')throw Error('山雀结束制作核对后没有正式交付。请查看回件后重新提问。');
    if(thinking)throw Error('只收到思考，没收到正文。可查看回件或调整输出上限。');
    throw Error('连接没有返回可用正文。');
  }
  return value;
}

async function post(path, data) {
  try {
    const response = await fetch(path, {
      method: 'POST', headers: context().getRequestHeaders(), body: JSON.stringify(data), cache: 'no-store',
    });
    if (response.ok) return await response.json();
  } catch { /* 不转发宿主原始报错。 */ }
  throw Error('未能读取酒馆资料，请重新选择。');
}

function activeCard(ctx) {
  return ctx.groupId ? null : ctx.characters?.[ctx.characterId];
}
function cards() {
  const ctx = context(), current = activeCard(ctx)?.avatar;
  return ctx.characters.filter(c => c?.avatar).map(c => ({
    id: c.avatar, name: c.name || c.avatar, current: c.avatar === current,
  }));
}
function selectedCard(ctx, avatar) {
  const card = ctx.characters.find(c => c?.avatar === avatar);
  if (!card) throw Error('所选角色已变更，请重新选择资料。');
  return card;
}
function bookRows(book) {
  return Object.entries(book?.entries || {}).filter(([, e]) => e && typeof e === 'object' && !Array.isArray(e));
}
function number(value) {
  return /^\d+$/.test(String(value ?? '')) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
}
function entriesOf(book, embedded) {
  const rows = bookRows(book);
  const ids = rows.map(([key, e]) => number(e.uid) ?? number(e.id) ?? (Array.isArray(book.entries) ? null : number(key)));
  const used = new Set(ids);
  let spare = rows.length;
  return rows.map(([, e], i) => {
    let uid = ids[i];
    if (uid === null) {
      while (used.has(spare)) spare++;
      uid = used.has(i) ? spare++ : i;
      used.add(uid);
    }
    const comment = text(e.comment).trim() || text(e.title).trim() || (embedded ? text(e.name).trim() : '');
    return { uid, comment, content: text(e.content) };
  });
}
// HD-STUDIO-CHAT-VISIBLE · 按聊天显示稿取材，跳过思考和系统楼后仍按原楼层编号。
export function chatEntries(rows, ctx) {
  if (!Array.isArray(rows)) throw Error('无法读取选中的聊天。');
  const messages = rows[0] && Object.hasOwn(rows[0], 'chat_metadata') ? rows.slice(1) : rows;
  return messages.flatMap((m, i) => {
    if (!m || m.is_system) return [];
    const shown = text(m.extra?.display_text ?? m.mes);
    if (!shown.trim()) return [];
    const parsed = ctx.parseReasoningFromString?.(shown)?.content ?? shown;
    const content = parsed.replace(/<(think|thinking|reasoning)(?:\s[^>]*)?>[\s\S]*?(?:<\/\1\s*>|$)/gi, '');
    if (!content.trim()) return [];
    const speaker = text(m.name).trim() || (m.is_user ? '用户' : '角色');
    return [{ uid: i, comment: '第 ' + (i + 1) + ' 条 · ' + speaker, content }];
  });
}

// HD-STUDIO-PRESET-HOST · 读取酒馆已存预设，实时模式只在本次制作资料上拼装。
function presetReader(){
  let modules;
  const manager=()=>context().getPresetManager('openai');
  if(typeof window!=='undefined' && context()?.getPresetManager)Promise.all([import('/scripts/openai.js'),import('/scripts/extensions/regex/engine.js')])
    .then(result=>{modules=result;}).catch(()=>{});
  function library(){
    const {presets,preset_names:names}=manager().getPresetList();
    const rows=Array.isArray(names)?names.map((name,i)=>[name,i]):Object.entries(names);
    return new Map(rows.filter(([name,i])=>name&&presets[i]).map(([name,i])=>[name,presets[i]]));
  }
  function list(){
    const names=[...library().keys()];
    return {names,current:manager().getSelectedPresetName()};
  }
  function saved(name){
    const settings=manager().getCompletionPresetByName?.(name)||library().get(name);
    if(!settings)throw Error('酒馆里找不到这份预设，请重新选择。');
    return {name,rows:presetBlocks(settings),native:nativePreset(name,settings)};
  }
  // 仅在空的资料位置上试算输入包裹，避免引文中的宏被交给主聊天。
  function inputAt(depth,name=manager().getSelectedPresetName()){
    const engine=context().extensionSettings?.disabledExtensions?.includes('regex')?null:modules?.[1];
    const preset=engine&&name&&(manager().getCompletionPresetByName?.(name)||library().get(name));
    return inputWrapper(engine,name,preset,depth);
  }
  // 复制小铅笔当前的行与开关。此时还不能用主聊天的角色和变量展开它们。
  function snapshot(){
    const api=modules?.[0],current=api?.promptManager;
    if(!current?.activeCharacter)throw Error('酒馆当前预设还没准备好，请稍后刷新，或改用精选。');
    const rows=[];
    for(const item of current.getPromptOrderForCharacter(current.activeCharacter)){
      const p=current.getPromptById(item.identifier);
      if(p)rows.push(presetBlock(p,item.enabled));
    }
    const name=manager().getSelectedPresetName()||'当前预设';
    return {name,rows,native:nativePreset(name,library().get(name),api)};
  }
  function live(){
    const source=snapshot(),name=source.name;
    const rows=source.rows.filter(r=>r.enabled&&r.triggered!==false);
    if(!rows.length)throw Error('当前没有启用的提示词，请检查酒馆预设。');
    return {...source,rows,
      input:inputAt(0,name),earlier:inputAt(2,name)};
  }
  function macros(){
    const {parser,cstWalker,engine,registry}=globalThis.SillyTavern?.getContext?.()?.macros||{};
    return {parser,cstWalker,engine,registry,trimContent:engine?.trimScopedContent?.bind(engine)};
  }
  return {list,saved,live,snapshot,inputAt,macros};
}

export function hostAdapter() {
  const prepare=nativeRequests();
  async function preview(options){
    const {profile,role,messages}=options,item=available().get(profile);
    const {info,payload}=routeOf(item,role,options.thinking);
    if(item&&sourceOf(item)==='vertexai'){
      const binding=vertexBinding(item,await post('/api/secrets/read',{}).catch(()=>null));
      if(binding.issue)throw new PreparationError(binding.issue);
      Object.assign(payload,vertexFields(item,binding.vertexAuthMode));
    }
    const native=await prepare(context(),item,options,payload,false,info.mode);
    const view=native?{...info,post:native.post,messages:publicMessages(native.messages)}:{...info,messages:forThinking(messages,info.mode)};
    if(!item)return {...view,note:'连接已变更，当前显示组装稿。'};
    // 酒馆的整理预览和生成共用同一个处理器。只给整理器消息和称呼，不改留给实发的原件。
    const type=native?native.data.custom_prompt_post_processing:item['prompt-post-processing'];
    if(!type||type==='none'||context().CONNECT_API_MAP?.[item.api]?.selected==='textgenerationwebui')return view;
    const {user_name,char_name,group_names}=native?.data||{};
    try{
      const result=await post('/api/backends/chat-completions/process',{
        type,user_name,char_name,group_names,messages:view.messages.map(({role,content})=>({role,content}))
      });
      if(!result?.messages?.length||!Array.isArray(result.messages)||result.messages.some(m=>typeof m?.content!=='string'))throw Error();
      view.processed=publicMessages(result.messages);
    }catch{view.note='酒馆未返回整理结果，仅显示交给酒馆的消息。';}
    return view;
  }
  let inventory = new Map();
  async function sources(cardId) {
    const index = inventory = new Map();
    const ctx = context(), avatar = cardId || activeCard(ctx)?.avatar;
    if (!avatar) return [];
    const current = selectedCard(ctx, avatar);
    const card = current.shallow || !current.data ? await post('/api/characters/get', { avatar_url: avatar }) : current;
    const { world_info } = await import('/scripts/world-info.js');
    const files = await post('/api/characters/chats', { avatar_url: avatar, simple: true }).catch(()=>null);
    if (index !== inventory) throw Error('已选择其他资料。');
    const live = context(), isCurrent = activeCard(live)?.avatar === avatar;
    selectedCard(live, avatar);
    const options = [];
    function add(kind, key, name, count) {
      const id = [kind, avatar, key].map(encodeURIComponent).join(':');
      if (index.has(id)) return;
      index.set(id, { kind, key, avatar, name, embedded: kind === 'card' ? embedded : null });
      options.push({ id, name, kind, ...(count == null ? {} : { count }) });
    }
    const embedded = card.data?.character_book;
    if (embedded?.entries) add('card', '', '卡内嵌 · ' + (embedded.name || card.name), bookRows(embedded).length);
    const base = avatar.replace(/\.[^/.]+$/, '');
    const extra = world_info?.charLore?.find(row => row.name === base)?.extraBooks || [];
    const names = live.getWorldInfoNames();
    for (const name of [card.data?.extensions?.world, ...extra, isCurrent && live.chatMetadata?.world_info])
      if (name && names.includes(name)) add('book', name, name);
    const currentId = stem(isCurrent ? live.chatId : card.chat);
    const ids = Object.values(files || {}).map(f => f?.file_id || stem(f?.file_name)).filter(Boolean);
    if (isCurrent && currentId && live.chat?.length) add('chat', currentId, currentId);
    ids.sort((a, b) => Number(b === currentId) - Number(a === currentId));
    for (const id of ids) add('chat', id, id);
    for(const row of options)if(row.kind==='chat')row.current=Boolean(isCurrent&&row.name===currentId);
    if(!files)options.notice='没能读取聊天目录，角色书仍可选择。';
    return options;
  }
  async function read(id) {
    const source = inventory.get(id);
    if (!source) throw Error('请从所选角色的资料中重新选择。');
    const { kind, key, avatar, name } = source;
    const ctx = context(), current = selectedCard(ctx, avatar);
    let entries;
    if (kind === 'chat') {
      const rows = activeCard(ctx)?.avatar === avatar && stem(ctx.chatId) === key && ctx.chat?.length ? ctx.chat :
        await post('/api/chats/get', { avatar_url: avatar, ch_name: current.name, file_name: key });
      entries = chatEntries(rows, ctx);
    } else {
      let book;
      if (kind === 'card') {
        book = source.embedded;
      } else {
        try { book = await ctx.loadWorldInfo(key); }
        catch { throw Error('未能读取选中的世界书。'); }
      }
      entries = entriesOf(book, kind === 'card');
    }
    selectedCard(context(), avatar);
    if (inventory.get(id) !== source) throw Error('资料列表已更新，请重新选择。');
    if (!entries.length) throw Error('所选资料没有可读取的条目。');
    return { name, entries, ...(kind==='card'?{cardName:current.name||current.data?.name||''}:{}) };
  }
  // 旧工程只记录卡内书的来源编号，严格按原编号取名。
  function cardNameForSource(source){
    return globalThis.SillyTavern?.getContext?.()?.characters?.find(c=>c?.avatar&&'card:'+encodeURIComponent(c.avatar)+':'===source)?.name||'';
  }
  return { presets:presetReader(), cardNameForSource, profiles: () => [...available().keys()], profileId: name=>available().get(name)?.id, route: (name,role,mode)=>routeOf(available().get(name),role,mode).info, checkConnections:focus=>checkConnections(focus,prepare), preview,cards,sources,read };
}
