// LJ-NARROW-MAP-SPLITTER: free smooth resize across 0..N child rows, scale-safe window drag, dblclick reset.
export function mountMapSplitter({ page, map, feed, related, route, state, layout, getMinMapHeight = () => 0, onCommit = () => {}, onResizeGesture = () => {} }) {
  const document = page.ownerDocument, view = document.defaultView;
  const handle = document.createElement('div'), originalGrid = page.style.gridTemplateRows;
  const desktop = layout === 'desktop', axis = desktop ? 'clientX' : 'clientY';
  const level = !desktop && map.querySelector('.level'), zoom = !desktop && map.querySelector('.zoom');
  handle.className = 'lj-map-splitter'; handle.tabIndex = 0;
  handle.setAttribute('role', 'separator'); handle.setAttribute('aria-orientation', desktop ? 'vertical' : 'horizontal');
  handle.setAttribute('aria-controls', desktop ? 'ljMapDesktopCanvas ljMapDesktopSide' : 'mapCanvas mapFeed');
  handle.setAttribute('aria-label', desktop ? '调整地图与右侧详情栏宽度' : '调整地图与详情栏高度（双击恢复默认比例）');
  handle.title = desktop ? '左右拖动调整详情栏宽度，双击恢复默认比例，方向键微调' : '上下拖动调整地图与下方操作/浏览栏高度；双击恢复默认比例；方向键微调';
  page.appendChild(handle);
  let drag = null, dead = false;

  function measure() {
    const pageRect = page.getBoundingClientRect();
    if (desktop) {
      const width = page.clientWidth, sidebar = feed.getBoundingClientRect().width;
      if (!width || !sidebar || !pageRect.width) return null;
      const scale = pageRect.width / (page.offsetWidth || width);
      return {min:320, max:Math.max(320,width-400), size:sidebar/scale, scale};
    }
    if (page.hidden || !pageRect.height || !page.clientHeight) return null;
    const scale = pageRect.height / page.clientHeight || 1;
    const routeOutside = route && route.parentElement === page && !route.hidden ? route.getBoundingClientRect().height / scale : 0;
    const available = Math.max(0, page.clientHeight - routeOutside);
    if (!available) return null;
    const toolbarStyle = view.getComputedStyle(zoom);
    const toolsBottom = parseFloat(toolbarStyle.bottom) || 0;
    const modesGap = parseFloat(toolbarStyle.getPropertyValue('--lj-map-mode-gap')) || 5;
    const toolsFloor = Math.max(104, level.offsetTop + level.offsetHeight + zoom.offsetHeight + toolsBottom + modesGap);
    const minFeedFloor = feed.classList.contains('is-searching') ? 164 : 140;
    const min = Math.max(toolsFloor,Math.min(getMinMapHeight(),available-minFeedFloor));
    const max = Math.round(Math.max(toolsFloor + 36, available - minFeedFloor));
    const height = map.getBoundingClientRect().height / scale;
    return { min, max, scale, size:height };
  }

  function position(limits, size = limits.size) {
    if (!desktop) handle.style.top = `${Math.round(size)}px`;
    handle.setAttribute('aria-valuemin', String(Math.round(limits.min)));
    handle.setAttribute('aria-valuemax', String(Math.round(limits.max)));
    handle.setAttribute('aria-valuenow', String(Math.round(size)));
  }

  function apply(size, remember = true) {
    const limits = measure(); if (!limits) return;
    const clamped = Math.round(Math.max(limits.min, Math.min(limits.max, size)));
    if (desktop) page.style.setProperty('--side', clamped + 'px');
    else {
      const grid = route && route.parentElement === page ? `${clamped}px minmax(0,1fr) auto` : `${clamped}px minmax(0,1fr)`;
      if (page.style.gridTemplateRows !== grid) page.style.gridTemplateRows = grid;
    }
    if (remember) state[layout] = clamped;
    position(limits, clamped);
    return clamped;
  }

  function refresh() {
    if (dead || drag) return;
    const limits = measure(); if (!limits) return;
    if (!desktop) page.style.setProperty('--lj-map-tools-floor', limits.min + 'px');
    if (Number.isFinite(state[layout])) {
      apply(state[layout], false);
    } else {
      position(limits);
    }
  }

  function move(event) {
    if (!drag || (event.pointerId !== undefined && drag.id !== event.pointerId)) return;
    if (event.cancelable) event.preventDefault();
    const delta = (event[axis] - drag.startAt) / drag.scale;
    const next = apply(drag.startSize + (desktop ? -delta : delta), true);
    if (next !== undefined) drag.lastSize = next;
  }

  function stopWindowListeners() {
    view?.removeEventListener('pointermove', move, true);
    view?.removeEventListener('pointerup', end, true);
    view?.removeEventListener('pointercancel', end, true);
    view?.removeEventListener('blur', cancelOnBlur);
  }

  function end(event, commitView = true) {
    if (!drag || (event?.pointerId !== undefined && drag.id !== event.pointerId)) return;
    const finished = drag;
    drag = null;
    stopWindowListeners();
    page.classList.remove('lj-map-split-dragging');
    try { if (handle.hasPointerCapture?.(finished.id)) handle.releasePointerCapture(finished.id); } catch {}
    if (Math.abs(finished.lastSize - finished.startSize) > 0.5) {
      state[layout] = finished.lastSize;
      onCommit(state[layout]);
    } else if (finished.preferred === undefined) {
      delete state[layout];
    } else {
      state[layout] = finished.preferred;
    }
    refresh();
    onResizeGesture(false, commitView);
  }

  function cancelOnBlur() {
    if (drag) end({ pointerId: drag.id });
  }

  function down(event) {
    if ((event.button !== undefined && event.button !== 0) || event.isPrimary === false) return;
    const limits = measure(); if (!limits) return;
    if (event.cancelable) event.preventDefault();
    event.stopPropagation();
    handle.focus({ preventScroll: true });
    drag = {
      id: event.pointerId,
      startAt: event[axis],
      startSize: limits.size,
      lastSize: limits.size,
      preferred: state[layout],
      scale: limits.scale,
    };
    onResizeGesture(true);
    page.classList.add('lj-map-split-dragging');
    try { handle.setPointerCapture?.(event.pointerId); } catch {}
    view?.addEventListener('pointermove', move, true);
    view?.addEventListener('pointerup', end, true);
    view?.addEventListener('pointercancel', end, true);
    view?.addEventListener('blur', cancelOnBlur);
  }

  function resetDefault(event) {
    event.preventDefault(); event.stopPropagation();
    delete state[layout];
    if (desktop) page.style.removeProperty('--side');
    else page.style.gridTemplateRows = originalGrid;
    onCommit(null);
    refresh();
  }

  function key(event) {
    const limits = measure(); if (!limits) return;
    if (event.key === 'Enter') { resetDefault(event); return; }
    const target = { [desktop ? 'ArrowRight' : 'ArrowUp']: limits.size - 28,
      [desktop ? 'ArrowLeft' : 'ArrowDown']: limits.size + 28, Home: limits.min, End: limits.max }[event.key];
    if (target === undefined) return;
    event.preventDefault(); event.stopPropagation();
    const applied = apply(target, true);
    if (applied !== undefined && Math.abs(applied - limits.size) > 0.5) onCommit(state[layout]);
  }

  handle.addEventListener('pointerdown', down);
  handle.addEventListener('dblclick', resetDefault);
  handle.addEventListener('keydown', key);

  const observer = view?.ResizeObserver ? new view.ResizeObserver(refresh) : null;
  for (const node of [page, desktop ? feed : map, route, level, zoom].filter(Boolean)) observer?.observe(node);
  view?.addEventListener('resize', refresh);
  refresh();

  return {
    refresh,
    finishDrag() { end(null, false); },
    useState(next) { state = next; },
    destroy() {
      dead = true;
      end(null, false);
      stopWindowListeners();
      observer?.disconnect();
      view?.removeEventListener('resize', refresh);
      handle.removeEventListener('pointerdown', down);
      handle.removeEventListener('dblclick', resetDefault);
      handle.removeEventListener('keydown', key);
      if (desktop) page.style.removeProperty('--side');
      else {
        page.style.gridTemplateRows = originalGrid;
        page.style.removeProperty('--lj-map-tools-floor');
      }
      handle.remove();
    },
  };
}
