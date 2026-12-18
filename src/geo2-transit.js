// LJ-R59B-GEO2-TRANSIT: ordered services, signed track geometry and explicit inter-pack transfers from the offline router.
import {foldSmartKey} from './smart-name-folding.js';
import {isRailStation} from './station-presentation.js';
import {cleanTrainServiceName} from './traffic-comment.js';
import {stationGroupIds} from '../data/rail-identity-links.js';
import {throughShinkansenServices} from '../data/shinkansen-through-services.js';

const kinds = new Set(['groups','platforms','lines','tracks','arcs','services','transferLinks','airports','flights']);
const bundleKeys = new WeakMap();
const compiled = new WeakMap();
let serial = 0;

export function geo2TransitVersion(fetcher) {
  const bundle = fetcher?.regionIndex?.geo2Offline;
  if (!bundle) return 0;
  if (!bundleKeys.has(bundle)) bundleKeys.set(bundle,++serial);
  return bundleKeys.get(bundle);
}

export function loadGeo2Transit(fetcher) {
  const version = geo2TransitVersion(fetcher);
  if (!version) return Promise.resolve(null);
  const prior = compiled.get(fetcher);
  if (prior?.version === version) return prior.promise;
  const regions = Object.values(fetcher.regionIndex.geo2Offline);
  const paths = new Map();
  for (const region of regions) for (const row of region.resources || []) {
    if (row.layer?.startsWith('rail-') && kinds.has(row.layer.slice(5))) paths.set(row.path,row.layer.slice(5));
  }
  const promise = Promise.all([...paths].map(async ([path,kind]) => {
    const part = await fetcher.readJson(path);
    if (!Array.isArray(part?.records)) throw new Error('铁路资料缺少记录 '+path);
    return [kind,part.records];
  })).then(async parts => {
    if (!parts.length) return null;
    const {resolveNationalRailStation} = await import('./national-rail-skeleton.js');
    return createGeo2Transit(parts, resolveNationalRailStation);
  }).catch(error => {
    if (compiled.get(fetcher)?.promise === promise) compiled.delete(fetcher);
    throw error;
  });
  compiled.set(fetcher,{version,promise});
  return promise;
}

class MinHeap {
  items = [];
  sequence = 0;
  // Keep the published service order when two coupled trains have identical timings.
  compare(a,b) { return a.cost - b.cost || a.sequence - b.sequence; }
  push(row) {
    row.sequence = this.sequence++;
    const heap = this.items;
    let i = heap.length;
    heap.push(row);
    while (i) {
      const parent = (i-1)>>1;
      if (this.compare(heap[parent],row) <= 0) break;
      heap[i] = heap[parent]; i = parent;
    }
    heap[i] = row;
  }
  pop() {
    const heap = this.items, head = heap[0], tail = heap.pop();
    if (!heap.length) return head;
    let i = 0;
    while (2*i+1 < heap.length) {
      let child = 2*i+1;
      if (child+1 < heap.length && this.compare(heap[child+1],heap[child]) < 0) child++;
      if (this.compare(tail,heap[child]) <= 0) break;
      heap[i] = heap[child]; i = child;
    }
    heap[i] = tail;
    return head;
  }
}

const bare = ref => String(ref).replace(/^-/,'');
const coordKey = (x,y) => x+','+y;
const stationToleranceMetres = 150;
const distanceToStop = (point,xy) => 111195*Math.hypot(
  (xy[0]-point.longitude)*Math.cos(point.latitude*Math.PI/180),xy[1]-point.latitude);

function terminalAccess(place,stop,platform,arriving) {
  if (!place || !stop?.xy || !(distanceToStop(place,stop.xy) < stationToleranceMetres)) return null;
  const stopPoint = platform?.point && distanceToStop(place,platform.point) < stationToleranceMetres ? platform.point : stop.xy;
  if (place.longitude === stopPoint[0] && place.latitude === stopPoint[1]) return null;
  const door = {point:[place.longitude,place.latitude],label:place.label};
  const terminal = {point:stopPoint,label:stop.name};
  return {kind:'access',label:'末端接驳',from:arriving ? terminal : door,to:arriving ? door : terminal,seconds:null};
}

const stationSurfaceKey = name => foldSmartKey(String(name || '').trim().replace(/(?:駅|站|驛|驿|\s+station)$/iu,''), {compactSpaces:true});

export function createGeo2Transit(parts, resolvePublishedStation) {
  const data = Object.fromEntries([...kinds].map(kind=>[kind,new Map()]));
  const services = [], rides = new Set();
  for (const [kind,rows] of parts) for (const row of rows) {
    // Two packages may carry different legs of the same named service.
    if (kind === 'services') services.push(row);
    else if (kind==='lines' && data.lines.has(row.id)) {
      const prior=data.lines.get(row.id);
      data.lines.set(row.id,{...prior,...row,tracks:[...new Set([...(prior.tracks || []),...(row.tracks || [])])]});
    } else data[kind].set(row.id,row);
  }
  const {groups,platforms,airports,tracks,arcs} = data;
  const graph = new Map(), directory = new Map(), grid = new Map();
  const platformExists = id => platforms.has(id) || airports.has(id);
  function add(a,b,kind,row,service,reverse=false) {
    if (!platformExists(a) || !platformExists(b) || !Number.isFinite(row.seconds) || row.seconds < 0) return;
    if (!graph.has(a)) graph.set(a,[]);
    graph.get(a).push({a,b,kind,row,service,reverse});
  }
  for (const service of [...services,...throughShinkansenServices]) {
    const stops = service.stops || [];
    const allowed = service.kind === 'local' ? null : new Set(stops.slice(1).map((b,i)=>stops[i]+'|'+b));
    for (const leg of service.legs || []) {
      if (allowed && !allowed.has(leg.a+'|'+leg.b)) continue;
      const refs = leg.arcs || [];
      if ((!refs.length && leg.geometryStatus !== 'unverified-freight-approach') || refs.some(id=>!arcs.has(bare(id)))) continue;
      const key = [service.id,leg.a,leg.b,leg.seconds,refs.join('/')].join('|');
      if (rides.has(key)) continue;
      rides.add(key);
      add(leg.a,leg.b,'rail',leg,service);
      if (service.direction === 'both') add(leg.b,leg.a,'rail',leg,service,true);
    }
  }
  for (const [kind,table] of [['transfer',data.transferLinks],['flight',data.flights]]) {
    for (const row of table.values()) {
      add(row.a,row.b,kind,row);
      if (row.direction === 'both') add(row.b,row.a,kind,row,null,true);
    }
  }
  function indexStop(id,row,nodes) {
    const stop = {id,name:row.name,xy:row.xy,nodes};
    const published = resolvePublishedStation?.(id);
    if (published?.routeLabel) stop.routeLabel = published.routeLabel;
    directory.set(id,stop);
    if (!row.xy?.every(Number.isFinite) || row.xy.length !== 2) return;
    const key = coordKey(Math.floor(row.xy[0]*100),Math.floor(row.xy[1]*100));
    if (!grid.has(key)) grid.set(key,[]);
    grid.get(key).push(stop);
  }
  const grouped = new Map();
  for (const p of platforms.values()) {
    if (!grouped.has(p.group)) grouped.set(p.group,[]);
    grouped.get(p.group).push(p.id);
  }
  for (const group of groups.values()) if (grouped.has(group.id)) indexStop(group.id,group,grouped.get(group.id));
  for (const airport of airports.values()) indexStop(airport.id,airport,[airport.id]);

  function stopFor(entity,point,requireStationMatch=false) {
    // LJ-R61D-STATION-IDENTITY: a published place/station pair outranks a neighbouring operator's platform.
    const station = isRailStation(entity) || entity.mapRole === 'station' || ['铁路车站','station'].includes(entity.type);
    const official = station && !entity.userCreated && !entity.personalPlace;
    const published = official ? resolvePublishedStation?.(entity.id) : null;
    const ids = [entity.airportId,entity.mapStationId,entity.railStationId,entity.stationId,...(entity.officialRail?.sourceGroupCodes || []),
      ...(published?.officialRail?.sourceGroupCodes || []),official && stationGroupIds.get(entity.id),entity.id,...(entity.sourceIds || []),...(entity.allSourceIds || [])];
    for (const raw of ids) {
      if (!raw) continue;
      const id = String(raw).replace(/^(?:place:rail_station:)?n02_station_|^rail:mlit-station-/,'');
      const platform = platforms.get(id);
      if (platform && directory.has(platform.group)) return {...directory.get(platform.group),nodes:[id]};
      const stop = directory.get(id);
      if (stop && (!/^\d+$/.test(id) || raw !== entity.id || entity.kind === 'station' || entity.officialRail ||
          ['station','车站','铁路车站'].includes(entity.type))) return stop;
    }
    if (!point || (station && (entity.userCreated || entity.personalPlace))) return null;
    const x = Math.floor(point.longitude*100), y = Math.floor(point.latitude*100);
    let closest = null, best = stationToleranceMetres;
    const surface = station ? stationSurfaceKey(entity.name || entity.label) : '';
    let named = null;
    for (let i=x-1;i<=x+1;i++) for (let j=y-1;j<=y+1;j++) {
      for (const stop of grid.get(coordKey(i,j)) || []) {
        const metres = distanceToStop(point,stop.xy);
        if (surface && metres < stationToleranceMetres && groups.has(stop.id) && stationSurfaceKey(stop.name) === surface) {
          if (named && named.id !== stop.id) return null;
          named = stop;
        }
        if (metres < best) { closest = stop; best = metres; }
      }
    }
    return named || (requireStationMatch ? null : closest);
  }

  function formatPath(path,personal) {
    const segments = [], geometryPaths = [], routeSteps = [];
    let transfers = 0, containsFlight = false, edgeCount = 0, seconds = 0, boarded = false;
    const xy = id => platforms.get(id)?.xy || airports.get(id)?.xy || personal?.nodes.get(id)?.xy;
    function stop(id) {
      const platform = platforms.get(id), own = personal?.nodes.get(id);
      if (own) return {point:own.xy,stationId:own.id,placeId:own.placeId,label:own.name,airport:false};
      return {point:xy(id), stationId:platform?.group || id, airport:airports.has(id),
        label:personal?.stationLabels.get(platform?.group) || groups.get(platform?.group)?.name || airports.get(id)?.name || platform?.name || id};
    }
    for (const {edge,wait:searchWait,dwell} of path) {
      const {a,b,kind,row,service,reverse} = edge;
      const lineId = service?.id || row.id;
      // Published times begin on board. A self-built line keeps its initial local waiting time.
      const wait = boarded || service?.selfBuilt ? searchWait : 0;
      const travelSeconds = row.seconds + dwell;
      seconds += travelSeconds + wait;
      if (kind !== 'transfer') boarded = true;
      const lineLabel = service?.personalName || (service && cleanTrainServiceName(service.name)) || row.name || (kind === 'transfer' ? '换乘接驳' : '航班 '+row.id);
      const step = {kind,lineId,label:lineLabel,from:stop(a),to:stop(b),seconds:travelSeconds,waitSeconds:wait,paths:[]};
      routeSteps.push(step);
      if (kind !== 'rail') {
        if (xy(a) && xy(b)) {
          const link = {kind,schematic:true,points:[xy(a),xy(b)]};
          geometryPaths.push(link);
          step.paths.push(link);
        }
        if (kind === 'transfer') { transfers++; continue; }
        containsFlight = true;
      }
      let segment = segments.at(-1);
      if (segment && segment.lineId !== lineId && routeSteps.at(-2)?.kind !== 'transfer') transfers++;
      if (!segment || segment.lineId !== lineId || kind === 'flight') {
        segment = {lineId,lineLabel,kind,edgeIds:[],edgeCount:0,referenceTravelSeconds:0};
        if (service?.personalName) segment.personalName = true;
        segments.push(segment);
      }
      segment.edgeCount++; edgeCount++;
      segment.referenceTravelSeconds += travelSeconds+wait;
      if (row.personalPath) {
        const {points,schematic}=row.personalPath;
        const geometry={kind:'rail',schematic,points:reverse ? points.toReversed() : points};
        segment.edgeIds.push(row.id);
        geometryPaths.push(geometry);
        step.paths.push(geometry);
      }
      const refs = row.arcs || [];
      for (const ref of reverse ? refs.slice().reverse() : refs) {
        const arc = arcs.get(bare(ref)), back = ref.startsWith('-') !== reverse;
        segment.edgeIds.push(arc.id);
        const drawn=personal?.shapes?.get(arc.id);
        if (drawn) {
          const geometry={kind:'rail',schematic:false,points:back ? drawn.toReversed() : drawn};
          geometryPaths.push(geometry);
          step.paths.push(geometry);
          continue;
        }
        for (const signed of back ? arc.tracks.slice().reverse() : arc.tracks) {
          const track = tracks.get(bare(signed));
          if (!track) continue;
          const points = signed.startsWith('-') !== back ? track.xy.slice().reverse() : track.xy;
          const geometry = {kind:'rail',trackId:track.id,points};
          geometryPaths.push(geometry);
          step.paths.push(geometry);
        }
      }
    }
    const modeLabel = containsFlight ? (segments.some(s=>s.kind === 'rail') ? '铁路＋航班' : '航班') : '电车';
    return {ok:true,mode:'public_transit',minutes:Math.round(seconds/60),referenceSeconds:seconds,methodLabel:'离线交通参考',
      ...(path.some(item=>item.edge.row.rough) ? {roughRailTime:true} : {}),
      modeLabel,routeSummary:segments.map(s=>s.lineLabel).join(' → '),
      railPath:{lineSegments:segments,edgeCount,transferCount:transfers,geometryPaths,routeSteps}};
  }

  function route(from,to,places={},personal) {
    if (!from || !to) return null;
    const goals = new Set(to.nodes), heap = new MinHeap(), dist = new Map(), prev = new Map();
    for (const id of from.nodes) {
      const key = id+'|';
      dist.set(key,0); heap.push({id,vehicle:'',cost:0,key});
    }
    while (heap.items.length) {
      const here = heap.pop();
      if (here.cost !== dist.get(here.key)) continue;
      if (goals.has(here.id)) {
        const path = [];
        for (let step=prev.get(here.key);step;step=prev.get(step.parent)) path.push(step);
        if (!path.length) return null;
        const result = formatPath(path.reverse(),personal), steps = result.railPath.routeSteps;
        const first = terminalAccess(places.origin,from,steps[0].from,false);
        const last = terminalAccess(places.destination,to,steps.at(-1).to,true);
        if (first) steps.unshift(first);
        if (last) steps.push(last);
        // LJ-R62D-STATION-TIME: nationwide estimates cover the station pair even when a shop approach has no drawable coordinates.
        if (places.origin || places.destination) result.hasUntimedAccess = true;
        return result;
      }
      for (const edge of personal?.outgoing.get(here.id) || graph.get(here.id) || []) {
        const vehicle = edge.service?.id || '';
        const wait = !vehicle || vehicle === here.vehicle ? 0 :
          (['express','shinkansen'].includes(edge.service.kind) ? 480 : 180) + (here.vehicle ? 180 : 0);
        const dwell = vehicle && vehicle === here.vehicle ? (edge.row.dwellSeconds || 0) : 0;
        const key = edge.b+'|'+vehicle, cost = here.cost+edge.row.seconds+dwell+wait;
        if (cost >= (dist.get(key) ?? Infinity)) continue;
        dist.set(key,cost); prev.set(key,{parent:here.key,edge,wait,dwell});
        heap.push({id:edge.b,key,vehicle,cost});
      }
    }
    return null;
  }
  return {stopFor,route,network:{groups,platforms,lines:data.lines,arcs,tracks,directory,graph,resolvePublishedStation}};
}
