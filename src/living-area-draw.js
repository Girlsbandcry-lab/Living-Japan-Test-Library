import { isLivingBeltType } from './spatial-place-types.js';
import { capitalBroadHub, capitalStationLineCount } from './map-levels.js';

// LJ-R48-LIVING-AREA-DRAW: work in canvas pixels during a gesture, store a simple geographic ring.
const samePoint = (a,b) => a[0] === b[0] && a[1] === b[1];
const cross = (a,b,c) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const squaredDistance = (a,b) => (a[0]-b[0])**2+(a[1]-b[1])**2;
const MAX_VERTICES = 40;
const pointOf = value => Array.isArray(value) ? value : [value?.longitude,value?.latitude];
const validPoint = point => point.length===2 && point.every(Number.isFinite) &&
  Math.abs(point[0])<=180 && Math.abs(point[1])<=90;

function uniqueRing(points) {
  return points.filter((point,index) => index===0 || !samePoint(point,points[index-1]))
    .filter((point,index,ring) => !index || index < ring.length-1 || !samePoint(point,ring[0]));
}

function twiceArea(ring) {
  return ring.reduce((sum,point,index) => sum + cross(ring[0],point,ring[(index+1)%ring.length]),0);
}

export function normalizeLivingAreaBoundary(value) {
  const input = value?.type==='Polygon' && value.coordinates?.length===1 && value.coordinates[0];
  if (!Array.isArray(input) || input.some(point => !Array.isArray(point) || !validPoint(point))) return null;
  const ring = uniqueRing(input);
  if (ring.length<3 || !twiceArea(ring) || selfIntersects(ring)) return null;
  return {type:'Polygon',coordinates:[[...ring.map(point=>[...point]),[...ring[0]]]]};
}

function roundedBox(start,end) {
  const [left,right]=[start[0],end[0]].sort((a,b)=>a-b);
  const [top,bottom]=[start[1],end[1]].sort((a,b)=>a-b);
  const size=Math.min(right-left,bottom-top);
  if (size<5) return [];
  const radius=Math.min(14,size*.2);
  const corners=[[right-radius,top+radius],[right-radius,bottom-radius],[left+radius,bottom-radius],[left+radius,top+radius]];
  return corners.flatMap(([x,y],corner)=>Array.from({length:5},(_,i)=>{
    const angle=(corner-1+i/4)*Math.PI/2;
    return [x+radius*Math.cos(angle),y+radius*Math.sin(angle)];
  }));
}

function segmentDistance(point,a,b) {
  const length=squaredDistance(a,b);
  if (!length) return squaredDistance(point,a);
  const t=Math.max(0,Math.min(1,((point[0]-a[0])*(b[0]-a[0])+(point[1]-a[1])*(b[1]-a[1]))/length));
  return squaredDistance(point,[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);
}

function simplify(points,tolerance) {
  if (points.length<3) return points;
  const retain=new Set([0,points.length-1]), ranges=[[0,points.length-1]];
  while (ranges.length) {
    const [start,end]=ranges.pop();
    let far=tolerance**2,index=-1;
    for (let i=start+1;i<end;i++) {
      const distance=segmentDistance(points[i],points[start],points[end]);
      if (distance>far) { far=distance; index=i; }
    }
    if (index!==-1) { retain.add(index); ranges.push([start,index],[index,end]); }
  }
  return points.filter((_,index)=>retain.has(index));
}

function intersects(a,b,c,d) {
  const pairs=[[c,a,b],[d,a,b],[a,c,d],[b,c,d]];
  const side=pairs.map(([point,start,end])=>cross(start,end,point));
  return side[0]*side[1]<0 && side[2]*side[3]<0 ||
    pairs.some(([point,start,end],i)=>side[i]===0 && segmentDistance(point,start,end)===0);
}

function selfIntersects(ring) {
  for (let i=0;i<ring.length;i++) for (let j=i+2;j<ring.length;j++) {
    if (i===0 && j===ring.length-1) continue;
    if (intersects(ring[i],ring[(i+1)%ring.length],ring[j],ring[(j+1)%ring.length])) return true;
  }
  return false;
}

function convexHull(points) {
  const order=[...points].sort((a,b)=>a[0]-b[0] || a[1]-b[1]);
  function side(sequence) {
    const hull=[];
    for (const point of sequence) {
      while (hull.length>=2 && cross(hull.at(-2),hull.at(-1),point)<=0) hull.pop();
      hull.push(point);
    }
    return hull.slice(0,-1);
  }
  return [...side(order),...side(order.reverse())];
}

function lassoRing(samples) {
  const points=samples.reduce((result,point,index)=>{
    if (!result.length || index===samples.length-1 || squaredDistance(result.at(-1),point)>=9) result.push(point);
    return result;
  },[]);
  const open=uniqueRing(points);
  if (open.length<3) return [];
  const farthest=open.reduce((best,point,index) =>
    squaredDistance(point,open[0])>squaredDistance(open[best],open[0]) ? index : best,0);
  let tolerance=2, ring;
  do {
    ring=[...simplify(open.slice(0,farthest+1),tolerance).slice(0,-1),
      ...simplify([...open.slice(farthest),open[0]],tolerance).slice(0,-1)];
    tolerance*=1.5;
  } while (ring.length>MAX_VERTICES);
  if (!twiceArea(ring) || selfIntersects(ring)) ring=convexHull(ring);
  return ring;
}

export function createLivingAreaBoundary(points,mode,toCoordinates) {
  if (points.length<2) return null;
  const ring=mode==='box' ? roundedBox(points[0],points.at(-1)) : lassoRing(points);
  if (ring.length<3 || Math.abs(twiceArea(ring))<50) return null;
  const coordinates=ring.map(toCoordinates);
  if (coordinates.some(point=>!point)) return null;
  return normalizeLivingAreaBoundary({type:'Polygon',coordinates:[coordinates]});
}

function ringContains(ring,[x,y]) {
  let inside=false;
  for (let i=1;i<ring.length;i++) {
    const [ax,ay]=ring[i-1], [bx,by]=ring[i];
    if (segmentDistance([x,y],ring[i-1],ring[i])<=1e-22) return true;
    if ((ay>y)!==(by>y) && x<(bx-ax)*(y-ay)/(by-ay)+ax) inside=!inside;
  }
  return inside;
}

export function livingAreaContains(geometry,coordinates) {
  const point=pointOf(coordinates), ring=geometry?.coordinates?.[0];
  return Boolean(ring && validPoint(point) && ringContains(ring,point));
}

export function livingAreaAnchor(geometry) {
  const ring=geometry?.coordinates?.[0];
  if (!ring?.length) return null;
  const heights=[...new Set(ring.map(point=>point[1]))].sort((a,b)=>a-b);
  const left=Math.min(...ring.map(point=>point[0])), right=Math.max(...ring.map(point=>point[0]));
  const top=heights[0], bottom=heights.at(-1);
  let best=null, clearance=0;
  function evaluate(point) {
    if (!ringContains(ring,point)) return;
    let distance=Infinity;
    for (let i=1;i<ring.length;i++) distance=Math.min(distance,segmentDistance(point,ring[i-1],ring[i]));
    if (distance>clearance) { clearance=distance; best=point; }
  }
  // Scan each strip between vertices so even the thinnest arm of a concave ring offers a point.
  for (let i=1;i<heights.length;i++) {
    const y=(heights[i-1]+heights[i])/2, edges=[];
    for (let j=1;j<ring.length;j++) {
      const [ax,ay]=ring[j-1], [bx,by]=ring[j];
      if ((ay>y)!==(by>y)) edges.push(ax+(bx-ax)*(y-ay)/(by-ay));
    }
    edges.sort((a,b)=>a-b);
    for (let j=1;j<edges.length;j+=2) evaluate([(edges[j-1]+edges[j])/2,y]);
  }
  let center=[(left+right)/2,(top+bottom)/2], step=[(right-left)/10,(bottom-top)/10];
  for (let pass=0;pass<3;pass++) {
    for (let x=-5;x<=5;x++) for (let y=-5;y<=5;y++) evaluate([center[0]+x*step[0],center[1]+y*step[1]]);
    if (best) center=best;
    step=step.map(size=>size/4);
  }
  return best && {longitude:best[0],latitude:best[1]};
}

export const isLivingAreaDistrict = entity => Boolean(entity?.isAdministrative && ['city','special_ward','ward','town','village'].includes(entity.kind));

export function directlyUnder(row,parentId) {
  const parents=row.parents || (row.parentId ? [{id:row.parentId}] : []);
  return parents.length===1 && (typeof parents[0]==='string' ? parents[0] : parents[0]?.id)===parentId;
}

export function selectLivingAreaMembers(rows,{adminNodeId,geometry,targetId}) {
  const eligible=rows.filter(row=>row.adminNodeId===adminNodeId && directlyUnder(row,adminNodeId) &&
    !row.isAdministrative && !row.isNavigation && !row.browseOnly);
  const candidates=[], special=[];
  for (const row of eligible) {
    if (row.id===targetId || !livingAreaContains(geometry,row.coordinates)) continue;
    const type=row.typeId || row.materialTypeId || row.classificationId || row.typePathIds?.at(-1);
    const protectedMember=row.livingAreaRole || isLivingBeltType(type) ||
      (type==='IN_C000346' ||
        row.kind==='station' && (capitalBroadHub(row) || capitalStationLineCount(row)>=5));
    (protectedMember ? special : candidates).push(row);
  }
  return {total:eligible.length,candidates,special};
}

export function releasedLivingAreaMembers(rows,{geometry,areaId,adminNodeId}) {
  return rows.filter(row=>row.livingAreaSourceAdminId===adminNodeId && directlyUnder(row,areaId) &&
    validPoint(pointOf(row.coordinates)) && !livingAreaContains(geometry,row.coordinates));
}

export function withLivingAreaParentFallback(record, activeWorkPlaces) {
  if (!activeWorkPlaces || !record?.livingAreaSourceAdminId || !record.parentId?.startsWith('@work:') || activeWorkPlaces.has(record.parentId)) return record;
  return {...record,parentId:record.livingAreaSourceAdminId,parentMembershipKind:null,parentIsNavigation:false};
}

export function livingAreaMembershipChanges({adminNodeId,adoptIds=[],releaseIds=[]},areaId) {
  return [
    ...adoptIds.map(id=>({id,parentId:areaId,livingAreaSourceAdminId:adminNodeId})),
    ...releaseIds.map(id=>({id,parentId:adminNodeId,livingAreaSourceAdminId:null})),
  ];
}
