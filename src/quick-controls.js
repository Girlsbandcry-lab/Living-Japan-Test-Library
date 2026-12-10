import { setWorkSemanticMode } from './work-calendar.js';
import { MATERIAL_LAYER_LABELS } from './material-catalog.js';
import { normalizePeerScenes, normalizeQuotaValues, peerScenes, quotaDifferences, switchQuotaScene } from './peer-quota-profiles.js';
import { WRAPPER_MODES, normalizeWrapperSettings, resolveWrapperChoices } from './wrapper-modes.js';

// LJ-R31-QUICK-CONTROLS: both menus edit the current map's store through the same controls.
const switches = [
  ['masterEnabled', '提示注入', '自动读取聊天中的资料'],
  ['preSendFastSemanticEnabled', '发信前时空校准'],
  ['castPrependUserMacro', '句首带 {{user}}', '快捷行动句首自动拼入 {{user}}'],
  ['skipUserLocationInput', '跳过用户输入', '脚本略过玩家原话，已开启的轻语义照常读'],
  ['namedPlaceBodiesEnabled', '具名地点正文', '具体描写与周边展开'],
  ...Object.entries(MATERIAL_LAYER_LABELS).map(([id, label]) => ['layer:' + id, label]),
];
const builtinIds = new Set(peerScenes.map(([id]) => id));

function readQuickSettings(raw = {}) {
  return { ...raw, ...normalizePeerScenes(raw), ...normalizeWrapperSettings(raw), peerPlaceQuotas: normalizeQuotaValues(raw.peerPlaceQuotas) };
}

export function quickScenePatch(raw, nextId, getQuotaDrafts, normalizeSettings = readQuickSettings, typeIndex) {
  const current = normalizeSettings(raw);
  if (current.peerQuotaScene === nextId ||
      !(builtinIds.has(nextId) || current.peerQuotaProfiles.some(profile => profile.id === nextId))) return {};
  const edits = getQuotaDrafts?.(current.peerQuotaScene);
  const leaving = edits ? { ...current, peerPlaceQuotas: quotaDifferences(current, edits, typeIndex) } : current;
  const { peerQuotaScene, peerPlaceQuotas, peerSceneOverrides } = switchQuotaScene(leaving, nextId);
  return { peerQuotaScene, peerPlaceQuotas, peerSceneOverrides };
}

function isEnabled(settings, key) {
  if (key === 'preSendFastSemanticEnabled' && settings.preSendSemanticMode) return settings.preSendSemanticMode !== 'off';
  if (key === 'skipUserLocationInput' || key === 'castPrependUserMacro' || key === 'preSendFastSemanticEnabled') return settings[key] === true;
  return (key.startsWith('layer:') ? settings.layers?.[key.slice(6)] : settings[key]) !== false;
}

function resolveQuickCastMode(settings) {
  if (settings.castTrackingEnabled === false) return 'off';
  return settings.castSourceMode === 'sub_api' ? 'sub_api' : 'inline';
}

export function mountQuickControls(menu, {
  store, host, onClose, normalizeSettings = readQuickSettings, getQuotaDrafts, getPointTypeIndex, onError,
}) {
  const doc = menu.ownerDocument;
  if (!doc.getElementById('living-japan-quick-styles')) {
    const css = doc.createElement('link');
    css.id = 'living-japan-quick-styles';
    css.rel = 'stylesheet';
    css.href = new URL('./quick-controls.css', import.meta.url).href;
    (doc.head || doc.documentElement).append(css);
  }
  menu.classList.add('lj-quick-controls');
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Living Japan 快捷开关');
  const make = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const makeButton = (className, role, text) => {
    const row = make('button', className, text);
    row.type = 'button';
    row.setAttribute('role', role);
    return row;
  };
  const group = (className, title) => {
    const el = make('div', className);
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', title);
    return el;
  };
  const buttons = {
    switches: new Map(),
    wrappers: new Map(),
    modes: new Map(),
    castModes: new Map(),
  };
  let subtitle, openPanel, notice, noticeText, noticeAction;
  if (host) {
    notice = make('div', 'lj-entry-update-row');
    notice.hidden = true;
    noticeText = make('span');
    noticeAction = makeButton('lj-entry-update-action', 'menuitem', '');
    notice.append(noticeText, noticeAction);
    menu.append(notice);
    const head = make('div', 'lj-entry-head');
    const copy = make('div', 'lj-entry-head-copy');
    subtitle = make('div', 'lj-entry-menu-note');
    copy.append(make('div', 'lj-entry-menu-title', 'Living Japan'), subtitle);
    const modes = group('lj-entry-mode-choices', '界面模式');
    for (const [id, label] of [['simple', '用户'], ['author', '作者']]) {
      const row = makeButton('lj-entry-mode-choice', 'menuitemradio', label);
      row.dataset.interfaceMode = id;
      row.title = label + '模式';
      buttons.modes.set(id, row);
      modes.append(row);
    }
    head.append(copy, modes);
    menu.append(head);
  }

  for (const [key, label, description] of switches) {
    const row = makeButton('lj-entry-switch', 'menuitemcheckbox');
    row.dataset.setting = key;
    const words = make('span', 'lj-entry-switch-words');
    words.append(make('strong', '', label));
    if (description) words.append(make('small', '', description));
    const mark = make('span', 'lj-entry-switch-mark');
    mark.setAttribute('aria-hidden', 'true');
    row.append(words, mark);
    buttons.switches.set(key, row);
  }
  const wrappers = make('section', 'lj-entry-wrapper');
  const wrapperGroup = group('lj-entry-wrapper-choices', '外围提示词强度');
  const customWrapperGroup = group('lj-entry-wrapper-custom', '自建外围提示词');
  customWrapperGroup.hidden = true;
  function makeWrapperChoiceButton(id, label) {
    const row = makeButton('lj-entry-wrapper-choice', 'menuitemradio');
    row.dataset.wrapperMode = id;
    const textSpan = make('span', 'lj-entry-wrapper-label', label);
    const mark = make('span', 'lj-entry-wrapper-mark', '✓');
    mark.setAttribute('aria-hidden', 'true');
    row.append(textSpan, mark);
    return row;
  }
  for (const [id, label] of WRAPPER_MODES) {
    const row = makeWrapperChoiceButton(id, label);
    buttons.wrappers.set(id, row);
    wrapperGroup.append(row);
  }
  wrappers.append(make('strong', 'lj-entry-section-title', '外围提示词强度'), wrapperGroup, customWrapperGroup);

  const sceneRow = make('label', 'lj-entry-scene');
  const caption = make('span', 'lj-entry-scene-label', '周边倾向');
  const dot = make('span', 'lj-entry-scene-dot');
  dot.title = '当前场景有单类配额微调';
  dot.hidden = true;
  caption.append(dot);
  const select = make('select', 'lj-entry-scene-select');
  select.setAttribute('aria-label', '周边倾向');
  select.setAttribute('data-quick-scene', '');
  function appendOptions(title, options) {
    const optgroup = make('optgroup');
    optgroup.label = title;
    for (const [value, label] of options) {
      const option = make('option', '', label);
      option.value = value;
      optgroup.append(option);
    }
    select.append(optgroup);
    return optgroup;
  }
  appendOptions('内置场景', peerScenes);
  let personalGroup, lastOptions = '[]';
  sceneRow.append(caption, select);

  const channels = group('lj-entry-channel-grid', '四类附加资料');
  for (const [key, row] of buttons.switches) {
    if (key.startsWith('layer:')) channels.append(row);
  }
  const castSectionTitle = make('div', 'lj-entry-section-title lj-entry-channel-title', '角色定位方式');
  const castModeChoices = group('lj-entry-cast-modes', '角色定位方式');
  for (const [id, label] of [['off', '关'], ['inline', '正文顺带'], ['sub_api', '副接口']]) {
    const row = makeButton('lj-entry-cast-mode', 'menuitemradio', label);
    row.dataset.castMode = id;
    buttons.castModes.set(id, row);
    castModeChoices.append(row);
  }
  const macroSwitchRow = buttons.switches.get('castPrependUserMacro');
  macroSwitchRow?.querySelector('small')?.remove();
  let openCastBtn = null;
  if (host) {
    openCastBtn = makeButton('lj-entry-sub-action', 'menuitem', '角色常驻据点面板 ↗');
    openCastBtn.dataset.quickOpenCastPanel = 'true';
  }
  menu.append(buttons.switches.get('masterEnabled'),
    wrappers,
    buttons.switches.get('skipUserLocationInput'), buttons.switches.get('namedPlaceBodiesEnabled'), sceneRow,
    make('div', 'lj-entry-section-title lj-entry-channel-title', '四类附加资料'), channels,
    buttons.switches.get('preSendFastSemanticEnabled'),
    castSectionTitle, castModeChoices, macroSwitchRow);
  if (openCastBtn) menu.append(openCastBtn);
  if (host) {
    openPanel = makeButton('lj-entry-open-panel', 'menuitem', '打开 Living Japan 面板');
    menu.append(openPanel);
  }
  const errorNote = make('div', 'lj-entry-error');
  errorNote.hidden = true;
  errorNote.setAttribute('role', 'alert');
  menu.append(errorNote);

  let defaultWrapper = 'background', builtinWrappers = {}, lastCustomWrappers = '[]', visibleScene;
  const pending = new Map();
  const displayed = (field, stored) => pending.get(field)?.value ?? stored;
  const menuItems = () => [...menu.querySelectorAll('button,select')];
  function syncWrapperButtons(settings) {
    const allChoices = resolveWrapperChoices(settings, builtinWrappers);
    const customList = allChoices.filter(item => !item.builtin).map(item => [item.id, item.shortLabel]);
    const customSig = JSON.stringify(customList);
    if (customSig !== lastCustomWrappers) {
      for (const [id] of [...buttons.wrappers]) {
        if (!WRAPPER_MODES.some(([builtinId]) => builtinId === id)) buttons.wrappers.delete(id);
      }
      customWrapperGroup.replaceChildren();
      for (const [id, label] of customList) {
        const row = makeWrapperChoiceButton(id, label);
        row.title = label;
        buttons.wrappers.set(id, row);
        customWrapperGroup.append(row);
      }
      customWrapperGroup.hidden = !customList.length;
      lastCustomWrappers = customSig;
    }
    for (const choice of allChoices) {
      const row = buttons.wrappers.get(choice.id);
      if (!row) continue;
      const textNode = row.querySelector('.lj-entry-wrapper-label');
      if (textNode && textNode.textContent !== choice.shortLabel) textNode.textContent = choice.shortLabel;
      row.title = choice.label;
    }
  }
  function render(data) {
    if (menu.hidden) return;
    const snapshot = data || store.read();
    const settings = normalizeSettings(snapshot.livingJapanSettings || {});
    syncWrapperButtons(settings);
    for (const [key, row] of buttons.switches) {
      const active = displayed(key, isEnabled(settings, key));
      row.setAttribute('aria-checked', String(active));
      row.lastElementChild.textContent = active ? '开' : '关';
    }
    const mode = displayed('wrapperMode', buttons.wrappers.has(settings.wrapperMode) ? settings.wrapperMode : defaultWrapper);
    for (const [id, row] of buttons.wrappers) row.setAttribute('aria-checked', String(id === mode));
    const castMode = displayed('castMode', resolveQuickCastMode(settings));
    for (const [id, row] of buttons.castModes) row.setAttribute('aria-checked', String(id === castMode));
    const castActive = castMode !== 'off';
    const userInStory = settings.castNarrativeIdentity === 'user_in_story';
    if (macroSwitchRow) macroSwitchRow.hidden = !(castActive && userInStory);
    if (openCastBtn) openCastBtn.hidden = !castActive;
    if (host) {
      subtitle.textContent = displayed('masterEnabled', isEnabled(settings, 'masterEnabled')) ? '快捷开关 · 即时保存' : '总开关已暂停，各通道保留';
      const interfaceMode = displayed('interfaceMode', host.getMode(snapshot));
      for (const [id, row] of buttons.modes) row.setAttribute('aria-checked', String(id === interfaceMode));
    }
    const profiles = settings.peerQuotaProfiles.map(({id, name}) => [id, name]);
    const signature = JSON.stringify(profiles);
    if (signature !== lastOptions) {
      personalGroup?.remove();
      personalGroup = profiles.length ? appendOptions('个人方案', profiles) : null;
      lastOptions = signature;
    }
    visibleScene = displayed('peerQuotaScene', settings.peerQuotaScene);
    select.value = visibleScene;
    select.title = select.selectedOptions[0]?.textContent || '';
    const overrides = visibleScene === settings.peerQuotaScene ? settings.peerPlaceQuotas : settings.peerSceneOverrides[visibleScene];
    dot.hidden = !Object.keys(overrides || {}).length;
  }

  function setError(error) {
    errorNote.textContent = error ? String(error.message || error) : '';
    errorNote.hidden = !error;
  }
  // The store serializes every write. Keep the latest intent visible until its own save settles.
  async function save(field, value, change) {
    const intent = { value };
    pending.set(field, intent);
    menu.setAttribute('aria-busy', 'true');
    setError(null);
    onError?.(null);
    render();
    try {
      await change();
    } catch (error) {
      setError(error);
      onError?.(error);
    } finally {
      if (pending.get(field) === intent) {
        pending.delete(field);
        if (!pending.size) menu.removeAttribute('aria-busy');
        render();
      }
    }
  }
  function update(mutator) {
    return store.update(draft => {
      mutator(draft.livingJapanSettings ||= {});
      return draft;
    });
  }
  function click(event) {
    event.stopPropagation();
    const row = event.target.closest?.('button');
    if (!row || !menu.contains(row)) return;
    if (row === noticeAction) { host.update(); return; }
    if (row === openPanel) { host.openPanel(); return; }
    if (openCastBtn && row === openCastBtn) { (host.openCastPanel || host.openAnchorPlanner)?.(); return; }
    if (row.dataset.interfaceMode) {
      const id = row.dataset.interfaceMode;
      if (row.getAttribute('aria-checked') !== 'true') void save('interfaceMode', id, () => host.setMode(id));
    } else if (row.dataset.castMode) {
      const id = row.dataset.castMode;
      if (row.getAttribute('aria-checked') !== 'true') {
        void save('castMode', id, () => update(settings => {
          if (id === 'off') {
            settings.castTrackingEnabled = false;
          } else {
            settings.castTrackingEnabled = true;
            settings.castSourceMode = id === 'sub_api' ? 'sub_api' : 'main_tag';
          }
        }));
      }
    } else if (row.dataset.wrapperMode) {
      const id = row.dataset.wrapperMode;
      if (row.getAttribute('aria-checked') !== 'true')
        void save('wrapperMode', id, () => update(settings => { settings.wrapperMode = id; }));
    } else if (row.dataset.setting) {
      const key = row.dataset.setting;
      const value = row.getAttribute('aria-checked') !== 'true';
      if (key === 'preSendFastSemanticEnabled') {
        void save(key, value, () => setWorkSemanticMode(store, value ? 'light' : 'off', doc.defaultView));
        return;
      }
      void save(key, value, () => update(settings => {
        if (key.startsWith('layer:')) (settings.layers ||= {})[key.slice(6)] = value;
        else settings[key] = value;
      }));
    }
  }
  function chooseScene() {
    const id = select.value;
    if (id === visibleScene) return;
    void save('peerQuotaScene', id, () =>
      update(settings => Object.assign(settings, quickScenePatch(settings, id, getQuotaDrafts, normalizeSettings, getPointTypeIndex?.()))));
  }
  function keydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose?.();
      return;
    }
    if (event.target === select) return;
    let choices = menuItems().filter(item => !item.disabled && !item.closest('[hidden]'));
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const keyed = event.target.closest?.('[data-wrapper-mode],[data-interface-mode],[data-cast-mode]');
      if (!keyed) return;
      choices = [...(keyed.dataset.wrapperMode ? buttons.wrappers : keyed.dataset.castMode ? buttons.castModes : buttons.modes).values()];
    } else if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const previous = choices.indexOf(doc.activeElement);
    const direction = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1 : (previous + direction + choices.length) % choices.length;
    choices[index]?.focus();
  }
  function setWrapperChoices(choices, fallback = 'background') {
    builtinWrappers = choices || {};
    defaultWrapper = buttons.wrappers.has(fallback) ? fallback : 'background';
    render();
  }

  menu.addEventListener('click', click);
  menu.addEventListener('keydown', keydown);
  select.addEventListener('change', chooseScene);
  const unsubscribe = store.subscribe?.(render);
  render();
  return {
    render, setError, setWrapperChoices,
    setUpdateSummary(summary) {
      if (!notice) return;
      notice.hidden = !['program', 'packs', 'both'].includes(summary.kind);
      notice.dataset.updateTrack = summary.kind;
      noticeText.textContent = summary.kind === 'both' ? '本体和资料包有更新' :
        summary.kind === 'packs' ? '地区资料有更新' : '本体有新版本';
      noticeAction.textContent = summary.program?.updating ? '正在更新…' :
        summary.program?.available ? '立即更新刷新' : '更新资料包';
      noticeAction.disabled = Boolean(summary.program?.updating);
    },
    focusFirst: () => buttons.switches.get('masterEnabled').focus(),
    destroy() {
      unsubscribe?.();
      menu.removeEventListener('click', click);
      menu.removeEventListener('keydown', keydown);
      select.removeEventListener('change', chooseScene);
      menu.replaceChildren();
    },
  };
}
