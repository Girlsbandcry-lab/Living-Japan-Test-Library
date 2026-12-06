import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runLayoutCheck, systemBrowser} from './helpers/browser-layouts.mjs';

const manifestUrl = new URL('../manifest.json', import.meta.url);

test('酒馆可以根据本体清单找到原生更新后的具名回调', async t => {
  const manifest = JSON.parse(await readFile(manifestUrl, 'utf8'));
  assert.equal(typeof manifest.hooks?.update, 'string');
  const entry = new URL(manifest.js, manifestUrl);
  t.mock.method(globalThis, 'fetch', async () => { throw Error('读取模块不应发出更新请求'); });
  // The host calls the hook after the extension is already loaded.
  globalThis.LivingJapanReady = Promise.resolve({});
  t.after(() => { delete globalThis.LivingJapanReady; });
  const exports = await import(entry);
  assert.equal(typeof exports[manifest.hooks.update], 'function');
});

test('批量更新已禁用的扩展时，导入回调不会启动本体', async t => {
  const manifest = JSON.parse(await readFile(manifestUrl, 'utf8'));
  const entry = new URL(manifest.js, manifestUrl);
  entry.search = '?disabled';
  const folder = decodeURIComponent(new URL('./', entry).pathname.split('/').filter(Boolean).at(-1));
  globalThis.SillyTavern = {getContext: () => ({extensionSettings:{disabledExtensions:['third-party/' + folder]}})};
  t.after(() => { delete globalThis.SillyTavern; });
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw Error('禁用的扩展不应发出请求'); });
  const exports = await import(entry);
  await exports[manifest.hooks.update]();
  assert.equal(globalThis.LivingJapanReady, undefined);
  assert.equal(fetch.mock.callCount(), 0);
});

test('原生按钮成功后独占一次刷新，取消、其他扩展和批量不抢刷新', systemBrowser, async t => {
  const results = await runLayoutCheck(t, ['desktop'],
    "import {watchNativeExtensionUpdate} from '/src/native-extension-update.js';", async () => {
      const ensure = (condition, message) => { if (!condition) throw Error(message); };
      const nextTask = () => new Promise(resolve => setTimeout(resolve, 0));
      const root = document.createElement('section');
      root.className = 'extensions_info';
      root.innerHTML = '<div class="extension_block"><button class="btn_update" data-name="/Living-Japan"><i></i></button></div>' +
        '<div class="extension_block"><button class="btn_update" data-name="/Another-Extension"><i></i></button></div>';
      document.body.append(root);
      const target = root.querySelector('[data-name="/Living-Japan"]'), other = root.querySelector('[data-name="/Another-Extension"]');
      const origin = new URL('/scripts/extensions/third-party/Living-Japan/', location.origin);
      const downloads = [], warmed = [], gates = [];
      let reloads = 0, allow = true, timer, result = 'latest';
      const win = {
        setTimeout(fn, ms) { ensure(ms === 1200, '刷新倒计时时长错误'); timer = fn; return 1; }, clearTimeout() {},
        location: {reload() { reloads++; }},
        fetch(url, options) { warmed.push([new URL(url).pathname.split('/').pop(), options.cache]); return Promise.resolve(new Response('{}')); },
      };
      const hook = watchNativeExtensionUpdate({document, window:win, baseUrl:origin, checkUnsaved:async () => {gates.push(allow); return allow;}});
      let completion;
      // Match the host's delegated handler: only success calls the hook, while the clicked icon still spins.
      document.addEventListener('click', event => {
        const button = event.target.closest('.btn_update');
        if (!button) return;
        downloads.push(button.dataset.name);
        const icon = button.querySelector('i');
        icon.classList.add('fa-spin');
        if (result === 'updated' && button === target) {
          // Native 1.19.0 can replace the popup before the success hook finishes.
          button.remove();
          completion = Promise.all([hook.updated(),hook.updated()]);
        } else icon.classList.remove('fa-spin');
      });
      allow = false; target.click(); await nextTask();
      ensure(gates.length === 1 && downloads.length === 0 && !timer, '取消仍执行了更新');
      other.click(); await nextTask();
      ensure(gates.length === 1 && downloads.join() === '/Another-Extension', '其他扩展更新受到拦截');
      allow = true;
      for (const status of ['latest','failed']) {
        result = status;
        target.click(); await nextTask();
        ensure(downloads.at(-1) === '/Living-Japan' && !timer, '已最新或失败也开启了刷新');
        // A later native bulk hook has no single-button click of its own.
        await hook.updated();
        ensure(!timer && !warmed.length, '批量更新误用了前一次单项操作');
      }
      result = 'updated'; target.querySelector('i').click(); await nextTask();
      ensure(downloads.length === 4 && gates.length === 4, '成功操作重复发出请求或重复确认');
      ensure(typeof timer === 'function', '酒馆原生成功回调没有开启整页刷新');
      ensure(warmed.map(([name,mode])=>name + ':' + mode).sort().join() === 'index.js:reload,manifest.json:reload,style.css:reload', '核心文件缓存预热不一致');
      const dialog = document.querySelector('dialog[data-phase="reloading"]');
      ensure(dialog?.open, '未显示成功卡');
      ensure(document.querySelectorAll('dialog[data-phase="reloading"]').length === 1, '重复回调显示了多张成功卡');
      window.frameElement.style.height = '600px';
      const reopened = document.createElement('dialog');
      reopened.append(root);
      document.body.append(reopened);
      reopened.showModal();
      await nextTask();
      const refreshButton = dialog.querySelector('footer button');
      const rect = refreshButton.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      ensure(refreshButton === hit, '酒馆重开管理弹窗后遮住了立即刷新');
      hit.click(); timer();
      await completion;
      ensure(reloads === 1, '点击立即刷新与倒计时没有合并');
      hook.destroy();
    });
  assert.deepEqual(results, ['ok']);
});
