// LJ-QUEUE-1.3-MVU: the host awaits received handlers, then awaits the typed reply render.
export function createPostReplyReadiness(getContext) {
  const pending = new Map();
  let source, received, rendered, ensureSwipes;

  function settle(row, ready) {
    pending.get(row)?.finish(ready);
    pending.delete(row);
  }

  function afterRender(index, type) {
    const row = getContext().chat?.[index];
    const entry = pending.get(row);
    // TavernHelper's intermediate and nested refreshes omit the generation type.
    if (entry?.received && entry.index === index && entry.type === type) settle(row, true);
  }

  function afterReceived(index, type) {
    const entry = pending.get(getContext().chat?.[index]);
    // Nonblocking MVU registers its one-shot render handler during MESSAGE_RECEIVED.
    if (entry && entry.index === index && entry.type === type) {
      entry.received = true;
      source.makeLast(rendered, afterRender);
    }
  }

  async function prepare(ctx) {
    if (!(ctx.Mvu || globalThis.Mvu) || !ctx.eventSource?.makeLast ||
        !ctx.eventTypes?.CHARACTER_MESSAGE_RENDERED || !ctx.eventTypes.MESSAGE_RECEIVED) return false;
    source = ctx.eventSource;
    received = ctx.eventTypes.MESSAGE_RECEIVED;
    rendered = ctx.eventTypes.CHARACTER_MESSAGE_RENDERED;
    // Nonstreaming replies expose an unset swipe here. ST assigns zero while rendering,
    // which MVU would mistake for a swipe switch during extra analysis.
    ensureSwipes ||= ctx.ensureSwipes || (globalThis.SillyTavern && (await import('/script.js')).ensureSwipes);
    source.makeLast(received, afterReceived);
    return true;
  }

  function capture(row, index, type) {
    if (!type) return;
    if (row.swipe_id == null) ensureSwipes?.(row);
    settle(row, false);
    let finish;
    const promise = new Promise(resolve => { finish = resolve; });
    pending.set(row, {index, type, promise, finish});
  }

  function wait(row, signal) {
    const entry = pending.get(row);
    if (!entry) return;
    return new Promise((resolve, reject) => {
      const abort = () => reject(new DOMException('回复已取消', 'AbortError'));
      if (signal.aborted) return abort();
      signal.addEventListener('abort', abort, {once:true});
      entry.promise.then(ready => {
        signal.removeEventListener('abort', abort);
        if (ready) resolve();
        else abort();
      });
    });
  }

  function clear() {
    for (const row of pending.keys()) settle(row, false);
    const remove = source?.removeListener || source?.off;
    if (remove) {
      remove.call(source, received, afterReceived);
      remove.call(source, rendered, afterRender);
    }
    source = null;
  }
  return {prepare, capture, cancel:row => settle(row, false), wait, clear};
}
