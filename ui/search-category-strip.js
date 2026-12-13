export function updateCategoryOverflow(strip) {
  const track=strip?.querySelector('.lj-category-query'), arrows=strip?.lastElementChild;
  if (!track || !track.clientWidth) return;
  const available=track.clientWidth+(arrows.hidden ? 0 : arrows.offsetWidth+4);
  const overflowing=track.scrollWidth>available+1;
  arrows.hidden=!overflowing;
  const atStart=track.scrollLeft<=1;
  const atEnd=track.scrollLeft+track.clientWidth>=track.scrollWidth-1;
  arrows.firstElementChild.disabled=atStart;
  arrows.lastElementChild.disabled=atEnd;
  track.classList?.toggle('is-fade-left', overflowing && !atStart);
  track.classList?.toggle('is-fade-right', overflowing && !atEnd);
}
// LJ-R75-CATEGORY-CHOICE: the empty id returns to a keyword search with the same text.
export function renderPlaceCategoryStrip(strip, spec, selected, buttonMarkup) {
  renderCategoryStrip(strip, spec, selected ? '已选分类' : '按分类查',
    item=>buttonMarkup(item,selected ? '改用关键词查' : item.name));
}
export function renderCategoryStrip(strip, spec, label, buttonMarkup) {
  strip.hidden=!spec.length;
  if (!spec.length) return;
  if (!strip.firstElementChild) {
    strip.innerHTML='<small></small><div class="lj-category-query"></div><span class="lj-category-arrows" hidden><button type="button" aria-label="向左浏览分类">‹</button><button type="button" aria-label="向右浏览分类">›</button></span>';
    const track=strip.querySelector('.lj-category-query'), arrows=strip.lastElementChild;
    track.addEventListener('wheel',e=>{
      if (track.scrollWidth>track.clientWidth && Math.abs(e.deltaY)>Math.abs(e.deltaX)) {
        e.preventDefault();track.scrollLeft+=e.deltaY;
      }
    },{passive:false});
    track.addEventListener('scroll',()=>updateCategoryOverflow(strip),{passive:true});
    arrows.addEventListener('click',e=>{
      if(e.target.tagName==='BUTTON')track.scrollBy({left:(e.target===arrows.firstElementChild?-1:1)*track.clientWidth*.75});
    });
  }
  strip.firstElementChild.textContent=label;
  const buttons=spec.map(buttonMarkup).join('');
  if (strip.dataset.options!==buttons) {
    const track=strip.querySelector('.lj-category-query');
    track.innerHTML=buttons;track.scrollLeft=0;strip.dataset.options=buttons;
  }
  updateCategoryOverflow(strip);
}
