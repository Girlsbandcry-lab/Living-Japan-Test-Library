import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runLayoutCheck, systemBrowser} from './helpers/browser-layouts.mjs';
import {cleanInjectedEntriesFromBoundCharacterBook} from '../src/companion-worldbook.js';

const layouts = ['desktop','portrait','mobile'];
const empty = JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));

test('常用设置手动打开当前角色书的两步选择，同时保留清理确认', systemBrowser, async t => {
  const imports = `import {mountSettings} from '/ui/settings.js';import {createBaselineEngine} from '/src/baseline.js';import {ask,esc} from '/ui/dom.js';`;
  const result = await runLayoutCheck(t, layouts, imports, async () => {
    const engine = createBaselineEngine(await fetch('/empty-runtime.json').then(r => r.json()));
    const state = {livingJapanSettings:engine.normalizeSettings({}),extensionUi:{}};
    const layout = new URL(location.href).searchParams.get('layout');
    const store = {read:()=>state,subscribe:()=>()=>{}};
    const bookName = '已绑定的角色主书';
    const writes = [];
    const bridge = {store,context:{},catalog:{},phoneLayoutOnly:layout==='mobile',session:{engine,runtime:{}},subscribe:store.subscribe,
      openCharacterBookSetup:async()=>{writes.push('setup');return null;},
      inspectEnvironmentReadiness:async()=>({boundPrimaryBook:bookName}),
      cleanInjectedCharacterWorldbook:async opts=>{writes.push(opts.bookName);return {removedCount:3};}};
    const panel=mountSettings({layout:layout==='desktop'?'desktop':'portrait',engine,bridge,state:{regionCode:'00'},ask,esc,notify(){}});
    const tick=()=>new Promise(r=>setTimeout(r,20));
    const click=selector=>document.querySelector(selector).click();
    const check=(value,msg)=>{if(!value) throw Error(msg);};
    const clean='[data-settings-action="clean-companion-worldbook"]';
    for (const mode of ['simple','author']) {
      state.extensionUi.interfaceMode=mode; document.body.dataset.interfaceMode=mode;
      panel.openTab('common');
      const controls = ['patch-companion-worldbook','clean-companion-worldbook'].map(action =>
        document.querySelector('[data-settings-action="'+action+'"]'));
      check(controls.every(control => control && !control.disabled && getComputedStyle(control).display !== 'none'),
        mode+' 模式下的常用设置入口');
    }
    click('[data-settings-action="patch-companion-worldbook"]');await tick();
    check(writes.join('|')==='setup','打开角色书设置');
    click(clean);await tick();
    check(document.querySelector('dialog[open]').textContent.includes(bookName),'确认时显示目标书名');
    click('[data-choice="cancel"]');await tick();check(writes.length===1,'取消不会清理');
    click(clean);await tick();click('[data-choice="clean"]');await tick();
    check(writes.join('|')==='setup|'+bookName,'确认后清理当时所选的书');
    panel.openTab('backup');
    check(!document.querySelector('[data-settings-action="companion-worldbook"]'),'退役全局下载引导');
    panel.destroy();
  }, {'/empty-runtime.json':empty});
  assert.deepEqual(result,['ok','ok','ok']);
});

test('清理仅写当前人物主书；群聊无当前人物或裸卡均不会清理其他来源',async()=>{
  const writes=[];
  const ctx={
    characterId:0, characters:[{data:{extensions:{world:'甲主书'}}}, {data:{extensions:{world:'乙主书'}}}, {}],
    chatMetadata:{world_info:'群聊书'}, extensionSettings:{world_info:{globalSelect:['全局书']}},
    loadWorldInfo:async()=>({entries:{0:{livingJapanOwned:'locator',content:'{{ljworldcast}}'}}}),
    saveWorldInfo:async name=>{writes.push(name);},
  };
  const clean=opts=>cleanInjectedEntriesFromBoundCharacterBook(ctx,{doc:null,...opts});
  assert.equal((await clean({bookName:'甲主书'})).removedCount,1);
  ctx.groupId='群'; ctx.characterId=1;
  await assert.rejects(clean({bookName:'甲主书'}),/已更换/);
  assert.equal((await clean({bookName:'乙主书'})).removedCount,1);
  for (const current of [null,2]) {
    ctx.characterId=current;
    await assert.rejects(clean({}),/未绑定/);
  }
  assert.deepEqual(writes,['甲主书','乙主书']);
});

test('同一窗口切换历法和题记、先选书再绑定、单独取消全局勾选以及恢复和关闭', systemBrowser, async t => {
  const result = await runLayoutCheck(t, layouts, "import {showCharacterBookWizard} from '/ui/character-book-wizard.js';", async () => {
    const css = document.createElement('link');
    css.rel='stylesheet';css.href='/ui/character-book-wizard.css';
    const loaded = new Promise((ok,fail)=>{css.onload=ok;css.onerror=fail;});document.head.append(css);await loaded;
    const bookName='角色主书与一段很长的书名'.repeat(5);
    const setup={cardId:0,cardName:'演示卡',bookName,canWrite:true,legacyGlobalBooks:['旧配套书']};
    const dialog=()=>document.querySelector('dialog.lj-character-book-wizard[open]');
    const choice=name=>dialog().querySelector('[data-cbw-choice="'+name+'"]');
    const action=name=>dialog().querySelector('[data-cbw-action="'+name+'"]');
    const tick=()=>new Promise(r=>setTimeout(r,10));
    const check=(value,msg)=>{if(!value)throw Error(msg);};
    for(const theme of ['day','night']) {
      for(const calendar of ['modern','stage']) for(const format of ['minimal','epigraph']) {
        const calls=[];
        const result=showCharacterBookWizard({document,setup,theme,onConfirm:async input=>{calls.push(input);return input;},
          onUnselectLegacy:async names=>{calls.push(names.join('|'));}});
        const first=dialog();
        check(first.dataset.theme===theme && first.scrollWidth<=first.clientWidth, '主题或首步横溢');
        action('unselect').click();await tick();check(calls.join('|')==='旧配套书'&&!action('unselect'),'独立取消勾选');
        choice(calendar).click();check(dialog()===first && action('confirm').disabled,'同窗递进，须选择版式');
        choice(format).click();action('back').click();check(!!choice('modern'),'可以回到历法');
        choice(calendar).click();choice(format).click();
        check(calls.length===1 && !action('confirm').disabled && first.scrollWidth<=first.clientWidth,'确认前只改变选择');
        action('confirm').click();
        const selection=await result;
        check(!dialog() && calls.length===2 && selection.cardId===0 && selection.bookName===bookName &&
          selection.timeLocMode===calendar+'_'+format && !selection.bindBookName,'注入当前卡的准确模板');
      }
    }
    const group={groupId:'组',cardId:null,books:['作者主书'],members:[{cardId:8,cardName:'裸卡',bookName:''},{cardId:9,cardName:'另一人',bookName:'另一册'}],canWrite:true};
    const signal=new AbortController();
    let failed=false;
    const bare=showCharacterBookWizard({document,setup:group,theme:'day',signal:signal.signal,onConfirm:async data=>{
      check(data.cardId===8 && data.bindBookName==='作者主书' && !data.bookName,'只绑定所选的书');
      if (!failed) {failed=true;throw Error('本次保存失败');}return data;
    }});
    check(choice('stage').disabled, '群聊无发言人需先选卡');
    const select=(name,value)=>{const el=dialog().querySelector('select[name="'+name+'"]');el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));};
    select('member','8');check(choice('stage').disabled && dialog().textContent.includes('选择要绑定的主世界书'),'裸卡提示选书');
    select('book','作者主书');choice('stage').click();choice('epigraph').click();action('confirm').click();await tick();
    check(dialog().textContent.includes('本次保存失败') && !action('confirm').disabled,'失败保留可重试的选择');
    action('confirm').click();await bare;
    const empty=showCharacterBookWizard({document,setup:{...setup,bookName:'',books:[],legacyGlobalBooks:[]},signal:signal.signal});
    check(choice('modern').disabled && !dialog().querySelector('select') && dialog().textContent.includes('先在酒馆'),'没有现成书时回酒馆绑定');
    signal.abort();check((await empty)===null && !dialog(),'换卡可取消旧窗口');
    const cancel=showCharacterBookWizard({document,setup});
    choice('modern').click();action('cancel').click();check((await cancel)===null && !dialog(),'取消不注入');
  }, {'/empty-runtime.json':empty});
  assert.deepEqual(result,['ok','ok','ok']);
});
