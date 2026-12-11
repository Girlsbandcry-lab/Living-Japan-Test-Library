import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runLayoutCheck, systemBrowser } from './helpers/browser-layouts.mjs';

test('自定义地域在三种尺寸的目录、路径与整区开关中沿用作者称谓', systemBrowser, async t => {
  const runtime = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url)));
  const imports = `
    import { createBoardCatalog } from '/src/board-catalog.js';
    import { createBaselineEngine } from '/src/baseline.js';
    import { createSession } from '/src/session.js';
    import { createUserStore } from '/src/storage.js';
    import { administrativePlaceGroupId } from '/src/living-area-expansion.js';
    import { mountBrowser } from '/ui/browse.js';
    import { esc } from '/ui/dom.js';
  `;
  const results = await runLayoutCheck(t, ['desktop', 'portrait', 'mobile'], imports, async () => {
    const check = (condition, message) => { if (!condition) throw Error(message); };
    const layout = new URLSearchParams(location.search).get('layout');
    const desktop = layout === 'desktop';
    document.body.dataset.layout = layout;
    const page = document.querySelector(desktop ? '#ljLocationsPage' : '[data-page-root="region"]');
    page.hidden = false;
    page.style.display = 'grid';
    const board = {
      id:'cloud', mapId:'cloud', name:'云海', groups:[],
      places:[
        {id:'@work:sky/isles/p0001', name:'天衡', typeId:'board-admin:country', type:'浮空岛'},
        {id:'@work:sky/isles/p0002', name:'玄明', typeId:'board-admin:county', type:'宗门', parentId:'@work:sky/isles/p0001'},
        {id:'@work:sky/isles/p0003', name:'山下茶舍', type:'茶馆', parentId:'@work:sky/isles/p0002'},
        {id:'@work:sky/isles/p0004', name:'山下样本', typeId:'in.adult', parentId:'@work:sky/isles/p0002'},
      ],
    };
    const [island, sect, tea] = board.places;
    let saved;
    const store = createUserStore({boardId:board.id, mapId:board.id, transport:{
      filename:'browse-fixture.json', read:async () => saved || null, write:async data => { saved=structuredClone(data); },
    }});
    await store.load();
    const raw = await fetch('/fixture/runtime.json').then(r => r.json());
    const engine = createBaselineEngine({...raw, isolatedBoardRuntime:true, places:[]});
    const catalog = createBoardCatalog(board, {data:engine.data});
    await catalog.prepare(store.read());
    const session = createSession({engine, store, context:() => ({chat:[]}), prepareUserData:catalog.prepare});
    await session.start();
    const ui = {
      layout, esc, state:{page:'region', regionCode:board.id, browser:{}}, engine:session.engine,
      notify(){}, showPage:async () => true,
      reader:{leave:async()=>true, close:async()=>true, packageIds:()=>[], variantsFor:()=>[],
        proseStats:()=>({proseCount:0,indepCount:0,boundCount:0,hasProse:false})},
      materialEditor:{placeInfo:()=>({bindings:[]})},
      bridge:{board,store,session,catalog,interfacePreferences:{getMode:()=>'author'}},
    };
    const browse = mountBrowser(ui);
    try {
      await browse.locate(await catalog.resolve(tea.id));
      const crumb = page.querySelector(desktop ? '#loc10ListHead' : '#regionCrumb');
      check(crumb.textContent.includes('天衡（浮空岛）') && crumb.textContent.includes('玄明（宗门）'), '主路径应显示跳级祖先及其称谓');
      const detailPath = page.querySelector('.lj-detail-path');
      check(detailPath.textContent.includes('玄明（宗门）'), '详情路径应保留称谓');
      await browse.locate(await catalog.resolve(sect.id));
      check(page.querySelector(`[data-entity-row="${sect.id}"] .lj-place-chip`)?.textContent === '宗门', '目录卡应显示实际称谓');
      const control = () => page.querySelector(`[data-action="browse-admin-switch"][data-id="${sect.id}"]`);
      const key = administrativePlaceGroupId(sect.id);
      for (const enabled of [false, true]) {
        control().click();
        for (let i=0; i<50 && control()?.getAttribute('aria-pressed') !== String(enabled); i++) await new Promise(r=>setTimeout(r,10));
        check(control()?.getAttribute('aria-pressed') === String(enabled), '开关显示');
        check(session.engine.normalizeSettings(store.read().livingJapanSettings).groups[key] === enabled, '开关写入所选地域');
        check(store.read().livingJapanSettings.groups[administrativePlaceGroupId(island.id)] !== false, '父地域独立');
      }
      const leafState = {...ui.state.browser, current:sect.id, selectedId:tea.id, pathIds:[island.id,sect.id],
        proseFilter:'oneliner',regionOrder:'name',query:'',offset:0,scrollTop:0};
      browse.suspendLayout();
      ui.state.browser = leafState; // The other retained frame navigated while this one was hidden.
      await browse.activateLayout(); await browse.render();
      check(page.querySelector('[data-region-filter]')?.value === 'oneliner', '接管另一布局的筛选');
      check(page.querySelector('[data-action="browse-sort"]')?.textContent === '按音序', '保留另一布局的排序');
      check(!page.querySelector('.lj-browse-pack-bar'), '下钻隐藏地区包');
      leafState.proseFilter = 'all'; ui.state.browser = leafState;
      await browse.activateLayout(); await browse.render();
      check(page.querySelector('[data-entity-row="'+tea.id+'"].selected'), '切换回来后显示另一布局的焦点');
      const strip = page.querySelector(desktop ? '.lj-detail-ledger-strip' : '.lj-detail-quick-nav');
      check(strip.textContent.includes('常驻 0') && strip.textContent.includes('专属 0') && strip.textContent.includes('通用词条 0'), '零内容数量明确显示');
      if (!desktop) check(!page.querySelector('[data-browse-detail] .lj-detail-actions [data-enter]'), '展开地点没有重复下钻入口');
      const rootState = {...ui.state.browser,selectedId:null,current:catalog.navigationRoot,pathIds:[],proseFilter:'all'};
      ui.state.browser = rootState; await browse.activateLayout(); await browse.render();
      check(page.querySelector('.lj-browse-pack-bar'), '根层显示地区包');
      const favoriteBtn = page.querySelector('[data-entity-row="'+island.id+'"] [data-action="browse-favorite"]');
      check(favoriteBtn && favoriteBtn.getAttribute('aria-pressed') === 'false', '架空顶级行政节点首次可收藏');
      favoriteBtn.click();
      for (let i=0; i<60 && !store.read().livingJapanSettings.favoritePlaceIds?.includes(island.id); i++) await new Promise(r=>setTimeout(r,10));
      check(store.read().livingJapanSettings.favoritePlaceIds?.includes(island.id), '架空顶级收藏写入原始 ID');

      const sample = await catalog.resolve(board.places[3].id);
      await browse.locate(sample);
      check(page.querySelector('[data-entity-row="'+sample.id+'"].selected'), '作者可查看样本详情');
      ui.bridge.interfacePreferences.getMode = () => 'simple';
      await store.update(draft => {draft.livingJapanSettings.adultPlacesMode='hidden';});
      await browse.render();
      check(!page.textContent.includes(sample.name) && page.textContent.includes(tea.name), '玩家目录与旧详情应隐藏样本');
      check(!await browse.locate(sample), '隐藏样本不能经跨页定位重开');

      const input = page.querySelector(desktop ? '#loc10Search' : '#regionSearch');
      input.value='山下'; input.dispatchEvent(new Event('input',{bubbles:true}));
      const resultCount = async count => {
        for (let i=0; i<150; i++) {
          if (page.querySelector('.lj-page-note')?.textContent.includes(count+' 项匹配')) return true;
          await new Promise(resolve=>setTimeout(resolve,10));
        }
        return false;
      };
      check(await resultCount(1) && !page.textContent.includes(sample.name), '本页搜索仅列出普通点位');
      await store.update(draft=>{draft.livingJapanSettings.adultPlacesMode='preset';});
      await browse.render({cachedSearch:true});
      check(await resultCount(2) && page.textContent.includes(sample.name), '切换全天后同一搜索立即恢复样本');
    } finally { browse.destroy(); }
  }, {'/fixture/runtime.json':runtime});
  assert.deepEqual(results, ['ok','ok','ok']);
});
