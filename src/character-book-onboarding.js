// LJ-2.2-ONBOARDING: keep one invitation per visit to a character or group.
export function createCharacterBookOnboarding({getKey, inspect, show, isFirstVisit, markVisited, tourIsOpen}) {
  let key = '', checked = false, pending = null, destroyed = false;

  function check(manual = false) {
    if (destroyed) return Promise.resolve(null);
    const next = getKey();
    if (key !== next) {
      pending?.controller.abort();
      pending = null;
      key = next;
      checked = false;
    }
    if (!key) return manual ? Promise.reject(new Error('请先打开角色卡或群聊。')) : Promise.resolve(null);
    if (pending) {
      if (manual) pending.manual = true;
      return pending.result;
    }
    if (tourIsOpen() || (!manual && checked)) return Promise.resolve(null);
    const run = {key, manual, controller:new AbortController()};
    const current = () => !run.controller.signal.aborted && run.key === getKey();
    pending = run;
    run.result = (async () => {
      const setup = await inspect();
      if (!current() || run.key !== setup.key || tourIsOpen()) return null;
      if (!setup.canWrite && !run.manual) return null;
      const first = isFirstVisit();
      const group = setup.groupId != null && setup.groupId !== '';
      const offerFirstSetup = first && (!group || setup.legacyGlobalBooks.length > 0);
      if (setup.ready && !run.manual && !offerFirstSetup) {
        checked = true;
        return null;
      }
      const result = await show(setup, run.controller.signal);
      if (!current()) return null;
      checked = true;
      if (first) markVisited();
      return result;
    })().finally(() => { if (pending === run) pending = null; });
    return run.result;
  }

  return {check, destroy() {
    destroyed = true;
    pending?.controller.abort();
  }};
}
