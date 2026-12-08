// LJ-R61A-SUB-API-PROTOCOL: resolve and serialize once for both HTTP transports.
import { SUB_API_FORMATS } from './sub-api-config.js';
import { postProcessSubApiMessages } from './sub-api-options.js';
export { parseSubApiProtocolReply, applySubApiProtocolEvent, readSubApiProtocolResponse } from './sub-api-protocol-response.js';

export const SUB_API_PROTOCOL_FORMATS = Object.freeze(Object.keys(SUB_API_FORMATS));
const endpoints={openai_chat:'chat/completions',openai_responses:'responses',claude_messages:'messages'};
const providerTail=/\/(?:chat\/completions|completions|responses|messages|models\/[^/]+:(?:streamGenerateContent|generateContent)|models)$/iu;
const isGemini=format=>format==='gemini_interactions';
const budgets={low:1024,medium:4096,high:8192};

function protocol(format) {
  if(!format)return 'openai_chat';
  if(!SUB_API_PROTOCOL_FORMATS.includes(format))throw new Error('未识别的副接口协议。');
  return format;
}
function geminiModelPath(model) {
  const value=String(model || '').trim().replace(/^models\//u,'');
  if(!value)throw new Error('请先填写 Gemini 模型名称。');
  return 'models/'+encodeURIComponent(value);
}

export function resolveSubApiProtocolUrl({format='openai_chat',url='',model,stream=false,operation='generate'}={}) {
  format=protocol(format);
  const raw=String(url || '').trim();
  if(!raw)return '';
  const exact=raw.endsWith('#');
  const address=exact ? raw.slice(0,-1) : raw;
  let valid;
  try { valid=new URL(address); } catch { throw new Error('请填写完整的 HTTP 或 HTTPS 接口地址。'); }
  if(!['http:','https:'].includes(valid.protocol))throw new Error('副接口地址须使用 HTTP 或 HTTPS。');
  if(exact)return address;
  // Do not re-encode the user's query, including signed credentials and escaped separators.
  const split=address.indexOf('?');
  let base=(split<0 ? address : address.slice(0,split)).replace(/\/+$/u,'');
  let query=split<0 ? '' : address.slice(split);
  const pathname=valid.pathname.replace(/\/+$/u,'');
  const matched=providerTail.exec(pathname)?.[0];
  const isList=operation==='models';
  const oldChat=matched && /\/(?:chat\/)?completions$/iu.test(matched);
  if(!isList && format==='openai_chat' && oldChat)return base+query;
  const existingGemini=matched?.match(/^\/models\/([^/]+):(?:streamGenerateContent|generateContent)$/iu);
  if(matched)base=base.slice(0,-matched.length);
  if(!matched && (!pathname || /^\/(?:api|openai)$/iu.test(pathname)))base+=isGemini(format)?'/v1beta':'/v1';
  let suffix=isList ? 'models' : endpoints[format];
  if(isGemini(format) && !isList) {
    const modelPath=existingGemini ? 'models/'+existingGemini[1] : geminiModelPath(model);
    suffix=modelPath+ (stream?':streamGenerateContent':':generateContent');
    if(stream && !valid.searchParams.has('alt'))query+=(query && query!=='?' ? '&' : query ? '' : '?')+'alt=sse';
  }
  return base+'/'+suffix+query;
}

function requestHeaders(format,apiKey,stream) {
  const headers={Accept:stream?'text/event-stream, application/json':'application/json'};
  const key=String(apiKey || '').trim();
  if(format==='claude_messages'){
    headers['anthropic-version']='2023-06-01';
    headers['anthropic-dangerous-direct-browser-access']='true';
    if(key)headers['x-api-key']=key;
  }else if(isGemini(format)){
    if(key)headers['x-goog-api-key']=key;
  }else if(key)headers.Authorization=/^Bearer\s/iu.test(key)?key:'Bearer '+key;
  return headers;
}

function textOf(message) {
  if(typeof message?.content==='string')return message.content;
  return (Array.isArray(message?.content) ? message.content : []).map(part=>typeof part==='string' ? part : part?.text || '').join('');
}
function separateSystem(messages) {
  const system=[],turns=[];
  for(const message of messages) {
    if(message.role==='system' || message.role==='developer')system.push(textOf(message));
    else turns.push(message);
  }
  return {system,turns};
}
function leadingInstructions(messages) {
  let firstTurn=0;
  while(firstTurn<messages.length && ['system','developer'].includes(messages[firstTurn].role))firstTurn++;
  return {system:messages.slice(0,firstTurn).map(textOf),turns:messages.slice(firstTurn)};
}
function effortFor(value) {
  if(value==null || value==='')return 'low';
  if(value==='none' || Object.hasOwn(budgets,value))return value;
  throw new Error('未识别的副接口思考强度。');
}

export function buildSubApiProtocolRequest({
  format='openai_chat',url,model,apiKey,messages=[],stream=false,maxTokens=8192,
  sendTemperature=true,temperature=0.35,reasoningEffort='low',
}={}) {
  format=protocol(format);
  model=String(model || '').trim();
  if(!model)throw new Error('请先填写副接口模型名称。');
  if(!url)throw new Error('请先填写副接口地址。');
  const headers={...requestHeaders(format,apiKey,stream),'Content-Type':'application/json'};
  const effort=effortFor(reasoningEffort);
  const temp=sendTemperature && Number.isFinite(temperature) ? {temperature} : {};
  let body;
  if(format==='openai_chat'){
    const outputKey=/^(?:o[1-9](?:-|$)|gpt-5(?:[.-]|$))/iu.test(model)?'max_completion_tokens':'max_tokens';
    body={model,messages,[outputKey]:maxTokens,stream,...temp,...(effort==='none'?{}:{reasoning_effort:effort})};
  }else if(format==='openai_responses'){
    const {system,turns}=leadingInstructions(messages);
    body={model,input:turns.map(message=>({role:message.role,content:textOf(message)})),max_output_tokens:maxTokens,stream,...temp};
    if(system.length)body.instructions=system.join('\n\n');
    if(effort!=='none')body.reasoning={effort,summary:'auto'};
  }else{
    if(format==='claude_messages'){
      const {system,turns}=leadingInstructions(messages);
      const alternating=postProcessSubApiMessages(turns,'strict');
      body={model,messages:alternating.map(message=>({role:message.role,content:textOf(message)})),max_tokens:maxTokens,stream,...temp};
      if(system.length)body.system=system.map(text=>({type:'text',text}));
      if(effort!=='none') {
        if(/(?:opus|sonnet)-4[-.](?:[6-9]|\d{2})/iu.test(model)) {
          body.thinking={type:'adaptive'};body.output_config={effort};
        }else if(maxTokens>1024){
          body.thinking={type:'enabled',budget_tokens:Math.min(budgets[effort],maxTokens-1)};
        }
      }
    }else{
      const {system,turns}=separateSystem(messages);
      const modern=/(?:^|\/)gemini-[3-9](?:[.-]|$)/iu.test(model);
      body={contents:turns.map(message=>({role:message.role==='assistant'?'model':'user',parts:[{text:textOf(message)}]})),
        generationConfig:{maxOutputTokens:maxTokens,...temp}};
      if(effort!=='none')body.generationConfig.thinkingConfig={
        ...(modern ? {thinkingLevel:effort.toUpperCase()} : {thinkingBudget:budgets[effort]}),includeThoughts:true};
      if(system.length)body.systemInstruction={parts:system.map(text=>({text}))};
    }
  }
  return {format,method:'POST',url:resolveSubApiProtocolUrl({format,url,model,stream}),headers,body};
}

export function buildSubApiModelsRequest({format='openai_chat',url,apiKey}={}) {
  format=protocol(format);
  if(!url)throw new Error('请先填写副接口地址，再拉取模型。');
  return {format,method:'GET',url:resolveSubApiProtocolUrl({format,url,operation:'models'}),headers:requestHeaders(format,apiKey,false)};
}

export function parseSubApiModelIds(format,payload) {
  format=protocol(format);
  const rows=Array.isArray(payload)?payload:payload?.data || payload?.models;
  if(payload?.error || !Array.isArray(rows))throw new Error('接口没有返回可读取的模型列表。');
  const result=new Set();
  for(const row of rows) {
    if(isGemini(format) && Array.isArray(row?.supportedGenerationMethods) && !row.supportedGenerationMethods.includes('generateContent'))continue;
    const id=String(typeof row==='string'?row:(row?.id || row?.name || '')).trim().replace(/^models\//u,'');
    if(id)result.add(id);
  }
  return [...result].sort((a,b)=>a.localeCompare(b));
}
