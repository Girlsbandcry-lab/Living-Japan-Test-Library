import transit from './legacy/transit-time.js';

// LJ-PERSONAL-RAIL-20261124: one effective set of adjacent stops drives editing, drawing and routing.
export const stopPair = (a, b) => JSON.stringify(a < b ? [a, b] : [b, a]);
// Ordinary rail reference, 42 km/h plus 30 seconds at a stop, minimum 90 seconds.
export const roughRailSeconds = (a, b) => Math.max(90, Math.round((transit.haversineKm(a, b) / 42) * 3600 + 30));
const sectionEdges = (section) =>
  section.stops
    .slice(1)
    .map((id, i) => [section.stops[i], id])
    .concat(section.closed && section.stops.length > 2 ? [[section.stops.at(-1), section.stops[0]]] : []);
const clone = (value) => structuredClone(value);

export function baseSections(edges) {
  const incident = new Map(),
    links = new Map();
  for (const edge of edges) {
    const a = edge.fromStationId,
      b = edge.toStationId;
    if (a === b) continue;
    const key = stopPair(a, b);
    if (!links.has(key)) {
      links.set(key, []);
      for (const [id, other] of [
        [a, b],
        [b, a],
      ]) {
        if (!incident.has(id)) incident.set(id, new Set());
        incident.get(id).add(other);
      }
    }
    links.get(key).push(edge.edgeId);
  }
  const used = new Set(),
    sections = [];
  function walk(first, next) {
    const stops = [first],
      removedEdges = [];
    let from = first,
      to = next;
    while (!used.has(stopPair(from, to))) {
      const key = stopPair(from, to);
      used.add(key);
      removedEdges.push(...links.get(key));
      stops.push(to);
      if (to === first || incident.get(to).size !== 2) break;
      const following = [...incident.get(to)].find((id) => id !== from);
      from = to;
      to = following;
    }
    const closed = stops.length > 2 && stops[0] === stops.at(-1);
    if (closed) stops.pop();
    const id = removedEdges.slice().sort()[0];
    sections.push({ id, stops, closed, removedEdges, minutes: {} });
  }
  const ids = [...incident.keys()].sort();
  for (const first of [...ids.filter((id) => incident.get(id).size !== 2), ...ids]) {
    for (const next of [...incident.get(first)].sort()) if (!used.has(stopPair(first, next))) walk(first, next);
  }
  return sections;
}

export function normalizeRailLineEdits(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('个人电车线路资料格式有误');
  const lines = {};
  for (const [id, line] of Object.entries(value)) {
    if (!line || line.id !== id || !Array.isArray(line.sections) || !line.name?.trim())
      throw new Error('个人电车线路缺少名称或站序');
    for (const section of line.sections) {
      if (
        !section.id ||
        !Array.isArray(section.stops) ||
        !Array.isArray(section.removedEdges) ||
        section.stops.some((stop) => typeof stop !== 'string' || !stop) ||
        new Set(section.stops).size !== section.stops.length ||
        Object.values(section.minutes || {}).some((v) => !Number.isFinite(v) || v <= 0)
      )
        throw new Error('线路站序或区间分钟数有误');
    }
    lines[id] = clone(line);
  }
  return lines;
}

const railGroupCode = row => String(row.railGroup || '').match(/^mlit-station-(\d+)$/)?.[1];

export function stationFromPlace(row) {
  if (!row) return null;
  const point = Array.isArray(row.coordinates)
    ? { longitude: row.coordinates[0], latitude: row.coordinates[1] }
    : row.coordinates || row;
  if (!Number.isFinite(point.longitude) || !Number.isFinite(point.latitude)) return null;
  const group = railGroupCode(row) || row.officialRail?.sourceGroupCodes?.[0];
  const stationId = group ? 'n02_station_' + group : row.mapStationId || row.stationId || row.id;
  if (!stationId) return null;
  return {
    stationId,
    label: row.name || row.label || stationId,
    longitude: point.longitude,
    latitude: point.latitude,
    placeId: row.id,
    regionId: row.regionId || { 11: 'saitama', 12: 'chiba', 13: 'tokyo', 14: 'kanagawa' }[row.regionCode] || '',
    aliases: [row.id].filter(Boolean),
  };
}

// LJ-RAIL-LOCAL-LABEL · 只有没有对应地点的线路站，才允许由线路本身提供搜索名。
export async function unlinkedRailStops(model,catalog) {
  const pins = await catalog.mapStationChoices();
  const stationId = group=>model.canonicalStop({stationId:'n02_station_'+group}).stationId;
  const mapped = new Set(pins.map(railGroupCode).filter(Boolean).map(stationId));
  const local = [...model.stations.values()].filter(stop=>!stop.placeId && !mapped.has(stop.stationId));
  // 同一地点可含多个站号。名称仅缩小待读表范围，第二站号也须由地点记录核实。
  const labels = new Set(local.map(stop=>stop.label));
  for (const pin of pins) {
    if (!labels.has(pin.name)) continue;
    const place = await catalog.resolveTerrain(pin.id);
    for (const group of place?.officialRail?.sourceGroupCodes || []) mapped.add(stationId(group));
  }
  return local.filter(stop=>!mapped.has(stop.stationId));
}

const degrees = (meters, base) => {
  const x = (meters[0] + base[0]) / 6378137,
    y = (meters[1] + base[1]) / 6378137;
  return [(x * 180) / Math.PI, ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI];
};

export function personalMapRailways(originalRails, personalRailways, project) {
  if (!personalRailways.length) return originalRails;
  const matches = (row, line) =>
    line.operator && row.operators?.includes(line.operator) && row.originalNames?.includes(line.originalName);
  const retained = originalRails.filter((row) => !personalRailways.some((line) => matches(row, line)));
  for (const line of personalRailways) {
    const original = originalRails.find((row) => matches(row, line));
    for (const [i, path] of line.paths.entries()) {
      const points = path.points.map(project).filter(Boolean);
      if (points.length < 2) continue;
      retained.push({
        id: 'personal-map:' + line.id + ':' + i,
        n: line.name === line.originalLabel && original?.n ? original.n : line.name,
        c: original?.c || '#4978a3',
        railTier: original?.railTier || 'local',
        d: points.map(([x, y], index) => (index ? 'L' : 'M') + x.toFixed(2) + ',' + y.toFixed(2)).join(' '),
        schematic: path.schematic,
      });
    }
  }
  return retained;
}

export function createRailLineModel(data, edits = {}, effectivePlaces = []) {
  const baseLines = new Map(data.railNetwork.lines.map((line) => [line.lineId, line]));
  const stations = new Map(data.stationAnchors.map((row) => [row.stationId, row]));
  const stationAliases=new Map();
  for(const station of stations.values()){
    for(const alias of [station.railStationId,station.mapStationId,...(station.aliases||[])].filter(Boolean))
      stationAliases.set(alias,station.stationId);
  }
  function canonicalStop(stop){
    if(!stop)return null;
    const id=stations.has(stop.stationId)?stop.stationId:stationAliases.get(stop.stationId)||stop.stationId;
    return id===stop.stationId?stop:{...stop,stationId:id,aliases:[...new Set([...(stop.aliases||[]),stop.stationId])]};
  }
  const baseEdges = new Map(),
    pairEdges = new Map();
  for (const edge of data.railNetwork.edges) {
    if (!baseEdges.has(edge.lineId)) baseEdges.set(edge.lineId, []);
    baseEdges.get(edge.lineId).push(edge);
    const pair = stopPair(edge.fromStationId, edge.toStationId);
    if (!pairEdges.has(pair)) pairEdges.set(pair, []);
    pairEdges.get(pair).push(edge);
  }
  function addStation(stop, override = false) {
    stop=canonicalStop(stop);
    if (!stop) return;
    const old = stations.get(stop.stationId);
    if (!old || override)
      stations.set(stop.stationId, {
        ...old,
        ...stop,
        aliases: [...new Set([...(old?.aliases || []), ...(stop.aliases || [])])],
      });
    else if (stop.placeId)
      stations.set(stop.stationId, {
        ...old,
        label: stop.label || old.label,
        placeId: stop.placeId,
        longitude: stop.longitude,
        latitude: stop.latitude,
        aliases: [...new Set([...(old.aliases || []), ...(stop.aliases || [])])],
      });
  }
  for (const line of Object.values(edits)) for (const stop of Object.values(line.stations || {})) addStation(stop);
  for (const place of effectivePlaces) addStation(stationFromPlace(place), true);
  const removed = new Set(),
    added = [],
    editedRailways = [],
    roughEdges = new Set(),
    pathsByEdge = new Map();
  function sectionsFor(id) {
    const record = edits[id],
      sections = baseSections(baseEdges.get(id) || []);
    return record
      ? [...sections.filter((s) => !record.sections.some((p) => p.id === s.id)), ...record.sections].sort((a, b) =>
          a.id.localeCompare(b.id),
        )
      : sections;
  }
  function sourceEdge(id, a, b) {
    const matches = pairEdges.get(stopPair(a, b)) || [];
    return matches.find((e) => e.lineId === id) || matches[0];
  }
  const stationPath = (a, b) =>
    [stations.get(a), stations.get(b)].filter(Boolean).map((s) => [s.longitude, s.latitude]);
  for (const record of Object.values(edits)) {
    const original = baseLines.get(record.id);
    baseLines.set(record.id, {
      ...original,
      lineId: record.id,
      label: record.name,
      nameJa: original?.nameJa || record.name,
    });
    const property = {
      id: record.id,
      name: record.name,
      operator: original?.operatorNameJa,
      originalName: original?.nameJa,
      originalLabel: original?.label,
      paths: [],
    };
    const sectionRows = sectionsFor(record.id);
    const changedIds = new Set(record.sections.map((s) => s.id));
    for (const section of sectionRows) {
      if (changedIds.has(section.id)) for (const id of section.removedEdges) removed.add(id);
      for (const [a, b] of sectionEdges(section)) {
        const source = sourceEdge(record.id, a, b),
          stopA = stations.get(a),
          stopB = stations.get(b);
        if (!stopA || !stopB) continue;
        const pair = stopPair(a, b),
          manual = section.minutes?.[pair];
        const km = source?.trackDistanceKm ?? transit.haversineKm(stopA, stopB);
        const rough = !manual && !source?.referenceTravelSeconds;
        const seconds = manual
          ? Math.round(manual * 60)
          : source?.referenceTravelSeconds || roughRailSeconds(stopA, stopB);
        let track = source?.trackPointPath || [];
        if (source?.fromStationId !== a) track = track.toReversed();
        const geo =
          track.length && data.projection?.originEpsg3857Metres
            ? track.map((p) => degrees(p, data.projection.originEpsg3857Metres))
            : stationPath(a, b);
        property.paths.push({ points: geo, schematic: !track.length });
        if (!changedIds.has(section.id)) continue;
        const edgeId = 'personal:' + record.id + ':' + pair;
        if (rough) roughEdges.add(edgeId);
        pathsByEdge.set(edgeId, { points: geo, schematic: !track.length, from: a });
        added.push({
          ...(source || {}),
          edgeId,
          kind: 'rail_adjacent',
          lineId: record.id,
          fromStationId: a,
          toStationId: b,
          trackDistanceKm: km,
          referenceTravelSeconds: Math.max(1, seconds),
          trackPointPath: track,
        });
      }
    }
    editedRailways.push(property);
  }
  const edges = [...data.railNetwork.edges.filter((e) => !removed.has(e.edgeId)), ...added];
  const byEdgeId = new Map(edges.map((edge) => [edge.edgeId, edge]));
  function routePaths(path) {
    if (!path?.edgeIds?.some((id) => pathsByEdge.has(id))) return null;
    const traversals = path.routeSteps?.filter(step => step.kind !== 'access');
    return path.edgeIds.map((id, i) => {
      const edited = pathsByEdge.get(id), from = path.stationIds[i];
      if (edited) return {
        routeIndex: i, points: edited.from === from ? edited.points : edited.points.toReversed(), schematic: edited.schematic,
      };
      if (traversals) {
        const points = traversals[i].paths[0]?.points;
        return points ? {routeIndex:i,points,schematic:false} : null;
      }
      const edge = byEdgeId.get(id);
      if (!edge?.trackPointPath?.length || !data.projection?.originEpsg3857Metres) return null;
      const points = edge.trackPointPath.map((p) => degrees(p, data.projection.originEpsg3857Metres));
      return {routeIndex:i,points:edge.fromStationId === from ? points : points.toReversed(),schematic:false};
    }).filter(Boolean);
  }
  return {
    stations,canonicalStop,
    editedRailways,
    roughEdges,
    routePaths,
    sectionsFor,
    sourceEdge,
    lines: [...baseLines.values()],
    data: {
      ...data,
      stationAnchors: [...stations.values()],
      railNetwork: { ...data.railNetwork, lines: [...baseLines.values()], edges },
    },
  };
}
