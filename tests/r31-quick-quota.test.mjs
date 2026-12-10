import test from 'node:test';
import assert from 'node:assert/strict';
import { runLayoutCheck, systemBrowser } from './helpers/browser-layouts.mjs';
import { quickScenePatch } from '../src/quick-controls.js';
import { configuredQuota, editQuotaProfile, normalizePeerScenes } from '../src/peer-quota-profiles.js';
import { quotaGroupControls, quotaSceneControls } from '../ui/peer-quota-controls.js';

const category = 'in.dining.noodles';
const daily = { ...normalizePeerScenes({}), peerPlaceQuotas: { [category]: 4 }, peerUniformQuota: 7 };
test('quick controls restore both scenes’ adjustments and include the open settings draft', () => {
  const switchTo = (current, id, edits) => ({
    ...current, ...quickScenePatch(current, id, scene => {
      assert.equal(scene, current.peerQuotaScene);
      return edits;
    }),
  });
  const custom = editQuotaProfile(daily, 'create', 'personal:studio', '我的采访单');
  const first = switchTo(custom, 'daily', { [category]: 11 });
  assert.equal(first.peerPlaceQuotas[category], 4);
  const second = switchTo(first, 'personal:studio', { [category]: 9 });
  assert.equal(second.peerPlaceQuotas[category], 11);
  assert.equal(second.peerSceneOverrides.daily[category], 9);
  assert.equal(second.peerUniformQuota, 7);
  const renamed = editQuotaProfile(second, 'rename', 'personal:studio', '夜景采访');
  assert.equal(switchTo(renamed, 'daily').peerQuotaProfiles[0].name, '夜景采访');
  const deleted = editQuotaProfile(renamed, 'delete', 'personal:studio');
  assert.equal(deleted.peerQuotaScene, 'daily');
  assert.deepEqual(quickScenePatch(deleted, 'personal:studio'), {});
});

test('自动档按日常数值手动锁定细类后仍能恢复默认，切到手动档保留这项修改',()=>{
  const auto={...daily,...quickScenePatch(daily,'auto')};
  const amount=configuredQuota(auto, category);
  const selected={...auto,peerPlaceQuotas:{[category]:amount}};
  assert.match(quotaSceneControls(selected,String),/value="auto" selected>自动随剧情切换（轻语义辅助）/);
  assert.match(quotaGroupControls({id:'sample',categoryIds:[category]},selected,String),/data-quota-restore="sample"/);
  const manual={...selected,...quickScenePatch(selected,'school')};
  assert.equal(manual.peerSceneOverrides.auto[category],amount);
  assert.equal(quickScenePatch(manual,'auto').peerPlaceQuotas[category],amount);
});

test('a legacy save without an explicit scene keeps its manual daily quota after switching', () => {
  const first = quickScenePatch({ peerPlaceQuotas: { [category]: 12 } }, 'night');
  assert.deepEqual(first.peerSceneOverrides.daily, { [category]: 12 });
  assert.deepEqual(quickScenePatch(first, 'daily').peerPlaceQuotas, { [category]: 12 });
});

test('host and panel controls follow the stored wrapper, automatic and manual scenes, and edits to personal profiles', systemBrowser, async t => {
  const imports = `
    import { mountQuickControls } from '/src/quick-controls.js';
    import { editQuotaProfile, normalizePeerScenes } from '/src/peer-quota-profiles.js';
  `;
  const results = await runLayoutCheck(t, ['desktop'], imports, async function () {
    const check = (ok, text) => { if (!ok) throw Error(text); };
    // The browser fixture drives real controls using a synchronous, in-memory storage boundary.
    // Persistence through the host's file transport is exercised by the 8964 send test.
    let file = { livingJapanSettings: {} };
    const listeners = new Set();
    const store = {
      read: () => structuredClone(file),
      update(change) {
        const draft = structuredClone(file);
        file = change(draft) || draft;
        for (const listener of listeners) listener(file);
        return Promise.resolve();
      },
      subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    };
    const host = document.createElement('div'), panel = document.createElement('div');
    document.body.append(host, panel);
    let closed = 0;
    const launcher = mountQuickControls(host, { store, host: {
      getMode: () => 'author', setMode() {}, openPanel() {},
    } });
    const header = mountQuickControls(panel, { store, onClose: () => { closed++; } });
    check(host.querySelectorAll('[data-interface-mode]').length === 2 && host.querySelector('.lj-entry-open-panel'), 'host shortcuts');
    check(!panel.querySelector('[data-interface-mode],.lj-entry-open-panel'), 'panel has repeated host controls');
    const both = [host, panel];
    const savedClick = async row => {
      row.click();
      await Promise.resolve();
    };
    for (const row of host.querySelectorAll('[data-wrapper-mode]')) {
      if (row.dataset.wrapperMode !== 'background') await savedClick(row);
      for (const el of both) check(el.querySelector('[data-wrapper-mode][aria-checked=true]').dataset.wrapperMode === row.dataset.wrapperMode, 'wrapper sync');
    }
    const guided = panel.querySelector('[data-wrapper-mode=guided]');
    guided.focus();
    guided.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowRight', bubbles:true, cancelable:true}));
    check(document.activeElement.dataset.wrapperMode === 'background' && file.livingJapanSettings.wrapperMode === 'guided', 'arrow moves focus only');
    await savedClick(document.activeElement);
    for (const el of both) check(el.querySelector('[data-wrapper-mode=background]').getAttribute('aria-checked') === 'true', 'panel to host');
    const select = el => el.querySelector('select[aria-label="周边倾向"]');
    for (const el of both) {
      const auto = select(el).querySelector('option[value="auto"]');
      check(auto?.textContent === '自动随剧情切换（轻语义辅助）' && auto.closest('optgroup').label === '内置场景','automatic scene available');
    }
    select(host).value = 'auto';
    select(host).dispatchEvent(new Event('change',{bubbles:true}));
    await Promise.resolve();
    for (const el of both) check(select(el).value === 'auto','both menus retain automatic mode');
    select(panel).value = 'daily';
    select(panel).dispatchEvent(new Event('change',{bubbles:true}));
    await Promise.resolve();
    const editProfile = async (action, name) => store.update(draft => {
      const raw = draft.livingJapanSettings || {};
      draft.livingJapanSettings = editQuotaProfile({...raw, ...normalizePeerScenes(raw)}, action, 'test-route', name);
    });
    await editProfile('create', '试走路线');
    for (const el of both) check(select(el).selectedOptions[0].textContent === '试走路线' && select(el).querySelectorAll('optgroup')[1].label === '个人方案', 'create profile');
    await editProfile('rename', '雨天路线');
    for (const el of both) check(select(el).selectedOptions[0].textContent === '雨天路线', 'rename profile');
    await store.update(draft => { draft.livingJapanSettings.peerPlaceQuotas = { 'in.dining.noodles': 12 }; });
    for (const el of both) check(!el.querySelector('.lj-entry-scene-dot').hidden, 'quota adjustment dot');
    await editProfile('delete');
    for (const el of both) check(select(el).querySelectorAll('optgroup').length === 1 && select(el).value === 'daily' && el.querySelector('.lj-entry-scene-dot').hidden, 'delete profile');
    select(panel).dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}));
    check(closed === 1, 'escape did not dismiss');
    header.destroy();
    launcher.destroy();
  });
  assert.deepEqual(results, ['ok']);
});

test('rapid clicks while the host is still saving keep the last choice and each scene’s quota', systemBrowser, async t => {
  const imports = "import { mountQuickControls } from '/src/quick-controls.js';";
  const results = await runLayoutCheck(t, ['desktop'], imports, async function () {
    const category = 'in.dining.noodles';
    let data = { livingJapanSettings: { peerQuotaScene: 'daily', peerPlaceQuotas: { [category]: 8 },
      peerSceneOverrides: { night: { [category]: 12 } } } };
    const writes = [], listeners = new Set();
    const store = {
      read: () => structuredClone(data),
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      update(change) { return new Promise(resolve => writes.push(() => {
        const draft = structuredClone(data);
        data = change(draft) || draft;
        for (const listener of listeners) listener(data);
        resolve();
      })); },
    };
    const panel = document.createElement('section');
    document.body.append(panel);
    const controls = mountQuickControls(panel, { store, getQuotaDrafts: id => id === 'daily' ? { [category]: 17 } : undefined });
    const click = id => panel.querySelector('[data-wrapper-mode=' + id + ']').click();
    click('brief'); click('guided'); click('background'); click('guided'); click('guided');
    const select = panel.querySelector('select');
    const scene = id => { select.value = id; select.dispatchEvent(new Event('change', {bubbles:true})); };
    scene('night'); scene('uniform'); scene('daily'); scene('daily');
    if (writes.length !== 7) throw Error('7 distinct changes must be queued, received ' + writes.length);
    while (writes.length) {
      writes.shift()();
      await Promise.resolve();
      if (select.value !== 'daily' || panel.querySelector('[data-wrapper-mode=guided]').getAttribute('aria-checked') !== 'true')
        throw Error('an older save briefly replaced the latest visible intent');
    }
    const saved = store.read().livingJapanSettings;
    if (saved.wrapperMode !== 'guided' || saved.peerQuotaScene !== 'daily' ||
        saved.peerPlaceQuotas[category] !== 17 || saved.peerSceneOverrides.night[category] !== 12)
      throw Error('lost the last selection or transferred an adjustment into the wrong scene');
    controls.destroy();
  });
  assert.deepEqual(results, ['ok']);
});
