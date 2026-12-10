import test from 'node:test';
import assert from 'node:assert/strict';
import { taskSystemPrompt, TASK_SYSTEM_PROMPTS } from '../src/task-system-prompts.js';
import { assembleCopilotPrompt, SAMPLE_DELIMITED_TEMPLATE } from '../src/workbench-protocol.js';
import { buildStatelessChecklistBatchMessages } from '../src/workbench-copilot.js';
import { buildLjworldCastRulePrompt } from '../src/cast-prompt-rule.js';

const demoText = /第一救護室|西侧应急医疗室|海港夏祭|停电蓄电池冷光/u;
const fixedSetting = /Living Japan|真实日本|市区町村|东京都|新宿区|纪伊国屋|总武高中|秀知院|四万店铺|目标底图[： ]japan/iu;
const batchRows = [{ kind: 'PLACE', name: '西门', brief: '关门时刻的街景' }];

test('默认职责、正文角色格式、复制指令和直接写作请求没有预填作品或演示内容', () => {
  const manual = assembleCopilotPrompt();
  const messages = buildStatelessChecklistBatchMessages({ batchRows });
  const defaults = Object.keys(TASK_SYSTEM_PROMPTS).map(key => taskSystemPrompt({}, key));
  const outputs = [...defaults, buildLjworldCastRulePrompt(), manual, ...messages.map(m => m.content)];
  for (const text of outputs) {
    assert.doesNotMatch(text, fixedSetting);
    assert.doesNotMatch(text, demoText);
  }
  for (const output of [manual, messages.map(m => m.content).join('\n')]) {
    for (const field of ['=== ITEM: PLACE ===', '=== ITEM: SLICE ===', '=== ITEM: MAT ===', '=== BODY ===', '=== END ===', 'PARENT', 'CHANNEL']) {
      assert.ok(output.includes(field), field);
    }
  }
  assert.match(SAMPLE_DELIMITED_TEMPLATE, demoText);
});

test('作者自定指令、人格、地图、世界书和命令中的同名文字逐字保留', () => {
  const rules = '作者职责：Living Japan 与秀知院。';
  const persona = '作者语气：新宿区记录员。';
  const source = '在东京的 Living Japan 店见 {{char}}。原文有 <time_loc>。';
  const idea = '前往海港夏祭。';
  const entries = [{ title: '手写设定', content: source, checked: true }];
  const messages = buildStatelessChecklistBatchMessages({
    settings: { taskSystemPrompts: { workbenchChecklist: rules }, subApiPersonaEnabled: true, subApiPersona: persona },
    draft: { mapId: 'japan' }, batchRows: [{ ...batchRows[0], brief: idea }], blueEntries: entries,
  }).map(m => m.content).join('\n');
  for (const value of [rules, persona, source, idea, '目标底图 japan']) {
    assert.equal(messages.split(value).length - 1, 1, value);
  }
  const copy = assembleCopilotPrompt({ blueEntries: entries, project: { mapId: 'japan' }, userRequest: idea });
  for (const value of [source, idea, '目标底图 japan']) assert.equal(copy.split(value).length - 1, 1, value);
});
