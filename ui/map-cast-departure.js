const travelModes = {public_transit:'电车',driving:'打车',walking:'步行',location_only:'仅地点'};
const missingPairModes = ['public_transit','driving'].map(id=>({id,label:travelModes[id]}));
const actorName = actor => actor?.displayName || actor?.name || '';

export function createMapCastDeparture({host,onMode,onClear,onDepart,onClose,isMobile,notify}) {
  host.classList.add('lj-cast-route-footer');
  host.innerHTML = '<div class="lj-cast-route-summary" aria-live="polite"><span data-from></span> → <span data-to></span></div>'+
    '<div class="lj-cast-route-line"><div class="lj-cast-route-modes" role="group" aria-label="出行方式"></div>'+
    '<button type="button" data-cast-route-action="clear" data-clear-ready="true">清空</button>'+
    '<button type="button" data-cast-route-action="depart" aria-live="polite" aria-label="按所选角色填写出发消息">Go!</button>'+
    '<button type="button" data-cast-route-action="close" aria-label="收起名录"><span>收起</span></button></div>';
  const summary=host.querySelector('.lj-cast-route-summary'), chips=host.querySelector('.lj-cast-route-modes');
  const from=summary.querySelector('[data-from]'), to=summary.querySelector('[data-to]');
  const action=id=>host.querySelector('[data-cast-route-action="'+id+'"]');
  const depart=action('depart'), clear=action('clear'), close=action('close');
  const modes=new Map();
  for(const [id,label] of Object.entries(travelModes)) {
    const button=host.ownerDocument.createElement('button');
    button.type='button'; button.dataset.castRouteMode=id; button.textContent=label;
    chips.append(button); modes.set(id,button);
  }
  const railTime=host.ownerDocument.createElement('small');
  modes.get('public_transit').append(railTime);
  const mobile=()=>typeof isMobile==='function'?isMobile():Boolean(isMobile);
  let view={}, feedbackTimer, closeTimer, version=0, busy=false, alive=true;
  const ready=()=>Boolean(view.originActor && view.destinationActor && view.ready);
  function cancelAutoClose() { clearTimeout(closeTimer); version++; }
  function resetFeedback() {
    clearTimeout(feedbackTimer);
    depart.textContent='Go!'; delete depart.dataset.feedback;
  }
  function update(next={}) {
    if(view.originActor?.id!==next.originActor?.id || view.destinationActor?.id!==next.destinationActor?.id) {
      cancelAutoClose(); resetFeedback();
    }
    view=next;
    const hasAny=Boolean(view.originActor || view.destinationActor), complete=Boolean(view.originActor && view.destinationActor);
    host.dataset.mobile=String(mobile()); host.dataset.selected=String(hasAny);
    from.textContent=actorName(view.originActor); to.textContent=actorName(view.destinationActor);
    summary.title=hasAny?summary.textContent.trim():'';
    summary.hidden=!hasAny; clear.hidden=!hasAny; close.hidden=!mobile();
    depart.disabled=busy || !ready();
    const options=complete && view.modes?.length?view.modes:missingPairModes;
    const rail=view.estimates?.public_transit;
    railTime.textContent=complete && view.ready && rail?.hasUntimedAccess ? '站间'+rail.minutes+'分' : '';
    for(const [id,button] of modes) {
      const option=options.find(item=>item.id===id);
      button.hidden=!option; button.disabled=!complete || !view.ready;
      button.title=option?.label || travelModes[id];
      button.setAttribute('aria-pressed',String(complete && id===view.mode));
    }
  }
  async function click(event) {
    const button=event.target.closest('button');
    if(!button || !host.contains(button) || button.disabled) return;
    if(button.dataset.castRouteMode) { onMode?.(button.dataset.castRouteMode); return; }
    if(button===close) { cancelAutoClose(); resetFeedback(); onClose?.(true); return; }
    if(button===clear) { cancelAutoClose(); resetFeedback(); onClear?.(); return; }
    if(button!==depart || busy || !ready()) return;
    cancelAutoClose(); resetFeedback();
    const current=version;
    busy=true; depart.disabled=true;
    let result;
    try { result=await onDepart?.(); }
    catch(error) { result={ok:false,error:error.message}; }
    finally { busy=false; }
    if(!alive) return;
    depart.disabled=!ready();
    if(current!==version) return;
    if(!result?.ok) { if(result?.error) notify?.(result.error); return; }
    depart.textContent='✓ 已填入'; depart.dataset.feedback='true';
    feedbackTimer=setTimeout(resetFeedback,1200);
    if(mobile()) closeTimer=setTimeout(()=>onClose?.(false),Math.max(0,(result.writtenAt ?? Date.now())+180-Date.now()));
  }
  host.addEventListener('click',click); update();
  return {update,cancelAutoClose,destroy(){
    alive=false; clearTimeout(feedbackTimer); cancelAutoClose(); host.removeEventListener('click',click);
  }};
}
