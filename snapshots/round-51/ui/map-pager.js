// LJ-MAP-LIST-PAGER: each card owns its page drawer; Escape dismisses it before the enclosing map panel.
const openByDocument = new WeakMap(), bindings = new WeakMap();
function pageLabel(page,pages) { return page+' / '+pages+' 页 ▴'; }
export function mapPagerMarkup({page=1,pages=1,busy=false,extra=''}={}) {
  const count=Math.max(1,pages), current=Math.min(count,Math.max(1,page));
  if(count<=1)return extra;
  return '<button type="button" data-page-step="-1"'+(busy||current===1?' disabled':'')+'>‹ 上页</button>'
    +'<button type="button" data-page-menu aria-expanded="false"'+(busy?' disabled':'')+'>'+pageLabel(current,count)+'</button>'
    +'<button type="button" data-page-step="1"'+(busy||current===count?' disabled':'')+'>下页 ›</button>'+extra;
}
export function closeMapPager(card) {
  if (!card) return;
  const open=openByDocument.get(card.ownerDocument);
  if (open?.card===card) open.close(false);
}
function openMenu(footer,binding,trigger) {
  const {card,page,pages,onPage}=binding, doc=footer.ownerDocument;
  const old=openByDocument.get(doc);
  if (old) {old.close(false);if (old.trigger===trigger) return;}
  const drawer=doc.createElement('div');
  drawer.className='lj-map-page-drawer';
  drawer.setAttribute('role','group');drawer.setAttribute('aria-label','选择页码');
  for(let n=1;n<=pages;n++) {
    const btn=doc.createElement('button');btn.type='button';btn.dataset.jumpPage=String(n);btn.textContent=String(n);
    btn.setAttribute('aria-label','第 '+n+' 页');if(n===page)btn.setAttribute('aria-current','page');
    drawer.appendChild(btn);
  }
  card.appendChild(drawer);trigger.setAttribute('aria-expanded','true');
  function close(focus) {
    drawer.remove();trigger.setAttribute('aria-expanded','false');openByDocument.delete(doc);
    doc.removeEventListener('pointerdown',outside,true);doc.removeEventListener('keydown',escape,true);
    if (focus&&trigger.isConnected) trigger.focus({preventScroll:true});
  }
  function outside(event) {if(!drawer.contains(event.target)&&!trigger.contains(event.target))close(false);}
  function escape(event) {if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();close(true);}}
  drawer.addEventListener('click',event=>{
    const btn=event.target.closest('[data-jump-page]');if(!btn)return;
    event.stopPropagation();close(true);const next=Number(btn.dataset.jumpPage);if(next!==page)onPage(next);
  });
  doc.addEventListener('pointerdown',outside,true);doc.addEventListener('keydown',escape,true);
  openByDocument.set(doc,{card,trigger,close});
  const active=drawer.querySelector('[aria-current="page"]');
  active?.focus({preventScroll:true});if(active)drawer.scrollTop=Math.max(0,active.offsetTop+(active.offsetHeight-drawer.clientHeight)/2);
}
export function bindMapPager(footer,card,{page=1,pages=1,busy=false,onPage}) {
  if (!footer||!card) return;
  if (!bindings.has(footer) && card.ownerDocument.defaultView?.getComputedStyle(card).position==='static')card.classList.add('lj-map-pager-anchor');
  if (!bindings.has(footer)) footer.addEventListener('click',event=>{
    const btn=event.target.closest('[data-page-step],[data-page-menu]');
    if(!btn||btn.disabled)return;
    event.stopPropagation();
    const binding=bindings.get(footer);
    if(btn.hasAttribute('data-page-menu'))openMenu(footer,binding,btn);
    else binding.onPage(binding.page+Number(btn.dataset.pageStep));
  });
  const total=Math.max(1,pages), number=Math.max(1,Math.min(total,page));
  const previous=bindings.get(footer);
  if(previous&&(previous.pages!==total||previous.page!==number||busy))closeMapPager(card);
  bindings.set(footer,{card,page:number,pages:total,onPage});footer.classList.add('lj-map-pager');
  let trigger=footer.querySelector('[data-page-menu]');
  if(total<=1) {
    if(trigger)for(const node of footer.querySelectorAll('[data-page-step],[data-page-menu]'))node.remove();
    return;
  }
  if(!trigger) {
    footer.insertAdjacentHTML('afterbegin',mapPagerMarkup({page:number,pages:total,busy}));
    trigger=footer.querySelector('[data-page-menu]');
  }
  trigger.disabled=busy;trigger.textContent=pageLabel(number,total);
  footer.querySelector('[data-page-step="-1"]').disabled=busy||number<=1;
  footer.querySelector('[data-page-step="1"]').disabled=busy||number>=total;
}
