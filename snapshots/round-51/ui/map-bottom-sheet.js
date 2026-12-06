// LJ-FULLMAP-DOCK-20261201: measure the clear part of the map independently of the normal map divider.
export function fullMapSky(pageTop, dockTop, scale = 1) {
  return Math.max(0, Math.round((dockTop - pageTop) / scale));
}

// LJ-R18-DOCK: compare the list at its own content height with the real, expanded card.
export function listCrossesDock(panel, dockTop, scale = 1) {
  if (!panel?.offsetHeight) return false;
  const items = panel.querySelector('.lj-map-pick-items,.lj-related-page-list');
  const clippedRows = items ? Math.max(0, items.scrollHeight - items.clientHeight) : 0;
  const desired = panel.offsetHeight + Math.max(0, panel.scrollHeight - panel.clientHeight) + clippedRows;
  return panel.getBoundingClientRect().top + desired * scale > dockTop + 0.5;
}

export function mountMapBottomSheet({page, dock, footer, canYield, onYield}) {
  const view = dock.ownerDocument.defaultView, header = dock.querySelector('.dock-head');
  const events = new view.AbortController(), options = {signal:events.signal};
  let panel = null, frame = 0;
  function expandedTop() {
    if (dock.dataset.collapsed !== 'true') return dock.getBoundingClientRect().top;
    const scroll = dock.querySelector('.lj-dock-scroll'), hud = dock.querySelector('[data-dock-hud]');
    const summary = dock.querySelector('[data-map-dock-summary]');
    const prior = [scroll.hidden, hud.hidden, summary.hidden];
    dock.dataset.collapsed = 'false';
    scroll.hidden = false; hud.hidden = true; summary.hidden = !summary.textContent.trim();
    const top = dock.getBoundingClientRect().top;
    [scroll.hidden, hud.hidden, summary.hidden] = prior;
    dock.dataset.collapsed = 'true';
    return top;
  }
  function refresh() {
    if (!page.clientHeight || page.hidden) return;
    const box = page.getBoundingClientRect();
    const scale = box.height / page.clientHeight || 1;
    const height = fullMapSky(box.top, dock.getBoundingClientRect().top, scale);
    page.style.setProperty('--lj-fullmap-sky-h', height + 'px');
    page.dataset.sky = height < 64 ? 'hidden' : height < 180 ? 'compact' : 'normal';
    if (onYield) onYield(Boolean(panel && canYield() && listCrossesDock(panel, expandedTop(), scale)));
  }
  function schedule() {
    if (!frame) frame = view.requestAnimationFrame(() => { frame = 0; refresh(); });
  }
  const changes = onYield ? new view.MutationObserver(schedule) : null;
  function watch(next) {
    if (panel !== next) {
      if (panel) observer.unobserve(panel);
      changes.disconnect();
      panel = next;
      if (panel) {
        observer.observe(panel);
        changes.observe(panel,{childList:true,subtree:true});
      }
    }
    schedule();
  }
  // A touch on the compact strip can finish without a browser-generated click.
  let shortcut = null;
  header.addEventListener('touchstart', event => {
    const button = event.target.closest('button');
    const point = event.touches[0];
    shortcut = dock.dataset.collapsed === 'true' && button && !button.disabled && event.touches.length === 1
      ? {button, id:point.identifier, x:point.clientX, y:point.clientY, start:event.timeStamp} : null;
  }, {...options, passive:true});
  header.addEventListener('touchmove', event => {
    const point = event.touches[0];
    if (shortcut && (event.touches.length !== 1 || Math.hypot(point.clientX - shortcut.x,point.clientY - shortcut.y) > 9)) shortcut = null;
  }, {...options, passive:true});
  for (const type of ['touchcancel','contextmenu']) header.addEventListener(type, () => { shortcut = null; }, options);
  header.addEventListener('touchend', event => {
    const tap = shortcut, point = event.changedTouches[0];
    shortcut = null;
    if (!tap || !event.cancelable || point.identifier !== tap.id || tap.button.disabled) return;
    if (event.timeStamp - tap.start >= 480 || Math.hypot(point.clientX - tap.x,point.clientY - tap.y) > 9) return;
    const target = dock.ownerDocument.elementFromPoint(point.clientX, point.clientY);
    if (target?.closest('button') !== tap.button) return;
    event.preventDefault();
    tap.button.click();
  }, {...options, passive:false});
  const observer = new view.ResizeObserver(refresh);
  for (const element of [page,dock,footer]) observer.observe(element);
  refresh();
  return {refresh, watch, destroy() {
    events.abort(); observer.disconnect(); changes?.disconnect();
    if (frame) view.cancelAnimationFrame(frame);
  }};
}
