// ST 1.19 rewrites a group reroll to normal after removing exactly the previous batch of assistant replies.
export function createGroupRerollTracker() {
  let lastBatch, removedTo, activeChat;
  const keyOf = ctx => ctx.groupId == null ? null : JSON.stringify([ctx.groupId, ctx.chatId ?? ctx.getCurrentChatId?.()]);
  function observe(ctx) {
    lastBatch = removedTo = null;
    const key = keyOf(ctx), chat = ctx.chat;
    if (!key || !chat?.length) return;
    const genId = chat.at(-1)?.extra?.gen_id;
    let start = chat.length;
    while (start > 0) {
      const row = chat[start-1];
      if (!row || row.is_user || row.is_system || row.role === 'user' ||
          (genId && row.extra?.gen_id && row.extra.gen_id !== genId)) break;
      --start;
    }
    if (start < chat.length) lastBatch = {key, start, length:chat.length};
  }
  function deleted(ctx, length) {
    if (lastBatch?.key !== keyOf(ctx) || length !== ctx.chat?.length ||
        length !== (removedTo ?? lastBatch?.length) - 1 || length < lastBatch.start) {
      observe(ctx);
      return;
    }
    removedTo = length;
  }
  function begin(ctx, {selected_group, type} = {}) {
    const key = keyOf(ctx);
    activeChat = key && selected_group === ctx.groupId && type === 'normal' &&
      lastBatch?.key === key && removedTo === lastBatch.start && removedTo === ctx.chat.length ? key : null;
    lastBatch = removedTo = null;
  }
  function generation(ctx, type, opts) {
    const reroll = activeChat && activeChat === keyOf(ctx) && type === 'normal' &&
      !opts?.automatic_trigger && opts?.force_chid == null;
    // An ordinary or explicitly targeted outer Generate runs before its group wrapper and consumes deletion evidence.
    lastBatch = removedTo = null;
    return reroll ? 'regenerate' : type;
  }
  return {observe, deleted, begin, generation, finish(ctx) { activeChat = null; observe(ctx); }};
}
