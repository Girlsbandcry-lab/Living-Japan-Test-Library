import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { loadBaseline, createBaselineEngine } from '../src/baseline.js';
import { createCatalog } from '../src/catalog.js';
import { createCanonicalContextPreparer } from '../src/place-identities.js';
import { createSession } from '../src/session.js';
import { createWorkflowData, createWorkflowStore, DEMO_IDS } from '../src/workflow-demo-data.js';
import { WORKFLOW_TOUR_VERSION } from '../src/workflow-tour.js';
import { GUIDE_CHAPTERS, guideStepsFor, openGuideStep } from '../ui/guide.js';
import { WORKFLOW_ACTIONS } from '../ui/workflow-actions.js';
import { WORKFLOW_CHAPTER_OPTIONS, workflowChapters, workflowSteps } from '../ui/workflow-chapters.js';

const runtimeJson = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url), 'utf8'));

test('首开导览版本号刷新，用户4章与作者5章主线齐备，隐藏操作单章双端可达', () => {
  assert.equal(WORKFLOW_TOUR_VERSION, '20261204-workflow-2');
  const userRoute = workflowChapters('all', 'user');
  const authorRoute = workflowChapters('all', 'author');
  assert.deepEqual(userRoute.map(c => c.id), ['intro-story', 'intro-settings', 'intro-map', 'intro-preview']);
  assert.deepEqual(authorRoute.map(c => c.id), ['intro-story', 'intro-settings', 'intro-map', 'intro-preview', 'intro-author']);
  assert.ok(WORKFLOW_CHAPTER_OPTIONS.some(c => c.id === 'tips'));
  assert.equal(workflowChapters('tips', 'user').length, 1);
  assert.equal(workflowChapters('tips', 'author').length, 1);
  assert.ok(GUIDE_CHAPTERS.some(c => c.id === 'tips'));

  const actions = new Set(WORKFLOW_ACTIONS);
  for (const chapter of [...WORKFLOW_CHAPTER_OPTIONS, ...authorRoute]) {
    for (const step of chapter.steps) {
      assert.ok(actions.has(step.action), `${chapter.id}:${step.id} unknown action ${step.action}`);
      assert.doesNotMatch(step.title + step.text, /整支|本级|本支暂停|下属|附加资料清单/);
    }
  }
});

test('通关礼炮结算层保留指定贺词、双指路提示、超亮彩蛋按钮及防穿透保护', async () => {
  const [html, css, tourJs] = await Promise.all([
    readFile(new URL('../ui/workflow-tour.html', import.meta.url), 'utf8'),
    readFile(new URL('../ui/workflow-tour.css', import.meta.url), 'utf8'),
    readFile(new URL('../ui/workflow-tour.js', import.meta.url), 'utf8'),
  ]);
  assert.ok(html.includes('有耐心看完的你试图自力更生！说明你不是纯奶龙！恭喜你走完流程有了基础提问的资格！'));
  assert.ok(html.includes('设置 → 备份与说明 → 页面讲解'));
  assert.ok(html.includes('设置 → 备份与说明 → 完整流程演示'));
  assert.match(html, /id="workflowOpenTips"\s+class="workflow-tips-cta"/);
  assert.match(html, /id="workflowCelebrateExit"/);
  assert.match(css, /#workflowOpenTips\.workflow-tips-cta\s*\{/);
  assert.match(tourJs, /#workflowChrome,#workflowIllustration,#workflowNote,#workflowCelebration/);
  assert.match(tourJs, /if \(isCelebrating\(\)\) \{\s*note\.hidden = true;\s*ring\.hidden = true;/);
});

test('新版导览演示在真实会话引擎下直读 <time_loc>、跳过 <thinking> 并验证单焦点让位', async () => {
  const introSettings = workflowChapters('all', 'author').find(c => c.id === 'intro-settings');
  const fixture = createWorkflowData({ wrappers: runtimeJson.wrappers, layout: 'desktop', theme: 'day', role: 'author' });
  const store = await createWorkflowStore(fixture.user);
  const baseUrl = 'https://workflow.invalid/';
  const baseline = await loadBaseline(baseUrl, { fetcher: fixture.fetcher, lazyTexts: true, metroNames: {} });
  const catalog = createCatalog({ baseData: baseline.data, baseUrl, fetcher: fixture.fetcher });
  const prepareUserData = await createCanonicalContextPreparer({
    data: baseline.data, catalog, index: await catalog.loadIndex(), baseUrl, fetcher: fixture.fetcher,
  });
  await prepareUserData(store.read());
  const context = {
    chat: [
      ...introSettings.demoHistory.map(mes => ({ is_user: false, mes })),
      { is_user: true, mes: introSettings.demoChat },
    ],
  };
  const engine = createBaselineEngine(baseline.data);
  const session = createSession({ engine, store, context: () => context, prepareUserData, textResources: baseline.textResources });
  await session.start();
  await store.update(d => {
    d.livingJapanSettings.wrapperMode = 'detailed';
    d.livingJapanSettings.historyDepth = 2;
  });

  const preview = await session.preview();
  assert.deepEqual(preview.diagnostics.placeMatch?.directPlaceIds, [DEMO_IDS.cafe]);
  const used = preview.diagnostics.channels?.IN?.entries?.some(entry =>
    entry.source === 'assistant_history' && entry.path === 'priority' &&
    entry.tagNames?.includes('time_loc') && entry.textPreview?.includes('木窗咖啡店'));
  assert.equal(used, true);
  assert.ok(preview.prompt.includes(runtimeJson.wrappers.detailed.top));

  const tips = workflowChapters('tips', 'user')[0];
  const multiStep = tips.steps.find(s => s.id === 'tip-single-focus');
  context.chat = [{ is_user: true, mes: multiStep.params.text }];
  const multiPreview = await session.preview();
  assert.deepEqual(multiPreview.diagnostics.placeMatch?.directPlaceIds, [DEMO_IDS.cafe]);
  assert.equal(multiPreview.diagnostics.placeMatch?.displacedPlaces?.[0]?.suppressionReason, 'later_valid_place');
});

test('独立界面解说覆盖三端布局、全部11章新功能且已打开的故事小日历不会被重复点击误关', async () => {
  for (const layout of ['desktop', 'portrait', 'mobile']) {
    const ui = { layout, bridge: { store: { read: () => ({ extensionUi: { interfaceMode: 'author' } }) } } };
    const steps = guideStepsFor(ui, 'all');
    assert.ok(steps.some(s => String(s.target).includes('keepBirdWithPanel')));
    assert.ok(steps.some(s => String(s.target).includes('reading-filter')));
    assert.ok(steps.some(s => String(s.target).includes('previous-view')));
    assert.ok(steps.some(s => String(s.target).includes('headingMode')));
    assert.ok(steps.some(s => String(s.target).includes('data-lj-diag-record="calendar"')));
    assert.ok(steps.some(s => s.chapterId === 'tips'));
  }

  let clicked = false;
  const ui = { state: {}, bridge: { store: { read: () => ({ extensionUi: { interfaceMode: 'simple' } }) } } };
  const entry = { open: 'story-peek', target: '[data-story-peek-action="refresh"]' };
  const opened = await openGuideStep(ui, entry, {
    document: { querySelector: sel => sel === '[data-story-peek-popover]:not([hidden])' ? {} : null },
    find: () => ({ click() { clicked = true; } }),
  });
  assert.equal(opened, true);
  assert.equal(clicked, false, 'already-open story-peek popover must not be toggled closed');
});
