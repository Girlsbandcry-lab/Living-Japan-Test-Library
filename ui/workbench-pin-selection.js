const limit=(value,min,max)=>Math.min(max,Math.max(min,value));
const position=row=>({u:row.subMapPos?.u??.5,v:row.subMapPos?.v??.5});

// LJ61D-PIN-SELECTION: one pointer gesture belongs to one canvas and one project.
export function selectedCanvasPins(state) {
  const selection=state.boxSelection;
  return state.canvasTool==='select' && selection?.container===state.selectedContainerId && selection?.focus===state.selectedNodeId
    ? selection.ids : null;
}

function trackPointer(target,start,{move,end}) {
  const id=start.pointerId;
  function onMove(event){if(event.pointerId===id)move(event)}
  function finish(event){
    if(event.pointerId!==id)return;
    target.removeEventListener('pointermove',onMove);
    for(const type of ['pointerup','pointercancel','lostpointercapture'])target.removeEventListener(type,finish);
    if(target.hasPointerCapture(id))target.releasePointerCapture(id);
    end(event);
  }
  target.setPointerCapture(id);
  target.addEventListener('pointermove',onMove);
  for(const type of ['pointerup','pointercancel','lostpointercapture'])target.addEventListener(type,finish);
}

export function bindCanvasSelection({board,readout,state,nodes,render,markDirty}) {
  if(!board || state.canvasTool!=='select')return;
  const byId=new Map(nodes.map(row=>[row.id,row]));
  const pins=[...board.querySelectorAll('[data-pin-id]')];
  board.addEventListener('pointerdown',start=>{
    if(start.button!==0 || start.isPrimary===false || start.target.closest('[data-map-el="quickPinBox"]'))return;
    const pin=start.target.closest('[data-pin-id]');
    const selected=selectedCanvasPins(state) || [state.selectedNodeId];
    if(pin && !selected.includes(pin.dataset.pinId)){
      state.boxSelection=null;
      state.selectedNodeId=pin.dataset.pinId;
      state.editingSliceId=null;
      render();return;
    }
    const rect=board.getBoundingClientRect(), x=start.clientX,y=start.clientY;
    if(!rect.width || !rect.height)return;
    start.preventDefault();
    const entries=pin ? pins.filter(el=>selected.includes(el.dataset.pinId)).map(el=>{
      const row=byId.get(el.dataset.pinId);return {el,row,...position(row),original:row.subMapPos};
    }) : [];
    let moved=false,box,inside=[];
    const dxMin=entries.length ? Math.max(...entries.map(p=>.04-p.u)) : 0;
    const dxMax=entries.length ? Math.min(...entries.map(p=>.96-p.u)) : 0;
    const dyMin=entries.length ? Math.max(...entries.map(p=>.06-p.v)) : 0;
    const dyMax=entries.length ? Math.min(...entries.map(p=>.94-p.v)) : 0;
    const move=event=>{
      const dx=event.clientX-x,dy=event.clientY-y;
      if(!moved && Math.hypot(dx,dy)<6)return;
      moved=true;
      if(pin){
        const du=limit(dx/rect.width,dxMin,dxMax),dv=limit(dy/rect.height,dyMin,dyMax);
        for(const p of entries){
          const u=Number((p.u+du).toFixed(4)),v=Number((p.v+dv).toFixed(4));
          p.row.subMapPos={u,v};p.el.style.left=u*100+'%';p.el.style.top=v*100+'%';
          if(entries.length===1 && readout)readout.textContent=`u:${u.toFixed(3)}, v:${v.toFixed(3)}`;
        }
        return;
      }
      const left=limit(Math.min(x,event.clientX)-rect.left,0,rect.width),top=limit(Math.min(y,event.clientY)-rect.top,0,rect.height);
      const right=limit(Math.max(x,event.clientX)-rect.left,0,rect.width),bottom=limit(Math.max(y,event.clientY)-rect.top,0,rect.height);
      if(!box){
        box=board.ownerDocument.createElement('div');box.dataset.mapSelectionBox='';
        box.style.cssText='position:absolute;pointer-events:none;z-index:9;border:1px solid var(--wb-accent);background:color-mix(in srgb,var(--wb-accent) 18%,transparent)';
        board.append(box);
      }
      Object.assign(box.style,{left:left+'px',top:top+'px',width:right-left+'px',height:bottom-top+'px'});
      inside=[];
      for(const el of pins){
        const {u,v}=position(byId.get(el.dataset.pinId));
        const hit=u*rect.width>=left && u*rect.width<=right && v*rect.height>=top && v*rect.height<=bottom;
        el.classList.toggle('is-selected',hit);if(hit)inside.push(el.dataset.pinId);
      }
      if(readout)readout.textContent=`已框选 ${inside.length} 个`;
    };
    const end=event=>{
      box?.remove();
      if(event.type!=='pointerup'){
        if(pin && moved)for(const p of entries){if(p.original)p.row.subMapPos=p.original;else delete p.row.subMapPos}
        if(moved && board.isConnected)render();
        return;
      }
      if(!moved){
        if(pin && entries.length>1){
          state.boxSelection=null;state.selectedNodeId=pin.dataset.pinId;
          state.editingSliceId=null;render();
        }
        return;
      }
      if(pin){markDirty();return}
      const focus=inside.includes(state.selectedNodeId) ? state.selectedNodeId : inside[0] || state.selectedNodeId;
      state.selectedNodeId=focus;state.editingSliceId=null;
      state.boxSelection={container:state.selectedContainerId,focus,ids:inside};
      render();
    };
    trackPointer(pin || board,start,{move,end});
  });
}

