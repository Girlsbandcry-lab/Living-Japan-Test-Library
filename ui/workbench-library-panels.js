import { withPreservedScrollAndFocus, esc, flashFeedback } from './workbench-shell.js';
import { copyPickedEntriesToDraft } from '../src/workbench-picker.js';
import { splitMultiValues, cleanProseBody } from '../src/workbench-protocol.js';

import { spatialLayer, workbenchSpatialTree, workbenchTypeChoices } from '../src/workbench-spatial-categories.js';
import { openWorkbenchTypePicker } from './workbench-place-type.js';

export function createWorkbenchLibraryPanels({
  panel, currentDraft, sourcePicker, state, renderChrome, markDirty, notify, renderActiveSector, bridge,
}) {
  // ===========================================================================
  // Sector 2: 📦 挑拣目录 (4-Channel Read-Only Picker)
  // ===========================================================================
  function subjectPreview(subject) {
    const count=subject.members.reduce((n,row)=>n+row.body.length,0);
    return '<span class="wb-badge">'+esc(subject.region || subject.ch)+'</span><h3>'+esc(subject.title)+'</h3>'+
      '<div class="wb-help">'+esc(subject.branch)+' · '+subject.slices.length+' 个切片 · '+count+' 字</div>'+
      (subject.base?.body ? '<p style="white-space:pre-wrap">'+esc(subject.base.body)+'</p>' : '')+
      subject.slices.map(({name,entry})=>'<details><summary>'+esc(name)+(entry.spatial?.metadata?.defaultEnabled===false || entry.environment?.metadata?.defaultEnabled===false?'（默认关闭）':'')+'</summary>'+
        '<span class="wb-help">'+esc(entry.cond)+'</span><p style="white-space:pre-wrap">'+esc(entry.body)+'</p></details>').join('');
  }
  let pickerRenderSeq = 0;
  async function renderPickerPanel() {
    const seq = ++pickerRenderSeq;
    const host = panel('picker');
    const draft = currentDraft();
    const packs = await sourcePicker.listPacks(state.pickerCategory);
    if (seq !== pickerRenderSeq || state.activeSector !== 'picker' || currentDraft() !== draft) return;

    state.pickerPacks = packs;
    if (!packs.some(p => p.id === state.pickerSelectedPackId)) {
      state.pickerSelectedPackId = packs[0]?.id || '';
    }
    const activePack = packs.find(p => p.id === state.pickerSelectedPackId) || null;
    let result = {entries:[],page:1,pages:1,total:0}, loadError = '';
    if (activePack) {
      try {
        result = await sourcePicker.readPage(activePack.id,{query:state.pickerSearch,adminId:state.pickerDistrict,page:state.pickerPage});
      } catch (error) {
        loadError = error.message;
      }
    }
    if (seq !== pickerRenderSeq || state.activeSector !== 'picker' || currentDraft() !== draft) return;
    state.pickerPage = result.page;
    const visibleEntries = result.entries;
    state.pickerEntries = visibleEntries;

    if (!state.pickerPreviewEntry || !visibleEntries.some(e => e.id === state.pickerPreviewEntry.id)) {
      state.pickerPreviewEntry = visibleEntries[0] || null;
    }
    const prev = state.pickerPreviewEntry;
    const targetContainer = draft?.places?.find(p => p.id === state.selectedContainerId && p.hasSubMap) || null;

    const districts = activePack?.districts || [];
    const roots = [
      ['official-mat', '① 官方通用词条库'],
      ['region-poi', '② 精修地点与已下载地区包'],
      ['author-work', '③ 已装他人作品包'],
      ['personal-save', '④ 我的个人存档'],
    ];

    withPreservedScrollAndFocus(host, () => {
      host.innerHTML = `
      <div class="wb-pkg-roots" role="tablist" aria-label="挑拣目录四路来源">
        ${roots.map(([cat, label]) => `
          <button type="button" role="tab" class="wb-pkg-root-btn" data-pk-cat="${cat}" aria-selected="${state.pickerCategory === cat}">
            <span class="wb-pkg-dot"></span><span>${label}</span>
          </button>
        `).join('')}
      </div>

      <div class="wb-picker-grid">
        <!-- 左列：资料包清单 -->
        <div class="wb-picker-col" style="background:var(--wb-surface-alt);">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <span class="wb-label" style="margin:0;">选择来源资料包</span>
            <span class="wb-help">${packs.length} 个包可读</span>
          </div>
          <div class="wb-scroll" style="flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:7px;padding-right:2px;">
            ${packs.length ? packs.map(p => {
              const pickedInPack = [...state.pickedMap.values()].filter(x => x.sourcePackId === p.id).length;
              return `
                <button type="button" class="wb-pack-item ${p.id === state.pickerSelectedPackId ? 'is-active' : ''}" data-pk-select="${esc(p.id)}">
                  <div style="font-size:14px;font-weight:700;color:var(--wb-ink);overflow-wrap:anywhere;">${esc(p.title)}</div>
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;width:100%;">
                    <span class="wb-help">${esc(p.badge)}</span>
                    ${pickedInPack ? `<span class="wb-badge">已勾 ${pickedInPack}</span>` : ''}
                  </div>
                </button>
              `;
            }).join('') : `<div class="wb-card wb-help" style="text-align:center;">此通道当前暂无已安装的外部包。</div>`}
          </div>
        </div>

        <!-- 中列：包内单条列表与一键清空搜索 -->
        <div class="wb-picker-col" style="background:var(--wb-panel);">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <strong style="font-size:14.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(activePack?.title || '条目列表')}</strong>
            <div style="display:flex;gap:5px;flex:none;">
              <button type="button" class="wb-btn" data-pk-act="select-visible" style="min-height:28px;padding:2px 8px;">全选本页</button>
              <button type="button" class="wb-btn" data-pk-act="clear-pack" data-clear-ready="${[...state.pickedMap.values()].some(x=>x.sourcePackId === activePack?.id)}" style="min-height:28px;padding:2px 8px;">清空本包</button>
            </div>
          </div>

          <div class="wb-search-wrap" style="flex:none;">
            <input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" type="text" data-pk-el="search" value="${esc(state.pickerSearch)}" placeholder="搜索本包条目名称、简介或正文关键词…" />
            ${state.pickerSearch ? `<button type="button" class="wb-search-clear" data-clear-ready="true" data-pk-act="clear-search" aria-label="清空搜索" title="一键清空搜索">✕</button>` : ''}
          </div>

          ${districts.length ? `<label class="wb-picker-scope">行政区 <select data-pk-el="district"><option value="">全部行政区</option>${districts.map(row=>`<option value="${esc(row.id)}" ${state.pickerDistrict===row.id?'selected':''}>${esc(row.name)}</option>`).join('')}</select></label>` : ''}
          ${result.pages>1 ? `<nav class="wb-picker-pages" aria-label="挑拣列表翻页"><button class="wb-btn" data-pk-page="${result.page-1}" ${result.page===1?'disabled':''}>上一页</button><span>${result.page} / ${result.pages} · ${result.total} 项</span><button class="wb-btn" data-pk-page="${result.page+1}" ${result.page===result.pages?'disabled':''}>下一页</button></nav>` : ''}
          <div class="wb-scroll" data-pk-el="entryList" style="flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:7px;padding-right:2px;">
            ${visibleEntries.length ? visibleEntries.map(e => {
              const checked = state.pickedMap.has(e.id);
              const isPrev = prev?.id === e.id;
              return `
                <div class="wb-entry-row ${isPrev ? 'is-previewing' : ''}" data-pk-row="${esc(e.id)}">
                  <input type="checkbox" data-pk-chk="${esc(e.id)}" ${checked ? 'checked' : ''} aria-label="勾选 ${esc(e.title)}" />
                  <div class="wb-entry-main">
                    <div class="wb-entry-title">${esc(e.title)}</div>
                    <div class="wb-entry-sub">${esc(e.kind)}${e.cond ? ` · ${esc(e.cond)}` : ''}</div>
                  </div>
                </div>
              `;
            }).join('') : `<div class="wb-help" style="padding:20px;text-align:center;">${loadError ? esc(loadError) : '未找到匹配条目'}</div>`}
          </div>
        </div>

        <!-- 右列：全文预览与拷入工程 -->
        <div class="wb-picker-col" style="background:var(--wb-paper);justify-content:space-between;">
          <div class="wb-scroll" style="flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:10px;padding-right:2px;">
            <div class="wb-card">
              ${prev?.itemType==='material-subject' ? subjectPreview(prev) : prev?.itemType==='material-directory' ? '<h3>'+esc(prev.title)+'</h3><div class="wb-help">'+esc(prev.branch || prev.summary)+' · 空分类</div>' : prev ? `
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <span class="wb-badge">${esc(prev.kind)}</span>
                  <span class="wb-stat-green">常驻正文 ${(prev.body || '').length} 字${prev.exclusiveEntries?.length ? ` · 专属词条 ${prev.exclusiveEntries.length} 条` : ''}</span>
                </div>
                <h3 style="margin:8px 0 4px;font-size:16px;font-weight:700;">${esc(prev.title)}${prev.origName ? ` <span class="wb-help">（原名：${esc(prev.origName)}）</span>` : ''}</h3>
                ${prev.summary ? `<div class="wb-help" style="margin-bottom:8px;">简介：${esc(prev.summary)}</div>` : ''}
                <div style="padding-top:8px;border-top:1px solid var(--wb-line);font-size:14.5px;line-height:1.74;white-space:pre-wrap;">${esc(prev.body || '（此条仅含空间信息与简介，拷入后可补充常驻正文）')}</div>
              ` : `<div class="wb-help">点击中列任意条目即可在此预览完整原文。</div>`}
            </div>

            <div class="wb-card" style="padding:11px;">
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
                <span class="wb-label" style="margin:0;">跨包已勾选清单</span>
                <span class="wb-badge">已选 ${state.pickedMap.size} 条</span>
              </div>
              <div class="wb-scroll" style="max-height:135px;overflow-y:auto;display:flex;flex-direction:column;gap:5px;">
                ${state.pickedMap.size ? [...state.pickedMap.values()].map(item => `
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 8px;border-radius:4px;border:1px solid var(--wb-line);background:var(--wb-editor-bg);font-size:13px;">
                    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">✓ [${esc(item.kind)}] ${esc(item.title)}</span>
                    <button type="button" class="wb-btn" data-clear-ready="true" data-pk-rm="${esc(item.id)}" style="min-height:24px;padding:0 6px;font-size:13px;">移除</button>
                  </div>
                `).join('') : `<div class="wb-help">尚未勾选条目</div>`}
              </div>
            </div>
          </div>

          <div class="wb-card" style="padding:12px;flex:none;display:flex;flex-direction:column;gap:8px;">
            <div class="wb-help">
              拷入后成为独立副本（自动换发 <code>@work</code> 正式号，不伤原库与个人存档），地点默认挂入 <b>${esc(targetContainer ? targetContainer.name : '工程顶层')}</b> 并自动写入来源致谢。
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <button type="button" class="wb-return-btn" data-wb-act="return-map">◂ 返回画布</button>
              <button type="button" class="wb-btn wb-btn-primary ${state.pickedMap.size ? 'is-next-cue' : ''}" data-pk-act="confirm-copy" ${state.pickedMap.size ? '' : 'disabled'}>拷入所选 ${state.pickedMap.size} 条至工程 ➔</button>
            </div>
          </div>
        </div>
      </div>
    `;

      bindPickerEvents(host);
    });
  }

  function bindPickerEvents(host) {
    host.querySelectorAll('[data-pk-page]').forEach(button => button.addEventListener('click', () => {
      state.pickerPage = Number(button.dataset.pkPage);
      void renderPickerPanel();
    }));
    host.querySelector('[data-pk-el="district"]')?.addEventListener('change', event => {
      state.pickerDistrict = event.target.value;
      state.pickerPage = 1;
      void renderPickerPanel();
    });
    host.querySelectorAll('[data-pk-cat]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.pickerCategory = btn.dataset.pkCat;
        state.pickerSelectedPackId = '';
        state.pickerDistrict = ''; state.pickerPage = 1;
        state.pickerSearch = '';
        void renderPickerPanel();
      });
    });

    host.querySelectorAll('[data-pk-select]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.pickerSelectedPackId = btn.dataset.pkSelect;
        state.pickerDistrict = ''; state.pickerPage = 1;
        state.pickerPreviewEntry = null;
        void renderPickerPanel();
      });
    });

    const searchInp = host.querySelector('[data-pk-el="search"]');
    let searchTimer = null;
    const commitPickerSearch = () => {
      state.pickerPage = 1;
      state.pickerSearch = searchInp.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { void renderPickerPanel(); }, 180);
    };
    searchInp?.addEventListener('input', e => {
      if (e.isComposing) return;
      commitPickerSearch();
    });
    searchInp?.addEventListener('compositionend', commitPickerSearch);
    searchInp?.addEventListener('keydown', e => {
      if (e.key === 'Escape' && state.pickerSearch) {
        e.stopPropagation();
        state.pickerSearch = '';
        void renderPickerPanel();
      }
    });
    host.querySelector('[data-pk-act="clear-search"]')?.addEventListener('click', () => {
      state.pickerSearch = '';
      void renderPickerPanel();
    });

    host.querySelectorAll('[data-pk-row]').forEach(row => {
      row.addEventListener('click', e => {
        if (e.target.matches('input[type="checkbox"]')) return;
        const hit = state.pickerEntries.find(x => x.id === row.dataset.pkRow);
        if (hit) {
          state.pickerPreviewEntry = hit;
          void renderPickerPanel();
        }
      });
    });

    host.querySelectorAll('[data-pk-chk]').forEach(chk => {
      chk.addEventListener('change', () => {
        const hit = state.pickerEntries.find(x => x.id === chk.dataset.pkChk);
        if (!hit) return;
        if (chk.checked) state.pickedMap.set(hit.id, hit);
        else state.pickedMap.delete(hit.id);
        state.pickerPreviewEntry = hit;
        renderChrome();
        void renderPickerPanel();
      });
    });

    host.querySelector('[data-pk-act="select-visible"]')?.addEventListener('click', () => {
      for (const e of state.pickerEntries) state.pickedMap.set(e.id, e);
      renderChrome();
      void renderPickerPanel();
    });

    host.querySelector('[data-pk-act="clear-pack"]')?.addEventListener('click', () => {
      for (const [k, v] of state.pickedMap.entries()) {
        if (v.sourcePackId === state.pickerSelectedPackId) state.pickedMap.delete(k);
      }
      renderChrome();
      void renderPickerPanel();
    });

    host.querySelectorAll('[data-pk-rm]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.pickedMap.delete(btn.dataset.pkRm);
        renderChrome();
        void renderPickerPanel();
      });
    });

    host.querySelector('[data-pk-act="confirm-copy"]')?.addEventListener('click', () => {
      const draft = currentDraft();
      const entries = [...state.pickedMap.values()];
      if (!entries.length || !draft) return;
      const targetParentId = draft.places.some(p => p.id === state.selectedContainerId && p.hasSubMap)
        ? state.selectedContainerId
        : null;
      const { copiedPlaceIds, copiedMaterialIds, copiedCategoryIds=[] } = copyPickedEntriesToDraft(draft, entries, {targetParentId,sourceCategories:bridge.session?.engine?.data.materialLibrary?.categories});
      state.pickedMap.clear();
      markDirty();

      if (copiedPlaceIds.length) state.selectedNodeId = copiedPlaceIds[copiedPlaceIds.length - 1];
      if (!copiedPlaceIds.length && (copiedMaterialIds.length || copiedCategoryIds.length)) {
        state.selectedMaterialId=copiedMaterialIds[0] || copiedCategoryIds[0];
        state.matChannel='ALL';state.matSearch='';
      }

      if (state.jumpedFromAiGuide) {
        state.jumpedFromAiGuide = false;
        state.activeSector = 'ai';
        state.aiSubMode = 'workspace';
        notify(`已拷入 ${entries.length} 条独立副本并登记致谢，已带回 AI 参谋继续`);
      } else {
        state.activeSector = copiedPlaceIds.length ? 'map' : 'materials';
        notify(`已拷入 ${entries.length} 条独立副本（地点 ${copiedPlaceIds.length} · 词条 ${copiedMaterialIds.length}${copiedCategoryIds.length?' · 空分类 '+copiedCategoryIds.length:''}）`);
      }
      renderActiveSector();
    });
  }

  // ===========================================================================
  // Sector 4: 📄 通用词条 (4-Channel Filter + Search + Prose & Venue Editor)
  // ===========================================================================
  function renderMaterialsPanel() {
    const host = panel('materials');
    const draft = currentDraft();
    if (!draft) return;
    draft.workbenchMaterials ||= [];

    const q = state.matSearch.trim().toLowerCase();
    const filtered = draft.workbenchMaterials.filter(m => {
      const chOk = state.matChannel === 'ALL' || (m.ch || 'TN') === state.matChannel;
      const qOk = !q
        || String(m.title || '').toLowerCase().includes(q)
        || String(m.branch || '').toLowerCase().includes(q)
        || String(m.body || '').toLowerCase().includes(q);
      return chOk && qOk;
    });

    const used = draft.workbenchCategories?.length ? new Set(workbenchSpatialTree(draft,bridge).materialIds.values()) : new Set();
    for (const m of draft.workbenchMaterials) if (m.categoryId) used.add(m.categoryId);
    const empty = (draft.workbenchCategories || []).filter(row=>!used.has(row.id) &&
      (state.matChannel==='ALL' || row.layer===state.matChannel) && (!q || row.name.toLowerCase().includes(q)));
    const emptySelection=empty.find(row=>row.id===state.selectedMaterialId) || (!filtered.length && empty[0]);
    const editableEmpty=emptySelection && (spatialLayer(emptySelection.layer) || emptySelection.environmentKind==='subject');
    const curMat = !emptySelection && (filtered.find(m => m.id === state.selectedMaterialId) || filtered[0]);
    if (curMat) state.selectedMaterialId = curMat.id;

    const channels = [
      ['ALL', '全部'],
      ['TN', 'TN气候'],
      ['IN', 'IN场馆'],
      ['EX', 'EX街区'],
      ['EV', 'EV节庆'],
    ];

    withPreservedScrollAndFocus(host, () => {
      host.innerHTML = `
      <div class="wb-materials-layout">
        <aside class="wb-materials-side">
          <div style="padding:12px;border-bottom:1px solid var(--wb-line);background:var(--wb-panel);display:flex;flex-direction:column;gap:8px;">
            <div style="display:flex;align-items:center;justify-content:space-between;">
              <strong style="font-size:15px;">本包独立通用词条</strong>
              <button type="button" class="wb-btn wb-btn-primary" data-mat-act="create" style="min-height:29px;padding:3px 10px;">＋新建词条</button>
            </div>
            <div class="wb-ch-pills">
              ${channels.map(([ch, lbl]) => `
                <button type="button" class="wb-btn ${state.matChannel === ch ? 'wb-btn-soft' : ''}" data-mat-ch="${ch}" style="min-height:28px;padding:2px 4px;font-size:13px;">${lbl}</button>
              `).join('')}
            </div>
            <div class="wb-search-wrap" style="flex:none;">
              <input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" type="text" data-mat-el="search" value="${esc(state.matSearch)}" placeholder="搜索词条标题、支系或正文…" />
              ${state.matSearch ? `<button type="button" class="wb-search-clear" data-clear-ready="true" data-mat-act="clear-search" aria-label="清空搜索">✕</button>` : ''}
            </div>
          </div>

          <div class="wb-scroll" style="flex:1;min-height:0;overflow-y:auto;">
            ${empty.map(row=>`<button type="button" class="wb-tree-row ${emptySelection?.id===row.id ? 'is-selected' : ''}" data-mat-select="${esc(row.id)}">
              <span class="wb-tree-copy"><span class="wb-tree-name">${esc(row.name)}</span><small class="wb-tree-meta">${esc(row.layer)} · 空分类</small></span></button>`).join('')}
            ${filtered.length || empty.length ? filtered.map(m => `
              <div class="wb-tree-row ${curMat?.id === m.id ? 'is-selected' : ''}" data-mat-select="${esc(m.id)}">
                <div class="wb-tree-copy">
                  <div class="wb-tree-name"><span>${esc(m.title || '未命名词条')}</span></div>
                  <div class="wb-tree-meta"><span class="wb-badge" style="padding:0 5px;margin-right:4px;">${esc(m.ch || 'TN')}</span>${esc(m.branch || '通用支系')}</div>
                </div>
              </div>
            `).join('') : `<div class="wb-help" style="padding:24px 14px;text-align:center;">暂无通用词条，可点「＋新建词条」或从「挑拣目录」拷入副本。</div>`}
          </div>
        </aside>

        <div class="wb-scroll" style="flex:1;min-height:0;overflow-y:auto;padding:20px 24px;background:var(--wb-paper);">
          ${curMat ? `
            <div class="wb-card" style="max-width:780px;margin:0 auto;display:flex;flex-direction:column;gap:14px;padding:18px 20px;">
              <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding-bottom:10px;border-bottom:1px solid var(--wb-line);">
                <div>
                  <h2 style="margin:0;font-size:17px;font-weight:700;" data-mat-el="headerPreview">
                    ${esc(curMat.title)} <span class="wb-help">（进提示词标题：[${esc(String(curMat.title || '').split('·')[0].trim())}]）</span>
                  </h2>
                  <div class="wb-help" style="margin-top:2px;">独立封入本包的通用词条副本，修改不会改动外部通用词条库。</div>
                </div>
                <div style="display:flex;gap:6px;">
                  <button type="button" class="wb-btn" data-mat-act="clean">一键净稿</button>
                  <button type="button" class="wb-btn wb-btn-danger" data-mat-act="delete">删除副本</button>
                </div>
              </div>

              <div class="wb-grid-2">
                <label>
                  <span class="wb-label">所属通道</span>
                  <select data-mat-field="ch" style="width:100%;">
                    <option value="TN" ${curMat.ch === 'TN' ? 'selected' : ''}>TN · 天气与四季</option>
                    <option value="IN" ${curMat.ch === 'IN' ? 'selected' : ''}>IN · 场馆与店铺</option>
                    <option value="EX" ${curMat.ch === 'EX' ? 'selected' : ''}>EX · 街区与户外</option>
                    <option value="EV" ${curMat.ch === 'EV' ? 'selected' : ''}>EV · 节庆与活动</option>
                  </select>
                </label>
                <label>
                  <span class="wb-label">${spatialLayer(curMat.ch) ? '所属分类' : '支系归档名'}</span>
                  ${spatialLayer(curMat.ch) ? `<button type="button" data-mat-category class="wb-btn" aria-haspopup="dialog">${esc(curMat.branch || '选择分类')} ▾</button>` : `<input type="text" data-mat-field="branch" value="${esc(curMat.branch || '')}" placeholder="例：天气与四季 / 山间夜雾" style="width:100%;" />`}
                </label>
                <label>
                  <span class="wb-label">词条标题（支持「展示名·后台备注」）</span>
                  <input type="text" data-mat-field="title" value="${esc(curMat.title || '')}" style="width:100%;font-weight:700;" />
                </label>
                <label>
                  <span class="wb-label">触发条件（时段 / 月份日期 / 天气 / 触发词）</span>
                  <input type="text" data-mat-field="cond" value="${esc(curMat.cond || '')}" placeholder="例：8月15日 · 19:00-21:30 · 晴/多云" style="width:100%;" />
                </label>
              </div>

              <label>
                <span class="wb-label">关联举办场地名称（选填 · EV 节庆在命中场地与日期时自动触发，多个用顿号分隔）</span>
                <input type="text" data-mat-field="eventVenueNames" value="${esc((curMat.eventVenueNames || []).join('、'))}" placeholder="例：山林别邸总区、芦之湖栈桥" style="width:100%;" />
              </label>

              <label>
                <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
                  <span class="wb-label" style="margin:0;">纯文本正文</span>
                  <span class="wb-stat-green" data-mat-el="bodyCount">正文 ${(curMat.body || '').length} 字</span>
                </div>
                <textarea rows="9" data-mat-field="body" style="width:100%;">${esc(curMat.body || '')}</textarea>
              </label>
            </div>
          ` : emptySelection ? `
            <div class="wb-card"><h2>${esc(emptySelection.name)}</h2>${editableEmpty ? '<label><span class="wb-label">常设基底正文</span><textarea rows="9" data-empty-category-body placeholder="可留空" style="width:100%;"></textarea></label>' : '<span class="wb-help">整理目录夹</span>'}</div>
          ` : `
            <div class="wb-card" style="max-width:560px;margin:40px auto;text-align:center;padding:30px;">
              <strong style="font-size:15.5px;">尚未选中或创建本包通用词条</strong>
              <div class="wb-help" style="margin-top:6px;">点击左上角「＋新建词条」，或前往「挑拣目录」勾选天气、场馆、节庆词条拷入本包。</div>
            </div>
          `}
        </div>
      </div>
    `;

      bindMaterialsEvents(host, curMat, emptySelection);
    });
  }

  function bindMaterialsEvents(host, curMat, emptySelection) {
    const draft = currentDraft();
    host.querySelectorAll('[data-mat-ch]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.matChannel = btn.dataset.matCh;
        renderMaterialsPanel();
      });
    });

    const searchInp = host.querySelector('[data-mat-el="search"]');
    const commitMatSearch = () => {
      state.matSearch = searchInp.value;
      renderMaterialsPanel();
    };
    searchInp?.addEventListener('input', e => {
      if (e.isComposing) return;
      commitMatSearch();
    });
    searchInp?.addEventListener('compositionend', commitMatSearch);
    searchInp?.addEventListener('keydown', e => {
      if (e.key === 'Escape' && state.matSearch) {
        e.stopPropagation();
        state.matSearch = '';
        renderMaterialsPanel();
      }
    });
    host.querySelector('[data-mat-act="clear-search"]')?.addEventListener('click', () => {
      state.matSearch = '';
      renderMaterialsPanel();
    });

    host.querySelectorAll('[data-mat-select]').forEach(row => {
      row.addEventListener('click', () => {
        state.selectedMaterialId = row.dataset.matSelect;
        renderMaterialsPanel();
      });
    });

    host.querySelector('[data-mat-act="create"]')?.addEventListener('click', () => {
      const ch = state.matChannel === 'ALL' ? 'TN' : state.matChannel;
      const newMat = {
        id: `wbmat_${Date.now().toString(36)}_${draft.workbenchMaterials.length + 1}`,
        ch,
        branch: `${ch} · 本包自定义支系`,
        title: '新建通用词条·后台备注',
        cond: '全时段',
        body: '在此撰写本包独立生效的环境描写正文。',
      };
      draft.workbenchMaterials.push(newMat);
      state.selectedMaterialId = newMat.id;
      markDirty();
      renderActiveSector();
    });

    if (emptySelection) {
      let base;
      host.querySelector('[data-empty-category-body]')?.addEventListener('input',event=>{
        const body=event.target.value;
        if (!body.trim()) {
          if (base) draft.workbenchMaterials=draft.workbenchMaterials.filter(m=>m!==base);
          base=null;state.selectedMaterialId=emptySelection.id;
        } else {
          if (!base) {
            const path=workbenchTypeChoices(draft,bridge).find(row=>row.id===emptySelection.id)?.pathNames || [emptySelection.name];
            base={id:'wbmat_'+crypto.randomUUID(),ch:emptySelection.layer,categoryId:emptySelection.id,branch:path.join(' / '),title:spatialLayer(emptySelection.layer)?'常设基底':emptySelection.name,
              ...(spatialLayer(emptySelection.layer)?{ownBody:true}:{subjectName:emptySelection.name,environmentRole:'base',regionId:emptySelection.authorRegionId || '@any'}),cond:''};
            draft.workbenchMaterials.push(base);state.selectedMaterialId=base.id;
          }
          base.body=body;
        }
        markDirty();
      });
    }
    if (!curMat) return;
    const originalCond = curMat.cond, originalConditions = curMat.conditions, originalBase = curMat.ownBody;
    const choose=host.querySelector('[data-mat-category]');
    choose?.addEventListener('click',()=>{
      const id=workbenchSpatialTree(draft,bridge).materialIds.get(curMat);
      openWorkbenchTypePicker({host,trigger:choose,draft,bridge,currentId:id,currentLabel:curMat.branch,spatialOnly:true,onPick(row) {
        const choice=workbenchTypeChoices(draft,bridge).find(c=>c.id===row.id);
        Object.assign(curMat,{ch:row.layer,categoryId:row.id,branch:(choice?.pathNames || [row.name]).join(' / ')});
        markDirty();renderMaterialsPanel();
      }});
    });

    host.querySelectorAll('[data-mat-field]').forEach(inp => {
      const f = inp.dataset.matField;
      const evName = inp.tagName === 'SELECT' ? 'change' : 'input';
      inp.addEventListener(evName, () => {
        if (f === 'eventVenueNames') {
          curMat.eventVenueNames = splitMultiValues(inp.value);
        } else {
          curMat[f] = inp.value;
          if (f==='cond' && spatialLayer(curMat.ch)) {
            if (inp.value===originalCond && originalConditions) curMat.conditions=originalConditions;
            else delete curMat.conditions;
            if (originalBase===true) curMat.ownBody=inp.value===originalCond || !inp.value.trim() || inp.value.trim()==='全时段';
          }
          if (f==='ch') delete curMat.categoryId;
        }
        const bc = host.querySelector('[data-mat-el="bodyCount"]');
        if (bc) bc.textContent = `正文 ${(curMat.body || '').length} 字`;
        const hp = host.querySelector('[data-mat-el="headerPreview"]');
        if (hp && f === 'title') {
          hp.innerHTML = `${esc(curMat.title)} <span class="wb-help">（进提示词标题：[${esc(String(curMat.title || '').split('·')[0].trim())}]）</span>`;
        }
        markDirty();
        if (f === 'ch') renderMaterialsPanel();
      });
      if (f === 'title' || f === 'branch') {
        inp.addEventListener('blur', () => renderMaterialsPanel());
      }
    });

    host.querySelector('[data-mat-act="clean"]')?.addEventListener('click', e => {
      curMat.body = cleanProseBody(curMat.body || '');
      markDirty();
      renderMaterialsPanel();
      const btn = panel('materials').querySelector('[data-mat-act="clean"]');
      flashFeedback(btn || e.currentTarget, '✓ 已净稿');
    });

    host.querySelector('[data-mat-act="delete"]')?.addEventListener('click', () => {
      draft.workbenchMaterials = draft.workbenchMaterials.filter(m => m.id !== curMat.id);
      state.selectedMaterialId = draft.workbenchMaterials[0]?.id || null;
      markDirty();
      renderActiveSector();
    });
  }

  return { renderPickerPanel, renderMaterialsPanel };
}
