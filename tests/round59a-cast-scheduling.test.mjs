import { landedReply } from './helpers/landed-reply.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {createSession} from '../src/session.js';
import {createGroupRerollTracker} from '../src/cast-group-reroll.js';
import {createSubApiCastExtractor, createPreSendFastSemanticController} from '../src/cast-sub-api-runtime.js';
import {createCastRefreshScheduler, CAST_REFRESH_DELAY_MS, INLINE_CAST_IDLE_MS} from '../src/cast-refresh-scheduler.js';

test('回复事件合并为一次刷新，轻尾注等最终分支闲置六秒，切聊天和卸载取消旧任务', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const seen = [];
  let branch = 0;
  const scheduler = createCastRefreshScheduler(() => seen.push(branch));
  const fast = scheduler.queue();
  t.mock.timers.tick(30);
  assert.equal(scheduler.queue(), fast);
  t.mock.timers.tick(30);
  assert.equal(scheduler.queue(), fast);
  t.mock.timers.tick(CAST_REFRESH_DELAY_MS - 1);
  assert.deepEqual(seen, []);
  t.mock.timers.tick(1);
  await fast;
  assert.deepEqual(seen, [0]);

  const slow = scheduler.queue(INLINE_CAST_IDLE_MS);
  t.mock.timers.tick(4000);
  branch = 1;
  scheduler.queue(INLINE_CAST_IDLE_MS);
  t.mock.timers.tick(5000);
  scheduler.onComposerInput();
  t.mock.timers.tick(INLINE_CAST_IDLE_MS - 1);
  assert.deepEqual(seen, [0]);
  t.mock.timers.tick(1);
  await slow;
  assert.deepEqual(seen, [0,1]);
  scheduler.onComposerInput();
  t.mock.timers.tick(INLINE_CAST_IDLE_MS);
  const pending = scheduler.queue(INLINE_CAST_IDLE_MS);
  scheduler.cancel();
  await pending;
  scheduler.queue();
  scheduler.destroy();
  t.mock.timers.tick(INLINE_CAST_IDLE_MS);
  assert.deepEqual(seen, [0,1]);
});

test('仅确认的本人新楼放行，空缓存连续右滑和完全重生成两个副接口均为零，确认一次仅写该分支', async () => {
  const data = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url), 'utf8'));
  const engine = createBaselineEngine(data);
  const state = {revision:1,livingJapanSettings:{
    masterEnabled:true, castTrackingEnabled:true, castSourceMode:'sub_api',preSendFastSemanticEnabled:true,
    subApiBindings:{postReplyCast:'st_profile:fixture', fuzzyTimePlace:'st_profile:fixture'},
  }};
  let semanticSends = 0, positionSends = 0;
  const ctx = {
    ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'fixture'}]},
    chatId:'round59a-a', chat:[{is_user:true, mes:'明天在车站见。'},{is_user:false, mes:'候选一', swipe_id:0, swipes:['候选一']}],
    eventTypes:{MESSAGE_SENT:'MESSAGE_SENT', GENERATE_AFTER_DATA:'GENERATE_AFTER_DATA'},
    eventSource:{on:(name, fn) => events.set(name,fn), removeListener:name => events.delete(name)},
    macros:{register(name, def){macros.set(name, def.handler);}, registry:{unregisterMacro(){}}}, powerUserSettings:{experimental_macro_engine:true},
  };
  const events = new Map(), macros = new Map();
  const store = {read:()=>state};
  const getContext = () => ctx;
  const semantic = createPreSendFastSemanticController({document:null,getContext,
    customSender:() => {semanticSends++; return {content:'=== FAST_SEMANTIC ===\n=== END ==='};}});
  const position = createSubApiCastExtractor({getContext,getStore:()=>store,
    customSender:() => {positionSends++; return {content:'<ljworld_cast>\n小森葵 | 在场 | 在车站等车\n</ljworld_cast>'};}});
  const session = createSession({context:getContext,store,engine,
    preSendHook: opts=>semantic.runPreSend(opts),
    onChange:({type})=>{ if (type === 'user-message-sent') position.markPendingSwipesSkippedOnNextSend(); },
  });
  await session.start();
  try {
    for (const kind of ['swipe','swipe','regenerate']) {
      await events.get('GENERATION_AFTER_COMMANDS')(kind,{},false);
      assert.equal((await position.onGenerationEnded({ replyTarget:landedReply(ctx),requestType:kind})).status, 'pending_swipe_confirm');
      assert.equal(position.getSwipeConfirmState(1), 'pending');
    }
    assert.deepEqual([semanticSends,positionSends],[0,0]);
    await events.get('GENERATION_AFTER_COMMANDS')('normal',{},true);
    await events.get('MESSAGE_SENT')(0);
    await events.get('GENERATION_AFTER_COMMANDS')('normal',{},false);
    await events.get('MESSAGE_SENT')(0);
    assert.equal(position.getSwipeConfirmState(1),'pending');
    assert.deepEqual([semanticSends,positionSends],[0,0]);
    assert.equal((await position.confirmSwipeFloor(1)).status, 'updated');
    assert.deepEqual([semanticSends,positionSends],[0,1]);
    assert.match(ctx.chat[1].swipes[0], /小森葵/);
    ctx.chat[1].mes = '候选二<time_loc>Location：车站</time_loc>';
    ctx.chat[1].swipe_id = 1;
    ctx.chat[1].swipes.push(ctx.chat[1].mes);
    await position.onGenerationEnded({ replyTarget:landedReply(ctx),requestType:'swipe'});
    await events.get('GENERATION_AFTER_COMMANDS')('normal',{automatic_trigger:true},false);
    ctx.chat.push({is_user:true,mes:'自动发出的测试文字'});
    await events.get('MESSAGE_SENT')(2);
    assert.equal(position.getSwipeConfirmState(1), 'pending');
    await events.get('GENERATION_AFTER_COMMANDS')('normal',{},false);
    ctx.chat.push({is_user:true,mes:'明天去车站'});
    await events.get('MESSAGE_SENT')(3);
    await events.get('MESSAGE_SENT')(3);
    assert.equal(semanticSends, 0, '确认用户楼后仍应等到最终正文请求');
    await events.get('GENERATE_AFTER_DATA')({prompt:macros.get(engine.data.macroName)()},false);
    assert.equal(position.getSwipeConfirmState(1), 'skipped');
    assert.deepEqual([semanticSends,positionSends],[1,1]);
  } finally {
    session.stop(); semantic.destroy(); position.destroy();
  }
});

test('最近32条按聊天、楼层、预设和原文区分；继续生成从助手尾楼回找，刷新后不补调', async () => {
  let calls = 0;
  const ctx = {chatId:'A',ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'f1'},{id:'f2'}]}};
  const settings = {preSendFastSemanticEnabled:true,subApiBindings:{fuzzyTimePlace:'st_profile:f1'}};
  const make = () => createPreSendFastSemanticController({document:null,getContext:()=>ctx,
    customSender:() => {calls++; return {content:'=== FAST_SEMANTIC ===\n折算天气: 晴\n=== END ==='};}});
  let controller = make();
  const history = [{role:'user',content:'开始'}, {role:'assistant',content:'<time_loc>Time：16:00</time_loc>'}];
  const run = (kind, text, opts={}) => controller.runPreSend({
    requestType:kind,userMessageConfirmed:kind === 'normal',settings,
    chat:[...history,{is_user:true,mes:text},...(kind === 'continue' ? [{is_user:false,mes:'助手尾楼'}] : [])],...opts,
  });
  for (let i=0; i<32; i++) assert.equal((await run('normal','明天 '+i)).status,'applied');
  assert.equal((await run('continue','明天 0')).cached,true);
  assert.equal((await run('normal','明天 32')).status,'applied');
  assert.equal((await run('regenerate','明天 1')).status,'cache_miss');
  const result = await run('continue','明天 0');
  assert.equal(result.cached,true);
  assert.match(result.augmentedChat.at(-2).mes,/Weather：晴/);
  assert.equal(result.augmentedChat.at(-1),null,'继续生成的背景副本不读取没有时空栏的助手正文');
  assert.equal((await run('swipe','明天 0 ')).status,'cache_miss');
  ctx.chatId='B';
  assert.equal((await run('regenerate','明天 0')).status,'cache_miss');
  ctx.chatId='A';
  assert.equal((await run('swipe','明天 0',{chat:[...history, {}, {is_user:true,mes:'明天 0'}]})).status,'cache_miss');
  settings.subApiBindings.fuzzyTimePlace='st_profile:f2';
  assert.equal((await run('swipe','明天 0')).status,'cache_miss');
  controller.destroy();
  controller = make();
  settings.subApiBindings.fuzzyTimePlace='st_profile:f1';
  assert.equal((await run('swipe','明天 0')).status,'cache_miss');
  assert.equal(calls,33);
  controller.destroy();
});

test('群聊仅在删完原整批回帖后直接打开 normal 成员批次时认作重生成', () => {
  const tracker = createGroupRerollTracker();
  const ctx = {groupId:'G',chatId:'A',chat:[]};
  function reset(n) {
    ctx.chat = [{is_user:true},{is_user:false, extra:{gen_id:71}},
      ...Array.from({length:n},()=>({is_user:false, extra:{gen_id:72}}))];
    tracker.finish(ctx);
  }
  function del() { ctx.chat.pop(); tracker.deleted(ctx,ctx.chat.length); }
  function begin(type='normal') {tracker.begin(ctx,{selected_group:'G',type});}
  for (const n of [1,3]) {
    reset(n);
    for (let i=0;i<n;i++) del();
    begin();
    assert.equal(tracker.generation(ctx,'normal',{}),'regenerate');
    assert.equal(tracker.generation(ctx,'normal',{}),'regenerate');
    assert.equal(tracker.generation(ctx,'normal',{force_chid:0}),'normal');
    assert.equal(tracker.generation(ctx,'normal',{automatic_trigger:true}),'normal');
  }
  reset(2); del(); begin();
  assert.equal(tracker.generation(ctx,'normal',{}),'normal');
  reset(1); del(); tracker.generation(ctx,'normal',{force_chid:0}); begin();
  assert.equal(tracker.generation(ctx,'normal',{force_chid:0}),'normal');
  reset(1); del(); begin('auto');
  assert.equal(tracker.generation(ctx,'normal',{automatic_trigger:true}),'normal');
  reset(1); del(); ctx.chatId='B'; begin();
  assert.equal(tracker.generation(ctx,'normal',{}),'normal');
  reset(2); tracker.generation(ctx,'normal',{}); begin();
  assert.equal(tracker.generation(ctx,'normal',{}),'normal');
  assert.equal(tracker.generation(ctx,'normal',{}),'normal');
});
