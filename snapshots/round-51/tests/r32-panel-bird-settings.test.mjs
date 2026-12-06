import test from 'node:test';
import assert from 'node:assert/strict';
import {createFloatingMapPreferences} from '../src/ui-preferences.js';
import {runLayoutCheck, systemBrowser} from './helpers/browser-layouts.mjs';

test('旧版共用界面存档默认隐藏小山雀，切换后跨地图沿用并保留各自位置', async () => {
  const initial = {schemaVersion:1, interfaceMode:'author', positions:{japan:{position:{x:12,y:40}, edge:'left'}}};
  let stored = structuredClone(initial);
  const transport = {async read(){return structuredClone(stored);}, async write(value){stored=structuredClone(value);}};
  const prefs = createFloatingMapPreferences(transport);
  await prefs.load();
  assert.equal(prefs.getKeepBirdWithPanel(), false);
  const notifications = [];
  const unsubscribe = prefs.subscribe(key=>notifications.push(key));
  await Promise.all([prefs.setKeepBirdWithPanel(true), prefs.setMode('simple'), prefs.save('local',{x:90,y:80},'top')]);
  const restored = createFloatingMapPreferences(transport);
  await restored.load();
  assert.equal(restored.getKeepBirdWithPanel(), true);
  assert.equal(restored.getMode(), 'simple');
  assert.deepEqual(restored.read('japan'), initial.positions.japan);
  assert.deepEqual(restored.read('local'), {position:{x:90,y:80},edge:'top'});
  assert.deepEqual(notifications,['keepBirdWithPanel','interfaceMode']);
  unsubscribe();
  await restored.setKeepBirdWithPanel(false);
  await prefs.load();
  assert.equal(prefs.getKeepBirdWithPanel(), false);
});

test('常用设置首行的山雀开关在慢保存时响应连续点击，失败后恢复已存状态', systemBrowser, async t => {
  const layouts = ['desktop','portrait','mobile'];
  const results = await runLayoutCheck(t, layouts, "import {mountSettings} from '/ui/settings.js';", async () => {
    const check = (ok, why) => { if (!ok) throw Error(why); };
    const layout = new URLSearchParams(location.search).get('layout');
    const desktop = layout === 'desktop';
    document.body.dataset.layout = layout;
    const parent = document.querySelector(desktop ? '#ljSettingsPage' : '[data-page-root=settings]');
    parent.hidden=false;
    parent.style.display='block';
    let stored = false, listener, failures=0;
    const requests = [];
    const prefs = {
      getMode:()=> 'simple', getKeepBirdWithPanel:()=>stored,
      setKeepBirdWithPanel(value) {
        return new Promise((resolve,reject) => requests.push({value, finish() {stored=value;listener('keepBirdWithPanel');resolve();}, fail() {reject(Error('模拟写入失败'));}}));
      },
      subscribe(fn) {listener=fn;return ()=>{};},
    };
    const defaults = {textScript:'simple',wrapperMode:'standard',historyDepth:2,currentUserBoundary:{start:'',end:''},channelTags:{},layers:{}};
    const ui = {layout,esc:String,engine:{normalizeSettings:raw=>({...defaults,...raw})},
      notify(message){if(message==='模拟写入失败') failures++;},
      bridge:{store:{read:()=>({})},interfacePreferences:prefs,session:{},catalog:{}}};
    const module=mountSettings(ui);
    const field=document.querySelector('[data-settings-common=keepBirdWithPanel]');
    const mode=document.querySelector('[data-settings-common=interfaceMode]');
    const on=()=>field.getAttribute('aria-pressed')==='true';
    check(field && mode && !on(), '旧存档的默认开关');
    const label=field.closest('label'), caption=label.querySelector('span');
    const fullLabel='打开面板时同时保留小山雀';
    check(caption.textContent===fullLabel && field.getAttribute('aria-label')===fullLabel, '可见标题和读屏名称都使用用户定稿');
    for (const theme of ['day','night']) {
      document.body.dataset.theme=theme;
      for (const width of desktop ? [860] : [320,360]) {
        parent.style.width=width+'px';
        const outer=parent.getBoundingClientRect(), a=mode.getBoundingClientRect(), b=field.getBoundingClientRect();
        check(a.width>0 && b.width>=26 && Math.abs((a.top+a.bottom-b.top-b.bottom)/2)<2, '同一行居中 '+[a.x,a.y,a.width,a.height,b.x,b.y,b.width,b.height]);
        check((a.right<=b.left || b.right<=a.left) && Math.max(a.right,b.right)<=outer.right+1,'左右未叠压且没有溢出 '+[width,outer.x,outer.right,a.x,a.width,b.x,b.width]);
        const bounds=label.getBoundingClientRect();
        for (const text of [...caption.childNodes].filter(n=>n.nodeType===Node.TEXT_NODE)) {
          const range=document.createRange(); range.selectNodeContents(text);
          const rects=range.getClientRects(), r=rects[0];
          check(rects.length===1 && r.width>0 && r.left>=bounds.left-1 && r.right<=b.left-2 &&
            r.top>=bounds.top-1 && r.bottom<=bounds.bottom+1, '完整词组未截断或盖住开关 '+[width,text.textContent,bounds.width,r.width,r.right,b.left]);
        }
      }
    }
    field.click();field.click();
    check(requests.length===2 && requests[0].value && !requests[1].value, '慢保存时两次点击应依次保存开、关');
    requests[0].finish();await Promise.resolve();
    check(!on(), '第一份确认不得覆盖后来点击');
    requests[1].finish();await Promise.resolve();
    check(!on() && !stored, '最后一次写入已生效');
    field.click();requests[2].fail();await Promise.resolve();
    check(!on() && failures===1, '写入失败应恢复已保存状态');
    check(document.querySelector('[data-settings-common=interfaceMode]')===mode,'设置页保留原控件');
    module.destroy();
  });
  assert.deepEqual(results, layouts.map(()=> 'ok'));
});
