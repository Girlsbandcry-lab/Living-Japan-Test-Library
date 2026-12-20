import { DEFAULT_PACKS, regionPackName } from './region-pack-labels.js';
import { readThemePreference } from './ui-preferences.js';

// LJ-REGION-PACK-PANEL-20261031: public downloads have their own live progress and never write personal settings.
const PHASES = { preparing: '正在准备下载', downloading: '正在下载', saving: '正在保存', verifying: '正在校验', paused: '下载已暂停', error: '下载未完成', ready: '下载与校验完成' };
PHASES.awaitingApply = '已下载 · 待应用';
const activeOperation = operation => Boolean(operation && !['paused', 'error', 'ready', 'awaitingApply'].includes(operation.phase));
export const formatDownloadBytes = value => Number.isFinite(value) ? value >= 1_000_000 ? `${(value / 1_000_000).toFixed(1)} MB` : value >= 1_000 ? `${(value / 1_000).toFixed(1)} kB` : `${Math.max(0, value)} B` : '待公布';
const publicVersion = value => value && !/[a-f0-9]{12,}/i.test(String(value)) ? String(value) : '';
const publicError = value => /[a-f0-9]{12,}|https?:|(?:data|src)\/|common|chunk/i.test(String(value)) ? '资料下载未完成，请重试。' : String(value || '');

export function createRegionPackPanel({ manager, store, onChangePackages = (operation,token) => operation(token), isWorkspaceOpen = () => false, onContinue, closeWorkspace, boards = [], getBoard = () => 'japan', isJapanBoard = () => getBoard() === 'japan', onSelectBoard, document = globalThis.document } = {}) {
  if (!manager?.getState || !document?.body) throw new TypeError('资料包页面需要下载管理器与页面');
  if (!document.getElementById('living-japan-pack-panel-styles')) {
    const link = document.createElement('link'); link.id = 'living-japan-pack-panel-styles'; link.rel = 'stylesheet';
    link.href = new URL('./region-pack-panel.css', import.meta.url).href; (document.head || document.documentElement).append(link);
  }
  const make = (tag, className = '', text = '') => { const node = document.createElement(tag); node.className = className; node.textContent = text; return node; };
  const button = (text, action, handler, className = '') => {
    const node = make('button', className, text); node.type = 'button'; node.setAttribute('data-pack-action', action);
    node.addEventListener('click', handler); return node;
  };
  const dialog = make('dialog', 'lj-pack-dialog'); dialog.id = 'living-japan-region-pack-panel'; dialog.hidden = true;
  dialog.setAttribute('data-lj-region-panel', '');
  dialog.setAttribute('aria-labelledby', 'lj-pack-heading'); dialog.setAttribute('aria-modal', 'true'); dialog.setAttribute('role', 'dialog');
  const header = make('header', 'lj-pack-header'), heading = make('h2', '', '地区资料包'); heading.id = 'lj-pack-heading'; heading.tabIndex = -1;
  const headingText = make('div'), headingNote = make('p', 'lj-pack-header-note'); headingText.append(heading, headingNote);
  const close = button('×', 'close', () => { void requestClose(); }, 'lj-pack-close'); close.setAttribute('aria-label', '关闭地区资料包页面'); header.append(headingText, close);
  const content = make('div', 'lj-pack-content'), intro = make('section', 'lj-pack-intro');
  const introTitle = make('strong'), introText = make('p'); intro.append(introTitle, introText);
  const notice = make('div', 'lj-pack-notice'); notice.setAttribute('data-pack-notice', ''); notice.setAttribute('role', 'status');
  const error = make('div', 'lj-pack-error'); error.hidden = true; error.setAttribute('role', 'alert');
  const toolbar = make('div', 'lj-pack-toolbar'), refresh = button('检查可下载版本', 'refresh', () => { void refreshCatalog(); }, 'lj-pack-secondary');
  const batch = button('下载所选', 'download-selected', () => enqueue([...selected]), 'lj-pack-primary');
  const enableAll = button('全选启用', 'enable-all', () => {
    for (const id of availableToEnable()) switchChanges.set(id, true);
    render();
  }, 'lj-pack-secondary');
  toolbar.append(make('span', '', '日本地区资料包 · 首都圈与各大区'), refresh, batch, enableAll);
  const banner = make('section', 'lj-pack-update-banner');
  banner.setAttribute('data-update-track','packs');
  const bannerCopy = make('div'), bannerTitle = make('strong'), bannerNote = make('p');
  const updateAll = button('', 'update-all', () => enqueue((state.updates?.items || []).map(item => item.id), true), 'lj-pack-primary');
  bannerCopy.append(bannerTitle, bannerNote); banner.append(bannerCopy, updateAll);
  const list = make('div', 'lj-pack-list');
  const boardBar = make('section', 'lj-pack-boards'), boardLabel = make('label', '', '当前板块');
  const boardSelect = make('select'); boardSelect.id = 'living-japan-active-board'; boardLabel.htmlFor = boardSelect.id;
  function focusBoardControl() {
    const compact = document.defaultView?.matchMedia?.('(max-width: 600px), (max-height: 450px)').matches;
    (compact ? heading : boardSelect).focus?.({ preventScroll:true });
  }
  const useBoard = button('切换板块', 'switch-board', () => { void switchBoard(); }, 'lj-pack-primary');
  function setBoards(next) {
    boards = next;
    boardSelect.replaceChildren();
    const groups = new Map();
    for (const board of boards) {
    let group = groups.get(board.period);
    if (!group) { group = make('optgroup'); group.label = board.period; groups.set(board.period, group); boardSelect.append(group); }
    const option = make('option', '', board.year ? board.name + ' · ' + board.year : board.name);
      option.value = board.id; group.append(option);
    }
    boardSelect.value = getBoard();
  }
  setBoards(boards);
  boardSelect.addEventListener('change', () => render());
  boardBar.append(boardLabel, boardSelect, useBoard);
  const localInfo = make('p', 'lj-pack-board-note', '底图已就绪。此板块的地点、词条与个人修改单独保存。');
  content.append(boardBar, localInfo, intro, notice, error, banner, toolbar, list);
  const footer = make('footer', 'lj-pack-footer'), footerText = make('p', '', '关掉此窗口后会继续下载，请保持酒馆标签页打开。下载慢或反复中断时，可尝试开启代理后继续下载，已保存的完整分块会复用。');
  const continueButton = button('开始使用', 'continue', () => { void continueToApp(); }, 'lj-pack-primary');
  const applyEnabledButton = button('应用更改', 'apply-enabled', () => { void applyEnabled(); }, 'lj-pack-primary');
  const applyDownloadsButton = button('应用已下载资料', 'apply-downloads', () => { void applyDownloads(); }, 'lj-pack-primary');
  const footerActions = make('div', 'lj-pack-footer-actions');
  footerActions.append(continueButton, applyEnabledButton, applyDownloadsButton);
  footer.append(footerText, footerActions); dialog.append(header, content, footer); document.body.append(dialog);
  let state = manager.getState(), required = false, focusId = 'metro', busy = false, changingActive = false, refreshing = false, destroyed = false, lastFocus = null, pendingRemoval = null;
  let viewingPackUpdates = false, viewingRegions = false, ownError = '', refreshPromise = null, switchingBoard = false, shownBoard = getBoard();
  // HD-QUESTIONNAIRE-PACKS · 借用本体的资料管理，切换资料时临时收起面板不算返回。
  let onReturn = null, returnAfterChange = false, returnLabel = '';
  const cards = new Map();
  // LJ-DOWNLOAD-QUEUE-20261118: queued transfers belong to the tab, independent of the dialog.
  const queue = new Map(), selected = new Set(), recent = new Map(), switchChanges = new Map();
  let currentId = null, dismissCount = 0, draining = false, closeAfterDownload = false;
  const view = document.defaultView || globalThis, media = view.matchMedia?.('(prefers-color-scheme: dark)');
  function updateTheme() {
    const theme = dialog.dataset.deskTheme || readThemePreference(store?.read?.() || {});
    dialog.setAttribute('data-theme', theme === 'night' || (theme === 'auto' && media?.matches) ? 'night' : 'day');
  }
  function entryList() {
    // LJ-R49-REGION-COMPONENT: optional data is displayed inside its base region.
    const entries = new Map(DEFAULT_PACKS.map(([id, name, description]) => [id, { id, name, description }]));
    const hidden = new Set(['common', ...(state.catalog?.packages || []).filter(entry => entry.internal || entry.hidden).map(entry => entry.id)]);
    for (const entry of state.catalog?.packages || []) if (!hidden.has(entry.id)) entries.set(entry.id, { ...entries.get(entry.id), ...entry });
    for (const [id, value] of Object.entries(state.packages || {})) if (!hidden.has(id) && !entries.has(id)) entries.set(id, {
      id, optionalFor: value.optionalFor, name: regionPackName(id) || id,
    });
    for (const id of hidden) entries.delete(id);
    const all = [...entries.values()];
    return all.filter(entry => !entry.optionalFor).flatMap(parent => [parent, ...all.filter(entry => entry.optionalFor === parent.id)]);
  }
  function desiredEnabled(id) { return switchChanges.get(id) ?? Boolean(state.packages?.[id]?.enabled); }
  function availableToEnable() {
    return entryList().map(({id}) => id)
      .filter(id => state.packages?.[id]?.installed && state.packages[id].usable && !desiredEnabled(id));
  }
  function toggleEnabled(id) {
    const enabled = !desiredEnabled(id);
    if (enabled === Boolean(state.packages[id]?.enabled)) switchChanges.delete(id);
    else switchChanges.set(id, enabled);
    render();
  }
  function createCard(entry) {
    const id = entry.id, root = make('section', entry.optionalFor ? 'lj-pack-component' : 'lj-pack-card'); root.setAttribute('data-pack-id', id); root.setAttribute('tabindex', '-1');
    const top = make('div', 'lj-pack-card-top'), names = make('div'), name = make(entry.optionalFor ? 'h4' : 'h3'), description = make('p', 'lj-pack-description'), badge = make('span', 'lj-pack-badge');
    name.id = 'lj-pack-name-' + id; root.setAttribute('aria-labelledby', name.id);
    names.append(name, description); top.append(names, badge);
    const details = make('p', 'lj-pack-details');
    const progressBox = make('div', 'lj-pack-progress-box'), phase = make('div', 'lj-pack-phase'), progress = make('progress'), count = make('div', 'lj-pack-count');
    phase.setAttribute('data-pack-phase', id); progress.setAttribute('data-pack-progress', id); progress.setAttribute('aria-label', `${entry.name}下载进度`);
    progressBox.append(phase, progress, count);
    const actions = make('div', 'lj-pack-actions');
    const install = button('下载', `install:${id}`, () => enqueue([id]), 'lj-pack-primary');
    const select = make('input'); select.type = 'checkbox'; select.setAttribute('data-pack-select', id);
    const selectLabel = make('label', 'lj-pack-select');
    selectLabel.append(select, make('span', '', '选入批量'));
    select.addEventListener('change', () => { if (select.checked) selected.add(id); else selected.delete(id); render(); });
    const enable = button('暂停使用', `enable:${id}`, () => toggleEnabled(id), 'lj-pack-secondary');
    const remove = button('移除下载', `remove:${id}`, () => { pendingRemoval = id; render(); }, 'lj-pack-text-button');
    const cancel = button('取消下载', `cancel:${id}`, () => {
      if (queue.delete(id)) render();
      else manager.cancel(id);
    }, 'lj-pack-secondary');
    actions.append(install, selectLabel, enable, cancel, remove);
    const confirm = make('div', 'lj-pack-confirm'), confirmText = make('p', '', '移除这份公共下载？个人正文、开关与收藏都会保留。');
    const confirmRemove = button('确认移除', `confirm-remove:${id}`, () => {
      pendingRemoval = null;
      // LJ-R28-INACTIVE-PACK: removing a download outside the active dependency tree preserves the open workspace.
      void mutate(token => manager.remove(id, token), isJapanBoard() && manager.removalChangesActive(id));
    }, 'lj-pack-danger');
    confirm.append(confirmText, confirmRemove, button('保留', `keep:${id}`, () => { pendingRemoval = null; render(); }, 'lj-pack-secondary'));
    root.append(top, details, progressBox, actions, confirm);
    (entry.optionalFor ? cards.get(entry.optionalFor).root : list).append(root);
    const card = { root, name, description, badge, details, progressBox, phase, progress, count, install, selectLabel, select, enable, remove, cancel, confirm, confirmRemove };
    cards.set(id, card); return card;
  }
  function render() {
    if (destroyed) return;
    updateTheme();
    const operation = state.operation, locked = busy || draining || changingActive || activeOperation(operation);
    const awaiting = new Set(state.pendingActivation);
    const entries = entryList(), ready = Boolean(state.ready);
    const japan = isJapanBoard();
    const showPacks = japan || viewingPackUpdates || viewingRegions;
    dialog.dataset.localBoard = String(!showPacks);
    boardBar.hidden = !boards.length || Boolean(onReturn);
    if (shownBoard !== getBoard()) { shownBoard = getBoard(); boardSelect.value = shownBoard; }
    useBoard.disabled = switchingBoard || busy || changingActive || !boardSelect.value || boardSelect.value === shownBoard;
    boardSelect.disabled = switchingBoard || busy || changingActive;
    localInfo.hidden = showPacks || !boards.length;
    toolbar.hidden = list.hidden = !showPacks;
    const updates = state.updates, pending = updates?.items || [];
    banner.hidden = !showPacks || !updates?.available;
    if (!banner.hidden) {
      bannerTitle.textContent = (onReturn ? pending.length + ' 项可更新' : pending.map(item => item.name).join('、')) +
        (Number.isFinite(updates.totalDownloadBytes) ? (onReturn ? ' · 全部更新需下载 ' : ' · 本次下载 ') + formatDownloadBytes(updates.totalDownloadBytes) : '');
      bannerNote.textContent = onReturn ? '' : updates.changelog?.[0]?.summary || '';
      bannerNote.hidden = !bannerNote.textContent;
      updateAll.textContent = '一键更新全部（' + pending.length + '）';
      updateAll.disabled = locked || refreshing;
    }
    footerText.hidden = !showPacks;
    for (const id of switchChanges.keys()) {
      if (!state.packages?.[id]?.installed) switchChanges.delete(id);
    }
    applyEnabledButton.hidden = !switchChanges.size;
    applyEnabledButton.disabled = locked;
    applyDownloadsButton.hidden = !showPacks || !awaiting.size;
    applyDownloadsButton.disabled = locked;
    enableAll.hidden = availableToEnable().length < 2;
    enableAll.disabled = locked;
    intro.hidden = !japan || !required;
    const canEnable = entries.some(entry => {
      const saved = state.packages?.[entry.id];
      return !entry.optionalFor && saved?.installed && saved.usable && !saved.enabled;
    });
    introTitle.textContent = ready ? '地区资料已准备好' : canEnable ? '启用已下载的地区' : '选择起始地区';
    introText.textContent = ready ? '现在可以进入活点地图，查找地点并使用已下载资料。' : canEnable ? '启用任一已下载的地区，即可开始使用。' : '下载并启用任一地区即可开始，默认推荐首都圈。';
    if (state.legacyMetroDownloadRequired && !ready && !canEnable) {
      introTitle.textContent = '请重新下载首都圈资料';
      introText.textContent = state.legacyMetroCleanupError
        ? '首都圈地图需要更新为正式版资料。'
        : '旧测试版地图资料已清理。请在下方「首都圈」一栏下载正式版，完成后即可开始使用。';
    }
    notice.textContent = !state.sourceUrl ? '地区下载源尚未配置，当前不能下载。已有公共下载与个人资料不会改变。' : refreshing ? '正在读取可下载版本…' : !state.loaded ? '地区安装记录尚未成功读取。' : !state.catalog ? '点击「检查可下载版本」查看地区资料。' : '';
    if(busy && changingActive && operation?.phase === 'ready') notice.textContent = '资料已保存，正在载入地区资料…';
    if(operation?.cleanupError) notice.textContent = '资料已更新。下次打开或管理地区包时会继续清理旧文件。';
    notice.hidden = !showPacks || !notice.textContent;
    const cleanupHint = japan && state.legacyMetroCleanupError ? '旧地区资料未清理完，请刷新酒馆页面重试。' : '';
    error.textContent = [publicError(ownError), cleanupHint].filter(Boolean).join(' ');
    error.hidden = !error.textContent;
    refresh.disabled = refreshing || locked || !state.sourceUrl;
    continueButton.hidden = !onReturn && !required && japan;
    continueButton.textContent = onReturn ? (switchChanges.size ? '应用并返回' : returnLabel) : japan ? '开始使用' : '进入此板块';
    continueButton.disabled = !onReturn && ((japan && !ready) || switchingBoard || locked);
    footerActions.hidden = continueButton.hidden && applyEnabledButton.hidden && applyDownloadsButton.hidden;
    const visibleIds = new Set(entries.map(entry => entry.id)), parents = new Set(entries.map(entry => entry.optionalFor).filter(Boolean));
    for (const [id, card] of cards) if (!visibleIds.has(id)) { card.root.remove(); cards.delete(id); }
    for (const entry of entries) {
      const card = cards.get(entry.id) || createCard(entry), saved = state.packages?.[entry.id], installed = saved?.installed;
      const pendingCommit = awaiting.has(entry.id), latest = operation?.packId === entry.id ? operation : recent.get(entry.id);
      const current = latest?.phase === 'awaitingApply' && !pendingCommit && !draining ? null : latest;
      const downloading = activeOperation(current);
      const queued = queue.has(entry.id), processing = currentId === entry.id || downloading;
      const available = Boolean(entry.manifestUrl && state.sourceUrl), update = Boolean(installed && (state.updates ? state.updates.items.some(item => item.id === entry.id) : entry.version && entry.version !== installed.version));
      const retry = Boolean(saved?.pending || (installed && saved.usable === false) || ['paused', 'error'].includes(current?.phase));
      card.root.setAttribute('data-focus', String(entry.id === focusId));
      card.root.setAttribute('data-has-update', String(update));
      card.root.setAttribute('data-has-components', String(parents.has(entry.id)));
      card.root.setAttribute('data-featured', String(required && entry.id === 'metro'));
      const reserve=entry.optionalFor && entry.id===entry.optionalFor+'-reserve';
      card.name.textContent = reserve ? '街角储备（选装）' : entry.name;
      card.description.textContent = reserve ? '用于地图、目录、中段搜索和作品抽提。' : entry.coverage?.description || entry.description || '';
      card.description.hidden = !card.description.textContent;
      const problem = saved?.problem;
      const problemLabel = problem === 'missing_blocks' ? '本地分块缺失' : '本地分块损坏';
      const missingParent = installed && entry.optionalFor && !state.packages?.[entry.optionalFor]?.installed;
      const parentName = entry.optionalFor && (cards.get(entry.optionalFor)?.name.textContent || '基础地区');
      const waitingForParent = entry.optionalFor && saved?.enabled && saved.active === false && !state.packages?.[entry.optionalFor]?.active;
      const enabledLabel = missingParent ? '等待安装' + parentName : waitingForParent ? '等待启用' + parentName : saved?.enabled ? '已启用' : '已下载 · 未启用';
      card.badge.textContent = queued ? '等待下载' : downloading ? PHASES[current.phase] : pendingCommit || current?.phase === 'awaitingApply' ? PHASES.awaitingApply : switchChanges.has(entry.id) ? (desiredEnabled(entry.id) ? '待启用' : '待停用') : installed ? problem ? problemLabel : saved.usable === false && !waitingForParent && !missingParent ? '需要重新下载' : update && !onReturn ? '有新版本 · 本次 ' + formatDownloadBytes(updates?.downloads?.[entry.id]) : enabledLabel : retry ? '下载未完成' : '未下载';
      card.badge.setAttribute('data-status', downloading ? 'working' : installed && saved.enabled && saved.usable && !waitingForParent ? 'ready' : 'idle');
      const version = publicVersion((update && !onReturn) || !installed ? entry.version : installed.version);
      const detail = version ? [(onReturn && installed ? '已装 ' : '版本 ') + version] : [];
      if (onReturn && update && !problem && !pendingCommit) {
        const offered = publicVersion(entry.version);
        detail.push((offered ? '可更新至 ' + offered : '有新版本') + ' · 下载 ' + formatDownloadBytes(updates?.downloads?.[entry.id]));
      }
      const ownBytes = entry.ownDownloadBytes ?? installed?.bytes;
      if (entry.optionalFor && Number.isFinite(ownBytes)) detail.push('选装资料 ' + formatDownloadBytes(ownBytes));
      if (problem) detail.push('可从本地离线源重装，或重新运行安装工具修复');
      const downloadBytes = state.updates?.downloads?.[entry.id];
      if (!missingParent && (!installed || (retry && !update)) && (!entry.optionalFor || ownBytes !== downloadBytes)) detail.push(`本次下载 ${formatDownloadBytes(downloadBytes)}`);
      card.details.textContent = detail.join(' · ');
      card.install.hidden = pendingCommit || Boolean(missingParent || (installed && !update && !retry));
      card.install.textContent = problem ? '重新安装资料' : current?.phase === 'error' ? '重试下载' : installed?.schemaVersion === 1 && !saved.pending ? '更新地区资料' : retry ? '继续下载' : update ? '下载更新' : entry.id === 'metro' && required ? '下载首都圈资料' : '下载';
      card.install.disabled = busy || processing || queued || !state.loaded || !available;
      card.selectLabel.hidden = card.install.hidden || card.install.disabled;
      card.select.setAttribute('aria-label', '选入批量下载：' + entry.name);
      if (card.selectLabel.hidden) selected.delete(entry.id);
      card.select.checked = selected.has(entry.id);
      card.enable.hidden = !installed;
      card.enable.disabled = locked || (!desiredEnabled(entry.id) && !switchChanges.has(entry.id) && saved?.usable === false);
      card.enable.textContent = desiredEnabled(entry.id) ? '停用资料' : '启用资料';
      card.enable.setAttribute('data-staged', String(switchChanges.has(entry.id)));
      card.remove.hidden = !installed && !saved?.pending; card.remove.disabled = locked;
      card.cancel.hidden = !queued && (!downloading || current.applying); card.cancel.disabled = false;
      card.cancel.textContent = queued ? '移出队列' : '取消下载';
      card.confirm.hidden = pendingRemoval !== entry.id; card.confirmRemove.disabled = locked;
      card.progressBox.hidden = !current || (!saved?.installed && current.phase === 'ready');
      if (current) {
        const total = Number(current.downloadTotalBytes) || 0, received = Number(current.downloadedBytes) || 0;
        card.phase.textContent = PHASES[current.phase] || '正在处理';
        if (current.phase === 'error' && current.error) {
          const failedName = current.failedPackId === 'common' ? '公共资料包' : entries.find(item=>item.id===current.failedPackId)?.name;
          card.phase.textContent = [failedName, card.phase.textContent, publicError(current.error)].filter(Boolean).join(' · ');
        }
        if (total > 0) { card.progress.max = total; card.progress.value = Math.min(total, Math.max(0, received)); }
        else { card.progress.max = 1; if(current.phase === 'ready') card.progress.value = 1; else card.progress.removeAttribute('value'); }
        const percentage = total > 0 ? `${Math.min(100, received / total * 100).toFixed(0)}% · ` : current.phase === 'ready' ? '100% · ' : '';
        card.count.textContent = `${percentage}已下载 ${formatDownloadBytes(received)}${total > 0 ? ` / ${formatDownloadBytes(total)}` : ''}`;
        card.progress.setAttribute('aria-valuetext', `${card.phase.textContent}；${card.count.textContent}`);
      }
    }
    for (const id of selected) if (!visibleIds.has(id)) selected.delete(id);
    batch.textContent = selected.size ? `下载所选（${selected.size}）` : '下载所选';
    batch.disabled = !selected.size || busy;
  }
  async function switchBoard() {
    if (onReturn || useBoard.disabled || !onSelectBoard) return;
    const target = boardSelect.value, visible = !dialog.hidden, previousDismiss = dismissCount;
    viewingPackUpdates = viewingRegions = false; switchingBoard = true; ownError = ''; render();
    if (visible) {
      if (dialog.open && typeof dialog.close === 'function') dialog.close();
      dialog.removeAttribute('open'); dialog.hidden = true;
    }
    try {
      const changed = await onSelectBoard(target);
      if (changed !== false) {
        required = isJapanBoard() && !manager.getState().ready;
        if (isJapanBoard() && !manager.getState().catalog) void refreshCatalog();
      }
    } catch (reason) { ownError = reason.message || String(reason); }
    finally {
      switchingBoard = false; boardSelect.value = getBoard(); state = manager.getState(); render();
      if (visible && !destroyed && previousDismiss === dismissCount) {
        dialog.hidden = false;
        if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); } else dialog.setAttribute('open', '');
        focusBoardControl();
      }
    }
  }
  async function enqueue(ids, updatesOnly = false) {
    if (onReturn && switchChanges.size && !(await applyEnabled())) return;
    for (const id of ids) {
      const card = cards.get(id);
      if (card && !card.install.disabled && (updatesOnly || !card.install.hidden) && !queue.has(id)) {
        selected.delete(id);
        queue.set(id, updatesOnly);
      }
    }
    render();
    if (!currentId && !busy) void drain();
  }
  function* queuedDownloads() {
    while (queue.size && !destroyed) {
      const [id, updatesOnly] = queue.entries().next().value;
      queue.delete(id);
      if (updatesOnly && !state.updates?.items.some(item => item.id === id)) continue;
      currentId = id;
      render();
      yield id;
      currentId = null;
    }
  }

  function applyPackageChange(commit, token) {
    if (!isJapanBoard()) return commit();
    return changeActive(commit, token);
  }

  async function drain() {
    if (draining || busy || !queue.size) return;
    draining = true;
    ownError = '';
    render();
    try {
      await manager.installBatch(queuedDownloads(), (commit, token) => {
        if (destroyed || (dialog.hidden && isJapanBoard() && isWorkspaceOpen())) return false;
        return applyPackageChange(commit, token);
      });
    } catch (reason) {
      ownError = String(reason?.message || reason);
    } finally {
      draining = false;
      currentId = null;
      state = manager.getState();
      render();
      if (!destroyed && queue.size) void drain();
      else if (closeAfterDownload && !destroyed) { closeAfterDownload = false; void requestClose(); }
    }
  }
  async function changeActive(operation,token) {
    const visible = !dialog.hidden, previousControl = document.activeElement, previousDismiss = dismissCount;
    const restore = () => {
      if (!visible || destroyed || previousDismiss !== dismissCount) return;
      dialog.hidden = false;
      if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); } else dialog.setAttribute('open', '');
    };
    changingActive = true;
    try {
      if (visible) { if (dialog.open && typeof dialog.close === 'function') dialog.close(); dialog.removeAttribute('open'); dialog.hidden = true; }
      return await onChangePackages(current => { restore(); return operation(current); }, token);
    } finally {
      changingActive = false; restore(); render();
      if (!busy && visible && !dialog.hidden && !destroyed && previousDismiss === dismissCount) {
        if (dialog.contains(previousControl) && !previousControl.disabled && !previousControl.hidden) previousControl.focus?.();
        else cards.get(currentId || focusId)?.root.focus();
      }
    }
  }
  async function mutate(operation, affectsActive = true) {
    if (busy || draining || activeOperation(state.operation)) return false;
    const previousControl = document.activeElement, previousDismiss = dismissCount;
    busy = true; ownError = ''; render();
    try { return affectsActive ? await changeActive(operation) : await operation(); }
    catch (reason) {
      const message = String(reason?.message || reason);
      if (reason?.name !== 'AbortError' && state.operation?.error !== message) ownError = message;
      return false;
    } finally {
      busy = false; state = manager.getState(); render();
      if (returnAfterChange) {
        returnAfterChange = false;
        if (!switchChanges.size && !ownError) hide();
      }
      if (!destroyed && !dialog.hidden && previousDismiss === dismissCount && dialog.contains(previousControl) && !previousControl.disabled && !previousControl.hidden) previousControl.focus?.();
    }
  }
  async function applyEnabled() {
    if (!switchChanges.size) return true;
    return mutate(async () => {
      try {
        const applied = await manager.setEnabledBatch(Object.fromEntries(switchChanges), applyPackageChange);
        if (applied) switchChanges.clear();
        return applied;
      } catch (reason) {
        if (onReturn) switchChanges.clear();
        throw reason;
      }
    }, false);
  }
  function applyDownloads() {
    return mutate(() => manager.applyPendingBatch(applyPackageChange), false);
  }
  async function refreshCatalog() {
    if (refreshPromise) return refreshPromise;
    if (!state.sourceUrl) { render(); return; }
    refreshing = true; ownError = ''; render();
    refreshPromise = (async () => {
      try { if (!state.loaded) await manager.load(); await manager.refreshCatalog(); }
      catch (reason) { ownError = String(reason?.message || reason); }
      finally { refreshing = false; state = manager.getState(); refreshPromise = null; render(); }
    })();
    return refreshPromise;
  }
  async function continueToApp() {
    if (continueButton.disabled) return;
    if (onReturn) return requestClose();
    if (!(await applyEnabled())) return;
    busy = true; render();
    try { const result = await (onContinue || closeWorkspace)?.(); if (result !== false) hide(); }
    catch (reason) { ownError = String(reason?.message || reason); }
    finally { busy = false; render(); }
  }
  function hide() {
    const done = onReturn;
    onReturn = null; returnAfterChange = false;
    delete dialog.dataset.deskTheme;
    dismissCount++;
    if (typeof dialog.close === 'function' && dialog.open) dialog.close();
    dialog.removeAttribute('open'); dialog.hidden = true;
    lastFocus?.focus?.();
    if (!destroyed) done?.();
  }
  async function requestClose() {
    if (onReturn && busy) { returnAfterChange = true; return; }
    if (draining && switchChanges.size) { closeAfterDownload = true; return; }
    const previousDismiss = dismissCount;
    if ((!switchChanges.size || await applyEnabled()) && previousDismiss === dismissCount) hide();
  }
  dialog.addEventListener('cancel', event => { event.preventDefault(); void requestClose(); });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog || (!onReturn && (required || switchChanges.size || busy || draining || changingActive || switchingBoard || activeOperation(state.operation)))) return;
    if (event.clientX || event.clientY) {
      const r = dialog.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) void requestClose();
    }
  });
  dialog.addEventListener('close', () => {
    if (dialog.open || dialog.hidden || changingActive || switchingBoard || destroyed) return;
    if (!switchChanges.size) { if (onReturn) hide(); return; }
    dialog.showModal?.();
    void requestClose();
  });
  const unsubscribe = manager.subscribe(value => {
    state = value;
    if (value.operation) recent.set(value.operation.packId, value.operation);
    render();
  });
  const unsubscribeStore = store?.subscribe?.(updateTheme);
  media?.addEventListener?.('change', updateTheme);
  function destroy() {
    if (destroyed) return; destroyed = true; unsubscribe(); unsubscribeStore?.(); media?.removeEventListener?.('change', updateTheme);
    hide(); dialog.remove();
  }
  return {
    setBoards,
    async open(options = {}) {
      if (destroyed) return;
      onReturn = typeof options.onReturn === 'function' ? options.onReturn : null;
      if(onReturn && options.deskTheme) dialog.dataset.deskTheme = options.deskTheme;
      else delete dialog.dataset.deskTheme;
      returnLabel = options.returnLabel || '返回问卷';
      headingNote.textContent = onReturn ? '下载、启停和移除都会同步到本体' : '按需要下载，个人资料独立保存';
      viewingPackUpdates = Boolean(options.updatesOnly);
      viewingRegions = Boolean(onReturn || options.manageRegions);
      required = !onReturn && (Boolean(options.required) || (boards.length && isJapanBoard() && !manager.getState().ready));
      focusId = options.focusId || 'metro'; pendingRemoval = null; boardSelect.value = getBoard();
      if (dialog.hidden) lastFocus = document.activeElement;
      state = manager.getState(); render(); dialog.hidden = false;
      if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); } else dialog.setAttribute('open', '');
      const card = cards.get(focusId);
      if (viewingPackUpdates && !banner.hidden) { banner.scrollIntoView?.({block:'nearest'}); updateAll.focus?.({preventScroll:true}); }
      else if (required && isJapanBoard() && !options.focusId) card?.root.focus?.({preventScroll:true});
      else if (!onReturn && boards.length && (!options.focusId || !isJapanBoard() && !viewingRegions)) focusBoardControl();
      else { card?.root.scrollIntoView?.({ block: 'nearest' }); card?.root.focus(); }
      // LJ-R7-FIRST-INSTALL: the required download dialog also needs a current catalog.
      if ((isJapanBoard() || viewingPackUpdates || viewingRegions) && (state.updates?.checking || !state.catalog)) await refreshCatalog();
    },
    destroy,
  };
}
