import { ensureEntryStyles } from './floating-entry.js';
import { readThemePreference } from './ui-preferences.js';
import { formatDownloadBytes } from './region-pack-panel.js';

// LJ-HOST-ENTRIES-20261031: ST 1.19 wand/settings containers can appear after the extension starts.
const registrations = new WeakMap();

export function registerHostEntries({ open, openPackages = open, onProgramUpdate, onPackUpdate = openPackages, store, document = globalThis.document, context = {} } = {}) {
  if (!document?.documentElement) return () => {};
  registrations.get(document)?.();
  ensureEntryStyles(document);
  let destroyed = false;
  const owned = new Map();
  let summary = {kind:'none', program:{}, packs:{items:[]}};
  const media = document.defaultView?.matchMedia?.('(prefers-color-scheme: dark)');
  const currentTheme = () => {
    const preference = readThemePreference(store?.read?.() || {});
    return preference === 'auto' ? (media?.matches ? 'night' : 'day') : preference;
  };
  let theme = currentTheme();
  function updateTheme() {
    const next = currentTheme();
    if (next === theme) return;
    theme = next;
    for (const node of owned.values()) node.dataset.theme = theme;
  }
  function render(node) {
    const {kind, program, packs} = summary;
    const hasPacks = Boolean(packs.available), count = packs.items?.length || 0;
    node.dataset.theme = theme;
    node.dataset.updateTrack = kind;
    const label = {program:'程序可更新', packs:'资料包可更新', both:'2 项可更新', reloading:'正在刷新'}[kind] || '';
    const badge = node.querySelector('.lj-host-badge');
    if (badge) { badge.dataset.updateTrack = kind; badge.textContent = label; badge.hidden = !label; }
    const dot = node.querySelector('.lj-host-update-dot');
    if (dot) { dot.hidden = !label; dot.title = label; dot.parentNode.setAttribute('aria-label', label ? '打开 Living Japan，' + label : '打开 Living Japan'); }
    const box = node.querySelector('.lj-host-update-box');
    if (box) {
      box.hidden = !program.available && !program.updating;
      const action = box.querySelector('button');
      action.disabled = Boolean(program.updating || program.reloadRequired);
      action.textContent = program.updating ? '正在更新…' : '更新并刷新页面';
    }
    const packBadge = node.querySelector('.lj-host-pack-count');
    if (packBadge) {
      packBadge.hidden = !hasPacks;
      packBadge.textContent = hasPacks ? '待更 ' + count + (Number.isFinite(packs.totalDownloadBytes) ? ' · ' + formatDownloadBytes(packs.totalDownloadBytes) : '') : '';
    }
  }
  const renderAll = () => { for (const node of owned.values()) render(node); };
  const create = (tag, className, text) => { const node = document.createElement(tag); node.className = className; if (text) node.textContent = text; return node; };
  function entry(id, kind) {
    const root = create('div', `extension_container lj-host-entry lj-host-${kind}`); root.id = id;
    // LJ-HOST-DRAWER-20261102: the host owns the collapsed settings drawer; the wand keeps only the app opener.
    let content = root;
    const actions = [['open', '打开 Living Japan', 'fa-torii-gate', open]];
    if (kind === 'settings') {
      const drawer = create('div', 'inline-drawer');
      const header = create('div', 'inline-drawer-toggle inline-drawer-header');
      const icon = create('div', 'inline-drawer-icon fa-solid fa-circle-chevron-down down'); icon.setAttribute('aria-hidden', 'true');
      header.append(create('strong', '', 'Living Japan'), create('span', 'lj-host-badge'), icon);
      content = create('div', 'inline-drawer-content');
      content.append(create('div', 'lj-host-description', '写作资料与地区资料包'));
      drawer.append(header, content); root.append(drawer);
      actions.push(['packages', '地区资料包', 'fa-box-open', () => summary.packs.available ? onPackUpdate() : openPackages()]);
      actions.push(['update', '更新并刷新页面', 'fa-rotate-right', onProgramUpdate]);
    }
    const error = create('div', 'lj-host-error'); error.hidden = true; error.setAttribute('role', 'alert');
    for (const [action, text, icon, callback] of actions) {
      const button = create('button', kind === 'wand' ? 'list-group-item flex-container flexGap5 lj-host-button' : 'menu_button menu_button_icon lj-host-button');
      button.type = 'button'; button.setAttribute('data-lj-host-action', action);
      const glyph = create('i', `fa-solid ${icon}${kind === 'wand' ? ' extensionsMenuExtensionButton' : ''}`); glyph.setAttribute('aria-hidden', 'true');
      button.append(glyph, create('span', '', text));
      button.addEventListener('click', () => {
        error.hidden = true;
        const failed = reason => { error.textContent = String(reason?.message || reason); error.hidden = false; };
        try { Promise.resolve(callback?.()).catch(failed); } catch (reason) { failed(reason); }
      });
      if (kind === 'wand') {
        const dot = create('span', 'lj-host-update-dot'); dot.setAttribute('aria-hidden', 'true'); button.append(dot);
      } else if (action === 'packages') {
        const count = create('span', 'lj-host-pack-count'); count.dataset.updateTrack = 'packs'; button.append(count);
      }
      if (action === 'update') {
        const box = create('div', 'lj-host-update-box'); box.dataset.updateTrack = 'program';
        box.append(create('strong', '', '本体有可用更新'), button); content.append(box);
      } else content.append(button);
    }
    content.append(error); render(root); return root;
  }
  function mount() {
    if (destroyed) return;
    for (const [parentId, id, kind] of [['extensionsMenu', 'living-japan-wand-entry', 'wand'], ['extensions_settings', 'living-japan-settings-entry', 'settings']]) {
      const parent = document.getElementById(parentId); if (!parent) continue;
      let node = owned.get(id);
      if (node?.parentNode === parent) continue;
      document.getElementById(id)?.remove(); node?.remove();
      node = entry(id, kind); owned.set(id, node); parent.append(node);
    }
    if (!observer) return;
    observer.disconnect();
    const parents = [...owned.values()].filter(node => node.isConnected).map(node => node.parentNode);
    if (parents.length < 2) {
      observer.observe(document.body || document.documentElement, {childList:true, subtree:true});
    } else {
      const watched = new Set();
      for (let parent of parents) while (parent && !watched.has(parent)) {
        watched.add(parent);
        observer.observe(parent, {childList:true});
        parent = parent.parentElement;
      }
    }
  }
  const Observer = document.defaultView?.MutationObserver || globalThis.MutationObserver;
  const view = document.defaultView;
  let scheduled = false;
  const observer = Observer ? new Observer(() => {
    if (scheduled || (owned.size === 2 && [...owned.values()].every(node => node.isConnected && node.parentNode?.id === (node.id === 'living-japan-wand-entry' ? 'extensionsMenu' : 'extensions_settings')))) return;
    scheduled = true;
    const refresh = () => { scheduled = false; mount(); };
    if (view?.requestAnimationFrame) view.requestAnimationFrame(refresh); else queueMicrotask(refresh);
  }) : null;
  const ready = context.eventTypes?.APP_READY || context.event_types?.APP_READY;
  if (ready) context.eventSource?.on?.(ready, mount);
  mount();
  const unsubscribeTheme = store?.subscribe?.(updateTheme);
  media?.addEventListener?.('change', updateTheme);
  function destroy() {
    if (destroyed) return; destroyed = true; observer?.disconnect(); unsubscribeTheme?.(); media?.removeEventListener?.('change', updateTheme);
    if (ready) { const off = context.eventSource?.off || context.eventSource?.removeListener; off?.call(context.eventSource, ready, mount); }
    for (const node of owned.values()) node.remove(); owned.clear();
    if (registrations.get(document) === destroy) registrations.delete(document);
  }
  destroy.setUpdateSummary = value => { summary = value; renderAll(); };
  registrations.set(document, destroy); return destroy;
}
