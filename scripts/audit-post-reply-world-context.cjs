'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {startHostGate} = require('./host-readonly-gate.cjs');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || path.join(process.env.USERPROFILE,
  '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));

async function run() {
  const gate = await startHostGate();
  let browser;
  try {
    browser = await chromium.launch({args:gate.chromeArgs,executablePath:path.join(process.env.ProgramFiles,'Google/Chrome/Application/chrome.exe')});
    const page = await browser.newPage({serviceWorkers:'block'});
    await page.goto('http://127.0.0.1:8964',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.EjsTemplate && window.SillyTavern?.getContext()?.characters.length);
    const result = await page.evaluate(async()=>{
      const {resolvePostReplyWorldContext} = await import('/scripts/extensions/third-party/Living-Japan/src/post-reply-world-context.js');
      const wi = await import('/scripts/world-info.js');
      const title = 'Living Japan 楼后验证临时书';
      const triggers = ['normal','continue','swipe','regenerate'];
      const ctx = {...SillyTavern.getContext(),characterId:0,characters:[{name:'测试角色',avatar:'fixture.png',data:{extensions:{world:title}}}],
        chat:[{name:'测试角色',is_user:false,mes:'她约在街角。',swipe_id:1,variables:[{stat_data:{phase:'旧'}},{stat_data:{phase:'新'}}]}],
        getCharacterCardFields:()=>({}),chatMetadata:{variables:{expected:'新'}},extensionPrompts:{},maxContext:4096};
      const entries = [
        {constant:true,comment:'已激活',content:"@@if getvar('stat_data.phase') === '新'\n本楼为<%- getvar('stat_data.phase') %> 门铃"},
        {constant:true,comment:'楼号',content:"<% setvar('localOnly',1) %><%- Mvu.getMvuData({type:'message',message_id:'latest'}).stat_data.phase %><%- TavernHelper.getVariables({type:'message',message_id:0}).stat_data.phase %><%- SillyTavern.chat[0].variables[1].stat_data.phase %><%- getChatMessages(-1,'assistant')[0] %>"},
        {constant:true,comment:'坏模板',content:"<%- missingExampleFunction() %>"},
        {constant:true,comment:'[GENERATE:BEFORE] 定位',content:"@@always_enabled\n<% if (getvar('stat_data.phase') === '新') await activewi('隐藏角色动态',true); %>"},
        {disable:true,comment:'隐藏角色动态',content:'显式激活角色动态'},
        {constant:true,comment:'已解除',content:"@@if getvar('stat_data.phase') === '旧'\n旧场景"},
        {constant:true,disable:true,comment:'已禁用',content:'不应出现'},
        {key:['门铃'],comment:'递归条目',content:'有人来访'},
        {key:['街角'],comment:'地点',content:'近期正文命中'},
        {constant:true,comment:'TavernDB-ACU-CustomExport-纪要表',content:"纪要<%- _.get(variables,'stat_data.phase') %>"},
        ...triggers.map(trigger=>({constant:true,comment:'操作限定',triggers:[trigger],content:'操作限定 '+trigger})),
      ].map((row,i)=>({...wi.newWorldInfoEntryTemplate,...row,uid:i}));
      wi.worldInfoCache.set(title,{entries:Object.fromEntries(entries.map(entry=>[entry.uid,entry]))});
      const settings = wi.getWorldInfoSettings();
      wi.updateWorldInfoSettings({...settings,world_info_recursive:true});
      let events = 0;
      const listen = ()=>{events++;};
      ctx.eventSource.on(ctx.eventTypes.WORLDINFO_SCAN_DONE,listen);
      const fingerprint = ()=>JSON.stringify([ctx.chat,ctx.chatMetadata,ctx.extensionPrompts,wi.worldInfoCache.get(title)]);
      const before = fingerprint();
      try {
        const result = await resolvePostReplyWorldContext({ctx,floorIndex:0,worldContext:{progressionInput:'推进'}});
        const selected = {};
        for (const trigger of triggers) {
          const scan = trigger === 'normal' ? result :
            await resolvePostReplyWorldContext({ctx,floorIndex:0,worldContext:{worldInfoTrigger:trigger}});
          selected[trigger] = scan.activatedLore.filter(entry=>entry.title === '操作限定').map(entry=>entry.content);
        }
        return {text:result.activatedLore.filter(entry=>entry.title !== '操作限定').map(entry=>entry.content),selected,
          database:result.databaseSummary,progress:result.progressionInput,
          status:result.postReplyLoreStatus,skipped:result.skippedLoreEntries?.length,
          unchanged:before===fingerprint(),events};
      } finally {
        ctx.eventSource.removeListener(ctx.eventTypes.WORLDINFO_SCAN_DONE,listen);
        wi.worldInfoCache.delete(title);
        wi.updateWorldInfoSettings(settings);
      }
    });
    assert.deepEqual(result.text.sort(),['近期正文命中','有人来访','本楼为新 门铃','新新新她约在街角。','显式激活角色动态'].sort());
    assert.equal(result.status,'partial');
    assert.equal(result.skipped,1);
    assert.match(result.database,/纪要新/u);
    assert.equal(result.progress,'推进');
    assert.equal(result.unchanged,true);
    assert.equal(result.events,0);
    for (const trigger of ['normal','continue','swipe','regenerate']) assert.deepEqual(result.selected[trigger],['操作限定 '+trigger]);
    console.log('8964 本楼选中候选、真实 EJS 条件与正文、原生递归、纪要、四种生成操作与主聊天隔离均通过。');
  } finally { await browser?.close(); await gate.close(); }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
