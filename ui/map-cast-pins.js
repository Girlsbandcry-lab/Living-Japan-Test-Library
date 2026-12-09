import {castFanOffsets,clusterCastPoints} from './map-cast-pins-layout.js';
import {watchCastPinClip} from './map-cast-pin-clip.js';

// Round61B: character pins occupy a separate DOM plane, independent of map labels and their hits.
export function createMapCastPins({surface,project,getCameraFrame,onSelect,getObstacles}) {
  const doc=surface.ownerDocument, rows=new Map(), groups=new Map(), membership=new Map();
  const el=(tag,cls)=>{const node=doc.createElement(tag);node.className=cls;return node;};
  const root=el('div','lj-cast-pin-overlay'),plane=el('div','lj-cast-pin-plane');
  root.setAttribute('role','group');root.setAttribute('aria-label','地图人物');
  root.append(plane);surface.append(root);
  const clip=watchCastPinClip(root,getObstacles);
  let activeId='',openKey='',base=null,frame=null,shiftX=0,shiftY=0,closeTimer,disposed=false,touchButton;
  const singleCaptions=new Map(),captionTopClearance=52;
  const transform=(x,y)=>'translate3d('+x+'px,'+y+'px,0)';
  const displayName=point=>point.nickname || point.name || String(point.id);
  const reduced=()=>doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  function makeMark() {
    const mark=el('span','lj-cast-pin-mark');
    const fallback=el('span','lj-cast-pin-symbol');
    const img=el('img','lj-cast-pin-image');img.alt='';img.hidden=true;img.draggable=false;
    img.onerror=()=>{img.hidden=true;};
    mark.setAttribute('aria-hidden','true');mark.append(fallback,img);
    return {node:mark,img,fallback,url:''};
  }
  function updateMark(mark,row) {
    mark.node.dataset.castTone=String(row.tone ?? 0);
    mark.fallback.textContent=Array.from(displayName(row).trim())[0] || '人';
    const url=row.avatarUrl || '';
    if (url!==mark.url) {
      mark.url=url;
      if (url) {mark.img.hidden=false;mark.img.src=url;}
      else {mark.img.hidden=true;mark.img.removeAttribute('src');}
    }
  }
  function makeRow(id) {
    const button=el('button','lj-cast-map-pin');
    button.type='button';button.dataset.castPinId=id;button.hidden=true;
    const mark=makeMark(),caption=el('span','lj-cast-pin-caption'),name=el('b','lj-cast-pin-name'),place=el('span','lj-cast-pin-place');
    caption.append(name,place);button.append(mark.node,caption);plane.append(button);
    return {button,mark,name,place};
  }
  function makeGroup(key) {
    const button=el('button','lj-cast-pin-stack');
    button.type='button';button.dataset.castPinGroup=key;
    const stack=el('span','lj-cast-stack-faces'),badge=el('span','lj-cast-stack-count');
    button.append(stack,badge);plane.append(button);
    return {button,stack,badge,marks:[],members:[]};
  }
  function locate(node,x,y) {node.style.transform=transform(x,y);clip?.position(node,x,y);}
  const nearRightEdge=(x,width)=>width-x<110 && x>width/2;
  function orientCaption(button,screenX,width) {
    button.classList.toggle('is-near-right',nearRightEdge(screenX,width));
  }
  function renderGroup(key,group,animate=false) {
    const open=key===openKey;
    group.button.setAttribute('aria-expanded', String(open));
    const selected=group.members.some(p=>p.id===activeId);
    group.button.classList.toggle('is-selected',selected);
    const offsets=open?castFanOffsets(group.members.length,group.x+shiftX,group.y+shiftY-14,
      frame?.width || surface.clientWidth,frame?.height || surface.clientHeight):[];
    group.members.forEach((point,index)=>{
      const row=rows.get(point.id),button=row.button;
      button.hidden=!open;button.classList.toggle('is-fanned',open);
      if (!open) return;
      locate(button,group.x+offsets[index].x,group.y+offsets[index].y);
      orientCaption(button,group.x+offsets[index].x+shiftX,frame?.width || surface.clientWidth);
      if (animate && !reduced()) button.animate?.([{transform:transform(group.x,group.y),opacity:.2},{transform:button.style.transform,opacity:1}],{duration:155,easing:'ease-out'});
    });
  }
  function expand(key,animate=true) {
    clearTimeout(closeTimer);
    if (key===openKey) return;
    const prior=openKey;openKey=key;
    if (groups.has(prior)) renderGroup(prior,groups.get(prior));
    if (groups.has(key)) renderGroup(key,groups.get(key),animate);
  }
  function layout() {
    const positions=[];
    for (const [id,row] of rows) {
      const pos=row.data.visible===false || !row.data.entity ? null : project(row.data.entity);
      if (Number.isFinite(pos?.x) && Number.isFinite(pos?.y)) positions.push({id,x:pos.x,y:pos.y});
      else row.button.hidden=true;
    }
    const nextGroups=new Set();
    membership.clear();singleCaptions.clear();
    for (const members of clusterCastPoints(positions)) {
      if (members.length===1) {
        const point=members[0],button=rows.get(point.id).button;
        button.hidden=false;button.classList.remove('is-fanned');locate(button,point.x,point.y);
        orientCaption(button,point.x,frame?.width || surface.clientWidth);
        singleCaptions.set(button,point);
        button.classList.toggle('is-near-top',point.y<captionTopClearance);
        continue;
      }
      const key=JSON.stringify(members.map(point=>point.id).sort());
      const group=groups.get(key) || makeGroup(key);groups.set(key,group);nextGroups.add(key);
      group.members=members;
      group.x=members.reduce((sum,p)=>sum+p.x,0)/members.length;
      group.y=members.reduce((sum,p)=>sum+p.y,0)/members.length;
      locate(group.button,group.x,group.y);
      const label=members.map(p=>displayName(rows.get(p.id).data)).join('、');
      group.button.setAttribute('aria-label',members.length+'位角色：'+label);
      group.button.title=label;group.badge.textContent=String(members.length);
      members.forEach(p=>membership.set(p.id,key));
      members.slice(0,3).forEach((p,index)=>{
        if (!group.marks[index]) {group.marks[index]=makeMark();group.stack.append(group.marks[index].node);}
        const person=rows.get(p.id).data;
        updateMark(group.marks[index],person);
      });
      renderGroup(key,group);
    }
    for (const [key,group] of groups) if (!nextGroups.has(key)) {
      clip?.forget(group.button);group.button.remove();groups.delete(key);if (openKey===key) openKey='';
    }
  }
  function syncCamera(nextFrame=getCameraFrame?.(),force=false) {
    if (disposed) return;
    if (root.parentNode!==surface) {surface.append(root);clip?.schedule();}
    frame=nextFrame || null;
    if (!force && frame && base && ['key','scaleX','scaleY','width','height'].every(k=>frame[k]===base[k])) {
      const x=frame.offsetX-base.offsetX,y=frame.offsetY-base.offsetY;
      if (x!==shiftX || y!==shiftY) {
        for (const [button,point] of singleCaptions) {
          const nearTop=point.y+y<captionTopClearance,nearRight=nearRightEdge(point.x+x,frame.width);
          if (nearTop!==(point.y+shiftY<captionTopClearance)) button.classList.toggle('is-near-top',nearTop);
          if (nearRight!==nearRightEdge(point.x+shiftX,frame.width)) button.classList.toggle('is-near-right',nearRight);
        }
        shiftX=x;shiftY=y;plane.style.transform=transform(x,y);clip?.pan(x,y);
      }
      return;
    }
    if (shiftX || shiftY) {plane.style.transform='';clip?.pan(0,0);}
    shiftX=shiftY=0;base=frame && {...frame};
    layout();
  }
  function setPoints(points=[]) {
    if (disposed) return;
    const keep=new Set();let changed=false;
    for (const point of points) {
      if (point.id==null) continue;
      const id=String(point.id);keep.add(id);
      let row=rows.get(id);
      if (!row) {row=makeRow(id);rows.set(id,row);}
      if (row.data && ['entity','visible','avatarUrl','name','nickname','placeLabel'].every(k=>row.data[k]===point[k])) continue;
      changed=true;row.data={...point};
      row.name.textContent=displayName(point);row.place.textContent=point.placeLabel || '';
      const label=[row.name.textContent,row.place.textContent].filter(Boolean).join(' · ');
      row.button.title=label;row.button.setAttribute('aria-label',label);row.button.setAttribute('aria-pressed',String(activeId===id));
      updateMark(row.mark,point);
    }
    for (const [id,row] of rows) if (!keep.has(id)) {changed=true;clip?.forget(row.button);row.button.remove();rows.delete(id);}
    if (!keep.has(activeId)) activeId='';
    if (changed) syncCamera(getCameraFrame?.() || frame,true);
  }
  function setSelected(id,{pulse=false}={}) {
    if (disposed) return;
    rows.get(activeId)?.button.setAttribute('aria-pressed','false');
    const previousGroup=groups.get(membership.get(activeId));
    activeId=id==null?'':String(id);
    const row=rows.get(activeId),key=membership.get(activeId),group=groups.get(key);
    row?.button.setAttribute('aria-pressed','true');
    previousGroup?.button.classList.toggle('is-selected',previousGroup===group);
    group?.button.classList.add('is-selected');
    if (pulse && row) {
      if (group) expand(key);
      if (!row.button.hidden && !reduced()) row.mark.node.animate?.(
        [{outline:'1px solid var(--accent)',outlineOffset:'0px'},{outline:'2px solid transparent',outlineOffset:'10px'}],
        {duration:570,iterations:2});
    }
  }
  const groupFor=node=>node?.closest?.('[data-cast-pin-group]')?.dataset.castPinGroup ||
    membership.get(node?.closest?.('[data-cast-pin-id]')?.dataset.castPinId);
  const control=node=>node?.closest?.('[data-cast-pin-group],[data-cast-pin-id]');
  function refreshCaption(node) {
    const button=node?.closest?.('[data-cast-pin-id]');
    if (!button || button.classList.contains('is-fanned')) return;
    const bounds=button.getBoundingClientRect(),surfaceBounds=root.getBoundingClientRect();
    orientCaption(button,bounds.left+bounds.width/2-surfaceBounds.left,surfaceBounds.width);
  }
  root.addEventListener('pointerover',event=>{
    refreshCaption(event.target);
    const key=groupFor(event.target);
    if (key && event.pointerType!=='touch') expand(key);
  });
  root.addEventListener('focusin',event=>refreshCaption(event.target));
  root.addEventListener('pointerout',event=>{
    if (event.pointerType!=='touch' && openKey && groupFor(event.relatedTarget)!==openKey) {
      clearTimeout(closeTimer);closeTimer=setTimeout(()=>expand(''),240);
    }
  });
  root.addEventListener('pointerdown',event=>{
    const button=control(event.target);
    if(button){touchButton=event.pointerType==='touch'?button:null;event.stopPropagation();}
  });
  root.addEventListener('click',event=>{
    const button=control(event.target);if(!button)return;
    event.stopPropagation();event.preventDefault();
    if (button.dataset.castPinGroup) {
      // Hover may already have opened this group before its first mouse click.
      const close=event.detail!==0 && touchButton===button && openKey===button.dataset.castPinGroup;
      expand(close?'':button.dataset.castPinGroup);
      if (!close && event.detail===0) rows.get(groups.get(openKey)?.members[0]?.id)?.button.focus({preventScroll:true});
    } else {const id=button.dataset.castPinId;setSelected(id);onSelect?.(id);}
    touchButton=null;
  });
  root.addEventListener('keydown',event=>{
    if(event.key==='Escape' && openKey) {
      event.preventDefault();event.stopPropagation();const group=groups.get(openKey);expand('');group?.button.focus({preventScroll:true});
    }
  });
  root.addEventListener('focusout',event=>{if(openKey && !root.contains(event.relatedTarget))expand('');});
  const outside=event=>{if(openKey && !root.contains(event.target))expand('');};
  doc.addEventListener('pointerdown',outside,true);
  function destroy() {
    clip?.destroy();
    disposed=true;clearTimeout(closeTimer);doc.removeEventListener('pointerdown',outside,true);
    rows.clear();groups.clear();membership.clear();singleCaptions.clear();touchButton=null;plane.replaceChildren();root.remove();
  }
  return {setPoints,syncCamera,setSelected,destroy,refreshClip:clip?.schedule};
}
