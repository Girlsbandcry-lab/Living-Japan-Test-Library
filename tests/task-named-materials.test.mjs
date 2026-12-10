import test from 'node:test';
import assert from 'node:assert/strict';
import {TASK_SYSTEM_PROMPTS,taskSystemPrompt,normalizeTaskSystemPrompts} from '../src/task-system-prompts.js';
import {previousAnchorRules} from '../src/task-prompt-legacy-formats.js';
import {compileTaskPrompt,slotName,missingTaskSlots} from '../src/task-prompt-materials.js';
import {assemblePresetFrame,buildTaskMessages} from '../src/sub-api-preset-frame.js';

test('九种任务都可见身份和单份固定格式，每个内置材料宏都有中文名',()=>{
  assert.equal(Object.keys(TASK_SYSTEM_PROMPTS).length,9);
  for (const [key,spec] of Object.entries(TASK_SYSTEM_PROMPTS)) {
    assert.ok(spec.text.startsWith('你'),key);
    assert.ok(spec.format && !spec.text.includes(spec.format),key);
    for (const tag of spec.slots) {
      assert.ok(slotName(tag),key+' '+tag);
      if (!spec.floorSlots?.includes(tag)) assert.ok(spec.text.includes('{{'+slotName(tag)+'}}'),key+' '+tag);
    }
    assert.deepEqual(missingTaskSlots(spec,spec.text),[]);
    const [system,...rest] = buildTaskMessages({settings:{peerQuotaScene:'auto'},taskKey:key,slots:{}});
    assert.equal(system.content.split(spec.format).length,2,key);
    assert.doesNotMatch(system.content,/戏外任务助手|\{\{[^{}]+\}\}/u,key);
    assert.deepEqual(rest,[],key);
  }
});

test('宏首次出现决定顺序；内联只显示标题，空项无壳，缺少的必需资料补在末尾',()=>{
  const spec=TASK_SYSTEM_PROMPTS.castAreas;
  const raw='  人名 {{角色侧写档案}} $& <time_loc>\r\n';
  const rule='对照{{候选空间目录}}，参考{{架空舞台与现世地理映射}}。\n{{玩家最高指令与偏好}}\n{{补充世界书与角色上下文}}\n{{候选空间目录}}';
  const {instructions,materials}=compileTaskPrompt(spec,rule,{spatial_catalog:'目录甲',user_override:'偏好乙',character_profiles:raw});
  assert.ok(instructions.startsWith('对照【候选空间目录】，参考。'));
  assert.doesNotMatch(instructions,/目录甲|偏好乙|人名|\{\{/u);
  assert.equal(materials,'<area_catalog>\n目录甲\n</area_catalog>\n\n<user_override>\n偏好乙\n</user_override>\n\n<character_profiles>\n'+raw+'\n</character_profiles>');
  assert.deepEqual(missingTaskSlots(spec,rule),[]);
  const missing='{{补充世界书与角色上下文}}';
  assert.deepEqual(missingTaskSlots(spec,missing),['area_catalog']);
  assert.ok(compileTaskPrompt(spec,missing,{area_catalog:'目录',character_profiles:'人物',fictional_stage:'未选'}).materials.endsWith('<area_catalog>\n目录\n</area_catalog>'));
  assert.doesNotMatch(compileTaskPrompt(spec,missing,{fictional_stage:'未选'}).materials,/未选/u);
});

test('老规则保留前后手改说明与默认资料，标准格式只发一次',()=>{
  const taskKey='castPlaces',spec=TASK_SYSTEM_PROMPTS[taskKey];
  const original='保留开场。\n'+spec.format+'\n保留末句。';
  const settings={taskSystemPrompts:{[taskKey]:original}};
  const [rules,data]=buildTaskMessages({taskKey,settings,slots:{world_lore:'来源一',character_profiles:'人物二',spatial_catalog:'选点三'}});
  assert.ok(taskSystemPrompt(settings,taskKey).includes('保留末句。'));
  assert.ok(rules.content.includes('保留开场。') && rules.content.endsWith(spec.format));
  assert.equal(rules.content.split('[CAST_PLACE_CANDIDATES]').length,2);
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
  const {timePlaceLight}=TASK_SYSTEM_PROMPTS;
  const cases=[
    ['castAreas','舞台基调: 一段舞台说明\r\nWARN: 无\r\n=== CHAR_AREA ===\r\n角色全名: 测试角色\r\n居住大带: A05\r\n=== END ===','[CAST_AREA_PLAN]'],
    ['castPlaces','===CANDIDATES===\n角色全名: 测试角色\n学校候选1：P220\n=== END ===','[CAST_PLACE_CANDIDATES]'],
    ['timePlaceLight',timePlaceLight.format.replace('折算天气: 无','折算天气：中雨'),'=== FAST_SEMANTIC ==='],
    ['castExtract','<ljworld_cast>\n小琴｜城西广场｜等末班车\n</ljworld_cast>\n\n=== END ===','[CAST_STATE_UPDATE]'],
  ];
  for (const [taskKey,example,opening] of cases) {
    const original='保留前面的风格。\n'+example+'\n保留后面的行话。';
    const settings={taskSystemPrompts:{[taskKey]:original}};
    assert.equal(taskSystemPrompt(settings,taskKey),'保留前面的风格。\n保留后面的行话。');
    const [rules]=buildTaskMessages({settings,taskKey});
    assert.equal(rules.content.split(opening).length,2);
    assert.equal(rules.content.includes('=== END ==='),taskKey==='timePlaceLight');
    assert.equal(settings.taskSystemPrompts[taskKey],original);
  }
  const prose='这是设计笔记：\n=== CANDIDATES ===\n收集三条待访问题，周末再核实。\n=== END ===';
  assert.equal(taskSystemPrompt({taskSystemPrompts:{castPlaces:prose}},'castPlaces'),prose);
  const untouched='  保留开头缩进。\r\n\r\n保留末尾空格。 \t\r\n';
  for (const key of Object.keys(TASK_SYSTEM_PROMPTS))
    assert.equal(taskSystemPrompt({taskSystemPrompts:{[key]:untouched}},key),untouched);
});

test('选址采用两份独立的定稿，场景映射与人物资料只在有内容时进入资料区',()=>{
  for (const [taskKey,catalog,opening] of [['castAreas','area_catalog','[CAST_AREA_PLAN]'],['castPlaces','place_catalog','[CAST_PLACE_CANDIDATES]']]) {
    const spec=TASK_SYSTEM_PROMPTS[taskKey];
    const slots={[catalog]:'目录标记',user_override:' ',fictional_stage:'',world_lore:'',character_profiles:''};
    const [system,material]=buildTaskMessages({taskKey,slots});
    assert.ok(system.content.includes('<thinking>') && system.content.endsWith(spec.format));
    assert.ok(system.content.includes(taskKey==='castAreas' ? 'ELSE' : 'Check_List'));
    assert.equal(system.content.split(opening).length,2);
    assert.equal(material.content,'【本次任务资料】\n<'+catalog+'>\n目录标记\n</'+catalog+'>');
    const filled={...slots,user_override:'玩家要求',fictional_stage:'潮汐书院',world_lore:'核心设定',character_profiles:'陈屿就读夜校'};
    const packet=buildTaskMessages({taskKey,slots:filled})[1].content;
    for (const [tag,value] of Object.entries(filled)) {
      assert.equal(packet.split('<'+tag+'>\n'+value+'\n</'+tag+'>').length,2);
    }
  }
});

test('保存过整份旧内置规则的角色选址随新版更新，改过一个字的规则仍归作者',()=>{
  for (const [key,old] of Object.entries(previousAnchorRules)) {
    const shell=key==='castAreas' ? 'WARN: 无\n=== CHAR_AREA ===\n角色全名: 示例\n=== END ==='
      : '=== CANDIDATES ===\n住处候选1: S01 | 单间\n=== END ===';
    for (const saved of [old,(old+'\n\n'+shell).replaceAll('\n','\r\n')]) {
      const settings={taskSystemPrompts:{[key]:saved}};
      assert.equal(taskSystemPrompt(settings,key),TASK_SYSTEM_PROMPTS[key].text);
      assert.deepEqual(normalizeTaskSystemPrompts(settings.taskSystemPrompts),{});
    }
    const custom=old.replace('你是','您是');
    assert.equal(taskSystemPrompt({taskSystemPrompts:{[key]:custom}},key),custom);
    assert.equal(normalizeTaskSystemPrompts({[key]:custom})[key],custom);
  }
});
