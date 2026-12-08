const pad = 6;
const gap = 4;
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const px = n => Math.round(n) + 'px';

export function visibleCastView(win) {
  const v = win.visualViewport;
  const left = v?.offsetLeft || 0, top = v?.offsetTop || 0;
  const width = v?.width || win.innerWidth, height = v?.height || win.innerHeight;
  return { left, top, width, height, right: left + width, bottom: top + height };
}

export function crowdedCastSide(view, panel, side, bird) {
  if (!panel?.width || !panel.height) return false;
  const leftSide = side === 'left' || (side !== 'right' && bird.left + bird.width / 2 < view.left + view.width / 2);
  return (leftSide ? panel.left - view.left : view.right - panel.right) < 280;
}

function place(el, left, top) {
  el.style.left = px(left);
  el.style.top = px(top);
}

// LJ59A-BIRD-ANCHOR: all paper surfaces fit around the saved bird, never moving the anchor.
export function positionCastPaper({ win, bird, side, closed, roster, drawer, closing }) {
  const v = visibleCastView(win);
  if (closed) {
    const w = closed.offsetWidth, h = closed.offsetHeight;
    const horizontal = side === 'top' || side === 'bottom';
    const left = horizontal
      ? (bird.right + gap + w <= v.right - pad ? bird.right + gap : bird.left - gap - w)
      : (side === 'left' ? v.left + 2 : v.right - w - 2);
    const top = horizontal ? (side === 'top' ? v.top + 2 : v.bottom - h - 2)
      : (bird.bottom + gap + h <= v.bottom - pad ? bird.bottom + gap : bird.top - gap - h);
    place(closed, clamp(left, v.left + 2, v.right - w - 2), clamp(top, v.top + 2, v.bottom - h - 2));
    return;
  }
  if (!roster || closing) return;
  const below = v.bottom - pad - bird.bottom - gap, above = bird.top - v.top - pad - gap;
  const downward = side === 'top' || (side !== 'bottom' && below >= above);
  const room = Math.max(1, downward ? below : above);
  const inline = v.width < 660;
  roster.style.setProperty('--ljc-paper-room', px(room));
  const rw = roster.offsetWidth, rh = roster.offsetHeight;
  const left = clamp(side === 'left' ? bird.left : side === 'right' ? bird.right - rw : bird.left + (bird.width - rw) / 2,
    v.left + pad, v.right - rw - pad);
  const top = clamp(downward ? bird.bottom + gap : bird.top - gap - rh, v.top + pad, v.bottom - rh - pad);
  place(roster, left, top);
  roster.inert = Boolean(drawer && inline);
  roster.toggleAttribute('data-replaced', roster.inert);
  if (!drawer) return;
  drawer.toggleAttribute('data-inline', inline);
  drawer.style.setProperty('--ljc-drawer-room', px(inline ? room : v.height - 2 * pad));
  if (inline) {
    drawer.style.width = px(rw);
    drawer.style.setProperty('--ljc-drawer-room', px(downward ? room : rh));
    place(drawer, left, top);
    return;
  }
  drawer.style.width = '';
  const dw = drawer.offsetWidth, dh = drawer.offsetHeight;
  const placeLeft = left - dw - 8, placeRight = left + rw + 8;
  const preferLeft = side === 'right' || (side !== 'left' && left + rw / 2 > v.left + v.width / 2);
  const fitsLeft = placeLeft >= v.left + pad, fitsRight = placeRight + dw <= v.right - pad;
  const chosen = fitsLeft && (preferLeft || !fitsRight) ? placeLeft : placeRight;
  place(drawer, clamp(chosen, v.left + pad, v.right - dw - pad), clamp(downward ? top : top + rh - dh, v.top + pad, v.bottom - dh - pad));
}

export function watchCastPanel(win, onChange) {
  let panel = null, raf = null;
  function queue() {
    if (raf !== null) return;
    raf = win.requestAnimationFrame(() => { raf = null; onChange(); });
  }
  const observer = typeof win.MutationObserver === 'function' ? new win.MutationObserver(queue) : null;
  return {
    track(node) {
      if (node === panel) return;
      observer?.disconnect();
      panel = node;
      if (panel) observer?.observe(panel, {attributes: true, attributeFilter: ['style','hidden','data-layout']});
    },
    destroy() {
      observer?.disconnect();
      if (raf !== null) win.cancelAnimationFrame(raf);
    },
  };
}
