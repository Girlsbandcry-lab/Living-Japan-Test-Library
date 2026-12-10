// LJ-MAP-INTRO-HOVER: read the clipped introduction beside the mouse without taking over the row.
export function clippedMapIntroText(source, type) {
  const intro = source.querySelector('.lj-map-row-secondary') || source;
  const singleLine = intro.ownerDocument.defaultView.getComputedStyle(intro).whiteSpace === 'nowrap';
  const clippedHeight = !singleLine && intro.scrollHeight > intro.clientHeight + 1;
  if (intro.scrollWidth <= intro.clientWidth && !clippedHeight) return '';
  return [type, intro.textContent.trim()].filter(Boolean).join(' · ');
}

export function mountMapIntroHover(doc, focusCategory, signal) {
  const view = doc.defaultView, selector = '[data-map-intro-type], .lj-selected-summary';
  let source = null, originalTitle = null, timer, bubble, x, y;

  const labelForSource = () => clippedMapIntroText(source, source.dataset.mapIntroType ?? focusCategory());

  let frame = 0;
  function dismiss() {
    view.cancelAnimationFrame(frame); frame = 0;
    view.clearTimeout(timer);
    observer.disconnect();
    bubble?.remove();
    if (source) {
      if (originalTitle === null) source.removeAttribute('title');
      else source.title = originalTitle;
    }
    source = bubble = null;
  }

  function position() {
    const gap = 14, margin = 4;
    const width = bubble.offsetWidth, height = bubble.offsetHeight;
    const available = view.innerWidth - width - 2 * margin;
    let left = x + gap;
    if (left > margin + available) {
      left = x - gap - width;
      if (left < margin) left = margin + available * x / view.innerWidth;
    }
    const top = y + gap + height <= view.innerHeight - margin ? y + gap : y - gap - height;
    bubble.style.left = Math.max(margin,left) + 'px';
    bubble.style.top = Math.max(margin,top) + 'px';
  }

  function show() {
    if (view.frameElement?.hidden || !source || !source.contains(doc.elementFromPoint(x,y))) return dismiss();
    const label = labelForSource();
    if (!label) return dismiss();
    if (!bubble) {
      bubble = doc.createElement('div');
      bubble.className = 'lj-map-intro-tip';
      bubble.setAttribute('role','tooltip');
      doc.body.append(bubble);
      observer.observe(source,{subtree:true,childList:true,characterData:true});
      for (let parent = source.parentElement; parent; parent = parent.parentElement) observer.observe(parent,{childList:true});
      if (view.frameElement) observer.observe(view.frameElement,{attributes:true,attributeFilter:['hidden']});
    }
    if (bubble.textContent !== label) bubble.textContent = label;
    position();
  }

  const observer = new view.MutationObserver(() => {
    if (!frame) frame = view.requestAnimationFrame(() => { frame = 0; show(); });
  });
  doc.addEventListener('pointerover', event => {
    if (event.pointerType !== 'mouse' || event.buttons) return;
    const next = event.target.closest?.(selector);
    if (!next || next === source) return;
    dismiss();
    source = next;
    originalTitle = source.getAttribute('title');
    if (!labelForSource()) { source = null; return; }
    source.title = ''; // Suppress the parent button's native name tooltip while reading its introduction.
    x = event.clientX;
    y = event.clientY;
    timer = view.setTimeout(show,550);
  },{signal});
  doc.addEventListener('pointermove',event => {
    if (!source || event.pointerType !== 'mouse') return;
    x = event.clientX;
    y = event.clientY;
    if (bubble) position();
  },{signal});
  doc.addEventListener('pointerout',event => {
    if (source && !source.contains(event.relatedTarget)) dismiss();
  },{signal});
  for (const type of ['pointerdown','pointercancel','scroll']) doc.addEventListener(type,dismiss,{capture:true,signal});
  doc.addEventListener('keydown',event => { if (event.key === 'Escape') dismiss(); },{signal});
  view.addEventListener('blur',dismiss,{signal});
  view.addEventListener('resize',dismiss,{signal});
  signal.addEventListener('abort',dismiss,{once:true});
  return dismiss;
}
