import test from 'node:test';
import assert from 'node:assert/strict';
import {runLayoutCheck, systemBrowser} from './helpers/browser-layouts.mjs';

// Executed in the real layout template. Only the chat/engine data comes from this fixture.
function checkDiagnostics(mountDiagnostics, clippedMapIntroText) {
  const layout = new URLSearchParams(location.search).get('layout');
  const desktop = layout === 'desktop';
  const page = document.querySelector(desktop ? '#ljDiagnosticsPage' : '[data-page-root="diagnostic"]');
  const shell = page.closest('.v7, .device');
  const find = selector => page.querySelector(selector);
  const record = {status:'expanded', prompt:'测试提示词', packageIds:['sent'],
    diagnostics:{matchedBeforeLinks:['weather'], blockedPackages:[{id:'paused',blocker:'package_off'}]}};
  let hasActual = true;
  const api = mountDiagnostics({
    layout, esc:String, engine:{data:{packages:[],places:[]}, normalizeSettings:() => ({})},
    bridge:{catalog:{}, store:{read:() => ({})}, session:{runtime:{readDiagnosticRecord:kind => kind === 'actual' && !hasActual ? null : record}}},
  });
  page.hidden = false;
  document.body.dataset.layout = layout;
  function equal(actual, expected, what) {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(layout+' '+what+' '+JSON.stringify({actual,expected}));
  }
  const buttons = () => [...page.querySelectorAll('[data-lj-diag-filter]')];
  function checkFilters(kind) {
    equal(buttons().map(b => b.dataset.ljDiagFilter), ['injected','closed','empty','all'], kind+' 顺序');
    equal(buttons().map(b => b.textContent.trim()), [kind==='actual'?'已带出 (1)':'会带出 (1)','被关掉 (1)','没写正文 (0)','全部 (3)'], kind+' 数量与名称');
    equal(find('[data-lj-diag-filter].on')?.dataset.ljDiagFilter, 'all', kind+' 当前筛选');
    equal(find('.is-status-unmet .check11-status, .is-status-unmet .lj-diag-side-col .tag')?.textContent, '条件未到', kind+' 行徽章');
  }
  checkFilters('actual');
  find('[data-lj-diag-metric="closed"]').click();
  equal(find('[data-lj-diag-filter].on')?.dataset.ljDiagFilter, 'closed', '统计卡');
  find('[data-lj-diag-record="preview"]').click();
  checkFilters('preview');
  api.openCalendarTrial(record);
  checkFilters('calendar');

  find('[data-lj-diag-filter="injected"]').click();
  const search = find('[data-lj-diag-query]');
  search.value = '没有此结果';
  search.dispatchEvent(new Event('input',{bubbles:true}));
  find('[data-lj-diag-tab="prompt"]').click();
  const resultRows = () => page.querySelectorAll('.check11-row-v4, .lj-diag-row-v4');
  const openTopNav = () => { api.prepareTopNavResults(); api.render(); api.onShow(); };
  openTopNav();
  equal(find('[data-lj-diag-tab].on')?.dataset.ljDiagTab, 'results', '顶栏打开词条结果');
  equal(find('[data-lj-diag-query]').value, '', '顶栏清空上次检索');
  equal(find('[data-lj-diag-record].on')?.dataset.ljDiagRecord, 'actual', '从日历切回顶栏回到实际记录');
  equal(find('[data-lj-diag-filter].on')?.textContent, '已带出 (1)', '默认显示带出项');
  equal(find('[data-lj-diag-filter="all"]').textContent, '全部 (3)', '总数包括其他状态');
  equal([resultRows().length,resultRows()[0].classList.contains('is-status-injected')], [1,true], '默认只列带出行');
  find('[data-lj-diag-filter="all"]').click();
  equal(resultRows().length, 3, '手动选全部可看三行');
  find('[data-lj-diag-record="actual"]').click();
  openTopNav();
  equal(find('[data-lj-diag-filter].on')?.textContent, '已带出 (1)', '实际记录默认已带出');
  hasActual = false;
  openTopNav();
  equal(find('[data-lj-diag-record].on')?.dataset.ljDiagRecord, 'preview', '没有实际记录时打开现有预览');
  equal(find('[data-lj-diag-filter].on')?.textContent, '会带出 (1)', '自动选择预览保留默认筛选');

  const probes = document.createElement('section');
  probes.innerHTML = '<div class="lj-map-pick-items"></div><div id="mapFeed"></div><div class="related-list7"><div class="lj-related-page-list"></div></div><div class="check11-channel"></div><div class="check11-reading"><pre></pre></div>';
  shell.append(probes);
  const mapRow = document.createElement('div');
  mapRow.className = 'lj-map-list-row';
  mapRow.innerHTML = '<span class="lj-map-pick-meta" style="width:180px"><i class="lj-place-chip">大型多层街机游戏中心</i></span>';
  probes.append(mapRow);
  const category = mapRow.querySelector('.lj-place-chip'), categoryWidth = category.clientWidth;
  const intro = document.createElement('span');
  intro.className = 'lj-map-row-secondary';
  intro.textContent = '东急歌舞伎町塔三楼的游戏中心'.repeat(6);
  category.after(intro);
  equal([category.clientWidth,category.scrollWidth], [categoryWidth,categoryWidth], '长简介给地图分类留足原宽');
  equal(intro.clientWidth > 0 && intro.scrollWidth > intro.clientWidth, true, '剩余空间显示简介并省略长文');
  equal(clippedMapIntroText(mapRow, category.textContent), category.textContent+' · '+intro.textContent, '省略的地图简介提供完整提示');
  intro.textContent = '三楼';
  equal(clippedMapIntroText(mapRow, category.textContent), '', '读得全的简介不弹提示');
  for (const theme of ['day','night']) {
    document.body.dataset.theme = shell.dataset.theme = theme;
    shell.classList.toggle('night', theme === 'night');
    for (const selector of ['.lj-map-pick-items','#mapFeed','.related-list7 .lj-related-page-list','.check11-channel','.check11-reading pre']) {
      const node = probes.querySelector(selector);
      node.style.cssText = 'height:30px;width:65px;overflow:scroll';
      node.textContent = '地点\n'.repeat(50);
      const style = pseudo => getComputedStyle(node,'::-webkit-scrollbar'+pseudo);
      equal([style('').width,style('').height], ['5px','5px'], theme+' '+selector+' 滚动条尺寸');
      equal(style('-thumb').backgroundColor, theme==='day'?'rgba(58, 82, 106, 0.4)':'rgba(142, 174, 208, 0.4)', theme+' '+selector+' 滑块色');
      equal([style('-button').display,style('-button').width,style('-button').height], ['none','0px','0px'], theme+' '+selector+' 箭头');
    }
    if (desktop) {
      equal(!!find('#check11Content .check11-filterbar > .check11-filters + .check11-search'), true, '横版搜索栏结构');
      const bar = getComputedStyle(find('.check11-filterbar')), button = getComputedStyle(buttons()[0]);
      const input = getComputedStyle(find('.check11-search'));
      equal([bar.height,bar.gap,bar.padding], ['36px','8px','0px 12px'], '原横版工具栏');
      equal([button.height,button.padding,button.fontSize,button.borderRadius], ['32px','6px 9px','13px','5px'], '原横版筛选按钮');
      equal([input.height,input.padding,input.fontSize,input.borderRadius,input.minWidth], ['28px','0px 10px','12.5px','5px','110px'], '原横版搜索');
      equal(input.backgroundColor, theme==='day'?'rgb(255, 254, 251)':'rgb(21, 37, 58)', theme+' 原横版搜索底色');
    } else {
      const bar = find('.mobile-diag-search'), input = find('[data-lj-diag-query]'), clear = find('[data-lj-diag-clear]');
      equal([bar.firstElementChild.textContent,input.parentElement===bar,clear.parentElement===bar], ['⌕',true,true], '一体输入框');
      equal([getComputedStyle(bar).borderTopWidth,getComputedStyle(input).borderTopWidth,getComputedStyle(input).backgroundColor], ['1px','0px','rgba(0, 0, 0, 0)'], theme+' 搜索边框');
      const panel = getComputedStyle(find('.mobile-diag-find')).backgroundColor;
      for (const button of buttons()) {
        const style = getComputedStyle(button);
        equal([style.borderTopWidth,style.backgroundColor!==panel,style.backgroundColor!=='rgba(0, 0, 0, 0)'], ['1px',true,true], theme+' 按钮底色与边界');
      }
      input.value = '没有此结果';
      input.dispatchEvent(new Event('input',{bubbles:true}));
      equal(clear.hidden,false,'输入后可清除');
      clear.click();
      equal([input.value,clear.hidden],['',true],'清除后恢复');
    }
  }
}

test('第十九轮：三种真实窗口的诊断筛选、搜索栏和日夜滚动条', systemBrowser, async t => {
  const layouts = ['desktop','portrait','mobile'];
  const imports = 'import {mountDiagnostics} from "./diagnostics.js"; import {clippedMapIntroText} from "./map-intro-hover.js";';
  const results = await runLayoutCheck(t, layouts, imports, `function () { (${checkDiagnostics})(mountDiagnostics, clippedMapIntroText); }`);
  assert.deepEqual(results,layouts.map(() => 'ok'));
});
