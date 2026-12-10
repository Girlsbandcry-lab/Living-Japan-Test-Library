import { watchSubApiBindings } from '../src/sub-api-binding-sync.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { resolveSubApiSlotConfig, sendSubApiRequest, deleteSubApiPresetKey, writeSubApiPresetKey } from '../src/sub-api-client.js';
import { sendIndependentCopilotRequest } from '../src/workbench-copilot.js';
import { normalizeSubApiBindings, SUB_API_FUNCTION_SLOTS, subApiProfileInventory, UNBOUND_SUB_API_ERROR } from '../src/sub-api-bindings.js';

const messages = [{role:'user',content:'合成环回请求'}];
function host() {
  const sent=[];
  const rows=[{id:'named',name:'已选连接',api:'custom',model:'custom-test'}];
  const context={mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai',openai_model:'main-test'},
    extensionSettings:{connectionManager:{profiles:rows,selectedProfile:'unused'}},
    ConnectionManagerRequestService:{
      getSupportedProfiles:()=>rows,
      sendRequest:async(id,contents,limit,options,override)=>{sent.push({mode:'profile',id,contents,limit,options,override});return {content:'named response'};},
    },
    ChatCompletionService:{processRequest:async p=>{sent.push({mode:'main',payload:p});return {content:'main response'};}},
  };
  return {sent,rows,context};
}

test('五槽按预设选择主 API、宿主指名连接或自填线路，结果标记与真正被调用的通道相符', async()=>{
  const {sent,context}=host();
  const settings={
    subApiPresets:[
      {id:'main',mode:'st_main',name:'显式主通道',sendTemperature:false,stream:false,maxTokens:96000},
      {id:'bound',mode:'st_profile',profileId:'named',stream:false,sendTemperature:false,maxTokens:88000,
        reasoningEffort:'medium',extraBody:'{"service_tier":"flex"}'},
      {id:'direct',mode:'custom_direct',model:'direct-test',url:'https://invalid.test/exact#',viaTavern:false,stream:false,sendTemperature:false,maxTokens:99000},
    ],
    subApiBindings:{anchorPlanner:'custom:main',postReplyCast:'custom:bound',fuzzyTimePlace:'custom:direct',authorWorkbench:'st_profile:named',worldbookClassifier:'custom:direct'},
  };
  const transports=[];
  const fetcher=async(url,init)=>{sent.push({mode:'direct',url,body:JSON.parse(init.body)});return Response.json({choices:[{message:{content:'direct response'}}]});};
  for(const key of SUB_API_FUNCTION_SLOTS) {
    const selected=resolveSubApiSlotConfig(settings,key,context);
    const result=await sendSubApiRequest({context,...selected,messages,fetcher,requireEndMarker:false});
    transports.push(result.transport);
  }
  assert.deepEqual(sent.map(row=>row.mode),['main','profile','direct','profile','direct']);
  assert.deepEqual(transports,['tavern-main','tavern-profile','browser','tavern-profile','browser']);
  assert.equal(sent[0].payload.model,'main-test');
  assert.equal(sent[0].payload.max_tokens,96000);
  assert.ok(!Object.hasOwn(sent[0].payload,'temperature'));
  assert.equal(sent[1].id,'named');assert.equal(sent[1].limit,88000);assert.equal(sent[1].options.stream,false);
  assert.deepEqual(JSON.parse(sent[1].override.custom_include_body),{reasoning_effort:'low',service_tier:'flex'});
  assert.deepEqual(JSON.parse(sent[1].override.custom_exclude_body),['temperature']);
  assert.equal(sent[2].url,'https://invalid.test/exact');
  assert.equal(sent[2].body.max_tokens ?? sent[2].body.max_completion_tokens,99000);
  assert.ok(!Object.hasOwn(sent[2].body,'temperature'));
});

test('从宿主删除具名连接会禁用引用该连接的共用预设和制作台工程，拒绝时各通道计数不增', async()=>{
  const {context,rows,sent}=host();
  const settings={subApiPresets:[{id:'named-wrapper',mode:'st_profile',profileId:'named'},{id:'backup',mode:'st_main'}],
    subApiBindings:Object.fromEntries(SUB_API_FUNCTION_SLOTS.map(k=>[k,'custom:named-wrapper']))};
  const selected=resolveSubApiSlotConfig(settings,'anchorPlanner',context);
  rows.length=0;
  const stale=error=>error.message===UNBOUND_SUB_API_ERROR;
  const cleaned=normalizeSubApiBindings(settings.subApiBindings,settings.subApiPresets,null,subApiProfileInventory(context));
  assert.deepEqual(cleaned,Object.fromEntries(SUB_API_FUNCTION_SLOTS.map(slot=>[slot,''])));
  for(const slot of SUB_API_FUNCTION_SLOTS) assert.throws(()=>resolveSubApiSlotConfig(settings,slot,context),stale);
  await assert.rejects(sendSubApiRequest({context,config:selected.config,messages,requireEndMarker:false}),stale);
  await assert.rejects(sendIndependentCopilotRequest({context,settings,profileId:'custom:named-wrapper',messages}),stale);
  let intercepted=0;
  await assert.rejects(sendIndependentCopilotRequest({context,settings,profileId:'custom:named-wrapper',messages,customSender:()=>{intercepted++;}}),stale);
  assert.equal(intercepted,0);assert.equal(sent.length,0);
});

test('制作台实发保留作者选择的高回复上限、非流和不发温度，在途时改地址、删密钥与删预设都不改变原请求', async()=>{
  let arrived,release;
  const received=new Promise(done=>{arrived=done;});
  const allowResponse=new Promise(done=>{release=done;});
  const hits=[];
  const server=createServer(async(req,res)=>{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    hits.push({url:req.url,headers:req.headers,body:JSON.parse(Buffer.concat(chunks))});
    arrived();await allowResponse;
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:'原工程收到'}}]}));
  });
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const id='round61-local-workbench', base='http://127.0.0.1:'+server.address().port;
  const {context,sent}=host();
  const preset={id,name:'在途副接口',mode:'custom_direct',format:'openai_chat',url:base+'/v1',model:'original-model',viaTavern:false,
    maxTokens:110000,temperature:0.1,sendTemperature:false,stream:false,reasoningEffort:'none',extraBody:'{"test_snapshot":{"tag":"before"}}'};
  const settings={subApiPresets:[preset],subApiBindings:{authorWorkbench:'custom:'+id}};
  writeSubApiPresetKey(id,'local-test-secret');
  try{
    const pending=sendIndependentCopilotRequest({context,settings,profileId:'custom:'+id,messages,maxTokens:512,stream:true});
    await received;
    Object.assign(preset,{url:base+'/after',model:'changed-model',maxTokens:101,extraBody:'{"test_snapshot":{"tag":"after"}}'});
    deleteSubApiPresetKey(id);
    settings.subApiPresets=[];
    await assert.rejects(sendIndependentCopilotRequest({context,settings,profileId:'custom:'+id,messages}),{message:UNBOUND_SUB_API_ERROR});
    release();assert.equal((await pending).content,'原工程收到');
    assert.equal(hits.length,1);assert.equal(sent.length,0);
    const one=hits[0];
    assert.equal(one.url,'/v1/chat/completions');assert.equal(one.headers.authorization,'Bearer local-test-secret');
    assert.equal(one.body.model,'original-model');assert.equal(one.body.max_tokens ?? one.body.max_completion_tokens,110000);
    assert.equal(one.body.stream,false);assert.ok(!Object.hasOwn(one.body,'temperature')&&!Object.hasOwn(one.body,'reasoning_effort'));
    assert.deepEqual(one.body.test_snapshot,{tag:'before'});
  }finally{release();deleteSubApiPresetKey(id);server.closeAllConnections();await new Promise(done=>server.close(done));}
});

test('宿主确认删除后连同包裹预设的指向清空；同号重建无效，排队期间手动换绑另一有效档仍保留',async()=>{
  const {context,rows}=host();
  let persisted={livingJapanSettings:{
    subApiPresets:['keep-name','change-target'].map(id=>({id,name:id,mode:'st_profile',profileId:'named'})),
    subApiBindings:{anchorPlanner:'custom:keep-name',authorWorkbench:'custom:change-target',postReplyCast:'st_profile:named'},
  }};
  const listeners=new Set();
  let release,markEntered,paused=false;
  const entered=new Promise(done=>{markEntered=done;});
  const waitWrite=new Promise(done=>{release=done;});
  const store={read:()=>structuredClone(persisted),subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},
    update:async fn=>{
      if(paused){paused=false;markEntered();await waitWrite;}
      const next=structuredClone(persisted);fn(next);persisted=next;
      for(const listener of listeners) listener(structuredClone(persisted));
    }};
  const savedDrafts=['custom:keep-name','custom:change-target','st_profile:named'];
  const workshop={reconcileCopilotProfiles:async validate=>{for(let i=0;i<savedDrafts.length;i++)savedDrafts[i]=validate(savedDrafts[i]);}};
  const watcher=watchSubApiBindings({store,workshop,getContext:()=>context});
  try {
    await watcher.refresh();
    const originalRequest=resolveSubApiSlotConfig(persisted.livingJapanSettings,'anchorPlanner',context);
    let arrive,finish;
    const started=new Promise(done=>{arrive=done;});
    context.ConnectionManagerRequestService.sendRequest=id=>{arrive(id);return new Promise(done=>{finish=done;});};
    const running=sendSubApiRequest({context,config:originalRequest.config,messages,requireEndMarker:false});
    assert.equal(await started,'named');
    rows.splice(0,1,{id:'replacement',api:'custom'});
    paused=true;
    const deleting=watcher.refresh();await entered;
    await store.update(d=>{d.livingJapanSettings.subApiPresets[1].profileId='replacement';});
    rows.push({id:'named',api:'custom'}); // Recreated after the observed deletion, while its durable write was queued.
    const recreated=watcher.refresh();
    release();await deleting;await recreated;await watcher.refresh();
    const current=store.read().livingJapanSettings;
    assert.deepEqual(current.subApiPresets.map(p=>[p.name,p.mode,p.profileId]),[
      ['keep-name','st_profile',''],['change-target','st_profile','replacement'],
    ]);
    assert.equal(current.subApiBindings.anchorPlanner,'');
    assert.equal(current.subApiBindings.worldbookClassifier,'');
    assert.equal(current.subApiBindings.authorWorkbench,'custom:change-target');
    assert.equal(current.subApiBindings.postReplyCast,'');
    assert.deepEqual(savedDrafts,['','custom:change-target','']);
    assert.throws(()=>resolveSubApiSlotConfig(current,'anchorPlanner',context),{message:UNBOUND_SUB_API_ERROR});
    assert.equal(resolveSubApiSlotConfig(current,'authorWorkbench',context).config.profileId,'replacement');
    finish({content:'旧请求正常收尾'});assert.equal((await running).text,'旧请求正常收尾');
  } finally {release();watcher.destroy();}
});
