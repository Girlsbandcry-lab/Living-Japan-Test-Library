import { jumpLabel } from '../ui/jump-label.js';
import { ANCHOR_PROFILE_FIELDS } from './cast-anchor-task-prompts.js';
import { scopeBulkControls } from '../ui/scope-selection.js';
import { anchorBudgetButton } from './cast-anchor-request-budget.js';
import { esc } from '../ui/dom.js';
import { comparePhoneticHeadNames, estimateEntryTokens } from './cast-character-reader.js';
import { materializeCandidateSelection } from './cast-anchor-planner.js';
import { splitAliases } from './cast-anchor-modal-workflow.js';

export function hasManualSlotContent(slot) {
  return [slot?.path, slot?.storyName, slot?.note].some(value => String(value || '').trim());
}

export function formatTokens(tokens) {
  const n = Math.max(0, Math.round(Number(tokens) || 0));
  if (n < 1000) return `${n}t`;
  if (n < 10000) return `${(n / 1000).toFixed(1)}k t`;
  return `${(n / 10000).toFixed(2)}万 t`;
}

export function createAnchorViews({
  modalState, beginScopePick, tip, currentSettings, isAnchorCrossPack, getBackNavigation,
  extraInventoryBooks,
}) {
  const pickLabel = (target, label) => jumpLabel(modalState.origin, target, label);
  function formatSlotDisplay(slotObj) {
    if (!slotObj?.path) return '未设置';
    const tail = String(slotObj.placeName || slotObj.path.split('·').at(-1) || slotObj.path).trim();
    if (slotObj.storyName && slotObj.storyName !== tail) {
      return `<b>${esc(slotObj.storyName)}</b> <span class="lj-cmodal-muted">（实景：${esc(slotObj.path)}${slotObj.note ? ` · ${esc(slotObj.note)}` : ''}）</span>`;
    }
    return `<b>${esc(slotObj.path)}</b>${slotObj.note ? ` <span class="lj-cmodal-muted">（${esc(slotObj.note)}）</span>` : ''}`;
  }

  function renderOverviewBodyAndFoot() {
    const extras = extraInventoryBooks();
    const list = modalState.draftCharacters;
    const hasPicks = Boolean(modalState.selectedWorldKeys.size || modalState.selectedCharKeys.size || modalState.selectedScopeIds.size ||
      modalState.extraLoadedBooks.length || modalState.includeCardBio || modalState.includePersona || modalState.suggestedCharacters.length || modalState.batchCandidates.length);
    const cardsHtml = list.length
      ? `<div class="lj-cmodal-anchor-grid">` +
          list.map((c, idx) => {
            const crossPack = isAnchorCrossPack(c);
            const aliasList = splitAliases(c.aliases);
            return (
              `<article class="lj-cmodal-char-card${crossPack ? ' is-cross-pack' : ''}" data-char-index="${idx}">` +
                `<div class="lj-cmodal-char-head">` +
                  `<div class="lj-cmodal-char-title">` +
                    `<label><input type="checkbox" data-delete-person="${esc(c.name)}" aria-label="选择${esc(c.name)}" ${modalState.deleteSelection?.has(c.name) ? 'checked' : ''}> <strong>${esc(c.name)}</strong></label>` +
                    (aliasList.length ? `<span class="lj-cmodal-pill">简称：${esc(aliasList.join('、'))}</span>` : '') +
                    (c.isPlayerPersona ? `<span class="lj-cmodal-pill is-ok">玩家角色</span>` : '') +
                    (crossPack ? `<span class="lj-cmodal-pill is-muted" title="该角色据点属于其他地区包，已完整保留不误删">非当前地图区域</span>` : '') +
                  `</div>` +
                  `<div class="lj-cmodal-char-btns">` +
                    `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="open-manual-edit" data-char-idx="${idx}">编辑</button>` +
                    `<button type="button" class="lj-cmodal-btn is-mini is-danger-subtle" data-anchor-action="delete-overview-char" data-clear-ready="true" data-char-idx="${idx}">删除</button>` +
                  `</div>` +
                `</div>` +
                `<div class="lj-cmodal-slot-line">` +
                  `<span class="lj-cmodal-slot-copy">🏠 住处：${formatSlotDisplay(c.home)}</span>` +
                  `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="overview-map-pick" data-char-idx="${idx}" data-slot="home">${pickLabel('map','地图选点')}</button>` +
                `</div>` +
                [['school','🏫 学校'],['work','🏢 工作／兼职']].filter(([slot])=>c[slot]?.path).map(([slot,label])=>
                  `<div class="lj-cmodal-slot-line"><span class="lj-cmodal-slot-copy">${label}：${formatSlotDisplay(c[slot])}</span>` +
                  `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="overview-map-pick" data-char-idx="${idx}" data-slot="${slot}">${pickLabel('map','地图选点')}</button></div>`
                ).join('') +
                (c.hangouts?.length
                  ? c.hangouts.map((h, hIdx) =>
                      `<div class="lj-cmodal-slot-line">` +
                        `<span class="lj-cmodal-slot-copy">☕ 常去${c.hangouts.length > 1 ? hIdx + 1 : ''}：${formatSlotDisplay(h)}</span>` +
                        `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="overview-map-pick" data-char-idx="${idx}" data-slot="hangout:${hIdx}">${pickLabel('map','地图选点')}</button>` +
                      `</div>`
                    ).join('')
                  : '') +
              `</article>`
            );
          }).join('') +
        `</div>`
      : `<div class="lj-cmodal-empty-box">` +
          `<strong>面板暂无已存人物</strong>` +
          `<p>可以手动建角色，也可以让 AI 按所选资料规划据点。</p>` +
        `</div>`;

    const body =
      `<div class="lj-cmodal-overview-tools">` +
        `<button type="button" class="lj-cmodal-btn" data-anchor-action="jump-extra-books">📘 绑定额外参考世界书（已绑 ${modalState.extraLoadedBooks.length} / 共 ${extras.length} 本）</button>` +
        `<button type="button" class="lj-cmodal-btn is-soft" data-anchor-action="reset-picks" data-clear-ready="${hasPicks}">重置本轮勾选</button><button type="button" class="lj-cmodal-btn is-soft" data-anchor-action="open-manual-create">＋ 纯手动建角色（零 AI 直选地图）</button>` +
      `</div>` +
      (list.length ? `<div class="lj-cmodal-overview-tools"><button type="button" class="lj-cmodal-btn" data-anchor-action="delete-selected" data-clear-ready="${Boolean(modalState.deleteSelection?.size)}" ${modalState.deleteSelection?.size ? '' : 'disabled'}>删除勾选人物</button><button type="button" class="lj-cmodal-btn is-danger-subtle" data-clear-ready="true" data-anchor-action="clear-people">清空面板人物</button></div>` : '') +
      cardsHtml +
      (modalState.bookContainsAnchors ? `<details class="lj-cmodal-card" ${modalState.confirmBookCleanup ? 'open' : ''}><summary>世界书维护</summary>` +
        (modalState.confirmBookCleanup ? `<p>从《${esc(modalState.primaryWorldbookLabel)}》移除已注入的据点条目？面板人物会保留。</p><button type="button" class="lj-cmodal-btn" data-anchor-action="cancel-book-cleanup">返回</button> <button type="button" class="lj-cmodal-btn is-danger-subtle" data-anchor-action="clean-injected-wb" data-clear-ready="true">确认移除据点条目</button>` :
          `<button type="button" class="lj-cmodal-btn" data-anchor-action="request-book-cleanup" data-clear-ready="true">清理世界书内已注入据点条目</button>`) + '</details>' : '');

    const back = getBackNavigation();
    const resumeLabel = modalState.resumeView === 'reader' ? '继续阅读上次的条目' :
      modalState.resumeView === 'manualEdit' ? '继续手动编辑' :
      modalState.resumeView === 'wizard' ? `继续第 ${['①','②','③'][modalState.activeStep - 1]} 步选址` : '开始三步选址';
    const foot =
      `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>` +
      (list.length ? `<button type="button" class="lj-cmodal-btn is-soft" data-anchor-action="inject-panel" ${modalState.busy ? 'disabled' : ''}>${modalState.bookContainsAnchors ? '重新注入（覆盖已注入据点条目）' : '注入面板人物据点'}</button>` : '') +
      `<button type="button" class="lj-cmodal-btn is-primary lj-cmodal-cta" data-anchor-action="enter-wizard">${resumeLabel} →</button>`;

    return { body, foot };
  }

  function renderManualEditBodyAndFoot() {
    const d = modalState.manualDraft || {name:'', aliasesText:'', hangouts:[{}]};
    const slotDefs = [
      ['home', '🏠 住处', d.home, '故事内称呼（选填）', '例：离车站步行六分钟'],
      ['school', '🏫 学校', d.school, '故事内校名', '例：高二就读／社团活动室'],
      ['work', '🏢 工作／兼职', d.work, '故事内单位名', '例：放学后兼职'],
      ...(d.hangouts || []).map((place,index)=>[
        'hangout-'+index, '☕ 常去处'+(d.hangouts.length>1?' '+(index+1):''), place, '故事内称呼（选填）', '例：放学后顺路看书',
      ]),
    ];

    const slotCardsHtml = slotDefs.map(([slotKey, title, slotObj, storyPh, notePh]) => {
      const searchingThis = modalState.manualSearchSlot === slotKey;
      const filled = hasManualSlotContent(slotObj);
      const removable = slotKey.startsWith('hangout-');
      return (
        `<section class="lj-cmodal-card">` +
          `<div class="lj-cmodal-slot-card-head">` +
            `<div>` +
              `<strong>${esc(title)}</strong>` +
              `<div class="lj-cmodal-slot-bound">${slotObj?.path ? `已选实景路径：<b>${esc(slotObj.path)}</b>` : '<span class="lj-cmodal-muted">尚未选定地图点位，可用「地图选点」或直接搜索</span>'}</div>` +
            `</div>` +
            `<div class="lj-cmodal-char-btns">` +
              `<button type="button" class="lj-cmodal-btn is-mini" data-clear-ready="${filled}" data-anchor-action="clear-manual-slot" data-slot="${slotKey}" ${!filled && !removable ? 'disabled' : ''}>${removable ? '移除' : '清空'}</button>` +
              `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="toggle-manual-search" data-slot="${slotKey}">${searchingThis ? '收起快搜' : '快搜地点'}</button>` +
              `<button type="button" class="lj-cmodal-btn is-soft" data-anchor-action="manual-map-pick" data-slot="${slotKey}">${pickLabel('map','地图选点')}</button>` +
            `</div>` +
          `</div>` +
          (searchingThis
            ? `<div class="lj-cmodal-inline-search">` +
                `<input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" type="search" class="lj-cmodal-input" data-manual-place-search="${slotKey}" value="${esc(modalState.manualSearchQuery)}" placeholder="输入地点或街区名称直接检索（不含日文原名）…" aria-label="检索地图地点" />` +
                `<div class="lj-cmodal-inline-results" data-manual-search-results="${slotKey}">` +
                  (modalState.manualSearchResults.length
                    ? modalState.manualSearchResults.map((item, rIdx) =>
                        `<button type="button" class="lj-cmodal-search-hit" data-anchor-action="pick-manual-search-hit" data-slot="${slotKey}" data-hit-idx="${rIdx}">` +
                          `<strong>${esc(item.name || item.label)}</strong>` +
                          `<small>${esc(item.displayType || item.type || '')}</small>` +
                        `</button>`
                      ).join('')
                    : `<div class="lj-cmodal-muted" style="padding:4px 2px;font-size:12px;">输入关键词即可从当前地图包检索点位</div>`) +
                `</div>` +
              `</div>`
            : '') +
          `<div class="lj-cmodal-two-col">` +
            `<label class="lj-cmodal-field"><span>${tip('故事内称呼（选填）', '若故事使用架空校名或专属称呼（如“总武高中”），填在这里；聊天提到该故事称呼时即可对上此真实地图点位。')}</span><input type="text" class="lj-cmodal-input" data-manual-slot-field="${slotKey}:storyName" value="${esc(slotObj?.storyName || '')}" placeholder="${esc(storyPh)}" /></label>` +
            `<label class="lj-cmodal-field"><span>形态或习惯备注（选填）</span><input type="text" class="lj-cmodal-input" data-manual-slot-field="${slotKey}:note" value="${esc(slotObj?.note || '')}" placeholder="${esc(notePh)}" /></label>` +
          `</div>` +
        `</section>`
      );
    }).join('');

    const body =
      `<section class="lj-cmodal-card">` +
        `<div class="lj-cmodal-two-col">` +
          `<label class="lj-cmodal-field"><span>角色标准全名（必填）</span><input type="text" class="lj-cmodal-input" data-manual-field="name" value="${esc(d.name)}" placeholder="例：雪之下雪乃" /></label>` +
          `<label class="lj-cmodal-field"><span>${tip('故事内常用简称（逗号分隔）', '填写后，聊天气泡或尾签无论写简称“雪乃”还是全名“雪之下雪乃”，都会自动合并为同一角色。')}</span><input type="text" class="lj-cmodal-input" data-manual-field="aliasesText" value="${esc(d.aliasesText)}" placeholder="例：雪乃, 雪之下" /></label>` +
        `</div>` +
      `</section>` +
      slotCardsHtml +
      `<button type="button" class="lj-cmodal-btn" data-anchor-action="add-manual-hangout">＋ 添加常去处</button>`;

    const foot =
      `<button type="button" class="lj-cmodal-btn is-primary lj-cmodal-cta" data-anchor-action="save-manual-char" ${modalState.busy ? 'disabled' : ''}>✓ 保存到面板人物</button>`;

    return { body, foot };
  }

  function renderExtraBooksChecklistRowsHtml() {
    const extras = extraInventoryBooks();
    const q = modalState.extraBooksQuery.trim().toLowerCase();
    const checkedSet = new Set(modalState.extraLoadedBooks);
    const pinnedSet = modalState.pinnedExtraBookSet instanceof Set ? modalState.pinnedExtraBookSet : checkedSet;
    const filtered = extras
      .filter(name => (modalState.extraBooksFilter !== 'checked' || checkedSet.has(name)) && (!q || name.toLowerCase().includes(q)))
      .sort((a, b) => Number(pinnedSet.has(b)) - Number(pinnedSet.has(a)) || comparePhoneticHeadNames(a, b, 'asc'));
    if (!filtered.length) {
      return `<div class="lj-cmodal-muted" style="grid-column:1/-1;padding:12px;text-align:center;font-size:12px;">${extras.length ? '无匹配的世界书名称' : '酒馆库存中暂无其他额外世界书'}</div>`;
    }
    return filtered.map(name => {
      const checked = checkedSet.has(name);
      return (
        `<label class="lj-cmodal-book-check-item${checked ? ' is-checked' : ''}">` +
          `<input type="checkbox" data-anchor-extra-book="${esc(name)}" ${checked ? 'checked' : ''} />` +
          `<span title="${esc(name)}">${esc(name)}</span>` +
        `</label>`
      );
    }).join('');
  }

  function renderWizardStep1BodyAndFoot() {
    const s = currentSettings();
    const userInStory = s.castNarrativeIdentity === 'user_in_story';
    const extras = extraInventoryBooks();
    const hasCardBio = modalState.cards.some(c => Boolean(c.description || c.personality || c.scenario));
    let selectedTokens = 0;
    for (const k of modalState.selectedWorldKeys) selectedTokens += modalState.wbByKey.get(k)?.estTokens || 0;
    for (const k of modalState.selectedCharKeys) selectedTokens += modalState.wbByKey.get(k)?.estTokens || 0;
    if (modalState.customSummaryText.trim()) selectedTokens += estimateEntryTokens(modalState.customSummaryText);

    const extraDrawerHtml = modalState.extraBooksDrawerOpen
      ? `<div class="lj-cmodal-extra-drawer">` +
          `<div class="lj-cmodal-extra-head">` +
            `<input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" type="search" class="lj-cmodal-input" data-extra-books-search value="${esc(modalState.extraBooksQuery)}" placeholder="搜索酒馆世界书名称（共 ${extras.length} 本可选，紧凑单行列表不堆长墙）…" aria-label="搜索额外世界书" />` +
            `<div class="lj-cmodal-seg is-compact">` +
              `<button type="button" class="${modalState.extraBooksFilter === 'all' ? 'is-on' : ''}" data-anchor-action="set-extra-filter" data-filter="all">全部 (${extras.length})</button>` +
              `<button type="button" class="${modalState.extraBooksFilter === 'checked' ? 'is-on' : ''}" data-anchor-action="set-extra-filter" data-filter="checked">已勾 (${modalState.extraLoadedBooks.length})</button>` +
            `</div>` +
            (modalState.extraLoadedBooks.length
              ? `<button type="button" class="lj-cmodal-btn is-mini" data-clear-ready="true" data-anchor-action="clear-extra-books">清空已绑</button>`
              : '') +
          `</div>` +
          `<div class="lj-cmodal-extra-list">${renderExtraBooksChecklistRowsHtml()}</div>` +
        `</div>`
      : '';

    const body =
      `<section class="lj-cmodal-card">` +
        `<div class="lj-cmodal-refbooks-bar">` +
          `<div class="lj-cmodal-refbooks-tags">` +
            `<span class="lj-cmodal-muted">当前参考世界书：</span>` +
            `<span class="lj-cmodal-pill is-ok">主书：${esc(modalState.primaryWorldbookLabel || '未绑定')}</span>` +
            modalState.extraLoadedBooks.map(b =>
              `<span class="lj-cmodal-pill">＋ ${esc(b)} <button type="button" class="lj-cmodal-pill-x" data-anchor-action="remove-extra-book" data-clear-ready="true" data-book="${esc(b)}" aria-label="移除${esc(b)}">×</button></span>`
            ).join('') +
          `</div>` +
          `<button type="button" class="lj-cmodal-btn is-soft" data-anchor-action="toggle-extra-books">` +
            `＋ 绑定额外参考世界书（${modalState.extraLoadedBooks.length}/${extras.length}） ${modalState.extraBooksDrawerOpen ? '▴' : '▾'}` +
          `</button>` +
        `</div>` +
        extraDrawerHtml +
      `</section>` +

      `<section class="lj-cmodal-card lj-cmodal-entries-card">` +
        `<div class="lj-cmodal-filter-row">` +
          `<button type="button" class="lj-cmodal-btn" data-anchor-action="toggle-custom-summary">${modalState.customSummaryOpen || modalState.customSummaryText.trim() ? '✎ 补充背景' : '＋ 手填补充背景'}</button>` +
          `<div class="lj-cmodal-extra-checks">` +
            `<label class="lj-cmodal-inline-check"><input type="checkbox" data-anchor-check="includeMainStory" ${modalState.includeMainStory ? 'checked' : ''} /><span>第一步附带主聊天摘录</span></label>` +
            (hasCardBio
              ? `<label class="lj-cmodal-inline-check"><input type="checkbox" data-anchor-check="includeCardBio" ${modalState.includeCardBio ? 'checked' : ''} /><span>含角色卡本体描述</span></label>`
              : '') +
            (userInStory && modalState.personaInfo?.name
              ? `<label class="lj-cmodal-inline-check"><input type="checkbox" data-anchor-check="includePersona" ${modalState.includePersona ? 'checked' : ''} /><span>一并安排玩家（${esc(modalState.personaInfo.name)}）据点</span></label>`
              : '') +
          `</div>` +
        `</div>` +

        (modalState.customSummaryOpen
          ? `<div class="lj-cmodal-custom-box">` +
              `<textarea class="lj-cmodal-textarea" rows="3" data-anchor-textarea="customSummaryText" placeholder="没写世界书、或想额外补充角色关系／学校住处背景时可直接写在这里…">${esc(modalState.customSummaryText)}</textarea>` +
            `</div>`
          : '') +

        `<div data-anchor-worldbook-picker></div>` +
      `</section>`;

    const foot =
      `<div class="lj-cmodal-foot-right">` +
        `<span class="lj-cmodal-muted">已选世界观 ${modalState.selectedWorldKeys.size} 条 · 角色 ${modalState.selectedCharKeys.size} 条（约 ${formatTokens(selectedTokens)}）</span>` +
        `<button type="button" class="lj-cmodal-btn is-primary lj-cmodal-cta" data-anchor-action="step1-next">下一步：圈选活动地区 →</button>` +
      `</div>`;

    return { body, foot };
  }

  function renderReaderBodyAndFoot() {
    const e = modalState.wbByKey.get(modalState.readingEntryKey) || modalState.wbEntries[0];
    const back = getBackNavigation();
    if (!e) {
      return {
        body: `<div class="lj-cmodal-empty-box">未找到该世界书条目</div>`,
        foot: `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>`,
      };
    }
    const isWorld = modalState.selectedWorldKeys.has(e.entryKey);
    const isChar = modalState.selectedCharKeys.has(e.entryKey);
    const body =
      `<section class="lj-cmodal-card">` +
        `<div class="lj-cmodal-reader-head">` +
          `<div>` +
            `<strong>${esc(e.title)}</strong>` +
            `<div class="lj-cmodal-entry-sub">所属世界书：《${esc(e.bookName)}》 · 触发词：${esc(e.keys?.join('、') || '常驻')} · 约 ${e.estTokens}t</div>` +
          `</div>` +
          `<div class="lj-cmodal-seg">` +
            `<button type="button" class="${isWorld ? 'is-on-world' : ''}" data-anchor-action="set-entry-role" data-entry-key="${esc(e.entryKey)}" data-role="world">作为世界观背景</button>` +
            `<button type="button" class="${isChar ? 'is-on' : ''}" data-anchor-action="set-entry-role" data-entry-key="${esc(e.entryKey)}" data-role="char">纳入本次排角色</button>` +
            `<button type="button" class="${!isWorld && !isChar ? 'is-on-none' : ''}" data-anchor-action="set-entry-role" data-entry-key="${esc(e.entryKey)}" data-role="none" data-clear-ready="${isWorld || isChar}">不选</button>` +
          `</div>` +
        `</div>` +
      `</section>` +
      `<section class="lj-cmodal-card lj-cmodal-reader-content">${esc(e.content)}</section>`;

    const foot = `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>`;

    return { body, foot };
  }

  function renderStreamingPanelHtml(titleText) {
    const st = modalState.streamStats;
    const batchText = st.batchLabel ? ` ${st.batchLabel}` : '';
    return (
      `<section class="lj-cmodal-card lj-cmodal-stream-card">` +
        `<div class="lj-cmodal-stream-head">` +
          `<strong>✦ ${esc(titleText + batchText)}</strong>` +
          `<span class="lj-cmodal-pill is-ok" data-stream-stats>已耗时 ${st.elapsedSec}s · 思考 ${st.reasoningChars} 字 · 已接收输出 ${st.contentChars} 字</span>` +
        `</div>` +
        `<p class="lj-cmodal-muted">采用实时流式连接，可随时点开下方折叠栏查看模型实时思考过程与原始输出，或点左下角取消退回。</p>` +
        `<details class="lj-cmodal-think-fold" data-stream-think-fold>` +
          `<summary data-stream-think-summary>💭 点击查看实时思考过程 / 思维链（已接收 ${st.reasoningChars} 字）</summary>` +
          `<pre class="lj-cmodal-stream-preview is-think" data-stream-think-pre>${esc(st.reasoningText || '正在等待模型思考流（若当前模型未返回思维链字段则此处为空）…')}</pre>` +
        `</details>` +
        `<div class="lj-cmodal-stream-subhead">实时正文输出（${st.contentChars} 字）：</div>` +
        `<pre class="lj-cmodal-stream-preview" data-stream-preview>${esc(st.partialText || (st.reasoningChars > 0 ? '模型正在内部思考中，思考结束后将立即输出正文…' : '正在等待副接口首字响应…'))}</pre>` +
      `</section>`
    );
  }

  function renderAiTraceBarHtml(forStep, { retryAction = '', retryLabel = '↻ 原地重试', partialRetryAction = '', partialRetryLabel = '' } = {}) {
    const tr = modalState.lastAiTrace;
    const hasTrace = tr && tr.step === forStep && (tr.reasoningText || tr.rawText || tr.errorMsg);
    if (!hasTrace && !retryAction && !partialRetryAction) return '';
    const thinkLen = (tr?.reasoningText || '').length;
    const rawLen = (tr?.rawText || '').length;
    const foldHtml = hasTrace
      ? `<details class="lj-cmodal-think-fold is-inline">` +
          `<summary>💭 查看模型思考与原始回复（思考 ${thinkLen} 字 · 原始输出 ${rawLen} 字${tr.finishReason ? ` · 结束原因: ${esc(tr.finishReason)}` : ''}）</summary>` +
          `<div class="lj-cmodal-trace-panes">` +
            (tr.reasoningText
              ? `<div class="lj-cmodal-trace-section"><strong>内部思考 / 思维链（${thinkLen} 字）</strong><pre class="lj-cmodal-stream-preview is-think">${esc(tr.reasoningText)}</pre></div>`
              : `<div class="lj-cmodal-muted">本次接口未单独返回内部思维链字段。</div>`) +
            (tr.rawText
              ? `<div class="lj-cmodal-trace-section"><strong>模型原始回复全文（${rawLen} 字）</strong><pre class="lj-cmodal-stream-preview">${esc(tr.rawText)}</pre></div>`
              : `<div class="lj-cmodal-muted">本次接口尚未输出正文字符。</div>`) +
          `</div>` +
        `</details>`
      : `<span class="lj-cmodal-muted">对当前 AI 分配结果不满意可随时重排</span>`;

    return (
      `<div class="lj-cmodal-trace-bar">` +
        `<div class="lj-cmodal-trace-left">${foldHtml}</div>` +
        `<div class="lj-cmodal-char-btns">` +
          (partialRetryAction
            ? `<button type="button" class="lj-cmodal-btn is-soft is-mini" data-anchor-action="${esc(partialRetryAction)}">${esc(partialRetryLabel)}</button>`
            : '') +
          (retryAction
            ? `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="${esc(retryAction)}">${esc(retryLabel)}</button>`
            : '') +
        `</div>` +
      `</div>`
    );
  }

  function renderInlineScopesChecklistHtml() {
    const groups = modalState.scopeIndex?.groups || [];
    const allScopes = groups.flatMap(g => g.scopes.map(s => ({ ...s, groupName: g.name })));
    const q = modalState.scopeQuery.trim().toLowerCase();
    const pinnedSet = modalState.pinnedInlineScopeSet instanceof Set ? modalState.pinnedInlineScopeSet : modalState.selectedScopeIds;
    const sortMode = modalState.scopeSortMode || 'default';
    const filtered = allScopes
      .filter(s => !q || `${s.name} ${s.groupName}`.toLowerCase().includes(q))
      .sort((a, b) => {
        const stageFirst = Number(!!b.stage) - Number(!!a.stage);
        if (stageFirst) return stageFirst;
        const pinDiff = Number(pinnedSet.has(b.id)) - Number(pinnedSet.has(a.id));
        if (pinDiff !== 0) return pinDiff;
        if (sortMode === 'phonetic_asc') return comparePhoneticHeadNames(a.name, b.name, 'asc');
        if (sortMode === 'phonetic_desc') return comparePhoneticHeadNames(a.name, b.name, 'desc');
        return 0;
      });
    if (!filtered.length) return `<div class="lj-cmodal-muted" style="grid-column:1/-1;padding:10px;text-align:center;">无匹配市区町村</div>`;
    return filtered.map(s => {
      const on = modalState.selectedScopeIds.has(s.id);
      const labelText = s.groupName ? `${s.groupName} · ${s.name}` : s.name;
      return (
        `<label class="lj-cmodal-book-check-item${on ? ' is-checked' : ''}" title="${esc(s.summary ? `${labelText} — ${s.summary}` : labelText)}">` +
          `<input type="checkbox" data-anchor-scope-check="${esc(s.id)}" ${on ? 'checked' : ''} />` +
          `<span>${esc(labelText)}</span>` +
        `</label>`
      );
    }).join('');
  }

  function renderWizardStep2BodyAndFoot() {
    const back = getBackNavigation();
    if (modalState.step2Phase === 'streaming') {
      return {
        body: renderStreamingPanelHtml('正在阅读所选设定，为每名角色分配「居住／学校／工作／休闲」四槽大生活带…'),
        foot: `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>`,
      };
    }

    const scopeById = modalState.scopeIndex?.scopeById || new Map();
    const selectedScopes = [...modalState.selectedScopeIds].map(id => scopeById.get(id)).filter(Boolean);

    if (modalState.step2Phase === 'scope') {
      const projMode = modalState.stageProjectionMode === 'strict' ? 'strict' : 'project';
      const body =
        `<section class="lj-cmodal-card">` +
          `<div class="lj-cmodal-slot-card-head">` +
            `<strong>${tip('舞台投射模式', '先看玩家指定的舞台与架空映射。没有指定时，以角色当下生活的城市为准，可保留该城市或迁入所选地区。')}</strong>` +
            `<div class="lj-cmodal-seg">` +
              `<button type="button" class="${projMode === 'project' ? 'is-on' : ''}" data-anchor-action="set-stage-projection" data-proj="project">迁入／投射至当前地图舞台（推荐）</button>` +
              `<button type="button" class="${projMode === 'strict' ? 'is-on' : ''}" data-anchor-action="set-stage-projection" data-proj="strict">按角色当前城市匹配</button>` +
            `</div>` +
          `</div>` +
        `</section>` +
        `<section class="lj-cmodal-card">` +
          `<div class="lj-cmodal-slot-card-head">` +
            `<div>` +
              `<strong>${tip('圈选本次故事活动的行政大地区', '只把所选行政区下的大生活带名与一句话简介发给 AI（零长正文，省流极快）。实名城市故事选对应区市；架空校园故事（如“总武高中”）选你想投影落地的真实原型区市即可。')}</strong>` +
              `<div class="lj-cmodal-entry-sub">当前已圈选 ${selectedScopes.length} 个行政区 · 共含 ${modalState.scopedAreas.length} 个大生活带（目录约 ${formatTokens(modalState.scopedAreaTokens)}）</div>` +
            `</div>` +
            `<div class="lj-cmodal-char-btns">` +
              `<button type="button" class="lj-cmodal-btn" data-anchor-action="toggle-inline-scopes">${modalState.inlineScopeDrawerOpen ? '收起快选列表 ▴' : '列表快选行政区 ▾'}</button>` +
              (typeof beginScopePick === 'function'
                ? `<button type="button" class="lj-cmodal-btn is-soft" data-anchor-action="jump-main-scope-pick" aria-label="到主面板地区页勾选行政区" title="到主面板地区页勾选行政区">${pickLabel('region','选择行政区')}</button>`
                : '') +
            `</div>` +
          `</div>` +
          `<div class="lj-cmodal-scope-pills">` +
            (selectedScopes.length
              ? selectedScopes.map(sc =>
                  `<span class="lj-cmodal-pill is-ok">${esc(sc.fullLabel || sc.name)} <button type="button" class="lj-cmodal-pill-x" data-anchor-action="remove-scope" data-clear-ready="true" data-scope-id="${esc(sc.id)}">×</button></span>`
                ).join('')
              : `<span class="lj-cmodal-muted">暂未勾选行政区，请点右上方按钮从地区目录勾选</span>`) +
          `</div>` +
          (modalState.inlineScopeDrawerOpen
            ? `<div class="lj-cmodal-extra-drawer">` +
                `<div class="lj-cmodal-extra-head">` +
                  scopeBulkControls(modalState.scopeIndex?.groups || [], modalState.selectedScopeIds.size) +
                  `<input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" type="search" class="lj-cmodal-input" data-inline-scope-search value="${esc(modalState.scopeQuery)}" placeholder="搜索都县或市区町村名称…" aria-label="搜索行政区" />` +
                  `<select class="lj-cmodal-select is-mini" data-inline-scope-sort aria-label="行政区排序">` +
                    `<option value="default"${modalState.scopeSortMode === 'default' ? ' selected' : ''}>默认排序</option>` +
                    `<option value="phonetic_asc"${modalState.scopeSortMode === 'phonetic_asc' ? ' selected' : ''}>头字表音正序</option>` +
                    `<option value="phonetic_desc"${modalState.scopeSortMode === 'phonetic_desc' ? ' selected' : ''}>头字表音倒序</option>` +
                  `</select>` +
                  `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="repin-inline-scopes">↑ 已勾置顶</button>` +
                `</div>` +
                `<div class="lj-cmodal-extra-list" data-inline-scope-list>${renderInlineScopesChecklistHtml()}</div>` +
              `</div>`
            : '') +
        `</section>` +
        renderAiTraceBarHtml(2, { retryAction: 'run-step2-suggest', retryLabel: '↻ 原地重试片区分配' }) +

        `<section class="lj-cmodal-card">` +
          `<label class="lj-cmodal-field">` +
            `<span>选址总偏好（选填，直接用日常白话告诉 AI）</span>` +
            `<input type="text" class="lj-cmodal-input" data-step2-pref value="${esc(modalState.step2PreferenceText)}" placeholder="例：全员都在千叶市美滨区上学，雪乃住海滨幕张高层公寓，周末偶尔去新宿书店…" />` +
          `</label>` +
        `</section>`;

      const foot =
        `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>` +
        anchorBudgetButton('areas') +
        (modalState.suggestedCharacters.length
          ? '<button type="button" class="lj-cmodal-btn is-primary lj-cmodal-cta" data-anchor-action="go-step2-slots">继续确认已有活动片区 →</button>'
          : `<button type="button" class="lj-cmodal-btn is-primary lj-cmodal-cta" data-anchor-action="run-step2-suggest" ${modalState.loadingAreas || !modalState.scopedAreas.length ? 'disabled' : ''}>` +
          `${modalState.loadingAreas ? '正在加载生活带…' : '✦ 让 AI 为每名角色选活动大区 →'}` +
        `</button>`);
      return { body, foot };
    }

    // step2Phase === 'slots'
    const allAreas = modalState.scopedAreas;
    const renderSlotAreaRow = (c, cIdx, slotField, reasonField, slotTitle) => {
      const pickedKeys = Array.isArray(c[slotField]) ? c[slotField] : [];
      const shared = slotField === 'sharedAreaKeys';
      const recReasonByKey = new Map((c[reasonField] ?? c.recommendations ?? []).map(r => [r.areaKey, r.reason]));
      return (
        `<div class="lj-cmodal-area-slot-row">` +
          `<span class="lj-cmodal-area-slot-label">${esc(slotTitle)}</span>` +
          `<div class="lj-cmodal-area-slot-chips">` +
            pickedKeys.map(ak => {
              const area = modalState.scopedAreaByKey.get(ak);
              const label = area?.label || ak;
              const reason = recReasonByKey.get(ak) || '';
              return (
                `<span class="lj-cmodal-pill is-ok lj-cmodal-area-choice">` +
                  `<span${area?.summary ? ` title="${esc(area.summary)}"` : ''}>${esc(label)}</span>` +
                  `<button type="button" class="lj-cmodal-pill-x" data-anchor-action="remove-char-area" data-clear-ready="true" data-char-idx="${cIdx}" data-slot-field="${slotField}" data-area-key="${esc(ak)}" aria-label="移除${esc(slotTitle)}的${esc(label)}">×</button>` +
                  (shared ? '' : `<textarea rows="1" class="lj-cmodal-textarea" data-step2-area-reason data-char-idx="${cIdx}" data-slot-field="${slotField}" data-area-key="${esc(ak)}" placeholder="补充选址理由" aria-label="${esc(c.name)}的${esc(slotTitle)} · ${esc(label)}选址理由">${esc(reason)}</textarea>`)+
                `</span>`
              );
            }).join('') +
            `<select class="lj-cmodal-select is-mini" data-add-char-area="${cIdx}:${slotField}" ${shared && pickedKeys.length >= 2 ? 'disabled' : ''} aria-label="添加${esc(slotTitle)}">` +
              `<option value="">＋ 换／添片区…</option>` +
              allAreas.filter(a => !pickedKeys.includes(a.areaKey)).map(a =>
                `<option value="${esc(a.areaKey)}">${esc(a.label)}${a.summary ? `（${esc(a.summary.slice(0, 18))}）` : ''}</option>`
              ).join('') +
            `</select>` +
          `</div>` +
        `</div>`
      );
    };

    const roster = modalState.suggestedCharacters;
    const cIdx = Math.max(0,roster.findIndex(c => c.name === modalState.reviewCharacterName));
    const c = roster[cIdx];
    const shared = Array.isArray(c?.sharedAreaKeys);
    const profileFields = shared ? [['areaReason','落位理由'],['profile','人物参考']] : c?.profile ? [...ANCHOR_PROFILE_FIELDS,['profile','原有侧写']] : ANCHOR_PROFILE_FIELDS;
    const charCard = c ?
      `<article class="lj-cmodal-card" data-step2-char="${cIdx}">` +
        `<div class="lj-cmodal-two-col">` +
          `<label class="lj-cmodal-field"><span>确认角色（${cIdx+1} / ${roster.length}）</span><select class="lj-cmodal-select" data-step2-review-character aria-label="选择确认角色">` +
          roster.map((person,i)=>`<option value="${esc(person.name)}"${i === cIdx ? ' selected' : ''}>${esc(person.name)}${person.isPlayerPersona ? '（玩家角色）' : ''}</option>`).join('') +
          `</select></label><label class="lj-cmodal-field"><span>常用简称</span><input type="text" class="lj-cmodal-input" data-step2-alias="${cIdx}" value="${esc(c.aliasesText || '')}"></label>` +
        `</div>` +
        `<div class="lj-cmodal-two-col">`+
        profileFields.map(([key,label])=>`<label class="lj-cmodal-field"><span>${label}</span><textarea class="lj-cmodal-textarea" rows="2" data-step2-profile="${key}" data-char-idx="${cIdx}">${esc(c[key] || '')}</textarea></label>`).join('')+
        `</div>`+
        (shared ? renderSlotAreaRow(c, cIdx, 'sharedAreaKeys', 'recommendations', '活动大区') :
        renderSlotAreaRow(c, cIdx, 'homeAreaKeys', 'homeRecommendations', '🏠 居住片区') +
        renderSlotAreaRow(c, cIdx, 'schoolAreaKeys', 'schoolRecommendations', '🏫 学校片区') +
        renderSlotAreaRow(c, cIdx, 'workAreaKeys', 'workRecommendations', '🏢 工作／兼职片区') +
        renderSlotAreaRow(c, cIdx, 'leisureAreaKeys', 'leisureRecommendations', '☕ 休闲片区')) +
        `<label class="lj-cmodal-field"><span>个人选址偏好</span><textarea class="lj-cmodal-textarea" rows="2" data-step2-char-pref="${cIdx}">${esc(c.prefText || '')}</textarea></label>` +
      `</article>` : '';

    const body =
      renderAiTraceBarHtml(2, { retryAction: 'run-step2-suggest', retryLabel: '↻ 重新选择活动大区' }) +
      `<div class="lj-cmodal-two-col"><label class="lj-cmodal-field"><span>整体舞台基调</span><textarea class="lj-cmodal-textarea" rows="2" data-step2-stage-tone>${esc(modalState.stageTone || '')}</textarea></label>`+
      `<label class="lj-cmodal-field"><span>选址总偏好</span><textarea class="lj-cmodal-textarea" rows="2" data-step2-pref>${esc(modalState.step2PreferenceText || '')}</textarea></label></div>`+
      `<div class="lj-cmodal-overview-tools">` +
        (shared ? '' : '<span class="lj-cmodal-muted">各槽都可留空。</span>') +
        (typeof beginScopePick === 'function'
          ? `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="jump-main-scope-pick">${pickLabel('region','增选行政区')}</button>`
          : '') +
      `</div>` +
      charCard;

    const foot =
      `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>` +
      `<div class="lj-cmodal-foot-right">` +
        anchorBudgetButton('places') +
        (modalState.batchCandidates.length && roster.length ? '<button type="button" class="lj-cmodal-btn" data-anchor-action="run-step3-propose">按当前资料重选</button>' : '') +
        (modalState.batchCandidates.length
          ? '<button type="button" class="lj-cmodal-btn is-primary lj-cmodal-cta" data-anchor-action="goto-step" data-step="3">继续选择已有候选据点 →</button>'
          : `<button type="button" class="lj-cmodal-btn is-primary lj-cmodal-cta" data-anchor-action="run-step3-propose" ${!modalState.suggestedCharacters.length ? 'disabled' : ''}>✦ 下钻这些片区，生成具体候选据点 →</button>`) +
      `</div>`;

    return { body, foot };
  }

  function collectPeerReuseTargets(currentCharName) {
    const out = [];
    const seen = new Set();
    const pushSlot = (ownerName, slotKind, labelPrefix, slotObj) => {
      if (!slotObj?.path || ownerName === currentCharName) return;
      const sig = `${slotKind}::${slotObj.path}::${slotObj.storyName || ''}`;
      if (seen.has(sig)) return;
      seen.add(sig);
      const disp = slotObj.storyName || slotObj.placeName || slotObj.path.split('·').at(-1);
      out.push({
        slotKind,
        label: `同${ownerName}的${labelPrefix}（${disp}）`,
        slotObj: { ...slotObj },
      });
    };

    for (const c of modalState.batchCandidates) {
      const m = materializeCandidateSelection(c);
      if (!m) continue;
      pushSlot(m.name, 'school', '学校', m.school);
      pushSlot(m.name, 'work', '工作地', m.work);
      pushSlot(m.name, 'home', '住处', m.home);
      for (const place of m.hangouts || []) pushSlot(m.name, 'hangout', '常去处', place);
    }
    for (const c of modalState.draftCharacters) {
      pushSlot(c.name, 'school', '学校', c.school);
      pushSlot(c.name, 'work', '工作地', c.work);
      pushSlot(c.name, 'home', '住处', c.home);
      for (const place of c.hangouts || []) pushSlot(c.name, 'hangout', '常去处', place);
    }
    return out.slice(0, 8);
  }

  function renderWizardStep3BodyAndFoot() {
    const back = getBackNavigation();
    if (modalState.step3Streaming) {
      return {
        body: renderStreamingPanelHtml('正在下钻所选片区目录，为每名角色挑选「住处／学校／工作／常去处」具体候选点…'),
        foot: `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>`,
      };
    }

    const cardsHtml = modalState.batchCandidates.map((cand, cIdx) => {
      const reuseOptions = collectPeerReuseTargets(cand.name);
      const aliasStr = Array.isArray(cand.aliases) ? cand.aliases.join(', ') : String(cand.aliases || '');

      return (
        `<article class="lj-cmodal-card" data-step3-char="${cIdx}">` +
          `<div class="lj-cmodal-char-head">` +
            `<div class="lj-cmodal-char-title">` +
              `<strong>${esc(cand.name)}</strong>` +
              `<input type="text" class="lj-cmodal-input is-inline-alias" data-step3-alias="${cIdx}" value="${esc(aliasStr)}" placeholder="故事常用简称（例：雪乃）" aria-label="${esc(cand.name)}常用简称" />` +
            `</div>` +
          `</div>` +

          (reuseOptions.length
            ? `<div class="lj-cmodal-reuse-strip">` +
                `<span>一键对齐同伴据点：</span>` +
                reuseOptions.map((ro, rIdx) =>
                  `<button type="button" class="lj-cmodal-btn is-mini is-soft" data-anchor-action="apply-peer-reuse" data-char-idx="${cIdx}" data-reuse-idx="${rIdx}">${esc(ro.label)}</button>`
                ).join('') +
              `</div>`
            : '') +

          [['home','住处','selectedHomeIdx'],['school','学校','selectedSchoolIdx'],['work','工作／兼职','selectedWorkIdx'],['hangout','常去处','selectedHangoutIndices']].map(([slot,label,field])=>{
            const candidates=cand[slot+'Candidates'] || [];
            const selected=slot==='hangout' ? (cand[field] || []) : [cand[field] ?? -1];
            const chips=candidates.map((place,index)=>{
              const active=selected.includes(index);
              return `<button type="button" class="lj-cmodal-cand-chip${active?' is-on':''}" aria-pressed="${active}" data-anchor-action="pick-step3-cand" data-char-idx="${cIdx}" data-slot="${slot}" data-cand-idx="${index}"><strong>${active?'●':'○'} ${esc(place.storyName || place.placeName || place.path)}</strong><small>${esc(place.path)}${place.note?' · '+esc(place.note):''}</small></button>`;
            }).join('');
            const edits=selected.filter(i=>candidates[i]).map(i=>{
              const place=candidates[i], prefix=cIdx+':'+slot+':'+i+':', caption=label+' '+(place.placeName || place.path);
              return `<div class="lj-cmodal-two-col"><input type="text" class="lj-cmodal-input is-compact" data-step3-slot-edit="${prefix}storyName" aria-label="${esc(caption)}的故事称呼" value="${esc(place.storyName || '')}" placeholder="${esc(caption)} · 故事称呼" /><input type="text" class="lj-cmodal-input is-compact" data-step3-slot-edit="${prefix}note" aria-label="${esc(caption)}的备注" value="${esc(place.note || '')}" placeholder="备注" /></div>`;
            }).join('');
            return `<div class="lj-cmodal-cand-block"><div class="lj-cmodal-cand-head"><strong>${label}候选${slot==='hangout'?'（多选）':''}</strong><button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="step3-map-pick" data-char-idx="${cIdx}" data-slot="${slot}">${pickLabel('map','地图选点')}</button></div><div class="lj-cmodal-cand-chips">${chips}</div>${edits}</div>`;
          }).join('') +
        `</article>`
      );
    }).join('');

    const missingList = Array.isArray(modalState.step3MissingNames) ? modalState.step3MissingNames : [];
    const partialNoticeHtml = missingList.length
      ? `<div class="lj-cmodal-alert" data-tone="warn">` +
          `<strong>已保留本次成功生成的 ${modalState.batchCandidates.length} 名角色有效据点：</strong>` +
          `尚有 <b>${esc(missingList.join('、'))}</b> 未生成完毕（你可以先保存下方已生成的角色，也可以点右侧仅补齐剩余角色）。` +
        `</div>`
      : '';
    const traceBarHtml = renderAiTraceBarHtml(3, {
      retryAction: 'run-step3-propose',
      retryLabel: modalState.batchCandidates.length ? '↻ 全部重新生成' : '↻ 原地重试',
      partialRetryAction: missingList.length ? 'retry-step3-missing' : '',
      partialRetryLabel: missingList.length ? `↻ 仅补齐剩余 ${missingList.length} 人` : '',
    });

    const foot =
      `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>` +
      `<div class="lj-cmodal-foot-right">` +
        anchorBudgetButton(missingList.length ? 'missing' : 'places') +
        `<button type="button" class="lj-cmodal-btn is-primary lj-cmodal-cta" data-anchor-action="commit-step3-anchors" ${modalState.busy || !modalState.batchCandidates.length ? 'disabled' : ''}>${modalState.bookContainsAnchors ? '重新注入（覆盖已注入据点条目）' : '确认写入当前卡主世界书'}（${modalState.batchCandidates.length} 人）</button>` +
      `</div>`;

    return { body: partialNoticeHtml + traceBarHtml + cardsHtml, foot };
  }

  function renderReceiptBodyAndFoot() {
    const rec = modalState.lastReceipt || {
      bookName: modalState.primaryWorldbookLabel || '当前主世界书',
      characters: modalState.draftCharacters,
      contentText: '',
    };
    const body =
      `<section class="lj-cmodal-receipt-banner">` +
        `<strong>✓ 已成功写入当前卡主世界书《${esc(rec.bookName)}》顶部常驻条目</strong>` +
        `<p>共写入 ${rec.characters.length} 名角色的常驻据点、简称与故事称呼映射。这里只写简明地理路径锚点，独立长正文仅在日常聊天真正走到该地点时才会激活。</p>` +
      `</section>` +
      `<div class="lj-cmodal-anchor-grid">` +
        rec.characters.map(c =>
          `<article class="lj-cmodal-char-card">` +
            `<div class="lj-cmodal-char-title"><strong>${esc(c.name)}</strong>${c.aliases?.length ? `<span class="lj-cmodal-pill">简称：${esc(c.aliases.join('、'))}</span>` : ''}</div>` +
            `<div class="lj-cmodal-slot-copy">🏠 ${formatSlotDisplay(c.home)}</div>` +
            (c.school?.path ? `<div class="lj-cmodal-slot-copy">🏫 学校：${formatSlotDisplay(c.school)}</div>` : '') +
            (c.work?.path ? `<div class="lj-cmodal-slot-copy">🏢 工作／兼职：${formatSlotDisplay(c.work)}</div>` : '') +
            (c.hangouts || []).map(h => `<div class="lj-cmodal-slot-copy">☕ ${formatSlotDisplay(h)}</div>`).join('') +
          `</article>`
        ).join('') +
      `</div>` +
      (rec.contentText
        ? `<details class="lj-cmodal-raw-preview"><summary>查看写入世界书的实际条目全文</summary><pre>${esc(rec.contentText)}</pre></details>`
        : '');

    const back = getBackNavigation();
    const foot =
      (modalState.receiptOrigin === 'wizard' ? `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>` : '') +
      `<button type="button" class="lj-cmodal-btn is-primary lj-cmodal-cta" data-anchor-action="go-overview">完成，查看已生效角色据点总览</button>`;

    return { body, foot };
  }

  return {
    renderOverviewBodyAndFoot, renderManualEditBodyAndFoot, renderWizardStep1BodyAndFoot,
    renderReaderBodyAndFoot, renderWizardStep2BodyAndFoot, renderWizardStep3BodyAndFoot,
    renderReceiptBodyAndFoot, renderExtraBooksChecklistRowsHtml,
    renderInlineScopesChecklistHtml, collectPeerReuseTargets,
  };
}
