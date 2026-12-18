import { MATERIAL_LAYER_LABELS } from './material-catalog.js';
import { readThemePreference } from './ui-preferences.js';
import { calendarSeasonLabel } from './calendar-seasons.js';
import { calendarWeatherLabels, weatherCalendar } from './gregorian-preset.js';
import { weatherTypeIds } from './weather-state.js';
import { storyClockPeriod } from './story-time-nodes.js';
import { maskTimeLocChapters, structuredSceneFields } from './structured-scene-fields.js';
import { readStoryFloor, storyFloorText } from './chat-story-floor.js';

const themes = {auto:'跟随系统', day:'日间和纸', night:'深夜墨色'};
const layers = Object.entries(MATERIAL_LAYER_LABELS);
const pad = value => String(value).padStart(2, '0');

function locationText({focusPlace, placeMatch:match}, chat, settings) {
  const point = match?.matches?.find(row => row.id === match.directPlaceIds?.[0]);
  const location = focusPlace?.name || focusPlace?.displayName || point?.displayName;
  const area = !match?.ambiguousAdministrativeContext && match?.activeAdministrativeContext?.name;
  if (location) return area && !location.startsWith(area) ? area+' · '+location : location;
  for (let i = chat.length-1; i >= 0; --i) {
    const floor = readStoryFloor(chat[i]);
    if (floor?.role !== 'assistant') continue;
    const text = maskTimeLocChapters(storyFloorText(floor.text, settings));
    const field = structuredSceneFields(text).findLast(item => item.kind === 'destination' || item.kind === 'location');
    if (field?.value) return field.value;
    break;
  }
  return area || '未定起点';
}

function sceneHeadline(scene, chat, settings) {
  const state = scene.restoredStoryState || {}, {date, calendarSpec:spec} = state;
  const part = date?.day ? date.day+'日' : ['上旬','中旬','下旬'][date?.monthPart] || '';
  const named = spec?.months?.[date?.month-1]?.name;
  const stamp = named ? (date.year != null ? date.year+'年' : '') + named + part :
    date?.month ? (date.day ? pad(date.month)+'/'+pad(date.day) : date.month+'月'+part) :
      calendarSeasonLabel(date?.season, spec);
  const week = state.weekday?.label?.replace(/^(星期|礼拜)/u,'周').replace(/^周天$/u,'周日');
  const point = state.clockEndpoint ?? state.timeRange?.endPoint;
  const period = spec?.customPeriods?.find(p => p.id === point?.periodId)?.name || storyClockPeriod(state);
  const clock = period || (Number.isInteger(point?.hour) && Number.isInteger(point.minute) ? pad(point.hour)+':'+pad(point.minute) : '');
  const sky = weatherCalendar(state), labels = calendarWeatherLabels(sky);
  const weather = !state.missingCalendar && weatherTypeIds(state.weather, sky).map(id => labels.get(id)).join('、');
  const time = state.stageTimeLabel || [[stamp, week].filter(Boolean).join(' '), clock].filter(Boolean).join(' · ');
  return [time, weather, locationText(scene, chat, settings)].filter(Boolean).join(' · ');
}

// HM-OFFLINE-MOBILE · 手机沿用本体的只读场记，未发送的草稿不改变场景。
export function createMobileQuickBar({document:doc, window:win, store, entry, session, getContext, open}) {
  const media = win.matchMedia?.('(prefers-color-scheme: dark)');
  const root = doc.createElement('section');
  root.id = 'living-japan-mobile-bar';
  root.setAttribute('aria-label', '活点地图 快捷控制栏');
  root.innerHTML = `
    <div class="lj-mob-layer0">
      <button type="button" class="lj-mob-pill" data-primary="true" data-mobile-action="open-main-panel">
        <span class="lj-vermilion-dot"></span>面板
      </button>
      <span class="lj-mob-scene-text"></span>
      <button type="button" class="lj-mob-pill" data-mobile-action="toggle-controls" aria-controls="lj-mob-controls" aria-expanded="false">控制 ▾</button>
    </div>
    <div id="lj-mob-controls" class="lj-mob-upward-sheet" hidden>
      <div class="lj-mob-sheet-head">
        <strong>活点地图 · 快捷控制</strong>
        <button type="button" class="lj-mob-pill" data-mobile-action="close-controls">收起 ▾</button>
      </div>
      <div class="lj-mob-ctrl-body">
        <button type="button" class="lj-mob-open-main" data-mobile-action="open-main-panel">打开地图与资料主面板 ↗</button>
        <div class="lj-mob-ctrl-grid">
          <button type="button" class="lj-mob-ctrl-btn" data-wide="true" role="switch" data-mobile-action="toggle-master"><span>提示注入总开关</span><b></b></button>
          ${layers.map(([id, label]) => `
            <button type="button" class="lj-mob-ctrl-btn" role="switch" data-mobile-action="toggle-layer" data-layer="${id}"><span>${label}</span><b></b></button>`).join('')}
          <button type="button" class="lj-mob-ctrl-btn" data-mobile-action="cycle-theme"><span>界面主题</span><b></b></button>
          <button type="button" class="lj-mob-ctrl-btn" data-mobile-action="refresh-scene"><span>刷新当前场记</span><b>↻</b></button>
        </div>
        <span role="alert" hidden></span>
      </div>
    </div>`;
  const sheet = root.querySelector('.lj-mob-upward-sheet');
  const toggle = root.querySelector('[data-mobile-action="toggle-controls"]');
  const sceneText = root.querySelector('.lj-mob-scene-text');
  const alert = root.querySelector('[role="alert"]');
  const refreshGuard = () => entry.refreshGuardPosition?.();
  const inputSize = win.ResizeObserver && new win.ResizeObserver(refreshGuard);
  const cleanup = [];
  const on = (node, type, action) => {
    node?.addEventListener?.(type, action);
    cleanup.push(() => node?.removeEventListener?.(type, action));
  };
  let revision = 0, active = false, enabled, destroyed = false;

  function setExpanded(value) {
    sheet.hidden = !value;
    toggle.setAttribute('aria-expanded', String(value));
    toggle.textContent = value ? '控制 ▴' : '控制 ▾';
    refreshGuard();
  }
  function setScene(text) {
    sceneText.textContent = sceneText.title = text;
  }
  async function refresh() {
    const id = ++revision;
    if (!active || !enabled) return;
    try {
      const scene = await session.preview(undefined, {calendarContext:true, includeDraft:false});
      if (id === revision) setScene(sceneHeadline(scene, getContext()?.chat || [], store.read().livingJapanSettings));
    } catch (error) {
      if (id === revision) setScene('场记读取失败');
    }
  }
  function render() {
    const saved = store.read(), settings = saved.livingJapanSettings || {};
    const pref = readThemePreference(saved);
    const theme = pref === 'night' || (pref === 'auto' && media?.matches) ? 'night' : 'day';
    doc.documentElement.dataset.ljHostTheme = theme;
    const input = doc.getElementById('send_form') || doc.getElementById('send_textarea');
    if (!input?.parentElement || (win.visualViewport?.width || win.innerWidth) > 600) {
      if (active) {
        active = false;
        ++revision;
        inputSize?.disconnect();
        root.remove();
        delete doc.body.dataset.ljMobileBar;
        setExpanded(false);
      }
      return;
    }
    root.dataset.theme = theme;
    doc.body.dataset.ljMobileBar = 'active';
    if (root.nextElementSibling !== input || !root.isConnected) {
      input.parentElement.insertBefore(root, input);
      inputSize?.disconnect();
      inputSize?.observe(input);
      refreshGuard();
    }
    const masterOn = settings.masterEnabled !== false;
    root.querySelector('.lj-vermilion-dot').dataset.sleeping = String(!masterOn);
    root.querySelector('[data-mobile-action="cycle-theme"] b').textContent = themes[pref];
    for (const button of root.querySelectorAll('[role="switch"]')) {
      const id = button.dataset.layer;
      const checked = id ? settings.layers?.[id] !== false : masterOn;
      button.setAttribute('aria-checked', String(checked));
      button.querySelector('b').textContent = id ? (checked ? '开' : '关') : (checked ? '运行中' : '静眠暂停');
    }
    if (!active || masterOn !== enabled) {
      active = true;
      enabled = masterOn;
      setScene(enabled ? '未定起点' : '提示注入已暂停');
      void refresh();
    }
  }
  on(root, 'click', async event => {
    const button = event.target.closest('[data-mobile-action]');
    if (!button) return;
    const action = button.dataset.mobileAction;
    if (action === 'toggle-controls') return setExpanded(sheet.hidden);
    if (action === 'close-controls') { setExpanded(false); toggle.focus(); return; }
    if (action === 'refresh-scene') return refresh();
    try {
      if (!alert.hidden) { alert.hidden = true; entry.setError?.(null); }
      if (action === 'open-main-panel') { setExpanded(false); await open(); return; }
      await store.update(draft => {
        if (action === 'cycle-theme') {
          const pref = readThemePreference(draft);
          (draft.extensionUi ||= {}).theme = {auto:'day', day:'night', night:'auto'}[pref];
        } else {
          const settings = draft.livingJapanSettings ||= {};
          if (action === 'toggle-master') settings.masterEnabled = settings.masterEnabled === false;
          if (action === 'toggle-layer') {
            const key = button.dataset.layer;
            (settings.layers ||= {})[key] = settings.layers[key] === false;
          }
        }
      });
    } catch (error) {
      if (destroyed) return;
      entry.setError?.(error);
      alert.textContent = String(error.message || error);
      alert.hidden = false;
      setExpanded(true);
    }
  });
  on(doc, 'pointerdown', event => { if (!sheet.hidden && !root.contains(event.target)) setExpanded(false); });
  on(doc, 'keydown', event => {
    if (!sheet.hidden && event.key === 'Escape') { event.preventDefault(); setExpanded(false); toggle.focus(); }
  });
  on(media, 'change', render);
  on(win, 'resize', render);
  on(win.visualViewport, 'resize', render);
  const unsubscribe = store.subscribe(render);
  render();
  return {
    sessionChanged(type) {
      if (!['ready','chat-changed','chat-mutated','reply-received','user-message-sent','refreshed','place-edited'].includes(type)) return;
      if (!active || !root.isConnected) { render(); return; }
      if (type === 'chat-changed' && enabled) setScene('未定起点');
      void refresh();
    },
    destroy() {
      destroyed = true;
      ++revision;
      inputSize?.disconnect();
      unsubscribe?.();
      cleanup.forEach(stop => stop());
      root.remove();
      delete doc.body.dataset.ljMobileBar;
      delete doc.documentElement.dataset.ljHostTheme;
    },
  };
}
