// LJ-R38-UPDATE-NOTICES: one page-wide subscription feeds the bird, host controls and both workspace layouts.
export function createUpdateNotices({ updates, manager, updateProgram, openPackUpdates }) {
  const listeners = new Set();
  let program = updates?.getState() || {}, packs = manager?.getUpdateSummary() || {};
  function summarize() {
    const kind = program.reloadRequired ? 'reloading'
      : program.available && packs.available ? 'both'
      : program.available ? 'program' : packs.available ? 'packs' : 'none';
    const signature = JSON.stringify([
      program.available ? (program.remoteCommitHash || program.version || true) : null,
      (packs.items || []).map(item => [item.id, item.version, item.revisions]).sort(([a], [b]) => a.localeCompare(b)),
    ]);
    return {kind, signature, program, packs};
  }
  let state = summarize();
  function publish() {
    state = summarize();
    for (const fn of listeners) fn(state);
  }
  const offProgram = updates?.subscribe(value => { program = value; publish(); });
  const offPacks = manager?.subscribeUpdates(value => { packs = value; publish(); });
  let stopAutomatic;
  function startAutomaticChecks({ document, window, now = Date.now }) {
    if (stopAutomatic) return;
    let lastCheck;
    function check() {
      lastCheck = now();
      void Promise.allSettled([
        updates?.check({silent:true}),
        manager?.refreshCatalog({silent:true}),
      ]);
    }
    const timer = window.setTimeout(check, 2500);
    function onVisibility() {
      if (document.visibilityState === 'visible' && lastCheck !== undefined && now() - lastCheck >= 15 * 60 * 1000) check();
    }
    document.addEventListener('visibilitychange', onVisibility);
    stopAutomatic = () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }
  return {
    getState: () => state,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    updateProgram,
    openPackUpdates: () => openPackUpdates(packs.items?.[0]?.id),
    startAutomaticChecks,
    destroy() { stopAutomatic?.(); offProgram?.(); offPacks?.(); listeners.clear(); },
  };
}
