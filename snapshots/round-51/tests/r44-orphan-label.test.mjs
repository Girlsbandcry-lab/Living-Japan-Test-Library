import test from 'node:test';
import assert from 'node:assert/strict';
import { runLayoutCheck, systemBrowser } from './helpers/browser-layouts.mjs';

test('备份页的未对应旧稿显示原稿名，旧式无名记录保留原标签', systemBrowser, async t => {
  const layouts = ['desktop','portrait','mobile'];
  const imports = "import {mountSettings} from '/ui/settings.js'; import {esc} from '/ui/dom.js';";
  const results = await runLayoutCheck(t, layouts, imports, () => {
    const layout = new URLSearchParams(location.search).get('layout');
    const named = '元旦 <b>雪</b> & 灯';
    const orphans = {
      'old-slot': {packageId:'retired-package', retiredMaterial:{title:named}},
      'other-slot': {packageId:'old-package'},
      'no-package': {},
    };
    const settings = {textScript:'simple',wrapperMode:'standard',historyDepth:2,currentUserBoundary:{},channelTags:{}};
    const engine = {normalizeSettings:()=>settings, normalizeTextOverrides:() => ({records:{}, orphans})};
    const ui = {layout,esc,engine,bridge:{store:{read:()=>({})},session:{},catalog:{}}};
    const page = mountSettings(ui, {renderInitially:false});
    page.openTab('backup');
    const section = document.getElementById(layout === 'desktop' ? 'set12Content' : 'settingsScroll');
    const rows = [...section.querySelectorAll('li')];
    for (const label of [named+' · old-slot','old-package · other-slot','no-package · no-package']) {
      if (!rows.some(li => li.textContent === label && li.childElementCount === 0)) throw Error(label);
    }
    page.destroy();
  });
  assert.deepEqual(results, layouts.map(() => 'ok'));
});
