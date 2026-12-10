import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSubApiProtocolRequest } from '../src/sub-api-protocol.js';
import { normalizeSubApiConfig } from '../src/sub-api-config.js';
import { resolveSubApiSlotConfig, sendSubApiRequest } from '../src/sub-api-client.js';
import { hostReasoningOverrides } from '../src/sub-api-host-profile.js';
import { sendIndependentCopilotRequest } from '../src/workbench-copilot.js';

const messages = [{role:'user',content:'报当前地点'}];
function direct(model, overrides={}) {
  return {mode:'custom_direct',url:'https://mock.invalid/v1',model,viaTavern:false,stream:false,reasoningEffort:'off',...overrides};
}
function send(config, args) {
  return sendSubApiRequest({config,messages,apiKey:'',requireEndMarker:false,...args});
}
const success = () => Response.json({choices:[{message:{content:'河畔'}}]});

test('新旧设置映射、任务强度覆盖和显式默认均独立于预设',()=>{
  for(const [old,expected] of [[undefined,'default'],['none','default'],['off','off'],['low','low'],['high','low'],['medium','low']]) {
    assert.equal(normalizeSubApiConfig({reasoningEffort:old}).reasoningEffort,expected);
  }
  const settings={subApi:direct('legacy',{reasoningEffort:'high'}),subApiTaskReasoning:{fuzzyTimePlace:'default',postReplyCast:'off'}};
  assert.equal(resolveSubApiSlotConfig(settings,'fuzzyTimePlace').config.reasoningEffort,'default');
  assert.equal(resolveSubApiSlotConfig(settings,'postReplyCast').config.reasoningEffort,'off');
  assert.equal(resolveSubApiSlotConfig(settings,'anchorPlanner').config.reasoningEffort,'low');
  assert.equal(settings.subApi.reasoningEffort,'high');
});

test('默认不发扩展思考参数；关使用厂商或型号支持的关闭/最低档',()=>{
  const body=(format,model,reasoningEffort,url='https://mock.invalid')=>buildSubApiProtocolRequest({format,model,reasoningEffort,url,messages}).body;
  const disabled=body('openai_chat','deepseek-chat','off','https://api.deepseek.com/v1');
  assert.deepEqual(disabled.thinking,{type:'disabled'});
  assert.equal(body('openai_chat','gpt-5.2','off').reasoning_effort,'none');
  assert.deepEqual(buildSubApiProtocolRequest({model:'gpt-5.2',url:'https://api.openai.com/v1',stream:true,messages}).body.stream_options,{include_usage:true});
  assert.equal(body('openai_responses','gpt-5-mini','off').reasoning.effort,'minimal');
  assert.deepEqual(body('claude_messages','claude-sonnet-4-6','off').thinking,{type:'disabled'});
  for(const [model,expected] of [['gemini-2.5-pro',{thinkingBudget:128}],['gemini-2.5-flash',{thinkingBudget:0}],['gemini-3-flash-preview',{thinkingLevel:'MINIMAL'}]]) {
    assert.deepEqual(body('gemini_interactions',model,'off').generationConfig.thinkingConfig,expected);
  }
  for(const format of ['openai_chat','openai_responses','claude_messages','gemini_interactions']) {
    const data=body(format,'generic',undefined);
    for(const key of ['reasoning_effort','reasoning','thinking','output_config']) assert.ok(!Object.hasOwn(data,key));
    assert.ok(!data.generationConfig?.thinkingConfig);
  }
});

test('400 参数拒绝后去掉思考字段并记住成功回退；模型或端点变更独立',async()=>{
  const bodies=[];
  const fetcher=async(url,init)=>{
    const body=JSON.parse(init.body);
    bodies.push([url,body]);
    if(body.reasoning_effort) return Response.json({error:{code:'unsupported_parameter',param:'reasoning_effort',message:'Unsupported parameter'}},{status:400});
    return success();
  };
  const cfg=direct('remember-one',{extraBody:'{"service_tier":"standard"}'});
  for(const variant of [cfg,cfg,{...cfg,model:'remember-two'},{...cfg,url:'https://second.invalid/v1'}]) {
    assert.equal((await send(variant,{fetcher})).text,'河畔');
  }
  assert.deepEqual(bodies.map(([,b])=>b.reasoning_effort),['none',undefined,undefined,'none',undefined,'none',undefined]);
  assert.ok(bodies.every(([,b])=>b.service_tier==='standard'));
});

test('无关 400、授权失败、通用错误和取消均不额外请求',async()=>{
  for(const [label,status,detail] of [['quota',400,'unsupported parameter temperature'],['auth',401,'reasoning_effort not supported'],
    ['generic',400,'Bad request'],['context',400,'maximum context length exceeded'],['wrong-field',400,'Invalid max_tokens for reasoning models']]) {
    let count=0;
    const fetcher=async()=>{count++;return Response.json({error:{message:detail}},{status});};
    await assert.rejects(send(direct(label),{fetcher}));
    assert.equal(count,1,label);
  }
  const ac=new AbortController();
  let count=0;
  await assert.rejects(send(direct('abort'),{signal:ac.signal,fetcher:async()=>{
    count++;ac.abort();return Response.json({error:{message:'unsupported reasoning_effort'}},{status:400});
  }}),{name:'AbortError'});
  assert.equal(count,1);
});

test('回退失败不记忆；流式不受支持与思考字段被拒各只重试一次',async()=>{
  const cfg=direct('separate-rejections',{stream:true});
  const sequence=[];
  const sendPart=async(_url,init)=>{
    const b=JSON.parse(init.body);
    sequence.push([b.stream,b.reasoning_effort]);
    if (b.stream) return new Response('stream not supported',{status:400});
    if (b.reasoning_effort) return Response.json({error:{message:'Unsupported parameter: reasoning_effort'}},{status:422});
    return sequence.length <= 3 ? new Response('temporary error',{status:503}) : success();
  };
  await assert.rejects(send(cfg,{fetcher:sendPart}));
  assert.equal((await send(cfg,{fetcher:sendPart})).text,'河畔');
  assert.deepEqual(sequence,[[true,'none'],[false,'none'],[false,undefined],[true,'none'],[false,'none'],[false,undefined]]);
});

test('宿主具名连接沿用相同预设和低档，嵌套原因触发一次降级，之后复用结果',async()=>{
  const profile={api:'custom',model:'vendor',id:'test-profile'};
  const received=[];
  const context={ConnectionManagerRequestService:{getSupportedProfiles:()=>[profile],sendRequest:async(id,_messages,_limit,_opts,override)=>{
    received.push([id,JSON.parse(override.custom_include_body || '{}')]);
    if(received.length===1) throw new Error('API request failed',{cause:new Error('Unsupported parameter: reasoning_effort')});
    return {choices:[{message:{content:'河畔'}}]};
  }}};
  const config={mode:'st_profile',profileId:profile.id,reasoningEffort:'low',stream:false};
  for(let i=0;i<2;i++) assert.equal((await send(config,{context})).text,'河畔');
  assert.deepEqual(received,[[profile.id,{reasoning_effort:'low'}],[profile.id,{}],[profile.id,{}]]);
  assert.deepEqual(hostReasoningOverrides({api:'deepseek'},{reasoningEffort:'off'}),{include_reasoning:false});
  assert.deepEqual(hostReasoningOverrides({api:'makersuite'},{reasoningEffort:'off'}),{reasoning_effort:'min'});
});

test('普通任务与工作台外部发送器共用可撤销的思考参数，支持延迟开始的流',async()=>{
  const senders=[
    async customSender=>(await send(direct('adapter'),{customSender})).text,
    async customSender=>(await sendIndependentCopilotRequest({messages,customSender,
      settings:{subApiTaskReasoning:{authorWorkbench:'off'}}})).content,
  ];
  for(const run of senders) {
    const calls=[];
    const adapter=async options=>{
      calls.push(Object.hasOwn(options,'reasoningEffort') ? options.reasoningEffort : 'omitted');
      return async function* () {
        if ('reasoningEffort' in options) throw Object.assign(new Error('Unsupported parameter'),{param:'reasoningEffort',status:400});
        yield {text:'河'};
        yield {text:'河畔'};
      };
    };
    assert.equal(await run(adapter),'河畔');
    assert.equal(await run(adapter),'河畔');
    assert.deepEqual(calls,['off','omitted','omitted']);
    let attempts=0;
    await assert.rejects(run(async()=>{attempts++;throw Object.assign(new Error('Unsupported parameter: temperature'),{status:400});}));
    assert.equal(attempts,1);
  }
});

test('没有可见思考时，JSON 和流末尾计数仍可归因，并保留服务商过滤与正常正文',async()=>{
  const usage={completion_tokens:100,completion_tokens_details:{reasoning_tokens:100}};
  const blank={choices:[{message:{content:''},finish_reason:'length'}],usage};
  const verify=error=>error.code==='reasoning_exhausted' && error.message.includes('调大输出上限');
  await assert.rejects(send(direct('json-usage'),{fetcher:async()=>Response.json(blank)}),verify);
  const data='data: '+JSON.stringify({choices:[{delta:{content:''},finish_reason:'length'}]})+'\n\ndata: '+JSON.stringify({choices:[],usage})+'\n\ndata: [DONE]\n\n';
  await assert.rejects(send(direct('sse-usage',{stream:true}),{fetcher:async()=>new Response(data,{headers:{'Content-Type':'text/event-stream'}})}),verify);
  await assert.rejects(send(direct('response-usage',{format:'openai_responses'}),{fetcher:async()=>Response.json({status:'incomplete',output:[],
    incomplete_details:{reason:'max_output_tokens'},usage:{output_tokens:100,output_tokens_details:{reasoning_tokens:100}}})}),verify);
  await assert.rejects(send(direct('google-usage',{format:'gemini_interactions'}),{fetcher:async()=>Response.json({candidates:[{finishReason:'MAX_TOKENS'}],
    usageMetadata:{thoughtsTokenCount:100}})}),verify);
  await assert.rejects(send(direct('filtered'),{fetcher:async()=>Response.json({choices:[{finish_reason:'content_filter'}],usage})}),{code:'content_filter'});
  await assert.rejects(send(direct('empty'),{fetcher:async()=>Response.json({choices:[{message:{content:''}}]})}),{code:'empty'});
  assert.equal((await send(direct('visible'),{fetcher:async()=>success()})).text,'河畔');
});
