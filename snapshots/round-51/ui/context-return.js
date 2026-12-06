import { $$, esc } from './dom.js';
import { interfaceMode } from './interface-mode.js';

const PAGE_NAMES = {
  map: '地图',
  region: '地区',
  package: '词条',
  diagnostic: '诊断',
  settings: '设置',
};

// LJ-CONTEXT-RETURN-BAR-20261125: unified 28px cross-module return bar across desktop, portrait and mobile.
export function createContextReturn(ui) {
  let busy = false;
  const bars = [];

  function ensureBars() {
    if (bars.length) return bars;
    const headers = ui.layout === 'desktop' ? $$('.work7 > .top7') : $$('#device > .top');
    for (const header of headers) {
      const bar = document.createElement('div');
      bar.className = 'lj-context-return-bar';
      bar.setAttribute('role', 'region');
      bar.setAttribute('aria-label', '跨页借道返回');
      bar.hidden = true;
      header.after(bar);
      bar.addEventListener('click', async event => {
        const button = event.target.closest('[data-context-return]');
        if (!button || busy) return;
        event.preventDefault();
        event.stopPropagation();
        if (button.dataset.contextReturn === 'dismiss') {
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
    const simple = interfaceMode(ui) === 'simple';
    if (!simple && ui.state.page === 'package' && ui.canReturnToPlace?.()) {
      const draft = ui.state.placeEditor;
      const placeName = draft?.values?.name || draft?.snapshot?.values?.name || '当前地点';
      return {
        kind: 'place-material',
        targetPage: 'region',
        label: `← 返回地点编辑：${placeName}`,
        note: '词条单独保存 · 地点草稿已保留',
        dismissible: false,
      };
    }
    const entry = ui.state.contextReturn;
    if (!entry) return null;
    if (entry.activeOnPage && entry.activeOnPage !== ui.state.page) return null;
    if (entry.sourcePage === ui.state.page) return null;
    return entry;
  }

  function renderContextReturn() {
    const nodes = ensureBars();
    const entry = activeEntry();
    const visible = Boolean(entry && !ui.state.placeEditor?.picker);
    document.body.dataset.hasContextReturn = String(visible);
    for (const bar of nodes) {
      bar.hidden = !visible;
      if (!visible) {
        bar.innerHTML = '';
        continue;
      }
      bar.innerHTML =
        `<button type="button" class="lj-context-return-back lj-nav-back-accent" data-context-return="back">${esc(entry.label)}</button>` +
        (entry.note ? `<span class="lj-context-return-note">${esc(entry.note)}</span>` : '<span class="lj-context-return-spacer"></span>') +
        (entry.dismissible !== false
          ? '<button type="button" class="lj-context-return-dismiss" data-context-return="dismiss" title="留在当前页并收起返回条" aria-label="留在当前页并收起返回条">×</button>'
          : '');
    }
  }

  function pushContextReturn({ sourcePage = ui.state.page, activeOnPage = null, targetName = '', label = '', note = '', onReturn = null } = {}) {
    const sourceLabel = PAGE_NAMES[sourcePage] || '上一页';
    const text = label || `← 返回${sourceLabel}${targetName ? `：${targetName}` : ''}`;
    ui.state.contextReturn = {
      kind: 'general',
      sourcePage,
      activeOnPage,
      label: text,
      note,
      dismissible: true,
      onReturn,
    };
    renderContextReturn();
  }

  function clearContextReturn() {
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
        renderContextReturn();
        return ok;
      }
      const saved = ui.state.contextReturn;
      if (!saved) return false;
      if (typeof saved.onReturn === 'function') {
        const ok = await saved.onReturn();
        if (ok === false) return false;
      } else if (!(await ui.showPage(saved.sourcePage))) {
        return false;
      }
      if (ui.state.contextReturn === saved) delete ui.state.contextReturn;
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
