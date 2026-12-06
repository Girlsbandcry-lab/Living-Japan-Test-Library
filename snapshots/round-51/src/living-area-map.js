import { normalizeLivingAreaBoundary } from './living-area-draw.js';

// LJ-LIVING-AREA-MAP-20261101: navigation anchors stay separate from visible place coordinates.
export const isLivingArea = entity => ['large', 'small'].includes(entity?.livingAreaRole);
export const navigationCoordinates = entity => entity?.coordinates || (isLivingArea(entity) ? entity.displayAnchorCoordinates : null) || null;

// LJ-DISTRICT-AREA-GEOMETRY-20261118
export function livingAreaGeometryParts(entity, parts = []) {
  if (!isLivingArea(entity) || !entity.adminNodeId) return [];
  return parts.filter(part => part.adminNodeIds?.includes(entity.adminNodeId));
}

// Draw each display ring independently. A uniform distance step keeps very short
// cadastral edges from producing sharp hooks. The raw lookup path stays linear.
function displayRing(points, bounds) {
  const lengths = [];
  const [ox, oy] = points[0];
  let perimeter = 0, twiceArea = 0;
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1], [u, v] = points[i];
    const length = Math.hypot(u - x, v - y);
    lengths.push(length);
    perimeter += length;
    twiceArea += (x - ox) * (v - oy) - (u - ox) * (y - oy);
  }
  if (!perimeter || !twiceArea) return '';
  const width = Math.abs(twiceArea) / perimeter;
  const count = Math.max(16, Math.min(2048, points.length * 2, Math.ceil(perimeter / (width * 0.3))));
  const samples = [];
  let edge = 0, start = 0;
  for (let i = 0; i < count; i++) {
    const distance = i * perimeter / count;
    while (edge < lengths.length - 1 && start + lengths[edge] <= distance) {
      start += lengths[edge++];
    }
    const t = (distance - start) / lengths[edge];
    const a = points[edge], b = points[edge + 1];
    samples.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
  }
  const midpoint = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let from = midpoint(samples[count - 1], samples[0]);
  const commands = ['M' + from];
  for (let i = 0; i < count; i++) {
    const control = samples[i], to = midpoint(control, samples[(i + 1) % count]);
    commands.push('Q' + control + ' ' + to);
    for (let axis = 0; axis < 2; axis++) {
      const a = from[axis], b = control[axis], c = to[axis];
      const t = (a - b) / (a - 2 * b + c);
      const peak = t > 0 && t < 1 ? (1 - t) ** 2 * a + 2 * t * (1 - t) * b + t ** 2 * c : a;
      bounds[axis] = Math.min(bounds[axis], a, c, peak);
      bounds[axis + 2] = Math.max(bounds[axis + 2], a, c, peak);
    }
    from = to;
  }
  return commands.join('') + 'Z';
}

export function capitalAreaPresentation(area, written) {
  if (!area?.livingAreaRole && !['largeArea','smallArea'].includes(area?.mapPriority)) return null;
  if (written) return 'stage';
  const name = String(area.name || '').trim();
  if (!name || name.length > 5 || /[·・、/\s]/u.test(name)) return 'directory';
  const engineered = /[与及至之]|^(?:内陆|临海|旧|新)|(?:生活圈|临海部?|内陆部?|周边|一带|地域|地区|方面|沿线|界隈|扩散|站前|东口|西口|南口|北口|中央口|东侧|西侧|南侧|北侧|东部|西部|南部|北部|中部|南西|南东|北西|北东|[东西南北中]区?)$/u;
  return engineered.test(name) ? 'directory' : 'watermark';
}

export function createLivingAreaBoundaryReader({ parts, read, project }) {
  const districts = new Map();
  function district(part) {
    let pending = districts.get(part.path);
    if (pending) districts.delete(part.path);
    else pending = read(part.path).then(payload => new Map(payload.features.map(feature => [feature.id, feature])));
    districts.set(part.path, pending);
    if (districts.size > 4) districts.delete(districts.keys().next().value);
    return pending.catch(error => {
      if (districts.get(part.path) === pending) districts.delete(part.path);
      throw error;
    });
  }
  function boundary(feature, purpose) {
    // LJ-LIVING-AREA-DISPLAY: location highlights and fits the same generalised outline.
    const geometry = purpose === 'display' ? feature.displayGeometry ?? feature.geometry : feature.geometry;
    if (!['Polygon', 'MultiPolygon'].includes(geometry?.type)) return null;
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    const bounds = [Infinity, Infinity, -Infinity, -Infinity], paths = [];
    for (const rings of polygons) for (const ring of rings) {
      if (ring.length < 4) continue;
      const points = ring.map(([longitude, latitude]) => project({ longitude, latitude }));
      if (points.some(point => !point || !point.every(Number.isFinite))) continue;
      if (purpose === 'display' && feature.displayGeometry) {
        const path = displayRing(points, bounds);
        if (path) paths.push(path);
        continue;
      }
      paths.push(points.map(([x,y], i) => (i ? 'L' : 'M') + x + ',' + y).join('') + 'Z');
      for (const [x,y] of points) {
        bounds[0] = Math.min(bounds[0], x); bounds[1] = Math.min(bounds[1], y);
        bounds[2] = Math.max(bounds[2], x); bounds[3] = Math.max(bounds[3], y);
      }
    }
    return paths.length ? { id: feature.id, b: bounds, d: paths.join(' '), livingArea: true } : null;
  }
  return {
    async get(entity, { purpose } = {}) {
      if (isLivingArea(entity) && entity.boundaryGeometry) {
        const geometry = normalizeLivingAreaBoundary(entity.boundaryGeometry);
        if (geometry) return boundary({id:entity.id,geometry,displayGeometry:geometry}, purpose);
      }
      for (const part of livingAreaGeometryParts(entity, parts)) {
        const feature = (await district(part)).get(entity.id);
        if (feature) return boundary(feature, purpose);
      }
      return null;
    },
    clear() { districts.clear(); }
  };
}

export function livingAreaMapVisible(entity, viewport) {
  if (entity?.livingAreaRole === 'small') return false;
  if (entity?.livingAreaRole !== 'large') return true;
  const area = entity.livingAreaBounds;
  if (!Array.isArray(area) || area.length !== 4 || !area.every(Number.isFinite) || !viewport?.every(Number.isFinite)) return false;
  const areaSize = Math.max(0, area[2] - area[0]) * Math.max(0, area[3] - area[1]);
  const viewSize = (viewport[2] - viewport[0]) * (viewport[3] - viewport[1]);
  // Use the full area, not the clipped intersection: extreme close-ups must disappear too.
  const proportion = viewSize > 0 ? areaSize / viewSize : 0;
  return proportion >= 0.015 && proportion <= 1.5;
}
