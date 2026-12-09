import {mapHostControlRects} from './map-toolbar-clearance.js';

// LJ-R62D-ROSTER-SPACE: measure the visible map in its own CSS coordinate system.
const clamp=(n,min,max)=>Math.max(min,Math.min(n,max));
const occupied='.top7,.side7,.density7,.level,.search7,.recent7,.search-float>.search,.search-float>[data-map-results],.search-float>[data-map-history],.lj-map-breadcrumb,.lj-area-breadcrumb,#placeDock,#mapCompact7,#mapFullSearch7,#mapFullRelated7,.lj-route-idle-strip,[data-route-mini],.fav,.fav7';

export function createMapCastRosterLayout(drawer,isFull) {
  const doc=drawer.ownerDocument;
  const isPhone=()=> (doc.defaultView.frameElement?.dataset.layout || doc.body.dataset.layout)==='mobile';
  const desktop=()=>!isPhone() && doc.body.dataset.layout==='desktop';
  const canDrag=()=>desktop() && isFull();
  let opener, dy=0, sx=1, sy=1, anchorY=0;
  function place(button=opener) {
    if (!button || drawer.hidden) return;
    opener=button;
    const surface=button.parentElement.parentElement;
    const bounds=surface.getBoundingClientRect(), toolbar=button.parentElement.getBoundingClientRect();
    if (!bounds.width || !bounds.height || !toolbar.width) return;
    const W=surface.clientWidth,H=surface.clientHeight;
    sx=W/bounds.width; sy=H/bounds.height;
    const list=drawer.querySelector('.lj-cast-roster-list');
    const oldHeight=list?.clientHeight || 0, oldTop=list?.scrollTop || 0;
    const atEnd=oldTop>0 && list.scrollHeight-oldHeight-oldTop<=1;
    const selected=list?.querySelector('[data-current="true"]');
    const before=selected?.getBoundingClientRect(), viewport=before && list.getBoundingClientRect();
    const wasVisible=before && before.top>=viewport.top-1 && before.bottom<=viewport.bottom+1;
    const full=isFull(), phone=isPhone(), wide=desktop();
    const frame=doc.defaultView.frameElement;
    if(phone && frame?.offsetWidth) {
      const scale=frame.getBoundingClientRect().width/frame.offsetWidth;
      if(scale>0) {
        drawer.style.setProperty('--lj-cast-row-touch',Math.ceil(28/scale)+'px');
        drawer.style.setProperty('--lj-cast-touch',Math.ceil(38/scale)+'px');
        drawer.style.setProperty('--lj-cast-action-height',Math.ceil(32/scale)+'px');
        drawer.style.setProperty('--lj-cast-close-wide',Math.ceil(72/scale)+'px');
      }
    }
    drawer.classList.toggle('lj-cast-roster--split',!full);
    drawer.classList.toggle('lj-cast-roster--fullmap',full);
    drawer.dataset.rosterLayout=phone?'mobile':wide?'desktop':'portrait';
    let leftPad=phone?10:5;
    const topPad=phone?6:wide?12:8;
    if(!wide) {
      const rail=surface.querySelector('.fav:not([hidden])')?.getBoundingClientRect();
      if(rail?.width && rail.height)leftPad=Math.max(leftPad,(rail.right-bounds.left)*sx+4);
    }
    const toolbarX=(toolbar.left-bounds.left)*sx;
    let edge=Math.min(W-(phone?46:0),toolbarX-5);
    if(phone) {
      const rail=surface.querySelector('.level')?.getBoundingClientRect();
      if(rail?.width) edge=Math.min(edge,(rail.left-bounds.left)*sx-6);
    }
    const width=Math.max(1,Math.min(edge-leftPad,phone?276:wide?(full?328:284):full?284:264));
    const x0=edge-width;
    const targetX=x0;
    const page=surface.closest('[data-page-root]') || surface;
    const obstacles=[];
    const addObstacle=(r,sideGap,modeRail=false)=>{
      if(r.right<=bounds.left || r.left>=bounds.right || r.bottom<=bounds.top || r.top>=bounds.bottom) return;
      obstacles.push({left:(r.left-bounds.left)*sx,right:(r.right-bounds.left)*sx,top:(r.top-bounds.top)*sy,
        bottom:(r.bottom-bounds.top)*sy,sideGap,modeRail});
    };
    for(const node of page.querySelectorAll(occupied)) {
      if(node.contains(drawer) || node.closest('[hidden]') || doc.defaultView.getComputedStyle(node).visibility==='hidden') continue;
      const r=node.getBoundingClientRect();
      const modeRail=node.matches('.level,.density7');
      if(r.width && r.height) addObstacle(r,modeRail?6:0,modeRail);
    }
    const mapRect=wide && surface.querySelector('.map7')?.getBoundingClientRect();
    let boundary=mapRect?.height?Math.min(H,(mapRect.bottom-bounds.top)*sy)-4:H-4;
    const detail=page.querySelector(full?(wide?'#mapCompact7':'#placeDock'):(wide?'.side7':'#mapFeed'));
    const card=detail?.getBoundingClientRect();
    if(card?.height && card.top>bounds.top && (full || !wide || card.left<bounds.left+(targetX+width)/sx && card.right>bounds.left+targetX/sx)) {
      boundary=Math.min(boundary,(card.top-bounds.top)*sy-4);
    }
    function freeSpans(x,count) {
      let spans=boundary>topPad?[[topPad,boundary]]:[];
      for(let i=0;i<count;i++) {
        const r=obstacles[i];
        if(r.right<=x || r.left>=x+width+r.sideGap) continue;
        spans=spans.flatMap(([t,b])=>r.bottom+3<=t || r.top-3>=b?[[t,b]]:[[t,Math.min(b,r.top-3)],[Math.max(t,r.bottom+3),b]].filter(([a,z])=>z>a));
      }
      return spans;
    }
    const mapObstacleCount=obstacles.length, xCandidates=[targetX];
    if(!phone) for(const r of mapHostControlRects(doc)) {
      if(r.right<=bounds.left || r.left>=bounds.right || r.bottom<=bounds.top || r.top>=bounds.bottom) continue;
      addObstacle(r,6);
      // A short retreat clears the bird without drifting into the map center.
      const x=(r.left-bounds.left)*sx-width-6;
      if(wide && x>=leftPad && x<targetX && targetX-x<=Math.min(80,width/3)) xCandidates.push(x);
    }
    if(!wide && !phone) {
      for(const r of obstacles) for(const x of [r.left-width-(r.sideGap || 4),r.right+4]) {
        if(x>=leftPad && x<targetX && !xCandidates.includes(x)) xCandidates.push(x);
      }
    }
    const nativeRoom=Math.max(0,...freeSpans(targetX,mapObstacleCount).map(([t,b])=>b-t));
    drawer.classList.toggle('lj-cast-roster--tight',phone && nativeRoom<290);
    drawer.style.width=width+'px';
    const header=drawer.querySelector('header'), footer=drawer.querySelector('footer'), focus=drawer.querySelector('[data-roster-focus]');
    const fixed=Math.ceil((header.getBoundingClientRect().height+(focus?.getBoundingClientRect().height || 0)+(footer?.getBoundingClientRect().height || 0))*sy+2);
    const row=drawer.querySelector('.lj-roster-list>li');
    const pairHeight=row?Math.ceil((row.getBoundingClientRect().height+(row.nextElementSibling?.getBoundingClientRect().height || 0))*sy):0;
    const naturalHeight=fixed+(list?.scrollHeight || 0);
    const cap=full && !wide?Math.max((boundary-topPad)/2,fixed+pairHeight):Infinity;
    function wholeRowsHeight(space) {
      let used=0;
      for(let item=row;item;item=item.nextElementSibling) {
        const height=item.getBoundingClientRect().height*sy;
        if(used+height>space-fixed+.01) break;
        used+=height;
      }
      return used?Math.min(space,Math.ceil(fixed+used)):space;
    }
    // Protect the rows already visible at the right anchor. Portrait opens above its detail card.
    const wanted=wide?wholeRowsHeight(Math.min(naturalHeight,nativeRoom)):Math.min(naturalHeight,fixed+pairHeight);
    const desiredY=full?44:topPad;
    let best;
    for(const x of xCandidates) {
      for(const [t,b] of freeSpans(x,obstacles.length)) {
        const kept=Math.min(wanted,b-t,cap), distance=targetX-x;
        const gap=wide?Math.abs(clamp(desiredY+dy,t,b)-desiredY-dy):Math.max(0,boundary-b);
        const near=wide?distance:gap, next=wide?gap:distance;
        if(!best || kept>best.kept || kept===best.kept && (near<best.near || near===best.near && next<best.next)) {
          best={x,t,b,kept,near,next};
        }
      }
    }
    const {x,t,b}=best || {x:targetX,t:topPad,b:Math.max(topPad+1,boundary)};
    const maxHeight=Math.max(1,Math.min(b-t,cap));
    drawer.style.maxHeight=maxHeight+'px';
    if(row && list && list.scrollHeight>list.clientHeight+2 && !drawer.querySelector('[data-roster-act=avatar][aria-expanded=true]')) {
      drawer.style.maxHeight=wholeRowsHeight(maxHeight)+'px';
    }
    const height=drawer.offsetHeight;
    const y=wide?clamp(desiredY+(canDrag()?dy:0),t,Math.max(t,b-height)):b-height;
    drawer.style.left=Math.round(x)+'px'; drawer.style.top=Math.round(y)+'px';
    const resizedRow=phone && wasVisible && Math.abs(before.height-selected.getBoundingClientRect().height)>.5;
    if(oldHeight && (oldHeight!==list.clientHeight || oldTop!==list.scrollTop || resizedRow)) {
      const max=list.scrollHeight-list.clientHeight;
      let target=atEnd?max:Math.min(oldTop,max);
      if(wasVisible && (list.clientHeight<oldHeight || resizedRow)) {
        const rect=selected.getBoundingClientRect(), view=list.getBoundingClientRect();
        const alignBottom=list.scrollTop+(rect.bottom-view.bottom)*sy;
        const alignTop=list.scrollTop+(rect.top-view.top)*sy;
        target=resizedRow ? (before.top-viewport.top<viewport.bottom-before.bottom?alignTop:alignBottom) :
          Math.min(alignTop,Math.max(alignBottom,oldTop));
      }
      if(Math.abs(target-list.scrollTop)>.5)list.scrollTop=target;
    }
    anchorY=desiredY;
  }
  function watch(button,observer) {
    observer.disconnect();
    const surface=button.parentElement.parentElement, page=surface.closest('[data-page-root]') || surface;
    for(const node of [surface,button.parentElement,...page.querySelectorAll(occupied),...drawer.querySelectorAll('header,footer,[data-roster-focus],.lj-roster-list,[data-roster-anchors]')]) observer.observe(node);
  }
  return {place,watch,isPhone,canDrag,dragBy(_x,y){
    dy=drawer.offsetTop-anchorY+y*sy;place();
  }};
}
