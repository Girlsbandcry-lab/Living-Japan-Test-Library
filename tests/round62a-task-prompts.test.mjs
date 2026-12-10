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
    const [system, material, ...work] = build(input);
    assert.doesNotMatch(system.content,/戏外任务助手/);
    assert.equal(system.role, 'system');
    assert.ok(system.content.startsWith('本轮测试指令'));
    assert.ok(!system.content.includes('本工程素材'));
    assert.ok(material.content.includes('本工程素材') && material.role==='user');
    assert.ok(!system.content.includes(TASK_SYSTEM_PROMPTS[key].text));
    assert.ok(work.some(m => m.role === 'user' && m.content));
    assert.ok(build({ ...input, settings: {} })[0].content.startsWith(TASK_SYSTEM_PROMPTS[key].text.split('\n')[0]));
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
    for (const [key,spec] of Object.entries(TASK_SYSTEM_PROMPTS)) {
      pick(key);
      const format=spec.formatFor?.(settings) ?? spec.format;
      if (!get('format').readOnly || get('format').value!==format || get('format').getBoundingClientRect().height<=0) throw Error(key+' 的只读格式');
      if (get('order').querySelectorAll('li').length!==6) throw Error(key+' 的发送顺序');
    }
    for (const preset of ['auto','daily']) {
      settings={...settings,peerQuotaScene:preset};
      pick('timePlaceLight');
      if (get('format').value.includes('景:编号')!==(preset==='auto')) throw Error(preset+' 的轻语义选景行');
    }
    for (const [key,tag,opening] of [['castAreas','area_catalog','[CAST_AREA_PLAN]'],['castPlaces','place_catalog','[CAST_PLACE_CANDIDATES]']]) {
      pick(key);
      if (get('text').value.includes(opening) || !get('format').value.includes(opening)) throw Error(key+' 定界只在只读区');
      for (const name of ['玩家最高指令与偏好','架空舞台与现世地理映射','补充世界书与角色上下文']) {
        if (!get('text').value.includes('{{'+name+'}}')) throw Error(key+' 遗漏宏 '+name);
      }
      type('{{玩家最高指令与偏好}}');
      if (!get('warning').textContent.includes('资料段末尾')) throw Error(key+' 删除必选目录提示');
      get('insert="'+tag+'"').click();
      if (!get('warning').hidden) throw Error(key+' 空的可选资料不需要补发');
    }
    for (const key of ['timePlaceLight','castExtract']) {
      for (const [mode,label] of [['three_slices','22:00～次日 06:00'],['five_slices','00:00～06:00'],['days','06:00 换生活日']]) {
        settings = {...settings,castTimeSliceMode:mode,castOffstageCadenceFloors:6};
        pick(key);
        if (!get('order').textContent.includes(label) || !get('order').textContent.includes('满 6 个有效正文楼')) throw Error(key+' 切片预览未跟随设置');
      }
      pick(key);
      const macro = '时间切片与场外步频口径';
      type('本轮测试');
      if (!get('warning').textContent.includes('规则段末尾') || !get('warning').textContent.includes('默认顺序')) throw Error(key+' 应区分缺少规则宏和没有资料宏');
      get('text').setSelectionRange(0,0);
      get('inline="'+macro+'"').click();
      if (get('text').value!=='{{'+macro+'}}本轮测试' || get('warning').textContent.includes('规则段末尾') || !get('warning').textContent.includes('默认顺序')) throw Error(key+' 规则宏插入后只提示没有资料宏');
      get('insert="scene_context"').click();
      if (!get('warning').textContent.includes('资料段末尾') || get('warning').textContent.includes('默认顺序')) throw Error(key+' 部分资料宏遗漏只补末尾');
    }
    pick('worldbookCatalog');
    if (!get('order').textContent.includes('预设前置不使用')) throw Error('分类应完全跳过宿主预设');
    type('分组甲乙');
    if (get('warning').hidden || !get('warning').textContent.includes('默认顺序')) throw Error('分类无资料宏应提示默认顺序');
    for (const theme of ['day','night']) {
      document.body.dataset.theme=theme;
      const editor=get('editor').getBoundingClientRect();
      const controls=[get('format'),get('text'),get('warning'),get('insert="worldbook_catalog"')];
      if (controls.some(node=>node.getBoundingClientRect().right>editor.right+1 || node.getBoundingClientRect().left<editor.left-1)) throw Error(theme+' 控件溢出编辑器');
      if (getComputedStyle(get('warning')).color!==(theme==='night'?'rgb(239, 203, 115)':'rgb(129, 96, 10)')) throw Error(theme+' 缺宏颜色');
    }
    get('text').setSelectionRange(2,3);
    get('insert="worldbook_catalog"').click();
    if (get('text').value!=='分组{{世界书条目目录}}乙' || !get('warning').hidden) throw Error('光标处插入资料宏');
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
