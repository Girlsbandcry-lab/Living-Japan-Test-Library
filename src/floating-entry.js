import { buildShimaEnagaSvg } from './shima-enaga-svg.js';
import { mountQuickControls } from './quick-controls.js';
import { legacyEntryPosition, normalizeBirdScale, readThemePreference } from './ui-preferences.js';
import { birdGuards, guardActionLabels } from './bird-guard-copy.js';

// LJ-R32-FLOATING-ENTRY: Keep the animated bird mounted across unrelated updates.
const instances = new WeakMap();
const speechWords = globalThis.Intl?.Segmenter ? new Intl.Segmenter('zh', {granularity:'word'}) : null;
const termPattern = /\{\{[^{}\n]+\}\}|\d+(?:[.,]\d+)*(?:年|月|日|岁|天|小时|分钟|秒|个|元|%)?/u.source;
const speechTerm = new RegExp('('+termPattern+')','gu');
const speechUnitBoundary = new RegExp('(点我更新(?:\\s*↻)?|「[^」\\n]+」|[A-Za-z][\\w.-]*|'+termPattern+')','gu');
function speechClauses(text) {
  const clauses = [];
  for (const part of text.match(/[^，。！？、；：…!?;,]*[，。！？、；：…!?;,]+\s*|[^，。！？、；：…!?;,]+$/gu) || []) {
    if (clauses.length && /^[\p{Script=Han}]{1,2}[，！!、]\s*$/u.test(clauses.at(-1))) clauses[clauses.length-1] += part;
    else clauses.push(part);
  }
  return clauses;
}
function speechUnits(clause) {
  const parts = clause.split(speechUnitBoundary);
  const units = [];
  for (const [i,part] of parts.entries()) {
    const words = i%2 ? [part] : speechWords ? Array.from(speechWords.segment(part),v=>v.segment) : Array.from(part);
    for (const word of words) {
      const last = units.at(-1) || '';
      const attaches = /^[\s，。！？、；：…!?;,↻✦]+$/u.test(word) || /^(?:得|园|馆|站)$/u.test(word) ||
        (word==='比' && last.endsWith('得')) || (/^\d/.test(word) && last.endsWith('比')) ||
        (/^(?:还|更)/u.test(word) && /比\d[^\s]*$/u.test(last)) || /(?:还要|更|还)$/u.test(last);
      if (last && attaches) units[units.length-1] += word;
      else if (word) units.push(word);
    }
  }
  return units;
}
const EDGE_SNAP_GAP = 24;
const IDLE_HIDE_MS = 1100;
const SINGLE_CLICK_MS = 220;
const LONG_PRESS_MS = 550;
const PULSE_MS = 380;
const SEASONS = new Set(['spring', 'summer', 'autumn', 'winter']);
const DAYPARTS = new Set(['dawn', 'day', 'dusk', 'night']);
const WEATHER = new Set(['clear', 'cloudy', 'rain', 'snow', 'wind']);

export function ensureEntryStyles(document) {
  if (document.getElementById('living-japan-entry-styles')) return;
  const link = document.createElement('link');
  link.id = 'living-japan-entry-styles'; link.rel = 'stylesheet';
  link.href = new URL('./floating-entry.css', import.meta.url).href;
  (document.head || document.documentElement).appendChild(link);
}

export function createFloatingEntry({ store, open, closeIfEditingExclusive, onMenuOpen, onProgramUpdate, onPackUpdate, onGuardAction, mapPreferences, getQuotaDrafts, getPointTypeIndex, getMapId = () => store.read().boardId || 'japan', document = globalThis.document, window = globalThis.window } = {}) {
  if (!document?.body || !store?.read || !store?.update) throw new TypeError('悬浮入口需要页面与用户存储');
  instances.get(document)?.();
  window ||= document.defaultView || globalThis;
  ensureEntryStyles(document);
  const cleanup = [], timers = { idle: null, motion: null, press: null, click: null, pulse: null, speech: null };
  const now = () => window.performance?.now() ?? Date.now();
  const later = (fn, ms) => window.setTimeout(fn, ms);
  const clear = key => { if (timers[key] !== null) window.clearTimeout(timers[key]); timers[key] = null; };
  const on = (node, name, fn) => { node?.addEventListener?.(name, fn); cleanup.push(() => node?.removeEventListener?.(name, fn)); };
  const entryStyleLink = document.getElementById('living-japan-entry-styles');
  if (entryStyleLink && !entryStyleLink.sheet) {
    on(entryStyleLink, 'load', () => {
      if (destroyed) return;
      positionInViewport(); positionSpeech();
      scheduleIdle();
      notifyCompanion();
    });
  }
  const make = (tag, className, text) => { const node = document.createElement(tag); node.className = className || ''; if (text) node.textContent = text; return node; };

  const control = make('div'); control.id = 'living-japan-floating-control';
  control.setAttribute('data-panel-open', 'false');
  control.setAttribute('data-menu-open', 'false');
  const button = make('button'); button.id = 'living-japan-open'; button.type = 'button';
  button.setAttribute('aria-haspopup', 'menu'); button.setAttribute('aria-expanded', 'false');

  const menu = make('div'); menu.id = 'living-japan-floating-menu'; menu.hidden = true; menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', 'Living Japan 快捷开关');
  const dot = make('span', 'lj-shima-update-dot');
  dot.hidden = true; dot.setAttribute('aria-hidden', 'true');
  const bubble = make('div', 'lj-shima-speech-bubble');
  bubble.hidden = true;
  const announcement = make('button', 'lj-shima-speech-action');
  announcement.type = 'button';
  const speechMeasure = document.createElement('canvas').getContext('2d');
  let speechText = '', speechLayout = '', speechDrag = null, speechOffset = {x:0,y:0}, movedSpeech = false;
  const dismiss = make('button', 'lj-shima-speech-dismiss', '×');
  dismiss.type = 'button'; dismiss.setAttribute('aria-label', '收起提醒');
  bubble.append(announcement, dismiss);
  const helpCard = make('section', 'lj-shima-help');
  helpCard.hidden = true;
  helpCard.setAttribute('role', 'dialog');
  helpCard.setAttribute('aria-label', '小山雀救急小抄');
  const helpTitle = make('strong', '', '小山雀救急小抄');
  const helpClose = make('button', 'lj-shima-help-close', '×');
  helpClose.type = 'button'; helpClose.setAttribute('aria-label', '关闭小抄');
  const helpReason = make('b', 'lj-shima-help-reason');
  const helpText = make('p');
  const helpActions = make('div', 'lj-shima-help-actions');
  helpCard.append(helpTitle, helpClose, helpReason, helpText, helpActions);
  control.append(button, bubble, menu, helpCard);
  document.body.append(control);

  let destroyed = false, isOpen = false, hovered = false, focused = false, gesture = null, suppressUntil = 0, errorText = '';
  let saved = store.read(), mapId = getMapId(), savedPoint, savedEdge;
  let ambient = { season: 'none', daypart: 'none', weather: 'none' }, lastSvgSignature;
  let castCrowded = false;
  let update = { kind: 'none', signature: '' }, pendingSpeech = false, dismissed = false;
  let updateText = '', guardKind = 'none', guardFloor = 0, returningFocus = false;
  const nextGuardFloor = new Map();
  let birdScale, outer = 58, castCompanion = null, perchedMode = false, openAnchorPlanner = null, openCastPanel = null;
  const media = window.matchMedia?.('(prefers-color-scheme: dark)');

  // LJ-3.5.2: the bird only schedules animation during a visible interaction.
  function restBird() {
    clear('motion');
    control.removeAttribute('data-bird-motion');
  }
  function animateBird() {
    if (destroyed || isOpen || document.hidden) return;
    clear('motion');
    control.setAttribute('data-bird-motion', '');
    timers.motion = later(restBird, 3000);
  }
  on(document, 'visibilitychange', () => { if (document.hidden) restBird(); });

  function companionSnapshot() {
    const theme = readThemePreference(saved);
    const uiTheme = theme === 'night' || (theme === 'auto' && media?.matches) ? 'night' : 'day';
    return {
      isOpen,
      edgeHidden: control.getAttribute('data-edge-hidden') || null,
      dockEdge: savedEdge || nearestEdge(),
      savedEdge: savedEdge || null,
      hasSavedPoint: Boolean(savedPoint),
      hovered,
      focused,
      menuOpen: !menu.hidden,
      helpOpen: !helpCard.hidden,
      speechOpen: !bubble.hidden,
      dragging: Boolean(gesture?.dragging),
      ambient: { ...ambient },
      uiTheme,
      enabled: saved.livingJapanSettings?.masterEnabled !== false,
      birdScale: birdScale || 1,
      outer,
    };
  }
  function notifyCompanion() {
    if (!destroyed && castCompanion?.onUpdate) castCompanion.onUpdate(companionSnapshot());
  }

  const controls = mountQuickControls(menu, {
    store,
    getQuotaDrafts: scene => getQuotaDrafts?.(scene),
    getPointTypeIndex: () => getPointTypeIndex?.(),
    onClose: () => closeMenu(true),
    onError: setError,
    host: {
      getMode(snapshot) {
        const legacy = snapshot.extensionUi?.interfaceMode;
        return mapPreferences?.getMode ? mapPreferences.getMode(legacy) : (legacy === 'simple' ? 'simple' : 'author');
      },
      setMode(id) {
        if (mapPreferences?.setMode) return mapPreferences.setMode(id);
        return store.update(draft => { (draft.extensionUi ||= {}).interfaceMode = id; });
      },
      openPanel: requestOpen,
      openCastPanel: () => { closeMenu(false); void (openCastPanel || openAnchorPlanner)?.(); },
      openAnchorPlanner: () => { closeMenu(false); void openAnchorPlanner?.(); },
      update: activateNotice,
    },
  });

  function box() {
    const view = window.visualViewport;
    return { left: view?.offsetLeft || 0, top: view?.offsetTop || 0, width: view?.width || window.innerWidth, height: view?.height || window.innerHeight };
  }
  function mobileGuardAnchor() {
    if (document.body.dataset.ljMobileBar !== 'active' || document.querySelector('[data-lj-guide],#living-japan-workflow-tour')) return null;
    return document.querySelector('#living-japan-mobile-cast-bar [data-cast-action="open-main-panel"]');
  }
  function openPanelRect() {
    if (!isOpen || !control.hasAttribute('data-keep-with-panel')) return null;
    const panel = document.getElementById?.('living-japan-viewport');
    if (!panel || panel.hidden) return null;
    const rect = panel.getBoundingClientRect?.();
    return rect && rect.width > 0 && rect.height > 0 ? rect : null;
  }
  function applyPosition(value, edge) {
    const view = box(), maxX = Math.max(view.left, view.left + view.width - outer), maxY = Math.max(view.top, view.top + view.height - outer);
    const rawX = edge === 'left' ? view.left : edge === 'right' ? maxX : Math.max(view.left, Math.min(maxX, value.x));
    const rawY = edge === 'top' ? view.top : edge === 'bottom' ? maxY : Math.max(view.top, Math.min(maxY, value.y));
    const applied = { x: Math.round(rawX), y: Math.round(rawY) };
    control.style.left = `${applied.x}px`; control.style.top = `${applied.y}px`; control.style.right = 'auto'; control.style.bottom = 'auto';
    notifyCompanion();
    return applied;
  }
  function nearestEdge() {
    const rect = control.getBoundingClientRect(), view = box();
    const snapGap = castCompanion?.getEdgeSnapGap?.() ?? EDGE_SNAP_GAP;
    if (!rect.width && !rect.height) return savedEdge || (!savedPoint ? 'right' : null);
    if (!savedPoint && !savedEdge && window.getComputedStyle?.(control)?.position !== 'fixed') return 'right';
    const hit = [['left', rect.left - view.left], ['right', view.left + view.width - rect.right], ['top', rect.top - view.top], ['bottom', view.top + view.height - rect.bottom]]
      .filter(([, gap]) => gap >= -4 && gap <= snapGap).sort((a, b) => a[1] - b[1])[0]?.[0] || null;
    return hit;
  }
  // LJ-R28-FAB-VIEWPORT: SillyTavern's transformed root can have zero height on a fresh mobile screen.
  function positionInViewport() {
    control.toggleAttribute('data-saved-position', Boolean(savedPoint));
    if (savedPoint) {
      applyPosition(savedPoint, savedEdge);
      return;
    }
    const view = box();
    control.style.setProperty('--lj-entry-view-top', view.top + 'px');
    control.style.setProperty('--lj-entry-view-bottom', (view.top + view.height) + 'px');
    control.style.setProperty('--lj-entry-view-right', (view.left + view.width) + 'px');
    control.style.left = ''; control.style.top = '';
    control.style.right = ''; control.style.bottom = '';
    notifyCompanion();
  }
  function positionSpeech() {
    if (bubble.hidden) return;
    const dock = bubble.dataset.speechKind === 'guard' && mobileGuardAnchor();
    const view = box(), rect = (dock || control).getBoundingClientRect();
    const leftRoom = rect.left - view.left - 12;
    const rightRoom = view.left + view.width - rect.right - 12;
    const right = rightRoom > leftRoom;
    const sideRoom = right ? rightRoom : leftRoom;
    const above = rect.top - view.top, below = view.top + view.height - rect.bottom;
    const vertical = dock || sideRoom < 145 && Math.max(above, below) >= 160;
    const space = Math.max(1,vertical ? view.width - 12 : sideRoom);
    control.style.setProperty('--lj-bubble-space',space+'px');
    layoutSpeech(space);
    // LJ-R62D-BIRD-SPEECH: keep the whole sentence readable when the bird sits near the screen centre.
    if (vertical) {
      const down = !dock && below > above;
      control.dataset.bubbleSide = down ? 'below' : 'above';
      const left = Math.max(view.left + 6, Math.min(rect.left + (rect.width - bubble.offsetWidth) / 2, view.left + view.width - 6 - bubble.offsetWidth));
      control.style.setProperty('--lj-bubble-left', (dock ? left : left - rect.left) + 'px');
      const top = down ? rect.height + 9 : -bubble.offsetHeight - 9;
      control.style.setProperty('--lj-bubble-top', (dock ? Math.max(view.top + 3, rect.top + top) : top) + 'px');
      control.style.setProperty('--lj-tail-left', (rect.left + rect.width / 2 - left - 3) + 'px');
      return;
    }
    control.dataset.bubbleSide = right ? 'right' : 'left';
    const height = bubble.offsetHeight;
    const panelRect = openPanelRect();
    const minViewportTop = panelRect && rect.top < panelRect.top + 60 ? Math.max(view.top + 3, panelRect.top + 54) : view.top + 3;
    const top = rect.top - view.top < 48 ? 0 : (rect.height - height) / 2;
    const offset = Math.min(view.top + view.height - height - rect.top - 3, Math.max(minViewportTop - rect.top, top));
    control.style.setProperty('--lj-bubble-top', offset + 'px');
    control.style.setProperty('--lj-tail-top', Math.min(height - 9, Math.max(6, rect.height / 2 - offset - 3)) + 'px');
  }
  function layoutSpeech(space) {
    const style = document.defaultView.getComputedStyle(announcement), frame = document.defaultView.getComputedStyle(bubble);
    const font = [style.fontStyle,style.fontWeight,style.fontSize,style.fontFamily].join(' ');
    const inset = ['paddingLeft','paddingRight','borderLeftWidth','borderRightWidth'].reduce((sum,k)=>sum+(parseFloat(frame[k]) || 0),0);
    const firstInset = Math.max(0,dismiss.offsetWidth + 5 - (parseFloat(frame.paddingRight) || 0));
    const width = Math.max(1,Math.floor(Math.min(space-inset,parseFloat(style.fontSize)*16)));
    const key = [speechText,width,font,style.letterSpacing,firstInset].join('|');
    if (key === speechLayout) return;
    speechLayout = key;
    speechMeasure.font = font;
    speechMeasure.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
    const fits = (s,budget) => speechMeasure.measureText(s).width <= budget;
    const nodes = [];
    const paragraphs = speechText.split('\n');
    for (const [p,paragraph] of paragraphs.entries()) {
      if (p) nodes.push(document.createTextNode('\n'));
      const clauses = speechClauses(paragraph);
      const wrapAt = paragraphs.length===1 && clauses.length>1
        ? Math.min(width,Math.max(...clauses.map((part,i)=>Math.ceil(speechMeasure.measureText(part).width)+(i?0:firstInset)))) : width;
      let line = '', budget = wrapAt - (nodes.length ? 0 : firstInset);
      function flush() {
        const span = make('span','lj-shima-speech-line');
        for (const [i,word] of line.split(speechTerm).entries()) span.append(i%2 ? make('span','lj-shima-nowrap',word) : document.createTextNode(word));
        if (!nodes.length) span.style.paddingInlineEnd = firstInset+'px';
        nodes.push(span);
        line = ''; budget = wrapAt;
      }
      function nextLine() { flush(); nodes.push(make('br')); }
      for (const clause of clauses) {
        if (line && !fits(line+clause,budget)) nextLine();
        if (fits(line+clause,budget)) { line += clause; continue; }
        for (const unit of speechUnits(clause)) {
          if (line && !fits(line+unit,budget)) nextLine();
          if (fits(unit,budget)) { line += unit; continue; }
          for (const char of unit) {
            if (line && !fits(line+char,budget)) nextLine();
            line += char;
          }
        }
      }
      if (line) flush();
    }
    announcement.replaceChildren(...nodes);
  }
  on(document.fonts,'loadingdone',()=>{speechLayout='';positionSpeech();});
  if (document.defaultView.ResizeObserver) {
    const fontSizeObserver = new document.defaultView.ResizeObserver(positionSpeech);
    fontSizeObserver.observe(announcement);
    cleanup.push(()=>fontSizeObserver.disconnect());
  }
  function hideSpeech() {
    clear('speech');
    bubble.hidden = true;
    speechDrag = null;
    speechOffset = {x:0,y:0};
    bubble.style.translate = '';
    delete bubble.dataset.moved;
    delete bubble.dataset.timed;
  }
  // LJ-BASE14-GUARD-COOLDOWN: once dismissed, repeat only after enough new story replies.
  function snoozeGuard() {
    const major = guardKind === 'missing-both' || guardKind.includes('macro');
    nextGuardFloor.set(guardKind, guardFloor + (major ? 6 : 12));
  }
  const guardSnoozed = () => guardFloor < (nextGuardFloor.get(guardKind) ?? 0);
  function showSpeech(automatic) {
    const guard = birdGuards[guardKind];
    if (guard ? automatic && guardSnoozed() : (!updateText || dismissed || update.kind === 'reloading')) return;
    if (returningFocus || gesture?.dragging || !helpCard.hidden || !menu.hidden || (isOpen && !control.hasAttribute('data-keep-with-panel'))) return;
    reveal();
    pendingSpeech = false;
    clear('speech');
    bubble.dataset.speechKind = guard ? 'guard' : 'update';
    speechText = guard?.speech ?? updateText;
    announcement.disabled = !guard && Boolean(update.program?.updating);
    bubble.hidden = false;
    positionSpeech();
    if (automatic) {
      if (guard && nextGuardFloor.has(guardKind)) snoozeGuard();
      bubble.dataset.timed = 'true';
      // A second real send can renew a warning while the previous fade is still running.
      for (const animation of bubble.getAnimations()) animation.currentTime = 0;
      timers.speech = later(() => { hideSpeech(); scheduleIdle(); }, guard ? 9000 : 8000);
    } else {
      delete bubble.dataset.timed;
    }
  }
  function activateNotice() {
    if (update.program?.updating || update.kind === 'reloading') return;
    const action = update.program?.available ? onProgramUpdate : update.packs?.available ? onPackUpdate : null;
    if (!action) return;
    hideSpeech(); closeMenu();
    try { Promise.resolve(action()).catch(setError); } catch (error) { setError(error); }
  }
  function setUpdateSummary(next) {
    const changed = next.signature !== update.signature;
    const previousKind = update.kind;
    update = next;
    control.dataset.updateTrack = next.kind;
    dot.hidden = next.kind === 'none';
    const count = next.packs?.items?.length || 0;
    const pack = count === 1 ? next.packs.items[0].name : null;
    const text = next.kind === 'both' ? '啾！本体和资料包都有更新啦 ✦' :
      next.kind === 'program' ? '啾！本体有新版本，点我更新 ↻' :
      next.kind === 'packs' ? (pack ? '啾！' + pack + '资料有更新 ✦' : '啾！' + count + ' 个资料包有更新 ✦') : '';
    updateText = next.program?.updating ? '正在更新…' : text;
    controls.setUpdateSummary(next);
    if (changed) dismissed = false;
    if (guardKind !== 'none') return;
    if (!text) {
      hideSpeech(); pendingSpeech = false; dismissed = false;
      if (previousKind !== next.kind) scheduleIdle();
      return;
    }
    if (changed) { pendingSpeech = true; showSpeech(true); }
    else if (!bubble.hidden) {
      announcement.textContent = updateText;
      announcement.disabled = Boolean(next.program?.updating);
      positionSpeech();
    }
  }
  let guardNeedsCalendar = false;
  function setGuardSummary({kind = 'none', floor = guardFloor, hasDate, chatChanged = false} = {}) {
    const previous = guardKind;
    const previousFloor = guardFloor;
    guardFloor = chatChanged ? 0 : floor;
    guardKind = Object.hasOwn(birdGuards, kind) ? kind : 'none';
    if (chatChanged || guardKind === 'none') nextGuardFloor.clear();
    if (guardKind === 'none' && previous === 'none') return;
    const needsCalendar = guardKind === 'ambiguous-place' && hasDate === false;
    if (guardKind !== previous || guardNeedsCalendar !== needsCalendar || chatChanged) { closeHelp(); hideSpeech(); }
    else if (guardFloor === previousFloor) return;
    guardNeedsCalendar = needsCalendar;
    pendingSpeech = guardKind === 'none' ? Boolean(updateText) && !dismissed : !guardSnoozed();
    if (pendingSpeech) showSpeech(true);
    else if (bubble.hidden) scheduleIdle();
  }
  function focusBird() {
    returningFocus = true;
    try { (mobileGuardAnchor() || button).focus({preventScroll:true}); } finally { returningFocus = false; }
  }
  function closeHelp(restoreFocus = false) {
    if (helpCard.hidden) return;
    helpCard.hidden = true;
    if (restoreFocus) focusBird();
    scheduleIdle();
  }
  function openHelp() {
    const guard = birdGuards[guardKind];
    if (!guard) return;
    hideSpeech();
    helpReason.textContent = guard.reason;
    helpText.textContent = guard.help;
    const actions = guardNeedsCalendar ? ['calendar', ...guard.actions] : guard.actions;
    helpActions.replaceChildren(...actions.map(id => {
      const action = make('button', '', guardActionLabels[id]);
      action.type = 'button'; action.dataset.guardAction = id;
      return action;
    }));
    helpCard.hidden = false;
    positionCard(helpCard);
    helpClose.focus({preventScroll:true});
  }
  // LJ-5.4-GUARD-DRAG: a drag moves only this reminder; an ordinary click still opens its help.
  on(announcement, 'pointerdown', event => {
    if (event.button !== 0 || event.isPrimary === false) return;
    movedSpeech = false;
    speechDrag = {id:event.pointerId, x:event.clientX, y:event.clientY, rect:bubble.getBoundingClientRect(), offset:speechOffset};
    try { announcement.setPointerCapture(event.pointerId); } catch {}
  });
  on(announcement, 'pointermove', event => {
    if (event.pointerId !== speechDrag?.id) return;
    const {rect,offset} = speechDrag, view = box();
    const dx = event.clientX - speechDrag.x, dy = event.clientY - speechDrag.y;
    if (!movedSpeech && Math.hypot(dx,dy) < 6) return;
    movedSpeech = true;
    clear('speech');
    bubble.dataset.moved = 'true';
    const clamp = (n,lo,hi)=>Math.max(lo,Math.min(hi,n));
    speechOffset = {
      x:offset.x + clamp(dx,view.left + 3 - rect.left,view.left + view.width - 3 - rect.right),
      y:offset.y + clamp(dy,view.top + 3 - rect.top,view.top + view.height - 3 - rect.bottom),
    };
    bubble.style.translate = speechOffset.x + 'px ' + speechOffset.y + 'px';
    event.preventDefault();
  });
  for (const name of ['pointerup','pointercancel','lostpointercapture']) on(announcement,name,event=>{
    if (event.pointerId === speechDrag?.id) speechDrag = null;
  });
  on(announcement, 'click', event => {
    if (movedSpeech && event.detail) { movedSpeech = false; return; }
    if (guardKind === 'none') activateNotice(); else openHelp();
  });
  on(helpClose, 'click', () => closeHelp(true));
  on(helpCard, 'click', event => {
    const action = event.target.closest?.('[data-guard-action]');
    if (!action) return;
    const id = action.dataset.guardAction;
    if (id !== 'copy') closeHelp();
    try {
      if (id === 'copy' && !action.style.minWidth) action.style.minWidth = `${Math.ceil(action.getBoundingClientRect().width || 64)}px`;
      Promise.resolve(onGuardAction?.(id)).then(() => {
        if (id === 'copy') action.textContent = '✓ 已复制';
      }).catch(setError);
    } catch (error) { setError(error); }
  });
  on(dismiss, 'click', () => {
    if (guardKind === 'none') dismissed = true;
    else snoozeGuard();
    pendingSpeech = false; hideSpeech(); focusBird(); scheduleIdle();
  });
  function restorePosition() {
    const position = mapPreferences?.read(mapId) || legacyEntryPosition(saved);
    savedPoint = position?.position || null;
    savedEdge = position?.edge || null;
    positionInViewport();
    if (!menu.hidden) positionCard(menu);
    if (!helpCard.hidden) positionCard(helpCard);
    scheduleIdle();
  }
  function syncBirdSize() {
    const scale = normalizeBirdScale(mapPreferences?.getBirdScale?.(saved.extensionUi?.birdScale) ?? saved.extensionUi?.birdScale);
    if (scale === birdScale) return;
    birdScale = scale;
    outer = Math.round(58 * scale);
    const inner = Math.round(56 * scale);
    const dimensions = {outer, inner, margin:Math.max(1, Math.round((outer - inner) / 2)),
      peek:Math.round(26 * scale), dot:Math.round(11 * Math.min(1.6, 0.7 + 0.3 * scale))};
    for (const [name, px] of Object.entries(dimensions)) control.style.setProperty('--lj-bird-' + name, px + 'px');
    restorePosition(); positionSpeech();
  }
  function reveal() {
    clear('idle');
    castCompanion?.cancelSlowCollapse?.();
    if (control.hasAttribute('data-edge-hidden')) {
      control.removeAttribute('data-edge-hidden');
      render();
    }
  }
  function commitEdgeHide(edge) {
    const stillBlockedByOpen = isOpen && !control.hasAttribute('data-keep-with-panel');
    if (edge && !gesture && !hovered && !focused && !castCompanion?.blocksIdle?.() && !stillBlockedByOpen && menu.hidden && helpCard.hidden && bubble.hidden) {
      control.setAttribute('data-edge-hidden', edge);
      render();
    }
  }
  function scheduleIdle() {
    clear('idle');
    if (control.hasAttribute('data-edge-hidden')) return;
    const blockedByOpen = isOpen && !control.hasAttribute('data-keep-with-panel');
    if (destroyed || gesture || hovered || focused || castCompanion?.blocksIdle?.() || blockedByOpen || !menu.hidden || !helpCard.hidden || !bubble.hidden) return;
    const initialEdge = savedEdge || nearestEdge();
    if (!initialEdge) return;
    const idleMs = castCompanion?.getIdleHideMs?.() ?? IDLE_HIDE_MS;
    timers.idle = later(() => {
      timers.idle = null;
      const edge = savedEdge || nearestEdge();
      const stillBlockedByOpen = isOpen && !control.hasAttribute('data-keep-with-panel');
      if (!edge || gesture || hovered || focused || castCompanion?.blocksIdle?.() || stillBlockedByOpen || !menu.hidden || !helpCard.hidden || !bubble.hidden) return;
      if (castCompanion?.beginSlowAutoCollapse?.(edge, () => commitEdgeHide(savedEdge || nearestEdge()))) return;
      commitEdgeHide(edge);
    }, idleMs);
  }
  function render() {
    const active = saved.livingJapanSettings?.masterEnabled !== false;
    button.setAttribute('data-enabled', String(active)); button.setAttribute('data-error', String(Boolean(errorText)));
    const label = `Living Japan · 提示注入${active ? '已开启' : '已暂停'}；左键单击打开面板，双击切换总开关，右键或长按快捷开关`;
    button.title = errorText ? `${label}\n${errorText}` : label; button.setAttribute('aria-label', button.title);
    const theme = readThemePreference(saved);
    const uiTheme = theme === 'night' || (theme === 'auto' && media?.matches) ? 'night' : 'day';
    const edge = control.getAttribute('data-edge-hidden') || 'none';
    const perched = edge === 'none' ? perchedMode : false;
    const { season, daypart, weather } = ambient;
    control.setAttribute('data-theme', uiTheme);
    control.setAttribute('data-enabled', String(active));
    control.setAttribute('data-weather', weather);
    const signature = [active, edge, perched, season, daypart, weather, uiTheme].join('|');
    if (lastSvgSignature !== signature) {
      button.innerHTML = buildShimaEnagaSvg({ enabled: active, showBadge: true, edge, perched, season, daypart, weather, uiTheme });
      button.append(dot);
      lastSvgSignature = signature;
    }
    notifyCompanion();
  }
  // LJ-ENTRY-WITH-PANEL: the host owns the floating bird while the workspace lives in an iframe.
  function syncPanelPreference() {
    const keep = mapPreferences?.getKeepBirdWithPanel?.() ?? (saved.extensionUi?.keepBirdWithPanel === true);
    if (control.hasAttribute('data-keep-with-panel') === keep) return;
    control.toggleAttribute('data-keep-with-panel', keep);
    if (!keep && isOpen) { closeHelp(); hideSpeech(); if (!menu.hidden) closeMenu(); }
    else if (pendingSpeech) showSpeech(true);
  }
  function setError(error) {
    errorText = error ? String(error.message || error) : '';
    controls.setError(error);
    render();
  }
  function positionCard(card) {
    const dock = card === helpCard && mobileGuardAnchor();
    const view = box(), rect = (dock || control).getBoundingClientRect();
    card.style.maxHeight = Math.max(1, view.height - 16) + 'px';
    card.style.maxWidth = Math.max(1, view.width - 16) + 'px';
    const size = card.getBoundingClientRect();
    const width = Math.min(size.width || 272, view.width - 16), height = Math.min(size.height || 320, view.height - 16);
    const left = Math.max(view.left + 8, Math.min(view.left + view.width - width - 8, rect.right - width));
    const preferredTop = rect.top - height - 8;
    const top = Math.max(view.top + 8, Math.min(view.top + view.height - height - 8, preferredTop >= view.top + 8 ? preferredTop : rect.bottom + 8));
    card.style.left = `${Math.round(left)}px`; card.style.top = `${Math.round(top)}px`;
  }
  function closeMenu(restoreFocus = false) {
    menu.hidden = true;
    control.setAttribute('data-menu-open', 'false');
    button.setAttribute('aria-expanded', 'false');
    if (restoreFocus && (!isOpen || control.hasAttribute('data-keep-with-panel'))) button.focus();
    if (pendingSpeech) showSpeech(true);
    scheduleIdle();
    notifyCompanion();
  }
  function openMenu({prepareMap = true} = {}) {
    clear('click'); clear('press'); reveal();
    if (!menu.hidden) return;
    closeHelp(); hideSpeech(); menu.hidden = false;
    controls.render();
    control.setAttribute('data-menu-open', 'true');
    button.setAttribute('aria-expanded', 'true');
    positionCard(menu);
    controls.focusFirst();
    if (prepareMap && !isOpen) onMenuOpen?.();
    notifyCompanion();
  }
  function requestOpen(fromBird = false) {
    closeHelp(); closeMenu();
    if (isOpen && !fromBird) return;
    const action = isOpen ? closeIfEditingExclusive : open;
    try { Promise.resolve(action?.()).catch(setError); } catch (error) { setError(error); }
  }
  function toggleInjection() {
    closeMenu();
    const targetMap = mapId;
    store.update(draft => {
      const settings = draft.livingJapanSettings ||= {};
      settings.masterEnabled = settings.masterEnabled === false;
    }).then(() => {
      if (destroyed || mapId !== targetMap) return;
      animateBird();
      clear('pulse');
      const awake = store.read().livingJapanSettings?.masterEnabled !== false;
      control.setAttribute('data-pulse', awake ? 'wake' : 'sleep');
      timers.pulse = later(() => { timers.pulse = null; control.removeAttribute('data-pulse'); }, PULSE_MS);
    }).catch(setError);
  }
  on(button, 'click', event => {
    event.preventDefault(); event.stopPropagation();
    if (event.detail === 0) { clear('click'); requestOpen(true); return; }
    if (event.button !== 0 || now() < suppressUntil) return;
    if (timers.click !== null) { clear('click'); toggleInjection(); return; }
    timers.click = later(() => {
      timers.click = null;
      requestOpen(true);
    }, SINGLE_CLICK_MS);
  });
  on(button, 'contextmenu', event => {
    event.preventDefault(); event.stopPropagation();
    if (gesture?.dragging) return;
    if (gesture) { gesture.long = true; suppressUntil = now() + 700; }
    openMenu();
  });
  on(button, 'keydown', event => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) { event.preventDefault(); openMenu(); }
    else if (event.key === 'Escape') closeMenu(true);
  });
  on(button, 'pointerdown', event => {
    animateBird();
    if (event.button === 2) clear('click');
    if (event.button !== undefined && event.button !== 0) return;
    if (gesture) return;
    suppressUntil = 0;
    reveal(); const rect = control.getBoundingClientRect();
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, dragging: false, long: false };
    try { button.setPointerCapture?.(event.pointerId); } catch { /* Capture is optional in embedded WebViews. */ }
    clear('press');
    if (event.pointerType === 'touch' || event.pointerType === 'pen') timers.press = later(() => {
      timers.press = null; if (!gesture || gesture.dragging) return;
      gesture.long = true; suppressUntil = now() + 700; openMenu();
    }, LONG_PRESS_MS);
  });
  function moveGesture(event) {
    if (!gesture || event.pointerId !== gesture.id) return;
    if (gesture.long) { event.preventDefault(); return; }
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    if (!gesture.dragging && Math.hypot(dx, dy) < 8) return;
    if (!gesture.dragging) { gesture.dragging = true; closeHelp(); hideSpeech(); clear('press'); clear('click'); closeMenu(); control.setAttribute('data-dragging', 'true'); notifyCompanion(); }
    gesture.point = applyPosition({ x: gesture.left + dx, y: gesture.top + dy }); event.preventDefault();
  }
  on(button, 'pointermove', event => { if (!gesture?.companion) moveGesture(event); });
  on(document, 'pointermove', event => { if (gesture?.companion) moveGesture(event); });
  function finish(event) {
    if (!gesture || (event.pointerId !== undefined && event.pointerId !== gesture.id)) return;
    const done = gesture; gesture = null; clear('press'); control.removeAttribute('data-dragging');
    if (!done.companion) {
      try { button.releasePointerCapture?.(done.id); } catch { /* Capture may already have ended. */ }
    }
    if (done.dragging) {
      suppressUntil = now() + 500;
      savedEdge = nearestEdge();
      savedPoint = applyPosition(done.point, savedEdge);
      const position = { ...savedPoint }, edge = savedEdge;
      const owner = mapId;
      const savedPosition = mapPreferences ? mapPreferences.save(owner, position, edge)
        : store.update(draft => { draft.extensionUi ||= {}; draft.extensionUi.entryPosition = position; draft.extensionUi.entryDockEdge = edge; return draft; });
      savedPosition.then(() => { if (!destroyed && owner === mapId && !gesture) restorePosition(); }).catch(setError);
    } else if (done.long || event.type !== 'pointerup') {
      clear('click'); suppressUntil = now() + 500;
    }
    if (pendingSpeech) showSpeech(true);
    scheduleIdle();
    notifyCompanion();
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) on(button, type, finish);
  for (const type of ['pointerup', 'pointercancel']) on(document, type, finish);
  on(control, 'pointerenter', event => {
    if (event.pointerType === 'touch') return;
    animateBird(); hovered = true; reveal(); showSpeech(false);
  });
  on(control, 'pointerleave', event => {
    if (event.pointerType === 'touch') return;
    hovered = false; if (!focused && !speechDrag) hideSpeech(); scheduleIdle();
  });
  on(control, 'focusin', () => { focused = true; reveal(); showSpeech(false); });
  on(control, 'focusout', event => { focused = control.contains(event.relatedTarget); if (!focused && !hovered) hideSpeech(); scheduleIdle(); });
  on(document, 'pointerdown', event => {
    if (!menu.hidden && !control.contains(event.target)) closeMenu();
    if (!helpCard.hidden && !helpCard.contains(event.target)) closeHelp();
  });
  on(document, 'keydown', event => {
    if (event.key === 'Escape' && !helpCard.hidden) { event.preventDefault(); closeHelp(true); }
  });
  on(window, 'blur', () => { if (isOpen && control.hasAttribute('data-keep-with-panel') && !menu.hidden) closeMenu(); });
  function viewportChanged() {
    positionInViewport(); positionSpeech();
    if (!menu.hidden) positionCard(menu);
    if (!helpCard.hidden) positionCard(helpCard);
    scheduleIdle();
  }
  on(window, 'resize', viewportChanged); on(window.visualViewport, 'resize', viewportChanged); on(window.visualViewport, 'scroll', viewportChanged);
  on(media, 'change', render);
  const unsubscribePreferences = mapPreferences?.subscribe?.(key => {
    if (key === 'birdScale') { syncBirdSize(); return; }
    syncPanelPreference();
    if (key !== 'keepBirdWithPanel') controls.render();
  });
  const unsubscribe = store.subscribe?.((value, key) => {
    saved = value; syncBirdSize();
    if (key === 'birdScale') return;
    syncPanelPreference(); render();
    const nextMap = getMapId();
    if (nextMap !== mapId) {
      mapId = nextMap;
      clear('click');
      if (gesture) {
        clear('press');
        control.removeAttribute('data-dragging');
        gesture = null;
      }
      restorePosition();
    } else if (!mapPreferences && !gesture) {
      const position = legacyEntryPosition(saved);
      if ((position?.edge || null) !== savedEdge || position?.position?.x !== savedPoint?.x || position?.position?.y !== savedPoint?.y) restorePosition();
    }
  });
  syncPanelPreference(); render(); syncBirdSize();
  function destroy() {
    if (destroyed) return; destroyed = true; Object.keys(timers).forEach(clear); unsubscribe?.(); unsubscribePreferences?.(); controls.destroy();
    cleanup.forEach(fn => fn()); control.remove();
    if (instances.get(document) === destroy) instances.delete(document);
  }
  instances.set(document, destroy);
  return {
    button, control, destroy, animateBird, setError, openMenu, setUpdateSummary, setGuardSummary, setWrapperChoices: controls.setWrapperChoices,
    setAmbientState(state) {
      const season = SEASONS.has(state?.season) ? state.season : 'none';
      const daypart = DAYPARTS.has(state?.daypart) ? state.daypart : 'none';
      const weather = WEATHER.has(state?.weather) ? state.weather : 'none';
      if (destroyed || (season === ambient.season && daypart === ambient.daypart && weather === ambient.weather)) return;
      if (ambient.daypart !== 'none' || ambient.weather !== 'none') animateBird();
      ambient = { season, daypart, weather };
      render();
    },
    setQuotaDraftReader(read, readIndex) { getQuotaDrafts = read; getPointTypeIndex = readIndex; },
    setAnchorPlannerOpener(fn) { openAnchorPlanner = fn; },
    setCastPanelOpener(fn) { openCastPanel = fn; },
    attachCastCompanion(companion) {
      castCompanion = companion || null;
      if (!castCompanion) {
        perchedMode = false;
        control.removeAttribute('data-cast-perched');
        delete control.dataset.castPerchKind;
        render();
        scheduleIdle();
      } else {
        scheduleIdle();
        notifyCompanion();
      }
    },
    setPerchedMode(mode) {
      const next = (mode === 'top' || mode === 'bottom' || mode === 'side')
        ? mode
        : (mode ? 'side' : false);
      if (perchedMode === next) return;
      perchedMode = next;
      control.toggleAttribute('data-cast-perched', Boolean(next));
      if (next) control.dataset.castPerchKind = next;
      else delete control.dataset.castPerchKind;
      render();
    },
    revealFromCompanion() {
      reveal();
      scheduleIdle();
      notifyCompanion();
    },
    scheduleCompanionIdle() {
      scheduleIdle();
    },
    setCrowdedMode(value) {
      castCrowded = value;
      if (!value) {
        control.removeAttribute('data-keep-default-anchor');
        return;
      }
      const edge = savedEdge || nearestEdge();
      if (!edge || control.hasAttribute('data-edge-hidden')) return;
      control.toggleAttribute('data-keep-default-anchor', !savedPoint && edge === 'right');
      if (!gesture && menu.hidden && helpCard.hidden && bubble.hidden) {
        control.setAttribute('data-edge-hidden', edge);
        render();
      }
    },
    collapseToEdge() {
      const edge = savedEdge || nearestEdge();
      if (!edge) return false;
      clear('idle');
      castCompanion?.cancelSlowCollapse?.();
      if (!menu.hidden) closeMenu(false);
      closeHelp();
      hideSpeech();
      control.setAttribute('data-edge-hidden', edge);
      render();
      return true;
    },
    beginCompanionDrag(event) {
      if (destroyed || gesture) return false;
      if (event?.button !== undefined && event.button !== 0) return false;
      suppressUntil = 0;
      reveal();
      const rect = control.getBoundingClientRect();
      gesture = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        left: rect.left,
        top: rect.top,
        dragging: false,
        long: false,
        companion: true,
      };
      return true;
    },
    getCompanionSnapshot: companionSnapshot,
    setOpen(value) {
      const leavingPanel = isOpen && !value;
      isOpen = Boolean(value);
      if (isOpen) restBird();
      control.setAttribute('data-panel-open', String(isOpen));
      positionInViewport();
      if (isOpen && !control.hasAttribute('data-keep-with-panel')) { closeHelp(); hideSpeech(); }
      else if (pendingSpeech) showSpeech(true);
      if (leavingPanel && castCompanion && (savedEdge || nearestEdge())) {
        clear('idle');
        control.setAttribute('data-edge-hidden', savedEdge || nearestEdge());
        render();
      } else if (isOpen && !menu.hidden) closeMenu(false);
      else scheduleIdle();
      notifyCompanion();
    },
  };
}
