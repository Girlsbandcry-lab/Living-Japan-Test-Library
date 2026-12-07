import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { parseShortPlaceIdQuery } from '../src/place-numbers.js';
import { createBoardCatalog } from '../src/board-catalog.js';
import { mapPointIconId, MAP_POINT_ICONS } from '../src/map-point-icons.js';
import { IN_PLACE_TAXONOMY_V3, EX_PLACE_TAXONOMY_V3 } from '../src/place-taxonomy-v3.js';
import { exclusiveStoryTimeStatus } from '../src/place-exclusive-entries.js';
import { materialPackageId, materialCategoryNodeId } from '../src/material-library.js';
import { estimatePromptTokens, diagnosticReadingHtml } from '../ui/diagnostics.js';
import { buildMaterialsModel } from '../ui/materials.js';
import { drillSlotKindForCounts, renderDrillSlot } from '../ui/drill-button.js';
import { sampleExpansionLivingOutput, extractExpansionScopeSnippet, renderExpansionQuickviewInner, scopeForExpansionField } from '../ui/place-expansion-settings.js';
import { createNationalMap } from '../src/national-map.js';
import { createContextReturn } from '../ui/context-return.js';
import { createUserStore } from '../src/storage.js';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));

test('5位短编号支持#前缀与大小写识别，且搜索严守原名originalName禁入红线', async () => {
  assert.equal(parseShortPlaceIdQuery('0F0UR'), '0F0UR');
  assert.equal(parseShortPlaceIdQuery('#0f0ur'), '0F0UR');
  assert.equal(parseShortPlaceIdQuery('  #08akp '), '08AKP');
  assert.equal(parseShortPlaceIdQuery('00002'), null, '保留根编号不作为地点短编号');
  assert.equal(parseShortPlaceIdQuery('新宿'), null);

  const board = {
    id: 'test-board',
    name: '测试板块',
    groups: [{ id: 'g1', name: '测试区', type: '行政区', parentId: null }],
    places: [{
      id: '0F0UR',
      nameSurfaceVersion: 1,
      name: '木窗咖啡店',
      originalName: '木窓珈琲秘密原名',
      searchAliases: ['木窗烘焙坊'],
      type: '咖啡馆',
      parentId: 'g1',
      coordinates: { x: 100, y: 100, mapId: 'test-board' },
    }],
  };
  const catalog = createBoardCatalog(board, { data: {} });
  const byShortId = await catalog.search('#0f0ur');
  assert.equal(byShortId.length, 1);
  assert.equal(byShortId[0].id, '0F0UR');

  const byAlias = await catalog.search('木窗烘焙坊');
  assert.equal(byAlias.length, 1);
  assert.equal(byAlias[0].id, '0F0UR');

  const byArchivalOriginal = await catalog.search('木窓珈琲秘密原名');
  assert.equal(byArchivalOriginal.length, 0, '存档原名严禁进入搜索命中');
});

test('学校三细类保持567末级分类不变，并在地图图钉层实现小/文/学士帽区分', () => {
  const ELEM = 'in.education.nursery-elementary.elem-school';
  const MID_HIGH = 'in.education.middle-high.middle-high-school';
  const UNIV = 'in.education.university-vocational.university-campus';

  const allNodes = [...IN_PLACE_TAXONOMY_V3, ...EX_PLACE_TAXONOMY_V3];
  const parentIds = new Set(allNodes.map(r => r.parentId).filter(Boolean));
  assert.equal(allNodes.filter(r => !parentIds.has(r.id)).length, 567);

  assert.equal(IN_PLACE_TAXONOMY_V3.find(r => r.id === ELEM)?.iconId, 'school_wen');
  assert.equal(IN_PLACE_TAXONOMY_V3.find(r => r.id === MID_HIGH)?.iconId, 'school_wen');
  assert.equal(IN_PLACE_TAXONOMY_V3.find(r => r.id === UNIV)?.iconId, 'university_cap');

  assert.equal(MAP_POINT_ICONS.school_elem.glyph, '小');
  assert.equal(mapPointIconId({ typeId: ELEM, type: '小学校园' }), 'school_elem');
  assert.equal(mapPointIconId({ typeId: MID_HIGH, type: '初中与高中校园' }), 'school_wen');
  assert.equal(mapPointIconId({ typeId: UNIV, type: '大学与短期大学校园' }), 'university_cap');
});

test('跨页返回栈支持最多4步连跳逐级原路回退，不丢失中间页上下文', async () => {
  const visited = [];
  const ui = {
    layout: 'desktop',
    state: { page: 'diagnostic' },
    esc: s => String(s ?? ''),
    showPage: async p => { ui.state.page = p; visited.push(p); return true; },
  };
  globalThis.document ||= { body: { dataset: {} }, querySelectorAll: () => [], getElementById: () => null };
  const ret = createContextReturn(ui);

  ui.state.page = 'region';
  ret.pushContextReturn({ sourcePage: 'diagnostic', activeOnPage: 'region', targetName: '上野站' });
  ui.state.page = 'package';
  ret.pushContextReturn({ sourcePage: 'region', activeOnPage: 'package', targetName: '铁道车站' });
  ui.state.page = 'map';
  ret.pushContextReturn({ sourcePage: 'package', activeOnPage: 'map', targetName: '上野公园' });

  assert.equal(ui.state.contextReturnStack.length, 3);
  assert.equal(ui.state.contextReturn.sourcePage, 'package');

  await ret.triggerContextReturn();
  assert.equal(ui.state.page, 'package');
  assert.equal(ui.state.contextReturnStack.length, 2);

  await ret.triggerContextReturn();
  assert.equal(ui.state.page, 'region');
  assert.equal(ui.state.contextReturnStack.length, 1);
  assert.equal(ui.state.contextReturn.sourcePage, 'diagnostic');

  await ret.triggerContextReturn();
  assert.equal(ui.state.page, 'diagnostic');
  assert.equal(ui.state.contextReturnStack, undefined);
  assert.equal(ui.state.contextReturn, undefined);
});

test('时段状态小标仅对显式配置startTime/endTime的条件词条生效，绝不捏造普通点位营业时间', () => {
  assert.equal(exclusiveStoryTimeStatus({}, { clockEndpoint: { minutes: 600 } }), null);
  assert.equal(exclusiveStoryTimeStatus({ months: [7] }, { clockEndpoint: { minutes: 600 } }), null);
  assert.equal(exclusiveStoryTimeStatus({ startTime: '18:00', endTime: '23:00' }, {}), null);

  assert.deepEqual(
    exclusiveStoryTimeStatus({ startTime: '18:00', endTime: '23:00' }, { clockEndpoint: { minutes: 19 * 60 } }),
    { tone: 'open', label: '时段生效中' }
  );
  assert.deepEqual(
    exclusiveStoryTimeStatus({ startTime: '18:00', endTime: '23:00' }, { clockEndpoint: { minutes: 22 * 60 + 20 } }),
    { tone: 'closing', label: '临近结束' }
  );
  assert.deepEqual(
    exclusiveStoryTimeStatus({ startTime: '18:00', endTime: '23:00' }, { clockEndpoint: { minutes: 12 * 60 } }),
    { tone: 'closed', label: '非生效时段' }
  );
  assert.deepEqual(
    exclusiveStoryTimeStatus(
      { months: [7], startTime: '18:00', endTime: '22:00' },
      { date: { year: 2024, month: 1, day: 15 }, clockEndpoint: { minutes: 19 * 60 } }
    ),
    { tone: 'closed', label: '条件未命中' },
    '非当季专属词条即使时刻落在区间内也不得误亮绿牌时段生效中'
  );
  assert.deepEqual(
    exclusiveStoryTimeStatus(
      { startTime: '18:00', endTime: '22:00', weatherTypes: ['rain'] },
      { weather: { type: 'clear' }, clockEndpoint: { minutes: 19 * 60 } }
    ),
    { tone: 'closed', label: '条件未命中' }
  );
  assert.deepEqual(
    exclusiveStoryTimeStatus(
      { months: [7], startTime: '18:00', endTime: '22:00' },
      { date: { year: 2024, month: 7, day: 15 }, timeRange: { endPoint: { minutes: 22 * 60 } } }
    ),
    { tone: 'closing', label: '临近结束' },
    '整点落锁边界 remain===0 应显示临近结束并兼容 timeRange.endPoint'
  );
});

test('词条页父子混排列表为叶子行输出等宽占位槽，纯叶子目录不冗余占位，地图取消焦点时同步清空街区红圈残留', async t => {
  assert.equal(drillSlotKindForCounts([0, 0]), '');
  assert.equal(renderDrillSlot(0, 'data-x="1"', ''), '');
  assert.equal(drillSlotKindForCounts([0, 5, 0]), 'normal');
  assert.match(renderDrillSlot(0, 'data-x="1"', 'normal'), /class="lj-drill-slot-spacer"/);
  assert.equal(drillSlotKindForCounts([0, 1200]), 'wide');
  assert.match(renderDrillSlot(0, 'data-x="1"', 'wide'), /class="lj-drill-slot-spacer is-wide"/);

  const saved = [globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame, globalThis.matchMedia, globalThis.Path2D];
  const frames = new Map();
  let serial = 0;
  const redStrokes = [];
  globalThis.requestAnimationFrame = cb => { frames.set(++serial, cb); return serial; };
  globalThis.cancelAnimationFrame = id => frames.delete(id);
  globalThis.matchMedia = q => ({ matches: q.includes('reduced-motion') });
  globalThis.Path2D ||= class { constructor(d) { this.d = d; } };
  const ctxState = { strokeStyle: '' };
  const ctx = new Proxy({
    measureText: () => ({ width: 10 }),
    stroke: () => { if (ctxState.strokeStyle === '#b83f22' || ctxState.strokeStyle === '#ff9e85') redStrokes.push(ctxState.strokeStyle); },
  }, {
    get: (target, key) => key in ctxState ? ctxState[key] : (target[key] ?? (() => {})),
    set: (_target, key, val) => { ctxState[key] = val; return true; },
  });
  const canvas = {
    style: {}, dataset: {}, setAttribute() {}, remove() {}, removeEventListener() {}, addEventListener() {},
    getContext: () => ctx, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 500 }),
  };
  const host = { style: {}, ownerDocument: { createElement: () => canvas }, getBoundingClientRect: canvas.getBoundingClientRect, appendChild() {} };
  canvas.ownerDocument = host.ownerDocument;
  const renderer = createNationalMap(host, {
    catalog: {
      projection: () => ({}),
      landOverview: async () => [],
      loadRegion: async () => ({ map: { capitalRailVersion: 1, land: [], cameraStations: [], railways: [], labels: [] } }),
      viewport: async () => ({ entities: [], anchors: [], roads: [] }),
    },
  });
  t.after(() => {
    renderer.destroy();
    [globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame, globalThis.matchMedia, globalThis.Path2D] = saved;
  });
  const flush = () => { for (const [id, cb] of [...frames.entries()]) { frames.delete(id); cb(performance.now()); } };

  await renderer.setView({ regionCode: 'metro', center: [0, 0], scale: 8, mode: 'detail' });
  renderer.setContextLivingOutline({
    id: '0AKIH', label: '秋叶原电器街', livingArea: true,
    bounds: [-10, -10, 10, 10], parts: [{ d: 'M-10,-10L10,-10L10,10L-10,10Z' }],
  });
  redStrokes.length = 0;
  flush();
  assert.ok(redStrokes.length > 0, '设置聊天关联街区轮廓时应绘制红圈');

  renderer.releaseLivingFocus(null);
  redStrokes.length = 0;
  flush();
  assert.equal(redStrokes.length, 0, '取消当前选圈(releaseLivingFocus)后不得残留先前的街区红圈');
});

test('周边与下辖地点展开提供当前激活与内置范例双源实时分段速览，仅输出被调整层级对应对象的部分正文', () => {
  assert.equal(scopeForExpansionField('grandparentPeerLimit'), 'grandparent');
  assert.equal(scopeForExpansionField('parentPeerSummaries'), 'parent');
  assert.equal(scopeForExpansionField('peerLimit'), 'current');
  assert.equal(scopeForExpansionField('memberPerCategory'), 'members');
  assert.equal(scopeForExpansionField('showOmitted'), null);

  const gpOff = sampleExpansionLivingOutput({ placeExpansion: { grandparentEnabled: false } }, 'grandparent');
  const gpOffSnap = extractExpansionScopeSnippet(gpOff, 'grandparent', { placeExpansion: { grandparentEnabled: false } });
  assert.equal(gpOffSnap.isEmpty, true);
  assert.match(gpOffSnap.text, /已关闭「显示本层」/);

  const gpOn = sampleExpansionLivingOutput({
    placeExpansion: { grandparentEnabled: true, grandparentSummary: true, grandparentPeersEnabled: true, grandparentPeerLimit: 3, grandparentPeerSummaries: 1, showOmitted: true },
  }, 'grandparent');
  const gpOnSnap = extractExpansionScopeSnippet(gpOn, 'grandparent', {
    placeExpansion: { grandparentEnabled: true, grandparentSummary: true, grandparentPeersEnabled: true, grandparentPeerLimit: 3, grandparentPeerSummaries: 1, showOmitted: true },
  });
  assert.equal(gpOnSnap.isEmpty, false);
  assert.match(gpOnSnap.text, /### 【秋叶原·万世桥】（上级区域）/);
  assert.match(gpOnSnap.text, /- 附近区域：/);
  assert.match(gpOnSnap.text, /还有未列出的地点。/);
  assert.doesNotMatch(gpOnSnap.text, /Yellow Submarine/, '上级区域分段速览不夹杂下层店铺正文');

  const p1 = sampleExpansionLivingOutput({
    placeExpansion: { parentEnabled: true, parentSummary: true, parentPeersEnabled: true, parentPeerLimit: 4, parentPeerSummaries: 2 },
  }, 'parent');
  const p1Snap = extractExpansionScopeSnippet(p1, 'parent', {
    placeExpansion: { parentEnabled: true, parentSummary: true, parentPeersEnabled: true, parentPeerLimit: 4, parentPeerSummaries: 2 },
  });
  assert.match(p1Snap.text, /### 【秋叶原电器街周边】（所属片区）/);
  assert.match(p1Snap.text, /- 附近片区：/);
  assert.doesNotMatch(p1Snap.text, /上级区域/);

  const cur = sampleExpansionLivingOutput({
    adultPlacesMode: 'night_open',
    placeExpansion: { currentSummary: 'always', peers: true, peerLimit: 12, peerSummaries: 4 },
  }, 'current');
  const curSnap = extractExpansionScopeSnippet(cur, 'current', {
    adultPlacesMode: 'night_open',
    placeExpansion: { currentSummary: 'always', peers: true, peerLimit: 12, peerSummaries: 4 },
  });
  assert.match(curSnap.text, /### 【Yellow Submarine秋叶原本店Mint】/);
  assert.match(curSnap.text, /六层集换式卡牌与角色模型专门店/);
  assert.match(curSnap.text, /- 附近场所：/);
  assert.match(curSnap.text, /外神田深夜成人音像书店/, '开启允许成人场所后速览立即可见');

  const mem = sampleExpansionLivingOutput({
    placeExpansion: { members: 'all', memberPerCategory: 2, memberLimit: 5, memberSummaries: 2 },
  }, 'members');
  const memSnap = extractExpansionScopeSnippet(mem, 'members', {
    placeExpansion: { members: 'all', memberPerCategory: 2, memberLimit: 5, memberSummaries: 2 },
  });
  assert.match(memSnap.text, /### 【秋叶原Radio会馆】/);
  assert.match(memSnap.text, /- 下辖地点：/);
  assert.doesNotMatch(memSnap.text, /- 附近场所：/, '下辖分段速览仅展示下辖名录不混入附近场所');

  const html = renderExpansionQuickviewInner({ placeExpansion: { peerLimit: 6 } }, { scope: 'current', sourceMode: 'sample' });
  assert.match(html, /data-expand-quick-source="live"/);
  assert.match(html, /data-expand-quick-source="sample"/);
  assert.match(html, /data-expand-quick-scope="members"/);
});

test('诊断提示词全文展示总字数与Token估算，且用户模式过滤四通道0字空分类', () => {
  const samplePrompt = '### 街区与户外\n东京塔下傍晚微风与暖橘色街灯。<tag attr="1">ok</tag>';
  const tokens = estimatePromptTokens(samplePrompt);
  assert.ok(tokens >= 15 && tokens <= 60);
  const html = diagnosticReadingHtml({ prompt: samplePrompt }, {
    tab: 'prompt', recordKind: 'preview', desktop: true, expandedRawRecord: null, esc: s => String(s),
  });
  assert.match(html, /字符 · 约 \d+ Tokens/);
  assert.match(html, /复制注入提示词/);

  const engine = {
    data: {
      layerOrder: ['TN', 'EX', 'IN', 'EV'],
      controlGroups: [],
      places: [],
      packages: [
        { id: materialPackageId('f_in_1'), layer: 'IN', materialFragmentId: 'f_in_1', body: '居酒屋暖帘后的炭火香气。', hasBody: true },
        { id: materialPackageId('f_in_empty'), layer: 'IN', materialFragmentId: 'f_in_empty', body: '', hasBody: false },
      ],
      materialLibrary: {
        regions: { '@any': { id: '@any', name: '通用' } },
        categories: {
          cat_has: { id: 'cat_has', name: '居酒屋', layer: 'IN' },
          cat_empty: { id: 'cat_empty', name: '空壳分类', layer: 'IN' },
        },
        fragments: {
          f_in_1: { id: 'f_in_1', categoryId: 'cat_has', title: '居酒屋通稿', ownBody: true, body: '居酒屋暖帘后的炭火香气。' },
          f_in_empty: { id: 'f_in_empty', categoryId: 'cat_empty', title: '空壳分类', ownBody: true, body: '' },
        },
      },
    },
    getPlacePresentation: () => ({}),
  };
  const authorModel = buildMaterialsModel(engine, { readingOnly: false });
  const simpleModel = buildMaterialsModel(engine, { readingOnly: true });
  assert.ok(authorModel.termNodes.has(materialCategoryNodeId('cat_empty')));
  assert.ok(!simpleModel.termNodes.has(materialCategoryNodeId('cat_empty')), '用户模式不展示0字空分类');
  assert.ok(simpleModel.termNodes.has(materialCategoryNodeId('cat_has')));
});

test('个人配置与自建点位独立小JSON导出导入完整保留自定义外围提示词与自建点位', async () => {
  let persisted = null;
  const store = createUserStore({
    boardId: 'japan',
    mapId: 'japan',
    transport: {
      read: async () => persisted,
      write: async value => { persisted = value; },
    },
  });
  await store.load();
  await store.update(draft => {
    draft.livingJapanSettings = {
      ...(draft.livingJapanSettings || {}),
      wrapperMode: 'custom_1',
      wrapperProfiles: [{ id: 'custom_1', label: '深夜散文', top: '前导', bottom: '收尾', derivedFrom: 'standard' }],
    };
    draft.placeEdits = {
      schemaVersion: 1,
      created: { '0F0UR': { name: '自建深夜书店', type: '综合与独立书店' } },
      overrides: {},
    };
  });

  const exportedJson = store.exportBackup();
  assert.ok(exportedJson.length < 50_000, '独立小JSON不夹杂数兆原厂底表');
  const parsed = JSON.parse(exportedJson);
  assert.equal(parsed.data.livingJapanSettings.wrapperMode, 'custom_1');
  assert.equal(parsed.data.livingJapanSettings.wrapperProfiles[0].label, '深夜散文');
  assert.equal(parsed.data.placeEdits.created['0F0UR'].name, '自建深夜书店');
});

async function walkFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const out = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await walkFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

test('104项受保护只读文件与Round 52基线SHA-256逐字节零改动且制作台闭合文件未触碰', async () => {
  const baseline = JSON.parse(await readFile(path.join(REPO_ROOT, 'docs/轮次交接/assets/round52/只读文件SHA256.json'), 'utf8'));
  const fixedEntries = Object.entries(baseline.fixedFiles || {});
  assert.equal(fixedEntries.length, 4);
  for (const [relPath, meta] of fixedEntries) {
    const blobBuf = execFileSync('git', ['show', `HEAD:${relPath}`], { cwd: REPO_ROOT, maxBuffer: 20 * 1024 * 1024 });
    assert.equal(blobBuf.byteLength, meta.bytes, `字节数变化: ${relPath}`);
    const actualHash = createHash('sha256').update(blobBuf).digest('hex');
    assert.equal(actualHash, meta.sha256, `受保护文件被改动: ${relPath}`);
    const wtDiff = execFileSync('git', ['diff', '--name-only', 'HEAD', '--', relPath], { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
    assert.equal(wtDiff, '', `工作区受保护文件发生改动: ${relPath}`);
  }
  const boardFiles = await walkFiles(path.join(REPO_ROOT, 'data/boards'));
  assert.equal(boardFiles.length, baseline.boardDirectory.files);
  assert.equal(fixedEntries.length + boardFiles.length, 104);

  const protectedDiff = execFileSync(
    'git',
    [
      'diff', '--name-only', '46fcdc9268e173c2277c62aaee4d5841a6170f81', '--',
      'data/boards', 'src/boards.js',
      'data/【Living Japan】世界书_自带时间地点栏和展开宏位置.json',
      'src/related-place-selection.js', 'src/peer-place-selection.js',
      'ui/workbench.js', 'ui/workbench.css',
      'src/workbench-protocol.js', 'src/workbench-zip.js', 'src/workbench-picker.js', 'src/workbench-copilot.js',
    ],
    { cwd: REPO_ROOT, encoding: 'utf8' }
  ).trim();
  assert.equal(protectedDiff, '', `受保护或闭合制作台文件发生改动:\n${protectedDiff}`);
});
