import assert from 'node:assert/strict';
import test from 'node:test';
import {availableFramePresets, framePresetBlocks, assemblePresetFrame, buildTaskMessages, worldbookFramePart} from '../src/sub-api-preset-frame.js';
import {sendSubApiRequest, normalizeSubApiConfig} from '../src/sub-api-client.js';
import {portableSubApiSettings} from '../src/sub-api-options-backup.js';
import {buildDiscussionTurnMessages,prepareCopilotMessages,sendIndependentCopilotRequest} from '../src/workbench-copilot.js';

test('制作台六段依次成形：原文逐字、主聊只作可选材料、参谋历史与最新问题各归其位；目录只读元数据',async()=>{
  const order=['worldInfoBefore','marker-text','chatHistory','worldInfoAfter','latest'];
  const prompts=order.map(id=>['marker-text','latest'].includes(id)
    ? {identifier:id,content:id==='latest'?'本次提问 {{lastUserMessage}}':'预设头',role:'system'}
    : {identifier:id,marker:true,content:'动态槽秘密'});
  const ctx={chatCompletionSettings:{prompts},chat:[{is_user:true,mes:'旧剧情'},{is_system:true,mes:'隐藏页'},
    {is_user:false,mes:'上一幕 {{user}}'}], substituteParams:text=>text.replaceAll('{{user}}','已执行的宏')};
  const frame={mode:'live',historyDepth:1};
  const settings={subApiPresets:[{id:'one',presetFrame:frame,promptPostprocess:'default'}]};
  const before=' \t前置原文\r\n{{user}}  ',after='\u00a0后置原文\n ';
  const discussion={chatHistory:[{role:'user',text:'另一轮参谋讨论'}],userMessage:'本轮提问',
    blueEntries:[{bookName:'甲',uid:0,title:'前',content:before,position:0},{bookName:'乙',uid:0,title:'后',content:after,position:1},
      {title:'略',content:'未选原文',checked:false}]};
  let messages=buildDiscussionTurnMessages(discussion);
  const input={messages,context:ctx,settings,profileId:'custom:one'};
  assert.doesNotMatch(prepareCopilotMessages(input).map(m=>m.content).join(''),/上一幕|旧剧情/);
  messages=buildDiscussionTurnMessages({...discussion,includeStory:true});
  input.messages=messages;
  const prepared=prepareCopilotMessages(input).map(m=>m.content);
  assert.equal(prepared[0],'预设头');
  assert.equal(prepared[1],messages[0].content);
  assert.doesNotMatch(prepared.join(''),/戏外任务助手/);
  assert.equal(prepareCopilotMessages(input)[0].role,'system');
  assert.ok(prepared[2].includes('甲 · UID 0）\n'+before));
  assert.ok(prepared[2].includes('乙 · UID 0）\n'+after));
  assert.ok(prepared[2].includes('<story_excerpt>\n[助手] 上一幕 {{user}}\n</story_excerpt>'));
  assert.deepEqual(prepared.slice(3),['另一轮参谋讨论','本轮提问','本次提问 本轮提问']);
  for (const raw of [before,after,'上一幕','另一轮参谋讨论']) assert.equal(prepared.filter(s=>s.includes(raw)).length,1);
  assert.doesNotMatch(prepared.join(''),/未选原文|隐藏页|旧剧情|已执行的宏|动态槽秘密/);
  let actual;
  await sendIndependentCopilotRequest({...input,customSender:async request=>{actual=request.messages;return '收到';}});
  assert.deepEqual(actual.map(m=>m.content),prepared);
  const quick=buildDiscussionTurnMessages({taskKind:'plan-checklist'});
  const quickSent=prepareCopilotMessages({...input,messages:quick});
  assert.equal(quickSent.at(-1).content,'本次提问 '+quick.at(-1).content);
  const literal='  原样 {{user}} $&  ';
  const typed=buildDiscussionTurnMessages({userMessage:literal});
  assert.equal(prepareCopilotMessages({...input,messages:typed}).at(-1).content,'本次提问 '+literal);
  const directory = [{role:'system',content:'目录分类指令'},{role:'user',content:'目录 42 标题'}];
  const frameSources = {directoryOnly:true};
  const unreadableHost = {getPresetManager(){ throw new Error('分类任务读取了宿主预设'); }};
  for (const mode of ['live', 'selected']) {
    assert.deepEqual(assemblePresetFrame(directory,unreadableHost,{mode,name:'稿件'},frameSources),directory);
  }
  assert.deepEqual(prepareCopilotMessages({...input,messages:directory,frameSources}),directory);
  const packets = [];
  const named = {extensionSettings:{connectionManager:{profiles:[{id:'host',name:'测试连接'}]}},
    ConnectionManagerRequestService:{sendRequest:async (id, rows, max, options) => {
      packets.push({messages:rows,includePreset:options.includePreset});
      return {choices:[{message:{content:'分类完成'}}]};
    }}};
  await sendSubApiRequest({context:named,config:{mode:'st_profile',profileId:'host',includePreset:true},
    messages:directory,frameSources,stream:false,requireEndMarker:false});
  assert.deepEqual(packets,[{messages:directory,includePreset:false}]);
});

test('独立挑块以保存的顺序组装；完整任务占一个槽，未启用块可手选，宿主预设保持原样', async () => {
  const preset = {
    prompts:[
      {identifier:'main',name:'开场',content:'开场'},
      {identifier:'worldInfoBefore',marker:true}, {identifier:'chatHistory',marker:true},
      {identifier:'extra',name:'原先停用',role:'assistant',content:'附加文字'},
      {identifier:'orphan',content:'未编入顺序'},
    ],
    prompt_order:[{character_id:100001,order:['main','worldInfoBefore','chatHistory','extra'].map(id=>({identifier:id,enabled:id!=='extra'}))}],
  };
  const original = JSON.stringify(preset);
  const manager = {getSelectedPresetName:()=> '稿件',getPresetList:()=>({presets:[preset],preset_names:{'稿件':0}})};
  const ctx = {getPresetManager:()=>manager,chatCompletionSettings:structuredClone(preset)};
  const messages = [{role:'system',content:'任务说明'},{role:'user',content:'当前原文'},{role:'assistant',content:'上一轮'}];
  const frame = {mode:'selected',name:'稿件',order:['extra','worldInfoBefore','chatHistory','main','orphan'],selected:['extra','worldInfoBefore','chatHistory','main']};
  assert.deepEqual(availableFramePresets(ctx), {names:['稿件'],active:'稿件'});
  assert.deepEqual(framePresetBlocks(ctx,'稿件').map(b=>[b.id,b.enabled]),[['main',true],['worldInfoBefore',true],['chatHistory',true],['extra',false]]);
  assert.deepEqual(assemblePresetFrame(messages,ctx,frame),[{role:'assistant',content:'附加文字'},...messages,{role:'system',content:'开场'}]);
  ctx.chatCompletionSettings.prompts[0].content = '刚刚修改的开场';
  assert.deepEqual(assemblePresetFrame(messages,ctx,{mode:'live'}),[{role:'system',content:'刚刚修改的开场'},...messages]);
  assert.deepEqual(assemblePresetFrame(messages,ctx,{...frame,selected:['extra']}),[{role:'assistant',content:'附加文字'},...messages]);
  assert.deepEqual(assemblePresetFrame(messages,ctx,{...frame,selected:[]}),messages);
  assert.throws(()=>assemblePresetFrame(messages,ctx,{...frame,name:'已删除'}),/所选聊天预设/);
  assert.deepEqual(normalizeSubApiConfig({presetFrame:frame}).presetFrame,frame);
  assert.deepEqual(portableSubApiSettings({subApiPresets:[{id:'sample',presetFrame:frame}]}).subApiPresets[0].presetFrame,frame);
  let sent;
  await sendSubApiRequest({context:ctx,config:{mode:'custom_direct',promptPostprocess:'default',presetFrame:frame},messages,customSender:p=>{sent=p.messages;return '完成';},requireEndMarker:false});
  assert.deepEqual(sent, assemblePresetFrame(messages,ctx,frame));
  assert.equal(JSON.stringify(preset),original);
});

test('后台任务不借用主聊天最后输入；默认、严格、合并都保留明确尾指令的最终文本位置',async()=>{
  const original='  {{lastUserMessage}}\r\n逐字\t';
  const task=buildTaskMessages({instructions:'本任务规则',materials:[worldbookFramePart({bookName:'原书',uid:7,content:original},'标题')],command:'后台生成命令'});
  const ctx={chat:[{is_user:true,mes:'私人主聊'}],chatCompletionSettings:{prompts:[
    {identifier:'main',role:'user',content:'头[{{lastUserMessage}}]{{lastCharMessage}}{{lastMessage}}'},
    {identifier:'jailbreak',role:'system',content:'明确尾[{{lastUserMessage}}]'},
    {identifier:'absolute',role:'assistant',content:'末句',injection_position:1,injection_depth:5},
  ]}};
  for (const mode of ['default','strict','merge']) {
    let sent;
    await sendSubApiRequest({context:ctx,config:{mode:'custom_direct',promptPostprocess:mode,presetFrame:{mode:'live'}},messages:task,
      requireEndMarker:false,customSender:p=>{sent=p.messages;return '完成';}});
    const text=sent.map(m=>m.content).join('\n');
    assert.equal(sent[0].role,'system');
    if(mode!=='default') assert.ok(sent[0].content.includes('本任务规则'));
    assert.doesNotMatch(text,/\{\{lastCharMessage\}\}|\{\{lastMessage\}\}/);
    assert.ok(text.includes(original));
    assert.ok(text.indexOf('头[]')<text.indexOf('本任务规则')&&text.indexOf('本任务规则')<text.indexOf('标题'));
    assert.ok(text.indexOf('后台生成命令')<text.indexOf('明确尾[]'));
    assert.equal(sent.at(-1).content,'末句');
    assert.doesNotMatch(text,/私人主聊/);
  }
  ctx.chatCompletionSettings.prompts.splice(1,1);
  assert.equal(assemblePresetFrame(task,ctx,{mode:'live'}).at(-1).content,'后台生成命令');
});

test('预设宏在一次组装内能连续读写，结束后恢复已有变量与新聊天原先没有变量表的状态',()=>{
  const global={old:'保留'},ctx={chatMetadata:{},extensionSettings:{variables:{global}},
    chatCompletionSettings:{prompts:[{identifier:'first',content:'写入'},{identifier:'second',content:'读出'}]}};
  ctx.substituteParams = text=>{
    if (text==='写入') {ctx.chatMetadata.variables.local='本次';ctx.extensionSettings.variables.global.old='临时';}
    return text==='读出' ? ctx.chatMetadata.variables.local + ctx.extensionSettings.variables.global.old : '';
  };
  const task=buildTaskMessages({instructions:'规则',command:'任务'});
  const result=assemblePresetFrame(task,ctx,{mode:'live'});
  assert.equal(result[0].content,'本次临时');
  assert.equal(Object.hasOwn(ctx.chatMetadata,'variables'),false);
  assert.equal(ctx.extensionSettings.variables.global,global);
  assert.deepEqual(global,{old:'保留'});
});

import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

test('三种宽度下挑块浮层不推移原控件，可以改选、排序、取消并恢复默认',systemBrowser,async t=>{
  const sizes=['desktop','portrait','mobile'];
  const results=await runLayoutCheck(t,sizes,"import {pickFrameBlocks} from '/ui/sub-api-frame-picker.js';",async()=>{
    const check=(pass,label)=>{if(!pass)throw new Error(label);};
    frameElement.height=680;
    const saved={prompts:[
      {identifier:'text',name:'说明',content:'开头文本'},{identifier:'chatHistory',name:'当前任务',marker:true},
      {identifier:'end',name:'收尾',content:'结尾文本',injection_position:1,injection_depth:4},
    ],prompt_order:[{character_id:100001,order:[{identifier:'text',enabled:true},{identifier:'chatHistory',enabled:true},{identifier:'end',enabled:false}]}]};
    const original=JSON.stringify(saved);
    const ctx={getPresetManager:()=>({getSelectedPresetName:()=>'测试预设',getPresetList:()=>({preset_names:['测试预设'],presets:[saved]})})};
    const anchor=document.createElement('button'); anchor.textContent='挑块';document.body.prepend(anchor);
    for(const theme of ['light','dark']){
      document.body.dataset.theme=theme;
      const before=anchor.getBoundingClientRect().toJSON();
      const promise=pickFrameBlocks(document,ctx,{});
      const dlg=document.querySelector('.lj-frame-dialog');
      const rows=()=>Array.from(dlg.querySelectorAll('li'));
      const titles=()=>rows().map(el=>el.querySelector('label span').textContent);
      check(JSON.stringify(before)===JSON.stringify(anchor.getBoundingClientRect().toJSON()),'原坐标发生变化');
      check(dlg.scrollWidth<=dlg.clientWidth,'横向溢出');
      check(rows().length===3&&!rows()[2].querySelector('input').checked,'漏掉未启用块');
      check(rows()[0].textContent.includes('外框头')&&rows()[2].textContent.includes('外框尾 · 原深度 4'),'未显示真实头尾和绝对深度处理');
      rows()[2].querySelector('input').click();
      rows()[2].querySelector('[data-move="-1"]').click();
      check(titles().join()==='说明,收尾,当前任务'&&rows()[1].textContent.includes('外框头'),'按钮排序与头尾未同步');
      const drag=new DataTransfer();
      rows()[1].querySelector('[draggable]').dispatchEvent(new DragEvent('dragstart',{dataTransfer:drag,bubbles:true}));
      rows()[0].dispatchEvent(new DragEvent('drop',{dataTransfer:drag,bubbles:true,cancelable:true}));
      check(titles().join()==='收尾,说明,当前任务','拖动排序未反映');
      dlg.querySelector('[data-save]').click();
      const frame=await promise;
      check(frame.selected.join()==='end,text,chatHistory','顺序或选择未保存');
      const reopen=pickFrameBlocks(document,ctx,frame);
      const second=document.querySelector('.lj-frame-dialog');
      second.querySelector('[data-reset]').click();
      check(!second.querySelector('li:last-child input').checked,'默认选择未恢复');
      second.querySelector('[data-close]').click();check(await reopen===null,'取消应保持上次结果');
      check(JSON.stringify(saved)===original,'预设原档被改动');
    }
  },{'/fixture/frame-browser-check.json':{}});
  assert.deepEqual(results,sizes.map(()=>'ok'));
});

test('只有任务里的明确勾选可以读主聊，工作台来源标记与无任务的旧调用均不能越过开关',()=>{
  const closedHost={get chat(){throw new Error('未勾选时读取了主聊天');}};
  const flag={workbench:true};
  const old=[{role:'system',content:'旧任务'}];
  assert.deepEqual(assemblePresetFrame(old,closedHost,{},flag),old);
  for(const value of [undefined,false,1,'true']) {
    const task=buildTaskMessages({taskKey:'workbenchDiscussion',includeStory:value,command:'侧聊'});
    assert.deepEqual(assemblePresetFrame(task,closedHost,{},flag),task);
  }
  const picked=buildTaskMessages({taskKey:'workbenchDiscussion',includeStory:true,command:'侧聊'});
  const chat=[{is_user:true,mes:'仅供此次选择的主聊标记'}];
  const output=assemblePresetFrame(picked,{chat},{},{}).map(m=>m.content).join('\n');
  assert.equal(output.split('仅供此次选择的主聊标记').length,2);
  assert.match(output,/<story_excerpt>\s*\[用户\] 仅供此次选择的主聊标记\s*<\/story_excerpt>/u);
});
