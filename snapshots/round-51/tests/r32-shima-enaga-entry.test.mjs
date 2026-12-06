import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runLayoutCheck, systemBrowser } from './helpers/browser-layouts.mjs';

test('山雀的指针与键盘手势、动画连续性和四边精确命中', systemBrowser, async t => {
  const layouts = ['desktop', 'portrait', 'mobile'];
  const imports = "import { createFloatingEntry } from '/src/floating-entry.js';";
  const results = await runLayoutCheck(t, layouts, imports, async () => {
    const check = (condition, message) => { if (!condition) throw Error(message); };
    const body = document.body;
    body.replaceChildren();
    const under = document.createElement('button');
    under.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:29000';
    body.append(under);

    let time = 0, timerId = 0;
    const timers = new Map();
    const tick = ms => {
      const end = time + ms;
      for (;;) {
        const next = [...timers].filter(([, timer]) => timer.time <= end)
          .sort((a, b) => a[1].time - b[1].time)[0];
        if (!next) break;
        timers.delete(next[0]);
        time = next[1].time;
        next[1].fn();
      }
      time = end;
    };
    const clockWindow = {
      innerWidth: window.innerWidth, innerHeight: window.innerHeight, performance: {now: () => time},
      setTimeout(fn, delay) { timers.set(++timerId, {time: time + delay, fn}); return timerId; },
      clearTimeout(id) { timers.delete(id); },
    };
    let opens = 0, menus = 0;
    const settings = {livingJapanSettings: {masterEnabled: true}};
    const listeners = new Set();
    const store = {
      read: () => settings,
      async update(write) { write(settings); for (const receive of listeners) receive(settings); return settings; },
      subscribe(receive) { listeners.add(receive); return () => listeners.delete(receive); },
    };
    const {button, control, setAmbientState, setOpen, destroy} = createFloatingEntry({
      document, window: clockWindow, store, open: () => opens++, onMenuOpen: () => menus++,
    });
    const css = document.getElementById('living-japan-entry-styles');
    if (!css.sheet) await new Promise(resolve => css.addEventListener('load', resolve, {once:true}));
    const click = (detail = 1) => button.dispatchEvent(new MouseEvent('click', {detail, button:0, bubbles:true, cancelable:true}));
    const pointer = (type, x, y, pointerType = 'mouse') => button.dispatchEvent(new PointerEvent(type, {
      pointerType, pointerId:1, button:0, buttons:type === 'pointerup' ? 0 : 1, clientX:x, clientY:y, bubbles:true, cancelable:true,
    }));
    const key = (key, shiftKey = false) => button.dispatchEvent(new KeyboardEvent('keydown', {key, shiftKey, bubbles:true, cancelable:true}));
    const menu = control.querySelector('[role=menu]');

    // Sample the actual painted SVG at its CSS keyframe, including any transform inherited from the button.
    const pulseMotion = (kind, fraction) => {
      const anim = button.getAnimations({subtree:true}).find(item => item.animationName === 'lj-shima-'+kind);
      check(anim, kind+' 缺少实际动效');
      const svg = button.firstElementChild;
      const centerY = () => { const rect = svg.getBoundingClientRect(); return rect.top + rect.height / 2; };
      anim.pause(); anim.currentTime = 0; const origin = centerY();
      anim.currentTime = 380*fraction; const travel = centerY()-origin;
      anim.currentTime = 380; return {travel, end:centerY()-origin};
    };
    click(); tick(219); check(opens === 0, '单击提前打开'); tick(1);
    check(opens === 1, '220ms 单击应恰好打开一次');
    click(); tick(219); click(2); await Promise.resolve();
    check(!settings.livingJapanSettings.masterEnabled && control.dataset.pulse === 'sleep', '双击应保存暂停并蹲伏');
    check(button.querySelector('.shima-loaf-wrap .shima-zzz-a') && !getComputedStyle(button).filter.includes('grayscale'), '暂停原色与睡姿');
    const sleepMotion = pulseMotion('sleep', .55);
    tick(379); check(control.dataset.pulse === 'sleep', '380ms 反馈提前结束');
    tick(1); check(!control.hasAttribute('data-pulse') && opens === 1, '双击后仍误开主面板');
    click(); tick(90); click(2); await Promise.resolve();
    check(control.dataset.pulse === 'wake' && settings.livingJapanSettings.masterEnabled, '第二次双击应恢复注入');
    const wakeMotion = pulseMotion('wake', .45);
    check(Math.abs(sleepMotion.travel-2) < .1 && Math.abs(wakeMotion.travel+4) < .1 &&
      Math.abs(sleepMotion.end) < .1 && Math.abs(wakeMotion.end) < .1,
      '实际位移或复位错误 '+JSON.stringify({sleepMotion,wakeMotion}));
    click(); click(0); check(opens === 2, '键盘激活应立即打开'); tick(220);
    check(opens === 2, '键盘应清掉待定单击');

    const plain = button.firstElementChild;
    setAmbientState({season:'梅雨', daypart:'invalid', weather:'typo'});
    setAmbientState({season:42, daypart:{}, weather:'other typo'});
    check(plain === button.firstElementChild && control.dataset.weather === 'none', '无效状态应归一且不重置动画');
    setAmbientState({season:'autumn', daypart:'night', weather:'wind'});
    const svg = button.firstElementChild;
    check(svg.querySelector('.wx-wind-1') && control.dataset.weather === 'wind', '大风没有映射到山雀');
    setAmbientState({season:'autumn', daypart:'night', weather:'wind'});
    await store.update(s => { s.unrelated = 'changed'; });
    check(button.firstElementChild === svg, '同一签名或无关保存重置了动画');
    click(); tick(215);
    button.dispatchEvent(new PointerEvent('pointerdown', {button:2, pointerId:1, bubbles:true}));
    tick(15);
    button.dispatchEvent(new MouseEvent('contextmenu', {button:2, bubbles:true, cancelable:true}));
    tick(221); check(menus === 1 && !menu.hidden && opens === 2, '右键没有独立打开菜单');
    check(button.firstElementChild === svg, '打开菜单重置了动画');
    key('Escape');
    key('F10', true); check(menus === 2 && !menu.hidden, 'Shift+F10');
    key('Escape'); key('ContextMenu'); check(menus === 3 && !menu.hidden, '键盘菜单键'); key('Escape');

    for (const type of ['touch', 'pen']) {
      pointer('pointerdown', 35, 35, type); pointer('pointermove', 42, 35, type);
      tick(549); check(menu.hidden, type+' 不应提前长按');
      tick(1); check(!menu.hidden, type+' 长按550ms未打开');
      pointer('pointerup', 42, 35, type); click(); tick(710);
      check(opens === 2, type+' 长按松手不应打开主面板'); key('Escape');
    }
    button.blur();
    click(); pointer('pointerdown', 20, 20, 'touch'); pointer('pointermove', 28, 20, 'touch');
    check(control.hasAttribute('data-dragging'), '恰好8px应判拖动');
    tick(600); pointer('pointerup', 28, 20, 'touch'); click(); tick(710); await Promise.resolve();
    check(menus === 5 && menu.hidden && opens === 2, '拖动引起菜单或点击');
    const shift = async (left, top) => {
      const before = control.getBoundingClientRect();
      pointer('pointerdown', before.left+5, before.top+5);
      pointer('pointermove', left+5, top+5);
      pointer('pointerup', left+5, top+5); await Promise.resolve();
    };
    const {innerWidth:w, innerHeight:h} = clockWindow;
    const x = Math.round((w-58)/2), y = Math.round((h-58)/2);
    for (const [edge, left, top] of [['left',24,y],['right',w-58-24,y],['top',x,24],['bottom',x,h-58-24]]) {
      await shift(x,y); await shift(left,top);
      const pos = store.read().extensionUi;
      check(pos.entryDockEdge === edge, '24px未贴到'+edge+': '+JSON.stringify(pos));
      control.dispatchEvent(new PointerEvent('pointerleave')); button.blur();
      tick(1099); check(!control.hasAttribute('data-edge-hidden'), '提前收起'+edge);
      tick(1); check(control.dataset.edgeHidden === edge, '1100ms未收起'+edge);
      const vertical = ['left','right'].includes(edge);
      const rect = button.getBoundingClientRect(), outer = control.getBoundingClientRect();
      check(rect.width === (vertical?26:58) && rect.height === (vertical?58:26), '热区大小 '+edge+' '+rect.width+'x'+rect.height);
      const element = (x,y) => document.elementFromPoint(x,y);
      const atEdge = element(rect.x+rect.width/2,rect.y+rect.height/2);
      check(atEdge === button, '探头热区不能点击 '+edge);
      const passX = edge === 'left' ? outer.right-3 : edge === 'right' ? outer.left+3 : outer.x+29;
      const passY = edge === 'top' ? outer.bottom-3 : edge === 'bottom' ? outer.top+3 : outer.y+29;
      check(element(passX,passY) === under, '探头透明处拦截网页 '+edge);
      const edgeSvg = button.firstElementChild;
      await store.update(s => { s.unrelated += '.'; });
      check(button.firstElementChild === edgeSvg && control.dataset.edgeHidden === edge, '无关保存唤醒或重置靠边动画');
      control.dispatchEvent(new PointerEvent('pointerenter'));
      check(!control.hasAttribute('data-edge-hidden') && button.firstElementChild !== edgeSvg, '靠边移入未恢复');
      control.dispatchEvent(new PointerEvent('pointerleave'));
    }
    await shift(x,y); tick(1200);
    check(!control.hasAttribute('data-edge-hidden') && !store.read().extensionUi.entryDockEdge, '中央无边时不应强制靠右');
    click(); tick(210); pointer('pointerdown', x+5, y+5);
    tick(10); check(opens === 3 && settings.livingJapanSettings.masterEnabled, '第二击只按下未在窗口内松手，首击不应被吞');
    pointer('pointerup', x+5,y+5); click(2); tick(220);
    check(opens === 4 && settings.livingJapanSettings.masterEnabled, '超窗松手应按独立单击处理');
    const footprint = button.getBoundingClientRect();
    const atBird = () => document.elementFromPoint(footprint.x+footprint.width/2, footprint.y+footprint.height/2);
    setOpen(true);
    under.focus(); button.focus();
    check(!button.getClientRects().length && atBird() === under && document.activeElement === under,
      '面板未覆盖的原位也应能点穿，隐藏山雀不能取得焦点');
    const guide = document.createElement('div');
    guide.dataset.ljGuide = 'true'; body.append(guide);
    check(atBird() === button, '默认互斥仍需允许导览展示山雀');
    guide.remove();
    under.style.zIndex = '30001';
    const unchanged = button.firstElementChild;
    await store.update(s => { s.extensionUi.keepBirdWithPanel = true; });
    check(atBird() === button && button.firstElementChild === unchanged, '共显后山雀应可点击且动效连续');
    click(); tick(220); check(opens === 4, '已打开的面板不应重复打开');
    click(); tick(100); click(2); await Promise.resolve();
    check(!settings.livingJapanSettings.masterEnabled && opens === 4 && atBird() === button, '共显双击应只切注入');
    key('ContextMenu'); check(!menu.hidden, '共显应能打开快捷菜单');
    menu.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape',bubbles:true}));
    check(menu.hidden && document.activeElement === button, '共显按 Escape 应回到山雀');
    key('ContextMenu');
    await store.update(s => { s.extensionUi.keepBirdWithPanel = false; });
    check(menu.hidden && atBird() === under && !button.getClientRects().length, '关掉共显应立刻收起菜单与入口');
    setOpen(false); under.style.zIndex = '29000';
    check(atBird() === button, '关闭面板后山雀应回到原位');
    click(); destroy(); tick(1200);
    check(opens === 4 && timers.size === 0, '销毁后遗留定时事件');

    let shared = true, publish;
    const mapPreferences = {
      read: () => null, getKeepBirdWithPanel: () => shared,
      subscribe(fn) { publish = fn; return () => {}; },
    };
    const entry = createFloatingEntry({document, window:clockWindow, store, mapPreferences});
    entry.setOpen(true);
    check(getComputedStyle(entry.control).visibility === 'visible', '全局共显应优先于当前板块关闭值');
    shared = false; publish();
    check(!entry.button.getClientRects().length, '全局偏好变动应即时同步');
    entry.destroy();
  });
  assert.deepEqual(results, layouts.map(() => 'ok'));
});
