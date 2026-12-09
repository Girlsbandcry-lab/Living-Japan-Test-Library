import assert from 'node:assert/strict';
import test from 'node:test';
import {availableFramePresets, framePresetBlocks, assemblePresetFrame} from '../src/sub-api-preset-frame.js';
import {sendSubApiRequest, normalizeSubApiConfig} from '../src/sub-api-client.js';
import {portableSubApiSettings} from '../src/sub-api-options-backup.js';
import {buildDiscussionTurnMessages,prepareCopilotMessages,sendIndependentCopilotRequest} from '../src/workbench-copilot.js';

test('制作台将前后世界书、故事记录、参谋对话与最新提问放进所选插槽，目录任务只读取目录',async()=>{
  const order=['worldInfoBefore','marker-text','chatHistory','worldInfoAfter','latest'];
  const prompts=order.map(id=>['marker-text','latest'].includes(id)
    ? {identifier:id,content:id==='latest'?'本次提问 {{lastUserMessage}}':'分界',role:'assistant'}
    : {identifier:id,marker:true});
  const ctx={chatCompletionSettings:{prompts},chat:[{is_user:true,mes:'旧剧情'},{is_system:true,mes:'隐藏页'},
    {is_user:false,mes:'上一幕'}]};
  const frame={mode:'live',historyDepth:1};
  const settings={subApiPresets:[{id:'one',presetFrame:frame,promptPostprocess:'default'}]};
  const messages=buildDiscussionTurnMessages({chatHistory:[{role:'user',text:'另一轮参谋讨论'}],userMessage:'本轮提问',
    blueEntries:[{title:'前',content:'前置原文',position:0},{title:'后',content:'后置原文',position:1},
      {title:'略',content:'未选原文',checked:false}]});
  const input={messages,context:ctx,settings,profileId:'custom:one',latestInput:'本轮提问'};
  const prepared=prepareCopilotMessages(input).map(m=>m.content);
  assert.match(prepared[0],/前置原文/);
  assert.deepEqual(prepared.slice(3,6),['上一幕','另一轮参谋讨论','本轮提问']);
  assert.match(prepared.at(-2),/后置原文/);
  assert.equal(prepared.at(-1),'本次提问 本轮提问');
  for (const text of ['前置原文','后置原文','上一幕','另一轮参谋讨论']) assert.equal(prepared.filter(s=>s.includes(text)).length,1);
  assert.doesNotMatch(prepared.join(''),/未选原文|隐藏页|旧剧情/);
  let actual;
  await sendIndependentCopilotRequest({...input,customSender:async request=>{actual=request.messages;return '收到';}});
  assert.deepEqual(actual.map(m=>m.content),prepared);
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
  assert.deepEqual(framePresetBlocks(ctx,'稿件').map(b=>[b.id,b.enabled]),[['main',true],['worldInfoBefore',true],['chatHistory',true],['extra',false],['orphan',false]]);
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

import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

test('三种宽度下挑块浮层不推移原控件，可以改选、排序、取消并恢复默认',systemBrowser,async t=>{
  const sizes=['desktop','portrait','mobile'];
  const results=await runLayoutCheck(t,sizes,"import {pickFrameBlocks} from '/ui/sub-api-frame-picker.js';",async()=>{
    const check=(pass,label)=>{if(!pass)throw new Error(label);};
    frameElement.height=680;
    const saved={prompts:[
      {identifier:'text',name:'说明',content:'开头文本'},{identifier:'chatHistory',name:'当前任务',marker:true},
      {identifier:'end',name:'收尾',content:'结尾文本'},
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
      rows()[2].querySelector('input').click();
      rows()[2].querySelector('[data-move="-1"]').click();
      check(titles().join()==='说明,收尾,当前任务','按钮排序未反映');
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
