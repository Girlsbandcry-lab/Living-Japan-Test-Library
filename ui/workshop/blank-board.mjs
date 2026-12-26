import {boardDetails} from '../../src/board-presentation.js';
import {ownsDraft} from './identity.mjs';
// HD-STUDIO-BLANK · 独立底图只提供画布，地点归同一幅地图上的作品，坐标由作者决定。
const image='data:image/svg+xml;base64,'+btoa('<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="960" viewBox="0 0 1440 960"><rect width="1440" height="960" fill="#ded6c4"/></svg>');

export function blankMap(p,file){
  if(p.existingBoard||!p.mapId||p.mapId==='japan'||file.mapId!==p.mapId||!ownsDraft(p,file))
    throw Error('这份草稿不属于当前独立板块。');
  const {mapId,authorId,workId,version,worldCalendar}=file;
  return {format:'living-japan-map',schemaVersion:1,packKind:'standalone-board',baseBoardId:'standalone',
    mapId,authorId,workId,version,mapName:p.boardName?.trim()||p.title,
    ...(boardDetails(p).introduction&&{boardIntroduction:boardDetails(p).introduction}),
    calendarBase:file.calendarBase||(worldCalendar&&worldCalendar.cycleMode!=='gregorian'?'free':'gregorian'),
    ...(worldCalendar&&{worldCalendar:structuredClone(worldCalendar)}),
    places:[],sheets:p.mapTemplate?.sheets?structuredClone(p.mapTemplate.sheets):[{id:'overview',name:'总览',image}]};
}

export function blankBoard(mapFile,works=[]){
  const {mapId,mapName,sheets}=mapFile;
  return {id:mapId,mapId,baseBoardId:'standalone',name:mapName,period:'作者地图',
    activationRule:'folder',maps:sheets,groups:[],places:[],materials:[],
    mapFile,works,work:works.at(-1)||null};
}

export function blankPlaces(file,mapFile){
  return {...file,packKind:'board-addon',targetBoardId:mapFile.mapId,calendarBase:mapFile.calendarBase};
}

// HD-STUDIO-BOARD-ADDON · 已有板块只借用底图，工程只交付自己的地点。
export function existingBoard(mapId,board,works=[]){
  if(!board||board.id!==mapId||board.mapId&&board.mapId!==mapId||board.mapFile&&board.mapFile.mapId!==mapId)
    throw Error('未找到对应的底图，请先在本体载入这个板块。');
  return {...board,mapId,works,work:works.at(-1)||null};
}
