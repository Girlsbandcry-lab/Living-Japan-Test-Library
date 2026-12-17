import {esc} from './dom.js';

// LJ-PILOT-CREATE · 地点选位置即进表，词条先看直接上级，再点要建的类型。
export function chooseCreation(opener,{title,parent,child,kinds}) {
  const doc=opener.ownerDocument,win=doc.defaultView;
  const current=doc.querySelector('.lj-creation-menu:popover-open');
  if(current){current.hidePopover();return;}
  const menu=doc.createElement('div');
  menu.className='lj-creation-menu';
  menu.popover='manual';
  menu.setAttribute('role','dialog');
  menu.setAttribute('aria-label',title);
  const hosts=[parent,child];
  const locations=child?hosts.map((row,i)=>{
    const label=i?'下级':'同级';
    const name=esc(row.name);
    return kinds
      ? `<button type="button" data-create-at="${i}" aria-pressed="${i===0}"><strong>${label}</strong><span>归入「${name}」</span></button>`
      : `<button type="button" data-create-at="${i}" class="lj-create-entry"><strong>${label}</strong><span>${row.id?'直接上级 · ':''}<em>${name}</em></span></button>`;
  }).join(''):'';
  menu.innerHTML=`<header><span>${esc(title)}</span><button type="button" data-create-close aria-label="取消">×</button></header>
    ${child?`<div class="lj-create-where" role="group" aria-label="新建位置">${locations}</div>`:
      `<div class="lj-create-here">归入「${esc(parent.name)}」</div>`}
    ${kinds?'<div class="lj-create-kinds"></div>':''}`;
  const typeRows=menu.querySelector('.lj-create-kinds');
  let host=parent;
  function showKinds(){
    typeRows.innerHTML=kinds(host).map(({kind,label,focus,note})=>
      `<button type="button" data-create-kind="${kind}" class="lj-create-entry"><strong>${esc(label)}</strong><span><em>${esc(focus)}</em>${esc(note)}</span></button>`).join('');
  }
  if(kinds)showKinds();
  function position(){
    const box=opener.getBoundingClientRect(),right=Math.max(6,Math.min(win.innerWidth-box.right,win.innerWidth-318));
    const below=win.innerHeight-box.bottom,above=box.top;
    const up=below<240 && above>below;
    Object.assign(menu.style,{right:right+'px',top:up?'auto':box.bottom+5+'px',
      bottom:up?win.innerHeight-box.top+5+'px':'auto',maxHeight:Math.max(0,(up?above:below)-11)+'px'});
  }
  return new Promise(resolve=>{
    let picked;
    function close(){
      menu.hidePopover();
      opener.focus({preventScroll:true});
    }
    function outside(event){
      if(!menu.contains(event.target) && !opener.contains(event.target))menu.hidePopover();
    }
    function keydown(event){
      if(event.isComposing)return;
      if(event.key==='Escape'){
        event.preventDefault();event.stopPropagation();
        close();
      }else if(event.key==='ArrowDown'||event.key==='ArrowUp'){
        event.preventDefault();event.stopPropagation();
        const keys=Array.from(menu.querySelectorAll('button:not([data-create-close])'));
        const i=keys.indexOf(doc.activeElement),step=event.key==='ArrowDown'?1:-1;
        keys[((i<0 && step<0?0:i)+step+keys.length)%keys.length].focus();
      }
    }
    menu.addEventListener('beforetoggle',event=>{
      if(event.newState!=='closed')return;
      win.removeEventListener('keydown',keydown,true);
      win.removeEventListener('pointerdown',outside,true);
      win.removeEventListener('focusin',outside,true);
      win.removeEventListener('resize',position);
      opener.setAttribute('aria-expanded','false');
      queueMicrotask(()=>{menu.remove();resolve(picked);});
    });
    menu.addEventListener('click',event=>{
      const key=event.target.closest('button');
      if(!key)return;
      if(key.hasAttribute('data-create-close'))return close();
      if(key.hasAttribute('data-create-at')){
        host=hosts[key.dataset.createAt];
        if(kinds){
          for(const option of menu.querySelectorAll('[data-create-at]'))option.setAttribute('aria-pressed',String(option===key));
          showKinds();
          return;
        }
      }
      picked={host,kind:key.dataset.createKind};
      close();
    });
    const keyboard=opener.matches(':focus-visible');
    doc.body.append(menu);
    position();
    opener.setAttribute('aria-expanded','true');
    menu.showPopover({source:opener});
    win.addEventListener('keydown',keydown,true);
    win.addEventListener('pointerdown',outside,true);
    win.addEventListener('focusin',outside,true);
    win.addEventListener('resize',position);
    if(keyboard)menu.querySelector('button:not([data-create-close])').focus();
  });
}
