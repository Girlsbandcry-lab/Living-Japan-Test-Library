import { createMapCastRoster } from './map-cast-roster.js';
import { createMapCastPins } from './map-cast-pins.js';
import { esc } from './dom.js';

// LJ-R61B-MAP-CAST: camera frames move pins; roster changes never enter the place renderer.
export function createMapCastTracking({ bridge, board, controls, getMap, isFull, getSelectedPlace,
  isActive, allowTracking, focusIntent, focusCurrent, jumpAnchor, setDestination, notify }) {
  const doc = controls[0].ownerDocument;
  const drawer = doc.createElement('section'), root = doc.createElement('div');
  drawer.className = 'lj-map-cast-drawer';
  drawer.id = 'lj-map-cast-drawer';
  drawer.hidden = true;
  drawer.setAttribute('aria-label','角色名录与指派');
  drawer.innerHTML = '<header><strong>角色名录</strong><button type="button" data-cast-refine>角色定位</button><button type="button" data-cast-close aria-label="收起角色名录">×</button></header><div data-cast-assign></div>';
  drawer.append(root);
  const assignments = drawer.querySelector('[data-cast-assign]');
  let opener, lastPlace, lastRows;
  // LJ-R62D-ROSTER-DOCK: update the cached list on tracking changes; opening only reveals it.
  const toggles = controls.map(host => {
    const button = doc.createElement('button');
    button.type = 'button'; button.className = 'lj-map-cast-toggle';
    button.setAttribute('aria-controls',drawer.id); button.setAttribute('aria-expanded','false');
    button.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M2.7 19c.4-4.1 2.5-6 6.3-6 3.9 0 6 2 6.3 6M15 5.2a3.1 3.1 0 0 1 0 6.1m1.8 2.2c2.6.6 4.1 2.3 4.5 5.4"/></svg><span aria-hidden="true">0</span>';
    button.onclick = () => drawer.hidden || opener !== button ? showDrawer(button) : closeDrawer(true);
    host.append(button); return button;
  });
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

  function placeDrawer() {
    if (drawer.hidden || !opener) return;
    const surface = opener.closest('.zoom,.zoom7').parentElement, bounds = surface.getBoundingClientRect();
    const toolbar = opener.parentElement.getBoundingClientRect();
    const sx = surface.clientWidth / (bounds.width || 1), sy = surface.clientHeight / (bounds.height || 1);
    const right = Math.max(0,(bounds.right-toolbar.left)*sx + 5);
    const width = Math.max(1,Math.min(314,surface.clientWidth-right-5));
    const leftEdge=bounds.right-(right+width)/sx, rightEdge=bounds.right-right/sx;
    const anchor=opener.getBoundingClientRect();
    let top = 5, bottom = surface.clientHeight-5;
    const page=surface.closest('[data-page-root]') || surface;
    for(const reserved of page.querySelectorAll('.top7,.search7,.search-float,#placeDock,#mapCompact7')) {
      const r=reserved.getBoundingClientRect();
      if(!r.height || !r.width || r.right<=leftEdge || r.left>=rightEdge) continue;
      if(r.bottom<=anchor.top)top=Math.max(top,(r.bottom-bounds.top)*sy+4);
      else if(r.top>=anchor.bottom)bottom=Math.min(bottom,(r.top-bounds.top)*sy-4);
    }
    const room=Math.max(1,bottom-top);
    drawer.style.width=width+'px'; drawer.style.maxHeight=room+'px';
    drawer.style.right=right+'px';
    drawer.style.top=Math.min(Math.max(top,(toolbar.top-bounds.top)*sy),Math.max(top,bottom-drawer.offsetHeight))+'px';
  }
  function showDrawer(button) {
    if (!button) return;
    opener = button;
    button.parentElement.after(drawer);
    drawer.hidden = false;
    for (const toggle of toggles) toggle.setAttribute('aria-expanded',String(toggle===button));
    placeDrawer();
  }
  function closeDrawer(restoreFocus=false) {
    drawer.hidden=true;
    for (const toggle of toggles) toggle.setAttribute('aria-expanded','false');
    if (restoreFocus) opener?.focus({preventScroll:true});
  }
  function syncAssignment() {
    const entity=getSelectedPlace();
    if (entity===lastPlace && rows===lastRows) return;
    lastPlace=entity; lastRows=rows;
    assignments.hidden = !entity || !rows.length;
    assignments.innerHTML = assignments.hidden ? '' : '<b>指派到：'+esc(entity.name || entity.label)+'</b><div>'+
      rows.map(row=>{const here=row.entity?.id===entity.id;return '<button type="button" data-assign-id="'+esc(row.id)+'" aria-pressed="'+here+'"'+
        (here ? (row.isManuallyBound ? ' data-clear-ready="true"' : ' disabled title="角色当前已在这里"') : '')+'>'+ (here?'✓ ':'')+esc(row.nickname)+'</button>';}).join('')+'</div>';
  }
  drawer.addEventListener('click', event=>{
    const button=event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-cast-close')) return closeDrawer(true);
    if (button.hasAttribute('data-cast-refine')) {closeDrawer();return run(()=>bridge.openCastAnchorPlanner?.());}
    if (!button.hasAttribute('data-assign-id')) return;
    const id=button.dataset.assignId, entity=getSelectedPlace();
    if (entity) run(async()=>{
      await bridge.castTracker.bindCharacterPlace(id,button.getAttribute('aria-pressed')==='true'?{}:{placeEntity:entity});
      refresh();
    });
  });
  const outside = event => {
    if (!drawer.hidden && !drawer.contains(event.target) && !toggles.some(button=>button.contains(event.target)) &&
      !event.target.closest?.('.lj-cast-pin-overlay')) closeDrawer();
  };
  const escape = event => {if(event.key==='Escape' && !drawer.hidden){event.preventDefault();closeDrawer(true);}};
  doc.addEventListener('pointerdown',outside); doc.addEventListener('keydown',escape);
  const observer=new ResizeObserver(placeDrawer);
  for(const host of controls) observer.observe(host.parentElement);
  function updateControls() {
    const available = rows.some(row => row.canFocus);
    const present=rows.filter(row=>row.isPresent).length;
    for (const button of toggles) {
      button.querySelector('span').textContent=String(present);
      button.title='角色名录与指派 · 在场 '+present+' 人 / 全图追踪 '+rows.length+' 人';
      button.setAttribute('aria-label',button.title);
      button.hidden=!previousEnabled;
    }
    for (const button of buttons) {
      button.disabled = !available;
      button.title = available ? '查看全部已定位的追踪角色' : '当前没有已定位的追踪角色';
    }
  }
  function updatePoints(next) {
    rows = next;
    pins?.setPoints(rows.filter(row => row.entity));
    syncAssignment();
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
    onFocus: row => run(() => focus(row)),
    onDestination: row => run(() => setDestination(row.entity)),
    onJump: anchor => run(() => jumpAnchor(anchor)), onChange: updatePoints });
  for (const button of buttons) button.onclick = () => run(() => focus());
  function selectPin(id) {
    const row = rows.find(item => item.id === id);
    if (!row || !isActive()) return;
    selectedId = id;
    showDrawer(toggles.find(button=>button.offsetWidth && button.offsetHeight));
    roster.select(id, { reveal: true });
    pins?.setSelected(id);
  }
  function refresh(force = false) {
    if (dead) return;
    if (!drawer.hidden && (!opener?.offsetWidth || !opener.offsetHeight)) closeDrawer();
    const map = getMap();
    if (map !== renderer) {
      pins?.destroy();
      renderer = map;
      pins = map && createMapCastPins({ surface: map.castOverlayHost(), project: entity => map.projectEntity(entity),
        getCameraFrame: () => map.getCameraFrame(), onSelect: selectPin });
    }
    const next = bridge.castTracker?.getState?.();
    const enabled = allowTracking();
    if (!force && previousMap === map && snapshot === next && previousEnabled === enabled) { syncAssignment(); placeDrawer(); return; }
    if (snapshot?.chatId !== next?.chatId || !enabled) {
      selectedId = '';
      pins?.setSelected('');
      map?.cancelCastFlight?.();
    }
    snapshot = next;
    previousMap = map;
    previousEnabled = enabled;
    if (!enabled) closeDrawer();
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
      drawer.remove(); observer.disconnect();
      doc.removeEventListener('pointerdown',outside); doc.removeEventListener('keydown',escape);
      for (const button of [...buttons,...toggles]) button.remove();
    },
  };
}
