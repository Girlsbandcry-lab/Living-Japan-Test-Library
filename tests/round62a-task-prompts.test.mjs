import assert from 'node:assert/strict';
import test from 'node:test';
import { TASK_SYSTEM_PROMPTS, normalizeTaskSystemPrompts, taskSystemPrompt } from '../src/task-system-prompts.js';
import { buildSurveyEvalMessages, buildStatelessChecklistBatchMessages,
  buildDiscussionTurnMessages, buildSummaryDraftMessages } from '../src/workbench-copilot.js';
import { runLayoutCheck, systemBrowser } from './helpers/browser-layouts.mjs';

test('四种制作台请求替换系统指令，保留作者本轮选择的资料和任务', () => {
  const builders = { workbenchSurvey: buildSurveyEvalMessages, workbenchChecklist: buildStatelessChecklistBatchMessages,
    workbenchDiscussion: buildDiscussionTurnMessages, workbenchSummary: buildSummaryDraftMessages };
  for (const [key, build] of Object.entries(builders)) {
    const settings = { taskSystemPrompts: { [key]: '本轮测试指令' } };
    const input = { settings, draft: { title: '小说场景工程' }, worldNotes: '本工程素材', batchRows: [{ kind: 'PLACE', name: '便利店' }] };
    const [identity, system, material, ...work] = build(input);
    assert.match(identity.content,/戏外任务助手/);
    assert.equal(system.role, 'system');
    assert.ok(system.content.startsWith('本轮测试指令'));
    assert.ok(!system.content.includes('本工程素材'));
    assert.ok(material.content.includes('本工程素材') && material.role==='user');
    assert.ok(!system.content.includes(TASK_SYSTEM_PROMPTS[key].text));
    assert.ok(work.some(m => m.role === 'user' && m.content));
    assert.ok(build({ ...input, settings: {} })[1].content.startsWith(TASK_SYSTEM_PROMPTS[key].text));
  }
});

test('恢复某一模式后跟随内置版本，保留其他模式的编辑', () => {
  const prefs = normalizeTaskSystemPrompts({ castPlaces: '只列真实地点', castAreas: TASK_SYSTEM_PROMPTS.castAreas.text, timePlace: '  ' });
  assert.deepEqual(prefs, { castPlaces: '只列真实地点' });
  for (const key of Object.keys(TASK_SYSTEM_PROMPTS)) {
    assert.equal(taskSystemPrompt({ taskSystemPrompts: prefs }, key), prefs[key] || TASK_SYSTEM_PROMPTS[key].text);
  }
});

test('进阶提示词可展开、逐模式切换保存，并单独恢复默认', systemBrowser, async t => {
  const modules = "import {mountTaskSystemPromptEditor} from '/ui/task-system-prompt-editor.js';import {TASK_SYSTEM_PROMPTS} from '/src/task-system-prompts.js';";
  const result = await runLayoutCheck(t, ['desktop','portrait','mobile'], modules, async () => {
    const root = document.createElement('div'); document.body.append(root);
    let settings = {}, notices = [];
    const panel = mountTaskSystemPromptEditor({ content: root, settings: () => settings,
      save: async next => { settings = next; }, message: text => notices.push(text) });
    root.innerHTML = panel.html();
    const get = key => root.querySelector('[data-task-prompt-'+key+']');
    const detail = get('editor'); detail.open = true;
    await new Promise(resolve => setTimeout(resolve, 10));
    const pick = key => { get('select').value = key; get('select').dispatchEvent(new Event('change', { bubbles: true })); };
    const type = text => { get('text').value = text; get('text').dispatchEvent(new Event('input', { bubbles: true })); };
    if (get('select').options.length !== Object.keys(TASK_SYSTEM_PROMPTS).length) throw Error('模式缺失');
    pick('workbenchDiscussion'); type('试读提示 <场景>');
    pick('castPlaces'); pick('workbenchDiscussion');
    if (get('text').value !== '试读提示 <场景>') throw Error('切换丢草稿');
    get('action="save"').click(); await Promise.resolve();
    if (settings.taskSystemPrompts.workbenchDiscussion !== '试读提示 <场景>') throw Error('保存未生效');
    root.innerHTML = panel.html();
    get('action="reset"').click(); await Promise.resolve();
    if ('workbenchDiscussion' in settings.taskSystemPrompts || get('text').value !== TASK_SYSTEM_PROMPTS.workbenchDiscussion.text) throw Error('恢复未生效');
    if (notices.length !== 2) throw Error('保存反馈缺失');
    return 'ok';
  });
  assert.deepEqual(result, ['ok','ok','ok']);
});
