// LJ-R60B-BOARD-CONTAINERS: only custom boards own editable territorial levels.
export const BOARD_ADMIN_LEVELS = [
  ['country','顶域'], ['prefecture','广域'], ['city','中域'], ['county','次域'], ['ward','基层'],
].map(([kind,label])=>({id:'board-admin:'+kind,kind,label}));

const levels=new Map(BOARD_ADMIN_LEVELS.map(level=>[level.id,level]));
export const boardContainerLevel=typeId=>levels.get(typeId) || null;

export function allowsBoardRegionContainers({packKind,targetBoardId,mapId,boardId}={}) {
  if(packKind==='standalone-board')return true;
  return (targetBoardId || mapId || boardId || 'japan')!=='japan';
}

export function boardContainerLabel(row) {
  const level=boardContainerLevel(row?.typeId);
  return level ? (row.displayType?.trim() || row.type?.trim() || level.label) : '';
}

export function boardContainerTypeError(typeId,scope) {
  if(typeof typeId!=='string' || !typeId.startsWith('board-admin:'))return '';
  if(!allowsBoardRegionContainers(scope))return '日本真实地图使用官方行政目录，自建区域请使用生活带分类。';
  return boardContainerLevel(typeId) ? '' : '请选择有效的五级地域容器。';
}

export function isPausedBoardRegion(row,settings) {
  return row?.adminNodes?.some(node=>boardContainerLevel(node.typeId) && settings?.groups?.['LJ_ADMIN_PLACE_'+node.id]===false) || false;
}
