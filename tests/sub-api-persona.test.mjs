import assert from 'node:assert/strict';
import test from 'node:test';
import {buildTaskMessages} from '../src/sub-api-preset-frame.js';
import {prepareSubApiMessages} from '../src/sub-api-client.js';
import {buildSubApiProtocolRequest} from '../src/sub-api-protocol.js';
import {buildAreaSuggestionMessages} from '../src/cast-anchor-area-suggestion.js';
import {prepareCandidateBatch} from '../src/cast-anchor-candidates.js';
import {createAnchorBudgetSource} from '../src/cast-anchor-request-budget.js';
import {aiQuickClassifyWorldbookEntries,cachedWorldbookCategories} from '../src/worldbook-categories.js';
import {createSubApiCastExtractor} from '../src/cast-sub-api-runtime.js';
import {buildPreSendMessages} from '../src/pre-send-semantic.js';
import {buildDiscussionTurnMessages,buildStatelessChecklistBatchMessages,buildSurveyEvalMessages,
  buildSummaryDraftMessages,sendIndependentCopilotRequest} from '../src/workbench-copilot.js';

const persona = ' \t从容作答，称呼我为{{user}}。\r\n保留这行尾空格  ';
const settings = {subApiPersonaEnabled:true,subApiPersona:persona};
const rules = '本阶段固有职责';
const source = '【书名和 UID 标题】\n  {{user}} 世界书原文\r\n';
const command = '请处理本轮任务';
const preset = {prompts:[{identifier:'head',role:'user',content:'外框自己的第一份人格'},
  {identifier:'another',role:'assistant',content:'外框自己的第二份人格'}, {identifier:'chatHistory',marker:true},
  {identifier:'tail',role:'system',content:'外框收尾'}]};
const ctx = {chatCompletionSettings:preset,substituteParams:text=>text.replaceAll('{{user}}','宿主替换结果')};

test('用户开启的人格紧贴资料，仅一次；多项预设人格、阶段职责、原文和尾在四种最终协议内保持顺序',()=>{
  const messages = buildTaskMessages({settings,instructions:rules,materials:[source],command});
  const frames = [{mode:'off'}, {mode:'live'}, {mode:'selected',name:'独立预设',selected:['head','another','tail']}];
  const host = {...ctx,getPresetManager:()=>({getCompletionPresetByName:()=>preset})};
  for (const frame of frames) for (const mode of ['default','strict','merge']) {
    const sent = prepareSubApiMessages(messages,host,{presetFrame:frame,promptPostprocess:mode});
    for (const format of ['openai_chat','openai_responses','claude_messages','gemini_interactions']) {
      const {body}=buildSubApiProtocolRequest({format,model:'example',url:'https://unit.invalid/v1',messages:sent});
      const texts=format==='openai_chat' ? body.messages.map(m=>m.content) :
        format==='openai_responses' ? [body.instructions,...body.input.map(m=>m.content)] :
        format==='claude_messages' ? [...body.system.map(m=>m.text),...body.messages.map(m=>m.content)] :
          [...body.systemInstruction.parts.map(p=>p.text),...body.contents.flatMap(m=>m.parts.map(p=>p.text))];
      const all=texts.join('\n\n');
      assert.doesNotMatch(all,/戏外任务助手/);
      const order=frame.mode==='off' ? [rules,persona,source,command] :
        ['外框自己的第一份人格','外框自己的第二份人格',rules,persona,source,command,'外框收尾'];
      let previous=-1;
      for(const item of order) {const next=all.indexOf(item);assert(next>previous,format+' '+frame.mode+' '+item);previous=next;}
      assert.equal(all.split(persona).length,2);
      assert.doesNotMatch(all,/宿主替换结果/);
      assert.equal(sent[0].role,'system');
    }
  }
  const legacy=buildTaskMessages({instructions:rules,materials:[source],command});
  const stored={subApiPersona:persona,subApiPersonaEnabled:false};
  assert.deepEqual(buildTaskMessages({settings:stored,instructions:rules,materials:[source],command}),legacy);
  assert.deepEqual(buildTaskMessages({settings:{subApiPersona:persona},instructions:rules,materials:[source],command}),legacy);
  assert.equal(stored.subApiPersona,persona);
  const disabled=prepareSubApiMessages(legacy,host,{presetFrame:frames[2],promptPostprocess:'strict'});
  assert.ok(disabled[0].content.includes('外框自己的第一份人格') && disabled[0].content.includes('外框自己的第二份人格'));
  for(const empty of ['', ' \r\n\t ', null]) assert.deepEqual(buildTaskMessages({settings:{subApiPersonaEnabled:true,subApiPersona:empty},instructions:rules,materials:[source],command}),legacy);
});

test('制作台四阶段、发前轻语义和角色各步从同一个用户设置取人格，预算预览会更新',async()=>{
  for(const build of [buildDiscussionTurnMessages, buildStatelessChecklistBatchMessages, buildSurveyEvalMessages, buildSummaryDraftMessages]) {
    const rows=build({settings,batchRows:[{kind:'PLACE',name:'示例地点'}]});
    assert.ok(rows[1].content.endsWith(persona));
    assert.equal(rows[1].role,'system');
    assert.equal(rows.filter((_,i)=>i!==1).some(m=>m.content.includes(persona)),false);
  }
  const semantic=buildPreSendMessages({settings,originalInput:'原始输入',candidates:[],floors:{texts:[]},castState:{}});
  assert.ok(semantic[1].content.endsWith(persona));
  assert.equal(semantic[1].role,'system');
  const area={areaKey:'a',code:'A01',label:'示例区',kind:'flat_bucket',entity:{id:'a',name:'区'},directLeaves:[]};
  const input={settings:{...settings},selectedAreas:[area],targetCharacters:[{name:'甲',boundAreaKeys:['a']}],
    catalog:{browsePage:async()=>({items:[]})}};
  const budget=createAnchorBudgetSource({areaRequestInput:()=>input,candidateRequestInput:()=>input,buildAreaSuggestionMessages,
    prepareCandidateBatch,context:()=>null,config:()=>({presetFrame:{mode:'off'},promptPostprocess:'default'})});
  for(const stage of ['areas','places']) assert.ok((await budget.previewRequest(stage)).messages[1].content.endsWith(persona));
  input.settings.subApiPersona='另一种说话风格';
  assert.ok((await budget.previewRequest('places')).messages[1].content.endsWith(input.settings.subApiPersona));
  input.settings.subApiPersonaEnabled=false;
  assert.ok((await budget.previewRequest('places')).messages.every(m=>!m.content.includes(input.settings.subApiPersona)));
});

test('已落地回复唤醒独立角色定位时，实际发送的场外任务规则、人格、角色参考和最新正文顺序不变',async()=>{
  const reply='新正文：葵在车站等待朋友。';
  const ctx={chatId:'新测试',chat:[{is_user:true,mes:'上条输入'},{is_user:false,mes:reply,swipe_id:0,swipes:[reply]}],
    ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'only'}]}};
  const prefs={...settings,castSourceMode:'sub_api',subApiBindings:{postReplyCast:'st_profile:only'},
    taskSystemPrompts:{castExtract:'测试场外规则'}};
  let sent;
  const extractor=createSubApiCastExtractor({getContext:()=>ctx,getStore:()=>({read:()=>({livingJapanSettings:prefs})}),
    tracker:{getState:()=>({clockLabel:'08:10',hasMainStage:true,mainLocationLabel:'车站'}),readActiveCharacters:async()=>({anchoredCharacters:[]})},
    customSender:request=>{sent=request.messages;return {content:'<ljworld_cast>\n葵 | 在场 | 等候\n</ljworld_cast>'};}});
  await extractor.onGenerationEnded({requestType:'normal',replyTarget:{chatId:ctx.chatId,floorIndex:1,swipeId:0,text:reply}});
  assert.ok(sent);
  const text=sent.map(m=>m.content).join('\n');
  const markers=['测试场外规则',persona,'<scene_context>',reply];
  assert.deepEqual(markers.map(str=>text.indexOf(str)),markers.map(str=>text.indexOf(str)).toSorted((a,b)=>a-b));
  assert.ok(markers.every(str=>text.includes(str)));
  assert.equal(text.split(persona).length,2);
});

test('角色向导与制作台分类均只送系统规则和目录；人格保持字面且变化后可复用既有分类',async()=>{
  const options={...settings,taskSystemPrompts:{worldbookCatalog:'本次分类规则'},
    subApiPresets:[{id:'demo',presetFrame:{mode:'live'},promptPostprocess:'default'}]};
  const entries=[{entryKey:'示例书::0',bookName:'示例书',uid:0,light:'blue',title:'标题',keys:['字'],content:'不能出现的私有正文'}];
  const data=new Map(),storage={getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)};
  const host={get chat(){throw Error('目录分类触碰聊天');},get chatCompletionSettings(){throw Error('目录分类触碰预设');}};
  const packets=[];
  const sender=request=>{packets.push(request.messages);return 'B1|日常|0';};
  const shared={entries,settings:options,context:host,storage};
  await aiQuickClassifyWorldbookEntries({...shared,subApiConfig:{mode:'custom_direct',presetFrame:{mode:'live'}},customSender:sender});
  await aiQuickClassifyWorldbookEntries({...shared,forceRefresh:true,send:req=>sendIndependentCopilotRequest({
    ...req,settings:options,context:host,profileId:'custom:demo',customSender:sender})});
  assert.equal(packets.length,2);
  for (const packet of packets) {
    const all=packet.map(m=>m.content).join('\n\n');
    assert.equal(packet[0].role,'system');
    const order=['本次分类规则','书号|分类名|UID列表',persona,'<worldbook_catalog>','示例书\n0|标题|蓝|字','</worldbook_catalog>','请按书号'];
    const positions=order.map(part=>all.indexOf(part));
    assert.ok(positions.every((at,i)=>at>=0 && (!i || at>positions[i-1])));
    assert.doesNotMatch(all,/不能出现的私有正文|外框开场/);
  }
  const off={...options,subApiPersonaEnabled:false};
  await aiQuickClassifyWorldbookEntries({...shared,settings:off,forceRefresh:true,send:sender});
  assert.ok(packets[2][0].content.startsWith('本次分类规则'));
  assert.ok(!packets[2].some(m=>m.content.includes(persona)));
  const catalogue=packet=>packet.map(m=>m.content).join('\n').match(/<worldbook_catalog>[\s\S]+?<\/worldbook_catalog>/u)?.[0];
  assert.equal(catalogue(packets[2]),catalogue(packets[0]));
  assert.equal(cachedWorldbookCategories(entries,{...options,subApiPersona:'语气已改'},storage).get('示例书::0'),'日常');
});
