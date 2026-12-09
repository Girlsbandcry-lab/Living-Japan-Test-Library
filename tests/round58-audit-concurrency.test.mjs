import { landedReply } from './helpers/landed-reply.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

import { sendSubApiRequest } from '../src/sub-api-client.js';
import { createSubApiCastExtractor } from '../src/cast-sub-api-runtime.js';

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

const castReply = { content: '<ljworld_cast>\n小森葵 | 在场 | 在书架旁\n</ljworld_cast>\n=== END ===' };

function heldSender() {
  const started = deferred(), result = deferred();
  return {
    started: started.promise,
    sender() { started.resolve(); return result.promise; },
    finish() { result.resolve(castReply); },
  };
}

function sendWithContext(context, call, signal) {
  return sendSubApiRequest({
    context, signal, customSender: call.sender,
    messages: [{ role: 'user', content: '核对角色' }],
  });
}

test('两份酒馆上下文并发，各自结束时立即还原标记', async () => {
  const a = {}, b = {}, first = heldSender(), second = heldSender();
  const one = sendWithContext(a, first), two = sendWithContext(b, second);
  await Promise.all([first.started, second.started]);
  assert.equal(a.__ljSubApiSkipExternalHooks.skip_database, true);
  assert.equal(b.__ljSubApiSkipExternalHooks.skip_database, true);
  first.finish(); await one;
  assert.equal(Object.hasOwn(a, '__ljSubApiSkipExternalHooks'), false);
  assert.equal(b.__ljSubApiSkipExternalHooks.skip_database, true);
  assert.equal(globalThis.__LJ_SUB_API_SKIP_HOOKS__, true);
  second.finish(); await two;
  assert.equal(Object.hasOwn(b, '__ljSubApiSkipExternalHooks'), false);
  assert.equal(Object.hasOwn(globalThis, '__LJ_SUB_API_SKIP_HOOKS__'), false);
});

test('共享酒馆上下文的一次中止只释放本次标记，最后一次完成后还原原属性', async () => {
  const context = {}, prior = {source: 'existing'};
  Object.defineProperty(context, '__ljSubApiSkipExternalHooks', {
    configurable: true, writable: true, enumerable: false, value: prior,
  });
  const original = Object.getOwnPropertyDescriptor(context, '__ljSubApiSkipExternalHooks');
  const first = heldSender(), second = heldSender(), abort = new AbortController();
  const one = sendWithContext(context, first, abort.signal), two = sendWithContext(context, second);
  await Promise.all([first.started, second.started]);
  abort.abort();
  assert.equal(context.__ljSubApiSkipExternalHooks.skip_database, true);
  assert.equal(globalThis.__LJ_SUB_API_SKIP_HOOKS__, true);
  second.finish(); await two;
  assert.deepEqual(Object.getOwnPropertyDescriptor(context, '__ljSubApiSkipExternalHooks'), original);
  assert.equal(Object.hasOwn(globalThis, '__LJ_SUB_API_SKIP_HOOKS__'), false);
  first.finish(); await Promise.allSettled([one]);
  assert.deepEqual(Object.getOwnPropertyDescriptor(context, '__ljSubApiSkipExternalHooks'), original);
});

function makeChat(chatId, text = '站在书架旁。') {
  return {
    chatId,
    ConnectionManagerRequestService: { getSupportedProfiles: () => [{ id: 'fixture' }] },
    chat: [{ is_user: false, mes: text, swipe_id: 1, swipes: ['上一版正文', text], extra: { display_text: text } }],
    async saveChat() {},
  };
}

function castHarness(context) {
  const records = [];
  const settings = {
    masterEnabled: true, castTrackingEnabled: true, castSourceMode: 'sub_api',
    subApiBindings: { postReplyCast: 'st_profile:fixture' },
  };
  const extractor = createSubApiCastExtractor({
    getContext: context,
    getStore: () => ({ read: () => ({ livingJapanSettings: settings }) }),
    tracker: { recordSubApiFloorCast: (...record) => records.push(record) },
    customSender: () => castReply,
  });
  return { extractor, records };
}

test('只跳过当前聊天的右滑待确认，另一聊天可继续确认', async () => {
  const a = makeChat('chat-a'), b = makeChat('chat-b');
  let current = a;
  const { extractor, records } = castHarness(() => current);
  await extractor.onGenerationEnded({ replyTarget:landedReply(current), requestType: 'swipe' });
  current = b;
  await extractor.onGenerationEnded({ replyTarget:landedReply(current), requestType: 'swipe' });
  assert.equal(extractor.markPendingSwipesSkippedOnNextSend(), true);
  assert.equal(extractor.getSwipeConfirmState(0), 'skipped');
  current = a;
  assert.equal(extractor.getSwipeConfirmState(0), 'pending');
  assert.equal((await extractor.confirmSwipeFloor(0)).status, 'updated');
  assert.equal(records.length, 1);
  assert.equal(records[0][2].chatId, a.chatId);
  assert.equal(b.chat[0].swipes[1], '站在书架旁。');
});

test('同分支等长中段改文后，旧请求不覆盖正文并释放待确认', async () => {
  const before = '首'.repeat(110) + '甲' + '尾'.repeat(110);
  const after = before.replace('甲', '乙');
  const ctx = makeChat('edited', before), msg = ctx.chat[0];
  const { extractor, records } = castHarness(() => ctx);
  const call = heldSender();
  const attempt = extractor.confirmSwipeFloor(0, call.sender);
  await call.started;
  msg.mes = msg.swipes[1] = after;
  call.finish();
  assert.equal((await attempt).status, 'stale_floor');
  assert.equal(msg.mes, after);
  assert.equal(msg.swipes[1], after);
  assert.equal(records.length, 0);
  assert.equal(extractor.getSwipeConfirmState(0), 'pending');
});

test('明确保存失败恢复原正文、当前分支与显示文字，可重新确认', async () => {
  const ctx = makeChat('save-retry');
  const { extractor, records } = castHarness(() => ctx);
  const original = structuredClone(ctx.chat[0]);
  ctx.saveChat = async () => { throw Error('保存被拒绝'); };
  const first = await extractor.confirmSwipeFloor(0);
  assert.equal(first.status, 'fallback');
  assert.match(first.error, /保存被拒绝/);
  assert.deepEqual(ctx.chat[0], original);
  assert.equal(records.length, 0);
  assert.equal(extractor.getSwipeConfirmState(0), 'pending');
  ctx.saveChat = async () => {};
  assert.equal((await extractor.confirmSwipeFloor(0)).status, 'updated');
  assert.equal(records.length, 1);
  assert.equal(extractor.getSwipeConfirmState(0), 'none');
  assert.equal(ctx.chat[0].swipes[0], original.swipes[0]);
  assert.equal(ctx.chat[0].mes, ctx.chat[0].swipes[1]);
  assert.equal(ctx.chat[0].extra.display_text, ctx.chat[0].mes);
});

test('取消后同键重试，旧请求晚到不会释放或写入新请求', async () => {
  const ctx = makeChat('retry-in-flight'), { extractor, records } = castHarness(() => ctx);
  const first = heldSender(), second = heldSender();
  const one = extractor.confirmSwipeFloor(0, first.sender);
  await first.started;
  extractor.cancelActive();
  const two = extractor.confirmSwipeFloor(0, second.sender);
  await second.started;
  first.finish();
  assert.equal((await one).status, 'aborted');
  assert.equal(extractor.getSwipeConfirmState(0), 'generating');
  assert.equal(records.length, 0);
  second.finish();
  assert.equal((await two).status, 'updated');
  assert.equal(records.length, 1);
});

test('同聊天同楼同分支连续确认，共用正在处理的副接口请求', async () => {
  const ctx = makeChat('duplicate-click'), { extractor, records } = castHarness(() => ctx);
  const response = heldSender();
  let sends = 0;
  const sender = () => { sends++; return response.sender(); };
  const one = extractor.confirmSwipeFloor(0, sender);
  await response.started;
  const two = extractor.confirmSwipeFloor(0, sender);
  response.finish();
  const outcomes = await Promise.all([one, two]);
  assert.equal(sends, 1);
  assert.deepEqual(outcomes.map(result => result.status), ['updated', 'updated']);
  assert.equal(records.length, 1);
});
