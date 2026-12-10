import test from 'node:test';
import assert from 'node:assert/strict';
import {createAnchorWorkflow, anchorBatchConnection} from '../src/cast-anchor-modal-workflow.js';
import {materializeCandidateSelection, proposeCharacterAnchorCandidates} from '../src/cast-anchor-candidates.js';
import {resolveSubApiSlotConfig, writeSubApiPresetKey} from '../src/sub-api-client.js';

import {parseSuggestedLargeAreasResponse} from '../src/cast-anchor-area-suggestion.js';
import {parseAnchorWorldbookText} from '../src/cast-character-reader.js';
import {buildAnchorWorldbookEntryText} from '../src/cast-anchor-worldbook.js';
import {collectCastAnchors} from '../ui/map-cast-roster-rows.js';

function setup() {
  const memory=new Map();
  const storage={getItem:key=>memory.get(key) || null,setItem:(key,value)=>memory.set(key,value)};
  const preset={id:'first',viaTavern:false,url:'https://old.example.invalid/v1',model:'old',maxTokens:12000};
  const settings={subApiPresets:[preset,{...preset,id:'other'}],subApiBindings:{anchorPlanner:'custom:first'}};
  writeSubApiPresetKey('first','test-key-1',storage);
  const resolve=()=>resolveSubApiSlotConfig(settings,'anchorPlanner',null,storage);
  return {storage,preset,settings,resolve};
}

function delayedTransport(reply) {
  const calls=[];
  const started=Promise.withResolvers(), next=Promise.withResolvers();
  async function fetcher(url,init) {
    const body=JSON.parse(init.body);
    calls.push({url:String(url),model:body.model,key:new Headers(init.headers).get('authorization'),tokens:body.max_tokens});
    if(calls.length===1){started.resolve(); await next.promise;}
    return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:reply(calls.length)}}]}),
      {headers:{'content-type':'application/json'}});
  }
  return {calls,fetcher,started:started.promise,release:next.resolve};
}

for(const action of ['删除','改挂','原编号更新']){
  test(`据点向导的61条目录单次发送，在途时${action}预设，已发送的请求用原连接完成`,async()=>{
    const {resolve,preset,settings,storage}=setup(), statuses=[];
    settings.subApiBindings = {worldbookClassifier:'custom:first',anchorPlanner:'custom:other'};
    const entries=Array.from({length:61},(_,i)=>({bookName:'书',uid:i,entryKey:'书::'+i,light:'blue',title:'词条'+i}));
    const modalState={wbEntries:entries,wbFilter:'all',aiQuickTags:new Map()};
    const tx=delayedTransport(()=>'B1|校园生活圈|0-60');
    const workflow=createAnchorWorkflow({modalState,dom:{},requests:{},currentSettings:()=>settings,fetcher:tx.fetcher,keyStorage:()=>storage,
      getContext:()=>null,resolvePlannerApi:()=>{try{return resolve()}catch{return null}},
      setStatus:(text,tone)=>statuses.push({text,tone}),render(){}});
    const run=workflow.runAiQuickClassify({forceRefresh:true});
    await tx.started;
    if(action==='删除')settings.subApiPresets.shift();
    else if(action==='改挂')settings.subApiBindings.worldbookClassifier='custom:other';
    else {
      Object.assign(preset,{url:'https://new.example.invalid/v1',model:'new',maxTokens:14000});
      writeSubApiPresetKey('first','test-key-2',storage);
    }
    tx.release();await run;
    assert.deepEqual(tx.calls[0],{url:'https://old.example.invalid/v1/chat/completions',model:'old',key:'Bearer test-key-1',tokens:12000});
    assert.equal(tx.calls.length,1);
    assert.equal(modalState.aiQuickTags.size,61);
    assert.equal(statuses.at(-1).tone,'ok');
  });
}

test('四人候选整批单发，在途时改挂预设，原连接仍一次收回四人',async()=>{
  const {resolve,settings}=setup();
  const names=['春','夏','秋','冬'];
  const area={areaKey:'demo',label:'试验区',kind:'flat_bucket',entity:{id:'area',name:'试验区',livingAreaRole:'small'},directLeaves:[]};
  const tx=delayedTransport(()=>names.map(name=>[
    '=== CANDIDATES ===', '角色全名: '+name,'单位类型: 无','住处候选1: B01 | 住处','=== END ===',
  ].join('\n')).join('\n'));
  const run=proposeCharacterAnchorCandidates({readBatchApi:anchorBatchConnection(resolve().binding,resolve),
    fetcher:tx.fetcher,catalog:{browsePage:async()=>({items:[]})},
    targetCharacters:names.map(name=>({name,boundAreaKeys:['demo']})),selectedAreas:[area]});
  await tx.started;
  settings.subApiBindings.anchorPlanner='custom:other';
  tx.release();
  const result=await run;
  assert.equal(tx.calls.length,1);
  assert.deepEqual(result.candidateSets.map(row=>row.name),names);
  assert.deepEqual(result.missingCharacterNames,[]);
  assert.equal(result.lastErrorMessage,'');
  assert.equal(result.truncated,false);
});

const sampleNodes = new Map(['住宅街','学校','书店','公园','车站','食堂'].map((name,i) => {
  const code = i ? 'P00'+i : 'B01';
  return [code,{code,kind:i ? 'venue':'subzone',entity:{id:code,name,kind:i ? 'named_place':'life_area',livingAreaRole:i ? '' : 'small'},standardPath:'试验区·'+name}];
}));
const sampleAreas = [{areaKey:'K1',label:'北区'},{areaKey:'K2',label:'南区'}];
function sampleBatch({targetCharacters}) {
  return {batchAreas:sampleAreas,drilldown:{nodeByCode:sampleNodes,stats:{}},
    messages:[{role:'user',content:targetCharacters.map(c => c.name).join('、')}]};
}
function sampleReply(name) {
  const fields = name === '完全留空' ? ['住处候选: 无','学校候选: 无','工作候选: 无','常去候选: 无'] :
    ['住处候选1: B01','学校候选1: P001 | 故事称呼=故事学院 | 就读','工作候选1: P002 | 周末兼职',
     '常去候选1: P003','常去候选2: P004','常去候选3: P005'];
  return ['=== CANDIDATES ===','角色全名: '+name,...fields,'=== END ==='].join('\n');
}

test('四项独立选填，从片区到三处常去、世界书回读及地图名录',async()=>{
  const selection = parseSuggestedLargeAreasResponse(['=== CHAR_AREA ===','角色全名: 同时上学打工',
    '居住大带: 无','学校大带: A01','工作大带: A02','休闲大带: 无','=== END ==='].join('\n'),
    new Map([['A01',sampleAreas[0]],['A02',sampleAreas[1]]])).characters[0];
  assert.deepEqual([selection.homeAreaKeys,selection.schoolAreaKeys,selection.workAreaKeys,selection.leisureAreaKeys],[[],['K1'],['K2'],[]]);
  const names=['同时上学打工','完全留空','春','夏','秋'];
  let sends=0;
  const result=await proposeCharacterAnchorCandidates({selectedAreas:sampleAreas,targetCharacters:names.map(name=>({name})),
    prepareBatch:sampleBatch, customSender:async({messages})=>{
      sends++;return messages.at(-1).content.split('、').map(sampleReply).join('\n');
    }});
  assert.equal(sends,1);
  assert.deepEqual(result.candidateSets.map(c=>c.name),names);
  const [student,empty]=result.candidateSets;
  student.selectedHangoutIndices=[0,1,2];
  const fields=parseAnchorWorldbookText(buildAnchorWorldbookEntryText([student,empty].map(materializeCandidateSelection)));
  assert.equal(fields[0].school.storyName,'故事学院');
  assert.equal(fields[0].work.note,'周末兼职');
  assert.deepEqual(collectCastAnchors({anchoredCharacters:fields}).map(x=>x.kind),['住处','学校','工作','常去','常去','常去']);
  assert.deepEqual([fields[1].home,fields[1].school,fields[1].work,fields[1].hangouts],[null,null,null,[]]);
  student.selectedHomeIdx=-1;student.selectedSchoolIdx=-1;student.selectedWorkIdx=-1;student.selectedHangoutIndices=[];
  const cleared=materializeCandidateSelection(student);
  assert.deepEqual([cleared.home,cleared.school,cleared.work,cleared.hangouts],[null,null,null,[]]);
});

test('上游确认输入过长才拆，缩小后不串人，普通错误不重发',async()=>{
  const names=['春','夏','秋','冬','雪'];
  const inputs={selectedAreas:sampleAreas,targetCharacters:names.map(name=>({name})),prepareBatch:sampleBatch,
    subApiConfig:{mode:'custom_direct',viaTavern:false,url:'https://demo.example.invalid/v1',model:'test',stream:true}};
  const attempts=[];
  const result=await proposeCharacterAnchorCandidates({...inputs,fetcher:async(url,init)=>{
    const group=JSON.parse(init.body).messages.at(-1).content.split('、');
    attempts.push(group.length);
    if(group.length===5) return Response.json({error:{code:'context_length_exceeded',message:'Too many tokens.'}},{status:400});
    return Response.json({choices:[{message:{content:[...group.map(sampleReply),sampleReply('多报名字')].join('\n')},finish_reason:'stop'}]});
  }});
  assert.deepEqual(attempts,[5,3,2]);assert.deepEqual(result.candidateSets.map(c=>c.name),names);
  let failures=0;
  await assert.rejects(()=>proposeCharacterAnchorCandidates({...inputs,customSender:async()=>{failures++;throw Error('服务繁忙');}}),/服务繁忙/);
  assert.equal(failures,1);
});
