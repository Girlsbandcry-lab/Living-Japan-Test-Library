import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runLayoutCheck, systemBrowser} from './helpers/browser-layouts.mjs';

test('巡检气泡逐项分流，关闭后按正文楼数复醒，肥鸟在四条边都可点', systemBrowser, async t => {
  const layouts = ['desktop', 'portrait', 'mobile'];
  const imports = `import {createFloatingEntry} from '/src/floating-entry.js';
    import {birdGuards} from '/src/bird-guard-copy.js';`;
  const results = await runLayoutCheck(t, layouts, imports, async () => {
    const check = (condition, message) => { if (!condition) throw Error(message); };
    const size = {desktop:[1360,850], portrait:[760,1000], mobile:[390,844]}[new URL(location.href).searchParams.get('layout')];
    frameElement.style.cssText = 'border:0;width:'+size[0]+'px;height:'+size[1]+'px';
    const jobs = new Map();
    let time = 0, seq = 0;
    const clock = {innerWidth:size[0], innerHeight:size[1], performance:{now:() => time},
      setTimeout(fn, ms) { jobs.set(++seq, {fn,at:time+ms}); return seq; },
      clearTimeout(id) { jobs.delete(id); }};
    function advance(ms) {
      const stop = time + ms;
      while (jobs.size) {
        const [id, item] = [...jobs].sort((a,b) => a[1].at - b[1].at)[0];
        if (item.at > stop) break;
        jobs.delete(id); time = item.at; item.fn();
      }
      time = stop;
    }
    const inView = node => {
      const r = node.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.left >= -1 && r.top >= -1 && r.right <= size[0]+1 && r.bottom <= size[1]+1;
    };
    const expected = {
      'missing-macro':['setup-worldbook','copy','diagnostics'], 'dropped-macro':['setup-worldbook','diagnostics'],
      'missing-both':['calendar','setup-worldbook','diagnostics'], 'missing-time':['calendar','setup-worldbook','diagnostics'],
      'missing-month-day':['calendar','diagnostics'],
      'ambiguous-place':['map','diagnostics'], 'missing-place':['map','diagnostics'],
    };
    const update = {kind:'program', signature:'test', program:{available:true}};
    for (const theme of ['day','night']) {
      const prefs = {theme, entryPosition:{x:size[0]/2-87,y:size[1]/2-87}, birdScale:3};
      const store = {read:() => ({extensionUi:prefs}), update:async () => {}};
      const actions = [];
      let updates = 0;
      const ui = createFloatingEntry({store, window:clock, onGuardAction:id => actions.push(id), onProgramUpdate:() => updates++});
      const css = document.getElementById('living-japan-entry-styles');
      if (!css.sheet) await new Promise(resolve => css.addEventListener('load',resolve,{once:true}));
      const {control,button} = ui, bubble = control.querySelector('.lj-shima-speech-bubble');
      const speech = bubble.querySelector('.lj-shima-speech-action');
      const card = control.querySelector('[role="dialog"]');
      const readLines = () => {
        const walker=document.createTreeWalker(speech,NodeFilter.SHOW_TEXT), lines=new Map();
        const close=bubble.querySelector('.lj-shima-speech-dismiss').getBoundingClientRect();
        while(walker.nextNode()){
          const node=walker.currentNode;
          for(let i=0;i<node.length;i++){
            if(node.data[i]==='\n')continue;
            const range=document.createRange();range.setStart(node,i);range.setEnd(node,i+1);
            const rect=range.getBoundingClientRect(), y=Math.round(rect.top);
            if(!rect.width)continue;
            check(rect.right<=close.left+.5||rect.left>=close.right||rect.top>=close.bottom||rect.bottom<=close.top,'关闭钮盖住正文');
            const line=lines.get(y)||{text:'',right:0};line.text+=node.data[i];line.right=Math.max(line.right,rect.right);lines.set(y,line);
          }
        }
        return {rows:[...lines.values()].map(v=>v.text),gap:bubble.getBoundingClientRect().right-Math.max(...[...lines.values()].map(v=>v.right))};
      };
      ui.setUpdateSummary(update);
      const headline=readLines();
      check(headline.rows.join('|')==='啾！本体有新版本，|点我更新 ↻'&&headline.gap<24,'更新正文分行或右侧过空 '+JSON.stringify(headline));
      for (const [kind, expectedActions] of Object.entries(expected)) {
        ui.setGuardSummary({kind});
        check(bubble.dataset.speechKind === 'guard' && inView(bubble), kind+' 气泡溢出');
        check(bubble.offsetWidth > bubble.offsetHeight && speech.scrollHeight <= speech.clientHeight + 1, kind+' 对白应在横向气泡内完整分行');
        check(speech.textContent === birdGuards[kind].speech && getComputedStyle(speech).whiteSpace === 'pre-line', kind+' 文案换行');
        if(kind==='missing-time'){
          const measured=readLines();
          check(measured.rows.includes('吃得比1992年还要差？')&&measured.rows[0].startsWith('人类，啾')&&measured.gap<14,'日期对白实际分行或收边不合适 '+JSON.stringify(measured));
        }
        for (const word of birdGuards[kind].speech.match(/\{\{livingjapan\}\}|1992年|2077/g) || []) {
          check([...speech.querySelectorAll('.lj-shima-nowrap')].some(el => el.textContent === word && el.getClientRects().length === 1), word+' 被拆开');
        }
        for (const id of expectedActions) {
          if (card.hidden) {
            control.dispatchEvent(new PointerEvent('pointerenter'));
            speech.click();
          }
          check(inView(card) && bubble.hidden && card.getAttribute('aria-label') === '小山雀救急小抄', '小抄定位');
          const buttons = [...card.querySelectorAll('[data-guard-action]')];
          check(buttons.map(b => b.dataset.guardAction).join() === expectedActions.join(), kind+' 入口');
          buttons.find(b => b.dataset.guardAction === id).click();
          check(actions.at(-1) === id && !updates, '巡检按钮误触更新');
        }
      }
      ui.setGuardSummary({kind:'missing-time'});
      advance(8999); check(!bubble.hidden,'过早消失');
      advance(1); check(bubble.hidden,'9 秒未收起');
      control.dispatchEvent(new FocusEvent('focusin'));
      check(!bubble.hidden,'键盘聚焦无法重看');
      bubble.querySelector('.lj-shima-speech-dismiss').click();
      ui.setGuardSummary({kind:'missing-time'});
      ui.setUpdateSummary({...update, signature:'newer'});
      check(bubble.hidden, '本聊天的同类自动提醒没有静默');
      control.dispatchEvent(new PointerEvent('pointerenter'));
      check(!bubble.hidden && bubble.dataset.speechKind === 'guard', '静默后悬停不能重看');
      speech.click(); document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
      check(card.hidden, 'Escape 没收起小抄');
      control.dispatchEvent(new PointerEvent('pointerenter'));
      speech.click(); document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));
      check(card.hidden,'点击外部没收起');
      ui.setGuardSummary({kind:'missing-both'});
      check(!bubble.hidden,'另一种异常错误静默');
      ui.setGuardSummary({kind:'none', chatChanged:true});
      check(!bubble.hidden && bubble.dataset.speechKind === 'update','正常结束后丢掉未处理的更新');
      speech.click(); check(updates === 1,'恢复更新后点错入口');
      ui.setGuardSummary({kind:'missing-time'});
      check(!bubble.hidden,'切聊天后同类仍旧静默');
      for (const [kind,interval] of [['macro-slot-closed',6],['missing-both',6],['missing-month-day',12],['ambiguous-place',12]]) {
        ui.setGuardSummary({kind:'none', chatChanged:true});
        ui.setGuardSummary({kind, floor:4});
        bubble.querySelector('.lj-shima-speech-dismiss').click();
        for (let n=1; n<interval*2; n++) {
          ui.setGuardSummary({kind, floor:4+n});
          if (n===interval) {
            check(!bubble.hidden && bubble.dataset.timed==='true',kind+' 到期未自动复醒');
            advance(9000);
            ui.setGuardSummary({kind, floor:4+n});
            check(bubble.hidden,kind+' 同一楼重复通知');
          } else check(bubble.hidden,kind+' 提前复醒 '+n);
        }
        const floor=4+interval*2;
        ui.setGuardSummary({kind, floor});
        check(!bubble.hidden,kind+' 持续异常没有按间隔再次提醒');
        bubble.querySelector('.lj-shima-speech-dismiss').click();
        ui.setGuardSummary({kind:'none', floor});
        ui.setGuardSummary({kind, floor});
        check(!bubble.hidden,kind+' 已恢复却沿用旧的冷却');
      }
      ui.destroy();
      check(!jobs.size,'销毁残留提醒定时器');
    }
    for (const scale of [1,1.4,3]) for (const edge of ['left','right','top','bottom']) {
      let current = 1, receive;
      const prefs = {getBirdScale:() => current, subscribe:fn => { receive=fn; return () => {}; },
        read:() => ({position:{x:size[0]/2,y:size[1]/2},edge})};
      const ui = createFloatingEntry({window:clock, mapPreferences:prefs, store:{read:() => ({}),update:async () => {}}});
      current = scale; receive('birdScale');
      const outer = Math.round(58*scale), inner = Math.round(56*scale), peek = Math.round(26*scale);
      check(ui.control.offsetWidth === outer && ui.button.offsetWidth === inner && inView(ui.control), edge+' 完整山雀 '+scale);
      advance(1101);
      const horizontal = edge === 'left' || edge === 'right';
      check(ui.control.dataset.edgeHidden === edge && ui.button.offsetWidth === (horizontal ? peek : outer) &&
        ui.button.offsetHeight === (horizontal ? outer : peek) && inView(ui.button), edge+' 贴边探头 '+scale);
      ui.setGuardSummary({kind:'missing-time'});
      check(inView(ui.control.querySelector('.lj-shima-speech-bubble')), edge+' 贴边气泡 '+scale);
      ui.control.querySelector('.lj-shima-speech-action').click();
      check(inView(ui.control.querySelector('[role="dialog"]')), edge+' 贴边小抄 '+scale);
      ui.openMenu(); check(inView(ui.control.querySelector('[role="menu"]')), edge+' 贴边菜单 '+scale);
      ui.destroy();
    }
  });
  assert.deepEqual(results,layouts.map(() => 'ok'));
});
