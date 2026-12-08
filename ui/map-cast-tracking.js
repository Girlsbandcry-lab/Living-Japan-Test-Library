import { createMapCastRoster } from './map-cast-roster.js';
import { createMapCastPins } from './map-cast-pins.js';

// LJ-R61B-MAP-CAST: camera frames move pins; roster changes never enter the place renderer.
export function createMapCastTracking({ bridge, board, normal, full, controls, getMap, isFull,
  isActive, allowTracking, focusIntent, focusCurrent, revealDrawer, jumpAnchor, setDestination, notify }) {
  const doc = normal.host.ownerDocument;
  const root = doc.createElement('section');
  root.className = 'lj-map-cast-roster-slot';
  const buttons = controls.map(host => {
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'lj-map-cast-overview';
    button.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m3.3 13.4 3-8.3h3l1.5 9M13.2 14.1l1.5-9h3l3 8.3M10.5 12h3"/><circle cx="7" cy="15.5" r="4"/><circle cx="17" cy="15.5" r="4"/></svg>';
    button.setAttribute('aria-label', '鸟瞰追踪角色');
    host.append(button);
    return button;
  });
  let pins, renderer, snapshot, previousMap, previousEnabled, selectedId = '', rows = [], dead = false;

  function updateControls() {
    const available = rows.some(row => row.canFocus);
    for (const button of buttons) {
      button.disabled = !available;
      button.title = available ? '查看全部已定位的追踪角色' : '当前没有已定位的追踪角色';
    }
  }
  function updatePoints(next) {
    rows = next;
    pins?.setPoints(rows.filter(row => row.entity));
    updateControls();
  }
  const run = fn => Promise.resolve().then(fn).catch(error => { if (!dead) notify(error.message || String(error)); });
  async function focus(row) {
    const map = getMap();
    if (!map || !isActive()) return;
    const entities = row ? (row.canFocus ? [row.entity] : []) : rows.filter(entry => entry.canFocus).map(entry => entry.entity);
    if (!entities.length) return;
    const ticket = focusIntent(), chat = snapshot?.chatId, wasFull = isFull();
    const isCurrent = () => !dead && isActive() && allowTracking() && getMap() === map &&
      focusCurrent(ticket) && isFull() === wasFull && snapshot?.chatId === chat;
    if (row) { selectedId = row.id; roster.select(row.id); }
    const result = await map.fitCastEntities(entities, { animate: true, isCurrent });
    if (!isCurrent() || !result) return;
    if (!result.located) { notify('这些角色尚无可显示的地图位置'); return; }
    if (row) pins?.setSelected(row.id, { pulse: true });
    if (result.located < result.total) notify('本图幅显示 ' + result.located + ' / ' + result.total + ' 人，其余角色请单独定位。');
  }
  const roster = createMapCastRoster({ root, bridge,
    onFocus: row => run(() => focus(row)), onOverview: () => run(() => focus()),
    onDestination: row => run(() => setDestination(row.entity)),
    onJump: anchor => run(() => jumpAnchor(anchor)), onChange: updatePoints });
  for (const button of buttons) button.onclick = () => run(() => focus());
  function selectPin(id) {
    const row = rows.find(item => item.id === id);
    if (!row || !isActive()) return;
    selectedId = id;
    revealDrawer();
    roster.select(id, { reveal: true });
    pins?.setSelected(id);
  }
  function refresh(force = false) {
    if (dead) return;
    const target = isFull() ? full : normal;
    if (root.parentElement !== target.host) target.host.insertBefore(root, target.before || null);
    const map = getMap();
    if (map !== renderer) {
      pins?.destroy();
      renderer = map;
      pins = map && createMapCastPins({ surface: map.castOverlayHost(), project: entity => map.projectEntity(entity),
        getCameraFrame: () => map.getCameraFrame(), onSelect: selectPin });
    }
    const next = bridge.castTracker?.getState?.();
    const enabled = allowTracking();
    if (!force && previousMap === map && snapshot === next && previousEnabled === enabled) return;
    if (snapshot?.chatId !== next?.chatId || !enabled) {
      selectedId = '';
      pins?.setSelected('');
      map?.cancelCastFlight?.();
    }
    snapshot = next;
    previousMap = map;
    previousEnabled = enabled;
    root.hidden = !enabled;
    const nextRows = roster.update(enabled ? next : null, { mapId: board?.id || 'japan', selectedId,
      canFocus: entity => Boolean(map?.canLocateCast(entity)),
      canDestination: entity => !board && entity && !entity.isAdministrative && !entity.isNavigation && entity.type !== '行政区' });
    updatePoints(nextRows);
  }
  return {
    refresh,
    frame(frame) { pins?.syncCamera(frame); },
    destroy() {
      dead = true;
      pins?.destroy();
      roster.destroy();
      root.remove();
      for (const button of buttons) button.remove();
    },
  };
}
