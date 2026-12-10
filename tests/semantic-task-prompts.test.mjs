import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createBaselineEngine } from '../src/baseline.js';
import { createSession } from '../src/session.js';
import { createPreSendFastSemanticController } from '../src/cast-sub-api-runtime.js';
import { expandPaceRule } from '../src/cast-story-period.js';
import { FAST_SEMANTIC_FORMAT, normalizeTaskSystemPrompts, TASK_SYSTEM_PROMPTS, taskSystemPrompt } from '../src/task-system-prompts.js';

test('编辑清单与可运行默认分开，旧自动选址的三份设置可读且经其他模式保存仍保留', () => {
  const oldKeys = ['autoAreas','autoSubzones','autoPlaces'];
  assert.ok(TASK_SYSTEM_PROMPTS.timePlaceLight);
  assert.ok(!Object.hasOwn(TASK_SYSTEM_PROMPTS,'timePlaceGlobal'));
  assert.equal(taskSystemPrompt({taskSystemPrompts:{timePlaceGlobal:'私存重档'}},'timePlaceGlobal'),undefined);
  assert.ok(!Object.hasOwn(TASK_SYSTEM_PROMPTS,'timePlace'));
  assert.equal(TASK_SYSTEM_PROMPTS.castExtract.label,'回复后角色定位与场外生活');
  for (const key of oldKeys) {
    assert.ok(!Object.hasOwn(TASK_SYSTEM_PROMPTS,key));
    assert.ok(taskSystemPrompt({},key).length > 45);
  }
  const original = Object.fromEntries(oldKeys.map(key=>[key,'  私人旧规则 '+key+'\n']));
  const saved = normalizeTaskSystemPrompts({...original,castAreas:'新片区规则'});
  for (const key of oldKeys) assert.equal(taskSystemPrompt({taskSystemPrompts:saved},key),original[key]);
});

test('旧时地原样迁移至轻档，恢复后不重现；已有轻档优先', async () => {
  const engine = createBaselineEngine(JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8')));
  const old = '  请保留空格\r\n{{char}}\n';
  const first = engine.normalizeSettings({subApiPersona:old,taskSystemPrompts:{timePlace:old}});
  assert.equal(first.subApiPersona,old);
  assert.equal(first.subApiPersonaEnabled,false);
  assert.equal(engine.normalizeSettings({subApiPersona:old,subApiPersonaEnabled:true}).subApiPersonaEnabled,true);
  assert.equal(engine.normalizeSettings({subApiPersona:old,subApiPersonaEnabled:'true'}).subApiPersonaEnabled,false);
  assert.equal(engine.normalizeSettings({subApiPersona:'  \r\n '}).subApiPersona,'');
  assert.equal(engine.normalizeSettings({}).subApiPersona,'');
  assert.deepEqual(first.taskSystemPrompts,{timePlaceLight:old});
  const lightReset={...first.taskSystemPrompts}; delete lightReset.timePlaceLight;
  const second=engine.normalizeSettings({...first,taskSystemPrompts:lightReset});
  assert.deepEqual(second.taskSystemPrompts,{});
  assert.equal(taskSystemPrompt(second,'timePlaceLight'),TASK_SYSTEM_PROMPTS.timePlaceLight.text);
  const changed=normalizeTaskSystemPrompts({timePlace:old,timePlaceGlobal:'独立重档'});
  assert.deepEqual(changed,{timePlaceLight:old});
  assert.deepEqual(normalizeTaskSystemPrompts({...changed,timePlace:'旧时地'}),{timePlaceLight:old});
  assert.equal(engine.normalizeSettings({preSendSemanticMode:'global',preSendFastSemanticEnabled:false}).preSendSemanticMode,'light');
  assert.equal(engine.normalizeSettings({preSendFastSemanticEnabled:true}).preSendSemanticMode,'light');
  assert.equal(engine.normalizeSettings({preSendSemanticMode:'off',preSendFastSemanticEnabled:true}).preSendSemanticMode,'off');
});

test('通过实际保存入口恢复合并前的轻档，只迁移旧时地键并保留其余原始拓展字段', async () => {
  const engine=createBaselineEngine(JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8')));
  const raw={livingJapanSettings:{otherTopLevel:'勿动',taskSystemPrompts:{
    timePlace:'旧时地',autoAreas:'早期自动规划',futureTask:'未来版原件'}}};
  const store={read:()=>structuredClone(raw),update:async edit=>{edit(raw);}};
  const session=createSession({engine,store});
  const restored=engine.normalizeSettings(raw.livingJapanSettings);
  delete restored.taskSystemPrompts.timePlaceLight;
  await session.runtime.saveSettings(restored);
  assert.deepEqual(raw.livingJapanSettings.taskSystemPrompts,{autoAreas:'早期自动规划',futureTask:'未来版原件'});
  assert.equal(raw.livingJapanSettings.otherTopLevel,'勿动');
  const reread=engine.normalizeSettings(raw.livingJapanSettings);
  assert.equal(taskSystemPrompt(reread,'timePlaceLight'),TASK_SYSTEM_PROMPTS.timePlaceLight.text);
  await session.runtime.saveSettings({...reread,subApiPersona:'保留人格',subApiPersonaEnabled:true});
  await session.runtime.saveSettings({...engine.normalizeSettings(raw.livingJapanSettings),subApiPersonaEnabled:false});
  assert.equal(raw.livingJapanSettings.subApiPersona,'保留人格');
  assert.equal(raw.livingJapanSettings.subApiPersonaEnabled,false);
  session.stop();
});

test('轻档与旧重档设置实际均发轻档提示，恢复后使用当前默认', async () => {
  const packets=[];
  const ctrl=createPreSendFastSemanticController({document:null,getContext:()=>({chatId:'sample',
    ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'model'}]}}),
    customSender:({messages})=>{packets.push(messages);return {content:'=== FAST_SEMANTIC ===\n=== END ==='};}});
  const received = async (mode,overrides) => {
    const chat = [{is_user:false,mes:'请选择开场。'}, {is_user:true,mes:'开始。'},
      {is_user:false,mes:'<time_loc>Time：4月1日 10:00</time_loc>走出车门。'}, {is_user:true,mes:'下周一去车站。'}];
    await ctrl.runPreSend({chat,userMessageConfirmed:true,
      settings:{preSendSemanticMode:mode,subApiBindings:{fuzzyTimePlace:'st_profile:model'},taskSystemPrompts:overrides}});
    return packets.at(-1).filter(m=>m.role==='system').map(m=>m.content).join('\n');
  };
  const custom = {timePlaceLight:'轻档试验规则甲',timePlaceGlobal:'重档试验规则乙'};
  const light=await received('light',custom), heavy=await received('global',custom);
  assert.match(light,/轻档试验规则甲/);assert.doesNotMatch(light,/重档试验规则乙/);
  assert.match(heavy,/轻档试验规则甲/);assert.doesNotMatch(heavy,/重档试验规则乙/);
  assert.match(await received('light',{timePlace:'原有时地规则'}),/原有时地规则/);
  const expanded = expandPaceRule(TASK_SYSTEM_PROMPTS.timePlaceLight.text.split('\n').filter(line=>!line.startsWith('{{') || line==='{{时间切片与场外步频口径}}').join('\n'),{});
  for (const payload of [await received('light',{}), await received('global',{timePlaceGlobal:'私存重档'})]) assert.ok(payload.includes(expanded));
  for (const payload of [light,heavy]) {
    assert.ok(payload.includes(FAST_SEMANTIC_FORMAT));
    assert.match(payload,/3 时间切片/u);
    assert.doesNotMatch(payload,/\{\{时间切片与场外步频口径\}\}/u);
  }
  assert.doesNotMatch(TASK_SYSTEM_PROMPTS.timePlaceLight.text,/目标人物状态/);
  ctrl.destroy();
});

test('两个设置窗口先后入队，保存任务规则时保留另一窗口刚启用的人格和原文', async () => {
  const engine=createBaselineEngine(JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8')));
  const raw={livingJapanSettings:{subApiPersona:'原人格',subApiPersonaEnabled:false,taskSystemPrompts:{timePlaceGlobal:'保留重档'}}};
  const queue=[];
  const store={read:()=>structuredClone(raw),update:edit=>new Promise(resolve=>queue.push(()=>{edit(raw);resolve();}))};
  const session=createSession({engine,store});
  const initial=await session.runtime.readSettings();
  const persona=session.runtime.saveSettings({...initial,subApiPersona:'另一窗口刚保存的语气',subApiPersonaEnabled:true});
  const rule=session.runtime.saveSettings({...initial,taskSystemPrompts:{...initial.taskSystemPrompts,timePlaceLight:'只改轻档'}});
  for (const apply of queue) apply();
  await Promise.all([persona,rule]);
  const saved=await session.runtime.readSettings();
  assert.equal(saved.subApiPersona,'另一窗口刚保存的语气');
  assert.equal(saved.subApiPersonaEnabled,true);
  assert.deepEqual(saved.taskSystemPrompts,{timePlaceLight:'只改轻档'});
  assert.equal(raw.livingJapanSettings.taskSystemPrompts.timePlaceGlobal,'保留重档');
  session.stop();
});
