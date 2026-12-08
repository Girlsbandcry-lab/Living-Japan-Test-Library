'use strict';

// Runs the installed extension and real host Generate pipeline; temporary chat writes and model responses stay in this browser.
const assert = require('node:assert/strict');
const path = require('node:path');
const {startHostGate} = require('./host-readonly-gate.cjs');
const origin = 'http://127.0.0.1:8964';
const extension = '/scripts/extensions/third-party/Living-Japan/';

async function run() {
  const {chromium} = require(process.env.PLAYWRIGHT_MODULE || path.join(process.env.USERPROFILE,
    '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
  const gate = await startHostGate();
  let browser;
  const calls = {semantic:0, position:0, main:0};
  let mainWritesInline = false;
  const files = new Map();
  try {
    browser = await chromium.launch({args:gate.chromeArgs,executablePath:path.join(process.env.ProgramFiles,'Google/Chrome/Application/chrome.exe'),headless:true});
    const context = await browser.newContext({serviceWorkers:'block'});
    await context.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== origin) return route.abort();
      const at = url.pathname;
      if (at.startsWith('/round59a-fixture/')) {
        const name = at.split('/')[2];
        if (!['semantic','position'].includes(name)) return route.abort();
        calls[name]++;
        const content = name === 'position' ? '<ljworld_cast>\n小森葵 | 在场 | 站在车站\n</ljworld_cast>\n=== END ===' :
          '=== FAST_SEMANTIC ===\n折算天气: 晴\n=== END ===';
        return route.fulfill({json:{choices:[{message:{role:'assistant',content},finish_reason:'stop'}]}});
      }
      if (at === '/api/backends/chat-completions/generate') {
        calls.main++;
        const content = '这是第'+calls.main+'个测试候选。'+(mainWritesInline ?
          '\n<ljworld_cast>\n小森葵 | 在场 | 第'+calls.main+'个分支\n</ljworld_cast>' : '');
        return route.fulfill({json:{choices:[{index:0,message:{role:'assistant',content},finish_reason:'stop'}]}});
      }
      if (at === '/api/files/upload') {
        const {name,data} = req.postDataJSON();
        if (!/^living-japan-[\w.-]+\.json$/.test(name)) return route.abort();
        files.set(name,Buffer.from(data,'base64'));
        return route.fulfill({json:{path:'/user/files/'+name}});
      }
      if (at === '/api/chats/group/get' && req.postDataJSON()?.id === 'round59a-chat') {
        return route.fulfill({json:[
          {chat_metadata:{tainted:true,integrity:'round59a'}},
          {name:'测试用户',is_user:true,mes:'今天天气如何？',extra:{}},
          {name:'测试角色',is_user:false,mes:'旧批次的第一版。',extra:{gen_id:111}},
        ]});
      }
      if (at.startsWith('/user/files/') && files.has(at.slice(12))) {
        return route.fulfill({body:files.get(at.slice(12)),contentType:'application/json'});
      }
      if (['/api/chats/save','/api/chats/group/save','/api/groups/edit','/api/settings/save','/api/stats/update','/api/characters/merge-attributes'].includes(at)) {
        return route.fulfill({json:{ok:true}});
      }
      return route.continue();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(45000);
    await page.goto(origin,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.LivingJapanReady);
    const version = await page.evaluate(async prefix => (await (await fetch(prefix+'manifest.json')).json()).version,extension);
    assert.equal(version,require('../manifest.json').version,'请先装入要验收的候选版');
    console.log('8964 已读回候选版 '+version);
    const handlers = await page.evaluate(async origin => {
      const bridge = await window.LivingJapanReady, st = await import('/script.js');
      if (st.this_chid == null) await st.selectCharacterById(0, {switchMenu:false});
      const ctx = SillyTavern.getContext();
      if (ctx.mainApi !== 'openai') throw Error('8964 验收需要宿主现有的聊天补全配置');
      st.setOnlineStatus('round59a-local');
      ctx.chatCompletionSettings.stream_openai = false;
      const settings = bridge.session.engine.normalizeSettings(bridge.store.read().livingJapanSettings);
      const slots = ['semantic','position'];
      await bridge.session.runtime.saveSettings({...settings, masterEnabled:true, castTrackingEnabled:true,
        castSourceMode:'sub_api',skipUserLocationInput:false, preSendFastSemanticEnabled:true,
        subApiPresets:slots.map(id=>({id,name:id,model:id,url:origin+'/round59a-fixture/'+id+'/v1'})),
        subApiBindings:{fuzzyTimePlace:'custom:semantic',postReplyCast:'custom:position'}});
      const chat = ctx.chat;
      chat.splice(0,chat.length,
        {name:'测试用户',is_user:true,mes:'昨晚下雨了。',extra:{}},
        {name:ctx.name2,is_user:false,mes:'第一版临时回复。',swipe_id:0,swipes:['第一版临时回复。'],extra:{}});
      await st.printMessages();
      window.round59aEvents=[];
      for (const type of ['GENERATION_AFTER_COMMANDS','MESSAGE_SENT','MESSAGE_RECEIVED','GENERATION_ENDED']) {
        ctx.eventSource.on(ctx.eventTypes[type],(...args)=>window.round59aEvents.push([type,
          type==='GENERATION_AFTER_COMMANDS' ? args[0] : type==='MESSAGE_SENT' ? args[0] : null]));
      }
      return [ctx.chat.length, Boolean(bridge.subApiCastExtractor), Boolean(bridge.fastSemanticController)];
    },origin);
    assert.deepEqual(handlers,[2,true,true]);
    console.log('宿主临时聊天与两个独立请求计数器已就位');
    if (await page.locator('dialog.popup[open]').count()) await page.keyboard.press('Escape');
    async function generate(kind, text='') {
      const next = calls.main + 1;
      await page.evaluate(async ([kind,text]) => {
        const ctx = SillyTavern.getContext();
        const composer = document.getElementById('send_textarea');
        composer.value = text;
        if (kind === 'swipe') {
          const msg=ctx.chat.at(-1);
          msg.swipe_id=msg.swipes.length;
        }
        await ctx.generate(kind);
      },[kind,text]);
      await page.waitForFunction(n=>round59aEvents.filter(row=>row[0]==='GENERATION_ENDED').length>=n,next);
      assert.equal(calls.main,next,'每次生成都要到达正文发送端');
      await page.waitForTimeout(250);
      console.log(kind+' 已结束 '+JSON.stringify(calls));
    }
    for (const kind of ['swipe','swipe','regenerate']) {
      await generate(kind);
      assert.deepEqual([calls.semantic,calls.position],[0,0],kind+' 不应追加副接口请求');
      await page.locator('#chat .mes:last-child [data-lj-swipe-confirm]').waitFor();
    }
    await page.locator('#chat .mes:last-child [data-lj-swipe-confirm]').click();
    await page.waitForFunction(()=>SillyTavern.getContext().chat.at(-1).mes.includes('<ljworld_cast>'));
    assert.deepEqual([calls.semantic,calls.position],[0,1]);
    await generate('normal','明天去车站。');
    await page.waitForFunction(()=>SillyTavern.getContext().chat.at(-1).mes.includes('<ljworld_cast>'));
    assert.deepEqual([calls.semantic,calls.position],[1,2]);
    await generate('swipe');
    assert.deepEqual([calls.semantic,calls.position],[1,2]);
    const sequence = await page.evaluate(()=>round59aEvents);
    assert.equal(sequence.filter(row=>row[0]==='MESSAGE_SENT').length,1);
    mainWritesInline = true;
    await page.evaluate(async () => {
      const bridge = await LivingJapanReady;
      const settings = bridge.store.read().livingJapanSettings;
      await bridge.session.runtime.saveSettings({...settings,castSourceMode:'main_tag'});
      const tracker = bridge.castTracker, refresh = tracker.refresh.bind(tracker);
      window.round59aTailReads = [];
      tracker.refresh = (...args) => {
        window.round59aTailReads.push({text:SillyTavern.getContext().chat.at(-1).mes,at:performance.now()});
        return refresh(...args);
      };
    });
    await generate('swipe');
    await page.locator('#chat .mes:last-child .mes_text .lj-cast-fold, #chat .mes:last-child .mes_text .custom-lj-cast-fold').first().waitFor();
    await page.waitForTimeout(1100);
    await generate('swipe');
    await page.waitForTimeout(1400);
    await page.locator('#send_textarea').fill('尚未发送的验收草稿');
    const lastInput = await page.evaluate(()=>performance.now());
    await page.waitForTimeout(5200);
    assert.equal(await page.evaluate(()=>round59aTailReads.length),0);
    await page.waitForFunction(()=>round59aTailReads.length===1,null,{timeout:3500});
    const inline = await page.evaluate(()=>({text:round59aTailReads[0].text,at:round59aTailReads[0].at}));
    assert.match(inline.text,new RegExp('第'+calls.main+'个分支'));
    assert.deepEqual([calls.semantic,calls.position],[1,2]);
    mainWritesInline = false;
    await page.evaluate(async () => {
      const bridge = await LivingJapanReady, st = await import('/script.js');
      const groups = await import('/scripts/group-chats.js');
      const settings = bridge.store.read().livingJapanSettings;
      await bridge.session.runtime.saveSettings({...settings,castSourceMode:'sub_api'});
      const member = st.characters[0];
      groups.groups.push({id:'round59a-group',name:'Round59A',members:[member.avatar],disabled_members:[],
        chat_id:'round59a-chat',chats:['round59a-chat'],generation_mode:0,activation_strategy:1,allow_self_responses:true});
      if (!await groups.openGroupById('round59a-group')) throw Error('未进入隔离测试群聊');
      document.getElementById('send_textarea').value='';
      await groups.regenerateGroup();
    });
    await page.locator('#chat .mes:last-child [data-lj-swipe-confirm]').waitFor();
    assert.deepEqual([calls.semantic,calls.position],[1,2],'群聊整批重生成不应调用副接口');
    await page.evaluate(async () => {
      const st=await import('/script.js');
      await st.deleteLastMessage();
      await st.Generate('normal',{force_chid:0});
    });
    await page.waitForFunction(()=>SillyTavern.getContext().chat.at(-1).mes.includes('<ljworld_cast>'));
    assert.deepEqual([calls.semantic,calls.position],[1,3],'删除回帖再点名的群聊常规回复应自动定位');
    return {version,coldSwipes:2,coldRegenerates:1,coldSemantic:0,coldPosition:0,confirmedPosition:1,
      newSemantic:1,normalPosition:1,hotSwipeSemantic:0,hotSwipePosition:0,mainRequests:calls.main,events:sequence,
      foldedBeforeRead:true,finalInlineReads:1,inlineIdleMs:Math.round(inline.at-lastInput),
      groupRerollSemantic:0,groupRerollPosition:0,normalGroupPosition:1};
  } finally {
    await browser?.close();
    await gate.close();
  }
}

if (require.main === module) run().then(result=>console.log(JSON.stringify(result))).catch(error=>{console.error(error);process.exitCode=1;});
