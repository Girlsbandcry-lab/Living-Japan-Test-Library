import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createBaselineEngine } from '../src/baseline.js';
import { createSession } from '../src/session.js';
import { createUserStore } from '../src/storage.js';
import { runLayoutCheck, systemBrowser } from './helpers/browser-layouts.mjs';

const runtimeJson = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url), 'utf8'));

function createMemoryTransport(initial = null) {
  let disk = initial ? JSON.parse(JSON.stringify(initial)) : null;
  return {
    filename: 'living-japan-user-japan.json',
    async read() {
      return disk ? JSON.parse(JSON.stringify(disk)) : null;
    },
    async write(value) {
      disk = JSON.parse(JSON.stringify(value));
      return { path: '/user/files/living-japan-user-japan.json' };
    },
    peekDisk: () => (disk ? JSON.parse(JSON.stringify(disk)) : null),
  };
}

test('外围提示词覆写恢复内置默认与删除自建派生档后，落盘与重开页面均不复活，且个人备份完整往返', async () => {
  const library = {
    categories: { cafe: { id: 'cafe', name: '咖啡馆', layer: 'IN', activationKeywords: ['街角咖啡馆'] } },
    regions: {},
    fragments: { cafe: { id: 'cafe', categoryId: 'cafe', regionId: '@any', title: '街角咖啡馆', body: '木门后飘着深烘豆香。' } },
  };
  const makeSession = async transport => {
    const engine = createBaselineEngine(runtimeJson, { materialLibrary: library });
    const store = createUserStore({ transport, boardId: 'japan', mapId: 'japan' });
    await store.load();
    const session = createSession({
      engine,
      store,
      context: () => ({ chat: [{ is_user: true, mes: '今天走进街角咖啡馆。' }] }),
    });
    await session.start();
    return { engine, store, session };
  };

  const transport = createMemoryTransport();
  let env = await makeSession(transport);

  // 1. Save custom override on built-in 'detailed'
  await env.session.runtime.saveSettings({
    ...(await env.session.runtime.readSettings()),
    wrapperMode: 'detailed',
    wrappers: {
      detailed: { label: '电影细写', top: '【前导覆写】慢镜头写光影。', bottom: '【收尾覆写】不要催促转场。' },
    },
  });
  let preview = await env.session.preview();
  assert.ok(preview.prompt.includes('【前导覆写】慢镜头写光影。'));
  assert.ok(preview.prompt.includes('【收尾覆写】不要催促转场。'));
  assert.equal(transport.peekDisk().livingJapanSettings.wrappers.detailed.label, '电影细写');

  // 2. Restore built-in default -> delete wrappers.detailed -> reload store & session -> must NOT resurrect
  const withoutDetailed = await env.session.runtime.readSettings();
  delete withoutDetailed.wrappers;
  await env.session.runtime.saveSettings(withoutDetailed);
  assert.equal(transport.peekDisk().livingJapanSettings.wrappers, undefined);

  env = await makeSession(transport);
  preview = await env.session.preview();
  assert.ok(preview.prompt.includes(runtimeJson.wrappers.detailed.top));
  assert.ok(!preview.prompt.includes('【前导覆写】'));
  assert.equal((await env.session.runtime.readSettings()).wrappers, undefined);

  // 3. Create custom derived profile ('custom_1') -> switch -> backup export/import -> delete -> reload -> must NOT resurrect
  await env.session.runtime.saveSettings({
    ...(await env.session.runtime.readSettings()),
    wrapperMode: 'custom_1',
    wrapperProfiles: [
      { id: 'custom_1', label: '纪实白描', top: '【自建前导】用克制白描记录现场。', bottom: '【自建收尾】不抒情拔高。', derivedFrom: 'brief' },
    ],
  });
  preview = await env.session.preview();
  assert.ok(preview.prompt.includes('【自建前导】用克制白描记录现场。'));
  assert.ok(preview.prompt.includes('【自建收尾】不抒情拔高。'));

  const backupJson = env.store.exportBackup();
  const freshTransport = createMemoryTransport();
  const freshEnv = await makeSession(freshTransport);
  const importPreview = freshEnv.store.importBackup(backupJson);
  await freshEnv.store.applyImport(importPreview);
  await freshEnv.session.refresh();
  assert.equal((await freshEnv.session.runtime.readSettings()).wrapperMode, 'custom_1');
  assert.equal((await freshEnv.session.runtime.readSettings()).wrapperProfiles?.[0]?.label, '纪实白描');

  // Delete custom_1 and fall back to derivedFrom ('brief')
  const afterDelete = await env.session.runtime.readSettings();
  delete afterDelete.wrapperProfiles;
  afterDelete.wrapperMode = 'brief';
  await env.session.runtime.saveSettings(afterDelete);
  assert.equal(transport.peekDisk().livingJapanSettings.wrapperProfiles, undefined);
  assert.equal(transport.peekDisk().livingJapanSettings.wrapperMode, 'brief');

  env = await makeSession(transport);
  assert.equal((await env.session.runtime.readSettings()).wrapperProfiles, undefined);
  assert.equal((await env.session.runtime.readSettings()).wrapperMode, 'brief');
  preview = await env.session.preview();
  assert.ok(preview.prompt.includes(runtimeJson.wrappers.brief.top));
});

test('三端日夜常用设置外围提示词支持秒切、展开编辑、另存新档位、恢复默认并与快捷菜单同步，读取设置旧下拉已收口', systemBrowser, async t => {
  const layouts = ['desktop', 'portrait', 'mobile'];
  const imports = `
    import { createBaselineEngine } from '/src/baseline.js';
    import { createSession } from '/src/session.js';
    import { createUserStore } from '/src/storage.js';
    import { mountQuickControls } from '/src/quick-controls.js';
    import { mountSettings } from '/ui/settings.js';
  `;
  const results = await runLayoutCheck(t, layouts, imports, async () => {
    const check = (ok, msg) => { if (!ok) throw new Error(msg); };
    const layout = new URLSearchParams(location.search).get('layout');
    const desktop = layout === 'desktop';
    document.body.dataset.layout = layout;
    const parent = document.querySelector(desktop ? '#ljSettingsPage' : '[data-page-root=settings]');
    parent.hidden = false;
    parent.style.display = 'block';

    const runtime = await fetch('/fixture/runtime.json').then(r => r.json());
    let disk = null;
    const transport = {
      filename: 'living-japan-user-japan.json',
      async read() { return disk ? structuredClone(disk) : null; },
      async write(v) { disk = structuredClone(v); return { path: '/user/files/living-japan-user-japan.json' }; },
    };
    const engine = createBaselineEngine(runtime);
    const store = createUserStore({ transport, boardId: 'japan', mapId: 'japan' });
    await store.load();
    const session = createSession({ engine, store, context: () => ({ chat: [] }) });
    await session.start();

    const quickHost = document.createElement('div');
    document.body.append(quickHost);
    const quick = mountQuickControls(quickHost, { store, normalizeSettings: raw => engine.normalizeSettings(raw) });
    quick.setWrapperChoices(runtime.wrappers, 'background');

    const ui = {
      layout,
      esc: s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
      engine,
      notify() {},
      ask: async () => 'save',
      bridge: {
        store,
        session: { refresh: () => session.refresh(), runtime: session.runtime },
        catalog: { get: () => null },
        subscribe: fn => store.subscribe(() => fn()),
      },
    };
    const mod = mountSettings(ui);

    // 1. Default collapsed, placed right after masterEnabled
    for (const theme of ['day', 'night']) {
      document.body.dataset.theme = theme;
      const master = document.querySelector('[data-settings-common="masterEnabled"]');
      const select = document.querySelector('select[data-settings-common="wrapperMode"]');
      const editBtn = document.querySelector('[data-settings-action="toggle-wrapper-edit"]');
      check(master && select && editBtn, 'missing wrapper controls in ' + layout);
      check(!document.querySelector('[data-wrapper-editor]'), 'wrapper editor must be collapsed by default');
      const mRect = master.getBoundingClientRect(), sRect = select.getBoundingClientRect(), eRect = editBtn.getBoundingClientRect();
      check(sRect.top > mRect.top && eRect.width > 0, 'wrapper row must be below masterEnabled');
    }

    // 2. Open Reading tab -> confirm legacy [data-settings-reading="wrapperMode"] is completely gone
    await mod.openTab('reading');
    check(!document.querySelector('[data-settings-reading="wrapperMode"]'), 'legacy reading wrapperMode select must be removed');
    await mod.openTab('common');

    const wait = async (fn, why) => {
      for (let i = 0; i < 60; i++) {
        if (fn()) return;
        await new Promise(r => setTimeout(r, 15));
      }
      throw new Error('Timeout waiting for: ' + why);
    };

    // 3. Expand editor, edit built-in 'standard', save, then restore default
    const select = document.querySelector('select[data-settings-common="wrapperMode"]');
    select.value = 'standard';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(() => quickHost.querySelector('[data-wrapper-mode="standard"]')?.getAttribute('aria-checked') === 'true', 'quick menu synced to standard');

    document.querySelector('[data-settings-action="toggle-wrapper-edit"]').click();
    const topField = document.querySelector('[data-wrapper-field="top"]');
    check(topField && topField.value === runtime.wrappers.standard.top, 'expanded editor loaded standard top');
    topField.value = '自定义标准前导语';
    topField.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-settings-action="wrapper-save"]').click();
    await wait(() => disk?.livingJapanSettings?.wrappers?.standard?.top === '自定义标准前导语', 'saved override');

    document.querySelector('[data-settings-action="wrapper-restore"]').click();
    await wait(() => disk?.livingJapanSettings?.wrappers === undefined, 'restored built-in default and removed override key from disk');
    check(document.querySelector('[data-wrapper-field="top"]').value === runtime.wrappers.standard.top, 'editor reverted to built-in copy');

    // 4. Save As new derived profile, verify quick menu sync, then delete derived profile
    const labelField = document.querySelector('[data-wrapper-field="label"]');
    labelField.value = '慢热散文';
    labelField.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-settings-action="wrapper-save-as"]').click();
    await wait(() => String(store.read().livingJapanSettings.wrapperMode || '').startsWith('custom_'), 'switched to custom derived profile');
    const customId = store.read().livingJapanSettings.wrapperMode;
    check(quickHost.querySelector(`[data-wrapper-mode="${customId}"]`)?.getAttribute('aria-checked') === 'true', 'quick menu synced to custom profile');

    document.querySelector('[data-settings-action="wrapper-delete"]').click();
    await wait(() => disk?.livingJapanSettings?.wrapperProfiles === undefined, 'deleted custom profile from disk');
    check(store.read().livingJapanSettings.wrapperMode === 'standard', 'fell back to derivedFrom mode');

    quick.destroy();
    mod.destroy();
  }, { '/fixture/runtime.json': runtimeJson });
  assert.deepEqual(results, ['ok', 'ok', 'ok']);
});
