import {availableFramePresets, framePresetBlocks, frameSlotLabel, normalizePresetFrame, orderFrameBlocks} from '../src/sub-api-preset-frame.js';

const escape = value => String(value ?? '').replace(/[&<>"']/gu, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));

export function frameEditorHtml(frame) {
  const current = normalizePresetFrame(frame);
  return `<div class="lj-frame-config">
    <label class="lj-api-check"><input type="checkbox" data-frame-enable ${current.mode !== 'off' ? 'checked' : ''}>套用酒馆聊天预设外框</label>
    ${current.mode === 'off' ? '' : `<div class="lj-frame-mode">
      <select data-frame-mode aria-label="套用方式"><option value="selected" ${current.mode === 'selected' ? 'selected' : ''}>精选一份（挑块组装）</option><option value="live" ${current.mode === 'live' ? 'selected' : ''}>跟酒馆实时走</option></select>
      ${current.mode === 'selected' ? `<button type="button" class="lj-api-mini-btn" data-settings-action="subapi-pick-frame">挑块 / 编辑保留块</button><span>${escape(current.name)}</span>` : ''}
      <label>制作台聊天历史 <input type="number" min="0" step="1" data-frame-depth value="${current.historyDepth || 0}" aria-label="制作台读取最近几条酒馆聊天"> 条，0 为全部</label>
    </div><small>${current.mode === 'live' ? '每次使用酒馆当前预设已启用的块。' : '固定用所选预设的勾选块。'}预设越长，模型越容易分心。</small>`}
  </div>`;
}

export function pickFrameBlocks(doc, context, frame) {
  const saved = normalizePresetFrame(frame);
  const inventory = availableFramePresets(context);
  const dialog = doc.createElement('dialog');
  dialog.className = 'lj-frame-dialog';
  dialog.setAttribute('aria-label', '挑块组装酒馆预设');
  dialog.innerHTML = `<header><strong>挑块组装酒馆预设</strong><button type="button" data-close aria-label="关闭">×</button></header>
    <div class="lj-frame-source"><label>聊天预设 <select data-source aria-label="聊天预设"></select></label>
      <small>拖动把手或使用上下按钮调整顺序。任务材料只填入一次。</small></div>
    <ol class="lj-frame-rows"></ol><footer><output aria-live="polite"></output><div><button type="button" data-reset>重置默认</button><button type="button" data-close>取消</button><button type="button" data-save>保存并使用</button></div></footer>`;
  const source = dialog.querySelector('[data-source]');
  source.innerHTML = inventory.names.map(name => `<option>${escape(name)}</option>`).join('');
  source.value = inventory.names.includes(saved.name) ? saved.name : inventory.names.includes(inventory.active) ? inventory.active : inventory.names[0] || '';
  const list = dialog.querySelector('ol');
  const output = dialog.querySelector('output');
  let blocks = [], selected = new Set(), dragId = null, result = null;
  function reset(useSaved) {
    const defaults = framePresetBlocks(context, source.value);
    const useConfig = useSaved && source.value === saved.name;
    blocks = orderFrameBlocks(defaults, useConfig ? saved.order : []);
    selected = new Set(useConfig ? saved.selected : defaults.filter(b => b.enabled).map(b => b.id));
    draw();
  }
  function summarize() {
    const chosen = blocks.filter(b => selected.has(b.id));
    const slots = chosen.filter(b => b.slot).length;
    for (const chip of list.querySelectorAll('[data-slot-label]')) {
      chip.textContent = '插槽 · ' + frameSlotLabel(blocks[Number(chip.closest('li').dataset.row)].id);
    }
    output.textContent = `保留 ${chosen.length - slots} 块 + ${slots} 插槽 · 约 ${chosen.reduce((sum,b) => sum + (b.slot ? 0 : b.content.length),0)} 字`;
  }
  function draw(focusIndex = -1, which) {
    list.innerHTML = blocks.map((b,index) => `<li data-row="${index}">
      <span class="lj-frame-handle" draggable="true" title="拖动调整顺序">⠿</span>
      <label><input type="checkbox" ${selected.has(b.id) ? 'checked' : ''}><span>${escape(b.label)}</span></label>
      <small>${b.slot ? '<span data-slot-label>插槽</span>' : '指令'}${b.enabled ? '' : ' · 预设已停用'} · ${b.content.length} 字</small>
      <div><button type="button" data-move="-1" aria-label="上移 ${escape(b.label)}" ${index ? '' : 'disabled'}>↑</button><button type="button" data-move="1" aria-label="下移 ${escape(b.label)}" ${index === blocks.length - 1 ? 'disabled' : ''}>↓</button></div></li>`).join('');
    if (!blocks.length) list.textContent = source.value ? '此预设没有可选的提示块。' : '酒馆中尚无可读的聊天补全预设。';
    dialog.querySelector('[data-save]').disabled = !blocks.length;
    summarize();
    if (focusIndex >= 0) {
      const row = list.children[focusIndex];
      (row.querySelector(`[data-move="${which}"]:not(:disabled)`) || row.querySelector('input')).focus();
    }
  }
  function move(from,to,which) {
    if (to < 0 || to >= blocks.length || from === to) return;
    blocks.splice(to,0,blocks.splice(from,1)[0]);
    draw(to,which);
  }
  source.addEventListener('change', () => reset(true));
  list.addEventListener('change', event => {
    const row = event.target.closest('[data-row]');
    if (!row) return;
    const id = blocks[Number(row.dataset.row)].id;
    if (event.target.checked) selected.add(id); else selected.delete(id);
    summarize();
  });
  list.addEventListener('dragstart', event => {
    const row = event.target.closest('[data-row]');
    if (!row || !event.target.closest('[draggable]')) return;
    dragId = Number(row.dataset.row);
    event.dataTransfer.setData('text/plain', String(dragId));
    event.dataTransfer.effectAllowed = 'move';
  });
  list.addEventListener('dragover', event => { if (dragId !== null) event.preventDefault(); });
  list.addEventListener('drop', event => {
    const row = event.target.closest('[data-row]');
    if (dragId === null || !row) return;
    event.preventDefault(); move(dragId,Number(row.dataset.row)); dragId = null;
  });
  list.addEventListener('dragend', () => { dragId = null; });
  dialog.addEventListener('click', event => {
    if (event.target.closest('[data-close]')) return dialog.close();
    if (event.target === dialog) {
      const r = dialog.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
      return;
    }
    const arrow = event.target.closest('[data-move]');
    if (arrow) {
      const index = Number(arrow.closest('li').dataset.row);
      return move(index,index + Number(arrow.dataset.move),arrow.dataset.move);
    }
    if (event.target.closest('[data-reset]')) return reset(false);
    if (event.target.closest('[data-save]')) {
    result = { ...saved, mode:'selected', name:source.value, order:blocks.map(b => b.id), selected:blocks.filter(b => selected.has(b.id)).map(b => b.id) };
      dialog.close();
    }
  });
  reset(true);
  doc.body.append(dialog);
  const closed = new Promise(resolve => dialog.addEventListener('close', () => { dialog.remove(); resolve(result); }, {once:true}));
  dialog.showModal();
  return closed;
}
