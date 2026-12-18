import transit from './legacy/transit-time.js';

// LJ-PERSONAL-RAIL-20261124: one effective set of adjacent stops drives editing, drawing and routing.
export const stopPair = (a, b) => JSON.stringify(a < b ? [a, b] : [b, a]);
const validBends = points => Array.isArray(points) && points.every(point =>
  Array.isArray(point) && point.length === 2 && point.every(Number.isFinite) &&
  Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90);
function directed(points,a,b) {
  const copy = points.map(point => point.slice());
  return a < b ? copy : copy.reverse();
}
export function railBends(section,a,b) {
  return directed(section.bends?.[stopPair(a,b)] || [],a,b);
}
export function setRailBends(section,a,b,points) {
  if (!validBends(points)) throw new Error('线路折点坐标无效');
  const key = stopPair(a,b);
  if (points.length) (section.bends ||= {})[key] = directed(points,a,b);
  else if (section.bends) {
    delete section.bends[key];
    if (!Object.keys(section.bends).length) delete section.bends;
  }
}
// Ordinary rail reference, 42 km/h plus 30 seconds at a stop, minimum 90 seconds.
const travelSeconds = km => Math.max(90, Math.round((km / 42) * 3600 + 30));
export const roughRailSeconds = (a, b) => travelSeconds(transit.haversineKm(a,b));
function drawnDistance(from,via,to) {
  let previous = from, km = 0;
  for (const [longitude,latitude] of via) {
    const next = {longitude,latitude};
    km += transit.haversineKm(previous,next);
    previous = next;
  }
  return km + transit.haversineKm(previous,to);
}
const sectionEdges = (section) =>
  section.stops
    .slice(1)
    .map((id, i) => [section.stops[i], id])
    .concat(section.closed && section.stops.length > 2 ? [[section.stops.at(-1), section.stops[0]]] : []);
const clone = (value) => structuredClone(value);

export function baseSections(edges) {
  const byId=new Map(edges.map(edge=>[edge.edgeId,edge]));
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
    const firstEdge=byId.get(removedEdges[0]);
    const oneWay=Boolean(firstEdge?.oneWayFrom) && removedEdges.every(key=>byId.get(key).oneWayFrom);
    if (oneWay && firstEdge.oneWayFrom!==stops[0]) stops.reverse();
    sections.push({ id, stops, closed, removedEdges, minutes: {}, ...(oneWay ? {oneWay:true} : {}) });
  }
  const ids = [...incident.keys()].sort();
  for (const first of [...ids.filter((id) => incident.get(id).size !== 2), ...ids]) {
    for (const next of [...incident.get(first)].sort()) if (!used.has(stopPair(first, next))) walk(first, next);
  }
  return sections;
}

export function normalizeRailLineEdits(value = {}, {draft = false} = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('个人电车线路资料格式有误');
  const lines = {};
  for (const [id, line] of Object.entries(value)) {
    if (!line || line.id !== id || !Array.isArray(line.sections) || typeof line.name !== 'string' || (!draft && !line.name.trim()))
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
      if (section.bends !== undefined && (!section.bends || typeof section.bends !== 'object' ||
          Array.isArray(section.bends) || !Object.values(section.bends).every(validBends)))
        throw new Error('线路折点坐标无效');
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
  const personal = row.userCreated || row.personalPlace && !row.builtinStationLocked;
  const stationId = personal ? row.id : group ? 'n02_station_' + group : row.mapStationId || row.stationId || row.id;
  if (!stationId) return null;
  return {
    stationId,
    label: row.name || row.label || stationId,
    longitude: point.longitude,
    latitude: point.latitude,
    placeId: row.id,
    ...(personal ? {personal:true,linkedStationId:row.mapStationId || null} : {}),
    regionId: row.regionId || { 11: 'saitama', 12: 'chiba', 13: 'tokyo', 14: 'kanagawa' }[row.regionCode] || '',
    aliases: [row.id].filter(Boolean),
  };
}

// LJ-RAIL-LOCAL-LABEL · 只有没有对应地点的线路站，才允许由线路本身提供搜索名。
export async function unlinkedRailStops(model,catalog) {
  const pins = await catalog.mapStationChoices?.() || [];
  const stationId = group=>model.canonicalStop({stationId:'n02_station_'+group}).stationId;
  const mapped = new Set(pins.map(railGroupCode).filter(Boolean).map(stationId));
  const local = [...model.stations.values()].filter(stop=>!stop.networkOnly && !stop.placeId && !mapped.has(stop.stationId));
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
  const active=personalRailways.filter(line=>!line.keepBase);
  if (!active.length) return originalRails;
  const matches = (row, line) =>
    line.operator && row.operators?.includes(line.operator) && row.originalNames?.includes(line.originalName);
  const retainedBranches=[];
  const retained = originalRails.filter(row=>{
    const changes=active.filter(line=>matches(row,line));
    if (!changes.length) return true;
    const rest=row.originalNames.filter(name=>!changes.some(line=>line.originalName===name));
    if (!rest.length) return false;
    const siblings=rest.map(name=>changes[0].parallelPaths?.(name));
    if (!siblings.every(paths=>paths?.length)) return true;
    retainedBranches.push({id:'retained:'+row.id,name:row.n,originalRail:row,paths:siblings.flat()});
    return false;
  });
  for (const line of [...active,...retainedBranches]) {
    const original = line.originalRail || originalRails.find((row) => matches(row, line));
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

export function createRailLineModel(data, edits = {}, effectivePlaces = [], resolveStation) {
  const baseLines = new Map(data.railNetwork.lines.map((line) => [line.lineId, line]));
  const builtinIds = new Set(baseLines.keys());
  const stations = new Map(data.stationAnchors.map((row) => [row.stationId, row]));
  const stationAliases=new Map();
  for(const station of stations.values()){
    for(const alias of [station.railStationId,station.mapStationId,...(station.aliases||[])].filter(Boolean))
      stationAliases.set(alias,station.stationId);
  }
  function canonicalStop(stop){
    if(!stop)return null;
    if (stop.personal) return stop;
    const id=stations.has(stop.stationId) ? stop.stationId :
      stationAliases.get(stop.stationId) || resolveStation?.(stop) || stop.stationId;
    return id===stop.stationId?stop:{...stop,stationId:id,aliases:[...new Set([...(stop.aliases||[]),stop.stationId])]};
  }
  const activeEdges = new Map(data.railNetwork.edges.map(edge=>[edge.edgeId,edge]));
  const active = {};
  for (const [id,record] of Object.entries(edits)) {
    const official = record.builtin || record.sections.some(section=>section.removedEdges.length)
      || /^(?:rail_[0-9a-f]{12}|l[0-9a-f]{13})$/.test(id);
    if (official && !builtinIds.has(id)) continue;
    active[id] = !official ? record : {...record, sections:record.sections.filter(section=>
      section.removedEdges.every(edge=>activeEdges.has(edge)))};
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
    if (stop.placeId && !stop.personal) stationAliases.set(stop.placeId,stop.stationId);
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
  for (const line of Object.values(active)) for (const stop of Object.values(line.stations || {})) addStation(stop);
  for (const place of effectivePlaces) addStation(stationFromPlace(place), true);
  // The chosen place stays in the saved station order. Only the live transfer point follows an explicit link.
  const byPlace=new Map();
  for (const row of stations.values()) if (row.placeId) byPlace.set(row.placeId,row);
  function transferStop(id) {
    let row=stations.get(id) || byPlace.get(id);
    if (!row?.linkedStationId) return row;
    const chain=[];
    while (row?.linkedStationId) {
      const cycle=chain.indexOf(row);
      if (cycle!==-1) return chain.slice(cycle).sort((a,b)=>a.stationId.localeCompare(b.stationId))[0];
      chain.push(row);
      const next=byPlace.get(row.linkedStationId) || stations.get(row.linkedStationId);
      if (!next) break;
      row=next;
    }
    return row;
  }
  const removed = new Set(),
    added = [],
    editedRailways = [],
    roughEdges = new Set(),
    pathsByEdge = new Map();
  function sectionsFor(id) {
    const record = active[id], edges = baseEdges.get(id) || [];
    if (!record?.sections.length) return baseSections(edges);
    // A line can extend when another region is enabled. Retain every unedited interval.
    const covered = new Set(record.sections.flatMap(section=>section.removedEdges));
    return [...baseSections(edges.filter(edge=>!covered.has(edge.edgeId))), ...record.sections]
      .sort((a,b)=>a.id.localeCompare(b.id));
  }
  function sourceEdge(id, a, b) {
    const matches = pairEdges.get(stopPair(a, b)) || [];
    return matches.find((e) => e.lineId === id) || matches[0];
  }
  function interval(lineId,section,a,b,stops=stations) {
    const from=stops.get(a), to=stops.get(b), via=railBends(section,a,b);
    const prior=sourceEdge(lineId,a,b);
    const source=via.length && prior?.lineId!==lineId ? null : prior;
    const manual=section.minutes?.[stopPair(a,b)];
    if (![from?.longitude,from?.latitude,to?.longitude,to?.latitude].every(Number.isFinite)) {
      const seconds=manual ? Math.max(1,Math.round(manual*60)) : source?.referenceTravelSeconds || 0;
      return {leg:{points:[],seconds,rough:false,schematic:true}};
    }
    const km=via.length ? drawnDistance(from,via,to) : source?.trackDistanceKm ?? transit.haversineKm(from,to);
    const rough=!manual && !source?.referenceTravelSeconds;
    const seconds=manual ? Math.max(1,Math.round(manual*60)) : source?.referenceTravelSeconds || travelSeconds(km);
    const forward=source?.fromStationId===a;
    let track=via.length ? [] : source?.trackPointPath || [];
    if (!forward) track=track.toReversed();
    const path=via.length ? null : source?.geometry?.();
    const points=path?.length ? (forward ? path : path.toReversed()) :
      track.length && data.projection?.originEpsg3857Metres
        ? track.map(p=>degrees(p,data.projection.originEpsg3857Metres))
        : [[from.longitude,from.latitude],...via,[to.longitude,to.latitude]];
    const schematic=!via.length && !track.length && !path?.length;
    return {leg:{points,seconds,rough,schematic},source,manual,km,track,drawn:via.length>0};
  }
  const leg=(lineId,section,a,b,stops)=>interval(lineId,section,a,b,stops).leg;
  for (const record of Object.values(active)) {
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
      networkId: original?.networkId,
      paths: [],
    };
    const sectionRows = sectionsFor(record.id);
    const changedIds = new Set(record.sections.map((s) => s.id));
    for (const section of sectionRows) {
      if (changedIds.has(section.id)) for (const id of section.removedEdges) removed.add(id);
      const originalEdges=section.removedEdges.map(id=>activeEdges.get(id)).filter(Boolean);
      const branch=originalEdges[0]?.localService;
      const sameService=branch && originalEdges.every(row=>row.localService===branch);
      const oneWay=originalEdges.length && originalEdges.every(row=>row.oneWayFrom);
      for (const [a, b] of sectionEdges(section)) {
        if (!stations.has(a) || !stations.has(b)) continue;
        const {leg:{points:geo,seconds,rough,schematic},source,manual,km,track,drawn}=interval(record.id,section,a,b);
        if (!geo.length) continue;
        property.paths.push({ points: geo, schematic });
        if (!changedIds.has(section.id)) continue;
        const edgeId = 'personal:' + record.id + ':' + stopPair(a,b);
        if (rough) roughEdges.add(edgeId);
        pathsByEdge.set(edgeId, { points: geo, schematic, from: a });
        added.push({
          ...(source || {}),
          edgeId,
          kind: 'rail_adjacent',
          manual: Boolean(manual),
          drawn,
          localService: sameService ? branch : null,
          oneWayFrom: oneWay ? a : null,
          lineId: record.id,
          fromStationId: a,
          toStationId: b,
          trackDistanceKm: km,
          referenceTravelSeconds: seconds,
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
    stations,canonicalStop,builtinIds,transferStop,leg,
    changes:{added,removed,pathsByEdge,records:active},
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
