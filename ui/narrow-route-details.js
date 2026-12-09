const shortModes = {public_transit:'公交', driving:'驾车', walking:'步行', bicycle:'单车'};

export function compactTravelLabel(mode, estimate, hasEndpoints) {
  if (!estimate?.ok) return shortModes[mode] + (hasEndpoints ? ' 暂无' : ' —');
  const minutes = estimate.minutes;
  const time = minutes > 180 ? (minutes / 60).toFixed(1) + 'h' : minutes + '分';
  return shortModes[mode] + ' ' + (estimate.hasUntimedAccess ? '站间' : '') + time;
}

// LJ-NARROW-ROUTE-DETAIL-20261201: the clipped label and its paper popover read the same live title.
export function mountNarrowRouteDetails(doc) {
  const view = doc.defaultView, listeners = new AbortController();
  const selector = '[data-lj-route-detail][title]';
  let trigger = null, bubble = null, gesture = null, held = null, visibility = null;

  function close() {
    visibility?.disconnect();
    visibility = null;
    if (trigger?.dataset.ljRouteDetail === 'toggle') trigger.setAttribute('aria-expanded','false');
    trigger?.removeAttribute('aria-describedby');
    bubble?.remove();
    bubble = trigger = null;
  }
  function cancelGesture() {
    if (gesture) view.clearTimeout(gesture.timer);
    gesture = null;
  }
  function sync() {
    if (!bubble) return;
    if (!trigger.isConnected || !trigger.title || view.frameElement?.hidden || !trigger.getClientRects().length) return close();
    if (bubble.textContent !== trigger.title) bubble.textContent = trigger.title;
    const anchor = trigger.closest('.routebar,.full-route') || trigger;
    const box = anchor.getBoundingClientRect(), width = doc.documentElement.clientWidth;
    const height = doc.documentElement.clientHeight, margin = 8, gap = 5;
    if (box.bottom <= 0 || box.top >= height) return close();
    const obstacle = doc.querySelector?.('#placeDock:not([hidden]), #mapFeed .lj-place-actions');
    const obsBox = obstacle?.getClientRects?.().length ? obstacle.getBoundingClientRect() : null;
    const safeCeiling = obsBox && obsBox.bottom <= box.top + 6 && obsBox.top > 72 ? obsBox.top : box.top;
    const above = safeCeiling - gap - margin, below = height - box.bottom - gap - margin;
    const useAbove = above >= 44 || above >= below;
    bubble.style.maxHeight = Math.max(44, useAbove ? above : below) + 'px';
    const left = Math.min(Math.max(margin, box.left), width - bubble.offsetWidth - margin);
    bubble.style.left = Math.max(0, left) + 'px';
    bubble.style.top = (useAbove ? Math.max(margin, safeCeiling - gap - bubble.offsetHeight) : box.bottom + gap) + 'px';
  }
  function toggle(node) {
    const wasOpen = node === trigger;
    close();
    if (wasOpen || !node.title) return;
    trigger = node;
    bubble = doc.createElement('div');
    bubble.id = 'ljNarrowRouteDetail';
    bubble.className = 'lj-route-detail-pop';
    bubble.setAttribute('role','tooltip');
    doc.body.append(bubble);
    trigger.setAttribute('aria-describedby',bubble.id);
    if (trigger.dataset.ljRouteDetail === 'toggle') trigger.setAttribute('aria-expanded','true');
    if (view.MutationObserver) {
      visibility = new view.MutationObserver(sync);
      for (const target of [trigger.closest('[data-page-root]'),view.frameElement]) {
        if (target) visibility.observe(target,{attributes:true,attributeFilter:['hidden']});
      }
    }
    sync();
  }
  const listen = (target, type, fn, capture = false) => target.addEventListener(type, fn, {capture,signal:listeners.signal});
  listen(doc,'pointerdown',event => {
    cancelGesture();
    held = null;
    const node = event.target.closest?.(selector);
    if (bubble && !bubble.contains(event.target) && node !== trigger) close();
    if (!node || event.button !== 0 || !event.isPrimary) return;
    gesture = {id:event.pointerId, x:event.clientX, y:event.clientY, timer:view.setTimeout(() => {
      held = node;
      toggle(node);
      gesture = null;
    }, 480)};
  }, true);
  listen(doc,'pointermove',event => {
    if (gesture?.id === event.pointerId && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 9) cancelGesture();
  }, true);
  for (const type of ['pointerup','pointercancel']) listen(doc,type,cancelGesture,true);
  listen(doc,'contextmenu',event => { if (event.target.closest?.(selector)) event.preventDefault(); });
  listen(doc,'click',event => {
    const node = event.target.closest?.(selector);
    if (held && (node === held || event.target === held.closest('button'))) {
      event.preventDefault(); event.stopImmediatePropagation(); held = null;
    } else if (node?.dataset.ljRouteDetail === 'toggle') toggle(node);
  }, true);
  listen(doc,'keydown',event => {
    if (event.key === 'Escape' && bubble) { close(); event.stopPropagation(); }
    if (event.target.matches?.('[data-lj-route-detail="toggle"]') && ['Enter',' '].includes(event.key)) {
      event.preventDefault(); toggle(event.target);
    }
  }, true);
  listen(doc,'scroll',event => { if (bubble && event.target !== bubble) sync(); },true);
  listen(view,'resize',sync);
  function dismiss() { cancelGesture(); held = null; close(); }
  listen(view,'blur',dismiss);
  return {sync, dismiss, destroy() { dismiss(); listeners.abort(); }};
}
