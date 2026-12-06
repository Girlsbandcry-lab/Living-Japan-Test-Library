import assert from 'node:assert/strict';
import test from 'node:test';
import { runLayoutCheck, systemBrowser } from './helpers/browser-layouts.mjs';

test('隐藏操作在真实快捷菜单切换周边倾向，初次与重播都显示并保存另一项', systemBrowser, async t => {
  const imports = `
    import { mountQuickControls } from '/src/quick-controls.js';
    import { createWorkflowStore } from '/src/workflow-demo-data.js';
    import { createWorkflowDriver } from '/ui/workflow-actions.js';
    import { workflowChapters } from '/ui/workflow-chapters.js';
  `;
  const results = await runLayoutCheck(t, ['desktop', 'portrait', 'mobile'], imports, async function () {
    for (const role of ['user', 'author']) {
      const store = await createWorkflowStore({ livingJapanSettings: {}, extensionUi: { interfaceMode: role === 'user' ? 'simple' : 'author' } });
      const menu = document.createElement('div');
      menu.id = 'living-japan-floating-menu';
      menu.style.cssText = 'position:fixed;inset:0;overflow:auto';
      document.body.replaceChildren(menu);
      const controls = mountQuickControls(menu, { store });
      const select = menu.querySelector('[data-quick-scene]');
      const driver = createWorkflowDriver({ bridge: { store }, hostDocument: document,
        getView: () => ({ uiDocument: document }), context: { chat: [] } });
      const step = workflowChapters('tips', role)[0].steps.find(s => s.action === 'host.quickScene');
      if (store.read().livingJapanSettings.peerQuotaScene !== undefined || select.value !== 'daily') throw Error('演示开场应沿用默认「日常」');
      for (const expected of ['shopping', 'daily', 'shopping']) {
        const result = await driver.perform(step);
        if (result.target !== select || select.value !== expected || store.read().livingJapanSettings.peerQuotaScene !== expected) {
          throw Error(role + ' 的快捷菜单与实际场景不一致，预期 ' + expected);
        }
      }
      controls.destroy();
    }
  });
  assert.deepEqual(results, ['ok', 'ok', 'ok']);
});
