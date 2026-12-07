import { mountQuickControls } from '../src/quick-controls.js';
import { resolveActiveWrapper } from '../src/wrapper-modes.js';
import { pulseCue } from './dom.js';

// LJ-R31-QUICK-HEADER: a narrow status cell opens the picker or toggles injection with a second click.
export function createNarrowHeaderGesture(single, double, clock = globalThis) {
  let timer;
  function cancel() {
    clock.clearTimeout(timer);
    timer = undefined;
  }
  return {
    cancel,
    click(button) {
      if (timer !== undefined) {
        cancel();
        double(button);
      } else {
        timer = clock.setTimeout(() => {
          timer = undefined;
          single(button);
        }, 220);
      }
    },
  };
}

export function createHeaderQuickControls(ui, {closeCalendar, getQuotaDrafts}) {
  const {bridge} = ui;
  const triggers = [...document.querySelectorAll('[data-quick-controls-toggle]')];
  const masterButtons = [...document.querySelectorAll('.auto-scan7')];
  let pop, controls, anchor;
  const gesture = createNarrowHeaderGesture(toggle, button => {
    close();
    void toggleMaster(button).catch(error => ui.notify(error.message, 'error'));
  });

  async function toggleMaster(button) {
    const saved = await bridge.store.update(draft => {
      const settings = draft.livingJapanSettings ||= {};
      settings.masterEnabled = settings.masterEnabled === false;
      return draft;
    });
    const enabled = saved.livingJapanSettings.masterEnabled;
    ui.notify(enabled ? '自动提示注入已开启' : '自动提示注入已暂停');
    pulseCue(button);
  }
  function position() {
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - pop.offsetWidth - 8));
    const top = Math.round(rect.bottom + 5);
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = top + 'px';
    pop.style.maxHeight = Math.max(0, window.innerHeight - top - 8) + 'px';
  }
  function close(restoreFocus = false) {
    gesture.cancel();
    if (!anchor) return;
    pop.hidden = true;
    anchor.setAttribute('aria-expanded', 'false');
    if (restoreFocus) anchor.focus({preventScroll:true});
    anchor = null;
    window.removeEventListener('resize', position);
    parent.document.removeEventListener('pointerdown', hostOutside, true);
  }
  function hostOutside() { close(); }
  function open(button) {
    gesture.cancel();
    closeCalendar();
    if (!pop) {
      pop = document.createElement('aside');
      pop.id = 'lj-panel-quick-controls';
      pop.className = 'lj-panel-quick-pop';
      pop.hidden = true;
      document.body.append(pop);
      controls = mountQuickControls(pop, {
        store:bridge.store, normalizeSettings:raw => ui.engine.normalizeSettings(raw),
        getQuotaDrafts, onClose:() => close(true),
      });
      controls.setWrapperChoices(ui.engine?.data?.wrappers, ui.engine?.data?.defaultSettings?.wrapperMode);
    }
    if (anchor && anchor !== button) close();
    anchor = button;
    button.setAttribute('aria-expanded', 'true');
    pop.hidden = false;
    controls.render();
    position();
    controls.focusFirst();
    window.addEventListener('resize', position);
    parent.document.addEventListener('pointerdown', hostOutside, true);
  }
  function toggle(button) {
    if (anchor === button) close(true);
    else open(button);
  }
  function onContextMenu(event) {
    const button = event.target.closest('[data-quick-controls-toggle],.auto-scan7');
    if (!button) return;
    event.preventDefault();
    open(button.closest('.lj-injection-pair')?.querySelector('[data-quick-controls-toggle]') || button);
  }
  function onOutside(event) {
    if (!pop?.contains(event.target) && !event.target.closest('[data-quick-controls-toggle]')) close();
  }
  function onKey(event) {
    if (event.key === 'Escape' && anchor && !event.defaultPrevented) {
      event.preventDefault();
      close(true);
    }
  }
  document.addEventListener('contextmenu', onContextMenu);
  document.addEventListener('pointerdown', onOutside);
  document.addEventListener('keydown', onKey);

  return {
    close,
    handleClick(event, button) {
      if (button.matches('[data-quick-controls-toggle]')) {
        if (button.id === 'autoScanToggle' && event.detail > 0) gesture.click(button);
        else { gesture.cancel(); toggle(button); }
        return true;
      }
      if (button.matches('.auto-scan7')) {
        close();
        void toggleMaster(button).catch(error => ui.notify(error.message, 'error'));
        return true;
      }
      return false;
    },
    render(settings) {
      const active = settings.masterEnabled !== false;
      const activeWrapper = resolveActiveWrapper(settings, ui.engine?.data?.wrappers);
      const label = activeWrapper.shortLabel || '背景';
      const firstChar = Array.from(label)[0] || '背';
      for (const button of masterButtons) {
        button.setAttribute('aria-pressed', String(active));
        button.classList.toggle('on', active);
      }
      for (const button of triggers) {
        const narrow = button.id === 'autoScanToggle';
        button.classList.toggle('on', active);
        const text = narrow ? (active ? firstChar : '停') : label;
        const name = button.querySelector('[data-quick-mode]');
        if (name.textContent !== text) name.textContent = text;
        button.setAttribute('aria-label', '快捷开关，提示注入' + (active ? '已开启' : '已暂停') + '，当前档位' + label);
      }
    },
    destroy() {
      close();
      document.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('keydown', onKey);
      controls?.destroy();
      pop?.remove();
    },
  };
}
