import {floorContent,readStoryFloor} from './chat-story-floor.js';

export function currentChatKey(ctx = {}) {
  return String(ctx.chatId || ctx.getCurrentChatId?.() || ctx.groupId || (ctx.characterId ?? 'default'));
}

function chatOwner(ctx) {
  if (ctx.groupId != null && ctx.groupId !== '') return JSON.stringify(['group', String(ctx.groupId)]);
  return JSON.stringify(['character', ctx.characterId ?? '', ctx.characters?.[ctx.characterId]?.avatar ?? '']);
}

function bodyText(value) {
  return typeof value === 'string' ? value : JSON.stringify(value ?? '');
}

// LJ51-FLOOR-TICKET: keep the original object and immutable full content only in memory.
export function captureFloorTicket(ctx = {}, floorIndex = -1, {chat = ctx.chat, sequence, timelineKey} = {}) {
  const row = chat?.[floorIndex];
  const branch = floorIndex >= 0 && timelineKey?.(floorIndex);
  return {chatId:currentChatKey(ctx), owner:chatOwner(ctx), floorIndex, sequence, row,
    ...(branch ? {branch, timelineKey} : {}),
    swipeId:row?.swipe_id ?? 0, text:bodyText(floorContent(row))};
}

// A silent settlement can append our own cast footer while the next turn is being prepared.
const castFooterWrites = new WeakMap();
export function rememberCastFooterWrite(row, original) {
  castFooterWrites.set(row,{swipeId:row.swipe_id ?? 0, from:bodyText(original), to:bodyText(floorContent(row))});
}

export function capturePreSendFloorTicket(ctx, userIndex, {chat = ctx.chat, sequence, timelineKey} = {}) {
  const ticket = captureFloorTicket(ctx,userIndex,{chat,sequence,timelineKey});
  for (let i = userIndex - 1; i >= 0; i--) {
    if (readStoryFloor(chat?.[i])?.role !== 'assistant') continue;
    ticket.sceneSource = captureFloorTicket(ctx,i,{chat,sequence,timelineKey});
    break;
  }
  return ticket;
}

export function floorTicketReason(ticket, ctx = {}, {chat = ctx.chat, sequence, expectedText = ticket.text} = {}) {
  if (ticket.chatId !== currentChatKey(ctx) || ticket.owner !== chatOwner(ctx)) return '已切换聊天或角色';
  if (sequence !== undefined && ticket.sequence !== sequence) return '已有更新的请求';
  if (ticket.floorIndex < 0) return '';
  const row = chat?.[ticket.floorIndex];
  if (!row || row !== ticket.row) return '目标楼层已移除或替换';
  if ((row.swipe_id ?? 0) !== ticket.swipeId) return '目标楼层已翻页';
  if (bodyText(floorContent(row)) !== bodyText(expectedText)) return '目标楼层正文已改变';
  if (ticket.branch && ticket.timelineKey(ticket.floorIndex) !== ticket.branch) return '当前楼层的剧情分支已改变';
  if (!ticket.sceneSource) return '';
  const parent = ticket.sceneSource, write = castFooterWrites.get(parent.row);
  const footerOnly = write && write.swipeId === parent.swipeId && write.from === parent.text &&
    write.to === bodyText(floorContent(parent.row));
  const expected = footerOnly ? write.to : parent.text;
  return floorTicketReason(parent,ctx,{chat,sequence,expectedText:expected});
}
