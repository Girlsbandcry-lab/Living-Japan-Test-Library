// LJ-PAPER-HEIGHTS · 草稿随表单重绘，退出后不把切片高度写进个人偏好。
const owners = new WeakMap(), sessions = new WeakMap();
export function bindHeightSession(host, token) {
  owners.set(host, token);
}
function heightSession(field, slot) {
  const slice = field.closest('[data-height-slice]')?.dataset.heightSlice;
  const root = field.closest('.lj-place-editor,.lj-material-editor,[data-realm-editor],[data-lj-exclusive-modal],.lj-settings-live');
  if (!root || root.matches('.lj-settings-live') && !field.dataset.wrapperField) return;
  const embedded = root.hasAttribute('data-lj-exclusive-draft');
  const owner = embedded ? root.parentElement.querySelector('.lj-place-editor') : root;
  const token = owners.get(owner) || root;
  if (!sessions.has(token)) sessions.set(token, new Map());
  return { sizes:sessions.get(token), key:slot+'|'+(slice ?? field.dataset.placeBody ?? ''),
    persistent:root.hasAttribute('data-lj-exclusive-modal') && !embedded };
}

function fieldSlot(field) {
  if (field.readOnly || field.disabled) return '';
  if (field.dataset.wrapperField) return 'wrapper:'+field.dataset.wrapperField;
  if (field.hasAttribute('data-ex-body')) return 'exclusiveBody';
  if (field.hasAttribute('data-ex-kw')) return 'exclusiveKw';
  if (field.hasAttribute('data-place-body')) return 'placeBody';
  if (field.dataset.placeField === 'summary') return 'placeSummary';
  if (field.dataset.placeField) return 'place:'+field.dataset.placeField;
  if (field.matches('.lj-reader-main .text-editor')) return 'readerBody';
  if (field.name) return (field.closest('.lj-condition-dialog') ? 'condition:' : 'field:')+field.name;
  return field.id ? 'field:'+field.id : '';
}

export function mountTextareaHeights(doc, store, initialPreferences, notify) {
  const win = doc.defaultView;
  const heights = {...initialPreferences?.textareaHeights};
  const fields = doc.getElementsByTagName('textarea');
  const restored = new WeakSet();
  let drag;
  function apply(field, height) {
    const minimum = Math.max(34, parseFloat(win.getComputedStyle(field).minHeight) || 0);
    const maximum = Math.max(minimum, Math.floor(win.innerHeight * 0.62));
    field.style.height = Math.max(minimum, Math.min(height,maximum))+'px';
    field.classList.add('lj-textarea-sized');
  }
  function restore(force=false, candidates=fields) {
    for (const field of candidates) {
      if (!force && restored.has(field)) continue;
      const slot = fieldSlot(field);
      if (!slot) continue;
      const session = heightSession(field,slot);
      const height = session?.sizes.get(session.key) ?? (!session || session.persistent ? heights[slot] : undefined);
      if (Number.isFinite(height) && height > 0) apply(field,height);
      restored.add(field);
    }
  }
  function start(event) {
    const field = event.target;
    if (event.button !== 0 || field.tagName !== 'TEXTAREA') return;
    const slot = fieldSlot(field);
    if (!slot || !field.offsetHeight) return;
    const rect = field.getBoundingClientRect();
    const corner = 16 * rect.width / field.offsetWidth;
    if (rect.right - event.clientX > corner || rect.bottom - event.clientY > corner) return;
    drag = {field, slot, height:field.offsetHeight, pointer:event.pointerId};
    if (!field.classList.contains('lj-textarea-sized') && Number(win.getComputedStyle(field).flexGrow) > 0) {
      drag.previousStyle = field.style.height;
      field.style.height = drag.height+'px';
      field.classList.add('lj-textarea-sized');
    }
  }
  function cancel() {
    if (drag?.previousStyle !== undefined) {
      drag.field.style.height = drag.previousStyle;
      drag.field.classList.remove('lj-textarea-sized');
    }
    drag = null;
  }
  async function finish(event) {
    if (!drag || drag.pointer !== event.pointerId) return;
    const {field, slot, height} = drag;
    const next = field.offsetHeight;
    if (!next || Math.abs(next-height) < 6) { cancel(); return; }
    drag = null;
    apply(field,next);
    const retained = Math.round(parseFloat(field.style.height));
    const session = heightSession(field,slot);
    if (session) {
      session.sizes.set(session.key, retained);
      if (!session.persistent) return;
    }
    heights[slot] = retained;
    try {
      await store.update(state => {
        const preferences = state.livingJapanUIPreferences ||= {};
        (preferences.textareaHeights ||= {})[slot] = retained;
      }, {changed:'textareaHeights'});
    } catch (error) { notify?.('输入框高度未能保存：'+error.message,'error'); }
  }
  let resizeFrame = 0, lastHeight = 0;
  const resize = () => {
    if (drag) return;
    const viewport = win.innerHeight;
    if (resizeFrame && lastHeight === viewport) return;
    if (resizeFrame) win.cancelAnimationFrame(resizeFrame);
    lastHeight = viewport;
    restore(true);
    resizeFrame = win.requestAnimationFrame(() => { resizeFrame = 0; });
  };
  const observer = new win.MutationObserver(records => {
    const added = new Set();
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType !== 1) continue;
      if (node.tagName === 'TEXTAREA') added.add(node);
      else for (const field of node.getElementsByTagName('textarea')) added.add(field);
    }
    restore(false, added);
  });
  observer.observe(doc.body,{childList:true, subtree:true});
  restore();
  doc.addEventListener('pointerdown',start,true);
  win.addEventListener('pointerup',finish,true);
  win.addEventListener('pointercancel',cancel,true);
  win.addEventListener('resize',resize);
  return () => {
    cancel();
    win.cancelAnimationFrame(resizeFrame);
    observer.disconnect();
    doc.removeEventListener('pointerdown',start,true);
    win.removeEventListener('pointerup',finish,true);
    win.removeEventListener('pointercancel',cancel,true);
    win.removeEventListener('resize',resize);
  };
}
