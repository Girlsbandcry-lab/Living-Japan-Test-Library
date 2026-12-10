import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SUB_API_PROTOCOL_FORMATS,buildSubApiProtocolRequest,buildSubApiModelsRequest,
  resolveSubApiProtocolUrl,parseSubApiProtocolReply,readSubApiProtocolResponse,parseSubApiModelIds,
} from '../src/sub-api-protocol.js';

const fixture={url:'https://gateway.invalid/tenant/v2?sig=x%2Fy%2Bz',model:'sample',apiKey:'fixture-key',maxTokens:64000,sendTemperature:true,temperature:.75,
  stream:true,reasoningEffort:'low',messages:[{role:'system',content:'场景'},{role:'user',content:'写一行'},{role:'assistant',content:'好的。'}]};
const formats=SUB_API_PROTOCOL_FORMATS;
const generate=(format,more={})=>buildSubApiProtocolRequest({...fixture,format,...more});

test('四种协议按原路径、鉴权和角色组包，保留64000/131072额度及显式低思考，温度可停发',()=>{
  const cloned=structuredClone(fixture);
  const [chat,responses,claude,gemini]=formats.map(key=>generate(key));
  assert.equal(chat.url,'https://gateway.invalid/tenant/v2/chat/completions?sig=x%2Fy%2Bz');
  assert.equal(chat.headers.Authorization,'Bearer fixture-key');
  assert.equal(chat.body.max_tokens,64000);assert.equal(chat.body.temperature,.75);
  assert.deepEqual(chat.body.messages,fixture.messages);assert.equal(chat.body.reasoning_effort,'low');
  assert.equal(generate('openai_chat',{model:'gpt-5.2',maxTokens:131072}).body.max_completion_tokens,131072);
  assert.equal(responses.url,'https://gateway.invalid/tenant/v2/responses?sig=x%2Fy%2Bz');
  assert.equal(responses.headers.Authorization,'Bearer fixture-key');
  assert.deepEqual(responses.body.input,fixture.messages.slice(1));assert.equal(responses.body.instructions,'场景');
  assert.deepEqual(responses.body.reasoning,{effort:'low'});
  assert.equal(responses.body.max_output_tokens,64000);
  assert.equal(claude.headers['x-api-key'],'fixture-key');assert.ok(claude.headers['anthropic-version']);
  assert.equal(claude.url,'https://gateway.invalid/tenant/v2/messages?sig=x%2Fy%2Bz');
  assert.equal(claude.body.max_tokens,64000);assert.deepEqual(claude.body.system,[{type:'text',text:'场景'}]);
  assert.deepEqual(claude.body.messages,fixture.messages.slice(1));assert.equal(claude.body.thinking.budget_tokens,1024);
  assert.equal(generate('claude_messages',{model:'claude-sonnet-4-6'}).body.output_config.effort,'low');
  assert.equal(gemini.url,'https://gateway.invalid/tenant/v2/models/sample:streamGenerateContent?sig=x%2Fy%2Bz&alt=sse');
  assert.equal(gemini.headers['x-goog-api-key'],'fixture-key');
  assert.deepEqual(gemini.body.systemInstruction,{parts:[{text:'场景'}]});
  assert.deepEqual(gemini.body.contents.map(r=>r.role),['user','model']);
  assert.equal(gemini.body.generationConfig.maxOutputTokens,64000);assert.equal(gemini.body.generationConfig.temperature,.75);
  assert.equal(gemini.body.generationConfig.thinkingConfig.thinkingBudget,1024);
  for(const f of formats) {
    const b=generate(f,{sendTemperature:false,reasoningEffort:'high'}).body;
    assert.equal(Object.hasOwn(b.generationConfig || b,'temperature'),false);
  }
  for(const f of formats){
    const absent=generate(f,{reasoningEffort:'none'}).body;
    assert.ok(!Object.hasOwn(absent,'reasoning_effort') && !Object.hasOwn(absent,'reasoning') && !Object.hasOwn(absent,'thinking')
      && !Object.hasOwn(absent,'output_config') && !Object.hasOwn(absent.generationConfig || {},'thinkingConfig'));
  }
  assert.equal(generate('gemini_interactions',{model:'gemini-3-flash-preview',reasoningEffort:'medium'}).body.generationConfig.thinkingConfig.thinkingLevel,'LOW');
  assert.deepEqual(fixture,cloned);
});

test('Responses 提取连续起始指令并保留晚到指令的位置，Claude 保留内容并按原生要求由用户开场、交替',()=>{
  const messages=['system:A','developer:B','assistant:C','user:D','user:E','system:F','assistant:G'].map(s=>{
    const [role,content]=s.split(':');return {role,content};
  });
  const responses=generate('openai_responses',{messages}).body;
  assert.equal(responses.instructions,'A\n\nB');assert.deepEqual(responses.input,messages.slice(2));
  const claude=generate('claude_messages',{messages}).body;
  assert.deepEqual(claude.system,[{type:'text',text:'A'},{type:'text',text:'B'}]);
  assert.deepEqual(claude.messages,[{role:'user',content:'…'},{role:'assistant',content:'C'},
    {role:'user',content:'D\n\nE\n\nF'},{role:'assistant',content:'G'}]);
});

test('四种最终发送格式都将晚到的系统尾保留在命令后，Gemini 只提取开头连续指令',()=>{
  const messages = [{role:'system',content:'外框头'},{role:'system',content:'身份和任务规则'},
    {role:'user',content:'任务资料'},{role:'assistant',content:'参谋称述'},{role:'user',content:'最新命令'},
    {role:'system',content:'明确尾句'}];
  const chat=generate('openai_chat',{messages}).body;
  assert.deepEqual(chat.messages,messages);
  const responses=generate('openai_responses',{messages}).body;
  assert.equal(responses.instructions,'外框头\n\n身份和任务规则');
  assert.deepEqual(responses.input,messages.slice(2));
  const claude=generate('claude_messages',{messages}).body;
  assert.deepEqual(claude.system.map(x=>x.text),['外框头','身份和任务规则']);
  assert.deepEqual(claude.messages,[...messages.slice(2,4),{role:'user',content:'最新命令\n\n明确尾句'}]);
  const gemini=generate('gemini_interactions',{messages}).body;
  assert.deepEqual(gemini.systemInstruction.parts.map(x=>x.text),['外框头','身份和任务规则']);
  assert.deepEqual(gemini.contents.map(x=>[x.role,x.parts[0].text]),[
    ['user','任务资料'],['model','参谋称述'],['user','最新命令'],['user','明确尾句']]);
});

test('地址精确标记、基础地址查询串、百度 Token Plan、Gemini 方法/模型列表独立，保留旧兼容路径',()=>{
  const exact='https://gateway.invalid/signed/%2f?sig=AA%2b%2F&fmt=a%20b';
  for(const format of formats) {
    assert.equal(generate(format,{url:exact+'#'}).url,exact);
    const models=buildSubApiModelsRequest({...fixture,format});assert.equal(models.url,'https://gateway.invalid/tenant/v2/models?sig=x%2Fy%2Bz');
    assert.equal(models.method,'GET');assert.equal(models.body,undefined);
    assert.equal(buildSubApiModelsRequest({url:exact+'#',format}).url,exact);
    assert.equal(resolveSubApiProtocolUrl({format,url:'https://gateway.invalid',model:'test',operation:'models'}),
      'https://gateway.invalid/'+(format==='gemini_interactions'?'v1beta':'v1')+'/models');
  }
  assert.equal(generate('openai_chat',{url:'https://qianfan.baidubce.com/v2/tokenplan/personal'}).url,
    'https://qianfan.baidubce.com/v2/tokenplan/personal/chat/completions');
  assert.equal(generate('openai_chat',{url:'https://generativelanguage.googleapis.com/v1beta/openai/'}).url,
    'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
  const url='https://gateway.invalid/v1beta/models/linked:streamGenerateContent?x=1&alt=sse';
  assert.equal(generate('gemini_interactions',{url}).url,url);
  assert.equal(generate('gemini_interactions',{url,stream:false}).url,url.replace('streamGenerateContent','generateContent'));
  assert.equal(buildSubApiModelsRequest({url,format:'gemini_interactions'}).url,'https://gateway.invalid/v1beta/models?x=1&alt=sse');
  assert.deepEqual(parseSubApiModelIds('gemini_interactions',{models:[{name:'models/文本',supportedGenerationMethods:['generateContent']},
    {name:'models/嵌入',supportedGenerationMethods:['embedContent']},{name:'models/文本'}]}),['文本']);
  for(const f of formats.slice(0,3))assert.deepEqual(parseSubApiModelIds(f,{data:[{id:'b'},{id:'a'},{id:'a'}]}),['a','b']);
});

const summary='公开摘要', bodyText='雨停了。';
const replies={
  openai_chat:{choices:[{message:{role:'assistant',content:bodyText,reasoning_content:summary},finish_reason:'stop'}]},
  openai_responses:{status:'completed',output:[{type:'reasoning',encrypted_content:'opaque',summary:[{type:'summary_text',text:summary}]},
    {type:'message',role:'assistant',content:[{type:'output_text',text:bodyText}]}]},
  claude_messages:{content:[{type:'thinking',thinking:summary,signature:'opaque'},{type:'redacted_thinking',data:'opaque'},{type:'text',text:bodyText}],stop_reason:'end_turn'},
  gemini_interactions:{candidates:[{content:{parts:[{text:summary,thought:true},{text:bodyText},{thoughtSignature:'opaque'}]},finishReason:'STOP'}]},
};
const event=(data,name)=> (name?'event: '+name+'\r\n':'')+'data: '+JSON.stringify(data)+'\r\n\r\n';
const eventTexts={
  openai_chat:event({choices:[{delta:{reasoning_content:summary}}]})+event({choices:[{delta:{content:bodyText},finish_reason:'stop'}]})+'data: [DONE]\r\n\r\n',
  openai_responses:event({type:'response.reasoning_summary_text.delta',delta:summary})+
    event({type:'response.output_text.delta',delta:bodyText})+event({type:'response.output_text.done',text:bodyText})+
    event({type:'response.completed',response:replies.openai_responses}),
  claude_messages:event({type:'content_block_delta',delta:{type:'thinking_delta',thinking:summary}},'content_block_delta')+
    event({type:'content_block_delta',delta:{type:'signature_delta',signature:'opaque'}})+
    event({type:'content_block_delta',delta:{type:'text_delta',text:bodyText}})+event({type:'message_delta',delta:{stop_reason:'end_turn'}}),
  gemini_interactions:event({candidates:[{content:{parts:[{thought:true,text:summary}]}}]})+
    event({candidates:[{content:{parts:[{text:bodyText,thoughtSignature:'opaque'}]},finishReason:'STOP'}]}),
};
function responseBytes(source,mime='') {
  const bytes=new TextEncoder().encode(source);
  return new Response(new ReadableStream({start(controller){
    for(let i=0;i<bytes.length;i+=7)controller.enqueue(bytes.slice(i,i+7));
    controller.close();
  }}),{headers:mime?{'content-type':mime}:{}});
}

test('四家非流式响应和逐7字节的真实UTF8事件流得到同一正文/摘要；无Content-Type亦只读一遍',async()=>{
  for(const f of formats) {
    const expected=parseSubApiProtocolReply(f,replies[f]);
    assert.equal(expected.content,bodyText);assert.equal(expected.reasoning,summary);
    assert.ok(expected.finishReason);
    assert.deepEqual(await readSubApiProtocolResponse(f,responseBytes(JSON.stringify(replies[f]))),expected);
    for(const mime of ['text/event-stream','']) {
      const progress=[];
      const got=await readSubApiProtocolResponse(f,responseBytes(': ping\r\n\r\n'+eventTexts[f],mime),{onUpdate:(...v)=>progress.push(v)});
      assert.deepEqual(got,expected);
      assert.deepEqual(progress.at(-1),[bodyText,summary]);
      assert.ok(!JSON.stringify(progress).includes('opaque'));
    }
  }
});

test('识别event名称、分行JSON、纯文本及HTTP200/error，没有错误当作正文或无止境等待',async()=>{
  const folded='event: response.output_text.delta\ndata: {\ndata: "delta":"可见文本"}\n\n';
  assert.equal((await readSubApiProtocolResponse('openai_responses',responseBytes(folded))).content,'可见文本');
  assert.equal((await readSubApiProtocolResponse('openai_chat',responseBytes('纯文字'))).content,'纯文字');
  assert.equal((await readSubApiProtocolResponse('openai_chat',{text:async()=>'兼容旧文本宿主'})).content,'兼容旧文本宿主');
  assert.equal((await readSubApiProtocolResponse('openai_chat',{json:async()=>replies.openai_chat})).content,bodyText);
  assert.equal((await readSubApiProtocolResponse('openai_chat',{ok:true})).content,'');
  await assert.rejects(readSubApiProtocolResponse('claude_messages',responseBytes(event({type:'error',error:{message:'upstream closed'}}))),/upstream closed/);
  await assert.rejects(readSubApiProtocolResponse('openai_chat',responseBytes('{"error":{"message":"quota exceeded"}}')),/quota exceeded/);
  await assert.rejects(readSubApiProtocolResponse('openai_responses',responseBytes(event({type:'response.failed',response:{error:{message:'bad argument'}}}))),/bad argument/);
  const cancel=new AbortController();const stream=new ReadableStream({start(){}});const req=readSubApiProtocolResponse('openai_chat',new Response(stream),{signal:cancel.signal});
  cancel.abort();await assert.rejects(req,{name:'AbortError'});
});
