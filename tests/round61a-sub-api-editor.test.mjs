import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

test('实际设置页预设抽屉在横版、电脑竖版、手机昼夜均可点击，三种方式、四种协议与三栏错误行可修正后保存',systemBrowser,async t=>{
  const runtime=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  const imports="import {createBaselineEngine} from '/src/baseline.js';import {mountSettings} from '/ui/settings.js';import {applyTheme,esc} from '/ui/dom.js';";
  const layouts=['desktop','portrait','mobile'];
  const results=await runLayoutCheck(t,layouts,imports,async()=>{
    const layout=new URL(location.href).searchParams.get('layout');
    const desktop=layout==='desktop';
    document.body.dataset.layout=desktop?'desktop':'portrait';
    frameElement.height=840;
    document.getElementById('ljLoading')?.remove();
    const root=document.querySelector(desktop?'#ljSettingsPage':'[data-page-root="settings"]');
    root.hidden=false;
    const engine=createBaselineEngine(await (await fetch('/fixture/editor-runtime.json')).json());
    const settings=engine.normalizeSettings({subApiPresets:[{id:'editor',name:'测试方案',model:'fixture',mode:'custom_direct',url:'https://fixture.invalid/v1'}]});
    const persist={revision:1,extensionUi:{theme:'day',favorites:[]},livingJapanSettings:settings};
    const subscribers=new Set(),changed=()=>subscribers.forEach(fn=>fn());
    const store={read:()=>persist,update:async fn=>{fn(persist);persist.revision++;changed();},subscribe:fn=>{subscribers.add(fn);return()=>subscribers.delete(fn);}};
    const profiles=[{id:'test-connection',name:'已保存的命名连接'}];
    const ctx={extensionSettings:{connectionManager:{profiles}},ConnectionManagerRequestService:{getSupportedProfiles:()=>profiles}};
    let saves=0;
    const page=mountSettings({layout:desktop?'desktop':'portrait',engine,esc,notify(){},state:{regionCode:'00'},bridge:{
      engine,store,context:ctx,catalog:{availability:()=>({available:true})},phoneLayoutOnly:layout==='mobile',
      session:{engine,runtime:{saveSettings:async value=>{saves++;persist.livingJapanSettings=engine.normalizeSettings(value);persist.revision++;changed();}}},
      subscribe:store.subscribe,
    }});
    const host=root.querySelector(desktop?'#set12Content':'#settingsScroll');
    const erroneousLines=[];
    const ok=(value,message)=>{if(!value)throw Error(layout+' '+message);};
    const field=key=>host.querySelector('[data-subapi-field="'+key+'"]');
    const pause=()=>new Promise(done=>setTimeout(done,20));
    const change=(node,val,event='change')=>{ok(node,'缺控件');node.value=val;node.dispatchEvent(new Event(event,{bubbles:true}));};
    function clickable(node,label){
      ok(node && !node.disabled,label+' 被禁用或缺失');
      node.scrollIntoView({block:'center',inline:'center',behavior:'instant'});
      const r=node.getBoundingClientRect(),x=Math.max(1,Math.min(innerWidth-1,r.left+r.width/2)),y=Math.max(1,Math.min(innerHeight-1,r.top+r.height/2));
      const hit=document.elementFromPoint(x,y);
      ok(r.width>0 && r.height>0 && (node===hit || node.contains(hit)),label+' 不可点 '+[r.width,r.height,hit?.tagName,hit?.id,x,y]);
    }
    try {
      const expand=host.querySelector('[data-settings-action="subapi-toggle-drawer"]');
      ok(expand,'设置有预设抽屉');expand.click();await pause();
      for(const theme of ['day','night']) {
        applyTheme(theme);
        const mode=field('mode');
        clickable(mode,'切换连接方式');
        clickable(field('reasoningEffort'),'思考强度');
        ok([...field('reasoningEffort').options].map(x=>x.value).join(',')==='default,off,low','预设的三个思考档位');
        change(mode,'st_main');await pause();
        ok(!field('profileId') && !field('format') && !field('url') && !field('extraBody'),'主通道字段显隐');
        change(field('mode'),'st_profile');await pause();
        ok(field('profileId') && !field('format') && !field('viaTavern'),'连接档字段显隐');
        clickable(field('profileId'),'酒馆连接方案');change(field('profileId'),'test-connection');
        change(field('mode'),'custom_direct');await pause();
        ok(field('format') && field('url') && field('apiKey') && field('viaTavern') && !field('profileId'),'自定义字段显隐');
        for(const f of ['openai_chat','openai_responses','claude_messages','gemini_interactions']){
          clickable(field('format'),'接口协议');change(field('format'),f);ok(field('format').value===f,'选中 '+f);
        }
        const check=field('sendTemperature');
        if(!check.checked)check.click();
        field('sendTemperature').click();await pause();ok(!field('temperature').disabled,'关闭发送仍可编辑温度');
        field('sendTemperature').click();await pause();ok(!field('temperature').disabled,'启用温度');
        const via=field('viaTavern');if(!via.checked)via.click();
        field('viaTavern').click();await pause();ok(host.querySelector('.lj-api-drawer-body').textContent.includes('跨域'),'直连提醒');
        field('viaTavern').click();await pause();ok(host.querySelector('.lj-api-drawer-body').textContent.includes('酒馆后端'),'转发提示');
        const details=host.querySelector('.lj-api-advanced');
        clickable(details.querySelector('summary'),'高级参数');if(!details.open)details.querySelector('summary').click();
        for(const [key,bad,good] of [['extraBody','{"one":1,\n"two":}','{"top_p":0.9}'],['excludeBody','["keep",\n{"bad":true}]','["example"]'],
          ['extraHeaders','{"X-Demo":"ok",\n"Another":{"nested":true}}','{"X-Demo":"fixed"}']]){
          const input=field(key);clickable(input,key);
          change(input,bad,'input');
          const err=host.querySelector('[data-subapi-error="'+key+'"]');
          if(input.getAttribute('aria-invalid')!=='true' || !/第\s*2\s*行/.test(err.textContent))erroneousLines.push(key+' 应指出第二行，实际 '+err.textContent);
          change(input,good,'input');
          ok(input.getAttribute('aria-invalid')==='false' && !err.textContent,key+' 纠正后应清除');
        }
        const body=host.querySelector('.lj-api-drawer-body');
        ok(body.scrollWidth<=body.clientWidth+1,'横向溢出 '+[body.scrollWidth,body.clientWidth]);
      }
      change(field('maxTokens'),'65000','input');
      const save=host.querySelector('[data-settings-action="subapi-save-preset"]');clickable(save,'保存');save.click();
      await pause();
      const saved=persist.livingJapanSettings.subApiPresets.find(p=>p.id==='editor');
      ok(saves===1 && saved.format==='gemini_interactions' && saved.maxTokens===65000,'保存了当前选项');
      change(field('extraBody'),'{"invalid":}','input');
      change(field('mode'),'st_main');await pause();
      ok(!field('extraBody'),'切回主API，没显示高级栏');
      host.querySelector('[data-settings-action="subapi-save-preset"]').click();await pause();
      if(saves!==2)erroneousLines.push('切到主API后，隐藏的高级栏阻止了保存：'+(host.querySelector('#lj-settings-status')?.textContent || ''));
      const effort = host.querySelector('[data-subapi-task-effort]');
      clickable(effort,'任务思考档位');
      const slot = effort.dataset.subapiTaskEffort;
      change(effort,'off');await pause();
      ok(persist.livingJapanSettings.subApiTaskReasoning[slot]==='off','任务思考档位独立保存');
      ok(!erroneousLines.length,erroneousLines.join('；'));
    }finally{page.destroy?.();}
  },{'/fixture/editor-runtime.json':runtime});
  assert.deepEqual(results,layouts.map(()=> 'ok'));
});

test('预设模型加载完成或失败后可再点，重绘、切抽屉和同一抽屉重开时旧结果均不串入',systemBrowser,async t=>{
  const runtime=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  const imports="import {createBaselineEngine} from '/src/baseline.js';import {mountSettings} from '/ui/settings.js';import {esc} from '/ui/dom.js';";
  const layouts=['desktop','portrait','mobile'];
  const results=await runLayoutCheck(t,layouts,imports,async()=>{
    const layout=new URL(location.href).searchParams.get('layout'),desktop=layout==='desktop';
    const engine=createBaselineEngine(await (await fetch('/fixture/models-runtime.json')).json());
    document.getElementById('ljLoading')?.remove();
    const root=document.querySelector(desktop?'#ljSettingsPage':'[data-page-root="settings"]');
    root.hidden=false;frameElement.height=800;
    const settings=engine.normalizeSettings({subApiPresets:['a','b'].map(id=>({id,name:id,mode:'custom_direct',
      viaTavern:false,url:'https://'+id+'.invalid/v1',model:'manual-'+id}))});
    const store={read:()=>({revision:1,extensionUi:{},livingJapanSettings:settings}),subscribe:()=>()=>{}};
    const requests=[];
    const fetcher=(url,options)=>new Promise(resolve=>requests.push({url,signal:options.signal,
      finish:(ids,status=200)=>resolve(new Response(JSON.stringify({data:ids.map(id=>({id}))}),{status}))}));
    const page=mountSettings({layout:desktop?'desktop':'portrait',engine,esc,notify(){},ask:async()=>'discard',state:{regionCode:'00'},
      bridge:{engine,store,fetcher,context:{},phoneLayoutOnly:layout==='mobile',catalog:{availability:()=>({available:true})},session:{engine,runtime:{}}}});
    const host=root.querySelector(desktop?'#set12Content':'#settingsScroll');
    const drawer=id=>host.querySelector('[data-settings-action="subapi-toggle-drawer"][data-preset-id="'+id+'"]');
    const pull=()=>host.querySelector('[data-settings-action="subapi-pull-models"]'), wait=()=>new Promise(done=>setTimeout(done,20));
    const models=()=>[...host.querySelectorAll('[data-model]')].map(item=>item.dataset.model);
    const ok=(v,m)=>{if(!v)throw Error(layout+' '+m);};
    const unlocked=()=>!pull().disabled && [...host.querySelectorAll('[data-settings-action="subapi-test-conn"]')].every(b=>!b.disabled);
    try{
      drawer('a').click();await wait();
      const neighbor=()=>host.querySelector('[data-subapi-field="maxTokens"]').getBoundingClientRect();
      const before=neighbor();
      pull().click();await wait();
      ok(pull().disabled && requests.length===1,'锁住当前拉取');
      page.render(true);
      ok(pull().disabled && pull().textContent.includes('拉取中'),'重绘保持在途反馈');
      requests[0].finish(['deepseek-ai/DeepSeek-V3','zai-org/GLM-5.3']);await wait();
      ok(unlocked() && models().length===2,'成功后新按钮可再点');
      const after=neighbor(),pop=host.querySelector('[data-subapi-model-pop]');
      ok(before.x===after.x && before.y===after.y,'展开模型时相邻输入框不移动');
      ok(pop.matches(':popover-open') && pop.scrollWidth===pop.clientWidth,'模型浮层完整显示长名称');
      pop.querySelector('input').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
      ok(pop.hidden,'Escape 收起模型浮层');
      pull().click();await wait();page.render(true);
      requests[1].finish([],503);await wait();ok(unlocked(),'失败并重绘后也能再点');
      pull().click();await wait();drawer('b').click();await wait();ok(requests[2].signal.aborted && unlocked(),'切换后撤销A并解锁B');
      pull().click();await wait();
      requests[2].finish(['a-stale']);await wait();
      ok(!models().includes('a-stale') && pull().disabled,'迟到A不覆盖B或松开B的按钮');
      requests[3].finish(['b-current']);await wait();ok(unlocked() && models().join()==='b-current','只列当前B的模型');
      pull().click();await wait();drawer('b').click();await wait();drawer('b').click();await wait();
      requests[4].finish(['b-from-closed-drawer']);await wait();
      ok(unlocked() && models().length===0 && host.querySelector('[data-subapi-model-pop]').hidden,'同一编号的重开抽屉不接旧结果');
      pull().click();await wait();
      const url=host.querySelector('[data-subapi-field="url"]');url.value='https://new-b.invalid/v1';url.dispatchEvent(new Event('input',{bubbles:true}));
      requests[5].finish(['b-from-old-url']);await wait();ok(unlocked() && !models().includes('b-from-old-url'),'现场改地址使旧清单失效');
    }finally{page.destroy();}
  },{'/fixture/models-runtime.json':runtime});
  assert.deepEqual(results,layouts.map(()=> 'ok'));
});
