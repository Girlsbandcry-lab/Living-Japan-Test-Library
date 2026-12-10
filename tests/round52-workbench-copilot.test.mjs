import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runLayoutCheck, systemBrowser } from './helpers/browser-layouts.mjs';
import { createCanonicalPlaces } from '../src/canonical-places.js';
import { buildCapitalPlaceDirectory, applyCapitalPlaceDirectory } from '../src/capital-map-directory.js';
import { validateContentFile } from '../src/content-file.js';
import { spatialMaterialRelease } from '../src/spatial-material-source.js';
import { assembleCopilotPrompt } from '../src/workbench-protocol.js';
import { WORKBENCH_TASKS } from '../src/workbench-task-prompts.js';
import { metroMapPointAppearance } from '../src/metro-point-categories.js';
import { sceneQuota } from '../src/peer-quota-profiles.js';
import { PLACE_EDIT_TYPES } from '../src/place-edits.js';
import {
  IN_PLACE_TAXONOMY_V3,
  EX_PLACE_TAXONOMY_V3,
  reconcileCanonicalPlaceTaxonomy,
  resolveCanonicalTypeId,
  resolvePlaceTaxonomyNode,
} from '../src/place-taxonomy-v3.js';
import { createRegionalPlaceStore } from '../src/regional-place-store.js';
import { buildWorkZipBundle } from '../src/workbench-zip.js';
import { placeTypeChoices, searchPlaceTypes } from '../ui/place-editor.js';
import {
  computeCopilotTokenBudget,
  listCopilotConnectionProfiles,
  sendIndependentCopilotRequest,
  loadAvailableWorldbooks,
  readWorkbenchWorldbook,
  commitStageSummaryToWorldbook,
  buildSurveyEvalMessages, buildStatelessChecklistBatchMessages, buildDiscussionTurnMessages,
  buildSummaryDraftMessages,
  runStatelessChecklistQueue,
  parseSurveyEvalResponse,
  parseSummaryDraftResponse,
} from '../src/workbench-copilot.js';

test('同通道独立后台请求：支持 ConnectionManager 流式/中断与主通道回退，且对主聊天楼层零污染', async () => {
  const mainChat = [{ name: 'User', is_user: true, mes: '我们在新宿站东口碰头。' }];
  const chatSnapshotBefore = JSON.stringify(mainChat);
  const emittedEvents = [];

  const mockContext = {
    chat: mainChat,
    mainApi: 'openai',
    extensionSettings: {
      disabledExtensions: [],
      connectionManager: {
        selectedProfile: 'prof-gemini-search',
        profiles: [
          { id: 'prof-gemini-search', name: 'Gemini Search 通道', api: 'openai', model: 'gemini-2.5-pro-search', preset: 'SearchPreset' },
        ],
      },
    },
    eventSource: {
      emit: ev => emittedEvents.push(ev),
    },
    ConnectionManagerRequestService: {
      getSupportedProfiles() {
        return mockContext.extensionSettings.connectionManager.profiles;
      },
      async sendRequest(profileId, messages, maxTokens, custom, overridePayload) {
        assert.equal(profileId, 'prof-gemini-search');
        assert.equal(overridePayload.enable_web_search, true);
        assert.ok(Array.isArray(messages) && messages.length >= 1);
        assert.ok(maxTokens > 0);
        if (custom.stream) {
          return async function* () {
            yield { text: '=== ITEM: PLACE ===\nNAME: 站前旧书亭\n', state: { reasoning: '检索实景' } };
            yield { text: '=== ITEM: PLACE ===\nNAME: 站前旧书亭\nSUMMARY: 高架桥下木架旧书摊\n=== BODY ===\n雨棚下摆满昭和电影场刊。\n=== END ===', state: { reasoning: '完成' } };
          };
        }
        return { content: '非流式返回' };
      },
    },
  };

  const { profiles, defaultProfileId } = listCopilotConnectionProfiles(mockContext);
  assert.equal(defaultProfileId, 'prof-gemini-search');
  assert.equal(profiles.length, 2);
  assert.equal(profiles[1].searchHint, true);

  const streamChunks = [];
  const res = await sendIndependentCopilotRequest({
    context: mockContext,
    profileId: defaultProfileId,
    messages: [{ role: 'user', content: '生成一处旧书亭' }],
    enableWebSearch: true,
    stream: true,
    onStream: partial => streamChunks.push(partial),
  });

  assert.equal(streamChunks.length, 2);
  assert.match(res.content, /NAME: 站前旧书亭/);
  assert.equal(JSON.stringify(mainChat), chatSnapshotBefore, '严禁改动主聊天 context.chat');
  assert.equal(emittedEvents.length, 0, '严禁触发主聊天生成事件');

  // Verify mid-stream AbortController preserves already streamed completed blocks!
  const abortCtrl = new AbortController();
  const abortContext = {
    mainApi: 'openai',
    chatCompletionSettings: {
      chat_completion_source: 'openai',
      openai_model: 'gpt-4.1',
      enable_web_search: true,
    },
    ChatCompletionService: {
      async processRequest() {
        return async function* () {
          yield { text: '=== ITEM: PLACE ===\nNAME: 已闭合节点\nSUMMARY: 完整保留\n=== BODY ===\n第一段完整正文。\n=== END ===\n' };
          abortCtrl.abort();
          yield { text: '这段中断后停止' };
        };
      },
    },
  };
  const abortedRes = await sendIndependentCopilotRequest({
    context: abortContext,
    profileId: '__active__',
    messages: [{ role: 'user', content: '测试中断保底' }],
    signal: abortCtrl.signal,
  });
  assert.equal(abortedRes.aborted, true);
  assert.match(abortedRes.content, /已闭合节点/);
});

test('角色卡世界书全灯可选，阶段总结先审后写独立世界书', async () => {
  const worldBooksDb = new Map([
    [
      '箱根财阀设定书',
      {
        entries: {
          0: { uid: 0, comment: '时代与建筑基调', content: '冷峻混凝土与悬挑玻璃结构。', constant: true, disable: false },
          1: { uid: 1, comment: '绿灯碎触发词', key: ['菜单'], content: '不应默认勾选的碎条目。', constant: false, disable: false },
          2: { uid: 2, comment: '已禁用旧常驻', content: '已废弃旧稿。', constant: true, disable: true },
          3: { uid: 3, comment: '地下停电规范', content: '断电3秒内切换冷白蓄电池灯带。', constant: true, disable: false },
        },
      },
    ],
  ]);

  let editCallCount = 0;
  let savedViaContext = 0;
  const mockFetcher = async (url, init) => {
    const body = JSON.parse(init?.body || '{}');
    if (url === '/api/worldinfo/get') {
      if (!worldBooksDb.has(body.name)) return new Response('Not Found', { status: 404 });
      return Response.json(structuredClone(worldBooksDb.get(body.name)));
    }
    if (url === '/api/worldinfo/edit') {
      editCallCount += 1;
      worldBooksDb.set(body.name, structuredClone(body.data));
      return Response.json({ ok: true });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const loaded = await readWorkbenchWorldbook({
    bookName: '箱根财阀设定书',
    fetcher: mockFetcher,
  });
  assert.deepEqual(loaded.map(e=>[e.uid,e.light,e.checked]),[
    [0,'blue',true],[1,'green',false],[2,'grey',false],[3,'blue',true],
  ]);
  assert.deepEqual(loaded.filter(e=>e.checked).map(e=>e.title),['时代与建筑基调', '地下停电规范']);

  // Verify 50k Token sweet-spot warning (soft reminder, non-blocking)
  const overBudget = computeCopilotTokenBudget({
    mountCharWorldbook: true,
    charBlueEntries: [{ uid: 0, checked: true, tokens: 52000 }],
    worldNotes: '写实空间白描',
  });
  assert.equal(overBudget.overSweetSpot, true);

  // Verify summary distillation produces human-editable draft WITHOUT touching /api/worldinfo/edit!
  const draftMsgs = buildSummaryDraftMessages({
    draft: { title: '《箱根深山别邸》' },
    chatHistory: [
      { role: 'user', text: '地下二层统一做同心圆双回廊，北侧设唯一重型电梯厅。' },
      { role: 'assistant', text: '明白，已按同心圆双回廊与北向核心筒定稿。' },
    ],
  });
  assert.deepEqual(draftMsgs.map(m => m.role), ['system','user','user']);
  assert.match(draftMsgs[0].content,/你是作者的设定记录员/u);
  assert.match(draftMsgs[1].content,/<discussion_record>\n\[作者\] 地下二层/u);
  assert.match(draftMsgs.at(-1).content,/提炼已拍板的阶段共识/);
  assert.equal(editCallCount, 0, '提炼草稿阶段严禁自动写入世界书');

  const parsedSummary = parseSummaryDraftResponse(
    'TITLE: 阶段共识：地下二层同心圆回廊\n=== BODY ===\n1. 采用内外双环走廊；\n2. 北侧设唯一双轿厢防爆电梯。\n=== END ===',
  );
  assert.equal(parsedSummary.title, '阶段共识：地下二层同心圆回廊');

  // Human edits title/body, then explicitly approves commit:
  const commitRes = await commitStageSummaryToWorldbook({
    bookName: '【LJ工坊】箱根深山别邸_阶段总结',
    entryTitle: `${parsedSummary.title}（人工审定版）`,
    entryBody: `${parsedSummary.body}\n3. 人工补充：西侧设无窗医疗室。`,
    context: {
      saveWorldInfo: async () => { savedViaContext += 1; },
      updateWorldInfoList: async () => {},
    },
    fetcher: mockFetcher,
  });
  assert.equal(commitRes.ok, true);
  assert.equal(commitRes.uid, 0);
  assert.equal(editCallCount, 1);
  assert.equal(savedViaContext, 1);

  const savedBook = worldBooksDb.get('【LJ工坊】箱根深山别邸_阶段总结');
  assert.equal(savedBook.entries['0'].constant, true);
  assert.equal(savedBook.entries['0'].disable, false);
  assert.match(savedBook.entries['0'].comment, /人工审定版/);
  assert.match(savedBook.entries['0'].content, /西侧设无窗医疗室/);
});

test('工作台四模式只发送所选资料，删掉必需插槽后仍带本轮目标且格式与编辑器相同',()=>{
  const inputs = {
    draft:{title:'白石港'}, customIdea:'保留第一人称偏好', stageProseStyle:'石阶的潮气', worldNotes:'潮时决定船期',
    availablePacks:[{category:'region-poi',id:'a',title:'可选港口目录',body:'不可读取此处'}],
    bookTitles:['河口旧约'], blueEntries:[{title:'潮时',content:'西岸开渡',checked:true}],
    spatialTitles:['- 灯塔'], batchRows:[{kind:'PLACE',name:'灯塔内厅'}],
    chatHistory:[{role:'user',text:'同意东楼梯通往平台'}],
  };
  const cases=[
    ['workbenchSurvey',buildSurveyEvalMessages,{project_survey:'白石港',pack_catalog:'可选港口目录'}],
    ['workbenchChecklist',buildStatelessChecklistBatchMessages,{spatial_catalog:'灯塔',batch_targets:'灯塔内厅'}],
    ['workbenchDiscussion',buildDiscussionTurnMessages,{spatial_catalog:'灯塔'}],
    ['workbenchSummary',buildSummaryDraftMessages,{project_draft:'白石港',discussion_record:'东楼梯通往平台'}],
  ];
  for (const [taskKey,build,required] of cases) {
    const rule='作者手写规则\n{{舞台文风与白描约束}}';
    const messages=build({...inputs,settings:{taskSystemPrompts:{[taskKey]:rule}}});
    const [rules,material]=messages;
    assert.equal(rules.content,'作者手写规则\n\n'+WORKBENCH_TASKS[taskKey].format);
    assert.ok(material.content.includes('<stage_prose_style>\n石阶的潮气\n</stage_prose_style>'));
    for (const [tag,value] of Object.entries(required)) {
      const matches=[...material.content.matchAll(new RegExp('<'+tag+'>([\\s\\S]*?)</'+tag+'>','g'))];
      assert.equal(matches.length,1,tag); assert.ok(matches[0][1].includes(value),value);
    }
    assert.doesNotMatch(material.content,/不可读取此处|<world_lore>|<story_excerpt>|<user_override>/u);
  }
  const online=buildStatelessChecklistBatchMessages(inputs)[1].content;
  assert.match(online,/<user_override>\n保留第一人称偏好\n<\/user_override>/u);
  assert.match(online,/<world_lore>[\s\S]*西岸开渡[\s\S]*<\/world_lore>/u);
  const empty=buildDiscussionTurnMessages({draft:inputs.draft})[1].content;
  assert.doesNotMatch(empty,/<spatial_catalog>|<world_lore>|<stage_prose_style>|<batch_targets>/u);
  const copy=assembleCopilotPrompt({project:inputs.draft,targetNode:{name:'焦点站台',summary:'站台东首临海'},
    settings:{taskSystemPrompts:{workbenchChecklist:'复制时的作者规则\n{{当前工程草稿}}'}}});
  assert.ok(copy.includes('复制时的作者规则') && copy.includes(WORKBENCH_TASKS.workbenchChecklist.format));
  assert.match(copy,/<project_draft>[\s\S]*站台东首临海[\s\S]*<\/project_draft>/u);
});

test('制作台读取目标书失败或拿到无效条目时中止，保留原书', async () => {
  const failures = [
    () => { throw Error('连接中断'); },
    () => new Response('读取失败', { status: 500 }),
    () => new Response('{'),
    () => Response.json({ entries: [] }),
    () => Response.json({}),
  ];
  for (const failedRead of failures) {
    const calls = [];
    await assert.rejects(commitStageSummaryToWorldbook({
      bookName: '舞台制作记录', entryTitle: '排练', entryBody: '试读阶段。',
      fetcher: async url => {
        calls.push(url);
        return failedRead();
      },
    }));
    assert.deepEqual(calls, ['/api/worldinfo/get']);
  }
});

test('制作台追加总结保留顶层元数据，并避开条目数字键与已声明 UID', async () => {
  const book = {
    title: '舞台制作记录', extensions: { authorNote: '手工保留' },
    entries: {
      '9': { comment: '旧条目漏了 UID', content: '原稿甲' },
      '3': { uid: 7, comment: '旧条目键和 UID 不同', content: '原稿乙' },
    },
  };
  let written;
  const result = await commitStageSummaryToWorldbook({
    bookName: '舞台制作记录', entryTitle: '排练', entryBody: '试读阶段。',
    fetcher: async (url, options) => {
      if (url === '/api/worldinfo/get') return Response.json(book);
      assert.equal(url, '/api/worldinfo/edit');
      written = JSON.parse(options.body).data;
      return Response.json({});
    },
  });
  assert.equal(result.uid, 10);
  assert.equal(result.entryCount, 3);
  assert.equal(written.entries[10].comment, '排练');
  delete written.entries[10];
  assert.deepEqual(written, book);
});

test('同一本制作台世界书并行追加两份不同总结，分别入库且保留旧条目', systemBrowser, async t => {
  const result = await runLayoutCheck(t, ['desktop'],
    "import { commitStageSummaryToWorldbook } from '/src/workbench-copilot.js';",
    async () => {
      let book = await fetch('/fixture/stage-book.json').then(response => response.json());
      const fetcher = async (url, options) => {
        if (url === '/api/worldinfo/get') {
          const snapshot = Response.json(book);
          await new Promise(done => setTimeout(done, 10));
          return snapshot;
        }
        if (url !== '/api/worldinfo/edit') throw Error('意外请求');
        book = JSON.parse(options.body).data;
        return Response.json({});
      };
      const results = await Promise.all(['排练 A', '排练 B'].map(entryTitle =>
        commitStageSummaryToWorldbook({bookName: '并发试读', entryTitle, entryBody: '试读阶段。', fetcher})
      ));
      if (new Set(results.map(result => result.uid)).size !== 2) throw Error('两次写入占用同一编号');
      const titles = Object.values(book.entries).map(entry => entry.comment);
      if (titles.length !== 3 || !['原稿','排练 A','排练 B'].every(title => titles.includes(title))) {
        throw Error('并行保存后丢失条目：' + titles.join('、'));
      }
    },
    { '/fixture/stage-book.json': {entries: {'0': {uid: 0, comment: '原稿'}}} }
  );
  assert.deepEqual(result, ['ok']);
});

test('开局评估零底表正文泄露 + 待写目标清单分批洁净无历史自动生产（绝不携带前序批次过往正文）', async () => {
  const secretLocalPackBody = '【绝密本地资料包正文_严禁发给AI_994827】';
  const existingDraftPlaceSecretBody = '【工程已有地点长正文_严禁混入后续洁净批次_773615】';

  const draft = {
    format: 'living-japan-author-places',
    schemaVersion: 2,
    mapId: 'japan',
    targetBoardId: 'japan',
    packKind: 'board-addon',
    authorId: 'aki',
    workId: 'villa',
    title: '《箱根山林别邸》',
    version: 1,
    places: [
      {
        id: '@work:aki/villa/p0001',
        name: '山林别邸总区',
        type: '建筑园区',
        hasSubMap: true,
        coordinates: { latitude: 35.2324, longitude: 139.1069 },
        summary: '针叶林山脊上的白色悬挑庄园',
        body: existingDraftPlaceSecretBody,
      },
    ],
  };

  const availablePacks = [
    { category: 'official-mat', id: 'off-tn-rain', title: '《天气与四季》初夏梅雨支', badge: '官方库', _ignoredBody: secretLocalPackBody },
    { category: 'region-poi', id: 'reg-bundled-metro-places', title: '首都圈精修地点库', badge: '内置' },
  ];

  const evalMessages = buildSurveyEvalMessages({
    draft,
    themes: ['大型多层建筑庄园与室内基地'],
    customIdea: '地上度假层+地下二层环形设施',
    blueEntries: [{ uid: 0, title: '建筑基调', content: '清水混凝土与暖木对比', checked: true }],
    availablePacks,
  });
  const serializedEvalPrompt = JSON.stringify(evalMessages);
  assert.ok(!serializedEvalPrompt.includes(secretLocalPackBody), '问卷评估请求严禁泄露本地包正文');
  assert.ok(serializedEvalPrompt.includes('《天气与四季》初夏梅雨支'), '问卷评估请求仅携带目录标题名');

  const evalReply = [
    '=== EVAL ===',
    'PACK_KIND: board-addon',
    'SUMMARY: 建议采用地区补充包挂靠箱根，并在山林别邸总区下分层绘制 0~1 比例平面图。',
    'PICK_PACK: official-mat | off-tn-rain | 挑拣山林梅雨与起雾词条',
    '=== CHECKLIST ===',
    '- [ ] PLACE | 地下二层环形中枢层 | 山林别邸总区 | 同心圆双回廊容器',
    '- [ ] PLACE | 西侧应急医疗室 | 地下二层环形中枢层 | 无窗应急处置间',
    '- [ ] SLICE | 停电蓄电池冷光·后台备注 | 西侧应急医疗室 | 夜间断电切换冷白灯条',
    '- [ ] MAT | 外轮山暮色骤雾 | TN · 箱根山地 | 傍晚山雾漫过露台',
    '- [ ] PLACE | 北侧双轿厢电梯厅 | 地下二层环形中枢层 | 唯一直通地面门禁候梯间',
    '=== END_EVAL ===',
  ].join('\n');

  const parsedEval = parseSurveyEvalResponse(evalReply, availablePacks);
  assert.equal(parsedEval.packKind, 'board-addon');
  assert.equal(parsedEval.packSuggestions.length, 1);
  assert.equal(parsedEval.packSuggestions[0].packId, 'off-tn-rain');
  assert.equal(parsedEval.checklist.length, 5);

  // Run all 5 checklist items with batchSize=2 -> 3 clean stateless batches (2 + 2 + 1)
  const capturedBatchPrompts = [];
  const generatedProseMarkers = [
    '【第一批独有生成正文指纹_BATCH_ONE_PROSE_111】',
    '【第二批独有生成正文指纹_BATCH_TWO_PROSE_222】',
    '【第三批独有生成正文指纹_BATCH_THREE_PROSE_333】',
  ];

  const queueResult = await runStatelessChecklistQueue({
    draft,
    checklist: parsedEval.checklist,
    batchSize: 2,
    runAll: true,
    worldNotes: '自然中文空间白描',
    blueEntries: [{ uid: 0, title: '建筑基调', content: '清水混凝土与暖木对比', checked: true }],
    pickedTitles: ['入梅前夕的低气压闷热'],
    sendBatch: async ({ messages, batchIndex, batchRows }) => {
      const serialized = JSON.stringify(messages);
      capturedBatchPrompts.push(serialized);

      // Iron-law assertions: zero existing place body, zero prior batch generated prose!
      assert.ok(!serialized.includes(existingDraftPlaceSecretBody), `第 ${batchIndex} 批不得混入已有地点长正文`);
      assert.ok(serialized.includes('山林别邸总区'), `第 ${batchIndex} 批保留已有空间目录标题防重名`);
      for (let prev = 0; prev < batchIndex - 1; prev++) {
        assert.ok(
          !serialized.includes(generatedProseMarkers[prev]),
          `第 ${batchIndex} 批严禁携带第 ${prev + 1} 批已生成的过往正文`,
        );
      }

      const marker = generatedProseMarkers[batchIndex - 1];
      const blocks = batchRows.map(r => {
        if (r.kind === 'SLICE') {
          return `=== ITEM: SLICE ===\nPARENT: ${r.parent}\nTITLE: ${r.name}\nCOND: 21:00-05:00\n=== BODY ===\n${marker} · ${r.brief}\n=== END ===`;
        }
        if (r.kind === 'MAT') {
          return `=== ITEM: MAT ===\nCHANNEL: TN\nBRANCH: 箱根山地\nTITLE: ${r.name}\nCOND: 9月-11月 · 阴\n=== BODY ===\n${marker} · ${r.brief}\n=== END ===`;
        }
        return `=== ITEM: PLACE ===\nNAME: ${r.name}\nTYPE: 室内节点\nPARENT: ${r.parent}\nSUMMARY: ${r.brief}\n=== BODY ===\n${marker} · ${r.brief}\n=== END ===`;
      }).join('\n\n');
      return { content: blocks };
    },
  });

  assert.equal(queueResult.batchesRun, 3);
  assert.equal(capturedBatchPrompts.length, 3);
  assert.equal(queueResult.itemsGenerated.length, 5);
  assert.equal(parsedEval.checklist.every(r => r.done), true, '全部 5 项清单均已自动勾选完成');

  // Verify draft persistence schema + clean public ZIP export
  draft.workbenchChecklist = parsedEval.checklist;
  draft.workbenchCopilot = {
    worldNotes: '自然中文空间白描',
    mountCharWorldbook: true,
    mountWorkshopWorldbook: true,
    workshopWorldbookName: '【LJ工坊】箱根山林别邸_阶段总结',
    batchSize: 2,
    evalSummary: parsedEval.summary,
    evalPackSuggestions: parsedEval.packSuggestions,
  };
  assert.equal(validateContentFile(draft).valid, true, '含清单与参谋配置的草稿通过作者文件校验');
  const bundle = await buildWorkZipBundle(draft);
  assert.equal(bundle.preflight.ok, true);
  assert.equal('workbenchChecklist' in bundle.placesFile, false, '公开发行 places.json 不夹带内部排期表');
});

test('主面板与独立工作台双顶栏样式：自适应弹性防溢出且最右关闭钮常驻可见', async () => {
  const wbCss = await readFile(new URL('../ui/workbench.css', import.meta.url), 'utf8');
  const rtCss = await readFile(new URL('../ui/runtime.css', import.meta.url), 'utf8');
  assert.match(wbCss, /container:\s*wb-shell\s*\/\s*inline-size/);
  assert.match(wbCss, /\.wb-nav-tabs\s*\{[\s\S]*?flex:\s*0\s+0\s+auto/);
  assert.match(wbCss, /\.wb-topbar\s+\[data-wb-act="close-workbench"\][\s\S]*?position:\s*sticky[\s\S]*?right:\s*0/);
  assert.match(rtCss, /\.tools7\s+\.icon7\[title="关闭"\][\s\S]*?position:\s*sticky[\s\S]*?right:\s*0/);
});

test('独立核查修复回归：首包前停止无错、半批中断仅勾选已闭合项、世界书纯字符串列表兼容、空分类/空补丁名打包净化', async () => {
  // 1. Pre-first-chunk AbortError returns clean { aborted: true } instead of throwing
  const preAbort = new AbortController();
  preAbort.abort();
  const preAbortRes = await sendIndependentCopilotRequest({
    customSender: async () => {
      const err = new Error('The operation was aborted.');
      err.name = 'AbortError';
      throw err;
    },
    messages: [{ role: 'user', content: '测试首包前停止' }],
    signal: preAbort.signal,
  });
  assert.equal(preAbortRes.aborted, true);
  assert.equal(preAbortRes.content, '');

  // 2. Partial batch abort: 3 rows requested, 1st closed with === END ===, 2nd truncated mid-body without === END ===
  const checklist = [
    { id: 'c1', done: false, kind: 'PLACE', name: '第一观察室', parent: 'B2层', brief: '已完成闭合' },
    { id: 'c2', done: false, kind: 'PLACE', name: '第二设备间', parent: 'B2层', brief: '流到一半被停' },
    { id: 'c3', done: false, kind: 'PLACE', name: '第三通讯室', parent: 'B2层', brief: '尚未开始' },
  ];
  const partialRes = await runStatelessChecklistQueue({
    draft: { title: '《测试》', packKind: 'board-addon', mapId: 'japan', places: [] },
    checklist,
    batchSize: 3,
    runAll: false,
    sendBatch: async () => ({
      aborted: true,
      content: [
        '=== ITEM: PLACE ===',
        'NAME: 第一观察室',
        'SUMMARY: 完整闭合项',
        '=== BODY ===',
        '单向玻璃清晰无反光。',
        '=== END ===',
        '',
        '=== ITEM: PLACE ===',
        'NAME: 第二设备间',
        '=== BODY ===',
        '这半截尚未输出结束标记就被用户点击停止……',
      ].join('\n'),
    }),
  });
  assert.equal(partialRes.itemsGenerated.length, 1, '未闭合半截残块自动略过，仅保留完整闭合块');
  assert.equal(checklist[0].done, true, '已闭合的第一项标为完成');
  assert.equal(checklist[1].done, false, '半截中断的第二项保持未完成以便续跑');
  assert.equal(checklist[2].done, false, '未生成的第三项保持未完成');

  // 3. String-array /api/worldinfo/list compatibility
  const books = await loadAvailableWorldbooks({
    fetcher: async () => Response.json(['箱根设定集', '昭和东京设定']),
  });
  assert.deepEqual(books.map(b => b.name), ['箱根设定集', '昭和东京设定']);

  // 4. Empty optional label fields (`type: ""`, official patch `name: ""`, material `branch: ""`) pass ZIP export cleanly
  const zipRes = await buildWorkZipBundle({
    authorId: 'aki',
    workId: 'clean-test',
    title: '《空串净化测试》',
    version: 1,
    mapId: 'japan',
    packKind: 'board-addon',
    places: [
      { id: '03K9A', name: '', type: '', summary: '官方点位仅改写简介' },
      {
        id: '@work:aki/clean-test/p0001',
        name: '山林门岗',
        type: '',
        coordinates: { latitude: 35.23, longitude: 139.10 },
        summary: '门岗简介',
      },
    ],
    workbenchMaterials: [
      { id: 'm1', ch: 'TN', branch: '', title: '外轮山夜雾', cond: '', body: '山雾微凉。' },
    ],
  });
  assert.equal(zipRes.preflight.ok, true);
  assert.equal('name' in zipRes.placesFile.places[0], false);
  assert.equal('type' in zipRes.placesFile.places[0], false);
  assert.equal(zipRes.placesFile.places[1].type, '具名地点');
});

test('三项整所学校末级分类：单轨树对齐、类型抽屉检索、旧码重定向、在读整校校准与局部设施隔离、日常名额恢复', async () => {
  const ELEM = 'in.education.nursery-elementary.elem-school';
  const MID_HIGH = 'in.education.middle-high.middle-high-school';
  const UNIV = 'in.education.university-vocational.university-campus';

  const allNodes = [...IN_PLACE_TAXONOMY_V3, ...EX_PLACE_TAXONOMY_V3];
  const parentIds = new Set(allNodes.map(r => r.parentId).filter(Boolean));
  assert.equal(allNodes.filter(r => !parentIds.has(r.id)).length, 906);

  const choices = placeTypeChoices(PLACE_EDIT_TYPES);
  const spatialBook = spatialMaterialRelease(JSON.parse(await readFile(new URL('../data/materials/japan-venues-gemini-v2.json',import.meta.url),'utf8')));
  for (const [id, expectedName, expectedPrefix, expectedIcon] of [
    [ELEM, '小学校园', '校', 'school_wen'],
    [MID_HIGH, '初中与高中校园', '校', 'school_wen'],
    [UNIV, '大学与短期大学校园', '大', 'university_cap'],
  ]) {
    assert.equal(parentIds.has(id), false, `${id} 必须为末级叶分类`);
    assert.equal(spatialBook.categories.find(row => row.id === id)?.name, expectedName);
    assert.equal(spatialBook.fragments.some(row => row.categoryId === id), false, `${id} 在词条目录保留空正文分类`);
    const choice = choices.find(c => c.id === id);
    assert.equal(choice?.name, expectedName);
    assert.ok(searchPlaceTypes(choices, expectedName).some(hit => hit.id === id));
    const appearance = metroMapPointAppearance({ typeId: id });
    assert.deepEqual(appearance, { category: expectedPrefix, glyph: expectedPrefix, iconId: expectedIcon });
  }

  // Legacy redirects & smart facility fallback
  assert.equal(resolveCanonicalTypeId('metro.detail.cat.校.elementary_school'), ELEM);
  assert.equal(resolveCanonicalTypeId('cat.校.elementary_school'), ELEM);
  assert.equal(resolveCanonicalTypeId('in.education.school'), MID_HIGH);
  assert.equal(resolveCanonicalTypeId('metro.detail.cat.校.middle_school'), MID_HIGH);
  assert.equal(resolveCanonicalTypeId('metro.detail.cat.校.high_school'), MID_HIGH);
  assert.equal(resolveCanonicalTypeId('校'), MID_HIGH);
  assert.equal(resolveCanonicalTypeId('in.education.university'), UNIV);
  assert.equal(resolveCanonicalTypeId('metro.detail.cat.大.college_university'), UNIV);
  assert.equal(resolveCanonicalTypeId('大'), UNIV);
  assert.equal(resolvePlaceTaxonomyNode({ kind: 'facility', name: '筑波大学筑波校区' })?.id, UNIV);
  assert.equal(resolvePlaceTaxonomyNode({ kind: 'facility', name: '明治大学 10号馆' })?.id, 'in.education.university-vocational.univ-lecture-hall');
  assert.equal(resolvePlaceTaxonomyNode({ kind: 'facility', name: '明治大学购买部' })?.id, 'in.education.university-vocational.univ-lecture-hall');
  assert.equal(resolvePlaceTaxonomyNode({ kind: 'facility', name: '早稲田大学高等学院' })?.id, MID_HIGH);
  assert.equal(resolvePlaceTaxonomyNode({ kind: 'facility', name: '東京学芸大学附属竹早小学校' })?.id, ELEM);
  assert.equal(resolvePlaceTaxonomyNode({ kind: 'facility', name: 'お茶の水女子大学附属幼稚園' })?.id, 'in.education.nursery-elementary.kindergarten');

  // Read-time whole-school reconciliation on shipped rows (including "元×" active place names & university-affiliated K-12 schools)
  for (const [name, fromLeaf, expectedId, expectedLabel] of [
    ['调布市立石原小学校', 'in.education.nursery-elementary.elem-classroom', ELEM, '小学校园'],
    ['埼玉市立片柳小学', 'in.education.nursery-elementary.elem-classroom', ELEM, '小学校园'],
    ['元町小学校', 'in.education.nursery-elementary.elem-classroom', ELEM, '小学校园'],
    ['元麻布小学校', 'in.education.nursery-elementary.elem-classroom', ELEM, '小学校园'],
    ['東京学芸大学附属竹早小学校', 'in.education.university-vocational.univ-lecture-hall', ELEM, '小学校园'],
    ['つくば国際大学東風小学校', 'in.education.university-vocational.univ-lecture-hall', ELEM, '小学校园'],
    ['流山市立大鹰之森小学校·中学校', 'in.education.nursery-elementary.elem-classroom', MID_HIGH, '初中与高中校园'],
    ['调布市立第八中学校', 'in.education.middle-high.classroom-corridor', MID_HIGH, '初中与高中校园'],
    ['元石川高等学校', 'in.education.middle-high.classroom-corridor', MID_HIGH, '初中与高中校园'],
    ['东京都立调布北高等学校', 'in.education.middle-high.classroom-corridor', MID_HIGH, '初中与高中校园'],
    ['桐朋女子中学校·高等学校', 'in.education.middle-high.classroom-corridor', MID_HIGH, '初中与高中校园'],
    ['筑波大学附属駒場中学校・高等学校', 'in.education.university-vocational.univ-lecture-hall', MID_HIGH, '初中与高中校园'],
    ['駒澤大学高等学校', 'in.education.university-vocational.univ-lecture-hall', MID_HIGH, '初中与高中校园'],
    ['早稲田大学高等学院', 'in.education.university-vocational.univ-lecture-hall', MID_HIGH, '初中与高中校园'],
    ['桐朋学园大学调布校区', 'in.education.university-vocational.univ-lecture-hall', UNIV, '大学与短期大学校园'],
    ['东京医疗保健大学 国立病院机构立川校区', 'in.education.university-vocational.univ-lecture-hall', UNIV, '大学与短期大学校园'],
    ['费利西亚儿童短期大学', 'in.education.university-vocational.univ-lecture-hall', UNIV, '大学与短期大学校园'],
    ['电气通信大学', 'in.education.university-vocational.univ-lecture-hall', UNIV, '大学与短期大学校园'],
  ]) {
    const raw = { name, subtype: 'college_university', materialTypeId: fromLeaf, typePathIds: ['layer:IN', fromLeaf] };
    const fixed = reconcileCanonicalPlaceTaxonomy(raw);
    assert.equal(fixed.materialTypeId, expectedId, name);
    assert.equal(fixed.displayType, expectedLabel, name);
    assert.equal(fixed.typePathIds.at(-1), expectedId, name);
    // Personal or author explicit typeId must NOT be overridden
    const manual = { ...raw, typeId: fromLeaf };
    assert.equal(reconcileCanonicalPlaceTaxonomy(manual), manual, `${name} 显式指定分类保持原样`);
  }

  // Sub-facilities, numbered buildings, towers, centers, co-ops, hospitals, kindergartens, vocational, special-needs & former ruins stay untouched even when Overture carries school subtype
  for (const [name, stayLeaf, subtype] of [
    ['稻毛第二小学校儿童室', 'in.education.nursery-elementary.elem-classroom', 'elementary_school'],
    ['調布市立第一小学校 学童保育所', 'in.education.nursery-elementary.elem-classroom', 'elementary_school'],
    ['土浦日本大学高等学校附属幼稚園', 'in.education.nursery-elementary.elem-classroom', 'elementary_school'],
    ['KID\'s编程实验室仙川教室', 'in.education.middle-high.classroom-corridor', 'high_school'],
    ['涩谷教育学园涩谷中学校·高等学校 2号馆', 'in.education.middle-high.classroom-corridor', 'high_school'],
    ['东京都立调布特别支援学校', 'in.education.middle-high.classroom-corridor', 'high_school'],
    ['旧若林中学校迹地', 'in.education.middle-high.classroom-corridor', 'middle_school'],
    ['明治大学 10号馆', 'in.education.university-vocational.univ-lecture-hall', 'college_university'],
    ['明治大学 大学会馆', 'in.education.university-vocational.univ-lecture-hall', 'college_university'],
    ['明治大学购买部', 'in.education.university-vocational.univ-lecture-hall', 'college_university'],
    ['早稲田大学購買部', 'in.education.university-vocational.univ-lecture-hall', 'college_university'],
    ['明治大学 リバティタワー', 'in.education.university-vocational.univ-lecture-hall', 'college_university'],
    ['東京大学 情報基盤センター', 'in.education.university-vocational.univ-lecture-hall', 'college_university'],
    ['早稲田大学 国際会議場', 'in.education.university-vocational.univ-lecture-hall', 'college_university'],
    ['早稲田大学 大隈庭園', 'in.education.university-vocational.univ-lecture-hall', 'college_university'],
    ['筑波大学 筑波キャンパス 第一エリア', 'in.education.university-vocational.univ-lecture-hall', 'college_university'],
    ['筑波大学附属特別支援学校', 'in.education.university-vocational.univ-lecture-hall', 'college_university'],
    ['東京医科大学霞ヶ浦看護専門学校', 'in.education.university-vocational.univ-lecture-hall', 'college_university'],
    ['専門学校 EIKA International College', 'in.education.university-vocational.univ-lecture-hall', 'college_university'],
    ['お茶の水女子大学附属幼稚園', 'in.education.university-vocational.univ-lecture-hall', 'college_university'],
    ['法政大学多摩校区 经济学部栋', 'in.education.university-vocational.univ-lecture-hall', 'college_university'],
    ['东京齿科大学水道桥病院', 'in.education.university-vocational.univ-lecture-hall', 'college_university'],
  ]) {
    const raw = { name, subtype, materialTypeId: stayLeaf, typePathIds: ['layer:IN', stayLeaf] };
    assert.equal(reconcileCanonicalPlaceTaxonomy(raw), raw, `${name} 局部或异学段设施不得误升整校`);
  }

  // Prebuilt Capital Region directory & workTypes explicit override compatibility
  const prebuiltDirectory = {
    redirects: {},
    places: {
      '0AKXC': ['电气通信大学', 'facility', 'in.education.university-vocational.univ-lecture-hall', '综合大学校园主干道与阶梯大讲义室', 11, '0AKKI', ['layer:IN', 'in.education', 'in.education.university-vocational', 'in.education.university-vocational.univ-lecture-hall']],
    },
  };
  const anchorApplied = applyCapitalPlaceDirectory({ id: '0AKXC', name: '电气通信大学', kind: 'facility' }, prebuiltDirectory);
  assert.equal(anchorApplied.materialTypeId, UNIV);
  assert.equal(anchorApplied.displayType, '大学与短期大学校园');

  const workDir = await buildCapitalPlaceDirectory(
    [{ path: 'g.json' }],
    async () => ({ nodes: [{ id: '0AKXC', name: '电气通信大学', childCount: 0, adminNodeId: '0AKKI', peer: { kind: 'facility', materialTypeId: 'in.education.university-vocational.univ-lecture-hall' } }] }),
    ['0AKXC'],
    async () => null,
    { '0AKXC': ['in.education.university-vocational.univ-lecture-hall', '综合大学校园主干道与阶梯大讲义室'] },
  );
  const workApplied = applyCapitalPlaceDirectory({ id: '0AKXC', name: '电气通信大学', kind: 'facility' }, workDir);
  assert.equal(workApplied.materialTypeId, 'in.education.university-vocational.univ-lecture-hall', '作品显式覆盖分类不被自动改写');

  // Peer scene quotas: whole schools inherit education daily=1 (and university band=2, school=4), while interior classrooms stay daily=0
  assert.equal(sceneQuota({ peerQuotaScene: 'daily' }, ELEM), 1);
  assert.equal(sceneQuota({ peerQuotaScene: 'daily' }, MID_HIGH), 1);
  assert.equal(sceneQuota({ peerQuotaScene: 'daily' }, UNIV), 1);
  assert.equal(sceneQuota({ peerQuotaScene: 'band' }, UNIV), 2);
  assert.equal(sceneQuota({ peerQuotaScene: 'school' }, MID_HIGH), 4);
  assert.equal(sceneQuota({ peerQuotaScene: 'daily' }, 'in.education.nursery-elementary.elem-classroom'), 0);
  assert.equal(sceneQuota({ peerQuotaScene: 'daily' }, 'in.education.middle-high.classroom-corridor'), 0);
  assert.equal(sceneQuota({ peerQuotaScene: 'daily' }, 'in.education.university-vocational.univ-lecture-hall'), 0);

  // Search index & v2 Reserve Lane reconciliation consistency
  const canonical = createCanonicalPlaces({
    index: {
      runtimeSource: { kind: 'overture' },
      adminNodes: [{ id: '0AKKI', name: '调布市', regionCode: '13', adminPath: ['0AKKI'] }],
      canonicalPlaces: {
        nameSurfaceVersion: 1,
        categories: [],
        parts: [{ path: 'rows.json', regionCodes: ['13'] }],
        catalogIndex: { parts: [{ path: 'rows.json', detailPath: 'rows.json', regionCodes: ['13'] }] },
      },
    },
    read: async () => ({
      rows: [{
        id: '0AN8E',
        name: '调布市立石原小学校',
        nameSurfaceVersion: 1,
        adminNodeId: '0AKKI',
        regionCode: '13',
        kind: 'poi',
        materialTypeId: 'in.education.nursery-elementary.elem-classroom',
        type: '小学校舍昇降口鞋柜区与走廊普通教室',
        displayType: '小学校舍昇降口鞋柜区与走廊普通教室',
        typePathIds: ['layer:IN', 'in.education', 'in.education.nursery-elementary', 'in.education.nursery-elementary.elem-classroom'],
      }],
    }),
    project: () => [0, 0],
  });
  const newHits = await canonical.search('石原 小学校园', { regionCode: '13' });
  assert.equal(newHits.length, 1);
  assert.equal(newHits[0].type, '小学校园');
  const staleHits = await canonical.search('石原 鞋柜区', { regionCode: '13' });
  assert.equal(staleHits.length, 0, '搜索建档不再残留旧室内鞋柜类名');
  const catChildren = await canonical.children('0AKKI', { regionCode: '13', categoryId: ELEM });
  assert.equal(catChildren.length, 1);

  const reserveStore = createRegionalPlaceStore({
    spec: {
      placeTables: [{ path: 'res-13208.json', districtCode: '13208', adminNodeIds: ['0AKKI'], reserve: true, regionCodes: ['13'] }],
      placeLocatorPaths: ['loc.json'],
      placeDeltaPaths: [],
    },
    read: async p => (p === 'loc.json'
      ? { spans: [[parseInt('0AN8E', 36), parseInt('0AN8E', 36), 0, 1]], districts: ['13208'], aliases: {} }
      : {
        rows: [{
          id: '0AN8E',
          name: '调布市立石原小学校',
          nameSurfaceVersion: 1,
          adminNodeId: '0AKKI',
          regionCode: '13',
          kind: 'poi',
          materialTypeId: 'in.education.nursery-elementary.elem-classroom',
          type: '小学校舍昇降口鞋柜区与走廊普通教室',
          displayType: '小学校舍昇降口鞋柜区与走廊普通教室',
          typePathIds: ['layer:IN', 'in.education', 'in.education.nursery-elementary', 'in.education.nursery-elementary.elem-classroom'],
        }],
      }),
    project: () => [0, 0],
  });
  const reserveHit = await reserveStore.resolveReserveInScope('调布市立石原小学校', { adminNodeId: '0AKKI' });
  assert.equal(reserveHit?.materialTypeId, ELEM);
  assert.equal(reserveHit?.displayType, '小学校园');
});



test('问卷实回兼容加粗字段，保留摘要中的加粗及作者自填文字',()=>{
  const summary='单点舞台不必自建独立地区，保留 **原作场馆**。';
  const extra='**作者附注：** 此处即使写出 **PACK_KIND:** 也属于正文。';
  for(const [kindLine,summaryLabel] of [
    ['**PACK_KIND:** board-addon','**SUMMARY:**'],
    ['PACK_KIND: board-addon','SUMMARY:'],
    ['__PACK_KIND__： board-addon','__SUMMARY__：'],
  ]) {
    const receipt=parseSurveyEvalResponse([kindLine,summaryLabel+' '+summary,extra].join('\r\n'));
    assert.equal(receipt.packKind,'board-addon');
    assert.equal(receipt.summary,[summary,extra].join('\n'));
  }
  const framed=parseSurveyEvalResponse(['**=== EVAL ===**','**PACK_KIND：** standalone-board',
    '**SUMMARY**： '+summary,'**PICK_PACK:** official-mat | port | 保留 **码头** 原文',
    '**=== CHECKLIST ===**','- [ ] PLACE | 旧港 | 海边 | 原有灯塔','**=== END_EVAL ===**'].join('\n'),
    [{id:'port',title:'港区资料',category:'official-mat'}]);
  assert.equal(framed.packKind,'standalone-board');
  assert.equal(framed.summary,summary);
  assert.equal(framed.packSuggestions[0].reason,'保留 **码头** 原文');
  assert.deepEqual(framed.checklist.map(row=>row.name),['旧港']);
});
