import test from 'node:test';
import assert from 'node:assert/strict';
import {TASK_SYSTEM_PROMPTS,taskSystemPrompt} from '../src/task-system-prompts.js';
import {compileTaskPrompt,slotName,missingTaskSlots} from '../src/task-prompt-materials.js';
import {assemblePresetFrame,buildTaskMessages} from '../src/sub-api-preset-frame.js';

test('九种任务都可见身份和单份固定格式，每个内置材料宏都有中文名',()=>{
  assert.equal(Object.keys(TASK_SYSTEM_PROMPTS).length,9);
  for (const [key,spec] of Object.entries(TASK_SYSTEM_PROMPTS)) {
    assert.ok(spec.text.startsWith('你'),key);
    assert.ok(spec.format && !spec.text.includes(spec.format),key);
    for (const tag of spec.slots) assert.ok(spec.text.includes('{{'+slotName(tag)+'}}'),key+' '+tag);
    assert.deepEqual(missingTaskSlots(spec,spec.text),[]);
    const [system,...rest] = buildTaskMessages({settings:{},taskKey:key,slots:{}});
    assert.equal(system.content.split(spec.format).length,2,key);
    assert.doesNotMatch(system.content,/戏外任务助手|\{\{[^{}]+\}\}/u,key);
    assert.deepEqual(rest,[],key);
  }
});

test('宏首次出现决定顺序；内联只显示标题，空项无壳，缺少的必需资料补在末尾',()=>{
  const spec=TASK_SYSTEM_PROMPTS.castAreas;
  const raw='  人名 {{角色侧写档案}} $& <time_loc>\r\n';
  const rule='对照{{候选空间目录}}，参考{{世界观与阶段共识}}。\n{{玩家最高指令与偏好}}\n{{候选空间目录}}';
  const {instructions,materials}=compileTaskPrompt(spec,rule,{spatial_catalog:'目录甲',user_override:'偏好乙',character_profiles:raw});
  assert.ok(instructions.startsWith('对照【候选空间目录】，参考。'));
  assert.doesNotMatch(instructions,/目录甲|偏好乙|人名|\{\{/u);
  assert.equal(materials,'<spatial_catalog>\n目录甲\n</spatial_catalog>\n\n<user_override>\n偏好乙\n</user_override>\n\n<character_profiles>\n'+raw+'\n</character_profiles>');
  assert.deepEqual(missingTaskSlots(spec,rule),['character_profiles']);
});

test('老规则保留前后手改说明与默认资料，标准格式只发一次',()=>{
  const taskKey='castPlaces',spec=TASK_SYSTEM_PROMPTS[taskKey];
  const original='保留开场。\n'+spec.format+'\n保留末句。';
  const settings={taskSystemPrompts:{[taskKey]:original}};
  const [rules,data]=buildTaskMessages({taskKey,settings,slots:{world_lore:'来源一',character_profiles:'人物二',spatial_catalog:'选点三'}});
  assert.ok(taskSystemPrompt(settings,taskKey).includes('保留末句。'));
  assert.ok(rules.content.includes('保留开场。') && rules.content.endsWith(spec.format));
  assert.equal(rules.content.split('=== CANDIDATES ===').length,2);
  for(const value of ['来源一','人物二','选点三']) assert.ok(data.content.includes(value));
  assert.equal(settings.taskSystemPrompts[taskKey],original);
});

test('勾选的摘录剥离助手思考与中间工具楼，材料放在指定位置，未选不读取聊天',()=>{
  const taskKey='castAreas',slots={spatial_catalog:'目录',character_profiles:'人物'};
  const settings={taskSystemPrompts:{castAreas:'{{可选近期剧情摘录}}\n{{角色侧写档案}}\n{{候选空间目录}}'}};
  const task=buildTaskMessages({taskKey,slots,settings,includeStory:true,command:'开始'});
  const chat=[{role:'tool',content:'中间工具楼'},{role:'assistant',content:'<think>隐藏思考</think>可见故事'}];
  const packet=assemblePresetFrame(task,{chat},{mode:'off'});
  assert.ok(packet[1].content.indexOf('<story_excerpt>')<packet[1].content.indexOf('<character_profiles>'));
  assert.match(packet[1].content,/可见故事/);
  assert.doesNotMatch(packet[1].content,/中间工具楼|隐藏思考/);
  assert.doesNotMatch(task[1].content,/可见故事/);
  const noStory=buildTaskMessages({taskKey,slots,settings:{taskSystemPrompts:{castAreas:'{{候选空间目录}}'}},includeStory:true});
  assert.doesNotThrow(()=>assemblePresetFrame(noStory,{get chat(){throw Error('读取未选的主聊天');}},{mode:'off'}));
});

test('四种旧格式即使编辑过例值、行尾或分隔空格也只发一份，新旧规则前后保留',()=>{
  const {castAreas,castPlaces,timePlaceLight,castExtract}=TASK_SYSTEM_PROMPTS;
  const cases=[
    ['castAreas',castAreas.format.split('\n').map(line=>line.trimEnd()).join('\r\n'),'=== CHAR_AREA ==='],
    ['castPlaces',castPlaces.format.replace('P005','P220').replace('=== CANDIDATES ===','===CANDIDATES==='),'=== CANDIDATES ==='],
    ['timePlaceLight',timePlaceLight.format.replace('折算天气: 无','折算天气：中雨'),'=== FAST_SEMANTIC ==='],
    ['castExtract',castExtract.format.replace('角色全名 | 地点路径 | 当前状态与动向','小琴｜城西广场｜等末班车').replace('</ljworld_cast>','</ljworld_cast>\n'),'<ljworld_cast>'],
  ];
  for (const [taskKey,example,opening] of cases) {
    const original='保留前面的风格。\n'+example+'\n保留后面的行话。';
    const settings={taskSystemPrompts:{[taskKey]:original}};
    assert.equal(taskSystemPrompt(settings,taskKey),'保留前面的风格。\n保留后面的行话。');
    const [rules]=buildTaskMessages({settings,taskKey});
    assert.equal(rules.content.split(opening).length,2);
    assert.equal(rules.content.split('=== END ===').length,2);
    assert.equal(settings.taskSystemPrompts[taskKey],original);
  }
  const prose='这是设计笔记：\n=== CANDIDATES ===\n收集三条待访问题，周末再核实。\n=== END ===';
  assert.equal(taskSystemPrompt({taskSystemPrompts:{castPlaces:prose}},'castPlaces'),prose);
  const untouched='  保留开头缩进。\r\n\r\n保留末尾空格。 \t\r\n';
  for (const key of Object.keys(TASK_SYSTEM_PROMPTS))
    assert.equal(taskSystemPrompt({taskSystemPrompts:{[key]:untouched}},key),untouched);
});
