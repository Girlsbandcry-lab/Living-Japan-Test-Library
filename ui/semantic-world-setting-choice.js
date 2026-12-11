import {listInventoryWorldbookNames, resolveCharacterPrimaryWorldbookName, worldbookPickerEntries} from '../src/cast-character-reader.js';
import {esc} from './dom.js';

export function pickSemanticWorldSetting(doc, ctx, saved) {
  const dialog = doc.createElement('dialog');
  dialog.className = 'lj-frame-dialog lj-world-setting-dialog';
  dialog.setAttribute('aria-label', '选择一条核心世界观');
  dialog.innerHTML = '<header><strong>核心世界观 · 选一条</strong><button type="button" data-close aria-label="关闭">×</button></header>' +
    '<div class="lj-frame-source"><label>世界书<select data-book></select></label>' +
    '<label data-filter hidden>筛选<input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" type="search" placeholder="条目名或触发词"></label>' +
    '<label>总纲条目<select data-entry></select></label></div>' +
    '<footer><button type="button" data-none>不附带总纲</button><div><button type="button" data-close>取消</button>' +
    '<button type="button" data-save disabled>使用这条</button></div></footer>';
  const book = dialog.querySelector('[data-book]'), entry = dialog.querySelector('[data-entry]');
  const filter = dialog.querySelector('[data-filter]'), query = filter.querySelector('input'), save = dialog.querySelector('[data-save]');
  const primary = resolveCharacterPrimaryWorldbookName(ctx.characters?.[ctx.characterId]);
  const groupBook = ctx.groupId != null && ctx.groupId !== '' ? ctx.chatMetadata?.world_info : '';
  const names = [...new Set([saved?.bookName, groupBook, primary, ...listInventoryWorldbookNames(ctx)].filter(Boolean))];
  book.innerHTML = names.map(name => '<option>' + esc(name) + '</option>').join('') || '<option value="">暂无可用世界书</option>';
  let rows = [], result, version = 0;
  function draw(preselect = '') {
    const q = query.value.trim().toLowerCase();
    const visible = rows.filter(row => !q || [row.title, ...row.keys].join(' ').toLowerCase().includes(q));
    entry.innerHTML = '<option value="">' + (visible.length ? '请选择条目' : '没有可选条目') + '</option>' +
      visible.map(row => '<option value="' + esc(row.entryKey) + '">' + esc(row.title) + ' · #' + esc(row.uid) + '</option>').join('');
    entry.value = preselect;
    save.disabled = !entry.value;
  }
  async function readBook() {
    const serial = ++version, name = book.value;
    query.value = ''; filter.hidden = true; save.disabled = true; entry.disabled = true;
    entry.innerHTML = '<option>正在读取…</option>';
    let loaded;
    try { loaded = name && await ctx.loadWorldInfo?.(name); } catch { /* A missing book remains removable. */ }
    if (serial !== version) return;
    rows = worldbookPickerEntries(name, loaded).filter(row => row.content.trim());
    filter.hidden = rows.length < 20;
    entry.disabled = !rows.length;
    draw(saved && saved.bookName === name ? name + '::' + saved.uid : '');
  }
  book.addEventListener('change', readBook);
  query.addEventListener('input', () => draw(entry.value));
  entry.addEventListener('change', () => { save.disabled = !entry.value; });
  dialog.addEventListener('click', event => {
    if (event.target.closest('[data-close]')) dialog.close();
    else if (event.target.closest('[data-none]')) { result = null; dialog.close(); }
    else if (event.target.closest('[data-save]')) {
      result = rows.find(row => row.entryKey === entry.value);
      if (result) dialog.close();
    }
  });
  doc.body.append(dialog);
  const closed = new Promise(resolve => dialog.addEventListener('close', () => {
    version++; dialog.remove(); resolve(result);
  }, {once:true}));
  dialog.showModal();
  void readBook();
  return closed;
}
