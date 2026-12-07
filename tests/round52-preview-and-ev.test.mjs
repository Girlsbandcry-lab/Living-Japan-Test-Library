import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createBaselineEngine, loadBaseline } from '../src/baseline.js';
import { createCatalog } from '../src/catalog.js';
import { installMetroNames, currentMetroNames } from '../src/metro-names.js';
import { createSession } from '../src/session.js';
import { createUserStore } from '../src/storage.js';

const runtimeJson = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url), 'utf8'));

test('loadBaseline 关闭 updateGlobalMetroNames 时绝不清空全局首都圈名称表', async () => {
  installMetroNames({ places: { '00001': { n: '新宿御苑' } } });
  assert.ok(currentMetroNames()?.places?.['00001'], '预设首都圈名称表已就绪');

  const board = { id: 'custom-island', mapId: 'custom-island', name: '独立测试岛', groups: [], places: [] };
  const fetcher = async () => new Response(JSON.stringify(runtimeJson), { status: 200 });
  await loadBaseline('https://lj.invalid/', {
    fetcher,
    lazyTexts: true,
    board,
    updateGlobalMetroNames: false,
  });

  assert.equal(currentMetroNames()?.places?.['00001']?.n, '新宿御苑', '独立板块预览读取未污染全局首都圈名称表');
  installMetroNames({});
});

test('工作台主地图实时预览（previewOnly）更新地图目录但零污染主聊天 {{livingjapan}} 会话与个人档', async () => {
  const indexPayload = {
    schemaVersion: 2,
    defaultView: 'metro',
    runtimeSource: { kind: 'overture' },
    projection: { xScale: 2000, yScale: -2000, xOffset: -279000, yOffset: 71500 },
    views: [{ code: 'metro', name: '首都圈', files: { map: 'metro.json' } }],
    regions: [
      { code: '00', name: '独立区域', files: { map: '00.json' } },
      { code: '13', name: '东京都', files: { map: '13.json' } },
    ],
    adminNodes: [{ id: '13104', name: '新宿区', kind: 'ward', regionCode: '13', adminPath: ['13000'] }],
    canonicalPlaces: {
      schemaVersion: 2,
      nameSurfaceVersion: 1,
      parts: [],
      activationIndex: { registeredTermsOnly: true },
    },
  };

  const fetcher = async url => {
    const href = String(url);
    if (href.endsWith('manifest.json')) return new Response(JSON.stringify(indexPayload), { status: 200 });
    return new Response(JSON.stringify({ rows: [], nodes: [], aliases: {} }), { status: 200 });
  };

  const catalog = createCatalog({
    baseData: runtimeJson,
    baseUrl: 'https://lj.invalid/',
    fetcher,
    useWorker: false,
  });
  await catalog.loadIndex();

  // 1. Committed work has P_COMMITTED
  const committedPlace = {
    id: '@work:author/committed/p0001',
    name: '已安装琥珀书屋',
    nameSurfaceVersion: 1,
    regionCode: '13',
    adminNodeId: '13104',
    parentId: '13104',
    type: '书店',
    coordinates: { longitude: 139.70, latitude: 35.69 },
  };
  catalog.setAuthorPlaces([committedPlace], [], {}, { previewOnly: false });

  // 2. Preview overlays P_PREVIEW and withdraws P_COMMITTED with previewOnly: true
  const previewPlace = {
    id: '@work:author/draft-preview/p0001',
    name: '草稿预览幻影茶寮',
    nameSurfaceVersion: 1,
    regionCode: '13',
    adminNodeId: '13104',
    parentId: '13104',
    type: '茶屋',
    coordinates: { longitude: 139.71, latitude: 35.695 },
  };
  catalog.setAuthorPlaces([previewPlace], [committedPlace.id], {}, { previewOnly: true });

  // UI map/browse catalog sees preview place and hides withdrawn committed place
  assert.equal(catalog.get(previewPlace.id)?.name, '草稿预览幻影茶寮');
  assert.equal(catalog.get(committedPlace.id), null);

  // Session catalog (serving {{livingjapan}} macro) ignores preview overlay completely!
  const sessionHitsPreview = await catalog.forSession.activationCandidates(['今天去新宿区的草稿预览幻影茶寮喝茶']);
  assert.equal(sessionHitsPreview.some(r => r.id === previewPlace.id), false, '主聊天会话绝不命中草稿预览地点');

  const sessionHitsCommitted = await catalog.forSession.activationCandidates(['今天去新宿区的已安装琥珀书屋看书']);
  assert.equal(sessionHitsCommitted.some(r => r.id === committedPlace.id), true, '主聊天会话继续正常命中已正式安装的作品地点');

  // 3. Closing preview restores UI catalog cleanly
  catalog.setAuthorPlaces([committedPlace], [], {}, { previewOnly: false });
  assert.equal(catalog.get(previewPlace.id), null);
  assert.equal(catalog.get(committedPlace.id)?.name, '已安装琥珀书屋');

  catalog.destroy();
});

test('独立板块（usesOfficialJapanEvents=false）自建 EV 节庆词条支持按场地名＋日期正常触发', async () => {
  let disk = null;
  const store = createUserStore({
    transport: {
      filename: 'living-japan-user-ev-board.json',
      async read() { return disk ? structuredClone(disk) : null; },
      async write(v) { disk = structuredClone(v); return { path: '/user/files/living-japan-user-ev-board.json' }; },
    },
    boardId: 'harbor-board',
    mapId: 'harbor-board',
  });
  await store.load();

  const boardData = structuredClone(runtimeJson);
  boardData.isolatedBoardRuntime = true;
  boardData.usesOfficialJapanEvents = false;
  boardData.boardMaterials = {
    categories: {
      'ev.harbor.fireworks': {
        id: 'ev.harbor.fireworks',
        layer: 'EV',
        name: '海港夏夜花火大会',
        activationKeywords: ['花火大会'],
      },
    },
    regions: {
      'reg_harbor': { id: 'reg_harbor', name: '南港湾' },
    },
    fragments: {
      'frag_harbor_fw': {
        id: 'frag_harbor_fw',
        categoryId: 'ev.harbor.fireworks',
        regionId: 'reg_harbor',
        title: '栈桥夏夜花火实景',
        body: '八月中旬的海港花火栈桥沿岸挂满纸灯笼，夜空绽开金色菊花焰火。',
        ownBody: false,
        dateTrigger: false,
        conditions: { months: [8], daysOfMonth: [15] },
        eventPreview: {
          placeNames: ['海港花火栈桥'],
        },
      },
    },
    places: {},
    bindings: {},
  };

  let chat = [];
  const engine = createBaselineEngine(boardData);
  const session = createSession({
    engine,
    store,
    context: () => ({ chat }),
  });
  await session.start();

  // Mentioning venue name + matching date triggers EV fragment without needing activationKeywords!
  chat = [{ is_user: true, name: 'You', mes: '2026年8月15日傍晚，我们散步到了海港花火栈桥。' }];
  const matched = await session.preview(chat);
  assert.match(matched.prompt, /金色菊花焰火/, '独立板块场地名＋日期成功触发本包 EV 节庆');

  // Unrelated place on same date does not trigger venue-scoped EV fragment
  chat = [{ is_user: true, name: 'You', mes: '2026年8月15日傍晚，我们待在山顶钟楼里。' }];
  const unmatched = await session.preview(chat);
  assert.doesNotMatch(unmatched.prompt, /金色菊花焰火/, '未命中场地名时不误触场地限定节庆');

  session.stop();
});
