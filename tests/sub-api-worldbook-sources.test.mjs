import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isMainStoryTimeRule,livingJapanMacroKind} from '../src/sub-api-worldbook-sources.js';
import {worldbookPickerEntries,createCastBookCache,isInternalLivingJapanEntry} from '../src/cast-character-reader.js';
import {assembleCharacterDossierText,assembleSteppedWorldbookDossier} from '../src/cast-anchor-area-suggestion.js';
import {saveAnchorsToCharacterPrimaryWorldbook} from '../src/cast-anchor-worldbook.js';
import {captureWorkbenchRequest} from '../src/workbench-request.js';
import {computeCopilotTokenBudget,buildDiscussionTurnMessages,buildSurveyEvalMessages} from '../src/workbench-copilot.js';
import {assembleCopilotPrompt} from '../src/workbench-protocol.js';
import {aiQuickClassifyWorldbookEntries,cachedWorldbookCategories} from '../src/worldbook-categories.js';
import {createCalibrationFrame} from '../src/calibration-frame.js';
import {postReplyMaterials} from '../src/cast-post-reply-material.js';

const companion = '【Living Japan】世界书_自带时间地点栏和展开宏位置';
const sample = JSON.parse(readFileSync(new URL('../data/'+companion+'.json',import.meta.url),'utf8'));
const historyText = '<time_loc>\nTime：09:10\nLocation：空港\nWeather：雨\n</time_loc>';
const rule = {uid:0,bookName:'角色书',comment:'【Living Japan】time_loc时间栏A',content:'TIME_RULE_BODY',checked:true};
const stage = {uid:1,bookName:'角色书',comment:'已改名的输出模板',livingJapanOwned:'time-loc-rule',content:'STAGE_RULE_BODY',checked:true};
const note = {uid:2,bookName:'角色书',comment:'time_loc时间栏A · 我的航行笔记',content:historyText,checked:true};
const rows = [rule,stage,note].map(e=>({...e,title:e.comment,entryKey:e.bookName+'::'+e.uid,light:'blue',constant:true}));
const marker = /TIME_RULE_BODY|STAGE_RULE_BODY/u;
const requestTexts = messages => messages.map(m=>m.content).join('\n');

test('正式 A/B、修补标记和新增模板只从副 AI 来源移出，题词池须有来源，普通时地记录可以选',async()=>{
  const legacy = Object.values(sample.entries);
  for (const row of legacy.filter(e=>e.comment.startsWith('【必开二选一】'))) {
    assert.equal(isMainStoryTimeRule(row,'角色书'),true);
  }
  const pool = legacy.find(e=>e.comment.includes('random池'));
  assert.equal(isMainStoryTimeRule(pool,companion),true);
  assert.equal(isMainStoryTimeRule(pool,'自选角色书'),false);
  assert.equal(isMainStoryTimeRule({...note,livingJapanOwned:'time'}),true);
  assert.equal(isMainStoryTimeRule({title:'【Living Japan】time_loc时间栏·当前舞台'}),true);
  assert.equal(isMainStoryTimeRule(note),false);
  const book = {entries:rows};
  const saved = structuredClone(book);
  assert.deepEqual(worldbookPickerEntries('角色书',book).map(e=>e.uid),[2]);
  const snap = await createCastBookCache().read('角色书',{loadWorldInfo:async()=>book});
  assert.deepEqual(snap.constantEntries.map(e=>e.uid),[2]);
  assert.deepEqual(snap.loreEntries.map(e=>e.uid),[2]);
  assert.deepEqual(book,saved);
});

test('角色剧情里提到宏、据点标签或已经发生的时地不会失去取材资格，也不会使普通绑定书改绑',async()=>{
  const ordinary={uid:7,comment:'time_loc',content:historyText};
  const quotation={uid:8,comment:'展品标签',content:'故事道具 [角色常驻活动据点] 刻着 {{livingjapan}} 和 {{ljworldcast}}。'};
  const shell={uid:9,comment:'宏',content:'---\n\n{{livingjapan}}\n\n---'};
  assert.ok(isInternalLivingJapanEntry(shell));
  assert.equal(livingJapanMacroKind(shell),'macro');
  assert.equal(livingJapanMacroKind({comment:'【固定】Living Japan 宏展开位置',content:'开头\n{{livingjapan}}\n尾声'}),'macro');
  assert.equal(livingJapanMacroKind({livingJapanOwned:'locator',content:'置入 {{ljworldcast}}'}),'locator');
  assert.equal(livingJapanMacroKind({...shell,livingJapanOwned:'macro',content:'宏已经移除'}),'');
  assert.equal(livingJapanMacroKind(quotation),'');
  assert.ok(!isInternalLivingJapanEntry(ordinary));
  assert.ok(!isInternalLivingJapanEntry(quotation));
  assert.deepEqual(worldbookPickerEntries('普通角色书',{entries:[ordinary,quotation,shell]}).map(e=>e.uid),[7,8]);
  const byName=new Map([['普通角色书',{entries:{7:ordinary,9:shell}}]]);
  const context={characterId:0,characters:[{name:'小森',data:{extensions:{world:'普通角色书'}}}],
    getWorldInfoNames:()=>[...byName.keys()],loadWorldInfo:async name=>byName.get(name),
    saveWorldInfo:async(name,book)=>byName.set(name,book)};
  const result=await saveAnchorsToCharacterPrimaryWorldbook({context,doc:null,characterAnchors:[{name:'小森',home:{path:'港口'}}]});
  assert.equal(result.bookName,'普通角色书');
  assert.equal(result.createdNewBook,false);
  assert.deepEqual(byName.get('普通角色书').entries[7],ordinary);
});

test('分类输入和缓存签名按同一目录计算，无可用条目不发请求',async()=>{
  let stored, calls=0;
  const storage={getItem:()=>stored,setItem:(_,v)=>stored=v};
  const send=async({messages})=>{
    calls++;
    assert.ok(messages[1].content.includes('<worldbook_catalog>\n[B1] 角色书\n2|'+note.comment+'|蓝|\n</worldbook_catalog>'));
    assert.doesNotMatch(requestTexts(messages),marker);
    assert.ok(!requestTexts(messages).includes(historyText));
    return 'B1|行程|2';
  };
  const result=await aiQuickClassifyWorldbookEntries({entries:rows,storage,send});
  assert.deepEqual([...result],[['角色书::2','行程']]);
  assert.deepEqual([...cachedWorldbookCategories(rows,null,storage)],[...result]);
  assert.doesNotMatch(stored,/已改名的输出模板|【Living Japan】time_loc/u);
  await aiQuickClassifyWorldbookEntries({entries:rows.slice(0,2),forceRefresh:true,storage,send});
  assert.equal(calls,1);
});

test('旧工程勾选快照生成目录、预算、复制、侧聊和角色设定前按条目过滤，保留自由输入',()=>{
  const state={discussionStarted:true,charBlueEntries:rows,workshopSummaryEntries:rows,userMessage:'',pickedMap:new Map()};
  const saved=structuredClone(rows);
  const survey=captureWorkbenchRequest('survey',state,{});
  assert.deepEqual(survey.input.bookTitles,[note.comment]);
  assert.ok(!requestTexts(buildSurveyEvalMessages(survey.input)).includes(rule.comment));
  const full=captureWorkbenchRequest('discussion',state,{},{userMessage:'自由记录 '+historyText});
  assert.deepEqual(full.input.blueEntries.map(e=>e.uid),[2]);
  assert.deepEqual(full.input.workshopSummaryEntries.map(e=>e.uid),[2]);
  const onlyNote={...state,charBlueEntries:[rows[2]],workshopSummaryEntries:[rows[2]]};
  assert.equal(full.loreTokens,captureWorkbenchRequest('discussion',onlyNote,{}).loreTokens);
  assert.deepEqual(computeCopilotTokenBudget(state),computeCopilotTokenBudget(onlyNote));
  for (const text of [
    requestTexts(buildDiscussionTurnMessages({...full.input,blueEntries:rows,workshopSummaryEntries:rows})),
    assembleCopilotPrompt({blueEntries:rows,workshopSummaryEntries:rows}),
    assembleCharacterDossierText({cards:[{name:'角色',constantEntries:rows}],persona:{name:'作者',loreEntries:rows}},{includePersona:true}),
    assembleSteppedWorldbookDossier({worldEntries:rows,characterEntries:rows,includePersona:true,persona:{name:'作者',loreEntries:rows}}),
  ]) {
    assert.doesNotMatch(text,marker);
    assert.ok(text.includes(historyText));
  }
  assert.deepEqual(rows,saved);
});

test('最终激活/EJS与数据库逐条取材，主聊原包与已经发生的时地原文保留，回复后旧快照同样筛除',async()=>{
  const source=rows.map(e=>({...e,world:e.bookName}));
  const recap={uid:3,world:'数据库',comment:'TavernDB-ACU-OutlineTable',content:'纪要\n'+historyText};
  const frame=createCalibrationFrame();
  frame.rememberSources({characterLore:source,globalLore:[recap]});
  const entries=new Map([...source,recap].map(e=>[e.uid,e]));
  frame.markFinalScan({state:{next:0},activated:{entries}});
  const payload={messages:[{role:'system',content:[...entries.values()].map(e=>e.content).join('\n')+frame.anchor}]};
  frame.confirm([...entries.values()]);
  const captured=frame.inspect(payload);
  assert.deepEqual(captured.activatedLore.map(e=>e.uid),[2]);
  assert.equal(captured.databaseSummary,'['+recap.comment+']\n'+recap.content);
  assert.ok(payload.messages[0].content.includes(rule.content));
  assert.ok(payload.messages[0].content.includes(stage.content));
  const worldContext={...captured,activatedLore:source};
  const {slots}=await postReplyMaterials({chat:[],floorIndex:0,worldContext,castState:{characters:[]}});
  assert.doesNotMatch(Object.values(slots).join('\n'),marker);
  assert.ok(Object.values(slots).join('\n').includes(historyText));
});
