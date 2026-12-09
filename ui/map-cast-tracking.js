import { createMapCastRoster, pinIcon } from './map-cast-roster.js';
import { createMapCastPins } from './map-cast-pins.js';
import { createMapCastRosterLayout } from './map-cast-roster-layout.js';
import { bindMapCastRosterGestures } from './map-cast-roster-gestures.js';
import { createMapCastDeparture } from './map-cast-departure.js';

// LJ-R61B-MAP-CAST: camera frames move pins; roster changes never enter the place renderer.
export function createMapCastTracking({ bridge, board, controls, getMap, getPinObstacles, isFull, getSelectedPlace,
  isActive, allowTracking, focusIntent, focusCurrent, jumpAnchor, onFocusPlace, getRouteView, onRowsChange, onCapacityChange, onEndpoint, onMode, onClear, onDepart, notify }) {
  const doc = controls[0].ownerDocument;
  const drawer = doc.createElement('section'), root = doc.createElement('div');
  drawer.className = 'lj-map-cast-drawer';
  drawer.id = 'lj-map-cast-drawer';
  drawer.hidden = true;
  drawer.setAttribute('aria-label','角色名录与指派');
  drawer.innerHTML = '<header data-cast-roster-head><strong>角色名录</strong><small data-roster-count></small><button type="button" data-cast-pins></button><button type="button" data-cast-close aria-label="收起角色名录">×</button></header><div data-roster-focus hidden></div>';
  const headerCount=drawer.querySelector('[data-roster-count]'), allPins=drawer.querySelector('[data-cast-pins]');
  const focusStrip=drawer.querySelector('[data-roster-focus]'), footer=doc.createElement('footer');
  drawer.append(root,footer);
  let opener, lastFocus, lastFocusLabel, lastRouteKey;
  const layout=createMapCastRosterLayout(drawer,isFull);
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

  function placeDrawer() {layout.place(opener);pins?.refreshClip?.();}
  function showDrawer(button) {
    if (!button) return;
    departure.cancelAutoClose?.();
    opener = button;
    if (drawer.previousElementSibling!==button.parentElement) button.parentElement.after(drawer);
    drawer.hidden = false;
    drawer.inert=false;
    for (const toggle of toggles) toggle.setAttribute('aria-expanded',String(toggle===button));
    syncRoute();
    layout.watch(button,observer);
    placeDrawer();
  }
  function closeDrawer(restoreFocus=false) {
    departure.cancelAutoClose?.();
    observer.disconnect();
    drawer.hidden=true;
    drawer.inert=true;
    pins?.refreshClip?.();
    for (const toggle of toggles) toggle.setAttribute('aria-expanded','false');
    if (restoreFocus) opener?.focus({preventScroll:true});
  }
  const departure=createMapCastDeparture({host:footer,onMode,onClear,onDepart,notify,onClose:closeDrawer,isMobile:layout.isPhone});
  function syncRoute() {
    const entity=getSelectedPlace(), label=entity?.name || entity?.label || '';
    if(entity?.id!==lastFocus || label!==lastFocusLabel) {
      lastFocus=entity?.id; lastFocusLabel=label;
      focusStrip.hidden=!entity;
      focusStrip.textContent=entity?'当前焦点：'+label:'';
      focusStrip.title=label;
    }
    const route=getRouteView?.() || {};
    roster.setContext(entity,route);
    const key=JSON.stringify([route.originActor?.id,route.destinationActor?.id,route.originActor?.name,route.destinationActor?.name,
      route.originActor?.displayName,route.destinationActor?.displayName,route.mode,route.modes,route.pending,route.ready,layout.isPhone()]);
    if(key!==lastRouteKey) {lastRouteKey=key;departure.update(route);}
  }
  drawer.addEventListener('click', event=>{
    const button=event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-cast-close')) closeDrawer(true);
    if (button.hasAttribute('data-cast-pins')) roster.toggleAll();
  });
  const gestures=bindMapCastRosterGestures({drawer,toggles,isPhone:layout.isPhone,isFull,close:closeDrawer,canDrag:layout.canDrag,dragBy:layout.dragBy});
  const observer=new ResizeObserver(placeDrawer);
  function updateControls() {
    const available = rows.some(row => row.canFocus);
    const visible=rows.filter(row=>row.visible).length;
    const shown=rows.filter(row=>row.visible && row.canFocus).length;
    headerCount.textContent=shown+'/'+rows.length;
    headerCount.title='已显示图钉的已定位角色 / 全部追踪角色';
    allPins.disabled=!rows.length;
    const visibility=visible===rows.length && visible?'全显':visible?'部分':'已隐';
    const label='图钉'+visibility;
    if(allPins.dataset.visibility!==visibility) {allPins.innerHTML=pinIcon+'<span>'+label+'</span>';allPins.dataset.visibility=visibility;}
    allPins.setAttribute('aria-label',label+'，点击'+(visibility==='全显'?'隐藏':'显示')+'全部');
    allPins.setAttribute('aria-pressed',visibility==='部分'?'mixed':String(visibility==='全显'));
    for (const button of toggles) {
      button.querySelector('span').textContent=String(rows.length);
      button.title='角色名录 · 追踪 '+rows.length+' 人';
      button.setAttribute('aria-label',button.title);
      button.hidden=!previousEnabled;
    }
    for (const button of buttons) {
      button.disabled = !available;
      button.title = available ? '查看全部已定位的追踪角色' : '当前没有已定位的追踪角色';
    }
  }
  function updatePoints(next) {
    const capacityChanged=(rows.length>=2)!==(next.length>=2);
    rows = next;
    if(capacityChanged) onCapacityChange?.();
    pins?.setPoints(rows.filter(row => row.entity));
    updateControls();
    if (isActive() && allowTracking() && snapshot) onRowsChange?.(rows,snapshot.chatId);
    syncRoute();
  }
  const run = fn => Promise.resolve().then(fn).catch(error => { if (!dead) notify(error.message || String(error)); });
  async function focus(row) {
    const map = getMap();
    if (!map || !isActive()) return;
    const entities = row ? (row.canFocus ? [row.entity] : []) : rows.filter(entry => entry.canFocus).map(entry => entry.entity);
    if (!entities.length) return;
    const ticket = focusIntent(row?.entity?.id), chat = snapshot?.chatId, wasFull = isFull();
    const isCurrent = () => !dead && isActive() && allowTracking() && getMap() === map &&
      focusCurrent(ticket) && isFull() === wasFull && snapshot?.chatId === chat;
    if (row) {
      selectedId = row.id;
      if (!await onFocusPlace(row.entity, ticket) || !isCurrent()) return;
    }
    const result = await map.fitCastEntities(entities, { animate: true, isCurrent });
    if (!isCurrent() || !result) return;
    if (!result.located) { notify('这些角色尚无可显示的地图位置'); return; }
    if (row) pins?.setSelected(row.id, { pulse: true });
    if (result.located < result.total) notify('本图幅显示 ' + result.located + ' / ' + result.total + ' 人，其余角色请单独定位。');
  }
  const roster = createMapCastRoster({ root, bridge,
    onFocus: row => run(() => focus(row)),
    onEndpoint: (kind,row) => run(() => onEndpoint?.(kind,row)),
    onAssign: (row,entity) => run(async()=>{
      await bridge.castTracker.bindCharacterPlace(row.id,entity?{placeEntity:entity}:{});
      refresh();
    }),
    onJump: anchor => run(() => jumpAnchor(anchor)), onChange: updatePoints });
  for (const button of buttons) button.onclick = () => run(() => focus());
  function selectPin(id) {
    const row = rows.find(item => item.id === id);
    if (!row || !isActive()) return;
    selectedId = id;
    if (row.entity) {
      const ticket = focusIntent(row.entity.id);
      run(() => onFocusPlace(row.entity, ticket));
    }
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
        getCameraFrame: () => map.getCameraFrame(), onSelect: selectPin, getObstacles:getPinObstacles });
    }
    const next = bridge.castTracker?.getState?.();
    const enabled = allowTracking();
    if (!force && previousMap === map && snapshot === next && previousEnabled === enabled) { syncRoute(); return; }
    if (snapshot?.chatId !== next?.chatId || !enabled) {
      departure.cancelAutoClose();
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
      canDestination: entity => entity && !entity.isAdministrative && !entity.isNavigation && entity.type !== '行政区' });
    updatePoints(nextRows);
  }
  return {
    minMapHeight() {
      if(!layout.isPhone() || rows.length<2) return 0;
      const surface=controls[0].parentElement, frame=doc.defaultView.frameElement;
      const scale=frame?.offsetWidth ? frame.getBoundingClientRect().width/frame.offsetWidth : 1;
      if(!scale) return 0;
      const search=surface.querySelector('.search-float>.search'), history=surface.querySelector('[data-map-history]');
      const barHeight=(search?.offsetHeight || 0)+Math.max(30,history?.offsetHeight || 0);
      const compactRow=2*Math.max(30,Math.ceil(28/scale))+6;
      const headAndFocus=50, directionAndPadding=26, gutter=10;
      return barHeight+headAndFocus+directionAndPadding+Math.ceil(32/scale)+2*compactRow+gutter;
    },
    refresh, syncRoute, reposition:placeDrawer, onEmptyTap:gestures.onEmptyTap, isOpen:()=>!drawer.hidden,
    frame(frame) { pins?.syncCamera(frame); },
    destroy() {
      dead = true;
      pins?.destroy();
      roster.destroy();
      departure.destroy(); gestures.destroy(); drawer.remove(); observer.disconnect();
      for (const button of [...buttons,...toggles]) button.remove();
    },
  };
}
