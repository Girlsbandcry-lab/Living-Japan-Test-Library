import {esc} from './dom.js';
import {isPlaceEntityId} from '../src/place-numbers.js';

// LJ-PILOT-FAVORITE-ID · 槽只按已绑定的地点号读取，作者自取的简称单独保留。
export function currentFavoriteSlot(catalog,item,index) {
  const ref=item.entityId || (isPlaceEntityId(item.endpoint?.id) ? item.endpoint.id : '');
  const target=ref && catalog.get(ref);
  return {
    slotId:item.slotId || 'favorite_'+(index+1),displayName:item.displayName || '',
    entityId:target?.id || ref,regionCode:target?.regionCode || item.regionCode || '',
    name:target?.name || item.name || item.endpoint?.name || item.endpoint?.displayName || ''
  };
}

export function favoriteCandidateLabel(entity,regions=[]){
  const path=(entity.adminNodes || []).filter(n=>n.kind!=='country').map(n=>n.label || n.name).filter(Boolean);
  return [...new Set(path)].join(' › ') || regions.find(r=>String(r.code)===String(entity.regionCode))?.name || '';
}

// LJ-R13-FAVORITE-PICKER: a slot takes a live entity ID only after a user chooses its row.
export function createFavoritePlacePicker(doc,catalog,scope,onChoose,boundSlots){
  let current,sequence=0,timer;
  const win=doc.defaultView;
  function close(){
    ++sequence;
    if(!current)return;
    clearTimeout(timer);
    if(current.started)void catalog.cancelSearch(scope);
    current.input.setAttribute('aria-expanded','false');
    current.input.removeAttribute('aria-controls');
    current.input.removeAttribute('aria-activedescendant');
    current.popup.remove();
    doc.removeEventListener('pointerdown',outside,true);
    doc.removeEventListener('focusin',outside,true);
    doc.removeEventListener('keydown',keyDown,true);
    win.removeEventListener('resize',position);
    doc.removeEventListener('scroll',position,true);
    current=null;
  }
  function outside(event){if(current && event.target!==current.input && !current.popup.contains(event.target))close();}
  function position(event){
    if(!current || event?.target===current.popup)return;
    const {input,popup}=current, rect=input.getBoundingClientRect();
    if(rect.bottom<=0 || rect.top>=win.innerHeight){close();return;}
    const gap=4,margin=8, width=Math.min(win.innerWidth-2*margin,Math.max(300,rect.width));
    const rowBottom=rect.bottom;
    const below=win.innerHeight-rowBottom-margin-gap,above=rect.top-margin-gap,up=below<160 && above>below;
    popup.style.width=width+'px';
    popup.style.maxHeight=Math.max(64,Math.min(275,up?above:below))+'px';
    popup.style.left=Math.max(margin,Math.min(rect.left,win.innerWidth-margin-width))+'px';
    popup.style.top=up?'auto':rowBottom+gap+'px';
    popup.style.bottom=up?win.innerHeight-rect.top+gap+'px':'auto';
  }
  function highlight(next){
    const {input,popup,items}=current;
    if(!items.length)return;
    current.active=Math.min(items.length-1,Math.max(0,next));
    for(const [i,row] of [...popup.querySelectorAll('[role=option]')].entries())row.setAttribute('aria-selected',String(i===current.active));
    const row=popup.querySelector('[aria-selected=true]');
    input.setAttribute('aria-activedescendant',row.id);
    row.scrollIntoView({block:'nearest'});
  }
  function choose(i){
    const {index,input,items}=current;
    const entity=items[i];if(!entity)return;
    close();onChoose(index,entity,input);
  }
  function keyDown(event){
    if(!current || event.target!==current.input || event.isComposing)return;
    if(event.key==='Escape'){event.preventDefault();close();}
    else if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();highlight(current.active+(event.key==='ArrowDown'?1:-1));}
    else if(event.key==='Enter' && current.active>=0){event.preventDefault();choose(current.active);}
  }
  function search(index,input){
    close();
    const query=input.value.trim();if(!query)return;
    const ticket=sequence,popup=doc.createElement('div');
    popup.className='lj-favorite-picker';
    popup.id='lj-favorite-choice-'+index;
    popup.setAttribute('role','listbox');
    popup.setAttribute('aria-label','常用地点候选');
    popup.setAttribute('aria-busy','true');
    popup.innerHTML='<div class="lj-favorite-message">正在搜索已安装的地点…</div>';
    doc.body.append(popup);
    current={popup,input,index,items:[],active:-1,started:false};
    input.setAttribute('aria-expanded','true');input.setAttribute('aria-controls',popup.id);
    popup.addEventListener('pointerdown',event=>{if(event.pointerType==='mouse')event.preventDefault();});
    popup.addEventListener('click',event=>{const row=event.target.closest('[data-favorite-choice]');if(row && current?.popup===popup)choose(Number(row.dataset.favoriteChoice));});
    doc.addEventListener('pointerdown',outside,true);doc.addEventListener('focusin',outside,true);
    doc.addEventListener('keydown',keyDown,true);win.addEventListener('resize',position);doc.addEventListener('scroll',position,true);
    position();
    function error(){if(current?.popup===popup){popup.setAttribute('aria-busy','false');popup.innerHTML='<div class="lj-favorite-message">地点搜索未完成，请重新输入。</div>';}}
    timer=setTimeout(()=>{
      if(!current || ticket!==sequence)return;
      current.started=true;
      catalog.startTextSearch(query,{regionCode:'00',requestScope:scope,pageSize:12,placePicker:true,onUpdate:event=>{
        if(ticket!==sequence || current?.popup!==popup || !input.isConnected)return;
        if(event.type==='error'){error();return;}
        if(event.type!=='complete')return;
        current.items=event.result.items.map(row=>row.entity || row);
        popup.setAttribute('aria-busy','false');
        const regions=catalog.regions();
        popup.innerHTML=current.items.map((e,i)=>'<button type="button" role="option" tabindex="-1" aria-selected="false" id="'+popup.id+'-'+i+'" data-favorite-choice="'+i+'" data-place-id="'+esc(e.id)+'"><strong>'+esc(e.name)+'</strong><span>'+esc(e.displayType || e.type || '地点')+boundSlots(e.id).map(slot=>' · 槽 '+slot).join('')+'</span><small>'+esc(favoriteCandidateLabel(e,regions))+'</small></button>').join('') || '<div class="lj-favorite-message">没有匹配的地点</div>';
        position();
      }}).catch(error);
    },160);
  }
  return {search,close};
}
