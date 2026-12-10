import assert from 'node:assert/strict';
import test from 'node:test';
import {aiQuickClassifyWorldbookEntries,cachedWorldbookCategories} from '../src/worldbook-categories.js';
import {worldbookPickerEntries} from '../src/cast-character-reader.js';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

test('1640 条目录与重号附书各有明确归属，漏号和冲突保留为未分类、陌生号忽略，正文从未进入请求',async()=>{
  const data=Object.fromEntries(Array.from({length:1640},(_,uid)=>[uid,{uid,disable:uid<918,constant:uid%2===0,
    comment:uid===20?'小雪的放学后打工事件':'目录'+uid,key:uid===920 ? [] : ['小雪'],content:'绝不可发送的正文',position:uid%2}]));
  const original=JSON.stringify(data);
  const entries=[...worldbookPickerEntries('小说本体',{entries:data}),...worldbookPickerEntries('附书',{entries:{20:{uid:20,comment:'另一条目',content:'电影原作全文'}}})];
  assert.equal(entries.filter(e=>e.light==='grey').length,918);
  const store=new Map(),storage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};
  let calls=0;
  const send=async({messages,frameSources})=>{
    calls++;
    const text=messages[1].content;
    assert.deepEqual(frameSources,{directoryOnly:true});
    assert.match(text,/\[B1\] 小说本体/);assert.match(text,/\[B2\] 附书/);
    assert.match(text,/20\|小雪的放学后打工事件\|灰\|小雪/);
    assert.match(text,/^920\|目录920\|蓝\|$/mu);
    assert.equal(text.split('<worldbook_catalog>').length,2);
    assert.match(messages[0].content,/四至八个汉字/u);
    assert.equal(text.split('\n').filter(line=>/^\d+\|/u.test(line)).length,1641);
    assert.doesNotMatch(text,/绝不可发送|电影原作全文/);
    return 'B1|日常打工事件|20\nB1|学院生活|0-19,21-1639\nB2|影视资料|20';
  };
  const tags=await aiQuickClassifyWorldbookEntries({entries,send,storage});
  assert.equal(calls,1);assert.equal(tags.size,1641);assert.equal(tags.get('附书::20'),'影视资料');
  assert.equal(tags.get('小说本体::20'),'日常打工事件');assert.equal(JSON.stringify(data),original);
  assert.equal(cachedWorldbookCategories(entries,{},storage).size,1641);
  const oldStorage = new Map([['living_japan_worldbook_categories_v3', [...store.values()][0]]]);
  assert.equal(cachedWorldbookCategories(entries,{},{getItem:key=>oldStorage.get(key)}),null);
  const reply='B1|学院|0 - 1630,8000\nB1|学院|0\nB1|打工|43\nB1||1631\nB1|不明|1632\nB1|未知|1633\nB2|附书|20\nB99|错误书|1';
  const partial=await aiQuickClassifyWorldbookEntries({entries,storage,forceRefresh:true,send:async()=>reply});
  assert.equal(partial.size,1641);
  for(const uid of [43,1631,1632,1633,1639])assert.equal(partial.get('小说本体::'+uid),'未分类');
  assert.equal(partial.get('小说本体::20'),'学院');assert.equal(partial.get('附书::20'),'附书');
  assert.equal(partial.get('小说本体::0'),'学院');assert.equal(partial.has('小说本体::8000'),false);
  assert.deepEqual(cachedWorldbookCategories(entries,{},storage),partial);
  for(const invalid of ['','没有可读回单','B1|陌生号|8000','B3|其他书|20']){
    await assert.rejects(aiQuickClassifyWorldbookEntries({entries,storage,forceRefresh:true,send:async()=>invalid}),/没有匹配/);
    assert.deepEqual(cachedWorldbookCategories(entries,{},storage),partial);
  }
  assert.equal(cachedWorldbookCategories([{...entries[0],light:'blue'},...entries.slice(1)],{},storage),null);
  assert.equal(cachedWorldbookCategories(entries,{taskSystemPrompts:{worldbookCatalog:'我的分类规则'}},storage),null);
});

test('据点与制作用同一个分类连接发出同样的目录，选择与解绑即时生效',systemBrowser,async t=>{
  const imports = "import {createWorkbenchCopilot} from '/ui/workbench-copilot-actions.js'; import {createAnchorWorkflow} from '/src/cast-anchor-modal-workflow.js';";
  const results = await runLayoutCheck(t,['desktop'],imports,async()=>{
    const check=(ok,message)=>{if(!ok) throw Error(message);};
    const settings={subApiPresets:['writing','location','catalog','new'].map(id=>({id,name:id,model:id,viaTavern:false,url:'https://example.invalid/v1'})),
      subApiBindings:{anchorPlanner:'custom:location',authorWorkbench:'custom:writing',worldbookClassifier:'custom:catalog'},
      taskSystemPrompts:{worldbookCatalog:'共享目录测试规则'}};
    const store={read:()=>({livingJapanSettings:settings}),update:async write=>write({livingJapanSettings:settings})};
    const sources=[{bookName:'书',uid:1,entryKey:'书::1',title:'标题',content:'禁止出现的正文',keys:['触发词'],light:'green'}];
    const host=document.createElement('section');document.body.append(host);
    const state={activeKey:'A',selectedProfileId:'custom:writing',connectionProfiles:[],availableWorldbooks:[],loadedBookNames:['书'],
      bookPickerState:{},bookCategories:new Map(),pickedMap:new Map(),evalPackSuggestions:[],charBlueEntries:sources,
      workshopSummaryEntries:[],aiChatHistory:[],checklist:[],stagingItems:[],compileWarnings:[],aiChatInput:'',
      surveyCustomText:'',aiStreamingPreview:'',aiSubMode:'workspace',batchSize:1};
    const draft={title:'工程',mapId:'japan',places:[],workbenchMaterials:[]}, context={chatId:'test'};
    const records=[], reports=[];
    const send=async request=>{records.push([request.presetId,request.model,request.messages]);return 'B1|资料|1';};
    const bench=createWorkbenchCopilot({state,panel:()=>host,shell:host,currentDraft:()=>draft,resolveHostContext:()=>context,
      renderActiveSector(){},refreshConnectionProfiles(){},markDirty(){},notify:message=>reports.push(message),
      bridge:{store,copilotSendRequest:send},hostWin:window,hostDoc:document});
    const modalState={wbEntries:sources,aiQuickTags:new Map()};
    const anchor=createAnchorWorkflow({modalState,requests:{customSender:send},currentSettings:()=>settings,keyStorage:()=>null,
      getContext:()=>context,resolvePlannerApi(){throw Error('分类用了选址连接');},setStatus:message=>reports.push(message),render(){}});
    bench.renderAiPanel();
    const select=()=>host.querySelector('[data-wbp-classifier]');
    const classify=async()=>{
      host.querySelector('[data-wbp-act="classify"]').click();
      for(let i=0;state.bookPickerState.classifying && i<40;i++)await new Promise(done=>setTimeout(done,5));
    };
    const selectBinding=async value=>{
      const el=select();el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));await Promise.resolve();
    };
    check(select().value==='custom:catalog','制作台显示当前全局分类连接');
    await classify();
    await anchor.runAiQuickClassify({forceRefresh:true});
    await selectBinding('custom:new');await classify();await anchor.runAiQuickClassify({forceRefresh:true});
    check(JSON.stringify(records.map(r=>r.slice(0,2)))===JSON.stringify(['catalog','catalog','new','new'].map(v=>[v,v])),JSON.stringify({records,reports}));
    const prompt=JSON.stringify(records[0][2]);
    check(records.every(r=>JSON.stringify(r[2])===prompt) && prompt.includes('共享目录测试规则') && prompt.includes('标题') && !prompt.includes('禁止出现的正文'),'两端使用相同目录提示词');
    check(state.selectedProfileId==='custom:writing' && settings.subApiBindings.anchorPlanner==='custom:location','选址与写作连接保留');
    await selectBinding('');await classify();await anchor.runAiQuickClassify({forceRefresh:true});
    check(records.length===4 && select().selectedOptions[0].text==='未绑定','解绑后不再发送');
  });
  assert.deepEqual(results,['ok']);
});

test('共享选择器三端日夜灯态、全量正反选、清空及悬浮抽屉零位移',systemBrowser,async t=>{
  const layouts=['desktop','portrait','mobile'];
  const results=await runLayoutCheck(t,layouts,"import {mountWorldbookPicker} from '/ui/worldbook-picker.js';",async()=>{
    frameElement.height=700;
    const css=document.createElement('link');css.rel='stylesheet';css.href='/ui/worldbook-picker.css';document.head.append(css);
    await new Promise(resolve=>css.onload=resolve);
    const host=document.createElement('div');document.body.prepend(host);
    const check=(ok,msg)=>{if(!ok)throw Error(msg);};
    const entries=Array.from({length:200},(_,i)=>({bookName:'书',uid:i,entryKey:'书::'+i,title:'词'+i,keys:['触发'],light:['blue','green','grey'][i%3]}));
    const tags=new Map(entries.map((e,i)=>[e.entryKey,i<160?'学院人物':'深夜送货事件']));
    for(const theme of ['day','night']){
      document.body.dataset.theme=theme;
      const palette=theme==='day'?['#fcfaf4','#18293a','#43576b']:['#152437','#eee8dc','#b0c3d8'];
      const paletteKeys=['--ljc-paper-bg','--ljc-ink','--ljc-ink-secondary'];
      paletteKeys.forEach((key,i)=>host.style.setProperty(key,palette[i]));
      const selected=new Set();
      mountWorldbookPicker(host,{entries,tags,state:{},getPurpose:e=>selected.has(e.entryKey)?'selected':'',
        setPurpose:(e,v)=>{if(v)selected.add(e.entryKey);else selected.delete(e.entryKey);},onClassify:()=>{}});
      const button=act=>host.querySelector('[data-wbp-act="'+act+'"]');
      check(host.querySelector('[data-wbp-filter="ai:学院人物"]').textContent.includes('(160)'),'分类计数');
      check(host.querySelector('summary').textContent.includes('160'),'分组头计数');
      const adjacent=host.querySelector('[data-wbp-list]');
      const rect=adjacent.getBoundingClientRect().toJSON();
      button('batch').click();check(host.querySelector('[popover]').matches(':popover-open'),'打开抽屉');
      const rgb=hex=>'rgb('+[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)).join(', ')+')';
      const menuStyle=getComputedStyle(host.querySelector('[popover]')), metaStyle=getComputedStyle(host.querySelector('.lj-wbp-row small'));
      check(menuStyle.backgroundColor===rgb(palette[0])&&getComputedStyle(button('all')).color===rgb(palette[1]),'批量浮层纸色与文字必须取自同一主题');
      check(metaStyle.color===rgb(palette[2])&&metaStyle.opacity==='1','书名与 UID 应保留主题次文字的完整对比');
      check(JSON.stringify(rect)===JSON.stringify(adjacent.getBoundingClientRect().toJSON()),'列表移动');
      button('all').click();check(selected.size===200,'全选跨出第一页');
      host.querySelector('[data-wbp-filter="grey"]').click();button('batch').click();button('invert').click();check(selected.size===134,'灰灯反选');
      host.querySelector('[data-wbp-filter="grey"]').click();host.querySelector('[data-wbp-check]').click();check(selected.size===135,'手选灰灯');
      button('batch').click();button('clear').click();check(!selected.size,'全清');
      button('batch').click();button('blue').click();check(selected.size===67,'蓝灯快选');
      let refresh=null;
      mountWorldbookPicker(host,{entries,tags:new Map(),state:{},getPurpose:()=>'',setPurpose:()=>{},onClassify:force=>{refresh=force}});
      const unknown=host.querySelector('[data-wbp-filter="ai:未分类"]');
      check(unknown?.textContent.includes('(200)'),'首次打开全部条目可由未分类筛出');
      unknown.click();
      check(host.querySelectorAll('[data-wbp-row]').length>0,'首次未分类筛选看得到原条目');
      check(host.querySelector('[data-wbp-act=classify]').textContent==='开始分类','未分类未虚构成功状态');
      host.querySelector('[data-wbp-act=classify]').click();check(refresh===false,'首次点击不应跳过缓存查验');
      const manyTags=new Map(entries.map((e,i)=>[e.entryKey,'校园支线角色与事件'+(i%135)]));
      mountWorldbookPicker(host,{entries,tags:manyTags,state:{},getPurpose:()=>'',setPurpose:()=>{}});
      const filters=host.querySelector('[data-wbp-filters]'), last=filters.lastElementChild;
      const bounds=filters.getBoundingClientRect(), listTop=host.querySelector('[data-wbp-list]').getBoundingClientRect().top;
      check(filters.scrollHeight>filters.clientHeight && bounds.height<=92,'135类应限制在三行左右');
      last.focus();
      check(filters.scrollTop>0 && document.activeElement===last,'键盘聚焦末个分类会自动滚到可见位置');
      last.click();
      check(host.querySelector('[data-wbp-list]').getBoundingClientRect().top===listTop,'切换末个分类不能推走条目');

    }
  },{'/fixture/directory-check.json':{}});
  assert.deepEqual(results,layouts.map(()=>'ok'));
});
