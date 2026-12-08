// Render the sealed railway tracks at their published visibility levels in each regional view.
export function createRegionalRailView(index, records) {
  const sources = index.geo2Offline || {}, projection = index.projection;
  const cache = new Map();
  function layerRows(specs, layer) {
    return Promise.all(specs.flatMap(spec => (spec?.resources || []).filter(r => r.layer === layer).map(records))).then(parts => parts.flat());
  }
  async function build(id) {
    const specs = [sources.common, sources[id]];
    const [tracks, lines, policies] = await Promise.all([
      layerRows(specs, 'rail-tracks'), layerRows(specs, 'rail-lines'), layerRows([sources.common], 'visibility'),
    ]);
    const policy = policies[0] || {}, levels = new Map();
    function admit(rawId, level) {
      const trackId = rawId.replace(/^-/, '');
      levels.set(trackId, Math.min(levels.get(trackId) ?? Infinity, level));
    }
    for (const line of lines) for (const track of line.tracks || []) admit(track, policy.lineLevels?.[line.id] ?? 3);
    for (const corridor of policy.corridors || []) for (const track of corridor.tracks) admit(track, corridor.level);
    for (const track of policy.routeOnlyTracks || []) levels.set(track, 4);
    const rows = new Map();
    for (const track of tracks) {
      if (rows.has(track.id) || !track.xy?.length || levels.get(track.id) === 4) continue;
      const b = [Infinity,Infinity,-Infinity,-Infinity];
      const d = track.xy.map(([lon,lat],i) => {
        const x = lon * projection.xScale + projection.xOffset, y = lat * projection.yScale + projection.yOffset;
        b[0] = Math.min(b[0],x); b[1] = Math.min(b[1],y); b[2] = Math.max(b[2],x); b[3] = Math.max(b[3],y);
        return (i ? 'L' : 'M') + x.toFixed(2) + ',' + y.toFixed(2);
      }).join('');
      rows.set(track.id,{id:track.id,b,d,level:levels.get(track.id) ?? 3});
    }
    return [...rows.values()];
  }
  async function visible(id, bounds, level) {
    if (!projection?.xScale || !sources[id]) return [];
    if (!cache.has(id)) {
      const pending = build(id);
      cache.set(id,pending);
      if (cache.size > 2) cache.delete(cache.keys().next().value);
      pending.catch(() => { if (cache.get(id) === pending) cache.delete(id); });
    }
    return (await cache.get(id)).filter(({b,level:minimum}) => minimum <= level &&
      b[0] <= bounds[2] && b[2] >= bounds[0] && b[1] <= bounds[3] && b[3] >= bounds[1]);
  }
  visible.clear = () => cache.clear();
  return visible;
}
