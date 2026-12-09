import {mapHostControlRects} from './map-toolbar-clearance.js';

// LJ-R62D-ROSTER-SPACE: measure the visible map in its own CSS coordinate system.
const clamp=(n,min,max)=>Math.max(min,Math.min(n,max));
const occupied='.top7,.side7,.density7,.level,.search7,.recent7,.search-float>.search,.search-float>[data-map-results],.search-float>[data-map-history],.lj-map-breadcrumb,.lj-area-breadcrumb,#placeDock,#mapCompact7,#mapFullSearch7,#mapFullRelated7,.lj-route-idle-strip,[data-route-mini],.fav,.fav7';

export function createMapCastRosterLayout(drawer,isFull) {
  const doc=drawer.ownerDocument;
  const isPhone=()=> (doc.defaultView.frameElement?.dataset.layout || doc.body.dataset.layout)==='mobile';
  const desktop=()=>!isPhone() && doc.body.dataset.layout==='desktop';
  const canDrag=()=>desktop() && isFull();
  let opener, dx=0, dy=0, sx=1, sy=1, anchorX=0, anchorY=0;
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
    const targetX=clamp(x0+(canDrag()?dx:0),leftPad,Math.max(leftPad,edge-width));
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
    const desiredY=full?(phone?H/2:44):topPad;
    const panelHeight=drawer.offsetHeight+(list?list.scrollHeight-list.clientHeight:0);
    let preferredCapacity=180;
    if(!phone) for(const r of mapHostControlRects(doc)) {
      addObstacle(r,6);
      const left=(r.left-bounds.left)*sx, right=(r.right-bounds.left)*sx;
      const top=(r.top-bounds.top)*sy, bottom=(r.bottom-bounds.top)*sy;
      if(right>targetX && left<targetX+width+6 && bottom>topPad && top<desiredY+dy+panelHeight) {
        preferredCapacity=Math.max(180,Math.min(panelHeight,full&&!wide?H*.55:H));
      }
    }
    const xCandidates=[targetX];
    if(!phone) for(const r of obstacles) xCandidates.push(r.left-width-(r.sideGap || 4),r.right+4);
    let best;
    for(const x of xCandidates) {
      if(x<leftPad-0.5 || x+width>edge+0.5) continue;
      let spans=[[topPad,H-4]];
      for(const r of obstacles) {
        // The rightward opening motion uses 5px. Keep it inside the gap before the mode buttons.
        if(r.right<=x || r.left>=x+width+r.sideGap) continue;
        spans=spans.flatMap(([t,b])=>r.bottom+3<=t || r.top-3>=b?[[t,b]]:[[t,Math.min(b,r.top-3)],[Math.max(t,r.bottom+3),b]].filter(([a,z])=>z>a));
      }
      for(const [t,b] of spans) {
        const capacity=b-t, distance=Math.abs(x-targetX)+Math.abs(clamp(desiredY,t,b)-desiredY);
        const score=Math.min(capacity,preferredCapacity)*10-distance;
        if(!best || score>best.score) best={x,t,b,score};
      }
    }
    const {x,t,b}=best || {x:targetX,t:topPad,b:H-4};
    const range=b-t;
    const header=drawer.querySelector('header'), footer=drawer.querySelector('footer'), focus=drawer.querySelector('[data-roster-focus]');
    drawer.classList.toggle('lj-cast-roster--tight',phone && range<290);
    drawer.style.width=width+'px';
    const fixed=Math.ceil((header.getBoundingClientRect().height+(focus?.getBoundingClientRect().height || 0)+(footer?.getBoundingClientRect().height || 0))*sy+2);
    const row=drawer.querySelector('.lj-roster-list>li');
    const pairHeight=phone && row ? Math.ceil((row.getBoundingClientRect().height+(row.nextElementSibling?.getBoundingClientRect().height || 0))*sy) : 76;
    let bottom=full && phone?Math.min(b,Math.max(H-44,t+fixed+pairHeight)):b;
    let mapTop=t;
    if(full && phone) {
      // A short mode rail constrains the drawer edge without shortening the visible upper map.
      mapTop=topPad;
      for(const r of obstacles) {
        if(!r.modeRail && r.right>x && r.left<x+width && r.bottom+3<=t+.5) mapTop=Math.max(mapTop,r.bottom+3);
      }
    }
    const visibleMid=(mapTop+b)/2;
    let top=full && phone?Math.max(t,Math.min(visibleMid,bottom-fixed-pairHeight)):
      full && !wide?Math.max(t,Math.min(44,bottom-fixed-76)):t;
    if(full && !phone && !wide) bottom=Math.min(bottom,Math.max(H*.55,top+fixed+76));
    const maxHeight=Math.max(1,bottom-top);
    drawer.style.maxHeight=maxHeight+'px';
    if(row && list && list.scrollHeight>list.clientHeight+2 && !drawer.querySelector('[data-roster-act=avatar][aria-expanded=true]')) {
      let used=0;
      for(let item=row;item;item=item.nextElementSibling) {
        const height=item.getBoundingClientRect().height*sy;
        if(used+height>maxHeight-fixed+.01) break;
        used+=height;
      }
      if(used) drawer.style.maxHeight=Math.min(maxHeight,Math.ceil(fixed+used))+'px';
    }
    const height=drawer.offsetHeight;
    const y=phone && full?bottom-height:clamp(desiredY+(canDrag()?dy:0),top,Math.max(top,bottom-height));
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
    anchorX=x0;anchorY=desiredY;
  }
  function watch(button,observer) {
    observer.disconnect();
    const surface=button.parentElement.parentElement, page=surface.closest('[data-page-root]') || surface;
    for(const node of [surface,button.parentElement,...page.querySelectorAll(occupied),...drawer.querySelectorAll('header,footer,[data-roster-focus],.lj-roster-list,[data-roster-anchors]')]) observer.observe(node);
  }
  return {place,watch,isPhone,canDrag,dragBy(x,y){
    dx=drawer.offsetLeft-anchorX+x*sx;dy=drawer.offsetTop-anchorY+y*sy;place();
  }};
}
