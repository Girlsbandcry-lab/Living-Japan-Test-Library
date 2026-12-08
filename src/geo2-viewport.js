import { createRegionalRailView } from './geo2-rail-view.js';

// LJ-R59B-GEO2: read visible sealed geometry by package and viewport; the place directory owns all searchable names.
export function createGeo2Viewport(index, read) {
  const regions = index.geo2Offline || {};
  const cached = new Map();
  const intersects = (a, b) => !a || a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
  const inside = (a, b) => a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3];
  let last;
  const railView = createRegionalRailView(index, records);
  function check(signal) { if (signal?.aborted) throw new DOMException('Viewport superseded','AbortError'); }
  function records(resource) {
    const {path} = resource;
    if (cached.has(path)) {
      const value = cached.get(path);
      cached.delete(path); cached.set(path, value);
      return value;
    }
    const value = read(path.slice('data/national/'.length)).then(block => block.records);
    cached.set(path, value);
    if (cached.size > 12) cached.delete(cached.keys().next().value);
    value.catch(() => { if (cached.get(path) === value) cached.delete(path); });
    return value;
  }
  async function viewport(spec, bounds, mode, scale, signal) {
    const region = regions[spec?.packageId || spec?.code];
    if (!region || ['common','metro'].includes(spec.packageId)) return null;
    const showRoads = mode !== 'schem' && scale >= 5.2 && bounds[2] - bounds[0] < 300;
    const showWater = mode !== 'schem' && scale >= 0.6;
    const railLevel = scale < 0.13 ? 0 : scale < 1.5 ? 1 : scale < 18 ? 2 : 3;
    const key = JSON.stringify([spec.packageId, spec.code, mode, showRoads, showWater, railLevel]);
    if (last?.key === key && inside(bounds, last.bounds)) return last.value;
    const ix = (bounds[2] - bounds[0]) * 0.1, iy = (bounds[3] - bounds[1]) * 0.1;
    const area = [bounds[0]-ix,bounds[1]-iy,bounds[2]+ix,bounds[3]+iy];
    let roads;
    if (showRoads) {
      // The source grid addresses each physical roads block by its position in the sealed manifest.
      const gridIndex = region.resources.find(r => r.layer === 'cell-index');
      if (gridIndex) {
        const size = region.gridUnits || 16;
        roads = new Set((await records(gridIndex)).filter(([x,y]) => intersects([x*size,y*size,(x+1)*size,(y+1)*size],area)).map(row=>row[2]));
      }
    }
    const selected = showWater ? region.resources.filter(r => r.layer === 'water-green' && intersects(r.b,area)) : [];
    if (showRoads) selected.push(...region.resources.filter(r=>r.layer === 'roads').filter((r,i)=>(!roads || roads.has(i)) && intersects(r.b,area)));
    const hasRailOverlay = mode !== 'schem' && spec.overlayCoverage?.railwaysComplete && spec.overlayParts?.length;
    const result = {park:[], river:[], water:[], roads:[], railways:hasRailOverlay ? [] : await railView(spec.packageId,area,railLevel)};
    for (const resource of selected) {
      check(signal);
      for (const row of await records(resource)) {
        if (resource.layer === 'roads') {
          if (intersects(row.bounds,area)) result.roads.push(...row.roads);
        } else if (Object.hasOwn(result,row.k) && row.d && intersects(row.b,area)) result[row.k].push(row);
      }
    }
    check(signal);
    last = {key,bounds:area,value:result};
    return result;
  }
  viewport.clear = () => { cached.clear(); railView.clear(); last = null; };
  return viewport;
}
