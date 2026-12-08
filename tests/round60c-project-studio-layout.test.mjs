import test from 'node:test';
import assert from 'node:assert/strict';
import {runLayoutCheck, systemBrowser} from './helpers/browser-layouts.mjs';

test('参谋工作区三种宽度日夜均能通过可见按钮取材、查看清单和编辑待审草稿', systemBrowser, async t => {
  const layouts = ['desktop', 'portrait', 'mobile'];
  const result = await runLayoutCheck(t, layouts, '', async () => {
    const width = {desktop:1366, portrait:620, mobile:390}[new URL(location.href).searchParams.get('layout')];
    frameElement.width = width;
    frameElement.height = 800;
    document.querySelector('#ljLoading')?.remove();
    const child = document.createElement('iframe');
    document.body.append(child);
    const open = await new Promise((done, reject) => {
      child.contentWindow.modulesReady = done;
      child.contentWindow.moduleFailed = reject;
      const script = child.contentDocument.createElement('script');
      script.textContent = "import('/ui/workbench.js').then(m=>window.modulesReady(m.openAuthorWorkbench),window.moduleFailed)";
      child.contentDocument.body.append(script);
    });
    const api = await open({bridge:{board:{id:'japan'}, baseUrl:location.origin+'/',
      fetcher:async()=>({ok:true, json:async()=>({entries:{}, world_names:[]})})}});
    const find = selector => api.shell.querySelector(selector);
    const check = (ok, message) => { if (!ok) throw Error(width + ' ' + message); };
    const tab = key => find('[data-studio-pane="' + key + '"]');
    const visible = element => element.getBoundingClientRect().width > 0;
    const click = element => {
      check(element && visible(element), '没有可见控件 ' + element?.outerHTML.slice(0,100));
      element.scrollIntoView({block:'nearest', inline:'nearest'});
      const rect = element.getBoundingClientRect();
      check(rect.left >= 0 && rect.right <= innerWidth + 1, '控件超出屏幕 '+element.outerHTML.slice(0,100));
      const hit = document.elementFromPoint(rect.x + rect.width/2, rect.y + rect.height/2);
      check(element.contains(hit), '控件不能从中心点击 '+element.outerHTML.slice(0,100)+' '+hit?.outerHTML.slice(0,80));
      hit.click();
    };
    const select = key => {
      if (width < 850) {
        click(tab(key));
        check(tab(key).getAttribute('aria-selected') === 'true', '页签未选中 ' + key);
      }
      const active = [...api.shell.querySelectorAll('[data-studio-panel]')].filter(visible).map(el => el.dataset.studioPanel);
      check(active.join() === (width < 850 ? key : 'sources,discussion,staging'), '可见栏 '+active);
    };
    try {
      const sheet = document.querySelector('link[data-lj-workbench-css]');
      if (!sheet.sheet) await new Promise((ok, fail) => {sheet.onload = ok; sheet.onerror = fail;});
      click(find('[data-ai-act="skip-survey"]'));
      for (let i=0; !tab('discussion') && i<120; i++) await new Promise(done => setTimeout(done, 0));
      check(tab('discussion')?.getAttribute('aria-selected') === 'true', '首次默认讨论与清单');
      for (const theme of ['day','night']) {
        if (api.state.theme !== theme) click(find('[data-wb-act="toggle-theme"]'));
        check(visible(tab('sources')) === (width < 850), '宽屏显示多余页签或窄屏没有页签');
        select('sources');
        const web = find('[data-ai-chk="enableWebSearch"]'), was = web.checked;
        click(web);
        check(find('[data-ai-chk="enableWebSearch"]').checked !== was, '取材开关未响应');
        select('discussion');
        if (!find('[data-ai-el="pasteBox"]')) click(find('[data-ai-act="toggle-manual-paste"]'));
        const box = find('[data-ai-el="pasteBox"]');
        click(box);
        const name = '试验室' + theme;
        box.value = ['=== ITEM: PLACE ===','NAME: '+name,'=== BODY ===','实际待审正文','=== END ==='].join('\n');
        box.dispatchEvent(new Event('input', {bubbles:true}));
        click(find('[data-ai-act="compile-paste"]'));
        select('staging');
        const card = [...api.shell.querySelectorAll('.wb-staging-card')].find(el => el.querySelector('[data-stg-field="name"]').value === name);
        check(card, '没有编译出实际待审卡 ' + name);
        const input = card.querySelector('[data-stg-chk]'), before = input.checked;
        click(input);
        check(input.checked !== before, '待审卡勾选未响应');
        select('discussion');
        check(visible(find('[data-ai-inp="chatPromptInput"]')), '无法返回讨论');
      }
    } finally {api.destroy(); child.remove();}
  }, {'/fixture/studio-layout.json':{}});
  assert.deepEqual(result, layouts.map(() => 'ok'));
});
