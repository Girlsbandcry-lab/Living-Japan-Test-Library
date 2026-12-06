// LJ-R25-ROAD-INK: both strokes follow the same real road; all edges precede all cores at junctions.
const widthStops = [[24, 2.5, 1.2], [45, 5, 3.4], [155, 9, 6.8], [620, 12, 9.2]];

function streetWidths(scale) {
  for (let i = 1; i < widthStops.length; i++) {
    const [hi, outer, inner] = widthStops[i];
    if (scale > hi) continue;
    const [lo, lastOuter, lastInner] = widthStops[i - 1];
    const t = Math.log(scale / lo) / Math.log(hi / lo);
    return [lastOuter + t * (outer - lastOuter), lastInner + t * (inner - lastInner)];
  }
  return widthStops.at(-1).slice(1);
}

export function paintCapitalStreets(roads, scale, palette, drawPath) {
  const weight = k => k === 'te' ? 0.8 : k === 'se' ? 0.9 : 1;
  const local = [], major = [];
  for (const road of roads) {
    if (road.id?.startsWith('local:')) {
      if (scale >= 18) local.push(road);
    } else major.push(road);
  }
  if (scale < 24) {
    for (const road of local) drawPath(road, null, palette.localStreetEdge, 0.9);
    for (const road of major) drawPath(road, null, palette.street, 1.5 * weight(road.k));
    return;
  }
  const [outer, inner] = streetWidths(scale);
  for (const road of local) drawPath(road, null, palette.localStreetEdge, outer * 0.6);
  for (const road of major) drawPath(road, null, palette.streetEdge, outer * weight(road.k));
  for (const road of local) drawPath(road, null, palette.streetCore, inner * (2 / 3.4));
  for (const road of major) drawPath(road, null, palette.streetCore, inner * weight(road.k));
}
