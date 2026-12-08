import { computeCopilotTokenBudget } from '../src/workbench-copilot.js';
import { withPreservedScrollAndFocus, esc } from './workbench-shell.js';
import { serializeDelimitedBlocks } from '../src/workbench-protocol.js';

export function createWorkbenchCopilotView({
  panel, currentDraft, refreshConnectionProfiles, state, bindAiSurveyEvents,
  bindAiWorkspaceEvents,
}) {
  function renderAiPanel() {
    const host = panel('ai');
    const draft = currentDraft();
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
      const checkedBlueCount = state.charBlueEntries.filter(e => e.checked !== false).length;
      const activeProfile = state.connectionProfiles.find(p => p.id === state.selectedProfileId) || state.connectionProfiles[0];

      withPreservedScrollAndFocus(host, () => {
        host.innerHTML = `
          <div class="wb-survey-scroll wb-scroll">
            <div class="wb-survey-inner">
              <div class="wb-card" style="border-left:4px solid var(--wb-accent);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;">
                <div>
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <span class="wb-badge wb-badge-ok">填表阶段不发请求 · 0 Token 消耗</span>
                    <strong style="font-size:17px;">新建作品开局参谋问卷（三步定方向）</strong>
                  </div>
                  <div class="wb-help" style="margin-top:4px;">未填自定义补充时可直接看本地静态建议秒建工程壳；也可点右下按钮走当前酒馆连接独立评估并排好「待写目标清单」（绝不往主聊天楼层发消息）。</div>
                </div>
                <button type="button" class="wb-btn" data-ai-act="skip-survey">跳过问卷，直接进共创台 ▸</button>
              </div>

              <div class="wb-card">
                <div class="wb-card-title">1. 作品名称与标识（保存与打包时使用）</div>
                <div class="wb-q-grid-3">
                  <label>
                    <span class="wb-label">作品中文标题</span>
                    <input type="text" data-ai-inp="title" value="${esc(draft.title)}" style="width:100%;font-weight:700;" />
                  </label>
                  <label>
                    <span class="wb-label">作者英文标识 (authorId)</span>
                    <input type="text" data-ai-inp="authorId" value="${esc(draft.authorId)}" placeholder="例：aki" style="width:100%;" />
                  </label>
                  <label>
                    <span class="wb-label">作品英文标识 (workId)</span>
                    <input type="text" data-ai-inp="workId" value="${esc(draft.workId)}" placeholder="例：hakone-villa" style="width:100%;" />
                  </label>
                </div>
              </div>

              <div class="wb-card">
                <div class="wb-card-title">2. 想做什么题材、规模与包形态？（可多选，也可在下方自填想法）</div>
                <div class="wb-q-grid-2">
                  <label class="wb-q-opt">
                    <input type="checkbox" class="wb-q-theme" value="现实街区扩充与原作巡礼" checked />
                    <div>
                      <div style="font-weight:700;font-size:14px;">现实街区扩充 / 原作舞台巡礼</div>
                      <div class="wb-help">在现有城市街区增补专属店铺、排练室、住宅与时段条件词条</div>
                    </div>
                  </label>
                  <label class="wb-q-opt">
                    <input type="checkbox" class="wb-q-theme" value="大型多层建筑庄园与室内基地" checked />
                    <div>
                      <div style="font-weight:700;font-size:14px;">大型多层建筑 / 庄园 / 室内基地</div>
                      <div class="wb-help">包含地上地下多层平面底图与细分房间（0~1 比例坐标零偏移）</div>
                    </div>
                  </label>
                  <label class="wb-q-opt">
                    <input type="checkbox" class="wb-q-theme" value="特定历史年代舞台" />
                    <div>
                      <div style="font-weight:700;font-size:14px;">特定历史年代舞台（如昭和 / 明治）</div>
                      <div class="wb-help">需要与现代四万家连锁便利店及现代设施物理隔离</div>
                    </div>
                  </label>
                  <label class="wb-q-opt">
                    <input type="checkbox" class="wb-q-theme" value="特殊法则或封闭异空间" />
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
                    <input type="radio" name="wbSurveyPackKind" value="auto" checked />
                    <div>
                      <div style="font-weight:700;font-size:14px;">按题材自动推荐</div>
                      <div class="wb-help">年代或封闭舞台推荐独立块，现代扩充推荐补充包</div>
                    </div>
                  </label>
                  <label class="wb-q-opt">
                    <input type="radio" name="wbSurveyPackKind" value="board-addon" ${draft.packKind === 'board-addon' ? 'checked' : ''} />
                    <div>
                      <div style="font-weight:700;font-size:14px;">地区补充包</div>
                      <div class="wb-help">挂靠母板块地图，支持同店冲突明面三选一</div>
                    </div>
                  </label>
                  <label class="wb-q-opt">
                    <input type="radio" name="wbSurveyPackKind" value="standalone-board" ${draft.packKind === 'standalone-board' ? 'checked' : ''} />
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
                <div class="wb-card-title">3. 世界观与角色卡蓝色常驻底座（同通道后台直连 · 不污染主聊天楼层）</div>
                <div style="padding:10px 12px;border-radius:6px;border:1px solid var(--wb-line);background:var(--wb-surface-alt);display:flex;flex-direction:column;gap:9px;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                    <label style="display:inline-flex;align-items:center;gap:8px;font-weight:700;font-size:14px;cursor:pointer;">
                      <input type="checkbox" data-ai-chk="mountCharWorldbook" ${state.mountCharWorldbook ? 'checked' : ''} />
                      <span>挂载角色卡蓝色常驻世界书</span>
                    </label>
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                      <select data-ai-sel="charWorldbookSelect" aria-label="选择要读取蓝灯常驻的世界书" style="min-width:190px;height:31px;min-height:31px;padding:0 8px;font-size:13px;">
                        <option value="">（不挂载 / 未绑定角色卡世界书）</option>
                        ${state.charWorldbookName && !state.availableWorldbooks.some(b => b.name === state.charWorldbookName)
                          ? `<option value="${esc(state.charWorldbookName)}" selected>《${esc(state.charWorldbookName)}》</option>`
                          : ''}
                        ${state.availableWorldbooks.map(b => `
                          <option value="${esc(b.name)}" ${b.name === state.charWorldbookName ? 'selected' : ''}>《${esc(b.displayName || b.name)}》</option>
                        `).join('')}
                      </select>
                      <button type="button" class="wb-btn" data-ai-act="refresh-worldbooks" title="重新读取角色卡与酒馆世界书列表">↻ 刷新</button>
                      <span class="wb-badge ${budget.overSweetSpot ? 'wb-badge-warn' : 'wb-badge-blue'}">
                        蓝灯已勾 ${checkedBlueCount}/${state.charBlueEntries.length} 条 · 跳过非常驻 ${state.charSkippedEntriesCount} 条 · 约 ${(budget.totalTokens / 10000).toFixed(1)} 万 Token${budget.overSweetSpot ? '（超5万提醒）' : ''}
                      </span>
                    </div>
                  </div>
                  <div class="wb-help">默认严格只勾选蓝色常驻有效项（自动跳过绿灯碎触发词与禁用旧稿）；也可取消勾选制作白板独立设定。</div>
                  ${state.charBlueEntries.length ? `
                    <div class="wb-blue-grid">
                      ${state.charBlueEntries.map(ent => `
                        <label class="wb-blue-item" title="${esc(ent.title)}">
                          <input type="checkbox" data-ai-blue-uid="${esc(ent.uid)}" ${ent.checked !== false ? 'checked' : ''} ${state.mountCharWorldbook ? '' : 'disabled'} />
                          <span>🔵 ${esc(ent.title)}</span>
                        </label>
                      `).join('')}
                    </div>
                  ` : `<div class="wb-help">${state.charWorldbookName ? '该世界书暂无开启的蓝色常驻条目，可在下方直接填写世界观备注。' : '当前未选角色卡世界书，可在右上拉框手动指定，或直接填写下方世界观备注。'}</div>`}
                </div>
                <div style="margin-top:10px;">
                  <span class="wb-label">世界观与文风底线备注（所有后台请求与提示词自动附带）：</span>
                  <input type="text" data-ai-inp="worldNotes" value="${esc(state.worldNotes)}" style="width:100%;" />
                </div>
              </div>

              <div class="wb-card" data-ai-el="builtinResultBox" hidden style="border:1.5px solid var(--wb-ok);background:var(--wb-ok-soft);">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                  <strong style="font-size:15.5px;color:var(--wb-ok);">内置静态建壳建议（本地 0 Token 即时生成）</strong>
                  <button type="button" class="wb-btn wb-btn-primary" data-ai-act="apply-builtin-to-picker">按此建议建好工程壳并去挑拣目录 ➔</button>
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
                <div style="display:flex;flex-direction:column;gap:4px;">
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <strong style="font-size:14px;">当前后台通道：</strong>
                    <select data-ai-sel="profileSelect" aria-label="选择酒馆连接配置" style="min-width:220px;height:31px;min-height:31px;padding:0 8px;font-size:13px;">
                      ${state.connectionProfiles.map(p => `
                        <option value="${esc(p.id)}" ${p.id === state.selectedProfileId ? 'selected' : ''}>${p.searchHint ? '🌐 ' : ''}${esc(p.name)}</option>
                      `).join('')}
                    </select>
                    <label style="display:inline-flex;align-items:center;gap:5px;font-size:13px;cursor:pointer;">
                      <input type="checkbox" data-ai-chk="enableWebSearch" ${state.enableWebSearch ? 'checked' : ''} />
                      <span>启用联网搜索 (Search·推荐)</span>
                    </label>
                  </div>
                  <div class="wb-help">AI 仅读取本机资料目录标题（0 字底表正文），评估后自动定制目录跳转按钮与「待写目标清单」${activeProfile?.searchHint ? ' · 已识别联网通道' : ' · 建议选用带联网搜索的模型核实街景细节'}。</div>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:8px;">
                  <button type="button" class="wb-btn" data-ai-el="btnBuiltinAdvice" data-ai-act="run-builtin-advice" ${customLocked || state.aiBusy ? 'disabled' : ''} title="${customLocked ? '已填写自定义设定补充，请使用右侧 AI 参谋评估或进入共创台' : ''}">仅看内置文字建议（0 Token）</button>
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
    const checkedBlueCount = state.charBlueEntries.filter(e => e.checked !== false).length;
    const checkedSummaryCount = state.workshopSummaryEntries.filter(e => e.checked !== false).length;
    const doneChecklistCount = state.checklist.filter(r => r.done).length;
    const pendingChecklistCount = state.checklist.length - doneChecklistCount;
    const nextBatchCount = Math.min(state.batchSize, Math.max(0, pendingChecklistCount));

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
            <button type="button" class="wb-btn" data-ai-act="reopen-survey" style="width:100%;">重新打开开局问卷</button>

            <div class="wb-card" style="padding:11px;display:flex;flex-direction:column;gap:8px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                <strong style="font-size:14px;">同通道独立后台请求</strong>
                <button type="button" class="wb-btn" data-ai-act="refresh-worldbooks" style="min-height:26px;padding:0 7px;font-size:13px;" title="刷新酒馆连接配置与世界书">↻ 刷新</button>
              </div>
              <label>
                <span class="wb-help" style="display:block;font-weight:600;margin-bottom:3px;">连接配置（不占主聊天楼层）</span>
                <select data-ai-sel="profileSelect" style="width:100%;font-size:13px;">
                  ${state.connectionProfiles.map(p => `
                    <option value="${esc(p.id)}" ${p.id === state.selectedProfileId ? 'selected' : ''}>${p.searchHint ? '🌐 ' : ''}${esc(p.name)}</option>
                  `).join('')}
                </select>
              </label>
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
                <strong style="font-size:14px;">常驻世界观底座</strong>
                <span class="wb-badge ${budget.overSweetSpot ? 'wb-badge-warn' : 'wb-badge-ok'}" title="超过 5 万 Token 仅提醒，绝不硬锁拦截">
                  约 ${(budget.totalTokens / 10000).toFixed(1)} 万${budget.overSweetSpot ? ' · 超甜区提醒' : ' · 甜区'}
                </span>
              </div>

              <div style="padding:7px 9px;border-radius:5px;border:1px solid var(--wb-line);background:var(--wb-editor-bg);display:flex;flex-direction:column;gap:6px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                  <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:700;cursor:pointer;min-width:0;">
                    <input type="checkbox" data-ai-chk="mountCharWorldbook" ${state.mountCharWorldbook ? 'checked' : ''} />
                    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">🔵 角色卡蓝灯常驻（${checkedBlueCount}/${state.charBlueEntries.length}）</span>
                  </label>
                  ${state.charBlueEntries.length ? `
                    <button type="button" class="wb-btn" data-ai-act="toggle-blue-list" style="min-height:24px;padding:0 6px;font-size:13px;">${state.blueListExpanded ? '收起' : '选条'}</button>
                  ` : ''}
                </div>
                <select data-ai-sel="charWorldbookSelect" aria-label="选择角色卡世界书" style="width:100%;min-height:29px;height:29px;padding:0 6px;font-size:13px;">
                  <option value="">（未选角色卡世界书）</option>
                  ${state.charWorldbookName && !state.availableWorldbooks.some(b => b.name === state.charWorldbookName)
                    ? `<option value="${esc(state.charWorldbookName)}" selected>《${esc(state.charWorldbookName)}》</option>`
                    : ''}
                  ${state.availableWorldbooks.map(b => `
                    <option value="${esc(b.name)}" ${b.name === state.charWorldbookName ? 'selected' : ''}>《${esc(b.displayName || b.name)}》</option>
                  `).join('')}
                </select>
                ${state.blueListExpanded && state.charBlueEntries.length ? `
                  <div style="display:flex;flex-direction:column;gap:4px;max-height:130px;overflow-y:auto;" class="wb-scroll">
                    ${state.charBlueEntries.map(ent => `
                      <label style="display:flex;align-items:center;gap:6px;font-size:13px;cursor:pointer;">
                        <input type="checkbox" data-ai-blue-uid="${esc(ent.uid)}" ${ent.checked !== false ? 'checked' : ''} ${state.mountCharWorldbook ? '' : 'disabled'} />
                        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(ent.title)}</span>
                      </label>
                    `).join('')}
                  </div>
                ` : ''}
              </div>

              <label style="padding:7px 9px;border-radius:5px;border:1px solid var(--wb-line);background:var(--wb-editor-bg);display:flex;align-items:center;justify-content:space-between;gap:6px;cursor:pointer;">
                <span style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:700;min-width:0;">
                  <input type="checkbox" data-ai-chk="mountWorkshopWorldbook" ${state.mountWorkshopWorldbook ? 'checked' : ''} />
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(state.workshopWorldbookName)}">📖 工坊总结书（${checkedSummaryCount} 条）</span>
                </span>
                <span class="wb-help" style="flex:none;">${(budget.summaryTokens / 10000).toFixed(1)}万</span>
              </label>

              <label>
                <span class="wb-help" style="display:block;font-weight:600;margin-bottom:3px;">文风与世界观底线</span>
                <textarea rows="2" data-ai-inp="worldNotesStudio" style="width:100%;font-size:13.5px;">${esc(state.worldNotes)}</textarea>
              </label>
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
              <button type="button" class="wb-btn" data-ai-copy-prompt="place-batch" style="width:100%;" title="无需在线 API 时，一键复制含蓝灯设定与目录树的零转义提示词到外部模型">一键复制洁净组装提示词</button>
            </div>
          </aside>

          <!-- 中栏：评估指路 + 待写目标清单洁净无历史批跑 + 独立工作对话 & 阶段总结先审后写 + 手贴编译 -->
          <div class="wb-ai-col wb-scroll" style="background:var(--wb-panel);padding:12px;gap:11px;overflow-y:auto;">
            <!-- 1. 资料包指路卡 -->
            <div class="wb-card" style="padding:11px;display:flex;flex-direction:column;gap:7px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <strong style="font-size:14.5px;color:var(--wb-accent);">第一步 · 目录名指路与架构建议（0 字底表正文消耗）</strong>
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
                  <strong style="font-size:14.5px;">第二步 · 待写目标清单（洁净无历史分批生产）</strong>
                  <span class="wb-badge ${pendingChecklistCount === 0 && state.checklist.length ? 'wb-badge-ok' : ''}">已完成 ${doneChecklistCount} / ${state.checklist.length} 项</span>
                </div>
                <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                  <select data-ai-sel="batchSizeSelect" aria-label="每批洁净生成项数" style="height:28px;min-height:28px;padding:0 6px;font-size:13px;">
                    <option value="1" ${state.batchSize === 1 ? 'selected' : ''}>每批 1 项</option>
                    <option value="2" ${state.batchSize === 2 ? 'selected' : ''}>每批 2 项（推荐）</option>
                    <option value="3" ${state.batchSize === 3 ? 'selected' : ''}>每批 3 项</option>
                  </select>
                  <button type="button" class="wb-btn" data-ai-act="add-checklist-row" style="min-height:28px;padding:0 8px;font-size:13px;">＋加目标</button>
                  <button type="button" class="wb-btn" data-ai-act="toggle-checklist-paste" style="min-height:28px;padding:0 8px;font-size:13px;">${state.checklistPasteOpen ? '收起批量贴入' : '批量贴入行'}</button>
                </div>
              </div>
              <div class="wb-help">每批发起全新无历史独立请求，仅挂载「固定规则＋已勾蓝灯常驻＋简短目录标题树＋本批 ${state.batchSize} 项任务」，绝不携带前序批次已生成的过往正文：</div>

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
                    <input type="checkbox" data-chk-done="${esc(row.id)}" ${row.done ? 'checked' : ''} title="勾选表示已完成；取消勾选可重新加入待单发批次" />
                    <select data-chk-id="${esc(row.id)}" data-chk-field="kind" aria-label="目标类型" style="width:74px;flex:none;">
                      <option value="PLACE" ${row.kind === 'PLACE' ? 'selected' : ''}>地点</option>
                      <option value="SLICE" ${row.kind === 'SLICE' ? 'selected' : ''}>切片</option>
                      <option value="MAT" ${row.kind === 'MAT' ? 'selected' : ''}>词条</option>
                    </select>
                    <input type="text" data-chk-id="${esc(row.id)}" data-chk-field="name" value="${esc(row.name)}" placeholder="名称" style="flex:1.1;min-width:86px;font-weight:700;" />
                    <input type="text" data-chk-id="${esc(row.id)}" data-chk-field="parent" value="${esc(row.parent || '')}" placeholder="上级归属/支系" style="flex:0.95;min-width:76px;" />
                    <input type="text" data-chk-id="${esc(row.id)}" data-chk-field="brief" value="${esc(row.brief || '')}" placeholder="一句话切入点" style="flex:1.35;min-width:96px;" />
                    <button type="button" class="wb-btn" data-chk-move="${esc(row.id)}" data-chk-dir="-1" ${idx === 0 ? 'disabled' : ''} title="上移" style="min-height:27px;padding:0 5px;font-size:13px;">↑</button>
                    <button type="button" class="wb-btn" data-chk-move="${esc(row.id)}" data-chk-dir="1" ${idx === state.checklist.length - 1 ? 'disabled' : ''} title="下移" style="min-height:27px;padding:0 5px;font-size:13px;">↓</button>
                    <button type="button" class="wb-btn wb-btn-danger" data-chk-del="${esc(row.id)}" title="移除此目标" style="min-height:27px;padding:0 6px;font-size:13px;">✕</button>
                  </div>
                `).join('') : `
                  <div class="wb-help" style="padding:10px;text-align:center;border:1px dashed var(--wb-line);border-radius:5px;">
                    暂无待写目标项。可点「＋加目标」、在下方让参谋「规划清单」，或重开问卷点 AI 评估自动排好清单。
                  </div>
                `}
              </div>

              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-top:4px;border-top:1px solid var(--wb-line);">
                <span class="wb-help" style="font-weight:600;color:var(--wb-accent);">0 历史正文残留 · 生成结果自动进右栏审改</span>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  ${pendingChecklistCount > state.batchSize ? `
                    <button type="button" class="wb-btn" data-ai-act="run-all-checklist-batches" ${state.aiBusy || !pendingChecklistCount ? 'disabled' : ''}>连续跑完剩余 ${pendingChecklistCount} 项</button>
                  ` : ''}
                  <button type="button" class="wb-btn wb-btn-primary ${nextBatchCount ? 'is-next-cue' : ''}" data-ai-act="run-next-checklist-batch" ${state.aiBusy || !nextBatchCount ? 'disabled' : ''}>
                    ✦ 洁净生产下一批（${nextBatchCount || state.batchSize} 项）➔
                  </button>
                </div>
              </div>
            </div>

            <!-- 3. 独立工作对话 & 阶段总结先审后写世界书 & 手动 === ITEM === 粘贴编译 -->
            <div class="wb-card" style="padding:11px;display:flex;flex-direction:column;gap:8px;flex:1;min-height:230px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-bottom:6px;border-bottom:1px solid var(--wb-line);">
                <strong style="font-size:14.5px;">第三步 · 独立工作对话与总结存书（${state.aiChatHistory.length} 轮）</strong>
                <div style="display:flex;gap:5px;flex-wrap:wrap;">
                  <button type="button" class="wb-btn" data-ai-act="draft-summary-card" ${state.aiBusy ? 'disabled' : ''} title="提炼当前讨论共识，经你人工审改确认后写入独立工坊世界书">📖 提炼总结存世界书</button>
                  <button type="button" class="wb-btn ${state.manualPasteOpen ? 'wb-btn-soft' : ''}" data-ai-act="toggle-manual-paste">${state.manualPasteOpen ? '收起手贴编译' : '手贴 === ITEM ==='}</button>
                </div>
              </div>

              <!-- ✋ 人类先审后写世界书确认卡（前置第三关硬规则：必须经人类审改拍板才写世界书！） -->
              ${state.summaryApprovalOpen ? `
                <div class="wb-summary-approval-card" data-ai-el="summaryApprovalCard">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                    <strong style="font-size:14px;color:var(--wb-accent);">✋ 阶段总结人工审阅卡 · 你拍板后才写入独立世界书</strong>
                    <button type="button" class="wb-btn" data-ai-act="cancel-summary-card" style="min-height:26px;padding:0 8px;font-size:13px;">取消</button>
                  </div>
                  <div class="wb-grid-2">
                    <label>
                      <span class="wb-help" style="display:block;font-weight:600;">写入目标独立世界书名</span>
                      <input type="text" data-ai-inp="summaryBook" value="${esc(state.summaryDraftBook)}" style="width:100%;font-weight:700;" />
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
                    <button type="button" class="wb-btn wb-btn-primary" data-ai-act="commit-approved-summary" ${state.aiBusy ? 'disabled' : ''}>✓ 拍板写入独立世界书并清空旧流水</button>
                  </div>
                </div>
              ` : ''}

              <!-- 可展开：手动粘贴外部 === ITEM === 纯文本编译 -->
              ${state.manualPasteOpen ? `
                <div style="padding:9px;border-radius:6px;border:1px solid var(--wb-control-line);background:var(--wb-surface-alt);display:flex;flex-direction:column;gap:7px;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                    <strong style="font-size:13.5px;">粘贴外部 === ITEM: PLACE | SLICE | MAT === 纯文本手动编译</strong>
                    <div style="display:flex;gap:5px;">
                      <button type="button" class="wb-btn" data-ai-act="fill-sample" style="min-height:26px;padding:0 7px;font-size:13px;">填入示例模板</button>
                      <button type="button" class="wb-btn" data-ai-act="clear-paste" style="min-height:26px;padding:0 7px;font-size:13px;">清空</button>
                    </div>
                  </div>
                  <textarea data-ai-el="pasteBox" rows="6" placeholder="将外部模型生成的 === ITEM: PLACE | SLICE | MAT === 纯文本粘贴到这里…" style="width:100%;font-family:var(--wb-font-mono);font-size:13px;">${esc(state.rawPasteText)}</textarea>
                  ${state.compileWarnings.length ? `<div style="padding:6px 8px;border-radius:5px;background:var(--wb-warn-soft);border:1px solid var(--wb-warn);color:var(--wb-warn);font-size:13px;">${state.compileWarnings.map(esc).join('<br/>')}</div>` : ''}
                  <button type="button" class="wb-btn wb-btn-primary" data-ai-act="compile-paste" style="width:100%;">解析纯文本块到右侧草稿台 ➔</button>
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
                    独立工作对话仅保存在当前制作台内存中，绝不写入酒馆聊天楼层。你可在此和参谋商量空间排期、点下方快捷任务直接生成条目，或打开「手贴 === ITEM ===」离线编译。
                  </div>
                `}
                ${state.aiBusy ? `
                  <div class="wb-chat-bubble is-streaming">
                    <div class="wb-help" style="font-weight:700;color:var(--wb-copper);margin-bottom:3px;">✦ ${esc(state.aiBusyLabel || '流式返回中…')}</div>
                    <div data-ai-el="streamPreview">${esc(state.aiStreamingPreview ? state.aiStreamingPreview.slice(-420) : '等待模型返回内容…')}</div>
                  </div>
                ` : ''}
              </div>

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
              ${state.stagingItems.length ? state.stagingItems.map(item => `
                <div class="wb-card" style="padding:11px;display:flex;flex-direction:column;gap:8px;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                    <label style="display:inline-flex;align-items:center;gap:7px;font-weight:700;font-size:14px;cursor:pointer;">
                      <input type="checkbox" data-stg-chk="${esc(item.id)}" ${item.checked ? 'checked' : ''} style="width:16px;height:16px;" />
                      <span>${item.kind === 'MAT' ? '通用词条 (MAT)' : item.kind === 'SLICE' ? '专属条件词条 (SLICE)' : '具名地点 (PLACE)'}</span>
                    </label>
                    <button type="button" class="wb-btn wb-btn-danger" data-stg-del="${esc(item.id)}" style="min-height:26px;padding:2px 8px;font-size:13px;">移除</button>
                  </div>
                  <div class="wb-grid-2">
                    <label>
                      <span class="wb-help" style="display:block;font-weight:600;">名称 / 标题</span>
                      <input type="text" data-stg-id="${esc(item.id)}" data-stg-field="name" value="${esc(item.name)}" style="width:100%;font-weight:700;" />
                    </label>
                    ${item.kind === 'MAT' ? `
                      <label>
                        <span class="wb-help" style="display:block;font-weight:600;">所属通道</span>
                        <select data-stg-id="${esc(item.id)}" data-stg-field="channel" style="width:100%;">
                          <option value="TN" ${item.channel === 'TN' ? 'selected' : ''}>TN · 天气与四季</option>
                          <option value="IN" ${(item.channel || 'IN') === 'IN' ? 'selected' : ''}>IN · 场馆与店铺</option>
                          <option value="EX" ${item.channel === 'EX' ? 'selected' : ''}>EX · 街区与户外</option>
                          <option value="EV" ${item.channel === 'EV' ? 'selected' : ''}>EV · 节庆与活动</option>
                        </select>
                      </label>
                    ` : `
                      <label>
                        <span class="wb-help" style="display:block;font-weight:600;">${item.kind === 'PLACE' ? '原名留档（不搜不激）' : '所属地点名称'}</span>
                        <input type="text" data-stg-id="${esc(item.id)}" data-stg-field="${item.kind === 'PLACE' ? 'origName' : 'parentRef'}" value="${esc(item.kind === 'PLACE' ? (item.origName || '') : (item.parentRef || ''))}" style="width:100%;" />
                      </label>
                    `}
                  </div>
                  <div class="wb-grid-2">
                    <label>
                      <span class="wb-help" style="display:block;font-weight:600;">${item.kind === 'MAT' ? '支系归档名' : '分类标签'}</span>
                      <input type="text" data-stg-id="${esc(item.id)}" data-stg-field="category" value="${esc(item.kind === 'MAT' ? (item.category || item.parentRef || '') : (item.category || ''))}" style="width:100%;" />
                    </label>
                    <label>
                      <span class="wb-help" style="display:block;font-weight:600;">${item.kind === 'PLACE' ? '上级容器（选填）' : '触发条件'}</span>
                      <input type="text" data-stg-id="${esc(item.id)}" data-stg-field="${item.kind === 'PLACE' ? 'parentRef' : 'cond'}" value="${esc(item.kind === 'PLACE' ? (item.parentRef || '') : (item.cond || ''))}" placeholder="${item.kind === 'PLACE' ? '选填上级名称' : '如 19:00-02:00 · 雨'}" style="width:100%;" />
                    </label>
                  </div>
                  ${item.kind === 'PLACE' ? `
                    <label>
                      <span class="wb-help" style="display:block;font-weight:600;">一句话简介</span>
                      <input type="text" data-stg-id="${esc(item.id)}" data-stg-field="summary" value="${esc(item.summary || '')}" style="width:100%;" />
                    </label>
                  ` : ''}
                  <label>
                    <span class="wb-help" style="display:block;font-weight:600;">纯文本正文（<span class="wb-stat-green">${(item.body || '').length} 字</span>）</span>
                    <textarea rows="3" data-stg-id="${esc(item.id)}" data-stg-field="body" style="width:100%;font-size:14px;">${esc(item.body || '')}</textarea>
                  </label>
                </div>
              `).join('') : `
                <div class="wb-card" style="text-align:center;padding:24px 16px;">
                  <div style="font-weight:700;font-size:14.5px;margin-bottom:4px;">暂无待导入草稿</div>
                  <div class="wb-help">点击中栏「✦ 洁净生产下一批」、在独立对话发送生成指令、或点「手贴 === ITEM ===」解析纯文本，即可在此逐字审改后导入工程。</div>
                </div>
              `}
            </div>

            <div style="padding-top:8px;border-top:1px solid var(--wb-line);display:flex;align-items:center;justify-content:space-between;gap:10px;">
              <span class="wb-help">导入后自动分配正式 @work 编号</span>
              <button type="button" class="wb-btn wb-btn-primary ${state.stagingItems.some(i => i.checked) ? 'is-next-cue' : ''}" data-ai-act="commit-staging" ${state.stagingItems.length ? '' : 'disabled'}>确认导入勾选草稿至工程 ➔</button>
            </div>
          </div>
        </div>
      `;
    });
    bindAiWorkspaceEvents(host);
  }

  return renderAiPanel;
}
