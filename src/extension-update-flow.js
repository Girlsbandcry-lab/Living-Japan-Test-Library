// LJ-HOST-UPDATE-RELOAD: every program-update control shares this transaction in the Tavern document.
const active = new WeakMap();

function updateDialog(doc, win, title, text) {
  const dialog = doc.createElement('dialog');
  dialog.className = 'lj-program-update-dialog';
  const theme = doc.getElementById('living-japan-floating-control')?.dataset.theme ||
    doc.getElementById('living-japan-viewport')?.dataset.theme;
  dialog.dataset.theme = theme || (win.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'night' : 'day');
  dialog.setAttribute('aria-labelledby', 'lj-program-update-title');
  const heading = doc.createElement('h2');
  heading.id = 'lj-program-update-title';
  heading.textContent = title;
  const note = doc.createElement('p');
  note.textContent = text;
  const buttons = doc.createElement('footer');
  dialog.append(heading, note, buttons);
  const button = (label, action) => {
    const element = doc.createElement('button');
    element.type = 'button';
    element.textContent = label;
    element.addEventListener('click', action);
    buttons.append(element);
    return element;
  };
  const show = () => { doc.body.append(dialog); dialog.showModal(); };
  return { dialog, button, buttons, show };
}

function confirmUpdate(doc, win) {
  return new Promise(resolve => {
    const { dialog, button, show } = updateDialog(doc, win, '更新 Living Japan？', '更新完成后会自动刷新酒馆页面。');
    dialog.addEventListener('close', () => {
      const confirmed = dialog.returnValue === 'update';
      dialog.remove();
      resolve(confirmed);
    }, {once:true});
    button('取消', () => dialog.close()).className = 'lj-nav-back-accent';
    button('更新并刷新', () => dialog.close('update'));
    show();
  });
}

export function hostDraftChoice(doc, win, {title, message, choices}) {
  return new Promise(resolve => {
    const {dialog, button, show} = updateDialog(doc, win, title, message);
    for (const choice of choices) {
      const action = button(choice.label, () => dialog.close(choice.id));
      if (choice.id === 'discard') action.className = 'lj-nav-back-accent';
    }
    dialog.addEventListener('close', () => { const answer = dialog.returnValue; dialog.remove(); resolve(answer); }, {once:true});
    show();
  });
}

const completions = new WeakMap();
export function finishProgramUpdate(options, commit) {
  const prior = completions.get(options.document);
  if (prior) return prior;
  const done = finishUpdate(options, commit);
  completions.set(options.document, done);
  return done;
}

function finishUpdate({document: doc, window: win, baseUrl}, commit) {
  const {dialog, button, buttons, show} = updateDialog(doc, win, '✓ Living Japan 已更新完成', (commit ? '（#' + commit + '）' : '') + '正在刷新页面载入新版本…');
  dialog.dataset.phase = 'reloading';
  dialog.addEventListener('cancel', event => event.preventDefault());
  const progress = doc.createElement('div');
  progress.className = 'lj-program-reload-progress';
  progress.setAttribute('aria-hidden','true');
  dialog.insertBefore(progress, buttons);
  return new Promise(resolve => {
    let started = false, timer;
    const refresh = () => {
      if (started) return;
      started = true;
      win.clearTimeout(timer);
      win.location.reload();
      resolve();
    };
    button('立即刷新', refresh);
    show();
    timer = win.setTimeout(refresh, 1200);
    for (const file of ['manifest.json', 'index.js', 'style.css']) {
      // Consuming the body lets the browser replace its disk-cache entry. Network stalls never hold up the reload.
      void win.fetch(new URL(file, baseUrl), { cache:'reload' }).then(response => response.arrayBuffer()).catch(() => {});
    }
  });
}

export function runExtensionUpdateAndReload(options) {
  const {updates, checkUnsaved, document: doc, window: win} = options;
  if (active.has(doc)) return active.get(doc);
  const operation = Promise.resolve().then(async () => {
    if (!await confirmUpdate(doc, win)) return false;
    if (checkUnsaved && await checkUnsaved() === false) return false;
    const result = await updates.update();
    if (result.reloadRequired) await finishProgramUpdate(options, result.shortCommitHash);
    else if (options.notify) options.notify('当前扩展已是最新版');
    else win.toastr?.info('当前扩展已是最新版');
    return result;
  }).finally(() => active.delete(doc));
  active.set(doc, operation);
  return operation;
}
