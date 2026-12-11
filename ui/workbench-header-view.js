import { WORLDBOOK_CLASSIFIER_LABEL } from '../src/sub-api-bindings.js';
import { subApiSlotControl } from './sub-api-binding-select.js';

const slots = [['authorWorkbench', '作者台参谋 AI'], ['worldbookClassifier', WORLDBOOK_CLASSIFIER_LABEL]];

// LJ-WB51-PRESETS: the survey and toolbar edit the same function bindings as Settings.
export function createWorkbenchProfileControls({shell, store, context, onChange, onError}) {
  const controls = new Map(slots.map(([key]) => [key, subApiSlotControl(store, context, key)]));
  function sync() {
    for (const select of shell.querySelectorAll('[data-wb-profile-slot]')) {
      select.innerHTML = controls.get(select.dataset.wbProfileSlot).options();
    }
    const classifier = shell.querySelector('[data-wbp-classifier]');
    if (classifier) classifier.innerHTML = controls.get('worldbookClassifier').options();
  }
  async function save(key, value) {
    try {
      await controls.get(key).save(value);
      onChange(key);
    } finally {
      sync();
    }
  }
  function fields(host) {
    host.innerHTML = slots.map(([key,label]) =>
      `<label>${label}<select data-wb-profile-slot="${key}">${controls.get(key).options()}</select></label>`).join('');
    host.onchange = async event => {
      const select = event.target.closest('[data-wb-profile-slot]');
      if (!select) return;
      select.disabled = true;
      try { await save(select.dataset.wbProfileSlot, select.value); }
      catch (error) { onError(error); }
      finally { select.disabled = false; }
    };
  }
  let menu;
  function mountHeader(host) {
    if (!host) return;
    if (host.firstElementChild) { sync(); return; }
    const doc = host.ownerDocument;
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'wb-btn';
    button.textContent = 'AI 预设';
    button.setAttribute('aria-haspopup','dialog');
    button.setAttribute('aria-expanded','false');
    host.append(button);
    menu = doc.createElement('div');
    menu.popover = 'auto';
    menu.className = 'wb-profiles wb-profile-menu';
    menu.setAttribute('role','dialog');
    menu.setAttribute('aria-label','作者台 AI 预设');
    shell.append(menu);
    menu.addEventListener('toggle',()=>button.setAttribute('aria-expanded',String(menu.matches(':popover-open'))));
    button.onclick = () => {
      if (menu.matches(':popover-open')) { menu.hidePopover(); return; }
      fields(menu);
      menu.showPopover();
      const bounds = button.getBoundingClientRect(), win = doc.defaultView;
      menu.style.left = Math.max(5, Math.min(bounds.left, win.innerWidth-menu.offsetWidth-5))+'px';
      menu.style.top = Math.max(5, Math.min(bounds.bottom+3, win.innerHeight-menu.offsetHeight-5))+'px';
      menu.querySelector('select').focus();
    };
  }
  return {fields, mountHeader, classifier:{options:controls.get('worldbookClassifier').options,save:value=>save('worldbookClassifier',value)}};
}
