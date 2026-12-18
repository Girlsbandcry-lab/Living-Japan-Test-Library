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

  function renderContextReturn() {
    const nodes = ensureBars();
    const entry = activeEntry();
    const visible = Boolean(entry && !ui.state.placeEditor?.picker);
    const label=visible ? jumpLabel(ui.state.page,entry.sourcePage || entry.targetPage,
      '<span>'+esc(entry.label)+'</span>') : '';
    if (document.body?.dataset) document.body.dataset.hasContextReturn = String(visible);
    for (const bar of nodes) {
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
