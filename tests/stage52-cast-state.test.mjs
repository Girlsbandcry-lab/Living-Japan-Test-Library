import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTaskMessages } from '../src/sub-api-preset-frame.js';
import { parseCastStateUpdate, parseSubApiCastReply } from '../src/cast-state-update.js';
import { paceRuleText } from '../src/cast-story-period.js';

const block = body => '[CAST_STATE_UPDATE]\n'+body+'\n[/CAST_STATE_UPDATE]';

test('场外任务把本楼事实与选用资料分栏，未填的可选宏零占位，时间切片与当前档位一致',()=>{
  const slots={active_cast:'明音',resting_cast:'和子',scene_context:'书店 19:00',recent_trails:'明音：居所→书店',
    public_scene:'明音发出消息',private_scene:'仅主角在日记中写下心事',nearby_places:'若叶书店',story_progress:'本楼已落定',
    leave_snapshots:'上次分别在车站',world_lore:'开学第一周'};
  for (const castTimeSliceMode of ['three_slices','five_slices','days']) {
    const settings={castTimeSliceMode,castOffstageCadenceFloors:6};
    const [rule,data]=buildTaskMessages({taskKey:'castExtract',settings,slots});
    assert.ok(rule.content.startsWith('你负责在本楼正文落定后'));
    assert.ok(rule.content.includes(paceRuleText(settings)));
    assert.ok(rule.content.includes('物理隔绝防全知'));
    assert.equal(rule.content.split('[CAST_STATE_UPDATE]').length,2);
    assert.doesNotMatch(rule.content,/\{\{|<ljworld_cast>|上次分别在车站/u);
    for (const [tag,value] of Object.entries(slots)) assert.equal(data.content.split('<'+tag+'>\n'+value+'\n</'+tag+'>').length,2);
    assert.doesNotMatch(data.content,/<user_override>|<fictional_stage>|<reply_text>/u);
  }
  const [rules,data]=buildTaskMessages({taskKey:'castExtract',settings:{taskSystemPrompts:{castExtract:'照旧写。\n{{近期角色位置轨迹}}\n{{角色侧写档案}}\n{{候选空间目录}}'}},slots});
  assert.match(rules.content,/照旧写/u);
  assert.ok(data.content.indexOf('<recent_trails>')<data.content.indexOf('<active_cast>'));
  assert.doesNotMatch(data.content,/<cast_trail>|<character_profiles>|<spatial_catalog>|<leave_snapshots>/u);
  assert.ok(data.content.includes(slots.private_scene));
});

test('本楼更新保留距离、原词和个人意向，静默成员单列，旧三栏仍可解析',()=>{
  const reply=block([
    '明音 | 若叶书店 | 同场 | 正在清点乐谱 | 想回家 | 已买到《无弦之歌》[幕后完成]',
    '小春 | 在场 | 远距 | 发来下班消息 | — | -',
    '雪 | 旧街 | 邻近 | 整理提货单 | 想去车站',
    '树 | 北港 | 隔绝 | 正在听讲 | - | -',
    'RESTING: 凛、蓉、明音',
  ].join('\n'));
  const raw='<think>'+block('误入 | 居所 | 同场 | 在家 | -')+'</think>'+reply;
  const {rows,restingNames}=parseCastStateUpdate(raw,{activeNames:['明音','春子','雪','树'],aliases:new Map([['小春','春子']])});
  assert.deepEqual(rows.map(r=>r.name),['明音','春子','雪','树']);
  assert.deepEqual(rows.map(r=>r.relation),['同场','远距','邻近','隔绝']);
  assert.deepEqual(rows.map(r=>r.isPresent),[true,false,false,false]);
  assert.deepEqual(restingNames,['凛','蓉']);
  assert.equal(rows[0].status,'正在清点乐谱');
  assert.equal(rows[0].nextPlan,'想回家');
  assert.equal(rows[0].personalTask,'已买到《无弦之歌》[幕后完成]');
  assert.equal(rows[0].taskCompleted,true);
  assert.ok(rows[1].isUnknown && rows[1].rawPlace==='位置未明');
  assert.equal(rows[1].nextPlan,'');
  assert.equal(rows[2].personalTask,'');
  const [legacy]=parseSubApiCastReply('<ljworld_cast>\n明音 | 若叶书店 | 等待末班车\n</ljworld_cast>');
  assert.equal(legacy.status,'等待末班车');
  assert.equal(parseSubApiCastReply('=== CAST ===\n明音 | 在场 | 等待末班车\n=== END ===')[0].isPresent,true);
  assert.throws(()=>parseCastStateUpdate(reply.slice(0,-3)),/未完整收尾/u);
});

test('未选中或歧义别名不能写入，同一角色最多一行，每次最多八人，静默名单可单独返回',()=>{
  const names=Array.from({length:12},(_,i)=>({name:'成员'+i,aliases:i<2?['重名']:[]}));
  const update=name=>name+' | 海岸 | 邻近 | 收拾渔网 | 想去集市 | -';
  const body=['重名','游客',...names.map(p=>p.name),'成员1'].map(update).join('\n');
  const {rows}=parseCastStateUpdate(block(body),{activeNames:names});
  assert.deepEqual(rows.map(r=>r.name),names.slice(0,8).map(p=>p.name));
  assert.deepEqual(parseCastStateUpdate(block('RESTING: 凛、蓉')),{rows:[],restingNames:['凛','蓉']});
  assert.deepEqual(parseCastStateUpdate(block('RESTING: 无')),{rows:[],restingNames:[]});
  assert.throws(()=>parseCastStateUpdate(block(update('游客')),{activeNames:names}),/有效的角色位置/u);
});
