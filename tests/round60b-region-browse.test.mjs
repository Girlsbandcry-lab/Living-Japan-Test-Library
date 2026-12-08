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
    } finally { browse.destroy(); }
  }, {'/fixture/runtime.json':runtime});
  assert.deepEqual(results, ['ok','ok','ok']);
});
