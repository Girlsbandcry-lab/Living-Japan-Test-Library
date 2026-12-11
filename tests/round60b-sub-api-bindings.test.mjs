import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SUB_API_FUNCTION_SLOTS, SUB_API_PROFILE_UNAVAILABLE, UNBOUND_SUB_API_ERROR, UNBOUND_SUB_API_LABEL,
  normalizeSubApiBindings, subApiProfileInventory, validSubApiBinding,
} from '../src/sub-api-bindings.js';
import {
  deleteSubApiPresetKey, normalizeSubApiPresets, resolveSubApiSlotConfig, sendSubApiRequest, writeSubApiPresetKey,
} from '../src/sub-api-client.js';
import { listCopilotConnectionProfiles, sendIndependentCopilotRequest } from '../src/workbench-copilot.js';
import { createWorkbenchCopilot } from '../ui/workbench-copilot-actions.js';
import { createWorkbenchProjects } from '../ui/workbench-projects.js';

const a = { id:'a', name:'甲', viaTavern:false, model:'model-a', url:'https://a.invalid/v1', sendTemperature:true, temperature:0.2 };
const b = { id:'b', name:'乙', model:'model-b', url:'https://b.invalid/v1', temperature:0.8 };
const messages = [{role:'user', content:'一次隔离调用'}];
const exactError = message => error => error.message === message;
function contextWith(profiles) {
  const sends = [];
  const main = [];
  const context = {
    extensionSettings:{connectionManager:{ profiles }},
    chatCompletionSettings:{chat_completion_source:'openai', openai_model:'main'},
    ConnectionManagerRequestService:{
      getSupportedProfiles:() => profiles,
      sendRequest:async id => { sends.push(id); return {content:'named'}; },
    },
    ChatCompletionService:{processRequest:async () => {main.push(true); return {content:'main'};}},
  };
  return {context,sends,main};
}

test('五个功能的有效绑定、目录继承优先级，显式空、已删或保留字均持久脱挂，重建同名预设不复活', () => {
  const known = subApiProfileInventory(contextWith([{id:'host'}]).context);
  for (const slot of SUB_API_FUNCTION_SLOTS) {
    for (const ref of ['', 'custom:lost','st_profile:lost','st_profile:__active__','__active__']) {
      const saved = normalizeSubApiBindings({[slot]:ref}, [a,b], null, known);
      assert.equal(saved[slot],'');
      for (const other of SUB_API_FUNCTION_SLOTS.filter(s => s !== slot)) {
        const inheritedDetached = other === 'worldbookClassifier' && ['anchorPlanner','authorWorkbench'].includes(slot);
        assert.equal(saved[other],inheritedDetached ? '' : 'custom:a');
      }
      const reopened = normalizeSubApiBindings(JSON.parse(JSON.stringify(saved)), [b,{...a,id:'lost'}], null, known);
      assert.equal(reopened[slot],'');
      assert.throws(() => resolveSubApiSlotConfig({subApiBindings:reopened,subApiPresets:[b]},slot),exactError(UNBOUND_SUB_API_ERROR));
    }
  }
  assert.deepEqual(normalizeSubApiPresets([], {mode:'custom_direct',url:a.url}),[]);
  assert.equal(normalizeSubApiBindings(undefined, [], null, known).anchorPlanner,'st_profile:host');
  assert.equal(normalizeSubApiBindings(undefined, [a], {mode:'st_profile',profileId:'lost'}, known).anchorPlanner,'');
});

test('宿主目录独立快照只取公开展示字段；服务未就绪保留引用且所有发网与自定义发送器均零次', async () => {
  const hostRows = [{id:'host',name:'方案',model:'模型',password:'should-never-copy'}];
  const {context,sends,main} = contextWith(hostRows);
  const snapshot = subApiProfileInventory(context);
  hostRows[0].id = 'new';
  hostRows.splice(0,1);
  assert.equal(snapshot.profiles[0].id,'host');
  assert.ok(!Object.hasOwn(snapshot.profiles[0],'password'));
  const settings = {subApiPresets:[a],subApiBindings:{authorWorkbench:'st_profile:host'}};
  let injected = 0;
  const customSender = () => { injected++; return {content:'unexpected'}; };
  for (const failure of ['missing','throws','empty-unready','disabled']) {
    const cm = context.ConnectionManagerRequestService;
    cm.getSupportedProfiles = failure === 'throws' ? () => { throw new Error('waiting'); } : () => [];
    context.extensionSettings = {disabledExtensions:failure === 'disabled' ? ['connection-manager'] : [],
      connectionManager: failure === 'empty-unready' ? {} : {profiles:[]}};
    const current = subApiProfileInventory(context);
    assert.equal(validSubApiBinding('st_profile:host',[a],current),failure === 'missing' ? '' : 'st_profile:host');
    const error = exactError(failure === 'missing' ? UNBOUND_SUB_API_ERROR : SUB_API_PROFILE_UNAVAILABLE);
    for (const external of [null, customSender]) {
      await assert.rejects(sendIndependentCopilotRequest({context,settings,profileId:'st_profile:host',messages,customSender:external}),error);
      await assert.rejects(sendSubApiRequest({context,config:{mode:'st_profile',profileId:'host'},messages,customSender:external}),error);
    }
  }
  assert.deepEqual([sends.length,main.length,injected],[0,0,0]);
});

test('制作台显式主副隔离，现代工程不走主通道，历史显式主连接仍可用', async () => {
  const {context,sends,main}=contextWith([{id:'host'}]);
  const settings={subApiPresets:[a,b],subApiBindings:{authorWorkbench:'st_profile:host'}};
  let external=0;
  for(const profileId of ['custom:gone','st_profile:gone','__active__','']) {
    await assert.rejects(sendIndependentCopilotRequest({context,settings,profileId,messages,customSender:()=>{external++;}}),
      exactError(UNBOUND_SUB_API_ERROR));
  }
  const result=await sendIndependentCopilotRequest({context,settings,profileId:'st_profile:host',messages,stream:false});
  assert.equal(result.content,'named');
  assert.equal(listCopilotConnectionProfiles(context,settings).profiles.some(p => p.id === '__active__'),false);
  await sendIndependentCopilotRequest({context,profileId:'__active__',messages,stream:false});
  assert.deepEqual([sends,main.length,external],[['host'],1,0]);
});

test('在途自填请求保留原地址、凭据、模型和温度；删除后下一次调用被拒', async () => {
  const local = new Map();
  const storage = {getItem:k=>local.get(k),setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)};
  writeSubApiPresetKey(a.id,'test-snapshot-only',storage);
  const settings={subApiPresets:[a,b],subApiBindings:{postReplyCast:'custom:a'}};
  const selected=resolveSubApiSlotConfig(settings,'postReplyCast',null,storage);
  let release;
  const sent=[];
  const fetcher=(url,opts)=>{
    sent.push([url,opts.headers.Authorization,JSON.parse(opts.body)]);
    return new Promise(done=>{release=()=>done({ok:true,text:async()=>JSON.stringify({choices:[{message:{content:'原请求完成'}}]})});});
  };
  const running=sendSubApiRequest({config:selected.config,apiKey:selected.apiKey,messages,fetcher,requireEndMarker:false});
  assert.equal(sent.length,1);
  settings.subApiPresets=[b];
  settings.subApiBindings=normalizeSubApiBindings(settings.subApiBindings,[b]);
  deleteSubApiPresetKey(a.id,storage);
  assert.throws(()=>resolveSubApiSlotConfig(settings,'postReplyCast'),exactError(UNBOUND_SUB_API_ERROR));
  release();
  assert.equal((await running).text,'原请求完成');
  assert.deepEqual(sent.map(([url,auth,body])=>[url,auth,body.model,body.temperature]),[
    ['https://a.invalid/v1/chat/completions','Bearer test-snapshot-only','model-a',0.2],
  ]);
});

test('制作台新建、保存、重开与旧档迁移跟随共享槽，显式空选择保持为空', async () => {
  const {context}=contextWith([{id:'host'}]);
  const settings={subApiPresets:[a,b],subApiBindings:{authorWorkbench:'custom:b'}};
  const disk = new Map();
  const bridge={context,store:{read:()=>({livingJapanSettings:settings})},
    fetcher:async()=>({ok:true,json:async()=>({entries:{}})}),
    workshop:{
      list:()=>[...disk.keys()].map(key=>({key})),
      create:async({authorId,workId})=>disk.set(JSON.stringify([authorId,workId]),{}),
      update:async(key,write)=>write(disk.get(key)),
      read:async key=>structuredClone(disk.get(key)),
      load:async()=>[...disk.keys()].map(key=>({key})),
    }};
  const fresh=()=>{
    const state={projects:new Map(),workshopSummaryEntries:[]};
    const projects=createWorkbenchProjects({state,bridge,boardMapId:'japan',hostWin:{},notify:()=>{},syncSaveBeacon:()=>{},renderChrome:()=>{}});
    return {state,...projects};
  };
  const opened=fresh();
  await opened.loadInitialProjects();
  assert.equal(opened.state.selectedProfileId,'custom:b');
  const first=opened.state.activeKey;
  opened.state.selectedProfileId='custom:a';
  assert.ok(await opened.saveCurrentProject());
  opened.createUnsavedWizardProject();
  assert.equal(opened.state.selectedProfileId,'custom:b');
  assert.ok(await opened.saveCurrentProject());
  const second=opened.state.activeKey;
  const reopened=fresh();
  await reopened.loadInitialProjects();
  assert.equal(reopened.state.selectedProfileId,'custom:b');
  settings.subApiBindings.authorWorkbench='';
  settings.subApiPresets=[b];
  reopened.reconcileSubApiBindings();
  assert.equal(reopened.state.selectedProfileId,'');
  assert.equal(reopened.state.connectionProfiles[0].name,UNBOUND_SUB_API_LABEL);
  assert.ok(await reopened.saveCurrentProject());
  settings.subApiPresets=[a,b];
  const final=fresh();
  await final.loadInitialProjects();
  assert.equal(final.state.selectedProfileId,'');
  assert.equal(disk.get(first).workbenchCopilot.selectedProfileId,'');
  assert.equal(disk.get(second).workbenchCopilot.selectedProfileId,'custom:b');
  settings.subApiBindings.authorWorkbench='custom:b';
  const old = structuredClone(disk.get(second));
  delete old.workbenchCopilot.selectedProfileId;
  await final.syncCopilotStateFromDraft(old);
  assert.equal(final.state.selectedProfileId,'custom:b');
});

function openCopilotAction(action, sender) {
  const eventHandlers = new Map();
  const host = {querySelectorAll:() => [], querySelector:selector => selector === '[data-ai-act="'+action+'"]'
    ? {addEventListener:(event,callback)=>eventHandlers.set(event,callback)} : null};
  const settings = {subApiPresets:[a,b],subApiBindings:{authorWorkbench:'custom:a'}};
  const makeDraft = title => ({title, places:[], workbenchMaterials:[], packKind:'board-addon'});
  let draft = makeDraft('A 工程');
  const reports = [];
  const state = {
    selectedProfileId:'custom:a', connectionProfiles:[], pickedMap:new Map(), availableWorldbooks:[],
    charBlueEntries:[], workshopSummaryEntries:[], aiChatHistory:[{role:'user',text:'等待阶段总结'}],
    checklist:[], stagingItems:[], compileWarnings:[], evalPackSuggestions:[], batchSize:1,
    summaryApprovalOpen:false, aiSubMode:'workspace', surveyCustomText:'', aiStreamingPreview:'',
  };
  const {context} = contextWith([]);
  const ui=createWorkbenchCopilot({
    state, panel:()=>host, shell:host, currentDraft:()=>draft, resolveHostContext:()=>context,
    renderActiveSector:()=>{}, refreshConnectionProfiles:()=>{}, markDirty:()=>{}, notify:t=>reports.push(t),
    bridge:{store:{read:()=>({livingJapanSettings:settings})},copilotSendRequest:sender},
  });
  ui.renderAiPanel();
  return {state,settings,reports,click:()=>eventHandlers.get('click')(),switchDraft:()=>{draft=makeDraft('B 工程');},stop:ui.stopActiveCopilotJob};
}

test('阶段总结失效明确提醒并保留人工审阅；发出后切工程并取消不会在新工程打开旧草稿', async () => {
  let sent=0;
  const detached=openCopilotAction('draft-summary-card',async()=>{sent++;});
  detached.state.selectedProfileId='';
  await detached.click();
  assert.equal(sent,0);
  assert.equal(detached.state.summaryApprovalOpen,true);
  assert.deepEqual(detached.reports,[UNBOUND_SUB_API_ERROR]);
  let release;
  const switching=openCopilotAction('draft-summary-card',()=>new Promise(done=>{release=done;}));
  const task=switching.click();
  switching.switchDraft();
  switching.stop();
  release({content:'A 工程的总结'});
  await task;
  assert.equal(switching.state.summaryApprovalOpen,false);
  assert.equal(switching.state.summaryDraftBody,undefined);
});

test('制作台分批生成时删除原预设或主动换线，均只发第一批，已完成的一批仍保留', async () => {
  for (const change of ['delete','rebind']) {
    const sent=[];
    const ui=openCopilotAction('run-all-checklist-batches',async({profileId})=>{
      sent.push(profileId);
      if(change==='delete') ui.settings.subApiPresets=[b];
      else ui.state.selectedProfileId='custom:b';
      return {content:'=== ITEM: PLACE ===\nNAME: 第一处\nSUMMARY: 站前\n=== BODY ===\n第一处正文\n=== END ==='};
    });
    ui.state.checklist=['第一处','第二处'].map((name,i)=>({id:String(i),kind:'PLACE',name,done:false}));
    ui.click();
    await new Promise(done=>setImmediate(done));
    assert.deepEqual(sent,['custom:a']);
    assert.deepEqual(ui.state.checklist.map(c=>c.done),[true,false]);
    assert.ok(ui.reports.some(message=>message.includes(UNBOUND_SUB_API_ERROR)),ui.reports.join('、'));
  }
});

test('老工程裸酒馆编号接入共享库仍发给原来已指名的连接，删除后下次零发送', async () => {
  const rows=[{id:'old-named',name:'原来的酒馆连接'}];
  const {context,sends,main}=contextWith(rows);
  const settings={subApiPresets:[a],subApiBindings:{authorWorkbench:'custom:a'}};
  const request=()=>sendIndependentCopilotRequest({context,settings,profileId:'old-named',messages,stream:false});
  assert.equal((await request()).content,'named');
  rows.length=0;
  await assert.rejects(request(),exactError(UNBOUND_SUB_API_ERROR));
  assert.deepEqual([sends,main.length],[['old-named'],0]);
});


test('命名连接显式过滤、思考无结束原因与限长分别报告，成功回包保留宿主对应来源的正文', async()=>{
  const {context}=contextWith([{id:'host',api:'custom'}]);
  context.CONNECT_API_MAP={custom:{selected:'openai'}};
  const options={context,config:{mode:'st_profile',profileId:'host'},messages:[{role:'user',content:'目录'}],requireEndMarker:false,stream:false};
  let reply;
  context.ConnectionManagerRequestService.sendRequest=async (id,msgs,limit,params)=>{
    assert.equal(params.extractData,false);
    return reply;
  };
  context.extractMessageFromData=(raw,type)=>{
    assert.equal(type,'openai');
    return raw.message?.content?.[0]?.text || raw.choices?.[0]?.message?.content || '';
  };
  for(const [finish,reasoning,code] of [['content_filter','', 'content_filter'],['content_filter','thought','content_filter'],['length','thought','reasoning_exhausted'],['','thought','reasoning_only']]){
    reply={choices:[{message:{content:'',reasoning_content:reasoning},finish_reason:finish}]};
    await assert.rejects(sendSubApiRequest(options),err=>err.code===code && err.finishReason===finish);
  }
  reply={message:{content:[{text:'宿主已支持的内容'}]}};
  assert.equal((await sendSubApiRequest(options)).text,'宿主已支持的内容');
  reply={choices:[{finish_reason:'stop',message:{content:'正常正文',reasoning_content:'思考'}}]};
  const ok=await sendSubApiRequest(options);
  assert.equal(ok.text,'正常正文');assert.equal(ok.reasoningText,'思考');
});
