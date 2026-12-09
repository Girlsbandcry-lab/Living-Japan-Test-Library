// LJ-R62D-ROSTER-GESTURES: let the map decide whether a desktop tap hit empty ground.
export function bindMapCastRosterGestures({drawer, toggles, isPhone, isFull, close, canDrag, dragBy}) {
  const doc=drawer.ownerDocument, view=doc.defaultView;
  const events=new view.AbortController(), signal=events.signal;
  const pointers=new Set();
  let gesture, lastUp, swipe, suppressPinClick=false;
  const inside=node=>drawer.contains(node);
  const isToggle=node=>toggles.some(toggle=>toggle.contains(node));
  const list=()=>drawer.querySelector('.lj-cast-roster-list');
  const interactive='button,a,input,textarea,select,label,summary,[role="button"]';
  const head=node=>node.closest?.('[data-cast-roster-head],header');
  const visible=()=>!drawer.hidden && drawer.getClientRects().length>0 && (!view.frameElement || view.frameElement.getClientRects().length>0);
  function startSwipe(node,x,y) {
    const scroller=list();
    return {x,y,fromListTop:scroller?.contains(node) && scroller.scrollTop<=0};
  }
  function finishSwipe(start,x,y) {
    if (!start || drawer.hidden) return false;
    const dx=x-start.x, dy=y-start.y;
    const right=dx>=36 && dx>Math.abs(dy);
    const down=isFull() && start.fromListTop && list()?.scrollTop<=0 && dy>=36 && dy>Math.abs(dx);
    if (!right && !down) return false;
    close();return true;
  }

  function down(event) {
    lastUp=null;
    suppressPinClick=false;
    if (event.button!==0 || !visible()) return;
    pointers.add(event.pointerId);
    if (pointers.size!==1 || event.isPrimary===false) {
      gesture=null; swipe=null; return;
    }
    const node=event.target;
    const header=inside(node) && head(node);
    const drag=header && !node.closest(interactive) && canDrag?.() && dragBy;
    gesture={id:event.pointerId,x:event.clientX,y:event.clientY,lastX:event.clientX,lastY:event.clientY,
      moved:false,drag,outside:!inside(node) && !isToggle(node),
      swipe:isPhone() && inside(node) ? startSwipe(node,event.clientX,event.clientY) : null};
    if (drag) {
      header.setPointerCapture?.(event.pointerId);
      event.preventDefault();
    }
  }
  function move(event) {
    if (gesture?.id!==event.pointerId) return;
    const g=gesture;
    if (Math.hypot(event.clientX-g.x,event.clientY-g.y)>6) g.moved=true;
    if (g.drag && g.moved) {
      dragBy(event.clientX-g.lastX,event.clientY-g.lastY);
      g.lastX=event.clientX; g.lastY=event.clientY;
    }
  }
  function up(event) {
    pointers.delete(event.pointerId);
    if (gesture?.id!==event.pointerId) return;
    move(event);
    const g=gesture; gesture=null;
    if (finishSwipe(g.swipe,event.clientX,event.clientY)) { swipe=null; return; }
    const end=event.target.ownerDocument?.elementFromPoint(event.clientX,event.clientY) || event.target;
    if (drawer.hidden || g.moved || !g.outside || inside(end) || isToggle(end)) return;
    lastUp={closed:false};
    if (isPhone()) {
      lastUp.closed=true;
      // This pin's following compatibility click would otherwise reopen the drawer immediately.
      suppressPinClick=Boolean(end.closest?.('[data-cast-pin-group],[data-cast-pin-id]'));
      close();
    }
  }
  function cancel(event) {
    pointers.delete(event.pointerId); gesture=null; lastUp=null;
  }
  function key(event) {
    if (event.key!=='Escape' || event.defaultPrevented || !visible()) return;
    event.preventDefault(); event.stopPropagation(); close(true);
  }
  function click(event) {
    if (!suppressPinClick || !event.target.closest?.('[data-cast-pin-group],[data-cast-pin-id]')) return;
    suppressPinClick=false; event.preventDefault(); event.stopImmediatePropagation();
  }
  function touchStart(event) {
    swipe=null;
    if (drawer.hidden || !isPhone() || event.touches.length!==1) return;
    const finger=event.touches[0];
    swipe={id:finger.identifier,...startSwipe(event.target,finger.clientX,finger.clientY)};
  }
  function touchEnd(event) {
    const start=swipe; swipe=null;
    if (!start || event.touches.length || drawer.hidden) return;
    const finger=Array.from(event.changedTouches).find(t=>t.identifier===start.id);
    if (finger) finishSwipe(start,finger.clientX,finger.clientY);
  }
  const capture={capture:true,signal};
  for (const target of new Set([doc,view.frameElement?.ownerDocument].filter(Boolean))) {
    for (const [name,fn] of [['pointerdown',down],['pointermove',move],['pointerup',up],
      ['pointercancel',cancel],['keydown',key],['click',click]]) target.addEventListener(name,fn,capture);
    target.addEventListener('touchstart',event=>{if(event.touches.length>1)swipe=null;},{...capture,passive:true});
  }
  const passive={passive:true,signal};
  drawer.addEventListener('touchstart',touchStart,passive);
  drawer.addEventListener('touchend',touchEnd,passive);
  drawer.addEventListener('touchcancel',()=>{swipe=null;},passive);
  const hostWindow=view.frameElement?.ownerDocument.defaultView || view;
  hostWindow.addEventListener('blur',()=>{gesture=null; swipe=null; lastUp=null; pointers.clear();},{signal});
  return {
    onEmptyTap() {
      if (!lastUp) return false;
      const {closed}=lastUp; lastUp=null;
      if (!closed && drawer.hidden) return false;
      if (!closed) close();
      return true;
    },
    destroy() { events.abort(); }
  };
}
