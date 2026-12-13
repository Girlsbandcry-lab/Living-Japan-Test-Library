import { $$, esc } from './dom.js';
import {jumpLabel} from './jump-label.js';
import { interfaceMode } from './interface-mode.js';

const PAGE_NAMES = {
  map: '地图',
  region: '地区',
  package: '词条',
  diagnostic: '诊断',
  settings: '设置',
};

const MAX_RETURN_STACK = 4;

// LJ-CONTEXT-RETURN-BAR-20261125: unified 28px cross-module return bar across desktop, portrait and mobile (up to 4-step stack).
export function createContextReturn(ui) {
  let busy = false;
  const bars = [];

  function readStack() {
    if (Array.isArray(ui.state.contextReturnStack)) return ui.state.contextReturnStack;
    if (ui.state.contextReturn) {
      ui.state.contextReturnStack = [ui.state.contextReturn];
      return ui.state.contextReturnStack;
    }
    return [];
  }

  function syncLegacyTop() {
    const stack = ui.state.contextReturnStack;
    if (!Array.isArray(stack) || !stack.length) {
      delete ui.state.contextReturnStack;
      delete ui.state.contextReturn;
      return;
    }
    const matching = [...stack].reverse().find(item => (!item.activeOnPage || item.activeOnPage === ui.state.page) && item.sourcePage !== ui.state.page);
    ui.state.contextReturn = matching || stack[stack.length - 1];
  }

  function ensureBars() {
    if (bars.length) return bars;
    const headers = ui.layout === 'desktop' ? $$('.work7 > .top7') : $$('#device > .top');
    for (const header of headers) {
      const bar = document.createElement('div');
      bar.className = 'lj-context-return-bar';
      bar.setAttribute('role', 'region');
      bar.setAttribute('aria-label', '返回原页');
      bar.hidden = true;
      header.after(bar);
      bar.addEventListener('click', async event => {
        const placeBtn = event.target.closest('[data-cast-place-action]');
        if (placeBtn && !busy) {
          event.preventDefault();
          event.stopPropagation();
          const act = placeBtn.dataset.castPlaceAction;
          if (act === 'confirm') {
            const ent = resolveFocusedBindablePlace();
            if (ent) await ui.bridge?.completeCastMapPick?.(ent);
          } else if (act === 'cancel') {
            await ui.bridge?.cancelCastMapPick?.();
          }
          return;
        }
        const scopeBtn = event.target.closest('[data-cast-scope-action]');
        if (scopeBtn && !busy) {
          event.preventDefault();
          event.stopPropagation();
          const act = scopeBtn.dataset.castScopeAction;
          if (act === 'toggle-ids') {
            const ids = String(scopeBtn.dataset.scopeIds || '').split(',').map(s => s.trim()).filter(Boolean);
            ui.bridge?.toggleCastScopePickIds?.(ids, 'toggle');
            renderContextReturn();
          } else if (act === 'confirm') {
            await ui.bridge?.completeCastScopePick?.();
          } else if (act === 'cancel') {
            await ui.bridge?.cancelCastScopePick?.();
          }
          return;
        }
        const button = event.target.closest('[data-context-return]');
        if (!button || busy) return;
        event.preventDefault();
        event.stopPropagation();
        if (button.dataset.contextReturn === 'dismiss') {
          if (ui.state.page==='region' && ui.state.regionGroupReturn) {
            delete ui.state.regionGroupReturn;
            renderContextReturn();
            return;
          }
          clearContextReturn();
          return;
        }
        await triggerContextReturn();
      });
      bars.push(bar);
    }
    return bars;
  }

  function activeEntry() {
    if (ui.state.page==='region' && ui.state.regionGroupReturn) {
      return {label:ui.state.regionGroupReturn.label,onReturn:ui.regionGroups.returnFromMember};
    }
    const simple = interfaceMode(ui) === 'simple';
    if (!simple && ui.state.page === 'package' && ui.canReturnToPlace?.()) {
      const draft = ui.state.placeEditor;
      const placeName = draft?.values?.name || draft?.snapshot?.values?.name || '当前地点';
      return {
        kind: 'place-material',
        targetPage: 'region',
        label: `返回地点编辑：${placeName}`,
        note: '词条单独保存 · 地点草稿已保留',
        dismissible: false,
      };
    }
    const stack = readStack();
    for (let i = stack.length - 1; i >= 0; i -= 1) {
      const entry = stack[i];
      if (!entry) continue;
      if (entry.activeOnPage && entry.activeOnPage !== ui.state.page) continue;
      if (entry.sourcePage === ui.state.page) continue;
      return entry;
    }
    return null;
  }

  function resolveFocusedScopeTarget(pick) {
    const scopeIndex = pick?.scopeIndex;
    const catalog = ui.bridge?.catalog;
    if (!scopeIndex?.scopeById || !catalog) return null;
    const scopeById = scopeIndex.scopeById;
    const groups = scopeIndex.groups || [];
    const rootId = catalog.navigationRoot;

    const candidates = [];
    if (ui.state.page === 'region') {
      const b = ui.state.browser || {};
      if (b.selectedId && b.selectedId !== rootId) candidates.push(b.selectedId);
      if (b.current && b.current !== rootId) candidates.push(b.current);
      if (Array.isArray(b.pathIds)) {
        for (let i = b.pathIds.length - 1; i >= 0; i -= 1) {
          if (b.pathIds[i] && b.pathIds[i] !== rootId) candidates.push(b.pathIds[i]);
        }
      }
    } else if (ui.state.page === 'map') {
      if (ui.state.selected?.id) candidates.push(ui.state.selected.id);
      else if (ui.state.selectedId) candidates.push(ui.state.selectedId);
    }

    for (const cid of candidates) {
      if (scopeById.has(cid)) {
        const s = scopeById.get(cid);
        return { ids: [s.id], label: s.fullLabel || s.name };
      }
      const grp = groups.find(g => g.id === cid);
      if (grp?.scopes?.length) {
        return { ids: grp.scopes.map(s => s.id), label: `${grp.name}（共${grp.scopes.length}区市）` };
      }
      const entity = (ui.state.selected?.id === cid ? ui.state.selected : null) || catalog.get?.(cid);
      if (!entity) continue;
      // Check if entity is a designated city (e.g. 千叶市 admin:12100) whose wards are scopes
      const entName = String(entity.name || entity.label || '').trim();
      if (entName && (entity.isAdministrative || entity.type === '行政区')) {
        const subWards = [];
        for (const g of groups) {
          for (const s of g.scopes) {
            if (s.name.startsWith(entName) && s.name !== entName) subWards.push(s);
          }
        }
        if (subWards.length > 1) {
          return { ids: subWards.map(s => s.id), label: `${entName}（共${subWards.length}区）` };
        }
      }
      // Otherwise walk ancestors of a living area or place up to its enclosing scope
      const adminChain = [
        ...(Array.isArray(entity.adminPath) ? entity.adminPath : []),
        ...(Array.isArray(entity.adminNodes) ? entity.adminNodes.map(n => n?.id || n) : []),
      ].filter(Boolean);
      for (let i = adminChain.length - 1; i >= 0; i -= 1) {
        const aid = typeof adminChain[i] === 'string' ? adminChain[i] : adminChain[i]?.id;
        if (aid && scopeById.has(aid)) {
          const s = scopeById.get(aid);
          return { ids: [s.id], label: s.fullLabel || s.name };
        }
      }
    }
    return null;
  }

  function isBindableFocusPlace(entity) {
    return Boolean(
      entity &&
      entity.id &&
      entity.id !== 'admin:jp' &&
      !entity.isNavigation &&
      !entity.browseOnly &&
      !entity.isAdministrative &&
      entity.type !== '行政区'
    );
  }

  function resolveFocusedBindablePlace() {
    const catalog = ui.bridge?.catalog;
    if (ui.state.page === 'region') {
      const bid = ui.state.browser?.selectedId;
      const fromBrowse = bid ? (catalog?.get?.(bid) || (ui.state.selected?.id === bid ? ui.state.selected : null)) : null;
      if (isBindableFocusPlace(fromBrowse)) return fromBrowse;
    }
    if (isBindableFocusPlace(ui.state.selected)) return ui.state.selected;
    return null;
  }

  function renderContextReturn() {
    const nodes = ensureBars();
    const scopePick = ui.state.castScopePick;
    const placePick = ui.state.castPlacePick;
    if (scopePick && !ui.state.placeEditor?.picker) {
      if (document.body?.dataset) {
        document.body.dataset.hasContextReturn = 'false';
        document.body.dataset.hasCastScopePick = 'true';
        document.body.dataset.castFocusPick = 'scope';
      }
      const selectedSet = scopePick.selectedIds instanceof Set ? scopePick.selectedIds : new Set(scopePick.selectedIds || []);
      const scopeById = scopePick.scopeIndex?.scopeById;
      const selectedNames = [...selectedSet].map(id => scopeById?.get?.(id)?.name || id);
      const previewNames = selectedNames.length
        ? selectedNames.slice(0, 3).join('、') + (selectedNames.length > 3 ? ` 等${selectedNames.length}区` : '')
        : '暂未勾选';
      const target = resolveFocusedScopeTarget(scopePick);
      const allTargetIn = target ? target.ids.every(id => selectedSet.has(id)) : false;
      const toggleBtnHtml = target
        ? `<button type="button" class="lj-context-return-back${allTargetIn ? ' is-picked' : ''}" data-cast-scope-action="toggle-ids" data-scope-ids="${esc(target.ids.join(','))}">${esc(allTargetIn ? `✓ 已选：${target.label}` : `＋ 加入：${target.label}`)}</button>`
        : '';
      const backLabel = scopePick.returnLabel ? `取消选区 · 返回${scopePick.returnLabel}` : '取消选区并返回';

      for (const bar of nodes) {
        bar.hidden = false;
        bar.classList.add('is-cast-scope-pick');
        bar.innerHTML =
          `<button type="button" class="lj-context-return-back lj-nav-back-accent" data-cast-scope-action="cancel">${esc(backLabel)}</button>` +
          `<span class="lj-cast-scope-pick-status"><strong>📍 勾选活动行政区</strong><small>已选 ${selectedSet.size} 区（${esc(previewNames)}）</small></span>` +
          toggleBtnHtml +
          `<span class="lj-context-return-spacer"></span>` +
          `<button type="button" class="lj-cast-scope-pick-btn is-primary" data-cast-scope-action="confirm">选用 ${selectedSet.size} 区并返回</button>`;
      }
      return;
    }

    if (placePick && !ui.state.placeEditor?.picker) {
      if (document.body?.dataset) {
        document.body.dataset.hasContextReturn = 'false';
        document.body.dataset.hasCastScopePick = 'true';
        document.body.dataset.castFocusPick = 'place';
      }
      const focused = resolveFocusedBindablePlace();
      const canBind = Boolean(focused);
      const targetDesc = placePick.slotLabel ? `${placePick.charName} · ${placePick.slotLabel}` : (placePick.charName || '角色位置');
      const backLabel = placePick.returnLabel
        ? `取消选点 · 返回${placePick.returnLabel}`
        : `取消选点 · 返回${targetDesc}`;
      const focusedName = canBind ? (focused.name || focused.label) : '';

      for (const bar of nodes) {
        bar.hidden = false;
        bar.classList.add('is-cast-scope-pick');
        bar.innerHTML =
          `<button type="button" class="lj-context-return-back lj-nav-back-accent" data-cast-place-action="cancel">${esc(backLabel)}</button>` +
          `<span class="lj-cast-scope-pick-status"><strong>📍 为「${esc(targetDesc)}」挑点</strong><small>${canBind ? `当前已聚焦：${esc(focusedName)}` : '可在地图或地区页搜索、定位并点选具体地点'}</small></span>` +
          `<span class="lj-context-return-spacer"></span>` +
          `<button type="button" class="lj-cast-scope-pick-btn is-primary" data-cast-place-action="confirm" ${canBind ? '' : 'disabled'}>${canBind ? `选用「${esc(focusedName)}」并返回` : '请先点选具体地点'}</button>`;
      }
      return;
    }

    if (document.body?.dataset) {
      document.body.dataset.hasCastScopePick = 'false';
      delete document.body.dataset.castFocusPick;
    }
    const entry = activeEntry();
    const visible = Boolean(entry && !ui.state.placeEditor?.picker);
    const label=visible ? jumpLabel(ui.state.page,entry.sourcePage || entry.targetPage,
      '<span>'+esc(entry.label)+'</span>') : '';
    if (document.body?.dataset) document.body.dataset.hasContextReturn = String(visible);
    for (const bar of nodes) {
      bar.classList.remove('is-cast-scope-pick');
      bar.hidden = !visible;
      if (!visible) {
        bar.innerHTML = '';
        continue;
      }
      bar.innerHTML =
        `<button type="button" class="lj-context-return-back lj-nav-back-accent" data-context-return="back">${label}</button>` +
        (entry.note ? `<span class="lj-context-return-note">${esc(entry.note)}</span>` : '<span class="lj-context-return-spacer"></span>') +
        (entry.dismissible !== false
          ? '<button type="button" class="lj-context-return-dismiss" data-context-return="dismiss" title="留在当前页并收起返回条" aria-label="留在当前页并收起返回条">×</button>'
          : '');
    }
  }

  function pushContextReturn({ sourcePage = ui.state.page, activeOnPage = null, targetName = '', label = '', note = '', onReturn = null } = {}) {
    if (!sourcePage || (activeOnPage && sourcePage === activeOnPage)) return;
    const sourceLabel = PAGE_NAMES[sourcePage] || '上一页';
    const text = label || `返回${sourceLabel}${targetName ? `：${targetName}` : ''}`;
    const nextEntry = {
      kind: 'general',
      sourcePage,
      activeOnPage,
      label: text,
      note,
      dismissible: true,
      onReturn,
    };
    // LJ-R80-RETURN: revisiting a page via another task must not erase the earlier return.
    const stack = readStack().slice();
    const last = stack.at(-1);
    if (last && last.activeOnPage === activeOnPage && last.sourcePage === sourcePage) stack.pop();
    stack.push(nextEntry);
    if (stack.length > MAX_RETURN_STACK) stack.shift();
    ui.state.contextReturnStack = stack;
    syncLegacyTop();
    renderContextReturn();
  }

  function clearContextReturn() {
    delete ui.state.regionGroupReturn;
    delete ui.state.contextReturnStack;
    delete ui.state.contextReturn;
    renderContextReturn();
  }

  async function triggerContextReturn() {
    if (busy) return false;
    const entry = activeEntry();
    if (!entry) return false;
    busy = true;
    try {
      if (entry.kind === 'place-material') {
        const ok = await ui.returnToPlace();
        syncLegacyTop();
        renderContextReturn();
        return ok;
      }
      const saved = entry;
      if (typeof saved.onReturn === 'function') {
        const ok = await saved.onReturn();
        if (ok === false) return false;
      } else if (!(await ui.showPage(saved.sourcePage))) {
        return false;
      }
      if (Array.isArray(ui.state.contextReturnStack)) {
        const idx = ui.state.contextReturnStack.lastIndexOf(saved);
        if (idx >= 0) ui.state.contextReturnStack.splice(idx, 1);
      } else if (ui.state.contextReturn === saved) {
        delete ui.state.contextReturn;
      }
      syncLegacyTop();
      renderContextReturn();
      return true;
    } finally {
      busy = false;
    }
  }

  return {
    pushContextReturn,
    clearContextReturn,
    triggerContextReturn,
    renderContextReturn,
  };
}
