import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { runLayoutCheck, systemBrowser } from './helpers/browser-layouts.mjs';
import { companionWorldbookName, patchCurrentWorldbookWithCastLocator } from '../src/companion-worldbook.js';
import {
  LJWORLD_CAST_MACRO_NAME,
  buildLjworldCastRulePrompt,
  trimHistoricalCastTagsFromMessages,
  trimHistoricalCastTagsFromPromptText,
} from '../src/cast-prompt-rule.js';
import {
  isContainerCardName,
  parseAnchorWorldbookText,
  readActiveCastCharacters,
  readActiveUserPersona,
} from '../src/cast-character-reader.js';
import {
  parseLatestCastFromText,
  resolveCastPlacePath,
  createCastFloorTracker,
  formatAssistantCastHtml,
  installCastMessageFormatter,
} from '../src/cast-tag-parser.js';
import { inputChannelPlaceText, buildLocationComment } from '../src/traffic-comment.js';

import { MAP_POINT_CATEGORIES_V3 } from '../src/place-taxonomy-v3.js';
import {
  ALL_46_PREFIXES,
  V31_SCENES,
  resolveCastSceneForPlace,
  computeCastTravelOptions,
  buildCastActionPayload,
  injectActionIntoTextarea,
} from '../src/cast-drama-actions.js';
import { loadBaseline, createBaselineEngine } from '../src/baseline.js';

test('同层等长右滑保留相同尾段时读取新名录，同次刷新只解析一次合住地点', async () => {
  const text = name => `<ljworld_cast>\n${name} | 河原町团地 | 等人\n乙子 | 河原町团地 | 看书\n</ljworld_cast>\n${'尾段'.repeat(90)}`;
  const floor = { is_user: false, mes: text('甲子') };
  let searches = 0;
  const place = {id: 'home', name: '河原町团地'};
  const tracker = createCastFloorTracker({
    getContext: () => ({chatId: 'cast-swipe', chat: [floor]}),
    getCatalog: () => ({ search: async () => { searches++; return [place]; } }),
    persistSubSnapshots: false,
  });
  for (const name of ['甲子', '丙子', '甲子']) {
    floor.mes = text(name);
    searches = 0;
    const state = await tracker.refresh();
    assert.deepEqual(state.characters.map(row => row.name), [name, '乙子']);
    assert.deepEqual(state.characters.map(row => row.placeEntity?.id), ['home', 'home']);
    assert.equal(searches, 1);
  }
});

const LOCKED_FULL_RULE_PROMPT = `<ljworld_cast_rule>
[角色位置与场外平行动态]
正文结束后（如果有其他附加栏就放在它们前面），另起一行输出 \`<ljworld_cast>\` 标签，按 \`角色全名 | 地点路径 | 当前状态与动向\` 同步在场和场外角色的实况（一行一人，角色名必须和设定里的标准全名一致，不要填简称或外号）：

1. 收录范围：每次最多记录 3～5 名角色，包括本轮主场景的在场角色，以及本轮没出场但近期和剧情有关（近 5～8 轮内出场过、提到过或和当前主线有牵连）的角色；连续多轮完全脱离主线的边缘角色省略不写，全场没有相关角色时跳过这一块（只记录故事里真实登场的角色，不要记录旁白或系统容器名）。
2. 地点路径与日常流转：
   - 在本轮主场景（如有 \`<time_loc>\`，以已确认的现场为准）的角色，地点填 \`在场\`（和主视角人物结伴行动时填 \`同行\` 也可以）；同在一个街区但已经分头进入不同场所时，分别写出各自的具体地点。
   - 场外角色结合当前时间、星期、天气、前文余波以及已知的角色常驻据点（或前文已经确定的活动地点），按作品地点目录从上级区域写到具体场所，使用已确认的地名。
   - 只有剧情本身处于失联或刻意留白悬念、连后台也不适合点明位置时，地点才填 \`位置未明\`。
3. 叙事信息隔离：尾签只作为后台客观状态参考，不属于当前主场景画面，也不是故事内角色的已知信息；下一轮续写时，除非通过通讯联络、别人转述、碰面或符合世界观的合理途径，主场景人物（包括登场时的 {{user}}）和场外角色都不能凭空知道对方还不知道的动态（纯第三人称或上帝视角叙事正常切换主镜头时不受限制，但故事内人物之间仍然要守住信息边界）。
4. 空间自洽与防强行凑场：角色从尾签地点前往新地点时，移动距离要和经过的时间基本合拍（有符合世界观的特殊移动能力的情况除外）；时间不够赶到时，应该留在原处、还在路上或只保持远程联络，不能无视距离凭空瞬移、无缘无故强行出场或强行凑巧偶遇。
5. 轻量后台尺度：第三栏用 1 句简练干净的现代白话写清角色现在的行动、情绪或和前文的轻微余波；后台变化点到为止，不写成长篇番外，不在后台制造强行扭转主线的重大转折（如果 {{user}} 作为故事角色登场，也不要替 {{user}} 做决定）。
6. 角色独立生活：角色有独立的人格和个人生活，有各自的家、工作或学业、兴趣爱好和画面外社交圈，没谁离不开谁；场外行动顺着自己的日程和处境走，不用事事围绕主视角人物（或 {{user}}）转，也不用一直留在原地等待。

填写格式：
<ljworld_cast>
角色全名 | 在场、同行、具体地点路径或位置未明 | 当前状态与动向
</ljworld_cast>
</ljworld_cast_rule>`;

test('Step 1A：配套世界书 @D 4 双防递归与「一键补入当前世界书」原位升级旧书', async () => {
  const rawJson = JSON.parse(await readFile(new URL('../data/' + companionWorldbookName, import.meta.url), 'utf8'));
  assert.equal(rawJson.entries['0'].position, 4);
  assert.equal(rawJson.entries['0'].depth, 4);
  assert.equal(rawJson.entries['0'].order, 140);
  assert.equal(rawJson.entries['0'].excludeRecursion, true);
  assert.equal(rawJson.entries['0'].preventRecursion, true);
  assert.equal(rawJson.entries['5'].comment, '【不用关闭】由拓展本体开关控制的正文角色定位器');
  assert.equal(rawJson.entries['5'].content, '{{ljworldcast}}');
  assert.equal(rawJson.entries['5'].position, 4);
  assert.equal(rawJson.entries['5'].depth, 4);
  assert.equal(rawJson.entries['5'].order, 141);
  assert.equal(rawJson.entries['5'].excludeRecursion, true);
  assert.equal(rawJson.entries['5'].preventRecursion, true);

  // Legacy 5-entry worldbook without cast locator and with depth 0 time_loc
  const legacyBook = {
    entries: {
      '0': { uid: 0, comment: 'A. 【开一条】time_loc时间地点状态栏', content: '<time_loc>Location：...</time_loc>', position: 1, depth: 0, order: 100 },
      '1': { uid: 1, comment: '【固定】Living Japan 宏展开位置', content: '{{livingjapan}}', position: 0, order: 90 },
    },
  };
  let savedCount = 0, reloaded = '', updatedList = 0;
  const mockCtx = {
    getWorldInfoNames: () => ['旧版测试世界书'],
    extensionSettings: { world_info: { globalSelect: ['旧版测试世界书'] } },
    loadWorldInfo: async name => (name === '旧版测试世界书' ? legacyBook : null),
    saveWorldInfo: async () => { savedCount += 1; },
    reloadWorldInfoEditor: async name => { reloaded = name; },
    updateWorldInfoList: async () => { updatedList += 1; },
  };

  const res1 = await patchCurrentWorldbookWithCastLocator(mockCtx, { depth: 4, doc: null });
  assert.equal(res1.bookName, '旧版测试世界书');
  assert.equal(res1.createdNew, true);
  assert.equal(res1.alignedTimeLocCount, 1);
  assert.equal(legacyBook.entries['0'].position, 4);
  assert.equal(legacyBook.entries['0'].depth, 4);
  assert.equal(legacyBook.entries['0'].order, 140);
  assert.equal(legacyBook.entries['0'].excludeRecursion, true);
  assert.equal(legacyBook.entries['0'].preventRecursion, true);

  const locator = Object.values(legacyBook.entries).find(e => e.content === '{{ljworldcast}}');
  assert.ok(locator);
  assert.equal(locator.depth, 4);
  assert.equal(locator.order, 141);
  assert.equal(locator.excludeRecursion, true);
  assert.equal(locator.preventRecursion, true);
  assert.equal(savedCount, 1);
  assert.equal(reloaded, '旧版测试世界书');
  assert.equal(updatedList, 1);

  // Re-patching at @D 2 updates in place without duplicating entries
  const res2 = await patchCurrentWorldbookWithCastLocator(mockCtx, { depth: 2, doc: null });
  assert.equal(res2.createdNew, false);
  assert.equal(Object.keys(legacyBook.entries).length, 3);
  assert.equal(legacyBook.entries['0'].depth, 2);
  assert.equal(locator.depth, 2);
});

test('Step 1A：{{ljworldcast}} 锁死提示词逐字一致、第6条子开关与停用零残留 + 发信前内存裁剪保留最近4轮', () => {
  assert.equal(LJWORLD_CAST_MACRO_NAME, 'ljworldcast');
  const full = buildLjworldCastRulePrompt({ masterEnabled: true, castTrackingEnabled: true, castIndependentLifeHint: true });
  assert.equal(full, LOCKED_FULL_RULE_PROMPT);

  const without6 = buildLjworldCastRulePrompt({ masterEnabled: true, castTrackingEnabled: true, castIndependentLifeHint: false });
  assert.ok(!without6.includes('6. 角色独立生活：'));
  assert.ok(without6.includes('5. 轻量后台尺度：'));
  assert.ok(without6.includes('填写格式：\n<ljworld_cast>'));

  assert.equal(buildLjworldCastRulePrompt({ masterEnabled: true, castTrackingEnabled: false }), '');
  assert.equal(buildLjworldCastRulePrompt({ masterEnabled: false, castTrackingEnabled: true }), '');
  assert.equal(buildLjworldCastRulePrompt({ masterEnabled: true, castTrackingEnabled: true, castSourceMode: 'sub_api' }), '');

  // Outbound memory trimming: 6 assistant turns + 1 system rule message; keep last 4 turns without touching rule or original array
  const originalChat = [];
  const outboundMessages = [
    { role: 'system', content: LOCKED_FULL_RULE_PROMPT },
  ];
  for (let turn = 1; turn <= 6; turn++) {
    const text = `第${turn}轮正文叙事。\n<time_loc>\nLocation：东京都·世田谷区·下北泽\n</time_loc>\n<ljworld_cast>\n河原木桃香｜在场｜第${turn}轮状态\n</ljworld_cast>`;
    originalChat.push({ is_user: false, mes: text });
    outboundMessages.push({ role: 'assistant', content: text });
  }

  const trimmedCount = trimHistoricalCastTagsFromMessages(outboundMessages, 4);
  assert.equal(trimmedCount, 2);
  // System rule example <ljworld_cast> must be 100% intact
  assert.equal(outboundMessages[0].content, LOCKED_FULL_RULE_PROMPT);
  // Turns 1 & 2 stripped, Turns 3..6 preserved
  assert.ok(!outboundMessages[1].content.includes('<ljworld_cast>'));
  assert.ok(!outboundMessages[2].content.includes('<ljworld_cast>'));
  assert.ok(outboundMessages[1].content.includes('第1轮正文叙事。'));
  for (let idx = 3; idx <= 6; idx++) {
    assert.ok(outboundMessages[idx].content.includes('<ljworld_cast>'));
  }
  // Original context.chat (.jsonl) completely untouched
  assert.ok(originalChat[0].mes.includes('<ljworld_cast>'));

  // Text completion prompt trimming also preserves <ljworld_cast_rule>
  const combinedPrompt = outboundMessages.map(m => m.content).join('\n\n');
  const trimmedText = trimHistoricalCastTagsFromPromptText(
    [LOCKED_FULL_RULE_PROMPT, ...originalChat.map(m => m.mes)].join('\n\n'),
    3
  );
  assert.ok(trimmedText.includes(LOCKED_FULL_RULE_PROMPT));
  assert.equal((trimmedText.replace(LOCKED_FULL_RULE_PROMPT, '').match(/<ljworld_cast>/g) || []).length, 3);
  assert.ok(combinedPrompt.length > 0);
});

test('Step 1A：<ljworld_cast> 容错解析、按 · 逐级回退、楼层回退快照、聊天气泡折叠与四通道排除防远端误激活', async () => {
  const sample = `正文内容\n<ljworld_cast>\n东京模拟器｜东京都｜容器名应被过滤\n井芹仁菜 | 在场 | 在桌边核对歌词本\n河原木桃香｜神奈川县·川崎市·川崎区·丸大ホール（东口老字号）｜刚结束兼职吃晚饭\n安和昴丨东京都·世田谷区·下北泽·虚构未知排练室999号丨提前调试军鼓\n海老冢智｜位置未明｜暂未回复消息\n</ljworld_cast>`;
  const rows = parseLatestCastFromText(sample);
  assert.equal(rows.length, 4);
  assert.equal(rows[0].name, '井芹仁菜');
  assert.equal(rows[0].isPresent, true);
  assert.equal(rows[1].placePath, '神奈川县·川崎市·川崎区·丸大ホール');
  assert.equal(rows[1].remark, '东口老字号');
  assert.equal(rows[3].isUnknown, true);

  // Right-to-left · fallback via catalog.search
  const mockPlaces = [
    { id: 'place:shimokita', name: '下北泽', type: '街区', adminNodes: [{ name: '东京都' }, { name: '世田谷区' }] },
    { id: 'place:marudai', name: '丸大ホール', type: '大众食堂', prefix: '酒', adminNodes: [{ name: '神奈川县' }, { name: '川崎市' }, { name: '川崎区' }] },
  ];
  const mockCatalog = {
    get: id => mockPlaces.find(p => p.id === id) || null,
    resolve: async id => mockPlaces.find(p => p.id === id) || null,
    search: async q => mockPlaces.filter(p => q.includes(p.name) || p.name.includes(q)),
  };

  const fallbackResolved = await resolveCastPlacePath(rows[2].rawPlace, {
    mainScenePlace: mockPlaces[0],
    catalog: mockCatalog,
  });
  assert.equal(fallbackResolved.isUnknown, false);
  assert.equal(fallbackResolved.matchedLevel, 'fallback_parent');
  assert.equal(fallbackResolved.placeEntity.id, 'place:shimokita');
  assert.equal(fallbackResolved.shortLabel, '虚构未知排练室999号');
  assert.equal(fallbackResolved.areaLabel, '下北泽');

  // Per-floor snapshot & rollback when last floor is deleted
  const mockChat = [
    {
      is_user: false,
      mes: '<time_loc>\nTime：17:45\nLocation：东京都·世田谷区·下北泽\n</time_loc>\n<ljworld_cast>\n河原木桃香｜神奈川县·川崎市·川崎区·丸大ホール｜吃晚饭\n</ljworld_cast>',
    },
    {
      is_user: false,
      mes: '<time_loc>\nTime：18:20\nLocation：东京都·世田谷区·下北泽\n</time_loc>\n<ljworld_cast>\n河原木桃香｜在场｜赶到下北泽汇合\n</ljworld_cast>',
    },
  ];
  const emptyBase = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url), 'utf8'));
  const engine = createBaselineEngine(emptyBase);
  const tracker = createCastFloorTracker({
    getContext: () => ({ chatId: 'chat-rollback', chat: mockChat }),
    getCatalog: () => mockCatalog,
    getEngine: () => engine,
    getStore: () => ({ read: () => ({ livingJapanSettings: {} }) }),
    getPrepareRequest: () => async chat => {
      const last = chat.at(-1)?.mes || '';
      return last.includes('下北泽') ? { directPlaceIds: ['place:shimokita'], focusPlace: mockPlaces[0] } : {};
    },
  });

  const st2 = await tracker.refresh();
  assert.equal(st2.characters[0].name, '河原木桃香');
  assert.equal(st2.characters[0].isPresent, true);

  // Delete floor 1 -> must immediately roll back to floor 0 (丸大ホール, not 在场)
  mockChat.pop();
  const st1 = await tracker.refresh();
  assert.equal(st1.characters[0].isPresent, false);
  assert.equal(st1.characters[0].placeEntity.id, 'place:marudai');

  // Manual add & rebind & multi-turn override supersession & remove
  await tracker.addManualCharacter('安和昴');
  assert.ok(tracker.getState().characters.some(c => c.name === '安和昴' && c.isUnknown));
  await tracker.bindCharacterPlace('安和昴', { isPresent: true });
  assert.ok(tracker.getState().characters.some(c => c.name === '安和昴' && c.isPresent));
  // When a NEWER assistant floor emits <ljworld_cast>, the new floor naturally supersedes the earlier manual bind!
  mockChat.push({
    is_user: false,
    mes: '<time_loc>\nTime：19:00\nLocation：东京都·世田谷区·下北泽\n</time_loc>\n<ljworld_cast>\n河原木桃香｜在场｜已到场\n安和昴｜神奈川县·川崎市·川崎区·丸大ホール｜去川崎取包裹\n</ljworld_cast>',
  });
  const stNewer = await tracker.refresh();
  assert.equal(stNewer.characters.find(c => c.name === '安和昴')?.placeEntity?.id, 'place:marudai');
  // Deleting that newer floor restores the manual bind from the earlier floor!
  mockChat.pop();
  const stRestored = await tracker.refresh();
  assert.equal(stRestored.characters.find(c => c.name === '安和昴')?.isPresent, true);
  await tracker.removeCharacter('安和昴');
  assert.ok(!tracker.getState().characters.some(c => c.name === '安和昴'));

  // TN / EX / IN / EV default channel exclusion: <ljworld_cast> content must NEVER enter channel scanning
  const normSettings = engine.normalizeSettings({});
  for (const layer of ['TN', 'EX', 'IN', 'EV']) {
    assert.ok(normSettings.channelTags[layer].excluded.includes('ljworld_cast'), `${layer} must exclude ljworld_cast`);
    const entries = engine.collectChannelEntries([
      {
        is_user: false,
        mes: '我们在下北泽散步。\n<time_loc>\n2026-12-08 18:00｜东京都·世田谷区·下北泽\n</time_loc>\n<ljworld_cast>\n河原木桃香｜神奈川县·川崎市·川崎区·丸大ホール｜吃晚饭\n</ljworld_cast>',
      },
    ], layer, 2, 'preview', normSettings);
    const joined = entries.map(e => e.text).join('\n');
    assert.ok(!joined.includes('丸大ホール') && !joined.includes('川崎'), `${layer} leaked <ljworld_cast> off-screen place`);
  }

  // MessageFormatter collapsible card HTML (both raw and HTML-escaped forms, protecting rule blocks)
  const formattedEscaped = formatAssistantCastHtml('<p>正文</p><p>&lt;ljworld_cast&gt;<br>井芹仁菜｜在场｜排练中<br>&lt;/ljworld_cast&gt;</p>');
  assert.ok(formattedEscaped.includes('<details class="lj-cast-fold">'));
  assert.ok(formattedEscaped.includes('井芹仁菜'));
  const hooks = [];
  const installed = installCastMessageFormatter({
    messageFormatter: {
      stage: { AFTER_MARKDOWN: 'afterMarkdown' },
      order: { NORMAL: 50 },
      addHook(fn) { hooks.push(fn); },
    },
  }, { isEnabled: () => true });
  assert.equal(installed, true);
  assert.equal(hooks.length, 1);
  assert.equal(hooks[0]('<p>&lt;ljworld_cast&gt;仁菜｜在场｜好&lt;/ljworld_cast&gt;</p>', { isUser: true }), '<p>&lt;ljworld_cast&gt;仁菜｜在场｜好&lt;/ljworld_cast&gt;</p>');
  assert.ok(hooks[0]('<p>&lt;ljworld_cast&gt;仁菜｜在场｜好&lt;/ljworld_cast&gt;</p>', { isUser: false }).includes('lj-cast-fold'));
});

test('Step 1A：输入框注释物理隔离防日本地名姓氏误触 + 展开角色卡过滤容器与读取 {{user}} 人设世界书', async () => {
  // Physical isolation on current_user EX/IN
  const trickyInput = '{{user}}和由比滨结衣、川崎桃香聊起涩谷与新宿，下午五点去丸大ホール找她<!--traffic info： 从 下北泽站处出发 乘坐（京王井之头线→JR南武线），至 神奈川县 川崎市 川崎区 丸大ホール（目的地），所需时间约34分钟 -->';
  const exScanned = inputChannelPlaceText(trickyInput, 'EX', true);
  const inScanned = inputChannelPlaceText(trickyInput, 'IN', true);
  const tnScanned = inputChannelPlaceText(trickyInput, 'TN', true);

  assert.ok(!exScanned.includes('由比滨') && !exScanned.includes('涩谷') && !exScanned.includes('新宿') && !exScanned.includes('{{user}}'));
  assert.ok(exScanned.includes('神奈川县 川崎市 川崎区 丸大ホール。'));
  assert.equal(inScanned, exScanned);
  // TN keeps outer time prose ('下午五点') while masking comment
  assert.ok(tnScanned.includes('下午五点') && !tnScanned.includes('34分钟'));

  // Location comment isolation anywhere in the input
  const midCommentInput = `先给神田打电话${buildLocationComment('下北泽 SHELTER')}顺便提起横滨`;
  const midInScanned = inputChannelPlaceText(midCommentInput, 'IN', true);
  assert.ok(!midInScanned.includes('神田') && !midInScanned.includes('横滨'));
  assert.ok(midInScanned.includes('下北泽 SHELTER。'));

  // 100% fallback when no geo comment exists
  const plainInput = '傍晚去涩谷站八公口散步';
  assert.equal(inputChannelPlaceText(plainInput, 'IN', true), plainInput);

  // Container card filtering & unshallow character + persona lorebook reading
  assert.equal(isContainerCardName('东京生活模拟器'), true);
  assert.equal(isContainerCardName('旁白'), true);
  assert.equal(isContainerCardName('河原木桃香'), false);

  const anchorParsed = parseAnchorWorldbookText(`[角色常驻活动据点]
- 河原木桃香
  · 住处：神奈川县·川崎市·幸区·河原町团地（木造公寓）
  · 工作：神奈川县·川崎市·川崎区·丸大ホール（兼职）
  · 常去：东京都·世田谷区·下北泽·SHELTER（演出）`);
  assert.equal(anchorParsed.length, 1);
  assert.equal(anchorParsed[0].home.path, '神奈川县·川崎市·幸区·河原町团地');
  assert.equal(anchorParsed[0].work.path, '神奈川县·川崎市·川崎区·丸大ホール');
  assert.equal(anchorParsed[0].school,null);
  assert.equal(anchorParsed[0].hangouts[0].path, '东京都·世田谷区·下北泽·SHELTER');

  const unshallowed = [];
  const ctx = {
    characterId: 1,
    name1: '井芹仁菜',
    userAvatar: 'nina.png',
    powerUserSettings: {
      persona_description: '来自熊本的高中退学少女',
      persona_descriptions: {
        'nina.png': { title: '主唱', lorebook: '仁菜个人设定书' },
      },
    },
    characters: [
      { name: '东京RPG模拟器', avatar: 'sim.png', shallow: false, description: '系统容器' },
      { name: '河原木桃香', avatar: 'momoka.png', shallow: true, description: '' },
    ],
    unshallowCharacter: async idx => {
      unshallowed.push(idx);
      ctx.characters[idx].shallow = false;
      ctx.characters[idx].description = '前钻石星尘吉他手';
      ctx.characters[idx].data = { extensions: { world: '桃香世界书' } };
    },
    loadWorldInfo: async name => {
      if (name === '仁菜个人设定书') {
        return { entries: { '0': { comment: '家乡与现居', content: '现居川崎市幸区', disable: false } } };
      }
      if (name === '桃香世界书') {
        return { entries: { '0': { comment: '【Living Japan】角色常驻据点', content: '- 河原木桃香\n  · 住处：神奈川县·川崎市·幸区·河原町团地', disable: false } } };
      }
      return null;
    },
  };

  const castRead = await readActiveCastCharacters(ctx, { includeWorldbooks: true, includePersona: true });
  assert.deepEqual(unshallowed, [1]);
  assert.equal(castRead.playableCards.length, 1);
  assert.equal(castRead.playableCards[0].name, '河原木桃香');
  assert.equal(castRead.hasAnchorWorldbookEntry, true);
  assert.equal(castRead.persona.name, '井芹仁菜');
  assert.equal(castRead.persona.loreEntries[0].content, '现居川崎市幸区');

  const personaOnly = await readActiveUserPersona(ctx);
  assert.equal(personaOnly.lorebook, '仁菜个人设定书');
});

test('Step 1B：V3.1 全46单字前缀 -> 39组干净戏剧动作、三态距离出行筛项、零句号与光标停在注释前纯追加', () => {
  assert.equal(ALL_46_PREFIXES.size, 46);
  assert.equal(V31_SCENES.filter(s => !s.isUnknown).length, 39);
  assert.equal(V31_SCENES.length, 40);

  // Zero regional slang & zero trailing periods across all 39 scene groups
  const bannedSlang = /歇脚|撺掇|串门|支招|比划|跑腿|蹭|喝多的|塞给|堵住|续摊/u;
  for (const sc of V31_SCENES) {
    for (const act of sc.actions) {
      for (const field of [act.tag, act.off, act.on]) {
        assert.ok(!bannedSlang.test(field), `Scene ${sc.id} contains banned slang: ${field}`);
        assert.ok(!/[。．.]$/u.test(field), `Scene ${sc.id} ends with period: ${field}`);
      }
    }
  }

  // Every single one of the 46 prefixes maps to an active scene with >= 3 actions and preserves its own seal
  for (const item of MAP_POINT_CATEGORIES_V3) {
    const resolved = resolveCastSceneForPlace({ id: `test:${item.id}`, name: '测试店', prefix: item.id });
    assert.notEqual(resolved.sceneId, 'unknown', `Prefix ${item.id} fell into unknown`);
    assert.equal(resolved.seal, item.id);
    assert.ok(resolved.scene.actions.length >= 3, `Prefix ${item.id} has < 3 actions`);
  }

  // Distance dynamic travel mode filtering
  const orig = { id: 'p:a', name: '下北泽站' };
  const dest = { id: 'p:b', name: '丸大ホール' };
  const nearOpts = computeCastTravelOptions({
    originPlace: orig,
    destinationPlace: dest,
    transitResult: {
      estimates: {
        walking: { ok: true, minutes: 8 },
        public_transit: { ok: true, minutes: 5, railPath: { lineSegments: [{ lineLabel: '小田急线' }] } },
        driving: { ok: true, minutes: 4 },
      },
    },
  });
  assert.deepEqual(nearOpts.modes.map(m => m.id), ['walking', 'location_only']);

  const midOpts = computeCastTravelOptions({
    originPlace: orig,
    destinationPlace: dest,
    transitResult: {
      estimates: {
        walking: { ok: true, minutes: 24 },
        public_transit: { ok: true, minutes: 11, railPath: { lineSegments: [{ lineLabel: '小田急线' }] } },
        driving: { ok: true, minutes: 10 },
      },
    },
  });
  assert.deepEqual(midOpts.modes.map(m => m.id), ['public_transit', 'walking', 'driving', 'location_only']);

  const farOpts = computeCastTravelOptions({
    originPlace: orig,
    destinationPlace: dest,
    transitResult: {
      estimates: {
        walking: { ok: true, minutes: 145 },
        public_transit: { ok: true, minutes: 34, railPath: { lineSegments: [{ lineLabel: '京王井之头线' }, { lineLabel: 'JR南武线' }] } },
        driving: { ok: true, minutes: 38 },
      },
    },
  });
  assert.deepEqual(farOpts.modes.map(m => m.id), ['public_transit', 'driving', 'location_only']);

  // Payload physical isolation: {{user}} and character names strictly OUTSIDE <!--...-->
  const awayScene = resolveCastSceneForPlace({ id: 'p:b', name: '丸大ホール', prefix: '酒' }).scene;
  const movePayload = buildCastActionPayload({
    kind: 'drama',
    actionDef: awayScene.actions[0],
    characterName: '由比滨结衣',
    placeShortLabel: '丸大ホール',
    isSame: false,
    prependUserMacro: true,
    selectedMode: 'public_transit',
    travelOptions: farOpts,
    originPlace: orig,
    destinationPlace: dest,
  });
  assert.equal(movePayload.spokenText, '{{user}}去丸大ホール和由比滨结衣碰一杯');
  assert.ok(movePayload.geoComment.startsWith('<!--traffic info：'));
  assert.ok(!movePayload.geoComment.includes('{{user}}'));
  assert.ok(!movePayload.geoComment.includes('由比滨'));
  assert.ok(movePayload.geoComment.includes('丸大ホール（目的地）'));

  // Same place uses '在' + pure location info
  const samePayload = buildCastActionPayload({
    kind: 'drama',
    actionDef: awayScene.actions[0],
    characterName: '河原木桃香',
    placeShortLabel: '丸大ホール',
    isSame: true,
    prependUserMacro: false,
    destinationPlace: dest,
  });
  assert.equal(samePayload.spokenText, '在丸大ホール和河原木桃香碰一杯');
  assert.equal(samePayload.geoComment, '<!--location info： 丸大ホール（目的地） -->');

  // Remote message emits ZERO HTML comment
  const msgPayload = buildCastActionPayload({
    kind: 'msg',
    characterName: '河原木桃香',
    placeShortLabel: '丸大ホール',
    isSame: false,
    prependUserMacro: true,
    destinationPlace: dest,
  });
  assert.equal(msgPayload.spokenText, '{{user}}给河原木桃香发消息');
  assert.equal(msgPayload.geoComment, '');

  // Pure append into #send_textarea with caret positioned right BEFORE <!--...-->
  let caret = [-1, -1];
  let inputEvents = 0;
  const mockTa = {
    value: '今晚排练结束后',
    focus() {},
    setSelectionRange(s, e) { caret = [s, e]; },
    dispatchEvent(ev) { if (ev?.type === 'input') inputEvents += 1; },
  };
  const inj = injectActionIntoTextarea(mockTa, movePayload.spokenText, movePayload.geoComment);
  assert.equal(inj.ok, true);
  assert.equal(inputEvents, 1);
  const expectedVisible = '今晚排练结束后，{{user}}去丸大ホール和由比滨结衣碰一杯';
  assert.equal(mockTa.value, expectedVisible + movePayload.geoComment);
  assert.deepEqual(caret, [expectedVisible.length, expectedVisible.length]);
  assert.equal(mockTa.value.slice(caret[0], caret[0] + 4), '<!--');
});

test('Step 1B：PC 山雀三层纸轴（合拢竖轴 / 左右立轴8行432px卷轴 / 纯无边和纸抽屉）与手机 360px 多层底栏真实浏览器核验', systemBrowser, async t => {
  const imports = `
    import { createFloatingEntry } from '/src/floating-entry.js';
    import { createCastInteractionUI } from '/src/cast-interaction-ui.js';
  `;
  const results = await runLayoutCheck(t, ['desktop'], imports, async () => {
    const check = (cond, msg) => { if (!cond) throw new Error(msg); };
    frameElement.style.cssText = 'border:0;width:1280px;height:820px';
    document.body.replaceChildren();

    const formSheld = document.createElement('div');
    formSheld.id = 'form_sheld';
    formSheld.style.whiteSpace = 'nowrap';
    const sendForm = document.createElement('div');
    sendForm.id = 'send_form';
    const sendTa = document.createElement('textarea');
    sendTa.id = 'send_textarea';
    sendForm.append(sendTa);
    formSheld.append(sendForm);
    document.body.append(formSheld);

    let time = 0, seq = 0;
    const timers = new Map();
    const fakeWin = {
      innerWidth: 1280,
      innerHeight: 820,
      performance: { now: () => time },
      setTimeout(fn, ms) { const id = ++seq; timers.set(id, { at: time + ms, fn }); return id; },
      clearTimeout(id) { timers.delete(id); },
      addEventListener: window.addEventListener.bind(window),
      removeEventListener: window.removeEventListener.bind(window),
      matchMedia: window.matchMedia.bind(window),
      Event: window.Event,
    };
    const advance = ms => {
      const end = time + ms;
      while (timers.size) {
        const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
        if (!next || next[1].at > end) break;
        timers.delete(next[0]);
        time = next[1].at;
        next[1].fn();
      }
      time = end;
    };

    const state = {
      livingJapanSettings: { masterEnabled: true, castTrackingEnabled: true, castPrependUserMacro: false },
      extensionUi: {
        theme: 'day',
        favorites: [{ entityId: 'p:fav_shelter', name: '下北泽SHELTER', displayName: '常用1' }],
      },
    };
    const subs = new Set();
    const store = {
      read: () => state,
      async update(fn) { fn(state); subs.forEach(s => s(state)); return state; },
      subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    };

    let mainOpens = 0;
    const entry = createFloatingEntry({
      document,
      window: fakeWin,
      store,
      open: () => { mainOpens += 1; },
    });

    // Wait for both entry and cast stylesheets to load
    const chars10 = Array.from({ length: 10 }, (_, idx) => ({
      id: 'char_' + idx,
      name: idx === 0 ? '河原木桃香' : '登场角色' + (idx + 1),
      isPresent: idx === 1,
      isUnknown: idx === 9,
      isManual: false,
      placeEntity: idx === 9 ? null : { id: idx === 1 ? 'p:main' : 'p:away_' + idx, name: idx === 0 ? '丸大ホール' : '店铺' + idx, prefix: idx === 0 ? '酒' : '咖' },
      shortLabel: idx === 9 ? '位置未明' : (idx === 0 ? '丸大ホール' : '店铺' + idx),
      areaLabel: idx === 0 ? '川崎站东口' : '下北泽',
    }));
    const mockCastState = {
      chatId: 'chat-step1b',
      floorIndex: 1,
      sourceKind: 'cast_tag',
      clockLabel: '17:45',
      dateLabel: '12/08',
      weekdayLabel: '周二',
      weatherLabel: '小雨',
      timeWeatherSummary: '12/08 周二 · 17:45 · 小雨',
      mainPlace: { id: 'p:main', name: '下北泽南口商店街', prefix: '街' },
      mainAreaLabel: '世田谷区',
      mainLocationLabel: '下北泽南口商店街',
      fullStageLabel: '世田谷区 · 下北泽南口商店街',
      hasMainStage: true,
      recentPlaces: [{ id: 'p:rec_kinokuniya', name: '纪伊国屋书店新宿本店', areaLabel: '新宿东口' }],
      anchoredCharacters: [{
        name: '河原木桃香',
        home: { path: '神奈川县·川崎市·幸区·河原町团地一带', note: '团地公寓' },
        workOrSchool: { path: '神奈川县·川崎市·川崎区·银柳街一带', note: '街头演出与兼职' },
        workKind: '工作',
        hangouts: [{ path: '神奈川县·川崎市·川崎区·丸大ホール', note: '常去喝一杯' }],
      }],
      hasActiveCard: true,
      hasAnchorWorldbookEntry: false,
      characters: chars10,
    };
    let lastBoundArgs = null;
    let mapPickCalls = [];
    const tracker = {
      getState: () => mockCastState,
      refresh: async () => mockCastState,
      addManualCharacter: async () => mockCastState,
      removeCharacter: async () => mockCastState,
      bindCharacterPlace: async (cid, opts) => {
        lastBoundArgs = { cid, opts };
        return mockCastState;
      },
    };

    const castUi = createCastInteractionUI({
      document,
      window: fakeWin,
      store,
      entry,
      tracker,
      getEngine: () => ({ data: {}, normalizeSettings: s => ({ masterEnabled: true, castTrackingEnabled: true, castPrependUserMacro: false, ...s }) }),
      getCatalog: () => ({
        get: id => (id === 'p:fav_shelter' ? { id: 'p:fav_shelter', name: '下北泽SHELTER', prefix: '剧' } : null),
        resolve: async id => (id === 'p:fav_shelter' ? { id: 'p:fav_shelter', name: '下北泽SHELTER', prefix: '剧' } : null),
        search: async () => [],
      }),
      openMainPanel: () => { mainOpens += 1; },
      getSelectedMapPlace: () => ({ id: 'p:map_picked', name: '井之头恩赐公园', prefix: '园' }),
      beginMapPlacePickForChar: async req => { mapPickCalls.push(req); },
      suppliedTransitService: {
        estimateAll: () => ({
          estimates: {
            walking: { ok: true, minutes: 165 },
            public_transit: { ok: true, minutes: 34, railPath: { lineSegments: [{ lineLabel: '京王井之头线' }, { lineLabel: 'JR南武线' }] } },
            driving: { ok: true, minutes: 38 },
          },
        }),
      },
    });

    for (const id of ['living-japan-entry-styles', 'living-japan-cast-styles']) {
      const link = document.getElementById(id);
      if (link && !link.sheet) await new Promise(r => link.addEventListener('load', r, { once: true }));
    }
    castUi.render();

    // 1) PC Level-1 Single-Roller "Scroll of Seals" (dock="right" -> single roller on LEFT, zero dual rods, custom scrollbar)
    const level1 = document.querySelector('#living-japan-cast-pc .lj-level1-scroll');
    check(level1, 'PC Level-1 scroll missing');
    check(level1.querySelectorAll('.lj-vrod-exquisite').length === 0, 'Dual clamping rods must be completely removed');
    const rollersRight = level1.querySelectorAll('.lj-single-roller');
    check(rollersRight.length === 1 && rollersRight[0].dataset.rollerSide === 'left' && level1.firstElementChild === rollersRight[0],
      'Right-docked scroll must unroll leftward with single roller on the LEFT');
    const rosterList = level1.querySelector('.lj-roster-list');
    const firstRow = level1.querySelector('.lj-roster-row');
    check(firstRow.offsetHeight === 54, 'Roster row must be fixed 54px, got ' + firstRow.offsetHeight);
    check(rosterList.offsetHeight === 432 && rosterList.scrollHeight === 540, '10 chars must cap at 8 rows = 432px without half-row cut, got ' + rosterList.offsetHeight);
    check(entry.control.hasAttribute('data-cast-perched') && entry.control.dataset.castPerchKind === 'side', 'Shima bird must be perched in side mode');
    check(getComputedStyle(rosterList, '::-webkit-scrollbar').width === '6px', 'Custom scrollbar width missing');
    check(getComputedStyle(rosterList, '::-webkit-scrollbar-button').display === 'none', 'Native scrollbar arrow buttons must be hidden');

    // 2) Slow roll-up timing ("让人有心理准备"): NOT closed at 1.2s or 4.0s; begins closing at 5.2s; hover cancels mid-roll!
    advance(4000);
    check(!document.querySelector('#living-japan-cast-pc .lj-closed-scroll'), 'Must NOT snap closed quickly after 4.0s');
    advance(1150);
    check(!document.querySelector('#living-japan-cast-pc [data-closing]'), '5 秒内卷轴仍然可用');
    advance(150); // 5300 ms, inside the visible roll-up.
    const closingLevel1 = document.querySelector('#living-japan-cast-pc .lj-level1-scroll');
    check(closingLevel1?.getAttribute('data-closing') === 'auto', 'Must enter slow visible auto-closing phase before collapsing');
    check(getComputedStyle(closingLevel1).animationTimingFunction === 'linear',
      'Roll-close animation must use constant-velocity linear timing, got ' + getComputedStyle(closingLevel1).animationTimingFunction);
    // Unrelated render() mid-close must NOT wipe data-closing or jump scroll to (0,0)
    const lockedRectBefore = closingLevel1.getBoundingClientRect();
    castUi.render();
    const closingAfterRender = document.querySelector('#living-japan-cast-pc .lj-level1-scroll');
    check(closingAfterRender?.getAttribute('data-closing') === 'auto' && Math.abs(closingAfterRender.getBoundingClientRect().left - lockedRectBefore.left) < 2,
      'Mid-close render() must preserve data-closing and locked screen coordinates');
    // Hover mid-roll -> must cancel closing immediately!
    document.getElementById('living-japan-cast-pc').dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }));
    check(!closingLevel1.hasAttribute('data-closing'), 'Hovering mid-roll must immediately cancel closing');
    document.getElementById('living-japan-cast-pc').dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }));

    // Let full 5200ms idle + 500ms linear roll-up complete -> single 54px cylindrical Scroll of Seals (.lj-closed-scroll) with dual-column plaque
    advance(5800);
    const closedScroll = document.querySelector('#living-japan-cast-pc .lj-closed-scroll');
    check(closedScroll && closedScroll.querySelector('.lj-closed-plaque') && closedScroll.querySelectorAll('.lj-closed-rod-slim').length === 0,
      'Edge idle must settle into single cylindrical Scroll of Seals');
    check(closedScroll.offsetWidth === 54, 'Vertical closed cylinder must be 54px wide, got ' + closedScroll.offsetWidth);
    const plaqueText = closedScroll.textContent || '';
    check(plaqueText.includes('在场1') && plaqueText.includes('场外9') && plaqueText.includes('12/08 周二 · 17:45 · 小雨') && plaqueText.includes('世田谷区 · 下北泽南口商店街'),
      'Closed plaque must display split counts + full scanned date/weekday/clock/weather + area & main venue: ' + plaqueText);

    // 3) Fast one-shot hover-open, persistent Level-1 zero-flicker across clicks, reconstructed "改位置" chips + map pick
    closedScroll.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }));
    const unfurledLevel1 = document.querySelector('#living-japan-cast-pc .lj-level1-scroll');
    const unfurledRoster = unfurledLevel1?.querySelector('.lj-roster-list');
    check(unfurledRoster && unfurledLevel1.getAttribute('data-unfurling') === 'true',
      'Initial open from closed cylinder must trigger one-shot data-unfurling="true"');
    advance(280);
    check(!unfurledLevel1.hasAttribute('data-unfurling'), 'One-shot data-unfurling attribute must clear after initial unfurl');
    unfurledRoster.scrollTop = 108;
    unfurledRoster.dispatchEvent(new Event('scroll'));

    const unfurledRow = document.querySelector('#living-japan-cast-pc .lj-roster-row[data-char-id="char_0"]');
    unfurledRow.click();
    check(document.querySelector('#living-japan-cast-pc .lj-level1-scroll') === unfurledLevel1 && !unfurledLevel1.hasAttribute('data-unfurling'),
      'Selecting a character MUST preserve persistent Level-1 DOM node without re-triggering unfurl animation');
    const level2 = document.querySelector('#living-japan-cast-pc .lj-level2-pure-paper');
    check(level2 && level2.querySelectorAll('.lj-vrod-exquisite,.lj-closed-rod-slim,.lj-single-roller').length === 0,
      'Level-2 action drawer must be 100% pure rimless paper');
    check(document.querySelector('#living-japan-cast-pc .lj-roster-list').scrollTop === 108,
      'Clicking a character must preserve roster scrollTop');

    // Click drama button 0 -> pure append to #send_textarea, zero trailing period, caret before <!--traffic info, ZERO DOM replacement!
    const dramaBtn0 = level2.querySelector('[data-cast-action="inject-drama"][data-idx="0"]');
    dramaBtn0.click();
    check(sendTa.value.startsWith('去丸大ホール和河原木桃香碰一杯<!--traffic info：'), 'PC drama injection mismatch: ' + sendTa.value);
    check(sendTa.selectionStart === '去丸大ホール和河原木桃香碰一杯'.length, 'Caret not placed right before comment');
    check(document.querySelector('#living-japan-cast-pc .lj-level1-scroll') === unfurledLevel1 && dramaBtn0.isConnected && dramaBtn0.getAttribute('data-just-injected') === 'true',
      'Injecting an action must patch button in-place without rebuilding Level-1 or Level-2 DOM');
    advance(950);
    check(dramaBtn0.isConnected && dramaBtn0.getAttribute('data-just-injected') === 'false' && !unfurledLevel1.hasAttribute('data-unfurling'),
      '900ms flash reset must also patch in-place with zero flicker');

    // Reconstructed "改位置" panel: top 1-click "设为同行", 4-tier candidate chips, and "打开地图选点"
    level2.querySelector('[data-cast-action="toggle-rebind-place"]').click();
    const rebindPanel = document.querySelector('#living-japan-cast-pc [data-cast-rebind-bar]');
    check(rebindPanel && rebindPanel.querySelector('[data-cast-action="bind-char-present"]')?.textContent.includes('设为同行（跟随当前主舞台：下北泽南口商店街）'),
      'Rebind panel must feature independent top-row "设为同行" button without requiring search');
    const chipTexts = [...rebindPanel.querySelectorAll('.lj-rebind-chip')].map(n => n.textContent);
    check(chipTexts.some(t => t.includes('地图刚选') && t.includes('井之头恩赐公园')) &&
          chipTexts.some(t => t.includes('住处') && t.includes('河原町团地一带')) &&
          chipTexts.some(t => t.includes('常用') && t.includes('下北泽SHELTER')) &&
          chipTexts.some(t => t.includes('近期') && t.includes('纪伊国屋书店新宿本店')),
      'Rebind panel must render 4-tier quick candidate chips (map / anchor / favorite / recent): ' + chipTexts.join(' | '));
    rebindPanel.querySelector('[data-cast-action="open-map-pick-for-char"]').click();
    check(mapPickCalls.length === 1 && mapPickCalls[0].charName === '河原木桃香',
      'Clicking 打开地图选点 must invoke bidirectional main map picker');
    rebindPanel.querySelector('.lj-rebind-chip[data-chip-kind="anchor"]').click();
    check(lastBoundArgs?.cid === 'char_0' && lastBoundArgs?.opts?.placePath?.includes('河原町团地一带'),
      'Clicking anchor candidate chip must bind character directly');
    // Closing Level-2 drawer keeps Level-1 persistent node untouched
    document.querySelector('#living-japan-cast-pc [data-cast-action="close-pc-drawer"]')?.click();
    check(document.querySelector('#living-japan-cast-pc .lj-level1-scroll') === unfurledLevel1 && !document.querySelector('#living-japan-cast-pc .lj-level2-pure-paper'),
      'Closing Level-2 drawer must never rebuild Level-1 scroll');

    // A trip to the chat input leaves enough time to return, then the roster settles by itself.
    document.getElementById('living-japan-cast-pc').dispatchEvent(new PointerEvent('pointerleave', {bubbles:true}));
    document.body.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true}));
    sendTa.focus();
    advance(5000);
    check(!document.querySelector('#living-japan-cast-pc .lj-closed-scroll'), '输入框获得焦点后保留五秒');
    advance(900);
    check(Boolean(document.querySelector('#living-japan-cast-pc .lj-closed-scroll')), '离开后六秒内自然收回');
    document.querySelector('#living-japan-cast-pc [data-cast-action="expand-edge"]').click();

    // Manual collapse button plays 520ms smooth roll-up, then reopening restores scrollTop = 108 (until new cast floor scanned)
    document.querySelector('#living-japan-cast-pc [data-cast-action="collapse-edge"]').click();
    check(document.querySelector('#living-japan-cast-pc .lj-level1-scroll')?.getAttribute('data-closing') === 'manual',
      'Manual collapse button must play smooth closing animation');
    advance(600);
    const closedAgain = document.querySelector('#living-japan-cast-pc .lj-closed-scroll');
    check(closedAgain, 'Manual collapse did not finish into closed cylinder');
    // Stationary cursor still resting over closed cylinder must not bounce-open until pointer leaves and re-enters
    closedAgain.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }));
    check(Boolean(document.querySelector('#living-japan-cast-pc .lj-closed-scroll')), 'Stationary cursor after manual close must not bounce scroll back open');
    closedAgain.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }));
    closedAgain.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }));
    check(document.querySelector('#living-japan-cast-pc .lj-roster-list')?.scrollTop === 108,
      'Reopening without new cast scan must restore previous scrollTop 108');
    // Simulate new scanned cast floor -> resets scrollTop to 0
    mockCastState.floorIndex = 2;
    castUi.render();
    check(document.querySelector('#living-japan-cast-pc .lj-roster-list')?.scrollTop === 0,
      'Newly scanned cast floor must reset roster scrollTop to 0');

    // 4) Four-edge orientation check: left (roller on RIGHT), top (roller on BOTTOM + upside-down trapeze swing bird), bottom (roller on TOP + balancing bird)
    await store.update(d => {
      d.extensionUi.entryPosition = { x: 0, y: 160 };
      d.extensionUi.entryDockEdge = 'left';
    });
    const leftScroll = document.querySelector('#living-japan-cast-pc .lj-level1-scroll[data-dock="left"]');
    check(leftScroll && leftScroll.lastElementChild?.classList.contains('lj-single-roller') && leftScroll.lastElementChild.dataset.rollerSide === 'right',
      'Left-docked scroll must unroll rightward with single roller on the RIGHT');

    await store.update(d => {
      d.extensionUi.entryPosition = { x: 520, y: 0 };
      d.extensionUi.entryDockEdge = 'top';
    });
    const topScroll = document.querySelector('#living-japan-cast-pc .lj-level1-scroll[data-dock="top"]');
    check(topScroll && topScroll.lastElementChild?.dataset.rollerSide === 'bottom',
      'Top-docked scroll must unroll downward with horizontal roller at BOTTOM');
    check(entry.control.dataset.castPerchKind === 'top' && entry.button.querySelector('.shima-top-swing-wrap'),
      'Top-docked Shima must hang upside-down in trapeze swing pose below bottom roller');
    const topScrollRect = topScroll.getBoundingClientRect();
    const topBirdRect = entry.control.getBoundingClientRect();
    check(topBirdRect.top === 0 && topBirdRect.left === 520 && topScrollRect.top >= topBirdRect.bottom, 'Top dock must preserve the bird anchor and extend the roster below it');
    // Focus and click top-docked 收卷 ▴ button -> must cleanly play manual close without focusout innerHTML NotFoundError!
    const topCollapseBtn = topScroll.querySelector('[data-cast-action="collapse-edge"]');
    topCollapseBtn.focus();
    topCollapseBtn.click();
    check(topScroll.getAttribute('data-closing') === 'manual' && entry.control.getBoundingClientRect().top === topBirdRect.top && getComputedStyle(entry.control).transform === 'none',
      'Manual collapse must roll the paper while preserving the bird anchor');
    advance(600);
    check(!entry.control.hasAttribute('data-cast-closing') && getComputedStyle(entry.control).transform === 'none',
      'Static perched/closed state must clear transform so position:fixed submenus stay intact');
    const topClosedCylinder = document.querySelector('#living-japan-cast-pc .lj-closed-scroll[data-dock="top"]');
    check(topClosedCylinder && topClosedCylinder.offsetHeight === 44, 'Top-docked manual collapse did not finish into 44px horizontal cylinder, got ' + topClosedCylinder?.offsetHeight);
    topClosedCylinder.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }));
    topClosedCylinder.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }));

    await store.update(d => {
      d.extensionUi.entryPosition = { x: 520, y: 762 };
      d.extensionUi.entryDockEdge = 'bottom';
    });
    const botScroll = document.querySelector('#living-japan-cast-pc .lj-level1-scroll[data-dock="bottom"]');
    check(botScroll && botScroll.firstElementChild?.dataset.rollerSide === 'top',
      'Bottom-docked scroll must unroll upward with horizontal roller at TOP');
    check(entry.control.dataset.castPerchKind === 'bottom' && entry.button.querySelector('.shima-bottom-balance-wrap'),
      'Bottom-docked Shima must stand balancing on top of upper roller');
    const botScrollRect = botScroll.getBoundingClientRect();
    const botBirdRect = entry.control.getBoundingClientRect();
    check(botBirdRect.bottom === fakeWin.innerHeight && botBirdRect.left === 520 && botScrollRect.bottom <= botBirdRect.top, 'Bottom dock must preserve the bird anchor and extend the roster above it');

    // 5) Undocked floating scroll -> never auto-collapses and shows 未贴边常驻
    await store.update(d => {
      d.extensionUi.entryPosition = { x: 480, y: 140 };
      d.extensionUi.entryDockEdge = null;
    });
    document.getElementById('living-japan-cast-pc').dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }));
    advance(9000);
    check(!document.querySelector('#living-japan-cast-pc .lj-closed-scroll'), 'Undocked scroll must never auto-collapse');
    check(document.querySelector('#living-japan-cast-pc .lj-undocked-tag')?.textContent === '未贴边常驻', 'Undocked tag missing');

    const dragTitle = document.querySelector('#living-japan-cast-pc .lj-level1-head');
    const drag = (target, type, x, y) => target.dispatchEvent(new PointerEvent(type, {bubbles:true, pointerId:3, button:0, clientX:x, clientY:y}));
    drag(dragTitle, 'pointerdown', 500, 250);
    drag(document, 'pointermove', 500, 557);
    const drop = entry.control.getBoundingClientRect();
    drag(document, 'pointerup', 500, 557);
    check(entry.control.getBoundingClientRect().y === drop.y && store.read().extensionUi.entryPosition.y === drop.y && !store.read().extensionUi.entryDockEdge, '拖卷轴标题松手后，鸟应原位保存，不受纸张高度推移');

    // In a crowded desktop viewport the closed interface occupies only the name tab.
    const panel = document.createElement('div');
    panel.id = 'living-japan-viewport';
    panel.style.cssText = 'position:fixed;left:0;top:0;width:605px;height:740px';
    const innerFrame = document.createElement('iframe');
    panel.append(innerFrame);
    document.body.append(panel);
    fakeWin.innerWidth = 620;
    fakeWin.innerHeight = 760;
    frameElement.style.cssText = 'border:0;width:620px;height:760px';
    await store.update(d => {
      d.extensionUi.entryPosition = {x:562, y:280};
      d.extensionUi.entryDockEdge = 'right';
      d.extensionUi.keepBirdWithPanel = true;
    });
    const birdAnchor = entry.control.getBoundingClientRect();
    entry.setOpen(true);
    for (const theme of ['day','night']) {
      await store.update(d => { d.extensionUi.theme = theme; });
      const micro = castUi.pcRoot.querySelector('.lj-cast-micro');
      check(micro?.offsetWidth > 0 && micro.offsetWidth < 100, '拥挤时仅保留紧凑名录签');
      check(entry.button.getBoundingClientRect().width < birdAnchor.width, '主面板拥挤时小鸟应贴在原侧边');
      micro.click();
      advance(280); // Measure the open paper after its existing unroll animation.
      const roster = castUi.pcRoot.querySelector('.lj-level1-scroll');
      const list = roster.querySelector('.lj-roster-list');
      const where = roster.getBoundingClientRect();
      check(list.clientHeight < 432 && list.scrollHeight > list.clientHeight && list.clientHeight >= 54, '余高不足应在名录内部滚动');
      list.scrollTop = 108;
      list.dispatchEvent(new Event('scroll'));
      roster.querySelector('[data-cast-action="select-pc-char"]').click();
      const paper = castUi.pcRoot.querySelector('.lj-level2-pure-paper');
      const actionRect = paper.getBoundingClientRect();
      check(roster.inert && getComputedStyle(roster).visibility === 'hidden' && Math.abs(actionRect.left-where.left) <= 1
        && Math.abs(actionRect.top-where.top) <= 1, '620px 窗只在名录位置呈现行动页：' + JSON.stringify({ roster: where, action: actionRect, inert: roster.inert, visibility: getComputedStyle(roster).visibility }));
      paper.querySelector('.lj-roster-back').click();
      check(!roster.inert && list.scrollTop === 108, '返回原名录应保留翻到的位置');
      innerFrame.contentDocument.body.dispatchEvent(new Event('pointerdown', {bubbles:true}));
      advance(5000);
      check(!castUi.pcRoot.querySelector('.lj-cast-micro'), '点击工作区后保留五秒');
      advance(650);
      check(Boolean(castUi.pcRoot.querySelector('.lj-cast-micro')), '离开后六秒内收回微签');
      const fixed = entry.control.getBoundingClientRect();
      check(fixed.x === birdAnchor.x && fixed.y === birdAnchor.y, '展开、进入行动、返回与收回应保持鸟的位置');
    }
    entry.setOpen(false);
    fakeWin.innerWidth = 900;
    fakeWin.innerHeight = 640;
    frameElement.style.cssText = 'border:0;width:900px;height:640px';
    panel.style.cssText = 'position:fixed;inset:8px 0';
    await store.update(d => { delete d.extensionUi.entryPosition; delete d.extensionUi.entryDockEdge; });
    entry.revealFromCompanion();
    const freshAnchor = entry.control.getBoundingClientRect();
    entry.setOpen(true);
    check(Boolean(castUi.pcRoot.querySelector('.lj-cast-micro')) && freshAnchor.right < 900, '900px 横窗使用从未拖动的新用户默认鸟位');
    check(entry.control.dataset.edgeHidden === 'right' && entry.control.getBoundingClientRect().x === freshAnchor.x && entry.control.getBoundingClientRect().y === freshAnchor.y,
      '没有保存过鸟位置时，拥挤面板也应保持默认鸟位的边距');
    entry.setOpen(false);
    entry.setUpdateSummary({kind:'program',signature:'test-notice',program:{},packs:{items:[]}});
    entry.setOpen(true);
    check(!entry.control.hasAttribute('data-edge-hidden') && !entry.control.querySelector('.lj-shima-speech-bubble').hidden, '显示提示期间保持鸟和提示可见');
    advance(14000);
    check(entry.control.dataset.edgeHidden === 'right' && entry.control.getBoundingClientRect().x === freshAnchor.x,
      '提示结束后由空闲计时收拢也应保留默认边距');
    entry.setOpen(false);
    panel.remove();

    // 4) Switch to narrow mobile 360px viewport -> hides floating bird, shows Layer 0 + mutually exclusive upward sheets
    fakeWin.innerWidth = 360;
    frameElement.style.cssText = 'border:0;width:360px;height:640px';
    formSheld.style.cssText = 'position:fixed;bottom:0;left:0;width:360px';
    castUi.render();

    check(document.body.dataset.ljMobileBar === 'active', 'Mobile bar body flag missing at 360px');
    check(getComputedStyle(entry.control).display === 'none', 'Floating bird must be hidden by default on 360px mobile');
    const mobBar = document.getElementById('living-japan-mobile-cast-bar');
    check(mobBar && !mobBar.hidden && mobBar.nextElementSibling === sendForm, 'Mobile bar must mount right above #send_form');
    const layer0 = mobBar.querySelector('.lj-mob-layer0');
    check(layer0.scrollWidth <= 361, 'Mobile Layer 0 overflowed 360px width: ' + layer0.scrollWidth);

    const tap = node => {
      const rect = node.getBoundingClientRect();
      const hitAtButton = () => document.elementFromPoint(rect.left + rect.width/2, rect.top + rect.height/2);
      const hit = hitAtButton();
      check(hit && node.contains(hit), '手机提醒按钮无法点中：' + node.className);
      // On touch hardware the pointer leaves before the compatibility click is dispatched.
      const touch = (target,type) => target.dispatchEvent(new PointerEvent(type,{pointerType:'touch',pointerId:4,bubbles:!['pointerenter','pointerleave'].includes(type)}));
      touch(entry.control,'pointerenter');
      touch(hit,'pointerdown');
      touch(hit,'pointerup');
      touch(entry.control,'pointerleave');
      check(node.contains(hitAtButton()),'触屏松手后点击目标消失：'+node.className);
      hit.click();
    };
    for (const theme of ['day','night']) {
      await store.update(d=>{d.extensionUi.theme=theme;});
      entry.setGuardSummary({kind:'missing-month-day',floor:1});
      const bubble=entry.control.querySelector('.lj-shima-speech-bubble'), card=entry.control.querySelector('.lj-shima-help');
      const r=bubble.getBoundingClientRect();
      check(r.width>0 && r.left>=0 && r.right<=360 && r.top>=0 && r.bottom<=mobBar.getBoundingClientRect().top, '手机底栏上方缺少山雀提醒');
      check(!entry.button.offsetWidth && entry.control.dataset.theme===theme,'手机上出现重复山雀或主题未同步');
      tap(bubble.querySelector('.lj-shima-speech-action'));
      check(!card.hidden && card.offsetWidth>0 && card.getBoundingClientRect().bottom<=mobBar.getBoundingClientRect().top,'手机小抄遮挡底栏');
      tap(card.querySelector('.lj-shima-help-close'));
      entry.setGuardSummary({kind:'missing-month-day',floor:2});
      tap(bubble.querySelector('.lj-shima-speech-dismiss'));
      entry.setGuardSummary({kind:'missing-month-day',floor:3});
      check(getComputedStyle(entry.control).display==='none','关闭后应回到原来的单底栏');
      entry.setGuardSummary({kind:'none',chatChanged:true});
    }

    // Tap [控制 ▾] -> upward controls sheet; then tap [10人 ▴] -> switches mutually exclusively to roster sheet
    mobBar.querySelector('[data-cast-action="toggle-mobile-controls"]').click();
    check(mobBar.querySelector('.lj-mob-upward-sheet[data-sheet="controls"]'), 'Mobile quick controls sheet failed to open');
    mobBar.querySelector('[data-cast-action="toggle-mobile-cast"]').click();
    check(!mobBar.querySelector('[data-sheet="controls"]') && mobBar.querySelector('[data-sheet="roster"]'), 'Mobile sheets must be mutually exclusive');

    // Tap [面板] opens main panel
    mobBar.querySelector('.lj-mob-layer0 [data-cast-action="open-main-panel"]').click();
    check(mainOpens === 1, 'Mobile [面板] button did not open main panel');

    // Disable castTrackingEnabled -> mobile Layer 0 degrades to [面板] + [控制 ▾] without [N人 ▴]
    await store.update(d => { d.livingJapanSettings.castTrackingEnabled = false; });
    check(!mobBar.querySelector('[data-cast-action="toggle-mobile-cast"]') && mobBar.querySelector('[data-cast-action="toggle-mobile-controls"]'), 'Disabled cast tracking must conserve [面板] + [控制 ▾]');

    castUi.destroy();
    entry.destroy();
  });
  assert.deepEqual(results, ['ok']);
});
