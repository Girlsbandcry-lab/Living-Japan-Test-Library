// LJ-PILOT-CUE · 受影响处一次，下一步两次，完成留在原位。
const cues=new WeakMap(),receipts=new WeakMap();
export function stopCue(el){
  cues.get(el)?.cancel();
  cues.delete(el);
}
function animate(el,steps,ms,count=1){
  if(!el?.animate || el.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  stopCue(el);
  const animation=el.animate(steps,{duration:ms,easing:'ease-out',iterations:count});
  cues.set(el,animation);
  animation.onfinish=()=>{if(cues.get(el)===animation)cues.delete(el);};
}
export function showChange(el){
  animate(el,[{boxShadow:'inset 0 0 0 999px rgb(68 148 221 / .21)'},{boxShadow:'inset 0 0 0 999px rgb(68 148 221 / 0)'}],950);
}
export function pointNext(el){
  if(!el || el.disabled || el.hidden)return;
  const scale=el.clientWidth>190?'1.012':'1.055';
  animate(el,[{scale:'1',boxShadow:'0 0 0 0 rgb(42 126 216 / .55)'},{scale,offset:.30},{scale:'1',offset:.64},{scale:'1',boxShadow:'0 0 0 8px rgb(42 126 216 / 0)'}],610,2);
}
function clearReceipt(button){
  receipts.get(button)?.();
}
export function saveLabel(button,text,dirty) {
  if(dirty)clearReceipt(button);
  if(!receipts.has(button) && button.textContent!==text)button.textContent=text;
}
export function writerActions(button,back,dirty,ready=true,returnLabel='返回') {
  if(!button || !back)return;
  if(dirty)clearReceipt(button);
  const changed=dirty && ready;
  const before=button.dataset.ready;
  if(before==null){
    const prior=button.ownerDocument.querySelector('#ljRuntimeStatus.lj-save-receipt');
    if(prior)prior.hidden=true;
  }
  button.dataset.ready=String(changed);
  button.classList.toggle('is-dirty-ready',dirty);
  const word=dirty?'取消':returnLabel;
  if(back.textContent!==word){
    stopCue(back);
    back.textContent=word;
  }
  back.title=dirty?'先确认是否放弃这份草稿':'返回原处';
  if(before==='false' && changed)pointNext(button);
}
export function acknowledge(button,words='已完成'){
  if(!button?.isConnected)return;
  clearReceipt(button);
  const before=button.getAttribute('style'),nodes=[...button.childNodes];
  const label=button.ownerDocument.createTextNode('✓ '+words);
  const width=button.getBoundingClientRect().width;
  if(!width)return;
  const style=button.style;
  for(const [k,v] of Object.entries({'inline-size':width+'px','min-inline-size':width+'px','box-sizing':'border-box','background':'#17674f','color':'#fff','border-color':'#17674f','padding-inline':'1px','white-space':'nowrap','font-size':Math.max(12,Math.min(14,(width-5)/(words.length+1.3)))+'px'}))style.setProperty(k,v,'important');
  button.replaceChildren(label);
  animate(button,[{scale:'.97'},{scale:'1.035',offset:.45},{scale:'1'}],270);
  const finish=()=>{
    if (receipts.get(button)!==finish) return;
    clearTimeout(timer);
    if(label.parentNode===button)button.replaceChildren(...nodes);
    if(before==null)button.removeAttribute('style');else button.setAttribute('style',before);
    receipts.delete(button);
  };
  const timer=setTimeout(()=>{
    finish();
    const back=button.closest('footer')?.querySelector('[data-me-discard],[data-place-edit="cancel"],[data-ex-cancel]');
    if(back?.isConnected && ['返回','关闭'].includes(back.textContent))pointNext(back);
  },1250);
  receipts.set(button,finish);
}
