import test from 'node:test';
import assert from 'node:assert/strict';
import {applyAdvancedBody, applyAdvancedHeaders, normalizeAdvancedOptions, parseAdvancedFields, postProcessSubApiMessages} from '../src/sub-api-options.js';
import {createUserStore} from '../src/storage.js';
import {normalizeSubApiPreset} from '../src/sub-api-config.js';
import {sendSubApiRequest} from '../src/sub-api-client.js';
import {restoreSubApiLocalFields,saveSubApiLocalFields,splitSubApiLocalFields} from '../src/sub-api-options-local.js';
import {readSubApiPresetKey, readSubApiPresetHeaders, writeSubApiPresetKey, writeSubApiPresetHeaders, SUB_API_PRESET_KEYS_STORAGE_ID} from '../src/sub-api-credentials.js';

test('新建、副本与旧内置种子的四项参数各自保留正确的选择',()=>{
  const read = preset => [preset.maxTokens, preset.sendTemperature, preset.temperature, preset.promptPostprocess];
  const now = [60000,false,1,'strict'], old = [8192,true,0.35,'default'];
  const seed = {id:'custom_default',name:'默认独立副接口预设',maxTokens:8192,sendTemperature:true,temperature:0.35,promptPostprocess:'default'};
  assert.deepEqual(read(normalizeSubApiPreset({})),now);
  const updated = normalizeSubApiPreset(seed);
  assert.deepEqual(read(updated),now);
  assert.deepEqual(read(normalizeSubApiPreset({...updated,...seed})),old);
  assert.deepEqual(read(normalizeSubApiPreset({...seed,id:'my-preset'})),old);
  assert.equal(normalizeSubApiPreset({...seed,promptPostprocess:'merge'}).promptPostprocess,'merge');
  assert.equal(normalizeSubApiPreset({...updated,promptPostprocess:'merge'}).promptPostprocess,'merge');
  assert.deepEqual(read(normalizeSubApiPreset({...seed,temperature:0.5})),[8192,true,0.5,'default']);
});

test('JSON 三栏解析保护宿主和协议头，私有供应商头、正文凭据和正常模型参数允许随请求发出',()=>{
  const fields = {extraBody:'{"reasoning":{"effort":"high","api_key":"internal-fake"},"max_tokens":800}',
    excludeBody:'temperature, reasoning.effort',extraHeaders:JSON.stringify({'x-metrics':'unit','AUTHORIZATION':'internal-fake',
      'x-api-key':'internal-fake','X-Account-Token':'Bearer local-unit','anthropic-version':'untrusted','Sec-Fetch-Site':'unit','Host':'unit',
      'cookie':'unit','Content-Length':'2','content-type':'text/plain'})};
  assert.deepEqual(parseAdvancedFields(fields),{extraBody:{reasoning:{effort:'high',api_key:'internal-fake'},max_tokens:800},
    excludeBody:['temperature','reasoning.effort'],extraHeaders:{'x-metrics':'unit','X-Account-Token':'Bearer local-unit'}});
  assert.deepEqual(normalizeAdvancedOptions({}).promptPostprocess,'strict');
  assert.equal(normalizeAdvancedOptions({sendTemperature:false}).sendTemperature,false);
  assert.throws(()=>parseAdvancedFields({extraHeaders:'{\n "valid": "one",\n "bad header": "private-input"\n}'}),
    err=>err.field==='extraHeaders' && err.line===3 && err.column===1 && !err.message.includes('private-input'));
  assert.throws(()=>parseAdvancedFields({extraHeaders:'{"X-Test":"a\\nb"}'}),err=>err.field==='extraHeaders');
  assert.throws(()=>parseAdvancedFields({extraBody:'[\n 1\n]'}),err=>err.field==='extraBody');
  assert.throws(()=>parseAdvancedFields({excludeBody:'["valid", "...."]'}),err=>err.field==='excludeBody');
  assert.throws(()=>parseAdvancedFields({excludeBody:'["keep",\n{"bad":true}]'},null),err=>err.field==='excludeBody' && err.line===2);
  assert.deepEqual(parseAdvancedFields({extraBody:'{"__proto__":{"private":1},"constructor":{"prototype":2},"seed":0}'}).extraBody,{seed:0});
});

test('YAML 宿主接口的返回值、语法错误偏移和非法列表节点位置都传给对应栏位',()=>{
  const fields = {extraBody:'reasoning:\n  effort: high\nstop:\n  - EOF\nnotes: |-\n  A\n  B',
    extraHeaders:'X-Organization: local\nx-api-key: internal-fake',excludeBody:'- temperature\n- reasoning.budget'};
  const values=new Map([[fields.extraBody,{reasoning:{effort:'high'},stop:['EOF'],notes:'A\nB'}],
    [fields.extraHeaders,{'X-Organization':'local','x-api-key':'internal-fake'}],[fields.excludeBody,['temperature','reasoning.budget']]]);
  const invalid='seed: 1\nbad: true\nbad: secret-input',wrongItem='- keep\n- {bad: true}';
  const yaml={parseDocument(text) {
    if(text===invalid)return {errors:[{pos:[text.lastIndexOf('bad:')]}]};
    if(text===wrongItem)return {errors:[],contents:{items:[{range:[2]},{range:[9]}]},toJS:()=>['keep',{bad:true}]};
    assert.ok(values.has(text));
    return {errors:[],toJS:()=>values.get(text)};
  }};
  assert.deepEqual(parseAdvancedFields(fields,yaml),{extraBody:{reasoning:{effort:'high'},stop:['EOF'],notes:'A\nB'},
    extraHeaders:{'X-Organization':'local'},excludeBody:['temperature','reasoning.budget']});
  assert.throws(()=>parseAdvancedFields({extraBody:invalid},yaml),
    err=>err.field==='extraBody' && err.line===3 && !err.message.includes('secret-input'));
  assert.throws(()=>parseAdvancedFields({excludeBody:wrongItem},yaml),err=>err.line===2 && err.column===3);
});

test('嵌套附加后最后执行点路径排除，关闭温度时 OpenAI、Claude 和 Gemini 均不复活 temperature',()=>{
  const body = {model:'fixture',temperature:0.2,reasoning:{effort:'low',keep:3}, generation_config:{temperature:0.1,top_p:0.5}};
  const advanced = parseAdvancedFields({extraBody:JSON.stringify({temperature:1,reasoning:{effort:'high',extra:2},generation_config:{temperature:1},generationConfig:{temperature:1}}),
    excludeBody:'["reasoning.effort","generation_config.top_p"]'});
  assert.deepEqual(applyAdvancedBody(body,{...advanced,sendTemperature:false}),{
    model:'fixture',reasoning:{keep:3,extra:2},generation_config:{},generationConfig:{}});
  assert.equal(body.reasoning.effort,'low'); assert.equal(body.generation_config.top_p,0.5);
  assert.deepEqual(applyAdvancedHeaders({'Authorization':'owned','Content-Type':'application/json','x-demo':'old'},
    {extraHeaders:{AUTHORIZATION:'untrusted','Content-Type':'text/plain','X-Demo':'new'}}),
    {Authorization:'owned','Content-Type':'application/json','x-demo':'new'});
});

test('三种消息后处理保留源消息，中间系统句、连续角色与助手先说均可处理',()=>{
  const messages=[{role:'system',content:'规则'},{role:'system',content:'补充'},{role:'assistant',content:'旧回复'},
    {role:'user',content:'问'},{role:'system',content:'资料'},{role:'user',content:'再问'},{role:'assistant',content:'答'}];
  const initial = structuredClone(messages);
  assert.deepEqual(postProcessSubApiMessages(messages,'default'),initial);
  const merged = postProcessSubApiMessages(messages,'merge');
  assert.deepEqual(merged.map(m=>m.role),['system','assistant','user','system','user','assistant']);
  assert.equal(merged[0].content,'规则\n\n补充');
  const strict = postProcessSubApiMessages(messages,'strict');
  assert.deepEqual(strict.map(m=>m.role),['system','user','assistant','user','assistant']);
  assert.equal(strict[3].content,'问\n\n资料\n\n再问');
  assert.deepEqual(postProcessSubApiMessages([{role:'assistant',content:'先前说过'}],'strict').map(m=>m.role),['user','assistant']);
  assert.deepEqual(postProcessSubApiMessages([null,{role:'user',content:'  '}],'strict'),[]);
  assert.deepEqual(postProcessSubApiMessages('原单段入参','default'),[{role:'user',content:'原单段入参'}]);
  assert.deepEqual(messages,initial);
});

test('实际发送入口在解析错误或空严格请求时零出站，合法三栏与角色经同一次请求生效',async()=>{
  const calls=[];
  const options={config:{mode:'custom_direct',format:'openai_chat',model:'test',url:'https://unit.invalid/v1',
    viaTavern:false,stream:false,sendTemperature:false,promptPostprocess:'strict',extraBody:'{"temperature":2,"vendor":{"x":1,"y":2}}',
    excludeBody:'vendor.x',extraHeaders:'{"x-unit":"ok","authorization":"internal-fake"}'},apiKey:'test-base-key',
    messages:[{role:'user',content:'甲'},{role:'user',content:'乙'}], requireEndMarker:false,
    fetcher:async (url,init)=>{calls.push({body:JSON.parse(init.body),headers:new Headers(init.headers)});return Response.json({choices:[{message:{role:'assistant',content:'OK'}}]});}};
  await assert.rejects(sendSubApiRequest({...options,config:{...options.config,extraBody:'[1]'}}),err=>err.field==='extraBody');
  await assert.rejects(sendSubApiRequest({...options,messages:[]}),/为空/);
  assert.equal(calls.length,0);
  await sendSubApiRequest(options);
  assert.equal(calls.length,1);
  assert.equal(calls[0].headers.get('x-unit'),'ok');
  assert.equal(calls[0].headers.get('authorization'),'Bearer test-base-key');
  assert.deepEqual(calls[0].body.vendor,{y:2});
  assert.equal(Object.hasOwn(calls[0].body,'temperature'),false);
  assert.deepEqual(calls[0].body.messages,[{role:'user',content:'甲\n\n乙'}]);
});

test('真实用户备份与旧文件导入均移除本机凭据，保留日常原稿、协议和无密钥参数',async()=>{
  let contents=null;
  const transport = {read:async()=>structuredClone(contents),write:async data=>{contents=structuredClone(data);}};
  const sensitive = 'internal-fake-credential';
  const oldPreset = {id:'sample',name:'示例',format:'openai_responses',viaTavern:false,timeoutSec:123,maxTokens:200,sendTemperature:false,apiKey:sensitive,
    extraHeaders:JSON.stringify({'X-Unit':'external','x-api-key':sensitive,cookie:sensitive}),
    extraBody:JSON.stringify({nested:{seed:42,client_secret:sensitive},endpoint:'https://unit.invalid/?key='+sensitive+'&v=1'}),
    url:'https://user:'+sensitive+'@unit.invalid/v1?api_key='+sensitive+'&v=1',otherSecret:sensitive};
  const store = createUserStore({transport}); await store.load();
  await store.update(draft=>{
    draft.livingJapanSettings={subApi:oldPreset,subApiPresets:[oldPreset],subApiPresetKeys:{sample:sensitive}};
    draft.living_japan_sub_api_keys_v2=sensitive;
  });
  const exported=store.exportBackup();
  assert.ok(!exported.includes(sensitive));
  const data=JSON.parse(exported).data, safe=data.livingJapanSettings.subApiPresets[0];
  assert.equal(safe.url,'https://unit.invalid/v1?v=1');
  assert.equal(safe.extraHeaders,undefined);
  assert.deepEqual([safe.format,safe.viaTavern,safe.timeoutSec],['openai_responses',false,123]);
  assert.deepEqual(JSON.parse(safe.extraBody),{nested:{seed:42},endpoint:'https://unit.invalid/?v=1'});
  assert.equal(store.read().livingJapanSettings.subApiPresets[0].apiKey,sensitive);
  const file=JSON.parse(exported); file.data.livingJapanSettings={subApi:oldPreset,subApiPresets:[oldPreset],apiKey:sensitive};
  contents=null;
  const second=createUserStore({transport}); await second.load();
  await second.applyImport(second.importBackup(file));
  assert.ok(!JSON.stringify(second.read()).includes(sensitive));
  assert.equal(second.read().livingJapanSettings.subApiPresets[0].sendTemperature,false);
});

test('从服务端旧预设分拆至本机，仅原目的地恢复私有地址/正文/协议头；旧键只认已保存工程',async()=>{
  const values=new Map(), device={getItem:k=>values.get(k) ?? null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  device.setItem(SUB_API_PRESET_KEYS_STORAGE_ID,JSON.stringify({known:'local-proof-key',orphan:'old-unused-key'}));
  const normal={max_tokens:4000,max_output_tokens:2000,max_completion_tokens:512,thinkingBudget:256,prompt_cache_key:'normal-cache-id'};
  const privateBody=JSON.stringify({...normal,service:{api_key:'local-proof-body',href:'https://unit.invalid/path?token=local-proof-redirect'}});
  const original={id:'known',mode:'custom_direct',format:'openai_chat',viaTavern:false,model:'fixture',stream:false,
    url:'https://unit.invalid/v1?key=local-proof-url&api-version=demo',extraBody:privateBody,
    extraHeaders:'{"X-Account-Token":"Bearer local-proof-header"}'};
  let file={revision:1,livingJapanSettings:{subApiPresets:[original]}};
  const host={read:async()=>structuredClone(file),write:async next=>{file=structuredClone(next);}};
  const open=()=>createUserStore({transport:host,credentialStorage:device});
  const store=open();await store.load();
  assert.ok(!JSON.stringify(file).includes('local-proof'));
  const saved=store.read().livingJapanSettings.subApiPresets[0];
  assert.equal(saved.url,'https://unit.invalid/v1?api-version=demo');
  for (const [key,value] of Object.entries(normal)) assert.equal(JSON.parse(saved.extraBody)[key],value);
  assert.equal(readSubApiPresetKey('known',device,saved),'local-proof-key');
  const next=open(); await next.load();
  const recovered=restoreSubApiLocalFields(next.read().livingJapanSettings.subApiPresets[0],device);
  assert.equal(recovered.url,original.url);
  assert.equal(recovered.extraBody,privateBody);
  assert.equal(readSubApiPresetHeaders('known',device,recovered),original.extraHeaders);
  let wire;
  await sendSubApiRequest({config:{...recovered,extraHeaders:readSubApiPresetHeaders('known',device,recovered)},
    apiKey:readSubApiPresetKey('known',device,recovered),messages:[{role:'user',content:'unit'}],requireEndMarker:false,
    fetcher:async(url,req)=>{wire={url,headers:new Headers(req.headers),body:JSON.parse(req.body)};
      return Response.json({choices:[{message:{role:'assistant',content:'OK'}}]});}});
  assert.match(wire.url,/key=local-proof-url/);
  assert.equal(wire.body.service.api_key,'local-proof-body');
  assert.equal(wire.headers.get('x-account-token'),'Bearer local-proof-header');
  assert.equal(wire.headers.get('authorization'),'Bearer local-proof-key');
  const imported=JSON.parse(next.exportBackup());
  assert.ok(!JSON.stringify(imported).includes('local-proof'));
  const replacement={...saved,url:'https://distinct.invalid/v1'};
  imported.data.livingJapanSettings.subApiPresets=[replacement,{...replacement,id:'orphan'}];
  await next.applyImport(next.importBackup(imported));
  const reopened=open();await reopened.load();
  for(const config of reopened.read().livingJapanSettings.subApiPresets){
    assert.equal(readSubApiPresetKey(config.id,device,config),'');
    assert.equal(readSubApiPresetHeaders(config.id,device,config),'');
    assert.deepEqual(restoreSubApiLocalFields(config,device),config);
  }
  // Explicit removal of the private portion of a field is sticky at the old destination.
  saveSubApiLocalFields(saved,device);
  assert.equal(restoreSubApiLocalFields(saved,device).url,saved.url);
});

test('按已知主密钥完整值私存无标签查询/正文，保留同名公开查询值和普通子串；还原后仍只认原目的地',()=>{
  const map=new Map(),device={getItem:k=>map.get(k) ?? null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  const apiKey='opaque-demo-value',vendor={code:apiKey,userLabel:'prefix-'+apiKey,options:['normal',apiKey]};
  const input={id:'foreign',format:'openai_chat',apiKey,url:'https://a.invalid/v1?p='+apiKey+'&p=public',
    extraBody:JSON.stringify(vendor)};
  const {shared}=splitSubApiLocalFields(input);
  assert.equal(shared.apiKey,undefined);
  assert.equal(shared.url,'https://a.invalid/v1?p=public');
  assert.deepEqual(JSON.parse(shared.extraBody),{userLabel:'prefix-'+apiKey,options:['normal']});
  assert.deepEqual(saveSubApiLocalFields(input,device),shared);
  writeSubApiPresetKey(input.id,apiKey,device,shared);
  writeSubApiPresetHeaders(input.id,'X-Account-Token: extra',device,shared);
  const restored=restoreSubApiLocalFields(shared,device);
  assert.equal(restored.url,input.url);
  assert.equal(restored.extraBody,input.extraBody);
  assert.equal(readSubApiPresetKey(input.id,device,restored),apiKey);
  assert.equal(readSubApiPresetHeaders(input.id,device,restored),'X-Account-Token: extra');
  const changed={...shared,url:'https://b.invalid/v1?p=public'};
  assert.deepEqual(restoreSubApiLocalFields(changed,device),changed);
  assert.equal(readSubApiPresetKey(input.id,device,changed),'');
});
