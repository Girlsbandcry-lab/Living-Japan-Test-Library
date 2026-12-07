import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runLayoutCheck, systemBrowser } from './helpers/browser-layouts.mjs';

const runtimeJson = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url), 'utf8'));

test('三端日夜作者模式在最末级地点详情与编辑页顶部提供「＋建下属」（守卫未存修改并带入直接上级）', systemBrowser, async t => {
  const layouts = ['desktop', 'portrait', 'mobile'];
  const imports = `
    import { createBaselineEngine } from '/src/baseline.js';
    import { createBoardCatalog } from '/src/board-catalog.js';
    import { createSession } from '/src/session.js';
    import { createUserStore } from '/src/storage.js';
    import { mountBrowser } from '/ui/browse.js';
    import { createPlaceEditor } from '/ui/place-editor.js';
  `;
  const results = await runLayoutCheck(t, layouts, imports, async () => {
    const check = (ok, msg) => { if (!ok) throw new Error(msg); };
    const layout = new URLSearchParams(location.search).get('layout');
    const desktop = layout === 'desktop';
    document.body.dataset.layout = layout;
    const regionPage = document.querySelector(desktop ? '#ljLocationsPage' : '[data-page-root="region"]');
    regionPage.hidden = false;
    regionPage.style.display = 'grid';

    const runtime = await fetch('/fixture/runtime.json').then(r => r.json());
    const board = {
      id: 'leaf-test',
      mapId: 'leaf-test',
      name: '末级测试舞台',
      groups: [{ id: 'G0001', name: '海滨区', kind: 'ward' }],
      places: [
        { id: 'P0001', name: '庭院会馆', parentId: 'G0001', type: '文化会馆', coordinates: { mapId: 'leaf-test/main', mapX: 0.5, mapY: 0.5 } },
        { id: 'P0002', name: '木窗咖啡店', parentId: 'P0001', type: '咖啡馆', summary: '最末级店铺（0下属）', coordinates: { mapId: 'leaf-test/main', mapX: 0.52, mapY: 0.51 } },
      ],
    };
    let disk = null;
    const store = createUserStore({
      transport: {
        filename: 'living-japan-user-leaf-test.json',
        async read() { return disk ? structuredClone(disk) : null; },
        async write(v) { disk = structuredClone(v); return { path: '/user/files/living-japan-user-leaf-test.json' }; },
      },
      boardId: board.id,
      mapId: board.id,
    });
    await store.load();
    const engine = createBaselineEngine({ ...runtime, isolatedBoardRuntime: true, places: [] });
    const catalog = createBoardCatalog(board, { data: engine.data });
    await catalog.prepare(store.read());
    const session = createSession({ engine, store, context: () => ({ chat: [] }), prepareUserData: catalog.prepare });
    await session.start();

    let mode = 'simple';
    let askCalls = 0;
    const ui = {
      layout,
      state: { page: 'region', regionCode: board.id, browser: {} },
      esc: s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
      engine: session.engine,
      notify() {},
      ask: async () => { askCalls++; return 'discard'; },
      showPage: async p => { ui.state.page = p; return true; },
      refresh: async () => { await session.refresh(); ui.engine = session.engine; },
      locateSavedPlace: async () => {},
      reader: {
        leave: async () => true,
        close: async () => true,
        packageIds: () => [],
        variantsFor: () => [],
        proseStats: () => ({ proseCount: 0, indepCount: 0, boundCount: 0, hasProse: false, proseLengthKnown: true, proseChars: 0, exclusiveChars: 0 }),
      },
      materialEditor: { placeInfo: () => ({ bindings: [], climateName: '海滨区' }) },
      bridge: {
        board,
        store,
        session,
        catalog,
        placeReadingIndex: { hasIndependentContent: () => false },
        interfacePreferences: { getMode: () => mode },
      },
    };
    ui.placeEditor = createPlaceEditor(ui);
    const browse = mountBrowser(ui);
    const leafPlace = await catalog.resolve('P0002');
    await browse.locate(leafPlace);

    // 1. In simple mode, +建下属 must NOT appear
    check(!document.querySelector('[data-action="browse-add-child"]'), 'simple mode must hide +建下属');

    // 2. Switch to author mode -> leaf place 木窗咖啡店 shows +建下属 across day & night
    mode = 'author';
    await browse.locate(leafPlace);
    for (const theme of ['day', 'night']) {
      document.body.dataset.theme = theme;
      const addChildBtn = document.querySelector('[data-action="browse-add-child"][data-id="P0002"]');
      check(addChildBtn && addChildBtn.getBoundingClientRect().width > 0, `author mode detail missing +建下属 in ${layout}/${theme}`);
    }

    // 3. Click +建下属 on detail bar -> opens new child draft with parentId === 'P0002'
    document.querySelector('[data-action="browse-add-child"][data-id="P0002"]').click();
    for (let i = 0; i < 40 && !ui.state.placeEditor; i++) await new Promise(r => setTimeout(r, 10));
    check(ui.state.placeEditor?.isNew === true && ui.state.placeEditor.values.parentId === 'P0002', 'detail +建下属 prefilled parentId');
    await ui.placeEditor.requestLeave({ returnToSource: true });

    // 4. Open existing leaf place in editor -> header has [data-place-edit="add-child"], guards dirty edits
    await ui.placeEditor.open(leafPlace, { tab: 'data' });
    const headerAddChild = document.querySelector('[data-place-edit="add-child"]');
    check(headerAddChild && headerAddChild.getBoundingClientRect().width > 0, 'editor header missing +建下属');
    const nameInput = document.querySelector('[data-place-field="name"]');
    nameInput.value = '木窗咖啡店（未存改名）';
    nameInput.dispatchEvent(new Event('input', { bubbles: true }));
    headerAddChild.click();
    for (let i = 0; i < 40 && !ui.state.placeEditor?.isNew; i++) await new Promise(r => setTimeout(r, 10));
    check(askCalls === 1, 'dirty guard triggered before switching to child draft');
    check(ui.state.placeEditor?.isNew === true && ui.state.placeEditor.values.parentId === 'P0002', 'editor header +建下属 switched to child draft');

    browse.destroy?.();
  }, { '/fixture/runtime.json': runtimeJson });
  assert.deepEqual(results, ['ok', 'ok', 'ok']);
});

test('无坐标草稿进入选点地图时自动按直接上级→生活带→行政区定焦，且多图幅独立板块自动切图幅且不预设候选针', systemBrowser, async t => {
  const imports = `
    import { createBoardCatalog } from '/src/board-catalog.js';
    import { createUserStore } from '/src/storage.js';
    import { mountMap } from '/ui/map.js';
  `;
  const results = await runLayoutCheck(t, ['desktop'], imports, async () => {
    const check = (ok, msg) => { if (!ok) throw new Error(msg); };
    document.body.dataset.layout = 'desktop';
    const mapPage = document.getElementById('ljMapPage');
    mapPage.hidden = false;

    const svgData = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600"><rect width="800" height="600" fill="#eef"/></svg>');
    const board = {
      id: 'multi-sheet-test',
      mapId: 'multi-sheet-test',
      name: '双图幅测试板块',
      maps: [
        { id: 'multi-sheet-test/sheet-a', name: '北城图', image: svgData, geoReference: { width: 800, height: 600 } },
        { id: 'multi-sheet-test/sheet-b', name: '南港图', image: svgData, geoReference: { width: 800, height: 600 } },
      ],
      groups: [
        { id: 'G0001', name: '南港区', kind: 'ward' },
      ],
      places: [
        { id: 'P0001', name: '海风商会大楼', parentId: 'G0001', type: '商业楼宇', coordinates: { mapId: 'multi-sheet-test/sheet-b', mapX: 0.74, mapY: 0.31 } },
        { id: 'P0002', name: '无坐标中庭', parentId: 'G0001', type: '室内分区' },
      ],
    };

    let disk = null;
    const store = createUserStore({
      transport: {
        filename: 'living-japan-user-multi-sheet-test.json',
        async read() { return disk ? structuredClone(disk) : null; },
        async write(v) { disk = structuredClone(v); return { path: '/user/files/living-japan-user-multi-sheet-test.json' }; },
      },
      boardId: board.id,
      mapId: board.id,
    });
    await store.load();
    const catalog = createBoardCatalog(board, { data: { places: [] } });
    await catalog.prepare(store.read());
    let mapModule;
    const ui = {
      layout: 'desktop',
      esc: String,
      state: {
        page: 'region',
        regionCode: 'multi-sheet-test/sheet-a',
        placeEditor: {
          id: 'U0001',
          isNew: true,
          values: { name: '新子点', parentId: 'P0001', coordinates: null },
        },
      },
      engine: { data: { places: [] }, normalizeSettings: raw => raw || {} },
      notify() {},
      reader: { close: async () => true },
      placeEditor: { render() {} },
      showPage: async p => { ui.state.page = p; if (p === 'map') await mapModule.render(); return true; },
      selectEntity: async () => {},
      bridge: {
        board,
        store,
        catalog,
        baseUrl: location.origin + '/',
        fetcher: fetch,
        placeReadingIndex: { hasIndependentContent: () => false },
        session: { engine: { data: { places: [] } }, ensureSummaries: async () => false },
      },
    };
    mapModule = mountMap(ui);

    // 1. Direct parent P0001 on sheet-b
    await mapModule.beginPositionPick(null);
    for (let i = 0; i < 40 && ui.state.mapView?.mapId !== 'multi-sheet-test/sheet-b'; i++) {
      await new Promise(r => setTimeout(r, 15));
    }
    check(ui.state.mapView?.mapId === 'multi-sheet-test/sheet-b', 'expected auto-switch to sheet-b, got ' + ui.state.mapView?.mapId);
    check(Math.abs(ui.state.mapView.centerX - 0.74) < 0.05 && Math.abs(ui.state.mapView.centerY - 0.31) < 0.05, 'expected camera centered on parent P0001');
    check(ui.state.placeEditor.picker.candidate === null, 'candidate pin must remain null until user clicks');
    check(document.querySelector('[data-lj-map="pick-confirm"]')?.disabled === true, 'confirm button must stay disabled until user drops pin');

    // Cancel pick -> restores sheet-a!
    document.querySelector('[data-lj-map="pick-cancel"]').click();
    for (let i = 0; i < 40 && ui.state.placeEditor.picker; i++) {
      await new Promise(r => setTimeout(r, 15));
    }
    check(ui.state.mapView?.mapId === 'multi-sheet-test/sheet-a', 'cancel restored original sheet-a, got ' + ui.state.mapView?.mapId);

    // 2. Fallback when direct parent P0002 has no coordinates -> falls back to admin G0001 -> anchored child on sheet-b
    ui.state.placeEditor = {
      id: 'U0002',
      isNew: true,
      values: { name: '中庭甜品摊', parentId: 'P0002', coordinates: null },
    };
    await mapModule.beginPositionPick(null);
    for (let i = 0; i < 40 && ui.state.mapView?.mapId !== 'multi-sheet-test/sheet-b'; i++) {
      await new Promise(r => setTimeout(r, 15));
    }
    check(ui.state.mapView?.mapId === 'multi-sheet-test/sheet-b', 'fallback via admin G0001 switched to sheet-b');
    check(ui.state.placeEditor.picker.candidate === null, 'fallback candidate pin remains null');

    mapModule.destroy();
  });
  assert.deepEqual(results, ['ok']);
});

test('日本普通图／首都圈图选点无坐标草稿按直接上级→所属生活带→所属市区町村定焦', systemBrowser, async t => {
  const imports = `
    import { mountMap } from '/ui/map.js';
    import { createUserStore } from '/src/storage.js';
  `;
  const results = await runLayoutCheck(t, ['desktop'], imports, async () => {
    const check = (ok, msg) => { if (!ok) throw new Error(msg); };
    document.body.dataset.layout = 'desktop';
    document.getElementById('ljMapPage').hidden = false;

    const nodes = new Map([
      ['13104', { id: '13104', name: '新宿区', type: '行政区', isAdministrative: true, regionCode: '13', adminReferenceBounds: [100, 100, 220, 220] }],
      ['LA001', { id: 'LA001', name: '神乐坂生活带', parentId: '13104', adminNodeId: '13104', regionCode: '13', livingAreaRole: 'small', coordinates: { longitude: 139.74, latitude: 35.702 } }],
      ['BLD01', { id: 'BLD01', name: '赤城坂木造馆', parentId: 'LA001', adminNodeId: '13104', regionCode: '13', type: '商业楼宇', coordinates: { longitude: 139.79, latitude: 35.75 } }],
      ['ROOM1', { id: 'ROOM1', name: '二楼无坐标阅览室', parentId: 'LA001', adminNodeId: '13104', regionCode: '13', type: '室内分区' }],
      ['UNANC', { id: 'UNANC', name: '无生活带无坐标母点', parentId: '13104', adminNodeId: '13104', regionCode: '13', type: '室内分区' }],
    ]);

    const projectionObj = {
      xScale: 2000,
      yScale: -2000,
      xOffset: 160 - 139.74 * 2000,
      yOffset: 160 + 35.70 * 2000,
    };
    const proj = pt => [
      pt.longitude * projectionObj.xScale + projectionObj.xOffset,
      pt.latitude * projectionObj.yScale + projectionObj.yOffset,
    ];
    let disk = null;
    const store = createUserStore({
      transport: {
        filename: 'living-japan-user-jp-pick.json',
        async read() { return disk ? structuredClone(disk) : null; },
        async write(v) { disk = structuredClone(v); return { path: '/user/files/living-japan-user-jp-pick.json' }; },
      },
    });
    await store.load();

    const catalog = {
      regions: () => [{ code: '13', name: '东京都' }],
      projection: () => projectionObj,
      landOverview: () => [],
      personalRailways: () => [],
      hiddenPlaceIds: () => [],
      placeEditRevision: () => 0,
      loadRegion: async code => ({
        region: { code, name: '东京都' },
        map: {
          code,
          bounds: [0, 0, 320, 320],
          land: [{ code: '13104', n: '新宿区', d: 'M100 100L220 100L220 220L100 220Z', b: [100, 100, 220, 220] }],
          water: [],
          railways: [],
          labels: [],
          presentation: { regions: [], featured: [], anchorPlaces: [] },
        },
      }),
      viewportPlaces: async () => ({ places: [], total: 0 }),
      cancelViewport() {},
      resolve: async id => nodes.get(id) || null,
      browseNode: async id => nodes.get(id) || null,
      get: id => nodes.get(id) || null,
      district: id => id === '13104' ? nodes.get('13104') : null,
      hasLivingAreaBoundaryPart: node => node?.id === 'LA001',
      livingAreaBoundary: async node => node?.id === 'LA001'
        ? { id: 'LA001', regionCode: '13', livingArea: true, d: 'M130 130L190 130L190 190L130 190Z', b: [130, 130, 190, 190] }
        : null,
      adminBoundary: async id => id === '13104'
        ? { id: '13104', regionCode: '13', d: 'M100 100L220 100L220 220L100 220Z', b: [100, 100, 220, 220] }
        : null,
      relatedDisplayRevision: () => 1,
    };

    let mapModule;
    const ui = {
      layout: 'desktop',
      esc: String,
      state: { page: 'region', regionCode: '13', placeEditor: null },
      engine: { data: { places: [] }, normalizeSettings: raw => raw || {} },
      notify() {},
      reader: { close: async () => true },
      placeEditor: { render() {} },
      showPage: async p => { ui.state.page = p; if (p === 'map') await mapModule.render(); return true; },
      selectEntity: async () => {},
      bridge: {
        store,
        catalog,
        baseUrl: location.origin + '/',
        fetcher: fetch,
        placeReadingIndex: { hasIndependentContent: () => false },
        session: { engine: { data: { places: [] } }, ensureSummaries: async () => false, preview: async () => ({}) },
      },
    };
    mapModule = mountMap(ui);

    // Case A: Direct anchored parent place BLD01 (projects to [260, 60], not living area outline LA001)
    ui.state.placeEditor = { id: 'U1', isNew: true, values: { name: '新茶室', parentId: 'BLD01', coordinates: null } };
    await mapModule.beginPositionPick(null);
    const expectedBld = proj(nodes.get('BLD01').coordinates);
    for (let i = 0; i < 40 && Math.abs((ui.state.mapView?.center?.[1] ?? 160) - expectedBld[1]) > 40; i++) {
      await new Promise(r => setTimeout(r, 15));
    }
    check(!ui.state.mapView.outlineId && Math.abs(ui.state.mapView.center[1] - expectedBld[1]) <= 40, 'focused direct parent BLD01 instead of outline, got ' + JSON.stringify(ui.state.mapView));
    check(ui.state.placeEditor.picker.candidate === null, 'candidate still null');
    document.querySelector('[data-lj-map="pick-cancel"]').click();
    for (let i = 0; i < 40 && ui.state.placeEditor.picker; i++) await new Promise(r => setTimeout(r, 15));

    // Case B: Unanchored parent ROOM1 -> falls back to enclosing living area LA001
    ui.state.placeEditor = { id: 'U2', isNew: true, values: { name: '阅览角', parentId: 'ROOM1', coordinates: null } };
    await mapModule.beginPositionPick(null);
    for (let i = 0; i < 40 && ui.state.mapView?.outlineId !== 'LA001'; i++) {
      await new Promise(r => setTimeout(r, 15));
    }
    check(ui.state.mapView?.outlineId === 'LA001' && ui.state.mapView?.outlineKind === 'livingArea', 'fell back to enclosing living area LA001');
    document.querySelector('[data-lj-map="pick-cancel"]').click();
    for (let i = 0; i < 40 && ui.state.placeEditor.picker; i++) await new Promise(r => setTimeout(r, 15));

    // Case C: Unanchored parent UNANC without living area -> falls back to administrative district 13104
    ui.state.placeEditor = { id: 'U3', isNew: true, values: { name: '街角小铺', parentId: 'UNANC', coordinates: null } };
    await mapModule.beginPositionPick(null);
    for (let i = 0; i < 40 && ui.state.mapView?.outlineId !== '13104'; i++) {
      await new Promise(r => setTimeout(r, 15));
    }
    check(ui.state.mapView?.outlineId === '13104', 'fell back to administrative district 13104');

    mapModule.destroy();
  });
  assert.deepEqual(results, ['ok']);
});
