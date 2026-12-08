// LJ-R61C-ROUTE-GEOMETRY: the overlay follows the selected journey in traversal order.
const overlays = new WeakMap();
const empty = () => ({paths:[],transfers:[],segments:[],minutes:null,durationLabel:'',labelPoint:null});
const cleared = empty();
const pointOK = p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
const usablePath = path => Array.isArray(path?.points) && path.points.length > 1 && path.points.every(pointOK);
const samePoint = (a,b) => a && b && a[0] === b[0] && a[1] === b[1];
const ride = kind => kind === 'rail' || kind === 'flight';

function distance(a,b) {
  return Math.hypot((b[0]-a[0])*Math.cos((a[1]+b[1])*Math.PI/360),b[1]-a[1]);
}

// Walk each polyline separately. A gap between sections never counts as a drawn connection.
function midpoint(paths) {
  const lengths = paths.map(({points}) => {
    let length = 0;
    for (let i=1;i<points.length;i++) length += distance(points[i-1],points[i]);
    return length;
  });
  let remaining = lengths.reduce((sum,n) => sum+n,0)/2;
  for (const [i,{points}] of paths.entries()) {
    if (remaining > lengths[i]) { remaining -= lengths[i]; continue; }
    for (let j=1;j<points.length;j++) {
      const a = points[j-1], b = points[j], length = distance(a,b);
      if (remaining <= length) {
        const t = length ? remaining/length : 0;
        return [a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])];
      }
      remaining -= length;
    }
    return points.at(-1);
  }
  return null;
}

function stepPaths(step) {
  const paths = (step.paths || []).filter(usablePath).map(path => ({
    kind:step.kind, points:path.points, schematic:Boolean(path.schematic),
  }));
  if (paths.length || step.kind === 'rail') return paths;
  const a = step.from?.point, b = step.to?.point;
  return pointOK(a) && pointOK(b) && !samePoint(a,b) ? [{kind:step.kind,points:[a,b],schematic:true}] : [];
}

export function buildTransitRouteOverlay(estimate) {
  if (!estimate?.ok || estimate.mode !== 'public_transit' || !estimate.railPath) return cleared;
  if (overlays.has(estimate)) return overlays.get(estimate);
  const result = empty(), rail = estimate.railPath, sections = [];
  let previous = null;
  for (const step of rail.routeSteps || []) {
    const paths = stepPaths(step), from = step.from, to = step.to;
    result.paths.push(...paths);
    const change = ride(previous?.kind) && ride(step.kind) && previous.lineId !== step.lineId;
    if ((step.kind === 'transfer' || change) && pointOK(from?.point)) {
      const label = step.kind === 'transfer' && to?.label && from.label !== to.label
        ? from.label+' → '+to.label : from.label;
      result.transfers.push({...from,label:label || '换乘',stationName:from.label});
    }
    if (change && step.changeSeconds > 0) sections.push({label:'换乘',seconds:step.changeSeconds,point:from?.point,paths:[]});
    let section = sections.at(-1);
    if (step.kind !== 'rail' || previous?.kind !== 'rail' || previous.lineId !== step.lineId) {
      section = {label:step.label,seconds:0,point:from?.point,paths:[]};
      sections.push(section);
    }
    section.seconds = Number.isFinite(step.seconds) ? section.seconds + step.seconds + (step.waitSeconds || 0) : null;
    section.paths.push(...paths);
    previous = step;
  }
  if (!rail.routeSteps) {
    for (const item of rail.displayPaths || rail.geometryPaths || []) {
      const path = Array.isArray(item) ? {points:item} : item;
      if (usablePath(path)) result.paths.push({kind:path.kind || 'rail',points:path.points,schematic:Boolean(path.schematic)});
    }
  }
  for (const section of sections) {
    const point = midpoint(section.paths) || section.point;
    if (pointOK(point)) {
      result.segments.push({label:section.label,minutes:Number.isFinite(section.seconds) ? Math.round(section.seconds/60) : null,point});
    }
  }
  result.labelPoint = midpoint(result.paths) || result.segments[0]?.point || null;
  if (Number.isFinite(estimate.minutes)) {
    result.minutes = estimate.minutes;
    result.durationLabel = (estimate.hasUntimedAccess ? '站间约 ' : '全程约 ')+estimate.minutes+' 分钟';
  }
  overlays.set(estimate,result);
  return result;
}
