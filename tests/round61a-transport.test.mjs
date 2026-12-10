import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { sendSubApiHttpRequest, withSubApiDeadline } from '../src/sub-api-transport.js';
import { sendSubApiRequest } from '../src/sub-api-client.js';
import { namedProfileOverrides } from '../src/sub-api-host-profile.js';

const context = {getRequestHeaders:()=>({'Content-Type':'application/json','X-CSRF-Token':'test-csrf',Cookie:'do-not-forward'})};
const payload = {model:'round61-test',messages:[{role:'user',content:'仅本地测试'}],stream:false,nested:{array:[false,2]}};
function provider(format='openai_chat', endpoint='/v1/chat/completions') {
  return {format,url:'https://model.invalid'+endpoint,method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer test-provider','X-LJ-Extra':'safe'},body:structuredClone(payload)};
}

test('OpenAI 酒馆原生生成/模型列表按真实宿主 envelope 发一笔，来源密钥和酒馆 CSRF 分离', async()=>{
  const calls=[], routes=[];
  const send=async(request,operation)=>sendSubApiHttpRequest({
    context,request,operation,transport:'tavern',onRoute:r=>routes.push(r),
    fetcher:async(url,init)=>{calls.push([url,init]);return Response.json({data:[]});},
  });
  await send(provider(),'generate');
  await send({...provider('openai_chat','/v1/models'),method:'GET',headers:{'x-lj-extra':'models'},body:undefined},'models');
  assert.deepEqual(routes,['tavern-generate','tavern-models']);
  assert.deepEqual(calls.map(([url])=>url),['/api/backends/chat-completions/generate','/api/backends/chat-completions/status']);
  for(const [,init] of calls) {
    assert.equal(init.method,'POST');
    const host=new Headers(init.headers);assert.equal(host.get('x-csrf-token'),'test-csrf');assert.ok(!host.has('authorization')&&!host.has('cookie'));
    const env=JSON.parse(init.body),upstream=new Headers(JSON.parse(env.custom_include_headers));
    assert.equal(env.custom_url,'https://model.invalid/v1');assert.equal(env.chat_completion_source,'custom');
    assert.ok(!upstream.has('cookie')&&!upstream.has('x-csrf-token'));
  }
  const first=JSON.parse(calls[0][1].body), second=JSON.parse(calls[1][1].body);
  assert.deepEqual(JSON.parse(first.custom_include_body),payload);
  assert.equal(JSON.parse(first.custom_include_headers).Authorization,'Bearer test-provider');
  assert.equal(JSON.parse(second.custom_include_headers).Authorization,'');
});

test('四种协议的模型列表均可用宿主固定 /models 路径，认证头仍属于所选协议', async()=>{
  for (const format of ['openai_chat','openai_responses','claude_messages','gemini_interactions']) {
    const keyName=format==='claude_messages'?'x-api-key':format==='gemini_interactions'?'x-goog-api-key':'Authorization';
    const request={format,url:'https://model.invalid/provider/v1beta/models',method:'GET',headers:{[keyName]:'synthetic'}};
    const reached=await sendSubApiHttpRequest({request,context,operation:'models',fetcher:async(path,init)=>{
      assert.equal(path,'/api/backends/chat-completions/status');
      const env=JSON.parse(init.body);
      assert.equal(env.custom_url,'https://model.invalid/provider/v1beta');
      assert.equal(new Headers(JSON.parse(env.custom_include_headers)).get(keyName),'synthetic');
      return Response.json({models:[{name:'models/demo'}]});
    }});
    assert.equal((await reached.json()).models[0].name,'models/demo');
  }
});

test('三种非 Chat 协议与精确自定义路径保留 URL、正文和认证；关闭通用转发后拒绝且没有第二次发网',async()=>{
  for(const [format,path] of [['openai_responses','/v1/responses'],['claude_messages','/v1/messages'],['gemini_interactions','/v1beta/models/demo:streamGenerateContent?alt=sse'],['openai_chat','/custom/signed?path=%2F']]) {
    const req=provider(format,path);
    delete req.headers.Authorization;
    req.headers[format==='gemini_interactions'?'x-goog-api-key':'x-api-key']='fake-test';
    for(const enabled of [false,true]){
      const calls=[];
      const result=sendSubApiHttpRequest({request:req,transport:'tavern',context,fetcher:async(url,init)=>{
        calls.push([url,init]);return enabled?Response.json({received:true}):new Response('CORS proxy is disabled. Enable it in config.yaml or use the --corsProxy flag.',{status:404});
      }});
      if(enabled) assert.ok((await (await result).json()).received);
      else await assert.rejects(result,/未启用通用转发/u);
      assert.equal(calls.length,1);
      const [url,init]=calls[0], headers=new Headers(init.headers);
      assert.equal(decodeURIComponent(url.slice('/proxy/'.length)),req.url);
      assert.deepEqual(JSON.parse(init.body),req.body);
      assert.equal(headers.get('authorization'),'');assert.equal(headers.get('x-csrf-token'),'test-csrf');
      assert.equal(headers.get(format==='gemini_interactions'?'x-goog-api-key':'x-api-key'),'fake-test');
    }
  }
});

test('浏览器直连使用调用方原路径及头，零宿主凭据；预设不能注入 Cookie、CSRF 或代理路由头',async()=>{
  const request=provider('openai_responses','/path//exact?sig=%2F');
  const calls=[];
  await sendSubApiHttpRequest({request,transport:'browser',context,fetcher:async(url,init)=>{calls.push([url,init]);return Response.json({});}});
  const [url,init]=calls[0];
  assert.equal(url,request.url);assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');
  assert.deepEqual(init.headers,request.headers);assert.equal(init.headers.Authorization,'Bearer test-provider');
  for(const name of ['Cookie','X-CSRF-Token','X-Forwarded-For','Proxy-Authorization']){
    const bad={...request,headers:{[name]:'blocked'}};
    for(const transport of ['browser','tavern']) await assert.rejects(sendSubApiHttpRequest({
      request:bad,context,transport,fetcher:()=>{calls.push('unexpected');},
    }),/请求头/u);
  }
  await assert.rejects(sendSubApiHttpRequest({request,transport:'tavern',context:{},fetcher:()=>{calls.push('unexpected');}}),/未连接到酒馆后端/u);
  assert.equal(calls.length,1);
});

test('deadline 覆盖读流/忽略 signal 的宿主，手动停止和预先取消均不补发',async()=>{
  const server=createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/event-stream'});res.write('data: {}\n\n');});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    let started=0;
    await assert.rejects(withSubApiDeadline({timeoutMs:80},async signal=>{
      started++;
      const res=await fetch('http://127.0.0.1:'+server.address().port,{signal});return res.text();
    }),{name:'TimeoutError'});
    assert.equal(started,1);
    const ac=new AbortController();
    const pending=withSubApiDeadline({signal:ac.signal},()=>new Promise(()=>{}));
    ac.abort();
    await assert.rejects(pending,{name:'AbortError'});
    await assert.rejects(withSubApiDeadline({signal:ac.signal},()=>{started++;}),{name:'AbortError'});
    assert.equal(started,1);
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

test('显式酒馆主 API 缺服务时零次改借当前具名方案；官方与 custom 具名连接隔离高级字段',async()=>{
  let named=0, chatCalls=0;
  const rows=[{id:'clone',api:'custom'}, {id:'vendor',api:'claude'}];
  const ctx={mainApi:'textgenerationwebui',chatCompletionSettings:{chat_completion_source:'claude',openai_model:'错误',claude_model:'正确'},
    extensionSettings:{connectionManager:{selectedProfile:'clone',profiles:rows}},
    ConnectionManagerRequestService:{getSupportedProfiles:()=>rows,sendRequest:async()=>{named++;return {content:'named'};}},
    ChatCompletionService:{processRequest:async p=>{chatCalls++;assert.equal(p.model,'正确');return {content:'main'};}}};
  const sendMain=()=>sendSubApiRequest({context:ctx,config:{mode:'st_main',profileId:'__active__'},messages:payload.messages,requireEndMarker:false});
  await assert.rejects(sendMain(),/文本补全|不可用/u);
  assert.deepEqual([named,chatCalls],[0,0]);ctx.mainApi='openai';await sendMain();assert.deepEqual([named,chatCalls],[0,1]);
  delete ctx.ChatCompletionService;await assert.rejects(sendMain());assert.equal(named,0);
  const config={sendTemperature:false,reasoningEffort:'high',extraBody:'{"nested":{"yes":true,"no":false},"temperature":1}',excludeBody:'["nested.no"]',extraHeaders:'{"X-Local-Test":"value"}'};
  assert.deepEqual(namedProfileOverrides(ctx,'vendor',config),{reasoning_effort:'low'});
  const opts=namedProfileOverrides(ctx,'clone',config);
  assert.deepEqual(JSON.parse(opts.custom_include_body),{reasoning_effort:'low',nested:{yes:true}});
  assert.deepEqual(JSON.parse(opts.custom_exclude_body),['temperature']);
  assert.deepEqual(JSON.parse(opts.custom_include_headers),{'X-Local-Test':'value'});
  assert.deepEqual(namedProfileOverrides(ctx,'clone',{reasoningEffort:'none'}),{});
  assert.throws(()=>namedProfileOverrides(ctx,'clone',{excludeBody:'["unknown.child"]'}),/嵌套参数/u);
});

test('酒馆主 API 的聊天和文本预设保留其余设置，最终空温度覆盖；具名固定方案发送前检查回填',async()=>{
  const hits=[];
  const presets={chosen:{temperature:0.9,top_p:0.42}, silent:{modelOmitsTemperature:true,top_p:0.7}};
  const manager={getSelectedPresetName:()=>'chosen',getCompletionPresetByName:name=>presets[name]};
  const service={
    createRequestData(data){return Object.fromEntries(Object.entries(data).filter(([,value])=>value!==undefined));},
    presetToGeneratePayload(preset,unused,overrides){
      const data=preset.modelOmitsTemperature ? {top_p:preset.top_p} : {temperature:preset.temperature,top_p:preset.top_p};
      return this.createRequestData({...data,...overrides});
    },
    async processRequest(data,options){
      let result=this.createRequestData(data);
      if(options.presetName&&presets[options.presetName]) result=this.presetToGeneratePayload(presets[options.presetName],{},result);
      hits.push({result,options});return {content:'ok'};
    },
  };
  const ctx={mainApi:'openai',getPresetManager:()=>manager,ChatCompletionService:service,TextCompletionService:service,
    chatCompletionSettings:{chat_completion_source:'openai',openai_model:'test'},textCompletionSettings:{type:'test',model:'text-model'},
    powerUserSettings:{instruct:{enabled:true,preset:'my-instruct'}},
    CONNECT_API_MAP:{openai:{selected:'openai'},text:{selected:'textgenerationwebui'}},
  };
  const send=(config)=>sendSubApiRequest({context:ctx,config:{includePreset:true,sendTemperature:false,stream:false,...config},messages:payload.messages,requireEndMarker:false});
  for (const api of ['openai','textgenerationwebui']){
    ctx.mainApi=api;await send({mode:'st_main'});
    assert.equal(hits.at(-1).result.top_p,0.42);
    assert.ok(!Object.hasOwn(hits.at(-1).result,'temperature'));
    assert.equal(hits.at(-1).options.presetName,undefined);
    if(api==='textgenerationwebui') assert.equal(hits.at(-1).options.instructName,'my-instruct');
  }
  ctx.mainApi='openai';
  const row={id:'fixed',api:'openai',model:'official',preset:'chosen'};
  ctx.ConnectionManagerRequestService={getSupportedProfiles:()=>[row],async sendRequest(id,messages,max,options,overrides){
    assert.equal(id,row.id);return service.processRequest({...overrides,messages},{presetName:options.includePreset?row.preset:undefined});
  }};
  const fixed={mode:'st_profile',profileId:row.id};
  await assert.rejects(send(fixed),/附带当前通道采样预设参数/u);assert.equal(hits.length,2);
  row.api='text';await assert.rejects(send(fixed),/附带当前通道采样预设参数/u);assert.equal(hits.length,2);
  row.api='openai';row.preset='silent';await send(fixed);assert.equal(hits.at(-1).result.top_p,0.7);
  row.preset='missing';await send(fixed);assert.equal(hits.at(-1).options.presetName,undefined);
  row.preset='chosen';await send({...fixed,includePreset:false});assert.ok(!Object.hasOwn(hits.at(-1).result,'temperature'));
  await send({...fixed,sendTemperature:true,temperature:0.15});assert.equal(hits.at(-1).result.temperature,0.15);
});

test('主聊天 custom 从酒馆附带的参数里补写温度时，保留已有排除字段并在终点再次排除温度',async()=>{
  const seen=[];
  const service={
    createRequestData:data=>({...data}),
    presetToGeneratePayload:(_preset,_override,data)=>({...data,temperature:0.8,custom_include_body:'{"temperature":0.2,"nested":true}',custom_exclude_body:'["user"]'}),
    processRequest:async(payload,options)=>{seen.push({payload,options});return {content:'ok'};},
  };
  const context={mainApi:'openai',ChatCompletionService:service,chatCompletionSettings:{chat_completion_source:'custom',custom_model:'fixture'},
    getPresetManager:()=>({getSelectedPresetName:()=>'chosen',getCompletionPresetByName:()=>({})})};
  await sendSubApiRequest({context,config:{mode:'st_main',includePreset:true,sendTemperature:false,stream:false},messages:payload.messages,requireEndMarker:false});
  assert.equal(seen.length,1);
  assert.equal(seen[0].options.presetName,undefined);
  assert.ok(!Object.hasOwn(seen[0].payload,'temperature'));
  assert.deepEqual(JSON.parse(seen[0].payload.custom_exclude_body),['user','temperature']);
});
