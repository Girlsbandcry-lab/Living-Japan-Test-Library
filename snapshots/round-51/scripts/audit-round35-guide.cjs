'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const layout = process.argv[2] || 'desktop';
const label = {desktop:'横版',portrait:'电脑竖版',mobile:'手机'}[layout];
const output = process.env.LJ_TOUR_OUTPUT_DIR || path.resolve(__dirname,'../docs/轮次交接/assets/round35');
const proof = path.join(output,label+'-页面讲解与隐藏操作.json');

module.exports = async ({page,actions}) => {
  fs.mkdirSync(output,{recursive:true});
  if(layout==='portrait') await page.setViewportSize({width:760,height:1000});
  const f = await actions.open();
  const on = (frame,selector)=>frame.locator(selector).filter({visible:true}).first();
  let lastTap = 0;
  async function press(loc){
    if(layout!=='mobile') return loc.click();
    const wait=600-(Date.now()-lastTap);
    if(wait>0) await page.waitForTimeout(wait);
    await loc.tap();
    lastTap=Date.now();
  }
  const state = {errors:[],host:'127.0.0.1:8964',layout,viewport:page.viewportSize(),pageGuide:[],shortcuts:[]};
  async function backup() {
    if(!await on(f,'[data-lj-settings-tab=backup]').count()) await press(on(f,'#settingsButton,.tools7 button[title="设置"]'));
    await press(on(f,'[data-lj-settings-tab=backup]'));
  }
  const themeButton=on(f,'#themeButton,.tools7 button[title^="切换明暗"]');
  const theme=()=>f.evaluate(()=>document.body.dataset.theme);
  const save=()=>fs.writeFileSync(proof,JSON.stringify(state,null,2)+'\n');
  const composer=page.locator('#send_textarea');
  const draft=await composer.inputValue();
  for(const color of ['day','night']) {
    if(await theme()!==color) {
      await press(themeButton);
      await f.waitForFunction(v=>document.body.dataset.theme===v,color);
    }
    await backup();
    await on(f,'[data-page-guide-chapter]').selectOption('interface');
    await press(on(f,'[data-settings-action="guide-page"]'));
    const card=page.locator('.lj-guide-card:visible');
    const pick=card.locator('[data-guide-directory]');
    const title=card.locator('header strong');
    await pick.selectOption({label:'小日历 · 去诊断详查 ›'});
    await press(card.locator('[data-guide="open"]'));
    const calendar=on(f,'[data-story-peek-popover]');
    await calendar.waitFor();
    const before={title:await title.innerText(),calendarVisible:await calendar.count()===1};
    if(layout==='mobile' && color==='day') await page.screenshot({path:path.join(output,'页面讲解-小日历已打开.png')});
    await press(card.locator('[data-guide="next"]'));
    await calendar.waitFor({state:'hidden'});
    const after={title:await title.innerText(),calendarVisible:await calendar.count()===1};
    assert.notEqual(after.title,before.title);
    await pick.selectOption({label:'日间／夜间配色一键换'});
    await press(themeButton);
    const target=color==='night'?'day':'night';
    await f.waitForFunction(v=>document.body.dataset.theme===v,target,{timeout:8000});

    await press(card.locator('[data-guide="close"]'));
    await card.waitFor({state:'hidden'});
    state.pageGuide.push({color,before,after,topbarClick:{from:color,to:await theme()}}); save();
  }
  for(const tourColor of ['day','night']){
    if(await theme()!==tourColor){await press(themeButton);await f.waitForFunction(t=>document.body.dataset.theme===t,tourColor);}
    await backup();
    await on(f,'[data-workflow-chapter]').selectOption('tips');
    await press(on(f,'[data-settings-action="workflow-chapter"]'));
    const shell=page.locator('#living-japan-workflow-tour[open]');
    await shell.waitFor();
    const wf=await (await shell.locator('iframe').elementHandle()).contentFrame();
    await wf.waitForFunction(()=>window.workflowDemo?.progress?.stepIndex===0,null,{timeout:65000});
    await shell.locator('iframe').evaluate(node=>{
      window.__r35GuideErrors=[];
      node.addEventListener('lj-workflow-error',e=>window.__r35GuideErrors.push(e.detail));
    });
    const demo=()=>wf.evaluate(()=>{
      const frame=document.querySelector('#living-japan-shell iframe:not([hidden])');
      const doc=frame?.contentDocument,ui=frame?.contentWindow?.LivingJapanView?.ui;
      return {draft:document.querySelector('#send_textarea')?.value,titleDoubles:doc?.defaultView.__r35TitleDoubles||[],selected:ui?.state.selectedId,reading:doc?.querySelector('[data-lj-map="reading-filter"]')?.getAttribute('aria-pressed'),
        page:ui?.state.page,focus:ui?.bridge.session.runtime.getLastPreview()?.diagnostics?.placeMatch?.directPlaceIds,
        calendarTrial:ui?.storyCalendar?.trial?.clockEndpoint?.minutes,calendarText:ui?.storyCalendar?.params?.text,calendarReturn:Boolean(doc?.querySelector('[data-cal-return]')),
        position:document.querySelector('#workflowPosition')?.textContent,title:document.querySelector('#workflowTitle')?.textContent};
    });
    let previousDraft;
    for(let i=0;i<8;i++){
      await wf.waitForFunction(i=>window.workflowDemo?.progress?.stepIndex===i && !workflowDemo.progress.busy &&
        (workflowDemo.progress.pendingAction || workflowDemo.progress.completed || !document.getElementById('workflowRetry').hidden),i,{timeout:35000})
        .catch(async err=>{
          const current=await wf.evaluate(()=>({progress:workflowDemo.progress,status:document.querySelector('#workflowStatus').textContent,
            title:document.querySelector('#workflowTitle').textContent,buttons:[...document.querySelectorAll('#workflowNote button:not([hidden])')].map(b=>[b.id,b.innerText,b.disabled])}));
          state.errors.push({theme:tourColor,waitingForStep:i+1,current});save();
          await page.screenshot({path:path.join(output,label+'-隐藏技巧受阻.png')});throw err;
        });
      const before=await demo();
      const pending=await wf.evaluate(()=>workflowDemo.progress.pendingAction);
      if(pending) await press(on(wf,'#workflowNext:enabled'));
      await wf.waitForFunction(()=>workflowDemo.progress.completed && !workflowDemo.progress.busy || !document.getElementById('workflowRetry').hidden,null,{timeout:30000});
      const retry=on(wf,'#workflowRetry');
      if(await retry.count()){
        const inspectFailure=async()=>({
          error:await page.evaluate(()=>window.__r35GuideErrors?.at(-1)),
          visible:await wf.locator('#workflowStatus').innerText(),
          details:await wf.evaluate(()=>{
            const select=document.querySelector('#living-japan-floating-menu [data-quick-scene]'),menu=document.querySelector('#living-japan-floating-menu');
            const b=workflowDemo.bridge; return {selected:select?.value,stored:b.store.read().livingJapanSettings?.peerQuotaScene??null,
              normalized:b.session.engine.normalizeSettings(b.store.read().livingJapanSettings).peerQuotaScene,
              menuVisible:menu?.hidden===false,options:select?[...select.options].map(o=>o.value):[],progress:workflowDemo.progress};
          })
        });
        const failure=await inspectFailure();
        const outsideFailure= {theme:tourColor,index:i+1,title:before.title,first:failure};
        state.errors.push(outsideFailure);save();
        await page.screenshot({path:path.join(output,label+'-隐藏技巧受阻.png')});
        await press(on(wf,'#workflowExit'));
        await shell.waitFor({state:'hidden'});
        break;
      }
      const after=await demo();
      assert(after.title && !after.title.includes('正在打开'));
      const step={theme:tourColor,position:after.position,title:after.title};
      if(i===2){
        assert.notEqual(after.draft,previousDraft);
        assert(after.titleDoubles.includes('木窗咖啡店'));
        step.doubleClickedTitles=after.titleDoubles;
        const addition=after.draft.replace(previousDraft,'').trim();
        assert(addition.includes('示例县') && addition.includes('木窗咖啡店'),addition);
        step.appended=addition;
        if(layout==='portrait' && tourColor==='day') await page.screenshot({path:path.join(output,'隐藏技巧-双击店名追加.png')});
      }
      if(i===3){assert.equal(after.reading,'true');step.readingFilter=true;}
      if(i===4){assert(after.draft.includes('林荫庭院') && after.draft.includes('木窗咖啡店'));step.multiPlaceDraft=after.draft;}
      if(i===5){assert.equal(after.page,'diagnostic');assert.equal(after.focus.length,1);step.focus=after.focus;}
      if(i===6){
        assert.equal(after.calendarTrial,1380);assert.equal(after.calendarReturn,true);
        assert.equal(after.draft,before.draft);
        step.trial={minutes:after.calendarTrial,calendarText:after.calendarText,returnVisible:true,composerUnchanged:true};
        if(layout==='mobile' && tourColor==='night') await page.screenshot({path:path.join(output,'隐藏技巧-日历深夜试算.png')});
      }
      if(i===1) await wf.evaluate(()=>{
        const doc=document.querySelector('#living-japan-shell iframe:not([hidden])').contentDocument;
        doc.defaultView.__r35TitleDoubles=[];
        doc.addEventListener('dblclick',e=>{
          const title=e.target.closest?.('[data-map-title]');
          if(title) doc.defaultView.__r35TitleDoubles.push(title.textContent.trim());
        },true);
      });
      state.shortcuts.push(step); save();
      previousDraft=after.draft;
      const next=on(wf,i===7?'#workflowFinish':'#workflowNext');
      await press(next);
    }
    await shell.waitFor({state:'hidden'});
  }
  assert.equal(await composer.inputValue(),draft);
  state.hostDraftUnchanged=true;
  fs.writeFileSync(proof,JSON.stringify(state,null,2)+'\n');
  assert.equal(state.errors.length,0,'演示受阻 '+JSON.stringify(state.errors));
  assert.equal(state.shortcuts.length,16);
  return {reportFile:proof};
};

if(require.main===module){
  fs.mkdirSync(output,{recursive:true});
  const result=spawnSync(process.execPath,[path.join(__dirname,'audit-settings-runtime.cjs'),layout,'round30-host'],
    {stdio:'inherit',env:{...process.env,LJ_ROUND30_DRIVER:__filename,LJ_ROUND30_PROOF:proof}});
  process.exitCode=result.status??1;
}
