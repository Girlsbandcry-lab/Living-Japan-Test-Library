// HD-WORKSHOP-HOST · 只读所选卡的资料，独立调用作者指定的连接。
import {isWriter,leadTitle,thoughtTitles} from './roles.mjs';
import {decodeReply,exampleIntro,leadBoundary} from './lead-reply.mjs';
import {nativePreset,nativeRequests,PreparationError,publicMessages,postName,inputWrapper,presetText} from './native-request.mjs';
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

// HD-STUDIO-SAVED-KEY · 只认指定连接保存的密钥记录，不借当前聊天的选择。
async function checkConnections(focus,prepare) {
  const state = await post('/api/secrets/read', {}).catch(() => null);
  const records = state?.api_key_custom;
  const known = records === null || (Array.isArray(records) && records.every(r => text(r?.id).trim()));
  const ids = new Set(known ? records?.map(r => r.id) : []);
  const issues = Object.create(null), bindings = new Map();
  for (const [name, item] of available()) {
    const key = text(item['secret-id']);
    if (!key.trim() || item.exclude?.includes('secret-id')) issues[name] = '未绑定密钥';
    else if (item.api === 'custom' && !known) issues[name] = '暂时无法核对';
    else if (item.api === 'custom' && !ids.has(key)) issues[name] = '找不到原密钥';
    else bindings.set(name, { id: item.id, key });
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
// HD-MIXED-DRAFT · 只在普通回件收完后分出自检题头后的成稿，逐项的字段与条件仍由收稿处核对。
function finishedDraft(source,codes){
  const lines=[...source.matchAll(/^[ \t　]*【\s*(\d+)\s*(完)?\s*】[ \t　]*\r?$/gm)];
  if(!lines.length||lines.length%2||source.slice(lines.at(-1).index+lines.at(-1)[0].length).trim())return '';
  const start=lines[0].index,prefix=source.slice(0,start);
  if(exampleIntro(prefix)||/^\s*(?:\x60{3}|~~~)/m.test(prefix))return '';
  const seen=new Set();
  for(let i=0;i<lines.length;i+=2){
    const open=lines[i],close=lines[i+1],code=open[1].padStart(2,'0');
    const block=source.slice(open.index+open[0].length,close.index).trimStart();
    if(open[2]||!close[2]||close[1]!==open[1]||seen.has(code)||codes&&codes[i/2]!==code)return '';
    if(!/^(?:确认条件|一句话介绍|常驻正文|切片正文|分类正文|环境正文|活动正文|缺料)\s*[:：]/u.test(block))return '';
    if(i&&source.slice(lines[i-1].index+lines[i-1][0].length,open.index).trim())return '';
    seen.add(code);
  }
  return codes&&seen.size!==codes.length?'':source.slice(start);
}
function splitReturn(raw,partial,role,canFinish,codes,separate){
  const parts=[],body=raw.trimStart().replace(/^\x60+/,'');
  const headed=thoughtTitles.find(title=>body.startsWith(title));
  if(partial&&raw.trim()&&thoughtTitles.some(title=>title.startsWith(body)))return {reply:''};
  const first=/<(\/?)(?:think|thinking|reasoning)>/i.exec(raw);
  const lead=role==='lead';
  if(lead&&partial&&separate&&!first&&!headed&&!/^\s*[\[{]|<(?:content|操作|查询|制作核对)>/i.test(raw))return {reply:''};
  let source=raw;
  if(first?.[1]){
    const prefix=source.slice(0,first.index);
    const literal=lead&&(/^\s*[\[{]/.test(prefix)||/[“「『‘"'\x60]\s*$/.test(prefix)&&/^\s*[”」』’"'\x60]/.test(source.slice(first.index+first[0].length)));
    if(headed||!literal&&!/<(?:content|操作|查询)>|【\s*\d+\s*】/i.test(prefix)){
      parts.push(prefix);source=source.slice(first.index+first[0].length);
    }
  }else if(headed&&!first){
    let reply='';
    if(!partial&&canFinish){
      if(role==='lead')reply=closedDelivery(source,true);
      else if(isWriter(role)&&headed!==leadTitle)reply=finishedDraft(source,codes);
    }
    return {reply,thought:reply?source.slice(0,source.lastIndexOf(reply)).trimEnd():source};
  }
  let reply=source.replace(/<(?:think|thinking|reasoning)>([\s\S]*?)(?:<\/(?:think|thinking|reasoning)>|$)/gi,(_,value)=>{
    parts.push(value);return '';
  });
  if(partial){
    const at=reply.lastIndexOf('<');
    if(at>=0&&thoughtTags.some(tag=>tag.startsWith(reply.slice(at).toLowerCase())))reply=reply.slice(0,at);
  }
  if(lead&&parts.length)reply=leadBoundary(reply,partial);
  return {reply,thought:parts.filter(Boolean).join('\n')};
}
function closedDelivery(value,ordinary=false){
  const end=value.trimEnd();
  const last=/<\/(content|操作|查询)>$/i.exec(end);
  if(!last||last[1]==='查询'&&!ordinary)return '';
  let at=end.toLowerCase().lastIndexOf('<'+last[1].toLowerCase()+'>');
  if(at<0)return '';
  if(last[1]==='操作'){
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
  if(/<\/?(?:content|操作|查询|制作核对)>/i.test(record))return;
  const names=['任务确认','通用资料分析','资料展开与创作价值','创想发展与工作分配','交付自检'];
  const phases=[...record.matchAll(/^## Phase (\d+)[ \t　]+(.+)$/gm)];
  if(phases.length!==names.length||phases.some((m,i)=>Number(m[1])!==i+1||m[2].trim()!==names[i]))return;
  if(!/^<制作核对>[\s\S]+?<\/制作核对>\s*<content>[\s\S]+?<\/content>/i.test(body)||
    body.match(/<\/?制作核对>/g)?.length!==2)return;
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
  const next=lead&&/<(?:content|操作|查询)>/i.test(tail)?-1:tail.search(/^[ \t]*(?:【\s*\d+\s*】|\{)/m);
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
  const forced=hostname==='qianfan.baidubce.com'&&/^glm-5\.3(?:-flash)?$/i.test(item.model);
  const known=custom&&(/(?:^|\.)(?:deepseek\.com|bigmodel\.cn|z\.ai)$/.test(hostname)||/(?:^|\/)(?:deepseek|glm)-/i.test(item.model));
  const initial=role==='sort'?(flash?'off':'auto'):'on';
  const mode=forced?'on':plain?'auto':(['on','off','auto'].includes(preferred)?preferred:initial);
  const payload={};
  let request='default';
  if(mode==='off'){
    if(custom||['deepseek','zai'].includes(source))payload.custom_include_body=JSON.stringify({thinking:{type:'disabled'}});
    request='disable';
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
  if (!item || !binding || binding.id !== item.id || binding.key !== item['secret-id'])
    throw Error('连接已变动，请重新核对「模型连接」。');
  const limit = Number(maxTokens);
  if (!Number.isSafeInteger(limit) || limit < 1) throw Error('请填写有效的输出上限。');
  const prompt = messages.map(({ role, content }) => ({ role, content }));
  const useNative=role!=='sort'&&messages[0]?.studioPreset;
  const locked=useNative?{...item}:null;
  let tail='';
  for(let i=messages.length-1;i>=0&&messages[i].studioPrefill&&messages[i].role==='assistant';i--)
    tail=messages[i].content+tail;
  const open=tail.lastIndexOf('<制作核对>');
  const start=open>tail.lastIndexOf('</制作核对>')?tail.slice(open):'';
  const layered=role!=='sort'&&(!!start||!!useNative||messages.some(m=>m.lesson));
  let checklist,workRecord,inlineThought='';
  const response=(raw,partial=false)=>{
    const split=splitReturn(raw,partial,role,!stopped||stopped==='stop',options.codes,thought);
    inlineThought=split.thought||'';
    let result=split.reply;
    if(!partial&&role==='lead'&&!result.trim()&&(!stopped||stopped==='stop'))
      result=closedDelivery(thought)||closedDelivery(inlineThought)||result;
    if(!layered)return result;
    if(partial&&role!=='lead'&&!/【\s*\d+\s*】|<制作核对>|【制作核对】/.test(result))return '';
    const body=result.trimStart();
    const prefix=start&&!/^(?:<制作核对>|<查询>|<content>|【|\{)/i.test(body)&&!(partial&&'<制作核对>'.startsWith(body))?start:'';
    let normal=prefix+result;
    if(role==='lead'&&!prefix&&body&&('## Phase 1'.startsWith(body)||body.startsWith('## Phase 1'))){
      if(partial)return '';
      const separated=leadRecord(result);
      if(separated){
        workRecord=separated.record;
        normal=separated.body;
      }else if(/^## Phase 1[ \t　]+任务确认/.test(body)&&!/<(?:content|操作|查询)>/i.test(body)){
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
  let received=false, thinking=false, raw='',thought='',usage;
  const {info,payload}=routeOf(item,role,options.thinking);
  const metadata={...info,stream:!!stream,maxTokens:limit};
  if(useNative)metadata.post=postName(useNative.settings?.custom_prompt_post_processing);
  let next=0;
  const report=(done=false)=>{
    if(!onReport||(!done&&Date.now()<next))return;
    next=Date.now()+350;
    onReport({...metadata,thought:[...new Set([thought,inlineThought].filter(Boolean))].join('\n'),reply:value,...(workRecord?{workRecord}:{}),...(checklist?{checklist}:{}),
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
    const pending = native?context().ChatCompletionService.sendRequest(native.data,false,controller.signal):
      context().ConnectionManagerRequestService.sendRequest(item.id, prompt, limit, {
      stream: Boolean(stream), signal: controller.signal, extractData: Boolean(stream), includePreset: false, includeInstruct: false,
    },payload);
    const [result]=await Promise.all([pending,onStart?.({...metadata,messages:publicMessages(native?.messages||messages)})]);
    controller.signal.throwIfAborted();
    if (typeof result === 'function') {
      for await (const chunk of result()) {
        controller.signal.throwIfAborted();
        received=true;
        if(typeof chunk?.state?.reasoning==='string')thought=chunk.state.reasoning;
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
function chatEntries(rows, ctx) {
  if (!Array.isArray(rows)) throw Error('无法读取选中的聊天。');
  const messages = rows[0] && Object.hasOwn(rows[0], 'chat_metadata') ? rows.slice(1) : rows;
  return messages.flatMap((m, i) => {
    if (!m || m.is_system || typeof m.mes !== 'string') return [];
    const shown = text(m.extra?.display_text ?? m.mes);
    const content = visible(ctx.parseReasoningFromString?.(shown)?.content ?? shown);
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
  function block(p,enabled){
    const triggers=p.injection_trigger;
    return {id:p.identifier,name:p.name||p.identifier,role:['system','assistant','user'].includes(p.role)?p.role:'system',
      marker:!!p.marker,content:presetText(p.content),enabled:!!enabled,absolute:p.injection_position===1,
      ...(Array.isArray(triggers)&&triggers.length&&!triggers.includes('normal')?{triggered:false}:{}),
      depth:Number(p.injection_depth??4),order:Number(p.injection_order??100)};
  }
  function saved(name){
    const settings=manager().getCompletionPresetByName?.(name)||library().get(name);
    if(!settings)throw Error('酒馆里找不到这份预设，请重新选择。');
    const orders=(settings.prompt_order||[]).filter(r=>r.order?.length);
    const chosen=[100001,100000].map(id=>orders.find(r=>Number(r.character_id)===id)).find(Boolean)
      ||orders.slice().sort((a,b)=>b.order.length-a.order.length)[0];
    const byId=new Map((settings.prompts||[]).filter(Boolean).map(r=>[r.identifier,r]));
    const rows=[];
    for(const {identifier,enabled} of chosen?.order||[]){
      const row=byId.get(identifier);
      if(row){rows.push(block(row,enabled!==false));byId.delete(identifier);}
    }
    for(const row of byId.values())rows.push(block(row,!chosen&&row.enabled!==false));
    if(!rows.length)throw Error('这份预设里没有可用的提示词。');
    return {name,rows,native:nativePreset(name,settings)};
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
      if(p)rows.push(block(p,item.enabled));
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
    const native=await prepare(context(),item,options,payload,false,info.mode);
    const view=native?{...info,post:native.post,messages:publicMessages(native.messages)}:{...info,messages};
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
