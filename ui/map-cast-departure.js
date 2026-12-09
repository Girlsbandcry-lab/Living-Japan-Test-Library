import {esc} from './dom.js';

const modeNames = {walking:'步行',driving:'打车',location_only:'仅地点'};
const endpointName = (place,actor) => actor?.name || place?.shortName || place?.name || place?.label || '';

export function createMapCastDeparture({host,onMode,onClear,onDepart,onManage,onClose,isMobile}) {
  host.classList.add('lj-cast-route-footer');
  host.innerHTML = '<div class="lj-cast-route-summary" aria-live="polite"></div>' +
    '<div class="lj-cast-route-line"><div class="lj-cast-route-modes" role="group" aria-label="出行方式"></div>' +
    '<select class="lj-cast-route-select" aria-label="出行方式"></select>' +
    '<button type="button" data-cast-route-action="manage">角色定位</button>' +
    '<button type="button" data-cast-route-action="clear" data-clear-ready="true">清空</button>' +
    '<button type="button" data-cast-route-action="depart">出发 ↳</button>' +
    '<button type="button" data-cast-route-action="close" aria-label="收起名录"></button></div>';
  const get = key => host.querySelector('[data-cast-route-action="'+key+'"]');
  const summary = host.querySelector('.lj-cast-route-summary'), chips = host.querySelector('.lj-cast-route-modes');
  const select = host.querySelector('select'), depart = get('depart'), close = get('close');
  let view, lastModes = '', feedbackTimer = 0, closeTimer = 0, busy = false, alive = true;
  const mobile = () => typeof isMobile === 'function' ? Boolean(isMobile()) : Boolean(isMobile);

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
    chips.hidden = !complete || phone;
    select.hidden = !complete || !phone;
    const modeKey = JSON.stringify([view.mode,options]);
    if (lastModes !== modeKey) {
      lastModes = modeKey;
      chips.innerHTML = options.map(({id,label})=>'<button type="button" data-cast-route-mode="'+esc(id)+'" aria-pressed="'+(view.mode===id)+'" title="'+esc(label)+'">'+esc(modeNames[id] || label.split(' ')[0])+'</button>').join('');
      select.innerHTML = options.map(({id,label})=>'<option value="'+esc(id)+'">'+esc(label)+'</option>').join('');
      select.value = view.mode || '';
    }
  }

  function resetFeedback() {
    clearTimeout(feedbackTimer); clearTimeout(closeTimer);
    depart.textContent = '出发 ↳'; delete depart.dataset.feedback;
  }
  async function click(event) {
    const button = event.target.closest('button');
    if (!button || !host.contains(button) || button.disabled) return;
    if (button.dataset.castRouteMode) { onMode?.(button.dataset.castRouteMode); return; }
    switch (button.dataset.castRouteAction) {
      case 'manage': onManage?.(); break;
      case 'close': resetFeedback(); onClose?.(); break;
      case 'clear': resetFeedback(); onClear?.(); break;
      case 'depart': {
        if (busy || !view.ready) return;
        resetFeedback(); busy = true; depart.disabled = true;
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
        if (mobile()) closeTimer = setTimeout(()=>onClose?.(),180);
        break;
      }
    }
  }
  const change = () => onMode?.(select.value);
  host.addEventListener('click',click); select.addEventListener('change',change);
  update();
  return {update, destroy() {
    alive = false; clearTimeout(feedbackTimer); clearTimeout(closeTimer);
    host.removeEventListener('click',click); select.removeEventListener('change',change);
  }};
}
