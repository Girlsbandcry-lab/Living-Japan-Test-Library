import {ask as panelAsk,confirmTextDraftExit} from './dom.js';

// LJ-PAPER-DRAFT: live draft marks belong to the open editor, never to the saved record.
export function draftMarker(host, place=false) {
  const doc=host.ownerDocument;
  let target, stamp, ghost, pane;
  function clear(){
    target?.classList.remove('lj-draft-target');
    stamp?.remove();
    ghost?.remove();
    target=stamp=ghost=pane=null;
  }
  function update({id,creating,folder,name,info,dirty,parent}){
    const list=place ? doc.querySelector('#loc10List') : doc.querySelector('#pkg10List');
    if(!list || !list.getClientRects().length) return;
    const tree=folder ? doc.querySelector('#pkg10Window .lj-term-branches') : null;
    const container=creating && tree?.getClientRects().length ? tree:list;
    if(container!==pane || target && !target.isConnected || ghost && !ghost.isConnected)clear();
    pane=container;
    if(creating){
      if(!ghost){
        ghost=doc.createElement(place?'li':'div');
        ghost.className='lj-draft-new';
        ghost.innerHTML='<i>草</i><span></span><small></small>';
        ghost.setAttribute('aria-label','尚未保存');
        pane.prepend(ghost);
        ghost.scrollIntoView({block:'nearest'});
      }
      const label=name.trim() || (place?'新增地点':folder?'新增目录':'新增词条');
      if(ghost.children[1].textContent!==label)ghost.children[1].textContent=label;
      ghost.lastElementChild.textContent=[parent,info].filter(Boolean).join(' · ');
      return;
    }
    if(!target && id){
      const attr=place?'data-entity-row':'data-material-node';
      target=list.querySelector('['+attr+'="'+CSS.escape(id)+'"]');
      target?.classList.add('lj-draft-target');
    }
    if(!target)return;
    if(!dirty){stamp?.remove();stamp=null;return;}
    if(!stamp){
      stamp=doc.createElement('i');
      stamp.className='lj-draft-stamp';
      stamp.textContent='草';
      stamp.title='尚未保存';
      target.querySelector(place?'.lj-name':'.lj-material-title-line')?.before(stamp);
    }
  }
  return {update,clear};
}

export function confirmEditorExit(ui,host,pending=0,ask=ui.ask ?? panelAsk){
  const footer=host?.querySelector(':scope > footer');
  if(ask!==panelAsk || !footer?.getClientRects().length)return confirmTextDraftExit(ui,pending,ask);
  const doc=host.ownerDocument;
  if(host.querySelector('.lj-draft-leave'))return Promise.resolve('cancel');
  const dialog=doc.createElement('dialog');
  dialog.className='lj-draft-leave';
  dialog.setAttribute('aria-label','尚未保存');
  const box=footer.getBoundingClientRect();
  const {innerWidth,innerHeight}=doc.defaultView;
  Object.assign(dialog.style,{left:box.left+'px',bottom:Math.max(0,innerHeight-box.bottom)+'px',width:Math.min(box.width,innerWidth-box.left)+'px'});
  dialog.innerHTML='<strong>还有未保存的修改</strong><div><button type="button" autofocus value="cancel">继续编辑</button><button type="button" value="discard">放弃并离开</button><button type="button" value="save" class="primary">保存并离开</button></div>';
  if(pending)dialog.firstChild.textContent+='，含待选词条 '+pending+' 个';
  host.append(dialog);
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>{
      dialog.remove();
      resolve(dialog.returnValue || 'cancel');
    },{once:true});
    dialog.addEventListener('click',event=>{
      const button=event.target.closest('button');
      if(button)dialog.close(button.value);
    });
    dialog.showModal();
  });
}
