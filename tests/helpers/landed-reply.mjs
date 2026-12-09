export function landedReply(ctx, floorIndex = ctx.chat.length - 1) {
  const row = ctx.chat[floorIndex];
  return { chatId:ctx.chatId, floorIndex, swipeId:row.swipe_id ?? 0, text:row.mes };
}
