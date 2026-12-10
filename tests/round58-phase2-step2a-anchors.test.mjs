import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runLayoutCheck, systemBrowser } from './helpers/browser-layouts.mjs';

import { createBaselineEngine } from '../src/baseline.js';
import { createBoardCatalog } from '../src/board-catalog.js';
import { ANCHOR_ENTRY_COMMENT, parseAnchorWorldbookText, readActiveCastCharacters } from '../src/cast-character-reader.js';
import {
  cleanInjectedEntriesFromBoundCharacterBook,
  companionWorldbookTitle,
  injectCompanionEntriesIntoBoundCharacterBook,
} from '../src/companion-worldbook.js';
import {
  LOCKED_ANCHOR_HOP1_PROMPT,
  LOCKED_ANCHOR_HOP2_PROMPT,
  LOCKED_ANCHOR_SUBZONE_PROMPT,
  LOCKED_ANCHOR_WORLDBOOK_HEADER,
  buildAnchorWorldbookEntryText,
  buildStandardAnchorPath,
  isValidHomeGeographicAnchor,
  planCharacterPermanentAnchors,
  promoteHomeAnchorEntity,
  saveAnchorsToCharacterPrimaryWorldbook,
} from '../src/cast-anchor-planner.js';
import { createCastAnchorPlannerModal } from '../src/cast-anchor-modal.js';
import { createCastFloorTracker } from '../src/cast-tag-parser.js';
import { createCastInteractionUI } from '../src/cast-interaction-ui.js';
import {
  mergeConsecutiveRoleMessages,
  normalizeSubApiConfig,
  readSubApiKey,
  resolveDirectChatCompletionsUrl,
  sendSubApiRequest,
  testSubApiConnection,
  validateStructuredClosure,
  writeSubApiKey,
} from '../src/sub-api-client.js';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));
const TASK_SPEC_PATH = new URL('./fixtures/cast-anchor-locked-samples.md', import.meta.url);

test('Step 2A 三段定稿提示词逐字一致，旧平铺据点无损迁入共享树', async () => {
  const specMd = (await readFile(TASK_SPEC_PATH, 'utf8')).replace(/\r\n/g, '\n');

  const extractFencedAfter = heading => {
    const idx = specMd.indexOf(heading);
    assert.ok(idx >= 0, `任务书中未找到标题: ${heading}`);
    const rest = specMd.slice(idx);
    const m = /```text\n([\s\S]*?)\n```/u.exec(rest);
    assert.ok(m, `标题后未找到 text 代码块: ${heading}`);
    return m[1];
  };

  assert.equal(
    LOCKED_ANCHOR_HOP1_PROMPT,
    extractFencedAfter('#### 2. 副 API 第 1 跳内置提示词定稿'),
    '第 1 跳提示词必须与定稿正本逐字完全一致',
  );
  assert.equal(
    LOCKED_ANCHOR_SUBZONE_PROMPT,
    extractFencedAfter('#### 3. 副 API 自适应中间跳内置提示词定稿'),
    '自适应中间跳提示词必须与定稿正本逐字完全一致',
  );
  assert.equal(
    LOCKED_ANCHOR_HOP2_PROMPT,
    extractFencedAfter('#### 4. 副 API 第 2 跳内置提示词定稿'),
    '第 2 跳提示词必须与定稿正本逐字完全一致',
  );

  const sampleRendered = buildAnchorWorldbookEntryText([
    {
      name: '高桥莲',
      home: { path: '东京都·中野区·中野站北口一带', note: '离车站步行七分钟的独居单间公寓' },
      workKind: '学校',
      workOrSchool: { path: '东京都·新宿区·早稻田一带', note: '工作日白天上课和去图书馆看书的校区周边' },
      hangouts: [
        { path: '东京都·新宿区·新宿东口一带·纪伊国屋书店新宿本店', note: '常去三楼翻找专业书和新书' },
        { path: '东京都·武藏野市·吉祥寺一带·井之头恩赐公园', note: '周末散步休息的地方' },
      ],
    },
    {
      name: '宫崎凛',
      home: { path: '东京都·杉并区·高圆寺纯情商店街', note: '商店街拱廊附近的木造二层公寓' },
      workKind: '工作',
      workOrSchool: { path: '东京都·涩谷区·神南一带', note: '上班的设计工作室所在街区' },
      hangouts: [
        { path: '东京都·世田谷区·下北泽一番街', note: '下班常去逛杂货店和独立咖啡馆' },
      ],
    },
  ]);
  assert.ok(sampleRendered.startsWith(LOCKED_ANCHOR_WORLDBOOK_HEADER));
  const flatSample = extractFencedAfter('#### 5. 最终合成写入角色默认主世界书的蓝灯短条目标准模板');
  assert.equal(buildAnchorWorldbookEntryText(parseAnchorWorldbookText(flatSample)), sampleRendered);
  assert.equal(sampleRendered.split('\n')[0], '角色名册：高桥莲、宫崎凛');
  assert.equal(sampleRendered.split('东京都').length - 1, 1);

  const reparsed = parseAnchorWorldbookText(sampleRendered);
  assert.equal(reparsed.length, 2);
  assert.equal(reparsed[0].name, '高桥莲');
  assert.equal(reparsed[0].home.path, '东京都·中野区·中野站北口一带');
  assert.equal(reparsed[0].school.path, '东京都·新宿区·早稻田一带');
  assert.equal(reparsed[0].work,null);
  assert.equal(reparsed[0].hangouts.length, 2);
  assert.equal(reparsed[1].work.path, '东京都·涩谷区·神南一带');
  assert.equal(reparsed[1].school,null);
});

test('Step 2A 独立公共副 API 双轨连接器：原样完整地址直连、连续同角色合并、闭合校验、插件跳过标记与密钥隔离', async () => {
  // 1) Verbatim URL preservation (never hard-appending /v1/chat/completions onto Qianfan v2 / Ark v3 / # / query URLs)
  assert.equal(
    resolveDirectChatCompletionsUrl('https://qianfan.baidubce.com/v2/chat/completions'),
    'https://qianfan.baidubce.com/v2/chat/completions',
  );
  assert.equal(
    resolveDirectChatCompletionsUrl('https://qianfan.baidubce.com/v2'),
    'https://qianfan.baidubce.com/v2/chat/completions',
  );
  assert.equal(
    resolveDirectChatCompletionsUrl('https://ark.cn-beijing.volces.com/api/v3/chat/completions'),
    'https://ark.cn-beijing.volces.com/api/v3/chat/completions',
  );
  assert.equal(
    resolveDirectChatCompletionsUrl('https://custom-gateway.example.org/llm/invoke#'),
    'https://custom-gateway.example.org/llm/invoke',
  );
  assert.equal(
    resolveDirectChatCompletionsUrl('https://my-azure.openai.azure.com/openai/deployments/gpt4/chat/completions?api-version=2024-10-21'),
    'https://my-azure.openai.azure.com/openai/deployments/gpt4/chat/completions?api-version=2024-10-21',
  );
  assert.equal(
    resolveDirectChatCompletionsUrl('https://api.example.com'),
    'https://api.example.com/v1/chat/completions',
  );

  // 2) Consecutive same-role merging
  const merged = mergeConsecutiveRoleMessages([
    { role: 'system', content: '系统规则一' },
    { role: 'system', content: '系统规则二' },
    { role: 'user', content: '角色资料' },
    { role: 'user', content: '生活带目录' },
  ]);
  assert.deepEqual(merged, [
    { role: 'system', content: '系统规则一\n\n系统规则二' },
    { role: 'user', content: '角色资料\n\n生活带目录' },
  ]);

  // 3) <think> stripping & === END === closure check
  const closedCheck = validateStructuredClosure('<think>内部思考</think>\n=== CHAR ===\n角色全名: 高桥莲\n=== END ===');
  assert.equal(closedCheck.ok, true);
  assert.doesNotMatch(closedCheck.cleaned, /内部思考/);

  const truncatedCheck = validateStructuredClosure('=== CHAR ===\n角色全名: 高桥莲\n候选大带: A01');
  assert.equal(truncatedCheck.ok, false);
  assert.equal(truncatedCheck.reason, 'missing_end');

  const warnOnlyCheck = validateStructuredClosure('WARN: 原设明确锁定在英国伦敦，不在当前日本地区目录内。', {
    requireEndMarker: true,
    allowWarnOnly: true,
  });
  assert.equal(warnOnlyCheck.ok, true);
  assert.equal(warnOnlyCheck.reason, 'warn_only');

  // 4) API key isolation: never enters normalizeSubApiConfig or engine.normalizeSettings
  const emptyRuntime = JSON.parse(await readFile(path.join(REPO_ROOT, 'data/empty-runtime.json'), 'utf8'));
  const engine = createBaselineEngine(emptyRuntime);
  const normalizedSettings = engine.normalizeSettings({
    subApi: { mode: 'custom_direct', url: 'https://qianfan.baidubce.com/v2/chat/completions', model: 'ernie-4.5', apiKey: 'sk-top-secret-never-export' },
  });
  assert.equal('apiKey' in normalizedSettings.subApi, false, 'API Key 严禁进入 livingJapanSettings 或导出备份');
  assert.equal('apiKey' in normalizeSubApiConfig({ apiKey: 'sk-secret' }), false);

  writeSubApiKey('sk-local-only');
  assert.equal(readSubApiKey(), 'sk-local-only');

  // 5) Direct track fetch + ST profile track skip flags
  let capturedDirectReq = null;
  const directRes = await sendSubApiRequest({
    config: { mode: 'custom_direct', viaTavern: false, promptPostprocess: 'merge', stream: false, url: 'https://qianfan.baidubce.com/v2/chat/completions', model: 'deepseek-v3' },
    apiKey: 'sk-test-123',
    messages: [
      { role: 'user', content: '第一段' },
      { role: 'user', content: '第二段' },
    ],
    fetcher: async (url, init) => {
      capturedDirectReq = { url, init, body: JSON.parse(init.body) };
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          choices: [{ message: { content: '<think>略</think>\n=== ANCHOR ===\n=== END ===' } }],
        }),
      };
    },
  });
  assert.equal(capturedDirectReq.url, 'https://qianfan.baidubce.com/v2/chat/completions');
  assert.equal(capturedDirectReq.init.headers.Authorization, 'Bearer sk-test-123');
  assert.equal(capturedDirectReq.body.stream, false);
  assert.equal(capturedDirectReq.body.messages.length, 1);
  assert.equal(directRes.text, '=== ANCHOR ===\n=== END ===');

  let capturedStCall = null;
  const fakeStContext = {
    ConnectionManagerRequestService: {
      getSupportedProfiles: () => [{ id: 'prof-fast' }],
      sendRequest: async (profileId, msgs, maxTokens, opts, overridePayload) => {
        capturedStCall = {
          profileId,
          msgs,
          maxTokens,
          opts,
          overridePayload,
          globalSkipDuringCall: globalThis.__LJ_SUB_API_SKIP_HOOKS__,
        };
        return { content: '连接正常' };
      },
    },
  };
  const ping = await testSubApiConnection({
    context: fakeStContext,
    config: { mode: 'st_profile', profileId: 'prof-fast' },
  });
  assert.equal(ping.ok, true);
  assert.equal(capturedStCall.profileId, 'prof-fast');
  assert.equal(capturedStCall.opts.stream, false);
  assert.equal(capturedStCall.opts.includePreset, false);
  assert.equal(capturedStCall.overridePayload.skip_database, true);
  assert.equal(capturedStCall.overridePayload.skip_ejs, true);
  assert.equal(capturedStCall.msgs.skip_database, true);
  assert.equal(capturedStCall.msgs.skip_ejs, true);
  assert.equal(capturedStCall.globalSkipDuringCall, true);
  assert.equal(globalThis.__LJ_SUB_API_SKIP_HOOKS__, undefined, '请求结束后必须清理全局跳过标记');
  writeSubApiKey('');
});

function createMockMetroCatalog({ megaPointsCount = 3 } = {}) {
  const tokyo = { id: '03UXE', name: '东京都', label: '东京都', kind: 'prefecture', isAdministrative: true, type: '行政区', hasChildren: true, childCount: 2 };
  const kanagawa = { id: '0BEIP', name: '神奈川县', label: '神奈川县', kind: 'prefecture', isAdministrative: true, type: '行政区', hasChildren: true, childCount: 1 };

  const shinjuku = { id: '057V6', name: '新宿区', label: '新宿区', kind: 'special_ward', isAdministrative: true, type: '行政区', hasChildren: true, childCount: 1, adminNodes: [tokyo, { id: '057V6', name: '新宿区', kind: 'special_ward' }] };
  const musashino = { id: '0A8VS', name: '武藏野市', label: '武藏野市', kind: 'city', isAdministrative: true, type: '行政区', hasChildren: true, childCount: 1, adminNodes: [tokyo, { id: '0A8VS', name: '武藏野市', kind: 'city' }] };
  const kawasakiCity = { id: '0BEIQ', name: '川崎市', label: '川崎市', kind: 'city', isAdministrative: true, type: '行政区', hasChildren: true, childCount: 1 };
  const kawasakiWard = {
    id: '0BEIR', name: '川崎区', label: '川崎区', kind: 'ward', isAdministrative: true, type: '行政区', hasChildren: true, childCount: 1,
    adminNodes: [kanagawa, { id: '0BEIQ', name: '川崎市', kind: 'city' }, { id: '0BEIR', name: '川崎区', kind: 'ward' }],
  };

  const shinjukuEastLarge = {
    id: 'LA_SJK_E', name: '新宿东口商圈', kind: 'life_area', livingAreaRole: 'large', hasChildren: true, childCount: 2,
    summary: '新宿站东口至三丁目的大型商业街区',
    body: '【这段五千字长正文绝对不允许进入任何一跳副API提示词！】',
    adminNodes: shinjuku.adminNodes,
  };
  const shinjukuSub1 = {
    id: 'SA_SJK_1', name: '新宿东口一带', kind: 'life_area', livingAreaRole: 'small', hasChildren: true,
    childCount: megaPointsCount,
    adminNodes: shinjuku.adminNodes,
    related: [{ id: shinjukuEastLarge.id, kind: 'within' }],
  };
  const wasedaSub = {
    id: 'SA_SJK_2', name: '早稻田一带', kind: 'life_area', livingAreaRole: 'small', hasChildren: true,
    childCount: 25,
    adminNodes: shinjuku.adminNodes,
    related: [{ id: shinjukuEastLarge.id, kind: 'within' }],
  };

  const kinokuniya = {
    id: 'POI_KINO', name: '纪伊国屋书店新宿本店', kind: 'poi', type: '大型综合书店',
    materialTypeId: 'in.specialty.books-craft-music.large-bookstore',
    body: '【纪伊国屋书店长正文严禁进入选址请求】',
    adminNodes: shinjuku.adminNodes,
    related: [{ id: shinjukuSub1.id, kind: 'within' }],
  };
  const wasedaUniv = {
    id: 'POI_WASEDA', name: '早稻田大学早稻田校区', kind: 'facility', type: '大学与短期大学校园',
    materialTypeId: 'in.education.university-vocational.university-campus',
    adminNodes: shinjuku.adminNodes,
    related: [{ id: wasedaSub.id, kind: 'within' }],
  };

  const kichijojiLarge = {
    id: 'LA_KCJ', name: '吉祥寺生活圈', kind: 'life_area', livingAreaRole: 'large', hasChildren: true, childCount: 1,
    adminNodes: musashino.adminNodes,
  };
  const kichijojiSub = {
    id: 'SA_KCJ_1', name: '吉祥寺一带', kind: 'life_area', livingAreaRole: 'small', hasChildren: true, childCount: 12,
    adminNodes: musashino.adminNodes,
    related: [{ id: kichijojiLarge.id, kind: 'within' }],
  };
  const inokashiraPark = {
    id: 'POI_PARK', name: '井之头恩赐公园', kind: 'poi', type: '都市综合公园',
    materialTypeId: 'ex.park-garden.urban-park.comprehensive-park',
    adminNodes: musashino.adminNodes,
    related: [{ id: kichijojiSub.id, kind: 'within' }],
  };

  const kawasakiSub = {
    id: 'SA_KWS_1', name: '川崎站东口一带', kind: 'life_area', livingAreaRole: 'small', hasChildren: true, childCount: 8,
    adminNodes: kawasakiWard.adminNodes,
  };
  const kawasakiIzakaya = {
    id: 'POI_IZK', name: '丸大酒场川崎店', kind: 'poi', type: '赤提灯大众酒场',
    materialTypeId: 'in.drinking.izakaya-kushi.akachochin',
    adminNodes: kawasakiWard.adminNodes,
    related: [{ id: kawasakiSub.id, kind: 'within' }],
  };

  const allById = new Map([
    [tokyo.id, tokyo], [kanagawa.id, kanagawa],
    [shinjuku.id, shinjuku], [musashino.id, musashino], [kawasakiCity.id, kawasakiCity], [kawasakiWard.id, kawasakiWard],
    [shinjukuEastLarge.id, shinjukuEastLarge], [shinjukuSub1.id, shinjukuSub1], [wasedaSub.id, wasedaSub],
    [kinokuniya.id, kinokuniya], [wasedaUniv.id, wasedaUniv],
    [kichijojiLarge.id, kichijojiLarge], [kichijojiSub.id, kichijojiSub], [inokashiraPark.id, inokashiraPark],
    [kawasakiSub.id, kawasakiSub], [kawasakiIzakaya.id, kawasakiIzakaya],
  ]);

  const tree = new Map([
    ['navigation:root', [tokyo, kanagawa]],
    [tokyo.id, [shinjuku, musashino]],
    [kanagawa.id, [kawasakiCity]],
    [kawasakiCity.id, [kawasakiWard]],
    [shinjuku.id, [shinjukuEastLarge]],
    [shinjukuEastLarge.id, [shinjukuSub1, wasedaSub]],
    [shinjukuSub1.id, [kinokuniya]],
    [wasedaSub.id, [wasedaUniv]],
    [musashino.id, [kichijojiLarge]],
    [kichijojiLarge.id, [kichijojiSub]],
    [kichijojiSub.id, [inokashiraPark]],
    [kawasakiWard.id, [kawasakiSub]],
    [kawasakiSub.id, [kawasakiIzakaya]],
  ]);

  return {
    navigationRoot: 'navigation:root',
    get: id => allById.get(id) || null,
    resolve: async id => allById.get(id) || null,
    browsePage: async (id) => {
      const items = tree.get(id) || [];
      return { items, total: items.length, hasMore: false };
    },
    search: async (q) => {
      const term = String(q || '').trim();
      return [...allById.values()].filter(n => !n.isAdministrative && String(n.name || '').includes(term));
    },
    entities: { kinokuniya, inokashiraPark, shinjukuSub1, kichijojiSub, kawasakiSub, kawasakiIzakaya, wasedaUniv },
  };
}

test('Step 2A 零长正文两跳与 >150 点自适应三跳选址、住处误选单店/公园自动上提、可选玩家人设与精简标准路径', async () => {
  // 1) Concise <time_loc>-caliber path + Home auto-promotion unit checks
  const catNormal = createMockMetroCatalog({ megaPointsCount: 30 });
  assert.equal(
    await buildStandardAnchorPath(catNormal.entities.kinokuniya, { catalog: catNormal }),
    '东京都·新宿区·新宿东口一带·纪伊国屋书店新宿本店',
    '跳过冗余大生活带名称，精准保留 都府县·市区町村·直接小生活带·目标表面名',
  );
  assert.equal(
    await buildStandardAnchorPath(catNormal.entities.kawasakiIzakaya, { catalog: catNormal }),
    '神奈川县·川崎市·川崎区·川崎站东口一带·丸大酒场川崎店',
    '政令指定都市保留 市·区 层级',
  );
  assert.equal(isValidHomeGeographicAnchor(catNormal.entities.kinokuniya), false);
  assert.equal(isValidHomeGeographicAnchor(catNormal.entities.inokashiraPark), false);
  assert.equal(isValidHomeGeographicAnchor(catNormal.entities.shinjukuSub1), true);

  const promotedPark = await promoteHomeAnchorEntity(catNormal.entities.inokashiraPark, { catalog: catNormal });
  assert.equal(promotedPark.promoted, true);
  assert.equal(promotedPark.entity.id, 'SA_KCJ_1');

  // 2) Full 2-Hop planning with container main card + optional {{user}} persona + Home mistaken single-shop auto-promotion + zero prose check
  const worldbooks = {
    群像设定书: {
      entries: {
        0: { uid: 0, comment: '主要人物', content: '高桥莲：早稻田大学生，喜欢逛书店。', constant: true, disable: false },
      },
    },
    星野遥人设书: {
      entries: {
        0: { uid: 0, comment: '玩家背景', content: '星野遥：在川崎自由弹吉他的乐手，常去大众酒场。', constant: true, disable: false },
      },
    },
  };
  const fakeContext = {
    characterId: 0,
    characters: [{
      name: '东京日常群像模拟器',
      avatar: 'sim.png',
      description: '多角色日常舞台容器',
      data: { extensions: { world: '群像设定书' } },
    }],
    name1: '星野遥',
    userAvatar: 'haruka.png',
    powerUserSettings: {
      personas: { 'haruka.png': '星野遥' },
      persona_descriptions: {
        'haruka.png': { description: '住在川崎车站附近的年轻吉他手', lorebook: '星野遥人设书' },
      },
    },
    loadWorldInfo: async name => worldbooks[name] || null,
  };

  const hopCalls = [];
  const plan2Hop = await planCharacterPermanentAnchors({
    context: fakeContext,
    catalog: catNormal,
    includePersona: true,
    userFeedback: '星野遥住川崎便宜公寓',
    customSender: async ({ messages }) => {
      const combinedPayload = messages.map(m => m.content).join('\n');
      assert.doesNotMatch(combinedPayload, /五千字长正文|长正文严禁进入/, '任何一跳均严禁夹带地点长正文');
      hopCalls.push(messages);
      if (hopCalls.length === 1) {
        assert.match(combinedPayload, /星野遥/, '勾选纳入玩家人设后，第 1 跳资料应包含 {{user}} 人设与人设世界书');
        assert.match(combinedPayload, /星野遥住川崎便宜公寓/, '玩家白话调整意见应传入选址上下文');
        return [
          'WARN: 无',
          '=== CHAR ===',
          '角色全名: 高桥莲',
          '画像提炼: 大学生，预算普通，常去新宿与吉祥寺看书散步',
          '候选大带: A01, A02',
          '=== END ===',
          '=== CHAR ===',
          '角色全名: 星野遥',
          '画像提炼: 独立吉他手，住川崎平价公寓，常去大众酒场',
          '候选大带: A03',
          '=== END ===',
        ].join('\n');
      }
      // Deliberately bind 高桥莲's 住处 to a single park/shop node (P003 井之头恩赐公园) to test auto-promotion!
      const userDir = messages.find(m => m.role === 'user')?.content || '';
      const parkCode = /-\s*(P\d+)\s*\|\s*井之头恩赐公园/u.exec(userDir)?.[1] || 'P001';
      const bookCode = /-\s*(P\d+)\s*\|\s*纪伊国屋书店新宿本店/u.exec(userDir)?.[1] || 'P001';
      const univCode = /-\s*(P\d+)\s*\|\s*早稻田大学早稻田校区/u.exec(userDir)?.[1] || 'B02';
      const kwsAreaCode = /\[(B\d+)\]\s*神奈川县·川崎市·川崎区·川崎站东口一带/u.exec(userDir)?.[1] || 'B04';
      const izkCode = /-\s*(P\d+)\s*\|\s*丸大酒场川崎店/u.exec(userDir)?.[1] || 'P004';
      return [
        '=== ANCHOR ===',
        '角色全名: 高桥莲',
        `住处: ${parkCode} | 离车站步行八分钟的木造公寓`,
        `学校: ${univCode} | 工作日白天上课的校区`,
        `工作: ${bookCode} | 周末打工的书店`,
        `常去1: ${bookCode} | 常去三楼翻找专业书和新书`,
        '常去2: 无',
        '=== END ===',
        '=== ANCHOR ===',
        '角色全名: 星野遥',
        `住处: ${kwsAreaCode} | 老式钢筋团地单间`,
        '学校或工作: 无',
        `常去1: ${izkCode} | 排练完顺路喝一杯的地方`,
        '常去2: 无',
        '=== END ===',
      ].join('\n');
    },
  });

  assert.equal(hopCalls.length, 2, '候选大带未超 150 点时直走 2 跳');
  assert.equal(plan2Hop.usedIntermediateHop, false);
  assert.equal(plan2Hop.characters.length, 2);
  assert.equal(
    plan2Hop.characters[0].home.path,
    '东京都·武藏野市·吉祥寺一带',
    '第 2 跳误把住处绑进井之头恩赐公园单点时，必须自动上提至所属小生活带「吉祥寺一带」',
  );
  assert.equal(plan2Hop.characters[0].home.promotedFrom, '井之头恩赐公园');
  assert.match(plan2Hop.characters[0].school.path,/早稻田/);
  assert.match(plan2Hop.characters[0].work.path,/书店/);
  assert.equal(plan2Hop.characters[1].name, '星野遥');
  assert.equal(plan2Hop.characters[1].home.path, '神奈川县·川崎市·川崎区·川崎站东口一带');

  // 3) Adaptive 3-Hop when selected large area has > 150 points
  const catMega = createMockMetroCatalog({ megaPointsCount: 165 });
  const hop3Calls = [];
  const plan3Hop = await planCharacterPermanentAnchors({
    context: fakeContext,
    catalog: catMega,
    includePersona: false,
    customSender: async ({ messages }) => {
      hop3Calls.push(messages);
      if (hop3Calls.length === 1) {
        return [
          'WARN: 无',
          '=== CHAR ===',
          '角色全名: 高桥莲',
          '画像提炼: 早稻田学生',
          '候选大带: A01',
          '=== END ===',
        ].join('\n');
      }
      if (hop3Calls.length === 2) {
        assert.equal(messages[0].content, '你是戏外任务助手。按当前任务规则处理资料。\n\n' + LOCKED_ANCHOR_SUBZONE_PROMPT, '超 150 点大带必须触发锁死中间跳提示词');
        return [
          '=== SUBZONE ===',
          '角色全名: 高桥莲',
          '候选小带: B01, B02',
          '=== END ===',
        ].join('\n');
      }
      return [
        '=== ANCHOR ===',
        '角色全名: 高桥莲',
        '住处: B02 | 校区附近的木造二层公寓',
        '学校或工作: P002 | 平时上课的早稻田校区',
        '常去1: P001 | 课后翻找新书的书店',
        '常去2: 无',
        '=== END ===',
      ].join('\n');
    },
  });
  assert.equal(hop3Calls.length, 3, '候选大带总点位 > 150 处时必须触发自适应第 3 跳');
  assert.equal(plan3Hop.usedIntermediateHop, true);
  assert.equal(plan3Hop.characters[0].home.path, '东京都·新宿区·早稻田一带');

  // 4) 19 Independent Board (createBoardCatalog) compatibility
  const boardCatalog = createBoardCatalog({
    id: 'taisho-tokyo',
    name: '大正帝都东京',
    groups: [
      { id: 'G_ASAKUSA', name: '浅草区', type: '行政区', parentId: null },
      { id: 'G_ROKKU', name: '浅草六区兴行街', type: '街区', parentId: 'G_ASAKUSA' },
    ],
    places: [
      { id: 'P_CAFE', name: '凌云阁咖啡馆', type: '咖啡馆', parentId: 'G_ROKKU', nameSurfaceVersion: 1 },
    ],
  }, { data: {} });

  const boardPlan = await planCharacterPermanentAnchors({
    context: fakeContext,
    catalog: boardCatalog,
    customSender: async ({ messages }) => {
      const sys = messages[0].content;
      if (sys === '你是戏外任务助手。按当前任务规则处理资料。\n\n' + LOCKED_ANCHOR_HOP1_PROMPT) {
        return 'WARN: 无\n=== CHAR ===\n角色全名: 高桥莲\n画像提炼: 浅草剧场常客\n候选大带: A01\n=== END ===';
      }
      return '=== ANCHOR ===\n角色全名: 高桥莲\n住处: B01 | 兴行街后巷木造二楼\n学校或工作: 无\n常去1: P001 | 散场后常去喝咖啡\n常去2: 无\n=== END ===';
    },
  });
  assert.equal(boardPlan.characters[0].home.path, '浅草区·浅草六区兴行街');
  assert.equal(boardPlan.characters[0].hangouts[0].path, '浅草区·浅草六区兴行街·凌云阁咖啡馆');
});

test('Step 2A 世界书原位顶部写入：无书自动新建绑定、严禁写全局/配套书、强制双防递归与 Before Char Defs / order 5', async () => {
  const savedBooks = new Map([
    [companionWorldbookTitle, { entries: { 0: { uid: 0, comment: 'time_loc', content: '<time_loc>' } } }],
    ['全局公共背景书', { entries: {} }],
  ]);
  const extensionWrites = [];
  const reloadedBooks = [];

  const unboundContext = {
    characterId: 0,
    characters: [{
      name: '井芹仁菜',
      avatar: 'nina.png',
      data: { extensions: {} },
    }],
    extensionSettings: {
      world_info: { globalSelect: ['全局公共背景书'] },
    },
    getWorldInfoNames: () => [...savedBooks.keys()],
    loadWorldInfo: async name => savedBooks.has(name) ? JSON.parse(JSON.stringify(savedBooks.get(name))) : null,
    saveWorldInfo: async (name, data) => { savedBooks.set(name, JSON.parse(JSON.stringify(data))); },
    writeExtensionField: async (chid, key, val) => { extensionWrites.push({ chid, key, val }); },
    reloadWorldInfoEditor: async name => { reloadedBooks.push(name); },
    updateWorldInfoList: async () => {},
  };

  const anchors = [{
    name: '井芹仁菜',
    home: { path: '神奈川县·川崎市·幸区·川崎站西口一带', note: '搬来不久的单人公寓' },
    workKind: '工作',
    workOrSchool: { path: '神奈川县·川崎市·川崎区·川崎站东口一带', note: '平时排练与打工的街区' },
    hangouts: [{ path: '神奈川县·川崎市·川崎区·川崎站东口一带·吉野家川崎站前店', note: '排练后常去吃牛丼' }],
  }];

  const firstWrite = await saveAnchorsToCharacterPrimaryWorldbook({
    context: unboundContext,
    characterAnchors: anchors,
    doc: null,
  });

  assert.equal(firstWrite.createdNewBook, true);
  assert.equal(firstWrite.bookName, '井芹仁菜');
  assert.deepEqual(extensionWrites, [{ chid: 0, key: 'world', val: '井芹仁菜' }]);
  assert.equal(unboundContext.characters[0].data.extensions.world, '井芹仁菜');
  assert.equal(Object.keys(savedBooks.get(companionWorldbookTitle).entries).length, 1, '严禁污染配套世界书');
  assert.equal(Object.keys(savedBooks.get('全局公共背景书').entries).length, 0, '严禁写入全局世界书');

  const charBook = savedBooks.get('井芹仁菜');
  const entries = Object.values(charBook.entries);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].comment, ANCHOR_ENTRY_COMMENT);
  assert.equal(entries[0].constant, true);
  assert.equal(entries[0].disable, false);
  assert.equal(entries[0].position, 0, '必须挂载在 Before Char Defs (position: 0)');
  assert.equal(entries[0].order, 5, '顺序必须为 5');
  assert.equal(entries[0].excludeRecursion, true, '必须勾选不可被递归激活 (excludeRecursion)');
  assert.equal(entries[0].preventRecursion, true, '必须勾选防止进一步递归触发其他绿灯地名 (preventRecursion)');

  // Second write updates in-place without stacking duplicate entries
  anchors[0].home.note = '离车站步行十分钟的单间公寓';
  const secondWrite = await saveAnchorsToCharacterPrimaryWorldbook({
    context: unboundContext,
    characterAnchors: anchors,
    doc: null,
  });
  assert.equal(secondWrite.createdNewBook, false);
  assert.equal(secondWrite.createdNewEntry, false);
  const afterSecond = Object.values(savedBooks.get('井芹仁菜').entries);
  assert.equal(afterSecond.length, 1, '原位覆盖写入严禁重复堆叠旧据点条目');
  assert.match(afterSecond[0].content, /离车站步行十分钟的单间公寓/);
  assert.ok(reloadedBooks.includes('井芹仁菜'));

  // Misbound global worldbook or renamed companion worldbook ({{livingjapan}}) MUST be intercepted and never polluted
  savedBooks.set('改名版配套宏书', {
    entries: { 0: { uid: 0, comment: '宏', content: '{{livingjapan}}' } },
  });
  for (const [misboundBook, cardName] of [['全局公共背景书', '河原木桃香'], ['改名版配套宏书', '安和昴']]) {
    const misboundCtx = {
      ...unboundContext,
      characters: [{
        name: cardName,
        avatar: 'c.png',
        data: { extensions: { world: misboundBook } },
      }],
    };
    const resMisbound = await saveAnchorsToCharacterPrimaryWorldbook({
      context: misboundCtx,
      characterAnchors: [{
        name: cardName,
        home: { path: '神奈川县·川崎市·川崎区·川崎站东口一带', note: '木造公寓' },
        workKind: '无',
        workOrSchool: null,
        hangouts: [],
      }],
      doc: null,
    });
    assert.equal(resMisbound.createdNewBook, true, `误绑 ${misboundBook} 时必须拦截并自动新建角色专属世界书`);
    assert.equal(resMisbound.bookName, cardName);
    assert.equal(
      Object.values(savedBooks.get(misboundBook).entries).some(e => e.comment === ANCHOR_ENTRY_COMMENT),
      false,
      `严禁向 ${misboundBook} 写入角色常驻据点`,
    );
  }

  // Dynamic context getter test (simulates SillyTavern boot with characterId=undefined -> opening chat with characterId=0)
  let bootSnapshot = { characterId: undefined, characters: [], loadWorldInfo: async () => null, saveWorldInfo: async () => {} };
  const liveContextReader = () => bootSnapshot;
  const beforeChatOpen = await readActiveCastCharacters(liveContextReader, { includeWorldbooks: true });
  assert.equal(beforeChatOpen.hasActiveCard, false, '刚启动未打开聊天时 hasActiveCard 为 false');

  bootSnapshot = {
    characterId: 0,
    characters: [{ name: '高桥莲', avatar: 'ren.png', data: { extensions: {} } }],
    getWorldInfoNames: () => [...savedBooks.keys()],
    loadWorldInfo: async name => savedBooks.has(name) ? JSON.parse(JSON.stringify(savedBooks.get(name))) : null,
    saveWorldInfo: async (name, data) => { savedBooks.set(name, JSON.parse(JSON.stringify(data))); },
    writeExtensionField: async () => {},
  };
  const afterChatOpen = await readActiveCastCharacters(liveContextReader, { includeWorldbooks: true });
  assert.equal(afterChatOpen.hasActiveCard, true, '打开角色聊天后动态 context 函数必须实时读到新 characterId');
  const dynamicSaveRes = await saveAnchorsToCharacterPrimaryWorldbook({
    context: liveContextReader,
    characterAnchors: [{ name: '高桥莲', home: { path: '东京都·新宿区·早稻田一带', note: '单间公寓' }, workKind: '无', workOrSchool: null, hangouts: [] }],
    doc: null,
  });
  assert.equal(dynamicSaveRes.createdNewBook, true);
  assert.equal(dynamicSaveRes.bookName, '高桥莲');

  // Section 12(五)(1) 回归验证：用户点「跳过挂全局，直接补入当前绑定角色书」后，即使该角色绑定书原本为空书且含 {{livingjapan}}，
  // 写入常驻据点时必须原位写入同一本角色绑定书顶部，严禁误判为配套宏书另建 _角色世界书，且一键清理仅移除本扩展注入条目！
  savedBooks.set('校园测试干净空书', {
    entries: {
      99: { uid: 99, comment: '作者手写原设条目', content: '千叶海滨校园日常设定', constant: false, disable: false },
    },
  });
  const patchedCardCtx = {
    characterId: 0,
    characters: [{ name: '校园恋爱综漫测试卡', avatar: 'campus.png', data: { extensions: { world: '校园测试干净空书' } } }],
    extensionSettings: { world_info: { globalSelect: [] } },
    getWorldInfoNames: () => [...savedBooks.keys()],
    loadWorldInfo: async name => savedBooks.has(name) ? JSON.parse(JSON.stringify(savedBooks.get(name))) : null,
    saveWorldInfo: async (name, data) => { savedBooks.set(name, JSON.parse(JSON.stringify(data))); },
    writeExtensionField: async () => {},
  };
  await injectCompanionEntriesIntoBoundCharacterBook(patchedCardCtx, { doc: null });
  const inPlaceAfterPatch = await saveAnchorsToCharacterPrimaryWorldbook({
    context: patchedCardCtx,
    characterAnchors: [{
      name: '雪之下雪乃',
      aliases: ['雪乃'],
      home: { path: '千叶县·千叶市·美滨区·幕张海滨打濑住宅街', note: '高层公寓' },
      workKind: '学校',
      workOrSchool: { path: '千叶县·千叶市·美滨区·海滨幕张站前一带·千叶县立幕张综合高等学校', storyName: '总武高中', note: '侍奉部' },
      hangouts: [],
    }],
    doc: null,
  });
  assert.equal(inPlaceAfterPatch.createdNewBook, false, '补入过 {{livingjapan}} 的角色绑定书必须原位写入，严禁误新建 _角色世界书');
  assert.equal(inPlaceAfterPatch.bookName, '校园测试干净空书');
  const patchedBookEntries = Object.values(savedBooks.get('校园测试干净空书').entries);
  assert.ok(patchedBookEntries.some(e => /\{\{livingjapan\}\}/.test(String(e.content || ''))), '原位写入常驻据点后 {{livingjapan}} 宏条目必须完好保留');
  assert.ok(patchedBookEntries.some(e => e.comment === ANCHOR_ENTRY_COMMENT && e.position === 0 && e.order === 5), '常驻据点条目应原位写入顶部');

  const cleanRes = await cleanInjectedEntriesFromBoundCharacterBook(patchedCardCtx, { doc: null });
  assert.ok(cleanRes.removedCount >= 4, '一键清理应移除全部本扩展注入条目（宏、time_loc、定位器与常驻据点）');
  const remainingAfterClean = Object.values(savedBooks.get('校园测试干净空书').entries);
  assert.equal(remainingAfterClean.length, 1);
  assert.equal(remainingAfterClean[0].comment, '作者手写原设条目', '作者原有世界书条目必须 100% 完好保留');
});

test('Step 2A + Section 12 真实浏览器闭环：未生成时显示一行温和提示 → 零 AI 手动建角色与地图专注选点往返 → 原位绿色回执卡与落盘后卷轴自动隐形 → 实时注入「改位置」常驻据点芯片', systemBrowser, async t => {
  const imports = `
    import { createFloatingEntry } from '/src/floating-entry.js';
    import { createCastFloorTracker } from '/src/cast-tag-parser.js';
    import { createCastInteractionUI, ensureCastStyles } from '/src/cast-interaction-ui.js';
    import { createCastAnchorPlannerModal } from '/src/cast-anchor-modal.js';
  `;

  const results = await runLayoutCheck(t, ['desktop'], imports, async () => {
    const check = (cond, msg) => { if (!cond) throw new Error(msg); };
    frameElement.style.cssText = 'border:0;width:1280px;height:820px';
    document.body.replaceChildren();

    const formSheld = document.createElement('div');
    formSheld.id = 'form_sheld';
    const sendForm = document.createElement('div');
    sendForm.id = 'send_form';
    const sendTa = document.createElement('textarea');
    sendTa.id = 'send_textarea';
    sendForm.append(sendTa);
    formSheld.append(sendForm);
    document.body.append(formSheld);

    ensureCastStyles(document);
    await new Promise(resolve => {
      const link = document.getElementById('living-japan-cast-styles');
      if (!link || link.sheet) return resolve();
      link.addEventListener('load', resolve, { once: true });
      setTimeout(resolve, 600);
    });

    const tokyo = { id: '03UXE', name: '东京都', kind: 'prefecture', isAdministrative: true, type: '行政区', hasChildren: true, childCount: 1 };
    const shinjuku = { id: '057V6', name: '新宿区', kind: 'special_ward', isAdministrative: true, type: '行政区', hasChildren: true, childCount: 1, adminNodes: [tokyo, { id: '057V6', name: '新宿区', kind: 'special_ward' }] };
    const largeArea = { id: 'LA_1', name: '新宿商圈', kind: 'life_area', livingAreaRole: 'large', hasChildren: true, childCount: 2, adminNodes: shinjuku.adminNodes };
    const wasedaSub = { id: 'SA_WSD', name: '早稻田一带', kind: 'life_area', livingAreaRole: 'small', hasChildren: true, childCount: 2, adminNodes: shinjuku.adminNodes, related: [{ id: largeArea.id, kind: 'within' }] };
    const eastSub = { id: 'SA_EST', name: '新宿东口一带', kind: 'life_area', livingAreaRole: 'small', hasChildren: true, childCount: 2, adminNodes: shinjuku.adminNodes, related: [{ id: largeArea.id, kind: 'within' }] };
    const wasedaUniv = { id: 'P_WSD', name: '早稻田大学', kind: 'facility', type: '大学与短期大学校园', materialTypeId: 'in.education.university-vocational.university-campus', adminNodes: shinjuku.adminNodes, related: [{ id: wasedaSub.id, kind: 'within' }] };
    const kinokuniya = { id: 'P_KINO', name: '纪伊国屋书店新宿本店', kind: 'poi', type: '大型综合书店', materialTypeId: 'in.specialty.books-craft-music.large-bookstore', adminNodes: shinjuku.adminNodes, related: [{ id: eastSub.id, kind: 'within' }] };
    const isetan = { id: 'P_ISE', name: '伊势丹新宿', kind: 'facility', type: '老字号与都市百货商场', materialTypeId: 'in.complex-amenities.mall-building.department-store', adminNodes: shinjuku.adminNodes, related: [{ id: eastSub.id, kind: 'within' }] };

    const byId = new Map([[tokyo.id, tokyo], [shinjuku.id, shinjuku], [largeArea.id, largeArea], [wasedaSub.id, wasedaSub], [eastSub.id, eastSub], [wasedaUniv.id, wasedaUniv], [kinokuniya.id, kinokuniya], [isetan.id, isetan]]);
    const tree = new Map([
      ['navigation:root', [tokyo]],
      [tokyo.id, [shinjuku]],
      [shinjuku.id, [largeArea]],
      [largeArea.id, [wasedaSub, eastSub]],
      [wasedaSub.id, [wasedaUniv]],
      [eastSub.id, [kinokuniya, isetan]],
    ]);
    const catalog = {
      navigationRoot: 'navigation:root',
      get: id => byId.get(id) || null,
      resolve: async id => byId.get(id) || null,
      browsePage: async id => ({ items: tree.get(id) || [], total: (tree.get(id) || []).length, hasMore: false }),
      search: async q => [...byId.values()].filter(n => !n.isAdministrative && String(n.name || '').includes(String(q || '').trim())),
    };

    const savedBooks = new Map([['高桥莲主世界书', { entries: {} }]]);
    const stContext = {
      chatId: 'browser-step2a-chat',
      characterId: 0,
      characters: [{
        name: '高桥莲',
        avatar: 'ren.png',
        description: '早稻田大学生',
        data: { extensions: { world: '高桥莲主世界书' } },
      }],
      name1: '星野遥',
      powerUserSettings: { persona_description: '同行朋友' },
      chat: [{
        is_user: false,
        name: '高桥莲',
        mes: '下午好。\n<time_loc>\nTime：2026-05-10（周日）15:00\nWeather：晴\nLocation：东京都·新宿区·新宿东口一带\n</time_loc>\n<ljworld_cast>\n高桥莲 | 东京都·新宿区·新宿东口一带·伊势丹新宿 | 在百货门口看橱窗\n</ljworld_cast>',
      }],
      getWorldInfoNames: () => [...savedBooks.keys()],
      loadWorldInfo: async name => savedBooks.has(name) ? JSON.parse(JSON.stringify(savedBooks.get(name))) : null,
      saveWorldInfo: async (name, data) => { savedBooks.set(name, JSON.parse(JSON.stringify(data))); },
      reloadWorldInfoEditor: async () => {},
      updateWorldInfoList: async () => {},
    };

    const state = {
      livingJapanSettings: {
        masterEnabled: true,
        castTrackingEnabled: true,
        castPrependUserMacro: false,
        castNarrativeIdentity: 'no_user',
        subApiPresets: [{ id: 'custom_default', name: '测试直连', url: 'https://api.example.com/v1', model: 'deepseek-chat', maxTokens: 8192, temperature: 0.35 }],
        subApiBindings: { anchorPlanner: 'custom:custom_default', postReplyCast: 'custom:custom_default', fuzzyTimePlace: 'custom:custom_default', authorWorkbench: 'custom:custom_default' },
      },
      extensionUi: { theme: 'day', favorites: [] },
    };
    const subs = new Set();
    const store = {
      read: () => state,
      async update(fn) { fn(state); subs.forEach(s => s(state)); return state; },
      subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    };

    const entry = createFloatingEntry({ document, window, store, open: () => {} });
    let castUi;
    const tracker = createCastFloorTracker({
      getContext: () => stContext,
      getCatalog: () => catalog,
      getEngine: () => null,
      getStore: () => store,
      onChange: () => castUi?.render(),
    });

    let pendingMapPickReq = null;
    const anchorModal = createCastAnchorPlannerModal({
      document,
      window,
      store,
      getContext: () => stContext,
      getCatalog: () => catalog,
      getEngine: () => ({ data: {}, normalizeSettings: v => v }),
      beginMapPick: async req => { pendingMapPickReq = req; },
      onSaved: async () => { await tracker.refresh(); castUi?.render(); },
    });

    castUi = createCastInteractionUI({
      document,
      window,
      store,
      entry,
      tracker,
      getContext: () => stContext,
      getEngine: () => null,
      getCatalog: () => catalog,
      getBaseline: () => ({ data: {} }),
      getBoard: () => ({ id: 'japan' }),
      openMainPanel: () => {},
      refreshSession: async () => {},
      onOpenAnchorPlanner: () => anchorModal.open(),
    });

    await tracker.refresh();
    entry.revealFromCompanion();
    castUi.render();

    // 1) Before anchor worldbook entry exists -> 1-line gentle prompt visible in PC scroll
    const hintBefore = document.querySelector('#living-japan-cast-pc .lj-anchor-hint-bar');
    check(Boolean(hintBefore), '未生成角色常驻据点时，山雀卷轴顶部必须温和提示一行 [一键安排]');
    check(hintBefore.textContent.includes('还未安排角色住处与常去处'), '提示文案不正确');

    // 2) Click [一键安排] -> native <dialog> opens in top layer with overscroll-behavior: contain & default Overview screen
    hintBefore.querySelector('[data-cast-action="open-anchor-planner"]').click();
    await new Promise(r => setTimeout(r, 40));
    const dlg = document.getElementById('living-japan-anchor-dialog');
    check(Boolean(dlg && dlg.open), '点击一键安排后常驻据点面板必须以原生 showModal 打开');
    const bodyOverscroll = getComputedStyle(dlg.querySelector('.lj-cmodal-body')).overscrollBehaviorY;
    check(bodyOverscroll === 'contain', `弹窗滚动区 overscroll-behavior 应为 contain，实为 ${bodyOverscroll}`);
    check(Boolean(dlg.querySelector('[data-anchor-action="open-manual-create"]')), '默认总览首屏必须提供零 AI 纯手动建角色入口');

    // 3) Zero-AI Manual Character Creation + Main-panel Focus Pick round-trips
    dlg.querySelector('[data-anchor-action="open-manual-create"]').click();
    await new Promise(r => setTimeout(r, 20));
    const nameIn = dlg.querySelector('[data-manual-field="name"]');
    nameIn.value = '高桥莲';
    nameIn.dispatchEvent(new Event('input', { bubbles: true }));
    const aliasIn = dlg.querySelector('[data-manual-field="aliasesText"]');
    aliasIn.value = '阿莲';
    aliasIn.dispatchEvent(new Event('input', { bubbles: true }));

    // Focus Pick round-trip for home slot
    dlg.querySelector('[data-anchor-action="manual-map-pick"][data-slot="home"]').click();
    await new Promise(r => setTimeout(r, 20));
    check(!dlg.open && Boolean(pendingMapPickReq), '点去地图挑点时弹窗应暂时收起让出主面板');
    await pendingMapPickReq.onPicked(wasedaSub);
    await new Promise(r => setTimeout(r, 20));
    check(dlg.open, '主地图选点完成后弹窗必须原位恢复打开');
    check(dlg.textContent.includes('东京都·新宿区·早稻田一带'), '地图选点返回后住处应更新为早稻田一带');

    // Focus Pick round-trip for school slot + storyName mapping
    pendingMapPickReq = null;
    dlg.querySelector('[data-anchor-action="manual-map-pick"][data-slot="school"]').click();
    await new Promise(r => setTimeout(r, 20));
    await pendingMapPickReq.onPicked(wasedaUniv);
    await new Promise(r => setTimeout(r, 20));
    const storyIn = dlg.querySelector('[data-manual-slot-field="school:storyName"]');
    storyIn.value = '早大文学部';
    storyIn.dispatchEvent(new Event('input', { bubbles: true }));

    dlg.querySelector('[data-anchor-action="manual-map-pick"][data-slot="work"]').click();
    await new Promise(r => setTimeout(r, 20));
    await pendingMapPickReq.onPicked(kinokuniya);
    await new Promise(r => setTimeout(r, 20));
    const workStory = dlg.querySelector('[data-manual-slot-field="work:storyName"]');
    workStory.value = '晚班书店';
    workStory.dispatchEvent(new Event('input', { bubbles: true }));

    // Inline quick search for hangout slot
    dlg.querySelector('[data-anchor-action="toggle-manual-search"][data-slot="hangout-0"]').click();
    await new Promise(r => setTimeout(r, 20));
    const searchIn = dlg.querySelector('[data-manual-place-search="hangout-0"]');
    searchIn.value = '伊势丹';
    searchIn.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 40));
    dlg.querySelector('[data-anchor-action="pick-manual-search-hit"][data-slot="hangout-0"]').click();
    await new Promise(r => setTimeout(r, 20));
    check(dlg.textContent.includes('伊势丹新宿'), '内联快搜点选后常去处应更新为伊势丹新宿');

    // Save to panel first, then inject explicitly; school and part-time job both survive.
    dlg.querySelector('[data-anchor-action="save-manual-char"]').click();
    await new Promise(r => setTimeout(r, 40));
    check(dlg.open && Boolean(dlg.querySelector('.lj-cmodal-char-card')), '保存后应留在面板并显示人物');
    check(dlg.textContent.includes('晚班书店') && dlg.textContent.includes('早大文学部'), '学校与兼职应同时展示');
    check(Object.keys(savedBooks.get('高桥莲主世界书').entries).length === 0, '仅保存面板不能写世界书');
    dlg.querySelector('[data-anchor-action="inject-panel"]').click();
    await new Promise(r => setTimeout(r, 40));
    dlg.querySelector('[data-anchor-action="hide-modal"]').click();
    await new Promise(r => setTimeout(r, 20));
    check(!dlg.open, '点右上角关闭后弹窗应正常收起');

    // 5) Prompt bar goes 100% invisible & 「改位置」 gets anchor chips!
    const hintAfter = document.querySelector('#living-japan-cast-pc .lj-anchor-hint-bar');
    check(!hintAfter, '角色主世界书已有【Living Japan】角色常驻据点后，卷轴顶部提示条必须 100% 自动隐形');

    document.querySelector('#living-japan-cast-pc [data-cast-action="expand-edge"]')?.click();
    document.querySelector('#living-japan-cast-pc .lj-roster-row').click();
    await new Promise(r => setTimeout(r, 20));
    document.querySelector('#living-japan-cast-pc [data-cast-action="toggle-rebind-place"]').click();
    await new Promise(r => setTimeout(r, 20));
    const chipTexts = [...document.querySelectorAll('#living-japan-cast-pc .lj-rebind-chip')].map(el => el.textContent.trim());
    check(chipTexts.some(t => t.includes('住处') && t.includes('早稻田一带')), `改位置面板必须实时带出角色住处芯片，当前: ${chipTexts.join(' | ')}`);
    check(chipTexts.some(t => t.includes('学校') && (t.includes('早稻田大学') || t.includes('早大文学部'))), `改位置面板必须实时带出角色学校芯片，当前: ${chipTexts.join(' | ')}`);
    check(chipTexts.some(t => t.includes('常去') && t.includes('伊势丹新宿')), `改位置面板必须实时带出角色常去处芯片，当前: ${chipTexts.join(' | ')}`);

    const writtenEntries = Object.values(savedBooks.get('高桥莲主世界书').entries);
    check(writtenEntries.length === 1, '主世界书应写入 1 条常驻据点');
    const e0 = writtenEntries[0];
    check(e0.position === 0 && e0.order === 5 && e0.constant === true && e0.excludeRecursion === true && e0.preventRecursion === true, '世界书挂载字段不符');
    check(e0.content.includes('晚班书店'), '世界书应同时写入兼职');
    check(e0.content.includes('简称：阿莲') && e0.content.includes('故事称呼：早大文学部'), '世界书条目须持久化角色简称与故事称呼映射');

    anchorModal.destroy();
    castUi.destroy();
    entry.destroy();
  });

  assert.deepEqual(results, ['ok']);
});
