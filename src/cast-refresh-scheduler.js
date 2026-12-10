export const INLINE_CAST_IDLE_MS = 6000;
export const CAST_REFRESH_DELAY_MS = 120;

// LJ-R59A-CAST-IDLE: wait for the final visible branch and share one refresh across host events.
export function createCastRefreshScheduler(refresh, { setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let pending = null;
  let destroyed = false;

  function cancel() {
    if (!pending) return;
    clearTimer(pending.timer);
    pending.resolve();
    pending = null;
  }

  function queue(delay = CAST_REFRESH_DELAY_MS, reuseGeneration = false) {
    if (destroyed) return Promise.resolve();
    if (!pending) {
      pending = {reuseGeneration};
      pending.promise = new Promise((resolve, reject) => Object.assign(pending, {resolve, reject}));
    }
    const job = pending;
    job.reuseGeneration &&= reuseGeneration;
    clearTimer(job.timer);
    job.delay = delay;
    job.timer = setTimer(() => {
      pending = null;
      Promise.resolve().then(()=>refresh({reuseGeneration:job.reuseGeneration})).then(job.resolve, job.reject);
    }, delay);
    return job.promise;
  }

  return {
    queue, cancel,
    onComposerInput() { if (pending?.delay === INLINE_CAST_IDLE_MS) void queue(INLINE_CAST_IDLE_MS); },
    destroy() { destroyed = true; cancel(); },
  };
}
