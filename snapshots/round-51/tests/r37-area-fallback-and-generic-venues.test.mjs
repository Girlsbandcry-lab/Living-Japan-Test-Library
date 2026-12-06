import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import { extractLivingAreaStems, compareAreaStemCandidates } from '../src/living-area-stems.js';
import { detectGenericVenueIntents, boostedCategorySetFromIntents } from '../src/generic-venue-intents.js';
import { selectPeerPlaces } from '../src/peer-place-selection.js';
import { createLivingAreaExpansion } from '../src/living-area-expansion.js';
import { createBaselineEngine } from '../src/baseline.js';

const emptyRuntime = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url), 'utf8'));

test('boards.js 保持只读零改动红线', async () => {
  const bytes = await readFile(new URL('../src/boards.js', import.meta.url));
  assert.equal(bytes.byteLength, 15002);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), '692cd2c76a688dd5af1de3c583a15ba87873b58a73914b1a9a36da198fc9fc6d');
});

test('生活带与车站词干提取：保留核心街区名，过滤纯方位与口侧泛词', () => {
  assert.deepEqual(
    extractLivingAreaStems({ id: '0BL0X', name: '元住吉一带', kind: 'life_area', livingAreaRole: 'large' }),
    [{ term: '元住吉', kind: 'belt_single' }],
  );
  assert.deepEqual(
    extractLivingAreaStems({ id: '07DF2', name: '下北泽站商圈', kind: 'life_area', livingAreaRole: 'small' }),
    [{ term: '下北泽', kind: 'belt_single' }],
  );
  assert.deepEqual(
    extractLivingAreaStems({ id: '042QL', name: '神保町·御茶之水', kind: 'life_area', livingAreaRole: 'large' }),
    [{ term: '神保町', kind: 'belt_segment' }, { term: '御茶之水', kind: 'belt_segment' }],
  );
  assert.deepEqual(
    extractLivingAreaStems({ id: '08N0D', name: '池袋站', kind: 'station' }),
    [{ term: '池袋', kind: 'station_stem' }],
  );
  assert.deepEqual(
    extractLivingAreaStems({ id: '0BL62', name: '元住吉站东口周边', kind: 'life_area', livingAreaRole: 'small' }),
    [],
  );
  assert.deepEqual(
    extractLivingAreaStems({ id: '08LX8', name: '池袋东口', kind: 'life_area', livingAreaRole: 'large' }),
    [],
  );
  const cands = [
    { item: { id: '0BL0Y', kind: 'station' }, stemKind: 'station_stem', hasProse: true, isStarred: false },
    { item: { id: '0BL0X', kind: 'life_area', livingAreaRole: 'large' }, stemKind: 'belt_single', hasProse: false, isStarred: false },
  ];
  cands.sort(compareAreaStemCandidates);
  assert.equal(cands[0].item.id, '0BL0X');
});

test('泛称场所识别：最长跨度优先、否定前缀排除、一户建住宅街不误触室内一户建', () => {
  const hits1 = detectGenericVenueIntents([
    { text: '地点：神奈川县川崎市中原区元住吉一户建·一楼起居室\n晚饭想去附近的拉面店，顺便找家钱汤泡澡。' },
  ]);
  assert.deepEqual(
    hits1.map(h => h.categoryId),
    [
      'in.culture-leisure.sports-onsen.sento',
      'in.dining.noodles.ramen',
      'in.living-work.housing-interior.ikkodate',
    ],
  );

  const hits2 = detectGenericVenueIntents([{ text: '在神保町的古书店淘旧书' }]);
  assert.deepEqual(hits2.map(h => h.categoryId), ['in.specialty.books-craft-music.koshobou']);

  const hits3 = detectGenericVenueIntents([{ text: '沿着安静的一户建住宅街散步' }]);
  assert.deepEqual(hits3.map(h => h.categoryId), ['ex.residential-district.detached-yamanote.suburban-ikkodate']);

  const hits4 = detectGenericVenueIntents([{ text: '今天不去居酒屋，直接回单身公寓休息' }]);
  assert.deepEqual(hits4.map(h => h.categoryId), ['in.living-work.housing-interior.mansion']);
});

test('周边抽选相对提权：严格遵守单类配额上限、总名额上限及成人分类零配额门禁', () => {
  const rows = [
    { id: 'c1', name: 'Cafe A', summary: '精品手冲', materialTypeId: 'in.dining.cafe-sweets.boutique-cafe' },
    { id: 'c2', name: 'Cafe B', summary: '街角烘焙', materialTypeId: 'in.dining.cafe-sweets.boutique-cafe' },
    { id: 'b1', name: 'Bakery A', summary: '牛角可颂', materialTypeId: 'in.dining.cafe-sweets.bakery' },
    { id: 'r1', name: 'Ramen 1', summary: '豚骨拉面', materialTypeId: 'in.dining.noodles.ramen' },
    { id: 'r2', name: 'Ramen 2', summary: '酱油拉面', materialTypeId: 'in.dining.noodles.ramen' },
    { id: 'r3', name: 'Ramen 3', summary: '味噌拉面', materialTypeId: 'in.dining.noodles.ramen' },
    { id: 'a1', name: 'Love Hotel X', summary: '成人旅馆', materialTypeId: 'in.adult.love-hotel.urban-love-hotel' },
  ];
  const boosted = boostedCategorySetFromIntents(detectGenericVenueIntents([{ text: '想去拉面店或者情侣酒店' }]));
  const selected = selectPeerPlaces(rows, {
    quotas: {
      'in.dining.cafe-sweets.boutique-cafe': 2,
      'in.dining.cafe-sweets.bakery': 2,
      'in.dining.noodles.ramen': 2,
      'in.adult.love-hotel.urban-love-hotel': 0,
    },
    totalLimit: 3,
    boostedCategories: boosted,
    random: () => 0.1,
  });
  const pickedIds = selected.rows.map(r => r.id);
  assert.equal(pickedIds.length, 3);
  const ramenPicked = pickedIds.filter(id => id.startsWith('r'));
  assert.equal(ramenPicked.length, 2);
  assert.ok(!pickedIds.includes('a1'));
});

test('大生活带在 members=all 时向下穿透一层小生活带抽选商店街与代表好店，members=areas 时不穿透', () => {
  const adminNodes = {
    '0BJXM': { id: '0BJXM', name: '中原区', kind: 'ward', parentId: '14130', adminPath: ['14000', '14130'], regionCode: '14' },
  };
  const canonicalRows = {
    '0BL0X': {
      id: '0BL0X', name: '元住吉一带', kind: 'life_area', livingAreaRole: 'large', adminNodeId: '0BJXM', regionCode: '14', nameSurfaceVersion: 1, canonicalPlace: true,
      related: [{ id: '0BL62', kind: 'contains' }, { id: '0BLF4', kind: 'contains' }],
    },
    '0BL62': {
      id: '0BL62', name: '元住吉站东口周边', summary: '东口餐饮街区', kind: 'life_area', livingAreaRole: 'small', adminNodeId: '0BJXM', regionCode: '14', nameSurfaceVersion: 1, canonicalPlace: true,
      related: [{ id: '0BL0X', kind: 'within' }, { id: '0BL6D', kind: 'contains' }, { id: 'S0001', kind: 'contains' }],
    },
    '0BLF4': {
      id: '0BLF4', name: '元住吉站西口周边', summary: '西口商店街区', kind: 'life_area', livingAreaRole: 'small', adminNodeId: '0BJXM', regionCode: '14', nameSurfaceVersion: 1, canonicalPlace: true,
      related: [{ id: '0BL0X', kind: 'within' }, { id: '0BLF5', kind: 'contains' }, { id: 'S0002', kind: 'contains' }],
    },
    '0BL6D': {
      id: '0BL6D', name: '元住吉奥兹通商店街', summary: '东口绿野仙踪主题商店街', kind: 'street', adminNodeId: '0BJXM', regionCode: '14', nameSurfaceVersion: 1, canonicalPlace: true,
      materialTypeId: 'ex.commercial-street.arcade-shotengai.local-shotengai',
      related: [{ id: '0BL62', kind: 'within' }],
    },
    '0BLF5': {
      id: '0BLF5', name: '元住吉不来梅通商店街', summary: '西口德国音乐家雕像商店街', kind: 'street', adminNodeId: '0BJXM', regionCode: '14', nameSurfaceVersion: 1, canonicalPlace: true,
      materialTypeId: 'ex.commercial-street.arcade-shotengai.local-shotengai',
      related: [{ id: '0BLF4', kind: 'within' }],
    },
    'S0001': {
      id: 'S0001', name: '徳岛NOODLE ぱどる', summary: '元住吉德岛风味拉面名店', kind: 'poi', adminNodeId: '0BJXM', regionCode: '14', nameSurfaceVersion: 1, canonicalPlace: true,
      materialTypeId: 'in.dining.noodles.ramen',
      related: [{ id: '0BL62', kind: 'within' }],
    },
    'S0002': {
      id: 'S0002', name: 'ゆうき亭', summary: '元住吉温情家常洋食屋', kind: 'poi', adminNodeId: '0BJXM', regionCode: '14', nameSurfaceVersion: 1, canonicalPlace: true,
      materialTypeId: 'in.dining.world-cuisine.yoshoku',
      related: [{ id: '0BLF4', kind: 'within' }],
    },
  };
  const data = {
    ...structuredClone(emptyRuntime),
    adminNodes: Object.values(adminNodes),
    canonicalPlaceContexts: { rows: canonicalRows, adminNodes },
  };
  const engine = createBaselineEngine(data);

  const expAll = createLivingAreaExpansion(
    data,
    ['0BL0X'],
    engine.normalizeSettings({ favoritePlaceIds: ['S0001', 'S0002'], placeExpansion: { members: 'all', memberLimit: 12, memberPerCategory: 3 } }),
  );
  const memberIdsAll = expAll.sections.filter(s => s.layer === 'in').flatMap(s => s.selectedIds);
  assert.ok(memberIdsAll.includes('S0001'));
  assert.ok(memberIdsAll.includes('S0002'));
  assert.ok(memberIdsAll.includes('0BL6D') || memberIdsAll.includes('0BLF5'));

  const expAreasOnly = createLivingAreaExpansion(
    data,
    ['0BL0X'],
    engine.normalizeSettings({ favoritePlaceIds: ['S0001', 'S0002'], placeExpansion: { members: 'areas', memberLimit: 12, memberPerCategory: 3 } }),
  );
  const memberIdsAreas = expAreasOnly.sections.filter(s => s.layer === 'in').flatMap(s => s.selectedIds);
  assert.deepEqual(memberIdsAreas.sort(), ['0BL62', '0BLF4']);
  assert.ok(!memberIdsAreas.includes('S0001'));
});

test('引擎集成：裸地名落点上级片区 + 一户建通用词条按时段兜底 + 自建子点位/具体站名/连锁分店同层优先', () => {
  const runtime = structuredClone(emptyRuntime);
  const adminNodesMap = {
    '13000': { id: '13000', name: '东京都', kind: 'prefecture', regionCode: '13', adminPath: [] },
    '0481I': { id: '0481I', name: '中央区', kind: 'ward', parentId: '13000', regionCode: '13', adminPath: ['13000'] },
    '14000': { id: '14000', name: '神奈川县', kind: 'prefecture', regionCode: '14', adminPath: [] },
    '14130': { id: '14130', name: '川崎市', kind: 'city', parentId: '14000', regionCode: '14', adminPath: ['14000'] },
    '0BJXM': { id: '0BJXM', name: '中原区', kind: 'ward', parentId: '14130', regionCode: '14', adminPath: ['14000', '14130'] },
  };
  runtime.adminNodes = Object.values(adminNodesMap);
  const candidates = [
    {
      id: '0BL0X', name: '元住吉一带', kind: 'life_area', livingAreaRole: 'large', adminNodeId: '0BJXM', regionCode: '14', nameSurfaceVersion: 1, canonicalPlace: true,
      typePathIds: ['layer:EX', 'ex.living-belt', 'ex.living-belt.large-belt', 'ex.living-belt.large-belt.station-core-belt'],
      related: [{ id: '0BL62', kind: 'contains' }],
    },
    {
      id: '0BL62', name: '元住吉站东口周边', kind: 'life_area', livingAreaRole: 'small', adminNodeId: '0BJXM', regionCode: '14', nameSurfaceVersion: 1, canonicalPlace: true,
      related: [{ id: '0BL0X', kind: 'within' }, { id: '#ZZZZZ', kind: 'contains' }, { id: '0BL0Y', kind: 'contains' }, { id: 'L0001', kind: 'contains' }],
    },
    {
      id: '0BL0Y', name: '元住吉站', kind: 'station', adminNodeId: '0BJXM', regionCode: '14', nameSurfaceVersion: 1, canonicalPlace: true,
      materialTypeId: 'in.transport.rail-station.elevated-commuter',
      typePathIds: ['layer:IN', 'in.transport', 'in.transport.rail-station', 'in.transport.rail-station.elevated-commuter'],
      related: [{ id: '0BL62', kind: 'within' }],
    },
    {
      id: '#ZZZZZ', name: '东仪宅', searchAliases: ['东仪家'], kind: 'poi', userCreated: true, adminNodeId: '0BJXM', regionCode: '14', nameSurfaceVersion: 1, canonicalPlace: true,
      materialTypeId: 'in.living-work.housing-interior.ikkodate',
      typePathIds: ['layer:IN', 'in.living-work', 'in.living-work.housing-interior', 'in.living-work.housing-interior.ikkodate'],
      related: [{ id: '0BL62', kind: 'within' }],
    },
    {
      id: 'L0001', name: '罗森 元住吉东口店', chainBrand: '罗森', kind: 'poi', adminNodeId: '0BJXM', regionCode: '14', nameSurfaceVersion: 1, canonicalPlace: true,
      materialTypeId: 'in.retail.convenience-super.konbini',
      typePathIds: ['layer:IN', 'in.retail', 'in.retail.convenience-super', 'in.retail.convenience-super.konbini'],
      related: [{ id: '0BL62', kind: 'within' }],
    },
  ];
  runtime.canonicalPlaceContexts = {
    rows: Object.fromEntries(candidates.map(r => [r.id, r])),
    adminNodes: adminNodesMap,
  };
  runtime.sharedMaterials = {
    categories: {
      'in.living-work.housing-interior.ikkodate': {
        id: 'in.living-work.housing-interior.ikkodate',
        name: '现代都市三层小户建与郊外庭院一户建',
        layer: 'IN',
        activationKeywords: [],
      },
      'in.transport.rail-station.elevated-commuter': {
        id: 'in.transport.rail-station.elevated-commuter',
        name: 'JR与私铁高架及地面通勤车站',
        layer: 'IN',
        activationKeywords: [],
      },
    },
    regions: {},
    fragments: {
      'ikkodate-base': {
        id: 'ikkodate-base',
        categoryId: 'in.living-work.housing-interior.ikkodate',
        ownBody: true,
        title: '现代都市三层小户建与郊外庭院一户建',
        body: '一户建常设室内结构描写。',
        regionId: '@any',
      },
      'ikkodate-evening': {
        id: 'ikkodate-evening',
        categoryId: 'in.living-work.housing-interior.ikkodate',
        title: '晚间居家与防盗卷帘闭合时段',
        body: '傍晚拉下防盗卷帘、客厅亮起暖光的晚间描写。',
        regionId: '@any',
        conditions: { timeRanges: [{ start: '18:00', end: '23:30' }] },
      },
      'station-base': {
        id: 'station-base',
        categoryId: 'in.transport.rail-station.elevated-commuter',
        ownBody: true,
        title: 'JR与私铁高架及地面通勤车站',
        body: '高架车站站台与检票口描写。',
        regionId: '@any',
      },
    },
  };
  const engine = createBaselineEngine(runtime);

  // 1) Bare '元住吉一户建·一楼起居室' -> matches enclosing '0BL0X 元住吉一带' + injects both ikkodate base & 18:20 evening fragments!
  const msgBare = [{
    is_user: false,
    mes: '<top_blueprint>地点：神奈川县川崎市中原区元住吉一户建·一楼起居室\n天气：晴朗\ntime:2024.06.11.星期二☆17:40-18:20</top_blueprint>',
  }];
  const entriesBare = engine.collectChannelEntries(msgBare, 'EX', 4, 'preview', {});
  const matchBare = engine.resolveCanonicalPlaceMatchDetailed(entriesBare, candidates, { date: { year: 2024, month: 6, day: 11 }, time: { hour: 18, minute: 20 } }, { adminNodes: adminNodesMap });
  assert.deepEqual(matchBare.directPlaceIds, ['0BL0X']);
  assert.equal(matchBare.matches[0].derivedAreaFallback, true);

  const runBare = engine.runEngine(msgBare, {}, {
    requestType: 'preview',
    directPlaceIds: ['0BL0X'],
    placeMatchDiagnostics: matchBare,
  });
  assert.ok(runBare.prompt.includes('一户建常设室内结构描写。'), runBare.prompt);
  assert.ok(runBare.prompt.includes('傍晚拉下防盗卷帘、客厅亮起暖光的晚间描写。'), runBare.prompt);

  // 2) User's concrete child POI '#ZZZZZ 东仪宅' ('东仪家') strictly outranks derivedAreaFallback '元住吉' on same floor!
  const msgHome = [{
    is_user: false,
    mes: '<top_blueprint>地点：神奈川县川崎市中原区元住吉·东仪家·一楼起居室\n天气：晴朗\ntime:2024.06.11 18:20</top_blueprint>',
  }];
  const entriesHome = engine.collectChannelEntries(msgHome, 'EX', 4, 'preview', {});
  const matchHome = engine.resolveCanonicalPlaceMatchDetailed(entriesHome, candidates, null, { adminNodes: adminNodesMap });
  assert.deepEqual(matchHome.directPlaceIds, ['#ZZZZZ']);
  assert.ok(!matchHome.matches[0].derivedAreaFallback);

  // 2b) Trailing parenthetical address '在东仪家（神奈川县川崎市中原区元住吉）' also keeps concrete child '#ZZZZZ'!
  const msgHomeParen = [{
    is_user: false,
    mes: '<top_blueprint>地点：东仪家（神奈川县川崎市中原区元住吉）\n天气：晴朗\ntime:2024.06.11 18:20</top_blueprint>',
  }];
  const entriesHomeParen = engine.collectChannelEntries(msgHomeParen, 'EX', 4, 'preview', {});
  const matchHomeParen = engine.resolveCanonicalPlaceMatchDetailed(entriesHomeParen, candidates, null, { adminNodes: adminNodesMap });
  assert.deepEqual(matchHomeParen.directPlaceIds, ['#ZZZZZ']);

  // 3) Full station name '元住吉站' strictly matches '0BL0Y 元住吉站', NOT '0BL0X 元住吉一带'!
  const msgStation = [{
    is_user: false,
    mes: '<top_blueprint>地点：神奈川县川崎市中原区元住吉站\n天气：晴朗\ntime:2024.06.11 18:20</top_blueprint>',
  }];
  const entriesStation = engine.collectChannelEntries(msgStation, 'EX', 4, 'preview', {});
  const matchStation = engine.resolveCanonicalPlaceMatchDetailed(entriesStation, candidates, null, { adminNodes: adminNodesMap });
  assert.deepEqual(matchStation.directPlaceIds, ['0BL0Y']);
  assert.ok(!matchStation.matches[0].derivedAreaFallback);

  // 4) Cascaded chain '元住吉的罗森' strictly matches 'L0001 罗森 元住吉东口店', NOT '0BL0X 元住吉一带'!
  const msgChain = [{
    is_user: false,
    mes: '<top_blueprint>地点：神奈川县川崎市中原区元住吉的罗森\n天气：晴朗\ntime:2024.06.11 18:20</top_blueprint>',
  }];
  const entriesChain = engine.collectChannelEntries(msgChain, 'EX', 4, 'preview', {});
  const matchChain = engine.resolveCanonicalPlaceMatchDetailed(entriesChain, candidates, null, { adminNodes: adminNodesMap });
  assert.deepEqual(matchChain.directPlaceIds, ['L0001']);

  // 5) Station matched ONLY via derivedAreaFallback ('银座' -> '银座站') marks areaFallbackOnly so indoor rail concourse prose doesn't bleed into gallery scene
  const ginzaCandidates = [
    {
      id: '048BJ', name: '银座站', kind: 'station', adminNodeId: '0481I', regionCode: '13', nameSurfaceVersion: 1, canonicalPlace: true,
      materialTypeId: 'in.transport.rail-station.elevated-commuter',
      typePathIds: ['layer:IN', 'in.transport', 'in.transport.rail-station', 'in.transport.rail-station.elevated-commuter'],
      related: [],
    },
  ];
  const ginzaAdmins = { '0481I': { id: '0481I', name: '中央区', kind: 'ward', regionCode: '13', adminPath: [] } };
  runtime.canonicalPlaceContexts.rows['048BJ'] = ginzaCandidates[0];
  runtime.canonicalPlaceContexts.adminNodes['0481I'] = ginzaAdmins['0481I'];
  const msgGinza = [{ is_user: false, mes: '<top_blueprint>地点：东京都中央区银座的一户建\n天气：晴朗\ntime:2024.06.11 15:00</top_blueprint>' }];
  const entriesGinza = engine.collectChannelEntries(msgGinza, 'EX', 4, 'preview', {});
  const matchGinza = engine.resolveCanonicalPlaceMatchDetailed(entriesGinza, ginzaCandidates, null, { adminNodes: adminNodesMap });
  assert.deepEqual(matchGinza.directPlaceIds, ['048BJ']);
  assert.equal(matchGinza.matches[0].derivedAreaFallback, true);
  const runGinza = engine.runEngine(msgGinza, {}, {
    requestType: 'preview',
    directPlaceIds: ['048BJ'],
    placeMatchDiagnostics: matchGinza,
  });
  assert.ok(!runGinza.prompt.includes('高架车站站台与检票口描写。'), 'station areaFallbackOnly must suppress station interior place_type body');
  assert.ok(runGinza.prompt.includes('一户建常设室内结构描写。'));
});

import { createSession } from '../src/session.js';
import { addUserDataToData } from '../src/baseline.js';

test('个人自建点位删除闭环：全残留清理、下属点位自动上移归属、拒绝误删内置点位、UI 双入口与即时重绘', async () => {
  const baseData = structuredClone(emptyRuntime);
  baseData.adminNodes = [
    { id: '14000', name: '神奈川县', kind: 'prefecture', regionCode: '14', adminPath: [] },
    { id: '0BJXM', name: '中原区', kind: 'ward', parentId: '14000', regionCode: '14', adminPath: ['14000'] },
  ];
  const builtinArea = {
    id: '0BL62', name: '元住吉站东口周边', kind: 'life_area', livingAreaRole: 'small',
    adminNodeId: '0BJXM', adminPath: ['14000', '0BJXM'], regionCode: '14', nameSurfaceVersion: 1, canonicalPlace: true,
  };
  baseData.canonicalPlaceContexts = {
    rows: { '0BL62': builtinArea },
    adminNodes: Object.fromEntries(baseData.adminNodes.map(n => [n.id, n])),
  };

  let state = { revision: 1 };
  const store = {
    read: () => structuredClone(state),
    update: async (fn) => {
      const draft = structuredClone(state);
      const out = (await fn(draft)) || draft;
      out.revision = (state.revision || 0) + 1;
      state = out;
      return structuredClone(state);
    },
  };

  const prepareUserData = Object.assign(
    async (container) => {
      addUserDataToData(baseData, container);
      return true;
    },
    {
      resolveBuiltin: async (id) => id === '0BL62' ? structuredClone(builtinArea) : null,
      resolve: async (id) => {
        if (id === '0BL62') return structuredClone(builtinArea);
        const rec = state.placeEdits?.created?.[id];
        return rec ? { id, ...structuredClone(rec), userCreated: true, canonicalPlace: true } : null;
      },
      browseNode: async (id) => {
        if (id === '0BL62') return { ...structuredClone(builtinArea), parents: ['0BJXM'] };
        const rec = state.placeEdits?.created?.[id];
        return rec ? { id, ...structuredClone(rec), parents: rec.parentId ? [rec.parentId] : [] } : null;
      },
    },
  );

  const engine = createBaselineEngine(baseData);
  engine.withUserData = (container) => createBaselineEngine(addUserDataToData(structuredClone(baseData), container));
  const session = createSession({ engine, store, context: () => ({ chat: [] }), prepareUserData });
  await session.start();

  // 1) Refuse deleting builtin place
  await assert.rejects(() => session.runtime.deletePlaceEdit('0BL62'), /只能删除个人自建点位/);

  // 2) Create '#ZZZZZ 东仪宅' under '0BL62' + child '#ZZZZY 后院仓库' under '#ZZZZZ'
  const draftHome = await session.runtime.readPlaceEdit(null, { isNew: true, parentId: '0BL62' });
  const homeId = draftHome.id;
  await session.runtime.savePlaceEdit(homeId, {
    isNew: true,
    fields: {
      name: '东仪宅',
      searchAliases: ['东仪家'],
      typeId: 'in.living-work.housing-interior.ikkodate',
      type: '现代都市三层小户建与郊外庭院一户建',
      parentId: '0BL62',
      coordinates: { x: 500, y: 500, longitude: 139.65, latitude: 35.56 },
      summary: '东仪一家居住的双层一户建',
    },
    bindings: [{ categoryId: 'in.living-work.housing-interior.ikkodate', enabled: true }],
    bodies: { [draftHome.bodyVariants[0].slotKey]: '一楼为公共起居餐厨，二楼为各人卧室。' },
  });
  await session.runtime.savePlaceExclusiveEntries(homeId, [
    { id: 'room-a', title: '二楼·仁菜的房间', activationKeywords: ['仁菜的房间'], conditions: {}, body: '贴满摇滚海报的二楼东侧房间。' },
  ]);
  await store.update(d => {
    d.livingJapanSettings ||= {};
    d.livingJapanSettings.favoritePlaceIds = [homeId];
    d.livingJapanSettings.hiddenPlaceIds = [homeId];
    d.livingJapanSettings.placeSwitches = { [homeId]: false };
  });

  const draftShed = await session.runtime.readPlaceEdit(null, { isNew: true, parentId: homeId });
  const shedId = draftShed.id;
  await session.runtime.savePlaceEdit(shedId, {
    isNew: true,
    fields: {
      name: '后院小仓库',
      typeId: 'in.living-work.housing-interior.ikkodate',
      type: '现代都市三层小户建与郊外庭院一户建',
      parentId: homeId,
      coordinates: { x: 501, y: 501, longitude: 139.65, latitude: 35.56 },
    },
  });

  assert.ok(state.placeEdits?.created?.[homeId]);
  assert.ok(state.placeBodyOverrides?.[homeId]);
  assert.equal(state.placeExclusiveEntries?.[homeId]?.length, 1);
  assert.equal(state.placeEdits?.created?.[shedId]?.parentId, homeId);

  // 3) Delete '#ZZZZZ 东仪宅' and verify 100% clean scrub + child '#ZZZZY' re-parented up to '0BL62'
  const delRes = await session.runtime.deletePlaceEdit(homeId);
  assert.equal(delRes.removed, true);
  assert.equal(delRes.reparentedCount, 1);
  assert.equal(delRes.parentId, '0BL62');

  const after = store.read();
  assert.equal(after.placeEdits?.created?.[homeId], undefined);
  assert.equal(after.personalPlaces?.[homeId], undefined);
  assert.equal(after.placeBodyOverrides?.[homeId], undefined);
  assert.equal(after.placeExclusiveEntries?.[homeId], undefined);
  assert.equal(after.materialLibrary?.places?.[homeId], undefined);
  assert.ok(!Object.values(after.materialLibrary?.bindings || {}).some(b => b.entityId === homeId));
  assert.ok(!(after.livingJapanSettings?.favoritePlaceIds || []).includes(homeId));
  assert.ok(!(after.livingJapanSettings?.hiddenPlaceIds || []).includes(homeId));
  assert.equal(after.livingJapanSettings?.placeSwitches?.[homeId], undefined);
  assert.equal(after.placeEdits?.created?.[shedId]?.parentId, '0BL62');

  // 4) UI source checks: both editor & browse have delete buttons, simple mode hides browse-delete, exclusive modal triggers immediate render
  const [peJs, brJs, rtCss] = await Promise.all([
    readFile(new URL('../ui/place-editor.js', import.meta.url), 'utf8'),
    readFile(new URL('../ui/browse.js', import.meta.url), 'utf8'),
    readFile(new URL('../ui/runtime.css', import.meta.url), 'utf8'),
  ]);
  assert.match(peJs, /data-place-edit="delete-place"/);
  assert.match(peJs, /handlePlaceExclusiveAction[\s\S]{0,220}if \(current\(\) === d\) render\(\)/);
  assert.match(brJs, /browse-delete/);
  assert.match(rtCss, /\[data-action="browse-delete"\]/);
});
