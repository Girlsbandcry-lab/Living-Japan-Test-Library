import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runLayoutCheck, systemBrowser } from './helpers/browser-layouts.mjs';

import { createBaselineEngine } from '../src/baseline.js';
import {
  ANCHOR_ENTRY_COMMENT,
  classifyWorldbookEntryRole,
  comparePhoneticHeadNames,
  readCharacterWorldbookCatalog,
} from '../src/cast-character-reader.js';
import {
  aiQuickClassifyWorldbookEntries,
  buildHybridAreaDrilldownDirectory,
  inspectSpatialRegionScopes,
  loadLargeAreasForScopes,
  materializeCandidateSelection,
  mergeCharacterAnchors,
  parseProposedCandidatesResponse,
  parseSuggestedLargeAreasResponse,
  proposeCharacterAnchorCandidates,
  suggestCharacterLargeAreas,
} from '../src/cast-anchor-planner.js';
import { ADMIN_SUMMARIES_BY_ID, lookupBuiltinAdminSummary } from '../src/admin-summaries.js';
import {
  fetchSubApiModels,
  normalizeSubApiBindings,
  normalizeSubApiPresets,
  readSubApiPresetKey,
  resolveDirectChatCompletionsUrl,
  resolveSubApiSlotConfig,
  sendSubApiRequest,
  validateStructuredClosure,
  writeSubApiPresetKey,
} from '../src/sub-api-client.js';
import {
  buildLjworldCastRulePrompt,
  trimHistoricalCastTagsFromMessages,
  trimHistoricalCastTagsFromPromptText,
} from '../src/cast-prompt-rule.js';
import {
  CAST_TAG_INTERNAL_NOTE,
  createCastFloorTracker,
  formatFloorCastTagBlock,
  parseLatestCastFromText,
} from '../src/cast-tag-parser.js';
import {
  DEFAULT_FAST_SEMANTIC_TIMEOUT_SEC,
  buildLocalSemanticCandidates,
  createPreSendFastSemanticController,
  createSubApiCastExtractor,
  normalizeFastSemanticTimeoutSec,
  parseFastSemanticReply,
  parseSubApiCastReply,
} from '../src/cast-sub-api-runtime.js';
import { createSession } from '../src/session.js';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));

async function createTestEngine() {
  const emptyRuntime = JSON.parse(await readFile(path.join(REPO_ROOT, 'data/empty-runtime.json'), 'utf8'));
  return createBaselineEngine(emptyRuntime);
}

test('Step 2B 设置默认值与边界归一化：快读语义默认关闭、宽裕时限默认 6 秒（2~20 秒可调）', async () => {
  const engine = await createTestEngine();
  const def = engine.normalizeSettings({});
  assert.equal(def.castSourceMode, 'main_tag');
  assert.equal(def.subApi.maxTokens, 8192, '思考模型兼容默认 subApi.maxTokens 应对齐为 8192');
  assert.equal(def.preSendFastSemanticEnabled, false, '发送前快读语义模式必须默认关闭');
  assert.equal(def.preSendFastSemanticTimeoutSec, DEFAULT_FAST_SEMANTIC_TIMEOUT_SEC);
  assert.ok(def.preSendFastSemanticTimeoutSec >= 5 && def.preSendFastSemanticTimeoutSec <= 8, '默认超时须落在 5~8 秒区间');

  const custom = engine.normalizeSettings({
    castSourceMode: 'sub_api',
    preSendFastSemanticEnabled: true,
    preSendFastSemanticTimeoutSec: 8,
  });
  assert.equal(custom.castSourceMode, 'sub_api');
  assert.equal(custom.preSendFastSemanticEnabled, true);
  assert.equal(custom.preSendFastSemanticTimeoutSec, 8);

  assert.equal(normalizeFastSemanticTimeoutSec(1), 2);
  assert.equal(normalizeFastSemanticTimeoutSec(99), 20);
  assert.equal(normalizeFastSemanticTimeoutSec('invalid'), 6);
});

test('Section 12 类 MVU 落楼层与 Swipe / Re-roll 铁律：主宏零残留 + 无主语标签内附记原位落盘 + 右滑待确认零扣费 + 远楼层默认跟随隐藏', async () => {
  const engine = await createTestEngine();

  // 1) {{ljworldcast}} macro returns pure empty string "" in sub_api mode, and castFarFloorMode defaults to 'follow_hide'
  const defNorm = engine.normalizeSettings({});
  assert.equal(defNorm.castFarFloorMode, 'follow_hide', '旧楼层角色位置发送范围必须默认跟随酒馆全局远楼层隐藏');
  assert.equal(defNorm.castNarrativeIdentity, 'no_user', '默认叙事身份必须为 {{user}} 不作为场内人物登场');
  assert.equal(
    buildLjworldCastRulePrompt({ masterEnabled: true, castTrackingEnabled: true, castSourceMode: 'sub_api' }),
    '',
  );

  // 2) Optional keep_recent outbound memory trimming (keepTurns clamped 3..5) still works when user explicitly selects 'keep_recent'
  const rawHistory = [
    { is_user: false, mes: '第一轮正文\n<ljworld_cast>\n高桥莲 | 在场 | 在车站等车\n</ljworld_cast>' },
    { is_user: false, mes: '第二轮正文\n<ljworld_cast>\n高桥莲 | 东京都·新宿区·纪伊国屋书店新宿本店 | 看书\n</ljworld_cast>' },
    { is_user: false, mes: '第三轮正文\n<ljworld_cast>\n高桥莲 | 在场 | 喝咖啡\n</ljworld_cast>' },
    { is_user: false, mes: '第四轮正文\n<ljworld_cast>\n高桥莲 | 在场 | 准备回家\n</ljworld_cast>' },
  ];
  const outboundMsgs = rawHistory.map(m => ({ role: 'assistant', content: m.mes }));
  const stripped = trimHistoricalCastTagsFromMessages(outboundMsgs, 3);
  assert.equal(stripped, 1);
  assert.ok(!outboundMsgs[0].content.includes('ljworld_cast') && outboundMsgs[3].content.includes('ljworld_cast'));
  assert.ok(rawHistory.every(m => m.mes.includes('<ljworld_cast>')), '原聊天记录严禁被删改');
  assert.ok(!trimHistoricalCastTagsFromPromptText(rawHistory.map(m => m.mes).join('\n\n'), 0, { stripAll: true }).includes('ljworld_cast'));

  // 3) MVU-style floor-tail writeback with subject-less objective internal note + Swipe pending confirmation + Delete/Swipe rollback
  const mockPlaces = [
    { id: 'place:shimokita', name: '下北泽一番街', type: '商店街', adminNodes: [{ name: '东京都' }, { name: '世田谷区' }] },
    { id: 'place:kinokuniya', name: '纪伊国屋书店新宿本店', type: '书店', adminNodes: [{ name: '东京都' }, { name: '新宿区' }] },
    { id: 'place:koenji', name: '高圆寺纯情商店街', type: '商店街', adminNodes: [{ name: '东京都' }, { name: '杉并区' }] },
  ];
  const mockCatalog = {
    get: id => mockPlaces.find(p => p.id === id) || null,
    resolve: async id => mockPlaces.find(p => p.id === id) || null,
    search: async q => mockPlaces.filter(p => q.includes(p.name) || p.name.includes(q)),
  };

  let saveChatDebouncedCount = 0;
  const chat = [
    {
      is_user: false,
      swipe_id: 0,
      swipes: ['傍晚在下北泽碰面。\n<time_loc>\nTime：12月08日 周二 18:00 小雨\nLocation：东京都·世田谷区·下北泽一番街\n</time_loc>'],
      mes: '傍晚在下北泽碰面。\n<time_loc>\nTime：12月08日 周二 18:00 小雨\nLocation：东京都·世田谷区·下北泽一番街\n</time_loc>',
    },
  ];
  const settingsState = {
    livingJapanSettings: {
      masterEnabled: true,
      castTrackingEnabled: true,
      castSourceMode: 'sub_api',
      subApiPresets: [{ id: 'custom_default', name: '后台预设', url: 'https://api.example.com/v1', model: 'deepseek-chat' }],
      subApiBindings: { postReplyCast: 'st_profile:prof-test' },
    },
  };
  const mockCtx = {
    chatId: 'chat-step2b-subcast',
    ConnectionManagerRequestService: { getSupportedProfiles: () => [{ id: 'prof-test' }] },
    characterId: 0,
    saveChatDebounced: () => { saveChatDebouncedCount += 1; },
    characters: [
      {
        name: '宫崎凛',
        avatar: 'rin.png',
        description: '平面设计师，常在下北泽与高圆寺活动',
        data: { extensions: { world: '测试角色书' } },
      },
    ],
    loadWorldInfo: async name => (name === '测试角色书'
      ? {
          entries: {
            '0': {
              uid: 0,
              comment: ANCHOR_ENTRY_COMMENT,
              constant: true,
              disable: false,
              content: '[角色常驻活动据点]\n- 宫崎凛\n  简称：小凛\n  住处：东京都·杉并区·高圆寺纯情商店街（木造公寓）\n- 高桥莲\n  常去：东京都·新宿区·纪伊国屋书店新宿本店（三楼专业书区）',
            },
          },
        }
      : null),
    chat,
  };

  const tracker = createCastFloorTracker({
    getContext: () => mockCtx,
    getCatalog: () => mockCatalog,
    getEngine: () => engine,
    getStore: () => ({ read: () => settingsState }),
    persistSubSnapshots: false,
    getPrepareRequest: () => async msgs => {
      const txt = String(msgs.at(-1)?.mes || '');
      if (txt.includes('纪伊国屋')) return { directPlaceIds: ['place:kinokuniya'], focusPlace: mockPlaces[1] };
      if (txt.includes('高圆寺')) return { directPlaceIds: ['place:koenji'], focusPlace: mockPlaces[2] };
      if (txt.includes('下北泽')) return { directPlaceIds: ['place:shimokita'], focusPlace: mockPlaces[0] };
      return {};
    },
  });

  let subApiCalls = [];
  let nextSubReply = async () => ({
    content: '<think>整理位置</think>\n<ljworld_cast>\n宫崎凛 | 在场 | 在下北泽一番街屋檐下收起雨伞\n高桥莲 | 东京都·新宿区·纪伊国屋书店新宿本店 | 在三楼书架旁翻看建筑画册\n</ljworld_cast>\n=== END ===',
  });

  const extractor = createSubApiCastExtractor({
    getContext: () => mockCtx,
    getStore: () => ({ read: () => settingsState }),
    getEngine: () => engine,
    tracker,
    customSender: async req => {
      subApiCalls.push(req);
      return nextSubReply(req);
    },
  });

  // Trigger post-reply extraction on Floor 0 (normal reply -> auto-writes MVU-style tag with objective note into floor tail!)
  const r0 = await extractor.onGenerationEnded({ stopped: false, streamFailed: false, requestType: 'normal', dryRun: false });
  assert.equal(r0.status, 'updated');
  assert.equal(subApiCalls.length, 1);
  assert.equal(subApiCalls[0].skipFlags.skip_database, true);
  assert.equal(subApiCalls[0].skipFlags.skip_ejs, true);
  assert.ok(chat[0].mes.includes('<ljworld_cast>'), '类 MVU 模式必须将 <ljworld_cast> 直接落入当前助手楼层末尾');
  assert.ok(chat[0].mes.includes(CAST_TAG_INTERNAL_NOTE), '写入楼层的 <ljworld_cast> 首行必须包含无主语客观附记');
  assert.ok(!CAST_TAG_INTERNAL_NOTE.includes('你'), '客观附记严禁出现第二人称“你”');
  assert.equal(chat[0].swipes[0], chat[0].mes, '当前 swipe 分支必须同步写入尾签');
  assert.ok(saveChatDebouncedCount >= 1, '写入尾签后应触发聊天保存');
  // Parser automatically skips the [后台自动附记...] line so it never leaks as a character row!
  const parsedRows0 = parseLatestCastFromText(chat[0].mes);
  assert.equal(parsedRows0.length, 2);
  assert.ok(parsedRows0.every(r => !r.name.includes('后台自动附记')));

  const state0 = tracker.getState();
  assert.equal(state0.characters.length, 2);
  assert.equal(state0.characters[0].name, '宫崎凛');
  assert.equal(state0.characters[0].isPresent, true);
  assert.equal(state0.characters[0].placeEntity?.id, 'place:shimokita');
  assert.equal(state0.characters[1].name, '高桥莲');
  assert.equal(state0.characters[1].isPresent, false);
  assert.equal(state0.characters[1].placeEntity?.id, 'place:kinokuniya');

  // Re-calling on the same floor that already has <ljworld_cast> does NOT re-call Sub-API or stack duplicate tags!
  const cachedRes = await extractor.onGenerationEnded({ stopped: false, requestType: 'normal' });
  assert.equal(cachedRes.status, 'already_has_inline_tag');
  assert.equal(subApiCalls.length, 1);
  assert.equal((chat[0].mes.match(/<ljworld_cast>/g) || []).length, 1, '严禁重复堆叠两个 <ljworld_cast> 标签');

  // Right-swipe new candidate branch (`requestType: 'swipe'`) -> MUST pause in `pending_swipe_confirm` with ZERO Sub-API calls!
  const swipe1Draft = '傍晚改在书店门口碰头。\n<time_loc>\nTime：12月08日 周二 18:05 小雨\nLocation：东京都·新宿区·纪伊国屋书店新宿本店\n</time_loc>';
  chat[0].swipes.push(swipe1Draft);
  chat[0].swipe_id = 1;
  chat[0].mes = swipe1Draft;
  const swipeHold = await extractor.onGenerationEnded({ stopped: false, requestType: 'swipe' });
  assert.equal(swipeHold.status, 'pending_swipe_confirm');
  assert.equal(subApiCalls.length, 1, '右滑刷出新候选分支时严禁自动扣费调用副接口');
  assert.equal(extractor.getSwipeConfirmState(0, 1), 'pending');
  assert.ok(!chat[0].mes.includes('<ljworld_cast>'), '未点确认前新候选分支不写尾签');

  // Confirming swipe branch 1 calls Sub-API exactly ONCE and writes solely into swipes[1]
  nextSubReply = async () => ({
    content: '<ljworld_cast>\n宫崎凛 | 在场 | 赶到新宿纪伊国屋门口会合\n高桥莲 | 在场 | 在书店一楼玻璃门内招手\n</ljworld_cast>\n=== END ===',
  });
  const confirmRes = await extractor.confirmSwipeFloor(0);
  assert.equal(confirmRes.status, 'updated');
  assert.equal(subApiCalls.length, 2);
  assert.equal(extractor.getSwipeConfirmState(0, 1), 'none');
  assert.ok(chat[0].swipes[1].includes('赶到新宿纪伊国屋门口会合') && chat[0].swipes[1].includes(CAST_TAG_INTERNAL_NOTE));
  assert.ok(chat[0].swipes[0].includes('在下北泽一番街屋檐下收起雨伞'), '其他 swipe 分支原有尾签必须独立保留');

  // Swiping back to branch 0 reads swipes[0]'s existing tag in 0s with 0 API calls!
  chat[0].swipe_id = 0;
  chat[0].mes = chat[0].swipes[0];
  await tracker.refresh();
  assert.equal(subApiCalls.length, 2);
  assert.equal(tracker.getState().characters.find(c => c.name === '高桥莲')?.isPresent, false);

  // Right-swipe branch 2, leave it unconfirmed, and immediately send next user turn -> auto-skips pending bar with 0 API calls!
  const swipe2Draft = '两人在下北泽咖啡馆躲雨。\n<time_loc>\nTime：12月08日 周二 18:10 小雨\nLocation：东京都·世田谷区·下北泽一番街\n</time_loc>';
  chat[0].swipes.push(swipe2Draft);
  chat[0].swipe_id = 2;
  chat[0].mes = swipe2Draft;
  await extractor.onGenerationEnded({ stopped: false, requestType: 'swipe' });
  assert.equal(extractor.getSwipeConfirmState(0, 2), 'pending');
  extractor.markPendingSwipesSkippedOnNextSend();
  assert.equal(extractor.getSwipeConfirmState(0, 2), 'skipped', '用户未点确认直接往下发消息时必须自动收起待确认条且零补扣');
  assert.equal(subApiCalls.length, 2);

  // Switch back to confirmed swipe 0, then add Floor 1 (user) & Floor 2 (assistant) + verify alias merging ('小凛' -> '宫崎凛')
  chat[0].swipe_id = 0;
  chat[0].mes = chat[0].swipes[0];
  await tracker.refresh();
  chat.push({ is_user: true, mes: '一小时后凛先回住处，莲赶来下北泽。' });
  chat.push({
    is_user: false,
    swipe_id: 0,
    swipes: ['雨势渐小，高桥莲走出下北泽站南口。\n<time_loc>\nTime：12月08日 周二 19:10 多云\nLocation：东京都·世田谷区·下北泽一番街\n</time_loc>'],
    mes: '雨势渐小，高桥莲走出下北泽站南口。\n<time_loc>\nTime：12月08日 周二 19:10 多云\nLocation：东京都·世田谷区·下北泽一番街\n</time_loc>',
  });
  nextSubReply = async req => {
    const sentUserPrompt = req.messages.at(-1)?.content || '';
    assert.ok(sentUserPrompt.includes('【上一轮已知角色位置基线】'), '提取新一轮时应携带上一轮位置基线保持空间连续');
    assert.ok(sentUserPrompt.includes('纪伊国屋书店新宿本店'));
    return {
      content: '<ljworld_cast>\n高桥莲 | 在场 | 刚赶到下北泽一番街路口\n小凛 | 东京都·杉并区·高圆寺纯情商店街 | 回到高圆寺住处附近买热饮\n</ljworld_cast>\n=== END ===',
    };
  };

  const r2 = await extractor.onGenerationEnded({ stopped: false, requestType: 'normal' });
  assert.equal(r2.status, 'updated');
  assert.equal(tracker.getState().floorIndex, 2);
  assert.equal(tracker.getState().characters.find(c => c.name === '高桥莲')?.isPresent, true);
  assert.equal(tracker.getState().characters.find(c => c.name === '宫崎凛')?.placeEntity?.id, 'place:koenji', '角色简称“小凛”应自动归并至标准全名“宫崎凛”');

  // Add Floor 3 & Floor 4 where Sub-API throws a network/API error -> must seamlessly fall back to Floor 2!
  chat.push({ is_user: true, mes: '继续聊两句' });
  chat.push({
    is_user: false,
    mes: '两人在街角发消息。\n<time_loc>\nTime：12月08日 周二 19:20 多云\nLocation：东京都·世田谷区·下北泽一番街\n</time_loc>',
  });
  nextSubReply = async () => {
    throw new Error('HTTP 503 Service Temporarily Unavailable');
  };
  const rFail = await extractor.onGenerationEnded({ stopped: false, requestType: 'normal' });
  assert.equal(rFail.status, 'fallback');
  assert.equal(tracker.getState().floorIndex, 2, '接口异常时必须无缝保底回退到上一有效楼层');
  assert.equal(tracker.getState().characters.find(c => c.name === '宫崎凛')?.placeEntity?.id, 'place:koenji');

  // Delete Floor 4..1 -> immediately rolls back to Floor 0 inline tag (凛 在场, 莲 在纪伊国屋)!
  chat.splice(1);
  const rolledBack = await tracker.refresh();
  assert.equal(rolledBack.floorIndex, 0);
  assert.equal(rolledBack.characters.find(c => c.name === '宫崎凛')?.isPresent, true);
  assert.equal(rolledBack.characters.find(c => c.name === '高桥莲')?.placeEntity?.id, 'place:kinokuniya');

  assert.ok(formatFloorCastTagBlock([{ name: '高桥莲', rawPath: '在场', statusText: '测试' }]).includes(CAST_TAG_INTERNAL_NOTE));
  extractor.destroy();
});

test('Step 2B「发送前快读语义模式」：默认零延迟关闭、本地缩圈禁混入原名红线、模糊地点与时间折算入内存、跳过与超时即刻放行', async () => {
  const engine = await createTestEngine();

  // 1) Local candidate narrowing strictly excludes originalName & long prose body
  const secretOriginalPlace = {
    id: 'place:kinokuniya',
    name: '纪伊国屋书店新宿本店',
    originalName: '紀伊國屋書店新宿本店_严禁泄露原名',
    displayType: '综合书店',
    body: '【这段三千字长正文绝不能出现在发送前快读提示词里】',
    adminNodes: [{ kind: 'prefecture', name: '东京都' }, { kind: 'special_ward', name: '新宿区' }],
  };
  const candidates = await buildLocalSemanticCandidates({
    userText: '去她平时买书的地方看看',
    castState: {
      mainPlace: null,
      recentPlaces: [],
      characters: [],
      anchoredCharacters: [
        {
          name: '高桥莲',
          home: null,
          workOrSchool: null,
          hangouts: [{ path: '东京都·新宿区·纪伊国屋书店新宿本店', note: '常去三楼买专业书' }],
        },
      ],
    },
    catalog: {
      get: id => (id === 'place:kinokuniya' ? secretOriginalPlace : null),
      resolve: async id => (id === 'place:kinokuniya' ? secretOriginalPlace : null),
      search: async q => (q.includes('纪伊国屋') ? [secretOriginalPlace] : []),
    },
    engine,
  });

  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].code, 'P01');
  assert.equal(candidates[0].label, '纪伊国屋书店新宿本店');
  assert.equal(candidates[0].placeId, 'place:kinokuniya');
  assert.doesNotMatch(JSON.stringify(candidates[0].label + candidates[0].metaTag + candidates[0].standardPath), /严禁泄露原名/);
  assert.doesNotMatch(JSON.stringify(candidates[0].metaTag), /三千字长正文/);

  // 2) Full createSession end-to-end verification:
  //    a) Disabled by default -> 0 Sub-API calls
  //    b) Enabled -> resolves fuzzy place + relative date/weather into ephemeral request.chat ONLY (context.chat untouched)
  //    c) Slow API + user click skipCurrent() -> instant (<60ms) release
  //    d) Hanging API + timeout -> releases cleanly at timeout without failing generation
  const callbacks = new Map();
  const eventTypes = Object.fromEntries([
    'GENERATION_AFTER_COMMANDS',
    'MESSAGE_SENT',
    'CHAT_COMPLETION_PROMPT_READY',
    'GENERATE_AFTER_DATA',
    'MESSAGE_RECEIVED',
    'GENERATION_ENDED',
    'GENERATION_STOPPED',
    'CHAT_CHANGED',
  ].map(n => [n, n]));

  const liveChat = [
    {
      is_user: false,
      mes: '周二傍晚在下北泽淋了小雨。\n<time_loc>\nTime：12月08日 周二 18:00 小雨\nLocation：东京都·世田谷区·下北泽\n</time_loc>',
    },
  ];
  const storeState = {
    revision: 1,
    livingJapanSettings: {
      masterEnabled: true,
      castTrackingEnabled: true,
      preSendFastSemanticEnabled: false,
      preSendFastSemanticTimeoutSec: 6,
      subApi: { mode: 'st_profile', profileId: 'fast-flash' },
    },
  };
  const mockStore = {
    read: () => storeState,
    update: async fn => {
      fn(storeState);
      storeState.revision += 1;
      return storeState;
    },
  };

  let registeredMacros = {};
  const mockCtx = {
    chatId: 'chat-fast-sem',
    ConnectionManagerRequestService: { getSupportedProfiles: () => [{ id: 'fast-flash' }] },
    chat: liveChat,
    eventTypes,
    eventSource: {
      on: (ev, cb) => callbacks.set(ev, cb),
      makeFirst: (ev, cb) => callbacks.set(ev, cb),
      removeListener: ev => callbacks.delete(ev),
    },
    macros: {
      register: (name, def) => { registeredMacros[name] = def.handler; },
      registry: { unregisterMacro: name => { delete registeredMacros[name]; } },
    },
    powerUserSettings: { experimental_macro_engine: true },
  };

  let fastApiCalls = [];
  let fastSenderImpl = async () => ({
    content: '=== FAST_SEMANTIC ===\n命中候选: P01\n补充地点路径: 无\n折算时间: 12月12日 周六 17:30\n折算天气: 晴\n=== END ===',
  });
  let customTimeoutMs = null;

  const tracker = {
    getState: () => ({
      hasMainStage: true,
      fullStageLabel: '世田谷区 · 下北泽',
      mainLocationLabel: '下北泽',
      timeWeatherSummary: '12/08 周二 · 18:00 · 小雨',
      characters: [],
      anchoredCharacters: [
        {
          name: '高桥莲',
          hangouts: [{ path: '东京都·新宿区·纪伊国屋书店新宿本店', note: '常去三楼买专业书' }],
        },
      ],
    }),
  };

  const fastController = createPreSendFastSemanticController({
    document: null,
    getContext: () => mockCtx,
    getStore: () => mockStore,
    getEngine: () => engine,
    getCatalog: () => ({
      get: id => (id === 'place:kinokuniya' ? secretOriginalPlace : null),
      resolve: async id => (id === 'place:kinokuniya' ? secretOriginalPlace : null),
      search: async q => (q.includes('纪伊国屋') ? [secretOriginalPlace] : []),
    }),
    tracker,
    customSender: async req => {
      fastApiCalls.push(req);
      return fastSenderImpl(req);
    },
  });

  let capturedPreparedCalls = [];
  const prepareUserData = async () => false;
  prepareUserData.prepareRequest = async (msgs, _settings, opts = {}) => {
    const lastText = String(msgs.at(-1)?.mes || '');
    capturedPreparedCalls.push({ lastText, focusPlaceId: opts.focusPlaceId || '' });
    if (lastText.includes('纪伊国屋书店新宿本店') || opts.focusPlaceId === 'place:kinokuniya') {
      return {
        directPlaceIds: ['place:kinokuniya'],
        placeMatchDiagnostics: {
          directPlaceIds: ['place:kinokuniya'],
          matches: [{ id: 'place:kinokuniya', displayName: '纪伊国屋书店新宿本店' }],
        },
      };
    }
    return { directPlaceIds: [], placeMatchDiagnostics: { directPlaceIds: [], matches: [] } };
  };

  const session = createSession({
    engine,
    store: mockStore,
    context: () => mockCtx,
    prepareUserData,
    preSendHook: opts => fastController.runPreSend({ ...opts, timeoutMsOverride: customTimeoutMs }),
    onAbortPreSend: () => fastController.skipCurrent(),
  });
  await session.start();

  // Case A: Default OFF -> 0 Sub-API calls, instant send
  const originalUserSentence = '四天后的周六傍晚雨停放晴，我们去高桥莲平时买专业书的那家书店找画册';
  async function sendUserSentence() {
    // Run each normal submission from the same history fixture in SillyTavern's event order.
    liveChat.splice(1);
    await callbacks.get('GENERATION_AFTER_COMMANDS')('normal', {}, false);
    liveChat.push({ is_user: true, mes: originalUserSentence });
    await callbacks.get('MESSAGE_SENT')(liveChat.length - 1);
  }
  await sendUserSentence();
  assert.equal(fastApiCalls.length, 0, '快读语义默认关闭时必须 100% 零调用直发');
  assert.equal(capturedPreparedCalls.at(-1).lastText, originalUserSentence);

  // Case B: Enabled -> Sub-API resolves P01 + 12月12日 周六 17:30 + 晴 into ephemeral request.chat ONLY
  storeState.livingJapanSettings.preSendFastSemanticEnabled = true;
  storeState.revision += 1;
  capturedPreparedCalls = [];
  await sendUserSentence();
  assert.equal(fastApiCalls.length, 1);
  assert.doesNotMatch(fastApiCalls[0].messages.at(-1).content, /严禁泄露原名/);
  assert.doesNotMatch(fastApiCalls[0].messages.at(-1).content, /三千字长正文/);
  assert.match(capturedPreparedCalls.at(-1).lastText, /Time：12月12日 周六 17:30/);
  assert.match(capturedPreparedCalls.at(-1).lastText, /Weather：晴/);
  assert.match(capturedPreparedCalls.at(-1).lastText, /Location：东京都·新宿区·纪伊国屋书店新宿本店/);
  assert.equal(liveChat.at(-1).mes, originalUserSentence, '严禁污染原聊天楼层文字');

  const promptOut = registeredMacros.livingjapan();
  assert.equal(typeof promptOut, 'string');
  // Resolve TN time state on the augmented chat to verify engine parses the folded date & weather cleanly
  const tnEntries = engine.collectChannelEntries(
    [{ is_user: true, mes: capturedPreparedCalls.at(-1).lastText }],
    'TN',
    3,
    'normal',
    storeState.livingJapanSettings,
  );
  const resolvedTn = engine.resolveTimeStateDetailed(tnEntries);
  assert.equal(resolvedTn.state?.date?.month, 12);
  assert.equal(resolvedTn.state?.date?.day, 12);
  assert.equal(resolvedTn.state?.clockEndpoint?.hour, 17);
  assert.equal(resolvedTn.state?.clockEndpoint?.minute, 30);
  assert.equal(resolvedTn.state?.weather?.type, 'clear');

  // Case C: Hanging Sub-API (even ignoring AbortSignal!) + User clicks [跳过直接发] -> instant release (< 100ms)
  //         AND does NOT poison or block subsequent main chat generations!
  let signalAbortedOnSkip = false;
  fastSenderImpl = ({ signal }) => new Promise(resolve => {
    signal?.addEventListener('abort', () => { signalAbortedOnSkip = true; }, { once: true });
    const t = setTimeout(() => resolve({ content: '=== FAST_SEMANTIC ===\n=== END ===' }), 8000);
    t.unref?.();
  });
  const tSkipStart = Date.now();
  const skipGenPromise = sendUserSentence();
  await new Promise(r => setTimeout(r, 15));
  assert.equal(fastController.isRunning(), true);
  fastController.skipCurrent();
  await skipGenPromise;
  const skipElapsed = Date.now() - tSkipStart;
  assert.ok(skipElapsed < 400, `点击跳过直接发必须立即无感放行，实际耗时 ${skipElapsed}ms`);
  assert.equal(signalAbortedOnSkip, true);
  assert.equal(globalThis.__LJ_SUB_API_SKIP_HOOKS__, undefined, '中止后必须立即释放副接口全局跳过标记');
  assert.equal(fastController.getLastDiagnostics()?.status, 'skipped');

  // Case D: Hanging Sub-API + Timeout -> automatic pass-through at deadline
  customTimeoutMs = 90;
  const tTimeoutStart = Date.now();
  await sendUserSentence();
  const timeoutElapsed = Date.now() - tTimeoutStart;
  assert.ok(timeoutElapsed >= 65 && timeoutElapsed < 600, `超时应在设定时限自动无感放行，实际耗时 ${timeoutElapsed}ms`);
  assert.equal(fastController.getLastDiagnostics()?.status, 'timeout');

  // Case E: Audit regression checks:
  //   (1) Regenerate still triggers preSendHook even when #send_textarea holds an unsent draft
  //   (2) Historical floor fallback (selectedEntry.source === 'assistant_history') still promotes resolvedPlaceId via exclusiveFocus
  customTimeoutMs = null;
  fastSenderImpl = async () => ({
    content: '=== FAST_SEMANTIC ===\n命中候选: P01\n补充地点路径: 无\n折算时间: 无\n折算天气: 无\n=== END ===',
  });
  const prevDoc = globalThis.document;
  globalThis.document = {
    getElementById: id => (id === 'send_textarea' ? { value: '半句还没发出的草稿' } : null),
  };
  const origPrepareReq = prepareUserData.prepareRequest;
  prepareUserData.prepareRequest = async (_msgs, _settings, opts = {}) => {
    capturedPreparedCalls.push({ focusPlaceId: opts.focusPlaceId || '', exclusiveFocus: Boolean(opts.exclusiveFocus) });
    if (opts.focusPlaceId === 'place:kinokuniya' && opts.exclusiveFocus) {
      return {
        directPlaceIds: ['place:kinokuniya'],
        placeMatchDiagnostics: {
          directPlaceIds: ['place:kinokuniya'],
          selectedEntry: { source: 'current_user' },
          matches: [{ id: 'place:kinokuniya', displayName: '纪伊国屋书店新宿本店' }],
        },
      };
    }
    // Simulate historical floor fallback when literal user text did not match reserve/special candidate directly
    return {
      directPlaceIds: ['place:old_history_shimokita'],
      placeMatchDiagnostics: {
        directPlaceIds: ['place:old_history_shimokita'],
        selectedEntry: { source: 'assistant_history' },
        matches: [{ id: 'place:old_history_shimokita', displayName: '下北泽' }],
      },
    };
  };
  try {
    capturedPreparedCalls = [];
    const callsBeforeRegen = fastApiCalls.length;
    await callbacks.get('GENERATION_AFTER_COMMANDS')('swipe', {}, false);
    await callbacks.get('GENERATION_AFTER_COMMANDS')('regenerate', {}, false);
    await callbacks.get('GENERATION_AFTER_COMMANDS')('continue', {}, false);
    assert.equal(fastApiCalls.length, callsBeforeRegen, '上次超时且输入框留有草稿时，右滑、重新生成和继续均须零调用');
    assert.equal(fastController.getLastDiagnostics()?.status, 'cache_miss');
    capturedPreparedCalls = [];
    await sendUserSentence();
    assert.equal(fastApiCalls.length, callsBeforeRegen + 1, '新发信才允许快读');
    assert.equal(capturedPreparedCalls.length, 2, '历史回退命中旧楼层时应触发 focusPlaceId + exclusiveFocus 精准接管');
    assert.equal(capturedPreparedCalls[1].focusPlaceId, 'place:kinokuniya');
    assert.equal(capturedPreparedCalls[1].exclusiveFocus, true);

    // Subsequent Swipe & Regenerate on the exact same user sentence MUST hit sameSentenceCache with ZERO extra Sub-API calls!
    capturedPreparedCalls = [];
    await callbacks.get('GENERATION_AFTER_COMMANDS')('swipe', {}, false);
    await callbacks.get('GENERATION_AFTER_COMMANDS')('regenerate', {}, false);
    assert.equal(fastApiCalls.length, callsBeforeRegen + 1, '同句用户输入连续右滑 Swipe 或再次重新生成时必须直接复用缓存，零重复请求扣费');
    assert.equal(fastController.getLastDiagnostics()?.status, 'cached_applied');
    assert.ok(capturedPreparedCalls.some(c => c.focusPlaceId === 'place:kinokuniya' && c.exclusiveFocus === true));
  } finally {
    globalThis.document = prevDoc;
    prepareUserData.prepareRequest = origPrepareReq;
  }

  session.stop();
  fastController.destroy();
  assert.ok(parseSubApiCastReply('<ljworld_cast>\n高桥莲 | 在场 | 看书\n</ljworld_cast>').length === 1);
  assert.equal(parseFastSemanticReply('未收尾残片').ok, false);
});

test('Step 2B 三端浏览器（横版/电脑竖版/手机版）× 日夜双主题 DOM 校验：设置项同步与发送栏上方「正在快读语义… [跳过直接发]」', systemBrowser, async t => {
  const emptyRuntime = JSON.parse(await readFile(path.join(REPO_ROOT, 'data/empty-runtime.json'), 'utf8'));
  const results = await runLayoutCheck(
    t,
    ['desktop', 'portrait', 'mobile'],
    `
      import { ensureCastStyles } from '/src/cast-interaction-ui.js';
      import { createPreSendFastSemanticController } from '/src/cast-sub-api-runtime.js';
      import { createBaselineEngine } from '/src/baseline.js';
      import { mountSettings } from '/ui/settings.js';
      import { mountQuickControls } from '/src/quick-controls.js';
      import { createCastAnchorPlannerModal } from '/src/cast-anchor-modal.js';
      import {
        injectCompanionEntriesIntoBoundCharacterBook,
        inspectCastEnvironmentReadiness,
        patchCurrentWorldbookWithCastLocator,
      } from '/src/companion-worldbook.js';
      window.__step2bImports = {
        ensureCastStyles,
        createPreSendFastSemanticController,
        createBaselineEngine,
        mountSettings,
        mountQuickControls,
        createCastAnchorPlannerModal,
        injectCompanionEntriesIntoBoundCharacterBook,
        inspectCastEnvironmentReadiness,
        patchCurrentWorldbookWithCastLocator,
      };
    `,
    async () => {
      const check = (cond, msg) => { if (!cond) throw new Error(msg); };
      const {
        ensureCastStyles,
        createPreSendFastSemanticController,
        createBaselineEngine,
        mountSettings,
        mountQuickControls,
        createCastAnchorPlannerModal,
        injectCompanionEntriesIntoBoundCharacterBook,
        inspectCastEnvironmentReadiness,
        patchCurrentWorldbookWithCastLocator,
      } = window.__step2bImports;

      // 1) Mount Settings in current layout (desktop / portrait / mobile) and verify decluttered 常用设置 + standalone 角色定位 panel
      const emptyData = await (await fetch('/empty-runtime.json')).json();
      const engine = createBaselineEngine(emptyData);

      const storeState = {
        revision: 1,
        extensionUi: { theme: 'day', favorites: [] },
        livingJapanSettings: engine.normalizeSettings({}),
      };
      const subs = new Set();
      const store = {
        read: () => storeState,
        update: async fn => { fn(storeState); storeState.revision += 1; subs.forEach(s => s()); return storeState; },
        subscribe: fn => { subs.add(fn); return () => subs.delete(fn); },
      };

      const savedBooks = new Map([
        ['测试角色绑定书', {
          entries: {
            0: { uid: 0, comment: '【世界观】现代千叶海滨都市', content: '现代日本千叶海滨日常校园世界观。', constant: true, disable: false },
            1: { uid: 1, comment: '【春物】雪之下雪乃', content: '雪之下雪乃，总武高中学生，独居海滨公寓。', constant: false, key: ['雪乃'], disable: false },
            2: { uid: 2, comment: '【春物】比企谷八幡', content: '比企谷八幡，总武高中学生，住稻毛住宅区。', constant: false, key: ['八幡'], disable: false },
          },
        }],
      ]);
      const stContext = {
        characterId: 0,
        chatId: 'test-chat-standalone',
        characters: [{ name: '校园测试卡', data: { extensions: { world: '测试角色绑定书' } } }],
        extensionSettings: { world_info: { globalSelect: [] } },
        getWorldInfoNames: () => [...savedBooks.keys()],
        loadWorldInfo: async name => savedBooks.has(name) ? JSON.parse(JSON.stringify(savedBooks.get(name))) : null,
        saveWorldInfo: async (name, data) => { savedBooks.set(name, JSON.parse(JSON.stringify(data))); },
      };

      let pendingScopePickReq = null;
      const mockCatalog = {
        navigationRoot: 'admin:jp',
        availability: () => ({ available: true }),
        browsePage: async id => {
          if (id === 'admin:jp') return { items: [{ id: 'admin:12', name: '千叶县', kind: 'prefecture', type: '行政区', isAdministrative: true, regionCode: '12' }], total: 1, hasMore: false };
          if (id === 'admin:12') return { items: [{ id: 'admin:12106', name: '千叶市美滨区', kind: 'ward', type: '行政区', isAdministrative: true, regionCode: '12' }, { id: 'admin:12103', name: '千叶市稻毛区', kind: 'ward', type: '行政区', isAdministrative: true, regionCode: '12' }], total: 2, hasMore: false };
          if (id === 'admin:12106') return { items: [{ id: 'area:makuhari', name: '海滨幕张新都心圈', livingAreaRole: 'large', summary: '沿海新都心与高校圈', adminNodes: [{ id: 'admin:12', name: '千叶县' }, { id: 'admin:12106', name: '千叶市美滨区' }] }], total: 1, hasMore: false };
          if (id === 'admin:12103') return { items: [{ id: 'area:inage', name: '稻毛海岸生活圈', livingAreaRole: 'large', summary: '安静庶民住宅街区', adminNodes: [{ id: 'admin:12', name: '千叶县' }, { id: 'admin:12103', name: '千叶市稻毛区' }] }], total: 1, hasMore: false };
          return { items: [], total: 0, hasMore: false };
        },
        get: () => null,
        search: async () => [],
      };

      ensureCastStyles(document);
      await new Promise(r => setTimeout(r, 30));

      const castPanel = createCastAnchorPlannerModal({
        document,
        window,
        store,
        getContext: () => stContext,
        getCatalog: () => mockCatalog,
        getEngine: () => engine,
        saveSettingsPatch: async patch => {
          storeState.livingJapanSettings = engine.normalizeSettings({ ...storeState.livingJapanSettings, ...patch });
          storeState.revision += 1;
          subs.forEach(s => s());
        },
        patchCurrentWorldbook: opts => patchCurrentWorldbookWithCastLocator(stContext, { doc: document, ...opts }),
        injectBoundCharacterWorldbook: opts => injectCompanionEntriesIntoBoundCharacterBook(stContext, { doc: document, ...opts }),
        inspectEnvironmentReadiness: () => inspectCastEnvironmentReadiness(stContext, {
          doc: document,
          castSourceMode: storeState.livingJapanSettings.castSourceMode,
          masterEnabled: storeState.livingJapanSettings.masterEnabled,
          castTrackingEnabled: storeState.livingJapanSettings.castTrackingEnabled,
        }),
        beginScopePick: async req => { pendingScopePickReq = req; },
      });

      const layout = document.body.dataset.layout || 'desktop';
      let lastAskArgs = null;
      const ui = {
        layout: layout === 'desktop' ? 'desktop' : 'portrait',
        engine,
        esc: s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
        notify: () => {},
        ask: async args => { lastAskArgs = args; return 'cancel'; },
        state: { selected: null, regionCode: '00' },
        bridge: {
          store,
          engine,
          catalog: mockCatalog,
          context: stContext,
          phoneLayoutOnly: layout === 'mobile',
          subscribe: fn => store.subscribe(fn),
          openCastPanel: () => castPanel.open({ initialTab: 'settings' }),
          openCastAnchorPlanner: () => castPanel.open({ initialTab: 'anchors' }),
          patchCurrentWorldbook: opts => patchCurrentWorldbookWithCastLocator(stContext, { doc: document, ...opts }),
          injectBoundCharacterWorldbook: opts => injectCompanionEntriesIntoBoundCharacterBook(stContext, { doc: document, ...opts }),
          inspectEnvironmentReadiness: () => inspectCastEnvironmentReadiness(stContext, {
            doc: document,
            castSourceMode: storeState.livingJapanSettings.castSourceMode,
            masterEnabled: storeState.livingJapanSettings.masterEnabled,
            castTrackingEnabled: storeState.livingJapanSettings.castTrackingEnabled,
          }),
          session: {
            engine,
            refresh: async () => {},
            runtime: {
              saveSettings: async next => {
                storeState.livingJapanSettings = engine.normalizeSettings(next);
                storeState.revision += 1;
                subs.forEach(s => s());
              },
            },
          },
        },
      };

      const settingsMod = mountSettings(ui);
      const rootEl = document.getElementById(layout === 'desktop' ? 'set12Content' : 'settingsScroll');
      check(Boolean(rootEl), '设置容器应存在');

      const isFullCastLayout = layout === 'desktop' || layout === 'mobile';

      if (isFullCastLayout) {
        // Desktop & Mobile Narrow: full 3 groups (角色定位与故事视角 / 聊天读取与时间地点识别 / 多渠道副接口预设库) + mode auto-collapse
        check(Boolean(rootEl.querySelector('#lj-settings-cast-group')), `${layout} 必须渲染「角色定位与故事视角」分组`);
        check(Boolean(rootEl.querySelector('#lj-settings-chatread-group')), `${layout} 必须渲染「聊天读取与时间地点识别」分组`);
        check(Boolean(rootEl.querySelector('#lj-settings-subapi-group')), `${layout} 必须渲染「多渠道副接口预设库」分组`);
        check(Boolean(rootEl.querySelector('[data-settings-action="open-cast-panel"]')), `${layout} 必须提供角色常驻据点打开按钮`);
        check(!rootEl.querySelector('[data-subapi-slot="postReplyCast"]'), '正文顺带模式下不应展开后台记录角色位置副接口行');

        // Switch to sub_api mode -> postReplyCast slot row expands; switch to off -> sub-rows auto-collapse
        rootEl.querySelector('[data-settings-action="set-cast-mode"][data-cast-mode="sub_api"]').click();
        await new Promise(r => setTimeout(r, 25));
        check(storeState.livingJapanSettings.castSourceMode === 'sub_api', '点击独立副接口应切换为 sub_api');
        check(Boolean(rootEl.querySelector('[data-subapi-slot="postReplyCast"]')), '切到独立副接口后必须自动展开后台角色位置副接口选择框');

        rootEl.querySelector('[data-settings-action="set-cast-mode"][data-cast-mode="off"]').click();
        await new Promise(r => setTimeout(r, 25));
        check(storeState.livingJapanSettings.castTrackingEnabled === false, '点击关闭应停用角色定位');
        check(!rootEl.querySelector('[data-settings-common="castNarrativeIdentity"]'), '关闭角色定位后故事视角与远楼层子项必须自动收起');

        // Toggle fuzzy time/place recognition -> fuzzyTimePlace slot + wait timeout auto-expand
        const fuzzyBtn = rootEl.querySelector('button[data-settings-common="preSendFastSemanticEnabled"]');
        check(Boolean(fuzzyBtn && fuzzyBtn.getAttribute('aria-pressed') === 'false'), '模糊时间与地点辅助识别默认应关闭');
        fuzzyBtn.click();
        await new Promise(r => setTimeout(r, 25));
        check(storeState.livingJapanSettings.preSendFastSemanticEnabled === true, '点击开关应开启模糊时间与地点辅助识别');
        check(Boolean(rootEl.querySelector('[data-subapi-slot="fuzzyTimePlace"]')), '开启模糊识别后必须展开其专属副接口与等待秒数');
      } else {
        // PC Vertical ('portrait' without phoneLayoutOnly): strictly browsing-focused per 2026-12-08 拍板记录(1), no multi-channel preset drawers
        check(!rootEl.querySelector('#lj-settings-subapi-group'), '电脑竖版仅承载聊天侧栏浏览职责，不应平铺多渠道副接口预设抽屉');
        check(Boolean(rootEl.querySelector('[data-settings-action="open-cast-panel"]')), '电脑竖版仍保留打开常驻据点入口');
      }

      // 1B) Verify Quick Controls syncs immediately back into Settings auto-collapse!
      const quickMenuHost = document.createElement('div');
      document.body.appendChild(quickMenuHost);
      let quickOpenedPanel = 0;
      const quickCtrl = mountQuickControls(quickMenuHost, {
        store,
        host: {
          getMode: () => 'simple',
          setMode: () => {},
          openPanel: () => {},
          openCastPanel: () => { quickOpenedPanel += 1; void castPanel.open(); },
        },
      });
      // Re-enable inline cast mode from Quick Controls -> Settings must auto-expand cast group rows!
      quickMenuHost.querySelector('[data-cast-mode="inline"]').click();
      await new Promise(r => setTimeout(r, 30));
      check(storeState.livingJapanSettings.castTrackingEnabled === true && storeState.livingJapanSettings.castSourceMode === 'main_tag', '快捷控制菜单应同步切回正文顺带模式');
      if (isFullCastLayout) {
        check(Boolean(rootEl.querySelector('[data-settings-common="castNarrativeIdentity"]')), '从快捷菜单开启角色定位后，常用设置必须实时同步展开子项');
      }

      // 1C) Verify 设置 -> 资料与管理 -> 配套世界书 foolproof ask dialog when global worldbook/{{livingjapan}} is missing
      settingsMod.openTab('backup');
      await new Promise(r => setTimeout(r, 20));
      const patchBtnInBackup = rootEl.querySelector('[data-settings-action="patch-companion-worldbook"]');
      check(Boolean(patchBtnInBackup), '资料与管理页必须包含一键补入世界书条目按钮');
      patchBtnInBackup.click();
      await new Promise(r => setTimeout(r, 30));
      check(Boolean(lastAskArgs && lastAskArgs.title.includes('未挂全局世界书')), '未挂全局世界书时点补入必须弹出防呆选择提醒');
      check(lastAskArgs.choices.some(c => c.id === 'inject_bound'), '防呆提醒必须提供跳过全局直接注入当前绑定角色书选项');
      settingsMod.openTab('common');

      // 1D) Open redesigned standalone 角色常驻据点 modal (#living-japan-anchor-dialog) via Quick Controls
      const quickCastBtn = quickMenuHost.querySelector('[data-quick-open-cast-panel]');
      check(Boolean(quickCastBtn), '快捷菜单必须包含角色常驻据点快捷入口');
      quickCastBtn.click();
      await new Promise(r => setTimeout(r, 50));
      check(quickOpenedPanel === 1, '点击快捷菜单常驻据点入口应拉起独立面板');

      const dlg = document.getElementById('living-japan-anchor-dialog');
      check(Boolean(dlg && dlg.open), '独立角色常驻据点面板必须以原生 showModal 打开');

      // Top 1-line environment health bar -> click 1-click inject into bound character worldbook -> turns green ready!
      const injectBtn = dlg.querySelector('[data-anchor-action="fix-inject-bound"]');
      check(Boolean(injectBtn), '缺 {{livingjapan}} 时顶部健康条必须提供直接补入当前角色书按钮');
      injectBtn.click();
      await new Promise(r => setTimeout(r, 50));
      check(Boolean(dlg.querySelector('.lj-cmodal-envbar.is-ok') && dlg.textContent.includes('测试角色绑定书')), '直接补入当前角色书后顶部健康条应立即收为单行绿色就绪态');

      // Enter AI 3-Step Wizard -> Step 1: Reader subpage scrollTop preservation & Step 2 main-panel region scope linkage!
      dlg.querySelector('[data-anchor-action="enter-wizard"]').click();
      await new Promise(r => setTimeout(r, 40));
      const firstReaderBtn = dlg.querySelector('[data-anchor-action="open-reader"]');
      check(Boolean(firstReaderBtn), '步骤①条目行必须提供 [看全文 ↗] 独立阅读子页按钮');
      const readKey = firstReaderBtn.dataset.entryKey;
      const bodyEl = dlg.querySelector('.lj-cmodal-body');
      bodyEl.scrollTop = 0;
      firstReaderBtn.click();
      await new Promise(r => setTimeout(r, 25));
      check(dlg.textContent.includes('确认并返回原滚动位置'), '点看全文应切入面板内独立全文阅读子页');
      dlg.querySelector('[data-anchor-action="set-entry-role"][data-role="char"]').click();
      await new Promise(r => setTimeout(r, 15));
      dlg.querySelector('.lj-cmodal-foot .is-primary').click();
      await new Promise(r => setTimeout(r, 25));
      check(Boolean(dlg.querySelector(`.lj-cmodal-entry-row.is-last-read[data-entry-key="${readKey}"]`)), '从全文阅读子页返回后必须高亮刚读完的条目行');

      // Advance to Step 2 -> verify Stage Projection toggle & Main-panel Focus Scope Pick round-trip
      dlg.querySelector('[data-anchor-action="step1-next"]').click();
      await new Promise(r => setTimeout(r, 40));
      check(Boolean(dlg.querySelector('[data-anchor-action="set-stage-projection"][data-proj="project"]')), '步骤②必须提供迁入／投射至当前地图舞台切换');
      const linkBtn = dlg.querySelector('[data-anchor-action="jump-main-scope-pick"]');
      check(Boolean(linkBtn), '步骤②必须提供跳去主面板地区页勾选行政区的专注联动按钮');
      linkBtn.click();
      await new Promise(r => setTimeout(r, 20));
      check(!dlg.open && Boolean(pendingScopePickReq), '点主面板选地区时独立弹窗应暂时让出主面板');
      await pendingScopePickReq.onPicked(['admin:12106', 'admin:12103']);
      await new Promise(r => setTimeout(r, 30));
      check(dlg.open && dlg.textContent.includes('千叶市美滨区') && dlg.textContent.includes('千叶市稻毛区'), '主面板选完地区返回后应带回所选市区标签');

      // Temporary close via ✕ preserves wizard draft state on reopen!
      dlg.querySelector('[data-anchor-action="hide-modal"]').click();
      await new Promise(r => setTimeout(r, 20));
      check(!dlg.open, '点 ✕ 应暂收窗口');
      await castPanel.open();
      await new Promise(r => setTimeout(r, 20));
      check(dlg.open && dlg.textContent.includes('千叶市美滨区'), '暂收重开后必须 100% 保留未完选址草稿与步骤进度');

      castPanel.destroy();
      quickCtrl.destroy();
      quickMenuHost.remove();

      // 2) Verify above-composer gentle bar in both Day and Night themes across all 3 layouts
      storeState.livingJapanSettings.preSendFastSemanticEnabled = true;
      const hostWrap = document.createElement('div');
      hostWrap.innerHTML = '<form id="send_form"><textarea id="send_textarea"></textarea><button type="button" id="send_but">发</button></form>';
      document.body.appendChild(hostWrap);
      ensureCastStyles(document);
      await new Promise(r => setTimeout(r, 30));

      const ctrl = createPreSendFastSemanticController({
        document,
        getContext: () => ({ chat: [] }),
        getStore: () => store,
        getEngine: () => engine,
        getCatalog: () => null,
        tracker: { getState: () => ({}) },
        customSender: () => new Promise(() => {}),
      });

      const pendingDay = ctrl.runPreSend({
        userMessageConfirmed: true,
        chat: [{ is_user: true, mes: '下周六傍晚回老地方' }],
        requestType: 'normal',
      });
      // Supersede immediately with a second runPreSend and confirm the status bar remains visible after microtasks!
      const pendingDay2 = ctrl.runPreSend({
        userMessageConfirmed: true,
        chat: [{ is_user: true, mes: '下周日傍晚回老地方' }],
        requestType: 'normal',
      });
      const supersededOut = await pendingDay;
      check(supersededOut.status === 'superseded', '被抢占的旧请求应返回 superseded');
      await new Promise(r => setTimeout(r, 25));
      const bar = document.getElementById('living-japan-fast-semantic-bar');
      check(Boolean(bar && !bar.hidden), '新一轮抢占旧一轮后，快读语义提示条必须持续可见而不被旧 finally 误藏');
      check(bar.nextElementSibling?.id === 'send_form', '提示条须紧贴 #send_form 正上方');
      check(bar.textContent.includes('正在辅助识别模糊时间与地点…') && bar.textContent.includes('[跳过直接发]'), '提示条文案不符');
      check(bar.dataset.theme === 'day', '日间主题应为 day');

      bar.querySelector('[data-fast-semantic-skip]').click();
      const resDay = await pendingDay2;
      check(resDay.status === 'skipped' && bar.hidden === true, '点跳过应立即放行并收起提示条');

      storeState.extensionUi.theme = 'night';
      const pendingNight = ctrl.runPreSend({
        userMessageConfirmed: true,
        chat: [{ is_user: true, mes: '除夕夜去神社参拜' }],
        requestType: 'normal',
        timeoutMsOverride: 75,
      });
      await new Promise(r => setTimeout(r, 15));
      check(!bar.hidden && bar.dataset.theme === 'night', '夜间主题下提示条应同步为 night');
      const resNight = await pendingNight;
      check(resNight.status === 'timeout' && bar.hidden === true, '超时应自动放行并收起提示条');

      ctrl.destroy();
      settingsMod.destroy?.();
    },
    { '/empty-runtime.json': emptyRuntime },
  );

  assert.deepEqual(results, ['ok', 'ok', 'ok']);
});

test('分步世界书与大生活带下钻引擎：蓝灯/绿灯按需勾选防塞爆、库存世界书读取、排除 49 万街角储备小店、多候选点选与多批累积合并', async () => {
  // 0) Thinking-model reasoning exhaustion diagnostic
  const exhausted = validateStructuredClosure('', { requireEndMarker: true, hasReasoningOnly: true });
  assert.equal(exhausted.ok, false);
  assert.equal(exhausted.reason, 'reasoning_exhausted');
  assert.match(exhausted.message, /思考阶段耗尽/);

  // 1) Multi-route giant worldbook simulation (MVU system blue + route world blue + green character details + grey disabled + extra inventory book)
  const rawMainBook = {
    entries: {
      0: { uid: 0, comment: '世界观_2018年日本校园背景', content: '现代日本高中日常舞台。', constant: true, disable: false, order: 10 },
      1: { uid: 1, comment: '[mvu_update]变量输出格式', content: 'x'.repeat(4200), constant: true, disable: false, order: 100 },
      2: { uid: 2, comment: '好感度系统_普通难度', content: 'y'.repeat(2000), constant: true, disable: false, order: 25 },
      3: { uid: 3, comment: '春物线_学院背景', content: '总武高等学校位于千叶市美滨区海滨新都心。', constant: true, disable: false, order: 35 },
      4: { uid: 4, comment: '春物线_角色详情_雪之下雪乃', key: ['雪之下雪乃', '雪乃'], content: '独自居住在海滨幕张高层公寓，总武高中侍奉部部长，喜欢看书与红茶。', constant: false, disable: false, order: 50 },
      5: { uid: 5, comment: '春物线_角色详情_比企谷八幡', key: ['比企谷八幡'], content: '与家人住在千叶市稻毛一带普通住宅，骑车或乘电车去总武高中。', constant: false, disable: false, order: 51 },
      6: { uid: 6, comment: '青猪线_角色详情_樱岛麻衣', key: ['樱岛麻衣'], content: '居住在神奈川县藤泽市沿海公寓，峰原高中三年级学生。', constant: false, disable: false, order: 52 },
      7: { uid: 7, comment: '青猪线_角色详情_梓川咲太', key: ['梓川咲太'], content: '住在藤泽车站周边公寓，在家庭餐厅打工。', constant: false, disable: false, order: 53 },
      8: { uid: 8, comment: '败犬线_角色详情_八奈见杏菜', key: ['八奈见杏菜'], content: '贪吃的高中女生。', constant: false, disable: false, order: 54 },
      9: { uid: 9, comment: '邻家天使线_角色简介', key: ['椎名真昼'], content: '未开启线路。', constant: false, disable: true, order: 55 },
    },
  };
  const extraInventoryBook = {
    entries: {
      0: { uid: 0, comment: '自备人物补充_一色彩羽', key: ['一色彩羽'], content: '总武高中学生会长，住在海滨幕张周边。', constant: false, disable: false, order: 10 },
    },
  };

  const fakeCtx = {
    characterId: 0,
    characters: [{
      name: '校园恋爱综漫2.41 二创',
      avatar: 'anthology.png',
      description: '',
      data: { extensions: { world: '综漫主世界书' } },
    }],
    getWorldInfoNames: () => ['综漫主世界书', '玩家库存补充书'],
    loadWorldInfo: async name => {
      if (name === '综漫主世界书') return rawMainBook;
      if (name === '玩家库存补充书') return extraInventoryBook;
      return null;
    },
  };

  const wbCat = await readCharacterWorldbookCatalog(fakeCtx, {
    includePersona: false,
    additionalBooks: ['玩家库存补充书'],
    doc: null,
  });

  // Never mutated original constant/disable flags!
  assert.equal(rawMainBook.entries[4].constant, false, '严禁擅自把绿灯条目改成蓝灯');
  assert.equal(rawMainBook.entries[9].disable, true, '严禁擅自开启灰灯条目');
  assert.ok(wbCat.availableWorldbooks.includes('玩家库存补充书'));
  assert.ok(wbCat.entries.some(e => e.comment === '自备人物补充_一色彩羽' && e.light === 'green'));
  // Anti-explosion defaults: MVU & affection system entries NOT checked; >4 character pool starts at 0 checked!
  assert.equal(wbCat.defaultWorldKeys.some(k => k.endsWith('::1') || k.endsWith('::2')), false, '系统变量与好感度条目绝不能默认勾选');
  assert.ok(wbCat.defaultWorldKeys.includes('综漫主世界书::0'), '紧凑世界观条目可温和预选');
  assert.equal(wbCat.defaultCharKeys.length, 0, '多角色大世界书默认不强塞全员，由玩家分批勾选 1~5 人');
  assert.ok(wbCat.routeGroups.some(g => g.name === '春物线'), '应自动识别多线路前缀供一键筛出');

  // 2) Mock multi-prefecture catalog WITH realistic `navigation-region` layer (`关东地方` installed, `北海道地方` uninstalled)
  //    + formal venues (with & without 1-line summary) + hydrated `isReserve: true` street-corner noise
  const kantoNav = { id: 'NAV_KANTO', name: '关东地方', kind: 'navigation-region', isNavigation: true, browseOnly: true, regionCodes: ['12', '13', '14'], hasChildren: true, childCount: 2 };
  const hokkaidoNav = { id: 'NAV_HOK', name: '北海道地方', kind: 'navigation-region', isNavigation: true, browseOnly: true, regionCodes: ['01'], hasChildren: true, childCount: 1 };
  const chibaPref = { id: 'PREF_12', name: '千叶县', kind: 'prefecture', regionCode: '12', isAdministrative: true, type: '行政区', hasChildren: true, childCount: 1 };
  const kanagawaPref = { id: 'PREF_14', name: '神奈川县', kind: 'prefecture', regionCode: '14', isAdministrative: true, type: '行政区', hasChildren: true, childCount: 1 };
  const chibaCity = { id: 'CITY_CHB', name: '千叶市', kind: 'city', isAdministrative: true, type: '行政区', hasChildren: true, childCount: 1 };
  const mihamaWard = {
    id: 'WARD_MHM', name: '美滨区', kind: 'ward', isAdministrative: true, type: '行政区', hasChildren: true, childCount: 1,
    adminNodes: [chibaPref, chibaCity, { id: 'WARD_MHM', name: '美滨区', kind: 'ward' }],
  };
  const fujisawaCity = {
    id: 'CITY_FJS', name: '藤泽市', kind: 'city', isAdministrative: true, type: '行政区', hasChildren: true, childCount: 1,
    adminNodes: [kanagawaPref, { id: 'CITY_FJS', name: '藤泽市', kind: 'city' }],
  };

  const makuhariLarge = {
    id: 'LA_MKH', name: '海滨幕张新都心', kind: 'life_area', livingAreaRole: 'large', hasChildren: true, childCount: 2,
    summary: '沿海填海新都心与大型商业高层住区，毗邻海滨幕张站与海滨公园',
    adminNodes: mihamaWard.adminNodes,
  };
  const makuhariStationSub = {
    id: 'SA_MKH_S', name: '海滨幕张站前一带', kind: 'life_area', livingAreaRole: 'small', hasChildren: true, childCount: 4,
    summary: '站前天桥连廊串联商业商场与高层住宅街',
    adminNodes: mihamaWard.adminNodes,
    related: [{ id: makuhariLarge.id, kind: 'within' }],
  };
  const utaseSub = {
    id: 'SA_MKH_U', name: '幕张海滨打濑住宅街', kind: 'life_area', livingAreaRole: 'small', hasChildren: true, childCount: 2,
    summary: '欧风街区规划的中高层静谧公寓区',
    adminNodes: mihamaWard.adminNodes,
    related: [{ id: makuhariLarge.id, kind: 'within' }],
  };

  const aeonMall = {
    id: 'P_AEON', name: '永旺梦乐城幕张新都心', kind: 'facility',
    peer: { type: '大型综合商业设施', materialTypeId: 'in.complex-amenities.mall-building.shopping-mall' },
    summary: '海滨超大型商业综合体，内设红茶杂货铺、宠物用品区与大型书店',
    body: '【五千字商场长正文绝不能发给副接口】',
    ref: { path: 'data/national/canonical/place-tables/official/12106.json.gz' },
    adminNodes: mihamaWard.adminNodes,
    related: [{ id: makuhariStationSub.id, kind: 'within' }],
  };
  const makuhariHigh = {
    id: 'P_HIGH', name: '千叶县立幕张综合高等学校', kind: 'facility',
    peer: { type: '初中与高中校园', materialTypeId: 'in.education.middle-high.middle-high-school' },
    summary: '', // School with NO 1-line summary — must still appear in compact category+name list!
    ref: { path: 'data/national/canonical/place-tables/official/12106.json.gz' },
    adminNodes: mihamaWard.adminNodes,
    related: [{ id: makuhariStationSub.id, kind: 'within' }],
  };
  const seasidePark = {
    id: 'P_SEAPARK', name: '幕张海滨公园', kind: 'poi',
    peer: { type: '海滨与临海综合公园', materialTypeId: 'ex.park-garden.urban-park.comprehensive-park' },
    summary: '面向东京湾的开阔草坪与海风步道公园',
    ref: { path: 'data/national/canonical/place-tables/official/12106.json.gz' },
    adminNodes: mihamaWard.adminNodes,
    related: [{ id: utaseSub.id, kind: 'within' }],
  };
  const reserveNoiseShop = {
    id: 'P_RES_NOISE', name: '街角储备无名干洗店999号', kind: 'poi',
    peer: { type: '洗衣店', materialTypeId: 'in.daily-commerce.service.laundry' },
    isReserve: true,
    adminNodes: mihamaWard.adminNodes,
    related: [{ id: makuhariStationSub.id, kind: 'within' }],
  };

  const fujisawaLarge = {
    id: 'LA_FJS', name: '藤泽站与湘南沿线', kind: 'life_area', livingAreaRole: 'large', hasChildren: true, childCount: 1,
    summary: 'JR与江之电交汇的湘南通勤住宅与海岸生活带',
    adminNodes: fujisawaCity.adminNodes,
  };
  const fujisawaSub = {
    id: 'SA_FJS_1', name: '藤泽站南口一带', kind: 'life_area', livingAreaRole: 'small', hasChildren: true, childCount: 2,
    adminNodes: fujisawaCity.adminNodes,
    related: [{ id: fujisawaLarge.id, kind: 'within' }],
  };
  const dennyRest = {
    id: 'P_DENNY', name: 'Denny\'s藤泽南口店', kind: 'poi',
    peer: { type: '家庭餐厅', materialTypeId: 'in.dining.western-casual.family-restaurant' },
    summary: '车站南口常有高中生复习与打工的24小时家庭餐厅',
    ref: { path: 'data/national/canonical/place-tables/official/14205.json.gz' },
    adminNodes: fujisawaCity.adminNodes,
    related: [{ id: fujisawaSub.id, kind: 'within' }],
  };

  const byId = new Map([
    [chibaPref.id, chibaPref], [kanagawaPref.id, kanagawaPref], [chibaCity.id, chibaCity],
    [mihamaWard.id, mihamaWard], [fujisawaCity.id, fujisawaCity],
    [makuhariLarge.id, makuhariLarge], [makuhariStationSub.id, makuhariStationSub], [utaseSub.id, utaseSub],
    [aeonMall.id, aeonMall], [makuhariHigh.id, makuhariHigh], [seasidePark.id, seasidePark], [reserveNoiseShop.id, reserveNoiseShop],
    [fujisawaLarge.id, fujisawaLarge], [fujisawaSub.id, fujisawaSub], [dennyRest.id, dennyRest],
  ]);
  const tree = new Map([
    ['navigation:root', [kantoNav, hokkaidoNav]],
    [kantoNav.id, [chibaPref, kanagawaPref]],
    [chibaPref.id, [chibaCity]],
    [chibaCity.id, [mihamaWard]],
    [mihamaWard.id, [makuhariLarge]],
    [makuhariLarge.id, [makuhariStationSub, utaseSub]],
    [makuhariStationSub.id, [aeonMall, makuhariHigh, reserveNoiseShop]],
    [utaseSub.id, [seasidePark]],
    [kanagawaPref.id, [fujisawaCity]],
    [fujisawaCity.id, [fujisawaLarge]],
    [fujisawaLarge.id, [fujisawaSub]],
    [fujisawaSub.id, [dennyRest]],
  ]);
  const mockCat = {
    navigationRoot: 'navigation:root',
    availability: code => ({ available: code === '12' || code === '13' || code === '14' }),
    get: id => byId.get(id) || null,
    resolve: async id => byId.get(id) || null,
    browsePage: async (id, opts = {}) => {
      let items = tree.get(id) || [];
      if (opts.administrativeOnly) items = items.filter(n => n.isAdministrative && !n.isNavigation && !n.browseOnly);
      return { items, total: items.length, hasMore: false };
    },
  };

  const scopeIdx = await inspectSpatialRegionScopes(mockCat);
  assert.equal(scopeIdx.groups.length, 2, '应自动剥离关东地方大区壳并排除未安装的北海道地方');
  assert.deepEqual(scopeIdx.groups.map(g => g.name), ['千叶县', '神奈川县']);
  assert.ok(scopeIdx.scopeById.has(mihamaWard.id), '政令指定都市千叶市必须展开到美滨区末级行政区');

  // Batch 1: Pick ONLY 雪之下雪乃 (green-light entry!) + 美滨区 scope
  const loadedChiba = await loadLargeAreasForScopes(mockCat, [mihamaWard.id], { scopeIndex: scopeIdx });
  assert.equal(loadedChiba.areas.length, 1);
  assert.match(loadedChiba.areas[0].summary, /沿海填海新都心/);

  const worldPick = wbCat.entries.filter(e => e.uid === 0 || e.uid === 3);
  const yukinoEntry = wbCat.entries.filter(e => e.comment.includes('雪之下雪乃'));

  let step1PromptSeen = '';
  const step1Out = await suggestCharacterLargeAreas({
    worldEntries: worldPick,
    characterEntries: yukinoEntry,
    selectedAreas: loadedChiba.areas,
    customSender: async ({ messages }) => {
      step1PromptSeen = messages.map(m => m.content).join('\n');
      return [
        'WARN: 无',
        '=== CHAR_AREA ===',
        '角色全名: 雪之下雪乃',
        '画像提炼: 总武高中二年级学生，独居海滨高层公寓，爱看书与红茶',
        '推荐大带: A01（海滨幕张新都心契合原设高层公寓与沿海高中校区）',
        '=== END ===',
      ].join('\n');
    },
  });
  assert.match(step1PromptSeen, /雪之下雪乃/, '绿灯角色条目勾选后必须送入分析');
  assert.doesNotMatch(step1PromptSeen, /好感度系统|变量输出格式|樱岛麻衣/, '未勾选的系统条目与其他线路角色绝不塞入');
  assert.equal(step1Out.characters.length, 1);
  assert.equal(step1Out.characters[0].recommendations[0].code, 'A01');

  // Verify Hybrid Compact Drilldown Directory (A1): excludes /reserve/ shop, includes summary venues + compact category list (school!)
  const drill = await buildHybridAreaDrilldownDirectory(mockCat, loadedChiba.areas);
  assert.doesNotMatch(drill.text, /街角储备无名干洗店999号/, '必须 100% 排除 49 万街角储备小店');
  assert.doesNotMatch(drill.text, /五千字商场长正文/, '严禁夹带长正文');
  assert.match(drill.text, /永旺梦乐城幕张新都心 \| 大型综合商业设施 \| 海滨超大型商业综合体/, '带一句话介绍的地点须保留分类与一句话介绍');
  assert.match(drill.text, /【初中与高中校园】P\d+ 千叶县立幕张综合高等学校/, '无介绍的正式库学校须保留在紧凑分类：名字清单中');
  assert.ok(drill.stats.estTokens < 10000, '单次下钻用量必须稳控在个位数万 Token 以内');

  const candOut = await proposeCharacterAnchorCandidates({
    catalog: mockCat,
    targetCharacters: [{ name: '雪之下雪乃', profile: step1Out.characters[0].profile, boundAreaLabels: [loadedChiba.areas[0].label] }],
    selectedAreas: loadedChiba.areas,
    customSender: async ({ messages }) => {
      const dirText = messages[1].content;
      const b1 = /\[(B\d+)\]\s*千叶县·千叶市·美滨区·海滨幕张站前一带/u.exec(dirText)?.[1] || 'B01';
      const b2 = /\[(B\d+)\]\s*千叶县·千叶市·美滨区·幕张海滨打濑住宅街/u.exec(dirText)?.[1] || 'B02';
      const pHigh = /(P\d+)\s+千叶县立幕张综合高等学校/u.exec(dirText)?.[1] || 'P002';
      const pMall = /\*\s*(P\d+)\s*\|\s*永旺梦乐城幕张新都心/u.exec(dirText)?.[1] || 'P001';
      const pPark = /\*\s*(P\d+)\s*\|\s*幕张海滨公园/u.exec(dirText)?.[1] || 'P003';
      return [
        '=== CANDIDATES ===',
        '角色全名: 雪之下雪乃',
        '单位类型: 学校',
        `住处候选1: ${b1} | 站前高层公寓高层独居`,
        `住处候选2: ${b2} | 打濑静谧海风公寓街区`,
        `学校或工作候选1: ${pHigh} | 就读的沿海高中校区`,
        `常去候选1: ${pMall} | 放学买红茶茶叶与猫粮`,
        `常去候选2: ${pPark} | 傍晚安静散步吹海风`,
        '=== END ===',
      ].join('\n');
    },
  });

  assert.equal(candOut.candidateSets.length, 1);
  const yukinoCand = candOut.candidateSets[0];
  assert.equal(yukinoCand.homeCandidates.length, 2);
  // Player picks Candidate 2 (打濑住宅街) for home!
  yukinoCand.selectedHomeIdx = 1;
  let accumulated = mergeCharacterAnchors([], [materializeCandidateSelection(yukinoCand)]);
  assert.equal(accumulated.length, 1);
  assert.equal(accumulated[0].home.path, '千叶县·千叶市·美滨区·幕张海滨打濑住宅街');
  assert.equal(accumulated[0].workOrSchool.path, '千叶县·千叶市·美滨区·海滨幕张站前一带·千叶县立幕张综合高等学校');

  // Batch 2: Analyze 青猪线 梓川咲太 in 藤泽市 -> merges into accumulated list WITHOUT wiping 雪之下雪乃!
  const loadedFujisawa = await loadLargeAreasForScopes(mockCat, [fujisawaCity.id], { scopeIndex: scopeIdx });
  const sakutaCandOut = await proposeCharacterAnchorCandidates({
    catalog: mockCat,
    targetCharacters: [{ name: '梓川咲太', profile: '峰原高中学生，在家庭餐厅打工', boundAreaLabels: [loadedFujisawa.areas[0].label] }],
    selectedAreas: loadedFujisawa.areas,
    customSender: async () => [
      '=== CANDIDATES ===',
      '角色全名: 梓川咲太',
      '单位类型: 工作',
      '住处候选1: B01 | 离藤泽站步行十分钟的公寓',
      '学校或工作候选1: P001 | 放学后排班打工的家庭餐厅',
      '常去候选1: P001 | 和朋友碰头喝饮料聊近况',
      '=== END ===',
    ].join('\n'),
  });
  accumulated = mergeCharacterAnchors(accumulated, [materializeCandidateSelection(sakutaCandOut.candidateSets[0])]);
  assert.equal(accumulated.length, 2, '第二批角色选定后必须与第一批角色自动累积合并，不冲掉已配好的雪之下雪乃');
  assert.equal(accumulated[0].name, '雪之下雪乃');
  assert.equal(accumulated[1].name, '梓川咲太');
  assert.equal(accumulated[1].workOrSchool.path, '神奈川县·藤泽市·藤泽站南口一带·Denny\'s藤泽南口店');
});

test('Section 12 多渠道副接口预设库、密钥隔离、拉取模型列表、SSE 流式心跳与非流式自动回退', async () => {
  const memStorage = (() => {
    const m = new Map();
    return {
      getItem: k => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => { m.set(k, String(v)); },
      removeItem: k => { m.delete(k); },
    };
  })();

  const presets = normalizeSubApiPresets([
    { id: 'ds_fast', name: 'DeepSeek 快读', url: 'https://api.deepseek.example/v1', model: 'deepseek-chat', apiKey: 'sk-should-be-stripped' },
    { id: 'gemini_think', name: 'Gemini 选址', url: 'https://api.gemini.example/v1beta/openai', model: 'gemini-2.5-pro', borrowPresetFrame: true },
  ]);
  assert.equal(presets.length, 2);
  assert.equal('apiKey' in presets[0], false, '预设配置对象严禁保留明文 apiKey 以免混入个人备份 JSON');

  writeSubApiPresetKey('ds_fast', 'sk-ds-secret', memStorage);
  writeSubApiPresetKey('gemini_think', 'sk-gm-secret', memStorage);
  assert.equal(readSubApiPresetKey('ds_fast', memStorage), 'sk-ds-secret');
  assert.equal(readSubApiPresetKey('gemini_think', memStorage), 'sk-gm-secret');

  const bindings = normalizeSubApiBindings({
    anchorPlanner: 'custom:gemini_think',
    postReplyCast: 'st_profile:tavern-flash',
    fuzzyTimePlace: 'custom:ds_fast',
    authorWorkbench: 'st_profile:__active__', // '__active__' ("跟随当前主聊天") must be rejected!
  }, presets);
  assert.equal(bindings.anchorPlanner, 'custom:gemini_think');
  assert.equal(bindings.postReplyCast, 'st_profile:tavern-flash');
  assert.equal(bindings.fuzzyTimePlace, 'custom:ds_fast');
  assert.equal(bindings.authorWorkbench, '', '明确失效的多渠道绑定必须清空，等待重新选择');

  const resolvedPlanner = resolveSubApiSlotConfig({ subApiPresets: presets, subApiBindings: bindings }, 'anchorPlanner', null, memStorage);
  assert.equal(resolvedPlanner.config.mode, 'custom_direct');
  assert.equal(resolvedPlanner.config.model, 'gemini-2.5-pro');
  assert.equal(resolvedPlanner.config.borrowPresetFrame, true);
  assert.equal(resolvedPlanner.apiKey, 'sk-gm-secret');

  // Model list fetching (`GET .../models`)
  const models = await fetchSubApiModels({
    config: { viaTavern: false },
    url: 'https://api.deepseek.example/v1/chat/completions',
    apiKey: 'sk-ds-secret',
    fetcher: async (url, init) => {
      assert.equal(url, 'https://api.deepseek.example/v1/models');
      assert.equal(init.headers.Authorization, 'Bearer sk-ds-secret');
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: [{ id: 'deepseek-reasoner' }, { id: 'deepseek-chat' }] }),
      };
    },
  });
  assert.deepEqual(models.models, ['deepseek-chat', 'deepseek-reasoner']);

  // Live SSE streaming (`stream: true`) with reasoning + content progress callbacks + borrowPresetFrame
  const progressEvents = [];
  const sseChunks = [
    'data: {"choices":[{"delta":{"reasoning_content":"先核对千叶海滨新都心"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"WARN: 无\\n=== CHAR_AREA ===\\n角色全名: 雪之下雪乃\\n"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"推荐大带: A01\\n=== END ==="}}]}\n\n',
    'data: [DONE]\n\n',
  ];
  const encoder = new TextEncoder();
  let seenBody = null;
  const streamRes = await sendSubApiRequest({
    context: {
      chatCompletionSettings: {
        prompts: [
          { identifier: 'nsfw_head', role: 'system', content: '【破限首框】客观创作模式', enabled: true },
          { identifier: 'cot', role: 'system', content: '思维链冗长指令 <thinking>', enabled: true },
          { identifier: 'main', system_prompt: true, marker: true },
          { identifier: 'jailbreak_tail', role: 'system', content: '【收尾外框】继续', enabled: true },
        ],
        prompt_order: [{ character_id: 100001, order: [
          { identifier: 'nsfw_head', enabled: true },
          { identifier: 'cot', enabled: true },
          { identifier: 'main', enabled: true },
          { identifier: 'jailbreak_tail', enabled: true },
        ] }],
      },
    },
    config: { ...resolvedPlanner.config, viaTavern: false },
    apiKey: resolvedPlanner.apiKey,
    messages: [{ role: 'user', content: '请分配片区' }],
    stream: true,
    requireEndMarker: true,
    onProgress: info => progressEvents.push(info),
    fetcher: async (_url, init) => {
      seenBody = JSON.parse(init.body);
      let idx = 0;
      return {
        ok: true,
        status: 200,
        headers: { get: h => (h.toLowerCase() === 'content-type' ? 'text/event-stream' : '') },
        body: {
          getReader: () => ({
            read: async () => (idx < sseChunks.length
              ? { done: false, value: encoder.encode(sseChunks[idx++]) }
              : { done: true, value: undefined }),
          }),
        },
      };
    },
  });
  assert.equal(seenBody.stream, true);
  assert.ok(seenBody.messages.some(m => m.content.includes('【破限首框】')), 'borrowPresetFrame 应借用首尾防拒答外框');
  assert.ok(!seenBody.messages.some(m => m.content.includes('<thinking>')), 'borrowPresetFrame 必须智能剥离中间思维链块');
  assert.ok(progressEvents.length >= 2 && progressEvents.some(p => p.reasoningChars > 0 && p.contentChars > 0), 'SSE 流式过程必须实时回调思考与输出字数');
  assert.match(streamRes.text, /雪之下雪乃/);

  // Automatic fallback to non-streaming when upstream rejects `stream: true`
  let callSeq = 0;
  const fallbackRes = await sendSubApiRequest({
    config: { mode: 'custom_direct', viaTavern: false, url: 'https://api.example.com/v1', model: 'test-no-stream' },
    apiKey: 'sk-test',
    messages: [{ role: 'user', content: 'ping' }],
    stream: true,
    requireEndMarker: false,
    fetcher: async (_url, init) => {
      callSeq += 1;
      const body = JSON.parse(init.body);
      if (body.stream) {
        return { ok: false, status: 400, text: async () => 'stream not supported by this endpoint' };
      }
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        text: async () => JSON.stringify({ choices: [{ message: { content: 'PONG_FALLBACK' } }] }),
      };
    },
  });
  assert.equal(callSeq, 2, '上游不支持 stream:true 时必须自动无缝回退非流式请求');
  assert.equal(fallbackRes.text, 'PONG_FALLBACK');
});

test('Section 12 主面板「专注选点联动模式」混合功能快筛、[＋ 选入 / ✓ 已选] 与只读长正文参考提示', systemBrowser, async t => {
  const emptyRuntime = JSON.parse(await readFile(path.join(REPO_ROOT, 'data/empty-runtime.json'), 'utf8'));
  const results = await runLayoutCheck(
    t,
    ['desktop', 'portrait', 'mobile'],
    `
      import { createBaselineEngine } from '/src/baseline.js';
      import { createBoardCatalog } from '/src/board-catalog.js';
      import { createSession } from '/src/session.js';
      import { createUserStore } from '/src/storage.js';
      import { mountBrowser } from '/ui/browse.js';
      window.__focusPickImports = { createBaselineEngine, createBoardCatalog, createSession, createUserStore, mountBrowser };
    `,
    async () => {
      const check = (ok, msg) => { if (!ok) throw new Error(msg); };
      const { createBaselineEngine, createBoardCatalog, createSession, createUserStore, mountBrowser } = window.__focusPickImports;
      const layout = new URLSearchParams(location.search).get('layout') || 'desktop';
      const desktop = layout === 'desktop';
      document.body.dataset.layout = layout;
      document.body.dataset.castFocusPick = 'place';
      const regionPage = document.querySelector(desktop ? '#ljLocationsPage' : '[data-page-root="region"]');
      regionPage.hidden = false;
      regionPage.style.display = 'grid';

      const runtime = await fetch('/empty-runtime.json').then(r => r.json());
      const board = {
        id: 'focus-pick-test',
        mapId: 'focus-pick-test',
        name: '千叶海滨舞台',
        groups: [{ id: 'G_MHM', name: '千叶市美滨区', kind: 'ward' }],
        places: [
          { id: 'P_UTASE', name: '打濑住宅街', parentId: 'G_MHM', kind: 'life_area', livingAreaRole: 'small', type: '住宅街区', summary: '静谧海风中高层公寓街区' },
          { id: 'P_HIGH', name: '幕张综合高等学校', parentId: 'G_MHM', type: '高中校园', materialTypeId: 'in.education.middle-high.middle-high-school', summary: '沿海现代化综合高校校区', body: '校舍连廊宽阔明亮，放学后海风吹过操场。' },
          { id: 'P_CAFE', name: '海风红茶馆', parentId: 'G_MHM', type: '红茶咖啡馆', materialTypeId: 'in.dining.cafe-sweets.cafe', summary: '供应大吉岭与司康的安静茶室' },
        ],
      };

      let disk = null;
      const store = createUserStore({
        transport: {
          filename: 'living-japan-focus-pick.json',
          async read() { return disk ? structuredClone(disk) : null; },
          async write(v) { disk = structuredClone(v); return { path: '/user/files/living-japan-focus-pick.json' }; },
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

      let pickedEntity = null;
      const ui = {
        layout: desktop ? 'desktop' : 'portrait',
        state: {
          page: 'region',
          regionCode: board.id,
          browser: {},
          castPlacePick: {
            characterName: '雪之下雪乃',
            slotLabel: '学校',
            selectedId: 'P_UTASE',
          },
        },
        esc: s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
        engine: session.engine,
        notify() {},
        ask: async () => 'cancel',
        showPage: async p => { ui.state.page = p; return true; },
        refresh: async () => { await session.refresh(); ui.engine = session.engine; },
        locateSavedPlace: async () => {},
        reader: {
          leave: async () => true,
          close: async () => true,
          packageIds: () => [],
          variantsFor: p => (p?.id === 'P_HIGH' ? [{ slotKey: 'base', id: 'base', title: '基础正文', body: '校舍连廊宽阔明亮，放学后海风吹过操场。', chars: 20 }] : []),
          proseStats: p => ({ proseCount: p?.id === 'P_HIGH' ? 1 : 0, indepCount: 0, boundCount: 0, hasProse: p?.id === 'P_HIGH', proseLengthKnown: true, proseChars: p?.id === 'P_HIGH' ? 20 : 0, exclusiveChars: 0 }),
        },
        materialEditor: { placeInfo: () => ({ bindings: [], climateName: '美滨区' }) },
        bridge: {
          board,
          store,
          session,
          catalog,
          completeCastMapPick: async place => { pickedEntity = place; },
          placeReadingIndex: { hasIndependentContent: () => false },
          interfacePreferences: { getMode: () => 'author' },
        },
      };

      const browse = mountBrowser(ui);
      const utase = await catalog.resolve('P_UTASE');
      await browse.locate(utase);

      // 1) Hybrid quick-filter strip & [+ 选入] / [✓ 已选] buttons are rendered
      const filterStrip = regionPage.querySelector('.lj-focus-hybrid-filter-strip');
      check(Boolean(filterStrip), `${layout} 专注选点模式必须渲染混合功能前置快筛条`);
      check(Boolean(regionPage.querySelector('[data-action="browse-cast-pick-place"][data-id="P_UTASE"]')?.textContent.includes('✓ 已选')), '当前已选点位必须显示 [✓ 已选]');
      check(Boolean(regionPage.querySelector('[data-action="browse-cast-pick-place"][data-id="P_HIGH"]')?.textContent.includes('＋ 选入')), '候选点位必须显示 [＋ 选入]');

      // 2) Click hybrid filter 'school_work' -> narrows list to school only!
      filterStrip.querySelector('[data-focus-kind="school_work"]').click();
      await new Promise(r => setTimeout(r, 30));
      check(Boolean(regionPage.querySelector('[data-action="browse-cast-pick-place"][data-id="P_HIGH"]')), '切到「学校·办公」快筛后学校点位应保留');
      check(!regionPage.querySelector('[data-action="browse-cast-pick-place"][data-id="P_CAFE"]'), '切到「学校·办公」快筛后咖啡馆应被过滤收起');

      // 3) Inspect school detail -> read-only long prose reference note is shown, and clicking confirm returns the picked school entity!
      const schoolEntity = await catalog.resolve('P_HIGH');
      await browse.locate(schoolEntity);
      check(regionPage.textContent.includes('仅供你挑点参考，不会发给选址 AI'), '专注选点查看地点详情时必须注明长正文仅供挑点参考、不发给选址 AI');
      const pickBtnInDetail = regionPage.querySelector('[data-action="browse-cast-confirm-place"][data-id="P_HIGH"]');
      check(Boolean(pickBtnInDetail), '地点详情栏必须提供醒目的选定返回按钮');
      pickBtnInDetail.click();
      await new Promise(r => setTimeout(r, 20));
      check(pickedEntity?.id === 'P_HIGH', '点击选定应回传所选学校实体');

      const district = await catalog.browseNode('G_MHM');
      ui.state.castPlacePick = null;
      document.body.dataset.castFocusPick = 'scope';
      ui.state.castScopePick = {
        selectedIds: new Set(),
        scopeIndex: {
          groups: [{ id: 'G_TEST', name: '千叶市', scopes: [district] }],
          scopeById: new Map([[district.id, district]]),
        },
      };
      ui.bridge.toggleCastScopePickIds = ([id], mode) => {
        const selected = ui.state.castScopePick.selectedIds;
        if (mode === 'remove' || (mode === 'toggle' && selected.has(id))) selected.delete(id);
        else selected.add(id);
        browse.syncCastScopeControls();
      };
      await browse.locate(district);
      const scopeBox = regionPage.querySelector('input[data-cast-scope-checkbox="G_MHM"]');
      const scopeRow = regionPage.querySelector('[data-entity-row="G_MHM"] [data-browse-scope-toggle]');
      const scopeHead = regionPage.querySelector('#loc10DetailHead [data-browse-scope-toggle], .lj-mobile-detail-head [data-browse-scope-toggle]');
      for (const [control, expected] of [[scopeRow, true], [scopeHead, false], [scopeBox, true]]) {
        check(control && control.isConnected, '圈选操作必须保留原来的目录行、详情和勾选框');
        control.click();
        check(scopeBox.checked === expected, '顶部勾选框应与原位按钮同步');
        check([scopeRow, scopeHead].every(el => el.getAttribute('aria-pressed') === String(expected)), '行内和详情勾选状态一致');
        check(ui.state.castScopePick.selectedIds.has('G_MHM') === expected, '带回的地区与可见勾选匹配');
      }
      ui.state.castScopePick = null;
      await browse.render();
      check(!regionPage.querySelector('[data-browse-scope-toggle]'), '退出专注圈选后应移除原位按钮');

      browse.destroy?.();
    },
    { '/empty-runtime.json': emptyRuntime },
  );

  assert.deepEqual(results, ['ok', 'ok', 'ok']);
});

test('独立审计 12 项回归核销：Gemini /v1beta/openai 地址、总览既有据点回读不丢、第②步大生活带点亮主按钮、no_user 忽略玩家据点与 storyName 透传、Swipe 切模式自动收起', systemBrowser, async t => {
  // 1) Gemini official OpenAI-compatible root URL appends /chat/completions
  assert.equal(
    resolveDirectChatCompletionsUrl('https://generativelanguage.googleapis.com/v1beta/openai'),
    'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
  );
  assert.equal(
    resolveDirectChatCompletionsUrl('https://generativelanguage.googleapis.com/v1beta/openai/'),
    'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
  );

  const engine = await createTestEngine();

  // 2) no_user filters out saved (玩家角色) anchors & storyName propagates into local semantic candidates + Swipe state hides when castSourceMode !== 'sub_api'
  const settingsObj = {
    livingJapanSettings: engine.normalizeSettings({
      masterEnabled: true,
      castTrackingEnabled: true,
      castSourceMode: 'sub_api',
      castNarrativeIdentity: 'no_user',
    }),
  };
  const chat = [{
    is_user: false,
    swipe_id: 1,
    swipes: ['初稿', '右滑新稿\n<time_loc>\nTime：12月08日 周二 08:20 晴\nLocation：千叶县·千叶市·美滨区\n</time_loc>'],
    mes: '右滑新稿\n<time_loc>\nTime：12月08日 周二 08:20 晴\nLocation：千叶县·千叶市·美滨区\n</time_loc>',
  }];
  const mockCtx = {
    chatId: 'audit-regression-chat',
    characterId: 0,
    characters: [{ name: '校园测试卡', avatar: 'c.png', data: { extensions: { world: '测试主书' } } }],
    loadWorldInfo: async name => (name === '测试主书'
      ? {
          entries: {
            0: {
              uid: 0,
              comment: ANCHOR_ENTRY_COMMENT,
              constant: true,
              disable: false,
              content: [
                '[角色常驻活动据点]',
                '- 星野玩家（玩家角色）',
                '  住处：千叶县·千叶市·美滨区·海滨幕张站前一带',
                '- 雪之下雪乃（简称：雪乃）',
                '  住处：千叶县·千叶市·美滨区·幕张海滨打濑住宅街',
                '  学校：千叶县·千叶市·美滨区·海滨幕张站前一带·千叶县立幕张综合高等学校（故事称呼：总武高中｜侍奉部）',
              ].join('\n'),
            },
          },
        }
      : null),
    chat,
  };
  const tracker = createCastFloorTracker({
    getContext: () => mockCtx,
    getCatalog: () => null,
    getEngine: () => engine,
    getStore: () => ({ read: () => settingsObj }),
    persistSubSnapshots: false,
  });
  const stNoUser = await tracker.refresh();
  assert.equal(stNoUser.anchoredCharacters.some(c => c.name === '星野玩家'), false, 'no_user 模式必须 100% 过滤已存玩家角色据点');
  assert.equal(stNoUser.anchoredCharacters.some(c => c.name === '雪之下雪乃'), true);

  const cands = await buildLocalSemanticCandidates({
    userText: '放学去总武高中社团教室',
    castState: stNoUser,
    engine,
  });
  assert.ok(cands.some(c => c.metaTag.includes('总武高中')), '本地语义候选必须携带 storyName 故事称呼映射（总武高中）');

  const extractor = createSubApiCastExtractor({
    getContext: () => mockCtx,
    getStore: () => ({ read: () => settingsObj }),
    getEngine: () => engine,
    tracker,
    customSender: async () => ({ content: '<ljworld_cast>\n雪之下雪乃 | 在场 | 看书\n</ljworld_cast>\n=== END ===' }),
  });
  await extractor.onGenerationEnded({ stopped: false, requestType: 'swipe' });
  assert.equal(extractor.getSwipeConfirmState(0, 1), 'pending');
  settingsObj.livingJapanSettings.castSourceMode = 'main_tag';
  assert.equal(extractor.getSwipeConfirmState(0, 1), 'none', '切回正文顺带模式后待确认条必须立即隐藏');
  const disabledConfirm = await extractor.confirmSwipeFloor(0);
  assert.equal(disabledConfirm.status, 'disabled', '非副接口模式下点确认不得卡死在 generating');
  extractor.destroy();

  // 3) Browser verification of P0 #1 & #2: Overview loads existing anchoredCharacters & Step 2 loads scopedAreas enabling primary button!
  const results = await runLayoutCheck(
    t,
    ['desktop'],
    `
      import { ensureCastStyles } from '/src/cast-interaction-ui.js';
      import { createCastAnchorPlannerModal } from '/src/cast-anchor-modal.js';
      window.__auditModalImports = { ensureCastStyles, createCastAnchorPlannerModal };
    `,
    async () => {
      const check = (ok, msg) => { if (!ok) throw new Error(msg); };
      const { ensureCastStyles, createCastAnchorPlannerModal } = window.__auditModalImports;
      ensureCastStyles(document);
      const savedBooks = new Map([['既有角色书', {
        entries: {
          0: {
            uid: 0,
            comment: '【Living Japan】角色常驻据点',
            constant: true,
            disable: false,
            content: '[角色常驻活动据点]\n\n- 雪之下雪乃（简称：雪乃）\n  住处：千叶县·千叶市·美滨区·打濑住宅街',
          },
          1: {
            uid: 1,
            comment: '角色设定_比企谷八幡',
            key: ['比企谷八幡'],
            constant: false,
            disable: false,
            content: '总武高中二年级学生。',
          },
        },
      }]]);
      const ctx = {
        characterId: 0,
        chatId: 'audit-p0-modal',
        characters: [{ name: '测试卡', data: { extensions: { world: '既有角色书' } } }],
        getWorldInfoNames: () => ['既有角色书'],
        loadWorldInfo: async n => (savedBooks.has(n) ? JSON.parse(JSON.stringify(savedBooks.get(n))) : null),
        saveWorldInfo: async (n, d) => { savedBooks.set(n, JSON.parse(JSON.stringify(d))); },
      };
      const chibaPref = { id: 'PREF_12', name: '千叶县', kind: 'prefecture', regionCode: '12', isAdministrative: true, type: '行政区', hasChildren: true, childCount: 1 };
      const mihamaWard = { id: 'WARD_MHM', name: '美滨区', kind: 'ward', regionCode: '12', isAdministrative: true, type: '行政区', hasChildren: true, childCount: 1, adminNodes: [chibaPref, { id: 'WARD_MHM', name: '美滨区', kind: 'ward' }] };
      const makuhariArea = { id: 'LA_MKH', name: '海滨幕张新都心', kind: 'life_area', livingAreaRole: 'large', hasChildren: true, childCount: 3, summary: '海滨商业与高校生活带', adminNodes: mihamaWard.adminNodes };
      const tree = new Map([['navigation:root', [chibaPref]], [chibaPref.id, [mihamaWard]], [mihamaWard.id, [makuhariArea]]]);
      const cat = {
        navigationRoot: 'navigation:root',
        availability: () => ({ available: true }),
        get: id => [chibaPref, mihamaWard, makuhariArea].find(x => x.id === id) || null,
        resolve: async id => [chibaPref, mihamaWard, makuhariArea].find(x => x.id === id) || null,
        browsePage: async (id, opts = {}) => {
          let items = tree.get(id) || [];
          if (opts.administrativeOnly) items = items.filter(n => n.isAdministrative);
          return { items, total: items.length, hasMore: false };
        },
      };
      const store = { read: () => ({ livingJapanSettings: { masterEnabled: true, castTrackingEnabled: true }, extensionUi: { theme: 'day' } }), subscribe: () => () => {} };
      const modal = createCastAnchorPlannerModal({
        document,
        window,
        store,
        getContext: () => ctx,
        getCatalog: () => cat,
        getEngine: () => ({ data: {}, normalizeSettings: v => v }),
      });
      await modal.open();
      await new Promise(r => setTimeout(r, 40));
      const dlg = document.getElementById('living-japan-anchor-dialog');
      // P0 #2 verified: Overview renders existing 雪之下雪乃 card instead of empty box!
      check(Boolean(dlg.querySelector('.lj-cmodal-char-card')) && dlg.textContent.includes('雪之下雪乃'), '总览首屏必须正确回读并展示已保存的角色常驻据点');

      // P0 #1 verified: Enter Wizard -> Step 1 -> Step 2 loads makuhariArea (1 个大生活带) and enables primary suggest button!
      dlg.querySelector('[data-anchor-action="enter-wizard"]').click();
      await new Promise(r => setTimeout(r, 20));
      dlg.querySelector('[data-anchor-action="set-entry-role"][data-role="char"]').click();
      await new Promise(r => setTimeout(r, 15));
      dlg.querySelector('[data-anchor-action="step1-next"]').click();
      await new Promise(r => setTimeout(r, 50));
      const runBtn = dlg.querySelector('[data-anchor-action="run-step2-suggest"]');
      check(Boolean(runBtn && !runBtn.disabled), '步骤②加载行政区大生活带后主按钮必须点亮可点，不得因参数错位永久禁用');
      check(dlg.textContent.includes('共含 1 个大生活带'), '步骤②应正确统计加载出的大生活带数量与预计 Token');
      modal.destroy();
    },
  );
  assert.deepEqual(results, ['ok']);
});

test('8964 真机试用六项专项修复：世界书地点/事件防误入人设、全量分批重分类与音序排序、311 行政区 60 字内简介、5 角色单块防串人设与截断抢救、折叠思维链与不再追踪/清空名录', async () => {
  // 1) 图1 & 图2：绿灯地点/事件条目绝不误判为 character，真角色保持 character
  assert.notEqual(
    classifyWorldbookEntryRole({ comment: '春物线_地点_总武·侍奉部活动室', key: ['总武·侍奉部活动室', '侍奉部'], constant: false, content: '活动室摆着长桌与茶具。' }),
    'character',
  );
  assert.notEqual(
    classifyWorldbookEntryRole({ comment: '败犬线_地点_石蕗·逃生梯', key: ['石蕗·逃生梯', '石蕗逃生梯'], constant: false, content: '校舍外侧安静的逃生楼梯。' }),
    'character',
  );
  assert.equal(
    classifyWorldbookEntryRole({ comment: '春物线_事件详情_结衣的曲奇委托', key: ['春物_结衣的曲奇委托'], constant: false, content: '结衣来到侍奉部请求帮忙做曲奇。' }),
    'event',
  );
  assert.equal(
    classifyWorldbookEntryRole({ comment: '青猪线_时空错乱_叙事补充', key: ['小恶魔学妹的时间循环'], constant: false, content: '同一天不断重复。' }),
    'event',
  );
  assert.equal(
    classifyWorldbookEntryRole({ comment: '五等分_中野五月', key: ['中野五月', '五月'], constant: false, content: '认真好学又爱吃肉包的高中女生。' }),
    'character',
  );

  // 音序排序（汉字/日文头字排在符号数字前面，支持正序、倒序、跳路线前缀）
  const sampleTitles = ['[1] 系统说明', '春物线_角色_雪之下雪乃', '败犬线_角色_八奈见杏菜', '辉夜线_角色_白银御行'];
  const asc = [...sampleTitles].sort((a, b) => comparePhoneticHeadNames(a, b, 'asc'));
  assert.equal(asc.at(-1), '[1] 系统说明', '汉字/日文头字应排在符号数字前');
  const coreAsc = [...sampleTitles].sort((a, b) => comparePhoneticHeadNames(a, b, 'asc', { stripRoutePrefix: true }));
  // 八(ba) / 白(bai) before 雪(xue)
  assert.ok(coreAsc.indexOf('败犬线_角色_八奈见杏菜') < coreAsc.indexOf('春物线_角色_雪之下雪乃'));

  // AI 目录速览支持突破 140 条限制分批全量分类 + forceRefresh 重新生成
  const bigEntries = Array.from({ length: 165 }, (_, i) => ({
    entryKey: `book::${i}`,
    bookName: '综漫大书',
    title: i === 0 ? '春物线_地点_侍奉部活动室' : i === 1 ? '春物线_事件详情_曲奇委托' : `角色_${i}`,
    role: i === 1 ? 'event' : 'character',
    keys: [`词${i}`],
    estTokens: 100,
  }));
  const memStore = (() => {
    const m = new Map();
    return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
  })();
  let batchCalls = 0;
  const tags1 = await aiQuickClassifyWorldbookEntries({
    entries: bigEntries,
    storage: memStore,
    customSender: async ({ messages }) => {
      batchCalls += 1;
      const userLines = messages[1].content.split('\n');
      return userLines.map((_, idx) => `${idx + 1}: ${batchCalls === 1 && idx === 0 ? '地点与场景' : '核心角色'}`).join('\n');
    },
  });
  assert.equal(batchCalls, 3, '165 条目录应按每批 60 条自动分成 3 批全量分类，防长思考模型耗光单次字数且不截断在 140 条');
  assert.equal(tags1.size, 165);
  assert.equal(tags1.get('book::0'), '地点与场景');
  assert.equal(tags1.get('book::1'), '剧情与事件', '事件条目即使模型误标角色也会被护栏纠正为剧情与事件');

  // 默认走缓存，forceRefresh=true 强制重新请求副接口
  await aiQuickClassifyWorldbookEntries({ entries: bigEntries, storage: memStore, customSender: async () => { batchCalls += 1; return ''; } });
  assert.equal(batchCalls, 3, '未传 forceRefresh 时应命中缓存');
  await aiQuickClassifyWorldbookEntries({
    entries: bigEntries,
    storage: memStore,
    forceRefresh: true,
    customSender: async ({ messages }) => {
      batchCalls += 1;
      return messages[1].content.split('\n').map((_, idx) => `${idx + 1}: 核心角色`).join('\n');
    },
  });
  assert.equal(batchCalls, 6, 'forceRefresh=true 必须跳过旧缓存重新生成全部分类');

  // 2) 图3：全国大区 + 47 都道府县 + 首都圈全部市区町村共 311 处行政区一句话介绍 <= 60 字
  const rfRaw = JSON.parse(await readFile(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data/region-framework.json'), 'utf8'));
  const nm = rfRaw.nationalManifest;
  for (const g of nm.navigationRegions) {
    const s = lookupBuiltinAdminSummary(g);
    assert.ok(s && [...s].length <= 60, `地理大区 ${g.name} 必须有 60 字以内一句话介绍`);
  }
  for (const n of nm.adminNodes) {
    if (n.kind === 'prefecture' || (['11', '12', '13', '14'].includes(n.regionCode) && n.kind !== 'unassigned_area')) {
      const s = lookupBuiltinAdminSummary(n);
      assert.ok(s && [...s].length <= 60, `行政区 ${n.name}(${n.id}) 必须有 60 字以内一句话介绍`);
    }
  }
  assert.ok(Object.values(ADMIN_SUMMARIES_BY_ID).every(v => [...v].length <= 60));

  // 3) 图4 & 图5：5 名角色写进单个 === CANDIDATES === 块或无 === END === 截断时绝不合并串进冬马和纱！
  const validNodes = new Map([
    ['B01', { code: 'B01', kind: 'subzone', entity: { id: 'SB_SHIRO', name: '白金台一带', kind: 'life_area', livingAreaRole: 'small' }, standardPath: '东京都·港区·白金台一带' }],
    ['B02', { code: 'B02', kind: 'subzone', entity: { id: 'SB_BAN', name: '番町', kind: 'life_area', livingAreaRole: 'small' }, standardPath: '东京都·千代田区·番町' }],
    ['B03', { code: 'B03', kind: 'subzone', entity: { id: 'SB_SEIJO', name: '成城住宅街', kind: 'life_area', livingAreaRole: 'small' }, standardPath: '东京都·世田谷区·成城住宅街' }],
    ['P001', { code: 'P001', kind: 'venue', entity: { id: 'PL_MG', name: '明治学院大学 白金校区', kind: 'named_place' }, parentSubzone: { id: 'SB_SHIRO', name: '白金台一带' }, standardPath: '东京都·港区·白金台一带·明治学院大学 白金校区' }],
    ['P002', { code: 'P002', kind: 'venue', entity: { id: 'PL_OCHA', name: '御茶之水站南侧', kind: 'named_place' }, parentSubzone: { id: 'SB_BAN', name: '番町' }, standardPath: '东京都·千代田区·御茶之水站南侧' }],
  ]);
  const singleWrapperFiveCharsOutput = [
    '=== CANDIDATES ===',
    '角色全名: 藤原千花',
    '常用简称: 千花',
    '单位类型: 学校',
    '住处候选1: B01 | 白金台高台名门宅邸',
    '学校或工作候选1: P001 | 故事称呼=秀知院学院 | 白金台名门教会学校',
    '常去候选1: P001 | 放学在学生会室玩桌游',
    '',
    '角色全名: 四宫辉夜',
    '常用简称: 辉夜',
    '单位类型: 学校',
    '住处候选1: B02 | 番町林荫豪宅深院',
    '学校或工作候选1: P001 | 故事称呼=秀知院学院 | 学生会副会长日常通学',
    '常去候选1: B02 | 皇居西侧安静夜路',
    '',
    '角色全名: 早坂爱',
    '单位类型: 学校',
    '住处候选1: B02 | 紧邻四宫本邸的侍从寓所',
    '学校或工作候选1: P001 | 故事称呼=秀知院学院 | 隐藏身份就读同校',
    '',
    '角色全名: 小木曾雪菜',
    '单位类型: 学校',
    '住处候选1: B03 | 世田谷安静家庭住宅',
    '学校或工作候选1: P002 | 故事称呼=峰城大学附属学园 | 乘电车通学',
    '',
    '角色全名: 冬马和纱',
    '常用简称: 和纱',
    '单位类型: 学校',
    '住处候选1: B03 | 成城带琴房的独立大宅',
    '学校或工作候选1: P002 | 故事称呼=峰城大学附属学园 | 音乐科钢琴练习',
    // 故意省略末尾 === END === 模拟输出字数截断！
  ].join('\n');

  const splitFive = await parseProposedCandidatesResponse(singleWrapperFiveCharsOutput, validNodes);
  assert.equal(splitFive.length, 5, '单个 CANDIDATES 外框且末尾缺 END 截断时，5 名角色必须全部独立拆开并保留');
  assert.deepEqual(splitFive.map(c => c.name), ['藤原千花', '四宫辉夜', '早坂爱', '小木曾雪菜', '冬马和纱']);
  assert.equal(splitFive[4].homeCandidates.length, 1, '冬马和纱只保留自己的成城住处，绝不混入藤原千花的白金台或四宫辉夜的番町');
  assert.equal(splitFive[4].homeCandidates[0].path, '东京都·世田谷区·成城住宅街');
  assert.equal(splitFive[4].workCandidates[0].storyName, '峰城大学附属学园');

  // Step 2 大生活带解析同样支持单外框多角色 + 无 END 截断抢救
  const areaMap = new Map([['A01', { code: 'A01', areaKey: 'K1', label: '白金台' }], ['A02', { code: 'A02', areaKey: 'K2', label: '成城' }]]);
  const step2Truncated = parseSuggestedLargeAreasResponse([
    '=== CHAR_AREA ===',
    '角色全名: 藤原千花',
    '居住大带: A01（白金台宅邸）',
    '角色全名: 冬马和纱',
    '居住大带: A02（成城琴房大宅）',
  ].join('\n'), areaMap);
  assert.equal(step2Truncated.characters.length, 2);
  assert.deepEqual(step2Truncated.characters[0].homeAreaKeys, ['K1']);
  assert.deepEqual(step2Truncated.characters[1].homeAreaKeys, ['K2']);

  // sendSubApiRequest 在思考耗尽报错时必须携带 reasoningText 与 rawText 供前端折叠栏展示
  let caughtThinkErr = null;
  try {
    await sendSubApiRequest({
      messages: [{ role: 'user', content: '测试思考耗尽' }],
      requireEndMarker: true,
      customSender: async ({ onProgress }) => {
        onProgress?.('', '正在逐个权衡五名角色的住处与学校距离…');
        return { choices: [{ finish_reason: 'length', message: { content: '', reasoning_content: '正在逐个权衡五名角色的住处与学校距离…' } }] };
      },
    });
  } catch (err) {
    caughtThinkErr = err;
  }
  assert.ok(caughtThinkErr);
  assert.equal(caughtThinkErr.code, 'reasoning_exhausted');
  assert.match(caughtThinkErr.reasoningText, /权衡五名角色/);
  assert.equal(caughtThinkErr.finishReason, 'length');

  // 4) 图7：山雀与底栏角色追踪器支持对任意 <ljworld_cast> 角色执行「不再追踪」、一键「清空当前名录」且不影响后续新楼层，以及「恢复已隐藏」
  const chatArr = [
    { is_user: false, mes: '初测楼层。\n<ljworld_cast>\n雪之下雪乃 | 海滨幕张站 | 等车\n比企谷八幡 | 位置未明 | 退场\n樱岛麻衣 | 鹄沼 | 散步\n</ljworld_cast>' },
  ];
  const tracker = createCastFloorTracker({
    getContext: () => ({ chatId: 'test-untrack-chat', chat: chatArr }),
    getCatalog: () => null,
    getEngine: () => null,
    getStore: () => ({ read: () => ({}) }),
    persistSubSnapshots: false,
  });
  await tracker.refresh();
  assert.deepEqual(tracker.getState().characters.map(c => c.name), ['雪之下雪乃', '比企谷八幡', '樱岛麻衣']);

  // 单独对非手动角色「比企谷八幡」点不再追踪
  await tracker.removeCharacter('比企谷八幡');
  assert.deepEqual(tracker.getState().characters.map(c => c.name), ['雪之下雪乃', '樱岛麻衣']);
  assert.equal(tracker.getState().hiddenCount, 1);

  // 一键清空当前名录：旧楼层残留角色立即清零，且 listPreviousFloorRows 不会再把旧楼层已清空角色喂回副接口
  await tracker.clearTrackedCharacters();
  assert.equal(tracker.getState().characters.length, 0);
  assert.equal(tracker.getState().hasClearedHistory, true);
  assert.deepEqual(tracker.listPreviousFloorRows(1), []);

  // 更换新世界书后发出新楼层：新角色正常进入追踪！
  chatArr.push({ is_user: false, mes: '新故事开启。\n<ljworld_cast>\n冬马和纱 | 成城学园前 | 练琴后回家\n</ljworld_cast>' });
  await tracker.refresh();
  assert.deepEqual(tracker.getState().characters.map(c => c.name), ['冬马和纱']);

  // 若回退删除新楼层并点恢复已隐藏，可找回历史名录
  chatArr.pop();
  await tracker.restoreHiddenCharacters();
  assert.deepEqual(tracker.getState().characters.map(c => c.name), ['雪之下雪乃', '比企谷八幡', '樱岛麻衣']);
});
