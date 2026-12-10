import { runLayoutCheck, systemBrowser } from './helpers/browser-layouts.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkbenchCopilot } from '../ui/workbench-copilot-actions.js';
import { captureWorkbenchRequest } from '../src/workbench-request.js';
import { requestSourcesHtml } from '../ui/workbench-request-sources.js';
import { buildDiscussionTurnMessages, buildStatelessChecklistBatchMessages, estimateTextTokens } from '../src/workbench-copilot.js';

const makeDraft = title => ({title,mapId:'japan',workId:title,authorId:'demo',packKind:'board-addon',places:[],workbenchMaterials:[]});
const waitTurn = () => new Promise(done=>setImmediate(done));
function deferred() {
  let resolve;
  const promise = new Promise(done=>{resolve=done;});
  return {promise,resolve};
}
function makeState() {
  return {
    activeKey:'A', selectedProfileId:'custom:a', connectionProfiles:[{id:'custom:a',name:'甲连接'}],
    availableWorldbooks:[], pickedMap:new Map(), evalPackSuggestions:[], charBlueEntries:[],
    workshopSummaryEntries:[], aiChatHistory:[], checklist:[], stagingItems:[], compileWarnings:[],
    aiChatInput:'', surveyCustomText:'', aiStreamingPreview:'', aiSubMode:'workspace', batchSize:1, requestSourcesOpen:{},
  };
}

test('问卷只收选中标题，首次参谋聊天后批写可继续使用亲自勾选的正文',()=>{
  const state=makeState(),draft=makeDraft('来源');
  state.aiChatHistory=[{role:'assistant',text:'已读问卷'}];
  state.charBlueEntries=[{title:'兼职排班',checked:true,content:'礼拜三晚上值班',position:1},
    {title:'隐去的条目',checked:false,content:'不应进入助手'}];
  const before=captureWorkbenchRequest('batch',state,draft);
  assert.deepEqual(before.input.blueEntries,[]);
  assert.equal(before.includeStory,false);
  const survey=captureWorkbenchRequest('survey',state,draft);
  assert.deepEqual(survey.input.bookTitles,['兼职排班']);
  assert.deepEqual(survey.input.blueEntries,[]);
  const first=captureWorkbenchRequest('discussion',state,draft,{taskKind:'plan-checklist'});
  assert.equal(first.startsDiscussion,true);
  assert.deepEqual(first.input.blueEntries,[{title:'兼职排班',content:'礼拜三晚上值班',position:1}]);
  state.includeMainStory=true;
  assert.equal(captureWorkbenchRequest('discussion',state,draft).includeStory,true);
  assert.equal(captureWorkbenchRequest('survey',state,draft).includeStory,true);
  state.discussionStarted=true;
  assert.deepEqual(captureWorkbenchRequest('batch',state,draft).input.blueEntries,first.input.blueEntries);
});

test('四模式取材都遵循当前工程的白描与剧情选择，规则清空能原样保留',()=>{
  const state=makeState(), draft=makeDraft('白描工程');
  state.worldNotes='海上学院只有南门。';
  for(const mode of ['survey','discussion','batch','summary']){
    delete state.stageProseText;
    state.stageProseEnabled=true;
    state.includeMainStory=false;
    const init=captureWorkbenchRequest(mode,state,draft);
    assert.equal(init.includeStory,false);
    assert.match(init.input.stageProseStyle,/进出动线/u);
    state.stageProseText='先写走廊的脚步声。';
    state.includeMainStory=true;
    const tuned=captureWorkbenchRequest(mode,state,draft);
    assert.equal(tuned.includeStory,true);
    assert.equal(tuned.input.stageProseStyle,state.stageProseText);
    state.stageProseEnabled=false;
    const off=captureWorkbenchRequest(mode,state,draft);
    assert.equal(off.input.stageProseStyle,'');
    assert.equal(off.input.worldNotes,state.worldNotes);
    state.stageProseEnabled=true;
    state.stageProseText='';
    assert.equal(captureWorkbenchRequest(mode,state,draft).input.stageProseStyle,'');
  }
});

test('摘要与讨论真实消息使用同一过滤、截断、轮数与 Token 数据，批次零历史零底库正文', () => {
  const state=makeState(), draft=makeDraft('A');
  state.aiChatHistory=Array.from({length:12},(_,i)=>({role:i%2?'assistant':'user',text:'侧聊标记-'+i}));
  state.aiChatHistory.push({role:'system',text:'外来系统字句'});
  draft.places=Array.from({length:103},(_,i)=>({id:String(i),name:'目录号'+i,body:'本地正文甲',originalName:'原名甲'}));
  state.charBlueEntries=[{title:'已勾角色',content:'蓝灯正文'}, {title:'未勾角色',content:'未勾正文',checked:false}, {title:'空蓝灯',content:'  '}];
  state.workshopSummaryEntries=[{title:'已勾总结',content:'已审正文'}];
  state.pickedMap=new Map(Array.from({length:52},(_,i)=>[i,{title:'素材号'+i,body:'本地正文乙'}]));
  state.checklist=Array.from({length:35},(_,i)=>({id:String(i),kind:'PLACE',name:'目标号'+i,done:false}));
  state.selectedContainerId='点击时父容器';
  const request=captureWorkbenchRequest('discussion',state,draft,{userMessage:'今天的讨论'});
  state.selectedContainerId='切换后的父容器';
  assert.equal(request.containerId,'点击时父容器');
  const messages=buildDiscussionTurnMessages(request.input), joined=messages.map(m=>m.content).join('\n');
  const html=requestSourcesHtml(request,false);
  assert.equal(request.loreTokens,estimateTextTokens('已勾角色\n蓝灯正文')+estimateTextTokens('已勾总结\n已审正文'));
  assert.equal(request.historyRounds,5);
  assert.equal(request.input.spatialTitles.length,100);
  assert.equal(request.input.pickedTitles.length,40);
  assert.equal(request.input.checklist.length,30);
  assert.deepEqual(messages.slice(0,2).map(m=>m.role),['system','user']);
  assert.match(messages[1].content,/<world_lore>[\s\S]*所选世界书设定/u);
  assert.equal(messages.at(-1).content,'今天的讨论');
  assert.deepEqual(messages.slice(2,-1).map(m=>m.content),state.aiChatHistory.slice(2,12).map(m=>m.text));
  for(const term of ['目录号99','素材号39','目标号29','已勾角色','已勾总结']) assert.ok(html.includes(term)&&joined.includes(term),term);
  for(const term of ['目录号100','素材号40','目标号30','未勾角色','空蓝灯','原名甲','本地正文甲','本地正文乙','外来系统字句']) assert.ok(!html.includes(term)&&!joined.includes(term),term);
  assert.match(html,/5 轮（10 条）/u); assert.match(html,/本地底表词条正文 0 B/u);
  state.mountCharWorldbook=false;
  const batch=captureWorkbenchRequest('batch',state,draft);
  const rows=batch.input.checklist.slice(2,5);
  const next=buildStatelessChecklistBatchMessages({...batch.input,batchRows:rows}).map(m=>m.content).join('\n');
  const details=requestSourcesHtml(batch,true,rows);
  for(const term of ['目标号2','目标号3','目标号4','素材号49']) assert.ok(next.includes(term)&&details.includes(term),term);
  for(const term of ['目标号5','素材号50','本地正文甲','侧聊标记-','未勾正文','蓝灯正文','原名甲']) assert.ok(!next.includes(term)&&!details.includes(term),term);
  assert.match(details,/前序批次历史正文 0 B · 侧聊记录 0 轮/u);
});

test('作者删掉可选资料宏时，取材明细与最终发送同步，仍保留必需目录和当前侧聊',()=>{
  const state=makeState(), draft=makeDraft('海港');
  state.includeMainStory=true;
  state.charBlueEntries=[{title:'旧教规',content:'只供书中留存'}];
  state.workshopSummaryEntries=[{title:'渡口规则',content:'只供书中留存'}];
  state.checklist=[{kind:'PLACE',name:'待写旧站台'}];
  draft.places=[{id:'p',name:'入场灯塔'}];
  const settings={taskSystemPrompts:{workbenchDiscussion:'先按舞台文风讨论。\n{{舞台文风与白描约束}}'}};
  const request=captureWorkbenchRequest('discussion',state,draft,{userMessage:'请聊聊灯塔。',settings});
  const html=requestSourcesHtml(request,true);
  const text=buildDiscussionTurnMessages({...request.input,settings}).map(row=>row.content).join('\n');
  for(const term of ['旧教规','渡口规则','待写旧站台','已附只读主聊天摘录']) {
    assert.ok(!html.includes(term) && !text.includes(term),term);
  }
  assert.ok(html.includes('入场灯塔') && text.includes('入场灯塔'));
  assert.equal(request.includeStory,false);
  assert.deepEqual([state.charBlueEntries.length,state.workshopSummaryEntries.length,state.checklist.length],[1,1,1]);
});

function workbench(sender, sourcePicker = {listPacks:async()=>[]}, saveCurrentProject = async()=>true) {
  const state=makeState(), draftA=makeDraft('甲'), draftB=makeDraft('乙');
  let active=draftA;
  const reports=[], events=new Map(), inputs=new Map();
  const settings={subApiPresets:[{id:'a',name:'甲'},{id:'b',name:'乙'}],subApiBindings:{authorWorkbench:'custom:a'}};
  const host={
    querySelectorAll:()=>[],
    querySelector:selector=>{
      if(inputs.has(selector)) return inputs.get(selector);
      if(!selector.startsWith('[data-ai-act=')) return null;
      return {addEventListener:(event,handler)=>events.set(selector+event,handler)};
    },
  };
  const ui=createWorkbenchCopilot({
    state,panel:()=>host,shell:host,currentDraft:()=>active,resolveHostContext:()=>null,
    renderActiveSector:()=>{},refreshConnectionProfiles:()=>{},markDirty:()=>{},
    persistCopilotFieldsOntoDraft:()=>{},saveCurrentProject,sourcePicker,notify:m=>reports.push(m),
    bridge:{store:{read:()=>({livingJapanSettings:settings})},copilotSendRequest:sender},
  });
  return {state,draftA,draftB,host,inputs,settings,reports,...ui,click:action=>{
    ui.renderAiPanel();
    return events.get('[data-ai-act="'+action+'"]click')();
  },swap(key){
    ui.stopActiveCopilotJob(true);
    active=key==='A'?draftA:draftB;
    state.activeKey=key;
  }};
}

test('点击评估后等待目录期间改书、改问卷与改选连接，本次仍发送点击时的资料；等候时删连接则零发网', async () => {
  for (const deleted of [false,true]) {
    const gate=deferred(), sent=[];
    const wb=workbench(async req=>{sent.push(req);return {content:'=== EVAL ===\nSUMMARY: 已评估\n=== END_EVAL ==='};},
      {listPacks:async name=>{await gate.promise;return [{id:'demo',title:'测试资料目录'+name,body:'不读目录正文'}];}},
      async()=>{wb.state.activeKey='用户改名后的工程编号';return true;});
    wb.state.aiSubMode='survey';
    wb.state.charBlueEntries=[{title:'原角色',content:'点击时蓝灯正文'}];
    wb.state.worldNotes='原始设定';wb.state.surveyCustomText='第一版问卷';
    wb.inputs.set('[data-ai-inp="title"]',{value:'点击时标题'});
    const req=wb.click('run-ai-survey-eval');
    wb.state.charBlueEntries[0].content='等待中修改的蓝灯';
    wb.state.worldNotes='不同设定';wb.state.selectedProfileId='custom:b';wb.state.surveyCustomText='新版问卷';wb.draftA.title='已改标题';
    if(deleted) wb.settings.subApiPresets=[{id:'b'}];
    gate.resolve();
    await req;
    if(deleted) {assert.equal(sent.length,0);assert.match(wb.reports.join(' '),/预设已失效或被删除/u);continue;}
    assert.equal(sent.length,1);assert.equal(sent[0].profileId,'custom:a');
    assert.equal(wb.state.aiSubMode,'workspace');
    const text=sent[0].messages.map(m=>m.content).join('\n');
    for(const word of ['点击时标题','原角色','原始设定','第一版问卷','测试资料目录']) assert.ok(text.includes(word),word);
    for(const word of ['已改标题','点击时蓝灯正文','等待中修改的蓝灯','不同设定','新版问卷','不读目录正文']) assert.ok(!text.includes(word),word);
  }
});

test('A→B→A 重返原草稿后迟到的旧作业不覆盖新讨论、不解锁新作业或加入待审区', async () => {
  const pending=[];
  const wb=workbench(()=>{const call=deferred();pending.push(call);return call.promise;});
  wb.state.aiChatInput='A 的旧问题';wb.click('send-chat-turn');
  assert.equal(wb.state.aiBusy,true);
  wb.swap('B'); wb.swap('A');
  wb.state.aiChatInput='A 的新问题';wb.click('send-chat-turn');
  pending[0].resolve({content:'旧内容\n=== ITEM: PLACE ===\nNAME: 旧条目\n=== BODY ===\n旧正文\n=== END ==='});
  await waitTurn();
  assert.equal(wb.state.aiBusy,true);
  assert.equal(wb.state.stagingItems.length,0);
  assert.ok(!wb.state.aiChatHistory.some(row=>row.text.includes('旧内容')));
  pending[1].resolve({content:'新回答'});
  await waitTurn();
  assert.equal(wb.state.aiBusy,false);
  assert.equal(wb.state.aiChatHistory.at(-1).text,'新回答');
});

test('连续批跑锁住后续目标、目录与选中书；删除连接不能发下一批，切换同连接工程也不能发', async () => {
  for (const operation of ['edit','delete','switch']) {
    const gate=deferred(), sent=[];
    const wb=workbench(async req=>{sent.push(req);if(sent.length===1)await gate.promise;return {content:'只讨论，不返回可入库条目'};});
    wb.state.checklist=['首项目标','次项目标'].map((name,i)=>({id:String(i),kind:'PLACE',name,done:false}));
    wb.draftA.places=[{id:'p',name:'初始目录',body:'底库正文不可带入'}];
    wb.state.charBlueEntries=[{title:'起初世界书',content:'初始蓝灯'}];wb.state.aiChatHistory=[{role:'user',text:'历史隔离标记'}];
    wb.click('run-all-checklist-batches');
    wb.state.checklist[1].name='后改目标';wb.draftA.places[0].name='后改目录';wb.state.charBlueEntries[0].content='后改蓝灯';
    if(operation==='delete') wb.settings.subApiPresets=[];
    if(operation==='switch') wb.swap('B');
    gate.resolve();await waitTurn();
    if(operation!=='edit') {assert.equal(sent.length,1);continue;}
    assert.equal(sent.length,2);const text=sent[1].messages.map(m=>m.content).join('\n');
    for(const word of ['次项目标','初始目录','初始蓝灯']) assert.ok(text.includes(word),word);
    for(const word of ['首项目标','后改目标','后改目录','后改蓝灯','历史隔离标记','底库正文不可带入','只讨论，不返回可入库条目']) assert.ok(!text.includes(word),word);
  }
});

test('三个宽度和两种主题可点开取材清单，实际发出的讨论与无历史批请求对得上明细',systemBrowser, async t=>{
  const layouts=['desktop','portrait','mobile'];
  const result=await runLayoutCheck(t,layouts,'',async()=>{
    const layout=new URL(location.href).searchParams.get('layout');
    const width={desktop:1366,portrait:620,mobile:390}[layout];
    frameElement.width=width;frameElement.height=800;
    document.querySelector('#ljLoading')?.remove();
    const child=document.createElement('iframe');document.body.append(child);
    const open=await new Promise((resolve,reject)=>{
      child.contentWindow.ready=resolve;child.contentWindow.failed=reject;
      const script=child.contentDocument.createElement('script');
      script.textContent="import('/ui/workbench.js').then(m=>window.ready(m.openAuthorWorkbench),window.failed)";
      child.contentDocument.body.append(script);
    });
    const sent=[], classifications=[];
    const ids=Array.from({length:1024},(_,i)=>i);
    const entries=Object.fromEntries(ids.map(uid=>[uid,{uid,comment:'目录条目'+uid,key:['短词'],constant:uid===0,content:'保密正文标记'+uid}]));
    const bridge={board:{id:'japan'},baseUrl:location.origin+'/',context:{characterId:0,characters:[{data:{extensions:{world:'测试千条书'}}}]},store:{read:()=>({livingJapanSettings:{
      subApiPresets:[{id:'demo',name:'隔离浏览器预设'}],subApiBindings:{authorWorkbench:'custom:demo'}}})},
      fetcher:async(url,opts)=>({ok:true,json:async()=>String(url).endsWith('/list')?['测试千条书']:
        {entries:JSON.parse(opts.body).name==='测试千条书'?entries:{}}}),
      copilotSendRequest:async req=>{
        if(req.messages.some(m=>m.content.includes('目录条目1023'))){
          classifications.push(req);
          return {content:'B1 | 故事事件 | '+ids.join(',')};
        }
        sent.push(req);return {content:'已收到，本次只讨论。'};
      }};
    let copied='';
    Object.defineProperty(window.navigator,'clipboard',{configurable:true,value:{writeText:async value=>{copied=value;}}});
    const api=await open({bridge});
    const find=selector=>api.shell.querySelector(selector);
    const ok=(value,reason)=>{if(!value)throw Error(width+' '+reason);};
    const tick=()=>new Promise(done=>setTimeout(done,0));
    try {
      const css=document.querySelector('link[data-lj-workbench-css]');
      if (!css.sheet) await new Promise(resolve=>{css.onload=resolve;});
      ok(find('[data-wb-request-sources="survey"]'),'问卷取材');
      const proseSwitch=()=>find('[data-ai-chk="stageProseEnabled"]');
      const storySwitch=()=>find('[data-ai-chk="includeMainStory"]');
      const styleBox=()=>find('[data-ai-inp="stageProseText"]');
      ok(proseSwitch().checked && !storySwitch().checked,'问卷默认开白描、关剧情');
      styleBox().closest('details').querySelector('summary').click();
      styleBox().value='先描写门口声响。';
      styleBox().dispatchEvent(new Event('input',{bubbles:true}));
      storySwitch().click();
      proseSwitch().click();
      const config=api.state.projects.get(api.state.activeKey).draft.workbenchCopilot;
      ok(config.includeMainStory && !config.stageProseEnabled && config.stageProseText===styleBox().value,'工程记录两项选择与微调原文');
      ok(styleBox().clientWidth>0 && styleBox().getBoundingClientRect().right<=width+2,'问卷白描微调框越界');
      ok(find('[data-wbp-filter="green"]').textContent.includes('1023'),'制作台绿灯目录齐全');
      find('[data-wbp-filter="green"]').click();
      const pick=find('[data-wbp-check]');
      pick.click();ok(api.state.charBlueEntries.find(e=>e.uid===1).checked,'绿灯能选中');
      const classify=find('[data-wbp-act="classify"]');
      const before=classify.getBoundingClientRect();
      find('[data-wbp-act="batch"]').click();
      const after=classify.getBoundingClientRect();
      ok(before.x===after.x && before.y===after.y,'批量抽屉推挤分类按钮');
      find('[data-wb-book-picker] [popover]').hidePopover();
      classify.click();
      for(let i=0;i<40&&!find('[data-wbp-filter="ai:故事事件"]');i++)await tick();
      ok(classifications.length===1 && !classifications[0].messages.some(m=>m.content.includes('保密正文标记')),'目录只单发一次且无正文');
      ok(find('[data-wbp-filter="ai:故事事件"]')?.textContent.includes('1024'),'按 UID 细分类条数');
      ok(!find('[data-wb-book-picker] .wb-token-estimate'),'目录分类不显示 token 胶囊');
      const draft=api.state.projects.get(api.state.activeKey).draft;
      draft.places=[{id:'p',name:'工程目录',body:'底库正文隔离标记'}];
      api.state.aiSubMode='workspace';
      for(const theme of ['day','night']){
        if(api.state.theme!==theme)find('[data-wb-act="toggle-theme"]').click();
        api.state.aiChatHistory=[{role:'user',text:'历史问句'},{role:'assistant',text:'历史答句'}];
        api.state.charBlueEntries=[{title:'角色蓝灯项目',content:'蓝灯实际内容',checked:true}];
        api.state.workshopSummaryEntries=[{title:'总结条目',content:'总结实际内容',checked:true}];
        api.state.checklist=[{id:'sample',name:'批目标',kind:'PLACE',done:false}];
        find('[data-wb-tab="ai"]').click();
        ok(storySwitch().checked && !proseSwitch().checked && styleBox().value==='先描写门口声响。','切到参谋台继承问卷的白描和剧情选项');
        if(width<850) find('[data-studio-pane="discussion"]')?.click();
        for(const mode of ['discussion','batch']){
          const row=find('[data-wb-request-sources="'+mode+'"]');
          if(row.open)row.querySelector('summary').click();
          row.querySelector('summary').click();
          ok(row.open && row.textContent.includes('角色蓝灯项目') && row.textContent.includes('总结条目'),'展开与取材');
          const rect=row.getBoundingClientRect();
          ok(rect.width>=100 && rect.right<=width+2 && rect.left>=-1,'摘要横向越界 '+[rect.left,rect.right]);
          ok(row.scrollWidth<=row.clientWidth+2,'摘要文字截断 '+mode);
          ok(row.querySelector('summary').textContent.includes(mode==='discussion'?'1 轮（2 条）':'侧聊记录 0 轮'),'侧聊轮数');
          if(mode==='discussion'){
            const field=find('[data-ai-inp="chatPromptInput"]');field.value='这次的对话';field.dispatchEvent(new Event('input',{bubbles:true}));
          }
          const predicted=Number(row.querySelector('[data-estimated-tokens]').dataset.estimatedTokens);
          row.querySelector('[data-wb-packet-action="preview"]').click();
          const box=row.querySelector('[data-wb-packet-preview]');
          ok(!box.hidden && box.readOnly,'待发原文可以展开且为只读');
          row.querySelector('[data-wb-packet-action="copy"]').click();await tick();
          ok(copied && copied===box.value,'剪贴板文本与可见原文不同 '+mode);
          find(mode==='discussion' ? '[data-ai-act="send-chat-turn"]' : '[data-ai-act="run-next-checklist-batch"]').click();
          while(api.state.aiBusy)await tick();
          const req=sent.at(-1), prompt=req.messages.map(m=>m.content).join('\n');
          ok(copied===req.messages.map(m=>m.content).join('\n\n'),'实际请求与已复制原文不同 '+mode);
          const {estimateTextTokens}=await import('/src/workbench-copilot.js');
          ok(predicted===req.messages.reduce((sum,row)=>sum+estimateTextTokens(row.content)+4,0),'胶囊与实发消息估值不一致 '+mode);
          ok(req.profileId==='custom:demo' && prompt.includes('蓝灯实际内容') && prompt.includes('总结实际内容') && prompt.includes('工程目录'),'请求与来源一致');
          ok(prompt.includes('历史问句')===(mode==='discussion') && !prompt.includes('底库正文隔离标记'),'实际携带的历史和底库正文');
        }
      }
      ok(sent.length===4,'重复发网');
    }finally{api.destroy();child.remove();}
  },{'/fixture/request-browser.json':{}});
  assert.deepEqual(result,layouts.map(()=>'ok'));
});
