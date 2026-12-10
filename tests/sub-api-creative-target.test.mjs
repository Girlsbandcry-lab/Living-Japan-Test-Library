import assert from 'node:assert/strict';
import test from 'node:test';
import {watchCreativeRequest,createSubApiDiagnostics} from '../src/sub-api-task-diagnostics.js';
import {aiQuickClassifyWorldbookEntries} from '../src/worldbook-categories.js';

test('创作请求基于真实正文楼取票，翻页后目录缓存与当前卡的提醒都不会被旧回复覆盖',async () => {
  const source = {is_user:false,mes:'首场正文',swipe_id:0};
  let ctx = {chatId:'同名聊天',characterId:0,characters:[{avatar:'甲'},{avatar:'乙'}],
    chat:[source,{role:'tool',content:'ok'}]};
  const notes = [], alerts=[];
  const sink = createSubApiDiagnostics(()=>ctx,{notify:t=>alerts.push(t)});
  const guard = watchCreativeRequest(()=>ctx,{includeFloor:true,report:item=>{notes.push(item);sink.record(item);}});
  const entries = [{entryKey:'x',bookName:'册',uid:1,title:'环境',light:'blue'}];
  let release;
  const saved=[];
  const run = aiQuickClassifyWorldbookEntries({entries,forceRefresh:true,isCurrent:guard.current,
    storage:{setItem:(key,value)=>saved.push(value)},send:()=>new Promise(r=>{release=r;})});
  source.swipe_id=1;
  ctx={...ctx,characterId:1};
  release('B1|环境细节|1');
  assert.equal((await run).size,0);
  assert.deepEqual(saved,[]);
  assert.equal(sink.read(),undefined);
  ctx={...ctx,characterId:0};
  assert.match(sink.read().message,/已跳过/);
  assert.equal(guard.current(),false);
  assert.equal(notes.length,1);
  assert.deepEqual(alerts,[]);
});

test('工作台独立工程可切聊天，不读取主聊；带摘录的工程改正文即作废',()=>{
  let ctx={chatId:'甲',get chat(){throw Error('不应读取主聊');}};
  let current=true;
  const independent=watchCreativeRequest(()=>ctx,{includeFloor:false,bindChat:false,isCurrent:()=>current});
  ctx={chatId:'乙',chat:[{is_user:true,mes:'旧天气'}]};
  assert.ok(independent.current());
  const notes=[],sink=createSubApiDiagnostics(()=>ctx,{notify:text=>notes.push(text)});
  const borrowed=watchCreativeRequest(()=>ctx,{includeFloor:true,report:sink.record});
  borrowed.reportError({code:'reasoning_exhausted',message:'模型思考占满输出上限'});
  assert.match(sink.read().message,/思考/);
  assert.equal(notes.length,1);
  ctx.chat[0].mes='新天气';
  assert.equal(borrowed.current(),false);
  assert.match(sink.read().message,/正文已改变/);
  current=false;
  assert.equal(independent.current(),false);
});
