// LJ-R62D-TOOLBAR-CLEARANCE: keep the map tools clickable beside the host bird and its compact roster.
const frameObstacles = new WeakMap();
const hostControls = '#living-japan-floating-control:not([data-edge-hidden]), #living-japan-floating-control[data-edge-hidden] #living-japan-open, #living-japan-cast-pc .lj-cast-micro';

export function mapHostControlRects(doc) {
  return frameObstacles.get(doc) || [];
}

export function mountToolbarClearance(bars, onMove) {
  const doc = bars[0]?.ownerDocument, win = doc?.defaultView, frame = win?.frameElement;
  if (!frame) return {refresh() {}, destroy() {}};
  const host = frame.ownerDocument, shifts = new Map();
  let pending = 0;
  const intersects = (a,b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  const clamp = (n, a, b) => Math.max(a, Math.min(n,b));
  function place() {
    pending = 0;
    const bounds = frame.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const sx = bounds.width / frame.clientWidth, sy = bounds.height / frame.clientHeight;
    const obstacles = [...host.querySelectorAll(hostControls)].map(n=>n.getBoundingClientRect())
      .filter(r=>r.width && r.height && intersects(r,bounds)).map(r=>({
        left:(r.left-bounds.left)/sx-4, right:(r.right-bounds.left)/sx+4,
        top:(r.top-bounds.top)/sy-4, bottom:(r.bottom-bounds.top)/sy+4,
      }));
    const previous=mapHostControlRects(doc);
    const changed=previous.length!==obstacles.length || obstacles.some((r,i)=>
      r.left!==previous[i].left || r.right!==previous[i].right || r.top!==previous[i].top || r.bottom!==previous[i].bottom);
    frameObstacles.set(doc,obstacles);
    let reposition=changed && frame.dataset?.layout!=='mobile';
    for (const bar of bars) {
      const rect = bar.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const last = shifts.get(bar) || {x:0,y:0};
      const left = rect.left-last.x, top = rect.top-last.y;
      const box = (x,y) => ({left:x,top:y,right:x+rect.width,bottom:y+rect.height});
      let x=left, y=top;
      const controls = bar.parentElement.querySelectorAll('.density7,.level,.top7,.search-float>.search,.search7,.lj-map-breadcrumb,.fav,.fav7,#mapCompact7,#placeDock');
      const fixed = [...controls].map(n=>n.getBoundingClientRect()).filter(r=>r.width && r.height);
      const avoid = [...obstacles,...fixed];
      if (avoid.some(r=>intersects(box(left,top),r))) {
        const map = bar.parentElement.getBoundingClientRect();
        const ys = [top,...avoid.flatMap(r=>[r.top-rect.height-2,r.bottom+2]).map(v=>clamp(v,map.top+3,map.bottom-rect.height-3))];
        const xs = [left,...avoid.flatMap(r=>[r.left-rect.width-2,r.right+2]).map(v=>clamp(v,map.left+3,map.right-rect.width-3))];
        let best = Infinity;
        for (const px of xs) for (const py of ys) {
          const cost = (px===left ? 0 : 10000+Math.abs(px-left)) + Math.abs(py-top);
          if (cost < best && !avoid.some(r=>intersects(box(px,py),r))) { best=cost; x=px; y=py; }
        }
      }
      const dx=Math.round(x-left), dy=Math.round(y-top);
      if (last.x===dx && last.y===dy) continue;
      shifts.set(bar,{x:dx,y:dy});
      bar.style.translate = dx || dy ? dx+'px '+dy+'px' : '';
      reposition=true;
    }
    if(reposition) onMove?.();
  }
  const queue = () => { if (!pending) pending=win.requestAnimationFrame(place); };
  const settled = event => { if (event.target === event.currentTarget && event.propertyName === 'right') queue(); };
  const sizes = new win.ResizeObserver(queue), changes = new win.MutationObserver(queue);
  for (const bar of bars) {
    sizes.observe(bar); sizes.observe(bar.parentElement);
    bar.addEventListener('transitionend',settled);
  }
  const bird = host.getElementById('living-japan-floating-control');
  if (bird) { sizes.observe(bird); changes.observe(bird,{attributes:true,attributeFilter:['style','data-dock-edge','data-edge-hidden','hidden']}); }
  const pc = host.getElementById('living-japan-cast-pc');
  if (pc) changes.observe(pc,{childList:true,subtree:true,attributes:true,attributeFilter:['style','hidden','data-crowded']});
  const panel = host.getElementById('living-japan-viewport');
  if (panel) changes.observe(panel,{attributes:true,attributeFilter:['style','hidden','data-layout']});
  queue();
  return { refresh:queue, destroy() {
    frameObstacles.delete(doc);
    sizes.disconnect(); changes.disconnect(); win.cancelAnimationFrame(pending);
    for (const bar of bars) bar.removeEventListener('transitionend',settled);
  } };
}
