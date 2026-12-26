// HD-BOARD-INTRO · 包名与介绍随板块读取，地名和既有地图编号保持不变。
const japan = {
  name: '现代日本',
  introduction: '以千禧年后的现代日本为蓝本，收录各地的街区、生活设施、四季变化和节庆活动。'
};

export function boardDetails(board = {}) {
  const file = board.mapFile || board.mapTemplate;
  if ((board.mapId || board.id) === 'japan') return {...japan};
  const name = board.boardName || file?.mapName || board.mapName || board.name || '';
  const introduction = board.boardIntroduction ?? file?.boardIntroduction ?? '';
  return {name, introduction: introduction.trim()};
}
