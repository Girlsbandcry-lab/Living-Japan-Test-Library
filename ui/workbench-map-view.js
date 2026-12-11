import {workbenchCalendarContext} from '../src/workbench-calendar.js';
import { esc, SVG_ICONS, withPreservedScrollAndFocus } from './workbench-shell.js';
import { isOfficialPlaceNumber } from '../src/place-numbers.js';
import { workbenchPlaceTypeMarkup } from './workbench-place-type.js';
import { formatConditionSummary } from '../src/workbench-protocol.js';
import {selectedCanvasPins} from './workbench-pin-selection.js';

function makeBlueprintFloorSvg(title = '平面示意底图', theme = 'day') {
  const stroke = theme === 'night' ? '#3b5878' : '#b7c4d1';
  const sub = theme === 'night' ? '#233850' : '#dcd8ce';
  const textCol = theme === 'night' ? '#9fb6ce' : '#526577';
  return `<svg viewBox="0 0 1000 625" width="100%" height="100%" preserveAspectRatio="none" aria-hidden="true">
    <rect x="36" y="32" width="928" height="561" rx="14" fill="none" stroke="${stroke}" stroke-width="2.5"/>
    <line x1="36" y1="312" x2="964" y2="312" stroke="${sub}" stroke-width="1.5" stroke-dasharray="6 6"/>
    <line x1="500" y1="32" x2="500" y2="593" stroke="${sub}" stroke-width="1.5" stroke-dasharray="6 6"/>
    <rect x="140" y="96" width="720" height="432" rx="8" fill="none" stroke="${sub}" stroke-width="1.5"/>
    <text x="500" y="66" text-anchor="middle" font-size="16" font-weight="600" fill="${textCol}"><tspan data-map-el="blueprintTitle">${esc(title)}</tspan></text>
  </svg>`;
}

export function createWorkbenchMapView({
  panel, currentDraft, syncSelectionForDraft, state, hostWin, bindMapEvents,
}) {
  // ===========================================================================
  // Sector 3: 🗺 画布空间 (Spatial Tree + 0~1 Multi-Layer WebP Canvas + Editor)
  // ===========================================================================
  function renderMapPanel() {
    const host = panel('map');
    const draft = currentDraft();
    if (!draft) return;
    syncSelectionForDraft(draft);

    const places = draft.places || [];
    const withdrawnSet = new Set(draft.withdrawnPlaceIds || []);
    const activeContainer = places.find(p => p.id === state.selectedContainerId && p.hasSubMap) || null;
    const selectedNode = places.find(p => p.id === state.selectedNodeId) || places[0] || null;
    if (selectedNode) state.selectedNodeId = selectedNode.id;
    const selectedPins = selectedCanvasPins(state);

    // Build tree hierarchy
    const byParent = new Map();
    const knownIds = new Set(places.map(p => p.id));
    for (const p of places) {
      const parentKey = (p.parentId && knownIds.has(p.parentId)) ? p.parentId : '__root__';
      if (!byParent.has(parentKey)) byParent.set(parentKey, []);
      byParent.get(parentKey).push(p);
    }

    const q = state.treeQuery.trim().toLowerCase();
    const treeRowsHtml = [];
    const visitedTree = new Set();
    function walkTree(parentKey, depth) {
      for (const node of byParent.get(parentKey) || []) {
        if (visitedTree.has(node.id)) continue;
        visitedTree.add(node.id);
        const matches = !q
          || String(node.name || '').toLowerCase().includes(q)
          || String(node.type || '').toLowerCase().includes(q)
          || String(node.id || '').toLowerCase().includes(q);
        if (matches) {
          const childrenCount = (byParent.get(node.id) || []).length;
          const isSel = selectedNode?.id === node.id;
          const isCurCanvas = activeContainer?.id === node.id;
          const isOfficialPatch = isOfficialPlaceNumber(node.id);
          const shortBadge = isOfficialPatch ? `补丁·${node.id}` : (node.id.split('/').pop() || '点位');
          const exLen = node.exclusiveEntries?.length || 0;
          const bodyLen = (node.body || '').length;
          treeRowsHtml.push(`
            <div class="wb-tree-row ${isSel ? 'is-selected' : ''}" data-map-select="${esc(node.id)}" style="padding-left:${10 + Math.min(depth, 5) * 14}px;">
              <div class="wb-tree-copy">
                <div class="wb-tree-name">
                  ${node.hasSubMap ? SVG_ICONS.sheet : SVG_ICONS.pin}
                  <span>${esc(node.name || `官方点位 ${node.id}`)}</span>
                </div>
                <div class="wb-tree-meta">
                  ${esc(node.type || (isOfficialPatch ? '官方点位覆写' : '具名地点'))}${bodyLen ? ` · ${bodyLen}字` : ''}${exLen ? ` · 词条${exLen}` : ''}
                </div>
              </div>
              ${node.hasSubMap
                ? `<button type="button" class="wb-drill-btn ${isCurCanvas ? 'is-current' : ''}" data-map-drill="${esc(node.id)}">${isCurCanvas ? '当前图' : `进图 ${childrenCount} ▸`}</button>`
                : `<span class="wb-badge wb-badge-muted" style="min-width:78px;justify-content:center;">${esc(shortBadge)}</span>`
              }
            </div>
          `);
        }
        walkTree(node.id, depth + 1);
      }
    }
    walkTree('__root__', 0);

    // Breadcrumb chain for active canvas container
    const crumbChain = [];
    let curCrumb = activeContainer;
    const seenCrumb = new Set();
    while (curCrumb && !seenCrumb.has(curCrumb.id)) {
      seenCrumb.add(curCrumb.id);
      crumbChain.unshift(curCrumb);
      curCrumb = curCrumb.parentId ? places.find(p => p.id === curCrumb.parentId) : null;
    }

    // Sibling / child floor switcher
    const buildingRoot = activeContainer?.parentId
      ? (places.find(p => p.id === activeContainer.parentId && p.hasSubMap) || activeContainer)
      : activeContainer;
    const siblingFloors = buildingRoot
      ? [buildingRoot, ...places.filter(p => p.parentId === buildingRoot.id && p.hasSubMap)]
      : places.filter(p => p.hasSubMap);

    // Pins shown on current canvas: children of activeContainer, OR top-level nodes when at root stage
    const canvasPins = activeContainer
      ? places.filter(p => p.parentId === activeContainer.id)
      : places.filter(p => !p.parentId || !knownIds.has(p.parentId));

    const canvasTitle = activeContainer
      ? (activeContainer.subMapTitle || `${activeContainer.name} · 子底图`)
      : `${draft.title} · 总览主舞台`;
    const customImgSrc = activeContainer?.subMapImage || '';

    // Container options for parent select (avoid self & descendants)
    const descendants = new Set();
    if (selectedNode) {
      const collectDesc = id => {
        for (const ch of byParent.get(id) || []) {
          if (!descendants.has(ch.id)) { descendants.add(ch.id); collectDesc(ch.id); }
        }
      };
      collectDesc(selectedNode.id);
    }
    const parentCandidates = selectedNode
      ? places.filter(p => p.id !== selectedNode.id && !descendants.has(p.id))
      : [];
    const externalOfficialParent = (selectedNode?.parentId && !knownIds.has(selectedNode.parentId)) ? selectedNode.parentId : '';

    withPreservedScrollAndFocus(host, () => {
      host.innerHTML = `
      <div class="wb-canvas-layout">
        <!-- 左栏：空间地点目录树 -->
        <aside class="wb-tree-pane">
          <div style="padding:10px 12px;border-bottom:1px solid var(--wb-line);background:var(--wb-panel);display:flex;flex-direction:column;gap:8px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
              <strong style="font-size:15px;">空间地点目录树</strong>
              <div style="display:flex;gap:4px;">
                ${draft.packKind !== 'standalone-board' ? `<button type="button" class="wb-btn" data-map-act="add-official-patch" style="min-height:27px;padding:2px 7px;font-size:13px;" title="按官方五位编号添加稀疏补丁或撤下隐藏">＋官方补丁</button>` : ''}
                <button type="button" class="wb-btn wb-btn-soft" data-map-act="create-root-node" style="min-height:27px;padding:2px 8px;font-size:13px;">＋新建点位</button>
              </div>
            </div>
            <div class="wb-search-wrap" style="flex:none;">
              <input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" type="text" data-map-el="treeSearch" value="${esc(state.treeQuery)}" placeholder="搜索地点名称、分类或编号…" />
              ${state.treeQuery ? `<button type="button" class="wb-search-clear" data-clear-ready="true" data-map-act="clear-tree-search" aria-label="清空搜索">✕</button>` : ''}
            </div>
          </div>

          <div class="wb-scroll" data-map-el="treeScroll" style="flex:1;min-height:0;overflow-y:auto;">
            ${treeRowsHtml.join('') || `<div class="wb-help" style="padding:22px 14px;text-align:center;">尚无空间节点，可点击上方「＋新建点位」或在画布开启「② 连点快建」落钉创建。</div>`}
            ${withdrawnSet.size ? `
              <div style="padding:8px 10px;border-top:1px solid var(--wb-line);background:var(--wb-danger-soft);">
                <div style="font-size:13px;font-weight:700;color:var(--wb-danger);margin-bottom:4px;">已声明撤下隐藏的外部/官方点位（${withdrawnSet.size}）</div>
                <div style="display:flex;flex-wrap:wrap;gap:5px;">
                  ${[...withdrawnSet].map(wid => `
                    <span class="wb-badge" style="background:var(--wb-panel);color:var(--wb-danger);border-color:var(--wb-danger);">
                      ${esc(wid)}
                      <button type="button" data-clear-ready="true" data-map-unwithdraw="${esc(wid)}" style="border:0;background:transparent;color:inherit;cursor:pointer;padding:0 2px;font-weight:700;" title="取消撤下并恢复显示">✕</button>
                    </span>
                  `).join('')}
                </div>
              </div>
            ` : ''}
          </div>

          <div style="padding:8px 12px;border-top:1px solid var(--wb-line);background:var(--wb-panel);">
            <div class="wb-help" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc((draft.credits || []).join(' · '))}">
              来源致谢：${esc((draft.credits || []).join(' · ') || '纯原创自建')}
            </div>
          </div>
        </aside>

        <!-- 中栏：0~1 比例坐标多层 WebP 画布（仅留①选点防误移、②连点快建） -->
        <div class="wb-stage-pane" ${state.formExpanded ? 'hidden' : ''}>
          <div class="wb-stage-bar">
            <div style="display:flex;align-items:center;gap:6px;min-width:0;flex:1;">
              ${activeContainer ? `<button type="button" class="wb-return-btn" data-map-act="step-up-canvas" style="min-height:27px;padding:2px 9px;">◂ 上级图层</button>` : ''}
              <div class="wb-crumb-scroll wb-scroll" data-map-el="crumbScroll">
                <div style="display:inline-flex;align-items:center;gap:4px;">
                  <button type="button" class="wb-crumb-btn ${!activeContainer ? 'is-current' : ''}" data-map-crumb="__root__">${esc(draft.title)}</button>
                  ${crumbChain.map((c, idx) => `
                    <span class="wb-help">▸</span>
                    <button type="button" class="wb-crumb-btn ${idx === crumbChain.length - 1 ? 'is-current' : ''}" data-map-crumb="${esc(c.id)}">${esc(c.name)}</button>
                  `).join('')}
                </div>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex:none;">
              <label class="wb-btn" style="min-height:29px;padding:3px 9px;cursor:pointer;" title="选择 SVG、PNG 或 WebP 图片作为这一层的底图">
                <span>更换底图</span>
                <input type="file" accept="image/*" data-map-el="uploadSubmapInput" hidden />
              </label>
              ${customImgSrc ? `<button type="button" class="wb-btn" data-map-act="clear-submap-img" data-clear-ready="true" style="min-height:29px;padding:3px 9px;">恢复示意</button>` : ''}
              <button type="button" class="wb-btn" data-map-act="toggle-right-pane" style="min-height:29px;padding:3px 9px;">${state.splitFormOpen ? '收起右栏 ▸' : '◂ 展开右栏'}</button>
            </div>
          </div>

          <div class="wb-stage-subbar">
            <div style="display:flex;align-items:center;gap:6px;">
              <button type="button" class="wb-btn ${state.canvasTool === 'select' ? 'wb-btn-primary' : ''}" data-map-tool="select" style="min-height:29px;">① 选点防误移</button>
              <button type="button" class="wb-btn ${state.canvasTool === 'quickpin' ? 'wb-btn-primary' : ''}" data-map-tool="quickpin" style="min-height:29px;">② 连点快建</button>
            </div>
            <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
              ${siblingFloors.length > 0 ? `<span class="wb-help" style="font-weight:600;">子底图切换：</span>` : ''}
              ${siblingFloors.slice(0, 8).map(f => `
                <button type="button" class="wb-btn ${activeContainer?.id === f.id ? 'wb-btn-soft' : ''}" data-map-drill="${esc(f.id)}" style="min-height:26px;padding:2px 8px;font-size:13px;">${esc(f.subMapTitle || f.name)}</button>
              `).join('')}
            </div>
          </div>

          <div class="wb-canvas-well">
            <div class="wb-canvas-board ${state.canvasTool === 'quickpin' ? 'is-quickpin' : ''}" data-map-el="canvasBoard" style="touch-action:${state.canvasTool === 'select' ? 'none' : 'auto'}">
              ${customImgSrc
                ? `<img class="wb-canvas-img" src="${esc(customImgSrc)}" alt="${esc(canvasTitle)}" />`
                : `<div class="wb-canvas-svg">${makeBlueprintFloorSvg(canvasTitle, state.theme)}</div>`
              }
              <div class="wb-canvas-pins" data-map-el="pinsHost">
                ${canvasPins.map(pin => {
                  const u = Number.isFinite(pin.subMapPos?.u) ? pin.subMapPos.u : 0.5;
                  const v = Number.isFinite(pin.subMapPos?.v) ? pin.subMapPos.v : 0.5;
                  const isSel = selectedPins ? selectedPins.includes(pin.id) : selectedNode?.id === pin.id;
                  return `
                    <button type="button" class="wb-pin ${isSel ? 'is-selected' : ''} ${pin.hasSubMap ? 'is-submap' : ''}"
                      data-pin-id="${esc(pin.id)}" aria-pressed="${isSel}"
                      style="left:${(u * 100).toFixed(2)}%;top:${(v * 100).toFixed(2)}%;"
                      title="${esc(pin.name)}${pin.hasSubMap ? '（双击进入子底图）' : ''}">
                      <span class="wb-pin-dot"></span>
                      <span class="wb-pin-label">${esc(pin.name || pin.id)}</span>
                    </button>
                  `;
                }).join('')}
              </div>

              <div class="wb-quickpin-popover" data-map-el="quickPinBox" ${state.pendingPinPos ? '' : 'hidden'}
                style="${state.pendingPinPos ? `left:${state.pendingPinPos.px}px;top:${state.pendingPinPos.py}px;` : ''}">
                <div class="wb-label" style="margin:0;">在落点新建节点（归属：${esc(activeContainer ? activeContainer.name : '工程顶层')}）</div>
                <input type="text" data-map-el="quickPinName" placeholder="输入房间、店铺或楼层名称（回车创建）…" />
                <label style="display:flex;align-items:center;gap:7px;font-size:13px;cursor:pointer;">
                  <input type="checkbox" data-map-el="quickPinSubmap" style="width:15px;height:15px;" />
                  <span>设为带独立子底图的容器（如 B2 层）</span>
                </label>
                <div style="display:flex;justify-content:flex-end;gap:6px;">
                  <button type="button" class="wb-btn" data-map-act="quickpin-cancel">取消</button>
                  <button type="button" class="wb-btn wb-btn-primary" data-map-act="quickpin-confirm">落钉创建</button>
                </div>
              </div>
            </div>
          </div>

          <div class="wb-stage-bar" style="border-top:1px solid var(--wb-line);border-bottom:0;">
            <span class="wb-help">${state.canvasTool === 'quickpin' ? '② 连点快建：单击画布任意位置即可落钉新建节点（支持回车连续创建）' : '拖动空白处框选，拖动已选图钉移位；双击容器进入子底图'}</span>
            <button type="button" class="wb-btn" data-map-act="write-selection" ${state.aiBusy || !(selectedPins?.length ?? selectedNode) ? 'disabled' : ''}>交给参谋扩写${selectedPins?.length ? '（'+selectedPins.length+'）' : ''}</button>
            <span class="wb-help" data-map-el="coordReadout" style="font-family:var(--wb-font-mono);font-variant-numeric:tabular-nums;flex:none;">
              ${selectedPins ? `已框选 ${selectedPins.length} 个` : selectedNode?.subMapPos ? `u:${Number(selectedNode.subMapPos.u).toFixed(3)}, v:${Number(selectedNode.subMapPos.v).toFixed(3)}` : 'u:0.500, v:0.500'}
            </span>
          </div>
        </div>

        <!-- 右栏：点位全字段与专属条件词条调序编辑器 -->
        <div class="wb-form-pane ${state.formExpanded ? 'is-expanded' : ''}" ${!state.splitFormOpen && !state.formExpanded ? 'hidden' : ''}>
          ${selectedNode ? renderPlaceFormMarkup(draft, selectedNode, parentCandidates, externalOfficialParent, activeContainer) : `
            <div style="padding:36px 20px;text-align:center;" class="wb-help">
              请从左侧目录树选择一个节点，或点击「＋新建点位」开始编辑。
            </div>
          `}
        </div>
      </div>
    `;

    // Auto-stick horizontal breadcrumb scroll to rightmost latest hierarchy level (前置第三关)
    const crumbScroll = host.querySelector('[data-map-el="crumbScroll"]');
    if (crumbScroll) {
      hostWin.requestAnimationFrame(() => { crumbScroll.scrollLeft = crumbScroll.scrollWidth; });
    }
      if (state.pendingPinPos) {
        host.querySelector('[data-map-el="quickPinName"]')?.focus();
      }
      bindMapEvents(host);
    });
  }

  function renderPlaceFormMarkup(draft, node, parentCandidates, externalOfficialParent, activeContainer) {
    const spec=node.exclusiveEntries?.length ? workbenchCalendarContext(draft,node.id).calendarSpec : null;
    const tokens=[...(spec?.cycleMode==='seasonal'?['春季','夏季','秋季','冬季']:[]),...(spec?.months || []).map(m=>m.name),
      ...(spec?.customPeriods || []).map(p=>p.name),...(spec?.customWeathers || []).map(w=>w.name)];

    const isOfficial = isOfficialPlaceNumber(node.id);
    const exclusives = node.exclusiveEntries || [];
    const geoLat = Number.isFinite(node.coordinates?.latitude) ? node.coordinates.latitude : '';
    const geoLng = Number.isFinite(node.coordinates?.longitude) ? node.coordinates.longitude : '';

    return `
      <div style="padding:10px 14px;border-bottom:1px solid var(--wb-line);background:var(--wb-surface-alt);display:flex;flex-direction:column;gap:7px;flex:none;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <strong data-map-el="formName" style="font-size:16px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(node.name || `官方补丁 ${node.id}`)}</strong>
          <span class="wb-badge wb-badge-muted" style="font-family:var(--wb-font-mono);">${esc(node.id)}</span>
        </div>
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;">
          <div style="display:flex;flex-wrap:wrap;gap:5px;">
            <button type="button" class="wb-btn wb-btn-soft" data-form-act="add-child-here" style="min-height:28px;padding:2px 8px;">＋建下属子点</button>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:5px;">
            <button type="button" class="wb-btn ${state.formExpanded ? 'wb-return-btn' : ''}" data-form-act="toggle-expand" style="min-height:28px;padding:2px 8px;">${state.formExpanded ? '◂ 恢复同屏' : '展开写稿'}</button>
            <button type="button" class="wb-btn" data-form-act="clean-prose" style="min-height:28px;padding:2px 8px;">净稿</button>
            ${isOfficial
              ? `<button type="button" class="wb-btn wb-btn-danger" data-form-act="withdraw-official" style="min-height:28px;padding:2px 8px;">撤下隐藏</button>`
              : `<button type="button" class="wb-btn wb-btn-danger" data-form-act="delete-node" style="min-height:28px;padding:2px 8px;">删除节点</button>`
            }
          </div>
        </div>
      </div>

      <div class="wb-scroll" style="flex:1;min-height:0;overflow-y:auto;padding:12px 14px;display:flex;flex-direction:column;gap:12px;">
        <div class="wb-card" style="display:flex;flex-direction:column;gap:10px;">
          <div class="wb-card-title" style="margin:0;">名称、分类与归属</div>
          <div class="wb-grid-2">
            <label>
              <span class="wb-label">表面名${isOfficial ? '（选填覆写）' : '（必填 · 显示与激活）'}</span>
              <input type="text" data-node-field="name" value="${esc(node.name || '')}" style="width:100%;font-weight:700;" />
            </label>
            <label>
              <span class="wb-label">原名留档（仅备查 · 绝不搜激）</span>
              <input type="text" data-node-field="originalName" value="${esc(node.originalName || '')}" placeholder="异文原名留档" style="width:100%;" />
            </label>
            <label>
              <span class="wb-label">著名别名（逗号分隔 · 搜激双通）</span>
              <input type="text" data-node-field="searchAliases" value="${esc((node.searchAliases || []).join('、'))}" placeholder="无则留空" style="width:100%;" />
            </label>
            ${workbenchPlaceTypeMarkup(node)}
            <label>
              <span class="wb-label">完整激活名（叠加生效）</span>
              <input type="text" data-node-field="fullNames" value="${esc((node.fullNames || []).join('、'))}" placeholder="留空默认表面名生效" style="width:100%;" />
            </label>
            <label>
              <span class="wb-label">上级容器归属（本工程内）</span>
              <select data-node-field="parentId" style="width:100%;">
                <option value="">（工程顶层 / 挂接下方官方父点位）</option>
                ${parentCandidates.map(c => `<option value="${esc(c.id)}" ${node.parentId === c.id ? 'selected' : ''}>${esc(c.name || c.id)}</option>`).join('')}
              </select>
            </label>
          </div>

          ${draft.packKind !== 'standalone-board' ? `
            <div style="padding-top:8px;border-top:1px solid var(--wb-line);display:flex;flex-direction:column;gap:8px;">
              <div class="wb-grid-2">
                <label>
                  <span class="wb-label">挂接官方上级五位编号（选填）</span>
                  <div style="display:flex;gap:5px;">
                    <input type="text" data-node-field="externalParentId" value="${esc(externalOfficialParent)}" placeholder="如 03K9A" style="width:100%;" />
                    <button type="button" class="wb-btn" data-form-act="use-mainmap-selected-parent" title="将主地图当前选中的官方地点设为上级">取主图选中</button>
                  </div>
                </label>
                <div>
                  <span class="wb-label">室外主地图经纬度（室内子点留空）</span>
                  <div style="display:flex;gap:5px;">
                    <input type="text" data-node-el="latInput" value="${esc(geoLat)}" placeholder="纬度 lat" style="width:50%;" />
                    <input type="text" data-node-el="lngInput" value="${esc(geoLng)}" placeholder="经度 lng" style="width:50%;" />
                    <button type="button" class="wb-btn wb-btn-soft" data-form-act="pick-on-main-map" title="暂时切到主地图点选真实坐标并自动带回">主图选点</button>
                  </div>
                </div>
              </div>
            </div>
          ` : ''}

          <div style="padding-top:8px;border-top:1px solid var(--wb-line);display:flex;flex-direction:column;gap:8px;">
            <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">
              <label style="display:inline-flex;align-items:center;gap:7px;font-size:13.5px;font-weight:700;cursor:pointer;">
                <input type="checkbox" data-node-field="hasSubMap" ${node.hasSubMap ? 'checked' : ''} style="width:16px;height:16px;" />
                <span>设为「子底图容器」（可上传独立平面图并下辖子房间）</span>
              </label>
              ${node.hasSubMap && activeContainer?.id !== node.id ? `<button type="button" class="wb-btn wb-btn-soft" data-map-drill="${esc(node.id)}" style="min-height:27px;padding:2px 9px;">进入此子底图 ▸</button>` : ''}
            </div>
            ${node.hasSubMap ? `
              <label>
                <span class="wb-label">中文图幅显示名（底层 WebP 自动转纯英文数字扁平文件名）</span>
                <input type="text" data-node-field="subMapTitle" value="${esc(node.subMapTitle || '')}" placeholder="例：地下二层 · 环形核心设施层平面图" style="width:100%;" />
              </label>
            ` : ''}
          </div>
        </div>

        <div class="wb-card" style="display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:7px;border-bottom:1px solid var(--wb-line);">
            <strong style="font-size:15px;color:var(--wb-accent);">一句话简介与常驻独立正文</strong>
            <span class="wb-stat-green" data-node-el="charCounter">常驻正文 ${(node.body || '').length} 字 · 简介 ${(node.summary || '').length} 字</span>
          </div>
          <label>
            <span class="wb-label">一句话简介（周边同级参照时附带）</span>
            <input type="text" data-node-field="summary" value="${esc(node.summary || '')}" style="width:100%;" />
          </label>
          <label>
            <span class="wb-label">常驻独立正文（角色身处该地点时完整展开）</span>
            <textarea rows="6" data-node-field="body" style="width:100%;">${esc(node.body || '')}</textarea>
          </label>
        </div>

        <div class="wb-card" style="display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:7px;border-bottom:1px solid var(--wb-line);">
            <div>
              <strong style="font-size:15px;color:var(--wb-accent);">点位专属条件词条（共 ${exclusives.length} 条 · ↑/↓ 调整顺序）</strong>
              <div class="wb-help">标题支持「短标题·后台备注」，圆点后备注不会发给聊天模型</div>
            </div>
            <button type="button" class="wb-btn wb-btn-soft" data-form-act="add-slice">＋新增词条</button>
          </div>

          <div style="display:flex;flex-direction:column;gap:8px;">
            ${exclusives.length ? exclusives.map((ex, idx) => {
              const displayTitle = String(ex.title || '专属词条').split('·')[0].trim();
              const condSummary = formatConditionSummary(ex.conditions, state.sliceRawConds.get(ex.id) || '',spec);
              if (state.editingSliceId === ex.id) {
                return `
                  <div style="padding:10px;border-radius:6px;border:1.5px solid var(--wb-accent);background:var(--wb-editor-bg);display:flex;flex-direction:column;gap:7px;">
                    <div style="display:flex;align-items:center;justify-content:space-between;">
                      <span class="wb-badge">编辑第 #${idx + 1} 条（${esc(ex.id.split('/').pop())}）</span>
                      <div style="display:flex;gap:5px;">
                        <button type="button" class="wb-btn wb-btn-danger" data-slice-del="${esc(ex.id)}" style="min-height:26px;padding:2px 8px;">删除</button>
                        <button type="button" class="wb-btn wb-btn-primary" data-slice-done="${esc(ex.id)}" style="min-height:26px;padding:2px 9px;">完成</button>
                      </div>
                    </div>
                    <input type="text" data-slice-id="${esc(ex.id)}" data-slice-field="title" value="${esc(ex.title || '')}" placeholder="短标题·后台备注" />
                    <input type="text" data-slice-id="${esc(ex.id)}" data-slice-field="cond" value="${esc(condSummary === '满足条件时触发' ? '' : condSummary)}" placeholder="自然中文条件，如：6月-8月 · 19:00-02:00 · 雨 · 触发词：停电" />
                    ${tokens.length ? '<select data-slice-token aria-label="添加作品触发条件"><option value="">＋作品历法条件</option>'+tokens.map(name=>'<option>'+esc(name)+'</option>').join('')+'</select>' : ''}

                    <textarea rows="3" data-slice-id="${esc(ex.id)}" data-slice-field="body">${esc(ex.body || '')}</textarea>
                  </div>
                `;
              }
              return `
                <div style="padding:9px 11px;border-radius:6px;border:1px solid var(--wb-line);background:var(--wb-surface-alt);display:flex;flex-direction:column;gap:5px;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                    <div style="min-width:0;">
                      <strong style="font-size:13.5px;color:var(--wb-accent);">#${idx + 1} [${esc(displayTitle)}]</strong>
                      <span class="wb-help" style="margin-left:6px;">${esc(condSummary)}</span>
                    </div>
                    <div style="display:flex;gap:4px;flex:none;">
                      <button type="button" class="wb-btn" data-slice-edit="${esc(ex.id)}" style="min-height:25px;padding:1px 7px;">编辑</button>
                      <button type="button" class="wb-btn" data-slice-move="${idx}" data-slice-dir="-1" ${idx === 0 ? 'disabled' : ''} style="min-height:25px;padding:1px 7px;" aria-label="上移词条">↑</button>
                      <button type="button" class="wb-btn" data-slice-move="${idx}" data-slice-dir="1" ${idx === exclusives.length - 1 ? 'disabled' : ''} style="min-height:25px;padding:1px 7px;" aria-label="下移词条">↓</button>
                    </div>
                  </div>
                  <div style="font-size:14px;line-height:1.62;white-space:pre-wrap;">${esc(ex.body || '')}</div>
                </div>
              `;
            }).join('') : `<div class="wb-help" style="padding:14px;text-align:center;border:1px dashed var(--wb-control-line);border-radius:6px;">暂无专属条件词条，可点右上「＋新增词条」添加。</div>`}
          </div>
        </div>
      </div>
    `;
  }

  return renderMapPanel;
}
