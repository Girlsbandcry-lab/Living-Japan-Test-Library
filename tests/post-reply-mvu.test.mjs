import test from 'node:test';
import assert from 'node:assert/strict';
import {createPostReplyReadiness} from '../src/post-reply-readiness.js';
import {capturePostReplyFloorTicket,floorTicketReason} from '../src/sub-api-floor-ticket.js';
import {createCastTimeline} from '../src/cast-timeline.js';

// As in SillyTavern 1.19, each emit snapshots its listeners and awaits every returned promise.
function host() {
  const listeners = new Map();
  const eventSource = {
    on(name, fn) { listeners.set(name,[...(listeners.get(name) || []),fn]); },
    removeListener(name, fn) { listeners.set(name,(listeners.get(name) || []).filter(item=>item !== fn)); },
    makeLast(name, fn) { this.removeListener(name,fn); this.on(name,fn); },
    async emit(name,...args) { for (const fn of [...listeners.get(name) || []]) await fn(...args); },
  };
  const chat = [{is_user:true,mes:'上一楼'},{is_user:false,mes:'她进了书店。',swipe_id:0},{is_user:false,mes:'另一楼'}];
  const ctx = {Mvu:{},chat,eventSource,eventTypes:{MESSAGE_RECEIVED:'received',CHARACTER_MESSAGE_RENDERED:'rendered'}};
  return {ctx, row:chat[1], events:eventSource, readiness:createPostReplyReadiness(()=>ctx)};
}

for (const mode of ['inline','extra','skipped']) test('本楼 MVU 完成后才读取变量 · '+mode,async()=>{
  const {ctx,row,events,readiness} = host();
  const controller = new AbortController();
  const release = Promise.withResolvers(), entered = Promise.withResolvers();
  const readings = [];
  let work;
  events.on('received',(i,type)=>{
    readiness.capture(row,i,type);
    work = readiness.wait(row,controller.signal).then(()=>readings.push(row.variables?.[0].stat_data.phase));
  });
  events.on('received',async(i)=>{
    if (mode === 'skipped') return;
    const update = async() => {
      entered.resolve();
      await release.promise;
      row.variables = [{stat_data:{phase:'本楼'}}];
      await events.emit('rendered',i); // TavernHelper affected refresh
    };
    if (mode === 'inline') return update();
    const extra = async(index,type)=>{
      if (index !== i || !type) return;
      events.removeListener('rendered',extra);
      await update();
    };
    events.on('rendered',extra);
  });
  assert.equal(await readiness.prepare(ctx),true);
  const dispatch = events.emit('received',1,'normal').then(()=>events.emit('rendered',1,'normal'));
  if (mode !== 'skipped') {
    await entered.promise;
    await events.emit('rendered',2,'normal');
    await events.emit('rendered',1);
    assert.deepEqual(readings,[]);
    release.resolve();
  }
  await dispatch;
  await work;
  assert.deepEqual(readings,[mode === 'skipped' ? undefined : '本楼']);
  readiness.clear();
});

test('切卡或取消正在等 MVU 的手动提取时即刻释放',async()=>{
  const {ctx,row,readiness} = host();
  assert.equal(await readiness.prepare({...ctx,Mvu:null}),false);
  await readiness.prepare(ctx);
  readiness.capture(row,1,'normal');
  const control = new AbortController();
  const manual = readiness.wait(row,control.signal);
  control.abort();
  await assert.rejects(manual,{name:'AbortError'});
  const automatic = readiness.wait(row,new AbortController().signal);
  readiness.clear();
  await assert.rejects(automatic,{name:'AbortError'});
  assert.equal(readiness.wait(row,new AbortController().signal),undefined);
});

test('非流式普通新楼在 MVU 记录目标前完成酒馆原有的首个分支初始化',async()=>{
  const {ctx,row,readiness} = host();
  delete row.swipe_id;
  let initialized = 0;
  ctx.ensureSwipes = message=>{ initialized++; message.swipe_id = 0; };
  await readiness.prepare(ctx);
  readiness.capture(row,1,'normal');
  assert.equal(row.swipe_id,0);
  readiness.capture(row,1,'swipe');
  assert.equal(initialized,1);
  readiness.clear();
});

test('同一楼只允许 MVU 正常改写工作块，仍识别正文编辑与上下游分支变动',()=>{
  const {ctx,row} = host();
  const timeline = createCastTimeline();
  const ticket = capturePostReplyFloorTicket(ctx,1,{timelineKey:i=>timeline.select(ctx.chat,'scope').steps[i]?.key});
  row.mes += '\n\n<UpdateVariable><JSONPatch>[]</JSONPatch></UpdateVariable>\n<StatusPlaceHolderImpl/>';
  assert.equal(floorTicketReason(ticket,ctx),'');
  row.mes = row.mes.replace('书店','咖啡厅');
  assert.equal(floorTicketReason(ticket,ctx),'目标楼层正文已改变');
  row.mes = row.mes.replace('咖啡厅','书店');
  row.swipe_id = 1;
  assert.equal(floorTicketReason(ticket,ctx),'目标楼层已翻页');
  row.swipe_id = 0;
  row.gen_started = '新生成';
  assert.equal(floorTicketReason(ticket,ctx),'当前楼层的剧情分支已改变');
  delete row.gen_started;
  ctx.chat[0].mes = '新上游正文';
  assert.equal(floorTicketReason(ticket,ctx),'当前楼层的剧情分支已改变');
});
