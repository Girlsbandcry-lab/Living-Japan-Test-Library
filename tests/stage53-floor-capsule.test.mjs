import test from 'node:test';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

test('楼尾只保留当前候选，刷新不折叠已展开的真实名单，日夜三端避开翻页键',systemBrowser,async t=>{
  const imports="import {ensureCastStyles,upgradeRenderedChatCastBlocks} from '/src/cast-interaction-ui.js';";
  const receipt=await runLayoutCheck(t,['desktop','portrait','mobile'],imports,async()=>{
    document.body.innerHTML='<main id="chat"></main>';
    ensureCastStyles(document);
    const style=document.getElementById('living-japan-cast-styles');
    if(!style.sheet) await new Promise(resolve=>style.addEventListener('load',resolve,{once:true}));
    const host=document.getElementById('chat'),ctx={chat:[]};
    function floor(){
      const i=ctx.chat.length;
      ctx.chat.push({mes:'落地正文',swipe_id:0});
      const mes=document.createElement('article');
      mes.className='mes';mes.setAttribute('mesid',String(i));mes.style.cssText='position:relative;padding:4px;margin:2px;height:auto';
      mes.innerHTML='<div class="mes_text">落地正文</div><button class="swipe_right" style="position:absolute;right:0;bottom:0;width:46px;height:30px">翻页</button>';
      host.append(mes);return i;
    }
    floor();let accepted=floor(),view={state:'pending',reason:'跨生活日',names:[]},calls=0;
    const extractor={getSwipeConfirmView:i=>i===accepted?view:null,confirmSwipeFloor:i=>{if(i!==accepted)throw Error('写错楼层');calls++}};
    const render=()=>upgradeRenderedChatCastBlocks(document,{context:()=>ctx,subApiExtractor:extractor});
    const bar=()=>host.querySelector('.lj-cast-swipe-confirm-bar'),btn=()=>bar().querySelector('button');
    const ok=(cond,msg)=>{if(!cond)throw Error(msg)};
    for(const theme of ['day','night']){
      document.documentElement.dataset.ljHostTheme=theme;render();
      const button=btn(),rect=button.getBoundingClientRect(),nav=bar().closest('.mes').querySelector('.swipe_right').getBoundingClientRect();
      ok(rect.width>0&&rect.height>=29&&rect.right<nav.left&&bar().scrollWidth<=bar().clientWidth+1,theme+' 胶囊挤占翻页区');
      ok(button.textContent.includes('跨生活日')&&button.textContent.includes('更新幕后角色动态'),'未显示触发原因');
    }
    const last=btn();ctx.chat[accepted].swipe_id++;last.click();
    ok(calls===0,'旧分支按钮不应触发');
    render();btn().click();ok(calls===1,'当前按钮只触发一次');
    view={state:'generating',reason:'跨生活日',names:[]};render();
    ok(!bar().querySelector('button')&&bar().querySelector('[role=status]'),'生成中仍能重复确认');
    view={state:'updated',reason:'跨生活日',names:['阿晴','A<同学>']};render();
    const detail=bar().querySelector('details');
    detail.querySelector('summary').click();
    ok(detail.open&&detail.querySelector('p').textContent==='阿晴、A<同学>','只展开已更新名单并保留原名');
    render();ok(bar().querySelector('details')===detail&&detail.open,'重绘中丢失展开状态');
    accepted=floor();view={state:'pending',reason:'角色入场',names:[]};render();
    ok(host.querySelectorAll('.lj-cast-swipe-confirm-bar').length===1&&Number(bar().closest('.mes').getAttribute('mesid'))===accepted,'旧楼仍有入口');
    view=null;render();ok(!bar(),'慢一步或静默楼仍冒泡');
  });
  assert.deepEqual(receipt,['ok','ok','ok']);
});


test('慢一步开关沿用既有结算设置，默认关闭，真实保存切换与恢复',systemBrowser,async t=>{
  const imports="import {mountSettings} from '/ui/settings.js';import {createBaselineEngine} from '/src/baseline.js';import {esc} from '/ui/dom.js';";
  const empty=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  const receipt=await runLayoutCheck(t,['desktop','portrait','mobile'],imports,async()=>{
    const engine=createBaselineEngine(await fetch('/empty.json').then(r=>r.json()));
    const state={livingJapanSettings:engine.normalizeSettings({castTrackingEnabled:true,castSourceMode:'sub_api'}),extensionUi:{}};
    const store={read:()=>state,subscribe:()=>()=>{}};
    const desktop=document.body.dataset.layout==='desktop';
    const panel=mountSettings({layout:desktop?'desktop':'portrait',engine,esc,state:{regionCode:'00'},notify(){},bridge:{
      store,catalog:{},context:{},subscribe:store.subscribe,
      session:{engine,runtime:{saveSettings:async next=>{state.livingJapanSettings=engine.normalizeSettings(next)}}},
    }});
    const get=()=>document.querySelector('button[data-settings-common="castOffstageSettlement"]');
    for(const [mode,pressed] of [['confirm','false'],['next_send','true'],['confirm','false']]){
      if(state.livingJapanSettings.castOffstageSettlement!==mode){
        get().click();await new Promise(r=>setTimeout(r,25));
      }
      if(state.livingJapanSettings.castOffstageSettlement!==mode || get()?.getAttribute('aria-pressed')!==pressed ||
        get().getAttribute('aria-label')!=='慢一步（只静默分析到倒数第二楼）') throw Error('慢一步保存与显示不同步');
    }
    panel.destroy();
  },{'/empty.json':empty});
  assert.deepEqual(receipt,['ok','ok','ok']);
});
