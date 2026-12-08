import { esc } from '../ui/dom.js';
import { comparePhoneticHeadNames, estimateEntryTokens } from './cast-character-reader.js';
import { materializeCandidateSelection } from './cast-anchor-planner.js';
import { splitAliases } from './cast-anchor-modal-workflow.js';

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
    const cardsHtml = list.length
      ? `<div class="lj-cmodal-anchor-grid">` +
          list.map((c, idx) => {
            const crossPack = isAnchorCrossPack(c);
            const aliasList = splitAliases(c.aliases);
            return (
              `<article class="lj-cmodal-char-card${crossPack ? ' is-cross-pack' : ''}" data-char-index="${idx}">` +
                `<div class="lj-cmodal-char-head">` +
                  `<div class="lj-cmodal-char-title">` +
                    `<strong>${esc(c.name)}</strong>` +
                    (aliasList.length ? `<span class="lj-cmodal-pill">简称：${esc(aliasList.join('、'))}</span>` : '') +
                    (c.isPlayerPersona ? `<span class="lj-cmodal-pill is-ok">玩家角色</span>` : '') +
                    (crossPack ? `<span class="lj-cmodal-pill is-muted" title="该角色据点属于其他地区包，已完整保留不误删">非当前地图区域</span>` : '') +
                  `</div>` +
                  `<div class="lj-cmodal-char-btns">` +
                    `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="open-manual-edit" data-char-idx="${idx}">编辑</button>` +
                    `<button type="button" class="lj-cmodal-btn is-mini is-danger-subtle" data-anchor-action="delete-overview-char" data-char-idx="${idx}">删除</button>` +
                  `</div>` +
                `</div>` +
                `<div class="lj-cmodal-slot-line">` +
                  `<span class="lj-cmodal-slot-copy">🏠 住处：${formatSlotDisplay(c.home)}</span>` +
                  `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="overview-map-pick" data-char-idx="${idx}" data-slot="home">去地图换点 ↗</button>` +
                `</div>` +
                (c.workKind !== '无' && c.workOrSchool?.path
                  ? `<div class="lj-cmodal-slot-line">` +
                      `<span class="lj-cmodal-slot-copy">${c.workKind === '学校' ? '🏫 学校' : '🏢 工作'}：${formatSlotDisplay(c.workOrSchool)}</span>` +
                      `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="overview-map-pick" data-char-idx="${idx}" data-slot="work">去地图换点 ↗</button>` +
                    `</div>`
                  : '') +
                (c.hangouts?.length
                  ? c.hangouts.map((h, hIdx) =>
                      `<div class="lj-cmodal-slot-line">` +
                        `<span class="lj-cmodal-slot-copy">☕ 常去${c.hangouts.length > 1 ? hIdx + 1 : ''}：${formatSlotDisplay(h)}</span>` +
                        `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="overview-map-pick" data-char-idx="${idx}" data-slot="hangout:${hIdx}">去地图换点 ↗</button>` +
                      `</div>`
                    ).join('')
                  : '') +
              `</article>`
            );
          }).join('') +
        `</div>`
      : `<div class="lj-cmodal-empty-box">` +
          `<strong>当前角色卡尚未写入常驻据点（住处／学校或工作／常去处）</strong>` +
          `<p>点击右下主按钮进入「AI 三步引导选址」，或使用上方「＋ 纯手动建角色」零 AI 直接去地图挑点写入。</p>` +
        `</div>`;

    const body =
      `<div class="lj-cmodal-overview-tools">` +
        `<button type="button" class="lj-cmodal-btn" data-anchor-action="jump-extra-books">📘 绑定额外参考世界书（已绑 ${modalState.extraLoadedBooks.length} / 共 ${extras.length} 本）</button>` +
        `<button type="button" class="lj-cmodal-btn is-soft" data-anchor-action="open-manual-create">＋ 纯手动建角色（零 AI 直选地图）</button>` +
      `</div>` +
      cardsHtml;

    const back = getBackNavigation();
    const foot =
      `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>` +
      `<button type="button" class="lj-cmodal-btn is-primary lj-cmodal-cta" data-anchor-action="enter-wizard">✦ 进入 AI 三步引导选址 →</button>`;

    return { body, foot };
  }

  function renderManualEditBodyAndFoot() {
    const d = modalState.manualDraft || {
      editingKey: '',
      name: '',
      aliasesText: '',
      workKind: '学校',
      home: { path: '', placeName: '', storyName: '', note: '' },
      work: { path: '', placeName: '', storyName: '', note: '' },
      hangout: { path: '', placeName: '', storyName: '', note: '' },
    };
    const slotDefs = [
      ['home', '🏠 住处（小生活带／住宅街区／站前）', d.home, '例：雪乃的海滨高层公寓', '例：离站步行六分钟的高层公寓'],
      ...(d.workKind !== '无'
        ? [['work', d.workKind === '学校' ? '🏫 学校（实名高校或虚构校名投影点）' : '🏢 工作地点', d.work, d.workKind === '学校' ? '故事内校名（例：总武高中）' : '故事内单位名', '例：高二就读／社团活动室']]
        : []),
      ['hangout', '☕ 常去处（书店／咖啡馆／公园／商场等）', d.hangout, '故事内称呼（选填）', '例：放学后顺路看书买红茶'],
    ];

    const slotCardsHtml = slotDefs.map(([slotKey, title, slotObj, storyPh, notePh]) => {
      const searchingThis = modalState.manualSearchSlot === slotKey;
      return (
        `<section class="lj-cmodal-card">` +
          `<div class="lj-cmodal-slot-card-head">` +
            `<div>` +
              `<strong>${esc(title)}</strong>` +
              `<div class="lj-cmodal-slot-bound">${slotObj?.path ? `已选实景路径：<b>${esc(slotObj.path)}</b>` : '<span class="lj-cmodal-muted">尚未选定地图点位，请点右侧去地图挑点或直接搜索</span>'}</div>` +
            `</div>` +
            `<div class="lj-cmodal-char-btns">` +
              `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="toggle-manual-search" data-slot="${slotKey}">${searchingThis ? '收起快搜' : '快搜地点'}</button>` +
              `<button type="button" class="lj-cmodal-btn is-soft" data-anchor-action="manual-map-pick" data-slot="${slotKey}">🗺 去地图／地区页挑点 ↗</button>` +
            `</div>` +
          `</div>` +
          (searchingThis
            ? `<div class="lj-cmodal-inline-search">` +
                `<input type="search" class="lj-cmodal-input" data-manual-place-search="${slotKey}" value="${esc(modalState.manualSearchQuery)}" placeholder="输入地点或街区名称直接检索（不含日文原名）…" aria-label="检索地图地点" />` +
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
        `<div class="lj-cmodal-three-col">` +
          `<label class="lj-cmodal-field"><span>角色标准全名（必填）</span><input type="text" class="lj-cmodal-input" data-manual-field="name" value="${esc(d.name)}" placeholder="例：雪之下雪乃" /></label>` +
          `<label class="lj-cmodal-field"><span>${tip('故事内常用简称（逗号分隔）', '填写后，聊天气泡或尾签无论写简称“雪乃”还是全名“雪之下雪乃”，都会自动合并为同一角色。')}</span><input type="text" class="lj-cmodal-input" data-manual-field="aliasesText" value="${esc(d.aliasesText)}" placeholder="例：雪乃, 雪之下" /></label>` +
          `<div class="lj-cmodal-field"><span>日常身份（切「无」自动收起学校/工作栏）</span>` +
            `<div class="lj-cmodal-seg">` +
              [['学校', '学校'], ['工作', '工作'], ['无', '无校/职']].map(([val, lbl]) =>
                `<button type="button" class="${d.workKind === val ? 'is-on' : ''}" data-anchor-action="set-manual-workkind" data-kind="${val}">${esc(lbl)}</button>`
              ).join('') +
            `</div>` +
          `</div>` +
        `</div>` +
      `</section>` +
      slotCardsHtml;

    const back = getBackNavigation();
    const foot =
      `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>` +
      `<button type="button" class="lj-cmodal-btn is-primary lj-cmodal-cta" data-anchor-action="save-manual-char" ${modalState.busy ? 'disabled' : ''}>✓ 保存此角色并写入主世界书</button>`;

    return { body, foot };
  }

  function filteredStep1Entries() {
    const q = modalState.wbQuery.trim().toLowerCase();
    const f = modalState.wbFilter;
    const filtered = modalState.wbEntries.filter(e => {
      if (e.disable && !modalState.selectedWorldKeys.has(e.entryKey) && !modalState.selectedCharKeys.has(e.entryKey)) {
        return false;
      }
      const aiTag = modalState.aiQuickTags.get(e.entryKey) || '';
      if (f === 'selected' && !modalState.selectedWorldKeys.has(e.entryKey) && !modalState.selectedCharKeys.has(e.entryKey)) return false;
      if (f === 'world' && !modalState.selectedWorldKeys.has(e.entryKey)) {
        const isWorldMatch = aiTag
          ? (aiTag === '世界观舞台' || aiTag === '地点与场景')
          : e.role === 'world';
        if (!isWorldMatch) return false;
      }
      if (f === 'character' && !modalState.selectedCharKeys.has(e.entryKey)) {
        const isCharMatch = aiTag
          ? (aiTag === '核心角色' || aiTag === '配角与关系')
          : e.role === 'character';
        if (!isCharMatch) return false;
      }
      if (f.startsWith('ai:')) {
        const wantTag = f.slice(3);
        if (aiTag !== wantTag) return false;
      }
      if (q) {
        const hay = `${e.title} ${e.bookName} ${(e.keys || []).join(' ')} ${aiTag}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sortMode = modalState.wbSortMode || 'default';
    if (sortMode === 'phonetic_asc') {
      return [...filtered].sort((a, b) => comparePhoneticHeadNames(a.title, b.title, 'asc'));
    }
    if (sortMode === 'phonetic_desc') {
      return [...filtered].sort((a, b) => comparePhoneticHeadNames(a.title, b.title, 'desc'));
    }
    if (sortMode === 'core_asc') {
      return [...filtered].sort((a, b) => comparePhoneticHeadNames(a.title, b.title, 'asc', { stripRoutePrefix: true }));
    }
    return filtered;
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

  function renderStep1EntryRowsHtml(entries) {
    if (!entries.length) {
      return `<div class="lj-cmodal-empty-inline">当前筛选下暂无世界书条目；可点上方「＋ 绑定额外参考世界书」或展开「＋ 手填补充背景」。</div>`;
    }
    const multiBooks = new Set(modalState.wbEntries.map(e => e.bookName)).size > 1;
    return entries.map(e => {
      const isWorld = modalState.selectedWorldKeys.has(e.entryKey);
      const isChar = modalState.selectedCharKeys.has(e.entryKey);
      const isLastRead = modalState.lastReadEntryKey === e.entryKey;
      const aiTag = modalState.aiQuickTags.get(e.entryKey) || '';
      const kw = e.keys?.length ? e.keys.slice(0, 4).join('、') : (e.constant ? '常驻蓝灯' : '无触发词');
      return (
        `<div class="lj-cmodal-entry-row${isChar ? ' is-char' : isWorld ? ' is-world' : ''}${isLastRead ? ' is-last-read' : ''}" data-entry-key="${esc(e.entryKey)}">` +
          `<div class="lj-cmodal-seg is-compact">` +
            `<button type="button" class="${isWorld ? 'is-on-world' : ''}" data-anchor-action="set-entry-role" data-entry-key="${esc(e.entryKey)}" data-role="world">世界观</button>` +
            `<button type="button" class="${isChar ? 'is-on' : ''}" data-anchor-action="set-entry-role" data-entry-key="${esc(e.entryKey)}" data-role="char">排角色</button>` +
            `<button type="button" class="${!isWorld && !isChar ? 'is-on-none' : ''}" data-anchor-action="set-entry-role" data-entry-key="${esc(e.entryKey)}" data-role="none">不选</button>` +
          `</div>` +
          `<div class="lj-cmodal-entry-main">` +
            `<div class="lj-cmodal-entry-title">` +
              `<i class="lj-cmodal-light" data-light="${esc(e.light)}"></i>` +
              `<strong>${esc(e.title)}</strong>` +
              (multiBooks ? `<span class="lj-cmodal-pill is-muted">${esc(e.bookName)}</span>` : '') +
              (aiTag ? `<span class="lj-cmodal-pill">${esc(aiTag)}</span>` : '') +
            `</div>` +
            `<div class="lj-cmodal-entry-sub">触发词：${esc(kw)} · 约 ${e.estTokens}t</div>` +
          `</div>` +
          `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="open-reader" data-entry-key="${esc(e.entryKey)}">看全文 ↗</button>` +
        `</div>`
      );
    }).join('');
  }

  function renderWizardStep1BodyAndFoot() {
    const s = currentSettings();
    const userInStory = s.castNarrativeIdentity === 'user_in_story';
    const extras = extraInventoryBooks();
    const visibleEntries = filteredStep1Entries();
    const hasCardBio = modalState.cards.some(c => Boolean(c.description || c.personality || c.scenario));
    const aiTagCounts = new Map();
    for (const tag of modalState.aiQuickTags.values()) {
      aiTagCounts.set(tag, (aiTagCounts.get(tag) || 0) + 1);
    }

    let selectedTokens = 0;
    for (const k of modalState.selectedWorldKeys) selectedTokens += modalState.wbByKey.get(k)?.estTokens || 0;
    for (const k of modalState.selectedCharKeys) selectedTokens += modalState.wbByKey.get(k)?.estTokens || 0;
    if (modalState.customSummaryText.trim()) selectedTokens += estimateEntryTokens(modalState.customSummaryText);

    const extraDrawerHtml = modalState.extraBooksDrawerOpen
      ? `<div class="lj-cmodal-extra-drawer">` +
          `<div class="lj-cmodal-extra-head">` +
            `<input type="search" class="lj-cmodal-input" data-extra-books-search value="${esc(modalState.extraBooksQuery)}" placeholder="搜索酒馆世界书名称（共 ${extras.length} 本可选，紧凑单行列表不堆长墙）…" aria-label="搜索额外世界书" />` +
            `<div class="lj-cmodal-seg is-compact">` +
              `<button type="button" class="${modalState.extraBooksFilter === 'all' ? 'is-on' : ''}" data-anchor-action="set-extra-filter" data-filter="all">全部 (${extras.length})</button>` +
              `<button type="button" class="${modalState.extraBooksFilter === 'checked' ? 'is-on' : ''}" data-anchor-action="set-extra-filter" data-filter="checked">已勾 (${modalState.extraLoadedBooks.length})</button>` +
            `</div>` +
            (modalState.extraLoadedBooks.length
              ? `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="clear-extra-books">清空已绑</button>`
              : '') +
          `</div>` +
          `<div class="lj-cmodal-extra-list">${renderExtraBooksChecklistRowsHtml()}</div>` +
        `</div>`
      : '';

    const filterChips = [
      ['all', `全部 (${modalState.wbEntries.filter(e => !e.disable).length})`],
      ['selected', `已勾选 (${modalState.selectedWorldKeys.size + modalState.selectedCharKeys.size})`],
      ['world', '世界观'],
      ['character', '角色人设'],
      ...[...aiTagCounts.entries()].map(([t, cnt]) => [`ai:${t}`, `✦ ${t} (${cnt})`]),
    ];

    const body =
      `<section class="lj-cmodal-card">` +
        `<div class="lj-cmodal-refbooks-bar">` +
          `<div class="lj-cmodal-refbooks-tags">` +
            `<span class="lj-cmodal-muted">当前参考世界书：</span>` +
            `<span class="lj-cmodal-pill is-ok">主书：${esc(modalState.primaryWorldbookLabel || '未绑定')}</span>` +
            modalState.extraLoadedBooks.map(b =>
              `<span class="lj-cmodal-pill">＋ ${esc(b)} <button type="button" class="lj-cmodal-pill-x" data-anchor-action="remove-extra-book" data-book="${esc(b)}" aria-label="移除${esc(b)}">×</button></span>`
            ).join('') +
          `</div>` +
          `<button type="button" class="lj-cmodal-btn is-soft" data-anchor-action="toggle-extra-books">` +
            `＋ 绑定额外参考世界书（${modalState.extraLoadedBooks.length}/${extras.length}） ${modalState.extraBooksDrawerOpen ? '▴' : '▾'}` +
          `</button>` +
        `</div>` +
        extraDrawerHtml +
      `</section>` +

      `<section class="lj-cmodal-card lj-cmodal-entries-card">` +
        `<div class="lj-cmodal-entries-toolbar">` +
          `<input type="search" class="lj-cmodal-input lj-cmodal-entry-search" data-wb-entry-search value="${esc(modalState.wbQuery)}" placeholder="搜条目名或触发词…" aria-label="搜索世界书条目" />` +
          `<select class="lj-cmodal-select is-mini" data-wb-sort-select aria-label="世界书条目排序">` +
            `<option value="default"${modalState.wbSortMode === 'default' ? ' selected' : ''}>原书默认顺序</option>` +
            `<option value="phonetic_asc"${modalState.wbSortMode === 'phonetic_asc' ? ' selected' : ''}>头字表音正序 (A→Z)</option>` +
            `<option value="phonetic_desc"${modalState.wbSortMode === 'phonetic_desc' ? ' selected' : ''}>头字表音倒序 (Z→A)</option>` +
            `<option value="core_asc"${modalState.wbSortMode === 'core_asc' ? ' selected' : ''}>跳前缀表音正序</option>` +
          `</select>` +
          `<button type="button" class="lj-cmodal-btn is-soft" data-anchor-action="ai-quick-classify" ${modalState.classifyingDir ? 'disabled' : ''}>` +
            `${modalState.classifyingDir ? esc(modalState.classifyProgressText || '✦ 正在速览目录…') : (modalState.aiQuickTags.size ? `✦ 已分类 ${modalState.aiQuickTags.size} 条` : '✦ 让 AI 速览目录生成分类快筛')}` +
          `</button>` +
          (modalState.aiQuickTags.size && !modalState.classifyingDir
            ? `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="ai-quick-classify-force" title="忽略本地分类缓存，让当前副接口重新生成全书目录分类">↻ 重新分类</button>`
            : '') +
          `<button type="button" class="lj-cmodal-btn" data-anchor-action="toggle-batch-menu">批量标记 ${modalState.batchMenuOpen ? '▴' : '▾'}</button>` +
          `<button type="button" class="lj-cmodal-btn" data-anchor-action="toggle-custom-summary">${modalState.customSummaryOpen || modalState.customSummaryText.trim() ? '✎ 补充背景' : '＋ 手填补充背景'}</button>` +
        `</div>` +

        `<div class="lj-cmodal-filter-row">` +
          `<div class="lj-cmodal-chip-strip">` +
            filterChips.map(([fid, flbl]) =>
              `<button type="button" class="lj-cmodal-filter-chip${modalState.wbFilter === fid ? ' is-on' : ''}" data-anchor-action="set-wb-filter" data-filter="${esc(fid)}">${esc(flbl)}</button>`
            ).join('') +
          `</div>` +
          `<div class="lj-cmodal-extra-checks">` +
            (hasCardBio
              ? `<label class="lj-cmodal-inline-check"><input type="checkbox" data-anchor-check="includeCardBio" ${modalState.includeCardBio ? 'checked' : ''} /><span>含角色卡本体描述</span></label>`
              : '') +
            (userInStory && modalState.personaInfo?.name
              ? `<label class="lj-cmodal-inline-check"><input type="checkbox" data-anchor-check="includePersona" ${modalState.includePersona ? 'checked' : ''} /><span>一并安排玩家（${esc(modalState.personaInfo.name)}）据点</span></label>`
              : '') +
          `</div>` +
        `</div>` +

        (modalState.batchMenuOpen
          ? `<div class="lj-cmodal-batch-bar">` +
              `<span>对当前筛选出的 ${visibleEntries.length} 条：</span>` +
              `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="batch-mark" data-role="char">全标为「排角色」</button>` +
              `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="batch-mark" data-role="world">全标为「世界观」</button>` +
              `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="batch-mark" data-role="none">清空当前列表勾选</button>` +
            `</div>`
          : '') +

        (modalState.customSummaryOpen
          ? `<div class="lj-cmodal-custom-box">` +
              `<textarea class="lj-cmodal-textarea" rows="3" data-anchor-textarea="customSummaryText" placeholder="没写世界书、或想额外补充角色关系／学校住处背景时可直接写在这里…">${esc(modalState.customSummaryText)}</textarea>` +
            `</div>`
          : '') +

        `<div class="lj-cmodal-entry-scroll">${renderStep1EntryRowsHtml(visibleEntries)}</div>` +
      `</section>`;

    const back = getBackNavigation();
    const foot =
      `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>` +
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
            `<button type="button" class="${!isWorld && !isChar ? 'is-on-none' : ''}" data-anchor-action="set-entry-role" data-entry-key="${esc(e.entryKey)}" data-role="none">不选</button>` +
          `</div>` +
        `</div>` +
      `</section>` +
      `<section class="lj-cmodal-card lj-cmodal-reader-content">${esc(e.content)}</section>`;

    const foot =
      `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>` +
      `<button type="button" class="lj-cmodal-btn is-primary" data-anchor-action="${back.action}">确认并返回原滚动位置</button>`;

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
        const pinDiff = Number(pinnedSet.has(b.id)) - Number(pinnedSet.has(a.id));
        if (pinDiff !== 0) return pinDiff;
        if (sortMode === 'phonetic_asc') return comparePhoneticHeadNames(a.name, b.name, 'asc');
        if (sortMode === 'phonetic_desc') return comparePhoneticHeadNames(a.name, b.name, 'desc');
        return 0;
      });
    if (!filtered.length) return `<div class="lj-cmodal-muted" style="grid-column:1/-1;padding:10px;text-align:center;">无匹配市区町村</div>`;
    return filtered.slice(0, 180).map(s => {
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
        body: renderStreamingPanelHtml('正在阅读所选设定，为每名角色分配「居住／学校或工作／休闲」三槽大生活带…'),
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
            `<strong>${tip('舞台投射模式', '「迁入／投射至当前地图舞台」可将综漫同城、架空校园、异世界或自设角色自然投射到当前所选地图区域并保留故事内原称呼；「严格原设地区」则仅匹配原设写明的真实日本城市，不在目录内时如实提示。')}</strong>` +
            `<div class="lj-cmodal-seg">` +
              `<button type="button" class="${projMode === 'project' ? 'is-on' : ''}" data-anchor-action="set-stage-projection" data-proj="project">迁入／投射至当前地图舞台（推荐）</button>` +
              `<button type="button" class="${projMode === 'strict' ? 'is-on' : ''}" data-anchor-action="set-stage-projection" data-proj="strict">严格按原设城市匹配</button>` +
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
                ? `<button type="button" class="lj-cmodal-btn is-soft" data-anchor-action="jump-main-scope-pick">🗺 跳去主面板地区页勾选行政区 ↗</button>`
                : '') +
            `</div>` +
          `</div>` +
          `<div class="lj-cmodal-scope-pills">` +
            (selectedScopes.length
              ? selectedScopes.map(sc =>
                  `<span class="lj-cmodal-pill is-ok">${esc(sc.fullLabel || sc.name)} <button type="button" class="lj-cmodal-pill-x" data-anchor-action="remove-scope" data-scope-id="${esc(sc.id)}">×</button></span>`
                ).join('')
              : `<span class="lj-cmodal-muted">暂未勾选行政区，请点右上方按钮从地区目录勾选</span>`) +
          `</div>` +
          (modalState.inlineScopeDrawerOpen
            ? `<div class="lj-cmodal-extra-drawer">` +
                `<div class="lj-cmodal-extra-head">` +
                  `<input type="search" class="lj-cmodal-input" data-inline-scope-search value="${esc(modalState.scopeQuery)}" placeholder="搜索都县或市区町村名称…" aria-label="搜索行政区" />` +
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
        `<button type="button" class="lj-cmodal-btn is-primary lj-cmodal-cta" data-anchor-action="run-step2-suggest" ${modalState.loadingAreas || !modalState.scopedAreas.length ? 'disabled' : ''}>` +
          `${modalState.loadingAreas ? '正在加载生活带…' : '✦ 让 AI 按角色分配三槽生活片区 →'}` +
        `</button>`;
      return { body, foot };
    }

    // step2Phase === 'slots'
    const allAreas = modalState.scopedAreas;
    const uniqueDrillKeys = new Set();
    for (const c of modalState.suggestedCharacters) {
      for (const k of c.homeAreaKeys || []) uniqueDrillKeys.add(k);
      if (c.workKind !== '无') for (const k of c.workAreaKeys || []) uniqueDrillKeys.add(k);
      for (const k of c.leisureAreaKeys || []) uniqueDrillKeys.add(k);
    }

    const renderSlotAreaRow = (c, cIdx, slotField, slotTitle) => {
      const pickedKeys = Array.isArray(c[slotField]) ? c[slotField] : [];
      const recReasonByKey = new Map((c.recommendations || []).map(r => [r.areaKey, r.reason]));
      return (
        `<div class="lj-cmodal-area-slot-row">` +
          `<span class="lj-cmodal-area-slot-label">${esc(slotTitle)}</span>` +
          `<div class="lj-cmodal-area-slot-chips">` +
            pickedKeys.map(ak => {
              const area = modalState.scopedAreaByKey.get(ak);
              const label = area?.label || ak;
              const reason = recReasonByKey.get(ak) || area?.summary || '';
              return (
                `<span class="lj-cmodal-pill is-ok" title="${esc(reason)}">` +
                  `${esc(label)}${reason ? ` <small>· ${esc(reason.slice(0, 14))}</small>` : ''}` +
                  `<button type="button" class="lj-cmodal-pill-x" data-anchor-action="remove-char-area" data-char-idx="${cIdx}" data-slot-field="${slotField}" data-area-key="${esc(ak)}">×</button>` +
                `</span>`
              );
            }).join('') +
            `<select class="lj-cmodal-select is-mini" data-add-char-area="${cIdx}:${slotField}" aria-label="添加${esc(slotTitle)}">` +
              `<option value="">＋ 换／添片区…</option>` +
              allAreas.filter(a => !pickedKeys.includes(a.areaKey)).map(a =>
                `<option value="${esc(a.areaKey)}">${esc(a.label)}${a.summary ? `（${esc(a.summary.slice(0, 18))}）` : ''}</option>`
              ).join('') +
            `</select>` +
          `</div>` +
        `</div>`
      );
    };

    const charCards = modalState.suggestedCharacters.map((c, cIdx) =>
      `<article class="lj-cmodal-card" data-step2-char="${cIdx}">` +
        `<div class="lj-cmodal-char-head">` +
          `<div class="lj-cmodal-char-title">` +
            `<strong>${esc(c.name)}</strong>` +
            `<input type="text" class="lj-cmodal-input is-inline-alias" data-step2-alias="${cIdx}" value="${esc(c.aliasesText || '')}" placeholder="简称（例：雪乃）" aria-label="${esc(c.name)}常用简称" />` +
          `</div>` +
          `<div class="lj-cmodal-seg is-compact">` +
            [['学校', '学校'], ['工作', '工作'], ['无', '无校/职']].map(([k, lbl]) =>
              `<button type="button" class="${c.workKind === k ? 'is-on' : ''}" data-anchor-action="set-step2-workkind" data-char-idx="${cIdx}" data-kind="${k}">${esc(lbl)}</button>`
            ).join('') +
          `</div>` +
        `</div>` +
        (c.profile ? `<div class="lj-cmodal-entry-sub">${esc(c.profile)}</div>` : '') +
        renderSlotAreaRow(c, cIdx, 'homeAreaKeys', '🏠 居住片区') +
        (c.workKind !== '无'
          ? renderSlotAreaRow(c, cIdx, 'workAreaKeys', c.workKind === '学校' ? '🏫 学校片区' : '🏢 工作片区')
          : '') +
        renderSlotAreaRow(c, cIdx, 'leisureAreaKeys', '☕ 休闲片区') +
        `<input type="text" class="lj-cmodal-input is-compact" data-step2-char-pref="${cIdx}" value="${esc(c.prefText || '')}" placeholder="该角色单人微调要求（选填，例：学校故事名叫总武高中，常去安静书店）…" />` +
      `</article>`
    ).join('');

    const body =
      renderAiTraceBarHtml(2, { retryAction: 'run-step2-suggest', retryLabel: '↻ 重新生成三槽片区' }) +
      `<div class="lj-cmodal-overview-tools">` +
        `<span class="lj-cmodal-muted">可随时增删每名角色各槽位的大生活带，切「无校/职」会自动收起中间槽位。</span>` +
        (typeof beginScopePick === 'function'
          ? `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="jump-main-scope-pick">＋ 去地区页增选其他行政区 ↗</button>`
          : '') +
      `</div>` +
      charCards;

    let drillDirTokens = 0;
    for (const ak of uniqueDrillKeys) {
      const area = modalState.scopedAreaByKey.get(ak);
      const pts = Math.max(8, Math.min(180, Number(area?.childCount) || 28));
      drillDirTokens += Math.round(pts * 18 + 90);
    }
    let dossierTokens = 650;
    for (const k of modalState.selectedWorldKeys) dossierTokens += Math.min(700, modalState.wbByKey.get(k)?.estTokens || 0);
    for (const k of modalState.selectedCharKeys) dossierTokens += Math.min(950, modalState.wbByKey.get(k)?.estTokens || 0);
    const estStep3SendTokens = Math.min(22000, drillDirTokens) + dossierTokens;

    const foot =
      `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>` +
      `<div class="lj-cmodal-foot-right">` +
        `<span class="lj-cmodal-muted">下钻 ${uniqueDrillKeys.size} 个片区 · 预计发送约 ${formatTokens(estStep3SendTokens)}（已排除街角零碎小店）</span>` +
        `<button type="button" class="lj-cmodal-btn is-primary lj-cmodal-cta" data-anchor-action="run-step3-propose" ${!uniqueDrillKeys.size ? 'disabled' : ''}>✦ 下钻这些片区，生成具体候选据点 →</button>` +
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
      pushSlot(m.name, 'work', m.workKind === '学校' ? '学校' : '单位', m.workOrSchool);
      pushSlot(m.name, 'home', '住处', m.home);
      if (m.hangouts?.[0]) pushSlot(m.name, 'hangout', '常去处', m.hangouts[0]);
    }
    for (const c of modalState.draftCharacters) {
      pushSlot(c.name, 'work', c.workKind === '学校' ? '学校' : '单位', c.workOrSchool);
      pushSlot(c.name, 'home', '住处', c.home);
      if (c.hangouts?.[0]) pushSlot(c.name, 'hangout', '常去处', c.hangouts[0]);
    }
    return out.slice(0, 8);
  }

  function renderWizardStep3BodyAndFoot() {
    const back = getBackNavigation();
    if (modalState.step3Streaming) {
      return {
        body: renderStreamingPanelHtml('正在下钻所选片区目录，为每名角色挑选「住处／学校或工作／常去处」具体候选点…'),
        foot: `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>`,
      };
    }

    const cardsHtml = modalState.batchCandidates.map((cand, cIdx) => {
      const homeSel = cand.homeCandidates?.[cand.selectedHomeIdx ?? 0] || null;
      const workSel = cand.workKind === '无' ? null : (cand.workCandidates?.[cand.selectedWorkIdx ?? 0] || null);
      const hangIdxs = Array.isArray(cand.selectedHangoutIndices) ? cand.selectedHangoutIndices : [0];
      const primaryHangIdx = hangIdxs[0] ?? 0;
      const hangSel = cand.hangoutCandidates?.[primaryHangIdx] || null;
      const reuseOptions = collectPeerReuseTargets(cand.name);
      const aliasStr = Array.isArray(cand.aliases) ? cand.aliases.join(', ') : String(cand.aliases || '');

      return (
        `<article class="lj-cmodal-card" data-step3-char="${cIdx}">` +
          `<div class="lj-cmodal-char-head">` +
            `<div class="lj-cmodal-char-title">` +
              `<strong>${esc(cand.name)}</strong>` +
              `<input type="text" class="lj-cmodal-input is-inline-alias" data-step3-alias="${cIdx}" value="${esc(aliasStr)}" placeholder="故事常用简称（例：雪乃）" aria-label="${esc(cand.name)}常用简称" />` +
            `</div>` +
            `<div class="lj-cmodal-seg is-compact">` +
              [['学校', '学校'], ['工作', '工作'], ['无', '无校/职']].map(([k, lbl]) =>
                `<button type="button" class="${cand.workKind === k ? 'is-on' : ''}" data-anchor-action="set-step3-workkind" data-char-idx="${cIdx}" data-kind="${k}">${esc(lbl)}</button>`
              ).join('') +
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

          // Slot 1: Home
          `<div class="lj-cmodal-cand-block">` +
            `<div class="lj-cmodal-cand-head">` +
              `<strong>🏠 住处候选</strong>` +
              `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="step3-map-pick" data-char-idx="${cIdx}" data-slot="home">🗺 去地图／地区页挑 ↗</button>` +
            `</div>` +
            `<div class="lj-cmodal-cand-chips">` +
              (cand.homeCandidates || []).map((hc, hIdx) =>
                `<button type="button" class="lj-cmodal-cand-chip${(cand.selectedHomeIdx ?? 0) === hIdx ? ' is-on' : ''}" data-anchor-action="pick-step3-cand" data-char-idx="${cIdx}" data-slot="home" data-cand-idx="${hIdx}">` +
                  `<strong>${(cand.selectedHomeIdx ?? 0) === hIdx ? '● ' : '○ '}${esc(hc.placeName || hc.path)}</strong>` +
                  `<small>${esc(hc.path)}${hc.note ? ` · ${esc(hc.note)}` : ''}</small>` +
                `</button>`
              ).join('') +
            `</div>` +
            (homeSel
              ? `<div class="lj-cmodal-two-col">` +
                  `<input type="text" class="lj-cmodal-input is-compact" data-step3-slot-edit="${cIdx}:home:storyName" value="${esc(homeSel.storyName || '')}" placeholder="住处故事内称呼（选填）" />` +
                  `<input type="text" class="lj-cmodal-input is-compact" data-step3-slot-edit="${cIdx}:home:note" value="${esc(homeSel.note || '')}" placeholder="居住形态备注" />` +
                `</div>`
              : '') +
          `</div>` +

          // Slot 2: School / Work (auto-collapsed when '无')
          (cand.workKind !== '无'
            ? `<div class="lj-cmodal-cand-block">` +
                `<div class="lj-cmodal-cand-head">` +
                  `<strong>${cand.workKind === '学校' ? '🏫 学校候选' : '🏢 工作候选'}</strong>` +
                  `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="step3-map-pick" data-char-idx="${cIdx}" data-slot="work">🗺 去地图／地区页挑 ↗</button>` +
                `</div>` +
                `<div class="lj-cmodal-cand-chips">` +
                  (cand.workCandidates || []).map((wc, wIdx) =>
                    `<button type="button" class="lj-cmodal-cand-chip${(cand.selectedWorkIdx ?? 0) === wIdx ? ' is-on' : ''}" data-anchor-action="pick-step3-cand" data-char-idx="${cIdx}" data-slot="work" data-cand-idx="${wIdx}">` +
                      `<strong>${(cand.selectedWorkIdx ?? 0) === wIdx ? '● ' : '○ '}${esc(wc.storyName ? `${wc.storyName} → ${wc.placeName || wc.path}` : (wc.placeName || wc.path))}</strong>` +
                      `<small>${esc(wc.path)}${wc.note ? ` · ${esc(wc.note)}` : ''}</small>` +
                    `</button>`
                  ).join('') +
                `</div>` +
                (workSel
                  ? `<div class="lj-cmodal-two-col">` +
                      `<input type="text" class="lj-cmodal-input is-compact" data-step3-slot-edit="${cIdx}:work:storyName" value="${esc(workSel.storyName || '')}" placeholder="故事内校名／单位名（例：总武高中）" />` +
                      `<input type="text" class="lj-cmodal-input is-compact" data-step3-slot-edit="${cIdx}:work:note" value="${esc(workSel.note || '')}" placeholder="身份或单位备注" />` +
                    `</div>`
                  : '') +
              `</div>`
            : '') +

          // Slot 3: Hangouts (1~2)
          `<div class="lj-cmodal-cand-block">` +
            `<div class="lj-cmodal-cand-head">` +
              `<strong>☕ 常去处候选（可勾 1～2 处）</strong>` +
              `<button type="button" class="lj-cmodal-btn is-mini" data-anchor-action="step3-map-pick" data-char-idx="${cIdx}" data-slot="hangout">🗺 去地图／地区页挑 ↗</button>` +
            `</div>` +
            `<div class="lj-cmodal-cand-chips">` +
              (cand.hangoutCandidates || []).map((gc, gIdx) => {
                const on = hangIdxs.includes(gIdx);
                return (
                  `<button type="button" class="lj-cmodal-cand-chip${on ? ' is-on' : ''}" data-anchor-action="pick-step3-cand" data-char-idx="${cIdx}" data-slot="hangout" data-cand-idx="${gIdx}">` +
                    `<strong>${on ? '☑ ' : '☐ '}${esc(gc.placeName || gc.path)}</strong>` +
                    `<small>${esc(gc.path)}${gc.note ? ` · ${esc(gc.note)}` : ''}</small>` +
                  `</button>`
                );
              }).join('') +
            `</div>` +
            (hangSel
              ? `<div class="lj-cmodal-two-col">` +
                  `<input type="text" class="lj-cmodal-input is-compact" data-step3-slot-edit="${cIdx}:hangout:storyName" value="${esc(hangSel.storyName || '')}" placeholder="首要常去处故事称呼（选填）" />` +
                  `<input type="text" class="lj-cmodal-input is-compact" data-step3-slot-edit="${cIdx}:hangout:note" value="${esc(hangSel.note || '')}" placeholder="日常休闲习惯备注" />` +
                `</div>`
              : '') +
          `</div>` +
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

    const statsNote = modalState.batchDirectoryStats
      ? `本次下钻 ${modalState.batchDirectoryStats.areaCount} 片区 · ${modalState.batchDirectoryStats.subzoneCount} 街区（单次目录约 ${formatTokens(modalState.batchDirectoryStats.estTokens)}）`
      : '';

    const foot =
      `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>` +
      `<div class="lj-cmodal-foot-right">` +
        (statsNote ? `<span class="lj-cmodal-muted">${esc(statsNote)}</span>` : '') +
        `<button type="button" class="lj-cmodal-btn is-primary lj-cmodal-cta" data-anchor-action="commit-step3-anchors" ${modalState.busy || !modalState.batchCandidates.length ? 'disabled' : ''}>✓ 确认写入当前卡主世界书（${modalState.batchCandidates.length} 人）</button>` +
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
            (c.workKind !== '无' && c.workOrSchool ? `<div class="lj-cmodal-slot-copy">${c.workKind === '学校' ? '🏫' : '🏢'} ${formatSlotDisplay(c.workOrSchool)}</div>` : '') +
            (c.hangouts || []).map(h => `<div class="lj-cmodal-slot-copy">☕ ${formatSlotDisplay(h)}</div>`).join('') +
          `</article>`
        ).join('') +
      `</div>` +
      (rec.contentText
        ? `<details class="lj-cmodal-raw-preview"><summary>查看写入世界书的实际条目全文</summary><pre>${esc(rec.contentText)}</pre></details>`
        : '');

    const back = getBackNavigation();
    const foot =
      `<button type="button" class="lj-cmodal-btn is-back" data-anchor-action="${back.action}">${esc(back.label)}</button>` +
      `<button type="button" class="lj-cmodal-btn is-primary lj-cmodal-cta" data-anchor-action="go-overview">完成，查看已生效角色据点总览</button>`;

    return { body, foot };
  }

  return {
    renderOverviewBodyAndFoot, renderManualEditBodyAndFoot, renderWizardStep1BodyAndFoot,
    renderReaderBodyAndFoot, renderWizardStep2BodyAndFoot, renderWizardStep3BodyAndFoot,
    renderReceiptBodyAndFoot, filteredStep1Entries, renderExtraBooksChecklistRowsHtml,
    renderStep1EntryRowsHtml, renderInlineScopesChecklistHtml, collectPeerReuseTargets,
  };
}
