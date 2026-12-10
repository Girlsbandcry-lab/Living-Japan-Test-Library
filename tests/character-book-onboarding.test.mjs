import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { createCharacterBookOnboarding } from '../src/character-book-onboarding.js';
import { companionSetupKey } from '../src/companion-worldbook.js';

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function fixture(overrides = {}) {
  const context = { characters: [{avatar: 'a.png'}, {avatar: 'b.png'}], characterId: 0, groupId: '' };
  const state = { firstVisit: false, ready: false, tourOpen: false, legacyGlobalBooks: [] };
  const reads = [], dialogs = [];
  const getKey = () => companionSetupKey(context);
  const inspect = async () => {
    const setup = {
      key: getKey(), cardId: context.characterId, groupId: context.groupId,
      canWrite: true, ready: state.ready, legacyGlobalBooks: [...state.legacyGlobalBooks],
      bookName: '角色书', members: [], books: ['角色书'],
    };
    reads.push(setup);
    return overrides.read ? overrides.read(setup) : setup;
  };
  const show = async (setup, signal) => {
    dialogs.push({key: setup.key, signal});
    return overrides.show ? overrides.show(setup, signal) : null;
  };
  const onboarding = createCharacterBookOnboarding({
    getKey, inspect, show, isFirstVisit: () => state.firstVisit,
    markVisited: () => { state.firstVisit = false; }, tourIsOpen: () => state.tourOpen,
  });
  return { ...onboarding, context, state, reads, dialogs };
}

test('同群轮流发言和同时打开工作区只弹一次角色书配置', async () => {
  const close = deferred();
  const f = fixture({show: () => close.promise});
  f.context.groupId = '9';
  const first = f.check();
  f.context.characterId = 1;
  const speakerChanged = f.check();
  await nextTurn();
  assert.deepEqual(f.dialogs.map(d => d.key), ['group:9']);
  close.resolve(null);
  await Promise.all([first, speakerChanged]);
  await f.check();
  assert.equal(f.dialogs.length, 1);
});

test('取消只影响本次停留，重进未就绪的角色卡仍可配置', async () => {
  const f = fixture();
  await f.check();
  await f.check();
  f.state.ready = true;
  f.context.characterId = 1;
  await f.check();
  f.state.ready = false;
  f.context.characterId = 0;
  await f.check();
  assert.deepEqual(f.dialogs.map(d => d.key), ['card:a.png', 'card:a.png']);
});

test('第一次打开已就绪单卡也提供选择，日后可从常用设置手动重开', async () => {
  const f = fixture();
  f.state.firstVisit = true;
  f.state.ready = true;
  await f.check();
  assert.equal(f.state.firstVisit, false);
  f.context.characterId = 1;
  await f.check();
  assert.deepEqual(f.dialogs.map(d => d.key), ['card:a.png']);
  await f.check(true);
  assert.deepEqual(f.dialogs.map(d => d.key), ['card:a.png', 'card:b.png']);
});

test('已就绪群聊安静进入，首次升级遇到旧全局勾选仍可迁移', async () => {
  for (const legacyGlobalBooks of [[], ['旧配套世界书']]) {
    const f = fixture();
    f.state.firstVisit = true;
    f.state.ready = true;
    f.context.groupId = '42';
    f.state.legacyGlobalBooks = legacyGlobalBooks;
    await f.check();
    await f.check();
    assert.equal(f.dialogs.length, legacyGlobalBooks.length);
  }
});

test('慢读取在切卡后返回时，仅新卡可以打开配置', async () => {
  const pending = deferred();
  const f = fixture({read: async setup => {
    if (setup.key === 'card:a.png') await pending.promise;
    return setup;
  }});
  const oldCard = f.check();
  await nextTurn();
  assert.equal(f.reads.length, 1);
  f.context.characterId = 1;
  const newCard = f.check();
  pending.resolve();
  await Promise.all([oldCard, newCard]);
  assert.deepEqual(f.dialogs.map(d => d.key), ['card:b.png']);
});

test('切卡和销毁工作区都会关闭对应的配置弹窗', async () => {
  const f = fixture({show: (_setup, signal) => new Promise(resolve => {
    signal.addEventListener('abort', () => resolve(null), {once:true});
  })});
  const oldCard = f.check();
  await nextTurn();
  f.context.characterId = 1;
  const currentCard = f.check();
  await nextTurn();
  assert.deepEqual(f.dialogs.map(d => d.key), ['card:a.png', 'card:b.png']);
  assert.equal(f.dialogs[0].signal.aborted, true);
  assert.equal(f.dialogs[1].signal.aborted, false);
  f.destroy();
  await Promise.all([oldCard, currentCard]);
  assert.equal(f.dialogs[1].signal.aborted, true);
});

test('导览占用期间不叠窗，关闭后重新检查当前角色', async () => {
  const f = fixture();
  f.state.tourOpen = true;
  await f.check();
  f.context.characterId = 1;
  await f.check();
  assert.equal(f.dialogs.length, 0);
  f.state.tourOpen = false;
  await f.check();
  assert.deepEqual(f.dialogs.map(d => d.key), ['card:b.png']);
});
