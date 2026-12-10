import assert from 'node:assert/strict';
import test from 'node:test';
import {createAnchorWorkflow} from '../src/cast-anchor-modal-workflow.js';
import {readAnchorDraft,restoreAnchorDraft,saveAnchorDraft} from '../src/cast-anchor-draft.js';

test('两步实际请求使用确认后的舞台、侧写与各槽理由，旧世界书只在第一步出现',async()=>{
  const area={areaKey:'academy',code:'A01',label:'联合校区',kind:'flat_bucket',stageTitle:'联合学院',
    entity:{id:'academy',name:'联合校区',livingAreaRole:'large'},directLeaves:[]};
  const world={title:'共同世界观',content:'只应出现于第一跳的世界书长文'};
  const person={title:'遥',content:'只应出现于第一跳的人物原始全文'};
  const state={selectedScopeIds:new Set(),selectedWorldKeys:new Set(['book']),selectedCharKeys:new Set(['person']),
    wbByKey:new Map([['book',world],['person',person]]),cards:[],step2PreferenceText:'请在联合学院生活。',
    scopedAreas:[area],scopedAreaByKey:new Map([[area.areaKey,area]]),stageProjectionMode:'strict',
    suggestedCharacters:[],batchCandidates:[],step3MissingNames:[],includeMainStory:false};
  const trace=[],data={},catalog={browsePage:async()=>({items:[]})};
  const config={mode:'custom_direct',promptPostprocess:'default',presetFrame:{mode:'off'}};
  const areaReply=['舞台基调: 校园合流。','WARN: 无','=== CHAR_AREA ===','角色全名: 遥','身份主轴: 夜校生',
    '收入消费与居住层次: 与同学合租','学业或工作态度: 兼职补贴学费','空间爱好: 逛唱片店、河边慢跑',
    '居住大带: A01（合租方便）','学校大带: A01（就近听课）','工作大带: A01（方便值夜班）',
    '休闲大带: A01（下课慢跑）','=== END ==='].join('\n');
  const workflow=createAnchorWorkflow({modalState:state,dom:{},requests:{customSender:({messages})=>{
    trace.push(messages);return {content:trace.length===1 ? areaReply : '=== CANDIDATES ===\n角色全名: 遥\n住处候选1: 无\n=== END ==='};
  }},getContext:()=>({}),getCatalog:()=>catalog,getEngine:()=>({data}),currentSettings:()=>({}),
    resolvePlannerApi:()=>({config,binding:'test'}),setStatus:()=>{},render:()=>{}});
  await workflow.runStep2AreaSuggest();
  assert.equal(state.step2Phase,'slots');
  assert.equal(state.stageTone,'校园合流。');
  assert.equal(state.suggestedCharacters[0].identity,'夜校生');
  const first=trace[0].map(m=>m.content).join('\n');
  for (const expected of [world.content,person.content,'<fictional_stage>','联合学院','请在联合学院生活。']) assert.ok(first.includes(expected),expected);
  state.stageTone='确认后，全城改为夜校作息。';
  const reviewed=state.suggestedCharacters[0];
  reviewed.identity='夜班助教';
  reviewed.hobbies='收旧乐谱、在河边听鸟';
  reviewed.prefText='下班后步行回家';
  const preview=await workflow.previewRequest('places');
  await workflow.runStep3CandidatesPropose();
  assert.equal(trace.length,2);
  assert.deepEqual(trace[1],preview.messages);
  const sent=trace[1].map(m=>m.content).join('\n');
  for(const value of [state.stageTone,reviewed.identity,reviewed.hobbies,reviewed.prefText,'合租方便','就近听课','方便值夜班','下课慢跑'])
    assert.ok(sent.includes(value),value);
  for(const old of [world.content,person.content,'夜校生','校园合流。']) assert.ok(!sent.includes(old),old);

  const store=new Map(),storage={setItem:(key,value)=>store.set(key,value),getItem:key=>store.get(key)};
  state.chatSignature='会话甲'; state.reviewCharacterName=reviewed.name;
  saveAnchorDraft(state,storage);
  const restored={};
  restoreAnchorDraft(restored,readAnchorDraft('会话甲',storage),{});
  assert.equal(restored.stageTone,state.stageTone);
  assert.equal(restored.reviewCharacterName,'遥');
  assert.deepEqual(restored.suggestedCharacters,state.suggestedCharacters);
  restoreAnchorDraft(restored,{suggestedCharacters:[{name:'旧人物',profile:'旧的单行画像'}]}, {stageTone:'',reviewCharacterName:''});
  assert.equal(restored.stageTone,'');
  assert.equal(restored.suggestedCharacters[0].profile,'旧的单行画像');
});
