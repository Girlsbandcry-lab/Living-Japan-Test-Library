'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const layout=process.argv[2]||'desktop',theme=process.env.LJ_TOUR_THEME||'day';
const label={desktop:'横窗',portrait:'电脑竖窗',mobile:'手机'}[layout]+'-'+{day:'日间',night:'夜间'}[theme];
const output=process.env.LJ_TOUR_OUTPUT_DIR || path.resolve(__dirname,'../docs/轮次交接/assets/round35');
const testAutoplay=process.env.LJ_TOUR_AUTO_FINISH==='1';
const file=path.join(output,label+(testAutoplay?'-自动礼炮实测.json':'-互动实测.json'));
async function audit({page,actions}){
  fs.mkdirSync(output,{recursive:true});
  if(layout==='portrait') await page.setViewportSize({width:760,height:1000});
  const result={layout,theme,viewport:page.viewportSize(),runs:[],screens:[],issues:[]};
  const touch=layout==='mobile';
  async function click(locator){if(touch)await locator.tap({timeout:4200});else await locator.click({timeout:4200});}
  async function shot(title){if(testAutoplay)return;const name=label+'-'+title+'.png';await page.screenshot({path:path.join(output,name)});result.screens.push(name);}
  const save=()=>fs.writeFileSync(file,JSON.stringify(result,null,2)+'\n');
  const root=page.locator('#living-japan-workflow-tour');
  for(const role of (process.env.LJ_TOUR_ROLE?[process.env.LJ_TOUR_ROLE]:['user','author'])){
    let frame;
    const run={role,steps:[],practiceCount:0,retries:{},repeatControls:[]};result.runs.push(run);
    try{
      await actions.close();
      await page.evaluate(async theme=>{
        const b=await LivingJapanReady;
        await b.store.update(s=>{
          s.extensionUi||={};s.extensionUi.theme=theme;
          s.extensionUi.workflowTour={seenVersion:'20261103-workflow-1'};
          return s;
        });
      },theme);
      await click(page.locator('#living-japan-open'));
      await root.waitFor();
      const choices=root.locator('[data-workflow-role]');
      assert.equal(await choices.count(),2);
      assert.equal(await root.getAttribute('data-theme'),theme==='day'?'light':'dark');
      if(role==='user' && ((layout==='desktop' && theme==='day') || (layout==='mobile' && theme==='night'))) await shot('首开选择');
      await root.evaluate(el=>{window.__r35Faults=[];el.addEventListener('lj-workflow-error',event=>window.__r35Faults.push(event.detail),true);});
      await click(choices.locator('xpath=self::*[@data-workflow-role="'+role+'"]'));
      const el=root.locator('iframe');
      await el.waitFor({timeout:65000});
      frame=await (await el.elementHandle()).contentFrame();
      await frame.waitForFunction(()=>window.workflowDemo?.progress.stepIndex>=0,null,{timeout:60000});
      run.entry=await frame.evaluate(()=>Object.fromEntries(new URLSearchParams(location.search)));
      assert.equal(run.entry.layout,layout);assert.equal(run.entry.theme,theme);
      await frame.evaluate(()=>{window.__r35Clicks=[];for(const name of ['pointerdown','pointerup','click','touchstart']) window.addEventListener(name,event=>{const target=event.target;if(target.closest?.('#workflowNote,#workflowCelebration')){window.__r35Clicks.push([name,target.id||target.tagName,Math.round(performance.now())]);window.__r35Clicks=window.__r35Clicks.slice(-15);}},true);});
      let reachedTips=false, tipDraft;
      const demoDraft=()=>frame.locator('#send_textarea').inputValue();
      async function frameState(){
        return frame.evaluate(()=>{
          const s=workflowDemo.progress, q=id=>document.getElementById(id);
          const active=['workflowRetry','workflowFinish','workflowNextChapter','workflowNext'].find(id=>!q(id).hidden && !q(id).disabled);
          return {step:s.stepIndex,chapter:s.chapterIndex,id:q('workflowChapterSelect').value,title:q('workflowTitle').textContent,ready:!s.busy,pending:s.pendingAction,done:s.completed,celebration:s.celebrating,button:active,focused:document.activeElement?.id,status:q('workflowStatus').textContent};
        });
      }
      for(let pass=0;pass<180;pass++){
        await frame.waitForFunction(()=>{
          const p=window.workflowDemo?.progress;
          return p&&!p.busy&&(p.celebrating||['workflowRetry','workflowFinish','workflowNextChapter','workflowNext'].some(id=>{const b=document.getElementById(id);return !b.hidden&&!b.disabled;}));
        },null,{timeout:28000});
        const state=await frameState();
        if(state.celebration){
          assert(!reachedTips);
          const expected=role==='user'?17:27;
          assert.equal(run.steps.length,expected,'主线完成步数');
          await frame.waitForTimeout(360);
          run.celebration=await frame.evaluate(()=>{
            const q=id=>document.getElementById(id), rectangle=e=>{
              const r=e.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom].map(x=>Math.round(x*10)/10);
            }, host=q('workflowCelebration'),card=host.querySelector('article'),cta=q('workflowOpenTips');
            const b=cta.getBoundingClientRect(), inside=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)?.closest('#workflowOpenTips')===cta;
            return {badge:q('workflowCelebrateBadge').textContent,greeting:q('workflowCelebrateTitle').textContent,
              guides:Array.from(card.querySelectorAll('.workflow-celebrate-item')).map(x=>x.textContent.trim()),
              card:rectangle(card),cta:rectangle(cta),viewport:[innerWidth,innerHeight],scrollWidth:document.documentElement.scrollWidth,
              scrollPanel:[host.clientHeight,host.scrollHeight],confetti:q('workflowConfetti').children.length,focus:document.activeElement.id,
              noteHidden:q('workflowNote').hidden,ringHidden:q('workflowRing').hidden,
              pointerHidden:q('workflowPointer').hidden,ctaReceivesClick:inside,ctaBackground:getComputedStyle(cta).backgroundImage};
          });
          const c=run.celebration;
          assert.equal(c.greeting,'有耐心看完的你试图自力更生！说明你不是纯奶龙！恭喜你走完流程有了基础提问的资格！');
          assert.equal(c.guides.length,2);assert(c.guides[0].includes('页面讲解 · 查按钮用途')&&c.guides[1].includes('完整流程演示'));
          assert(c.confetti>0 && c.noteHidden && c.ringHidden && c.pointerHidden);
          assert.equal(c.focus,'workflowOpenTips');
          const overflow=c.card[0]<-1||c.card[2]>c.viewport[0]+1||c.scrollWidth>c.viewport[0]+1;
          if(overflow||!c.ctaReceivesClick) result.issues.push({role,kind:'礼炮位置',overflow,ctaReceivesClick:c.ctaReceivesClick});
          if(role===(theme==='day'?'user':'author')) await shot('主线礼炮');
          const focus=[];
          for(let i=0;i<10;i++){
            await page.keyboard.press('Tab');
            focus.push(await frame.evaluate(()=>({id:document.activeElement.id,where:document.activeElement.closest('#workflowCelebration')?'礼炮':document.activeElement.closest('#workflowChrome')?'顶栏':'底层'})));
          }
          run.tabCycle=focus;
          if(focus.some(x=>x.where==='底层')||!focus.some(x=>x.id==='workflowOpenTips')||!focus.some(x=>x.id==='workflowCelebrateExit')) result.issues.push({role,kind:'Tab 焦点',focus});
          await click(frame.locator('#workflowOpenTips'));reachedTips=true;
          await frame.waitForFunction(()=>workflowDemo.progress.bonusUnlocked&&!workflowDemo.progress.celebrating&&document.getElementById('workflowChapterSelect').value==='tips');
          continue;
        }
        if(state.id==='tips' && state.done && state.step===1) tipDraft=await demoDraft();
        if(state.done && state.id==='tips' && state.step===2 && !run.titleAppend){
          const current=await demoDraft();
          assert(tipDraft && current.startsWith(tipDraft) && current.slice(tipDraft.length).includes('庭院会馆 木窗咖啡店'),'双击示例店名未追加完整母楼与地点');
          run.titleAppend={before:tipDraft,after:current};
        }
        if(state.done && state.id==='tips' && state.title.includes('原地拨表')&&!run.calendar){
          run.calendar=await frame.evaluate(()=>{
            const doc=document.querySelector('#living-japan-shell iframe:not([hidden])').contentDocument;
            const pop=doc.querySelector('[data-story-peek-popover]:not([hidden])');
            const term=Array.from(pop?.querySelectorAll('.lj-peek-grid dt')||[]).find(x=>x.textContent.includes('时刻'));
            return {value:term?.nextElementSibling?.textContent,label:pop?.querySelector('[data-cal-return]')?.textContent};
          });
          assert(run.calendar.label?.includes('退回实况')&&run.calendar.value?.includes('23:00'),JSON.stringify(run.calendar));
        }
        if(state.done){
          const existing=run.steps.some(x=>x.id===state.id && x.step===state.step);
          if(!existing) run.steps.push({id:state.id,step:state.step,title:state.title});
        }
        if(state.button==='workflowRetry'){
          const key=state.id+'/'+state.step;run.retries[key]=(run.retries[key]||0)+1;
          if(run.retries[key]>2) throw Error('同一步通过实际重试按钮两次仍报错 '+key);
          await click(frame.locator('#workflowRetry'));await frame.waitForTimeout(300);continue;
        }
        if(state.button==='workflowFinish'&&reachedTips){
          assert.equal(state.id,'tips');
          const tips=run.steps.filter(x=>x.id==='tips');
          assert(tips.some(x=>x.title.includes('双击')) && tips.some(x=>x.title.includes('日历')));
          assert.equal(tips.length,8);
          run.tipsComplete=tips.length;
          if((layout==='desktop' && theme==='day' && role==='user')||(layout==='mobile' && theme==='night' && role==='author')) await shot('隐藏技巧通关');
          await click(frame.locator('#workflowFinish'));await root.waitFor({state:'hidden'});
          break;
        }
        if(state.button==='workflowNext'&&state.pending) run.practiceCount++;

        if(testAutoplay && state.button==='workflowFinish' && !reachedTips){
          const started=Date.now();
          await click(frame.locator('#workflowPlay'));
          await frame.waitForFunction(()=>workflowDemo.progress.celebrating,null,{timeout:14000});
          run.autoFinishMs=Date.now()-started;
          continue;
        }
        await click(frame.locator('#'+state.button));
        const changed=()=>frame.waitForFunction(prev=>{
          const s=workflowDemo.progress;
          return s.celebrating||s.stepIndex!==prev.step||s.chapterIndex!==prev.chapter||s.pendingAction!==prev.pending||s.completed!==prev.done||!document.getElementById('workflowRetry').hidden;
        },state,{timeout:1800});
        try{await changed();}
        catch{
          const current=await frameState();
          if(current.ready && current.button===state.button){
            const traces=await frame.evaluate(()=>window.__r35Clicks);
            run.repeatControls.push({id:state.id,step:state.step,button:state.button,traces});
            await click(frame.locator('#'+state.button));
            try{await changed();}
            catch{
              const after=await frameState();
              if(after.ready && after.button===state.button){
                run.repeatControls.at(-1).keyboardRecovery=true;
                await frame.locator('#'+state.button).press('Enter');
              }
            }
          }
          await frame.waitForFunction(prev=>{const s=workflowDemo.progress;return s.celebrating||s.stepIndex!==prev.step||s.chapterIndex!==prev.chapter||s.pendingAction!==prev.pending||s.completed!==prev.done||!document.getElementById('workflowRetry').hidden;},state,{timeout:20000});
        }
      }
      assert(run.tipsComplete,'未完成隐藏技巧');
      console.log(label,role,'主线及隐藏技巧完成',run.steps.length);
    }catch(error){
      run.error=String(error.message).split('Call log:')[0].slice(0,390);
      run.reportedErrors=await page.evaluate(()=>window.__r35Faults);
      if(frame && !frame.isDetached()) run.last=await frame.evaluate(()=>({progress:window.workflowDemo?.progress,menu:document.querySelector('#living-japan-floating-menu')?.hidden,selectedScene:document.querySelector('[data-quick-scene]')?.value,currentScene:window.workflowDemo?.bridge?.store?.read()?.livingJapanSettings?.peerQuotaScene,traces:window.__r35Clicks,title:document.getElementById('workflowTitle')?.textContent,position:document.getElementById('workflowPosition')?.textContent,status:document.getElementById('workflowStatus')?.textContent})).catch(()=>null);
      console.log(label,role,run.error,run.reportedErrors,run.last?.title);
      result.issues.push({role,kind:'操作受阻',error:run.error});
      if(layout==='desktop' && theme==='day' && role==='user') await shot('用户-受阻');
      if(await root.isVisible()) {await page.keyboard.press('Escape');await root.waitFor({state:'hidden',timeout:4000}).catch(()=>{});}
    }
    save();
  }
  return {reportFile:file};
}
module.exports=audit;
if(require.main===module){
  const r=spawnSync(process.execPath,[path.join(__dirname,'audit-settings-runtime.cjs'),layout,'round30-host'],
    {stdio:'inherit',env:{...process.env,LJ_ROUND30_DRIVER:__filename,LJ_ROUND30_PROOF:file}});
  process.exitCode=r.status??1;
  if(!process.exitCode){
    const proof=JSON.parse(fs.readFileSync(file,'utf8'));
    if(proof.issues.length||!proof.transport?.unchanged||proof.runs.some(x=>!x.tipsComplete)) process.exitCode=1;
  }
}
