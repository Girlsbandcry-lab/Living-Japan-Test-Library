import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createSession } from '../src/session.js';
import { injectionGuardKind } from '../src/guard-diagnostics.js';

const date = { month: 4, day: 3 };
const full = { channels:{ TN:{ state:{ date } } }, placeMatch:{ directPlaceIds:['shop'] } };

test('巡检按本轮实际展开快照判定六种提醒、普通地点、通用场所和四类重名', () => {
  const classify = d => injectionGuardKind({ status:'expanded', diagnostics:d });
  assert.equal(injectionGuardKind({status:'macro_not_expanded',diagnostics:full}), 'missing-macro');
  assert.equal(injectionGuardKind({status:'macro_dropped',diagnostics:full}), 'dropped-macro');
  assert.equal(classify({}), 'missing-both');
  assert.equal(classify({placeMatch:full.placeMatch}), 'missing-time');
  assert.equal(classify({restoredStoryState:{date}}), 'missing-place');
  assert.equal(classify(full), 'none');
  for (const reason of ['administrative_context_missing','administrative_context_ambiguous','administrative_context_mismatch','ambiguous_named_place']) {
    assert.equal(classify({placeMatch:{stopReason:reason}}), reason === 'administrative_context_missing' ? 'missing-both' : 'ambiguous-place');
    assert.equal(classify({placeMatch:{administrativeRejections:[{reason}]},restoredStoryState:{date}}), 'ambiguous-place');
  }
  const generic = { selected:[{genericFallback:true}] };
  assert.equal(classify({materialPipeline:generic}), 'missing-time');
  assert.equal(classify({materialPipeline:generic, restoredStoryState:{date}}), 'none');
  assert.equal(classify({materialPipeline:{keywordMatches:generic.selected}}), 'missing-both');
  assert.equal(classify({channels:full.channels,livingAreaExpansion:{directPlaceIds:['ward']}}), 'none');
});

async function host({ modern = true, legacyMode = false } = {}) {
  const callbacks = new Map(), calls = [], notices = [];
  const eventTypes = Object.fromEntries(['GENERATION_AFTER_COMMANDS','GENERATION_ENDED','GENERATION_STOPPED','GENERATE_AFTER_DATA','MESSAGE_RECEIVED','CHAT_CHANGED'].map(n=>[n,n]));
  const model = {diagnostics:full, enabled:true, prompt:'从公园散步回来。', runs:0};
  let macro;
  const context = {
    chat:[], eventTypes, powerUserSettings:{ experimental_macro_engine:!legacyMode },
    eventSource:{ on:(n,cb)=>callbacks.set(n,cb), off:n=>callbacks.delete(n) },
    registerMacro:(name,fn)=>{calls.push('register-old'); macro=fn;},
    unregisterMacro:()=>{calls.push('unregister-old');},
  };
  if (modern) context.macros = {
    register(name,spec) { calls.push('register-new'); macro=spec.handler; },
    registry:{unregisterMacro:()=>calls.push('unregister-new')},
  };
  const engine = {
    data:{macroName:'livingjapan',settingsKey:'settings',packages:[],regionPackageMode:true},
    normalizeSettings:()=>({masterEnabled:model.enabled}), normalizeUIPreferences:()=>({}),normalizeTextOverrides:()=>({}),
    requestGate:type=>({allowed:type==='normal'}),
    runEngine:()=>{
      model.runs++;
      if (model.reject) throw new Error('本次读取错误');
      return {prompt:model.prompt,packageIds:['p1'],diagnostics:model.diagnostics};
    },
  };
  const session = createSession({ engine, context, store:{read:()=>({})}, onChange:event=>{
    if (event.type==='generation-guard') notices.push(event.guardKind);
  }});
  await session.start();
  const emit = (name,...args) => callbacks.get(name)(...args);
  const start = (...args) => emit('GENERATION_AFTER_COMMANDS',...args);
  const send = (value=macro()) => emit('GENERATE_AFTER_DATA',{messages:[{content:[{text:value}]}]});
  const end = async() => { emit('GENERATION_ENDED',1); await delay(4); };
  const received = () => emit('MESSAGE_RECEIVED',1,'normal');
  return {session,context,model,calls,notices,emit,start,send,received,end,macro:()=>macro(),record:session.runtime.getLastActualInjection};
}

test('成功回包中区分从未调用、被预设截断、正常、空展开以及流式先结束后回执',async()=>{
  const h=await host();
  await h.start();h.send('普通请求');h.received();await h.end();
  assert.equal(h.record().status,'macro_not_expanded');
  await h.start();h.macro();h.send('省略背景的请求');h.received();await h.end();
  assert.equal(h.record().status,'macro_dropped');
  assert.equal(h.record().diagnostics.reason,'macro_expanded_but_dropped');
  assert.deepEqual(h.record().packageIds,['p1']);assert.deepEqual(h.record().diagnostics.channels,full.channels);
  assert.equal(h.record().prompt,'');
  await h.start();h.send();h.emit('GENERATION_ENDED');h.received();await delay(4);
  assert.equal(h.record().status,'expanded');
  h.model.diagnostics={};h.model.prompt='';
  await h.start();h.send();h.received();await h.end();
  assert.equal(h.record().status,'expanded');
  assert.equal(h.model.runs,3);
  assert.deepEqual(h.notices,['missing-macro','dropped-macro','none','missing-both']);
  h.emit('CHAT_CHANGED');assert.equal(h.session.runtime.getGuardKind(),'none');
});

test('两种手动停止顺序、网络失败、流式错误、读取失败、预览、关闭和拒绝均不弹气泡',async()=>{
  const h=await host();
  for(const order of [['GENERATION_ENDED','GENERATION_STOPPED'],['GENERATION_STOPPED','GENERATION_ENDED']]){
    await h.start();h.send();h.received();
    for(const event of order)h.emit(event);
    await delay(4);assert.equal(h.record().status,'aborted_by_user');
  }
  await h.start();h.send();await h.end();assert.equal(h.record().status,'error');
  await h.start();h.send();h.context.streamingProcessor={abortController:{signal:{aborted:true}}};
  h.emit('GENERATION_ENDED');h.received();await delay(4);assert.equal(h.record().status,'error');delete h.context.streamingProcessor;
  h.model.reject=true;await h.start();h.macro();h.emit('GENERATION_STOPPED');assert.equal(h.record().status,'error');
  h.model.reject=false;await h.start('normal',{},true);h.emit('GENERATION_ENDED');await delay(4);
  await h.start('quiet');await h.end();
  h.model.enabled=false;await h.start();h.send();h.received();await h.end();
  assert.deepEqual(h.notices,[]);
});

test('流式发送只等本条消息的成功回执，其他监听器延后处理不会丢掉或提前弹出提醒',async()=>{
  const h=await host();
  h.model.diagnostics={channels:full.channels};
  h.context.streamingProcessor={isFinished:true,isStopped:false,messageId:7,abortController:{signal:{aborted:false}}};
  await h.start();h.send();h.emit('GENERATION_ENDED',8);
  await delay(15);assert.deepEqual(h.notices,[]);
  h.emit('MESSAGE_RECEIVED',6,'normal');await delay(4);assert.deepEqual(h.notices,[]);
  h.emit('MESSAGE_RECEIVED',7,'normal');await delay(4);
  assert.equal(h.record().status,'expanded');
  assert.deepEqual(h.notices,['missing-place']);assert.equal(h.model.runs,1);

  await h.start();h.send();h.emit('GENERATION_ENDED',8);await delay(10);
  h.emit('GENERATION_STOPPED');h.emit('MESSAGE_RECEIVED',7,'normal');
  assert.equal(h.record().status,'aborted_by_user');
  assert.deepEqual(h.notices,['missing-place']);
});

test('新引擎用原生宏接口，旧宿主与明确启用的旧解析器用各自注册及注销接口',async()=>{
  for(const [options,kind] of [[{},'new'],[{modern:false},'old'],[{legacyMode:true},'old']]){
    const h=await host(options);assert.equal(h.session.runtime.isMacroRegistered(),true);
    h.session.stop();assert.equal(h.session.runtime.isMacroRegistered(),false);
    assert.deepEqual(h.calls,['register-'+kind,'unregister-'+kind]);
  }
});
