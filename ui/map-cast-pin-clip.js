// LJ-R62D-PIN-CLIP: leave controls transparent to the map, but cut them out of the character layer.
function visiblePath(width,height,blocks) {
  if (!blocks.length) return '';
  const edges=[...new Set([0,height,...blocks.flatMap(r=>[r.top,r.bottom])])].sort((a,b)=>a-b);
  const shapes=[];
  function strip(left,right,top,bottom) {
    if (right>left) shapes.push(`M${left} ${top}H${right}V${bottom}H${left}Z`);
  }
  // Union the occupied intervals in each band, including where two controls overlap.
  for (let i=1;i<edges.length;i++) {
    const top=edges[i-1],bottom=edges[i];
    let x=0;
    for (const r of blocks) {
      if (r.top>=bottom || r.bottom<=top) continue;
      strip(x,r.left,top,bottom);
      x=Math.max(x,r.right);
    }
    strip(x,width,top,bottom);
  }
  return shapes.length?'path("'+shapes.join(' ')+'")':'inset(50%)';
}

export function watchCastPinClip(layer,getObstacles) {
  if (!getObstacles) return;
  const doc=layer.ownerDocument,win=doc.defaultView,surface=layer.parentElement;
  const watched=new WeakSet(),changing=new Set();
  const sites=new Map();
  let controls=[],offsetX=0,offsetY=0;
  let queued=0,lastPath='';
  const resize=new win.ResizeObserver(schedule), attributes=new win.MutationObserver(schedule);
  const membership=new win.MutationObserver(schedule);
  membership.observe(surface,{childList:true});
  resize.observe(layer);

  function watch(node) {
    if (watched.has(node)) return;
    watched.add(node);resize.observe(node);
    attributes.observe(node,{attributes:true,attributeFilter:['hidden','style','class','data-expanded','data-collapsed']});
  }
  function cover(node,site) {
    const x=site.x+offsetX,y=site.y+offsetY;
    const covered=controls.some(r=>x>=r.left && x<r.right && y>=r.top && y<r.bottom);
    if (site.covered!==covered) {
      site.covered=covered;
      node.classList.toggle('lj-cast-pin-covered',covered);
    }
  }
  function refresh() {
    queued=0;
    const w=layer.clientWidth,h=layer.clientHeight;
    if (!w || !h) return;
    const blocks=getObstacles(layer,w,h,watch).sort((a,b)=>a.left-b.left);
    const path=visiblePath(w,h,blocks);
    if (lastPath!==path) {
      layer.style.clipPath=path;lastPath=path;controls=blocks;
      sites.forEach((site,node)=>cover(node,site));
    }
    for (const node of changing) if (!node.isConnected) changing.delete(node);
    if (changing.size) schedule();
  }
  function schedule() {
    if (!queued) queued=win.requestAnimationFrame(refresh);
  }
  function transition(event) {
    if (!watched.has(event.target) || !['opacity','transform'].includes(event.propertyName)) return;
    if (event.type==='transitionrun') changing.add(event.target);
    else changing.delete(event.target);
    schedule();
  }
  const events=['transitionrun','transitionend','transitioncancel'];
  for (const name of events) doc.addEventListener(name,transition,true);
  schedule();
  return {
    schedule,
    position(node,x,y) {
      const site=sites.get(node) || {covered:false};
      site.x=x;site.y=y-15; // The projected map point sits at the bottom of the 30px pin.
      sites.set(node,site);cover(node,site);
    },
    pan(x,y) {
      offsetX=x;offsetY=y;
      if (controls.length) sites.forEach((site,node)=>cover(node,site));
    },
    forget(node) { sites.delete(node); },
    destroy() {
      for (const name of events) doc.removeEventListener(name,transition,true);
      resize.disconnect();attributes.disconnect();membership.disconnect();win.cancelAnimationFrame(queued);
    },
  };
}
