import { finishProgramUpdate, hostDraftChoice } from './extension-update-flow.js';

const owners = new WeakMap();

// LJ-R39-NATIVE-UPDATE: the Tavern performs the pull. Only a successful single-item update owns a reload.
export function watchNativeExtensionUpdate({document, window, baseUrl, checkUnsaved}) {
  owners.get(document)?.destroy();
  const name = decodeURIComponent(new URL(baseUrl).pathname.split('/').filter(Boolean).at(-1));
  let checking = false, approved, icon, destroyed = false;

  function clicked(event) {
    const button = event.target.closest?.('.extensions_info .extension_block .btn_update');
    if (!button || button.dataset.name?.replace(/^\/?(?:third-party\/)?/, '') !== name) return;
    if (approved === button) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    if (checking || icon?.classList.contains('fa-spin')) return;
    checking = true;
    void Promise.resolve().then(() => checkUnsaved?.(options => hostDraftChoice(document, window, options))).then(allowed => {
      if (destroyed || allowed === false || !button.isConnected) return;
      approved = button;
      icon = button.querySelector('i');
      try { button.click(); } finally { approved = null; }
    }).catch(error => window.toastr?.error(error.message || String(error))).finally(() => { checking = false; });
  }
  function updated() {
    // The native popup can replace the button before this hook runs. Its original icon spins until the request finishes.
    if (!icon?.classList.contains('fa-spin')) return;
    icon = null;
    // SillyTavern reopens its manager after a single update, sometimes after our completion card is visible.
    const reopened = new document.defaultView.MutationObserver(records => {
      const managerOpened = records.some(({target}) => target.matches('dialog[open]') && target.querySelector('.extensions_info'));
      const card = managerOpened && document.querySelector('dialog[data-phase="reloading"][open]');
      if (card) { card.close(); card.showModal(); }
    });
    reopened.observe(document.body, {subtree:true, attributes:true, attributeFilter:['open']});
    return finishProgramUpdate({document, window, baseUrl}).finally(() => reopened.disconnect());
  }
  function destroy() {
    destroyed = true; icon = null;
    document.removeEventListener('click', clicked, true);
    owners.delete(document);
  }
  document.addEventListener('click', clicked, true);
  const owner = {updated, destroy};
  owners.set(document, owner);
  return owner;
}

export function onLivingJapanHostUpdated() {
  return owners.get(globalThis.document)?.updated();
}
