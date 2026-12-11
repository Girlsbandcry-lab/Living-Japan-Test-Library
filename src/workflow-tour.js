import { readThemePreference } from './ui-preferences.js';
import * as chapterContent from '../ui/workflow-chapters.js';

// LJ-WORKFLOW-TOUR-20261204: refreshed v20261204 formal release tour with role routes, celebration card and hidden-tips chapter.
export const WORKFLOW_TOUR_VERSION = '20261204-workflow-2';

export function createWorkflowOffer({ store, start }) {
  let pending = null;
  return function offer(afterClose) {
    if (pending) return pending;
    if (store.read().extensionUi?.workflowTour?.seenVersion === WORKFLOW_TOUR_VERSION) return Promise.resolve(false);
    pending = (async () => {
      if ((await start('all', afterClose)) !== true) return false;
      await store.update(data => {
        data.extensionUi ||= {};
        data.extensionUi.workflowTour = { ...data.extensionUi.workflowTour, seenVersion: WORKFLOW_TOUR_VERSION };
      });
      return true;
    })().finally(() => { pending = null; });
    return pending;
  };
}

export function createWorkflowTourHost({ baseUrl, store, layout = () => 'desktop', onOpen, onClose, document: doc = globalThis.document } = {}) {
  let active = null, lastRole = null;
  const view = doc.defaultView;
  const roleChoices = [
    ['user', '我是用户', '几分钟认熟路：怎么开关小山雀、看懂自动跟场与小日历、在地图找店，看看 AI 动笔前能拿到什么。'],
    ['author', '我是作者', '走完日常用法后，再亲手给店铺写一段常驻正文、挂上雨天通用词条，核对整套注入效果。'],
  ];
  const button = (text, action) => {
    const node = doc.createElement('button');
    node.type = 'button'; node.textContent = text;
    node.addEventListener('click', action);
    return node;
  };

  function close(resume = true) {
    const run = active;
    if (!run) return;
    active = null;
    view.clearTimeout(run.timer);
    // Explicitly skipping the invitation counts as seen; a failed launch or teardown does not.
    run.settle(resume !== false && Boolean(run.afterClose));
    run.panel.close(); run.panel.remove();
    if (run.previousFocus?.isConnected) run.previousFocus.focus({ preventScroll: true });
    if (resume !== false) {
      run.afterClose?.();
      onClose?.();
    }
  }

  function roleForChapter(chapter) {
    const roles = roleChoices.map(([role]) => role).filter(role => chapterContent.workflowChapters(chapter, role).length);
    if (roles.length === 1) return roles[0];
    const storedMode = store.read().extensionUi?.interfaceMode;
    const mode = view.LivingJapanBridge?.interfacePreferences?.getMode(storedMode) ?? storedMode;
    return lastRole || (mode === 'simple' ? 'user' : 'author');
  }

  function loadRoute(run, role) {
    if (active !== run || run.role) return;
    run.role = role; lastRole = role;
    const loading = doc.createElement('div'); loading.className = 'lj-workflow-loading';
    const note = doc.createElement('p'); note.setAttribute('role', 'status'); note.textContent = '正在准备示例工作区和操作演示…';
    loading.append(note, button('结束本章导览', close));
    const frame = doc.createElement('iframe'); frame.title = 'Living Japan 完整流程演示 · 示例资料';
    const url = new URL('ui/workflow-tour.html', baseUrl);
    const mode = layout();
    const roleBounds = run.panel.querySelector('.lj-workflow-role') && run.panel.getBoundingClientRect();
    run.panel.dataset.layout = mode;
    url.searchParams.set('scope', run.scope); url.searchParams.set('layout', mode);
    url.searchParams.set('role', role); url.searchParams.set('theme', run.dark ? 'night' : 'day');
    frame.src = url.href;
    frame.addEventListener('lj-workflow-ready', () => {
      if (active !== run) return;
      view.clearTimeout(run.timer);
      loading.hidden = true; frame.hidden = false;
      run.settle(true);
      frame.focus();
    });
    frame.addEventListener('lj-workflow-exit', () => { if (active === run) close(); });
    frame.addEventListener('lj-workflow-error', () => {
      if (active !== run) return;
      view.clearTimeout(run.timer);
      loading.hidden = true; frame.hidden = false;
      run.settle(false);
    });
    frame.addEventListener('lj-workflow-complete', event => {
      if (active !== run || run.scope !== 'all' || event.detail?.role !== role) return;
      void store.update(data => {
        data.extensionUi ||= {};
        const previous = data.extensionUi.workflowTour;
        data.extensionUi.workflowTour = { ...previous, completedRoles: { ...previous?.completedRoles, [role]: WORKFLOW_TOUR_VERSION } };
      }).catch(error => { note.textContent = error.message; });
    });
    run.panel.replaceChildren(loading, frame);
    if (roleBounds && !view.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const deck = run.panel.getBoundingClientRect();
      run.panel.animate([
        { width: roleBounds.width + 'px', height: roleBounds.height + 'px' },
        { width: deck.width + 'px', height: deck.height + 'px' },
      ], { duration: 190, easing: 'cubic-bezier(.2,.65,.25,1)' });
    }
    run.timer = view.setTimeout(() => {
      if (active !== run) return;
      note.textContent = '演示未能打开。请结束本章后，从「设置 → 常用设置」或「设置 → 资料与管理 → 完整流程演示」重试。';
      loading.hidden = false; frame.hidden = true;
      run.settle(false);
    }, 45000);
  }

  function askRole(run) {
    const root = doc.createElement('section'); root.className = 'lj-workflow-role';
    const kicker = doc.createElement('p'); kicker.className = 'lj-workflow-role-kicker'; kicker.textContent = 'Living Japan · 新手互动导览（独立示例工作区，不改你的存档）';
    const title = doc.createElement('h1'); title.id = 'lj-workflow-role-title'; title.textContent = '先选一下：你平时主要怎么用？';
    run.panel.setAttribute('aria-labelledby', title.id);
    const actions = doc.createElement('div'); actions.className = 'lj-workflow-role-actions';
    for (const [role, name, description] of roleChoices) {
      const option = doc.createElement('div'); option.className = 'lj-workflow-role-option';
      const help = doc.createElement('p'); help.id = 'lj-workflow-role-help-' + role; help.textContent = description;
      const choose = button(name, () => {
        run.panel.removeAttribute('aria-labelledby');
        loadRoute(run, role);
      });
      choose.dataset.workflowRole = role; choose.setAttribute('aria-describedby', help.id);
      option.append(choose, help); actions.append(option);
    }
    const exit = button('先跳过，以后在设置里看', close); exit.dataset.workflowRoleExit = '';
    root.append(kicker, title, actions, exit); run.panel.append(root);
    return actions.querySelector('button');
  }

  function start(scope = 'all', afterClose) {
    if (active) return active.opening;
    if (!doc.getElementById('lj-workflow-host-style')) {
      const link = doc.createElement('link'); link.id = 'lj-workflow-host-style'; link.rel = 'stylesheet';
      link.href = new URL('src/workflow-tour.css', baseUrl).href; doc.head.append(link);
    }
    const previousFocus = doc.activeElement;
    const panel = doc.createElement('dialog'); panel.id = 'living-japan-workflow-tour';
    panel.setAttribute('aria-label', 'Living Japan 完整流程演示');
    const preference = readThemePreference(store.read());
    const dark = preference === 'night' || (preference === 'auto' && view.matchMedia?.('(prefers-color-scheme: dark)')?.matches);
    panel.dataset.theme = dark ? 'dark' : 'light';
    const run = { panel, previousFocus, scope, dark, afterClose, role: null, timer: null };
    run.opening = new Promise(resolve => { run.settle = resolve; });
    active = run;
    panel.addEventListener('cancel', event => { event.preventDefault(); close(); });
    panel.addEventListener('click', event => event.stopPropagation());
    panel.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
    });
    const first = scope === 'all' ? askRole(run) : null;
    doc.body.append(panel); panel.showModal();
    if (first) first.focus(); else loadRoute(run, roleForChapter(scope));
    onOpen?.();
    return run.opening;
  }

  const offer = createWorkflowOffer({ store, start });
  return { start, offer, close, destroy: () => close(false), isOpen: () => Boolean(active) };
}
