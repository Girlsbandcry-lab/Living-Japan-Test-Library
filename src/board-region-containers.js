// LJ-R60B-BOARD-CONTAINERS: only custom boards own editable territorial levels.
export const BOARD_ADMIN_LEVELS = [
  ['country','顶域'], ['prefecture','广域'], ['city','中域'], ['county','次域'], ['ward','基层'],
].map(([kind,label])=>({id:'board-admin:'+kind,kind,label}));

export const BOARD_CONTAINER_WORD_GROUPS = [
  ['现代跨国', ['国家','地区'], ['省','州','一级区'], ['市','都市圈'], ['县','郡','自治领'], ['区','镇','学区']],
  ['古典历史', ['王朝','帝国','汗国'], ['行省','道','路'], ['府','州','藩'], ['郡','县','卫所'], ['坊','乡','市镇']],
  ['奇幻／异界', ['大陆','位面','界域'], ['王国','公国','教国','宗门'], ['领地','伯爵领','封地'], ['城邦','王都','要塞城'], ['城区','聚落','魔法学区']],
  ['科幻／赛博', ['星域','星系','联邦'], ['行星','轨道殖民地'], ['巨型都市','穹顶城'], ['扇区','环区','企业特区'], ['下层区','居住模块']],
];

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
