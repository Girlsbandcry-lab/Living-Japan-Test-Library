import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkbenchProjects, migrateDraftNamespace} from '../ui/workbench-projects.js';
import {stageWorkbenchItems,importWorkbenchItems} from '../src/workbench-staging.js';
import {DEFAULT_STAGE_PROSE_STYLE} from '../src/workbench-prose-style.js';
import {validateContentFile} from '../src/content-file.js';

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return {promise,resolve};
}

function workshopView({fetcher,workshop} = {}) {
  const state = {projects:new Map()};
  const json = value => ({ok:true,json:async()=>value});
  const projects = createWorkbenchProjects({
    state, boardMapId:'japan', hostWin:{}, bridge:{
      workshop, context:{}, fetcher:fetcher || (async () => json({entries:{}})),
    }, notify(){}, syncSaveBeacon(){}, renderChrome(){},
  });
  return {state,projects,async switchTo(key) {
    projects.persistCopilotFieldsOntoDraft(projects.currentDraft());
    state.activeKey = key;
    await projects.syncCopilotStateFromDraft(projects.currentDraft());
  }};
}

test('制作台同号跨书勾选按工程恢复，绿灯可独立选用，条目正文不写入工程',async()=>{
  const fetcher=async(url,options)=>{
    const name=JSON.parse(options.body).name;
    return {ok:true,json:async()=>name?{entries:{7:{uid:7,comment:'日常事件',content:name+'私有正文',constant:false,position:1}}}:['甲书','乙书']};
  };
  const one=workshopView({fetcher});
  await one.projects.loadInitialProjects();
  await one.projects.refreshCharacterWorldbook(['甲书','乙书']);
  assert.deepEqual(one.state.charBlueEntries.map(e=>e.checked),[false,false]);
  one.state.charBlueEntries[1].checked=true;
  const draft=one.projects.currentDraft();
  one.projects.persistCopilotFieldsOntoDraft(draft);
  assert.deepEqual(draft.workbenchCopilot.checkedBookKeys,['乙书::7']);
  assert.ok(!JSON.stringify(draft.workbenchCopilot).includes('私有正文'));
  const copy=structuredClone(draft),two=workshopView({fetcher});
  await two.projects.loadInitialProjects();
  two.state.projects.set('reopened',{key:'reopened',draft:copy});
  two.state.activeKey='reopened';
  await two.projects.syncCopilotStateFromDraft(copy);
  assert.deepEqual(two.state.charBlueEntries.map(e=>[e.bookName,e.uid,e.checked]),[['甲书',7,false],['乙书',7,true]]);
});

test('已有待审卡后改工程标识，引用跟随原节点改号，确认补写仍只更新原节点', () => {
  const oldId='@work:sky/first/p0001', newId='@work:sky/second/p0001';
  const draft={authorId:'sky',workId:'first',places:[{id:oldId,name:'旧楼',summary:'旧介绍'}]};
  const cards=stageWorkbenchItems(draft,[{kind:'PLACE',name:'新楼名',summary:'新介绍',targetRef:oldId},
    {kind:'SLICE',name:'晚间',parentRef:oldId,body:'晚间里传出钟声。'}],{targetNodeId:oldId});
  const state={stagingItems:cards,selectedNodeId:oldId,targetNodeForAi:oldId,checklist:[{parent:oldId}]};
  migrateDraftNamespace(draft,'sky','second',state);
  draft.workId='second';
  assert.equal(state.targetNodeForAi,newId);
  assert.equal(state.checklist[0].parent,newId);
  importWorkbenchItems(draft,cards);
  assert.equal(draft.places.length,1);
  assert.deepEqual([draft.places[0].id,draft.places[0].name,draft.places[0].exclusiveEntries[0].title],[newId,'新楼名','晚间']);
});

test('作者切工程后有各自的讨论、待审卡、来源勾选和未发文字，同编号的另一世界书条目不继承勾选', async () => {
  const hold = deferred();
  const fetcher = async (url,options) => {
    const name = JSON.parse(options.body).name;
    if (name === '迟到的角色书') await hold.promise;
    const data = name ? {entries:{0:{uid:0,constant:true,comment:name,content:name+'正文'}}} : [];
    return {ok:true,json:async()=>data};
  };
  const {state,projects,switchTo} = workshopView({fetcher});
  await projects.loadInitialProjects();
  const a = state.activeKey;
  state.aiChatHistory = [{role:'user',text:'甲工程讨论'}];
  state.stagingItems.push({kind:'PLACE',name:'甲地点'});
  state.aiChatInput = '甲的输入';
  state.includeMainStory = true;
  state.stageProseEnabled = false;
  state.stageProseText = '先写门口的声响。';
  state.pickedMap.set('title',{title:'甲来源'});
  state.requestSourcesOpen.discussion = true;
  state.worldNotes = '甲风格';
  state.summaryApprovalOpen = true;
  await projects.refreshCharacterWorldbook('甲角色书');
  state.charBlueEntries[0].checked = false;
  projects.persistCopilotFieldsOntoDraft(projects.currentDraft());
  await projects.createUnsavedWizardProject();
  const b = state.activeKey;
  assert.deepEqual(state.aiChatHistory, []);
  assert.deepEqual(state.stagingItems, []);
  assert.equal(state.pickedMap.size,0);
  assert.equal(state.aiChatInput,'');
  assert.equal(state.includeMainStory,false);
  assert.equal(state.worldNotes,'');
  assert.equal(state.stageProseEnabled,true);
  assert.equal(state.stageProseText,DEFAULT_STAGE_PROSE_STYLE);
  assert.equal(state.summaryApprovalOpen,false);
  await projects.refreshCharacterWorldbook('乙角色书');
  assert.equal(state.charBlueEntries[0].checked,true);
  await switchTo(a);
  assert.equal(state.aiChatHistory[0].text,'甲工程讨论');
  assert.equal(state.stagingItems[0].name,'甲地点');
  assert.equal(state.requestSourcesOpen.discussion,true);
  assert.equal(state.pickedMap.get('title').title,'甲来源');
  assert.equal(state.aiChatInput,'甲的输入');
  assert.equal(state.includeMainStory,true);
  assert.equal(state.worldNotes,'甲风格');
  assert.equal(state.stageProseEnabled,false);
  assert.equal(state.stageProseText,'先写门口的声响。');
  assert.equal(state.summaryApprovalOpen,true);
  assert.equal(state.charBlueEntries[0].checked,false);
  const oldRead = projects.refreshCharacterWorldbook('迟到的角色书');
  await switchTo(b);
  hold.resolve();
  await oldRead;
  assert.equal(state.charBlueEntries[0].content,'乙角色书正文');
  assert.equal(state.charBlueEntries[0].checked,true);
});

test('白描与世界设定分开保存：只迁出旧默认规则，逐字保留作者旧稿和主动清空的白描',async()=>{
  const {projects,state}=workshopView();
  await projects.loadInitialProjects();
  const draft=projects.currentDraft();
  const oldDefault='自然中文白描空间格局、材质细节、照明与动线，禁写空洞抒情套话与人物台词。';
  const personal='  雨城在海堤上。\r\n出入要登记。  ';
  for(const [old,expected] of [[oldDefault,''],[personal,personal]]) {
    draft.workbenchCopilot={worldNotes:old};
    await projects.syncCopilotStateFromDraft(draft);
    assert.equal(state.stageProseEnabled,true);
    assert.equal(state.stageProseText,DEFAULT_STAGE_PROSE_STYLE);
    assert.equal(state.worldNotes,expected);
    state.stageProseEnabled=false;
    state.stageProseText='';
    state.includeMainStory=true;
    projects.persistCopilotFieldsOntoDraft(draft);
    const copy=JSON.parse(JSON.stringify(draft));
    assert.deepEqual(validateContentFile(copy).errors,[]);
    await projects.syncCopilotStateFromDraft(copy);
    assert.equal(state.worldNotes,expected);
    assert.equal(state.stageProseEnabled,false);
    assert.equal(state.stageProseText,'');
    assert.equal(state.includeMainStory,true);
  }
});

test('保存中途换工程，仍写发起时版本，迟返不更改新工程的当前选择和待保存提示', async () => {
  const started = deferred(), release = deferred();
  const files = new Map();
  const workshop = {load:async()=>[],list:()=>[],create:async()=>{started.resolve();await release.promise;},
    update:async(key,write)=>{const file={};write(file);files.set(key,file);}};
  const {state,projects} = workshopView({workshop});
  await projects.loadInitialProjects();
  const draft = projects.currentDraft();
  draft.workId='renamed';
  draft.title='甲保存时的名称';
  const saving=projects.saveCurrentProject();
  await started.promise;
  draft.title='甲的新改动';
  await projects.createUnsavedWizardProject();
  const b=state.activeKey;
  state.dirty=true;
  release.resolve();
  assert.equal(await saving,true);
  assert.equal(state.activeKey,b);
  assert.equal(state.dirty,true);
  assert.equal(files.get(JSON.stringify(['author','renamed'])).title,'甲保存时的名称');
  assert.equal(files.size,1);
});
