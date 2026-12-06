import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNarrowHeaderGesture } from '../ui/header-quick-controls.js';

test('竖版顶栏只在第二击或等待到期后二选一，点日历或换页可取消待处理单击', () => {
  let queued;
  const calls = [];
  const clock = {
    setTimeout(fire, wait) { assert.equal(wait, 220); queued = fire; return 1; },
    clearTimeout() { queued = undefined; },
  };
  const gestures = createNarrowHeaderGesture(b => calls.push('开关浮层 ' + b), b => calls.push('切换注入 ' + b), clock);
  gestures.click('背');
  assert.deepEqual(calls, []);
  gestures.click('背');
  assert.deepEqual(calls, ['切换注入 背']);
  assert.equal(queued, undefined);

  gestures.click('停');
  queued();
  assert.deepEqual(calls, ['切换注入 背', '开关浮层 停']);

  gestures.click('停');
  gestures.cancel();
  assert.equal(queued, undefined);
  assert.equal(calls.length, 2);
});

test('横版五页均有两个独立的顶栏按钮，竖版与手机保留日历、模式和全部导航', () => {
  const read = name => readFileSync(new URL('../ui/' + name, import.meta.url), 'utf8');
  const headers = [...read('desktop.html').matchAll(/<header class="top7">([\s\S]*?)<\/header>/g)];
  assert.equal(headers.length, 5);
  for (const [, header] of headers) {
    assert.match(header, /class="auto-scan7 on"[^>]*data-action="master-toggle"/);
    assert.match(header, /data-quick-controls-toggle aria-haspopup="menu"[^>]+><span data-quick-mode>背景/);
  }
  const narrow = read('portrait.html').match(/<header class="top">([\s\S]*?)<\/header>/)[1];
  assert.equal((narrow.match(/data-go="(?:region|map|package|diagnostic)"/g) || []).length, 4);
  const status = narrow.match(/<div class="lj-header-status"[^>]*>([\s\S]*?)<\/div>/)[1];
  assert.equal((status.match(/<button /g) || []).length, 3);
  assert.match(status, /id="autoScanToggle"[\s\S]+data-story-peek-toggle[\s\S]+data-mode-cycle/);
});
