import {esc} from './dom.js';

// LJ-2.2-CARD-SETUP: automatic and manual setup use the same host-level dialog.
export function showCharacterBookWizard({document, setup, theme, onConfirm, onUnselectLegacy, signal}) {
  if (signal?.aborted) return Promise.resolve(null);
  const dialog = document.createElement('dialog');
  dialog.className = 'lj-character-book-wizard';
  dialog.setAttribute('aria-labelledby', 'lj-character-book-question');
  const night = theme === 'night' || (theme !== 'day' && document.defaultView?.matchMedia?.('(prefers-color-scheme: dark)').matches);
  dialog.dataset.theme = night ? 'night' : 'day';
  const members = setup.members || [];
  const chooseMember = setup.groupId != null && setup.groupId !== '' && (setup.cardId == null || setup.cardId === '');
  let card = chooseMember ? null : setup;
  let calendar = '', format = '', bindBookName = '';
  let legacyBooks = [...(setup.legacyGlobalBooks || [])];
  let busy = false, notice = '';

  return new Promise(resolve => {
    function finish(result) {
      signal?.removeEventListener('abort', abort);
      if (dialog.open) dialog.close();
      dialog.remove();
      resolve(result);
    }
    const abort = () => finish(null);
    const option = (value, label, selected) =>
      `<option value="${esc(value)}"${selected ? ' selected' : ''}>${esc(label)}</option>`;
    function render() {
      const targetBook = card?.bookName || bindBookName;
      const canContinue = setup.canWrite && card && targetBook;
      const member = !calendar && chooseMember ? `<label>群聊中的角色<select name="member">
        ${option('', '请选择角色', !card)}${members.map(m => option(m.cardId, m.cardName, card === m)).join('')}</select></label>` : '';
      const book = !calendar && card && !card.bookName
        ? (setup.books?.length ? `<label>${esc(card.cardName)}还没有主世界书，选择要绑定的主世界书<select name="book">
          ${option('', '请选择已有世界书', !bindBookName)}${setup.books.map(name => option(name, name, name === bindBookName)).join('')}</select></label>`
          : '<p>请先在酒馆为这张卡绑定主世界书，再打开此窗口。</p>') : '';
      const target = card && targetBook && (card.bookName || calendar)
        ? `<p class="lj-cbw-target">${esc(card.cardName)} · 《${esc(targetBook)}》</p>` : '';
      const legacy = !calendar && legacyBooks.length ? `<div class="lj-cbw-legacy">
        <p>旧配套书《${legacyBooks.map(esc).join('》《')}》仍在全局启用，可能重复注入。</p>
        <button type="button" data-cbw-action="unselect">取消全局勾选</button></div>` : '';
      const choices = calendar ? [['minimal','极简版'],['epigraph','章节题记彩蛋版']] : [['modern','现代（公历）'],['stage','架空（自由历法）']];
      const question = calendar ? '时间地点栏用极简版，还是带章节题记彩蛋版？' : '这张卡是现代（公历）还是架空（自由历法）？';
      dialog.innerHTML = `<h2 id="lj-character-book-question" tabindex="-1">${question}</h2>
        ${member}${book}${target}${!setup.canWrite ? '<p>当前无法写入角色世界书。</p>' : ''}
        <div class="lj-cbw-choices">${choices.map(([value,label]) =>
          `<button type="button" data-cbw-choice="${value}"${calendar ? ' aria-pressed="' + (format === value) + '"' : ''}${canContinue ? '' : ' disabled'}>${label}</button>`).join('')}</div>
        ${legacy}<p class="lj-cbw-status" role="status">${esc(notice)}</p>
        <footer><button type="button" data-cbw-action="cancel">暂不设置</button>
        ${calendar ? `<button type="button" data-cbw-action="back">上一步</button><button type="button" class="lj-cbw-confirm" data-cbw-action="confirm"${format ? '' : ' disabled'}>确认注入</button>` : ''}</footer>`;
      dialog.setAttribute('aria-busy', String(busy));
      if (busy) for (const control of dialog.querySelectorAll('button,select')) control.disabled = true;
    }
    dialog.addEventListener('change', event => {
      if (busy) return;
      if (event.target.name === 'member') {
        card = members.find(m => String(m.cardId) === event.target.value) || null;
        bindBookName = '';
      } else if (event.target.name === 'book') {
        bindBookName = event.target.value;
      } else return;
      notice = '';
      render();
      dialog.querySelector('select[name="book"], [data-cbw-choice]:enabled')?.focus();
    });
    dialog.addEventListener('click', async event => {
      event.stopPropagation();
      const button = event.target.closest('button');
      if (!button || button.disabled || busy) return;
      const {cbwChoice:choice, cbwAction:action} = button.dataset;
      if (action === 'cancel') return finish(null);
      notice = '';
      if (action === 'back' || choice) {
        if (action === 'back') { calendar = ''; format = ''; }
        else if (!calendar) calendar = choice;
        else format = choice;
        render();
        dialog.querySelector(format ? `[data-cbw-choice="${format}"]` : 'h2')?.focus();
        return;
      }
      busy = true;
      render();
      try {
        if (action === 'unselect') {
          await onUnselectLegacy(legacyBooks);
          legacyBooks = [];
          notice = '已取消全局勾选，书文件已保留。';
        } else if (action === 'confirm') {
          const result = await onConfirm({cardId:card.cardId, bookName:card.bookName || '',
            ...(bindBookName ? {bindBookName} : {}), timeLocMode:`${calendar}_${format}`});
          finish(result);
        }
      } catch (error) {
        notice = error?.message || String(error);
      } finally {
        busy = false;
        if (dialog.isConnected) {
          render();
          dialog.querySelector('[data-cbw-action="confirm"]:enabled,[data-cbw-choice]:enabled,[data-cbw-action="cancel"]')?.focus();
        }
      }
    });
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      if (!busy) finish(null);
    });
    signal?.addEventListener('abort', abort, {once:true});
    render();
    document.body.append(dialog);
    dialog.showModal();
    dialog.querySelector('h2').focus();
  });
}
