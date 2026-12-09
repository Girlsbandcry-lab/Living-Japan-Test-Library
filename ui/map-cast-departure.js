import {esc} from './dom.js';

const modeNames = {walking:'步行',driving:'打车',location_only:'仅地点'};
const endpointName = (place,actor) => actor?.name || place?.shortName || place?.name || place?.label || '';

export function createMapCastDeparture({host,onMode,onClear,onDepart,onManage,onClose,isMobile}) {
  host.classList.add('lj-cast-route-footer');
  host.innerHTML = '<div class="lj-cast-route-summary" aria-live="polite"></div>' +
    '<div class="lj-cast-route-line"><div class="lj-cast-route-modes" role="group" aria-label="出行方式"></div>' +
    '<div class="lj-cast-route-compact"><button type="button" data-route-mode-picker aria-label="选择出行方式" aria-expanded="false"></button><div class="lj-cast-route-options" role="group" aria-label="出行方式" hidden></div></div>' +
    '<button type="button" data-cast-route-action="manage">角色定位</button>' +
    '<button type="button" data-cast-route-action="clear" data-clear-ready="true">清空</button>' +
    '<button type="button" data-cast-route-action="depart">出发 ↳</button>' +
    '<button type="button" data-cast-route-action="close" aria-label="收起名录"></button></div>';
  const get = key => host.querySelector('[data-cast-route-action="'+key+'"]');
  const summary = host.querySelector('.lj-cast-route-summary'), chips = host.querySelector('.lj-cast-route-modes');
  const compact = host.querySelector('.lj-cast-route-compact'), picker = host.querySelector('[data-route-mode-picker]');
  const optionsBox = host.querySelector('.lj-cast-route-options'), depart = get('depart'), close = get('close');
  let view, lastModes = '', feedbackTimer = 0, closeTimer = 0, closeVersion = 0, busy = false, alive = true;
  const mobile = () => typeof isMobile === 'function' ? Boolean(isMobile()) : Boolean(isMobile);
  function showModes(open) {
    optionsBox.hidden = !open;
    picker.setAttribute('aria-expanded',String(open));
  }
  function cancelAutoClose() { clearTimeout(closeTimer); closeVersion++; showModes(false); }

  function update(next = {}) {
    view = next;
    const complete = Boolean(view.origin && view.destination), hasAny = Boolean(view.origin || view.destination);
    const phone = mobile(), options = view.modes || [];
    host.hidden = !phone && !hasAny;
    host.dataset.mobile = String(phone);
    host.dataset.complete = String(complete);
    const from = endpointName(view.origin,view.originActor), to = endpointName(view.destination,view.destinationActor);
    summary.hidden = !hasAny;
    summary.textContent = (from || '待选起点') + ' → ' + (to || '待选终点');
    summary.title = summary.textContent;
    get('manage').hidden = !phone || complete;
    get('clear').hidden = !hasAny;
    depart.hidden = !complete;
    depart.disabled = !view.ready || busy;
    close.hidden = !phone;
    close.textContent = complete ? '›' : '收起 ›';
    chips.hidden = !complete;
    compact.hidden = !complete || !phone || options.length < 2;
    host.dataset.modeCount = String(options.length);
    const modeKey = JSON.stringify([view.mode,options]);
    if (lastModes !== modeKey) {
      lastModes = modeKey;
      function modeButton({id,label},full) {
        return '<button type="button" data-cast-route-mode="'+esc(id)+'" aria-pressed="'+(view.mode===id)+'" title="'+esc(label)+'">'+esc(full ? label : modeNames[id] || label.split(' ')[0])+'</button>';
      }
      chips.innerHTML = options.map(option=>modeButton(option,false)).join('');
      optionsBox.innerHTML = options.map(option=>modeButton(option,true)).join('');
      picker.textContent = (options.find(option=>option.id===view.mode)?.label || '方式')+' ▴';
      showModes(false);
    }
  }

  function resetFeedback() {
    clearTimeout(feedbackTimer); cancelAutoClose();
    depart.textContent = '出发 ↳'; delete depart.dataset.feedback;
  }
  async function click(event) {
    const button = event.target.closest('button');
    if (!button || !host.contains(button) || button.disabled) return;
    if (button===picker) { showModes(optionsBox.hidden); return; }
    if (button.dataset.castRouteMode) { showModes(false); onMode?.(button.dataset.castRouteMode); return; }
    switch (button.dataset.castRouteAction) {
      case 'manage': onManage?.(); break;
      case 'close': resetFeedback(); onClose?.(true); break;
      case 'clear': resetFeedback(); onClear?.(); break;
      case 'depart': {
        if (busy || !view.ready) return;
        resetFeedback(); const version = closeVersion; busy = true; depart.disabled = true;
        let result;
        try { result = await onDepart?.(); }
        catch (error) { result = {ok:false,error:error.message}; }
        finally { busy = false; }
        if (!alive) return;
        depart.disabled = !view.ready;
        if (!result?.ok) {
          if (result?.error) { summary.hidden = false; summary.textContent = result.error; }
          return;
        }
        depart.textContent = '✓ 已填入'; depart.dataset.feedback = 'true';
        feedbackTimer = setTimeout(resetFeedback,1200);
        if (mobile() && version === closeVersion) {
          const remaining = Math.max(0,(result.writtenAt ?? Date.now()) + 180 - Date.now());
          closeTimer = setTimeout(()=>onClose?.(false),remaining);
        }
        break;
      }
    }
  }
  const blur = event => { if (!compact.contains(event.relatedTarget)) showModes(false); };
  const keydown = event => {
    if (event.key === 'Escape' && !optionsBox.hidden) { event.stopPropagation(); showModes(false); picker.focus(); }
  };
  host.addEventListener('click',click); compact.addEventListener('focusout',blur); compact.addEventListener('keydown',keydown);
  update();
  return {update, cancelAutoClose, destroy() {
    alive = false; clearTimeout(feedbackTimer); clearTimeout(closeTimer);
    host.removeEventListener('click',click); compact.removeEventListener('focusout',blur); compact.removeEventListener('keydown',keydown);
  }};
}
