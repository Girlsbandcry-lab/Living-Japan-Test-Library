import test from 'node:test';
import assert from 'node:assert/strict';
import {createAnchorWorkflow, anchorBatchConnection} from '../src/cast-anchor-modal-workflow.js';
import {proposeCharacterAnchorCandidates} from '../src/cast-anchor-candidates.js';
import {resolveSubApiSlotConfig, writeSubApiPresetKey} from '../src/sub-api-client.js';

function setup() {
  const memory=new Map();
  const storage={getItem:key=>memory.get(key) || null,setItem:(key,value)=>memory.set(key,value)};
  const preset={id:'first',viaTavern:false,url:'https://old.example.invalid/v1',model:'old',maxTokens:12000};
  const settings={subApiPresets:[preset,{...preset,id:'other'}],subApiBindings:{anchorPlanner:'custom:first'}};
  writeSubApiPresetKey('first','test-key-1',storage);
  const resolve=()=>resolveSubApiSlotConfig(settings,'anchorPlanner',null,storage);
  return {storage,preset,settings,resolve};
}

function delayedTransport(reply) {
  const calls=[];
  const started=Promise.withResolvers(), next=Promise.withResolvers();
  async function fetcher(url,init) {
    const body=JSON.parse(init.body);
    calls.push({url:String(url),model:body.model,key:new Headers(init.headers).get('authorization'),tokens:body.max_tokens});
    if(calls.length===1){started.resolve(); await next.promise;}
    return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:reply(calls.length)}}]}),
      {headers:{'content-type':'application/json'}});
  }
  return {calls,fetcher,started:started.promise,release:next.resolve};
}

for(const action of ['删除','改挂','原编号更新']){
  test(`据点向导的61条目录分两批：首批在途时${action}预设，归类保留并在下一次发送前重新核对`,async()=>{
    const {resolve,preset,settings,storage}=setup(), statuses=[];
    const entries=Array.from({length:61},(_,i)=>({entryKey:'entry'+i,title:'词条'+i}));
    const modalState={wbEntries:entries,wbFilter:'all',aiQuickTags:new Map()};
    const tx=delayedTransport(n=>Array.from({length:n===1?60:1},(_,i)=>(i+1)+': 地点与场景').join('\n'));
    const workflow=createAnchorWorkflow({modalState,dom:{},requests:{},fetcher:tx.fetcher,keyStorage:()=>storage,
      getContext:()=>null,resolvePlannerApi:()=>{try{return resolve()}catch{return null}},
      setStatus:(text,tone)=>statuses.push({text,tone}),render(){}});
    const run=workflow.runAiQuickClassify({forceRefresh:true});
    await tx.started;
    if(action==='删除')settings.subApiPresets.shift();
    else if(action==='改挂')settings.subApiBindings.anchorPlanner='custom:other';
    else {
      Object.assign(preset,{url:'https://new.example.invalid/v1',model:'new',maxTokens:14000});
      writeSubApiPresetKey('first','test-key-2',storage);
    }
    tx.release();await run;
    assert.deepEqual(tx.calls[0],{url:'https://old.example.invalid/v1/chat/completions',model:'old',key:'Bearer test-key-1',tokens:12000});
    if(action==='原编号更新'){
      assert.equal(tx.calls.length,2);
      assert.deepEqual(tx.calls[1],{url:'https://new.example.invalid/v1/chat/completions',model:'new',key:'Bearer test-key-2',tokens:14000});
      assert.equal(modalState.aiQuickTags.size,61);
      assert.equal(statuses.at(-1).tone,'ok');
    } else {
      assert.equal(tx.calls.length,1);
      assert.equal(modalState.aiQuickTags.size,60);
      assert.equal(statuses.at(-1).tone,'error');
      assert.match(statuses.at(-1).text,action==='删除'?/失效/:/更换/);
      assert.match(statuses.at(-1).text,/保留.*60/);
    }
  });
}

test('四人候选的首批在途时改挂，已回两人的候选留下，后两人可另发，旧连接与新连接均无第二包',async()=>{
  const {resolve,settings}=setup();
  const names=['春','夏','秋','冬'];
  const area={areaKey:'demo',label:'试验区',kind:'flat_bucket',entity:{id:'area',name:'试验区',livingAreaRole:'small'},directLeaves:[]};
  const tx=delayedTransport(()=>names.slice(0,2).map(name=>[
    '=== CANDIDATES ===', '角色全名: '+name,'单位类型: 无','住处候选1: B01 | 住处','=== END ===',
  ].join('\n')).join('\n'));
  const run=proposeCharacterAnchorCandidates({readBatchApi:anchorBatchConnection(resolve().binding,resolve),
    fetcher:tx.fetcher,catalog:{browsePage:async()=>({items:[]})},
    targetCharacters:names.map(name=>({name,boundAreaKeys:['demo']})),selectedAreas:[area]});
  await tx.started;
  settings.subApiBindings.anchorPlanner='custom:other';
  tx.release();
  const result=await run;
  assert.equal(tx.calls.length,1);
  assert.deepEqual(result.candidateSets.map(row=>row.name),names.slice(0,2));
  assert.deepEqual(result.missingCharacterNames,names.slice(2));
  assert.match(result.lastErrorMessage,/预设已更换/);
  assert.equal(result.truncated,true);
});
