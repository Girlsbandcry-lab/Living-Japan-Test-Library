import {railPaperPalette} from './rail-paper-palette.js';
export {railPaperPalette};

// LJ-R61C-RAIL-PAPER: place, camera and hit testing share the other maps' national projection.
export function paintRailPaperBase({ctx,theme,scale,bounds,paintLandSeams,land=[],drawPath}) {
  const colors=railPaperPalette(theme);
  ctx.save();
  ctx.lineJoin='round';
  const shapes=land.filter(shape=>shape.d && !shape.water);
  // Stroke all prefectures first. Their later fills hide shared interior borders
  // so the two water lines remain on the seaward side of a physical coast.
  for (const [ink,width] of [[colors.haloOuter,8],[colors.haloGap,5.4],[colors.haloInner,2.2]]) {
    for (const shape of shapes) drawPath(shape,null,ink,width);
  }
  for (const shape of shapes) drawPath(shape,colors.land,null,0);
  paintLandSeams(ctx,bounds,scale,{land:colors.land});
  ctx.setLineDash([2.5/scale,3.5/scale]);
  ctx.globalAlpha=.46;
  for (const shape of shapes) drawPath(shape,null,colors.boundary,.65);
  ctx.restore();
}

// These are label anchors, in longitude / latitude, independent of installed point packages.
const waters=[
  ['日本海',134.25,37.25,0,.065],['太平洋',144,37.1,0,.065],
  ['北海道',143.1,43.55,0,.055],['东北',140.6,39.2,.02,.13],
  ['四国',133.75,33.63,.035,.22],['九州',130.96,32.56,.025,.15],
  ['濑户内海',133.37,34.11,.07,.7],['伊势湾',136.75,34.7,.12,1.8],
  ['大阪湾',135.28,34.5,.18,2.5],['东京湾',139.85,35.46,.17,3.5]
];
const geometryCaches=new WeakMap();
const intersects=(a,b)=>a.left<b.right && a.right>b.left && a.top<b.bottom && a.bottom>b.top;
const font=' "LJ Sans","Noto Sans CJK SC","Microsoft YaHei",sans-serif';

function railGeometry(coords,project,arc) {
  if (!coords?.length) return null;
  let cache=geometryCaches.get(project);
  if (!cache) {cache=new WeakMap();geometryCaches.set(project,cache);}
  const store=cache.get(coords);
  if (store?.has(arc)) return store.get(arc);
  const points=coords.map(project).filter(p=>p && p.every(Number.isFinite));
  if (points.length<2) return null;
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  function include([x,y]) {
    left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);
  }
  points.forEach(include);
  let control;
  if (arc && points.length===2) {
    const [[x,y],[u,v]]=points;
    // Bend towards geographic north regardless of flight direction.
    control=[(x+u)/2,(y+v)/2-Math.hypot(u-x,v-y)*.14];
    include(control);
  }
  function trace(path) {
    path.moveTo(...points[0]);
    if (control) path.quadraticCurveTo(...control,...points[1]);
    else for (let i=1;i<points.length;i++) path.lineTo(...points[i]);
  }
  const path=typeof Path2D==='function' && typeof Path2D.prototype.moveTo==='function' ? new Path2D() : null;
  if (path) trace(path);
  const result={left,top,right,bottom,path,trace};
  const variants=store || new Map();
  variants.set(arc,result);cache.set(coords,variants);
  return result;
}
function drawLine(ctx,geometry,scale,ink,width,dash=[]) {
  ctx.strokeStyle=ink;
  ctx.lineWidth=width/scale;
  ctx.setLineDash(dash.map(part=>part/scale));
  if (geometry.path) ctx.stroke(geometry.path);
  else {ctx.beginPath();geometry.trace(ctx);ctx.stroke();}
}
function drawRails({ctx,scale,width,height,screen,project,network,journey,personal},colors) {
  const [ox,oy]=screen([0,0]);
  const frame={left:(-ox-10)/scale,top:(-oy-10)/scale,right:(width-ox+10)/scale,bottom:(height-oy+10)/scale};
  const visible=(points,flight=false)=>{
    const shape=railGeometry(points,project,flight);
    return shape && intersects(shape,frame) ? shape : null;
  };
  const routeActive=Boolean(journey?.paths?.length);
  ctx.save();ctx.translate(ox,oy);ctx.scale(scale,scale);
  ctx.lineCap='round';ctx.lineJoin='round';
  ctx.globalAlpha=routeActive ? .48 : 1;
  const trunkInks=[colors.pine,colors.vermilion,colors.rail];
  for (const corridor of network.corridorsFor?.(personal) || network.corridors) {
    const fast=corridor.kind==='shinkansen';
    const hue=Array.from(corridor.name || corridor.id).reduce((sum,letter)=>sum+letter.codePointAt(0),0);
    const ink=fast ? colors.rail : trunkInks[hue%trunkInks.length];
    for (const path of corridor.paths) {
      const shape=visible(path);
      if (!shape) continue;
      drawLine(ctx,shape,scale,colors.railHalo,fast?5.1:3.9);
      drawLine(ctx,shape,scale,ink,fast?3.4:2.1);
      if (fast) {
        ctx.lineCap='butt';drawLine(ctx,shape,scale,colors.railInlay,1.8,[5,4]);ctx.lineCap='round';
      }
    }
  }
  ctx.globalAlpha=routeActive ? .68 : 1;
  for (const line of personal) {
    for (const path of line.paths || []) {
      const shape=visible(path.points);
      if (!shape) continue;
      drawLine(ctx,shape,scale,colors.plate,4.5);
      drawLine(ctx,shape,scale,colors.personal,2.7,path.schematic?[7,4]:[]);
      if (!path.schematic) drawLine(ctx,shape,scale,colors.plate,1,[1,6]);
    }
  }
  ctx.globalAlpha=1;
  for (const path of journey?.paths || []) {
    const shape=visible(path.points,path.kind==='flight');
    if (!shape) continue;
    const dash=path.kind==='flight'?[9,6]:(path.schematic || ['access','transfer','walk'].includes(path.kind))?[3,4]:[];
    const width=dash.length?2.8:4.2;
    drawLine(ctx,shape,scale,colors.routeHalo,width+2.6);
    drawLine(ctx,shape,scale,colors.route,width,dash);
  }
  ctx.restore();
}
function circle(ctx,x,y,r,fill,stroke,width=1.5) {
  ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);
  ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();
}
function roundPlate(ctx,box,fill,stroke) {
  const {left,top,right,bottom}=box;
  ctx.beginPath();
  const w=right-left,h=bottom-top,r=3;
  ctx.moveTo(left+r,top);ctx.lineTo(right-r,top);ctx.quadraticCurveTo(right,top,right,top+r);
  ctx.lineTo(right,bottom-r);ctx.quadraticCurveTo(right,bottom,right-r,bottom);
  ctx.lineTo(left+r,bottom);ctx.quadraticCurveTo(left,bottom,left,bottom-r);
  ctx.lineTo(left,top+r);ctx.quadraticCurveTo(left,top,left+r,top);ctx.closePath();
  ctx.fillStyle=fill;ctx.fill();ctx.lineWidth=1;ctx.strokeStyle=stroke;ctx.stroke();
}

export function paintRailPaper(args) {
  const {ctx,theme,scale,width,height,screen,project,network,journey,selected,endpoints=[],obstacles=[]}=args;
  const colors=railPaperPalette(theme);
  drawRails({...args,network:network || {corridors:[]},personal:args.personal || []},colors);
  const occupied=[...obstacles],hits=[];
  const inFrame=([x,y],pad=0)=>x>=-pad && x<=width+pad && y>=-pad && y<=height+pad;
  const pointAt=coord=>{const p=project(coord);return p && p.every(Number.isFinite) ? screen(p) : null;};
  const visiblePoint=coord=>{const p=pointAt(coord);return p && inFrame(p)?p:null;};
  const fits=b=>b.left>=2 && b.top>=2 && b.right<=width-2 && b.bottom<=height-2 && !occupied.some(o=>intersects(o,b));
  const textWidth=text=>ctx.measureText(text).width;
  ctx.save();ctx.textAlign='left';ctx.textBaseline='middle';ctx.lineJoin='round';
  for (const [text,lon,lat,min,max] of waters) {
    if (scale<min || scale>max) continue;
    const p=visiblePoint([lon,lat]);
    if (!p) continue;
    ctx.save();ctx.font='500 15px'+font;ctx.globalAlpha=theme==='night' ? .48 : .54;
    ctx.fillStyle=colors.watermark;ctx.fillText(text,p[0]-textWidth(text)/2,p[1]);ctx.restore();
  }
  function label(p,text,strong=false,below=false) {
    if (!text) return null;
    const [x,y]=p;
    ctx.font=(strong?'600 12px':'500 12px')+font;
    const w=Math.ceil(textWidth(text))+12,h=20;
    const above=[x-w/2,y-h-8],under=[x-w/2,y+8];
    const locations=below?[under,above,[x+8,y-h/2],[x-w-8,y-h/2]]:[[x+7,y-h/2],[x-w-7,y-h/2],above,under];
    for (const [left,top] of locations) {
      const b={left,top,right:left+w,bottom:top+h};
      if (!fits(b)) continue;
      roundPlate(ctx,b,colors.plate,strong?colors.route:colors.frame);
      ctx.fillStyle=strong?colors.route:colors.ink;ctx.fillText(text,left+6,top+h/2);
      occupied.push({left:left-2,top:top-1,right:b.right+2,bottom:b.bottom+1});
      return b;
    }
    return null;
  }
  const named=new Set();
  function mark(entity,title,strong=false,anchor=null) {
    const p=visiblePoint(entity.displayAnchorCoordinates || entity.coordinates || anchor || entity.point);
    if (!p || !entity.id || named.has(entity.id)) return;
    named.add(entity.id);
    const [x,y]=p, radius=strong?4.4:3.1;
    circle(ctx,x,y,radius,strong?colors.route:colors.station,strong?colors.routeHalo:colors.rail);
    const box=label(p,title,strong) || {left:x-4,right:x+4,top:y-4,bottom:y+4};
    hits.push({entity,x,y,...box});
  }
  for (const [i,entity] of endpoints.entries()) {
    if (entity) mark(entity,(i?'终 · ':'起 · ')+(entity.name || entity.label || ''),true,args.endpointAnchors?.[i?'destination':'origin']?.coordinates);
  }
  for (const t of journey?.transfers || []) {
    const p=visiblePoint(t.point);
    if (!p) continue;
    circle(ctx,...p,5.4,colors.plate,colors.route,2.3);
    circle(ctx,...p,1.6,colors.route,colors.route,.5);
    const box=label(p,t.label || '换乘',true);
    if (t.stationId) {
      const portal=t.placeId ? null : network?.stationById?.(t.stationId);
      const entity=portal || {id:t.placeId || (t.airport ? t.stationId : 'place:rail_station:n02_station_'+String(t.stationId).replace(/^n02_station_/,'')),
        ...(t.placeId ? {canonicalIndexOnly:true} : {}),
        stationId:t.stationId,kind:t.airport?'facility':'station',type:t.airport?'机场':'车站',
        name:t.stationName || t.label,coordinates:{longitude:t.point[0],latitude:t.point[1]}};
      named.add(entity.id);
      hits.push({entity,x:p[0],y:p[1],...(box || {left:p[0]-5,top:p[1]-5,right:p[0]+5,bottom:p[1]+5})});
    }
  }
  for (const leg of journey?.segments || []) {
    const p=visiblePoint(leg.point);
    if (p) label(p,Number.isFinite(leg.minutes) ? leg.label+' '+leg.minutes+'分' : leg.label,true,true);
  }
  const selectedPortal=selected && network?.stations.find(station=>station.id===selected.id);
  if (selectedPortal) mark(selectedPortal,selected.name || selectedPortal.name);
  const maximumRank=scale<.027?1:scale<.075?2:3;
  for (const station of network?.stations || []) {
    if ((station.rank || 2)>maximumRank) continue;
    mark(station,station.name);
  }
  ctx.restore();
  return hits;
}
