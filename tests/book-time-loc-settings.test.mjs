import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import { runLayoutCheck, systemBrowser } from './helpers/browser-layouts.mjs';

test('设置按目标书重新选择正文时间栏，沿用、省略、显式停用与取消均传到对应操作',systemBrowser,async t=>{
  const imports=`import {mountSettings} from '/ui/settings.js';import {createBaselineEngine} from '/src/baseline.js';import {ask,esc} from '/ui/dom.js';`;
  const result=await runLayoutCheck(t,['desktop','portrait','mobile'],imports,async()=>{
    const engine=createBaselineEngine(await fetch('/empty-runtime.json').then(r=>r.json()));
    const layout=new URL(location.href).searchParams.get('layout');
    const state={livingJapanSettings:engine.normalizeSettings({}),extensionUi:{}};
    const store={read:()=>state,subscribe:()=>()=>{}};
    const writes=[];
    let book={bookName:'旧B原书',mode:'custom',customActive:true,exists:true};
    let hasMacro=true;
    let slotClosed=false;
    const bridge={store,context:{},catalog:{},phoneLayoutOnly:layout==='mobile',session:{engine,runtime:{}},subscribe:store.subscribe,
      inspectEnvironmentReadiness:async()=>({canReadWrite:true,macroState:slotClosed?'slot-closed':hasMacro?'present':'absent',hasMacro,hasTimeLoc:true,boundPrimaryBook:book.bookName,timeLocTargets:{patch:book,bound:book}}),
      patchCurrentWorldbook:async opts=>{writes.push(['patch',opts]);return {bookName:book.bookName,timeLoc:book};},
      injectBoundCharacterWorldbook:async opts=>{writes.push(['bound',opts]);return {bookName:book.bookName,timeLoc:book};},
      cleanInjectedCharacterWorldbook:async opts=>{writes.push(['clean',opts]);return {removedCount:3};}};
    const ui={layout:layout==='desktop'?'desktop':'portrait',engine,bridge,state:{regionCode:'00'},ask,esc,notify(){}};
    const panel=mountSettings(ui);panel.openTab('backup');
    const tick=()=>new Promise(r=>setTimeout(r,20));
    const expect=(v,msg)=>{if(!v)throw Error(msg);};
    const patch=()=>document.querySelector('[data-settings-action="patch-companion-worldbook"]').click();
    const dialog=()=>document.querySelector('dialog[data-lj-ask][open]');
    const field=()=>dialog().querySelector('select[name="timeLocMode"]');
    const choice=id=>dialog().querySelector('[data-choice="'+id+'"]').click();
    patch();await tick();
    expect(dialog().textContent.includes(book.bookName)&&dialog().textContent.includes('保留原文')&&field().value==='','旧栏默认沿用，说明自写保留');
    choice('apply');await tick();expect(writes.length===1&&writes[0][1].bookName===book.bookName&&!('timeLocMode'in writes[0][1]),'沿用不传模式');
    book={bookName:'舞台书',mode:'absent',exists:true};hasMacro=false;
    patch();await tick();field().value='stage_epigraph';choice('inject_bound');await tick();
    expect(writes[1][0]==='bound'&&writes[1][1].bookName==='舞台书'&&writes[1][1].timeLocMode==='stage_epigraph','角色书精确传架空题记');
    book={bookName:'关闭的书',mode:'off',exists:true};hasMacro=true;
    patch();await tick();expect(field().value===''&&dialog().textContent.includes('已停用'),'不继承别书的舞台选择');
    field().value='off';choice('apply');await tick();expect(writes[2][1].timeLocMode==='off','显式停用传至当前书');
    slotClosed=true;
    patch();await tick();expect(dialog().textContent.includes('插槽尚未启用'),'关闭背景宏插槽仍可单独选本书时间栏');
    field().value='modern_epigraph';choice('apply');await tick();expect(writes[3][1].timeLocMode==='modern_epigraph','背景宏未开时可操作时间栏');
    patch();await tick();field().value='modern_minimal';choice('cancel');await tick();expect(writes.length===4,'取消不写书');
    document.querySelector('[data-settings-action="companion-worldbook"]').click();await tick();
    expect(field().value==='modern_minimal'&&[...field().options].map(o=>o.value).join(',')==='modern_minimal,modern_epigraph,stage_minimal,stage_epigraph,off','新下载提供四套和停用，默认现代极简');
    choice('cancel');
    const clean=()=>document.querySelector('[data-settings-action="clean-companion-worldbook"]').click();
    clean();await tick();expect(dialog().textContent.includes(book.bookName),'清理前可见目标书名');
    choice('cancel');await tick();expect(writes.length===4,'取消清理保留全书');
    clean();await tick();choice('clean');await tick();
    expect(writes[4][0]==='clean'&&writes[4][1].bookName===book.bookName,'确认后清理本角色书的注入条目');
    panel.destroy();
  },{'/empty-runtime.json':JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'))});
  assert.deepEqual(result,['ok','ok','ok']);
});
