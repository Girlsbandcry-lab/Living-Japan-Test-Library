import test from 'node:test';
import assert from 'node:assert/strict';
import {buildAreaSuggestionMessages, parseSuggestedLargeAreasResponse, suggestCharacterLargeAreas} from '../src/cast-anchor-area-suggestion.js';
import {buildTaskMessages} from '../src/sub-api-preset-frame.js';

const areas = [
  {code:'A01', areaKey:'ridge', label:'山脊宿舍', stageTitle:'联合学院'},
  {code:'A02', areaKey:'village', label:'山下旧街'},
];
const byCode = new Map(areas.map(area=>[area.code, area]));
const tone = '学院建在旧山城。骑车往返宿舍和课堂需要翻一道坡，放学后，山下旧街是学生交班、采购和看演出的去处。';
const firstCharacter = [
  '=== CHAR_AREA ===',
  '角色全名：青禾',
  '常用简称：小青',
  '身份主轴：夜校学生，周末当学徒',
  '收入消费与居住层次：靠工钱付房租，习惯与人合住',
  '学业或工作态度：实训认真，兼职愿意接早班',
  '空间爱好：旧书店找手绘地图、剧场听排练',
  '居住大带：A01（合住宿舍）',
  '学校大带：A01（步行去课堂）',
  '工作大带：A02（街边有实习铺）',
  '休闲大带：A02（旧书摊和剧场）',
];

test('第一步一并收回舞台基调、多位人物侧写及各自的四槽理由，允许流式末尾截断',async()=>{
  const response = ['舞台基调：'+tone, 'WARN: 无', ...firstCharacter,
    '=== CHAR_AREA ===', '角色全名：南川', '身份主轴：药剂师', '工作大带：A02（药铺值夜班）'].join('\n');
  const progress = [];
  let sent = 0;
  const result = await suggestCharacterLargeAreas({
    selectedAreas:areas, customSummaryText:'青禾是学生，南川在药铺工作。', projectionMode:'strict',
    onProgress:data=>progress.push(data.rawPartialText),
    customSender:async ({messages,onProgress})=>{
      sent++;
      const request = messages.map(m=>m.content).join('\n');
      assert.match(request,/IF 存在玩家指定舞台或架空映射/);
      assert.match(request,/逐角色五维速写与通勤圈核对/);
      assert.match(request,/严格模式/);
      assert.match(request,/<fictional_stage>[\s\S]*联合学院/u);
      assert.doesNotMatch(request,/<user_override>/u);
      onProgress(response.slice(0,60));
      return response;
    },
  });
  assert.equal(sent,1);
  assert.ok(progress.includes(response.slice(0,60)));
  assert.equal(result.stageTone,tone);
  assert.equal(result.truncated,true);
  assert.equal(result.warn,'');
  const [student, worker] = result.characters;
  assert.equal(student.identity,'夜校学生，周末当学徒');
  assert.equal(student.livingStandard,'靠工钱付房租，习惯与人合住');
  assert.equal(student.workAttitude,'实训认真，兼职愿意接早班');
  assert.equal(student.hobbies,'旧书店找手绘地图、剧场听排练');
  assert.deepEqual(student.aliases,['小青']);
  assert.deepEqual(['home','school','work','leisure'].map(slot=>student[slot+'Recommendations'][0].reason),
    ['合住宿舍','步行去课堂','街边有实习铺','旧书摊和剧场']);
  assert.deepEqual(result.recommendedAreaKeys,['ridge','village']);
  assert.equal(worker.identity,'药剂师');
  assert.equal(worker.hobbies,'');
  assert.deepEqual(worker.schoolAreaKeys,[]);
});

test('旧画像和合并学业工作槽仍可识别；只有手填文字进入玩家偏好',()=>{
  const legacy = ['=== CHAR_AREA ===','角色全名: 青禾','画像提炼: 夜校学生','学校或工作大带: A01（课堂在此）',
    '=== END ==='].join('\n');
  const result = parseSuggestedLargeAreasResponse(legacy, byCode);
  assert.equal(result.stageTone,'');
  assert.equal(result.characters[0].profile,'夜校学生');
  assert.equal(result.characters[0].identity,'');
  assert.deepEqual(result.characters[0].schoolAreaKeys,['ridge']);
  assert.deepEqual(result.characters[0].workAreaKeys,[]);
  const request = buildAreaSuggestionMessages({selectedAreas:areas, customSummaryText:'青禾', userHint:'给她选旧街',
    projectionMode:'project'}).map(m=>m.content).join('\n');
  assert.match(request,/<user_override>\s*给她选旧街\s*<\/user_override>/);
  assert.match(request,/迁入模式/);
});

test('两步只在选用上下文宏时送阶段共识，旧版独立人物宏也能只取人物',()=>{
  const rule = '先看人物。\n{{角色侧写档案}}\n{{候选空间目录}}';
  const settings = {taskSystemPrompts:{castPlaces:rule,castAreas:rule}};
  const slots = {character_profiles:'人物',spatial_catalog:'目录',world_lore:tone};
  const materials = (taskKey,slots)=>buildTaskMessages({taskKey,settings,slots}).map(m=>m.content).join('\n');
  const packet = materials('castPlaces',slots);
  assert.ok(packet.includes('<character_profiles>'));
  assert.doesNotMatch(packet,/<world_lore>/u);
  for (const taskKey of ['castAreas','castPlaces']) {
    const withContext=buildTaskMessages({taskKey,slots,settings:{taskSystemPrompts:{[taskKey]:'{{补充世界书与角色上下文}}'}}});
    assert.equal(withContext[1].content.split(tone).length,2);
    assert.ok(withContext[1].content.includes('人物'));
  }
  assert.doesNotMatch(materials('castPlaces',{...slots,world_lore:' '}),/<world_lore>/u);
  assert.doesNotMatch(materials('castAreas',slots),/<world_lore>/u);
});

test('旧版只有总推荐时，居住回退沿用其原理由',()=>{
  const {characters:[char]}=parseSuggestedLargeAreasResponse(
    '=== CHAR_AREA ===\n角色全名: 青禾\n画像提炼: 租房的学生\n推荐大带: A01（靠近合租公寓）\n=== END ===',byCode);
  assert.deepEqual(char.homeAreaKeys,['ridge']);
  assert.equal(char.homeRecommendations[0].reason,'靠近合租公寓');
  assert.deepEqual(char.workRecommendations,[]);
});

test('分行写的爱好与较长理由可在确认页完整修改',()=>{
  const reason='从夜间打工的车站沿河堤步行回住处时，经过图书馆旧书交换架，也方便和晚课结束的同学结伴回家';
  const response=['WARN:','=== CHAR_AREA ===','角色全名: 青禾','空间爱好:',
    '- 在旧书店翻乐谱','- 在河堤夜跑','居住大带: A01（'+reason+'）','=== END ==='].join('\n');
  const result=parseSuggestedLargeAreasResponse(response,byCode);
  assert.equal(result.warn,'');
  assert.equal(result.characters[0].hobbies,'在旧书店翻乐谱\n在河堤夜跑');
  assert.equal(result.characters[0].homeRecommendations[0].reason,reason);
});

test('短方案只采纳正式块里真实的一至两个大区，共同理由不拆成四槽',async()=>{
  const response = ['<thinking>','[CAST_AREA_PLAN]','影子 | A02 | 忽略','[/CAST_AREA_PLAN]','</thinking>',
    '[CAST_AREA_PLAN]','青禾 | A99, [A01], A02, A03 | 夜校和书店在相邻街区',
    '南川 | A98 | 查无此地','[/CAST_AREA_PLAN]','路人 | A02 | 忽略'].join('\n');
  const options = {selectedAreas:areas, includeCardBio:true, characterEntries:[{title:'不相关的同事',content:'其他人的资料'}],
    cards:[{name:'青禾',description:'晚班后在夜校读书。后文不应重发'.repeat(120),personality:'喜欢夜跑。'},
      {name:'路人',description:'路人的原卡'}], customSender:async()=>response};
  const result = await suggestCharacterLargeAreas(options);
  assert.equal(result.truncated,false);
  assert.deepEqual(result.recommendedAreaKeys,['ridge','village']);
  assert.equal(result.characters.length,1);
  const [char] = result.characters;
  assert.equal(char.name,'青禾');
  assert.deepEqual(char.sharedAreaKeys,['ridge','village']);
  assert.equal(char.areaReason,'夜校和书店在相邻街区');
  assert.equal(char.profile,'晚班后在夜校读书；喜欢夜跑');
  assert.equal(char.schoolAreaKeys,undefined);
  const truncated = await suggestCharacterLargeAreas({...options, includeCardBio:false, customSummaryText:'青禾',
    customSender:async()=>response.slice(0,response.lastIndexOf('[/CAST_AREA_PLAN]'))});
  assert.equal(truncated.truncated,true);
  assert.equal(truncated.characters[0].profile,'');
});

test('短选号保留单行，公开舞台和五维侧写进入确认表；旧原卡不会覆盖新侧写',async()=>{
  const brief=['[CAST_LIFE_BRIEF]','舞台基调: '+tone,
    '青禾 | 合租房 | 夜校学生 | 二手唱片 | 喜欢静街 | 与鼓手同校',
    '他人 | 不相关 | 不相关 | 不相关 | 不相关 | 不相关',
    '[/CAST_LIFE_BRIEF]','[CAST_AREA_PLAN]','青禾 | A01 | 合租宿舍就近上学','[/CAST_AREA_PLAN]'].join('\n');
  const result=await suggestCharacterLargeAreas({selectedAreas:areas,includeCardBio:true,
    cards:[{name:'青禾',description:'用于最初观察的长原卡'}],customSender:async()=>brief});
  assert.equal(result.stageTone,tone);
  assert.equal(result.characters.length,1);
  assert.deepEqual(result.characters[0].sharedAreaKeys,['ridge']);
  assert.equal(result.characters[0].profile,'经济与居住：合租房\n身份与作息：夜校学生\n爱好与消费：二手唱片\n性格与社交：喜欢静街\n人际与通勤：与鼓手同校');
});
