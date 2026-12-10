import {readStoryFloor} from './chat-story-floor.js';
import {captureFloorTicket, floorTicketReason} from './sub-api-floor-ticket.js';

const reasoningCodes = new Set(['reasoning_exhausted', 'reasoning_only']);

// LJ51-CREATIVE-TARGET: a project without a story excerpt never opens the host's chat history.
export function watchCreativeRequest(getContext, {includeFloor = false, bindChat = true, sequence, isCurrent, report} = {}) {
  const ctx = getContext?.() || {};
  const chat = includeFloor ? ctx.chat : null;
  const index = chat?.findLastIndex(row => readStoryFloor(row)) ?? -1;
  const ticket = captureFloorTicket(ctx,index,{chat,sequence});
  let discarded = false;
  function send(code,message) { report?.({code,message,chatId:ticket.chatId,owner:ticket.owner}); }
  function current() {
    if (discarded) return false;
    const live = getContext?.() || {};
    const reason = isCurrent && !isCurrent() ? '已有更新的请求或操作对象已更换' :
      bindChat ? floorTicketReason(ticket,live,{chat:includeFloor ? live.chat : null}) : '';
    if (reason) {
      discarded = true;
      send('stale_ticket',reason);
    }
    return !discarded;
  }
  return {current, reportError(error) {
    if (reasoningCodes.has(error?.code) && current()) send(error.code,error.message);
  }};
}

export function createSubApiDiagnostics(getContext, {notify,refresh} = {}) {
  const recent = new Map();
  const key = row => JSON.stringify([row.owner,row.chatId]);
  const currentKey = () => key(captureFloorTicket(getContext?.() || {},-1,{chat:null}));
  function record(item) {
    if (!item || (!reasoningCodes.has(item.code) && !['stale_ticket','slow_pace','post_reply_lore'].includes(item.code))) return;
    const id = key(item);
    const message = item.code === 'stale_ticket' ? '已跳过旧回复。' + item.message : item.message;
    recent.delete(id);
    recent.set(id,{code:item.code,message});
    if (recent.size > 32) recent.delete(recent.keys().next().value);
    if (id === currentKey()) {
      if (reasoningCodes.has(item.code)) notify?.(message);
      refresh?.();
    }
  }
  return {record,read:()=>recent.get(currentKey())};
}
