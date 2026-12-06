export const sheetId = sheet => sheet.id || sheet.path;
const wrap = lon=>((lon+180)%360+360)%360-180;
const inSheet = n => Number.isFinite(n) && n>=0 && n<=1;
function inMapFrame(x,y,geo) {
  if (!geo.mapFrame) return true;
  const [left,top,width,height] = geo.mapFrame;
  const px = x*geo.width, py = y*geo.height;
  return px >= left && px <= left+width && py >= top && py <= top+height;
}
export function boardCoordinateLabel(c) {
  if(Number.isFinite(c?.longitude) && Number.isFinite(c?.latitude)) return c.longitude.toFixed(5)+'，'+c.latitude.toFixed(5);
  if(inSheet(c?.mapX) && inSheet(c?.mapY)) return '图内位置 '+(100*c.mapX).toFixed(1)+'%，'+(100*c.mapY).toFixed(1)+'%';
  return '尚未设置';
}
export function positionOnSheet(c,sheet){
  if(!c) return null;
  if(c.mapId===sheetId(sheet) && inSheet(c.mapX) && inSheet(c.mapY)) return [c.mapX,c.mapY];
  const g=sheet.geoReference;
  if(!g || !Number.isFinite(c.longitude) || !Number.isFinite(c.latitude))return null;
  const point=[(g.cx+wrap(c.longitude-g.lon0)*g.kx)/g.width,(g.cy-(c.latitude-g.lat0)*g.ky)/g.height];
  return point.every(inSheet) && inMapFrame(...point,g) ? point : null;
}
export function coordinatesInSheet(x,y,sheet){
  if(!inSheet(x)||!inSheet(y))return null;
  const position={mapId:sheetId(sheet),mapX:x,mapY:y},g=sheet.geoReference;
  if(g && !inMapFrame(x,y,g)) return null;
  if(g){const latitude=g.lat0-(y*g.height-g.cy)/g.ky; if(Number.isFinite(latitude)&&Math.abs(latitude)<=90) Object.assign(position,{longitude:wrap(g.lon0+(x*g.width-g.cx)/g.kx),latitude});}
  return position;
}
