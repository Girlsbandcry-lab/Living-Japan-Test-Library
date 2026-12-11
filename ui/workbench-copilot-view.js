import { computeCopilotTokenBudget } from '../src/workbench-copilot.js';
import { withPreservedScrollAndFocus, esc } from './workbench-shell.js';
import { serializeDelimitedBlocks } from '../src/workbench-protocol.js';
import { stagingCard, stagingHints } from './workbench-staging.js';
import { workbenchTypeChoices } from '../src/workbench-spatial-categories.js';
import { mountStudioPanes } from './workbench-studio-panes.js';
import { surveyFormValues } from './workbench-survey-view.js';
import {parentOptions} from '../src/workbench-parents.js';
import {workbenchCalendarData} from '../src/workbench-calendar.js';
import {MAX_WORKBENCH_BATCH,WORKBENCH_BATCH_SIZES} from '../src/workbench-batches.js';

export function createWorkbenchCopilotView({
  panel, currentDraft, refreshConnectionProfiles, state, bindAiSurveyEvents,
  bindAiWorkspaceEvents, requestSources, bridge,
}) {
  function worldbookSources() {
    const names = state.loadedBookNames || [];
    const options = (state.availableWorldbooks || []).filter(b => !names.includes(b.name));
    return `<section class="wb-book-sources">
      <div class="wb-book-head"><label><input type="checkbox" data-ai-chk="mountCharWorldbook" ${state.mountCharWorldbook ? 'checked' : ''}> 使用勾选的世界书</label>
        <button type="button" class="wb-btn" data-ai-act="refresh-worldbooks">刷新</button></div>
      <div class="wb-book-add"><select data-ai-sel="charWorldbookSelect" aria-label="添加世界书"><option value="">＋ 添加世界书</option>${options.map(b=>`<option value="${esc(b.name)}">${esc(b.displayName || b.name)}</option>`).join('')}</select>
        ${state.bookNames !== null ? '<button type="button" class="wb-btn" data-ai-act="bound-books">跟随角色卡</button>' : ''}</div>
      <div class="wb-book-chips">${names.map(name=>`<button type="button" class="wb-btn" data-clear-ready="true" data-wb-remove-book="${esc(name)}" aria-label="移除世界书 ${esc(name)}">${esc(name)} ×</button>`).join('')}</div>
      ${names.length ? '<div data-wb-book-picker></div>' : '<span class="wb-help">可从上方选择世界书。</span>'}
    </section>`;
  }
  function writingSources(notesField) {
    return `<div class="wb-writing-sources">
      <div class="wb-writing-options">
        <label><input type="checkbox" data-ai-chk="stageProseEnabled" ${state.stageProseEnabled !== false ? 'checked' : ''}> 启用舞台白描</label>
        <label><input type="checkbox" data-ai-chk="includeMainStory" ${state.includeMainStory ? 'checked' : ''}> 参考近期剧情</label>
      </div>
      <details><summary>微调白描规则</summary>
        <textarea rows="4" data-ai-inp="stageProseText" aria-label="舞台白描规则">${esc(state.stageProseText)}</textarea>
      </details>
      <label><span class="wb-help">工程补充设定</span>
        <textarea rows="2" data-ai-inp="${notesField}">${esc(state.worldNotes)}</textarea></label>
    </div>`;
  }
  function renderAiPanel() {
    const host = panel('ai');
    const draft = currentDraft();
    const stageChoices = draft && state.stagingItems?.length ? workbenchTypeChoices(draft,bridge) : [];
    if (!draft) return;

    refreshConnectionProfiles();
    const budget = computeCopilotTokenBudget({
      mountCharWorldbook: state.mountCharWorldbook,
      charBlueEntries: state.charBlueEntries,
      mountWorkshopWorldbook: state.mountWorkshopWorldbook,
      workshopSummaryEntries: state.workshopSummaryEntries,
      worldNotes: state.worldNotes,
      draftPlacesCount: draft.places.length,
      pickedTitlesCount: state.pickedMap.size,
    });

    if (state.aiSubMode === 'survey') {
      const customLocked = state.surveyCustomText.trim().length > 0;
      const form = surveyFormValues(draft,state.surveyForm);

      withPreservedScrollAndFocus(host, () => {
        host.innerHTML = `
          <div class="wb-survey-scroll wb-scroll">
            <div class="wb-survey-inner">
              <div class="wb-card" style="border-left:4px solid var(--wb-accent);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;">
                <div>
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <span class="wb-badge wb-badge-ok">本地填写</span>
                    <strong style="font-size:17px;">新建作品开局参谋问卷（三步定方向）</strong>
                  </div>
                  <div class="wb-help" style="margin-top:4px;">填写作品设定后，可以请参谋列出待写清单。</div>
                </div>
                <button type="button" class="wb-btn" data-ai-act="skip-survey">跳过问卷，直接进共创台 ▸</button>
              </div>
              <div class="wb-profiles" data-wb-survey-profiles></div>

              <div class="wb-card">
                <div class="wb-card-title">1. 作品名称与标识（保存与打包时使用）</div>
                <div class="wb-q-grid-3">
                  <label>
                    <span class="wb-label">作品中文标题</span>
                    <input type="text" data-ai-inp="title" value="${esc(form.title)}" style="width:100%;font-weight:700;" />
                  </label>
                  <label>
                    <span class="wb-label">作者英文标识 (authorId)</span>
                    <input type="text" data-ai-inp="authorId" value="${esc(form.authorId)}" placeholder="例：aki" style="width:100%;" />
                  </label>
                  <label>
                    <span class="wb-label">作品英文标识 (workId)</span>
                    <input type="text" data-ai-inp="workId" value="${esc(form.workId)}" placeholder="例：hakone-villa" style="width:100%;" />
                  </label>
                </div>
                <div class="wb-pack-attributes">
                  <label><span class="wb-label">历法基底</span>
                    <select data-wb-calendar-base>
                      <option value="gregorian" ${draft.calendarBase === 'free' ? '' : 'selected'}>现代／近代（使用公历）</option>
                      <option value="free" ${draft.calendarBase === 'free' ? 'selected' : ''}>架空时代（自由历法）</option>
                    </select>
                  </label>
                  <label><input type="checkbox" data-wb-fictional-boost ${draft.fictionalStageBoost ? 'checked' : ''}> 架空包（自动提权）</label>
                  <button type="button" class="wb-btn" data-wb-open-calendar>历法与特殊地区</button>
                </div>
              </div>

              <div class="wb-card">
                <div class="wb-card-title">2. 想做什么题材、规模与包形态？（可多选，也可在下方自填想法）</div>
                <div class="wb-q-grid-2">
                  <label class="wb-q-opt">
                    <input type="checkbox" class="wb-q-theme" value="现实街区扩充与原作巡礼" ${form.themes.has('现实街区扩充与原作巡礼') ? 'checked' : ''} />
                    <div>
                      <div style="font-weight:700;font-size:14px;">现实街区扩充 / 原作舞台巡礼</div>
                      <div class="wb-help">在现有城市街区增补专属店铺、排练室、住宅与时段条件词条</div>
                    </div>
                  </label>
                  <label class="wb-q-opt">
                    <input type="checkbox" class="wb-q-theme" value="大型多层建筑庄园与室内基地" ${form.themes.has('大型多层建筑庄园与室内基地') ? 'checked' : ''} />
                    <div>
                      <div style="font-weight:700;font-size:14px;">大型多层建筑 / 庄园 / 室内基地</div>
                      <div class="wb-help">可为每层楼单独放置底图和房间</div>
                    </div>
                  </label>
                  <label class="wb-q-opt">
                    <input type="checkbox" class="wb-q-theme" value="特定历史年代舞台" ${form.themes.has('特定历史年代舞台') ? 'checked' : ''} />
                    <div>
                      <div style="font-weight:700;font-size:14px;">特定历史年代舞台（如昭和 / 明治）</div>
                      <div class="wb-help">需要与现代四万家连锁便利店及现代设施物理隔离</div>
                    </div>
                  </label>
                  <label class="wb-q-opt">
                    <input type="checkbox" class="wb-q-theme" value="特殊法则或封闭异空间" ${form.themes.has('特殊法则或封闭异空间') ? 'checked' : ''} />
                    <div>
                      <div style="font-weight:700;font-size:14px;">怪谈暗夜 / 封闭规则 / 独立世界</div>
                      <div class="wb-help">带有特殊天气、停电断网规则或独立运作的封闭舞台</div>
                    </div>
                  </label>
                </div>

                <div style="margin-top:12px;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
                    <span class="wb-label" style="margin:0;">自填具体设定补充（选填；一旦填入自定义文字，内置静态建议自动置灰锁死）：</span>
                    <span class="wb-badge wb-badge-warn" data-ai-el="customLockBadge" ${customLocked ? '' : 'hidden'}>已填自定内容 · 需走 AI 评估</span>
                  </div>
                  <input type="text" data-ai-inp="surveyCustom" value="${esc(state.surveyCustomText)}" placeholder="例：在箱根山林做一座地上度假别邸、地下二层是环形设施层的双层舞台…" style="width:100%;" />
                </div>

                <div class="wb-q-grid-3" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--wb-line);">
                  <label class="wb-q-opt">
                    <input type="radio" name="wbSurveyPackKind" value="auto" ${form.kindChoice === 'auto' ? 'checked' : ''} />
                    <div>
                      <div style="font-weight:700;font-size:14px;">按题材自动推荐</div>
                      <div class="wb-help">年代或封闭舞台推荐独立块，现代扩充推荐补充包</div>
                    </div>
                  </label>
                  <label class="wb-q-opt">
                    <input type="radio" name="wbSurveyPackKind" value="board-addon" ${form.kindChoice === 'board-addon' ? 'checked' : ''} />
                    <div>
                      <div style="font-weight:700;font-size:14px;">地区补充包</div>
                      <div class="wb-help">挂靠母板块地图，支持同店冲突明面三选一</div>
                    </div>
                  </label>
                  <label class="wb-q-opt">
                    <input type="radio" name="wbSurveyPackKind" value="standalone-board" ${form.kindChoice === 'standalone-board' ? 'checked' : ''} />
                    <div>
                      <div style="font-weight:700;font-size:14px;">独立地区块</div>
                      <div class="wb-help">自成一界硬隔离，绝不混入现代官方四万店铺</div>
                    </div>
                  </label>
                </div>

                <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--wb-line);display:flex;flex-wrap:wrap;align-items:center;gap:14px;">
                  <span class="wb-label" style="margin:0;">预估体量规模：</span>
                  ${[
                    '轻量小包（3～10 处点位）',
                    '中型舞台（10～35 处点位与条件切片）',
                    '大型企划（40 处以上分批洁净制作）',
                  ].map(lbl => `
                    <label style="display:inline-flex;align-items:center;gap:6px;font-size:13.5px;cursor:pointer;">
                      <input type="radio" name="wbSurveyScale" value="${esc(lbl)}" ${state.surveyScaleLabel === lbl ? 'checked' : ''} />
                      <span>${esc(lbl)}</span>
                    </label>
                  `).join('')}
                </div>
              </div>

              <div class="wb-card">
                <div class="wb-card-title">3. 世界书与写作设定</div>
                ${worldbookSources()}
                ${writingSources('worldNotes')}
              </div>

              <div class="wb-card" data-ai-el="builtinResultBox" hidden style="border:1.5px solid var(--wb-ok);background:var(--wb-ok-soft);">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                  <strong style="font-size:15.5px;color:var(--wb-ok);">本地建项建议</strong>
                  <button type="button" class="wb-btn wb-btn-primary" data-ai-act="apply-builtin-to-picker">按建议建项并挑选素材</button>
                </div>
                <div data-ai-el="builtinResultBody" style="margin-top:8px;font-size:14px;line-height:1.7;"></div>
              </div>

              ${state.aiBusy ? `
                <div class="wb-card" style="border:1.5px solid var(--wb-copper);background:var(--wb-warn-soft);display:flex;align-items:center;justify-content:space-between;gap:10px;">
                  <div style="min-width:0;flex:1;">
                    <strong style="font-size:14px;color:var(--wb-copper);">✦ ${esc(state.aiBusyLabel || '正在后台评估…')}</strong>
                    <div class="wb-help" data-ai-el="streamPreview" style="margin-top:4px;max-height:72px;overflow:hidden;white-space:pre-wrap;">${esc(state.aiStreamingPreview ? state.aiStreamingPreview.slice(-420) : '等待模型返回内容…')}</div>
                  </div>
                  <button type="button" class="wb-btn wb-btn-danger" data-ai-act="stop-ai" style="flex:none;">■ 停止请求</button>
                </div>
              ` : ''}

              <div class="wb-card" style="background:var(--wb-surface-alt);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;">
                <div style="display:flex;flex-direction:column;gap:4px;min-width:0;max-width:100%;">
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <label style="display:inline-flex;align-items:center;gap:5px;font-size:13px;cursor:pointer;">
                      <input type="checkbox" data-ai-chk="enableWebSearch" ${state.enableWebSearch ? 'checked' : ''} />
                      <span>启用联网搜索 (Search·推荐)</span>
                    </label>
                  </div>
                </div>
                ${requestSources('survey')}
                <div style="display:flex;flex-wrap:wrap;gap:8px;">
                  <button type="button" class="wb-btn" data-ai-el="btnBuiltinAdvice" data-ai-act="run-builtin-advice" ${customLocked || state.aiBusy ? 'disabled' : ''} title="${customLocked ? '已填写自定义设定补充，请使用右侧 AI 参谋评估或进入共创台' : ''}">查看本地建议</button>
                  <button type="button" class="wb-btn wb-btn-primary" data-ai-act="run-ai-survey-eval" ${state.aiBusy ? 'disabled' : ''}>✦ 让 AI 参谋评估并排目标清单 ➔</button>
                </div>
              </div>
            </div>
          </div>
        `;
      });
      bindAiSurveyEvents(host);
      return;
    }

    // Sub-mode B: Three-Column AI Copilot Studio (Connection + Blue Lore | Guide + Stateless Checklist + Independent Chat & Summary Review | Editable Staging Bench)
    const pickedEntries = [...state.pickedMap.values()];
    const targetNode = draft.places.find(p => p.id === state.targetNodeForAi) || null;
    const parents=parentOptions(draft,bridge);
    const regionRows=Object.values(workbenchCalendarData(draft,(bridge?.session?.engine || bridge?.engine)?.data).materialLibrary.regions);
    const checkedSummaryCount = state.workshopSummaryEntries.filter(e => e.checked !== false).length;
    const doneChecklistCount = state.checklist.filter(r => r.done).length;
    const pendingChecklistCount = state.checklist.length - doneChecklistCount;
    const nextBatchCount = Math.min(state.batchSize, Math.max(0, pendingChecklistCount));
    const customBatch = state.customBatchEntry || !WORKBENCH_BATCH_SIZES.includes(state.batchSize);

    const guidePackRows = state.evalPackSuggestions.length
      ? state.evalPackSuggestions
      : [
          { category: 'official-mat', packId: '', label: '官方通用词条库 ▸ 天气与四季 / 场馆 / 节庆', reason: '点开查阅原文并勾选合用项' },
          { category: 'region-poi', packId: '', label: '已装地区资料包 ▸ 首都圈精修点位 / 未启用包 / 19板块', reason: '只读挑拣现成点位并换发正式号' },
          { category: 'personal-save', packId: '', label: '我的个人存档 ▸ 自建改写地点与个人词条', reason: '将日常个人积累迁入当前作品' },
        ];

    withPreservedScrollAndFocus(host, () => {
      host.innerHTML = `
        <div class="wb-ai-studio-grid">
          <!-- 左栏：同通道独立连接 + 角色卡蓝灯与工坊世界书 + 工程引用与离线复制出口 -->
          <aside class="wb-ai-col wb-scroll" style="background:var(--wb-surface-alt);padding:11px;gap:10px;overflow-y:auto;">
            <button type="button" class="wb-btn" data-ai-act="reopen-survey" style="width:100%;">编辑工程属性与开局问卷</button>

            <div class="wb-card" style="padding:11px;display:flex;flex-direction:column;gap:8px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                <strong style="font-size:14px;">同通道独立后台请求</strong>
                <button type="button" class="wb-btn" data-ai-act="refresh-worldbooks" style="min-height:26px;padding:0 7px;font-size:13px;" title="刷新酒馆连接配置与世界书">↻ 刷新</button>
              </div>
              <label style="display:flex;align-items:center;gap:6px;font-size:13px;cursor:pointer;">
                <input type="checkbox" data-ai-chk="enableWebSearch" ${state.enableWebSearch ? 'checked' : ''} />
                <span>启用联网搜索（建议挂 Search 预设查实景）</span>
              </label>
              <label style="display:flex;align-items:center;gap:6px;font-size:13px;cursor:pointer;">
                <input type="checkbox" data-ai-chk="includeChannelPreset" ${state.includeChannelPreset ? 'checked' : ''} />
                <span>附带当前通道采样预设参数</span>
              </label>
              ${state.aiBusy ? `
                <div style="padding:7px 9px;border-radius:5px;border:1px solid var(--wb-copper);background:var(--wb-warn-soft);display:flex;align-items:center;justify-content:space-between;gap:6px;">
                  <span style="font-size:13px;font-weight:700;color:var(--wb-copper);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(state.aiBusyLabel || '请求中…')}</span>
                  <button type="button" class="wb-btn wb-btn-danger" data-ai-act="stop-ai" style="min-height:26px;padding:0 8px;font-size:13px;">■ 停止</button>
                </div>
              ` : ''}
            </div>

            <div class="wb-card" style="padding:11px;display:flex;flex-direction:column;gap:8px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                <strong style="font-size:14px;">世界书与写作设定</strong>

              </div>

              ${worldbookSources()}

              <label style="padding:7px 9px;border-radius:5px;border:1px solid var(--wb-line);background:var(--wb-editor-bg);display:flex;align-items:center;justify-content:space-between;gap:6px;cursor:pointer;">
                <span style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:700;min-width:0;">
                  <input type="checkbox" data-ai-chk="mountWorkshopWorldbook" ${state.mountWorkshopWorldbook ? 'checked' : ''} />
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(state.workshopWorldbookName)}">📖 工坊总结书（${checkedSummaryCount} 条）</span>
                </span>
                <span class="wb-help" style="flex:none;">${(budget.summaryTokens / 10000).toFixed(1)}万</span>
              </label>

              ${writingSources('worldNotesStudio')}
            </div>

            <div class="wb-card" style="padding:11px;display:flex;flex-direction:column;gap:7px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                <strong style="font-size:14px;">工程目录与焦点</strong>
                <span class="wb-stat-green">${draft.places.length} 地点 · ${draft.workbenchMaterials.length} 词条</span>
              </div>
              <div class="wb-help">AI 仅读取目录标题（0 字底表正文）；点地点可设为单点扩写焦点：</div>
              <div class="wb-scroll" style="max-height:135px;overflow-y:auto;display:flex;flex-direction:column;gap:4px;">
                ${pickedEntries.map(p => `
                  <div style="padding:4px 7px;border-radius:5px;border:1px solid var(--wb-line);background:var(--wb-soft);font-size:13px;font-weight:600;">
                    ✓ [已挑拣] ${esc(p.title)}
                  </div>
                `).join('')}
                ${draft.places.map(n => `
                  <button type="button" data-ai-focus-node="${esc(n.id)}" class="wb-btn ${state.targetNodeForAi === n.id ? 'wb-btn-soft' : ''}" style="justify-content:space-between;width:100%;min-height:28px;padding:3px 7px;text-align:left;font-size:13px;">
                    <span style="overflow:hidden;text-overflow:ellipsis;">${esc(n.name || n.id)}</span>
                    <span class="wb-help" style="flex:none;">${state.targetNodeForAi === n.id ? '当前焦点' : '聚焦'}</span>
                  </button>
                `).join('') || '<div class="wb-help">尚无地点，可按清单批跑或手贴编译</div>'}
              </div>

            </div>
          </aside>

          <!-- 中栏：评估指路 + 待写目标清单洁净无历史批跑 + 独立工作对话 & 阶段总结先审后写 + 手贴编译 -->
          <div class="wb-ai-col wb-scroll" style="background:var(--wb-panel);padding:12px;gap:11px;overflow-y:auto;">
            <!-- 1. 资料包指路卡 -->
            <div class="wb-card" style="padding:11px;display:flex;flex-direction:column;gap:7px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <strong style="font-size:14.5px;color:var(--wb-accent);">参谋的建项建议</strong>
                ${state.evalSummary ? '<span class="wb-badge wb-badge-ok">AI 已按问卷定制</span>' : ''}
              </div>
              ${state.evalSummary ? `<div style="font-size:13.8px;line-height:1.6;">${esc(state.evalSummary)}</div>` : ''}
              <div style="display:flex;flex-direction:column;gap:5px;">
                ${guidePackRows.map(row => `
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 9px;border:1px solid var(--wb-line);border-radius:5px;background:var(--wb-surface-alt);">
                    <div style="min-width:0;flex:1;">
                      <div style="font-size:13.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(row.label)}</div>
                      ${row.reason ? `<div class="wb-help" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(row.reason)}</div>` : ''}
                    </div>
                    <button type="button" class="wb-btn wb-btn-soft" data-ai-jump-cat="${esc(row.category)}" data-ai-jump-pack="${esc(row.packId || '')}" style="flex:none;">去点开看并勾选 ▸</button>
                  </div>
                `).join('')}
              </div>
            </div>

            <!-- 2. 待写目标清单（洁净无历史分批单发 · 防 40+ 条降智） -->
            <div class="wb-card" style="padding:11px;display:flex;flex-direction:column;gap:8px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                  <strong style="font-size:14.5px;">待写清单</strong>
                  <span class="wb-badge ${pendingChecklistCount === 0 && state.checklist.length ? 'wb-badge-ok' : ''}">已完成 ${doneChecklistCount} / ${state.checklist.length} 项</span>
                </div>
                <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                  <select data-ai-sel="batchSizeSelect" aria-label="每批写几项" style="height:28px;min-height:28px;padding:0 6px;font-size:13px;">
                    ${WORKBENCH_BATCH_SIZES.map(n=>`<option value="${n}" ${!customBatch && state.batchSize===n?'selected':''}>每批 ${n} 项</option>`).join('')}
                    <option value="custom" ${customBatch?'selected':''}>自定项数</option>
                  </select>
                  ${customBatch?`<input type="number" min="1" max="${MAX_WORKBENCH_BATCH}" step="1" data-wb-batch-size aria-label="自定每批项数，最多 ${MAX_WORKBENCH_BATCH} 项" value="${state.batchSize}" style="width:5em">`:''}
                  <button type="button" class="wb-btn" data-ai-act="add-checklist-row" style="min-height:28px;padding:0 8px;font-size:13px;">＋加目标</button>
                  <button type="button" class="wb-btn" data-ai-act="toggle-checklist-paste" style="min-height:28px;padding:0 8px;font-size:13px;">${state.checklistPasteOpen ? '收起批量贴入' : '批量贴入行'}</button>
                </div>
              </div>
              <div class="wb-help">每批发起全新无历史独立请求，仅挂载「固定规则＋已勾世界书条目＋简短目录标题树＋本批 ${state.batchSize} 项任务」，绝不携带前序批次已生成的过往正文：</div>

              ${state.checklistPasteOpen ? `
                <div style="padding:8px;border-radius:5px;border:1px solid var(--wb-line);background:var(--wb-surface-alt);display:flex;flex-direction:column;gap:6px;">
                  <textarea rows="3" data-ai-el="checklistPasteBox" placeholder="每行一条：PLACE | 西侧应急医疗室 | 地下二层 | 无窗应急处置间与双锁药械柜" style="width:100%;font-family:var(--wb-font-mono);font-size:13px;">${esc(state.checklistPasteRaw)}</textarea>
                  <div style="display:flex;justify-content:flex-end;gap:6px;">
                    <button type="button" class="wb-btn wb-btn-primary" data-ai-act="import-checklist-lines" style="min-height:28px;padding:0 10px;font-size:13px;">解析加入目标清单</button>
                  </div>
                </div>
              ` : ''}

              <div class="wb-scroll" style="max-height:210px;overflow-y:auto;display:flex;flex-direction:column;gap:5px;">
                ${state.checklist.length ? state.checklist.map((row, idx) => `
                  <div class="wb-chk-row ${row.done ? 'is-done' : ''}">
                    <input type="checkbox" data-chk-done="${esc(row.id)}" ${row.done ? 'checked' : ''} title="取消勾选可重新列入待写清单" />
                    <select data-chk-id="${esc(row.id)}" data-chk-field="kind" aria-label="目标类型" style="width:74px;flex:none;">
                      <option value="PLACE" ${row.kind === 'PLACE' ? 'selected' : ''}>地点</option>
                      <option value="SLICE" ${row.kind === 'SLICE' ? 'selected' : ''}>切片</option>
                      <option value="MAT" ${row.kind === 'MAT' ? 'selected' : ''}>词条</option>
                    </select>
                    <input type="text" data-chk-id="${esc(row.id)}" data-chk-field="name" value="${esc(row.name)}" placeholder="名称" style="flex:1.1;min-width:86px;font-weight:700;" />
                    <input type="text" data-chk-id="${esc(row.id)}" data-chk-field="parent" list="${row.kind==='MAT' ? 'wb-staging-branches' : row.kind==='SLICE' ? 'wb-staging-slice-hosts' : 'wb-staging-place-ids'}" value="${esc(row.parent || '')}" placeholder="选择或填写上级" style="flex:0.95;min-width:76px;" />
                    <input type="text" data-chk-id="${esc(row.id)}" data-chk-field="brief" value="${esc(row.brief || '')}" placeholder="一句话切入点" style="flex:1.35;min-width:96px;" />
                    <button type="button" class="wb-btn" data-chk-move="${esc(row.id)}" data-chk-dir="-1" ${idx === 0 ? 'disabled' : ''} title="上移" style="min-height:27px;padding:0 5px;font-size:13px;">↑</button>
                    <button type="button" class="wb-btn" data-chk-move="${esc(row.id)}" data-chk-dir="1" ${idx === state.checklist.length - 1 ? 'disabled' : ''} title="下移" style="min-height:27px;padding:0 5px;font-size:13px;">↓</button>
                    <button type="button" class="wb-btn wb-btn-danger" data-clear-ready="true" data-chk-del="${esc(row.id)}" title="移除此目标" style="min-height:27px;padding:0 6px;font-size:13px;">✕</button>
                  </div>
                `).join('') : `
                  <div class="wb-help" style="padding:10px;text-align:center;border:1px dashed var(--wb-line);border-radius:5px;">
                    暂无待写目标项。可点「＋加目标」、在下方让参谋「规划清单」，或重开问卷点 AI 评估自动排好清单。
                  </div>
                `}
              </div>

              ${requestSources('batch')}
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  ${pendingChecklistCount > state.batchSize ? `
                    <button type="button" class="wb-btn" data-ai-act="run-all-checklist-batches" ${state.aiBusy || !pendingChecklistCount ? 'disabled' : ''}>连续跑完剩余 ${pendingChecklistCount} 项</button>
                  ` : ''}
                  <button type="button" class="wb-btn wb-btn-primary ${nextBatchCount ? 'is-next-cue' : ''}" data-ai-act="run-next-checklist-batch" ${state.aiBusy || !nextBatchCount ? 'disabled' : ''}>
                    写下一批（${nextBatchCount || state.batchSize} 项）➔
                  </button>
                </div>
              </div>
            </div>

            <!-- 3. 独立工作对话 & 阶段总结先审后写世界书 & 手动 === ITEM === 粘贴编译 -->
            <div class="wb-card" style="padding:11px;display:flex;flex-direction:column;gap:8px;flex:1;min-height:230px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-bottom:6px;border-bottom:1px solid var(--wb-line);">
                <strong style="font-size:14.5px;">和参谋讨论（${state.aiChatHistory.length} 轮）</strong>
                <div style="display:flex;gap:5px;flex-wrap:wrap;">
                  <button type="button" class="wb-btn" data-ai-act="draft-summary-card" ${state.aiBusy ? 'disabled' : ''}>提炼对话设定</button>
                  <button type="button" class="wb-btn ${state.manualPasteOpen ? 'wb-btn-soft' : ''}" data-ai-act="toggle-manual-paste">${state.manualPasteOpen ? '收起手贴编译' : '手贴 === ITEM ==='}</button>
                </div>
              </div>

              ${requestSources('summary')}

              <!-- ✋ 人类先审后写世界书确认卡（前置第三关硬规则：必须经人类审改拍板才写世界书！） -->
              ${state.summaryApprovalOpen ? `
                <dialog class="wb-summary-approval-card" data-ai-el="summaryApprovalCard" data-lj-workbench-dialog data-theme="${esc(state.theme)}" aria-label="审阅阶段设定">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                    <strong style="font-size:14px;color:var(--wb-accent);">审阅阶段设定</strong>
                    <button type="button" class="wb-btn" data-ai-act="cancel-summary-card" style="min-height:26px;padding:0 8px;font-size:13px;">取消</button>
                  </div>
                  <div class="wb-grid-2">
                    <label>
                      <span class="wb-help" style="display:block;font-weight:600;">写入目标独立世界书名</span>
                      <input type="text" list="wb-summary-books" data-ai-inp="summaryBook" value="${esc(state.summaryDraftBook)}" style="width:100%;font-weight:700;" />
                      <datalist id="wb-summary-books">${(state.availableWorldbooks || []).map(book=>`<option value="${esc(book.name)}">${esc(book.displayName || book.name)}</option>`).join('')}</datalist>
                    </label>
                    <label>
                      <span class="wb-help" style="display:block;font-weight:600;">常驻总结条目标题（可直接改字）</span>
                      <input type="text" data-ai-inp="summaryTitle" value="${esc(state.summaryDraftTitle)}" style="width:100%;font-weight:700;" />
                    </label>
                  </div>
                  <label>
                    <span class="wb-help" style="display:block;font-weight:600;">常驻总结正文（审改无误后再点下方按钮落盘）</span>
                    <textarea rows="3" data-ai-inp="summaryBody" style="width:100%;font-size:13.8px;">${esc(state.summaryDraftBody)}</textarea>
                  </label>
                  <div style="display:flex;justify-content:flex-end;gap:8px;">
                    <button type="button" class="wb-btn" data-ai-act="use-summary-as-setting">加入舞台设定</button>
                    <button type="button" class="wb-btn wb-btn-primary" data-ai-act="commit-approved-summary" ${state.aiBusy ? 'disabled' : ''}>存入所选世界书</button>
                  </div>
                </dialog>
              ` : ''}

              <!-- 可展开：手动粘贴外部 === ITEM === 纯文本编译 -->
              ${state.manualPasteOpen ? `
                <div style="padding:9px;border-radius:6px;border:1px solid var(--wb-control-line);background:var(--wb-surface-alt);display:flex;flex-direction:column;gap:7px;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                    <strong style="font-size:13.5px;">粘贴外部 === ITEM: PLACE | SLICE | MAT === 纯文本手动编译</strong>
                    <div style="display:flex;gap:5px;">
                      <button type="button" class="wb-btn" data-ai-act="fill-sample" style="min-height:26px;padding:0 7px;font-size:13px;">填入示例模板</button>
                      <button type="button" class="wb-btn" data-ai-act="clear-paste" data-clear-ready="${Boolean(state.rawPasteText)}" style="min-height:26px;padding:0 7px;font-size:13px;">清空</button>
                    </div>
                  </div>
                  <textarea data-ai-el="pasteBox" rows="6" placeholder="将外部模型生成的 === ITEM: PLACE | SLICE | MAT === 纯文本粘贴到这里…" style="width:100%;font-family:var(--wb-font-mono);font-size:13px;">${esc(state.rawPasteText)}</textarea>
                  ${state.compileWarnings.length ? `<div style="padding:6px 8px;border-radius:5px;background:var(--wb-warn-soft);border:1px solid var(--wb-warn);color:var(--wb-warn);font-size:13px;">${state.compileWarnings.map(esc).join('<br/>')}</div>` : ''}
                  <button type="button" class="wb-btn wb-btn-primary" data-ai-act="compile-paste" style="width:100%;">解析为待审草稿</button>
                </div>
              ` : ''}

              ${targetNode ? `<div class="wb-badge wb-badge-ok" style="align-self:flex-start;">当前聚焦点位：${esc(targetNode.name)}（未填 PARENT 的切片将自动挂入此点）</div>` : ''}

              <div class="wb-scroll" data-ai-el="chatStreamBox" style="flex:1;min-height:95px;max-height:260px;overflow-y:auto;display:flex;flex-direction:column;gap:7px;padding-right:2px;">
                ${state.aiChatHistory.length ? state.aiChatHistory.map(m => `
                  <div class="wb-chat-bubble ${m.role === 'user' ? 'is-user' : ''}">
                    <div class="wb-help" style="font-weight:700;margin-bottom:3px;">${m.role === 'user' ? '作者指令' : '✦ AI 参谋'}</div>
                    <div>${esc(m.text)}</div>
                  </div>
                `).join('') : `
                  <div class="wb-help" style="padding:10px;border-radius:5px;background:var(--wb-surface-alt);">
                    对话保存在当前工程。可以先和参谋讨论，也可以直接从清单开始写。
                  </div>
                `}
                ${state.aiBusy ? `
                  <div class="wb-chat-bubble is-streaming">
                    <div class="wb-help" style="font-weight:700;color:var(--wb-copper);margin-bottom:3px;">✦ ${esc(state.aiBusyLabel || '流式返回中…')}</div>
                    <div data-ai-el="streamPreview">${esc(state.aiStreamingPreview ? state.aiStreamingPreview.slice(-420) : '等待模型返回内容…')}</div>
                  </div>
                ` : ''}
              </div>

              ${requestSources('discussion')}
              <div style="display:flex;flex-wrap:wrap;gap:5px;padding-top:4px;border-top:1px solid var(--wb-line);">
                <button type="button" class="wb-btn" data-ai-quick-gen="plan-checklist" ${state.aiBusy ? 'disabled' : ''} style="min-height:28px;padding:0 8px;font-size:13px;">规划目标清单</button>
                <button type="button" class="wb-btn" data-ai-quick-gen="tree-pack" ${state.aiBusy ? 'disabled' : ''} style="min-height:28px;padding:0 8px;font-size:13px;">生成目录树</button>
                <button type="button" class="wb-btn" data-ai-quick-gen="place-batch" ${state.aiBusy ? 'disabled' : ''} style="min-height:28px;padding:0 8px;font-size:13px;">${targetNode ? '扩写当前焦点' : '产点位全文'}</button>
                <button type="button" class="wb-btn" data-ai-quick-gen="slice-batch" ${state.aiBusy ? 'disabled' : ''} style="min-height:28px;padding:0 8px;font-size:13px;">产专属切片</button>
                <button type="button" class="wb-btn" data-ai-quick-gen="general-mat" ${state.aiBusy ? 'disabled' : ''} style="min-height:28px;padding:0 8px;font-size:13px;">产通用词条</button>
              </div>
              <div style="display:flex;gap:6px;">
                <input type="text" data-ai-inp="chatPromptInput" value="${esc(state.aiChatInput)}" placeholder="用白话告诉参谋想增补什么房间、调整哪条设定，回车即可独立发送…" style="flex:1;" ${state.aiBusy ? 'disabled' : ''} />
                <button type="button" class="wb-btn wb-btn-primary" data-ai-act="send-chat-turn" ${state.aiBusy ? 'disabled' : ''}>发送</button>
              </div>
            </div>
          </div>

          <!-- 右栏：待导入草稿台（在线生成与手动编译汇聚于此，导入前 100% 可手动改字） -->
          <div class="wb-ai-col" style="background:var(--wb-paper);padding:12px;gap:9px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:8px;border-bottom:1px solid var(--wb-line);flex-wrap:wrap;">
              <div>
                <strong style="font-size:15px;">待导入草稿台（导入前全可改字）</strong>
                <div class="wb-help">核对修改名称、原名、条件与正文后，勾选导入工程</div>
              </div>
              <div style="display:flex;align-items:center;gap:5px;">
                ${state.stagingItems.length ? `<button type="button" class="wb-btn" data-ai-act="toggle-raw-staging" style="min-height:26px;padding:0 7px;font-size:13px;">${state.showRawStagingSource ? '隐藏定界源码' : '看定界源码'}</button>` : ''}
                <span class="wb-badge">${state.stagingItems.length} 项</span>
              </div>
            </div>

            ${state.showRawStagingSource && state.stagingItems.length ? `
              <pre class="wb-scroll" style="margin:0;padding:8px 10px;max-height:130px;overflow:auto;border-radius:5px;border:1px solid var(--wb-control-line);background:var(--wb-surface-alt);font-family:var(--wb-font-mono);font-size:13px;line-height:1.5;user-select:text;">${esc(serializeDelimitedBlocks(state.stagingItems))}</pre>
            ` : ''}

            <div class="wb-scroll" data-ai-el="stagingList" style="flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:10px;padding-right:2px;">
              ${stagingHints(draft,parents,[...state.stagingItems,...state.checklist],regionRows)}
              ${state.stagingItems.length ? state.stagingItems.map(item=>stagingCard(item,draft,stageChoices,parents)).join('') : `
                <div class="wb-card" style="text-align:center;padding:24px 16px;">
                  <div style="font-weight:700;font-size:14.5px;margin-bottom:4px;">暂无待导入草稿</div>
                  <div class="wb-help">在「讨论与清单」生成条目或手贴纯文本后，即可在这里编辑和导入。</div>
                </div>
              `}
            </div>

            <div style="padding-top:8px;border-top:1px solid var(--wb-line);display:flex;align-items:center;justify-content:space-between;gap:10px;">
              <span class="wb-help">另建地点时分配作品编号</span>
              <button type="button" class="wb-btn wb-btn-primary ${state.stagingItems.some(i => i.checked) ? 'is-next-cue' : ''}" data-ai-act="commit-staging" ${state.stagingItems.length ? '' : 'disabled'}>确认导入勾选草稿至工程 ➔</button>
            </div>
          </div>
        </div>
      `;
    });
    mountStudioPanes(host, draft);
    bindAiWorkspaceEvents(host,parents);
  }

  return renderAiPanel;
}
