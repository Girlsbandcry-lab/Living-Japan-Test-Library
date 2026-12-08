// Shared PC hover-dwell (~320ms) + Mobile scroll-safe long-press (~380ms, cancel >8px move) & '?' tap tooltip
export function renderTipLabelHtml(esc, label, tip) {
  const safeEsc = typeof esc === 'function' ? esc : s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  if (!tip) return safeEsc(label);
  return (
    `<span class="lj-tip-host" data-lj-tip="${safeEsc(tip)}">` +
      `<span class="lj-tip-text">${safeEsc(label)}</span>` +
      `<i class="lj-tip-dot" role="button" tabindex="0" data-lj-tip-dot="true" aria-label="${safeEsc(label)}说明">?</i>` +
    `</span>`
  );
}

export function mountSmartTooltips(doc, { container = null, hoverDelayMs = 320, longPressMs = 380, moveCancelPx = 8 } = {}) {
  const rootDoc = doc?.ownerDocument || doc;
  const mountHost = container || rootDoc?.body;
  if (!rootDoc || !mountHost) return { destroy() {} };
  const win = rootDoc.defaultView || globalThis;
  let pop = mountHost.querySelector(':scope > .lj-smart-tooltip-pop');
  if (!pop) {
    pop = rootDoc.createElement('div');
    pop.className = 'lj-smart-tooltip-pop';
    pop.setAttribute('role', 'tooltip');
    pop.hidden = true;
    mountHost.appendChild(pop);
  }

  let hoverTimer = null;
  let pressTimer = null;
  let activeHost = null;
  let pinnedByTap = false;
  let pressStart = null;
  let suppressNextClick = false;

  function clearTimers() {
    if (hoverTimer) { win.clearTimeout(hoverTimer); hoverTimer = null; }
    if (pressTimer) { win.clearTimeout(pressTimer); pressTimer = null; }
  }

  function hide() {
    clearTimers();
    activeHost = null;
    pinnedByTap = false;
    if (pop) pop.hidden = true;
  }

  function showFor(host, { pinned = false } = {}) {
    const text = host?.getAttribute?.('data-lj-tip');
    if (!text || !pop) return;
    activeHost = host;
    pinnedByTap = pinned;
    pop.textContent = text;
    pop.hidden = false;

    const vw = win.innerWidth || rootDoc.documentElement?.clientWidth || 800;
    const vh = win.innerHeight || rootDoc.documentElement?.clientHeight || 600;
    const rect = host.getBoundingClientRect();
    const maxW = Math.min(340, Math.max(200, vw - 20));
    pop.style.maxWidth = `${maxW}px`;

    const pw = pop.offsetWidth || Math.min(280, maxW);
    const ph = pop.offsetHeight || 64;
    let left = Math.round(rect.left);
    if (left + pw > vw - 10) left = Math.max(10, vw - pw - 10);
    if (left < 10) left = 10;

    let top = Math.round(rect.bottom + 7);
    if (top + ph > vh - 10 && rect.top - ph - 7 >= 8) {
      top = Math.round(rect.top - ph - 7);
    } else if (top + ph > vh - 10) {
      top = Math.max(8, vh - ph - 10);
    }
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }

  function onPointerOver(ev) {
    if (ev.pointerType && ev.pointerType !== 'mouse') return;
    const host = ev.target?.closest?.('[data-lj-tip]');
    if (!host) return;
    if (activeHost === host && !pop.hidden) return;
    if (pinnedByTap) return;
    if (hoverTimer) win.clearTimeout(hoverTimer);
    hoverTimer = win.setTimeout(() => {
      hoverTimer = null;
      showFor(host, { pinned: false });
    }, hoverDelayMs);
  }

  function onPointerOut(ev) {
    if (ev.pointerType && ev.pointerType !== 'mouse') return;
    const host = ev.target?.closest?.('[data-lj-tip]');
    if (!host) return;
    if (ev.relatedTarget && host.contains(ev.relatedTarget)) return;
    if (hoverTimer) { win.clearTimeout(hoverTimer); hoverTimer = null; }
    if (!pinnedByTap && activeHost === host) hide();
  }

  function onPointerDown(ev) {
    const dot = ev.target?.closest?.('[data-lj-tip-dot]');
    const host = ev.target?.closest?.('[data-lj-tip]');
    if (!host && !pop.contains(ev.target)) {
      if (!pop.hidden) hide();
      return;
    }
    if (dot || (ev.pointerType && ev.pointerType !== 'mouse' && host)) {
      if (!dot && host) {
        pressStart = { x: ev.clientX, y: ev.clientY, host };
        if (pressTimer) win.clearTimeout(pressTimer);
        pressTimer = win.setTimeout(() => {
          pressTimer = null;
          if (pressStart?.host === host) {
            suppressNextClick = true;
            showFor(host, { pinned: true });
          }
        }, longPressMs);
      }
    }
  }

  function onPointerMove(ev) {
    if (!pressStart || !pressTimer) return;
    const dx = Math.abs(ev.clientX - pressStart.x);
    const dy = Math.abs(ev.clientY - pressStart.y);
    if (dx > moveCancelPx || dy > moveCancelPx) {
      win.clearTimeout(pressTimer);
      pressTimer = null;
      pressStart = null;
    }
  }

  function onPointerEnd() {
    if (pressTimer) { win.clearTimeout(pressTimer); pressTimer = null; }
    pressStart = null;
  }

  function onClick(ev) {
    if (suppressNextClick) {
      suppressNextClick = false;
      ev.preventDefault();
      ev.stopPropagation();
      return;
    }
    const dot = ev.target?.closest?.('[data-lj-tip-dot]');
    if (!dot) return;
    ev.preventDefault();
    ev.stopPropagation();
    const host = dot.closest('[data-lj-tip]');
    if (!host) return;
    if (!pop.hidden && activeHost === host && pinnedByTap) hide();
    else showFor(host, { pinned: true });
  }

  function onKeyDown(ev) {
    if (ev.key === 'Escape' && !pop.hidden) {
      hide();
      return;
    }
    if ((ev.key === 'Enter' || ev.key === ' ') && ev.target?.matches?.('[data-lj-tip-dot]')) {
      ev.preventDefault();
      ev.stopPropagation();
      const host = ev.target.closest('[data-lj-tip]');
      if (!pop.hidden && activeHost === host) hide();
      else showFor(host, { pinned: true });
    }
  }

  function onScroll(ev) {
    if (!pop.hidden && !pop.contains(ev?.target)) hide();
  }

  doc.addEventListener('pointerover', onPointerOver);
  doc.addEventListener('pointerout', onPointerOut);
  doc.addEventListener('pointerdown', onPointerDown, true);
  doc.addEventListener('pointermove', onPointerMove, { passive: true });
  doc.addEventListener('pointerup', onPointerEnd, { passive: true });
  doc.addEventListener('pointercancel', onPointerEnd, { passive: true });
  doc.addEventListener('scroll', onScroll, { capture: true, passive: true });
  doc.addEventListener('click', onClick, true);
  doc.addEventListener('keydown', onKeyDown);

  return {
    hide,
    destroy() {
      hide();
      doc.removeEventListener('pointerover', onPointerOver);
      doc.removeEventListener('pointerout', onPointerOut);
      doc.removeEventListener('pointerdown', onPointerDown, true);
      doc.removeEventListener('pointermove', onPointerMove);
      doc.removeEventListener('pointerup', onPointerEnd);
      doc.removeEventListener('pointercancel', onPointerEnd);
      doc.removeEventListener('scroll', onScroll, true);
      doc.removeEventListener('click', onClick, true);
      doc.removeEventListener('keydown', onKeyDown);
      pop?.remove();
    },
  };
}
