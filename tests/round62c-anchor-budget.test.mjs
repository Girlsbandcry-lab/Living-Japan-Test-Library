import assert from 'node:assert/strict';
import test from 'node:test';
import {buildAreaSuggestionMessages} from '../src/cast-anchor-area-suggestion.js';
import {prepareCandidateBatch} from '../src/cast-anchor-candidates.js';
import {createAnchorBudgetSource, createAnchorBudgetDisplay, anchorBudgetButton} from '../src/cast-anchor-request-budget.js';
import {prepareSubApiMessages} from '../src/sub-api-client.js';
import {estimateEntryTokens} from '../src/cast-character-reader.js';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

test('为角色估算实际预设排列后的整条请求，重复发送复用目录，单人要求变化后重新取材',async()=>{
  const api={presetFrame:{mode:'off'},promptPostprocess:'strict'};
  const area={areaKey:'A',code:'A01',label:'测试区域',kind:'flat_bucket',
    entity:{id:'A',name:'测试区域',livingAreaRole:'small'},directLeaves:[]};
  const catalog={browsePage:async()=>({items:[]})};
  const opts={settings:{},cards:[],worldEntries:[{title:'共同设定',content:'送达的世界资料'}],characterEntries:[],
    selectedAreas:[area],catalog,targetCharacters:[{name:'学生',profile:'上学打工',boundAreaKeys:['A']}],userFeedback:'书店'};
  let builds=0;
  const source=createAnchorBudgetSource({areaRequestInput:()=>opts,candidateRequestInput:()=>opts,buildAreaSuggestionMessages,
    prepareCandidateBatch:async input=>{builds++;return prepareCandidateBatch(input);},context:()=>null,config:()=>api});
  const step2=await source.previewRequest('areas');
  assert.deepEqual(step2.messages,prepareSubApiMessages(buildAreaSuggestionMessages(opts),null,api));
  assert.match(step2.messages.map(x=>x.content).join(' '),/送达的世界资料/);
  assert.equal(step2.tokens,step2.messages.reduce((n,m)=>n+estimateEntryTokens(m.content)+4,0));
  const step3=await source.previewRequest('places');
  const reused=await source.candidateBatch(opts);
  assert.deepEqual(step3.messages,prepareSubApiMessages(reused.messages,null,api));assert.equal(builds,1);
  opts.userFeedback='酒店';const changed=await source.previewRequest('places');assert.equal(builds,2);
  assert.match(changed.messages.map(x=>x.content).join(' '),/酒店/);
  opts.selectedAreas=[];assert.deepEqual(await source.previewRequest('places'),{messages:[],tokens:0});
});

test('选中世界书在片区与地点步骤保留原文和书名；只读摘录可独立启用，补充要求在最后',async()=>{
  const raw=' \t{{user}}\r\n' + '留'.repeat(7001) + '\u00a0 ';
  const sample={bookName:'来源书',uid:0,title:'日程',content:raw};
  const ctx={chat:[{is_user:true,mes:'主聊只读原文 {{user}}'}], substituteParams(){throw Error('正文不得展开宏');}};
  const area={areaKey:'a',code:'A01',label:'测试地区',kind:'flat_bucket',entity:{id:'a',name:'地区'},directLeaves:[]};
  const first={includeStory:true,worldEntries:[sample],characterEntries:[],cards:[{name:'测试人',description:raw}],
    includeCardBio:true, selectedAreas:[area],userHint:'只为这名人物安排'};
  const api={presetFrame:{mode:'off'},promptPostprocess:'default'};
  const msgs=prepareSubApiMessages(buildAreaSuggestionMessages(first),ctx,api);
  assert.ok(msgs[2].content.includes('来源书 · UID 0）\n'+raw));
  assert.ok(msgs[2].content.includes('角色描述：\n'+raw));
  assert.match(msgs.at(-2).content,/【只读主聊天摘录】\n\[用户\] 主聊只读原文 \{\{user\}\}/);
  assert.ok(msgs.at(-1).content.endsWith(first.userHint));
  assert.ok(!msgs[2].content.includes(first.userHint));
  const batch=await prepareCandidateBatch({catalog:{browsePage:async()=>({items:[]})},selectedAreas:[area],
    targetCharacters:[{name:'甲',preference:'办公室',boundAreaKeys:['a']}],characterDossierParts:[msgs[2].content],
    userFeedback:'全局要求'});
  const candidates=prepareSubApiMessages(batch.messages,ctx,api);
  assert.ok(candidates[2].content.includes(raw));
  assert.doesNotMatch(candidates.map(m=>m.content).join(''),/主聊只读原文/);
  assert.ok(candidates.at(-1).content.endsWith('甲：办公室\n全局要求'));
});

test('红字胶囊使用紧凑万位数，点击显示完整待发材料并按原文展示特殊字符',systemBrowser,async t=>{
  const result=await runLayoutCheck(t,['desktop','portrait','mobile'],
    "import {createAnchorBudgetDisplay,anchorBudgetButton} from '/src/cast-anchor-request-budget.js';",async()=>{
      const dialog=document.createElement('dialog');document.body.append(dialog);dialog.showModal();
      dialog.innerHTML=anchorBudgetButton('areas');const button=dialog.querySelector('button');
      const display=createAnchorBudgetDisplay({dialog},async()=>({messages:[{role:'user',content:'<试读本次目录>'}],tokens:32013}));
      dialog.addEventListener('click',display.click);display.refresh();
      await new Promise(done=>setTimeout(done,300));if(button.textContent!=='3.2w tokens')throw Error(button.textContent);
      button.click();const popup=dialog.querySelector('dialog[open]');if(popup.querySelector('pre').textContent!=='<试读本次目录>')throw Error('预览与请求不一致');
      popup.querySelector('button').click();display.stop();dialog.remove();return 'ok';
    });
  assert.deepEqual(result,['ok','ok','ok']);
});
