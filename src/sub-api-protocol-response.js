const emptyReply=()=>({content:'',reasoning:'',finishReason:''});
const text=value=>typeof value==='string'?value:'';

export function subApiTokenUsage(payload) {
  const usage = payload?.usage || payload?.usageMetadata || {};
  const reasoning = usage.completion_tokens_details?.reasoning_tokens ?? usage.output_tokens_details?.reasoning_tokens ??
    usage.reasoning_tokens ?? usage.thoughtsTokenCount ?? payload?.reasoningTokens;
  const completion = usage.completion_tokens ?? usage.output_tokens ?? usage.candidatesTokenCount ?? payload?.completionTokens;
  return {
    ...(Number.isFinite(reasoning) && reasoning > 0 ? {reasoningTokens:reasoning} : {}),
    ...(Number.isFinite(completion) && completion > 0 ? {completionTokens:completion} : {}),
  };
}

function upstreamError(value,status) {
  if(!value || typeof value!=='object')return null;
  if(!value.error && value.type!=='error' && value.type!=='response.failed' && value.status!=='failed' && !value.error_code)return null;
  const detail=text(value.error?.message) || text(value.error) || text(value.response?.error?.message) ||
    text(value.error_msg) || text(value.message) || (status?'HTTP '+status:'上游返回失败状态');
  const err = new Error('副接口请求失败：'+detail);
  const info = value.error || value.response?.error;
  err.status = status || info?.status;
  err.param = info?.param;
  err.code = info?.code || value.error_code;
  return err;
}
function contentParts(parts,result) {
  for(const part of parts || []) {
    if(typeof part==='string')result.content+=part;
    else if(part?.thought===true)result.reasoning+=text(part.text);
    else if(part?.type==='thinking')result.reasoning+=text(part.thinking);
    else if(part?.type==='refusal')result.content+=text(part.refusal);
    else if(!part?.type || ['text','output_text'].includes(part.type))result.content+=text(part?.text);
  }
}
function responseItems(items,result) {
  for(const item of items || []) {
    if(item.type==='message')contentParts(item.content,result);
    else if(item.type==='reasoning')for(const summary of item.summary || [])result.reasoning+=text(summary.text);
  }
}

export function parseSubApiProtocolReply(format,payload) {
  const result=emptyReply();
  const error=upstreamError(payload);
  if(error)throw error;
  if(typeof payload==='string')return {...result,content:payload};
  if(!payload)return result;
  const choice=payload.choices?.[0], candidate=payload.candidates?.[0];
  if(choice) {
    const message=choice.message || choice.delta || choice;
    result.reasoning=text(message.reasoning_content) || text(message.reasoning);
    if(Array.isArray(message.content))contentParts(message.content,result);
    else result.content=text(message.content) || text(choice.text) || text(message.refusal);
    result.finishReason=text(choice.finish_reason);
  }else if(candidate) {
    contentParts(candidate.content?.parts,result);
    result.finishReason=text(candidate.finishReason);
  }else if(Array.isArray(payload.output) || format==='openai_responses' && payload.output_text) {
    responseItems(payload.output,result);
    result.content ||= text(payload.output_text);
    result.finishReason=text(payload.incomplete_details?.reason) || text(payload.status);
  }else{
    if(Array.isArray(payload.content))contentParts(payload.content,result);
    else result.content=text(payload.content) || text(payload.text) || text(payload.response);
    result.reasoning ||= text(payload.reasoning_content) || text(payload.reasoning);
    result.finishReason=text(payload.stop_reason) || text(payload.finishReason) || text(payload.promptFeedback?.blockReason);
  }
  return Object.assign(result,subApiTokenUsage(payload));
}

const partState=new WeakMap();
function appendResponsePart(acc,value,which,seen,done) {
  const key=which+':'+(value.output_index ?? value.item_id ?? 0)+':'+(value.content_index ?? value.summary_index ?? 0);
  if(done && seen.has(key))return;
  const fragment=text(done?value.text:value.delta);
  if(fragment){acc[which]+=fragment;seen.add(key);}
}
function append(acc,delta) {
  acc.content+=delta.content;
  acc.reasoning+=delta.reasoning;
  if(delta.finishReason)acc.finishReason=delta.finishReason;
  Object.assign(acc,subApiTokenUsage(delta));
}

export function applySubApiProtocolEvent(format,event,acc=emptyReply()) {
  if(!event)return acc;
  const value=Object.hasOwn(event,'data')?event.data:event;
  if(!value || typeof value!=='object')return acc;
  const kind=value.type || event.event;
  Object.assign(acc,subApiTokenUsage(value.response || value.message || value));
  const error=upstreamError(value);
  if(error)throw error;
  if(kind==='error')throw new Error(text(value.message) || '副接口返回了错误事件。');
  if(kind?.startsWith('response.')) {
    let seen=partState.get(acc);
    if(!seen){seen=new Set();partState.set(acc,seen);}
    if(kind==='response.output_text.delta' || kind==='response.output_text.done')appendResponsePart(acc,value,'content',seen,kind.endsWith('.done'));
    else if(kind==='response.reasoning_summary_text.delta' || kind==='response.reasoning_summary_text.done')appendResponsePart(acc,value,'reasoning',seen,kind.endsWith('.done'));
    else if(kind==='response.refusal.delta')acc.content+=text(value.delta);
    else if(kind==='response.completed' || kind==='response.incomplete') {
      const final=parseSubApiProtocolReply(format,value.response);
      if(final.content)acc.content=final.content;
      if(final.reasoning)acc.reasoning=final.reasoning;
      acc.finishReason=final.finishReason || kind.slice(9);
    }
  }else if(kind==='content_block_start') {
    contentParts([value.content_block],acc);
  }else if(kind==='content_block_delta') {
    if(value.delta?.type==='text_delta')acc.content+=text(value.delta.text);
    else if(value.delta?.type==='thinking_delta')acc.reasoning+=text(value.delta.thinking);
  }else if(kind==='message_delta'){
    acc.finishReason=text(value.delta?.stop_reason) || acc.finishReason;
  }else if(value.choices || value.candidates || typeof value.content==='string') {
    append(acc,parseSubApiProtocolReply(format,value));
  }
  return acc;
}

function replyFromBody(format,raw,response) {
  const trimmed=raw.trim();
  let payload=raw;
  if(trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {payload=JSON.parse(trimmed);} catch {throw new Error('副接口返回了不完整的 JSON。');}
  }
  if(response.ok===false) {
    const error = upstreamError(payload,response.status) || new Error('副接口请求失败（HTTP '+response.status+'）');
    error.status = response.status;
    throw error;
  }
  if(Array.isArray(payload)){
    const acc=emptyReply();
    for(const piece of payload)append(acc,parseSubApiProtocolReply(format,piece));
    return acc;
  }
  return parseSubApiProtocolReply(format,payload);
}

function eventReader(format,onUpdate) {
  const acc=emptyReply();
  let buffer='',name='',data=[];
  function dispatch() {
    if(data.length){
      const raw=data.join('\n').trim();
      if(raw && raw!=='[DONE]') {
        let obj;
        try{obj=JSON.parse(raw);}catch{throw new Error('副接口事件流包含不完整的 JSON。');}
        const before=[acc.content.length,acc.reasoning.length];
        applySubApiProtocolEvent(format,{event:name,data:obj},acc);
        if(before[0]!==acc.content.length || before[1]!==acc.reasoning.length)onUpdate?.(acc.content,acc.reasoning);
      }
    }
    name='';data=[];
  }
  function line(value) {
    if(!value){dispatch();return;}
    if(value.startsWith(':'))return;
    const colon=value.indexOf(':');
    const field=colon<0?value:value.slice(0,colon);
    const body=colon<0?'':value.slice(colon+1).replace(/^ /u,'');
    if(field==='event')name=body;
    else if(field==='data')data.push(body);
  }
  function feed(chunk,final=false) {
    buffer+=chunk;
    let start=0;
    for(let i=0;i<buffer.length;i++){
      const c=buffer[i];
      if(c!=='\n' && c!=='\r')continue;
      if(c==='\r' && i===buffer.length-1 && !final)break;
      line(buffer.slice(start,i));
      if(c==='\r' && buffer[i+1]==='\n')i++;
      start=i+1;
    }
    buffer=buffer.slice(start);
    if(final){if(buffer)line(buffer);dispatch();}
  }
  return {feed,acc};
}

export async function readSubApiProtocolResponse(format,response,{onUpdate,signal}={}) {
  const mime=String(response.headers?.get?.('content-type') || '').toLowerCase();
  const stream=eventReader(format,onUpdate);
  let mode='',raw='';
  const isEvent=source=>/^(?:data:|event:|id:|retry:|:)/u.test(source.trimStart());
  function consume(chunk,final=false) {
    if(mode==='events'){stream.feed(chunk,final);return;}
    raw+=chunk;
    if(mode==='body')return;
    if(isEvent(raw) || mime.includes('event-stream') && !/^[{[]/u.test(raw.trimStart()) && final){
      mode='events';stream.feed(raw.trimStart(),final);raw='';return;
    }
    if(raw.trimStart().match(/^[{[]/u) || raw.includes('\n') && raw.trim())mode='body';
  }
  if(!response.body?.getReader) {
    const body=typeof response.text==='function' ? await response.text() : typeof response.json==='function' ? JSON.stringify(await response.json()) : '';
    consume(body,true);
  }else{
    const reader=response.body.getReader(),decoder=new TextDecoder();
    const cancel=()=>{void reader.cancel?.()?.catch?.(()=>{});};
    signal?.addEventListener('abort',cancel,{once:true});
    try {
      while(true){
        signal?.throwIfAborted();
        const {value,done}=await reader.read();
        signal?.throwIfAborted();
        if(done){consume(decoder.decode(),true);break;}
        consume(typeof value==='string'?value:decoder.decode(value,{stream:true}));
      }
    }catch(error){cancel();throw error;}
    finally{signal?.removeEventListener('abort',cancel);reader.releaseLock?.();}
  }
  if(mode!=='events')return replyFromBody(format,raw,response);
  if(response.ok===false)throw new Error('副接口请求失败（HTTP '+response.status+'）');
  return stream.acc;
}
