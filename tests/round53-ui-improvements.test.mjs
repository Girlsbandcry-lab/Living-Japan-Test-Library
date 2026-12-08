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
import { placeExpansionCard, sampleExpansionLivingOutput, extractExpansionScopeSnippet, renderExpansionQuickviewInner, scopeForExpansionField, syncExpansionCount, syncExpansionCardDom } from '../ui/place-expansion-settings.js';
import { editableGroupCategoryIds, quotaSceneControls, quotaGroupControls } from '../ui/peer-quota-controls.js';
import { createLivingAreaExpansion, renderLivingAreaExpansion } from '../src/living-area-expansion.js';
import { createCatalog } from '../src/catalog.js';
import { composeRegionIndex } from '../src/region-pack-runtime.js';
import { createCanonicalContextPreparer } from '../src/place-identities.js';
import { createBaselineEngine } from '../src/baseline.js';
import { effectivePeerQuota, normalizePeerScenes } from '../src/peer-quota-profiles.js';
import { categoryTimeOfDayDelta, categoryTimeWindow } from '../src/peer-time-weights.js';
import { isParkOrCampusArea } from '../src/place-expansion-options.js';
import { diagnosticEntries } from '../ui/diagnostic-entries.js';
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

test('学校三细类在906末级分类中保持原位，并在地图图钉层实现小/文/学士帽区分', () => {
  const ELEM = 'in.education.nursery-elementary.elem-school';
  const MID_HIGH = 'in.education.middle-high.middle-high-school';
  const UNIV = 'in.education.university-vocational.university-campus';

  const allNodes = [...IN_PLACE_TAXONOMY_V3, ...EX_PLACE_TAXONOMY_V3];
  const parentIds = new Set(allNodes.map(r => r.parentId).filter(Boolean));
  assert.equal(allNodes.filter(r => !parentIds.has(r.id)).length, 906);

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
  assert.equal(scopeForExpansionField('timeOfDayWeighting'), 'current');
  assert.equal(scopeForExpansionField('adultPlacesMode'), 'current');

  const gpOff = sampleExpansionLivingOutput({ placeExpansion: { grandparentEnabled: false } }, 'grandparent');
  const gpOffSnap = extractExpansionScopeSnippet(gpOff, 'grandparent', { placeExpansion: { grandparentEnabled: false } });
  assert.equal(gpOffSnap.isEmpty, true);
  assert.match(gpOffSnap.text, /已关闭「显示本层」/);

  const gpOn = sampleExpansionLivingOutput({
    placeExpansion: { grandparentEnabled: true, grandparentSummary: true, grandparentPeersEnabled: true, grandparentPeerLimit: 3, grandparentPeerSummaries: 1 },
  }, 'grandparent');
  const gpOnSnap = extractExpansionScopeSnippet(gpOn, 'grandparent', {
    placeExpansion: { grandparentEnabled: true, grandparentSummary: true, grandparentPeersEnabled: true, grandparentPeerLimit: 3, grandparentPeerSummaries: 1 },
  });
  assert.equal(gpOnSnap.isEmpty, false);
  assert.match(gpOnSnap.text, /### 【秋叶原·万世桥】（上级区域）/);
  assert.match(gpOnSnap.text, /- 附近区域：/);
  assert.doesNotMatch(gpOnSnap.text, /还有未列出的地点/);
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

test('统一三档成人总控、昼夜与24h自动软权重、公园下辖展开、地理同层不受店铺配额掐断及父子禁用联动', () => {
  const rowFn = (title, body) => `<div class="row"><span>${title}</span>${body}</div>`;
  const cardLockedHtml = placeExpansionCard({
    adultPlacesMode: 'hidden',
    placeExpansion: { grandparentEnabled: false, parentPeersEnabled: false, peers: false, members: 'off' },
  }, rowFn, true);
  assert.doesNotMatch(cardLockedHtml, /showOmitted|includeAdultPlaces|名额未列全时附省略提示|允许出现成人场所/);
  assert.match(cardLockedHtml, /data-place-expansion="timeOfDayWeighting"[^>]*checked/);
  assert.match(cardLockedHtml, /data-place-expansion="adultPlacesMode"/);
  assert.match(cardLockedHtml, /input[^>]*disabled[^>]*data-place-expansion="grandparentPeerLimit"/);
  assert.match(cardLockedHtml, /input[^>]*disabled[^>]*data-place-expansion="parentPeerLimit"/);
  assert.match(cardLockedHtml, /input[^>]*disabled[^>]*data-place-expansion="peerLimit"/);
  assert.match(cardLockedHtml, /input[^>]*disabled[^>]*data-place-expansion="memberLimit"/);

  const baseScenes = normalizePeerScenes({});
  assert.doesNotMatch(quotaSceneControls(baseScenes, s => String(s)), /adultPlacesMode/, '分类名额卡不再保留重复成人下拉');
  assert.equal(quotaGroupControls({ id: 'g-adult', categoryIds: ['in.adult.video-dating.adult-shop'] }, { ...baseScenes, adultPlacesMode: 'hidden', peerPlaceQuotas: {} }, s => s), '');
  assert.match(quotaGroupControls({ id: 'g-adult', categoryIds: ['in.adult.video-dating.adult-shop'] }, { ...baseScenes, adultPlacesMode: 'night_open', peerPlaceQuotas: {} }, s => s), /本组设为/);

  // 1) Adult mode 3-tier + 18:00-05:00 clock window under daily scene (even non-night scenes unlock at 19:00 / 02:00 and block at 12:00)
  const adultId = 'in.adult.love-hotel.urban-love-hotel';
  const noon = { clockEndpoint: { hour: 12, minute: 0, minutes: 12 * 60 } };
  const evening = { clockEndpoint: { hour: 19, minute: 0, minutes: 19 * 60 } };
  const lateNight = { clockEndpoint: { hour: 1, minute: 30, minutes: 90 } };
  assert.equal(effectivePeerQuota({ peerQuotaScene: 'daily', adultPlacesMode: 'hidden' }, adultId, undefined, { storyState: evening }), 0);
  assert.equal(effectivePeerQuota({ peerQuotaScene: 'daily', adultPlacesMode: 'night_open' }, adultId, undefined, { storyState: noon }), 0);
  assert.equal(effectivePeerQuota({ peerQuotaScene: 'daily', adultPlacesMode: 'night_open' }, adultId, undefined, { storyState: evening }), 2);
  assert.equal(effectivePeerQuota({ peerQuotaScene: 'daily', adultPlacesMode: 'night_open' }, adultId, undefined, { storyState: lateNight }), 2);
  assert.equal(effectivePeerQuota({ peerQuotaScene: 'daily', adultPlacesMode: 'preset' }, adultId, undefined, { storyState: noon }), 1);
  // Explicit 0 quota always means never appear even at night
  assert.equal(effectivePeerQuota({ peerQuotaScene: 'daily', adultPlacesMode: 'night_open', peerPlaceQuotas: { [adultId]: 0 } }, adultId, undefined, { storyState: evening }), 0);

  // 2) Midnight Omotesando: daytime boutiques demote behind 24h konbini & bars at 01:30, while rising at 14:00; 0 quota never appears
  const street = { id: 'OMO_0', name: '表参道', kind: 'life_area', livingAreaRole: 'small', related: [] };
  const focus = { id: 'OMO_F', name: '表参道十字路口', kind: 'poi', typeId: 'ex.streets-bridges.pedestrian-slope.pedestrian-avenue', summary: '十字路口', related: [{ id: 'OMO_0', kind: 'within' }] };
  const boutique1 = { id: 'OMO_B1', name: '表参道高端买手店A', kind: 'poi', typeId: 'in.specialty.fashion-beauty.select-shop', summary: '设计师时装买手店', related: [{ id: 'OMO_0', kind: 'within' }] };
  const boutique2 = { id: 'OMO_B2', name: '表参道奢牌旗舰店B', kind: 'poi', typeId: 'in.specialty.fashion-beauty.luxury-flagship', summary: '国际奢侈品牌旗舰店', related: [{ id: 'OMO_0', kind: 'within' }] };
  const konbini = { id: 'OMO_K1', name: '表参道24h便利店', kind: 'poi', typeId: 'in.retail.convenience-super.konbini', summary: '全天亮灯便利店', related: [{ id: 'OMO_0', kind: 'within' }] };
  const bar = { id: 'OMO_N1', name: '南青山深夜鸡尾酒吧', kind: 'poi', typeId: 'in.drinking.bar-nightclub.authentic-bar', summary: '地下深夜酒吧', related: [{ id: 'OMO_0', kind: 'within' }] };
  const zeroMuseum = { id: 'OMO_M0', name: '已设0额度的美术馆', kind: 'poi', typeId: 'in.culture-leisure.museum-gallery.art-museum', summary: '名额设为0绝不出现', related: [{ id: 'OMO_0', kind: 'within' }] };
  street.related = [focus, boutique1, boutique2, konbini, bar, zeroMuseum].map(r => ({ id: r.id, kind: 'contains' }));
  const omoData = { canonicalPlaceContexts: { rows: Object.fromEntries([street, focus, boutique1, boutique2, konbini, bar, zeroMuseum].map(r => [r.id, r])), aliases: {}, adminNodes: {} } };
  const baseSet = {
    masterEnabled: true,
    peerQuotaScene: 'daily',
    peerPlaceQuotas: { 'in.culture-leisure.museum-gallery.art-museum': 0 },
    placeExpansion: { peers: true, peerLimit: 2, peerSummaries: 2, timeOfDayWeighting: true },
  };
  const midnightPlan = createLivingAreaExpansion(omoData, [focus.id], baseSet, { random: () => 0, storyState: lateNight });
  const midnightPeers = renderLivingAreaExpansion(omoData, midnightPlan, [], { diagnostics: { selected: [] } }).sections.find(s => s.layer === 'out').outputIds;
  assert.deepEqual(new Set(midnightPeers), new Set([konbini.id, bar.id]), '深夜01:30优先保留深夜酒吧与24h便利店，打烊买手店相对降权');
  assert.ok(!midnightPeers.includes(zeroMuseum.id), '分类额度为0在任何时段均完全不出现');

  const afternoonPlan = createLivingAreaExpansion(omoData, [focus.id], {
    ...baseSet,
    peerQuotaScene: 'shopping',
  }, { random: () => 0, storyState: { clockEndpoint: { hour: 14, minute: 0, minutes: 14 * 60 } } });
  const afternoonPeers = renderLivingAreaExpansion(omoData, afternoonPlan, [], { diagnostics: { selected: [] } }).sections.find(s => s.layer === 'out').outputIds;
  assert.ok(!afternoonPeers.includes(bar.id), '白天14:00深夜酒吧相对降权，不挤占日间营业店铺名额');
  assert.ok(!afternoonPeers.includes(zeroMuseum.id));

  // 3) Outdoor parks (ex.parks-gardens.*) expand under members: 'areas', and geographic areaPeers ignore shop quotas
  const region = { id: 'PK_R', name: '台东大圈', kind: 'life_area', livingAreaRole: 'large', related: [] };
  const beltMain = { id: 'PK_A0', name: '上野公园带', kind: 'life_area', livingAreaRole: 'small', related: [{ id: 'PK_R', kind: 'within' }] };
  const beltPeers = Array.from({ length: 6 }, (_, i) => ({
    id: 'PK_A' + (i + 1), name: '相邻片区' + (i + 1), kind: 'life_area', livingAreaRole: 'small', summary: '片区简介' + i, related: [{ id: 'PK_R', kind: 'within' }],
  }));
  region.related = [beltMain, ...beltPeers].map(r => ({ id: r.id, kind: 'contains' }));
  const park = {
    id: 'PK_UENO', name: '上野恩赐公园', kind: 'facility',
    typePathIds: ['ex.parks-gardens', 'ex.parks-gardens.urban-forest-park', 'ex.parks-gardens.urban-forest-park.metro-forest-park'],
    related: [{ id: 'PK_A0', kind: 'within' }, { id: 'PK_SPOT1', kind: 'contains' }, { id: 'PK_SPOT2', kind: 'contains' }],
  };
  const spot1 = { id: 'PK_SPOT1', name: '不忍池辩天堂', kind: 'poi', summary: '池心小堂', related: [{ id: 'PK_UENO', kind: 'within' }] };
  const spot2 = { id: 'PK_SPOT2', name: '喷水池广场', kind: 'poi', summary: '林荫喷泉', related: [{ id: 'PK_UENO', kind: 'within' }] };
  beltMain.related.push({ id: park.id, kind: 'contains' });
  const parkData = { canonicalPlaceContexts: { rows: Object.fromEntries([region, beltMain, ...beltPeers, park, spot1, spot2].map(r => [r.id, r])), aliases: {}, adminNodes: {} } };
  const parkPlan = createLivingAreaExpansion(parkData, [park.id], {
    masterEnabled: true,
    peerQuotaScene: 'shopping', // ex.living-belt shop quota is 1 in shopping, but p1 areaPeers must still output 6!
    placeExpansion: { members: 'areas', parentEnabled: true, parentPeersEnabled: true, parentPeerLimit: 6 },
  }, { random: () => 0 });
  const parkOut = renderLivingAreaExpansion(parkData, parkPlan, [], { diagnostics: { selected: [] } });
  assert.deepEqual(parkOut.sections.find(s => s.layer === 'in').outputIds, [spot1.id, spot2.id], '园区在「仅街区与园区展开」下正常列出园内景点');
  assert.equal(parkOut.sections.find(s => s.layer === 'p1').outputIds.length, 6, '附近片区严格按附近最多6处生效，不被生活带店铺配额1掐断');
  assert.doesNotMatch(parkOut.text, /还有未列出的地点/);

  // 4) Commercial streets (ex.commercial-street.*) & buffered time windows (front/back shoulder redundancy)
  assert.equal(categoryTimeWindow('ex.commercial-street.arcade-shotengai.local-shotengai').key, 'local_shotengai_fresh');
  assert.equal(categoryTimeWindow('ex.commercial-street.downtown-fashion.downtown-hankagai').key, 'hankagai_late_dining');
  assert.equal(categoryTimeWindow('ex.commercial-street.specialty-ethnic.asaichi-market-street').key, 'morning_market');
  // local-shotengai core 09:00-19:30, preBuffer 75m, postBuffer 90m:
  assert.equal(categoryTimeOfDayDelta('ex.commercial-street.arcade-shotengai.local-shotengai', 14 * 60), -2, '商业街在核心营业时段提权');
  assert.equal(categoryTimeOfDayDelta('ex.commercial-street.arcade-shotengai.local-shotengai', 20 * 60), 0, '打烊后30分钟仍在冗余缓冲期内，零惩罚');
  assert.equal(categoryTimeOfDayDelta('ex.commercial-street.arcade-shotengai.local-shotengai', 20 * 60 + 45), 1, '打烊后75分钟处于冗余外肩，温和过渡');
  assert.equal(categoryTimeOfDayDelta('ex.commercial-street.arcade-shotengai.local-shotengai', 2 * 60), 6, '深夜02:00远离缓冲期，明显降权');

  // 5) Real V3 zoo / elementary-middle-high-university campus / castle-park expand under members:'areas', but indoor observation-deck does not
  assert.equal(isParkOrCampusArea({ kind: 'facility', typeId: 'in.culture-leisure.zoo-theme-tower.zoo' }), true);
  assert.equal(isParkOrCampusArea({ kind: 'facility', typeId: 'in.culture-leisure.zoo-theme-tower.observation-deck' }), false);
  assert.equal(isParkOrCampusArea({ kind: 'facility', typeId: 'in.education.nursery-elementary.elem-school' }), true);
  assert.equal(isParkOrCampusArea({ kind: 'facility', typeId: 'in.education.middle-high.middle-high-school' }), true);
  assert.equal(isParkOrCampusArea({ kind: 'facility', typeId: 'ex.historic-sando.castle-heritage.tenshu-castle-park' }), true);

  // 6) Explicit chat venue intent strictly outranks night_open adult auto-boost, and empty clock ({ clockEndpoint: null }) keeps night_open at 0
  assert.equal(effectivePeerQuota({ peerQuotaScene: 'daily', adultPlacesMode: 'night_open' }, adultId, undefined, { storyState: { clockEndpoint: null } }), 0);
  const intentRow = { id: 'OMO_BOOK', name: '深夜提及的书店', kind: 'poi', typeId: 'in.specialty.books-craft-music.local-bookstore', summary: '街角书店', related: [{ id: 'OMO_0', kind: 'within' }] };
  const adultRow = { id: 'OMO_ADULT', name: '夜间放开旅馆', kind: 'poi', typeId: adultId, summary: '夜间旅馆', related: [{ id: 'OMO_0', kind: 'within' }] };
  const prioParent = { id: 'OMO_P', name: '测试街', kind: 'life_area', livingAreaRole: 'small', related: [{ id: intentRow.id, kind: 'contains' }, { id: adultRow.id, kind: 'contains' }, { id: focus.id, kind: 'contains' }] };
  const prioData = { canonicalPlaceContexts: { rows: { OMO_P: prioParent, [focus.id]: { ...focus, related: [{ id: 'OMO_P', kind: 'within' }] }, [intentRow.id]: intentRow, [adultRow.id]: adultRow }, aliases: {}, adminNodes: {} } };
  const prioPlan = createLivingAreaExpansion(prioData, [focus.id], {
    masterEnabled: true, peerQuotaScene: 'daily', adultPlacesMode: 'night_open',
    placeExpansion: { peers: true, peerLimit: 1, peerSummaries: 1 },
  }, { random: () => 0, storyState: evening, boostedPeerCategories: new Set(['in.specialty.books-craft-music.local-bookstore']) });
  const prioOut = renderLivingAreaExpansion(prioData, prioPlan, [], { diagnostics: { selected: [] } });
  assert.deepEqual(prioOut.sections.find(s => s.layer === 'out').outputIds, [intentRow.id], '聊天明确点名的场所意图优先于夜间成人自动提权');

  // 7) Mixed group skips locked adult subcategories when adultPlacesMode === 'hidden', and diagnostics distinguish 0-quota from hidden mode
  assert.deepEqual(editableGroupCategoryIds(['ex.nightlife-alley.yokocho.yokocho-bar-alley', 'ex.nightlife-alley.neon-entertainment.fuzoku-district'], { adultPlacesMode: 'hidden' }), ['ex.nightlife-alley.yokocho.yokocho-bar-alley']);
  const zeroAdultPlan = createLivingAreaExpansion(prioData, [focus.id], {
    masterEnabled: true, peerQuotaScene: 'daily', adultPlacesMode: 'preset',
    peerPlaceQuotas: { [adultId]: 0 },
    placeExpansion: { peers: true, peerLimit: 5 },
  }, { random: () => 0, storyState: evening });
  const zeroAdultOut = renderLivingAreaExpansion(prioData, zeroAdultPlan, [], { diagnostics: { selected: [] } });
  const diagRows = diagnosticEntries({
    diagnostics: {
      livingAreaExpansion: { sections: zeroAdultOut.sections, adultPlacesMode: zeroAdultPlan.adultPlacesMode, adultNightWindow: zeroAdultPlan.adultNightWindow },
      injectedPackages: [], matchedPackages: [], blockedPackages: [],
    },
  }, { data: { controlGroups: [], packages: [] } });
  const adultDiag = diagRows.find(x => x.kind === 'expansion' && /成人/.test(x.reason));
  assert.match(adultDiag.reason, /该成人细类当前名额设为 0/);
});

test('Round 56：安装街角储备包后深层场馆与纯储备商厦完整展开下辖，卸载时只保留正式子点位', async () => {
  const empty = JSON.parse(await readFile(path.join(REPO_ROOT, 'data/empty-runtime.json'), 'utf8'));
  const ward = { id: '057V6', name: '新宿区', kind: 'special_ward', regionCode: '13', adminPath: ['00001', '03UXE'] };
  const large = {
    id: '05KQG', name: '新宿东口商圈', kind: 'life_area', livingAreaRole: 'large', regionCode: '13', adminNodeId: ward.id,
    nameSurfaceVersion: 1, summary: '东京都新宿区以新宿站东口至末广通一带为核心的大型繁华商圈',
    related: [{ id: ward.id, kind: 'within' }, { id: '0EHHE', kind: 'contains' }, { id: '0EHHA', kind: 'contains' }],
  };
  const smallPeer = {
    id: '0EHHE', name: '新宿站东口站前', kind: 'life_area', livingAreaRole: 'small', regionCode: '13', adminNodeId: ward.id,
    nameSurfaceVersion: 1, summary: '', related: [{ id: large.id, kind: 'within' }],
  };
  const small = {
    id: '0EHHA', name: '伊势丹·末广通一带', kind: 'life_area', livingAreaRole: 'small', regionCode: '13', adminNodeId: ward.id,
    nameSurfaceVersion: 1, summary: '',
    related: [{ id: large.id, kind: 'within' }, { id: '05KVF', kind: 'contains' }, { id: '05L50', kind: 'contains' }],
  };
  const isetan = {
    id: '05KVF', name: '伊势丹新宿', kind: 'facility', regionCode: '13', adminNodeId: ward.id, nameSurfaceVersion: 1,
    type: '老字号与都市百货商场', materialTypeId: 'in.complex-amenities.mall-building.department-store',
    typePathIds: ['layer:IN', 'in.complex-amenities', 'in.complex-amenities.mall-building', 'in.complex-amenities.mall-building.department-store'],
    summary: '直通地铁三丁目站的老字号旗舰百货，装饰艺术风本馆与男士馆相连',
    related: [{ id: small.id, kind: 'within' }, { id: '05KVG', kind: 'contains', membershipKind: 'facility_member' }],
  };
  const mens = {
    id: '05KVG', name: "伊势丹新宿Men's馆", kind: 'facility', regionCode: '13', adminNodeId: ward.id, nameSurfaceVersion: 1,
    type: '老字号与都市百货商场', materialTypeId: 'in.complex-amenities.mall-building.department-store',
    typePathIds: ['layer:IN', 'in.complex-amenities', 'in.complex-amenities.mall-building', 'in.complex-amenities.mall-building.department-store'],
    summary: '专攻男士服饰与生活嗜好品的独栋百货别馆',
    related: [{ id: isetan.id, kind: 'within', membershipKind: 'facility_member' }, { id: '05KVL', kind: 'contains', membershipKind: 'facility_member' }],
  };
  const snowPeak = {
    id: '05KVL', name: 'Snow Peak 伊势丹新宿', kind: 'poi', regionCode: '13', adminNodeId: ward.id, nameSurfaceVersion: 1,
    type: '登山露营与钓具专门店', materialTypeId: 'in.specialty.outdoor-sports-music.camping-fishing',
    typePathIds: ['layer:IN', 'in.specialty', 'in.specialty.outdoor-sports-music', 'in.specialty.outdoor-sports-music.camping-fishing'],
    summary: '百货男装馆六层的户外品牌直营专柜',
    related: [{ id: mens.id, kind: 'within', membershipKind: 'facility_member' }],
  };
  // Pure-reserve building: 0 official children in base table, all 4 children in reserve table
  const adhoc = {
    id: '05L50', name: 'ADHOC新宿', kind: 'facility', regionCode: '13', adminNodeId: ward.id, nameSurfaceVersion: 1,
    type: '繁华街商业杂居大楼', materialTypeId: 'in.complex-amenities.mall-building.zakkyo-biru',
    typePathIds: ['layer:IN', 'in.complex-amenities', 'in.complex-amenities.mall-building', 'in.complex-amenities.mall-building.zakkyo-biru'],
    summary: '新宿三丁目靖国通沿线的多层商业娱乐大楼',
    related: [{ id: small.id, kind: 'within' }],
  };

  const reserveTenants = Array.from({ length: 16 }, (_, idx) => {
    const id = '06' + String(100 + idx);
    const isCafe = idx === 0;
    return {
      id,
      name: isCafe ? 'カフェリジーグ' : `男馆储备专柜${idx}`,
      kind: 'poi',
      regionCode: '13',
      adminNodeId: ward.id,
      nameSurfaceVersion: 1,
      type: isCafe ? '社区精品与自家烘焙咖啡馆' : '大众连锁休闲服饰卖场',
      materialTypeId: isCafe ? 'in.dining.cafe-sweets.specialty-coffee' : 'in.specialty.fashion-beauty.casual-apparel',
      typePathIds: isCafe
        ? ['layer:IN', 'in.dining', 'in.dining.cafe-sweets', 'in.dining.cafe-sweets.specialty-coffee']
        : ['layer:IN', 'in.specialty', 'in.specialty.fashion-beauty', 'in.specialty.fashion-beauty.casual-apparel'],
      related: [{ id: mens.id, kind: 'within', membershipKind: 'facility_member' }],
    };
  });
  const adhocReserveTenants = Array.from({ length: 4 }, (_, idx) => ({
    id: '06' + String(200 + idx),
    name: `ADHOC储备店${idx + 1}`,
    kind: 'poi',
    regionCode: '13',
    adminNodeId: ward.id,
    nameSurfaceVersion: 1,
    type: '大众食堂与街角定食屋',
    materialTypeId: 'in.dining.teishoku-fast.teishoku',
    typePathIds: ['layer:IN', 'in.dining', 'in.dining.teishoku-fast', 'in.dining.teishoku-fast.teishoku'],
    related: [{ id: adhoc.id, kind: 'within', membershipKind: 'facility_member' }],
  }));

  const baseRows = [large, smallPeer, small, isetan, mens, snowPeak, adhoc];
  const resRows = [...reserveTenants, ...adhocReserveTenants];
  const toSpan = (id, lane) => { const n = Number.parseInt(id, 36); return [n, n, 0, lane]; };
  const spans = [...baseRows.map(r => toSpan(r.id, 0)), ...resRows.map(r => toSpan(r.id, 1))].sort((a, b) => a[0] - b[0]);

  async function buildEnv(withReserve) {
    const baseTable = { path: 'official/13104.json', districtCode: '13104', reserve: false, regionCodes: ['13'], adminNodeIds: [ward.id], adminCounts: { [ward.id]: 1 }, count: baseRows.length, jsonBytes: 4000 };
    const resTable = { path: 'reserve/13104.json', districtCode: '13104', reserve: true, regionCodes: ['13'], adminNodeIds: [ward.id], adminCounts: { [ward.id]: 0 }, count: resRows.length, jsonBytes: 8000 };
    const manifests = [
      {
        id: 'metro', regionCodes: ['13'],
        nationalManifestFragment: {
          adminNodes: [ward],
          runtimeSource: { kind: 'overture' },
          regions: [{ code: '13', name: '东京都' }],
          canonicalPlaces: {
            nameSurfaceVersion: 1,
            placeTables: [baseTable],
            placeLocatorPath: 'locator.json',
            placeActivationPath: 'vocab.json',
          },
        },
      },
      ...(withReserve ? [{
        id: 'metro-reserve', regionCodes: ['13'],
        nationalManifestFragment: {
          canonicalPlaces: { placeTables: [resTable] },
        },
      }] : []),
    ];
    const index = composeRegionIndex({
      nationalManifest: { defaultView: 'metro', adminNodes: [ward] },
      availableRegions: [{ code: '13', name: '东京都' }],
      regionPackageIds: { 13: 'metro' },
    }, { schemaVersion: 2, manifests });
    const payloads = {
      'data/national/manifest.json': index,
      'data/national/official/13104.json': { rows: baseRows },
      'data/national/reserve/13104.json': { rows: resRows },
      'data/national/locator.json': { districts: ['13104'], spans },
      'data/national/vocab.json': {
        rows: [mens, adhoc].map(r => ({ id: r.id, name: r.name, lookupTerms: [r.name], adminNodeId: ward.id, regionCode: '13', kind: r.kind, nameSurfaceVersion: 1 })),
      },
    };
    const fetcher = async input => {
      const url = new URL(typeof input === 'object' && 'url' in input ? input.url : String(input), 'https://test.invalid/');
      const key = url.pathname.replace(/^\//, '');
      if (!payloads[key]) return new Response('not found: ' + key, { status: 404 });
      return Response.json(payloads[key]);
    };
    const data = structuredClone(empty);
    data.adminNodes = [ward];
    const catalog = createCatalog({ baseData: data, baseUrl: 'https://test.invalid/', fetcher, useWorker: false });
    const prepare = await createCanonicalContextPreparer({ data, catalog, index, baseUrl: 'https://test.invalid/', fetcher });
    const engine = createBaselineEngine(data);
    return { prepare, engine, data, catalog };
  }

  const expandCfg = {
    placeExpansion: {
      onlyIntroducedOrFavorite: false,
      members: 'all',
      memberSceneQuotas: false,
      memberPerCategory: 16,
      memberLimit: 60,
      memberSummaries: 30,
      parentEnabled: true,
      parentSummary: true,
      parentPeersEnabled: true,
      parentPeerLimit: 12,
      parentPeerSummaries: 10,
      peers: true,
      containerPeers: true,
      peerLimit: 25,
      peerSummaries: 18,
    },
  };

  // 1) With metro-reserve installed: Men's馆 expands all 17/17 children (1 official + 16 reserve)
  const withRes = await buildEnv(true);
  try {
    const settingsAll = withRes.engine.normalizeSettings(expandCfg);
    const req = await withRes.prepare.prepareRequest(
      [{ is_user: true, mes: "18:30 东京都 新宿区伊势丹新宿Men's馆" }],
      settingsAll,
      { engine: withRes.engine }
    );
    const rendered = renderLivingAreaExpansion(withRes.data, req.livingExpansion, [], { diagnostics: { selected: [] } });
    const inSec = rendered.sections.find(s => s.layer === 'in');
    assert.equal(inSec.eligibleCount, 17, '安装街角储备后 Men\'s馆下辖候选共 17 处');
    assert.equal(inSec.outputCount, 17, '放开每类最多16、总数60且关闭只列有介绍后完整列出全部 17 处下辖');
    assert.match(rendered.directText, /Snow Peak 伊势丹新宿/);
    assert.match(rendered.directText, /カフェリジーグ/);
    assert.match(rendered.directText, /男馆储备专柜1/);

    // Calendar trial focus path also expands all 17 children
    const calTrial = await withRes.prepare.prepareRequest([], settingsAll, {
      engine: withRes.engine, calendarTrial: true, focusPlaceId: mens.id,
    });
    const calOut = renderLivingAreaExpansion(withRes.data, calTrial.livingExpansion, [], { diagnostics: { selected: [] } });
    assert.equal(calOut.sections.find(s => s.layer === 'in').outputCount, 17);

    // Pure-reserve building ADHOC新宿 (0 official children, 4 reserve children) also expands all 4 children
    const adhocReq = await withRes.prepare.prepareRequest(
      [{ is_user: true, mes: '东京都 新宿区 ADHOC新宿' }],
      settingsAll,
      { engine: withRes.engine }
    );
    const adhocOut = renderLivingAreaExpansion(withRes.data, adhocReq.livingExpansion, [], { diagnostics: { selected: [] } });
    assert.equal(adhocOut.sections.find(s => s.layer === 'in').outputCount, 4, '纯街角储备子店的商厦也能识别为容器并展开下辖');

    // Bug 2 check on the exact Shinjuku topology: 所属片区 unintroduced peer renders cleanly as "- 附近片区：新宿站东口站前" without hollow header or "其余片区"
    assert.match(rendered.nearbyText, /### 【伊势丹·末广通一带】（所属片区）\n- 附近片区：新宿站东口站前/);
    assert.doesNotMatch(rendered.nearbyText, /其余片区/);
  } finally {
    withRes.catalog.destroy?.();
    withRes.catalog.clear?.();
  }

  // 2) Without metro-reserve installed: Men's馆 expands only 1/1 official child
  const noRes = await buildEnv(false);
  try {
    const settingsAll = noRes.engine.normalizeSettings(expandCfg);
    const req = await noRes.prepare.prepareRequest(
      [{ is_user: true, mes: "18:30 东京都 新宿区伊势丹新宿Men's馆" }],
      settingsAll,
      { engine: noRes.engine }
    );
    const rendered = renderLivingAreaExpansion(noRes.data, req.livingExpansion, [], { diagnostics: { selected: [] } });
    const inSec = rendered.sections.find(s => s.layer === 'in');
    assert.equal(inSec.eligibleCount, 1);
    assert.equal(inSec.outputCount, 1);
  } finally {
    noRes.catalog.destroy?.();
    noRes.catalog.clear?.();
  }
});

test('Round 56：附近片区／附近区域无带介绍项时直接单行列出，有带介绍项时才缩进其余片区／其余区域；输入缓冲期内不提前压低附介绍框', () => {
  // Mixed introduced + unintroduced in sample graph (秋叶原·万世桥 has introduced peers + unintroduced 马喰町·横山町)
  const gpMixed = sampleExpansionLivingOutput({
    placeExpansion: {
      onlyIntroducedOrFavorite: false,
      grandparentEnabled: true,
      grandparentSummary: true,
      grandparentPeersEnabled: true,
      grandparentPeerLimit: 12,
      grandparentPeerSummaries: 2,
    },
  }, 'grandparent');
  const gpSnap = extractExpansionScopeSnippet(gpMixed, 'grandparent', {
    placeExpansion: {
      onlyIntroducedOrFavorite: false,
      grandparentEnabled: true,
      grandparentSummary: true,
      grandparentPeersEnabled: true,
      grandparentPeerLimit: 12,
      grandparentPeerSummaries: 2,
    },
  });
  assert.match(gpSnap.text, /- 附近区域：\n  - /);
  assert.match(gpSnap.text, /\n  - 其余区域：/, '有带介绍的附近区域在上方时，未带介绍项归入「其余区域」');
  assert.doesNotMatch(gpSnap.text, /其余大圈/, '上级区域（非周边大圈）的余项不再误标为其余大圈');

  // Zero summaries allowed (grandparentPeerSummaries = 0): no introduced items precede it -> direct single-line "- 附近区域：..."
  const gpNoIntro = sampleExpansionLivingOutput({
    placeExpansion: {
      onlyIntroducedOrFavorite: false,
      grandparentEnabled: true,
      grandparentSummary: true,
      grandparentPeersEnabled: true,
      grandparentPeerLimit: 4,
      grandparentPeerSummaries: 0,
    },
  }, 'grandparent');
  const gpNoIntroSnap = extractExpansionScopeSnippet(gpNoIntro, 'grandparent', {
    placeExpansion: {
      onlyIntroducedOrFavorite: false,
      grandparentEnabled: true,
      grandparentSummary: true,
      grandparentPeersEnabled: true,
      grandparentPeerLimit: 4,
      grandparentPeerSummaries: 0,
    },
  });
  assert.match(gpNoIntroSnap.text, /- 附近区域：[^\n]+/, '0条附介绍时直接同行输出「- 附近区域：甲、乙」，不留空白父标题也不缩进其余区域');
  assert.doesNotMatch(gpNoIntroSnap.text, /其余区域|其余大圈/);

  // syncExpansionCount typing (commit=false) vs committed (commit=true)
  const limitInput = { dataset: { placeExpansion: 'peerLimit' }, value: '1' };
  const summaryInput = { dataset: { placeExpansion: 'peerSummaries' }, value: '18', max: '25' };
  const fakeContent = {
    querySelector(sel) {
      if (sel.includes('"peerLimit"')) return limitInput;
      if (sel.includes('"peerSummaries"')) return summaryInput;
      return null;
    },
  };
  syncExpansionCount(limitInput, fakeContent, { peerLimit: 25, peerSummaries: 18 }, false);
  assert.equal(summaryInput.value, '18', '敲入两位数第一位「1」（准备输入16）时，缓冲期内不提前把附介绍 18 压成 1');

  limitInput.value = '16';
  syncExpansionCount(limitInput, fakeContent, { peerLimit: 25, peerSummaries: 18 }, true);
  assert.equal(summaryInput.max, '16');
  assert.equal(summaryInput.value, '16', '缓冲结束提交 16 时，附介绍上限与值平滑收敛到 16');

  // syncExpansionCardDom updates badge & disabled state in place
  const badge = { textContent: '' };
  const memberLimitNode = { disabled: false, closest: () => null };
  const cardMock = {
    querySelector(sel) {
      if (sel.includes('.lj-fold-badge')) return badge;
      if (sel === '[data-place-expansion="memberLimit"]') return memberLimitNode;
      return null;
    },
  };
  syncExpansionCardDom(cardMock, { placeExpansion: { peers: true, peerLimit: 20, members: 'off', memberLimit: 30 } });
  assert.equal(badge.textContent, '附近 20·下辖 0');
  assert.equal(memberLimitNode.disabled, true);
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

test('103项受保护只读文件与Round 52基线SHA-256逐字节零改动且6项制作台闭合文件未触碰', async () => {
  const baseline = JSON.parse(await readFile(path.join(REPO_ROOT, 'docs/轮次交接/assets/round52/只读文件SHA256.json'), 'utf8'));
  const fixedEntries = Object.entries(baseline.fixedFiles || {}).filter(
    ([relPath]) => relPath !== 'data/【Living Japan】世界书_自带时间地点栏和展开宏位置.json'
  );
  assert.equal(fixedEntries.length, 3);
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
  assert.equal(fixedEntries.length + boardFiles.length, 103);

  // Object IDs captured directly from Round 52 also work in shallow clones with no historical commits.
  const pinned = {
    'data/boards':'c824a548a91ea9b07c8910ddea4d80fa3cab59db',
    'src/workbench-picker.js':'881979d5002b278e64d2cdd692ec85eb54179745',
    'src/workbench-protocol.js':'7ebb9380f8f9f88684430444ea547d645b57274e',
    'src/workbench-zip.js':'e979017a0f4b7db9b9fd11276b1f240736e59763',
    'ui/workbench.css':'72f1c724dfe90e9ba2e18945ec39bc9d871f82d6',
  };
  for (const [name,id] of Object.entries(pinned)) {
    assert.equal(execFileSync('git',['rev-parse','HEAD:'+name],{cwd:REPO_ROOT,encoding:'utf8'}).trim(),id,name);
  }

  const protectedDiff = execFileSync(
    'git',
    [
      'diff', '--name-only', 'HEAD', '--',
      'data/boards', 'src/boards.js',
      'src/related-place-selection.js', 'src/peer-place-selection.js',
      'ui/workbench.css',
      'src/workbench-protocol.js', 'src/workbench-zip.js', 'src/workbench-picker.js',
    ],
    { cwd: REPO_ROOT, encoding: 'utf8' }
  ).trim();
  assert.equal(protectedDiff, '', `受保护或闭合制作台文件发生改动:\n${protectedDiff}`);

  // Section 12(三)(1) 特批：制作台仅打通共享多渠道副接口预设池（authorWorkbench），打包与协议导出保持不变
  const copilotMod = await import('../src/workbench-copilot.js');
  assert.equal(typeof copilotMod.listCopilotConnectionProfiles, 'function');
  assert.equal(typeof copilotMod.sendIndependentCopilotRequest, 'function');
  const poolCheck = copilotMod.listCopilotConnectionProfiles(
    { mainApi: 'openai', chatCompletionSettings: {} },
    {
      subApiPresets: [{ id: 'custom_wb', name: '制作台直连', url: 'https://api.example.com/v1', model: 'deepseek-chat' }],
      subApiBindings: { authorWorkbench: 'custom:custom_wb' },
    }
  );
  assert.equal(poolCheck.defaultProfileId, 'custom:custom_wb');
  assert.ok(poolCheck.profiles.some(p => p.id === 'custom:custom_wb'));
});
