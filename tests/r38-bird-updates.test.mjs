import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runLayoutCheck, systemBrowser} from './helpers/browser-layouts.mjs';

test('更新气泡按版本组合唤醒、收起和分流，保留山雀手势与日夜色', systemBrowser, async t => {
  const layouts = ['desktop','portrait','mobile'];
  const results = await runLayoutCheck(t, layouts, "import {createFloatingEntry} from '/src/floating-entry.js';", async () => {
    const check = (ok, msg) => { if (!ok) throw Error(msg); };
    const tasks = new Map();
    let time = 0, seq = 0;
    const clock = {innerWidth,innerHeight,performance:{now:()=>time},setTimeout(fn, delay) {
      tasks.set(++seq,{fn,due:time+delay}); return seq;
    },clearTimeout(id){tasks.delete(id);}};
    function advance(ms) {
      const end = time + ms;
      for (;;) {
        const next = [...tasks].sort((a,b)=>a[1].due-b[1].due)[0];
        if (!next || next[1].due>end) break;
        tasks.delete(next[0]); time=next[1].due; next[1].fn();
      }
      time=end;
    }
    for (const theme of ['day','night']) {
      const data={extensionUi:{theme,entryPosition:{x:0,y:4},entryDockEdge:'left'}};
      let programs=0, packs=0;
      const ui=createFloatingEntry({document,window:clock,store:{read:()=>data,update:async fn=>fn(data)},
        onProgramUpdate:()=>programs++,onPackUpdate:()=>packs++});
      const css=document.getElementById('living-japan-entry-styles');
      if(!css.sheet) await new Promise(resolve=>css.addEventListener('load',resolve,{once:true}));
      const {button,control}=ui, bubble=control.querySelector('.lj-shima-speech-bubble');
      const dot=button.querySelector('.lj-shima-update-dot'), action=bubble.querySelector('button');
      const summary=kind=>({kind,signature:kind,program:{available:kind==='program'||kind==='both'},
        packs:{available:kind==='packs'||kind==='both',items:[{name:'首都圈'}]}});
      advance(1200); check(control.hasAttribute('data-edge-hidden'),'未贴边');
      ui.setUpdateSummary(summary('program')); check(!bubble.hidden && !dot.hidden && !control.hasAttribute('data-edge-hidden'),'未醒来');
      check(control.dataset.bubbleSide==='right' && /本体有新版本/.test(action.textContent),'左侧气泡');
      check(getComputedStyle(dot).backgroundColor===(theme==='night'?'rgb(126, 194, 250)':'rgb(27, 92, 158)'),'程序色');
      const svg=button.firstElementChild;
      check(getComputedStyle(svg).animationName === 'none','静息不循环');
      advance(7999); check(!bubble.hidden,'过早收起'); advance(1); check(bubble.hidden && !dot.hidden,'八秒收起');
      control.dispatchEvent(new PointerEvent('pointerenter')); check(!bubble.hidden,'悬停再现');
      check(getComputedStyle(svg).animationName.includes('lj-shima-chirp-hop'),'悬停短暂轻跳');
      advance(3000); check(getComputedStyle(svg).animationName === 'none','三秒后应静息');
      action.click(); check(programs===1,'程序入口');
      ui.setUpdateSummary(summary('packs')); check(action.textContent.includes('首都圈资料有更新'),'资料单轨');
      action.click(); check(packs===1,'资料入口');
      ui.setUpdateSummary(summary('both')); check(action.textContent.includes('本体和资料包') && button.querySelectorAll('.lj-shima-update-dot').length===1,'双轨合一');
      bubble.querySelector('[aria-label="收起提醒"]').click(); ui.setUpdateSummary(summary('both'));
      control.dispatchEvent(new FocusEvent('focusin')); check(bubble.hidden,'同版关闭后重现');
      ui.openMenu(); const row=control.querySelector('.lj-entry-update-row'); check(!row.hidden && bubble.hidden,'菜单与气泡冲突');
      row.querySelector('button').click();check(programs===2,'双更程序优先');
      ui.setOpen(true);ui.setUpdateSummary(summary('packs'));check(bubble.hidden,'面板互斥时仍提示');
      ui.setOpen(false);check(!bubble.hidden,'面板关闭后漏报');
      ui.setUpdateSummary(summary('none'));check(dot.hidden && bubble.hidden,'空态残留');
      ui.destroy();check(!tasks.size,'销毁后定时器残留');
    }
  });
  assert.deepEqual(results,layouts.map(()=>'ok'));
});
