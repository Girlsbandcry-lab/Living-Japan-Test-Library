import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { BOARD_DEFINITIONS } from '../src/boards.js';
import { createMapContentLibrary } from '../src/map-content-library.js';
import { packSha256 } from '../src/region-pack-resources.js';
import { createSharedMaterials } from '../src/shared-materials.js';
import {
  createWorkbenchSourcePicker,
  copyPickedEntriesToDraft,
} from '../src/workbench-picker.js';
import {
  runWorkbenchPreflight,
  buildWorkZipBundle,
  readWorkZipBundle,
  sanitizeAsciiSlug,
} from '../src/workbench-zip.js';
import { loadLocalWork } from '../ui/interface-mode.js';

const FAKE_WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x14, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  0x56, 0x50, 0x38, 0x20, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
]);
const WEBP_DATA_URL = `data:image/webp;base64,${Buffer.from(FAKE_WEBP).toString('base64')}`;

function createMemoryTransportMap(seed = {}) {
  const files = new Map(Object.entries(seed).map(([k, v]) => [k, structuredClone(v)]));
  const transportFor = filename => ({
    async read() {
      return files.has(filename) ? structuredClone(files.get(filename)) : null;
    },
    async write(value) {
      files.set(filename, structuredClone(value));
    },
    async remove() {
      files.delete(filename);
    },
  });
  return { files, transportFor };
}

function makeZipUploadFile(filename, bytes) {
  const copy = new Uint8Array(bytes);
  return {
    name: filename,
    size: copy.byteLength,
    async arrayBuffer() {
      return copy.buffer.slice(copy.byteOffset, copy.byteOffset + copy.byteLength);
    },
    async text() {
      return new TextDecoder().decode(copy);
    },
  };
}

test('四路只读挑拣器：打通官方库、未启用已装地区包、内置板块、外部作品包与个人存档，拷入工程自动换正式号且零污染', async () => {
  const rootUrl = new URL('../', import.meta.url);
  const disabledPackPlacesPayload = {
    places: [
      {
        id: '04K2M',
        name: '宇治老茶铺',
        originalName: '宇治茶舗',
        type: '老铺茶屋',
        summary: '木格窗外飘着焙茶香气的街角茶铺',
        body: '掀开深绀色暖帘，焙茶机的余温混着榻榻米草香扑面而来。',
        coordinates: { latitude: 34.8893, longitude: 135.8077 },
        exclusiveEntries: [
          {
            id: 'ex_demo_1',
            title: '新茶焙煎时段·后台备注',
            conditions: { months: [5], startTime: '09:00', endTime: '12:00' },
            body: '五月初夏清晨后院传来沙沙的揉捻声与浓郁茶青气。',
          },
        ],
      },
    ],
  };
  const rawJsonBytes = new TextEncoder().encode(JSON.stringify(disabledPackPlacesPayload));
  const chunkBytes = new Uint8Array(gzipSync(rawJsonBytes));
  const chunkHash = await packSha256(chunkBytes);

  const regionRegistry = {
    schemaVersion: 2,
    packages: {
      'kansai-demo': {
        enabled: false, // 关键契约：已安装但当前未启用，必须只读读取且绝不篡改 enabled 状态！
        installed: {
          manifest: {
            schemaVersion: 2,
            id: 'kansai-demo',
            name: '近畿古街测试地区包',
            version: '20261201.1',
            dependencies: [],
            chunks: [
              { id: 'c1', sha256: chunkHash, bytes: chunkBytes.byteLength, url: '/mock-chunks/kansai-places.json' },
            ],
            files: {
              'data/custom-kansai-places.json': {
                chunkId: 'c1',
                bytes: chunkBytes.byteLength,
              },
            },
          },
        },
      },
    },
    chunks: {
      [chunkHash]: {
        url: '/mock-chunks/kansai-places.json',
        bytes: chunkBytes.byteLength,
      },
    },
  };

  const { files, transportFor } = createMemoryTransportMap({
    'living-japan-region-packs.json': regionRegistry,
  });

  const knownBoards = BOARD_DEFINITIONS.map(b => b.id);
  const localWorks = createMapContentLibrary({ transportFor, knownBoards });
  await localWorks.install({
    format: 'living-japan-author-places',
    schemaVersion: 2,
    packKind: 'board-addon',
    targetBoardId: 'japan',
    mapId: 'japan',
    authorId: 'ren',
    workId: 'izakaya',
    title: '深夜路地里小酒馆',
    version: 2,
    places: [
      {
        id: '@work:ren/izakaya/p0001',
        name: '琥珀灯笼酒场',
        type: '居酒屋',
        coordinates: { latitude: 35.6912, longitude: 139.7041 },
        summary: '高架桥下只有八张吧台椅的炭火串烧店',
        body: '电车驶过头顶时玻璃酒瓶微微轻颤，备长炭白烟顺着排风管漫向窄巷。',
      },
    ],
  });

  const sharedMaterials = createSharedMaterials({ mapId: 'japan', transportFor });
  await sharedMaterials.load();
  const extMatRec = await sharedMaterials.receive({
    format: 'living-japan-materials',
    schemaVersion: 1,
    mapId: 'japan',
    authorId: 'ren',
    workId: 'night-air',
    title: '深夜窄巷气味包',
    version: 1,
    categories: [{ id: 'cat_alley', layer: 'EX', name: '高架下窄巷' }],
    regions: [],
    fragments: [
      {
        id: 'frag_alley_smoke',
        categoryId: 'cat_alley',
        regionId: '@any',
        title: '末班车后的炭烟余味·窄巷',
        conditions: { startTime: '23:00', endTime: '02:00' },
        body: '卷帘门半落，空气里还残留着酱汁焦香与潮湿沥青味。',
      },
    ],
    bindings: [],
  });
  await sharedMaterials.adopt(extMatRec.key, extMatRec.version);

  const initialPersonalStore = {
    placeEdits: {
      created: {
        U0005: {
          name: '私藏海角长椅',
          originalName: '岬のベンチ',
          type: '海滨观景处',
          coordinates: { latitude: 35.3011, longitude: 139.5512 },
          summary: '只有自己知道的防波堤尽头木长椅',
        },
      },
    },
    placeBodyOverrides: {
      U0005: { main: { body: '褪色的蓝漆木条带着海盐颗粒感，脚下是拍打消波块的白沫。' } },
    },
    placeExclusiveEntries: {
      U0005: [
        {
          id: 'pex_01',
          title: '黄昏归帆·后台备注',
          conditions: { startTime: '16:30', endTime: '18:15' },
          body: '夕阳把远处的白色帆影拉成细金线。',
        },
      ],
    },
    customSlots: {
      slot_1: {
        id: 'slot_1',
        layer: 'IN',
        title: '旧收音机沙沙声·室内',
        body: '角落调频收音机断续播报着海面风浪预警。',
      },
    },
  };
  const storeSnapshotBefore = JSON.stringify(initialPersonalStore);
  const store = { read: () => structuredClone(initialPersonalStore) };
  const workshop = {
    async listPersonal() {
      return [
        {
          id: 'U0005',
          name: '私藏海角长椅',
          custom: true,
          fields: initialPersonalStore.placeEdits.created.U0005,
          body: initialPersonalStore.placeBodyOverrides.U0005.main.body,
          entries: initialPersonalStore.placeExclusiveEntries.U0005,
        },
      ];
    },
  };

  const fetcher = async url => {
    const href = String(url);
    if (href.includes('/mock-chunks/kansai-places.json')) {
      return new Response(chunkBytes, { status: 200, headers: { 'content-type': 'application/octet-stream' } });
    }
    if (decodeURIComponent(href).endsWith('data/boards/modern-china-taiwan/地区目录.json')) {
      return Response.json({
        boardId: 'modern-china-taiwan',
        groups: [],
        places: [
          {
            id: '08TPE',
            name: '台北大稻埕码头边亭',
            type: '河岸老街',
            summary: '淡水河晚风吹拂红砖骑楼的码头茶亭',
            body: '红砖拱廊下飘来焙火乌龙香，河面映着夕照金波。',
          },
        ],
      });
    }
    const fileUrl = href.startsWith('file:') ? new URL(href) : new URL(href, rootUrl);
    const bytes = await readFile(fileUrl);
    return new Response(bytes, { status: 200, headers: { 'content-type': 'application/json' } });
  };

  const picker = createWorkbenchSourcePicker({
    baseUrl: rootUrl.href,
    fetcher,
    sharedMaterialTransportFor: transportFor,
    localWorks,
    sharedMaterials,
    workshop,
    store,
  });

  // 1. Check all 4 channels list packs properly
  const officialPacks = await picker.listPacks('official-mat');
  const regionPacks = await picker.listPacks('region-poi');
  const authorPacks = await picker.listPacks('author-work');
  const personalPacks = await picker.listPacks('personal-save');

  assert.ok(officialPacks.some(p => p.id.startsWith('off-tn-')), '包含官方内置 TN 分支包');
  assert.ok(officialPacks.some(p => p.id === 'off-ev-events'), '包含官方 EV 节庆库');

  const disabledRegMeta = regionPacks.find(p => p.id === 'reg-pack-kansai-demo');
  assert.ok(disabledRegMeta, '发现已安装但未启用的地区资料包');
  assert.equal(disabledRegMeta.enabledState, false);
  assert.match(disabledRegMeta.badge, /未启用/);

  const nonJapanBoard = BOARD_DEFINITIONS.find(b => b.id !== 'japan');
  assert.ok(nonJapanBoard);
  assert.ok(regionPacks.some(p => p.id === `reg-board-${nonJapanBoard.id}`), '包含内置非日本板块公开库');

  assert.ok(authorPacks.some(p => p.id === 'work-places:japan:ren:izakaya'), '包含已装外部地点作品');
  assert.ok(authorPacks.some(p => p.id === 'work-mat:ren:night-air:v1'), '包含已装外部词条作品');
  assert.equal(personalPacks.length, 2, '包含个人地点存档与个人词条空位');

  // 2. Load entries across all 4 channels
  const tnEntries = await picker.loadPackEntries(officialPacks.find(p => p.id.startsWith('off-tn-')).id);
  assert.ok(tnEntries.length > 0);
  for (const [pack, id, name, startTime] of [
    ['off-in-venues', 'FAUD6TNSC', '24小时连锁便利店', '05:30'],
    ['off-ex-outdoor', 'F721JNBMM', '都心超长地下自由通路与地下广场', '07:30'],
  ]) {
    const entries = await picker.loadPackEntries(pack);
    const slice = entries.find(entry => entry.id === pack + ':' + id);
    assert.ok(slice?.branch.endsWith(name));
    assert.ok(slice.body.trim() && !slice.title.includes(name));
    assert.equal(slice.conditions.startTime, startTime);
  }

  const disabledPackEntries = await picker.loadPackEntries('reg-pack-kansai-demo');
  assert.equal(disabledPackEntries.length, 1);
  assert.equal(disabledPackEntries[0].title, '宇治老茶铺');
  assert.equal(disabledPackEntries[0].exclusiveEntries.length, 1);

  // Verify 0 global state mutation on living-japan-region-packs.json!
  const regAfter = files.get('living-japan-region-packs.json');
  assert.equal(regAfter.packages['kansai-demo'].enabled, false, '未启用地区包的全局开关严禁被挑拣器篡改');

  const metroBundledEntries = await picker.loadPackEntries('reg-bundled-metro-places');
  assert.ok(metroBundledEntries.length > 50, '官方内置首都圈精修地点库只读读取成功');

  const boardEntries = await picker.loadPackEntries('reg-board-modern-china-taiwan');
  assert.equal(boardEntries.length, 1, '内置板块公开点位只读加载成功');

  const extPlaceEntries = await picker.loadPackEntries('work-places:japan:ren:izakaya');
  assert.equal(extPlaceEntries.length, 1);
  assert.match(extPlaceEntries[0].body, /备长炭白烟/);

  const extMatEntries = await picker.loadPackEntries('work-mat:ren:night-air:v1');
  assert.equal(extMatEntries.length, 1);
  assert.equal(extMatEntries[0].ch, 'EX');
  assert.match(extMatEntries[0].body, /酱汁焦香与潮湿沥青味/);

  const personalPlaceEntries = await picker.loadPackEntries('personal-places-pack');
  assert.equal(personalPlaceEntries.length, 1);
  assert.equal(personalPlaceEntries[0].sourcePlaceId, 'U0005');

  const personalMatEntries = await picker.loadPackEntries('personal-materials-pack');
  assert.equal(personalMatEntries.length, 1);

  // 3. Copy picked entries into a standalone-board draft & verify ID re-minting + credits + preflight
  const draft = {
    authorId: 'aki',
    workId: 'harbor',
    title: '海街拾遗独立集',
    version: 1,
    mapId: 'japan',
    packKind: 'standalone-board',
    places: [],
    workbenchMaterials: [],
    credits: [],
  };

  const copyResult = copyPickedEntriesToDraft(draft, [
    tnEntries[0],
    disabledPackEntries[0],
    boardEntries.find(e => e.itemType === 'place'),
    extPlaceEntries[0],
    extMatEntries[0],
    personalPlaceEntries[0],
    personalMatEntries[0],
  ]);

  assert.equal(copyResult.copiedPlaceIds.length, 4);
  assert.equal(copyResult.copiedMaterialIds.length, 3);

  for (const place of draft.places) {
    assert.match(place.id, /^@work:aki\/harbor\/p\d{4}$/, '所有拷入地点均换发正式 @work: 编号，无 U0005 泄露');
    for (const ex of place.exclusiveEntries || []) {
      assert.match(ex.id, /^@work:aki\/harbor\/ex_\d{4}$/, '所有拷入专属词条均换发正式 @work:...ex_ 编号，无 pex_ 泄露');
    }
  }

  assert.equal(JSON.stringify(initialPersonalStore), storeSnapshotBefore, '个人存档 100% 原样未动');
  assert.ok(draft.credits.some(c => c.includes('官方通用词条库')));
  assert.ok(draft.credits.some(c => c.includes('近畿古街测试地区包')));
  assert.ok(draft.credits.some(c => c.includes(nonJapanBoard.name)));
  assert.ok(draft.credits.some(c => c.includes('@ren/izakaya')));
  assert.equal(draft.credits.some(c => !c.trim()), false);

  const preflight = runWorkbenchPreflight(draft);
  assert.equal(preflight.ok, true, '挑拣拷入后的工程直接通过四项打包核验');
});

test('地点补充包 (.zip) 导出与日常「载入文件」装回：自动触发同店冲突三选一并采用随包通用词条', async () => {
  const { transportFor } = createMemoryTransportMap();
  const knownBoards = BOARD_DEFINITIONS.map(b => b.id);
  const localWorks = createMapContentLibrary({ transportFor, knownBoards });
  const sharedMaterials = createSharedMaterials({ mapId: 'japan', transportFor });
  await sharedMaterials.load();

  // 先装入并启用一套触碰官方点位 00120 的旧作品
  const oldAddon = {
    format: 'living-japan-author-places',
    schemaVersion: 2,
    packKind: 'board-addon',
    targetBoardId: 'japan',
    mapId: 'japan',
    authorId: 'ren',
    workId: 'old-station-pack',
    title: '旧版站前微调包',
    version: 1,
    places: [
      { id: '00120', summary: '旧作品改写过的站前简介' },
    ],
  };
  await localWorks.install(oldAddon);
  await localWorks.setWorkEnabled('japan', 'ren', 'old-station-pack', true);

  // 用制作台打包一套同样触碰 00120 + 带自定义 WebP 子底图容器 + 带 EV 通用词条的新补充包
  const addonDraft = {
    authorId: 'aki',
    workId: 'harbor-addon',
    title: '海街站前与地下街补充包',
    version: 1,
    mapId: 'japan',
    packKind: 'board-addon',
    places: [
      { id: '00120', summary: '新补充包改写的站前海风广场简介' },
      {
        id: '@work:aki/harbor-addon/p0001',
        name: '站前地下拱廊总区',
        type: '地下商业街',
        coordinates: { latitude: 35.6812, longitude: 139.7671 },
        hasSubMap: true,
        subMapTitle: '地下一层拱廊平面图',
        subMapImage: WEBP_DATA_URL,
        summary: '连通检票口与海滨步道的老派水磨石地下拱廊',
        body: '拱顶灯箱透出暖白柔光，两侧阵列着昭和咖啡店与旧书摊。',
      },
      {
        id: '@work:aki/harbor-addon/p0002',
        parentId: '@work:aki/harbor-addon/p0001',
        name: '琥珀唱片试听室',
        type: '室内节点',
        coordinates: null,
        subMapPos: { u: 0.36, v: 0.58 },
        summary: '地下拱廊尽头的黑胶试听小间',
      },
    ],
    workbenchMaterials: [
      {
        id: 'wbmat_ev_1',
        ch: 'EV',
        branch: '节庆与活动 / 地下街特例',
        title: '地下拱廊周末旧书市·活动',
        cond: '11月1日-11月30日 · 10:00-19:00',
        eventVenueNames: ['站前地下拱廊总区'],
        body: '木制折叠长桌沿水磨石走廊排开，空气里满是旧纸张的气息。',
      },
    ],
  };

  const built = await buildWorkZipBundle(addonDraft, { knownBoards });
  assert.equal(built.preflight.ok, true);

  const prompts = [];
  const notices = [];
  const mockUi = {
    bridge: {
      board: { id: 'japan', mapId: 'japan' },
      localWorks,
      sharedMaterials,
      sharedMaterialTransportFor: transportFor,
    },
    async ask(spec) {
      prompts.push(spec);
      if (spec.title === '载入地点补充包 (.zip)') return 'load';
      if (spec.title === '地点作品有重叠') {
        const choiceIds = (spec.choices || []).map(c => c.id);
        assert.deepEqual(choiceIds, ['replace', 'prefer-new', 'prefer-existing', 'cancel']);
        return 'prefer-new';
      }
      throw new Error('未预期的弹窗：' + spec.title);
    },
    notify(msg) {
      notices.push(msg);
    },
  };

  await loadLocalWork(mockUi, [makeZipUploadFile(built.filename, built.zipBytes)]);

  assert.ok(prompts.some(p => p.title === '载入地点补充包 (.zip)'), '弹出补充包载入确认窗');
  assert.ok(prompts.some(p => p.title === '地点作品有重叠'), '自动衔接 confirmAddonChange 触发同店冲突三选一');

  const catalogAfter = await localWorks.list();
  const japanMap = catalogAfter.maps.find(m => m.mapId === 'japan');
  assert.deepEqual(
    japanMap.enabledWorks,
    [JSON.stringify(['ren', 'old-station-pack']), JSON.stringify(['aki', 'harbor-addon'])],
    '选择 prefer-new 后两套作品同时开启，且新包叠在上方优先先生效',
  );

  const adoptedMatWorks = sharedMaterials.list();
  const harborMat = adoptedMatWorks.find(w => w.authorId === 'aki' && w.workId === 'harbor-addon-materials');
  assert.ok(harborMat, '随包通用词条已自动入库');
  assert.equal(harborMat.active, true, '随包通用词条已自动采用生效');
  assert.ok(notices.length >= 1);
});

test('独立板块 (.zip) 导出与日常「载入文件」装回：一键整套安装底图+地点+词条并切换板块', async () => {
  const { transportFor } = createMemoryTransportMap();
  const knownBoards = BOARD_DEFINITIONS.map(b => b.id);
  let switchedBoardId = null;
  const baseLibrary = createMapContentLibrary({ transportFor, knownBoards });
  const localWorks = {
    ...baseLibrary,
    async selectBoard(targetMapId) {
      switchedBoardId = targetMapId;
    },
  };
  const sharedMaterials = createSharedMaterials({ mapId: 'japan', transportFor });
  await sharedMaterials.load();

  const standaloneDraft = {
    authorId: 'aki',
    workId: 'tokyo-1985',
    title: '1985泡沫东京独立篇',
    version: 1,
    mapId: 'japan',
    packKind: 'standalone-board',
    places: [
      {
        id: '@work:aki/tokyo-1985/p0001',
        name: '六本木迪斯科大楼',
        type: '娱乐建筑',
        hasSubMap: true,
        subMapTitle: '六本木夜场动线图',
        subMapImage: WEBP_DATA_URL,
        subMapPos: { u: 0.5, v: 0.5 },
        summary: '霓虹灯管彻夜闪烁的镜面大楼',
        body: '黄铜旋转门后是踩着厚绒地毯的迎宾走廊与低音炮震动。',
      },
      {
        id: '@work:aki/tokyo-1985/p0002',
        parentId: '@work:aki/tokyo-1985/p0001',
        name: '顶层香槟包厢',
        type: '室内节点',
        subMapPos: { u: 0.72, v: 0.28 },
        summary: '俯瞰东京塔夜景的半弧形丝绒卡座',
      },
    ],
    workbenchMaterials: [
      {
        id: 'wbmat_tn_1',
        ch: 'TN',
        branch: '天气与四季 / 泡沫年代夜色',
        title: '霓虹雨夜微醺水汽·室外',
        cond: '雨 · 20:00-02:00',
        body: '出租车尾灯在湿滑柏油路上拉出大片红金倒影。',
      },
    ],
  };

  const built = await buildWorkZipBundle(standaloneDraft, { knownBoards });
  assert.equal(built.preflight.ok, true);
  assert.equal(built.mapFile?.mapId, 'aki-tokyo-1985');

  const notices = [];
  const mockUi = {
    bridge: {
      board: { id: 'japan', mapId: 'japan' },
      localWorks,
      sharedMaterials,
      sharedMaterialTransportFor: transportFor,
    },
    async ask(spec) {
      assert.equal(spec.title, '载入独立板块作品包 (.zip)');
      return 'install-and-switch';
    },
    notify(msg) {
      notices.push(msg);
    },
  };

  await loadLocalWork(mockUi, [makeZipUploadFile(built.filename, built.zipBytes)]);

  assert.equal(switchedBoardId, 'aki-tokyo-1985', '一键整套安装后自动切换到该独立板块');
  const catalogAfter = await localWorks.list();
  const standaloneMap = catalogAfter.maps.find(m => m.mapId === 'aki-tokyo-1985');
  assert.ok(standaloneMap, '独立板块地图已注册入库');
  assert.equal(standaloneMap.geometries.length, 1, '独立板块底图几何已装入');
  assert.deepEqual(standaloneMap.enabledWorks, [JSON.stringify(['aki', 'tokyo-1985'])], '独立板块地点包已自动启用');

  const targetTerms = createSharedMaterials({ mapId: 'aki-tokyo-1985', transportFor });
  await targetTerms.load();
  const targetMatList = targetTerms.list();
  assert.equal(targetMatList.length, 1);
  assert.equal(targetMatList[0].active, true, '独立板块专属词条库已自动入库并采用');
  assert.ok(notices.some(n => n.includes('1985泡沫东京独立篇')));
});

test('独立制作台 UI 铁律与四项瘦身契约校验：字号保底 13px、砍除冗余工具、用户模式零打扰', async () => {
  const uiDir = new URL('../ui/', import.meta.url);
  const workbenchModules = (await readdir(uiDir)).filter(name => /^workbench(?:-[\w-]+)?\.js$/.test(name)).sort();
  const [wbCss, wbJs, controllerJs, runtimeCss] = await Promise.all([
    readFile(new URL('../ui/workbench.css', import.meta.url), 'utf8'),
    Promise.all(workbenchModules.map(name => readFile(new URL(name, uiDir), 'utf8'))).then(parts => parts.join('\n')),
    readFile(new URL('../ui/controller.js', import.meta.url), 'utf8'),
    readFile(new URL('../ui/runtime.css', import.meta.url), 'utf8'),
  ]);

  // 1. workbench.css 字号铁律：全部像素字号必须 >= 13px（严禁 10px/11px/12px 蚂蚁字）
  const strippedCss = wbCss.replace(/\/\*[\s\S]*?\*\//g, '');
  const fontSizeMatches = [
    ...strippedCss.matchAll(/font-size\s*:\s*([0-9.]+)px/gi),
    ...strippedCss.matchAll(/font\s*:[^;{}]*?\b([0-9.]+)px(?:\s*\/|\s+)/gi),
  ];
  assert.ok(fontSizeMatches.length >= 15, '检测到工作台字号声明');
  for (const m of fontSizeMatches) {
    const px = Number(m[1]);
    assert.ok(px >= 13, `ui/workbench.css 字号不得低于 13px，实际发现: ${m[0]}`);
  }

  // 2. 四项已拍板瘦身契约：无 SQL 导出、无右上快捷参谋浮窗、无画布矩形热区框选工具
  assert.equal(/sqlite|\.sql\b|导出\s*SQL/i.test(wbJs), false, '严禁残留 SQL 导出选项');
  assert.equal(/quick-copilot|快捷参谋浮窗/.test(wbJs), false, '严禁残留顶栏右上快捷参谋小浮窗');
  assert.equal(/热区框|矩形框选|zone-rect/.test(wbJs), false, '画布仅留选点防误移与连点快建，严禁残留矩形热区框工具');

  // 3. 关键交互能力在位：宿主页挂载、日夜主题同步、Esc 回退、专属词条上下调序、原生 <dialog> 打包预检
  assert.match(wbJs, /data-lj-workbench/);
  assert.match(wbJs, /Escape/);
  assert.match(wbJs, /data-slice-move/);
  assert.match(wbJs, /ljWorkbenchDialog/);
  assert.match(wbCss, /dialog\[data-lj-workbench-dialog\]/);
  assert.match(wbCss, /\[data-lj-workbench\]\[hidden\]/);
  assert.match(wbCss, /object-fit\s*:\s*fill/);
  assert.match(wbCss, /color\s*:\s*var\(--wb-on-accent\)/);
  assert.equal(/_rawCond/.test(wbJs), false, '严禁向 exclusiveEntries 写入非 Schema 字段 _rawCond');

  // 4. 顶栏懒加载入口与用户模式隐藏
  assert.match(controllerJs, /lj-workbench-entry-btn/);
  assert.match(controllerJs, /import\(['"]\.\/workbench\.js['"]\)/);
  assert.match(runtimeCss, /body\[data-interface-mode="simple"\]\s+\.lj-workbench-entry-btn\s*\{\s*display\s*:\s*none\s*!important\s*\}/);
});

test('独立核查修复回归：标识防下划线、多容器独立板块主舞台分片与去重、仅入库模式及重复载入防护', async () => {
  // 1. sanitizeAsciiSlug 严格输出合法 availableId（不含下划线与前导符号）
  assert.equal(sanitizeAsciiSlug('_Aki_01__Villa_'), 'aki-01-villa');
  assert.match(sanitizeAsciiSlug('_Aki_01__Villa_'), /^[a-z0-9][a-z0-9-]{0,31}$/);

  // 2. 多顶层节点 + 复用同张 WebP 子底图的 standalone-board：自动保留 main 总览底图 + ZIP 内 WebP 去重 + places.json 脱重 Base64
  const multiStandalone = {
    authorId: 'aki',
    workId: 'island-resort',
    title: '离岛疗养院',
    version: 1,
    mapId: 'japan',
    packKind: 'standalone-board',
    places: [
      {
        id: '@work:aki/island-resort/p0001',
        name: '地上本馆',
        type: '主建筑',
        hasSubMap: true,
        subMapTitle: '本馆一层平面图',
        subMapImage: WEBP_DATA_URL,
        subMapPos: { u: 0.35, v: 0.45 },
        summary: '白色外墙的疗养本馆',
      },
      {
        id: '@work:aki/island-resort/p0002',
        name: '地下诊疗翼',
        type: '地下层',
        hasSubMap: true,
        subMapTitle: '地下一层平面图',
        subMapImage: WEBP_DATA_URL,
        subMapPos: { u: 0.55, v: 0.62 },
        summary: '连通防空坑道的地下翼楼',
      },
      {
        id: '@work:aki/island-resort/p0003',
        name: '断崖灯塔',
        type: '户外地标',
        hasSubMap: false,
        subMapPos: { u: 0.82, v: 0.22 },
        summary: '海岬尽头的旧式白色灯塔',
      },
      {
        id: '@work:aki/island-resort/p0004',
        parentId: '@work:aki/island-resort/p0001',
        name: '本馆值班室',
        type: '室内房间',
        subMapPos: { u: 0.25, v: 0.5 },
        summary: '本馆入口值班间',
      },
    ],
    workbenchMaterials: [
      {
        id: 'wbmat_1',
        ch: 'EX',
        branch: '海风声景',
        title: '断崖潮声·户外',
        cond: '全时段',
        body: '咸湿海风裹着碎浪回音掠过灯塔铁栏。',
      },
    ],
  };

  const built = await buildWorkZipBundle(multiStandalone, { knownBoards: BOARD_DEFINITIONS.map(b => b.id) });
  assert.equal(built.mapFile.sheets.length, 3, '包含 main 总览底图 + 2 张室内子图幅');
  assert.equal(built.mapFile.sheets[0].id, 'main');
  assert.equal(built.placesFile.places[0].coordinates.mapId, 'main', '顶层容器自身落在 main 总览图');
  assert.equal(built.placesFile.places[2].coordinates.mapId, 'main', '顶层户外点落在 main 总览图');
  assert.notEqual(built.placesFile.places[3].coordinates.mapId, 'main', '室内子房间落在对应父容器子图幅');
  assert.match(built.placesFile.places[0].subMapImage, /^submaps\/lj-submap-.*\.webp$/, 'places.json 内不重复内嵌巨型 Base64');

  const unpacked = await readWorkZipBundle(built.zipBytes);
  assert.equal(unpacked.submapFiles.size, 1, '相同 WebP 底图在 ZIP 内只存 1 份');
  assert.match(unpacked.placesFile.places[0].subMapImage, /^data:image\/webp;base64,/, '解包时自动按需还原底图供工作台预览');

  // 3. loadLocalWork 选择 install-only 时仅入库不启用、不切板块、不强行采用词条
  const { transportFor } = createMemoryTransportMap();
  const knownBoards = BOARD_DEFINITIONS.map(b => b.id);
  let switched = null;
  const localWorks = {
    ...createMapContentLibrary({ transportFor, knownBoards }),
    async selectBoard(id) { switched = id; },
  };
  const sharedMaterials = createSharedMaterials({ mapId: 'japan', transportFor });
  await sharedMaterials.load();

  const mockUi = {
    bridge: { board: { id: 'japan', mapId: 'japan' }, localWorks, sharedMaterials, sharedMaterialTransportFor: transportFor },
    async ask(spec) {
      if (spec.title === '载入独立板块作品包 (.zip)') return 'install-only';
      throw new Error('未预期弹窗: ' + spec.title);
    },
    notify() {},
  };
  await loadLocalWork(mockUi, [makeZipUploadFile(built.filename, built.zipBytes)]);
  assert.equal(switched, null, 'install-only 不切走当前板块');
  const cat = await localWorks.list();
  const resortMap = cat.maps.find(m => m.mapId === 'aki-island-resort');
  assert.ok(resortMap);
  assert.deepEqual(resortMap.enabledWorks, [], 'install-only 不强制启用地点包');
  const resortTerms = createSharedMaterials({ mapId: 'aki-island-resort', transportFor });
  await resortTerms.load();
  assert.equal(resortTerms.list()[0].active, false, 'install-only 词条仅入库不强制采用');
});
